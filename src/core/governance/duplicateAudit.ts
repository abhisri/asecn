/**
 * Alpha-Renamed & Symmetric-Op Problem Duplicate Audit (`auditProblemOverlap`).
 *
 * ZERO domain imports. Reports exact, ordered alpha-renamed, unordered
 * alpha-renamed, and symmetric-op structural overlaps between a practice set
 * and a held-out evaluation set without mutating or removing any problem.
 *
 * Uses a bounded MRV bijective-isomorphism matcher with a finite step budget
 * (`maxBacktrackSteps`). Whenever a candidate pair exceeds the work bound,
 * the report explicitly sets `complete: false` and lists the unfinished pair
 * in `incompleteChecks` so an unqualified `overlapCount: 0` is never emitted
 * after an incomplete structural check.
 */

import { Term, V, App, collectVars, termKey } from '../term';
import { DomainProblem } from '../universalEngine';

export type OverlapMatchKind =
  | 'exact'
  | 'alpha-renamed-ordered'
  | 'alpha-renamed-unordered'
  | 'alpha-renamed-symmetric';

export interface OverlapFinding {
  readonly practiceName: string;
  readonly heldOutName: string;
  readonly matchKind: OverlapMatchKind;
  readonly signature: string;
}

export interface IncompleteOverlapCheck {
  readonly practiceName: string;
  readonly heldOutName: string;
  readonly reason: string;
}

export interface OverlapAuditOptions {
  /** Finite step budget per candidate pair for bounded MRV backtracking. Default 2000. */
  maxBacktrackSteps?: number;
}

export interface OverlapAuditReport {
  readonly practiceCount: number;
  readonly heldOutCount: number;
  readonly overlapCount: number;
  readonly complete: boolean;
  readonly incompleteCount: number;
  readonly maxBacktrackSteps: number;
  readonly findings: readonly OverlapFinding[];
  readonly incompleteChecks: readonly IncompleteOverlapCheck[];
}

const DEFAULT_MAX_BACKTRACK_STEPS = 2000;
const EMPTY_SYM_OPS: ReadonlySet<string> = new Set();

class BacktrackBudgetExceeded extends Error {
  constructor() {
    super('backtrack-budget-exceeded');
    this.name = 'BacktrackBudgetExceeded';
  }
}

interface BijectionState {
  readonly p2h: Map<string, string>;
  readonly h2p: Map<string, string>;
}

