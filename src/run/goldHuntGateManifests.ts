// run/goldHuntGateManifests.ts — MACHINE-READABLE GATE MANIFESTS + STRICT
// READERS + ATTESTATION BINDING + PROVIDER/CORPUS/OUTPUT SHARED SURFACES
// (Run-1 gate correction 2026-07-10; audit rounds F1–F6, N1–N7, R2-A..C,
// R3-A..C, R4-A/B — see RUN1_GATE_CORRECTION_DESIGN.md §AMENDMENTS ROUNDS
// 1–5). SPIKE-BRANCH-ONLY · Sol re-audit #5 APPROVED 2026-07-10.
//
// This is THE shared module (no import cycles): the readiness checker and the
// executor both consume the provider interface, production registry, binding,
// frozen-corpus loader, output-path constants, and output recorder from here.
//
// Sol D3: machine gates read machine-readable manifests — JSON authoritative;
// prose never parsed. Readers are STRICT, TOTAL, FAIL-CLOSED (AM-F5), with
// PHYSICAL record confinement (AM-N5: symlinks rejected, realpath containment,
// argument-array git — no composed command strings).
//
// Sol D1: schemas/readers/infrastructure ONLY — no live artifact is created;
// canonical limo files stay ABSENT until the director/council produce them.

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { execFileSync } from 'child_process';
import type { CandidateVerdict } from './gold_hunt_dryrun';
import {
  ACTIVATION_DECISION, LIVE_ACTIVATION_FILES, MECHANISM_VALIDATION_REPORT_FILE,
  PROPOSED_ACTIVATION_INPUTS, projectLiveConditionRoles,
  projectLiveCorpusFreeze, projectLiveMechanismValidation, stableActivationJson,
  type ActivationAuthority, type ActivationManifestKind,
} from './goldHuntActivationManifests';
import {
  readStrictStep67MechanismValidationReport,
  STEP67_VALIDATION_TRANSCRIPT_PATHS,
} from './goldHuntStep67MechanismReport';

// ── hashing + shape validators (AM-F3/N4) ─────────────────────────────────────

export const sha256OfBytes = (buf: Buffer | string): string =>
  crypto.createHash('sha256').update(buf).digest('hex');

export const sha256OfFile = (p: string): string | null => {
  try { return sha256OfBytes(fs.readFileSync(p)); } catch { return null; }
};

/** AM-R2A: recursive freeze — the canonical corpus and every delivered pose
 *  copy are immutable; a provider mutation attempt throws (strict mode) and
 *  becomes a typed RUN-FAILED, never silent corruption of later inputs. */
export function deepFreeze<T>(x: T): T {
  if (x !== null && typeof x === 'object') {
    for (const v of Object.values(x as Record<string, unknown>)) deepFreeze(v);
    Object.freeze(x);
  }
  return x;
}

/** AM-R2A: a fresh, deeply-immutable copy for each provider attempt. */
export function deepCloneFrozen<T>(x: T): T {
  return deepFreeze(structuredClone(x));
}

/** A runtime-immutable ReadonlyMap facade. `ReadonlyMap` by itself is only a
 * TypeScript promise: an exported `new Map()` can still be cast and mutated at
 * runtime. This facade exposes only reads/iteration and closes over the actual
 * Map, so no `set`, `delete`, or `clear` capability crosses the boundary. */
export function immutableReadonlyMap<K, V>(entries: Iterable<readonly [K, V]>): ReadonlyMap<K, V> {
  const state = new Map<K, V>(entries);
  let facade: ReadonlyMap<K, V>;
  const view = {
    get size(): number { return state.size; },
    has: (key: K): boolean => state.has(key),
    get: (key: K): V | undefined => state.get(key),
    entries: (): MapIterator<[K, V]> => state.entries(),
    keys: (): MapIterator<K> => state.keys(),
    values: (): MapIterator<V> => state.values(),
    forEach: (callbackfn: (value: V, key: K, map: ReadonlyMap<K, V>) => void, thisArg?: unknown): void => {
      state.forEach((value, key) => callbackfn.call(thisArg, value, key, facade));
    },
    [Symbol.iterator]: (): MapIterator<[K, V]> => state[Symbol.iterator](),
    [Symbol.toStringTag]: 'Map',
  };
  facade = Object.freeze(view) as unknown as ReadonlyMap<K, V>;
  return facade;
}

/** AM-R3A: TOTAL error→text normalization. CANNOT itself throw — handles
 *  null, undefined, primitives, symbols, non-string `message` values, and
 *  throwing property accessors. Scope (narrowed per Sol re-audit #4): every
 *  catch that RENDERS a caught value into surfaced text routes through this
 *  — `(e as Error).message` casts are banned there. Catches that return a
 *  fixed value/null without rendering the caught value (e.g. sha256OfFile,
 *  gitOut, existsSync guards) intentionally do not call it. */
export function safeErrorText(e: unknown): string {
  try {
    if (e === null) return 'null (thrown)';
    if (e === undefined) return 'undefined (thrown)';
    const t = typeof e;
    if (t === 'string') return (e as string).slice(0, 200) || '(empty string thrown)';
    if (t === 'number' || t === 'boolean' || t === 'bigint') return String(e);
    if (t === 'symbol') return '(symbol thrown)';
    if (t === 'function') return '(function thrown)';
    let msg: unknown;
    try { msg = (e as { message?: unknown }).message; } catch { msg = undefined; }
    if (typeof msg === 'string' && msg.length > 0) return msg.slice(0, 200);
    try {
      const s = JSON.stringify(e);
      if (typeof s === 'string' && s.length > 0) return s.slice(0, 200);
    } catch { /* fall through */ }
    try { return String(e).slice(0, 200); } catch { return '(unprintable thrown value)'; }
  } catch { return '(unprintable thrown value)'; }
}

const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
const isArr = (x: unknown): x is unknown[] => Array.isArray(x);
const isObj = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);
export const isSha256Hex = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
export const isCommit40 = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{40}$/.test(x);
export const isIsoUtc = (x: unknown): x is string =>
  typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(x) && !Number.isNaN(Date.parse(x));

// ── git via argument arrays (AM-N5: special filenames handled literally) ──────

export const gitOut = (args: string[], cwd: string): string | null => {
  try { return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; }
};
const gitTracked = (rel: string, cwd: string): boolean => gitOut(['ls-files', '--error-unmatch', '--', rel], cwd) !== null;
const gitClean = (rel: string, cwd: string): boolean => gitOut(['status', '--porcelain', '--', rel], cwd) === '';

// ── typed read outcome (fail-closed everywhere) ───────────────────────────────

export type ReadOutcome<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = <T>(error: string): ReadOutcome<T> => ({ ok: false, error });

/** AM-F5 totality wrapper: an unexpected reader exception is a TYPED failure.
 *  AM-R3A: normalized via safeErrorText — total even for non-Error throws. */
function totalRead<T>(label: string, body: () => ReadOutcome<T>): ReadOutcome<T> {
  try { return body(); } catch (e) {
    return fail(`${label}: reader exception (fail-closed): ${safeErrorText(e)}`);
  }
}

function parseJson(p: string, label: string): ReadOutcome<Record<string, unknown>> {
  if (!fs.existsSync(p)) return fail(`${label}: file absent at ${p}`);
  try {
    const v = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!isObj(v)) return fail(`${label}: not a JSON object`);
    return { ok: true, value: v };
  } catch (e) {
    return fail(`${label}: unparseable JSON (${safeErrorText(e).slice(0, 80)})`);
  }
}

/** AM-F4 + AM-N5: verify a referenced record file — null-guarded, SYMLINK-FREE
 *  (evidence is committed bytes, never a pointer elsewhere), lexically AND
 *  physically root-confined (realpath), existing, byte-hash-matched,
 *  git-TRACKED, and UNMODIFIED vs HEAD in its repo. Every failure typed. */
function verifyRecordRef(baseDir: string, gitRoot: string, ref: unknown, label: string): string | null {
  if (!isObj(ref)) return `${label}: record entry is null/not an object`;
  if (!isStr(ref.path) || !isSha256Hex(ref.sha256)) return `${label}: record needs path + 64-hex sha256`;
  const abs = path.resolve(baseDir, ref.path);
  const base = path.resolve(baseDir);
  if (!(abs === base || abs.startsWith(base + path.sep))) {
    return `${label}: reference escapes its declared root (${ref.path})`;
  }
  // AM-N5: reject symlinks BEFORE any read — a committed link whose bytes live
  // outside the repo is not committed evidence.
  let lst: fs.Stats;
  try { lst = fs.lstatSync(abs); } catch { return `${label}: referenced file absent (${ref.path})`; }
  if (lst.isSymbolicLink()) return `${label}: referenced file is a SYMBOLIC LINK (${ref.path}) — evidence records must be regular committed files, never pointers`;
  if (!lst.isFile()) return `${label}: referenced path is not a regular file (${ref.path})`;
  // AM-N5: physical containment — the resolved real path must live under the
  // real base (defends against symlinked parent directories too).
  try {
    const real = fs.realpathSync(abs);
    const realBase = fs.realpathSync(base);
    if (!(real === realBase || real.startsWith(realBase + path.sep))) {
      return `${label}: resolved real path escapes the declared root (${ref.path})`;
    }
  } catch { return `${label}: real path unresolvable (${ref.path})`; }
  const actual = sha256OfFile(abs);
  if (actual === null) return `${label}: referenced file unreadable (${ref.path})`;
  if (actual !== ref.sha256) return `${label}: sha256 mismatch for ${ref.path} (recorded ${String(ref.sha256).slice(0, 12)}… ≠ actual ${actual.slice(0, 12)}…)`;
  const rel = path.relative(gitRoot, abs);
  if (!gitTracked(rel, gitRoot)) return `${label}: referenced file is UNTRACKED (${ref.path}) — evidence records must be committed`;
  if (!gitClean(rel, gitRoot)) return `${label}: referenced file is MODIFIED vs HEAD (${ref.path})`;
  return null;
}

