// math0/discovery.ts — math discovery harness (Phase 1b, OI-ECN-083, path C).
//
// Demonstrates the ECN LIFECYCLE on the math substrate: try library (reuse) ->
// enumerate primitive compositions -> verify denotationally -> generalization
// test -> EUCE quality gate -> promote. Reuses the kernel's governance core
// (the real EUCEngine) and the lifecycle PATTERN; the execution substrate
// (program repr + interpreter + enumerator + denotational verifier) is math-specific.
//
// Supports DEPTH-1 intermediate discovery (subgoal): when no single technique
// closes the goal, derive a sound intermediate and compose it with a library
// technique. This is how congruence (al-jabr, R1.3) is discovered as a USEFUL
// sub-step under the downstream-payoff framing (goal does not name both endpoints).
//
// HONEST SCOPE: see math-port/PHASE1B_WIRING_FINDING.md (the orchestration +
// governance core is domain-agnostic; the execution substrate is per-domain).

import * as crypto from 'crypto';
import { EUCEngine } from '../../core/euce';
import { DeterministicRNG } from '../../DeterministicRNG';
import { Math0Verifier } from './verifier';
import { MathEquation, MathExpr, printEquation, printExpr, freeVars } from './ast';
import { ProgEq, ProgExpr, enumeratePrograms, interpretEq, progEqToString, MATH0_PRIMITIVES } from './primitives';
import { buildAlphaRenameMap, renameEq, requireInjectiveAlphaVars } from './alphaTransform';
import { analyzeGap, relevanceScore, MathGap } from './gapAnalyzer';
// OI-175 phase 2 (2026-09-26): the policy-neutral shared kernel. solve()
// consumes it for stage-3 candidate production, lazy closing and explicit
// verification; with no observer set, behaviour is LEGACY-COMPAT (same order,
// same lazy checks, same verifier call sequence, same promotion timing).
import { orderedTuples, orderedProducerStream, lazyCloserMatches, verifyEntailment, observe, KernelBudgetStop } from './kernel';
import type { KernelObserver, KernelEnforcer, OrdinaryTerminal, Producer } from './kernel';
import { ApplicabilityScope, snapshotScope, scopeAllows, scopeArity, composeScope } from './applicability';

export interface MathProblem {
  name: string;
  rung: string;
  premises: MathEquation[];
  goal: MathEquation;
}

export interface MathTechnique {
  id: string;
  program: ProgEq;
  arity: number;
  solvedCount: number;
  gen: number;
  note?: string;       // e.g. "intermediate (congruence)"
  applicability?: ApplicabilityScope;
}

export type SolveStatus =
  | 'SOLVED-reused'
  | 'SOLVED-discovered'
  | 'SOLVED-composed'   // discovered an intermediate, composed with a reused technique
  | 'PLUMBING-valid'
  | 'UNSOLVED'
  // LANE B ROUND 3 (design §10.1, P2.4): alpha overflow is a TYPED BLOCKED
  // outcome — a >16-total-variable problem can never be generalization-
  // tested, so no admission can occur; degrading it to UNSOLVED would erase
  // the refusal species.
  | 'BLOCKED-alpha-overflow-noninjective'
  // LANE B ROUND 4 (design §11.1): solve() captures its problem at its OWN
  // public entry, so an invalid problem is refused AT THE BOUNDARY with a
  // typed status — never a throw, and never ordinary UNSOLVED (which would
  // report "the search found nothing" about input that was never searched).
  | 'REFUSED-invalid-problem';

export interface Composition {
  p1: ProgEq; tupleP1: number[];   // intermediate-producer + its premise assignment
  p2: ProgEq; tupleP2: number[];   // closer (library technique) + its augmented assignment
  mIndex: number;                  // slot of the intermediate m in the augmented set
  applicabilityP1?: ApplicabilityScope;
  applicabilityP2?: ApplicabilityScope;
}

export interface SolveOutcome {
  status: SolveStatus;
  technique?: MathTechnique;
  reusedId?: string;
  enumerationSteps: number;
  note?: string;
  composition?: Composition;       // present on SOLVED-composed — enables Tier-2 compression
  /** LANE B ROUND 3: present exactly on BLOCKED-alpha-overflow-noninjective. */
  alphaOverflow?: PromotionRefusal;
  /** LANE B ROUND 4: present exactly on REFUSED-invalid-problem. */
  invalidProblem?: InvalidProblemReceipt;
  /** OI-175: terminal is observational; legacy status/search are unchanged.
   *  Only NATIVE-BOUNDED-UNSOLVED may qualify for a later continuation.
   *  Native admission refusal is distinct from mathematical search failure. */
  ordinaryTerminal?: OrdinaryTerminal;
  /** Actual per-invocation native admission refusals, in encounter order.
   *  Deep-frozen evidence, including earlier refusals if a later candidate solves.
   *  Empty on a native failure that never reached a refusing admission. */
  nativeAdmissionRefusals?: readonly NativeAdmissionRefusalRecord[];
}

// ── helpers ──────────────────────────────────────────────────────────────────
function progArity(p: ProgEq): number {
  let max = -1;
  const walk = (e: ProgExpr) => {
    if (e.op === 'inLeft' || e.op === 'inRight') max = Math.max(max, e.i);
    else if (e.op === 'arg0' || e.op === 'arg1') walk(e.of);
    else if (e.op === 'makeAdd' || e.op === 'makeSub') { walk(e.l); walk(e.r); }
    else if (e.op === 'iterate') { walk(e.base); walk(e.count); }
    // R0: without this, an extension-bearing program reports arity 0, so
    // produceOrderedTupleApplications applies it to the EMPTY tuple and it
    // silently produces nothing — the crossing would look like a search
    // failure when it is really an arity-computation gap.
    else if (e.op === 'extBinary') { walk(e.l); walk(e.r); }
  };
  walk(p.l); walk(p.r);
  return max + 1;
}

// orderedTuples: moved verbatim to ./kernel (OI-175 phase 2); imported above.

export function eqEqual(a: MathEquation, b: MathEquation): boolean {
  return printEquation(a) === printEquation(b);
}
/** EXPORTED (Unit-C round 3, 2026-07-24): the Episode-0 executor's internal
 *  candidate instrument must apply the EXACT live depth-one filter chain
 *  (trivial / premise-echo / prohibited-output), so it consumes this
 *  function rather than a duplicate. No behavior change: same body, same
 *  single production call site below. */
export function trivial(eq: MathEquation): boolean {
  return printExpr(eq.left) === printExpr(eq.right); // X = X
}

/** THE live ordered-tuple application operation (OI-153 autopsy correction,
 *  2026-07-23, Sol review): extracted as ONE shared pure helper so the
 *  Run-1 diagnostic instrument consumes the EXACT production semantics that
 *  `Math0Discovery.produce`/`libraryProduces` use — a program is applied over
 *  every ordered assignment of the supplied equations to its inputs, and the
 *  structural results are returned WITHOUT soundness judgment (soundness
 *  stays with the caller, exactly as before). `Math0Discovery.produce`
 *  delegates here verbatim; default solve OUTCOMES and ORDERING are
 *  unchanged (a behavioral claim, proven by controls and boards — the
 *  soundness conjunction is restructured for observability with identical
 *  call order and short-circuit). This is NOT a generalization authority: `rebindCrossN` remains
 *  the constant-perturbation generalization instrument and reports tried=0 on
 *  constant-free premises (the banked false-negative control pins the
 *  divergence). */
export function produceOrderedTupleApplications(prog: ProgEq, equations: MathEquation[]): MathEquation[] {
  const k = progArity(prog);
  const out: MathEquation[] = [];
  for (const tuple of orderedTuples(equations, k)) {
    const e = interpretEq(prog, tuple);
    if (e) out.push(e);
  }
  return out;
}

/** OI-153 autopsy ROUND 3 (2026-07-23, Sol stage-observability correction):
 *  OBSERVATION-ONLY trace events for solve()'s depth-one intermediate stage.
 *  Default-inert: no hook → the stage runs exactly as before. Events carry
 *  ONLY primitives (printed equations, ids, booleans) — never live objects —
 *  and a throwing hook is swallowed (observation must never alter outcomes,
 *  ordering, or results). The one structural change made for observability is
 *  splitting the short-circuit soundness conjunction into two awaited calls
 *  with identical call order and short-circuit semantics (goal soundness is
 *  invoked only when intermediate soundness held), so invocation and result
 *  are separately observable. */
export type DepthOneTraceEvent =
  | { kind: 'STAGE3-ENTERED' }
  | { kind: 'PRODUCER-SCHEDULED'; producer: string }
  | { kind: 'TUPLE-INTERPRETED'; producer: string; m: string }
  | { kind: 'FILTERS-SURVIVED'; producer: string; m: string }
  | { kind: 'CLOSER-STRUCTURAL-MATCH'; producer: string; m: string; closer: string }
  | { kind: 'INTERMEDIATE-SOUNDNESS'; producer: string; m: string; sound: boolean }
  | { kind: 'GOAL-SOUNDNESS'; producer: string; m: string; sound: boolean }
  | { kind: 'CONSUMPTION-EDGE'; producer: string; m: string; closer: string };
export type DepthOneTraceHook = (e: DepthOneTraceEvent) => void;

// ── THE SHARED BOUNDED DIRECT SEARCH (Sol phase A, 2026-07-25) ───────────────
// solve()'s stage-2 candidate construction+ordering, extracted so the live
// path and any diagnostic run THE SAME SEARCH. It previously existed only
// inside solve(), and the headroom diagnostic reimplemented it — diverging on
// enableIterate (production defaults FALSE), on arity handling (production
// makes ONE enumeratePrograms call at arity = premiseCount, not a 1..3 loop),
// and therefore on both candidate multiset and ORDER. Sol's separator
// (["x = 3"] ⊢ "((x + x) + x) = ((3 + 3) + 3)") turns that divergence into a
// hard failure: with ITERATE enabled a producer is found; production's solve()
// stays UNSOLVED.
//
// Ordering is part of the contract, not an accident: `enumerationSteps` counts
// candidates tried IN ORDER, so a reordering silently moves every recorded
// cost. Controls A2/A2b/A2c pin outcomes, order determinism, and step-for-step
// agreement with the live path.

