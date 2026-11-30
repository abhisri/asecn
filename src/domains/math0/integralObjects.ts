// math0/integralObjects.ts — CHUNK H: INTEGRAL / FTC CAPSTONE.
// CAPTURE-MODE (2026-07-02, Fable 5, Monday Chunk-H emergency directive).
//
// THE KNOWN WALL, treated as a GATE: symbolic-n sum formulas need INDUCTION, and
// Z3 does not do induction. Nothing here claims ∀n. The honest shapes:
//
//   FINITE RIEMANN SUMS   — explicit bounded iteration, EXACT rationals (Chunk C,
//                           riding the bounded DIV license), never a limit claim.
//   SUM LAWS              — INSTANCE_GATED candidates from a general closed-form
//                           grammar: trained on finite-iteration values, held out
//                           on MORE finite iteration. Not induction. Labelled.
//   RIEMANN INTEGRALS     — a DESIGNED fragment rule over rational-in-1/n forms:
//                           S_n is instance-FITTED to A + B/n + C/n² (exact, at
//                           several n, reject-only prefilter + rational judge);
//                           the designed rule takes A. INSTANCE_GATED — the 1/n
//                           form is fitted, not induction-proven. Labelled.
//   ANTIDERIVATIVES       — INVERSE SEARCH: candidate F = G/den (integer-coeff G),
//                           checked by the CHUNK-G second-order certificate on
//                           D[G] ≡ den·f. No table, no CAS, no rule application.
//   FTC                   — an INERT capstone law record over instances where BOTH
//                           evidence sides exist (Riemann candidate + verified
//                           antiderivative difference) and AGREE (rational judge).
//                           Not a theorem of analysis. Labelled.
//
// FORBIDDEN (and absent): general integrator · integration/antiderivative table ·
// symbolic summation engine · induction proof · proof assistant (canUseProofAssistant
// typed false; a required bridge is a STOP condition, not an implementation) · CAS ·
// differential equations · float/epsilon · samples-as-proof · model extraction.

import { MathExpr, V, C, Add, Sub, printExpr } from './ast';
import { FunctionRegistry } from './functionObjects';
import { RationalObject, makeRational, RationalJudge } from './rationalObjects';
import { makeRationalBig, bigPairToRecord } from '../../core/exactRational';
import { certifyDerivativeSecondOrder } from './derivativeObjects';
import { EarnedVocabularyRegistry } from '../../core/governance/earnedVocabulary';
import { WhileFoldProgram } from './controlPrimitives';
import { Math0Verifier } from './verifier';
import { licenseBrandLive } from './licensedConstruction';

// ── shared helpers (exact integers; structural license gate — the named seam) ──
function usesOp(e: MathExpr, kind: 'mul' | 'pow'): boolean {
  if (e.kind === kind) return true;
  if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') {
    return usesOp(e.left, kind) || usesOp(e.right, kind);
  }
  return false;
}
function isPolyFragment(e: MathExpr, vars: string[]): boolean {
  switch (e.kind) {
    case 'var': return vars.includes(e.name);
    case 'const': return Number.isInteger(e.value);
    case 'add': case 'sub': case 'mul': return isPolyFragment(e.left, vars) && isPolyFragment(e.right, vars);
    case 'pow': return isPolyFragment(e.left, vars) && e.right.kind === 'const' && Number.isInteger(e.right.value) && e.right.value >= 1 && e.right.value <= 8;
  }
}
function evalPolyInt(e: MathExpr, env: Map<string, number>): number {
  switch (e.kind) {
    case 'var': { const v = env.get(e.name); if (v === undefined) throw new Error(`integralObjects: unbound '${e.name}'`); return v; }
    case 'const': return Object.is(e.value, -0) ? 0 : e.value;
    case 'add': return evalPolyInt(e.left, env) + evalPolyInt(e.right, env);
    case 'sub': return evalPolyInt(e.left, env) - evalPolyInt(e.right, env);
    case 'mul': return evalPolyInt(e.left, env) * evalPolyInt(e.right, env);
    case 'pow': { const b = evalPolyInt(e.left, env); const p = evalPolyInt(e.right, env); let a = b; for (let i = 1; i < p; i++) a *= b; return a; }
  }
}
/** Stratum-1 EXACT integer polynomial evaluation in bigint — the AST holds
 *  grammar-bounded integer leaves (lossless to bigint), so a value that overflows
 *  2^53 is computed exactly here instead of being silently rounded inside the
 *  number arithmetic. Used where the RESULT feeds a magnitude-sensitive difference
 *  (the FTC cancellation case: Gat(b)−Gat(a) with each side past 2^53). */
