/** VL6b teaching by conflicts between observations. The teacher grades the
 * existing reader's outputs, never labels a scene with a preferred column. */
import { ProcedureLibrary } from '../../learning/procedureInterpreter';
import { ProcedureLearner } from '../../learning/procedureLearner';
import { OutputEvaluation } from '../../learning/procedureTypes';
import { evaluateBooleanOutput } from './visualPrimitives';
import { renderVl5StringScene, Vl5GlyphToken } from './vl5StringCurriculum';
import { ACTIONS, Action, readOnce } from './vl6ViewChoice';
import { Exercise, practicePairs, scoreReading } from './vl6ViewCurriculum';
import { COLUMNS, Column, Evidence, Observer, POLICY, evidenceRegistry, loadEvidenceLibrary, sourceFor } from './vl6ActiveEvidence';

// A solid outer bar can be a letter or background. Mirror the layout as
// well as the symbol, keeping the crop and all exterior pixels paired.
function twins(height: number, strip: number, inner: number, shape: Vl5GlyphToken,
               mirror: boolean, practice: boolean): Exercise[] {
  const width = strip + inner;
  const x = (left: number, w: number) => mirror ? width - left - w : left;
  const other = mirror && shape === 'L' ? 'MIRROR_L' : mirror && shape === 'MIRROR_L' ? 'L' : shape;
  const expected = mirror ? [other, 'I'] : ['I', other];
  const proposal = { minX: mirror ? 0 : strip, maxX: mirror ? inner - 1 : width - 1,
    minY: 0, maxY: height - 1 };
  const low = practice ? 23 : 37, high = practice ? 232 : 218;
  return [false, true].map(reversed => {
    const id = [height, strip, inner, shape, Number(mirror), Number(reversed)].join('-');
    const { image } = renderVl5StringScene({
      id, width, height, polarity: reversed ? 'light_on_dark' : 'dark_on_light',
      fgIntensity: reversed ? high : low, bgIntensity: reversed ? low : high,
      glyphs: [
        {shape:'I', x0: reversed ? x(strip + Math.floor(inner/2) - 2, 3) : x(0, strip),
          y0:0, width:reversed ? 3 : strip, height},
        {shape:other, x0:x(width - (reversed ? 4 : 3), 3), y0:0, width:3, height},
      ], expectedLtrTokens: expected, note:'',
    });
    return { id, input:{image, proposal}, expected };
  });
}

export function teachingScenes(): Exercise[] {
  const rows: Exercise[] = [];
  for (const h of [4, 5]) for (const mirror of [false,true]) {
    rows.push(...twins(h, 3, 11, 'I', mirror, true));
  }
  // Reuse earlier pairs. Keep both clipped polarities and wide blank margins.
  return rows.concat(practicePairs().filter((_, i) => i % 5 < 3));
}

export function transferScenes(): Exercise[] {
  const rows: Exercise[] = [];
  for (const h of [4, 6, 7]) for (const strip of [2, 4]) {
    for (const shape of ['I','L','O','MIRROR_L'] as const) for (const mirror of [false,true]) {
      rows.push(...twins(h, strip, 13, shape, mirror, false));
    }
  }
  return rows;
}

// Move the light I up to the crop boundary. The first interior column now
// matches the white gap in the original dark-on-light picture.
export function shiftedProbe(): Exercise {
  const id = 'shifted-I', expected = ['I', 'L'];
  const { image } = renderVl5StringScene({
    id, width:12, height:6, polarity:'light_on_dark', bgIntensity:22, fgIntensity:236,
    glyphs:[
      {shape:'I', x0:3, y0:0, width:3, height:6},
      {shape:'L', x0:8, y0:1, width:3, height:4},
    ], expectedLtrTokens:expected, note:'',
  });
  return {id, input:{image, proposal:{minX:3, maxX:11, minY:0, maxY:5}}, expected};
}

function accepts<T extends string>(actual: unknown, expected: readonly T[], ok: boolean): OutputEvaluation {
  const hit = ok && expected.includes(actual as T);
  return { exactMatch:hit, score:Number(hit), failureTags:hit ? [] : ['incompatible'],
    summary:hit ? 'Compatible with observation' : 'No compatible response' };
}

type Trial = { evidence: Evidence; allowed: Action[] };
function buckets<T extends Trial>(rows: T[]) {
  const groups = new Map<string,T[]>();
  for (const row of rows) {
    const key = JSON.stringify(row.evidence);
    const bucket = groups.get(key) ?? [];
    bucket.push(row);
    groups.set(key, bucket);
  }
  return [...groups.values()];
}