/** AM-F2: condition records must cover the required set EXACTLY — no
 *  duplicates, no missing, no extras. Returns the typed failure or null. */
function checkConditionSet(conditions: unknown, required: ReadonlyArray<string>, label: string): string | null {
  if (!isArr(conditions)) return `${label}: conditions must be an array`;
  const seen = new Set<string>();
  for (const c of conditions) {
    if (!isObj(c)) return `${label}: condition entry is null/not an object`;
    if (!isStr(c.conditionId)) return `${label}: condition missing conditionId`;
    if (seen.has(c.conditionId)) return `${label}: DUPLICATE condition record '${c.conditionId}'`;
    seen.add(c.conditionId);
  }
  const missing = required.filter((r) => !seen.has(r));
  if (missing.length > 0) return `${label}: no record for preregistered condition(s) [${missing.join(', ')}]`;
  const extra = [...seen].filter((s) => !required.includes(s));
  if (extra.length > 0) return `${label}: EXTRA condition record(s) [${extra.join(', ')}] — the set must equal the preregistered conditions exactly`;
  return null;
}

// Activation Plan Step 6 — exact committed authorization and proposed-input
// pins. Candidate fixtures remain schema-v1 compatible; activation-grade
// reads additionally require this closed header and verify every referenced
// byte against its repository.
export const ACTIVATION_STEP67_DECISION = Object.freeze({
  decisionId: ACTIVATION_DECISION.decisionId,
  decisionDate: ACTIVATION_DECISION.decisionDate,
  recordPath: ACTIVATION_DECISION.record.path,
  recordSha256: ACTIVATION_DECISION.record.sha256,
  recordCommit: ACTIVATION_DECISION.record.commit,
  writerPath: 'scripts/generate_gold_live_activation_manifests.ts',
});

const ACTIVATION_PROPOSED_INPUTS: Readonly<Record<ActivationManifestKind, { path: string; sha256: string }>> =
  Object.freeze(Object.fromEntries(Object.entries(PROPOSED_ACTIVATION_INPUTS).map(([kind, pin]) => [kind, { path: pin.file, sha256: pin.sha256 }])) as Record<ActivationManifestKind, { path: string; sha256: string }>);

export interface ActivationReadOptions { mode?: 'candidate' | 'activation'; repoDir?: string }

function activationHeaderError(
  value: Record<string, unknown>,
  kind: ActivationManifestKind,
  limoCoreDir: string,
  repoDir: string | undefined,
  allowedTopKeys: ReadonlyArray<string>,
): string | null {
  const exactKeys = (candidate: Record<string, unknown>, expected: ReadonlyArray<string>): boolean =>
    Object.keys(candidate).sort().join(',') === [...expected].sort().join(',');
  if (value.status !== 'LIVE') return `${kind}: activation read requires top-level status LIVE`;
  const extra = Object.keys(value).filter((key) => !allowedTopKeys.includes(key));
  const missing = allowedTopKeys.filter((key) => !Object.prototype.hasOwnProperty.call(value, key));
  if (extra.length > 0 || missing.length > 0) return `${kind}: LIVE top-level schema mismatch (extra=[${extra.join(', ')}], missing=[${missing.join(', ')}])`;
  const auth = value.activationAuthority;
  if (!isObj(auth)) return `${kind}: activationAuthority missing/not an object`;
  const authKeys = Object.keys(auth).sort();
  if (authKeys.join(',') !== ['decisionDate', 'decisionId', 'proposedSource', 'record', 'writer'].sort().join(',')) return `${kind}: activationAuthority is not the closed five-field schema`;
  if (auth.decisionId !== ACTIVATION_STEP67_DECISION.decisionId || auth.decisionDate !== ACTIVATION_STEP67_DECISION.decisionDate) return `${kind}: activationAuthority does not name the ruled Step-6/7 decision`;
  if (!isObj(auth.record) || !exactKeys(auth.record, ['path', 'sha256', 'commit'])
      || auth.record.path !== ACTIVATION_STEP67_DECISION.recordPath
      || auth.record.sha256 !== ACTIVATION_STEP67_DECISION.recordSha256
      || auth.record.commit !== ACTIVATION_STEP67_DECISION.recordCommit) return `${kind}: activation decision record identity is not exact`;
  const limoRoot = path.dirname(limoCoreDir);
  const recordErr = verifyRecordRef(limoCoreDir, limoRoot, auth.record, `${kind} activation decision`);
  if (recordErr !== null) return recordErr;
  const decisionResolved = gitOut(['rev-parse', `${ACTIVATION_STEP67_DECISION.recordCommit}^{commit}`], limoRoot);
  if (decisionResolved !== ACTIVATION_STEP67_DECISION.recordCommit) return `${kind}: activation decision commit does not resolve exactly`;
  try { execFileSync('git', ['merge-base', '--is-ancestor', ACTIVATION_STEP67_DECISION.recordCommit, 'HEAD'], { cwd: limoRoot, stdio: 'ignore' }); }
  catch { return `${kind}: current limo HEAD does not contain the activation decision commit`; }
  const proposed = ACTIVATION_PROPOSED_INPUTS[kind];
  if (!isObj(auth.proposedSource) || !exactKeys(auth.proposedSource, ['path', 'sha256'])
      || auth.proposedSource.path !== proposed.path || auth.proposedSource.sha256 !== proposed.sha256) return `${kind}: proposed-source identity is not the exact authorized pin`;
  const proposedErr = verifyRecordRef(limoCoreDir, limoRoot, auth.proposedSource, `${kind} proposed source`);
  if (proposedErr !== null) return proposedErr;
  if (repoDir === undefined) return `${kind}: activation read needs repoDir to verify the writer identity`;
  if (!isObj(auth.writer) || !exactKeys(auth.writer, ['path', 'sha256', 'commit'])
      || auth.writer.path !== ACTIVATION_STEP67_DECISION.writerPath
      || !isSha256Hex(auth.writer.sha256) || !isCommit40(auth.writer.commit)) return `${kind}: writer identity is missing/malformed`;
  const writerErr = verifyRecordRef(repoDir, repoDir, auth.writer, `${kind} LIVE writer`);
  if (writerErr !== null) return writerErr;
  const resolved = gitOut(['rev-parse', `${auth.writer.commit}^{commit}`], repoDir);
  if (resolved === null) return `${kind}: writer commit does not resolve`;
  const currentRepoHead = gitOut(['rev-parse', 'HEAD'], repoDir);
  if (currentRepoHead === null || auth.writer.commit !== currentRepoHead) {
    return `${kind}: LIVE writer provenance is not bound to the exact current ECN HEAD`;
  }
  let committedWriter: Buffer;
  try { committedWriter = execFileSync('git', ['show', `${resolved}:${ACTIVATION_STEP67_DECISION.writerPath}`], { cwd: repoDir, maxBuffer: 16 * 1024 * 1024 }); }
  catch { return `${kind}: writer commit does not contain the writer source`; }
  if (sha256OfBytes(committedWriter) !== auth.writer.sha256) return `${kind}: writer commit does not contain the exact writer bytes`;

  // The canonical LIVE record itself is committed evidence.  A valid header
  // on an untracked or modified JSON file is not activation authority.
  const liveFile = LIVE_ACTIVATION_FILES[kind];
  const liveSha = sha256OfFile(path.join(limoCoreDir, liveFile));
  if (liveSha === null) return `${kind}: canonical LIVE file is absent/unreadable`;
  const liveErr = verifyRecordRef(limoCoreDir, limoRoot, { path: liveFile, sha256: liveSha }, `${kind} LIVE manifest`);
  if (liveErr !== null) return liveErr;

  // Replay the closed projection from the exact pinned PROPOSED bytes.  This
  // rejects a hand-authored LIVE body even when its provenance header names
  // the right sources.
  let proposedValue: unknown;
  try { proposedValue = JSON.parse(fs.readFileSync(path.join(limoCoreDir, proposed.path), 'utf8')); }
  catch { return `${kind}: exact proposed source is not parseable JSON during replay`; }
  let expected: unknown;
  const authority = auth as unknown as ActivationAuthority;
  if (kind === 'roles') expected = projectLiveConditionRoles(proposedValue, authority);
  else if (kind === 'corpus') expected = projectLiveCorpusFreeze(proposedValue, authority);
  else {
    const conditions = value.conditions;
    if (!isArr(conditions) || conditions.length === 0 || !isObj(conditions[0]) || !isObj(conditions[0].councilValidation)
        || conditions[0].councilValidation.reportPath !== MECHANISM_VALIDATION_REPORT_FILE
        || !isSha256Hex(conditions[0].councilValidation.reportSha256)) {
      return `${kind}: canonical mechanism-report binding is missing before projection replay`;
    }
    expected = projectLiveMechanismValidation(proposedValue, authority, {
      path: MECHANISM_VALIDATION_REPORT_FILE,
      sha256: conditions[0].councilValidation.reportSha256,
    });
  }
  if (stableActivationJson(value) !== stableActivationJson(expected)) {
    return `${kind}: LIVE body does not equal deterministic replay from the pinned PROPOSED source`;
  }
  return null;
}

// ── canonical filenames + the preregistered grid (single source) ──────────────

export const PROMOTION_PREREQ_FILE = 'GOLD_STANDARD_HUNT_PROMOTION_PREREQ.json';
export const MECHANISM_VALIDATION_FILE = 'GOLD_STANDARD_HUNT_MECHANISM_VALIDATION.json';
export const CORPUS_FREEZE_FILE = 'GOLD_STANDARD_HUNT_CORPUS_FREEZE.json';
export const QA_M0_009_DISPOSITION_FILE = 'GOLD_STANDARD_HUNT_QA_M0_009_DISPOSITION.json';
export const ATTESTATION_FILE = 'GOLD_STANDARD_HUNT_RUN1_GATE_ATTESTATION.json';
export const ATTESTATION_MD_FILE = 'GOLD_STANDARD_HUNT_RUN1_GATE_ATTESTATION.md';
export const BENCHMARK_CONFIRMATION_FILE = 'GOLD_STANDARD_BENCHMARK_FREEZE_CONFIRMATION.md';

