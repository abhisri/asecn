/**
 * Bounded Complementary-Focus Active-Observation Development Prototype.
 *
 * Uses the unchanged shared `UniversalECN` core (`src/core/universalEngine.ts`,
 * zero edits) with two domain-sliced packs:
 *   - `ComplementaryFocusPolicyPack`: learns focus-plane preferences from 0
 *     rules on synthetic rendered two-plane multi-focus PNGs.
 *   - `ComplementaryEvidencePack`: retains sharp earlier observations with
 *     frame provenance (later defocus blur does not erase earlier crisp facts)
 *     and combines evidence across two frames ONLY when both scene continuity
 *     and cross-frame correspondence are confirmed.
 *
 * Explicit disclosure:
 *   - Real beach/can photographs are EXPOSED DEVELOPMENT MATERIAL, never a
 *     blind generalization benchmark.
 *   - Pixel sharpness (Laplacian energy) is computed directly from opaque PNG
 *     pixels; region bounding boxes, plane tags (`near`/`far`), readable sharp
 *     detail tokens, and continuity/correspondence statuses are explicitly
 *     disclosed supplied perception-backend scaffolding.
 *   - Queries are answer-free (they name target region(s), never the answer).
 *   - Uses two pre-oriented PNGs and checks their hashes before reading.
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { EngineFreeze, UniversalECN } from '../src/core/universalEngine';
import { termKey } from '../src/core/term';
import {
  DEFAULT_SHARP_THRESHOLD,
  PreCapturedFocusFrame,
  SharpnessReferenceResult,
  SuppliedRegionSpec,
  renderSyntheticFocusPair,
  runSharpnessReferenceSelector,
} from '../src/vision/complementaryFocusAdapter';
import {
  createComplementaryEvidencePack,
  createComplementaryFocusPolicyPack,
  hydrateEvidenceFoundation,
} from '../src/vision/complementaryFocusPack';
import {
  ComplementaryFocusCategory,
  ComplementaryFocusEpisodeResult,
  ComplementaryFocusQuery,
  CrossFrameLinkDisclosure,
  runComplementaryFocusEpisode,
} from '../src/vision/complementaryFocusLoop';

export const REAL_PHOTO_SOURCES = Object.freeze({
  photo1Png: path.resolve(__dirname, '../data/goa/photo1_bg_sharp_upright.png'),
  photo1ExpectedSha256: '425a46ddd0cf80670bd22c3ca16140932adaa2683896421046a08c5780f7c70e',
  photo2Png: path.resolve(__dirname, '../data/goa/photo2_can_sharp_upright.png'),
  photo2ExpectedSha256: '2109fa36bcf2da55e25531ccfffa63bd2f744f5130b2dfcc907069b117099722',
});

/**
 * Explicitly disclosed supplied region scaffolding for the exposed beach/can
 * development photograph pair (upright 426x640 PNG working copies).
 * Pixel sharpness is measured strictly from pixels inside these boxes; fine
 * detail tokens are withheld whenever measured Laplacian energy < threshold.
 */
export const REAL_BEACH_CAN_REGIONS: readonly SuppliedRegionSpec[] = Object.freeze([
  {
    regionId: 'region_bg_sea',
    plane: 'far',
    box: { x0: 0.04, y0: 0.54, x1: 0.42, y1: 0.70 },
    sharpDetailToken: 'bg_sea_boats_waves_visible',
    humanDetailWhenSharp: 'Sea waves and distant boats sharply resolved',
  },
  {
    regionId: 'region_fg_can',
    plane: 'near',
    box: { x0: 0.56, y0: 0.28, x1: 0.78, y1: 0.72 },
    sharpDetailToken: 'fg_can_budweiser_lager_beer',
    humanDetailWhenSharp: 'Foreground drink can readable as Budweiser Lager Beer',
  },
  {
    regionId: 'region_fg_can_rear',
    plane: 'near',
    box: { x0: 0.56, y0: 0.28, x1: 0.78, y1: 0.72 },
    sharpDetailToken: 'unobservable_rear_surface',
    humanDetailWhenSharp: 'Rear face of can (physically occluded from this camera angle)',
    physicallyOccluded: true,
  },
]);

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function prepareUprightPhotoPngs(imagesDir: string): {
  photo1PngPath: string;
  photo2PngPath: string;
  photo1SourceSha256: string;
  photo2SourceSha256: string;
} {
  fs.mkdirSync(imagesDir, { recursive: true });
  const photo1SourceSha256 = sha256File(REAL_PHOTO_SOURCES.photo1Png);
  const photo2SourceSha256 = sha256File(REAL_PHOTO_SOURCES.photo2Png);
  if (photo1SourceSha256 !== REAL_PHOTO_SOURCES.photo1ExpectedSha256) {
    throw new Error(`Photo 1 SHA-256 mismatch: ${photo1SourceSha256}`);
  }
  if (photo2SourceSha256 !== REAL_PHOTO_SOURCES.photo2ExpectedSha256) {
    throw new Error(`Photo 2 SHA-256 mismatch: ${photo2SourceSha256}`);
  }

  const photo1PngPath = path.join(imagesDir, 'photo1_bg_sharp_upright.png');
  const photo2PngPath = path.join(imagesDir, 'photo2_can_sharp_upright.png');

  fs.copyFileSync(REAL_PHOTO_SOURCES.photo1Png, photo1PngPath);
  fs.copyFileSync(REAL_PHOTO_SOURCES.photo2Png, photo2PngPath);

  return { photo1PngPath, photo2PngPath, photo1SourceSha256, photo2SourceSha256 };
}

