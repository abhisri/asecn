/** VL6b. Learn when and where to sample once before committing to a view. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DEFAULT_EXECUTION_BUDGET, ProcedureLibrary } from '../src/learning/procedureInterpreter';
import { applyView } from '../src/vision/learning/vl6ViewChoice';
import { Exercise, changedTriples, diagnosticViews, scoreReading } from '../src/vision/learning/vl6ViewCurriculum';
import { COLUMNS, Mode, POLICY, columnX, evidenceRegistry, loadEvidenceLibrary, readWithEvidence }
  from '../src/vision/learning/vl6ActiveEvidence';
import { shiftedProbe, teachEvidence, transferScenes } from '../src/vision/learning/vl6EvidenceCurriculum';
import { assertOutputDirAvailable } from './visual_curriculum_demo';
import { runViewDemo } from './visual_curriculum_vl6a_demo';

function evaluate(rows: Exercise[], library: ProcedureLibrary, mode: Mode) {
  const counts = { exact:0, wrong:0, uncertain:0, stopped:0, error:0 };
  const cost = { looks:0, extraPixels:0, exteriorPixels:0, decisionSteps:0, readerCalls:0, readerSteps:0 };
  const results = rows.map(({id, input, expected}) => {
    const {decision, reading} = readWithEvidence(input, library, mode);
    const outcome = reading ? scoreReading(reading, expected) : 'error';
    counts[outcome]++;
    cost.looks += Number(decision.column !== null);
    cost.extraPixels += decision.extraPixels;
    cost.exteriorPixels += decision.exteriorPixels;
    cost.decisionSteps += decision.steps;
    cost.readerCalls += reading?.readerCalls ?? 0;
    cost.readerSteps += reading?.readerSteps ?? 0;
    return {id, expected, decision, reading, outcome};
  });
  return {mode, counts, cost, results};
}

type Arm = ReturnType<typeof evaluate>;

function save(file: string, value: unknown) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', {flag:'wx'});
}

export function runEvidenceDemo(out: string, reader?: string) {
  assertOutputDirAvailable(out);
  fs.mkdirSync(out, { recursive:true });
  const source = reader ?? runViewDemo(path.join(out,'vl6a')).freeze;
  const training = loadEvidenceLibrary(JSON.parse(fs.readFileSync(source,'utf8')));
  const lesson = teachEvidence(training);
  const freeze = path.join(out, 'vl6b_procedure_library_freeze.json');
  save(freeze, training.exportFreeze());
  const library = loadEvidenceLibrary(JSON.parse(fs.readFileSync(freeze, 'utf8')));
  const grid = transferScenes(), prior = changedTriples(), probes = [...diagnosticViews(), shiftedProbe()];
  const modes: Mode[] = ['adaptive', 'no-look', ...COLUMNS, 'always'];
  const arms = modes.map(m => evaluate(grid, library, m));
  const earlier = (['adaptive','no-look','always'] as const).map(m => evaluate(prior, library, m));
  const diagnostics = modes.map(m => evaluate(probes, library, m));

  // Change only the gate, keeping the location policy and decoder available.
  const control = library.exportFreeze();
  if (!lesson.withoutConflicts.procedure) throw new Error(lesson.withoutConflicts.diagnosis);
  const procedures = control.procedures.map(p => p.id === POLICY.ask ? lesson.withoutConflicts.procedure! : p);
  const withoutConflicts = evaluate(grid, loadEvidenceLibrary({...control, procedures}), 'adaptive');
  library.setLifecycleState(POLICY.where, 'disabled');
  const disabled = evaluate(probes, library, 'adaptive');
  library.setLifecycleState(POLICY.where, 'active');
  const restored = evaluate(grid, library, 'adaptive');

  const report = {
    scope:'Synthetic development. The 96 pictures are 48 pairs from one rendering family.',
    supplied:'Crop, conflict grouping, three column observations, trial grading and order of lessons.',
    limits:'At most one additional column before one full reader invocation. Each interpreter call has its own cap.',
    floor:evidenceRegistry.floorVersion, executionBudget:DEFAULT_EXECUTION_BUDGET,
    lesson, arms, earlier, diagnostics, withoutConflicts, locationAblation:{disabled,restored},
  };
  save(path.join(out,'active_evidence.json'), report);
  const html = path.join(out, 'active_evidence.html');
  fs.writeFileSync(html, renderReport(report, probes, grid), {flag:'wx'});
  return { report, freeze, html };
}

type Report = ReturnType<typeof runEvidenceDemo>['report'];
const escapeText = (s: string) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

function renderReport(report: Report, probes: Exercise[], grid: Exercise[]): string {
  const { lesson, arms, earlier, diagnostics, withoutConflicts } = report;
  const result = (arm: Arm, row: Exercise) => arm.results.find(r => r.id === row.id)!;
  function picture(row: Exercise, arm: Arm, stage: 'first' | 'look' | 'raw' | 'last') {
    const {decision:d, reading, outcome} = result(arm,row);
    const box = row.input.proposal;
    const final = stage === 'last';
    const image = final && d.action ? applyView(row.input, d.action) : row.input.image;
    const {width:w, height:h} = image;
    const sample = stage === 'look' && d.column ? columnX(box, d.column) : -1;
    const marks: string[] = [];
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      const inside = x>=box.minX && x<=box.maxX && y>=box.minY && y<=box.maxY;
      if (inside && !final && stage !== 'raw' && x!==sample) continue;
      const v = image.pixels[y*w+x];
      marks.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="rgb(${v},${v},${v})"/>`);
    }
    if (sample >= 0) marks.push(`<rect x="${sample}" y="${box.minY}" width="1" height="${box.maxY-box.minY+1}" fill="none" stroke="#ed7629" stroke-width=".17"/>`);
    const label = stage === 'raw' ? 'Chosen action · ' + d.action :
      final ? (d.action ?? 'Stopped') + ' → ' + (reading?.tokens?.join(' ') ?? outcome) :
      sample >= 0 ? d.column + ' column · ' + d.sample![0] + ' dark / ' + d.sample![1] + ' light' :
      d.exterior[0] + ' dark / ' + d.exterior[1] + ' light';
    return `<figure><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeText(label)}">${marks.join('')}</svg>
      <figcaption>${escapeText(label)}${final ? ' · ' + outcome : ''}</figcaption></figure>`;
  }
  const letter = probes.find(r => r.id === 'strip-is-letter')!;
  const background = probes.find(r => r.id === 'strip-is-background')!;
  const shifted = probes.find(r => r.id === 'shifted-I')!;
  const right = grid.find(r => result(arms[0],r).decision.column === 'right')!;
  const rows = [letter,background];
  const names = ['Learn when and where','Use exterior only','Left only','Middle only','Right only','Always inspect'];
  const table = arms.map((arm,i) =>
    `<tr><td>${names[i]}</td><td>${arm.counts.exact}</td><td>${arm.counts.wrong}</td><td>${arm.counts.stopped}</td><td>${arm.cost.extraPixels}</td></tr>`).join('');
  const program = [lesson.ask,lesson.where,lesson.resolve].map((l,i) =>
    `<p><b>${['Ask','Locate','Decide'][i]}</b> <code>${escapeText(l.procedure!.prettyBody)}</code></p>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>ECN · One more look</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f5f0;color:#1c303b;font:16px/1.55 system-ui,sans-serif}
main{max-width:920px;margin:auto;padding:40px 24px}header,section{margin:0 0 24px}
small{color:#026861;letter-spacing:.13em;font-weight:700}h1{letter-spacing:-.055em;font-size:clamp(34px,6vw,58px);line-height:1.1;margin:12px 0}
h2{font-size:23px;line-height:1.25;letter-spacing:-.025em;margin:0 0 12px}p{margin:10px 0}section{background:white;border:1px solid #deded5;border-radius:18px;padding:24px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:20px}figure{margin:10px 0;min-width:0}
svg{display:block;width:100%;background:repeating-linear-gradient(135deg,#dce1eb,#dce1eb 5px,#e9ecf3 5px,#e9ecf3 10px);outline:1px solid #c7cbd4}
figcaption{font-size:14px;font-weight:650;text-align:center;margin-top:8px}label{display:inline-block;padding:8px 14px;margin:0 2px 8px 0;border-radius:25px;font-weight:600;font-size:14px;cursor:pointer;background:#edf2f1}
input{position:absolute;opacity:0}input:focus-visible+label{outline:3px solid #ed7629}input:checked+label{background:#006961;color:white}
.slide{display:none}#first:checked~.first,#look:checked~.look,#raw:checked~.raw,#last:checked~.last{display:block}
table{width:100%;font-size:14px;font-variant-numeric:tabular-nums;border-collapse:collapse}
td,th{padding:8px 6px;border-bottom:1px solid #ddd;text-align:right}td:first-child,th:first-child{text-align:left}
tbody tr:first-child{color:#006961;font-weight:bold;background:#eff8f5}code{overflow-wrap:anywhere;font-size:14px}
details{margin-top:16px}summary{cursor:pointer;font-weight:650;color:#006961}.caution{border-left:4px solid #ed7629}
@media(max-width:600px){main{padding:22px 10px}section{padding:16px}.pair{gap:10px}table{font-size:12px}td,th{padding:6px 2px}label{padding:7px;font-size:12px}figcaption{font-size:12px}}
</style></head><body><main><header><small>ECN &nbsp; / &nbsp; VISION LESSON 6B &nbsp; / &nbsp; DEVELOPMENT</small>
<h1>One more look</h1>
<p>Both pictures say <b>I L</b>. In one, the dark strip is the first letter. In the other, it is the background. How can a reader tell which picture to invert?</p></header>
<section><h2>Watch the decision</h2>
<input id="first" name="stage" type="radio" checked><label for="first">1 · First look</label>
<input id="look" name="stage" type="radio"><label for="look">2 · Inspect</label>
<input id="raw" name="stage" type="radio"><label for="raw">3 · Reveal</label>
<input id="last" name="stage" type="radio"><label for="last">4 · Read</label>
<div class="slide first"><div class="pair">${rows.map(r=>picture(r,diagnostics[0],'first')).join('')}</div>
<p>The striped area is hidden from the selector. The earlier policy made the same decision twice and got ${rows.filter(r=>result(diagnostics[1],r).outcome==='exact').length} of 2 right.</p></div>
<div class="slide look"><div class="pair">${rows.map(r=>picture(r,diagnostics[0],'look')).join('')}</div>
<p>ECN asks for one column just inside the proposed crop. Those six pixels reveal a gap in the first picture and more dark background in the second.</p></div>
<div class="slide raw"><div class="pair">${rows.map(r=>picture(r,diagnostics[0],'raw')).join('')}</div>
<p>Here are the original pictures. The selector already chose its actions before this reveal. Inverting the second picture will turn the light letters dark.</p></div>
<div class="slide last"><div class="pair">${rows.map(r=>picture(r,diagnostics[0],'last')).join('')}</div>
<p>After committing to a view, ECN sends the complete chosen image to its earlier reader once. These are the two inputs it received.</p></div></section>
<section><h2>Does it matter where ECN looks?</h2>
<p>Here the outer bar is on the right. ECN reuses the left-of relation from lesson 3 to switch sides.</p>
<div class="pair">${picture(right,arms[0],'look')}${picture(right,arms[0],'last')}</div>
<p>Across 48 synthetic pairs, each fixed column uses the same request rule and decoder as the learned policy. Only the location changes.</p>
<table><thead><tr><th>Policy</th><th>Exact / 96</th><th>Wrong</th><th>Stopped</th><th>Extra pixels</th></tr></thead><tbody>${table}</tbody></table>
<p>On the earlier 192 pictures ECN read <b>${earlier[0].counts.exact}/192</b> with <b>${earlier[0].cost.looks}</b> extra looks. Forcing an inspection and using its decoder every time got ${earlier[2].counts.exact}/192.</p>
<details><summary>How the three procedures were learned</summary>
<p>The teacher scored three actions on ${lesson.practice.length} practice images. Four groups had identical first observations but incompatible successful actions. The teacher tried three columns per conflict and scored which separated the cases. ECN searched for programs that reproduce these judgments.</p>
${program}<p>Withholding the conflicting second experiences during the request lesson gave ${withoutConflicts.cost.looks} requests and ${withoutConflicts.counts.exact}/96 correct. The other two procedures stayed fixed.</p>
<p>The crop, observation choices and teaching method were supplied. Each extra look costs one column. Counting pixels here covers only the extra observation before reading.</p></details></section>
<section class="caution"><h2>One pixel breaks the rule</h2>
<p>Move the light I one pixel left. The sample now looks just like the gap in the first picture.</p>
<div class="pair">${picture(shifted,diagnostics[0],'look')}${picture(shifted,diagnostics[0],'last')}</div>
<p>The correct answer is still I L. The policy commits after one look. It has yet to learn when a second observation would help.</p></section>
<p>Recorded synthetic examples from one renderer and four familiar symbols. This exercise tests selective observation. Generalization to photographs remains open.</p>
</main></body></html>`;
}

if (require.main === module) {
  const arg = (flag: string) => {
    const i = process.argv.indexOf(flag);
    if (i < 0) return undefined;
    const value = process.argv[i+1];
    if (!value || value.startsWith('--')) throw new Error('Missing value for ' + flag);
    return path.resolve(value);
  };
  const out = arg('--out-dir') ?? path.resolve('runs', 'vl6b-' + Date.now() + '-' + process.pid);
  const { report, html } = runEvidenceDemo(out, arg('--reader'));
  console.log('After the initial attempt:',report.lesson.initial.status);
  for (const phase of [report.lesson.ask,report.lesson.where,report.lesson.resolve]) console.log(phase.procedure!.prettyBody);
  for (const group of [report.arms,report.earlier]) console.table(group.map(a => ({mode:a.mode,...a.counts,...a.cost})));
  console.log('Gate taught without conflicts:',report.withoutConflicts.counts,report.withoutConflicts.cost.looks);
  console.log('Other probes:',report.diagnostics[0].results.map(r => [r.id, r.decision.column, r.outcome]));
  console.log(html);
}
