// math0/numberSystems.ts — CHUNK C: NUMBER SYSTEMS VIA CONTRADICTION (Stages 1–3).
// CAPTURE-MODE (2026-07-02, Fable 5, Monday Chunk-C emergency directive, Abhi-relayed).
//
// THE SHAPE OF THIS CHUNK: can ECN expand its OBJECT UNIVERSE when the current one
// hits a contradiction wall? Stage 1 shows the wall HONESTLY (the closed nonnegative
// system cannot pay the debt — machine-readable NEGATIVE_OBJECT_REQUIRED events with
// impossibility witnesses). Stage 2 admits signed integers as a DESIGNED UNLOCK forced
// by those wall events (honest label: designed representation, not autonomous concept
// synthesis). Stage 3 proves the unlock generalizes and that the old closure still
// blocks (mode isolation).
//
// ANTI-SMUGGLING:
//  - The wall fires from EVALUATION SEMANTICS (take-away cannot go below zero in the
//    nonnegative universe) or from exhausted witness search — NEVER from pose shape,
//    problem ids, parser routing, or a hard-coded 3−5 case.
//  - Witnesses are found by ECN-side bounded enumeration over the closure's object
//    universe with a REJECT-ONLY JS prefilter; Z3 is the sole ACCEPT judge. The
//    theorem prover NEVER generates the construction (its models are never read as
//    answers) — Z3's ∃-queries only CERTIFY impossibility (UNSAT under closure
//    constraints + SAT unrestricted = the required object lives outside the domain).
//  - No CAS, no ring rewrite engine, no normalizer-as-solver: addition/subtraction/
//    multiplication of CONCRETE signed objects is denotational evaluation; every
//    accepted equation is judged by Z3 as a ground formula.
//  - Signed representation: negative-valued CONST literals (Monday's "IntTerm with
//    negative literals" option — the smallest change; the AST already carries
//    value: number). The unlock is a UNIVERSE change, not an AST change. -0
//    canonicalizes to 0; malformed (non-integer/NaN/∞) fails loud.

import { MathExpr, MathEquation, C, printEquation, freeVars } from './ast';
import { observeWallsAsync } from '../../core/audit/wallLedger';

// ── universes / closures ──────────────────────────────────────────────────────
export type Closure = 'nonnegative' | 'signed';
export const WITNESS_RANGE = 64;   // bounded witness enumeration (QA-105 discipline)

/** Canonical object admission for a closure. Fail-loud on malformed numbers.
 *  -0 canonicalizes to 0 (no second zero). */
export function admitObject(v: number, closure: Closure): number {
  if (!Number.isFinite(v) || !Number.isInteger(v)) {
    throw new Error(`numberSystems: malformed object ${v} — integers only (fail-loud)`);
  }
  const canon = Object.is(v, -0) ? 0 : v;
  if (closure === 'nonnegative' && canon < 0) {
    throw new Error(`numberSystems: ${canon} is outside the nonnegative universe`);
  }
  return canon;
}

// ── Stage 1: closure evaluation — where the wall lives ────────────────────────
export interface EvalWall {
  wall: 'NEGATIVE_OBJECT_REQUIRED';
  at: string;                      // the sub-expression that could not be paid
  minuend: number;
  subtrahend: number;
  deficit: number;                 // how far outside the universe the result falls
}
export type ClosureValue = { ok: true; value: number } | { ok: false; wall: EvalWall };

/** Denotational evaluation of a VARIABLE-FREE expression under a closure.
 *  In the nonnegative universe, sub(a,b) with a<b is NOT an object — the wall.
 *  Generic semantics: no pose-shape cases, no special-cased literals. */
