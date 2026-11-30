// spike/compoundSortClassifier.ts — COMPOUND-SORT BOUNDARY CLASSIFIER (R1/R2
// full-loop build, 2026-07-09, Fable 5). SPIKE-BRANCH-ONLY · NO_HEADLINE.
// Design: src/spine/R1R2_FULL_LOOP_DESIGN.md §D1 — read it first.
//
// WHAT WAS MISSING (the OI-117 Stage-2 finding this closes): for a pose whose
// solution needs BOTH missing rungs (e.g. 2·u + 5 = 0 → u = −5/2), the
// existing wider-sort detector certifies ONE jump to the terminal LRA-real
// sort — sign ∧ denominator collapsed — so no dependent chain can even be
// posed. This classifier certifies the boundary PER AXIS: a 2×2 Z3
// ∃-certificate grid over {integer, rational} × {nonneg, signed}, from which
// each axis's necessity is CERTIFIED (not assumed):
//
//                integer sort         rational sort (LRA)
//   nonneg       q00 = ∃u≥0 ∈ ℤ       q01 = ∃u≥0 ∈ ℚ
//   signed       q10 = ∃u   ∈ ℤ       q11 = ∃u   ∈ ℚ
//
//   'sign'        is needed ⇔ q01 UNSAT (denominator alone insufficient)
//   'denominator' is needed ⇔ q10 UNSAT (sign alone insufficient)
//
// DISCIPLINE (inherited from classifyWiderSort, byte-for-byte in spirit):
//  - ∃-queries are judge-side CERTIFICATES ONLY — models are NEVER read as
//    answers. The held-out composed universe is touched only by the scorer.
//  - HONESTY SCOPE: exactly one unknown, LINEAR in that unknown (outside the
//    linear fragment an LRA witness may be irrational → refuse, fail-closed).
//    pow refused at ANY position by an exhaustive walk run FIRST (the
//    review-round-2 lesson: the linearity walk short-circuits and must not
//    carry the totality duty).
//  - ADDITIVE: nothing existing calls this; classify / classifyWiderSort and
//    every verdict they return stay byte-identical (numberSystems.ts is NOT
//    touched — this module carries its own Z3 context, the RationalJudge
//    init pattern).
//
// AXIS-ISOLATING INTERMEDIATES (the math0 R1 leg's raw material, D4): for
// each certified-needed axis the classifier also emits the canonical
// intermediate demand derived from pose material by a fixed structural rule
// (coefficient a, offset b, target c — parsed structurally, never solved):
//   sign        →  u + b = c        (coefficient dropped)
//   denominator →  u · a = |c − b|  (offset removed; magnitude isolates the
//                                    denominator axis away from sign)
// Each intermediate is CERTIFIED single-axis at detection time (base-grant
// ∃ UNSAT ∧ axis-grant ∃ SAT); a failed certification is a typed death in
// the witness, never a silent keep. All certification lives HERE (the
// detector legitimately holds the judge); the producer and decomposer
// downstream stay blind and only copy/read the recorded evidence.

import { MathExpr, MathEquation, freeVars, printEquation } from '../domains/math0/ast';
import { observeWallsAsync } from '../core/audit/wallLedger';

// ── scope guards (same rationale as the wider-sort classifier's; kept local
//    so the domain module stays byte-identical to main) ───────────────────────

/** Exhaustive, position-independent pow detector — run FIRST (totality duty). */
function containsPow(e: MathExpr): boolean {
  switch (e.kind) {
    case 'const': case 'var': return false;
    case 'pow': return true;
    case 'add': case 'sub': case 'mul': return containsPow(e.left) || containsPow(e.right);
  }
}

/** Linear in the unknown: mul may carry the unknown on at most one side. */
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
        if (l && r) return false;
        return l ? linear(x.left) : r ? linear(x.right) : true;
      }
      case 'pow': return false;
    }
  };
  return linear(e);
}

// ── structural parse of the supported compound linear shape ──────────────────
// coeff·u + offset = target (mul side / add side / equation sides each may be
// mirrored). Anything else → null; the grid still certifies, but no
// intermediates are emitted (fail-closed, never guessed).

