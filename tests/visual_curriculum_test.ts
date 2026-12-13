/**
 * Focused Verification Suite for VL0–VL1 Visual Curriculum Acquisition & Reuse
 * (`tests/visual_curriculum_test.ts`).
 *
 * Covers:
 *   VC1: Domain-isolation invariant (zero `src/vision/` or `src/domains/`
 *        imports anywhere in `src/learning/**` or `src/core/**`).
 *   VC2: Elementary visual primitives, opaque-only PNG interop (rejects
 *        `alpha=254` and RGB+`tRNS`), and interpreter resource budgets
 *        (`STEP_BUDGET_EXCEEDED`, `COLLECTION_BUDGET_EXCEEDED`, `CALL_DEPTH_EXCEEDED`).
 *   VC3: Prediction-time label isolation and prerequisite necessity control
 *        (VL1b fails on an empty library without VL1a).
 *   VC4: VL1a acquisition from 0 procedures (multi-operation AST, alternative
 *        valid solutions recorded, empirical validation scope explicit).
 *   VC5: VL1b acquisition genuinely consuming VL1a via `call_proc`
 *        (`dependencyIds`, live `callTrace`, empty-image guard triggered by
 *        counterexample feedback).
 *   VC6: Serialization/reload into a fresh `ProcedureLibrary` preserves exact
 *        bodies, dependencies, and 8/8 changed-image development probes
 *        (32x32 diagonal, corners, hollow frame, empty 32x32).
 *   VC7: Removal & restoration with learning OFF (disabling VL1a breaks VL1b
 *        with `MISSING_OR_INACTIVE_DEPENDENCY`; restoring recovers 8/8).
 *   VC8: Contrast-reversal failure honesty, VL1c polarity-flip feedback
 *        acquisition (`polarity_inverted->dual_operator_flip`), and
 *        uneven-gradient honest failure diagnosis.
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import * as interpreterMod from '../src/learning/procedureInterpreter';
import {
  ProcedureLibrary,
  executeAcquiredProcedureById,
  executeProcedure,
  validateProcExpr,
} from '../src/learning/procedureInterpreter';
import { ProcedureLearner } from '../src/learning/procedureLearner';
import { ProcExpr } from '../src/learning/procedureTypes';
import {
  OccupiedOutputDirError,
  assertOutputDirAvailable,
  makeUniqueDefaultOutDir,
  runVisualCurriculumDemo,
} from '../scripts/visual_curriculum_demo';
import { encodePngRgba } from '../src/vision/planarSceneRenderer';
import { UnsupportedTransparencyError } from '../src/vision/planarPerceptionAdapter';
import {
  createVisualPrimitiveRegistry,
  evaluateBoundsOutput,
  evaluateCoordMaskOutput,
  grayscaleImageToOpaquePng,
  opaquePngToGrayscaleImage,
} from '../src/vision/learning/visualPrimitives';
import {
  VL1C_LIGHT_DEV_PROBES,
  VL1C_LIGHT_TEACHING_SPECS,
  VL1_DARK_DEV_PROBES,
  VL1_DARK_TEACHING_SPECS,
  VL1_OUT_OF_SCOPE_GRADIENT_PROBE,
  buildBoundsTrainingExamples,
  buildMaskTrainingExamples,
  renderMarkScene,
} from '../src/vision/learning/visualCurriculum';

// ── Helper: Build an 8-bit RGB PNG with valid-CRC tRNS chunk ─────────────────

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbPngWithTrns(width: number, height: number): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const trns = Buffer.from([0, 255, 0, 0, 0, 0]);
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const off = y * (1 + width * 3);
    raw[off] = 0;
    for (let x = 0; x < width; x++) {
      raw[off + 1 + x * 3] = 255;
      raw[off + 2 + x * 3] = 0;
      raw[off + 3 + x * 3] = 0;
    }
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    sig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('tRNS', trns),
    makePngChunk('IDAT', idat),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

async function runTests(): Promise<void> {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed++;
    console.log(`  PASS ${name}`);
  };

  console.log('[visual_curriculum_test] Running VL0–VL1 verification checks...');
  const registry = createVisualPrimitiveRegistry();

  // VC1: Strict domain isolation in src/learning/** and src/core/**
  await check('VC1_domain_isolation_src_learning_and_src_core', () => {
    const srcDir = path.resolve(__dirname, '../src');
    for (const sub of ['learning', 'core']) {
      const files = walkTsFiles(path.join(srcDir, sub));
      assert.ok(files.length > 0);
      for (const file of files) {
        const content = fs.readFileSync(file, 'utf8');
        assert.ok(
          !content.includes('../vision/') &&
            !content.includes('./vision/') &&
            !content.includes('../domains/') &&
            !content.includes('./domains/'),
          `Domain/vision import leak detected in ${file}`,
        );
      }
    }
  });

  // VC2: Opaque PNG interop & interpreter execution budgets
  await check('VC2_opaque_png_interop_and_interpreter_budgets', () => {
    // Round-trip opaque grayscale image through PNG codec
    const sample = renderMarkScene(VL1_DARK_TEACHING_SPECS[0]);
    const png = grayscaleImageToOpaquePng(sample.image);
    const decoded = opaquePngToGrayscaleImage(png);
    assert.strictEqual(decoded.width, sample.image.width);
    assert.strictEqual(decoded.height, sample.image.height);
    assert.deepStrictEqual([...decoded.pixels], [...sample.image.pixels]);

    // Reject sparse alpha=254 and RGB+tRNS
    const sparseRgba = new Uint8Array(8 * 8 * 4).fill(255);
    sparseRgba[(2 * 8 + 3) * 4 + 3] = 254;
    assert.throws(
      () => opaquePngToGrayscaleImage(encodePngRgba(8, 8, sparseRgba)),
      UnsupportedTransparencyError,
    );
    assert.throws(
      () => opaquePngToGrayscaleImage(encodeRgbPngWithTrns(8, 8)),
      UnsupportedTransparencyError,
    );

    // Enforce step budget, collection budget, and call depth budget
    const lib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
    const allCoordsExpr: ProcExpr = {
      kind: 'prim',
      op: 'all_coords',
      args: [{ kind: 'param', name: 'img', type: 'image' }],
      type: 'list<coord>',
    };
    const stepFail = executeProcedure(
      allCoordsExpr,
      [{ name: 'img', type: 'image' }],
      { observation: sample.image, query: null },
      lib,
      registry,
      { maxSteps: 1, maxCollectionItems: 4096, maxCallDepth: 4 },
    );
    assert.strictEqual(stepFail.ok, false);
    assert.strictEqual(stepFail.errorCode, 'STEP_BUDGET_EXCEEDED');

    const colFail = executeProcedure(
      allCoordsExpr,
      [{ name: 'img', type: 'image' }],
      { observation: sample.image, query: null },
      lib,
      registry,
      { maxSteps: 10000, maxCollectionItems: 100, maxCallDepth: 4 },
    );
    assert.strictEqual(colFail.ok, false);
    assert.strictEqual(colFail.errorCode, 'COLLECTION_BUDGET_EXCEEDED');

    // Call depth budget (self-calling procedure hits CALL_DEPTH_EXCEEDED cleanly)
    lib.addProcedure({
      id: 'REC_TEST',
      name: 'rec_test',
      domainId: registry.domainId,
      primitiveFloorVersion: registry.floorVersion,
      params: [{ name: 'img', type: 'image' }],
      returnType: 'list<coord>',
      body: {
        kind: 'call_proc',
        procId: 'REC_TEST',
        args: [{ kind: 'param', name: 'img', type: 'image' }],
        type: 'list<coord>',
      },
      prettyBody: 'call[REC_TEST](img)',
      astSize: 2,
      dependencyIds: ['REC_TEST'],
      status: 'taught',
      validationScope: {
        kind: 'finite-empirical-examples',
        lessonId: 'budget_test',
        passedExamples: 0,
        totalExamples: 0,
        notes: 'test',
      },
      lifecycleState: 'active',
      acquisitionMeta: {
        method: 'taught',
        candidatesEvaluated: 0,
        candidateExecutionsUsed: 0,
        preprocessingExecutionsUsed: 0,
        executionsUsed: 0,
        elapsedMs: 0,
        failureCluesUsed: [],
        alternativeValidCount: 0,
        alternativePrettyBodies: [],
      },
      observedFailures: [],
    });
    const depthFail = executeAcquiredProcedureById(
      'REC_TEST',
      { observation: sample.image, query: null },
      lib,
      registry,
      { maxSteps: 10000, maxCollectionItems: 4096, maxCallDepth: 3 },
    );
    assert.strictEqual(depthFail.ok, false);
    assert.strictEqual(depthFail.errorCode, 'CALL_DEPTH_EXCEEDED');
  });

  // VC3: Prerequisite control — VL1b fails without VL1a in the active library
  await check('VC3_prerequisite_control_vl1b_fails_without_vl1a', () => {
    const emptyLib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
    const emptyLearner = new ProcedureLearner(registry, emptyLib);
    const out = emptyLearner.learnProcedure({
      lessonId: 'vc3_ctrl',
      procedureName: 'bounds_without_mask',
      idPrefix: 'CTRL',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'option<bounds>',
      trainingExamples: buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS),
      evaluateOutput: evaluateBoundsOutput,
    });
    assert.notStrictEqual(out.status, 'ACQUIRED');
    assert.strictEqual(emptyLib.getAllProcedures().length, 0);
  });

  // Shared library & learner for VC4–VC8
  const lib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  const learner = new ProcedureLearner(registry, lib);
  let vl1aId = '';
  let vl1bId = '';

  // VC4: VL1a acquisition from 0 procedures
  await check('VC4_vl1a_acquires_multi_op_mask_from_zero', () => {
    const out = learner.learnProcedure({
      lessonId: 'VL1a_dark_mark_selection',
      procedureName: 'select_dark_mark_pixels',
      idPrefix: 'VL1_MASK',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'list<coord>',
      trainingExamples: buildMaskTrainingExamples(VL1_DARK_TEACHING_SPECS),
      evaluateOutput: evaluateCoordMaskOutput,
    });
    assert.strictEqual(out.status, 'ACQUIRED');
    assert.ok(out.procedure);
    vl1aId = out.procedure!.id;
    assert.strictEqual(out.procedure!.status, 'empirical-pass');
    assert.strictEqual(out.procedure!.validationScope.kind, 'finite-empirical-examples');
    assert.strictEqual(out.procedure!.validationScope.passedExamples, 10);
    assert.ok(out.procedure!.astSize >= 5, 'Expected multi-operation AST');
    assert.ok(out.alternatives.length >= 2, 'Expected multiple valid alternatives preserved');
  });

  // VC5: VL1b genuinely consumes retained VL1a via call_proc & discovers empty guard
  await check('VC5_vl1b_acquires_bounds_consuming_vl1a_with_empty_guard', () => {
    const out = learner.learnProcedure({
      lessonId: 'VL1b_dark_mark_bounds',
      procedureName: 'measure_dark_mark_bounds',
      idPrefix: 'VL1_BOUNDS',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'option<bounds>',
      trainingExamples: buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS),
      evaluateOutput: evaluateBoundsOutput,
    });
    assert.strictEqual(out.status, 'ACQUIRED');
    assert.ok(out.procedure);
    vl1bId = out.procedure!.id;
    assert.ok(
      out.procedure!.dependencyIds.includes(vl1aId),
      `Expected VL1b to depend on ${vl1aId}, got [${out.procedure!.dependencyIds.join(', ')}]`,
    );
    assert.ok(
      out.failureCluesUsed.includes('empty_input_unhandled->conditional_guard'),
      'Expected empty-image counterexample to trigger conditional guard',
    );
    assert.ok(out.procedure!.astSize >= 15, 'Expected multi-operation bounds AST');
  });

  // VC6: Serialization/reload preserves exact bodies, dependencies & 8/8 changed-image probes
  let reloadedLib: ProcedureLibrary;
  await check('VC6_serialization_reload_and_changed_image_probes', () => {
    const rawJson = JSON.stringify(lib.exportFreeze());
    reloadedLib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
    reloadedLib.importFreeze(JSON.parse(rawJson));

    assert.strictEqual(
      reloadedLib.getProcedure(vl1bId)?.prettyBody,
      lib.getProcedure(vl1bId)?.prettyBody,
    );

    for (const spec of VL1_DARK_DEV_PROBES) {
      const rendered = renderMarkScene(spec);
      const bExec = executeAcquiredProcedureById(
        vl1bId,
        { observation: rendered.image, query: null },
        reloadedLib,
        registry,
      );
      assert.strictEqual(bExec.ok, true, `Bounds failed on ${spec.id}: ${bExec.errorMessage}`);
      assert.ok(
        bExec.calledProcIds.includes(vl1aId),
        `Expected live execution of ${vl1aId} on ${spec.id}`,
      );
      const ev = evaluateBoundsOutput(bExec.value, rendered.expectedBounds, bExec.ok);
      assert.strictEqual(ev.exactMatch, true, `Bounds mismatch on ${spec.id}: ${ev.summary}`);
    }
  });

  // VC7: Causal dependency removal & restoration with learning OFF
  await check('VC7_dependency_removal_breaks_downstream_and_restoration_recovers', () => {
    reloadedLib.setLifecycleState(vl1aId, 'disabled');
    for (const spec of VL1_DARK_DEV_PROBES) {
      const rendered = renderMarkScene(spec);
      const bExec = executeAcquiredProcedureById(
        vl1bId,
        { observation: rendered.image, query: null },
        reloadedLib,
        registry,
      );
      assert.strictEqual(bExec.ok, false, `Expected failure on ${spec.id} when ${vl1aId} disabled`);
      assert.strictEqual(bExec.errorCode, 'MISSING_OR_INACTIVE_DEPENDENCY');
    }

    reloadedLib.setLifecycleState(vl1aId, 'active');
    for (const spec of VL1_DARK_DEV_PROBES) {
      const rendered = renderMarkScene(spec);
      const bExec = executeAcquiredProcedureById(
        vl1bId,
        { observation: rendered.image, query: null },
        reloadedLib,
        registry,
      );
      assert.strictEqual(bExec.ok, true);
      const ev = evaluateBoundsOutput(bExec.value, rendered.expectedBounds, bExec.ok);
      assert.strictEqual(ev.exactMatch, true);
    }
  });

  // VC8: Contrast-reversal failure honesty, VL1c polarity-flip acquisition & gradient failure
  await check('VC8_contrast_reversal_correction_and_uneven_gradient_honest_failure', () => {
    // Dark-mark procedure honestly fails on contrast-reversed & uneven-gradient scenes
    for (const spec of [...VL1C_LIGHT_DEV_PROBES, VL1_OUT_OF_SCOPE_GRADIENT_PROBE]) {
      const rendered = renderMarkScene(spec);
      const mExec = executeAcquiredProcedureById(
        vl1aId,
        { observation: rendered.image, query: null },
        reloadedLib,
        registry,
      );
      const mEv = evaluateCoordMaskOutput(mExec.value, rendered.expectedMask, mExec.ok);
      assert.strictEqual(
        mEv.exactMatch,
        false,
        `Expected honest failure on ${spec.id} with dark-mark selector`,
      );
    }

    // VL1c acquires light-mark selection via polarity_inverted feedback + light-mark bounds
    const lightMaskOut = learner.learnProcedure({
      lessonId: 'VL1c_light_mask',
      procedureName: 'select_light_mark_pixels',
      idPrefix: 'VL1_MASK_LIGHT',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'list<coord>',
      trainingExamples: buildMaskTrainingExamples(VL1C_LIGHT_TEACHING_SPECS),
      evaluateOutput: evaluateCoordMaskOutput,
    });
    assert.strictEqual(lightMaskOut.status, 'ACQUIRED');
    assert.ok(lightMaskOut.failureCluesUsed.includes('polarity_inverted->dual_operator_flip'));
    const lightMaskId = lightMaskOut.procedure!.id;

    const lightBoundsOut = learner.learnProcedure({
      lessonId: 'VL1c_light_bounds',
      procedureName: 'measure_light_mark_bounds',
      idPrefix: 'VL1_BOUNDS_LIGHT',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'option<bounds>',
      trainingExamples: buildBoundsTrainingExamples(VL1C_LIGHT_TEACHING_SPECS),
      evaluateOutput: evaluateBoundsOutput,
    });
    assert.strictEqual(lightBoundsOut.status, 'ACQUIRED');
    assert.ok(lightBoundsOut.procedure!.dependencyIds.includes(lightMaskId));

    for (const spec of VL1C_LIGHT_DEV_PROBES) {
      const rendered = renderMarkScene(spec);
      const bExec = executeAcquiredProcedureById(
        lightBoundsOut.procedure!.id,
        { observation: rendered.image, query: null },
        lib,
        registry,
      );
      assert.strictEqual(bExec.ok, true);
      assert.ok(bExec.calledProcIds.includes(lightMaskId));
      const ev = evaluateBoundsOutput(bExec.value, rendered.expectedBounds, bExec.ok);
      assert.strictEqual(ev.exactMatch, true);
    }
  });

  // VC9 (F1): Exact execution accounting & cooperative stop during preprocessing
  await check('VC9_f1_exact_execution_accounting_and_cooperative_stop', () => {
    let observedExecs = 0;
    const origExec = interpreterMod.executeProcedure;
    (interpreterMod as any).executeProcedure = (...args: any[]) => {
      observedExecs++;
      return (origExec as any)(...args);
    };

    try {
      const boundsReq = {
        lessonId: 'vc9_bounds',
        procedureName: 'bounds',
        idPrefix: 'VC9_B',
        params: [{ name: 'img', type: 'image' }],
        targetReturnType: 'option<bounds>',
        trainingExamples: buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS),
        evaluateOutput: evaluateBoundsOutput,
      };

      // 1. Ordinary VL1b with VL1a active: reported === observed, sum exact
      const libA = new ProcedureLibrary(registry.domainId, registry.floorVersion);
      const learnerA = new ProcedureLearner(registry, libA);
      const mOut = learnerA.learnProcedure({
        lessonId: 'vc9_mask',
        procedureName: 'mask',
        idPrefix: 'VC9_M',
        params: [{ name: 'img', type: 'image' }],
        targetReturnType: 'list<coord>',
        trainingExamples: buildMaskTrainingExamples(VL1_DARK_TEACHING_SPECS),
        evaluateOutput: evaluateCoordMaskOutput,
      });
      assert.strictEqual(mOut.status, 'ACQUIRED');
      observedExecs = 0;
      const bOut = learnerA.learnProcedure(boundsReq);
      assert.strictEqual(bOut.status, 'ACQUIRED');
      assert.strictEqual(
        bOut.candidateExecutionsUsed + bOut.preprocessingExecutionsUsed,
        bOut.executionsUsed,
      );
      assert.ok(bOut.preprocessingExecutionsUsed > 0, 'Expected charged preprocessing executions');
      assert.strictEqual(
        bOut.executionsUsed,
        observedExecs,
        `Omitted executions: reported=${bOut.executionsUsed} vs observed=${observedExecs}`,
      );

      // 2. maxCandidates = 1 stops with 0 preprocessing executions beyond candidate 1
      observedExecs = 0;
      const limOut = new ProcedureLearner(
        registry,
        new ProcedureLibrary(registry.domainId, registry.floorVersion),
      ).learnProcedure({
        ...boundsReq,
        limits: { maxCandidates: 1, maxWallMs: 15_000 },
      });
      assert.strictEqual(limOut.status, 'SEARCH_EXHAUSTED');
      assert.strictEqual(limOut.candidatesEvaluated, 1);
      assert.strictEqual(limOut.preprocessingExecutionsUsed, 0);
      assert.strictEqual(limOut.executionsUsed, 10);
      assert.strictEqual(observedExecs, 10);

      // 3. Synthetic clock deadline stops immediately with 0 executions after deadline
      const realNow = Date.now;
      observedExecs = 0;
      Date.now = () => (observedExecs >= 10 ? 100 : 0);
      let timedOut;
      try {
        timedOut = new ProcedureLearner(
          registry,
          new ProcedureLibrary(registry.domainId, registry.floorVersion),
        ).learnProcedure({
          ...boundsReq,
          limits: { maxCandidates: 25_000, maxWallMs: 50 },
        });
      } finally {
        Date.now = realNow;
      }
      assert.strictEqual(timedOut.status, 'TIMEOUT');
      assert.strictEqual(timedOut.executionsUsed, 10);
      assert.strictEqual(observedExecs, 10);
    } finally {
      (interpreterMod as any).executeProcedure = origExec;
    }
  });

  // VC10 (F2): Structural AST arity & type validation (primitives, combinators, reloaded bodies)
  await check('VC10_f2_ast_type_and_arity_validation', () => {
    const emptyLib = new ProcedureLibrary(registry.domainId, registry.floorVersion);

    // 1. add(true:bool, 1:num) rejected as TYPE_ERROR before primitive execution
    const typeMismatch = executeProcedure(
      {
        kind: 'prim',
        op: 'add',
        type: 'num',
        args: [
          { kind: 'const', type: 'bool', value: true },
          { kind: 'const', type: 'num', value: 1 },
        ],
      },
      [],
      { observation: null, query: null },
      emptyLib,
      registry,
    );
    assert.strictEqual(typeMismatch.ok, false);
    assert.strictEqual(typeMismatch.errorCode, 'TYPE_ERROR');
    assert.strictEqual(typeMismatch.stepsUsed, 0);

    // 2. lt(1:num) (wrong arity) rejected as TYPE_ERROR before primitive execution
    const wrongArity = executeProcedure(
      {
        kind: 'prim',
        op: 'lt',
        type: 'bool',
        args: [{ kind: 'const', type: 'num', value: 1 }],
      },
      [],
      { observation: null, query: null },
      emptyLib,
      registry,
    );
    assert.strictEqual(wrongArity.ok, false);
    assert.strictEqual(wrongArity.errorCode, 'TYPE_ERROR');
    assert.strictEqual(wrongArity.stepsUsed, 0);

    // 3. Malformed combinators (non-bool if cond, non-bool filter predicate) rejected
    const badIf = validateProcExpr(
      {
        kind: 'if',
        type: 'num',
        cond: { kind: 'const', type: 'num', value: 1 },
        thenBranch: { kind: 'const', type: 'num', value: 1 },
        elseBranch: { kind: 'const', type: 'num', value: 0 },
      },
      [],
      emptyLib,
      registry,
    );
    assert.strictEqual(badIf.ok, false);
    if (!badIf.ok) assert.strictEqual(badIf.errorCode, 'TYPE_ERROR');

    const badFilter = validateProcExpr(
      {
        kind: 'filter',
        type: 'list<coord>',
        list: {
          kind: 'prim',
          op: 'all_coords',
          type: 'list<coord>',
          args: [{ kind: 'param', name: 'img', type: 'image' }],
        },
        itemVar: 'p',
        itemType: 'coord',
        predicate: { kind: 'const', type: 'num', value: 1 },
      },
      [{ name: 'img', type: 'image' }],
      emptyLib,
      registry,
    );
    assert.strictEqual(badFilter.ok, false);
    if (!badFilter.ok) assert.strictEqual(badFilter.errorCode, 'TYPE_ERROR');

    // 4. Tampered reloaded freeze rejected on importFreeze(freeze, registry) AND at execution time
    const tamperedFreeze = JSON.parse(JSON.stringify(lib.exportFreeze()));
    tamperedFreeze.procedures[0].body = {
      kind: 'prim',
      op: 'add',
      type: 'num',
      args: [
        { kind: 'const', type: 'bool', value: true },
        { kind: 'const', type: 'num', value: 1 },
      ],
    };
    const strictReload = new ProcedureLibrary(registry.domainId, registry.floorVersion);
    assert.throws(() => strictReload.importFreeze(tamperedFreeze, registry));

    // Even if loaded without registry, executing the tampered procedure fails with TYPE_ERROR!
    const rawReload = new ProcedureLibrary(registry.domainId, registry.floorVersion);
    rawReload.importFreeze(tamperedFreeze);
    const sampleImg = renderMarkScene(VL1_DARK_TEACHING_SPECS[0]).image;
    const execTampered = executeAcquiredProcedureById(
      tamperedFreeze.procedures[0].id,
      { observation: sampleImg, query: null },
      rawReload,
      registry,
    );
    assert.strictEqual(execTampered.ok, false);
    assert.strictEqual(execTampered.errorCode, 'TYPE_ERROR');
  });

  // VC11 (F3): Unique default output dir & refusal of occupied output dir before any writes
  await check('VC11_f3_unique_default_dir_and_refuse_occupied_dir', async () => {
    const d1 = makeUniqueDefaultOutDir();
    const d2 = makeUniqueDefaultOutDir();
    assert.notStrictEqual(d1, d2, 'Default demo output directories must be unique');
    assert.ok(
      d1.startsWith(path.resolve(__dirname, '..', 'runs') + path.sep),
      'Default output must stay inside runs/',
    );

    const tmpOccupied = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn_vl_f3_'));
    const sentinelPath = path.join(tmpOccupied, 'sentinel.txt');
    fs.writeFileSync(sentinelPath, 'do-not-overwrite', 'utf8');
    try {
      assert.throws(() => assertOutputDirAvailable(tmpOccupied), OccupiedOutputDirError);
      let threw = false;
      try {
        await runVisualCurriculumDemo(tmpOccupied);
      } catch (err) {
        threw = err instanceof OccupiedOutputDirError;
      }
      assert.strictEqual(threw, true, 'Demo must refuse occupied --outDir before writing');
      assert.deepStrictEqual(fs.readdirSync(tmpOccupied), ['sentinel.txt']);
      assert.strictEqual(fs.readFileSync(sentinelPath, 'utf8'), 'do-not-overwrite');
    } finally {
      fs.rmSync(tmpOccupied, { recursive: true, force: true });
    }
  });

  console.log(`[visual_curriculum_test] ALL ${passed}/11 CHECKS PASSED`);
}

runTests().catch((err) => {
  console.error('[visual_curriculum_test] FAILED:', err);
  process.exit(1);
});