export function evalClosed(e: MathExpr, closure: Closure): ClosureValue {
  switch (e.kind) {
    case 'const': {
      if (!Number.isFinite(e.value) || !Number.isInteger(e.value)) {
        throw new Error(`evalClosed: malformed const ${e.value} (fail-loud)`);
      }
      const v = Object.is(e.value, -0) ? 0 : e.value;   // -0 canonicalizes; no second zero
      if (closure === 'nonnegative' && v < 0) {
        // A negative LITERAL is itself not an object of the nonnegative universe.
        return { ok: false, wall: { wall: 'NEGATIVE_OBJECT_REQUIRED', at: 'const', minuend: 0, subtrahend: -v, deficit: v } };
      }
      return { ok: true, value: v };
    }
    case 'var': throw new Error('evalClosed: variable in closed evaluation (caller must substitute first)');
    case 'add': case 'sub': case 'mul': {
      const l = evalClosed(e.left, closure); if (!l.ok) return l;
      const r = evalClosed(e.right, closure); if (!r.ok) return r;
      const raw = e.kind === 'add' ? l.value + r.value : e.kind === 'sub' ? l.value - r.value : l.value * r.value;
      const v = Object.is(raw, -0) ? 0 : raw;
      if (closure === 'nonnegative' && v < 0) {
        return {
          ok: false,
          wall: {
            wall: 'NEGATIVE_OBJECT_REQUIRED',
            at: e.kind, minuend: l.value, subtrahend: r.value, deficit: v,
          },
        };
      }
      return { ok: true, value: v };
    }
    case 'pow': throw new Error('evalClosed: pow not in Chunk C scope (fail-loud)');
  }
}

// ── the machine-readable wall event (Stage 1 required record) ─────────────────
export interface WallEvent {
  event: 'NEGATIVE_OBJECT_REQUIRED';
  problem: string;                        // printed equation
  closure: Closure;                       // the domain closure that failed
  attempted: string;                      // what was tried (eval / witness range)
  verifierStatus: string;                 // Z3's role in certifying the wall
  witness:                                // the impossibility witness
    | { kind: 'evaluation-deficit'; at: string; minuend: number; subtrahend: number; deficit: number }
    | { kind: 'existential-certificate'; closureUNSAT: true; unrestrictedSAT: boolean };
  note: string;                           // why the existing object space cannot satisfy it
}

// ── the Z3 integer judge (ground accepts + ∃-certificates; never a constructor) ──
export class NumberSystemJudge {
  private z3: any = null;
  private initialized = false;
  public z3Checks = 0;

  private async ensure(): Promise<void> {
    if (this.initialized) return;
    // @ts-ignore — z3-solver optional runtime dep (same init pattern as Math0Verifier)
    const { init } = await import('z3-solver');
    const { Context } = await init();
    this.z3 = new Context('math0-numsys');
    this.initialized = true;
  }

  private toZ3(e: MathExpr, x: any): any {
    const z3 = this.z3;
    switch (e.kind) {
      case 'const': return z3.Int.val(Object.is(e.value, -0) ? 0 : e.value);
      case 'var': return x;   // single-unknown poses only (Chunk C scope); fail-loud otherwise upstream
      case 'add': return this.toZ3(e.left, x).add(this.toZ3(e.right, x));
      case 'sub': return this.toZ3(e.left, x).sub(this.toZ3(e.right, x));
      case 'mul': return this.toZ3(e.left, x).mul(this.toZ3(e.right, x));
      case 'pow': throw new Error('numberSystems judge: pow out of scope');
    }
  }

  /** Ground judge: does the fully-substituted equation hold? (sole ACCEPT path) */
  async judgeGround(eq: MathEquation): Promise<'valid' | 'invalid' | 'unknown'> {
    await this.ensure(); this.z3Checks++;
    const z3 = this.z3;
    const solver = new z3.Solver();
    solver.add(z3.Not(this.toZ3(eq.left, null).eq(this.toZ3(eq.right, null))));
    const res = await solver.check();
    return res === 'unsat' ? 'valid' : res === 'sat' ? 'invalid' : 'unknown';
  }

