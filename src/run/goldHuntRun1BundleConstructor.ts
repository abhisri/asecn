// run/goldHuntRun1BundleConstructor.ts — the ONE Run-1 registry-bundle
// construction core + the AUTHORITY-RECEIPT evaluator-completeness
// preflight. Built in the final-authority-closure lane (2026-07-13) and
// CODEX-CORRECTED three times: deltas D+E (first re-review), C1–C6 (second
// inspection), and D1–D6 (third inspection, 2026-07-14 — design §18).
//
// THIRD-INSPECTION CORRECTIONS:
// D1 — the sidecar is the CANONICAL protected
//      GOLD_STANDARD_HUNT_PREREGISTRATION.sha256 (exact sha256sum format).
// D2 — strict adoption: preregistration, sidecar, proposal, and record are
//      all root-confined regular git-tracked HEAD-unmodified files; the
//      recorded commit must CONTAIN the exact preregistration and sidecar
//      bytes (git show commit:path byte compare); the amendment marker is
//      extracted from the canonical preregistration §8 SECTION only; closed
//      kind-specific amendment ids, exact expected proposal paths + hashes,
//      and a closed authority set.
// D3 — activation/fixture separation: the fixture-repository builder lives
//      in tests/support (NOT here); buildActivationRun1Bundle() loads the
//      canonical roots and LIVE manifests itself (no caller-selected roots,
//      no raw manifests); buildCandidateRun1Bundle is the clearly
//      non-activation parametrized builder; validatedAdoption values are
//      RUNTIME-BRANDED with a module-private symbol issued only by the
//      canonical validation path — structural objects refuse.
// D5 — the composition implementation registry is a module-PRIVATE closed
//      switch (only an id view is exported); the bundle exposes DEFENSIVE
//      COPIES and deep-frozen receipts and carries an INTERNAL
//      preflight(probe) closure over private state — caller mutations of
//      exposed structures cannot change readiness. The exported standalone
//      preflight is the candidate/test harness (malformed-adapter
//      scenarios), not the authority path.
// D6 — ONE novelty artifact: the evaluator's comparable forms come SOLELY
//      from the parsed persisted artifact's effectiveMatcherForms;
//      construction proves regenerated EXACT matcher equality, manifest
//      body equality, and ECN/limo artifact byte parity, and binds the
//      matcher hash into the provenance digest.

import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import {
  ConditionRolesManifest, CorpusFreeze, CorpusProvider, HuntPose, MechanismValidation,
  ProviderRegistry, bindProviders, deepFreeze, loadFrozenCorpus, safeErrorText, verifyOptionBBinding,
  readConditionRoles, readMechanismValidation, readCorpusFreeze,
  CONDITION_ROLES_FILE, CORPUS_FREEZE_FILE, MECHANISM_VALIDATION_FILE, sha256OfFile,
} from './goldHuntGateManifests';
import { PRODUCTION_PROVIDER_REGISTRY } from './goldHuntProductionProviders';
import {
  CandidateCanonicalizer, CriterionOutcome, DedupedCandidate, EvaluatorAdapters, EvaluatorRegistry,
  validateCriterionOutcome,
} from './goldHuntCandidateAuthority';
// round-6 E4: the composition builder is imported STATICALLY and captured
// ONCE in a module-private lexical binding at initialization — construction
// never performs a dynamic require, and later patching of the module export
// cannot alter the captured implementation.
import { buildMathTechniqueCompositionEvaluator } from './goldHuntMathTechniqueComposition';
import {
  EVALUATOR_IMPLEMENTATION_SOURCES,
  MANDATORY_ATTESTATION_SOURCES,
} from './goldHuntAttestationSources';
import { blockingNoveltyWarnings } from './goldHuntNoveltyWarningAuthority';

export {
  EVALUATOR_IMPLEMENTATION_SOURCES,
  MANDATORY_ATTESTATION_SOURCES,
} from './goldHuntAttestationSources';

const CAPTURED_COMPOSITION_BUILDER = buildMathTechniqueCompositionEvaluator;

const REPO = path.join(__dirname, '..', '..');
const LIMO_ROOT = path.join(REPO, '..', 'limo-populated');
const LIMO_CORE_DIR = path.join(LIMO_ROOT, 'core');
const sha256 = (s: string | Buffer): string => createHash('sha256').update(s).digest('hex');

const stableJson = (v: unknown): string => {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  const keys = Object.keys(v as object).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`).join(',')}}`;
};

const fileShaRepo = (rel: string): string => {
  try { return sha256(fs.readFileSync(path.join(REPO, rel))); } catch { return 'UNREADABLE'; }
};

// ── D5: the CLOSED, MODULE-PRIVATE composition implementation switch ─────────

export const COMPOSITION_IMPLEMENTATION_IDS: ReadonlyArray<string> = Object.freeze(['mathtechnique-composition-v1']);

interface CompositionBuildDeps {
  resolvePosePremises: (poseId: string) => string[] | null;
  seed: number;
  generalizable: (c: DedupedCandidate) => Promise<CriterionOutcome>;
}
type CompositionRunner = { run: (c: DedupedCandidate) => Promise<{ ok: true; value: { pass: boolean; evidenceRef: string } } | { ok: false; incomplete: string }> };

/** module-PRIVATE closed switch — a captured reference, never a mutable
 *  registry entry and never a dynamic reread of a replaceable export.
 *  round-6 E4: the builder is the module-initialization capture above
 *  (CAPTURED_COMPOSITION_BUILDER) — no dynamic require at construction. */
function resolveCompositionImplementation(id: string): { sourcePath: string; build: (deps: CompositionBuildDeps) => CompositionRunner } | null {
  switch (id) {
    case 'mathtechnique-composition-v1':
      return {
        sourcePath: 'src/run/goldHuntMathTechniqueComposition.ts',
        build: (deps: CompositionBuildDeps): CompositionRunner =>
          CAPTURED_COMPOSITION_BUILDER({ resolvePosePremises: deps.resolvePosePremises, seed: deps.seed, generalizable: deps.generalizable }),
      };
    default:
      return null;
  }
}

// ── D1/D2: canonical files + closed adoption constants ───────────────────────

export const PREREG_FILE_REL = 'core/GOLD_STANDARD_HUNT_PREREGISTRATION.md';
/** D1 — the CANONICAL protected sidecar (exact sha256sum format; round-6
 *  E3: exactly ONE line — see parseCanonicalSidecar). */
export const SIDECAR_FILE = 'core/GOLD_STANDARD_HUNT_PREREGISTRATION.sha256';

export const ADOPTION_RECORD_PATHS: Readonly<Record<'noveltyClosedBasis' | 'composition' | 'costModel', string>> = Object.freeze({
  noveltyClosedBasis: 'core/GOLD_STANDARD_HUNT_S11_CLOSED_BASIS_ADOPTION.json',
  composition: 'core/GOLD_STANDARD_HUNT_S13_MATHTECHNIQUE_ADOPTION.json',
  costModel: 'core/GOLD_STANDARD_HUNT_S14_ZERO_BASELINE_ADOPTION.json',
});
export const VALIDATION_ATTESTATION_PATH = 'core/GOLD_STANDARD_HUNT_S13_COMPOSITION_VALIDATION_ATTESTATION.json';
export const VALIDATION_TRANSCRIPT_PATH = 'core/GOLD_STANDARD_HUNT_S13_COMPOSITION_VALIDATION_TRANSCRIPT.txt';
export const FUTURE_PROTECTED_ADOPTION_FILES: ReadonlyArray<string> = Object.freeze([
  ...Object.values(ADOPTION_RECORD_PATHS), VALIDATION_ATTESTATION_PATH, VALIDATION_TRANSCRIPT_PATH,
]);
/** D2 + round-6 E2 — closed kind-specific amendment ids. PRODUCTION ids
 *  carry NO fixture suffix; the fixture ids are a SEPARATE closed set that
 *  qualifies only in candidate mode under isolated (non-canonical) roots. */
export const ADOPTION_AMENDMENT_IDS: Readonly<Record<'noveltyClosedBasis' | 'composition' | 'costModel', string>> = Object.freeze({
  noveltyClosedBasis: 'S11-CLOSED-BASIS',
  composition: 'S13-MATHTECHNIQUE',
  costModel: 'S14-ZERO-BASELINE',
});
export const FIXTURE_ADOPTION_AMENDMENT_IDS: Readonly<Record<'noveltyClosedBasis' | 'composition' | 'costModel', string>> = Object.freeze({
  noveltyClosedBasis: 'S11-CLOSED-BASIS-FIXTURE',
  composition: 'S13-MATHTECHNIQUE-FIXTURE',
  costModel: 'S14-ZERO-BASELINE-FIXTURE',
});
export type AdoptionMode = 'candidate' | 'activation';
/** D2 — exact expected proposal paths per kind. */
export const ADOPTION_PROPOSAL_PATHS: Readonly<Record<'noveltyClosedBasis' | 'composition' | 'costModel', string>> = Object.freeze({
  noveltyClosedBasis: 'core/GOLD_STANDARD_HUNT_NOVELTY_CLOSED_BASIS_DECISION_PROPOSAL.md',
  composition: 'core/GOLD_STANDARD_HUNT_MATHTECHNIQUE_COMPOSITION_AMENDMENT_PROPOSAL.md',
  costModel: 'core/GOLD_STANDARD_HUNT_ZERO_COST_BENCHMARK_AMENDMENT_PROPOSAL.md',
});
/** The proposal bytes actually ruled by the director on 2026-07-18. A
 *  production record may not silently follow a later edit to a proposal,
 *  even if that edit is tracked, clean, and internally self-consistent. */
export const ADOPTION_PROPOSAL_SHA256: Readonly<Record<'noveltyClosedBasis' | 'composition' | 'costModel', string>> = Object.freeze({
  noveltyClosedBasis: '5785c5bca8abb518e0395b120358056a90e205242db630e830179b7f64d80b40',
  composition: '6c1209f558673e95ebe0cc214428f5c6efb61aa6ac2320bdae3d3d4262450b4a',
  costModel: 'ede0bf113b776a319e82c7753775c0250272951efd1de34e8515ab53e0dd1950',
});
/** D2 — the closed authority set. NOTE: the live director/council authority
 *  string is fixed HERE; the FIXTURE authority is clearly non-adoptive. */
export const DIRECTOR_COUNCIL_AUTHORITY = 'DIRECTOR+COUNCIL (Abhi; Codex/Gemini)';
export const FIXTURE_ADOPTION_AUTHORITY = 'FIXTURE (candidate-grade self-board — never a director/council adoption)';
export const ADOPTION_AUTHORITIES: ReadonlyArray<string> = Object.freeze([DIRECTOR_COUNCIL_AUTHORITY, FIXTURE_ADOPTION_AUTHORITY]);
/** The three production adoptions were ruled together on this exact date.
 *  Production records may not substitute a different date while retaining
 *  the same authority/amendment identities. */
export const ADOPTION_DECISION_DATE = '2026-07-18';
/** D4 — closed validator identities + the exact required board. */
export const FIXTURE_VALIDATOR_IDENTITY = 'FIXTURE';
export const VALIDATOR_IDENTITIES: ReadonlyArray<string> = Object.freeze(['CODEX', FIXTURE_VALIDATOR_IDENTITY]);
export const REQUIRED_VALIDATION_BOARD = 'tests/gold_hunt_run1_final_authority_closure.test.ts';

export interface StrictAdoptionRecord {
  status: 'ADOPTED';
  decisionDate: string;
  authority: string;
  amendmentId: string;
  amendmentBodySha256: string;
  preregistration: { file: string; sha256: string; commit: string };
  sidecar: { file: string; sha256: string };
  proposal: { path: string; sha256: string };
}

type ReaderOutcome = { ok: true; record: StrictAdoptionRecord; recordSha256: string } | { ok: false; error: string };

const gitOk = (root: string, args: string[]): boolean => {
  try { execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); return true; } catch { return false; }
};
const gitOut = (root: string, args: string[]): string | null => {
  try { return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim(); } catch { return null; }
};
const gitShowBuf = (root: string, spec: string): Buffer | null => {
  try { return execFileSync('git', ['-C', root, 'show', spec], { maxBuffer: 16 * 1024 * 1024 }); } catch { return null; }
};

