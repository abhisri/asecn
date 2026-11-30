// run/goldHuntCorpusProposal.ts — B2b CORPUS-PROPOSAL SCHEMA + VALIDATOR
// (design GOLD_HUNT_B2_PRODUCTION_SUBSTRATE_DESIGN.md §10). PROPOSAL-ONLY
// machinery: this module can VALIDATE proposed corpora; it has ZERO ability
// to freeze, approve, or mark directorApproved — the live
// GOLD_STANDARD_HUNT_CORPUS_FREEZE.json is NEVER created by this lane.

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { execFileSync } from 'child_process';
import { safeErrorText } from './goldHuntGateManifests';
import { canonicalJson } from './goldHuntCandidateAuthority';
import { assertNoAnswerBearingPayload, assertNoAnswerBearingPayloadScoped } from './goldHuntCandidateProviders';
import { ALL_GT_CRIB_GAMES } from './goldHuntObservationRunners';
import { compareMath0PremiseSets } from './math0PremiseSetEquivalence';

export interface ProposedCorpusPose {
  id: string;                      // stable neutral id: <domain>-p<NNN> — no semantic hints
  domain: 'classical' | 'math0' | 'gametheory';
  payload: unknown;                // premises or structural state ONLY
  sourcePath: string;              // repo-relative provenance
  sourceCommit: string;            // commit (or 'UNCOMMITTED-PROPOSAL')
  sourceDateClass: 'PRE-2026-07-03' | 'POST-2026-07-03';
  inclusionReason: string;         // mechanical rule that admitted it
  equivalenceKey: string;          // duplicate/equivalence detection key
}

export interface ProposedCorpusFile {
  schemaVersion: 1;
  status: 'PROPOSED_NOT_FROZEN';   // the ONLY legal status — no approval field exists
  conditionId: string;
  poses: ProposedCorpusPose[];
}

export interface ProposalValidationReport {
  ok: boolean;
  errors: string[];
  duplicates: Array<{ key: string; ids: string[] }>;
  dateBoundary: { pre: number; post: number };
  contentHash: string;             // deterministic (canonical JSON of poses)
}

const NEUTRAL_ID = /^(classical|math0|gametheory)-p\d{3}$/;
const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0;

/** Domain payload validation mirrors the providers' intake contracts. */
function payloadShapeError(domain: string, payload: unknown): string | null {
  if (payload === null || typeof payload !== 'object') return 'payload must be an object';
  const p = payload as Record<string, unknown>;
  if (domain === 'gametheory') {
    return p.game !== undefined ? null : 'gametheory payload requires game (payoff structure)';
  }
  return Array.isArray(p.premises) && p.premises.length > 0 && p.premises.every((s) => isStr(s))
    ? null : `${domain} payload requires premises: string[]`;
}

