// Activation Plan Steps 6-7 -- strict mechanism-validation report authority.
//
// The report is evidence only when every claimed input and every transcript
// is the exact committed, clean file named by this closed schema.  This module
// deliberately does not import gate-manifest or bundle-constructor code, so
// activation readers can consume it without creating an authority cycle.

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { execFileSync } from 'child_process';
import {
  ACTIVATION_DECISION, MECHANISM_VALIDATION_REPORT_FILE,
  PROPOSED_ACTIVATION_INPUTS, stableActivationJson,
} from './goldHuntActivationManifests';
import { MANDATORY_ATTESTATION_SOURCES } from './goldHuntAttestationSources';

export const STEP67_MECHANISM_REPORT_PATH = `core/${MECHANISM_VALIDATION_REPORT_FILE}` as const;
export const STEP67_VALIDATION_TRANSCRIPT_PATHS = Object.freeze({
  focused: 'core/GOLD_HUNT_ACTIVATION_STEP6_7_FOCUSED_VALIDATION_TRANSCRIPT.txt',
  candidateProvider: 'core/GOLD_HUNT_ACTIVATION_STEP6_7_CANDIDATE_PROVIDER_VALIDATION_TRANSCRIPT.txt',
  optionBProduction: 'core/GOLD_HUNT_ACTIVATION_STEP6_7_OPTION_B_PRODUCTION_VALIDATION_TRANSCRIPT.txt',
  closure: 'core/GOLD_HUNT_ACTIVATION_STEP6_7_CLOSURE_VALIDATION_TRANSCRIPT.txt',
});

/** The Step-7 evidence commit is deliberately a one-purpose commit.  Its
 * parent is the report's input Limo commit and its complete diff is exactly
 * this closed set. */
export const STEP67_EVIDENCE_OUTPUT_PATHS = Object.freeze([
  STEP67_MECHANISM_REPORT_PATH,
  ...Object.values(STEP67_VALIDATION_TRANSCRIPT_PATHS),
].sort());

export const STEP67_MEASUREMENT_REPORT_PATH =
  'core/GOLD_STANDARD_HUNT_S12_MEASUREMENT_REPORT_PROPOSED.json' as const;
export const STEP67_MEASUREMENT_EVIDENCE_MARKER =
  'STEP67-MEASUREMENT-EVIDENCE-RECEIPT:' as const;
export const STEP67_FORBIDDEN_LIMO_PATHS = Object.freeze([
  'core/GOLD_STANDARD_HUNT_PROMOTION_PREREQ.json',
  'core/GOLD_STANDARD_HUNT_RUN1_GATE_ATTESTATION.json',
  'core/GOLD_STANDARD_HUNT_RESULT.md',
  'core/GOLD_STANDARD_HUNT_WALL_CATALOG.json',
  'core/GOLD_STANDARD_HUNT_RUN_MANIFEST.json',
]);
export const STEP67_FORBIDDEN_ECN_PATHS = Object.freeze([
  'artifacts/gold_standard_hunt_result.md',
  'artifacts/gold_standard_hunt_wall_catalog.json',
  'artifacts/gold_standard_hunt_run_manifest.json',
]);

export const STEP67_AUTHORITY_SOURCE_PATHS = Object.freeze([
  'src/run/goldHuntActivationManifests.ts',
  'src/run/goldHuntAttestationSources.ts',
  'src/run/goldHuntStep67MechanismReport.ts',
  'src/run/goldHuntGateManifests.ts',
  'src/run/goldHuntProductionProviders.ts',
  'src/run/goldHuntProductionCandidateAuthority.ts',
  'src/run/goldHuntCandidateAuthority.ts',
  'src/run/goldHuntRun1BundleConstructor.ts',
  'src/run/goldHuntNoveltyWarningAuthority.ts',
  'src/run/goldHuntS12Authority.ts',
  'src/run/check_gold_hunt_run1_readiness.ts',
  'src/run/run_gold_hunt.ts',
  'scripts/generate_gold_live_activation_manifests.ts',
  'scripts/generate_gold_step67_mechanism_validation_report.ts',
  'scripts/generate_gold_novelty_inventory.ts',
  'scripts/generate_gold_novelty_coverage_manifest.ts',
  'tests/gold_hunt_activation_step6_7.test.ts',
  'tests/gold_hunt_candidate_providers.test.ts',
  'tests/gold_hunt_option_b_production.test.ts',
  'tests/gold_hunt_run1_final_authority_closure.test.ts',
]);

export const STEP67_BOARD_SPECS = Object.freeze({
  focused: Object.freeze({
    script: 'test:gold-hunt-activation-step6-7',
    testPath: 'tests/gold_hunt_activation_step6_7.test.ts',
    terminalPatternSource: 'ACTIVATION STEPS 6–7 CONTROLS: (\\d+) passed, (\\d+) failed',
  }),
  candidateProvider: Object.freeze({
    script: 'test:gold-hunt-candidate-providers',
    testPath: 'tests/gold_hunt_candidate_providers.test.ts',
    terminalPatternSource: 'CANDIDATE-PROVIDER CONTROLS COMPLETE: (\\d+) passed, (\\d+) failed',
  }),
  optionBProduction: Object.freeze({
    script: 'test:gold-hunt-option-b-production',
    testPath: 'tests/gold_hunt_option_b_production.test.ts',
    terminalPatternSource: 'PRODUCTION-BINDING CONTROLS COMPLETE: (\\d+) passed, (\\d+) failed',
  }),
  closure: Object.freeze({
    script: 'test:gold-hunt-run1-final-authority-closure',
    testPath: 'tests/gold_hunt_run1_final_authority_closure.test.ts',
    terminalPatternSource: 'CODEX-CORRECTED CLOSURE BOARD COMPLETE: (\\d+) passed, (\\d+) failed',
  }),
});

