/** Active choice among equally successful Boolean programs. Only the domain
 * can authorize a family of variations that preserve the answer. */
import { buildOpMap, executeProcedure, ProcedureLibrary } from './procedureInterpreter';
import {
  DEFAULT_SYNTHESIS_LIMITS,
  LearningOutcome,
  LessonSynthesisRequest,
  ProcedureLearner,
} from './procedureLearner';
import { PredictionRequest, PrimitiveRegistry } from './procedureTypes';
import { compatiblePreference, QuestionPreference, SplitObservation } from './questionMemory';
import { rankQuestions, RecoveryPolicy, startRecovery, ValuePolicy, ValueTrace } from './questionValue';
import type { PairPolicy } from './cooccurrence';

export interface Variant<O, Q> {
  readonly source: number;
  readonly change: string;
  readonly input: PredictionRequest<O, Q>;
}

export const DEFAULT_MAX_QUESTIONS = 4;

export interface QuestionPolicy<O, Q> {
  readonly variants: (inputs: readonly PredictionRequest<O, Q>[]) => Iterable<Variant<O, Q>>;
  /** 'first' is an order-only comparison using the same stream. */
  readonly selection?: 'disagreement' | 'first';
  readonly maxQuestions?: number;
  readonly maxProposals?: number;
  /** Allow one ordinary scan of the final fit even when no answers remain. */
  readonly assessFinalists?: boolean;
  /** Save only observations and terminal predictions for a later lesson. */
  readonly recordSplits?: boolean;
  /** Spend at most the first answer on this preference. */
  readonly opener?: QuestionPreference | 'first' | { source: number; change: string };
  /** Rank the bounded batch from its votes alone, before inheriting any answer. */
  readonly value?: ValuePolicy;
  /** Compare forecasts to the answer only after paying for the selection. */
  readonly recovery?: RecoveryPolicy;
  /** Check the proposed forecast using only unlabelled votes before selection. */
  readonly check?: PairPolicy;
}

export interface FinalistAssessment {
  status: 'UNRESOLVED_CAP_REACHED' | 'AGREEMENT_ON_TESTED' | 'INCOMPLETE';
  atLimit: boolean;
  proposals: number;
  splits: number;
  /** Index and transformation refer to the original, unlabelled input stream. */
  witness?: { source: number; change: string; votes: boolean[] };
  observations?: SplitObservation[];
  incomplete?: 'deadline' | 'candidate limit' | 'execution limit' | 'proposal limit' |
    'missing vote' | 'no unused inputs' | 'no rivals';
}

interface Round {
  programs: string[];
  candidates: number;
  executions: number;
  considered: number;
  excluded: number;
  voteExecutions: number;
  voteSteps: number;
  opening?: { used: boolean; executions: number; steps: number };
  value?: ValueTrace;
  selected?: { source: number; change: string; votes: boolean[]; answer: boolean };
}

export interface QuestionTrace {
  rounds: Round[];
  stop: 'fit failed' | 'limit' | 'no disagreement' | 'stream exhausted' | 'budget';
  assessment?: FinalistAssessment;
}

function checkedCount(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('Invalid question budget');
  return n;
}

/** Fit, probe, and repeat from the same pre-lesson state. Contestants cannot
 * call earlier provisional answers. All these fits share one synthesis cap. */