/** STRICT, total validation of one proposed corpus file. */
export function validateCorpusProposal(
  file: unknown,
  opts: { repoRoot: string; expectedConditionId?: string; crossDomain?: boolean },
): ProposalValidationReport {
  const errors: string[] = [];
  const duplicates: Array<{ key: string; ids: string[] }> = [];
  let pre = 0; let post = 0; let contentHash = '';
  try {
    if (file === null || typeof file !== 'object') {
      return { ok: false, errors: ['proposal must be a JSON object'], duplicates, dateBoundary: { pre, post }, contentHash };
    }
    const f = file as Record<string, unknown>;
    if (f.schemaVersion !== 1) errors.push('schemaVersion must be 1');
    if (f.status !== 'PROPOSED_NOT_FROZEN') errors.push("status must be 'PROPOSED_NOT_FROZEN' — a proposal can never carry approval");
    if ('directorApproved' in f || 'approved' in f || 'frozen' in f) errors.push('approval/freeze fields are FORBIDDEN in a proposal');
    if (!isStr(f.conditionId)) errors.push('conditionId required');
    else if (opts.expectedConditionId && f.conditionId !== opts.expectedConditionId) errors.push(`conditionId '${f.conditionId}' ≠ expected '${opts.expectedConditionId}'`);
    if (!Array.isArray(f.poses) || f.poses.length === 0) {
      errors.push('poses[] required (non-empty)');
      return { ok: false, errors, duplicates, dateBoundary: { pre, post }, contentHash };
    }
    const ids = new Set<string>();
    const byEquiv = new Map<string, string[]>();
    let lastId = '';
    for (const [i, raw] of (f.poses as unknown[]).entries()) {
      const where = `poses[${i}]`;
      if (raw === null || typeof raw !== 'object') { errors.push(`${where}: not an object`); continue; }
      const p = raw as Record<string, unknown>;
      if (!isStr(p.id) || !NEUTRAL_ID.test(p.id)) errors.push(`${where}: id must match <domain>-p<NNN> (neutral, no semantic hints)`);
      else {
        if (ids.has(p.id)) errors.push(`${where}: duplicate id ${p.id}`);
        ids.add(p.id);
        if (p.id <= lastId) errors.push(`${where}: ids must be strictly ordered (${p.id} after ${lastId})`);
        lastId = p.id;
      }
      // round-10 §25.4 (R10-4, STRICT ruled envelope): ordinary
      // (single-domain) proposal poses FORBID the per-pose domain key —
      // the payload shape derives from the proposal's conditionId;
      // cross-domain poses REQUIRE the routing domain ∈ the closed enum.
      let domain: unknown;
      if (opts.crossDomain) {
        domain = p.domain;
        if (domain !== 'classical' && domain !== 'math0' && domain !== 'gametheory') { errors.push(`${where}: cross-domain pose requires domain ∈ classical|math0|gametheory (ruled {id, payload, domain?} contract)`); continue; }
      } else {
        if ('domain' in p) { errors.push(`${where}: ordinary corpus poses FORBID the domain key (round-10 strict ruled envelope — the routing input exists ONLY on cross-domain poses)`); continue; }
        domain = opts.expectedConditionId ?? f.conditionId;
        if (domain !== 'classical' && domain !== 'math0' && domain !== 'gametheory') { errors.push(`${where}: conditionId '${String(domain)}' is not a payload-shape domain`); continue; }
      }
      const shapeErr = payloadShapeError(domain as string, p.payload);
      if (shapeErr) errors.push(`${where}: ${shapeErr}`);
      const leak = assertNoAnswerBearingPayload(p.payload);
      if (leak) errors.push(`${where}: ANSWER-LEAKAGE — payload carries '${leak}' (no expected output / rule / theorem label / success annotation permitted)`);
      // deep textual scan for label-class vocabulary in the payload
      const text = JSON.stringify(p.payload ?? '').toLowerCase();
      for (const banned of ['modus', 'theorem', 'dilemma', 'nash', 'equilibrium', 'answer', 'expected']) {
        if (text.includes(banned)) { errors.push(`${where}: ANSWER-LEAKAGE — payload text contains '${banned}'`); break; }
      }
      if (!isStr(p.sourcePath)) errors.push(`${where}: sourcePath required`);
      else {
        const abs = path.resolve(opts.repoRoot, p.sourcePath);
        if (!abs.startsWith(path.resolve(opts.repoRoot) + path.sep)) errors.push(`${where}: sourcePath escapes the repo root`);
        else if (!fs.existsSync(abs)) errors.push(`${where}: sourcePath does not exist (${p.sourcePath})`);
        else {
          try {
            execFileSync('git', ['ls-files', '--error-unmatch', '--', p.sourcePath], { cwd: opts.repoRoot, stdio: ['ignore', 'ignore', 'ignore'] });
          } catch { errors.push(`${where}: sourcePath is not git-tracked (${p.sourcePath})`); }
        }
      }
      if (!isStr(p.sourceCommit)) errors.push(`${where}: sourceCommit required`);
      if (p.sourceDateClass === 'PRE-2026-07-03') pre++;
      else if (p.sourceDateClass === 'POST-2026-07-03') post++;
      else errors.push(`${where}: sourceDateClass must be PRE-2026-07-03 | POST-2026-07-03`);
      if (!isStr(p.inclusionReason)) errors.push(`${where}: inclusionReason (the mechanical rule) required`);
      if (!isStr(p.equivalenceKey)) errors.push(`${where}: equivalenceKey required`);
      else {
        const bucket = byEquiv.get(p.equivalenceKey) ?? [];
        bucket.push(isStr(p.id) ? p.id : `#${i}`);
        byEquiv.set(p.equivalenceKey, bucket);
      }
    }
    for (const [key, bucket] of byEquiv) if (bucket.length > 1) duplicates.push({ key, ids: bucket });
    contentHash = crypto.createHash('sha256').update(canonicalJson(f.poses)).digest('hex');
    return { ok: errors.length === 0, errors, duplicates, dateBoundary: { pre, post }, contentHash };
  } catch (e) {
    return { ok: false, errors: [`validator exception (fail-closed): ${safeErrorText(e)}`], duplicates, dateBoundary: { pre, post }, contentHash };
  }
}

// ── OBSERVATION-CORPUS SEPARATION (Sol P6, 2026-07-11) ────────────────────────
// Observer SETUP inputs must never become the MEASUREMENT set: any proposed
// Run-1 pose whose semantic content reuses a classical conformance example,
// a game-theory reconstruction-crib game, or an observer validation fixture
// is refused mechanically.

/** Classical problems used to validate/configure the observers (the
 *  spine-facade conformance R4 problems + the observer-suite fixtures) —
 *  verbatim {premises, conclusion} projections. */
const OBSERVER_SETUP_CLASSICAL: ReadonlyArray<{ premises: string[]; conclusion: string }> = [
  { premises: ['A∧B'], conclusion: 'A' },      // conformance R4 + observer suite S1
  { premises: ['X∧Y'], conclusion: 'X' },      // conformance R4 + observer suite S4 reuse pose
  { premises: ['A'], conclusion: 'B' },        // conformance R4 wall probe
  { premises: ['P∧Q'], conclusion: 'P' },      // observer suite cross-domain leg
  { premises: ['M∧N'], conclusion: 'M' },      // production-suite fixture world
  { premises: ['Q∧R'], conclusion: '' },       // goalless fallback probe (premises projection)
  { premises: ['Z∧W'], conclusion: '' },       // untagged-pose probe (premises projection)
];
/** Non-crib games used by observer validation fixtures (the conformance R2
 *  game + the production-suite held-out probe). Crib games come from
 *  ALL_GT_CRIB_GAMES. */