function stateKey(s: BijectionState): string {
  const entries = [...s.p2h.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return entries.map(([k, v]) => `${k}=${v}`).join(',');
}

function alphaRenameTerms(terms: readonly Term[]): Term[] {
  const map = new Map<string, string>();
  let seq = 0;
  const walk = (t: Term): Term => {
    if (t.kind === 'var') {
      let renamed = map.get(t.name);
      if (!renamed) {
        renamed = `?${seq++}`;
        map.set(t.name, renamed);
      }
      return V(renamed);
    }
    if (t.kind === 'const') return t;
    return App(t.op, t.args.map(walk));
  };
  return terms.map(walk);
}

function normalizeTerm(t: Term, symOps: ReadonlySet<string>): Term {
  if (t.kind !== 'app') return t;
  const args = t.args.map((a) => normalizeTerm(a, symOps));
  if (args.length === 2 && symOps.has(t.op)) {
    const s0 = termKey(alphaRenameTerms([args[0]])[0]);
    const s1 = termKey(alphaRenameTerms([args[1]])[0]);
    if (s1 < s0) {
      return App(t.op, [args[1], args[0]]);
    }
  }
  return App(t.op, args);
}

/**
 * Variable-name-independent AST skeleton. For operators in `symOps`, sorts the
 * two child skeletons lexicographically so structurally compatible pairs always
 * produce the same skeleton under any variable renaming or symmetric swap.
 */
function termSkeleton(t: Term, symOps: ReadonlySet<string>): string {
  if (t.kind === 'var') return '_';
  if (t.kind === 'const') return `#${t.value}`;
  const childSkels = t.args.map((a) => termSkeleton(a, symOps));
  if (childSkels.length === 2 && symOps.has(t.op) && childSkels[1] < childSkels[0]) {
    return `${t.op}(${childSkels[1]},${childSkels[0]})`;
  }
  return `${t.op}(${childSkels.join(',')})`;
}

function countDistinctVars(problem: DomainProblem): number {
  const vars = new Set<string>();
  for (const p of problem.premises) collectVars(p, vars);
  collectVars(problem.goal, vars);
  return vars.size;
}

function arrayEquals(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function matchTermBijective(
  pTerm: Term,
  hTerm: Term,
  symOps: ReadonlySet<string>,
  state: BijectionState,
  budget: { steps: number; maxSteps: number },
): BijectionState[] {
  budget.steps += 1;
  if (budget.steps > budget.maxSteps) {
    throw new BacktrackBudgetExceeded();
  }

  if (pTerm.kind === 'var') {
    if (hTerm.kind !== 'var') return [];
    const existingH = state.p2h.get(pTerm.name);
    if (existingH !== undefined) {
      return existingH === hTerm.name ? [state] : [];
    }
    const existingP = state.h2p.get(hTerm.name);
    if (existingP !== undefined) {
      return existingP === pTerm.name ? [state] : [];
    }
    const p2h = new Map(state.p2h);
    const h2p = new Map(state.h2p);
    p2h.set(pTerm.name, hTerm.name);
    h2p.set(hTerm.name, pTerm.name);
    return [{ p2h, h2p }];
  }

  if (pTerm.kind === 'const') {
    return hTerm.kind === 'const' && pTerm.value === hTerm.value ? [state] : [];
  }

  if (hTerm.kind !== 'app' || pTerm.op !== hTerm.op || pTerm.args.length !== hTerm.args.length) {
    return [];
  }

  const matchOrder = (hArgs: readonly Term[]): BijectionState[] => {
    let states: BijectionState[] = [state];
    for (let i = 0; i < pTerm.args.length; i++) {
      const next: BijectionState[] = [];
      for (const s of states) {
        next.push(...matchTermBijective(pTerm.args[i], hArgs[i], symOps, s, budget));
      }
      if (next.length === 0) return [];
      states = next;
    }
    return states;
  };

  const results = matchOrder(hTerm.args);
  if (pTerm.args.length === 2 && symOps.has(pTerm.op)) {
    const swapped = matchOrder([hTerm.args[1], hTerm.args[0]]);
    if (swapped.length > 0) {
      const seen = new Set(results.map(stateKey));
      for (const s of swapped) {
        const k = stateKey(s);
        if (!seen.has(k)) {
          seen.add(k);
          results.push(s);
        }
      }
    }
  }
  return results;
}

function matchProblemsBounded(
  p: DomainProblem,
  h: DomainProblem,
  pPremSkels: readonly string[],
  hPremSkels: readonly string[],
  symOps: ReadonlySet<string>,
  maxSteps: number,
): 'matched' | 'no-match' | 'incomplete' {
  const budget = { steps: 0, maxSteps };
  try {
    const empty: BijectionState = { p2h: new Map(), h2p: new Map() };
    const goalStates = matchTermBijective(p.goal, h.goal, symOps, empty, budget);
    if (goalStates.length === 0) return 'no-match';

    const n = p.premises.length;
    const usedH = new Array<boolean>(n).fill(false);
    const usedP = new Array<boolean>(n).fill(false);

    const search = (matchedCount: number, state: BijectionState): boolean => {
      if (matchedCount === n) return true;
      budget.steps += 1;
      if (budget.steps > budget.maxSteps) {
        throw new BacktrackBudgetExceeded();
      }

      // Minimum-Remaining-Values (MRV) selection: pick the unmatched premise in P
      // with the fewest compatible unmatched premises in H under `state`.
      let bestPi = -1;
      let bestChoices: Array<{ hi: number; nextStates: BijectionState[] }> | null = null;

      for (let pi = 0; pi < n; pi++) {
        if (usedP[pi]) continue;
        const choices: Array<{ hi: number; nextStates: BijectionState[] }> = [];
        for (let hi = 0; hi < n; hi++) {
          if (usedH[hi]) continue;
          if (pPremSkels[pi] !== hPremSkels[hi]) continue;
          const nextStates = matchTermBijective(p.premises[pi], h.premises[hi], symOps, state, budget);
          if (nextStates.length > 0) {
            choices.push({ hi, nextStates });
          }
        }
        if (choices.length === 0) return false;
        if (bestChoices === null || choices.length < bestChoices.length) {
          bestPi = pi;
          bestChoices = choices;
          if (choices.length === 1) break;
        }
      }

      if (bestPi < 0 || !bestChoices) return false;
      usedP[bestPi] = true;
      for (const ch of bestChoices) {
        usedH[ch.hi] = true;
        for (const nextState of ch.nextStates) {
          if (search(matchedCount + 1, nextState)) {
            usedH[ch.hi] = false;
            usedP[bestPi] = false;
            return true;
          }
        }
        usedH[ch.hi] = false;
      }
      usedP[bestPi] = false;
      return false;
    };

    for (const gs of goalStates) {
      if (search(0, gs)) return 'matched';
    }
    return 'no-match';
  } catch (e) {
    if (e instanceof BacktrackBudgetExceeded) {
      return 'incomplete';
    }
    throw e;
  }
}

function permuteBucket<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i++) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const tail of permuteBucket(rest)) {
      out.push([items[i], ...tail]);
    }
  }
  return out;
}