export interface BoundedDirectSearchConfig {
  /** premise count — production passes exactly this to enumeratePrograms */
  premiseCount: number;
  maxCombos: number;
  /** production's solve() DEFAULTS THIS TO FALSE; a diagnostic that flips it
   *  is measuring a search production never runs */
  enableIterate: boolean;
  gapDirected: boolean;
  seed: number;
}

export const BOUNDED_DIRECT_SEARCH_CONTRACT = Object.freeze({
  description: 'the production stage-2 bounded direct search: enumeratePrograms(premiseCount, maxCombos, enableIterate), optionally gap-directed reordered, tried in order against the goal by structural production',
  boundFields: Object.freeze(['premiseCount', 'maxCombos', 'enableIterate', 'gapDirected', 'seed']),
  grammarVersion: MATH0_PRIMITIVES.join('|'),
  orderingIsPartOfTheContract: 'enumerationSteps counts candidates tried IN ORDER; reordering moves every recorded cost',
});

/** The ordered candidate list production tries at stage 2. */
export function boundedDirectSearchCandidates(
  premises: readonly MathEquation[], goal: MathEquation, cfg: BoundedDirectSearchConfig,
): ProgEq[] {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { activeExtensionIds } = require('./representationExtension') as typeof import('./representationExtension');
  let candidates = enumeratePrograms(cfg.premiseCount, cfg.maxCombos, cfg.enableIterate, activeExtensionIds());
  if (cfg.gapDirected) {
    const gap: MathGap = analyzeGap([...premises], goal);
    const score = (p: ProgEq): number => {
      const outs = produceOrderedTupleApplications(p, [...premises]);
      return outs.reduce((m, o) => Math.max(m, relevanceScore(o, gap)), 0);
    };
    candidates = candidates
      .map((p) => ({ p, s: score(p) }))
      .sort((a, b) => b.s - a.s)
      .map((x) => x.p);
  }
  return candidates;
}

/** Run the bounded direct search to its first structural hit. STRUCTURAL
 *  ONLY — soundness and promotion stay with the caller, exactly as stage 2
 *  keeps them. `steps` counts candidates tried in order, matching the live
 *  `enumerationSteps`. */
export function boundedDirectSearch(
  premises: readonly MathEquation[], goal: MathEquation, cfg: BoundedDirectSearchConfig,
): { found: ProgEq | null; steps: number; orderDigest: string; contract: typeof BOUNDED_DIRECT_SEARCH_CONTRACT } {
  const candidates = boundedDirectSearchCandidates(premises, goal, cfg);
  const orderDigest = crypto.createHash('sha256')
    .update(candidates.slice(0, 64).map(progEqToString).join(' ')).digest('hex');
  let steps = 0;
  for (const prog of candidates) {
    steps++;
    const produced = produceOrderedTupleApplications(prog, [...premises]);
    if (produced.some((c) => eqEqual(c, goal))) {
      return { found: prog, steps, orderDigest, contract: BOUNDED_DIRECT_SEARCH_CONTRACT };
    }
  }
  return { found: null, steps, orderDigest, contract: BOUNDED_DIRECT_SEARCH_CONTRACT };
}

// ── alpha-variant renaming (generalization test) ─────────────────────────────
// OI-146 Lane B (2026-07-16): the rename logic is EXTRACTED to the shared
// pure authority `./alphaTransform` (pool, map construction, renameExpr/
// renameEq) so the OI-146 separation proofs consume the SAME code this
// runtime runs — never a duplicate. Behavior byte-identical: same pool,
// same (idx+v+1)%16 formula, same String(v) suffix, same walks.
function alphaVariants(p: MathProblem, k: number): MathProblem[] {
  const vars = freeVars(...p.premises, p.goal);
  const out: MathProblem[] = [];
  for (let v = 0; v < k; v++) {
    const { map } = buildAlphaRenameMap(vars, v);
    out.push({
      name: `${p.name}~a${v}`, rung: p.rung,
      premises: p.premises.map(e => renameEq(e, map)),
      goal: renameEq(p.goal, map),
    });
  }
  return out;
}

/** LANE B ROUND 2 (design §9.1): the typed refusal a non-injective α-pool
 *  overflow surfaces at the admission boundary — never a fabricated zero
 *  score. ROUND 3: carried INSIDE the atomic `AdmissionOutcome` (the
 *  round-2 `getLastPromotionRefusal()` side channel is REMOVED — a mutable
 *  shared field is not an authority). */
export interface PromotionRefusal {
  refused: 'ALPHA-OVERFLOW-NONINJECTIVE';
  totalVars: number;
  bound: number;
  detail: string;
}

/** LANE B ROUND 3 (design §10.1): MathProblem snapshot refusal receipt. */
export interface InvalidProblemReceipt {
  refused: 'SNAPSHOT-NONPLAIN' | 'SNAPSHOT-MALFORMED';
  detail: string;
}

/** LANE B ROUND 4 (design §11.1 + §11.2b/A1): the OTHER admission inputs —
 *  the candidate ProgEq and the note. Kept a distinct receipt (and a distinct
 *  outcome kind) from the MathProblem's: "your program is malformed" and
 *  "your problem is malformed" are different findings and a consumer must be
 *  able to tell them apart at the KIND level, not by parsing a detail
 *  prefix. */
export interface InvalidInputReceipt {
  refused: 'PROGRAM-NONPLAIN' | 'PROGRAM-MALFORMED' | 'NOTE-INVALID' | 'APPLICABILITY-INVALID';
  detail: string;
}

/** The ACTUAL EUCE evaluation carried by a typed EUCE refusal. */
export interface EuceRefusalReceipt {
  score: number;
  threshold: number;
  explorationRescue: boolean;
  dimensions: {
    goalFit: number;
    consistency: number | null;
    stability: number | null;
    novelty: number | null;
    cost: number | null;
    verifier: number;
  };
  reasons: string[];
}

/** LANE B ROUND 3 (design §10.1): the CLOSED, ATOMIC admission result —
 *  returned by the admission operation itself, deep-frozen, per-invocation.
 *  No consumer infers a reason from null; refusal species are mechanically
 *  distinguishable. `ADMITTED` carries a deep-frozen COPY of the technique
 *  (the live library entry remains the engine's own mutable record —
 *  solvedCount accounting is engine-internal). */
export type AdmissionOutcome =
  | { kind: 'ADMITTED'; technique: MathTechnique }
  | { kind: 'REFUSED_ALPHA_OVERFLOW'; receipt: PromotionRefusal }
  | { kind: 'REFUSED_EUCE'; receipt: EuceRefusalReceipt }
  | { kind: 'REFUSED_INVALID_PROBLEM'; receipt: InvalidProblemReceipt }
  /** LANE B ROUND 4 (design §11.1 + §11.2b/A1). */
  | { kind: 'REFUSED_INVALID_INPUT'; receipt: InvalidInputReceipt };

/** Every refusal kind of the closed union — the exhaustiveness anchor for
 *  consumers (a new kind added here fails their switch at compile time). */
export const ADMISSION_REFUSAL_KINDS = [
  'REFUSED_ALPHA_OVERFLOW', 'REFUSED_EUCE', 'REFUSED_INVALID_PROBLEM', 'REFUSED_INVALID_INPUT',
] as const;

export type AdmissionRefusal = Exclude<AdmissionOutcome, { kind: 'ADMITTED' }>;

/** Director ruling A, 2026-10-04: evidence is emitted by the actual native
 *  promote result, never synthesized from a null or an EUCE score comparison.
 *  Problem is the existing frozen entry snapshot; program text and tuple
 *  copies do not expose mutable engine state. */
export type NativeAdmissionRefusalRecord = {
  problem: MathProblem;
  candidateProgram: string;
  refusal: AdmissionRefusal;
} & (
  | { site: 'stage2-goal' }
  | { site: 'stage3-intermediate'; composition: {
      producerProgram: string; closerProgram: string;
      tupleP1: number[]; tupleP2: number[]; mIndex: number; intermediate: string;
    } }
);

/** LANE B ROUND 4 (design §11.1): the ONE exhaustive naming of a refusal
 *  species, shared by every consumer that has to report one. The `never`
 *  binding in the default arm makes a newly added `AdmissionOutcome` kind a
 *  COMPILE error here rather than a silent mis-report at each call site —
 *  which is exactly how the two cost adapters kept an always-false
 *  `admitted === null` test through the whole round-3 migration while the
 *  board stayed 36/36 green (§11.3 L18a/L18b). */
export function describeAdmissionRefusal(o: AdmissionRefusal): string {
  switch (o.kind) {
    case 'REFUSED_ALPHA_OVERFLOW':
      return `${o.kind}: typed ${o.receipt.refused} — ${o.receipt.totalVars} total variables > bound ${o.receipt.bound}`;
    case 'REFUSED_EUCE':
      return `${o.kind}: EUCE score ${o.receipt.score.toFixed(3)} below threshold ${o.receipt.threshold}${o.receipt.reasons.length > 0 ? ` (${o.receipt.reasons.slice(0, 2).join('; ')})` : ''}`;
    case 'REFUSED_INVALID_PROBLEM':
      return `${o.kind}: typed ${o.receipt.refused} — ${o.receipt.detail}`;
    case 'REFUSED_INVALID_INPUT':
      return `${o.kind}: typed ${o.receipt.refused} — ${o.receipt.detail}`;
    default: {
      const exhaustive: never = o;
      return `UNKNOWN admission refusal ${String(exhaustive)}`;
    }
  }
}

// ── LANE B ROUND 3: the guarded ONE-READ problem snapshot (design §10.1) ─────
// The admission authority accepts ONLY a closed, plain, total Math0 AST:
// every property is read EXACTLY ONCE through its own-property DATA
// descriptor — an accessor property ANYWHERE is a typed SNAPSHOT-NONPLAIN
// refusal (review's getter 2→17 bypass is refused AT THE PROPERTY, never
// raced); prototypes must be plain; key sets are exact per node kind; var
// names are non-empty strings; const values are finite numbers; a node cap
// bounds hostile lazy trees. The clone is DEEP-FROZEN and is the SOLE source
// for free variables, the injectivity gate, variants, production,
// verification and scoring; caller-owned objects are never re-read after
// construction, so post-call caller mutation is causally inert by
// construction. Faults are CAUGHT and returned typed — the authority never
// throws and never continues.

const SNAPSHOT_NODE_CAP = 10_000;
const SNAPSHOT_PREMISE_CAP = 64;

