import assert from 'node:assert/strict';
import { policies, switchTrial } from '../scripts/asecn_change_course';
import { loadLessons } from '../scripts/asecn_disagreement';
import { pointVariants, practice, sizes } from '../scripts/asecn_question_value';
import { contrastWork, learnWithContrast } from '../src/learning/contrastLesson';
import { rankQuestions, startRecovery, ValueTrace } from '../src/learning/questionValue';
import { gridVariants } from '../src/vision/learning/gridVariants';
import { evidenceRegistry } from '../src/vision/learning/vl6ActiveEvidence';

const source = process.argv[2];
if (!source) throw Error('Supply a VL6b run directory');
const { columns, reg } = loadLessons(source);
const { learned } = practice(source);
const model = learned.model!, history = learned.trainingExamples;
const baseline = JSON.stringify({ model, history });
const arms = policies(learned);
let passed = 0;
function check(name: string, run: () => void) {
  run();
  console.log('PASS', name);
  passed++;
}
const lists = (mode: string, maxQuestions = 4) => {
  const task = sizes(reg, 1, false), lib = task.make();
  const result = learnWithContrast(task.registry, lib, task.task, {
    variants: pointVariants, assessFinalists: true, maxQuestions, ...arms[mode],
  }, { residual: true });
  const work = contrastWork(result);
  const rounds = [result, result.second].flatMap(s => s?.questioning?.rounds ?? []);
  const paid = rounds.filter(r => r.selected);
  assert.equal(work.questions, paid.length);
  assert.ok(paid.length <= maxQuestions);
  assert.ok(!lib.getAllProcedures().some(p => p.domainId === model.domainId));
  return { work, paid, rounds, result };
};
const trial = lists('refit');
check('A forecast is made before the same first answer in all three predictor arms', () => {
  const frozen = lists('frozen'), fixed = lists('switch');
  const first = trial.paid[0];
  assert.deepEqual(first.selected, frozen.paid[0].selected);
  assert.deepEqual(first.selected, fixed.paid[0].selected);
  assert.equal(first.value!.score, first.value!.forecast!.filter(Boolean).length);
  assert.equal(first.value!.feedback!.errors, 2);
  assert.equal(first.value!.feedback!.rows, history.length + first.selected!.votes.length);
  assert.equal(fixed.paid[0].value!.feedback!.action, 'switch');
  assert.ok(fixed.paid.slice(1).every(r => r.value?.ordinaryChoice && !r.value.forecast));
  assert.equal(frozen.paid[0].value!.feedback, undefined);
});

check('Refit costs are charged alongside helper searches and never add a question', () => {
  const { work, result, rounds } = trial;
  assert.ok(rounds[0].value!.feedback!.candidates > 0);
  for (const key of ['candidates', 'executions'] as const) {
    const read = (s?: typeof result.initial) => (key === 'candidates' ? s?.candidatesEvaluated : s?.executionsUsed) ?? 0;
    const fits = rounds.reduce((n, r) => n + r[key] + (r.value?.feedback?.[key] ?? 0), 0);
    const outside = [result, result.second].reduce((n, s) =>
      n + read(s?.retry) + (s?.reconsideration?.[key] ?? 0), read(result.initial));
    assert.equal(work[key], outside + fits);
  }
});

check('A revised procedure suppresses the bad forecast, then ordinary ranking breaks both ties', () => {
  const [first, next, last] = trial.paid;
  const changed = first.value!.feedback!.replacement!;
  assert.ok(changed);
  const batch = [first.selected!, next.selected!, last.selected!];
  assert.deepEqual(batch, lists('switch').paid.map(r => r.selected));
  assert.notDeepEqual(batch[1], lists('frozen').paid[1].selected);
  for (const r of [next, last]) {
    assert.equal(r.value!.score, 0);
    assert.ok(r.value!.ordinaryChoice);
    assert.ok(r.value!.feedback!.errors > 0);
  }
  assert.equal(last.value!.feedback!.action, 'unfitted');
  assert.equal(trial.result.accepted, true);
  assert.notDeepEqual(changed.body, model.body);
  // A serialized update is a standalone procedure on votes. The task library
  // and the teacher's answers are unnecessary for ranking a new batch.
  const votes = [{ source: 0, votes: [true, true] }, { source: 0, votes: [true, false] },
    { source: 0, votes: [false, false] }];
  const direct: ValueTrace = { executions: 0, steps: 0 };
  const loaded: ValueTrace = { executions: 0, steps: 0 };
  const i = rankQuestions(votes, changed, direct, Infinity, undefined, true);
  assert.equal(rankQuestions(votes, JSON.parse(JSON.stringify(changed)), loaded, Infinity, undefined, true), i);
  assert.deepEqual(direct, loaded);
  assert.ok(loaded.executions > 0);
});

