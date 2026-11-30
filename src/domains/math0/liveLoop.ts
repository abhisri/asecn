// math0/liveLoop.ts — EQUATION-LEVEL INTEGRATION Stages 3–5: pressure classification,
// capability selection, live semantic outcomes.
// CAPTURE-MODE (2026-07-03, Fable 5, Monday drivetrain directive).
//
// THE SHAPE (the drivetrain, not a new engine):
//   validated pose → STRUCTURAL pressure label (pose kind + AST shape; never answer
//   shape, never ids) → SELECTOR (points at existing A→H registries, consults LIVE
//   licenses, records why; computes NOTHING) → validated machinery runs → semantic
//   outcome carrying capability, pressure, evidence, licenses consulted, caveats.
//
// WHAT THIS FILE MUST NEVER BECOME (typed into the outcomes and grep-guarded):
// a router from problem identity to answers · a CAS · a normalizer-as-solver ·
// a shortcut around the registries. The selector selects; the tower solves; the
// verifier judges. Equation poses route to the EXISTING Math0Discovery driver,
// which this sprint does not touch.
//
// EVERY body-consuming step inherits the hardened doctrine: structural license
// checks, brand-gated birth, evidence records — because the ONLY call paths are
// the validated A→H entry points themselves.

import { MathExpr, MathEquation, printExpr } from './ast';
import { observeWallsAsync } from '../../core/audit/wallLedger';
import { LivePose, validatePose } from './livePoses';
import { Math0Discovery, MathProblem } from './discovery';
import { FunctionRegistry, evaluateFunction, slopeFromPoints } from './functionObjects';
import { synthesizeDifferenceQuotientWitness, differenceQuotientLimit } from './limitObjects';
import { DerivativeRegistry, deriveViaLimit } from './derivativeObjects';
import {
  SumLawRegistry, searchAntiderivative, definiteIntegralByAntiderivative,
  riemannIntegralCandidate, buildFTCCandidate, FTCInstance,
} from './integralObjects';
import { EarnedVocabularyRegistry } from '../../core/governance/earnedVocabulary';
import { WhileFoldProgram } from './controlPrimitives';
import { RationalJudge } from './rationalObjects';
import { NumberSystemJudge, evalClosed } from './numberSystems';
import { Math0Verifier } from './verifier';

// ── Stage 3: STRUCTURAL pressure labels ───────────────────────────────────────
export type PressureLabel =
  | 'MATH0_EXPRESSION_EVALUATION_PRESSURE'
  | 'MATH0_EQUIVALENCE_JUDGMENT_PRESSURE'
  | 'MATH0_FUNCTION_EVALUATION_PRESSURE'
  | 'MATH0_RATIONAL_SLOPE_PRESSURE'
  | 'MATH0_LIMIT_WITNESS_PRESSURE'
  | 'MATH0_DERIVATIVE_AS_LIMIT_PRESSURE'
  | 'MATH0_ANTIDERIVATIVE_INVERSE_SEARCH_PRESSURE'
  | 'MATH0_DEFINITE_INTEGRAL_DOUBLE_EVIDENCE_PRESSURE'
  | 'MATH0_FTC_DOUBLE_EVIDENCE_PRESSURE'
  | 'MATH0_INDUCTION_WALL_PRESSURE'
  | 'MATH0_EQUATION_DERIVE_PRESSURE'
  | 'MATH0_UNSUPPORTED_FRAGMENT';

function isPolyBody(e: MathExpr, vars: string[]): boolean {
  switch (e.kind) {
    case 'var': return vars.includes(e.name);
    case 'const': return Number.isInteger(e.value);
    case 'add': case 'sub': case 'mul': return isPolyBody(e.left, vars) && isPolyBody(e.right, vars);
    case 'pow': return isPolyBody(e.left, vars) && e.right.kind === 'const' && Number.isInteger(e.right.value) && e.right.value >= 1 && e.right.value <= 8;
  }
}