const OBSERVER_SETUP_GAMES: ReadonlyArray<unknown> = [
  { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 3, p1: 1 }, { p0: 5, p1: 0 }], [{ p0: 3, p1: 2 }, { p0: 2, p1: 4 }]] },   // conformance R2 game2x2 (observer-suite GAME)
  { players: ['R', 'C'], actions: [['u', 'v'], ['s', 't']], table: [[{ p0: 7, p1: 2 }, { p0: 9, p1: 3 }], [{ p0: 2, p1: 5 }, { p0: 3, p1: 2 }]] },   // production-suite HELD_GAME probe
];
/** math0 live poses used by observer validation fixtures. */
const OBSERVER_SETUP_LIVE_POSES: ReadonlyArray<unknown> = [
  { kind: 'evaluate-expression', body: { kind: 'add', left: { kind: 'const', value: 2 }, right: { kind: 'const', value: 3 } }, param: 'x', at: 0 },
];

const sepHash = (x: unknown): string => crypto.createHash('sha256').update(canonicalJson(x)).digest('hex');
function bannedSetupHashes(): Map<string, string> {
  const banned = new Map<string, string>();
  for (const g of ALL_GT_CRIB_GAMES) banned.set(sepHash(g), 'game-theory reconstruction-crib game');
  for (const g of OBSERVER_SETUP_GAMES) banned.set(sepHash(g), 'observer validation-fixture game');
  for (const c of OBSERVER_SETUP_CLASSICAL) {
    banned.set(sepHash({ premises: c.premises, conclusion: c.conclusion }), 'classical conformance/observer-fixture problem');
    banned.set(sepHash({ premises: c.premises }), 'classical conformance/observer-fixture premise set');
  }
  for (const lp of OBSERVER_SETUP_LIVE_POSES) banned.set(sepHash(lp), 'math0 observer-fixture live pose');
  return banned;
}

export interface SeparationReport { ok: boolean; collisions: string[] }

/** MECHANICAL separation check: refuses any proposed pose whose payload —
 *  whole, its `game`, its {premises[, conclusion]} projection, or its
 *  live-pose shape — reuses an observer setup input. */
export function checkCorpusSeparation(poses: ReadonlyArray<{ id?: string; payload: unknown }>): SeparationReport {
  const banned = bannedSetupHashes();
  const collisions: string[] = [];
  for (const [i, pose] of poses.entries()) {
    const name = pose.id ?? `#${i}`;
    const candidates: Array<[string, unknown]> = [['payload', pose.payload]];
    if (pose.payload !== null && typeof pose.payload === 'object') {
      const p = pose.payload as Record<string, unknown>;
      if (p.game !== undefined) candidates.push(['payload.game', p.game]);
      if (Array.isArray(p.premises)) {
        candidates.push(['payload premises projection', { premises: p.premises }]);
        if (typeof p.conclusion === 'string') candidates.push(['payload problem projection', { premises: p.premises, conclusion: p.conclusion }]);
      }
      if (typeof p.kind === 'string') candidates.push(['payload live-pose shape', p]);
    }
    for (const [what, value] of candidates) {
      const hit = banned.get(sepHash(value));
      if (hit) { collisions.push(`pose '${name}': ${what} REUSES a setup input (${hit}) — observer setup examples must not become the measurement set`); break; }
    }
  }
  return { ok: collisions.length === 0, collisions };
}

/** OBSERVATION-baseline variant of the proposal payload discipline (Sol P6):
 *  classical observation poses are goal-DIRECTED ({premises, conclusion[,
 *  level]}); gametheory observation poses DECLARE their rung + native pose
 *  kind; an explicit cross-pack composition probe is legal in the
 *  cross-domain corpus. The GOLD (math0) discipline is unchanged. */
export function observationPayloadShapeError(domain: string, payload: unknown): string | null {
  if (payload === null || typeof payload !== 'object') return 'payload must be an object';
  const p = payload as Record<string, unknown>;
  if (p.crossPackComposition !== undefined) {
    const cp = p.crossPackComposition as Record<string, unknown> | null;
    return cp !== null && typeof cp === 'object' && Array.isArray(cp.domains) && cp.domains.length >= 2
      ? null : 'crossPackComposition probe requires domains: string[] (>=2)';
  }
  if (domain === 'gametheory') {
    if (!isStr(p.rung)) return 'gametheory observation payload must DECLARE its rung';
    if (!isStr(p.kind)) return 'gametheory observation payload requires the native pose kind';
    return p.game !== undefined ? null : 'gametheory payload requires game (payoff structure)';
  }
  if (domain === 'math0') {
    return isStr(p.kind) || (Array.isArray(p.premises) && p.premises.every((s) => isStr(s)))
      ? null : 'math0 payload requires a live pose (kind) or premises: string[]';
  }
  return Array.isArray(p.premises) && p.premises.length > 0 && p.premises.every((s) => isStr(s)) && isStr(p.conclusion)
    ? null : 'classical observation payload requires premises: string[] + conclusion: string (the goal-directed task statement)';
}

