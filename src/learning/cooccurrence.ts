/** A small support-learning exercise. Records have two anonymous bits.
 * The teacher knows which records occurred together, with no explanation
 * of what a record, a group or an unseen combination signifies. */
import { buildOpMap, executeProcedure, ProcedureLibrary } from './procedureInterpreter';
import { ProcedureLearner } from './procedureLearner';
import { ExecutionBudget, PrimitiveRegistry } from './procedureTypes';
import { compatiblePreference, QuestionPreference } from './questionMemory';

export type Token = readonly [boolean, boolean];
export type PairExample = { id: string; observation: number[]; query: null; expected: boolean };
export type PairPolicy = { model: QuestionPreference } | { support: readonly string[] };

const compare = {
  eq: (x: number, y: number) => x === y,
  lt: (x: number, y: number) => x < y,
  gt: (x: number, y: number) => x > y,
};
const logic = {
  and: (x: boolean, y: boolean) => x && y,
  or: (x: boolean, y: boolean) => x || y,
  eq_bool: (x: boolean, y: boolean) => x === y,
};
const registry: PrimitiveRegistry = {
  domainId: 'cooccurrence', floorVersion: 'two-bits-1',
  operations: [
    ...[0, 1, 2, 3].map(i => ({
      op: 'field' + i, family: 'input_access' as const, argTypes: ['pair'], returnType: 'num',
      description: 'Read one field', execute: ([p]: readonly unknown[]) => (p as number[])[i],
    })),
    ...Object.entries(compare).map(([op, fn]) => ({
      op, family: 'scalar_logic' as const, role: 'comparison' as const, argTypes: ['num', 'num'],
      returnType: 'bool', description: op, execute: ([x, y]: readonly unknown[]) => fn(x as number, y as number),
    })),
    ...Object.entries(logic).map(([op, fn]) => ({
      op, family: 'scalar_logic' as const, role: 'boolean_binary' as const, argTypes: ['bool', 'bool'],
      returnType: 'bool', description: op, execute: ([x, y]: readonly unknown[]) => fn(x as boolean, y as boolean),
    })),
  ],
  constants: [], listElementType: () => null, makeListType: t => 'list<' + t + '>',
  fingerprintValue: v => JSON.stringify(v),
};
const params = [{ name: 'p', type: 'pair' }];
const empty = () => new ProcedureLibrary(registry.domainId, registry.floorVersion);
const pair = (a: Token, b: Token) => [...a, ...b].map(Number);

/** Absent pairs are provisional negatives. Sparse groups can give the
 * wrong lesson. Include duplicates only when observed at distinct positions. */
export function pairExamples(groups: readonly (readonly Token[])[]): PairExample[] {
  const seen = new Set<string>();
  for (const group of groups) for (const [i, a] of group.entries())
    for (const [j, b] of group.entries()) if (i !== j) seen.add(pair(a, b).join(''));
  const alphabet: Token[] = [[false, false], [false, true], [true, false], [true, true]];
  return alphabet.flatMap(a => alphabet.map(b => {
    const observation = pair(a, b), id = observation.join('');
    return { id, observation, query: null, expected: seen.has(id) };
  }));
}

export function learnPairs(trainingExamples: readonly PairExample[]) {
  if (!trainingExamples.some(t => t.expected) || trainingExamples.every(t => t.expected))
    throw Error('Need both present and absent pairs');
  const fit = new ProcedureLearner(registry, empty()).learnProcedure({
    lessonId: 'association', procedureName: 'cooccur', idPrefix: 'PAIRWISE', params,
    trainingExamples, targetReturnType: 'bool',
    evaluateOutput(actual, expected, ok) {
      const exactMatch = ok && actual === expected;
      return { exactMatch, score: Number(exactMatch), failureTags: [], summary: '' };
    },
  });
  const model = fit.procedure && {
    domainId: registry.domainId, floorVersion: registry.floorVersion, params, body: fit.procedure.body,
  };
  return { trainingExamples, fit, model };
}

export interface PairWork { comparisons: number; steps: number }

/** Check all distinct positions, including both orders. Stop at the first
 * warning. A failed execution is an interruption, never evidence. */
export function pairReader(policy: PairPolicy) {
  const model = 'model' in policy ? policy.model : undefined;
  const support = 'support' in policy ? new Set(policy.support) : undefined;
  if (model ? support || !compatiblePreference(model, params, registry) : !support)
    throw Error('Incompatible pair policy');
  const lib = empty(), ops = buildOpMap(registry);
  return (records: readonly Token[], work: PairWork, deadline: number, budget?: ExecutionBudget) => {
    for (const [i, a] of records.entries()) for (const [j, b] of records.entries()) {
      if (i === j) continue;
      if (Date.now() >= deadline) return 'deadline' as const;
      const observation = pair(a, b);
      work.comparisons++;
      if (support) {
        if (!support.has(observation.join(''))) return false;
      } else {
        const run = executeProcedure(model!.body, model!.params, { observation, query: null },
          lib, registry, budget, ops);
        work.steps += run.stepsUsed;
        if (!run.ok || typeof run.value !== 'boolean') return 'execution limit' as const;
        if (!run.value) return false;
      }
    }
    return true;
  };
}
