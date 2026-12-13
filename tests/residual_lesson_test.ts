import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadLessons } from '../scripts/asecn_disagreement';
import { runEvidenceDemo } from '../scripts/visual_curriculum_vl6b_demo';
import { acceptedParent, contrastWork, learnWithContrast } from '../src/learning/contrastLesson';
import { executeAcquiredProcedureById as execute, ProcedureLibrary } from '../src/learning/procedureInterpreter';
import { gridVariants } from '../src/vision/learning/gridVariants';
import { createVisualV5PrimitiveRegistry } from '../src/vision/learning/visualPrimitives';
import { evidenceRegistry } from '../src/vision/learning/vl6ActiveEvidence';

let passed = 0;
function check(name: string, run: () => void) {
  run();
  console.log('PASS', name);
  passed++;
}

// No image, acquired programs, task-specific search, or perturbation generator.
// Only the scorer interprets the three output tokens.
const base = createVisualV5PrimitiveRegistry();
const registry = {
  ...base,
  constants: [...base.constants.filter(c => c.type !== 'str'),
    ...['A', 'B', 'C'].map(value => ({ type: 'str', value }))],
};
const blank = () => new ProcedureLibrary(registry.domainId, registry.floorVersion);
const points = (n: number) => Array.from({ length: n }, (_, x) => ({ x, y: 0 }));
const pair = (a: number, b: number) => ({ observation: points(a), query: points(b) });
const label = (a: number, b: number, code: string) => code[Math.sign(a - b) + 1];

function compare(code: string, residual: boolean, maxCandidates?: number) {
  const library = blank();
  const before = library.exportFreeze();
  const trainingExamples = [];
  for (let a = 1; a <= 4; a++) for (let b = 1; b <= 4; b++) {
    trainingExamples.push({ id: String(trainingExamples.length), ...pair(a, b), expected: label(a, b, code) });
  }
  const result = learnWithContrast(registry, library, {
    lessonId: 'pairs', procedureName: 'choose', idPrefix: 'C',
    params: [{ name: 'a', type: 'list<coord>' }, { name: 'b', type: 'list<coord>' }],
    trainingExamples, targetReturnType: 'str', limits: { maxCandidates },
    evaluateOutput(actual, expected, ok) {
      const exactMatch = ok && actual === expected;
      return { exactMatch, score: Number(exactMatch), summary: '', failureTags: [] };
    },
  }, undefined, { reconsider: true, residual });
  if (!result.accepted) assert.deepEqual(library.exportFreeze(), before);
  return { result, library };
}

const prior = compare('ABC', false).result;
const full = compare('ABC', true).result;
check('An improving but unsuccessful retry supplies the second partition', () => {
  assert.equal(prior.accepted, false);
  assert.equal(prior.second, undefined);
  assert.deepEqual(full.exercise, prior.exercise);
  assert.deepEqual(full.retry?.bestFailureUsing, prior.retry?.bestFailureUsing);
  assert.equal(full.initial.topFailedCandidates[0].passedCount, 6);
  assert.equal(full.retry?.bestFailureUsing?.passedCount, 12);
  assert.equal(full.reconsideration?.survivors.length, 0);
  assert.equal(full.second?.exercise?.rows.length, 10);
  assert.equal(full.second?.exercise?.rows.filter(r => r.passed).length, 6);
  assert.equal(full.reason, 'decomposed');
});

check('All six answer assignments compose a reversed call and execute after reload', () => {
  for (const code of ['ABC', 'ACB', 'BAC', 'BCA', 'CAB', 'CBA']) {
    const { result, library } = compare(code, true);
    const first = result.helper!.procedure!, second = result.second!.helper!.procedure!;
    const parent = acceptedParent(result)!;
    assert.equal(result.second!.retry?.procedure?.validationScope.passedExamples, 16);
    assert.equal(result.second!.exercise?.choice, code[result.exercise?.choice === code[0] ? 2 : 0]);
    assert.deepEqual(second.dependencyIds, [first.id]);
    assert.equal(second.body.kind, 'call_proc');
    if (second.body.kind === 'call_proc')
      assert.deepEqual(second.body.args.map(arg => arg.kind === 'param' && arg.name), ['b', 'a']);
    assert.deepEqual(new Set(parent.dependencyIds), new Set([first.id, second.id]));
    const copy = blank();
    copy.importFreeze(JSON.parse(JSON.stringify(library.exportFreeze())), registry);
    assert.equal(copy.getAllProcedures().length, 3);
    assert.equal(copy.getDormantFailures().length, 0);
    for (let a = 0; a <= 12; a++) for (let b = 0; b <= 12; b++) {
      const answer = execute(parent.id, pair(a, b), copy, registry);
      assert.ok(answer.ok && answer.value === label(a, b, code));
    }
  }
});

