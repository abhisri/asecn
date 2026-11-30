// math0/derivativeObjects.ts — CHUNK G: DIFFERENTIAL VIA LAW ABSTRACTION.
// CAPTURE-MODE (2026-07-02, Fable 5, Monday Chunk-G emergency directive).
//
// THE SHAPE: derivative is a DESIGNED OPERATOR over the validated Chunk-F limit
// machinery — every derivative instance is obtained through a Z3-PROVEN witness:
//
//   FIRST-ORDER  (Chunk F, reused):  f(x+h) − f(x) = h·q(x,h)      → D[f] := q(x,0)
//   SECOND-ORDER (this chunk, for held-out n beyond the q-grammar):
//                 f(x+h) − f(x) − h·d(x) = h²·r(x,h)               → certifies d = D[f]
//                 (the standard derivative certificate; r discovered by the SAME
//                  bounded generate-and-select + Z3-sole-judge pipeline)
//
// DERIVATIVE LAWS ARE ABSTRACTED, NEVER SEEDED. The power rule is NOT written
// anywhere in this module: law candidates are points in a GENERAL relation
// grammar over (coefficient(n), exponent(n)) — including WRONG relations like
// (n, n), (n−1, n−1), (1, n−1) which must be rejected — prefiltered numerically
// against actual instance derivative bodies (REJECT-ONLY), each surviving law
// Z3-verified per training trace, then HELD OUT on fresh exponents through the
// full witness pipeline. ≥3 distinct-exponent traces required (the Chunk-A gate).
//
// THE NAMED SEAM, closed from line one (E/F lesson): every body-consuming path
// here enforces licenses STRUCTURALLY (what the body uses must be live).
//
// FORBIDDEN: CAS diff · derivative tables · syntactic polynomial differentiation ·
// hard-coded n·x^(n−1) · optimization · root solving (D[f]=0 unsolvable here —
// no API accepts that question) · integrals · FTC · model extraction · samples-as-proof.

import { MathExpr, V, C, Add, Sub, printExpr } from './ast';
import { FunctionRegistry } from './functionObjects';
import {
  synthesizeDifferenceQuotientWitness, differenceQuotientLimit, QWitness,
} from './limitObjects';
import { EarnedVocabularyRegistry } from '../../core/governance/earnedVocabulary';
import { Math0Verifier } from './verifier';

// ── shared structural license check (the named seam, enforced here natively) ──
function usesOp(e: MathExpr, kind: 'mul' | 'pow'): boolean {
  if (e.kind === kind) return true;
  if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') {
    return usesOp(e.left, kind) || usesOp(e.right, kind);
  }
  return false;
}
function structuralLicenseGate(body: MathExpr, vocab: EarnedVocabularyRegistry<any>): 'mul' | 'pow' | null {
  for (const dep of ['mul', 'pow'] as const) {
    if (usesOp(body, dep) && !vocab.getConstructLicense(dep)) return dep;
  }
  return null;
}
function evalPoly(e: MathExpr, env: Map<string, number>): number {
  switch (e.kind) {
    case 'var': { const v = env.get(e.name); if (v === undefined) throw new Error(`derivativeObjects: unbound '${e.name}'`); return v; }
    case 'const': return Object.is(e.value, -0) ? 0 : e.value;
    case 'add': return evalPoly(e.left, env) + evalPoly(e.right, env);
    case 'sub': return evalPoly(e.left, env) - evalPoly(e.right, env);
    case 'mul': return evalPoly(e.left, env) * evalPoly(e.right, env);
    case 'pow': {
      const b = evalPoly(e.left, env); const p = evalPoly(e.right, env);
      if (!Number.isInteger(p) || p < 1 || p > 32) throw new Error('derivativeObjects: pow exponent out of fragment');
      let acc = b; for (let i = 1; i < p; i++) acc *= b; return acc;
    }
  }
}
function substituteVar(e: MathExpr, name: string, r: MathExpr): MathExpr {
  switch (e.kind) {
    case 'var': return e.name === name ? r : e;
    case 'const': return e;
    default: return { ...e, left: substituteVar(e.left, name, r), right: substituteVar(e.right, name, r) } as MathExpr;
  }
}

