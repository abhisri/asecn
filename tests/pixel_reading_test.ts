/**
 * Focused Verification Suite for the Pixel-Grounded OCR, Learned Observation
 * Choice, and Compositional Visual Reasoning Prototype.
 *
 * Covers:
 *   T1: Opaque-only PNG validation before OCR / crop / downsample (`alpha=0`,
 *       sparse `alpha=254`, 8-bit RGB + valid-CRC `tRNS`) with 0 OCR calls.
 *   T2: Fixed local Tesseract OCR adapter isolation, raw token provenance,
 *       honest `UNREADABLE` on sharp occluded cards, and typed `OCR-ERROR`.
 *   T3: Lazy unread-frame isolation (unselected native frame never read).
 *   T4: Protected verifier execution and immediate terminal halts
 *       (`BUDGET-BLOCKED`, `VERIFIER-UNKNOWN`) with 0 extra observations/OCR.
 *   T5: Conditional cross-frame continuity/correspondence gating for both
 *       single-region text reading and compositional tray queries.
 *   T6: Observation-policy learning from 0 rules on real calibration pixels +
 *       single-rule causal ablation changing actual answers and chosen actions.
 *   T7: Compositional OCR + 3-level pixel containment learning (`tray > box >
 *       sleeve > card`), transfer to changed text/colors/layout, and single-rule
 *       causal ablation.
 *   T8: Inconsistent observation rejection (contradictory OCR / cyclic covers).
 */

import * as assert from 'assert';
import * as zlib from 'zlib';
import { UniversalECN } from '../src/core/universalEngine';
import { DomainPack } from '../src/core/domainPack';
import { encodePngRgba } from '../src/vision/planarSceneRenderer';
import { UnsupportedTransparencyError } from '../src/vision/planarPerceptionAdapter';
import {
  DEFAULT_OVERVIEW_SHARP_THRESHOLD,
  cropNormalizedBoxFromOpaquePng,
  downsampleOpaquePng,
  renderNestedTextScenePair,
  runLocalOcrOnOpaquePng,
} from '../src/vision/localOcrAdapter';
import {
  createPixelObsPolicyPack,
  createPixelSpatialPack,
  hydratePixelSpatialFoundation,
  parsePixelObsPolicyTerm,
  parsePixelSpatialTerm,
  printPixelObsPolicyTerm,
} from '../src/vision/pixelReadingPack';
import {
  PixelReadingSceneInput,
  runPixelReadingEpisode,
} from '../src/vision/pixelReadingLoop';