// ── runtime shape validation (Codex seams #2/#3: the type system does not survive
// runtime input; unknown kinds and malformed shapes must be TYPED blocks, not crashes) ──
function isExpr(e: unknown): e is MathExpr {
  if (e === null || typeof e !== 'object') return false;
  const o = e as Record<string, unknown>;
  switch (o.kind) {
    case 'var': return typeof o.name === 'string';
    case 'const': return typeof o.value === 'number' && Number.isFinite(o.value as number);
    case 'add': case 'sub': case 'mul': case 'pow': return isExpr(o.left) && isExpr(o.right);
    default: return false;
  }
}
function isEq(e: unknown): e is MathEquation {
  if (e === null || typeof e !== 'object') return false;
  const o = e as Record<string, unknown>;
  return o.kind === 'eq' && isExpr(o.left) && isExpr(o.right);
}
function isPoint(p: unknown): p is { x: number; y: number } {
  if (p === null || typeof p !== 'object') return false;
  const o = p as Record<string, unknown>;
  return typeof o.x === 'number' && Number.isFinite(o.x as number)
    && typeof o.y === 'number' && Number.isFinite(o.y as number);
}
const isFin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Fail-closed runtime shape gate: every pose kind's required fields verified
 *  before any field is dereferenced. Unknown kinds return false. */
export function poseShapeOk(pose: LivePose): boolean {
  const p = pose as unknown as Record<string, unknown>;
  switch (p.kind) {
    case 'evaluate-expression': return isExpr(p.body) && typeof p.param === 'string' && isFin(p.at);
    case 'prove-expression-equivalence': return isExpr(p.left) && isExpr(p.right);
    case 'construct-function-evaluation': return typeof p.fnId === 'string' && Array.isArray(p.args) && (p.args as unknown[]).every(isFin);
    case 'construct-slope': return isPoint(p.p1) && isPoint(p.p2);
    case 'construct-limit-candidate':
    case 'construct-derivative-candidate':
    case 'construct-antiderivative-candidate': return typeof p.fnId === 'string';
    case 'construct-definite-integral-candidate':
    case 'construct-ftc-evidence-candidate': return typeof p.fnId === 'string' && isFin(p.a) && isFin(p.b);
    case 'prove-forall-n-sum': return p.base === 'one' || p.base === 'i' || p.base === 'i2';
    case 'solve-equation': return Array.isArray(p.premises) && (p.premises as unknown[]).every(isEq) && isEq(p.goal);
    default: return false;                       // unknown runtime kind → fail closed, never crash
  }
}

/** Structural classification: pose kind + AST shape ONLY. Fail-closed: anything
 *  outside the validated fragments — including unknown runtime kinds and
 *  malformed shapes — is MATH0_UNSUPPORTED_FRAGMENT. */
export function classifyPressure(pose: LivePose, fnReg: FunctionRegistry): PressureLabel {
  if (!poseShapeOk(pose)) return 'MATH0_UNSUPPORTED_FRAGMENT';
  switch (pose.kind) {
    case 'evaluate-expression':
      return isPolyBody(pose.body, [pose.param]) ? 'MATH0_EXPRESSION_EVALUATION_PRESSURE' : 'MATH0_UNSUPPORTED_FRAGMENT';
    case 'prove-expression-equivalence':
      return isPolyBody(pose.left, freeVarsOf(pose.left)) && isPolyBody(pose.right, freeVarsOf(pose.right))
        ? 'MATH0_EQUIVALENCE_JUDGMENT_PRESSURE' : 'MATH0_UNSUPPORTED_FRAGMENT';
    case 'construct-function-evaluation': {
      const f = fnReg.get(pose.fnId);
      return f ? 'MATH0_FUNCTION_EVALUATION_PRESSURE' : 'MATH0_UNSUPPORTED_FRAGMENT';
    }
    case 'construct-slope':
      return Number.isInteger(pose.p1.x) && Number.isInteger(pose.p2.x) ? 'MATH0_RATIONAL_SLOPE_PRESSURE' : 'MATH0_UNSUPPORTED_FRAGMENT';
    case 'construct-limit-candidate':
    case 'construct-derivative-candidate':
    case 'construct-antiderivative-candidate':
    case 'construct-definite-integral-candidate':
    case 'construct-ftc-evidence-candidate': {
      const f = fnReg.get(pose.fnId);
      if (!f || !isPolyBody(f.body, [f.params[0]])) return 'MATH0_UNSUPPORTED_FRAGMENT';
      return pose.kind === 'construct-limit-candidate' ? 'MATH0_LIMIT_WITNESS_PRESSURE'
        : pose.kind === 'construct-derivative-candidate' ? 'MATH0_DERIVATIVE_AS_LIMIT_PRESSURE'
        : pose.kind === 'construct-antiderivative-candidate' ? 'MATH0_ANTIDERIVATIVE_INVERSE_SEARCH_PRESSURE'
        : pose.kind === 'construct-definite-integral-candidate' ? 'MATH0_DEFINITE_INTEGRAL_DOUBLE_EVIDENCE_PRESSURE'
        : 'MATH0_FTC_DOUBLE_EVIDENCE_PRESSURE';
    }
    case 'prove-forall-n-sum':
      return 'MATH0_INDUCTION_WALL_PRESSURE';   // classified honestly: NO validated machinery exists for ∀n
    case 'solve-equation':
      return 'MATH0_EQUATION_DERIVE_PRESSURE';  // the EXISTING live driver's territory
    default:
      return 'MATH0_UNSUPPORTED_FRAGMENT';      // runtime belt-and-braces (poseShapeOk already gates)
  }
}
function freeVarsOf(e: MathExpr, acc: string[] = []): string[] {
  if (e.kind === 'var') { if (!acc.includes(e.name)) acc.push(e.name); return acc; }
  if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') { freeVarsOf(e.left, acc); freeVarsOf(e.right, acc); }
  return acc;
}

