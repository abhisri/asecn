// Activation Plan Steps 6–7 — pure, deterministic LIVE projection authority.
// Shared by the writer and strict readers so activation acceptance replays
// the same closed transformation rather than trusting provenance prose.

export const ACTIVATION_DECISION = Object.freeze({
  decisionId: 'ACTIVATION_PLAN_STEPS_6_7_AUTHORIZED' as const,
  decisionDate: '2026-07-20' as const,
  record: Object.freeze({
    path: 'GOLD_HUNT_ACTIVATION_STEP6_7_LANE_DESIGN.md',
    sha256: 'e97e5fe4461e9b989472b76ef29f8f3169703ce4514c96dfdcb321e824e20a7c',
    commit: 'be34417d04da3ffa6b66185817e7391dd686116c',
  }),
});

export const PROPOSED_ACTIVATION_INPUTS = Object.freeze({
  roles: Object.freeze({ file: 'GOLD_STANDARD_HUNT_CONDITION_ROLES_PROPOSED.json', sha256: 'f36d66e0eee7448f2d5180e860ca110d1661ba18a8e21f5a6d91047ee62d12d3' }),
  mechanism: Object.freeze({ file: 'GOLD_STANDARD_HUNT_MECHANISM_VALIDATION_PROPOSED.json', sha256: 'c7daf11b6679177261b0e9f3495cafdf8af5e8541e61d954fe2a0992205ec34d' }),
  corpus: Object.freeze({ file: 'GOLD_STANDARD_HUNT_CORPUS_FREEZE_PROPOSED.json', sha256: '750f7fbdd540260774528e3a2b9b26e123942dd68aeea2f46a7bb7d3c7cf65ef' }),
});

export type ActivationManifestKind = keyof typeof PROPOSED_ACTIVATION_INPUTS;

export const LIVE_ACTIVATION_FILES = Object.freeze({
  roles: 'GOLD_STANDARD_HUNT_CONDITION_ROLES.json',
  mechanism: 'GOLD_STANDARD_HUNT_MECHANISM_VALIDATION.json',
  corpus: 'GOLD_STANDARD_HUNT_CORPUS_FREEZE.json',
});

export const MECHANISM_VALIDATION_REPORT_FILE =
  'GOLD_HUNT_ACTIVATION_STEP6_7_MECHANISM_VALIDATION_REPORT.json';

export interface ActivationAuthority {
  decisionId: typeof ACTIVATION_DECISION.decisionId;
  decisionDate: typeof ACTIVATION_DECISION.decisionDate;
  record: { path: string; sha256: string; commit?: string };
  proposedSource?: { path: string; sha256: string };
  writer?: { path: string; sha256: string; commit: string };
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function projectLiveConditionRoles(proposed: any, activationAuthority: ActivationAuthority): any {
  return {
    schemaVersion: 1,
    status: 'LIVE',
    activationAuthority: clone(activationAuthority),
    conditions: (proposed.conditions as any[]).map((row) => ({
      conditionId: row.conditionId,
      runCount: row.runCount,
      corpusRef: row.corpusRef,
      corpusSha256: row.corpusSha256,
      mechanismOrObserverRef: row.mechanismOrObserverRef,
      version: row.version,
      role: row.role,
      criterionEvaluationRequired: row.criterionEvaluationRequired,
      wallLedgerRequired: row.wallLedgerRequired,
    })),
  };
}

export function projectLiveCorpusFreeze(proposed: any, activationAuthority: ActivationAuthority): any {
  return {
    schemaVersion: 1,
    status: 'LIVE',
    activationAuthority: clone(activationAuthority),
    directorApproved: true,
    conditions: (proposed.conditions as any[]).map((row) => ({
      conditionId: row.conditionId,
      corpusPath: row.corpusPath,
      sha256: row.sha256,
      poseCount: row.poseCount,
    })),
  };
}

export function projectLiveMechanismValidation(
  proposed: any,
  activationAuthority: ActivationAuthority,
  report: { path: string; sha256: string },
): any {
  return {
    schemaVersion: 1,
    status: 'LIVE',
    activationAuthority: clone(activationAuthority),
    directorApproved: true,
    conditions: (proposed.conditions as any[]).map((row) => ({
      conditionId: row.conditionId,
      providerId: row.providerId,
      providerVersion: row.providerVersion,
      councilValidation: {
        status: 'COUNCIL_VALIDATED',
        reportPath: report.path,
        reportSha256: report.sha256,
      },
      providerSourceHashes: (row.providerSourceHashes as any[]).map((source) => ({
        path: source.path,
        sha256: source.sha256,
      })),
      corpus: { ref: row.corpus.ref, sha256: row.corpus.sha256 },
    })),
  };
}

export function stableActivationJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableActivationJson).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableActivationJson(object[key])}`).join(',')}}`;
}
