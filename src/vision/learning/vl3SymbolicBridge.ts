/**
 * VL3e Disclosed Perceptual-to-Symbolic Observation Bridge
 * (`src/vision/learning/vl3SymbolicBridge.ts`).
 *
 * Connects acquired visual procedures (`ProcedureLibrary` on `vl3-floor-v1`)
 * to the unchanged shared `UniversalECN` + `SpatialGeoPack` (Z3 `QF_LRA`) engine.
 *
 * Explicit boundary between acquired procedures and disclosed bridge scaffolding:
 *   - Acquired procedures executed directly from `ProcedureLibrary` (no fallbacks):
 *       1. `groupProcId`    (`VL2_GROUP_*`): segments raw pixels -> `list<list<coord>>`
 *       2. `boundsProcId`   (`VL1_BOUNDS_*`): measures each group's 2D bounds
 *       3. `isFilledProcId` (`VL2_IS_FILLED_*`): classifies each group as filled vs. partial
 *       4. `leftOfProcId`   (`VL3_LEFT_OF_*`): decides pairwise image-plane `left_of(a, b)`
 *       5. `aboveProcId`    (`VL3_ABOVE_*`): decides pairwise image-plane `above(a, b)`
 *   - Disclosed supplied bridge scaffolding (never claimed as discovered by ECN):
 *       - `coords_to_mask_image` isolates each group onto a neutral canvas for `bounds`/`isFilled`.
 *       - Coordinate orientation map `y_cartesian = image.height - y_pixel` preserves
 *         strict `above` order between top-down pixel rows and bottom-up `SpatialGeoPack`.
 *       - Immediate-neighbour reduction (Hasse / transitive reduction) over the acquired
 *         `VL3_LEFT_OF` and `VL3_ABOVE` matrices emits local adjacent-step premises so
 *         the symbolic engine genuinely composes multi-hop chains rather than receiving
 *         the query edge directly as a premise.
 *       - 2D projected enclosure `covers_xy(outer, inner)` is emitted from acquired
 *         `VL1_BOUNDS` boxes for the monocular 2D != 3D ambiguity probe (disclosed
 *         bridge check, not an acquired `covers_xy` procedure).
 *       - 1 disclosed symbolic foundation axiom: `left_of(X, Y), left_of(Y, Z) |- left_of(X, Z)`.
 *
 * Zero edits to `src/core/**` or `src/domains/**`.
 */

import { DomainProblem, EngineFreeze, UniversalECN } from '../../core/universalEngine';
import {
  classifySpatialOutcome,
  createSpatialGeoPack,
  parseSpatialGeo,
  SpatialOutcomeKind,
} from '../../domains/spatialGeoPack';
import {
  DEFAULT_EXECUTION_BUDGET,
  executeAcquiredProcedureById,
  ProcedureLibrary,
} from '../../learning/procedureInterpreter';
import { ExecutionBudget, PrimitiveRegistry } from '../../learning/procedureTypes';
import {
  BoundsRecord,
  GrayscaleImage,
  PixelCoord,
} from './visualPrimitives';
import { renderMultiMarkScene, Vl3SymbolicChainSceneSpec } from './visualCurriculum';

export interface Vl3AcquiredProcIds {
  readonly maskProcId: string;
  readonly boundsProcId: string;
  readonly isFilledProcId: string;
  readonly groupProcId: string;
  readonly leftOfProcId: string;
  readonly aboveProcId: string;
}

export interface ExtractedVisualGroup {
  readonly objId: string;
  readonly pixelCount: number;
  readonly bounds: BoundsRecord;
  readonly isFilled: boolean;
}

export interface PixelSymbolicExtraction {
  readonly ok: boolean;
  readonly errorCode?: string;
  readonly errorMessage?: string;
  readonly failedStage?: 'group' | 'bounds' | 'is_filled' | 'left_of' | 'above';
  readonly groups: readonly ExtractedVisualGroup[];
  readonly allLeftOfPairs: ReadonlyArray<readonly [string, string]>;
  readonly allAbovePairs: ReadonlyArray<readonly [string, string]>;
  readonly localLeftOfPremises: readonly string[];
  readonly localAbovePremises: readonly string[];
  readonly coversXyPremises: readonly string[];
  readonly emittedPremises: readonly string[];
  readonly perceptualStepsUsed: number;
  readonly executedProcIds: readonly string[];
}

function isolateGroupMaskImage(img: GrayscaleImage, group: readonly PixelCoord[]): GrayscaleImage {
  const pixels = new Uint8Array(img.width * img.height);
  pixels.fill(255);
  for (const c of group) {
    const idx = c.y * img.width + c.x;
    pixels[idx] = img.pixels[idx];
  }
  return { width: img.width, height: img.height, pixels };
}