// ── the live context: the ALREADY-EARNED artifacts the selector may point at ──
export interface LiveMathContext {
  fnReg: FunctionRegistry;
  vocab: EarnedVocabularyRegistry<any>;          // mul/pow construct licenses
  divVocab: EarnedVocabularyRegistry<WhileFoldProgram>;   // the bounded DIV license
  sumLaws: SumLawRegistry;                       // instance-gated sum laws (born via abstractSumLaw)
  dReg: DerivativeRegistry;
  builders: { get(op: string): ((l: MathExpr, r: MathExpr) => MathExpr) | undefined };
  verifier: Math0Verifier;
  numJudge: NumberSystemJudge;
  ratJudge: RationalJudge;
  equationDriver: Math0Discovery;                // the EXISTING live driver — untouched
}

// ── Stage 4: the selector (selects; NEVER computes) ───────────────────────────
export interface Selection {
  capability: string;                            // which validated machinery
  why: string;                                   // structural reason
  licensesConsulted: string[];
}
export type SelectorResult =
  | { status: 'SELECTED'; selection: Selection }
  | { status: 'BLOCKED-license-required'; missing: string; capability: string }
  | { status: 'BLOCKED-induction-wall'; note: string }
  | { status: 'BLOCKED-unsupported-fragment' };

const CAPABILITIES: Record<string, { capability: string; deps: ('mul' | 'pow' | 'div')[]; why: string }> = {
  MATH0_EXPRESSION_EVALUATION_PRESSURE: { capability: 'chunkC.signedClosureEvaluation+Z3Ground', deps: [], why: 'closed polynomial expression over signed integers' },
  MATH0_EQUIVALENCE_JUDGMENT_PRESSURE: { capability: 'math0.denotationalVerifier(Z3-NRA)', deps: [], why: 'equivalence is a JUDGMENT — routed to the verifier, never a CAS' },
  MATH0_FUNCTION_EVALUATION_PRESSURE: { capability: 'chunkE.evaluateFunction', deps: [], why: 'registered function object + concrete args (structural deps checked inside)' },
  MATH0_RATIONAL_SLOPE_PRESSURE: { capability: 'chunkE.slopeFromPoints→chunkC.rationals→chunkB.DIV', deps: ['div'], why: 'two integer points; exact rational slope rides the bounded DIV license' },
  MATH0_LIMIT_WITNESS_PRESSURE: { capability: 'chunkF.qWitnessSynthesis+differenceQuotientLimit', deps: ['mul'], why: 'polynomial difference-quotient: witness must be DISCOVERED then Z3-proven' },
  MATH0_DERIVATIVE_AS_LIMIT_PRESSURE: { capability: 'chunkG.deriveViaLimit', deps: ['mul'], why: 'derivative births ONLY through the Chunk-F witness pipeline' },
  MATH0_ANTIDERIVATIVE_INVERSE_SEARCH_PRESSURE: { capability: 'chunkH.searchAntiderivative(certificate-judged)', deps: ['mul'], why: 'inverse search under the Chunk-G second-order certificate' },
  MATH0_DEFINITE_INTEGRAL_DOUBLE_EVIDENCE_PRESSURE: { capability: 'chunkH.antiderivativeDifference+riemannCandidate(agreement)', deps: ['mul', 'div'], why: 'definite integral requires the DOUBLE-evidence discipline' },
  MATH0_FTC_DOUBLE_EVIDENCE_PRESSURE: { capability: 'chunkH.buildFTCCandidate(evidence-records)', deps: ['mul', 'div'], why: 'FTC instance evidence: both sides born in their own pipelines' },
  MATH0_EQUATION_DERIVE_PRESSURE: { capability: 'math0.Math0Discovery(live driver)', deps: [], why: 'premises⊢goal equation derivation — the existing engine path' },
};

