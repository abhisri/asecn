// run/goldHuntCandidateProviders.ts — B2 CANDIDATE PROVIDERS (Phases 2–3)
// (Sol MEGA directive 2026-07-10; design GOLD_HUNT_B2_PRODUCTION_SUBSTRATE_
// DESIGN.md §§5–9). Constructors in this file are used by development and
// candidate controls. The live PRODUCTION_PROVIDER_REGISTRY is separately
// fail-closed until a hash-bound promoted state and disjoint development
// utility corpus are supplied; a callable constructor is not readiness.
//
// REGIME-D INVARIANT (preregistration §2): generate consequences/candidates
// FORWARD from supplied premises/state → judge soundness/validity (the
// verifier/judge checks candidates; it never constructs them) → retain the
// FULL board (winners and losers). NO goal is posed; NO target is named; no
// rule-family labels, theorem names, or answer-bearing metadata reach any
// search mechanism (assertNoAnswerBearingPayload guards every pose).
//
// FROZEN-GRADIENT SEMANTICS (per directive): the Batch-1 selection gradient
// (0.5·crossN + 0.25·deOpac + 0.15·structNovelty + 0.1·compactness) is
// math0-NATIVE. Its `deOpac` feature (opaque-defined quantities) and its
// crossN constant-perturbation family have no defined semantics on classical
// formulas or finite games — so the gradient is NOT applied there (no new
// weights tuned, no target-aware proxy invented) and the condition-level
// status is MECHANISM_SEMANTICS_BLOCKED, recorded in MECHANISM_SEMANTICS
// below for the director packet. Full-board retention means the blocked
// ordering never reduces candidate coverage.

import { CorpusProvider, HuntPose, safeErrorText } from './goldHuntGateManifests';
import {
  Math0ForwardDriver, ForwardTask, ForwardDevelopmentUtility,
} from '../domains/math0/forwardDriver';
import { parseEquation, printEquation, MathEquation } from '../domains/math0/ast';
import { progEqToString } from '../domains/math0/primitives';
import { validateFiniteGame } from '../domains/gametheory/validate';
import { FOLD_GRAMMAR, applyFold, CandidateFold } from '../domains/gametheory/g1DominanceDiscovery';
import { NormalFormGame } from '../domains/gametheory/types';
import { TechniqueEntry } from '../core/techniqueLibrary';
import { discoverClassicalPrograms, CLASSICAL_REGIME_D_VERSION, SELECTION_RULE_ID } from './goldHuntRegimeDClassical';
import { discoverGtPrograms, GAMETHEORY_REGIME_D_VERSION } from './goldHuntRegimeDGametheory';
import { ProgramInterpreter } from '../core/primitiveDSL';
import { VerificationService } from '../core/verificationService';
import { createHash } from 'crypto';
import { ProgEq } from '../domains/math0/primitives';
import { interpretEq } from '../domains/math0/primitives';
import { snapshotProgEq } from '../domains/math0/discovery';
import { Math0Verifier } from '../domains/math0/verifier';

// ── condition-level mechanism-semantics record (design §6/§8; directive) ─────
export const MECHANISM_SEMANTICS: Readonly<Record<string, string>> = {
  math0: 'BATCH1-NATIVE DEVELOPMENT BASELINE (z3Budget 120, crossN {2,3,5,10}, ITERATE cap 16; Batch-1 validated on ONE pose/ONE tier). PRODUCTION-BINDING-REQUIRES a hash-bound promoted state plus a disjoint development-utility corpus; no production positive witness is claimed',
  classical: 'RUN-1 MECHANISM GAP OPEN (vision §C-PRE: minimal promoted-vocabulary adapter, pre-execution amendment, or typed stop — director options A/B/C in the decision packet). The goal-free program synthesizer built 2026-07-11 is RESEARCH-SPIKE / NOT-RUN1-INSTRUMENT (a NEW composition space = capability work); it closes no Run-1 gate. Frozen Batch-1 gradient remains MECHANISM_SEMANTICS_BLOCKED(deOpac); NO validated selection rule exists (the spike ranks; every row criterion-ineligible)',
  gametheory: 'RUN-1 MECHANISM GAP OPEN (same §C-PRE options). The abstract selector/rule generator built 2026-07-11 is RESEARCH-SPIKE / NOT-RUN1-INSTRUMENT (the eliminate->select composition space = capability work); it closes no Run-1 gate. Selector correctness is governed-judge-verified (verifyBestResponseSetCandidate); relation folds are execution-level only; NO validated selection rule exists',
  'cross-domain': 'inherits per-domain statuses; CROSS-PACK-COMPOSITION-UNAVAILABLE — no typed bridge exists between domain grammars; the condition honestly produces domain-local candidates while multiple packs are loaded',
};

// ── shared substrate (design §5) ──────────────────────────────────────────────

/** Pose payloads must be structural only. Any answer/goal-bearing key is a
 *  typed refusal — the scanner applies to the engine's own generated poses
 *  exactly as to external ones. */
const ANSWER_BEARING_KEYS = [
  'expected', 'expectedanswer', 'expectedoutput', 'expectedform', 'answer',
  'goal', 'target', 'conclusion', 'rule', 'rulename', 'theorem', 'label',
  'hint', 'hints', 'solution',
];
export function assertNoAnswerBearingPayload(payload: unknown, depth = 0): string | null {
  return assertNoAnswerBearingPayloadScoped(payload, [], depth);
}

/** ROLE-SCOPED variant (Option-B observation revision, design §17.2): for a
 *  goal-DIRECTED observation baseline, `conclusion` is the task statement,
 *  not an answer — the domain's own committed anti-cheat
 *  (assertNoOracleLeak) governs the built problem. `allowKeys` names the
 *  exact keys admissible for that baseline; every other answer-bearing key
 *  stays banned. GOLD_ELIGIBLE (discovery) paths pass an empty allowlist —
 *  their scan is UNCHANGED. */
