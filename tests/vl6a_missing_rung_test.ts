import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runMissingRung } from '../scripts/vl6a_missing_rung';
import { learnWithContrast } from '../src/learning/contrastLesson';
import { ProcedureLibraryFreeze } from '../src/learning/procedureTypes';
import { learnFromViewErrors } from '../src/vision/learning/vl6Contrast';
import { loadViewLibrary, viewRegistry } from '../src/vision/learning/vl6ViewChoice';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'asecn-contrast-'));
let passed = 0;
function check(name: string, test: () => void) {
  test();
  console.log('PASS', name);
  passed++;
}

try {
  const index = process.argv.indexOf('--vl5');
  const source = index > 0 ? process.argv[index + 1] : undefined;
  const out = path.join(temp, 'trial');
  const { rounds, first, final, disabled, restored, comparison } = runMissingRung(out, source);
  const seed: ProcedureLibraryFreeze = JSON.parse(
    fs.readFileSync(source ?? path.join(out, 'vl5', 'vl5_procedure_library_freeze.json'), 'utf8'),
  );
  const start = rounds[0].outcome,
    end = rounds[rounds.length - 1].outcome;

  check('The original task stalls and produces a mixed exercise from six rows', () => {
    assert.equal(seed.procedures.length, 26);
    assert.equal(start.initial.status, 'NO_VALID_CANDIDATE');
    assert.equal(start.initial.topFailedCandidates[0].passedCount, 12);
    assert.equal(start.exercise?.rows.length, 6);
    assert.equal(start.exercise?.rows.filter((r) => r.passed).length, 3);
    assert.equal(start.accepted, true);
    assert.equal(first.grid.exact, 160);
  });
  check('Four failed proposals lead to a helper. Extra examples alone still fail.', () => {
    assert.deepEqual(
      rounds.map((r) => r.teaching),
      [15, 16, 17, 18, 19],
    );
    for (const r of rounds.slice(0, -1)) {
      assert.ok(r.counterexample);
      assert.ok(r.counterexample.source < 15);
      assert.notEqual(r.counterexample.predicted, r.counterexample.alternative);
      assert.notEqual(r.counterexample.result, 'exact');
    }
    assert.equal(end.initial.topFailedCandidates[0].passedCount, 14);
    assert.equal(end.reason, 'composed');
    assert.equal(rounds[4].probes?.probes, 30);
    assert.equal(rounds[4].counterexample, undefined);
  });
  check('Reloaded selectors have the same body. The helper changed and recovered 32 reads.', () => {
    assert.deepEqual(first.selector.body, final.selector.body);
    assert.notDeepEqual(first.helper.body, final.helper.body);
    assert.ok(final.selector.dependencyIds.includes(final.helper.id));
    assert.equal(final.grid.exact, 192);
    assert.equal(final.probes.total, 7);
    assert.equal(final.probes.exact, 2);
    assert.equal(comparison.consistent, 6561);
    assert.equal(comparison.tiesAccepted, 81);
  });
  check('Missing dependency stops execution and restoration recovers exact strings', () => {
    assert.equal(disabled.exact, 0);
    assert.equal(disabled.missing, 192);
    assert.deepEqual(restored.rows, final.grid.rows);
  });
  check('Exhausting the revision allowance leaves the first counterexample unresolved', () => {
    const result = learnFromViewErrors(seed, 0);
    assert.equal(result.status, 'limit');
    assert.equal(result.rounds.length, 1);
    assert.ok(result.rounds[0].counterexample);
  });

  // Same observation both times. The two desired outputs can be compatible or contradictory.
  function tiny(second: string, maxCandidates: number) {
    const library = loadViewLibrary(seed);
    const before = library.exportFreeze();
    const result = learnWithContrast(viewRegistry, library, {
      lessonId: 'tiny',
      procedureName: 'choose',
      idPrefix: 'CHECK',
      params: [
        { name: 'a', type: 'list<coord>' },
        { name: 'b', type: 'list<coord>' },
      ],
      targetReturnType: 'view',
      limits: { maxCandidates },
      trainingExamples: ['keep', second].map((expected, i) => ({
        id: String(i),
        observation: [{ x: 0, y: 0 }],
        query: [],
        expected,
      })),
      evaluateOutput(actual, expected, ok) {
        const exactMatch = ok && actual === expected;
        return { exactMatch, score: Number(exactMatch), failureTags: [], summary: '' };
      },
    });
    if (!result.accepted) assert.deepEqual(library.exportFreeze(), before);
    return { result, size: library.getAllProcedures().length };
  }
  check('A direct solution needs no helper', () => {
    const { size, result } = tiny('keep', 5000);
    assert.equal(result.reason, 'direct');
    assert.equal(result.exercise, undefined);
    assert.equal(size, 27);
  });
  check('Identical evidence and incompatible answers leave the library intact', () => {
    const { size, result } = tiny('invert', 5000);
    assert.equal(result.accepted, false);
    assert.equal(result.helper?.status, 'NO_VALID_CANDIDATE');
    assert.equal(size, 26);
  });
  check('A search budget stop cannot trigger a second lesson', () => {
    const { result } = tiny('invert', 1);
    assert.equal(result.initial.status, 'SEARCH_EXHAUSTED');
    assert.equal(result.exercise, undefined);
    assert.equal(result.accepted, false);
  });
  console.log(passed + '/8 missing-rung checks passed');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