function confinedRegularFile(root: string, rel: string): { ok: true; abs: string } | { ok: false; error: string } {
  let rootReal: string;
  try { rootReal = fs.realpathSync(root); } catch { return { ok: false, error: `root '${root}' does not resolve` }; }
  const abs = path.join(rootReal, rel);
  let st: fs.Stats;
  try { st = fs.lstatSync(abs); } catch { return { ok: false, error: `'${rel}' absent under the confined root` }; }
  if (st.isSymbolicLink() || !st.isFile()) return { ok: false, error: `'${rel}' is not a regular non-link file` };
  let real: string;
  try { real = fs.realpathSync(abs); } catch { return { ok: false, error: `'${rel}' does not resolve` }; }
  if (!real.startsWith(rootReal + path.sep)) return { ok: false, error: `'${rel}' escapes the confined root` };
  return { ok: true, abs };
}

function trackedAndClean(root: string, rel: string, what: string): string | null {
  if (!gitOk(root, ['ls-files', '--error-unmatch', rel])) return `${what} '${rel}' is not git-tracked under the adoption root — adoption binds committed bytes`;
  if (!gitOk(root, ['diff', '--quiet', 'HEAD', '--', rel])) return `${what} '${rel}' differs from its committed HEAD state (dirty/unmodified check) — refused`;
  return null;
}

/** D2 + round-6 E3 — extract the COMPLETE §8 SECTION of the canonical
 *  preregistration, DEPTH-AWARE: from the first heading containing '§8' or
 *  starting '## 8' to the next heading of the SAME OR HIGHER level (depth ≤
 *  the start depth). Nested `### 8.x` subsections BELONG to §8 and their
 *  markers qualify; markers OUTSIDE §8 never qualify. */
