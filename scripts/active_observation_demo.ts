/**
 * Small Bounded Active-Observation ("Look Again") Development Prototype.
 *
 * Uses the shared `UniversalECN` engine (`src/core/universalEngine.ts`, zero edits)
 * in TWO separate domain-sliced roles:
 *   - `obsPolicyEngine` (`ActiveObservationPack`): learns, retains, reloads, and
 *     ablates reusable viewing-action rules verified experimentally on real
 *     rendered 4x-overview and 1x-crop PNGs.
 *   - `spatialEngine` (`SpatialGeoPack`, untouched): reasons over pixel-extracted
 *     2D observations and updates conclusions once real crop pixels arrive.
 *
 * Scope disclosure:
 *   - Visible, deliberately chosen rendered development fixtures ONLY.
 *   - Fixed pixel-only detector (`planarPerceptionAdapter`).
 *   - NOT blind visual generalization, NOT learned pixel recognition, and NOT
 *     multi-camera 3D reconstruction.
 */

import * as fs from 'fs';
import * as path from 'path';
import { UniversalECN, EngineFreeze } from '../src/core/universalEngine';
import { createSpatialGeoPack } from '../src/domains/spatialGeoPack';
import { buildSpatialFoundationFreeze } from '../src/domains/spatialFoundation';
import {
  PLANAR_COLOR_PALETTE,
  PlanarSceneImageSpec,
  renderPlanarSceneToPng,
} from '../src/vision/planarSceneRenderer';
import {
  InspectionActionName,
  createActiveObservationPack,
  parseActiveObsTerm,
} from '../src/vision/activeObservationPack';
import {
  ActiveObservationEpisodeResult,
  formatRuleSignature,
  runActiveObservationEpisode,
} from '../src/vision/activeObservationLoop';
import { VisionAnswerCategory } from '../src/vision/planarVisionPipeline';

export interface ActiveSceneFixture {
  readonly id: string;
  readonly split: 'practice' | 'eval-dev';
  readonly title: string;
  readonly purpose: string;
  readonly hiResSpec: PlanarSceneImageSpec;
  readonly query: string;
  /** Held strictly evaluator-side; never passed to perception or ECN. */
  readonly evaluatorGroundTruth: {
    readonly expectedInitialCategory: VisionAnswerCategory;
    readonly expectedFinalCategory: VisionAnswerCategory;
    readonly expectedResolvable: boolean;
    readonly humanExplanation: string;
  };
}

export const ACTIVE_PRACTICE_SCENES: readonly ActiveSceneFixture[] = Object.freeze([
  {
    id: 'p1_h_gap',
    split: 'practice',
    title: 'Practice 1 — Horizontal Seam Ambiguity',
    purpose: 'Coarse 4x overview blurs a 6px horizontal gap into a 2px margin uncertainty; practice discovers which 1x crop resolves horizontal seams.',
    hiResSpec: {
      width: 640,
      height: 320,
      rects: [
        { id: 'box_red', x: 120, y: 100, width: 120, height: 120 },
        { id: 'box_blue', x: 246, y: 100, width: 120, height: 120 }, // 6px gap
      ],
    },
    query: 'left_of(box_red, box_blue)',
    evaluatorGroundTruth: {
      expectedInitialCategory: 'UNCERTAIN-PERCEPTION-MARGIN',
      expectedFinalCategory: 'ENTAILED-DIRECT-OBSERVATION',
      expectedResolvable: true,
      humanExplanation: '6px world gap is ambiguous at 4x coarse resolution (2px) and clearly left_of at 1x zoom.',
    },
  },
  {
    id: 'p2_v_gap',
    split: 'practice',
    title: 'Practice 2 — Vertical Seam Ambiguity',
    purpose: 'Coarse 4x overview blurs a 6px vertical gap into a 2px margin uncertainty; practice discovers which 1x crop resolves vertical seams.',
    hiResSpec: {
      width: 640,
      height: 320,
      rects: [
        { id: 'box_red', x: 220, y: 60, width: 120, height: 80 },
        { id: 'box_blue', x: 220, y: 146, width: 120, height: 80 }, // 6px vertical gap
      ],
    },
    query: 'above(box_red, box_blue)',
    evaluatorGroundTruth: {
      expectedInitialCategory: 'UNCERTAIN-PERCEPTION-MARGIN',
      expectedFinalCategory: 'ENTAILED-DIRECT-OBSERVATION',
      expectedResolvable: true,
      humanExplanation: '6px world vertical gap is ambiguous at 4x overview and clearly above at 1x zoom.',
    },
  },
  {
    id: 'p3_cov_margin',
    split: 'practice',
    title: 'Practice 3 — Coverage Perimeter Ambiguity',
    purpose: 'Coarse 4x overview shrinks a 4px inward coverage margin to 1px (< containMarginPx=2); practice discovers that full-perimeter inspection resolves covers_xy.',
    hiResSpec: {
      width: 640,
      height: 320,
      rects: [
        { id: 'box_blue', x: 120, y: 80, width: 160, height: 160 },
        { id: 'box_orange', x: 124, y: 84, width: 152, height: 152 }, // 4px inward margin
      ],
    },
    query: 'covers_xy(box_blue, box_orange)',
    evaluatorGroundTruth: {
      expectedInitialCategory: 'UNCERTAIN-PERCEPTION-MARGIN',
      expectedFinalCategory: 'ENTAILED-DIRECT-OBSERVATION',
      expectedResolvable: true,
      humanExplanation: '4px inward margin shrinks to 1px at 4x overview and resolves cleanly in a 1x perimeter crop.',
    },
  },
  {
    id: 'p4_unobservable_3d',
    split: 'practice',
    title: 'Practice 4 — Unobservable 3D Control (No False Rule)',
    purpose: '2D coverage leaves 3D occludes OPEN; no 2D zoom resolves 3D depth, and ECN admits zero rules here.',
    hiResSpec: {
      width: 640,
      height: 320,
      rects: [
        { id: 'box_blue', x: 180, y: 60, width: 160, height: 160 },
        { id: 'box_orange', x: 220, y: 100, width: 80, height: 80 },
      ],
    },
    query: 'occludes(box_blue, box_orange)',
    evaluatorGroundTruth: {
      expectedInitialCategory: 'OPEN-UNOBSERVABLE-3D',
      expectedFinalCategory: 'OPEN-UNOBSERVABLE-3D',
      expectedResolvable: false,
      humanExplanation: 'Single-view 2D images cannot establish depth ordering; 2D zoom cannot resolve occludes.',
    },
  },
]);