/** LANE B ROUND 5 (design §12.1): TOTAL error rendering. `String(e)` inside
 *  a catch path is itself a call into caller-controlled code — a thrown VALUE
 *  whose own `toString` raises re-raised out of every capture API that
 *  claimed totality (§12.3 L23 red: admit/solve/compress all RAISED). Every
 *  step here is individually guarded; the final fallback is a constant. */
export function totalErrorText(e: unknown): string {
  try {
    if (typeof e === 'string') return e;
    if (e instanceof Error && typeof e.message === 'string') return e.message;
    return String(e);
  } catch {
    try { return Object.prototype.toString.call(e); } catch { return 'unrenderable thrown value'; }
  }
}

class SnapshotRefusal extends Error {
  constructor(public readonly refused: InvalidProblemReceipt['refused'], public readonly why: string) { super(why); }
}

function plainOf(v: unknown, what: string): Record<string, unknown> {
  if (v === null || typeof v !== 'object') throw new SnapshotRefusal('SNAPSHOT-MALFORMED', `${what} is not an object`);
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) throw new SnapshotRefusal('SNAPSHOT-NONPLAIN', `${what} has a non-plain prototype`);
  return v as Record<string, unknown>;
}

function dataProp(o: object, k: string, what: string): unknown {
  const d = Object.getOwnPropertyDescriptor(o, k);
  if (d === undefined) throw new SnapshotRefusal('SNAPSHOT-MALFORMED', `${what} is missing property '${k}'`);
  if (d.get !== undefined || d.set !== undefined) throw new SnapshotRefusal('SNAPSHOT-NONPLAIN', `${what} property '${k}' is an ACCESSOR — caller-owned equations must be plain data (closed total AST)`);
  return d.value;
}

function exactKeys(o: object, keys: readonly string[], what: string): void {
  // LANE B ROUND 5 (design §12.1): Reflect.ownKeys, not getOwnPropertyNames —
  // a symbol-keyed extra property was an unseen passenger through the closed
  // shape (§12.3 L25 red: ADMITTED). Symbol keys now refuse like any other
  // shape violation.
  const own = Reflect.ownKeys(o);
  if (own.length !== keys.length || keys.some((k) => !own.includes(k))) {
    throw new SnapshotRefusal('SNAPSHOT-MALFORMED', `${what} keys [${own.map(String).join(',').slice(0, 60)}] are not exactly [${keys.join(',')}] (closed shape)`);
  }
}

function snapExpr(v: unknown, what: string, counter: { n: number }): MathExpr {
  if (++counter.n > SNAPSHOT_NODE_CAP) throw new SnapshotRefusal('SNAPSHOT-MALFORMED', `${what}: node cap ${SNAPSHOT_NODE_CAP} exceeded`);
  const o = plainOf(v, what);
  const kind = dataProp(o, 'kind', what);
  if (kind === 'var') {
    exactKeys(o, ['kind', 'name'], what);
    const name = dataProp(o, 'name', what);
    if (typeof name !== 'string' || name.length === 0) throw new SnapshotRefusal('SNAPSHOT-MALFORMED', `${what}: var name is not a non-empty string`);
    return { kind: 'var', name };
  }
  if (kind === 'const') {
    exactKeys(o, ['kind', 'value'], what);
    const value = dataProp(o, 'value', what);
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new SnapshotRefusal('SNAPSHOT-MALFORMED', `${what}: const value is not a finite number`);
    return { kind: 'const', value };
  }
  if (kind === 'add' || kind === 'sub' || kind === 'mul' || kind === 'pow') {
    exactKeys(o, ['kind', 'left', 'right'], what);
    return { kind, left: snapExpr(dataProp(o, 'left', what), `${what}.left`, counter), right: snapExpr(dataProp(o, 'right', what), `${what}.right`, counter) } as MathExpr;
  }
  throw new SnapshotRefusal('SNAPSHOT-MALFORMED', `${what}: unknown node kind '${String(kind).slice(0, 20)}'`);
}

function snapEq(v: unknown, what: string, counter: { n: number }): MathEquation {
  const o = plainOf(v, what);
  const kind = dataProp(o, 'kind', what);
  if (kind !== 'eq') throw new SnapshotRefusal('SNAPSHOT-MALFORMED', `${what}: equation kind is '${String(kind).slice(0, 20)}', not 'eq'`);
  exactKeys(o, ['kind', 'left', 'right'], what);
  return { kind: 'eq', left: snapExpr(dataProp(o, 'left', what), `${what}.left`, counter), right: snapExpr(dataProp(o, 'right', what), `${what}.right`, counter) };
}

function freezeDeep(v: unknown): void {
  if (v === null || typeof v !== 'object') return;
  for (const k of Object.getOwnPropertyNames(v)) {
    const d = Object.getOwnPropertyDescriptor(v, k);
    if (d !== undefined && d.get === undefined && d.set === undefined) freezeDeep((v as Record<string, unknown>)[k]);
  }
  Object.freeze(v);
}

/** ONE guarded read of the complete MathProblem (design §10.1). Total: every
 *  fault returns a typed refusal receipt — never a throw, never a continue. */
export function snapshotMathProblem(problem: unknown): { ok: true; snapshot: MathProblem } | { ok: false; receipt: InvalidProblemReceipt } {
  try {
    const o = plainOf(problem, 'problem');
    exactKeys(o, ['name', 'rung', 'premises', 'goal'], 'problem');
    const name = dataProp(o, 'name', 'problem');
    const rung = dataProp(o, 'rung', 'problem');
    if (typeof name !== 'string' || typeof rung !== 'string') throw new SnapshotRefusal('SNAPSHOT-MALFORMED', 'problem name/rung must be strings');
    const premisesRaw = dataProp(o, 'premises', 'problem');
    if (!Array.isArray(premisesRaw)) throw new SnapshotRefusal('SNAPSHOT-MALFORMED', 'problem.premises is not an array');
    // LANE B ROUND 4 (design §11.1): the length is read EXACTLY ONCE and the
    // captured value governs the loop. Round 3 read `premisesRaw.length` at
    // the cap check and AGAIN in the loop condition, so a Proxy answering 1
    // then 65 put 65 premises past the 64-premise cap (§11.3 L19a red:
    // lengthReads=67, readsPastZero=64). The dense SHAPE is validated too —
    // own property names must be exactly the indices 0..len-1 plus 'length' —
    // so a length that disagrees with the actual key set is refused rather
    // than trusted. `Reflect.ownKeys` (ROUND 5: symbols refuse too) reads
    // keys, never values, so an element accessor cannot fire during the
    // shape check.
    const lenRaw: unknown = (premisesRaw as unknown as Record<string, unknown>).length;
    if (typeof lenRaw !== 'number' || !Number.isSafeInteger(lenRaw) || lenRaw < 0) {
      throw new SnapshotRefusal('SNAPSHOT-MALFORMED', `problem.premises length is not a safe non-negative integer (${String(lenRaw).slice(0, 20)})`);
    }
    const len = lenRaw;
    if (len > SNAPSHOT_PREMISE_CAP) throw new SnapshotRefusal('SNAPSHOT-MALFORMED', `problem.premises length ${len} exceeds the ${SNAPSHOT_PREMISE_CAP}-premise snapshot cap`);
    const ownNames = Reflect.ownKeys(premisesRaw);   // ROUND 5: symbol keys refuse too
    const expectedNames = new Set<string>(['length']);
    for (let i = 0; i < len; i++) expectedNames.add(String(i));
    if (ownNames.length !== expectedNames.size || ownNames.some((n) => typeof n !== 'string' || !expectedNames.has(n))) {
      throw new SnapshotRefusal('SNAPSHOT-MALFORMED', `problem.premises is not a dense array of exactly ${len} element(s) — own keys [${ownNames.map(String).join(',').slice(0, 60)}] disagree with the captured length`);
    }
    const counter = { n: 0 };
    const premises: MathEquation[] = [];
    for (let i = 0; i < len; i++) {                       // the CAPTURED length governs
      premises.push(snapEq(dataProp(premisesRaw, String(i), 'problem.premises'), `premises[${i}]`, counter));
    }
    const goal = snapEq(dataProp(o, 'goal', 'problem'), 'goal', counter);
    const snapshot: MathProblem = { name, rung, premises, goal };
    freezeDeep(snapshot);
    return { ok: true, snapshot };
  } catch (e) {
    if (e instanceof SnapshotRefusal) return { ok: false, receipt: Object.freeze({ refused: e.refused, detail: e.why }) };
    return { ok: false, receipt: Object.freeze({ refused: 'SNAPSHOT-MALFORMED' as const, detail: `snapshot fault: ${totalErrorText(e).slice(0, 120)}` }) };
  }
}

/** Deep-freeze an admission outcome (result + nested receipt/technique). */
function frozenOutcome(o: AdmissionOutcome): AdmissionOutcome {
  freezeDeep(o);
  return o;
}

// ── LANE B ROUND 4: the guarded ONE-READ ProgEq capture (design §11.1) ───────
// Round 3 snapshotted the PROBLEM and left the candidate PROGRAM entirely
// unguarded: `promote()` stored `program: prog` — the LIVE caller object — so
// the library followed post-return mutation (§11.3 L16a: sharesCallerIdentity
// = true), a mutation inside the async window reached SCORING (L16b: gen
// 0.167 against an unmutated reference of 1.0, ADMITTED while STORING a
// program it never scored), a cyclic program blew the stack out of the public
// API (L16d), and eight malformed shapes were ADMITTED (L16e) — including a
// non-`makeEq` root and an ITERATE combiner of 'mul', which `interpretExpr`
// silently executes as SUB.
//
// The capture accepts ONLY a closed, plain ProgEq: exact keys per op, safe
// non-negative integer indices, bounded depth and node count, and a
// PATH-BASED cycle refusal. The path check (add on enter, remove on exit) is
// load-bearing and deliberate: `exprPool()` REUSES leaf objects across the
// pool, so the engine's own enumerated programs are legitimate DAGs with
// shared nodes — a visited-set check would refuse the real search's
// candidates as "cyclic".

const PROG_NODE_CAP = 2_000;
const PROG_DEPTH_CAP = 64;
const PROG_INDEX_CAP = SNAPSHOT_PREMISE_CAP;   // an input index can only address a premise

class InputRefusal extends Error {
  constructor(public readonly refused: InvalidInputReceipt['refused'], public readonly why: string) { super(why); }
}

