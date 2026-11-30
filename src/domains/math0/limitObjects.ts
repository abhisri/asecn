// math0/limitObjects.ts — CHUNK F: THE LIMIT ATOM, polynomial fragment ONLY.
// CAPTURE-MODE (2026-07-02, Fable 5, Monday Chunk-F emergency directive).
//
// THE DESIGNED UNLOCK (honest label: DESIGNED_LIMIT_UNLOCK — autonomous discovery
// of limits is NOT claimed): a governed LimitObject whose semantics exist only
// inside an explicitly declared POLYNOMIAL FRAGMENT.
//
// THE CENTRAL BET (MATH_LIMIT_UNLOCK_ROADMAP): for polynomial f, the difference
// quotient needs no CAS and no limit engine —
//
//     ECN DISCOVERS q  such that  f(x+h) − f(x) = h · q(x,h)     (bounded search)
//     Z3 PROVES the identity      ∀x,h. f(x+h) − f(x) = h·q(x,h) (NRA, decidable)
//     THE ATOM DEFINES            lim_{h→0} (f(x+h)−f(x))/h  :=  q(x,0)
//
// THE QUOTIENT IS NEVER MATERIALIZED. No expression (f(x+h)−f(x))/h exists
// anywhere in this module — there is nothing to illegally substitute h=0 into.
// The identity form is division-free; q(x,0) is evaluated only AFTER the proof.
//
// HOW q IS FOUND (the Batch-1 doctrine, again): candidates are points in a small
// GENERAL coefficient grammar  q = c0 + c1·x + c2·h + c3·x² + c4·xh + c5·h²  with
// integer coefficients in [−Q_COEFF_BOUND, Q_COEFF_BOUND]; a 3×3+ integer sample
// grid is a REJECT-ONLY prefilter (two distinct such polynomials cannot agree on
// the grid — the survivor is unique); Z3 is the SOLE accept judge on the survivor.
// No CAS factor/simplify/expand, no diff, no model extraction (Z3 models are never
// read), no hard-coded q, no problem routing. The survivor's AST is built through
// the EARNED MUL/POW licenses — revoke them and synthesis blocks.
//
// FORBIDDEN LABEL, enforced as a constant: this is DIFFERENCE_QUOTIENT_LIMIT_
// CANDIDATE. It is NOT the power rule; rule abstraction across instances is
// Chunk G's question and is deliberately out of reach here.

import { MathExpr, V, C, Add, Sub, printExpr } from './ast';
import { FunctionRegistry, FunctionObject } from './functionObjects';
import { EarnedVocabularyRegistry } from '../../core/governance/earnedVocabulary';
import { Math0Verifier } from './verifier';

// ── labels (machine-readable doctrine) ────────────────────────────────────────
export const LIMIT_UNLOCK = {
  event: 'DESIGNED_LIMIT_UNLOCK',
  date: '2026-07-02',
  fragment: 'polynomial-fragment ONLY (declared, checked, everything else BLOCKED-unsupported-fragment)',
  honesty: 'a DESIGNED semantic atom, not autonomous discovery of limits; the q-witness IS discovered (bounded search, Z3-judged)',
  allowedLabel: 'DIFFERENCE_QUOTIENT_LIMIT_CANDIDATE',
  forbiddenLabel: 'POWER_RULE_DISCOVERED',   // Chunk G territory — multiple-instance abstraction, not this
} as const;

// ── Stage 1: the LimitObject ──────────────────────────────────────────────────
export type LimitFragment = 'polynomial-fragment' | 'difference-quotient-polynomial-fragment' | 'unsupported';

export interface LimitPermissions {
  canEvaluateLimit: boolean;
  canDifferentiate: false;        // TYPED LITERAL FALSE
  canIntegrate: false;            // TYPED LITERAL FALSE
  canGeneralLimitSolve: false;    // TYPED LITERAL FALSE
  canUseCAS: false;               // TYPED LITERAL FALSE
}

export interface LimitObject {
  id: string;
  variable: string;
  approach: number;
  body: MathExpr;
  fragment: LimitFragment;
  provenance: { source: string; report: string; dependencies: string[] };
  status: 'candidate' | 'validated-candidate' | 'blocked';
  permissions: LimitPermissions;
}

/** The fragment check: var/int-const/add/sub/mul/pow-with-concrete-int-exponent.
 *  Anything else is 'unsupported' and every operation on it BLOCKS. */
