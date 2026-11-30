// domains/math0/representationExtension.ts — R0.5: EXECUTOR-OWNED
// REPRESENTATION-EXTENSION ADMISSION (Opus-5 gold experiment, 2026-07-25).
//
// WHY THIS EXISTS, AND WHY IT IS DIFFERENT IN KIND FROM THE MACRO LANE.
// Math0 Composition is closed under composeMacro: any depth-one route inlines
// into ONE ProgEq. So caching or recombining existing ProgEq programs can
// never cross a certified representation wall — if no program in the language
// produces a goal, no composition of programs does either. Crossing such a
// wall requires changing WHAT THE LANGUAGE CAN EXPRESS.
//
// The current grammar can PROJECT a `mul`/`pow` subterm out of a premise, but
// it cannot CONSTRUCT one: there is no MAKE_MUL/MAKE_POW, and ARG0/ARG1 are
// deliberately opaque to those families (QA-093 anti-smuggling). A sound goal
// whose sides are products therefore has NO producer at all — measured, not
// assumed, by the direct-producer certifier.
//
// ── WHAT CHANGED FROM R0, AND WHY ──────────────────────────────────────────
// R0 had a public `registerExtension()` that accepted a proposal CARRYING its
// own executable denotation. Any caller could hand the runtime an arbitrary
// function and have it execute, with no admission token. That is a governance
// hole, and it means R0's evidence cannot speak to where semantics came from.
//
// The admission path is now closed by construction:
//
//   1. A PROPOSAL IS INERT DATA. It names a `familyId`; it cannot carry a
//      function. A proposal with any executable own value refuses typed
//      (`PROPOSAL-CARRIES-EXECUTABLE`), checked deeply, so smuggling a
//      denotation inside a nested field is refused too.
//   2. DENOTATIONS COME FROM THE FROZEN AUTHORITY, never from the caller.
//   3. ACTIVATION REQUIRES A RECEIPT THAT THIS SESSION ISSUED. Receipt
//      validity is checked by OBJECT IDENTITY against a private set, not by a
//      recomputable digest — so a caller who knows the hashing rule still
//      cannot mint one. A structurally perfect forgery refuses typed.
//   4. THE REGISTRY IS SESSION-OWNED. There is no module-level public mutator;
//      closing a session deactivates everything it admitted.
//
// This closes the authority hole. It does NOT make R0.5 an origination claim:
// the semantic families are a LATENT VOCABULARY that already exists in math0's
// AST (see math0SemanticFamilyAuthority.ts).
//
// FENCES: development-only. Activation is EPHEMERAL and process-local — there
// is no durable or global installation, and nothing here touches Run-1
// evidence, Gold criteria, or any grading family.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { MathExpr } from './ast';
import { resolveDenotation, registryDigest, familyRole } from './math0SemanticFamilyAuthority';
import { instantiate, definitionText } from './definedSymbol';
// H5-B ROUND 2 — THE MEASUREMENT IS LEXICAL, NOT IMPORTED (banked red B1).
// Round 1 copied a PUBLIC EXPORT into a module-private const at load. That
// defends only against mutation AFTER this module loads: patching
// judgeMeasurement FIRST and then triggering the load made the substitute
// BECOME the captured authority (why=PRELOAD-SUBSTITUTED, receipt issued).
// The authoritative bodies now live in THIS module's lexical scope, are not
// exported, and are called directly by minting. judgeMeasurement.ts is now a
// DIAGNOSTICS-ONLY re-export that imports from here — substituting it cannot
// reach the mint, because the mint never reads it.
//
// RESIDUAL, STATED HONESTLY: an attacker who controls module load order can
// still pre-substitute a transitive dependency (discovery, verifier, ast,
// primitives). No in-process construct closes that in CommonJS. The defence is
// the Level-1 source freeze recorded in every receipt, which is a CROSS-BUILD
// check, plus process integrity — not an in-process guarantee.
import { Math0Discovery } from './discovery';
import type { MathProblem } from './discovery';
import { Math0Verifier } from './verifier';
import { interpretEq } from './primitives';
import type { ProgEq, ProgExpr } from './primitives';
import { parseEquation, printEquation } from './ast';
import { CountingMath0Verifier } from '../../run/goldHuntMath0EvaluatorCommissioning';
import type { DefBody } from './definedSymbol';

/** THE DEFINED-SYMBOL FAMILY. Not a registry member: it names the fact that a
 *  denotation is derived from a proposed definition rather than looked up. */
export const DEFINED_SYMBOL_FAMILY = 'math0.defined';

/** Derive a denotation. A definition wins over a registry lookup; without one
 *  the frozen authority remains the only source, exactly as before. */
function denotationFor(familyId: string, definition?: DefBody): (l: MathExpr, r: MathExpr) => MathExpr {
  if (definition !== undefined) return (l, r) => instantiate(definition, l, r);
  return resolveDenotation(familyId);
}

// ── DECLARATIVE PROPOSAL ────────────────────────────────────────────────────

/** An extension proposal. IMMUTABLE DATA ONLY — it names a semantic family and
 *  carries no executable meaning whatsoever. */
export interface DeclarativeExtensionProposalV1 {
  readonly kind: 'MATH0-REPRESENTATION-EXTENSION-PROPOSAL';
  readonly schemaVersion: 1;
  /** candidate-chosen id; carries no semantics */
  readonly extId: string;
  /** structural label for this proposal; carries no semantics */
  readonly mutationLabel: string;
  /** the family to be resolved through the frozen domain authority */
  readonly familyId: string;
  /** DEFINED SYMBOL (optional). When present the denotation is DERIVED from
   *  this structure by instantiation instead of being looked up in the frozen
   *  registry. Still inert data — a definition tree, never a function — so
   *  every governance property above is preserved: nothing executable crosses
   *  the boundary, and the meaning is computed from what was proposed. */
  readonly definition?: DefBody;
  readonly arity: 2;
  /** the validated primitive this was DUPLICATED from, pinned unchanged */
  readonly duplicatedFrom: string;
  /** binds this proposal to one frozen authority version */
  readonly authorityDigest: string;
  readonly provenance: {
    readonly pressureSpecies: 'TYPED_CAPABILITY_WALL';
    readonly resolutionRequestId: string;
    readonly proposedByLane: string;
  };
}