export type Step67BoardId = keyof typeof STEP67_BOARD_SPECS;
export interface Step67FileReceipt { path: string; sha256: string }
export interface Step67BoardReceipt {
  command: string; testPath: string; passed: number; failed: 0; exitCode: 0;
  transcript: Step67FileReceipt;
}
export interface Step67MeasurementEvidenceReceipt extends Step67FileReceipt {
  reportStatus: 'PROPOSED_NOT_ADOPTED' | 'ADOPTED';
  shape: 'RUN';
  selectionSha256: string;
  corpusSha256: string;
  derivedDisposition: string;
  providerOriginVerified: true;
}

export interface Step67MechanismValidationReportV2 {
  schemaVersion: 2;
  status: 'INDEPENDENTLY_VALIDATED';
  validatedBy: 'CODEX';
  date: string;
  codeCommit: string;
  inputLimoCommit: string;
  authorization: typeof ACTIVATION_DECISION;
  proposedMechanism: Step67FileReceipt;
  s13ValidationAttestation: Step67FileReceipt & { codeCommit: string; validatedBy: 'CODEX' };
  providerBindings: Array<{
    conditionId: string; providerId: string; providerVersion: string;
    sourceHashes: Step67FileReceipt[];
  }>;
  productionRegistries: {
    providers: string[]; evaluators: string[]; canonicalizers: string[];
    runtimeImmutableFacades: true; callableShapeVerified: true;
  };
  authoritySources: Step67FileReceipt[];
  validation: Record<Step67BoardId, Step67BoardReceipt>;
  /** A strict-reader-derived observation, not an adoption decision. The
   * source status survives unchanged; this report can record a prior adoption
   * but can never perform one or green G13 by itself. */
  measurementEvidence: Step67MeasurementEvidenceReceipt;
  nonEvents: {
    writerProcessProviderAttempts: { before: 0; after: 0 };
    absentLimoPathsAtInputCommit: string[];
    absentEcnPathsAtCodeCommit: string[];
  };
}

export type StrictStep67ReportOutcome =
  | { ok: true; report: Step67MechanismValidationReportV2; recordSha256: string }
  | { ok: false; error: string };
type ReceiptOutcome =
  | { ok: true; receipt: Step67FileReceipt; bytes: Buffer }
  | { ok: false; error: string };

const S13_ATTESTATION_PATH = 'core/GOLD_STANDARD_HUNT_S13_COMPOSITION_VALIDATION_ATTESTATION.json';
const S13_TRANSCRIPT_PATH = 'core/GOLD_STANDARD_HUNT_S13_COMPOSITION_VALIDATION_TRANSCRIPT.txt';
const S13_BOARD_PATH = 'tests/gold_hunt_run1_final_authority_closure.test.ts';
const S13_COMMAND = 'npm run test:gold-hunt-run1-final-authority-closure';

const EXPECTED_PROVIDER_BINDINGS = Object.freeze({
  classical: Object.freeze({
    providerId: 'existing-spine-baseline-observer', providerVersion: '0.2.0-observer',
    sources: Object.freeze(['src/run/goldHuntObservationRunners.ts', 'src/core/discoveryLoop.ts']),
  }),
  math0: Object.freeze({
    providerId: 'math0-forward-candidate', providerVersion: '0.1.0-candidate',
    sources: Object.freeze(['src/run/goldHuntCandidateProviders.ts', 'src/domains/math0/forwardDriver.ts']),
  }),
  gametheory: Object.freeze({
    providerId: 'existing-spine-baseline-observer', providerVersion: '0.2.0-observer',
    sources: Object.freeze(['src/run/goldHuntObservationRunners.ts']),
  }),
  'cross-domain': Object.freeze({
    providerId: 'existing-spine-routing-observer', providerVersion: '0.2.0-observer',
    sources: Object.freeze(['src/run/goldHuntObservationRunners.ts']),
  }),
});

const sha256 = (value: Buffer | string): string => crypto.createHash('sha256').update(value).digest('hex');
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isSha256 = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const isCommit = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
const exactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).sort().join(',') === [...keys].sort().join(',');

