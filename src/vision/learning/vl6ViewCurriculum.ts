/** Development lessons and scoring for the fixed four-token, one-line alphabet. */
import { ProcedureLibrary } from '../../learning/procedureInterpreter';
import { ProcedureLearner } from '../../learning/procedureLearner';
import { OutputEvaluation, TrainingExample } from '../../learning/procedureTypes';
import { PixelCoord, evaluateBooleanOutput } from './visualPrimitives';
import {
  Vl5GlyphToken, VL5_HONEST_FAILURE_PROBES, renderVl5StringScene,
} from './vl5StringCurriculum';
import { ACTIONS, Action, Observation, Reading, projectExterior, readOnce, viewRegistry } from './vl6ViewChoice';

export interface Exercise {
  id: string;
  input: Observation;
  expected: readonly string[];
}

// One proposal per picture. Offset 5 discards the first mark. Neither that
// offset nor the generator's polarity flag is a parameter of the selector.
function scene(id: string, tokens: Vl5GlyphToken[], margin: number, offset: number,
               reversed: boolean, practice = false): Exercise {
  const width = 4 * tokens.length + 1, height = 8;
  const { image } = renderVl5StringScene({
    id, width: width + 2 * margin, height: height + 2 * margin,
    polarity: reversed ? 'light_on_dark' : 'dark_on_light',
    fgIntensity: practice ? (reversed ? 236 : 22) : (reversed ? 218 : 37),
    bgIntensity: practice ? (reversed ? 24 : 236) : (reversed ? 37 : 218),
    glyphs: tokens.map((shape, i) => ({
      shape, width: 3, height: 4, x0: margin + 1 + i * 4,
      y0: margin + 1 + (practice ? [2, 0] : [1, 0, 2])[i],
    })),
    expectedLtrTokens: tokens, note: '',
  });
  return { id, expected: tokens, input: { image, proposal: {
    minX: margin + offset, minY: margin, maxX: margin + width - 1, maxY: margin + height - 1,
  } } };
}

export function practicePairs(): Exercise[] {
  const pairs: Vl5GlyphToken[][] = [['I', 'O'], ['L', 'MIRROR_L'], ['O', 'L']];
  return pairs.flatMap((pair, i) => [
    scene('pair-' + i + 'a', pair, 1, 5, false, true),
    scene('pair-' + i + 'b', pair, 1, 5, true, true),
    scene('pair-' + i + 'c', pair, 11, 0, false, true),
    scene('pair-' + i + 'd', pair, 1, 0, false, true), // either keep or crop can work
    scene('pair-' + i + 'e', pair, 1, 0, true, true),
  ]);
}

/** All 4³ strings, each in the same three conditions. No practice triples. */
export function changedTriples(): Exercise[] {
  const alphabet: Vl5GlyphToken[] = ['I', 'L', 'MIRROR_L', 'O'];
  const rows: Exercise[] = [];
  for (const a of alphabet) for (const b of alphabet) for (const c of alphabet) {
    const tokens = [a, b, c], id = tokens.join('-');
    rows.push(scene(id + '-clipped', tokens, 0, 5, false),
              scene(id + '-negative', tokens, 0, 5, true),
              scene(id + '-padded', tokens, 10, 0, false));
  }
  return rows;
}

export function diagnosticViews(): Exercise[] {
  const original = VL5_HONEST_FAILURE_PROBES.find(s => s.id === 'vl5_fail_04_light_on_dark_LO')!;
  const unknown = VL5_HONEST_FAILURE_PROBES.find(s => s.id === 'vl5_fail_06_unrecognized_mark_in_pair')!;
  const rows: Exercise[] = [original, unknown].map(spec => ({
    id: spec.id, expected: spec.expectedLtrTokens,
    input: { image: renderVl5StringScene(spec).image,
      proposal: { minX: 0, maxX: spec.width - 1, minY: 1, maxY: spec.height - 2 } },
  }));
  rows.push(scene('both-crop-and-invert-needed', ['L', 'O', 'I'], 10, 0, true),
            scene('padded-but-clip', ['L', 'O', 'I'], 10, 5, false));
  // The discarded area is dominated by ink. Can the selector still identify the background?
  const expected = ['I', 'L'];
  const { image } = renderVl5StringScene({
    id: 'dark-strip', width: 11, height: 8, polarity: 'dark_on_light',
    glyphs: [
      { shape: 'I', x0: 0, y0: 1, width: 3, height: 6 },
      { shape: 'L', x0: 6, y0: 2, width: 3, height: 4 },
    ],
    expectedLtrTokens: expected, note: '',
  });
  rows.push({ id: 'dark-strip', expected,
    input: { image, proposal: { minX: 3, maxX: 10, minY: 0, maxY: 7 } } });
  // The same discarded pixels can belong to the first letter or to the
  // background. No decision function of these two exterior lists can tell.
  for (const reversed of [false, true]) {
    const id = reversed ? 'strip-is-background' : 'strip-is-letter';
    const picture = renderVl5StringScene({
      id, width: 12, height: 6, polarity: reversed ? 'light_on_dark' : 'dark_on_light',
      bgIntensity: reversed ? 22 : 236, fgIntensity: reversed ? 236 : 22,
      glyphs: [
        { shape: 'I', x0: reversed ? 4 : 0, y0: 0, width: 3, height: 6 },
        { shape: 'L', x0: 8, y0: 1, width: 3, height: 4 },
      ],
      expectedLtrTokens: expected, note: '',
    });
    rows.push({ id, expected, input: { image: picture.image,
      proposal: { minX: 3, maxX: 11, minY: 0, maxY: 5 } } });
  }
  return rows;
}

