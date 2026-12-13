/** VL6a. Reuse a VL5 snapshot or rebuild it in the fresh output directory. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DEFAULT_EXECUTION_BUDGET, ProcedureLibrary } from '../src/learning/procedureInterpreter';
import { grayscaleImageToOpaquePng } from '../src/vision/learning/visualPrimitives';
import {
  ACTIONS, Reading, Strategy, applyView, loadViewLibrary, readOnce, viewRegistry,
} from '../src/vision/learning/vl6ViewChoice';
import {
  Exercise, changedTriples, diagnosticViews, scoreReading, teachViewChoice,
} from '../src/vision/learning/vl6ViewCurriculum';
import { assertOutputDirAvailable } from './visual_curriculum_demo';
import { runVisualCurriculumVl5Demo } from './visual_curriculum_vl5_demo';

const strategies: Strategy[] = ['learned', ...ACTIONS];

function evaluate(rows: Exercise[], library: ProcedureLibrary, selector: string,
                  strategy: Strategy, removal = false) {
  const counts = { exact: 0, wrong: 0, uncertain: 0, stopped: 0, error: 0 };
  const cost = { maskSteps: 0, policySteps: 0, projectionPixels: 0, readerSteps: 0,
    transforms: 0, readerCalls: 0 };
  const choices = { keep: 0, crop: 0, invert: 0 };
  const results = rows.map(({id, input, expected}) => {
    const r = readOnce(input, library, strategy, selector, removal);
    const outcome = scoreReading(r, expected);
    counts[outcome]++;
    if (r.action) choices[r.action]++;
    for (const key of Object.keys(cost) as (keyof typeof cost)[]) cost[key] += r[key];
    return { id, expected, ...r, outcome };
  });
  return { strategy, counts, choices, cost, results };
}

type Arm = ReturnType<typeof evaluate>;

function compare(rows: Exercise[], library: ProcedureLibrary, selector: string) {
  return strategies.map(s => evaluate(rows, library, selector, s));
}

function saveJson(file: string, data: unknown) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
}

function load(file: string) {
  return loadViewLibrary(JSON.parse(fs.readFileSync(file, 'utf8')));
}

export function runViewDemo(out: string, reader?: string) {
  assertOutputDirAvailable(out);
  fs.mkdirSync(out, {recursive: true});
  const source = reader ?? runVisualCurriculumVl5Demo(path.join(out, 'vl5')).libraryFreezePath;
  const training = load(source);
  const lesson = teachViewChoice(training);
  const selector = lesson.selector.procedure!;
  const freeze = path.join(out, 'vl6a_procedure_library_freeze.json');
  saveJson(freeze, training.exportFreeze());
  const library = load(freeze);
  const grid = changedTriples(), probes = diagnosticViews();
  const arms = compare(grid, library, selector.id);
  const diagnostics = compare(probes, library, selector.id);
  const fixedMax = Math.max(...arms.slice(1).map(a => a.counts.exact));
  const bestFixed = arms.slice(1).filter(a => a.counts.exact === fixedMax).map(a => a.strategy);
  library.setLifecycleState(selector.id, 'disabled');
  const removed = evaluate(grid, library, selector.id, 'learned', true);
  library.setLifecycleState(selector.id, 'active');
  const restored = evaluate(grid, library, selector.id, 'learned');
  const report = {
    scope: 'Synthetic development, four known glyphs in one line. Matched transformations of 64 strings.',
    supplied: 'Proposed crop, projection of discarded pixels, transformations, point lesson and teacher grading.',
    floor: viewRegistry.floorVersion, readerBudget: DEFAULT_EXECUTION_BUDGET,
    lesson, arms, bestFixed, fixedMax, diagnostics,
    ablation: { disabled: selector.id, fallback: 'keep', removed, restored },
  };
  saveJson(path.join(out, 'view_choice.json'), report);
  const html = path.join(out, 'view_choice.html');
  fs.writeFileSync(html, renderReport([...grid, ...probes], arms, diagnostics,
    [lesson.precursor?.procedure?.prettyBody, selector.prettyBody].filter(Boolean).join('\n'),
    lesson.first.topFailedCandidates[0]?.passedCount, lesson.practice.length,
    lesson.precursor?.procedure?.validationScope.totalExamples,
    removed.counts.exact, restored.counts.exact), {flag: 'wx'});
  return { report, html, freeze };
}

function image(row: Exercise, r?: Reading) {
  const { image: raw, proposal: box } = row.input;
  // Reconstruct the recorded view for display only, after all decisions and scoring.
  const im = r?.action ? applyView(row.input, r.action) : raw;
  const data = grayscaleImageToOpaquePng(im).toString('base64');
  const boxOverlay = r ? '' : `<i style="left:${100*box.minX/im.width}%;top:${100*box.minY/im.height}%;width:${100*(1+box.maxX-box.minX)/im.width}%;height:${100*(1+box.maxY-box.minY)/im.height}%"></i>`;
  return `<div class="canvas"><div style="width:${Math.min(im.width * 8, 264)}px;max-width:100%"><img alt="${r ? 'Selected' : 'Original'} ${im.width} by ${im.height} pixels" src="data:image/png;base64,${data}">${boxOverlay}</div></div>`;
}

function renderReport(rows: Exercise[], arms: Arm[], probes: Arm[], programs: string,
                      bestBefore: number | undefined, practice: number, pointCount: number | undefined,
                      removed: number, restored: number) {
  const learned = arms[0], total = learned.results.length;
  const buttons = arms.map(({strategy, counts}, i) =>
    `<input type="radio" name="arm" id="a${i}" ${i ? '' : 'checked'}><label for="a${i}">${strategy} · ${counts.exact}/${total}</label>`).join('');
  const panels = arms.map(({strategy, results}, i) => {
    function card(id: string, title: string, from: Arm['results']) {
      const row = rows.find(x => x.id === id)!;
      const r = from.find(x => x.id === id)!;
      return `<article><h3>${title}</h3><div class="pair">${image(row)}${image(row,r)}</div>
        <p>Target <b>${row.expected.join(' ')}</b> · ${r.action} → <b>${r.tokens?.join(' ') ?? r.error}</b></p>
        <small>${r.exterior ? 'Outside the box · '+r.exterior.dark+' dark / '+r.exterior.light+' light<br>' : ''}
        ${r.readerSteps.toLocaleString('en-US')} reader steps · <strong class="${r.outcome}">${r.outcome}</strong></small></article>`;
    }
    return `<section class="p${i}"><h2>${strategy} · the same three letters</h2>
      <p>Left image shows the proposed crop in orange. Right image shows what the reader received.</p>
      <div class="cards">${card('L-O-I-clipped','Crop cuts off L',results)}
      ${card('L-O-I-negative','Reversed contrast',results)}
      ${card('L-O-I-padded','Wide blank margin',results)}</div>
      <h2>Where the choice breaks down</h2><p>These extra probes are separate from the score. A thick stroke can dominate the discarded strip. Some views need two changes.</p>
      <div class="cards">${card('dark-strip','Ink fills the strip',probes[i].results)}
      ${card('both-crop-and-invert-needed','Two changes needed',probes[i].results)}
      ${card('vl5_fail_04_light_on_dark_LO','Earlier contrast failure',probes[i].results)}</div>
      <h2>The same 18 pixels, two different answers</h2>
      <p>Both targets say I L. The strip outside the box is identical. Try Keep, then Invert. The selector sees only that strip, so it has to give the same answer to both.</p>
      <div class="cards">${card('strip-is-letter','The strip is the I',probes[i].results)}
      ${card('strip-is-background','The strip is background',probes[i].results)}</div></section>`;
  }).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ECN · Choosing a view</title><style>
*{box-sizing:border-box}body{max-width:1200px;margin:32px auto;padding:0 20px;background:#f3f3ed;color:#192f33;font:16px/1.5 system-ui}
h1{font:600 clamp(32px,5vw,54px)/1.1 Georgia;margin:.3em 0}h2{margin:24px 0 5px}h3,p{margin:6px 0 12px}small{color:#4b6369}
input{position:absolute;opacity:0}label{display:inline-block;cursor:pointer;border:1px solid #8a9997;padding:9px 14px;margin:4px 5px 0 0;border-radius:8px;text-transform:capitalize}
input:checked+label{background:#144e49;color:white}input:focus-visible+label{outline:3px solid #cc5000}
section{display:none;text-transform:none}section h2:first-letter{text-transform:uppercase}
${arms.map((_,i)=>'#a'+i+':checked~.p'+i).join(',')}{display:block}
.cards{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))}
article,pre{background:white;padding:16px;border-radius:12px;overflow-wrap:anywhere}pre{white-space:pre-wrap}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.canvas{display:grid;grid-template-columns:minmax(0,1fr);place-items:center;min-height:145px;background:#e4ebe8;padding:6px}
.canvas div{position:relative}img{display:block;width:100%;image-rendering:pixelated}i{position:absolute;outline:2px solid #fa7327}
strong{color:#aa3218}.exact{color:#006849}footer{margin-top:25px;border-top:1px solid #a1b3ab}footer p{max-width:82ch}
</style><main><b>ECN &nbsp; / &nbsp; VL6a &nbsp; / &nbsp; Synthetic development</b>
<h1>Which view lets ECN read?</h1>
<p>64 strings × 3 conditions. One view per attempt. The reader gets 120,000 steps. Select a strategy to replay recorded results.</p>
${buttons}${panels}<footer><h2>What changed during practice</h2>
<p>${pointCount ? `The best initial program passed ${bestBefore ?? 0}/${practice} practice pictures. The teacher then gave ECN ${pointCount} exercises comparing groups of dots. This let it build a rule for the pixels the proposed crop would discard.` : 'ECN found a working program in the first lesson.'}</p>
<p>The teacher supplied the crop and action menu. The adapter split the outside pixels into two groups using ECN’s earlier dark-pixel mask. ECN built these two programs.</p>
<pre>${programs}</pre><p>The learned strategy scored ${learned.counts.exact}/${total}. Disabling its selector and keeping every image gave ${removed}/${total}. Restoring it gave ${restored}/${total}. All three fixed actions were tested on the same pictures.</p>
<p>Selection costs extra. The mask and policy used ${learned.cost.maskSteps + learned.cost.policySteps} interpreter steps and the supplied projection scanned ${learned.cost.projectionPixels} pixel positions. See view_choice.json for each trial, reader cost and remaining failure probes.</p></footer></main></html>`;
}

if (require.main === module) {
  const arg = (flag: string) => {
    const i = process.argv.indexOf(flag);
    if (i < 0) return undefined;
    const value = process.argv[i+1];
    if (!value || value.startsWith('--')) throw new Error('Missing value for ' + flag);
    return path.resolve(value);
  };
  const out = arg('--out-dir') ?? path.resolve('runs', 'vl6a-' + Date.now() + '-' + process.pid);
  const { report, html } = runViewDemo(out, arg('--reader'));
  console.log(report.lesson.first.diagnosis);
  console.log(report.lesson.precursor?.procedure?.prettyBody, report.lesson.selector.procedure?.prettyBody);
  console.table(report.arms.map(a => ({strategy: a.strategy, ...a.counts, ...a.cost})));
  console.log('Removal / restoration:', report.ablation.removed.counts.exact, report.ablation.restored.counts.exact);
  console.log('Additional probes:', report.diagnostics[0].results.map(r => [r.id, r.action, r.outcome]));
  console.log(html);
}
