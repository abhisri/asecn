/**
 * Smallest Working Planar Vision Prototype:
 *   Rendered PNG Image -> Fixed Pixel-Only Perception Adapter -> ECN Reasoning -> Visible Report
 *
 * Scope disclosure:
 *   - Visible, deliberately chosen development fixtures ONLY.
 *   - Demonstrates end-to-end image-to-observation-to-ECN reasoning, observation
 *     combination, acquired-rule reuse + single-rule ablation on a distractor
 *     scene, indexed-matching attempt reduction on extracted scene premises,
 *     near-margin perception uncertainty abstention, single-view 3D
 *     unobservability (OPEN), and contact-trap contradiction (CONTRADICTED).
 *   - Makes NO blind generalization claim, NO efficiency superiority claim over
 *     direct Z3, and NO 3D depth estimation from monocular pixels.
 *   - Scene ground truth stays strictly evaluator-side; the perception adapter
 *     and ECN receive ONLY the rendered PNG file path and query string.
 */

import * as fs from 'fs';
import * as path from 'path';
import { UniversalECN, EngineFreeze } from '../src/core/universalEngine';
import { createSpatialGeoPack, parseSpatialGeo } from '../src/domains/spatialGeoPack';
import { buildSpatialFoundationFreeze } from '../src/domains/spatialFoundation';
import {
  PLANAR_COLOR_PALETTE,
  PlanarSceneImageSpec,
  writePlanarScenePng,
} from '../src/vision/planarSceneRenderer';
import { extractPlanarObservationsFromPngFile } from '../src/vision/planarPerceptionAdapter';
import {
  VisionAnswerCategory,
  VisionReasoningResult,
  answerPlanarVisionQuery,
} from '../src/vision/planarVisionPipeline';

export interface EvaluatorSceneFixture {
  readonly id: string;
  readonly title: string;
  readonly purpose: string;
  readonly pngFilename: string;
  readonly imageSpec: PlanarSceneImageSpec;
  readonly query: string;
  /** Held strictly evaluator-side; never passed to adapter or ECN. */
  readonly evaluatorGroundTruth: {
    readonly expectedCategory: VisionAnswerCategory;
    readonly humanExplanation: string;
  };
}