function evalPolyIntBig(e: MathExpr, env: Map<string, bigint>): bigint {
  switch (e.kind) {
    case 'var': { const v = env.get(e.name); if (v === undefined) throw new Error(`integralObjects: unbound '${e.name}'`); return v; }
    case 'const': return BigInt(Object.is(e.value, -0) ? 0 : e.value);
    case 'add': return evalPolyIntBig(e.left, env) + evalPolyIntBig(e.right, env);
    case 'sub': return evalPolyIntBig(e.left, env) - evalPolyIntBig(e.right, env);
    case 'mul': return evalPolyIntBig(e.left, env) * evalPolyIntBig(e.right, env);
    case 'pow': { const b = evalPolyIntBig(e.left, env); const p = evalPolyIntBig(e.right, env); let a = b; for (let i = 1n; i < p; i++) a *= b; return a; }
  }
}
// rational ops through Chunk-C's LICENSE-GATED constructors (the DIV ride is real).
// REPRESENTATION HYGIENE (recorded): results are canonicalized to lowest terms so
// iterated sums keep exact integer magnitudes inside Number.MAX_SAFE_INTEGER — the
// Chunk-C sign-normalization precedent extended to magnitude. Equivalence still
// never NEEDS reduction (cross-multiplication remains the judge); magnitudes do.
type DivVocab = EarnedVocabularyRegistry<WhileFoldProgram>;
function canon(v: DivVocab, num: number, den: number): RationalObject | null {
  let a = Math.abs(num), b = Math.abs(den);
  while (b) { const t = a % b; a = b; b = t; }         // plain modulo hygiene, not a primitive
  const g = a === 0 ? 1 : a;
  return makeRational(v, num / g, den / g);
}
function rAdd(v: DivVocab, x: RationalObject, y: RationalObject): RationalObject | null {
  return canon(v, x.num * y.den + y.num * x.den, x.den * y.den);
}
function rMul(v: DivVocab, x: RationalObject, y: RationalObject): RationalObject | null {
  return canon(v, x.num * y.num, x.den * y.den);
}
function rSub(v: DivVocab, x: RationalObject, y: RationalObject): RationalObject | null {
  return canon(v, x.num * y.den - y.num * x.den, x.den * y.den);
}
/** Evaluate a polynomial body at a RATIONAL point — exact, license-gated. */
function evalPolyRational(v: DivVocab, e: MathExpr, name: string, x: RationalObject): RationalObject | null {
  switch (e.kind) {
    case 'var': return e.name === name ? x : null;
    case 'const': return makeRational(v, e.value, 1);
    case 'add': { const l = evalPolyRational(v, e.left, name, x); const r = evalPolyRational(v, e.right, name, x); return l && r ? rAdd(v, l, r) : null; }
    case 'sub': { const l = evalPolyRational(v, e.left, name, x); const r = evalPolyRational(v, e.right, name, x); return l && r ? rSub(v, l, r) : null; }
    case 'mul': { const l = evalPolyRational(v, e.left, name, x); const r = evalPolyRational(v, e.right, name, x); return l && r ? rMul(v, l, r) : null; }
    case 'pow': {
      const b = evalPolyRational(v, e.left, name, x); if (!b) return null;
      const p = (e.right as any).value; let acc: RationalObject | null = b;
      for (let i = 1; i < p && acc; i++) acc = rMul(v, acc, b);
      return acc;
    }
  }
}

// ── Stage 1: the governed object layer ────────────────────────────────────────
export interface IntegralPermissions {
  canEvaluateFiniteSum: boolean;
  canUseSymbolicSumLaw: false;          // TYPED LITERAL FALSE by default
  canEvaluateDefiniteIntegral: boolean; // true only on candidates that EARNED both evidence sides
  canUseAsFTCLaw: false;                // TYPED LITERAL FALSE
  canSolveDifferentialEquation: false;  // TYPED LITERAL FALSE
  canGeneralIntegrate: false;           // TYPED LITERAL FALSE
  canUseCAS: false;                     // TYPED LITERAL FALSE
  canUseProofAssistant: false;          // TYPED LITERAL FALSE — a required bridge is a STOP, not a feature
}
const BASE_PERMS = { canUseSymbolicSumLaw: false as const, canUseAsFTCLaw: false as const, canSolveDifferentialEquation: false as const, canGeneralIntegrate: false as const, canUseCAS: false as const, canUseProofAssistant: false as const };

export const RIEMANN_N_CAP = 64;

// ── Stage 2: finite Riemann sums (bounded, exact, never a limit claim) ────────
export type RiemannOutcome =
  | { status: 'FINITE-SUM'; n: number; value: RationalObject; claim: 'FINITE_RIEMANN_SUM_CANDIDATE — exact finite value; NOT a limit, NOT an integral, NOT a proof' }
  | { status: 'BLOCKED-malformed-bounds' } | { status: 'BLOCKED-search-bound'; cap: number }
  | { status: 'BLOCKED-unsupported-fragment' } | { status: 'REFUSED-no-license' }
  | { status: 'BLOCKED-license-required'; missing: string };

/** Right-endpoint Riemann sum by EXPLICIT bounded iteration: dx=(b−a)/n,
 *  x_i=a+i·dx, Σ f(x_i)·dx — every step exact rational, license-gated. */