/** AM-F3: the frozen EXACT literals. The reader accepts nothing else. */
export const ATTESTATION_RUN_COMMAND = 'npm run run:gold-hunt';
export const ATTESTATION_STATEMENT =
  'After this attestation, no code/protocol edits may occur until the run result is written. '
  + 'If execution fails, the failure is recorded as the run outcome or as infrastructure-blocked, not repaired mid-run.';

/** The preregistered grid (§3): fixed seeds, fixed conditions. */
export const PREREGISTERED_SEEDS: ReadonlyArray<number> = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
export const PREREGISTERED_CONDITIONS: ReadonlyArray<string> = ['classical', 'math0', 'gametheory', 'cross-domain'];
export const PREREGISTERED_RUN_COUNT = 48;

/** AM-F6/N3: ONE set of output-path constants, exact casing per directory,
 *  consumed by readiness G6, refuse-overwrite, AND the writers. */
export const RESULT_OUTPUT_FILES = {
  limo: {
    result: 'GOLD_STANDARD_HUNT_RESULT.md',
    catalog: 'GOLD_STANDARD_HUNT_WALL_CATALOG.json',
    manifest: 'GOLD_STANDARD_HUNT_RUN_MANIFEST.json',
  },
  artifacts: {
    result: 'gold_standard_hunt_result.md',
    catalog: 'gold_standard_hunt_wall_catalog.json',
    manifest: 'gold_standard_hunt_run_manifest.json',
  },
} as const;

export type OutputKind = 'manifest' | 'catalog' | 'result';

/** All six exact output paths (AM-N3: G6 and the executor inspect the SAME set). */
export function resultOutputPaths(limoCoreDir: string, artifactsDir: string): Array<{ dest: 'limo' | 'artifacts'; kind: OutputKind; abs: string }> {
  const out: Array<{ dest: 'limo' | 'artifacts'; kind: OutputKind; abs: string }> = [];
  for (const kind of ['manifest', 'catalog', 'result'] as const) {
    out.push({ dest: 'limo', kind, abs: path.join(limoCoreDir, RESULT_OUTPUT_FILES.limo[kind]) });
    out.push({ dest: 'artifacts', kind, abs: path.join(artifactsDir, RESULT_OUTPUT_FILES.artifacts[kind]) });
  }
  return out;
}

/** Sol D2 + AM-N7: the PROTECTED HUNT FILE SET (limo-core-relative). The
 *  benchmark ruling record decides G4, so it is protected like the protocol. */