/**
 * Computes the transitive reduction (immediate-successor edges) of a strict DAG
 * given ONLY the boolean adjacency matrix produced by an acquired relation procedure.
 */
function computeImmediateNeighborPairs(
  ids: readonly string[],
  adj: ReadonlyMap<string, ReadonlySet<string>>,
): Array<readonly [string, string]> {
  const out: Array<readonly [string, string]> = [];
  for (const u of ids) {
    const uNext = adj.get(u);
    if (!uNext) continue;
    for (const v of uNext) {
      let hasIntermediate = false;
      for (const w of ids) {
        if (w === u || w === v) continue;
        if (uNext.has(w) && adj.get(w)?.has(v)) {
          hasIntermediate = true;
          break;
        }
      }
      if (!hasIntermediate) {
        out.push([u, v]);
      }
    }
  }
  return out;
}

/**
 * Runs ONLY the retained visual procedures on raw pixels to extract groups,
 * bounds, filled/partial labels, and `SpatialGeoPack`-compatible observations.
 * Never reads renderer object IDs or expected outputs.
 */
export function extractSymbolicObservationsFromPixels(
  image: GrayscaleImage,
  library: ProcedureLibrary,
  registry: PrimitiveRegistry,
  procIds: Vl3AcquiredProcIds,
  budget: ExecutionBudget = DEFAULT_EXECUTION_BUDGET,
): PixelSymbolicExtraction {
  let perceptualStepsUsed = 0;
  const executedSet = new Set<string>();
  const recordTrace = (topProcId: string, trace: ReadonlyArray<{ readonly procId: string }>): void => {
    executedSet.add(topProcId);
    for (const t of trace) executedSet.add(t.procId);
  };

  // 1. Group foreground pixels via acquired VL2_GROUP
  const grpExec = executeAcquiredProcedureById(
    procIds.groupProcId,
    { observation: image, query: null },
    library,
    registry,
    budget,
  );
  perceptualStepsUsed += grpExec.stepsUsed;
  if (grpExec.ok) recordTrace(procIds.groupProcId, grpExec.callTrace);
  if (!grpExec.ok || !Array.isArray(grpExec.value)) {
    return {
      ok: false,
      errorCode: grpExec.errorCode ?? 'EXECUTION_FAILED',
      errorMessage: grpExec.errorMessage ?? 'Group procedure failed',
      failedStage: 'group',
      groups: [],
      allLeftOfPairs: [],
      allAbovePairs: [],
      localLeftOfPremises: [],
      localAbovePremises: [],
      coversXyPremises: [],
      emittedPremises: [],
      perceptualStepsUsed,
      executedProcIds: [...executedSet].sort(),
    };
  }

  const rawGroups = grpExec.value as readonly (readonly PixelCoord[])[];
  const measured: Array<{
    coords: readonly PixelCoord[];
    bounds: BoundsRecord;
    isFilled: boolean;
  }> = [];

  // 2. Measure each extracted group with acquired VL1_BOUNDS and VL2_IS_FILLED
  for (const g of rawGroups) {
    const isolated = isolateGroupMaskImage(image, g);
    const bExec = executeAcquiredProcedureById(
      procIds.boundsProcId,
      { observation: isolated, query: null },
      library,
      registry,
      budget,
    );
    perceptualStepsUsed += bExec.stepsUsed;
    if (bExec.ok) recordTrace(procIds.boundsProcId, bExec.callTrace);
    if (!bExec.ok || !bExec.value || typeof bExec.value !== 'object') {
      return {
        ok: false,
        errorCode: bExec.errorCode ?? 'EXECUTION_FAILED',
        errorMessage: bExec.errorMessage ?? 'Bounds procedure failed on extracted group',
        failedStage: 'bounds',
        groups: [],
        allLeftOfPairs: [],
        allAbovePairs: [],
        localLeftOfPremises: [],
        localAbovePremises: [],
        coversXyPremises: [],
        emittedPremises: [],
        perceptualStepsUsed,
        executedProcIds: [...executedSet].sort(),
      };
    }

    const fExec = executeAcquiredProcedureById(
      procIds.isFilledProcId,
      { observation: isolated, query: null },
      library,
      registry,
      budget,
    );
    perceptualStepsUsed += fExec.stepsUsed;
    if (fExec.ok) recordTrace(procIds.isFilledProcId, fExec.callTrace);
    if (!fExec.ok || typeof fExec.value !== 'boolean') {
      return {
        ok: false,
        errorCode: fExec.errorCode ?? 'EXECUTION_FAILED',
        errorMessage: fExec.errorMessage ?? 'Filled-classifier procedure failed on extracted group',
        failedStage: 'is_filled',
        groups: [],
        allLeftOfPairs: [],
        allAbovePairs: [],
        localLeftOfPremises: [],
        localAbovePremises: [],
        coversXyPremises: [],
        emittedPremises: [],
        perceptualStepsUsed,
        executedProcIds: [...executedSet].sort(),
      };
    }

    measured.push({
      coords: g,
      bounds: bExec.value as BoundsRecord,
      isFilled: fExec.value as boolean,
    });
  }

  // Deterministic, pixel-derived naming sorted by acquired (minX, minY, maxX, maxY)
  measured.sort(
    (a, b) =>
      a.bounds.minX - b.bounds.minX ||
      a.bounds.minY - b.bounds.minY ||
      a.bounds.maxX - b.bounds.maxX ||
      a.bounds.maxY - b.bounds.maxY,
  );
  const groups: ExtractedVisualGroup[] = measured.map((m, idx) => ({
    objId: `g${idx}`,
    pixelCount: m.coords.length,
    bounds: m.bounds,
    isFilled: m.isFilled,
  }));

  // 3. Evaluate pairwise `left_of` and `above` strictly via acquired VL3_LEFT_OF / VL3_ABOVE
  const leftAdj = new Map<string, Set<string>>();
  const aboveAdj = new Map<string, Set<string>>();
  const allLeftOfPairs: Array<readonly [string, string]> = [];
  const allAbovePairs: Array<readonly [string, string]> = [];
  const coversXyPremises: string[] = [];

  for (const g of groups) {
    leftAdj.set(g.objId, new Set<string>());
    aboveAdj.set(g.objId, new Set<string>());
  }

  for (let i = 0; i < groups.length; i++) {
    for (let j = 0; j < groups.length; j++) {
      if (i === j) continue;
      const gi = groups[i];
      const gj = groups[j];

      const lExec = executeAcquiredProcedureById(
        procIds.leftOfProcId,
        { observation: gi.bounds, query: gj.bounds },
        library,
        registry,
        budget,
      );
      perceptualStepsUsed += lExec.stepsUsed;
      if (lExec.ok) recordTrace(procIds.leftOfProcId, lExec.callTrace);
      if (!lExec.ok || typeof lExec.value !== 'boolean') {
        return {
          ok: false,
          errorCode: lExec.errorCode ?? 'EXECUTION_FAILED',
          errorMessage: lExec.errorMessage ?? 'VL3 left_of procedure failed',
          failedStage: 'left_of',
          groups,
          allLeftOfPairs,
          allAbovePairs,
          localLeftOfPremises: [],
          localAbovePremises: [],
          coversXyPremises: [],
          emittedPremises: [],
          perceptualStepsUsed,
          executedProcIds: [...executedSet].sort(),
        };
      }
      if (lExec.value === true) {
        leftAdj.get(gi.objId)!.add(gj.objId);
        allLeftOfPairs.push([gi.objId, gj.objId]);
      }

      const aExec = executeAcquiredProcedureById(
        procIds.aboveProcId,
        { observation: gi.bounds, query: gj.bounds },
        library,
        registry,
        budget,
      );
      perceptualStepsUsed += aExec.stepsUsed;
      if (aExec.ok) recordTrace(procIds.aboveProcId, aExec.callTrace);
      if (!aExec.ok || typeof aExec.value !== 'boolean') {
        return {
          ok: false,
          errorCode: aExec.errorCode ?? 'EXECUTION_FAILED',
          errorMessage: aExec.errorMessage ?? 'VL3 above procedure failed',
          failedStage: 'above',
          groups,
          allLeftOfPairs,
          allAbovePairs,
          localLeftOfPremises: [],
          localAbovePremises: [],
          coversXyPremises: [],
          emittedPremises: [],
          perceptualStepsUsed,
          executedProcIds: [...executedSet].sort(),
        };
      }
      if (aExec.value === true) {
        aboveAdj.get(gi.objId)!.add(gj.objId);
        allAbovePairs.push([gi.objId, gj.objId]);
      }

      // Disclosed 2D projected enclosure check from acquired bounds (never claims 3D!)
      const bi = gi.bounds;
      const bj = gj.bounds;
      if (
        bi.minX <= bj.minX &&
        bi.maxX >= bj.maxX &&
        bi.minY <= bj.minY &&
        bi.maxY >= bj.maxY
      ) {
        coversXyPremises.push(`covers_xy(${gi.objId}, ${gj.objId})`);
      }
    }
  }

  const ids = groups.map((g) => g.objId);
  const localLeftPairs = computeImmediateNeighborPairs(ids, leftAdj);
  const localAbovePairs = computeImmediateNeighborPairs(ids, aboveAdj);

  const localLeftOfPremises = localLeftPairs.map(([u, v]) => `left_of(${u}, ${v})`);
  const localAbovePremises = localAbovePairs.map(([u, v]) => `above(${u}, ${v})`);
  const emittedPremises = [...localLeftOfPremises, ...localAbovePremises, ...coversXyPremises];

  return {
    ok: true,
    groups,
    allLeftOfPairs,
    allAbovePairs,
    localLeftOfPremises,
    localAbovePremises,
    coversXyPremises,
    emittedPremises,
    perceptualStepsUsed,
    executedProcIds: [...executedSet].sort(),
  };
}