export function finiteRiemannSum(
  fnReg: FunctionRegistry, fId: string, a: number, b: number, n: number, divVocab: DivVocab,
): RiemannOutcome {
  const f = fnReg.get(fId);
  if (!f) return { status: 'BLOCKED-unsupported-fragment' };
  if (!Number.isInteger(a) || !Number.isInteger(b) || a >= b) return { status: 'BLOCKED-malformed-bounds' };
  if (!Number.isInteger(n) || n < 1) return { status: 'BLOCKED-malformed-bounds' };
  if (n > RIEMANN_N_CAP) return { status: 'BLOCKED-search-bound', cap: RIEMANN_N_CAP };
  if (!isPolyFragment(f.body, [f.params[0]])) return { status: 'BLOCKED-unsupported-fragment' };
  // CODEX FIX 4 (the physical license): every mul/pow node in a consumed body must
  // have been built through a LIVE construct-license (brand check) — raw-constructor
  // bodies are refused. Structural, tamper-proof, declaration-independent.
  const unlicensed = (e: MathExpr): boolean => {
    if ((e.kind === 'mul' || e.kind === 'pow') && !licenseBrandLive(e)) return true;   // LIVE brand: op-kind match + license still live
    if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') {
      return unlicensed(e.left) || unlicensed(e.right);
    }
    return false;
  };
  if (unlicensed(f.body)) return { status: 'BLOCKED-license-required', missing: 'license-built mul/pow nodes' } as any;
  const dx = makeRational(divVocab, b - a, n);
  if (!dx) return { status: 'REFUSED-no-license' };
  let sum = makeRational(divVocab, 0, 1);
  for (let i = 1; i <= n && sum; i++) {
    const xi = rAdd(divVocab, makeRational(divVocab, a, 1)!, rMul(divVocab, makeRational(divVocab, i, 1)!, dx)!);
    if (!xi) return { status: 'REFUSED-no-license' };
    const fxi = evalPolyRational(divVocab, f.body, f.params[0], xi);
    if (!fxi) return { status: 'REFUSED-no-license' };
    sum = rAdd(divVocab, sum!, rMul(divVocab, fxi, dx)!);
  }
  if (!sum) return { status: 'REFUSED-no-license' };
  return { status: 'FINITE-SUM', n, value: sum, claim: 'FINITE_RIEMANN_SUM_CANDIDATE — exact finite value; NOT a limit, NOT an integral, NOT a proof' };
}

// ── Stage 3: instance-gated sum laws (THE WALL, handled as a gate) ────────────
// Σ_{i=1..n} base(i) with base ∈ {1, i, i²}: candidate closed forms are points in a
// general grammar (c3·n³+c2·n²+c1·n+c0)/den — WRONG forms included. Trained on
// finite-iteration values, held out on MORE finite iteration. NO ∀n CLAIM.
export type SumBase = 'one' | 'i' | 'i2';
export function iterToSum(base: SumBase, n: number): number {
  let s = 0; for (let i = 1; i <= n; i++) s += base === 'one' ? 1 : base === 'i' ? i : i * i;
  return s;
}
/** Exact bigint twin of iterToSum — the same explicit finite iteration with a
 *  bigint accumulator, so the sum-law checks stay exact past 2^53. */
function iterToSumBig(base: SumBase, n: number): bigint {
  let s = 0n; for (let i = 1; i <= n; i++) s += base === 'one' ? 1n : base === 'i' ? BigInt(i) : BigInt(i) * BigInt(i);
  return s;
}
/** Exact check of c3·n³+c2·n²+c1·n+c0 === (Σ base)·den — BigInt when every part
 *  is an integer (exact at any magnitude; the judgeProposedPowerLaw precedent),
 *  JS-number fallback for non-integer proposals (unchanged semantics). */
function sumLawHoldsExact(c: [number, number, number, number], den: number, base: SumBase, n: number): boolean {
  if (c.every(Number.isInteger) && Number.isInteger(den) && Number.isInteger(n)) {
    const N = BigInt(n);
    return BigInt(c[0]) * N * N * N + BigInt(c[1]) * N * N + BigInt(c[2]) * N + BigInt(c[3]) === iterToSumBig(base, n) * BigInt(den);
  }
  return c[0] * n ** 3 + c[1] * n ** 2 + c[2] * n + c[3] === iterToSum(base, n) * den;   // non-integer fallback (unchanged)
}
export interface SumLawCandidate {
  base: SumBase;
  coeffs: [number, number, number, number];   // c3,c2,c1,c0 — DISCOVERED
  den: number;
  schema: string;                              // rendered from discovery
  trainingNs: number[]; heldOut: { n: number; ok: boolean }[];
  labels: ['INSTANCE_GATED_SUM_LAW_CANDIDATE', 'NOT_INDUCTION_PROOF', 'NO_FORALL_N_CLAIM'];
  permissions: { canUseAsLaw: false; canRewrite: false };
  status: 'candidate' | 'revoked';
}
// CODEX FIX 2 + DEEP UPGRADE: sum-law records carry a BIRTH SNAPSHOT (WeakMap) — only
// laws produced by abstractSumLaw are storable, and get() verifies the record still
// matches its snapshot (external mutation → treated as absent). Revocation lives in
// the REGISTRY (a Set), not on the object — mutating the record cannot resurrect it.
const SUMLAW_BORN = new WeakMap<SumLawCandidate, string>();
const sumLawSnapshot = (l: SumLawCandidate) => `${l.base}|${l.coeffs.join(',')}|${l.den}`;
export class SumLawRegistry {
  private laws = new Map<SumBase, SumLawCandidate>();
  private revoked = new Set<SumBase>();
  add(l: SumLawCandidate) {
    if (SUMLAW_BORN.get(l) !== sumLawSnapshot(l)) return;   // fabricated or mutated → refused
    this.laws.set(l.base, l);
    this.revoked.delete(l.base);                            // a fresh born law is a fresh grant
  }
  get(base: SumBase): SumLawCandidate | null {
    if (this.revoked.has(base)) return null;
    const l = this.laws.get(base);
    if (!l || SUMLAW_BORN.get(l) !== sumLawSnapshot(l)) return null;   // post-storage mutation → absent
    return l;
  }
  revoke(base: SumBase) { this.revoked.add(base); }
}