// ── PNG Test Helpers (for T1 transparency probes) ────────────────────────────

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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type 2 (RGB)
  const trns = Buffer.from([0, 255, 0, 0, 0, 0]);
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + width * 3);
    raw[rowOff] = 0;
    for (let x = 0; x < width; x++) {
      raw[rowOff + 1 + x * 3] = 255;
      raw[rowOff + 2 + x * 3] = 0;
      raw[rowOff + 3 + x * 3] = 0;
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

function buildTestScene(params: {
  sceneId: string;
  text: string;
  focusMode: 'frame1_sharp_frame2_blurred' | 'frame1_blurred_frame2_sharp';
  occluded?: boolean;
  continuity?: 'confirmed' | 'uncertain' | 'mismatch';
  correspondence?: 'confirmed' | 'uncertain' | 'mismatch';
  queryKind?: 'read_region_text' | 'find_tray_for_card';
  swapTargetRight?: boolean;
}) {
  const rendered = renderNestedTextScenePair({
    stacks: [
      {
        tray: { id: 'tray_blue', rgb: [48, 98, 178] },
        box: { id: 'box_green', rgb: [46, 148, 88] },
        sleeve: { id: 'sleeve_red', rgb: [192, 62, 62] },
        cardId: 'card_left',
        printedText: params.swapTargetRight ? 'GATE 4' : params.text,
        offsetX: 0.27,
        offsetY: 0.5,
        occluded: params.swapTargetRight ? false : params.occluded,
      },
      {
        tray: { id: 'tray_gold', rgb: [204, 158, 28] },
        box: { id: 'box_navy', rgb: [34, 58, 132] },
        sleeve: { id: 'sleeve_plum', rgb: [148, 52, 128] },
        cardId: 'card_right',
        printedText: params.swapTargetRight ? params.text : 'GATE 4',
        offsetX: 0.73,
        offsetY: 0.5,
        occluded: params.swapTargetRight ? params.occluded : false,
      },
    ],
    targetStackIndex: params.swapTargetRight ? 1 : 0,
    focusMode: params.focusMode,
  });

  const scene: PixelReadingSceneInput = {
    sceneId: params.sceneId,
    anchorFrameId: `${params.sceneId}_f1`,
    otherFrameId: `${params.sceneId}_f2`,
    frame1OverviewPng: rendered.frame1OverviewPng,
    getFrame1NativePng: () => rendered.frame1NativePng,
    getFrame2NativePng: () => rendered.frame2NativePng,
    targetRegionId: rendered.cardRegionId,
    targetRegionBox: rendered.targetCardBox,
    containerPalette: rendered.allColorEntries,
    crossFrameLink: {
      sceneContinuity: params.continuity ?? 'confirmed',
      correspondence: params.correspondence ?? 'confirmed',
      sourceDisclosure: 'test-fixture',
    },
    query:
      params.queryKind === 'read_region_text'
        ? {
            kind: 'read_region_text',
            regionId: rendered.cardRegionId,
            description: `Read text on ${rendered.cardRegionId}`,
          }
        : {
            kind: 'find_tray_for_card',
            cardRegionId: rendered.cardRegionId,
            candidateTrayIds: rendered.candidateTrayIds,
            description: `Which tray holds ${rendered.cardRegionId}?`,
          },
  };
  return { rendered, scene };
}

async function runTests(): Promise<void> {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed++;
    console.log(`  PASS ${name}`);
  };

  console.log('[pixel_reading_test] Running focused checks...');

  // T1: Opaque-only PNG validation before OCR / crop / downsample
  await check('T1_opaque_only_transparency_rejected_zero_ocr_calls', () => {
    let ocrInvocations = 0;
    const countingRunner = () => {
      ocrInvocations++;
      return 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n';
    };

    // 1. Fully transparent RGBA (alpha=0)
    const rgbaZero = new Uint8Array(16 * 16 * 4);
    for (let i = 0; i < 16 * 16; i++) {
      rgbaZero[i * 4] = 220;
      rgbaZero[i * 4 + 3] = 0;
    }
    const pngAlphaZero = encodePngRgba(16, 16, rgbaZero);
    assert.throws(
      () =>
        runLocalOcrOnOpaquePng(pngAlphaZero, 'f_zero', 'native_crop', null, {
          runnerOverride: countingRunner,
        }),
      UnsupportedTransparencyError,
    );
    assert.throws(() => downsampleOpaquePng(pngAlphaZero, 2), UnsupportedTransparencyError);
    assert.throws(
      () => cropNormalizedBoxFromOpaquePng(pngAlphaZero, { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.9 }),
      UnsupportedTransparencyError,
    );

    // 2. Single sparse alpha=254 pixel
    const rgbaSparse = new Uint8Array(16 * 16 * 4).fill(255);
    rgbaSparse[(5 * 16 + 5) * 4 + 3] = 254;
    const pngSparse = encodePngRgba(16, 16, rgbaSparse);
    assert.throws(
      () =>
        runLocalOcrOnOpaquePng(pngSparse, 'f_sparse', 'native_crop', null, {
          runnerOverride: countingRunner,
        }),
      UnsupportedTransparencyError,
    );

    // 3. 8-bit RGB + valid-CRC tRNS chunk
    const pngTrns = encodeRgbPngWithTrns(16, 16);
    assert.throws(
      () =>
        runLocalOcrOnOpaquePng(pngTrns, 'f_trns', 'native_crop', null, {
          runnerOverride: countingRunner,
        }),
      UnsupportedTransparencyError,
    );

    assert.strictEqual(ocrInvocations, 0, 'OCR must not be invoked on transparent PNGs');
  });

  // T2: Fixed local OCR adapter isolation, occluded honesty, typed OCR-ERROR
  await check('T2_ocr_adapter_real_read_and_honest_failure', () => {
    const crisp = buildTestScene({
      sceneId: 't2_crisp',
      text: 'CARD K4',
      focusMode: 'frame1_sharp_frame2_blurred',
    });
    const ovCrop = cropNormalizedBoxFromOpaquePng(
      crisp.rendered.frame1OverviewPng,
      crisp.rendered.targetCardBox,
    );
    const ovOcr = runLocalOcrOnOpaquePng(ovCrop.pngBuffer, 't2_f1', 'overview', ovCrop.cropRectPx);
    assert.strictEqual(ovOcr.status, 'UNREADABLE');

    const natCrop = cropNormalizedBoxFromOpaquePng(
      crisp.rendered.frame1NativePng,
      crisp.rendered.targetCardBox,
    );
    const natOcr = runLocalOcrOnOpaquePng(
      natCrop.pngBuffer,
      't2_f1',
      'native_crop',
      natCrop.cropRectPx,
    );
    assert.strictEqual(natOcr.status, 'READABLE');
    assert.strictEqual(natOcr.normalizedText, 'CARD K4');
    assert.strictEqual(natOcr.symbolicToken, 'text_card_k4');
    assert.ok(natOcr.rawTokens.length >= 2);

    // Sharp occluded card must stay UNREADABLE
    const occ = buildTestScene({
      sceneId: 't2_occ',
      text: 'CARD B2',
      focusMode: 'frame1_sharp_frame2_blurred',
      occluded: true,
    });
    const occCrop = cropNormalizedBoxFromOpaquePng(
      occ.rendered.frame1NativePng,
      occ.rendered.targetCardBox,
    );
    const occOcr = runLocalOcrOnOpaquePng(
      occCrop.pngBuffer,
      't2_occ_f1',
      'native_crop',
      occCrop.cropRectPx,
    );
    assert.strictEqual(occOcr.status, 'UNREADABLE');
    assert.strictEqual(occOcr.symbolicToken, null);

    // Injected runner error becomes typed OCR-ERROR (no uncaught exception)
    const errOcr = runLocalOcrOnOpaquePng(natCrop.pngBuffer, 't2_err', 'native_crop', null, {
      runnerOverride: () => {
        throw new Error('simulated OCR binary timeout');
      },
    });
    assert.strictEqual(errOcr.status, 'OCR-ERROR');
    assert.ok((errOcr.error ?? '').includes('simulated OCR binary timeout'));
  });

  // Train shared policy + spatial engines once for T3-T7
  const policyLearner = new UniversalECN(createPixelObsPolicyPack(), {
    maxVerifierCalls: 120,
    maxClimbDepth: 1,
    enableSchematicProposer: true,
    enableAtomicBricks: false,
    enableGovernedAdmission: true,
    enableIndexedMatching: true,
  });
  const r1 = await policyLearner.solveWithLearning({
    name: 't_cal_crisp',
    premises: [
      parsePixelObsPolicyTerm('ocr_unreadable(c1)'),
      parsePixelObsPolicyTerm('overview_edge_crisp(c1)'),
    ],
    goal: parsePixelObsPolicyTerm('choose_obs(inspect_native_crop, c1)'),
  });
  const r2 = await policyLearner.solveWithLearning({
    name: 't_cal_soft',
    premises: [
      parsePixelObsPolicyTerm('ocr_unreadable(c2)'),
      parsePixelObsPolicyTerm('overview_edge_soft(c2)'),
    ],
    goal: parsePixelObsPolicyTerm('choose_obs(refocus_other_frame, c2)'),
  });
  const rFalse = await policyLearner.solveWithLearning({
    name: 't_cal_false',
    premises: [
      parsePixelObsPolicyTerm('ocr_unreadable(c3)'),
      parsePixelObsPolicyTerm('overview_edge_crisp(c3)'),
    ],
    goal: parsePixelObsPolicyTerm('choose_obs(refocus_other_frame, c3)'),
  });
  assert.ok(r1.finalStatus.startsWith('SOLVED-'));
  assert.ok(r2.finalStatus.startsWith('SOLVED-'));
  assert.ok(!rFalse.finalStatus.startsWith('SOLVED-'));
  const policyFreeze = policyLearner.exportFreeze();

  const mkPolicy = (maxCalls = 120) => {
    const e = new UniversalECN(createPixelObsPolicyPack(), {
      maxVerifierCalls: maxCalls,
      maxClimbDepth: 1,
      enableSchematicProposer: false,
      enableGovernedAdmission: true,
      enableIndexedMatching: true,
    });
    e.importFreeze(policyFreeze);
    return e;
  };

  const spatialBase = new UniversalECN(createPixelSpatialPack(), {
    maxVerifierCalls: 300,
    maxClimbDepth: 2,
    enableSchematicProposer: false,
    enableAtomicBricks: false,
    enableGovernedAdmission: true,
    enableIndexedMatching: true,
  });
  await spatialBase.trainFoundation(hydratePixelSpatialFoundation());
  const spatialFoundationFreeze = spatialBase.exportFreeze();
  const foundationIds = new Set(spatialFoundationFreeze.rules.map((r) => r.id));

  const spatialLearner = new UniversalECN(createPixelSpatialPack(), {
    maxVerifierCalls: 300,
    maxClimbDepth: 2,
    enableSchematicProposer: false,
    enableAtomicBricks: false,
    enableGovernedAdmission: true,
    enableIndexedMatching: true,
  });
  spatialLearner.importFreeze(spatialFoundationFreeze);
  const learnSpatial = await spatialLearner.solveWithLearning({
    name: 't_spatial_3level',
    premises: [
      parsePixelSpatialTerm('card_text_at(ft, ct, tt)'),
      parsePixelSpatialTerm('covers_xy(st, ct)'),
      parsePixelSpatialTerm('covers_xy(bt, st)'),
      parsePixelSpatialTerm('covers_xy(ot, bt)'),
    ],
    goal: parsePixelSpatialTerm('holds_text_at(ft, ot, tt)'),
  });
  assert.ok(learnSpatial.finalStatus.startsWith('SOLVED-'));
  const spatialPracticedFreeze = spatialLearner.exportFreeze();

  const mkSpatial = (freeze = spatialPracticedFreeze, maxCalls = 300) => {
    const e = new UniversalECN(createPixelSpatialPack(), {
      maxVerifierCalls: maxCalls,
      maxClimbDepth: 2,
      enableSchematicProposer: false,
      enableAtomicBricks: false,
      enableGovernedAdmission: true,
      enableIndexedMatching: true,
    });
    e.importFreeze(freeze);
    return e;
  };

  // T3: Lazy unread-frame isolation
  await check('T3_unused_frame_never_read_or_decoded', async () => {
    const crisp = buildTestScene({
      sceneId: 't3_crisp',
      text: 'CARD K4',
      focusMode: 'frame1_sharp_frame2_blurred',
    });
    let frame2Touched = false;
    const resCrisp = await runPixelReadingEpisode({
      scene: {
        ...crisp.scene,
        getFrame2NativePng: () => {
          frame2Touched = true;
          throw new Error('Frame 2 MUST NOT be accessed when inspect_native_crop is chosen');
        },
      },
      obsPolicyEngine: mkPolicy(),
      spatialEngine: mkSpatial(),
      policyMode: 'ecn_learned',
    });
    assert.strictEqual(frame2Touched, false);
    assert.strictEqual(resCrisp.status, 'RESOLVED');
    assert.strictEqual(resCrisp.chosenAction, 'inspect_native_crop');

    const blurred = buildTestScene({
      sceneId: 't3_blur',
      text: 'CARD R3',
      focusMode: 'frame1_blurred_frame2_sharp',
    });
    let frame1NativeTouched = false;
    const resBlur = await runPixelReadingEpisode({
      scene: {
        ...blurred.scene,
        getFrame1NativePng: () => {
          frame1NativeTouched = true;
          throw new Error('Frame 1 native MUST NOT be accessed when refocus_other_frame is chosen');
        },
      },
      obsPolicyEngine: mkPolicy(),
      spatialEngine: mkSpatial(),
      policyMode: 'ecn_learned',
    });
    assert.strictEqual(frame1NativeTouched, false);
    assert.strictEqual(resBlur.status, 'RESOLVED');
    assert.strictEqual(resBlur.chosenAction, 'refocus_other_frame');
  });

  // T4: Protected verifier execution & immediate terminal halts
  await check('T4_terminal_halts_zero_extra_observations_and_protected_verifier', async () => {
    const crisp = buildTestScene({
      sceneId: 't4_crisp',
      text: 'CARD K4',
      focusMode: 'frame1_sharp_frame2_blurred',
    });

    // 1. Exhausted policy budget -> BUDGET-BLOCKED with 0 extra obs & 1 OCR call (overview only)
    const zeroBudgetPolicy = mkPolicy(0);
    const resBudgetPolicy = await runPixelReadingEpisode({
      scene: crisp.scene,
      obsPolicyEngine: zeroBudgetPolicy,
      spatialEngine: mkSpatial(),
      policyMode: 'ecn_learned',
    });
    assert.strictEqual(resBudgetPolicy.status, 'BUDGET-BLOCKED');
    assert.strictEqual(resBudgetPolicy.additionalObservationsUsed, 0);
    assert.strictEqual(resBudgetPolicy.ocrCallsUsed, 1);

    // 2. Throwing policy verifier -> VERIFIER-UNKNOWN with 0 extra obs & 1 OCR call
    const basePack = createPixelObsPolicyPack();
    const throwingPolicyPack: DomainPack = {
      ...basePack,
      async verify() {
        throw new Error('simulated policy verifier crash');
      },
    };
    const throwingPolicyEng = new UniversalECN(throwingPolicyPack, {
      maxVerifierCalls: 50,
      enableSchematicProposer: false,
    });
    throwingPolicyEng.importFreeze(policyFreeze);
    const resUnknownPolicy = await runPixelReadingEpisode({
      scene: crisp.scene,
      obsPolicyEngine: throwingPolicyEng,
      spatialEngine: mkSpatial(),
      policyMode: 'ecn_learned',
    });
    assert.strictEqual(resUnknownPolicy.status, 'VERIFIER-UNKNOWN');
    assert.strictEqual(resUnknownPolicy.additionalObservationsUsed, 0);
    assert.strictEqual(resUnknownPolicy.ocrCallsUsed, 1);

    // 3. Exhausted spatial verifier budget -> BUDGET-BLOCKED (no uncaught BudgetStop)
    const resBudgetSpatial = await runPixelReadingEpisode({
      scene: crisp.scene,
      obsPolicyEngine: mkPolicy(),
      spatialEngine: mkSpatial(spatialPracticedFreeze, 0),
      policyMode: 'ecn_learned',
    });
    assert.strictEqual(resBudgetSpatial.status, 'BUDGET-BLOCKED');

    // 4. Throwing spatial verifier -> VERIFIER-UNKNOWN (no uncaught exception)
    const baseSpatialPack = createPixelSpatialPack();
    const throwingSpatialPack: DomainPack = {
      ...baseSpatialPack,
      async verify() {
        throw new Error('simulated spatial verifier crash');
      },
    };
    const throwingSpatialEng = new UniversalECN(throwingSpatialPack, {
      maxVerifierCalls: 50,
      enableSchematicProposer: false,
    });
    throwingSpatialEng.importFreeze(spatialPracticedFreeze);
    const resUnknownSpatial = await runPixelReadingEpisode({
      scene: crisp.scene,
      obsPolicyEngine: mkPolicy(),
      spatialEngine: throwingSpatialEng,
      policyMode: 'ecn_learned',
    });
    assert.strictEqual(resUnknownSpatial.status, 'VERIFIER-UNKNOWN');
  });

  // T5: Cross-frame continuity & correspondence gating (single-region & tray)
  await check('T5_cross_frame_continuity_and_correspondence_gating', async () => {
    for (const qKind of ['read_region_text', 'find_tray_for_card'] as const) {
      // correspondence = mismatch -> blocked, frameLocalRetainedText kept
      const mismatchScene = buildTestScene({
        sceneId: `t5_mismatch_${qKind}`,
        text: 'CARD R3',
        focusMode: 'frame1_blurred_frame2_sharp',
        continuity: 'confirmed',
        correspondence: 'mismatch',
        queryKind: qKind,
      });
      const resMismatch = await runPixelReadingEpisode({
        scene: mismatchScene.scene,
        obsPolicyEngine: mkPolicy(),
        spatialEngine: mkSpatial(),
        policyMode: 'ecn_learned',
      });
      assert.strictEqual(resMismatch.status, 'UNRESOLVED-CROSS-FRAME-UNCERTAIN');
      assert.strictEqual(resMismatch.answeredText, null);
      assert.strictEqual(resMismatch.answeredTrayId, null);
      assert.strictEqual(resMismatch.frameLocalRetainedText, 'CARD R3');

      // continuity = mismatch -> blocked
      const sceneChanged = buildTestScene({
        sceneId: `t5_changed_${qKind}`,
        text: 'CARD R3',
        focusMode: 'frame1_blurred_frame2_sharp',
        continuity: 'mismatch',
        correspondence: 'confirmed',
        queryKind: qKind,
      });
      const resChanged = await runPixelReadingEpisode({
        scene: sceneChanged.scene,
        obsPolicyEngine: mkPolicy(),
        spatialEngine: mkSpatial(),
        policyMode: 'ecn_learned',
      });
      assert.strictEqual(resChanged.status, 'UNRESOLVED-CROSS-FRAME-UNCERTAIN');
      assert.strictEqual(resChanged.answeredText, null);
      assert.strictEqual(resChanged.frameLocalRetainedText, 'CARD R3');
    }
  });

  // T6: Single-rule causal ablation on observation-choice rules changes ACTUAL answers & actions
  await check('T6_obs_policy_single_rule_ablation_changes_answers_and_actions', async () => {
    const cropRule = policyFreeze.rules.find((r) =>
      printPixelObsPolicyTerm(r.conclusion).includes('inspect_native_crop'),
    )!;
    const refocusRule = policyFreeze.rules.find((r) =>
      printPixelObsPolicyTerm(r.conclusion).includes('refocus_other_frame'),
    )!;
    assert.ok(cropRule && refocusRule);

    const crisp = buildTestScene({
      sceneId: 't6_crisp',
      text: 'DOCK 7',
      focusMode: 'frame1_sharp_frame2_blurred',
      swapTargetRight: true,
    });
    const blurred = buildTestScene({
      sceneId: 't6_blur',
      text: 'GATE 4',
      focusMode: 'frame1_blurred_frame2_sharp',
    });

    const pEng = mkPolicy();
    // Practiced: both solve
    const c1 = await runPixelReadingEpisode({
      scene: crisp.scene,
      obsPolicyEngine: pEng,
      spatialEngine: mkSpatial(),
      policyMode: 'ecn_learned',
    });
    assert.strictEqual(c1.status, 'RESOLVED');
    assert.strictEqual(c1.answeredText, 'DOCK 7');
    assert.strictEqual(c1.answeredTrayId, 'tray_gold');

    // Ablate cropRule -> crisp drops to UNRESOLVED-NO-LEARNED-ACTION (chosenAction=null), blurred still solves!
    pEng.deactivateRule(cropRule.id);
    const cAbl = await runPixelReadingEpisode({
      scene: crisp.scene,
      obsPolicyEngine: pEng,
      spatialEngine: mkSpatial(),
      policyMode: 'ecn_learned',
    });
    assert.strictEqual(cAbl.status, 'UNRESOLVED-NO-LEARNED-ACTION');
    assert.strictEqual(cAbl.chosenAction, null);
    assert.strictEqual(cAbl.answeredText, null);

    const bStill = await runPixelReadingEpisode({
      scene: blurred.scene,
      obsPolicyEngine: pEng,
      spatialEngine: mkSpatial(),
      policyMode: 'ecn_learned',
    });
    assert.strictEqual(bStill.status, 'RESOLVED');
    assert.strictEqual(bStill.answeredText, 'GATE 4');

    // Restore cropRule -> crisp recovers
    pEng.activateRule(cropRule.id);
    const cRest = await runPixelReadingEpisode({
      scene: crisp.scene,
      obsPolicyEngine: pEng,
      spatialEngine: mkSpatial(),
      policyMode: 'ecn_learned',
    });
    assert.strictEqual(cRest.status, 'RESOLVED');
    assert.strictEqual(cRest.answeredText, 'DOCK 7');
    assert.strictEqual(cRest.answeredTrayId, 'tray_gold');
  });

  // T7: Compositional spatial+OCR learning, transfer to new layout/text, and causal ablation
  await check('T7_compositional_spatial_ocr_learning_transfer_and_ablation', async () => {
    const compRule = spatialPracticedFreeze.rules.find((r) => !foundationIds.has(r.id))!;
    assert.ok(compRule, 'Expected a learned composite rule in spatialPracticedFreeze');

    const transferScene = buildTestScene({
      sceneId: 't7_transfer',
      text: 'DOCK 7',
      focusMode: 'frame1_blurred_frame2_sharp',
      swapTargetRight: true,
    });

    // Foundation-only shallow search fails on 3-level nesting even after OCR succeeds
    const fRes = await runPixelReadingEpisode({
      scene: transferScene.scene,
      obsPolicyEngine: mkPolicy(),
      spatialEngine: mkSpatial(spatialFoundationFreeze),
      policyMode: 'ecn_learned',
      reasoningMode: 'ecn_shallow',
    });
    assert.strictEqual(fRes.status, 'UNRESOLVED-REASONING-WALL');
    assert.strictEqual(fRes.answeredText, 'DOCK 7');
    assert.strictEqual(fRes.answeredTrayId, null);

    // Practiced shallow search solves in 1 composite step + ps02
    const sEng = mkSpatial(spatialPracticedFreeze);
    const pRes = await runPixelReadingEpisode({
      scene: transferScene.scene,
      obsPolicyEngine: mkPolicy(),
      spatialEngine: sEng,
      policyMode: 'ecn_learned',
      reasoningMode: 'ecn_shallow',
    });
    assert.strictEqual(pRes.status, 'RESOLVED');
    assert.strictEqual(pRes.answeredText, 'DOCK 7');
    assert.strictEqual(pRes.answeredTrayId, 'tray_gold');
    assert.ok(pRes.spatialRulesUsed.includes(compRule.id));

    // Ablate composite rule -> drops back to UNRESOLVED-REASONING-WALL
    sEng.deactivateRule(compRule.id);
    const aRes = await runPixelReadingEpisode({
      scene: transferScene.scene,
      obsPolicyEngine: mkPolicy(),
      spatialEngine: sEng,
      policyMode: 'ecn_learned',
      reasoningMode: 'ecn_shallow',
    });
    assert.strictEqual(aRes.status, 'UNRESOLVED-REASONING-WALL');
    assert.strictEqual(aRes.answeredTrayId, null);

    // Restore composite rule -> recovers RESOLVED
    sEng.activateRule(compRule.id);
    const rRes = await runPixelReadingEpisode({
      scene: transferScene.scene,
      obsPolicyEngine: mkPolicy(),
      spatialEngine: sEng,
      policyMode: 'ecn_learned',
      reasoningMode: 'ecn_shallow',
    });
    assert.strictEqual(rRes.status, 'RESOLVED');
    assert.strictEqual(rRes.answeredTrayId, 'tray_gold');
  });

  // T8: Inconsistent observation rejection in pixel-spatial and pixel-obs-policy packs
  await check('T8_inconsistent_premises_rejected_in_both_packs', async () => {
    const spPack = createPixelSpatialPack();
    const cyc = await spPack.verify(
      [
        parsePixelSpatialTerm('covers_xy(a, b)'),
        parsePixelSpatialTerm('covers_xy(b, a)'),
      ],
      parsePixelSpatialTerm('covers_xy(a, b)'),
    );
    assert.strictEqual(cyc.ok, false);
    assert.ok((cyc.detail ?? '').startsWith('INCONSISTENT-PREMISES:'));

    const contraOcr = await spPack.verify(
      [
        parsePixelSpatialTerm('observed_ocr(f1, c1, text_a)'),
        parsePixelSpatialTerm('observed_ocr(f2, c1, text_b)'),
        parsePixelSpatialTerm('scene_continuity_confirmed(f1, f2)'),
        parsePixelSpatialTerm('correspondence_confirmed(f1, f2)'),
      ],
      parsePixelSpatialTerm('card_text_at(f1, c1, text_a)'),
    );
    assert.strictEqual(contraOcr.ok, false);
    assert.ok((contraOcr.detail ?? '').startsWith('INCONSISTENT-PREMISES:'));

    const obsPack = createPixelObsPolicyPack({
      overviewSharpThreshold: DEFAULT_OVERVIEW_SHARP_THRESHOLD,
    });
    const contraObs = await obsPack.verify(
      [
        parsePixelObsPolicyTerm('ocr_unreadable(r1)'),
        parsePixelObsPolicyTerm('overview_edge_crisp(r1)'),
        parsePixelObsPolicyTerm('overview_edge_soft(r1)'),
      ],
      parsePixelObsPolicyTerm('choose_obs(inspect_native_crop, r1)'),
    );
    assert.strictEqual(contraObs.ok, false);
    assert.ok((contraObs.detail ?? '').startsWith('INCONSISTENT-PREMISES:'));
  });

  console.log(`[pixel_reading_test] ALL ${passed}/8 CHECKS PASSED`);
}

runTests().catch((err) => {
  console.error('[pixel_reading_test] FAILED:', err);
  process.exit(1);
});