export const PROTECTED_HUNT_FILES: ReadonlyArray<string> = [
  'GOLD_STANDARD_HUNT_PREREGISTRATION.md',
  'GOLD_STANDARD_HUNT_PREREGISTRATION.sha256',
  'GOLD_STANDARD_HUNT_PREREGISTRATION.frozen_at_utc.txt',
  'GOLD_STANDARD_HUNT_PASSIVE_LEDGER_AMENDMENT.md',
  BENCHMARK_CONFIRMATION_FILE,
  'GOLD_STANDARD_NOVELTY_INVENTORY_FREEZE.json',
  'GOLD_STANDARD_BENCHMARK_FREEZE.json',
  'GOLD_STANDARD_BUDGET_FREEZE.json',
  PROMOTION_PREREQ_FILE,
  MECHANISM_VALIDATION_FILE,
  CORPUS_FREEZE_FILE,
  QA_M0_009_DISPOSITION_FILE,
  'GOLD_STANDARD_HUNT_CONDITION_ROLES.json',   // Option B: role binding is attestation-covered (post-attestation role change -> G11 red)
  // Codex round-3 D4 (2026-07-14): every adopted amendment record, the
  // composition validation-attestation record, and the CONSUMED novelty
  // artifact are protected-set members (attestation-covered; G8b enforces
  // tracked/unmodified discipline on whichever exist).
  'GOLD_STANDARD_HUNT_S11_CLOSED_BASIS_ADOPTION.json',
  'GOLD_STANDARD_HUNT_S13_MATHTECHNIQUE_ADOPTION.json',
  'GOLD_STANDARD_HUNT_S14_ZERO_BASELINE_ADOPTION.json',
  'GOLD_STANDARD_HUNT_S13_COMPOSITION_VALIDATION_ATTESTATION.json',
  'GOLD_STANDARD_HUNT_NOVELTY_COVERAGE_MANIFEST_PROPOSED.json',
  // Codex round-7 §22.6: the CONSUMED LIVE novelty manifest is protected —
  // protecting only the PROPOSED filename is insufficient once activation
  // performs the PROPOSED→LIVE transition.
  'GOLD_STANDARD_HUNT_NOVELTY_COVERAGE_MANIFEST.json',
  // Codex round-5 E1.5: both split S12 artifacts are protected-set members.
  'GOLD_STANDARD_HUNT_S12_SELECTION_RULING_RECORD_PROPOSED.json',
  'GOLD_STANDARD_HUNT_S12_MEASUREMENT_REPORT_PROPOSED.json',
  // Codex round-9 §24 (I-K6): the FRESH-CORPUS DESIGN SPECIFICATION is a
  // protected-set member — activation consumes its tracked, committed,
  // clean, byte-verified form (attestation coverage + the S12 activation
  // tracked/clean discipline enforce it).
  'GOLD_STANDARD_HUNT_MATH0_FRESH_CORPUS_DESIGN_SPEC_PROPOSED.json',
  // Activation Steps 6–7: the canonical independent mechanism report and
  // every transcript it replays are attestation-covered protected evidence.
  MECHANISM_VALIDATION_REPORT_FILE,
  ...Object.values(STEP67_VALIDATION_TRANSCRIPT_PATHS).map((rel) => rel.replace(/^core\//, '')),
];

// ── promotion prereq (Sol Q2; AM-F4 codeCommit binding) ───────────────────────

export const PROMOTION_TERMINAL_STATUS = 'PROMOTION_PREREQ_SATISFIED';
export const COUNCIL_VERDICT_ACCEPTED = 'COUNCIL_VALIDATED';

export interface PromotionPrereq {
  schemaVersion: 1;
  status: string;
  directorRulingDate: string;
  promotedScope: string;
  codeCommit: string;
  councilValidationRecords: Array<{ path: string; sha256: string; verdict: string }>;
  claimRescopeRecords: Array<{ path: string; sha256: string }>;
  directorApproved: boolean;
}

export function readPromotionPrereq(limoCoreDir: string, repoDir: string): ReadOutcome<PromotionPrereq> {
  return totalRead('promotion-prereq', () => {
    const limoRoot = path.dirname(limoCoreDir);
    const j = parseJson(path.join(limoCoreDir, PROMOTION_PREREQ_FILE), 'promotion-prereq');
    if (!j.ok) return j as ReadOutcome<PromotionPrereq>;
    const v = j.value;
    if (v.schemaVersion !== 1) return fail('promotion-prereq: schemaVersion must be 1');
    if (!isStr(v.status)) return fail('promotion-prereq: status missing');
    if (v.status !== PROMOTION_TERMINAL_STATUS) return fail(`promotion-prereq: status '${v.status}' is not the terminal '${PROMOTION_TERMINAL_STATUS}' — the gate stays red on any non-terminal status`);
    if (!isStr(v.directorRulingDate) || !isStr(v.promotedScope)) return fail('promotion-prereq: directorRulingDate/promotedScope missing');
    if (v.directorApproved !== true) return fail('promotion-prereq: directorApproved must be exactly true');
    if (!isCommit40(v.codeCommit)) return fail(`promotion-prereq: codeCommit must be a 40-hex commit (got '${String(v.codeCommit).slice(0, 24)}')`);
    const resolved = gitOut(['rev-parse', `${v.codeCommit}^{commit}`], repoDir);
    if (resolved === null) return fail(`promotion-prereq: codeCommit ${v.codeCommit.slice(0, 12)}… does not resolve in ECN Code`);
    const head = gitOut(['rev-parse', 'HEAD'], repoDir);
    if (head !== resolved) return fail(`promotion-prereq: codeCommit ${resolved.slice(0, 12)}… ≠ current ECN Code HEAD ${String(head).slice(0, 12)}… — the promotion binds to the FINAL code state (re-issue B8 after code changes)`);
    if (!isArr(v.councilValidationRecords) || v.councilValidationRecords.length === 0) return fail('promotion-prereq: councilValidationRecords must be non-empty — a promotion with zero council records is not a promotion');
    for (const r of v.councilValidationRecords) {
      const err = verifyRecordRef(limoCoreDir, limoRoot, r, 'promotion-prereq councilValidationRecord');
      if (err !== null) return fail(err);
      if ((r as Record<string, unknown>).verdict !== COUNCIL_VERDICT_ACCEPTED) return fail(`promotion-prereq: councilValidationRecord verdict '${String((r as Record<string, unknown>).verdict)}' ≠ '${COUNCIL_VERDICT_ACCEPTED}'`);
    }
    if (!isArr(v.claimRescopeRecords)) return fail('promotion-prereq: claimRescopeRecords must be an array');
    for (const r of v.claimRescopeRecords) {
      const err = verifyRecordRef(limoCoreDir, limoRoot, r, 'promotion-prereq claimRescopeRecord');
      if (err !== null) return fail(err);
    }
    return { ok: true, value: v as unknown as PromotionPrereq };
  });
}

// ── mechanism validation (Sol D4; AM-F2/F4/F5) ────────────────────────────────

export interface MechanismConditionRecord {
  conditionId: string;
  providerId: string;
  providerVersion: string;
  councilValidation: { status: string; reportPath: string; reportSha256: string };
  providerSourceHashes: Array<{ path: string; sha256: string }>;
  corpus: { ref: string; sha256: string };
}

export interface MechanismValidation {
  schemaVersion: 1;
  conditions: MechanismConditionRecord[];
  directorApproved: boolean;
}

export function readMechanismValidation(
  limoCoreDir: string,
  repoDir: string,
  requiredConditions: ReadonlyArray<string> = PREREGISTERED_CONDITIONS,
  options: ActivationReadOptions = {},
): ReadOutcome<MechanismValidation> {
  return totalRead('mechanism-validation', () => {
    const limoRoot = path.dirname(limoCoreDir);
    const j = parseJson(path.join(limoCoreDir, MECHANISM_VALIDATION_FILE), 'mechanism-validation');
    if (!j.ok) return j as ReadOutcome<MechanismValidation>;
    const v = j.value;
    if (v.schemaVersion !== 1) return fail('mechanism-validation: schemaVersion must be 1');
    if (options.mode === 'activation') {
      const activationErr = activationHeaderError(v, 'mechanism', limoCoreDir, options.repoDir ?? repoDir,
        ['schemaVersion', 'status', 'activationAuthority', 'directorApproved', 'conditions']);
      if (activationErr !== null) return fail(`mechanism-validation: ${activationErr}`);
      const first = isArr(v.conditions) && v.conditions.length > 0 && isObj(v.conditions[0])
        && isObj(v.conditions[0].councilValidation) ? v.conditions[0].councilValidation : null;
      if (first === null || !isSha256Hex(first.reportSha256)) {
        return fail('mechanism-validation: canonical Step-6/7 report hash is missing after replay');
      }
      const strictReport = readStrictStep67MechanismValidationReport(
        path.dirname(limoCoreDir), options.repoDir ?? repoDir, first.reportSha256,
      );
      if (!strictReport.ok) return fail(`mechanism-validation: Step-6/7 report authority refused (${strictReport.error})`);
    }
    if (v.directorApproved !== true) return fail('mechanism-validation: directorApproved must be exactly true');
    const setErr = checkConditionSet(v.conditions, requiredConditions, 'mechanism-validation');
    if (setErr !== null) return fail(setErr);
    for (const c of v.conditions as Array<Record<string, unknown>>) {
      if (!isStr(c.providerId) || !isStr(c.providerVersion)) {
        return fail(`mechanism-validation[${String(c.conditionId)}]: providerId/providerVersion missing`);
      }
      const cv = c.councilValidation;
      if (!isObj(cv) || cv.status !== COUNCIL_VERDICT_ACCEPTED) {
        return fail(`mechanism-validation[${c.conditionId}]: councilValidation.status must be '${COUNCIL_VERDICT_ACCEPTED}' (got '${String(isObj(cv) ? cv.status : cv)}') — self-tested is not enough for this gate`);
      }
      const repErr = verifyRecordRef(limoCoreDir, limoRoot, { path: cv.reportPath, sha256: cv.reportSha256 }, `mechanism-validation[${c.conditionId}] validation report`);
      if (repErr !== null) return fail(repErr);
      if (options.mode === 'activation' && cv.reportPath !== 'GOLD_HUNT_ACTIVATION_STEP6_7_MECHANISM_VALIDATION_REPORT.json') {
        return fail(`mechanism-validation[${c.conditionId}]: activation requires the canonical Step-6/7 mechanism-validation report`);
      }
      if (!isArr(c.providerSourceHashes) || c.providerSourceHashes.length === 0) {
        return fail(`mechanism-validation[${c.conditionId}]: providerSourceHashes must be non-empty — the exact frozen provider sources are the mechanism`);
      }
      for (const s of c.providerSourceHashes) {
        const err = verifyRecordRef(repoDir, repoDir, s, `mechanism-validation[${c.conditionId}] provider source`);
        if (err !== null) return fail(err);
      }
      const corpus = c.corpus;
      if (!isObj(corpus) || !isStr(corpus.ref) || !isSha256Hex(corpus.sha256)) {
        return fail(`mechanism-validation[${c.conditionId}]: corpus{ref, 64-hex sha256} missing`);
      }
    }
    return { ok: true, value: v as unknown as MechanismValidation };
  });
}

// ── corpus freeze (AM-F2/F4/F5) ───────────────────────────────────────────────

export interface CorpusConditionRecord {
  conditionId: string;
  corpusPath: string;
  sha256: string;
  poseCount: number;
}

export interface CorpusFreeze {
  schemaVersion: 1;
  conditions: CorpusConditionRecord[];
  directorApproved: boolean;
}

export function readCorpusFreeze(
  limoCoreDir: string,
  requiredConditions: ReadonlyArray<string> = PREREGISTERED_CONDITIONS,
  options: ActivationReadOptions = {},
): ReadOutcome<CorpusFreeze> {
  return totalRead('corpus-freeze', () => {
    const limoRoot = path.dirname(limoCoreDir);
    const j = parseJson(path.join(limoCoreDir, CORPUS_FREEZE_FILE), 'corpus-freeze');
    if (!j.ok) return j as ReadOutcome<CorpusFreeze>;
    const v = j.value;
    if (v.schemaVersion !== 1) return fail('corpus-freeze: schemaVersion must be 1');
    if (options.mode === 'activation') {
      const activationErr = activationHeaderError(v, 'corpus', limoCoreDir, options.repoDir,
        ['schemaVersion', 'status', 'activationAuthority', 'directorApproved', 'conditions']);
      if (activationErr !== null) return fail(`corpus-freeze: ${activationErr}`);
    }
    if (v.directorApproved !== true) return fail('corpus-freeze: directorApproved must be exactly true');
    const setErr = checkConditionSet(v.conditions, requiredConditions, 'corpus-freeze');
    if (setErr !== null) return fail(setErr);
    for (const c of v.conditions as Array<Record<string, unknown>>) {
      const err = verifyRecordRef(limoCoreDir, limoRoot, { path: c.corpusPath, sha256: c.sha256 }, `corpus-freeze[${c.conditionId}]`);
      if (err !== null) return fail(err);
      if (!Number.isInteger(c.poseCount) || (c.poseCount as number) < 1) return fail(`corpus-freeze[${c.conditionId}]: poseCount must be an integer ≥ 1`);
    }
    return { ok: true, value: v as unknown as CorpusFreeze };
  });
}

// ── the frozen corpus FILE (AM-N1: identity, not count) ───────────────────────

/** round-9 §24 (I-K5) — the DIRECTOR-RULED provider pose contract is the
 *  CLOSED {id, payload, domain?} envelope with a CLOSED domain enum. The
 *  optional top-level `domain` is the cross-domain ROUTING INPUT: REQUIRED
 *  on cross-domain poses, and on single-domain conditions it may appear
 *  only as the condition's own (self-consistent) domain — a foreign domain
 *  is a misplaced field and refuses at load. */
export const CLOSED_POSE_DOMAINS: ReadonlyArray<string> = Object.freeze(['classical', 'math0', 'gametheory']);
export type PoseDomain = 'classical' | 'math0' | 'gametheory';
export interface HuntPose { id: string; payload: unknown; domain?: PoseDomain }

/** Executor-only per-pose provenance/review metadata keys that frozen corpus
 *  FILES may carry (the V2 corpora and the fresh proposal do) — validated as
 *  the closed tolerated set at load, and NEVER provider-visible (the
 *  delivery boundary projects to the ruled envelope). */
export const EXECUTOR_ONLY_POSE_KEYS: ReadonlyArray<string> = Object.freeze([
  'equivalenceKey', 'inclusionReason', 'sourceCommit', 'sourceDateClass', 'sourcePath', 'templateClass', 'templateId',
]);

/** The machine-readable frozen-corpus schema, defined BEFORE any concrete B2
 *  corpus is issued. Ordered poses; unique ids; payload REQUIRED per pose. */
export interface FrozenCorpusFile {
  schemaVersion: 1;
  conditionId: string;
  poses: HuntPose[];
}

/** AM-N1: THE EXECUTOR loads and validates the frozen corpus — bytes hash vs
 *  the corpus-freeze record FIRST, then schema, identity, uniqueness, declared
 *  count. Provider-generated pose lists and provider-reported digests are
 *  never accepted as corpus identity. */
export function loadFrozenCorpus(limoCoreDir: string, record: CorpusConditionRecord): ReadOutcome<{ poses: ReadonlyArray<HuntPose> }> {
  return totalRead(`frozen-corpus[${record.conditionId}]`, () => {
    const abs = path.join(limoCoreDir, record.corpusPath);
    const actual = sha256OfFile(abs);
    if (actual === null) return fail(`frozen-corpus[${record.conditionId}]: file absent/unreadable (${record.corpusPath})`);
    if (actual !== record.sha256) return fail(`frozen-corpus[${record.conditionId}]: BYTES HASH MISMATCH (frozen ${record.sha256.slice(0, 12)}… ≠ on-disk ${actual.slice(0, 12)}…) — the corpus is not the frozen corpus`);
    const j = parseJson(abs, `frozen-corpus[${record.conditionId}]`);
    if (!j.ok) return j as ReadOutcome<{ poses: ReadonlyArray<HuntPose> }>;
    const v = j.value;
    if (v.schemaVersion !== 1) return fail(`frozen-corpus[${record.conditionId}]: schemaVersion must be 1`);
    if (v.conditionId !== record.conditionId) return fail(`frozen-corpus[${record.conditionId}]: file conditionId '${String(v.conditionId)}' ≠ freeze record conditionId`);
    if (!isArr(v.poses) || v.poses.length === 0) return fail(`frozen-corpus[${record.conditionId}]: poses must be a non-empty array`);
    const seen = new Set<string>();
    for (const p of v.poses) {
      if (!isObj(p) || !isStr(p.id)) return fail(`frozen-corpus[${record.conditionId}]: pose entry needs a non-empty id`);
      if (!('payload' in p)) return fail(`frozen-corpus[${record.conditionId}]: pose '${p.id}' missing payload`);
      if (seen.has(p.id)) return fail(`frozen-corpus[${record.conditionId}]: DUPLICATE pose id '${p.id}'`);
      seen.add(p.id);
      // round-9 §24 (I-K5) + round-10 §25.4 (R10-4, STRICT): validate the
      // RULED pose envelope at load — {id, payload, domain?} with the
      // CLOSED domain enum. Unknown keys (outside the envelope + the closed
      // executor-only metadata set) refuse; cross-domain poses REQUIRE the
      // routing domain; ordinary (classical/math0/gametheory) poses FORBID
      // the domain key ENTIRELY — the round-9 self-consistent-domain
      // tolerance is WITHDRAWN (the V2 corpora are regenerated without it).
      const poseKeys = Object.keys(p);
      const unknownKeys = poseKeys.filter((k) => k !== 'id' && k !== 'payload' && k !== 'domain' && !EXECUTOR_ONLY_POSE_KEYS.includes(k));
      if (unknownKeys.length > 0) {
        return fail(`frozen-corpus[${record.conditionId}]: pose '${p.id}' carries unknown key(s) [${unknownKeys.join(', ')}] outside the ruled {id, payload, domain?} envelope + executor-only metadata — refused`);
      }
      const d = (p as { domain?: unknown }).domain;
      if (record.conditionId === 'cross-domain') {
        if (d === undefined) {
          return fail(`frozen-corpus[${record.conditionId}]: pose '${p.id}' lacks the REQUIRED routing domain — cross-domain poses carry domain ∈ [${CLOSED_POSE_DOMAINS.join(', ')}] (ruled {id, payload, domain?} contract)`);
        }
        if (typeof d !== 'string' || !CLOSED_POSE_DOMAINS.includes(d)) {
          return fail(`frozen-corpus[${record.conditionId}]: pose '${p.id}' domain '${String(d).slice(0, 30)}' is not in the CLOSED domain enum [${CLOSED_POSE_DOMAINS.join(', ')}]`);
        }
      } else if (d !== undefined) {
        return fail(`frozen-corpus[${record.conditionId}]: pose '${p.id}' carries the domain key — ordinary corpus poses FORBID domain (the routing input exists ONLY on cross-domain poses; ruled {id, payload, domain?} contract, round-10 strict)`);
      }
    }
    if (v.poses.length !== record.poseCount) return fail(`frozen-corpus[${record.conditionId}]: ${v.poses.length} pose(s) in file ≠ declared poseCount ${record.poseCount}`);
    // AM-R2A: the canonical corpus is DEEP-FROZEN at load — nothing downstream
    // (including a misbehaving provider) can alter canonical id/payload state.
    return { ok: true, value: { poses: deepFreeze(v.poses as unknown as HuntPose[]) } };
  });
}

// ── the provider seam + PRODUCTION registry + binding (AM-N2, shared here) ────

/** One preregistered condition's validated mechanism as an executable surface.
 *  AM-N1: providers no longer supply poses — the executor hands them the exact
 *  frozen poses. Concrete implementations are council-validated B2
 *  deliverables; ONLY the control suite's synthetic provider exists today. */
export interface CorpusProvider {
  providerId: string;
  providerVersion: string;
  conditionId: string;
  /** B2 PHASE-1 AUTHORITY: providers return RAW candidate material ONLY
   *  (validated by the executor's admission authority against the
   *  RawHuntCandidate contract — self-assessment keys are refused). A
   *  provider NEVER returns criteriaPassed/resultClass/any pass flag.
   *  OPTION-B (Sol P1.3): observation runners additionally return
   *  `observation` — strict machine-readable data validated by the
   *  executor's observation-admission authority; accepted ONLY from a
   *  condition whose bound role is exactly OBSERVATION_ONLY. */
  attempt(pose: HuntPose, seed: number): Promise<{ status: string; candidate?: unknown; observation?: unknown }>;
}

export type ProviderRegistry = ReadonlyMap<
  string,
  (mechanismRecord: MechanismConditionRecord, corpusRecord: CorpusConditionRecord) => CorpusProvider
>;

export type BindOutcome =
  | { ok: true; providers: Map<string, CorpusProvider> }
  | { ok: false; error: string };

/** Bind one provider per preregistered condition, STRICTLY through the two
 *  attested manifests (AM-F2/N2). In the production sequence AND in readiness
 *  G12, this runs against the ACTUAL registry. */
export function bindProviders(
  mechanism: MechanismValidation,
  corpus: CorpusFreeze,
  registry: ProviderRegistry,
  requiredConditions: ReadonlyArray<string> = PREREGISTERED_CONDITIONS,
): BindOutcome {
  const providers = new Map<string, CorpusProvider>();
  for (const conditionId of requiredConditions) {
    const m = mechanism.conditions.find((x) => x.conditionId === conditionId);
    const c = corpus.conditions.find((x) => x.conditionId === conditionId);
    if (!m) return { ok: false, error: `bind: no mechanism-validation record for condition '${conditionId}'` };
    if (!c) return { ok: false, error: `bind: no corpus-freeze record for condition '${conditionId}'` };
    if (m.corpus.ref !== c.corpusPath) return { ok: false, error: `bind: corpus REF disagreement for '${conditionId}' (mechanism ref '${m.corpus.ref}' ≠ corpus-freeze path '${c.corpusPath}')` };
    if (m.corpus.sha256 !== c.sha256) return { ok: false, error: `bind: corpus hash disagreement for '${conditionId}' (mechanism ${m.corpus.sha256.slice(0, 12)}… ≠ freeze ${c.sha256.slice(0, 12)}…)` };
    const factory = registry.get(m.providerId);
    if (!factory) return { ok: false, error: `bind: providerId '${m.providerId}' (condition '${conditionId}') has no registered implementation — concrete providers are council-validated B2 deliverables; the executor never invents one` };
    // AM-R2C + AM-R3A: factory TOTALITY — construction exceptions (of ANY
    // thrown type, Error or not) become typed refusals, and the returned
    // value's fields are SNAPSHOT-READ UNDER GUARD before validation — a
    // throwing property accessor is a typed refusal, never an escape. The
    // bound provider is rebuilt from the validated snapshot, so later
    // accessor games cannot change what was validated.
    let provider: unknown;
    try {
      provider = factory(m, c);
    } catch (e) {
      return { ok: false, error: `bind: factory for '${m.providerId}' (condition '${conditionId}') THREW during construction (${safeErrorText(e)}) — typed refusal, never an escaping exception` };
    }
    if (provider === null || typeof provider !== 'object') {
      return { ok: false, error: `bind: factory for '${m.providerId}' (condition '${conditionId}') returned ${provider === null ? 'null' : typeof provider} — not a provider` };
    }
    let pid: unknown; let pver: unknown; let pcond: unknown; let pattempt: unknown;
    try {
      const p = provider as Record<string, unknown>;
      pid = p.providerId; pver = p.providerVersion; pcond = p.conditionId; pattempt = p.attempt;
    } catch (e) {
      return { ok: false, error: `bind: provider for '${conditionId}' THREW while reading its fields (${safeErrorText(e)}) — typed refusal, never an escaping accessor` };
    }
    if (!isStr(pid) || !isStr(pver) || !isStr(pcond) || typeof pattempt !== 'function') {
      return { ok: false, error: `bind: factory for '${m.providerId}' (condition '${conditionId}') returned an INCOMPLETE provider — non-empty providerId/providerVersion/conditionId and a callable attempt() are required` };
    }
    if (pcond !== conditionId || pid !== m.providerId) {
      return { ok: false, error: `bind: registry returned a mismatched provider for '${conditionId}' (got ${pid}/${pcond})` };
    }
    if (pver !== m.providerVersion) {
      return { ok: false, error: `bind: RUNTIME provider version '${pver}' ≠ manifest providerVersion '${m.providerVersion}' for '${conditionId}' — the frozen mechanism version is the only executable one` };
    }
    // AM-R4A: the bound wrapper keeps the VALIDATED METADATA SNAPSHOT (live
    // metadata reads are never restored) but invokes the captured function
    // with the ORIGINAL provider as receiver — a legitimate METHOD-style
    // provider whose attempt() reads instance state must survive binding.
    // Invocation failures become typed RUN-FAILED inside executeHunt.
    const boundReceiver = provider;
    const boundAttempt = pattempt as CorpusProvider['attempt'];
    providers.set(conditionId, {
      providerId: pid, providerVersion: pver, conditionId: pcond,
      attempt: (pose, seed) => Reflect.apply(boundAttempt, boundReceiver, [pose, seed]),
    });
  }
  return { ok: true, providers };
}

// ── QA-M0-009 disposition (Sol Q3; AM-F4/F5) ──────────────────────────────────

export interface QaM0009Disposition {
  schemaVersion: 1;
  status: 'COUNCIL_VALIDATED_FULL_FIX' | 'DIRECTOR_ADOPTED_CAVEAT';
  councilRecords?: Array<{ path: string; sha256: string; verdict: string }>;
  caveatReport?: { path: string; sha256: string };
  directorApproved: boolean;
}

export function readQaM0009Disposition(limoCoreDir: string): ReadOutcome<QaM0009Disposition> {
  return totalRead('qa-m0-009-disposition', () => {
    const limoRoot = path.dirname(limoCoreDir);
    const j = parseJson(path.join(limoCoreDir, QA_M0_009_DISPOSITION_FILE), 'qa-m0-009-disposition');
    if (!j.ok) return j as ReadOutcome<QaM0009Disposition>;
    const v = j.value;
    if (v.schemaVersion !== 1) return fail('qa-m0-009-disposition: schemaVersion must be 1');
    if (v.directorApproved !== true) return fail('qa-m0-009-disposition: directorApproved must be exactly true');
    if (v.status === 'COUNCIL_VALIDATED_FULL_FIX') {
      if (!isArr(v.councilRecords) || v.councilRecords.length === 0) return fail('qa-m0-009-disposition: COUNCIL_VALIDATED_FULL_FIX requires non-empty councilRecords');
      for (const r of v.councilRecords) {
        const err = verifyRecordRef(limoCoreDir, limoRoot, r, 'qa-m0-009-disposition councilRecord');
        if (err !== null) return fail(err);
        if ((r as Record<string, unknown>).verdict !== COUNCIL_VERDICT_ACCEPTED) return fail(`qa-m0-009-disposition: councilRecord verdict '${String((r as Record<string, unknown>).verdict)}' ≠ '${COUNCIL_VERDICT_ACCEPTED}'`);
      }
      return { ok: true, value: v as unknown as QaM0009Disposition };
    }
    if (v.status === 'DIRECTOR_ADOPTED_CAVEAT') {
      const err = verifyRecordRef(limoCoreDir, limoRoot, v.caveatReport, 'qa-m0-009-disposition caveatReport');
      if (err !== null) return fail(err);
      return { ok: true, value: v as unknown as QaM0009Disposition };
    }
    return fail(`qa-m0-009-disposition: status '${String(v.status)}' is not in the closed set {COUNCIL_VALIDATED_FULL_FIX, DIRECTOR_ADOPTED_CAVEAT}`);
  });
}

// ── the Run-1 attestation (Sol D2/D6; AM-F3/N4 exactness) ─────────────────────

export interface Run1Attestation {
  schemaVersion: 1;
  attestedAtUtc: string;
  ecnCodeHead: string;
  limoProtocolCommit: string;
  freezeHashes: { noveltyInventory: string; benchmark: string; budget: string };
  protectedFiles: Array<{ path: string; sha256: string }>;
  runCommand: string;
  statement: string;
  directorApproved: boolean;
}

export function readAttestation(limoCoreDir: string): ReadOutcome<Run1Attestation> {
  return totalRead('attestation', () => {
    const j = parseJson(path.join(limoCoreDir, ATTESTATION_FILE), 'attestation');
    if (!j.ok) return j as ReadOutcome<Run1Attestation>;
    const v = j.value;
    if (v.schemaVersion !== 1) return fail('attestation: schemaVersion must be 1');
    if (!isIsoUtc(v.attestedAtUtc)) return fail('attestation: attestedAtUtc must be a valid ISO-8601 timestamp');
    if (!isCommit40(v.ecnCodeHead)) return fail('attestation: ecnCodeHead must be a 40-hex commit');
    if (!isCommit40(v.limoProtocolCommit)) return fail('attestation: limoProtocolCommit must be a 40-hex commit');
    if (v.runCommand !== ATTESTATION_RUN_COMMAND) return fail(`attestation: runCommand must be EXACTLY '${ATTESTATION_RUN_COMMAND}'`);
    if (v.statement !== ATTESTATION_STATEMENT) return fail('attestation: statement must be EXACTLY the frozen no-edit statement (ATTESTATION_STATEMENT)');
    if (v.directorApproved !== true) return fail('attestation: directorApproved must be exactly true');
    const fh = v.freezeHashes;
    // AM-N4: freeze hashes are 64-hex semantic content hashes — arbitrary
    // nonempty strings are refusals.
    if (!isObj(fh) || !isSha256Hex(fh.noveltyInventory)) return fail('attestation: freezeHashes.noveltyInventory must be a 64-hex sha256');
    if (!isSha256Hex(fh.benchmark)) return fail('attestation: freezeHashes.benchmark must be a 64-hex sha256');
    if (!isSha256Hex(fh.budget)) return fail('attestation: freezeHashes.budget must be a 64-hex sha256');
    if (!isArr(v.protectedFiles) || v.protectedFiles.length === 0) return fail('attestation: protectedFiles must be non-empty');
    for (const p of v.protectedFiles) {
      if (!isObj(p) || !isStr(p.path) || !isSha256Hex(p.sha256)) return fail('attestation: protectedFiles entries need path + 64-hex sha256');
    }
    const covered = new Set((v.protectedFiles as Array<{ path: string }>).map((p) => p.path));
    const uncovered = PROTECTED_HUNT_FILES.filter((f) => !covered.has(f));
    if (uncovered.length > 0) return fail(`attestation: protected set not fully covered — missing [${uncovered.join(', ')}]`);
    return { ok: true, value: v as unknown as Run1Attestation };
  });
}

/** Sol D2 + D6 + AM-F3/N5. Verifies the attestation's binding to reality. */
export function verifyAttestationBinding(args: {
  attestation: Run1Attestation;
  limoRepoDir: string;
  limoCoreDir: string;
  repoDir: string;
  artifactsDir: string;
}): { ok: boolean; failures: string[] } {
  const { attestation: att, limoRepoDir, limoCoreDir, repoDir, artifactsDir } = args;
  const failures: string[] = [];

  const toRel = (name: string): string => path.relative(limoRepoDir, path.join(limoCoreDir, name)).split(path.sep).join('/');
  const attJsonRel = toRel(ATTESTATION_FILE);
  const attMdRel = toRel(ATTESTATION_MD_FILE);
  const allowed = new Set([attJsonRel, attMdRel]);

  const limoHead = gitOut(['rev-parse', 'HEAD'], limoRepoDir);
  const limoParent = gitOut(['rev-parse', 'HEAD^'], limoRepoDir);
  const protocolResolved = gitOut(['rev-parse', `${att.limoProtocolCommit}^{commit}`], limoRepoDir);
  if (limoHead === null || limoParent === null) failures.push('attestation-binding: limo git state unreadable (HEAD/HEAD^)');
  else if (protocolResolved === null) failures.push(`attestation-binding: recorded limoProtocolCommit ${att.limoProtocolCommit.slice(0, 12)}… does not resolve in the limo repo`);
  else if (limoParent !== protocolResolved) failures.push(`attestation-binding: limo HEAD's parent ${limoParent.slice(0, 12)}… ≠ recorded protocol commit ${protocolResolved.slice(0, 12)}… — HEAD is not the attestation-only commit (post-attestation commit, or attestation never committed)`);
  const diff = gitOut(['diff', '--name-only', 'HEAD^', 'HEAD'], limoRepoDir);
  if (diff === null || diff === '') failures.push('attestation-binding: parent→HEAD diff empty/unreadable — the attestation-only commit must introduce the attestation');
  else {
    const names = diff.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
    const foreign = names.filter((n) => !allowed.has(n));
    if (foreign.length > 0) failures.push(`attestation-binding: the attestation commit touches path(s) outside the canonical attestation files [${foreign.join(', ')}] — it must change ONLY ${attJsonRel}${attMdRel ? ` (and optionally ${attMdRel})` : ''}`);
    if (!names.includes(attJsonRel)) failures.push(`attestation-binding: the attestation commit does not introduce the canonical attestation JSON at ${attJsonRel}`);
  }
  if (!gitClean(attJsonRel, limoRepoDir)) failures.push('attestation-binding: the attestation file is modified/untracked on disk relative to HEAD');

  const ecnHead = gitOut(['rev-parse', 'HEAD'], repoDir);
  const ecnRecorded = gitOut(['rev-parse', `${att.ecnCodeHead}^{commit}`], repoDir);
  if (ecnHead === null) failures.push('attestation-binding: ECN Code git state unreadable');
  else if (ecnRecorded === null) failures.push(`attestation-binding: recorded ecnCodeHead ${att.ecnCodeHead.slice(0, 12)}… does not resolve in ECN Code`);
  else if (ecnHead !== ecnRecorded) failures.push(`attestation-binding: ECN Code HEAD ${ecnHead.slice(0, 12)}… ≠ attested ${ecnRecorded.slice(0, 12)}… — code moved after attestation`);
  const ecnDirty = gitOut(['status', '--porcelain'], repoDir);
  if (ecnDirty !== '') failures.push(`attestation-binding: ECN Code tree dirty (${(ecnDirty ?? '').split('\n').filter((l) => l).length} path(s)) — a clean tree at the attested HEAD is required`);

  for (const rec of att.protectedFiles) {
    const abs = path.join(limoCoreDir, rec.path);
    const actual = sha256OfFile(abs);
    if (actual === null) { failures.push(`attestation-binding: protected file absent — ${rec.path}`); continue; }
    if (actual !== rec.sha256) failures.push(`attestation-binding: protected file MODIFIED — ${rec.path} (attested ${rec.sha256.slice(0, 12)}… ≠ actual ${actual.slice(0, 12)}…)`);
    const rel = path.relative(limoRepoDir, abs);
    if (!gitTracked(rel, limoRepoDir)) failures.push(`attestation-binding: protected file UNTRACKED — ${rec.path} (the protected set must be committed)`);
    else if (!gitClean(rel, limoRepoDir)) failures.push(`attestation-binding: protected file modified relative to HEAD — ${rec.path}`);
  }

  const semantic = (dir: string, name: string): string | null => {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as { contentHash?: unknown };
      return typeof parsed.contentHash === 'string' ? parsed.contentHash : null;
    } catch { return null; }
  };
  const pairs: Array<[keyof Run1Attestation['freezeHashes'], string, string]> = [
    ['noveltyInventory', 'gold_standard_novelty_inventory_freeze.json', 'GOLD_STANDARD_NOVELTY_INVENTORY_FREEZE.json'],
    ['benchmark', 'gold_standard_benchmark_freeze.json', 'GOLD_STANDARD_BENCHMARK_FREEZE.json'],
    ['budget', 'gold_standard_budget_freeze.json', 'GOLD_STANDARD_BUDGET_FREEZE.json'],
  ];
  for (const [key, artName, limoName] of pairs) {
    const want = att.freezeHashes[key];
    const artHash = semantic(artifactsDir, artName);
    const limoHash = semantic(limoCoreDir, limoName);
    if (artHash !== want) failures.push(`attestation-binding: ${key} freeze semantic hash mismatch in artifacts (attested ${want.slice(0, 12)}… ≠ ${String(artHash).slice(0, 12)}…)`);
    if (limoHash !== want) failures.push(`attestation-binding: ${key} freeze semantic hash mismatch in limo copy (attested ${want.slice(0, 12)}… ≠ ${String(limoHash).slice(0, 12)}…)`);
  }

  return { ok: failures.length === 0, failures };
}

// ── the output recorder (AM-N6: one execution-state boundary) ─────────────────

export type OutputWriter = (absPath: string, content: string) => void;
const defaultWriter: OutputWriter = (absPath, content) => fs.writeFileSync(absPath, content, 'utf8');

export interface EmissionRecord { dest: 'limo' | 'artifacts'; kind: OutputKind; path: string }
export interface EmissionFailure extends EmissionRecord { error: string }

/** AM-N6: paired best-effort writes with per-destination bookkeeping. After
 *  ANY first output is emitted, every failure path lands a typed
 *  INFRASTRUCTURE_BLOCKED result record wherever writing remains possible —
 *  never console-only, never silent partial state. Writer injectable
 *  (controls fail each destination individually). NEVER throws. */
export class HuntOutputRecorder {
  public readonly emitted: EmissionRecord[] = [];
  public readonly failures: EmissionFailure[] = [];
  /** AM-R3C: ownership is decided by what existed BEFORE this execution — a
   *  snapshot taken at construction (production constructs the recorder after
   *  refuseIfExists, so this set is empty there). Any output path NOT in this
   *  set is THIS execution's territory and stays REPLACEABLE by the terminal
   *  record even when a writer lands bytes and then reports failure. Only a
   *  genuinely pre-existing foreign file is protected. */
  private readonly preExisting = new Set<string>();

  constructor(
    private readonly dirs: { limoCoreDir: string; artifactsDir: string },
    private readonly writer: OutputWriter = defaultWriter,
  ) {
    for (const dest of ['limo', 'artifacts'] as const) {
      for (const kind of ['manifest', 'catalog', 'result'] as const) {
        const p = this.absPath(dest, kind);
        try { if (fs.existsSync(p)) this.preExisting.add(p); } catch { /* unreadable path — treat as absent */ }
      }
    }
  }

  private absPath(dest: 'limo' | 'artifacts', kind: OutputKind): string {
    return dest === 'limo'
      ? path.join(this.dirs.limoCoreDir, RESULT_OUTPUT_FILES.limo[kind])
      : path.join(this.dirs.artifactsDir, RESULT_OUTPUT_FILES.artifacts[kind]);
  }

  anyEmitted(): boolean { return this.emitted.length > 0; }

  /** AM-R4B: TRUE once any canonical emission attempt has BEGUN — recorded
   *  BEFORE the writer is invoked, so it holds whether the writer reported
   *  success, failed before bytes, or LANDED BYTES and then reported failure.
   *  The boundary's failure path keys on THIS, never on writer-reported
   *  success (`anyEmitted`), which Sol's both-manifests-land-then-fail probe
   *  showed can be false while files exist on disk. */
  private attemptedAny = false;
  anyEmissionAttempted(): boolean { return this.attemptedAny; }

  /** Best-effort paired write. Records success/failure per destination.
   *  AM-R3A: failure text normalized via safeErrorText (total). */
  emitPair(kind: OutputKind, content: string): { limoOk: boolean; artifactsOk: boolean } {
    const result = { limoOk: false, artifactsOk: false };
    for (const dest of ['limo', 'artifacts'] as const) {
      const p = this.absPath(dest, kind);
      this.attemptedAny = true;   // AM-R4B: phase entry precedes the writer
      try {
        this.writer(p, content);
        this.emitted.push({ dest, kind, path: p });
        if (dest === 'limo') result.limoOk = true; else result.artifactsOk = true;
      } catch (e) {
        this.failures.push({ dest, kind, path: p, error: safeErrorText(e).slice(0, 120) });
      }
    }
    return result;
  }

  /** AM-R2B: the TYPED TERMINAL record. Writes an INFRASTRUCTURE_BLOCKED
   *  result to EVERY writable result destination — REPLACING any normal
   *  result this same execution emitted (own-writes), so a partial-emission
   *  state can never leave a surviving normal result as the record. Only a
   *  pre-existing FOREIGN file (not written by this execution) is refused —
   *  the pre-run no-overwrite rule; refuseIfExists already excludes that
   *  case in production. Never throws. */
  recordInfrastructureBlocked(reason: string): void {
    const lines = [
      '# GOLD-STANDARD HUNT RESULT', '',
      '**Result class: INFRASTRUCTURE_BLOCKED**', '',
      reason, '',
      'Emission state at failure (per destination):',
      ...this.emitted.map((e) => `- EMITTED ${e.dest}/${e.kind}: ${e.path}`),
      ...this.failures.map((f) => `- FAILED ${f.dest}/${f.kind}: ${f.path} (${f.error})`),
      '',
      'This outcome is preserved as the run record, not repaired. No candidate results are classifiable.',
      '',
    ].join('\n');
    for (const dest of ['limo', 'artifacts'] as const) {
      const p = this.absPath(dest, 'result');
      // AM-R3C: ownership by PRE-EXISTENCE, not by writer-reported success — a
      // result path created during THIS execution (even by a write that landed
      // bytes and then reported failure) is replaceable; only a genuinely
      // pre-existing foreign file is protected.
      if (this.preExisting.has(p)) {
        this.failures.push({ dest, kind: 'result', path: p, error: 'pre-existing foreign result file — not overwritten (no-overwrite rule)' });
        continue;
      }
      try {
        this.writer(p, lines);
        this.emitted.push({ dest, kind: 'result', path: p });
      } catch (e) {
        this.failures.push({ dest, kind: 'result', path: p, error: safeErrorText(e).slice(0, 120) });
      }
    }
  }
}


// ── OPTION B: machine-readable condition eligibility roles (design
// GOLD_HUNT_OPTION_B_DESIGN.md §10). CLOSED enum; strict fail-closed
// reader; prose never satisfies the gate. The LIVE artifact is created by
// the DIRECTOR'S adoption process, never by this lane (fixtures in tests).

export const CONDITION_ROLES_FILE = 'GOLD_STANDARD_HUNT_CONDITION_ROLES.json';

export type ConditionRole = 'GOLD_ELIGIBLE' | 'OBSERVATION_ONLY';

/** THE fixed Option-B binding (director ruling 2026-07-11). Any deviation in
 *  a role manifest is a typed read failure. */
export const OPTION_B_ROLE_BINDING: ReadonlyMap<string, ConditionRole> = new Map([
  ['math0', 'GOLD_ELIGIBLE'],
  ['classical', 'OBSERVATION_ONLY'],
  ['gametheory', 'OBSERVATION_ONLY'],
  ['cross-domain', 'OBSERVATION_ONLY'],
]);

export interface RoleConditionRecord {
  conditionId: string;
  runCount: number;                       // must equal the preregistered per-condition count (12)
  corpusRef: string;
  corpusSha256: string;
  mechanismOrObserverRef: string;         // mechanism id (GOLD_ELIGIBLE) or observer id (OBSERVATION_ONLY)
  version: string;
  role: ConditionRole;
  criterionEvaluationRequired: boolean;   // true iff GOLD_ELIGIBLE
  wallLedgerRequired: true;
}

export interface ConditionRolesManifest {
  schemaVersion: 1;
  conditions: RoleConditionRecord[];
}

/** STRICT reader: exact preregistered condition set (duplicates/missing/
 *  extra refused); the role binding must EQUAL the Option-B binding;
 *  criterion-evaluation flags must match roles; run counts must sum to the
 *  preregistered 48. Total + fail-closed. */
export function readConditionRoles(limoCoreDir: string, options: ActivationReadOptions = {}): ReadOutcome<ConditionRolesManifest> {
  return totalRead('condition-roles', () => {
    const p = path.join(limoCoreDir, CONDITION_ROLES_FILE);
    const parsed = parseJson(p, 'condition-roles');
    if (!parsed.ok) return parsed as ReadOutcome<ConditionRolesManifest>;
    const j = parsed.value;
    if (j.schemaVersion !== 1) return fail('condition-roles: schemaVersion must be 1');
    if (options.mode === 'activation') {
      const activationErr = activationHeaderError(j, 'roles', limoCoreDir, options.repoDir,
        ['schemaVersion', 'status', 'activationAuthority', 'conditions']);
      if (activationErr !== null) return fail(`condition-roles: ${activationErr}`);
    }
    if (!isArr(j.conditions)) return fail('condition-roles: conditions[] required');
    const seen = new Set<string>();
    const out: RoleConditionRecord[] = [];
    for (const [i, raw] of (j.conditions as unknown[]).entries()) {
      if (!isObj(raw)) return fail(`condition-roles: conditions[${i}] not an object`);
      const r = raw as Record<string, unknown>;
      if (!isStr(r.conditionId)) return fail(`condition-roles: conditions[${i}].conditionId required`);
      if (seen.has(r.conditionId)) return fail(`condition-roles: DUPLICATE condition '${r.conditionId}' refused`);
      seen.add(r.conditionId);
      if (!PREREGISTERED_CONDITIONS.includes(r.conditionId)) return fail(`condition-roles: ADDITIONAL condition '${r.conditionId}' refused (closed preregistered set)`);
      if (r.role !== 'GOLD_ELIGIBLE' && r.role !== 'OBSERVATION_ONLY') return fail(`condition-roles: '${r.conditionId}' role must be GOLD_ELIGIBLE|OBSERVATION_ONLY (closed enum)`);
      const expected = OPTION_B_ROLE_BINDING.get(r.conditionId);
      if (r.role !== expected) return fail(`condition-roles: '${r.conditionId}' role '${String(r.role)}' does not match the director's Option-B binding (${expected})`);
      if (!Number.isInteger(r.runCount) || r.runCount !== PREREGISTERED_SEEDS.length) return fail(`condition-roles: '${r.conditionId}' runCount must be exactly ${PREREGISTERED_SEEDS.length}`);
      if (!isStr(r.corpusRef) || !isSha256Hex(r.corpusSha256)) return fail(`condition-roles: '${r.conditionId}' requires corpusRef + 64-hex corpusSha256`);
      if (!isStr(r.mechanismOrObserverRef) || !isStr(r.version)) return fail(`condition-roles: '${r.conditionId}' requires mechanismOrObserverRef + version`);
      if (r.criterionEvaluationRequired !== (r.role === 'GOLD_ELIGIBLE')) return fail(`condition-roles: '${r.conditionId}' criterionEvaluationRequired must be ${r.role === 'GOLD_ELIGIBLE'} for role ${String(r.role)} (observation-only conditions must not invoke candidate criteria)`);
      if (r.wallLedgerRequired !== true) return fail(`condition-roles: '${r.conditionId}' wallLedgerRequired must be true (every condition feeds the wall ledger)`);
      out.push(raw as unknown as RoleConditionRecord);
    }
    for (const c of PREREGISTERED_CONDITIONS) {
      if (!seen.has(c)) return fail(`condition-roles: MISSING condition '${c}' (the exact preregistered set is required)`);
    }
    if (out.reduce((s, r) => s + r.runCount, 0) !== PREREGISTERED_RUN_COUNT) return fail(`condition-roles: run counts must sum to the preregistered ${PREREGISTERED_RUN_COUNT}`);
    return { ok: true, value: { schemaVersion: 1, conditions: out } };
  });
}

/** Known observation-runner ids (design §9 + §17) — the only legal
 *  mechanismOrObserverRef values for OBSERVATION_ONLY conditions. The
 *  existing-spine ids are the REVISED defaults (Sol observation revision,
 *  2026-07-11); the mechanism-unavailable ids remain legal as the typed
 *  per-pose FALLBACK class. */
export const KNOWN_OBSERVER_IDS: ReadonlyArray<string> = [
  'existing-spine-baseline-observer',
  'existing-spine-routing-observer',
  'mechanism-unavailable-observer',
  'cross-domain-routing-unavailable-observer',
];

/** Option-B amendment adoption marker: G15 scans the TRACKED canonical
 *  preregistration for this exact literal; absent/proposed-only -> red.
 *  Adoption is the DIRECTOR'S act behind B0 (retroactive adoption invalid). */
export const OPTION_B_AMENDMENT_MARKER = 'AMENDMENT (pre-execution, eligibility-population)';

// ── OPTION-B SHARED BINDING AUTHORITY (Sol P2, 2026-07-11) — ONE pure
// verifier consumed by BOTH readiness G15 and the production preparation
// path. Never duplicated.

/** The EXACT director binding for observation-condition observer refs
 *  (revised ruling): the fallback observer ids remain legal INSIDE a
 *  baseline observer for an unsupported individual pose, but are NOT legal
 *  as a condition's default manifest binding. */
export const OPTION_B_EXPECTED_OBSERVERS: ReadonlyMap<string, string> = new Map([
  ['classical', 'existing-spine-baseline-observer'],
  ['gametheory', 'existing-spine-baseline-observer'],
  ['cross-domain', 'existing-spine-routing-observer'],
]);

/** The adopted amendment must carry the COMPLETE Option-B meaning — the
 *  heading marker alone never satisfies adoption. Checked as lowercase
 *  substrings of the tracked canonical preregistration. */
export const OPTION_B_AMENDMENT_REQUIRED_PHRASES: ReadonlyArray<{ meaning: string; phrase: string }> = [
  { meaning: 'the adoption heading', phrase: 'amendment (pre-execution, eligibility-population)' },
  { meaning: '48 runs retained', phrase: '48-run schedule' },
  { meaning: 'math0 is the only eligible population', phrase: 'math0 condition only' },
  { meaning: 'classical named observation-only', phrase: 'classical' },
  { meaning: 'gametheory named observation-only', phrase: 'gametheory' },
  { meaning: 'cross-domain named observation-only', phrase: 'cross-domain' },
  { meaning: 'the observation-only designation', phrase: 'observation-only' },
  { meaning: 'observations cannot affect classification', phrase: 'raise, or lower the candidate result' },
];

/** Codex C5: the amendment SECTION — from the line carrying the adoption
 *  marker to the next peer boundary (a markdown heading or the start of a
 *  DIFFERENT amendment). Phrases scattered elsewhere in the preregistration
 *  never count toward adoption. */
export function extractOptionBAmendmentSection(preregContent: string): string | null {
  const lines = preregContent.split('\n');
  const start = lines.findIndex((l) => l.includes(OPTION_B_AMENDMENT_MARKER));
  if (start < 0) return null;
  const isBoundary = (l: string): boolean => {
    const stripped = l.replace(/^\s*>?\s*/, '');
    if (/^#{1,6}\s/.test(stripped)) return true;                                   // any markdown heading
    return stripped.startsWith('AMENDMENT (') && !stripped.includes(OPTION_B_AMENDMENT_MARKER);  // a different amendment
  };
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (isBoundary(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).join('\n');
}

export function verifyAdoptedOptionBAmendment(preregContent: string): { ok: boolean; missing: string[] } {
  // SECTION-SCOPED (Codex C5): every semantic clause must live INSIDE the
  // Option-B amendment section itself.
  const section = extractOptionBAmendmentSection(preregContent);
  if (section === null) {
    return { ok: false, missing: [`the adoption heading (expected phrase: '${OPTION_B_AMENDMENT_MARKER.toLowerCase()}')`] };
  }
  // Normalize markdown wrapping before matching: blockquote markers and
  // line breaks collapse to single spaces (the adopted amendment lives in
  // wrapped markdown; a phrase must not fail on a '\n> ' seam).
  const lower = section.toLowerCase().replace(/\n[>\s]*/g, ' ').replace(/\s+/g, ' ');
  const missing = OPTION_B_AMENDMENT_REQUIRED_PHRASES
    .filter((p) => !lower.includes(p.phrase))
    .map((p) => `${p.meaning} (expected phrase: '${p.phrase}', inside the amendment section)`);
  return { ok: missing.length === 0, missing };
}

export interface OptionBBindingInputs {
  roles: ConditionRolesManifest;
  corpus: CorpusFreeze;
  mechanism: MechanismValidation;
  /** optional post-bind cross-check: the EXECUTOR-bound providers must carry
   *  exactly the role record's ref/version for their condition. */
  boundProviders?: ReadonlyMap<string, CorpusProvider>;
}
export type OptionBBindingOutcome = { ok: true } | { ok: false; failures: string[] };

/** THE shared Option-B binding verifier (pure; collects every failure).
 *  Cross-checks each role record against the corpus freeze, the mechanism
 *  validation, the exact director observer binding, and (when supplied) the
 *  bound provider metadata. */
export function verifyOptionBBinding(i: OptionBBindingInputs): OptionBBindingOutcome {
  const failures: string[] = [];
  for (const r of i.roles.conditions) {
    const c = i.corpus.conditions.find((x) => x.conditionId === r.conditionId);
    if (!c) failures.push(`option-b binding['${r.conditionId}']: no corpus-freeze record`);
    else {
      if (r.corpusRef !== c.corpusPath) failures.push(`option-b binding['${r.conditionId}']: role corpusRef '${r.corpusRef}' ≠ corpus-freeze path '${c.corpusPath}'`);
      if (r.corpusSha256 !== c.sha256) failures.push(`option-b binding['${r.conditionId}']: role corpusSha256 ${r.corpusSha256.slice(0, 12)}… ≠ corpus-freeze ${c.sha256.slice(0, 12)}… (role/corpus disagreement)`);
    }
    const m = i.mechanism.conditions.find((x) => x.conditionId === r.conditionId);
    if (!m) failures.push(`option-b binding['${r.conditionId}']: no mechanism-validation record`);
    else {
      if (r.mechanismOrObserverRef !== m.providerId) failures.push(`option-b binding['${r.conditionId}']: role ref '${r.mechanismOrObserverRef}' ≠ mechanism-validation providerId '${m.providerId}' (role/mechanism disagreement)`);
      if (r.version !== m.providerVersion) failures.push(`option-b binding['${r.conditionId}']: role version '${r.version}' ≠ mechanism-validation providerVersion '${m.providerVersion}' (version disagreement)`);
    }
    if (r.role === 'OBSERVATION_ONLY') {
      const expected = OPTION_B_EXPECTED_OBSERVERS.get(r.conditionId);
      if (expected === undefined) failures.push(`option-b binding['${r.conditionId}']: no expected observer recorded for an observation condition`);
      else if (r.mechanismOrObserverRef !== expected) {
        const isFallback = r.mechanismOrObserverRef === 'mechanism-unavailable-observer' || r.mechanismOrObserverRef === 'cross-domain-routing-unavailable-observer';
        failures.push(`option-b binding['${r.conditionId}']: observer ref '${r.mechanismOrObserverRef}' ≠ the director's default '${expected}'${isFallback ? ' — the fallback observer is per-pose only, never the condition\'s default manifest binding' : (r.conditionId === 'cross-domain' ? ' — cross-domain must bind the routing observer' : '')}`);
      }
    } else {
      // GOLD_ELIGIBLE: the mechanism ref must be a MECHANISM, never an
      // observer id and never a research spike.
      if (KNOWN_OBSERVER_IDS.includes(r.mechanismOrObserverRef)) failures.push(`option-b binding['${r.conditionId}']: GOLD_ELIGIBLE ref '${r.mechanismOrObserverRef}' is an observer id — a gold condition requires its validated Run-1 mechanism`);
      if (r.mechanismOrObserverRef.includes('regime-d')) failures.push(`option-b binding['${r.conditionId}']: GOLD_ELIGIBLE ref '${r.mechanismOrObserverRef}' is a research spike — never a Run-1 mechanism`);
    }
    if (r.criterionEvaluationRequired !== (r.role === 'GOLD_ELIGIBLE')) failures.push(`option-b binding['${r.conditionId}']: criterionEvaluationRequired must be ${r.role === 'GOLD_ELIGIBLE'}`);
    if (r.wallLedgerRequired !== true) failures.push(`option-b binding['${r.conditionId}']: wallLedgerRequired must be true`);
    if (i.boundProviders !== undefined) {
      const p = i.boundProviders.get(r.conditionId);
      if (!p) failures.push(`option-b binding['${r.conditionId}']: no bound provider to cross-check`);
      else if (p.providerId !== r.mechanismOrObserverRef || p.providerVersion !== r.version || p.conditionId !== r.conditionId) {
        failures.push(`option-b binding['${r.conditionId}']: bound provider ${p.providerId}@${p.providerVersion}/${p.conditionId} ≠ role record ${r.mechanismOrObserverRef}@${r.version}/${r.conditionId} (bound provider metadata disagreement)`);
      }
    }
  }
  return failures.length === 0 ? { ok: true } : { ok: false, failures };
}
