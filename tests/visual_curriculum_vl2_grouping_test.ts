/**
 * Focused Verification Suite for VL2c Foreground Grouping & VL2d Per-Group Use
 * (`tests/visual_curriculum_vl2_grouping_test.ts`).
 *
 * Verifies:
 *   VG1: Domain isolation (0 vision/domain imports in src/learning & src/core)
 *        and floor preservation (vl0-floor-v1=23, vl2-floor-v1=30, vl2-group-floor-v1=39).
 *   VG2: vl2-group-floor-v1 primitive safety, coords_to_mask_image coordinate/intensity
 *        preservation, and strict AST typechecking before execution.
 *   VG3: Order- and name-independent partition evaluator correctness (disjointness,
 *        non-emptiness, permutation invariance, over/under-merge tagging).
 *   VG4: Prerequisite controls (VL2c-4 without VL2c-3; VL2d without VL2c-4) and
 *        identical-bounds/identical-count shortcut-defeater pair verification.
 *   VG5: Cumulative acquisition of VL2c-1..VL2c-4 and learned VL2d, verifying
 *        dependency links, alternatives (incl. L1 & L2^2), and empirical status.
 *   VG6: Strict JSON freeze reload (rejecting floor mismatch) + 13/13 VL2c teaching +
 *        8/8 VL2d teaching + 8/8 changed-image probes with full 8-procedure live callTrace.
 *   VG7: 4-layer causal dependency removal & restoration with learning OFF
 *        (VL2_ADJ, VL2_GROUP, VL2_IS_FILLED, VL1_MASK).
 *   VG8: Exact F1 execution spy (`reported === observed`, 0 omitted execs) across
 *        VL2c-1, VL2c-3, VL2c-4, VL2d + cooperative maxCandidates=1 & TIMEOUT stops.
 *   VG9: Honest failure/limitation probes (contrast-reversed 8x8, touching rect+bar,
 *        dense 180px STEP_BUDGET_EXCEEDED) and F3 occupied-output-dir refusal.
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as interpreterMod from '../src/learning/procedureInterpreter';
import {
  DEFAULT_EXECUTION_BUDGET,
  ProcedureLibrary,
  executeAcquiredProcedureById,
  executeProcedure,
} from '../src/learning/procedureInterpreter';
import { ProcedureLearner } from '../src/learning/procedureLearner';
import {
  GrayscaleImage,
  VISUAL_FLOOR_VERSION,
  VISUAL_PRIMITIVE_OPS,
  VISUAL_V2_FLOOR_VERSION,
  VISUAL_V2_GROUP_EXTRA_OPS,
  VISUAL_V2_GROUP_FLOOR_VERSION,
  VISUAL_V2_GROUP_PRIMITIVE_OPS,
  VISUAL_V2_PRIMITIVE_OPS,
  createVisualPrimitiveRegistry,
  createVisualV2GroupPrimitiveRegistry,
  createVisualV2PrimitiveRegistry,
  evaluateBooleanOutput,
  evaluateBoundsOutput,
  evaluateCoordMaskOutput,
  evaluateCoordPartitionOutput,
  evaluateNumericDescriptorOutput,
} from '../src/vision/learning/visualPrimitives';
import {
  VL1_DARK_TEACHING_SPECS,
  VL2CD_DEV_PROBES,
  VL2CD_HONEST_FAILURE_PROBES,
  VL2C_ADJ_TEACHING_EXAMPLES,
  VL2C_GROUP_TEACHING_SPECS,
  VL2C_MERGE_STEP_TEACHING_EXAMPLES,
  VL2C_TOUCHES_GROUP_TEACHING_EXAMPLES,
  VL2D_FILLED_GROUPS_TEACHING_SPECS,
  VL2_OCCUPANCY_TEACHING_SPECS,
  buildBoundsTrainingExamples,
  buildFilledGroupsTrainingExamples,
  buildFilledRectTrainingExamples,
  buildGroupTrainingExamples,
  buildMaskTrainingExamples,
  buildOccupancyTrainingExamples,
  renderMultiMarkScene,
} from '../src/vision/learning/visualCurriculum';
import { OccupiedOutputDirError } from '../scripts/visual_curriculum_demo';
import { runVisualCurriculumVl2GroupingDemo } from '../scripts/visual_curriculum_vl2_grouping_demo';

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

  const v1Reg = createVisualPrimitiveRegistry();
  const v2Reg = createVisualV2PrimitiveRegistry();
  const grpReg = createVisualV2GroupPrimitiveRegistry();

  const lib = new ProcedureLibrary(grpReg.domainId, grpReg.floorVersion);
  const learner = new ProcedureLearner(grpReg, lib);

  let vl1aId = '';
  let vl1bId = '';
  let vl2aId = '';
  let vl2bId = '';
  let vl2c1Id = '';
  let vl2c2Id = '';
  let vl2c3Id = '';
  let vl2c4Id = '';
  let vl2dId = '';

  // VG1: Domain isolation & floor preservation
  await check('VG1_domain_isolation_and_floor_preservation', () => {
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
    assert.strictEqual(v1Reg.floorVersion, VISUAL_FLOOR_VERSION);
    assert.strictEqual(VISUAL_PRIMITIVE_OPS.length, 23);
    assert.strictEqual(v2Reg.floorVersion, VISUAL_V2_FLOOR_VERSION);
    assert.strictEqual(VISUAL_V2_PRIMITIVE_OPS.length, 30);
    assert.strictEqual(grpReg.floorVersion, VISUAL_V2_GROUP_FLOOR_VERSION);
    assert.strictEqual(VISUAL_V2_GROUP_EXTRA_OPS.length, 9);
    assert.strictEqual(VISUAL_V2_GROUP_PRIMITIVE_OPS.length, 39);
  });

  // VG2: Primitive safety, coords_to_mask_image adapter fidelity & AST typechecking
  await check('VG2_primitive_safety_and_adapter_preservation', () => {
    const emptyLib = new ProcedureLibrary(grpReg.domainId, grpReg.floorVersion);

    // abs(-7) === 7
    const absOk = executeProcedure(
      { kind: 'prim', op: 'abs', type: 'num', args: [{ kind: 'const', value: -7, type: 'num' }] },
      [],
      { observation: null, query: null },
      emptyLib,
      grpReg,
    );
    assert.strictEqual(absOk.ok, true);
    assert.strictEqual(absOk.value, 7);

    // abs(true) -> TYPE_ERROR before execution
    const absBad = executeProcedure(
      { kind: 'prim', op: 'abs', type: 'num', args: [{ kind: 'const', value: true, type: 'bool' }] },
      [],
      { observation: null, query: null },
      emptyLib,
      grpReg,
    );
    assert.strictEqual(absBad.ok, false);
    assert.strictEqual(absBad.errorCode, 'TYPE_ERROR');
    assert.strictEqual(absBad.stepsUsed, 0);

    // coords_to_mask_image preserves dimensions, (x, y) coords, and pixel intensities
    const scene = renderMultiMarkScene(VL2D_FILLED_GROUPS_TEACHING_SPECS[0]);
    const adapterRes = executeProcedure(
      {
        kind: 'prim',
        op: 'coords_to_mask_image',
        type: 'image',
        args: [
          { kind: 'param', name: 'img', type: 'image' },
          { kind: 'param', name: 'coords', type: 'list<coord>' },
        ],
      },
      [
        { name: 'img', type: 'image' },
        { name: 'coords', type: 'list<coord>' },
      ],
      { observation: scene.image, query: scene.expectedGroups[0] },
      emptyLib,
      grpReg,
    );
    assert.strictEqual(adapterRes.ok, true);
    const outImg = adapterRes.value as GrayscaleImage;
    assert.strictEqual(outImg.width, scene.image.width);
    assert.strictEqual(outImg.height, scene.image.height);
    for (const c of scene.expectedGroups[0]) {
      assert.strictEqual(
        outImg.pixels[c.y * outImg.width + c.x],
        scene.image.pixels[c.y * scene.image.width + c.x],
      );
    }
    for (const c of scene.expectedGroups[1]) {
      assert.strictEqual(outImg.pixels[c.y * outImg.width + c.x], 255);
    }

    // Out-of-bounds coord throws RUNTIME_ERROR
    const oobRes = executeProcedure(
      {
        kind: 'prim',
        op: 'coords_to_mask_image',
        type: 'image',
        args: [
          { kind: 'param', name: 'img', type: 'image' },
          { kind: 'param', name: 'coords', type: 'list<coord>' },
        ],
      },
      [
        { name: 'img', type: 'image' },
        { name: 'coords', type: 'list<coord>' },
      ],
      { observation: scene.image, query: [{ x: 99, y: 0 }] },
      emptyLib,
      grpReg,
    );
    assert.strictEqual(oobRes.ok, false);
    assert.strictEqual(oobRes.errorCode, 'RUNTIME_ERROR');
  });

  // VG3: Order- and name-independent partition evaluator
  await check('VG3_partition_evaluator_order_and_name_invariance', () => {
    const exp = [
      [{ x: 1, y: 1 }, { x: 2, y: 1 }],
      [{ x: 5, y: 5 }],
    ];
    // Reversed group order and reversed pixel order -> EXACT MATCH
    const permuted = [
      [{ x: 5, y: 5 }],
      [{ x: 2, y: 1 }, { x: 1, y: 1 }],
    ];
    assert.strictEqual(evaluateCoordPartitionOutput(permuted, exp, true).exactMatch, true);

    // Duplicate pixel across groups -> rejected with overlapping_groups
    const overlap = [
      [{ x: 1, y: 1 }, { x: 2, y: 1 }],
      [{ x: 2, y: 1 }, { x: 5, y: 5 }],
    ];
    const overlapEv = evaluateCoordPartitionOutput(overlap, exp, true);
    assert.strictEqual(overlapEv.exactMatch, false);
    assert.ok(overlapEv.failureTags.includes('overlapping_groups'));

    // Empty group -> rejected with empty_group_produced
    const withEmpty = [...exp, []];
    const emptyEv = evaluateCoordPartitionOutput(withEmpty, exp, true);
    assert.strictEqual(emptyEv.exactMatch, false);
    assert.ok(emptyEv.failureTags.includes('empty_group_produced'));

    // Over-merged -> rejected with over_merged
    const merged = [[{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 5, y: 5 }]];
    const mergeEv = evaluateCoordPartitionOutput(merged, exp, true);
    assert.strictEqual(mergeEv.exactMatch, false);
    assert.ok(mergeEv.failureTags.includes('over_merged'));
  });

  // VG4: Replay prior chain, verify shortcut-defeater pair, and run prerequisite controls
  await check('VG4_prerequisite_controls_and_shortcut_defeater', () => {
    // Verify shortcut-defeater scenes A & B share exact global bounds & exact pixel count (10)
    const sceneA = renderMultiMarkScene(VL2C_GROUP_TEACHING_SPECS[10]);
    const sceneB = renderMultiMarkScene(VL2C_GROUP_TEACHING_SPECS[11]);
    assert.deepStrictEqual(sceneA.expectedGlobalBounds, sceneB.expectedGlobalBounds);
    assert.strictEqual(sceneA.expectedMask.coords.length, 10);
    assert.strictEqual(sceneB.expectedMask.coords.length, 10);
    assert.strictEqual(sceneA.expectedGroups.length, 1);
    assert.strictEqual(sceneB.expectedGroups.length, 2);

    // Disclosed replay of VL1a -> VL1b -> VL2a -> VL2b on vl2-group-floor-v1
    const m = learner.learnProcedure({
      lessonId: 'VL1a',
      procedureName: 'mask',
      idPrefix: 'VL1_MASK',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'list<coord>',
      trainingExamples: buildMaskTrainingExamples(VL1_DARK_TEACHING_SPECS),
      evaluateOutput: evaluateCoordMaskOutput,
    });
    assert.strictEqual(m.status, 'ACQUIRED');
    vl1aId = m.procedure!.id;

    const b = learner.learnProcedure({
      lessonId: 'VL1b',
      procedureName: 'bounds',
      idPrefix: 'VL1_BOUNDS',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'option<bounds>',
      trainingExamples: buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS),
      evaluateOutput: evaluateBoundsOutput,
    });
    assert.strictEqual(b.status, 'ACQUIRED');
    vl1bId = b.procedure!.id;

    const o = learner.learnProcedure({
      lessonId: 'VL2a',
      procedureName: 'occupancy',
      idPrefix: 'VL2_OCCUPANCY',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'num',
      trainingExamples: buildOccupancyTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
      evaluateOutput: evaluateNumericDescriptorOutput,
    });
    assert.strictEqual(o.status, 'ACQUIRED');
    vl2aId = o.procedure!.id;

    const f = learner.learnProcedure({
      lessonId: 'VL2b',
      procedureName: 'is_filled',
      idPrefix: 'VL2_IS_FILLED',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'bool',
      trainingExamples: buildFilledRectTrainingExamples(VL2_OCCUPANCY_TEACHING_SPECS),
      evaluateOutput: evaluateBooleanOutput,
    });
    assert.strictEqual(f.status, 'ACQUIRED');
    vl2bId = f.procedure!.id;

    // Prereq 1: VL2c-4 without VL2c-3 fails
    const p1 = learner.learnProcedure({
      lessonId: 'prereq_grp',
      procedureName: 'grp_no_step',
      idPrefix: 'PREREQ_G',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'list<list<coord>>',
      trainingExamples: buildGroupTrainingExamples(VL2C_GROUP_TEACHING_SPECS),
      evaluateOutput: evaluateCoordPartitionOutput,
      limits: { maxCandidates: 500, maxWallMs: 5000 },
    });
    assert.strictEqual(p1.status, 'NO_VALID_CANDIDATE');

    // Prereq 2: VL2d without VL2c-4 fails
    const p2 = learner.learnProcedure({
      lessonId: 'prereq_vl2d',
      procedureName: 'vl2d_no_grp',
      idPrefix: 'PREREQ_FG',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'list<list<coord>>',
      trainingExamples: buildFilledGroupsTrainingExamples(VL2D_FILLED_GROUPS_TEACHING_SPECS),
      evaluateOutput: evaluateCoordPartitionOutput,
      limits: { maxCandidates: 500, maxWallMs: 5000 },
    });
    assert.strictEqual(p2.status, 'NO_VALID_CANDIDATE');
  });

  // VG5: Acquire VL2c-1..VL2c-4 and VL2d cumulatively
  await check('VG5_cumulative_vl2c_and_vl2d_acquisition', () => {
    const c1 = learner.learnProcedure({
      lessonId: 'VL2c1',
      procedureName: 'are_4_neighbors',
      idPrefix: 'VL2_ADJ',
      params: [
        { name: 'a', type: 'coord' },
        { name: 'b', type: 'coord' },
      ],
      targetReturnType: 'bool',
      trainingExamples: VL2C_ADJ_TEACHING_EXAMPLES,
      evaluateOutput: evaluateBooleanOutput,
    });
    assert.strictEqual(c1.status, 'ACQUIRED');
    vl2c1Id = c1.procedure!.id;
    assert.ok(c1.alternatives.length >= 2, 'Expected L1 and squared-Euclidean alternatives');
    assert.ok(
      c1.alternatives.some((a) => a.prettyBody.includes('abs(')) &&
        c1.alternatives.some((a) => a.prettyBody.includes('mul(')),
      'Expected both abs (L1) and mul (L2^2) 4-neighbour alternatives',
    );

    const c2 = learner.learnProcedure({
      lessonId: 'VL2c2',
      procedureName: 'coord_touches_group',
      idPrefix: 'VL2_TOUCHES',
      params: [
        { name: 'p', type: 'coord' },
        { name: 'g', type: 'list<coord>' },
      ],
      targetReturnType: 'bool',
      trainingExamples: VL2C_TOUCHES_GROUP_TEACHING_EXAMPLES,
      evaluateOutput: evaluateBooleanOutput,
    });
    assert.strictEqual(c2.status, 'ACQUIRED');
    vl2c2Id = c2.procedure!.id;
    assert.deepStrictEqual(c2.procedure!.dependencyIds, [vl2c1Id]);
    assert.ok(c2.alternatives.length >= 2);
    assert.ok(c2.failureCluesUsed.includes('polarity_inverted->boolean_negation'));

    const c3 = learner.learnProcedure({
      lessonId: 'VL2c3',
      procedureName: 'insert_coord_into_groups',
      idPrefix: 'VL2_MERGE_STEP',
      params: [
        { name: 'gs', type: 'list<list<coord>>' },
        { name: 'p', type: 'coord' },
      ],
      targetReturnType: 'list<list<coord>>',
      trainingExamples: VL2C_MERGE_STEP_TEACHING_EXAMPLES,
      evaluateOutput: evaluateCoordPartitionOutput,
    });
    assert.strictEqual(c3.status, 'ACQUIRED');
    vl2c3Id = c3.procedure!.id;
    assert.deepStrictEqual(c3.procedure!.dependencyIds, [vl2c2Id]);

    const c4 = learner.learnProcedure({
      lessonId: 'VL2c4',
      procedureName: 'group_dark_mark_4_connected',
      idPrefix: 'VL2_GROUP',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'list<list<coord>>',
      trainingExamples: buildGroupTrainingExamples(VL2C_GROUP_TEACHING_SPECS),
      evaluateOutput: evaluateCoordPartitionOutput,
    });
    assert.strictEqual(c4.status, 'ACQUIRED');
    vl2c4Id = c4.procedure!.id;
    assert.ok(c4.procedure!.dependencyIds.includes(vl1aId));
    assert.ok(c4.procedure!.dependencyIds.includes(vl2c3Id));

    const d = learner.learnProcedure({
      lessonId: 'VL2d',
      procedureName: 'select_filled_rect_groups',
      idPrefix: 'VL2_FILLED_GROUPS',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'list<list<coord>>',
      trainingExamples: buildFilledGroupsTrainingExamples(VL2D_FILLED_GROUPS_TEACHING_SPECS),
      evaluateOutput: evaluateCoordPartitionOutput,
    });
    assert.strictEqual(d.status, 'ACQUIRED');
    vl2dId = d.procedure!.id;
    assert.ok(d.procedure!.dependencyIds.includes(vl2c4Id));
    assert.ok(d.procedure!.dependencyIds.includes(vl2bId));
    assert.ok(d.alternatives.length >= 2, 'Expected both VL2b and VL2a-based alternatives');
  });

  // VG6: Strict reload + changed-image probes + full 8-procedure live callTrace
  let reloadedLib!: ProcedureLibrary;
  await check('VG6_strict_reload_and_changed_image_probes_with_live_call_trace', () => {
    const freezeStr = JSON.stringify(lib.exportFreeze());

    // Reject importing vl2-group-floor-v1 freeze into vl2-floor-v1 library
    const wrongLib = new ProcedureLibrary(v2Reg.domainId, v2Reg.floorVersion);
    assert.throws(
      () => wrongLib.importFreeze(JSON.parse(freezeStr), v2Reg),
      /floor version mismatch/i,
    );

    reloadedLib = new ProcedureLibrary(grpReg.domainId, grpReg.floorVersion);
    reloadedLib.importFreeze(JSON.parse(freezeStr), grpReg);
    assert.strictEqual(reloadedLib.getAllProcedures().length, 9);

    for (const spec of VL2C_GROUP_TEACHING_SPECS) {
      const rendered = renderMultiMarkScene(spec);
      const r = executeAcquiredProcedureById(
        vl2c4Id,
        { observation: rendered.image, query: null },
        reloadedLib,
        grpReg,
      );
      assert.strictEqual(
        evaluateCoordPartitionOutput(r.value, rendered.expectedGroups, r.ok, r.errorCode).exactMatch,
        true,
        `VL2c teaching mismatch on ${spec.id}`,
      );
    }

    for (const spec of VL2D_FILLED_GROUPS_TEACHING_SPECS) {
      const rendered = renderMultiMarkScene(spec);
      const r = executeAcquiredProcedureById(
        vl2dId,
        { observation: rendered.image, query: null },
        reloadedLib,
        grpReg,
      );
      assert.strictEqual(
        evaluateCoordPartitionOutput(r.value, rendered.expectedFilledGroups, r.ok, r.errorCode)
          .exactMatch,
        true,
        `VL2d teaching mismatch on ${spec.id}`,
      );
    }

    for (const spec of VL2CD_DEV_PROBES) {
      const rendered = renderMultiMarkScene(spec);
      const grp = executeAcquiredProcedureById(
        vl2c4Id,
        { observation: rendered.image, query: null },
        reloadedLib,
        grpReg,
      );
      assert.strictEqual(
        evaluateCoordPartitionOutput(grp.value, rendered.expectedGroups, grp.ok, grp.errorCode)
          .exactMatch,
        true,
        `Probe grouping mismatch on ${spec.id}`,
      );

      const fill = executeAcquiredProcedureById(
        vl2dId,
        { observation: rendered.image, query: null },
        reloadedLib,
        grpReg,
      );
      assert.strictEqual(
        evaluateCoordPartitionOutput(
          fill.value,
          rendered.expectedFilledGroups,
          fill.ok,
          fill.errorCode,
        ).exactMatch,
        true,
        `Probe filled-group mismatch on ${spec.id}`,
      );

      // On multi-mark non-empty probes, verify ALL 8 retained downstream procedures executed live!
      if (rendered.expectedGroups.length >= 2) {
        for (const expectedId of [
          vl2c4Id,
          vl2c3Id,
          vl2c2Id,
          vl2c1Id,
          vl2bId,
          vl2aId,
          vl1bId,
          vl1aId,
        ]) {
          assert.ok(
            fill.calledProcIds.includes(expectedId),
            `Live callTrace on ${spec.id} missing ${expectedId}: got [${fill.calledProcIds.join(', ')}]`,
          );
        }
      }
    }
  });

  // VG7: 4-layer causal dependency removal & restoration (learning OFF)
  await check('VG7_four_layer_causal_removal_restoration_learning_off', () => {
    const countExact = (procId: string, mode: 'group' | 'filled'): number => {
      let passed = 0;
      for (const spec of VL2CD_DEV_PROBES) {
        const rendered = renderMultiMarkScene(spec);
        const r = executeAcquiredProcedureById(
          procId,
          { observation: rendered.image, query: null },
          reloadedLib,
          grpReg,
        );
        const exp = mode === 'group' ? rendered.expectedGroups : rendered.expectedFilledGroups;
        if (evaluateCoordPartitionOutput(r.value, exp, r.ok, r.errorCode).exactMatch) passed++;
      }
      return passed;
    };

    // Disable VL2_ADJ -> breaks BOTH VL2_GROUP and VL2_FILLED_GROUPS
    reloadedLib.setLifecycleState(vl2c1Id, 'disabled');
    assert.strictEqual(countExact(vl2c4Id, 'group'), 0);
    assert.strictEqual(countExact(vl2dId, 'filled'), 0);
    reloadedLib.setLifecycleState(vl2c1Id, 'active');
    assert.strictEqual(countExact(vl2c4Id, 'group'), 8);
    assert.strictEqual(countExact(vl2dId, 'filled'), 8);

    // Disable VL2_GROUP -> breaks VL2_FILLED_GROUPS
    reloadedLib.setLifecycleState(vl2c4Id, 'disabled');
    assert.strictEqual(countExact(vl2dId, 'filled'), 0);
    reloadedLib.setLifecycleState(vl2c4Id, 'active');
    assert.strictEqual(countExact(vl2dId, 'filled'), 8);

    // Disable VL2_IS_FILLED -> breaks VL2_FILLED_GROUPS while VL2_GROUP stays 8/8
    reloadedLib.setLifecycleState(vl2bId, 'disabled');
    assert.strictEqual(countExact(vl2dId, 'filled'), 0);
    assert.strictEqual(countExact(vl2c4Id, 'group'), 8);
    reloadedLib.setLifecycleState(vl2bId, 'active');
    assert.strictEqual(countExact(vl2dId, 'filled'), 8);

    // Disable VL1_MASK -> breaks BOTH VL2_GROUP and VL2_FILLED_GROUPS
    reloadedLib.setLifecycleState(vl1aId, 'disabled');
    assert.strictEqual(countExact(vl2c4Id, 'group'), 0);
    assert.strictEqual(countExact(vl2dId, 'filled'), 0);
    reloadedLib.setLifecycleState(vl1aId, 'active');
    assert.strictEqual(countExact(vl2c4Id, 'group'), 8);
    assert.strictEqual(countExact(vl2dId, 'filled'), 8);
  });

  // VG8: Exact F1 execution accounting spy & cooperative stops across new search routes
  await check('VG8_f1_exact_execution_accounting_and_cooperative_stops', () => {
    let observedExecs = 0;
    const origExec = interpreterMod.executeProcedure;
    (interpreterMod as any).executeProcedure = (...args: any[]) => {
      observedExecs++;
      return (origExec as any)(...args);
    };

    try {
      const spyLib = new ProcedureLibrary(grpReg.domainId, grpReg.floorVersion);
      const spyLearner = new ProcedureLearner(grpReg, spyLib);

      // 1. VL2c-1 (Depth-2/3 scalar preprocessing + bool comparisons): reported === observed
      observedExecs = 0;
      const r1 = spyLearner.learnProcedure({
        lessonId: 'spy_adj',
        procedureName: 'adj',
        idPrefix: 'S_ADJ',
        params: [
          { name: 'a', type: 'coord' },
          { name: 'b', type: 'coord' },
        ],
        targetReturnType: 'bool',
        trainingExamples: VL2C_ADJ_TEACHING_EXAMPLES,
        evaluateOutput: evaluateBooleanOutput,
      });
      assert.strictEqual(r1.status, 'ACQUIRED');
      assert.ok(r1.preprocessingExecutionsUsed > 0);
      assert.strictEqual(r1.candidateExecutionsUsed + r1.preprocessingExecutionsUsed, r1.executionsUsed);
      assert.strictEqual(r1.executionsUsed, observedExecs);

      // 2. VL2c-2 (retained 2-arg bool filter in Pattern 3b): reported === observed
      observedExecs = 0;
      const r2 = spyLearner.learnProcedure({
        lessonId: 'spy_touches',
        procedureName: 'touches',
        idPrefix: 'S_TOUCH',
        params: [
          { name: 'p', type: 'coord' },
          { name: 'g', type: 'list<coord>' },
        ],
        targetReturnType: 'bool',
        trainingExamples: VL2C_TOUCHES_GROUP_TEACHING_EXAMPLES,
        evaluateOutput: evaluateBooleanOutput,
      });
      assert.strictEqual(r2.status, 'ACQUIRED');
      assert.strictEqual(r2.executionsUsed, observedExecs);

      // 3. VL2c-3 (generic Depth 0..4 bottom-up preprocessing + candidate): reported === observed
      observedExecs = 0;
      const r3 = spyLearner.learnProcedure({
        lessonId: 'spy_merge',
        procedureName: 'merge',
        idPrefix: 'S_MERGE',
        params: [
          { name: 'gs', type: 'list<list<coord>>' },
          { name: 'p', type: 'coord' },
        ],
        targetReturnType: 'list<list<coord>>',
        trainingExamples: VL2C_MERGE_STEP_TEACHING_EXAMPLES,
        evaluateOutput: evaluateCoordPartitionOutput,
      });
      assert.strictEqual(r3.status, 'ACQUIRED');
      assert.ok(r3.preprocessingExecutionsUsed > 0);
      assert.strictEqual(r3.candidateExecutionsUsed + r3.preprocessingExecutionsUsed, r3.executionsUsed);
      assert.strictEqual(r3.executionsUsed, observedExecs);

      // 4. Cooperative maxCandidates=1 stop on VL2c-3 (disable S_MERGE first)
      spyLib.setLifecycleState(r3.procedure!.id, 'disabled');
      observedExecs = 0;
      const capStop = spyLearner.learnProcedure({
        lessonId: 'spy_cap',
        procedureName: 'merge_cap',
        idPrefix: 'S_CAP',
        params: [
          { name: 'gs', type: 'list<list<coord>>' },
          { name: 'p', type: 'coord' },
        ],
        targetReturnType: 'list<list<coord>>',
        trainingExamples: VL2C_MERGE_STEP_TEACHING_EXAMPLES,
        evaluateOutput: evaluateCoordPartitionOutput,
        limits: { maxCandidates: 1, maxWallMs: 15_000 },
      });
      assert.strictEqual(capStop.status, 'SEARCH_EXHAUSTED');
      assert.strictEqual(capStop.candidatesEvaluated, 1);
      assert.strictEqual(capStop.preprocessingExecutionsUsed, 0);
      assert.strictEqual(capStop.executionsUsed, VL2C_MERGE_STEP_TEACHING_EXAMPLES.length);
      assert.strictEqual(observedExecs, VL2C_MERGE_STEP_TEACHING_EXAMPLES.length);

      // 5. Cooperative synthetic-clock TIMEOUT mid-preprocessing on VL2c-3
      const realNow = Date.now;
      observedExecs = 0;
      Date.now = () => (observedExecs >= 50 ? 500 : 0);
      let timedOut;
      try {
        timedOut = spyLearner.learnProcedure({
          lessonId: 'spy_timeout',
          procedureName: 'merge_timeout',
          idPrefix: 'S_TO',
          params: [
            { name: 'gs', type: 'list<list<coord>>' },
            { name: 'p', type: 'coord' },
          ],
          targetReturnType: 'list<list<coord>>',
          trainingExamples: VL2C_MERGE_STEP_TEACHING_SPECS_ALIAS(),
          evaluateOutput: evaluateCoordPartitionOutput,
          limits: { maxCandidates: 25_000, maxWallMs: 100 },
        });
      } finally {
        Date.now = realNow;
      }
      assert.strictEqual(timedOut.status, 'TIMEOUT');
      assert.strictEqual(timedOut.executionsUsed, 50);
      assert.strictEqual(observedExecs, 50);
    } finally {
      (interpreterMod as any).executeProcedure = origExec;
    }
  });

  // VG9: Honest failure/limitation probes + F3 occupied-output-directory refusal
  await check('VG9_honest_failure_probes_and_f3_occupied_dir_refusal', () => {
    // 1. 8x8 light-on-dark contrast reversal completes within budget and fails honestly
    const lod = renderMultiMarkScene(VL2CD_HONEST_FAILURE_PROBES[0]);
    const lodGrp = executeAcquiredProcedureById(
      vl2c4Id,
      { observation: lod.image, query: null },
      reloadedLib,
      grpReg,
      DEFAULT_EXECUTION_BUDGET,
    );
    assert.strictEqual(lodGrp.ok, true);
    assert.strictEqual(
      evaluateCoordPartitionOutput(lodGrp.value, lod.expectedGroups, lodGrp.ok).exactMatch,
      false,
    );

    // 2. Touching rect + bar merges into 1 4-connected group -> 0 filled rects
    const touch = renderMultiMarkScene(VL2CD_HONEST_FAILURE_PROBES[1]);
    const touchGrp = executeAcquiredProcedureById(
      vl2c4Id,
      { observation: touch.image, query: null },
      reloadedLib,
      grpReg,
      DEFAULT_EXECUTION_BUDGET,
    );
    const touchFill = executeAcquiredProcedureById(
      vl2dId,
      { observation: touch.image, query: null },
      reloadedLib,
      grpReg,
      DEFAULT_EXECUTION_BUDGET,
    );
    assert.strictEqual(touchGrp.ok, true);
    assert.strictEqual((touchGrp.value as unknown[]).length, 1);
    assert.strictEqual(touchFill.ok, true);
    assert.strictEqual((touchFill.value as unknown[]).length, 0);

    // 3. Dense 180px scene hits STEP_BUDGET_EXCEEDED cleanly (honest O(N^2) scaling limit)
    const dense = renderMultiMarkScene(VL2CD_HONEST_FAILURE_PROBES[2]);
    const denseGrp = executeAcquiredProcedureById(
      vl2c4Id,
      { observation: dense.image, query: null },
      reloadedLib,
      grpReg,
      DEFAULT_EXECUTION_BUDGET,
    );
    assert.strictEqual(denseGrp.ok, false);
    assert.strictEqual(denseGrp.errorCode, 'STEP_BUDGET_EXCEEDED');

    // 4. F3 occupied output dir refusal
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-vl2-grp-occupied-'));
    try {
      const sentinel = path.join(tmpDir, 'sentinel.txt');
      fs.writeFileSync(sentinel, 'preserve-me', 'utf8');
      assert.throws(
        () => runVisualCurriculumVl2GroupingDemo(tmpDir),
        (err: unknown) => err instanceof OccupiedOutputDirError,
      );
      assert.deepStrictEqual(fs.readdirSync(tmpDir), ['sentinel.txt']);
      assert.strictEqual(fs.readFileSync(sentinel, 'utf8'), 'preserve-me');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  const passed = results.filter((r) => r.pass).length;
  console.log(`\nSummary: ${passed}/${results.length} VL2c-VL2d grouping checks passed.`);
  if (passed !== results.length) {
    process.exit(1);
  }
}

function VL2C_MERGE_STEP_TEACHING_SPECS_ALIAS() {
  return VL2C_MERGE_STEP_TEACHING_EXAMPLES;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