// ── STRICT OBSERVATION-PROPOSAL VALIDATOR (Codex C1/C3, 2026-07-11) ──────────
// The REAL validation entry point for OBSERVATION corpora under the revised
// Option-B principle. Candidate/GOLD validation (validateCorpusProposal
// above) is UNCHANGED. Differences, all role-scoped:
//   - payload shapes via observationPayloadShapeError (classical poses are
//     goal-DIRECTED; gametheory poses DECLARE rung+kind; math0 live poses;
//     explicit cross-pack composition probes ONLY in the cross-domain
//     corpus);
//   - the answer-bearing scan allows `conclusion` ONLY on classical
//     observation poses (the stated goal the baseline requires);
//   - checkCorpusSeparation runs INSIDE this validator (inseparable — a
//     setup-input reuse is a validation error, not an optional check);
//   - PROVENANCE honesty: sourceCommit must either RESOLVE AND CONTAIN the
//     stated sourcePath (git cat-file) or be the exact proposal-only
//     sentinel 'UNCOMMITTED-PROPOSAL' (whose file must exist on disk);
//     adoption-grade validation (opts.adoptionGrade) refuses the sentinel —
//     Codex replaces it with the committed HEAD before any freeze.

export const UNCOMMITTED_PROPOSAL_SENTINEL = 'UNCOMMITTED-PROPOSAL';
const BANNED_PAYLOAD_VOCAB = ['modus', 'theorem', 'dilemma', 'nash', 'equilibrium', 'answer', 'expected'];

