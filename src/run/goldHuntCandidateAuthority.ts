// run/goldHuntCandidateAuthority.ts — CANDIDATE-RESULT AUTHORITY (B2 Phase 1)
// (Sol MEGA directive 2026-07-10; design: GOLD_HUNT_B2_PRODUCTION_SUBSTRATE_
// DESIGN.md §§2–4, §11, §15). SPIKE-BRANCH-ONLY · BUILT_SELF_TESTED ·
// awaiting independent validation.
//
// THE CORRECTION: a provider may return only a RAW candidate/evidence record
// (RawHuntCandidate). It may NEVER return criteriaPassed / resultClass / any
// per-criterion pass flag — those are computed ONLY by the executor-side
// CandidateEvaluationAuthority, ONLY after all 48 scheduled runs completed
// validly, against the FROZEN references (novelty inventory, held-out gates,
// isolated-admission consumption, paired benchmark runs). Missing evaluator
// adapters/freezes → typed EVALUATION-INCOMPLETE → INFRASTRUCTURE_BLOCKED —
// never a silent fallback to provider data, never counted as 0/4.

import * as crypto from 'crypto';
import { CandidateVerdict } from './gold_hunt_dryrun';
import { safeErrorText, deepFreeze } from './goldHuntGateManifests';

// ── the raw candidate contract (design §3) ────────────────────────────────────

export interface RawHuntCandidate {
  conditionId: string;
  seed: number;
  poseId: string;
  domain: 'classical' | 'math0' | 'gametheory';
  representationKind: string;
  body: unknown;                         // STRICT JSON DATA only (validated)
  displayId?: string;                    // provider label — NEVER identity/authority
  provenance: { providerId: string; providerVersion: string; generationTraceRef?: string };
  judgeEvidence?: { decider: string; sound: boolean; note?: string };
  measurements?: { programComplexity?: number; searchCost?: Record<string, number> };
  /** Regime-D strata: the driver's declared-frozen selection outcome for this
   *  row (generated/judge-accepted/selected/eligible + rule id + features).
   *  MECHANISM output under a validated rule — never a criteria claim. */
  selection?: { status: string; ruleId?: string; features?: Record<string, number>; reason?: string };
  /** Concrete application evidence (examples/tuples/contexts) — strict JSON,
   *  NEVER part of canonical identity (identity = domain+representation+body). */
  evidenceExamples?: unknown;
}

/** Sol boundary finding 2 — STRICT JSON DATA admission: finite numbers,
 *  strings, booleans, null, arrays, plain-prototype objects with data
 *  properties only. Refuses non-finite numbers, Map/Set/Date/RegExp and any
 *  custom prototype, functions, symbols, bigint, accessor properties, and
 *  cycles. Total (never throws). */
export function strictJsonDataError(x: unknown, seen = new Set<object>(), depth = 0): string | null {
  try {
    if (depth > 32) return 'nesting too deep';
    if (x === null) return null;
    const t = typeof x;
    if (t === 'string' || t === 'boolean') return null;
    if (t === 'number') return Number.isFinite(x as number) ? null : `non-finite number (${String(x)})`;
    if (t === 'undefined') return 'undefined is not JSON data';
    if (t === 'function' || t === 'symbol' || t === 'bigint') return `${t} is not JSON data`;
    const o = x as object;
    if (seen.has(o)) return 'cyclic reference';
    seen.add(o);
    if (Array.isArray(o)) {
      for (const v of o) { const e = strictJsonDataError(v, seen, depth + 1); if (e) return e; }
      seen.delete(o);
      return null;
    }
    const proto = Object.getPrototypeOf(o);
    if (proto !== Object.prototype && proto !== null) return `custom prototype (${o.constructor?.name ?? 'unknown'}) is not plain JSON data`;
    for (const k of Object.keys(o)) {
      const desc = Object.getOwnPropertyDescriptor(o, k);
      if (!desc || desc.get !== undefined || desc.set !== undefined) return `accessor property '${k}' is not plain data`;
      const e = strictJsonDataError(desc.value, seen, depth + 1); if (e) return e;
    }
    seen.delete(o);
    return null;
  } catch (e) { return `unscannable value (${safeErrorText(e).slice(0, 60)})`; }
}

/** Self-assessment keys a provider may NEVER emit (case-insensitive, deep). */
export const BANNED_CANDIDATE_KEYS: ReadonlyArray<string> = [
  'criteriapassed', 'resultclass', 'noveltypass', 'generalizationpass',
  'compositionpass', 'costreductionpass', 'criteria', 'passes',
  'goldstandard', 'selfscore',
];

const RAW_DOMAINS = new Set(['classical', 'math0', 'gametheory']);
const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0;

/** Deep banned-key scan. Total: unreadable structures are themselves a
 *  violation (fail-closed), never an escape. Depth/width bounded. */