/** The judgement an independent judge reached about a proposal. */
export interface ExtensionJudgementV1 {
  readonly producesGoal: boolean;
  readonly semanticallyJudgedSound: boolean;
  readonly conservativeOnPinnedOriginal: boolean;
  readonly accepted: boolean;
}

/** Proof that THIS session admitted THIS proposal. Opaque: the only thing that
 *  makes a receipt valid is that the session issued it. */
export interface AdmissionReceiptV1 {
  readonly kind: 'MATH0-REPRESENTATION-ADMISSION-RECEIPT';
  readonly receiptId: string;
  readonly extId: string;
  readonly familyId: string;
  readonly authorityDigest: string;
  readonly proposalDigest: string;
  readonly sessionId: string;
  /** carried so activation can derive the denotation from the same data */
  readonly definition?: DefBody;
  readonly judgement: ExtensionJudgementV1;
  /** H5-B lineage: which judge-minted token authorised this receipt */
  readonly judgementMintId: string;
  readonly judgeIdentity: string;
  /** the exact problem bytes the judge measured on */
  readonly problemDigest: string;
  readonly instanceId: string;
  /** the judge's configuration (budget/seed/k), digested */
  readonly judgeConfigDigest: string;
  /** the source freeze the measurement ran against */
  readonly sourceDigest: string;
}

/** A live activation. Deactivation goes through the executor, never a Set. */
export interface ActivationHandleV1 {
  readonly extId: string;
  readonly receiptId: string;
}

export type RepresentationAdmissionCode =
  | 'PROPOSAL-MALFORMED'
  | 'PROPOSAL-CARRIES-EXECUTABLE'
  | 'FAMILY-NOT-IN-AUTHORITY'
  | 'AUTHORITY-DIGEST-MISMATCH'
  | 'JUDGEMENT-NOT-ACCEPTED'
  | 'JUDGEMENT-INCONSISTENT'
  | 'JUDGEMENT-NOT-JUDGE-MINTED'
  | 'SESSION-NOT-GENUINE'
  | 'SOURCE-FREEZE-UNREADABLE'
  | 'JUDGEMENT-PROPOSAL-MISMATCH'
  | 'JUDGEMENT-SESSION-MISMATCH'
  | 'RECEIPT-NOT-ISSUED-BY-SESSION'
  | 'RECEIPT-TAMPERED'
  | 'EXTENSION-ALREADY-ACTIVE'
  | 'SESSION-CLOSED';

export class RepresentationAdmissionError extends Error {
  constructor(public readonly code: RepresentationAdmissionCode, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'RepresentationAdmissionError';
  }
}
function refuse(code: RepresentationAdmissionCode, detail: string): never {
  throw new RepresentationAdmissionError(code, detail);
}

// ── EXECUTOR-OWNED ACTIVE SET ───────────────────────────────────────────────
// Module-private. There is NO public mutator: the only way in is a session's
// verified receipt, and the only way out is that session's deactivate/close.

interface ActiveExtension {
  readonly extId: string;
  readonly familyId: string;
  readonly denotation: (l: MathExpr, r: MathExpr) => MathExpr;
  readonly ownerSessionId: string;
  /** present iff this is a DEFINED symbol; inversion matches against it */
  readonly definition?: DefBody;
}
const ACTIVE = new Map<string, ActiveExtension>();

/** Apply an active extension. Unknown id → undefined, so an extension that was
 *  never admitted can never silently change a result. */
export function applyExtension(extId: string, l: MathExpr, r: MathExpr): MathExpr | undefined {
  const ext = ACTIVE.get(extId);
  if (ext === undefined) return undefined;
  try {
    return ext.denotation(l, r);
  } catch { return undefined; }
}

export function activeExtensionIds(): string[] {
  return [...ACTIVE.keys()];
}
export function activeExtensionFamily(extId: string): string | undefined {
  return ACTIVE.get(extId)?.familyId;
}
/** The definition behind a DEFINED symbol, if this extension is one. */
export function activeExtensionDefinition(extId: string): DefBody | undefined {
  return ACTIVE.get(extId)?.definition;
}
/** Semantic identity of an active extension: its definition text when defined,
 *  otherwise its canonical family id. */
export function activeExtensionSemanticId(extId: string): string | undefined {
  const a = ACTIVE.get(extId);
  if (a === undefined) return undefined;
  return a.definition !== undefined ? `def:${definitionText(a.definition)}` : a.familyId;
}

// ══ AUTHORITATIVE MEASUREMENT — LEXICAL, UNEXPORTED (see B1 note above) ════
/** The measured problem. Snapshotted by the mint path before any await. */
export interface JudgeProblemV1 {
  readonly instanceId: string;
  readonly premises: readonly string[];
  readonly goal: string;
  readonly k?: number;
}

export interface JudgementResult {
  extId: string;
  mutationLabel: string;
  producesGoal: boolean;
  semanticallyJudgedSound: boolean;
  conservativeOnPinnedOriginal: boolean;
  accepted: boolean;
  why: string;
}

/** Structural session shape the measurement needs. Genuineness is checked by
 *  private object identity in representationExtension BEFORE this runs. */
interface TrialCapableSession {
  readonly sessionId: string;
  trial<T>(proposal: never, body: () => Promise<T>): Promise<T>;
}

const P = (name: string, premises: string[], goal: string): MathProblem =>
  ({ name, rung: 'r0', premises: premises.map(parseEquation), goal: parseEquation(goal) });