export function isPolynomialFragment(e: MathExpr, allowedVars: string[]): boolean {
  switch (e.kind) {
    case 'var': return allowedVars.includes(e.name);
    case 'const': return Number.isInteger(e.value) && Number.isFinite(e.value);
    case 'add': case 'sub': case 'mul':
      return isPolynomialFragment(e.left, allowedVars) && isPolynomialFragment(e.right, allowedVars);
    case 'pow':
      return isPolynomialFragment(e.left, allowedVars)
        && e.right.kind === 'const' && Number.isInteger(e.right.value) && e.right.value >= 1 && e.right.value <= 32;
  }
}

export class LimitRegistry {
  private limits = new Map<string, LimitObject>();
  private snapshots = new Map<string, string>();

  register(e: { id: string; variable: string; approach: number; body: MathExpr; otherVars?: string[]; provenance: { source: string; report: string; dependencies: string[] } }): LimitObject {
    if (!e.variable || typeof e.variable !== 'string' || !/^[a-z]+$/.test(e.variable)) {
      throw new Error(`limitObjects: malformed limit variable '${e.variable}' (fail-loud)`);
    }
    if (!Number.isInteger(e.approach)) throw new Error(`limitObjects: non-integer approach ${e.approach} out of fragment (fail-loud)`);
    if (!e.provenance?.source || !e.provenance?.report) throw new Error('limitObjects: PROVENANCE GATE — no record, no limit object');
    const fragment: LimitFragment = isPolynomialFragment(e.body, [e.variable, ...(e.otherVars ?? [])])
      ? 'polynomial-fragment' : 'unsupported';
    const lo: LimitObject = {
      id: e.id, variable: e.variable, approach: e.approach, body: e.body, fragment,
      provenance: e.provenance,
      status: fragment === 'unsupported' ? 'blocked' : 'candidate',
      permissions: {
        canEvaluateLimit: fragment !== 'unsupported',
        canDifferentiate: false, canIntegrate: false, canGeneralLimitSolve: false, canUseCAS: false,
      },
    };
    this.limits.set(e.id, lo);
    this.snapshots.set(e.id, this.snapshot(lo));
    return lo;
  }
  get(id: string): LimitObject | null {
    const lo = this.limits.get(id);
    return lo && this.snapshots.get(id) === this.snapshot(lo) ? lo : null;
  }

  private snapshot(lo: LimitObject): string {
    return JSON.stringify({
      id: lo.id,
      variable: lo.variable,
      approach: lo.approach,
      body: printExpr(lo.body),
      fragment: lo.fragment,
      provenance: lo.provenance,
      permissions: lo.permissions,
    });
  }
}

// ── exact ground evaluation (integers only; pow unfolds; fail-loud) ───────────
function evalPoly(e: MathExpr, env: Map<string, number>): number {
  switch (e.kind) {
    case 'var': { const v = env.get(e.name); if (v === undefined) throw new Error(`limitObjects: unbound '${e.name}'`); return v; }
    case 'const': return Object.is(e.value, -0) ? 0 : e.value;
    case 'add': return evalPoly(e.left, env) + evalPoly(e.right, env);
    case 'sub': return evalPoly(e.left, env) - evalPoly(e.right, env);
    case 'mul': return evalPoly(e.left, env) * evalPoly(e.right, env);
    case 'pow': {
      const b = evalPoly(e.left, env); const x = evalPoly(e.right, env);
      if (!Number.isInteger(x) || x < 1 || x > 32) throw new Error('limitObjects: pow exponent out of fragment');
      let acc = b; for (let i = 1; i < x; i++) acc *= b; return acc;
    }
  }
}
function usesOp(e: MathExpr, kind: 'mul' | 'pow'): boolean {
  if (e.kind === kind) return true;
  if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') {
    return usesOp(e.left, kind) || usesOp(e.right, kind);
  }
  return false;
}
function substituteVar(e: MathExpr, name: string, replacement: MathExpr): MathExpr {
  switch (e.kind) {
    case 'var': return e.name === name ? replacement : e;
    case 'const': return e;
    default: return { ...e, left: substituteVar(e.left, name, replacement), right: substituteVar(e.right, name, replacement) } as MathExpr;
  }
}