export interface LinearParse { coeff: number; offset: number; target: number }

export function parseCompoundLinear(eq: MathEquation): LinearParse | null {
  const asConst = (e: MathExpr): number | null =>
    e.kind === 'const' && Number.isFinite(e.value) && Number.isInteger(e.value) ? e.value : null;
  const asCoeffVar = (e: MathExpr): number | null => {
    if (e.kind !== 'mul') return null;
    const cL = asConst(e.left);
    if (cL !== null && e.right.kind === 'var') return cL;
    const cR = asConst(e.right);
    if (cR !== null && e.left.kind === 'var') return cR;
    return null;
  };
  const trySides = (a: MathExpr, b: MathExpr): LinearParse | null => {
    const target = asConst(b);
    if (target === null || a.kind !== 'add') return null;
    const cL = asCoeffVar(a.left); const oR = asConst(a.right);
    if (cL !== null && oR !== null) return { coeff: cL, offset: oR, target };
    const cR = asCoeffVar(a.right); const oL = asConst(a.left);
    if (cR !== null && oL !== null) return { coeff: cR, offset: oL, target };
    return null;
  };
  return trySides(eq.left, eq.right) ?? trySides(eq.right, eq.left);
}

// ── the spike-local Z3 judge (RationalJudge init pattern; certificates only) ──

export class CompoundSortJudge {
  private z3: any = null;
  private initialized = false;
  public z3Checks = 0;

  private async ensure(): Promise<void> {
    if (this.initialized) return;
    // @ts-ignore — z3-solver optional runtime dep (same init pattern as RationalJudge)
    const { init } = await import('z3-solver');
    const { Context } = await init();
    this.z3 = new Context('math0-compound-sort');
    this.initialized = true;
  }

  private toZ3(e: MathExpr, u: any, mk: (n: number) => any): any {
    switch (e.kind) {
      case 'const': return mk(Object.is(e.value, -0) ? 0 : e.value);
      case 'var': return u;
      case 'add': return this.toZ3(e.left, u, mk).add(this.toZ3(e.right, u, mk));
      case 'sub': return this.toZ3(e.left, u, mk).sub(this.toZ3(e.right, u, mk));
      case 'mul': return this.toZ3(e.left, u, mk).mul(this.toZ3(e.right, u, mk));
      case 'pow': throw new Error('compoundSortClassifier judge: pow out of scope');
    }
  }

  /** ∃-certificate over one cell of the grid. sort: integer|rational;
   *  nonneg: constrain u ≥ 0. Judge-side only — the model is NEVER read. */
  async existsInCell(eq: MathEquation, sort: 'integer' | 'rational', nonneg: boolean): Promise<'sat' | 'unsat' | 'unknown'> {
    await this.ensure(); this.z3Checks++;
    const z3 = this.z3;
    const u = sort === 'integer' ? z3.Int.const('u') : z3.Real.const('u');
    const mk = sort === 'integer' ? (n: number) => z3.Int.val(n) : (n: number) => z3.Real.val(n);
    const solver = new z3.Solver();
    solver.add(this.toZ3(eq.left, u, mk).eq(this.toZ3(eq.right, u, mk)));
    if (nonneg) solver.add(u.ge(mk(0)));
    const res = await solver.check();
    return res === 'sat' ? 'sat' : res === 'unsat' ? 'unsat' : 'unknown';
  }

  /** Ground judge for the scorer (concrete p/q witness of coeff·u+offset=target
   *  as the INTEGER identity coeff·p + offset·q = target·q — exact, no reals).
   *  Sole ACCEPT path of the composed-universe scorer; prefilter is REJECT-ONLY. */
  async judgeGroundRational(coeff: number, offset: number, target: number, p: number, q: number): Promise<'valid' | 'invalid' | 'unknown'> {
    await this.ensure(); this.z3Checks++;
    const z3 = this.z3;
    const I = (n: number) => z3.Int.val(n);
    const solver = new z3.Solver();
    solver.add(z3.Not(I(coeff).mul(I(p)).add(I(offset).mul(I(q))).eq(I(target).mul(I(q)))));
    const res = await solver.check();
    return res === 'unsat' ? 'valid' : res === 'sat' ? 'invalid' : 'unknown';
  }
}

