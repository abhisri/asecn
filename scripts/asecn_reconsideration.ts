/** Paired comparison on the existing lessons. Fit and freeze before scoring. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { acceptedParent, contrastWork, ContrastOptions, ContrastResult, learnWithContrast } from '../src/learning/contrastLesson';
import { ProcedureLibrary, executeAcquiredProcedureById as execute } from '../src/learning/procedureInterpreter';
import { LessonSynthesisRequest } from '../src/learning/procedureLearner';
import { PrimitiveRegistry, ProcedureLibraryFreeze } from '../src/learning/procedureTypes';
import { gridVariants } from '../src/vision/learning/gridVariants';
import { BoundsRecord, GrayscaleImage } from '../src/vision/learning/visualPrimitives';
import { evidenceRegistry } from '../src/vision/learning/vl6ActiveEvidence';
import { loadLessons, probeInputs } from './asecn_disagreement';
import { runMissingRung } from './vl6a_missing_rung';

type Cell = BoundsRecord | GrayscaleImage | null;
type RecordOfFit = {
  omitted: string[];
  result: ContrastResult;
  freeze?: ProcedureLibraryFreeze;
};

function fit<O extends Cell, Q extends Cell, T>(
  registry: PrimitiveRegistry,
  { omitted, make, task }: {
    omitted: string[];
    make: () => ProcedureLibrary;
    task: LessonSynthesisRequest<O, Q, T>;
  },
  options: ContrastOptions,
  assessFinalists: boolean,
): RecordOfFit {
  const lib = make();
  const prior = lib.exportFreeze();
  const result = learnWithContrast(registry, lib, task, { variants: gridVariants, assessFinalists }, options);
  if (!result.accepted) assert.deepEqual(lib.exportFreeze(), prior);
  return { omitted, result, freeze: result.accepted ? lib.exportFreeze() : undefined };
}

function summary({ omitted, result }: RecordOfFit) {
  const sweep = result.reconsideration;
  const next = result.second;
  return {
    omitted, outcome: result.reason, stop: result.questioning?.stop,
    provisional: result.provisional, assessment: result.questioning?.assessment,
    ...contrastWork(result),
    ...(next ? { second: {
      exercise: next.exercise, stop: next.questioning?.stop, outcome: next.reason,
      assessment: next.questioning?.assessment,
      helper: next.helper?.procedure?.prettyBody,
      retry: next.retry?.procedure?.validationScope.passedExamples ?? next.retry?.topFailedCandidates[0]?.passedCount,
      passing: next.reconsideration?.survivors.map(s => s.index),
    } } : {}),
    firstRetry: result.retry?.procedure?.validationScope.passedExamples
      ?? result.retry?.topFailedCandidates[0]?.passedCount,
    sweep: sweep && {
      stop: sweep.stop, candidates: sweep.candidates, executions: sweep.executions,
      steps: sweep.steps, masks: sweep.trials.map(t => t.passMask),
      passing: sweep.survivors.map(s => s.index),
    },
  };
}

function reload({ freeze, result }: RecordOfFit, registry: PrimitiveRegistry) {
  assert.ok(freeze);
  const library = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  library.importFreeze(freeze, registry);
  const parent = acceptedParent(result);
  assert.ok(parent);
  assert.deepEqual(library.getProcedure(parent.id), parent);
  return { library, id: parent.id };
}

function options(mode: string): ContrastOptions {
  return { reconsider: mode !== 'baseline', residual: mode === 'residual' || mode === 'assessed' };
}

export function run(source: string, out: string, comparison: boolean | 'question-limit' = false) {
  const inputs = loadLessons(source);
  fs.mkdirSync(out);
  const modes = comparison === 'question-limit' ? ['residual', 'assessed']
    : comparison ? ['reconsider', 'residual'] : ['baseline', 'reconsider'];
  for (const mode of modes) {
    const enabled = options(mode);
    const marks = inputs.marks.map(t => fit(inputs.reg, t, enabled, mode === 'assessed'));
    const columns = inputs.columns.map(t => fit(evidenceRegistry, t, enabled, mode === 'assessed'));
    fs.writeFileSync(path.join(out, mode + '.json'), JSON.stringify({ marks, columns }, null, 2) + '\n',
      { flag: 'wx' });
  }
  const { validation, glyphs } = probeInputs(inputs.evidence);
  const report = modes.map(mode => {
    const saved: { marks: RecordOfFit[]; columns: RecordOfFit[] } =
      JSON.parse(fs.readFileSync(path.join(out, mode + '.json'), 'utf8'));
    const marks = saved.marks.map((record, i) => {
      if (!record.freeze) return { ...summary(record), changed: null };
      const { library, id } = reload(record, inputs.reg);
      const read = (observation: GrayscaleImage) =>
        execute(id, { observation, query: null }, library, inputs.reg);
      const misses = () => glyphs.flatMap(({ observation, expected }, index) => {
        const x = read(observation);
        return x.ok && x.value === expected ? [] : [{ index, expected, actual: x.ok ? x.value : x.errorCode }];
      });
      const failed = misses();
      const next = record.result.second;
      // A missing dependency can block execution before the decision is
      // reached. Also run the intact parent with each new answer held fixed.
      const controls = next && [record.result, next].map(step => {
        const helper = library.getProcedure(step.helper!.procedure!.id);
        if (!helper) return { retained: false };
        const score = () => {
          const rows = inputs.marks[i].task.trainingExamples.map(({ observation, expected }) => {
            const x = read(observation);
            return { ok: x.ok && x.value === expected, called: x.calledProcIds.includes(helper.id) };
          });
          return { teaching: rows.filter(r => r.ok).length, calls: rows.filter(r => r.called).length,
            changed: glyphs.length - misses().length };
        };
        const original = score();
        const fixed = [false, true].map(value => {
          library.addProcedure({ ...helper, body: { kind: 'const', type: 'bool', value },
            dependencyIds: [], prettyBody: String(value), astSize: 1 }, inputs.reg);
          return { value, ...score() };
        });
        library.addProcedure(helper, inputs.reg);
        const restored = score();
        assert.deepEqual(restored, original);
        assert.deepEqual(misses(), failed);
        return { retained: true, id: helper.id, original, fixed, restored };
      });
      const ties = (next ?? record.result).reconsideration?.survivors.map(({ index, helper }) => {
        library.addProcedure(helper, inputs.reg);
        for (const ex of inputs.marks[i].task.trainingExamples) {
          const x = read(ex.observation);
          assert.ok(x.ok && x.value === ex.expected);
        }
        const errors = misses();
        library.setLifecycleState(helper.id, 'disabled');
        const blocked = glyphs.filter(g => read(g.observation).errorCode === 'MISSING_OR_INACTIVE_DEPENDENCY').length;
        library.setLifecycleState(helper.id, 'active');
        assert.deepEqual(misses(), errors);
        return { index, helper: helper.prettyBody, exact: glyphs.length - errors.length, errors, blocked };
      });
      return { ...summary(record), changed: glyphs.length - failed.length, ties, controls };
    });
    const columns = saved.columns.map(record => {
      if (!record.freeze) return summary(record);
      const { library, id } = reload(record, evidenceRegistry);
      function matches(dx: number) {
        const move = (b: BoundsRecord) => ({ ...b, minX: b.minX + dx, maxX: b.maxX + dx });
        return validation.filter(({ observation, query, expected }) => {
          const x = execute(id, { observation: move(observation), query: move(query) }, library, evidenceRegistry);
          return x.ok && x.value === expected;
        }).length;
      }
      return { ...summary(record), original: matches(0), translated: matches(23), total: validation.length };
    });
    const view = runMissingRung(path.join(out, mode + '-view'),
      path.join(source, 'vl6a/vl5/vl5_procedure_library_freeze.json'), options(mode));
    return {
      mode, solved: marks.filter(m => m.changed !== null).length, changedTotal: glyphs.length, marks, columns,
      view: {
        rounds: view.rounds.map(r => ({ result: r.outcome.reason, teaching: r.teaching, cost: r.cost })),
        first: view.first.grid.exact, final: view.final.grid.exact, total: view.final.grid.total,
        probes: view.final.probes.exact, probeTotal: view.final.probes.total,
      },
    };
  });
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  return report;
}

if (require.main === module) {
  const [source, out, option] = process.argv.slice(2);
  if (option && option !== '--residual' && option !== '--question-limit') throw new Error('Unknown comparison option');
  if (!source || !out) throw new Error('Supply a full VL6b demo directory and a new output directory');
  const comparison = option === '--question-limit' ? 'question-limit' : option === '--residual';
  for (const { mode, solved, marks, columns, view } of run(source, out, comparison)) {
    console.log(mode, { solved, total: marks.length, columns, view });
    for (const row of marks) if (row.sweep) console.log(JSON.stringify(row));
  }
}