export function abstractSumLaw(
  base: SumBase, trainingNs: number[], heldOutNs: number[],
): { status: 'LAW-CANDIDATE'; law: SumLawCandidate; candidatesTried: number } | { status: 'BLOCKED-insufficient-traces'; need: number } | { status: 'BLOCKED-search-bound' } | { status: 'BLOCKED_BY_INDUCTION_WALL'; note: string } {
  if (trainingNs.length < 3) return { status: 'BLOCKED-insufficient-traces', need: 3 };
  if (Math.max(...trainingNs, ...heldOutNs) > RIEMANN_N_CAP) return { status: 'BLOCKED-search-bound' };
  const targets = trainingNs.map(n => iterToSum(base, n));
  // exact lane (the judgeProposedPowerLaw precedent): precomputed bigint targets
  // when every n is an integer; non-integer ns keep the JS-number path unchanged.
  const targetsBig = trainingNs.every(Number.isInteger) ? trainingNs.map(n => iterToSumBig(base, n)) : null;
  const ORDER = [0]; for (let m = 1; m <= 6; m++) ORDER.push(m, -m);
  let tried = 0;
  let survivor: { c: [number, number, number, number]; den: number } | null = null;
  outer:
  for (let den = 1; den <= 6; den++)
    for (const c3 of ORDER) for (const c2 of ORDER) for (const c1 of ORDER) for (const c0 of ORDER) {
      tried++;
      let ok = true;
      for (let k = 0; k < trainingNs.length; k++) {
        const n = trainingNs[k];
        if (targetsBig !== null) {
          const N = BigInt(n);
          if (BigInt(c3) * N * N * N + BigInt(c2) * N * N + BigInt(c1) * N + BigInt(c0) !== targetsBig[k] * BigInt(den)) { ok = false; break; }   // exact integer check (BigInt — no 2^53 loss)
        } else if (c3 * n * n * n + c2 * n * n + c1 * n + c0 !== targets[k] * den) { ok = false; break; }   // non-integer fallback (unchanged)
      }
      if (ok) { survivor = { c: [c3, c2, c1, c0], den }; break outer; }
    }
  if (!survivor) return { status: 'BLOCKED_BY_INDUCTION_WALL', note: 'no in-grammar closed form matches the finite traces — a symbolic route would require induction; STOPPING honestly' };
  // held-out gate: MORE finite iteration (never induction, never symbolic)
  const heldOut = heldOutNs.map(n => ({
    n, ok: sumLawHoldsExact(survivor!.c, survivor!.den, base, n),
  }));
  if (!heldOut.every(h => h.ok)) return { status: 'BLOCKED_BY_INDUCTION_WALL', note: 'training survivor failed held-out finite iteration — no honest candidate' };
  const [c3, c2, c1, c0] = survivor.c;
  const terms: string[] = [];
  if (c3) terms.push(`${c3}n³`); if (c2) terms.push(`${c2}n²`); if (c1) terms.push(`${c1}n`); if (c0) terms.push(`${c0}`);
  const born: SumLawCandidate = {
      base, coeffs: survivor.c, den: survivor.den,
      schema: `Σ${base === 'one' ? '1' : base === 'i' ? 'i' : 'i²'} = (${terms.join('+')})/${survivor.den}   [INSTANCE-GATED: verified at n∈{${[...trainingNs, ...heldOutNs].join(',')}} by finite iteration — NOT proven ∀n]`,
      trainingNs, heldOut,
      labels: ['INSTANCE_GATED_SUM_LAW_CANDIDATE', 'NOT_INDUCTION_PROOF', 'NO_FORALL_N_CLAIM'],
      permissions: { canUseAsLaw: false, canRewrite: false },
      status: 'candidate',
  };
  SUMLAW_BORN.set(born, sumLawSnapshot(born));   // the tamper-proof birth snapshot
  return { status: 'LAW-CANDIDATE', candidatesTried: tried, law: born };
}
/** Judge a HAND-PROPOSED closed form (wrong-law controls). */
export function judgeProposedSumLaw(base: SumBase, c: [number, number, number, number], den: number, ns: number[]): 'REJECTED-invalid' | 'SURVIVES' {
  for (const n of ns) {
    if (!sumLawHoldsExact(c, den, base, n)) return 'REJECTED-invalid';   // BigInt-exact past 2^53 (the judgeProposedPowerLaw class)
  }
  return 'SURVIVES';
}

// ── Stage 4: Riemann integral candidates (DESIGNED 1/n fragment rule) ─────────
export interface RiemannIntegralCandidate {
  fId: string; a: number; b: number;
  value: RationalObject;                 // = A of the fitted form
  fit: { A: RationalObject; B: RationalObject; C: RationalObject; checkedNs: number[] };
  labels: ['RIEMANN_INTEGRAL_CANDIDATE', 'DESIGNED_RIEMANN_LIMIT_FRAGMENT', 'NOT_GENERAL_LIMIT_SOLVER', 'NOT_INDUCTION_PROOF', 'INSTANCE_GATED'];
  caveat: string;
  permissions: IntegralPermissions;
}
export type RiemannIntegralOutcome =
  | { status: 'INTEGRAL-CANDIDATE'; candidate: RiemannIntegralCandidate }
  | { status: 'BLOCKED-license-required'; missing: string }
  | { status: 'BLOCKED-search-bound' } | { status: 'BLOCKED-unsupported-fragment' } | { status: 'REFUSED-no-license' }
  // A2 (2026-07-07): preserved from finiteRiemannSum — no longer collapsed.
  | { status: 'BLOCKED-malformed-bounds' };

