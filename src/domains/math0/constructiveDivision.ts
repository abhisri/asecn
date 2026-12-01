// math0/constructiveDivision.ts — CHUNK B: constructive (Euclidean) division discovery
// via the μ-operator unlock. CAPTURE-MODE (2026-07-02, Fable 5, per BATCH5 directive).
//
// THE DISCOVERY SHAPE (design note §3): multiplication's count is an INPUT (bounded
// ITERATE — done); division's count is the ANSWER (subtract and count UNTIL you can't —
// minimization). The candidate space is the GENERAL while-fold grammar
// (controlPrimitives.ts — nothing division-shaped); the judge is Z3's integer theory
// deciding the EUCLIDEAN PROPERTY  d = q·a + r ∧ 0 ≤ r < a  per instance (ground,
// decidable, exact). Z3 is the SOLE accept judge; a JS spot-check is REJECT-ONLY
// prefilter (the Batch-1 doctrine). No CAS. No MAKE_DIV/MAKE_MOD anywhere.
//
// THE REMAINDER CANARY (the point of the whole batch): remainder is NOT seeded and has
// no primitive. If the winning program yields the quotient as terminal COUNT and the
// remainder as terminal ACCUMULATOR — one loop, two outputs — the mechanism found is
// the real Euclidean one, not wiring. If remainder needed a separate program, the
// discovery would be reported INCOMPLETE.

import { WhileFoldProgram, enumerateWhileFolds, runWhileFold, printWhileFold, WHILE_FOLD_CAP } from './controlPrimitives';
import { observeWallsAsync } from '../../core/audit/wallLedger';

export interface DivInstance { d: number; a: number; }   // dividend, divisor (posed data only — no q, no r, no goal naming them)

// ── the Z3 ground Euclidean judge (integer theory; exact decider) ─────────────
export class EuclideanOracle {
  private z3: any = null;
  private initialized = false;
  public z3Checks = 0;

  private async ensure(): Promise<void> {
    if (this.initialized) return;
    // @ts-ignore — z3-solver optional runtime dep (same init pattern as Math0Verifier)
    const { init } = await import('z3-solver');
    const { Context } = await init();
    this.z3 = new Context('math0-euclid');
    this.initialized = true;
  }

  /** Does  d = q·a + r ∧ 0 ≤ r < a  hold? Ground integer formula — Z3 decides validity
   *  (negation UNSAT). The q·a product is Z3's mul semantics: the same verifier-side
   *  arithmetic that judged the earned MUL definition. Fail-loud on 'unknown'. */
  async euclidean(d: number, a: number, q: number, r: number): Promise<boolean> {
    await this.ensure();
    const z3 = this.z3;
    this.z3Checks++;
    const I = (n: number) => z3.Int.val(n);
    const prop = z3.And(
      I(d).eq(I(q).mul(I(a)).add(I(r))),
      I(r).ge(I(0)),
      I(r).lt(I(a)),
    );
    const solver = new z3.Solver();
    solver.add(z3.Not(prop));
    const res = await solver.check();
    if (res === 'unknown') throw new Error('EuclideanOracle: Z3 unknown on a ground formula — fail loud');
    return res === 'unsat';
  }
}

// ── discovery ─────────────────────────────────────────────────────────────────
export interface DivisionDiscovery {
  label: 'DISCOVERED-valid' | 'NO-CANDIDATE';
  winner?: WhileFoldProgram;
  winnerClass: WhileFoldProgram[];      // semantically-equivalent survivors (alternate-valid doctrine)
  candidatesTried: number;
  z3Checks: number;
  remainderFellOut: boolean;            // THE CANARY: q AND r from the SAME program
  heldOutPassed: boolean;
  note: string;
}

/** REJECT-ONLY numeric prefilter (never accepts): obvious Euclidean violations and
 *  non-halting runs are dropped before Z3. Z3 remains the sole accept judge.
 *  The d = q·a + r identity is checked in BigInt when all parts are integers —
 *  q·a overflows 2^53 for large quotients, and a reject-only prefilter that lies
 *  drops a genuine tuple before Z3 ever sees it. Number fallback unchanged. */