/** Exact raw structural signature (sensitive to variable names and premise order). */
export function exactProblemSignature(problem: DomainProblem): string {
  return `EXACT:${problem.premises.map(termKey).join(';')} |- ${termKey(problem.goal)}`;
}

/**
 * Alpha-renamed structural signature preserving premise order (and optionally
 * canonicalizing asymmetric operand shapes for operators in `symmetricOps`).
 */
export function alphaOrderedProblemSignature(
  problem: DomainProblem,
  symmetricOps: ReadonlySet<string> = new Set(),
): string {
  const norm = [...problem.premises, problem.goal].map((t) => normalizeTerm(t, symmetricOps));
  const ren = alphaRenameTerms(norm);
  const prem = ren.slice(0, -1).map(termKey).join(';');
  const goal = termKey(ren[ren.length - 1]);
  return `ALPHA_ORD:${prem} |- ${goal}`;
}

/**
 * Bounded alpha-renamed structural signature insensitive to premise order.
 * Note: `auditProblemOverlap` uses the bounded MRV bijective matcher so larger
 * premise sets and equal-shape symmetric swaps do not silently miss matches.
 */
export function alphaUnorderedProblemSignature(
  problem: DomainProblem,
  symmetricOps: ReadonlySet<string> = new Set(),
): string {
  const normPrems = problem.premises.map((t) => normalizeTerm(t, symmetricOps));
  const normGoal = normalizeTerm(problem.goal, symmetricOps);

  const buckets = new Map<string, Term[]>();
  for (const p of normPrems) {
    const shape = termKey(alphaRenameTerms([p])[0]);
    const list = buckets.get(shape);
    if (list) list.push(p);
    else buckets.set(shape, [p]);
  }
  const sortedKeys = [...buckets.keys()].sort();

  let totalPerms = 1;
  for (const k of sortedKeys) {
    const m = buckets.get(k)!.length;
    for (let i = 2; i <= m; i++) {
      totalPerms *= i;
      if (totalPerms > 720) break;
    }
    if (totalPerms > 720) break;
  }

  if (totalPerms <= 720) {
    let candidates: Term[][] = [[]];
    for (const k of sortedKeys) {
      const bPerms = permuteBucket(buckets.get(k)!);
      const next: Term[][] = [];
      for (const prefix of candidates) {
        for (const bp of bPerms) {
          next.push([...prefix, ...bp]);
        }
      }
      candidates = next;
    }
    let best: string | null = null;
    for (const ordered of candidates) {
      const ren = alphaRenameTerms([...ordered, normGoal]);
      const sig = `ALPHA_UNORD:${ren.slice(0, -1).map(termKey).join(';')} |- ${termKey(ren[ren.length - 1])}`;
      if (best === null || sig < best) best = sig;
    }
    return best ?? `ALPHA_UNORD: |- ${termKey(alphaRenameTerms([normGoal])[0])}`;
  }

  const orderedPrems = sortedKeys.flatMap((k) =>
    [...buckets.get(k)!].sort((a, b) => termKey(a).localeCompare(termKey(b))),
  );
  const ren = alphaRenameTerms([...orderedPrems, normGoal]);
  const prem = ren.slice(0, -1).map(termKey).join(';');
  const goal = termKey(ren[ren.length - 1]);
  return `ALPHA_UNORD:${prem} |- ${goal}`;
}

interface PreparedProblem {
  readonly problem: DomainProblem;
  readonly dedupRawProblem: DomainProblem;
  readonly dedupSymProblem: DomainProblem;
  readonly exactSig: string;
  readonly alphaOrdSig: string;
  readonly varCount: number;
  readonly goalSkelRaw: string;
  readonly premSkelsRaw: readonly string[];
  readonly premSkelsRawSorted: readonly string[];
  readonly goalSkelSym: string;
  readonly premSkelsSym: readonly string[];
  readonly premSkelsSymSorted: readonly string[];
}