  /** ∃-CERTIFICATE (judge-side only; the model is NEVER read as an answer):
   *  does any object satisfying `constrainNonneg` solve the equation? */
  async existsSolution(eq: MathEquation, constrainNonneg: boolean): Promise<'sat' | 'unsat' | 'unknown'> {
    await this.ensure(); this.z3Checks++;
    const z3 = this.z3;
    const x = z3.Int.const('x');
    const solver = new z3.Solver();
    solver.add(this.toZ3(eq.left, x).eq(this.toZ3(eq.right, x)));
    if (constrainNonneg) solver.add(x.ge(z3.Int.val(0)));
    const res = await solver.check();
    return res === 'sat' ? 'sat' : res === 'unsat' ? 'unsat' : 'unknown';
  }

  // ── slice 4 (2026-07-06): the WIDER-SORT existential (additive method) ──────
  private toZ3Real(e: MathExpr, u: any): any {
    const z3 = this.z3;
    switch (e.kind) {
      case 'const': return z3.Real.val(Object.is(e.value, -0) ? 0 : e.value);
      case 'var': return u;
      case 'add': return this.toZ3Real(e.left, u).add(this.toZ3Real(e.right, u));
      case 'sub': return this.toZ3Real(e.left, u).sub(this.toZ3Real(e.right, u));
      case 'mul': return this.toZ3Real(e.left, u).mul(this.toZ3Real(e.right, u));
      case 'pow': throw new Error('numberSystems judge: pow out of scope (wider-sort)');
    }
  }

  /** ∃-CERTIFICATE over the WIDER sort (Z3 Real / LRA): does ANY object of the
   *  wider sort solve the equation? Judge-side only — the model is NEVER read
   *  as an answer. HONESTY SCOPE: for poses LINEAR in a single unknown (the
   *  only fragment classifyWiderSort admits), LRA-satisfiability coincides
   *  with the existence of a RATIONAL witness (a linear equation with integer
   *  coefficients solves at a rational point or not at all). The certificate
   *  never speaks for nonlinear poses, where a real witness can be
   *  irrational. */
  async existsSolutionWiderSort(eq: MathEquation): Promise<'sat' | 'unsat' | 'unknown'> {
    await this.ensure(); this.z3Checks++;
    const z3 = this.z3;
    const u = z3.Real.const('u');
    const solver = new z3.Solver();
    solver.add(this.toZ3Real(eq.left, u).eq(this.toZ3Real(eq.right, u)));
    const res = await solver.check();
    return res === 'sat' ? 'sat' : res === 'unsat' ? 'unsat' : 'unknown';
  }
}

// ── classification: SOLVED / BLOCKED / REJECTED / UNKNOWN ─────────────────────
export type ClassifyStatus =
  | 'SOLVED-valid'
  | 'REJECTED-invalid'
  | 'BLOCKED-negative-object-required'
  | 'UNKNOWN-verifier';

export interface ClassifyOutcome {
  status: ClassifyStatus;
  witness?: number;                 // the accepted object for the unknown (Z3-judged)
  wallEvent?: WallEvent;
  z3Checks: number;
  note: string;
}

function substitute(e: MathExpr, name: string, v: number): MathExpr {
  switch (e.kind) {
    case 'var': return e.name === name ? C(v) : e;
    case 'const': return e;
    default: return { ...e, left: substitute(e.left, name, v), right: substitute(e.right, name, v) } as MathExpr;
  }
}

/** The Chunk-C classifier. Generic over poses: variable-free equations are judged by
 *  closure evaluation + Z3; single-unknown equations get an ECN-side bounded witness
 *  search over the closure's object universe (JS prefilter REJECT-ONLY; Z3 sole accept).
 *  When the universe is exhausted, Z3 ∃-certificates ratify WHY: no object in the
 *  closure works, but one exists outside → BLOCKED-negative-object-required. */