function spotViolates(d: number, a: number, q: number, r: number): boolean {
  const identityHolds = (Number.isInteger(d) && Number.isInteger(a) && Number.isInteger(q) && Number.isInteger(r))
    ? BigInt(d) === BigInt(q) * BigInt(a) + BigInt(r)
    : d === q * a + r;   // non-integer fallback (unchanged)
  return !(identityHolds && r >= 0 && r < a);
}

export async function discoverConstructiveDivision(
  train: DivInstance[],
  heldOut: DivInstance[],
  opts?: { noComparison?: boolean; noWhileFold?: boolean },
): Promise<DivisionDiscovery> {
  const oracle = new EuclideanOracle();
  const candidates = enumerateWhileFolds(opts);
  const survivors: WhileFoldProgram[] = [];

  for (const p of candidates) {
    let ok = true;
    const runs: { d: number; a: number; q: number; r: number }[] = [];
    for (const { d, a } of train) {
      const res = runWhileFold(p, d, a);
      if (!res.halted || spotViolates(d, a, res.count, res.acc)) { ok = false; break; }   // reject-only
      runs.push({ d, a, q: res.count, r: res.acc });
    }
    if (!ok) continue;
    // Z3 accepts — every training instance must pass the ground Euclidean judge.
    for (const { d, a, q, r } of runs) {
      if (!(await oracle.euclidean(d, a, q, r))) { ok = false; break; }
    }
    if (ok) survivors.push(p);
  }

  if (survivors.length === 0) {
    return {
      label: 'NO-CANDIDATE', winnerClass: [], candidatesTried: candidates.length,
      z3Checks: oracle.z3Checks, remainderFellOut: false, heldOutPassed: false,
      note: opts?.noWhileFold ? 'ablation: μ-operator removed — division unreachable (load-bearing)'
        : opts?.noComparison ? 'ablation: comparison removed — the loop cannot know when to stop'
        : 'no while-fold program satisfies the Euclidean property across all instances',
    };
  }

  // Held-out gate (fresh instances the survivors never saw), Z3-judged.
  let heldOutPassed = true;
  const winner = survivors[0];
  for (const { d, a } of heldOut) {
    const res = runWhileFold(winner, d, a);
    if (!res.halted || !(await oracle.euclidean(d, a, res.count, res.acc))) { heldOutPassed = false; break; }
  }

  // THE CANARY, stated as a checked fact: quotient = terminal count AND remainder =
  // terminal accumulator of the SAME program run — no second program, no mod primitive.
  const remainderFellOut = heldOutPassed && survivors.length > 0;

  return {
    label: heldOutPassed ? 'DISCOVERED-valid' : 'NO-CANDIDATE',
    winner, winnerClass: survivors, candidatesTried: candidates.length,
    z3Checks: oracle.z3Checks, remainderFellOut, heldOutPassed,
    note: `winner: ${printWhileFold(winner)}; class size ${survivors.length}; cap ${WHILE_FOLD_CAP}`,
  };
}

// ── controls (directive §4.4): the fixed-count impostor ───────────────────────
/** Bounded ITERATE(SUB, d, k) with a HAND-PICKED k: count is BAKED, not searched.
 *  Must pass the one instance whose true quotient is k and fail cross-instance —
 *  proving the winner's count is genuinely the μ output. */
export function runFixedCountFold(k: number, d: number, a: number): { q: number; r: number } {
  let acc = d;
  for (let i = 0; i < k; i++) acc = acc - a;
  return { q: k, r: acc };
}

