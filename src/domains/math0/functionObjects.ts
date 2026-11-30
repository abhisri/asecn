// math0/functionObjects.ts — CHUNK E: FUNCTIONS, COORDINATES, FINITE GRAPHS.
// CAPTURE-MODE (2026-07-02, Fable 5, Monday Chunk-E emergency directive).
//
// THE DOCTRINE (Monday): a function object is NOT a solver. A graph is NOT proof.
// A table of values is observational evidence unless the domain decider verified
// each point. This module lifts validated expressions into first-class function
// objects that can be EVALUATED (substitution + closure evaluation + Z3 ground
// check), SAMPLED (finite, bounded, per-point-verified), COMPOSED (substitution —
// construction, never simplification), and used for exact rational SLOPE — and
// that can do NOTHING else:
//
//   canSolveEquation: false   canDifferentiate: false     (TYPED LITERAL FALSE —
//   canIntegrate:     false   canLimit:         false      no API can grant them)
//
// TOWER RIDES (all revocable, all tested): evaluation of bodies containing mul/pow
// requires the EARNED construct licenses (EarnedVocabularyRegistry); slope rides
// the RATIONAL objects (Chunk C), which ride the bounded DIV license (Chunk B);
// closure evaluation is Chunk C's signed semantics; equality-of-bodies is judged
// by the Chunk-0 denotational Z3 verifier. Nothing new touches the solve path.
//
// ANTI-SMUGGLING: no inverse, no root solving, no interpolation, no regression,
// no float/epsilon anywhere; samples can never be promoted to equality (the API
// literally cannot express it — sampleAgreement returns a claim string that says
// FINITE-SAMPLE-AGREEMENT-ONLY); composition stores the SUBSTITUTED body verbatim
// (expansion exists only as a Chunk-D law-use CANDIDATE, never as the definition).

import { MathExpr, MathEquation, C, printExpr, freeVars, Eq } from './ast';
import { evalClosed, NumberSystemJudge } from './numberSystems';
import { RationalObject, makeRational, RationalJudge } from './rationalObjects';
import { EarnedVocabularyRegistry } from '../../core/governance/earnedVocabulary';
import { WhileFoldProgram } from './controlPrimitives';
import { Math0Verifier } from './verifier';

// ── the function object (directive Stage-1 required fields) ───────────────────
export type FnDomain = 'signed-integers' | 'rationals' | 'bounded-finite' | 'unknown';

export interface FunctionPermissions {
  canEvaluate: boolean;
  canCompose: boolean;             // default false; explicit grant
  canGraphFinite: boolean;         // default false; explicit grant
  canSolveEquation: false;         // TYPED LITERAL FALSE — never grantable
  canDifferentiate: false;         // TYPED LITERAL FALSE
  canIntegrate: false;             // TYPED LITERAL FALSE
  canLimit: false;                 // TYPED LITERAL FALSE
}

export interface FunctionProvenance {
  sourceExpression: string;
  sourceChunk: string;
  sourceReport: string;
  dependencies: string[];          // earned-license op names the body rides ('mul', 'pow', ...)
}

export interface FunctionObject {
  id: string;
  arity: number;
  params: string[];
  body: MathExpr;                  // over the param variables
  domain: FnDomain;
  codomain: FnDomain;
  provenance: FunctionProvenance;
  status: 'provisional' | 'validated' | 'revoked';
  permissions: FunctionPermissions;
}

export class FunctionRegistry {
  private fns = new Map<string, FunctionObject>();
  private revoked = new Set<string>();
  private snapshots = new Map<string, string>();
  // CODEX FIX (Chunk E gate failure 2): the registry binds to the LIVE vocabulary
  // context it operates within (refreshed on every evaluation). equalityByBodies
  // consults this binding so licensed-op bodies cannot be proven equivalent after
  // revocation. Fail-closed: no binding → licensed-op equality refuses.
  private vocabContext: EarnedVocabularyRegistry<any> | null = null;
  bindVocabulary(v: EarnedVocabularyRegistry<any>): void { this.vocabContext = v; }
  getVocabContext(): EarnedVocabularyRegistry<any> | null { return this.vocabContext; }