check('One allowance across both exercises, with rollback during either new search', () => {
  const spent = contrastWork(prior).candidates;
  for (const extra of [0, 1, full.second!.helper!.candidatesEvaluated + 1]) {
    const { result } = compare('ABC', true, spent + extra);
    assert.equal(contrastWork(result).candidates, spent + extra);
    assert.equal(result.accepted, false);
    assert.equal(acceptedParent(result), undefined);
    assert.equal(result.reason, extra ? 'SEARCH_EXHAUSTED' : 'budget before helper');
  }
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asecn-residual-'));
try {
  const source = process.argv[2] ?? tmp;
  if (source === tmp) runEvidenceDemo(tmp);
  const { marks, reg, columns } = loadLessons(source);
  function glyph(mask: number, maxQuestions?: number) {
    const { make, task } = marks[mask];
    const lib = make();
    const before = lib.exportFreeze();
    const result = learnWithContrast(reg, lib, task, { variants: gridVariants, maxQuestions }, { residual: true });
    if (!result.accepted) assert.deepEqual(lib.exportFreeze(), before);
    return { result, lib };
  }

  check('The retry separates two cases and leaves four that still conflict', () => {
    const { result, lib } = glyph(15);
    assert.equal(result.exercise!.rows.length, 6);
    assert.equal(result.retry!.bestFailureUsing!.passedCount, 9);
    assert.equal(result.reconsideration!.survivors.length, 0);
    const next = result.second!;
    assert.equal(next.exercise?.choice, 'MIRROR_L');
    assert.deepEqual(next.exercise!.rows.map(r => [r.index, r.passed]),
      [[7, true], [8, true], [9, false], [10, false]]);
    assert.equal(contrastWork(result).questions, 2);
    const winner = acceptedParent(result)!;
    const copy = marks[15].make();
    copy.importFreeze(lib.exportFreeze(), reg);
    for (const step of [result, next]) {
      const id = step.helper!.procedure!.id;
      assert.deepEqual(copy.getProcedure(id), step.helper!.procedure);
      assert.ok(winner.dependencyIds.includes(id));
      copy.setLifecycleState(id, 'disabled');
      const { observation, query } = marks[15].task.trainingExamples[0];
      assert.equal(execute(winner.id, { observation, query }, copy, reg).errorCode, 'MISSING_OR_INACTIVE_DEPENDENCY');
      copy.setLifecycleState(id, 'active');
    }
    for (const { observation, query, expected } of marks[15].task.trainingExamples) {
      const out = execute(winner.id, { observation, query }, copy, reg);
      assert.ok(out.ok && out.value === expected);
    }
  });

  check('The second exercise cannot borrow another question', () => {
    const { result } = glyph(14, 1);
    assert.equal(contrastWork(result).questions, 1);
    assert.equal(result.second?.questioning?.stop, 'limit');
    assert.equal(result.second?.questioning?.rounds[0].considered, 0);
  });

  check('Passing earlier paths bypass the second lesson even at a question limit', () => {
    const repaired = glyph(6).result;
    assert.equal(repaired.reason, 'reconsidered');
    assert.equal(repaired.reconsideration?.survivors.length, 2);
    assert.equal(repaired.second, undefined);
    const [direct, fitted] = columns.map(({ make, task }) =>
      learnWithContrast(evidenceRegistry, make(), task, { variants: gridVariants }, { residual: true }));
    assert.equal(direct.reason, 'direct');
    assert.equal(fitted.questioning?.stop, 'limit');
    assert.equal(fitted.reason, 'composed');
    assert.ok(!direct.second && !fitted.second);
  });
  console.log(passed + ' residual lesson checks passed');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