export type SymbolicSemanticStatus =
  | 'entailed'
  | 'contradicted'
  | 'open'
  | 'inconsistent-premises'
  | 'unknown';

export interface Vl3ePositiveSceneEval {
  readonly id: string;
  readonly isPracticeReplay: boolean;
  readonly groupCount: number;
  readonly perceptualStepsUsed: number;
  readonly executedProcIds: readonly string[];
  /** Whether the all-pairs acquired visual matrix ALREADY contained the endpoint relation before nonlocal-edge reduction. */
  readonly directPixelEndpointLeftOf: boolean;
  readonly emittedPremises: readonly string[];
  readonly query: string;
  readonly startingFoundationCold: {
    readonly status: string;
    readonly packCalls: number;
    readonly ruleAttempts: number | null;
  };
  readonly practicedEcnCold: {
    readonly status: string;
    readonly reusedRuleIds: readonly string[];
    readonly packCalls: number;
    readonly ruleAttempts: number | null;
  };
  readonly foundationBoundedClimb: {
    readonly status: string;
    readonly packCalls: number;
    readonly ruleAttempts: number;
    readonly climbNodes: number;
  };
}

export interface Vl3eNegativeSceneEval {
  readonly id: string;
  readonly groupCount: number;
  /** Direct pixel result from the acquired all-pairs `VL3_LEFT_OF` matrix (false on both negative scenes). */
  readonly directPixelEndpointLeftOf: boolean;
  readonly emittedPremises: readonly string[];
  readonly query: string;
  readonly practicedEcnColdStatus: string;
  readonly z3OutcomeKind: SpatialOutcomeKind;
  readonly semanticStatus: SymbolicSemanticStatus;
  readonly z3Label: string;
  readonly hasCountermodel: boolean;
}