export function findBannedKey(x: unknown, depth = 0): string | null {
  if (depth > 12 || x === null || typeof x !== 'object') return null;
  try {
    const keys = Object.keys(x as Record<string, unknown>);
    for (const k of keys) {
      if (BANNED_CANDIDATE_KEYS.includes(k.toLowerCase())) return k;
    }
    for (const k of keys.slice(0, 256)) {
      let v: unknown;
      try { v = (x as Record<string, unknown>)[k]; } catch { return `${k} (unreadable accessor)`; }
      const hit = findBannedKey(v, depth + 1);
      if (hit) return hit;
    }
    return null;
  } catch (e) {
    return `(unscannable candidate: ${safeErrorText(e).slice(0, 60)})`;
  }
}

export type AdmitOutcome =
  | { ok: true; candidate: RawHuntCandidate }
  | { ok: false; refusal: string };

export interface ExecutorBinding { providerId: string; providerVersion: string }
export interface AdmitOpts { expectedDomains?: ReadonlyArray<string> }

/** TOTAL admission of a provider-returned raw candidate. Guarded reads; the
 *  executor supplies the trusted cell indices AND the provider binding
 *  (provenance claims never bind — Sol boundary finding 1). */
export function admitRawCandidate(
  raw: unknown,
  cell: { conditionId: string; seed: number; poseId: string },
  bound?: ExecutorBinding,
  opts?: AdmitOpts,
): AdmitOutcome {
  try {
    if (raw === null || typeof raw !== 'object') {
      return { ok: false, refusal: `raw candidate must be a non-null object (got ${safeErrorText(raw)})` };
    }
    const banned = findBannedKey(raw);
    if (banned) {
      return { ok: false, refusal: `raw candidate carries a SELF-ASSESSMENT field '${banned}' — providers never score criteria; the executor-side evaluation authority is the only verdict source` };
    }
    const r = raw as Record<string, unknown>;
    let domain: unknown; let repKind: unknown; let body: unknown; let displayId: unknown;
    let provenance: unknown; let judgeEvidence: unknown; let measurements: unknown; let selection: unknown; let evidenceExamples: unknown;
    try {
      domain = r.domain; repKind = r.representationKind; body = r.body;
      displayId = r.displayId; provenance = r.provenance;
      judgeEvidence = r.judgeEvidence; measurements = r.measurements; selection = r.selection; evidenceExamples = r.evidenceExamples;
    } catch (e) {
      return { ok: false, refusal: `raw candidate fields unreadable (${safeErrorText(e)})` };
    }
    if (!isStr(domain) || !RAW_DOMAINS.has(domain)) {
      return { ok: false, refusal: `raw candidate domain must be classical|math0|gametheory (got ${safeErrorText(domain)})` };
    }
    if (!isStr(repKind)) return { ok: false, refusal: 'raw candidate representationKind must be a non-empty string' };
    if (body === undefined) return { ok: false, refusal: 'raw candidate body is required (the canonicalizable candidate content)' };
    // Sol boundary finding 2: STRICT JSON DATA only — body + optional metadata.
    for (const [what, v] of [['body', body], ['judgeEvidence', judgeEvidence], ['measurements', measurements], ['selection', selection], ['evidenceExamples', evidenceExamples]] as Array<[string, unknown]>) {
      if (v === undefined || v === null) continue;
      const jerr = strictJsonDataError(v);
      if (jerr) return { ok: false, refusal: `raw candidate ${what} is not strict JSON data: ${jerr}` };
    }
    if (provenance === null || typeof provenance !== 'object'
      || !isStr((provenance as Record<string, unknown>).providerId)
      || !isStr((provenance as Record<string, unknown>).providerVersion)) {
      return { ok: false, refusal: 'raw candidate provenance{providerId, providerVersion} is required' };
    }
    // Sol boundary finding 1: EXECUTOR-BOUND provenance — provider claims
    // never bind; the binding comes from the executor's registry resolution.
    if (bound) {
      const pid = (provenance as { providerId: string }).providerId;
      const pver = (provenance as { providerVersion: string }).providerVersion;
      if (pid !== bound.providerId || pver !== bound.providerVersion) {
        return { ok: false, refusal: `candidate provenance (${pid}@${pver}) disagrees with the executor's provider binding (${bound.providerId}@${bound.providerVersion}) — typed refusal` };
      }
    }
    if (opts?.expectedDomains && !opts.expectedDomains.includes(domain as string)) {
      return { ok: false, refusal: `candidate domain '${safeErrorText(domain)}' is outside the condition's expected domain set [${opts.expectedDomains.join(', ')}]` };
    }
    // SNAPSHOT: the admitted record is OURS (structured clone of validated
    // parts; cell indices from the EXECUTOR, never provider-claimed).
    const admitted: RawHuntCandidate = {
      conditionId: cell.conditionId, seed: cell.seed, poseId: cell.poseId,
      domain: domain as RawHuntCandidate['domain'],
      representationKind: repKind,
      body: structuredClone(body),
      ...(isStr(displayId) ? { displayId } : {}),
      provenance: {
        providerId: (provenance as { providerId: string }).providerId,
        providerVersion: (provenance as { providerVersion: string }).providerVersion,
        ...(isStr((provenance as Record<string, unknown>).generationTraceRef)
          ? { generationTraceRef: (provenance as { generationTraceRef: string }).generationTraceRef } : {}),
      },
      ...(judgeEvidence !== null && typeof judgeEvidence === 'object'
        ? { judgeEvidence: structuredClone(judgeEvidence) as RawHuntCandidate['judgeEvidence'] } : {}),
      ...(measurements !== null && typeof measurements === 'object'
        ? { measurements: structuredClone(measurements) as RawHuntCandidate['measurements'] } : {}),
      ...(selection !== null && typeof selection === 'object' && isStr((selection as Record<string, unknown>).status)
        ? { selection: structuredClone(selection) as RawHuntCandidate['selection'] } : {}),
      ...(evidenceExamples !== undefined && evidenceExamples !== null
        ? { evidenceExamples: structuredClone(evidenceExamples) } : {}),
    };
    return { ok: true, candidate: deepFreeze(admitted) };
  } catch (e) {
    return { ok: false, refusal: `raw candidate admission failed (${safeErrorText(e)})` };
  }
}