export function pinnedOriginalBehaviour(): string {
  const premises = [parseEquation('p = q'), parseEquation('r = s')];
  const programs: ProgEq[] = [
    {
      op: 'makeEq',
      l: { op: 'makeAdd', l: { op: 'inLeft', i: 0 }, r: { op: 'inLeft', i: 1 } },
      r: { op: 'makeAdd', l: { op: 'inRight', i: 0 }, r: { op: 'inRight', i: 1 } },
    },
    {
      op: 'makeEq',
      l: { op: 'makeSub', l: { op: 'inLeft', i: 0 }, r: { op: 'inLeft', i: 1 } },
      r: { op: 'makeSub', l: { op: 'inRight', i: 0 }, r: { op: 'inRight', i: 1 } },
    },
    { op: 'makeEq', l: { op: 'inLeft', i: 0 }, r: { op: 'inRight', i: 0 } },
  ];
  return JSON.stringify(programs.map((program) => {
    const produced = interpretEq(program, premises);
    return produced === undefined ? null : printEquation(produced);
  }));
}

export function pinnedBehaviourUnchanged(before: string, whileActive: string): boolean {
  return before === whileActive;
}

export function extensionProgramFor(extId: string, k: number): ProgEq {
  const foldSide = (base: ProgExpr): ProgExpr => {
    let acc: ProgExpr = base;
    for (let i = 1; i < k; i++) acc = { op: 'extBinary', extId, l: acc, r: base };
    return acc;
  };
  return { op: 'makeEq', l: foldSide({ op: 'inLeft', i: 0 }), r: foldSide({ op: 'inRight', i: 0 }) };
}


export async function measureBySolving(
  proposal: { readonly extId: string; readonly mutationLabel: string },
  inst: JudgeProblemV1,
  session: TrialCapableSession,
  budget: number,
): Promise<JudgementResult> {
  const res: JudgementResult = {
    extId: proposal.extId, mutationLabel: proposal.mutationLabel,
    producesGoal: false, semanticallyJudgedSound: false,
    conservativeOnPinnedOriginal: false, accepted: false, why: '',
  };
  const pinnedBefore = pinnedOriginalBehaviour();
  return session.trial(proposal as never, async () => {
    const counter = new CountingMath0Verifier();
    const d = new Math0Discovery(budget, true, 0x52305230, counter);
    await d.solve(P('w/sym', ['g = h'], 'h = g'));
    const out = await d.solve({
      name: `${inst.instanceId}#judge`, rung: 'r0',
      premises: [...inst.premises].map(parseEquation), goal: parseEquation(inst.goal),
    });
    // The ORDINARY solver found a crossing. The judge did not build one.
    res.producesGoal = out.status.startsWith('SOLVED');
    res.semanticallyJudgedSound = res.producesGoal;
    res.conservativeOnPinnedOriginal = pinnedBehaviourUnchanged(
      pinnedBefore, pinnedOriginalBehaviour(),
    );
    res.accepted = res.producesGoal && res.conservativeOnPinnedOriginal;
    res.why = res.accepted
      ? 'the ordinary solver crossed the wall and activation leaves the pinned base programs unchanged'
      : !res.producesGoal
        ? 'the ordinary solver found no crossing with this schema active'
        : 'activation changed the pinned base-program behaviour';
    return res;
  });
}


export async function measureByProgram(
  p: { readonly proposal: { readonly extId: string }; readonly mutationLabel: string },
  inst: JudgeProblemV1 & { k: number },
  session: TrialCapableSession,
): Promise<JudgementResult> {
  const judge = new Math0Verifier();
  const res: JudgementResult = {
    extId: p.proposal.extId, mutationLabel: p.mutationLabel,
    producesGoal: false, semanticallyJudgedSound: false,
    conservativeOnPinnedOriginal: false, accepted: false, why: '',
  };
  const pinnedBefore = pinnedOriginalBehaviour();
  return session.trial(p.proposal as never, async () => {
    const prog = extensionProgramFor(p.proposal.extId, inst.k);
    const produced = interpretEq(prog, inst.premises.map(parseEquation));
    res.producesGoal = produced !== undefined && printEquation(produced) === inst.goal;
    if (res.producesGoal) {
      const jv = await judge.verify([...inst.premises], printEquation(produced!));
      res.semanticallyJudgedSound = jv.ok === true && String(jv.decider) === 'z3';
    }
    res.conservativeOnPinnedOriginal = pinnedBehaviourUnchanged(
      pinnedBefore, pinnedOriginalBehaviour(),
    );
    res.accepted = res.producesGoal && res.semanticallyJudgedSound && res.conservativeOnPinnedOriginal;
    res.why = res.accepted
      ? 'constructs the demanded term, judged sound, and activation leaves the pinned base programs unchanged'
      : !res.producesGoal
        ? 'the extension does not construct the demanded term'
        : !res.semanticallyJudgedSound
          ? 'the independent judge rejects what the extension constructs'
          : 'activation changed the pinned base-program behaviour';
    return res;
  });
}



// ── H5-B: JUDGE-MINTED JUDGEMENT TOKENS ─────────────────────────────────────
// Ruling (original director): entailment closure (H5-A) proves `accepted`
// follows from the supplied components; it does NOT prove the components were
// produced by the named judge. admit() therefore accepts ONLY judgements
// minted here. Minting performs the AUTHORITATIVE MEASUREMENT ITSELF — the
// caller supplies a proposal and a problem, never components — and registers
// the resulting object by IDENTITY in a private WeakMap, binding session,
// proposal digest, exact definition text, problem bytes, live authority
// digest, judge identity/configuration, component findings and outcome.
// Structural copies and caller-authored objects are not in the map and refuse.
//
// TWO ACCEPTANCE PATHS THE ORIGINAL DIRECTOR FOUND AT 6d38923, both banked red
// in scripts/qa2/h5b_forgery_reds.ts before this correction:
//   A1  the mint bound the session by its PUBLIC `sessionId` STRING, so a
//       session-shaped object carrying a genuine id — with a `trial()` that
//       fabricated components and never called the judge — minted a token the
//       genuine session then admitted. Sessions are now authenticated by
//       PRIVATE OBJECT IDENTITY (`GENUINE_SESSIONS`), and the token records the
//       session OBJECT, compared by identity in admit().
//   A2  the measurement was resolved through a MUTABLE CommonJS export at call
//       time, so overwriting that export fabricated components inside an
//       otherwise genuine mint. The measurement now lives in judgeMeasurement.ts,
//       is imported eagerly, and is copied into module-private `const` bindings
//       at load — later mutation of that module's export object cannot reach
//       them. It is still ONE definition; the lane re-exports these bindings.