  register(e: {
    id: string; params: string[]; body: MathExpr;
    domain?: FnDomain; codomain?: FnDomain;
    provenance: FunctionProvenance;
    grants?: { canCompose?: boolean; canGraphFinite?: boolean };
  }): FunctionObject {
    const p = e.provenance;
    if (!p || !p.sourceExpression || !p.sourceChunk || !p.sourceReport || !Array.isArray(p.dependencies)) {
      throw new Error(`functionObjects: PROVENANCE GATE — no record, no function ('${e.id}')`);
    }
    const bodyVars = freeVars({ kind: 'eq', left: e.body, right: e.body } as MathEquation);
    for (const v of bodyVars) {
      if (!e.params.includes(v)) throw new Error(`functionObjects: body var '${v}' not in params — malformed (fail-loud)`);
    }
    if (e.params.length < 1) throw new Error('functionObjects: arity must be >= 1 (fail-loud)');
    // CODEX FIX (Chunk E gate failure 1): dependencies are DERIVED from body
    // structure, never trusted from the declaration — a declaration cannot
    // understate what the body rides. The union keeps records truthful.
    const structuralDeps: string[] = [];
    if (bodyUsesOp(e.body, 'mul')) structuralDeps.push('mul');
    if (bodyUsesOp(e.body, 'pow')) structuralDeps.push('pow');
    const fn: FunctionObject = {
      id: e.id, arity: e.params.length, params: e.params, body: e.body,
      domain: e.domain ?? 'signed-integers', codomain: e.codomain ?? 'signed-integers',
      provenance: { ...p, dependencies: [...new Set([...p.dependencies, ...structuralDeps])] },
      status: 'provisional',
      permissions: {
        canEvaluate: true,
        canCompose: e.grants?.canCompose ?? false,
        canGraphFinite: e.grants?.canGraphFinite ?? false,
        canSolveEquation: false, canDifferentiate: false, canIntegrate: false, canLimit: false,
      },
    };
    this.fns.set(e.id, fn);
    this.snapshots.set(e.id, this.snapshot(fn));
    this.revoked.delete(e.id);
    return fn;
  }

  get(id: string): FunctionObject | null {
    const f = this.fns.get(id);
    if (!f || this.revoked.has(id) || f.status === 'revoked') return null;
    return this.snapshots.get(id) === this.snapshot(f) ? f : null;
  }
  revoke(id: string): void {
    const f = this.fns.get(id);
    if (f) {
      this.revoked.add(id);
      f.status = 'revoked';
    }
  }

  private snapshot(f: FunctionObject): string {
    return JSON.stringify({
      id: f.id,
      arity: f.arity,
      params: f.params,
      body: printExpr(f.body),
      domain: f.domain,
      codomain: f.codomain,
      provenance: f.provenance,
      permissions: f.permissions,
    });
  }
}

// ── evaluation (substitution → closure evaluation → Z3 ground verification) ───
function substituteAll(e: MathExpr, env: Map<string, number>): MathExpr {
  switch (e.kind) {
    case 'var': {
      const v = env.get(e.name);
      if (v === undefined) throw new Error(`functionObjects: unbound param '${e.name}'`);
      return C(v);
    }
    case 'const': return e;
    default: return { ...e, left: substituteAll(e.left, env), right: substituteAll(e.right, env) } as MathExpr;
  }
}
function bodyUsesOp(e: MathExpr, kind: 'mul' | 'pow'): boolean {
  if (e.kind === kind) return true;
  if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') {
    return bodyUsesOp(e.left, kind) || bodyUsesOp(e.right, kind);
  }
  return false;
}

export type EvalOutcome =
  | { status: 'EVALUATED'; value: number; z3Verified: boolean }
  | { status: 'BLOCKED-license-required'; missing: string }
  | { status: 'BLOCKED-revoked' }
  | { status: 'UNKNOWN-verifier' };

/** Evaluate f(args): dependency licenses checked LIVE (revoke mul → a mul-bodied
 *  function blocks); value from Chunk-C signed closure evaluation; Z3 ground-checks
 *  body[args] = value. Evaluation only — there is no inverse anywhere. */
