/** Reproduce the earlier prior, fit each policy in isolation, then score
 * saved attempts. Only the domain's generator knows which changes are valid. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_MAX_QUESTIONS, QuestionPolicy, questionPredicate, Variant } from '../src/learning/disagreement';
import { executeAcquiredProcedureById as execute, ProcedureLibrary } from '../src/learning/procedureInterpreter';
import { DEFAULT_SYNTHESIS_LIMITS, LessonSynthesisRequest } from '../src/learning/procedureLearner';
import { PredictionRequest, PrimitiveRegistry } from '../src/learning/procedureTypes';
import { gridVariants } from '../src/vision/learning/gridVariants';
import { evidenceRegistry } from '../src/vision/learning/vl6ActiveEvidence';
import { loadLessons } from './asecn_disagreement';
import { attempt, pointVariants, practice, score, sizes } from './asecn_question_value';

const save = (out: string, name: string, data: unknown) =>
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const read = (out: string, name: string) => JSON.parse(fs.readFileSync(path.join(out, name + '.json'), 'utf8'));

type Prior = Pick<ReturnType<typeof practice>['learned'], 'model' | 'trainingExamples'>;
type Settings = Pick<QuestionPolicy<unknown, unknown>, 'value' | 'recovery' | 'check'>;
export function policies({ model, trainingExamples }: Prior): Record<string, Settings> {
  assert.ok(model);
  return {
    ordinary: { value: 'record' },
    frozen: { value: model },
    switch: { value: model, recovery: { mode: 'switch' } },
    refit: { value: model, recovery: { mode: 'refit', history: trainingExamples } },
  };
}

// Six input projections and equality. The same operations, teaching settings
// and candidate order apply for every pair of switches.
const switches: PrimitiveRegistry = {
  domainId: 'switches', floorVersion: '1',
  operations: [
    ...Array.from({ length: 6 }, (_, i) => ({
      op: 'bit' + i, family: 'input_access' as const, argTypes: ['setting'], returnType: 'num',
      description: 'Read one switch', execute: ([x]: readonly unknown[]) => ((x as number) >> i) & 1,
    })),
    { op: 'equal', family: 'scalar_logic', role: 'comparison', argTypes: ['num', 'num'], returnType: 'bool',
      description: 'Compare readings', execute: ([a, b]) => a === b },
  ],
  constants: [], listElementType: () => null, makeListType: t => 'list<' + t + '>',
  fingerprintValue: v => JSON.stringify(v),
};
const settings = [0, 63, 21, 42];
const agrees = (x: number, a: number, b: number) => (((x >> a) ^ (x >> b)) & 1) === 0;
const switchLibrary = () => new ProcedureLibrary(switches.domainId, switches.floorVersion);

export function switchTrial(a: number, b: number, policy: Settings) {
  const lesson: LessonSynthesisRequest<number, null, boolean> = {
    lessonId: 'switches', procedureName: 'detect', idPrefix: 'SETTING', targetReturnType: 'bool',
    params: [{ name: 'input', type: 'setting' }],
    trainingExamples: settings.map(observation => ({ id: String(observation), observation, query: null,
      expected: agrees(observation, a, b) })),
    evaluateOutput(actual, expected, ok) {
      const exactMatch = ok && actual === expected;
      return { exactMatch, score: Number(exactMatch), failureTags: [], summary: '' };
    },
  };
  function* variants(inputs: readonly PredictionRequest<number, null>[]): Generator<Variant<number, null>> {
    for (let mask = 1; mask < 64; mask++) {
      if (!agrees(mask, a, b)) continue;
      for (const [source, x] of inputs.entries()) yield { source, change: String(mask),
        input: { observation: x.observation ^ mask, query: null } };
    }
  }
  const lib = switchLibrary();
  const { trace, helper, left } = questionPredicate(switches, lib, lesson,
    { ...policy, variants, maxProposals: 128, assessFinalists: true, maxQuestions: DEFAULT_MAX_QUESTIONS },
    Date.now() + DEFAULT_SYNTHESIS_LIMITS.maxWallMs);
  const asked = trace.rounds.flatMap(r => r.selected ? [settings[r.selected.source] ^ Number(r.selected.change)] : []);
  assert.ok(asked.length <= DEFAULT_MAX_QUESTIONS);
  return { a, b, asked, trace, left, freeze: lib.exportFreeze(),
    id: trace.stop !== 'budget' ? helper.procedure?.id : undefined };
}
type SwitchFit = ReturnType<typeof switchTrial> & { mode: string };

export function fit(source: string, out: string, arms = policies(read(out, 'prior'))) {
  const { columns, marks, reg } = loadLessons(source);
  const fits = [], extras: SwitchFit[] = [];
  for (const [mode, policy] of Object.entries(arms)) {
    for (const [i, lesson] of columns.entries()) fits.push({ mode, name: 'columns-' + i,
      ...attempt(evidenceRegistry, lesson, { ...policy, variants: gridVariants }) });
    for (const [i, lesson] of marks.entries()) fits.push({ mode, name: 'marks-' + i,
      ...attempt(reg, lesson, { ...policy, variants: gridVariants }) });
    for (const small of [0, 1]) for (const reverse of [false, true]) {
      const lesson = sizes(reg, small, reverse);
      fits.push({ mode, name: 'sizes-' + small + '-' + Number(reverse),
        ...attempt(lesson.registry, lesson, { ...policy, variants: pointVariants }) });
    }
    for (const a of [0, 2, 4]) for (const b of [1, 3, 5]) extras.push({ mode, ...switchTrial(a, b, policy) });
    console.log(mode, 'complete');
  }
  save(out, 'fits', fits);
  save(out, 'switches', extras);
}

export function gradeSwitches(out: string) {
  const fits: SwitchFit[] = read(out, 'switches');
  const report = fits.map(({ a, b, mode, asked, trace, id, freeze }) => {
    const used = new Set(fits.filter(t => t.a === a && t.b === b).flatMap(t => t.asked));
    const lib = switchLibrary();
    lib.importFreeze(freeze, switches);
    let correct = 0, reserved = 0;
    for (let x = 0; x < 64; x++) {
      if (!id || settings.includes(x)) continue;
      const result = execute(id, { observation: x, query: null }, lib, switches);
      if (result.ok && result.value === agrees(x, a, b)) {
        correct++;
        if (!used.has(x)) reserved++;
      }
    }
    const actions = trace.rounds.flatMap(r => r.value?.feedback ? [r.value.feedback.action] : []);
    console.log(a, b, mode, asked, actions, id ? correct + '/60' : 'no fit');
    return { a, b, mode, asked, actions, stop: trace.stop, assessment: trace.assessment,
      ...(id && { program: lib.getProcedure(id)!.prettyBody, correct, total: 60, reserved, unused: 60 - used.size }) };
  });
  save(out, 'switch-report', report);
}

if (require.main === module) {
  const [stage, source, out] = process.argv.slice(2);
  if (!source || !out) throw Error('Supply stage, VL6b source and output directory');
  if (stage === 'train') {
    fs.mkdirSync(out);
    const { model, trainingExamples } = practice(source).learned;
    assert.ok(model);
    save(out, 'prior', { model, trainingExamples });
  } else if (stage === 'fit') fit(source, out);
  else if (stage === 'score') {
    score(source, out);
    gradeSwitches(out);
  } else throw Error('Unknown stage');
}