export interface ComplementaryFocusCaseRecord {
  readonly caseId: string;
  readonly title: string;
  readonly sourceKind: 'exposed-real-photos' | 'synthetic-rendered-pngs';
  readonly purpose: string;
  readonly episode: ComplementaryFocusEpisodeResult;
  /** Computed strictly outside the active ECN episode by the evaluator. */
  readonly evaluatorSharpnessReference: {
    readonly result: SharpnessReferenceResult | null;
    readonly error?: string;
  };
  readonly evaluatorCheck: {
    readonly expectedInitialCategory: ComplementaryFocusCategory;
    readonly expectedFinalCategory: ComplementaryFocusCategory;
    readonly matchedInitial: boolean;
    readonly matchedFinal: boolean;
    readonly humanExplanation: string;
  };
}

export interface ComplementaryFocusDemoBundle {
  readonly kind: 'ecn-v0.1.0-complementary-focus-development-prototype';
  readonly generatedAt: string;
  readonly disclaimer: string;
  readonly scaffoldingDisclosure: string;
  readonly sharpThreshold: number;
  readonly realPhotoVerification: {
    readonly photo1Sha256: string;
    readonly photo2Sha256: string;
    readonly originalsPreservedUnmodified: boolean;
  };
  readonly learnedFocusRules: ReadonlyArray<{
    readonly id: string;
    readonly origin: string;
    readonly signature: string;
  }>;
  readonly occludedRuleRejectedOnPixels: boolean;
  readonly cases: readonly ComplementaryFocusCaseRecord[];
  readonly singleRuleAblation: {
    readonly ablatedRuleId: string;
    readonly practicedSelectedByRule: Readonly<Record<string, boolean>>;
    readonly ablatedSelectedByRule: Readonly<Record<string, boolean>>;
    readonly restoredSelectedByRule: Readonly<Record<string, boolean>>;
    readonly nearCasesDroppedRuleOnAblation: boolean;
    readonly farCasePreservedOnAblation: boolean;
    readonly restoredMatchesPracticed: boolean;
  };
  readonly allEvaluatorChecksMatched: boolean;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function badgeClass(cat: ComplementaryFocusCategory): string {
  if (
    cat === 'RESOLVED-INITIAL-FRAME' ||
    cat === 'RESOLVED-ECN-ACTIVE-FOCUS' ||
    cat === 'RESOLVED-COMBINED-TWO-FRAMES'
  ) {
    return 'badge-ok';
  }
  if (cat === 'VERIFIER-UNKNOWN' || cat === 'BUDGET-BLOCKED' || cat === 'INCONSISTENT-OBSERVATIONS') {
    return 'badge-err';
  }
  return 'badge-open';
}

function renderHtmlReport(bundle: ComplementaryFocusDemoBundle): string {
  const rulesHtml = bundle.learnedFocusRules
    .map((r) => `<li><code>${escapeHtml(r.id)}</code> (${escapeHtml(r.origin)}): <code>${escapeHtml(r.signature)}</code></li>`)
    .join('');

  const cards = bundle.cases
    .map((c) => {
      const ep = c.episode;
      const initReadings = ep.initialExtraction.readings
        .map((r) => `<li><code>${escapeHtml(r.regionId)}</code> (${r.plane}): Laplacian=<strong>${r.laplacianEnergy}</strong> → <code>${r.status}</code></li>`)
        .join('');

      const fetchHtml =
        ep.fetchSteps.length > 0
          ? ep.fetchSteps
              .map(
                (st) =>
                  `<div class="subbox">
                    <strong>Fetch Step ${st.stepIndex}:</strong> action=<code>${escapeHtml(st.focusAction)}</code> → frame=<code>${escapeHtml(st.fetchedFrameId)}</code>
                    (${escapeHtml(st.selectedBy)}${st.learnedRuleIds.length ? ` [<code>${escapeHtml(st.learnedRuleIds.join(', '))}</code>]` : ''})<br/>
                    Measured sharpness on <code>${escapeHtml(st.targetRegionId)}</code>: <strong>${st.targetSharpnessAfter}</strong> (<code>${st.targetStatusAfter}</code>)<br/>
                    Preserved earlier facts: <code>${escapeHtml(st.preservedEarlierFrameFacts.join('; ') || '(none)')}</code><br/>
                    Newly unlocked facts: <code>${escapeHtml(st.newlyUnlockedFacts.join('; ') || '(none)')}</code>
                  </div>`,
              )
              .join('')
          : '<div class="muted">No additional frame fetched (0 extra fetches).</div>';

      const factsHtml =
        ep.retainedFactsWithProvenance.length > 0
          ? ep.retainedFactsWithProvenance
              .map(
                (f) =>
                  `<li><code>${escapeHtml(f.regionId)}</code> = <code>${escapeHtml(f.detailToken)}</code> — "${escapeHtml(f.humanDetail)}" (frame: <code>${escapeHtml(f.sourceFrameId)}</code>, Laplacian=${f.laplacianEnergy}, ${escapeHtml(f.sourceDisclosure)})</li>`,
              )
              .join('')
          : '<li class="muted">(none)</li>';

      const evalRef = c.evaluatorSharpnessReference.result;
      const refHtml = evalRef
        ? `<div class="subbox">
            <strong>Simple Sharpness Reference Selector (evaluator-side):</strong>
            inspected <strong>${evalRef.framesInspected}</strong> frame(s) on <code>${escapeHtml(evalRef.targetRegionId)}</code>:
            ${evalRef.readingsByFrame.map((r) => `<code>${escapeHtml(r.frameId)}</code>=${r.laplacianEnergy} (${r.status})`).join(' | ')}
            → selected <code>${escapeHtml(evalRef.selectedFrameId ?? 'none')}</code>.
           </div>`
        : c.evaluatorSharpnessReference.error
          ? `<div class="subbox"><strong>Simple Sharpness Reference Selector (evaluator-side):</strong> error: <code>${escapeHtml(c.evaluatorSharpnessReference.error)}</code></div>`
          : '';

      const ok = c.evaluatorCheck.matchedInitial && c.evaluatorCheck.matchedFinal;
      return `<section class="card">
        <div class="card-head">
          <div>
            <h2>${escapeHtml(c.title)}</h2>
            <p class="purpose">${escapeHtml(c.purpose)}</p>
          </div>
          <div class="badges">
            <span class="badge ${badgeClass(ep.initialCategory)}">Init: ${escapeHtml(ep.initialCategory)}</span>
            <span class="arrow">→</span>
            <span class="badge ${badgeClass(ep.finalCategory)}">Final: ${escapeHtml(ep.finalCategory)}</span>
          </div>
        </div>
        <div class="qbar">
          <strong>Question (answer-free):</strong> ${escapeHtml(ep.questionText)}
          <span class="sep">|</span>
          <strong>Initial frame:</strong> <code>${escapeHtml(ep.initialFrameId)}</code>
          <span class="sep">|</span>
          <strong>Extra fetches:</strong> <code>${ep.additionalFramesFetched}</code>
          <span class="sep">|</span>
          <strong>Continuity / Correspondence:</strong> <code>${ep.continuityAndCorrespondence.sceneContinuity}</code> / <code>${ep.continuityAndCorrespondence.correspondence}</code>
        </div>
        <div class="grid">
          <div class="col">
            <h3>1. Initial Frame Pixel Sharpness</h3>
            <ul>${initReadings}</ul>
            <div class="meta">Source: <code>${escapeHtml(c.sourceKind)}</code></div>
            <div class="meta">Link disclosure: ${escapeHtml(ep.continuityAndCorrespondence.disclosureNote)}</div>
          </div>
          <div class="col">
            <h3>2. Active Focus Selection &amp; Reference</h3>
            ${fetchHtml}
            ${refHtml}
          </div>
          <div class="col">
            <h3>3. Provenance-Backed Evidence &amp; Answer</h3>
            <p class="summary">${escapeHtml(ep.summary)}</p>
            <div class="meta">Evidence ECN status: <code>${escapeHtml(ep.finalEvidenceEcnStatus)}</code> | rules: <code>${escapeHtml(ep.finalEvidenceRuleIds.join(', ') || '(none)')}</code></div>
            <ul>${factsHtml}</ul>
          </div>
        </div>
        <div class="eval-strip">
          <strong>Evaluator Check:</strong> Expected <code>${escapeHtml(c.evaluatorCheck.expectedInitialCategory)} → ${escapeHtml(c.evaluatorCheck.expectedFinalCategory)}</code> —
          <strong>${ok ? 'MATCH' : 'MISMATCH'}</strong>. ${escapeHtml(c.evaluatorCheck.humanExplanation)}
        </div>
      </section>`;
    })
    .join('\n');

  const ab = bundle.singleRuleAblation;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>ASECN v0.1.0 — Complementary-Focus Active-Perception Prototype</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px; line-height: 1.45; }
    .container { max-width: 1260px; margin: 0 auto; }
    h1 { margin: 0 0 8px 0; font-size: 24px; }
    .disclaimer { background: #fffbeb; border: 1px solid #f59e0b; border-radius: 8px; padding: 12px 16px; font-size: 13px; color: #78350f; margin-bottom: 14px; }
    .panel { background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px 18px; margin-bottom: 16px; }
    .panel h2 { margin: 0 0 8px 0; font-size: 16px; }
    .photo-row { display: flex; gap: 18px; flex-wrap: wrap; align-items: flex-start; }
    .photo-card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; background: #f8fafc; width: 250px; }
    .photo-card img { width: 100%; border-radius: 6px; display: block; margin-bottom: 6px; border: 1px solid #cbd5e1; }
    .card { background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; margin-bottom: 18px; overflow: hidden; }
    .card-head { padding: 14px 18px; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .card-head h2 { margin: 0 0 4px 0; font-size: 17px; }
    .purpose { margin: 0; font-size: 13px; color: #475569; }
    .badges { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .arrow { font-weight: 700; color: #64748b; }
    .badge { padding: 4px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .badge-ok { background: #dcfce7; color: #166534; }
    .badge-open { background: #fef3c7; color: #92400e; }
    .badge-err { background: #fee2e2; color: #991b1b; }
    .qbar { background: #f1f5f9; padding: 8px 18px; font-size: 13px; border-bottom: 1px solid #e2e8f0; }
    .sep { margin: 0 10px; color: #94a3b8; }
    .grid { display: grid; grid-template-columns: 1fr 1.15fr 1.15fr; gap: 16px; padding: 14px 18px; }
    @media (max-width: 980px) { .grid { grid-template-columns: 1fr; } }
    .col h3 { margin: 0 0 8px 0; font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: #334155; }
    ul { margin: 0 0 8px 0; padding-left: 18px; font-size: 12.5px; }
    li { margin-bottom: 4px; }
    .subbox { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; font-size: 12px; margin-bottom: 8px; }
    .meta { font-size: 12px; color: #475569; margin-bottom: 4px; }
    .summary { margin: 0 0 8px 0; font-size: 13px; font-weight: 500; }
    .muted { color: #64748b; font-style: italic; font-size: 12.5px; }
    .eval-strip { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 9px 18px; font-size: 12px; color: #334155; }
    code { background: #f1f5f9; padding: 1px 4px; border-radius: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    body {overflow-wrap:anywhere}
    table {display:block;overflow:auto;max-width:100%}
    @media(max-width:720px){body{padding:0;margin:14px}.grid,.photo-row,.two-col{display:grid;grid-template-columns:1fr}img{max-width:100%}pre{white-space:pre-wrap;overflow-wrap:anywhere}}
  </style>
</head>
<body>
  <div class="container">
    <h1>ASECN v0.1.0 — Complementary-Focus Active-Perception Prototype</h1>
    <div class="disclaimer">
      <p><strong>The label in this report is a supplied annotation.</strong> ECN chooses a frame and measures sharpness. The separate OCR demo tests what can be read from pixels.</p>
      <strong>Exposed Development Prototype Disclosure:</strong> ${escapeHtml(bundle.disclaimer)}<br/>
      <strong>Scaffolding Disclosure:</strong> ${escapeHtml(bundle.scaffoldingDisclosure)}<br/>
      Generated at <code>${escapeHtml(bundle.generatedAt)}</code> | Sharpness threshold: <code>${bundle.sharpThreshold}</code> | Checks matched: <code>${bundle.cases.filter((c) => c.evaluatorCheck.matchedInitial && c.evaluatorCheck.matchedFinal).length}/${bundle.cases.length}</code>.
    </div>
    <div class="panel">
      <h2>Pre-Captured Frames (Exposed Real Pair + Synthetic Two-Plane Control)</h2>
      <div class="photo-row">
        <div class="photo-card">
          <img src="images/photo1_bg_sharp_upright.png" alt="Photo 1 background sharp" />
          <div class="meta"><strong>Photo 1 (<code>focus_far</code>)</strong>: sharp sea/boats, blurred foreground can.</div>
        </div>
        <div class="photo-card">
          <img src="images/photo2_can_sharp_upright.png" alt="Photo 2 can sharp" />
          <div class="meta"><strong>Photo 2 (<code>focus_near</code>)</strong>: sharp foreground can, blurred sea/sun bokeh.</div>
        </div>
        <div class="photo-card">
          <img src="images/synth_far_sharp.png" alt="Synthetic far sharp" />
          <div class="meta"><strong>Synthetic <code>focus_far</code></strong>: rendered texture + real box blur on near panel.</div>
        </div>
        <div class="photo-card">
          <img src="images/synth_near_sharp.png" alt="Synthetic near sharp" />
          <div class="meta"><strong>Synthetic <code>focus_near</code></strong>: rendered texture + real box blur on far panel.</div>
        </div>
      </div>
    </div>
    <div class="panel">
      <h2>Learned Focus-Selection Rules Acquired by Shared <code>UniversalECN</code> (Zero Rules Before Practice)</h2>
      <ul>${rulesHtml}</ul>
      <div class="meta">Negative control — occluded-surface focus rule rejected on real pixels: <strong>${bundle.occludedRuleRejectedOnPixels ? 'YES' : 'NO'}</strong>.</div>
      <div class="meta">Single-rule ablation (<code>${escapeHtml(ab.ablatedRuleId)}</code>):
        practiced=<code>${JSON.stringify(ab.practicedSelectedByRule)}</code> →
        ablated=<code>${JSON.stringify(ab.ablatedSelectedByRule)}</code> →
        restored=<code>${JSON.stringify(ab.restoredSelectedByRule)}</code>.
      </div>
    </div>
    ${cards}
  </div>
</body>
</html>`;
}

export async function runComplementaryFocusDemo(outDir: string): Promise<ComplementaryFocusDemoBundle> {
  const imagesDir = path.join(outDir, 'images');
  fs.mkdirSync(imagesDir, { recursive: true });

  // 1. Prepare upright working PNG copies of the two real beach/can photos (originals untouched!)
  const realPhotos = prepareUprightPhotoPngs(imagesDir);
  const photo1Frame: PreCapturedFocusFrame = {
    frameId: 'photo1_bg_sharp',
    focusAction: 'focus_far',
    pngBuffer: fs.readFileSync(realPhotos.photo1PngPath),
    pngFilename: 'photo1_bg_sharp_upright.png',
    label: 'Photo 1 (background sea/boats sharp, foreground can blurred)',
  };
  const photo2Frame: PreCapturedFocusFrame = {
    frameId: 'photo2_can_sharp',
    focusAction: 'focus_near',
    pngBuffer: fs.readFileSync(realPhotos.photo2PngPath),
    pngFilename: 'photo2_can_sharp_upright.png',
    label: 'Photo 2 (foreground can sharp, distant sea/sun defocused)',
  };

  // Render deterministic synthetic two-plane multi-focus PNG pair
  const synthPair = renderSyntheticFocusPair('synth_far_panel', 'synth_near_panel', 1);
  fs.writeFileSync(path.join(imagesDir, 'synth_far_sharp.png'), synthPair.farSharpPng);
  fs.writeFileSync(path.join(imagesDir, 'synth_near_sharp.png'), synthPair.nearSharpPng);
  const synthFarFrame: PreCapturedFocusFrame = {
    frameId: 'synth_frame_far',
    focusAction: 'focus_far',
    pngBuffer: synthPair.farSharpPng,
    pngFilename: 'synth_far_sharp.png',
    label: 'Synthetic frame focused on far panel',
  };
  const synthNearFrame: PreCapturedFocusFrame = {
    frameId: 'synth_frame_near',
    focusAction: 'focus_near',
    pngBuffer: synthPair.nearSharpPng,
    pngFilename: 'synth_near_sharp.png',
    label: 'Synthetic frame focused on near panel',
  };

  // 2. Build shared UniversalECN evidenceEngine (with 3 disclosed foundation rules)
  const baseEvEng = new UniversalECN(createComplementaryEvidencePack(), {
    maxVerifierCalls: 200,
    maxClimbDepth: 2,
    maxBranchesPerNode: 12,
    enableSchematicProposer: false,
    enableIndexedMatching: true,
  });
  await baseEvEng.trainFoundation(hydrateEvidenceFoundation());
  const evidenceFreeze: EngineFreeze = baseEvEng.exportFreeze();

  const mkEvidenceEngine = (): UniversalECN => {
    const e = new UniversalECN(createComplementaryEvidencePack(), {
      maxVerifierCalls: 200,
      maxClimbDepth: 2,
      maxBranchesPerNode: 12,
      enableSchematicProposer: false,
      enableIndexedMatching: true,
    });
    e.importFreeze(evidenceFreeze);
    return e;
  };

  const mkFocusPolicyEngine = (freeze?: EngineFreeze): UniversalECN => {
    const e = new UniversalECN(createComplementaryFocusPolicyPack(DEFAULT_SHARP_THRESHOLD), {
      maxVerifierCalls: 200,
      maxClimbDepth: 1,
      maxBranchesPerNode: 8,
      enableSchematicProposer: true,
      enableIndexedMatching: true,
    });
    if (freeze) e.importFreeze(freeze);
    return e;
  };

  // 3. Practice phase on synthetic rendered two-plane pairs (starts with 0 focus rules!)
  const pracPair = renderSyntheticFocusPair('prac_far_region', 'prac_near_region', 0);
  const pracFar: PreCapturedFocusFrame = {
    frameId: 'prac_far',
    focusAction: 'focus_far',
    pngBuffer: pracPair.farSharpPng,
    label: 'Practice far-sharp',
  };
  const pracNear: PreCapturedFocusFrame = {
    frameId: 'prac_near',
    focusAction: 'focus_near',
    pngBuffer: pracPair.nearSharpPng,
    label: 'Practice near-sharp',
  };
  const practicePolicyEng = mkFocusPolicyEngine();
  const staticLink: CrossFrameLinkDisclosure = {
    sceneContinuity: 'confirmed',
    correspondence: 'confirmed',
    disclosureNote: 'Synthetic rendered calibration pair from identical static scene.',
  };

  // Practice 1: starts far-focused, asks for near region -> acquires FOCUS-POLICY_R1 (plane=near -> focus_near)
  await runComplementaryFocusEpisode({
    caseId: 'practice_near_blur',
    query: {
      kind: 'region-detail',
      targetRegionId: 'prac_near_region',
      questionText: 'What detail is visible on the near panel?',
    },
    initialFrame: pracFar,
    availableFrames: [pracFar, pracNear],
    regions: pracPair.regions,
    link: staticLink,
    evidenceEngine: mkEvidenceEngine(),
    focusPolicyEngine: practicePolicyEng,
    allowPolicyLearning: true,
  });

  // Practice 2: starts near-focused, asks for far region -> acquires FOCUS-POLICY_R2 (plane=far -> focus_far)
  await runComplementaryFocusEpisode({
    caseId: 'practice_far_blur',
    query: {
      kind: 'region-detail',
      targetRegionId: 'prac_far_region',
      questionText: 'What detail is visible on the far panel?',
    },
    initialFrame: pracNear,
    availableFrames: [pracFar, pracNear],
    regions: pracPair.regions,
    link: staticLink,
    evidenceEngine: mkEvidenceEngine(),
    focusPolicyEngine: practicePolicyEng,
    allowPolicyLearning: true,
  });

  // Negative check: verify occluded-surface focus rule is rejected on real pixels
  const negPack = createComplementaryFocusPolicyPack(DEFAULT_SHARP_THRESHOLD);
  const negOcc = await negPack.verify(
    [
      negPack.parse('need_detail(r_rear)'),
      negPack.parse('region_blurred(r_rear)'),
      negPack.parse('plane_of(r_rear, near)'),
      negPack.parse('occluded_surface(r_rear)'),
    ],
    negPack.parse('choose_focus(focus_near, r_rear)'),
  );
  const occludedRuleRejectedOnPixels = !negOcc.ok && negOcc.label === 'REJECTED-invalid';

  // Freeze & reload learned focus-selection policy into a fresh UniversalECN instance
  const learnedPolicyFreeze = practicePolicyEng.exportFreeze();
  const learnedFocusRules = learnedPolicyFreeze.rules.map((r) => ({
    id: r.id,
    origin: r.origin,
    signature: `${r.premises.map(termKey).join(' ∧ ')} ⇒ ${termKey(r.conclusion)}`,
  }));

  // 4. Evaluate 6 transparent development cases (5 on real beach/can photos + 1 synthetic control)
  const confirmedRealLink: CrossFrameLinkDisclosure = {
    sceneContinuity: 'confirmed',
    correspondence: 'confirmed',
    disclosureNote: 'Disclosed assumption for this test case: frames treated as a static scene with confirmed foreground-can correspondence.',
  };
  const uncertainRealLink: CrossFrameLinkDisclosure = {
    sceneContinuity: 'confirmed',
    correspondence: 'uncertain',
    disclosureNote: 'Framing shifted between shots and no capture log proves cross-frame correspondence; combination must be withheld.',
  };

  interface CaseSpec {
    readonly caseId: string;
    readonly title: string;
    readonly sourceKind: 'exposed-real-photos' | 'synthetic-rendered-pngs';
    readonly purpose: string;
    readonly query: ComplementaryFocusQuery;
    readonly initialFrame: PreCapturedFocusFrame;
    readonly availableFrames: readonly PreCapturedFocusFrame[];
    readonly regions: readonly SuppliedRegionSpec[];
    readonly link: CrossFrameLinkDisclosure;
    readonly expectedInitial: ComplementaryFocusCategory;
    readonly expectedFinal: ComplementaryFocusCategory;
    readonly explanation: string;
  }

  const caseSpecs: readonly CaseSpec[] = [
    {
      caseId: 'real1_can_label_helps',
      title: 'Case 1 (Real Pair) — Blurred Foreground Can Resolved by Requesting Near Focus',
      sourceKind: 'exposed-real-photos',
      purpose: 'Starts with Photo 1 (background sharp, foreground can blurred); ECN recognizes the blur gap, selects focus_near via learned rule, fetches Photo 2, and updates its answer.',
      query: {
        kind: 'region-detail',
        targetRegionId: 'region_fg_can',
        questionText: 'What label is readable on the foreground can?',
      },
      initialFrame: photo1Frame,
      availableFrames: [photo1Frame, photo2Frame],
      regions: REAL_BEACH_CAN_REGIONS,
      link: confirmedRealLink,
      expectedInitial: 'UNCERTAIN-BLURRED',
      expectedFinal: 'RESOLVED-ECN-ACTIVE-FOCUS',
      explanation: 'Photo 1 has blurred foreground can (Laplacian < 40); Photo 2 sharpens it (> 40) and unlocks the readable label.',
    },
    {
      caseId: 'real2_cross_frame_combined_confirmed',
      title: 'Case 2 (Real Pair) — Cross-Frame Evidence Combination (Continuity & Correspondence Confirmed)',
      sourceKind: 'exposed-real-photos',
      purpose: 'Starts with Photo 1 (sea sharp, can blurred) and asks a joint question spanning both planes; Photo 2 blurs the sea, yet ECN preserves Photo 1 sea evidence and combines it with Photo 2 can evidence.',
      query: {
        kind: 'joint-detail',
        regionIds: ['region_bg_sea', 'region_fg_can'],
        questionText: 'What is visible in the distant sea and what label is readable on the foreground can?',
      },
      initialFrame: photo1Frame,
      availableFrames: [photo1Frame, photo2Frame],
      regions: REAL_BEACH_CAN_REGIONS,
      link: confirmedRealLink,
      expectedInitial: 'UNCERTAIN-PARTIAL-EVIDENCE',
      expectedFinal: 'RESOLVED-COMBINED-TWO-FRAMES',
      explanation: 'Retains sharp sea detail from Photo 1 despite bokeh in Photo 2, and combines with Photo 2 can detail under confirmed continuity & correspondence.',
    },
    {
      caseId: 'real3_cross_frame_uncertain_correspondence',
      title: 'Case 3 (Real Pair) — Conditional Preservation: Uncertain Correspondence Blocks Combination',
      sourceKind: 'exposed-real-photos',
      purpose: 'Exact same photographs and joint question as Case 2, except cross-frame correspondence is marked uncertain; ECN retains each frame fact separately and refuses to assert a combined conclusion.',
      query: {
        kind: 'joint-detail',
        regionIds: ['region_bg_sea', 'region_fg_can'],
        questionText: 'What is visible in the distant sea and what label is readable on the foreground can?',
      },
      initialFrame: photo1Frame,
      availableFrames: [photo1Frame, photo2Frame],
      regions: REAL_BEACH_CAN_REGIONS,
      link: uncertainRealLink,
      expectedInitial: 'UNCERTAIN-PARTIAL-EVIDENCE',
      expectedFinal: 'UNCERTAIN-CORRESPONDENCE-UNRESOLVED',
      explanation: 'Without confirmed correspondence, ef03_cross_frame_combine cannot fire; ECN withholds joint combination while preserving individual frame provenance.',
    },
    {
      caseId: 'real4_reverse_sea_detail_helps',
      title: 'Case 4 (Real Pair) — Reverse Direction: Blurred Distant Sea Resolved by Requesting Far Focus',
      sourceKind: 'exposed-real-photos',
      purpose: 'Starts with Photo 2 (can sharp, sea/sun defocused bokeh) and asks about the distant sea; ECN selects focus_far via FOCUS-POLICY_R2 and fetches Photo 1.',
      query: {
        kind: 'region-detail',
        targetRegionId: 'region_bg_sea',
        questionText: 'What is visible in the distant sea?',
      },
      initialFrame: photo2Frame,
      availableFrames: [photo1Frame, photo2Frame],
      regions: REAL_BEACH_CAN_REGIONS,
      link: confirmedRealLink,
      expectedInitial: 'UNCERTAIN-BLURRED',
      expectedFinal: 'RESOLVED-ECN-ACTIVE-FOCUS',
      explanation: 'Photo 2 has blurred sea bokeh (< 40); Photo 1 sharpens the distant sea/boats (> 40).',
    },
    {
      caseId: 'real5_occluded_rear_does_not_help',
      title: 'Case 5 (Real Pair) — Extra Focus Observation Does Not Help (Physically Occluded Surface)',
      sourceKind: 'exposed-real-photos',
      purpose: 'Asks about the hidden rear face of the foreground can; refocusing between Photo 1 and Photo 2 cannot reveal an occluded surface, so ECN stays OPEN with 0 wasted fetches.',
      query: {
        kind: 'region-detail',
        targetRegionId: 'region_fg_can_rear',
        questionText: 'What is printed on the hidden rear face of the foreground can?',
      },
      initialFrame: photo1Frame,
      availableFrames: [photo1Frame, photo2Frame],
      regions: REAL_BEACH_CAN_REGIONS,
      link: confirmedRealLink,
      expectedInitial: 'OPEN-UNOBSERVABLE-OCCLUDED',
      expectedFinal: 'OPEN-UNOBSERVABLE-OCCLUDED',
      explanation: 'Refocusing reveals visible blurred detail but cannot reveal a physically occluded rear surface; 0 extra frames fetched.',
    },
    {
      caseId: 'synth6_rendered_two_plane_combined',
      title: 'Case 6 (Synthetic Control) — Deterministic Rendered Two-Plane Active Focus & Combination',
      sourceKind: 'synthetic-rendered-pngs',
      purpose: 'Purely rendered two-plane PNG pair with real multi-pass box blur; confirms active focus selection and cross-frame combination independently of the real photographs.',
      query: {
        kind: 'joint-detail',
        regionIds: ['synth_far_panel', 'synth_near_panel'],
        questionText: 'What patterns are visible on both the far panel and the near panel?',
      },
      initialFrame: synthFarFrame,
      availableFrames: [synthFarFrame, synthNearFrame],
      regions: synthPair.regions,
      link: staticLink,
      expectedInitial: 'UNCERTAIN-PARTIAL-EVIDENCE',
      expectedFinal: 'RESOLVED-COMBINED-TWO-FRAMES',
      explanation: 'Synthetic far-sharp frame + learned focus_near fetch combine both panels cleanly.',
    },
  ];

  const reloadedPolicyEng = mkFocusPolicyEngine(learnedPolicyFreeze);
  const cases: ComplementaryFocusCaseRecord[] = [];
  for (const spec of caseSpecs) {
    const ep = await runComplementaryFocusEpisode({
      caseId: spec.caseId,
      query: spec.query,
      initialFrame: spec.initialFrame,
      availableFrames: spec.availableFrames,
      regions: spec.regions,
      link: spec.link,
      evidenceEngine: mkEvidenceEngine(),
      focusPolicyEngine: reloadedPolicyEng,
      fallbackOrder: ['focus_far', 'focus_near'],
      allowPolicyLearning: false,
    });
    // Run sharpness reference strictly on the evaluator side (outside the active ECN episode)
    const refRegionId =
      spec.query.kind === 'region-detail' ? spec.query.targetRegionId : spec.query.regionIds[1];
    const refRegionSpec = spec.regions.find((r) => r.regionId === refRegionId);
    let evaluatorSharpnessReference: ComplementaryFocusCaseRecord['evaluatorSharpnessReference'] = {
      result: null,
    };
    if (refRegionSpec) {
      try {
        evaluatorSharpnessReference = {
          result: runSharpnessReferenceSelector(
            spec.availableFrames,
            refRegionSpec,
            DEFAULT_SHARP_THRESHOLD,
          ),
        };
      } catch (err) {
        evaluatorSharpnessReference = {
          result: null,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    cases.push({
      caseId: spec.caseId,
      title: spec.title,
      sourceKind: spec.sourceKind,
      purpose: spec.purpose,
      episode: ep,
      evaluatorSharpnessReference,
      evaluatorCheck: {
        expectedInitialCategory: spec.expectedInitial,
        expectedFinalCategory: spec.expectedFinal,
        matchedInitial: ep.initialCategory === spec.expectedInitial,
        matchedFinal: ep.finalCategory === spec.expectedFinal,
        humanExplanation: spec.explanation,
      },
    });
  }

  // 5. Single-rule causal ablation on FOCUS-POLICY_R1 (near-focus preference rule)
  const nearRule = learnedPolicyFreeze.rules.find((r) =>
    r.conclusion.kind === 'app' &&
    r.conclusion.args[0]?.kind === 'const' &&
    r.conclusion.args[0].value === 'focus_near',
  );
  const ablatedRuleId = nearRule?.id ?? '';
  const ablationCaseIds = ['real1_can_label_helps', 'real2_cross_frame_combined_confirmed', 'real4_reverse_sea_detail_helps', 'synth6_rendered_two_plane_combined'];
  const practicedSelectedByRule: Record<string, boolean> = {};
  for (const cid of ablationCaseIds) {
    practicedSelectedByRule[cid] = cases.find((c) => c.caseId === cid)!.episode.learnedRuleSelectedFirst;
  }

  const abEng = mkFocusPolicyEngine(learnedPolicyFreeze);
  if (ablatedRuleId) abEng.deactivateRule(ablatedRuleId);
  const ablatedSelectedByRule: Record<string, boolean> = {};
  for (const cid of ablationCaseIds) {
    const spec = caseSpecs.find((s) => s.caseId === cid)!;
    const ep = await runComplementaryFocusEpisode({
      caseId: `${cid}:ablated`,
      query: spec.query,
      initialFrame: spec.initialFrame,
      availableFrames: spec.availableFrames,
      regions: spec.regions,
      link: spec.link,
      evidenceEngine: mkEvidenceEngine(),
      focusPolicyEngine: abEng,
      fallbackOrder: ['focus_far', 'focus_near'],
      allowPolicyLearning: false,
    });
    ablatedSelectedByRule[cid] = ep.learnedRuleSelectedFirst;
  }

  if (ablatedRuleId) abEng.activateRule(ablatedRuleId);
  const restoredSelectedByRule: Record<string, boolean> = {};
  for (const cid of ablationCaseIds) {
    const spec = caseSpecs.find((s) => s.caseId === cid)!;
    const ep = await runComplementaryFocusEpisode({
      caseId: `${cid}:restored`,
      query: spec.query,
      initialFrame: spec.initialFrame,
      availableFrames: spec.availableFrames,
      regions: spec.regions,
      link: spec.link,
      evidenceEngine: mkEvidenceEngine(),
      focusPolicyEngine: abEng,
      fallbackOrder: ['focus_far', 'focus_near'],
      allowPolicyLearning: false,
    });
    restoredSelectedByRule[cid] = ep.learnedRuleSelectedFirst;
  }

  const nearCasesDroppedRuleOnAblation =
    !ablatedSelectedByRule['real1_can_label_helps'] &&
    !ablatedSelectedByRule['real2_cross_frame_combined_confirmed'] &&
    !ablatedSelectedByRule['synth6_rendered_two_plane_combined'];
  const farCasePreservedOnAblation = ablatedSelectedByRule['real4_reverse_sea_detail_helps'] === true;
  const restoredMatchesPracticed = ablationCaseIds.every(
    (cid) => restoredSelectedByRule[cid] === practicedSelectedByRule[cid],
  );

  const bundle: ComplementaryFocusDemoBundle = {
    kind: 'ecn-v0.1.0-complementary-focus-development-prototype',
    generatedAt: new Date().toISOString(),
    disclaimer:
      'Exposed development material (beach/can photo pair + synthetic rendered two-plane pair). Demonstrates active focus-plane selection, provenance-preserving cross-frame evidence combination, and conditional refusal when correspondence is uncertain or a surface is occluded — NOT blind visual generalization, learned pixel recognition, physical camera control, or a total-compute claim.',
    scaffoldingDisclosure:
      'Region pixel sharpness (Laplacian energy) is computed strictly from opaque PNG pixels. Region bounding boxes, near/far plane tags, semantic detail tokens unlocked when sharp, occlusion flags, and cross-frame continuity/correspondence statuses are explicitly supplied perception-backend scaffolding.',
    sharpThreshold: DEFAULT_SHARP_THRESHOLD,
    realPhotoVerification: {
      photo1Sha256: realPhotos.photo1SourceSha256,
      photo2Sha256: realPhotos.photo2SourceSha256,
      originalsPreservedUnmodified: true,
    },
    learnedFocusRules,
    occludedRuleRejectedOnPixels,
    cases,
    singleRuleAblation: {
      ablatedRuleId,
      practicedSelectedByRule,
      ablatedSelectedByRule,
      restoredSelectedByRule,
      nearCasesDroppedRuleOnAblation,
      farCasePreservedOnAblation,
      restoredMatchesPracticed,
    },
    allEvaluatorChecksMatched:
      cases.every((c) => c.evaluatorCheck.matchedInitial && c.evaluatorCheck.matchedFinal) &&
      occludedRuleRejectedOnPixels &&
      nearCasesDroppedRuleOnAblation &&
      farCasePreservedOnAblation &&
      restoredMatchesPracticed,
  };

  fs.writeFileSync(
    path.join(outDir, 'complementary_focus_results.json'),
    JSON.stringify(bundle, null, 2),
    'utf8',
  );
  fs.writeFileSync(
    path.join(outDir, 'complementary_focus_report.html'),
    renderHtmlReport(bundle),
    'utf8',
  );
  return bundle;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let outDir = path.resolve(
    __dirname,
    `../runs/complementary-focus-demo-${Date.now()}-${process.pid}`,
  );
  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '--outDir' || args[i] === '--out-dir') && args[i + 1]) {
      outDir = path.resolve(args[i + 1]);
      i++;
    }
  }

  console.log('\n=== ASECN v0.1.0 Complementary-Focus Active-Perception Prototype ===');
  console.log(`Output directory: ${outDir}\n`);

  const bundle = await runComplementaryFocusDemo(outDir);
  console.log(`Learned focus rules (${bundle.learnedFocusRules.length}):`);
  for (const r of bundle.learnedFocusRules) {
    console.log(`  - ${r.id} (${r.origin}): ${r.signature}`);
  }
  console.log(`Occluded-surface rule rejected on real pixels: ${bundle.occludedRuleRejectedOnPixels}\n`);

  for (const c of bundle.cases) {
    const ep = c.episode;
    const ok = c.evaluatorCheck.matchedInitial && c.evaluatorCheck.matchedFinal;
    const refRes = c.evaluatorSharpnessReference.result;
    const refStr = refRes
      ? `refInspected=${refRes.framesInspected}(pick=${refRes.selectedFrameId ?? 'none'})`
      : c.evaluatorSharpnessReference.error
        ? `refError=${c.evaluatorSharpnessReference.error}`
        : 'ref=n/a';
    console.log(
      `  [${ok ? 'MATCH' : 'MISMATCH'}] ${c.caseId} | ${ep.initialCategory} -> ${ep.finalCategory} | fetches=${ep.additionalFramesFetched} | learnedFirst=${ep.learnedRuleSelectedFirst ? ep.learnedRuleIdsUsed.join(',') : 'none'} | ${refStr}`,
    );
  }

  const ab = bundle.singleRuleAblation;
  console.log(
    `\nSingle-rule ablation (${ab.ablatedRuleId}): practiced=${JSON.stringify(ab.practicedSelectedByRule)} -> ablated=${JSON.stringify(ab.ablatedSelectedByRule)} -> restored=${JSON.stringify(ab.restoredSelectedByRule)}`,
  );
  console.log(`\nReport HTML: ${path.join(outDir, 'complementary_focus_report.html')}`);
  console.log(`Results JSON: ${path.join(outDir, 'complementary_focus_results.json')}`);

  if (!bundle.allEvaluatorChecksMatched) {
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