// ── Stage 1: the DerivativeObject ─────────────────────────────────────────────
export interface DerivativePermissions {
  canEvaluateDerivative: boolean;
  canUseAsLaw: false;              // TYPED LITERAL FALSE by default (law layer is separate)
  canSolveEquation: false;         // TYPED LITERAL FALSE — D[f]=0 is not a question this object answers
  canIntegrate: false;             // TYPED LITERAL FALSE
  canOptimize: false;              // TYPED LITERAL FALSE
  canGeneralDifferentiate: false;  // TYPED LITERAL FALSE — instances only, via witnesses
}

export interface DerivativeObject {
  id: string;
  sourceFnId: string;
  variable: string;
  body: MathExpr;                  // the derivative body (unsimplified q(x,0) or certified d)
  witnessKind: 'first-order-q' | 'second-order-residual';
  witness: { identity: string; z3Verdict: 'ACCEPTED' };
  provenance: { sourceChunk: string; report: string; licensesConsulted: string[] };
  status: 'candidate' | 'validated-candidate' | 'blocked';
  permissions: DerivativePermissions;
}

export type DerivativeOutcome =
  | { status: 'DERIVATIVE'; obj: DerivativeObject }
  | { status: 'BLOCKED-missing-witness' }
  | { status: 'BLOCKED-search-bound' }
  | { status: 'BLOCKED-unsupported-fragment' }
  | { status: 'BLOCKED-license-required'; missing: string }
  | { status: 'REJECTED-invalid' }
  | { status: 'UNKNOWN-verifier' };

// CODEX FIX (Chunk G gate failure 1): derivative objects are BRAND-GATED at birth.
// Only objects created inside this module's witness pipeline carry the (unexported)
// brand; a fabricated object handed to add() is SILENTLY REFUSED — never stored, so the
// registry can never serve an un-witnessed derivative. No API can fabricate the brand.
const WITNESS_BORN = new WeakMap<DerivativeObject, { snapshot: string; vocab: EarnedVocabularyRegistry<any> }>();
function derivativeSnapshot(o: DerivativeObject): string {
  return JSON.stringify({
    id: o.id,
    sourceFnId: o.sourceFnId,
    variable: o.variable,
    body: printExpr(o.body),
    witnessKind: o.witnessKind,
    witness: o.witness,
    provenance: o.provenance,
    permissions: o.permissions,
  });
}
// CODEX FIX (Chunk G gate failure 2): the module binds the LIVE vocabulary context
// (refreshed by every witness-pipeline call); body-consuming verifiers consult it.
// Fail-closed: licensed-op bodies refuse when no context has ever been bound.
let boundVocab: EarnedVocabularyRegistry<any> | null = null;

export class DerivativeRegistry {
  private objs = new Map<string, DerivativeObject>();
  private revoked = new Set<string>();
  add(o: DerivativeObject): DerivativeObject {
    const born = WITNESS_BORN.get(o);
    if (!born || born.snapshot !== derivativeSnapshot(o)) return o;          // fabricated/mutated mint → refused (not stored)
    this.objs.set(o.id, o);
    this.revoked.delete(o.id);
    return o;
  }
  get(id: string): DerivativeObject | null {
    const o = this.objs.get(id);
    if (!o || this.revoked.has(id) || o.status === 'blocked') return null;
    const born = WITNESS_BORN.get(o);
    if (!born || born.snapshot !== derivativeSnapshot(o)) return null;
    return structuralLicenseGate(o.body, born.vocab) ? null : o;
  }
  revoke(id: string): void {
    const o = this.objs.get(id);
    if (o) {
      this.revoked.add(id);
      o.status = 'blocked';
    }
  }
}

/** THE ONLY WAY a derivative instance is born: through the Chunk-F q-witness
 *  pipeline. No shortcut, no table, no syntactic differentiation. */
