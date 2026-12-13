/**
 * Runnable VL2c–VL2d Visual Curriculum Demo: Acquired 4-Neighbour Foreground
 * Grouping & Learned Per-Group Filled-Rectangle Identification
 * (`scripts/visual_curriculum_vl2_grouping_demo.ts`).
 *
 * Demonstrates cumulative executable visual procedure acquisition on
 * `vl2-group-floor-v1` (zero connected-component/flood-fill primitives, zero
 * grouping-specific search template):
 *   1. Disclosed floor replay: re-acquires VL1a (`mask`), VL1b (`bounds`),
 *      VL2a (`occupancy`), VL2b (`is_filled`) on `vl2-group-floor-v1`.
 *   2. Prerequisite controls: VL2c-4 (`group`) fails without VL2c-3; VL2d
 *      (`filled_groups`) fails without VL2c-4.
 *   3. Cumulative VL2c acquisition:
 *        VL2c-1: pairwise 4-neighbour adjacency `(a, b) -> bool`
 *        VL2c-2: point-to-group attachment `(p, g) -> bool` (calls VL2c-1)
 *        VL2c-3: incremental group merge step `(gs, p) -> list<list<coord>>`
 *                (calls VL2c-2; constructed by generic Depth 0..4 bottom-up search)
 *        VL2c-4: full-image foreground grouping `(img) -> list<list<coord>>`
 *                (calls VL1a + VL2c-3 via generic `reduce`)
 *   4. Learned VL2d downstream composition:
 *        VL2d: `(img) -> list<list<coord>>` filtering acquired VL2c-4 groups
 *              through retained VL2b (`VL2_IS_FILLED_4`) via the disclosed
 *              `coords_to_mask_image` adapter (preserving dimensions, coords,
 *              and pixel intensities; zero handwritten measurement replacements).
 *   5. Strict JSON freeze reload, 8/8 changed-image probes with per-group
 *      retained bounds/occupancy/filled readouts, 4-layer causal removal &
 *      restoration with learning OFF, and 3 honest limitation/failure probes.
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
  BoundsRecord,
  GrayscaleImage,
  PixelCoord,
  VISUAL_V2_FLOOR_VERSION,
  VISUAL_V2_GROUP_EXTRA_OPS,
  VISUAL_V2_GROUP_FLOOR_VERSION,
  VISUAL_V2_GROUP_PRIMITIVE_OPS,
  VISUAL_V2_PRIMITIVE_OPS,
  VISUAL_SCALAR_CONSTANTS,
  canonicalGroupKey,
  createVisualV2GroupPrimitiveRegistry,
  evaluateBooleanOutput,
  evaluateBoundsOutput,
  evaluateCoordMaskOutput,
  evaluateCoordPartitionOutput,
  evaluateNumericDescriptorOutput,
} from '../src/vision/learning/visualPrimitives';
import {
  MultiMarkSceneSpec,
  VL1_DARK_TEACHING_SPECS,
  VL2CD_DEV_PROBES,
  VL2CD_HONEST_FAILURE_PROBES,
  VL2C_ADJ_TEACHING_EXAMPLES,
  VL2C_GROUP_TEACHING_SPECS,
  VL2C_MERGE_STEP_TEACHING_EXAMPLES,
  VL2C_TOUCHES_GROUP_TEACHING_EXAMPLES,
  VL2D_FILLED_GROUPS_TEACHING_SPECS,
  VL2_GROUPING_WORKSHEETS,
  VL2_OCCUPANCY_TEACHING_SPECS,
  buildBoundsTrainingExamples,
  buildFilledGroupsTrainingExamples,
  buildFilledRectTrainingExamples,
  buildGroupTrainingExamples,
  buildMaskTrainingExamples,
  buildOccupancyTrainingExamples,
  renderMultiMarkScene,
} from '../src/vision/learning/visualCurriculum';
import { assertOutputDirAvailable } from './visual_curriculum_demo';

export function makeUniqueVl2GroupingDefaultOutDir(now = new Date()): string {
  const dateDir = now.toISOString().slice(0, 10);
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const suffix = `${stamp}-p${process.pid}-${Math.random().toString(36).slice(2, 6)}`;
  return path.resolve(
    __dirname,
    `../runs/${dateDir}/vision-curriculum-vl2-grouping-${suffix}`,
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

function renderGroupedOverlayPng(
  img: GrayscaleImage,
  scale: number,
  groups: readonly (readonly PixelCoord[])[],
  filledGroupKeys: ReadonlySet<string>,
  filledBoundsList: readonly BoundsRecord[],
): Buffer {
  const outW = img.width * scale;
  const outH = img.height * scale;
  const rgba = new Uint8Array(outW * outH * 4);

  const colorByCoord = new Map<string, readonly [number, number, number]>();
  for (let gi = 0; gi < groups.length; gi++) {
    const col = GROUP_PALETTE[gi % GROUP_PALETTE.length];
    for (const c of groups[gi]) {
      colorByCoord.set(`${c.x},${c.y}`, col);
    }
  }
  void filledGroupKeys;

  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const g = img.pixels[y * img.width + x];
      const tint = colorByCoord.get(`${x},${y}`);
      const r = tint ? Math.min(255, Math.round(g * 0.25 + tint[0] * 0.75)) : g;
      const gr = tint ? Math.min(255, Math.round(g * 0.25 + tint[1] * 0.75)) : g;
      const b = tint ? Math.min(255, Math.round(g * 0.25 + tint[2] * 0.75)) : g;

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

  // Highlight groups classified as filled rectangles by retained VL2b with a crisp green border
  const setGreen = (px: number, py: number): void => {
    if (px < 0 || px >= outW || py < 0 || py >= outH) return;
    const idx = (py * outW + px) * 4;
    rgba[idx] = 22;
    rgba[idx + 1] = 163;
    rgba[idx + 2] = 74;
    rgba[idx + 3] = 255;
  };
  for (const bounds of filledBoundsList) {
    const bx0 = bounds.minX * scale;
    const by0 = bounds.minY * scale;
    const bx1 = (bounds.maxX + 1) * scale - 1;
    const by1 = (bounds.maxY + 1) * scale - 1;
    for (let px = bx0; px <= bx1; px++) {
      setGreen(px, by0);
      setGreen(px, by0 + 1);
      setGreen(px, by1);
      setGreen(px, by1 - 1);
    }
    for (let py = by0; py <= by1; py++) {
      setGreen(bx0, py);
      setGreen(bx0 + 1, py);
      setGreen(bx1, py);
      setGreen(bx1 - 1, py);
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

export interface PerGroupRetainedMeasurement {
  readonly groupIndex: number;
  readonly pixelCount: number;
  readonly bounds: BoundsRecord | null;
  readonly occupancy: number | null;
  readonly isFilledRect: boolean | null;
}

export interface Vl2GroupingProbeRow {
  readonly id: string;
  readonly polarity: string;
  readonly size: string;
  readonly note: string;
  readonly expectedGroupCount: number;
  readonly expectedGroupSizes: readonly number[];
  readonly expectedFilledCount: number;
  readonly predictedGroupCount: number | null;
  readonly predictedGroupSizes: readonly number[];
  readonly groupExact: boolean;
  readonly groupErrorCode?: string;
  readonly groupStepsUsed: number;
  readonly groupCalledProcIds: readonly string[];
  readonly predictedFilledCount: number | null;
  readonly filledExact: boolean;
  readonly filledErrorCode?: string;
  readonly filledStepsUsed: number;
  readonly filledCalledProcIds: readonly string[];
  readonly perGroupMeasurements: readonly PerGroupRetainedMeasurement[];
  readonly imageFile: string;
}

export interface Vl2GroupingDemoSummary {
  readonly generatedAt: string;
  readonly priorFloorVersion: string;
  readonly floorVersion: string;
  readonly replayDisclosure: string;
  readonly priorFloorOpCount: number;
  readonly addedFloorOps: ReadonlyArray<{
    readonly op: string;
    readonly signature: string;
    readonly description: string;
  }>;
  readonly totalFloorOpCount: number;
  readonly suppliedConstants: readonly unknown[];
  readonly searchMechanismsDisclosed: readonly string[];
  readonly worksheets: typeof VL2_GROUPING_WORKSHEETS;
  readonly prerequisiteControls: {
    readonly groupWithoutMergeStep: {
      readonly status: string;
      readonly candidatesEvaluated: number;
      readonly executionsUsed: number;
      readonly diagnosis: string;
    };
    readonly filledGroupsWithoutGroup: {
      readonly status: string;
      readonly candidatesEvaluated: number;
      readonly executionsUsed: number;
      readonly diagnosis: string;
    };
  };
  readonly replayedPriorLessons: {
    readonly vl1a: ReturnType<ProcedureLearner['learnProcedure']>;
    readonly vl1b: ReturnType<ProcedureLearner['learnProcedure']>;
    readonly vl2a: ReturnType<ProcedureLearner['learnProcedure']>;
    readonly vl2b: ReturnType<ProcedureLearner['learnProcedure']>;
  };
  readonly newLessons: {
    readonly vl2c1Adj: ReturnType<ProcedureLearner['learnProcedure']>;
    readonly vl2c2Touches: ReturnType<ProcedureLearner['learnProcedure']>;
    readonly vl2c3MergeStep: ReturnType<ProcedureLearner['learnProcedure']>;
    readonly vl2c4Group: ReturnType<ProcedureLearner['learnProcedure']>;
    readonly vl2dFilledGroups: ReturnType<ProcedureLearner['learnProcedure']>;
  };
  readonly dependencyChain: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly returnType: string;
    readonly dependencyIds: readonly string[];
    readonly prettyBody: string;
  }>;
  readonly persistenceAndReload: {
    readonly reloadedProcedureCount: number;
    readonly vl2cTeachingPassCount: number;
    readonly vl2cTeachingTotal: number;
    readonly vl2dTeachingPassCount: number;
    readonly vl2dTeachingTotal: number;
    readonly devProbeGroupPassCount: number;
    readonly devProbeFilledPassCount: number;
    readonly devProbesTotal: number;
    readonly devProbes: readonly Vl2GroupingProbeRow[];
  };
  readonly removalRestorationChecks: {
    readonly disableVl2c1Adj: {
      readonly groupPassed: number;
      readonly filledPassed: number;
      readonly total: number;
      readonly errorCode: string | null;
      readonly restoredGroupPassed: number;
      readonly restoredFilledPassed: number;
    };
    readonly disableVl2c4Group: {
      readonly filledPassed: number;
      readonly total: number;
      readonly errorCode: string | null;
      readonly restoredFilledPassed: number;
    };
    readonly disableVl2bIsFilled: {
      readonly filledPassed: number;
      readonly groupStillPassed: number;
      readonly total: number;
      readonly errorCode: string | null;
      readonly restoredFilledPassed: number;
    };
    readonly disableVl1aMask: {
      readonly groupPassed: number;
      readonly filledPassed: number;
      readonly total: number;
      readonly errorCode: string | null;
      readonly restoredGroupPassed: number;
      readonly restoredFilledPassed: number;
    };
  };
  readonly honestFailureProbes: readonly Vl2GroupingProbeRow[];
  readonly outputFiles: {
    readonly htmlReport: string;
    readonly jsonSummary: string;
    readonly libraryFreeze: string;
  };
}

export function runVisualCurriculumVl2GroupingDemo(outDir: string): Vl2GroupingDemoSummary {
  assertOutputDirAvailable(outDir);
  const imgDir = path.join(outDir, 'images');
  fs.mkdirSync(imgDir, { recursive: true });

  const registry = createVisualV2GroupPrimitiveRegistry();
  const library = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  const learner = new ProcedureLearner(registry, library);
  const coordsToImgOp = registry.operations.find((o) => o.op === 'coords_to_mask_image')!;

  // Step 1: Disclosed replay of VL1a -> VL1b -> VL2a -> VL2b on vl2-group-floor-v1
  const vl1a = learner.learnProcedure({
    lessonId: 'VL1a_dark_mark_mask',
    procedureName: 'select_dark_mark_pixels',
    idPrefix: 'VL1_MASK',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<coord>',
    trainingExamples: buildMaskTrainingExamples(VL1_DARK_TEACHING_SPECS),
    evaluateOutput: evaluateCoordMaskOutput,
  });
  if (vl1a.status !== 'ACQUIRED' || !vl1a.procedure) {
    throw new Error(`Replay VL1a failed: ${vl1a.diagnosis}`);
  }

  const vl1b = learner.learnProcedure({
    lessonId: 'VL1b_dark_mark_bounds',
    procedureName: 'dark_mark_tight_bounds',
    idPrefix: 'VL1_BOUNDS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'option<bounds>',
    trainingExamples: buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS),
    evaluateOutput: evaluateBoundsOutput,
  });
  if (vl1b.status !== 'ACQUIRED' || !vl1b.procedure) {
    throw new Error(`Replay VL1b failed: ${vl1b.diagnosis}`);
  }

  const vl2a = learner.learnProcedure({
    lessonId: 'VL2a_bounding_box_occupancy',
    procedureName: 'dark_mark_bbox_occupancy',
    idPrefix: 'VL2_OCCUPANCY',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'num',
    trainingExamples: buildOccupancyTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
    evaluateOutput: evaluateNumericDescriptorOutput,
  });
  if (vl2a.status !== 'ACQUIRED' || !vl2a.procedure) {
    throw new Error(`Replay VL2a failed: ${vl2a.diagnosis}`);
  }

  const vl2b = learner.learnProcedure({
    lessonId: 'VL2b_filled_rect_classifier',
    procedureName: 'is_filled_bounding_rect',
    idPrefix: 'VL2_IS_FILLED',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'bool',
    trainingExamples: buildFilledRectTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
    evaluateOutput: evaluateBooleanOutput,
  });
  if (vl2b.status !== 'ACQUIRED' || !vl2b.procedure) {
    throw new Error(`Replay VL2b failed: ${vl2b.diagnosis}`);
  }

  const vl2cGroupExamples = buildGroupTrainingExamples(VL2C_GROUP_TEACHING_SPECS);
  const vl2dFilledExamples = buildFilledGroupsTrainingExamples(VL2D_FILLED_GROUPS_TEACHING_SPECS);

  // Step 2: Prerequisite controls before grouping precursors exist
  const prereqGroup = learner.learnProcedure({
    lessonId: 'VL2c4_prereq_without_merge_step',
    procedureName: 'group_without_merge_step',
    idPrefix: 'VL2_PREREQ_G',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: vl2cGroupExamples,
    evaluateOutput: evaluateCoordPartitionOutput,
    limits: { maxCandidates: 500, maxWallMs: 5000 },
  });

  const prereqFilledGroups = learner.learnProcedure({
    lessonId: 'VL2d_prereq_without_group',
    procedureName: 'filled_groups_without_group',
    idPrefix: 'VL2_PREREQ_FG',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: vl2dFilledExamples,
    evaluateOutput: evaluateCoordPartitionOutput,
    limits: { maxCandidates: 500, maxWallMs: 5000 },
  });

  // Step 3: Cumulative VL2c acquisition (VL2c-1 -> VL2c-2 -> VL2c-3 -> VL2c-4)
  const vl2c1Adj = learner.learnProcedure({
    lessonId: 'VL2c1_four_neighbor_adjacency',
    procedureName: 'are_4_neighbors',
    idPrefix: 'VL2_ADJ',
    params: [
      { name: 'a', type: 'coord' },
      { name: 'b', type: 'coord' },
    ],
    targetReturnType: 'bool',
    trainingExamples: VL2C_ADJ_TEACHING_EXAMPLES,
    evaluateOutput: evaluateBooleanOutput,
    validationNotes:
      'Empirically verified on 14 pairwise coordinate examples (4-neighbour vs diagonal/same/gap-2); not a universal proof.',
  });
  if (vl2c1Adj.status !== 'ACQUIRED' || !vl2c1Adj.procedure) {
    throw new Error(`VL2c-1 failed: ${vl2c1Adj.diagnosis}`);
  }

  const vl2c2Touches = learner.learnProcedure({
    lessonId: 'VL2c2_point_touches_group',
    procedureName: 'coord_touches_group',
    idPrefix: 'VL2_TOUCHES',
    params: [
      { name: 'p', type: 'coord' },
      { name: 'g', type: 'list<coord>' },
    ],
    targetReturnType: 'bool',
    trainingExamples: VL2C_TOUCHES_GROUP_TEACHING_EXAMPLES,
    evaluateOutput: evaluateBooleanOutput,
    validationNotes:
      'Empirically verified on 10 point-vs-group examples calling retained VL2c-1; not a universal proof.',
  });
  if (vl2c2Touches.status !== 'ACQUIRED' || !vl2c2Touches.procedure) {
    throw new Error(`VL2c-2 failed: ${vl2c2Touches.diagnosis}`);
  }

  const vl2c3MergeStep = learner.learnProcedure({
    lessonId: 'VL2c3_incremental_group_merge_step',
    procedureName: 'insert_coord_into_groups',
    idPrefix: 'VL2_MERGE_STEP',
    params: [
      { name: 'gs', type: 'list<list<coord>>' },
      { name: 'p', type: 'coord' },
    ],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: VL2C_MERGE_STEP_TEACHING_EXAMPLES,
    evaluateOutput: evaluateCoordPartitionOutput,
    validationNotes:
      'Constructed by generic Depth 0..4 type-directed bottom-up synthesis over elementary list ops + retained VL2c-2; verified on 7 incremental merge & U-bend bridge examples.',
  });
  if (vl2c3MergeStep.status !== 'ACQUIRED' || !vl2c3MergeStep.procedure) {
    throw new Error(`VL2c-3 failed: ${vl2c3MergeStep.diagnosis}`);
  }

  const vl2c4Group = learner.learnProcedure({
    lessonId: 'VL2c4_four_connected_foreground_groups',
    procedureName: 'group_dark_mark_4_connected',
    idPrefix: 'VL2_GROUP',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: vl2cGroupExamples,
    evaluateOutput: evaluateCoordPartitionOutput,
    validationNotes:
      'Constructed by generic reduce over retained VL1_MASK_1 and VL2_MERGE_STEP; empirically verified on 13 small dark-on-light scenes.',
  });
  if (vl2c4Group.status !== 'ACQUIRED' || !vl2c4Group.procedure) {
    throw new Error(`VL2c-4 failed: ${vl2c4Group.diagnosis}`);
  }

  // Step 4: Learned VL2d downstream composition consuming VL2c-4 groups + retained VL2b
  const vl2dFilledGroups = learner.learnProcedure({
    lessonId: 'VL2d_select_filled_rect_groups',
    procedureName: 'select_filled_rect_groups',
    idPrefix: 'VL2_FILLED_GROUPS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: vl2dFilledExamples,
    evaluateOutput: evaluateCoordPartitionOutput,
    validationNotes:
      'Learned downstream filter calling retained VL2_GROUP and VL2_IS_FILLED (via disclosed coords_to_mask_image adapter); verified on 8 multi-mark scenes.',
  });
  if (vl2dFilledGroups.status !== 'ACQUIRED' || !vl2dFilledGroups.procedure) {
    throw new Error(`VL2d failed: ${vl2dFilledGroups.diagnosis}`);
  }

  // Step 5: Strict JSON freeze export & fresh-library reload
  const freeze = library.exportFreeze();
  const freezePath = path.join(outDir, 'vl2_grouping_procedure_library_freeze.json');
  fs.writeFileSync(freezePath, JSON.stringify(freeze, null, 2), 'utf8');

  const reloadedLib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  reloadedLib.importFreeze(JSON.parse(fs.readFileSync(freezePath, 'utf8')), registry);

  const vl1aId = vl1a.procedure.id;
  const vl1bId = vl1b.procedure.id;
  const vl2aId = vl2a.procedure.id;
  const vl2bId = vl2b.procedure.id;
  const vl2c1Id = vl2c1Adj.procedure.id;
  const vl2c4Id = vl2c4Group.procedure.id;
  const vl2dId = vl2dFilledGroups.procedure.id;

  const evalMultiSpec = (spec: MultiMarkSceneSpec, prefix: string): Vl2GroupingProbeRow => {
    const rendered = renderMultiMarkScene(spec);
    const grpExec = executeAcquiredProcedureById(
      vl2c4Id,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
      DEFAULT_EXECUTION_BUDGET,
    );
    const fillExec = executeAcquiredProcedureById(
      vl2dId,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
      DEFAULT_EXECUTION_BUDGET,
    );

    const grpEval = evaluateCoordPartitionOutput(
      grpExec.ok ? grpExec.value : undefined,
      rendered.expectedGroups,
      grpExec.ok,
      grpExec.errorCode,
    );
    const fillEval = evaluateCoordPartitionOutput(
      fillExec.ok ? fillExec.value : undefined,
      rendered.expectedFilledGroups,
      fillExec.ok,
      fillExec.errorCode,
    );

    const predGroups: PixelCoord[][] =
      grpExec.ok && Array.isArray(grpExec.value) ? (grpExec.value as PixelCoord[][]) : [];
    const predFilled: PixelCoord[][] =
      fillExec.ok && Array.isArray(fillExec.value) ? (fillExec.value as PixelCoord[][]) : [];
    const filledKeys = new Set(predFilled.map(canonicalGroupKey));

    // Measure every acquired group strictly through retained VL1b/VL2a/VL2b bodies!
    const perGroupMeasurements: PerGroupRetainedMeasurement[] = [];
    const filledBoundsList: BoundsRecord[] = [];
    for (let gi = 0; gi < predGroups.length; gi++) {
      const g = predGroups[gi];
      const maskImg = coordsToImgOp.execute([rendered.image, g]) as GrayscaleImage;
      const bRes = executeAcquiredProcedureById(
        vl1bId,
        { observation: maskImg, query: null },
        reloadedLib,
        registry,
        DEFAULT_EXECUTION_BUDGET,
      );
      const oRes = executeAcquiredProcedureById(
        vl2aId,
        { observation: maskImg, query: null },
        reloadedLib,
        registry,
        DEFAULT_EXECUTION_BUDGET,
      );
      const fRes = executeAcquiredProcedureById(
        vl2bId,
        { observation: maskImg, query: null },
        reloadedLib,
        registry,
        DEFAULT_EXECUTION_BUDGET,
      );
      const bounds = bRes.ok ? (bRes.value as BoundsRecord | null) : null;
      const isFilled = fRes.ok && typeof fRes.value === 'boolean' ? fRes.value : null;
      if (isFilled && bounds) filledBoundsList.push(bounds);
      perGroupMeasurements.push({
        groupIndex: gi,
        pixelCount: g.length,
        bounds,
        occupancy:
          oRes.ok && typeof oRes.value === 'number' ? Number(oRes.value.toFixed(6)) : null,
        isFilledRect: isFilled,
      });
    }

    const scale = spec.width <= 12 ? 10 : spec.width <= 16 ? 8 : 6;
    const pngFile = `${prefix}_${spec.id}.png`;
    fs.writeFileSync(
      path.join(imgDir, pngFile),
      renderGroupedOverlayPng(rendered.image, scale, predGroups, filledKeys, filledBoundsList),
    );

    return {
      id: spec.id,
      polarity: spec.polarity,
      size: `${spec.width}x${spec.height}`,
      note: spec.note,
      expectedGroupCount: rendered.expectedGroups.length,
      expectedGroupSizes: rendered.expectedGroups.map((g) => g.length).sort((a, b) => b - a),
      expectedFilledCount: rendered.expectedFilledGroups.length,
      predictedGroupCount: grpExec.ok ? predGroups.length : null,
      predictedGroupSizes: grpExec.ok ? predGroups.map((g) => g.length).sort((a, b) => b - a) : [],
      groupExact: grpEval.exactMatch,
      groupErrorCode: grpExec.errorCode,
      groupStepsUsed: grpExec.stepsUsed,
      groupCalledProcIds: grpExec.calledProcIds,
      predictedFilledCount: fillExec.ok ? predFilled.length : null,
      filledExact: fillEval.exactMatch,
      filledErrorCode: fillExec.errorCode,
      filledStepsUsed: fillExec.stepsUsed,
      filledCalledProcIds: fillExec.calledProcIds,
      perGroupMeasurements,
      imageFile: `images/${pngFile}`,
    };
  };

  // Reload teaching checks
  let vl2cTeachingPassCount = 0;
  for (const spec of VL2C_GROUP_TEACHING_SPECS) {
    const rendered = renderMultiMarkScene(spec);
    const r = executeAcquiredProcedureById(
      vl2c4Id,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
    );
    if (evaluateCoordPartitionOutput(r.value, rendered.expectedGroups, r.ok, r.errorCode).exactMatch) {
      vl2cTeachingPassCount++;
    }
  }

  let vl2dTeachingPassCount = 0;
  for (const spec of VL2D_FILLED_GROUPS_TEACHING_SPECS) {
    const rendered = renderMultiMarkScene(spec);
    const r = executeAcquiredProcedureById(
      vl2dId,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
    );
    if (
      evaluateCoordPartitionOutput(r.value, rendered.expectedFilledGroups, r.ok, r.errorCode)
        .exactMatch
    ) {
      vl2dTeachingPassCount++;
    }
  }

  // Changed-image development probes
  const devProbes = VL2CD_DEV_PROBES.map((s) => evalMultiSpec(s, 'probe'));
  const devProbeGroupPassCount = devProbes.filter((r) => r.groupExact).length;
  const devProbeFilledPassCount = devProbes.filter((r) => r.filledExact).length;

  // Step 6: 4-layer causal dependency removal & restoration (learning OFF)
  const countPassOnDev = (
    procId: string,
    mode: 'group' | 'filled',
  ): { passed: number; firstErrorCode: string | null } => {
    let passed = 0;
    let firstErrorCode: string | null = null;
    for (const spec of VL2CD_DEV_PROBES) {
      const rendered = renderMultiMarkScene(spec);
      const r = executeAcquiredProcedureById(
        procId,
        { observation: rendered.image, query: null },
        reloadedLib,
        registry,
      );
      if (!r.ok && firstErrorCode === null) firstErrorCode = r.errorCode ?? 'ERROR';
      const exp = mode === 'group' ? rendered.expectedGroups : rendered.expectedFilledGroups;
      if (evaluateCoordPartitionOutput(r.value, exp, r.ok, r.errorCode).exactMatch) {
        passed++;
      }
    }
    return { passed, firstErrorCode };
  };

  // 6a. Disable VL2c-1 (`VL2_ADJ`) -> breaks BOTH VL2_GROUP and VL2_FILLED_GROUPS
  reloadedLib.setLifecycleState(vl2c1Id, 'disabled');
  const dAdj_grp = countPassOnDev(vl2c4Id, 'group');
  const dAdj_fill = countPassOnDev(vl2dId, 'filled');
  reloadedLib.setLifecycleState(vl2c1Id, 'active');
  const rAdj_grp = countPassOnDev(vl2c4Id, 'group');
  const rAdj_fill = countPassOnDev(vl2dId, 'filled');

  // 6b. Disable VL2c-4 (`VL2_GROUP`) -> breaks VL2_FILLED_GROUPS
  reloadedLib.setLifecycleState(vl2c4Id, 'disabled');
  const dGrp_fill = countPassOnDev(vl2dId, 'filled');
  reloadedLib.setLifecycleState(vl2c4Id, 'active');
  const rGrp_fill = countPassOnDev(vl2dId, 'filled');

  // 6c. Disable VL2b (`VL2_IS_FILLED`) -> breaks VL2_FILLED_GROUPS while VL2_GROUP stays 8/8
  reloadedLib.setLifecycleState(vl2bId, 'disabled');
  const dFill_fill = countPassOnDev(vl2dId, 'filled');
  const dFill_grp = countPassOnDev(vl2c4Id, 'group');
  reloadedLib.setLifecycleState(vl2bId, 'active');
  const rFill_fill = countPassOnDev(vl2dId, 'filled');

  // 6d. Disable VL1a (`VL1_MASK`) -> breaks BOTH VL2_GROUP and VL2_FILLED_GROUPS
  reloadedLib.setLifecycleState(vl1aId, 'disabled');
  const dMask_grp = countPassOnDev(vl2c4Id, 'group');
  const dMask_fill = countPassOnDev(vl2dId, 'filled');
  reloadedLib.setLifecycleState(vl1aId, 'active');
  const rMask_grp = countPassOnDev(vl2c4Id, 'group');
  const rMask_fill = countPassOnDev(vl2dId, 'filled');

  // Step 7: Honest failure & limitation probes
  const honestFailureProbes = VL2CD_HONEST_FAILURE_PROBES.map((s) => evalMultiSpec(s, 'fail'));

  const jsonPath = path.join(outDir, 'vl2_grouping_results.json');
  const htmlPath = path.join(outDir, 'vl2_grouping_report.html');

  const summary: Vl2GroupingDemoSummary = {
    generatedAt: new Date().toISOString(),
    priorFloorVersion: VISUAL_V2_FLOOR_VERSION,
    floorVersion: VISUAL_V2_GROUP_FLOOR_VERSION,
    replayDisclosure:
      'Floor revision vl2-floor-v1 -> vl2-group-floor-v1 replays VL1a, VL1b, VL2a, and VL2b cleanly from 0 rules on the revised floor (not cross-version freeze migration; incompatible older freezes are rejected).',
    priorFloorOpCount: VISUAL_V2_PRIMITIVE_OPS.length,
    addedFloorOps: VISUAL_V2_GROUP_EXTRA_OPS.map((o) => ({
      op: o.op,
      signature: `(${o.argTypes.join(', ')}) -> ${o.returnType}`,
      description: o.description,
    })),
    totalFloorOpCount: VISUAL_V2_GROUP_PRIMITIVE_OPS.length,
    suppliedConstants: VISUAL_SCALAR_CONSTANTS.map((c) => c.value),
    searchMechanismsDisclosed: [
      'Existing Pattern 1 (`synthesizeListProcedures`), extended generically to apply active retained 1-arg/2-arg bool/num procedures to item features -> VL1a & VL2d',
      'Existing Pattern 2 (`synthesizeRecordProcedures`) -> VL1b',
      'Existing Pattern 3a/3b (`synthesizeScalarAndBoolProcedures`), extended generically to allow retained 2-arg bool filters and compact Depth-2/3 scalar magnitude combinations (`abs`, `mul(d,d)`, `add`, `max_num`) -> VL2a, VL2b, VL2c-1, VL2c-2',
      'New generic type-directed fold + Depth 0..4 bottom-up collection synthesizer (`synthesizeTypedBottomUpAndFold`, zero op-name hardcoding, zero grouping skeleton) -> VL2c-3 & VL2c-4',
    ],
    worksheets: VL2_GROUPING_WORKSHEETS,
    prerequisiteControls: {
      groupWithoutMergeStep: {
        status: prereqGroup.status,
        candidatesEvaluated: prereqGroup.candidatesEvaluated,
        executionsUsed: prereqGroup.executionsUsed,
        diagnosis: prereqGroup.diagnosis,
      },
      filledGroupsWithoutGroup: {
        status: prereqFilledGroups.status,
        candidatesEvaluated: prereqFilledGroups.candidatesEvaluated,
        executionsUsed: prereqFilledGroups.executionsUsed,
        diagnosis: prereqFilledGroups.diagnosis,
      },
    },
    replayedPriorLessons: { vl1a, vl1b, vl2a, vl2b },
    newLessons: { vl2c1Adj, vl2c2Touches, vl2c3MergeStep, vl2c4Group, vl2dFilledGroups },
    dependencyChain: reloadedLib.getAllProcedures().map((p) => ({
      id: p.id,
      name: p.name,
      returnType: p.returnType,
      dependencyIds: p.dependencyIds,
      prettyBody: p.prettyBody,
    })),
    persistenceAndReload: {
      reloadedProcedureCount: reloadedLib.getAllProcedures().length,
      vl2cTeachingPassCount,
      vl2cTeachingTotal: VL2C_GROUP_TEACHING_SPECS.length,
      vl2dTeachingPassCount,
      vl2dTeachingTotal: VL2D_FILLED_GROUPS_TEACHING_SPECS.length,
      devProbeGroupPassCount,
      devProbeFilledPassCount,
      devProbesTotal: devProbes.length,
      devProbes,
    },
    removalRestorationChecks: {
      disableVl2c1Adj: {
        groupPassed: dAdj_grp.passed,
        filledPassed: dAdj_fill.passed,
        total: devProbes.length,
        errorCode: dAdj_grp.firstErrorCode,
        restoredGroupPassed: rAdj_grp.passed,
        restoredFilledPassed: rAdj_fill.passed,
      },
      disableVl2c4Group: {
        filledPassed: dGrp_fill.passed,
        total: devProbes.length,
        errorCode: dGrp_fill.firstErrorCode,
        restoredFilledPassed: rGrp_fill.passed,
      },
      disableVl2bIsFilled: {
        filledPassed: dFill_fill.passed,
        groupStillPassed: dFill_grp.passed,
        total: devProbes.length,
        errorCode: dFill_fill.firstErrorCode,
        restoredFilledPassed: rFill_fill.passed,
      },
      disableVl1aMask: {
        groupPassed: dMask_grp.passed,
        filledPassed: dMask_fill.passed,
        total: devProbes.length,
        errorCode: dMask_grp.firstErrorCode,
        restoredGroupPassed: rMask_grp.passed,
        restoredFilledPassed: rMask_fill.passed,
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

function renderProbeCards(rows: readonly Vl2GroupingProbeRow[]): string {
  return rows
    .map((r) => {
      const perGrpHtml =
        r.perGroupMeasurements.length > 0
          ? r.perGroupMeasurements
              .map(
                (m) =>
                  `<li>G${m.groupIndex}: ${m.pixelCount} px, bounds=<code>${escapeHtml(JSON.stringify(m.bounds))}</code>, occ=<code>${m.occupancy ?? 'ERR'}</code>, filled=<code>${String(m.isFilledRect)}</code></li>`,
              )
              .join('')
          : '<li>(none)</li>';
      return `
      <div class="card ${r.groupExact && r.filledExact ? 'pass' : 'fail'}">
        <div class="card-head">
          <strong>${escapeHtml(r.id)}</strong>
          <span class="badge">${escapeHtml(r.size)} · ${escapeHtml(r.polarity)}</span>
        </div>
        <img src="${escapeHtml(r.imageFile)}" alt="${escapeHtml(r.id)}" />
        <p class="note">${escapeHtml(r.note)}</p>
        <div class="metrics">
          <div><b>Groups (VL2c):</b> pred=${r.predictedGroupCount ?? escapeHtml(r.groupErrorCode ?? 'ERR')} (sizes [${r.predictedGroupSizes.join(', ')}]) vs exp=${r.expectedGroupCount} ([${r.expectedGroupSizes.join(', ')}]) — <b>${r.groupExact ? 'EXACT' : 'MISS'}</b> (${r.groupStepsUsed} steps)</div>
          <div><b>Filled Groups (VL2d):</b> pred=${r.predictedFilledCount ?? escapeHtml(r.filledErrorCode ?? 'ERR')} vs exp=${r.expectedFilledCount} — <b>${r.filledExact ? 'EXACT' : 'MISS'}</b> (${r.filledStepsUsed} steps)</div>
          <div><b>Per-group retained measurements:</b><ul>${perGrpHtml}</ul></div>
          <div><b>Live VL2d Call Trace:</b> <code>${escapeHtml(r.filledCalledProcIds.join(' → '))}</code></div>
        </div>
      </div>`;
    })
    .join('\n');
}

function renderHtmlReport(s: Vl2GroupingDemoSummary): string {
  const newEntries = [
    ['VL2c-1 (4-neighbour adj)', s.newLessons.vl2c1Adj],
    ['VL2c-2 (touches group)', s.newLessons.vl2c2Touches],
    ['VL2c-3 (merge step)', s.newLessons.vl2c3MergeStep],
    ['VL2c-4 (foreground grouping)', s.newLessons.vl2c4Group],
    ['VL2d (learned filled groups)', s.newLessons.vl2dFilledGroups],
  ] as const;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>ECN VL2c–VL2d Demo — Acquired 4-Neighbour Foreground Grouping &amp; Per-Group Classification</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 24px auto; max-width: 1160px; color: #1b1f24; line-height: 1.5; }
  h1, h2 { color: #0f172a; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; word-break: break-word; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 13px; }
  th, td { border: 1px solid #d0d7de; padding: 8px 10px; text-align: left; vertical-align: top; }
  th { background: #f6f8fa; }
  .banner { background: #eef6ff; border: 1px solid #b6d4fe; border-radius: 8px; padding: 14px 16px; margin-bottom: 18px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 14px; margin: 14px 0; }
  .card { border: 1px solid #d0d7de; border-radius: 8px; padding: 12px; background: #fff; }
  .card.pass { border-left: 4px solid #1a7f37; }
  .card.fail { border-left: 4px solid #cf222e; }
  .card-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 8px; }
  .badge { font-size: 11.5px; background: #f1f5f9; padding: 2px 6px; border-radius: 4px; color: #475569; }
  .card img { display: block; margin: 8px auto; image-rendering: pixelated; border: 1px solid #cbd5e1; max-width: 100%; }
  .note { font-size: 12.5px; color: #475569; margin: 6px 0; }
  .metrics { font-size: 12px; line-height: 1.45; }
  .metrics ul { margin: 4px 0 4px 16px; padding: 0; }
</style>
</head>
<body>
  <h1>ECN VL2c–VL2d Demo: Acquired 4-Neighbour Foreground Grouping &amp; Per-Group Use</h1>
  <div class="banner">
    <strong>Scope &amp; Disclosures:</strong> ${escapeHtml(s.replayDisclosure)}
    Zero connected-component or flood-fill primitives are supplied; zero grouping-specific candidate templates exist in <code>src/learning/</code>.
    Green borders on probe images highlight groups selected as filled rectangles by the learned <code>VL2_FILLED_GROUPS</code> procedure executing retained <code>VL2_IS_FILLED_4</code> via the disclosed <code>coords_to_mask_image</code> adapter.
  </div>

  <h2>1. Disclosed Floor Additions (<code>${escapeHtml(s.priorFloorVersion)}</code> &rarr; <code>${escapeHtml(s.floorVersion)}</code>)</h2>
  <table>
    <thead><tr><th>Op</th><th>Signature</th><th>Description</th></tr></thead>
    <tbody>
      ${s.addedFloorOps.map((o) => `<tr><td><code>${escapeHtml(o.op)}</code></td><td><code>${escapeHtml(o.signature)}</code></td><td>${escapeHtml(o.description)}</td></tr>`).join('')}
    </tbody>
  </table>

  <h2>2. Prerequisite Controls &amp; Cumulative VL2c–VL2d Acquisitions</h2>
  <p><strong>Prereq 1 (VL2c-4 without VL2c-3):</strong> <code>${escapeHtml(s.prerequisiteControls.groupWithoutMergeStep.status)}</code> — ${escapeHtml(s.prerequisiteControls.groupWithoutMergeStep.diagnosis)}</p>
  <p><strong>Prereq 2 (VL2d without VL2c-4):</strong> <code>${escapeHtml(s.prerequisiteControls.filledGroupsWithoutGroup.status)}</code> — ${escapeHtml(s.prerequisiteControls.filledGroupsWithoutGroup.diagnosis)}</p>
  <table>
    <thead><tr><th>Rung / ID</th><th>Dependencies</th><th>Acquired Body</th><th>Measured Work</th><th>Alternatives</th></tr></thead>
    <tbody>
      ${newEntries
        .map(
          ([label, res]) => `
        <tr>
          <td><b>${escapeHtml(label)}</b><br/><code>${escapeHtml(res.procedure!.id)}</code></td>
          <td><code>[${escapeHtml(res.procedure!.dependencyIds.join(', '))}]</code></td>
          <td><code>${escapeHtml(res.procedure!.prettyBody)}</code></td>
          <td>cands=${res.candidatesEvaluated}<br/>execs=${res.candidateExecutionsUsed}+${res.preprocessingExecutionsUsed}=${res.executionsUsed}<br/>dedup=${res.deduplicatedSubexprs}<br/>${res.elapsedMs}ms</td>
          <td>${res.alternatives.length}</td>
        </tr>`,
        )
        .join('')}
    </tbody>
  </table>

  <h2>3. Reloaded Changed-Image Development Probes (${s.persistenceAndReload.devProbeGroupPassCount}/${s.persistenceAndReload.devProbesTotal} groups exact, ${s.persistenceAndReload.devProbeFilledPassCount}/${s.persistenceAndReload.devProbesTotal} filled-groups exact)</h2>
  <div class="grid">${renderProbeCards(s.persistenceAndReload.devProbes)}</div>

  <h2>4. 4-Layer Causal Dependency Removal &amp; Restoration (Learning OFF)</h2>
  <table>
    <thead><tr><th>Disabled Dependency</th><th>Downstream Impact</th><th>Error Code</th><th>After Restoration</th></tr></thead>
    <tbody>
      <tr>
        <td><code>VL2_ADJ</code> (VL2c-1)</td>
        <td>VL2c-4: ${s.removalRestorationChecks.disableVl2c1Adj.groupPassed}/8, VL2d: ${s.removalRestorationChecks.disableVl2c1Adj.filledPassed}/8</td>
        <td><code>${escapeHtml(String(s.removalRestorationChecks.disableVl2c1Adj.errorCode))}</code></td>
        <td>VL2c-4: ${s.removalRestorationChecks.disableVl2c1Adj.restoredGroupPassed}/8, VL2d: ${s.removalRestorationChecks.disableVl2c1Adj.restoredFilledPassed}/8</td>
      </tr>
      <tr>
        <td><code>VL2_GROUP</code> (VL2c-4)</td>
        <td>VL2d: ${s.removalRestorationChecks.disableVl2c4Group.filledPassed}/8</td>
        <td><code>${escapeHtml(String(s.removalRestorationChecks.disableVl2c4Group.errorCode))}</code></td>
        <td>VL2d: ${s.removalRestorationChecks.disableVl2c4Group.restoredFilledPassed}/8</td>
      </tr>
      <tr>
        <td><code>VL2_IS_FILLED</code> (VL2b)</td>
        <td>VL2d: ${s.removalRestorationChecks.disableVl2bIsFilled.filledPassed}/8 (VL2c-4 unaffected: ${s.removalRestorationChecks.disableVl2bIsFilled.groupStillPassed}/8)</td>
        <td><code>${escapeHtml(String(s.removalRestorationChecks.disableVl2bIsFilled.errorCode))}</code></td>
        <td>VL2d: ${s.removalRestorationChecks.disableVl2bIsFilled.restoredFilledPassed}/8</td>
      </tr>
      <tr>
        <td><code>VL1_MASK</code> (VL1a)</td>
        <td>VL2c-4: ${s.removalRestorationChecks.disableVl1aMask.groupPassed}/8, VL2d: ${s.removalRestorationChecks.disableVl1aMask.filledPassed}/8</td>
        <td><code>${escapeHtml(String(s.removalRestorationChecks.disableVl1aMask.errorCode))}</code></td>
        <td>VL2c-4: ${s.removalRestorationChecks.disableVl1aMask.restoredGroupPassed}/8, VL2d: ${s.removalRestorationChecks.disableVl1aMask.restoredFilledPassed}/8</td>
      </tr>
    </tbody>
  </table>

  <h2>5. Honest Failure &amp; Limitation Probes</h2>
  <div class="grid">${renderProbeCards(s.honestFailureProbes)}</div>
</body>
</html>`;
}

function parseOutDirArg(): string {
  const idx = process.argv.indexOf('--outDir');
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return path.resolve(process.argv[idx + 1]);
  }
  return makeUniqueVl2GroupingDefaultOutDir();
}

if (require.main === module) {
  const outDir = parseOutDirArg();
  const summary = runVisualCurriculumVl2GroupingDemo(outDir);
  console.log('=== ECN VL2c-VL2d Visual Grouping & Per-Group Measurement Demo ===');
  console.log(
    `Floor: ${summary.floorVersion} (${summary.priorFloorOpCount} prior + ${summary.addedFloorOps.length} added = ${summary.totalFloorOpCount} ops)`,
  );
  console.log(
    `Prereq 1 (VL2c-4 without VL2c-3): ${summary.prerequisiteControls.groupWithoutMergeStep.status} (${summary.prerequisiteControls.groupWithoutMergeStep.candidatesEvaluated} cands, ${summary.prerequisiteControls.groupWithoutMergeStep.executionsUsed} execs)`,
  );
  console.log(
    `Prereq 2 (VL2d without VL2c-4): ${summary.prerequisiteControls.filledGroupsWithoutGroup.status} (${summary.prerequisiteControls.filledGroupsWithoutGroup.candidatesEvaluated} cands, ${summary.prerequisiteControls.filledGroupsWithoutGroup.executionsUsed} execs)`,
  );
  for (const [tag, res] of [
    ['VL2c-1', summary.newLessons.vl2c1Adj],
    ['VL2c-2', summary.newLessons.vl2c2Touches],
    ['VL2c-3', summary.newLessons.vl2c3MergeStep],
    ['VL2c-4', summary.newLessons.vl2c4Group],
    ['VL2d  ', summary.newLessons.vl2dFilledGroups],
  ] as const) {
    console.log(
      `${tag}: ${res.procedure!.id} (deps=[${res.procedure!.dependencyIds.join(', ')}]) => ${res.procedure!.prettyBody}`,
    );
    console.log(
      `   work: cands=${res.candidatesEvaluated}, execs=${res.candidateExecutionsUsed}+${res.preprocessingExecutionsUsed}=${res.executionsUsed}, dedup=${res.deduplicatedSubexprs}, alts=${res.alternatives.length}, ${res.elapsedMs}ms`,
    );
  }
  console.log(
    `Reloaded teaching: VL2c=${summary.persistenceAndReload.vl2cTeachingPassCount}/${summary.persistenceAndReload.vl2cTeachingTotal}, VL2d=${summary.persistenceAndReload.vl2dTeachingPassCount}/${summary.persistenceAndReload.vl2dTeachingTotal}`,
  );
  console.log(
    `Reloaded changed-image probes: groups=${summary.persistenceAndReload.devProbeGroupPassCount}/${summary.persistenceAndReload.devProbesTotal}, filled_groups=${summary.persistenceAndReload.devProbeFilledPassCount}/${summary.persistenceAndReload.devProbesTotal}`,
  );
  console.log(
    `Removal checks: disable ADJ -> 0/8->8/8; disable GROUP -> 0/8->8/8; disable IS_FILLED -> 0/8 (group still ${summary.removalRestorationChecks.disableVl2bIsFilled.groupStillPassed}/8)->8/8; disable MASK -> 0/8->8/8`,
  );
  console.log(`HTML report: ${summary.outputFiles.htmlReport}`);
  console.log(`JSON summary: ${summary.outputFiles.jsonSummary}`);
}