export type AdmitReturnOutcome =
  | { ok: true; candidates: RawHuntCandidate[] }
  | { ok: false; refusal: string };

/** Batch-aware admission: providers may return ONE raw candidate or a
 *  `raw-candidate-batch` (full-board retention emits many per pose). Every
 *  member passes the same admission authority; one violation refuses the
 *  whole return (typed). Total. */
export function admitCandidateReturn(
  raw: unknown,
  cell: { conditionId: string; seed: number; poseId: string },
  bound?: ExecutorBinding,
  opts?: AdmitOpts,
): AdmitReturnOutcome {
  try {
    const banned = findBannedKey(raw);
    if (banned) return { ok: false, refusal: `candidate return carries a SELF-ASSESSMENT field '${banned}' — providers never score criteria` };
    if (raw !== null && typeof raw === 'object' && (raw as { kind?: unknown }).kind === 'raw-candidate-batch') {
      const arr = (raw as { candidates?: unknown }).candidates;
      if (!Array.isArray(arr)) return { ok: false, refusal: 'raw-candidate-batch requires a candidates[] array' };
      const out: RawHuntCandidate[] = [];
      for (const item of arr) {
        // round-8 R8-3: bound/opts were silently DROPPED here — the
        // executor-binding and expected-domain checks never ran for batch
        // members. Forwarded now (and below for the single path).
        const a = admitRawCandidate(item, cell, bound, opts);
        if (!a.ok) return a;
        out.push(a.candidate);
      }
      return { ok: true, candidates: out };
    }
    const a = admitRawCandidate(raw, cell, bound, opts);
    return a.ok ? { ok: true, candidates: [a.candidate] } : a;
  } catch (e) {
    return { ok: false, refusal: `candidate return admission failed (${safeErrorText(e)})` };
  }
}

// ── observation admission (Option-B observation revision, design §17.5) ──────

export type ObservationCategory =
  | 'SOLVED_BY_EXISTING_BASELINE' | 'WALL_FROM_EXISTING_BASELINE'
  | 'UNDECIDED_BY_EXISTING_BASELINE' | 'MECHANISM_UNAVAILABLE';
export type ObserverClass =
  | 'EXISTING_SPINE_BASELINE_OBSERVER' | 'EXISTING_SPINE_ROUTING_OBSERVER'
  | 'MECHANISM_UNAVAILABLE_OBSERVER';

/** The strict machine-readable observation outcome (Sol R5). Observation
 *  runners emit these and NEVER a RawHuntCandidate; observations never enter
 *  criterion evaluation or the candidate result classes. */
export interface ObservationRecord {
  conditionId: string;
  seed: number;
  poseId: string;
  observerId: string;
  observerVersion: string;
  observerClass: ObserverClass;
  nativeDomain: string;
  nativeStatus: string;
  spineVerdict: 'solved' | 'wall' | 'undecided' | 'not-executed';
  wallTag: string | null;
  /** bounded evidence snapshot or reference (strict-JSON string) */
  evidence: string | null;
  contextSource: string;
  /** configuration/context semantic sha256 */
  contextHash: string;
  elapsedMs: number;
  candidateEligibility: 'OBSERVATION_ONLY';
  criterionEligible: false;
  /** DERIVED — the executor re-derives and refuses a mismatch (never trusted). */
  observationCategory: ObservationCategory;
  routing?: { routedDomain: string; routingSucceeded: boolean; requiredCrossPackRepresentation: boolean };
  techniqueEvidence?: { newTechniquePromoted: boolean; techniqueId: string | null };
  costCounters?: Record<string, number>;
  rung?: string;
}

export type AdmitObservationOutcome =
  | { ok: true; observation: ObservationRecord }
  | { ok: false; refusal: string };

const OBSERVER_CLASSES: ReadonlySet<string> = new Set(
  ['EXISTING_SPINE_BASELINE_OBSERVER', 'EXISTING_SPINE_ROUTING_OBSERVER', 'MECHANISM_UNAVAILABLE_OBSERVER']);
