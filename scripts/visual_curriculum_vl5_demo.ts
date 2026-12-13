/**
 * VL5 Short-Strings Visual Curriculum Demo (`scripts/visual_curriculum_vl5_demo.ts`).
 *
 * Demonstrates cumulative procedure acquisition from raw multi-glyph pixel
 * images to ordered token sequences (`I`, `L`, `MIRROR_L`, `O`):
 *   - Replays VL1–VL4 cleanly on disclosed `vl5-floor-v1` (43 ops, 14 constants)
 *   - Shows the original VL4 LO picture (`["O", "L"]` in raw group order) and
 *     the genuine pre-VL5b ordering capability wall (`NO_VALID_CANDIDATE`)
 *   - Acquires VL5a (`VL5_ISOLATE_MARKS`, `VL5_CLASSIFY_MARK`),
 *     VL5b (`VL5_COMES_BEFORE_LTR`, `VL5_INSERT_ORDERED_LTR`, `VL5_ORDER_MARKS_LTR`),
 *     a parallel reversed right-to-left convention on the identical images,
 *     and VL5c (`VL5_READ_STRING_LTR`: `image -> list<str>`)
 *   - Compares Raw Group Order vs. Disclosed Supplied Reference Ordering vs.
 *     ECN's Reloaded Learned Executable Reader on:
 *       1) Original VL4 LO picture
 *       2) 24 reserved untaught ordered-pair probes (8 withheld pairs x 3 layouts)
 *       3) 24 changed-layout taught-pair probes (including all 4 repetitions)
 *       4) 12 triples withheld from the final reading lesson. The separate
 *          insertion lesson includes three exercises with three-mark targets.
 *   - Runs targeted causal removal/restoration (learning OFF) and 5 honest
 *     failure probes reporting missing dependencies, execution limits,
 *     ambiguous order/classification, and incorrect strings separately.
 *
 * Refuses to overwrite a non-empty `--out-dir` (`OccupiedOutputDirError`).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  DEFAULT_EXECUTION_BUDGET,
  ProcedureLibrary,
  executeAcquiredProcedureById,
} from '../src/learning/procedureInterpreter';
import { LearningOutcome, ProcedureLearner } from '../src/learning/procedureLearner';
import { PrimitiveRegistry, ProcedureLibraryFreeze } from '../src/learning/procedureTypes';
import {
  GrayscaleImage,
  VISUAL_SCALAR_CONSTANTS,
  VISUAL_V3_PRIMITIVE_OPS,
  VISUAL_V5_CONSTANTS,
  VISUAL_V5_EXTRA_OPS,
  VISUAL_V5_FLOOR_VERSION,
  VISUAL_V5_PRIMITIVE_OPS,
  VISUAL_V5_TOKEN_CONSTANTS,
  createVisualV3PrimitiveRegistry,
  createVisualV5PrimitiveRegistry,
  evaluateBooleanOutput,
  evaluateBoundsOutput,
  evaluateCoordMaskOutput,
  evaluateCoordPartitionOutput,
  evaluateImageListSetOutput,
  evaluateNumericDescriptorOutput,
  evaluateOrderedImageListOutput,
  evaluateTokenOutput,
  evaluateTokenSequenceOutput,
  grayscaleImageToOpaquePng,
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
  VL3D_FILLED_LEFT_OF_PARTIAL_TEACHING_SPECS,
  VL4_GLYPH_HONEST_FAILURE_PROBES,
  VL4_GLYPH_TEACHING_SPECS,
  VL4_PRECURSOR_TEACHING_SPECS,
  Vl4GlyphClass,
  buildBoundsRelationTrainingExamples,
  buildBoundsTrainingExamples,
  buildFilledGroupsTrainingExamples,
  buildFilledRectTrainingExamples,
  buildGroupTrainingExamples,
  buildMaskTrainingExamples,
  buildOccupancyTrainingExamples,
  buildPartialGroupsTrainingExamples,
  buildVl3dTrainingExamples,
  buildVl4GlyphTrainingExamples,
  buildVl4PrecursorExamples,
  renderVl4GlyphScene,
} from '../src/vision/learning/visualCurriculum';
import {
  VL5A_CLASSIFY_TEACHING_SPECS,
  VL5A_ISOLATE_TEACHING_SPECS,
  VL5B_ORDER_PAIR_SCENES,
  VL5C_CHANGED_TAUGHT_PAIR_PROBES,
  VL5C_RESERVED_UNTAUGHT_PAIR_LABELS,
  VL5C_RESERVED_UNTAUGHT_PAIR_PROBES,
  VL5C_TAUGHT_PAIR_LABELS,
  VL5C_TAUGHT_PAIR_SPECS,
  VL5C_THREE_SYMBOL_PROBES,
  VL5_HONEST_FAILURE_PROBES,
  VL5_STRING_WORKSHEETS,
  Vl5GlyphToken,
  Vl5OutcomeCategory,
  Vl5StringSceneSpec,
  buildVl5ClassifyExamples,
  buildVl5InsertOrderedExamples,
  buildVl5IsolateExamples,
  buildVl5OrderDecisionExamples,
  buildVl5OrderMarksExamples,
  buildVl5ReadStringExamples,
  evaluateExecutableStringReader,
  renderVl5StringScene,
  runSuppliedReferenceStringReader,
} from '../src/vision/learning/vl5StringCurriculum';
import { assertOutputDirAvailable } from './visual_curriculum_demo';

export function makeUniqueVl5DefaultOutDir(): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const suffix = Math.random().toString(36).slice(2, 6);
  return path.resolve(
    process.cwd(),
    `artifacts/visual_curriculum_vl5_${stamp}-p${process.pid}-${suffix}`,
  );
}

function renderUpscaledPng(img: GrayscaleImage, scale = 10): Buffer {
  const outW = img.width * scale;
  const outH = img.height * scale;
  const pixels = new Uint8Array(outW * outH);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const v = img.pixels[y * img.width + x];
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          pixels[(y * scale + dy) * outW + (x * scale + dx)] = v;
        }
      }
    }
  }
  return grayscaleImageToOpaquePng({ width: outW, height: outH, pixels });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface ReplayedVl1ToVl4State {
  readonly registry: PrimitiveRegistry;
  readonly library: ProcedureLibrary;
  readonly learner: ProcedureLearner;
  readonly replayOutcomes: readonly LearningOutcome[];
  readonly ids: {
    readonly mask: string;
    readonly bounds: string;
    readonly occupancy: string;
    readonly isFilled: string;
    readonly adj: string;
    readonly touches: string;
    readonly merge: string;
    readonly group: string;
    readonly filledGroups: string;
    readonly leftOf: string;
    readonly above: string;
    readonly partialGroups: string;
    readonly filledLeftOfPartial: string;
    readonly meanX: string;
    readonly leftMassDist: string;
    readonly rightMassDist: string;
    readonly glyphI: string;
    readonly glyphL: string;
    readonly glyphMirrorL: string;
    readonly glyphO: string;
  };
}

/**
 * Replays VL1a through VL4d cleanly through `ProcedureLearner` on the given
 * registry (`vl3-floor-v1` or `vl5-floor-v1`), returning all 20 retained
 * procedures without relying on any external host file path.
 */