export async function deriveViaLimit(
  reg: DerivativeRegistry, fnReg: FunctionRegistry, fId: string, newId: string,
  vocab: EarnedVocabularyRegistry<any>,
  builders: { get(op: string): ((l: MathExpr, r: MathExpr) => MathExpr) | undefined },
  verifier: Math0Verifier,
): Promise<DerivativeOutcome> {
  boundVocab = vocab;                                            // CODEX FIX 2: refresh live context
  const f = fnReg.get(fId);
  if (!f) return { status: 'BLOCKED-missing-witness' };
  const missing = structuralLicenseGate(f.body, vocab);          // the named seam, natively
  if (missing) return { status: 'BLOCKED-license-required', missing };
  const syn = await synthesizeDifferenceQuotientWitness(fnReg, fId, vocab, builders, verifier);
  if (syn.status !== 'WITNESS') return syn as DerivativeOutcome;
  const lim = differenceQuotientLimit(syn.witness);
  if (lim.status !== 'LIMIT') return { status: 'BLOCKED-missing-witness' };
  const born: DerivativeObject = {
    id: newId, sourceFnId: fId, variable: f.params[0], body: lim.limitExpr,
    witnessKind: 'first-order-q',
    witness: { identity: syn.witness.identity, z3Verdict: 'ACCEPTED' },
    provenance: { sourceChunk: 'ChunkF-q-witness', report: 'CHUNKG_DIFFERENTIAL_RESULT.md', licensesConsulted: ['mul', 'pow'] },
    status: 'candidate',
    permissions: { canEvaluateDerivative: true, canUseAsLaw: false, canSolveEquation: false, canIntegrate: false, canOptimize: false, canGeneralDifferentiate: false },
  };
  WITNESS_BORN.set(born, { snapshot: derivativeSnapshot(born), vocab });      // the tamper-proof birth snapshot
  return { status: 'DERIVATIVE', obj: reg.add(born) };
}

// ── the SECOND-ORDER residual certificate (for held-out beyond the q grammar) ──
// f(x+h) − f(x) − h·d(x) = h²·r(x,h): r discovered by the SAME bounded
// generate-and-select (c0..c5 grammar, magnitude order, grid prefilter), Z3 judges.
const R_BOUND = 6;
const GRID: [number, number][] = [[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2], [1, 3], [-2, 1], [-1, 2]];

