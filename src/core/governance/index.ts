/**
 * Barrel export for domain-agnostic ECN Universal Core governance modules.
 * ZERO domain imports.
 *
 * Integration status:
 *   - ALWAYS ACTIVE AT ENGINE ENTRYPOINTS:
 *       `oracleGuard` (`assertNoOracleLeak` on solveCold, solveWithLearning,
 *       trainFoundation, trainStructuralRule, admitSchematicRule, observeContradictionFeedback).
 *   - INTEGRATED INTO `UniversalECN` (opt-in flags, default OFF for disabled-behavior parity):
 *       `admissionPolicy` (`enableGovernedAdmission` covering all 6 rule/brick insertion sites,
 *       separating verification scope, retained-dormant storage, and active search participation),
 *       `costLedger` (`enableCostLedger` with zero nested double-counting and explicit null counts).
 *   - EVALUATOR-SIDE GOVERNANCE UTILITIES (never imported by learner modules):
 *       `scorerToken` (OI-116 unforgeable WeakMap token + typed incomplete outcomes),
 *       `duplicateAudit` (read-only exact & alpha-renamed overlap reporting),
 *       `promotionGate` (retention-aware standalone probation gate).
 */

export { getForbiddenOracleKeys, OracleLeakError, assertNoOracleLeak } from './oracleGuard';
export {
  VerificationScope,
  ArtifactLifecycleState,
  ArtifactKind,
  AdmissionRecord,
  GovernedAdmissionOptions,
  AdmissionPolicyError,
  normalizeAdmissionOptions,
  decideArtifactPlacement,
} from './admissionPolicy';
export {
  ScorerToken,
  HeldOutOutcome,
  HeldOutRecord,
  HeldOutRecordInput,
  ScorerMissingCounts,
  ArmSummary,
  HeldOutSummary,
  ScorerTokenError,
  issueScorerToken,
  isValidScorerToken,
  recordHeldOutResult,
  sealHeldOutRun,
  getHeldOutSummary,
} from './scorerToken';
export {
  CostPhase,
  CostEntry,
  MissingCounterSummary,
  CostTotals,
  CostLedgerError,
  CostLedger,
} from './costLedger';
export {
  PromotionPolicy,
  QuarantinedCandidate,
  PromotionGateError,
  brickSignature,
  PromotionGate,
} from './promotionGate';
export {
  OverlapMatchKind,
  OverlapFinding,
  IncompleteOverlapCheck,
  OverlapAuditOptions,
  OverlapAuditReport,
  StructuralEquivalenceStatus,
  exactProblemSignature,
  alphaOrderedProblemSignature,
  alphaUnorderedProblemSignature,
  auditProblemOverlap,
  countDuplicatePremises,
  checkRuleStructuralEquivalence,
} from './duplicateAudit';