interface MintedJudgementMeta {
  readonly mintId: string;
  /** the GENUINE session OBJECT — identity, not the public id string */
  readonly sessionRef: object;
  readonly sessionId: string;
  readonly problemDigest: string;
  readonly judgeConfigDigest: string;
  readonly proposalDigest: string;
  readonly definitionText: string;
  readonly instanceId: string;
  readonly premises: readonly string[];
  readonly goal: string;
  readonly authorityDigest: string;
  readonly sourceDigest: string;
  readonly judgeIdentity: string;
  readonly judgeConfig: Readonly<Record<string, unknown>>;
  readonly components: {
    readonly producesGoal: boolean;
    readonly semanticallyJudgedSound: boolean;
    readonly conservativeOnPinnedOriginal: boolean;
  };
  readonly accepted: boolean;
}

const MINTED_JUDGEMENTS = new WeakMap<object, MintedJudgementMeta>();
/** PRIVATE SESSION IDENTITY (banked red A1). A session is genuine iff this
 *  module created it. The public `sessionId` string is a label, never an
 *  authenticator — a session-shaped object copying a genuine id is not in
 *  this set and cannot mint. */
const GENUINE_SESSIONS = new WeakSet<object>();
let mintSeq = 0;

function requireGenuineSession(session: unknown): asserts session is RepresentationExtensionSession {
  if (session === null || typeof session !== 'object' || !GENUINE_SESSIONS.has(session)) {
    refuse('SESSION-NOT-GENUINE',
      'minting requires a session created by openRepresentationExtensionSession; a session-shaped object cannot mint, whatever sessionId it reports');
  }
}

/** Public read-only lineage accessor (for receipts, artifacts and controls). */
export function judgementMintInfo(j: unknown): {
  mintId: string; judgeIdentity: string; instanceId: string;
  problemDigest: string; judgeConfigDigest: string;
} | undefined {
  const m = j !== null && typeof j === 'object' ? MINTED_JUDGEMENTS.get(j) : undefined;
  return m === undefined ? undefined : {
    mintId: m.mintId, judgeIdentity: m.judgeIdentity, instanceId: m.instanceId,
    problemDigest: m.problemDigest, judgeConfigDigest: m.judgeConfigDigest,
  };
}

/** LEVEL-1 SOURCE FREEZE. The bytes of the files that define what the language
 *  can express and how it is measured. Computed once at load: a token records
 *  the freeze it was minted under, so a receipt states — durably — which source
 *  the measurement actually ran against. */
let SOURCE_FREEZE: string | undefined;
function sourceFreezeDigest(): string {
  if (SOURCE_FREEZE !== undefined) return SOURCE_FREEZE;
  // EVERY file whose bytes determine what the language expresses or how the
  // judge measures it. Round 1 hashed four files and silently folded in the
  // string 'UNREADABLE' for anything missing — so a deleted source produced a
  // valid-looking digest. An unreadable REQUIRED source now refuses.
  const h = crypto.createHash('sha256');
  const required: Array<[string, string]> = [
    ['ast.ts', __dirname], ['primitives.ts', __dirname],
    ['directProducerCertificate.ts', __dirname],
    ['representationExtension.ts', __dirname],
    ['judgeMeasurement.ts', __dirname],
    ['discovery.ts', __dirname], ['verifier.ts', __dirname],
    ['math0SemanticFamilyAuthority.ts', __dirname], ['definedSymbol.ts', __dirname],
    ['goldHuntMath0EvaluatorCommissioning.ts', path.join(__dirname, '..', '..', 'run')],
  ];
  for (const [f, dir] of required) {
    let bytes: Buffer;
    try { bytes = fs.readFileSync(path.join(dir, f)); }
    catch (e) {
      throw new RepresentationAdmissionError('SOURCE-FREEZE-UNREADABLE',
        `required source '${f}' could not be read (${String(e)}); a receipt cannot attest to a source freeze that was never computed`);
    }
    h.update(`${f}:`).update(bytes);
  }
  SOURCE_FREEZE = h.digest('hex').slice(0, 32);
  return SOURCE_FREEZE;
}

/** Canonical digest of the exact problem bytes a judgement was measured on. */
function problemDigestOf(inst: JudgeProblemV1): string {
  return crypto.createHash('sha256').update(JSON.stringify({
    instanceId: inst.instanceId, premises: [...inst.premises], goal: inst.goal, k: inst.k ?? null,
  })).digest('hex').slice(0, 32);
}
function configDigestOf(cfg: Record<string, unknown>): string {
  return crypto.createHash('sha256').update(JSON.stringify(cfg, Object.keys(cfg).sort())).digest('hex').slice(0, 32);
}

/** Snapshot taken BEFORE any await, so a caller mutating the proposal or
 *  problem object while the judge runs cannot make the token describe inputs
 *  the judge never saw. */
interface MintSnapshot {
  /** THE object handed to the judge — not a copy of it */
  readonly frozenProposal: DeclarativeExtensionProposalV1;
  readonly frozenProblem: JudgeProblemV1;
  readonly proposalDigest: string;
  readonly definitionText: string;
  readonly instanceId: string;
  readonly premises: readonly string[];
  readonly goal: string;
  readonly problemDigest: string;
  readonly authorityDigest: string;
  readonly sourceDigest: string;
}
/** Deep freeze. A shallow freeze leaves nested definition nodes and the
 *  premises array mutable, so the "frozen" snapshot would still drift. */
function deepFreeze<T>(v: T, seen = new WeakSet<object>()): T {
  if (v === null || typeof v !== 'object' || seen.has(v as unknown as object)) return v;
  seen.add(v as unknown as object);
  for (const k of Object.getOwnPropertyNames(v)) {
    const d = Object.getOwnPropertyDescriptor(v, k);
    // An accessor could recompute per read; read once, and the frozen clone
    // below replaces it with a data property.
    if (d !== undefined && 'value' in d) deepFreeze((v as Record<string, unknown>)[k], seen);
  }
  return Object.freeze(v);
}