export function validateObservationCorpusProposal(
  file: unknown,
  opts: { repoRoot: string; expectedConditionId?: string; crossDomain?: boolean; adoptionGrade?: boolean },
): ProposalValidationReport {
  const errors: string[] = [];
  const duplicates: Array<{ key: string; ids: string[] }> = [];
  let pre = 0; let post = 0; let contentHash = '';
  try {
    if (file === null || typeof file !== 'object') {
      return { ok: false, errors: ['proposal must be a JSON object'], duplicates, dateBoundary: { pre, post }, contentHash };
    }
    const f = file as Record<string, unknown>;
    if (f.schemaVersion !== 1) errors.push('schemaVersion must be 1');
    if (f.status !== 'PROPOSED_NOT_FROZEN') errors.push("status must be 'PROPOSED_NOT_FROZEN' — a proposal can never carry approval");
    if ('directorApproved' in f || 'approved' in f || 'frozen' in f) errors.push('approval/freeze fields are FORBIDDEN in a proposal');
    if (!isStr(f.conditionId)) errors.push('conditionId required');
    else if (opts.expectedConditionId && f.conditionId !== opts.expectedConditionId) errors.push(`conditionId '${f.conditionId}' ≠ expected '${opts.expectedConditionId}'`);
    if (!Array.isArray(f.poses) || f.poses.length === 0) {
      errors.push('poses[] required (non-empty)');
      return { ok: false, errors, duplicates, dateBoundary: { pre, post }, contentHash };
    }
    const ids = new Set<string>();
    const byEquiv = new Map<string, string[]>();
    let lastId = '';
    for (const [i, raw] of (f.poses as unknown[]).entries()) {
      const where = `poses[${i}]`;
      if (raw === null || typeof raw !== 'object') { errors.push(`${where}: not an object`); continue; }
      const p = raw as Record<string, unknown>;
      if (!isStr(p.id) || !NEUTRAL_ID.test(p.id)) errors.push(`${where}: id must match <domain>-p<NNN> (neutral, no semantic hints)`);
      else {
        if (ids.has(p.id)) errors.push(`${where}: duplicate id ${p.id}`);
        ids.add(p.id);
        if (p.id <= lastId) errors.push(`${where}: ids must be strictly ordered (${p.id} after ${lastId})`);
        lastId = p.id;
      }
      // round-10 §25.4 (R10-4, STRICT ruled envelope): ordinary observation
      // poses FORBID the per-pose domain key — the payload shape derives
      // from the proposal's conditionId; cross-domain poses REQUIRE the
      // routing domain ∈ the closed enum.
      let domain: unknown;
      if (opts.crossDomain) {
        domain = p.domain;
        if (domain !== 'classical' && domain !== 'math0' && domain !== 'gametheory') { errors.push(`${where}: cross-domain pose requires domain ∈ classical|math0|gametheory (ruled {id, payload, domain?} contract)`); continue; }
      } else {
        if ('domain' in p) { errors.push(`${where}: ordinary corpus poses FORBID the domain key (round-10 strict ruled envelope)`); continue; }
        domain = opts.expectedConditionId ?? f.conditionId;
        if (domain !== 'classical' && domain !== 'math0' && domain !== 'gametheory') { errors.push(`${where}: conditionId '${String(domain)}' is not a payload-shape domain`); continue; }
      }
      const payload = p.payload as Record<string, unknown> | null;
      const isCompositionProbe = payload !== null && typeof payload === 'object' && payload.crossPackComposition !== undefined;
      if (isCompositionProbe && !opts.crossDomain) {
        errors.push(`${where}: a cross-pack composition probe is legal ONLY in the cross-domain observation corpus`);
      }
      const shapeErr = observationPayloadShapeError(domain as string, p.payload);
      if (shapeErr) errors.push(`${where}: ${shapeErr}`);
      // role-scoped answer-bearing policy: `conclusion` ONLY on classical
      // observation poses (the goal-directed task statement); everything
      // else keeps the full scan.
      const allowKeys = domain === 'classical' && !isCompositionProbe ? ['conclusion'] : [];
      const leak = assertNoAnswerBearingPayloadScoped(p.payload, allowKeys);
      if (leak) errors.push(`${where}: ANSWER-LEAKAGE — payload carries '${leak}' (role-scoped policy: 'conclusion' is admissible only as a classical observation goal)`);
      const text = JSON.stringify(p.payload ?? '').toLowerCase();
      for (const banned of BANNED_PAYLOAD_VOCAB) {
        if (text.includes(banned)) { errors.push(`${where}: ANSWER-LEAKAGE — payload text contains '${banned}'`); break; }
      }
      if (!isStr(p.sourcePath)) errors.push(`${where}: sourcePath required`);
      else {
        const abs = path.resolve(opts.repoRoot, p.sourcePath);
        if (!abs.startsWith(path.resolve(opts.repoRoot) + path.sep)) errors.push(`${where}: sourcePath escapes the repo root`);
        else if (!fs.existsSync(abs)) errors.push(`${where}: sourcePath does not exist (${p.sourcePath})`);
      }
      // PROVENANCE (Codex C3): a stated commit must CONTAIN the stated path.
      if (!isStr(p.sourceCommit)) errors.push(`${where}: sourceCommit required`);
      else if (p.sourceCommit === UNCOMMITTED_PROPOSAL_SENTINEL) {
        if (opts.adoptionGrade) errors.push(`${where}: sourceCommit is the '${UNCOMMITTED_PROPOSAL_SENTINEL}' sentinel — adoption/freeze-grade validation refuses it until Codex replaces it with the committed code HEAD`);
      } else if (isStr(p.sourcePath)) {
        try {
          execFileSync('git', ['cat-file', '-e', `${p.sourceCommit}:${p.sourcePath}`], { cwd: opts.repoRoot, stdio: ['ignore', 'ignore', 'ignore'] });
        } catch {
          errors.push(`${where}: PROVENANCE — sourceCommit '${p.sourceCommit}' does not contain sourcePath '${p.sourcePath}' (either the commit must contain the file, or use the exact '${UNCOMMITTED_PROPOSAL_SENTINEL}' sentinel)`);
        }
      }
      if (p.sourceDateClass === 'PRE-2026-07-03') pre++;
      else if (p.sourceDateClass === 'POST-2026-07-03') post++;
      else errors.push(`${where}: sourceDateClass must be PRE-2026-07-03 | POST-2026-07-03`);
      if (!isStr(p.inclusionReason)) errors.push(`${where}: inclusionReason (the mechanical rule) required`);
      if (!isStr(p.equivalenceKey)) errors.push(`${where}: equivalenceKey required`);
      else {
        const bucket = byEquiv.get(p.equivalenceKey) ?? [];
        bucket.push(isStr(p.id) ? p.id : `#${i}`);
        byEquiv.set(p.equivalenceKey, bucket);
      }
    }
    for (const [key, bucket] of byEquiv) if (bucket.length > 1) duplicates.push({ key, ids: bucket });
    // SEPARATION IS PART OF VALIDATION (Codex C1): a setup-input reuse is a
    // validation ERROR, never an optional side check.
    const separation = checkCorpusSeparation(f.poses as ReadonlyArray<{ id?: string; payload: unknown }>);
    if (!separation.ok) for (const c of separation.collisions) errors.push(`SEPARATION: ${c}`);
    contentHash = crypto.createHash('sha256').update(canonicalJson(f.poses)).digest('hex');
    return { ok: errors.length === 0, errors, duplicates, dateBoundary: { pre, post }, contentHash };
  } catch (e) {
    return { ok: false, errors: [`observation validator exception (fail-closed): ${safeErrorText(e)}`], duplicates, dateBoundary: { pre, post }, contentHash };
  }
}

// ── MATH0 CANDIDATE-CORPUS VALIDATION (director bundle Phase 4) ──────────────
// The GOLD corpus is goalless: the FULL answer-bearing scan applies (no
// `conclusion` allowance — that is observation-only vocabulary). Separation
// is INSEPARABLE: the Batch-1 mechanism-validation pose and every observer/
// production/evaluator fixture premise set are banned as measurement inputs,
// keyed on the renaming-normalized premise multiset (constants literal —
// structural twins with different constants stay legal).

/** JOINTLY-renamed, order-free premise-set key (constants literal): the
 *  shared renaming preserves cross-premise variable CONNECTIVITY, so
 *  {x=y, y=z} and {x=y, z=w} key DIFFERENTLY. */