function safeError(value: unknown): string {
  try { return value instanceof Error ? value.message.slice(0, 240) : String(value).slice(0, 240); }
  catch { return '(unprintable error)'; }
}
function git(root: string, args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

function committedCleanFile(root: string, rel: string, expectedSha256?: string): ReceiptOutcome {
  try {
    if (path.isAbsolute(rel) || rel.split(path.sep).includes('..')) return { ok: false, error: `'${rel}' is not a confined repository-relative path` };
    const abs = path.resolve(root, rel);
    const base = fs.realpathSync(root);
    const stat = fs.lstatSync(abs);
    if (!stat.isFile() || stat.isSymbolicLink()) return { ok: false, error: `'${rel}' is not a regular non-link file` };
    const real = fs.realpathSync(abs);
    if (!(real === base || real.startsWith(`${base}${path.sep}`))) return { ok: false, error: `'${rel}' resolves outside its repository` };
    execFileSync('git', ['ls-files', '--error-unmatch', '--', rel], { cwd: root, stdio: 'ignore' });
    if (git(root, ['status', '--porcelain', '--', rel]) !== '') return { ok: false, error: `'${rel}' is modified relative to HEAD` };
    const bytes = fs.readFileSync(abs);
    const atHead = execFileSync('git', ['show', `HEAD:${rel}`], { cwd: root, maxBuffer: 128 * 1024 * 1024 });
    const actual = sha256(bytes);
    if (actual !== sha256(atHead)) return { ok: false, error: `'${rel}' disk bytes differ from its HEAD blob` };
    if (expectedSha256 !== undefined && actual !== expectedSha256) return { ok: false, error: `'${rel}' sha256 ${actual} does not equal ${expectedSha256}` };
    return { ok: true, receipt: { path: rel, sha256: actual }, bytes };
  } catch (e) { return { ok: false, error: `'${rel}' is not readable as committed evidence (${safeError(e)})` }; }
}

function parseJsonObject(bytes: Buffer, label: string): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  try {
    const value = JSON.parse(bytes.toString('utf8')) as unknown;
    return isObject(value) ? { ok: true, value } : { ok: false, error: `${label} is not a JSON object` };
  } catch (e) { return { ok: false, error: `${label} is not parseable JSON (${safeError(e)})` }; }
}

function currentHead(root: string, label: string): { ok: true; head: string } | { ok: false; error: string } {
  try {
    const head = git(root, ['rev-parse', 'HEAD']);
    return isCommit(head) ? { ok: true, head } : { ok: false, error: `${label} HEAD is not a 40-hex commit` };
  } catch (e) { return { ok: false, error: `${label} HEAD is unreadable (${safeError(e)})` }; }
}