export const ACTIVE_EVAL_SCENES: readonly ActiveSceneFixture[] = Object.freeze([
  {
    id: 'eval1_h_gap_direct',
    split: 'eval-dev',
    title: 'Eval 1 — New Colors Horizontal Seam',
    purpose: 'Different colors and positions from practice; tests 1-shot learned horizontal-seam selection.',
    hiResSpec: {
      width: 640,
      height: 320,
      rects: [
        { id: 'box_green', x: 160, y: 112, width: 120, height: 104 },
        { id: 'box_purple', x: 286, y: 112, width: 120, height: 104 }, // 6px gap
      ],
    },
    query: 'left_of(box_green, box_purple)',
    evaluatorGroundTruth: {
      expectedInitialCategory: 'UNCERTAIN-PERCEPTION-MARGIN',
      expectedFinalCategory: 'ENTAILED-DIRECT-OBSERVATION',
      expectedResolvable: true,
      humanExplanation: '6px world horizontal gap between box_green and box_purple resolves to left_of on 1x horizontal-seam crop.',
    },
  },
  {
    id: 'eval2_v_gap_direct',
    split: 'eval-dev',
    title: 'Eval 2 — New Colors Vertical Seam',
    purpose: 'Different colors and positions from practice; tests 1-shot learned vertical-seam selection.',
    hiResSpec: {
      width: 640,
      height: 320,
      rects: [
        { id: 'box_orange', x: 260, y: 48, width: 120, height: 80 },
        { id: 'box_teal', x: 260, y: 134, width: 120, height: 80 }, // 6px vertical gap
      ],
    },
    query: 'above(box_orange, box_teal)',
    evaluatorGroundTruth: {
      expectedInitialCategory: 'UNCERTAIN-PERCEPTION-MARGIN',
      expectedFinalCategory: 'ENTAILED-DIRECT-OBSERVATION',
      expectedResolvable: true,
      humanExplanation: '6px world vertical gap between box_orange and box_teal resolves to above on 1x vertical-seam crop.',
    },
  },
  {
    id: 'eval3_cov_margin_direct',
    split: 'eval-dev',
    title: 'Eval 3 — New Colors Coverage Perimeter',
    purpose: 'Different colors and positions from practice; tests 1-shot learned perimeter selection.',
    hiResSpec: {
      width: 640,
      height: 320,
      rects: [
        { id: 'box_purple', x: 200, y: 64, width: 160, height: 160 },
        { id: 'box_teal', x: 204, y: 68, width: 152, height: 152 }, // 4px inward margin
      ],
    },
    query: 'covers_xy(box_purple, box_teal)',
    evaluatorGroundTruth: {
      expectedInitialCategory: 'UNCERTAIN-PERCEPTION-MARGIN',
      expectedFinalCategory: 'ENTAILED-DIRECT-OBSERVATION',
      expectedResolvable: true,
      humanExplanation: '4px inward margin resolves to covers_xy(box_purple, box_teal) on 1x perimeter crop.',
    },
  },
  {
    id: 'eval4_h_gap_plus_ecn_chain',
    split: 'eval-dev',
    title: 'Eval 4 — Active Inspection Enabling Multi-Step ECN Inference',
    purpose: 'Overview establishes covers_xy(box_purple, box_teal) but leaves the 6px horizontal gap between box_purple and box_orange ambiguous, blocking disjoint_xy(box_teal, box_orange); 1 learned 1x crop resolves left_of(box_purple, box_orange) so SpatialGeoPack ECN composes sf07 + sf09.',
    hiResSpec: {
      width: 640,
      height: 320,
      rects: [
        { id: 'box_purple', x: 80, y: 64, width: 160, height: 160 },
        { id: 'box_teal', x: 112, y: 96, width: 96, height: 96 }, // 32px inward margin -> clear covers_xy in overview
        { id: 'box_orange', x: 246, y: 88, width: 140, height: 112 }, // 6px gap from purple -> uncertain in overview
      ],
    },
    query: 'disjoint_xy(box_teal, box_orange)',
    evaluatorGroundTruth: {
      expectedInitialCategory: 'OPEN-UNDERDETERMINED',
      expectedFinalCategory: 'ENTAILED-ECN-INFERRED',
      expectedResolvable: true,
      humanExplanation: '1x horizontal-seam crop resolves left_of(box_purple, box_orange), enabling ECN to compose covers_xy(box_purple, box_teal) + left_of(box_purple, box_orange) -> disjoint_xy(box_teal, box_orange).',
    },
  },
  {
    id: 'eval5_submargin_unresolvable',
    split: 'eval-dev',
    title: 'Eval 5 — Genuine Sub-Margin Gap (Remains Uncertain After Zoom)',
    purpose: 'True 1x gap is only 2px (< minSeparationPx=3); even after ECN selects the right 1x crop, real pixels still fall inside the margin so ECN honestly remains uncertain.',
    hiResSpec: {
      width: 640,
      height: 320,
      rects: [
        { id: 'box_green', x: 160, y: 100, width: 120, height: 120 },
        { id: 'box_orange', x: 282, y: 100, width: 120, height: 120 }, // 2px world gap -> still < 3px at 1x!
      ],
    },
    query: 'left_of(box_green, box_orange)',
    evaluatorGroundTruth: {
      expectedInitialCategory: 'UNCERTAIN-PERCEPTION-MARGIN',
      expectedFinalCategory: 'UNCERTAIN-PERCEPTION-MARGIN',
      expectedResolvable: false,
      humanExplanation: 'True gap is 2px (< 3px required margin), so 1x inspection honestly leaves left_of uncertain.',
    },
  },
  {
    id: 'eval6_unobservable_3d',
    split: 'eval-dev',
    title: 'Eval 6 — Single-View 3D Occlusion (0 Wasted 2D Crops, Remains OPEN)',
    purpose: 'Overview clearly shows 2D covers_xy(box_green, box_orange); 3D occludes cannot be settled by 2D zoom, so 0 redundant 2D crops are requested and conclusion stays OPEN.',
    hiResSpec: {
      width: 640,
      height: 320,
      rects: [
        { id: 'box_green', x: 200, y: 60, width: 160, height: 160 },
        { id: 'box_orange', x: 240, y: 100, width: 80, height: 80 },
      ],
    },
    query: 'occludes(box_green, box_orange)',
    evaluatorGroundTruth: {
      expectedInitialCategory: 'OPEN-UNOBSERVABLE-3D',
      expectedFinalCategory: 'OPEN-UNOBSERVABLE-3D',
      expectedResolvable: false,
      humanExplanation: '2D coverage does not decide 3D occlusion; stays OPEN-UNOBSERVABLE-3D with 0 wasted 2D crops.',
    },
  },
]);