export function math0PremiseSetKey(premises: ReadonlyArray<string>): string {
  // late import avoids a module cycle at load time (commissioning imports
  // nothing from this module's math0 section)
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { normalizePremiseSet } = require('./goldHuntMath0EvaluatorCommissioning') as { normalizePremiseSet: (p: ReadonlyArray<string>) => string[] };
  return normalizePremiseSet(premises).join(' | ');
}

/** Constant-abstracted FAMILY key. round-7 Codex repair (design §22.5):
 * constants are abstracted to ONE sentinel BEFORE renaming/ordering, so
 * constant-rebound structurally identical premise sets are ONE family —
 * previously ['a + 4 = b','b + 5 = d'] and ['a + 7 = b','b + 2 = d'] sorted
 * differently under normalizePremiseSet (constants still distinct at sort
 * time) and falsely keyed as separate families. Only standalone numeric
 * constants are abstracted; canonical variable ids such as v0/v1 remain
 * intact so the key preserves cross-premise connectivity. */
export function math0PremiseFamilyKey(premises: ReadonlyArray<string>): string {
  // sentinel substitution FIRST (every constant → 1), so ordering/renaming
  // sees identical structures; then the normalized sentinel constants are
  // rendered as '#'.
  const abstracted = premises.map((p) => p.replace(/-?\b\d+\b/g, '1'));
  return math0PremiseSetKey(abstracted).replace(/-?\b\d+\b/g, '#');
}

/** Setup/validation premise sets that must NEVER become the measurement set:
 *  the Batch-1 mechanism-validation pose (the euce-driver spike's Pose B),
 *  the observer/production fixture sets, the superseded authored V1 poses,
 *  and the evaluator-suite fixtures. Exported READ-ONLY (deeply frozen) for
 *  the OI-146 Lane-A separation universe — the census retains these with
 *  origin 'setup-registry'; consumers must never mutate or extend them. */
export const MATH0_SETUP_PREMISE_SETS: ReadonlyArray<ReadonlyArray<string>> = Object.freeze([
  Object.freeze(['a * 3 = d', 's = a', 't = 3']),     // Batch-1 mechanism VALIDATION pose (euce spike)
  Object.freeze(['d = a * 7', 'a = 3']),              // production-suite fixture world
  Object.freeze(['d = a * 3', 'a = 2']),              // observers-suite fixture
  Object.freeze(['d = a * 3', 'a = 2', 'n = 3']),     // authored V1 proposal (superseded — never Run-1 input)
  Object.freeze(['d = a * 5', 'a = 4', 'n = 5']),     // authored V1 proposal
  Object.freeze(['s = b + b', 'b = 6']),              // authored V1 proposal + evaluator fixture fx-p1
  Object.freeze(['q = c + c', 'c = 4']),              // evaluator fixture fx-p2
  Object.freeze(['s = b + b', 'b = 6', 't = 12']),    // evaluator fixture fx-p3
]);
let setupKeysCache: Set<string> | null = null;
export const MATH0_SETUP_PREMISE_KEYS: { has(key: string): boolean } = {
  has(key: string): boolean {
    if (setupKeysCache === null) setupKeysCache = new Set(MATH0_SETUP_PREMISE_SETS.map((s) => math0PremiseSetKey(s)));
    return setupKeysCache.has(key);
  },
};

export function checkMath0CorpusSeparation(poses: ReadonlyArray<{ id?: string; payload: unknown }>): SeparationReport {
  const collisions: string[] = [];
  for (const [i, pose] of poses.entries()) {
    const name = pose.id ?? `#${i}`;
    const p = pose.payload as { premises?: unknown } | null;
    if (p === null || typeof p !== 'object' || !Array.isArray(p.premises) || !p.premises.every((x) => typeof x === 'string')) continue;
    try {
      if (MATH0_SETUP_PREMISE_KEYS.has(math0PremiseSetKey(p.premises as string[]))) {
        collisions.push(`pose '${name}': premise set REUSES a setup/validation input (Batch-1 validation pose, fixture, or superseded V1 pose) — setup examples must not become the measurement set`);
        continue;
      }
      // OI-146 Lane A (Phase 5): AFTER the exact-key check (preserved), the
      // EXACT STRUCTURAL authority sweeps the setup registry — a renamed or
      // constant-shifted clone of a setup input refuses even though its
      // literal key differs; an INCOMPLETE comparison refuses fail-closed.
      // Held-out-vs-history protection ONLY: intra-proposal identity stays
      // under the ruled exact-key + family-cap checks, unchanged.
      for (const [si, s] of MATH0_SETUP_PREMISE_SETS.entries()) {
        const cmp = compareMath0PremiseSets(p.premises as string[], [...s]);
        if (cmp.verdict === 'EQUIVALENT') {
          collisions.push(`pose '${name}': premise set is STRUCTURALLY EQUIVALENT to setup/validation input MATH0_SETUP_PREMISE_SETS[${si}] under the exact structural authority — a renamed/constant-shifted clone of a setup example must not become the measurement set`);
          break;
        }
        if (cmp.verdict === 'INCOMPLETE') {
          collisions.push(`pose '${name}': structural comparison against MATH0_SETUP_PREMISE_SETS[${si}] returned INCOMPLETE (${cmp.reason.slice(0, 80)}) — cannot prove separation (fail-closed)`);
          break;
        }
      }
    } catch { collisions.push(`pose '${name}': premises not normalizable — cannot prove separation (fail-closed)`); }
  }
  return { ok: collisions.length === 0, collisions };
}

