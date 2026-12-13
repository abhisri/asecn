/**
 * Focused checks for the bounded active-observation ("look again") prototype:
 *   A1: 4x downsampling induces genuine coarse margin ambiguity; 1x crops computed
 *       strictly from coarse detections resolve only the matching ambiguity type.
 *   A2: `ActiveObservationPack.verify` accepts sound rules on real pixels and
 *       rejects wrong-action and false 3D-zoom rules.
 *   A3: Shared `UniversalECN` acquires 3 viewing rules from 0, reloads via freeze,
 *       and uses fewer inspections than all 6 fixed action-order permutations.
 *   A4: Active 1x crop enables multi-step ECN inference (`OPEN` -> `ENTAILED-ECN-INFERRED`).
 *   A5: Residual uncertainty preserved when 1x pixels do not help (2px sub-margin & 3D).
 *   A6: Single-rule causal ablation on `ACTIVE-OBS_R1` degrades horizontal scenes only
 *       and restores cleanly on reactivation.
 *   A7: Transparent high-res PNG still fails with `UnsupportedTransparencyError`.
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import { UniversalECN } from '../src/core/universalEngine';
import { createSpatialGeoPack } from '../src/domains/spatialGeoPack';
import { buildSpatialFoundationFreeze } from '../src/domains/spatialFoundation';
import {
  PLANAR_COLOR_PALETTE,
  PNG_SIGNATURE,
  crc32,
  encodePngRgba,
  renderPlanarSceneToPng,
} from '../src/vision/planarSceneRenderer';
import {
  UnsupportedTransparencyError,
  decodePngRgba,
  extractPlanarObservationsFromPngBuffer,
} from '../src/vision/planarPerceptionAdapter';
import {
  createActiveObservationPack,
  cropRgbaToPng,
  downsampleRgba,
  executeInspectionAction,
  parseActiveObsTerm,
} from '../src/vision/activeObservationPack';
import { runActiveObservationEpisode } from '../src/vision/activeObservationLoop';
import { runActiveObservationDemo } from '../scripts/active_observation_demo';

interface CheckResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: CheckResult[] = [];

function check(id: string, name: string, fn: () => string): void {
  try {
    const detail = fn();
    results.push({ id, name, passed: true, detail });
    console.log(`  [PASS] ${id}: ${name} — ${detail}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, detail: msg });
    console.error(`  [FAIL] ${id}: ${name} — ${msg}`);
  }
}

async function checkAsync(id: string, name: string, fn: () => Promise<string>): Promise<void> {
  try {
    const detail = await fn();
    results.push({ id, name, passed: true, detail });
    console.log(`  [PASS] ${id}: ${name} — ${detail}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, detail: msg });
    console.error(`  [FAIL] ${id}: ${name} — ${msg}`);
  }
}

async function main(): Promise<void> {
  console.log('\n=== Active-Observation ("Look Again") Prototype Checks ===\n');

  // A1: Coarse ambiguity + physical action specialization on real rendered pixels
  check('A1', '4x downsampling ambiguity and 1x crop physical specialization', () => {
    const hiRes = renderPlanarSceneToPng({
      width: 640,
      height: 320,
      rects: [
        { id: 'box_red', x: 120, y: 100, width: 120, height: 120 },
        { id: 'box_blue', x: 246, y: 100, width: 120, height: 120 }, // 6px horizontal gap
      ],
    });
    const coarse = downsampleRgba(hiRes.rgba, hiRes.width, hiRes.height, 4);
    const coarseObs = extractPlanarObservationsFromPngBuffer(coarse.png);
    assert.strictEqual(coarseObs.certainObservations.length, 0);
    assert.strictEqual(coarseObs.uncertainObservations.length, 1);
    assert.strictEqual(coarseObs.uncertainObservations[0].kind, 'horizontal-margin');

    // Wrong actions must yield 0 newly resolved observations
    const wrongV = executeInspectionAction(hiRes.png, coarseObs, 'inspect_v_seam', 'box_red', 'box_blue');
    const wrongP = executeInspectionAction(hiRes.png, coarseObs, 'inspect_perimeter', 'box_red', 'box_blue');
    assert.strictEqual(wrongV.newlyResolvedObservations.length, 0);
    assert.strictEqual(wrongP.newlyResolvedObservations.length, 0);

    // Matching action resolves left_of(box_red, box_blue) from real 1x pixels
    const rightH = executeInspectionAction(hiRes.png, coarseObs, 'inspect_h_seam', 'box_red', 'box_blue');
    assert.deepStrictEqual(rightH.newlyResolvedObservations, ['left_of(box_red, box_blue)']);
    return `coarseUnc=horizontal-margin, vSeam=0, perimeter=0, hSeam=[${rightH.newlyResolvedObservations.join(',')}]`;
  });

  // A2: ActiveObservationPack experimental pixel verification
  await checkAsync('A2', 'ActiveObservationPack accepts sound viewing rules and rejects mismatched/3D rules', async () => {
    const pack = createActiveObservationPack();
    const okH = await pack.verify(
      [parseActiveObsTerm('uncertain_h(box_green, box_purple)')],
      parseActiveObsTerm('choose_action(inspect_h_seam, box_green, box_purple)'),
    );
    assert.strictEqual(okH.ok, true);
    assert.strictEqual(okH.label, 'SOLVED-valid');

    const badMismatch = await pack.verify(
      [parseActiveObsTerm('uncertain_h(box_green, box_purple)')],
      parseActiveObsTerm('choose_action(inspect_v_seam, box_green, box_purple)'),
    );
    assert.strictEqual(badMismatch.ok, false);
    assert.strictEqual(badMismatch.label, 'REJECTED-invalid');

    const bad3D = await pack.verify(
      [parseActiveObsTerm('covers_xy(box_blue, box_orange)'), parseActiveObsTerm('query_3d(box_blue, box_orange)')],
      parseActiveObsTerm('choose_action(inspect_perimeter, box_blue, box_orange)'),
    );
    assert.strictEqual(bad3D.ok, false);
    assert.strictEqual(bad3D.label, 'REJECTED-invalid');
    return `soundH=${okH.label}, wrongV=${badMismatch.label}, false3D=${bad3D.label}`;
  });

  // Run full active demo in an isolated temp dir for A3..A6
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-active-obs-test-'));
  try {
    const bundle = await runActiveObservationDemo(tmpDir);
    const byId = new Map(bundle.evalEpisodes.map((e) => [e.fixtureId, e]));

    // A3: Learning from 0 rules + beating all 6 fixed orders
    await checkAsync('A3', 'Shared UniversalECN acquires 3 rules from 0 and beats all 6 fixed orders', async () => {
      assert.strictEqual(bundle.learnedViewingRules.length, 3);
      assert.strictEqual(bundle.false3DRuleRejectedOnPixels, true);
      assert.strictEqual(bundle.baselineComparisons.learnedTotalResolvable, 4);
      assert.strictEqual(bundle.baselineComparisons.learnedAvgBalanced3, 1);
      for (const perm of bundle.baselineComparisons.fixedOrderPermutations) {
        assert.ok(perm.totalResolvable > bundle.baselineComparisons.learnedTotalResolvable);
        assert.strictEqual(perm.avgBalanced3, 2);
      }
      const fixedTotals = bundle.baselineComparisons.fixedOrderPermutations.map((p) => p.totalResolvable);
      return `rules=${bundle.learnedViewingRules.length}, learned=4 (avg=1.00) vs fixed=[${fixedTotals.join(',')}] (all balanced avg=2.00)`;
    });

    // A4: Active crop enables multi-step spatial ECN inference
    await checkAsync('A4', 'Eval 4 active 1x crop enables multi-step ECN inference', async () => {
      const e4 = byId.get('eval4_h_gap_plus_ecn_chain')!;
      assert.strictEqual(e4.episode.initialAnswerCategory, 'OPEN-UNDERDETERMINED');
      assert.strictEqual(e4.episode.finalAnswerCategory, 'ENTAILED-ECN-INFERRED');
      assert.strictEqual(e4.episode.totalInspectionsUsed, 1);
      assert.strictEqual(e4.episode.learnedRuleSelectedFirst, true);
      assert.ok(e4.episode.inspectionsExecuted[0].newlyAddedObservations.includes('left_of(box_purple, box_orange)'));
      return `${e4.episode.initialAnswerCategory} -> 1 crop (left_of) -> ${e4.episode.finalAnswerCategory} (${e4.episode.finalEcnStatus})`;
    });

    // A5: Residual uncertainty preserved when extra 2D pixels do not help
    await checkAsync('A5', 'Residual uncertainty preserved on 2px sub-margin and unobservable 3D', async () => {
      const e5 = byId.get('eval5_submargin_unresolvable')!;
      const e6 = byId.get('eval6_unobservable_3d')!;
      assert.strictEqual(e5.episode.initialAnswerCategory, 'UNCERTAIN-PERCEPTION-MARGIN');
      assert.strictEqual(e5.episode.finalAnswerCategory, 'UNCERTAIN-PERCEPTION-MARGIN');
      assert.strictEqual(e5.episode.totalInspectionsUsed, 1);
      assert.strictEqual(e6.episode.initialAnswerCategory, 'OPEN-UNOBSERVABLE-3D');
      assert.strictEqual(e6.episode.finalAnswerCategory, 'OPEN-UNOBSERVABLE-3D');
      assert.strictEqual(e6.episode.totalInspectionsUsed, 0);
      return `submargin=${e5.episode.finalAnswerCategory} (1 crop), unobs3D=${e6.episode.finalAnswerCategory} (0 crops)`;
    });

    // A6: Single-rule causal ablation
    await checkAsync('A6', 'Single-rule ablation on horizontal rule degrades H scenes only and restores cleanly', async () => {
      const ab = bundle.singleRuleAblation;
      assert.ok(ab.ablatedRuleId.length > 0);
      assert.strictEqual(ab.horizontalDegradedOnAblation, true);
      assert.strictEqual(ab.verticalAndCoveragePreservedOnAblation, true);
      assert.strictEqual(ab.restoredMatchesPracticed, true);
      assert.strictEqual(bundle.allEvaluatorChecksMatched, true);
      const html = fs.readFileSync(path.join(tmpDir, 'active_obs_report.html'), 'utf8');
      assert.ok(html.includes('Active-Observation'));
      return `rule=${ab.ablatedRuleId}, eval1/eval4: 1->${ab.ablatedPerScene['eval1_h_gap_direct']}/${ab.ablatedPerScene['eval4_h_gap_plus_ecn_chain']}->1, eval2/eval3=1`;
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // A7 (AO1): Public-path validation rejects tRNS, sparse alpha-254, and mismatched RGBA before transformations
  await checkAsync('A7', 'AO1: rejects RGB+tRNS, sparse alpha-254, and mismatched RGBA across all public paths', async () => {
    const hiRes = renderPlanarSceneToPng({
      width: 640,
      height: 320,
      rects: [
        { id: 'box_red', x: 120, y: 100, width: 120, height: 120 },
        { id: 'box_blue', x: 246, y: 100, width: 120, height: 120 },
      ],
    });
    const coarse = downsampleRgba(hiRes.rgba, hiRes.width, hiRes.height, 4);
    const coarseObs = extractPlanarObservationsFromPngBuffer(coarse.png);
    const foundation = await buildSpatialFoundationFreeze(300);
    const mkSpatial = () => {
      const e = new UniversalECN(createSpatialGeoPack(), {
        maxVerifierCalls: 200,
        maxClimbDepth: 3,
        enableSchematicProposer: false,
        enableIndexedMatching: true,
      });
      e.importFreeze(foundation.freeze);
      return e;
    };
    const mkPolicy = () =>
      new UniversalECN(createActiveObservationPack(), {
        maxVerifierCalls: 100,
        enableSchematicProposer: true,
        enableIndexedMatching: true,
      });

    // 1) RGB + tRNS making box_red invisible
    const mkChunk = (type: string, data: Buffer): Buffer => {
      const name = Buffer.from(type, 'ascii');
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length, 0);
      const crcBuf = Buffer.alloc(4);
      crcBuf.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
      return Buffer.concat([len, name, data, crcBuf]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(hiRes.width, 0);
    ihdr.writeUInt32BE(hiRes.height, 4);
    ihdr[8] = 8;
    ihdr[9] = 2; // RGB
    const rawRgb = Buffer.alloc(hiRes.height * (hiRes.width * 3 + 1));
    for (let y = 0; y < hiRes.height; y++) {
      for (let x = 0; x < hiRes.width; x++) {
        for (let c = 0; c < 3; c++) {
          rawRgb[y * (hiRes.width * 3 + 1) + 1 + x * 3 + c] = hiRes.rgba[(y * hiRes.width + x) * 4 + c];
        }
      }
    }
    const trns = Buffer.alloc(6);
    trns.writeUInt16BE(PLANAR_COLOR_PALETTE.box_red.r, 0);
    trns.writeUInt16BE(PLANAR_COLOR_PALETTE.box_red.g, 2);
    trns.writeUInt16BE(PLANAR_COLOR_PALETTE.box_red.b, 4);
    const trnsPng = Buffer.concat([
      PNG_SIGNATURE,
      mkChunk('IHDR', ihdr),
      mkChunk('tRNS', trns),
      mkChunk('IDAT', zlib.deflateSync(rawRgb)),
      mkChunk('IEND', Buffer.alloc(0)),
    ]);
    const trnsDecoded = decodePngRgba(trnsPng);

    assert.throws(() => extractPlanarObservationsFromPngBuffer(trnsPng), UnsupportedTransparencyError);
    assert.throws(
      () => executeInspectionAction(trnsPng, coarseObs, 'inspect_h_seam', 'box_red', 'box_blue'),
      UnsupportedTransparencyError,
    );
    await assert.rejects(
      () =>
        runActiveObservationEpisode({
          sceneId: 'trns_reject',
          hiResPng: trnsPng,
          hiResRgba: trnsDecoded.rgba,
          hiResWidth: hiRes.width,
          hiResHeight: hiRes.height,
          query: 'left_of(box_red, box_blue)',
          spatialEngine: mkSpatial(),
          obsPolicyEngine: mkPolicy(),
        }),
      UnsupportedTransparencyError,
    );

    // 2) Single sparse alpha=254 pixel (previously hidden by 4x block averaging)
    const sparseAlpha = new Uint8Array(hiRes.rgba);
    sparseAlpha[3] = 254;
    const sparsePng = encodePngRgba(hiRes.width, hiRes.height, sparseAlpha);
    assert.throws(() => downsampleRgba(sparseAlpha, hiRes.width, hiRes.height, 4), UnsupportedTransparencyError);
    assert.throws(
      () => cropRgbaToPng(sparseAlpha, hiRes.width, hiRes.height, { x: 0, y: 0, width: 32, height: 32 }),
      UnsupportedTransparencyError,
    );
    assert.throws(
      () => executeInspectionAction(sparsePng, coarseObs, 'inspect_h_seam', 'box_red', 'box_blue'),
      UnsupportedTransparencyError,
    );
    await assert.rejects(
      () =>
        runActiveObservationEpisode({
          sceneId: 'alpha254_reject',
          hiResPng: sparsePng,
          hiResRgba: sparseAlpha,
          hiResWidth: hiRes.width,
          hiResHeight: hiRes.height,
          query: 'left_of(box_red, box_blue)',
          spatialEngine: mkSpatial(),
          obsPolicyEngine: mkPolicy(),
        }),
      UnsupportedTransparencyError,
    );

    // 3) Mismatched hiResRgba vs hiResPng rejected; single-source hiResPng-only succeeds
    const mutatedRgba = new Uint8Array(hiRes.rgba);
    mutatedRgba[0] ^= 0x0f;
    await assert.rejects(
      () =>
        runActiveObservationEpisode({
          sceneId: 'rgba_mismatch',
          hiResPng: hiRes.png,
          hiResRgba: mutatedRgba,
          hiResWidth: hiRes.width,
          hiResHeight: hiRes.height,
          query: 'left_of(box_red, box_blue)',
          spatialEngine: mkSpatial(),
          obsPolicyEngine: mkPolicy(),
        }),
      /disagrees with decoded hiResPng/i,
    );
    const singleSourceEp = await runActiveObservationEpisode({
      sceneId: 'single_source_ok',
      hiResPng: hiRes.png,
      query: 'left_of(box_red, box_blue)',
      spatialEngine: mkSpatial(),
      obsPolicyEngine: mkPolicy(),
      fallbackOrder: ['inspect_h_seam', 'inspect_v_seam', 'inspect_perimeter'],
    });
    assert.strictEqual(singleSourceEp.finalAnswerCategory, 'ENTAILED-DIRECT-OBSERVATION');

    return 'tRNS=rejected(adapter/crop/episode), alpha254=rejected(downsample/crop/episode), rgbaMismatch=rejected, singleSourcePng=ok';
  });

  // A8 (AO2): Execution terminals halt immediately across initial eval, policy selection, post-crop eval & inconsistent obs
  await checkAsync('A8', 'AO2: VERIFIER-UNKNOWN, BUDGET-BLOCKED, and INCONSISTENT-OBSERVATIONS halt without extra crops or learning', async () => {
    const foundation = await buildSpatialFoundationFreeze(300);
    const threeBoxScene = renderPlanarSceneToPng({
      width: 640,
      height: 320,
      rects: [
        { id: 'box_red', x: 120, y: 100, width: 120, height: 120 },
        { id: 'box_blue', x: 246, y: 100, width: 120, height: 120 },
        { id: 'box_green', x: 480, y: 100, width: 100, height: 120 },
      ],
    });
    const twoBoxGap = renderPlanarSceneToPng({
      width: 640,
      height: 320,
      rects: [
        { id: 'box_red', x: 120, y: 100, width: 120, height: 120 },
        { id: 'box_blue', x: 246, y: 100, width: 120, height: 120 },
      ],
    });

    // 1) Controlled first-call native UNKNOWN at initial evaluation -> 0 crops, stays VERIFIER-UNKNOWN
    const realPack1 = createSpatialGeoPack();
    let vCalls1 = 0;
    const unknownOncePack = {
      ...realPack1,
      verify: async (...args: Parameters<typeof realPack1.verify>) => {
        vCalls1++;
        if (vCalls1 === 1) {
          return { ok: false, label: 'UNKNOWN-verifier' as const, decider: 'test-once', detail: 'first-call unknown' };
        }
        return realPack1.verify(...args);
      },
    };
    const engUnkInit = new UniversalECN(unknownOncePack, {
      maxVerifierCalls: 500,
      maxClimbDepth: 3,
      enableSchematicProposer: false,
      enableIndexedMatching: true,
    });
    engUnkInit.importFreeze(foundation.freeze);
    const pol1 = new UniversalECN(createActiveObservationPack(), { maxVerifierCalls: 100, enableSchematicProposer: true });
    const epUnkInit = await runActiveObservationEpisode({
      sceneId: 'init_unknown',
      hiResPng: threeBoxScene.png,
      query: 'left_of(box_red, box_green)',
      spatialEngine: engUnkInit,
      obsPolicyEngine: pol1,
      allowPolicyLearning: true,
    });
    assert.strictEqual(epUnkInit.initialAnswerCategory, 'VERIFIER-UNKNOWN');
    assert.strictEqual(epUnkInit.finalAnswerCategory, 'VERIFIER-UNKNOWN');
    assert.strictEqual(epUnkInit.totalInspectionsUsed, 0);
    assert.strictEqual(epUnkInit.policyLearning, undefined);

    // 2) Actual zero-budget spatial verifier at initial evaluation -> 0 crops, stays BUDGET-BLOCKED
    const engZeroBud = new UniversalECN(createSpatialGeoPack(), {
      maxVerifierCalls: 0,
      maxClimbDepth: 3,
      enableSchematicProposer: false,
      enableIndexedMatching: true,
    });
    engZeroBud.importFreeze(foundation.freeze);
    const epZeroBud = await runActiveObservationEpisode({
      sceneId: 'init_zero_budget',
      hiResPng: threeBoxScene.png,
      query: 'left_of(box_red, box_green)',
      spatialEngine: engZeroBud,
      obsPolicyEngine: new UniversalECN(createActiveObservationPack(), { maxVerifierCalls: 100 }),
      allowPolicyLearning: true,
    });
    assert.strictEqual(epZeroBud.initialAnswerCategory, 'BUDGET-BLOCKED');
    assert.strictEqual(epZeroBud.finalAnswerCategory, 'BUDGET-BLOCKED');
    assert.strictEqual(epZeroBud.totalInspectionsUsed, 0);
    assert.strictEqual(epZeroBud.policyLearning, undefined);

    // 3) Policy selection BUDGET-BLOCKED (loaded viewing rule + maxVerifierCalls: 0 on policy engine) -> 0 crops
    const seedPol = new UniversalECN(createActiveObservationPack(), {
      maxVerifierCalls: 100,
      enableSchematicProposer: true,
    });
    await seedPol.solveWithLearning({
      name: 'seed_h',
      premises: [parseActiveObsTerm('uncertain_h(box_red, box_blue)')],
      goal: parseActiveObsTerm('choose_action(inspect_h_seam, box_red, box_blue)'),
    });
    const zeroPol = new UniversalECN(createActiveObservationPack(), { maxVerifierCalls: 0 });
    zeroPol.importFreeze(seedPol.exportFreeze());
    const spForPol = new UniversalECN(createSpatialGeoPack(), { maxVerifierCalls: 200, maxClimbDepth: 3 });
    spForPol.importFreeze(foundation.freeze);
    const epPolBud = await runActiveObservationEpisode({
      sceneId: 'policy_budget',
      hiResPng: twoBoxGap.png,
      query: 'left_of(box_red, box_blue)',
      spatialEngine: spForPol,
      obsPolicyEngine: zeroPol,
      allowPolicyLearning: true,
    });
    assert.strictEqual(epPolBud.initialAnswerCategory, 'UNCERTAIN-PERCEPTION-MARGIN');
    assert.strictEqual(epPolBud.finalAnswerCategory, 'BUDGET-BLOCKED');
    assert.strictEqual(epPolBud.totalInspectionsUsed, 0);
    assert.strictEqual(epPolBud.policyLearning, undefined);

    // 4) Post-crop BUDGET-BLOCKED (initial eval has 0 premises -> 0 calls; after Step 1 crop resolves left_of, 0-budget blocks!)
    const postCropZeroBud = new UniversalECN(createSpatialGeoPack(), { maxVerifierCalls: 0, maxClimbDepth: 3 });
    postCropZeroBud.importFreeze(foundation.freeze);
    const epPostCropBud = await runActiveObservationEpisode({
      sceneId: 'post_crop_budget',
      hiResPng: twoBoxGap.png,
      query: 'left_of(box_red, box_blue)',
      spatialEngine: postCropZeroBud,
      obsPolicyEngine: new UniversalECN(createActiveObservationPack(), { maxVerifierCalls: 100, enableSchematicProposer: true }),
      fallbackOrder: ['inspect_h_seam', 'inspect_v_seam', 'inspect_perimeter'],
      allowPolicyLearning: true,
    });
    assert.strictEqual(epPostCropBud.initialAnswerCategory, 'UNCERTAIN-PERCEPTION-MARGIN');
    assert.strictEqual(epPostCropBud.finalAnswerCategory, 'BUDGET-BLOCKED');
    assert.strictEqual(epPostCropBud.totalInspectionsUsed, 1);
    assert.ok(epPostCropBud.finalCertainObservations.includes('left_of(box_red, box_blue)'));
    assert.strictEqual(epPostCropBud.policyLearning, undefined);

    // 5) Post-crop VERIFIER-UNKNOWN -> halts after Step 1, preserves observations/step, skips policy learning
    const realPack2 = createSpatialGeoPack();
    const postCropUnkPack = {
      ...realPack2,
      verify: async () => ({
        ok: false,
        label: 'UNKNOWN-verifier' as const,
        decider: 'test-post-crop-unknown',
        detail: 'post-crop unknown',
      }),
    };
    const postCropUnkEng = new UniversalECN(postCropUnkPack, { maxVerifierCalls: 50, maxClimbDepth: 3 });
    postCropUnkEng.importFreeze(foundation.freeze);
    const epPostCropUnk = await runActiveObservationEpisode({
      sceneId: 'post_crop_unknown',
      hiResPng: twoBoxGap.png,
      query: 'left_of(box_red, box_blue)',
      spatialEngine: postCropUnkEng,
      obsPolicyEngine: new UniversalECN(createActiveObservationPack(), { maxVerifierCalls: 100, enableSchematicProposer: true }),
      fallbackOrder: ['inspect_h_seam', 'inspect_v_seam', 'inspect_perimeter'],
      allowPolicyLearning: true,
    });
    assert.strictEqual(epPostCropUnk.finalAnswerCategory, 'VERIFIER-UNKNOWN');
    assert.strictEqual(epPostCropUnk.totalInspectionsUsed, 1);
    assert.ok(epPostCropUnk.finalCertainObservations.includes('left_of(box_red, box_blue)'));
    assert.strictEqual(epPostCropUnk.policyLearning, undefined);

    return 'initUnknown=0crops, initZeroBudget=0crops, policyBudget=0crops, postCropBudget=1crop(noLearn), postCropUnknown=1crop(noLearn)';
  });

  const passed = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passed}/${results.length} checks passed.`);
  if (passed !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
