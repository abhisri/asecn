/** Offline only. Both answers are available to the evaluator, never to
 * the induction or selection code. Read the saved fits before grading. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pairReader, PairExample, PairPolicy, Token } from '../src/learning/cooccurrence';
import { gradeSwitches } from './asecn_change_course';
import type { train } from './asecn_forecast';
import { score } from './asecn_question_value';

function matches(group: Token[], answer: boolean) {
  return group.every(([vote, lost]) => (vote !== answer) === lost);
}

function classify(policy: PairPolicy) {
  const read = pairReader(policy), work = { comparisons: 0, steps: 0 };
  return (records: Token[]) => {
    const ok = read(records, work, Infinity);
    if (typeof ok !== 'boolean') throw Error(ok);
    return ok;
  };
}

export function exhaustive(policy: PairPolicy, width = 8) {
  const check = classify(policy);
  const counts = [];
  for (let n = 1; n <= width; n++) {
    let possible = 0, impossible = 0, falseWarnings = 0, misses = 0, wrongButAllowed = 0;
    for (let k = 0; k < 4 ** n; k++) {
      const group: Token[] = Array.from({ length: n }, (_, i) => [
        !!(k & (1 << (2 * i))), !!(k & (2 << (2 * i))),
      ]);
      const ok = check(group);
      const yes = matches(group, true), no = matches(group, false);
      if (yes || no) {
        possible++;
        if (!ok) falseWarnings++;
        // Each coherent vector is wrong under the opposite outcome.
        if (ok && yes !== no) wrongButAllowed++;
      } else {
        impossible++;
        if (ok) misses++;
      }
    }
    counts.push({ n, possible, impossible, falseWarnings, misses, wrongButAllowed });
  }
  return counts;
}

export function interpolate(study: ReturnType<typeof train>) {
  const scorePairs = (data: ReturnType<typeof train>['full'], test: readonly PairExample[]) => {
    const support = data.trainingExamples.filter(t => t.expected).map(t => t.id);
    const lookup = classify({ support });
    const learned = data.model && classify({ model: data.model });
    return test.map(({ id, observation, expected }) => {
      const pair: Token[] = [[!!observation[0], !!observation[1]], [!!observation[2], !!observation[3]]];
      return { id, expected, lookup: lookup(pair), learned: learned?.(pair) };
    });
  };
  const all = study.full.trainingExamples;
  const folds = study.folds.map(fold => scorePairs(fold,
    all.filter(e => !fold.trainingExamples.some(t => t.id === e.id))));
  return { folds, prefixes: study.prefixes.map(p => scorePairs(p, all)),
    control: scorePairs(study.control, study.control.trainingExamples) };
}

if (require.main === module) {
  const [source, out] = process.argv.slice(2);
  for (const name of ['study', 'fits', 'switches']) assert.ok(fs.existsSync(path.join(out, name + '.json')));
  score(source, out);
  gradeSwitches(out);
  const study: ReturnType<typeof train> = JSON.parse(fs.readFileSync(path.join(out, 'study.json'), 'utf8'));
  assert.ok(study.full.model);
  const tests = interpolate(study);
  const counts = exhaustive({ model: study.full.model });
  const lookup = exhaustive({ support: study.full.trainingExamples.filter(e => e.expected).map(e => e.id) });
  console.table(counts);
  for (const mode of ['lookup', 'learned'] as const) {
    const held = tests.folds.flat();
    console.log(mode, 'omitted pairs', held.filter(r => r[mode] === r.expected).length, '/', held.length);
  }
  fs.writeFileSync(path.join(out, 'evaluation.json'), JSON.stringify({ counts, lookup, ...tests }, null, 2) + '\n',
    { flag: 'wx' });
}