/** Structural clone through data properties only: accessors are collapsed to
 *  the single value they returned at snapshot time, so a getter cannot serve
 *  one thing to the digest and another to the judge. */
function frozenClone<T>(v: T, path = 'proposal', onStack = new WeakSet<object>()): T {
  if (v === null || typeof v !== 'object') return v;
  const obj = v as unknown as object;
  if (onStack.has(obj)) {
    // A cycle would recurse forever. A proposal/problem is a finite tree by
    // contract, so this is malformed input and refuses typed rather than
    // exhausting the stack.
    refuse('PROPOSAL-MALFORMED', `cyclic reference at ${path}; snapshot inputs must be finite trees`);
  }
  onStack.add(obj);
  const out = Array.isArray(v)
    ? Object.freeze(v.map((x, i) => frozenClone(x, `${path}[${i}]`, onStack)))
    : Object.freeze(Object.getOwnPropertyNames(v).reduce<Record<string, unknown>>((acc, k) => {
      acc[k] = frozenClone((v as Record<string, unknown>)[k], `${path}.${k}`, onStack);
      return acc;
    }, {}));
  onStack.delete(obj);
  return out as unknown as T;
}

function snapshotForMint(proposal: DeclarativeExtensionProposalV1, inst: JudgeProblemV1): MintSnapshot {
  // THE SNAPSHOT IS WHAT GETS MEASURED (banked red B2). Round 1 recorded a
  // snapshot and then handed the ORIGINAL mutable objects to the judge, so a
  // caller who mutated the problem after mint entry had a DIFFERENT problem
  // measured than the receipt attested to. These clones are what the judge
  // sees and what the token binds — one object, not two.
  const frozenProposal = deepFreeze(frozenClone(proposal));
  const frozenProblem = deepFreeze(frozenClone(inst));
  return Object.freeze({
    frozenProposal,
    frozenProblem,
    proposalDigest: proposalDigestOf(frozenProposal),
    definitionText: frozenProposal.definition === undefined ? 'NO-DEFINITION' : definitionText(frozenProposal.definition),
    instanceId: frozenProblem.instanceId,
    premises: Object.freeze([...frozenProblem.premises]),
    goal: frozenProblem.goal,
    problemDigest: problemDigestOf(frozenProblem),
    authorityDigest: registryDigest(),
    sourceDigest: sourceFreezeDigest(),
  });
}

function registerMint(
  session: RepresentationExtensionSession,
  snap: MintSnapshot,
  judgeIdentity: string,
  judgeConfig: Record<string, unknown>,
  res: ExtensionJudgementV1,
): void {
  mintSeq += 1;
  Object.freeze(res);
  MINTED_JUDGEMENTS.set(res, Object.freeze({
    mintId: `jmint-${String(mintSeq).padStart(4, '0')}-${crypto.createHash('sha256')
      .update(`${session.sessionId}|${snap.proposalDigest}|${mintSeq}`).digest('hex').slice(0, 10)}`,
    sessionRef: session,
    sessionId: session.sessionId,
    proposalDigest: snap.proposalDigest,
    definitionText: snap.definitionText,
    instanceId: snap.instanceId,
    premises: snap.premises,
    goal: snap.goal,
    problemDigest: snap.problemDigest,
    judgeConfigDigest: configDigestOf(judgeConfig),
    authorityDigest: snap.authorityDigest,
    sourceDigest: snap.sourceDigest,
    judgeIdentity,
    judgeConfig: Object.freeze({ ...judgeConfig }),
    components: Object.freeze({
      producesGoal: res.producesGoal,
      semanticallyJudgedSound: res.semanticallyJudgedSound,
      conservativeOnPinnedOriginal: res.conservativeOnPinnedOriginal,
    }),
    accepted: res.accepted,
  }));
}

/** Mint by ORDINARY SOLVING. The measurement is the lane's, called here so a
 *  caller can never substitute it; the returned object is the token. */
export async function mintJudgementBySolving(
  session: RepresentationExtensionSession,
  proposal: DeclarativeExtensionProposalV1,
  inst: JudgeProblemV1,
  budget: number,
): Promise<ExtensionJudgementV1> {
  requireGenuineSession(session);
  const snap = snapshotForMint(proposal, inst);
  // The FROZEN objects are measured. Nothing the caller still holds is read.
  const res = await measureBySolving(snap.frozenProposal, snap.frozenProblem, session, budget);
  registerMint(session, snap, 'math0-solving-judge(Math0Discovery+Z3)',
    { budget, searchSeed: 0x52305230, warmup: 'w/sym' }, res as ExtensionJudgementV1);
  return res as ExtensionJudgementV1;
}

/** Mint by PROGRAM CONSTRUCTION (the R0 commissioning judge). */
export async function mintJudgementByProgram(
  session: RepresentationExtensionSession,
  wrapper: { proposal: DeclarativeExtensionProposalV1; mutationLabel: string },
  inst: JudgeProblemV1 & { k: number },
): Promise<ExtensionJudgementV1> {
  requireGenuineSession(session);
  const snap = snapshotForMint(wrapper.proposal, inst);
  const frozenWrapper = Object.freeze({
    proposal: snap.frozenProposal, mutationLabel: wrapper.mutationLabel,
  });
  const res = await measureByProgram(
    frozenWrapper, snap.frozenProblem as JudgeProblemV1 & { k: number }, session);
  registerMint(session, snap, 'math0-program-judge(extensionProgramFor+Z3)',
    { k: inst.k }, res as ExtensionJudgementV1);
  return res as ExtensionJudgementV1;
}

// ── DEEP EXECUTABLE SCAN ────────────────────────────────────────────────────
// A proposal must be inert data. A function anywhere in its own structure —
// including nested, including behind an accessor — is refused. This is the
// structural reason a caller can no longer supply semantics.

