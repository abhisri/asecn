/**
 * Runnable VL3 Visual Curriculum Demo: Acquired Image-Plane Visual Relations
 * & Pixel-to-Symbolic Multi-Hop Spatial Composition
 * (`scripts/visual_curriculum_vl3_demo.ts`).
 *
 * Demonstrates cumulative executable visual procedure acquisition on
 * `vl3-floor-v1` (40 ops = `vl2-group-floor-v1` + 1 elementary `list_head_group`,
 * zero spatial-relation primitives, zero new search family):
 *
 *   Component A — Acquired Image-Plane Visual Relation Procedures:
 *     1. Disclosed floor replay: re-acquires VL1a–VL2d (9 procedures) on `vl3-floor-v1`.
 *     2. Prerequisite control: VL3d fails (`NO_VALID_CANDIDATE`) before VL3a is acquired.
 *     3. VL3a (`VL3_LEFT_OF_10`): `(a: option<bounds>, b: option<bounds>) -> bool`
 *     4. VL3b (`VL3_ABOVE_11`): `(a: option<bounds>, b: option<bounds>) -> bool`
 *     5. VL3c (`VL3_PARTIAL_GROUPS_12`): `(img: image) -> list<list<coord>>`
 *     6. VL3d (`VL3_FILLED_LEFT_OF_PARTIAL_13`): `(img: image) -> bool` composing
 *        acquired `VL2_FILLED_GROUPS`, `VL3_PARTIAL_GROUPS`, `VL1_BOUNDS`, and `VL3_LEFT_OF`.
 *     7. Strict JSON freeze reload + 8/8 changed-image VL3d development probes.
 *
 *   Component B — Pixels -> Acquired Procedures -> Unchanged Shared `UniversalECN` (`SpatialGeoPack`):
 *     8. VL3e: extracts symbolic observations from raw pixels strictly via acquired
 *        procedures (zero renderer IDs or supplied bounding boxes), trains `UniversalECN`
 *        (climber-only, 1 disclosed transitivity axiom) on scene 1, evaluates 4 positive
 *        chains (including a 6-mark 5-hop longer-chain composition) against starting
 *        1-axiom shallow and non-mutating `foundation_only_bounded_climb`, refutes 2/2
 *        negative scenes, and preserves monocular 2D != 3D ambiguity (`covers_xy` does
 *        NOT entail `inside_3d` or `occludes`).
 *     9. Dual-layer causal removal/restoration (learning OFF): ablates perceptual
 *        procedures and the retained symbolic rule separately.
 *    10. 3 honest VL3d limitation/failure probes (multi-group head ambiguity,
 *        contrast reversal, and O(N^2) dense step-budget limit).
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  DEFAULT_EXECUTION_BUDGET,
  ProcedureLibrary,
  executeAcquiredProcedureById,
} from '../src/learning/procedureInterpreter';
import { ProcedureLearner } from '../src/learning/procedureLearner';
import { encodePngRgba } from '../src/vision/planarSceneRenderer';
import {
  GrayscaleImage,
  VISUAL_V2_GROUP_FLOOR_VERSION,
  VISUAL_V2_GROUP_PRIMITIVE_OPS,
  VISUAL_V3_EXTRA_OPS,
  VISUAL_V3_FLOOR_VERSION,
  VISUAL_V3_PRIMITIVE_OPS,
  VISUAL_SCALAR_CONSTANTS,
  createVisualV3PrimitiveRegistry,
  evaluateBooleanOutput,
  evaluateBoundsOutput,
  evaluateCoordMaskOutput,
  evaluateCoordPartitionOutput,
  evaluateNumericDescriptorOutput,
} from '../src/vision/learning/visualPrimitives';
import {
  VL1_DARK_TEACHING_SPECS,
  VL2C_ADJ_TEACHING_EXAMPLES,
  VL2C_GROUP_TEACHING_SPECS,
  VL2C_MERGE_STEP_TEACHING_EXAMPLES,
  VL2C_TOUCHES_GROUP_TEACHING_EXAMPLES,
  VL2D_FILLED_GROUPS_TEACHING_SPECS,
  VL2_OCCUPANCY_TEACHING_SPECS,
  VL3A_LEFT_OF_TEACHING_SPECS,
  VL3B_ABOVE_TEACHING_SPECS,
  VL3D_DEV_PROBES,
  VL3D_FILLED_LEFT_OF_PARTIAL_TEACHING_SPECS,
  VL3D_HONEST_FAILURE_PROBES,
  VL3E_SYMBOLIC_CHAIN_SCENES,
  VL3_RELATION_WORKSHEETS,
  buildBoundsRelationTrainingExamples,
  buildBoundsTrainingExamples,
  buildFilledGroupsTrainingExamples,
  buildFilledRectTrainingExamples,
  buildGroupTrainingExamples,
  buildMaskTrainingExamples,
  buildOccupancyTrainingExamples,
  buildPartialGroupsTrainingExamples,
  buildVl3dTrainingExamples,
  renderMultiMarkScene,
} from '../src/vision/learning/visualCurriculum';
import {
  Vl3AcquiredProcIds,
  evaluateVl3ePositiveScenesCold,
  extractSymbolicObservationsFromPixels,
  runVl3eSymbolicMilestone,
} from '../src/vision/learning/vl3SymbolicBridge';
import { assertOutputDirAvailable } from './visual_curriculum_demo';

export function makeUniqueVl3DefaultOutDir(now = new Date()): string {
  const dateDir = now.toISOString().slice(0, 10);
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const suffix = `${stamp}-p${process.pid}-${Math.random().toString(36).slice(2, 6)}`;
  return path.resolve(
    __dirname,
    `../runs/${dateDir}/vision-curriculum-vl3-relations-${suffix}`,
  );
}

const GROUP_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [37, 99, 235],   // blue
  [217, 119, 6],   // amber
  [124, 58, 237],  // violet
  [5, 150, 105],   // emerald
  [219, 39, 119],  // pink
  [14, 116, 144],  // cyan
];

function renderScenePng(img: GrayscaleImage, scale: number): Buffer {
  const outW = img.width * scale;
  const outH = img.height * scale;
  const rgba = new Uint8Array(outW * outH * 4);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const v = img.pixels[y * img.width + x];
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const idx = ((y * scale + dy) * outW + (x * scale + dx)) * 4;
          rgba[idx] = v;
          rgba[idx + 1] = v;
          rgba[idx + 2] = v;
          rgba[idx + 3] = 255;
        }
      }
    }
  }
  return encodePngRgba(outW, outH, rgba);
}

function renderAnnotatedGroupsPng(
  img: GrayscaleImage,
  scale: number,
  groups: ReadonlyArray<{
    readonly bounds: { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number };
    readonly isFilled: boolean;
  }>,
): Buffer {
  const outW = img.width * scale;
  const outH = img.height * scale;
  const rgba = new Uint8Array(outW * outH * 4);

  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const v = img.pixels[y * img.width + x];
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const idx = ((y * scale + dy) * outW + (x * scale + dx)) * 4;
          rgba[idx] = v;
          rgba[idx + 1] = v;
          rgba[idx + 2] = v;
          rgba[idx + 3] = 255;
        }
      }
    }
  }

  // Draw crisp 2px colored bounding-box outlines around each acquired group
  for (let gi = 0; gi < groups.length; gi++) {
    const { bounds, isFilled } = groups[gi];
    const [r, g, b] = isFilled ? [5, 150, 105] : GROUP_PALETTE[gi % GROUP_PALETTE.length];
    const x0 = bounds.minX * scale;
    const x1 = (bounds.maxX + 1) * scale - 1;
    const y0 = bounds.minY * scale;
    const y1 = (bounds.maxY + 1) * scale - 1;
    for (let px = x0; px <= x1; px++) {
      for (let t = 0; t < 2; t++) {
        const topIdx = ((y0 + t) * outW + px) * 4;
        const botIdx = ((y1 - t) * outW + px) * 4;
        if (y0 + t < outH) {
          rgba[topIdx] = r; rgba[topIdx + 1] = g; rgba[topIdx + 2] = b; rgba[topIdx + 3] = 255;
        }
        if (y1 - t >= 0) {
          rgba[botIdx] = r; rgba[botIdx + 1] = g; rgba[botIdx + 2] = b; rgba[botIdx + 3] = 255;
        }
      }
    }
    for (let py = y0; py <= y1; py++) {
      for (let t = 0; t < 2; t++) {
        const leftIdx = (py * outW + (x0 + t)) * 4;
        const rightIdx = (py * outW + (x1 - t)) * 4;
        if (x0 + t < outW) {
          rgba[leftIdx] = r; rgba[leftIdx + 1] = g; rgba[leftIdx + 2] = b; rgba[leftIdx + 3] = 255;
        }
        if (x1 - t >= 0) {
          rgba[rightIdx] = r; rgba[rightIdx + 1] = g; rgba[rightIdx + 2] = b; rgba[rightIdx + 3] = 255;
        }
      }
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

export async function runVisualCurriculumVl3Demo(outDir: string): Promise<{
  readonly reportJsonPath: string;
  readonly reportHtmlPath: string;
  readonly libraryFreezePath: string;
  readonly symbolicFreezePath: string;
  readonly summary: Record<string, unknown>;
}> {
  assertOutputDirAvailable(outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const imgDir = path.join(outDir, 'images');
  fs.mkdirSync(imgDir, { recursive: true });

  const registry = createVisualV3PrimitiveRegistry();
  const library = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  const learner = new ProcedureLearner(registry, library);

  // ── Stage 1: Disclosed Floor Replay of VL1a–VL2d on `vl3-floor-v1` ─────────
  const replayMask = learner.learnProcedure({
    lessonId: 'VL1a_replay_dark_mask',
    procedureName: 'select_dark_mark_pixels',
    idPrefix: 'VL1_MASK',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<coord>',
    trainingExamples: buildMaskTrainingExamples(VL1_DARK_TEACHING_SPECS),
    evaluateOutput: evaluateCoordMaskOutput,
  });
  if (replayMask.status !== 'ACQUIRED' || !replayMask.procedure) {
    throw new Error(`VL1a replay failed: ${replayMask.status}`);
  }

  const replayBounds = learner.learnProcedure({
    lessonId: 'VL1b_replay_bounds',
    procedureName: 'dark_mark_bounds',
    idPrefix: 'VL1_BOUNDS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'option<bounds>',
    trainingExamples: buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS),
    evaluateOutput: evaluateBoundsOutput,
  });
  if (replayBounds.status !== 'ACQUIRED' || !replayBounds.procedure) {
    throw new Error(`VL1b replay failed: ${replayBounds.status}`);
  }

  const replayOcc = learner.learnProcedure({
    lessonId: 'VL2a_replay_occupancy',
    procedureName: 'mark_bounding_box_occupancy',
    idPrefix: 'VL2_OCCUPANCY',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'num',
    trainingExamples: buildOccupancyTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
    evaluateOutput: evaluateNumericDescriptorOutput,
  });
  if (replayOcc.status !== 'ACQUIRED' || !replayOcc.procedure) {
    throw new Error(`VL2a replay failed: ${replayOcc.status}`);
  }

  const replayFilled = learner.learnProcedure({
    lessonId: 'VL2b_replay_is_filled',
    procedureName: 'is_filled_bounding_rect',
    idPrefix: 'VL2_IS_FILLED',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'bool',
    trainingExamples: buildFilledRectTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
    evaluateOutput: evaluateBooleanOutput,
  });
  if (replayFilled.status !== 'ACQUIRED' || !replayFilled.procedure) {
    throw new Error(`VL2b replay failed: ${replayFilled.status}`);
  }

  const replayAdj = learner.learnProcedure({
    lessonId: 'VL2c1_replay_adj4',
    procedureName: 'is_four_neighbor',
    idPrefix: 'VL2_ADJ',
    params: [
      { name: 'a', type: 'coord' },
      { name: 'b', type: 'coord' },
    ],
    targetReturnType: 'bool',
    trainingExamples: VL2C_ADJ_TEACHING_EXAMPLES,
    evaluateOutput: evaluateBooleanOutput,
  });
  if (replayAdj.status !== 'ACQUIRED' || !replayAdj.procedure) {
    throw new Error(`VL2c-1 replay failed: ${replayAdj.status}`);
  }

  const replayTouches = learner.learnProcedure({
    lessonId: 'VL2c2_replay_touches_group',
    procedureName: 'coord_touches_group_4',
    idPrefix: 'VL2_TOUCHES',
    params: [
      { name: 'p', type: 'coord' },
      { name: 'g', type: 'list<coord>' },
    ],
    targetReturnType: 'bool',
    trainingExamples: VL2C_TOUCHES_GROUP_TEACHING_EXAMPLES,
    evaluateOutput: evaluateBooleanOutput,
  });
  if (replayTouches.status !== 'ACQUIRED' || !replayTouches.procedure) {
    throw new Error(`VL2c-2 replay failed: ${replayTouches.status}`);
  }

  const replayMerge = learner.learnProcedure({
    lessonId: 'VL2c3_replay_merge_step',
    procedureName: 'merge_coord_into_groups_4',
    idPrefix: 'VL2_MERGE',
    params: [
      { name: 'gs', type: 'list<list<coord>>' },
      { name: 'p', type: 'coord' },
    ],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: VL2C_MERGE_STEP_TEACHING_EXAMPLES,
    evaluateOutput: evaluateCoordPartitionOutput,
  });
  if (replayMerge.status !== 'ACQUIRED' || !replayMerge.procedure) {
    throw new Error(`VL2c-3 replay failed: ${replayMerge.status}`);
  }

  const replayGroup = learner.learnProcedure({
    lessonId: 'VL2c4_replay_group',
    procedureName: 'group_foreground_4connected',
    idPrefix: 'VL2_GROUP',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: buildGroupTrainingExamples(VL2C_GROUP_TEACHING_SPECS),
    evaluateOutput: evaluateCoordPartitionOutput,
  });
  if (replayGroup.status !== 'ACQUIRED' || !replayGroup.procedure) {
    throw new Error(`VL2c-4 replay failed: ${replayGroup.status}`);
  }

  const replayFilledGroups = learner.learnProcedure({
    lessonId: 'VL2d_replay_filled_groups',
    procedureName: 'select_filled_rect_groups',
    idPrefix: 'VL2_FILLED_GROUPS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: buildFilledGroupsTrainingExamples(VL2D_FILLED_GROUPS_TEACHING_SPECS),
    evaluateOutput: evaluateCoordPartitionOutput,
  });
  if (replayFilledGroups.status !== 'ACQUIRED' || !replayFilledGroups.procedure) {
    throw new Error(`VL2d replay failed: ${replayFilledGroups.status}`);
  }

  // ── Stage 2: Initial Prerequisite Control (VL3d BEFORE VL3 must fail honestly)
  const loadFromFreeze = (frz: ReturnType<ProcedureLibrary['exportFreeze']>): ProcedureLibrary => {
    const lib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
    lib.importFreeze(frz, registry);
    return lib;
  };
  const prereqCtrlLib = loadFromFreeze(library.exportFreeze());
  const prereqCtrlLearner = new ProcedureLearner(registry, prereqCtrlLib);
  const vl3dBeforeVl3 = prereqCtrlLearner.learnProcedure({
    lessonId: 'VL3d_prereq_control_before_vl3',
    procedureName: 'is_filled_left_of_partial_before_vl3',
    idPrefix: 'VL3_CTRL',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'bool',
    trainingExamples: buildVl3dTrainingExamples(VL3D_FILLED_LEFT_OF_PARTIAL_TEACHING_SPECS),
    evaluateOutput: evaluateBooleanOutput,
  });

  // ── Stage 3: Acquire VL3a, VL3b, VL3c, VL3d ────────────────────────────────
  const vl3aOutcome = learner.learnProcedure({
    lessonId: 'VL3a_bounds_left_of',
    procedureName: 'bounds_left_of',
    idPrefix: 'VL3_LEFT_OF',
    params: [
      { name: 'a', type: 'option<bounds>' },
      { name: 'b', type: 'option<bounds>' },
    ],
    targetReturnType: 'bool',
    trainingExamples: buildBoundsRelationTrainingExamples(VL3A_LEFT_OF_TEACHING_SPECS),
    evaluateOutput: evaluateBooleanOutput,
  });
  if (vl3aOutcome.status !== 'ACQUIRED' || !vl3aOutcome.procedure) {
    throw new Error(`VL3a acquisition failed: ${vl3aOutcome.status} (${vl3aOutcome.diagnosis})`);
  }

  const vl3bOutcome = learner.learnProcedure({
    lessonId: 'VL3b_bounds_above',
    procedureName: 'bounds_above',
    idPrefix: 'VL3_ABOVE',
    params: [
      { name: 'a', type: 'option<bounds>' },
      { name: 'b', type: 'option<bounds>' },
    ],
    targetReturnType: 'bool',
    trainingExamples: buildBoundsRelationTrainingExamples(VL3B_ABOVE_TEACHING_SPECS),
    evaluateOutput: evaluateBooleanOutput,
  });
  if (vl3bOutcome.status !== 'ACQUIRED' || !vl3bOutcome.procedure) {
    throw new Error(`VL3b acquisition failed: ${vl3bOutcome.status} (${vl3bOutcome.diagnosis})`);
  }

  const vl3cOutcome = learner.learnProcedure({
    lessonId: 'VL3c_partial_groups',
    procedureName: 'select_partial_groups',
    idPrefix: 'VL3_PARTIAL_GROUPS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: buildPartialGroupsTrainingExamples(VL2D_FILLED_GROUPS_TEACHING_SPECS),
    evaluateOutput: evaluateCoordPartitionOutput,
  });
  if (vl3cOutcome.status !== 'ACQUIRED' || !vl3cOutcome.procedure) {
    throw new Error(`VL3c acquisition failed: ${vl3cOutcome.status} (${vl3cOutcome.diagnosis})`);
  }

  const vl3dOutcome = learner.learnProcedure({
    lessonId: 'VL3d_filled_left_of_partial',
    procedureName: 'is_filled_left_of_partial',
    idPrefix: 'VL3_FILLED_LEFT_OF_PARTIAL',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'bool',
    trainingExamples: buildVl3dTrainingExamples(VL3D_FILLED_LEFT_OF_PARTIAL_TEACHING_SPECS),
    evaluateOutput: evaluateBooleanOutput,
  });
  if (vl3dOutcome.status !== 'ACQUIRED' || !vl3dOutcome.procedure) {
    throw new Error(`VL3d acquisition failed: ${vl3dOutcome.status} (${vl3dOutcome.diagnosis})`);
  }

  // ── Stage 4: Strict JSON Freeze & Fresh Reload ─────────────────────────────
  const freeze = library.exportFreeze();
  const libraryFreezePath = path.join(outDir, 'vl3_procedure_library_freeze.json');
  fs.writeFileSync(libraryFreezePath, JSON.stringify(freeze, null, 2), 'utf8');
  const reloadedLib = loadFromFreeze(
    JSON.parse(fs.readFileSync(libraryFreezePath, 'utf8')),
  );

  const procIds: Vl3AcquiredProcIds = {
    maskProcId: replayMask.procedure.id,
    boundsProcId: replayBounds.procedure.id,
    isFilledProcId: replayFilled.procedure.id,
    groupProcId: replayGroup.procedure.id,
    leftOfProcId: vl3aOutcome.procedure.id,
    aboveProcId: vl3bOutcome.procedure.id,
  };
  const vl3dProcId = vl3dOutcome.procedure.id;
  const vl3cProcId = vl3cOutcome.procedure.id;
  const vl2dProcId = replayFilledGroups.procedure.id;

  // ── Stage 5: Evaluate 8 Changed-Image VL3d Perceptual Probes ───────────────
  const vl3dProbeResults = VL3D_DEV_PROBES.map((item) => {
    const rendered = renderMultiMarkScene(item.spec);
    const execRes = executeAcquiredProcedureById(
      vl3dProcId,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
      DEFAULT_EXECUTION_BUDGET,
    );
    const ext = extractSymbolicObservationsFromPixels(
      rendered.image,
      reloadedLib,
      registry,
      procIds,
    );
    const imgRel = `images/${item.spec.id}.png`;
    fs.writeFileSync(
      path.join(outDir, imgRel),
      renderAnnotatedGroupsPng(rendered.image, 12, ext.ok ? ext.groups : []),
    );
    const exactMatch = execRes.ok && execRes.value === item.expectedFilledLeftOfPartial;
    return {
      id: item.spec.id,
      note: item.spec.note,
      imagePath: imgRel,
      expected: item.expectedFilledLeftOfPartial,
      predicted: execRes.ok ? execRes.value : null,
      exactMatch,
      stepsUsed: execRes.stepsUsed,
      calledProcIds: [...new Set(execRes.callTrace.map((t) => t.procId))].sort(),
      errorCode: execRes.errorCode ?? null,
    };
  });

  // ── Stage 6: Component B (VL3e) — Pixels -> Acquired Procedures -> UniversalECN
  const vl3eReport = await runVl3eSymbolicMilestone(
    VL3E_SYMBOLIC_CHAIN_SCENES,
    reloadedLib,
    registry,
    procIds,
  );
  const symbolicFreezePath = path.join(outDir, 'vl3e_symbolic_freeze.json');
  fs.writeFileSync(
    symbolicFreezePath,
    JSON.stringify(vl3eReport.learnedSymbolicFreeze, null, 2),
    'utf8',
  );

  // Render PNG thumbnails for VL3e scenes
  const vl3eImageMap: Record<string, string> = {};
  for (const s of VL3E_SYMBOLIC_CHAIN_SCENES) {
    const rendered = renderMultiMarkScene(s.scene);
    const ext = extractSymbolicObservationsFromPixels(
      rendered.image,
      reloadedLib,
      registry,
      procIds,
    );
    const imgRel = `images/${s.id}.png`;
    fs.writeFileSync(
      path.join(outDir, imgRel),
      renderAnnotatedGroupsPng(rendered.image, 11, ext.ok ? ext.groups : []),
    );
    vl3eImageMap[s.id] = imgRel;
  }

  // ── Stage 7: Dual-Layer Causal Removal & Restoration (Learning OFF) ────────
  const evalVl3dProbesCount = (lib: ProcedureLibrary): { passed: number; failedCodes: string[] } => {
    let passed = 0;
    const failedCodes: string[] = [];
    for (const item of VL3D_DEV_PROBES) {
      const rendered = renderMultiMarkScene(item.spec);
      const r = executeAcquiredProcedureById(
        vl3dProcId,
        { observation: rendered.image, query: null },
        lib,
        registry,
        DEFAULT_EXECUTION_BUDGET,
      );
      if (r.ok && r.value === item.expectedFilledLeftOfPartial) {
        passed++;
      } else if (r.errorCode) {
        failedCodes.push(r.errorCode);
      }
    }
    return { passed, failedCodes: [...new Set(failedCodes)] };
  };

  const perceptualAblationsVl3d: Array<{
    readonly targetProcId: string;
    readonly before: number;
    readonly disabled: number;
    readonly restored: number;
    readonly disabledErrorCodes: readonly string[];
  }> = [];
  for (const targetId of [
    procIds.leftOfProcId,
    vl3cProcId,
    vl2dProcId,
    procIds.groupProcId,
    procIds.boundsProcId,
    procIds.maskProcId,
  ]) {
    const abLib = loadFromFreeze(freeze);
    const before = evalVl3dProbesCount(abLib).passed;
    abLib.setLifecycleState(targetId, 'disabled');
    const dis = evalVl3dProbesCount(abLib);
    abLib.setLifecycleState(targetId, 'active');
    const restored = evalVl3dProbesCount(abLib).passed;
    perceptualAblationsVl3d.push({
      targetProcId: targetId,
      before,
      disabled: dis.passed,
      restored,
      disabledErrorCodes: dis.failedCodes,
    });
  }

  const perceptualAblationsVl3e: Array<{
    readonly targetProcId: string;
    readonly beforeSolved: number;
    readonly disabledSolved: number;
    readonly restoredSolved: number;
  }> = [];
  for (const targetId of [
    procIds.leftOfProcId,
    procIds.groupProcId,
    procIds.boundsProcId,
    procIds.maskProcId,
  ]) {
    const abLib = loadFromFreeze(freeze);
    const before = await evaluateVl3ePositiveScenesCold(
      VL3E_SYMBOLIC_CHAIN_SCENES,
      abLib,
      registry,
      procIds,
      vl3eReport.learnedSymbolicFreeze,
    );
    abLib.setLifecycleState(targetId, 'disabled');
    const dis = await evaluateVl3ePositiveScenesCold(
      VL3E_SYMBOLIC_CHAIN_SCENES,
      abLib,
      registry,
      procIds,
      vl3eReport.learnedSymbolicFreeze,
    );
    abLib.setLifecycleState(targetId, 'active');
    const restored = await evaluateVl3ePositiveScenesCold(
      VL3E_SYMBOLIC_CHAIN_SCENES,
      abLib,
      registry,
      procIds,
      vl3eReport.learnedSymbolicFreeze,
    );
    perceptualAblationsVl3e.push({
      targetProcId: targetId,
      beforeSolved: before.solved,
      disabledSolved: dis.solved,
      restoredSolved: restored.solved,
    });
  }

  const learnedRuleId = vl3eReport.symbolicAcquisition.admittedRuleId;
  const symbolicAblationBefore = await evaluateVl3ePositiveScenesCold(
    VL3E_SYMBOLIC_CHAIN_SCENES,
    reloadedLib,
    registry,
    procIds,
    vl3eReport.learnedSymbolicFreeze,
  );
  const symbolicAblationDisabled = learnedRuleId
    ? await evaluateVl3ePositiveScenesCold(
        VL3E_SYMBOLIC_CHAIN_SCENES,
        reloadedLib,
        registry,
        procIds,
        vl3eReport.learnedSymbolicFreeze,
        { deactivateSymbolicRuleId: learnedRuleId },
      )
    : symbolicAblationBefore;
  const symbolicAblationRestored = await evaluateVl3ePositiveScenesCold(
    VL3E_SYMBOLIC_CHAIN_SCENES,
    reloadedLib,
    registry,
    procIds,
    vl3eReport.learnedSymbolicFreeze,
  );

  // ── Stage 8: Honest VL3d Failure & Limitation Probes ───────────────────────
  const honestFailures = VL3D_HONEST_FAILURE_PROBES.map((spec) => {
    const rendered = renderMultiMarkScene(spec);
    const execRes = executeAcquiredProcedureById(
      vl3dProcId,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
      DEFAULT_EXECUTION_BUDGET,
    );
    const imgRel = `images/${spec.id}.png`;
    fs.writeFileSync(path.join(outDir, imgRel), renderScenePng(rendered.image, 10));
    return {
      id: spec.id,
      note: spec.note,
      imagePath: imgRel,
      ok: execRes.ok,
      predicted: execRes.ok ? execRes.value : null,
      errorCode: execRes.errorCode ?? null,
      stepsUsed: execRes.stepsUsed,
    };
  });

  // ── Stage 9: Assemble Report JSON & Visual HTML ────────────────────────────
  const vl3dProbesPassed = vl3dProbeResults.filter((r) => r.exactMatch).length;
  const report = {
    generatedAt: new Date().toISOString(),
    curriculum: 'VL3 Image-Plane Visual Relations & Pixel-to-Symbolic Spatial Composition',
    primitiveFloor: {
      priorFloorVersion: VISUAL_V2_GROUP_FLOOR_VERSION,
      priorOpCount: VISUAL_V2_GROUP_PRIMITIVE_OPS.length,
      floorVersion: VISUAL_V3_FLOOR_VERSION,
      totalOpCount: VISUAL_V3_PRIMITIVE_OPS.length,
      addedOps: VISUAL_V3_EXTRA_OPS.map((o) => ({
        op: o.op,
        family: o.family,
        argTypes: o.argTypes,
        returnType: o.returnType,
        role: o.role ?? null,
        description: o.description,
      })),
      scalarConstantsCount: VISUAL_SCALAR_CONSTANTS.length,
      disclosedFloorReplay: true,
    },
    worksheets: VL3_RELATION_WORKSHEETS,
    prerequisiteControl: {
      lessonId: vl3dBeforeVl3.lessonId,
      label: 'before VL3 (predates VL3a left_of, VL3b above, and VL3c partial groups)',
      status: vl3dBeforeVl3.status,
      candidatesEvaluated: vl3dBeforeVl3.candidatesEvaluated,
      executionsUsed: vl3dBeforeVl3.executionsUsed,
      diagnosis: vl3dBeforeVl3.diagnosis,
    },
    acquiredVl3Procedures: [vl3aOutcome, vl3bOutcome, vl3cOutcome, vl3dOutcome].map((o) => ({
      lessonId: o.lessonId,
      id: o.procedure!.id,
      name: o.procedure!.name,
      params: o.procedure!.params,
      returnType: o.procedure!.returnType,
      prettyBody: o.procedure!.prettyBody,
      dependencies: o.procedure!.dependencyIds,
      astSize: o.procedure!.astSize,
      alternatives: o.alternatives,
      candidatesEvaluated: o.candidatesEvaluated,
      candidateExecutionsUsed: o.candidateExecutionsUsed,
      preprocessingExecutionsUsed: o.preprocessingExecutionsUsed,
      executionsUsed: o.executionsUsed,
      elapsedMs: o.elapsedMs,
      failureCluesUsed: o.failureCluesUsed,
    })),
    reloadedLibraryProcedureCount: reloadedLib.getAllProcedures().length,
    vl3dProbes: {
      passed: vl3dProbesPassed,
      total: vl3dProbeResults.length,
      results: vl3dProbeResults,
    },
    vl3eSymbolicMilestone: {
      experimentDisclosure: vl3eReport.experimentDisclosure,
      disclosedSymbolicFoundationAxiom: vl3eReport.disclosedSymbolicFoundationAxiom,
      symbolicPracticeSceneId: vl3eReport.symbolicPracticeSceneId,
      symbolicAcquisition: vl3eReport.symbolicAcquisition,
      summary: vl3eReport.summary,
      positiveScenes: vl3eReport.positiveScenes.map((p) => ({
        ...p,
        imagePath: vl3eImageMap[p.id],
      })),
      negativeScenes: vl3eReport.negativeScenes.map((n) => ({
        ...n,
        imagePath: vl3eImageMap[n.id],
      })),
      monocularAmbiguity: {
        ...vl3eReport.monocularAmbiguity,
        imagePath: vl3eImageMap[vl3eReport.monocularAmbiguity.id],
      },
    },
    dualLayerCausalAblations: {
      perceptualOnVl3d: perceptualAblationsVl3d,
      perceptualOnVl3e: perceptualAblationsVl3e,
      symbolicRuleOnVl3e: {
        ruleId: learnedRuleId,
        beforeSolved: symbolicAblationBefore.solved,
        disabledSolved: symbolicAblationDisabled.solved,
        disabledPerceptualFailures: symbolicAblationDisabled.perceptualFailures,
        restoredSolved: symbolicAblationRestored.solved,
        total: symbolicAblationBefore.total,
      },
    },
    honestFailures,
  };

  const reportJsonPath = path.join(outDir, 'visual_curriculum_vl3_report.json');
  fs.writeFileSync(reportJsonPath, JSON.stringify(report, null, 2), 'utf8');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>ECN VL3 — Acquired Image-Plane Visual Relations &amp; Pixel-to-Symbolic Composition</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 24px; color: #111827; background: #f9fafb; }
    h1, h2, h3 { color: #0f172a; }
    .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 16px; margin-bottom: 18px; }
    table { border-collapse: collapse; width: 100%; font-size: 13px; }
    th, td { border: 1px solid #e5e7eb; padding: 8px; text-align: left; vertical-align: top; }
    th { background: #f3f4f6; }
    code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; background: #f3f4f6; padding: 2px 5px; border-radius: 4px; }
    .pass { color: #047857; font-weight: 600; }
    .warn { color: #b45309; font-weight: 600; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
    .thumb { image-rendering: pixelated; border: 1px solid #d1d5db; max-width: 100%; }
  </style>
</head>
<body>
  <h1>ECN VL3: Acquired Image-Plane Relations &amp; Pixel-to-Symbolic Spatial Composition</h1>
  <p><strong>Floor:</strong> <code>${escapeHtml(VISUAL_V3_FLOOR_VERSION)}</code> (${VISUAL_V3_PRIMITIVE_OPS.length} ops = <code>${escapeHtml(VISUAL_V2_GROUP_FLOOR_VERSION)}</code> + 1 elementary op <code>list_head_group</code>; zero spatial-relation primitives, zero edits to <code>src/core/</code> or <code>src/domains/</code>).</p>

  <div class="card">
    <h2>1. Acquired VL3 Visual Procedures (Reloaded 13-Procedure Library)</h2>
    <p>Initial prerequisite control (<code>VL3d</code> before VL3 — lacking <code>VL3a</code>, <code>VL3b</code>, and <code>VL3c</code>): <code>${escapeHtml(vl3dBeforeVl3.status)}</code> (${vl3dBeforeVl3.candidatesEvaluated} candidates, ${vl3dBeforeVl3.executionsUsed} executions).</p>
    <table>
      <thead><tr><th>ID</th><th>Signature</th><th>Acquired Body</th><th>Deps</th><th>Alts</th><th>Work</th></tr></thead>
      <tbody>
        ${report.acquiredVl3Procedures
          .map(
            (p) => `<tr>
          <td><code>${escapeHtml(p.id)}</code></td>
          <td><code>(${p.params.map((x) => `${x.name}: ${x.type}`).join(', ')}) -&gt; ${escapeHtml(p.returnType)}</code></td>
          <td><code>${escapeHtml(p.prettyBody)}</code></td>
          <td><code>${escapeHtml(p.dependencies.join(', ') || 'none')}</code></td>
          <td>${p.alternatives.length}</td>
          <td>${p.candidatesEvaluated} cands / ${p.executionsUsed} execs (${p.elapsedMs} ms)</td>
        </tr>`,
          )
          .join('\n')}
      </tbody>
    </table>
  </div>

  <div class="card">
    <h2>2. Changed-Image VL3d Perceptual Probes (${vl3dProbesPassed}/${vl3dProbeResults.length})</h2>
    <div class="grid">
      ${vl3dProbeResults
        .map(
          (r) => `<div class="card">
        <img class="thumb" src="${escapeHtml(r.imagePath)}" alt="${escapeHtml(r.id)}" />
        <div><strong>${escapeHtml(r.id)}</strong></div>
        <div>Expected: <code>${String(r.expected)}</code> | Predicted: <code class="${r.exactMatch ? 'pass' : 'warn'}">${String(r.predicted)}</code></div>
        <div>Steps: ${r.stepsUsed} | Calls: <code>${escapeHtml(r.calledProcIds.join(', '))}</code></div>
        <div><small>${escapeHtml(r.note)}</small></div>
      </div>`,
        )
        .join('\n')}
    </div>
  </div>

  <div class="card">
    <h2>3. Component B (VL3e): Reconstruction from Reduced Local Facts via Shared UniversalECN (SpatialGeoPack)</h2>
    <p><strong>Experiment disclosure:</strong> ${escapeHtml(vl3eReport.experimentDisclosure)}<br/>
    <strong>Disclosed symbolic foundation axiom:</strong> <code>${escapeHtml(vl3eReport.disclosedSymbolicFoundationAxiom)}</code>.<br/>
    <strong>Symbolic practice on <code>${escapeHtml(vl3eReport.symbolicPracticeSceneId)}</code>:</strong> cold <code>${escapeHtml(vl3eReport.symbolicAcquisition.coldStatus)}</code> -&gt; climber admitted <code>${escapeHtml(vl3eReport.symbolicAcquisition.admittedRuleId ?? 'none')}</code>: <code>${escapeHtml(vl3eReport.symbolicAcquisition.admittedRulePretty ?? 'none')}</code> (${vl3eReport.symbolicAcquisition.totalPackCalls} pack calls, ${vl3eReport.symbolicAcquisition.climbNodes} climb nodes).<br/>
    <strong>Positive multi-hop chains (including ${vl3eReport.summary.practiceReplayCount} practice replay; all-pairs visual matrix already answered ${vl3eReport.summary.directPixelEndpointAnsweredPositiveCount}/${vl3eReport.summary.positiveTotal} before nonlocal-edge reduction):</strong> Starting 1-axiom shallow <strong>${vl3eReport.summary.startingFoundationColdSolved}/${vl3eReport.summary.positiveTotal}</strong> -&gt; Practiced ECN shallow <strong class="pass">${vl3eReport.summary.practicedEcnColdSolved}/${vl3eReport.summary.positiveTotal}</strong> (vs. deeper non-mutating <code>foundation_only_bounded_climb</code>: <strong>${vl3eReport.summary.foundationBoundedClimbSolved}/${vl3eReport.summary.positiveTotal}</strong>).<br/>
    <strong>Negative / non-entailed scenes:</strong> <strong class="pass">${vl3eReport.summary.negativeNotEntailed}/${vl3eReport.summary.negativeTotal} not entailed</strong> (${vl3eReport.summary.negativeContradicted} contradicted, ${vl3eReport.summary.negativeOpen} open, ${vl3eReport.summary.negativeUnknown} unknown; direct pixel result false on both) | <strong>Monocular 2D != 3D ambiguity preserved (both 3D queries open):</strong> <strong class="pass">${String(vl3eReport.summary.monocularAmbiguityPreserved)}</strong>.</p>
    <table>
      <thead><tr><th>Scene</th><th>Image</th><th>Reduced Local Premises</th><th>Query</th><th>1-Axiom Shallow</th><th>Practiced Shallow</th><th>Deeper Foundation Climb</th></tr></thead>
      <tbody>
        ${vl3eReport.positiveScenes
          .map(
            (p) => `<tr>
          <td><code>${escapeHtml(p.id)}</code>${p.isPracticeReplay ? ' <small>(practice replay)</small>' : ''}</td>
          <td><img class="thumb" style="max-width:160px" src="${escapeHtml(vl3eImageMap[p.id])}" alt="${escapeHtml(p.id)}" /></td>
          <td><code>${escapeHtml(p.emittedPremises.join(', '))}</code></td>
          <td><code>${escapeHtml(p.query)}</code><br/><small>direct pixel: ${String(p.directPixelEndpointLeftOf)}</small></td>
          <td>${escapeHtml(p.startingFoundationCold.status)} (${p.startingFoundationCold.packCalls} pack calls)</td>
          <td class="pass">${escapeHtml(p.practicedEcnCold.status)} [${escapeHtml(p.practicedEcnCold.reusedRuleIds.join(','))}] (${p.practicedEcnCold.packCalls} pack calls)</td>
          <td>${escapeHtml(p.foundationBoundedClimb.status)} (${p.foundationBoundedClimb.packCalls} pack calls, ${p.foundationBoundedClimb.climbNodes} nodes)</td>
        </tr>`,
          )
          .join('\n')}
      </tbody>
    </table>
    <h3>Non-Entailed &amp; Monocular 2D != 3D Controls</h3>
    <ul>
      ${vl3eReport.negativeScenes
        .map(
          (n) => `<li><code>${escapeHtml(n.id)}</code>: query <code>${escapeHtml(n.query)}</code> (direct pixel=${String(n.directPixelEndpointLeftOf)}) -&gt; practiced cold <code>${escapeHtml(n.practicedEcnColdStatus)}</code>, outcome <code>${escapeHtml(n.z3OutcomeKind)}</code>, two-sided status <strong><code>${escapeHtml(n.semanticStatus)}</code></strong> (countermodel=${String(n.hasCountermodel)}).</li>`,
        )
        .join('\n')}
      <li><code>${escapeHtml(vl3eReport.monocularAmbiguity.id)}</code>: premises <code>${escapeHtml(vl3eReport.monocularAmbiguity.emittedPremises.join(', '))}</code> -&gt; <code>${escapeHtml(vl3eReport.monocularAmbiguity.inside3dQuery)}</code>: <code>${escapeHtml(vl3eReport.monocularAmbiguity.inside3dOutcomeKind)}</code> (<strong><code>${escapeHtml(vl3eReport.monocularAmbiguity.inside3dSemanticStatus)}</code></strong>); <code>${escapeHtml(vl3eReport.monocularAmbiguity.occludesQuery)}</code>: <code>${escapeHtml(vl3eReport.monocularAmbiguity.occludesOutcomeKind)}</code> (<strong><code>${escapeHtml(vl3eReport.monocularAmbiguity.occludesSemanticStatus)}</code></strong>).</li>
    </ul>
  </div>

  <div class="card">
    <h2>4. Dual-Layer Causal Removal &amp; Restoration (Learning OFF)</h2>
    <p><strong>Symbolic layer (<code>${escapeHtml(learnedRuleId ?? 'none')}</code>) on VL3e:</strong> ${symbolicAblationBefore.solved}/${symbolicAblationBefore.total} -&gt; ${symbolicAblationDisabled.solved}/${symbolicAblationBefore.total} (perceptual failures: ${symbolicAblationDisabled.perceptualFailures}) -&gt; ${symbolicAblationRestored.solved}/${symbolicAblationBefore.total}.</p>
    <table>
      <thead><tr><th>Ablated Visual Procedure</th><th>VL3d Probes (Before -&gt; Disabled -&gt; Restored)</th><th>VL3e Scenes (Before -&gt; Disabled -&gt; Restored)</th></tr></thead>
      <tbody>
        ${perceptualAblationsVl3d
          .map((row) => {
            const eRow = perceptualAblationsVl3e.find((x) => x.targetProcId === row.targetProcId);
            return `<tr>
            <td><code>${escapeHtml(row.targetProcId)}</code></td>
            <td>${row.before}/8 -&gt; ${row.disabled}/8 (${escapeHtml(row.disabledErrorCodes.join(', '))}) -&gt; ${row.restored}/8</td>
            <td>${eRow ? `${eRow.beforeSolved}/4 -&gt; ${eRow.disabledSolved}/4 -&gt; ${eRow.restoredSolved}/4` : 'n/a (not invoked by VL3e)'}</td>
          </tr>`;
          })
          .join('\n')}
      </tbody>
    </table>
  </div>

  <div class="card">
    <h2>5. Honest Limitation &amp; Failure Probes</h2>
    <div class="grid">
      ${honestFailures
        .map(
          (f) => `<div class="card">
        <img class="thumb" src="${escapeHtml(f.imagePath)}" alt="${escapeHtml(f.id)}" />
        <div><strong>${escapeHtml(f.id)}</strong></div>
        <div>ok=${String(f.ok)}, predicted=<code>${String(f.predicted)}</code>, error=<code>${escapeHtml(f.errorCode ?? 'none')}</code>, steps=${f.stepsUsed}</div>
        <div><small>${escapeHtml(f.note)}</small></div>
      </div>`,
        )
        .join('\n')}
    </div>
  </div>
</body>
</html>`;

  const reportHtmlPath = path.join(outDir, 'visual_curriculum_vl3_report.html');
  fs.writeFileSync(reportHtmlPath, html, 'utf8');

  return {
    reportJsonPath,
    reportHtmlPath,
    libraryFreezePath,
    symbolicFreezePath,
    summary: {
      outDir,
      vl3dProbesPassed,
      vl3dProbesTotal: vl3dProbeResults.length,
      vl3eSummary: vl3eReport.summary,
      acquiredIds: [
        vl3aOutcome.procedure.id,
        vl3bOutcome.procedure.id,
        vl3cOutcome.procedure.id,
        vl3dOutcome.procedure.id,
      ],
      learnedSymbolicRuleId: learnedRuleId,
    },
  };
}

if (require.main === module) {
  const argIdx = process.argv.indexOf('--out-dir');
  const outDir =
    argIdx >= 0 && process.argv[argIdx + 1]
      ? path.resolve(process.argv[argIdx + 1])
      : makeUniqueVl3DefaultOutDir();
  runVisualCurriculumVl3Demo(outDir)
    .then((res) => {
      console.log('VL3 visual curriculum demo completed successfully:');
      console.log(JSON.stringify(res.summary, null, 2));
      console.log(`HTML report: ${res.reportHtmlPath}`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