export function assertNoAnswerBearingPayloadScoped(payload: unknown, allowKeys: ReadonlyArray<string>, depth = 0): string | null {
  if (depth > 8 || payload === null || typeof payload !== 'object') return null;
  try {
    for (const k of Object.keys(payload as Record<string, unknown>)) {
      const lower = k.toLowerCase();
      if (ANSWER_BEARING_KEYS.includes(lower) && !allowKeys.includes(lower)) return k;
      const hit = assertNoAnswerBearingPayloadScoped((payload as Record<string, unknown>)[k], allowKeys, depth + 1);
      if (hit) return hit;
    }
    return null;
  } catch { return '(unscannable payload)'; }
}

type AttemptResult = { status: string; candidate?: unknown };
type RawEmission = {
  domain: 'classical' | 'math0' | 'gametheory';
  representationKind: string;
  body: unknown;
  displayId?: string;
  provenance: { providerId: string; providerVersion: string; generationTraceRef?: string };
  judgeEvidence?: { decider: string; sound: boolean; note?: string };
  measurements?: {
    programComplexity?: number;
    searchCost?: Record<string, number>;
    substrateIds?: string[];
  };
  /** Concrete judge/application evidence carried outside candidate identity. */
  evidenceExamples?: unknown;
  /** Executor-visible selection result. Soundness and selection are distinct. */
  selection?: {
    status: string;
    ruleId?: string;
    /** Present for selected Math0 rows: fitness threshold or policy rescue. */
    mode?: 'threshold' | 'exploration-rescue';
    features?: Record<string, number>;
    reason?: string;
  };
};
/** Legacy non-math0 wrappers have no validated ranking rule; retain their
 * explicit select-all-sound behavior without applying it to math0. */
const passthroughSelection = (sound: boolean): NonNullable<RawEmission['selection']> => ({
  status: sound ? 'selected' : 'generated',
  ruleId: 'select-all-sound-passthrough-v0',
  ...(sound ? {} : { reason: 'not judge-accepted' }),
});

/** One pose can yield MANY raw candidates; the CorpusProvider.attempt contract
 *  carries one `candidate` slot per attempt, so providers emit a BATCH body:
 *  { kind: 'raw-candidate-batch', candidates: RawEmission[] } under the batch
 *  representation. The executor's admission treats the batch as the raw body;
 *  canonical identity derives from the batch's canonical content. Downstream
 *  evaluation unpacks batches via unpackBatch (exported). Winners AND losers
 *  are always in the batch (full-board retention). */
export interface RawCandidateBatch {
  kind: 'raw-candidate-batch';
  conditionMechanismSemantics: string;
  candidates: RawEmission[];
  /** Exact birth input for executable Math0 re-verification. */
  birth?: { poseId: string; premises: string[] };
  /** Present only when generation consumed a hash-bound promoted state. */
  substrate?: {
    stateId: string;
    stateSha256: string;
    componentHashes: PromotedMath0State['componentHashes'];
    reads: ReadonlyArray<{ id: string; orderedApplications: number; producedEquations: number }>;
  };
  utility?: {
    corpusId: string;
    corpusSha256: string;
    complete: boolean;
    eligibleCandidates: number;
    frontierComplete: boolean;
    evaluatedCandidates: number;
    verifierChecks: number;
    refusal?: string;
  };
}
export const unpackBatch = (body: unknown): RawEmission[] =>
  (body !== null && typeof body === 'object' && (body as { kind?: unknown }).kind === 'raw-candidate-batch'
    && Array.isArray((body as { candidates?: unknown }).candidates))
    ? (body as RawCandidateBatch).candidates : [];

export type SelectedMath0Candidate =
  | { ok: true; out: string; program: ProgEq; canonicalProgram: string }
  | { ok: false; refusal: string };

export interface ExpectedMath0BirthContext {
  poseId: string;
  premises: ReadonlyArray<string>;
}

/**
 * Executor-facing selected-candidate boundary. A board is not executable
 * merely because it contains a string called `prog`: exactly one row must be
 * selected, its AST must pass Math0 program capture, the canonical string must
 * bind to those exact bytes, execution must reproduce the recorded output on
 * the executor-owned birth context, and Z3 must freshly verify that output.
 *
 * This establishes executable soundness and internal binding. It does NOT
 * prove that a sound, input-equivalent replacement originated in the driver's
 * earlier run; that requires a future driver-minted run-provenance receipt.
 */
export async function extractSelectedMath0Candidate(
  batch: unknown,
  expectedBirth: ExpectedMath0BirthContext,
): Promise<SelectedMath0Candidate> {
  if (batch === null || typeof batch !== 'object') {
    return { ok: false, refusal: 'SELECTED-CANDIDATE-MALFORMED: batch is not an object' };
  }
  const birth = (batch as RawCandidateBatch).birth;
  if (birth === undefined || typeof birth.poseId !== 'string' || !Array.isArray(birth.premises)
      || !birth.premises.every((p) => typeof p === 'string')) {
    return { ok: false, refusal: 'SELECTED-CANDIDATE-BIRTH-CONTEXT-MISSING: exact premises are absent' };
  }
  if (birth.poseId !== expectedBirth.poseId
      || JSON.stringify(birth.premises) !== JSON.stringify(expectedBirth.premises)) {
    return { ok: false, refusal: 'SELECTED-CANDIDATE-BIRTH-CONTEXT-MISMATCH: batch differs from executor authority' };
  }
  const selected = unpackBatch(batch).filter((row) => row.domain === 'math0'
    && row.selection?.status === 'selected');
  if (selected.length !== 1) {
    return { ok: false, refusal: `SELECTED-CANDIDATE-CARDINALITY: expected 1, got ${selected.length}` };
  }
  const row = selected[0];
  if (row.judgeEvidence?.sound !== true || row.judgeEvidence.decider !== 'z3') {
    return { ok: false, refusal: 'SELECTED-CANDIDATE-UNJUDGED: selected row lacks exact z3 soundness' };
  }
  if (row.body === null || typeof row.body !== 'object') {
    return { ok: false, refusal: 'SELECTED-CANDIDATE-MALFORMED: body is not an object' };
  }
  const b = row.body as Record<string, unknown>;
  if (typeof b.out !== 'string' || typeof b.prog !== 'string') {
    return { ok: false, refusal: 'SELECTED-CANDIDATE-MALFORMED: out/prog strings are absent' };
  }
  const captured = snapshotProgEq(b.program);
  if (!captured.ok) {
    return { ok: false, refusal: `SELECTED-CANDIDATE-MALFORMED: ${captured.receipt.detail}` };
  }
  const canonicalProgram = progEqToString(captured.snapshot);
  if (canonicalProgram !== b.prog) {
    return { ok: false, refusal: 'SELECTED-CANDIDATE-BINDING-MISMATCH: program AST differs from canonical prog string' };
  }
  let premises: MathEquation[];
  try { premises = birth.premises.map(parseEquation); }
  catch (e) {
    return { ok: false, refusal: `SELECTED-CANDIDATE-BIRTH-CONTEXT-MALFORMED: ${safeErrorText(e).slice(0, 100)}` };
  }
  const produced = interpretEq(captured.snapshot, premises);
  if (produced === undefined || printEquation(produced) !== b.out) {
    return { ok: false, refusal: 'SELECTED-CANDIDATE-EXECUTION-MISMATCH: program does not produce the selected output from the bound birth premises' };
  }
  const verified = await new Math0Verifier().verify(birth.premises, b.out);
  if (verified.decider !== 'z3') {
    return { ok: false, refusal: `SELECTED-CANDIDATE-UNJUDGED: exact re-verification unavailable (${verified.decider})` };
  }
  if (!verified.ok) {
    return { ok: false, refusal: 'SELECTED-CANDIDATE-UNSOUND: exact re-verification rejected the selected output' };
  }
  return { ok: true, out: b.out, program: captured.snapshot, canonicalProgram };
}