function assertNoExecutable(value: unknown, at: string, seen: Set<object>): void {
  if (typeof value === 'function') {
    refuse('PROPOSAL-CARRIES-EXECUTABLE',
      `field '${at}' is executable; a proposal must be inert data and may only NAME a semantic family`);
  }
  if (typeof value !== 'object' || value === null) return;
  if (seen.has(value)) return;
  seen.add(value);
  for (const key of Object.getOwnPropertyNames(value)) {
    const desc = Object.getOwnPropertyDescriptor(value, key);
    if (desc === undefined) continue;
    if (typeof desc.get === 'function' || typeof desc.set === 'function') {
      refuse('PROPOSAL-CARRIES-EXECUTABLE',
        `field '${at}.${key}' is an accessor; a proposal must be inert data`);
    }
    assertNoExecutable(desc.value, `${at}.${key}`, seen);
  }
}

/** Validate, defensively copy and deeply freeze a definition before it crosses
 *  either the trial or admission boundary. A frozen receipt that retains the
 *  caller's nested object is only shallowly immutable: mutating that object
 *  would otherwise change the semantics after judgement. */
function snapshotDefinition(value: unknown, at = 'proposal.definition'): DefBody {
  if (typeof value !== 'object' || value === null) {
    refuse('PROPOSAL-MALFORMED', `${at} must be a definition node`);
  }
  const node = (value as { node?: unknown }).node;
  if (node === 'hole') {
    const index = (value as { index?: unknown }).index;
    if (index !== 0 && index !== 1) {
      refuse('PROPOSAL-MALFORMED', `${at}.index must be 0 or 1`);
    }
    return Object.freeze({ node: 'hole' as const, index });
  }
  if (node === 'const') {
    const constant = (value as { value?: unknown }).value;
    if (typeof constant !== 'number' || !Number.isFinite(constant)) {
      refuse('PROPOSAL-MALFORMED', `${at}.value must be a finite number`);
    }
    return Object.freeze({ node: 'const' as const, value: constant });
  }
  if (node === 'op') {
    const op = (value as { op?: unknown }).op;
    if (op !== 'add' && op !== 'sub' && op !== 'mul') {
      refuse('PROPOSAL-MALFORMED', `${at}.op is not in the frozen definition grammar`);
    }
    const branch = value as { l?: unknown; r?: unknown };
    return Object.freeze({
      node: 'op' as const,
      op,
      l: snapshotDefinition(branch.l, `${at}.l`),
      r: snapshotDefinition(branch.r, `${at}.r`),
    });
  }
  refuse('PROPOSAL-MALFORMED', `${at}.node is not a definition node`);
}

function proposalDigestOf(p: DeclarativeExtensionProposalV1): string {
  return crypto.createHash('sha256').update([
    p.kind, String(p.schemaVersion), p.extId, p.mutationLabel, p.familyId,
    p.definition === undefined ? 'NO-DEFINITION' : `DEFINITION:${definitionText(p.definition)}`,
    String(p.arity), p.duplicatedFrom, p.authorityDigest,
    p.provenance.pressureSpecies, p.provenance.resolutionRequestId, p.provenance.proposedByLane,
  ].join(' ')).digest('hex').slice(0, 32);
}

function receiptSnapshotOf(receipt: AdmissionReceiptV1): string {
  const definition = receipt.definition === undefined
    ? 'NO-DEFINITION'
    : `DEFINITION:${definitionText(receipt.definition)}`;
  return [
    receipt.receiptId, receipt.extId, receipt.familyId, receipt.authorityDigest,
    receipt.proposalDigest, definition, receipt.judgementMintId,
    receipt.judgeIdentity, receipt.sessionId,
    receipt.problemDigest, receipt.instanceId,
    receipt.judgeConfigDigest, receipt.sourceDigest,
  ].join('|');
}

// ── THE SESSION ─────────────────────────────────────────────────────────────

export interface RepresentationExtensionSession {
  readonly sessionId: string;
  /** Verify a judged proposal and mint a receipt. Refuses typed otherwise. */
  admit(proposal: DeclarativeExtensionProposalV1, judgement: ExtensionJudgementV1): AdmissionReceiptV1;
  /** Activate ONLY against a receipt this session issued (identity-checked). */
  activate(receipt: AdmissionReceiptV1): ActivationHandleV1;
  /** SCOPED TRIAL ACTIVATION — the only receipt-free path, and it exists
   *  because judging is circular otherwise: a receipt needs a judgement, and a
   *  judgement needs the extension live. The activation CANNOT outlive the
   *  callback (deactivated in `finally`, even on throw), so it can never
   *  become a durable capability. Everything else still applies: the proposal
   *  must be inert data naming a family the frozen authority knows. */
  trial<T>(proposal: DeclarativeExtensionProposalV1, body: () => Promise<T>): Promise<T>;
  deactivate(handle: ActivationHandleV1): boolean;
  isActive(extId: string): boolean;
  /** Deactivate everything this session admitted and refuse further use. */
  close(): void;
}

let SESSION_SEQ = 0;