// ── Stage 2: the q-witness synthesis ──────────────────────────────────────────
export const Q_COEFF_BOUND = 6;   // explicit bound; outside → BLOCKED-search-bound, never a fake q
// sample grid: pins any two distinct candidates apart (deg ≤2 per var cannot vanish on it)
const SAMPLE_GRID: [number, number][] = [[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2], [1, 3], [-2, 1], [-1, 2]];

export interface QWitness {
  fId: string;
  q: MathExpr;                    // over x,h — built through EARNED licenses
  coeffs: [number, number, number, number, number, number];   // c0 + c1·x + c2·h + c3·x² + c4·xh + c5·h²
  identity: string;               // the printed proven identity
  z3Verdict: 'ACCEPTED';
}
const QWITNESS_BORN = new WeakMap<QWitness, { snapshot: string; vocab: EarnedVocabularyRegistry<any> }>();
function qWitnessSnapshot(w: QWitness): string {
  return JSON.stringify({
    fId: w.fId,
    q: printExpr(w.q),
    coeffs: w.coeffs,
    identity: w.identity,
    z3Verdict: w.z3Verdict,
  });
}
export type QSynthesisOutcome =
  | { status: 'WITNESS'; witness: QWitness; candidatesTried: number; z3Checks: number }
  | { status: 'BLOCKED-unsupported-fragment' }
  | { status: 'BLOCKED-search-bound'; bound: number }
  | { status: 'BLOCKED-license-required'; missing: string }
  | { status: 'REJECTED-invalid' }
  | { status: 'UNKNOWN-verifier' };

/** Build q's AST from coefficients — every product through the EARNED MUL builder
 *  (revoke mul → synthesis blocks). Negative coefficients via Sub. Only nonzero
 *  terms are materialized. Returns undefined when the license is missing. */
function buildQ(
  c: [number, number, number, number, number, number],
  builders: { get(op: string): ((l: MathExpr, r: MathExpr) => MathExpr) | undefined },
): MathExpr | undefined {
  const mk = builders.get('mul');
  if (!mk) return undefined;
  const terms: { coef: number; base?: MathExpr }[] = [
    { coef: c[0] },
    { coef: c[1], base: V('x') },
    { coef: c[2], base: V('h') },
    { coef: c[3], base: mk(V('x'), V('x')) },
    { coef: c[4], base: mk(V('x'), V('h')) },
    { coef: c[5], base: mk(V('h'), V('h')) },
  ];
  let acc: MathExpr | undefined;
  for (const t of terms) {
    if (t.coef === 0) continue;
    const mag = Math.abs(t.coef);
    const piece: MathExpr = t.base
      ? (mag === 1 ? t.base : mk(C(mag), t.base))
      : C(mag);
    if (!acc) acc = t.coef < 0 ? Sub(C(0), piece) : piece;
    else acc = t.coef < 0 ? Sub(acc, piece) : Add(acc, piece);
  }
  return acc ?? C(0);
}

/** Discover q for f: bounded coefficient enumeration; integer sample grid as
 *  REJECT-ONLY prefilter; the unique survivor's UNIVERSAL identity judged by Z3
 *  (premise-free NRA over free x,h). The Z3 model is never read. */