export async function classify(eq: MathEquation, closure: Closure, judge: NumberSystemJudge): Promise<ClassifyOutcome> {
  const z0 = judge.z3Checks;
  const unknowns = freeVars(eq);
  const problem = printEquation(eq);

  if (unknowns.length === 0) {
    // Closed equation: both sides must be OBJECTS of the closure first.
    for (const side of [eq.left, eq.right]) {
      const v = evalClosed(side, closure);
      if (!v.ok) {
        return {
          status: 'BLOCKED-negative-object-required',
          wallEvent: {
            event: 'NEGATIVE_OBJECT_REQUIRED', problem, closure,
            attempted: 'closure evaluation of both sides (denotational, generic)',
            verifierStatus: 'not consulted — the expression is not an object of this universe',
            witness: { kind: 'evaluation-deficit', at: v.wall.at, minuend: v.wall.minuend, subtrahend: v.wall.subtrahend, deficit: v.wall.deficit },
            note: `sub(${v.wall.minuend}, ${v.wall.subtrahend}) requires ${v.wall.deficit}, which is outside the ${closure} universe`,
          },
          z3Checks: judge.z3Checks - z0,
          note: 'wall during evaluation',
        };
      }
    }
    const verdict = await judge.judgeGround(eq);
    return {
      status: verdict === 'valid' ? 'SOLVED-valid' : verdict === 'invalid' ? 'REJECTED-invalid' : 'UNKNOWN-verifier',
      z3Checks: judge.z3Checks - z0,
      note: `closed equation, Z3 ground judge: ${verdict}`,
    };
  }

  if (unknowns.length > 1) {
    return { status: 'UNKNOWN-verifier', z3Checks: 0, note: 'multi-unknown poses out of Chunk C scope (fail-loud)' };
  }

  // Single unknown: ECN-side bounded witness enumeration over the closure universe.
  const name = unknowns[0];
  const lo = closure === 'signed' ? -WITNESS_RANGE : 0;
  for (let v = lo; v <= WITNESS_RANGE; v++) {
    const sL = substitute(eq.left, name, v);
    const sR = substitute(eq.right, name, v);
    const eL = evalClosed(sL, closure);
    const eR = evalClosed(sR, closure);
    if (!eL.ok || !eR.ok) continue;                      // wall under this witness — not an object here
    if (eL.value !== eR.value) continue;                 // JS prefilter: REJECT-ONLY
    const verdict = await judge.judgeGround({ kind: 'eq', left: sL, right: sR });  // Z3 = sole ACCEPT judge
    if (verdict === 'valid') {
      return { status: 'SOLVED-valid', witness: v, z3Checks: judge.z3Checks - z0, note: `witness ${name}=${v} (enumerated, Z3-judged)` };
    }
    if (verdict === 'unknown') return { status: 'UNKNOWN-verifier', z3Checks: judge.z3Checks - z0, note: 'Z3 unknown on ground formula' };
  }

  // Universe exhausted. Certify WHY via ∃-queries (judge-side; models never read).
  const inClosure = await judge.existsSolution(eq, closure === 'nonnegative');
  if (inClosure === 'unknown') return { status: 'UNKNOWN-verifier', z3Checks: judge.z3Checks - z0, note: 'Z3 unknown on closure ∃-certificate' };
  if (inClosure === 'sat') {
    // A closure object exists beyond the enumeration bound OR blocked by intermediate
    // walls — report honestly as blocked-by-bound, not a fake solve.
    return { status: 'UNKNOWN-verifier', z3Checks: judge.z3Checks - z0, note: `a ${closure} solution exists but outside the bounded witness range/wall — bounded-search honesty, no fake solve` };
  }
  const outside = await judge.existsSolution(eq, false);
  if (outside === 'sat') {
    return {
      status: 'BLOCKED-negative-object-required',
      wallEvent: {
        event: 'NEGATIVE_OBJECT_REQUIRED', problem, closure,
        attempted: `bounded witness enumeration ${lo}..${WITNESS_RANGE} over the ${closure} universe (all rejected)`,
        verifierStatus: 'Z3 ∃-certificate: UNSAT under closure constraint; SAT unrestricted',
        witness: { kind: 'existential-certificate', closureUNSAT: true, unrestrictedSAT: true },
        note: `no object of the ${closure} universe satisfies the equation, but an integer outside it does — the required object is outside the current domain`,
      },
      z3Checks: judge.z3Checks - z0,
      note: 'wall by existential certificate',
    };
  }
  return { status: 'REJECTED-invalid', z3Checks: judge.z3Checks - z0, note: 'no integer solution at all (Z3 ∃ UNSAT unrestricted)' };
}