export interface Vl3eMonocularAmbiguityEval {
  readonly id: string;
  readonly groupCount: number;
  readonly emittedPremises: readonly string[];
  readonly inside3dQuery: string;
  readonly inside3dOutcomeKind: SpatialOutcomeKind;
  readonly inside3dSemanticStatus: SymbolicSemanticStatus;
  readonly inside3dHasCountermodel: boolean;
  readonly occludesQuery: string;
  readonly occludesOutcomeKind: SpatialOutcomeKind;
  readonly occludesSemanticStatus: SymbolicSemanticStatus;
  readonly occludesHasCountermodel: boolean;
}

export interface Vl3eSymbolicMilestoneReport {
  readonly experimentDisclosure: string;
  readonly disclosedSymbolicFoundationAxiom: string;
  readonly symbolicPracticeSceneId: string;
  readonly symbolicAcquisition: {
    readonly coldStatus: string;
    readonly finalStatus: string;
    readonly enteredClimber: boolean;
    readonly admittedRuleId: string | null;
    readonly admittedRulePretty: string | null;
    readonly totalPackCalls: number;
    readonly ruleAttempts: number;
    readonly climbNodes: number;
  };
  readonly positiveScenes: readonly Vl3ePositiveSceneEval[];
  readonly negativeScenes: readonly Vl3eNegativeSceneEval[];
  readonly monocularAmbiguity: Vl3eMonocularAmbiguityEval;
  readonly summary: {
    readonly directPixelEndpointAnsweredPositiveCount: number;
    readonly practiceReplayCount: number;
    readonly startingFoundationColdSolved: number;
    readonly practicedEcnColdSolved: number;
    readonly foundationBoundedClimbSolved: number;
    readonly positiveTotal: number;
    readonly negativeNotEntailed: number;
    readonly negativeContradicted: number;
    readonly negativeOpen: number;
    readonly negativeUnknown: number;
    readonly negativeTotal: number;
    readonly monocularAmbiguityPreserved: boolean;
  };
  readonly learnedSymbolicFreeze: EngineFreeze;
  readonly foundationSymbolicFreeze: EngineFreeze;
}