check('At the cap there is no refit, ranking or fifth answer', () => {
  for (const n of [0, 1]) {
    const { paid, rounds } = lists('refit', n);
    assert.equal(paid.length, n);
    if (n) assert.equal(paid[0].value!.feedback!.action, 'cap');
    assert.equal(rounds[n].selected, undefined);
    assert.equal(rounds[n].value, undefined);
  }
  assert.equal(lists('frozen').work.questions, 4);
});

check('Matching forecasts preserve the prior and the entire column sequence', () => {
  const lesson = columns[1];
  function retry(mode: string) {
    return learnWithContrast(evidenceRegistry, lesson.make(), lesson.task,
      { ...arms[mode], variants: gridVariants, assessFinalists: true }, { residual: true }).questioning!.rounds;
  }
  const rounds = retry('refit');
  assert.deepEqual(rounds.map(r => r.selected), retry('frozen').map(r => r.selected));
  assert.ok(rounds.filter(r => r.selected).every(r => r.value?.feedback?.action === 'keep'));
});

const newSession = () => startRecovery(model, arms.refit.recovery)!;
const vote = history.find(r => r.expected)!;
const trace = (): ValueTrace => ({ counts: [vote.observation], forecast: [true], executions: 0, steps: 0 });
check('Missing forecasts, missing history and non-executable policies fail closed', () => {
  assert.throws(() => startRecovery('record', arms.refit.recovery), /learned/);
  assert.throws(() => startRecovery(model, { mode: 'refit', history: [] }), /history/);
  assert.throws(() => newSession().observe(trace(), [], true, true, 500, Infinity), /Incomplete/);
});

check('A contradictory outcome on identical counts explicitly falls back', () => {
  const session = newSession();
  const result = session.observe(trace(), [true], true, true, 25000, Infinity)!;
  assert.equal(result.action, 'unfitted');
  assert.equal(session.value(), 'record');
  assert.ok(!result.replacement);
});

check('Budget stops never install a partial refit', () => {
  for (const [cap, time] of [[1, Infinity], [25000, 0]]) {
    const session = newSession();
    const result = session.observe(trace(), [true], true, true, cap, time)!;
    assert.equal(result.action, 'budget');
    assert.equal(result.stop, time ? 'candidate limit' : 'deadline');
    assert.ok(result.candidates <= cap);
    assert.deepEqual(session.value(), model);
  }
});

check('Two missed forecasts cannot cancel by having the same total', () => {
  const session = startRecovery(model, arms.switch.recovery)!;
  const r = session.observe({ ...trace(), counts: history.slice(0, 2).map(x => x.observation),
    forecast: [true, false] }, [true, false], true, true, 500, Infinity)!;
  assert.equal(r.errors, 2);
  assert.equal(r.action, 'switch');
});

check('Unrelated switch settings use the same predictor and only authorised changes', () => {
  for (const a of [0, 2, 4]) for (const b of [1, 3, 5]) {
    const { asked, trace } = switchTrial(a, b, arms.refit);
    assert.equal(asked.length, new Set(asked).size);
    assert.ok(asked.length > 0 && asked.length <= 4);
    for (const round of trace.rounds) if (round.selected) {
      const mask = Number(round.selected.change);
      assert.equal((mask >> a) & 1, (mask >> b) & 1);
    }
  }
});

check('Reloading the prior restarts the attempt with no memory of another problem', () => {
  assert.equal(JSON.stringify({ model, history }), baseline);
  const prior = JSON.parse(baseline);
  const reloaded = policies({ model: prior.model, trainingExamples: prior.history });
  const lesson = sizes(reg, 1, false);
  const result = learnWithContrast(lesson.registry, lesson.make(), lesson.task,
    { ...reloaded.refit, variants: pointVariants, assessFinalists: true }, { residual: true });
  assert.deepEqual(result.questioning, trial.result.questioning);
});
console.log(passed + ' change of course checks passed');
