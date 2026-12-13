import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadLessons } from '../scripts/asecn_disagreement';
import { runEvidenceDemo } from '../scripts/visual_curriculum_vl6b_demo';
import { learnWithContrast } from '../src/learning/contrastLesson';
import { executeAcquiredProcedureById as execute, extractDependencies } from '../src/learning/procedureInterpreter';
import { gridVariants } from '../src/vision/learning/gridVariants';
import { evidenceRegistry } from '../src/vision/learning/vl6ActiveEvidence';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asecn-reconsider-'));
let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  console.log('PASS', name);
  passed++;
}
try {
  const source = process.argv[2] ?? tmp;
  if (source === tmp) runEvidenceDemo(tmp);
  const { marks, columns, reg } = loadLessons(source);
  const policy = { variants: gridVariants };

  function mark(mask: number, reconsider = true, maxCandidates?: number) {
    const { task, make } = marks[mask];
    const lib = make();
    const before = lib.exportFreeze();
    const result = learnWithContrast(reg, lib, { ...task, limits: { maxCandidates } }, policy, { reconsider });
    if (!result.accepted) assert.deepEqual(lib.exportFreeze(), before);
    return { lib, result };
  }
  const { lib, result } = mark(6);
  const sweep = result.reconsideration!;
  const parent = sweep.procedure!;
  const helperId = result.helper!.procedure!.id;

  check('Only failed retries trigger substitution, preserving search and questions', () => {
    const baseline = mark(6, false).result;
    assert.equal(baseline.reason, 'NO_VALID_CANDIDATE');
    assert.ok(!('reconsideration' in baseline));
    assert.deepEqual(baseline.questioning, result.questioning);
    assert.deepEqual(baseline.retry!.topFailedCandidates, result.retry!.topFailedCandidates);
    assert.equal(result.reason, 'reconsidered');
    assert.equal(result.retry!.status, 'NO_VALID_CANDIDATE');
    assert.deepEqual(parent.body, result.retry!.bestFailureUsing!.body);
  });
  check('All four bindings tested, including the two after the first repair', () => {
    assert.equal(sweep.stop, 'complete');
    assert.equal(sweep.candidates, 4);
    assert.equal(sweep.executions, 44);
    assert.ok(sweep.steps > 0);
    assert.deepEqual(sweep.survivors.map(x => x.index), [1, 3]);
    assert.deepEqual(sweep.trials.map(t => t.repaired), [[], [4], [], [4]]);
    assert.ok(sweep.trials.every(t => !t.errors.length && !t.regressed.length));
    assert.ok(sweep.trials.every(t => t.callsOn.includes(4) && !t.callsOn.includes(9)));
    assert.equal(parent.acquisitionMeta.executionsUsed, result.retry!.executionsUsed + 44);
  });
  check('Reload the fixed parent and every executable repair, with correct dependencies', () => {
    const copy = marks[6].make();
    copy.importFreeze(JSON.parse(JSON.stringify(lib.exportFreeze())), reg);
    assert.deepEqual(copy.getProcedure(helperId), sweep.survivors[0].helper);
    assert.deepEqual(extractDependencies(parent.body), parent.dependencyIds);
    assert.ok(parent.dependencyIds.includes(helperId));
    assert.equal(parent.validationScope.passedExamples, 11);
    for (const { helper } of sweep.survivors) {
      assert.deepEqual(extractDependencies(helper.body), helper.dependencyIds);
      copy.addProcedure(helper, reg);
      for (const { observation, query, expected } of marks[6].task.trainingExamples) {
        const r = execute(parent.id, { observation, query }, copy, reg);
        assert.ok(r.ok && r.value === expected);
      }
    }
  });
  check('A partial sweep cannot publish even a perfect repair', () => {
    const questions = result.questioning!.rounds.reduce((n, r) => n + r.candidates, 0);
    const used = result.initial.candidatesEvaluated + questions + result.retry!.candidatesEvaluated;
    const limited = mark(6, true, used + 2).result;
    assert.equal(limited.reason, 'SEARCH_EXHAUSTED');
    assert.equal(limited.reconsideration?.survivors.length, 1);
    assert.equal(limited.reconsideration?.executions, 22);
    assert.equal(limited.accepted, false);
    assert.equal(limited.reconsideration?.procedure, undefined);
  });
  check('No complete repair leaves the original library unchanged', () => {
    const failed = mark(15).result;
    assert.equal(failed.accepted, false);
    assert.equal(failed.reconsideration?.trials.length, 4);
    assert.equal(failed.reconsideration?.survivors.length, 0);
  });
  check('Direct solutions and successful retries bypass the sweep even at the question limit', () => {
    const [full, removed] = columns.map(({ task, make }) =>
      learnWithContrast(evidenceRegistry, make(), task, policy, { reconsider: true }));
    assert.equal(full.reason, 'direct');
    assert.equal(removed.reason, 'composed');
    assert.equal(removed.questioning?.stop, 'limit');
    assert.ok(!full.reconsideration && !removed.reconsideration);
  });
  console.log(passed + ' reconsideration checks passed');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
