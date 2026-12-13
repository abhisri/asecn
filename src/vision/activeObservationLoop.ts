/**
 * Bounded Active-Observation ("Look Again") Loop over Shared `UniversalECN`.
 *
 * Separates cleanly into three layers:
 *   1. Fixed pixel perception (`planarPerceptionAdapter`) over real coarse
 *      overview PNGs and real 1x inspection crop PNGs.
 *   2. Shared `UniversalECN` viewing-policy engine (`ActiveObservationPack`)
 *      that learns, retains, reloads, and ablates observation-selection rules
 *      (ZERO hardcoded "if uncertain, pick action X" routing).
 *   3. Shared `UniversalECN` spatial reasoning engine (`SpatialGeoPack`) that
 *      updates its conclusion once real crop pixels supply new observations,
 *      or honestly preserves uncertainty when extra 2D pixels do not help.
 */

import * as fs from 'fs';
import * as path from 'path';
import { App, K, Term, V, termEquals, termKey } from '../core/term';
import { UniversalECN } from '../core/universalEngine';
import {
  classifySpatialOutcome,
  createSpatialGeoPack,
  parseSpatialGeo,
} from '../domains/spatialGeoPack';
import {
  PlanarAdapterOptions,
  PlanarPerceptionResult,
  UncertainObservation,
  assertOpaqueRgba,
  decodeAndValidateOpaquePng,
  extractPlanarObservationsFromPngBuffer,
} from './planarPerceptionAdapter';
import {
  CropRect,
  InspectionActionName,
  SUPPLIED_INSPECTION_ACTIONS,
  downsampleRgba,
  executeInspectionAction,
  parseActiveObsTerm,
} from './activeObservationPack';
import { VisionAnswerCategory } from './planarVisionPipeline';

export interface ActiveInspectionStep {
  readonly stepIndex: number;
  readonly action: InspectionActionName;
  readonly objects: readonly [string, string];
  readonly selectedBy: 'learned-ecn-rule' | 'fixed-fallback-order';
  readonly learnedRuleIds: readonly string[];
  readonly cropRect: CropRect;
  readonly cropPngFilename?: string;
  readonly cropCertainObservations: readonly string[];
  readonly cropUncertainCount: number;
  readonly newlyAddedObservations: readonly string[];
  readonly resolvedSceneAfterStep: boolean;
}

export interface ActiveObservationEpisodeResult {
  readonly sceneId: string;
  readonly query: string;
  readonly overviewPngFilename?: string;
  readonly initialPerception: PlanarPerceptionResult;
  readonly initialAnswerCategory: VisionAnswerCategory;
  readonly initialEcnStatus: string;
  readonly inspectionsExecuted: readonly ActiveInspectionStep[];
  readonly totalInspectionsUsed: number;
  readonly learnedRuleSelectedFirst: boolean;
  readonly learnedRuleIdsUsed: readonly string[];
  readonly finalCertainObservations: readonly string[];
  readonly finalAnswerCategory: VisionAnswerCategory;
  readonly finalEcnStatus: string;
  readonly finalSpatialRuleIds: readonly string[];
  readonly finalSummary: string;
  readonly policyLearning?: {
    readonly attempted: boolean;
    readonly finalStatus?: string;
    readonly admittedRuleId?: string;
    readonly packCalls: number;
    readonly indexBuildOps: number;
  };
}

const THREE_D_PREDICATES = new Set<string>(['in_front', 'inside_3d', 'occludes']);

function uncertaintyKindToTerm(u: UncertainObservation): Term {
  const op =
    u.kind === 'horizontal-margin'
      ? 'uncertain_h'
      : u.kind === 'vertical-margin'
        ? 'uncertain_v'
        : 'uncertain_cov';
  return App(op, [V(u.objects[0]), V(u.objects[1])]);
}

function queryObjectNames(goal: Term): string[] {
  if (goal.kind !== 'app') return [];
  const names: string[] = [];
  for (const a of goal.args) {
    if (a.kind === 'const') names.push(a.value);
    else if (a.kind === 'var') names.push(a.name);
  }
  return names;
}