/** Structural dependency derivation (Codex seam #4): declared tables are not
 *  authority — BODY STRUCTURE plus live license context is authority (the seam
 *  family doctrine). Walk an AST for the ops whose construction rides licenses. */
export function opsUsedIn(e: MathExpr, acc = new Set<'mul' | 'pow'>()): Set<'mul' | 'pow'> {
  if (e.kind === 'mul' || e.kind === 'pow') acc.add(e.kind);
  if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') { opsUsedIn(e.left, acc); opsUsedIn(e.right, acc); }
  return acc;
}

/** LOW-LEVEL selector — structural deps are REQUIRED, not defaulted (Codex/Gemini
 *  promotion caveat: a defaulted `[]` let adversarial callers get table-only
 *  behavior by omission). Callers without a pose must pass their derived deps
 *  explicitly — or `[]` explicitly, owning that claim. Pose-holding callers
 *  should use `selectForPose`, which derives deps itself and cannot be bypassed. */
export function selectCapability(
  label: PressureLabel, ctx: LiveMathContext,
  structuralDeps: ('mul' | 'pow' | 'div')[],
): SelectorResult {
  if (label === 'MATH0_UNSUPPORTED_FRAGMENT') return { status: 'BLOCKED-unsupported-fragment' };
  if (label === 'MATH0_INDUCTION_WALL_PRESSURE') {
    return { status: 'BLOCKED-induction-wall', note: 'no validated machinery proves ∀n claims — the induction wall stands, named (canUseProofAssistant typed false)' };
  }
  const cap = CAPABILITIES[label];
  const consulted: string[] = [];
  // table deps (pipeline-level) ∪ structural deps (derived from the registered body)
  const deps = [...new Set([...cap.deps, ...structuralDeps])];
  for (const dep of deps) {
    const reg = dep === 'div' ? ctx.divVocab : ctx.vocab;
    consulted.push(dep);
    if (!reg.getConstructLicense(dep)) return { status: 'BLOCKED-license-required', missing: dep, capability: cap.capability };
  }
  return { status: 'SELECTED', selection: { capability: cap.capability, why: cap.why, licensesConsulted: consulted } };
}

/** For fnId-carrying poses, derive the license deps from the REGISTERED body
 *  structure (those bodies were license-built; the selector must consult what
 *  the body actually uses, not what a table declares). Non-registry poses derive
 *  nothing here: posed expressions go to JUDGES, and judging is not construction. */
function structuralDepsFor(pose: LivePose, fnReg: FunctionRegistry): ('mul' | 'pow')[] {
  const p = pose as unknown as Record<string, unknown>;
  if (typeof p.fnId !== 'string') return [];
  const f = fnReg.get(p.fnId as string);
  return f ? [...opsUsedIn(f.body)] : [];
}

/** THE PUBLIC SELECTION API: pose-aware, cannot be called dep-less. Validates,
 *  classifies, derives body-structural deps, and selects — the same path
 *  solveLivePose takes, exposed for callers that want selection without solving. */