/** Fit S_n = A + B/n + C/n² EXACTLY at several n (reject-only enumeration over a
 *  small rational grammar), then apply the DESIGNED fragment rule: the candidate
 *  integral is A. Depends on the instance-gated sum-law layer being live
 *  (revocation blocks).
 *  UNIQUENESS (theorem, not assertion — why break-on-first-match is sound): the
 *  checkedNs are 5 DISTINCT nonzero nodes and the form has 3 unknowns; two
 *  distinct rational triples both fitting exactly would make their difference a
 *  degree-≤2 polynomial in 1/n with 5 distinct roots → identically zero. So the
 *  fitted VALUE (A,B,C) is unique whenever eq() is exact (BigInt below); the
 *  enumeration can only re-encounter equivalent REPRESENTATIONS of it (1/1 vs
 *  2/2 — eq() is cross-multiplicative, hence representation-blind), and
 *  first-in-enumeration-order is the deterministic representation selector. */
export function riemannIntegralCandidate(
  fnReg: FunctionRegistry, fId: string, a: number, b: number,
  divVocab: DivVocab, sumLaws: SumLawRegistry, requiredBases: SumBase[],
): RiemannIntegralOutcome {
  for (const rb of requiredBases) {
    if (!sumLaws.get(rb)) return { status: 'BLOCKED-license-required', missing: `sum-law:${rb}` };
  }
  const checkedNs = [2, 3, 4, 5, 6];
  const sums: RationalObject[] = [];
  for (const n of checkedNs) {
    const s = finiteRiemannSum(fnReg, fId, a, b, n, divVocab);
    // A2 (2026-07-07): preserve finiteRiemannSum's EXACT blocker instead of
    // collapsing everything non-REFUSED to BLOCKED-unsupported-fragment.
    if (s.status !== 'FINITE-SUM') {
      return s.status === 'BLOCKED-license-required'
        ? { status: 'BLOCKED-license-required', missing: s.missing }
        : { status: s.status };
    }
    sums.push(s.value);
  }
  // enumerate (A,B,C) over nums −12..12, dens {1,2,3,6}; exact cross-mult checks; reject-only
  const NUMS: number[] = [0]; for (let m = 1; m <= 12; m++) NUMS.push(m, -m);
  const DENS = [1, 2, 3, 6];
  const eq = (S: RationalObject, An: number, Ad: number, Bn: number, Bd: number, Cn: number, Cd: number, n: number): boolean => {
    // S == A + B/n + C/n²  ⇔  S.num·(Ad·Bd·Cd·n²) == S.den·(An·Bd·Cd·n² + Bn·Ad·Cd·n + Cn·Ad·Bd)
    // Exact in BigInt: the grammar constants are small by construction, but S.num/S.den
    // grow with the integration bounds, and the JS-number products overflow 2^53 —
    // an inexact eq() also voids the uniqueness theorem the fit relies on (below).
    if (Number.isInteger(S.num) && Number.isInteger(S.den)) {
      const N = BigInt(n);
      const L = BigInt(S.num) * (BigInt(Ad) * BigInt(Bd) * BigInt(Cd) * N * N);
      const R = BigInt(S.den) * (BigInt(An) * BigInt(Bd) * BigInt(Cd) * N * N + BigInt(Bn) * BigInt(Ad) * BigInt(Cd) * N + BigInt(Cn) * BigInt(Ad) * BigInt(Bd));
      return L === R;
    }
    const L = S.num * (Ad * Bd * Cd * n * n);
    const R = S.den * (An * Bd * Cd * n * n + Bn * Ad * Cd * n + Cn * Ad * Bd);
    return L === R;   // non-integer fallback (unchanged; makeRational guarantees integer parts)
  };
  let fit: [number, number, number, number, number, number] | null = null;
  outer:
  for (const Ad of DENS) for (const An of NUMS) for (const Bd of DENS) for (const Bn of NUMS) for (const Cd of DENS) for (const Cn of NUMS) {
    let ok = true;
    for (let k = 0; k < checkedNs.length; k++) {
      if (!eq(sums[k], An, Ad, Bn, Bd, Cn, Cd, checkedNs[k])) { ok = false; break; }
    }
    if (ok) { fit = [An, Ad, Bn, Bd, Cn, Cd]; break outer; }
  }
  if (!fit) return { status: 'BLOCKED-search-bound' };
  const A = makeRational(divVocab, fit[0], fit[1]); const B = makeRational(divVocab, fit[2], fit[3]); const Cc = makeRational(divVocab, fit[4], fit[5]);
  if (!A || !B || !Cc) return { status: 'REFUSED-no-license' };
  RIEMANN_VALUE_BORN.set(A, { side: 'riemann', fId, a, b, num: A.num, den: A.den });   // full evidence birth record
  return {
    status: 'INTEGRAL-CANDIDATE',
    candidate: {
      fId, a, b, value: A, fit: { A, B, C: Cc, checkedNs },
      labels: ['RIEMANN_INTEGRAL_CANDIDATE', 'DESIGNED_RIEMANN_LIMIT_FRAGMENT', 'NOT_GENERAL_LIMIT_SOLVER', 'NOT_INDUCTION_PROOF', 'INSTANCE_GATED'],
      caveat: `S_n fitted EXACTLY to A+B/n+C/n² at n∈{${checkedNs.join(',')}} (unique: 3 unknowns, 5 points); the designed fragment rule takes A. The 1/n-form itself is instance-fitted, NOT induction-proven ∀n — the wall stands, named.`,
      permissions: { canEvaluateFiniteSum: true, canEvaluateDefiniteIntegral: false, ...BASE_PERMS },
    },
  };
}