const typedRefusalStatus = (why: string): AttemptResult => ({ status: `POSE-REFUSED: ${why}` });

// ── A. math0 provider (design §7 — faithful Batch-1 wrap) ─────────────────────

export const MATH0_CANDIDATE_PROVIDER_VERSION = '0.5.0-explicit-selection-policy';

export interface PromotedMath0State {
  schemaVersion: 1;
  stateId: string;
  componentHashes: {
    vocabularyRegistry: string;
    lawRegistry: string;
    licensedDefinitions: string;
    techniqueLibrary: string;
    grammarOptions: string;
  };
  techniques: ReadonlyArray<{
    id: string;
    program: ProgEq;
    programSha256: string;
  }>;
  stateSha256: string;
}

export interface Math0DevelopmentUtilityCorpus {
  schemaVersion: 1;
  corpusId: string;
  problems: ReadonlyArray<{
    id: string;
    familyId: string;
    premises: string[];
    goal: string;
  }>;
  candidateLimit: number;
  verifierBudget: number;
  corpusSha256: string;
}

const SHA256 = /^[a-f0-9]{64}$/;
const PROMOTED_COMPONENT_KEYS = [
  'grammarOptions',
  'lawRegistry',
  'licensedDefinitions',
  'techniqueLibrary',
  'vocabularyRegistry',
] as const;
const canonicalJson = (value: unknown): string => {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const o = value as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
};
const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
const freezeDeep = <T>(value: T): T => {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) freezeDeep(child);
    Object.freeze(value);
  }
  return value;
};
const stateHashPayload = (state: Omit<PromotedMath0State, 'stateSha256'>): unknown => ({
  schemaVersion: state.schemaVersion,
  stateId: state.stateId,
  componentHashes: state.componentHashes,
  techniques: state.techniques.map((t) => ({
    id: t.id,
    program: t.program,
    programSha256: t.programSha256,
  })),
});

/**
 * Build the only accepted promoted-state shape. Every executable program is
 * captured by the Math0 admission parser and every registry component must be
 * independently hash-bound. This does not invent the A-H state; callers must
 * supply those committed hashes and techniques.
 */
export function createPromotedMath0State(input: {
  stateId: string;
  componentHashes: PromotedMath0State['componentHashes'];
  techniques: ReadonlyArray<{ id: string; program: ProgEq }>;
}): PromotedMath0State {
  if (typeof input.stateId !== 'string' || input.stateId.trim().length === 0) {
    throw new Error('PROMOTED-STATE-INVALID: stateId must be non-empty');
  }
  if (input.componentHashes === null || typeof input.componentHashes !== 'object') {
    throw new Error('PROMOTED-STATE-INVALID: componentHashes must be an object');
  }
  const componentKeys = Object.keys(input.componentHashes).sort();
  if (JSON.stringify(componentKeys) !== JSON.stringify(PROMOTED_COMPONENT_KEYS)) {
    throw new Error(
      `PROMOTED-STATE-INVALID: componentHashes must contain exactly ${PROMOTED_COMPONENT_KEYS.join(',')}`,
    );
  }
  for (const [name, hash] of Object.entries(input.componentHashes)) {
    if (!SHA256.test(hash)) throw new Error(`PROMOTED-STATE-INVALID: ${name} is not sha256`);
  }
  if (!Array.isArray(input.techniques) || input.techniques.length === 0 || input.techniques.length > 64) {
    throw new Error('PROMOTED-STATE-INVALID: techniques must contain 1..64 entries');
  }
  const ids = new Set<string>();
  const techniques = input.techniques.map((t) => {
    if (typeof t.id !== 'string' || t.id.length === 0 || ids.has(t.id)) {
      throw new Error(`PROMOTED-STATE-INVALID: technique id '${String(t.id)}' absent or duplicate`);
    }
    ids.add(t.id);
    const captured = snapshotProgEq(t.program);
    if (!captured.ok) throw new Error(`PROMOTED-STATE-INVALID: ${t.id}: ${captured.receipt.detail}`);
    return freezeDeep({
      id: t.id,
      program: captured.snapshot,
      programSha256: sha256(canonicalJson(captured.snapshot)),
    });
  });
  const withoutHash = freezeDeep({
    schemaVersion: 1 as const,
    stateId: input.stateId,
    componentHashes: { ...input.componentHashes },
    techniques,
  });
  return freezeDeep({
    ...withoutHash,
    stateSha256: sha256(canonicalJson(stateHashPayload(withoutHash))),
  });
}