// ── Stage 2: the designed unlock record (honest labels, forced by Stage 1) ────
export const SIGNED_OBJECT_UNLOCK = {
  event: 'DESIGNED_UNLOCK_FORCED_BY_CONTRADICTION',
  candidate: 'NEGATIVE_OBJECT_UNLOCK_CANDIDATE',
  date: '2026-07-02',
  representation: 'negative-valued CONST literals (IntTerm with negative literals — smallest change; universe extension, not AST change)',
  forcedBy: 'NEGATIVE_OBJECT_REQUIRED wall events (Stage 1): evaluation deficits + existential certificates',
  honesty: 'a DESIGNED representation handed over at the wall, not autonomous concept synthesis; the trace shows the wall preceded the unlock',
  semantics: 'denotational: signed objects map to Z3 integers; -0 canonicalizes to 0; malformed fails loud',
  notGranted: ['ring rewrite engine', 'CAS simplification', 'normalizer-as-solver', 'law rewrite', 'subtraction-shape answer hardcoding'],
} as const;

// ── slice 4 (2026-07-06): the WIDER-SORT boundary CLASSIFIER, additively ─────
// classify() above is UNTOUCHED — its integer-sort certificate ceiling, and
// every verdict it returns today, stays byte-identical. What was missing (the
// wall-forced-case slices' finding): for a pose with NO in-sort solution,
// classify's REJECTED-invalid cannot distinguish "needs a new object family"
// (u·3 = 7 — a rational object solves it) from "unsolvable anywhere"
// (x = x + 1). The classifier below certifies exactly that distinction:
// in-sort ∃ UNSAT (the judge's existing certificate) PLUS wider-sort ∃ over
// Z3 LRA — a REAL existential, never a heuristic. Nothing existing calls it;
// behaviour preservation by construction.
// SCOPE GUARDS (Z3 honesty, fail-closed): exactly one unknown, and LINEAR in
// that unknown — outside the linear fragment an LRA witness may be
// irrational, so the classifier refuses (UNKNOWN-verifier) rather than
// over-claim a rational-sort object.

export interface WiderSortCertificate {
  kind: 'wider-sort-existential-certificate';
  inSortUNSAT: true;
  widerSortSAT: boolean;
  widerSort: 'LRA-real (rational witness on the admitted linear fragment)';
}

export type WiderSortClassifyOutcome =
  | { status: 'IN-SORT-SOLVABLE'; note: string }
  | {
      status: 'BLOCKED-wider-sort-object-required';
      wallEvent: {
        event: 'WIDER_SORT_OBJECT_REQUIRED';
        problem: string;
        closure: Closure;
        attempted: string;
        verifierStatus: string;
        witness: WiderSortCertificate;
        note: string;
      };
    }
  | { status: 'REJECTED-invalid'; note: string }
  | { status: 'UNKNOWN-verifier'; note: string };

/** Full-traversal pow detector — deliberately INDEPENDENT of the linearity
 *  walk below, which short-circuits past non-unknown-bearing subterms and so
 *  can never be relied on to visit every node (review round 2, 2026-07-07:
 *  a pow on mul's constant side — or under any unknown-free mul subterm —
 *  escaped the cb2cee5 per-node rejection and crashed in the translators).
 *  The admitted fragment must be exactly what BOTH Z3 translators handle
 *  (const/var/add/sub/mul), so pow is refused at ANY position via this
 *  exhaustive walk, before linearity is even asked. */
function containsPow(e: MathExpr): boolean {
  switch (e.kind) {
    case 'const': case 'var': return false;
    case 'pow': return true;
    case 'add': case 'sub': case 'mul': return containsPow(e.left) || containsPow(e.right);
  }
}

/** Is `e` linear in the unknown `name`? mul may carry the unknown on at most
 *  one side. NOTE (review round 2): this walk SHORT-CIRCUITS past subterms
 *  that do not carry the unknown, so it must never be the totality guard for
 *  pow — that is `containsPow` above, run first. The per-node pow rejection
 *  here stays as belt-and-braces only. */