const SPINE_VERDICTS: ReadonlySet<string> = new Set(['solved', 'wall', 'undecided', 'not-executed']);

/** P7 exactness (Sol, 2026-07-11): observerId ↔ permitted observerClass. */
const OBSERVER_ID_TO_CLASS: ReadonlyMap<string, ObserverClass> = new Map([
  ['existing-spine-baseline-observer', 'EXISTING_SPINE_BASELINE_OBSERVER'],
  ['existing-spine-routing-observer', 'EXISTING_SPINE_ROUTING_OBSERVER'],
  ['mechanism-unavailable-observer', 'MECHANISM_UNAVAILABLE_OBSERVER'],
  ['cross-domain-routing-unavailable-observer', 'MECHANISM_UNAVAILABLE_OBSERVER'],
]);
/** P7 exactness: condition ↔ permitted observer ids (the routing observer is
 *  cross-domain-only; the baseline observer never runs cross-domain; the
 *  generic fallback stays legal per pose on any observation condition). */
const CONDITION_TO_OBSERVER_IDS: ReadonlyMap<string, ReadonlyArray<string>> = new Map([
  ['classical', ['existing-spine-baseline-observer', 'mechanism-unavailable-observer']],
  ['gametheory', ['existing-spine-baseline-observer', 'mechanism-unavailable-observer']],
  ['cross-domain', ['existing-spine-routing-observer', 'cross-domain-routing-unavailable-observer', 'mechanism-unavailable-observer']],
]);
/** P7: bounded evidence — refuse anything past this. */
export const MAX_OBSERVATION_EVIDENCE_CHARS = 4096;

/** The EXECUTOR-side category derivation — the single authority (Sol R5:
 *  categories are never trusted from the emitter). */
export function deriveObservationCategory(spineVerdict: string, nativeStatus: string): ObservationCategory {
  if (nativeStatus === 'observed-mechanism-unavailable') return 'MECHANISM_UNAVAILABLE';
  if (spineVerdict === 'solved') return 'SOLVED_BY_EXISTING_BASELINE';
  if (spineVerdict === 'wall') return 'WALL_FROM_EXISTING_BASELINE';
  return 'UNDECIDED_BY_EXISTING_BASELINE';
}

/** TOTAL admission of an observation return (mirror of candidate admission):
 *  strict JSON data; EXECUTOR-BOUND cell identity; eligibility literals;
 *  verdict/wallTag consistency; the banned self-assessment scan (no
 *  criterion claim can ride an observation); category RE-DERIVED, mismatch
 *  refused. A violation is a typed refusal → RUN-FAILED upstream. */