function capturePromotedMath0State(value: unknown): { ok: true; state: PromotedMath0State } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    return { ok: false, error: 'PROMOTED-STATE-MISSING: math0 production generation requires the frozen promoted state' };
  }
  try {
    const v = structuredClone(value) as Partial<PromotedMath0State>;
    if (v.schemaVersion !== 1 || typeof v.stateId !== 'string' || v.componentHashes === undefined || !Array.isArray(v.techniques)) {
      return { ok: false, error: 'PROMOTED-STATE-INVALID: incomplete schema' };
    }
    const rebuilt = createPromotedMath0State({
      stateId: v.stateId,
      componentHashes: v.componentHashes,
      techniques: v.techniques.map((t) => ({ id: t.id, program: t.program })),
    });
    if (typeof v.stateSha256 !== 'string' || v.stateSha256 !== rebuilt.stateSha256) {
      return { ok: false, error: 'PROMOTED-STATE-HASH-MISMATCH: recomputed state differs from declared stateSha256' };
    }
    for (let i = 0; i < rebuilt.techniques.length; i++) {
      if (v.techniques[i]?.programSha256 !== rebuilt.techniques[i].programSha256) {
        return { ok: false, error: `PROMOTED-STATE-HASH-MISMATCH: program hash differs for ${rebuilt.techniques[i].id}` };
      }
    }
    return { ok: true, state: rebuilt };
  } catch (e) {
    return { ok: false, error: `PROMOTED-STATE-INVALID: ${safeErrorText(e).slice(0, 120)}` };
  }
}

export function createMath0DevelopmentUtilityCorpus(input: {
  corpusId: string;
  problems: ReadonlyArray<{ id: string; familyId: string; premises: string[]; goal: string }>;
  candidateLimit?: number;
  verifierBudget?: number;
}): Math0DevelopmentUtilityCorpus {
  if (typeof input.corpusId !== 'string' || input.corpusId.length === 0) {
    throw new Error('UTILITY-CORPUS-INVALID: corpusId must be non-empty');
  }
  if (!Array.isArray(input.problems) || input.problems.length === 0 || input.problems.length > 64) {
    throw new Error('UTILITY-CORPUS-INVALID: problems must contain 1..64 rows');
  }
  const ids = new Set<string>();
  const problems = input.problems.map((p) => {
    if (typeof p.id !== 'string' || p.id.length === 0 || ids.has(p.id)
      || typeof p.familyId !== 'string' || p.familyId.length === 0
      || !Array.isArray(p.premises) || p.premises.length === 0
      || !p.premises.every((s: unknown) => typeof s === 'string')
      || typeof p.goal !== 'string') {
      throw new Error(`UTILITY-CORPUS-INVALID: malformed or duplicate row '${String(p.id)}'`);
    }
    ids.add(p.id);
    p.premises.forEach(parseEquation);
    parseEquation(p.goal);
    return freezeDeep({
      id: p.id,
      familyId: p.familyId,
      premises: p.premises.slice(),
      goal: p.goal,
    });
  });
  const candidateLimit = input.candidateLimit ?? 16;
  const verifierBudget = input.verifierBudget ?? 128;
  // Governed utility-measurement capacity is deliberately bounded to 1..64.
  // If a pose retains more than 64 judged-valid candidates within the
  // birth-verification budget, current production governance cannot measure
  // the complete retained frontier and must return UTILITY-INCOMPLETE.
  if (!Number.isSafeInteger(candidateLimit) || candidateLimit < 1 || candidateLimit > 64
    || !Number.isSafeInteger(verifierBudget) || verifierBudget < 1 || verifierBudget > 10_000) {
    throw new Error('UTILITY-CORPUS-INVALID: candidateLimit/verifierBudget outside governed bounds');
  }
  const payload = freezeDeep({
    schemaVersion: 1 as const,
    corpusId: input.corpusId,
    problems,
    candidateLimit,
    verifierBudget,
  });
  return freezeDeep({ ...payload, corpusSha256: sha256(canonicalJson(payload)) });
}

function captureUtilityCorpus(value: unknown): { ok: true; corpus: Math0DevelopmentUtilityCorpus } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    return { ok: false, error: 'UTILITY-CORPUS-MISSING: production selection requires a frozen disjoint development corpus' };
  }
  try {
    const v = structuredClone(value) as Partial<Math0DevelopmentUtilityCorpus>;
    if (v.schemaVersion !== 1 || typeof v.corpusId !== 'string' || !Array.isArray(v.problems)
        || v.candidateLimit === undefined || v.verifierBudget === undefined
        || typeof v.corpusSha256 !== 'string') {
      return { ok: false, error: 'UTILITY-CORPUS-INVALID: incomplete schema' };
    }
    const rebuilt = createMath0DevelopmentUtilityCorpus({
      corpusId: v.corpusId,
      problems: v.problems,
      candidateLimit: v.candidateLimit,
      verifierBudget: v.verifierBudget,
    });
    if (v.corpusSha256 !== rebuilt.corpusSha256) {
      return { ok: false, error: 'UTILITY-CORPUS-HASH-MISMATCH: recomputed corpus differs from declared corpusSha256' };
    }
    return { ok: true, corpus: rebuilt };
  } catch (e) {
    return { ok: false, error: `UTILITY-CORPUS-INVALID: ${safeErrorText(e).slice(0, 120)}` };
  }
}