function progPlainOf(v: unknown, what: string): Record<string, unknown> {
  if (v === null || typeof v !== 'object') throw new InputRefusal('PROGRAM-MALFORMED', `${what} is not an object`);
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) throw new InputRefusal('PROGRAM-NONPLAIN', `${what} has a non-plain prototype`);
  return v as Record<string, unknown>;
}

function progDataProp(o: object, k: string, what: string): unknown {
  const d = Object.getOwnPropertyDescriptor(o, k);
  if (d === undefined) throw new InputRefusal('PROGRAM-MALFORMED', `${what} is missing property '${k}'`);
  if (d.get !== undefined || d.set !== undefined) throw new InputRefusal('PROGRAM-NONPLAIN', `${what} property '${k}' is an ACCESSOR — a candidate program must be plain data (one read, no re-entry)`);
  return d.value;
}

function progExactKeys(o: object, keys: readonly string[], what: string): void {
  // ROUND 5 (design §12.1): Reflect.ownKeys — symbol keys refuse (§12.3 L25).
  const own = Reflect.ownKeys(o);
  if (own.length !== keys.length || keys.some((k) => !own.includes(k))) {
    throw new InputRefusal('PROGRAM-MALFORMED', `${what} keys [${own.map(String).join(',').slice(0, 60)}] are not exactly [${keys.join(',')}] (closed shape)`);
  }
}

function progIndex(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 || v > PROG_INDEX_CAP) {
    throw new InputRefusal('PROGRAM-MALFORMED', `${what}: input index must be a safe integer in 0..${PROG_INDEX_CAP} (got ${String(v).slice(0, 20)})`);
  }
  return v;
}

function snapProgExpr(v: unknown, what: string, ctx: { n: number; path: WeakSet<object> }, depth: number): ProgExpr {
  if (++ctx.n > PROG_NODE_CAP) throw new InputRefusal('PROGRAM-MALFORMED', `${what}: node cap ${PROG_NODE_CAP} exceeded`);
  if (depth > PROG_DEPTH_CAP) throw new InputRefusal('PROGRAM-MALFORMED', `${what}: depth cap ${PROG_DEPTH_CAP} exceeded`);
  const o = progPlainOf(v, what);
  if (ctx.path.has(o)) throw new InputRefusal('PROGRAM-MALFORMED', `${what}: cyclic program structure — a node is reachable from itself`);
  ctx.path.add(o);
  try {
    const op = progDataProp(o, 'op', what);
    if (op === 'inLeft' || op === 'inRight') {
      progExactKeys(o, ['op', 'i'], what);
      return { op, i: progIndex(progDataProp(o, 'i', what), what) };
    }
    if (op === 'arg0' || op === 'arg1') {
      progExactKeys(o, ['op', 'of'], what);
      return { op, of: snapProgExpr(progDataProp(o, 'of', what), `${what}.of`, ctx, depth + 1) };
    }
    if (op === 'makeAdd' || op === 'makeSub') {
      progExactKeys(o, ['op', 'l', 'r'], what);
      return {
        op,
        l: snapProgExpr(progDataProp(o, 'l', what), `${what}.l`, ctx, depth + 1),
        r: snapProgExpr(progDataProp(o, 'r', what), `${what}.r`, ctx, depth + 1),
      };
    }
    if (op === 'iterate') {
      progExactKeys(o, ['op', 'combiner', 'base', 'count'], what);
      const combiner = progDataProp(o, 'combiner', what);
      // NOT an else-branch: `interpretExpr` folds `combiner === 'add' ? Add : Sub`,
      // so an unrecognized combiner would execute as SUB under a name the
      // grammar never defined (§11.3 L16e bad-iterate-combiner=ADMITTED).
      if (combiner !== 'add' && combiner !== 'sub') {
        throw new InputRefusal('PROGRAM-MALFORMED', `${what}: ITERATE combiner is '${String(combiner).slice(0, 20)}', not 'add' or 'sub'`);
      }
      return {
        op: 'iterate', combiner,
        base: snapProgExpr(progDataProp(o, 'base', what), `${what}.base`, ctx, depth + 1),
        count: snapProgExpr(progDataProp(o, 'count', what), `${what}.count`, ctx, depth + 1),
      };
    }
    if (op === 'extBinary') {
      // R0 (2026-07-25): a REPRESENTATION EXTENSION node. The capture
      // whitelist is the layer that actually enforces governance — it refused
      // this op outright until now, which is correct behaviour for an
      // UNKNOWN operator. A JUDGED, ADMITTED extension is no longer unknown,
      // so it is admitted here — but FAIL-CLOSED: an extBinary naming an
      // extension that is not ACTIVE is still refused, so a candidate cannot
      // smuggle in an operator that no judge ever accepted. Since R0.5 the
      // only way to be active is a session receipt (or a scoped trial), so
      // this check now means "admitted through the governed path", not merely
      // "someone called a public registrar".
      progExactKeys(o, ['op', 'extId', 'l', 'r'], what);
      const extId = progDataProp(o, 'extId', what);
      if (typeof extId !== 'string' || extId.length === 0) {
        throw new InputRefusal('PROGRAM-MALFORMED', `${what}: extBinary extId is absent or not a non-empty string`);
      }
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { activeExtensionFamily } = require('./representationExtension') as typeof import('./representationExtension');
      if (activeExtensionFamily(extId) === undefined) {
        throw new InputRefusal('PROGRAM-MALFORMED', `${what}: extBinary names UNADMITTED extension '${extId.slice(0, 24)}' — an unjudged operator can never enter capture`);
      }
      return {
        op: 'extBinary', extId,
        l: snapProgExpr(progDataProp(o, 'l', what), `${what}.l`, ctx, depth + 1),
        r: snapProgExpr(progDataProp(o, 'r', what), `${what}.r`, ctx, depth + 1),
      };
    }
    throw new InputRefusal('PROGRAM-MALFORMED', `${what}: unknown op '${String(op).slice(0, 20)}'`);
  } finally {
    ctx.path.delete(o);                                  // path-scoped, not visited-scoped: shared leaves are legal DAG nodes
  }
}

/** ONE guarded read of the complete candidate program (design §11.1). Total:
 *  every fault returns a typed receipt — never a throw, never a continue. The
 *  returned snapshot is deep-frozen and ENGINE-OWNED. */
export function snapshotProgEq(prog: unknown): { ok: true; snapshot: ProgEq } | { ok: false; receipt: InvalidInputReceipt } {
  try {
    const o = progPlainOf(prog, 'program');
    progExactKeys(o, ['op', 'l', 'r'], 'program');
    const op = progDataProp(o, 'op', 'program');
    if (op !== 'makeEq') throw new InputRefusal('PROGRAM-MALFORMED', `program: root op is '${String(op).slice(0, 20)}', not 'makeEq'`);
    const ctx = { n: 0, path: new WeakSet<object>() };
    ctx.path.add(o);
    const snapshot: ProgEq = {
      op: 'makeEq',
      l: snapProgExpr(progDataProp(o, 'l', 'program'), 'program.l', ctx, 1),
      r: snapProgExpr(progDataProp(o, 'r', 'program'), 'program.r', ctx, 1),
    };
    freezeDeep(snapshot);
    return { ok: true, snapshot };
  } catch (e) {
    if (e instanceof InputRefusal) return { ok: false, receipt: Object.freeze({ refused: e.refused, detail: e.why }) };
    return { ok: false, receipt: Object.freeze({ refused: 'PROGRAM-MALFORMED' as const, detail: `program capture fault: ${totalErrorText(e).slice(0, 120)}` }) };
  }
}

/** The note is validated and COPIED before any evaluation or state change
 *  (design §11.1). Round 3 never checked it, so a note object's `toJSON`
 *  executed inside the returned copy's JSON round-trip AFTER `library.push` —
 *  the library mutated, no result was returned, and the exception escaped the
 *  public API (§11.3 L19b: THREW / lib:1). A string is an immutable value, so
 *  accepting only `string | undefined` IS the copy. */
function captureNote(note: unknown): { ok: true; note: string | undefined } | { ok: false; receipt: InvalidInputReceipt } {
  if (note === undefined) return { ok: true, note: undefined };
  if (typeof note !== 'string') {
    return { ok: false, receipt: Object.freeze({ refused: 'NOTE-INVALID' as const, detail: `note must be a string or undefined (got ${note === null ? 'null' : typeof note})` }) };
  }
  return { ok: true, note };
}

function snapTuple(v: unknown, what: string): number[] {
  if (!Array.isArray(v)) throw new InputRefusal('PROGRAM-MALFORMED', `${what} is not an array`);
  const lenRaw: unknown = (v as unknown as Record<string, unknown>).length;   // read ONCE
  if (typeof lenRaw !== 'number' || !Number.isSafeInteger(lenRaw) || lenRaw < 0 || lenRaw > PROG_INDEX_CAP + 1) {
    throw new InputRefusal('PROGRAM-MALFORMED', `${what}: length is not a safe integer in 0..${PROG_INDEX_CAP + 1}`);
  }
  const len = lenRaw;
  const ownNames = Reflect.ownKeys(v);   // ROUND 5: symbol keys refuse too
  const expected = new Set<string>(['length']);
  for (let i = 0; i < len; i++) expected.add(String(i));
  if (ownNames.length !== expected.size || ownNames.some((n) => typeof n !== 'string' || !expected.has(n))) {
    throw new InputRefusal('PROGRAM-MALFORMED', `${what} is not a dense array of exactly ${len} element(s)`);
  }
  const out: number[] = [];
  for (let i = 0; i < len; i++) out.push(progIndex(progDataProp(v, String(i), what), `${what}[${i}]`));
  return out;
}

/** ONE guarded read of a Composition at compress()'s public entry (design
 *  §11.1): both programs through `snapshotProgEq`, tuples as dense safe-integer
 *  arrays, mIndex a safe integer. Total. */
