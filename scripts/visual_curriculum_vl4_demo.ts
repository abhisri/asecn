/**
 * Runnable VL4 Visual Curriculum Demo: Precursor Spatial-Distribution Acquisition
 * & Four Isolated Block Glyphs (`I`, `O`, `L`, `MIRROR_L`)
 * (`scripts/visual_curriculum_vl4_demo.ts`).
 *
 * Demonstrates curriculum-first precursor acquisition on unchanged `vl3-floor-v1`
 * (40 ops, 9 constants — ZERO new primitives, ZERO new constants, ZERO OCR,
 * ZERO stored bitmaps, ZERO per-letter primitives or glyph templates, ZERO
 * edits to `src/core/` or `src/domains/`):
 *
 *   1. Disclosed replay of accepted VL0–VL3 (13 procedures) on `vl3-floor-v1`.
 *   2. Capability wall BEFORE precursors: attempting the 4-glyph task directly
 *      solves `I` (`VL2_IS_FILLED_4`) while `L`, `MIRROR_L`, and `O` all return
 *      `NO_VALID_CANDIDATE` (matched-bounds/matched-ink `L` vs `MIRROR_L`,
 *      matched-occupancy `6x6 O` vs `3x3 L`, interleaved ink counts).
 *   3. Simpler precursor syllabus (non-glyph pixel clusters):
 *        - VL4a (`VL4_MEAN_X_14`): mean horizontal coordinate of dark pixels (`deps=[VL1_MASK_1]`)
 *        - VL4b (`VL4_LEFT_MASS_DIST_15`): `meanX - minX` (`deps=[VL1_BOUNDS_2, VL4_MEAN_X_14]`)
 *        - VL4c (`VL4_RIGHT_MASS_DIST_16`): `maxX - meanX` (`deps=[VL1_BOUNDS_2, VL4_MEAN_X_14]`)
 *   4. Breakthrough on the 4-glyph task using common candidate machinery across
 *      all four classes (`VL4_IS_I_17`, `VL4_IS_L_18`, `VL4_IS_MIRROR_L_19`,
 *      `VL4_IS_O_20`), persisted as a 20-procedure library freeze for future VL5.
 *   5. Distinguishing-example ablation (without vs. with wide-I / narrow-O and
 *      matched-mirror counterexamples).
 *   6. Strict JSON freeze reload + 17/17 changed-position/size/contrast + empty
 *      probes, layered causal removal/restoration (learning OFF), and 6 honest
 *      confusion & unsupported-input probes (`GAMMA`, `U`, `PLUS`, `C`,
 *      contrast reversal, and unsegmented two-glyph `L + O`).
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
  VISUAL_SCALAR_CONSTANTS,
  VISUAL_V3_FLOOR_VERSION,
  VISUAL_V3_PRIMITIVE_OPS,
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
  VL3D_FILLED_LEFT_OF_PARTIAL_TEACHING_SPECS,
  VL4_GLYPH_DEV_PROBES,
  VL4_GLYPH_HONEST_FAILURE_PROBES,
  VL4_GLYPH_TEACHING_SPECS,
  VL4_GLYPH_WORKSHEETS,
  VL4_PRECURSOR_TEACHING_SPECS,
  Vl4GlyphClass,
  Vl4GlyphSceneSpec,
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
import { assertOutputDirAvailable } from './visual_curriculum_demo';

export function makeUniqueVl4DefaultOutDir(now = new Date()): string {
  const dateDir = now.toISOString().slice(0, 10);
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const suffix = `${stamp}-p${process.pid}-${Math.random().toString(36).slice(2, 6)}`;
  return path.resolve(
    __dirname,
    `../runs/${dateDir}/vision-curriculum-vl4-glyphs-${suffix}`,
  );
}

function renderGlyphPng(img: GrayscaleImage, scale: number): Buffer {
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

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const GLYPH_CLASSES: readonly Vl4GlyphClass[] = ['I', 'O', 'L', 'MIRROR_L'];

function evaluateGlyphEnsemble(
  specs: readonly Vl4GlyphSceneSpec[],
  lib: ProcedureLibrary,
  registry: ReturnType<typeof createVisualV3PrimitiveRegistry>,
  classProcIds: Readonly<Record<Vl4GlyphClass, string>>,
): {
  readonly exactMatches: number;
  readonly total: number;
  readonly rows: Array<{
    readonly id: string;
    readonly expected: string;
    readonly fired: readonly Vl4GlyphClass[];
    readonly exactMatch: boolean;
    readonly errorCodes: readonly string[];
    readonly calledProcIds: readonly string[];
    readonly note: string;
  }>;
} {
  let exactMatches = 0;
  const rows: Array<{
    readonly id: string;
    readonly expected: string;
    readonly fired: readonly Vl4GlyphClass[];
    readonly exactMatch: boolean;
    readonly errorCodes: readonly string[];
    readonly calledProcIds: readonly string[];
    readonly note: string;
  }> = [];

  for (const spec of specs) {
    const rendered = renderVl4GlyphScene(spec);
    const fired: Vl4GlyphClass[] = [];
    const errorCodes = new Set<string>();
    const called = new Set<string>();
    for (const cls of GLYPH_CLASSES) {
      const res = executeAcquiredProcedureById(
        classProcIds[cls],
        { observation: rendered.image, query: null },
        lib,
        registry,
        DEFAULT_EXECUTION_BUDGET,
      );
      for (const t of res.callTrace) called.add(t.procId);
      if (res.ok) {
        if (res.value === true) fired.push(cls);
      } else if (res.errorCode) {
        errorCodes.add(res.errorCode);
      }
    }
    const exactMatch =
      errorCodes.size === 0 &&
      (spec.glyph === 'empty'
        ? fired.length === 0
        : fired.length === 1 && fired[0] === spec.glyph);
    if (exactMatch) exactMatches++;
    rows.push({
      id: spec.id,
      expected: spec.glyph,
      fired,
      exactMatch,
      errorCodes: [...errorCodes].sort(),
      calledProcIds: [...called].sort(),
      note: spec.note,
    });
  }
  return { exactMatches, total: specs.length, rows };
}

export function runVisualCurriculumVl4Demo(outDir: string): {
  readonly reportJsonPath: string;
  readonly reportHtmlPath: string;
  readonly libraryFreezePath: string;
  readonly summary: Record<string, unknown>;
} {
  assertOutputDirAvailable(outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const imgDir = path.join(outDir, 'images');
  fs.mkdirSync(imgDir, { recursive: true });

  const registry = createVisualV3PrimitiveRegistry();
  const library = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  const learner = new ProcedureLearner(registry, library);

  const loadFromFreeze = (frz: ReturnType<ProcedureLibrary['exportFreeze']>): ProcedureLibrary => {
    const lib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
    lib.importFreeze(frz, registry);
    return lib;
  };

  // ── Stage 1: Replay accepted VL0–VL3 (13 procedures) on unchanged vl3-floor-v1
  const rMask = learner.learnProcedure({
    lessonId: 'VL1a_replay',
    procedureName: 'select_dark_mark_pixels',
    idPrefix: 'VL1_MASK',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<coord>',
    trainingExamples: buildMaskTrainingExamples(VL1_DARK_TEACHING_SPECS),
    evaluateOutput: evaluateCoordMaskOutput,
  });
  const rBounds = learner.learnProcedure({
    lessonId: 'VL1b_replay',
    procedureName: 'dark_mark_bounds',
    idPrefix: 'VL1_BOUNDS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'option<bounds>',
    trainingExamples: buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS),
    evaluateOutput: evaluateBoundsOutput,
  });
  const rOcc = learner.learnProcedure({
    lessonId: 'VL2a_replay',
    procedureName: 'mark_bounding_box_occupancy',
    idPrefix: 'VL2_OCCUPANCY',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'num',
    trainingExamples: buildOccupancyTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
    evaluateOutput: evaluateNumericDescriptorOutput,
  });
  const rFilled = learner.learnProcedure({
    lessonId: 'VL2b_replay',
    procedureName: 'is_filled_bounding_rect',
    idPrefix: 'VL2_IS_FILLED',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'bool',
    trainingExamples: buildFilledRectTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
    evaluateOutput: evaluateBooleanOutput,
  });
  const rAdj = learner.learnProcedure({
    lessonId: 'VL2c1_replay',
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
  const rTouches = learner.learnProcedure({
    lessonId: 'VL2c2_replay',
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
  const rMerge = learner.learnProcedure({
    lessonId: 'VL2c3_replay',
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
  const rGroup = learner.learnProcedure({
    lessonId: 'VL2c4_replay',
    procedureName: 'group_foreground_4connected',
    idPrefix: 'VL2_GROUP',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: buildGroupTrainingExamples(VL2C_GROUP_TEACHING_SPECS),
    evaluateOutput: evaluateCoordPartitionOutput,
  });
  const rFilledGroups = learner.learnProcedure({
    lessonId: 'VL2d_replay',
    procedureName: 'select_filled_rect_groups',
    idPrefix: 'VL2_FILLED_GROUPS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: buildFilledGroupsTrainingExamples(VL2D_FILLED_GROUPS_TEACHING_SPECS),
    evaluateOutput: evaluateCoordPartitionOutput,
  });
  const rLeftOf = learner.learnProcedure({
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
  });
  const rAbove = learner.learnProcedure({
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
  });
  const rPartialGroups = learner.learnProcedure({
    lessonId: 'VL3c_replay',
    procedureName: 'select_partial_groups',
    idPrefix: 'VL3_PARTIAL_GROUPS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: buildPartialGroupsTrainingExamples(VL2D_FILLED_GROUPS_TEACHING_SPECS),
    evaluateOutput: evaluateCoordPartitionOutput,
  });
  const rFilledLeftPartial = learner.learnProcedure({
    lessonId: 'VL3d_replay',
    procedureName: 'is_filled_left_of_partial',
    idPrefix: 'VL3_FILLED_LEFT_OF_PARTIAL',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'bool',
    trainingExamples: buildVl3dTrainingExamples(VL3D_FILLED_LEFT_OF_PARTIAL_TEACHING_SPECS),
    evaluateOutput: evaluateBooleanOutput,
  });
  if (
    !rMask.procedure || !rBounds.procedure || !rOcc.procedure || !rFilled.procedure ||
    !rAdj.procedure || !rTouches.procedure || !rMerge.procedure || !rGroup.procedure ||
    !rFilledGroups.procedure || !rLeftOf.procedure || !rAbove.procedure ||
    !rPartialGroups.procedure || !rFilledLeftPartial.procedure
  ) {
    throw new Error('VL0–VL3 replay unexpectedly failed');
  }

  // ── Stage 2: Step 1 of Curriculum Protocol — Attempt VL4 BEFORE Precursors ─
  const vl3Freeze = library.exportFreeze();
  const wallBeforePrecursors = GLYPH_CLASSES.map((cls) => {
    const wallLib = loadFromFreeze(vl3Freeze);
    const wallLearner = new ProcedureLearner(registry, wallLib);
    const out = wallLearner.learnProcedure({
      lessonId: `VL4_wall_before_precursors_${cls}`,
      procedureName: `wall_is_${cls.toLowerCase()}`,
      idPrefix: `VL4_WALL_${cls}`,
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'bool',
      trainingExamples: buildVl4GlyphTrainingExamples(VL4_GLYPH_TEACHING_SPECS, cls),
      evaluateOutput: evaluateBooleanOutput,
    });
    return {
      glyphClass: cls,
      status: out.status,
      prettyBody: out.procedure?.prettyBody ?? null,
      candidatesEvaluated: out.candidatesEvaluated,
      executionsUsed: out.executionsUsed,
      elapsedMs: out.elapsedMs,
    };
  });

  // ── Stage 3: Precursor Spatial-Distribution Syllabus (0 new primitives!) ───
  const vl4a = learner.learnProcedure({
    lessonId: 'VL4a_mean_x',
    procedureName: 'foreground_mean_x',
    idPrefix: 'VL4_MEAN_X',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'num',
    trainingExamples: buildVl4PrecursorExamples(VL4_PRECURSOR_TEACHING_SPECS, 'meanX'),
    evaluateOutput: evaluateNumericDescriptorOutput,
  });
  if (vl4a.status !== 'ACQUIRED' || !vl4a.procedure) {
    throw new Error(`VL4a failed: ${vl4a.status}`);
  }

  const vl4b = learner.learnProcedure({
    lessonId: 'VL4b_left_mass_dist',
    procedureName: 'left_mass_distance',
    idPrefix: 'VL4_LEFT_MASS_DIST',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'num',
    trainingExamples: buildVl4PrecursorExamples(VL4_PRECURSOR_TEACHING_SPECS, 'leftMassDist'),
    evaluateOutput: evaluateNumericDescriptorOutput,
  });
  if (vl4b.status !== 'ACQUIRED' || !vl4b.procedure) {
    throw new Error(`VL4b failed: ${vl4b.status}`);
  }

  const vl4c = learner.learnProcedure({
    lessonId: 'VL4c_right_mass_dist',
    procedureName: 'right_mass_distance',
    idPrefix: 'VL4_RIGHT_MASS_DIST',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'num',
    trainingExamples: buildVl4PrecursorExamples(VL4_PRECURSOR_TEACHING_SPECS, 'rightMassDist'),
    evaluateOutput: evaluateNumericDescriptorOutput,
  });
  if (vl4c.status !== 'ACQUIRED' || !vl4c.procedure) {
    throw new Error(`VL4c failed: ${vl4c.status}`);
  }

  // ── Stage 4: Distinguishing-Example Ablation ────────────────────────────────
  const postPrecursorFreeze = library.exportFreeze();
  // 4a. Without wide-I & narrow-O distinguishing examples: O learns half-width > 1 shortcut
  const shortcutSpecsO: Vl4GlyphSceneSpec[] = VL4_GLYPH_TEACHING_SPECS.map((s) => {
    if (s.id === 'vl4_tr_I_02') {
      return { ...s, x0: 2, y0: 5, x1: 4, y1: 10, note: 'Narrow 3x6 I (no wide-I distinguishing example)' };
    }
    if (s.id === 'vl4_tr_O_02') {
      return { ...s, x0: 6, y0: 4, x1: 9, y1: 7, note: '4x4 O (no narrow-O distinguishing example)' };
    }
    return s;
  });
  const shortcutLibO = loadFromFreeze(postPrecursorFreeze);
  const shortcutLrnO = new ProcedureLearner(registry, shortcutLibO);
  const shortcutOutO = shortcutLrnO.learnProcedure({
    lessonId: 'VL4_distinguishing_control_O_without_width_counterexamples',
    procedureName: 'shortcut_is_o',
    idPrefix: 'SHORTCUT_O',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'bool',
    trainingExamples: buildVl4GlyphTrainingExamples(shortcutSpecsO, 'O'),
    evaluateOutput: evaluateBooleanOutput,
  });
  let shortcutOProbeAccuracy = 0;
  if (shortcutOutO.procedure) {
    for (const pr of VL4_GLYPH_DEV_PROBES) {
      const r = executeAcquiredProcedureById(
        shortcutOutO.procedure.id,
        { observation: renderVl4GlyphScene(pr).image, query: null },
        shortcutLibO,
        registry,
        DEFAULT_EXECUTION_BUDGET,
      );
      if (r.ok && r.value === (pr.glyph === 'O')) shortcutOProbeAccuracy++;
    }
  }

  // 4b. Without O and MIRROR_L counterexamples: L cheats via non-filled shortcut -> 4/4 FP on MIRROR_L
  const shortcutSpecsL = VL4_GLYPH_TEACHING_SPECS.filter(
    (s) => s.glyph === 'I' || s.glyph === 'L' || s.glyph === 'empty',
  );
  const shortcutLibL = loadFromFreeze(postPrecursorFreeze);
  const shortcutLrnL = new ProcedureLearner(registry, shortcutLibL);
  const shortcutOutL = shortcutLrnL.learnProcedure({
    lessonId: 'VL4_distinguishing_control_L_without_partial_and_mirror',
    procedureName: 'shortcut_is_l',
    idPrefix: 'SHORTCUT_L',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'bool',
    trainingExamples: buildVl4GlyphTrainingExamples(shortcutSpecsL, 'L'),
    evaluateOutput: evaluateBooleanOutput,
  });
  let shortcutLMirrorFalsePositives = 0;
  if (shortcutOutL.procedure) {
    for (const pr of VL4_GLYPH_DEV_PROBES.filter((p) => p.glyph === 'MIRROR_L')) {
      const r = executeAcquiredProcedureById(
        shortcutOutL.procedure.id,
        { observation: renderVl4GlyphScene(pr).image, query: null },
        shortcutLibL,
        registry,
        DEFAULT_EXECUTION_BUDGET,
      );
      if (r.ok && r.value === true) shortcutLMirrorFalsePositives++;
    }
  }

  // ── Stage 5: Acquire All 4 Isolated Glyph Discriminators (Common Search!) ──
  const glyphOutcomes = {
    I: learner.learnProcedure({
      lessonId: 'VL4d_glyph_I',
      procedureName: 'is_glyph_I',
      idPrefix: 'VL4_IS_I',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'bool',
      trainingExamples: buildVl4GlyphTrainingExamples(VL4_GLYPH_TEACHING_SPECS, 'I'),
      evaluateOutput: evaluateBooleanOutput,
    }),
    L: learner.learnProcedure({
      lessonId: 'VL4d_glyph_L',
      procedureName: 'is_glyph_L',
      idPrefix: 'VL4_IS_L',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'bool',
      trainingExamples: buildVl4GlyphTrainingExamples(VL4_GLYPH_TEACHING_SPECS, 'L'),
      evaluateOutput: evaluateBooleanOutput,
    }),
    MIRROR_L: learner.learnProcedure({
      lessonId: 'VL4d_glyph_MIRROR_L',
      procedureName: 'is_glyph_MIRROR_L',
      idPrefix: 'VL4_IS_MIRROR_L',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'bool',
      trainingExamples: buildVl4GlyphTrainingExamples(VL4_GLYPH_TEACHING_SPECS, 'MIRROR_L'),
      evaluateOutput: evaluateBooleanOutput,
    }),
    O: learner.learnProcedure({
      lessonId: 'VL4d_glyph_O',
      procedureName: 'is_glyph_O',
      idPrefix: 'VL4_IS_O',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'bool',
      trainingExamples: buildVl4GlyphTrainingExamples(VL4_GLYPH_TEACHING_SPECS, 'O'),
      evaluateOutput: evaluateBooleanOutput,
    }),
  };
  for (const cls of GLYPH_CLASSES) {
    if (glyphOutcomes[cls].status !== 'ACQUIRED' || !glyphOutcomes[cls].procedure) {
      throw new Error(`VL4d ${cls} acquisition failed: ${glyphOutcomes[cls].status}`);
    }
  }

  // ── Stage 6: Strict JSON Freeze (20 Procedures Saved for Future VL5!) ──────
  const freeze = library.exportFreeze();
  const libraryFreezePath = path.join(outDir, 'vl4_procedure_library_freeze.json');
  fs.writeFileSync(libraryFreezePath, JSON.stringify(freeze, null, 2), 'utf8');
  const reloadedLib = loadFromFreeze(JSON.parse(fs.readFileSync(libraryFreezePath, 'utf8')));

  const classProcIds: Record<Vl4GlyphClass, string> = {
    I: glyphOutcomes.I.procedure!.id,
    O: glyphOutcomes.O.procedure!.id,
    L: glyphOutcomes.L.procedure!.id,
    MIRROR_L: glyphOutcomes.MIRROR_L.procedure!.id,
  };

  // Render thumbnails and evaluate all 17 changed-position/size/contrast + empty probes
  const probeEval = evaluateGlyphEnsemble(VL4_GLYPH_DEV_PROBES, reloadedLib, registry, classProcIds);
  const probeImageMap: Record<string, string> = {};
  for (const pr of VL4_GLYPH_DEV_PROBES) {
    const imgRel = `images/${pr.id}.png`;
    fs.writeFileSync(path.join(outDir, imgRel), renderGlyphPng(renderVl4GlyphScene(pr).image, 10));
    probeImageMap[pr.id] = imgRel;
  }

  // ── Stage 7: Layered Causal Removal & Restoration (Learning OFF) ───────────
  const scoreSingleClass = (lib: ProcedureLibrary, cls: Vl4GlyphClass): number => {
    let ok = 0;
    for (const pr of VL4_GLYPH_DEV_PROBES) {
      const r = executeAcquiredProcedureById(
        classProcIds[cls],
        { observation: renderVl4GlyphScene(pr).image, query: null },
        lib,
        registry,
        DEFAULT_EXECUTION_BUDGET,
      );
      if (r.ok && r.value === (pr.glyph === cls)) ok++;
    }
    return ok;
  };
  const ablationTargets = [
    { procId: vl4b.procedure.id, role: 'VL4b left_mass_dist (breaks L, MIRROR_L, O; I stays 17/17)' },
    { procId: vl4a.procedure.id, role: 'VL4a mean_x (breaks L, MIRROR_L, O; I stays 17/17)' },
    { procId: rPartialGroups.procedure.id, role: 'VL3c partial_groups (breaks O; I, L, MIRROR_L stay 17/17)' },
    { procId: rMask.procedure.id, role: 'VL1a dark_mask (breaks all 4 glyph classes)' },
  ];
  const causalAblations = ablationTargets.map((t) => {
    const abLib = loadFromFreeze(freeze);
    const before = evaluateGlyphEnsemble(VL4_GLYPH_DEV_PROBES, abLib, registry, classProcIds).exactMatches;
    abLib.setLifecycleState(t.procId, 'disabled');
    const disabledEnsemble = evaluateGlyphEnsemble(VL4_GLYPH_DEV_PROBES, abLib, registry, classProcIds).exactMatches;
    const disabledPerClass: Record<Vl4GlyphClass, number> = {
      I: scoreSingleClass(abLib, 'I'),
      O: scoreSingleClass(abLib, 'O'),
      L: scoreSingleClass(abLib, 'L'),
      MIRROR_L: scoreSingleClass(abLib, 'MIRROR_L'),
    };
    abLib.setLifecycleState(t.procId, 'active');
    const restored = evaluateGlyphEnsemble(VL4_GLYPH_DEV_PROBES, abLib, registry, classProcIds).exactMatches;
    return {
      targetProcId: t.procId,
      role: t.role,
      before,
      disabled: disabledEnsemble,
      disabledPerClass,
      restored,
      total: VL4_GLYPH_DEV_PROBES.length,
    };
  });

  // ── Stage 8: 6 Honest Confusion & Unsupported-Input Failure Probes ─────────
  const honestFailures = VL4_GLYPH_HONEST_FAILURE_PROBES.map((spec) => {
    const rendered = renderVl4GlyphScene(spec);
    const imgRel = `images/${spec.id}.png`;
    fs.writeFileSync(path.join(outDir, imgRel), renderGlyphPng(rendered.image, 10));
    const fired: Vl4GlyphClass[] = [];
    const executionErrors: Record<string, string> = {};
    for (const cls of GLYPH_CLASSES) {
      const r = executeAcquiredProcedureById(
        classProcIds[cls],
        { observation: rendered.image, query: null },
        reloadedLib,
        registry,
        DEFAULT_EXECUTION_BUDGET,
      );
      if (!r.ok) {
        executionErrors[cls] = r.errorCode ?? 'RUNTIME_ERROR';
      } else if (r.value === true) {
        fired.push(cls);
      }
    }
    return {
      id: spec.id,
      shape: spec.glyph,
      imagePath: imgRel,
      firedClasses: fired,
      executionErrors,
      meanX: Number(rendered.meanX.toFixed(3)),
      boxMidX: Number(rendered.boxMidX.toFixed(3)),
      horizOffset: Number(rendered.horizOffset.toFixed(3)),
      note: spec.note,
    };
  });

  // ── Stage 9: Report JSON & Visual HTML ─────────────────────────────────────
  const serializeOutcome = (o: typeof vl4a) => ({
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
  });

  const report = {
    generatedAt: new Date().toISOString(),
    curriculum: 'VL4 Isolated Block Glyphs via Zero-New-Primitive Spatial-Distribution Precursors',
    primitiveFloor: {
      floorVersion: VISUAL_V3_FLOOR_VERSION,
      totalOpCount: VISUAL_V3_PRIMITIVE_OPS.length,
      newOpsAddedForVl4: 0,
      scalarConstantsCount: VISUAL_SCALAR_CONSTANTS.length,
      newConstantsAddedForVl4: 0,
      suppliedSearchExtensions: [
        'Generic mapped-sum reduction atoms `reduce(map(listSrc, p => proj(p)), 0, add)` for scalar num lessons in src/learning/procedureLearner.ts',
        'Direct Depth-2 `sub`/`div`/`add` numeric evaluation + minimal-dependency guard selection in Pattern 3a',
        'Behavioral `passMask` deduplication + generic 2-clause `and`/`or` (+ empty/null guard) combiner in Pattern 3b (mirrors Pattern 1)',
      ],
    },
    worksheets: VL4_GLYPH_WORKSHEETS,
    wallBeforePrecursors,
    acquiredPrecursors: [vl4a, vl4b, vl4c].map(serializeOutcome),
    distinguishingExampleControls: {
      classO_withWideIAndNarrowOReplaced: {
        status: shortcutOutO.status,
        prettyBody: shortcutOutO.procedure?.prettyBody ?? null,
        probeAccuracyOutOf17: shortcutOProbeAccuracy,
      },
      classL_withoutOAndMirroredL: {
        status: shortcutOutL.status,
        prettyBody: shortcutOutL.procedure?.prettyBody ?? null,
        mirrorProbeFalsePositivesOutOf4: shortcutLMirrorFalsePositives,
      },
    },
    acquiredGlyphDiscriminators: [
      glyphOutcomes.I,
      glyphOutcomes.L,
      glyphOutcomes.MIRROR_L,
      glyphOutcomes.O,
    ].map(serializeOutcome),
    reloadedLibraryProcedureCount: reloadedLib.getAllProcedures().length,
    devProbes: {
      exactMatches: probeEval.exactMatches,
      total: probeEval.total,
      results: probeEval.rows.map((r) => ({ ...r, imagePath: probeImageMap[r.id] })),
    },
    causalAblations,
    honestFailures,
  };

  const reportJsonPath = path.join(outDir, 'visual_curriculum_vl4_report.json');
  fs.writeFileSync(reportJsonPath, JSON.stringify(report, null, 2), 'utf8');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>ECN VL4 — Isolated Block Glyphs via Zero-New-Primitive Precursor Curriculum</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 24px; color: #111827; background: #f9fafb; }
    h1, h2, h3 { color: #0f172a; }
    .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 16px; margin-bottom: 18px; }
    table { border-collapse: collapse; width: 100%; font-size: 13px; }
    th, td { border: 1px solid #e5e7eb; padding: 8px; text-align: left; vertical-align: top; }
    th { background: #f3f4f6; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; background: #f3f4f6; padding: 2px 5px; border-radius: 4px; }
    .pass { color: #047857; font-weight: 600; }
    .warn { color: #b45309; font-weight: 600; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; }
    .thumb { image-rendering: pixelated; border: 1px solid #d1d5db; max-width: 100%; }
  </style>
</head>
<body>
  <h1>ECN VL4: Four Isolated Block Glyphs (<code>I</code>, <code>O</code>, <code>L</code>, <code>MIRROR_L</code>) via Precursor Teaching</h1>
  <p><strong>Primitive floor:</strong> unchanged <code>${escapeHtml(VISUAL_V3_FLOOR_VERSION)}</code> (${VISUAL_V3_PRIMITIVE_OPS.length} ops, ${VISUAL_SCALAR_CONSTANTS.length} constants — <strong>0 new primitives, 0 new constants</strong>, 0 OCR, 0 stored bitmaps, 0 edits to <code>src/core/</code> or <code>src/domains/</code>).</p>

  <div class="card">
    <h2>1. Capability Wall Before Precursors (13 VL0–VL3 Procedures Only)</h2>
    <table>
      <thead><tr><th>Glyph Class</th><th>Status</th><th>Acquired Body</th><th>Candidates</th></tr></thead>
      <tbody>
        ${wallBeforePrecursors
          .map(
            (w) => `<tr>
          <td><code>${escapeHtml(w.glyphClass)}</code></td>
          <td class="${w.status === 'ACQUIRED' ? 'pass' : 'warn'}">${escapeHtml(w.status)}</td>
          <td><code>${escapeHtml(w.prettyBody ?? 'none')}</code></td>
          <td>${w.candidatesEvaluated}</td>
        </tr>`,
          )
          .join('\n')}
      </tbody>
    </table>
  </div>

  <div class="card">
    <h2>2. Acquired Spatial-Distribution Precursors (Non-Glyph Pixel Clusters, 0 New Primitives)</h2>
    <table>
      <thead><tr><th>ID</th><th>Acquired Body</th><th>Dependencies</th><th>Work</th></tr></thead>
      <tbody>
        ${report.acquiredPrecursors
          .map(
            (p) => `<tr>
          <td><code>${escapeHtml(p.id)}</code></td>
          <td><code>${escapeHtml(p.prettyBody)}</code></td>
          <td><code>${escapeHtml(p.dependencies.join(', '))}</code></td>
          <td>${p.candidatesEvaluated} cands / ${p.executionsUsed} execs (${p.elapsedMs} ms)</td>
        </tr>`,
          )
          .join('\n')}
      </tbody>
    </table>
  </div>

  <div class="card">
    <h2>3. Acquired Glyph Discriminators (Common Candidate Machinery Across All 4 Classes, 20-Proc Freeze)</h2>
    <p><strong>Distinguishing-example controls:</strong>
      With wide-I and narrow-O replaced by easier shapes, <code>O</code> learns shortcut <code>${escapeHtml(shortcutOutO.procedure?.prettyBody ?? 'none')}</code> (${shortcutOProbeAccuracy}/17 probes).
      With both <code>O</code> and <code>MIRROR_L</code> withheld, <code>L</code> learns <code>${escapeHtml(shortcutOutL.procedure?.prettyBody ?? 'none')}</code> (${shortcutLMirrorFalsePositives}/4 false positives on <code>MIRROR_L</code> probes).</p>
    <table>
      <thead><tr><th>ID</th><th>Acquired Body</th><th>Dependencies</th><th>Alts</th><th>Work</th></tr></thead>
      <tbody>
        ${report.acquiredGlyphDiscriminators
          .map(
            (p) => `<tr>
          <td><code>${escapeHtml(p.id)}</code></td>
          <td><code>${escapeHtml(p.prettyBody)}</code></td>
          <td><code>${escapeHtml(p.dependencies.join(', '))}</code></td>
          <td>${p.alternatives.length}</td>
          <td>${p.candidatesEvaluated} cands / ${p.executionsUsed} execs (${p.elapsedMs} ms)</td>
        </tr>`,
          )
          .join('\n')}
      </tbody>
    </table>
  </div>

  <div class="card">
    <h2>4. Reloaded Changed-Position, Changed-Size &amp; Empty Probes (${probeEval.exactMatches}/${probeEval.total})</h2>
    <div class="grid">
      ${report.devProbes.results
        .map(
          (r) => `<div class="card">
        <img class="thumb" src="${escapeHtml(r.imagePath)}" alt="${escapeHtml(r.id)}" />
        <div><strong>${escapeHtml(r.id)}</strong></div>
        <div>Expected: <code>${escapeHtml(r.expected)}</code> | Fired: <code class="${r.exactMatch ? 'pass' : 'warn'}">${escapeHtml(r.fired.join(', ') || 'NONE')}</code></div>
        <div><small>${escapeHtml(r.note)}</small></div>
      </div>`,
        )
        .join('\n')}
    </div>
  </div>

  <div class="card">
    <h2>5. Layered Causal Removal &amp; Restoration (Learning OFF)</h2>
    <table>
      <thead><tr><th>Disabled Procedure</th><th>Role</th><th>Before -&gt; Disabled -&gt; Restored</th></tr></thead>
      <tbody>
        ${causalAblations
          .map(
            (a) => `<tr>
          <td><code>${escapeHtml(a.targetProcId)}</code></td>
          <td>${escapeHtml(a.role)}</td>
          <td>${a.before}/${a.total} -&gt; ${a.disabled}/${a.total} -&gt; ${a.restored}/${a.total}</td>
        </tr>`,
          )
          .join('\n')}
      </tbody>
    </table>
  </div>

  <div class="card">
    <h2>6. Honest Confusion &amp; Unsupported-Input Probes</h2>
    <div class="grid">
      ${honestFailures
        .map(
          (f) => `<div class="card">
        <img class="thumb" src="${escapeHtml(f.imagePath)}" alt="${escapeHtml(f.id)}" />
        <div><strong>${escapeHtml(f.id)}</strong> (<code>${escapeHtml(f.shape)}</code>)</div>
        <div>Fired: <code class="warn">${escapeHtml(f.firedClasses.join(', ') || 'NONE')}</code>${Object.keys(f.executionErrors).length > 0 ? ` | Errors: <code class="warn">${escapeHtml(Object.entries(f.executionErrors).map(([k, v]) => `${k}:${v}`).join(', '))}</code>` : ''}</div>
        <div><small>${escapeHtml(f.note)}</small></div>
      </div>`,
        )
        .join('\n')}
    </div>
  </div>
</body>
</html>`;

  const reportHtmlPath = path.join(outDir, 'visual_curriculum_vl4_report.html');
  fs.writeFileSync(reportHtmlPath, html, 'utf8');

  return {
    reportJsonPath,
    reportHtmlPath,
    libraryFreezePath,
    summary: {
      outDir,
      newPrimitivesAdded: 0,
      reloadedProcedures: reloadedLib.getAllProcedures().length,
      wallBeforePrecursors: wallBeforePrecursors.map((w) => `${w.glyphClass}:${w.status}`),
      probesExact: `${probeEval.exactMatches}/${probeEval.total}`,
      acquiredPrecursors: [vl4a.procedure.id, vl4b.procedure.id, vl4c.procedure.id],
      acquiredGlyphs: [
        glyphOutcomes.I.procedure!.id,
        glyphOutcomes.L.procedure!.id,
        glyphOutcomes.MIRROR_L.procedure!.id,
        glyphOutcomes.O.procedure!.id,
      ],
    },
  };
}

if (require.main === module) {
  const argIdx = process.argv.indexOf('--out-dir');
  const outDir =
    argIdx >= 0 && process.argv[argIdx + 1]
      ? path.resolve(process.argv[argIdx + 1])
      : makeUniqueVl4DefaultOutDir();
  const res = runVisualCurriculumVl4Demo(outDir);
  console.log('VL4 visual curriculum demo completed successfully:');
  console.log(JSON.stringify(res.summary, null, 2));
  console.log(`HTML report: ${res.reportHtmlPath}`);
}