const VL3E_SYMBOLIC_CONFIG = Object.freeze({
  maxVerifierCalls: 500,
  maxClimbDepth: 2,
  maxBranchesPerNode: 8,
  enableSchematicProposer: false,
  enableAtomicBricks: false,
  enableAutoContradictionGuards: false,
  enableGovernedAdmission: true,
  enableCostLedger: true,
  enableIndexedMatching: true,
});

function buildDomainProblem(name: string, premises: readonly string[], goal: string): DomainProblem {
  return {
    name,
    premises: premises.map(parseSpatialGeo),
    goal: parseSpatialGeo(goal),
  };
}

/**
 * Runs the end-to-end Component B (`VL3e`) scene reasoning milestone:
 *   1. Extracts symbolic observations from raw pixels using ONLY retained visual procedures.
 *   2. Admits 1 disclosed symbolic foundation axiom (`left_of(X,Y), left_of(Y,Z) |- left_of(X,Z)`).
 *   3. Practices `UniversalECN` (climber-only, proposer & bricks OFF) on the first 5-mark scene.
 *   4. Evaluates all 4 positive chains (including a 6-mark 5-hop longer-chain composition)
 *      comparing `starting_1axiom_shallow` vs. `practiced_ecn_shallow` vs. non-mutating
 *      `foundation_only_bounded_climb`.
 *   5. Evaluates 2 negative scenes and 1 monocular 2D != 3D ambiguity scene via Z3 `SpatialGeoPack`.
 */