export function preregSection8(text: string): string | null {
  const lines = text.split('\n');
  let start = -1;
  let startDepth = 0;
  for (let i = 0; i < lines.length; i++) {
    const h = /^(#{1,6})\s/.exec(lines[i]);
    if (h !== null && (/§\s*8/.test(lines[i]) || /^#{1,6}\s+8[.\s)]/.test(lines[i]))) { start = i; startDepth = h[1].length; break; }
  }
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const h = /^(#{1,6})\s/.exec(lines[i]);
    if (h !== null && h[1].length <= startDepth) { end = i; break; }
  }
  return lines.slice(start, end).join('\n');
}

/** Extract the proposal's one canonical amendment body. Boundary blank
 *  lines are document framing; the returned value is the exact substantive
 *  body that must appear between the preregistration markers. */
export function proposalAmendmentBody(text: string): string | null {
  const matches = [...text.matchAll(/^## EXACT AMENDMENT BODY[^\n]*\n\n([\s\S]*?)\n\n## /gm)];
  return matches.length === 1 ? matches[0][1].trim() : null;
}

export function singleMarkedAmendmentBody(section8: string, amendmentId: string): { ok: true; body: string } | { ok: false; error: string } {
  const begin = `<!-- AMENDMENT ${amendmentId} BEGIN -->`;
  const end = `<!-- AMENDMENT ${amendmentId} END -->`;
  const begins = section8.split(begin).length - 1;
  const ends = section8.split(end).length - 1;
  if (begins !== 1 || ends !== 1) {
    return { ok: false, error: `amendment '${amendmentId}' must have exactly one BEGIN marker and one END marker inside §8 (found ${begins}/${ends})` };
  }
  const start = section8.indexOf(begin) + begin.length;
  const finish = section8.indexOf(end, start);
  if (finish < start) return { ok: false, error: `amendment '${amendmentId}' markers are not in BEGIN→END order inside §8` };
  return { ok: true, body: section8.slice(start, finish).trim() };
}

/** round-6 E3 — the canonical sidecar must be EXACTLY ONE sha256sum-format
 *  line (`<64hex>␠␠GOLD_STANDARD_HUNT_PREREGISTRATION.md`), optionally
 *  terminated by a single newline. Second lines, trailing garbage, and
 *  leading material all refuse. */
function parseCanonicalSidecar(bytes: Buffer): { ok: true; hash: string } | { ok: false; error: string } {
  const text = bytes.toString('utf8');
  const m = /^([0-9a-f]{64})  GOLD_STANDARD_HUNT_PREREGISTRATION\.md\n?$/.exec(text);
  if (m === null) return { ok: false, error: `the canonical sidecar must be EXACTLY one sha256sum-format line '<64hex>  GOLD_STANDARD_HUNT_PREREGISTRATION.md' — duplicate, trailing, misplaced, or leading material refuses` };
  return { ok: true, hash: m[1] };
}

/** round-6 E2 — is this root the CANONICAL adoption root (the real limo)? */
function isCanonicalAdoptionRoot(root: string): boolean {
  try { return fs.realpathSync(root) === fs.realpathSync(LIMO_ROOT); } catch { return false; }
}

/** D2 — the strict artifact-specific adopted-decision reader. round-6 E2:
 *  MODE-GATED — activation accepts only the real director/council authority
 *  with the PRODUCTION amendment id under the CANONICAL root; candidate
 *  accepts the fixture authority/id pair ONLY under isolated (non-canonical)
 *  roots, and real-authority claims ONLY under the canonical root (an
 *  isolated repository can never impersonate the director/council). */
export function readStrictAdoptionRecord(
  kind: 'noveltyClosedBasis' | 'composition' | 'costModel',
  root: string,
  rel: string,
  mode: AdoptionMode = 'candidate',
): ReaderOutcome {
  const allowed = ADOPTION_RECORD_PATHS[kind];
  if (rel !== allowed) return { ok: false, error: `'${rel}' is not the allowed path for '${kind}' adoption (${allowed}) — PROPOSED documents and unrelated files are not adoption records, whatever their hashes` };
  const cf = confinedRegularFile(root, rel);
  if (!cf.ok) return { ok: false, error: cf.error };
  for (const [fileRel, what] of [[rel, 'adoption record'], [PREREG_FILE_REL, 'canonical preregistration'], [SIDECAR_FILE, 'canonical sidecar']] as Array<[string, string]>) {
    const conf = confinedRegularFile(root, fileRel);
    if (!conf.ok) return { ok: false, error: `${what}: ${conf.error}` };
    const tc = trackedAndClean(root, fileRel, what);
    if (tc !== null) return { ok: false, error: tc };
  }
  let raw: string;
  try { raw = fs.readFileSync(cf.abs, 'utf8'); } catch (e) { return { ok: false, error: `'${rel}' unreadable (${safeErrorText(e)})` }; }
  let j: Partial<StrictAdoptionRecord> & { schemaVersion?: unknown };
  try { j = JSON.parse(raw) as never; } catch (e) { return { ok: false, error: `'${rel}' is not JSON (${safeErrorText(e)})` }; }
  if (j.schemaVersion !== 1) return { ok: false, error: `'${rel}': schemaVersion must be 1` };
  if (j.status !== 'ADOPTED') return { ok: false, error: `'${rel}': status '${String(j.status)}' is not the terminal 'ADOPTED'` };
  if (typeof j.decisionDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(j.decisionDate)) return { ok: false, error: `'${rel}': decisionDate missing/invalid` };
  if (typeof j.authority !== 'string' || !ADOPTION_AUTHORITIES.includes(j.authority)) return { ok: false, error: `'${rel}': authority '${String(j.authority).slice(0, 40)}' is not in the CLOSED authority set` };
  // round-6 E2 — the MODE/ROOT GATE, then the D2 closed kind-specific id:
  const canonicalRoot = isCanonicalAdoptionRoot(root);
  const isDirectorAuthority = j.authority === DIRECTOR_COUNCIL_AUTHORITY;
  if (isDirectorAuthority && j.decisionDate !== ADOPTION_DECISION_DATE) {
    return { ok: false, error: `'${rel}': production adoption decisionDate '${j.decisionDate}' does not equal the ruled date ${ADOPTION_DECISION_DATE}` };
  }
  if (mode === 'activation') {
    if (!canonicalRoot) return { ok: false, error: `'${rel}': ACTIVATION adoption reads only the canonical adoption root — a non-canonical root never activates` };
    if (!isDirectorAuthority) return { ok: false, error: `'${rel}': ACTIVATION requires the real director/council authority — a fixture authority never qualifies in activation mode` };
  } else if (isDirectorAuthority && !canonicalRoot) {
    return { ok: false, error: `'${rel}': the record claims the real director/council authority from a NON-CANONICAL root — an isolated repository can never impersonate the director/council (real-authority records qualify only under the canonical adoption root)` };
  } else if (!isDirectorAuthority && canonicalRoot) {
    return { ok: false, error: `'${rel}': a FIXTURE-authority record under the CANONICAL adoption root is refused — fixture adoptions live only in isolated fixture repositories` };
  }
  const expectedAmendmentId = isDirectorAuthority ? ADOPTION_AMENDMENT_IDS[kind] : FIXTURE_ADOPTION_AMENDMENT_IDS[kind];
  if (j.amendmentId !== expectedAmendmentId) return { ok: false, error: `'${rel}': amendmentId '${String(j.amendmentId)}' is not the closed ${isDirectorAuthority ? 'PRODUCTION' : 'FIXTURE'} amendment id for '${kind}' (${expectedAmendmentId}) — committed unrelated amendments never qualify` };
  if (typeof j.amendmentBodySha256 !== 'string' || !/^[0-9a-f]{64}$/.test(j.amendmentBodySha256)) return { ok: false, error: `'${rel}': amendmentBodySha256 missing/invalid` };
  const p = j.preregistration;
  if (p === null || typeof p !== 'object' || p.file !== PREREG_FILE_REL || !/^[0-9a-f]{64}$/.test(String(p.sha256)) || !/^[0-9a-f]{40}$/.test(String(p.commit))) {
    return { ok: false, error: `'${rel}': preregistration binding {file=${PREREG_FILE_REL}, 64-hex sha256, 40-hex commit} missing/invalid` };
  }
  const preregCf = confinedRegularFile(root, PREREG_FILE_REL);
  if (!preregCf.ok) return { ok: false, error: `canonical preregistration: ${preregCf.error}` };
  const preregBytes = fs.readFileSync(preregCf.abs);
  if (sha256(preregBytes) !== p.sha256) return { ok: false, error: 'canonical preregistration hash mismatch (on-disk vs record) — a dirty/foreign preregistration is refused' };
  // D2 — commit CONTAINMENT: the recorded commit must contain the EXACT
  // preregistration and sidecar bytes (resolving the commit is insufficient).
  const preregAtCommit = gitShowBuf(root, `${p.commit}:${PREREG_FILE_REL}`);
  if (preregAtCommit === null || sha256(preregAtCommit) !== p.sha256) {
    return { ok: false, error: `the recorded commit ${String(p.commit).slice(0, 12)}… does not CONTAIN the exact preregistration bytes (git show commit:path) — an unrelated commit never qualifies` };
  }
  const s = j.sidecar;
  if (s === null || typeof s !== 'object' || s.file !== SIDECAR_FILE || !/^[0-9a-f]{64}$/.test(String(s.sha256))) return { ok: false, error: `'${rel}': sidecar binding {file=${SIDECAR_FILE}, 64-hex sha256} missing/invalid` };
  const sideCf = confinedRegularFile(root, SIDECAR_FILE);
  if (!sideCf.ok) return { ok: false, error: `canonical sidecar: ${sideCf.error}` };
  const sideBytes = fs.readFileSync(sideCf.abs);
  if (sha256(sideBytes) !== s.sha256) return { ok: false, error: 'sidecar hash mismatch (on-disk vs record)' };
  const sideAtCommit = gitShowBuf(root, `${p.commit}:${SIDECAR_FILE}`);
  if (sideAtCommit === null || sha256(sideAtCommit) !== s.sha256) {
    return { ok: false, error: `the recorded commit does not CONTAIN the exact sidecar bytes (git show commit:path)` };
  }
  // D1 + round-6 E3 — EXACTLY ONE sha256sum line, covering the prereg bytes.
  const sideLine = parseCanonicalSidecar(sideBytes);
  if (!sideLine.ok) return { ok: false, error: sideLine.error };
  if (sideLine.hash !== p.sha256) return { ok: false, error: 'the sidecar\'s recorded preregistration hash does not match the record/on-disk preregistration — regenerate the sidecar at adoption' };
  // D2 — §8-scoped amendment extraction.
  const section8 = preregSection8(preregBytes.toString('utf8'));
  if (section8 === null) return { ok: false, error: 'the canonical preregistration exposes no §8 section — amendment bodies live in §8' };
  const marked = singleMarkedAmendmentBody(section8, j.amendmentId);
  if (!marked.ok) return { ok: false, error: marked.error };
  if (sha256(marked.body) !== j.amendmentBodySha256) return { ok: false, error: `amendment '${j.amendmentId}' §8 body hash mismatch` };
  // D2 — exact expected proposal path, existing, tracked, clean, hash-matched.
  const pr = j.proposal;
  if (pr === null || typeof pr !== 'object' || pr.path !== ADOPTION_PROPOSAL_PATHS[kind] || !/^[0-9a-f]{64}$/.test(String(pr.sha256))) {
    return { ok: false, error: `'${rel}': proposal binding must name the exact closed proposal path for '${kind}' (${ADOPTION_PROPOSAL_PATHS[kind]}) with its 64-hex sha256` };
  }
  if (isDirectorAuthority && pr.sha256 !== ADOPTION_PROPOSAL_SHA256[kind]) {
    return { ok: false, error: `proposal '${pr.path}' sha256 does not equal the closed 2026-07-18 ruled proposal digest for '${kind}'` };
  }
  const propCf = confinedRegularFile(root, pr.path);
  if (!propCf.ok) return { ok: false, error: `proposal: ${propCf.error}` };
  const propTc = trackedAndClean(root, pr.path, 'proposal');
  if (propTc !== null) return { ok: false, error: propTc };
  const proposalBytes = fs.readFileSync(propCf.abs);
  if (sha256(proposalBytes) !== pr.sha256) return { ok: false, error: `proposal '${pr.path}' hash mismatch against the recorded adoption hash` };
  const proposalAtCommit = gitShowBuf(root, `${p.commit}:${pr.path}`);
  if (proposalAtCommit === null || sha256(proposalAtCommit) !== pr.sha256) {
    return { ok: false, error: `the recorded commit does not CONTAIN the exact proposal bytes (git show commit:path)` };
  }
  const proposedBody = proposalAmendmentBody(proposalBytes.toString('utf8'));
  if (proposedBody === null) return { ok: false, error: `proposal '${pr.path}' does not expose exactly one canonical EXACT AMENDMENT BODY` };
  if (marked.body !== proposedBody) {
    return { ok: false, error: `amendment '${j.amendmentId}' §8 body is not verbatim-equal to the bound proposal's EXACT AMENDMENT BODY` };
  }
  return { ok: true, record: j as StrictAdoptionRecord, recordSha256: sha256(raw) };
}

export interface StrictValidationAttestation {
  status: 'INDEPENDENTLY_VALIDATED';
  boardRef: string;
  validatedBy: string;
  date: string;
  implementationId: string;
  /** D4 — the EXACT ECN HEAD the validation ran against. */
  codeCommit: string;
  sources: Array<{ path: string; sha256: string }>;
  tests: Array<{ path: string; sha256: string }>;
  results: { passed: number; failed: number };
  /** Required for a production CODEX attestation. Fixture attestations are
   * candidate-only and deliberately carry no production execution claim. */
  execution?: {
    command: string;
    tool: 'Codex';
    exitCode: 0;
    transcript: { path: string; sha256: string };
  };
}

/** D4 + round-6 E5 — the strict committed validation-attestation reader:
 *  terminal status; exact ECN HEAD binding; every source/test tracked-clean
 *  in the ECN repo, byte-matching on disk AND at the committed HEAD blob;
 *  closed validator identity (fixture identities NEVER qualify in
 *  activation mode); the exact required board — which must ALSO be inside
 *  the hashed tests list; the exact mandatory source set; and
 *  failed===0 && passed>0 (a terminal status may not contradict results).
 *  Self-stated counts are informational — controlsPassed derives from the
 *  terminal status AFTER these bindings verify. */
export function readStrictValidationAttestation(root: string, rel: string, mode: AdoptionMode = 'candidate'): { ok: true; att: StrictValidationAttestation; recordSha256: string } | { ok: false; error: string } {
  try {
  if (rel !== VALIDATION_ATTESTATION_PATH) return { ok: false, error: `'${rel}' is not the allowed validation-attestation path (${VALIDATION_ATTESTATION_PATH})` };
  const cf = confinedRegularFile(root, rel);
  if (!cf.ok) return { ok: false, error: cf.error };
  const tc = trackedAndClean(root, rel, 'validation attestation');
  if (tc !== null) return { ok: false, error: tc };
  let raw: string;
  try { raw = fs.readFileSync(cf.abs, 'utf8'); } catch (e) { return { ok: false, error: safeErrorText(e) }; }
  let j: Partial<StrictValidationAttestation> & { schemaVersion?: unknown };
  try { j = JSON.parse(raw) as never; } catch (e) { return { ok: false, error: `not JSON (${safeErrorText(e)})` }; }
  if (j.schemaVersion !== 1 || j.status !== 'INDEPENDENTLY_VALIDATED') return { ok: false, error: `attestation status '${String(j.status)}' is not the terminal INDEPENDENTLY_VALIDATED` };
  if (typeof j.validatedBy !== 'string' || !VALIDATOR_IDENTITIES.includes(j.validatedBy)) return { ok: false, error: `attestation validator '${String(j.validatedBy).slice(0, 30)}' is not in the CLOSED validator identity set` };
  if (mode === 'activation' && j.validatedBy === FIXTURE_VALIDATOR_IDENTITY) {
    return { ok: false, error: 'attestation validator FIXTURE never qualifies in ACTIVATION mode — activation requires a real independent validator identity' };
  }
  if (j.boardRef !== REQUIRED_VALIDATION_BOARD) return { ok: false, error: `attestation boardRef '${String(j.boardRef).slice(0, 60)}' is not the exact required board (${REQUIRED_VALIDATION_BOARD})` };
  if (typeof j.date !== 'string' || typeof j.implementationId !== 'string') return { ok: false, error: 'attestation date/implementationId missing' };
  // round-6 E5 — the results contract precedes file bindings: a terminal
  // status with failed>0 or passed===0 is self-contradictory.
  const r = j.results;
  if (r === null || r === undefined || typeof r !== 'object' || !Number.isSafeInteger(r.passed) || !Number.isSafeInteger(r.failed)) {
    return { ok: false, error: 'attestation results malformed' };
  }
  if (r.failed !== 0) return { ok: false, error: `attestation results carry failed=${r.failed} — a terminal INDEPENDENTLY_VALIDATED status requires failed===0` };
  if (r.passed <= 0) return { ok: false, error: `attestation results carry passed=${r.passed} — a validation that passed nothing is never validation proof (passed>0 required)` };
  if (j.validatedBy === 'CODEX') {
    const execution = j.execution;
    if (execution === null || execution === undefined || typeof execution !== 'object'
      || execution.command !== 'npm run test:gold-hunt-run1-final-authority-closure'
      || execution.tool !== 'Codex' || execution.exitCode !== 0
      || execution.transcript === null || typeof execution.transcript !== 'object'
      || execution.transcript.path !== VALIDATION_TRANSCRIPT_PATH
      || !/^[0-9a-f]{64}$/.test(String(execution.transcript.sha256))) {
      return { ok: false, error: 'a production CODEX attestation requires the closed board command, tool identity, exitCode=0, and the canonical transcript path+sha256' };
    }
    const transcriptCf = confinedRegularFile(root, VALIDATION_TRANSCRIPT_PATH);
    if (!transcriptCf.ok) return { ok: false, error: `validation transcript: ${transcriptCf.error}` };
    const transcriptTc = trackedAndClean(root, VALIDATION_TRANSCRIPT_PATH, 'validation transcript');
    if (transcriptTc !== null) return { ok: false, error: transcriptTc };
    const transcriptBytes = fs.readFileSync(transcriptCf.abs);
    if (sha256(transcriptBytes) !== execution.transcript.sha256) return { ok: false, error: 'validation transcript sha256 does not match the attestation receipt' };
    const transcriptAtHead = gitShowBuf(root, `HEAD:${VALIDATION_TRANSCRIPT_PATH}`);
    if (transcriptAtHead === null || sha256(transcriptAtHead) !== execution.transcript.sha256) {
      return { ok: false, error: 'the current adoption HEAD does not contain the exact validation transcript bytes' };
    }
    const tallies = [...transcriptBytes.toString('utf8').matchAll(/CODEX-CORRECTED CLOSURE BOARD COMPLETE: (\d+) passed, (\d+) failed/g)];
    if (tallies.length !== 1) return { ok: false, error: `validation transcript must carry exactly one terminal closure tally (found ${tallies.length})` };
    if (Number(tallies[0][1]) !== r.passed || Number(tallies[0][2]) !== r.failed) {
      return { ok: false, error: 'validation transcript terminal tally does not equal the attestation results' };
    }
  }
  // round-6 E5 — the board must be INSIDE the hashed tests list, and every
  // mandatory implementation source INSIDE the hashed sources list.
  const testsList = Array.isArray(j.tests) ? j.tests : [];
  if (!testsList.some((t) => (t as { path?: unknown }).path === REQUIRED_VALIDATION_BOARD)) {
    return { ok: false, error: `the exact required board '${REQUIRED_VALIDATION_BOARD}' is not inside the hashed tests list — the attested evidence must cover the board itself` };
  }
  const sourcesList = Array.isArray(j.sources) ? j.sources : [];
  // round-8 §23.9 (R8-10): null/malformed elements are typed refusals.
  for (const el of [...sourcesList, ...testsList]) {
    if (el === null || typeof el !== 'object' || Array.isArray(el)) {
      return { ok: false, error: 'attestation sources/tests carry a null/non-object element — typed refusal, never an escaped exception' };
    }
  }
  const sourcePaths = sourcesList.map((s) => String((s as { path?: unknown }).path));
  for (const mand of MANDATORY_ATTESTATION_SOURCES) {
    const count = sourcePaths.filter((p2) => p2 === mand).length;
    if (count === 0) return { ok: false, error: `mandatory implementation source '${mand}' is missing from the hashed sources list — the exact mandatory set is required` };
    if (count > 1) return { ok: false, error: `mandatory implementation source '${mand}' appears ${count} times — every source binds exactly ONCE (duplicates refuse)` };
  }
  for (const p2 of sourcePaths) {
    if (!MANDATORY_ATTESTATION_SOURCES.includes(p2)) {
      return { ok: false, error: `attested source '${p2}' is not in the CLOSED mandatory set — extras refuse (the set is closed, not a minimum)` };
    }
  }
  if (typeof j.codeCommit !== 'string' || !/^[0-9a-f]{40}$/.test(j.codeCommit)) return { ok: false, error: 'attestation codeCommit (40-hex) missing — the validation must bind the exact ECN HEAD' };
  const head = gitOut(REPO, ['rev-parse', 'HEAD']);
  if (head === null || j.codeCommit !== head) return { ok: false, error: `attestation codeCommit ${String(j.codeCommit).slice(0, 12)}… ≠ current ECN HEAD ${String(head).slice(0, 12)}… — re-attest after any code movement` };
  for (const [what, list] of [['sources', j.sources], ['tests', j.tests]] as Array<[string, unknown]>) {
    if (!Array.isArray(list) || list.length === 0) return { ok: false, error: `attestation ${what} missing/empty` };
    for (const e of list as Array<{ path?: unknown; sha256?: unknown }>) {
      if (typeof e.path !== 'string' || !/^[0-9a-f]{64}$/.test(String(e.sha256))) return { ok: false, error: `attestation ${what} entry malformed` };
      const tcr = trackedAndClean(REPO, e.path, `attested ${what.slice(0, -1)}`);
      if (tcr !== null) return { ok: false, error: `${tcr} — an attestation over uncommitted bytes is never validation proof` };
      if (fileShaRepo(e.path) !== e.sha256) return { ok: false, error: `attested ${what.slice(0, -1)} '${e.path}' hash mismatch against on-disk bytes` };
      const committed = gitShowBuf(REPO, `${head}:${e.path}`);
      if (committed === null || sha256(committed) !== e.sha256) return { ok: false, error: `attested ${what.slice(0, -1)} '${e.path}' hash mismatch against its COMMITTED blob at HEAD` };
    }
  }
  return { ok: true, att: j as StrictValidationAttestation, recordSha256: sha256(raw) };
  } catch (e) {
    return { ok: false, error: `attestation reader fault (${safeErrorText(e)}) — typed, never an escaped exception` };
  }
}

// ── D3: RUNTIME-BRANDED validated adoption (issued ONLY here) ────────────────

const VALIDATED_BRAND: unique symbol = Symbol('gold-hunt-validated-adoption');
// round-6 E2 + round-7 §22.6 — RUNTIME-BRANDED bundles via MODULE-PRIVATE
// WeakSet MEMBERSHIP (a discoverable symbol property can be copied onto a
// forged object via getOwnPropertySymbols; per-object WeakSet identity
// cannot). The executor path requires activation membership
// (assertActivationBundle), which is MINTED ONLY after the private
// preflight over private state is fully green. Private per-bundle state
// backs buildProductionExecutionArgs — execution never consumes the
// exposed collections or any global registry.
const CANDIDATE_BUNDLES = new WeakSet<object>();
const ACTIVATION_BUNDLES = new WeakSet<object>();
interface BundlePrivateState {
  providers: ReadonlyMap<string, CorpusProvider>;
  evaluators: ReadonlyMap<string, EvaluatorAdapters>;
  canonicalizers: ReadonlyMap<string, CandidateCanonicalizer>;
  poseIndex: ReadonlyMap<string, string[]>;
  corpusPoses: ReadonlyMap<string, ReadonlyArray<HuntPose>>;
  corpusByCondition: ReadonlyMap<string, unknown>;
  /** round-8 §23.8: the ONE verified role binding — execution consumes THIS. */
  roles: ReadonlyMap<string, string>;
  /** round-9 §24 (I-K6): the COMPLETE verified per-condition role records —
   *  the emitted run manifest's conditionRoles derive from THESE, never
   *  from a preparation-time snapshot. */
  roleRecords: ReadonlyArray<{ conditionId: string; role: string; mechanismOrObserverRef: string; version: string; corpusRef: string; corpusSha256: string; criterionEvaluationRequired: boolean }>;
  /** round-9 §24 (I-K6): the verified corpus-freeze records (manifest
   *  `corpus` authority) and the exact manifest-file byte hashes the
   *  constructor verified (roles / mechanism-validation / corpus-freeze). */
  corpusRecords: ReadonlyArray<{ conditionId: string; corpusPath: string; sha256: string; poseCount: number }>;
  rolesManifestSha256: string;
  gateManifestShas: { mechanismValidationSha256: string; corpusFreezeSha256: string; conditionRolesSha256: string };
  goldEligibleDomains: ReadonlyArray<string>;
  provenanceDigest: string;
}
const BUNDLE_PRIVATE_STATE = new WeakMap<object, BundlePrivateState>();

export interface Run1AdoptionInputs {
  noveltyClosedBasis?: { recordPath: string };
  composition?: { implementationId: string; adoptionRecordPath: string; validationRecordPath: string };
  costModel?: { model: 'zero-baseline-v2'; adoptionRecordPath: string };
}

interface ValidatedAdoption {
  [VALIDATED_BRAND]: true;
  noveltyClosedBasis?: { record: StrictAdoptionRecord; recordSha256: string };
  composition?: { implementationId: string; sourcePath: string; sourceSha256: string; record: StrictAdoptionRecord; recordSha256: string; attestation: StrictValidationAttestation; attestationSha256: string };
  costModel?: { model: 'zero-baseline-v2'; record: StrictAdoptionRecord; recordSha256: string };
}

function findFunctionProp(v: unknown, at = 'adopted'): string | null {
  if (typeof v === 'function') return at;
  if (v === null || typeof v !== 'object') return null;
  for (const k of Object.keys(v as object)) {
    const hit = findFunctionProp((v as Record<string, unknown>)[k], `${at}.${k}`);
    if (hit !== null) return hit;
  }
  return null;
}

/** the ONLY issuer of branded ValidatedAdoption values. */
function validateAdoptionInputs(adopted: Run1AdoptionInputs | undefined, adoptionRoot: string, mode: AdoptionMode): { ok: true; validated: ValidatedAdoption } | { ok: false; error: string } {
  const validated: ValidatedAdoption = { [VALIDATED_BRAND]: true };
  if (adopted === undefined) return { ok: true, validated };
  const fn = findFunctionProp(adopted);
  if (fn !== null) return { ok: false, error: `'${fn}' is a FUNCTION — caller-supplied behavior is never activation authority; adoption is records-only (closed implementation registry constructs internally)` };
  if (adopted.noveltyClosedBasis !== undefined) {
    const r = readStrictAdoptionRecord('noveltyClosedBasis', adoptionRoot, String(adopted.noveltyClosedBasis.recordPath), mode);
    if (!r.ok) return { ok: false, error: `noveltyClosedBasis adoption refused — ${r.error}` };
    validated.noveltyClosedBasis = { record: r.record, recordSha256: r.recordSha256 };
  }
  if (adopted.costModel !== undefined) {
    if (adopted.costModel.model !== 'zero-baseline-v2') return { ok: false, error: `unknown cost model '${String(adopted.costModel.model)}'` };
    const r = readStrictAdoptionRecord('costModel', adoptionRoot, String(adopted.costModel.adoptionRecordPath), mode);
    if (!r.ok) return { ok: false, error: `costModel adoption refused — ${r.error}` };
    validated.costModel = { model: 'zero-baseline-v2', record: r.record, recordSha256: r.recordSha256 };
  }
  if (adopted.composition !== undefined) {
    const implId = String(adopted.composition.implementationId);
    const impl = resolveCompositionImplementation(implId);
    if (impl === null) return { ok: false, error: `composition implementation '${implId}' is not in the closed implementation registry` };
    const rec = readStrictAdoptionRecord('composition', adoptionRoot, String(adopted.composition.adoptionRecordPath), mode);
    if (!rec.ok) return { ok: false, error: `composition adoption refused — ${rec.error}` };
    const att = readStrictValidationAttestation(adoptionRoot, String(adopted.composition.validationRecordPath), mode);
    if (!att.ok) return { ok: false, error: `composition validation attestation refused — ${att.error}` };
    if (att.att.implementationId !== implId) return { ok: false, error: `attestation names implementation '${att.att.implementationId}' ≠ requested '${implId}'` };
    const srcSha = fileShaRepo(impl.sourcePath);
    if (!att.att.sources.some((sc) => sc.path === impl.sourcePath && sc.sha256 === srcSha)) {
      return { ok: false, error: `the committed validation attestation does not cover the PRESENT bytes of '${impl.sourcePath}' — behavior is bound to identity` };
    }
    validated.composition = { implementationId: implId, sourcePath: impl.sourcePath, sourceSha256: srcSha, record: rec.record, recordSha256: rec.recordSha256, attestation: att.att, attestationSha256: att.recordSha256 };
  }
  return { ok: true, validated };
}


// ── round-6 E6: the novelty artifact contract (PROPOSED vs LIVE) ─────────────

export const NOVELTY_ARTIFACT_FILES = Object.freeze({
  proposed: Object.freeze({ ecn: 'artifacts/gold_standard_hunt_novelty_coverage_manifest_proposed.json', limo: 'core/GOLD_STANDARD_HUNT_NOVELTY_COVERAGE_MANIFEST_PROPOSED.json', status: 'PROPOSED_NOT_LIVE' as const }),
  live: Object.freeze({ ecn: 'artifacts/gold_standard_hunt_novelty_coverage_manifest.json', limo: 'core/GOLD_STANDARD_HUNT_NOVELTY_COVERAGE_MANIFEST.json', status: 'LIVE' as const }),
});

export interface NoveltyArtifactReceipt {
  fileSha256: string; contentHash: string; semanticBodySha256: string;
  matcherFormsSha256: string; matcherFormsCount: number;
  regeneratedEquals: boolean; regeneratedMatcherEquals: boolean; limoParity: boolean;
  /** round-7 §22.6: the novelty GENERATOR source bytes are bound into the
   *  receipt (activation additionally verifies committed provenance). */
  generatorSourceSha256: string;
}

/** round-6 E6 — the ONE novelty-artifact reader shared by candidate and
 *  activation consumption. CANDIDATE mode reads the PROPOSED artifact.
 *  ACTIVATION mode requires the canonical LIVE filename with body.status
 *  'LIVE', metadata.workingTree === 'CLEAN', a committed generator identity,
 *  and a git-tracked unmodified artifact file — a PROPOSED artifact is never
 *  silently consumed (the PROPOSED→LIVE transition is the explicit
 *  activation-plan step 6). BOTH modes prove: reproducible contentHash;
 *  EXACT FULL body+warnings equality via the generator's own
 *  composeManifestBody (no field subsets); exact matcher-set equality; and
 *  ECN/limo byte parity. */
export function readNoveltyAuthorityArtifact(opts: { mode: 'candidate' | 'activation'; regeneratedManifest?: unknown }): { ok: true; artifact: NoveltyArtifactReceipt; forms: Array<{ normalized: string; literal: string; sourcePath: string; sourceSha256: string }>; hashValid: boolean; detail: string } | { ok: false; error: string } {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const gen = require('../../scripts/generate_gold_novelty_coverage_manifest') as { buildNoveltyCoverageManifest: () => unknown; composeManifestBody: (m: unknown, o?: { status?: string }) => { body: Record<string, unknown>; warnings: string[] } };
  const { stableStringify } = require('../../scripts/goldFreezeCommon') as { stableStringify: (v: unknown) => string };
  /* eslint-enable @typescript-eslint/no-var-requires */
  const which = opts.mode === 'activation' ? NOVELTY_ARTIFACT_FILES.live : NOVELTY_ARTIFACT_FILES.proposed;
  const abs = path.join(REPO, which.ecn);
  let bytes: Buffer;
  try { bytes = fs.readFileSync(abs); } catch {
    return { ok: false, error: opts.mode === 'activation'
      ? `the canonical LIVE novelty artifact '${which.ecn}' is ABSENT — activation never silently consumes a PROPOSED artifact; the PROPOSED→LIVE transition is the explicit governed activation-plan step`
      : `persisted proposed manifest '${which.ecn}' unreadable` };
  }
  let persisted: { label?: string; contentHash?: string; body?: Record<string, unknown>; warnings?: string[]; metadata?: { workingTree?: string; generatorCommit?: string } };
  try { persisted = JSON.parse(bytes.toString('utf8')) as never; } catch (e) { return { ok: false, error: `novelty artifact not JSON (${safeErrorText(e)})` }; }
  if (persisted.body === null || typeof persisted.body !== 'object' || typeof persisted.contentHash !== 'string' || !Array.isArray(persisted.warnings)) {
    return { ok: false, error: 'novelty artifact envelope malformed (label/contentHash/body/warnings)' };
  }
  if (persisted.body.status !== which.status) {
    return { ok: false, error: `novelty artifact status '${String(persisted.body.status).slice(0, 40)}' is not the required '${which.status}' for ${opts.mode} consumption — a PROPOSED artifact can never impersonate LIVE (and vice versa)` };
  }
  if (opts.mode === 'activation') {
    if (persisted.metadata?.workingTree !== 'CLEAN') {
      return { ok: false, error: `LIVE novelty artifact provenance is not CLEAN (workingTree='${String(persisted.metadata?.workingTree).slice(0, 60)}') — activation requires clean committed provenance` };
    }
    const genCommit = String(persisted.metadata?.generatorCommit ?? '');
    if (genCommit.length === 0 || gitOut(REPO, ['rev-parse', '--verify', `${genCommit}^{commit}`]) === null) {
      return { ok: false, error: 'LIVE novelty artifact generator identity is not a resolvable committed ECN commit' };
    }
    // round-8 P2: the commit must CONTAIN the exact generator bytes — a
    // merely resolving commit never binds generator identity.
    const genAtCommit = gitShowBuf(REPO, `${genCommit}:scripts/generate_gold_novelty_coverage_manifest.ts`);
    if (genAtCommit === null || sha256(genAtCommit) !== sha256(fs.readFileSync(path.join(REPO, 'scripts/generate_gold_novelty_coverage_manifest.ts')))) {
      return { ok: false, error: 'LIVE novelty artifact generatorCommit does not CONTAIN the exact current generator bytes — generator identity binds bytes, not commit resolution' };
    }
    const tc = trackedAndClean(REPO, which.ecn, 'LIVE novelty artifact');
    if (tc !== null) return { ok: false, error: tc };
    const tl = trackedAndClean(LIMO_ROOT, which.limo, 'LIVE novelty Limo mirror');
    if (tl !== null) return { ok: false, error: tl };
  }
  const hashValid = sha256(stableStringify(JSON.parse(JSON.stringify({ label: persisted.label, body: persisted.body, warnings: persisted.warnings })))) === persisted.contentHash;
  const persistedForms = persisted.body.effectiveMatcherForms as Array<{ normalized: string; literal: string; sourcePath: string; sourceSha256: string }> | undefined;
  const persistedFormsSha = persisted.body.matcherFormsSha256 as string | undefined;
  if (!Array.isArray(persistedForms) || typeof persistedFormsSha !== 'string') {
    return { ok: false, error: 'persisted artifact carries NO effectiveMatcherForms/matcherFormsSha256 — the one-artifact contract is unmet' };
  }
  const manifest = opts.regeneratedManifest ?? gen.buildNoveltyCoverageManifest();
  const composed = gen.composeManifestBody(manifest, { status: which.status });
  // round-6 E6: EXACT FULL body+warnings equality — no field subsets.
  const regeneratedEquals = stableStringify(JSON.parse(JSON.stringify(composed.body))) === stableStringify(persisted.body)
    && stableStringify(JSON.parse(JSON.stringify(composed.warnings))) === stableStringify(persisted.warnings);
  const regeneratedFormsSha = sha256(stableStringify(JSON.parse(JSON.stringify(composed.body.effectiveMatcherForms))));
  const persistedShaCheck = sha256(stableStringify(JSON.parse(JSON.stringify(persistedForms))));
  const regeneratedMatcherEquals = regeneratedFormsSha === persistedShaCheck && persistedShaCheck === persistedFormsSha;
  let limoParity = false;
  try { limoParity = sha256(fs.readFileSync(path.join(LIMO_ROOT, which.limo))) === sha256(bytes); } catch { limoParity = false; }
  const generatorRel = 'scripts/generate_gold_novelty_coverage_manifest.ts';
  let generatorSourceSha256 = 'UNREADABLE';
  try { generatorSourceSha256 = sha256(fs.readFileSync(path.join(REPO, generatorRel))); } catch { /* stays UNREADABLE */ }
  if (opts.mode === 'activation') {
    const tcg = trackedAndClean(REPO, generatorRel, 'novelty generator source');
    if (tcg !== null) return { ok: false, error: `${tcg} — LIVE novelty consumption binds committed generator bytes` };
  }
  const artifact: NoveltyArtifactReceipt = {
    fileSha256: sha256(bytes),
    contentHash: persisted.contentHash,
    semanticBodySha256: sha256(stableStringify(persisted.body)),
    matcherFormsSha256: persistedFormsSha,
    matcherFormsCount: persistedForms.length,
    regeneratedEquals,
    regeneratedMatcherEquals,
    limoParity,
    generatorSourceSha256,
  };
  return {
    ok: true, artifact, forms: persistedForms, hashValid,
    detail: `${hashValid ? 'contentHash reproduces' : 'contentHash DOES NOT reproduce'}; FULL-body regenerated≡parsed=${regeneratedEquals}; matcherEquals=${regeneratedMatcherEquals}; limoParity=${limoParity}; status=${which.status}`,
  };
}

// ── the ONE shared evaluator-world construction core (delta E1) ──────────────

export interface AuthorityReadinessReceipts {
  novelty: {
    semanticallyComplete: boolean; hashValid: boolean; warningFree: boolean;
    artifact: {
      fileSha256: string; contentHash: string; semanticBodySha256: string;
      matcherFormsSha256: string; matcherFormsCount: number;
      regeneratedEquals: boolean; regeneratedMatcherEquals: boolean; limoParity: boolean;
    } | null;
    detail: string;
  };
  composition: { bound: boolean; identity: string | null; controlsPassed: boolean; detail: string };
  cost: { familySetComplete: boolean; pendingDecisions: string[]; expectedProblemIds: number; detail: string };
  generalizable: {
    ready: boolean; capablePoses: string[]; incapablePoses: string[]; detail: string;
    /** round-6 P1 (design §21.7): the VERIFIED split-S12 receipt — strict
     *  closed-schema readers only; recomputed constraints; reader-derived
     *  disposition. Bound into the provenance digest. */
    s12: {
      strict: true;
      selectionFileSha256: string | null;
      measurementFileSha256: string | null;
      ruleHash: string | null;
      recomputedConstraintsMet: boolean;
      shortfalls: string[];
      derivedDisposition: string;
      errors: string[];
    };
  };
}

export interface Math0EvaluatorWorld {
  poseIndex: ReadonlyMap<string, string[]>;
  evaluators: EvaluatorRegistry;
  canonicalizers: ReadonlyMap<string, CandidateCanonicalizer>;
  authorityReceipts: AuthorityReadinessReceipts;
  digestParts: Record<string, unknown>;
  refusal: string | null;
}

/** C1 — the mechanical held-out-capability test (§1.2 rebind precondition). */
export function poseHeldOutCapable(premises: ReadonlyArray<string>): boolean {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { parseEquation } = require('../domains/math0/ast') as typeof import('../domains/math0/ast');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const hasConst = (e: { kind: string; left?: unknown; right?: unknown }): boolean =>
    e.kind === 'const' ? true
      : e.kind === 'var' ? false
        : (e.left !== undefined && hasConst(e.left as never)) || (e.right !== undefined && hasConst(e.right as never));
  for (const p of premises) {
    try {
      const eq = parseEquation(p);
      if (hasConst(eq.left as never) || hasConst(eq.right as never)) return true;
    } catch { /* unparseable premise contributes nothing */ }
  }
  return false;
}

export async function buildMath0EvaluatorWorld(inputs: {
  corpora: ReadonlyMap<string, ReadonlyArray<HuntPose>>;
  validatedAdoption?: ValidatedAdoption;
  /** round-6 E2: the construction mode — 'activation' requires terminal
   *  ADOPTED tracked/clean S12 records and the LIVE novelty artifact;
   *  'candidate' (default) reads PROPOSED artifacts to explain readiness. */
  mode?: 'candidate' | 'activation';
}): Promise<Math0EvaluatorWorld> {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const comm = require('./goldHuntMath0EvaluatorCommissioning') as typeof import('./goldHuntMath0EvaluatorCommissioning');
  const nov = require('./goldHuntNoveltyCoverage') as typeof import('./goldHuntNoveltyCoverage');
  const { CANDIDATE_MATH0_CANONICALIZER } = require('./goldHuntMath0Evaluation') as typeof import('./goldHuntMath0Evaluation');
  const { stableStringify } = require('../../scripts/goldFreezeCommon') as { stableStringify: (v: unknown) => string };
  /* eslint-enable @typescript-eslint/no-var-requires */
  const empty = (refusal: string): Math0EvaluatorWorld => ({
    poseIndex: new Map(), evaluators: new Map(), canonicalizers: new Map(),
    authorityReceipts: deepFreeze({
      novelty: { semanticallyComplete: false, hashValid: false, warningFree: false, artifact: null, detail: refusal },
      composition: { bound: false, identity: null, controlsPassed: false, detail: refusal },
      cost: { familySetComplete: false, pendingDecisions: [], expectedProblemIds: 0, detail: refusal },
      generalizable: {
        ready: false, capablePoses: [], incapablePoses: [], detail: refusal,
        s12: { strict: true, selectionFileSha256: null, measurementFileSha256: null, ruleHash: null, recomputedConstraintsMet: false, shortfalls: [], derivedDisposition: 'WORLD-REFUSED', errors: [refusal] },
      },
    }),
    digestParts: {}, refusal,
  });

  // D3 — only BRANDED validated adoption is accepted; structural objects
  // (however complete) are forged and refuse.
  const adopted = inputs.validatedAdoption;
  if (adopted !== undefined && (adopted as { [VALIDATED_BRAND]?: unknown })[VALIDATED_BRAND] !== true) {
    return empty('validatedAdoption is UNBRANDED/forged — validated adoption values are issued ONLY by the canonical strict readers (buildCandidateRun1Bundle/buildActivationRun1Bundle); structural objects refuse');
  }

  const poseIndex = new Map<string, string[]>();
  for (const [conditionId, poses] of inputs.corpora.entries()) {
    for (const pose of poses) {
      const p = pose.payload as { premises?: unknown } | null;
      if (p !== null && typeof p === 'object' && Array.isArray(p.premises) && p.premises.every((x) => typeof x === 'string')) {
        poseIndex.set(`${conditionId}:${pose.id}`, p.premises as string[]);
      }
    }
  }
  const resolvePosePremises = (poseId: string): string[] | null => poseIndex.get(`math0:${poseId}`) ?? null;

  // C1 — derived generalization applicability over the exact GOLD_ELIGIBLE corpus.
  const capablePoses: string[] = [];
  const incapablePoses: string[] = [];
  for (const pose of inputs.corpora.get('math0') ?? []) {
    const prem = poseIndex.get(`math0:${pose.id}`);
    (prem !== undefined && poseHeldOutCapable(prem) ? capablePoses : incapablePoses).push(`math0:${pose.id}`);
  }
  // Codex round-4 E1: capability alone is NEVER hunt-readiness. round-5
  // E1.4/E1.5: SPLIT S12 artifacts consumed together. round-6 P1 (design
  // §21.7): the loose direct JSON.parse is REMOVED — consumption goes
  // through the ONE strict closed-schema S12 authority (shared by the
  // candidate and activation paths): constraints are RECOMPUTED from the
  // embedded poses, the rule is hash-bound, the corpus bytes are verified,
  // and the measurement disposition is DERIVED by the reader, never trusted
  // from prose. Candidate mode reads PROPOSED records only to EXPLAIN why
  // readiness is false; activation mode additionally requires terminal
  // ADOPTED tracked/clean/committed records. Ready requires capability AND
  // recomputed constraints met AND a reader-derived NON-VACUOUS disposition.
  /* eslint-disable @typescript-eslint/no-var-requires */
  const s12 = require('./goldHuntS12Authority') as typeof import('./goldHuntS12Authority');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const s12Mode: import('./goldHuntS12Authority').S12Mode = inputs.mode === 'activation' ? 'activation' : 'candidate';
  const s12Errors: string[] = [];
  let s12SelectionSha: string | null = null;
  let s12MeasurementSha: string | null = null;
  let s12RuleHashValue: string | null = null;
  let rulingConstraintsMet = false;
  let s12Shortfalls: string[] = [];
  let rulingDisposition = 'S12-SELECTION-UNVERIFIED';
  const selRead = s12.readStrictS12SelectionRecord(LIMO_ROOT, s12Mode);
  if (selRead.ok) {
    s12SelectionSha = selRead.receipt.fileSha256;
    s12RuleHashValue = selRead.receipt.ruleHash;
    rulingConstraintsMet = selRead.receipt.recomputed.met;
    s12Shortfalls = selRead.receipt.recomputed.shortfalls;
    const measRead = await s12.readStrictS12MeasurementReport(LIMO_ROOT, s12Mode, selRead.receipt.fileSha256);
    if (measRead.ok) {
      s12MeasurementSha = measRead.receipt.fileSha256;
      rulingDisposition = measRead.receipt.derivedDisposition;
    } else {
      s12Errors.push(measRead.error);
      rulingDisposition = 'S12-MEASUREMENT-UNVERIFIED';
    }
  } else {
    s12Errors.push(selRead.error);
  }
  const generalizableReady = incapablePoses.length === 0 && capablePoses.length > 0
    && s12Errors.length === 0 && rulingConstraintsMet && /^NON-VACUOUS/.test(rulingDisposition);

  // D6 + round-6 E6 — ONE novelty artifact through the ONE shared reader
  // (readNoveltyAuthorityArtifact): reproducible contentHash; EXACT FULL
  // body+warnings equality via the generator's own composeManifestBody (no
  // field subsets); exact matcher equality; ECN/limo byte parity. In
  // ACTIVATION mode the reader enforces the canonical LIVE filename/status
  // + CLEAN committed provenance — a PROPOSED artifact is never silently
  // consumed for activation.
  const inventory = nov.buildComparableFormsInventoryV3();
  const manifest = inventory.manifest as {
    complete?: boolean;
    semanticBasis?: { unresolvedSemanticCapture?: string[] };
  };
  const unresolvedSemantic = manifest.semanticBasis?.unresolvedSemanticCapture ?? ['semanticBasis missing from the manifest (typed)'];
  const semanticallyComplete = inventory.complete === true && unresolvedSemantic.length === 0;
  let artifact: AuthorityReadinessReceipts['novelty']['artifact'] = null;
  let artifactForms: Array<{ normalized: string; literal: string; sourcePath: string; sourceSha256: string }> = [];
  let hashValid = false;
  let hashDetail = '';
  const noveltyRead = readNoveltyAuthorityArtifact({ mode: inputs.mode ?? 'candidate', regeneratedManifest: inventory.manifest });
  if (noveltyRead.ok) {
    artifact = noveltyRead.artifact;
    artifactForms = noveltyRead.forms;
    hashValid = noveltyRead.hashValid;
    hashDetail = noveltyRead.detail;
  } else {
    hashDetail = noveltyRead.error;
  }
  // S11 adopted G6/G7 exclusions and the R-H scanner note are closed
  // informational receipt species. They remain visible in the artifact but
  // do not make the novelty authority unready. Every unclassified warning
  // remains blocking.
  const blockingWarnings = blockingNoveltyWarnings(inventory.warnings);
  const warningFree = blockingWarnings.length === 0;
  const noveltyReady = semanticallyComplete && hashValid && warningFree
    && artifact !== null && artifact.regeneratedEquals && artifact.regeneratedMatcherEquals && artifact.limoParity;

  const costModelBound = adopted?.costModel?.model === 'zero-baseline-v2';
  const frozenTable = comm.buildFrozenBenchmarkFamilyAdaptersV4({ resolvePosePremises, seed: comm.GOLD_HUNT_DECLARED_SEED });
  const expectedIds = comm.expectedCostProblemIds(frozenTable.adapters);
  const missingFamilies = frozenTable.adapters.filter((a) => a.runProblem === null).map((a) => a.familyId);
  const familySetComplete = missingFamilies.length === 0 && (frozenTable.pendingDecisions ?? []).length === 0 && expectedIds.length > 0;

  // the matcher (D6): SOLELY the persisted artifact's forms.
  const commissionDeps = {
    comparableForms: artifactForms,
    comparableInventory: { complete: semanticallyComplete && artifact !== null && artifact.regeneratedMatcherEquals, warnings: inventory.warnings, missingCoverage: inventory.missingCoverage },
    resolvePosePremises,
    benchmark: { adapters: frozenTable.adapters, pendingDecisions: frozenTable.pendingDecisions },
    costEvaluate: costModelBound ? (pairs: ReadonlyArray<import('./goldHuntMath0EvaluatorCommissioning').CostPair>) => comm.evaluateCostReductionZeroBaselineV2(pairs, expectedIds) : undefined,
  };
  const baseEvaluators = comm.buildCommissionedMath0Evaluators({ ...commissionDeps, composition: null });
  let composition: CompositionRunner | null = null;
  if (adopted?.composition !== undefined) {
    const impl = resolveCompositionImplementation(adopted.composition.implementationId);
    if (impl === null) return empty(`composition: implementation '${adopted.composition.implementationId}' is not in the closed registry`);
    composition = impl.build({ resolvePosePremises, seed: comm.GOLD_HUNT_DECLARED_SEED, generalizable: baseEvaluators.generalizable.bind(baseEvaluators) });
  }
  const evaluators = new Map<string, EvaluatorAdapters>();
  evaluators.set('math0', composition === null ? baseEvaluators : comm.buildCommissionedMath0Evaluators({ ...commissionDeps, composition }));
  const canonicalizers = new Map<string, CandidateCanonicalizer>([['math0', CANDIDATE_MATH0_CANONICALIZER]]);

  const authorityReceipts: AuthorityReadinessReceipts = deepFreeze({
    novelty: {
      semanticallyComplete, hashValid, warningFree, artifact,
      detail: noveltyReady
        ? `novelty authority: ONE proven artifact — semantically complete, hash-valid, zero blocking warnings (${inventory.warnings.length - blockingWarnings.length} governed informational receipt(s)), regenerated≡parsed, exact matcher equality, ECN/limo parity`
        : `NOVELTY AUTHORITY NOT READY — semanticallyComplete=${semanticallyComplete} (unresolved semantic basis: ${unresolvedSemantic.length} row(s)); ${hashDetail.slice(0, 170)}; blockingWarnings=${blockingWarnings.length}`,
    },
    composition: adopted?.composition !== undefined
      ? {
          bound: true,
          identity: `${adopted.composition.implementationId}@${adopted.composition.sourceSha256.slice(0, 12)}`,
          // D4 — controlsPassed derives from the TERMINAL independent-
          // validation status (the reader already verified every binding);
          // self-stated counts are informational only.
          controlsPassed: adopted.composition.attestation.status === 'INDEPENDENTLY_VALIDATED',
          detail: `INTERNALLY constructed '${adopted.composition.implementationId}' (source byte-verified; attestation bound to ECN HEAD ${adopted.composition.attestation.codeCommit.slice(0, 12)}…; board '${adopted.composition.attestation.boardRef.slice(0, 60)}')`,
        }
      : { bound: false, identity: null, controlsPassed: false, detail: 'COMPOSITION AUTHORITY NOT BOUND — composition:null keeps §1.3 typed EVALUATION-INCOMPLETE (the current truth)' },
    cost: {
      familySetComplete: familySetComplete && costModelBound,
      pendingDecisions: [...(frozenTable.pendingDecisions ?? [])],
      expectedProblemIds: expectedIds.length,
      detail: familySetComplete && costModelBound
        ? `frozen cost-family identity set complete: ${expectedIds.length} problem id(s), zero pending decisions; zero-baseline-v2 bound (adopted record verified)`
        : familySetComplete
          ? `COST AUTHORITY NOT READY — family identity set complete (${expectedIds.length} id(s)) but the FROZEN model types the classical L0 zero-baseline rows COST-PAIR-DEGENERATE (OI-145 pending decision)`
          : `COST AUTHORITY NOT READY — families without commissioned executors: [${missingFamilies.join(', ')}]; pending decisions: ${(frozenTable.pendingDecisions ?? []).length}`,
    },
    generalizable: {
      ready: generalizableReady,
      capablePoses,
      incapablePoses,
      detail: generalizableReady
        ? `every GOLD_ELIGIBLE pose is held-out-capable, the strict S12 selection constraints recompute MET, and the reader-derived measurement disposition is NON-VACUOUS (OI-146 ruling records, strict split-S12 authority)`
        : `GENERALIZATION AUTHORITY NOT READY (OI-146 OPEN) — capability: ${incapablePoses.length === 0 && capablePoses.length > 0} (${incapablePoses.length} incapable pose(s)); strict S12: recomputedConstraintsMet=${rulingConstraintsMet}, derivedDisposition='${rulingDisposition.slice(0, 140)}'${s12Errors.length > 0 ? `, errors: ${s12Errors.join(' | ').slice(0, 160)}` : ''} — hunt-readiness requires capability + recomputed constraints met + reader-derived NON-VACUOUS, never capability alone`,
      s12: {
        strict: true,
        selectionFileSha256: s12SelectionSha,
        measurementFileSha256: s12MeasurementSha,
        ruleHash: s12RuleHashValue,
        recomputedConstraintsMet: rulingConstraintsMet,
        shortfalls: s12Shortfalls,
        derivedDisposition: rulingDisposition,
        errors: s12Errors,
      },
    },
  });

  return {
    poseIndex, evaluators, canonicalizers, authorityReceipts,
    digestParts: {
      adoption: JSON.parse(JSON.stringify({
        noveltyClosedBasis: adopted?.noveltyClosedBasis ? { record: adopted.noveltyClosedBasis.record, recordSha256: adopted.noveltyClosedBasis.recordSha256 } : undefined,
        composition: adopted?.composition ? { implementationId: adopted.composition.implementationId, sourcePath: adopted.composition.sourcePath, sourceSha256: adopted.composition.sourceSha256, recordSha256: adopted.composition.recordSha256, attestationSha256: adopted.composition.attestationSha256, attestedHead: adopted.composition.attestation.codeCommit } : undefined,
        costModel: adopted?.costModel ? { model: adopted.costModel.model, recordSha256: adopted.costModel.recordSha256 } : undefined,
      })),
      costModel: costModelBound ? 'zero-baseline-v2' : 'frozen',
      expectedCostProblemIds: expectedIds,
      noveltyArtifact: artifact === null ? null : JSON.parse(JSON.stringify(artifact)),
      noveltyDonorReceipts: (inventory.missingCoverage ?? []).filter((m: string) => /donor/.test(m)),
      authorityReceipts: JSON.parse(JSON.stringify(authorityReceipts)),
      generalizable: { capablePoses, incapablePoses },
      // round-6 P1: the VERIFIED S12 receipts and artifact hashes join the
      // provenance digest (selection/measurement file hashes, ruleHash,
      // recomputed constraints, reader-derived disposition).
      s12: { selectionFileSha256: s12SelectionSha, measurementFileSha256: s12MeasurementSha, ruleHash: s12RuleHashValue, recomputedConstraintsMet: rulingConstraintsMet, derivedDisposition: rulingDisposition, errors: [...s12Errors] },
      evaluatorImplementationSources: EVALUATOR_IMPLEMENTATION_SOURCES.map((rel) => ({ rel, sha256: fileShaRepo(rel) })),
      canonicalizerIds: [['math0', 'CANDIDATE_MATH0_CANONICALIZER']],
    },
    refusal: null,
  };
}

// ── the bundle constructors ──────────────────────────────────────────────────

export interface Run1RegistryBundle {
  /** round-6 E2: the human-readable class marker; the AUTHORITATIVE brand is
   *  a module-private symbol only this module can mint. */
  bundleClass: 'CANDIDATE' | 'ACTIVATION';
  providers: ReadonlyMap<string, CorpusProvider>;
  evaluators: EvaluatorRegistry;
  canonicalizers: ReadonlyMap<string, CandidateCanonicalizer>;
  poseIndex: ReadonlyMap<string, string[]>;
  goldEligibleDomains: ReadonlyArray<string>;
  authorityReceipts: AuthorityReadinessReceipts;
  provenanceDigest: string;
  /** D5 — the INTERNAL preflight over PRIVATE immutable state: caller
   *  mutations of the exposed collections cannot change its verdict. */
  preflight: (probe: DedupedCandidate) => Promise<EvaluatorCompletenessPreflight>;
}

export interface Run1BundleInputs {
  roles: ConditionRolesManifest;
  mechanism: MechanismValidation;
  corpusFreeze: CorpusFreeze;
  corpusRoot: string;
  providerRegistry: ProviderRegistry;
  adopted?: Run1AdoptionInputs;
  adoptionRoot?: string;
}

export type Run1BundleOutcome = { ok: true; bundle: Run1RegistryBundle } | { ok: false; error: string };

/** The CANDIDATE builder (clearly NON-ACTIVATION, D3): parametrized inputs
 *  for candidate fixtures and Codex inspection. The activation-grade entry
 *  point is buildActivationRun1Bundle below. */
export async function buildCandidateRun1Bundle(inputs: Run1BundleInputs): Promise<Run1BundleOutcome> {
  try {
    const adoptionRoot = inputs.adoptionRoot ?? LIMO_ROOT;
    const v = validateAdoptionInputs(inputs.adopted, adoptionRoot, 'candidate');
    if (!v.ok) return { ok: false, error: `bundle: ${v.error}` };
    return await constructBundle(inputs.roles, inputs.mechanism, inputs.corpusFreeze, inputs.corpusRoot, inputs.providerRegistry, v.validated, 'candidate');
  } catch (e) {
    return { ok: false, error: `bundle: constructor fault (${safeErrorText(e)}) — typed, never an escaped exception` };
  }
}

/** D3 — the ACTIVATION-GRADE entry point: loads the canonical roots and
 *  LIVE manifests ITSELF (strict readers over the canonical limo core; the
 *  production provider registry; canonical adoption records iff present at
 *  their closed paths). NO caller-selected roots, NO raw manifests. Refuses
 *  typed while the live manifests are absent (the current truth). */
export async function buildActivationRun1Bundle(): Promise<Run1BundleOutcome> {
  try {
    const roles = readConditionRoles(LIMO_CORE_DIR, { mode: 'activation', repoDir: REPO });
    if (!roles.ok) return { ok: false, error: `activation: ${roles.error}` };
    const mechanism = readMechanismValidation(LIMO_CORE_DIR, REPO, undefined, { mode: 'activation', repoDir: REPO });
    if (!mechanism.ok) return { ok: false, error: `activation: ${mechanism.error}` };
    const corpusFreeze = readCorpusFreeze(LIMO_CORE_DIR, undefined, { mode: 'activation', repoDir: REPO });
    if (!corpusFreeze.ok) return { ok: false, error: `activation: ${corpusFreeze.error}` };
    const adopted: Run1AdoptionInputs = {};
    if (fs.existsSync(path.join(LIMO_ROOT, ADOPTION_RECORD_PATHS.noveltyClosedBasis))) adopted.noveltyClosedBasis = { recordPath: ADOPTION_RECORD_PATHS.noveltyClosedBasis };
    if (fs.existsSync(path.join(LIMO_ROOT, ADOPTION_RECORD_PATHS.costModel))) adopted.costModel = { model: 'zero-baseline-v2', adoptionRecordPath: ADOPTION_RECORD_PATHS.costModel };
    if (fs.existsSync(path.join(LIMO_ROOT, ADOPTION_RECORD_PATHS.composition))) {
      adopted.composition = { implementationId: COMPOSITION_IMPLEMENTATION_IDS[0], adoptionRecordPath: ADOPTION_RECORD_PATHS.composition, validationRecordPath: VALIDATION_ATTESTATION_PATH };
    }
    const v = validateAdoptionInputs(adopted, LIMO_ROOT, 'activation');
    if (!v.ok) return { ok: false, error: `activation: ${v.error}` };
    return await constructBundle(roles.value, mechanism.value, corpusFreeze.value, LIMO_CORE_DIR, PRODUCTION_PROVIDER_REGISTRY, v.validated, 'activation');
  } catch (e) {
    return { ok: false, error: `activation: constructor fault (${safeErrorText(e)}) — typed, never an escaped exception` };
  }
}

async function constructBundle(
  roles: ConditionRolesManifest,
  mechanism: MechanismValidation,
  corpusFreeze: CorpusFreeze,
  corpusRoot: string,
  providerRegistry: ProviderRegistry,
  validatedAdoption: ValidatedAdoption,
  mode: AdoptionMode,
): Promise<Run1BundleOutcome> {
  const required = roles.conditions.map((c) => c.conditionId);
  const bound = bindProviders(mechanism, corpusFreeze, providerRegistry, required);
  if (!bound.ok) return { ok: false, error: `bundle: ${bound.error}` };
  const verdict = verifyOptionBBinding({ roles, corpus: corpusFreeze, mechanism, boundProviders: bound.providers });
  if (!verdict.ok) return { ok: false, error: `bundle: shared binding authority refused — ${verdict.failures.join(' | ')}` };

  // C5 — the constructor loads + BYTE-VERIFIES every corpus file itself.
  const corpora = new Map<string, ReadonlyArray<HuntPose>>();
  for (const rec of corpusFreeze.conditions) {
    const loaded = loadFrozenCorpus(corpusRoot, rec);
    if (!loaded.ok) return { ok: false, error: `bundle: corpus refused — ${loaded.error}` };
    if (loaded.value.poses.length !== rec.poseCount) return { ok: false, error: `bundle: condition '${rec.conditionId}' has ${loaded.value.poses.length} loaded pose(s) ≠ declared poseCount ${rec.poseCount}` };
    const ids = new Set(loaded.value.poses.map((p) => p.id));
    if (ids.size !== loaded.value.poses.length) return { ok: false, error: `bundle: condition '${rec.conditionId}' carries duplicate pose ids` };
    corpora.set(rec.conditionId, loaded.value.poses);
  }
  const goldEligibleDomains = roles.conditions.filter((c) => c.role === 'GOLD_ELIGIBLE').map((c) => c.conditionId);
  for (const domain of goldEligibleDomains) {
    if (domain !== 'math0') return { ok: false, error: `bundle: GOLD_ELIGIBLE domain '${domain}' has no commissioned evaluator family — only math0 is criterion-eligible under Option B` };
  }
  const world = await buildMath0EvaluatorWorld({ corpora, validatedAdoption, mode });
  if (world.refusal !== null) return { ok: false, error: `bundle: ${world.refusal}` };

  // round-8 §23.7 (R8-7): CORPUS IDENTITY at activation — the S12 selection
  // must bind the EXACT math0 production corpus-freeze bytes; corpus A can
  // never establish evidence for corpus B.
  if (mode === 'activation') {
    /* eslint-disable @typescript-eslint/no-var-requires */
    const s12id = require('./goldHuntS12Authority') as typeof import('./goldHuntS12Authority');
    /* eslint-enable @typescript-eslint/no-var-requires */
    const freezeMath0 = corpusFreeze.conditions.find((c) => c.conditionId === 'math0');
    if (freezeMath0 === undefined) return { ok: false, error: 'activation: the corpus freeze carries no math0 entry' };
    const selForIdentity = s12id.readStrictS12SelectionRecord(LIMO_ROOT, 'activation');
    if (!selForIdentity.ok) return { ok: false, error: `activation: ${selForIdentity.error}` };
    const identity = s12id.verifyS12CorpusIdentity(
      { conditionId: 'math0', sha256: freezeMath0.sha256, poseCount: freezeMath0.poseCount },
      { corpusSha256: selForIdentity.receipt.corpusSha256, poseCount: selForIdentity.receipt.poseCount });
    if (!identity.ok) return { ok: false, error: `activation: ${identity.error}` };
  }

  const corpusPayloadReceipts = [...corpora.entries()]
    .map(([conditionId, poses]) => ({
      conditionId,
      payloadSha256: sha256(stableJson(poses)),
      fileSha256: corpusFreeze.conditions.find((c) => c.conditionId === conditionId)?.sha256 ?? 'MISSING',
      scopedPoseIds: poses.map((p) => `${conditionId}:${p.id}`),
    }))
    .sort((a, b) => (a.conditionId < b.conditionId ? -1 : 1));
  // round-9 §24 (I-K6): the manifest-authority values the emitted run
  // manifest will carry — captured from the VERIFIED inputs and the exact
  // manifest-file bytes this constructor read, then BOUND by the
  // provenance digest below (single-sourced; never a preparation snapshot).
  const roleRecords = roles.conditions.map((c) => deepFreeze({
    conditionId: c.conditionId, role: c.role,
    mechanismOrObserverRef: c.mechanismOrObserverRef, version: c.version,
    corpusRef: c.corpusRef, corpusSha256: c.corpusSha256,
    criterionEvaluationRequired: c.criterionEvaluationRequired,
  }));
  const corpusRecords = corpusFreeze.conditions.map((c) => deepFreeze({
    conditionId: c.conditionId, corpusPath: c.corpusPath, sha256: c.sha256, poseCount: c.poseCount,
  }));
  const rolesManifestSha256 = sha256OfFile(path.join(corpusRoot, CONDITION_ROLES_FILE)) ?? '(unreadable)';
  const gateManifestShas = deepFreeze({
    mechanismValidationSha256: sha256OfFile(path.join(corpusRoot, MECHANISM_VALIDATION_FILE)) ?? '(unreadable)',
    corpusFreezeSha256: sha256OfFile(path.join(corpusRoot, CORPUS_FREEZE_FILE)) ?? '(unreadable)',
    conditionRolesSha256: rolesManifestSha256,
  });
  const provenanceDigest = sha256(stableJson({
    manifests: {
      roles: sha256(stableJson(roles)),
      mechanism: sha256(stableJson(mechanism)),
      corpusFreeze: sha256(stableJson(corpusFreeze)),
    },
    // round-9 §24 (I-K6): the digest BINDS the same values the emitted
    // manifest carries — role records, corpus records, and the exact
    // manifest-file byte hashes.
    manifestAuthority: { roleRecords, corpusRecords, rolesManifestSha256, gateManifestShas },
    corpusPayloadReceipts,
    providers: [...bound.providers.entries()]
      .map(([conditionId, p]) => ({ conditionId, providerId: p.providerId, providerVersion: p.providerVersion }))
      .sort((a, b) => (a.conditionId < b.conditionId ? -1 : 1)),
    providerSourceHashes: mechanism.conditions.map((c) => ({ conditionId: c.conditionId, sources: c.providerSourceHashes })),
    world: world.digestParts,
  }));

  // D5 + round-6 E4 — PRIVATE immutable state captured for the internal
  // preflight: the private registry holds FROZEN objects of BOUND FUNCTIONS
  // snapshotted at construction — never the adapter objects shared with the
  // exposed Maps. Overwriting an exposed adapter property or patching the
  // source module's export cannot change the private verdicts.
  const privateEvaluators = new Map<string, EvaluatorAdapters>();
  for (const [domain, adapters] of world.evaluators.entries()) {
    const snap: Record<string, unknown> = {};
    for (const criterion of ['nonCurriculum', 'generalizable', 'composable', 'costReducing'] as const) {
      const fn = (adapters as unknown as Record<string, unknown>)[criterion];
      snap[criterion] = typeof fn === 'function' ? (fn as (c: DedupedCandidate) => Promise<unknown>).bind(adapters) : fn;
    }
    privateEvaluators.set(domain, Object.freeze(snap) as unknown as EvaluatorAdapters);
  }
  const privateReceipts = world.authorityReceipts;             // deep-frozen by the world
  const privateGold = Object.freeze([...goldEligibleDomains]);
  const internalPreflight = (probe: DedupedCandidate): Promise<EvaluatorCompletenessPreflight> =>
    preflightOver(privateGold, privateEvaluators, privateReceipts, probe);

  const exposedCopyOfEvaluators = (): Map<string, EvaluatorAdapters> =>
    new Map([...world.evaluators.entries()].map(([k, v]) => [k, Object.freeze({ ...(v as object) }) as EvaluatorAdapters]));
  // round-10 §25.3 (R10-3): Map copies are SHALLOW — the round-9 public and
  // private maps shared the same provider OBJECTS, so mutating one
  // extraction's `.attempt` reached everything. Providers are rebuilt as
  // FROZEN FACADES with BOUND attempt functions; the private state stores
  // frozen values; every extraction mints FRESH frozen facades — mutation
  // of any extracted VALUE is provably inert.
  const providerFacade = (p: CorpusProvider): CorpusProvider => Object.freeze({
    providerId: p.providerId, providerVersion: p.providerVersion, conditionId: p.conditionId,
    attempt: p.attempt.bind(p),
  }) as CorpusProvider;
  const privateProviders = new Map([...bound.providers.entries()].map(([k, p]) => [k, providerFacade(p)]));
  const freshProviderMap = (): Map<string, CorpusProvider> => new Map([...privateProviders.entries()].map(([k, p]) => [k, providerFacade(p)]));
  const privateCanonicalizers = new Map([...world.canonicalizers.entries()].map(([k, fn]) => [k, Object.freeze(fn)]));
  const privateCorpusByCondition = new Map(corpusFreeze.conditions.map((c) => [c.conditionId, deepFreeze(JSON.parse(JSON.stringify(c)) as Record<string, unknown>)]));
  const bundle = {
    bundleClass: mode === 'activation' ? 'ACTIVATION' : 'CANDIDATE',
    goldEligibleDomains: privateGold,
    authorityReceipts: privateReceipts,
    provenanceDigest,
    preflight: internalPreflight,
  } as Run1RegistryBundle;
  // round-7 §22.6: the exposed collections are PER-ACCESS DEFENSIVE COPIES
  // (getter-backed) — caller mutation of a returned map or adapter clone is
  // provably inert; execution consumes only the module-private state below.
  Object.defineProperty(bundle, 'providers', { enumerable: true, get: freshProviderMap });
  Object.defineProperty(bundle, 'evaluators', { enumerable: true, get: exposedCopyOfEvaluators });
  Object.defineProperty(bundle, 'canonicalizers', { enumerable: true, get: () => new Map(privateCanonicalizers) });
  Object.defineProperty(bundle, 'poseIndex', { enumerable: true, get: () => new Map([...world.poseIndex.entries()].map(([k, v]) => [k, [...v]])) });
  BUNDLE_PRIVATE_STATE.set(bundle, {
    providers: privateProviders,
    evaluators: privateEvaluators,
    canonicalizers: privateCanonicalizers,
    poseIndex: new Map(world.poseIndex),
    corpusPoses: new Map(corpora),
    corpusByCondition: privateCorpusByCondition,
    roles: new Map(roles.conditions.map((c) => [c.conditionId, c.role])),
    roleRecords: Object.freeze([...roleRecords]),
    corpusRecords: Object.freeze([...corpusRecords]),
    rolesManifestSha256,
    gateManifestShas,
    goldEligibleDomains: privateGold,
    provenanceDigest,
  });
  if (mode === 'activation') {
    // round-7 §22.6: ACTIVATION membership is minted ONLY after the private
    // preflight over private state returns fully green.
    const math0PoseId = corpora.get('math0')?.[0]?.id;
    if (typeof math0PoseId !== 'string' || math0PoseId.length === 0) {
      return { ok: false, error: 'activation: the private math0 corpus has no pose available for the evaluator-completeness preflight — activation membership is not minted' };
    }
    const pf = await internalPreflight(ACTIVATION_MINT_PROBE(math0PoseId));
    if (!pf.ok) {
      return { ok: false, error: `activation: the private evaluator-completeness preflight is NOT green — activation membership is never minted over incomplete authorities (${pf.refusals.slice(0, 2).join(' | ').slice(0, 200)})` };
    }
    ACTIVATION_BUNDLES.add(bundle);
  } else {
    CANDIDATE_BUNDLES.add(bundle);
  }
  return { ok: true, bundle };
}

/** The activation-mint probe is a minimal well-formed candidate over a pose
 *  selected from the verified private corpus. The preflight exercises adapter
 *  totality; authority receipts, not the probe's pass value, carry readiness. */
function ACTIVATION_MINT_PROBE(poseId: string): DedupedCandidate {
  return {
    canonicalId: 'activation-mint-probe', domain: 'math0', representationKind: 'math0-prog-equation',
    body: { out: 'q = p', prog: 'MAKE_EQ(RIGHT(in0), LEFT(in0))', birthRegime: 'core', circular: false },
    sightings: [{ runIndex: 1, conditionId: 'math0', seed: 1, poseId }],
    displayIds: ['activation-mint-probe'], provenance: [], judgeEvidence: [], measurements: [], selection: [], evidenceExamples: [],
  } as unknown as DedupedCandidate;
}

/** round-7 §22.1 — THE production execution args: built ONLY from the
 *  module-private state of an ACTIVATION-member bundle. Frozen container;
 *  never the exposed collections; never a global registry. */
export function buildProductionExecutionArgs(b: unknown): {
  providers: ReadonlyMap<string, CorpusProvider>;
  evaluators: ReadonlyMap<string, EvaluatorAdapters>;
  canonicalizers: ReadonlyMap<string, CandidateCanonicalizer>;
  poseIndex: ReadonlyMap<string, string[]>;
  corpusPoses: ReadonlyMap<string, ReadonlyArray<HuntPose>>;
  corpusByCondition: ReadonlyMap<string, unknown>;
  roles: ReadonlyMap<string, string>;
  roleRecords: ReadonlyArray<{ conditionId: string; role: string; mechanismOrObserverRef: string; version: string; corpusRef: string; corpusSha256: string; criterionEvaluationRequired: boolean }>;
  corpusRecords: ReadonlyArray<{ conditionId: string; corpusPath: string; sha256: string; poseCount: number }>;
  rolesManifestSha256: string;
  gateManifestShas: { mechanismValidationSha256: string; corpusFreezeSha256: string; conditionRolesSha256: string };
  goldEligibleDomains: ReadonlyArray<string>;
  provenanceDigest: string;
} {
  const bundle = assertActivationBundle(b);
  const priv = BUNDLE_PRIVATE_STATE.get(bundle as unknown as object);
  if (priv === undefined) throw new Error('buildProductionExecutionArgs: no private state for this bundle — forged/copied objects carry no module-private state');
  // round-8 §23.9 (R8-9): PER-CALL DEFENSIVE COPIES — Object.freeze on a
  // wrapper never freezes Maps; a caller mutating one extracted view must
  // alter neither the private state nor a later extraction. round-9 §24
  // (I-K6): the manifest-authority records are per-call plain copies too.
  // round-10 §25.3 (R10-3): copies are VALUE-DEEP where values are mutable —
  // providers are FRESH FROZEN FACADES per call (the private facades are
  // themselves frozen, and attempt is a bound function); corpus records and
  // pose-index arrays are fresh copies; mutating any extracted value can
  // reach neither private state nor another extraction nor execution.
  const facade = (p: CorpusProvider): CorpusProvider => Object.freeze({
    providerId: p.providerId, providerVersion: p.providerVersion, conditionId: p.conditionId,
    attempt: p.attempt.bind(p),
  }) as CorpusProvider;
  return Object.freeze({
    providers: new Map([...priv.providers.entries()].map(([k, p]) => [k, facade(p)])),
    evaluators: new Map(priv.evaluators),
    canonicalizers: new Map(priv.canonicalizers),
    poseIndex: new Map([...priv.poseIndex.entries()].map(([k, v]) => [k, [...v]])),
    corpusPoses: new Map(priv.corpusPoses),
    corpusByCondition: new Map([...priv.corpusByCondition.entries()].map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])),
    roles: new Map(priv.roles),
    roleRecords: priv.roleRecords.map((r) => ({ ...r })),
    corpusRecords: priv.corpusRecords.map((c) => ({ ...c })),
    rolesManifestSha256: priv.rolesManifestSha256,
    gateManifestShas: { ...priv.gateManifestShas },
    goldEligibleDomains: [...priv.goldEligibleDomains],
    provenanceDigest: priv.provenanceDigest,
  });
}

/** round-6 E2 — the EXECUTOR ASSERTION: the production execution path may
 *  consume ONLY an ACTIVATION-branded bundle. A candidate bundle, a forged
 *  structural object, or anything unbranded throws typed. */
export function assertActivationBundle(b: unknown): Run1RegistryBundle {
  if (b !== null && typeof b === 'object' && ACTIVATION_BUNDLES.has(b)) {
    return b as Run1RegistryBundle;
  }
  if (b !== null && typeof b === 'object' && CANDIDATE_BUNDLES.has(b)) {
    throw new Error('assertActivationBundle: a CANDIDATE bundle can never reach the executor path — activation requires the ACTIVATION-member bundle built by buildActivationRun1Bundle over live manifests and real adopted authorities');
  }
  throw new Error('assertActivationBundle: unbranded/forged/copied object refused — activation membership is module-private WeakSet identity, minted only by buildActivationRun1Bundle after a fully green private preflight; property copies carry no membership');
}

// ── the AUTHORITY-RECEIPT evaluator-completeness preflight ───────────────────

export interface PreflightCriterionReceipt {
  criterion: 'non-curriculum' | 'generalizable' | 'composable' | 'cost-reducing';
  authorityReady: boolean;
  authorityDetail: string;
  smoke: 'WELL-FORMED-COMPLETE' | 'WELL-FORMED-INCOMPLETE' | 'MALFORMED-REFUSED' | 'ADAPTER-ABSENT';
  smokeDetail: string;
}

export interface EvaluatorCompletenessPreflight {
  ok: boolean;
  receipts: PreflightCriterionReceipt[];
  refusals: string[];
}

async function preflightOver(
  goldEligibleDomains: ReadonlyArray<string>,
  evaluators: EvaluatorRegistry,
  r: AuthorityReadinessReceipts,
  probe: DedupedCandidate,
): Promise<EvaluatorCompletenessPreflight> {
  const receipts: PreflightCriterionReceipt[] = [];
  const refusals: string[] = [];
  const authority: Record<PreflightCriterionReceipt['criterion'], { ready: boolean; detail: string }> = {
    'non-curriculum': { ready: r.novelty.semanticallyComplete && r.novelty.hashValid && r.novelty.warningFree && r.novelty.artifact?.regeneratedEquals === true && r.novelty.artifact?.regeneratedMatcherEquals === true && r.novelty.artifact?.limoParity === true, detail: r.novelty.detail },
    'generalizable': { ready: r.generalizable.ready, detail: r.generalizable.detail },
    'composable': { ready: r.composition.bound && r.composition.controlsPassed, detail: r.composition.detail },
    'cost-reducing': { ready: r.cost.familySetComplete, detail: r.cost.detail },
  };
  for (const domain of goldEligibleDomains) {
    const adapters = evaluators.get(domain);
    if (adapters === undefined) { refusals.push(`preflight: GOLD_ELIGIBLE domain '${domain}' has NO evaluator adapters`); continue; }
    const fns: Array<[PreflightCriterionReceipt['criterion'], unknown]> = [
      ['non-curriculum', adapters.nonCurriculum],
      ['generalizable', adapters.generalizable],
      ['composable', adapters.composable],
      ['cost-reducing', adapters.costReducing],
    ];
    for (const [name, fnRaw] of fns) {
      const auth = authority[name];
      if (typeof fnRaw !== 'function') {
        receipts.push({ criterion: name, authorityReady: false, authorityDetail: auth.detail.slice(0, 300), smoke: 'ADAPTER-ABSENT', smokeDetail: `adapter '${name}' is absent/malformed for domain '${domain}'` });
        refusals.push(`preflight: adapter '${name}' is absent for domain '${domain}'`);
        continue;
      }
      let raw: unknown;
      try { raw = await (fnRaw as (c: DedupedCandidate) => Promise<unknown>).call(adapters, probe); }
      catch (e) { raw = { ok: false, incomplete: `adapter THREW (${safeErrorText(e)})` }; }
      const out: CriterionOutcome = validateCriterionOutcome(name, raw);
      const malformed = !out.ok && /MALFORMED result|could not even be inspected/.test(out.incomplete);
      const smoke: PreflightCriterionReceipt['smoke'] = malformed ? 'MALFORMED-REFUSED' : out.ok ? 'WELL-FORMED-COMPLETE' : 'WELL-FORMED-INCOMPLETE';
      const smokeDetail = out.ok ? `typed complete judgment (pass=${out.value.pass}); evidence: ${out.value.evidenceRef.slice(0, 140)}` : out.incomplete.slice(0, 220);
      receipts.push({ criterion: name, authorityReady: auth.ready, authorityDetail: auth.detail.slice(0, 300), smoke, smokeDetail });
      if (!auth.ready) {
        refusals.push(`preflight: authority '${name}' is NOT READY (${auth.detail.slice(0, 160)})`);
      }
      if (auth.ready && smoke === 'WELL-FORMED-INCOMPLETE') {
        refusals.push(`preflight: authority '${name}' claims READY but its smoke probe returned typed-incomplete (${smokeDetail.slice(0, 120)}) — receipt/behavior contradiction`);
      }
      if (smoke === 'MALFORMED-REFUSED') {
        refusals.push(`preflight: adapter '${name}' returned a malformed result — refused typed by the total validator (never thrown)`);
      }
    }
  }
  const ok = refusals.length === 0
    && goldEligibleDomains.length > 0
    && receipts.length === goldEligibleDomains.length * 4
    && receipts.every((x) => x.authorityReady && (x.smoke === 'WELL-FORMED-COMPLETE' || x.smoke === 'WELL-FORMED-INCOMPLETE'));
  return { ok, receipts, refusals };
}

/** CANDIDATE/TEST HARNESS ONLY (D5): operates on the PASSED bundle's exposed
 *  collections so test scenarios (e.g. malformed adapters) can be injected.
 *  The AUTHORITY path is bundle.preflight (internal, private state). */
export async function runEvaluatorCompletenessPreflight(
  bundle: Run1RegistryBundle,
  probe: DedupedCandidate,
): Promise<EvaluatorCompletenessPreflight> {
  return preflightOver(bundle.goldEligibleDomains, bundle.evaluators, bundle.authorityReceipts, probe);
}