export function selectForPose(pose: LivePose, ctx: LiveMathContext): SelectorResult | { status: 'BLOCKED-oracle-leak'; rejected: string } {
  const gate = validatePose(pose);
  if (!gate.ok) return { status: 'BLOCKED-oracle-leak', rejected: gate.rejected };
  const pressure = classifyPressure(pose, ctx.fnReg);
  return selectCapability(pressure, ctx, structuralDepsFor(pose, ctx.fnReg));
}

// ── Stage 5: live solve with SEMANTIC outcomes ────────────────────────────────
export interface LiveSolveRecord {
  pressure: PressureLabel;
  capability: string;
  why: string;
  licensesConsulted: string[];
  evidence: string;                              // evidence-record identity/summary
  verifierResult: string;
  caveats: string[];
  headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE';
}
export type LiveOutcome =
  | { status: 'SOLVED-valid'; value?: string; record: LiveSolveRecord }
  | { status: 'REJECTED-invalid'; record: LiveSolveRecord }
  | { status: 'BLOCKED-unsupported-fragment'; where: string; retryAfterRestore: false }
  | { status: 'BLOCKED-license-required'; missing: string; where: string; retryAfterRestore: true }
  | { status: 'BLOCKED-search-bound'; where: string; retryAfterRestore: false }
  | { status: 'BLOCKED-induction-wall'; where: string; note: string; retryAfterRestore: false }
  | { status: 'BLOCKED-missing-evidence'; where: string; retryAfterRestore: false }
  | { status: 'BLOCKED-oracle-leak'; rejected: string }
  // A2 (2026-07-07): precise walls PRESERVED from the layers below — these
  // types already existed there; the live surface stops discarding them.
  | { status: 'BLOCKED-unrepresentable'; where: string; retryAfterRestore: false }
  | { status: 'BLOCKED-malformed-bounds'; where: string; retryAfterRestore: false }
  | { status: 'UNKNOWN-verifier'; where: string };

const NOHEAD = 'NO_HEADLINE · NO_UNQUARANTINE' as const;
const rec = (pressure: PressureLabel, sel: Selection, evidence: string, verifierResult: string, caveats: string[] = []): LiveSolveRecord =>
  ({ pressure, capability: sel.capability, why: sel.why, licensesConsulted: sel.licensesConsulted, evidence, verifierResult, caveats, headlineStatus: NOHEAD });

/** THE LIVE ENTRY POINT: pose → validate → classify → select → validated machinery
 *  → semantic outcome. Nothing here computes mathematics; everything mathematical
 *  happens inside the A→H tower behind its own gates. */