export const DEV_VISION_SCENES: readonly EvaluatorSceneFixture[] = Object.freeze([
  {
    id: 'scene1_direct_left',
    title: 'Scene 1 — Direct 2D Observation',
    purpose: 'Sanity baseline: two clearly separated rectangles where the queried relation is directly supplied by the adapter.',
    pngFilename: 'scene1_direct_left.png',
    imageSpec: {
      width: 320,
      height: 160,
      rects: [
        { id: 'box_red', x: 36, y: 44, width: 76, height: 72 },
        { id: 'box_blue', x: 184, y: 44, width: 84, height: 72 },
      ],
    },
    query: 'left_of(box_red, box_blue)',
    evaluatorGroundTruth: {
      expectedCategory: 'ENTAILED-DIRECT-OBSERVATION',
      humanExplanation: 'box_red [36..112) is 72px left of box_blue [184..268), well outside the 3px margin.',
    },
  },
  {
    id: 'scene2_combined_containment_chain',
    title: 'Scene 2 — Multi-Step ECN Observation Combination',
    purpose: 'Adapter emits only direct covers_xy and top-level left_of edges (never disjoint_xy); ECN must combine 3 observations across 3 axioms to infer disjointness.',
    pngFilename: 'scene2_combined_containment_chain.png',
    imageSpec: {
      width: 360,
      height: 180,
      rects: [
        { id: 'box_blue', x: 24, y: 36, width: 92, height: 108 },
        { id: 'box_orange', x: 40, y: 54, width: 60, height: 72 },
        { id: 'box_green', x: 148, y: 52, width: 72, height: 76 },
        { id: 'box_red', x: 252, y: 52, width: 76, height: 76 },
      ],
    },
    query: 'disjoint_xy(box_orange, box_red)',
    evaluatorGroundTruth: {
      expectedCategory: 'ENTAILED-ECN-INFERRED',
      humanExplanation: 'box_blue covers box_orange (16px+ margin), box_blue is left of box_green (32px), box_green is left of box_red (32px), so box_orange and box_red are 2D disjoint.',
    },
  },
  {
    id: 'scene3_eval_distractors',
    title: 'Scene 3 — Learned Spatial Rule Reuse on New Rendered Distractor Scene',
    purpose: 'After practicing on a separate 4-box rendered scene, ECN reuses its acquired 3-premise rule on a 6-box scene with distractors; removing that rule drops shallow solving, and restoring recovers it.',
    pngFilename: 'scene3_eval_distractors.png',
    imageSpec: {
      width: 360,
      height: 224,
      rects: [
        // Main 3-step chain with different colors/objects than practice
        { id: 'box_purple', x: 20, y: 20, width: 84, height: 92 },
        { id: 'box_teal', x: 34, y: 34, width: 56, height: 64 },
        { id: 'box_orange', x: 138, y: 34, width: 72, height: 64 },
        { id: 'box_red', x: 244, y: 34, width: 80, height: 64 },
        // Vertical distractor stack in lower-left
        { id: 'box_blue', x: 28, y: 132, width: 68, height: 30 },
        { id: 'box_green', x: 28, y: 176, width: 68, height: 30 },
      ],
    },
    query: 'disjoint_xy(box_teal, box_red)',
    evaluatorGroundTruth: {
      expectedCategory: 'ENTAILED-ECN-INFERRED',
      humanExplanation: 'box_purple covers box_teal, box_purple is left of box_orange, box_orange is left of box_red; box_blue and box_green are distractors.',
    },
  },
  {
    id: 'scene4_margin_uncertain',
    title: 'Scene 4 — Perception-Margin Uncertainty Abstention',
    purpose: 'A 1px gap sits strictly inside the adapter uncertainty band (0 < gap < 3px); adapter withholds both left_of and touch_x, and ECN abstains instead of guessing.',
    pngFilename: 'scene4_margin_uncertain.png',
    imageSpec: {
      width: 320,
      height: 160,
      rects: [
        { id: 'box_red', x: 64, y: 44, width: 80, height: 72 },
        // 1px gap: box_red ends at x=144, box_blue starts at x=145
        { id: 'box_blue', x: 145, y: 44, width: 80, height: 72 },
      ],
    },
    query: 'left_of(box_red, box_blue)',
    evaluatorGroundTruth: {
      expectedCategory: 'UNCERTAIN-PERCEPTION-MARGIN',
      humanExplanation: '1px horizontal gap is below minSeparationPx=3; the fixed adapter must withhold strict separation and report margin uncertainty.',
    },
  },
  {
    id: 'scene5_unobservable_3d',
    title: 'Scene 5 — Single-View 2D→3D Unobservability (OPEN)',
    purpose: '2D silhouette coverage (covers_xy) does NOT establish depth ordering or occlusion. Adapter refuses to emit in_front/occludes; 3-way check confirms both occludes and ¬occludes remain consistent.',
    pngFilename: 'scene5_unobservable_3d.png',
    imageSpec: {
      width: 320,
      height: 180,
      rects: [
        { id: 'box_blue', x: 96, y: 30, width: 128, height: 120 },
        { id: 'box_orange', x: 126, y: 58, width: 68, height: 64 },
      ],
    },
    query: 'occludes(box_blue, box_orange)',
    evaluatorGroundTruth: {
      expectedCategory: 'OPEN-UNOBSERVABLE-3D',
      humanExplanation: 'A single orthographic image shows covers_xy(box_blue, box_orange) only; it cannot determine whether box_blue is in front of box_orange.',
    },
  },
  {
    id: 'scene6_contact_trap_contradicted',
    title: 'Scene 6 — Flush Contact vs. Strict Separation (CONTRADICTED)',
    purpose: 'Distinguishes genuinely contradicted queries from open/ambiguous ones: 0px flush contact emits touch_x, which mathematically contradicts strict left_of in SpatialGeoPack.',
    pngFilename: 'scene6_contact_trap_contradicted.png',
    imageSpec: {
      width: 320,
      height: 160,
      rects: [
        { id: 'box_red', x: 72, y: 44, width: 80, height: 72 },
        // 0px gap: box_red ends at x=152, box_blue starts at x=152
        { id: 'box_blue', x: 152, y: 44, width: 80, height: 72 },
      ],
    },
    query: 'left_of(box_red, box_blue)',
    evaluatorGroundTruth: {
      expectedCategory: 'CONTRADICTED',
      humanExplanation: 'box_red and box_blue share x=152 with vertical overlap -> touch_x(box_red, box_blue), which contradicts strict left_of(box_red, box_blue).',
    },
  },
]);