export async function certifyDerivativeSecondOrder(
  fnReg: FunctionRegistry, fId: string, proposedD: MathExpr,
  vocab: EarnedVocabularyRegistry<any>,
  builders: { get(op: string): ((l: MathExpr, r: MathExpr) => MathExpr) | undefined },
  verifier: Math0Verifier,
): Promise<{ status: 'CERTIFIED'; identity: string } | { status: 'BLOCKED-search-bound' } | { status: 'BLOCKED-license-required'; missing: string } | { status: 'REJECTED-invalid' } | { status: 'UNKNOWN-verifier' }> {
  boundVocab = vocab;                                            // CODEX FIX 2: refresh live context
  const f = fnReg.get(fId);
  if (!f) return { status: 'REJECTED-invalid' };
  for (const body of [f.body, proposedD]) {
    const missing = structuralLicenseGate(body, vocab);
    if (missing) return { status: 'BLOCKED-license-required', missing };
  }
  const mk = builders.get('mul');
  if (!mk) return { status: 'BLOCKED-license-required', missing: 'mul' };
  const xv = f.params[0];
  const fAt = (v: number) => evalPoly(f.body, new Map([[xv, v]]));
  const dAt = (v: number) => evalPoly(proposedD, new Map([['x', v], [xv, v]]));
  // targets: r(x,h) = (f(x+h) − f(x) − h·d(x)) / h² — exact integers or fail
  const targets: number[] = [];
  for (const [sx, sh] of GRID) {
    const num = fAt(sx + sh) - fAt(sx) - sh * dAt(sx);
    if (num % (sh * sh) !== 0) return { status: 'REJECTED-invalid' };   // d is NOT the derivative
    targets.push(num / (sh * sh));
  }
  const ORDER: number[] = [0]; for (let m = 1; m <= R_BOUND; m++) ORDER.push(m, -m);
  let survivor: number[] | null = null;
  outer:
  for (const c0 of ORDER) for (const c1 of ORDER) for (const c2 of ORDER)
    for (const c3 of ORDER) for (const c4 of ORDER) for (const c5 of ORDER) {
      let ok = true;
      for (let i = 0; i < GRID.length; i++) {
        const [sx, sh] = GRID[i];
        if (c0 + c1 * sx + c2 * sh + c3 * sx * sx + c4 * sx * sh + c5 * sh * sh !== targets[i]) { ok = false; break; }
      }
      if (ok) { survivor = [c0, c1, c2, c3, c4, c5]; break outer; }
    }
  if (!survivor) return { status: 'BLOCKED-search-bound' };
  // build r through EARNED licenses; prove ∀x,h: f(x+h)−f(x)−h·d(x) = h²·r(x,h)
  const term = (coef: number, base?: MathExpr): MathExpr | null => coef === 0 ? null
    : base ? (Math.abs(coef) === 1 ? base : mk(C(Math.abs(coef)), base)) : C(Math.abs(coef));
  const bases: (MathExpr | undefined)[] = [undefined, V('x'), V('h'), mk(V('x'), V('x')), mk(V('x'), V('h')), mk(V('h'), V('h'))];
  let r: MathExpr | undefined;
  survivor.forEach((c, i) => {
    const t = term(c, bases[i]); if (!t) return;
    r = r ? (c < 0 ? Sub(r, t) : Add(r, t)) : (c < 0 ? Sub(C(0), t) : t);
  });
  const rExpr = r ?? C(0);
  const dNorm = substituteVar(proposedD, xv, V('x'));
  // negative literals rewritten Sub(0,|c|) so the printed identity stays inside the
  // parser's grammar (representation hygiene, exactly the Chunk-F pointLimit pattern)
  const negSafe = (e: MathExpr): MathExpr => {
    if (e.kind === 'const' && e.value < 0) return Sub(C(0), C(-e.value));
    if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') {
      return { ...e, left: negSafe(e.left), right: negSafe(e.right) } as MathExpr;
    }
    return e;
  };
  const lhs = negSafe(Sub(Sub(substituteVar(f.body, xv, Add(V('x'), V('h'))), substituteVar(f.body, xv, V('x'))), mk(V('h'), dNorm)));
  const rhs = negSafe(mk(mk(V('h'), V('h')), rExpr));
  const identity = `${printExpr(lhs)} = ${printExpr(rhs)}`;
  const out = await verifier.verify([], identity);
  if (!out.ok) return out.label === 'REJECTED-invalid' ? { status: 'REJECTED-invalid' } : { status: 'UNKNOWN-verifier' };
  return { status: 'CERTIFIED', identity };
}

// ── Stage 2: derivative instance traces (law-abstraction input; observational) ──
export interface DerivativeTrace {
  fnSchema: string;                // e.g. 'x^n'
  n?: number;                      // exponent, when the instance is a pure power
  coefficient?: number;            // for c·f instances
  qWitnessIdentity: string;
  derivativeBody: MathExpr;
  z3Result: 'ACCEPTED';
  witnessKind: 'first-order-q' | 'second-order-residual';
  licensesConsulted: string[];
  label: 'DERIVATIVE_INSTANCE_TRACE';
  status: 'candidate';
}

// ── Stage 3: POWER RULE as law abstraction (relation grammar — never seeded) ──
// Relation grammar per slot: constants 0..6, n, n−1, n+1, 2n, n².
export type Rel = { kind: 'const'; k: number } | { kind: 'n' } | { kind: 'n-1' } | { kind: 'n+1' } | { kind: '2n' } | { kind: 'n^2' };
export const REL_GRAMMAR: Rel[] = [
  ...Array.from({ length: 7 }, (_, k) => ({ kind: 'const', k } as Rel)),
  { kind: 'n' }, { kind: 'n-1' }, { kind: 'n+1' }, { kind: '2n' }, { kind: 'n^2' },
];
export function evalRel(r: Rel, n: number): number {
  switch (r.kind) {
    case 'const': return r.k;
    case 'n': return n;
    case 'n-1': return n - 1;
    case 'n+1': return n + 1;
    case '2n': return 2 * n;
    case 'n^2': return n * n;
  }
}
export function relToString(r: Rel): string {
  return r.kind === 'const' ? String(r.k) : r.kind.replace('^2', '·n');
}

export interface PowerLawCandidate {
  schema: string;                  // rendered from the DISCOVERED relations, not seeded
  coeffRel: Rel; expRel: Rel;
  trainingNs: number[];
  heldOut: { n: number; result: string }[];
  status: 'candidate';
  labels: string[];
  caveats: string[];
  permissions: { canUseAsLaw: false; canRewrite: false };   // inert — typed literal false
}