export function replayVl1ToVl4OnRegistry(registry: PrimitiveRegistry): ReplayedVl1ToVl4State {
  const library = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  const learner = new ProcedureLearner(registry, library);
  const replayOutcomes: LearningOutcome[] = [];

  const must = (label: string, o: LearningOutcome): string => {
    if (o.status !== 'ACQUIRED' || !o.procedure) {
      throw new Error(`Replay ${label} failed: ${o.status} — ${o.diagnosis}`);
    }
    replayOutcomes.push(o);
    return o.procedure.id;
  };

  const mask = must(
    'VL1a',
    learner.learnProcedure({
      lessonId: 'VL1a_replay',
      procedureName: 'select_dark_mark_pixels',
      idPrefix: 'VL1_MASK',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'list<coord>',
      trainingExamples: buildMaskTrainingExamples(VL1_DARK_TEACHING_SPECS),
      evaluateOutput: evaluateCoordMaskOutput,
    }),
  );
  const bounds = must(
    'VL1b',
    learner.learnProcedure({
      lessonId: 'VL1b_replay',
      procedureName: 'dark_mark_bounds',
      idPrefix: 'VL1_BOUNDS',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'option<bounds>',
      trainingExamples: buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS),
      evaluateOutput: evaluateBoundsOutput,
    }),
  );
  const occupancy = must(
    'VL2a',
    learner.learnProcedure({
      lessonId: 'VL2a_replay',
      procedureName: 'mark_bounding_occupancy',
      idPrefix: 'VL2_OCCUPANCY',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'num',
      trainingExamples: buildOccupancyTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
      evaluateOutput: evaluateNumericDescriptorOutput,
    }),
  );
  const isFilled = must(
    'VL2b',
    learner.learnProcedure({
      lessonId: 'VL2b_replay',
      procedureName: 'is_filled_rectangle',
      idPrefix: 'VL2_IS_FILLED',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'bool',
      trainingExamples: buildFilledRectTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
      evaluateOutput: evaluateBooleanOutput,
    }),
  );
  const adj = must(
    'VL2c-1',
    learner.learnProcedure({
      lessonId: 'VL2c_1_replay',
      procedureName: 'is_4_adjacent',
      idPrefix: 'VL2_ADJ',
      params: [
        { name: 'a', type: 'coord' },
        { name: 'b', type: 'coord' },
      ],
      targetReturnType: 'bool',
      trainingExamples: VL2C_ADJ_TEACHING_EXAMPLES,
      evaluateOutput: evaluateBooleanOutput,
    }),
  );
  const touches = must(
    'VL2c-2',
    learner.learnProcedure({
      lessonId: 'VL2c_2_replay',
      procedureName: 'pixel_touches_group',
      idPrefix: 'VL2_TOUCHES',
      params: [
        { name: 'p', type: 'coord' },
        { name: 'g', type: 'list<coord>' },
      ],
      targetReturnType: 'bool',
      trainingExamples: VL2C_TOUCHES_GROUP_TEACHING_EXAMPLES,
      evaluateOutput: evaluateBooleanOutput,
    }),
  );
  const merge = must(
    'VL2c-3',
    learner.learnProcedure({
      lessonId: 'VL2c_3_replay',
      procedureName: 'merge_pixel_into_groups',
      idPrefix: 'VL2_MERGE',
      params: [
        { name: 'gs', type: 'list<list<coord>>' },
        { name: 'p', type: 'coord' },
      ],
      targetReturnType: 'list<list<coord>>',
      trainingExamples: VL2C_MERGE_STEP_TEACHING_EXAMPLES,
      evaluateOutput: evaluateCoordPartitionOutput,
    }),
  );
  const group = must(
    'VL2c-4',
    learner.learnProcedure({
      lessonId: 'VL2c_4_replay',
      procedureName: 'group_foreground_pixels',
      idPrefix: 'VL2_GROUP',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'list<list<coord>>',
      trainingExamples: buildGroupTrainingExamples(VL2C_GROUP_TEACHING_SPECS),
      evaluateOutput: evaluateCoordPartitionOutput,
    }),
  );
  const filledGroups = must(
    'VL2d',
    learner.learnProcedure({
      lessonId: 'VL2d_replay',
      procedureName: 'select_filled_groups',
      idPrefix: 'VL2_FILLED_GROUPS',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'list<list<coord>>',
      trainingExamples: buildFilledGroupsTrainingExamples(VL2D_FILLED_GROUPS_TEACHING_SPECS),
      evaluateOutput: evaluateCoordPartitionOutput,
    }),
  );
  const leftOf = must(
    'VL3a',
    learner.learnProcedure({
      lessonId: 'VL3a_replay',
      procedureName: 'bounds_left_of',
      idPrefix: 'VL3_LEFT_OF',
      params: [
        { name: 'a', type: 'option<bounds>' },
        { name: 'b', type: 'option<bounds>' },
      ],
      targetReturnType: 'bool',
      trainingExamples: buildBoundsRelationTrainingExamples(VL3A_LEFT_OF_TEACHING_SPECS),
      evaluateOutput: evaluateBooleanOutput,
    }),
  );
  const above = must(
    'VL3b',
    learner.learnProcedure({
      lessonId: 'VL3b_replay',
      procedureName: 'bounds_above',
      idPrefix: 'VL3_ABOVE',
      params: [
        { name: 'a', type: 'option<bounds>' },
        { name: 'b', type: 'option<bounds>' },
      ],
      targetReturnType: 'bool',
      trainingExamples: buildBoundsRelationTrainingExamples(VL3B_ABOVE_TEACHING_SPECS),
      evaluateOutput: evaluateBooleanOutput,
    }),
  );
  const partialGroups = must(
    'VL3c',
    learner.learnProcedure({
      lessonId: 'VL3c_replay',
      procedureName: 'select_partial_groups',
      idPrefix: 'VL3_PARTIAL_GROUPS',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'list<list<coord>>',
      trainingExamples: buildPartialGroupsTrainingExamples(VL2D_FILLED_GROUPS_TEACHING_SPECS),
      evaluateOutput: evaluateCoordPartitionOutput,
    }),
  );
  const filledLeftOfPartial = must(
    'VL3d',
    learner.learnProcedure({
      lessonId: 'VL3d_replay',
      procedureName: 'is_filled_left_of_partial',
      idPrefix: 'VL3_FILLED_LEFT_OF_PARTIAL',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'bool',
      trainingExamples: buildVl3dTrainingExamples(VL3D_FILLED_LEFT_OF_PARTIAL_TEACHING_SPECS),
      evaluateOutput: evaluateBooleanOutput,
    }),
  );
  const meanX = must(
    'VL4a',
    learner.learnProcedure({
      lessonId: 'VL4a_replay',
      procedureName: 'foreground_mean_x',
      idPrefix: 'VL4_MEAN_X',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'num',
      trainingExamples: buildVl4PrecursorExamples(VL4_PRECURSOR_TEACHING_SPECS, 'meanX'),
      evaluateOutput: evaluateNumericDescriptorOutput,
    }),
  );
  const leftMassDist = must(
    'VL4b',
    learner.learnProcedure({
      lessonId: 'VL4b_replay',
      procedureName: 'left_mass_distance',
      idPrefix: 'VL4_LEFT_MASS_DIST',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'num',
      trainingExamples: buildVl4PrecursorExamples(VL4_PRECURSOR_TEACHING_SPECS, 'leftMassDist'),
      evaluateOutput: evaluateNumericDescriptorOutput,
    }),
  );
  const rightMassDist = must(
    'VL4c',
    learner.learnProcedure({
      lessonId: 'VL4c_replay',
      procedureName: 'right_mass_distance',
      idPrefix: 'VL4_RIGHT_MASS_DIST',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'num',
      trainingExamples: buildVl4PrecursorExamples(VL4_PRECURSOR_TEACHING_SPECS, 'rightMassDist'),
      evaluateOutput: evaluateNumericDescriptorOutput,
    }),
  );

  const glyphLessons: Array<[Vl4GlyphClass, string, string]> = [
    ['I', 'is_glyph_I', 'VL4_IS_I'],
    ['L', 'is_glyph_L', 'VL4_IS_L'],
    ['MIRROR_L', 'is_glyph_MIRROR_L', 'VL4_IS_MIRROR_L'],
    ['O', 'is_glyph_O', 'VL4_IS_O'],
  ];
  const gIds: Record<Vl4GlyphClass, string> = { I: '', L: '', MIRROR_L: '', O: '' };
  for (const [cls, procName, prefix] of glyphLessons) {
    gIds[cls] = must(
      `VL4d_${cls}`,
      learner.learnProcedure({
        lessonId: `VL4d_replay_${cls}`,
        procedureName: procName,
        idPrefix: prefix,
        params: [{ name: 'img', type: 'image' }],
        targetReturnType: 'bool',
        trainingExamples: buildVl4GlyphTrainingExamples(VL4_GLYPH_TEACHING_SPECS, cls),
        evaluateOutput: evaluateBooleanOutput,
      }),
    );
  }

  return {
    registry,
    library,
    learner,
    replayOutcomes,
    ids: {
      mask,
      bounds,
      occupancy,
      isFilled,
      adj,
      touches,
      merge,
      group,
      filledGroups,
      leftOf,
      above,
      partialGroups,
      filledLeftOfPartial,
      meanX,
      leftMassDist,
      rightMassDist,
      glyphI: gIds.I,
      glyphL: gIds.L,
      glyphMirrorL: gIds.MIRROR_L,
      glyphO: gIds.O,
    },
  };
}