export function openRepresentationExtensionSession(
  label = 'r0.5-session',
): RepresentationExtensionSession {
  SESSION_SEQ += 1;
  const sessionId = `${label}-${crypto.createHash('sha256').update(`${label}|${SESSION_SEQ}`).digest('hex').slice(0, 12)}`;

  // PRIVATE. Receipt validity is OBJECT IDENTITY in this set — a caller who
  // knows every hashing rule still cannot mint a member of it.
  const issued = new Set<AdmissionReceiptV1>();
  const issuedSnapshot = new Map<AdmissionReceiptV1, string>();
  const mine = new Set<string>();
  let closed = false;
  let receiptSeq = 0;

  const liveGuard = (): void => {
    if (closed) refuse('SESSION-CLOSED', `session ${sessionId} is closed`);
  };

  const session: RepresentationExtensionSession = {
    sessionId,

    admit(proposal, judgement): AdmissionReceiptV1 {
      liveGuard();
      if (proposal === null || typeof proposal !== 'object') {
        refuse('PROPOSAL-MALFORMED', 'proposal is not an object');
      }
      // 1. inert-data check FIRST — before anything reads a field.
      assertNoExecutable(proposal, 'proposal', new Set<object>());

      if (proposal.kind !== 'MATH0-REPRESENTATION-EXTENSION-PROPOSAL' || proposal.schemaVersion !== 1) {
        refuse('PROPOSAL-MALFORMED', `unexpected kind/schemaVersion: ${String(proposal.kind)}/${String(proposal.schemaVersion)}`);
      }
      if (typeof proposal.extId !== 'string' || proposal.extId.length === 0) {
        refuse('PROPOSAL-MALFORMED', 'extId must be a non-empty string');
      }
      if (proposal.arity !== 2) {
        refuse('PROPOSAL-MALFORMED', `arity ${String(proposal.arity)} is not supported (binary only)`);
      }
      // 2. the authority version must match.
      if (proposal.authorityDigest !== registryDigest()) {
        refuse('AUTHORITY-DIGEST-MISMATCH',
          `proposal binds authority ${proposal.authorityDigest}, live authority is ${registryDigest()}`);
      }
      // 3. the family must exist in the frozen authority. resolveDenotation is
      //    the only denotation source; it refuses typed for unknown names.
      if (proposal.definition === undefined && familyRole(proposal.familyId) === undefined) {
        refuse('FAMILY-NOT-IN-AUTHORITY',
          `'${proposal.familyId}' is not a member of the frozen math0 semantic-family authority`);
      }
      if (proposal.definition !== undefined && proposal.familyId !== DEFINED_SYMBOL_FAMILY) {
        refuse('PROPOSAL-MALFORMED',
          `a proposal carrying a definition must declare familyId '${DEFINED_SYMBOL_FAMILY}'`);
      }
      const definitionSnapshot = proposal.definition === undefined
        ? undefined
        : snapshotDefinition(proposal.definition);
      // 4a. H5-B — JUDGEMENT PROVENANCE. Only a judge-minted token admits.
      const mintMeta = judgement !== null && typeof judgement === 'object'
        ? MINTED_JUDGEMENTS.get(judgement) : undefined;
      if (mintMeta === undefined) {
        refuse('JUDGEMENT-NOT-JUDGE-MINTED',
          `proposal ${proposal.extId}: judgements are minted only by the named judges; caller-authored or structurally copied objects refuse`);
      }
      // IDENTITY, not the public id string (banked red A1). Two sessions can
      // be made to report the same sessionId; only one of them is this object.
      if (mintMeta.sessionRef !== session) {
        refuse('JUDGEMENT-SESSION-MISMATCH',
          `judgement ${mintMeta.mintId} was minted by a different session object (it reports id ${mintMeta.sessionId}, this session is ${sessionId})`);
      }
      if (mintMeta.proposalDigest !== proposalDigestOf(proposal)) {
        refuse('JUDGEMENT-PROPOSAL-MISMATCH',
          `judgement ${mintMeta.mintId} binds a different proposal/definition than the one being admitted`);
      }
      // NARROWED CLAIM (director requirement). The frozen authority is built at
      // module load and has no runtime mutator, so within one process this
      // branch is UNREACHABLE and no control exercises it. It is a CROSS-BUILD
      // binding only — it records which authority a token was minted under so a
      // receipt read later can be checked against the build that produced it.
      // It earns NO in-process evidential weight and must not be cited as a
      // live defence. The testable authority check is the PROPOSAL-side one
      // above, which a caller can and does fail (control C1c).
      if (mintMeta.authorityDigest !== registryDigest()) {
        refuse('AUTHORITY-DIGEST-MISMATCH',
          `judgement ${mintMeta.mintId} was minted under a different authority than is live`);
      }
      // 4b. only an ACCEPTED judgement earns a receipt.
      if (judgement.accepted !== true) {
        refuse('JUDGEMENT-NOT-ACCEPTED',
          `proposal ${proposal.extId} was not accepted by the judge; admission refused`);
      }
      // 4b. H5 CLOSURE — the aggregate must be ENTAILED by its components.
      // Before this check, admit() trusted `accepted: true` without reading
      // the three judgments it summarizes, so a receipt could embed
      // component-level assertions nobody established (fixer finding H5;
      // gated by both director instances). A summary that is not entailed by
      // its parts is refused typed. RESIDUAL, stated honestly: the components
      // themselves are still caller-asserted — binding them to a judge-issued
      // receipt is a further step this check does not take.
      for (const key of ['producesGoal', 'semanticallyJudgedSound', 'conservativeOnPinnedOriginal'] as const) {
        if (typeof mintMeta.components[key] !== 'boolean' || mintMeta.components[key] !== judgement[key]) {
          refuse('JUDGEMENT-INCONSISTENT',
            `judgement.${key} disagrees with its minted record — token integrity violated`);
        }
        if (typeof judgement[key] !== 'boolean') {
          refuse('JUDGEMENT-INCONSISTENT',
            `judgement.${key} is ${typeof judgement[key]}, not boolean — an aggregate cannot rest on absent components`);
        }
      }
      if (!(judgement.producesGoal && judgement.semanticallyJudgedSound && judgement.conservativeOnPinnedOriginal)) {
        refuse('JUDGEMENT-INCONSISTENT',
          `accepted=true is not entailed by its components (producesGoal=${judgement.producesGoal}, ` +
          `semanticallyJudgedSound=${judgement.semanticallyJudgedSound}, conservativeOnPinnedOriginal=${judgement.conservativeOnPinnedOriginal})`);
      }

      receiptSeq += 1;
      const receipt: AdmissionReceiptV1 = Object.freeze({
        kind: 'MATH0-REPRESENTATION-ADMISSION-RECEIPT' as const,
        receiptId: `rcpt-${crypto.createHash('sha256').update(`${sessionId}|${proposal.extId}|${receiptSeq}`).digest('hex').slice(0, 12)}`,
        extId: proposal.extId,
        familyId: proposal.familyId,
        authorityDigest: proposal.authorityDigest,
        proposalDigest: proposalDigestOf({
          ...proposal,
          ...(definitionSnapshot !== undefined ? { definition: definitionSnapshot } : {}),
        }),
        ...(definitionSnapshot !== undefined ? { definition: definitionSnapshot } : {}),
        sessionId,
        judgement: Object.freeze({ ...judgement }),
        judgementMintId: mintMeta.mintId,
        judgeIdentity: mintMeta.judgeIdentity,
        problemDigest: mintMeta.problemDigest,
        instanceId: mintMeta.instanceId,
        judgeConfigDigest: mintMeta.judgeConfigDigest,
        sourceDigest: mintMeta.sourceDigest,
      });
      issued.add(receipt);
      issuedSnapshot.set(receipt, receiptSnapshotOf(receipt));
      return receipt;
    },

    activate(receipt): ActivationHandleV1 {
      liveGuard();
      // IDENTITY, not shape. A structurally perfect forgery is not in the set.
      if (receipt === null || typeof receipt !== 'object' || !issued.has(receipt)) {
        refuse('RECEIPT-NOT-ISSUED-BY-SESSION',
          `this receipt was not issued by session ${sessionId}; activation refused`);
      }
      const snap = issuedSnapshot.get(receipt);
      if (snap !== receiptSnapshotOf(receipt)) {
        refuse('RECEIPT-TAMPERED', `receipt ${receipt.receiptId} no longer matches what this session issued`);
      }
      if (receipt.authorityDigest !== registryDigest()) {
        refuse('AUTHORITY-DIGEST-MISMATCH', `receipt binds a different authority version`);
      }
      if (ACTIVE.has(receipt.extId)) {
        refuse('EXTENSION-ALREADY-ACTIVE', `extension ${receipt.extId} is already active`);
      }
      ACTIVE.set(receipt.extId, {
        extId: receipt.extId,
        familyId: receipt.familyId,
        denotation: denotationFor(receipt.familyId, receipt.definition),
        ownerSessionId: sessionId,
        ...(receipt.definition !== undefined ? { definition: receipt.definition } : {}),
      });
      mine.add(receipt.extId);
      return Object.freeze({ extId: receipt.extId, receiptId: receipt.receiptId });
    },

    async trial<T>(proposal: DeclarativeExtensionProposalV1, body: () => Promise<T>): Promise<T> {
      liveGuard();
      assertNoExecutable(proposal, 'proposal', new Set<object>());
      if (proposal.authorityDigest !== registryDigest()) {
        refuse('AUTHORITY-DIGEST-MISMATCH',
          `proposal binds authority ${proposal.authorityDigest}, live authority is ${registryDigest()}`);
      }
      if (proposal.definition === undefined && familyRole(proposal.familyId) === undefined) {
        refuse('FAMILY-NOT-IN-AUTHORITY',
          `'${proposal.familyId}' is not a member of the frozen math0 semantic-family authority`);
      }
      if (proposal.definition !== undefined && proposal.familyId !== DEFINED_SYMBOL_FAMILY) {
        refuse('PROPOSAL-MALFORMED',
          `a proposal carrying a definition must declare familyId '${DEFINED_SYMBOL_FAMILY}'`);
      }
      const definitionSnapshot = proposal.definition === undefined
        ? undefined
        : snapshotDefinition(proposal.definition);
      if (ACTIVE.has(proposal.extId)) {
        refuse('EXTENSION-ALREADY-ACTIVE', `extension ${proposal.extId} is already active`);
      }
      ACTIVE.set(proposal.extId, {
        extId: proposal.extId,
        familyId: proposal.familyId,
        denotation: denotationFor(proposal.familyId, definitionSnapshot),
        ownerSessionId: sessionId,
        ...(definitionSnapshot !== undefined ? { definition: definitionSnapshot } : {}),
      });
      try {
        return await body();
      } finally {
        ACTIVE.delete(proposal.extId);
      }
    },

    deactivate(handle): boolean {
      liveGuard();
      if (handle === null || typeof handle !== 'object' || !mine.has(handle.extId)) return false;
      const removed = ACTIVE.delete(handle.extId);
      mine.delete(handle.extId);
      return removed;
    },

    isActive(extId): boolean {
      return mine.has(extId) && ACTIVE.has(extId);
    },

    close(): void {
      for (const extId of mine) ACTIVE.delete(extId);
      mine.clear();
      issued.clear();
      issuedSnapshot.clear();
      closed = true;
    },
  };
  // The ONLY way into this set. A session-shaped literal is not in it, so it
  // cannot mint — whatever `sessionId` it reports (banked red A1).
  GENUINE_SESSIONS.add(session);
  return session;
}