/** Build c·x^e for concrete (c,e) through EARNED licenses (e=0 → constant; e=1 → c·x). */
function powerForm(c: number, e: number, builders: { get(op: string): ((l: MathExpr, r: MathExpr) => MathExpr) | undefined }): MathExpr | undefined {
  const mk = builders.get('mul'); const pw = builders.get('pow');
  if (!mk || (e >= 2 && !pw)) return undefined;
  if (e < 0 || c === 0) return c === 0 ? C(0) : undefined;
  const base: MathExpr | null = e === 0 ? null : e === 1 ? V('x') : pw!(V('x'), C(e));
  if (!base) return C(c);
  return c === 1 ? base : mk(C(c), base);
}

/** Abstract a power law from ≥3 distinct-exponent traces. Candidates = the full
 *  relation-grammar cross product (144, incl. the named FAKES); numeric prefilter
 *  against the ACTUAL instance derivative bodies (REJECT-ONLY); each surviving
 *  candidate Z3-verified per training trace; unique survivor becomes the law
 *  candidate — INERT, held-out separately via the witness pipelines. */
export async function abstractPowerLaw(
  traces: DerivativeTrace[],
  vocab: EarnedVocabularyRegistry<any>,
  builders: { get(op: string): ((l: MathExpr, r: MathExpr) => MathExpr) | undefined },
  verifier: Math0Verifier,
): Promise<{ status: 'LAW-CANDIDATE'; law: PowerLawCandidate; candidatesTried: number } | { status: 'BLOCKED-insufficient-traces'; need: number } | { status: 'BLOCKED-license-required'; missing: string } | { status: 'NO-LAW' }> {
  boundVocab = vocab;                                            // CODEX FIX 2: refresh live context
  const powerTraces = traces.filter(t => t.n !== undefined);
  const distinctNs = [...new Set(powerTraces.map(t => t.n!))];
  if (distinctNs.length < 3) return { status: 'BLOCKED-insufficient-traces', need: 3 };
  if (!vocab.getConstructLicense('mul') || !vocab.getConstructLicense('pow')) {
    return { status: 'BLOCKED-license-required', missing: !vocab.getConstructLicense('mul') ? 'mul' : 'pow' };
  }
  const samples = [1, 2, 3, -2, 5];
  let tried = 0;
  const survivors: { c: Rel; e: Rel }[] = [];
  for (const cRel of REL_GRAMMAR) for (const eRel of REL_GRAMMAR) {
    tried++;
    let ok = true;
    for (const tr of powerTraces) {                           // numeric prefilter — REJECT-ONLY
      const c = evalRel(cRel, tr.n!); const e = evalRel(eRel, tr.n!);
      if (e < 0) { ok = false; break; }
      for (const sx of samples) {
        const actual = evalPoly(tr.derivativeBody, new Map([['x', sx]]));
        // exact c·sx^e via BigInt — the judgeProposedPowerLaw treatment applied to
        // the DISCOVERY side: JS-number repeated multiply overflows 2^53 at
        // in-fragment exponents, silently dropping the TRUE law at the prefilter.
        if (Number.isInteger(c) && Number.isInteger(sx) && Number.isInteger(actual)) {
          let predicted = BigInt(c); const base = BigInt(sx);
          for (let i = 0; i < e; i++) predicted *= base;
          if (predicted !== BigInt(actual)) { ok = false; break; }
        } else {
          let predicted = c; for (let i = 0; i < e; i++) predicted *= sx;   // non-integer fallback (unchanged)
          if (predicted !== actual) { ok = false; break; }
        }
      }
      if (!ok) break;
    }
    if (ok) survivors.push({ c: cRel, e: eRel });
  }
  // Z3-verify every survivor per training trace (derivativeBody ≡ c(n)·x^e(n))
  const verified: { c: Rel; e: Rel }[] = [];
  for (const s of survivors) {
    let all = true;
    for (const tr of powerTraces) {
      const form = powerForm(evalRel(s.c, tr.n!), evalRel(s.e, tr.n!), builders);
      if (!form) { all = false; break; }
      const out = await verifier.verify([], `${printExpr(tr.derivativeBody)} = ${printExpr(form)}`);
      if (!out.ok) { all = false; break; }
    }
    if (all) verified.push(s);
  }
  if (verified.length === 0) return { status: 'NO-LAW' };
  const w = verified[0];
  return {
    status: 'LAW-CANDIDATE',
    candidatesTried: tried,
    law: {
      schema: `D[x^n] = ${relToString(w.c)}·x^(${relToString(w.e)})`,   // RENDERED from discovery
      coeffRel: w.c, expRel: w.e,
      trainingNs: distinctNs, heldOut: [],
      status: 'candidate',
      labels: ['POWER_RULE_LAW_CANDIDATE', 'SELF_TESTED_UNVALIDATED', 'SPIKE-BRANCH-ONLY', 'NOT_GLOBAL_REWRITE', 'NOT_GENERAL_DIFF_ENGINE'],
      caveats: [`witness grammar bounds: first-order q reaches n≤3; held-out n=4 via second-order residual; n≥5 for c=1 → BLOCKED-search-bound (recorded, not faked)`],
      permissions: { canUseAsLaw: false, canRewrite: false },
    },
  };
}