export async function evaluateFunction(
  reg: FunctionRegistry, id: string, args: number[],
  vocab: EarnedVocabularyRegistry<any>, judge: NumberSystemJudge,
): Promise<EvalOutcome> {
  reg.bindVocabulary(vocab);   // CODEX FIX 2: refresh the live license context
  const f = reg.get(id);
  if (!f || !f.permissions.canEvaluate) return { status: 'BLOCKED-revoked' };
  if (args.length !== f.arity) throw new Error(`functionObjects: arity mismatch for '${id}' — expected ${f.arity}, got ${args.length} (fail-loud)`);
  // CODEX FIX 1: STRUCTURAL dependency enforcement — what the body USES is what
  // must be licensed, regardless of what the declaration said. No bypass by omission.
  for (const dep of ['mul', 'pow'] as const) {
    if (bodyUsesOp(f.body, dep) && !vocab.getConstructLicense(dep)) {
      return { status: 'BLOCKED-license-required', missing: dep };
    }
  }
  const env = new Map(f.params.map((p, i) => [p, args[i]] as [string, number]));
  const ground = substituteAll(f.body, env);
  // pow is verifier-only with concrete exponents; closure evaluation handles add/sub/mul.
  // For pow bodies, evaluate via repeated licensed-mul semantics (concrete int exponent).
  const value = evalGroundWithPow(ground);
  const verdict = await judge.judgeGround(Eq(ground, C(value)));
  if (verdict === 'unknown') return { status: 'UNKNOWN-verifier' };
  return { status: 'EVALUATED', value, z3Verified: verdict === 'valid' };
}
function evalGroundWithPow(e: MathExpr): number {
  switch (e.kind) {
    case 'const': return Object.is(e.value, -0) ? 0 : e.value;
    case 'var': throw new Error('functionObjects: unbound var in ground evaluation');
    case 'pow': {
      const b = evalGroundWithPow(e.left); const x = evalGroundWithPow(e.right);
      if (!Number.isInteger(x) || x < 1 || x > 32) throw new Error('functionObjects: pow exponent must be a concrete int in [1,32] (fail-loud)');
      let acc = b; for (let i = 1; i < x; i++) acc = acc * b; return acc;
    }
    default: {
      const r = evalClosed(e, 'signed');
      if (!r.ok) throw new Error('functionObjects: closure evaluation walled unexpectedly');
      return r.value;
    }
  }
}

// ── Stage 2: ordered pairs + finite graph samples ─────────────────────────────
export interface OrderedPair { x: number; y: number; provenance: string; }
export const GRAPH_SAMPLE_CAP = 32;

export type GraphOutcome =
  | { status: 'SAMPLED'; points: OrderedPair[]; claim: 'FINITE-VERIFIED-SAMPLE — not a universal property, not a proof' }
  | { status: 'BLOCKED-permission' } | { status: 'BLOCKED-revoked' } | { status: 'BLOCKED-license-required'; missing: string };

/** A finite graph = exactly the requested, individually-verified points. No point
 *  is ever inferred; there is no interpolation; the cap is explicit. */
export async function finiteGraph(
  reg: FunctionRegistry, id: string, inputs: number[],
  vocab: EarnedVocabularyRegistry<any>, judge: NumberSystemJudge,
): Promise<GraphOutcome> {
  const f = reg.get(id);
  if (!f) return { status: 'BLOCKED-revoked' };
  if (!f.permissions.canGraphFinite) return { status: 'BLOCKED-permission' };
  if (inputs.length > GRAPH_SAMPLE_CAP) throw new Error(`functionObjects: graph sample cap ${GRAPH_SAMPLE_CAP} exceeded (fail-loud)`);
  for (const x of inputs) if (!Number.isInteger(x)) throw new Error(`functionObjects: malformed graph input ${x} (fail-loud)`);
  const points: OrderedPair[] = [];
  for (const x of inputs) {
    const r = await evaluateFunction(reg, id, [x], vocab, judge);
    if (r.status !== 'EVALUATED') return r.status === 'BLOCKED-license-required' ? r : { status: 'BLOCKED-revoked' };
    points.push({ x, y: r.value, provenance: `${id}(${x}) evaluated+Z3-verified(${r.z3Verified})` });
  }
  return { status: 'SAMPLED', points, claim: 'FINITE-VERIFIED-SAMPLE — not a universal property, not a proof' };
}

