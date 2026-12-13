/**
 * Bounded Pixel-Grounded OCR, Learned Observation Choice, and Compositional
 * Visual Reasoning Development Prototype.
 *
 * Uses the unchanged shared `UniversalECN` core (`src/core/universalEngine.ts`,
 * zero edits) across two domain-sliced packs:
 *   1. `pixel-obs-policy`: learns 1-step observation preferences
 *      (`inspect_native_crop` vs. `refocus_other_frame`) from 0 rules using
 *      pixel-measured overview sharpness (`overview_edge_crisp` vs.
 *      `overview_edge_soft`) and real local Tesseract OCR on calibration PNGs.
 *   2. `pixel-spatial`: combines real OCR-derived text facts (`observed_ocr`),
 *      cross-frame continuity/correspondence gates, and pixel-detected local
 *      containment (`covers_xy`), learning a reusable multi-level containment
 *      composition (`tray > box > sleeve > card`) during practice and applying
 *      it to changed labels, colors, and layouts.
 *
 * Explicit disclosures:
 *   - Real beach/can photographs are EXPOSED DEVELOPMENT MATERIAL, never a
 *     blind generalization benchmark. Raw Tesseract OCR output is reported
 *     unchanged; failed OCR remains unresolved and is never replaced by stored
 *     labels.
 *   - Rendered text panels are visible development fixtures with evaluator-side
 *     ground truth kept outside OCR and queries.
 *   - Target region bounding boxes and cross-frame continuity/correspondence
 *     statuses are explicitly disclosed supplied scaffolding.
 *   - A disclosed hand-coded sharpness heuristic ties the learned 1-step
 *     observation chooser on this binary feature split; that tie is reported
 *     explicitly alongside the single-action fixed heuristics and single-rule
 *     causal ablations.
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { EngineFreeze, UniversalECN } from '../src/core/universalEngine';
import {
  DEFAULT_MIN_OCR_CONFIDENCE,
  DEFAULT_OCR_PSM,
  DEFAULT_OVERVIEW_SHARP_THRESHOLD,
  DEFAULT_TESSERACT_BINARY,
  NestedTrayStackSpec,
  detectTesseractVersion,
  downsampleOpaquePng,
  renderNestedTextScenePair,
} from '../src/vision/localOcrAdapter';
import {
  createPixelObsPolicyPack,
  createPixelSpatialPack,
  hydratePixelSpatialFoundation,
  parsePixelObsPolicyTerm,
  parsePixelSpatialTerm,
  printPixelObsPolicyTerm,
  printPixelSpatialTerm,
} from '../src/vision/pixelReadingPack';
import {
  PixelObsPolicyMode,
  PixelReadingEpisodeResult,
  PixelReadingSceneInput,
  runPixelReadingEpisode,
} from '../src/vision/pixelReadingLoop';
import { decodeAndValidateOpaquePng } from '../src/vision/planarPerceptionAdapter';

export const REAL_PHOTO_SOURCES = Object.freeze({
  photo1Png: path.resolve(__dirname, '../data/goa/dev5_real_photo1_upright.png'),
  photo1ExpectedSha256: '0b77de181f2dbbd08fbf15cc6a6252f80f84afd2b09b339e4447a8be34541910',
  photo2Png: path.resolve(__dirname, '../data/goa/dev5_real_photo2_upright.png'),
  photo2ExpectedSha256: '4cb3e4c2ab722d00e3c0c4bb344f749ac6d02f75f121661995648653bdcb6ef9',
});

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function loadUprightPng(srcPng: string, outPng: string): Buffer {
  const buf = fs.readFileSync(srcPng);
  decodeAndValidateOpaquePng(buf);
  fs.writeFileSync(outPng, buf);
  return buf;
}

export interface EvaluatorExpectation {
  readonly sceneId: string;
  readonly category:
    | 'crisp_needs_native_crop'
    | 'defocused_needs_refocus'
    | 'real_photo_exposed_ocr_limit'
    | 'unresolvable_occluded'
    | 'cross_frame_uncertain';
  readonly expectedStatus: PixelReadingEpisodeResult['status'];
  readonly expectedAction: 'inspect_native_crop' | 'refocus_other_frame' | null;
  readonly expectedText: string | null;
  readonly expectedTrayId: string | null;
  readonly notes: string;
}

export interface DevSceneBundle {
  readonly scene: PixelReadingSceneInput;
  readonly expectation: EvaluatorExpectation;
  readonly overviewPngFile: string;
}

function buildRenderedDevScene(params: {
  readonly sceneId: string;
  readonly stacks: readonly NestedTrayStackSpec[];
  readonly targetStackIndex: number;
  readonly focusMode: 'frame1_sharp_frame2_blurred' | 'frame1_blurred_frame2_sharp' | 'both_blurred';
  readonly continuity: 'confirmed' | 'uncertain' | 'mismatch';
  readonly correspondence: 'confirmed' | 'uncertain' | 'mismatch';
  readonly expectation: EvaluatorExpectation;
  readonly imagesDir: string;
}): DevSceneBundle {
  const rendered = renderNestedTextScenePair({
    stacks: params.stacks,
    targetStackIndex: params.targetStackIndex,
    focusMode: params.focusMode,
  });

  const overviewFile = `${params.sceneId}_overview.png`;
  fs.writeFileSync(path.join(params.imagesDir, overviewFile), rendered.frame1OverviewPng);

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
      sceneContinuity: params.continuity,
      correspondence: params.correspondence,
      sourceDisclosure: 'supplied-development-scene-declaration',
    },
    query: {
      kind: 'find_tray_for_card',
      cardRegionId: rendered.cardRegionId,
      candidateTrayIds: rendered.candidateTrayIds,
      description: `Read the text on ${rendered.cardRegionId} and determine which outer tray (${rendered.candidateTrayIds.join(' or ')}) contains it.`,
    },
  };

  return {
    scene,
    expectation: params.expectation,
    overviewPngFile: overviewFile,
  };
}

function evaluateMatch(
  res: PixelReadingEpisodeResult,
  exp: EvaluatorExpectation,
): { readonly exactMatch: boolean; readonly answerCorrect: boolean } {
  const statusOk = res.status === exp.expectedStatus;
  const textOk = exp.expectedText === null ? res.answeredText === null : res.answeredText === exp.expectedText;
  const trayOk =
    exp.expectedTrayId === null ? res.answeredTrayId === null : res.answeredTrayId === exp.expectedTrayId;
  const actionOk = exp.expectedAction === null ? true : res.chosenAction === exp.expectedAction;
  const answerCorrect = statusOk && textOk && trayOk;
  return {
    exactMatch: answerCorrect && actionOk,
    answerCorrect,
  };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderHtmlReport(summary: any): string {
  const rowsHtml = summary.primaryEvaluations
    .map((item: any) => {
      const ovImg = item.overviewPngFile
        ? `<img src="images/${escapeHtml(item.overviewPngFile)}" alt="overview" class="thumb" />`
        : '<em>none</em>';
      const cropImg = item.postActionCropFile
        ? `<img src="images/${escapeHtml(item.postActionCropFile)}" alt="post-action crop" class="thumb" />`
        : '<em>no crop taken</em>';
      const badgeClass =
        item.result.status === 'RESOLVED'
          ? 'ok'
          : item.result.status.startsWith('UNRESOLVED')
            ? 'warn'
            : 'err';
      const rawOcrStr = item.result.postActionOcr
        ? item.result.postActionOcr.rawTokens.length > 0
          ? item.result.postActionOcr.rawTokens
              .map((t: any) => `${t.text} (${t.confidence}%)`)
              .join(', ')
          : '(no raw OCR tokens)'
        : '(not invoked)';

      return `
      <div class="card" id="${escapeHtml(item.sceneId)}">
        <div class="card-head">
          <h3>${escapeHtml(item.sceneId)} <span class="cat">${escapeHtml(item.expectation.category)}</span></h3>
          <span class="badge ${badgeClass}">${escapeHtml(item.result.status)}</span>
        </div>
        <p class="desc"><strong>Query (answer-free):</strong> ${escapeHtml(item.result.query.description)}</p>
        <div class="grid">
          <div>
            <div class="lbl">1. Starting Low-Res Overview</div>
            ${ovImg}
            <div class="meta">Laplacian: <code>${item.result.overviewLaplacianEnergy}</code> (threshold ${item.result.overviewSharpThreshold}) &rarr; <code>${escapeHtml(item.result.overviewFeature)}</code></div>
            <div class="meta">Overview OCR: <code>${escapeHtml(item.result.overviewOcr.status)}</code> raw="${escapeHtml(item.result.overviewOcr.combinedRawText)}"</div>
          </div>
          <div>
            <div class="lbl">2. Chosen 1-Step Observation</div>
            <div class="meta">Action: <code>${escapeHtml(String(item.result.chosenAction))}</code></div>
            <div class="meta">Selected by: <code>${escapeHtml(item.result.selectedBy)}</code></div>
            <div class="meta">Frames read: <code>${escapeHtml(item.result.framesRead.join(', '))}</code></div>
            <div class="meta">OCR calls: <code>${item.result.ocrCallsUsed}</code> | Elapsed: <code>${item.result.elapsedMs} ms</code></div>
          </div>
          <div>
            <div class="lbl">3. Resulting Pixels &amp; Raw OCR Evidence</div>
            ${cropImg}
            <div class="meta">Post-action OCR status: <code>${escapeHtml(item.result.postActionOcr?.status ?? 'N/A')}</code></div>
            <div class="meta">Raw Tesseract tokens: <code>${escapeHtml(rawOcrStr)}</code></div>
            <div class="meta">Normalized text: <code>${escapeHtml(String(item.result.answeredText ?? item.result.frameLocalRetainedText ?? 'none'))}</code></div>
          </div>
        </div>
        <div class="trace">
          <div><strong>Pixel-detected covers_xy:</strong> <code>${escapeHtml(item.result.pixelDerivedCovers.map((r: any) => `${r.outer}>${r.inner}`).join(', ') || 'none')}</code></div>
          <div><strong>ECN answer:</strong> text=<code>${escapeHtml(String(item.result.answeredText))}</code>, tray=<code>${escapeHtml(String(item.result.answeredTrayId))}</code> | <strong>Evaluator match:</strong> <code>${item.match.exactMatch ? 'MATCH' : 'MISMATCH'}</code></div>
          <div><strong>Spatial proof steps:</strong> <code>${escapeHtml(item.result.spatialProofSteps.join(' ; ') || 'none')}</code></div>
          <div><strong>Explanation:</strong> ${escapeHtml(item.result.explanation)}</div>
        </div>
      </div>`;
    })
    .join('\n');

  const compRows = summary.policyComparison
    .map(
      (c: any) => `<tr>
        <td><code>${escapeHtml(c.policyMode)}</code></td>
        <td>${c.resolvableRenderedSolved}/${c.resolvableRenderedTotal}</td>
        <td>${c.allDevMatches}/${c.allDevTotal}</td>
        <td>${c.totalAdditionalObservations}</td>
        <td>${c.totalSceneOcrCalls} scene + ${c.totalPolicyVerifierOcrCalls} policy-verify = <strong>${c.totalOcrCalls}</strong></td>
        <td>${c.totalElapsedMs} ms</td>
      </tr>`,
    )
    .join('\n');

  const reasoningRows = summary.reasoningComparison
    .map(
      (r: any) => `<tr>
        <td><code>${escapeHtml(r.arm)}</code></td>
        <td>${r.resolvableNestedSolved}/${r.resolvableNestedTotal}</td>
        <td>${r.totalSpatialVerifierCalls}</td>
        <td>${r.totalSpatialNodesExpanded}</td>
        <td>${r.totalElapsedMs} ms</td>
      </tr>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>ASECN v0.1.0 Pixel-Grounded OCR &amp; Compositional Reasoning Prototype</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 24px; color: #1e293b; background: #f8fafc; line-height: 1.45; }
  h1, h2, h3 { margin: 0 0 10px 0; }
  .banner { background: #fff; border: 1px solid #cbd5e1; border-left: 5px solid #2563eb; padding: 14px 18px; border-radius: 6px; margin-bottom: 18px; }
  .note { background: #fffbeb; border: 1px solid #fde68a; padding: 12px 16px; border-radius: 6px; margin-bottom: 18px; }
  table { border-collapse: collapse; width: 100%; background: #fff; margin: 12px 0 22px 0; font-size: 14px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  th { background: #f1f5f9; }
  .card { background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px; margin-bottom: 16px; }
  .card-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
  .cat { font-size: 12px; font-weight: 500; color: #475569; background: #e2e8f0; padding: 2px 8px; border-radius: 99px; margin-left: 8px; }
  .badge { font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 99px; }
  .badge.ok { background: #dcfce7; color: #166534; }
  .badge.warn { background: #fef3c7; color: #92400e; }
  .badge.err { background: #fee2e2; color: #991b1b; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin: 10px 0; }
  .lbl { font-weight: 700; font-size: 13px; margin-bottom: 6px; color: #334155; }
  .thumb { max-width: 100%; max-height: 150px; border: 1px solid #94a3b8; border-radius: 4px; background: #e2e8f0; display: block; margin-bottom: 6px; }
  .meta { font-size: 12px; color: #334155; margin-bottom: 3px; }
  .trace { background: #f8fafc; border-top: 1px solid #e2e8f0; padding-top: 8px; margin-top: 8px; font-size: 12px; }
  code { background: #f1f5f9; padding: 1px 4px; border-radius: 3px; font-size: 12px; }
  summary {cursor:pointer;font-weight:650;color:#075e62;padding:10px 0}
  body {max-width:1120px;margin:24px auto;padding:0 18px;overflow-wrap:anywhere}
  table {display:block;overflow:auto;max-width:100%}
  .card-head {flex-wrap:wrap}
  @media(max-width:760px){.grid{grid-template-columns:1fr}.card-head{display:block}.badge{display:inline-block}.cat{margin:5px 0}h1{font-size:24px}.thumb{max-height:230px}}
</style>
</head>
<body>
  <h1>ASECN v0.1.0 — Pixel-Grounded OCR, Observation Choice &amp; Compositional Reasoning</h1>
  <p><a href="#dev5_real_beach_can_pair">Go to the Goa photographs</a> · <a href="#scenes">Compare all seven cases</a></p>
  <div class="banner">
    <strong>OCR Backend:</strong> <code>${escapeHtml(summary.ocrBackend.name)}</code> (${escapeHtml(summary.ocrBackend.version)}), fixed settings <code>${escapeHtml(summary.ocrBackend.settings.join(' '))}</code>, min confidence <code>${summary.ocrBackend.minTokenConfidence}%</code>.<br/>
    <strong>Shared Core:</strong> Unchanged <code>src/core/universalEngine.ts</code> (0 core edits).<br/>
    <strong>Practice Costs (reported separately):</strong>
    Policy learning (2 calibration tasks from 0 rules): <code>${summary.practice.obsPolicy.verifierCalls}</code> verifier calls, <code>${summary.practice.obsPolicy.ocrCalls}</code> OCR calls, <code>${summary.practice.obsPolicy.elapsedMs} ms</code>, admitted <code>${summary.practice.obsPolicy.admittedRuleIds.join(', ')}</code>.<br/>
    Compositional spatial learning (1 nested-container task from 4 minimal 1-step axioms): <code>${summary.practice.spatialComposition.verifierCalls}</code> verifier calls, <code>${summary.practice.spatialComposition.elapsedMs} ms</code>, admitted <code>${summary.practice.spatialComposition.admittedRuleIds.join(', ')}</code>.
  </div>
  <div class="note">
    <strong>What the demonstration measures</strong><br/>
    ECN chooses a second observation. Tesseract reads the pixels. The developer supplies the target areas and whether the two frames correspond.
    On the Goa pair, check the recorded action and the raw OCR tokens below. The green check compares the outcome with an expected status. An expected refusal can pass even when no label was read.
  </div>

  <details><summary>Show the policy comparisons, costs and removal tests</summary>
  <h2>1. Observation-Policy Comparison (1-Additional-Observation Budget)</h2>
  <table>
    <thead><tr><th>Policy Arm</th><th>Resolvable Rendered Solved</th><th>All 7 Dev Expectations Matched</th><th>Additional Obs Used</th><th>Total OCR Calls</th><th>Elapsed</th></tr></thead>
    <tbody>${compRows}</tbody>
  </table>

  <h2>2. Compositional Spatial + OCR Reasoning Comparison</h2>
  <table>
    <thead><tr><th>Reasoning Arm (same learned obs policy &amp; real OCR)</th><th>Resolvable Nested Trays Solved</th><th>Spatial Verifier Calls</th><th>Nodes Expanded</th><th>Elapsed</th></tr></thead>
    <tbody>${reasoningRows}</tbody>
  </table>

  <h2>3. Single-Rule Causal Ablations (Actual Answers &amp; Actions)</h2>
  <table>
    <thead><tr><th>Ablation Check</th><th>Practiced</th><th>After Removing Rule</th><th>After Restoring Rule</th></tr></thead>
    <tbody>
      <tr><td>Obs policy rule <code>${escapeHtml(summary.ablations.obsCropRule.ruleId)}</code> (crisp scenes dev1, dev2)</td><td>${summary.ablations.obsCropRule.practicedSolved}/2</td><td>${summary.ablations.obsCropRule.ablatedSolved}/2 (actions: ${escapeHtml(summary.ablations.obsCropRule.ablatedActions.join(', '))})</td><td>${summary.ablations.obsCropRule.restoredSolved}/2</td></tr>
      <tr><td>Obs policy rule <code>${escapeHtml(summary.ablations.obsRefocusRule.ruleId)}</code> (defocused scenes dev3, dev4)</td><td>${summary.ablations.obsRefocusRule.practicedSolved}/2</td><td>${summary.ablations.obsRefocusRule.ablatedSolved}/2 (actions: ${escapeHtml(summary.ablations.obsRefocusRule.ablatedActions.join(', '))})</td><td>${summary.ablations.obsRefocusRule.restoredSolved}/2</td></tr>
      <tr><td>Spatial composition rule <code>${escapeHtml(summary.ablations.spatialCompositeRule.ruleId)}</code> (all 4 nested trays)</td><td>${summary.ablations.spatialCompositeRule.practicedSolved}/4</td><td>${summary.ablations.spatialCompositeRule.ablatedSolved}/4</td><td>${summary.ablations.spatialCompositeRule.restoredSolved}/4</td></tr>
    </tbody>
  </table>

  </details>
  <h2 id="scenes">Seven scenes · observation, action and result</h2>
  ${rowsHtml}
</body>
</html>`;
}

export async function runPixelReadingDemo(outDir: string): Promise<any> {
  fs.mkdirSync(outDir, { recursive: true });
  const imagesDir = path.join(outDir, 'images');
  fs.mkdirSync(imagesDir, { recursive: true });

  if (detectTesseractVersion() === 'unavailable') {
    throw new Error('This live run requires Tesseract with English language data. Set ECN_TESSERACT or add tesseract to PATH. The saved offline demo works without it.');
  }
  // Verify both bundled PNGs before using their pixels.
  const photo1Sha = sha256File(REAL_PHOTO_SOURCES.photo1Png);
  const photo2Sha = sha256File(REAL_PHOTO_SOURCES.photo2Png);
  if (photo1Sha !== REAL_PHOTO_SOURCES.photo1ExpectedSha256) {
    throw new Error(`photo-1 SHA mismatch: ${photo1Sha}`);
  }
  if (photo2Sha !== REAL_PHOTO_SOURCES.photo2ExpectedSha256) {
    throw new Error(`photo-2 SHA mismatch: ${photo2Sha}`);
  }

  // ── Practice Phase 1: Learn Observation-Selection Rules from 0 Rules ──────
  let practicePolicyOcrCalls = 0;
  const obsPolicyPack = createPixelObsPolicyPack({
    overviewSharpThreshold: DEFAULT_OVERVIEW_SHARP_THRESHOLD,
    onCalibrationOcrCall: () => {
      practicePolicyOcrCalls++;
    },
  });
  const obsPolicyLearner = new UniversalECN(obsPolicyPack, {
    maxVerifierCalls: 120,
    maxClimbDepth: 1,
    enableSchematicProposer: true,
    enableAtomicBricks: false,
    enableAutoContradictionGuards: false,
    enableGovernedAdmission: true,
    enableCostLedger: true,
    enableIndexedMatching: true,
  });

  const tPolicy0 = Date.now();
  const pCrop = await obsPolicyLearner.solveWithLearning({
    name: 'cal_practice_crisp_native_crop',
    premises: [
      parsePixelObsPolicyTerm('ocr_unreadable(cal_reg_1)'),
      parsePixelObsPolicyTerm('overview_edge_crisp(cal_reg_1)'),
    ],
    goal: parsePixelObsPolicyTerm('choose_obs(inspect_native_crop, cal_reg_1)'),
  });
  const pRefocus = await obsPolicyLearner.solveWithLearning({
    name: 'cal_practice_soft_refocus',
    premises: [
      parsePixelObsPolicyTerm('ocr_unreadable(cal_reg_2)'),
      parsePixelObsPolicyTerm('overview_edge_soft(cal_reg_2)'),
    ],
    goal: parsePixelObsPolicyTerm('choose_obs(refocus_other_frame, cal_reg_2)'),
  });
  // Negative control: mismatched action on real calibration pixels MUST be rejected
  const pFalseMismatch = await obsPolicyLearner.solveWithLearning({
    name: 'cal_practice_false_crisp_refocus',
    premises: [
      parsePixelObsPolicyTerm('ocr_unreadable(cal_reg_3)'),
      parsePixelObsPolicyTerm('overview_edge_crisp(cal_reg_3)'),
    ],
    goal: parsePixelObsPolicyTerm('choose_obs(refocus_other_frame, cal_reg_3)'),
  });
  const policyPracticeElapsedMs = Date.now() - tPolicy0;
  const policyPracticeVerifierCalls = obsPolicyLearner.verifier.calls;

  if (
    !pCrop.finalStatus.startsWith('SOLVED-') ||
    !pRefocus.finalStatus.startsWith('SOLVED-')
  ) {
    throw new Error(
      `Observation policy practice failed: pCrop=${pCrop.finalStatus}, pRefocus=${pRefocus.finalStatus}`,
    );
  }
  if (pFalseMismatch.finalStatus.startsWith('SOLVED-')) {
    throw new Error('Negative control failed: mismatched calibration action was accepted!');
  }

  const obsPolicyFreeze: EngineFreeze = obsPolicyLearner.exportFreeze();
  const admittedObsRules = obsPolicyFreeze.rules.map((r) => ({
    id: r.id,
    origin: r.origin,
    premises: r.premises.map(printPixelObsPolicyTerm),
    conclusion: printPixelObsPolicyTerm(r.conclusion),
  }));

  const makeObsPolicyEngine = (
    freeze: EngineFreeze,
    onCalibrationOcrCall?: () => void,
  ): UniversalECN => {
    const pack = createPixelObsPolicyPack({
      overviewSharpThreshold: DEFAULT_OVERVIEW_SHARP_THRESHOLD,
      onCalibrationOcrCall,
    });
    const eng = new UniversalECN(pack, {
      maxVerifierCalls: 120,
      maxClimbDepth: 1,
      enableSchematicProposer: false,
      enableAtomicBricks: false,
      enableAutoContradictionGuards: false,
      enableGovernedAdmission: true,
      enableCostLedger: true,
      enableIndexedMatching: true,
    });
    eng.importFreeze(freeze);
    return eng;
  };

  // ── Practice Phase 2: Learn Multi-Level Spatial+OCR Composition ───────────
  const spatialFoundation = hydratePixelSpatialFoundation();
  const baseSpatialEng = new UniversalECN(createPixelSpatialPack(), {
    maxVerifierCalls: 300,
    maxClimbDepth: 2,
    maxBranchesPerNode: 8,
    enableSchematicProposer: false,
    enableAtomicBricks: false,
    enableAutoContradictionGuards: false,
    enableGovernedAdmission: true,
    enableCostLedger: true,
    enableIndexedMatching: true,
  });
  await baseSpatialEng.trainFoundation(spatialFoundation);
  const spatialFoundationFreeze: EngineFreeze = baseSpatialEng.exportFreeze();

  const makeSpatialEngine = (freeze: EngineFreeze = spatialFoundationFreeze): UniversalECN => {
    const pack = createPixelSpatialPack();
    const eng = new UniversalECN(pack, {
      maxVerifierCalls: 300,
      maxClimbDepth: 2,
      maxBranchesPerNode: 8,
      enableSchematicProposer: false,
      enableAtomicBricks: false,
      enableAutoContradictionGuards: false,
      enableGovernedAdmission: true,
      enableCostLedger: true,
      enableIndexedMatching: true,
    });
    eng.importFreeze(freeze);
    return eng;
  };

  const spatialLearner = makeSpatialEngine(spatialFoundationFreeze);
  const tSpatial0 = Date.now();
  // Confirm depth-2 cold search genuinely fails on 3-step containment chain first
  const coldCheckBeforePractice = await spatialLearner.solveCold({
    name: 'spatial_cold_wall_before_practice',
    premises: [
      parsePixelSpatialTerm('card_text_at(f_train, c_train, tok_train)'),
      parsePixelSpatialTerm('covers_xy(s_train, c_train)'),
      parsePixelSpatialTerm('covers_xy(b_train, s_train)'),
      parsePixelSpatialTerm('covers_xy(o_train, b_train)'),
    ],
    goal: parsePixelSpatialTerm('holds_text_at(f_train, o_train, tok_train)'),
  });
  const spatialLearnReport = await spatialLearner.solveWithLearning({
    name: 'spatial_practice_3level_containment',
    premises: [
      parsePixelSpatialTerm('card_text_at(f_train, c_train, tok_train)'),
      parsePixelSpatialTerm('covers_xy(s_train, c_train)'),
      parsePixelSpatialTerm('covers_xy(b_train, s_train)'),
      parsePixelSpatialTerm('covers_xy(o_train, b_train)'),
    ],
    goal: parsePixelSpatialTerm('holds_text_at(f_train, o_train, tok_train)'),
  });
  const spatialPracticeElapsedMs = Date.now() - tSpatial0;
  const spatialPracticeVerifierCalls = spatialLearner.verifier.calls;

  if (coldCheckBeforePractice.status.startsWith('SOLVED-')) {
    throw new Error('Expected 3-level containment wall to fail cold depth-2 search before practice');
  }
  if (!spatialLearnReport.finalStatus.startsWith('SOLVED-')) {
    throw new Error(`Spatial composition practice failed: ${spatialLearnReport.finalStatus}`);
  }

  const spatialPracticedFreeze: EngineFreeze = spatialLearner.exportFreeze();
  const foundationRuleIds = new Set(spatialFoundationFreeze.rules.map((f) => f.id));
  const learnedSpatialRules = spatialPracticedFreeze.rules
    .filter((r) => !foundationRuleIds.has(r.id))
    .map((r) => ({
      id: r.id,
      origin: r.origin,
      premises: r.premises.map(printPixelSpatialTerm),
      conclusion: printPixelSpatialTerm(r.conclusion),
    }));

  if (learnedSpatialRules.length === 0) {
    throw new Error('Expected at least one learned composite rule from spatial practice');
  }

  // ── Construct Development Evaluation Scenes (7 scenes) ────────────────────
  const devBundles: DevSceneBundle[] = [
    // dev1: crisp overview -> inspect_native_crop -> "CARD K4" -> tray_blue
    buildRenderedDevScene({
      sceneId: 'dev1_crisp_nested_k4',
      stacks: [
        {
          tray: { id: 'tray_blue', rgb: [48, 98, 178] },
          box: { id: 'box_green', rgb: [46, 148, 88] },
          sleeve: { id: 'sleeve_red', rgb: [192, 62, 62] },
          cardId: 'card_left',
          printedText: 'CARD K4',
          offsetX: 0.27,
          offsetY: 0.5,
        },
        {
          tray: { id: 'tray_purple', rgb: [122, 64, 168] },
          box: { id: 'box_orange', rgb: [212, 128, 38] },
          sleeve: { id: 'sleeve_teal', rgb: [36, 146, 152] },
          cardId: 'card_right',
          printedText: 'GATE 4',
          offsetX: 0.73,
          offsetY: 0.5,
        },
      ],
      targetStackIndex: 0,
      focusMode: 'frame1_sharp_frame2_blurred',
      continuity: 'confirmed',
      correspondence: 'confirmed',
      imagesDir,
      expectation: {
        sceneId: 'dev1_crisp_nested_k4',
        category: 'crisp_needs_native_crop',
        expectedStatus: 'RESOLVED',
        expectedAction: 'inspect_native_crop',
        expectedText: 'CARD K4',
        expectedTrayId: 'tray_blue',
        notes: 'Small crisp card at 6x overview needs native 1x crop + 3-level containment composition.',
      },
    }),

    // dev2: changed layout (right side), changed colors, changed text "DOCK 7"
    buildRenderedDevScene({
      sceneId: 'dev2_crisp_nested_d7',
      stacks: [
        {
          tray: { id: 'tray_crimson', rgb: [176, 44, 72] },
          box: { id: 'box_cyan', rgb: [38, 162, 198] },
          sleeve: { id: 'sleeve_olive', rgb: [112, 138, 42] },
          cardId: 'card_a',
          printedText: 'CARD B2',
          offsetX: 0.27,
          offsetY: 0.5,
        },
        {
          tray: { id: 'tray_gold', rgb: [204, 158, 28] },
          box: { id: 'box_navy', rgb: [34, 58, 132] },
          sleeve: { id: 'sleeve_plum', rgb: [148, 52, 128] },
          cardId: 'card_b',
          printedText: 'DOCK 7',
          offsetX: 0.73,
          offsetY: 0.5,
        },
      ],
      targetStackIndex: 1,
      focusMode: 'frame1_sharp_frame2_blurred',
      continuity: 'confirmed',
      correspondence: 'confirmed',
      imagesDir,
      expectation: {
        sceneId: 'dev2_crisp_nested_d7',
        category: 'crisp_needs_native_crop',
        expectedStatus: 'RESOLVED',
        expectedAction: 'inspect_native_crop',
        expectedText: 'DOCK 7',
        expectedTrayId: 'tray_gold',
        notes: 'Transfer to changed text, colors, and swapped right-side tray layout.',
      },
    }),

    // dev3: defocused overview -> refocus_other_frame -> "CARD R3" -> tray_purple
    buildRenderedDevScene({
      sceneId: 'dev3_defocused_nested_r3',
      stacks: [
        {
          tray: { id: 'tray_blue', rgb: [48, 98, 178] },
          box: { id: 'box_green', rgb: [46, 148, 88] },
          sleeve: { id: 'sleeve_red', rgb: [192, 62, 62] },
          cardId: 'card_l',
          printedText: 'CARD B2',
          offsetX: 0.27,
          offsetY: 0.5,
        },
        {
          tray: { id: 'tray_purple', rgb: [122, 64, 168] },
          box: { id: 'box_orange', rgb: [212, 128, 38] },
          sleeve: { id: 'sleeve_teal', rgb: [36, 146, 152] },
          cardId: 'card_r',
          printedText: 'CARD R3',
          offsetX: 0.73,
          offsetY: 0.5,
        },
      ],
      targetStackIndex: 1,
      focusMode: 'frame1_blurred_frame2_sharp',
      continuity: 'confirmed',
      correspondence: 'confirmed',
      imagesDir,
      expectation: {
        sceneId: 'dev3_defocused_nested_r3',
        category: 'defocused_needs_refocus',
        expectedStatus: 'RESOLVED',
        expectedAction: 'refocus_other_frame',
        expectedText: 'CARD R3',
        expectedTrayId: 'tray_purple',
        notes: 'Defocused Frame 1 requires refocusing to Frame 2, then cross-frame OCR transfer + 3-level containment.',
      },
    }),

    // dev4: defocused overview -> refocus_other_frame -> "GATE 4" -> tray_slate (left side)
    buildRenderedDevScene({
      sceneId: 'dev4_defocused_nested_g4',
      stacks: [
        {
          tray: { id: 'tray_slate', rgb: [72, 92, 118] },
          box: { id: 'box_amber', rgb: [218, 142, 34] },
          sleeve: { id: 'sleeve_forest', rgb: [34, 118, 68] },
          cardId: 'card_x',
          printedText: 'GATE 4',
          offsetX: 0.27,
          offsetY: 0.5,
        },
        {
          tray: { id: 'tray_berry', rgb: [158, 42, 102] },
          box: { id: 'box_sky', rgb: [64, 152, 218] },
          sleeve: { id: 'sleeve_bronze', rgb: [148, 98, 48] },
          cardId: 'card_y',
          printedText: 'DOCK 7',
          offsetX: 0.73,
          offsetY: 0.5,
        },
      ],
      targetStackIndex: 0,
      focusMode: 'frame1_blurred_frame2_sharp',
      continuity: 'confirmed',
      correspondence: 'confirmed',
      imagesDir,
      expectation: {
        sceneId: 'dev4_defocused_nested_g4',
        category: 'defocused_needs_refocus',
        expectedStatus: 'RESOLVED',
        expectedAction: 'refocus_other_frame',
        expectedText: 'GATE 4',
        expectedTrayId: 'tray_slate',
        notes: 'Defocused Frame 1 on swapped left layout with changed text and colors.',
      },
    }),
  ];

  // dev5: Exposed real beach/can photograph pair (honest OCR reporting!)
  const realP1NativePath = path.join(imagesDir, 'dev5_real_photo1_upright.png');
  const realP2NativePath = path.join(imagesDir, 'dev5_real_photo2_upright.png');
  const realP1NativePng = loadUprightPng(REAL_PHOTO_SOURCES.photo1Png, realP1NativePath);
  const realP2NativePng = loadUprightPng(REAL_PHOTO_SOURCES.photo2Png, realP2NativePath);
  const realP1OverviewPng = downsampleOpaquePng(realP1NativePng, 4);
  const realOverviewFile = 'dev5_real_beach_can_overview.png';
  fs.writeFileSync(path.join(imagesDir, realOverviewFile), realP1OverviewPng);

  devBundles.push({
    scene: {
      sceneId: 'dev5_real_beach_can_pair',
      anchorFrameId: 'photo1_bg_sharp',
      otherFrameId: 'photo2_can_sharp',
      frame1OverviewPng: realP1OverviewPng,
      getFrame1NativePng: () => realP1NativePng,
      getFrame2NativePng: () => realP2NativePng,
      targetRegionId: 'region_fg_can',
      targetRegionBox: { x0: 0.45, y0: 0.24, x1: 0.86, y1: 0.78 },
      crossFrameLink: {
        sceneContinuity: 'confirmed',
        correspondence: 'confirmed',
        sourceDisclosure: 'exposed-real-photo-pair-manual-declaration',
      },
      query: {
        kind: 'read_region_text',
        regionId: 'region_fg_can',
        description: 'What readable text appears on the selected foreground can region (exposed real beach/can photograph pair)?',
      },
    },
    overviewPngFile: realOverviewFile,
    expectation: {
      sceneId: 'dev5_real_beach_can_pair',
      category: 'real_photo_exposed_ocr_limit',
      expectedStatus: 'UNRESOLVED-OCR-UNREADABLE',
      expectedAction: 'refocus_other_frame',
      expectedText: null,
      expectedTrayId: null,
      notes: 'Learned policy correctly detects defocused foreground can and fetches Photo 2; fixed local Tesseract cannot reliably read the curved stylized dark-gold lettering at >=80% confidence, so the adapter honestly leaves it UNRESOLVED-OCR-UNREADABLE rather than substituting a stored label.',
    },
  });

  // dev6: Occluded card (neither native crop nor refocus can read occluded text)
  devBundles.push(
    buildRenderedDevScene({
      sceneId: 'dev6_occluded_unresolvable',
      stacks: [
        {
          tray: { id: 'tray_blue', rgb: [48, 98, 178] },
          box: { id: 'box_green', rgb: [46, 148, 88] },
          sleeve: { id: 'sleeve_red', rgb: [192, 62, 62] },
          cardId: 'card_occ',
          printedText: 'CARD B2',
          offsetX: 0.27,
          offsetY: 0.5,
          occluded: true,
        },
        {
          tray: { id: 'tray_purple', rgb: [122, 64, 168] },
          box: { id: 'box_orange', rgb: [212, 128, 38] },
          sleeve: { id: 'sleeve_teal', rgb: [36, 146, 152] },
          cardId: 'card_clear',
          printedText: 'GATE 4',
          offsetX: 0.73,
          offsetY: 0.5,
        },
      ],
      targetStackIndex: 0,
      focusMode: 'frame1_sharp_frame2_blurred',
      continuity: 'confirmed',
      correspondence: 'confirmed',
      imagesDir,
      expectation: {
        sceneId: 'dev6_occluded_unresolvable',
        category: 'unresolvable_occluded',
        expectedStatus: 'UNRESOLVED-OCR-UNREADABLE',
        expectedAction: 'inspect_native_crop',
        expectedText: null,
        expectedTrayId: null,
        notes: 'Opaque occluder covers printed text; neither crop nor refocus makes text readable -> honestly stays UNRESOLVED-OCR-UNREADABLE.',
      },
    }),
  );

  // dev7: Cross-frame correspondence uncertain (Frame 2 OCR reads "CARD B2", transfer blocked!)
  devBundles.push(
    buildRenderedDevScene({
      sceneId: 'dev7_uncertain_correspondence',
      stacks: [
        {
          tray: { id: 'tray_blue', rgb: [48, 98, 178] },
          box: { id: 'box_green', rgb: [46, 148, 88] },
          sleeve: { id: 'sleeve_red', rgb: [192, 62, 62] },
          cardId: 'card_unc',
          printedText: 'CARD B2',
          offsetX: 0.27,
          offsetY: 0.5,
        },
        {
          tray: { id: 'tray_purple', rgb: [122, 64, 168] },
          box: { id: 'box_orange', rgb: [212, 128, 38] },
          sleeve: { id: 'sleeve_teal', rgb: [36, 146, 152] },
          cardId: 'card_other',
          printedText: 'GATE 4',
          offsetX: 0.73,
          offsetY: 0.5,
        },
      ],
      targetStackIndex: 0,
      focusMode: 'frame1_blurred_frame2_sharp',
      continuity: 'confirmed',
      correspondence: 'uncertain',
      imagesDir,
      expectation: {
        sceneId: 'dev7_uncertain_correspondence',
        category: 'cross_frame_uncertain',
        expectedStatus: 'UNRESOLVED-CROSS-FRAME-UNCERTAIN',
        expectedAction: 'refocus_other_frame',
        expectedText: null,
        expectedTrayId: null,
        notes: 'Refocus reads "CARD B2" on Frame 2 (preserved frame-locally), but unconfirmed cross-frame correspondence blocks transfer to Frame 1 tray assignment.',
      },
    }),
  );

  // ── Run Primary Evaluation (Practiced Obs Policy + Practiced Spatial ECN) ─
  const primaryEvaluations: any[] = [];
  for (const bundle of devBundles) {
    const res = await runPixelReadingEpisode({
      scene: bundle.scene,
      obsPolicyEngine: makeObsPolicyEngine(obsPolicyFreeze),
      spatialEngine: makeSpatialEngine(spatialPracticedFreeze),
      policyMode: 'ecn_learned',
      reasoningMode: 'ecn_shallow',
    });
    let postActionCropFile: string | null = null;
    if (res.postActionCropPng) {
      postActionCropFile = `${bundle.scene.sceneId}_after_${res.chosenAction}.png`;
      fs.writeFileSync(path.join(imagesDir, postActionCropFile), res.postActionCropPng);
    }
    const match = evaluateMatch(res, bundle.expectation);
    primaryEvaluations.push({
      sceneId: bundle.scene.sceneId,
      expectation: bundle.expectation,
      overviewPngFile: bundle.overviewPngFile,
      postActionCropFile,
      match,
      result: { ...res, postActionCropPng: undefined },
    });
  }

  // ── Policy Mode Comparison (Same 1-Obs Budget, Same Tesseract Backend) ────
  const policyModes: readonly PixelObsPolicyMode[] = [
    'ecn_learned',
    'fixed_always_native_crop',
    'fixed_always_refocus',
    'fixed_sharpness_heuristic',
  ];
  const resolvableIds = new Set([
    'dev1_crisp_nested_k4',
    'dev2_crisp_nested_d7',
    'dev3_defocused_nested_r3',
    'dev4_defocused_nested_g4',
  ]);
  const policyComparison: any[] = [];
  for (const mode of policyModes) {
    let resolvableSolved = 0;
    let allMatches = 0;
    let totalObs = 0;
    let totalSceneOcr = 0;
    let totalPolicyVerifierOcr = 0;
    let totalMs = 0;
    const perScene: any[] = [];
    for (const bundle of devBundles) {
      let scenePolicyOcr = 0;
      const res = await runPixelReadingEpisode({
        scene: bundle.scene,
        obsPolicyEngine:
          mode === 'ecn_learned'
            ? makeObsPolicyEngine(obsPolicyFreeze, () => {
                scenePolicyOcr++;
              })
            : null,
        spatialEngine: makeSpatialEngine(spatialPracticedFreeze),
        policyMode: mode,
        reasoningMode: 'ecn_shallow',
      });
      const m = evaluateMatch(res, bundle.expectation);
      if (resolvableIds.has(bundle.scene.sceneId) && m.answerCorrect) resolvableSolved++;
      if (m.answerCorrect) allMatches++;
      totalObs += res.additionalObservationsUsed;
      totalSceneOcr += res.ocrCallsUsed;
      totalPolicyVerifierOcr += scenePolicyOcr;
      totalMs += res.elapsedMs;
      perScene.push({
        sceneId: bundle.scene.sceneId,
        chosenAction: res.chosenAction,
        status: res.status,
        answeredText: res.answeredText,
        answeredTrayId: res.answeredTrayId,
        sceneOcrCalls: res.ocrCallsUsed,
        policyVerifierOcrCalls: scenePolicyOcr,
        answerCorrect: m.answerCorrect,
      });
    }
    policyComparison.push({
      policyMode: mode,
      resolvableRenderedSolved: resolvableSolved,
      resolvableRenderedTotal: resolvableIds.size,
      allDevMatches: allMatches,
      allDevTotal: devBundles.length,
      totalAdditionalObservations: totalObs,
      totalSceneOcrCalls: totalSceneOcr,
      totalPolicyVerifierOcrCalls: totalPolicyVerifierOcr,
      totalOcrCalls: totalSceneOcr + totalPolicyVerifierOcr,
      totalElapsedMs: totalMs,
      perScene,
    });
  }

  // ── Compositional Spatial Reasoning Comparison ────────────────────────────
  const resolvableBundles = devBundles.filter((b) => resolvableIds.has(b.scene.sceneId));
  const reasoningArms = [
    {
      arm: 'foundation_only_shallow (depth-2)',
      freeze: undefined as EngineFreeze | undefined,
      mode: 'ecn_shallow' as const,
    },
    {
      arm: 'practiced_ecn_shallow (depth-2 + learned composite)',
      freeze: spatialPracticedFreeze,
      mode: 'ecn_shallow' as const,
    },
    {
      arm: 'foundation_only_bounded_climb (deeper non-mutating search)',
      freeze: undefined as EngineFreeze | undefined,
      mode: 'ecn_bounded_climb' as const,
    },
  ];
  const reasoningComparison: any[] = [];
  for (const cfg of reasoningArms) {
    let solved = 0;
    let verifierCalls = 0;
    let nodesExpanded = 0;
    let elapsedMs = 0;
    for (const bundle of resolvableBundles) {
      const res = await runPixelReadingEpisode({
        scene: bundle.scene,
        obsPolicyEngine: makeObsPolicyEngine(obsPolicyFreeze),
        spatialEngine: makeSpatialEngine(cfg.freeze),
        policyMode: 'ecn_learned',
        reasoningMode: cfg.mode,
      });
      const m = evaluateMatch(res, bundle.expectation);
      if (m.answerCorrect) solved++;
      verifierCalls += res.spatialVerifierCallsUsed;
      nodesExpanded += res.spatialNodesExpanded;
      elapsedMs += res.elapsedMs;
    }
    reasoningComparison.push({
      arm: cfg.arm,
      resolvableNestedSolved: solved,
      resolvableNestedTotal: resolvableBundles.length,
      totalSpatialVerifierCalls: verifierCalls,
      totalSpatialNodesExpanded: nodesExpanded,
      totalElapsedMs: elapsedMs,
    });
  }

  // ── Single-Rule Causal Ablations (Actual Answers & Actions!) ──────────────
  const cropRule = obsPolicyFreeze.rules.find((r) =>
    printPixelObsPolicyTerm(r.conclusion).includes('inspect_native_crop'),
  );
  const refocusRule = obsPolicyFreeze.rules.find((r) =>
    printPixelObsPolicyTerm(r.conclusion).includes('refocus_other_frame'),
  );
  const spatialCompositeRule = spatialPracticedFreeze.rules.find(
    (r) => !foundationRuleIds.has(r.id),
  );
  if (!cropRule || !refocusRule || !spatialCompositeRule) {
    throw new Error('Missing expected learned rules for single-rule causal ablation');
  }

  const runObsSubsetWithEngine = async (
    subsetIds: readonly string[],
    policyEng: UniversalECN,
  ): Promise<{ solved: number; actions: string[] }> => {
    let solved = 0;
    const actions: string[] = [];
    for (const id of subsetIds) {
      const bundle = devBundles.find((b) => b.scene.sceneId === id)!;
      const res = await runPixelReadingEpisode({
        scene: bundle.scene,
        obsPolicyEngine: policyEng,
        spatialEngine: makeSpatialEngine(spatialPracticedFreeze),
        policyMode: 'ecn_learned',
        reasoningMode: 'ecn_shallow',
      });
      actions.push(String(res.chosenAction));
      if (evaluateMatch(res, bundle.expectation).answerCorrect) solved++;
    }
    return { solved, actions };
  };

  // Ablate obs crop rule
  const obsEngCrop = makeObsPolicyEngine(obsPolicyFreeze);
  const crispSubset = ['dev1_crisp_nested_k4', 'dev2_crisp_nested_d7'];
  const obsCropPracticed = await runObsSubsetWithEngine(crispSubset, obsEngCrop);
  obsEngCrop.deactivateRule(cropRule.id);
  const obsCropAblated = await runObsSubsetWithEngine(crispSubset, obsEngCrop);
  obsEngCrop.activateRule(cropRule.id);
  const obsCropRestored = await runObsSubsetWithEngine(crispSubset, obsEngCrop);

  // Ablate obs refocus rule
  const obsEngRefocus = makeObsPolicyEngine(obsPolicyFreeze);
  const softSubset = ['dev3_defocused_nested_r3', 'dev4_defocused_nested_g4'];
  const obsRefocusPracticed = await runObsSubsetWithEngine(softSubset, obsEngRefocus);
  obsEngRefocus.deactivateRule(refocusRule.id);
  const obsRefocusAblated = await runObsSubsetWithEngine(softSubset, obsEngRefocus);
  obsEngRefocus.activateRule(refocusRule.id);
  const obsRefocusRestored = await runObsSubsetWithEngine(softSubset, obsEngRefocus);

  // Ablate spatial composite rule
  const runAllResolvableWithSpatial = async (spatialEng: UniversalECN): Promise<number> => {
    let solved = 0;
    for (const bundle of resolvableBundles) {
      const res = await runPixelReadingEpisode({
        scene: bundle.scene,
        obsPolicyEngine: makeObsPolicyEngine(obsPolicyFreeze),
        spatialEngine: spatialEng,
        policyMode: 'ecn_learned',
        reasoningMode: 'ecn_shallow',
      });
      if (evaluateMatch(res, bundle.expectation).answerCorrect) solved++;
    }
    return solved;
  };
  const spatialAblEng = makeSpatialEngine(spatialPracticedFreeze);
  const spatialPracticedSolved = await runAllResolvableWithSpatial(spatialAblEng);
  spatialAblEng.deactivateRule(spatialCompositeRule.id);
  const spatialAblatedSolved = await runAllResolvableWithSpatial(spatialAblEng);
  spatialAblEng.activateRule(spatialCompositeRule.id);
  const spatialRestoredSolved = await runAllResolvableWithSpatial(spatialAblEng);

  const summary = {
    generatedAt: new Date().toISOString(),
    ocrBackend: {
      name: 'tesseract',
      version: detectTesseractVersion(DEFAULT_TESSERACT_BINARY),
      binaryPath: DEFAULT_TESSERACT_BINARY,
      settings: ['stdin', 'stdout', '--psm', String(DEFAULT_OCR_PSM), 'tsv'],
      minTokenConfidence: DEFAULT_MIN_OCR_CONFIDENCE,
      overviewSharpThreshold: DEFAULT_OVERVIEW_SHARP_THRESHOLD,
    },
    originalPhotosVerifiedUntouched: {
      photo1Sha256: photo1Sha,
      photo2Sha256: photo2Sha,
    },
    practice: {
      obsPolicy: {
        verifierCalls: policyPracticeVerifierCalls,
        ocrCalls: practicePolicyOcrCalls,
        elapsedMs: policyPracticeElapsedMs,
        admittedRuleIds: admittedObsRules.map((r) => r.id),
        admittedRules: admittedObsRules,
        falseMismatchRejected: !pFalseMismatch.finalStatus.startsWith('SOLVED-'),
      },
      spatialComposition: {
        coldWallBeforePracticeStatus: coldCheckBeforePractice.status,
        verifierCalls: spatialPracticeVerifierCalls,
        elapsedMs: spatialPracticeElapsedMs,
        admittedRuleIds: learnedSpatialRules.map((r) => r.id),
        admittedRules: learnedSpatialRules,
      },
    },
    policyComparison,
    reasoningComparison,
    ablations: {
      obsCropRule: {
        ruleId: cropRule.id,
        practicedSolved: obsCropPracticed.solved,
        ablatedSolved: obsCropAblated.solved,
        ablatedActions: obsCropAblated.actions,
        restoredSolved: obsCropRestored.solved,
      },
      obsRefocusRule: {
        ruleId: refocusRule.id,
        practicedSolved: obsRefocusPracticed.solved,
        ablatedSolved: obsRefocusAblated.solved,
        ablatedActions: obsRefocusAblated.actions,
        restoredSolved: obsRefocusRestored.solved,
      },
      spatialCompositeRule: {
        ruleId: spatialCompositeRule.id,
        practicedSolved: spatialPracticedSolved,
        ablatedSolved: spatialAblatedSolved,
        restoredSolved: spatialRestoredSolved,
      },
    },
    primaryEvaluations,
  };

  fs.writeFileSync(
    path.join(outDir, 'pixel_reading_results.json'),
    JSON.stringify(summary, null, 2),
  );
  fs.writeFileSync(
    path.join(outDir, 'pixel_reading_report.html'),
    renderHtmlReport(summary),
  );

  return summary;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let outDir = path.resolve(
    __dirname,
    `../runs/pixel-reading-demo-${Date.now()}-${process.pid}`,
  );
  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '--outDir' || args[i] === '--out-dir') && args[i + 1]) {
      outDir = path.resolve(args[i + 1]);
      i++;
    }
  }
  runPixelReadingDemo(outDir)
    .then((summary) => {
      const exactCount = summary.primaryEvaluations.filter((e: any) => e.match.exactMatch).length;
      console.log(
        `[pixel_reading_demo] Primary expectations matched: ${exactCount}/${summary.primaryEvaluations.length}`,
      );
      console.log(
        `[pixel_reading_demo] Practice obs-policy: ${summary.practice.obsPolicy.verifierCalls} verifier calls, ${summary.practice.obsPolicy.ocrCalls} OCR calls, ${summary.practice.obsPolicy.elapsedMs}ms -> [${summary.practice.obsPolicy.admittedRuleIds.join(', ')}]`,
      );
      console.log(
        `[pixel_reading_demo] Practice spatial-composition: ${summary.practice.spatialComposition.verifierCalls} verifier calls, ${summary.practice.spatialComposition.elapsedMs}ms -> [${summary.practice.spatialComposition.admittedRuleIds.join(', ')}]`,
      );
      for (const c of summary.policyComparison) {
        console.log(
          `  policy ${c.policyMode}: resolvable=${c.resolvableRenderedSolved}/${c.resolvableRenderedTotal}, allDev=${c.allDevMatches}/${c.allDevTotal}, obs=${c.totalAdditionalObservations}, ocr=${c.totalSceneOcrCalls}+${c.totalPolicyVerifierOcrCalls}=${c.totalOcrCalls}, ms=${c.totalElapsedMs}`,
        );
      }
      for (const r of summary.reasoningComparison) {
        console.log(
          `  reasoning ${r.arm}: solved=${r.resolvableNestedSolved}/${r.resolvableNestedTotal}, vCalls=${r.totalSpatialVerifierCalls}, nodes=${r.totalSpatialNodesExpanded}, ms=${r.totalElapsedMs}`,
        );
      }
      console.log(
        `  ablations: crop(${summary.ablations.obsCropRule.practicedSolved}->${summary.ablations.obsCropRule.ablatedSolved}->${summary.ablations.obsCropRule.restoredSolved}), refocus(${summary.ablations.obsRefocusRule.practicedSolved}->${summary.ablations.obsRefocusRule.ablatedSolved}->${summary.ablations.obsRefocusRule.restoredSolved}), spatialComposite(${summary.ablations.spatialCompositeRule.practicedSolved}->${summary.ablations.spatialCompositeRule.ablatedSolved}->${summary.ablations.spatialCompositeRule.restoredSolved})`,
      );
      console.log(`[pixel_reading_demo] Report: ${path.join(outDir, 'pixel_reading_report.html')}`);
    })
    .catch((err) => {
      console.error('[pixel_reading_demo] FAILED:', err);
      process.exit(1);
    });
}