async function solveLivePoseInner(pose: LivePose, ctx: LiveMathContext): Promise<LiveOutcome> {
  const gate = validatePose(pose);
  if (!gate.ok) return { status: 'BLOCKED-oracle-leak', rejected: gate.rejected };
  const pressure = classifyPressure(pose, ctx.fnReg);   // includes the runtime shape gate (fail-closed)
  const sel = selectCapability(pressure, ctx, structuralDepsFor(pose, ctx.fnReg));
  if (sel.status === 'BLOCKED-unsupported-fragment') return { status: 'BLOCKED-unsupported-fragment', where: 'classification', retryAfterRestore: false };
  if (sel.status === 'BLOCKED-induction-wall') return { status: 'BLOCKED-induction-wall', where: 'selector', note: sel.note, retryAfterRestore: false };
  if (sel.status === 'BLOCKED-license-required') return { status: 'BLOCKED-license-required', missing: sel.missing, where: `selector(${sel.capability})`, retryAfterRestore: true };
  const s = sel.selection;

  switch (pose.kind) {
    case 'construct-function-evaluation': {
      const r = await evaluateFunction(ctx.fnReg, pose.fnId, pose.args, ctx.vocab, ctx.numJudge);
      if (r.status === 'EVALUATED') return { status: 'SOLVED-valid', value: String(r.value), record: rec(pressure, s, `evaluation of '${pose.fnId}' at [${pose.args}]`, `Z3 ground-verified=${r.z3Verified}`) };
      if (r.status === 'BLOCKED-license-required') return { status: 'BLOCKED-license-required', missing: r.missing, where: 'chunkE.evaluateFunction', retryAfterRestore: true };
      return { status: 'UNKNOWN-verifier', where: 'chunkE.evaluateFunction' };
    }
    case 'construct-slope': {
      const r = slopeFromPoints(ctx.divVocab, pose.p1, pose.p2);
      if (r.status === 'SLOPE') return { status: 'SOLVED-valid', value: `${r.m.num}/${r.m.den}`, record: rec(pressure, s, `slope from (${pose.p1.x},${pose.p1.y}),(${pose.p2.x},${pose.p2.y})`, 'exact rational (cross-mult judged on demand)') };
      if (r.status === 'REFUSED-no-license') return { status: 'BLOCKED-license-required', missing: 'div', where: 'chunkE.slopeFromPoints', retryAfterRestore: true };
      return { status: 'REJECTED-invalid', record: rec(pressure, s, 'vertical points', 'BLOCKED-zero-denominator') };
    }
    case 'construct-limit-candidate': {
      const syn = await synthesizeDifferenceQuotientWitness(ctx.fnReg, pose.fnId, ctx.vocab, ctx.builders, ctx.verifier);
      if (syn.status !== 'WITNESS') return mapBlock(syn.status, 'chunkF.qWitness', (syn as any).missing);
      const lim = differenceQuotientLimit(syn.witness);
      // A2 (2026-07-07): route through mapBlock like siblings — stop
      // flattening precise wall types to BLOCKED-missing-evidence.
      if (lim.status !== 'LIMIT') return mapBlock(lim.status, 'chunkF.differenceQuotientLimit');
      return { status: 'SOLVED-valid', value: printExpr(lim.limitExpr), record: rec(pressure, s, `q-witness identity [${syn.witness.identity.slice(0, 60)}…]`, 'Z3 ∀-identity ACCEPTED; h:=0 into q only', ['quotient never materialized']) };
    }
    case 'construct-derivative-candidate': {
      const r = await deriveViaLimit(ctx.dReg, ctx.fnReg, pose.fnId, `D_live_${pose.fnId}`, ctx.vocab, ctx.builders, ctx.verifier);
      if (r.status !== 'DERIVATIVE') return mapBlock(r.status, 'chunkG.deriveViaLimit', (r as any).missing);
      return { status: 'SOLVED-valid', value: printExpr(r.obj.body), record: rec(pressure, s, `witness-born derivative [${r.obj.witness.identity.slice(0, 60)}…]`, r.obj.witness.z3Verdict, ['DERIVATIVE_AS_LIMIT_CANDIDATE — not a differentiator']) };
    }
    case 'construct-antiderivative-candidate': {
      const r = await searchAntiderivative(ctx.fnReg, pose.fnId, ctx.vocab, ctx.builders, ctx.verifier);
      if (r.status !== 'ANTIDERIVATIVE') return mapBlock(r.status, 'chunkH.searchAntiderivative', (r as any).missing);
      return { status: 'SOLVED-valid', value: `${printExpr(r.candidate.G)}/${r.candidate.den}`, record: rec(pressure, s, `certificate [${r.candidate.certIdentity.slice(0, 60)}…]`, 'Chunk-G second-order certificate ACCEPTED', [r.candidate.convention]) };
    }
    case 'construct-definite-integral-candidate': {
      const anti = await searchAntiderivative(ctx.fnReg, pose.fnId, ctx.vocab, ctx.builders, ctx.verifier);
      if (anti.status !== 'ANTIDERIVATIVE') return mapBlock(anti.status, 'chunkH.searchAntiderivative', (anti as any).missing);
      const dINT = definiteIntegralByAntiderivative(anti.candidate, pose.a, pose.b, ctx.divVocab);
      // A2 (2026-07-07): route through mapBlock — preserves the precise
      // BLOCKED-unrepresentable (exact value beyond 2^53) instead of erasing
      // it to BLOCKED-missing-evidence.
      if (dINT.status !== 'VALUE') return mapBlock(dINT.status, 'chunkH.definiteIntegral');
      // the DOUBLE-evidence discipline: Riemann side must exist and AGREE
      const f = ctx.fnReg.get(pose.fnId)!;
      const riem = riemannIntegralCandidate(ctx.fnReg, pose.fnId, pose.a, pose.b, ctx.divVocab, ctx.sumLaws, riemannBases(f.body));
      if (riem.status !== 'INTEGRAL-CANDIDATE') return mapBlock(riem.status as string, 'chunkH.riemannIntegralCandidate');
      const agree = await ctx.ratJudge.equivalent(dINT.value, riem.candidate.value);
      if (!agree) return { status: 'REJECTED-invalid', record: rec(pressure, s, 'antiderivative and Riemann sides DISAGREE', 'cross-mult judge: not equivalent') };
      return { status: 'SOLVED-valid', value: `${dINT.value.num}/${dINT.value.den}`, record: rec(pressure, s, `DOUBLE evidence: certificate antiderivative + Riemann 1/n-fit, agreement judged`, 'both sides born + cross-mult ACCEPTED', ['INSTANCE_GATED', riem.candidate.caveat.slice(0, 80)]) };
    }
    case 'construct-ftc-evidence-candidate': {
      const anti = await searchAntiderivative(ctx.fnReg, pose.fnId, ctx.vocab, ctx.builders, ctx.verifier);
      if (anti.status !== 'ANTIDERIVATIVE') return mapBlock(anti.status, 'chunkH.searchAntiderivative', (anti as any).missing);
      const dINT = definiteIntegralByAntiderivative(anti.candidate, pose.a, pose.b, ctx.divVocab);
      const f = ctx.fnReg.get(pose.fnId)!;
      const riem = riemannIntegralCandidate(ctx.fnReg, pose.fnId, pose.a, pose.b, ctx.divVocab, ctx.sumLaws, riemannBases(f.body));
      if (dINT.status !== 'VALUE' || riem.status !== 'INTEGRAL-CANDIDATE') return { status: 'BLOCKED-missing-evidence', where: 'chunkH.ftc-evidence-sides', retryAfterRestore: false };
      const inst: FTCInstance = { description: `live FTC instance '${pose.fnId}' on [${pose.a},${pose.b}]`, riemannSide: riem.candidate.value, antiderivSide: dINT.value, agree: await ctx.ratJudge.equivalent(riem.candidate.value, dINT.value) };
      return inst.agree
        ? { status: 'SOLVED-valid', value: `${dINT.value.num}/${dINT.value.den}`, record: rec(pressure, s, `FTC_EVIDENCE_INSTANCE (one row toward the inert capstone; capstone itself needs 4+2 distinct rows)`, 'both sides born + agreement judged', ['INERT — contributes evidence, claims nothing universal']) }
        : { status: 'REJECTED-invalid', record: rec(pressure, s, 'FTC instance sides disagree', 'cross-mult: not equivalent') };
    }
    case 'evaluate-expression': {
      const substituted = substAll(pose.body, pose.param, pose.at);
      const v = evalClosed(substituted, 'signed');
      if (!v.ok) return { status: 'BLOCKED-unsupported-fragment', where: 'chunkC.evalClosed', retryAfterRestore: false };
      const verdict = await ctx.numJudge.judgeGround({ kind: 'eq', left: substituted, right: { kind: 'const', value: v.value } } as MathEquation);
      return verdict === 'valid'
        ? { status: 'SOLVED-valid', value: String(v.value), record: rec(pressure, s, `signed closure evaluation`, 'Z3 ground valid') }
        : { status: 'UNKNOWN-verifier', where: 'chunkC.judgeGround' };
    }
    case 'prove-expression-equivalence': {
      const out = await ctx.verifier.verify([], `${printExpr(pose.left)} = ${printExpr(pose.right)}`);
      return out.ok
        ? { status: 'SOLVED-valid', value: 'EQUIVALENT', record: rec(pressure, s, 'premise-free ∀-equivalence', 'Z3 NRA ACCEPTED') }
        : out.label === 'REJECTED-invalid'
          ? { status: 'REJECTED-invalid', record: rec(pressure, s, 'countermodel exists', 'Z3 REJECTED') }
          : { status: 'UNKNOWN-verifier', where: 'math0.verifier' };
    }
    case 'prove-forall-n-sum':
      return { status: 'BLOCKED-induction-wall', where: 'selector', note: 'the ∀n claim requires induction; instance-gated sum laws exist but claim nothing universal', retryAfterRestore: false };
    case 'solve-equation': {
      const problem: MathProblem = { name: 'live-pose', rung: 'live', premises: pose.premises, goal: pose.goal };
      const out = await ctx.equationDriver.solve(problem);
      const solved = out.status.startsWith('SOLVED') || out.status === 'PLUMBING-valid';
      return solved
        ? { status: 'SOLVED-valid', value: out.status, record: rec(pressure, s, 'existing Math0Discovery driver (untouched by this sprint)', out.status) }
        : { status: 'REJECTED-invalid', record: rec(pressure, s, 'existing driver outcome', out.status) };
    }
  }
}
function substAll(e: MathExpr, name: string, v: number): MathExpr {
  if (e.kind === 'var') return e.name === name ? { kind: 'const', value: v } : e;
  if (e.kind === 'const') return e;
  return { ...e, left: substAll((e as any).left, name, v), right: substAll((e as any).right, name, v) } as MathExpr;
}
function riemannBases(body: MathExpr): ('one' | 'i' | 'i2')[] {
  // structural: which sum-law dependencies the Riemann side of this body needs
  let deg = 0;
  const walk = (e: MathExpr, d: number) => {
    if (e.kind === 'var') deg = Math.max(deg, d);
    else if (e.kind === 'mul') { walk(e.left, d); walk(e.right, d); if (e.left.kind !== 'const' && e.right.kind !== 'const') deg = Math.max(deg, degOf(e)); }
    else if (e.kind === 'add' || e.kind === 'sub') { walk(e.left, d); walk(e.right, d); }
    else if (e.kind === 'pow') deg = Math.max(deg, (e.right as any).value ?? 0);
  };
  const degOf = (e: MathExpr): number => e.kind === 'var' ? 1 : e.kind === 'const' ? 0 : e.kind === 'pow' ? ((e.right as any).value ?? 0) : e.kind === 'mul' ? degOf(e.left) + degOf(e.right) : Math.max(degOf(e.left), degOf(e.right));
  walk(body, degOf(body));
  return deg >= 2 ? ['one', 'i', 'i2'] : deg === 1 ? ['one', 'i'] : ['one'];
}
function mapBlock(status: string, where: string, missing?: string): LiveOutcome {
  if (status === 'BLOCKED-license-required') return { status: 'BLOCKED-license-required', missing: missing ?? 'unspecified', where, retryAfterRestore: true };
  if (status === 'BLOCKED-search-bound') return { status: 'BLOCKED-search-bound', where, retryAfterRestore: false };
  if (status === 'BLOCKED-unsupported-fragment') return { status: 'BLOCKED-unsupported-fragment', where, retryAfterRestore: false };
  // A2 (2026-07-07): pass precise existing walls through unchanged.
  if (status === 'BLOCKED-unrepresentable') return { status: 'BLOCKED-unrepresentable', where, retryAfterRestore: false };
  if (status === 'BLOCKED-malformed-bounds') return { status: 'BLOCKED-malformed-bounds', where, retryAfterRestore: false };
  if (status === 'REFUSED-no-license') return { status: 'BLOCKED-license-required', missing: missing ?? 'div', where, retryAfterRestore: true };
  if (status === 'NO-CANDIDATE' || status === 'BLOCKED-missing-witness') return { status: 'BLOCKED-missing-evidence', where, retryAfterRestore: false };
  return { status: 'UNKNOWN-verifier', where };
}

// ── §C6-E2 passive wall ledger: OBSERVE-ONLY export wrap (zero solve effect) ──
// The inner driver is byte-identical; the wrap inspects the surfaced LiveOutcome,
// records typed walls (BLOCKED-/REFUSED-/REJECTED-), and resolves with THE SAME
// outcome reference. NO RESPONDERS: nothing reads the ledger to change a decision.
export const solveLivePose = observeWallsAsync('math0', 'live', solveLivePoseInner);