export function scoreReading(result: Reading, expected: readonly string[]) {
  if (result.error) return result.error.endsWith('BUDGET_EXCEEDED') ? 'stopped' : 'error';
  const tokens = result.tokens;
  if (!tokens) return 'error';
  if (tokens.includes('?')) return 'uncertain';
  return tokens.length === expected.length && tokens.every((t, i) => t === expected[i])
    ? 'exact' : 'wrong';
}

type Row<T> = TrainingExample<PixelCoord[], PixelCoord[], T>;

function evidence(input: Observation, library: ProcedureLibrary) {
  const e = projectExterior(input, library);
  if (!e.ok) throw new Error('Teaching projection failed: ' + e.error);
  return e;
}

function judge(actual: unknown, allowed: readonly Action[], ok: boolean): OutputEvaluation {
  const exactMatch = ok && allowed.includes(actual as Action);
  return { exactMatch, score: Number(exactMatch), failureTags: exactMatch ? [] : ['view_miss'],
    summary: exactMatch ? 'Accepted view' : 'View did not recover the string' };
}

// A separate, teacher-designed question on two groups of points, including ties.
// No action tokens, images of letters or view choices appear in this lesson.
export function pointLesson(): Row<boolean>[] {
  const points = (n: number, y: number) => Array.from({length: n}, (_, x) => ({ x, y }));
  return [[0, 4], [4, 0], [0, 0], [3, 3], [2, 5], [5, 2], [5, 4], [4, 5], [1, 2], [2, 1]]
    .map(([a, b], i) => ({
      id: 'points-' + i, observation: points(a, 0), query: points(b, 1), expected: a > b,
    }));
}

export function teachViewChoice(library: ProcedureLibrary) {
  const lessons: Row<Action[]>[] = [];
  // Only the teacher may compare all three readouts to the answer.
  const practice = practicePairs().map(({ id, input, expected }) => {
    const e = evidence(input, library);
    const trials = ACTIONS.map(action => {
      const read = readOnce(input, library, action);
      return { ...read, action, score: scoreReading(read, expected) };
    });
    const allowed = trials.filter(t => t.score === 'exact').map(t => t.action);
    if (allowed.length === 0) throw new Error('No working view for ' + id);
    lessons.push({ id, observation: e.dark, query: e.light, expected: allowed });
    return { id, allowed, trials, maskSteps: e.steps, projectionPixels: e.scanned };
  });
  const learner = new ProcedureLearner(viewRegistry, library);
  const choose = () => learner.learnProcedure({
    lessonId: 'VL6a_view', procedureName: 'choose_view', idPrefix: 'VL6_CHOOSE',
    params: [{ name: 'dark', type: 'list<coord>' }, { name: 'light', type: 'list<coord>' }],
    targetReturnType: 'view', trainingExamples: lessons, evaluateOutput: judge,
    validationNotes: 'Finite practice pairs. Inputs are exterior coordinate lists from the VL1 mask and supplied proposal.',
  });
  const first = choose();
  if (first.procedure) return { practice, first, precursor: null, selector: first };
  if (first.status !== 'NO_VALID_CANDIDATE') throw new Error(first.diagnosis);

  const precursor = learner.learnProcedure({
    lessonId: 'VL6a_points', procedureName: 'compare_points', idPrefix: 'VL6_COMPARE',
    params: [{ name: 'a', type: 'list<coord>' }, { name: 'b', type: 'list<coord>' }],
    targetReturnType: 'bool', trainingExamples: pointLesson(), evaluateOutput: evaluateBooleanOutput,
  });
  if (!precursor.procedure) throw new Error(precursor.diagnosis);
  const selector = choose();
  if (!selector.procedure) throw new Error(selector.diagnosis);
  return { practice, first, precursor, selector };
}