export async function synthesizeDifferenceQuotientWitness(
  fnReg: FunctionRegistry, fId: string,
  vocab: EarnedVocabularyRegistry<any>,
  builders: { get(op: string): ((l: MathExpr, r: MathExpr) => MathExpr) | undefined },
  verifier: Math0Verifier,
): Promise<QSynthesisOutcome> {
  const f = fnReg.get(fId);
  if (!f) return { status: 'BLOCKED-license-required', missing: 'function revoked/missing' };
  if (!isPolynomialFragment(f.body, [f.params[0]])) return { status: 'BLOCKED-unsupported-fragment' };
  // CODEX FIX (Chunk F gate failure — the Chunk-E lesson, applied here too):
  // STRUCTURAL license enforcement on the BODY — what f's body USES must be live,
  // exactly as evaluateFunction enforces it. A pow-bodied f cannot reach synthesis
  // while POW is revoked; declarations are irrelevant.
  for (const dep of ['mul', 'pow'] as const) {
    if (usesOp(f.body, dep) && !vocab.getConstructLicense(dep)) {
      return { status: 'BLOCKED-license-required', missing: dep };
    }
  }
  if (!vocab.getConstructLicense('mul')) return { status: 'BLOCKED-license-required', missing: 'mul' };   // q construction + h·q identity always ride MUL
  const x = f.params[0];

  // target values on the grid: T(x,h) = (f(x+h) − f(x)) / h — EXACT integers
  // (h | f(x+h)−f(x) for polynomial f); a non-integer quotient fails loud.
  const targets: number[] = [];
  for (const [sx, sh] of SAMPLE_GRID) {
    const fAt = (v: number) => evalPoly(f.body, new Map([[x, v]]));
    const delta = fAt(sx + sh) - fAt(sx);
    if (delta % sh !== 0) return { status: 'REJECTED-invalid' };
    targets.push(delta / sh);
  }

  // bounded enumeration (REJECT-ONLY prefilter; early exit per sample).
  // MAGNITUDE ORDER (0, 1, −1, 2, −2, …): the simplest q is reached first — a
  // parsimony ordering, deterministic, and it makes true witnesses cheap while a
  // genuinely out-of-bound f still scans fully and blocks honestly.
  const B = Q_COEFF_BOUND;
  const ORDER: number[] = [0];
  for (let m = 1; m <= B; m++) { ORDER.push(m, -m); }
  let tried = 0;
  let survivor: [number, number, number, number, number, number] | null = null;
  outer:
  for (const c0 of ORDER) for (const c1 of ORDER) for (const c2 of ORDER)
    for (const c3 of ORDER) for (const c4 of ORDER) for (const c5 of ORDER) {
      tried++;
      let ok = true;
      for (let i = 0; i < SAMPLE_GRID.length; i++) {
        const [sx, sh] = SAMPLE_GRID[i];
        if (c0 + c1 * sx + c2 * sh + c3 * sx * sx + c4 * sx * sh + c5 * sh * sh !== targets[i]) { ok = false; break; }
      }
      if (ok) { survivor = [c0, c1, c2, c3, c4, c5]; break outer; }   // unique on this grid
    }
  if (!survivor) return { status: 'BLOCKED-search-bound', bound: B };

  const q = buildQ(survivor, builders);
  if (!q) return { status: 'BLOCKED-license-required', missing: 'mul' };

  // Z3, the SOLE accept judge: ∀x,h. f(x+h) − f(x) = h·q(x,h)  (division-free form)
  const mk = builders.get('mul')!;
  const fShifted = substituteVar(f.body, x, Add(V('x'), V('h')));
  const fBase = substituteVar(f.body, x, V('x'));
  const identity = `${printExpr(Sub(fShifted, fBase))} = ${printExpr(mk(V('h'), q))}`;
  const out = await verifier.verify([], identity);
  if (!out.ok) return out.label === 'REJECTED-invalid' ? { status: 'REJECTED-invalid' } : { status: 'UNKNOWN-verifier' };

  const witness: QWitness = { fId, q, coeffs: survivor, identity, z3Verdict: 'ACCEPTED' };
  QWITNESS_BORN.set(witness, { snapshot: qWitnessSnapshot(witness), vocab });
  return {
    status: 'WITNESS',
    witness,
    candidatesTried: tried, z3Checks: 1,
  };
}

/** Judge a HAND-PROPOSED q against the identity (for wrong-q controls). */
export async function judgeProposedQ(
  fnReg: FunctionRegistry, fId: string, q: MathExpr,
  builders: { get(op: string): ((l: MathExpr, r: MathExpr) => MathExpr) | undefined },
  verifier: Math0Verifier,
): Promise<'ACCEPTED' | 'REJECTED-invalid' | 'UNKNOWN-verifier'> {
  const f = fnReg.get(fId);
  const mk = builders.get('mul');
  if (!f || !mk) return 'UNKNOWN-verifier';
  const x = f.params[0];
  const identity = `${printExpr(Sub(substituteVar(f.body, x, Add(V('x'), V('h'))), substituteVar(f.body, x, V('x'))))} = ${printExpr(mk(V('h'), q))}`;
  const out = await verifier.verify([], identity);
  return out.ok ? 'ACCEPTED' : out.label === 'REJECTED-invalid' ? 'REJECTED-invalid' : 'UNKNOWN-verifier';
}

// ── Stage 3: the difference-quotient limit (from a PROVEN witness only) ───────
export type DQLimitOutcome =
  | { status: 'LIMIT'; limitExpr: MathExpr; label: 'DIFFERENCE_QUOTIENT_LIMIT_CANDIDATE'; provenance: string }
  | { status: 'BLOCKED-missing-witness' }
  | { status: 'BLOCKED-license-required'; missing: string };

