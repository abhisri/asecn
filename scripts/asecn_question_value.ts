/** Train once on a failed column lesson. Freeze all attempts on the other
 * tasks before constructing their evaluation cases in a separate process. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { acceptedParent, contrastWork, learnWithContrast } from '../src/learning/contrastLesson';
import { QuestionPolicy } from '../src/learning/disagreement';
import { ProcedureLibrary, executeAcquiredProcedureById as execute } from '../src/learning/procedureInterpreter';
import { LessonSynthesisRequest } from '../src/learning/procedureLearner';
import { PredictionRequest, PrimitiveRegistry } from '../src/learning/procedureTypes';
import { learnQuestionValue } from '../src/learning/questionValue';
import { gridVariants } from '../src/vision/learning/gridVariants';
import { BoundsRecord, PixelCoord } from '../src/vision/learning/visualPrimitives';
import { evidenceRegistry } from '../src/vision/learning/vl6ActiveEvidence';
import { loadLessons, probeInputs } from './asecn_disagreement';

const save = (out: string, name: string, data: unknown) =>
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const read = (out: string, name: string) => JSON.parse(fs.readFileSync(path.join(out, name + '.json'), 'utf8'));

export function attempt<O, Q, T>(registry: PrimitiveRegistry,
    lesson: { task: LessonSynthesisRequest<O, Q, T>; make: () => ProcedureLibrary }, policy: QuestionPolicy<O, Q>) {
  const lib = lesson.make();
  const before = lib.exportFreeze();
  const result = learnWithContrast(registry, lib, lesson.task,
    { ...policy, assessFinalists: true, maxQuestions: 4 }, { residual: true });
  const work = contrastWork(result);
  assert.ok(work.questions <= 4);
  const freeze = lib.exportFreeze();
  if (!result.accepted) assert.deepEqual(freeze, before);
  return { result, work, freeze };
}

export function practice(source: string) {
  const earlier = attempt(evidenceRegistry, loadLessons(source).columns[1], { variants: gridVariants, value: 'record' });
  const trace = earlier.result.questioning!;
  assert.equal(trace.assessment?.status, 'UNRESOLVED_CAP_REACHED');
  assert.equal(earlier.work.questions, 4);
  const { source: index, change } = trace.assessment.witness!;
  return { earlier, replay: { source: index, change }, learned: learnQuestionValue(trace),
    inverted: learnQuestionValue(trace, true) };
}

function train(source: string, out: string) {
  fs.mkdirSync(out);
  const training = practice(source);
  save(out, 'training', training);
  save(out, 'replay', training.replay);
  for (const mode of ['learned', 'inverted'] as const) {
    const { fit, model } = training[mode];
    if (model) save(out, mode, model);
    console.log(mode, fit.status, fit.candidatesEvaluated, fit.procedure?.prettyBody);
  }
}

type Points = PixelCoord[];
const points = (n: number, x0 = 0): Points => Array.from({ length: n }, (_, i) => ({ x: x0 + i, y: 0 }));
const pair = (a: number, b: number) => ({ observation: points(a), query: points(b) });
const smaller = (a: number, b: number) => a < b ? 'A' : 'B';

export function sizes(reg: PrimitiveRegistry, small: number, reverse: boolean) {
  const registry = { ...reg, constants: [...reg.constants.filter(c => c.type !== 'str'),
    ...['A', 'B'].map(value => ({ type: 'str', value }))] };
  const pairs = [[small, 2], [2, small], [small, 4], [4, small]];
  if (reverse) pairs.reverse();
  const task: LessonSynthesisRequest<Points, Points, string> = {
    lessonId: 'collections', procedureName: 'compare', idPrefix: 'PAIR', targetReturnType: 'str',
    params: [{ name: 'a', type: 'list<coord>' }, { name: 'b', type: 'list<coord>' }],
    trainingExamples: pairs.map(([a, b], i) => ({ id: String(i), ...pair(a, b), expected: smaller(a, b) })),
    evaluateOutput(actual, expected, ok) {
      const exactMatch = ok && actual === expected;
      return { exactMatch, score: Number(exactMatch), failureTags: [], summary: '' };
    },
  };
  return { registry, task, make: () => new ProcedureLibrary(registry.domainId, registry.floorVersion) };
}

export function* pointVariants(inputs: readonly PredictionRequest<Points, Points>[]) {
  for (let k = 1; k <= 64; k *= 2) {
    for (const kind of ['add', 'repeat', 'translate']) {
      const transform = (ps: Points) => kind === 'add' ? ps.concat(points(k, ps.length)) :
        kind === 'repeat' ? Array.from({ length: k + 1 }, () => ps).flat() :
        ps.map(({ x, y }) => ({ x: x + k, y: y + k }));
      for (const [source, { observation, query }] of inputs.entries()) {
        yield { source, change: JSON.stringify({ kind, k }),
          input: { observation: transform(observation), query: transform(query) } };
      }
    }
  }
}

type Mode = 'ordinary' | 'replay' | 'majority' | 'learned' | 'inverted';
type RecordFit = ReturnType<typeof attempt> & { name: string; mode: string };

function transfer(source: string, out: string) {
  const { columns, marks, reg } = loadLessons(source);
  const replay = read(out, 'replay');
  const models: Partial<Record<Mode, QuestionPolicy<unknown, unknown>['value']>> = { majority: 'majority' };
  const modes: Mode[] = ['ordinary', 'replay', 'majority'];
  for (const mode of ['learned', 'inverted'] as const) {
    if (!fs.existsSync(path.join(out, mode + '.json'))) continue;
    models[mode] = read(out, mode);
    modes.push(mode);
  }
  const fits: RecordFit[] = [];
  for (const mode of modes) {
    const value = models[mode];
    const opener = mode === 'replay' ? replay : undefined;
    for (const [i, lesson] of columns.entries()) fits.push({ name: 'columns-' + i, mode,
      ...attempt(evidenceRegistry, lesson, { variants: gridVariants, opener, value }) });
    for (const [i, lesson] of marks.entries()) fits.push({ name: 'marks-' + i, mode,
      ...attempt(reg, lesson, { variants: gridVariants, opener, value }) });
    // Map the old displacement to equal increments on both sides for the replay arm.
    for (const small of [0, 1]) for (const reverse of [false, true]) {
      const lesson = sizes(reg, small, reverse);
      const add = opener && { source: opener.source, change: JSON.stringify({ kind: 'add', k: JSON.parse(opener.change).dx }) };
      fits.push({ name: 'sizes-' + small + '-' + Number(reverse), mode,
        ...attempt(lesson.registry, lesson, { variants: pointVariants, opener: add, value }) });
    }
    console.log(mode, 'complete');
  }
  save(out, 'fits', fits);
}

export function score(source: string, out: string) {
  const fits: RecordFit[] = read(out, 'fits');
  const inputs = loadLessons(source);
  const { validation, glyphs } = probeInputs(inputs.evidence);
  const collection = (name: string) => sizes(inputs.reg, Number(name.split('-')[1]), name.endsWith('-1'));
  const lengths = (input: PredictionRequest<Points, Points>) => input.observation.length + ',' + input.query.length;
  // Compare the same reserved size pairs across modes. Include questions from
  // both helper exercises, mapped back to the parent rows.
  const asked = new Map<string, Set<string>>();
  for (const { name, result } of fits) {
    if (!name.startsWith('sizes-')) continue;
    const { task } = collection(name);
    if (!asked.has(name)) asked.set(name, new Set());
    for (const step of [result, result.second]) {
      if (!step?.questioning) continue;
      const variants = [...pointVariants(step.exercise!.rows.map(({ index }) => task.trainingExamples[index]))];
      for (const { selected } of step.questioning.rounds) {
        if (!selected) continue;
        const match = variants.find(v => v.source === selected.source && v.change === selected.change)!;
        asked.get(name)!.add(lengths(match.input));
      }
    }
  }

  const report = fits.map(({ name, mode, result, work, freeze }) => {
    const isSize = name.startsWith('sizes-');
    const registry = isSize ? collection(name).registry : name.startsWith('marks-') ? inputs.reg : evidenceRegistry;
    const lib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
    lib.importFreeze(freeze, registry);
    const parent = acceptedParent(result);
    if (parent) assert.deepEqual(lib.getProcedure(parent.id), parent);
    const steps = [result, result.second].flatMap(step => step?.questioning ? [step.questioning] : []);
    const questions = steps.flatMap(step => step.rounds.flatMap(r => r.selected ? [{
      ...r.selected, predicted: r.value?.score,
      ...(r.value?.ordinaryChoice !== undefined && {
        ordinaryChoice: r.value.ordinaryChoice, forecast: r.value.forecast, feedback: r.value.feedback,
        review: r.value.review,
      }),
      refuted: r.selected.votes.filter(v => v !== r.selected!.answer).length,
    }] : []));
    assert.equal(questions.length, work.questions);
    const grades: Record<string, { correct: number; total: number; errors: number }> = {};
    function grade(group: string, input: PredictionRequest, expected: unknown) {
      const grade = grades[group] ??= { correct: 0, total: 0, errors: 0 };
      grade.total++;
      if (!parent) return;
      const answer = execute(parent.id, input, lib, registry);
      if (!answer.ok) grade.errors++;
      else if (answer.value === expected) grade.correct++;
    }
    if (isSize) {
      const taught = new Set(collection(name).task.trainingExamples.map(lengths));
      for (let a = 0; a <= 12; a++) for (let b = 0; b <= 12; b++) {
        const input = pair(a, b);
        if (a === b || taught.has(lengths(input))) continue;
        grade(asked.get(name)!.has(lengths(input)) ? 'askedByAny' : 'reserved', input, smaller(a, b));
      }
    } else if (name.startsWith('marks-')) {
      for (const { observation, query, expected } of glyphs) grade('changed', { observation, query }, expected);
    } else {
      const shift = (b: BoundsRecord) => ({ ...b, minX: b.minX + 23, maxX: b.maxX + 23 });
      for (const { observation, query, expected } of validation) {
        grade('original', { observation, query }, expected);
        grade('shifted', { observation: shift(observation), query: shift(query) }, expected);
      }
    }
    return { name, mode, accepted: result.accepted, reason: result.reason, work, questions, grades,
      assessments: steps.map(s => ({ stop: s.stop, ...s.assessment })), parent: parent?.prettyBody,
      helpers: [result.helper, result.second?.helper].flatMap(h => h?.procedure ? [h.procedure.prettyBody] : []) };
  });
  save(out, 'report', report);
  for (const row of report.filter(r => r.mode === 'ordinary')) {
    const group = report.filter(r => r.name === row.name);
    console.log(row.name, ...group.map(r => r.mode + ' ' + r.work.questions + 'q ' +
      (r.accepted ? Object.entries(r.grades).map(([key, g]) => key + ' ' + g.correct + '/' + g.total).join(' ')
        : 'no parent (' + r.reason + ')')));
  }
}

if (require.main === module) {
  const [stage, source, out] = process.argv.slice(2);
  if (!source || !out) throw Error('Supply stage, a full VL6b run and output path');
  if (stage === 'train') train(source, out);
  else if (stage === 'transfer') transfer(source, out);
  else if (stage === 'score') score(source, out);
  else throw Error('Unknown stage');
}
