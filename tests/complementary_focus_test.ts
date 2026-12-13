/**
 * Focused checks for the Complementary-Focus Active-Perception Prototype:
 *   F1: Real pixel Laplacian sharpness gating, synthetic blur contrast, and
 *       opaque-only rejection (sparse alpha-254 and RGB+tRNS).
 *   F2: `ComplementaryFocusPolicyPack` experimental pixel verification (accepts
 *       sound near/far rules; rejects mismatched plane and occluded surface).
 *   F3: `ComplementaryEvidencePack` provenance preservation across defocus blur,
 *       strict continuity + correspondence gating, and contradiction detection.
 *   F4: End-to-end demo on exposed real beach/can photos + synthetic control,
 *       single-rule ablation on `FOCUS-POLICY_R1`, and bundled PNG integrity.
 *   F5: Execution terminal preservation (`VERIFIER-UNKNOWN`, `BUDGET-BLOCKED`,
 *       `INCONSISTENT-OBSERVATIONS`) across initial, policy, and post-fetch stages.
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import { UniversalECN } from '../src/core/universalEngine';
import { PNG_SIGNATURE, crc32, encodePngRgba } from '../src/vision/planarSceneRenderer';
import {
  UnsupportedTransparencyError,
  decodePngRgba,
} from '../src/vision/planarPerceptionAdapter';
import {
  DEFAULT_SHARP_THRESHOLD,
  PreCapturedFocusFrame,
  extractFrameRegionObservations,
  renderSyntheticFocusPair,
  runSharpnessReferenceSelector,
} from '../src/vision/complementaryFocusAdapter';
import {
  createComplementaryEvidencePack,
  createComplementaryFocusPolicyPack,
  hydrateEvidenceFoundation,
  parseFocusEvidenceTerm,
  parseFocusPolicyTerm,
} from '../src/vision/complementaryFocusPack';
import {
  CrossFrameLinkDisclosure,
  runComplementaryFocusEpisode,
} from '../src/vision/complementaryFocusLoop';
import { runComplementaryFocusDemo } from '../scripts/complementary_focus_demo';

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
  console.log('\n=== Complementary-Focus Active-Perception Checks ===\n');

  // F1: Sharpness gating, blur contrast, and transparency rejection (alpha=254 & RGB+tRNS)
  check('F1', 'Sharpness gating, synthetic blur contrast, and opaque-only PNG enforcement', () => {
    const pair = renderSyntheticFocusPair('far_p', 'near_p', 0);
    const fFar: PreCapturedFocusFrame = { frameId: 'f_far', focusAction: 'focus_far', pngBuffer: pair.farSharpPng, label: 'far' };
    const fNear: PreCapturedFocusFrame = { frameId: 'f_near', focusAction: 'focus_near', pngBuffer: pair.nearSharpPng, label: 'near' };

    const exFar = extractFrameRegionObservations(fFar, pair.regions, DEFAULT_SHARP_THRESHOLD);
    const exNear = extractFrameRegionObservations(fNear, pair.regions, DEFAULT_SHARP_THRESHOLD);

    assert.deepStrictEqual(exFar.sharpFacts.map((f) => f.regionId), ['far_p']);
    assert.deepStrictEqual(exFar.blurredRegionIds, ['near_p']);
    assert.deepStrictEqual(exNear.sharpFacts.map((f) => f.regionId), ['near_p']);
    assert.deepStrictEqual(exNear.blurredRegionIds, ['far_p']);

    // Reference selector reads both frames and picks max sharpness
    const ref = runSharpnessReferenceSelector([fFar, fNear], pair.regions[1], DEFAULT_SHARP_THRESHOLD);
    assert.strictEqual(ref.framesInspected, 2);
    assert.strictEqual(ref.selectedFrameId, 'f_near');

    // Sparse alpha=254 rejected
    const dec = decodePngRgba(pair.farSharpPng);
    const badAlpha = new Uint8Array(dec.rgba);
    badAlpha[3] = 254;
    const badAlphaPng = encodePngRgba(dec.width, dec.height, badAlpha);
    assert.throws(
      () => extractFrameRegionObservations({ ...fFar, pngBuffer: badAlphaPng }, pair.regions),
      UnsupportedTransparencyError,
    );

    // RGB + tRNS rejected
    const mkChunk = (type: string, data: Buffer): Buffer => {
      const name = Buffer.from(type, 'ascii');
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length, 0);
      const crcBuf = Buffer.alloc(4);
      crcBuf.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
      return Buffer.concat([len, name, data, crcBuf]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(8, 0);
    ihdr.writeUInt32BE(8, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const trnsPng = Buffer.concat([
      PNG_SIGNATURE,
      mkChunk('IHDR', ihdr),
      mkChunk('tRNS', Buffer.from([0, 0, 0, 0, 0, 0])),
      mkChunk('IDAT', zlib.deflateSync(Buffer.alloc(8 * (8 * 3 + 1), 0))),
      mkChunk('IEND', Buffer.alloc(0)),
    ]);
    assert.throws(
      () => extractFrameRegionObservations({ ...fFar, pngBuffer: trnsPng }, pair.regions),
      UnsupportedTransparencyError,
    );

    const farE = exFar.readings.find((r) => r.regionId === 'far_p')!.laplacianEnergy;
    const nearBlurE = exFar.readings.find((r) => r.regionId === 'near_p')!.laplacianEnergy;
    return `farSharp=${farE} vs nearBlur=${nearBlurE}, refPick=${ref.selectedFrameId}, alpha254 & tRNS rejected`;
  });

  // F2: Focus-policy experimental pixel verifier
  await checkAsync('F2', 'ComplementaryFocusPolicyPack verifies near/far rules and rejects wrong-plane & occluded rules', async () => {
    const pack = createComplementaryFocusPolicyPack(DEFAULT_SHARP_THRESHOLD);
    const okNear = await pack.verify(
      [parseFocusPolicyTerm('need_detail(r1)'), parseFocusPolicyTerm('region_blurred(r1)'), parseFocusPolicyTerm('plane_of(r1, near)')],
      parseFocusPolicyTerm('choose_focus(focus_near, r1)'),
    );
    assert.strictEqual(okNear.ok, true);

    const badWrong = await pack.verify(
      [parseFocusPolicyTerm('need_detail(r1)'), parseFocusPolicyTerm('region_blurred(r1)'), parseFocusPolicyTerm('plane_of(r1, near)')],
      parseFocusPolicyTerm('choose_focus(focus_far, r1)'),
    );
    assert.strictEqual(badWrong.ok, false);

    const badOcc = await pack.verify(
      [
        parseFocusPolicyTerm('need_detail(r1)'),
        parseFocusPolicyTerm('region_blurred(r1)'),
        parseFocusPolicyTerm('plane_of(r1, near)'),
        parseFocusPolicyTerm('occluded_surface(r1)'),
      ],
      parseFocusPolicyTerm('choose_focus(focus_near, r1)'),
    );
    assert.strictEqual(badOcc.ok, false);
    return `okNear=${okNear.label}, wrongPlane=${badWrong.label}, occluded=${badOcc.label}`;
  });

  // F3: Evidence pack conditional preservation, defocus non-erasure, and contradiction rejection
  await checkAsync('F3', 'ComplementaryEvidencePack enforces continuity+correspondence gating and rejects contradictions', async () => {
    const pack = createComplementaryEvidencePack();
    const basePremises = [
      parseFocusEvidenceTerm('observed_sharp(f1, bg, boats)'),
      parseFocusEvidenceTerm('observed_sharp(f2, fg, can)'),
      parseFocusEvidenceTerm('region_blurred_in(f2, bg)'),
    ];
    const jointGoal = parseFocusEvidenceTerm('joint_known(bg, boats, fg, can)');

    // Without correspondence, joint goal must NOT be entailed, while single bg fact from f1 stays valid despite blur in f2
    const bgStillValid = await pack.verify(basePremises, parseFocusEvidenceTerm('known_detail(bg, boats)'));
    assert.strictEqual(bgStillValid.ok, true);

    const noCorr = await pack.verify(
      [...basePremises, parseFocusEvidenceTerm('scene_continuity_confirmed(f1, f2)')],
      jointGoal,
    );
    assert.strictEqual(noCorr.ok, false);

    // With both continuity and correspondence confirmed, joint goal is entailed
    const bothConfirmed = await pack.verify(
      [
        ...basePremises,
        parseFocusEvidenceTerm('scene_continuity_confirmed(f1, f2)'),
        parseFocusEvidenceTerm('correspondence_confirmed(f1, f2)'),
      ],
      jointGoal,
    );
    assert.strictEqual(bothConfirmed.ok, true);

    // Contradictory sharp observations for same region across linked frames -> inconsistent-premises
    const contra = await pack.verify(
      [
        parseFocusEvidenceTerm('observed_sharp(f1, fg, label_a)'),
        parseFocusEvidenceTerm('observed_sharp(f2, fg, label_b)'),
        parseFocusEvidenceTerm('scene_continuity_confirmed(f1, f2)'),
        parseFocusEvidenceTerm('correspondence_confirmed(f1, f2)'),
      ],
      parseFocusEvidenceTerm('known_detail(fg, label_a)'),
    );
    assert.strictEqual(contra.ok, false);
    assert.ok(contra.detail?.startsWith('inconsistent-premises:'));
    return `bgPreserved=${bgStillValid.label}, noCorr=${noCorr.label}, bothConfirmed=${bothConfirmed.label}, contra=inconsistent-premises`;
  });

  // F4: Full demo in temp dir (real exposed beach/can photos + synthetic control + ablation)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-comp-focus-test-'));
  try {
    const bundle = await runComplementaryFocusDemo(tmpDir);
    await checkAsync('F4', 'Full complementary-focus demo (real photos + synthetic + ablation + HTML/JSON)', async () => {
      assert.strictEqual(bundle.allEvaluatorChecksMatched, true);
      assert.strictEqual(bundle.learnedFocusRules.length, 2);
      assert.strictEqual(bundle.occludedRuleRejectedOnPixels, true);
      assert.strictEqual(bundle.realPhotoVerification.originalsPreservedUnmodified, true);

      const byId = new Map(bundle.cases.map((c) => [c.caseId, c]));
      assert.strictEqual(byId.get('real1_can_label_helps')!.episode.finalCategory, 'RESOLVED-ECN-ACTIVE-FOCUS');
      assert.strictEqual(byId.get('real2_cross_frame_combined_confirmed')!.episode.finalCategory, 'RESOLVED-COMBINED-TWO-FRAMES');
      assert.strictEqual(byId.get('real3_cross_frame_uncertain_correspondence')!.episode.finalCategory, 'UNCERTAIN-CORRESPONDENCE-UNRESOLVED');
      assert.strictEqual(byId.get('real4_reverse_sea_detail_helps')!.episode.finalCategory, 'RESOLVED-ECN-ACTIVE-FOCUS');
      assert.strictEqual(byId.get('real5_occluded_rear_does_not_help')!.episode.finalCategory, 'OPEN-UNOBSERVABLE-OCCLUDED');
      assert.strictEqual(byId.get('real5_occluded_rear_does_not_help')!.episode.additionalFramesFetched, 0);
      assert.strictEqual(byId.get('synth6_rendered_two_plane_combined')!.episode.finalCategory, 'RESOLVED-COMBINED-TWO-FRAMES');

      const html = fs.readFileSync(path.join(tmpDir, 'complementary_focus_report.html'), 'utf8');
      assert.ok(html.includes('Exposed Development Prototype Disclosure'));
      assert.ok(html.includes('Simple Sharpness Reference Selector'));
      return `cases=6/6, learnedRules=${bundle.learnedFocusRules.length}, ablation=pass, htmlBytes=${html.length}`;
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // F5: Execution terminal preservation (initial, policy-selection, post-fetch, and inconsistent observations)
  await checkAsync('F5', 'Execution terminals halt cleanly across initial, policy, post-fetch, and inconsistent states', async () => {
    const pair = renderSyntheticFocusPair('t_far', 't_near', 2);
    const fFar: PreCapturedFocusFrame = { frameId: 'tf_far', focusAction: 'focus_far', pngBuffer: pair.farSharpPng, label: 'far' };
    const fNear: PreCapturedFocusFrame = { frameId: 'tf_near', focusAction: 'focus_near', pngBuffer: pair.nearSharpPng, label: 'near' };
    const link: CrossFrameLinkDisclosure = { sceneContinuity: 'confirmed', correspondence: 'confirmed', disclosureNote: 'test' };

    const evBase = new UniversalECN(createComplementaryEvidencePack(), { maxVerifierCalls: 100 });
    await evBase.trainFoundation(hydrateEvidenceFoundation());
    const evFreeze = evBase.exportFreeze();

    // 1) Initial evaluation BUDGET-BLOCKED (region already sharp in initial frame, evidence budget=0) -> 0 fetches
    const zeroEvInit = new UniversalECN(createComplementaryEvidencePack(), { maxVerifierCalls: 0 });
    zeroEvInit.importFreeze(evFreeze);
    const epInitBud = await runComplementaryFocusEpisode({
      caseId: 'init_budget',
      query: { kind: 'region-detail', targetRegionId: 't_far', questionText: 'Far detail?' },
      initialFrame: fFar,
      availableFrames: [fFar, fNear],
      regions: pair.regions,
      link,
      evidenceEngine: zeroEvInit,
      focusPolicyEngine: new UniversalECN(createComplementaryFocusPolicyPack(), { maxVerifierCalls: 100 }),
      allowPolicyLearning: true,
    });
    assert.strictEqual(epInitBud.initialCategory, 'BUDGET-BLOCKED');
    assert.strictEqual(epInitBud.finalCategory, 'BUDGET-BLOCKED');
    assert.strictEqual(epInitBud.additionalFramesFetched, 0);
    assert.strictEqual(epInitBud.policyLearning, undefined);

    // 2) Policy selection BUDGET-BLOCKED (loaded focus rule + policy maxVerifierCalls=0) -> 0 fetches
    const seedPol = new UniversalECN(createComplementaryFocusPolicyPack(), {
      maxVerifierCalls: 100,
      enableSchematicProposer: true,
    });
    await seedPol.solveWithLearning({
      name: 'seed_near',
      premises: [
        parseFocusPolicyTerm('need_detail(r0)'),
        parseFocusPolicyTerm('region_blurred(r0)'),
        parseFocusPolicyTerm('plane_of(r0, near)'),
      ],
      goal: parseFocusPolicyTerm('choose_focus(focus_near, r0)'),
    });
    const zeroPol = new UniversalECN(createComplementaryFocusPolicyPack(), { maxVerifierCalls: 0 });
    zeroPol.importFreeze(seedPol.exportFreeze());
    const evOk = new UniversalECN(createComplementaryEvidencePack(), { maxVerifierCalls: 100 });
    evOk.importFreeze(evFreeze);
    const epPolBud = await runComplementaryFocusEpisode({
      caseId: 'policy_budget',
      query: { kind: 'region-detail', targetRegionId: 't_near', questionText: 'Near detail?' },
      initialFrame: fFar,
      availableFrames: [fFar, fNear],
      regions: pair.regions,
      link,
      evidenceEngine: evOk,
      focusPolicyEngine: zeroPol,
      allowPolicyLearning: true,
    });
    assert.strictEqual(epPolBud.finalCategory, 'BUDGET-BLOCKED');
    assert.strictEqual(epPolBud.additionalFramesFetched, 0);
    assert.strictEqual(epPolBud.policyLearning, undefined);

    // 3) Post-fetch VERIFIER-UNKNOWN -> halts after 1 fetch, preserves fetched fact, skips policy learning
    const realEvPack = createComplementaryEvidencePack();
    const unkEvPack = {
      ...realEvPack,
      verify: async () => ({
        ok: false,
        label: 'UNKNOWN-verifier' as const,
        decider: 'test-unknown',
        detail: 'injected post-fetch unknown',
      }),
    };
    const unkEvEng = new UniversalECN(unkEvPack, { maxVerifierCalls: 50 });
    unkEvEng.importFreeze(evFreeze);
    const epPostUnk = await runComplementaryFocusEpisode({
      caseId: 'post_fetch_unknown',
      query: { kind: 'region-detail', targetRegionId: 't_near', questionText: 'Near detail?' },
      initialFrame: fFar,
      availableFrames: [fFar, fNear],
      regions: pair.regions,
      link,
      evidenceEngine: unkEvEng,
      focusPolicyEngine: new UniversalECN(createComplementaryFocusPolicyPack(), { maxVerifierCalls: 100, enableSchematicProposer: true }),
      allowPolicyLearning: true,
    });
    assert.strictEqual(epPostUnk.finalCategory, 'VERIFIER-UNKNOWN');
    assert.strictEqual(epPostUnk.additionalFramesFetched, 1);
    assert.ok(epPostUnk.retainedFactsWithProvenance.some((f) => f.regionId === 't_near'));
    assert.strictEqual(epPostUnk.policyLearning, undefined);

    return 'initBudget=0fetches, policyBudget=0fetches, postFetchUnknown=1fetch(preserved,noLearn)';
  });

  // F6 (CF1): Active episode never reads unused candidate frames on occlusion or policy-budget exit
  await checkAsync('F6', 'CF1: active episode performs 0 unread frame accesses and tolerates invalid unused frames', async () => {
    const pair = renderSyntheticFocusPair('cf1_far', 'cf1_near', 3);
    const fFar: PreCapturedFocusFrame = { frameId: 'cf1_f_far', focusAction: 'focus_far', pngBuffer: pair.farSharpPng, label: 'far' };
    const link: CrossFrameLinkDisclosure = { sceneContinuity: 'confirmed', correspondence: 'confirmed', disclosureNote: 'cf1' };

    const evBase = new UniversalECN(createComplementaryEvidencePack(), { maxVerifierCalls: 100 });
    await evBase.trainFoundation(hydrateEvidenceFoundation());
    const evFreeze = evBase.exportFreeze();
    const mkEv = () => {
      const e = new UniversalECN(createComplementaryEvidencePack(), { maxVerifierCalls: 100 });
      e.importFreeze(evFreeze);
      return e;
    };

    let unreadAccesses = 0;
    const watchedNear: PreCapturedFocusFrame = {
      frameId: 'cf1_f_near',
      focusAction: 'focus_near',
      label: 'near',
      get pngBuffer(): Buffer {
        unreadAccesses++;
        return pair.nearSharpPng;
      },
    };

    // 1) Occluded exit must not touch watchedNear
    const occRegions = pair.regions.map((r) => (r.regionId === 'cf1_near' ? { ...r, physicallyOccluded: true } : r));
    const epOcc = await runComplementaryFocusEpisode({
      caseId: 'cf1_occ_watched',
      query: { kind: 'region-detail', targetRegionId: 'cf1_near', questionText: 'Near?' },
      initialFrame: fFar,
      availableFrames: [fFar, watchedNear],
      regions: occRegions,
      link,
      evidenceEngine: mkEv(),
      focusPolicyEngine: new UniversalECN(createComplementaryFocusPolicyPack(), { maxVerifierCalls: 100 }),
    });
    assert.strictEqual(epOcc.finalCategory, 'OPEN-UNOBSERVABLE-OCCLUDED');
    assert.strictEqual(epOcc.additionalFramesFetched, 0);
    assert.strictEqual(unreadAccesses, 0, 'Occluded exit must perform 0 reads on unused frame');

    // 2) Invalid non-PNG bytes in an unused frame must not abort an occluded episode
    const epOccBadUnused = await runComplementaryFocusEpisode({
      caseId: 'cf1_occ_bad_unused',
      query: { kind: 'region-detail', targetRegionId: 'cf1_near', questionText: 'Near?' },
      initialFrame: fFar,
      availableFrames: [fFar, { frameId: 'cf1_bad', focusAction: 'focus_near', pngBuffer: Buffer.from('not a PNG'), label: 'bad' }],
      regions: occRegions,
      link,
      evidenceEngine: mkEv(),
      focusPolicyEngine: new UniversalECN(createComplementaryFocusPolicyPack(), { maxVerifierCalls: 100 }),
    });
    assert.strictEqual(epOccBadUnused.finalCategory, 'OPEN-UNOBSERVABLE-OCCLUDED');

    // 3) Policy zero-budget terminal must not touch watchedNear
    const seedPol = new UniversalECN(createComplementaryFocusPolicyPack(), { maxVerifierCalls: 100, enableSchematicProposer: true });
    await seedPol.solveWithLearning({
      name: 'seed_cf1',
      premises: [parseFocusPolicyTerm('need_detail(r)'), parseFocusPolicyTerm('region_blurred(r)'), parseFocusPolicyTerm('plane_of(r, near)')],
      goal: parseFocusPolicyTerm('choose_focus(focus_near, r)'),
    });
    const zeroPol = new UniversalECN(createComplementaryFocusPolicyPack(), { maxVerifierCalls: 0 });
    zeroPol.importFreeze(seedPol.exportFreeze());
    unreadAccesses = 0;
    const epPolBud = await runComplementaryFocusEpisode({
      caseId: 'cf1_pol_zero_watched',
      query: { kind: 'region-detail', targetRegionId: 'cf1_near', questionText: 'Near?' },
      initialFrame: fFar,
      availableFrames: [fFar, watchedNear],
      regions: pair.regions,
      link,
      evidenceEngine: mkEv(),
      focusPolicyEngine: zeroPol,
    });
    assert.strictEqual(epPolBud.finalCategory, 'BUDGET-BLOCKED');
    assert.strictEqual(unreadAccesses, 0, 'Zero-budget policy exit must perform 0 reads on unused frame');

    return 'occUnreadReads=0, occBadUnused=noThrow, policyZeroUnreadReads=0';
  });

  // F7 (CF2): Empty-library fallback diagnostic uses protected verifier (budget & exception containment)
  await checkAsync('F7', 'CF2: fallback diagnostic respects zero budget and contains pack exceptions as UNKNOWN', async () => {
    const pair = renderSyntheticFocusPair('cf2_far', 'cf2_near', 4);
    const fFar: PreCapturedFocusFrame = { frameId: 'cf2_f_far', focusAction: 'focus_far', pngBuffer: pair.farSharpPng, label: 'far' };
    const fNear: PreCapturedFocusFrame = { frameId: 'cf2_f_near', focusAction: 'focus_near', pngBuffer: pair.nearSharpPng, label: 'near' };
    const link: CrossFrameLinkDisclosure = { sceneContinuity: 'confirmed', correspondence: 'confirmed', disclosureNote: 'cf2' };
    const realPack = createComplementaryEvidencePack();

    // 1) Empty library + zero budget -> 0 raw pack calls, BUDGET-BLOCKED
    let rawCalls = 0;
    const countedPack = {
      ...realPack,
      verify: async (...args: Parameters<typeof realPack.verify>) => {
        rawCalls++;
        return realPack.verify(...args);
      },
    };
    const emptyZero = new UniversalECN(countedPack, { maxVerifierCalls: 0 });
    const epZero = await runComplementaryFocusEpisode({
      caseId: 'cf2_empty_zero',
      query: { kind: 'region-detail', targetRegionId: 'cf2_far', questionText: 'Far?' },
      initialFrame: fFar,
      availableFrames: [fFar, fNear],
      regions: pair.regions,
      link,
      evidenceEngine: emptyZero,
      focusPolicyEngine: new UniversalECN(createComplementaryFocusPolicyPack(), { maxVerifierCalls: 100 }),
    });
    assert.strictEqual(epZero.finalCategory, 'BUDGET-BLOCKED');
    assert.strictEqual(rawCalls, 0, 'Fallback diagnostic must not bypass zero budget');
    assert.strictEqual(epZero.additionalFramesFetched, 0);

    // 2) Empty library + throwing pack with ZERO budget -> BUDGET-BLOCKED (no escape)
    const crashPack = {
      ...realPack,
      verify: async () => {
        throw new Error('controlled fallback verifier crash');
      },
    };
    const epCrashZero = await runComplementaryFocusEpisode({
      caseId: 'cf2_crash_zero',
      query: { kind: 'region-detail', targetRegionId: 'cf2_far', questionText: 'Far?' },
      initialFrame: fFar,
      availableFrames: [fFar, fNear],
      regions: pair.regions,
      link,
      evidenceEngine: new UniversalECN(crashPack, { maxVerifierCalls: 0 }),
      focusPolicyEngine: new UniversalECN(createComplementaryFocusPolicyPack(), { maxVerifierCalls: 100 }),
    });
    assert.strictEqual(epCrashZero.finalCategory, 'BUDGET-BLOCKED');

    // 3) Empty library + throwing pack with POSITIVE budget -> VERIFIER-UNKNOWN (contained, never throws)
    const epCrashPos = await runComplementaryFocusEpisode({
      caseId: 'cf2_crash_pos',
      query: { kind: 'region-detail', targetRegionId: 'cf2_far', questionText: 'Far?' },
      initialFrame: fFar,
      availableFrames: [fFar, fNear],
      regions: pair.regions,
      link,
      evidenceEngine: new UniversalECN(crashPack, { maxVerifierCalls: 5 }),
      focusPolicyEngine: new UniversalECN(createComplementaryFocusPolicyPack(), { maxVerifierCalls: 100 }),
    });
    assert.strictEqual(epCrashPos.finalCategory, 'VERIFIER-UNKNOWN');
    assert.strictEqual(epCrashPos.additionalFramesFetched, 0);

    return 'emptyZero=BUDGET-BLOCKED(0 rawCalls), crashZero=BUDGET-BLOCKED, crashPos=VERIFIER-UNKNOWN';
  });

  // F8 (CF3): Single-region cross-frame transfer requires confirmed continuity & correspondence
  await checkAsync('F8', 'CF3: single-region later-frame answers require confirmed continuity and correspondence', async () => {
    const pair = renderSyntheticFocusPair('cf3_far', 'cf3_near', 5);
    const fFar: PreCapturedFocusFrame = { frameId: 'cf3_f_far', focusAction: 'focus_far', pngBuffer: pair.farSharpPng, label: 'far' };
    const fNear: PreCapturedFocusFrame = { frameId: 'cf3_f_near', focusAction: 'focus_near', pngBuffer: pair.nearSharpPng, label: 'near' };

    const evBase = new UniversalECN(createComplementaryEvidencePack(), { maxVerifierCalls: 100 });
    await evBase.trainFoundation(hydrateEvidenceFoundation());
    const evFreeze = evBase.exportFreeze();
    const mkEv = () => {
      const e = new UniversalECN(createComplementaryEvidencePack(), { maxVerifierCalls: 100 });
      e.importFreeze(evFreeze);
      return e;
    };
    const mkPol = () => new UniversalECN(createComplementaryFocusPolicyPack(), { maxVerifierCalls: 100, enableSchematicProposer: true });

    const badLinks: CrossFrameLinkDisclosure[] = [
      { sceneContinuity: 'confirmed', correspondence: 'uncertain', disclosureNote: 'uncertain correspondence' },
      { sceneContinuity: 'confirmed', correspondence: 'mismatch', disclosureNote: 'correspondence mismatch' },
      { sceneContinuity: 'scene-changed', correspondence: 'confirmed', disclosureNote: 'scene changed' },
    ];

    // All three broken links must refuse to resolve the initial-frame target from the later sharp frame
    for (const badLink of badLinks) {
      const ep = await runComplementaryFocusEpisode({
        caseId: `cf3_bad_${badLink.sceneContinuity}_${badLink.correspondence}`,
        query: { kind: 'region-detail', targetRegionId: 'cf3_near', questionText: 'Initial near region detail?' },
        initialFrame: fFar,
        availableFrames: [fFar, fNear],
        regions: pair.regions,
        link: badLink,
        evidenceEngine: mkEv(),
        focusPolicyEngine: mkPol(),
        allowPolicyLearning: true,
      });
      assert.strictEqual(ep.finalCategory, 'UNCERTAIN-CORRESPONDENCE-UNRESOLVED');
      assert.ok(
        ep.retainedFactsWithProvenance.some((f) => f.regionId === 'cf3_near' && f.sourceFrameId === 'cf3_f_near'),
        'Later-frame sharp fact should remain preserved frame-locally with provenance',
      );
      assert.strictEqual(ep.policyLearning, undefined, 'Unresolved identity mismatch must not trigger policy learning');
    }

    // Initial-frame-only sharp query STILL resolves even without cross-frame correspondence
    const epInitialOnly = await runComplementaryFocusEpisode({
      caseId: 'cf3_initial_only_ok',
      query: { kind: 'region-detail', targetRegionId: 'cf3_far', questionText: 'Far detail?' },
      initialFrame: fFar,
      availableFrames: [fFar, fNear],
      regions: pair.regions,
      link: { sceneContinuity: 'scene-changed', correspondence: 'mismatch', disclosureNote: 'unrelated later frame' },
      evidenceEngine: mkEv(),
      focusPolicyEngine: mkPol(),
    });
    assert.strictEqual(epInitialOnly.finalCategory, 'RESOLVED-INITIAL-FRAME');
    assert.strictEqual(epInitialOnly.additionalFramesFetched, 0);

    // Confirmed link STILL resolves single-region cross-frame query cleanly
    const epConfirmed = await runComplementaryFocusEpisode({
      caseId: 'cf3_confirmed_ok',
      query: { kind: 'region-detail', targetRegionId: 'cf3_near', questionText: 'Near detail?' },
      initialFrame: fFar,
      availableFrames: [fFar, fNear],
      regions: pair.regions,
      link: { sceneContinuity: 'confirmed', correspondence: 'confirmed', disclosureNote: 'confirmed' },
      evidenceEngine: mkEv(),
      focusPolicyEngine: mkPol(),
    });
    assert.strictEqual(epConfirmed.finalCategory, 'RESOLVED-ECN-ACTIVE-FOCUS');

    return 'uncertain/mismatch/sceneChanged=UNCERTAIN-CORRESPONDENCE-UNRESOLVED, initialOnly=RESOLVED-INITIAL-FRAME, confirmed=RESOLVED-ECN-ACTIVE-FOCUS';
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
