/** Withhold the human comparison lesson. Save acquisition before opening the scoring grid. */
import fs from 'node:fs';
import path from 'node:path';
import { executeAcquiredProcedureById, ProcedureLibrary } from '../src/learning/procedureInterpreter';
import { ContrastOptions } from '../src/learning/contrastLesson';
import { ProcedureLibraryFreeze } from '../src/learning/procedureTypes';
import { learnFromViewErrors } from '../src/vision/learning/vl6Contrast';
import { loadViewLibrary, readOnce, viewRegistry } from '../src/vision/learning/vl6ViewChoice';
import {
  changedTriples,
  diagnosticViews,
  Exercise,
  scoreReading,
} from '../src/vision/learning/vl6ViewCurriculum';
import { runVisualCurriculumVl5Demo } from './visual_curriculum_vl5_demo';

function score(library: ProcedureLibrary, selector: string, tasks: Exercise[]) {
  const rows = tasks.map(({ id, input, expected }) => {
    const read = readOnce(input, library, 'learned', selector);
    return { id, expected, ...read, outcome: scoreReading(read, expected) };
  });
  return {
    total: rows.length,
    exact: rows.filter((r) => r.outcome === 'exact').length,
    missing: rows.filter((r) => r.error === 'MISSING_OR_INACTIVE_DEPENDENCY').length,
    rows,
  };
}

function evaluate(snapshot: ProcedureLibraryFreeze, tasks: Exercise[], diagnostics: Exercise[]) {
  const library = loadViewLibrary(snapshot);
  const [helper, selector] = snapshot.procedures.slice(-2);
  if (!selector.dependencyIds.includes(helper.id)) throw new Error('No helper dependency');
  const grid = score(library, selector.id, tasks);
  const probes = score(library, selector.id, diagnostics);
  return { helper, selector, grid, probes };
}

export function runMissingRung(out: string, seedFile?: string, options: ContrastOptions | boolean = {}) {
  fs.mkdirSync(out);
  const save = (name: string, value: unknown) =>
    fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
  const load = (name: string): ProcedureLibraryFreeze => JSON.parse(fs.readFileSync(name, 'utf8'));
  const source = seedFile ?? runVisualCurriculumVl5Demo(path.join(out, 'vl5')).libraryFreezePath;
  const seed = load(source);
  if (seed.procedures.length !== 26 || seed.primitiveFloorVersion !== 'vl5-floor-v1') {
    throw new Error('Supply a VL5 snapshot only');
  }
  const result = learnFromViewErrors(seed, undefined, options);
  save('training.json', { status: result.status, rounds: result.rounds });
  if (result.status !== 'solved') throw new Error('No accepted policy: ' + result.status);
  save('first.json', result.firstSnapshot);
  save('final.json', result.snapshot);

  const tasks = changedTriples(),
    diagnostics = diagnosticViews();
  const first = evaluate(load(path.join(out, 'first.json')), tasks, diagnostics);
  const frozen = load(path.join(out, 'final.json'));
  const final = evaluate(frozen, tasks, diagnostics);
  const restoredLibrary = loadViewLibrary(frozen);
  const helper = final.helper.id,
    selector = final.selector.id;
  restoredLibrary.setLifecycleState(helper, 'disabled');
  const disabled = score(restoredLibrary, selector, tasks);
  restoredLibrary.setLifecycleState(helper, 'active');
  const restored = score(restoredLibrary, selector, tasks);

  // The old point-comparison exercise had ties. Inspect the new predicate
  // on equal and unequal inputs *only* after both programs have been saved.
  const points = (n: number, y: number) => Array.from({ length: n }, (_, x) => ({ x, y }));
  const comparison = { tested: 0, consistent: 0, ties: 0, tiesAccepted: 0 };
  for (let a = 0; a <= 80; a++)
    for (let b = 0; b <= 80; b++) {
      const r = executeAcquiredProcedureById(
        helper,
        { observation: points(a, 0), query: points(b, 1) },
        restoredLibrary,
        viewRegistry,
      );
      comparison.tested++;
      const expected = a <= b;
      if (r.ok && r.value === expected) comparison.consistent++;
      if (a === b) {
        comparison.ties++;
        if (r.ok && r.value) comparison.tiesAccepted++;
      }
    }
  const report = { first, final, disabled, restored, comparison };
  save('evaluation.json', report);
  return { ...report, rounds: result.rounds };
}

if (require.main === module) {
  const option = (key: string) => {
    const i = process.argv.indexOf(key);
    if (i === -1) return;
    if (!process.argv[i + 1] || process.argv[i + 1].startsWith('--')) throw new Error('Missing ' + key);
    return path.resolve(process.argv[i + 1]);
  };
  const out = option('--out-dir') ?? path.resolve('runs', 'missing-rung-' + Date.now());
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const { rounds, first, final, disabled, restored, comparison } = runMissingRung(out, option('--vl5'));
  console.log('Starting with 26 saved procedures. No supplied point-counting exercise.');
  for (const r of rounds) {
    console.log(
      'Round',
      r.iteration + 1,
      '| practice',
      r.teaching,
      '| best unaided',
      r.outcome.initial.topFailedCandidates[0]?.passedCount,
      '| exercise',
      r.outcome.exercise?.rows.length,
      '|',
      r.outcome.helper?.procedure?.prettyBody,
    );
    console.log(' ', r.counterexample ?? 'All generated variants passed.');
  }
  console.log('Final program:', final.selector.prettyBody);
  console.log(
    'One exercise / after counterexamples:',
    first.grid.exact,
    final.grid.exact,
    'of',
    final.grid.total,
  );
  console.log('Helper disabled / restored:', disabled.exact, restored.exact);
  console.log('Diagnostic reads:', final.probes.exact, 'of', final.probes.total);
  console.log('Agreement with <= on two lists, lengths 0..80:', comparison);
  console.log('Saved development evidence in', out);
}