export function deriveMath0Selection(input: {
  sound: boolean;
  isWinner: boolean;
  euceAllow?: boolean;
  euceExplorationRescue?: boolean;
  hasUtilityStage: boolean;
  score: number;
  crossN: number;
  euceScore?: number;
  utilityScore?: number;
  regimeRefusal?: string;
}): NonNullable<RawEmission['selection']> {
  const winnerRule = input.hasUtilityStage
    ? 'math0-development-utility-then-euce-v1'
    : 'math0-forward-gradient-euce-v1';
  if (!input.sound) {
    return {
      status: 'rejected-invalid',
      ruleId: 'math0-forward-gradient-euce-v1',
      reason: input.regimeRefusal ?? 'not judge-accepted',
    };
  }
  if (input.isWinner && input.euceAllow === true) {
    const mode = input.euceExplorationRescue === true
      ? 'exploration-rescue' as const
      : 'threshold' as const;
    return {
      status: 'selected',
      ruleId: winnerRule,
      mode,
      features: {
        score: input.score,
        crossN: input.crossN,
        euceScore: input.euceScore ?? 0,
        explorationRescue: mode === 'exploration-rescue' ? 1 : 0,
        ...(input.utilityScore !== undefined
          ? { developmentUtility: input.utilityScore }
          : {}),
      },
      ...(mode === 'exploration-rescue'
        ? { reason: 'valid candidate retained by the EUCE exploration policy below the fitness threshold' }
        : {}),
    };
  }
  if (input.isWinner) {
    return {
      status: 'rejected-fitness',
      ruleId: winnerRule,
      features: {
        score: input.score,
        crossN: input.crossN,
        euceScore: input.euceScore ?? 0,
      },
      reason: 'EUCE did not select this valid candidate',
    };
  }
  return {
    status: 'valid-not-selected',
    ruleId: 'math0-forward-gradient-euce-v1',
    features: { score: input.score, crossN: input.crossN },
  };
}

export function makeMath0CandidateProvider(
  conditionId: string,
  promotedState?: unknown,
  developmentUtilityCorpus?: unknown,
): CorpusProvider {
  const capturedState = capturePromotedMath0State(promotedState);
  const capturedUtility = captureUtilityCorpus(developmentUtilityCorpus);
  return {
    providerId: 'math0-forward-candidate', providerVersion: MATH0_CANDIDATE_PROVIDER_VERSION, conditionId,
    attempt: async (pose: HuntPose, seed: number): Promise<AttemptResult> => {
      try {
        if (!capturedState.ok) return { status: `PROVIDER-REFUSED: ${capturedState.error}` };
        if (!capturedUtility.ok) return { status: `PROVIDER-REFUSED: ${capturedUtility.error}` };
        const leak = assertNoAnswerBearingPayload(pose.payload);
        if (leak) return typedRefusalStatus(`answer-bearing payload key '${leak}'`);
        const p = pose.payload as { premises?: unknown } | null;
        if (!p || !Array.isArray(p.premises) || p.premises.length === 0 || !p.premises.every((s) => typeof s === 'string')) {
          return typedRefusalStatus('math0 pose payload requires premises: string[] (structural equations only)');
        }
        let premises: MathEquation[];
        try { premises = (p.premises as string[]).map((s) => parseEquation(s)); }
        catch (e) { return typedRefusalStatus(`unparseable math0 premise (${safeErrorText(e).slice(0, 60)})`); }
        // Batch-1 defaults VERBATIM (no option overrides — the frozen mechanism).
        const driver = new Math0ForwardDriver(0x64726976 + seed);   // seed enters via the driver's RNG slot
        const task: ForwardTask = { name: `${conditionId}-${pose.id}-s${seed}`, premises };
        const developmentUtility: ForwardDevelopmentUtility = {
            corpusId: capturedUtility.corpus.corpusId,
            corpusSha256: capturedUtility.corpus.corpusSha256,
            problems: capturedUtility.corpus.problems.map((problem) => ({
              id: problem.id,
              premises: problem.premises.map(parseEquation),
              goal: parseEquation(problem.goal),
            })),
            candidateLimit: capturedUtility.corpus.candidateLimit,
            verifierBudget: capturedUtility.corpus.verifierBudget,
          };
        const out = await driver.discover(task, {
          promotedPrograms: capturedState.state.techniques.map((t) => ({ id: t.id, program: t.program })),
          developmentUtility,
        });
        const winnerRow = out.winner
          ? out.board.find((row) => row.prog === progEqToString(out.winner!.prog)
            && row.out === printEquation(out.winner!.eq))
          : undefined;
        const batch: RawCandidateBatch = {
          kind: 'raw-candidate-batch',
          conditionMechanismSemantics: MECHANISM_SEMANTICS.math0,
          birth: { poseId: pose.id, premises: (p.premises as string[]).slice() },
          substrate: {
            stateId: capturedState.state.stateId,
            stateSha256: capturedState.state.stateSha256,
            componentHashes: capturedState.state.componentHashes,
            reads: out.substrateReads,
          },
          ...(out.utilityStage ? {
            utility: {
              corpusId: out.utilityStage.corpusId,
              corpusSha256: out.utilityStage.corpusSha256,
              complete: out.utilityStage.complete,
              eligibleCandidates: out.utilityStage.eligibleCandidates,
              frontierComplete: out.utilityStage.frontierComplete,
              evaluatedCandidates: out.utilityStage.evaluatedCandidates,
              verifierChecks: out.utilityStage.verifierChecks,
              ...(out.utilityStage.refusal ? { refusal: out.utilityStage.refusal } : {}),
            },
          } : {}),
          candidates: out.board.map((row) => {
            const isWinner = winnerRow !== undefined && row.out === winnerRow.out && row.prog === winnerRow.prog;
            const selection = deriveMath0Selection({
              sound: row.sound === true,
              isWinner,
              euceAllow: out.euceAllow,
              euceExplorationRescue: out.euceExplorationRescue,
              hasUtilityStage: out.utilityStage !== undefined,
              score: row.score,
              crossN: row.crossN,
              euceScore: out.euceScore,
              utilityScore: row.utilityScore,
              regimeRefusal: row.regimeRefusal,
            });
            return ({
            domain: 'math0', representationKind: 'math0-prog-equation',
            body: {
              out: row.out,
              prog: row.prog,
              program: structuredClone(row.program),
              birthRegime: row.birthRegime ?? null,
              circular: row.circular ?? false,
            },
            displayId: row.out,
            provenance: { providerId: 'math0-forward-candidate', providerVersion: MATH0_CANDIDATE_PROVIDER_VERSION, generationTraceRef: task.name },
            judgeEvidence: { decider: 'z3', sound: row.sound === true, ...(row.regimeRefusal ? { note: row.regimeRefusal } : {}) },
            selection,
            measurements: {
              searchCost: {
                z3Checks: out.z3Checks,
                utilityVerifierChecks: out.utilityStage?.verifierChecks ?? 0,
                uniqueValues: out.uniqueValues,
                uniqueCandidates: out.uniqueCandidates,
              },
              ...(row.substrateIds && row.substrateIds.length > 0 ? { substrateIds: row.substrateIds.slice() } : {}),
            },
            });
          }),
        };
        return { status: out.status === 'SELECTED' ? 'completed' : 'completed-no-candidate', candidate: batch };
      } catch (e) { return { status: `RUN-ERROR: ${safeErrorText(e).slice(0, 120)}` }; }
    },
  };
}