export function admitObservationReturn(
  raw: unknown,
  cell: { conditionId: string; seed: number; poseId: string },
  bound?: ExecutorBinding,
): AdmitObservationOutcome {
  try {
    if (raw === null || typeof raw !== 'object') {
      return { ok: false, refusal: `observation must be a non-null object (got ${safeErrorText(raw)})` };
    }
    const banned = findBannedKey(raw);
    if (banned) return { ok: false, refusal: `observation carries a SELF-ASSESSMENT field '${banned}' — observation records never score criteria` };
    const jerr = strictJsonDataError(raw);
    if (jerr) return { ok: false, refusal: `observation is not strict JSON data: ${jerr}` };
    const o = raw as Record<string, unknown>;
    if (o.conditionId !== cell.conditionId || o.seed !== cell.seed || o.poseId !== cell.poseId) {
      return { ok: false, refusal: `observation cell identity (${safeErrorText(o.conditionId)}/s${safeErrorText(o.seed)}/${safeErrorText(o.poseId)}) disagrees with the executor's cell (${cell.conditionId}/s${cell.seed}/${cell.poseId})` };
    }
    if (!isStr(o.observerId) || !isStr(o.observerVersion)) {
      return { ok: false, refusal: 'observation observerId/observerVersion are required non-empty strings' };
    }
    if (bound && (o.observerId !== bound.providerId || o.observerVersion !== bound.providerVersion)) {
      return { ok: false, refusal: `observation observer identity (${safeErrorText(o.observerId)}@${safeErrorText(o.observerVersion)}) disagrees with the executor's provider binding (${bound.providerId}@${bound.providerVersion})` };
    }
    if (!isStr(o.observerClass) || !OBSERVER_CLASSES.has(o.observerClass)) {
      return { ok: false, refusal: `observation observerClass must be one of [${[...OBSERVER_CLASSES].join(', ')}]` };
    }
    // P7 exactness: observerId ↔ class binding; condition ↔ observerId binding.
    const permittedClass = OBSERVER_ID_TO_CLASS.get(o.observerId as string);
    if (permittedClass === undefined) {
      return { ok: false, refusal: `observation observerId '${o.observerId}' is not a known observation-runner id` };
    }
    if (o.observerClass !== permittedClass) {
      return { ok: false, refusal: `observation observerClass '${o.observerClass}' does not match observerId '${o.observerId}' (permitted class: ${permittedClass})` };
    }
    const permittedIds = CONDITION_TO_OBSERVER_IDS.get(cell.conditionId);
    if (permittedIds === undefined || !permittedIds.includes(o.observerId as string)) {
      return { ok: false, refusal: `observation observerId '${o.observerId}' is not permitted for condition '${cell.conditionId}' (permitted: [${(permittedIds ?? []).join(', ')}])` };
    }
    if (!isStr(o.nativeDomain) || !isStr(o.nativeStatus)) {
      return { ok: false, refusal: 'observation nativeDomain/nativeStatus are required non-empty strings' };
    }
    if (!isStr(o.spineVerdict) || !SPINE_VERDICTS.has(o.spineVerdict)) {
      return { ok: false, refusal: `observation spineVerdict must be one of [${[...SPINE_VERDICTS].join(', ')}]` };
    }
    const isWall = o.spineVerdict === 'wall';
    if (isWall !== (typeof o.wallTag === 'string' && o.wallTag.length > 0)) {
      return { ok: false, refusal: `observation wallTag must be present IFF spineVerdict is 'wall' (verdict=${o.spineVerdict}, wallTag=${safeErrorText(o.wallTag)})` };
    }
    if (o.evidence !== null && !isStr(o.evidence)) return { ok: false, refusal: 'observation evidence must be a string or null' };
    if (typeof o.evidence === 'string' && o.evidence.length > MAX_OBSERVATION_EVIDENCE_CHARS) {
      return { ok: false, refusal: `observation evidence exceeds the ${MAX_OBSERVATION_EVIDENCE_CHARS}-char bound (${o.evidence.length}) — bounded snapshots only` };
    }
    if (!isStr(o.contextSource) || !isStr(o.contextHash) || !/^[0-9a-f]{64}$/.test(o.contextHash as string)) {
      return { ok: false, refusal: 'observation contextSource (non-empty) + contextHash (sha256 hex) are required' };
    }
    if (typeof o.elapsedMs !== 'number' || !Number.isFinite(o.elapsedMs) || o.elapsedMs < 0) {
      return { ok: false, refusal: 'observation elapsedMs must be a finite non-negative number' };
    }
    // P7 exactness: optional extension shapes are validated exactly.
    if (o.routing !== undefined) {
      const rt = o.routing as Record<string, unknown> | null;
      if (rt === null || typeof rt !== 'object'
        || !isStr(rt.routedDomain) || typeof rt.routingSucceeded !== 'boolean'
        || typeof rt.requiredCrossPackRepresentation !== 'boolean'
        || Object.keys(rt).length !== 3) {
        return { ok: false, refusal: 'observation routing must be exactly { routedDomain: string, routingSucceeded: boolean, requiredCrossPackRepresentation: boolean }' };
      }
    }
    if (o.techniqueEvidence !== undefined) {
      const te = o.techniqueEvidence as Record<string, unknown> | null;
      if (te === null || typeof te !== 'object'
        || typeof te.newTechniquePromoted !== 'boolean'
        || !(te.techniqueId === null || isStr(te.techniqueId))
        || Object.keys(te).length !== 2) {
        return { ok: false, refusal: 'observation techniqueEvidence must be exactly { newTechniquePromoted: boolean, techniqueId: string|null }' };
      }
    }
    if (o.costCounters !== undefined) {
      const cc = o.costCounters as Record<string, unknown> | null;
      if (cc === null || typeof cc !== 'object' || Array.isArray(cc)
        || !Object.values(cc).every((v) => typeof v === 'number' && Number.isFinite(v))) {
        return { ok: false, refusal: 'observation costCounters must be a flat object of finite numbers' };
      }
    }
    if (o.rung !== undefined && !isStr(o.rung)) {
      return { ok: false, refusal: 'observation rung must be a non-empty string when present' };
    }
    if (o.candidateEligibility !== 'OBSERVATION_ONLY' || o.criterionEligible !== false) {
      return { ok: false, refusal: `observation must declare candidateEligibility: 'OBSERVATION_ONLY' and criterionEligible: false (got ${safeErrorText(o.candidateEligibility)}/${safeErrorText(o.criterionEligible)})` };
    }
    const derived = deriveObservationCategory(o.spineVerdict as string, o.nativeStatus as string);
    if (o.observationCategory !== undefined && o.observationCategory !== derived) {
      return { ok: false, refusal: `observation category '${safeErrorText(o.observationCategory)}' disagrees with the executor's derivation '${derived}' — categories are derived, never trusted` };
    }
    const admitted: ObservationRecord = {
      ...(structuredClone(o) as unknown as ObservationRecord),
      conditionId: cell.conditionId, seed: cell.seed, poseId: cell.poseId,
      observationCategory: derived,
      candidateEligibility: 'OBSERVATION_ONLY', criterionEligible: false,
    };
    return { ok: true, observation: deepFreeze(admitted) };
  } catch (e) {
    return { ok: false, refusal: `observation admission failed (${safeErrorText(e)})` };
  }
}

