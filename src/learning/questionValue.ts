/** Predict whether a contender will lose its place once a question is answered.
 * A vote is described only by its agreement with other unlabelled predictions. */
import type { QuestionTrace } from './disagreement';
import { PairPolicy, pairReader, PairWork } from './cooccurrence';
import { buildOpMap, executeProcedure, ProcedureLibrary } from './procedureInterpreter';
import { ProcedureLearner, SynthesisLimits } from './procedureLearner';
import { compatiblePreference, QuestionPreference } from './questionMemory';
import { ExecutionBudget, PrimitiveRegistry, ProcExpr, TrainingExample } from './procedureTypes';

const fields = ['peerFor', 'peerAgainst', 'variantFor', 'variantAgainst', 'batchFor', 'batchAgainst'] as const;
type Counts = Record<typeof fields[number], number>;
type Ballot = { source: number; votes: readonly boolean[] };
export type ValuePolicy = 'record' | 'majority' | QuestionPreference;
type Outcome = TrainingExample<Counts, null, boolean>;
export type RecoveryPolicy = { mode: 'switch' } | { mode: 'refit'; history: readonly Outcome[] };
export interface ValueTrace {
  executions: number;
  steps: number;
  counts?: Counts[];
  score?: number;
  forecast?: boolean[];
  ordinaryChoice?: boolean;
  feedback?: Feedback;
  review?: PairWork & {
    proposal: number;
    votes: readonly boolean[];
    forecast: boolean[];
    action: 'trust' | 'replace' | 'same' | 'abstain' | 'interrupted';
  };
}

// The same six observations and numeric comparisons are available on every task.
const comparisons: Record<string, (a: number, b: number) => boolean> = {
  lt: (a, b) => a < b, le: (a, b) => a <= b, gt: (a, b) => a > b,
  ge: (a, b) => a >= b, eq_num: (a, b) => a === b,
};
const registry: PrimitiveRegistry = {
  domainId: 'question-value', floorVersion: 'counts-1',
  operations: [
    ...fields.map(op => ({
      op, family: 'input_access' as const, argTypes: ['counts'], returnType: 'num',
      description: op, execute: ([c]: readonly unknown[]) => (c as Counts)[op],
    })),
    ...Object.entries(comparisons).map(([op, compare]) => ({
      op, family: 'scalar_logic' as const, role: 'comparison' as const, argTypes: ['num', 'num'],
      returnType: 'bool', description: op,
      execute: ([a, b]: readonly unknown[]) => compare(a as number, b as number),
    })),
  ],
  constants: [0, 1].map(value => ({ type: 'num', value })),
  listElementType: () => null, makeListType: t => 'list<' + t + '>', fingerprintValue: v => JSON.stringify(v),
};
const params = [{ name: 'vote', type: 'counts' }];
const empty = () => new ProcedureLibrary(registry.domainId, registry.floorVersion);

/** Across programs for this proposal, and across inputs for this program.
 * Exclude the vote under consideration from all three populations. */
export function describeVotes(rows: readonly Ballot[]): Counts[][] {
  const tally = () => ({ size: 0, yes: rows[0].votes.map(() => 0) });
  if (!rows.length) return [];
  const batch = tally(), sources = new Map<number, ReturnType<typeof tally>>();
  for (const { source, votes } of rows) {
    if (!votes.length || votes.length !== batch.yes.length) throw Error('Incomplete ballot');
    if (!sources.has(source)) sources.set(source, tally());
    for (const group of [batch, sources.get(source)!]) {
      group.size++;
      votes.forEach((v, i) => { if (v) group.yes[i]++; });
    }
  }
  return rows.map(({ source, votes }) => {
    const group = sources.get(source)!;
    const yes = votes.filter(Boolean).length;
    return votes.map((v, i) => {
      const against = (n: number, positive: number) => v ? n - positive : positive;
      const peerAgainst = against(votes.length, yes);
      const variantAgainst = against(group.size, group.yes[i]);
      const batchAgainst = against(batch.size, batch.yes[i]);
      return {
        peerFor: votes.length - 1 - peerAgainst, peerAgainst,
        variantFor: group.size - 1 - variantAgainst, variantAgainst,
        batchFor: batch.size - 1 - batchAgainst, batchAgainst,
      };
    });
  });
}

