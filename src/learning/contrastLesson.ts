/**
 * Bounded recovery for a lesson with a finite choice of answers.
 * The given scorer must give the same verdict for a repeated choice on a row.
 * Only its pass/fail feedback is used to construct the smaller exercise.
 */
import { DEFAULT_MAX_QUESTIONS, QuestionPolicy, QuestionTrace, questionPredicate } from './disagreement';
import { startRecovery } from './questionValue';
import { reconsider, Reconsideration } from './reconsideration';
import { ProcedureLibrary } from './procedureInterpreter';
import {
  DEFAULT_SYNTHESIS_LIMITS,
  LearningOutcome,
  LessonSynthesisRequest,
  ProcedureLearner,
} from './procedureLearner';
import { AcquiredProcedure, PrimitiveRegistry, ProcScalar } from './procedureTypes';

export interface ContrastLesson {
  readonly choice: ProcScalar;
  readonly rows: readonly { index: number; passed: boolean }[];
}

export interface ContrastStep {
  readonly groups: readonly number[][];
  readonly exercise?: ContrastLesson;
  readonly helper?: LearningOutcome;
  readonly retry?: LearningOutcome;
  readonly questioning?: QuestionTrace;
  /** The original failed retry remains available even if substitution repairs it. */
  readonly reconsideration?: Reconsideration;
  readonly accepted: boolean;
  readonly reason: string;
}

export interface ContrastResult extends ContrastStep {
  readonly initial: LearningOutcome;
  /** Separate from acceptance on the finite parent teaching set. */
  readonly provisional?: AcquiredProcedure['validationScope']['provisional'];
  /** If present, the outer verdict describes the whole trial. */
  readonly second?: ContrastStep;
}

export interface ContrastOptions {
  readonly reconsider?: boolean;
  /** Allow one further exercise after an improving retry and a failed sweep. */
  readonly residual?: boolean;
}

export function acceptedParent(result: ContrastResult) {
  if (!result.accepted) return undefined;
  const step = result.second ?? result;
  return step.reconsideration?.procedure ?? step.retry?.procedure ?? result.initial.procedure;
}

/** Count every fit, including the provisional fits used to ask questions.
 * Votes run outside the synthesis counter and are reported separately. */
export function contrastWork(result: ContrastResult) {
  let candidates = result.initial.candidatesEvaluated;
  let executions = result.initial.executionsUsed;
  let votes = 0, questions = 0, preferenceExecutions = 0;
  let valueExecutions = 0, valueSteps = 0;
  let pairComparisons = 0, pairSteps = 0;
  for (const step of [result, result.second]) {
    if (!step) continue;
    if (step.questioning) {
      for (const round of step.questioning.rounds) {
        candidates += round.candidates + (round.value?.feedback?.candidates ?? 0);
        executions += round.executions + (round.value?.feedback?.executions ?? 0);
        votes += round.voteExecutions;
        preferenceExecutions += round.opening?.executions ?? 0;
        valueExecutions += round.value?.executions ?? 0;
        valueSteps += round.value?.steps ?? 0;
        pairComparisons += round.value?.review?.comparisons ?? 0;
        pairSteps += round.value?.review?.steps ?? 0;
        if (round.selected) questions++;
      }
    } else if (step.helper) {
      candidates += step.helper.candidatesEvaluated;
      executions += step.helper.executionsUsed;
    }
    candidates += (step.retry?.candidatesEvaluated ?? 0) + (step.reconsideration?.candidates ?? 0);
    executions += (step.retry?.executionsUsed ?? 0) + (step.reconsideration?.executions ?? 0);
  }
  return { questions, candidates, executions, votes, ...(preferenceExecutions ? { preferenceExecutions } : {}),
    ...(pairComparisons ? { pairComparisons, pairSteps } : {}),
    ...(valueExecutions ? { valueExecutions, valueSteps } : {}) };
}

// Partition by output, never by whether the prediction was correct. An error
// occupies its own slot and is never a successful choice for a sublesson.
function derive(groups: number[][], scores: Map<number, boolean>[], choices: ProcScalar[]) {
  for (const group of groups.slice().sort((a, b) => b.length - a.length)) {
    if (group.length < 2) continue;
    let best = -1,
      count = 0;
    for (const choice of scores[group[0]].keys()) {
      const hits = group.filter((i) => scores[i].get(choice)).length;
      if (hits > count) {
        count = hits;
        best = choice;
      }
    }
    if (!count || count === group.length) continue;
    return {
      choice: choices[best],
      rows: group.map((index) => ({ index, passed: scores[index].get(best)! })),
    };
  }
  return undefined;
}