function isResolvedCategory(cat: VisionAnswerCategory): boolean {
  return (
    cat === 'ENTAILED-DIRECT-OBSERVATION' ||
    cat === 'ENTAILED-ECN-INFERRED' ||
    cat === 'CONTRADICTED'
  );
}

/**
 * Execution/consistency terminals that must halt the active-observation loop
 * immediately without issuing further crops or policy learning.
 */
export function isTerminalCategory(cat: VisionAnswerCategory): boolean {
  return (
    cat === 'VERIFIER-UNKNOWN' ||
    cat === 'BUDGET-BLOCKED' ||
    cat === 'INCONSISTENT-OBSERVATIONS'
  );
}

/**
 * Evaluates a spatial query against a current set of certain 2D observations
 * using `spatialEngine` + frozen `SpatialGeoPack` 3-way semantic diagnosis.
 */
async function evaluateSpatialState(
  certainObservations: readonly string[],
  uncertainObservations: readonly UncertainObservation[],
  query: string,
  spatialEngine: UniversalECN,
  problemName: string,
  maxClimbDepth = 3,
): Promise<{
  category: VisionAnswerCategory;
  ecnStatus: string;
  reusedRuleIds: readonly string[];
  summary: string;
}> {
  const certainTerms = certainObservations.map(parseSpatialGeo);
  const goalTerm = parseSpatialGeo(query);
  const directlyObserved = certainTerms.some((t) => termEquals(t, goalTerm));

  const rep = await spatialEngine.solveWithBoundedClimb(
    {
      name: problemName,
      premises: certainTerms,
      goal: goalTerm,
    },
    { maxClimbDepth, maxBranchesPerNode: 20 },
  );

  if (rep.finalStatus === 'VERIFIER-UNKNOWN') {
    return {
      category: 'VERIFIER-UNKNOWN',
      ecnStatus: rep.finalStatus,
      reusedRuleIds: rep.reusedRuleIds,
      summary: `Verifier returned UNKNOWN for ${query}.`,
    };
  }
  if (rep.finalStatus === 'BUDGET-BLOCKED') {
    return {
      category: 'BUDGET-BLOCKED',
      ecnStatus: rep.finalStatus,
      reusedRuleIds: rep.reusedRuleIds,
      summary: `Budget exhausted before deciding ${query}.`,
    };
  }
  if (
    rep.finalStatus === 'SOLVED-reused' ||
    rep.finalStatus === 'SOLVED-composed' ||
    rep.finalStatus === 'SOLVED-bricks' ||
    rep.finalStatus === 'SOLVED-climbed'
  ) {
    return directlyObserved
      ? {
          category: 'ENTAILED-DIRECT-OBSERVATION',
          ecnStatus: rep.finalStatus,
          reusedRuleIds: rep.reusedRuleIds,
          summary: `${query} is directly established by pixel observations.`,
        }
      : {
          category: 'ENTAILED-ECN-INFERRED',
          ecnStatus: rep.finalStatus,
          reusedRuleIds: rep.reusedRuleIds,
          summary: `${query} was inferred by ECN (${rep.finalStatus}) by combining pixel observations.`,
        };
  }

  // Unproved by ECN: 3-way semantic check via frozen SpatialGeoPack
  const diagPack = createSpatialGeoPack();
  const entailClass = classifySpatialOutcome(await diagPack.verify(certainTerms, goalTerm));
  const satPlusGoalClass = classifySpatialOutcome(
    await diagPack.verify([...certainTerms, goalTerm], goalTerm),
  );

  if (entailClass === 'verifier-unknown' || satPlusGoalClass === 'verifier-unknown') {
    return {
      category: 'VERIFIER-UNKNOWN',
      ecnStatus: rep.finalStatus,
      reusedRuleIds: [],
      summary: `Diagnostic check returned UNKNOWN for ${query}.`,
    };
  }
  if (entailClass === 'inconsistent-premises') {
    return {
      category: 'INCONSISTENT-OBSERVATIONS',
      ecnStatus: rep.finalStatus,
      reusedRuleIds: [],
      summary: `Observations are mutually inconsistent.`,
    };
  }
  if (entailClass === 'entailed') {
    return {
      category: 'UNPROVED-BY-ECN-ENTAILED-BY-Z3',
      ecnStatus: rep.finalStatus,
      reusedRuleIds: [],
      summary: `ECN did not derive ${query} within depth cap, though Z3 entails it.`,
    };
  }
  if (satPlusGoalClass === 'inconsistent-premises') {
    return {
      category: 'CONTRADICTED',
      ecnStatus: rep.finalStatus,
      reusedRuleIds: [],
      summary: `${query} is CONTRADICTED by the extracted 2D observations.`,
    };
  }

  const qObjs = new Set(queryObjectNames(goalTerm));
  const hasMarginUnc = uncertainObservations.some(
    (u) => qObjs.has(u.objects[0]) && qObjs.has(u.objects[1]),
  );
  if (hasMarginUnc) {
    return {
      category: 'UNCERTAIN-PERCEPTION-MARGIN',
      ecnStatus: rep.finalStatus,
      reusedRuleIds: [],
      summary: `${query} remains UNCERTAIN due to near-margin pixel boundary.`,
    };
  }
  if (goalTerm.kind === 'app' && THREE_D_PREDICATES.has(goalTerm.op)) {
    return {
      category: 'OPEN-UNOBSERVABLE-3D',
      ecnStatus: rep.finalStatus,
      reusedRuleIds: [],
      summary: `${query} is OPEN (3D depth/occlusion unobservable from a single 2D viewpoint).`,
    };
  }
  return {
    category: 'OPEN-UNDERDETERMINED',
    ecnStatus: rep.finalStatus,
    reusedRuleIds: [],
    summary: `${query} is OPEN (neither entailed nor contradicted by current 2D observations).`,
  };
}