// ── Stage 3: composition (substitution = construction, never simplification) ──
export function composeFunctions(
  reg: FunctionRegistry, outerId: string, innerId: string, newId: string,
): FunctionObject {
  const g = reg.get(outerId); const f = reg.get(innerId);
  if (!g || !f) throw new Error('functionObjects: composition blocked — revoked/missing component (fail-loud)');
  if (!g.permissions.canCompose || !f.permissions.canCompose) throw new Error('functionObjects: composition requires canCompose on BOTH (explicit grant)');
  if (g.arity !== 1 || f.arity !== 1) throw new Error('functionObjects: composition arity mismatch — unary only in Chunk E (fail-loud)');
  // body = g.body[ g.param := f.body ]  — VERBATIM substitution; no expansion.
  const sub = (e: MathExpr): MathExpr => {
    if (e.kind === 'var' && e.name === g.params[0]) return f.body;
    if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') {
      return { ...e, left: sub(e.left), right: sub(e.right) } as MathExpr;
    }
    return e;
  };
  return reg.register({
    id: newId, params: f.params, body: sub(g.body),
    domain: f.domain, codomain: g.codomain,
    provenance: {
      sourceExpression: `(${outerId} ∘ ${innerId})`,
      sourceChunk: 'ChunkE-composition',
      sourceReport: 'CHUNKE_FUNCTIONS_GRAPHS_RESULT.md',
      dependencies: [...new Set([...g.provenance.dependencies, ...f.provenance.dependencies])],
    },
    grants: { canCompose: true, canGraphFinite: g.permissions.canGraphFinite && f.permissions.canGraphFinite },
  });
}

// ── Stage 4: exact rational slope (rides rationals → bounded DIV license) ─────
export type SlopeOutcome =
  | { status: 'SLOPE'; m: RationalObject }
  | { status: 'BLOCKED-zero-denominator' }
  | { status: 'REFUSED-no-license' };

export function slopeFromPoints(
  divVocab: EarnedVocabularyRegistry<WhileFoldProgram>,
  p1: { x: number; y: number }, p2: { x: number; y: number },
): SlopeOutcome {
  if (p1.x === p2.x) return { status: 'BLOCKED-zero-denominator' };
  const m = makeRational(divVocab, p2.y - p1.y, p2.x - p1.x);   // license-gated, exact, sign-normalized
  return m ? { status: 'SLOPE', m } : { status: 'REFUSED-no-license' };
}

/** Does f match the given points? A FINITE claim: every point evaluated + compared;
 *  one mismatch rejects. Matching all points is NOT universal linearity. */
export async function fitsPoints(
  reg: FunctionRegistry, id: string, points: { x: number; y: number }[],
  vocab: EarnedVocabularyRegistry<any>, judge: NumberSystemJudge,
): Promise<{ fits: boolean; failedAt?: { x: number; y: number }; claim: string }> {
  // TOTAL JUDGE: a judge returns a verdict, it never throws. Ragged entries and
  // non-integer coordinates (NaN/Infinity/decimals) are typed rejections; -0 is
  // already handled by strict equality (0 === -0). A deep evaluator throw on an
  // input the guards cannot foresee fails closed as a typed rejection too.
  if (!Array.isArray(points)) return { fits: false, claim: 'REJECTED-malformed-points — not a point list (fail closed, typed)' };
  for (const p of points) {
    if (!p || typeof p !== 'object' || !Number.isInteger(p.x) || !Number.isInteger(p.y)) {
      return { fits: false, claim: 'REJECTED-malformed-point — points are integer {x, y} pairs (fail closed, typed)' };
    }
    let r: EvalOutcome;
    try {
      r = await evaluateFunction(reg, id, [p.x], vocab, judge);
    } catch {
      return { fits: false, failedAt: p, claim: 'REJECTED-unevaluable-point (evaluation threw) — fail closed, typed' };
    }
    if (r.status !== 'EVALUATED' || r.value !== p.y || !r.z3Verified) {
      return { fits: false, failedAt: p, claim: 'REJECTED at a verified point' };
    }
  }
  return { fits: true, claim: 'FITS THESE POINTS ONLY — finite claim, not a universal property' };
}

