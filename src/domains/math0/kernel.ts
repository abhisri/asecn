// math0/kernel.ts — OI-175 phase 2: the POLICY-NEUTRAL SHARED KERNEL.
//
// Exposes the three operations solve() has always performed, as separately
// callable pieces, WITHOUT changing what solve() does (v1.5 §4, v1.5-A A3):
//   1. ordered candidate production — stage-3's producer × ordered-tuple
//      stream with the exact live filter chain, in the inherited order;
//   2. lazy structural closing — library closers over the augmented premise
//      set, in library order, structural only;
//   3. explicit verification — one entry for every verifier call, with the
//      A2.1 `V` observation point immediately before the call.
// Plus the A2.1 ordinary terminal dispositions and an OBSERVATION-ONLY
// observer (no-op when absent: no allocation, no printing, no reordering,
// no added verifier call). LEGACY-COMPAT is solve() with no observer.
//
// Soundness/admission/search remain native. The separately supplied optional
// enforcing seam debits BEFORE work; it is never the observation callback.

import type { MathEquation } from './ast';
import { printEquation } from './ast';
import type { ProgEq } from './primitives';
import { interpretEq, progEqToString } from './primitives';
import type { VerificationOutcome } from '../../core/domainPack';
import { ApplicabilityScope, scopeAllows, scopeArity } from './applicability';

/** v1.5-A A2.1 plus director ruling A (2026-10-04): exactly one terminal.
 *  Boundary faults remain EXECUTION-ERROR. Actual native admission refusals
 *  carry their evidence separately and never open a continuation policy. */
export type OrdinaryTerminal =
  | 'SOLVED'
  | 'NATIVE-ADMISSION-REFUSED'  // director ruling 2026-10-04; never continuation-eligible
  | 'NATIVE-BOUNDED-UNSOLVED'
  | 'ORDINARY-BUDGET-BLOCKED'   // reserved for the phase-3 ledger; unreachable in LEGACY-COMPAT
  | 'VERIFIER-UNKNOWN'
  | 'EXECUTION-ERROR';

/** Optional pre-work enforcement. No catch: refusal prevents work. */
export interface KernelEnforcer {
  beforeStep(stage: 2 | 3): void;
  beforeVerifier(site: string): void;
  nativeTerminal(terminal: OrdinaryTerminal, admissionRefusals: readonly unknown[]): void;
  /** Optional scoped-path instrument; never called for unscoped techniques. */
  beforeScope?(): void;
}
/** Identified locally, not by an error-name string supplied by a verifier. */
export class KernelBudgetStop extends Error {
  nativeAdmissionRefusals: readonly unknown[] = [];
  constructor(readonly event: unknown) { super('OI175 pre-operation budget refusal'); }
}

/** A filter-surviving intermediate, as captured in stream order (A3). */
export interface CaptureRecord {
  /** 0-based position among filter-survivors of this stage-3 pass */
  position: number;
  /** library id of the producer, or 'enumerated' */
  producer: string;
  producerProgram: string;
  tupleP1: number[];
  m: string;
}

/** OBSERVATION-ONLY. Every member optional; a throwing observer is swallowed
 *  at the call site (observation never alters outcomes). Call sites pass
 *  thunks so nothing is printed or allocated unless a member exists. */
export interface KernelObserver {
  /** A2.1 `V`: immediately BEFORE every verifier invocation. */
  verifierCall?: (site: 'reuse' | 'stage2-goal' | 'intermediate' | 'goal' | 'plumbing' | 'admission') => void;
  /** after a verifier result: `undecided` = the verifier did not decide (halted / unknown). */
  verifierResult?: (site: string, ok: boolean, undecided: boolean) => void;
  /** A2.1 `E` at the existing boundaries: one per stage-2 candidate tried, one per stage-3 producer scheduled. */
  step?: (stage: 2 | 3, stepsSoFar: number) => void;
  /** Every survivor, with stable per-event bindings. The factory may be
   *  evaluated after the stream advances; each evaluation returns its own tuple copy. */
  filterSurvived?: (make: () => CaptureRecord) => void;
  /** the terminal disposition of this ordinary invocation. */
  terminal?: (t: OrdinaryTerminal) => void;
}

export function observe<T extends unknown[]>(fn: ((...a: T) => void) | undefined, ...args: T): void {
  if (fn === undefined) return;
  try { fn(...args); } catch { /* observation never alters outcomes */ }
}

/** Standard capture helper for later phases and for the parity receipt:
 *  keeps the first `k` DISTINCT intermediates (by printed equation) in
 *  stream order, plus every position seen. */
export function firstKDistinctCapture(k: number): { observer: KernelObserver; records: CaptureRecord[]; positionsSeen: number } {
  const records: CaptureRecord[] = []; const seen = new Set<string>(); const box = { positionsSeen: 0 };
  const observer: KernelObserver = {
    filterSurvived: (make) => {
      box.positionsSeen++;
      if (records.length >= k) return;
      const r = make(); if (seen.has(r.m)) return; seen.add(r.m); records.push(r);
    },
  };
  return { observer, records, get positionsSeen() { return box.positionsSeen; } };
}

// ── 1. ordered candidate production (stage 3) ─────────────────────────────────

export interface Producer { prog: ProgEq; libId: string | null; applicability?: ApplicabilityScope }

