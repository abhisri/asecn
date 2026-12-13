/**
 * Runnable VL2 Bounded Descriptor Demo: Visual Occupancy & Learned
 * Filled-Rectangle Classification (`scripts/visual_curriculum_vl2_demo.ts`).
 *
 * Demonstrates cumulative visual procedure acquisition building directly on
 * retained VL1 mask and tight-bounds procedures over `vl2-floor-v1`:
 *   1. Acquires VL1a (`mask`) and VL1b (`bounds`, consuming VL1a) from 0 rules.
 *   2. Prerequisite control: VL2b (`is_filled_rect`) fails (`NO_VALID_CANDIDATE`)
 *      when only VL1 mask & bounds exist in the library.
 *   3. Lesson VL2a: acquires `VL2_OCCUPANCY_3` (`image -> num`), consuming BOTH
 *      retained VL1 procedures via `call_proc` and surfacing alternatives +
 *      counterexample feedback clues.
 *   4. Lesson VL2b: synthesizes `VL2_IS_FILLED_4` (`image -> bool`) consuming
 *      `VL2_OCCUPANCY_3` via `call_proc` (learned decision rule, not hand-coded).
 *   5. Strict JSON freeze export + fresh-library reload, then evaluation on
 *      8 changed-image probes with live 3-level `callTrace` verification.
 *   6. Multi-layer causal dependency removal & restoration (learning OFF):
 *      disabling VL2a, VL1b, or VL1a breaks downstream probes (`8/8 -> 0/8`);
 *      restoration recovers `8/8`.
 *   7. Honest failure probes: contrast-reversed light-on-dark rectangle and
 *      single-speckle sensitivity boundary.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  ProcedureLibrary,
  executeAcquiredProcedureById,
} from '../src/learning/procedureInterpreter';
import { DEFAULT_SYNTHESIS_LIMITS, ProcedureLearner } from '../src/learning/procedureLearner';
import { encodePngRgba } from '../src/vision/planarSceneRenderer';
import {
  BoundsRecord,
  GrayscaleImage,
  PixelCoord,
  VISUAL_FLOOR_VERSION,
  VISUAL_PRIMITIVE_OPS,
  VISUAL_SCALAR_CONSTANTS,
  VISUAL_V2_EXTRA_OPS,
  VISUAL_V2_FLOOR_VERSION,
  VISUAL_V2_PRIMITIVE_OPS,
  createVisualV2PrimitiveRegistry,
  evaluateBooleanOutput,
  evaluateBoundsOutput,
  evaluateCoordMaskOutput,
  evaluateNumericDescriptorOutput,
} from '../src/vision/learning/visualPrimitives';
import {
  MarkSceneSpec,
  VL2_DEV_PROBES,
  VL2_HONEST_FAILURE_PROBES,
  VL2_OCCUPANCY_TEACHING_SPECS,
  VL2_WORKSHEETS,
  VL1_DARK_TEACHING_SPECS,
  buildBoundsTrainingExamples,
  buildFilledRectTrainingExamples,
  buildMaskTrainingExamples,
  buildOccupancyTrainingExamples,
  renderMarkScene,
} from '../src/vision/learning/visualCurriculum';
import { assertOutputDirAvailable } from './visual_curriculum_demo';

export function makeUniqueVl2DefaultOutDir(now = new Date()): string {
  const dateDir = now.toISOString().slice(0, 10);
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const suffix = `${stamp}-p${process.pid}-${Math.random().toString(36).slice(2, 6)}`;
  return path.resolve(
    __dirname,
    `../runs/${dateDir}/vision-curriculum-vl2-occupancy-${suffix}`,
  );
}

function renderOverlayPng(
  img: GrayscaleImage,
  scale: number,
  maskCoords?: readonly PixelCoord[],
  bounds?: BoundsRecord | null,
): Buffer {
  const outW = img.width * scale;
  const outH = img.height * scale;
  const rgba = new Uint8Array(outW * outH * 4);
  const maskSet = new Set((maskCoords ?? []).map((c) => `${c.x},${c.y}`));

  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const g = img.pixels[y * img.width + x];
      const inMask = maskSet.has(`${x},${y}`);
      const r = inMask ? Math.min(255, Math.round(g * 0.45 + 32)) : g;
      const gr = inMask ? Math.min(255, Math.round(g * 0.45 + 150)) : g;
      const b = inMask ? Math.min(255, Math.round(g * 0.45 + 220)) : g;

      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const px = x * scale + sx;
          const py = y * scale + sy;
          const idx = (py * outW + px) * 4;
          rgba[idx] = r;
          rgba[idx + 1] = gr;
          rgba[idx + 2] = b;
          rgba[idx + 3] = 255;
        }
      }
    }
  }

  if (bounds) {
    const bx0 = bounds.minX * scale;
    const by0 = bounds.minY * scale;
    const bx1 = (bounds.maxX + 1) * scale - 1;
    const by1 = (bounds.maxY + 1) * scale - 1;
    const setRed = (px: number, py: number): void => {
      if (px < 0 || px >= outW || py < 0 || py >= outH) return;
      const idx = (py * outW + px) * 4;
      rgba[idx] = 225;
      rgba[idx + 1] = 45;
      rgba[idx + 2] = 45;
      rgba[idx + 3] = 255;
    };
    for (let px = bx0; px <= bx1; px++) {
      setRed(px, by0);
      setRed(px, by0 + 1);
      setRed(px, by1);
      setRed(px, by1 - 1);
    }
    for (let py = by0; py <= by1; py++) {
      setRed(bx0, py);
      setRed(bx0 + 1, py);
      setRed(bx1, py);
      setRed(bx1 - 1, py);
    }
  }

  return encodePngRgba(outW, outH, rgba);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface Vl2ProbeRow {
  readonly id: string;
  readonly geometry: string;
  readonly polarity: string;
  readonly size: string;
  readonly note: string;
  readonly expectedBounds: BoundsRecord | null;
  readonly expectedOccupancy: number;
  readonly expectedIsFilledRect: boolean;
  readonly maskCount: number;
  readonly predictedBounds: BoundsRecord | null;
  readonly predictedOccupancy: number | null;
  readonly occupancyExact: boolean;
  readonly occupancyErrorCode?: string;
  readonly occupancyCalledProcIds: readonly string[];
  readonly predictedIsFilledRect: boolean | null;
  readonly isFilledExact: boolean;
  readonly isFilledErrorCode?: string;
  readonly isFilledCalledProcIds: readonly string[];
  readonly imageFile: string;
}

export interface Vl2DemoSummary {
  readonly generatedAt: string;
  readonly baseFloorVersion: string;
  readonly floorVersion: string;
  readonly baseFloorOpCount: number;
  readonly addedVl2FloorOps: ReadonlyArray<{
    readonly op: string;
    readonly signature: string;
    readonly description: string;
  }>;
  readonly totalFloorOpCount: number;
  readonly suppliedConstants: readonly unknown[];
  readonly searchPatternsDisclosed: readonly string[];
  readonly worksheets: typeof VL2_WORKSHEETS;
  readonly prerequisiteControlWithoutVl2a: {
    readonly status: string;
    readonly candidatesEvaluated: number;
    readonly candidateExecutionsUsed: number;
    readonly preprocessingExecutionsUsed: number;
    readonly executionsUsed: number;
    readonly diagnosis: string;
  };
  readonly lessons: {
    readonly vl1a: ReturnType<ProcedureLearner['learnProcedure']>;
    readonly vl1b: ReturnType<ProcedureLearner['learnProcedure']>;
    readonly vl2a: ReturnType<ProcedureLearner['learnProcedure']>;
    readonly vl2b: ReturnType<ProcedureLearner['learnProcedure']>;
  };
  readonly dependencyChain: {
    readonly vl1aId: string;
    readonly vl1bId: string;
    readonly vl1bDeps: readonly string[];
    readonly vl2aId: string;
    readonly vl2aDeps: readonly string[];
    readonly vl2bId: string;
    readonly vl2bDeps: readonly string[];
    readonly downstreamDecisionProvenance: string;
  };
  readonly persistenceAndReload: {
    readonly reloadedProcedureCount: number;
    readonly teachingChecksPassCount: number;
    readonly teachingChecksTotal: number;
    readonly devProbeOccupancyPassCount: number;
    readonly devProbeIsFilledPassCount: number;
    readonly devProbesTotal: number;
    readonly devProbes: readonly Vl2ProbeRow[];
  };
  readonly removalRestorationChecks: {
    readonly disableVl2a: {
      readonly vl2bPassed: number;
      readonly vl2bTotal: number;
      readonly vl2bErrorCode: string | null;
      readonly vl1bStillPassed: number;
      readonly restoredVl2bPassed: number;
    };
    readonly disableVl1b: {
      readonly vl2aPassed: number;
      readonly vl2bPassed: number;
      readonly total: number;
      readonly vl2aErrorCode: string | null;
      readonly vl2bErrorCode: string | null;
      readonly restoredVl2aPassed: number;
      readonly restoredVl2bPassed: number;
    };
    readonly disableVl1a: {
      readonly vl1bPassed: number;
      readonly vl2aPassed: number;
      readonly vl2bPassed: number;
      readonly total: number;
      readonly errorCode: string | null;
      readonly restoredAllPassed: boolean;
    };
  };
  readonly honestFailureProbes: readonly Vl2ProbeRow[];
  readonly outputFiles: {
    readonly htmlReport: string;
    readonly jsonSummary: string;
    readonly libraryFreeze: string;
  };
}

export function runVisualCurriculumVl2Demo(outDir: string): Vl2DemoSummary {
  assertOutputDirAvailable(outDir);
  const imgDir = path.join(outDir, 'images');
  fs.mkdirSync(imgDir, { recursive: true });

  const registry = createVisualV2PrimitiveRegistry();
  const library = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  const learner = new ProcedureLearner(registry, library);

  const vl1MaskExamples = buildMaskTrainingExamples(VL1_DARK_TEACHING_SPECS);
  const vl1BoundsExamples = buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS);
  const vl2OccupancyExamples = buildOccupancyTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS);
  const vl2FilledExamples = buildFilledRectTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS);

  // Step 1: Acquire VL1a (mask) and VL1b (bounds) from 0 rules on vl2-floor-v1
  const vl1a = learner.learnProcedure({
    lessonId: 'VL1a_dark_mark_mask',
    procedureName: 'select_dark_mark_pixels',
    idPrefix: 'VL1_MASK',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<coord>',
    trainingExamples: vl1MaskExamples,
    evaluateOutput: evaluateCoordMaskOutput,
  });
  if (vl1a.status !== 'ACQUIRED' || !vl1a.procedure) {
    throw new Error(`VL1a failed unexpectedly: ${vl1a.diagnosis}`);
  }

  const vl1b = learner.learnProcedure({
    lessonId: 'VL1b_dark_mark_bounds',
    procedureName: 'dark_mark_tight_bounds',
    idPrefix: 'VL1_BOUNDS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'option<bounds>',
    trainingExamples: vl1BoundsExamples,
    evaluateOutput: evaluateBoundsOutput,
  });
  if (vl1b.status !== 'ACQUIRED' || !vl1b.procedure) {
    throw new Error(`VL1b failed unexpectedly: ${vl1b.diagnosis}`);
  }

  // Step 2: Prerequisite control — attempt VL2b (is_filled_rect) BEFORE VL2a exists
  const prereqControl = learner.learnProcedure({
    lessonId: 'VL2b_prereq_control_without_occupancy',
    procedureName: 'is_filled_rect_without_occupancy',
    idPrefix: 'VL2_PREREQ',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'bool',
    trainingExamples: vl2FilledExamples,
    evaluateOutput: evaluateBooleanOutput,
    limits: { maxCandidates: 2500, maxWallMs: 5000 },
  });

  // Step 3: Acquire VL2a (reusable visual occupancy descriptor) consuming BOTH VL1a & VL1b
  const vl2a = learner.learnProcedure({
    lessonId: 'VL2a_bounding_box_occupancy',
    procedureName: 'dark_mark_bbox_occupancy',
    idPrefix: 'VL2_OCCUPANCY',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'num',
    trainingExamples: vl2OccupancyExamples,
    evaluateOutput: evaluateNumericDescriptorOutput,
    validationNotes:
      'Empirically verified on 12 contrasting dark-on-light teaching scenes (same-bounds, interleaved-size, 1x1, empty=0); not a universal proof.',
  });
  if (vl2a.status !== 'ACQUIRED' || !vl2a.procedure) {
    throw new Error(`VL2a failed unexpectedly: ${vl2a.diagnosis}`);
  }

  // Step 4: Acquire VL2b (learned downstream filled-rectangle classifier) consuming VL2a
  const vl2b = learner.learnProcedure({
    lessonId: 'VL2b_filled_rect_classifier',
    procedureName: 'is_filled_bounding_rect',
    idPrefix: 'VL2_IS_FILLED',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'bool',
    trainingExamples: vl2FilledExamples,
    evaluateOutput: evaluateBooleanOutput,
    validationNotes:
      'Learned boolean decision procedure calling retained VL2a occupancy descriptor; empirically verified on 12 contrasting teaching scenes.',
  });
  if (vl2b.status !== 'ACQUIRED' || !vl2b.procedure) {
    throw new Error(`VL2b failed unexpectedly: ${vl2b.diagnosis}`);
  }

  // Step 5: JSON freeze export & fresh-library strict reload
  const freeze = library.exportFreeze();
  const freezePath = path.join(outDir, 'vl2_procedure_library_freeze.json');
  fs.writeFileSync(freezePath, JSON.stringify(freeze, null, 2), 'utf8');

  const reloadedLib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  reloadedLib.importFreeze(JSON.parse(fs.readFileSync(freezePath, 'utf8')), registry);

  const vl1aId = vl1a.procedure.id;
  const vl1bId = vl1b.procedure.id;
  const vl2aId = vl2a.procedure.id;
  const vl2bId = vl2b.procedure.id;

  const evalSpec = (spec: MarkSceneSpec, prefix: string): Vl2ProbeRow => {
    const rendered = renderMarkScene(spec);
    const maskExec = executeAcquiredProcedureById(
      vl1aId,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
      DEFAULT_SYNTHESIS_LIMITS.executionBudget,
    );
    const boundsExec = executeAcquiredProcedureById(
      vl1bId,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
      DEFAULT_SYNTHESIS_LIMITS.executionBudget,
    );
    const occExec = executeAcquiredProcedureById(
      vl2aId,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
      DEFAULT_SYNTHESIS_LIMITS.executionBudget,
    );
    const fillExec = executeAcquiredProcedureById(
      vl2bId,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
      DEFAULT_SYNTHESIS_LIMITS.executionBudget,
    );

    const occEval = evaluateNumericDescriptorOutput(
      occExec.ok ? occExec.value : undefined,
      rendered.expectedOccupancy,
      occExec.ok,
      occExec.errorCode,
    );
    const fillEval = evaluateBooleanOutput(
      fillExec.ok ? fillExec.value : undefined,
      rendered.expectedIsFilledRect,
      fillExec.ok,
      fillExec.errorCode,
    );

    const scale = spec.width <= 16 ? 8 : spec.width <= 24 ? 6 : 5;
    const pngFile = `${prefix}_${spec.id}.png`;
    fs.writeFileSync(
      path.join(imgDir, pngFile),
      renderOverlayPng(
        rendered.image,
        scale,
        maskExec.ok ? (maskExec.value as PixelCoord[]) : undefined,
        boundsExec.ok ? (boundsExec.value as BoundsRecord | null) : null,
      ),
    );

    return {
      id: spec.id,
      geometry: spec.geometry,
      polarity: spec.polarity,
      size: `${spec.width}x${spec.height}`,
      note: spec.note,
      expectedBounds: rendered.expectedBounds,
      expectedOccupancy: Number(rendered.expectedOccupancy.toFixed(6)),
      expectedIsFilledRect: rendered.expectedIsFilledRect,
      maskCount: maskExec.ok && Array.isArray(maskExec.value) ? maskExec.value.length : 0,
      predictedBounds: boundsExec.ok ? (boundsExec.value as BoundsRecord | null) : null,
      predictedOccupancy:
        occExec.ok && typeof occExec.value === 'number'
          ? Number(occExec.value.toFixed(6))
          : null,
      occupancyExact: occEval.exactMatch,
      occupancyErrorCode: occExec.errorCode,
      occupancyCalledProcIds: occExec.calledProcIds,
      predictedIsFilledRect:
        fillExec.ok && typeof fillExec.value === 'boolean' ? fillExec.value : null,
      isFilledExact: fillEval.exactMatch,
      isFilledErrorCode: fillExec.errorCode,
      isFilledCalledProcIds: fillExec.calledProcIds,
      imageFile: `images/${pngFile}`,
    };
  };

  // Verify reloaded procedures on all 12 teaching scenes (learning OFF)
  let teachingChecksPassCount = 0;
  for (const spec of VL2_OCCUPANCY_TEACHING_SPECS) {
    const rendered = renderMarkScene(spec);
    const occExec = executeAcquiredProcedureById(
      vl2aId,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
    );
    const fillExec = executeAcquiredProcedureById(
      vl2bId,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
    );
    const okOcc = evaluateNumericDescriptorOutput(
      occExec.value,
      rendered.expectedOccupancy,
      occExec.ok,
      occExec.errorCode,
    ).exactMatch;
    const okFill = evaluateBooleanOutput(
      fillExec.value,
      rendered.expectedIsFilledRect,
      fillExec.ok,
      fillExec.errorCode,
    ).exactMatch;
    if (okOcc && okFill) teachingChecksPassCount++;
  }

  // Evaluate 8 changed-image development probes on reloaded library (learning OFF)
  const devProbes = VL2_DEV_PROBES.map((s) => evalSpec(s, 'probe'));
  const devProbeOccupancyPassCount = devProbes.filter((r) => r.occupancyExact).length;
  const devProbeIsFilledPassCount = devProbes.filter((r) => r.isFilledExact).length;

  // Step 6: Multi-layer causal dependency removal & restoration (learning OFF)
  const countPassOnDev = (
    procId: string,
    kind: 'bounds' | 'occ' | 'fill',
  ): { passed: number; firstErrorCode: string | null } => {
    let passed = 0;
    let firstErrorCode: string | null = null;
    for (const spec of VL2_DEV_PROBES) {
      const rendered = renderMarkScene(spec);
      const r = executeAcquiredProcedureById(
        procId,
        { observation: rendered.image, query: null },
        reloadedLib,
        registry,
      );
      if (!r.ok && firstErrorCode === null) firstErrorCode = r.errorCode ?? 'ERROR';
      if (kind === 'bounds') {
        if (evaluateBoundsOutput(r.value, rendered.expectedBounds, r.ok, r.errorCode).exactMatch) {
          passed++;
        }
      } else if (kind === 'occ') {
        if (
          evaluateNumericDescriptorOutput(
            r.value,
            rendered.expectedOccupancy,
            r.ok,
            r.errorCode,
          ).exactMatch
        ) {
          passed++;
        }
      } else {
        if (
          evaluateBooleanOutput(
            r.value,
            rendered.expectedIsFilledRect,
            r.ok,
            r.errorCode,
          ).exactMatch
        ) {
          passed++;
        }
      }
    }
    return { passed, firstErrorCode };
  };

  // 6a. Disable VL2a -> VL2b drops 8/8 -> 0/8 while VL1b stays 8/8; restore -> 8/8
  reloadedLib.setLifecycleState(vl2aId, 'disabled');
  const disVl2a_vl2b = countPassOnDev(vl2bId, 'fill');
  const disVl2a_vl1b = countPassOnDev(vl1bId, 'bounds');
  reloadedLib.setLifecycleState(vl2aId, 'active');
  const restVl2a_vl2b = countPassOnDev(vl2bId, 'fill');

  // 6b. Disable VL1b -> BOTH VL2a and VL2b drop 8/8 -> 0/8; restore -> 8/8
  reloadedLib.setLifecycleState(vl1bId, 'disabled');
  const disVl1b_vl2a = countPassOnDev(vl2aId, 'occ');
  const disVl1b_vl2b = countPassOnDev(vl2bId, 'fill');
  reloadedLib.setLifecycleState(vl1bId, 'active');
  const restVl1b_vl2a = countPassOnDev(vl2aId, 'occ');
  const restVl1b_vl2b = countPassOnDev(vl2bId, 'fill');

  // 6c. Disable VL1a -> ALL downstream (VL1b, VL2a, VL2b) drop 8/8 -> 0/8; restore -> 8/8
  reloadedLib.setLifecycleState(vl1aId, 'disabled');
  const disVl1a_vl1b = countPassOnDev(vl1bId, 'bounds');
  const disVl1a_vl2a = countPassOnDev(vl2aId, 'occ');
  const disVl1a_vl2b = countPassOnDev(vl2bId, 'fill');
  reloadedLib.setLifecycleState(vl1aId, 'active');
  const restVl1a_vl1b = countPassOnDev(vl1bId, 'bounds');
  const restVl1a_vl2a = countPassOnDev(vl2aId, 'occ');
  const restVl1a_vl2b = countPassOnDev(vl2bId, 'fill');

  // Step 7: Honest failure probes (learning OFF)
  const honestFailureProbes = VL2_HONEST_FAILURE_PROBES.map((s) => evalSpec(s, 'fail'));

  const jsonPath = path.join(outDir, 'vl2_occupancy_results.json');
  const htmlPath = path.join(outDir, 'vl2_occupancy_report.html');

  const summary: Vl2DemoSummary = {
    generatedAt: new Date().toISOString(),
    baseFloorVersion: VISUAL_FLOOR_VERSION,
    floorVersion: VISUAL_V2_FLOOR_VERSION,
    baseFloorOpCount: VISUAL_PRIMITIVE_OPS.length,
    addedVl2FloorOps: VISUAL_V2_EXTRA_OPS.map((op) => ({
      op: op.op,
      signature: `(${op.argTypes.join(', ')}) -> ${op.returnType}`,
      description: op.description,
    })),
    totalFloorOpCount: VISUAL_V2_PRIMITIVE_OPS.length,
    suppliedConstants: VISUAL_SCALAR_CONSTANTS.map((c) => c.value),
    searchPatternsDisclosed: [
      'Pattern 1 (list-filtering with polarity/threshold feedback) -> VL1a',
      'Pattern 2 (guarded let + map/reduce + record_constructor with observational dedup) -> VL1b',
      'Pattern 3a (guarded let-bound bottom-up arithmetic & ratio synthesis with observational dedup and denominator_too_small_or_zero / empty_input_unhandled feedback) -> VL2a',
      'Pattern 3b (guarded let-bound comparison predicate synthesis over retained scalar calls with polarity_inverted feedback) -> VL2b',
    ],
    worksheets: VL2_WORKSHEETS,
    prerequisiteControlWithoutVl2a: {
      status: prereqControl.status,
      candidatesEvaluated: prereqControl.candidatesEvaluated,
      candidateExecutionsUsed: prereqControl.candidateExecutionsUsed,
      preprocessingExecutionsUsed: prereqControl.preprocessingExecutionsUsed,
      executionsUsed: prereqControl.executionsUsed,
      diagnosis: prereqControl.diagnosis,
    },
    lessons: { vl1a, vl1b, vl2a, vl2b },
    dependencyChain: {
      vl1aId,
      vl1bId,
      vl1bDeps: vl1b.procedure.dependencyIds,
      vl2aId,
      vl2aDeps: vl2a.procedure.dependencyIds,
      vl2bId,
      vl2bDeps: vl2b.procedure.dependencyIds,
      downstreamDecisionProvenance:
        'Learned by ProcedureLearner (Pattern 3b) on 12 contrasting teaching examples — not a hand-written threshold rule.',
    },
    persistenceAndReload: {
      reloadedProcedureCount: reloadedLib.getAllProcedures().length,
      teachingChecksPassCount,
      teachingChecksTotal: VL2_OCCUPANCY_TEACHING_SPECS.length,
      devProbeOccupancyPassCount,
      devProbeIsFilledPassCount,
      devProbesTotal: devProbes.length,
      devProbes,
    },
    removalRestorationChecks: {
      disableVl2a: {
        vl2bPassed: disVl2a_vl2b.passed,
        vl2bTotal: devProbes.length,
        vl2bErrorCode: disVl2a_vl2b.firstErrorCode,
        vl1bStillPassed: disVl2a_vl1b.passed,
        restoredVl2bPassed: restVl2a_vl2b.passed,
      },
      disableVl1b: {
        vl2aPassed: disVl1b_vl2a.passed,
        vl2bPassed: disVl1b_vl2b.passed,
        total: devProbes.length,
        vl2aErrorCode: disVl1b_vl2a.firstErrorCode,
        vl2bErrorCode: disVl1b_vl2b.firstErrorCode,
        restoredVl2aPassed: restVl1b_vl2a.passed,
        restoredVl2bPassed: restVl1b_vl2b.passed,
      },
      disableVl1a: {
        vl1bPassed: disVl1a_vl1b.passed,
        vl2aPassed: disVl1a_vl2a.passed,
        vl2bPassed: disVl1a_vl2b.passed,
        total: devProbes.length,
        errorCode: disVl1a_vl2b.firstErrorCode,
        restoredAllPassed:
          restVl1a_vl1b.passed === devProbes.length &&
          restVl1a_vl2a.passed === devProbes.length &&
          restVl1a_vl2b.passed === devProbes.length,
      },
    },
    honestFailureProbes,
    outputFiles: {
      htmlReport: htmlPath,
      jsonSummary: jsonPath,
      libraryFreeze: freezePath,
    },
  };

  fs.writeFileSync(jsonPath, JSON.stringify(summary, null, 2), 'utf8');
  fs.writeFileSync(htmlPath, renderHtmlReport(summary), 'utf8');
  return summary;
}

function renderProbeCards(rows: readonly Vl2ProbeRow[]): string {
  return rows
    .map(
      (r) => `
    <div class="card ${r.occupancyExact && r.isFilledExact ? 'pass' : 'fail'}">
      <div class="card-head">
        <strong>${escapeHtml(r.id)}</strong>
        <span class="badge">${escapeHtml(r.size)} · ${escapeHtml(r.geometry)}</span>
      </div>
      <img src="${escapeHtml(r.imageFile)}" alt="${escapeHtml(r.id)}" />
      <p class="note">${escapeHtml(r.note)}</p>
      <div class="metrics">
        <div><b>Bounds:</b> <code>${escapeHtml(JSON.stringify(r.predictedBounds))}</code></div>
        <div><b>Occupancy:</b> pred=<code>${r.predictedOccupancy ?? 'ERR'}</code> vs exp=<code>${r.expectedOccupancy}</code> (${r.occupancyExact ? 'EXACT' : 'MISS'})</div>
        <div><b>Filled Rect:</b> pred=<code>${String(r.predictedIsFilledRect)}</code> vs exp=<code>${String(r.expectedIsFilledRect)}</code> (${r.isFilledExact ? 'EXACT' : 'MISS'})</div>
        <div><b>Live Call Trace:</b> <code>${escapeHtml(r.isFilledCalledProcIds.join(' → '))}</code></div>
      </div>
    </div>`,
    )
    .join('\n');
}

function renderHtmlReport(s: Vl2DemoSummary): string {
  const { vl1a, vl1b, vl2a, vl2b } = s.lessons;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>ECN VL2 Bounded Descriptor Demo — Visual Occupancy & Filled-Rectangle Classification</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 24px auto; max-width: 1120px; color: #1b1f24; line-height: 1.5; }
  h1, h2, h3 { color: #0f172a; }
  code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; }
  pre { background: #f6f8fa; border: 1px solid #d0d7de; border-radius: 6px; padding: 12px; overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 13.5px; }
  th, td { border: 1px solid #d0d7de; padding: 8px 10px; text-align: left; vertical-align: top; }
  th { background: #f6f8fa; }
  .banner { background: #eef6ff; border: 1px solid #b6d4fe; border-radius: 8px; padding: 14px 16px; margin-bottom: 18px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; margin: 14px 0; }
  .card { border: 1px solid #d0d7de; border-radius: 8px; padding: 12px; background: #fff; }
  .card.pass { border-left: 4px solid #1a7f37; }
  .card.fail { border-left: 4px solid #cf222e; }
  .card-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 8px; }
  .badge { font-size: 11.5px; background: #f1f5f9; padding: 2px 6px; border-radius: 4px; color: #475569; }
  .card img { display: block; margin: 8px auto; image-rendering: pixelated; border: 1px solid #cbd5e1; max-width: 100%; }
  .note { font-size: 12.5px; color: #475569; margin: 6px 0; }
  .metrics { font-size: 12px; line-height: 1.45; }
</style>
</head>
<body>
  <h1>ECN VL2 Bounded Descriptor Demo: Visual Occupancy &amp; Filled-Rectangle Classification</h1>
  <div class="banner">
    <strong>Scope &amp; Epistemic Boundary:</strong> Cumulative visual procedure acquisition on small dark-on-light rendered images.
    Acquired procedures carry <code>status = empirical-pass</code> on finite teaching examples (not universal formal proofs).
    Added floor operations (<code>${escapeHtml(s.floorVersion)}</code>) and Pattern 3 synthesis grammar are disclosed as supplied substrate, not discovered by ECN.
  </div>

  <h2>1. Disclosed Floor Extension (<code>${escapeHtml(s.baseFloorVersion)}</code> &rarr; <code>${escapeHtml(s.floorVersion)}</code>)</h2>
  <p>Supplied generic operations added (${s.addedVl2FloorOps.length} ops; total floor ${s.totalFloorOpCount} ops, zero supplied area/occupancy/shape primitives):</p>
  <table>
    <thead><tr><th>Op</th><th>Signature</th><th>Description</th></tr></thead>
    <tbody>
      ${s.addedVl2FloorOps
        .map(
          (o) =>
            `<tr><td><code>${escapeHtml(o.op)}</code></td><td><code>${escapeHtml(o.signature)}</code></td><td>${escapeHtml(o.description)}</td></tr>`,
        )
        .join('')}
    </tbody>
  </table>

  <h2>2. Prerequisite Control &amp; Cumulative Acquisition</h2>
  <p><strong>Prerequisite Control (VL2b without VL2a):</strong> <code>${escapeHtml(s.prerequisiteControlWithoutVl2a.status)}</code> — ${escapeHtml(s.prerequisiteControlWithoutVl2a.diagnosis)}</p>
  <table>
    <thead>
      <tr><th>Rung / ID</th><th>Dependencies</th><th>Acquired Body</th><th>Measured Work &amp; Clues</th><th>Alternatives</th></tr>
    </thead>
    <tbody>
      <tr>
        <td><b>VL1a</b><br/><code>${escapeHtml(vl1a.procedure!.id)}</code></td>
        <td><code>[]</code></td>
        <td><code>${escapeHtml(vl1a.procedure!.prettyBody)}</code></td>
        <td>cands=${vl1a.candidatesEvaluated}<br/>execs=${vl1a.candidateExecutionsUsed}+${vl1a.preprocessingExecutionsUsed}=${vl1a.executionsUsed}<br/>clues=[${escapeHtml(vl1a.failureCluesUsed.join(', '))}]</td>
        <td>${vl1a.alternatives.length}</td>
      </tr>
      <tr>
        <td><b>VL1b</b><br/><code>${escapeHtml(vl1b.procedure!.id)}</code></td>
        <td><code>[${escapeHtml(vl1b.procedure!.dependencyIds.join(', '))}]</code></td>
        <td><code>${escapeHtml(vl1b.procedure!.prettyBody)}</code></td>
        <td>cands=${vl1b.candidatesEvaluated}<br/>execs=${vl1b.candidateExecutionsUsed}+${vl1b.preprocessingExecutionsUsed}=${vl1b.executionsUsed}<br/>clues=[${escapeHtml(vl1b.failureCluesUsed.join(', '))}]</td>
        <td>${vl1b.alternatives.length}</td>
      </tr>
      <tr>
        <td><b>VL2a (Occupancy)</b><br/><code>${escapeHtml(vl2a.procedure!.id)}</code></td>
        <td><code>[${escapeHtml(vl2a.procedure!.dependencyIds.join(', '))}]</code></td>
        <td><code>${escapeHtml(vl2a.procedure!.prettyBody)}</code></td>
        <td>cands=${vl2a.candidatesEvaluated}<br/>execs=${vl2a.candidateExecutionsUsed}+${vl2a.preprocessingExecutionsUsed}=${vl2a.executionsUsed}<br/>dedup=${vl2a.deduplicatedSubexprs}<br/>clues=[${escapeHtml(vl2a.failureCluesUsed.join(', '))}]</td>
        <td>${vl2a.alternatives.length}</td>
      </tr>
      <tr>
        <td><b>VL2b (Learned Classifier)</b><br/><code>${escapeHtml(vl2b.procedure!.id)}</code></td>
        <td><code>[${escapeHtml(vl2b.procedure!.dependencyIds.join(', '))}]</code></td>
        <td><code>${escapeHtml(vl2b.procedure!.prettyBody)}</code></td>
        <td>cands=${vl2b.candidatesEvaluated}<br/>execs=${vl2b.candidateExecutionsUsed}+${vl2b.preprocessingExecutionsUsed}=${vl2b.executionsUsed}<br/>clues=[${escapeHtml(vl2b.failureCluesUsed.join(', '))}]</td>
        <td>${vl2b.alternatives.length}</td>
      </tr>
    </tbody>
  </table>
  <p><strong>Downstream Decision Provenance:</strong> ${escapeHtml(s.dependencyChain.downstreamDecisionProvenance)}</p>

  <h2>3. Reloaded Changed-Image Probes (${s.persistenceAndReload.devProbeOccupancyPassCount}/${s.persistenceAndReload.devProbesTotal} occupancy exact, ${s.persistenceAndReload.devProbeIsFilledPassCount}/${s.persistenceAndReload.devProbesTotal} filled-rect exact)</h2>
  <div class="grid">${renderProbeCards(s.persistenceAndReload.devProbes)}</div>

  <h2>4. Multi-Layer Causal Dependency Removal &amp; Restoration (Learning OFF)</h2>
  <table>
    <thead><tr><th>Disabled Dependency</th><th>Downstream Impact</th><th>Error Code</th><th>After Restoration</th></tr></thead>
    <tbody>
      <tr>
        <td><code>${escapeHtml(s.dependencyChain.vl2aId)}</code> (VL2a)</td>
        <td>VL2b: ${s.removalRestorationChecks.disableVl2a.vl2bPassed}/${s.removalRestorationChecks.disableVl2a.vl2bTotal} (VL1b unaffected: ${s.removalRestorationChecks.disableVl2a.vl1bStillPassed}/${s.removalRestorationChecks.disableVl2a.vl2bTotal})</td>
        <td><code>${escapeHtml(String(s.removalRestorationChecks.disableVl2a.vl2bErrorCode))}</code></td>
        <td>VL2b: ${s.removalRestorationChecks.disableVl2a.restoredVl2bPassed}/${s.removalRestorationChecks.disableVl2a.vl2bTotal}</td>
      </tr>
      <tr>
        <td><code>${escapeHtml(s.dependencyChain.vl1bId)}</code> (VL1b)</td>
        <td>VL2a: ${s.removalRestorationChecks.disableVl1b.vl2aPassed}/${s.removalRestorationChecks.disableVl1b.total}, VL2b: ${s.removalRestorationChecks.disableVl1b.vl2bPassed}/${s.removalRestorationChecks.disableVl1b.total}</td>
        <td><code>${escapeHtml(String(s.removalRestorationChecks.disableVl1b.vl2aErrorCode))}</code></td>
        <td>VL2a: ${s.removalRestorationChecks.disableVl1b.restoredVl2aPassed}/${s.removalRestorationChecks.disableVl1b.total}, VL2b: ${s.removalRestorationChecks.disableVl1b.restoredVl2bPassed}/${s.removalRestorationChecks.disableVl1b.total}</td>
      </tr>
      <tr>
        <td><code>${escapeHtml(s.dependencyChain.vl1aId)}</code> (VL1a)</td>
        <td>VL1b: ${s.removalRestorationChecks.disableVl1a.vl1bPassed}/${s.removalRestorationChecks.disableVl1a.total}, VL2a: ${s.removalRestorationChecks.disableVl1a.vl2aPassed}/${s.removalRestorationChecks.disableVl1a.total}, VL2b: ${s.removalRestorationChecks.disableVl1a.vl2bPassed}/${s.removalRestorationChecks.disableVl1a.total}</td>
        <td><code>${escapeHtml(String(s.removalRestorationChecks.disableVl1a.errorCode))}</code></td>
        <td>All restored: ${String(s.removalRestorationChecks.disableVl1a.restoredAllPassed)}</td>
      </tr>
    </tbody>
  </table>

  <h2>5. Honest Failure &amp; Boundary Probes</h2>
  <div class="grid">${renderProbeCards(s.honestFailureProbes)}</div>
</body>
</html>`;
}

function parseOutDirArg(): string {
  const idx = process.argv.indexOf('--outDir');
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return path.resolve(process.argv[idx + 1]);
  }
  return makeUniqueVl2DefaultOutDir();
}

if (require.main === module) {
  const outDir = parseOutDirArg();
  const summary = runVisualCurriculumVl2Demo(outDir);
  console.log('=== ECN VL2 Bounded Descriptor Demo (Occupancy + Filled-Rect Classifier) ===');
  console.log(`Floor: ${summary.floorVersion} (${summary.baseFloorOpCount} base + ${summary.addedVl2FloorOps.length} added = ${summary.totalFloorOpCount} ops)`);
  console.log(`Prereq control (VL2b without VL2a): ${summary.prerequisiteControlWithoutVl2a.status} (${summary.prerequisiteControlWithoutVl2a.candidatesEvaluated} cands, ${summary.prerequisiteControlWithoutVl2a.executionsUsed} execs)`);
  console.log(`VL1a: ${summary.lessons.vl1a.procedure!.id} => ${summary.lessons.vl1a.procedure!.prettyBody}`);
  console.log(`VL1b: ${summary.lessons.vl1b.procedure!.id} (deps=[${summary.lessons.vl1b.procedure!.dependencyIds.join(', ')}]) => ${summary.lessons.vl1b.procedure!.prettyBody}`);
  console.log(`VL2a: ${summary.lessons.vl2a.procedure!.id} (deps=[${summary.lessons.vl2a.procedure!.dependencyIds.join(', ')}]) => ${summary.lessons.vl2a.procedure!.prettyBody}`);
  console.log(`  VL2a work: cands=${summary.lessons.vl2a.candidatesEvaluated}, execs=${summary.lessons.vl2a.candidateExecutionsUsed}+${summary.lessons.vl2a.preprocessingExecutionsUsed}=${summary.lessons.vl2a.executionsUsed}, dedup=${summary.lessons.vl2a.deduplicatedSubexprs}, alts=${summary.lessons.vl2a.alternatives.length}, clues=[${summary.lessons.vl2a.failureCluesUsed.join(', ')}]`);
  console.log(`VL2b: ${summary.lessons.vl2b.procedure!.id} (deps=[${summary.lessons.vl2b.procedure!.dependencyIds.join(', ')}]) => ${summary.lessons.vl2b.procedure!.prettyBody}`);
  console.log(`  VL2b work: cands=${summary.lessons.vl2b.candidatesEvaluated}, execs=${summary.lessons.vl2b.candidateExecutionsUsed}+${summary.lessons.vl2b.preprocessingExecutionsUsed}=${summary.lessons.vl2b.executionsUsed}, alts=${summary.lessons.vl2b.alternatives.length}, clues=[${summary.lessons.vl2b.failureCluesUsed.join(', ')}]`);
  console.log(`Reloaded changed-image probes: occupancy=${summary.persistenceAndReload.devProbeOccupancyPassCount}/${summary.persistenceAndReload.devProbesTotal}, filled_rect=${summary.persistenceAndReload.devProbeIsFilledPassCount}/${summary.persistenceAndReload.devProbesTotal}`);
  console.log(`Removal checks: disable VL2a -> VL2b ${summary.removalRestorationChecks.disableVl2a.vl2bPassed}/8 -> restored ${summary.removalRestorationChecks.disableVl2a.restoredVl2bPassed}/8; disable VL1b -> VL2a ${summary.removalRestorationChecks.disableVl1b.vl2aPassed}/8, VL2b ${summary.removalRestorationChecks.disableVl1b.vl2bPassed}/8; disable VL1a -> all 0/8 -> restored=${summary.removalRestorationChecks.disableVl1a.restoredAllPassed}`);
  console.log(`HTML report: ${summary.outputFiles.htmlReport}`);
  console.log(`JSON summary: ${summary.outputFiles.jsonSummary}`);
}
