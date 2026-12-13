import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DEFAULT_EXECUTION_BUDGET, executeAcquiredProcedureById } from '../src/learning/procedureInterpreter';
import { OccupiedOutputDirError } from '../scripts/visual_curriculum_demo';
import { runViewDemo } from '../scripts/visual_curriculum_vl6a_demo';
import {
  applyView, loadViewLibrary, projectExterior, readOnce, viewRegistry,
} from '../src/vision/learning/vl6ViewChoice';
import { changedTriples, diagnosticViews, practicePairs } from '../src/vision/learning/vl6ViewCurriculum';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-vl6a-'));
let passed = 0;
function check(name: string, test: () => void) {
  test();
  console.log('PASS', name);
  passed++;
}

try {
  const i = process.argv.indexOf('--reader');
  const { report, freeze, html } = runViewDemo(tmp, i > 0 ? process.argv[i + 1] : undefined);
  const { lesson, ablation, arms } = report;
  const selector = lesson.selector.procedure!, precursor = lesson.precursor!.procedure!;
  const restored = loadViewLibrary(JSON.parse(fs.readFileSync(freeze, 'utf8')));
  const [learned, keep, crop, invert] = arms;
  const [clipped, reversed, padded] = changedTriples();

  check('Frozen VL5 and its budget survive reload. Altered programs are rejected.', () => {
    assert.equal(viewRegistry.operations.length, 43);
    assert.equal(DEFAULT_EXECUTION_BUDGET.maxSteps, 120000);
    assert.equal(restored.getActiveProcedures().length, 28);
    const edited = JSON.parse(fs.readFileSync(freeze, 'utf8'));
    edited.procedures[25].body = edited.procedures[0].body;
    assert.throws(() => loadViewLibrary(edited), /26 active VL5/);
  });

  check('A failed lesson, one learned comparison, then the same lesson with ties accepted', () => {
    assert.equal(lesson.first.status, 'NO_VALID_CANDIDATE');
    assert.equal(lesson.first.topFailedCandidates[0].passedCount, 12);
    assert.equal(precursor.validationScope.totalExamples, 10);
    assert.equal(lesson.selector.status, 'ACQUIRED');
    assert.deepEqual(selector.dependencyIds, [precursor.id]);
    assert.equal(lesson.practice.length, 15);
    assert(lesson.practice.some(p => p.allowed.length > 1));
    const examples = practicePairs();
    for (const [n, p] of lesson.practice.entries()) {
      const r = readOnce(examples[n].input, restored, 'learned', selector.id);
      assert(p.allowed.includes(r.action!));
    }
    for (const s of [lesson.first, lesson.precursor!, lesson.selector]) {
      assert.equal(s.executionsUsed, s.candidateExecutionsUsed + s.preprocessingExecutionsUsed);
    }
    const pts = (n: number) => Array.from({length: n}, (_, x) => ({x, y: 1}));
    for (const [a, b] of [[18, 6], [7, 7], [3, 49], [820, 0]]) {
      const r = executeAcquiredProcedureById(precursor.id, {observation: pts(a), query: pts(b)},
        restored, viewRegistry);
      assert.equal(r.value, a > b);
    }
  });

  check('All 64 triples × three views, with identical task lists and one reader call per arm', () => {
    assert.equal(new Set(learned.results.map(r => r.expected.join(','))).size, 64);
    assert.deepEqual(learned.choices, {keep:64, crop:64, invert:64});
    assert.equal(learned.counts.exact, 192);
    assert.deepEqual([keep, crop, invert].map(a => a.counts.exact), [64,64,64]);
    assert.equal(report.fixedMax, 64);
    assert.deepEqual(report.bestFixed, ['keep','crop','invert']);
    for (const arm of arms) {
      assert.deepEqual(arm.results.map(r => r.id), learned.results.map(r => r.id));
      assert(arm.results.every(r => r.readerCalls === 1 && r.transforms <= 1));
      assert.equal(arm.cost.readerCalls, 192);
    }
    assert(learned.results.every(r => r.maskSteps > 0 && r.policySteps > 0 && r.projectionPixels > 0));
    assert.equal(keep.results.filter(r => r.id.endsWith('-padded') && r.outcome === 'stopped').length, 64);
    assert.equal(crop.results.filter(r => r.id.endsWith('-clipped') && r.outcome === 'wrong').length, 64);
  });

  check('Disable and restore without retraining. Missing precursor stops before the reader.', () => {
    assert.equal(ablation.removed.counts.exact, 64);
    assert(ablation.removed.results.every(r => r.fallback && r.action === 'keep'));
    assert.deepEqual(ablation.restored, learned);
    restored.setLifecycleState(precursor.id, 'disabled');
    const halt = readOnce(reversed.input, restored, 'learned', selector.id);
    assert.equal(halt.error, 'MISSING_OR_INACTIVE_DEPENDENCY');
    assert.equal(halt.readerCalls + halt.transforms, 0);
    restored.setLifecycleState(precursor.id, 'active');
    assert.equal(readOnce(reversed.input, restored, 'learned', selector.id).action, 'invert');
  });

  check('Crop coordinates are inclusive. Actions preserve input. No labels enter the decision.', () => {
    const image = clipped.input.image;
    const before = image.pixels.slice();
    assert.deepEqual(applyView(padded.input, 'crop'), image);
    assert.deepEqual(applyView({image: applyView(clipped.input, 'invert'), proposal: clipped.input.proposal},
      'invert'), image);
    assert.throws(() => applyView({image, proposal: {...clipped.input.proposal, minX:-1}}, 'crop'), RangeError);
    const extra = {...clipped.input, id: 'negative', expected: ['O'], action: 'invert'};
    assert.deepEqual(readOnce(extra, restored, 'learned', selector.id),
      readOnce(clipped.input, restored, 'learned', selector.id));
    assert.deepEqual(image.pixels, before);
  });

  check('A failed initial mask cannot cause another observation or reader call', () => {
    const huge = {width: 65, height:65, pixels:new Uint8Array(65*65)};
    const r = readOnce({...padded.input, image:huge}, restored, 'learned', selector.id);
    assert.equal(r.error, 'COLLECTION_BUDGET_EXCEEDED');
    assert.equal(r.readerCalls + r.transforms + r.policySteps, 0);
  });

  check('Original LO rescued. Unknown, budget stops and a misleading margin remain visible.', () => {
    const [lo, unknown, both, clip, dense] = report.diagnostics[0].results;
    assert.deepEqual(lo.tokens, ['L','O']);
    assert.equal(lo.action, 'invert');
    assert.equal(report.diagnostics[1].results[0].outcome, 'stopped');
    assert.deepEqual([unknown.outcome, both.outcome, clip.outcome, dense.outcome],
      ['uncertain','stopped','stopped','wrong']);
    assert.equal(report.diagnostics[1].results[4].outcome, 'exact');
  });

  check('Identical exterior evidence can require incompatible decisions', () => {
    const [letter, background] = diagnosticViews().slice(-2);
    assert.deepEqual(letter.expected, background.expected);
    assert.deepEqual(letter.input.proposal, background.input.proposal);
    const a = projectExterior(letter.input, restored), b = projectExterior(background.input, restored);
    assert(a.ok && b.ok);
    assert.deepEqual(a.dark, b.dark);
    assert.deepEqual(a.light, b.light);
    assert.equal(a.dark.length, 18);
    for (const {x, y} of a.dark) {
      const at = y * letter.input.image.width + x;
      assert.equal(letter.input.image.pixels[at], background.input.image.pixels[at]);
    }
    const works = (id: string) => report.diagnostics.slice(1)
      .filter(arm => arm.results.some(r => r.id === id && r.outcome === 'exact'))
      .map(arm => arm.strategy);
    assert.deepEqual(works(letter.id), ['keep']);
    assert.deepEqual(works(background.id), ['invert']);
    assert.deepEqual(report.diagnostics[0].results.slice(-2).map(r => r.outcome), ['wrong', 'exact']);
  });

  check('Self-contained replay and exclusive output', () => {
    const saved = fs.readFileSync(html, 'utf8');
    assert(saved.includes('data:image/png;base64,') && !saved.includes('https://'));
    assert.throws(() => runViewDemo(tmp), OccupiedOutputDirError);
    assert.equal(fs.readFileSync(html, 'utf8'), saved);
  });
  console.log('VL6a: ' + passed + '/9 checks passed');
} finally {
  fs.rmSync(tmp, {recursive:true, force:true});
}