// ── canonical identity (design §11) — the EXECUTOR owns identity ─────────────

/** Deterministic canonical JSON (sorted keys, no whitespace variance). */
export function canonicalJson(x: unknown): string {
  if (x === null || typeof x !== 'object') return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(canonicalJson).join(',')}]`;
  const o = x as Record<string, unknown>;
  const keys = Object.keys(o).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
}

/** Domain body-canonicalizers: normalize a candidate body to its canonical
 * string BEFORE hashing. */
export type CandidateCanonicalizer = (body: unknown) => string;

/** Canonical candidate identity -- INJECTIVE by construction: the preimage
 *  is array-encoded ([domain, representationKind, canonicalBody]) through
 *  canonicalJson, so no field-boundary collision is possible (the previous
 *  space-join was safe only via canonicalJson's space-free output; this
 *  removes the reliance). A throwing injected canonicalizer falls back to
 *  the injective default (total). Provider displayIds are NEVER identity. */
export function canonicalCandidateId(c: RawHuntCandidate, canonicalizers?: ReadonlyMap<string, CandidateCanonicalizer>): string {
  let bodyCanonical: string;
  const canon = canonicalizers?.get(c.domain);
  try { bodyCanonical = canon ? canon(c.body) : canonicalJson(c.body); }
  catch { bodyCanonical = canonicalJson(c.body); }
  const s = canonicalJson([c.domain, c.representationKind, bodyCanonical]);
  return crypto.createHash('sha256').update(s).digest('hex');
}

export interface CandidateSighting { runIndex: number; conditionId: string; seed: number; poseId: string }
export interface SelectionRecord { status: string; ruleId?: string; features?: Record<string, number>; reason?: string }
export interface DedupedCandidate {
  canonicalId: string;
  domain: RawHuntCandidate['domain'];
  representationKind: string;
  body: unknown;
  sightings: CandidateSighting[];
  displayIds: string[];
  provenance: RawHuntCandidate['provenance'][];
  judgeEvidence: NonNullable<RawHuntCandidate['judgeEvidence']>[];
  measurements: NonNullable<RawHuntCandidate['measurements']>[];
  selection: SelectionRecord[];
  evidenceExamples: unknown[];
}

/** Collapse raw candidates by canonical identity; sightings preserved losslessly. */
export function dedupeCandidates(
  raws: ReadonlyArray<{ candidate: RawHuntCandidate; runIndex: number }>,
  canonicalizers?: ReadonlyMap<string, CandidateCanonicalizer>,
): DedupedCandidate[] {
  const byId = new Map<string, DedupedCandidate>();
  for (const { candidate: c, runIndex } of raws) {
    const id = canonicalCandidateId(c, canonicalizers);
    let d = byId.get(id);
    if (!d) {
      d = { canonicalId: id, domain: c.domain, representationKind: c.representationKind,
            body: c.body, sightings: [], displayIds: [], provenance: [], judgeEvidence: [],
            measurements: [], selection: [], evidenceExamples: [] };
      byId.set(id, d);
    }
    d.sightings.push({ runIndex, conditionId: c.conditionId, seed: c.seed, poseId: c.poseId });
    if (c.displayId && !d.displayIds.includes(c.displayId)) d.displayIds.push(c.displayId);
    d.provenance.push(c.provenance);
    if (c.judgeEvidence) d.judgeEvidence.push(c.judgeEvidence);
    if (c.measurements) d.measurements.push(c.measurements);
    if (c.selection) d.selection.push(c.selection);
    if (c.evidenceExamples !== undefined) d.evidenceExamples.push(c.evidenceExamples);
  }
  return [...byId.values()].sort((a, b) => a.canonicalId.localeCompare(b.canonicalId));
}

// ── the evaluation authority (design §4) ──────────────────────────────────────

export interface CriterionEvaluation { pass: boolean; evidenceRef: string }
export type CriterionOutcome =
  | { ok: true; value: CriterionEvaluation }
  | { ok: false; incomplete: string };

/** The ONE total evaluator-return validator (Sol boundary finding 4;
 *  extracted 2026-07-13, Codex delta D1; SNAPSHOT semantics per Codex
 *  round-2 delta C4). Every required field is read EXACTLY ONCE under its
 *  own guard, and the function returns a NEW deep-frozen plain
 *  CriterionOutcome built from those snapshot reads — NEVER the supplied
 *  object/reference. A delayed accessor, a value-changing getter, a Proxy
 *  trap, a throwing property, null, or a malformed nested value all become
 *  typed EVALUATION-INCOMPLETE; nothing the evaluator supplied can throw on
 *  a LATER read, because later reads only touch our own frozen snapshot.
 *  evaluateCandidates and the evaluator-completeness preflight both consume
 *  THIS function's returned snapshot. */
export function validateCriterionOutcome(name: string, out: unknown): CriterionOutcome {
  const refuse = (why: string): CriterionOutcome =>
    Object.freeze({ ok: false as const, incomplete: `${name} evaluator returned a MALFORMED result (${why.slice(0, 120)}) — total validation refused it` });
  if (out === null || (typeof out !== 'object' && typeof out !== 'function')) return refuse(safeErrorText(out).slice(0, 60));
  // snapshot reads — each field once, each under guard.
  let okRaw: unknown;
  try { okRaw = (out as { ok?: unknown }).ok; } catch (e) { return refuse(`'ok' accessor threw (${safeErrorText(e)})`); }
  if (okRaw === true) {
    let valueRaw: unknown;
    try { valueRaw = (out as { value?: unknown }).value; } catch (e) { return refuse(`'value' accessor threw (${safeErrorText(e)})`); }
    if (valueRaw === null || typeof valueRaw !== 'object') return refuse('ok:true without an object value');
    let passRaw: unknown;
    try { passRaw = (valueRaw as { pass?: unknown }).pass; } catch (e) { return refuse(`'value.pass' accessor threw (${safeErrorText(e)})`); }
    let evRaw: unknown;
    try { evRaw = (valueRaw as { evidenceRef?: unknown }).evidenceRef; } catch (e) { return refuse(`'value.evidenceRef' accessor threw (${safeErrorText(e)})`); }
    if (typeof passRaw !== 'boolean' || typeof evRaw !== 'string' || evRaw.length === 0) {
      return refuse(`pass=${String(passRaw).slice(0, 20)} evidenceRef=${typeof evRaw}${typeof evRaw === 'string' ? `(len ${evRaw.length})` : ''}`);
    }
    const value = Object.freeze({ pass: passRaw, evidenceRef: String(evRaw) });
    return Object.freeze({ ok: true as const, value });
  }
  if (okRaw === false) {
    let incRaw: unknown;
    try { incRaw = (out as { incomplete?: unknown }).incomplete; } catch (e) { return refuse(`'incomplete' accessor threw (${safeErrorText(e)})`); }
    if (typeof incRaw !== 'string') return refuse('ok:false without a string incomplete');
    return Object.freeze({ ok: false as const, incomplete: String(incRaw) });
  }
  return refuse(`ok=${String(okRaw).slice(0, 20)} (neither true nor false)`);
}

/** Per-domain evaluator adapters for the four FROZEN criteria. Every adapter
 *  consults frozen references; none may consult provider claims. */
export interface EvaluatorAdapters {
  nonCurriculum(c: DedupedCandidate): Promise<CriterionOutcome>;
  generalizable(c: DedupedCandidate): Promise<CriterionOutcome>;
  composable(c: DedupedCandidate): Promise<CriterionOutcome>;
  costReducing(c: DedupedCandidate): Promise<CriterionOutcome>;
}
export type EvaluatorRegistry = ReadonlyMap<string, EvaluatorAdapters>;

/** Synchronous bindability validators used by readiness. Mere key presence is
 * never enough: a placeholder object must not turn G13/G14 green. */
export function evaluatorRegistryBindingError(requiredDomains: ReadonlyArray<string>, registry: EvaluatorRegistry): string | null {
  for (const domain of requiredDomains) {
    const adapters = registry.get(domain) as Partial<EvaluatorAdapters> | undefined;
    if (adapters === undefined) return `no criterion-evaluator adapters for GOLD_ELIGIBLE domain '${domain}'`;
    const missing = (['nonCurriculum', 'generalizable', 'composable', 'costReducing'] as const)
      .filter((name) => typeof adapters[name] !== 'function');
    if (missing.length > 0) return `criterion-evaluator entry for '${domain}' lacks callable [${missing.join(', ')}]`;
  }
  return null;
}

export function canonicalizerRegistryBindingError(requiredDomains: ReadonlyArray<string>, registry: ReadonlyMap<string, CandidateCanonicalizer>): string | null {
  for (const domain of requiredDomains) {
    if (typeof registry.get(domain) !== 'function') return `body-canonicalizer entry for '${domain}' is absent or not callable`;
  }
  return null;
}

export interface EvaluatedCandidateVerdict extends CandidateVerdict {
  canonicalId: string;
  nonCurriculum: boolean;
  generalizable: boolean;
  composable: boolean;
  costReducing: boolean;
  evidenceRefs: string[];
  sightings: CandidateSighting[];
}

export type EvaluationOutcome =
  | { status: 'EVALUATED'; verdicts: EvaluatedCandidateVerdict[];
      /** Regime-D strata: rows retained as evidence, NEVER evaluated —
       *  not-selected / not-sound candidates with typed reasons. */
      ineligible: Array<{ canonicalId: string; reason: string }> }
  | { status: 'EVALUATION-INCOMPLETE'; reason: string }
  | { status: 'EVALUATION-SKIPPED'; reason: string };

/** Minimal run view the authority needs (structural, no import cycle). */
export interface ScheduledRunView {
  runIndex: number;
  status: 'RUN-COMPLETED' | 'RUN-FAILED' | 'RUN-INVALID';
  captureRefusal?: string;
}

/** THE authority. Refuses to evaluate before every scheduled run completed
 *  validly (no criterion is computed mid-hunt — §6 no-peeking is structural);
 *  refuses on any missing adapter or incomplete criterion (typed — the caller
 *  classifies INFRASTRUCTURE_BLOCKED; NEVER a fallback to provider data).
 *  Verdicts are deep-frozen (immutable after admission). */
export async function evaluateCandidates(args: {
  runs: ReadonlyArray<ScheduledRunView>;
  scheduledRunCount: number;
  raws: ReadonlyArray<{ candidate: RawHuntCandidate; runIndex: number }>;
  evaluators: EvaluatorRegistry;
  canonicalizers?: ReadonlyMap<string, CandidateCanonicalizer>;
}): Promise<EvaluationOutcome> {
  const { runs, scheduledRunCount, raws, evaluators, canonicalizers } = args;
  if (runs.length !== scheduledRunCount) {
    return { status: 'EVALUATION-SKIPPED', reason: `evaluation requires all ${scheduledRunCount} scheduled runs recorded (got ${runs.length}) — no criterion is evaluated before every search cell finishes` };
  }
  const notValid = runs.filter((r) => r.status !== 'RUN-COMPLETED' || r.captureRefusal !== undefined);
  if (notValid.length > 0) {
    return { status: 'EVALUATION-SKIPPED', reason: `evaluation requires a fully-valid ${scheduledRunCount}-run grid — ${notValid.length} run(s) failed/invalid/capture-refused; result precedence (INVALID_RUN ≻ INFRASTRUCTURE_BLOCKED) stands` };
  }
  const deduped = dedupeCandidates(raws, canonicalizers);
  const verdicts: EvaluatedCandidateVerdict[] = [];
  // REGIME-D STRATA (Sol): ONLY selected, sound candidates enter criterion
  // evaluation; everything else is retained as typed wall/near-miss evidence.
  const ineligible: Array<{ canonicalId: string; reason: string }> = [];
  const eligible: DedupedCandidate[] = [];
  for (const c of deduped) {
    const anySound = c.judgeEvidence.some((j) => j.sound === true);
    const anySelected = c.selection.some((s) => s.status === 'selected' || s.status === 'eligible');
    if (!anySound) ineligible.push({ canonicalId: c.canonicalId, reason: 'NOT-JUDGE-ACCEPTED: no sound judgment among sightings' });
    else if (!anySelected) ineligible.push({ canonicalId: c.canonicalId, reason: 'NOT-SELECTED: no sighting selected under the declared selection rule' });
    else eligible.push(c);
  }
  for (const c of eligible) {
    const adapters = evaluators.get(c.domain);
    if (!adapters) {
      return { status: 'EVALUATION-INCOMPLETE', reason: `no evaluation adapters for domain '${c.domain}' — the four frozen criteria cannot be computed; classification is INFRASTRUCTURE_BLOCKED, never provider-scored (candidate ${c.canonicalId.slice(0, 12)}…)` };
    }
    const outcomes: Array<[string, CriterionOutcome]> = [];
    for (const [name, fn] of [
      ['non-curriculum', adapters.nonCurriculum],
      ['generalizable', adapters.generalizable],
      ['composable', adapters.composable],
      ['cost-reducing', adapters.costReducing],
    ] as Array<[string, (c: DedupedCandidate) => Promise<CriterionOutcome>]>) {
      let out: CriterionOutcome;
      try { out = await fn.call(adapters, c); }
      catch (e) { out = { ok: false, incomplete: `${name} evaluator threw (${safeErrorText(e)})` }; }
      // Sol boundary finding 4: TOTAL validation of evaluator returns —
      // malformed/null results are typed EVALUATION-INCOMPLETE. (Extracted
      // to validateCriterionOutcome, 2026-07-13 Codex delta D1, so the
      // evaluator-completeness preflight consumes the SAME total validator.)
      out = validateCriterionOutcome(name, out);
      if (!out.ok) {
        return { status: 'EVALUATION-INCOMPLETE', reason: `criterion '${name}' incomplete for candidate ${c.canonicalId.slice(0, 12)}…: ${out.incomplete} — incomplete evaluation NEVER counts as 0/4; classification is INFRASTRUCTURE_BLOCKED` };
      }
      outcomes.push([name, out]);
    }
    const val = (i: number): CriterionEvaluation => (outcomes[i][1] as { ok: true; value: CriterionEvaluation }).value;
    const [nc, gen, comp, cost] = [val(0), val(1), val(2), val(3)];
    const criteriaPassed = ([nc, gen, comp, cost].filter((x) => x.pass).length) as 0 | 1 | 2 | 3 | 4;
    verdicts.push(deepFreeze({
      candidateId: c.canonicalId,
      canonicalId: c.canonicalId,
      criteriaPassed,
      nonCurriculum: nc.pass, generalizable: gen.pass, composable: comp.pass, costReducing: cost.pass,
      evidenceRefs: [nc.evidenceRef, gen.evidenceRef, comp.evidenceRef, cost.evidenceRef],
      sightings: c.sightings,
    }));
  }
  return { status: 'EVALUATED', verdicts, ineligible };
}