// ── outcome types ─────────────────────────────────────────────────────────────

export type CompoundAxis = 'sign' | 'denominator';

export interface AxisIntermediate {
  axis: CompoundAxis;
  op: 'add' | 'mul';
  operand: number;               // the number paired with u under op
  target: number;
  /** certification: no object with only the BASE grants satisfies it … */
  baseGrant: 'UNSAT';
  /** … while an object with THIS axis granted does. */
  axisGrant: 'SAT';
}

export interface CompoundSortCertificate {
  kind: 'compound-sort-certificate';
  inSortUNSAT: true;             // q00 — the recorded (base) sort refuses
  fullSortSAT: true;             // q11 — the full composed sort answers
  /** ∃-results with exactly ONE axis granted (the necessity evidence). */
  grantOnly: { sign: 'sat' | 'unsat'; denominator: 'sat' | 'unsat' };
  /** Axes certified NEEDED: 'sign' ⇔ grantOnly.denominator unsat;
   *  'denominator' ⇔ grantOnly.sign unsat. */
  axesNeeded: CompoundAxis[];
  /** Structural parse of the pose (coeff·u + offset = target), when supported. */
  parse: LinearParse | null;
  /** Certified axis-isolating intermediates (only for needed axes). */
  intermediates: AxisIntermediate[];
  /** Intermediates whose own certification failed (typed, never silent). */
  intermediateDeaths: Array<{ axis: CompoundAxis; reason: string }>;
}

export type CompoundSortOutcome =
  | { status: 'IN-SORT-SOLVABLE'; note: string }
  | {
      status: 'BLOCKED-compound-sort-object-required';
      wallEvent: {
        event: 'COMPOUND_SORT_OBJECT_REQUIRED';
        problem: string;
        closure: string;
        attempted: string;
        verifierStatus: string;
        witness: CompoundSortCertificate;
        note: string;
      };
    }
  | { status: 'REJECTED-invalid'; note: string }
  | { status: 'UNKNOWN-verifier'; note: string };

// ── the classifier ────────────────────────────────────────────────────────────

