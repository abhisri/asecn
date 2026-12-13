/** Fit on old paid questions only. The separate scorer can be run after
 * the attempts have been saved. No logical feasibility labels enter here. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { learnPairs, pairExamples, PairExample, Token } from '../src/learning/cooccurrence';
import { QuestionTrace } from '../src/learning/disagreement';
import { fit, policies } from './asecn_change_course';
import { practice } from './asecn_question_value';

const save = (out: string, name: string, data: unknown) =>
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const read = (out: string, name: string) => JSON.parse(fs.readFileSync(path.join(out, name + '.json'), 'utf8'));

export function records(trace: QuestionTrace): Token[][] {
  return trace.rounds.flatMap(({ selected, value }) => {
    if (!selected) return [];
    if (!value?.counts || value.counts.length !== selected.votes.length) throw Error('Missing paid votes');
    return [selected.votes.map((v): Token => [v, v !== selected.answer])];
  });
}

const unordered = (e: PairExample) => [e.id.slice(0, 2), e.id.slice(2)].sort().join('/');
export function train(groups: Token[][]) {
  const examples = pairExamples(groups);
  const full = learnPairs(examples);
  // These folds test interpolation. Withholding happens after constructing
  // the examples, so it is different from having fewer paid questions.
  const folds = [...new Set(examples.map(unordered))].map(id => ({
    id, ...learnPairs(examples.filter(e => unordered(e) !== id)),
  }));
  const prefixes = groups.slice(1).map((_, i) => learnPairs(pairExamples(groups.slice(0, i + 1))));
  // A different co-occurrence history with the same token frequencies.
  const code: Record<string, Token> = {
    '00': [false, false], '01': [false, true], '10': [true, true], '11': [true, false],
  };
  const changed = groups.map(bag => bag.map(t => code[t.map(Number).join('')]));
  const histogram = (gs: Token[][]) => gs.flat().map(t => t.map(Number).join('')).sort();
  assert.deepEqual(histogram(groups), histogram(changed));
  return { groups, full, folds, prefixes, changed, control: learnPairs(pairExamples(changed)) };
}

export function arms(prior: Parameters<typeof policies>[0], study: ReturnType<typeof train>) {
  const { ordinary, frozen, switch: after } = policies(prior);
  const { model, trainingExamples } = study.full;
  if (!model) throw Error('No learned pair model. Inspect training before transfer.');
  const support = trainingExamples.filter(e => e.expected).map(e => e.id);
  return {
    ordinary, frozen, switch: after,
    lookup: { ...frozen, check: { support } },
    learned: { ...frozen, check: { model } },
  };
}

if (require.main === module) {
  const [stage, source, out] = process.argv.slice(2);
  if (!source || !out) throw Error('Supply stage, full VL6b directory and output path');
  if (stage === 'train') {
    fs.mkdirSync(out);
    const { earlier, learned: { model, trainingExamples } } = practice(source);
    const groups = records(earlier.result.questioning!);
    const study = train(groups);
    save(out, 'prior', { model, trainingExamples });
    save(out, 'study', study);
    if (study.full.model) save(out, 'pair-model', study.full.model);
    for (const s of [study.full, ...study.prefixes, study.control])
      console.log(s.fit.status, s.fit.candidatesEvaluated, s.fit.procedure?.prettyBody);
  } else if (stage === 'fit') {
    fit(source, out, arms(read(out, 'prior'), read(out, 'study')));
  } else throw Error('Unknown stage');
}
