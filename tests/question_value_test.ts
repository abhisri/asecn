import assert from 'node:assert/strict';
import { loadLessons } from '../scripts/asecn_disagreement';
import { practice, sizes, pointVariants } from '../scripts/asecn_question_value';
import { contrastWork, learnWithContrast } from '../src/learning/contrastLesson';
import { describeVotes, learnQuestionValue, rankQuestions, ValueTrace } from '../src/learning/questionValue';
import { gridVariants } from '../src/vision/learning/gridVariants';
import { evidenceRegistry } from '../src/vision/learning/vl6ActiveEvidence';

const source = process.argv[2];
if (!source) throw Error('Supply a VL6b run directory');
const { columns, reg } = loadLessons(source);
const { earlier, learned, inverted } = practice(source);
const trace = earlier.result.questioning!;
const model = learned.model!;
const restored = JSON.parse(JSON.stringify(model));
const lesson = columns[1];
let passed = 0;
function check(name: string, run: () => void) {
  run();
  console.log('PASS', name);
  passed++;
}

check('Vote counts exclude self and are invariant to a global polarity flip', () => {
  const rows = [{ source: 0, votes: [true, false] }, { source: 0, votes: [false, false] },
    { source: 1, votes: [true, true] }];
  const counts = describeVotes(rows);
  assert.deepEqual(counts[0][0], { peerFor: 0, peerAgainst: 1, variantFor: 0, variantAgainst: 1,
    batchFor: 1, batchAgainst: 1 });
  assert.deepEqual(describeVotes(rows.map(r => ({ ...r, votes: r.votes.map(x => !x) }))), counts);
  assert.throws(() => describeVotes([...rows, { source: 1, votes: [] }]), /Incomplete ballot/);
});

function retry(value?: typeof model, maxQuestions = 4) {
  const lib = lesson.make();
  const result = learnWithContrast(evidenceRegistry, lib, lesson.task,
    { variants: gridVariants, value, assessFinalists: true, maxQuestions }, { residual: true });
  assert.ok(!lib.getAllProcedures().some(p => p.id.startsWith('VOTE')));
  const work = contrastWork(result);
  assert.ok(work.questions <= maxQuestions);
  const rounds = result.questioning!.rounds;
  return { work, rounds, questions: rounds.flatMap(r => r.selected ? [r.selected] : []) };
}

const off = retry();
check('Recording reproduces the same four questions and finalist programs', () => {
  const summary = (r: typeof off.rounds[number]) => [r.programs, r.selected];
  assert.deepEqual(trace.rounds.map(summary), off.rounds.map(summary));
  assert.equal(trace.rounds[4].value, undefined);
  assert.equal(trace.assessment?.splits, 17);
  assert.equal(learned.trainingExamples.length, 16);
  assert.throws(() => learnQuestionValue({ ...trace, rounds: off.rounds }), /Missing vote counts/);
});

check('Only the selected votes teach, and reversing outcomes changes the acquired body', () => {
  assert.ok(model && inverted.model);
  assert.notDeepEqual(model.body, inverted.model.body);
  const outcomes = off.questions.flatMap(q => q.votes.map(v => v !== q.answer));
  assert.deepEqual(learned.trainingExamples.map(e => e.expected), outcomes);
  assert.deepEqual(inverted.trainingExamples.map(e => e.expected), outcomes.map(x => !x));
  assert.deepEqual(learned.trainingExamples.map(e => e.observation), inverted.trainingExamples.map(e => e.observation));
  assert.equal(learned.fit.procedure!.validationScope.passedExamples, outcomes.length);
});

check('Removal, reload and reversed outcomes change the opening decision', () => {
  const active = retry(model);
  const back = retry(restored);
  assert.deepEqual(active.questions, back.questions);
  assert.notDeepEqual(active.questions[0], off.questions[0]);
  assert.notDeepEqual(active.questions[0], retry(inverted.model).questions[0]);
  assert.equal(active.rounds[0].value!.score, 4);
  assert.equal(active.questions[0].votes.every(v => v !== active.questions[0].answer), true);
  assert.ok(active.work.valueExecutions && active.work.valueSteps);
});

check('The final scan never ranks questions or spends another answer', () => {
  for (const n of [0, 1]) {
    const trial = retry(model, n);
    assert.equal(trial.work.questions, n);
    assert.equal(trial.rounds[n].value, undefined);
    assert.equal(trial.rounds[n].selected, undefined);
  }
});

check('Ranking stops on a deadline or a failed execution and rejects the wrong floor', () => {
  const rows = [{ source: 0, votes: [false, true] }];
  const work: ValueTrace = { executions: 0, steps: 0 };
  assert.equal(rankQuestions(rows, model, work, 0), 'deadline');
  assert.equal(work.executions, 0);
  assert.equal(rankQuestions(rows, model, work, Infinity,
    { maxSteps: 1, maxCallDepth: 1, maxCollectionItems: 1 }), 'execution limit');
  assert.equal(work.executions, 1);
  assert.equal(work.counts, undefined);
  assert.throws(() => rankQuestions(rows, { ...model, floorVersion: 'different' }, work, Infinity), /Incompatible/);
});

check('A direct fit bypasses questioning even if it uses only emptiness', () => {
  const target = sizes(reg, 0, false);
  const result = learnWithContrast(target.registry, target.make(), target.task,
    { variants: pointVariants, value: restored, assessFinalists: true }, { residual: true });
  assert.equal(result.reason, 'direct');
  assert.equal(result.questioning, undefined);
  assert.equal(contrastWork(result).questions, 0);
});

check('The same saved model executes on nonempty collections and all variants preserve relative size', () => {
  const target = sizes(reg, 1, false);
  for (const row of pointVariants(target.task.trainingExamples)) {
    const a = target.task.trainingExamples[row.source];
    assert.equal(Math.sign(row.input.observation.length - row.input.query.length),
      Math.sign(a.observation.length - a.query.length));
  }
  const result = learnWithContrast(target.registry, target.make(), target.task,
    { variants: pointVariants, value: restored, assessFinalists: true }, { residual: true });
  assert.ok(contrastWork(result).valueExecutions);
  assert.ok(contrastWork(result).questions <= 4);
});
console.log(passed + ' question value checks passed');