/** Only selected questions have answers. The inverted outcome is a negative control. */
export function learnQuestionValue(trace: QuestionTrace, invert = false) {
  const trainingExamples = trace.rounds.flatMap(({ selected, value }, round) => {
    if (!selected) return [];
    if (!value?.counts || value.counts.length !== selected.votes.length) throw Error('Missing vote counts');
    return value.counts.map((observation, i) => ({
      id: round + '-' + i, observation, query: null, expected: (selected.votes[i] !== selected.answer) !== invert,
    }));
  });
  if (new Set(trainingExamples.map(e => e.expected)).size < 2) throw Error('Need both outcomes');
  const fit = fitVotes(trainingExamples);
  const model = fit.procedure && {
    domainId: registry.domainId, floorVersion: registry.floorVersion, params, body: fit.procedure.body,
  };
  return { trainingExamples, fit, model };
}

function fitVotes(trainingExamples: readonly Outcome[], limits?: Partial<SynthesisLimits>) {
  return new ProcedureLearner(registry, empty()).learnProcedure({
    lessonId: 'question_value', procedureName: 'predict_outcome', idPrefix: 'VOTE',
    params, targetReturnType: 'bool', trainingExamples, limits,
    evaluateOutput(actual, expected, ok) {
      const exactMatch = ok && actual === expected;
      return { exactMatch, score: Number(exactMatch), failureTags: [], summary: '' };
    },
  });
}

/** A zero estimate leaves the usual split rule in control. Break ties in
 * favour of the larger split, then the earlier input in the stream. */
export function rankQuestions(rows: readonly Ballot[], policy: ValuePolicy, trace: ValueTrace,
    deadline: number, budget?: ExecutionBudget, explain = false,
    check?: PairPolicy): number | 'deadline' | 'execution limit' {
  if (check && typeof policy === 'string') throw Error('Checking needs a vote predictor');
  const counts = describeVotes(rows);
  const library = empty(), ops = buildOpMap(registry);
  if (typeof policy !== 'string' && !compatiblePreference(policy, params, registry))
    throw Error('Incompatible question value procedure');
  let best = -1, high = 0, split = 0;
  let ordinary = -1, largest = 0;
  for (const [i, row] of counts.entries()) {
    const forecast = (explain || check) && typeof policy !== 'string' ? [] as boolean[] : undefined;
    let score = 0;
    for (const observation of row) {
      if (Date.now() >= deadline) return 'deadline';
      if (policy === 'record') continue;
      if (policy === 'majority') {
        if (observation.variantAgainst > observation.variantFor) score++;
        continue;
      }
      const prediction = executeProcedure(policy.body, policy.params, { observation, query: null },
        library, registry, budget, ops);
      trace.executions++;
      trace.steps += prediction.stepsUsed;
      if (!prediction.ok || typeof prediction.value !== 'boolean') return 'execution limit';
      forecast?.push(prediction.value);
      if (prediction.value) score++;
    }
    const yes = rows[i].votes.filter(Boolean).length;
    const pairs = yes * (row.length - yes);
    if (pairs > largest) {
      ordinary = i;
      largest = pairs;
    }
    if (score > high || (score === high && pairs > split)) {
      if (forecast) trace.forecast = forecast;
      best = i;
      high = score;
      split = pairs;
    }
  }
  // No teacher answer is available here. The warning withdraws the
  // predictor's recommendation for this round only, never a solver vote.
  if (check && best >= 0) {
    const { votes } = rows[best], forecast = trace.forecast!;
    trace.review = { proposal: best, votes, forecast, action: 'interrupted', comparisons: 0, steps: 0 };
    const ok = pairReader(check)(votes.map((v, i) => [v, forecast[i]]), trace.review, deadline, budget);
    if (typeof ok === 'string') return ok;
    trace.review.action = ok ? 'trust' : ordinary < 0 ? 'abstain' : ordinary === best ? 'same' : 'replace';
    if (!ok) {
      best = ordinary;
      delete trace.forecast;
    }
  }
  if (best >= 0) {
    if (explain || check) trace.ordinaryChoice = best === ordinary;
    trace.counts = counts[best];
    if (policy !== 'record' && (!check || trace.review?.action === 'trust')) trace.score = high;
  }
  return best;
}