export async function runVl3eSymbolicMilestone(
  scenes: readonly Vl3SymbolicChainSceneSpec[],
  library: ProcedureLibrary,
  registry: PrimitiveRegistry,
  procIds: Vl3AcquiredProcIds,
): Promise<Vl3eSymbolicMilestoneReport> {
  const pack = createSpatialGeoPack();

  // 1. Initialize starting 1-axiom symbolic foundation
  const foundationEngine = new UniversalECN(pack, { ...VL3E_SYMBOLIC_CONFIG });
  await foundationEngine.trainFoundation([
    buildDomainProblem(
      'vl3e_foundation_left_trans',
      ['left_of(A, B)', 'left_of(B, C)'],
      'left_of(A, C)',
    ),
  ]);
  const foundationSymbolicFreeze = foundationEngine.exportFreeze();

  const positiveSpecs = scenes.filter((s) => s.category === 'positive_multihop_chain');
  const negativeSpecs = scenes.filter((s) => s.category === 'negative_refutation');
  const ambigSpec = scenes.find((s) => s.category === 'monocular_2d_3d_ambiguity');
  if (positiveSpecs.length === 0 || !ambigSpec) {
    throw new Error('VL3e requires at least one positive chain scene and one monocular ambiguity scene');
  }

  // Extract pixel observations for all scenes using ONLY acquired visual procedures
  const extractions = new Map<string, PixelSymbolicExtraction>();
  for (const s of scenes) {
    const rendered = renderMultiMarkScene(s.scene);
    const ext = extractSymbolicObservationsFromPixels(rendered.image, library, registry, procIds);
    if (!ext.ok) {
      throw new Error(
        `VL3e perceptual extraction failed on ${s.id} at stage ${ext.failedStage}: ${ext.errorCode} (${ext.errorMessage})`,
      );
    }
    extractions.set(s.id, ext);
  }

  // 2. Practice UniversalECN (climber-only) on the first positive pixel-derived scene
  const practiceSpec = positiveSpecs[0];
  const practiceExt = extractions.get(practiceSpec.id)!;
  const practiceFirstObj = practiceExt.groups[0].objId;
  const practiceLastObj = practiceExt.groups[practiceExt.groups.length - 1].objId;
  const practiceGoal = `left_of(${practiceFirstObj}, ${practiceLastObj})`;

  const practiceEngine = new UniversalECN(pack, { ...VL3E_SYMBOLIC_CONFIG });
  practiceEngine.importFreeze(foundationSymbolicFreeze);
  const practiceReport = await practiceEngine.solveWithLearning(
    buildDomainProblem(practiceSpec.id, practiceExt.emittedPremises, practiceGoal),
  );
  const learnedSymbolicFreeze = practiceEngine.exportFreeze();

  const admittedRule = practiceReport.admittedRuleId
    ? practiceEngine.getActiveRules().find((r) => r.id === practiceReport.admittedRuleId)
    : undefined;
  const admittedRulePretty = admittedRule
    ? `${admittedRule.premises.map((t) => pack.print(t)).join(', ')} |- ${pack.print(admittedRule.conclusion)}`
    : null;

  // Helper: explicitly separate `entailed`, `contradicted`, `open`, and `unknown`
  // using the existing `pack.verify` consistency check `[...P, G] |- G`.
  const classifyTwoSidedSemanticStatus = async (
    premises: DomainProblem['premises'],
    goal: DomainProblem['goal'],
  ): Promise<{
    readonly outcomeKind: SpatialOutcomeKind;
    readonly semanticStatus: SymbolicSemanticStatus;
    readonly label: string;
    readonly hasCountermodel: boolean;
  }> => {
    const primary = await pack.verify(premises, goal);
    const kind = classifySpatialOutcome(primary);
    if (kind === 'entailed') {
      return {
        outcomeKind: kind,
        semanticStatus: 'entailed',
        label: primary.label,
        hasCountermodel: false,
      };
    }
    if (kind === 'inconsistent-premises') {
      return {
        outcomeKind: kind,
        semanticStatus: 'inconsistent-premises',
        label: primary.label,
        hasCountermodel: false,
      };
    }
    if (kind !== 'not-entailed-countermodel') {
      return {
        outcomeKind: kind,
        semanticStatus: 'unknown',
        label: primary.label,
        hasCountermodel: Boolean(primary.countermodel),
      };
    }
    // Goal is not entailed by `premises`; test whether `premises ∧ goal` is consistent.
    const consistencyCheck = await pack.verify([...premises, goal], goal);
    const consistKind = classifySpatialOutcome(consistencyCheck);
    let semanticStatus: SymbolicSemanticStatus = 'unknown';
    if (consistKind === 'inconsistent-premises') {
      semanticStatus = 'contradicted';
    } else if (consistKind === 'entailed') {
      semanticStatus = 'open';
    }
    return {
      outcomeKind: kind,
      semanticStatus,
      label: primary.label,
      hasCountermodel: Boolean(primary.countermodel),
    };
  };

  // 3. Evaluate all positive multi-hop chains from fresh reloaded freezes
  const positiveScenes: Vl3ePositiveSceneEval[] = [];
  for (const s of positiveSpecs) {
    const ext = extractions.get(s.id)!;
    // Identify leftmost and rightmost horizontal chain endpoints purely from extracted bounds
    const leftmost = ext.groups[0].objId;
    const rightmost = ext.groups[ext.groups.length - 1].objId;
    const directPixelEndpointLeftOf = ext.allLeftOfPairs.some(
      ([u, v]) => u === leftmost && v === rightmost,
    );
    const query = `left_of(${leftmost}, ${rightmost})`;
    const prob = buildDomainProblem(s.id, ext.emittedPremises, query);

    const engStart = new UniversalECN(pack, { ...VL3E_SYMBOLIC_CONFIG });
    engStart.importFreeze(foundationSymbolicFreeze);
    const resStart = await engStart.solveCold(prob);

    const engPracticed = new UniversalECN(pack, { ...VL3E_SYMBOLIC_CONFIG });
    engPracticed.importFreeze(learnedSymbolicFreeze);
    const resPracticed = await engPracticed.solveCold(prob);

    const engClimb = new UniversalECN(pack, { ...VL3E_SYMBOLIC_CONFIG });
    engClimb.importFreeze(foundationSymbolicFreeze);
    const resClimb = await engClimb.solveWithBoundedClimb(prob, { maxClimbDepth: 2 });

    positiveScenes.push({
      id: s.id,
      isPracticeReplay: s.id === practiceSpec.id,
      groupCount: ext.groups.length,
      perceptualStepsUsed: ext.perceptualStepsUsed,
      executedProcIds: ext.executedProcIds,
      directPixelEndpointLeftOf,
      emittedPremises: ext.emittedPremises,
      query,
      startingFoundationCold: {
        status: resStart.status,
        packCalls: resStart.calls,
        ruleAttempts: resStart.ruleAttempts ?? null,
      },
      practicedEcnCold: {
        status: resPracticed.status,
        reusedRuleIds: resPracticed.reusedRuleIds,
        packCalls: resPracticed.calls,
        ruleAttempts: resPracticed.ruleAttempts ?? null,
      },
      foundationBoundedClimb: {
        status: resClimb.finalStatus,
        packCalls: resClimb.totalCalls,
        ruleAttempts: resClimb.ruleAttempts,
        climbNodes: resClimb.climbNodes,
      },
    });
  }

  // 4. Evaluate negative / non-entailed scenes (practiced ECN cold + two-sided semantic check)
  const negativeScenes: Vl3eNegativeSceneEval[] = [];
  for (const s of negativeSpecs) {
    const ext = extractions.get(s.id)!;
    const leftmost = ext.groups[0].objId;
    const rightmost = ext.groups[ext.groups.length - 1].objId;
    const [qFrom, qTo] =
      s.queryMode === 'rightmost_to_leftmost' ? [rightmost, leftmost] : [leftmost, rightmost];
    const directPixelEndpointLeftOf = ext.allLeftOfPairs.some(
      ([u, v]) => u === qFrom && v === qTo,
    );
    const query = `left_of(${qFrom}, ${qTo})`;
    const prob = buildDomainProblem(s.id, ext.emittedPremises, query);

    const engPracticed = new UniversalECN(pack, { ...VL3E_SYMBOLIC_CONFIG });
    engPracticed.importFreeze(learnedSymbolicFreeze);
    const resPracticed = await engPracticed.solveCold(prob);

    const sem = await classifyTwoSidedSemanticStatus(prob.premises, prob.goal);
    negativeScenes.push({
      id: s.id,
      groupCount: ext.groups.length,
      directPixelEndpointLeftOf,
      emittedPremises: ext.emittedPremises,
      query,
      practicedEcnColdStatus: resPracticed.status,
      z3OutcomeKind: sem.outcomeKind,
      semanticStatus: sem.semanticStatus,
      z3Label: sem.label,
      hasCountermodel: sem.hasCountermodel,
    });
  }

  // 5. Evaluate monocular 2D != 3D ambiguity scene (covers_xy leaves inside_3d & occludes OPEN)
  const ambigExt = extractions.get(ambigSpec.id)!;
  // Outer frame has strictly larger box -> sorted first (`g0` covers `g1`)
  const outerId = ambigExt.groups[0].objId;
  const innerId = ambigExt.groups[1].objId;
  const inside3dQuery = `inside_3d(${innerId}, ${outerId})`;
  const occludesQuery = `occludes(${outerId}, ${innerId})`;
  const ambigPremiseTerms = ambigExt.emittedPremises.map(parseSpatialGeo);

  const semInside = await classifyTwoSidedSemanticStatus(
    ambigPremiseTerms,
    parseSpatialGeo(inside3dQuery),
  );
  const semOccludes = await classifyTwoSidedSemanticStatus(
    ambigPremiseTerms,
    parseSpatialGeo(occludesQuery),
  );

  const monocularAmbiguity: Vl3eMonocularAmbiguityEval = {
    id: ambigSpec.id,
    groupCount: ambigExt.groups.length,
    emittedPremises: ambigExt.emittedPremises,
    inside3dQuery,
    inside3dOutcomeKind: semInside.outcomeKind,
    inside3dSemanticStatus: semInside.semanticStatus,
    inside3dHasCountermodel: semInside.hasCountermodel,
    occludesQuery,
    occludesOutcomeKind: semOccludes.outcomeKind,
    occludesSemanticStatus: semOccludes.semanticStatus,
    occludesHasCountermodel: semOccludes.hasCountermodel,
  };

  const isSolved = (st: string): boolean => st.startsWith('SOLVED-');
  const directPixelEndpointAnsweredPositiveCount = positiveScenes.filter(
    (p) => p.directPixelEndpointLeftOf,
  ).length;
  const practiceReplayCount = positiveScenes.filter((p) => p.isPracticeReplay).length;
  const startingFoundationColdSolved = positiveScenes.filter((p) =>
    isSolved(p.startingFoundationCold.status),
  ).length;
  const practicedEcnColdSolved = positiveScenes.filter((p) =>
    isSolved(p.practicedEcnCold.status),
  ).length;
  const foundationBoundedClimbSolved = positiveScenes.filter((p) =>
    isSolved(p.foundationBoundedClimb.status),
  ).length;
  const negativeNotEntailed = negativeScenes.filter(
    (n) =>
      n.practicedEcnColdStatus === 'UNSOLVED' &&
      n.z3OutcomeKind === 'not-entailed-countermodel' &&
      n.hasCountermodel,
  ).length;
  const negativeContradicted = negativeScenes.filter(
    (n) => n.semanticStatus === 'contradicted',
  ).length;
  const negativeOpen = negativeScenes.filter((n) => n.semanticStatus === 'open').length;
  const negativeUnknown = negativeScenes.filter((n) => n.semanticStatus === 'unknown').length;
  const monocularAmbiguityPreserved =
    ambigExt.coversXyPremises.includes(`covers_xy(${outerId}, ${innerId})`) &&
    monocularAmbiguity.inside3dSemanticStatus === 'open' &&
    monocularAmbiguity.inside3dHasCountermodel &&
    monocularAmbiguity.occludesSemanticStatus === 'open' &&
    monocularAmbiguity.occludesHasCountermodel;

  return {
    experimentDisclosure:
      'Reconstruction from reduced local facts: the all-pairs acquired visual stage already computes every ordered pair (answering the endpoint query on 4/4 positive scenes and returning false on 2/2 negative scenes). The bridge intentionally withholds nonlocal edges via transitive reduction and selects endpoints so the shared symbolic engine must reconstruct the relation from local facts. Verifier counts are SpatialGeoPack.verify pack calls (each normal pack call runs both consistency and entailment checks), not a total compute comparison.',
    disclosedSymbolicFoundationAxiom: 'left_of(X, Y), left_of(Y, Z) |- left_of(X, Z)',
    symbolicPracticeSceneId: practiceSpec.id,
    symbolicAcquisition: {
      coldStatus: practiceReport.coldStatus,
      finalStatus: practiceReport.finalStatus,
      enteredClimber: practiceReport.enteredClimber,
      admittedRuleId: practiceReport.admittedRuleId ?? null,
      admittedRulePretty,
      totalPackCalls: practiceReport.totalCalls,
      ruleAttempts: practiceReport.ruleAttempts,
      climbNodes: practiceReport.climbNodes,
    },
    positiveScenes,
    negativeScenes,
    monocularAmbiguity,
    summary: {
      directPixelEndpointAnsweredPositiveCount,
      practiceReplayCount,
      startingFoundationColdSolved,
      practicedEcnColdSolved,
      foundationBoundedClimbSolved,
      positiveTotal: positiveScenes.length,
      negativeNotEntailed,
      negativeContradicted,
      negativeOpen,
      negativeUnknown,
      negativeTotal: negativeScenes.length,
      monocularAmbiguityPreserved,
    },
    learnedSymbolicFreeze,
    foundationSymbolicFreeze,
  };
}