export function snapshotComposition(c: unknown): { ok: true; snapshot: Composition } | { ok: false; receipt: InvalidInputReceipt } {
  try {
    const o = progPlainOf(c, 'composition');
    const scopeKeys = ['applicabilityP1', 'applicabilityP2'].filter(k => Object.prototype.hasOwnProperty.call(o, k));
    progExactKeys(o, ['p1', 'tupleP1', 'p2', 'tupleP2', 'mIndex', ...scopeKeys], 'composition');
    const p1 = snapshotProgEq(progDataProp(o, 'p1', 'composition'));
    if (!p1.ok) throw new InputRefusal(p1.receipt.refused, `composition.p1: ${p1.receipt.detail}`);
    const p2 = snapshotProgEq(progDataProp(o, 'p2', 'composition'));
    if (!p2.ok) throw new InputRefusal(p2.receipt.refused, `composition.p2: ${p2.receipt.detail}`);
    const snapshot: Composition = {
      p1: p1.snapshot,
      tupleP1: snapTuple(progDataProp(o, 'tupleP1', 'composition'), 'composition.tupleP1'),
      p2: p2.snapshot,
      tupleP2: snapTuple(progDataProp(o, 'tupleP2', 'composition'), 'composition.tupleP2'),
      mIndex: progIndex(progDataProp(o, 'mIndex', 'composition'), 'composition.mIndex'),
    };
    for (const k of scopeKeys) (snapshot as any)[k] = snapshotScope(progDataProp(o, k, 'composition'), snapshotProgEq);
    freezeDeep(snapshot);
    return { ok: true, snapshot };
  } catch (e) {
    if (e instanceof InputRefusal) return { ok: false, receipt: Object.freeze({ refused: e.refused, detail: e.why }) };
    return { ok: false, receipt: Object.freeze({ refused: 'PROGRAM-MALFORMED' as const, detail: `composition capture fault: ${totalErrorText(e).slice(0, 120)}` }) };
  }
}

export class Math0Discovery {
  readonly library: MathTechnique[] = [];
  private verifier = new Math0Verifier();
  private rng: DeterministicRNG;
  private euce: EUCEngine;
  private idCounter = 0;
  // QA-094: seed the math0 EUCE so its 15% exploration-rescue is deterministic.
  // (Previously the engine was constructed with no rngNext, so its `rngNext ?? Math.random`
  //  fallback fired → non-deterministic promotion → library composition diverged
  //  run-to-run.) `seed` defaults, so existing callers like `new Math0Discovery(20000)`
  //  are unaffected.
  // GOLD-HUNT EVALUATION INSTRUMENTATION (2026-07-12, additive): an optional
  // INJECTED verifier so paired cost runs can count Z3 checks through a
  // delegating wrapper. Omitted → identical behavior to before (fresh
  // Math0Verifier). No search/judging semantics change.
  /** retained so the shared bounded-direct-search contract can bind it */
  private readonly searchSeed: number;
  /** SOL PHASE-B ROUND 2 (2026-07-25): REAL executor-owned deactivation.
   *  A revoked technique must be genuinely unselectable, not merely
   *  relabelled by a caller — the previous session-level "revoke" left the
   *  technique installed and firing while reporting macroFired:false.
   *  Every SELECTION path (direct reuse, stage-3 producers, stage-3 closers)
   *  consults activeLibrary(); deactivated ids are absent from all of them. */
  private readonly deactivatedTechniqueIds = new Set<string>();
  /** OI-175 phase 2: OBSERVATION-ONLY kernel observer (A2.1 V/E points,
   *  A3 capture, terminal). Undefined = LEGACY-COMPAT; nothing is computed. */
  private kernelObserver: KernelObserver | undefined = undefined;
  /** set during one solve(): did any verifier call come back undecided? */
  private undecidedSeen = false;
  setKernelObserver(o: KernelObserver | undefined): void { this.kernelObserver = o; }
  constructor(private maxCombos = 4000, private gapDirected = true, seed = 0x6d617468 /* "math" */, verifier?: Math0Verifier, private readonly enforcer?: KernelEnforcer) {
    this.searchSeed = seed;
    this.rng = new DeterministicRNG(seed);
    this.euce = new EUCEngine({}, () => this.rng.next());
    if (verifier) this.verifier = verifier;
  }

  /** GOLD-HUNT EVALUATION ENTRY (2026-07-12, additive; ROUND 3 typed): admit
   *  an EXTERNALLY supplied technique through the SAME gates a discovered
   *  technique passes — this method only DELEGATES to the private promote()
   *  (input capture + generalization test + EUCE quality gate). Returns the
   *  CLOSED ATOMIC `AdmissionOutcome` (design §10.1/§11.1): deep-frozen
   *  result + receipt per invocation; refusal species are mechanically
   *  distinguishable and never inferred from null. Every input — program,
   *  problem, note — is captured before any evaluation, so nothing the
   *  caller retains can influence the outcome after this call begins.
   *
   *  REACHABILITY — the TRUE contract (LANE B ROUND 4, design §11.1; the
   *  round-3 claim "No other external path into the library exists" is
   *  WITHDRAWN as overbroad and is NOT restated here). `library` is a public
   *  array on this instance: any holder of the instance can push, splice, or
   *  reorder it, and the evaluator's local revocation arm DELIBERATELY
   *  splices it. What this method guarantees is narrower and true: it is the
   *  only ADMISSION — the only path that scores a candidate and installs it
   *  as a governed technique. It does not and cannot prevent direct array
   *  mutation, and no code here should be read as enforcing that. Governed
   *  hardening item OI-ECN-152 tracks encapsulating the library behind an
   *  explicit removal capability plus read-only snapshots; until it is ruled,
   *  direct `library.push` remains forbidden by CONVENTION, not by the API.
   *
   *  ROUND 5 (design §12.1, recorded assumption): admission TRANSACTIONALITY
   *  likewise assumes the caller has not externally frozen or replaced the
   *  public `library` array — a frozen library makes the final `push` raise
   *  AFTER the outcome is constructed. Making that impossible is the same
   *  OI-ECN-152 encapsulation, deliberately not expanded inside this lane. */
  async admitExternalTechnique(prog: ProgEq, gatingProblem: MathProblem, note = 'externally admitted via the normal promote gates', applicability?: ApplicabilityScope): Promise<AdmissionOutcome> {
    return this.promote(prog, gatingProblem, 0, Date.now(), note, applicability);
  }

  /** premises (denotationally) entail `eq`? */
  private async sound(premises: MathEquation[], eq: MathEquation, site: 'reuse' | 'stage2-goal' | 'intermediate' | 'goal' | 'admission' = 'admission'): Promise<boolean> {
    // OI-175 phase 2: ONE verifier entry (kernel.verifyEntailment). Same
    // boolean as before (`ok && decider === 'z3'`); V observed before the
    // call; an undecided result is recorded for the terminal disposition.
    const r = await verifyEntailment(this.verifier, premises, eq, site, this.kernelObserver, this.enforcer);
    if (r.undecided) this.undecidedSeen = true;
    return r.sound;
  }

  /** Apply a program over every ordered assignment of `equations` to its inputs;
   *  return the produced equations (structural, no soundness check yet).
   *  OI-153 autopsy correction (2026-07-23, Sol review): delegates VERBATIM to
   *  the one shared pure helper so the diagnostic instrument consumes the
   *  exact live application semantics — instrumentation refactoring only;
   *  default solve OUTCOMES and ORDERING are unchanged (behavioral claim,
   *  proven by controls and boards). */
  private produce(prog: ProgEq, equations: MathEquation[]): MathEquation[] {
    return produceOrderedTupleApplications(prog, equations);
  }

  private scopedProduce(prog: ProgEq, equations: MathEquation[], applicability?: ApplicabilityScope): MathEquation[] {
    if (!applicability) return this.produce(prog, equations);
    const out: MathEquation[] = [];
    for (const tuple of orderedTuples(equations, Math.max(progArity(prog), scopeArity(applicability)))) {
      if (!scopeAllows(applicability, tuple, this.enforcer?.beforeScope ? () => this.enforcer!.beforeScope!() : undefined)) continue;
      const eq = interpretEq(prog, tuple); if (eq) out.push(eq);
    }
    return out;
  }

  /** Can a LIBRARY technique produce `goal` from `equations` (structural), soundly?
   *  Returns the technique id that did it, or null. */
  private async libraryProduces(equations: MathEquation[], goal: MathEquation, contextPremises: MathEquation[]): Promise<string | null> {
    for (const t of this.activeLibrary()) {
      for (const cand of this.scopedProduce(t.program, equations, t.applicability)) {
        if (eqEqual(cand, goal) && await this.sound(contextPremises, goal, 'reuse')) {
          t.solvedCount++;
          return t.id;
        }
      }
    }
    return null;
  }

  /** Generalization: fraction of alpha-variants where `prog` produces a sound, nontrivial
   *  equation that is NOT a mere echo of a premise. QA-091: counting ANY sound non-trivial
   *  output let a premise-echo program score ~1.0 and inflate the EUCE quality gate;
   *  rejecting premise-echoes (`!v.premises.some(p => eqEqual(p, m))`) removes that inflation.
   *  We deliberately do NOT require `m === goal`: R1.3 (al-jabr congruence) is discovered as a
   *  sound *non-goal* intermediate that composes downstream, so a strict goal-requirement would
   *  score it 0 and de-promote it (breaks R1.3 + Tier-2 compression). (Solve + reuse are
   *  Z3-gated, so this is measurement integrity, not a soundness hole.) */
  private async generalization(prog: ProgEq, problem: MathProblem, k = 6, applicability?: ApplicabilityScope): Promise<number | PromotionRefusal> {
    // LANE B ROUND 2 (design §9.1): the shared injectivity gate runs FIRST —
    // before any variant construction, produce() work, or verifier call. The
    // round-1 code destructured `{ map }` and ignored the builder's
    // `injective` report, so >16-total-variable problems were scored on
    // collapsed variants (§9.4 red log: technique ADMITTED, 6 verifier
    // calls). On refusal the typed record propagates to promote(); no
    // fabricated score exists on this path. Injective ≤16-variable problems
    // pay exactly six extra map-builds and are otherwise byte-identical.
    const gate = requireInjectiveAlphaVars(freeVars(...problem.premises, problem.goal));
    if (!gate.ok) {
      return { refused: gate.refusal, totalVars: gate.totalVars, bound: gate.bound, detail: gate.detail };
    }
    const variants = alphaVariants(problem, k);
    let pass = 0;
    for (const v of variants) {
      let ok = false;
      for (const m of this.scopedProduce(prog, v.premises, applicability)) {
        if (!v.premises.some(p => eqEqual(p, m)) && !trivial(m) && await this.sound(v.premises, m)) { ok = true; break; }
      }
      if (ok) pass++;
    }
    return variants.length ? pass / variants.length : 0;
  }