function serializeOutcome(o: LearningOutcome) {
  return {
    lessonId: o.lessonId,
    status: o.status,
    id: o.procedure?.id ?? null,
    name: o.procedure?.name ?? null,
    params: o.procedure?.params ?? null,
    returnType: o.procedure?.returnType ?? null,
    prettyBody: o.procedure?.prettyBody ?? null,
    dependencies: o.procedure?.dependencyIds ?? [],
    astSize: o.procedure?.astSize ?? null,
    alternatives: o.alternatives,
    candidatesEvaluated: o.candidatesEvaluated,
    candidateExecutionsUsed: o.candidateExecutionsUsed,
    preprocessingExecutionsUsed: o.preprocessingExecutionsUsed,
    executionsUsed: o.executionsUsed,
    elapsedMs: o.elapsedMs,
    failureCluesUsed: o.failureCluesUsed,
    diagnosis: o.diagnosis,
    topFailedCandidates: o.topFailedCandidates,
  };
}

export function runVisualCurriculumVl5Demo(outDir: string) {
  assertOutputDirAvailable(outDir);
  fs.mkdirSync(path.join(outDir, 'images'), { recursive: true });

  // ── Stage 0: Prior-Floor Wall (`vl3-floor-v1`) + Clean Replay on `vl5-floor-v1` ─
  const v3Reg = createVisualV3PrimitiveRegistry();
  const v3Base = replayVl1ToVl4OnRegistry(v3Reg);
  const v3WallRead = v3Base.learner.learnProcedure({
    lessonId: 'VL5_wall_on_vl3_floor',
    procedureName: 'wall_read_string_vl3_floor',
    idPrefix: 'WALL_VL3',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<str>',
    trainingExamples: buildVl5ReadStringExamples(VL5C_TAUGHT_PAIR_SPECS, 'ltr'),
    evaluateOutput: evaluateTokenSequenceOutput,
  });

  const registry = createVisualV5PrimitiveRegistry();
  const base = replayVl1ToVl4OnRegistry(registry);
  const { library, learner, ids } = base;

  // Verify 20/20 exact procedure body identity between `vl3-floor-v1` and `vl5-floor-v1`
  const v3Procs = v3Base.library.getAllProcedures();
  const v5Procs = library.getAllProcedures();
  const preservedPriorBodiesCount = v3Procs.filter(
    (p, idx) => v5Procs[idx] && v5Procs[idx].id === p.id && v5Procs[idx].prettyBody === p.prettyBody,
  ).length;
  if (preservedPriorBodiesCount !== 20) {
    throw new Error(`Expected 20/20 preserved VL1-VL4 bodies, got ${preservedPriorBodiesCount}/20`);
  }

  const diagIds = {
    groupProcId: ids.group,
    boundsProcId: ids.bounds,
    leftOfProcId: ids.leftOf,
    glyphProcIds: {
      I: ids.glyphI,
      L: ids.glyphL,
      MIRROR_L: ids.glyphMirrorL,
      O: ids.glyphO,
    } as Record<Vl5GlyphToken, string>,
  };

  // ── Stage 1: VL5a Component Isolation + Mark Classification + Pre-VL5b Wall ─
  const vl5a1 = learner.learnProcedure({
    lessonId: 'VL5a_1_isolate_marks',
    procedureName: 'isolate_connected_marks',
    idPrefix: 'VL5_ISOLATE_MARKS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<image>',
    trainingExamples: buildVl5IsolateExamples(VL5A_ISOLATE_TEACHING_SPECS),
    evaluateOutput: evaluateImageListSetOutput,
  });
  if (vl5a1.status !== 'ACQUIRED' || !vl5a1.procedure) {
    throw new Error(`VL5a-1 failed: ${vl5a1.status} (${vl5a1.diagnosis})`);
  }

  const vl5a2 = learner.learnProcedure({
    lessonId: 'VL5a_2_classify_mark',
    procedureName: 'classify_isolated_mark',
    idPrefix: 'VL5_CLASSIFY_MARK',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'str',
    trainingExamples: buildVl5ClassifyExamples(VL5A_CLASSIFY_TEACHING_SPECS),
    evaluateOutput: evaluateTokenOutput,
  });
  if (vl5a2.status !== 'ACQUIRED' || !vl5a2.procedure) {
    throw new Error(`VL5a-2 failed: ${vl5a2.status} (${vl5a2.diagnosis})`);
  }

  // Raw-order readout capability wall BEFORE VL5b: attempt to learn `image -> list<str>`
  // on mixed vertical-offset pairs without an ordering procedure!
  const postVl5aFreeze = library.exportFreeze();
  const loadFromFreeze = (fr: ProcedureLibraryFreeze): ProcedureLibrary => {
    const l = new ProcedureLibrary(registry.domainId, registry.floorVersion);
    l.importFreeze(fr, registry);
    return l;
  };

  const preOrderWallLib = loadFromFreeze(postVl5aFreeze);
  const preOrderWall = new ProcedureLearner(registry, preOrderWallLib).learnProcedure({
    lessonId: 'VL5_wall_before_reading_order',
    procedureName: 'wall_read_string_before_vl5b',
    idPrefix: 'WALL_PRE_ORDER',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<str>',
    trainingExamples: buildVl5ReadStringExamples(VL5C_TAUGHT_PAIR_SPECS, 'ltr'),
    evaluateOutput: evaluateTokenSequenceOutput,
  });

  // Also acquire an explicit raw-group-order reader on the single/forward-order subset
  // purely as the executable raw-order comparator (`map(VL5_ISOLATE_MARKS, VL5_CLASSIFY_MARK)`).
  const rawOrderLib = loadFromFreeze(postVl5aFreeze);
  const rawOrderExamples = buildVl5ReadStringExamples(
    VL5C_TAUGHT_PAIR_SPECS.filter(
      (s) =>
        s.id === 'vl5c_tr_00_empty' ||
        s.id === 'vl5c_tr_01_single_L' ||
        s.id === 'vl5c_tr_07_IL_fwd' ||
        s.id === 'vl5c_tr_09_MLI_fwd',
    ),
    'ltr',
  );
  const rawOrderOutcome = new ProcedureLearner(registry, rawOrderLib).learnProcedure({
    lessonId: 'VL5a_raw_group_order_comparator',
    procedureName: 'read_string_raw_group_order',
    idPrefix: 'VL5_RAW_READ',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<str>',
    trainingExamples: rawOrderExamples,
    evaluateOutput: evaluateTokenSequenceOutput,
  });
  if (rawOrderOutcome.status !== 'ACQUIRED' || !rawOrderOutcome.procedure) {
    throw new Error(`Raw-order comparator failed: ${rawOrderOutcome.status}`);
  }
  const rawReaderId = rawOrderOutcome.procedure.id;

  // Original VL4 LO picture (`vl4_fail_06_two_glyphs_unsegmented`) inspection
  const origLoSpec = VL4_GLYPH_HONEST_FAILURE_PROBES[5];
  const origLoImg = renderVl4GlyphScene(origLoSpec).image;
  const origLoImgRel = 'images/vl4_orig_two_glyphs_LO.png';
  fs.writeFileSync(path.join(outDir, origLoImgRel), renderUpscaledPng(origLoImg, 10));

  // ── Stage 2: VL5b Reading-Order Learning (LTR + Reversed RTL on Same Images) ─
  const vl5b1Ltr = learner.learnProcedure({
    lessonId: 'VL5b_1_comes_before_ltr',
    procedureName: 'mark_comes_before_ltr',
    idPrefix: 'VL5_COMES_BEFORE_LTR',
    params: [
      { name: 'a', type: 'image' },
      { name: 'b', type: 'image' },
    ],
    targetReturnType: 'bool',
    trainingExamples: buildVl5OrderDecisionExamples(
      VL5B_ORDER_PAIR_SCENES,
      library,
      registry,
      vl5a1.procedure.id,
      'ltr',
    ),
    evaluateOutput: evaluateBooleanOutput,
  });
  if (vl5b1Ltr.status !== 'ACQUIRED' || !vl5b1Ltr.procedure) {
    throw new Error(`VL5b-1 LTR failed: ${vl5b1Ltr.status} (${vl5b1Ltr.diagnosis})`);
  }

  const vl5b2Ltr = learner.learnProcedure({
    lessonId: 'VL5b_2_insert_ordered_ltr',
    procedureName: 'insert_mark_ordered_ltr',
    idPrefix: 'VL5_INSERT_ORDERED_LTR',
    params: [
      { name: 'xs', type: 'list<image>' },
      { name: 'x', type: 'image' },
    ],
    targetReturnType: 'list<image>',
    trainingExamples: buildVl5InsertOrderedExamples('ltr'),
    evaluateOutput: evaluateOrderedImageListOutput,
  });
  if (vl5b2Ltr.status !== 'ACQUIRED' || !vl5b2Ltr.procedure) {
    throw new Error(`VL5b-2 LTR failed: ${vl5b2Ltr.status} (${vl5b2Ltr.diagnosis})`);
  }

  const vl5b3Ltr = learner.learnProcedure({
    lessonId: 'VL5b_3_order_marks_ltr',
    procedureName: 'order_isolated_marks_ltr',
    idPrefix: 'VL5_ORDER_MARKS_LTR',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<image>',
    trainingExamples: buildVl5OrderMarksExamples(VL5C_TAUGHT_PAIR_SPECS, 'ltr'),
    evaluateOutput: evaluateOrderedImageListOutput,
  });
  if (vl5b3Ltr.status !== 'ACQUIRED' || !vl5b3Ltr.procedure) {
    throw new Error(`VL5b-3 LTR failed: ${vl5b3Ltr.status} (${vl5b3Ltr.diagnosis})`);
  }

  // ── Stage 3: VL5c Compose End-to-End Executable Reader (LTR) ───────────────
  const vl5cLtr = learner.learnProcedure({
    lessonId: 'VL5c_read_string_ltr',
    procedureName: 'read_short_string_ltr',
    idPrefix: 'VL5_READ_STRING_LTR',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<str>',
    trainingExamples: buildVl5ReadStringExamples(VL5C_TAUGHT_PAIR_SPECS, 'ltr'),
    evaluateOutput: evaluateTokenSequenceOutput,
  });
  if (vl5cLtr.status !== 'ACQUIRED' || !vl5cLtr.procedure) {
    throw new Error(`VL5c LTR failed: ${vl5cLtr.status} (${vl5cLtr.diagnosis})`);
  }

  // ── Parallel Reversed-Convention Lesson (RTL on IDENTICAL Images!) ─────────
  const rtlLib = loadFromFreeze(postVl5aFreeze);
  const rtlLearner = new ProcedureLearner(registry, rtlLib);
  const vl5b1Rtl = rtlLearner.learnProcedure({
    lessonId: 'VL5b_1_comes_before_rtl',
    procedureName: 'mark_comes_before_rtl',
    idPrefix: 'VL5_COMES_BEFORE_RTL',
    params: [
      { name: 'a', type: 'image' },
      { name: 'b', type: 'image' },
    ],
    targetReturnType: 'bool',
    trainingExamples: buildVl5OrderDecisionExamples(
      VL5B_ORDER_PAIR_SCENES,
      rtlLib,
      registry,
      vl5a1.procedure.id,
      'rtl',
    ),
    evaluateOutput: evaluateBooleanOutput,
  });
  if (vl5b1Rtl.status !== 'ACQUIRED' || !vl5b1Rtl.procedure) {
    throw new Error(`VL5b-1 RTL failed: ${vl5b1Rtl.status}`);
  }
  const vl5b2Rtl = rtlLearner.learnProcedure({
    lessonId: 'VL5b_2_insert_ordered_rtl',
    procedureName: 'insert_mark_ordered_rtl',
    idPrefix: 'VL5_INSERT_ORDERED_RTL',
    params: [
      { name: 'xs', type: 'list<image>' },
      { name: 'x', type: 'image' },
    ],
    targetReturnType: 'list<image>',
    trainingExamples: buildVl5InsertOrderedExamples('rtl'),
    evaluateOutput: evaluateOrderedImageListOutput,
  });
  if (vl5b2Rtl.status !== 'ACQUIRED' || !vl5b2Rtl.procedure) {
    throw new Error(`VL5b-2 RTL failed: ${vl5b2Rtl.status}`);
  }
  const vl5b3Rtl = rtlLearner.learnProcedure({
    lessonId: 'VL5b_3_order_marks_rtl',
    procedureName: 'order_isolated_marks_rtl',
    idPrefix: 'VL5_ORDER_MARKS_RTL',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<image>',
    trainingExamples: buildVl5OrderMarksExamples(VL5C_TAUGHT_PAIR_SPECS, 'rtl'),
    evaluateOutput: evaluateOrderedImageListOutput,
  });
  if (vl5b3Rtl.status !== 'ACQUIRED' || !vl5b3Rtl.procedure) {
    throw new Error(`VL5b-3 RTL failed: ${vl5b3Rtl.status}`);
  }
  const vl5cRtl = rtlLearner.learnProcedure({
    lessonId: 'VL5c_read_string_rtl',
    procedureName: 'read_short_string_rtl',
    idPrefix: 'VL5_READ_STRING_RTL',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<str>',
    trainingExamples: buildVl5ReadStringExamples(VL5C_TAUGHT_PAIR_SPECS, 'rtl'),
    evaluateOutput: evaluateTokenSequenceOutput,
  });
  if (vl5cRtl.status !== 'ACQUIRED' || !vl5cRtl.procedure) {
    throw new Error(`VL5c RTL failed: ${vl5cRtl.status}`);
  }

  // ── Stage 4: Strict JSON Freeze & Fresh Reload (26 Procedures!) ────────────
  const freeze = library.exportFreeze();
  const libraryFreezePath = path.join(outDir, 'vl5_procedure_library_freeze.json');
  fs.writeFileSync(libraryFreezePath, JSON.stringify(freeze, null, 2), 'utf8');
  const reloadedLib = loadFromFreeze(JSON.parse(fs.readFileSync(libraryFreezePath, 'utf8')));

  const ltrReaderId = vl5cLtr.procedure.id;
  const rtlReaderId = vl5cRtl.procedure.id;

  // Evaluate original LO picture under raw order, supplied reference, learned LTR, and learned RTL
  const origLoEval = {
    imagePath: origLoImgRel,
    expectedLtr: ['L', 'O'],
    rawGroupOrder: evaluateExecutableStringReader(
      origLoImg,
      ['L', 'O'],
      rawReaderId,
      rawOrderLib,
      registry,
      diagIds,
    ),
    suppliedReferenceLtr: runSuppliedReferenceStringReader(
      origLoImg,
      ['L', 'O'],
      reloadedLib,
      registry,
      diagIds,
      'ltr',
    ),
    learnedLtr: evaluateExecutableStringReader(
      origLoImg,
      ['L', 'O'],
      ltrReaderId,
      reloadedLib,
      registry,
      diagIds,
    ),
    learnedRtl: evaluateExecutableStringReader(
      origLoImg,
      ['O', 'L'],
      rtlReaderId,
      rtlLib,
      registry,
      diagIds,
    ),
  };

  // Three-way batch evaluator
  const evalBatch = (specs: readonly Vl5StringSceneSpec[], saveThumbnails: boolean) => {
    let rawExact = 0;
    let refExact = 0;
    let learnedExact = 0;
    let maxLearnedSteps = 0;
    const categoryCounts: Record<Vl5OutcomeCategory, number> = {
      exact_match: 0,
      missing_dependency: 0,
      execution_limit: 0,
      ambiguous_order: 0,
      ambiguous_classification: 0,
      incorrect_string: 0,
    };

    const rows = specs.map((spec) => {
      const rendered = renderVl5StringScene(spec);
      let imagePath: string | null = null;
      if (saveThumbnails) {
        imagePath = `images/${spec.id}.png`;
        fs.writeFileSync(path.join(outDir, imagePath), renderUpscaledPng(rendered.image, 9));
      }
      const raw = evaluateExecutableStringReader(
        rendered.image,
        spec.expectedLtrTokens,
        rawReaderId,
        rawOrderLib,
        registry,
        diagIds,
      );
      const ref = runSuppliedReferenceStringReader(
        rendered.image,
        spec.expectedLtrTokens,
        reloadedLib,
        registry,
        diagIds,
        'ltr',
      );
      const learned = evaluateExecutableStringReader(
        rendered.image,
        spec.expectedLtrTokens,
        ltrReaderId,
        reloadedLib,
        registry,
        diagIds,
      );
      if (raw.ok) rawExact++;
      if (ref.ok) refExact++;
      if (learned.ok) learnedExact++;
      if (learned.stepsUsed > maxLearnedSteps) maxLearnedSteps = learned.stepsUsed;
      categoryCounts[learned.category]++;
      return {
        id: spec.id,
        imagePath,
        expected: spec.expectedLtrTokens,
        rawTokens: raw.tokens,
        rawExact: raw.ok,
        refTokens: ref.orderedTokens,
        refExact: ref.ok,
        learnedTokens: learned.tokens,
        learnedExact: learned.ok,
        learnedCategory: learned.category,
        learnedErrorCode: learned.errorCode ?? null,
        learnedSteps: learned.stepsUsed,
        calledProcCount: learned.calledProcIds.length,
        calledProcIds: learned.calledProcIds,
        componentCount: learned.componentCount,
        totalFgPx: rendered.totalForegroundPixels,
        note: spec.note,
      };
    });

    return {
      total: specs.length,
      rawExact,
      refExact,
      learnedExact,
      maxLearnedSteps,
      categoryCounts,
      rows,
    };
  };

  const reservedUntaughtPairs = evalBatch(VL5C_RESERVED_UNTAUGHT_PAIR_PROBES, true);
  const changedTaughtPairs = evalBatch(VL5C_CHANGED_TAUGHT_PAIR_PROBES, false);
  const threeSymbolProbes = evalBatch(VL5C_THREE_SYMBOL_PROBES, true);

  // Direction-flip showcase on identical raw images (LTR vs RTL learned readers!)
  const directionFlipShowcase = [
    { id: 'vl4_orig_LO', image: origLoImg, imagePath: origLoImgRel, expectedLtr: ['L', 'O'] },
    ...([
      VL5C_RESERVED_UNTAUGHT_PAIR_PROBES[0], // O L aligned
      VL5C_RESERVED_UNTAUGHT_PAIR_PROBES[10], // I MIRROR_L left_high
      VL5C_THREE_SYMBOL_PROBES[0], // L O I
      VL5C_THREE_SYMBOL_PROBES[2], // O I MIRROR_L
    ]).map((s) => ({
      id: s.id,
      image: renderVl5StringScene(s).image,
      imagePath: `images/${s.id}.png`,
      expectedLtr: [...s.expectedLtrTokens],
    })),
  ].map((item) => {
    const ltr = evaluateExecutableStringReader(
      item.image,
      item.expectedLtr,
      ltrReaderId,
      reloadedLib,
      registry,
      diagIds,
    );
    const expectedRtl = [...item.expectedLtr].reverse();
    const rtl = evaluateExecutableStringReader(
      item.image,
      expectedRtl,
      rtlReaderId,
      rtlLib,
      registry,
      diagIds,
    );
    return {
      id: item.id,
      imagePath: item.imagePath,
      expectedLtr: item.expectedLtr,
      learnedLtrTokens: ltr.tokens,
      ltrExact: ltr.ok,
      expectedRtl,
      learnedRtlTokens: rtl.tokens,
      rtlExact: rtl.ok,
    };
  });

  // ── Stage 5: Targeted Causal Removal & Restoration (Learning OFF) ──────────
  const scoreReader = (
    lib: ProcedureLibrary,
    specs: readonly Vl5StringSceneSpec[],
  ): { exact: number; missingDependency: number } => {
    let exact = 0;
    let missingDependency = 0;
    for (const s of specs) {
      const r = evaluateExecutableStringReader(
        renderVl5StringScene(s).image,
        s.expectedLtrTokens,
        ltrReaderId,
        lib,
        registry,
        diagIds,
      );
      if (r.ok) exact++;
      if (r.category === 'missing_dependency') missingDependency++;
    }
    return { exact, missingDependency };
  };

  const ablationTargets = [
    {
      procId: vl5b1Ltr.procedure.id,
      role: 'VL5b-1 mark_comes_before_ltr (newly acquired ordering decision)',
    },
    {
      procId: vl5b2Ltr.procedure.id,
      role: 'VL5b-2 insert_mark_ordered_ltr (newly acquired insertion step)',
    },
    {
      procId: vl5a2.procedure.id,
      role: 'VL5a-2 classify_isolated_mark (newly acquired glyph-to-token mapper)',
    },
    {
      procId: ids.leftOf,
      role: 'VL3a bounds_left_of (earlier retained spatial relation consumed by VL5b-1)',
    },
  ];

  const causalAblations = ablationTargets.map((t) => {
    const abLib = loadFromFreeze(freeze);
    const beforePairs = scoreReader(abLib, VL5C_RESERVED_UNTAUGHT_PAIR_PROBES);
    const beforeTriples = scoreReader(abLib, VL5C_THREE_SYMBOL_PROBES);
    abLib.setLifecycleState(t.procId, 'disabled');
    const disabledPairs = scoreReader(abLib, VL5C_RESERVED_UNTAUGHT_PAIR_PROBES);
    const disabledTriples = scoreReader(abLib, VL5C_THREE_SYMBOL_PROBES);
    abLib.setLifecycleState(t.procId, 'active');
    const restoredPairs = scoreReader(abLib, VL5C_RESERVED_UNTAUGHT_PAIR_PROBES);
    const restoredTriples = scoreReader(abLib, VL5C_THREE_SYMBOL_PROBES);
    return {
      targetProcId: t.procId,
      role: t.role,
      reservedPairs: {
        total: VL5C_RESERVED_UNTAUGHT_PAIR_PROBES.length,
        before: beforePairs.exact,
        disabled: disabledPairs.exact,
        disabledMissingDep: disabledPairs.missingDependency,
        restored: restoredPairs.exact,
      },
      threeSymbolStrings: {
        total: VL5C_THREE_SYMBOL_PROBES.length,
        before: beforeTriples.exact,
        disabled: disabledTriples.exact,
        disabledMissingDep: disabledTriples.missingDependency,
        restored: restoredTriples.exact,
      },
    };
  });

  // ── Stage 6: 5 Honest Failure & Error-Taxonomy Probes ──────────────────────
  const honestFailures = VL5_HONEST_FAILURE_PROBES.map((spec) => {
    const rendered = renderVl5StringScene(spec);
    const imagePath = `images/${spec.id}.png`;
    fs.writeFileSync(path.join(outDir, imagePath), renderUpscaledPng(rendered.image, 9));
    const learned = evaluateExecutableStringReader(
      rendered.image,
      spec.expectedLtrTokens,
      ltrReaderId,
      reloadedLib,
      registry,
      diagIds,
    );
    const ref = runSuppliedReferenceStringReader(
      rendered.image,
      spec.expectedLtrTokens,
      reloadedLib,
      registry,
      diagIds,
      'ltr',
    );
    return {
      id: spec.id,
      imagePath,
      expectedTokens: spec.expectedLtrTokens,
      expectedFailureCategory: spec.expectedFailureCategory,
      observedCategory: learned.category,
      learnedTokens: learned.tokens,
      learnedErrorCode: learned.errorCode ?? null,
      learnedSteps: learned.stepsUsed,
      componentCount: learned.componentCount,
      ambiguousOrderPairs: learned.ambiguousOrderPairs,
      ambiguousComponents: learned.ambiguousComponents,
      componentDiagnostics: learned.componentDiagnostics,
      suppliedRefCategory: ref.category,
      suppliedRefTokens: ref.orderedTokens,
      suppliedRefErrorCode: ref.errorCode ?? null,
      failureReason: spec.failureReason,
      note: spec.note,
    };
  });

  // ── Stage 7: JSON & Visual HTML Reports ────────────────────────────────────
  const report = {
    generatedAt: new Date().toISOString(),
    curriculum: 'VL5a–VL5c Short Strings of Familiar Block Glyphs (I, L, MIRROR_L, O)',
    primitiveFloor: {
      floorVersion: VISUAL_V5_FLOOR_VERSION,
      priorFloorOps: VISUAL_V3_PRIMITIVE_OPS.length,
      addedOps: VISUAL_V5_EXTRA_OPS.map((o) => ({
        op: o.op,
        argTypes: o.argTypes,
        returnType: o.returnType,
        description: o.description,
      })),
      totalOps: VISUAL_V5_PRIMITIVE_OPS.length,
      priorScalarConstants: VISUAL_SCALAR_CONSTANTS.length,
      addedTokenConstants: VISUAL_V5_TOKEN_CONSTANTS.map((c) => c.value),
      totalConstants: VISUAL_V5_CONSTANTS.length,
      disclosedLearnerExtensions: [
        'Generic `map(listSrc, p => mapper)` enumeration in Route 1 (`synthesizeListProcedures`) over list sources and compatible unary/binary primitives or active retained procedures.',
        'Generic bounded decision-chain synthesis in Route 4 (`synthesizeDecisionChain`) for finite-constant target types (`str`) guided strictly via `evaluateCandidate` (100% F1 counted, zero direct inspection of expected outputs).',
        'Removed same-type asymmetry guard in `synthesizeTypedBottomUpAndFold` so non-symmetric `(T, T) -> bool` procedures try both argument orders (`proc(a, b)` and `proc(b, a)`), with `maxTermsPerType = 36`.',
      ],
      explicitlyNotSupplied: [
        'No sorting primitive or reading-order routine',
        'No OCR backend, stored glyph/word templates, or per-word switches',
        'No hidden pre-sorting in any image adapter',
        'Zero edits to `src/core/` or `src/domains/`',
      ],
    },
    preservedPriorProcedures: {
      count: preservedPriorBodiesCount,
      total: 20,
      ids: v5Procs.map((p) => p.id),
    },
    preTeachingSplit: {
      taughtOrderedPairs: VL5C_TAUGHT_PAIR_LABELS.map(([a, b]) => `${a} ${b}`),
      reservedUntaughtOrderedPairs: VL5C_RESERVED_UNTAUGHT_PAIR_LABELS.map(([a, b]) => `${a} ${b}`),
      threeSymbolTrainingExamples: 0,
      threeSymbolProbeCount: VL5C_THREE_SYMBOL_PROBES.length,
    },
    worksheets: VL5_STRING_WORKSHEETS,
    capabilityWalls: {
      onVl3FloorWithoutVl5Extensions: serializeOutcome(v3WallRead),
      beforeVl5bReadingOrderLessons: serializeOutcome(preOrderWall),
    },
    acquiredLtrProcedures: [
      vl5a1,
      vl5a2,
      vl5b1Ltr,
      vl5b2Ltr,
      vl5b3Ltr,
      vl5cLtr,
    ].map(serializeOutcome),
    acquiredRtlProcedures: [vl5b1Rtl, vl5b2Rtl, vl5b3Rtl, vl5cRtl].map(serializeOutcome),
    rawGroupOrderComparator: serializeOutcome(rawOrderOutcome),
    reloadedLibraryProcedureCount: reloadedLib.getAllProcedures().length,
    originalVl4LoFixture: origLoEval,
    comparisons: {
      reservedUntaughtPairs,
      changedTaughtPairs,
      all48OrderedPairsSummary: {
        total: reservedUntaughtPairs.total + changedTaughtPairs.total,
        rawExact: reservedUntaughtPairs.rawExact + changedTaughtPairs.rawExact,
        refExact: reservedUntaughtPairs.refExact + changedTaughtPairs.refExact,
        learnedExact: reservedUntaughtPairs.learnedExact + changedTaughtPairs.learnedExact,
      },
      threeSymbolProbes,
    },
    directionFlipShowcase,
    causalAblations,
    honestFailures,
  };

  const reportJsonPath = path.join(outDir, 'visual_curriculum_vl5_report.json');
  fs.writeFileSync(reportJsonPath, JSON.stringify(report, null, 2), 'utf8');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>ECN VL5a–VL5c — Learning to Read Short Strings from Raw Pixels</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 24px; color: #111827; background: #f9fafb; }
    h1, h2, h3 { color: #0f172a; }
    .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 16px; margin-bottom: 18px; }
    table { border-collapse: collapse; width: 100%; font-size: 13px; }
    th, td { border: 1px solid #e5e7eb; padding: 8px; text-align: left; vertical-align: top; }
    th { background: #f3f4f6; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; background: #f3f4f6; padding: 2px 5px; border-radius: 4px; word-break: break-word; }
    .pass { color: #047857; font-weight: 600; }
    .warn { color: #b45309; font-weight: 600; }
    .fail { color: #b91c1c; font-weight: 600; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(235px, 1fr)); gap: 12px; }
    .thumb { image-rendering: pixelated; border: 1px solid #d1d5db; max-width: 100%; }
  </style>
</head>
<body>
  <h1>ECN VL5a–VL5c: Learning to Read Short Strings from Raw Pixels</h1>
  <p><strong>Primitive floor:</strong> <code>${escapeHtml(VISUAL_V5_FLOOR_VERSION)}</code> (${VISUAL_V5_PRIMITIVE_OPS.length} ops = 40 prior + 3 elementary <code>list&lt;image&gt;</code> ops [<code>empty_images</code>, <code>prepend_image</code>, <code>concat_images</code>]; ${VISUAL_V5_CONSTANTS.length} constants = 9 numeric + 5 taught token strings [<code>"I"</code>, <code>"L"</code>, <code>"MIRROR_L"</code>, <code>"O"</code>, <code>"?"</code>]). <strong>Zero</strong> sort primitives, <strong>zero</strong> OCR/templates, <strong>zero</strong> edits to <code>src/core/</code> or <code>src/domains/</code>. All 20/20 prior VL1–VL4 bodies preserved identically.</p>

  <div class="card">
    <h2>1. Capability Walls Before VL5b &amp; Original VL4 LO Picture</h2>
    <ul>
      <li><strong>Wall 1 (unchanged <code>vl3-floor-v1</code>):</strong> <code>${escapeHtml(v3WallRead.status)}</code> (${v3WallRead.candidatesEvaluated} candidates — no <code>str</code> constants or <code>list&lt;image&gt;</code> ops).</li>
      <li><strong>Wall 2 (after VL5a, BEFORE VL5b reading order):</strong> <code>${escapeHtml(preOrderWall.status)}</code> (${preOrderWall.candidatesEvaluated} candidates, ${preOrderWall.executionsUsed} execs). Closest failing candidate: <code>${escapeHtml(preOrderWall.topFailedCandidates[0]?.prettyBody ?? 'none')}</code> (${preOrderWall.topFailedCandidates[0]?.passedCount ?? 0}/${VL5C_TAUGHT_PAIR_SPECS.length} passed — fails whenever raw group order disagrees with reading order).</li>
    </ul>
    <div style="display:flex; gap:16px; align-items:center; flex-wrap:wrap;">
      <img class="thumb" src="${escapeHtml(origLoImgRel)}" alt="Original VL4 LO picture" />
      <div>
        <div><strong>Original VL4 LO picture (<code>vl4_fail_06_two_glyphs_unsegmented</code>)</strong> — ${origLoEval.learnedLtr.componentCount} components found</div>
        <div>Raw group order: <code class="warn">[${escapeHtml((origLoEval.rawGroupOrder.tokens ?? []).join(' '))}]</code> (segmentation OK, recognition OK, order reversed)</div>
        <div>Supplied reference baseline: <code class="pass">[${escapeHtml((origLoEval.suppliedReferenceLtr.orderedTokens ?? []).join(' '))}]</code></div>
        <div>Learned executable LTR reader: <code class="pass">[${escapeHtml((origLoEval.learnedLtr.tokens ?? []).join(' '))}]</code> (${origLoEval.learnedLtr.stepsUsed} steps, ${origLoEval.learnedLtr.calledProcIds.length} acquired procs traced)</div>
        <div>Learned executable RTL reader (same pixels!): <code class="pass">[${escapeHtml((origLoEval.learnedRtl.tokens ?? []).join(' '))}]</code></div>
      </div>
    </div>
  </div>

  <div class="card">
    <h2>2. Acquired Executable VL5a–VL5c Procedures (LTR, 26-Procedure Freeze)</h2>
    <table>
      <thead><tr><th>ID</th><th>Signature</th><th>Acquired Body</th><th>Dependencies</th><th>Work</th></tr></thead>
      <tbody>
        ${report.acquiredLtrProcedures
          .map(
            (p) => `<tr>
          <td><code>${escapeHtml(p.id ?? '')}</code></td>
          <td><code>(${escapeHtml((p.params ?? []).map((x) => `${x.name}:${x.type}`).join(', '))}) -&gt; ${escapeHtml(p.returnType ?? '')}</code></td>
          <td><code>${escapeHtml(p.prettyBody ?? '')}</code></td>
          <td><code>${escapeHtml(p.dependencies.join(', '))}</code></td>
          <td>${p.candidatesEvaluated} cands / ${p.executionsUsed} execs (${p.elapsedMs} ms)</td>
        </tr>`,
          )
          .join('\n')}
      </tbody>
    </table>
  </div>

  <div class="card">
    <h2>3. Reversed Reading Convention (RTL on Identical Images)</h2>
    <p>Reversing the comparator answers on identical images yields <code>${escapeHtml(vl5b1Rtl.procedure.prettyBody)}</code>. The later insertion lesson also changes six of its eight inputs to follow the new convention.</p>
    <table>
      <thead><tr><th>Image</th><th>Expected LTR</th><th>Learned LTR Readout</th><th>Expected RTL</th><th>Learned RTL Readout</th></tr></thead>
      <tbody>
        ${directionFlipShowcase
          .map(
            (d) => `<tr>
          <td><img class="thumb" style="max-height:56px;" src="${escapeHtml(d.imagePath)}" alt="${escapeHtml(d.id)}" /><br/><small>${escapeHtml(d.id)}</small></td>
          <td><code>[${escapeHtml(d.expectedLtr.join(' '))}]</code></td>
          <td class="${d.ltrExact ? 'pass' : 'fail'}"><code>[${escapeHtml((d.learnedLtrTokens ?? []).join(' '))}]</code></td>
          <td><code>[${escapeHtml(d.expectedRtl.join(' '))}]</code></td>
          <td class="${d.rtlExact ? 'pass' : 'fail'}"><code>[${escapeHtml((d.learnedRtlTokens ?? []).join(' '))}]</code></td>
        </tr>`,
          )
          .join('\n')}
      </tbody>
    </table>
  </div>

  <div class="card">
    <h2>4. Three-Way Comparison: Raw Group Order vs. Supplied Reference vs. Learned Reader</h2>
    <table>
      <thead><tr><th>Evaluation Split</th><th>Raw Group Order</th><th>Supplied Reference Baseline</th><th>Learned Executable Reader (Reloaded)</th><th>Max Steps (of 120,000)</th></tr></thead>
      <tbody>
        <tr>
          <td><strong>Reserved untaught ordered pairs</strong> (8 withheld pairs x 3 varied layouts)</td>
          <td class="warn">${reservedUntaughtPairs.rawExact}/${reservedUntaughtPairs.total}</td>
          <td class="pass">${reservedUntaughtPairs.refExact}/${reservedUntaughtPairs.total}</td>
          <td class="pass">${reservedUntaughtPairs.learnedExact}/${reservedUntaughtPairs.total}</td>
          <td>${reservedUntaughtPairs.maxLearnedSteps}</td>
        </tr>
        <tr>
          <td><strong>Changed-layout taught pairs</strong> (8 taught pairs incl. all 4 repetitions x 3 layouts)</td>
          <td class="warn">${changedTaughtPairs.rawExact}/${changedTaughtPairs.total}</td>
          <td class="pass">${changedTaughtPairs.refExact}/${changedTaughtPairs.total}</td>
          <td class="pass">${changedTaughtPairs.learnedExact}/${changedTaughtPairs.total}</td>
          <td>${changedTaughtPairs.maxLearnedSteps}</td>
        </tr>
        <tr>
          <td><strong>All 48 ordered pair layouts combined</strong></td>
          <td class="warn">${report.comparisons.all48OrderedPairsSummary.rawExact}/48</td>
          <td class="pass">${report.comparisons.all48OrderedPairsSummary.refExact}/48</td>
          <td class="pass">${report.comparisons.all48OrderedPairsSummary.learnedExact}/48</td>
          <td>${Math.max(reservedUntaughtPairs.maxLearnedSteps, changedTaughtPairs.maxLearnedSteps)}</td>
        </tr>
        <tr>
          <td><strong>Three-symbol strings</strong> (withheld from the final reading lesson)</td>
          <td class="warn">${threeSymbolProbes.rawExact}/${threeSymbolProbes.total}</td>
          <td class="pass">${threeSymbolProbes.refExact}/${threeSymbolProbes.total}</td>
          <td class="pass">${threeSymbolProbes.learnedExact}/${threeSymbolProbes.total}</td>
          <td>${threeSymbolProbes.maxLearnedSteps}</td>
        </tr>
      </tbody>
    </table>
  </div>

  <div class="card">
    <h2>5. Reserved Untaught Ordered Pairs (${reservedUntaughtPairs.learnedExact}/${reservedUntaughtPairs.total}) &amp; Unseen 3-Symbol Strings (${threeSymbolProbes.learnedExact}/${threeSymbolProbes.total})</h2>
    <h3>Three-symbol reading probes</h3>
    <p>The final reading lesson used no triples. Three earlier insertion exercises had three-mark targets. Pair reservations refer to the final reading lesson.</p>
    <div class="grid">
      ${threeSymbolProbes.rows
        .map(
          (r) => `<div class="card">
        <img class="thumb" src="${escapeHtml(r.imagePath ?? '')}" alt="${escapeHtml(r.id)}" />
        <div><strong>${escapeHtml(r.id)}</strong></div>
        <div>Expected: <code>[${escapeHtml(r.expected.join(' '))}]</code></div>
        <div>Raw: <code class="${r.rawExact ? 'pass' : 'warn'}">[${escapeHtml((r.rawTokens ?? []).join(' '))}]</code></div>
        <div>Learned: <code class="${r.learnedExact ? 'pass' : 'fail'}">[${escapeHtml((r.learnedTokens ?? []).join(' '))}]</code> (${r.learnedSteps} steps)</div>
      </div>`,
        )
        .join('\n')}
    </div>
    <h3>Sample Reserved Untaught Pairs (Showing First 12 of ${reservedUntaughtPairs.total})</h3>
    <div class="grid">
      ${reservedUntaughtPairs.rows
        .slice(0, 12)
        .map(
          (r) => `<div class="card">
        <img class="thumb" src="${escapeHtml(r.imagePath ?? '')}" alt="${escapeHtml(r.id)}" />
        <div><strong>${escapeHtml(r.id)}</strong></div>
        <div>Expected: <code>[${escapeHtml(r.expected.join(' '))}]</code></div>
        <div>Raw: <code class="${r.rawExact ? 'pass' : 'warn'}">[${escapeHtml((r.rawTokens ?? []).join(' '))}]</code></div>
        <div>Learned: <code class="${r.learnedExact ? 'pass' : 'fail'}">[${escapeHtml((r.learnedTokens ?? []).join(' '))}]</code> (${r.learnedSteps} steps)</div>
      </div>`,
        )
        .join('\n')}
    </div>
  </div>

  <div class="card">
    <h2>6. Targeted Causal Removal &amp; Restoration on Reloaded Freeze (Learning OFF)</h2>
    <table>
      <thead><tr><th>Disabled Procedure</th><th>Role</th><th>Reserved Pairs (Before -&gt; Disabled -&gt; Restored)</th><th>3-Symbol Strings (Before -&gt; Disabled -&gt; Restored)</th></tr></thead>
      <tbody>
        ${causalAblations
          .map(
            (a) => `<tr>
          <td><code>${escapeHtml(a.targetProcId)}</code></td>
          <td>${escapeHtml(a.role)}</td>
          <td>${a.reservedPairs.before}/${a.reservedPairs.total} -&gt; ${a.reservedPairs.disabled}/${a.reservedPairs.total} (${a.reservedPairs.disabledMissingDep} missing_dependency) -&gt; ${a.reservedPairs.restored}/${a.reservedPairs.total}</td>
          <td>${a.threeSymbolStrings.before}/${a.threeSymbolStrings.total} -&gt; ${a.threeSymbolStrings.disabled}/${a.threeSymbolStrings.total} (${a.threeSymbolStrings.disabledMissingDep} missing_dependency) -&gt; ${a.threeSymbolStrings.restored}/${a.threeSymbolStrings.total}</td>
        </tr>`,
          )
          .join('\n')}
      </tbody>
    </table>
  </div>

  <div class="card">
    <h2>7. Honest Failure &amp; Error-Taxonomy Probes</h2>
    <div class="grid">
      ${honestFailures
        .map(
          (f) => `<div class="card">
        <img class="thumb" src="${escapeHtml(f.imagePath)}" alt="${escapeHtml(f.id)}" />
        <div><strong>${escapeHtml(f.id)}</strong></div>
        <div>Category: <code class="fail">${escapeHtml(f.observedCategory)}</code></div>
        <div>Expected: <code>[${escapeHtml(f.expectedTokens.join(' '))}]</code></div>
        <div>Learned: <code>${escapeHtml(f.learnedTokens ? `[${f.learnedTokens.join(' ')}]` : f.learnedErrorCode ?? 'ERROR')}</code> (${f.componentCount} group(s), ${f.learnedSteps} steps)</div>
        <div><small>${escapeHtml(f.failureReason)}</small></div>
      </div>`,
        )
        .join('\n')}
    </div>
  </div>
</body>
</html>`;

  const reportHtmlPath = path.join(outDir, 'visual_curriculum_vl5_report.html');
  fs.writeFileSync(reportHtmlPath, html, 'utf8');

  return {
    reportJsonPath,
    reportHtmlPath,
    libraryFreezePath,
    report,
    summary: {
      outDir,
      floorVersion: VISUAL_V5_FLOOR_VERSION,
      preservedPriorBodies: `${preservedPriorBodiesCount}/20`,
      reloadedProcedures: reloadedLib.getAllProcedures().length,
      preVl5bWall: `${preOrderWall.status} (${preOrderWall.candidatesEvaluated} cands)`,
      origLoRaw: origLoEval.rawGroupOrder.tokens,
      origLoLearnedLtr: origLoEval.learnedLtr.tokens,
      origLoLearnedRtl: origLoEval.learnedRtl.tokens,
      reservedUntaughtPairs: `raw=${reservedUntaughtPairs.rawExact}/${reservedUntaughtPairs.total}, ref=${reservedUntaughtPairs.refExact}/${reservedUntaughtPairs.total}, learned=${reservedUntaughtPairs.learnedExact}/${reservedUntaughtPairs.total}`,
      changedTaughtPairs: `raw=${changedTaughtPairs.rawExact}/${changedTaughtPairs.total}, ref=${changedTaughtPairs.refExact}/${changedTaughtPairs.total}, learned=${changedTaughtPairs.learnedExact}/${changedTaughtPairs.total}`,
      threeSymbolProbes: `raw=${threeSymbolProbes.rawExact}/${threeSymbolProbes.total}, ref=${threeSymbolProbes.refExact}/${threeSymbolProbes.total}, learned=${threeSymbolProbes.learnedExact}/${threeSymbolProbes.total}`,
      maxThreeSymbolSteps: threeSymbolProbes.maxLearnedSteps,
      acquiredLtrIds: [
        vl5a1.procedure.id,
        vl5a2.procedure.id,
        vl5b1Ltr.procedure.id,
        vl5b2Ltr.procedure.id,
        vl5b3Ltr.procedure.id,
        vl5cLtr.procedure.id,
      ],
      ltrBeforeBody: vl5b1Ltr.procedure.prettyBody,
      rtlBeforeBody: vl5b1Rtl.procedure.prettyBody,
      ltrInsertBody: vl5b2Ltr.procedure.prettyBody,
      ltrOrderBody: vl5b3Ltr.procedure.prettyBody,
      ltrReaderBody: vl5cLtr.procedure.prettyBody,
    },
  };
}

if (require.main === module) {
  const argIdx = process.argv.indexOf('--out-dir');
  const outDir =
    argIdx >= 0 && process.argv[argIdx + 1]
      ? path.resolve(process.argv[argIdx + 1])
      : makeUniqueVl5DefaultOutDir();
  const res = runVisualCurriculumVl5Demo(outDir);
  console.log('VL5 visual curriculum demo completed successfully:');
  console.log(JSON.stringify(res.summary, null, 2));
  console.log(`HTML report: ${res.reportHtmlPath}`);
}
