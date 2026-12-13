import assert from 'node:assert/strict';
import { loadLessons } from '../scripts/asecn_disagreement';
import { acceptedParent, contrastWork, learnWithContrast } from '../src/learning/contrastLesson';
import { QuestionPolicy } from '../src/learning/disagreement';
import { executeAcquiredProcedureById as execute, ProcedureLibrary } from '../src/learning/procedureInterpreter';
import { learnQuestionPreference, QuestionPreference } from '../src/learning/questionMemory';
import { gridVariants } from '../src/vision/learning/gridVariants';
import { BoundsRecord as Box } from '../src/vision/learning/visualPrimitives';
import { evidenceRegistry as registry } from '../src/vision/learning/vl6ActiveEvidence';

const source = process.argv[2];
if (!source) throw Error('Supply a full VL6b run directory');
const { columns } = loadLessons(source);
const { make, task } = columns[1];
type Policy = QuestionPolicy<Box | null, Box>;
let count = 0;
function check(name: string, test: () => void) {
  test();
  console.log('PASS', name);
  count++;
}

function run(policy: Partial<Policy> = {}) {
  const lib = make();
  const original = lib.exportFreeze();
  const result = learnWithContrast(registry, lib, task, {
    variants: gridVariants, assessFinalists: true, ...policy,
  }, { residual: true });
  if (!result.accepted) assert.deepEqual(lib.exportFreeze(), original);
  const q = result.questioning!;
  return { result, lib, q, work: contrastWork(result), choices: q.rounds.flatMap(r => r.selected ? [r.selected] : []) };
}

const before = run();
const recorded = run({ recordSplits: true });
const assessment = recorded.q.assessment!;
const training = learnQuestionPreference(registry, task.params, assessment);
assert.ok(training.preference);
const saved: QuestionPreference = JSON.parse(JSON.stringify(training.preference));
check('Recording adds no queries or votes and keeps target answers out of the next lesson', () => {
  assert.equal(before.q.assessment!.observations, undefined);
  assert.deepEqual(recorded.choices, before.choices);
  assert.deepEqual(recorded.work, before.work);
  assert.equal(assessment.observations!.length, 80);
  for (const row of assessment.observations!) {
    assert.deepEqual(Object.keys(row).sort(), ['input', 'provisional', 'split']);
    assert.deepEqual(Object.keys(row.input).sort(), ['observation', 'query']);
  }
  assert.equal(assessment.observations!.filter(r => r.split).length, 17);
});
check('Incomplete, absent and settled evidence cannot create a preference', () => {
  for (const example of [undefined, before.q.assessment, { ...assessment, incomplete: 'deadline' as const },
    { ...assessment, status: 'AGREEMENT_ON_TESTED' as const }, { ...assessment, observations: [] }]) {
    assert.equal(learnQuestionPreference(registry, task.params, example).stop, 'no evidence');
  }
});
check('Partition only after a failed direct fit and verify the full conditional', () => {
  assert.equal(training.stop, 'partitioned');
  assert.equal(training.fits[0].status, 'NO_VALID_CANDIDATE');
  assert.deepEqual(training.fits.slice(1).map(f => f.procedure!.validationScope.passedExamples), [80, 39, 41]);
  assert.equal(training.verification.executions, 80);
  assert.equal(saved.body.kind, 'if');
  assert.deepEqual(Object.keys(saved).sort(), ['body', 'domainId', 'floorVersion', 'params']);
});
check('A directly expressible split skips decomposition', () => {
  const observations = assessment.observations!.map(row => ({
    ...row, split: (row.input.observation as Box).minX === 0,
  }));
  const fit = learnQuestionPreference(registry, task.params, {
    ...assessment, observations, splits: observations.filter(r => r.split).length,
  });
  assert.equal(fit.stop, 'direct');
  assert.equal(fit.fits.length, 1);
  assert.equal(fit.verification.executions, observations.length);
});
check('Removal and restoration change the actual first question and shifted prediction', () => {
  const active = run({ opener: training.preference });
  const off = run();
  const back = run({ opener: saved });
  assert.deepEqual(back.choices, active.choices);
  assert.deepEqual(off.choices, before.choices);
  assert.deepEqual([active, off, back].map(t => t.work.questions), [3, 4, 3]);
  assert.deepEqual(active.choices[0].votes, [false, false, false, false]);
  assert.equal(active.choices[0].answer, true);
  assert.equal(active.q.assessment!.status, 'AGREEMENT_ON_TESTED');
  assert.equal(active.q.rounds[0].opening!.executions, active.work.preferenceExecutions);
  assert.ok(active.q.rounds.slice(1).every(r => !r.opening));
  const predictions = [active, off, back].map(({ result, lib }) => {
    const copy = new ProcedureLibrary(registry.domainId, registry.floorVersion);
    copy.importFreeze(lib.exportFreeze(), registry);
    assert.equal(copy.getAllProcedures().length, make().getAllProcedures().length + 2);
    const shift = (b: Box) => ({ ...b, minX: b.minX + 23, maxX: b.maxX + 23 });
    const { observation, query } = task.trainingExamples[0];
    return execute(acceptedParent(result)!.id, { observation: shift(observation!), query: shift(query) }, copy, registry).value;
  });
  assert.deepEqual(predictions, ['left', 'right', 'left']);
});
check('A missing nomination falls back and incompatible preferences are skipped', () => {
  const miss = run({ opener: { source: 0, change: 'absent' } });
  assert.equal(miss.q.rounds[0].opening!.used, false);
  assert.deepEqual(miss.choices, before.choices);
  for (const opener of [{ ...saved, floorVersion: 'other' }, { ...saved, params: [] },
    { ...saved, body: { kind: 'call_proc' as const, procId: 'unknown', type: 'bool', args: [] } }]) {
    assert.deepEqual(run({ opener }).q, before.q);
  }
});
check('A preference cannot spend an answer at a zero limit or inspect repeated inputs', () => {
  const capped = run({ opener: saved, maxQuestions: 0 });
  assert.equal(capped.work.questions, 0);
  assert.equal(capped.q.rounds[0].opening, undefined);
  const once = run({ opener: saved, maxQuestions: 1, *variants(rows) {
    yield { source: 0, change: 'repeat', input: rows[0] };
    yield* gridVariants(rows);
  } });
  assert.equal(once.work.questions, 1);
  assert.equal(once.q.rounds[0].opening!.executions, once.q.rounds[0].considered);
  assert.equal(once.q.rounds[1].opening, undefined);
});
console.log(count + ' question memory checks passed');