  private async promote(prog: unknown, problem: unknown, steps: number, t0: number, note?: unknown, scopeInput?: unknown): Promise<AdmissionOutcome> {
    // LANE B ROUND 3 (design §10.1): ONE guarded snapshot at the single
    // admission chokepoint every external admission and solve-internal
    // promotion flows through. Everything downstream — free variables, the
    // injectivity gate, variants, production, verification, scoring — reads
    // the frozen snapshot EXCLUSIVELY; caller-owned objects are never
    // re-read after this line.
    //
    // LANE B ROUND 4 (design §11.1): ALL THREE inputs are validated and
    // captured HERE, BEFORE any evaluation or state change — note first (it
    // is the cheapest and the round-3 tree let a hostile one execute AFTER
    // library.push), then the program, then the problem. Round 3 captured
    // only the problem. The captures are idempotent on already-frozen
    // snapshots, so solve()/compress() re-entering with their own boundary
    // captures costs a plain re-clone and nothing else.
    const noteCap = captureNote(note);
    if (!noteCap.ok) return frozenOutcome({ kind: 'REFUSED_INVALID_INPUT', receipt: noteCap.receipt });
    const progCap = snapshotProgEq(prog);
    if (!progCap.ok) return frozenOutcome({ kind: 'REFUSED_INVALID_INPUT', receipt: progCap.receipt });
    const program = progCap.snapshot;                    // engine-owned, deep-frozen
    const snap = snapshotMathProblem(problem);
    if (!snap.ok) return frozenOutcome({ kind: 'REFUSED_INVALID_PROBLEM', receipt: snap.receipt });
    let applicability: ApplicabilityScope | undefined;
    if (scopeInput !== undefined) {
      try { applicability = snapshotScope(scopeInput, snapshotProgEq); }
      catch (error) { return frozenOutcome({ kind: 'REFUSED_INVALID_INPUT', receipt: { refused: 'APPLICABILITY-INVALID', detail: totalErrorText(error).slice(0, 200) } }); }
    }
    const gen = await this.generalization(program, snap.snapshot, 6, applicability);
    if (typeof gen !== 'number') {
      // Typed refusal at the admission boundary (design §9.1/§10.1): the
      // candidate is REFUSED — EUCE is never consulted, no score is
      // fabricated, and no non-injective variant reached production,
      // verification, or scoring.
      return frozenOutcome({ kind: 'REFUSED_ALPHA_OVERFLOW', receipt: gen });
    }
    const res = this.euce.evaluate({
      generalizationScore: gen, verifierConfidence: 1.0, contradictionEntropy: 0,
      // QA-094: timeMs is fixed to 0 (was `Date.now() - t0`) so wall-clock cannot influence math0
      // promotion scoring — deterministic by construction. (`t0` is left threaded but unused here.)
      noveltyImpact: 1.0, cost: { enumerationSteps: steps, timeMs: 0 }, librarySize: this.library.length,
    });
    if (!res.allow) {
      // ROUND 3 (P2): the ACTUAL EUCE evaluation rides the typed refusal —
      // mechanically distinguishable from an alpha overflow, never a bare null.
      return frozenOutcome({
        kind: 'REFUSED_EUCE',
        receipt: {
          score: res.score,
          threshold: this.euce.getConfig().promotionThreshold,
          explorationRescue: res.explorationRescue,
          dimensions: { ...res.dimensions },
          reasons: res.reasons.slice(),
        },
      });
    }
    // LANE B ROUND 4 (design §11.1) — TRANSACTIONAL COMPLETION. The library
    // entry and the immutable returned result are BOTH fully constructed
    // BEFORE `library.push`, and the two SHARE the one engine-owned frozen
    // program. Round 3 pushed first and then built the returned copy via
    // `JSON.parse(JSON.stringify(tech))`, so a note's `toJSON` executed AFTER
    // the mutation and threw the result away with it (§11.3 L19b). There is
    // no serialization on this path at all now: no caller-supplied callback
    // can run between the push and the return, because nothing runs there.
    const tech: MathTechnique = { id: `MATH_TECH_${++this.idCounter}`, program, arity: progArity(program), solvedCount: 1, gen, note: noteCap.note };
    if (applicability) { tech.applicability = applicability; tech.arity = Math.max(tech.arity, scopeArity(applicability)); }
    const outcome = frozenOutcome({
      kind: 'ADMITTED',
      technique: { id: tech.id, program, arity: tech.arity, solvedCount: tech.solvedCount, gen: tech.gen, note: tech.note, ...(applicability ? { applicability } : {}) },
    });
    this.library.push(tech);                             // the ONLY state change, and it is last
    return outcome;
  }

  /** The library AS THE SELECTOR SEES IT. Deactivated techniques are absent. */
  private activeLibrary(): MathTechnique[] {
    return this.deactivatedTechniqueIds.size === 0
      ? this.library
      : this.library.filter((t) => !this.deactivatedTechniqueIds.has(t.id));
  }

  /** EXECUTOR-OWNED ACTIVATION HANDLE control surface. Deactivation removes
   *  the technique from every selection path; reactivation restores THE SAME
   *  immutable entry. Returns false when the id is unknown. */
  deactivateTechnique(techniqueId: string): boolean {
    if (!this.library.some((t) => t.id === techniqueId)) return false;
    this.deactivatedTechniqueIds.add(techniqueId);
    return true;
  }
  reactivateTechnique(techniqueId: string): boolean {
    if (!this.library.some((t) => t.id === techniqueId)) return false;
    this.deactivatedTechniqueIds.delete(techniqueId);
    return true;
  }
  isTechniqueActive(techniqueId: string): boolean {
    return this.library.some((t) => t.id === techniqueId) && !this.deactivatedTechniqueIds.has(techniqueId);
  }
  /** Configuration binding for the opt-in scope-aware persistence format. */
  scopedPersistenceConfig(): Readonly<{seed:number;maxCombos:number;gapDirected:boolean}> {
    return Object.freeze({seed:this.searchSeed,maxCombos:this.maxCombos,gapDirected:this.gapDirected});
  }
  /** PROOF SURFACE: is a canonical program present in the ACTIVE lookup path? */
  activeLibraryHasProgram(canonicalProgram: string): boolean {
    return this.activeLibrary().some((t) => progEqToString(t.program) === canonicalProgram);
  }
  /** read-only view of the active selection path (ids + canonical programs) */
  activeLibraryView(): ReadonlyArray<{ id: string; canonicalProgram: string; applicability?: ApplicabilityScope }> {
    return Object.freeze(this.activeLibrary().map((t) => ({ id: t.id, canonicalProgram: progEqToString(t.program), ...(t.applicability ? { applicability: t.applicability } : {}) })));
  }

  /** WHY inversion was or was not used on the last stage-2 attempt. Never
   *  silent: an inverter that broke must be distinguishable from one that had
   *  nothing to propose. (R0.5 Phase 4.) */
  inversionObservation: { used: boolean; reason: 'PROPOSED' | 'NO-INVERSE-ROUTE' | 'NOT-ATTEMPTED-NO-SCHEMA' | 'TYPED-INVERTER-REFUSAL' | 'UNEXPECTED-INVERTER-FAULT'; detail: string } =
    { used: false, reason: 'NOT-ATTEMPTED-NO-SCHEMA', detail: 'no representation schema admitted' };

  async solve(problem: MathProblem, opts?: { banIntermediate?: (m: MathEquation) => boolean; enableIterate?: boolean; depthOneTrace?: DepthOneTraceHook }): Promise<SolveOutcome> {
    // OI-175 phase 2 (v1.5-A A2.1): the ordinary invocation is the unchanged
    // body below (solveInner); this wrapper only derives the terminal
    // disposition and reports it to the observer. A thrown error is
    // EXECUTION-ERROR and is rethrown unchanged.
    this.undecidedSeen = false;
    const nativeAdmissionRefusals: NativeAdmissionRefusalRecord[] = [];
    let out: SolveOutcome;
    try { out = await this.solveInner(problem, nativeAdmissionRefusals, opts); }
    catch (e) {
      const terminal: OrdinaryTerminal = e instanceof KernelBudgetStop ? 'ORDINARY-BUDGET-BLOCKED' : 'EXECUTION-ERROR';
      freezeDeep(nativeAdmissionRefusals);
      if (e instanceof KernelBudgetStop) e.nativeAdmissionRefusals = nativeAdmissionRefusals;
      this.enforcer?.nativeTerminal(terminal, nativeAdmissionRefusals);
      observe(this.kernelObserver?.terminal, terminal); throw e;
    }
    const terminal: OrdinaryTerminal =
      out.status === 'SOLVED-reused' || out.status === 'SOLVED-discovered' || out.status === 'SOLVED-composed' || out.status === 'PLUMBING-valid' ? 'SOLVED'
      : nativeAdmissionRefusals.length > 0 ? (this.undecidedSeen ? 'VERIFIER-UNKNOWN' : 'NATIVE-ADMISSION-REFUSED')
      : out.status === 'UNSOLVED' ? (this.undecidedSeen ? 'VERIFIER-UNKNOWN' : 'NATIVE-BOUNDED-UNSOLVED')
      : 'EXECUTION-ERROR';   // typed refusals: the native search did not run to its bound
    freezeDeep(nativeAdmissionRefusals);
    out.nativeAdmissionRefusals = nativeAdmissionRefusals;
    out.ordinaryTerminal = terminal;
    this.enforcer?.nativeTerminal(terminal, nativeAdmissionRefusals);
    observe(this.kernelObserver?.terminal, terminal);
    return out;
  }