/** THE DESIGNED SEMANTIC RULE of the atom:  lim_{h→0}(f(x+h)−f(x))/h := q(x,0),
 *  legal ONLY because the division-free identity was Z3-proven first. h:=0 is
 *  substituted into q — never into any quotient (none exists to substitute into). */
export function differenceQuotientLimit(witness: QWitness | null): DQLimitOutcome {
  if (!witness || witness.z3Verdict !== 'ACCEPTED') return { status: 'BLOCKED-missing-witness' };
  const born = QWITNESS_BORN.get(witness);
  if (!born || born.snapshot !== qWitnessSnapshot(witness)) return { status: 'BLOCKED-missing-witness' };
  for (const dep of ['mul', 'pow'] as const) {
    if (usesOp(witness.q, dep) && !born.vocab.getConstructLicense(dep)) {
      return { status: 'BLOCKED-license-required', missing: dep };
    }
  }
  const limitExpr = substituteVar(witness.q, 'h', C(0));
  return {
    status: 'LIMIT', limitExpr,
    label: 'DIFFERENCE_QUOTIENT_LIMIT_CANDIDATE',
    provenance: `q(x,0) from Z3-proven identity [${witness.identity}] — the undefined quotient was never materialized`,
  };
}

// ── Stage 4: ordinary polynomial point limits (designed fragment rule) ────────
export type PointLimitOutcome =
  | { status: 'LIMIT'; value: number; rule: 'DESIGNED_FRAGMENT_RULE: polynomial continuity — lim_{x→a} p(x) = p(a) inside the fragment only'; z3Verified: boolean }
  | { status: 'BLOCKED-unsupported-fragment' }
  | { status: 'UNKNOWN-verifier' };

export async function pointLimit(
  reg: LimitRegistry, id: string, verifier: Math0Verifier,
): Promise<PointLimitOutcome> {
  const lo = reg.get(id);
  if (!lo || lo.fragment === 'unsupported' || !lo.permissions.canEvaluateLimit) return { status: 'BLOCKED-unsupported-fragment' };
  const value = evalPoly(lo.body, new Map([[lo.variable, lo.approach]]));
  // negative constants are rewritten Sub(0,|c|) so the printed ground equation
  // stays inside the parser's literal grammar (representation, not simplification)
  const negSafe = (e: MathExpr): MathExpr => {
    if (e.kind === 'const' && e.value < 0) return Sub(C(0), C(-e.value));
    if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') {
      return { ...e, left: negSafe(e.left), right: negSafe(e.right) } as MathExpr;
    }
    return e;
  };
  const ground = negSafe(substituteVar(lo.body, lo.variable, C(lo.approach)));
  const rhs = negSafe(C(value));
  const out = await verifier.verify([], `${printExpr(ground)} = ${printExpr(rhs)}`);
  if (!out.ok && out.label === 'UNKNOWN-verifier') return { status: 'UNKNOWN-verifier' };
  return { status: 'LIMIT', value, rule: 'DESIGNED_FRAGMENT_RULE: polynomial continuity — lim_{x→a} p(x) = p(a) inside the fragment only', z3Verified: out.ok };
}

// ── Stage 5: observational sequence probes (NON-PROOF, typed) ─────────────────
export async function sequenceProbe(
  fnReg: FunctionRegistry, fId: string, upTo: number,
  vocabIgnored: unknown, evalFn: (id: string, n: number) => Promise<number>,
): Promise<{ observed: { n: number; value: number }[]; trend: 'nondecreasing' | 'nonincreasing' | 'mixed'; claim: 'SEQUENCE_PROBE_OBSERVATIONAL_ONLY — finite observation, NOT convergence, NOT a limit proof' }> {
  if (upTo > 16) throw new Error('limitObjects: sequence probe bound is 16 (fail-loud)');
  const observed: { n: number; value: number }[] = [];
  for (let n = 1; n <= upTo; n++) observed.push({ n, value: await evalFn(fId, n) });
  let inc = true, dec = true;
  for (let i = 1; i < observed.length; i++) {
    if (observed[i].value < observed[i - 1].value) inc = false;
    if (observed[i].value > observed[i - 1].value) dec = false;
  }
  return { observed, trend: inc ? 'nondecreasing' : dec ? 'nonincreasing' : 'mixed', claim: 'SEQUENCE_PROBE_OBSERVATIONAL_ONLY — finite observation, NOT convergence, NOT a limit proof' };
}
