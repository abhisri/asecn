/**
 * Focused Verification Suite for VL2 Bounded Descriptor Slice
 * (`tests/visual_curriculum_vl2_test.ts`).
 *
 * Verifies:
 *   V2C1: Strict domain isolation (src/learning & src/core have 0 vision/domain imports;
 *         vl0-floor-v1 unchanged at 23 ops; vl2-floor-v1 adds exactly 7 disclosed ops).
 *   V2C2: vl2-floor-v1 primitive safety & AST type/arity validation (div by zero, null bounds,
 *         malformed arg types rejected before execution).
 *   V2C3: Prerequisite control — VL2b (filled rect) fails (NO_VALID_CANDIDATE) when only
 *         VL1 mask & bounds exist in the library.
 *   V2C4: VL2a acquisition (occupancy descriptor) dynamically invokes BOTH VL1_MASK & VL1_BOUNDS,
 *         records counterexample feedback clues, and surfaces alternative valid ASTs.
 *   V2C5: VL2b acquisition (learned filled-rect classifier) dynamically invokes VL2_OCCUPANCY
 *         with alternatives and polarity-inversion feedback.
 *   V2C6: Strict JSON freeze persistence/reload (rejecting floor mismatch) + 12/12 teaching
 *         checks + 8/8 changed-image probes with live 3-level callTrace.
 *   V2C7: Multi-layer causal dependency removal & restoration with learning OFF (VL2a, VL1b, VL1a).
 *   V2C8: Exact F1 execution accounting (reported === observed) on Pattern 3a & 3b + cooperative
 *         maxCandidates=1 and synthetic-clock deadline stops with 0 uncounted/post-deadline execs.
 *   V2C9: Honest failure probes (contrast-reversed, uneven gradient, speckled boundary) and
 *         F3 occupied-output-directory refusal.
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as interpreterMod from '../src/learning/procedureInterpreter';
import {
  ProcedureLibrary,
  executeAcquiredProcedureById,
  executeProcedure,
} from '../src/learning/procedureInterpreter';
import { ProcedureLearner } from '../src/learning/procedureLearner';
import {
  VISUAL_FLOOR_VERSION,
  VISUAL_PRIMITIVE_OPS,
  VISUAL_V2_EXTRA_OPS,
  VISUAL_V2_FLOOR_VERSION,
  VISUAL_V2_PRIMITIVE_OPS,
  createVisualPrimitiveRegistry,
  createVisualV2PrimitiveRegistry,
  evaluateBooleanOutput,
  evaluateBoundsOutput,
  evaluateCoordMaskOutput,
  evaluateNumericDescriptorOutput,
} from '../src/vision/learning/visualPrimitives';
import {
  VL1_DARK_TEACHING_SPECS,
  VL2_DEV_PROBES,
  VL2_HONEST_FAILURE_PROBES,
  VL2_OCCUPANCY_TEACHING_SPECS,
  buildBoundsTrainingExamples,
  buildFilledRectTrainingExamples,
  buildMaskTrainingExamples,
  buildOccupancyTrainingExamples,
  renderMarkScene,
} from '../src/vision/learning/visualCurriculum';
import { OccupiedOutputDirError } from '../scripts/visual_curriculum_demo';
import { runVisualCurriculumVl2Demo } from '../scripts/visual_curriculum_vl2_demo';

async function main(): Promise<void> {
  const results: Array<{ name: string; pass: boolean; detail: string }> = [];

  const check = async (name: string, fn: () => void | Promise<void>): Promise<void> => {
    try {
      await fn();
      results.push({ name, pass: true, detail: 'PASS' });
      console.log(`PASS: ${name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      results.push({ name, pass: false, detail: msg });
      console.error(`FAIL: ${name} -> ${msg}`);
    }
  };

  const v1Registry = createVisualPrimitiveRegistry();
  const v2Registry = createVisualV2PrimitiveRegistry();

  // Shared library acquired sequentially across V2C3 -> V2C7
  const lib = new ProcedureLibrary(v2Registry.domainId, v2Registry.floorVersion);
  const learner = new ProcedureLearner(v2Registry, lib);

  let vl1aId = '';
  let vl1bId = '';
  let vl2aId = '';
  let vl2bId = '';

  // V2C1: Strict domain isolation and floor accounting
  await check('V2C1_domain_isolation_and_floor_separation', () => {
    const srcRoot = path.resolve(__dirname, '../src');
    for (const subdir of ['learning', 'core']) {
      const dir = path.join(srcRoot, subdir);
      for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith('.ts')) continue;
        const text = fs.readFileSync(path.join(dir, file), 'utf8');
        assert.strictEqual(
          /from\s+['"][^'"]*(\/vision\/|\/domains\/)/.test(text),
          false,
          `${subdir}/${file} must not import vision or domain modules`,
        );
      }
    }
    assert.strictEqual(v1Registry.floorVersion, VISUAL_FLOOR_VERSION);
    assert.strictEqual(VISUAL_PRIMITIVE_OPS.length, 23);
    assert.strictEqual(v2Registry.floorVersion, VISUAL_V2_FLOOR_VERSION);
    assert.strictEqual(VISUAL_V2_EXTRA_OPS.length, 7);
    assert.strictEqual(VISUAL_V2_PRIMITIVE_OPS.length, 30);
  });

  // V2C2: vl2-floor-v1 primitive safety & AST type/arity enforcement
  await check('V2C2_vl2_primitive_safety_and_ast_typechecking', () => {
    const emptyLib = new ProcedureLibrary(v2Registry.domainId, v2Registry.floorVersion);

    // div by zero -> RUNTIME_ERROR
    const divZero = executeProcedure(
      {
        kind: 'prim',
        op: 'div',
        type: 'num',
        args: [
          { kind: 'const', value: 10, type: 'num' },
          { kind: 'const', value: 0, type: 'num' },
        ],
      },
      [],
      { observation: null, query: null },
      emptyLib,
      v2Registry,
    );
    assert.strictEqual(divZero.ok, false);
    assert.strictEqual(divZero.errorCode, 'RUNTIME_ERROR');

    // bounds_min_x(null_bounds()) -> RUNTIME_ERROR
    const nullAccess = executeProcedure(
      {
        kind: 'prim',
        op: 'bounds_min_x',
        type: 'num',
        args: [{ kind: 'prim', op: 'null_bounds', type: 'option<bounds>', args: [] }],
      },
      [],
      { observation: null, query: null },
      emptyLib,
      v2Registry,
    );
    assert.strictEqual(nullAccess.ok, false);
    assert.strictEqual(nullAccess.errorCode, 'RUNTIME_ERROR');

    // bounds_is_null(null_bounds()) -> true
    const isNullOk = executeProcedure(
      {
        kind: 'prim',
        op: 'bounds_is_null',
        type: 'bool',
        args: [{ kind: 'prim', op: 'null_bounds', type: 'option<bounds>', args: [] }],
      },
      [],
      { observation: null, query: null },
      emptyLib,
      v2Registry,
    );
    assert.strictEqual(isNullOk.ok, true);
    assert.strictEqual(isNullOk.value, true);

    // mul(true, 2) -> TYPE_ERROR before primitive runs
    const badMul = executeProcedure(
      {
        kind: 'prim',
        op: 'mul',
        type: 'num',
        args: [
          { kind: 'const', value: true, type: 'bool' },
          { kind: 'const', value: 2, type: 'num' },
        ],
      },
      [],
      { observation: null, query: null },
      emptyLib,
      v2Registry,
    );
    assert.strictEqual(badMul.ok, false);
    assert.strictEqual(badMul.errorCode, 'TYPE_ERROR');
    assert.strictEqual(badMul.stepsUsed, 0);

    // div(1) wrong arity -> TYPE_ERROR
    const badArity = executeProcedure(
      {
        kind: 'prim',
        op: 'div',
        type: 'num',
        args: [{ kind: 'const', value: 1, type: 'num' }],
      },
      [],
      { observation: null, query: null },
      emptyLib,
      v2Registry,
    );
    assert.strictEqual(badArity.ok, false);
    assert.strictEqual(badArity.errorCode, 'TYPE_ERROR');
    assert.strictEqual(badArity.stepsUsed, 0);
  });

  // V2C3: Acquire VL1a & VL1b, then verify prerequisite control (VL2b fails without VL2a)
  await check('V2C3_prereq_control_vl2b_fails_without_vl2a', () => {
    const mOut = learner.learnProcedure({
      lessonId: 'VL1a_dark_mark_mask',
      procedureName: 'select_dark_mark_pixels',
      idPrefix: 'VL1_MASK',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'list<coord>',
      trainingExamples: buildMaskTrainingExamples(VL1_DARK_TEACHING_SPECS),
      evaluateOutput: evaluateCoordMaskOutput,
    });
    assert.strictEqual(mOut.status, 'ACQUIRED');
    assert.ok(mOut.procedure);
    vl1aId = mOut.procedure!.id;

    const bOut = learner.learnProcedure({
      lessonId: 'VL1b_dark_mark_bounds',
      procedureName: 'dark_mark_tight_bounds',
      idPrefix: 'VL1_BOUNDS',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'option<bounds>',
      trainingExamples: buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS),
      evaluateOutput: evaluateBoundsOutput,
    });
    assert.strictEqual(bOut.status, 'ACQUIRED');
    assert.ok(bOut.procedure);
    assert.deepStrictEqual(bOut.procedure!.dependencyIds, [vl1aId]);
    vl1bId = bOut.procedure!.id;

    // Attempt VL2b without VL2a -> must NOT acquire on contrasting teaching set
    const prereq = learner.learnProcedure({
      lessonId: 'VL2b_prereq_without_vl2a',
      procedureName: 'is_filled_without_occupancy',
      idPrefix: 'VL2_FAIL',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'bool',
      trainingExamples: buildFilledRectTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
      evaluateOutput: evaluateBooleanOutput,
      limits: { maxCandidates: 2500, maxWallMs: 5000 },
    });
    assert.strictEqual(prereq.status, 'NO_VALID_CANDIDATE');
    assert.strictEqual(prereq.procedure, undefined);
    assert.strictEqual(lib.getAllProcedures().length, 2);
  });

  // V2C4: Acquire VL2a occupancy descriptor consuming BOTH VL1a & VL1b
  await check('V2C4_acquire_vl2a_occupancy_consuming_both_vl1_procs', () => {
    const out = learner.learnProcedure({
      lessonId: 'VL2a_bounding_box_occupancy',
      procedureName: 'dark_mark_bbox_occupancy',
      idPrefix: 'VL2_OCCUPANCY',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'num',
      trainingExamples: buildOccupancyTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
      evaluateOutput: evaluateNumericDescriptorOutput,
    });
    assert.strictEqual(out.status, 'ACQUIRED');
    assert.ok(out.procedure);
    vl2aId = out.procedure!.id;

    assert.strictEqual(out.procedure!.status, 'empirical-pass');
    assert.strictEqual(out.procedure!.validationScope.kind, 'finite-empirical-examples');
    assert.strictEqual(out.procedure!.validationScope.passedExamples, 12);
    assert.strictEqual(out.procedure!.validationScope.totalExamples, 12);
    assert.ok(out.procedure!.dependencyIds.includes(vl1aId), 'VL2a must call VL1a');
    assert.ok(out.procedure!.dependencyIds.includes(vl1bId), 'VL2a must call VL1b');
    assert.ok(
      out.failureCluesUsed.includes('empty_input_unhandled->conditional_guard'),
      'Expected empty_input_unhandled feedback clue',
    );
    assert.ok(
      out.failureCluesUsed.includes('denominator_too_small_or_zero->increment_factors'),
      'Expected denominator_too_small_or_zero feedback clue',
    );
    assert.ok(out.alternatives.length >= 2, `Expected >= 2 valid alternatives, got ${out.alternatives.length}`);
    assert.strictEqual(
      out.candidateExecutionsUsed + out.preprocessingExecutionsUsed,
      out.executionsUsed,
    );
  });

  // V2C5: Acquire VL2b learned filled-rectangle classifier consuming VL2a
  await check('V2C5_acquire_vl2b_learned_classifier_consuming_vl2a', () => {
    const out = learner.learnProcedure({
      lessonId: 'VL2b_filled_rect_classifier',
      procedureName: 'is_filled_bounding_rect',
      idPrefix: 'VL2_IS_FILLED',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'bool',
      trainingExamples: buildFilledRectTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
      evaluateOutput: evaluateBooleanOutput,
    });
    assert.strictEqual(out.status, 'ACQUIRED');
    assert.ok(out.procedure);
    vl2bId = out.procedure!.id;

    assert.deepStrictEqual(out.procedure!.dependencyIds, [vl2aId]);
    assert.ok(out.alternatives.length >= 2, `Expected >= 2 valid boolean alternatives, got ${out.alternatives.length}`);
    assert.ok(
      out.failureCluesUsed.includes('polarity_inverted->boolean_negation'),
      'Expected polarity_inverted feedback clue',
    );
  });

  // V2C6: Strict JSON reload + floor mismatch rejection + 8/8 changed-image probes & live callTrace
  let reloadedLib!: ProcedureLibrary;
  await check('V2C6_persistence_reload_and_changed_image_probes', () => {
    const serialized = JSON.stringify(lib.exportFreeze());

    // Reject importing vl2-floor-v1 freeze into vl0-floor-v1 library
    const wrongFloorLib = new ProcedureLibrary(v1Registry.domainId, v1Registry.floorVersion);
    assert.throws(
      () => wrongFloorLib.importFreeze(JSON.parse(serialized), v1Registry),
      /floor version mismatch/i,
    );

    // Reload strictly into fresh vl2-floor-v1 library
    reloadedLib = new ProcedureLibrary(v2Registry.domainId, v2Registry.floorVersion);
    reloadedLib.importFreeze(JSON.parse(serialized), v2Registry);
    assert.strictEqual(reloadedLib.getAllProcedures().length, 4);

    // 12/12 teaching examples exact on reloaded library
    for (const spec of VL2_OCCUPANCY_TEACHING_SPECS) {
      const rendered = renderMarkScene(spec);
      const occ = executeAcquiredProcedureById(
        vl2aId,
        { observation: rendered.image, query: null },
        reloadedLib,
        v2Registry,
      );
      const fill = executeAcquiredProcedureById(
        vl2bId,
        { observation: rendered.image, query: null },
        reloadedLib,
        v2Registry,
      );
      assert.strictEqual(
        evaluateNumericDescriptorOutput(occ.value, rendered.expectedOccupancy, occ.ok, occ.errorCode)
          .exactMatch,
        true,
        `Teaching occupancy mismatch on ${spec.id}`,
      );
      assert.strictEqual(
        evaluateBooleanOutput(fill.value, rendered.expectedIsFilledRect, fill.ok, fill.errorCode)
          .exactMatch,
        true,
        `Teaching filled-rect mismatch on ${spec.id}`,
      );
    }

    // 8/8 changed-image dev probes exact with live 3-level callTrace
    for (const spec of VL2_DEV_PROBES) {
      const rendered = renderMarkScene(spec);
      const occ = executeAcquiredProcedureById(
        vl2aId,
        { observation: rendered.image, query: null },
        reloadedLib,
        v2Registry,
      );
      assert.strictEqual(occ.ok, true, `VL2a failed on ${spec.id}: ${occ.errorMessage}`);
      assert.ok(occ.calledProcIds.includes(vl1aId), `VL2a trace missing ${vl1aId}`);
      assert.ok(occ.calledProcIds.includes(vl1bId), `VL2a trace missing ${vl1bId}`);
      assert.strictEqual(
        evaluateNumericDescriptorOutput(occ.value, rendered.expectedOccupancy, occ.ok, occ.errorCode)
          .exactMatch,
        true,
        `Probe occupancy mismatch on ${spec.id}`,
      );

      const fill = executeAcquiredProcedureById(
        vl2bId,
        { observation: rendered.image, query: null },
        reloadedLib,
        v2Registry,
      );
      assert.strictEqual(fill.ok, true, `VL2b failed on ${spec.id}: ${fill.errorMessage}`);
      assert.ok(fill.calledProcIds.includes(vl2aId), `VL2b trace missing ${vl2aId}`);
      assert.ok(fill.calledProcIds.includes(vl1bId), `VL2b trace missing ${vl1bId}`);
      assert.ok(fill.calledProcIds.includes(vl1aId), `VL2b trace missing ${vl1aId}`);
      assert.strictEqual(
        evaluateBooleanOutput(fill.value, rendered.expectedIsFilledRect, fill.ok, fill.errorCode)
          .exactMatch,
        true,
        `Probe filled-rect mismatch on ${spec.id}`,
      );
    }
  });

  // V2C7: Multi-layer causal dependency removal & restoration (learning OFF)
  await check('V2C7_multilayer_removal_restoration_learning_off', () => {
    const countExact = (procId: string, mode: 'bounds' | 'occ' | 'fill'): number => {
      let okCount = 0;
      for (const spec of VL2_DEV_PROBES) {
        const rendered = renderMarkScene(spec);
        const r = executeAcquiredProcedureById(
          procId,
          { observation: rendered.image, query: null },
          reloadedLib,
          v2Registry,
        );
        if (mode === 'bounds') {
          if (evaluateBoundsOutput(r.value, rendered.expectedBounds, r.ok, r.errorCode).exactMatch) {
            okCount++;
          }
        } else if (mode === 'occ') {
          if (
            evaluateNumericDescriptorOutput(r.value, rendered.expectedOccupancy, r.ok, r.errorCode)
              .exactMatch
          ) {
            okCount++;
          }
        } else {
          if (
            evaluateBooleanOutput(r.value, rendered.expectedIsFilledRect, r.ok, r.errorCode)
              .exactMatch
          ) {
            okCount++;
          }
        }
      }
      return okCount;
    };

    // Disable VL2a -> VL2b drops 8->0, VL1b stays 8/8; restore -> VL2b 8/8
    reloadedLib.setLifecycleState(vl2aId, 'disabled');
    assert.strictEqual(countExact(vl2bId, 'fill'), 0);
    assert.strictEqual(countExact(vl1bId, 'bounds'), 8);
    reloadedLib.setLifecycleState(vl2aId, 'active');
    assert.strictEqual(countExact(vl2bId, 'fill'), 8);

    // Disable VL1b -> VL2a and VL2b both drop 8->0; restore -> both 8/8
    reloadedLib.setLifecycleState(vl1bId, 'disabled');
    assert.strictEqual(countExact(vl2aId, 'occ'), 0);
    assert.strictEqual(countExact(vl2bId, 'fill'), 0);
    reloadedLib.setLifecycleState(vl1bId, 'active');
    assert.strictEqual(countExact(vl2aId, 'occ'), 8);
    assert.strictEqual(countExact(vl2bId, 'fill'), 8);

    // Disable VL1a -> VL1b, VL2a, VL2b all drop 8->0; restore -> all 8/8
    reloadedLib.setLifecycleState(vl1aId, 'disabled');
    assert.strictEqual(countExact(vl1bId, 'bounds'), 0);
    assert.strictEqual(countExact(vl2aId, 'occ'), 0);
    assert.strictEqual(countExact(vl2bId, 'fill'), 0);
    reloadedLib.setLifecycleState(vl1aId, 'active');
    assert.strictEqual(countExact(vl1bId, 'bounds'), 8);
    assert.strictEqual(countExact(vl2aId, 'occ'), 8);
    assert.strictEqual(countExact(vl2bId, 'fill'), 8);
  });

  // V2C8: Exact F1 execution accounting & cooperative stops on Pattern 3a & 3b
  await check('V2C8_f1_exact_execution_accounting_and_cooperative_stops', () => {
    let observedExecs = 0;
    const origExec = interpreterMod.executeProcedure;
    (interpreterMod as any).executeProcedure = (...args: any[]) => {
      observedExecs++;
      return (origExec as any)(...args);
    };

    try {
      // Fresh library with VL1a + VL1b active
      const freshLib = new ProcedureLibrary(v2Registry.domainId, v2Registry.floorVersion);
      const freshLearner = new ProcedureLearner(v2Registry, freshLib);
      assert.strictEqual(
        freshLearner.learnProcedure({
          lessonId: 'f1_vl1a',
          procedureName: 'mask',
          idPrefix: 'F1_M',
          params: [{ name: 'img', type: 'image' }],
          targetReturnType: 'list<coord>',
          trainingExamples: buildMaskTrainingExamples(VL1_DARK_TEACHING_SPECS),
          evaluateOutput: evaluateCoordMaskOutput,
        }).status,
        'ACQUIRED',
      );
      assert.strictEqual(
        freshLearner.learnProcedure({
          lessonId: 'f1_vl1b',
          procedureName: 'bounds',
          idPrefix: 'F1_B',
          params: [{ name: 'img', type: 'image' }],
          targetReturnType: 'option<bounds>',
          trainingExamples: buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS),
          evaluateOutput: evaluateBoundsOutput,
        }).status,
        'ACQUIRED',
      );

      const occReq = {
        lessonId: 'f1_vl2a',
        procedureName: 'occ',
        idPrefix: 'F1_OCC',
        params: [{ name: 'img', type: 'image' }],
        targetReturnType: 'num',
        trainingExamples: buildOccupancyTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
        evaluateOutput: evaluateNumericDescriptorOutput,
      };

      // 1. VL2a full run: reported === observed, preprocessing > 0
      observedExecs = 0;
      const vl2aRes = freshLearner.learnProcedure(occReq);
      assert.strictEqual(vl2aRes.status, 'ACQUIRED');
      assert.ok(vl2aRes.preprocessingExecutionsUsed > 0);
      assert.strictEqual(
        vl2aRes.candidateExecutionsUsed + vl2aRes.preprocessingExecutionsUsed,
        vl2aRes.executionsUsed,
      );
      assert.strictEqual(
        vl2aRes.executionsUsed,
        observedExecs,
        `VL2a omitted executions: reported=${vl2aRes.executionsUsed} vs observed=${observedExecs}`,
      );

      // 2. VL2b full run: reported === observed
      observedExecs = 0;
      const vl2bRes = freshLearner.learnProcedure({
        lessonId: 'f1_vl2b',
        procedureName: 'filled',
        idPrefix: 'F1_FILL',
        params: [{ name: 'img', type: 'image' }],
        targetReturnType: 'bool',
        trainingExamples: buildFilledRectTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
        evaluateOutput: evaluateBooleanOutput,
      });
      assert.strictEqual(vl2bRes.status, 'ACQUIRED');
      assert.strictEqual(
        vl2bRes.candidateExecutionsUsed + vl2bRes.preprocessingExecutionsUsed,
        vl2bRes.executionsUsed,
      );
      assert.strictEqual(
        vl2bRes.executionsUsed,
        observedExecs,
        `VL2b omitted executions: reported=${vl2bRes.executionsUsed} vs observed=${observedExecs}`,
      );

      // 3. maxCandidates = 1 stops cleanly with 0 preprocessing executions beyond candidate 1
      //    (disable F1_OCC & F1_FILL first so VL2a must be synthesized fresh from VL1a+VL1b)
      freshLib.setLifecycleState(vl2aRes.procedure!.id, 'disabled');
      freshLib.setLifecycleState(vl2bRes.procedure!.id, 'disabled');
      observedExecs = 0;
      const capRes = freshLearner.learnProcedure({
        ...occReq,
        limits: { maxCandidates: 1, maxWallMs: 15_000 },
      });
      assert.strictEqual(capRes.status, 'SEARCH_EXHAUSTED');
      assert.strictEqual(capRes.candidatesEvaluated, 1);
      assert.strictEqual(capRes.preprocessingExecutionsUsed, 0);
      assert.strictEqual(capRes.executionsUsed, 12);
      assert.strictEqual(observedExecs, 12);

      // 4. Synthetic clock timeout mid-preprocessing stops immediately with 0 extra execs
      const realNow = Date.now;
      observedExecs = 0;
      Date.now = () => (observedExecs >= 150 ? 500 : 0);
      let timeoutRes;
      try {
        timeoutRes = freshLearner.learnProcedure({
          ...occReq,
          limits: { maxCandidates: 25_000, maxWallMs: 100 },
        });
      } finally {
        Date.now = realNow;
      }
      assert.strictEqual(timeoutRes.status, 'TIMEOUT');
      assert.strictEqual(timeoutRes.executionsUsed, 150);
      assert.strictEqual(observedExecs, 150);
    } finally {
      (interpreterMod as any).executeProcedure = origExec;
    }
  });

  // V2C9: Honest failure probes + F3 occupied-output-directory refusal
  await check('V2C9_honest_failure_probes_and_f3_occupied_dir_refusal', () => {
    // 1. Light-on-dark filled rect fails honestly
    const lodSpec = VL2_HONEST_FAILURE_PROBES[0];
    const lodRendered = renderMarkScene(lodSpec);
    const lodOcc = executeAcquiredProcedureById(
      vl2aId,
      { observation: lodRendered.image, query: null },
      reloadedLib,
      v2Registry,
    );
    const lodFill = executeAcquiredProcedureById(
      vl2bId,
      { observation: lodRendered.image, query: null },
      reloadedLib,
      v2Registry,
    );
    assert.strictEqual(lodOcc.ok, true);
    assert.strictEqual(
      evaluateNumericDescriptorOutput(lodOcc.value, lodRendered.expectedOccupancy, lodOcc.ok)
        .exactMatch,
      false,
      'Contrast-reversed filled rect should honestly fail dark-mark occupancy',
    );
    assert.strictEqual(lodFill.value, false);

    // 2. Speckled rect exposes global-bounds noise fragility (< 0.5 occupancy despite 6x6 main rect)
    const speckSpec = VL2_HONEST_FAILURE_PROBES[1];
    const speckRendered = renderMarkScene(speckSpec);
    const speckOcc = executeAcquiredProcedureById(
      vl2aId,
      { observation: speckRendered.image, query: null },
      reloadedLib,
      v2Registry,
    );
    assert.strictEqual(speckOcc.ok, true);
    assert.ok((speckOcc.value as number) < 0.5, 'Single detached speckle must drop global occupancy below 0.5');

    // 3. Uneven-gradient filled rect fails honestly
    const gradSpec = VL2_HONEST_FAILURE_PROBES[2];
    const gradRendered = renderMarkScene(gradSpec);
    const gradFill = executeAcquiredProcedureById(
      vl2bId,
      { observation: gradRendered.image, query: null },
      reloadedLib,
      v2Registry,
    );
    assert.strictEqual(gradFill.ok, true);
    assert.strictEqual(gradFill.value, false, 'Uneven gradient filled rect should honestly fail global-threshold VL1/VL2');

    // 4. F3 occupied output directory refusal before writing
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-vl2-occupied-'));
    try {
      const sentinel = path.join(tmpDir, 'sentinel.txt');
      fs.writeFileSync(sentinel, 'preserve-me', 'utf8');
      assert.throws(
        () => runVisualCurriculumVl2Demo(tmpDir),
        (err: unknown) => err instanceof OccupiedOutputDirError,
      );
      assert.deepStrictEqual(fs.readdirSync(tmpDir), ['sentinel.txt']);
      assert.strictEqual(fs.readFileSync(sentinel, 'utf8'), 'preserve-me');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  const passed = results.filter((r) => r.pass).length;
  console.log(`\nSummary: ${passed}/${results.length} VL2 visual curriculum checks passed.`);
  if (passed !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
