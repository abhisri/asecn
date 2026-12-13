/**
 * Focused Verification Suite for VL4 Isolated Block Glyphs via
 * Zero-New-Primitive Spatial-Distribution Precursors
 * (`tests/visual_curriculum_vl4_test.ts`).
 *
 * Checks:
 *   V4C1 — Domain isolation (`src/learning/**` 0 vision/domain/core imports) &
 *          ZERO new visual primitives or constants (`vl3-floor-v1`: 40 ops, 9 constants,
 *          0 centroid/quadrant/stroke/letter primitives).
 *   V4C2 — Capability wall before precursors: starting from the 13 VL0–VL3 procedures,
 *          `I` acquires `VL2_IS_FILLED_4`, while `L`, `MIRROR_L`, and `O` fail honestly
 *          (`NO_VALID_CANDIDATE`).
 *   V4C3 — Precursor syllabus (non-glyph pixel clusters): acquires `VL4_MEAN_X_14`
 *          (`deps=[VL1_MASK_1]`), `VL4_LEFT_MASS_DIST_15` (`deps=[VL1_BOUNDS_2, VL4_MEAN_X_14]`),
 *          and `VL4_RIGHT_MASS_DIST_16` (`deps=[VL1_BOUNDS_2, VL4_MEAN_X_14]`).
 *   V4C4 — Common-search 4-glyph acquisition (`VL4_IS_I_17`, `VL4_IS_L_18`,
 *          `VL4_IS_MIRROR_L_19`, `VL4_IS_O_20`) & live cross-rung callTrace on `VL4_IS_O_20`
 *          executing retained procedures across VL1, VL2, VL3, and VL4.
 *   V4C5 — Distinguishing-example sensitivity: removing wide-I/narrow-O lets `O` acquire
 *          a width shortcut (< 17/17 on probes); removing matched `MIRROR_L` counterexamples
 *          lets `L` produce false positives on `MIRROR_L` probes (or pick a non-mirror rule).
 *   V4C6 — Strict JSON freeze round-trip reload (`20` procedures saved for future VL5) &
 *          17/17 changed-position, changed-size, changed-contrast, and empty probes.
 *   V4C7 — Layered causal removal & restoration with learning OFF (`VL4_LEFT_MASS_DIST_15`,
 *          `VL4_MEAN_X_14`, `VL3_PARTIAL_GROUPS_12`, `VL1_MASK_1`).
 *   V4C8 — F1 exact execution accounting invariant (`reported === observed`),
 *          `maxCandidates=1` `SEARCH_EXHAUSTED`, and synthetic-clock `TIMEOUT`.
 *   V4C9 — 6 honest confusion & unsupported-input failure probes (`GAMMA`, `U`, `PLUS`,
 *          `C`, `light_on_dark L`, `TWO_GLYPHS_L_O`) + F3 occupied-dir refusal.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  DEFAULT_EXECUTION_BUDGET,
  ProcedureLibrary,
  executeAcquiredProcedureById,
} from '../src/learning/procedureInterpreter';
import { ProcedureLearner } from '../src/learning/procedureLearner';
import {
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
import { OccupiedOutputDirError } from '../scripts/visual_curriculum_demo';
import {
  makeUniqueVl4DefaultOutDir,
  runVisualCurriculumVl4Demo,
} from '../scripts/visual_curriculum_vl4_demo';

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed++;
    console.error(`  [FAIL] ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const CLASSES: readonly Vl4GlyphClass[] = ['I', 'O', 'L', 'MIRROR_L'];

function replayVl0ToVl3(reg: ReturnType<typeof createVisualV3PrimitiveRegistry>): {
  library: ProcedureLibrary;
  learner: ProcedureLearner;
  ids: { mask: string; bounds: string; partialGroups: string };
} {
  const library = new ProcedureLibrary(reg.domainId, reg.floorVersion);
  const learner = new ProcedureLearner(reg, library);
  const r1 = learner.learnProcedure({
    lessonId: 'VL1a', procedureName: 'm', idPrefix: 'VL1_MASK',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'list<coord>',
    trainingExamples: buildMaskTrainingExamples(VL1_DARK_TEACHING_SPECS), evaluateOutput: evaluateCoordMaskOutput,
  });
  const r2 = learner.learnProcedure({
    lessonId: 'VL1b', procedureName: 'b', idPrefix: 'VL1_BOUNDS',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'option<bounds>',
    trainingExamples: buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS), evaluateOutput: evaluateBoundsOutput,
  });
  learner.learnProcedure({
    lessonId: 'VL2a', procedureName: 'o', idPrefix: 'VL2_OCCUPANCY',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'num',
    trainingExamples: buildOccupancyTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS), evaluateOutput: evaluateNumericDescriptorOutput,
  });
  learner.learnProcedure({
    lessonId: 'VL2b', procedureName: 'f', idPrefix: 'VL2_IS_FILLED',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'bool',
    trainingExamples: buildFilledRectTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS), evaluateOutput: evaluateBooleanOutput,
  });
  learner.learnProcedure({
    lessonId: 'VL2c1', procedureName: 'a', idPrefix: 'VL2_ADJ',
    params: [{ name: 'a', type: 'coord' }, { name: 'b', type: 'coord' }], targetReturnType: 'bool',
    trainingExamples: VL2C_ADJ_TEACHING_EXAMPLES, evaluateOutput: evaluateBooleanOutput,
  });
  learner.learnProcedure({
    lessonId: 'VL2c2', procedureName: 't', idPrefix: 'VL2_TOUCHES',
    params: [{ name: 'p', type: 'coord' }, { name: 'g', type: 'list<coord>' }], targetReturnType: 'bool',
    trainingExamples: VL2C_TOUCHES_GROUP_TEACHING_EXAMPLES, evaluateOutput: evaluateBooleanOutput,
  });
  learner.learnProcedure({
    lessonId: 'VL2c3', procedureName: 'ms', idPrefix: 'VL2_MERGE',
    params: [{ name: 'gs', type: 'list<list<coord>>' }, { name: 'p', type: 'coord' }], targetReturnType: 'list<list<coord>>',
    trainingExamples: VL2C_MERGE_STEP_TEACHING_EXAMPLES, evaluateOutput: evaluateCoordPartitionOutput,
  });
  learner.learnProcedure({
    lessonId: 'VL2c4', procedureName: 'g', idPrefix: 'VL2_GROUP',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'list<list<coord>>',
    trainingExamples: buildGroupTrainingExamples(VL2C_GROUP_TEACHING_SPECS), evaluateOutput: evaluateCoordPartitionOutput,
  });
  learner.learnProcedure({
    lessonId: 'VL2d', procedureName: 'fg', idPrefix: 'VL2_FILLED_GROUPS',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'list<list<coord>>',
    trainingExamples: buildFilledGroupsTrainingExamples(VL2D_FILLED_GROUPS_TEACHING_SPECS), evaluateOutput: evaluateCoordPartitionOutput,
  });
  learner.learnProcedure({
    lessonId: 'VL3a', procedureName: 'lo', idPrefix: 'VL3_LEFT_OF',
    params: [{ name: 'a', type: 'option<bounds>' }, { name: 'b', type: 'option<bounds>' }], targetReturnType: 'bool',
    trainingExamples: buildBoundsRelationTrainingExamples(VL3A_LEFT_OF_TEACHING_SPECS), evaluateOutput: evaluateBooleanOutput,
  });
  learner.learnProcedure({
    lessonId: 'VL3b', procedureName: 'ab', idPrefix: 'VL3_ABOVE',
    params: [{ name: 'a', type: 'option<bounds>' }, { name: 'b', type: 'option<bounds>' }], targetReturnType: 'bool',
    trainingExamples: buildBoundsRelationTrainingExamples(VL3B_ABOVE_TEACHING_SPECS), evaluateOutput: evaluateBooleanOutput,
  });
  const r12 = learner.learnProcedure({
    lessonId: 'VL3c', procedureName: 'pg', idPrefix: 'VL3_PARTIAL_GROUPS',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'list<list<coord>>',
    trainingExamples: buildPartialGroupsTrainingExamples(VL2D_FILLED_GROUPS_TEACHING_SPECS), evaluateOutput: evaluateCoordPartitionOutput,
  });
  learner.learnProcedure({
    lessonId: 'VL3d', procedureName: 'flp', idPrefix: 'VL3_FILLED_LEFT_OF_PARTIAL',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'bool',
    trainingExamples: buildVl3dTrainingExamples(VL3D_FILLED_LEFT_OF_PARTIAL_TEACHING_SPECS), evaluateOutput: evaluateBooleanOutput,
  });
  return {
    library,
    learner,
    ids: {
      mask: r1.procedure!.id,
      bounds: r2.procedure!.id,
      partialGroups: r12.procedure!.id,
    },
  };
}

function scoreEnsemble(
  specs: readonly Vl4GlyphSceneSpec[],
  lib: ProcedureLibrary,
  reg: ReturnType<typeof createVisualV3PrimitiveRegistry>,
  classProcIds: Readonly<Record<Vl4GlyphClass, string>>,
): number {
  let ok = 0;
  for (const s of specs) {
    const img = renderVl4GlyphScene(s).image;
    const fired: Vl4GlyphClass[] = [];
    let hasErr = false;
    for (const c of CLASSES) {
      const r = executeAcquiredProcedureById(
        classProcIds[c],
        { observation: img, query: null },
        lib,
        reg,
        DEFAULT_EXECUTION_BUDGET,
      );
      if (!r.ok) hasErr = true;
      else if (r.value === true) fired.push(c);
    }
    if (!hasErr) {
      if (s.glyph === 'empty' && fired.length === 0) ok++;
      else if (s.glyph !== 'empty' && fired.length === 1 && fired[0] === s.glyph) ok++;
    }
  }
  return ok;
}

function run(): void {
  console.log('=== VL4 ISOLATED BLOCK GLYPHS & PRECURSOR CURRICULUM TESTS ===');

  // ── V4C1: Domain isolation & ZERO new visual primitives/constants ──────────
  const learningDir = path.resolve(__dirname, '../src/learning');
  const learningFiles = fs.readdirSync(learningDir).filter((f) => f.endsWith('.ts'));
  const forbiddenImports = learningFiles.filter((f) => {
    const src = fs.readFileSync(path.join(learningDir, f), 'utf8');
    return /(?:from\s+['"]|require\s*\(\s*['"])[^'"]*(?:vision|domains|core)/.test(src);
  });
  const hasForbiddenGlyphPrim = VISUAL_V3_PRIMITIVE_OPS.some((o) =>
    /(?:centroid|mean|quadrant|stroke|glyph|letter|ocr|template|mirror|symmetry)/.test(o.op),
  );
  check(
    'V4C1 Domain isolation & ZERO new visual primitives/constants (vl3-floor-v1 stays 40 ops, 9 constants)',
    forbiddenImports.length === 0 &&
      VISUAL_V3_FLOOR_VERSION === 'vl3-floor-v1' &&
      VISUAL_V3_PRIMITIVE_OPS.length === 40 &&
      VISUAL_SCALAR_CONSTANTS.length === 9 &&
      !hasForbiddenGlyphPrim,
    `imports=${forbiddenImports.length} ops=${VISUAL_V3_PRIMITIVE_OPS.length} consts=${VISUAL_SCALAR_CONSTANTS.length}`,
  );

  const reg = createVisualV3PrimitiveRegistry();
  const base = replayVl0ToVl3(reg);
  const vl3Freeze = base.library.exportFreeze();

  const loadFromFreeze = (frz: ReturnType<ProcedureLibrary['exportFreeze']>): ProcedureLibrary => {
    const lib = new ProcedureLibrary(reg.domainId, reg.floorVersion);
    lib.importFreeze(frz, reg);
    return lib;
  };

  // ── V4C2: Capability wall BEFORE precursors ────────────────────────────────
  const wallStatus: Record<string, string> = {};
  for (const cls of CLASSES) {
    const wLib = loadFromFreeze(vl3Freeze);
    const wLrn = new ProcedureLearner(reg, wLib);
    const res = wLrn.learnProcedure({
      lessonId: `wall_${cls}`,
      procedureName: `wall_${cls}`,
      idPrefix: `WALL_${cls}`,
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'bool',
      trainingExamples: buildVl4GlyphTrainingExamples(VL4_GLYPH_TEACHING_SPECS, cls),
      evaluateOutput: evaluateBooleanOutput,
    });
    wallStatus[cls] = res.status;
  }
  check(
    'V4C2 Capability wall before precursors: I acquires VL2_IS_FILLED_4 while L, MIRROR_L, and O fail (NO_VALID_CANDIDATE)',
    wallStatus.I === 'ACQUIRED' &&
      wallStatus.L === 'NO_VALID_CANDIDATE' &&
      wallStatus.MIRROR_L === 'NO_VALID_CANDIDATE' &&
      wallStatus.O === 'NO_VALID_CANDIDATE',
    JSON.stringify(wallStatus),
  );

  // ── V4C3: Precursor acquisition (non-glyph pixel clusters, 0 new primitives)
  const vl4a = base.learner.learnProcedure({
    lessonId: 'VL4a_mean_x',
    procedureName: 'foreground_mean_x',
    idPrefix: 'VL4_MEAN_X',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'num',
    trainingExamples: buildVl4PrecursorExamples(VL4_PRECURSOR_TEACHING_SPECS, 'meanX'),
    evaluateOutput: evaluateNumericDescriptorOutput,
  });
  const vl4b = base.learner.learnProcedure({
    lessonId: 'VL4b_left_mass_dist',
    procedureName: 'left_mass_distance',
    idPrefix: 'VL4_LEFT_MASS_DIST',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'num',
    trainingExamples: buildVl4PrecursorExamples(VL4_PRECURSOR_TEACHING_SPECS, 'leftMassDist'),
    evaluateOutput: evaluateNumericDescriptorOutput,
  });
  const vl4c = base.learner.learnProcedure({
    lessonId: 'VL4c_right_mass_dist',
    procedureName: 'right_mass_distance',
    idPrefix: 'VL4_RIGHT_MASS_DIST',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'num',
    trainingExamples: buildVl4PrecursorExamples(VL4_PRECURSOR_TEACHING_SPECS, 'rightMassDist'),
    evaluateOutput: evaluateNumericDescriptorOutput,
  });
  check(
    'V4C3 Precursor acquisition (0 new primitives): VL4_MEAN_X -> VL4_LEFT_MASS_DIST & VL4_RIGHT_MASS_DIST',
    vl4a.status === 'ACQUIRED' &&
      Boolean(vl4a.procedure) &&
      vl4a.procedure!.dependencyIds.length === 1 &&
      vl4a.procedure!.dependencyIds[0] === base.ids.mask &&
      vl4b.status === 'ACQUIRED' &&
      Boolean(vl4b.procedure) &&
      vl4b.procedure!.dependencyIds.includes(vl4a.procedure!.id) &&
      vl4b.procedure!.dependencyIds.includes(base.ids.bounds) &&
      vl4c.status === 'ACQUIRED' &&
      Boolean(vl4c.procedure) &&
      vl4c.procedure!.dependencyIds.includes(vl4a.procedure!.id) &&
      vl4c.procedure!.dependencyIds.includes(base.ids.bounds),
    `VL4a=${vl4a.procedure?.id} VL4b=${vl4b.procedure?.id} VL4c=${vl4c.procedure?.id}`,
  );

  // ── V4C4: 4-glyph acquisition with common search & cross-rung live trace ───
  const postPrecursorFreeze = base.library.exportFreeze();
  const gI = base.learner.learnProcedure({
    lessonId: 'VL4d_I', procedureName: 'is_glyph_I', idPrefix: 'VL4_IS_I',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'bool',
    trainingExamples: buildVl4GlyphTrainingExamples(VL4_GLYPH_TEACHING_SPECS, 'I'),
    evaluateOutput: evaluateBooleanOutput,
  });
  const gL = base.learner.learnProcedure({
    lessonId: 'VL4d_L', procedureName: 'is_glyph_L', idPrefix: 'VL4_IS_L',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'bool',
    trainingExamples: buildVl4GlyphTrainingExamples(VL4_GLYPH_TEACHING_SPECS, 'L'),
    evaluateOutput: evaluateBooleanOutput,
  });
  const gML = base.learner.learnProcedure({
    lessonId: 'VL4d_MIRROR_L', procedureName: 'is_glyph_MIRROR_L', idPrefix: 'VL4_IS_MIRROR_L',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'bool',
    trainingExamples: buildVl4GlyphTrainingExamples(VL4_GLYPH_TEACHING_SPECS, 'MIRROR_L'),
    evaluateOutput: evaluateBooleanOutput,
  });
  const gO = base.learner.learnProcedure({
    lessonId: 'VL4d_O', procedureName: 'is_glyph_O', idPrefix: 'VL4_IS_O',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'bool',
    trainingExamples: buildVl4GlyphTrainingExamples(VL4_GLYPH_TEACHING_SPECS, 'O'),
    evaluateOutput: evaluateBooleanOutput,
  });

  const sampleO = renderVl4GlyphScene(VL4_GLYPH_DEV_PROBES.find((p) => p.glyph === 'O')!).image;
  const traceO = gO.procedure
    ? executeAcquiredProcedureById(
        gO.procedure.id,
        { observation: sampleO, query: null },
        base.library,
        reg,
        DEFAULT_EXECUTION_BUDGET,
      )
    : null;
  const tracedO = new Set((traceO?.callTrace ?? []).map((t) => t.procId));
  check(
    'V4C4 Common-search 4-glyph breakthrough (I, L, MIRROR_L, O) & cross-rung VL1+VL2+VL3+VL4 trace on O',
    gI.status === 'ACQUIRED' &&
      gL.status === 'ACQUIRED' &&
      gML.status === 'ACQUIRED' &&
      gO.status === 'ACQUIRED' &&
      Boolean(gL.procedure?.dependencyIds.includes(vl4b.procedure!.id)) &&
      Boolean(gL.procedure?.dependencyIds.includes(vl4c.procedure!.id)) &&
      Boolean(gML.procedure?.dependencyIds.includes(vl4b.procedure!.id)) &&
      Boolean(gML.procedure?.dependencyIds.includes(vl4c.procedure!.id)) &&
      Boolean(gO.procedure?.dependencyIds.includes(base.ids.partialGroups)) &&
      Boolean(traceO?.ok && traceO.value === true) &&
      tracedO.has(base.ids.mask) &&
      tracedO.has(base.ids.partialGroups) &&
      tracedO.has(vl4a.procedure!.id) &&
      tracedO.has(vl4b.procedure!.id) &&
      tracedO.has(vl4c.procedure!.id),
    `O_traced=${tracedO.size} procs across VL1-VL4`,
  );

  // ── V4C5: Distinguishing-example sensitivity ───────────────────────────────
  const shortcutSpecsO: Vl4GlyphSceneSpec[] = VL4_GLYPH_TEACHING_SPECS.map((s) => {
    if (s.id === 'vl4_tr_I_02') return { ...s, x0: 2, y0: 5, x1: 4, y1: 10 };
    if (s.id === 'vl4_tr_O_02') return { ...s, x0: 6, y0: 4, x1: 9, y1: 7 };
    return s;
  });
  const scLibO = loadFromFreeze(postPrecursorFreeze);
  const scOutO = new ProcedureLearner(reg, scLibO).learnProcedure({
    lessonId: 'sc_O', procedureName: 'sc_O', idPrefix: 'SC_O',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'bool',
    trainingExamples: buildVl4GlyphTrainingExamples(shortcutSpecsO, 'O'),
    evaluateOutput: evaluateBooleanOutput,
  });
  let scOCorrect = 0;
  if (scOutO.procedure) {
    for (const pr of VL4_GLYPH_DEV_PROBES) {
      const r = executeAcquiredProcedureById(
        scOutO.procedure.id,
        { observation: renderVl4GlyphScene(pr).image, query: null },
        scLibO,
        reg,
        DEFAULT_EXECUTION_BUDGET,
      );
      if (r.ok && r.value === (pr.glyph === 'O')) scOCorrect++;
    }
  }
  const scSpecsL = VL4_GLYPH_TEACHING_SPECS.filter(
    (s) => s.glyph === 'I' || s.glyph === 'L' || s.glyph === 'empty',
  );
  const scLibL = loadFromFreeze(postPrecursorFreeze);
  const scOutL = new ProcedureLearner(reg, scLibL).learnProcedure({
    lessonId: 'sc_L', procedureName: 'sc_L', idPrefix: 'SC_L',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'bool',
    trainingExamples: buildVl4GlyphTrainingExamples(scSpecsL, 'L'),
    evaluateOutput: evaluateBooleanOutput,
  });
  let scLMirrorFP = 0;
  if (scOutL.procedure) {
    for (const pr of VL4_GLYPH_DEV_PROBES.filter((p) => p.glyph === 'MIRROR_L')) {
      const r = executeAcquiredProcedureById(
        scOutL.procedure.id,
        { observation: renderVl4GlyphScene(pr).image, query: null },
        scLibL,
        reg,
        DEFAULT_EXECUTION_BUDGET,
      );
      if (r.ok && r.value === true) scLMirrorFP++;
    }
  }
  check(
    'V4C5 Distinguishing-example sensitivity: removing wide-I/narrow-O degrades O (15/17) and omitting O/MIRROR_L lets L cheat (4/4 MIRROR_L FP)',
    scOutO.status === 'ACQUIRED' &&
      scOCorrect < VL4_GLYPH_DEV_PROBES.length &&
      scOutL.status === 'ACQUIRED' &&
      scLMirrorFP === 4 &&
      scOutL.procedure!.prettyBody !== gL.procedure!.prettyBody,
    `scO=${scOCorrect}/17 (vs 17/17), scL_mirrorFP=${scLMirrorFP}/4, scL_body=${scOutL.procedure?.prettyBody}`,
  );

  // ── V4C6: Strict JSON reload (20 procedures) & 17/17 changed probes ────────
  const fullFreezeJson = JSON.stringify(base.library.exportFreeze());
  const reloadedLib = loadFromFreeze(JSON.parse(fullFreezeJson));
  const classIds: Record<Vl4GlyphClass, string> = {
    I: gI.procedure!.id,
    O: gO.procedure!.id,
    L: gL.procedure!.id,
    MIRROR_L: gML.procedure!.id,
  };
  const exact17 = scoreEnsemble(VL4_GLYPH_DEV_PROBES, reloadedLib, reg, classIds);
  check(
    'V4C6 Strict JSON reload (20 procedures saved for VL5) & 17/17 changed-position/size/contrast + empty probes',
    reloadedLib.getAllProcedures().length === 20 && exact17 === VL4_GLYPH_DEV_PROBES.length,
    `reloaded=${reloadedLib.getAllProcedures().length} probes=${exact17}/${VL4_GLYPH_DEV_PROBES.length}`,
  );

  // ── V4C7: Layered causal removal & restoration (learning OFF) ──────────────
  const scoreClass = (lib: ProcedureLibrary, cls: Vl4GlyphClass): number => {
    let ok = 0;
    for (const s of VL4_GLYPH_DEV_PROBES) {
      const r = executeAcquiredProcedureById(
        classIds[cls],
        { observation: renderVl4GlyphScene(s).image, query: null },
        lib,
        reg,
        DEFAULT_EXECUTION_BUDGET,
      );
      if (r.ok && r.value === (s.glyph === cls)) ok++;
    }
    return ok;
  };
  const ablate = (procId: string) => {
    const ab = loadFromFreeze(JSON.parse(fullFreezeJson));
    const b = scoreEnsemble(VL4_GLYPH_DEV_PROBES, ab, reg, classIds);
    ab.setLifecycleState(procId, 'disabled');
    const d = scoreEnsemble(VL4_GLYPH_DEV_PROBES, ab, reg, classIds);
    const perClass = {
      I: scoreClass(ab, 'I'),
      O: scoreClass(ab, 'O'),
      L: scoreClass(ab, 'L'),
      MIRROR_L: scoreClass(ab, 'MIRROR_L'),
    };
    ab.setLifecycleState(procId, 'active');
    const r = scoreEnsemble(VL4_GLYPH_DEV_PROBES, ab, reg, classIds);
    return { b, d, r, perClass };
  };
  const abLeftDist = ablate(vl4b.procedure!.id);
  const abMeanX = ablate(vl4a.procedure!.id);
  const abPartial = ablate(base.ids.partialGroups);
  const abMask = ablate(base.ids.mask);
  check(
    'V4C7 Layered causal removal & restoration (learning OFF) with exact per-class survival',
    abLeftDist.b === 17 && abLeftDist.d === 0 && abLeftDist.r === 17 &&
      abLeftDist.perClass.I === 17 && abLeftDist.perClass.L === 0 && abLeftDist.perClass.MIRROR_L === 0 && abLeftDist.perClass.O === 0 &&
      abMeanX.b === 17 && abMeanX.d === 0 && abMeanX.r === 17 &&
      abMeanX.perClass.I === 17 && abMeanX.perClass.L === 0 && abMeanX.perClass.MIRROR_L === 0 && abMeanX.perClass.O === 0 &&
      abPartial.b === 17 && abPartial.d === 0 && abPartial.r === 17 &&
      abPartial.perClass.I === 17 && abPartial.perClass.L === 17 && abPartial.perClass.MIRROR_L === 17 && abPartial.perClass.O === 0 &&
      abMask.b === 17 && abMask.d === 0 && abMask.r === 17 &&
      abMask.perClass.I === 0 && abMask.perClass.O === 0 && abMask.perClass.L === 0 && abMask.perClass.MIRROR_L === 0,
    `VL4b(I=${abLeftDist.perClass.I},O/L/ML=0), VL3c(I/L/ML=17,O=${abPartial.perClass.O}), VL1a(all=0), all restore 17/17`,
  );

  // ── V4C8: F1 exact execution accounting, maxCandidates=1, synthetic TIMEOUT ─
  const accountingOk = [vl4a, vl4b, vl4c, gI, gL, gML, gO].every(
    (o) =>
      o.candidateExecutionsUsed + o.preprocessingExecutionsUsed === o.executionsUsed &&
      o.executionsUsed > 0,
  );
  const capLib = loadFromFreeze(postPrecursorFreeze);
  const capOut = new ProcedureLearner(reg, capLib).learnProcedure({
    lessonId: 'cap1', procedureName: 'cap1', idPrefix: 'CAP',
    params: [{ name: 'img', type: 'image' }], targetReturnType: 'bool',
    trainingExamples: buildVl4GlyphTrainingExamples(VL4_GLYPH_TEACHING_SPECS, 'L'),
    evaluateOutput: evaluateBooleanOutput,
    limits: { maxCandidates: 1 },
  });
  const origNow = Date.now;
  let ticks = 0;
  Date.now = () => {
    ticks++;
    return ticks <= 1 ? 2_000_000 : 2_000_000 + 50_000;
  };
  let tmoOut;
  try {
    tmoOut = new ProcedureLearner(reg, capLib).learnProcedure({
      lessonId: 'tmo', procedureName: 'tmo', idPrefix: 'TMO',
      params: [{ name: 'img', type: 'image' }], targetReturnType: 'bool',
      trainingExamples: buildVl4GlyphTrainingExamples(VL4_GLYPH_TEACHING_SPECS, 'L'),
      evaluateOutput: evaluateBooleanOutput,
      limits: { maxWallMs: 5 },
    });
  } finally {
    Date.now = origNow;
  }
  check(
    'V4C8 F1 exact execution accounting invariant, maxCandidates=1 SEARCH_EXHAUSTED, and synthetic-clock TIMEOUT',
    accountingOk && capOut.status === 'SEARCH_EXHAUSTED' && tmoOut.status === 'TIMEOUT',
    `accounting=${accountingOk} cap=${capOut.status} timeout=${tmoOut.status}`,
  );

  // ── V4C9: 6 honest confusion & unsupported probes + F3 occupied-dir refusal
  const firedByFailId: Record<string, Vl4GlyphClass[]> = {};
  for (const fp of VL4_GLYPH_HONEST_FAILURE_PROBES) {
    const img = renderVl4GlyphScene(fp).image;
    firedByFailId[fp.id] = CLASSES.filter(
      (c) =>
        executeAcquiredProcedureById(
          classIds[c],
          { observation: img, query: null },
          reloadedLib,
          reg,
          DEFAULT_EXECUTION_BUDGET,
        ).value === true,
    );
  }
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-vl4-f3-'));
  const occupiedDir = path.join(tmpRoot, 'occupied');
  fs.mkdirSync(occupiedDir, { recursive: true });
  const sentinelPath = path.join(occupiedDir, 'keep.txt');
  fs.writeFileSync(sentinelPath, 'sentinel-intact', 'utf8');
  let refusedOccupied = false;
  try {
    runVisualCurriculumVl4Demo(occupiedDir);
  } catch (err) {
    if (err instanceof OccupiedOutputDirError) refusedOccupied = true;
  }
  const sentinelIntact =
    fs.readFileSync(sentinelPath, 'utf8') === 'sentinel-intact' &&
    fs.readdirSync(occupiedDir).length === 1;
  const freshDir = path.join(tmpRoot, 'fresh');
  const demoOut = runVisualCurriculumVl4Demo(freshDir);
  const d1 = makeUniqueVl4DefaultOutDir();
  const d2 = makeUniqueVl4DefaultOutDir();
  fs.rmSync(tmpRoot, { recursive: true, force: true });

  check(
    'V4C9 6 honest confusion & unsupported probes (GAMMA->L, U->O, PLUS->O, C->L, contrast, 2-glyph) & F3 refusal',
    firedByFailId.vl4_fail_01_confusable_gamma?.includes('L') &&
      firedByFailId.vl4_fail_02_confusable_U?.includes('O') &&
      firedByFailId.vl4_fail_03_confusable_plus?.includes('O') &&
      firedByFailId.vl4_fail_04_confusable_C?.includes('L') &&
      !firedByFailId.vl4_fail_05_light_on_dark_L?.includes('L') &&
      firedByFailId.vl4_fail_06_two_glyphs_unsegmented?.length > 0 &&
      refusedOccupied &&
      sentinelIntact &&
      d1 !== d2 &&
      Boolean(demoOut.reportHtmlPath),
    `gamma=${firedByFailId.vl4_fail_01_confusable_gamma} U=${firedByFailId.vl4_fail_02_confusable_U} plus=${firedByFailId.vl4_fail_03_confusable_plus} C=${firedByFailId.vl4_fail_04_confusable_C} refusedOccupied=${refusedOccupied}`,
  );

  console.log(`\nVL4 TEST SUMMARY: ${passed}/${passed + failed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run();
