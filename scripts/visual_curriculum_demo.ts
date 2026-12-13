/**
 * Runnable VL0–VL1 Visual Curriculum Progression Demo
 * (`scripts/visual_curriculum_demo.ts`).
 *
 * Demonstrates cumulative executable visual procedure acquisition from a
 * disclosed elementary pixel/coordinate floor (`vl0-floor-v1`, zero supplied
 * thresholding/mask/bounds solvers):
 *   1. Prerequisite control: VL1b (tight bounds) fails without VL1a in library.
 *   2. Lesson VL1a: acquires multi-operation pixel-selection procedure from 0 rules.
 *   3. Lesson VL1b: acquires multi-operation tight-bounds procedure that
 *      dynamically invokes the retained VL1a procedure via `call_proc`.
 *   4. Serialization/reload: exports JSON freeze, reloads into a fresh library,
 *      and verifies 8/8 changed-image probes (new 32x32 size, diagonal, corners,
 *      empty image) with live `callTrace` witnessing VL1a execution.
 *   5. Causal dependency removal & restoration (learning OFF): disabling VL1a
 *      breaks VL1b (`MISSING_OR_INACTIVE_DEPENDENCY`); restoring recovers it.
 *   6. Honest failure probes & VL1c contrast-reversal correction: dark-mark
 *      procedures honestly fail on light-on-dark and uneven-gradient scenes;
 *      VL1c feedback (`polarity_inverted`) synthesizes light-mark selection and
 *      a downstream light-mark bounds procedure consuming it.
 */

import * as fs from 'fs';
import * as path from 'path';
import { ProcedureLibrary, executeAcquiredProcedureById } from '../src/learning/procedureInterpreter';
import { DEFAULT_SYNTHESIS_LIMITS, ProcedureLearner } from '../src/learning/procedureLearner';

export class OccupiedOutputDirError extends Error {
  readonly outDir: string;
  constructor(outDir: string, detail: string) {
    super(`Refusing to overwrite occupied output path ${outDir}: ${detail}`);
    this.name = 'OccupiedOutputDirError';
    this.outDir = outDir;
  }
}

/**
 * Refuses an existing non-empty directory or non-directory path BEFORE creating
 * subdirectories or writing any files so historical evidence cannot be overwritten.
 */
export function assertOutputDirAvailable(outDir: string): void {
  if (!fs.existsSync(outDir)) return;
  const st = fs.statSync(outDir);
  if (!st.isDirectory()) {
    throw new OccupiedOutputDirError(outDir, 'target path exists and is not a directory');
  }
  const entries = fs.readdirSync(outDir);
  if (entries.length > 0) {
    throw new OccupiedOutputDirError(
      outDir,
      `directory already contains ${entries.length} entry/entries (${entries.slice(0, 4).join(', ')})`,
    );
  }
}

export function makeUniqueDefaultOutDir(now = new Date()): string {
  const dateDir = now.toISOString().slice(0, 10);
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const suffix = `${stamp}-p${process.pid}-${Math.random().toString(36).slice(2, 6)}`;
  return path.resolve(
    __dirname,
    `../runs/${dateDir}/vision-curriculum-vl0-vl1-${suffix}`,
  );
}
import { encodePngRgba } from '../src/vision/planarSceneRenderer';
import {
  BoundsRecord,
  GrayscaleImage,
  PixelCoord,
  VISUAL_FLOOR_VERSION,
  VISUAL_PRIMITIVE_OPS,
  VISUAL_SCALAR_CONSTANTS,
  createVisualPrimitiveRegistry,
  evaluateBoundsOutput,
  evaluateCoordMaskOutput,
} from '../src/vision/learning/visualPrimitives';
import {
  MarkSceneSpec,
  VL0_VL1_WORKSHEETS,
  VL1C_LIGHT_DEV_PROBES,
  VL1C_LIGHT_TEACHING_SPECS,
  VL1_DARK_DEV_PROBES,
  VL1_DARK_TEACHING_SPECS,
  VL1_OUT_OF_SCOPE_GRADIENT_PROBE,
  buildBoundsTrainingExamples,
  buildMaskTrainingExamples,
  renderMarkScene,
} from '../src/vision/learning/visualCurriculum';