const ALL_FIXED_ACTION_ORDERS: readonly (readonly InspectionActionName[])[] = Object.freeze([
  ['inspect_h_seam', 'inspect_v_seam', 'inspect_perimeter'],
  ['inspect_h_seam', 'inspect_perimeter', 'inspect_v_seam'],
  ['inspect_v_seam', 'inspect_h_seam', 'inspect_perimeter'],
  ['inspect_v_seam', 'inspect_perimeter', 'inspect_h_seam'],
  ['inspect_perimeter', 'inspect_h_seam', 'inspect_v_seam'],
  ['inspect_perimeter', 'inspect_v_seam', 'inspect_h_seam'],
]);

export interface ActiveDemoBundle {
  readonly kind: 'ecn-v0.1.0-active-observation-development-prototype';
  readonly generatedAt: string;
  readonly disclaimer: string;
  readonly practiceEpisodes: readonly ActiveObservationEpisodeResult[];
  readonly learnedViewingRules: ReadonlyArray<{
    readonly id: string;
    readonly signature: string;
    readonly origin: string;
  }>;
  readonly false3DRuleRejectedOnPixels: boolean;
  readonly evalEpisodes: ReadonlyArray<{
    readonly fixtureId: string;
    readonly title: string;
    readonly purpose: string;
    readonly episode: ActiveObservationEpisodeResult;
    readonly evaluatorCheck: {
      readonly expectedInitialCategory: VisionAnswerCategory;
      readonly expectedFinalCategory: VisionAnswerCategory;
      readonly matchedInitial: boolean;
      readonly matchedFinal: boolean;
      readonly humanExplanation: string;
    };
  }>;
  readonly baselineComparisons: {
    readonly resolvableEvalSceneIds: readonly string[];
    readonly balanced3SceneIds: readonly string[];
    readonly learnedPolicyInspectionsPerScene: Readonly<Record<string, number>>;
    readonly learnedTotalResolvable: number;
    readonly learnedAvgBalanced3: number;
    readonly fixedOrderPermutations: ReadonlyArray<{
      readonly order: readonly InspectionActionName[];
      readonly perScene: Readonly<Record<string, number>>;
      readonly totalResolvable: number;
      readonly avgBalanced3: number;
    }>;
  };
  readonly singleRuleAblation: {
    readonly ablatedRuleId: string;
    readonly fallbackOrderUsed: readonly InspectionActionName[];
    readonly practicedPerScene: Readonly<Record<string, number>>;
    readonly ablatedPerScene: Readonly<Record<string, number>>;
    readonly restoredPerScene: Readonly<Record<string, number>>;
    readonly horizontalDegradedOnAblation: boolean;
    readonly verticalAndCoveragePreservedOnAblation: boolean;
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

function badgeClass(cat: VisionAnswerCategory): string {
  if (cat === 'ENTAILED-DIRECT-OBSERVATION' || cat === 'ENTAILED-ECN-INFERRED') return 'badge-ok';
  if (cat === 'CONTRADICTED') return 'badge-contra';
  return 'badge-open';
}

function renderActiveHtmlReport(bundle: ActiveDemoBundle): string {
  const legend = Object.entries(PLANAR_COLOR_PALETTE)
    .map(
      ([id, c]) =>
        `<span class="chip"><span class="sw" style="background:${c.hex}"></span><code>${id}</code></span>`,
    )
    .join(' ');

  const learnedRulesHtml = bundle.learnedViewingRules
    .map((r) => `<li><code>${escapeHtml(r.id)}</code> (${escapeHtml(r.origin)}): <code>${escapeHtml(r.signature)}</code></li>`)
    .join('');

  const permRows = bundle.baselineComparisons.fixedOrderPermutations
    .map(
      (p) =>
        `<tr><td><code>${escapeHtml(p.order.join(' → '))}</code></td><td>${bundle.baselineComparisons.resolvableEvalSceneIds.map((id) => p.perScene[id]).join(' / ')}</td><td><strong>${p.totalResolvable}</strong></td><td>${p.avgBalanced3.toFixed(2)}</td></tr>`,
    )
    .join('\n');

  const cards = bundle.evalEpisodes
    .map((item) => {
      const ep = item.episode;
      const cropImgs =
        ep.inspectionsExecuted.length > 0
          ? ep.inspectionsExecuted
              .map(
                (st) =>
                  `<div class="crop-box">
                    <div class="meta">Step ${st.stepIndex}: <code>${escapeHtml(st.action)}(${escapeHtml(st.objects.join(', '))})</code> (${escapeHtml(st.selectedBy)}${st.learnedRuleIds.length ? ` [${escapeHtml(st.learnedRuleIds.join(', '))}]` : ''})</div>
                    ${st.cropPngFilename ? `<img class="crop-img" src="images/${escapeHtml(st.cropPngFilename)}" alt="${escapeHtml(st.action)}" />` : ''}
                    <div class="meta">Crop rect: <code>(${st.cropRect.x},${st.cropRect.y}) ${st.cropRect.width}×${st.cropRect.height}px</code></div>
                    <div class="meta">Crop observations: <code>${escapeHtml(st.cropCertainObservations.join(', ') || '(none)')}</code> | newly added: <code>${escapeHtml(st.newlyAddedObservations.join(', ') || '(none)')}</code></div>
                  </div>`,
              )
              .join('')
          : '<div class="muted">No 2D crop requested (0 wasted inspections).</div>';

      return `<section class="card">
        <div class="card-head">
          <div>
            <h2>${escapeHtml(item.title)}</h2>
            <p class="purpose">${escapeHtml(item.purpose)}</p>
          </div>
          <div class="badges">
            <span class="badge ${badgeClass(ep.initialAnswerCategory)}">Init: ${escapeHtml(ep.initialAnswerCategory)}</span>
            <span class="arrow">→</span>
            <span class="badge ${badgeClass(ep.finalAnswerCategory)}">Final: ${escapeHtml(ep.finalAnswerCategory)}</span>
          </div>
        </div>
        <div class="qbar">
          <strong>Query:</strong> <code>${escapeHtml(ep.query)}</code>
          <span class="sep">|</span>
          <strong>Inspections used:</strong> <code>${ep.totalInspectionsUsed}</code>
          <span class="sep">|</span>
          <strong>Selected by learned ECN rule:</strong> <code>${ep.learnedRuleSelectedFirst ? ep.learnedRuleIdsUsed.join(', ') : 'none'}</code>
        </div>
        <div class="grid">
          <div class="col">
            <h3>1. Coarse 4× Overview PNG</h3>
            ${ep.overviewPngFilename ? `<img class="overview-img" src="images/${escapeHtml(ep.overviewPngFilename)}" alt="overview" />` : ''}
            <div class="meta">Coarse certain: <code>${escapeHtml(ep.initialPerception.certainObservations.join(', ') || '(none)')}</code></div>
            <div class="meta">Coarse uncertain: <code>${escapeHtml(ep.initialPerception.uncertainObservations.map((u) => `${u.kind}:${u.withheldCandidate}(${u.measuredPx}px)`).join('; ') || '(none)')}</code></div>
          </div>
          <div class="col">
            <h3>2. Active 1× Pixel Inspection(s)</h3>
            ${cropImgs}
          </div>
          <div class="col">
            <h3>3. Updated ECN Spatial Conclusion</h3>
            <p class="summary">${escapeHtml(ep.finalSummary)}</p>
            <div class="meta">Final merged observations: <code>${escapeHtml(ep.finalCertainObservations.join(', ') || '(none)')}</code></div>
            <div class="meta">Spatial ECN status: <code>${escapeHtml(ep.finalEcnStatus)}</code> | rules: <code>${escapeHtml(ep.finalSpatialRuleIds.join(', ') || '(none)')}</code></div>
          </div>
        </div>
        <div class="eval-strip">
          <strong>Evaluator-Side Ground Truth (held separate):</strong>
          Expected <code>${escapeHtml(item.evaluatorCheck.expectedInitialCategory)} → ${escapeHtml(item.evaluatorCheck.expectedFinalCategory)}</code> —
          <strong>${item.evaluatorCheck.matchedInitial && item.evaluatorCheck.matchedFinal ? 'MATCH' : 'MISMATCH'}</strong>.
          ${escapeHtml(item.evaluatorCheck.humanExplanation)}
        </div>
      </section>`;
    })
    .join('\n');

  const ab = bundle.singleRuleAblation;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>ASECN v0.1.0 — Active-Observation ("Look Again") Prototype</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px; line-height: 1.45; }
    .container { max-width: 1240px; margin: 0 auto; }
    h1 { margin: 0 0 8px 0; font-size: 24px; }
    .disclaimer { background: #fffbeb; border: 1px solid #f59e0b; border-radius: 8px; padding: 12px 16px; font-size: 13px; color: #78350f; margin-bottom: 14px; }
    .panel { background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px 18px; margin-bottom: 16px; }
    .panel h2 { margin: 0 0 8px 0; font-size: 16px; }
    .legend { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; font-size: 13px; }
    .chip { display: inline-flex; align-items: center; gap: 6px; }
    .sw { width: 12px; height: 12px; border-radius: 3px; border: 1px solid rgba(0,0,0,0.15); display: inline-block; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
    th, td { border: 1px solid #e2e8f0; padding: 6px 10px; text-align: left; }
    th { background: #f1f5f9; }
    .highlight-row { background: #ecfdf5; }
    .card { background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; margin-bottom: 18px; overflow: hidden; }
    .card-head { padding: 14px 18px; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; flex-wrap: wrap; }
    .card-head h2 { margin: 0 0 4px 0; font-size: 17px; }
    .purpose { margin: 0; font-size: 13px; color: #475569; }
    .badges { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .arrow { font-weight: 700; color: #64748b; }
    .badge { padding: 4px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .badge-ok { background: #dcfce7; color: #166534; }
    .badge-contra { background: #fee2e2; color: #991b1b; }
    .badge-open { background: #fef3c7; color: #92400e; }
    .qbar { background: #f1f5f9; padding: 8px 18px; font-size: 13px; border-bottom: 1px solid #e2e8f0; }
    .sep { margin: 0 10px; color: #94a3b8; }
    .grid { display: grid; grid-template-columns: 300px 1.1fr 1fr; gap: 16px; padding: 14px 18px; }
    @media (max-width: 980px) { .grid { grid-template-columns: 1fr; } }
    .col h3 { margin: 0 0 8px 0; font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: #334155; }
    .overview-img { width: 260px; border: 1px solid #cbd5e1; border-radius: 6px; image-rendering: pixelated; display: block; margin-bottom: 8px; }
    .crop-box { border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px; background: #f8fafc; margin-bottom: 8px; }
    .crop-img { max-width: 180px; min-width: 96px; border: 1px solid #94a3b8; border-radius: 4px; image-rendering: pixelated; display: block; margin: 6px 0; }
    .meta { font-size: 12px; color: #334155; margin-bottom: 4px; }
    .summary { margin: 0 0 8px 0; font-size: 13px; font-weight: 500; }
    .muted { color: #64748b; font-style: italic; font-size: 13px; }
    .eval-strip { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 9px 18px; font-size: 12px; color: #334155; }
    code { background: #f1f5f9; padding: 1px 4px; border-radius: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <h1>ASECN v0.1.0 — Active-Observation ("Look Again") Prototype</h1>
    <div class="disclaimer">
      <strong>Development Prototype Notice:</strong> ${escapeHtml(bundle.disclaimer)}
      Generated at <code>${escapeHtml(bundle.generatedAt)}</code> | Evaluator checks matched: <code>${bundle.evalEpisodes.filter((e) => e.evaluatorCheck.matchedInitial && e.evaluatorCheck.matchedFinal).length}/${bundle.evalEpisodes.length}</code>.
    </div>
    <div class="panel legend"><strong>Disclosed Fixed Palette:</strong> ${legend}</div>
    <div class="panel">
      <h2>Learned Viewing Rules Acquired by Shared <code>UniversalECN</code> (Zero Rules Before Practice)</h2>
      <ul>${learnedRulesHtml}</ul>
      <div class="meta">Negative control — false 3D-zoom rule rejected on real calibration pixels: <strong>${bundle.false3DRuleRejectedOnPixels ? 'YES' : 'NO'}</strong>.</div>
    </div>
    <div class="panel">
      <h2>Inspections Used: Learned ECN Policy vs. All 6 Fixed-Order Baselines &amp; Single-Rule Ablation</h2>
      <table>
        <thead>
          <tr><th>Policy / Fixed Order</th><th>Per Resolvable Eval Scene (${escapeHtml(bundle.baselineComparisons.resolvableEvalSceneIds.join(' / '))})</th><th>Total (4 scenes)</th><th>Avg (3 balanced types)</th></tr>
        </thead>
        <tbody>
          <tr class="highlight-row"><td><strong>Learned ECN Viewing Policy (reloaded freeze)</strong></td><td>${bundle.baselineComparisons.resolvableEvalSceneIds.map((id) => bundle.baselineComparisons.learnedPolicyInspectionsPerScene[id]).join(' / ')}</td><td><strong>${bundle.baselineComparisons.learnedTotalResolvable}</strong></td><td><strong>${bundle.baselineComparisons.learnedAvgBalanced3.toFixed(2)}</strong></td></tr>
          ${permRows}
        </tbody>
      </table>
      <div class="meta" style="margin-top:8px;">
        <strong>Single-Rule Causal Ablation (<code>${escapeHtml(ab.ablatedRuleId)}</code>, fallback <code>${escapeHtml(ab.fallbackOrderUsed.join(' → '))}</code>):</strong>
        practiced=<code>${JSON.stringify(ab.practicedPerScene)}</code> →
        ablated=<code>${JSON.stringify(ab.ablatedPerScene)}</code> →
        restored=<code>${JSON.stringify(ab.restoredPerScene)}</code>.
      </div>
    </div>
    ${cards}
  </div>
</body>
</html>`;
}

export async function runActiveObservationDemo(outDir: string): Promise<ActiveDemoBundle> {
  const imagesDir = path.join(outDir, 'images');
  fs.mkdirSync(imagesDir, { recursive: true });

  // Build frozen 10-rule spatial foundation once (shared UniversalECN on SpatialGeoPack)
  const spatialFound = await buildSpatialFoundationFreeze(300);
  const mkSpatialEngine = (): UniversalECN => {
    const eng = new UniversalECN(createSpatialGeoPack(), {
      maxVerifierCalls: 500,
      maxClimbDepth: 3,
      maxBranchesPerNode: 20,
      enableSchematicProposer: false,
      enableAtomicBricks: false,
      enableIndexedMatching: true,
    });
    eng.importFreeze(spatialFound.freeze);
    return eng;
  };

  // Shared UniversalECN on ActiveObservationPack starts with ZERO viewing rules!
  const mkPolicyEngine = (freeze?: EngineFreeze): UniversalECN => {
    const eng = new UniversalECN(createActiveObservationPack(), {
      maxVerifierCalls: 200,
      maxClimbDepth: 1,
      maxBranchesPerNode: 8,
      enableSchematicProposer: true,
      enableAtomicBricks: false,
      enableIndexedMatching: true,
    });
    if (freeze) eng.importFreeze(freeze);
    return eng;
  };

  // 1. Practice phase on 4 rendered coarse-overview scenes
  const practicePolicyEng = mkPolicyEngine();
  const practiceEpisodes: ActiveObservationEpisodeResult[] = [];
  for (const fx of ACTIVE_PRACTICE_SCENES) {
    const rendered = renderPlanarSceneToPng(fx.hiResSpec);
    const ep = await runActiveObservationEpisode({
      sceneId: fx.id,
      hiResRgba: rendered.rgba,
      hiResWidth: rendered.width,
      hiResHeight: rendered.height,
      hiResPng: rendered.png,
      query: fx.query,
      spatialEngine: mkSpatialEngine(),
      obsPolicyEngine: practicePolicyEng,
      fallbackOrder: ['inspect_v_seam', 'inspect_perimeter', 'inspect_h_seam'],
      allowPolicyLearning: true,
      saveImagesDir: imagesDir,
    });
    practiceEpisodes.push(ep);
  }

  // Explicit negative control: verify that a false 3D-zoom rule is rejected by ActiveObservationPack on real pixels
  const negPack = createActiveObservationPack();
  const false3DCheck = await negPack.verify(
    [parseActiveObsTerm('covers_xy(box_blue, box_orange)'), parseActiveObsTerm('query_3d(box_blue, box_orange)')],
    parseActiveObsTerm('choose_action(inspect_perimeter, box_blue, box_orange)'),
  );
  const false3DRuleRejectedOnPixels = !false3DCheck.ok && false3DCheck.label === 'REJECTED-invalid';

  // Freeze & reload viewing policy into a fresh UniversalECN instance
  const learnedPolicyFreeze = practicePolicyEng.exportFreeze();
  const learnedViewingRules = learnedPolicyFreeze.rules.map((r) => ({
    id: r.id,
    signature: formatRuleSignature(r.premises, r.conclusion),
    origin: r.origin,
  }));

  // 2. Evaluation phase on 6 separate visible development scenes using reloaded freeze
  const reloadedPolicyEng = mkPolicyEngine(learnedPolicyFreeze);
  const evalEpisodes: ActiveDemoBundle['evalEpisodes'][number][] = [];
  const evalRenderedCache = new Map<string, ReturnType<typeof renderPlanarSceneToPng>>();

  for (const fx of ACTIVE_EVAL_SCENES) {
    const rendered = renderPlanarSceneToPng(fx.hiResSpec);
    evalRenderedCache.set(fx.id, rendered);
    const ep = await runActiveObservationEpisode({
      sceneId: fx.id,
      hiResRgba: rendered.rgba,
      hiResWidth: rendered.width,
      hiResHeight: rendered.height,
      hiResPng: rendered.png,
      query: fx.query,
      spatialEngine: mkSpatialEngine(),
      obsPolicyEngine: reloadedPolicyEng,
      fallbackOrder: ['inspect_v_seam', 'inspect_perimeter', 'inspect_h_seam'],
      allowPolicyLearning: false,
      saveImagesDir: imagesDir,
    });
    evalEpisodes.push({
      fixtureId: fx.id,
      title: fx.title,
      purpose: fx.purpose,
      episode: ep,
      evaluatorCheck: {
        expectedInitialCategory: fx.evaluatorGroundTruth.expectedInitialCategory,
        expectedFinalCategory: fx.evaluatorGroundTruth.expectedFinalCategory,
        matchedInitial: ep.initialAnswerCategory === fx.evaluatorGroundTruth.expectedInitialCategory,
        matchedFinal: ep.finalAnswerCategory === fx.evaluatorGroundTruth.expectedFinalCategory,
        humanExplanation: fx.evaluatorGroundTruth.humanExplanation,
      },
    });
  }

  // 3. Compare learned policy against ALL 6 fixed action-order permutations (empty policy engine)
  const resolvableFixtures = ACTIVE_EVAL_SCENES.filter((f) => f.evaluatorGroundTruth.expectedResolvable);
  const resolvableEvalSceneIds = resolvableFixtures.map((f) => f.id);
  const balanced3SceneIds = ['eval1_h_gap_direct', 'eval2_v_gap_direct', 'eval3_cov_margin_direct'];

  const learnedPolicyInspectionsPerScene: Record<string, number> = {};
  for (const item of evalEpisodes) {
    if (resolvableEvalSceneIds.includes(item.fixtureId)) {
      learnedPolicyInspectionsPerScene[item.fixtureId] = item.episode.totalInspectionsUsed;
    }
  }
  const learnedTotalResolvable = resolvableEvalSceneIds.reduce(
    (s, id) => s + learnedPolicyInspectionsPerScene[id],
    0,
  );
  const learnedAvgBalanced3 =
    balanced3SceneIds.reduce((s, id) => s + learnedPolicyInspectionsPerScene[id], 0) /
    balanced3SceneIds.length;

  const fixedOrderPermutations: Array<{
    order: readonly InspectionActionName[];
    perScene: Record<string, number>;
    totalResolvable: number;
    avgBalanced3: number;
  }> = [];

  for (const order of ALL_FIXED_ACTION_ORDERS) {
    const emptyPolicy = mkPolicyEngine();
    const perScene: Record<string, number> = {};
    let allResolved = true;
    for (const fx of resolvableFixtures) {
      const rendered = evalRenderedCache.get(fx.id)!;
      const ep = await runActiveObservationEpisode({
        sceneId: `${fx.id}:fixed`,
        hiResRgba: rendered.rgba,
        hiResWidth: rendered.width,
        hiResHeight: rendered.height,
        hiResPng: rendered.png,
        query: fx.query,
        spatialEngine: mkSpatialEngine(),
        obsPolicyEngine: emptyPolicy,
        fallbackOrder: order,
        allowPolicyLearning: false,
      });
      if (ep.finalAnswerCategory !== fx.evaluatorGroundTruth.expectedFinalCategory) {
        allResolved = false;
      }
      perScene[fx.id] = ep.totalInspectionsUsed;
    }
    if (!allResolved) {
      throw new Error(`Fixed-order baseline [${order.join(',')}] failed to resolve all resolvable eval scenes`);
    }
    const totalResolvable = resolvableEvalSceneIds.reduce((s, id) => s + perScene[id], 0);
    const avgBalanced3 =
      balanced3SceneIds.reduce((s, id) => s + perScene[id], 0) / balanced3SceneIds.length;
    fixedOrderPermutations.push({ order, perScene, totalResolvable, avgBalanced3 });
  }

  // 4. Single-rule causal ablation on the learned horizontal-seam rule
  const hRule = learnedPolicyFreeze.rules.find((r) =>
    r.premises.some((p) => p.kind === 'app' && p.op === 'uncertain_h'),
  );
  const ablatedRuleId = hRule?.id ?? '';
  const ablationFallback: readonly InspectionActionName[] = [
    'inspect_v_seam',
    'inspect_perimeter',
    'inspect_h_seam',
  ];

  const ablationEng = mkPolicyEngine(learnedPolicyFreeze);
  if (ablatedRuleId) ablationEng.deactivateRule(ablatedRuleId);
  const ablatedPerScene: Record<string, number> = {};
  for (const fx of resolvableFixtures) {
    const rendered = evalRenderedCache.get(fx.id)!;
    const ep = await runActiveObservationEpisode({
      sceneId: `${fx.id}:ablated`,
      hiResRgba: rendered.rgba,
      hiResWidth: rendered.width,
      hiResHeight: rendered.height,
      hiResPng: rendered.png,
      query: fx.query,
      spatialEngine: mkSpatialEngine(),
      obsPolicyEngine: ablationEng,
      fallbackOrder: ablationFallback,
      allowPolicyLearning: false,
    });
    ablatedPerScene[fx.id] = ep.totalInspectionsUsed;
  }

  if (ablatedRuleId) ablationEng.activateRule(ablatedRuleId);
  const restoredPerScene: Record<string, number> = {};
  for (const fx of resolvableFixtures) {
    const rendered = evalRenderedCache.get(fx.id)!;
    const ep = await runActiveObservationEpisode({
      sceneId: `${fx.id}:restored`,
      hiResRgba: rendered.rgba,
      hiResWidth: rendered.width,
      hiResHeight: rendered.height,
      hiResPng: rendered.png,
      query: fx.query,
      spatialEngine: mkSpatialEngine(),
      obsPolicyEngine: ablationEng,
      fallbackOrder: ablationFallback,
      allowPolicyLearning: false,
    });
    restoredPerScene[fx.id] = ep.totalInspectionsUsed;
  }

  const horizontalDegradedOnAblation =
    ablatedPerScene['eval1_h_gap_direct'] > learnedPolicyInspectionsPerScene['eval1_h_gap_direct'] &&
    ablatedPerScene['eval4_h_gap_plus_ecn_chain'] > learnedPolicyInspectionsPerScene['eval4_h_gap_plus_ecn_chain'];
  const verticalAndCoveragePreservedOnAblation =
    ablatedPerScene['eval2_v_gap_direct'] === 1 &&
    ablatedPerScene['eval3_cov_margin_direct'] === 1;
  const restoredMatchesPracticed = resolvableEvalSceneIds.every(
    (id) => restoredPerScene[id] === learnedPolicyInspectionsPerScene[id],
  );

  const bundle: ActiveDemoBundle = {
    kind: 'ecn-v0.1.0-active-observation-development-prototype',
    generatedAt: new Date().toISOString(),
    disclaimer:
      'Visible, deliberately chosen rendered development fixtures demonstrating acquisition and reuse of three action preferences over supplied uncertainty categories, supplied 1x crop actions, and canonical calibration scenes. The retained policy improves inspection count on these visible fixtures; it is NOT a universal action-soundness proof, total-compute saving, learned pixel perception, goal-directed choice among multiple ambiguous object pairs, focus control, or blind visual generalization.',
    practiceEpisodes,
    learnedViewingRules,
    false3DRuleRejectedOnPixels,
    evalEpisodes,
    baselineComparisons: {
      resolvableEvalSceneIds,
      balanced3SceneIds,
      learnedPolicyInspectionsPerScene,
      learnedTotalResolvable,
      learnedAvgBalanced3,
      fixedOrderPermutations,
    },
    singleRuleAblation: {
      ablatedRuleId,
      fallbackOrderUsed: ablationFallback,
      practicedPerScene: learnedPolicyInspectionsPerScene,
      ablatedPerScene,
      restoredPerScene,
      horizontalDegradedOnAblation,
      verticalAndCoveragePreservedOnAblation,
      restoredMatchesPracticed,
    },
    allEvaluatorChecksMatched:
      evalEpisodes.every((e) => e.evaluatorCheck.matchedInitial && e.evaluatorCheck.matchedFinal) &&
      false3DRuleRejectedOnPixels &&
      horizontalDegradedOnAblation &&
      verticalAndCoveragePreservedOnAblation &&
      restoredMatchesPracticed,
  };

  fs.writeFileSync(
    path.join(outDir, 'active_obs_results.json'),
    JSON.stringify(bundle, null, 2),
    'utf8',
  );
  fs.writeFileSync(
    path.join(outDir, 'active_obs_report.html'),
    renderActiveHtmlReport(bundle),
    'utf8',
  );
  return bundle;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let outDir = path.resolve(
    __dirname,
    `../runs/active-observation-demo-${Date.now()}-${process.pid}`,
  );
  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '--outDir' || args[i] === '--out-dir') && args[i + 1]) {
      outDir = path.resolve(args[i + 1]);
      i++;
    }
  }

  console.log('\n=== ASECN v0.1.0 Active-Observation ("Look Again") Prototype ===');
  console.log(`Output directory: ${outDir}\n`);

  const bundle = await runActiveObservationDemo(outDir);
  console.log(`Learned viewing rules (${bundle.learnedViewingRules.length}):`);
  for (const r of bundle.learnedViewingRules) {
    console.log(`  - ${r.id} (${r.origin}): ${r.signature}`);
  }
  console.log(`False 3D-zoom rule rejected on real pixels: ${bundle.false3DRuleRejectedOnPixels}\n`);

  for (const item of bundle.evalEpisodes) {
    const ep = item.episode;
    const ok = item.evaluatorCheck.matchedInitial && item.evaluatorCheck.matchedFinal;
    console.log(
      `  [${ok ? 'MATCH' : 'MISMATCH'}] ${item.fixtureId} | ${ep.initialAnswerCategory} -> ${ep.finalAnswerCategory} | inspections=${ep.totalInspectionsUsed} | learnedFirst=${ep.learnedRuleSelectedFirst ? ep.learnedRuleIdsUsed.join(',') : 'none'}`,
    );
  }

  const bc = bundle.baselineComparisons;
  const fixedTotals = bc.fixedOrderPermutations.map((p) => p.totalResolvable);
  console.log(
    `\nResolvable 4-scene inspections: learned=${bc.learnedTotalResolvable} (avg balanced-3 = ${bc.learnedAvgBalanced3.toFixed(2)}) vs. all 6 fixed orders = [${fixedTotals.join(', ')}] (all balanced-3 avg = 2.00)`,
  );
  const ab = bundle.singleRuleAblation;
  console.log(
    `Single-rule ablation (${ab.ablatedRuleId}): practiced=${JSON.stringify(ab.practicedPerScene)} -> ablated=${JSON.stringify(ab.ablatedPerScene)} -> restored=${JSON.stringify(ab.restoredPerScene)}`,
  );
  console.log(`\nReport HTML: ${path.join(outDir, 'active_obs_report.html')}`);
  console.log(`Results JSON: ${path.join(outDir, 'active_obs_results.json')}`);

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