async function classifyCompoundSortInner(
  eq: MathEquation,
  closure: 'nonnegative',
  judge: CompoundSortJudge,
): Promise<CompoundSortOutcome> {
  const unknowns = freeVars(eq);
  const problem = printEquation(eq);
  if (unknowns.length !== 1) {
    return { status: 'UNKNOWN-verifier', note: `compound-sort classifier admits exactly one unknown (got ${unknowns.length}) — fail-closed` };
  }
  if (containsPow(eq.left) || containsPow(eq.right)) {
    return { status: 'UNKNOWN-verifier', note: 'pose contains pow — outside the translators\' fragment; fail-closed regardless of position' };
  }
  const name = unknowns[0];
  if (!linearInUnknown(eq.left, name) || !linearInUnknown(eq.right, name)) {
    return { status: 'UNKNOWN-verifier', note: 'pose is nonlinear in the unknown — outside the honest LRA fragment; fail-closed' };
  }

  // The 2×2 grid. Any 'unknown' from Z3 → fail-closed refusal.
  const q00 = await judge.existsInCell(eq, 'integer', true);    // base: nonneg ℤ
  if (q00 === 'unknown') return { status: 'UNKNOWN-verifier', note: 'Z3 unknown on the base-sort ∃-certificate' };
  if (q00 === 'sat') {
    return { status: 'IN-SORT-SOLVABLE', note: 'an object of the current sort satisfies the pose — no boundary here (witness search is classify\'s job, not this certifier\'s)' };
  }
  const q11 = await judge.existsInCell(eq, 'rational', false);  // full: signed ℚ (LRA)
  if (q11 === 'unknown') return { status: 'UNKNOWN-verifier', note: 'Z3 unknown on the full-sort ∃-certificate' };
  if (q11 === 'unsat') {
    return { status: 'REJECTED-invalid', note: 'no solution even over the full composed sort (Z3 LRA ∃ UNSAT) — not a boundary, genuinely unsolvable' };
  }
  const q10 = await judge.existsInCell(eq, 'integer', false);   // sign granted only
  if (q10 === 'unknown') return { status: 'UNKNOWN-verifier', note: 'Z3 unknown on the sign-grant ∃-certificate' };
  const q01 = await judge.existsInCell(eq, 'rational', true);   // denominator granted only
  if (q01 === 'unknown') return { status: 'UNKNOWN-verifier', note: 'Z3 unknown on the denominator-grant ∃-certificate' };

  const axesNeeded: CompoundAxis[] = [];
  if (q01 === 'unsat') axesNeeded.push('sign');                 // denominator alone insufficient
  if (q10 === 'unsat') axesNeeded.push('denominator');          // sign alone insufficient

  // Axis-isolating intermediates from pose material (structural rule), each
  // certified single-axis; failures are typed deaths.
  const parse = parseCompoundLinear(eq);
  const intermediates: AxisIntermediate[] = [];
  const intermediateDeaths: Array<{ axis: CompoundAxis; reason: string }> = [];
  if (parse !== null) {
    const { coeff, offset, target } = parse;
    for (const axis of axesNeeded) {
      if (axis === 'sign') {
        // u + offset = target — the coefficient dropped.
        const sub: MathEquation = {
          kind: 'eq',
          left: { kind: 'add', left: { kind: 'var', name }, right: { kind: 'const', value: offset } },
          right: { kind: 'const', value: target },
        } as MathEquation;
        const base = await judge.existsInCell(sub, 'integer', true);
        const grant = await judge.existsInCell(sub, 'integer', false);
        if (base === 'unsat' && grant === 'sat') {
          intermediates.push({ axis, op: 'add', operand: offset, target, baseGrant: 'UNSAT', axisGrant: 'SAT' });
        } else {
          intermediateDeaths.push({ axis, reason: `sign intermediate u+${offset}=${target} not single-axis (base=${base}, grant=${grant})` });
        }
      } else {
        // u · coeff = |target − offset| — offset removed, magnitude isolates
        // the denominator axis away from sign.
        const mag = Math.abs(target - offset);
        const sub: MathEquation = {
          kind: 'eq',
          left: { kind: 'mul', left: { kind: 'var', name }, right: { kind: 'const', value: coeff } },
          right: { kind: 'const', value: mag },
        } as MathEquation;
        const base = await judge.existsInCell(sub, 'integer', false);     // sign already granted — ℤ
        const grant = await judge.existsInCell(sub, 'rational', true);    // this axis granted — nonneg ℚ
        if (base === 'unsat' && grant === 'sat') {
          intermediates.push({ axis, op: 'mul', operand: coeff, target: mag, baseGrant: 'UNSAT', axisGrant: 'SAT' });
        } else {
          intermediateDeaths.push({ axis, reason: `denominator intermediate u·${coeff}=${mag} not single-axis (base=${base}, grant=${grant})` });
        }
      }
    }
  }

  return {
    status: 'BLOCKED-compound-sort-object-required',
    wallEvent: {
      event: 'COMPOUND_SORT_OBJECT_REQUIRED',
      problem,
      closure,
      attempted: 'per-axis ∃-certificate grid: {integer, rational (LRA)} × {nonneg, signed}',
      verifierStatus: 'Z3: base ∃ UNSAT; full composed-sort ∃ SAT; single-axis grants certify each axis\'s necessity — models never read as answers',
      witness: {
        kind: 'compound-sort-certificate',
        inSortUNSAT: true,
        fullSortSAT: true,
        grantOnly: { sign: q10, denominator: q01 },
        axesNeeded,
        parse,
        intermediates,
        intermediateDeaths,
      },
      note: `no object of the ${closure} sort satisfies ${problem}; an object of the full composed sort does; certified needed axes: [${axesNeeded.join(', ')}]`,
    },
  };
}

/** C6-E2 observe-only export wrap — compound walls are REAL recorded events
 *  (behaviour-neutral recording; exact inner reference returned; inner
 *  exceptions propagate unwrapped). */
export const classifyCompoundSort = observeWallsAsync('math0', 'spike-compound-sort', classifyCompoundSortInner);