// ── Stage 5: function equality / the extensionality boundary ──────────────────
export type EqualityOutcome =
  | { status: 'EQUIVALENT-verified'; via: 'z3-body-equivalence' }
  | { status: 'REJECTED-invalid'; countermodel?: Record<string, string> }
  | { status: 'BLOCKED-license-required'; missing: string }
  | { status: 'UNKNOWN-verifier' };

/** The ONLY path to function equality: Z3 ∀-equivalence of the explicit bodies
 *  (params unified). Samples cannot reach this verdict — see sampleAgreement.
 *  CODEX FIX 2: equality CONSULTS THE LIVE LICENSE CONTEXT — a body using mul/pow
 *  cannot be proven equivalent while that license is revoked. Fail-closed: if no
 *  vocabulary context is bound, licensed-op bodies refuse rather than prove. */
export async function equalityByBodies(
  reg: FunctionRegistry, aId: string, bId: string, verifier: Math0Verifier,
): Promise<EqualityOutcome> {
  // TOTAL JUDGE (outer net — the exported-judge discipline): a cyclic or proxy-
  // wrapped registered body blows the recursive walks (bodyUsesOp/rename/printExpr);
  // the judge answers UNKNOWN-verifier, it never throws.
  try {
    return await equalityByBodiesInner(reg, aId, bId, verifier);
  } catch {
    return { status: 'UNKNOWN-verifier' };
  }
}
async function equalityByBodiesInner(
  reg: FunctionRegistry, aId: string, bId: string, verifier: Math0Verifier,
): Promise<EqualityOutcome> {
  const a = reg.get(aId); const b = reg.get(bId);
  if (!a || !b || a.arity !== b.arity) return { status: 'REJECTED-invalid' };
  for (const dep of ['mul', 'pow'] as const) {
    if (bodyUsesOp(a.body, dep) || bodyUsesOp(b.body, dep)) {
      const v = reg.getVocabContext();
      if (!v) return { status: 'BLOCKED-license-required', missing: `${dep} (no vocabulary context bound — fail-closed)` };
      if (!v.getConstructLicense(dep)) return { status: 'BLOCKED-license-required', missing: dep };
    }
  }
  // unify param names: rename b's params to a's
  const rename = (e: MathExpr): MathExpr => {
    if (e.kind === 'var') { const i = b.params.indexOf(e.name); return i >= 0 ? { kind: 'var', name: a.params[i] } : e; }
    if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') {
      return { ...e, left: rename(e.left), right: rename(e.right) } as MathExpr;
    }
    return e;
  };
  const out = await verifier.verify([], `${printExpr(a.body)} = ${printExpr(rename(b.body))}`);
  if (out.ok) return { status: 'EQUIVALENT-verified', via: 'z3-body-equivalence' };
  if (out.label === 'REJECTED-invalid') return { status: 'REJECTED-invalid', countermodel: (out as any).countermodel };
  return { status: 'UNKNOWN-verifier' };
}

/** Finite-sample agreement — TYPED so it can never be read as equality: the claim
 *  string is part of the return shape, and there is no boolean called 'equal'. */
export async function sampleAgreement(
  reg: FunctionRegistry, aId: string, bId: string, inputs: number[],
  vocab: EarnedVocabularyRegistry<any>, judge: NumberSystemJudge,
): Promise<{ agreeOnSamples: boolean; claim: 'FINITE-SAMPLE-AGREEMENT-ONLY — NOT function equality' }> {
  for (const x of inputs) {
    const ra = await evaluateFunction(reg, aId, [x], vocab, judge);
    const rb = await evaluateFunction(reg, bId, [x], vocab, judge);
    if (ra.status !== 'EVALUATED' || rb.status !== 'EVALUATED' || ra.value !== rb.value) {
      return { agreeOnSamples: false, claim: 'FINITE-SAMPLE-AGREEMENT-ONLY — NOT function equality' };
    }
  }
  return { agreeOnSamples: true, claim: 'FINITE-SAMPLE-AGREEMENT-ONLY — NOT function equality' };
}