export const SCENE3_PRACTICE_SPEC: {
  readonly id: string;
  readonly pngFilename: string;
  readonly imageSpec: PlanarSceneImageSpec;
  readonly query: string;
} = Object.freeze({
  id: 'scene3_practice_chain',
  pngFilename: 'scene3_practice_chain.png',
  imageSpec: {
    width: 360,
    height: 180,
    rects: [
      { id: 'box_blue', x: 24, y: 36, width: 92, height: 108 },
      { id: 'box_orange', x: 40, y: 54, width: 60, height: 72 },
      { id: 'box_green', x: 148, y: 52, width: 72, height: 76 },
      { id: 'box_red', x: 252, y: 52, width: 76, height: 76 },
    ],
  },
  query: 'disjoint_xy(box_orange, box_red)',
});

export interface Scene3LearningControlSummary {
  readonly practicePngFilename: string;
  readonly practiceQuery: string;
  readonly practiceExtractedObservations: readonly string[];
  readonly practiceStatus: string;
  readonly acquiredRuleId: string;
  readonly acquiredRuleParents: readonly string[];
  readonly practicePackCalls: number;
  readonly practiceRuleAttempts: number;
  readonly practiceIndexBuildOps: number;
  readonly foundationShallowStatus: string;
  readonly practicedShallowStatus: string;
  readonly practicedReusedRuleIds: readonly string[];
  readonly ablatedShallowStatus: string;
  readonly restoredShallowStatus: string;
  readonly evalReferenceMatching: {
    readonly status: string;
    readonly packCalls: number;
    readonly ruleAttempts: number;
    readonly indexBuildOps: number;
    readonly wallMs: number;
  };
  readonly evalIndexedMatching: {
    readonly status: string;
    readonly packCalls: number;
    readonly ruleAttempts: number;
    readonly indexBuildOps: number;
    readonly wallMs: number;
  };
}

export interface VisionDemoSceneRecord {
  readonly id: string;
  readonly title: string;
  readonly purpose: string;
  readonly pngFilename: string;
  readonly query: string;
  readonly pipelineResult: VisionReasoningResult;
  readonly emptyLibraryControl?: {
    readonly answerCategory: VisionAnswerCategory;
    readonly ecnStatus: string;
    readonly packCalls: number;
  };
  readonly scene3LearningControl?: Scene3LearningControlSummary;
  /** Strictly evaluator-side check; never exposed to adapter or ECN. */
  readonly evaluatorCheck: {
    readonly expectedCategory: VisionAnswerCategory;
    readonly actualCategory: VisionAnswerCategory;
    readonly matched: boolean;
    readonly humanExplanation: string;
    readonly groundTruthRects: readonly unknown[];
  };
}

export interface VisionDemoBundle {
  readonly kind: 'ecn-v0.1.0-planar-vision-development-prototype';
  readonly generatedAt: string;
  readonly developmentFixtureDisclaimer: string;
  readonly foundationRulesCount: number;
  readonly scenes: readonly VisionDemoSceneRecord[];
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
  if (cat === 'UNCERTAIN-PERCEPTION-MARGIN' || cat === 'OPEN-UNOBSERVABLE-3D' || cat === 'OPEN-UNDERDETERMINED') {
    return 'badge-open';
  }
  return 'badge-warn';
}