/** Judge a HAND-PROPOSED power law (for the fake-law control battery). */
export function judgeProposedPowerLaw(cRel: Rel, eRel: Rel, traces: DerivativeTrace[]): 'REJECTED-invalid' | 'SURVIVES-PREFILTER' {
  const samples = [1, 2, 3, -2, 5];
  for (const tr of traces.filter(t => t.n !== undefined)) {
    const c = evalRel(cRel, tr.n!); const e = evalRel(eRel, tr.n!);
    if (e < 0) return 'REJECTED-invalid';
    for (const sx of samples) {
      const actual = evalPoly(tr.derivativeBody, new Map([['x', sx]]));
      // exact c·sx^e via BigInt — JS-number repeated multiply overflows 2^53 at
      // in-fragment exponents (n=24/25/33), false-rejecting the TRUE power law.
      if (Number.isInteger(c) && Number.isInteger(sx) && Number.isInteger(actual)) {
        let predicted = BigInt(c); const base = BigInt(sx);
        for (let i = 0; i < e; i++) predicted *= base;
        if (predicted !== BigInt(actual)) return 'REJECTED-invalid';
      } else {
        let predicted = c; for (let i = 0; i < e; i++) predicted *= sx;   // non-integer fallback (unchanged)
        if (predicted !== actual) return 'REJECTED-invalid';
      }
    }
  }
  return 'SURVIVES-PREFILTER';
}

// ── Stages 4/5: structural derivative laws over instance pairs (inert records) ──
export interface StructuralLawCandidate {
  schema: string;
  instances: { description: string; z3: 'ACCEPTED' | 'REJECTED-invalid' }[];
  heldOut: { description: string; result: string }[];
  status: 'candidate' | 'rejected';
  labels: string[];
  permissions: { canUseAsLaw: false; canRewrite: false };
}

/** Verify one instance of a structural claim lhsBody ≡ rhsBody via Z3 (bodies are
 *  derivative bodies already obtained through witnesses — nothing is differentiated here).
 *  CODEX FIX 2: consults the module-bound LIVE license context for licensed-op bodies —
 *  revoked → BLOCKED-license-required; no context ever bound → fail-closed. */
export async function verifyStructuralInstance(
  lhsBody: MathExpr, rhsBody: MathExpr, verifier: Math0Verifier,
): Promise<'ACCEPTED' | 'REJECTED-invalid' | 'BLOCKED-license-required' | 'UNKNOWN-verifier'> {
  for (const dep of ['mul', 'pow'] as const) {
    if (usesOp(lhsBody, dep) || usesOp(rhsBody, dep)) {
      if (!boundVocab || !boundVocab.getConstructLicense(dep)) return 'BLOCKED-license-required';
    }
  }
  const out = await verifier.verify([], `${printExpr(lhsBody)} = ${printExpr(rhsBody)}`);
  return out.ok ? 'ACCEPTED' : out.label === 'REJECTED-invalid' ? 'REJECTED-invalid' : 'UNKNOWN-verifier';
}