  private async solveInner(problem: MathProblem, nativeAdmissionRefusals: NativeAdmissionRefusalRecord[], opts?: { banIntermediate?: (m: MathEquation) => boolean; enableIterate?: boolean; depthOneTrace?: DepthOneTraceHook }): Promise<SolveOutcome> {
    // LANE B ROUND 4 (design §11.1): ONE capture at solve()'s OWN public
    // entry. Round 3 snapshotted only inside promote(), so every step before
    // and between promotions re-read the caller's objects across awaits: an
    // 18-variable problem flipped to a 3-variable one during the first
    // pending verification was enumerated, produced, verified, scored and
    // ADMITTED on the flipped data (§11.3 L17a red: SOLVED-discovered,
    // library=1). `snapshot` below is the SOLE source for the rest of this
    // method — plumbing, reuse, enumeration, gap analysis, production,
    // verification, promotion and the returned evidence. `problem` is never
    // read again.
    const entry = snapshotMathProblem(problem);
    if (!entry.ok) {
      return {
        status: 'REFUSED-invalid-problem', enumerationSteps: 0,
        note: `typed ${entry.receipt.refused}: ${entry.receipt.detail}`,
        invalidProblem: entry.receipt,
      };
    }
    const snapshot = entry.snapshot;
    const t0 = Date.now();
    // LANE B ROUND 5 (design §12.1): BOTH option VALUES are read once at the
    // public entry, before any await. Round 4 read `enableIterate` after the
    // plumbing/reuse awaits, so a caller flip inside those awaits changed the
    // enumeration (§12.3 L26 red). The captured `banned` FUNCTION VALUE is
    // fixed here too; its behavior is caller-owned code consulted during the
    // run — recorded, not restricted.
    const banned = opts?.banIntermediate ?? (() => false);
    const enableIterate = opts?.enableIterate ?? false;
    // ROUND 3 observation hook — captured once at entry like every other
    // option value; default-inert; a throwing hook is swallowed so
    // observation can never alter an outcome.
    const traceHook = opts?.depthOneTrace;
    // ROUND 4 (Sol): tracing must be COST-inert too — when no hook exists,
    // no event object is constructed and printEquation is never called
    // solely for tracing. Call sites pass a THUNK; it is evaluated only
    // under an active hook. A throwing hook is swallowed.
    const tracing = traceHook !== undefined;
    const emitTrace = (make: () => DepthOneTraceEvent): void => {
      if (traceHook === undefined) return;
      try { traceHook(make()); } catch { /* observation never alters outcomes */ }
    };
    // 0. No premises -> plumbing.
    if (snapshot.premises.length === 0) {
      const pv = await verifyEntailment(this.verifier, [], snapshot.goal, 'plumbing', this.kernelObserver, this.enforcer);
      if (pv.undecided) this.undecidedSeen = true;
      const out = pv.outcome;
      return { status: out.ok ? 'PLUMBING-valid' : 'UNSOLVED', enumerationSteps: 0,
        note: out.ok ? 'identity verified (no premises -> no technique to discover)' : 'identity does not hold' };
    }

    // 1. Direct library reuse.
    const reusedId = await this.libraryProduces(snapshot.premises, snapshot.goal, snapshot.premises);
    if (reusedId) {
      const t = this.library.find(x => x.id === reusedId)!;
      return { status: 'SOLVED-reused', technique: t, reusedId, enumerationSteps: 0 };
    }

    // 2. Direct synthesis: enumerate programs producing the goal from premises.
    let steps = 0;
    // SOL PHASE A (2026-07-25): candidate construction + gap-directed ordering
    // now come from the SHARED production-owned helper, so any diagnostic
    // consuming `boundedDirectSearch` runs literally this search — same
    // enumeratePrograms call, same enableIterate, same ordering. Behaviour is
    // unchanged (controls A2/A2b/A2c pin outcomes, order determinism, and
    // step-for-step agreement). Gap-directed PRIORITIZATION (§10.3-clean)
    // still never excludes a candidate and never names a technique.
    const enumerated = boundedDirectSearchCandidates(snapshot.premises, snapshot.goal, {
      premiseCount: snapshot.premises.length,
      maxCombos: this.maxCombos,
      enableIterate,
      gapDirected: this.gapDirected,
      seed: this.searchSeed,
    });

    // R0.5 PHASE 4 — INVERSION-GUIDED PROPOSAL (2026-07-25).
    // Blind forward enumeration reaches an extension crossing only at index
    // 152,027 (n=2) and beyond 600,000 (n=3), and the cost grows with n, so
    // raising maxCombos is not the remedy. Working BACKWARD from the goal
    // collapses the same searches to a handful of candidates.
    //
    // INVERSION PROPOSES ONLY. Its candidates are PREPENDED to the ordinary
    // list and then run through the identical produce -> sound -> promote
    // pipeline below, debited from the same `steps` counter. Nothing here
    // decides soundness, admission or success.
    //
    // DEFAULT PARITY IS STRUCTURAL, not promised: with no representation
    // schema admitted this block is skipped entirely and `candidates` is
    // byte-identical to the enumerated list, so every existing outcome,
    // ordering and cost receipt is unchanged.
    let candidates = enumerated;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { activeExtensionIds: liveExtIds } = require('./representationExtension') as typeof import('./representationExtension');
    this.inversionObservation = { used: false, reason: 'NOT-ATTEMPTED-NO-SCHEMA', detail: 'no representation schema admitted' };
    if (liveExtIds().length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { synthesizeTowardGoal } = require('./inversionSynthesis') as typeof import('./inversionSynthesis');
      try {
        const inv = synthesizeTowardGoal({
          premises: snapshot.premises,
          goal: snapshot.goal,
          candidateBudget: this.maxCombos,
        });
        if (inv.candidates.length > 0) {
          const seen = new Set(inv.candidates.map((c) => progEqToString(c)));
          candidates = [...inv.candidates, ...enumerated.filter((c) => !seen.has(progEqToString(c)))];
          this.inversionObservation = {
            used: true, reason: 'PROPOSED',
            detail: `${inv.candidates.length} candidate(s), ${inv.consideredBeforeVerification} considered, truncated=${inv.truncated}`,
          };
        } else {
          this.inversionObservation = {
            used: false, reason: 'NO-INVERSE-ROUTE',
            detail: `inversion completed with no candidate; truncated=${inv.truncated}`,
          };
        }
      } catch (e) {
        // NARROW CATCH. An EXPECTED typed inverter refusal may fall back to
        // ordinary enumeration — that is a designed degradation. An UNEXPECTED
        // fault must NOT disappear silently, or a broken inverter looks
        // exactly like an inverter that had nothing to propose. Either way a
        // typed observation records WHY inversion was not used.
        candidates = enumerated;
        const typed = e instanceof Error && e.name === 'InversionSynthesisError';
        this.inversionObservation = {
          used: false,
          reason: typed ? 'TYPED-INVERTER-REFUSAL' : 'UNEXPECTED-INVERTER-FAULT',
          detail: e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 200) : String(e).slice(0, 200),
        };
        if (!typed) throw e;   // unexpected faults surface; they are defects
      }
    }

    const observer = this.kernelObserver;
    for (const prog of candidates) {
      this.enforcer?.beforeStep(2);
      steps++;
      observe(observer?.step, 2, steps);
      const produced = this.produce(prog, snapshot.premises);
      if (!produced.some(c => eqEqual(c, snapshot.goal))) continue;     // cheap structural filter
      if (!await this.sound(snapshot.premises, snapshot.goal, 'stage2-goal')) continue; // Z3 only on structural hits
      const admission = await this.promote(prog, snapshot, steps, t0);
      if (admission.kind !== 'ADMITTED') {
        nativeAdmissionRefusals.push({ site: 'stage2-goal', problem: snapshot,
          candidateProgram: progEqToString(prog), refusal: admission });
      }
      if (admission.kind === 'ADMITTED') {
        const live = this.library.find(x => x.id === admission.technique.id)!;
        return { status: 'SOLVED-discovered', technique: live, enumerationSteps: steps };
      }
      if (admission.kind === 'REFUSED_ALPHA_OVERFLOW') {
        // LANE B ROUND 3 (design §10.1, P2.4): overflow is a property of the
        // PROBLEM (premises + goal), so no later candidate can admit either —
        // surface the TYPED blocked outcome, never ordinary UNSOLVED.
        return { status: 'BLOCKED-alpha-overflow-noninjective', enumerationSteps: steps, note: `typed ${admission.receipt.refused}: ${admission.receipt.detail}`, alphaOverflow: admission.receipt };
      }
      // REFUSED_EUCE / REFUSED_INVALID_PROBLEM / REFUSED_INVALID_INPUT: this
      // candidate is refused; the search continues. (The problem was captured
      // at entry and the programs are engine-owned, so the two input refusals
      // are unreachable here — they are listed, not silently defaulted.)
    }