function linearInUnknown(e: MathExpr, name: string): boolean {
  const contains = (x: MathExpr): boolean =>
    x.kind === 'var' ? x.name === name
      : x.kind === 'const' ? false
        : contains(x.left) || contains(x.right);
  const linear = (x: MathExpr): boolean => {
    switch (x.kind) {
      case 'const': return true;
      case 'var': return true;
      case 'add': case 'sub': return linear(x.left) && linear(x.right);
      case 'mul': {
        const l = contains(x.left);
        const r = contains(x.right);
        if (l && r) return false;                       // unknown × unknown — nonlinear
        return l ? linear(x.left) : r ? linear(x.right) : true;
      }
      case 'pow': return false;                         // outside BOTH translators' fragment — refuse, never crash
    }
  };
  return linear(e);
}

async function classifyWiderSortInner(
  eq: MathEquation,
  closure: Closure,
  judge: NumberSystemJudge,
): Promise<WiderSortClassifyOutcome> {
  const unknowns = freeVars(eq);
  const problem = printEquation(eq);
  if (unknowns.length !== 1) {
    return { status: 'UNKNOWN-verifier', note: `wider-sort classifier admits exactly one unknown (got ${unknowns.length}) — fail-closed` };
  }
  const name = unknowns[0];
  if (containsPow(eq.left) || containsPow(eq.right)) {
    // Review round 2 (2026-07-07): exhaustive, position-independent — the
    // linearity walk below short-circuits and must not carry this duty.
    return { status: 'UNKNOWN-verifier', note: 'pose contains pow — outside both translators\' fragment (const/var/add/sub/mul at every node); fail-closed regardless of pow position' };
  }
  if (!linearInUnknown(eq.left, name) || !linearInUnknown(eq.right, name)) {
    return { status: 'UNKNOWN-verifier', note: 'pose is nonlinear in the unknown — outside the honest LRA fragment (a real witness may be irrational); fail-closed' };
  }
  const inSort = await judge.existsSolution(eq, closure === 'nonnegative');
  if (inSort === 'unknown') return { status: 'UNKNOWN-verifier', note: 'Z3 unknown on the in-sort ∃-certificate' };
  if (inSort === 'sat') {
    return { status: 'IN-SORT-SOLVABLE', note: 'an object of the current sort satisfies the pose — no boundary here (witness search is classify\'s job, not this certifier\'s)' };
  }
  const wider = await judge.existsSolutionWiderSort(eq);
  if (wider === 'unknown') return { status: 'UNKNOWN-verifier', note: 'Z3 unknown on the wider-sort ∃-certificate' };
  if (wider === 'sat') {
    return {
      status: 'BLOCKED-wider-sort-object-required',
      wallEvent: {
        event: 'WIDER_SORT_OBJECT_REQUIRED',
        problem,
        closure,
        attempted: 'in-sort ∃-certificate (integer sort) + wider-sort ∃-certificate (Z3 LRA)',
        verifierStatus: 'Z3: in-sort ∃ UNSAT; wider-sort ∃ (LRA) SAT — a real existential; models never read as answers',
        witness: {
          kind: 'wider-sort-existential-certificate',
          inSortUNSAT: true,
          widerSortSAT: true,
          widerSort: 'LRA-real (rational witness on the admitted linear fragment)',
        },
        note: `no object of the ${closure} sort satisfies ${problem}, but an object of the wider sort does — the required object is outside the current sort`,
      },
    };
  }
  return { status: 'REJECTED-invalid', note: 'no solution even over the wider sort (Z3 LRA ∃ UNSAT) — not a boundary, genuinely unsolvable' };
}

/** C6-E2 observe-only export wrap (behaviour-neutral recording; the pinned
 *  wrap contract returns the exact inner reference, records only wall-tagged
 *  outcomes, and lets inner exceptions propagate unwrapped). */
export const classifyWiderSort = observeWallsAsync('math0', 'chunkC-wider-sort', classifyWiderSortInner);