// ── THE CLOSED MUTATION SPACE (duplicate-and-mutate) ────────────────────────
// R0-ERA SCAFFOLDING, RETAINED DELIBERATELY AND PINNED BY CONTROL C1.
// The constructor duplicates the validated ADDITIVE constructor and mutates it
// across this closed set: the IDENTITY mutation (add), a near neighbour (sub),
// two genuinely new families (mul, pow), and two structural DECOYS. Members
// are now DECLARATIVE — they name a family, they do not carry a denotation —
// but the set is still HAND-WRITTEN and still contains the answer.
//
// This is the exact scaffolding R0.5 Phase 2 must remove, by replacing this
// array with a generic constructor-schema enumerator over the frozen
// authority. Until then, no origination claim is available.

export interface MutationCandidate {
  readonly label: string;
  readonly familyId: string;
  readonly isIdentityMutation: boolean;
}

export function closedMutationSpace(duplicatedFrom: 'makeAdd'): MutationCandidate[] {
  void duplicatedFrom;
  return [
    { label: 'identity(add)', familyId: 'math0.binary.add', isIdentityMutation: true },
    { label: 'neighbour(sub)', familyId: 'math0.binary.sub', isIdentityMutation: false },
    { label: 'family(mul)', familyId: 'math0.binary.mul', isIdentityMutation: false },
    { label: 'family(pow)', familyId: 'math0.binary.pow', isIdentityMutation: false },
    { label: 'decoy(project-left)', familyId: 'math0.binary.project-left', isIdentityMutation: false },
    { label: 'decoy(project-right)', familyId: 'math0.binary.project-right', isIdentityMutation: false },
  ];
}

// ── WITHDRAWN R0 SURFACE ────────────────────────────────────────────────────
// `registerExtension` / `deregisterExtension` / `clearExtensions` are GONE.
// They were the authority hole: a public mutator taking a caller-authored
// function with no admission token. Control C2 pinned that hole while it
// existed; it is now inverted to prove the hole is closed. Anything that needs
// an extension active must open a session and present a receipt.