    // 3. Depth-1 intermediate discovery (subgoal): derive a sound intermediate m,
    //    then let a LIBRARY technique close the goal from premises+[m]. The
    //    intermediate-PRODUCER may itself be a LIBRARY technique (genuine reuse,
    //    e.g. two-step solving = apply the one-step technique twice) OR a freshly
    //    enumerated program. Tuples are captured for Tier-2 compression.
    const mIndex = snapshot.premises.length;
    if (tracing) emitTrace(() => ({ kind: 'STAGE3-ENTERED' }));
    const producers: Producer[] = [
      ...this.activeLibrary().map(t => ({ prog: t.program, libId: t.id, ...(t.applicability ? { applicability: t.applicability } : {}) })),   // reuse first
      ...candidates.map(p => ({ prog: p, libId: null as string | null })),
    ];
    // OI-175 phase 2: stage-3 candidate production and lazy closing come from
    // the shared kernel. Same producer order, same tuple order, same filter
    // chain, same trace points, same steps accounting (one per producer).
    const filters = { progArity, trivial, eqEqual, banned, scopeDebit: this.enforcer?.beforeScope ? () => this.enforcer!.beforeScope!() : undefined };
    let prog: ProgEq = producers.length ? producers[0].prog : candidates[0]; let libId: string | null = null; let producerTag = 'enumerated';
    for (const ev of orderedProducerStream(snapshot.premises, producers, filters)) {
      if (ev.kind === 'producer') {
        this.enforcer?.beforeStep(3);
        steps++;
        observe(observer?.step, 3, steps);
        prog = ev.prog; libId = ev.libId; producerTag = libId ?? 'enumerated';
        if (tracing) emitTrace(() => ({ kind: 'PRODUCER-SCHEDULED', producer: producerTag }));
        continue;
      }
      if (ev.kind === 'tuple') {
        const m = ev.m;
        if (tracing && m) emitTrace(() => ({ kind: 'TUPLE-INTERPRETED', producer: producerTag, m: printEquation(m) }));
        continue;
      }
      {
        const { tupleP1, m, position } = ev;
        if (tracing) emitTrace(() => ({ kind: 'FILTERS-SURVIVED', producer: producerTag, m: printEquation(m) }));
        observe(observer?.filterSurvived, () => ({ position, producer: ev.libId ?? 'enumerated', producerProgram: progEqToString(ev.prog), tupleP1: tupleP1.slice(), m: printEquation(m) }));
        const augmented = [...snapshot.premises, m];
        for (const { t, tupleP2 } of lazyCloserMatches(augmented, snapshot.goal, this.activeLibrary(), filters)) {
          {
            if (tracing) emitTrace(() => ({ kind: 'CLOSER-STRUCTURAL-MATCH', producer: producerTag, m: printEquation(m), closer: t.id }));
            // ROUND 3 observability split: identical call order and
            // short-circuit semantics (goal soundness runs only when the
            // intermediate held), with invocation+result separately traced.
            const mSound = await this.sound(snapshot.premises, m, 'intermediate');
            if (tracing) emitTrace(() => ({ kind: 'INTERMEDIATE-SOUNDNESS', producer: producerTag, m: printEquation(m), sound: mSound }));
            let bothSound = false;
            if (mSound) {
              const gSound = await this.sound(snapshot.premises, snapshot.goal, 'goal');
              if (tracing) emitTrace(() => ({ kind: 'GOAL-SOUNDNESS', producer: producerTag, m: printEquation(m), sound: gSound }));
              bothSound = gSound;
            }
            if (!bothSound) continue;
            const composition: Composition = { p1: prog, tupleP1, p2: t.program, tupleP2, mIndex };
            const parentScope = libId ? this.library.find(x => x.id === libId)?.applicability : undefined;
            if (parentScope) composition.applicabilityP1 = parentScope;
            if (t.applicability) composition.applicabilityP2 = t.applicability;
            if (libId) {
              // PURE REUSE composition — a discovered technique reused as a sub-step.
              const p = this.library.find(x => x.id === libId)!; p.solvedCount++; t.solvedCount++;
              // ROUND 4 (Sol): the consumption edge is emitted ONLY inside an
              // actually successful route — here, immediately before the
              // SOLVED-composed return.
              if (tracing) emitTrace(() => ({ kind: 'CONSUMPTION-EDGE', producer: producerTag, m: printEquation(m), closer: t.id }));
              return { status: 'SOLVED-composed', reusedId: libId, enumerationSteps: steps,
                note: `intermediate ${printEquation(m)} by REUSING ${libId}, closed by reusing ${t.id} (multi-step via reuse)`,
                composition };
            }
            const admission = await this.promote(prog, snapshot, steps, t0, 'intermediate (discovered)');
            if (admission.kind !== 'ADMITTED') {
              nativeAdmissionRefusals.push({ site: 'stage3-intermediate', problem: snapshot,
                candidateProgram: progEqToString(prog), refusal: admission, composition: {
                  producerProgram: progEqToString(prog), closerProgram: progEqToString(t.program),
                  tupleP1: tupleP1.slice(), tupleP2: tupleP2.slice(), mIndex, intermediate: printEquation(m),
                } });
            }
            if (admission.kind === 'ADMITTED') {
              const live = this.library.find(x => x.id === admission.technique.id)!;
              t.solvedCount++;
              // ROUND 4 (Sol): enumerated-producer edge ONLY after promotion
              // returned ADMITTED — a promotion-refused producer can never
              // emit a consumption edge.
              if (tracing) emitTrace(() => ({ kind: 'CONSUMPTION-EDGE', producer: producerTag, m: printEquation(m), closer: t.id }));
              return { status: 'SOLVED-composed', technique: live, reusedId: t.id, enumerationSteps: steps,
                note: `discovered intermediate ${printEquation(m)}, closed by reusing ${t.id}`, composition };
            }
            if (admission.kind === 'REFUSED_ALPHA_OVERFLOW') {
              // ROUND 3 (P2.4): same problem-level property — typed blocked outcome.
              return { status: 'BLOCKED-alpha-overflow-noninjective', enumerationSteps: steps, note: `typed ${admission.receipt.refused}: ${admission.receipt.detail}`, alphaOverflow: admission.receipt };
            }
          }
        }
      }
    }

    return { status: 'UNSOLVED', enumerationSteps: steps };
  }

  // ── Tier-2 compression: fold a discovered composition into a single macro ────
  private remapExpr(e: ProgExpr, idxMap: number[], inline?: { l: ProgExpr; r: ProgExpr }, mIndex?: number): ProgExpr {
    switch (e.op) {
      case 'inLeft':  { const a = idxMap[e.i]; return (inline && a === mIndex) ? inline.l : { op: 'inLeft', i: a }; }
      case 'inRight': { const a = idxMap[e.i]; return (inline && a === mIndex) ? inline.r : { op: 'inRight', i: a }; }
      case 'arg0':    return { op: 'arg0', of: this.remapExpr(e.of, idxMap, inline, mIndex) };
      case 'arg1':    return { op: 'arg1', of: this.remapExpr(e.of, idxMap, inline, mIndex) };
      case 'makeAdd': return { op: 'makeAdd', l: this.remapExpr(e.l, idxMap, inline, mIndex), r: this.remapExpr(e.r, idxMap, inline, mIndex) };
      case 'makeSub': return { op: 'makeSub', l: this.remapExpr(e.l, idxMap, inline, mIndex), r: this.remapExpr(e.r, idxMap, inline, mIndex) };
      case 'iterate': return { op: 'iterate', combiner: e.combiner, base: this.remapExpr(e.base, idxMap, inline, mIndex), count: this.remapExpr(e.count, idxMap, inline, mIndex) };
      // R0: extension nodes remap structurally like any other constructor.
      case 'extBinary': return { op: 'extBinary', extId: e.extId, l: this.remapExpr(e.l, idxMap, inline, mIndex), r: this.remapExpr(e.r, idxMap, inline, mIndex) };
    }
  }

  /** Compose (intermediate-producer p1 ∘ closer p2) into ONE program over the
   *  original premises. p1 is normalized to premise indices; p2 is remapped and
   *  the intermediate m-slot is inlined with p1's expression. */
  composeMacro(c: Composition): ProgEq {
    const p1l = this.remapExpr(c.p1.l, c.tupleP1);
    const p1r = this.remapExpr(c.p1.r, c.tupleP1);
    const inline = { l: p1l, r: p1r };
    return { op: 'makeEq',
      l: this.remapExpr(c.p2.l, c.tupleP2, inline, c.mIndex),
      r: this.remapExpr(c.p2.r, c.tupleP2, inline, c.mIndex) };
  }

  /** Tier-2: compress a SOLVED-composed outcome into a single reusable macro.
   *  The macro is VERIFIED to produce the goal directly (fail-closed: a bad
   *  composition simply won't verify) and generalization-tested before promotion. */
  async compress(problem: MathProblem, c: Composition): Promise<{ ok: boolean; technique?: MathTechnique; note: string }> {
    // LANE B ROUND 4 (design §11.1): compress() captures BOTH its public
    // inputs at its OWN entry. Round 3 read the caller's problem and
    // Composition directly, so an accessor-backed composition and a
    // fractional tuple index both COMPRESSED SUCCESSFULLY (§11.3 L17c red:
    // ok:true on inputs that were never validated).
    const entry = snapshotMathProblem(problem);
    if (!entry.ok) {
      return { ok: false, note: `compress REFUSED-invalid-problem: typed ${entry.receipt.refused} — ${entry.receipt.detail}` };
    }
    const comp = snapshotComposition(c);
    if (!comp.ok) {
      // LANE B ROUND 5 (design §12.1): a composition/program-capture fault is
      // NOT a problem fault — the disposition names the refused input (§12.3
      // L24 red: everything was labeled REFUSED-invalid-problem).
      return { ok: false, note: `compress REFUSED-invalid-composition: typed ${comp.receipt.refused} — ${comp.receipt.detail}` };
    }
    const snapshot = entry.snapshot;
    const composition = comp.snapshot;
    const macro = this.composeMacro(composition);
    let applicability: ApplicabilityScope | undefined;
    try {
      const scope = composeScope(composition.p1, composition.tupleP1, composition.tupleP2, composition.mIndex, composition.applicabilityP1, composition.applicabilityP2);
      if (scope) applicability = snapshotScope(scope, snapshotProgEq);
    } catch (error) { return { ok: false, note: `compress REFUSED-invalid-composition: ${totalErrorText(error)}` }; }
    if (applicability && !scopeAllows(applicability, snapshot.premises, this.enforcer?.beforeScope ? () => this.enforcer!.beforeScope!() : undefined)) {
      return { ok: false, note: 'compress REFUSED-applicability: parent scope excludes the supplied context' };
    }
    const direct = interpretEq(macro, snapshot.premises);
    if (!direct || !eqEqual(direct, snapshot.goal)) {
      return { ok: false, note: `compose produced ${direct ? printEquation(direct) : 'undefined'}, expected ${printEquation(snapshot.goal)}` };
    }
    if (!await this.sound(snapshot.premises, direct)) {
      return { ok: false, note: 'composed macro does not verify (fail-closed)' };
    }
    const admission = await this.promote(macro, snapshot, 1, Date.now(), 'compressed macro (Tier-2)', applicability);
    if (admission.kind !== 'ADMITTED') {
      // LANE B ROUND 3 (P2.5): the note names the ACTUAL refusal species —
      // an alpha overflow is NEVER described as an EUCE rejection.
      // ROUND 4: the closed union is matched exhaustively.
      const why = admission.kind === 'REFUSED_EUCE'
        ? 'macro rejected by EUCE gate'
        : admission.kind === 'REFUSED_ALPHA_OVERFLOW'
          ? `macro admission refused TYPED ${admission.receipt.refused} (${admission.receipt.totalVars} total variables > bound ${admission.receipt.bound}) — an alpha overflow, NOT an EUCE rejection`
          : admission.kind === 'REFUSED_INVALID_PROBLEM'
            ? `compress REFUSED-invalid-problem: macro admission refused TYPED ${admission.receipt.refused} — ${admission.receipt.detail} — NOT an EUCE rejection`
            // ROUND 5: a program/note fault surfaced through the macro
            // admission is a COMPOSITION-side disposition (§12.1) — this arm
            // is defensive; compress's own captures make it unreachable.
            : `compress REFUSED-invalid-composition: macro admission refused TYPED ${admission.receipt.refused} — ${admission.receipt.detail} — NOT an EUCE rejection`;
      return { ok: false, note: why };
    }
    const live = this.library.find(x => x.id === admission.technique.id)!;
    return { ok: true, technique: live, note: `compressed ${progEqToString(composition.p1)} ∘ ${progEqToString(composition.p2)} → ${progEqToString(macro)}` };
  }
}

export { progEqToString };