// ── B. classical provider (design §6 — goal-free forward over the PROMOTED grammar) ──

export const CLASSICAL_CANDIDATE_PROVIDER_VERSION = '0.1.0-candidate';
const CLASSICAL_BOUNDS = { maxPasses: 2, maxFacts: 64, maxDerived: 120, z3Budget: 120 };

/** The promoted technique snapshot is CONSTRUCTION INPUT (a frozen-mechanism
 *  input the B2 process pins) — the provider never conjures or mutates a
 *  library, and never calls any goal-directed route (runRound/attempt). */
export function makeClassicalCandidateProvider(
  conditionId: string,
  promotedSnapshot: ReadonlyArray<TechniqueEntry>,
  verification: VerificationService,
): CorpusProvider {
  const interpreter = new ProgramInterpreter();
  return {
    providerId: 'classical-forward-candidate', providerVersion: CLASSICAL_CANDIDATE_PROVIDER_VERSION, conditionId,
    attempt: async (pose: HuntPose, _seed: number): Promise<AttemptResult> => {
      try {
        const leak = assertNoAnswerBearingPayload(pose.payload);
        if (leak) return typedRefusalStatus(`answer-bearing payload key '${leak}'`);
        const p = pose.payload as { premises?: unknown } | null;
        if (!p || !Array.isArray(p.premises) || p.premises.length === 0 || !p.premises.every((s) => typeof s === 'string' && s.length > 0)) {
          return typedRefusalStatus('classical pose payload requires premises: string[] (formulas only — no conclusion field exists in this contract)');
        }
        const premises = p.premises as string[];
        const facts: string[] = [...premises];
        const seen = new Set<string>(facts);
        const active = promotedSnapshot.filter((t) => t.status === 'active' && t.technique.program !== undefined);
        const emissions: RawEmission[] = [];
        let z3Used = 0;
        // FORWARD generate: apply every promoted technique program over
        // ordered fact tuples (bounded); every NEW derived formula is a
        // candidate. Deterministic: fixed iteration order, no RNG.
        for (let pass = 0; pass < CLASSICAL_BOUNDS.maxPasses; pass++) {
          const frontier: string[] = [];
          for (const entry of active) {
            const arity = entry.technique.inputPatterns.length;
            if (arity < 1 || arity > 2) continue;                    // promoted grammar as-is; bounded arity
            const tuples: string[][] = arity === 1
              ? facts.map((f) => [f])
              : facts.flatMap((a) => facts.map((b) => [a, b]));
            for (const tuple of tuples) {
              if (emissions.length >= CLASSICAL_BOUNDS.maxDerived) break;
              let derived: string | null = null;
              try { derived = interpreter.execute(entry.technique.program!, tuple); } catch { derived = null; }
              if (!derived || seen.has(derived)) continue;
              seen.add(derived);
              // JUDGE (never construct): Z3 entailment premises ⊨ derived.
              let sound = false; let decider = 'unavailable'; let note: string | undefined;
              if (z3Used < CLASSICAL_BOUNDS.z3Budget) {
                z3Used++;
                try {
                  const v = await verification.verifyDerivation({ premises, conclusion: derived });
                  sound = v.valid === true; decider = String(v.verifier ?? 'z3');
                } catch (e) { note = `judge error: ${safeErrorText(e).slice(0, 60)}`; }
              } else { note = 'z3 budget exhausted — retained unjudged (typed)'; }
              emissions.push({
                domain: 'classical', representationKind: 'classical-derived-formula',
                body: { formula: derived, producingProgram: entry.technique.programString ?? entry.technique.id, fromArity: arity },
                displayId: derived,
                provenance: { providerId: 'classical-forward-candidate', providerVersion: CLASSICAL_CANDIDATE_PROVIDER_VERSION },
                judgeEvidence: { decider, sound, ...(note ? { note } : {}) },
                selection: passthroughSelection(sound),
                measurements: { searchCost: { pass: pass + 1, z3Used } },
              });
              if (sound && facts.length < CLASSICAL_BOUNDS.maxFacts) frontier.push(derived);
            }
          }
          if (frontier.length === 0) break;
          facts.push(...frontier);
        }
        const batch: RawCandidateBatch = {
          kind: 'raw-candidate-batch',
          conditionMechanismSemantics: MECHANISM_SEMANTICS.classical,
          candidates: emissions,
        };
        return { status: 'completed', candidate: batch };
      } catch (e) { return { status: `RUN-ERROR: ${safeErrorText(e).slice(0, 120)}` }; }
    },
  };
}

// ── C. game-theory provider (design §8 — promoted fold grammars, goal-free) ───

export const GAMETHEORY_CANDIDATE_PROVIDER_VERSION = '0.1.0-candidate';