function prepareProblem(problem: DomainProblem, symOps: ReadonlySet<string>): PreparedProblem {
  const dedupRawPremises = dedupePremisesForEquivalence(problem.premises, EMPTY_SYM_OPS);
  const dedupSymPremises = symOps.size > 0 ? dedupePremisesForEquivalence(problem.premises, symOps) : dedupRawPremises;
  const dedupRawProblem: DomainProblem = { ...problem, premises: dedupRawPremises };
  const dedupSymProblem: DomainProblem = { ...problem, premises: dedupSymPremises };
  const premSkelsRaw = dedupRawPremises.map((p) => termSkeleton(p, EMPTY_SYM_OPS));
  const premSkelsSym =
    symOps.size > 0 ? dedupSymPremises.map((p) => termSkeleton(p, symOps)) : premSkelsRaw;
  return {
    problem,
    dedupRawProblem,
    dedupSymProblem,
    exactSig: exactProblemSignature(problem),
    alphaOrdSig: alphaOrderedProblemSignature(problem, EMPTY_SYM_OPS),
    varCount: countDistinctVars(problem),
    goalSkelRaw: termSkeleton(problem.goal, EMPTY_SYM_OPS),
    premSkelsRaw,
    premSkelsRawSorted: [...premSkelsRaw].sort(),
    goalSkelSym: symOps.size > 0 ? termSkeleton(problem.goal, symOps) : termSkeleton(problem.goal, EMPTY_SYM_OPS),
    premSkelsSym,
    premSkelsSymSorted: [...premSkelsSym].sort(),
  };
}

/**
 * Audit overlap between `practice` and `heldOut` problems.
 * Purely read-only reporting: never modifies or deletes cases from either pool.
 * Deduplicates repeated premises (including declared symmetric-op reversals)
 * when checking unordered/symmetric structural isomorphism, and discloses any
 * unfinished pair comparisons in `incompleteChecks` (`complete: false`).
 */
export function auditProblemOverlap(
  practice: readonly DomainProblem[],
  heldOut: readonly DomainProblem[],
  symmetricOps: ReadonlySet<string> = new Set(),
  options: OverlapAuditOptions = {},
): OverlapAuditReport {
  const maxBacktrackSteps = options.maxBacktrackSteps ?? DEFAULT_MAX_BACKTRACK_STEPS;
  if (!Number.isSafeInteger(maxBacktrackSteps) || maxBacktrackSteps < 1) {
    throw new RangeError(`Invalid maxBacktrackSteps: expected integer >= 1, got ${String(maxBacktrackSteps)}`);
  }

  const prepPractice = practice.map((p) => prepareProblem(p, symmetricOps));
  const prepHeldOut = heldOut.map((h) => prepareProblem(h, symmetricOps));

  const findings: OverlapFinding[] = [];
  const incompleteChecks: IncompleteOverlapCheck[] = [];

  for (const h of prepHeldOut) {
    for (const p of prepPractice) {
      if (p.exactSig === h.exactSig) {
        findings.push(
          Object.freeze({
            practiceName: p.problem.name,
            heldOutName: h.problem.name,
            matchKind: 'exact',
            signature: h.exactSig,
          }),
        );
        continue;
      }

      if (p.alphaOrdSig === h.alphaOrdSig) {
        findings.push(
          Object.freeze({
            practiceName: p.problem.name,
            heldOutName: h.problem.name,
            matchKind: 'alpha-renamed-ordered',
            signature: h.alphaOrdSig,
          }),
        );
        continue;
      }

      if (p.varCount !== h.varCount) {
        continue;
      }

      let rawIncomplete = false;
      if (
        p.dedupRawProblem.premises.length === h.dedupRawProblem.premises.length &&
        p.goalSkelRaw === h.goalSkelRaw &&
        arrayEquals(p.premSkelsRawSorted, h.premSkelsRawSorted)
      ) {
        const res = matchProblemsBounded(
          p.dedupRawProblem,
          h.dedupRawProblem,
          p.premSkelsRaw,
          h.premSkelsRaw,
          EMPTY_SYM_OPS,
          maxBacktrackSteps,
        );
        if (res === 'matched') {
          findings.push(
            Object.freeze({
              practiceName: p.problem.name,
              heldOutName: h.problem.name,
              matchKind: 'alpha-renamed-unordered',
              signature: `ISO_UNORD:${h.premSkelsRawSorted.join(';')} |- ${h.goalSkelRaw}`,
            }),
          );
          continue;
        }
        if (res === 'incomplete') {
          rawIncomplete = true;
        }
      }

      let symIncomplete = false;
      if (
        symmetricOps.size > 0 &&
        p.dedupSymProblem.premises.length === h.dedupSymProblem.premises.length &&
        p.goalSkelSym === h.goalSkelSym &&
        arrayEquals(p.premSkelsSymSorted, h.premSkelsSymSorted)
      ) {
        const res = matchProblemsBounded(
          p.dedupSymProblem,
          h.dedupSymProblem,
          p.premSkelsSym,
          h.premSkelsSym,
          symmetricOps,
          maxBacktrackSteps,
        );
        if (res === 'matched') {
          findings.push(
            Object.freeze({
              practiceName: p.problem.name,
              heldOutName: h.problem.name,
              matchKind: 'alpha-renamed-symmetric',
              signature: `ISO_SYM:${h.premSkelsSymSorted.join(';')} |- ${h.goalSkelSym}`,
            }),
          );
          continue;
        }
        if (res === 'incomplete') {
          symIncomplete = true;
        }
      }

      if (symIncomplete || rawIncomplete) {
        incompleteChecks.push(
          Object.freeze({
            practiceName: p.problem.name,
            heldOutName: h.problem.name,
            reason: symIncomplete
              ? `symmetric-backtrack-budget-exceeded:maxSteps=${maxBacktrackSteps}`
              : `backtrack-budget-exceeded:maxSteps=${maxBacktrackSteps}`,
          }),
        );
      }
    }
  }

  return Object.freeze({
    practiceCount: practice.length,
    heldOutCount: heldOut.length,
    overlapCount: findings.length,
    complete: incompleteChecks.length === 0,
    incompleteCount: incompleteChecks.length,
    maxBacktrackSteps,
    findings: Object.freeze(findings),
    incompleteChecks: Object.freeze(incompleteChecks),
  });
}