export function questionPredicate<O, Q>(
  registry: PrimitiveRegistry,
  library: ProcedureLibrary,
  request: LessonSynthesisRequest<O, Q, boolean>,
  policy: QuestionPolicy<O, Q>,
  deadline: number,
  recovery = startRecovery(policy.value, policy.recovery),
) {
  const takeFirst = policy.selection === 'first';
  if (policy.value && (takeFirst || policy.opener)) throw Error('Choose one question policy');
  if (policy.check && (!policy.value || typeof policy.value === 'string' || policy.recovery))
    throw Error('Checking needs a single frozen vote predictor');
  const limit = checkedCount(policy.maxQuestions ?? DEFAULT_MAX_QUESTIONS);
  const scan = checkedCount(policy.maxProposals ?? 96);
  const prior = library.exportFreeze();
  const inputs = request.trainingExamples.map(({ observation, query }) => ({ observation, query }));
  const key = ({ observation, query }: PredictionRequest<O, Q>) =>
    JSON.stringify([registry.fingerprintValue(observation), registry.fingerprintValue(query)]);
  const seen = new Set(inputs.map(key));
  const examples = [...request.trainingExamples];
  const ops = buildOpMap(registry);
  const rounds: Round[] = [];
  let left = request.limits?.maxCandidates ?? DEFAULT_SYNTHESIS_LIMITS.maxCandidates;
  const finish = (helper: LearningOutcome, stop: QuestionTrace['stop'], assessment?: FinalistAssessment) => ({
    helper,
    trace: { rounds, stop, ...(assessment && { assessment }) },
    left,
  });

  for (let n = 0; ; n++) {
    const trial = new ProcedureLibrary(registry.domainId, registry.floorVersion);
    trial.importFreeze(prior, registry);
    const helper = new ProcedureLearner(registry, trial).learnProcedure({
      ...request,
      trainingExamples: examples,
      includeAlternativeBodies: true,
      validationNotes:
        n === 0
          ? request.validationNotes
          : [
              request.validationNotes,
              n + ' additional example(s) inherited their labels under a supplied invariance assumption.',
            ]
              .filter(Boolean)
              .join(' '),
      limits: { ...request.limits, maxCandidates: left, maxWallMs: deadline - Date.now() },
    });
    left -= helper.candidatesEvaluated;
    const round: Round = {
      programs: helper.alternatives.map((p) => p.prettyBody),
      candidates: helper.candidatesEvaluated,
      executions: helper.executionsUsed,
      considered: 0,
      excluded: 0,
      voteExecutions: 0,
      voteSteps: 0,
    };
    rounds.push(round);
    if (!helper.procedure) return finish(helper, 'fit failed');
    const atLimit = n >= limit;
    const assess = policy.assessFinalists;
    const m = helper.alternatives.length;
    let proposals = 0, splits = 0;
    let witness: FinalistAssessment['witness'];
    const observations: SplitObservation[] | undefined = atLimit && assess && policy.recordSplits ? [] : undefined;
    function assessment(incomplete?: FinalistAssessment['incomplete']): FinalistAssessment {
      return {
        atLimit, proposals, splits,
        status: witness ? 'UNRESOLVED_CAP_REACHED' : incomplete ? 'INCOMPLETE' : 'AGREEMENT_ON_TESTED',
        ...(witness && { witness }), ...(incomplete && { incomplete }), ...(observations && { observations }),
      };
    }
    const stopped = (reason: 'deadline' | 'candidate limit' | 'execution limit') =>
      finish(helper, 'budget', assess ? assessment(reason) : undefined);
    if (left <= 0) return stopped('candidate limit');
    if (Date.now() >= deadline) return stopped('deadline');
    if (atLimit && !assess) {
      library.importFreeze(trial.exportFreeze(), registry);
      return finish(helper, 'limit');
    }

    // The variant stream and decision rule see only inputs and predictions.
    // With k yes votes out of m, k*(m-k) unordered pairs disagree.
    let best: { proposal: Variant<O, Q>; votes: boolean[]; split: number } | undefined;
    const batch: NonNullable<typeof best>[] = [];
    const opener = n === 0 && !atLimit && !takeFirst ? policy.opener : undefined;
    const opening = opener && (opener === 'first' || 'source' in opener ||
        compatiblePreference(opener, request.params, registry))
      ? { used: false, executions: 0, steps: 0 } : undefined;
    if (opening) round.opening = opening;
    const candidates = policy.variants(inputs)[Symbol.iterator]();
    const visited = new Set(seen);
    let exhausted = false;
    for (let i = 0; i < scan; i++) {
      if (Date.now() >= deadline) return stopped('deadline');
      const next = candidates.next();
      if (next.done) {
        exhausted = true;
        break;
      }
      proposals++;
      const proposal = next.value;
      if (!Number.isSafeInteger(proposal.source) || !inputs[proposal.source])
        throw new RangeError('Unknown variant source');
      const k = key(proposal.input);
      if (visited.has(k)) continue;
      visited.add(k);
      round.considered++;
      if (takeFirst && !atLimit) {
        best = { proposal, votes: [], split: 0 };
        break;
      }
      const votes: boolean[] = [];
      for (const p of helper.alternatives) {
        if (Date.now() >= deadline) return stopped('deadline');
        const prediction = executeProcedure(
          p.body!,
          request.params,
          proposal.input,
          library,
          registry,
          request.limits?.executionBudget,
          ops,
        );
        round.voteExecutions++;
        round.voteSteps += prediction.stepsUsed;
        if ((atLimit || opening || policy.value) && (prediction.errorCode === 'STEP_BUDGET_EXCEEDED' ||
            prediction.errorCode === 'COLLECTION_BUDGET_EXCEEDED' || prediction.errorCode === 'CALL_DEPTH_EXCEEDED')) {
          round.excluded++;
          return stopped('execution limit');
        }
        // A program stopping is not a vote against an answer.
        if (!prediction.ok || typeof prediction.value !== 'boolean') break;
        votes.push(prediction.value);
      }
      if (votes.length !== m) {
        round.excluded++;
        continue;
      }
      const yes = votes.filter(Boolean).length;
      const split = yes * (m - yes);
      // At the cap only predictions are available. Never select, inherit a
      // label, or refit here, even for a maximally informative split.
      if (atLimit) {
        observations?.push({
          input: { observation: proposal.input.observation, query: proposal.input.query },
          provisional: votes[0], split: split > 0,
        });
        if (split) {
          splits++;
          witness ??= { source: proposal.source, change: proposal.change, votes };
        }
        continue;
      }
      if (policy.value) {
        batch.push({ proposal, votes, split });
        continue;
      }
      // A previously unresolved distinction can be invisible to this fit.
      // Keep the ordinary best split as fallback in the same bounded scan.
      if (opening && opener) {
        if (opener === 'first') opening.used = true;
        else if ('source' in opener)
          opening.used = proposal.source === opener.source && proposal.change === opener.change;
        else {
          if (Date.now() >= deadline) return stopped('deadline');
          const test = executeProcedure(opener.body, opener.params, proposal.input, library, registry,
            request.limits?.executionBudget, ops);
          opening.executions++;
          opening.steps += test.stepsUsed;
          if (test.errorCode === 'STEP_BUDGET_EXCEEDED' || test.errorCode === 'COLLECTION_BUDGET_EXCEEDED' ||
              test.errorCode === 'CALL_DEPTH_EXCEEDED') return stopped('execution limit');
          opening.used = test.ok && test.value === true;
        }
        if (opening.used) {
          best = { proposal, votes, split };
          break;
        }
      }
      if (split > (best?.split ?? 0)) best = { proposal, votes, split };
      if (!opening && split === Math.floor((m * m) / 4)) break;
    }
    if (!atLimit && policy.value) {
      round.value = { executions: 0, steps: 0 };
      const winner = rankQuestions(batch.map(({ proposal, votes }) => ({ source: proposal.source, votes })),
        recovery?.value() ?? policy.value, round.value, deadline, request.limits?.executionBudget, !!recovery, policy.check);
      if (typeof winner === 'string') return stopped(winner);
      if (winner >= 0) best = batch[winner];
    }
    if (Date.now() >= deadline) return stopped('deadline');
    if (atLimit || !best) {
      // Do not pull another proposal just to check for end-of-stream.
      let incomplete: FinalistAssessment['incomplete'];
      if (m < 2) incomplete = 'no rivals';
      else if (round.excluded) incomplete = 'missing vote';
      else if (!exhausted) incomplete = 'proposal limit';
      else if (!round.considered) incomplete = 'no unused inputs';
      const evidence = assess ? assessment(incomplete) : undefined;
      const stop = atLimit ? 'limit' : takeFirst ? 'stream exhausted' : 'no disagreement';
      let fitted = helper;
      if (evidence && evidence.status !== 'AGREEMENT_ON_TESTED') {
        const procedure = trial.addProcedure({
          ...helper.procedure,
          validationScope: { ...helper.procedure.validationScope, provisional: evidence.status },
        }, registry);
        fitted = { ...helper, procedure };
      }
      library.importFreeze(trial.exportFreeze(), registry);
      return finish(fitted, stop, evidence);
    }
    const { source, change, input } = best.proposal;
    // Only now inherit the label. This is justified by the caller's invariance
    // assumption and supplies no independent ground truth.
    const answer = request.trainingExamples[source].expected;
    round.selected = { source, change, votes: best.votes, answer };
    if (recovery && round.value) {
      const update = recovery.observe(round.value, best.votes, answer, n + 1 < limit, left, deadline,
        request.limits?.executionBudget);
      left -= update?.candidates ?? 0;
      if (update?.stop) return stopped(update.stop);
    }
    seen.add(key(input));
    examples.push({
      id: 'variant-' + n,
      observation: input.observation,
      query: input.query,
      expected: answer,
    });
  }
}