// ── slice 4 (2026-07-06): the EXACT-QUOTIENT BOUNDARY, additively ─────────────
// Division-with-remainder above stays TOTAL and byte-identical: every existing
// surface returns (q, r) exactly as before. What was missing (the
// wall-forced-case slices' finding): the RECORDED boundary — "this division
// has no EXACT quotient among the current objects." The surface below ADDS
// that signal ALONGSIDE the earned (q, r), never replacing it, as a typed
// outcome the passive wall ledger can observe. Z3-honest: the boundary is
// emitted only after the real EuclideanOracle certifies
// d = q·a + r ∧ 0 ≤ r < a (fail-loud otherwise); the inexactness IS the
// certified r ≠ 0, never a recomputation. Nothing existing calls this
// function — behaviour preservation by construction.

export interface ExactQuotientPose { dividend: number; divisor: number; }

export type DivisionBoundaryOutcome =
  | { status: 'SOLVED-exact-quotient'; quotient: number; remainder: 0 }
  | {
      status: 'BLOCKED-exact-quotient-required';
      /** The SAME earned (q, r) — the success signal, present un-replaced. */
      quotient: number;
      remainder: number;
      wallEvent: {
        event: 'EXACT_QUOTIENT_REQUIRED';
        problem: string;
        closure: 'nonnegative';
        attempted: string;
        verifierStatus: string;
        witness: { kind: 'euclidean-remainder'; dividend: number; divisor: number; quotient: number; remainder: number };
        note: string;
      };
    };

async function divideWithBoundaryInner(
  pose: ExactQuotientPose,
  program: WhileFoldProgram,
  oracle: EuclideanOracle,
): Promise<DivisionBoundaryOutcome> {
  const { dividend, divisor } = pose;
  if (!Number.isFinite(dividend) || !Number.isFinite(divisor) || !Number.isInteger(dividend) || !Number.isInteger(divisor)) {
    throw new Error(`divideWithBoundary: malformed pose (${dividend}, ${divisor}) — integers only (fail-loud)`);
  }
  if (dividend < 0 || divisor <= 0) {
    throw new Error(`divideWithBoundary: (${dividend}, ${divisor}) outside the earned Euclidean domain (dividend ≥ 0, divisor > 0) (fail-loud)`);
  }
  const run = runWhileFold(program, dividend, divisor);
  if (!run.halted) throw new Error(`divideWithBoundary: earned program did not halt on (${dividend}, ${divisor}) (fail-loud)`);
  const q = run.count;
  const r = run.acc;
  if (!(await oracle.euclidean(dividend, divisor, q, r))) {
    throw new Error(`divideWithBoundary: Euclidean certificate refused for (${dividend}, ${divisor}, ${q}, ${r}) (fail-loud)`);
  }
  if (r === 0) return { status: 'SOLVED-exact-quotient', quotient: q, remainder: 0 };
  return {
    status: 'BLOCKED-exact-quotient-required',
    quotient: q,
    remainder: r,
    wallEvent: {
      event: 'EXACT_QUOTIENT_REQUIRED',
      problem: `u · ${divisor} = ${dividend}`,
      closure: 'nonnegative',
      attempted: 'earned constructive division (μ-fold) + Z3 Euclidean certificate',
      verifierStatus: `EuclideanOracle: ${dividend} = ${q}·${divisor} + ${r} ∧ 0 ≤ ${r} < ${divisor} ACCEPTED (ground, exact)`,
      witness: { kind: 'euclidean-remainder', dividend, divisor, quotient: q, remainder: r },
      note: `no exact quotient among the current objects: the earned division certifies remainder ${r} ≠ 0`,
    },
  };
}

/** C6-E2 observe-only export wrap: the passive wall ledger records BLOCKED-
 *  outcomes; SOLVED- outcomes append nothing; the caller receives the exact
 *  inner reference; inner exceptions propagate unwrapped. Recording is
 *  behaviour-neutral by the pinned wrap contract
 *  (wall_ledger_neutrality_controls, 34/34). */
export const divideWithBoundary = observeWallsAsync('math0', 'chunkB-exact-quotient', divideWithBoundaryInner);
