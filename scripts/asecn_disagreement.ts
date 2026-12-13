/** Replay two deleted-rung lessons from an existing VL6b run. Only the
 * library prefix, original teaching cases and original grades enter a fit. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { learnWithContrast } from '../src/learning/contrastLesson';
import { LessonSynthesisRequest } from '../src/learning/procedureLearner';
import {
  ProcedureLibrary,
  executeAcquiredProcedureById as execute,
} from '../src/learning/procedureInterpreter';
import { PrimitiveRegistry, ProcedureLibraryFreeze } from '../src/learning/procedureTypes';
import { gridVariants } from '../src/vision/learning/gridVariants';
import {
  BoundsRecord,
  GrayscaleImage,
  createVisualV5PrimitiveRegistry,
  evaluateTokenOutput,
} from '../src/vision/learning/visualPrimitives';
import { VL4_GLYPH_DEV_PROBES, renderVl4GlyphScene } from '../src/vision/learning/visualCurriculum';
import {
  buildVl5ClassifyExamples,
  VL5A_CLASSIFY_TEACHING_SPECS,
} from '../src/vision/learning/vl5StringCurriculum';
import {
  Observer,
  sourceFor,
  evidenceRegistry,
  POLICY,
  loadEvidenceLibrary,
} from '../src/vision/learning/vl6ActiveEvidence';
import {
  teachingScenes,
  transferScenes,
  teachEvidence,
} from '../src/vision/learning/vl6EvidenceCurriculum';

function prefix(reg: PrimitiveRegistry, seed: ProcedureLibraryFreeze, n: number, omitted: string[]) {
  const removed = new Set(omitted);
  const procedures = seed.procedures.slice(0, n).filter((p) => {
    if (p.dependencyIds.some((d) => removed.has(d))) removed.add(p.id);
    return !removed.has(p.id);
  });
  assert.equal(n - procedures.length, removed.size);
  const lib = new ProcedureLibrary(reg.domainId, reg.floorVersion);
  lib.importFreeze({ ...seed, procedures, nextId: n + 1, dormantFailures: [] }, reg);
  return lib;
}

type Cell = BoundsRecord | GrayscaleImage | null;
function compare<O extends Cell, Q extends Cell, T>(
  reg: PrimitiveRegistry,
  make: () => ProcedureLibrary,
  task: LessonSynthesisRequest<O, Q, T>,
) {
  function fit(mode: 'off' | 'active' | 'first', count?: number) {
    const library = make(),
      before = library.exportFreeze();
    const result = learnWithContrast(
      reg,
      library,
      task,
      mode === 'off'
        ? undefined
        : {
            variants: gridVariants,
            selection: mode === 'first' ? 'first' : 'disagreement',
            maxQuestions: count,
          },
    );
    if (!result.accepted) assert.deepEqual(library.exportFreeze(), before);
    const questions = (result.questioning?.rounds ?? []).flatMap((r) => (r.selected ? [r.selected] : []));
    const program = result.accepted ? (result.retry ?? result.initial).procedure : undefined;
    return { mode, library, result, questions, program };
  }
  const off = fit('off');
  // No controller runs when the original lesson already passes.
  if (off.result.reason === 'direct') return [off];
  const active = fit('active'),
    first = fit('first', active.questions.length);
  assert.equal(first.questions.length, active.questions.length);
  return [off, first, active];
}

export function loadLessons(source: string) {
  const read = (file: string) => JSON.parse(fs.readFileSync(path.join(source, file), 'utf8'));
  const seed: ProcedureLibraryFreeze = read('vl6a/vl5/vl5_procedure_library_freeze.json');
  const evidence: ProcedureLibraryFreeze = read('vl6b_procedure_library_freeze.json');
  const groups: ReturnType<typeof teachEvidence>['groups'] = read('active_evidence.json').lesson.groups;
  const reg = createVisualV5PrimitiveRegistry();
  const detectors = ['VL4_IS_I_17', 'VL4_IS_L_18', 'VL4_IS_MIRROR_L_19', 'VL4_IS_O_20'];
  const marks = Array.from({ length: 16 }, (_, mask) => {
    const omitted = detectors.filter((_, i) => mask & (1 << i));
    const task: LessonSynthesisRequest<GrayscaleImage, null, string> = {
      lessonId: 'VL5a_2_classify_mark',
      procedureName: 'classify_isolated_mark',
      idPrefix: 'VL5_CLASSIFY_MARK',
      params: [{ name: 'img', type: 'image' }],
      targetReturnType: 'str',
      trainingExamples: buildVl5ClassifyExamples(VL5A_CLASSIFY_TEACHING_SPECS),
      evaluateOutput: evaluateTokenOutput,
    };
    return { omitted, make: () => prefix(reg, seed, 21, omitted), task };
  });
  const reader = prefix(evidenceRegistry, evidence, 2, []);
  const scenes = teachingScenes();
  const locations = groups
    .filter((g) => g.conflict)
    .map((g, i) => {
      const source = sourceFor(scenes.find((s) => s.id === g.inputs[0])!.input);
      return {
        id: String(i),
        observation: new Observer(reader, source).bounds(),
        query: source.proposal,
        expected: g.probes.filter((p) => p.separates).map((p) => p.col),
      };
    });
  assert.equal(locations.length, 4);
  const columns = [[], ['VL3_LEFT_OF_10']].map((omitted) => ({
    omitted,
    make: () => prefix(evidenceRegistry, evidence, 29, omitted),
    task: {
      lessonId: 'VL6b_location',
      procedureName: 'choose_column',
      idPrefix: 'VL6_WHERE',
      params: [
        { name: 'observed', type: 'option<bounds>' },
        { name: 'box', type: 'option<bounds>' },
      ],
      targetReturnType: 'column',
      trainingExamples: locations,
      evaluateOutput(actual, expected, ok) {
        const exactMatch = ok && expected.some((c) => c === actual);
        return {
          exactMatch,
          score: Number(exactMatch),
          failureTags: exactMatch ? [] : ['incompatible'],
          summary: 'Column check',
        };
      },
    } satisfies LessonSynthesisRequest<BoundsRecord | null, BoundsRecord, readonly string[]>,
  }));
  return { marks, columns, reg, evidence };
}

export function probeInputs(evidence: ProcedureLibraryFreeze) {
  // Score only after fitting. Shift both boxes together in the diagnostic.
  const frozen = loadEvidenceLibrary(evidence);
  const validation = transferScenes().map(({ input }) => {
    const source = sourceFor(input);
    const observation = new Observer(frozen, source).bounds()!,
      query = source.proposal;
    const expected = execute(POLICY.where, { observation, query }, frozen, evidenceRegistry);
    assert.ok(expected.ok);
    return { observation, query, expected: expected.value };
  });
  const glyphs = VL4_GLYPH_DEV_PROBES.map((s) => ({
    observation: renderVl4GlyphScene(s).image,
    query: null,
    expected: s.glyph === 'empty' ? '?' : s.glyph,
  }));
  return { validation, glyphs };
}

export function replay(source: string) {
  const inputs = loadLessons(source);
  const { reg } = inputs;
  const marks = inputs.marks.map(({ omitted, make, task }) => ({
    omitted, arms: compare(reg, make, task),
  }));
  const columns = inputs.columns.map(({ omitted, make, task }) => ({
    omitted, arms: compare(evidenceRegistry, make, task),
  }));
  const { validation, glyphs } = probeInputs(inputs.evidence);
  const describe = ({ mode, result, questions }: (typeof marks)[number]['arms'][number]) => ({
    mode,
    status: result.reason,
    helper: result.helper?.procedure?.prettyBody,
    questions,
    stop: result.questioning?.stop,
    program: (result.retry ?? result.initial).procedure?.prettyBody,
  });
  return {
    marks: marks.map(({ omitted, arms }) => ({
      omitted,
      arms: arms.map((a) => ({
        ...describe(a),
        correct: a.program
          ? glyphs.filter(({ observation, query, expected }) => {
              const x = execute(a.program!.id, { observation, query }, a.library, reg);
              return x.ok && x.value === expected;
            }).length
          : null,
        total: glyphs.length,
      })),
    })),
    columns: columns.map(({ omitted, arms }) => ({
      omitted,
      arms: arms.map((a) => {
        function matches(dx: number) {
          const move = (b: BoundsRecord) => ({ ...b, minX: b.minX + dx, maxX: b.maxX + dx });
          return a.program
            ? validation.filter(({ observation, query, expected }) => {
                const x = execute(
                  a.program!.id,
                  { observation: move(observation), query: move(query) },
                  a.library,
                  evidenceRegistry,
                );
                return x.ok && x.value === expected;
              }).length
            : null;
        }
        return {
          ...describe(a),
          original: matches(0),
          translated: matches(23),
          total: validation.length,
        };
      }),
    })),
  };
}
if (require.main === module) {
  const source = process.argv[2];
  if (!source) throw new Error('Supply a full VL6b demo output directory, including vl6a/vl5.');
  console.log(JSON.stringify(replay(source), null, 2));
}
