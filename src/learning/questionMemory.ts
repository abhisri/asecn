/** Learn a question from the final predictions of a previous exercise.
 * Solver labels and the previous answer library stay outside this lesson. */
import type { FinalistAssessment } from './disagreement';
import { executeProcedure, extractDependencies, ProcedureLibrary, validateProcExpr } from './procedureInterpreter';
import { DEFAULT_SYNTHESIS_LIMITS, LearningOutcome, ProcedureLearner } from './procedureLearner';
import type { PredictionRequest, PrimitiveRegistry, ProcExpr, ProcParamSpec } from './procedureTypes';

export interface SplitObservation {
  readonly input: PredictionRequest;
  readonly provisional: boolean;
  readonly split: boolean;
}

/** A standalone Boolean expression used only to nominate an input. */
export interface QuestionPreference {
  readonly domainId: string;
  readonly floorVersion: string;
  readonly params: readonly ProcParamSpec[];
  readonly body: ProcExpr;
}

export function compatiblePreference(pref: QuestionPreference, params: readonly ProcParamSpec[],
    registry: PrimitiveRegistry) {
  if (pref.domainId !== registry.domainId || pref.floorVersion !== registry.floorVersion ||
      params.length !== pref.params.length || params.some((p, i) => p.type !== pref.params[i].type) ||
      extractDependencies(pref.body).length) return false;
  const empty = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  const check = validateProcExpr(pref.body, pref.params, empty, registry);
  return check.ok && check.inferredType === 'bool';
}

export interface PreferenceFit {
  fits: LearningOutcome[];
  verification: { executions: number; steps: number };
  stop: 'no evidence' | 'budget' | 'fit failed' | 'verification failed' | 'direct' | 'partitioned';
  preference?: QuestionPreference;
}

export function learnQuestionPreference(registry: PrimitiveRegistry, params: readonly ProcParamSpec[],
    assessment?: FinalistAssessment): PreferenceFit {
  const fits: LearningOutcome[] = [];
  const verification = { executions: 0, steps: 0 };
  const record = { fits, verification };
  const rows = assessment?.observations;
  if (assessment?.status !== 'UNRESOLVED_CAP_REACHED' || !assessment.atLimit || assessment.incomplete ||
      !rows?.length || rows.filter(r => r.split).length !== assessment.splits ||
      !assessment.splits || !rows.some(r => !r.split)) return { ...record, stop: 'no evidence' };

  const deadline = Date.now() + DEFAULT_SYNTHESIS_LIMITS.maxWallMs;
  let left = DEFAULT_SYNTHESIS_LIMITS.maxCandidates;
  const empty = () => new ProcedureLibrary(registry.domainId, registry.floorVersion);
  const exhausted = () => Date.now() >= deadline || left <= 0;
  function fit(name: string, data: SplitObservation[], target: 'split' | 'provisional') {
    if (!data.length || exhausted()) return;
    const result = new ProcedureLearner(registry, empty()).learnProcedure({
      lessonId: name, procedureName: name, idPrefix: 'QUESTION', params, targetReturnType: 'bool',
      trainingExamples: data.map(({ input, ...row }, index) => ({
        id: String(index), observation: input.observation, query: input.query, expected: row[target],
      })),
      limits: { maxCandidates: left, maxWallMs: deadline - Date.now() },
      evaluateOutput(actual, expected, ok) {
        const exactMatch = ok && actual === expected;
        return { exactMatch, score: Number(exactMatch), failureTags: [], summary: '' };
      },
    });
    left -= result.candidatesEvaluated;
    fits.push(result);
    return result.procedure?.body;
  }

  let body = fit('predict_split', rows, 'split');
  if (!body && fits[0]?.status === 'NO_VALID_CANDIDATE') {
    // The old representative's prediction partitions the examples. Relearn
    // the partition itself so no old binding is needed at application time.
    const cond = fit('predict_partition', rows, 'provisional');
    const thenBranch = cond && fit('split_when_true', rows.filter(r => r.provisional), 'split');
    const elseBranch = thenBranch && fit('split_when_false', rows.filter(r => !r.provisional), 'split');
    if (cond && thenBranch && elseBranch) body = { kind: 'if', cond, thenBranch, elseBranch, type: 'bool' };
  }
  if (!body) return { ...record, stop: exhausted() ? 'budget' : 'fit failed' };
  const library = empty();
  for (const row of rows) {
    if (Date.now() >= deadline) return { ...record, stop: 'budget' };
    const prediction = executeProcedure(body, params, row.input, library, registry);
    verification.executions++;
    verification.steps += prediction.stepsUsed;
    if (!prediction.ok || prediction.value !== row.split) return { ...record, stop: 'verification failed' };
  }
  if (Date.now() >= deadline) return { ...record, stop: 'budget' };
  return {
    ...record, stop: fits.length === 1 ? 'direct' : 'partitioned',
    preference: { domainId: registry.domainId, floorVersion: registry.floorVersion, params, body },
  };
}