interface Feedback {
  actual: boolean[];
  errors: number;
  action: 'keep' | 'cap' | 'switch' | 'direct' | 'partitioned' | 'unfitted' | 'budget';
  rows: number;
  candidates: number;
  executions: number;
  searches: { rows: number; status: string; program?: string }[];
  replacement?: QuestionPreference;
  stop?: 'candidate limit' | 'deadline' | 'execution limit';
}

/** One private buffer per attempt, shared by its smaller exercises. Neither
 * the caller's predictor nor the original vote examples are overwritten. */
export function startRecovery(value?: ValuePolicy, policy?: RecoveryPolicy) {
  if (!policy) return;
  if (!value || typeof value === 'string' || !compatiblePreference(value, params, registry))
    throw Error('Recovery needs a learned vote predictor');
  const original = value;
  const mode = policy.mode;
  const rows = policy.mode === 'refit' ? [...policy.history] : [];
  if (policy.mode === 'refit' && !rows.length) throw Error('Missing predictor history');
  let current: QuestionPreference | 'record' = original;

  function observe(trace: ValueTrace, votes: readonly boolean[], answer: boolean, more: boolean,
      left: number, deadline: number, budget?: ExecutionBudget): Feedback | undefined {
    if (current === 'record') return;
    const { counts, forecast } = trace;
    if (!counts || !forecast || counts.length !== votes.length || forecast.length !== votes.length)
      throw Error('Incomplete forecast');
    const actual = votes.map(v => v !== answer);
    const errors = actual.filter((v, i) => v !== forecast[i]).length;
    counts.forEach((observation, i) => rows.push({
      id: 'paid-' + rows.length, observation, query: null, expected: actual[i],
    }));
    const result: Feedback = { actual, errors, rows: rows.length, action: 'keep',
      candidates: 0, executions: 0, searches: [] };
    trace.feedback = result;
    if (!errors) return result;
    if (!more) {
      result.action = 'cap';
      return result;
    }
    if (mode === 'switch') {
      current = 'record';
      result.action = 'switch';
      return result;
    }

    function exhausted() {
      if (left <= 0) result.stop = 'candidate limit';
      else if (Date.now() >= deadline) result.stop = 'deadline';
      return !!result.stop;
    }
    function fit(data: Outcome[]) {
      if (!data.length || exhausted()) return;
      const trial = fitVotes(data, { maxCandidates: left, maxWallMs: deadline - Date.now(), executionBudget: budget });
      result.searches.push({ rows: data.length, status: trial.status, program: trial.procedure?.prettyBody });
      result.candidates += trial.candidatesEvaluated;
      result.executions += trial.executionsUsed;
      left -= trial.candidatesEvaluated;
      if (trial.status === 'TIMEOUT') result.stop = 'deadline';
      if (trial.status === 'SEARCH_EXHAUSTED') result.stop = 'candidate limit';
      return trial.procedure?.body;
    }
    const library = empty(), ops = buildOpMap(registry);
    function predict(expr: ProcExpr, row: Outcome) {
      if (exhausted()) return;
      const p = executeProcedure(expr, params, { observation: row.observation, query: null },
        library, registry, budget, ops);
      trace.executions++;
      trace.steps += p.stepsUsed;
      if (!p.ok || typeof p.value !== 'boolean') {
        result.stop = 'execution limit';
        return;
      }
      return p.value;
    }

    let body = fit(rows);
    // A single comparison may no longer fit. Use the original prediction
    // to divide the data, keeping the depth bounded across later revisions.
    if (!body && !exhausted()) {
      const yes: Outcome[] = [], no: Outcome[] = [];
      for (const row of rows) {
        const side = predict(original.body, row);
        if (side === undefined) break;
        (side ? yes : no).push(row);
      }
      const thenBranch = fit(yes), elseBranch = thenBranch && fit(no);
      if (thenBranch && elseBranch)
        body = { kind: 'if', cond: original.body, thenBranch, elseBranch, type: 'bool' };
    }
    // Only an executable program consistent with *all* paid votes may take over.
    const candidate = body;
    if (candidate && rows.every(row => predict(candidate, row) === row.expected) && !exhausted()) {
      current = { ...original, body: candidate };
      result.replacement = current;
      result.action = result.searches.length === 1 ? 'direct' : 'partitioned';
    } else if (exhausted()) {
      result.action = 'budget';
    } else {
      result.action = 'unfitted';
      current = 'record';
    }
    return result;
  }
  return { value: () => current, observe };
}
