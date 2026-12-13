/**
 * Focused Verification Suite for VL5a–VL5c Short Strings
 * (`tests/visual_curriculum_vl5_test.ts`).
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  DEFAULT_EXECUTION_BUDGET,
  ProcedureLibrary,
  executeAcquiredProcedureById,
  executeProcedure,
} from '../src/learning/procedureInterpreter';
import { ProcedureLearner } from '../src/learning/procedureLearner';
import {
  VISUAL_V3_PRIMITIVE_OPS,
  VISUAL_V5_EXTRA_OPS,
  VISUAL_V5_FLOOR_VERSION,
  VISUAL_V5_PRIMITIVE_OPS,
  VISUAL_V5_TOKEN_CONSTANTS,
  createVisualV3PrimitiveRegistry,
  createVisualV5PrimitiveRegistry,
  evaluateBooleanOutput,
  evaluateImageListSetOutput,
  evaluateOrderedImageListOutput,
  evaluateTokenOutput,
  evaluateTokenSequenceOutput,
} from '../src/vision/learning/visualPrimitives';
import {
  VL4_GLYPH_HONEST_FAILURE_PROBES,
  renderVl4GlyphScene,
} from '../src/vision/learning/visualCurriculum';
import {
  VL5A_CLASSIFY_TEACHING_SPECS,
  VL5A_ISOLATE_TEACHING_SPECS,
  VL5B_ORDER_PAIR_SCENES,
  VL5C_CHANGED_TAUGHT_PAIR_PROBES,
  VL5C_RESERVED_UNTAUGHT_PAIR_PROBES,
  VL5C_TAUGHT_PAIR_SPECS,
  VL5C_THREE_SYMBOL_PROBES,
  VL5_HONEST_FAILURE_PROBES,
  Vl5GlyphToken,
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
import { OccupiedOutputDirError } from '../scripts/visual_curriculum_demo';
import {
  replayVl1ToVl4OnRegistry,
  runVisualCurriculumVl5Demo,
} from '../scripts/visual_curriculum_vl5_demo';

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail?: string): void {
  if (cond) {
    passed++;
    console.log(`  PASS  ${name}${detail ? ` (${detail})` : ''}`);
  } else {
    failed++;
    console.error(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function main(): void {
  console.log('=== VL5a–VL5c Short-Strings Verification Suite ===');

  // ── V5C1: Domain/core isolation & floor disclosure ─────────────────────────
  const learningDir = path.resolve(__dirname, '..', 'src', 'learning');
  const learningFiles = fs.readdirSync(learningDir).filter((f) => f.endsWith('.ts'));
  let isolationClean = true;
  for (const f of learningFiles) {
    const src = fs.readFileSync(path.join(learningDir, f), 'utf8');
    if (/(from\s+['"].*(vision|domains|core))/i.test(src)) {
      isolationClean = false;
    }
  }
  const hasSortOp = VISUAL_V5_PRIMITIVE_OPS.some((op) => /sort|order|read_string|ocr/i.test(op.op));
  check(
    'V5C1 Domain/core isolation & disclosed vl5-floor-v1 (43 ops, 5 token constants, 0 sort/OCR ops)',
    isolationClean &&
      VISUAL_V3_PRIMITIVE_OPS.length === 40 &&
      VISUAL_V5_EXTRA_OPS.length === 3 &&
      VISUAL_V5_PRIMITIVE_OPS.length === 43 &&
      VISUAL_V5_TOKEN_CONSTANTS.length === 5 &&
      !hasSortOp,
    `floor=${VISUAL_V5_FLOOR_VERSION}, ops=${VISUAL_V5_PRIMITIVE_OPS.length}`,
  );

  // ── V5C2: F2 strict type validation on str / list<image> + F1 cooperative stop ─
  const reg5 = createVisualV5PrimitiveRegistry();
  const emptyLib5 = new ProcedureLibrary(reg5.domainId, reg5.floorVersion);
  const badStrConst = executeProcedure(
    { kind: 'const', value: 42 as unknown as string, type: 'str' },
    [],
    { observation: null, query: null },
    emptyLib5,
    reg5,
  );
  const badPrependImg = executeProcedure(
    {
      kind: 'prim',
      op: 'prepend_image',
      args: [
        { kind: 'const', value: 1, type: 'num' },
        { kind: 'prim', op: 'empty_images', args: [], type: 'list<image>' },
      ],
      type: 'list<image>',
    },
    [],
    { observation: null, query: null },
    emptyLib5,
    reg5,
  );
  // Cooperative stop under maxCandidates = 2 on Route 4 decision chain
  const stopTest = new ProcedureLearner(reg5, emptyLib5).learnProcedure({
    lessonId: 'stop_check',
    procedureName: 'stop_check',
    idPrefix: 'STOP',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'str',
    trainingExamples: buildVl5ClassifyExamples(VL5A_CLASSIFY_TEACHING_SPECS),
    evaluateOutput: evaluateTokenOutput,
    limits: { maxCandidates: 2 },
  });
  check(
    'V5C2 F2 strict str/list<image> validation & F1 cooperative stop on Route 4',
    !badStrConst.ok &&
      badStrConst.errorCode === 'TYPE_ERROR' &&
      !badPrependImg.ok &&
      badPrependImg.errorCode === 'TYPE_ERROR' &&
      stopTest.status === 'SEARCH_EXHAUSTED' &&
      stopTest.candidatesEvaluated === 2 &&
      stopTest.candidateExecutionsUsed + stopTest.preprocessingExecutionsUsed ===
        stopTest.executionsUsed,
    `badStr=${badStrConst.errorCode}, badPrepend=${badPrependImg.errorCode}, stop=${stopTest.status}@${stopTest.candidatesEvaluated}`,
  );

  // ── V5C3: 20/20 VL1–VL4 preservation & pre-VL5 / pre-VL5b walls ────────────
  const reg3 = createVisualV3PrimitiveRegistry();
  const v3Base = replayVl1ToVl4OnRegistry(reg3);
  const v3Wall = v3Base.learner.learnProcedure({
    lessonId: 'wall_v3',
    procedureName: 'wall_v3',
    idPrefix: 'W3',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<str>',
    trainingExamples: buildVl5ReadStringExamples(VL5C_TAUGHT_PAIR_SPECS, 'ltr'),
    evaluateOutput: evaluateTokenSequenceOutput,
  });

  const base = replayVl1ToVl4OnRegistry(reg5);
  const v3Procs = v3Base.library.getAllProcedures();
  const v5Procs = base.library.getAllProcedures();
  const preservedCount = v3Procs.filter(
    (p, i) => v5Procs[i] && v5Procs[i].id === p.id && v5Procs[i].prettyBody === p.prettyBody,
  ).length;

  const vl5a1 = base.learner.learnProcedure({
    lessonId: 'VL5a_1',
    procedureName: 'isolate_connected_marks',
    idPrefix: 'VL5_ISOLATE_MARKS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<image>',
    trainingExamples: buildVl5IsolateExamples(VL5A_ISOLATE_TEACHING_SPECS),
    evaluateOutput: evaluateImageListSetOutput,
  });
  const vl5a2 = base.learner.learnProcedure({
    lessonId: 'VL5a_2',
    procedureName: 'classify_isolated_mark',
    idPrefix: 'VL5_CLASSIFY_MARK',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'str',
    trainingExamples: buildVl5ClassifyExamples(VL5A_CLASSIFY_TEACHING_SPECS),
    evaluateOutput: evaluateTokenOutput,
  });

  const postVl5aFreeze = base.library.exportFreeze();
  const loadLib = (fr: typeof postVl5aFreeze): ProcedureLibrary => {
    const l = new ProcedureLibrary(reg5.domainId, reg5.floorVersion);
    l.importFreeze(fr, reg5);
    return l;
  };
  const preOrderWall = new ProcedureLearner(reg5, loadLib(postVl5aFreeze)).learnProcedure({
    lessonId: 'wall_pre_order',
    procedureName: 'wall_pre_order',
    idPrefix: 'W_PRE',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<str>',
    trainingExamples: buildVl5ReadStringExamples(VL5C_TAUGHT_PAIR_SPECS, 'ltr'),
    evaluateOutput: evaluateTokenSequenceOutput,
  });

  check(
    'V5C3 20/20 prior VL1–VL4 bodies preserved + pre-VL5 and pre-VL5b capability walls',
    preservedCount === 20 &&
      v3Wall.status === 'NO_VALID_CANDIDATE' &&
      vl5a1.status === 'ACQUIRED' &&
      vl5a2.status === 'ACQUIRED' &&
      preOrderWall.status === 'NO_VALID_CANDIDATE' &&
      (preOrderWall.topFailedCandidates[0]?.passedCount ?? 0) < VL5C_TAUGHT_PAIR_SPECS.length,
    `preserved=${preservedCount}/20, v3Wall=${v3Wall.status}, preOrderWall=${preOrderWall.status}`,
  );

  // ── V5C4: VL5b–VL5c acquisition, F1 accounting, freeze reload & live trace ─
  const vl5b1 = base.learner.learnProcedure({
    lessonId: 'VL5b_1_ltr',
    procedureName: 'mark_comes_before_ltr',
    idPrefix: 'VL5_COMES_BEFORE_LTR',
    params: [
      { name: 'a', type: 'image' },
      { name: 'b', type: 'image' },
    ],
    targetReturnType: 'bool',
    trainingExamples: buildVl5OrderDecisionExamples(
      VL5B_ORDER_PAIR_SCENES,
      base.library,
      reg5,
      vl5a1.procedure!.id,
      'ltr',
    ),
    evaluateOutput: evaluateBooleanOutput,
  });
  const vl5b2 = base.learner.learnProcedure({
    lessonId: 'VL5b_2_ltr',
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
  const vl5b3 = base.learner.learnProcedure({
    lessonId: 'VL5b_3_ltr',
    procedureName: 'order_isolated_marks_ltr',
    idPrefix: 'VL5_ORDER_MARKS_LTR',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<image>',
    trainingExamples: buildVl5OrderMarksExamples(VL5C_TAUGHT_PAIR_SPECS, 'ltr'),
    evaluateOutput: evaluateOrderedImageListOutput,
  });
  const vl5c = base.learner.learnProcedure({
    lessonId: 'VL5c_ltr',
    procedureName: 'read_short_string_ltr',
    idPrefix: 'VL5_READ_STRING_LTR',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<str>',
    trainingExamples: buildVl5ReadStringExamples(VL5C_TAUGHT_PAIR_SPECS, 'ltr'),
    evaluateOutput: evaluateTokenSequenceOutput,
  });

  const allSix = [vl5a1, vl5a2, vl5b1, vl5b2, vl5b3, vl5c];
  const f1ExactAll = allSix.every(
    (o) =>
      o.status === 'ACQUIRED' &&
      Boolean(o.procedure) &&
      o.candidateExecutionsUsed + o.preprocessingExecutionsUsed === o.executionsUsed,
  );
  const fullFreeze = JSON.parse(JSON.stringify(base.library.exportFreeze()));
  const reloadedLib = loadLib(fullFreeze);
  const origLoImg = renderVl4GlyphScene(VL4_GLYPH_HONEST_FAILURE_PROBES[5]).image;
  const origExec = executeAcquiredProcedureById(
    vl5c.procedure!.id,
    { observation: origLoImg, query: null },
    reloadedLib,
    reg5,
    DEFAULT_EXECUTION_BUDGET,
  );
  const traced = new Set(origExec.calledProcIds);

  check(
    'V5C4 VL5a–VL5c acquired (26 procs), exact F1 accounting, strict reload & VL1..VL5 live trace on LO',
    f1ExactAll &&
      reloadedLib.getAllProcedures().length === 26 &&
      Boolean(vl5b2.procedure!.dependencyIds.includes(vl5b1.procedure!.id)) &&
      Boolean(vl5b3.procedure!.dependencyIds.includes(vl5b2.procedure!.id)) &&
      Boolean(vl5c.procedure!.dependencyIds.includes(vl5b3.procedure!.id)) &&
      Boolean(vl5c.procedure!.dependencyIds.includes(vl5a2.procedure!.id)) &&
      origExec.ok &&
      JSON.stringify(origExec.value) === JSON.stringify(['L', 'O']) &&
      traced.has(base.ids.mask) &&
      traced.has(base.ids.group) &&
      traced.has(base.ids.leftOf) &&
      traced.has(base.ids.glyphL) &&
      traced.has(base.ids.glyphO) &&
      traced.has(vl5b1.procedure!.id) &&
      traced.has(vl5b2.procedure!.id),
    `origLO=${JSON.stringify(origExec.value)}, traced=${traced.size} procs, steps=${origExec.stepsUsed}`,
  );

  // ── V5C5: Reversed convention (RTL on identical images) flips readout ──────
  const rtlLib = loadLib(postVl5aFreeze);
  const rtlLrn = new ProcedureLearner(reg5, rtlLib);
  const rtlB1 = rtlLrn.learnProcedure({
    lessonId: 'VL5b_1_rtl',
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
      reg5,
      vl5a1.procedure!.id,
      'rtl',
    ),
    evaluateOutput: evaluateBooleanOutput,
  });
  const rtlB2 = rtlLrn.learnProcedure({
    lessonId: 'VL5b_2_rtl',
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
  const rtlB3 = rtlLrn.learnProcedure({
    lessonId: 'VL5b_3_rtl',
    procedureName: 'order_isolated_marks_rtl',
    idPrefix: 'VL5_ORDER_MARKS_RTL',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<image>',
    trainingExamples: buildVl5OrderMarksExamples(VL5C_TAUGHT_PAIR_SPECS, 'rtl'),
    evaluateOutput: evaluateOrderedImageListOutput,
  });
  const rtlC = rtlLrn.learnProcedure({
    lessonId: 'VL5c_rtl',
    procedureName: 'read_short_string_rtl',
    idPrefix: 'VL5_READ_STRING_RTL',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<str>',
    trainingExamples: buildVl5ReadStringExamples(VL5C_TAUGHT_PAIR_SPECS, 'rtl'),
    evaluateOutput: evaluateTokenSequenceOutput,
  });
  const triSampleImg = renderVl5StringScene(VL5C_THREE_SYMBOL_PROBES[0]).image; // L O I
  const rtlOrig = executeAcquiredProcedureById(
    rtlC.procedure!.id,
    { observation: origLoImg, query: null },
    rtlLib,
    reg5,
  );
  const ltrTri = executeAcquiredProcedureById(
    vl5c.procedure!.id,
    { observation: triSampleImg, query: null },
    reloadedLib,
    reg5,
  );
  const rtlTri = executeAcquiredProcedureById(
    rtlC.procedure!.id,
    { observation: triSampleImg, query: null },
    rtlLib,
    reg5,
  );
  check(
    'V5C5 Reversed reading convention (identical images, reversed labels) changes executable readout',
    rtlB1.status === 'ACQUIRED' &&
      rtlB2.status === 'ACQUIRED' &&
      rtlB3.status === 'ACQUIRED' &&
      rtlC.status === 'ACQUIRED' &&
      rtlB1.procedure!.prettyBody !== vl5b1.procedure!.prettyBody &&
      rtlOrig.ok &&
      JSON.stringify(rtlOrig.value) === JSON.stringify(['O', 'L']) &&
      ltrTri.ok &&
      JSON.stringify(ltrTri.value) === JSON.stringify(['L', 'O', 'I']) &&
      rtlTri.ok &&
      JSON.stringify(rtlTri.value) === JSON.stringify(['I', 'O', 'L']),
    `LO_RTL=${JSON.stringify(rtlOrig.value)}, LOI_LTR=${JSON.stringify(ltrTri.value)}, LOI_RTL=${JSON.stringify(rtlTri.value)}`,
  );

  // ── V5C6: Three-way evaluation on 24 reserved pairs, 24 taught pairs, 12 triples ─
  const diagIds = {
    groupProcId: base.ids.group,
    boundsProcId: base.ids.bounds,
    leftOfProcId: base.ids.leftOf,
    glyphProcIds: {
      I: base.ids.glyphI,
      L: base.ids.glyphL,
      MIRROR_L: base.ids.glyphMirrorL,
      O: base.ids.glyphO,
    } as Record<Vl5GlyphToken, string>,
  };
  const rawLib = loadLib(postVl5aFreeze);
  const rawComp = new ProcedureLearner(reg5, rawLib).learnProcedure({
    lessonId: 'raw_comp',
    procedureName: 'raw_comp',
    idPrefix: 'RAW_READ',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<str>',
    trainingExamples: buildVl5ReadStringExamples(
      VL5C_TAUGHT_PAIR_SPECS.filter(
        (s) =>
          s.id === 'vl5c_tr_00_empty' ||
          s.id === 'vl5c_tr_01_single_L' ||
          s.id === 'vl5c_tr_07_IL_fwd' ||
          s.id === 'vl5c_tr_09_MLI_fwd',
      ),
      'ltr',
    ),
    evaluateOutput: evaluateTokenSequenceOutput,
  });

  const evalSplit = (specs: typeof VL5C_RESERVED_UNTAUGHT_PAIR_PROBES) => {
    let rawOk = 0;
    let refOk = 0;
    let learnedOk = 0;
    for (const s of specs) {
      const img = renderVl5StringScene(s).image;
      if (
        evaluateExecutableStringReader(
          img,
          s.expectedLtrTokens,
          rawComp.procedure!.id,
          rawLib,
          reg5,
          diagIds,
        ).ok
      ) {
        rawOk++;
      }
      if (runSuppliedReferenceStringReader(img, s.expectedLtrTokens, reloadedLib, reg5, diagIds).ok) {
        refOk++;
      }
      if (
        evaluateExecutableStringReader(
          img,
          s.expectedLtrTokens,
          vl5c.procedure!.id,
          reloadedLib,
          reg5,
          diagIds,
        ).ok
      ) {
        learnedOk++;
      }
    }
    return { rawOk, refOk, learnedOk, total: specs.length };
  };

  const resUnseen = evalSplit(VL5C_RESERVED_UNTAUGHT_PAIR_PROBES);
  const resChanged = evalSplit(VL5C_CHANGED_TAUGHT_PAIR_PROBES);
  const resTriples = evalSplit(VL5C_THREE_SYMBOL_PROBES);
  check(
    'V5C6 Three-way comparison: reserved pairs (24/24), changed taught pairs (24/24), unseen 3-symbol strings (12/12)',
    resUnseen.rawOk < resUnseen.learnedOk &&
      resUnseen.refOk === 24 &&
      resUnseen.learnedOk === 24 &&
      resChanged.rawOk < resChanged.learnedOk &&
      resChanged.refOk === 24 &&
      resChanged.learnedOk === 24 &&
      resTriples.rawOk < resTriples.learnedOk &&
      resTriples.refOk === 12 &&
      resTriples.learnedOk === 12,
    `unseen=${resUnseen.rawOk}/${resUnseen.refOk}/${resUnseen.learnedOk} of 24; changed=${resChanged.rawOk}/${resChanged.refOk}/${resChanged.learnedOk} of 24; triples=${resTriples.rawOk}/${resTriples.refOk}/${resTriples.learnedOk} of 12`,
  );

  // ── V5C7: Targeted causal removal & restoration on reloaded freeze (learning OFF) ─
  const abTargets = [
    vl5b1.procedure!.id,
    vl5b2.procedure!.id,
    vl5a2.procedure!.id,
    base.ids.leftOf,
  ];
  let abAllClean = true;
  for (const tid of abTargets) {
    const abLib = loadLib(fullFreeze);
    abLib.setLifecycleState(tid, 'disabled');
    let disMissing = 0;
    let disOk = 0;
    for (const s of VL5C_THREE_SYMBOL_PROBES) {
      const r = evaluateExecutableStringReader(
        renderVl5StringScene(s).image,
        s.expectedLtrTokens,
        vl5c.procedure!.id,
        abLib,
        reg5,
        diagIds,
      );
      if (r.ok) disOk++;
      if (r.category === 'missing_dependency') disMissing++;
    }
    abLib.setLifecycleState(tid, 'active');
    let restOk = 0;
    for (const s of VL5C_THREE_SYMBOL_PROBES) {
      const r = evaluateExecutableStringReader(
        renderVl5StringScene(s).image,
        s.expectedLtrTokens,
        vl5c.procedure!.id,
        abLib,
        reg5,
        diagIds,
      );
      if (r.ok) restOk++;
    }
    if (disOk !== 0 || disMissing !== 12 || restOk !== 12) abAllClean = false;
  }
  check(
    'V5C7 Causal removal & restoration (4 targets, learning OFF): 12 -> 0 (12 missing_dependency) -> 12',
    abAllClean,
    `targets=${abTargets.join(',')}`,
  );

  // ── V5C8: Honest failure probes cover all distinct error/ambiguity categories ─
  const failCats = VL5_HONEST_FAILURE_PROBES.map((spec) => {
    const r = evaluateExecutableStringReader(
      renderVl5StringScene(spec).image,
      spec.expectedLtrTokens,
      vl5c.procedure!.id,
      reloadedLib,
      reg5,
      diagIds,
    );
    return {
      id: spec.id,
      expectedCat: spec.expectedFailureCategory,
      observedCat: r.category,
      tokens: r.tokens,
      err: r.errorCode,
    };
  });
  const allFailCatsMatch = failCats.every((f) => f.observedCat === f.expectedCat);
  const zProbe = failCats.find((f) => f.id === 'vl5_fail_06_unrecognized_mark_in_pair');
  check(
    'V5C8 Honest failure taxonomy (6/6 match: incorrect_string, ambiguous_order, ambiguous_classification, execution_limit)',
    allFailCatsMatch && JSON.stringify(zProbe?.tokens) === JSON.stringify(['L', '?']),
    failCats.map((f) => `${f.id}:${f.observedCat}`).join('; '),
  );

  // ── V5C9: F3 occupied output dir refusal & fresh demo generation ───────────
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-vl5-test-'));
  const occupiedDir = path.join(tmpRoot, 'occupied');
  fs.mkdirSync(occupiedDir, { recursive: true });
  const sentinelPath = path.join(occupiedDir, 'keep.txt');
  fs.writeFileSync(sentinelPath, 'sentinel', 'utf8');
  let threwOccupied = false;
  try {
    runVisualCurriculumVl5Demo(occupiedDir);
  } catch (err) {
    threwOccupied = err instanceof OccupiedOutputDirError;
  }
  const freshDir = path.join(tmpRoot, 'fresh_demo');
  const demoOut = runVisualCurriculumVl5Demo(freshDir);
  const demoExists =
    fs.existsSync(demoOut.reportJsonPath) &&
    fs.existsSync(demoOut.reportHtmlPath) &&
    fs.existsSync(demoOut.libraryFreezePath);
  fs.rmSync(tmpRoot, { recursive: true, force: true });

  check(
    'V5C9 F3 OccupiedOutputDirError refusal & fresh end-to-end VL5 demo artifact generation',
    threwOccupied &&
      demoExists &&
      demoOut.summary.preservedPriorBodies === '20/20' &&
      demoOut.summary.reloadedProcedures === 26,
    `occupiedRefused=${threwOccupied}, demoExists=${demoExists}`,
  );

  console.log(`\nVL5 suite result: ${passed}/${passed + failed} checks passed.`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

main();