/**
 * Renders an upscaled nearest-neighbor visualization PNG (optional predicted
 * mask tint + optional predicted bounding box outline) strictly for the HTML
 * inspection panel.
 */
function renderDebugOverlayPng(
  img: GrayscaleImage,
  predMask: readonly PixelCoord[] | null,
  predBounds: BoundsRecord | null,
  scale = 5,
): Buffer {
  const outW = img.width * scale;
  const outH = img.height * scale;
  const rgba = new Uint8Array(outW * outH * 4);
  const maskSet = new Set((predMask ?? []).map((c) => `${c.x},${c.y}`));

  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const g = img.pixels[y * img.width + x];
      const inMask = maskSet.has(`${x},${y}`);
      const r = inMask ? Math.min(255, Math.round(g * 0.45 + 35)) : g;
      const gr = inMask ? Math.min(255, Math.round(g * 0.45 + 150)) : g;
      const b = inMask ? Math.min(255, Math.round(g * 0.45 + 220)) : g;

      const onBoxEdge =
        predBounds !== null &&
        x >= predBounds.minX &&
        x <= predBounds.maxX &&
        y >= predBounds.minY &&
        y <= predBounds.maxY &&
        (x === predBounds.minX ||
          x === predBounds.maxX ||
          y === predBounds.minY ||
          y === predBounds.maxY);

      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const isOuterBorder =
            onBoxEdge &&
            ((x === predBounds!.minX && dx === 0) ||
              (x === predBounds!.maxX && dx === scale - 1) ||
              (y === predBounds!.minY && dy === 0) ||
              (y === predBounds!.maxY && dy === scale - 1));
          const px = x * scale + dx;
          const py = y * scale + dy;
          const i = (py * outW + px) * 4;
          if (isOuterBorder) {
            rgba[i] = 225;
            rgba[i + 1] = 48;
            rgba[i + 2] = 48;
            rgba[i + 3] = 255;
          } else {
            rgba[i] = r;
            rgba[i + 1] = gr;
            rgba[i + 2] = b;
            rgba[i + 3] = 255;
          }
        }
      }
    }
  }
  return encodePngRgba(outW, outH, rgba);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderHtmlReport(report: any): string {
  const procRows = report.acquiredProcedures
    .map(
      (p: any) => `<tr>
        <td><code>${escapeHtml(p.id)}</code></td>
        <td><code>${escapeHtml(p.name)}</code></td>
        <td><code>(${p.params.map((x: any) => `${x.name}:${x.type}`).join(', ')}) &rarr; ${escapeHtml(p.returnType)}</code></td>
        <td><code>${escapeHtml(p.dependencyIds.join(', ') || '(none)')}</code></td>
        <td><code>${escapeHtml(p.prettyBody)}</code></td>
        <td>${p.validationScope.passedExamples}/${p.validationScope.totalExamples} (empirical)<br/>astSize=${p.astSize}, alts=${p.acquisitionMeta.alternativeValidCount}</td>
      </tr>`,
    )
    .join('\n');

  const renderProbeCards = (probes: any[]) =>
    probes
      .map(
        (pr) => `<div class="probe ${pr.boundsExact && pr.maskExact ? 'pass' : 'fail'}">
          <div class="phead">
            <strong>${escapeHtml(pr.id)}</strong>
            <span class="pill ${pr.boundsExact && pr.maskExact ? 'ok' : 'bad'}">${pr.boundsExact && pr.maskExact ? 'EXACT MATCH' : 'MISMATCH / FAILURE'}</span>
          </div>
          <div class="imgs">
            <figure><img src="images/${escapeHtml(pr.rawPng)}" alt="raw" /><figcaption>Input (${pr.width}x${pr.height})</figcaption></figure>
            <figure><img src="images/${escapeHtml(pr.overlayPng)}" alt="overlay" /><figcaption>Mask + Bounds</figcaption></figure>
          </div>
          <div class="pmeta">Mask: <code>${escapeHtml(pr.maskSummary)}</code></div>
          <div class="pmeta">Bounds: <code>${escapeHtml(pr.boundsSummary)}</code></div>
          <div class="pmeta">Called deps: <code>${escapeHtml(pr.boundsCalledProcs.join(', ') || '(none)')}</code> | Steps: <code>${pr.boundsSteps}</code></div>
          <div class="pnote">${escapeHtml(pr.note)}</div>
        </div>`,
      )
      .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>ECN Vision Curriculum — VL0–VL1 Acquisition &amp; Reuse Report</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 24px; background: #f8fafc; color: #0f172a; line-height: 1.45; }
  h1, h2 { margin: 0 0 10px 0; }
  .box { background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 18px; margin-bottom: 18px; }
  .warn { background: #fffbeb; border-color: #f59e0b; }
  table { width: 100%; border-collapse: collapse; background: #fff; margin: 10px 0 20px 0; font-size: 13px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; }
  code { background: #f1f5f9; padding: 1px 4px; border-radius: 3px; font-size: 12px; word-break: break-word; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 14px; margin-bottom: 20px; }
  .probe { background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; }
  .probe.pass { border-top: 4px solid #16a34a; }
  .probe.fail { border-top: 4px solid #dc2626; }
  .phead { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
  .pill { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 99px; }
  .pill.ok { background: #dcfce7; color: #166534; }
  .pill.bad { background: #fee2e2; color: #991b1b; }
  .imgs { display: flex; gap: 10px; margin-bottom: 8px; }
  figure { margin: 0; text-align: center; }
  figure img { width: 112px; height: 112px; image-rendering: pixelated; border: 1px solid #94a3b8; border-radius: 4px; }
  figcaption { font-size: 11px; color: #475569; }
  .pmeta { font-size: 12px; margin-bottom: 3px; }
  .pnote { font-size: 11.5px; color: #475569; margin-top: 4px; }
</style>
</head>
<body>
  <h1>ECN Vision Curriculum — VL0–VL1 Acquired Visual Procedures</h1>
  <div class="box">
    <strong>Supplied floor:</strong> <code>${escapeHtml(report.suppliedFloor.floorVersion)}</code> (${report.suppliedFloor.operationCount} elementary operations + ${report.suppliedFloor.constantCount} scalar constants + generic AST combinators <code>filter</code>, <code>map</code>, <code>reduce</code>, <code>let</code>, <code>if</code>, <code>call_proc</code>). Zero supplied thresholding, mask, bounding-box, connected-component, or OCR routines.<br/>
    <strong>Supplied search patterns:</strong> ${escapeHtml(report.searchGrammarDisclosure.patternsSummary)}<br/>
    <strong>Prerequisite control (VL1b without VL1a in library):</strong> <code>${escapeHtml(report.prerequisiteControl.status)}</code> (${report.prerequisiteControl.candidatesEvaluated} candidates, ${report.prerequisiteControl.executionsUsed} execs [${report.prerequisiteControl.candidateExecutionsUsed} cand + ${report.prerequisiteControl.preprocessingExecutionsUsed} prep], ${report.prerequisiteControl.elapsedMs} ms) — ${escapeHtml(report.searchGrammarDisclosure.prereqControlScope)}<br/>
    <strong>Dependency removal &amp; restoration (learning OFF, reloaded library):</strong> active=<code>${report.dependencyAblation.activeSolved}/${report.dependencyAblation.totalProbes}</code> &rarr; VL1a disabled=<code>${report.dependencyAblation.disabledSolved}/${report.dependencyAblation.totalProbes}</code> (<code>${escapeHtml(report.dependencyAblation.disabledErrorCodes.join(', '))}</code>) &rarr; restored=<code>${report.dependencyAblation.restoredSolved}/${report.dependencyAblation.totalProbes}</code>.
  </div>
  <div class="box warn">
    <strong>Epistemic &amp; Scope Disclosure:</strong> All acquired procedures carry <code>finite-empirical-examples</code> scope on rendered opaque grayscale scenes (16x16–32x32). They are NOT universal formal proofs or natural-image recognizers. Honest failures on contrast-reversed and uneven-gradient probes are shown below before VL1c contrast-reversal acquisition.
  </div>

  <h2>1. Acquired Executable Procedures &amp; Dependencies</h2>
  <table>
    <thead><tr><th>ID</th><th>Name</th><th>Signature</th><th>Dependencies</th><th>Synthesized Typed AST Body</th><th>Empirical Scope</th></tr></thead>
    <tbody>${procRows}</tbody>
  </table>

  <h2>2. Changed-Image Development Probes (Reloaded Library, Dark Marks)</h2>
  <div class="grid">${renderProbeCards(report.reloadedDarkProbes)}</div>

  <h2>3. Honest Failure Probes (Before Contrast-Reversal Lesson + Uneven Gradient)</h2>
  <div class="grid">${renderProbeCards(report.honestFailureProbes)}</div>

  <h2>4. VL1c Contrast-Reversal Correction Probes (Light Marks on Dark Background)</h2>
  <div class="grid">${renderProbeCards(report.reloadedLightProbes)}</div>
</body>
</html>`;
}

export async function runVisualCurriculumDemo(outDir: string): Promise<any> {
  // Refuse occupied output directory BEFORE creating any subdirectories or files
  assertOutputDirAvailable(outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const imagesDir = path.join(outDir, 'images');
  fs.mkdirSync(imagesDir, { recursive: true });

  const registry = createVisualPrimitiveRegistry();
  const limits = { ...DEFAULT_SYNTHESIS_LIMITS };

  // ── 0. Prerequisite Control: Attempt VL1b WITHOUT VL1a in library ─────────
  const emptyLib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  const emptyLearner = new ProcedureLearner(registry, emptyLib);
  const darkBoundsTrain = buildBoundsTrainingExamples(VL1_DARK_TEACHING_SPECS);
  const prerequisiteControl = emptyLearner.learnProcedure({
    lessonId: 'vl1b_prereq_control_without_vl1a',
    procedureName: 'dark_mark_bounds_no_prereq',
    idPrefix: 'VL1_CTRL',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'option<bounds>',
    trainingExamples: darkBoundsTrain,
    evaluateOutput: evaluateBoundsOutput,
    limits,
  });

  // ── 1. Lesson VL1a: Acquire Dark-Mark Pixel Selection from 0 Procedures ───
  const library = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  const learner = new ProcedureLearner(registry, library);

  const darkMaskTrain = buildMaskTrainingExamples(VL1_DARK_TEACHING_SPECS);
  const vl1aOutcome = learner.learnProcedure({
    lessonId: 'VL1a_dark_mark_selection',
    procedureName: 'select_dark_mark_pixels',
    idPrefix: 'VL1_MASK',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<coord>',
    trainingExamples: darkMaskTrain,
    evaluateOutput: evaluateCoordMaskOutput,
    limits,
    validationNotes:
      'Empirical fit across 10 rendered dark-on-light grayscale images (16x16 and 24x24, varied shapes/sizes + empty image).',
  });
  if (vl1aOutcome.status !== 'ACQUIRED' || !vl1aOutcome.procedure) {
    throw new Error(`VL1a failed to acquire pixel selection: ${vl1aOutcome.diagnosis}`);
  }
  const vl1aProcId = vl1aOutcome.procedure.id;

  // ── 2. Lesson VL1b: Acquire Tight Bounds Consuming Retained VL1a ──────────
  const vl1bOutcome = learner.learnProcedure({
    lessonId: 'VL1b_dark_mark_bounds',
    procedureName: 'measure_dark_mark_bounds',
    idPrefix: 'VL1_BOUNDS',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'option<bounds>',
    trainingExamples: darkBoundsTrain,
    evaluateOutput: evaluateBoundsOutput,
    limits,
    validationNotes:
      'Empirical fit across 10 rendered dark-on-light grayscale images (incl. empty image -> null), dynamically invoking VL1a.',
  });
  if (vl1bOutcome.status !== 'ACQUIRED' || !vl1bOutcome.procedure) {
    throw new Error(`VL1b failed to acquire tight bounds: ${vl1bOutcome.diagnosis}`);
  }
  const vl1bProcId = vl1bOutcome.procedure.id;

  // ── 3. Serialize & Reload Library into a Fresh Instance ───────────────────
  const freezeJson = JSON.stringify(library.exportFreeze());
  const reloadedLib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  reloadedLib.importFreeze(JSON.parse(freezeJson), registry);

  const evaluateProbeList = (
    specs: readonly MarkSceneSpec[],
    maskProcId: string,
    boundsProcId: string,
    lib: ProcedureLibrary,
    tagPrefix: string,
  ) =>
    specs.map((spec) => {
      const rendered = renderMarkScene(spec);
      const maskExec = executeAcquiredProcedureById(
        maskProcId,
        { observation: rendered.image, query: null },
        lib,
        registry,
      );
      const maskEval = evaluateCoordMaskOutput(
        maskExec.ok ? maskExec.value : undefined,
        rendered.expectedMask,
        maskExec.ok,
        maskExec.errorCode,
      );

      const boundsExec = executeAcquiredProcedureById(
        boundsProcId,
        { observation: rendered.image, query: null },
        lib,
        registry,
      );
      const boundsEval = evaluateBoundsOutput(
        boundsExec.ok ? boundsExec.value : undefined,
        rendered.expectedBounds,
        boundsExec.ok,
        boundsExec.errorCode,
      );

      const rawPng = `${tagPrefix}_${spec.id}_raw.png`;
      const overlayPng = `${tagPrefix}_${spec.id}_overlay.png`;
      fs.writeFileSync(
        path.join(imagesDir, rawPng),
        renderDebugOverlayPng(rendered.image, null, null, 5),
      );
      fs.writeFileSync(
        path.join(imagesDir, overlayPng),
        renderDebugOverlayPng(
          rendered.image,
          maskExec.ok && Array.isArray(maskExec.value) ? (maskExec.value as PixelCoord[]) : null,
          boundsExec.ok && boundsExec.value && typeof boundsExec.value === 'object'
            ? (boundsExec.value as BoundsRecord)
            : null,
          5,
        ),
      );

      return {
        id: spec.id,
        width: spec.width,
        height: spec.height,
        geometry: spec.geometry,
        polarity: spec.polarity,
        note: spec.note,
        rawPng,
        overlayPng,
        maskOk: maskExec.ok,
        maskExact: maskEval.exactMatch,
        maskScore: maskEval.score,
        maskFailureTags: maskEval.failureTags,
        maskSummary: maskEval.summary,
        maskSteps: maskExec.stepsUsed,
        boundsOk: boundsExec.ok,
        boundsErrorCode: boundsExec.errorCode ?? null,
        boundsExact: boundsEval.exactMatch,
        boundsScore: boundsEval.score,
        boundsSummary: boundsEval.summary,
        boundsSteps: boundsExec.stepsUsed,
        boundsCalledProcs: boundsExec.calledProcIds,
      };
    });

  // 4. Evaluate reloaded dark-mark procedures on 8 changed-image probes
  const reloadedDarkProbes = evaluateProbeList(
    VL1_DARK_DEV_PROBES,
    vl1aProcId,
    vl1bProcId,
    reloadedLib,
    'dark',
  );

  // 5. Dependency Removal & Restoration (learning OFF!)
  const activeSolved = reloadedDarkProbes.filter((p) => p.boundsExact).length;
  reloadedLib.setLifecycleState(vl1aProcId, 'disabled');
  const disabledResults = VL1_DARK_DEV_PROBES.map((spec) => {
    const rendered = renderMarkScene(spec);
    const exec = executeAcquiredProcedureById(
      vl1bProcId,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
    );
    const ev = evaluateBoundsOutput(
      exec.ok ? exec.value : undefined,
      rendered.expectedBounds,
      exec.ok,
      exec.errorCode,
    );
    return { id: spec.id, ok: exec.ok, exact: ev.exactMatch, errorCode: exec.errorCode ?? null };
  });
  reloadedLib.setLifecycleState(vl1aProcId, 'active');
  const restoredResults = VL1_DARK_DEV_PROBES.map((spec) => {
    const rendered = renderMarkScene(spec);
    const exec = executeAcquiredProcedureById(
      vl1bProcId,
      { observation: rendered.image, query: null },
      reloadedLib,
      registry,
    );
    const ev = evaluateBoundsOutput(
      exec.ok ? exec.value : undefined,
      rendered.expectedBounds,
      exec.ok,
      exec.errorCode,
    );
    return { id: spec.id, ok: exec.ok, exact: ev.exactMatch, calledProcIds: exec.calledProcIds };
  });

  // 6. Honest Failure Probes: Dark-mark procedures on Contrast-Reversed & Uneven-Gradient images
  const honestFailureProbes = evaluateProbeList(
    [...VL1C_LIGHT_DEV_PROBES, VL1_OUT_OF_SCOPE_GRADIENT_PROBE],
    vl1aProcId,
    vl1bProcId,
    reloadedLib,
    'fail',
  );
  for (const fp of honestFailureProbes) {
    if (!fp.maskExact) {
      library.recordObservedFailure(vl1aProcId, fp.id, fp.maskSummary, fp.maskFailureTags);
    }
    if (!fp.boundsExact) {
      library.recordObservedFailure(vl1bProcId, fp.id, fp.boundsSummary, ['bounds_mismatch']);
    }
  }

  // 7. Lesson VL1c: Contrast-Reversal Correction (light-mark selection -> light-mark bounds)
  const lightMaskTrain = buildMaskTrainingExamples(VL1C_LIGHT_TEACHING_SPECS);
  const vl1cMaskOutcome = learner.learnProcedure({
    lessonId: 'VL1c_light_mark_selection',
    procedureName: 'select_light_mark_pixels',
    idPrefix: 'VL1_MASK_LIGHT',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'list<coord>',
    trainingExamples: lightMaskTrain,
    evaluateOutput: evaluateCoordMaskOutput,
    limits,
    validationNotes:
      'Empirical fit across 5 contrast-reversed light-on-dark images via polarity-flip feedback.',
  });
  if (vl1cMaskOutcome.status !== 'ACQUIRED' || !vl1cMaskOutcome.procedure) {
    throw new Error(`VL1c mask failed: ${vl1cMaskOutcome.diagnosis}`);
  }
  const vl1cMaskId = vl1cMaskOutcome.procedure.id;

  const lightBoundsTrain = buildBoundsTrainingExamples(VL1C_LIGHT_TEACHING_SPECS);
  const vl1cBoundsOutcome = learner.learnProcedure({
    lessonId: 'VL1c_light_mark_bounds',
    procedureName: 'measure_light_mark_bounds',
    idPrefix: 'VL1_BOUNDS_LIGHT',
    params: [{ name: 'img', type: 'image' }],
    targetReturnType: 'option<bounds>',
    trainingExamples: lightBoundsTrain,
    evaluateOutput: evaluateBoundsOutput,
    limits,
    validationNotes:
      'Empirical fit across 5 contrast-reversed light-on-dark images dynamically invoking VL1c mask.',
  });
  if (vl1cBoundsOutcome.status !== 'ACQUIRED' || !vl1cBoundsOutcome.procedure) {
    throw new Error(`VL1c bounds failed: ${vl1cBoundsOutcome.diagnosis}`);
  }
  const vl1cBoundsId = vl1cBoundsOutcome.procedure.id;

  // Serialize & reload complete library (dark + light procedures) and probe light scenes
  const fullFreeze = library.exportFreeze();
  const fullReloadedLib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  fullReloadedLib.importFreeze(JSON.parse(JSON.stringify(fullFreeze)), registry);
  const reloadedLightProbes = evaluateProbeList(
    VL1C_LIGHT_DEV_PROBES,
    vl1cMaskId,
    vl1cBoundsId,
    fullReloadedLib,
    'light',
  );

  const report = {
    generatedAt: new Date().toISOString(),
    outputDir: outDir,
    searchGrammarDisclosure: {
      patternsSummary:
        'ProcedureLearner supplies two restricted construction patterns: (1) list filtering with candidate comparison/boolean predicates, and (2) record construction from mapped/reduced scalar subexpressions with an optional empty-list guard. Teaching examples choose real executable bodies within this grammar; feedback modifies candidate priority and guard construction.',
      prereqControlScope:
        'Establishes a limit of this search grammar (record search does not synthesize nested filters inline), not a proof of language-level impossibility.',
      stopGranularity:
        'Cooperative candidate-budget and wall-time checks run before every bounded single-example execution across both candidate evaluation and observational-equivalence preprocessing.',
    },
    suppliedFloor: {
      floorVersion: VISUAL_FLOOR_VERSION,
      operationCount: VISUAL_PRIMITIVE_OPS.length,
      constantCount: VISUAL_SCALAR_CONSTANTS.length,
      operations: VISUAL_PRIMITIVE_OPS.map((o) => ({
        op: o.op,
        family: o.family,
        signature: `(${o.argTypes.join(', ')}) -> ${o.returnType}`,
        description: o.description,
      })),
      constants: VISUAL_SCALAR_CONSTANTS,
      astCombinators: ['param', 'var', 'const', 'prim', 'call_proc', 'let', 'if', 'filter', 'map', 'reduce'],
      searchLimits: limits,
    },
    worksheets: VL0_VL1_WORKSHEETS,
    prerequisiteControl: {
      status: prerequisiteControl.status,
      candidatesEvaluated: prerequisiteControl.candidatesEvaluated,
      candidateExecutionsUsed: prerequisiteControl.candidateExecutionsUsed,
      preprocessingExecutionsUsed: prerequisiteControl.preprocessingExecutionsUsed,
      executionsUsed: prerequisiteControl.executionsUsed,
      elapsedMs: prerequisiteControl.elapsedMs,
      diagnosis: prerequisiteControl.diagnosis,
    },
    lessons: {
      VL1a: vl1aOutcome,
      VL1b: vl1bOutcome,
      VL1c_mask: vl1cMaskOutcome,
      VL1c_bounds: vl1cBoundsOutcome,
    },
    acquiredProcedures: fullReloadedLib.getAllProcedures(),
    dormantFailuresCount: fullReloadedLib.getDormantFailures().length,
    reloadedDarkProbes,
    dependencyAblation: {
      testedBoundsProcId: vl1bProcId,
      disabledDependencyId: vl1aProcId,
      totalProbes: VL1_DARK_DEV_PROBES.length,
      activeSolved,
      disabledSolved: disabledResults.filter((r) => r.exact).length,
      disabledErrorCodes: [...new Set(disabledResults.map((r) => r.errorCode ?? 'none'))],
      restoredSolved: restoredResults.filter((r) => r.exact).length,
      restoredAllInvokedDep: restoredResults.every((r) => r.calledProcIds.includes(vl1aProcId)),
    },
    honestFailureProbes,
    reloadedLightProbes,
    libraryFreezePath: path.join(outDir, 'vl0_vl1_library_freeze.json'),
  };

  fs.writeFileSync(
    path.join(outDir, 'vl0_vl1_library_freeze.json'),
    JSON.stringify(fullFreeze, null, 2),
  );
  fs.writeFileSync(
    path.join(outDir, 'visual_curriculum_vl0_vl1_results.json'),
    JSON.stringify(report, null, 2),
  );
  fs.writeFileSync(
    path.join(outDir, 'visual_curriculum_vl0_vl1_report.html'),
    renderHtmlReport(report),
  );

  return report;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let outDir = makeUniqueDefaultOutDir();
  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '--outDir' || args[i] === '--out-dir') && args[i + 1]) {
      outDir = path.resolve(args[i + 1]);
      i++;
    }
  }
  runVisualCurriculumDemo(outDir)
    .then((rep) => {
      console.log(
        `[visual_curriculum_demo] Floor: ${rep.suppliedFloor.floorVersion} (${rep.suppliedFloor.operationCount} ops, ${rep.suppliedFloor.constantCount} constants)`,
      );
      console.log(
        `[visual_curriculum_demo] Prereq control (VL1b without VL1a): ${rep.prerequisiteControl.status} (${rep.prerequisiteControl.candidatesEvaluated} cands, ${rep.prerequisiteControl.executionsUsed} execs [${rep.prerequisiteControl.candidateExecutionsUsed}+${rep.prerequisiteControl.preprocessingExecutionsUsed}], ${rep.prerequisiteControl.elapsedMs}ms)`,
      );
      for (const p of rep.acquiredProcedures) {
        console.log(
          `  ACQUIRED ${p.id} (${p.name}): deps=[${p.dependencyIds.join(', ')}] | alts=${p.acquisitionMeta.alternativeValidCount} | cands=${p.acquisitionMeta.candidatesEvaluated} | execs=${p.acquisitionMeta.candidateExecutionsUsed}+${p.acquisitionMeta.preprocessingExecutionsUsed}=${p.acquisitionMeta.executionsUsed} | ${p.acquisitionMeta.elapsedMs}ms`,
        );
        console.log(`    body: ${p.prettyBody}`);
      }
      const darkMaskOk = rep.reloadedDarkProbes.filter((x: any) => x.maskExact).length;
      const darkBoundsOk = rep.reloadedDarkProbes.filter((x: any) => x.boundsExact).length;
      console.log(
        `[visual_curriculum_demo] Reloaded changed-image dark probes: mask=${darkMaskOk}/${rep.reloadedDarkProbes.length}, bounds=${darkBoundsOk}/${rep.reloadedDarkProbes.length}`,
      );
      console.log(
        `[visual_curriculum_demo] Causal dependency ablation (${rep.dependencyAblation.disabledDependencyId}): active=${rep.dependencyAblation.activeSolved}/${rep.dependencyAblation.totalProbes} -> disabled=${rep.dependencyAblation.disabledSolved}/${rep.dependencyAblation.totalProbes} (${rep.dependencyAblation.disabledErrorCodes.join(',')}) -> restored=${rep.dependencyAblation.restoredSolved}/${rep.dependencyAblation.totalProbes}`,
      );
      const failMaskOk = rep.honestFailureProbes.filter((x: any) => x.maskExact).length;
      const failBoundsOk = rep.honestFailureProbes.filter((x: any) => x.boundsExact).length;
      console.log(
        `[visual_curriculum_demo] Honest failure probes (3 light-on-dark + 1 gradient): dark-mask=${failMaskOk}/${rep.honestFailureProbes.length}, dark-bounds=${failBoundsOk}/${rep.honestFailureProbes.length}`,
      );
      const lightBoundsOk = rep.reloadedLightProbes.filter((x: any) => x.boundsExact).length;
      console.log(
        `[visual_curriculum_demo] VL1c contrast-reversed probes: bounds=${lightBoundsOk}/${rep.reloadedLightProbes.length}`,
      );
      console.log(
        `[visual_curriculum_demo] Report: ${path.join(outDir, 'visual_curriculum_vl0_vl1_report.html')}`,
      );
    })
    .catch((err) => {
      console.error('[visual_curriculum_demo] FAILED:', err);
      process.exit(1);
    });
}
