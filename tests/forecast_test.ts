import assert from 'node:assert/strict';
import { loadLessons } from '../scripts/asecn_disagreement';
import { arms, records, train } from '../scripts/asecn_forecast';
import { pointVariants, practice, sizes } from '../scripts/asecn_question_value';
import { exhaustive, interpolate } from '../scripts/grade_forecast';
import { learnPairs, pairExamples, pairReader, Token } from '../src/learning/cooccurrence';
import { learnWithContrast, contrastWork } from '../src/learning/contrastLesson';
import { rankQuestions, ValueTrace } from '../src/learning/questionValue';
import { gridVariants } from '../src/vision/learning/gridVariants';
import { evidenceRegistry } from '../src/vision/learning/vl6ActiveEvidence';

const source = process.argv[2];
if (!source) throw Error('Supply a full VL6b run directory');
const { columns, reg } = loadLessons(source);
const { earlier, learned } = practice(source);
const groups = records(earlier.result.questioning!);
const study = train(groups);
const policies = arms(learned, study);
const model = study.full.model!;
const read = pairReader({ model });
const work = () => ({ comparisons: 0, steps: 0 });
let passed = 0;
function check(name: string, run: () => void) {
  run();
  console.log('PASS', name);
  passed++;
}

check('Only the four paid groups contribute, and order does not change support', () => {
  assert.equal(groups.length, 4);
  assert.deepEqual(groups.map(g => g.length), [4, 4, 4, 4]);
  const reversed = [...groups].reverse().map(g => [...g].reverse());
  assert.deepEqual(pairExamples(reversed), study.full.trainingExamples);
  assert.deepEqual(learnPairs(pairExamples(reversed)).model, model);
  assert.equal(study.full.trainingExamples.filter(e => e.expected).length, 8);
});

check('A singleton cannot witness a repeated pair and a missing history cannot teach', () => {
  const token: Token = [false, false];
  assert.ok(!pairExamples([[token], [token]]).some(t => t.expected));
  assert.equal(pairExamples([[token, token]]).filter(e => e.expected).length, 1);
  assert.throws(() => learnPairs(pairExamples([])), /present and absent/);
});

check('Changing co-occurrence at constant frequencies changes the acquired program and verdict', () => {
  assert.notDeepEqual(study.control.model, model);
  const other = pairReader({ model: study.control.model! });
  assert.ok(groups.some(g => read(g, work(), Infinity) !== other(g, work(), Infinity)));
  for (const group of study.changed) assert.equal(other(group, work(), Infinity), true);
});

check('Each omitted unordered pair is absent in both directions during its fit', () => {
  const held = interpolate(study).folds.flat();
  assert.equal(study.folds.length, 10);
  assert.equal(new Set(held.map(h => h.id)).size, 16);
  for (const f of study.folds) for (const e of f.trainingExamples)
    assert.notEqual([e.id.slice(0, 2), e.id.slice(2)].sort().join('/'), f.id);
  assert.ok(held.every(t => t.learned === t.expected));
  assert.equal(held.filter(t => t.lookup === t.expected).length, 8);
});

check('Incomplete histories can fail to fit and cannot install a substitute', () => {
  assert.ok(!study.prefixes[0].model);
  assert.throws(() => arms(learned, { ...study, full: study.prefixes[0] }), /No learned/);
  assert.deepEqual(study.prefixes[2].model, model);
});

check('All ballots through width five match the independent answer enumeration', () => {
  for (const s of exhaustive({ model }, 5)) {
    assert.equal(s.possible + s.impossible, 4 ** s.n);
    assert.equal(s.misses + s.falseWarnings, 0);
    assert.equal(s.wrongButAllowed, 2 ** (s.n + 1));
  }
});

check('Opposite forecasts on identical votes can both be plausible', () => {
  for (const group of groups) {
    assert.equal(read(group, work(), Infinity), true);
    assert.equal(read(group.map(([vote, loss]) => [vote, !loss]), work(), Infinity), true);
  }
});

check('An interrupted review never becomes a warning or a positive decision', () => {
  const tiny = { maxSteps: 1, maxCallDepth: 1, maxCollectionItems: 1 };
  assert.equal(read(groups[0], work(), 0), 'deadline');
  assert.equal(read(groups[0], work(), Infinity, tiny), 'execution limit');
  assert.throws(() => pairReader({ model: learned.model! }), /Incompatible/);
  const trace: ValueTrace = { executions: 0, steps: 0 };
  const rows = [{ source: 0, votes: [true, false] }];
  assert.equal(rankQuestions(rows, learned.model!, trace, Infinity, { ...tiny, maxSteps: 6 },
    false, { model }), 'execution limit');
  assert.equal(trace.review?.action, 'interrupted');
  assert.equal(trace.counts, undefined);
});

const lists = (policy: typeof policies.frozen, maxQuestions = 4) => {
  const task = sizes(reg, 1, false), lib = task.make();
  const result = learnWithContrast(task.registry, lib, task.task,
    { ...policy, variants: pointVariants, assessFinalists: true, maxQuestions }, { residual: true });
  assert.ok(contrastWork(result).questions <= maxQuestions);
  assert.ok(!lib.getAllProcedures().some(p => p.domainId === model.domainId));
  return result.questioning!.rounds;
};
check('Removing the program restores the old opener, reloading it restores the changed opener', () => {
  const off = lists(policies.frozen), on = lists(policies.learned);
  assert.equal(on[0].value!.review!.action, 'replace');
  assert.deepEqual(on[0].value!.review!.votes, off[0].selected!.votes);
  assert.notDeepEqual(on[0].selected, off[0].selected);
  assert.deepEqual(on[0].selected, lists(policies.ordinary)[0].selected);
  assert.deepEqual(on, lists(JSON.parse(JSON.stringify(policies.learned))));
});

check('Checks use no answers and cannot run in the terminal scan', () => {
  for (const n of [0, 1]) {
    const rounds = lists(policies.learned, n);
    assert.equal(rounds.filter(r => r.selected).length, n);
    assert.equal(rounds[n].value, undefined);
    assert.equal(rounds[n].selected, undefined);
  }
});

check('A coherent challenge to a unanimous column prediction remains eligible', () => {
  const lesson = columns[1];
  const result = learnWithContrast(evidenceRegistry, lesson.make(), lesson.task,
    { ...policies.learned, variants: gridVariants, assessFinalists: true }, { residual: true });
  const first = result.questioning!.rounds[0];
  assert.equal(first.value!.review!.action, 'trust');
  assert.ok(first.selected!.votes.every(v => v !== first.selected!.answer));
  assert.ok(contrastWork(result).pairSteps);
});
console.log(passed + ' forecast checks passed');