/**
 * Evaluates all positive VL3e scenes from a given perceptual `ProcedureLibrary`
 * and a given symbolic `EngineFreeze` (with optional symbolic rule deactivation
 * and restoration, learning strictly OFF) for dual-layer causal ablation.
 */
export async function evaluateVl3ePositiveScenesCold(
  scenes: readonly Vl3SymbolicChainSceneSpec[],
  library: ProcedureLibrary,
  registry: PrimitiveRegistry,
  procIds: Vl3AcquiredProcIds,
  symbolicFreeze: EngineFreeze,
  options?: { readonly deactivateSymbolicRuleId?: string },
): Promise<{
  readonly solved: number;
  readonly total: number;
  readonly perceptualFailures: number;
  readonly perScene: ReadonlyArray<{
    readonly id: string;
    readonly perceptualOk: boolean;
    readonly perceptualErrorCode?: string;
    readonly symbolicStatus: string;
  }>;
}> {
  const pack = createSpatialGeoPack();
  const positiveSpecs = scenes.filter((s) => s.category === 'positive_multihop_chain');
  const perScene: Array<{
    id: string;
    perceptualOk: boolean;
    perceptualErrorCode?: string;
    symbolicStatus: string;
  }> = [];

  for (const s of positiveSpecs) {
    const rendered = renderMultiMarkScene(s.scene);
    const ext = extractSymbolicObservationsFromPixels(rendered.image, library, registry, procIds);
    if (!ext.ok) {
      perScene.push({
        id: s.id,
        perceptualOk: false,
        perceptualErrorCode: ext.errorCode,
        symbolicStatus: 'PERCEPTION_FAILED',
      });
      continue;
    }

    const leftmost = ext.groups[0].objId;
    const rightmost = ext.groups[ext.groups.length - 1].objId;
    const query = `left_of(${leftmost}, ${rightmost})`;
    const prob = buildDomainProblem(s.id, ext.emittedPremises, query);

    const eng = new UniversalECN(pack, { ...VL3E_SYMBOLIC_CONFIG });
    eng.importFreeze(symbolicFreeze);
    if (options?.deactivateSymbolicRuleId) {
      eng.deactivateRule(options.deactivateSymbolicRuleId);
    }
    const res = await eng.solveCold(prob);
    perScene.push({
      id: s.id,
      perceptualOk: true,
      symbolicStatus: res.status,
    });
  }

  return {
    solved: perScene.filter((r) => r.symbolicStatus.startsWith('SOLVED-')).length,
    total: positiveSpecs.length,
    perceptualFailures: perScene.filter((r) => !r.perceptualOk).length,
    perScene,
  };
}