export type ProducerStreamEvent =
  | { kind: 'producer'; prog: ProgEq; libId: string | null; arity: number }
  | { kind: 'tuple'; prog: ProgEq; libId: string | null; tupleP1: number[]; m: MathEquation | null }
  | { kind: 'survivor'; prog: ProgEq; libId: string | null; tupleP1: number[]; m: MathEquation; position: number };

/** All ordered selections of k DISTINCT elements from arr (k small).
 *  Byte-identical to discovery.ts's private helper (moved here, not changed). */
export function orderedTuples<T>(arr: T[], k: number): T[][] {
  if (k <= 0) return [[]];
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i++) {
    const rest = orderedTuples(arr.filter((_, j) => j !== i), k - 1);
    for (const r of rest) out.push([arr[i], ...r]);
  }
  return out;
}

/** The stage-3 producer × ordered-tuple stream with the EXACT live filter
 *  chain (interpretable, non-trivial, not a premise echo, not banned), in
 *  the inherited order: producers as given (library first, then the stage-2
 *  candidate list), tuples in orderedTuples order. Emits the same three
 *  observation points solve() has always traced. Structural only. */
export function* orderedProducerStream(
  premises: readonly MathEquation[],
  producers: readonly Producer[],
  filters: { progArity: (p: ProgEq) => number; trivial: (m: MathEquation) => boolean; eqEqual: (a: MathEquation, b: MathEquation) => boolean; banned: (m: MathEquation) => boolean; scopeDebit?: () => void },
): Generator<ProducerStreamEvent, void, void> {
  const keys = [...premises.keys()];
  let position = 0;
  for (const { prog, libId, applicability } of producers) {
    const arity = applicability ? Math.max(filters.progArity(prog), scopeArity(applicability)) : filters.progArity(prog);
    yield { kind: 'producer', prog, libId, arity };
    for (const tupleP1 of orderedTuples(keys, arity)) {
      if (applicability && !scopeAllows(applicability, tupleP1.map(i => premises[i]), filters.scopeDebit)) continue;
      const m = interpretEq(prog, tupleP1.map(i => premises[i])) ?? null;
      yield { kind: 'tuple', prog, libId, tupleP1, m };
      if (!m || filters.trivial(m) || premises.some(p => filters.eqEqual(p, m)) || filters.banned(m)) continue;
      yield { kind: 'survivor', prog, libId, tupleP1, m, position: position++ };
    }
  }
}

// ── 2. lazy structural closing ───────────────────────────────────────────────

export interface CloserMatch<T extends { program: ProgEq }> { t: T; tupleP2: number[] }

/** Library closers over the augmented set (premises + m), in library order
 *  and orderedTuples order; yields every STRUCTURAL goal match. No
 *  verification here — that is the caller's explicit step 3. */
export function* lazyCloserMatches<T extends { program: ProgEq; applicability?: ApplicabilityScope }>(
  augmented: readonly MathEquation[], goal: MathEquation, closers: readonly T[],
  filters: { progArity: (p: ProgEq) => number; eqEqual: (a: MathEquation, b: MathEquation) => boolean; scopeDebit?: () => void },
): Generator<CloserMatch<T>, void, void> {
  const keys = [...augmented.keys()];
  for (const t of closers) {
    const ar2 = t.applicability ? Math.max(filters.progArity(t.program), scopeArity(t.applicability)) : filters.progArity(t.program);
    for (const tupleP2 of orderedTuples(keys, ar2)) {
      if (t.applicability && !scopeAllows(t.applicability, tupleP2.map(i => augmented[i]), filters.scopeDebit)) continue;
      const cand = interpretEq(t.program, tupleP2.map(i => augmented[i]));
      if (!cand || !filters.eqEqual(cand, goal)) continue;
      yield { t, tupleP2 };
    }
  }
}

// ── 3. explicit verification ─────────────────────────────────────────────────

export interface Verifier { verify(premises: string[], conclusion: string): Promise<VerificationOutcome> }

/** ONE entry for every verifier call the engine makes. `V` is observed
 *  immediately before the call (A2.1); the result is classified as decided
 *  or undecided AFTER, without changing the boolean the engine has always
 *  used (`ok && decider === 'z3'`). */
export async function verifyEntailment(
  verifier: Verifier, premises: readonly MathEquation[], eq: MathEquation,
  site: NonNullable<KernelObserver['verifierCall']> extends (s: infer S) => void ? S : never,
  observer: KernelObserver | undefined, enforcer?: KernelEnforcer,
): Promise<{ sound: boolean; undecided: boolean; outcome: VerificationOutcome }> {
  enforcer?.beforeVerifier(site);
  observe(observer?.verifierCall, site);
  const outcome = await verifier.verify(premises.map(printEquation), printEquation(eq));
  const sound = outcome.ok && outcome.decider === 'z3';
  const undecided = outcome.decider === 'halted' || outcome.decider === 'unknown' || (typeof outcome.label === 'string' && outcome.label.startsWith('UNKNOWN'));
  observe(observer?.verifierResult, site, sound, undecided);
  return { sound, undecided, outcome };
}

export function describeProducer(p: Producer): string { return p.libId ?? 'enumerated'; }
export function programText(p: ProgEq): string { return progEqToString(p); }