// ── Stage 5: antiderivative as INVERSE SEARCH (Chunk-G machinery as checker) ──
export interface AntiderivativeCandidate {
  fId: string;
  G: MathExpr;                 // integer-coefficient body; F = G/den
  den: number;
  certIdentity: string;        // the Chunk-G second-order certificate that D[G] ≡ den·f
  convention: 'zero constant term (explicit convention — antiderivatives are a family up to +C)';
  labels: ['ANTIDERIVATIVE_INVERSE_SEARCH_CANDIDATE'];
  permissions: IntegralPermissions;
}
// CODEX FIX 1: antiderivative candidates are BRAND-GATED at birth — only candidates
// produced by searchAntiderivative (i.e., through the Chunk-G certificate) carry the
// brand; a fabricated object with fake certIdentity strings is refused downstream.
const ANTI_BORN = new WeakMap<AntiderivativeCandidate, string>();
const antiSnapshot = (a: AntiderivativeCandidate) => `${a.fId}|${printExpr(a.G)}|${a.den}`;
// EVIDENCE RECORDS (POSTFIX UPGRADE, Codex round 3): FTC evidence carries a full
// BIRTH RECORD — which side, which function, which bounds, and a value snapshot.
// buildFTCCandidate verifies: snapshot integrity (mutation → refused), SAME-INSTANCE
// pairing (riemann fId/a/b must equal antiderivative fId/a/b — matching rationals
// from different problems are not an FTC instance), and ROW DISTINCTNESS (replaying
// one pair as six instances is one instance). Equality is not provenance; neither
// is provenance without identity.
interface EvidenceRecord { side: 'riemann' | 'antiderivative'; fId: string; a: number; b: number; num: number; den: number; }
const RIEMANN_VALUE_BORN = new WeakMap<RationalObject, EvidenceRecord>();
const ANTIDERIV_VALUE_BORN = new WeakMap<RationalObject, EvidenceRecord>();
export type AntiderivOutcome =
  | { status: 'ANTIDERIVATIVE'; candidate: AntiderivativeCandidate; candidatesTried: number }
  | { status: 'NO-CANDIDATE' } | { status: 'BLOCKED-license-required'; missing: string } | { status: 'BLOCKED-unsupported-fragment' };

/** Search F=G/den with G = (a3·x³+a2·x²+a1·x) integer-coeff (zero constant by
 *  convention), den ∈ 1..6. Prefilter: EXACT divisibility grid on the certificate
 *  numerator (reject-only). The accept judge is Chunk-G's certifyDerivativeSecondOrder
 *  proving D[G] ≡ den·f. No table, no CAS — pure inverse search + proof. */