function renderHtmlReport(bundle: VisionDemoBundle): string {
  const legendItems = Object.entries(PLANAR_COLOR_PALETTE)
    .map(
      ([id, c]) =>
        `<span class="legend-chip"><span class="swatch" style="background:${c.hex}"></span><code>${id}</code></span>`,
    )
    .join(' ');

  const cards = bundle.scenes
    .map((sc) => {
      const p = sc.pipelineResult.perception;
      const e = sc.pipelineResult.ecnReport;
      const obsList =
        p.certainObservations.length > 0
          ? p.certainObservations.map((o) => `<li><code>${escapeHtml(o)}</code></li>`).join('')
          : '<li class="muted">(none emitted — withheld or no qualifying 2D relation)</li>';

      const uncList =
        p.uncertainObservations.length > 0
          ? p.uncertainObservations
              .map(
                (u) =>
                  `<li><code>${escapeHtml(u.withheldCandidate)}</code> — ${escapeHtml(u.reason)}</li>`,
              )
              .join('')
          : '<li class="muted">(none)</li>';

      const notesList =
        p.singleViewNotes.length > 0
          ? p.singleViewNotes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')
          : '';

      const ruleDetails =
        sc.pipelineResult.ecnInferredRuleDetails.length > 0
          ? sc.pipelineResult.ecnInferredRuleDetails
              .map(
                (rd) =>
                  `<li><code>${escapeHtml(rd.ruleId)}</code> (${escapeHtml(rd.origin)}${
                    rd.parents.length > 0 ? `, parents=[${escapeHtml(rd.parents.join(', '))}]` : ''
                  }): <code>${escapeHtml(rd.ruleSignature)}</code></li>`,
              )
              .join('')
          : `<li class="muted">${
              sc.pipelineResult.directlyObservedByAdapter
                ? 'Matched directly from adapter observation (no multi-step rule needed).'
                : e.finalStatus === 'SOLVED-climbed'
                  ? `Derived via bounded multi-step climb (depth=${e.maxDepthReached}, climbNodes=${e.climbNodes}).`
                  : 'No derivation found.'
            }</li>`;

      const emptyControlHtml = sc.emptyLibraryControl
        ? `<div class="subbox">
            <strong>Empty-Library Control (No Rules):</strong>
            ECN=<code>${escapeHtml(sc.emptyLibraryControl.ecnStatus)}</code> →
            <code>${escapeHtml(sc.emptyLibraryControl.answerCategory)}</code>
            (confirms adapter alone did not supply <code>${escapeHtml(sc.query)}</code>).
           </div>`
        : '';

      const s3 = sc.scene3LearningControl;
      const scene3Html = s3
        ? `<div class="subbox">
            <strong>Visual Practice → Reuse → Ablation &amp; Indexed-Matching Control:</strong>
            <ul>
              <li>Practice image: <code>${escapeHtml(s3.practicePngFilename)}</code> → extracted <code>${escapeHtml(s3.practiceExtractedObservations.join(', '))}</code> → acquired <code>${escapeHtml(s3.acquiredRuleId)}</code> (parents: <code>${escapeHtml(s3.acquiredRuleParents.join(', '))}</code>, practice packCalls=${s3.practicePackCalls}, ruleAttempts=${s3.practiceRuleAttempts}, indexBuildOps=${s3.practiceIndexBuildOps}).</li>
              <li>On this new 6-box distractor image (shallow cold solve, depth 0):
                foundation-only=<code>${escapeHtml(s3.foundationShallowStatus)}</code>,
                practiced=<code>${escapeHtml(s3.practicedShallowStatus)}</code> (reused <code>${escapeHtml(s3.practicedReusedRuleIds.join(', '))}</code>),
                single-rule ablated (<code>${escapeHtml(s3.acquiredRuleId)}</code> off)=<code>${escapeHtml(s3.ablatedShallowStatus)}</code>,
                restored=<code>${escapeHtml(s3.restoredShallowStatus)}</code>.
              </li>
              <li>Matcher comparison on extracted premises (identical status=<code>${escapeHtml(s3.evalIndexedMatching.status)}</code>, packCalls=${s3.evalIndexedMatching.packCalls}):
                reference=<strong>${s3.evalReferenceMatching.ruleAttempts}</strong> attempts (${s3.evalReferenceMatching.wallMs}ms) vs.
                indexed=<strong>${s3.evalIndexedMatching.ruleAttempts}</strong> attempts (${s3.evalIndexedMatching.wallMs}ms, indexBuildOps=${s3.evalIndexedMatching.indexBuildOps}).
              </li>
            </ul>
           </div>`
        : '';

      const diag = sc.pipelineResult.diagnosticCheck;
      const diagHtml = diag.ran
        ? `<div class="subbox">
            <strong>3-Way Semantic Diagnostic (frozen SpatialGeoPack):</strong>
            <code>P ⊢ G</code> = <code>${escapeHtml(diag.premiseConsistencyAndGoalEntailed ?? '')}</code>,
            <code>SAT(P ∧ G)</code> = <code>${escapeHtml(diag.premisesPlusGoalConsistency ?? '')}</code>
            (diagnosticPackCalls=${diag.diagnosticPackCalls}).
           </div>`
        : '';

      return `<section class="card">
        <div class="card-header">
          <div>
            <h2>${escapeHtml(sc.title)}</h2>
            <p class="purpose">${escapeHtml(sc.purpose)}</p>
          </div>
          <span class="badge ${badgeClass(sc.pipelineResult.answerCategory)}">${escapeHtml(sc.pipelineResult.answerCategory)}</span>
        </div>
        <div class="query-bar">
          <strong>Query:</strong> <code>${escapeHtml(sc.query)}</code>
          <span class="sep">|</span>
          <strong>Source:</strong> ${
            sc.pipelineResult.directlyObservedByAdapter
              ? 'Adapter direct observation'
              : sc.pipelineResult.answerCategory === 'ENTAILED-ECN-INFERRED'
                ? 'ECN inferred by combining observations'
                : 'Unproved — diagnosed via 3-way check'
          }
        </div>
        <div class="grid">
          <div class="col col-img">
            <h3>1. Rendered Scene (PNG)</h3>
            <img src="images/${escapeHtml(sc.pngFilename)}" alt="${escapeHtml(sc.title)}" />
            <div class="meta-line">Image: <code>${escapeHtml(sc.pngFilename)}</code> (${p.imageWidth}×${p.imageHeight}px)</div>
            <div class="meta-line">Detected from pixels: ${p.detectedObjects.map((o) => `<code>${escapeHtml(o.id)}</code>`).join(', ')}</div>
          </div>
          <div class="col">
            <h3>2. Adapter Supplied (Pixel-Only)</h3>
            <div class="label">Certain 2D observations:</div>
            <ul>${obsList}</ul>
            <div class="label">Withheld uncertain observations:</div>
            <ul>${uncList}</ul>
            ${notesList ? `<div class="label">Single-view 3D boundary notes:</div><ul>${notesList}</ul>` : ''}
          </div>
          <div class="col">
            <h3>3. ECN Reasoning &amp; Answer</h3>
            <p class="summary">${escapeHtml(sc.pipelineResult.answerSummary)}</p>
            <div class="label">ECN execution:</div>
            <ul>
              <li>Status: <code>${escapeHtml(e.finalStatus)}</code> | packCalls: <code>${e.totalCalls}</code> | ruleAttempts: <code>${e.ruleAttempts}</code> | indexBuildOps: <code>${e.indexBuildOps ?? 0}</code> | climbNodes: <code>${e.climbNodes}</code></li>
            </ul>
            <div class="label">Rules / derivation provenance:</div>
            <ul>${ruleDetails}</ul>
            ${emptyControlHtml}
            ${scene3Html}
            ${diagHtml}
          </div>
        </div>
        <div class="evaluator-strip">
          <strong>Evaluator-Side Ground Truth (held separate from adapter &amp; ECN):</strong>
          Expected <code>${escapeHtml(sc.evaluatorCheck.expectedCategory)}</code> —
          <strong>${sc.evaluatorCheck.matched ? 'MATCH' : 'MISMATCH'}</strong>.
          ${escapeHtml(sc.evaluatorCheck.humanExplanation)}
        </div>
      </section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>ASECN v0.1.0 — Planar Vision Prototype Demo</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px; line-height: 1.45; }
    .container { max-width: 1240px; margin: 0 auto; }
    header { margin-bottom: 20px; }
    h1 { margin: 0 0 8px 0; font-size: 24px; }
    .disclaimer { background: #fffbeb; border: 1px solid #f59e0b; border-radius: 8px; padding: 12px 16px; font-size: 13px; color: #78350f; margin-bottom: 16px; }
    .legend { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px; font-size: 13px; margin-bottom: 20px; display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
    .legend-chip { display: inline-flex; align-items: center; gap: 6px; }
    .swatch { width: 12px; height: 12px; border-radius: 3px; display: inline-block; border: 1px solid rgba(0,0,0,0.15); }
    .card { background: #ffffff; border: 1px solid #cbd5e1; border-radius: 10px; margin-bottom: 20px; overflow: hidden; box-shadow: 0 1px 2px rgba(15,23,42,0.04); }
    .card-header { padding: 14px 18px; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .card-header h2 { margin: 0 0 4px 0; font-size: 17px; }
    .purpose { margin: 0; font-size: 13px; color: #475569; }
    .query-bar { background: #f1f5f9; padding: 8px 18px; font-size: 13px; border-bottom: 1px solid #e2e8f0; }
    .sep { margin: 0 10px; color: #94a3b8; }
    .grid { display: grid; grid-template-columns: 340px 1fr 1.2fr; gap: 16px; padding: 16px 18px; }
    @media (max-width: 980px) { .grid { grid-template-columns: 1fr; } }
    .col h3 { margin: 0 0 10px 0; font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: #334155; }
    .col-img img { max-width: 100%; border: 1px solid #cbd5e1; border-radius: 6px; display: block; margin-bottom: 8px; image-rendering: pixelated; }
    .meta-line { font-size: 12px; color: #475569; margin-bottom: 4px; }
    .label { font-size: 12px; font-weight: 600; color: #334155; margin-top: 8px; margin-bottom: 4px; }
    ul { margin: 0 0 8px 0; padding-left: 18px; font-size: 13px; }
    li { margin-bottom: 3px; }
    .summary { margin: 0 0 8px 0; font-size: 13px; font-weight: 500; }
    .muted { color: #64748b; font-style: italic; }
    .subbox { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; font-size: 12px; margin-top: 8px; }
    .evaluator-strip { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 10px 18px; font-size: 12px; color: #334155; }
    .badge { padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; white-space: nowrap; }
    .badge-ok { background: #dcfce7; color: #166534; }
    .badge-contra { background: #fee2e2; color: #991b1b; }
    .badge-open { background: #fef3c7; color: #92400e; }
    .badge-warn { background: #e2e8f0; color: #334155; }
    code { background: #f1f5f9; padding: 1px 4px; border-radius: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>ASECN v0.1.0 — Smallest Planar Vision Prototype</h1>
      <div class="disclaimer">
        <strong>Development Prototype Notice:</strong> ${escapeHtml(bundle.developmentFixtureDisclaimer)}
        Generated at <code>${escapeHtml(bundle.generatedAt)}</code> | Supplied foundation rules: <code>${bundle.foundationRulesCount}</code> | Evaluator checks matched: <code>${bundle.scenes.filter((s) => s.evaluatorCheck.matched).length}/${bundle.scenes.length}</code>.
      </div>
      <div class="legend">
        <strong>Disclosed Fixed Palette:</strong> ${legendItems}
      </div>
    </header>
    ${cards}
  </div>
</body>
</html>`;
}

export async function runVisionPrototypeDemo(outDir: string): Promise<VisionDemoBundle> {
  const imagesDir = path.join(outDir, 'images');
  fs.mkdirSync(imagesDir, { recursive: true });

  // 1. Build the frozen 10-rule spatial foundation once
  const foundationBuild = await buildSpatialFoundationFreeze(300);
  const foundationFreeze: EngineFreeze = foundationBuild.freeze;

  const mkEngine = (freeze: EngineFreeze, indexed: boolean): UniversalECN => {
    const eng = new UniversalECN(createSpatialGeoPack(), {
      maxVerifierCalls: 500,
      maxClimbDepth: 3,
      maxBranchesPerNode: 20,
      enableSchematicProposer: false,
      enableAtomicBricks: false,
      enableIndexedMatching: indexed,
    });
    eng.importFreeze(freeze);
    return eng;
  };

  // 2. Render all 6 demo scenes + Scene 3's separate practice scene to real PNGs
  const pngPaths = new Map<string, string>();
  for (const scene of DEV_VISION_SCENES) {
    const p = path.join(imagesDir, scene.pngFilename);
    writePlanarScenePng(scene.imageSpec, p);
    pngPaths.set(scene.id, p);
  }
  const scene3PracticePngPath = path.join(imagesDir, SCENE3_PRACTICE_SPEC.pngFilename);
  writePlanarScenePng(SCENE3_PRACTICE_SPEC.imageSpec, scene3PracticePngPath);

  // 3. Run Scene 3's visual practice step on its separate rendered PNG
  const practicePerception = extractPlanarObservationsFromPngFile(scene3PracticePngPath);
  const practiceEngine = mkEngine(foundationFreeze, true);
  const practiceReport = await practiceEngine.solveWithLearning({
    name: SCENE3_PRACTICE_SPEC.id,
    premises: [...practicePerception.certainTerms],
    goal: parseSpatialGeo(SCENE3_PRACTICE_SPEC.query),
  });
  const practicedFreeze = practiceEngine.exportFreeze();
  const acquiredRuleId = practiceReport.admittedRuleId ?? '';

  // 4. Evaluate each visible development scene
  const records: VisionDemoSceneRecord[] = [];

  for (const scene of DEV_VISION_SCENES) {
    const pngPath = pngPaths.get(scene.id)!;

    if (scene.id === 'scene2_combined_containment_chain') {
      // Empty-library negative control
      const emptyEng = new UniversalECN(createSpatialGeoPack(), {
        maxVerifierCalls: 200,
        maxClimbDepth: 3,
        maxBranchesPerNode: 20,
        enableIndexedMatching: true,
      });
      const emptyRes = await answerPlanarVisionQuery(pngPath, scene.query, emptyEng, {
        problemName: `${scene.id}:empty_control`,
        maxClimbDepth: 3,
      });

      const foundEng = mkEngine(foundationFreeze, true);
      const foundRes = await answerPlanarVisionQuery(pngPath, scene.query, foundEng, {
        problemName: scene.id,
        maxClimbDepth: 3,
      });

      records.push({
        id: scene.id,
        title: scene.title,
        purpose: scene.purpose,
        pngFilename: scene.pngFilename,
        query: scene.query,
        pipelineResult: foundRes,
        emptyLibraryControl: {
          answerCategory: emptyRes.answerCategory,
          ecnStatus: emptyRes.ecnReport.finalStatus,
          packCalls: emptyRes.ecnReport.totalCalls,
        },
        evaluatorCheck: {
          expectedCategory: scene.evaluatorGroundTruth.expectedCategory,
          actualCategory: foundRes.answerCategory,
          matched: foundRes.answerCategory === scene.evaluatorGroundTruth.expectedCategory,
          humanExplanation: scene.evaluatorGroundTruth.humanExplanation,
          groundTruthRects: scene.imageSpec.rects,
        },
      });
      continue;
    }

    if (scene.id === 'scene3_eval_distractors') {
      // Shallow (depth 0) controls on the new rendered 6-box distractor scene
      const foundShallowEng = mkEngine(foundationFreeze, true);
      const foundShallow = await answerPlanarVisionQuery(pngPath, scene.query, foundShallowEng, {
        problemName: `${scene.id}:foundation_shallow`,
        maxClimbDepth: 0,
      });

      const pracIdxEng = mkEngine(practicedFreeze, true);
      const pracIdxRes = await answerPlanarVisionQuery(pngPath, scene.query, pracIdxEng, {
        problemName: `${scene.id}:practiced_indexed`,
        maxClimbDepth: 0,
      });

      const pracRefEng = mkEngine(practicedFreeze, false);
      const pracRefRes = await answerPlanarVisionQuery(pngPath, scene.query, pracRefEng, {
        problemName: `${scene.id}:practiced_reference`,
        maxClimbDepth: 0,
      });

      // Single-rule ablation: deactivate ONLY the acquired rule, test, then reactivate and retest
      const ablationEng = mkEngine(practicedFreeze, true);
      if (acquiredRuleId) {
        ablationEng.deactivateRule(acquiredRuleId);
      }
      const ablatedRes = await answerPlanarVisionQuery(pngPath, scene.query, ablationEng, {
        problemName: `${scene.id}:ablated`,
        maxClimbDepth: 0,
      });
      if (acquiredRuleId) {
        ablationEng.activateRule(acquiredRuleId);
      }
      const restoredRes = await answerPlanarVisionQuery(pngPath, scene.query, ablationEng, {
        problemName: `${scene.id}:restored`,
        maxClimbDepth: 0,
      });

      records.push({
        id: scene.id,
        title: scene.title,
        purpose: scene.purpose,
        pngFilename: scene.pngFilename,
        query: scene.query,
        pipelineResult: pracIdxRes,
        scene3LearningControl: {
          practicePngFilename: SCENE3_PRACTICE_SPEC.pngFilename,
          practiceQuery: SCENE3_PRACTICE_SPEC.query,
          practiceExtractedObservations: practicePerception.certainObservations,
          practiceStatus: practiceReport.finalStatus,
          acquiredRuleId,
          acquiredRuleParents: practiceReport.admittedRuleParents ?? [],
          practicePackCalls: practiceReport.totalCalls,
          practiceRuleAttempts: practiceReport.ruleAttempts,
          practiceIndexBuildOps: practiceReport.indexBuildOps,
          foundationShallowStatus: foundShallow.ecnReport.finalStatus,
          practicedShallowStatus: pracIdxRes.ecnReport.finalStatus,
          practicedReusedRuleIds: pracIdxRes.ecnReport.reusedRuleIds,
          ablatedShallowStatus: ablatedRes.ecnReport.finalStatus,
          restoredShallowStatus: restoredRes.ecnReport.finalStatus,
          evalReferenceMatching: {
            status: pracRefRes.ecnReport.finalStatus,
            packCalls: pracRefRes.ecnReport.totalCalls,
            ruleAttempts: pracRefRes.ecnReport.ruleAttempts,
            indexBuildOps: pracRefRes.ecnReport.indexBuildOps ?? 0,
            wallMs: pracRefRes.ecnReport.wallMs,
          },
          evalIndexedMatching: {
            status: pracIdxRes.ecnReport.finalStatus,
            packCalls: pracIdxRes.ecnReport.totalCalls,
            ruleAttempts: pracIdxRes.ecnReport.ruleAttempts,
            indexBuildOps: pracIdxRes.ecnReport.indexBuildOps ?? 0,
            wallMs: pracIdxRes.ecnReport.wallMs,
          },
        },
        evaluatorCheck: {
          expectedCategory: scene.evaluatorGroundTruth.expectedCategory,
          actualCategory: pracIdxRes.answerCategory,
          matched: pracIdxRes.answerCategory === scene.evaluatorGroundTruth.expectedCategory,
          humanExplanation: scene.evaluatorGroundTruth.humanExplanation,
          groundTruthRects: scene.imageSpec.rects,
        },
      });
      continue;
    }

    const eng = mkEngine(foundationFreeze, true);
    const res = await answerPlanarVisionQuery(pngPath, scene.query, eng, {
      problemName: scene.id,
      maxClimbDepth: 3,
    });
    records.push({
      id: scene.id,
      title: scene.title,
      purpose: scene.purpose,
      pngFilename: scene.pngFilename,
      query: scene.query,
      pipelineResult: res,
      evaluatorCheck: {
        expectedCategory: scene.evaluatorGroundTruth.expectedCategory,
        actualCategory: res.answerCategory,
        matched: res.answerCategory === scene.evaluatorGroundTruth.expectedCategory,
        humanExplanation: scene.evaluatorGroundTruth.humanExplanation,
        groundTruthRects: scene.imageSpec.rects,
      },
    });
  }

  const bundle: VisionDemoBundle = {
    kind: 'ecn-v0.1.0-planar-vision-development-prototype',
    generatedAt: new Date().toISOString(),
    developmentFixtureDisclaimer:
      'Visible, deliberately chosen rendered planar development fixtures — NOT a blind generalization benchmark, NOT an efficiency claim over direct Z3, and NOT monocular 3D perception.',
    foundationRulesCount: foundationBuild.admitted,
    scenes: records,
    allEvaluatorChecksMatched: records.every((r) => r.evaluatorCheck.matched),
  };

  fs.writeFileSync(
    path.join(outDir, 'vision_demo_results.json'),
    JSON.stringify(bundle, null, 2),
    'utf8',
  );
  fs.writeFileSync(
    path.join(outDir, 'vision_demo_report.html'),
    renderHtmlReport(bundle),
    'utf8',
  );

  return bundle;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let outDir = path.resolve(
    __dirname,
    `../runs/vision-prototype-demo-${Date.now()}-${process.pid}`,
  );
  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '--outDir' || args[i] === '--out-dir') && args[i + 1]) {
      outDir = path.resolve(args[i + 1]);
      i++;
    }
  }

  console.log(`\n=== ASECN v0.1.0 Planar Vision Prototype Demo ===`);
  console.log(`Output directory: ${outDir}\n`);

  const bundle = await runVisionPrototypeDemo(outDir);
  for (const sc of bundle.scenes) {
    const r = sc.pipelineResult;
    console.log(
      `  [${sc.evaluatorCheck.matched ? 'MATCH' : 'MISMATCH'}] ${sc.id} | query=${sc.query}`,
    );
    console.log(
      `      adapter certain=[${r.perception.certainObservations.join(', ')}] uncertain=${r.perception.uncertainObservations.length}`,
    );
    console.log(
      `      answer=${r.answerCategory} | ecn=${r.ecnReport.finalStatus} | calls=${r.ecnReport.totalCalls} | attempts=${r.ecnReport.ruleAttempts} | indexBuildOps=${r.ecnReport.indexBuildOps ?? 0}`,
    );
    if (sc.scene3LearningControl) {
      const s3 = sc.scene3LearningControl;
      console.log(
        `      learning: acquired=${s3.acquiredRuleId} (practice calls=${s3.practicePackCalls}, attempts=${s3.practiceRuleAttempts}, indexBuildOps=${s3.practiceIndexBuildOps}) | shallow foundation=${s3.foundationShallowStatus} -> practiced=${s3.practicedShallowStatus} -> ablated=${s3.ablatedShallowStatus} -> restored=${s3.restoredShallowStatus}`,
      );
      console.log(
        `      indexed vs ref on extracted 9-obs scene: refAttempts=${s3.evalReferenceMatching.ruleAttempts} -> idxAttempts=${s3.evalIndexedMatching.ruleAttempts} (indexBuildOps=${s3.evalIndexedMatching.indexBuildOps})`,
      );
    }
  }

  console.log(`\nReport HTML: ${path.join(outDir, 'vision_demo_report.html')}`);
  console.log(`Results JSON: ${path.join(outDir, 'vision_demo_results.json')}`);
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