/** STRICT validator for the mined math0 candidate corpus: goalless Batch-1
 *  shapes (premises: string[] parseable by the committed parser); FULL
 *  answer-bearing scan; C3 provenance (commit contains path, or the exact
 *  UNCOMMITTED-PROPOSAL sentinel — adoption-grade refuses the sentinel);
 *  separation INSIDE validation; no approval/freeze capability. */
export function validateMath0CandidateCorpusProposal(
  file: unknown,
  opts: { repoRoot: string; adoptionGrade?: boolean },
): ProposalValidationReport {
  const errors: string[] = [];
  const duplicates: Array<{ key: string; ids: string[] }> = [];
  let pre = 0; let post = 0; let contentHash = '';
  try {
    if (file === null || typeof file !== 'object') {
      return { ok: false, errors: ['proposal must be a JSON object'], duplicates, dateBoundary: { pre, post }, contentHash };
    }
    const f = file as Record<string, unknown>;
    if (f.schemaVersion !== 1) errors.push('schemaVersion must be 1');
    if (f.status !== 'PROPOSED_NOT_FROZEN') errors.push("status must be 'PROPOSED_NOT_FROZEN' — a proposal can never carry approval");
    if ('directorApproved' in f || 'approved' in f || 'frozen' in f) errors.push('approval/freeze fields are FORBIDDEN in a proposal');
    if (f.conditionId !== 'math0') errors.push(`conditionId must be 'math0' (got '${String(f.conditionId)}')`);
    if (!Array.isArray(f.poses) || f.poses.length === 0) {
      errors.push('poses[] required (non-empty)');
      return { ok: false, errors, duplicates, dateBoundary: { pre, post }, contentHash };
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { parseEquation } = require('../domains/math0/ast') as { parseEquation: (s: string) => unknown };
    const ids = new Set<string>();
    const byEquiv = new Map<string, string[]>();
    const exactPremiseKeys = new Set<string>();
    const computedFamilies = new Map<string, string[]>();
    let lastId = '';
    for (const [i, raw] of (f.poses as unknown[]).entries()) {
      const where = `poses[${i}]`;
      if (raw === null || typeof raw !== 'object') { errors.push(`${where}: not an object`); continue; }
      const p = raw as Record<string, unknown>;
      if (!isStr(p.id) || !NEUTRAL_ID.test(p.id)) errors.push(`${where}: id must match <domain>-p<NNN> (neutral)`);
      else {
        if (ids.has(p.id)) errors.push(`${where}: duplicate id ${p.id}`);
        ids.add(p.id);
        if (p.id <= lastId) errors.push(`${where}: ids must be strictly ordered (${p.id} after ${lastId})`);
        lastId = p.id;
      }
      // round-10 §25.4 (R10-4): ordinary corpus poses FORBID the domain key.
      if ('domain' in p) errors.push(`${where}: ordinary corpus poses FORBID the domain key (round-10 strict ruled envelope)`);
      const payload = p.payload as Record<string, unknown> | null;
      const premises = payload !== null && typeof payload === 'object' ? payload.premises : undefined;
      if (!Array.isArray(premises) || premises.length === 0 || !premises.every((x) => typeof x === 'string')) {
        errors.push(`${where}: GOLD math0 payload requires premises: string[] ONLY (the goalless Batch-1 contract)`);
      } else {
        if (payload !== null && Object.keys(payload).length !== 1) errors.push(`${where}: payload must carry ONLY premises (goalless — no additional fields)`);
        for (const prem of premises as string[]) {
          try { parseEquation(prem); } catch { errors.push(`${where}: premise '${prem}' does not parse under the committed parser — the candidate provider cannot consume it`); break; }
        }
        try {
          const exactKey = math0PremiseSetKey(premises as string[]);
          const familyKey = math0PremiseFamilyKey(premises as string[]);
          const family = computedFamilies.get(familyKey) ?? [];
          if (exactPremiseKeys.has(exactKey)) errors.push(`${where}: DUPLICATE-EXACT premise set — caller-supplied equivalence labels cannot create a distinct pose`);
          exactPremiseKeys.add(exactKey);
          if (family.length >= 2) errors.push(`${where}: DUPLICATE-FAMILY-OVERFLOW — computed family already carries two poses`);
          const expected = `math0:${crypto.createHash('sha256').update(familyKey, 'utf8').digest('hex').slice(0, 10)}:${family.length}`;
          if (p.equivalenceKey !== expected) errors.push(`${where}: EQUIVALENCE-KEY-MISMATCH — expected '${expected}' from payload, got '${String(p.equivalenceKey)}'`);
          family.push(isStr(p.id) ? p.id : `#${i}`);
          computedFamilies.set(familyKey, family);
        } catch (e) {
          errors.push(`${where}: EQUIVALENCE-COMPUTATION-FAILED (${safeErrorText(e)})`);
        }
      }
      const leak = assertNoAnswerBearingPayload(p.payload);
      if (leak) errors.push(`${where}: ANSWER-LEAKAGE — payload carries '${leak}' (the GOLD corpus has NO conclusion allowance)`);
      if (!isStr(p.sourcePath)) errors.push(`${where}: sourcePath required`);
      if (!isStr(p.sourceCommit)) errors.push(`${where}: sourceCommit required`);
      else if (p.sourceCommit === UNCOMMITTED_PROPOSAL_SENTINEL) {
        if (opts.adoptionGrade) errors.push(`${where}: sourceCommit is the '${UNCOMMITTED_PROPOSAL_SENTINEL}' sentinel — adoption/freeze-grade validation refuses it`);
      } else if (isStr(p.sourcePath)) {
        try { execFileSync('git', ['cat-file', '-e', `${p.sourceCommit}:${p.sourcePath}`], { cwd: opts.repoRoot, stdio: ['ignore', 'ignore', 'ignore'] }); }
        catch { errors.push(`${where}: PROVENANCE — sourceCommit '${String(p.sourceCommit).slice(0, 12)}' does not contain sourcePath '${p.sourcePath}'`); }
      }
      if (p.sourceDateClass === 'PRE-2026-07-03') pre++;
      else if (p.sourceDateClass === 'POST-2026-07-03') post++;
      else errors.push(`${where}: sourceDateClass must be PRE-2026-07-03 | POST-2026-07-03`);
      if (!isStr(p.inclusionReason)) errors.push(`${where}: inclusionReason required`);
      if (!isStr(p.equivalenceKey)) errors.push(`${where}: equivalenceKey required`);
      else {
        const bucket = byEquiv.get(p.equivalenceKey) ?? [];
        bucket.push(isStr(p.id) ? p.id : `#${i}`);
        byEquiv.set(p.equivalenceKey, bucket);
      }
    }
    for (const [key, bucket] of byEquiv) if (bucket.length > 1) duplicates.push({ key, ids: bucket });
    const separation = checkMath0CorpusSeparation(f.poses as ReadonlyArray<{ id?: string; payload: unknown }>);
    if (!separation.ok) for (const c of separation.collisions) errors.push(`SEPARATION: ${c}`);
    contentHash = crypto.createHash('sha256').update(canonicalJson(f.poses)).digest('hex');
    return { ok: errors.length === 0, errors, duplicates, dateBoundary: { pre, post }, contentHash };
  } catch (e) {
    return { ok: false, errors: [`math0 candidate-corpus validator exception (fail-closed): ${safeErrorText(e)}`], duplicates, dateBoundary: { pre, post }, contentHash };
  }
}

export function validateMath0CandidateCorpusProposalFile(
  absPath: string,
  opts: { repoRoot: string; adoptionGrade?: boolean },
): ProposalValidationReport & { bytesSha256?: string } {
  try {
    const bytes = fs.readFileSync(absPath);
    const parsed = JSON.parse(bytes.toString('utf8'));
    const report = validateMath0CandidateCorpusProposal(parsed, opts);
    return { ...report, bytesSha256: crypto.createHash('sha256').update(bytes).digest('hex') };
  } catch (e) {
    return { ok: false, errors: [`unreadable/unparseable proposal (${safeErrorText(e)})`], duplicates: [], dateBoundary: { pre: 0, post: 0 }, contentHash: '' };
  }
}

/** Read + validate an OBSERVATION proposal file from disk. */
export function validateObservationCorpusProposalFile(
  absPath: string,
  opts: { repoRoot: string; expectedConditionId?: string; crossDomain?: boolean; adoptionGrade?: boolean },
): ProposalValidationReport & { bytesSha256?: string } {
  try {
    const bytes = fs.readFileSync(absPath);
    const parsed = JSON.parse(bytes.toString('utf8'));
    const report = validateObservationCorpusProposal(parsed, opts);
    return { ...report, bytesSha256: crypto.createHash('sha256').update(bytes).digest('hex') };
  } catch (e) {
    return { ok: false, errors: [`unreadable/unparseable proposal (${safeErrorText(e)})`], duplicates: [], dateBoundary: { pre: 0, post: 0 }, contentHash: '' };
  }
}

/** Read + validate a proposal file from disk (bytes are read for validation
 *  ONLY — the live executor never consumes proposals). */
export function validateCorpusProposalFile(
  absPath: string,
  opts: { repoRoot: string; expectedConditionId?: string; crossDomain?: boolean },
): ProposalValidationReport & { bytesSha256?: string } {
  try {
    const bytes = fs.readFileSync(absPath);
    const parsed = JSON.parse(bytes.toString('utf8'));
    const report = validateCorpusProposal(parsed, opts);
    return { ...report, bytesSha256: crypto.createHash('sha256').update(bytes).digest('hex') };
  } catch (e) {
    return { ok: false, errors: [`unreadable/unparseable proposal (${safeErrorText(e)})`], duplicates: [], dateBoundary: { pre: 0, post: 0 }, contentHash: '' };
  }
}