export async function searchAntiderivative(
  fnReg: FunctionRegistry, fId: string,
  vocab: EarnedVocabularyRegistry<any>,
  builders: { get(op: string): ((l: MathExpr, r: MathExpr) => MathExpr) | undefined },
  verifier: Math0Verifier,
): Promise<AntiderivOutcome> {
  const f = fnReg.get(fId);
  if (!f) return { status: 'BLOCKED-unsupported-fragment' };
  if (!isPolyFragment(f.body, [f.params[0]])) return { status: 'BLOCKED-unsupported-fragment' };
  // CODEX FIX 5: STRUCTURAL body-license gate for BOTH ops, fail-closed (the named seam)
  for (const dep of ['mul', 'pow'] as const) {
    if (usesOp(f.body, dep) && !vocab.getConstructLicense(dep)) {
      return { status: 'BLOCKED-license-required', missing: dep };
    }
  }
  const mk = builders.get('mul');
  if (!mk || !vocab.getConstructLicense('mul')) return { status: 'BLOCKED-license-required', missing: 'mul' };
  const x = f.params[0];
  const fAt = (v: number) => evalPolyInt(f.body, new Map([[x, v]]));
  const ORDER = [0]; for (let m = 1; m <= 6; m++) ORDER.push(m, -m);
  const grid = [1, 2, 3, -2, 4];
  let tried = 0;
  for (let den = 1; den <= 6; den++) {
    for (const a4 of ORDER) for (const a3 of ORDER) for (const a2 of ORDER) for (const a1 of ORDER) {
      tried++;
      // PREFILTER (reject-only; NO derivative formula anywhere): the certificate's own
      // defining property, screened by pure finite differences — G(v+h)−G(v)−h·den·f(v)
      // must be divisible by h² (here h=2: divisor 4), and the h=1 and h=2 residual
      // quotients must be CONSISTENT with a single r(v,h) linear-in-h at fixed v
      // (r(v,2)−r(v,1) = slope; r(v,1)−slope = r(v,0) finite). Cheap exact integer
      // screens; the sole ACCEPT judge remains the Chunk-G Z3 certificate below.
      const Gv = (v: number) => a4 * v ** 4 + a3 * v ** 3 + a2 * v ** 2 + a1 * v;
      let ok = true;
      for (const v of grid) {
        // certificate-property screen, pure finite differences (NO derivative formula):
        // r(v,h) = (G(v+h)−G(v)−h·den·f(v))/h² must be integer at h=1..4 and polynomial
        // of degree ≤2 in h (quartic G) — i.e., constant SECOND difference across h.
        const nums = [1, 2, 3, 4].map(h => Gv(v + h) - Gv(v) - h * den * fAt(v));
        if (nums[1] % 4 !== 0 || nums[2] % 9 !== 0 || nums[3] % 16 !== 0) { ok = false; break; }
        const r = [nums[0], nums[1] / 4, nums[2] / 9, nums[3] / 16];
        const d1 = r[1] - r[0], d2 = r[2] - r[1], d3 = r[3] - r[2];
        if (d2 - d1 !== d3 - d2) { ok = false; break; }
      }
      if (!ok) continue;
      // ACCEPT JUDGE: the Chunk-G certificate — D[G] ≡ den·f proven via h²-residual + Z3.
      let G: MathExpr | null = null;
      const term = (coef: number, pow: number): MathExpr | null => {
        if (coef === 0) return null;
        const base = pow === 1 ? V('x') : pow === 2 ? mk(V('x'), V('x')) : pow === 3 ? mk(mk(V('x'), V('x')), V('x')) : mk(mk(V('x'), V('x')), mk(V('x'), V('x')));
        return Math.abs(coef) === 1 ? base : mk(C(Math.abs(coef)), base);
      };
      for (const [coef, p] of [[a4, 4], [a3, 3], [a2, 2], [a1, 1]] as [number, number][]) {
        const t = term(coef, p); if (!t) continue;
        G = G ? (coef < 0 ? Sub(G, t) : Add(G, t)) : (coef < 0 ? Sub(C(0), t) : t);
      }
      if (!G) continue;
      const denF: MathExpr = den === 1 ? f.body : mk(C(den), f.body);
      fnReg.register({ id: `__anti_probe_${fId}_${tried}`, params: [x], body: G, provenance: { sourceExpression: 'inverse-search candidate', sourceChunk: 'ChunkH', sourceReport: 'CHUNKH_INTEGRAL_FTC_RESULT.md', dependencies: ['mul'] } });
      const cert = await certifyDerivativeSecondOrder(fnReg, `__anti_probe_${fId}_${tried}`, denF, vocab, builders, verifier);
      if (cert.status === 'CERTIFIED') {
        const bornAnti: AntiderivativeCandidate = {
            fId, G, den, certIdentity: cert.identity,
            convention: 'zero constant term (explicit convention — antiderivatives are a family up to +C)',
            labels: ['ANTIDERIVATIVE_INVERSE_SEARCH_CANDIDATE'],
            permissions: { canEvaluateFiniteSum: false, canEvaluateDefiniteIntegral: false, ...BASE_PERMS },
        };
        ANTI_BORN.set(bornAnti, antiSnapshot(bornAnti));   // the tamper-proof birth snapshot
        return { status: 'ANTIDERIVATIVE', candidatesTried: tried, candidate: bornAnti };
      }
    }
  }
  return { status: 'NO-CANDIDATE' };
}

// ── Stage 6: definite integral by antiderivative difference ───────────────────
export type DefIntegralOutcome =
  | { status: 'VALUE'; value: RationalObject; label: 'DEFINITE_INTEGRAL_BY_ANTIDERIVATIVE_CANDIDATE' }
  | { status: 'BLOCKED-unverified-antiderivative' } | { status: 'REFUSED-no-license' }
  | { status: 'BLOCKED-unrepresentable' };   // exact value exceeds 2^53 — a typed wall, never a rounded lie

export function definiteIntegralByAntiderivative(
  anti: AntiderivativeCandidate | null, a: number, b: number, divVocab: DivVocab,
): DefIntegralOutcome {
  if (!anti || !anti.certIdentity) return { status: 'BLOCKED-unverified-antiderivative' };
  if (ANTI_BORN.get(anti) !== antiSnapshot(anti)) return { status: 'BLOCKED-unverified-antiderivative' };   // fabricated OR post-birth-mutated → refused (snapshot reverify)
  // STRATUM-1 EXACT: Gat(b) − Gat(a) in bigint, so the difference is exact even
  // when each side overflows 2^53 (the cancellation case no magnitude belt catches).
  // Downcast to a safe-integer record, or a typed wall — never a silently-rounded value.
  const GatBig = (v: bigint) => evalPolyIntBig(anti.G, new Map([['x', v]]));
  const big = makeRationalBig(GatBig(BigInt(b)) - GatBig(BigInt(a)), BigInt(anti.den));
  if (big === null) return { status: 'BLOCKED-unverified-antiderivative' };   // zero denominator — malformed antiderivative
  const rec = bigPairToRecord(big);
  if (rec === 'unsafe') return { status: 'BLOCKED-unrepresentable' };
  const val = makeRational(divVocab, rec.num, rec.den);
  if (!val) return { status: 'REFUSED-no-license' };
  ANTIDERIV_VALUE_BORN.set(val, { side: 'antiderivative', fId: anti.fId, a, b, num: val.num, den: val.den });   // full evidence birth record
  return { status: 'VALUE', value: val, label: 'DEFINITE_INTEGRAL_BY_ANTIDERIVATIVE_CANDIDATE' };
}

