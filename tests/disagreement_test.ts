import assert from 'node:assert/strict';
import { acceptedParent, contrastWork, learnWithContrast } from '../src/learning/contrastLesson';
import { questionPredicate, QuestionPolicy } from '../src/learning/disagreement';
import { ProcedureLibrary } from '../src/learning/procedureInterpreter';
import { LessonSynthesisRequest } from '../src/learning/procedureLearner';
import { BoundsRecord as Box } from '../src/vision/learning/visualPrimitives';
import { gridVariants } from '../src/vision/learning/gridVariants';
import { evidenceRegistry as registry } from '../src/vision/learning/vl6ActiveEvidence';

let count = 0;
function check(name: string, run: () => void) {
  run();
  count++;
  console.log('PASS', name);
}
const a = { minX: 0, maxX: 2, minY: 0, maxY: 3 },
  b = { minX: 3, maxX: 13, minY: 0, maxY: 3 };
const lesson: LessonSynthesisRequest<Box | null, Box, string> = {
  lessonId: 'generic',
  procedureName: 'choose',
  idPrefix: 'TEST',
  params: [
    { name: 'observed', type: 'option<bounds>' },
    { name: 'box', type: 'option<bounds>' },
  ],
  targetReturnType: 'column',
  trainingExamples: [3, 4].flatMap((maxY) => [
    { id: 'a' + maxY, observation: { ...a, maxY }, query: { ...b, maxY }, expected: 'left' },
    {
      id: 'b' + maxY,
      observation: { ...a, minX: 11, maxX: 13, maxY },
      query: { ...b, minX: 0, maxX: 10, maxY },
      expected: 'right',
    },
  ]),
  evaluateOutput(actual, expected, ok) {
    const exactMatch = ok && actual === expected;
    return { exactMatch, score: Number(exactMatch), failureTags: [], summary: '' };
  },
};
type Policy = QuestionPolicy<Box | null, Box>;
function run(policy?: Policy, task = lesson) {
  const lib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  const before = lib.exportFreeze();
  const result = learnWithContrast(registry, lib, task, policy);
  if (!result.accepted) assert.deepEqual(lib.exportFreeze(), before);
  return { lib, result };
}
check('Translate and magnify both inclusive rectangles together', () => {
  const [right, down, zoom] = gridVariants([{ observation: a, query: b }]);
  assert.equal(right.input.query.minX, 4);
  assert.equal(down.input.observation.maxY, 4);
  assert.deepEqual(zoom.input.observation, { minX: 0, maxX: 5, minY: 0, maxY: 7 });
  assert.equal(zoom.input.query.minX, 6);
  assert.equal(zoom.input.query.maxX, 27);
});
check('Replicate raster cells without inventing a background for mixed borders', () => {
  const image = { width: 2, height: 1, pixels: new Uint8Array([7, 42]) };
  const [first] = gridVariants([{ observation: image, query: null }]);
  assert.deepEqual([...first.input.observation.pixels], [7, 7, 42, 42, 7, 7, 42, 42]);
  assert.equal(first.input.query, null);
  assert.deepEqual([...image.pixels], [7, 42]);
});
check('The original controller keeps its trace shape and direct solutions bypass proposals', () => {
  const old = run().result;
  assert.equal(old.reason, 'composed');
  assert.ok(!('questioning' in old));
  assert.ok(old.helper!.alternatives.every((a) => !('body' in a)));
  const direct = run(
    {
      variants() {
        throw Error('unexpected proposal');
      },
    },
    { ...lesson, trainingExamples: lesson.trainingExamples.slice(0, 1) },
  );
  assert.equal(direct.result.reason, 'direct');
});
check('Only inputs reach the proposer. Selection separates predictions, never grades by majority', () => {
  const { result, lib } = run({
    maxQuestions: 2,
    variants(rows) {
      for (const row of rows) assert.deepEqual(Object.keys(row).sort(), ['observation', 'query']);
      return gridVariants(rows);
    },
  });
  assert.equal(result.reason, 'composed');
  const q = result.questioning!;
  assert.equal(q.stop, 'limit');
  assert.equal(q.rounds.length, 3);
  const [first, second] = q.rounds;
  assert.equal(first.selected!.votes.filter(Boolean).length, 1);
  assert.equal(first.selected!.answer, true);
  assert.equal(second.selected!.votes.filter(Boolean).length, 2);
  assert.equal(second.selected!.answer, false);
  assert.equal(lib.getAllProcedures().length, 2);
  assert.equal(result.helper!.procedure!.validationScope.totalExamples, 6);
  assert.match(result.helper!.procedure!.validationScope.notes!, /inherited/);
  assert.equal(result.retry!.procedure!.dependencyIds[0], result.helper!.procedure!.id);
});
check('First-in-order comparison uses no predictions and spends the same two labels', () => {
  const q = run({ variants: gridVariants, selection: 'first', maxQuestions: 2 }).result.questioning!;
  assert.equal(q.rounds.filter((r) => r.selected).length, 2);
  assert.equal(
    q.rounds.reduce((n, r) => n + r.voteExecutions, 0),
    0,
  );
});
check('Skip repeats, incomplete predictions and unanimous proposals', () => {
  const q = run({
    *variants(rows) {
      yield { source: 0, change: 'same', input: rows[0] };
      yield { source: 0, change: 'no bound', input: { observation: null, query: b } };
      yield {
        source: 0,
        change: 'vertical',
        input: { observation: { ...a, minY: 1, maxY: 4 }, query: { ...b, minY: 1, maxY: 4 } },
      };
    },
  }).result.questioning!;
  assert.equal(q.stop, 'no disagreement');
  assert.equal(q.rounds[0].considered, 2);
  assert.equal(q.rounds[0].excluded, 1);
  assert.equal(q.rounds[0].selected, undefined);
});
check('Validate bounds and leave the original library untouched on exhaustion', () => {
  assert.throws(() => run({ variants: gridVariants, maxQuestions: -1 }), RangeError);
  assert.throws(
    () =>
      run({
        *variants(rows) {
          yield { source: 9, change: 'bad', input: rows[0] };
        },
      }),
    RangeError,
  );
  const base = run().result;
  const budget = base.initial.candidatesEvaluated + base.helper!.candidatesEvaluated + 1;
  const { result } = run({ variants: gridVariants }, { ...lesson, limits: { maxCandidates: budget } });
  assert.equal(result.accepted, false);
  assert.equal(result.questioning!.rounds.length, 2);
  assert.equal(
    result.questioning!.rounds.reduce((s, r) => s + r.candidates, result.initial.candidatesEvaluated),
    budget,
  );
});
const assess = { variants: gridVariants, assessFinalists: true };
check('A passing parent retains the four-answer warning and its label-free witness', () => {
  const before = run({ variants: gridVariants }).result;
  const { result, lib } = run(assess);
  const q = result.questioning!;
  const last = q.rounds[4];
  assert.equal(q.stop, 'limit');
  assert.equal(q.rounds.length, 5);
  assert.deepEqual(q.rounds.slice(0, 4), before.questioning!.rounds.slice(0, 4));
  assert.deepEqual(last.programs, before.questioning!.rounds[4].programs);
  assert.equal(last.selected, undefined);
  assert.equal(last.considered, 80);
  assert.equal(last.voteExecutions, 320);
  assert.equal(last.voteSteps, 1600);
  assert.deepEqual(contrastWork(result), { ...contrastWork(before), votes: contrastWork(before).votes + 320 });
  assert.deepEqual(q.assessment, {
    atLimit: true, proposals: 84, splits: 17, status: 'UNRESOLVED_CAP_REACHED',
    witness: { source: 0, change: JSON.stringify({ dx: 4, dy: 0, scale: 1 }), votes: [false, true, true, true] },
  });
  assert.ok(result.accepted);
  assert.equal(result.provisional, 'UNRESOLVED_CAP_REACHED');
  assert.deepEqual(acceptedParent(result)!.body, acceptedParent(before)!.body);
  const copy = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  copy.importFreeze(JSON.parse(JSON.stringify(lib.exportFreeze())), registry);
  for (const proc of [result.helper!.procedure!, acceptedParent(result)!]) {
    assert.equal(proc.validationScope.provisional, result.provisional);
    assert.deepEqual(copy.getProcedure(proc.id), proc);
  }
});
check('The last scan never reads a label or invokes the scorer', () => {
  let scans = 0;
  const lib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  const { trace } = questionPredicate(registry, lib, {
    ...lesson, targetReturnType: 'bool',
    trainingExamples: lesson.trainingExamples.map(row => ({
      ...row, get expected() {
        assert.ok(scans < 5);
        return row.expected === 'left';
      },
    })),
    evaluateOutput(actual, expected, ok) {
      assert.ok(scans < 5);
      const exactMatch = ok && actual === expected;
      return { exactMatch, score: Number(exactMatch), failureTags: [], summary: '' };
    },
  }, {
    assessFinalists: true,
    variants(rows) {
      scans++;
      for (const row of rows) assert.deepEqual(Object.keys(row).sort(), ['observation', 'query']);
      return gridVariants(rows);
    },
  }, Date.now() + 15000);
  assert.equal(scans, 5);
  assert.equal(trace.assessment?.splits, 17);
});
check('Four answers can also end with agreement on the unused pool', () => {
  // Deliberately selected development control, shifting the entire lesson.
  const down = (box: Box) => ({ ...box, minY: box.minY + 11, maxY: box.maxY + 11 });
  const shifted = { ...lesson, trainingExamples: lesson.trainingExamples.map(row => ({
    ...row, observation: down(row.observation!), query: down(row.query),
  })) };
  const three = run({ ...assess, maxQuestions: 3 }, shifted).result;
  const four = run(assess, shifted).result;
  assert.equal(three.questioning!.assessment!.splits, 12);
  assert.deepEqual(three.questioning!.rounds.slice(0, 3), four.questioning!.rounds.slice(0, 3));
  assert.equal(four.questioning!.stop, 'limit');
  assert.equal(contrastWork(four).questions, 4);
  assert.equal(four.questioning!.rounds[4].considered, 80);
  assert.deepEqual(four.questioning!.assessment,
    { atLimit: true, proposals: 84, splits: 0, status: 'AGREEMENT_ON_TESTED' });
  assert.ok(four.accepted);
  assert.equal(four.provisional, undefined);
});
check('Repeated inputs, partial scans and missing votes cannot establish agreement', () => {
  const probe = (policy: Policy) => {
    const { result } = run({ ...policy, assessFinalists: true, maxQuestions: 0 });
    assert.equal(contrastWork(result).questions, 0);
    assert.equal(result.provisional, 'INCOMPLETE');
    return result.questioning!.assessment!.incomplete;
  };
  assert.equal(probe({ *variants(rows) { yield { source: 0, change: 'same', input: rows[0] }; } }),
    'no unused inputs');
  assert.equal(probe({ *variants() {
    yield { source: 0, change: 'absent', input: { observation: null, query: b } };
  } }), 'missing vote');
  assert.equal(probe({ maxProposals: 1, *variants(rows) {
    yield { source: 0, change: 'same', input: rows[0] };
    throw Error('read past proposal limit');
  } }), 'proposal limit');
  const partial = run({ ...assess, maxProposals: 1, maxQuestions: 0 }).result.questioning!.assessment!;
  assert.equal(partial.status, 'UNRESOLVED_CAP_REACHED');
  assert.equal(partial.incomplete, 'proposal limit');
  assert.equal(partial.splits, 1);
});
check('A hard execution stop ends the diagnostic and rolls back before the parent retry', () => {
  const executionBudget = { maxSteps: 100, maxCollectionItems: 256, maxCallDepth: 4 };
  const { result } = run({ ...assess, maxQuestions: 0, *variants(rows) {
    executionBudget.maxSteps = 0;
    yield gridVariants(rows).next().value!;
    throw Error('continued after hard stop');
  } }, { ...lesson, limits: { executionBudget } });
  assert.equal(result.questioning!.stop, 'budget');
  assert.equal(result.questioning!.rounds[0].voteExecutions, 1);
  assert.equal(result.questioning!.assessment!.incomplete, 'execution limit');
  assert.equal(result.questioning!.assessment!.status, 'INCOMPLETE');
  assert.equal(result.retry, undefined);
  assert.equal(result.accepted, false);
});
check('No votes after using the last search candidate', () => {
  const prior = run({ ...assess, maxQuestions: 0 }).result;
  const maxCandidates = prior.initial.candidatesEvaluated + prior.helper!.candidatesEvaluated;
  const { result } = run({ ...assess, maxQuestions: 0 }, { ...lesson, limits: { maxCandidates } });
  assert.equal(result.questioning!.assessment!.incomplete, 'candidate limit');
  assert.equal(contrastWork(result).votes, 0);
  assert.equal(result.retry, undefined);
  assert.equal(result.accepted, false);
});
check('An expired deadline cannot authorize further votes or fitting', () => {
  const clock = Date.now;
  try {
    const { result } = run({ ...assess, maxQuestions: 0, *variants(rows) {
      Date.now = () => Number.MAX_SAFE_INTEGER;
      yield gridVariants(rows).next().value!;
    } });
    assert.equal(result.questioning!.assessment!.incomplete, 'deadline');
    assert.equal(result.questioning!.rounds[0].voteExecutions, 0);
    assert.equal(result.accepted, false);
    assert.equal(result.retry, undefined);
  } finally {
    Date.now = clock;
  }
});
console.log(count + ' disagreement checks passed');