export function makeGametheoryCandidateProvider(conditionId: string): CorpusProvider {
  return {
    providerId: 'gametheory-forward-candidate', providerVersion: GAMETHEORY_CANDIDATE_PROVIDER_VERSION, conditionId,
    attempt: async (pose: HuntPose, _seed: number): Promise<AttemptResult> => {
      try {
        const leak = assertNoAnswerBearingPayload(pose.payload);
        if (leak) return typedRefusalStatus(`answer-bearing payload key '${leak}'`);
        const p = pose.payload as { game?: unknown } | null;
        if (!p || p.game === undefined) return typedRefusalStatus('gametheory pose payload requires game: NormalFormGame (payoff structure only)');
        const validation = validateFiniteGame(p.game);
        if (!(validation as { ok?: boolean }).ok) {
          return typedRefusalStatus(`invalid finite game (${safeErrorText((validation as { error?: unknown }).error ?? validation).slice(0, 80)})`);
        }
        const game = p.game as NormalFormGame;
        const emissions: RawEmission[] = [];
        // FORWARD enumerate the PROMOTED G1 fold grammar over every
        // (player, ordered action pair); the DOMAIN JUDGE is the fold
        // application itself over full payoff comparisons. Judged-false
        // relations are retained (full board).
        for (const player of [0, 1] as const) {
          const n = game.actions[player].length;
          for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
            if (a === b) continue;
            for (const fold of FOLD_GRAMMAR as ReadonlyArray<CandidateFold>) {
              let holds = false; let note: string | undefined;
              try { holds = applyFold(fold, game, player, a, b); }
              catch (e) { note = `judge error: ${safeErrorText(e).slice(0, 60)}`; }
              emissions.push({
                domain: 'gametheory', representationKind: 'gametheory-fold-relation',
                body: { quantifier: fold.quantifier, comparator: fold.comparator, player, actionA: a, actionB: b, holds },
                displayId: `${fold.quantifier}-${fold.comparator}:p${player}:${a}>${b}`,
                provenance: { providerId: 'gametheory-forward-candidate', providerVersion: GAMETHEORY_CANDIDATE_PROVIDER_VERSION },
                judgeEvidence: { decider: 'gametheory-fold-judge', sound: holds, ...(note ? { note } : {}) },
                selection: passthroughSelection(holds),
              });
            }
          }
        }
        const batch: RawCandidateBatch = {
          kind: 'raw-candidate-batch',
          conditionMechanismSemantics: MECHANISM_SEMANTICS.gametheory,
          candidates: emissions,
        };
        return { status: 'completed', candidate: batch };
      } catch (e) { return { status: `RUN-ERROR: ${safeErrorText(e).slice(0, 120)}` }; }
    },
  };
}

// ── D. cross-domain provider (design §9 — multiple packs loaded, honestly) ────

export const CROSS_DOMAIN_CANDIDATE_PROVIDER_VERSION = '0.1.0-candidate';

export function makeCrossDomainCandidateProvider(
  conditionId: string,
  classicalSnapshot: ReadonlyArray<TechniqueEntry>,
  verification: VerificationService,
  math0State?: PromotedMath0State,
  math0UtilityCorpus?: Math0DevelopmentUtilityCorpus,
): CorpusProvider {
  const inner = {
    classical: makeClassicalCandidateProvider(conditionId, classicalSnapshot, verification),
    math0: makeMath0CandidateProvider(conditionId, math0State, math0UtilityCorpus),
    gametheory: makeGametheoryCandidateProvider(conditionId),
  };
  return {
    providerId: 'cross-domain-candidate', providerVersion: CROSS_DOMAIN_CANDIDATE_PROVIDER_VERSION, conditionId,
    attempt: async (pose: HuntPose, seed: number): Promise<AttemptResult> => {
      try {
        // round-9 §24 (I-K5): ROUTING CONSUMES the ruled envelope's TOP-LEVEL
        // domain ({id, payload, domain?} — validated at corpus load). After
        // routing, the domain-specific provider receives ONLY its declared
        // fields ({id, payload}) — the routing input is consumed here, never
        // forwarded, and payload-embedded domains are never routing authority.
        const d = (pose as { domain?: unknown }).domain;
        if (d !== 'classical' && d !== 'math0' && d !== 'gametheory') {
          return typedRefusalStatus('cross-domain pose requires the top-level routing domain: classical|math0|gametheory (ruled {id, payload, domain?} contract)');
        }
        const routed = Object.freeze({ id: pose.id, payload: pose.payload });
        const out = await inner[d].attempt(routed as HuntPose, seed);
        // Domain provenance is retained on every emission (each carries its
        // own domain); the batch is re-tagged with the cross-domain
        // semantics note incl. the composition boundary.
        const batch = out.candidate as RawCandidateBatch | undefined;
        if (batch && batch.kind === 'raw-candidate-batch') {
          return { status: out.status, candidate: { ...batch, conditionMechanismSemantics: MECHANISM_SEMANTICS['cross-domain'] } };
        }
        return out;
      } catch (e) { return { status: `RUN-ERROR: ${safeErrorText(e).slice(0, 120)}` }; }
    },
  };
}

// ── the CANDIDATE registry (design §13) — build/test-time ONLY ────────────────
//
// SEPARATE from PRODUCTION_PROVIDER_REGISTRY (whose math0 binding refuses
// without governed state/utility dependencies). Factories mirror its shape so the existing
// bindProviders/readiness injection seams consume them unchanged. Activation
// into production requires independent review + council records + director
// B2/B2b adoption — NOT this build.

export interface CandidateRegistryDeps {
  classicalSnapshot: ReadonlyArray<TechniqueEntry>;
  verification: VerificationService;
  math0State?: PromotedMath0State;
  math0UtilityCorpus?: Math0DevelopmentUtilityCorpus;
  /** injected promoted-rule prints for the gametheory Regime-D driver's
   *  KNOWN-PROMOTED marking (never hardcoded). */
  knownPromotedGtPrints?: ReadonlyArray<string>;
}

export function buildCandidateProviderRegistry(deps: CandidateRegistryDeps): ReadonlyMap<
  string,
  (m: { conditionId: string }, c: { conditionId: string }) => CorpusProvider