export function learnWithContrast<O, Q, T>(
  registry: PrimitiveRegistry,
  library: ProcedureLibrary,
  task: LessonSynthesisRequest<O, Q, T>,
  policy?: QuestionPolicy<O, Q>,
  options: ContrastOptions = {},
): ContrastResult {
  const choices = Array.from(
    new Set(registry.constants.filter((c) => c.type === task.targetReturnType).map((c) => c.value)),
  );
  if (choices.length < 2 || !task.trainingExamples.length) {
    throw new Error('A contrast lesson needs examples and at least two declared choices');
  }
  const deadline = Date.now() + (task.limits?.maxWallMs ?? DEFAULT_SYNTHESIS_LIMITS.maxWallMs);
  let left = task.limits?.maxCandidates ?? DEFAULT_SYNTHESIS_LIMITS.maxCandidates;
  const remaining = () => ({ ...task.limits, maxCandidates: left, maxWallMs: deadline - Date.now() });
  // Failed attempts and unused helpers never enter the caller's library.
  const trial = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  trial.importFreeze(library.exportFreeze(), registry);
  const learner = new ProcedureLearner(registry, trial);
  const sweepEnabled = !!(options.residual || options.reconsider);
  let questionsLeft = policy?.maxQuestions ?? DEFAULT_MAX_QUESTIONS;
  const recovery = startRecovery(policy?.value, policy?.recovery);

  // Only a completed search supplies a partition. Each new exercise uses
  // predictions from its own search, including previously correct rows.
  function observe(track?: string) {
    const scores = task.trainingExamples.map(() => new Map<number, boolean>());
    const traces = task.trainingExamples.map(() => [] as number[]);
    const outcome = learner.learnProcedure({
      ...task,
      ...(track ? { trackFailureUsing: track } : {}),
      limits: remaining(),
      trainingExamples: task.trainingExamples.map((ex, i) => ({ ...ex, expected: i })),
      evaluateOutput(actual, index, ok, code) {
        const result = task.evaluateOutput(actual, task.trainingExamples[index].expected, ok, code);
        const choice = ok ? choices.indexOf(actual as ProcScalar) : -1;
        if (ok && choice < 0) throw new Error('Prediction outside the finite choice set');
        traces[index].push(choice);
        if (choice >= 0) scores[index].set(choice, result.exactMatch);
        return result;
      },
    });
    left -= outcome.candidatesEvaluated;
    if (outcome.status !== 'NO_VALID_CANDIDATE') return { outcome, groups: [] };
    const partitions = new Map<string, number[]>();
    traces.forEach((trace, i) => {
      if (trace.length !== outcome.candidatesEvaluated) throw new Error('Incomplete prediction trace');
      const key = trace.join(',');
      if (!partitions.has(key)) partitions.set(key, []);
      partitions.get(key)!.push(i);
    });
    const groups = [...partitions.values()];
    const exercise = derive(groups, scores, choices);
    return { outcome, groups, exercise };
  }

  const first = observe();
  const initial = first.outcome;
  if (initial.procedure) {
    library.importFreeze(trial.exportFreeze(), registry);
    return { initial, groups: [], accepted: true, reason: 'direct' };
  }
  if (initial.status !== 'NO_VALID_CANDIDATE') {
    return { initial, groups: [], accepted: false, reason: initial.status };
  }

  function step(
    evidence: ReturnType<typeof observe>,
    previous?: ContrastLesson,
  ): ContrastStep & { second?: ContrastStep } {
    const { groups, exercise } = evidence;
    const base = { groups, exercise, accepted: false };
    if (!exercise) return { ...base, reason: 'no conflicting group' };
    if (previous && exercise.rows.length === previous.rows.length &&
        exercise.rows.every((r, i) => r.index === previous.rows[i].index && r.passed === previous.rows[i].passed)) {
      return { ...base, reason: 'repeated exercise' };
    }
    if (left <= 0 || Date.now() >= deadline) return { ...base, reason: 'budget before helper' };
    const lesson: LessonSynthesisRequest<O, Q, boolean> = {
      params: task.params,
      targetReturnType: 'bool',
      limits: remaining(),
      lessonId: task.lessonId + (previous ? '_contrast_2' : '_contrast'),
      procedureName: previous ? 'predict_success_2' : 'predict_success',
      idPrefix: 'CONTRAST',
      includeAlternativeBodies: sweepEnabled,
      trainingExamples: exercise.rows.map(({ index, passed }) => {
        const { id, observation, query } = task.trainingExamples[index];
        return { id, observation, query, expected: passed };
      }),
      evaluateOutput(actual, expected, ok) {
        const exactMatch = ok && actual === expected;
        return { exactMatch, score: Number(exactMatch), failureTags: [], summary: 'Contrast check' };
      },
      validationNotes:
        'Predict whether a previously tried choice worked on rows that previous predictions treated alike.',
    };
    const active = policy && questionPredicate(registry, trial, lesson,
      { ...policy, opener: previous ? undefined : policy.opener, maxQuestions: questionsLeft }, deadline, recovery);
    if (active) questionsLeft -= active.trace.rounds.filter(r => r.selected).length;
    const helper = active?.helper ?? learner.learnProcedure(lesson);
    const attempt = { ...base, helper, ...(active ? { questioning: active.trace } : {}) };
    if (!helper.procedure) return { ...attempt, reason: helper.status };
    left = active?.left ?? left - helper.candidatesEvaluated;
    if (active?.trace.stop === 'budget' || left <= 0 || Date.now() >= deadline) {
      return { ...attempt, reason: 'budget before retry' };
    }
    // A failed retry stores diagnostics against the original helper binding.
    // Do not carry those dormant failures over to a different binding.
    const prior = sweepEnabled ? trial.exportFreeze() : undefined;
    const follow = options.residual && !previous ? observe(helper.procedure.id) : undefined;
    const retry = follow?.outcome ?? learner.learnProcedure({
      ...task,
      ...(prior ? { trackFailureUsing: helper.procedure.id } : {}),
      limits: remaining(),
    });
    if (!follow) left -= retry.candidatesEvaluated;
    if (prior && retry.status === 'NO_VALID_CANDIDATE' && retry.bestFailureUsing) {
      trial.importFreeze(prior, registry);
      const sweep = reconsider(registry, trial, task, helper, retry, retry.bestFailureUsing, left, deadline);
      left -= sweep.candidates;
      const checked = { ...attempt, retry, reconsideration: sweep };
      if (sweep.procedure) return { ...checked, accepted: true, reason: 'reconsidered' };
      if (sweep.stop !== 'complete') return { ...checked, reason: sweep.stop };

      // The retry evidence belongs to the original helper. The sweep left
      // the last alternative in the scratch library, so restore that binding.
      const bestBefore = initial.topFailedCandidates[0]?.passedCount ?? 0;
      if (follow && retry.bestFailureUsing.passedCount > bestBefore) {
        trial.importFreeze(prior, registry);
        const second = step(follow, exercise);
        const parent = second.reconsideration?.procedure ?? second.retry?.procedure;
        const used = second.helper?.procedure && parent?.dependencyIds.includes(second.helper.procedure.id);
        return {
          ...checked, second, accepted: second.accepted,
          reason: !second.accepted ? second.reason : used ? 'decomposed' : 'retry without second helper',
        };
      }
      return { ...checked, reason: retry.status };
    }
    if (!retry.procedure) return { ...attempt, retry, reason: retry.status };
    if (previous && Date.now() >= deadline) return { ...attempt, retry, reason: 'TIMEOUT' };
    if (!previous && !retry.procedure.dependencyIds.includes(helper.procedure.id)) {
      return { ...attempt, retry, reason: 'helper unused' };
    }
    return { ...attempt, retry, accepted: true, reason: 'composed' };
  }

  let result: ContrastResult = { initial, ...step(first) };
  const parent = acceptedParent(result);
  if (parent) {
    // A discarded helper must not mark the saved parent. Follow only the
    // actual dependencies, including a first helper used through the second.
    if (policy?.assessFinalists) {
      const pending = new Set(parent.dependencyIds);
      let provisional: ContrastResult['provisional'];
      for (const id of pending) {
        const dependency = trial.getProcedure(id)!;
        dependency.dependencyIds.forEach(d => pending.add(d));
        const warning = dependency.validationScope.provisional;
        if (warning === 'UNRESOLVED_CAP_REACHED' || !provisional) provisional = warning;
      }
      if (provisional) {
        const procedure = trial.addProcedure({
          ...parent,
          validationScope: { ...parent.validationScope, provisional },
        }, registry);
        const final = result.second ?? result;
        const updated = final.reconsideration?.procedure
          ? { reconsideration: { ...final.reconsideration, procedure } }
          : { retry: { ...final.retry!, procedure } };
        result = { ...result, provisional, ...(result.second ? { second: { ...final, ...updated } } : updated) };
      }
    }
    const saved = trial.exportFreeze();
    if (result.second) {
      // Publish only the new programs reached from the final solution.
      // Trial failure records may reference discarded helpers.
      const original = library.exportFreeze();
      const keep = new Set(original.procedures.map(p => p.id));
      function include(id: string) {
        if (keep.has(id)) return;
        keep.add(id);
        const proc = trial.getProcedure(id);
        if (!proc) throw new Error('Missing trial dependency ' + id);
        proc.dependencyIds.forEach(include);
      }
      include(parent.id);
      library.importFreeze({ ...saved, procedures: saved.procedures.filter(p => keep.has(p.id)),
        dormantFailures: original.dormantFailures }, registry);
    } else {
      library.importFreeze(saved, registry);
    }
  }
  return result;
}