// ── Stage 7: FTC capstone — inert record over DOUBLE-EVIDENCE instances ───────
export interface FTCInstance {
  description: string;
  riemannSide: RationalObject;    // from the DESIGNED fragment rule (instance-gated)
  antiderivSide: RationalObject;  // from the certified antiderivative difference
  agree: boolean;                 // rational-judge verified
}
export interface FTCCandidate {
  schema: 'If D[F]≡f (certified) then ∫_a^b f = F(b)−F(a)  [INSTANCE-GATED capstone — not a theorem of analysis]';
  instances: FTCInstance[];
  heldOut: FTCInstance[];
  labels: ['FTC_CAPSTONE_LAW_CANDIDATE', 'INERT_LAW_RECORD', 'INSTANCE_GATED', 'NOT_FULL_ANALYSIS_THEOREM'];
  permissions: { canUseAsFTCLaw: false; canRewrite: false; canGeneralIntegrate: false };
  caveats: string[];
}
export function buildFTCCandidate(instances: FTCInstance[], heldOut: FTCInstance[]):
  | { status: 'FTC-CANDIDATE'; ftc: FTCCandidate }
  | { status: 'BLOCKED-missing-evidence'; note: string } {
  // POSTFIX UPGRADE (Codex round 3): the ADVERTISED capstone threshold is enforced —
  // 4 training + 2 held-out double-evidence instances, no less.
  if (instances.length < 4) return { status: 'BLOCKED-missing-evidence', note: '>=4 training double-evidence instances required (advertised threshold enforced)' };
  if (heldOut.length < 2) return { status: 'BLOCKED-missing-evidence', note: '>=2 held-out instances required (advertised threshold enforced)' };
  const seenRows = new Set<string>();
  for (const i of [...instances, ...heldOut]) {
    const recR = RIEMANN_VALUE_BORN.get(i.riemannSide);
    const recA = ANTIDERIV_VALUE_BORN.get(i.antiderivSide);
    if (!recR || !recA) {
      return { status: 'BLOCKED-missing-evidence', note: 'unbranded evidence — equal rationals are not proof of anything without a verified origin' };
    }
    // snapshot integrity: post-birth mutation of the value object → refused
    if (recR.num !== i.riemannSide.num || recR.den !== i.riemannSide.den
      || recA.num !== i.antiderivSide.num || recA.den !== i.antiderivSide.den) {
      return { status: 'BLOCKED-missing-evidence', note: 'evidence value mutated after birth — snapshot mismatch' };
    }
    // same-instance pairing: both sides must speak about the SAME f on the SAME [a,b]
    if (recR.fId !== recA.fId || recR.a !== recA.a || recR.b !== recA.b) {
      return { status: 'BLOCKED-missing-evidence', note: `evidence provenance mismatch — riemann(${recR.fId}[${recR.a},${recR.b}]) vs antiderivative(${recA.fId}[${recA.a},${recA.b}]) are not the same instance` };
    }
    // row distinctness: replaying one instance many times is one instance
    const key = `${recR.fId}|${recR.a}|${recR.b}`;
    if (seenRows.has(key)) {
      return { status: 'BLOCKED-missing-evidence', note: `duplicate evidence row ${key} — replay is not additional evidence` };
    }
    seenRows.add(key);
  }
  // CODEX FIX 3: agreement is RECOMPUTED here by exact BigInt cross-multiplication
  // (exact at any magnitude; JS-number products lose precision past 2^53) —
  // the caller-supplied `agree` field is evidence-trail metadata, never trusted.
  const crossEq = (x: RationalObject, y: RationalObject) => BigInt(x.num) * BigInt(y.den) === BigInt(y.num) * BigInt(x.den);
  const recomputed = [...instances, ...heldOut].map(i => ({ ...i, agree: crossEq(i.riemannSide, i.antiderivSide) }));
  if (!recomputed.every(i => i.agree)) {
    return { status: 'BLOCKED-missing-evidence', note: 'an instance disagrees under recomputed cross-multiplication — no capstone from conflicting evidence' };
  }
  return {
    status: 'FTC-CANDIDATE',
    ftc: {
      schema: 'If D[F]≡f (certified) then ∫_a^b f = F(b)−F(a)  [INSTANCE-GATED capstone — not a theorem of analysis]',
      instances, heldOut,
      labels: ['FTC_CAPSTONE_LAW_CANDIDATE', 'INERT_LAW_RECORD', 'INSTANCE_GATED', 'NOT_FULL_ANALYSIS_THEOREM'],
      permissions: { canUseAsFTCLaw: false, canRewrite: false, canGeneralIntegrate: false },
      caveats: [
        'Riemann side rests on the DESIGNED 1/n fragment rule over instance-fitted forms (the induction wall stands, named).',
        'Antiderivative side rests on per-instance Chunk-G certificates.',
        'Agreement is per-instance rational-judge verification. No ∀f, no ∀n, no analysis theorem.',
      ],
    },
  };
}