/**
 * Runs one active-observation episode on a high-resolution rendered scene:
 *   1. Downsamples 4x to a coarse overview PNG and runs fixed pixel perception.
 *   2. Evaluates the spatial query with `spatialEngine`.
 *   3. If unresolved and coarse pixel uncertainty exists, consults `obsPolicyEngine`
 *      (shared `UniversalECN`) to select an inspection action, falling back to
 *      `fallbackOrder` if no learned rule applies.
 *   4. Executes real 1x crop PNGs until resolved or budget exhausted.
 *   5. In practice mode (`allowPolicyLearning: true`), hands the resolved
 *      observation-choice witness to `obsPolicyEngine.solveWithLearning(...)`.
 */
export async function runActiveObservationEpisode(params: {
  readonly sceneId: string;
  readonly hiResPng: Buffer;
  /** Optional; when omitted, derived from `hiResPng`. When supplied, verified to match `hiResPng`. */
  readonly hiResRgba?: Uint8Array;
  readonly hiResWidth?: number;
  readonly hiResHeight?: number;
  readonly query: string;
  readonly spatialEngine: UniversalECN;
  readonly obsPolicyEngine: UniversalECN;
  readonly fallbackOrder?: readonly InspectionActionName[];
  readonly maxInspections?: number;
  readonly allowPolicyLearning?: boolean;
  readonly saveImagesDir?: string;
  readonly adapterOptions?: PlanarAdapterOptions;
}): Promise<ActiveObservationEpisodeResult> {
  const fallbackOrder = params.fallbackOrder ?? SUPPLIED_INSPECTION_ACTIONS;
  const maxInspections = params.maxInspections ?? SUPPLIED_INSPECTION_ACTIONS.length;

  // Step 0 (AO1): Validate the original source PNG once (rejecting tRNS and any alpha < 255)
  // before any downsampling, cropping, or observation extraction.
  const validatedSource = decodeAndValidateOpaquePng(params.hiResPng);
  if (params.hiResWidth !== undefined && params.hiResWidth !== validatedSource.width) {
    throw new Error(
      `hiResWidth (${params.hiResWidth}) disagrees with decoded hiResPng width (${validatedSource.width})`,
    );
  }
  if (params.hiResHeight !== undefined && params.hiResHeight !== validatedSource.height) {
    throw new Error(
      `hiResHeight (${params.hiResHeight}) disagrees with decoded hiResPng height (${validatedSource.height})`,
    );
  }
  if (params.hiResRgba !== undefined) {
    assertOpaqueRgba(params.hiResRgba);
    if (
      params.hiResRgba.length !== validatedSource.rgba.length ||
      Buffer.compare(Buffer.from(params.hiResRgba), Buffer.from(validatedSource.rgba)) !== 0
    ) {
      throw new Error('hiResRgba disagrees with decoded hiResPng pixels');
    }
  }

  // Step 1: Produce genuine 4x-downsampled coarse overview PNG from the validated opaque source
  const coarse = downsampleRgba(
    validatedSource.rgba,
    validatedSource.width,
    validatedSource.height,
    4,
  );
  let overviewPngFilename: string | undefined;
  if (params.saveImagesDir) {
    fs.mkdirSync(params.saveImagesDir, { recursive: true });
    overviewPngFilename = `${params.sceneId}_overview.png`;
    fs.writeFileSync(path.join(params.saveImagesDir, overviewPngFilename), coarse.png);
  }
  const initialPerception = extractPlanarObservationsFromPngBuffer(
    coarse.png,
    params.adapterOptions,
  );

  // Step 2: Initial spatial reasoning on coarse observations alone
  const initialEval = await evaluateSpatialState(
    initialPerception.certainObservations,
    initialPerception.uncertainObservations,
    params.query,
    params.spatialEngine,
    `${params.sceneId}:initial`,
  );

  if (isResolvedCategory(initialEval.category) || isTerminalCategory(initialEval.category)) {
    return {
      sceneId: params.sceneId,
      query: params.query,
      overviewPngFilename,
      initialPerception,
      initialAnswerCategory: initialEval.category,
      initialEcnStatus: initialEval.ecnStatus,
      inspectionsExecuted: [],
      totalInspectionsUsed: 0,
      learnedRuleSelectedFirst: false,
      learnedRuleIdsUsed: [],
      finalCertainObservations: [...initialPerception.certainObservations],
      finalAnswerCategory: initialEval.category,
      finalEcnStatus: initialEval.ecnStatus,
      finalSpatialRuleIds: initialEval.reusedRuleIds,
      finalSummary: initialEval.summary,
    };
  }

  // Step 3: Identify actionable coarse 2D margin uncertainty (if any)
  const targetUnc: UncertainObservation | undefined = initialPerception.uncertainObservations[0];
  if (!targetUnc) {
    // No 2D margin uncertainty exists (e.g., OPEN-UNOBSERVABLE-3D): 2D zoom cannot help.
    return {
      sceneId: params.sceneId,
      query: params.query,
      overviewPngFilename,
      initialPerception,
      initialAnswerCategory: initialEval.category,
      initialEcnStatus: initialEval.ecnStatus,
      inspectionsExecuted: [],
      totalInspectionsUsed: 0,
      learnedRuleSelectedFirst: false,
      learnedRuleIdsUsed: [],
      finalCertainObservations: [...initialPerception.certainObservations],
      finalAnswerCategory: initialEval.category,
      finalEcnStatus: initialEval.ecnStatus,
      finalSpatialRuleIds: initialEval.reusedRuleIds,
      finalSummary: `${initialEval.summary} No actionable 2D margin uncertainty present; 0 redundant 2D crops requested.`,
    };
  }

  const [objA, objB] = targetUnc.objects;
  const uncPremise = uncertaintyKindToTerm(targetUnc);

  // Step 4: Consult shared UniversalECN viewing-policy engine (non-mutating solveCold)
  const learnedCandidates: Array<{ action: InspectionActionName; ruleIds: string[] }> = [];
  for (const act of SUPPLIED_INSPECTION_ACTIONS) {
    const goal = App('choose_action', [K(act), V(objA), V(objB)]);
    const cold = await params.obsPolicyEngine.solveCold({
      name: `${params.sceneId}:policy_query_${act}`,
      premises: [uncPremise],
      goal,
    });
    if (cold.status === 'VERIFIER-UNKNOWN' || cold.status === 'BUDGET-BLOCKED') {
      return {
        sceneId: params.sceneId,
        query: params.query,
        overviewPngFilename,
        initialPerception,
        initialAnswerCategory: initialEval.category,
        initialEcnStatus: initialEval.ecnStatus,
        inspectionsExecuted: [],
        totalInspectionsUsed: 0,
        learnedRuleSelectedFirst: false,
        learnedRuleIdsUsed: [],
        finalCertainObservations: [...initialPerception.certainObservations],
        finalAnswerCategory: cold.status,
        finalEcnStatus: cold.status,
        finalSpatialRuleIds: [],
        finalSummary: `Halted during viewing-policy selection due to ${cold.status} (0 crops executed).`,
      };
    }
    if (cold.status === 'SOLVED-reused' || cold.status === 'SOLVED-composed') {
      learnedCandidates.push({ action: act, ruleIds: [...cold.reusedRuleIds] });
    }
  }

  const orderedPlan: Array<{
    action: InspectionActionName;
    selectedBy: 'learned-ecn-rule' | 'fixed-fallback-order';
    learnedRuleIds: string[];
  }> = [];
  const seenActions = new Set<InspectionActionName>();
  for (const lc of learnedCandidates) {
    if (!seenActions.has(lc.action)) {
      seenActions.add(lc.action);
      orderedPlan.push({
        action: lc.action,
        selectedBy: 'learned-ecn-rule',
        learnedRuleIds: lc.ruleIds,
      });
    }
  }
  for (const act of fallbackOrder) {
    if (!seenActions.has(act)) {
      seenActions.add(act);
      orderedPlan.push({
        action: act,
        selectedBy: 'fixed-fallback-order',
        learnedRuleIds: [],
      });
    }
  }

  // Step 5: Execute real 1x crop PNGs until resolved, terminal, or inspection budget exhausted
  const mergedCertain = [...initialPerception.certainObservations];
  let remainingUncertain: UncertainObservation[] = [...initialPerception.uncertainObservations];
  const executedSteps: ActiveInspectionStep[] = [];
  let currentEval = initialEval;
  let winningAction: InspectionActionName | null = null;

  for (let i = 0; i < Math.min(maxInspections, orderedPlan.length); i++) {
    const planned = orderedPlan[i];
    const exec = executeInspectionAction(
      params.hiResPng,
      initialPerception,
      planned.action,
      objA,
      objB,
      { zoomFactor: 4, adapterOptions: params.adapterOptions },
    );

    let cropPngFilename: string | undefined;
    if (params.saveImagesDir) {
      cropPngFilename = `${params.sceneId}_step${i + 1}_${planned.action}.png`;
      fs.writeFileSync(path.join(params.saveImagesDir, cropPngFilename), exec.cropPng);
    }

    const newlyAdded: string[] = [];
    for (const obs of exec.newlyResolvedObservations) {
      if (!mergedCertain.includes(obs)) {
        mergedCertain.push(obs);
        newlyAdded.push(obs);
      }
    }

    if (newlyAdded.length > 0) {
      // Remove the resolved uncertainty for this object pair
      remainingUncertain = remainingUncertain.filter(
        (u) => !(u.objects[0] === objA && u.objects[1] === objB),
      );
      currentEval = await evaluateSpatialState(
        mergedCertain,
        remainingUncertain,
        params.query,
        params.spatialEngine,
        `${params.sceneId}:after_step_${i + 1}`,
      );
    }

    const resolvedNow = isResolvedCategory(currentEval.category);
    const terminalNow = isTerminalCategory(currentEval.category);
    executedSteps.push({
      stepIndex: i + 1,
      action: planned.action,
      objects: [objA, objB],
      selectedBy: planned.selectedBy,
      learnedRuleIds: planned.learnedRuleIds,
      cropRect: exec.cropRect,
      cropPngFilename,
      cropCertainObservations: exec.perception.certainObservations,
      cropUncertainCount: exec.perception.uncertainObservations.length,
      newlyAddedObservations: newlyAdded,
      resolvedSceneAfterStep: resolvedNow,
    });

    if (resolvedNow) {
      winningAction = planned.action;
      break;
    }
    if (terminalNow) {
      // Preserve obtained observations and step records; halt without further crops or policy learning
      break;
    }
    // If a learned rule already ran the matching 1x crop AND the crop did not clip
    // the full perimeter (for coverage checks) yet 1x pixels still report the exact
    // same sub-margin uncertainty (e.g. true 2px gap < 3px), stop rather than
    // requesting unrelated crops.
    const boxInCrop = exec.perception.detectedObjects.find((o) => o.id === objA);
    const perimeterClipped =
      targetUnc.kind === 'coverage-margin' &&
      Boolean(
        boxInCrop &&
          (boxInCrop.pixelBounds.xMin === 0 ||
            boxInCrop.pixelBounds.xMax === exec.perception.imageWidth ||
            boxInCrop.pixelBounds.yMin === 0 ||
            boxInCrop.pixelBounds.yMax === exec.perception.imageHeight),
      );
    const cropConfirmedSameMarginUnc =
      !perimeterClipped &&
      planned.selectedBy === 'learned-ecn-rule' &&
      exec.perception.uncertainObservations.some(
        (u) => u.kind === targetUnc.kind && u.objects[0] === objA && u.objects[1] === objB,
      );
    if (cropConfirmedSameMarginUnc) {
      break;
    }
  }

  // Step 6: Optional practice-time viewing rule acquisition via shared UniversalECN
  let policyLearning: ActiveObservationEpisodeResult['policyLearning'];
  if (params.allowPolicyLearning && winningAction && !isTerminalCategory(currentEval.category)) {
    const learnGoal = parseActiveObsTerm(`choose_action(${winningAction}, ${objA}, ${objB})`);
    const learnRep = await params.obsPolicyEngine.solveWithLearning({
      name: `${params.sceneId}:learn_${winningAction}`,
      premises: [uncPremise],
      goal: learnGoal,
    });
    policyLearning = {
      attempted: true,
      finalStatus: learnRep.finalStatus,
      admittedRuleId: learnRep.admittedRuleId,
      packCalls: learnRep.totalCalls,
      indexBuildOps: learnRep.indexBuildOps,
    };
  }

  const firstStep = executedSteps[0];
  return {
    sceneId: params.sceneId,
    query: params.query,
    overviewPngFilename,
    initialPerception,
    initialAnswerCategory: initialEval.category,
    initialEcnStatus: initialEval.ecnStatus,
    inspectionsExecuted: executedSteps,
    totalInspectionsUsed: executedSteps.length,
    learnedRuleSelectedFirst: Boolean(firstStep && firstStep.selectedBy === 'learned-ecn-rule'),
    learnedRuleIdsUsed: firstStep ? firstStep.learnedRuleIds : [],
    finalCertainObservations: mergedCertain,
    finalAnswerCategory: currentEval.category,
    finalEcnStatus: currentEval.ecnStatus,
    finalSpatialRuleIds: currentEval.reusedRuleIds,
    finalSummary: isTerminalCategory(currentEval.category)
      ? `Halted after ${executedSteps.length} 1x pixel inspection(s) due to terminal ${currentEval.category}. ${currentEval.summary}`
      : isResolvedCategory(currentEval.category)
        ? `Initial coarse overview was ${initialEval.category}; after ${executedSteps.length} 1x pixel inspection(s) (${executedSteps.map((s) => s.action).join(' → ')}), updated to ${currentEval.category}. ${currentEval.summary}`
        : `Initial coarse overview was ${initialEval.category}; after ${executedSteps.length} 1x pixel inspection(s) (${executedSteps.map((s) => s.action).join(' → ')}), scene honestly remains ${currentEval.category}. ${currentEval.summary}`,
    ...(policyLearning ? { policyLearning } : {}),
  };
}

export function formatRuleSignature(premises: readonly Term[], conclusion: Term): string {
  return `${premises.map(termKey).join(' ∧ ')} ⇒ ${termKey(conclusion)}`;
}
