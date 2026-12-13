/**
 * Focused Verification Suite for VL3 Image-Plane Visual Relations &
 * Pixel-to-Symbolic Spatial Composition (`tests/visual_curriculum_vl3_test.ts`).
 *
 * Checks:
 *   V3C1 — Domain isolation (`src/learning/**` has zero vision/domain/core imports)
 *          & exact prior floor preservation (`vl0` 23, `vl2` 30, `vl2-group` 39, `vl3` 40 ops).
 *   V3C2 — `list_head_group` runtime safety, strict AST typechecking, and floor-mismatch rejection.
 *   V3C3 — Prerequisite control: VL3d fails (`NO_VALID_CANDIDATE`) before VL3a is acquired.
 *   V3C4 — Cumulative VL3a/VL3b/VL3c/VL3d acquisition, alternatives, feedback clues,
 *          and live 11-procedure callTrace on VL3d.
 *   V3C5 — Strict JSON freeze round-trip reload & 8/8 changed-image VL3d development probes.
 *   V3C6 — Component B (`VL3e`): raw pixels -> acquired procedures -> unchanged `UniversalECN`
 *          (`SpatialGeoPack`, Z3 `QF_LRA`) 0/4 -> 4/4 (including 6-mark 5-hop composition),
 *          fair non-mutating `foundationBoundedClimb` comparator, 2/2 negative refutations,
 *          and monocular 2D != 3D ambiguity (`covers_xy` does NOT entail `inside_3d` or `occludes`).
 *   V3C7 — Dual-layer causal removal & restoration (learning OFF): perceptual layer ablations
 *          on VL3d (8/8 -> 0/8 -> 8/8) & VL3e (4/4 -> 0/4 -> 4/4), AND symbolic rule ablation
 *          on VL3e (4/4 -> 0/4 -> 4/4 with 0 perceptual failures).
 *   V3C8 — F1 exact execution accounting invariant (`reported === observed`), `maxCandidates=1`
 *          `SEARCH_EXHAUSTED`, and synthetic-clock `TIMEOUT`.
 *   V3C9 — Three distinct honest limitation/failure probes + F3 occupied-dir refusal.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  DEFAULT_EXECUTION_BUDGET,
  ProcedureLibrary,
  executeAcquiredProcedureById,
  executeProcedure,
  validateProcExpr,
} from '../src/learning/procedureInterpreter';
import { ProcedureLearner } from '../src/learning/procedureLearner';
import { PrimitiveRegistry } from '../src/learning/procedureTypes';
import {
  VISUAL_PRIMITIVE_OPS,
  VISUAL_V2_GROUP_FLOOR_VERSION,
  VISUAL_V2_GROUP_PRIMITIVE_OPS,
  VISUAL_V2_PRIMITIVE_OPS,
  VISUAL_V3_EXTRA_OPS,
  VISUAL_V3_FLOOR_VERSION,
  VISUAL_V3_PRIMITIVE_OPS,
  createVisualV2GroupPrimitiveRegistry,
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
  runVl3eSymbolicMilestone,
} from '../src/vision/learning/vl3SymbolicBridge';
import { OccupiedOutputDirError } from '../scripts/visual_curriculum_demo';
import {
  makeUniqueVl3DefaultOutDir,
  runVisualCurriculumVl3Demo,
} from '../scripts/visual_curriculum_vl3_demo';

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

function replayVl1ToVl2d(registry: PrimitiveRegistry): {
  library: ProcedureLibrary;
  learner: ProcedureLearner;
  ids: {
    mask: string;
    bounds: string;
    occ: string;
    isFilled: string;
    adj: string;
    touches: string;
    merge: string;
    group: string;
    filledGroups: string;
  };
} {
  const library = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  const learner = new ProcedureLearner(registry, library);

  const r1 = learner.learnProcedure({
    lessonId: 'VL1a',
    procedureName: 'select_dark_mark_pixels',
    idPrefix: 'VL1_MASK',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<coord>',
    trainingExamples: buildMaskTrainingExamples(VL1_DARK_TEACHING_SPECS),
    evaluateOutput: evaluateCoordMaskOutput,
  });
  const r2 = learner.learnProcedure({
    lessonId: 'VL1b',
    procedureName: 'dark_mark_bounds',
    idPrefix: 'VL1_BOUNDS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'option<bounds>',
    trainingExamples: buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS),
    evaluateOutput: evaluateBoundsOutput,
  });
  const r3 = learner.learnProcedure({
    lessonId: 'VL2a',
    procedureName: 'mark_bounding_box_occupancy',
    idPrefix: 'VL2_OCCUPANCY',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'num',
    trainingExamples: buildOccupancyTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
    evaluateOutput: evaluateNumericDescriptorOutput,
  });
  const r4 = learner.learnProcedure({
    lessonId: 'VL2b',
    procedureName: 'is_filled_bounding_rect',
    idPrefix: 'VL2_IS_FILLED',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'bool',
    trainingExamples: buildFilledRectTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
    evaluateOutput: evaluateBooleanOutput,
  });
  const r5 = learner.learnProcedure({
    lessonId: 'VL2c-1',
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
  const r6 = learner.learnProcedure({
    lessonId: 'VL2c-2',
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
  const r7 = learner.learnProcedure({
    lessonId: 'VL2c-3',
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
  const r8 = learner.learnProcedure({
    lessonId: 'VL2c-4',
    procedureName: 'group_foreground_4connected',
    idPrefix: 'VL2_GROUP',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: buildGroupTrainingExamples(VL2C_GROUP_TEACHING_SPECS),
    evaluateOutput: evaluateCoordPartitionOutput,
  });
  const r9 = learner.learnProcedure({
    lessonId: 'VL2d',
    procedureName: 'select_filled_rect_groups',
    idPrefix: 'VL2_FILLED_GROUPS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: buildFilledGroupsTrainingExamples(VL2D_FILLED_GROUPS_TEACHING_SPECS),
    evaluateOutput: evaluateCoordPartitionOutput,
  });

  if (
    !r1.procedure || !r2.procedure || !r3.procedure || !r4.procedure ||
    !r5.procedure || !r6.procedure || !r7.procedure || !r8.procedure || !r9.procedure
  ) {
    throw new Error('VL1a–VL2d replay unexpectedly failed on vl3-floor-v1');
  }

  return {
    library,
    learner,
    ids: {
      mask: r1.procedure.id,
      bounds: r2.procedure.id,
      occ: r3.procedure.id,
      isFilled: r4.procedure.id,
      adj: r5.procedure.id,
      touches: r6.procedure.id,
      merge: r7.procedure.id,
      group: r8.procedure.id,
      filledGroups: r9.procedure.id,
    },
  };
}

async function run(): Promise<void> {
  console.log('=== VL3 IMAGE-PLANE VISUAL RELATIONS & SYMBOLIC COMPOSITION TESTS ===');

  // ── V3C1: Domain isolation & floor preservation ────────────────────────────
  const learningDir = path.resolve(__dirname, '../src/learning');
  const learningFiles = fs.readdirSync(learningDir).filter((f) => f.endsWith('.ts'));
  const forbiddenImportHits: string[] = [];
  for (const f of learningFiles) {
    const src = fs.readFileSync(path.join(learningDir, f), 'utf8');
    if (/(?:from\s+['"]|require\s*\(\s*['"])[^'"]*(?:vision|domains|core)/.test(src)) {
      forbiddenImportHits.push(f);
    }
  }
  const hasForbiddenRelationPrim = VISUAL_V3_PRIMITIVE_OPS.some((o) =>
    /(?:left_of|above|below|right_of|contains|overlaps|disjoint|covers)/.test(o.op),
  );
  check(
    'V3C1 Domain isolation & exact floor counts (vl0=23, vl2=30, vl2g=39, vl3=40, 0 spatial-relation primitives)',
    forbiddenImportHits.length === 0 &&
      VISUAL_PRIMITIVE_OPS.length === 23 &&
      VISUAL_V2_PRIMITIVE_OPS.length === 30 &&
      VISUAL_V2_GROUP_PRIMITIVE_OPS.length === 39 &&
      VISUAL_V3_EXTRA_OPS.length === 1 &&
      VISUAL_V3_EXTRA_OPS[0].op === 'list_head_group' &&
      VISUAL_V3_PRIMITIVE_OPS.length === 40 &&
      !hasForbiddenRelationPrim,
    `learningViolations=${forbiddenImportHits.length} ops=${VISUAL_V3_PRIMITIVE_OPS.length}`,
  );

  // ── V3C2: list_head_group safety, AST typecheck, floor-mismatch rejection ──
  const regV3 = createVisualV3PrimitiveRegistry();
  const regV2g = createVisualV2GroupPrimitiveRegistry();
  const emptyLib = new ProcedureLibrary(regV3.domainId, regV3.floorVersion);
  const headOnEmpty = executeProcedure(
    {
      kind: 'prim',
      op: 'list_head_group',
      args: [{ kind: 'prim', op: 'empty_groups', args: [], type: 'list<list<coord>>' }],
      type: 'list<coord>',
    },
    [{ name: 'img', type: 'image' }],
    { observation: { width: 2, height: 2, pixels: new Uint8Array(4).fill(240) }, query: null },
    emptyLib,
    regV3,
    DEFAULT_EXECUTION_BUDGET,
  );
  const badTypeCheck = validateProcExpr(
    {
      kind: 'prim',
      op: 'list_head_group',
      args: [{ kind: 'prim', op: 'empty_coords', args: [], type: 'list<coord>' }],
      type: 'list<coord>',
    },
    [{ name: 'img', type: 'image' }],
    emptyLib,
    regV3,
  );
  let floorMismatchRejected = false;
  try {
    const v2gLib = new ProcedureLibrary(regV2g.domainId, VISUAL_V2_GROUP_FLOOR_VERSION);
    v2gLib.importFreeze(emptyLib.exportFreeze(), regV2g);
  } catch {
    floorMismatchRejected = true;
  }
  check(
    'V3C2 list_head_group runtime safety, strict AST TYPE_ERROR, and floor-version mismatch refusal',
    !headOnEmpty.ok &&
      headOnEmpty.errorCode === 'RUNTIME_ERROR' &&
      !badTypeCheck.ok &&
      badTypeCheck.errorCode === 'TYPE_ERROR' &&
      floorMismatchRejected,
    `emptyErr=${headOnEmpty.errorCode} typeErr=${badTypeCheck.ok ? 'ok' : badTypeCheck.errorCode} floorMismatch=${floorMismatchRejected}`,
  );

  // ── V3C3: Initial prerequisite control (VL3d before VL3 fails honestly) ────
  const base = replayVl1ToVl2d(regV3);
  const prereqLib = new ProcedureLibrary(regV3.domainId, VISUAL_V3_FLOOR_VERSION);
  prereqLib.importFreeze(base.library.exportFreeze(), regV3);
  const prereqLearner = new ProcedureLearner(regV3, prereqLib);
  const vl3dBeforeVl3 = prereqLearner.learnProcedure({
    lessonId: 'VL3d_before_vl3',
    procedureName: 'is_filled_left_of_partial_before_vl3',
    idPrefix: 'VL3_CTRL',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'bool',
    trainingExamples: buildVl3dTrainingExamples(VL3D_FILLED_LEFT_OF_PARTIAL_TEACHING_SPECS),
    evaluateOutput: evaluateBooleanOutput,
  });
  check(
    'V3C3 Initial prerequisite control: VL3d fails honestly (NO_VALID_CANDIDATE) before VL3',
    vl3dBeforeVl3.status === 'NO_VALID_CANDIDATE' && !vl3dBeforeVl3.procedure,
    `status=${vl3dBeforeVl3.status} cands=${vl3dBeforeVl3.candidatesEvaluated}`,
  );

  // ── V3C4: Cumulative VL3a/VL3b/VL3c/VL3d acquisition & 11-proc callTrace ───
  const vl3a = base.learner.learnProcedure({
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
  const vl3b = base.learner.learnProcedure({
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
  const vl3c = base.learner.learnProcedure({
    lessonId: 'VL3c_partial_groups',
    procedureName: 'select_partial_groups',
    idPrefix: 'VL3_PARTIAL_GROUPS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<list<coord>>',
    trainingExamples: buildPartialGroupsTrainingExamples(VL2D_FILLED_GROUPS_TEACHING_SPECS),
    evaluateOutput: evaluateCoordPartitionOutput,
  });
  const vl3d = base.learner.learnProcedure({
    lessonId: 'VL3d_filled_left_of_partial',
    procedureName: 'is_filled_left_of_partial',
    idPrefix: 'VL3_FILLED_LEFT_OF_PARTIAL',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'bool',
    trainingExamples: buildVl3dTrainingExamples(VL3D_FILLED_LEFT_OF_PARTIAL_TEACHING_SPECS),
    evaluateOutput: evaluateBooleanOutput,
  });

  const sampleProbe = renderMultiMarkScene(VL3D_DEV_PROBES[0].spec);
  const sampleTraceExec = vl3d.procedure
    ? executeAcquiredProcedureById(
        vl3d.procedure.id,
        { observation: sampleProbe.image, query: null },
        base.library,
        regV3,
        DEFAULT_EXECUTION_BUDGET,
      )
    : null;
  const tracedIds = new Set((sampleTraceExec?.callTrace ?? []).map((t) => t.procId));
  check(
    'V3C4 Cumulative VL3a/VL3b/VL3c/VL3d acquisition, alternatives, feedback clues & live 11-proc callTrace',
    vl3a.status === 'ACQUIRED' &&
      Boolean(vl3a.procedure) &&
      vl3a.alternatives.length >= 2 &&
      vl3a.failureCluesUsed.includes('empty_input_unhandled->conditional_guard') &&
      vl3b.status === 'ACQUIRED' &&
      Boolean(vl3b.procedure) &&
      vl3b.alternatives.length >= 2 &&
      vl3c.status === 'ACQUIRED' &&
      Boolean(vl3c.procedure) &&
      vl3c.procedure!.dependencyIds.includes(base.ids.group) &&
      vl3d.status === 'ACQUIRED' &&
      Boolean(vl3d.procedure) &&
      vl3d.procedure!.dependencyIds.includes(vl3a.procedure!.id) &&
      vl3d.procedure!.dependencyIds.includes(vl3c.procedure!.id) &&
      vl3d.procedure!.dependencyIds.includes(base.ids.filledGroups) &&
      vl3d.procedure!.dependencyIds.includes(base.ids.bounds) &&
      Boolean(sampleTraceExec?.ok) &&
      sampleTraceExec?.value === true &&
      tracedIds.size === 11,
    `VL3a alts=${vl3a.alternatives.length}, VL3b alts=${vl3b.alternatives.length}, VL3d deps=${vl3d.procedure?.dependencyIds.length}, traced=${tracedIds.size}/11`,
  );

  // ── V3C5: Strict JSON reload & 8/8 changed-image VL3d probes ───────────────
  const freezeJson = JSON.stringify(base.library.exportFreeze());
  const reloadedLib = new ProcedureLibrary(regV3.domainId, VISUAL_V3_FLOOR_VERSION);
  reloadedLib.importFreeze(JSON.parse(freezeJson), regV3);
  let probesExact = 0;
  for (const item of VL3D_DEV_PROBES) {
    const rendered = renderMultiMarkScene(item.spec);
    const r = executeAcquiredProcedureById(
      vl3d.procedure!.id,
      { observation: rendered.image, query: null },
      reloadedLib,
      regV3,
      DEFAULT_EXECUTION_BUDGET,
    );
    if (r.ok && r.value === item.expectedFilledLeftOfPartial) probesExact++;
  }
  check(
    'V3C5 Strict JSON freeze reload (13 procedures) & 8/8 changed-image VL3d development probes',
    reloadedLib.getAllProcedures().length === 13 && probesExact === VL3D_DEV_PROBES.length,
    `reloaded=${reloadedLib.getAllProcedures().length} probes=${probesExact}/${VL3D_DEV_PROBES.length}`,
  );

  // ── V3C6: Component B (VL3e) pixels -> acquired procs -> UniversalECN Z3 ───
  const procIds: Vl3AcquiredProcIds = {
    maskProcId: base.ids.mask,
    boundsProcId: base.ids.bounds,
    isFilledProcId: base.ids.isFilled,
    groupProcId: base.ids.group,
    leftOfProcId: vl3a.procedure!.id,
    aboveProcId: vl3b.procedure!.id,
  };
  const vl3e = await runVl3eSymbolicMilestone(
    VL3E_SYMBOLIC_CHAIN_SCENES,
    reloadedLib,
    regV3,
    procIds,
  );
  const pos4 = vl3e.positiveScenes.find((s) => s.id === 'vl3e_pos_04_six_mark_5hop_composition');
  const negRev = vl3e.negativeScenes.find((s) => s.id === 'vl3e_neg_01_reversed_4hop_query');
  const negOvl = vl3e.negativeScenes.find((s) => s.id === 'vl3e_neg_02_overlapping_x_not_left');
  check(
    'V3C6 VL3e reconstruction from reduced local facts: 0/4 -> 4/4 (1 practice replay, deeper 4/4), 2/2 not entailed (1 contradicted, 1 open), monocular 3D open',
    vl3e.summary.directPixelEndpointAnsweredPositiveCount === 4 &&
      vl3e.summary.practiceReplayCount === 1 &&
      vl3e.summary.startingFoundationColdSolved === 0 &&
      vl3e.summary.practicedEcnColdSolved === 4 &&
      vl3e.summary.foundationBoundedClimbSolved === 4 &&
      vl3e.summary.negativeNotEntailed === 2 &&
      vl3e.summary.negativeContradicted === 1 &&
      vl3e.summary.negativeOpen === 1 &&
      vl3e.summary.negativeUnknown === 0 &&
      negRev?.semanticStatus === 'contradicted' &&
      negRev.directPixelEndpointLeftOf === false &&
      negOvl?.semanticStatus === 'open' &&
      negOvl.directPixelEndpointLeftOf === false &&
      vl3e.monocularAmbiguity.inside3dSemanticStatus === 'open' &&
      vl3e.monocularAmbiguity.occludesSemanticStatus === 'open' &&
      vl3e.summary.monocularAmbiguityPreserved &&
      vl3e.symbolicAcquisition.enteredClimber &&
      Boolean(vl3e.symbolicAcquisition.admittedRuleId) &&
      pos4?.practicedEcnCold.status === 'SOLVED-composed' &&
      vl3e.positiveScenes.every((s) => s.executedProcIds.length === 10),
    `cold=${vl3e.summary.startingFoundationColdSolved}/4 practiced=${vl3e.summary.practicedEcnColdSolved}/4 climb=${vl3e.summary.foundationBoundedClimbSolved}/4 notEnt=${vl3e.summary.negativeNotEntailed}/2(contra=${vl3e.summary.negativeContradicted},open=${vl3e.summary.negativeOpen}) 3dOpen=${vl3e.summary.monocularAmbiguityPreserved}`,
  );

  // ── V3C7: Dual-layer causal removal & restoration (learning OFF) ───────────
  const evalVl3d = (lib: ProcedureLibrary): number => {
    let ok = 0;
    for (const item of VL3D_DEV_PROBES) {
      const rendered = renderMultiMarkScene(item.spec);
      const r = executeAcquiredProcedureById(
        vl3d.procedure!.id,
        { observation: rendered.image, query: null },
        lib,
        regV3,
        DEFAULT_EXECUTION_BUDGET,
      );
      if (r.ok && r.value === item.expectedFilledLeftOfPartial) ok++;
    }
    return ok;
  };
  let allPerceptualVl3dOk = true;
  for (const tid of [
    procIds.leftOfProcId,
    vl3c.procedure!.id,
    base.ids.filledGroups,
    procIds.groupProcId,
    procIds.boundsProcId,
    procIds.maskProcId,
  ]) {
    const ab = new ProcedureLibrary(regV3.domainId, VISUAL_V3_FLOOR_VERSION);
    ab.importFreeze(JSON.parse(freezeJson), regV3);
    const b0 = evalVl3d(ab);
    ab.setLifecycleState(tid, 'disabled');
    const b1 = evalVl3d(ab);
    ab.setLifecycleState(tid, 'active');
    const b2 = evalVl3d(ab);
    if (b0 !== 8 || b1 !== 0 || b2 !== 8) allPerceptualVl3dOk = false;
  }

  // Perceptual ablation on VL3e (`VL3_LEFT_OF` + `VL2_GROUP`)
  let allPerceptualVl3eOk = true;
  for (const tid of [procIds.leftOfProcId, procIds.groupProcId]) {
    const ab = new ProcedureLibrary(regV3.domainId, VISUAL_V3_FLOOR_VERSION);
    ab.importFreeze(JSON.parse(freezeJson), regV3);
    const b0 = await evaluateVl3ePositiveScenesCold(
      VL3E_SYMBOLIC_CHAIN_SCENES,
      ab,
      regV3,
      procIds,
      vl3e.learnedSymbolicFreeze,
    );
    ab.setLifecycleState(tid, 'disabled');
    const b1 = await evaluateVl3ePositiveScenesCold(
      VL3E_SYMBOLIC_CHAIN_SCENES,
      ab,
      regV3,
      procIds,
      vl3e.learnedSymbolicFreeze,
    );
    ab.setLifecycleState(tid, 'active');
    const b2 = await evaluateVl3ePositiveScenesCold(
      VL3E_SYMBOLIC_CHAIN_SCENES,
      ab,
      regV3,
      procIds,
      vl3e.learnedSymbolicFreeze,
    );
    if (b0.solved !== 4 || b1.solved !== 0 || b1.perceptualFailures !== 4 || b2.solved !== 4) {
      allPerceptualVl3eOk = false;
    }
  }

  // Symbolic rule ablation on VL3e (perceptual layer stays 100% intact!)
  const symBefore = await evaluateVl3ePositiveScenesCold(
    VL3E_SYMBOLIC_CHAIN_SCENES,
    reloadedLib,
    regV3,
    procIds,
    vl3e.learnedSymbolicFreeze,
  );
  const symDisabled = await evaluateVl3ePositiveScenesCold(
    VL3E_SYMBOLIC_CHAIN_SCENES,
    reloadedLib,
    regV3,
    procIds,
    vl3e.learnedSymbolicFreeze,
    { deactivateSymbolicRuleId: vl3e.symbolicAcquisition.admittedRuleId! },
  );
  const symRestored = await evaluateVl3ePositiveScenesCold(
    VL3E_SYMBOLIC_CHAIN_SCENES,
    reloadedLib,
    regV3,
    procIds,
    vl3e.learnedSymbolicFreeze,
  );
  check(
    'V3C7 Dual-layer causal removal & restoration (learning OFF): perceptual (8/8->0/8->8/8 & 4/4->0/4->4/4) and symbolic (4/4->0/4->4/4 with 0 perceptual failures)',
    allPerceptualVl3dOk &&
      allPerceptualVl3eOk &&
      symBefore.solved === 4 &&
      symDisabled.solved === 0 &&
      symDisabled.perceptualFailures === 0 &&
      symRestored.solved === 4,
    `percVl3d=${allPerceptualVl3dOk} percVl3e=${allPerceptualVl3eOk} sym=${symBefore.solved}->${symDisabled.solved}(percFail=${symDisabled.perceptualFailures})->${symRestored.solved}`,
  );

  // ── V3C8: F1 exact execution accounting, maxCandidates=1, synthetic TIMEOUT ─
  const accountingOk = [vl3a, vl3b, vl3c, vl3d].every(
    (o) =>
      o.candidateExecutionsUsed + o.preprocessingExecutionsUsed === o.executionsUsed &&
      o.executionsUsed > 0,
  );
  // Candidate cap = 1 on VL3a -> SEARCH_EXHAUSTED
  const capLib = new ProcedureLibrary(regV3.domainId, VISUAL_V3_FLOOR_VERSION);
  const capLearner = new ProcedureLearner(regV3, capLib);
  const capOut = capLearner.learnProcedure({
    lessonId: 'VL3a_cap1',
    procedureName: 'bounds_left_of_cap1',
    idPrefix: 'CAP',
    params: [
      { name: 'a', type: 'option<bounds>' },
      { name: 'b', type: 'option<bounds>' },
    ],
    targetReturnType: 'bool',
    trainingExamples: buildBoundsRelationTrainingExamples(VL3A_LEFT_OF_TEACHING_SPECS),
    evaluateOutput: evaluateBooleanOutput,
    limits: { maxCandidates: 1 },
  });
  // Synthetic-clock TIMEOUT on VL3a
  const origDateNow = Date.now;
  let clockTicks = 0;
  Date.now = () => {
    clockTicks++;
    return clockTicks <= 1 ? 1_000_000 : 1_000_000 + 50_000;
  };
  let timeoutOut;
  try {
    timeoutOut = capLearner.learnProcedure({
      lessonId: 'VL3a_timeout',
      procedureName: 'bounds_left_of_timeout',
      idPrefix: 'TMO',
      params: [
        { name: 'a', type: 'option<bounds>' },
        { name: 'b', type: 'option<bounds>' },
      ],
      targetReturnType: 'bool',
      trainingExamples: buildBoundsRelationTrainingExamples(VL3A_LEFT_OF_TEACHING_SPECS),
      evaluateOutput: evaluateBooleanOutput,
      limits: { maxWallMs: 5 },
    });
  } finally {
    Date.now = origDateNow;
  }
  check(
    'V3C8 F1 exact execution accounting invariant, maxCandidates=1 SEARCH_EXHAUSTED, and synthetic-clock TIMEOUT',
    accountingOk && capOut.status === 'SEARCH_EXHAUSTED' && timeoutOut.status === 'TIMEOUT',
    `accounting=${accountingOk} cap=${capOut.status} timeout=${timeoutOut.status}`,
  );

  // ── V3C9: 3 distinct honest failure probes + F3 occupied-dir refusal ───────
  const f1Res = executeAcquiredProcedureById(
    vl3d.procedure!.id,
    { observation: renderMultiMarkScene(VL3D_HONEST_FAILURE_PROBES[0]).image, query: null },
    reloadedLib,
    regV3,
    DEFAULT_EXECUTION_BUDGET,
  );
  const f2Res = executeAcquiredProcedureById(
    vl3d.procedure!.id,
    { observation: renderMultiMarkScene(VL3D_HONEST_FAILURE_PROBES[1]).image, query: null },
    reloadedLib,
    regV3,
    DEFAULT_EXECUTION_BUDGET,
  );
  const f3Res = executeAcquiredProcedureById(
    vl3d.procedure!.id,
    { observation: renderMultiMarkScene(VL3D_HONEST_FAILURE_PROBES[2]).image, query: null },
    reloadedLib,
    regV3,
    DEFAULT_EXECUTION_BUDGET,
  );

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-vl3-f3-'));
  const occupiedDir = path.join(tmpRoot, 'occupied');
  fs.mkdirSync(occupiedDir, { recursive: true });
  const sentinelPath = path.join(occupiedDir, 'keep.txt');
  fs.writeFileSync(sentinelPath, 'sentinel-intact', 'utf8');
  let refusedOccupied = false;
  try {
    await runVisualCurriculumVl3Demo(occupiedDir);
  } catch (err) {
    if (err instanceof OccupiedOutputDirError) refusedOccupied = true;
  }
  const sentinelIntact =
    fs.readFileSync(sentinelPath, 'utf8') === 'sentinel-intact' &&
    fs.readdirSync(occupiedDir).length === 1;
  const freshDir = path.join(tmpRoot, 'fresh');
  const demoOut = await runVisualCurriculumVl3Demo(freshDir);
  const uniqueDefault1 = makeUniqueVl3DefaultOutDir();
  const uniqueDefault2 = makeUniqueVl3DefaultOutDir();
  fs.rmSync(tmpRoot, { recursive: true, force: true });

  check(
    'V3C9 3 distinct honest failure probes (order ambiguity, contrast reversal, step budget) & F3 occupied-dir refusal',
    f1Res.ok &&
      f1Res.value === false &&
      f2Res.ok &&
      f2Res.value === false &&
      !f3Res.ok &&
      f3Res.errorCode === 'STEP_BUDGET_EXCEEDED' &&
      refusedOccupied &&
      sentinelIntact &&
      uniqueDefault1 !== uniqueDefault2 &&
      Boolean(demoOut.reportHtmlPath),
    `f1=${f1Res.value} f2=${f2Res.value} f3=${f3Res.errorCode} refusedOccupied=${refusedOccupied}`,
  );

  console.log(`\nVL3 TEST SUMMARY: ${passed}/${passed + failed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
