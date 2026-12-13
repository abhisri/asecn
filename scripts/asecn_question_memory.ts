/** Fit a question preference and compare it in a separate invocation.
 * Never install a preference or an earlier answer in the solver library. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { acceptedParent, contrastWork, learnWithContrast } from '../src/learning/contrastLesson';
import { QuestionPolicy } from '../src/learning/disagreement';
import { executeAcquiredProcedureById as execute, prettyPrintExpr, ProcedureLibrary } from '../src/learning/procedureInterpreter';
import { QuestionPreference, learnQuestionPreference } from '../src/learning/questionMemory';
import { gridVariants } from '../src/vision/learning/gridVariants';
import { BoundsRecord as Box } from '../src/vision/learning/visualPrimitives';
import { evidenceRegistry as registry } from '../src/vision/learning/vl6ActiveEvidence';
import { loadLessons, probeInputs } from './asecn_disagreement';

type Lesson = ReturnType<typeof loadLessons>['columns'][number];
type Opener = QuestionPolicy<Box | null, Box>['opener'];
const save = (out: string, name: string, value: unknown) =>
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const read = (out: string, name: string) => JSON.parse(fs.readFileSync(path.join(out, name + '.json'), 'utf8'));

function attempt({ task, make }: Lesson, opener?: Opener, recordSplits = false) {
  const library = make();
  const previous = library.exportFreeze();
  const result = learnWithContrast(registry, library, task,
    { variants: gridVariants, assessFinalists: true, opener, recordSplits }, { residual: true });
  if (!result.accepted) assert.deepEqual(library.exportFreeze(), previous);
  const work = contrastWork(result);
  assert.ok(work.questions <= 4);
  return { result, work, freeze: library.exportFreeze() };
}

function train(source: string, out: string) {
  fs.mkdirSync(out);
  const lesson = loadLessons(source).columns[1];
  const earlier = attempt(lesson, undefined, true);
  save(out, 'earlier', earlier);
  const assessment = earlier.result.questioning?.assessment;
  const params = lesson.task.params;
  const training = learnQuestionPreference(registry, params, assessment);
  save(out, 'training', training);
  if (training.preference) save(out, 'preference', training.preference);
  console.log(training.stop, training.preference && prettyPrintExpr(training.preference.body));

  // Two simpler controls. One repeats the row and change. The other
  // executes the first pair of rivals separated by the recorded witness.
  const witness = assessment?.witness;
  assert.ok(witness);
  save(out, 'witness', { source: witness.source, change: witness.change });
  const alternatives = earlier.result.helper!.alternatives;
  const a = alternatives[0].body!;
  const b = alternatives[witness.votes.findIndex(v => v !== witness.votes[0])].body!;
  const pair: QuestionPreference = {
    domainId: registry.domainId, floorVersion: registry.floorVersion, params,
    body: { kind: 'if', type: 'bool', cond: a, elseBranch: b,
      thenBranch: { kind: 'if', type: 'bool', cond: b,
        thenBranch: { kind: 'const', type: 'bool', value: false },
        elseBranch: { kind: 'const', type: 'bool', value: true } } },
  };
  save(out, 'pair', pair);
}

function move(b: Box, dx: number, dy: number): Box {
  return { minX: b.minX + dx, maxX: b.maxX + dx, minY: b.minY + dy, maxY: b.maxY + dy };
}

function panel(columns: Lesson[]) {
  const base = columns[1];
  const layouts = new Map([['original', base], ['intact', columns[0]]]);
  function layout(name: string, narrow: number, broad: number, dy: number, reverse: boolean) {
    const trainingExamples = base.task.trainingExamples.map(row => {
      const resize = (b: Box, width: number) => {
        const x = b.minX === 0 ? 0 : narrow + broad - width;
        return move({ ...b, minX: x, maxX: x + width - 1 }, 0, dy);
      };
      return { ...row, observation: resize(row.observation!, narrow), query: resize(row.query, broad) };
    });
    if (reverse) trainingExamples.reverse();
    layouts.set(name, { ...base, task: { ...base.task, trainingExamples } });
  }
  layout('control', 3, 11, 11, false);
  for (const a of [2, 4]) for (const b of [7, 9]) for (const y of [1, 6]) for (const reversed of [false, true])
    layout([a, b, y, reversed ? 'reverse' : 'forward'].join('-'), a, b, y, reversed);
  return layouts;
}

function compare(source: string, out: string) {
  const inputs = loadLessons(source);
  const layouts = panel(inputs.columns);
  const modes: Record<string, Opener> = {
    ordinary: undefined, first: 'first', replay: read(out, 'witness'), pair: read(out, 'pair'),
  };
  if (fs.existsSync(path.join(out, 'preference.json'))) modes.learned = read(out, 'preference');
  const fits: { layout: string; mode: string; fit: ReturnType<typeof attempt> }[] = [];
  for (const [layout, lesson] of layouts) {
    for (const [mode, opener] of Object.entries(modes)) fits.push({ layout, mode, fit: attempt(lesson, opener) });
  }
  save(out, 'fits', fits);
  // Score the saved fits only after every question has been chosen.
  const { validation } = probeInputs(inputs.evidence);
  const records: typeof fits = read(out, 'fits');
  const report = records.map(({ layout, mode, fit: { result, work, freeze } }) => {
    const task = layouts.get(layout)!.task;
    const library = new ProcedureLibrary(registry.domainId, registry.floorVersion);
    library.importFreeze(freeze, registry);
    const parent = acceptedParent(result);
    const q = result.questioning;
    const row = { layout, mode, work, reason: result.reason, assessment: q?.assessment,
      opening: q?.rounds[0].opening, questions: q?.rounds.flatMap(r => r.selected ? [r.selected] : []),
      helper: result.helper?.procedure?.prettyBody };
    if (!parent) return { ...row, scores: null };
    assert.deepEqual(parent, library.getProcedure(parent.id));
    function predict(a: Box, b: Box, dx: number, dy: number) {
      const result = execute(parent!.id, { observation: move(a, dx, dy), query: move(b, dx, dy) }, library, registry);
      return result.ok ? result.value : undefined;
    }
    const reference = (dx: number) => validation.filter(v =>
      predict(v.observation, v.query, dx, 0) === v.expected).length;
    let changed = 0, total = 0;
    for (const ex of task.trainingExamples) for (const dx of [3, 9, 17, 33]) for (const dy of [0, 13]) {
      const answer = predict(ex.observation!, ex.query, dx, dy);
      if (ex.expected.some(c => c === answer)) changed++;
      total++;
    }
    return { ...row, scores: { original: reference(0), shifted: reference(23),
      referenceSize: validation.length, changed, total } };
  });
  save(out, 'report', report);
  for (const row of report.filter(row => row.layout === 'original')) {
    console.log(row.mode, row.work.questions, row.assessment?.status, row.scores, row.helper);
  }
}

if (require.main === module) {
  const [stage, source, out] = process.argv.slice(2);
  if (!source || !out || !['train', 'compare'].includes(stage)) throw Error('Supply train or compare, a VL6b run and an output path');
  if (stage === 'train') train(source, out);
  else compare(source, out);
}