export type StructuralEquivalenceStatus = 'equivalent' | 'not-equivalent' | 'incomplete';

function dedupePremisesForEquivalence(premises: readonly Term[], symOps: ReadonlySet<string>): Term[] {
  const out: Term[] = [];
  const seen = new Set<string>();
  for (const p of premises) {
    let key = termKey(p);
    if (p.kind === 'app' && p.args.length === 2 && symOps.has(p.op)) {
      const k0 = termKey(p.args[0]);
      const k1 = termKey(p.args[1]);
      key = k0 <= k1 ? `${p.op}(${k0},${k1})` : `${p.op}(${k1},${k0})`;
    }
    if (!seen.has(key)) {
      seen.add(key);
      out.push(p);
    }
  }
  return out;
}

export function countDuplicatePremises(
  premises: readonly Term[],
  symmetricOps: ReadonlySet<string> = EMPTY_SYM_OPS,
): number {
  return premises.length - dedupePremisesForEquivalence(premises, symmetricOps).length;
}

/**
 * Bounded bijective structural equivalence check between two schematic rules
 * (or problems) up to alpha renaming, premise permutation, and declared
 * symmetric binary operators. Returns `'incomplete'` whenever `maxBacktrackSteps`
 * is exceeded rather than falsely reporting `'not-equivalent'`.
 */
export function checkRuleStructuralEquivalence(
  a: { premises: readonly Term[]; conclusion: Term },
  b: { premises: readonly Term[]; conclusion: Term },
  symmetricOps: ReadonlySet<string> = EMPTY_SYM_OPS,
  options: OverlapAuditOptions = {},
): StructuralEquivalenceStatus {
  const maxBacktrackSteps = options.maxBacktrackSteps ?? DEFAULT_MAX_BACKTRACK_STEPS;
  if (!Number.isSafeInteger(maxBacktrackSteps) || maxBacktrackSteps < 1) {
    throw new RangeError(`Invalid maxBacktrackSteps: expected integer >= 1, got ${String(maxBacktrackSteps)}`);
  }

  const premA = dedupePremisesForEquivalence(a.premises, symmetricOps);
  const premB = dedupePremisesForEquivalence(b.premises, symmetricOps);
  if (premA.length !== premB.length) return 'not-equivalent';

  const probA: DomainProblem = { name: '__eq_a', premises: premA, goal: a.conclusion };
  const probB: DomainProblem = { name: '__eq_b', premises: premB, goal: b.conclusion };
  if (countDistinctVars(probA) !== countDistinctVars(probB)) return 'not-equivalent';

  const goalSkelA = termSkeleton(probA.goal, symmetricOps);
  const goalSkelB = termSkeleton(probB.goal, symmetricOps);
  if (goalSkelA !== goalSkelB) return 'not-equivalent';

  const skelsA = premA.map((t) => termSkeleton(t, symmetricOps));
  const skelsB = premB.map((t) => termSkeleton(t, symmetricOps));
  if (!arrayEquals([...skelsA].sort(), [...skelsB].sort())) return 'not-equivalent';

  const res = matchProblemsBounded(probA, probB, skelsA, skelsB, symmetricOps, maxBacktrackSteps);
  if (res === 'matched') return 'equivalent';
  if (res === 'incomplete') return 'incomplete';
  return 'not-equivalent';
}