function common(rows: Trial[]) {
  return ACTIONS.filter(a => rows.every(r => r.allowed.includes(a)));
}

const inputs = [{name:'dark',type:'list<coord>'}, {name:'light',type:'list<coord>'}];

export function teachEvidence(library: ProcedureLibrary, scenes = teachingScenes()) {
  const learner = new ProcedureLearner(evidenceRegistry, library);
  const practice = scenes.map(({id,input,expected}) => {
    const source = sourceFor(input);
    const first = new Observer(library, source);
    const trials = ACTIONS.map(action => {
      const result = readOnce(input, library, action);
      return { ...result, action, score: scoreReading(result, expected) };
    });
    const allowed = trials.filter(t => t.score === 'exact').map(t => t.action);
    if (!allowed.length) throw new Error('Reader cannot solve this exercise under any action: ' + id);
    return { id, source, first, evidence:first.initial, allowed, trials };
  });

  const learnAction = (rows: Trial[], prefix: string) => learner.learnProcedure({
    lessonId:prefix, procedureName:'choose_view', idPrefix:prefix, params:inputs, targetReturnType:'view',
    trainingExamples:rows.map(({evidence,allowed},i) =>
      ({id:String(i), observation:evidence.dark, query:evidence.light, expected:allowed})),
    evaluateOutput:accepts<Action>,
  });
  const initial = learnAction(practice, 'VL6_EXTERIOR');
  if (initial.status !== 'NO_VALID_CANDIDATE') throw new Error(initial.diagnosis);

  // A conflict requires disjoint acceptable *actions*, not different labels.
  // The same grouping rule evaluates each available observation during teaching.
  const groups = buckets(practice).map(group => {
    const conflict = !common(group).length;
    const inputs = group.map(r => r.id);
    const probes = conflict ? COLUMNS.map(col => {
      const results = group.map(r => {
        const sensor = new Observer(library, r.source);
        return {id:r.id, evidence:sensor.look(col), allowed:r.allowed, pixels:sensor.extraPixels, steps:sensor.steps};
      });
      return {col, results, separates:buckets(results).every(rows => common(rows).length > 0)};
    }) : [];
    return {group, conflict, inputs, probes};
  });

  const teachGate = (student: ProcedureLearner, cases: Trial[][]) => student.learnProcedure({
    lessonId:'VL6b_conflict', procedureName:'needs_more_evidence', idPrefix:'VL6_ASK',
    params:inputs, targetReturnType:'bool', evaluateOutput:evaluateBooleanOutput,
    trainingExamples:cases.map((group,i) => ({
      id:String(i), observation:group[0].evidence.dark, query:group[0].evidence.light, expected:!common(group).length,
    })),
  });
  // Same distinct inputs to the gate. Withhold the second experience in
  // each conflicting group, and teach a separate copy of the original library.
  const control = new ProcedureLearner(evidenceRegistry, loadEvidenceLibrary(library.exportFreeze()));
  const withoutConflicts = teachGate(control, groups.map(g => g.conflict ? g.group.slice(0,1) : g.group));
  const ask = teachGate(learner, groups.map(g => g.group));
  if (ask.procedure?.id !== POLICY.ask) throw new Error(ask.diagnosis);

  const conflicts = groups.filter(g => g.conflict);
  const locations = conflicts.map(({group,probes},i) => {
    const expected = probes.filter(p => p.separates).map(p => p.col);
    if (!expected.length) throw new Error('All offered columns leave a conflict');
    return {id:String(i), observation:group[0].first.bounds(), query:group[0].source.proposal, expected};
  });
  const where = learner.learnProcedure({
    lessonId:'VL6b_location', procedureName:'choose_column', idPrefix:'VL6_WHERE',
    params:[{name:'observed',type:'option<bounds>'},{name:'box',type:'option<bounds>'}],
    targetReturnType:'column', trainingExamples:locations, evaluateOutput:accepts<Column>,
  });
  if (where.procedure?.id !== POLICY.where) throw new Error(where.diagnosis);
  const samples = conflicts.flatMap(({group,probes},i) => {
    const chosen = group[0].first.call<Column>(POLICY.where, locations[i].observation, locations[i].query);
    return probes.find(p => p.col === chosen)!.results;
  });
  const resolve = learnAction(samples,'VL6_DECIDE');
  if (resolve.procedure?.id !== POLICY.decide) throw new Error(resolve.diagnosis);
  return {
    initial, withoutConflicts, ask, where, resolve,
    practice:practice.map(({id,trials,allowed,first}) => ({id,trials,allowed,steps:first.steps})),
    groups:groups.map(({inputs,conflict,probes}) => ({inputs,conflict,probes})),
  };
}