function committedFileAtCommit(
  root: string,
  commit: string,
  rel: string,
  expectedSha256?: string,
): ReceiptOutcome {
  try {
    if (!isCommit(commit) || path.isAbsolute(rel) || rel.split(path.sep).includes('..')) {
      return { ok: false, error: `'${rel}' is not a confined commit-bound file reference` };
    }
    const bytes = execFileSync('git', ['show', `${commit}:${rel}`], {
      cwd: root,
      maxBuffer: 128 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const actual = sha256(bytes);
    if (expectedSha256 !== undefined && actual !== expectedSha256) {
      return { ok: false, error: `'${rel}' at ${commit} has sha256 ${actual}, not ${expectedSha256}` };
    }
    return { ok: true, receipt: { path: rel, sha256: actual }, bytes };
  } catch (e) {
    return { ok: false, error: `'${rel}' is absent/unreadable at ${commit} (${safeError(e)})` };
  }
}

function pathAbsentAtCommit(root: string, commit: string, rel: string): { ok: true } | { ok: false; error: string } {
  try {
    const resolved = git(root, ['rev-parse', `${commit}^{commit}`]);
    if (resolved !== commit) return { ok: false, error: `absence snapshot commit ${commit} does not resolve exactly` };
    const found = git(root, ['ls-tree', '-r', '--name-only', commit, '--', rel]);
    return found === ''
      ? { ok: true }
      : { ok: false, error: `'${rel}' already exists at absence snapshot ${commit}` };
  } catch (e) {
    return { ok: false, error: `absence of '${rel}' at ${commit} is not established (${safeError(e)})` };
  }
}

export type Step67EvidenceTopologyOutcome =
  | { ok: true; evidenceCommit: string }
  | { ok: false; error: string };

/** Replay the Step-7 commit boundary.  The evidence must be one non-merge
 * child of the report's input snapshot; no prerequisite, LIVE manifest, B8,
 * attestation, or unrelated record may ride that commit. */
export function validateStep67EvidenceCommitTopology(
  limoRoot: string,
  inputLimoCommit: string,
): Step67EvidenceTopologyOutcome {
  try {
    const head = git(limoRoot, ['rev-parse', 'HEAD']);
    const input = git(limoRoot, ['rev-parse', `${inputLimoCommit}^{commit}`]);
    if (!isCommit(head) || input !== inputLimoCommit) {
      return { ok: false, error: 'Step 6-7 input/evidence commit identity does not resolve exactly' };
    }
    const evidenceCommit = git(limoRoot, ['log', '-1', '--format=%H', '--', STEP67_MECHANISM_REPORT_PATH]);
    if (!isCommit(evidenceCommit)) return { ok: false, error: 'Step 6-7 evidence commit is absent' };
    const ancestry = git(limoRoot, ['rev-list', '--parents', '-n', '1', evidenceCommit]).split(/\s+/);
    if (ancestry.length !== 2 || ancestry[0] !== evidenceCommit || ancestry[1] !== inputLimoCommit) {
      return { ok: false, error: 'Step 6-7 evidence commit is not the one-parent direct child of inputLimoCommit' };
    }
    execFileSync('git', ['merge-base', '--is-ancestor', evidenceCommit, head], { cwd: limoRoot, stdio: 'ignore' });
    const changed = git(limoRoot, [
      'diff-tree', '--no-commit-id', '--name-only', '--no-renames', '-r', evidenceCommit,
    ]).split('\n').filter(Boolean).sort();
    const allowed = new Set<string>(STEP67_EVIDENCE_OUTPUT_PATHS);
    const outside = changed.filter((rel) => !allowed.has(rel));
    if (outside.length > 0 || !changed.includes(STEP67_MECHANISM_REPORT_PATH)) {
      return {
        ok: false,
        error: `Step 6-7 evidence commit is not confined to the closed evidence set or does not update the report (got [${changed.join(', ')}])`,
      };
    }
    for (const rel of STEP67_EVIDENCE_OUTPUT_PATHS) {
      const lastTouch = git(limoRoot, ['log', '-1', '--format=%H', '--', rel]);
      try {
        execFileSync('git', ['merge-base', '--is-ancestor', lastTouch, evidenceCommit], { cwd: limoRoot, stdio: 'ignore' });
      } catch {
        return { ok: false, error: `Step 6-7 evidence path '${rel}' was split or edited after the evidence commit` };
      }
      const current = committedCleanFile(limoRoot, rel);
      if (!current.ok) return { ok: false, error: current.error };
      const atEvidence = committedFileAtCommit(limoRoot, evidenceCommit, rel, current.receipt.sha256);
      if (!atEvidence.ok) return { ok: false, error: atEvidence.error };
      if (!changed.includes(rel)) {
        const atInput = committedFileAtCommit(limoRoot, inputLimoCommit, rel, current.receipt.sha256);
        if (!atInput.ok) {
          return {
            ok: false,
            error: `Step 6-7 evidence path '${rel}' omitted from the evidence diff without parent-identical bytes (${atInput.error})`,
          };
        }
      }
    }
    return { ok: true, evidenceCommit };
  } catch (e) {
    return { ok: false, error: `Step 6-7 evidence commit topology is not established (${safeError(e)})` };
  }
}

function expectedProviderBindings(limoRoot: string, repoRoot: string):
  { ok: true; receipt: Step67FileReceipt; rows: Step67MechanismValidationReportV2['providerBindings'] } | { ok: false; error: string } {
  const rel = `core/${PROPOSED_ACTIVATION_INPUTS.mechanism.file}`;
  const file = committedCleanFile(limoRoot, rel, PROPOSED_ACTIVATION_INPUTS.mechanism.sha256);
  if (!file.ok) return file;
  const parsed = parseJsonObject(file.bytes, 'proposed mechanism');
  if (!parsed.ok) return parsed;
  const value = parsed.value;
  if (!exactKeys(value, ['schemaVersion', 'status', 'directorApproved', 'conditions'])
      || value.schemaVersion !== 1 || value.directorApproved !== false
      || !Array.isArray(value.conditions) || value.conditions.length !== 4) {
    return { ok: false, error: 'proposed mechanism is not the exact closed four-condition schema' };
  }
  const seen = new Set<string>();
  const rows: Step67MechanismValidationReportV2['providerBindings'] = [];
  for (const raw of value.conditions) {
    if (!isObject(raw) || !exactKeys(raw, ['conditionId', 'providerId', 'providerVersion', 'councilValidation', 'providerSourceHashes', 'corpus'])) {
      return { ok: false, error: 'proposed mechanism contains a non-closed condition row' };
    }
    const conditionId = typeof raw.conditionId === 'string' ? raw.conditionId : '';
    const rule = (EXPECTED_PROVIDER_BINDINGS as Record<string, { providerId: string; providerVersion: string; sources: readonly string[] }>)[conditionId];
    if (rule === undefined || seen.has(conditionId)) return { ok: false, error: `proposed mechanism has an extra/duplicate condition '${conditionId}'` };
    seen.add(conditionId);
    if (raw.providerId !== rule.providerId || raw.providerVersion !== rule.providerVersion
        || !Array.isArray(raw.providerSourceHashes) || raw.providerSourceHashes.length !== rule.sources.length) {
      return { ok: false, error: `proposed mechanism binding '${conditionId}' is not exact` };
    }
    const sourceHashes: Step67FileReceipt[] = [];
    for (let index = 0; index < rule.sources.length; index += 1) {
      const source = raw.providerSourceHashes[index];
      if (!isObject(source) || !exactKeys(source, ['path', 'sha256']) || source.path !== rule.sources[index] || !isSha256(source.sha256)) {
        return { ok: false, error: `proposed mechanism '${conditionId}' source receipt ${index} is not exact` };
      }
      const checked = committedCleanFile(repoRoot, source.path, source.sha256);
      if (!checked.ok) return { ok: false, error: `proposed mechanism '${conditionId}': ${checked.error}` };
      sourceHashes.push(checked.receipt);
    }
    rows.push({ conditionId, providerId: rule.providerId, providerVersion: rule.providerVersion, sourceHashes });
  }
  rows.sort((a, b) => a.conditionId.localeCompare(b.conditionId));
  return { ok: true, receipt: file.receipt, rows };
}

function validateS13(limoRoot: string, repoRoot: string, codeCommit: string, claimed: unknown): string | null {
  if (!isObject(claimed) || !exactKeys(claimed, ['path', 'sha256', 'codeCommit', 'validatedBy'])
      || claimed.path !== S13_ATTESTATION_PATH || !isSha256(claimed.sha256)
      || claimed.codeCommit !== codeCommit || claimed.validatedBy !== 'CODEX') {
    return 'S13 receipt is not the exact current-HEAD CODEX receipt';
  }
  const file = committedCleanFile(limoRoot, S13_ATTESTATION_PATH, claimed.sha256);
  if (!file.ok) return file.error;
  const parsed = parseJsonObject(file.bytes, 'S13 validation attestation');
  if (!parsed.ok) return parsed.error;
  const value = parsed.value;
  if (!exactKeys(value, ['schemaVersion', 'status', 'boardRef', 'validatedBy', 'date', 'implementationId', 'codeCommit', 'sources', 'tests', 'results', 'execution'])
      || value.schemaVersion !== 1 || value.status !== 'INDEPENDENTLY_VALIDATED'
      || value.validatedBy !== 'CODEX' || value.codeCommit !== codeCommit
      || value.boardRef !== S13_BOARD_PATH || typeof value.date !== 'string'
      || typeof value.implementationId !== 'string' || !Array.isArray(value.sources)
      || !Array.isArray(value.tests) || value.sources.length === 0 || value.tests.length !== 1) {
    return 'S13 validation attestation is not the closed current-HEAD CODEX schema';
  }
  const boundPaths = new Set<string>();
  for (const [label, list] of [['source', value.sources], ['test', value.tests]] as const) {
    for (const entry of list) {
      if (!isObject(entry) || !exactKeys(entry, ['path', 'sha256'])
          || typeof entry.path !== 'string' || !isSha256(entry.sha256)) return `S13 ${label} receipt is malformed/non-closed`;
      if (boundPaths.has(entry.path)) return `S13 binds '${entry.path}' more than once`;
      boundPaths.add(entry.path);
      const checked = committedCleanFile(repoRoot, entry.path, entry.sha256);
      if (!checked.ok) return `S13 ${label}: ${checked.error}`;
    }
  }
  const sourcePaths = (value.sources as Array<Record<string, unknown>>).map((entry) => String(entry.path));
  if (sourcePaths.length !== MANDATORY_ATTESTATION_SOURCES.length
      || sourcePaths.some((entry, index) => entry !== MANDATORY_ATTESTATION_SOURCES[index])) {
    return 'S13 source set is not the exact ordered mandatory attestation source set';
  }
  if ((value.tests[0] as Record<string, unknown>).path !== S13_BOARD_PATH) return 'S13 test set is not exactly the closure board';
  if (!isObject(value.results) || !exactKeys(value.results, ['passed', 'failed'])
      || !Number.isSafeInteger(value.results.passed) || (value.results.passed as number) <= 0
      || value.results.failed !== 0) return 'S13 results are not a positive zero-failure tally';
  if (!isObject(value.execution) || !exactKeys(value.execution, ['command', 'tool', 'exitCode', 'transcript'])
      || value.execution.command !== S13_COMMAND || value.execution.tool !== 'Codex'
      || value.execution.exitCode !== 0 || !isObject(value.execution.transcript)
      || !exactKeys(value.execution.transcript, ['path', 'sha256'])
      || value.execution.transcript.path !== S13_TRANSCRIPT_PATH
      || !isSha256(value.execution.transcript.sha256)) return 'S13 execution receipt is not the closed CODEX board receipt';
  const transcript = committedCleanFile(limoRoot, S13_TRANSCRIPT_PATH, value.execution.transcript.sha256);
  if (!transcript.ok) return transcript.error;
  const tallies = [...transcript.bytes.toString('utf8').matchAll(/CODEX-CORRECTED CLOSURE BOARD COMPLETE: (\d+) passed, (\d+) failed/g)];
  if (tallies.length !== 1 || Number(tallies[0][1]) !== value.results.passed
      || Number(tallies[0][2]) !== value.results.failed) return 'S13 transcript terminal tally does not exactly reproduce its results';
  return null;
}

function validatePrerequisitesAtInputCommit(
  limoRoot: string,
  inputLimoCommit: string,
  report: Record<string, unknown>,
): string | null {
  const decisionPath = `core/${ACTIVATION_DECISION.record.path}`;
  const decision = committedFileAtCommit(
    limoRoot,
    inputLimoCommit,
    decisionPath,
    ACTIVATION_DECISION.record.sha256,
  );
  if (!decision.ok) return `inputLimoCommit activation decision: ${decision.error}`;

  if (!isObject(report.proposedMechanism)
      || !exactKeys(report.proposedMechanism, ['path', 'sha256'])
      || typeof report.proposedMechanism.path !== 'string'
      || !isSha256(report.proposedMechanism.sha256)) {
    return 'inputLimoCommit proposed-mechanism receipt is malformed/non-closed';
  }
  const mechanism = committedFileAtCommit(
    limoRoot,
    inputLimoCommit,
    report.proposedMechanism.path,
    report.proposedMechanism.sha256,
  );
  if (!mechanism.ok) return `inputLimoCommit proposed mechanism: ${mechanism.error}`;

  if (!isObject(report.s13ValidationAttestation)
      || !exactKeys(report.s13ValidationAttestation, ['path', 'sha256', 'codeCommit', 'validatedBy'])
      || report.s13ValidationAttestation.path !== S13_ATTESTATION_PATH
      || !isSha256(report.s13ValidationAttestation.sha256)) {
    return 'inputLimoCommit S13 receipt is malformed/non-closed';
  }
  const s13 = committedFileAtCommit(
    limoRoot,
    inputLimoCommit,
    S13_ATTESTATION_PATH,
    report.s13ValidationAttestation.sha256,
  );
  if (!s13.ok) return `inputLimoCommit S13 attestation: ${s13.error}`;
  const parsed = parseJsonObject(s13.bytes, 'inputLimoCommit S13 validation attestation');
  if (!parsed.ok) return parsed.error;
  const execution = parsed.value.execution;
  if (!isObject(execution) || !isObject(execution.transcript)
      || execution.transcript.path !== S13_TRANSCRIPT_PATH
      || !isSha256(execution.transcript.sha256)) {
    return 'inputLimoCommit S13 attestation lacks the exact transcript receipt';
  }
  const transcript = committedFileAtCommit(
    limoRoot,
    inputLimoCommit,
    S13_TRANSCRIPT_PATH,
    execution.transcript.sha256,
  );
  return transcript.ok ? null : `inputLimoCommit S13 transcript: ${transcript.error}`;
}

/** Validate the measurement receipt against the exact report bytes without
 * turning a proposed scientific result into an adoption decision.  The
 * production writer obtains these fields from the strict S12 reader; this
 * byte-level verifier makes the resulting Step-7 record self-consistent and
 * keeps report status load-bearing. */
export function validateStep67MeasurementEvidenceReceiptBytes(
  claimed: unknown,
  sourceBytes: Buffer,
): string | null {
  const receiptKeys = [
    'path', 'sha256', 'reportStatus', 'shape', 'selectionSha256',
    'corpusSha256', 'derivedDisposition', 'providerOriginVerified',
  ];
  if (!isObject(claimed) || !exactKeys(claimed, receiptKeys)
      || claimed.path !== STEP67_MEASUREMENT_REPORT_PATH
      || !isSha256(claimed.sha256)
      || claimed.sha256 !== sha256(sourceBytes)
      || (claimed.reportStatus !== 'PROPOSED_NOT_ADOPTED' && claimed.reportStatus !== 'ADOPTED')
      || claimed.shape !== 'RUN'
      || !isSha256(claimed.selectionSha256)
      || !isSha256(claimed.corpusSha256)
      || typeof claimed.derivedDisposition !== 'string'
      || claimed.providerOriginVerified !== true) {
    return 'Step 6-7 measurement-evidence receipt is malformed/non-closed or does not bind the exact source bytes';
  }
  const parsed = parseJsonObject(sourceBytes, 'Step 6-7 measurement-evidence source');
  if (!parsed.ok) return parsed.error;
  const value = parsed.value;
  if (value.schemaVersion !== 1 || value.kind !== 'S12-MEASUREMENT-REPORT'
      || value.status !== claimed.reportStatus
      || !isObject(value.selectionRecord) || !isSha256(value.selectionRecord.sha256)
      || value.selectionRecord.sha256 !== claimed.selectionSha256
      || !isObject(value.corpus) || !isSha256(value.corpus.sha256)
      || value.corpus.sha256 !== claimed.corpusSha256) {
    return 'Step 6-7 measurement-evidence source does not bind the claimed closed report/selection/corpus identity';
  }
  if (!isObject(value.measurement)
      || claimed.shape !== 'RUN'
      || claimed.providerOriginVerified !== true
      || !/^NON-VACUOUS/.test(claimed.derivedDisposition)) {
    return 'Step 6-7 continuation requires the strict-reader-derived NON-VACUOUS RUN/provider-origin state';
  }
  return null;
}

/** The provenance check kept separate from byte-shape validation: only the
 * receipt emitted by the strict-reader board may authorize the persisted
 * Step-7 claim. */
export function validateStep67MeasurementEvidenceWitness(
  claimed: unknown,
  witnessed: unknown,
): string | null {
  return stableActivationJson(witnessed) === stableActivationJson(claimed)
    ? null
    : 'Step 6-7 measurement-evidence receipt does not equal the strict-reader receipt witnessed by the focused board';
}

function validateMeasurementEvidence(
  limoRoot: string,
  inputLimoCommit: string,
  claimed: unknown,
  focusedTranscriptSha256: string,
): string | null {
  if (!isObject(claimed) || !isSha256(claimed.sha256)) {
    return 'Step 6-7 measurement-evidence receipt lacks a closed sha256 identity';
  }
  const atInput = committedFileAtCommit(
    limoRoot,
    inputLimoCommit,
    STEP67_MEASUREMENT_REPORT_PATH,
    claimed.sha256,
  );
  if (!atInput.ok) return atInput.error;
  const current = committedCleanFile(limoRoot, STEP67_MEASUREMENT_REPORT_PATH, claimed.sha256);
  if (!current.ok) return current.error;
  const bytesError = validateStep67MeasurementEvidenceReceiptBytes(claimed, atInput.bytes);
  if (bytesError !== null) return bytesError;

  // The focused board executes the expensive strict S12 replay and emits the
  // exact derived receipt. The report reader binds that marker through the
  // committed transcript hash and the hash-bound board source, so it never
  // treats caller-authored NON-VACUOUS/provider-origin fields as evidence.
  const transcript = committedCleanFile(
    limoRoot,
    STEP67_VALIDATION_TRANSCRIPT_PATHS.focused,
    focusedTranscriptSha256,
  );
  if (!transcript.ok) return transcript.error;
  const prefix = `${STEP67_MEASUREMENT_EVIDENCE_MARKER} `;
  const markers = transcript.bytes.toString('utf8').split(/\r?\n/).filter((line) => line.startsWith(prefix));
  if (markers.length !== 1) {
    return `Step 6-7 focused transcript carries ${markers.length} measurement-evidence marker(s), expected exactly one`;
  }
  let witnessed: unknown;
  try { witnessed = JSON.parse(markers[0].slice(prefix.length)); }
  catch (e) { return `Step 6-7 focused transcript measurement marker is not JSON (${safeError(e)})`; }
  return validateStep67MeasurementEvidenceWitness(claimed, witnessed);
}

function validateNonEvents(
  limoRoot: string,
  repoRoot: string,
  inputLimoCommit: string,
  codeCommit: string,
  claimed: unknown,
): string | null {
  const topKeys = [
    'writerProcessProviderAttempts',
    'absentLimoPathsAtInputCommit',
    'absentEcnPathsAtCodeCommit',
  ];
  if (!isObject(claimed) || !exactKeys(claimed, topKeys)
      || !isObject(claimed.writerProcessProviderAttempts)
      || !exactKeys(claimed.writerProcessProviderAttempts, ['before', 'after'])
      || claimed.writerProcessProviderAttempts.before !== 0
      || claimed.writerProcessProviderAttempts.after !== 0) {
    return 'Step 6-7 writer-process provider-attempt receipt is not exact';
  }
  if (stableActivationJson(claimed.absentLimoPathsAtInputCommit)
        !== stableActivationJson(STEP67_FORBIDDEN_LIMO_PATHS)
      || stableActivationJson(claimed.absentEcnPathsAtCodeCommit)
        !== stableActivationJson(STEP67_FORBIDDEN_ECN_PATHS)) {
    return 'Step 6-7 absence path sets are not the exact closed sets';
  }
  for (const rel of STEP67_FORBIDDEN_LIMO_PATHS) {
    const absent = pathAbsentAtCommit(limoRoot, inputLimoCommit, rel);
    if (!absent.ok) return absent.error;
  }
  for (const rel of STEP67_FORBIDDEN_ECN_PATHS) {
    const absent = pathAbsentAtCommit(repoRoot, codeCommit, rel);
    if (!absent.ok) return absent.error;
  }

  return null;
}

function validateBoard(id: Step67BoardId, claimed: unknown, limoRoot: string, codeCommit: string): string | null {
  const spec = STEP67_BOARD_SPECS[id];
  const transcriptPath = STEP67_VALIDATION_TRANSCRIPT_PATHS[id];
  if (!isObject(claimed) || !exactKeys(claimed, ['command', 'testPath', 'passed', 'failed', 'exitCode', 'transcript'])
      || claimed.command !== `npm run ${spec.script}` || claimed.testPath !== spec.testPath
      || !Number.isSafeInteger(claimed.passed) || (claimed.passed as number) <= 0
      || claimed.failed !== 0 || claimed.exitCode !== 0 || !isObject(claimed.transcript)
      || !exactKeys(claimed.transcript, ['path', 'sha256'])
      || claimed.transcript.path !== transcriptPath || !isSha256(claimed.transcript.sha256)) {
    return `${id} board receipt is not the exact closed green receipt`;
  }
  const transcript = committedCleanFile(limoRoot, transcriptPath, claimed.transcript.sha256);
  if (!transcript.ok) return `${id} transcript: ${transcript.error}`;
  const text = transcript.bytes.toString('utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const requiredHeader = [
    'GOLD HUNT ACTIVATION STEPS 6-7 VALIDATION TRANSCRIPT v1',
    `BOARD_ID: ${id}`,
    `TEST_PATH: ${spec.testPath}`,
    `COMMAND: npm run ${spec.script}`,
    'TOOL: Codex',
    `ECN_HEAD: ${codeCommit}`,
    'EXIT_CODE: 0',
  ];
  if (text.split('\n').slice(0, requiredHeader.length).join('\n') !== requiredHeader.join('\n')) {
    return `${id} transcript header does not bind the exact board/current HEAD`;
  }
  const tallies = [...text.matchAll(new RegExp(spec.terminalPatternSource, 'g'))];
  if (tallies.length !== 1 || Number(tallies[0][1]) !== claimed.passed
      || Number(tallies[0][2]) !== claimed.failed) return `${id} transcript tally does not reproduce the report receipt`;
  return null;
}

export function readStrictStep67MechanismValidationReport(
  limoRoot: string,
  repoRoot: string,
  expectedReportSha256?: string,
): StrictStep67ReportOutcome {
  try {
    const repoHead = currentHead(repoRoot, 'ECN');
    if (!repoHead.ok) return repoHead;
    const limoHead = currentHead(limoRoot, 'limo');
    if (!limoHead.ok) return limoHead;
    const reportFile = committedCleanFile(limoRoot, STEP67_MECHANISM_REPORT_PATH, expectedReportSha256);
    if (!reportFile.ok) return reportFile;
    const parsed = parseJsonObject(reportFile.bytes, 'Step 6-7 mechanism validation report');
    if (!parsed.ok) return parsed;
    const report = parsed.value;
    const topKeys = ['schemaVersion', 'status', 'validatedBy', 'date', 'codeCommit', 'inputLimoCommit', 'authorization', 'proposedMechanism', 's13ValidationAttestation', 'providerBindings', 'productionRegistries', 'authoritySources', 'validation', 'measurementEvidence', 'nonEvents'];
    if (!exactKeys(report, topKeys) || report.schemaVersion !== 2
        || report.status !== 'INDEPENDENTLY_VALIDATED' || report.validatedBy !== 'CODEX'
        || report.date !== ACTIVATION_DECISION.decisionDate || report.codeCommit !== repoHead.head
        || !isCommit(report.inputLimoCommit)) return { ok: false, error: 'Step 6-7 report lacks the exact closed terminal/current-HEAD identity' };
    const topology = validateStep67EvidenceCommitTopology(limoRoot, report.inputLimoCommit);
    if (!topology.ok) return topology;
    const prerequisites = validatePrerequisitesAtInputCommit(limoRoot, report.inputLimoCommit, report);
    if (prerequisites !== null) return { ok: false, error: prerequisites };
    // Keep the explicit current-HEAD containment fact visible in this reader's
    // local evidence even though the topology helper already enforces it.
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', topology.evidenceCommit, limoHead.head], { cwd: limoRoot, stdio: 'ignore' });
    } catch (e) { return { ok: false, error: `Step 6-7 evidence is not contained by current limo HEAD (${safeError(e)})` }; }
    if (stableActivationJson(report.authorization) !== stableActivationJson(ACTIVATION_DECISION)) {
      return { ok: false, error: 'Step 6-7 report does not bind the exact ruled activation decision' };
    }

    if (!isObject(report.proposedMechanism) || !exactKeys(report.proposedMechanism, ['path', 'sha256'])) {
      return { ok: false, error: 'Step 6-7 proposed-mechanism receipt is malformed/non-closed' };
    }
    const mechanism = expectedProviderBindings(limoRoot, repoRoot);
    if (!mechanism.ok) return mechanism;
    if (report.proposedMechanism.path !== mechanism.receipt.path
        || report.proposedMechanism.sha256 !== mechanism.receipt.sha256) {
      return { ok: false, error: 'Step 6-7 report does not bind the exact authorized proposed mechanism' };
    }
    if (!Array.isArray(report.providerBindings)
        || stableActivationJson(report.providerBindings) !== stableActivationJson(mechanism.rows)) {
      return { ok: false, error: 'Step 6-7 provider bindings do not replay exactly from the proposed mechanism' };
    }
    const s13Error = validateS13(limoRoot, repoRoot, repoHead.head, report.s13ValidationAttestation);
    if (s13Error !== null) return { ok: false, error: s13Error };

    if (!isObject(report.productionRegistries)
        || !exactKeys(report.productionRegistries, ['providers', 'evaluators', 'canonicalizers', 'runtimeImmutableFacades', 'callableShapeVerified'])
        || stableActivationJson(report.productionRegistries.providers) !== stableActivationJson(['existing-spine-baseline-observer', 'existing-spine-routing-observer', 'math0-forward-candidate'])
        || stableActivationJson(report.productionRegistries.evaluators) !== stableActivationJson(['math0'])
        || stableActivationJson(report.productionRegistries.canonicalizers) !== stableActivationJson(['math0'])
        || report.productionRegistries.runtimeImmutableFacades !== true
        || report.productionRegistries.callableShapeVerified !== true) {
      return { ok: false, error: 'Step 6-7 production-registry receipt is not exact' };
    }

    if (!Array.isArray(report.authoritySources)
        || report.authoritySources.length !== STEP67_AUTHORITY_SOURCE_PATHS.length) {
      return { ok: false, error: 'Step 6-7 authority-source set has the wrong cardinality' };
    }
    for (let index = 0; index < STEP67_AUTHORITY_SOURCE_PATHS.length; index += 1) {
      const source = report.authoritySources[index];
      const expectedPath = STEP67_AUTHORITY_SOURCE_PATHS[index];
      if (!isObject(source) || !exactKeys(source, ['path', 'sha256'])
          || source.path !== expectedPath || !isSha256(source.sha256)) {
        return { ok: false, error: `Step 6-7 authority-source receipt ${index} is not exact` };
      }
      const checked = committedCleanFile(repoRoot, expectedPath, source.sha256);
      if (!checked.ok) return { ok: false, error: `Step 6-7 authority source: ${checked.error}` };
    }

    if (!isObject(report.validation) || !exactKeys(report.validation, Object.keys(STEP67_BOARD_SPECS))) {
      return { ok: false, error: 'Step 6-7 validation set is not exactly the four ruled boards' };
    }
    for (const id of Object.keys(STEP67_BOARD_SPECS) as Step67BoardId[]) {
      const boardError = validateBoard(id, report.validation[id], limoRoot, repoHead.head);
      if (boardError !== null) return { ok: false, error: boardError };
    }

    const focused = report.validation.focused;
    if (!isObject(focused) || !isObject(focused.transcript) || !isSha256(focused.transcript.sha256)) {
      return { ok: false, error: 'Step 6-7 focused board lacks the transcript identity needed for measurement evidence' };
    }
    const measurementError = validateMeasurementEvidence(
      limoRoot,
      report.inputLimoCommit,
      report.measurementEvidence,
      focused.transcript.sha256,
    );
    if (measurementError !== null) return { ok: false, error: measurementError };

    const nonEventError = validateNonEvents(
      limoRoot,
      repoRoot,
      report.inputLimoCommit,
      repoHead.head,
      report.nonEvents,
    );
    if (nonEventError !== null) return { ok: false, error: nonEventError };
    return {
      ok: true,
      report: report as unknown as Step67MechanismValidationReportV2,
      recordSha256: reportFile.receipt.sha256,
    };
  } catch (e) {
    return { ok: false, error: `Step 6-7 report reader fault (${safeError(e)}) -- typed refusal` };
  }
}