> {
  return new Map([
    ['math0-forward-candidate', (m: { conditionId: string }) => makeMath0CandidateProvider(m.conditionId, deps.math0State, deps.math0UtilityCorpus)],
    ['classical-forward-candidate', (m: { conditionId: string }) => makeClassicalCandidateProvider(m.conditionId, deps.classicalSnapshot, deps.verification)],
    ['gametheory-forward-candidate', (m: { conditionId: string }) => makeGametheoryCandidateProvider(m.conditionId)],
    ['cross-domain-candidate', (m: { conditionId: string }) => makeCrossDomainCandidateProvider(
      m.conditionId, deps.classicalSnapshot, deps.verification,
      deps.math0State, deps.math0UtilityCorpus,
    )],
    // NOTE (vision §C-PRE, 2026-07-11): the two Regime-D generators are
    // RESEARCH-SPIKE / NOT-RUN1-INSTRUMENT and are DELIBERATELY NOT in this
    // B2 registry — they close no Run-1 mechanism gate. They stay runnable
    // via their make*RegimeDProvider factories + controls on this branch.
  ]);
}


// ── E/F. REGIME-D providers (goal-free abstraction generators; the drivers) ──
// (design GOLD_HUNT_REGIME_D_EQUIVALENTS_DESIGN.md §§3–5; identity = the
// abstract program; concrete applications/contexts = evidence, never body.)

const strataSelection = (stratum: string, ruleId: string, features: Record<string, number>, reasons: string[]) => ({
  status: stratum, ruleId, features,
  ...(reasons.length > 0 ? { reason: reasons.join(' | ').slice(0, 300) } : {}),
});

export function makeClassicalRegimeDProvider(
  conditionId: string,
  promotedSnapshot: ReadonlyArray<TechniqueEntry>,
  verification: VerificationService,
): CorpusProvider {
  return {
    providerId: 'classical-regime-d-candidate', providerVersion: CLASSICAL_REGIME_D_VERSION, conditionId,
    attempt: async (pose: HuntPose, seed: number): Promise<AttemptResult> => {
      try {
        const leak = assertNoAnswerBearingPayload(pose.payload);
        if (leak) return typedRefusalStatus(`answer-bearing payload key '${leak}'`);
        const p = pose.payload as { premises?: unknown } | null;
        if (!p || !Array.isArray(p.premises) || p.premises.length === 0 || !p.premises.every((s) => typeof s === 'string' && s.length > 0)) {
          return typedRefusalStatus('classical pose payload requires premises: string[] (no goal/target field exists in this contract)');
        }
        const out = await discoverClassicalPrograms({
          premises: p.premises as string[], seed,
          promotedSnapshot, verification,
        });
        const batch: RawCandidateBatch = {
          kind: 'raw-candidate-batch',
          conditionMechanismSemantics: MECHANISM_SEMANTICS.classical,
          candidates: out.board.map((c) => ({
            domain: 'classical', representationKind: 'classical-program-abstraction',
            body: { program: c.programPrint, arity: c.arity },
            displayId: c.programPrint,
            provenance: { providerId: 'classical-regime-d-candidate', providerVersion: CLASSICAL_REGIME_D_VERSION },
            judgeEvidence: { decider: 'z3', sound: c.stratum !== 'generated' },
            selection: strataSelection(c.stratum, SELECTION_RULE_ID, c.features, c.reasons),
            measurements: { searchCost: { soundApplications: c.soundApplications, z3ChecksBatch: out.z3Checks, seedOffset: out.seedOffset } },
            evidenceExamples: c.applications.slice(0, 6),
          })),
        };
        return { status: 'completed', candidate: batch };
      } catch (e) { return { status: `RUN-ERROR: ${safeErrorText(e).slice(0, 120)}` }; }
    },
  };
}

export function makeGametheoryRegimeDProvider(
  conditionId: string,
  knownPromotedPrints: ReadonlyArray<string> = [],
): CorpusProvider {
  return {
    providerId: 'gametheory-regime-d-candidate', providerVersion: GAMETHEORY_REGIME_D_VERSION, conditionId,
    attempt: async (pose: HuntPose, seed: number): Promise<AttemptResult> => {
      try {
        const leak = assertNoAnswerBearingPayload(pose.payload);
        if (leak) return typedRefusalStatus(`answer-bearing payload key '${leak}'`);
        const p = pose.payload as { game?: unknown } | null;
        if (!p || p.game === undefined) return typedRefusalStatus('gametheory pose payload requires game: NormalFormGame (structure only)');
        const out = discoverGtPrograms({ game: p.game, seed, knownPromotedPrints });
        if (out.status === 'REFUSED') return typedRefusalStatus(out.refusal);
        const batch: RawCandidateBatch = {
          kind: 'raw-candidate-batch',
          conditionMechanismSemantics: MECHANISM_SEMANTICS.gametheory,
          candidates: out.board.map((c) => ({
            domain: 'gametheory', representationKind: 'gametheory-program-abstraction',
            body: { program: c.programPrint, kind: c.kind },
            displayId: c.programPrint,
            provenance: { providerId: 'gametheory-regime-d-candidate', providerVersion: GAMETHEORY_REGIME_D_VERSION },
            // HONEST DECIDER: selectors carry the governed judge; folds are
            // execution-level only (correctness unvalidated). sound = the
            // INDEPENDENT authority verified it, never mere execution.
            judgeEvidence: {
              decider: c.correctnessAuthority,
              sound: c.stratum === 'governed-correct' || c.stratum === 'ranked',
            },
            selection: strataSelection(c.stratum, SELECTION_RULE_ID, c.features, c.reasons),
            measurements: { searchCost: { nonVacuousJudgments: c.nonVacuousJudgments, seedOffset: out.seedOffset } },
            evidenceExamples: [
              ...(c.eliminationEvidence ?? []).map((e) => ({
                stage: 'elimination',
                preReductionGame: c.eliminationContext,
                claim: { player: e.player, dominating: e.dominating, dominated: e.dominated },
                verdict: e.verdict,
                judgment: e.judgment,
              })),
              ...c.contexts.slice(0, 8).map((e) => ({ stage: 'selector', ...e })),
            ],
          })),
        };
        return { status: 'completed', candidate: batch };
      } catch (e) { return { status: `RUN-ERROR: ${safeErrorText(e).slice(0, 120)}` }; }
    },
  };
}
