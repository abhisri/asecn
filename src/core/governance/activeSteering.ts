/**
 * Active Contradiction-Driven Steering (VV.33).
 *
 * Lets structured governance metadata influence STRATEGY SELECTION /
 * ROUTING decisions without ever influencing logical entailment.
 *
 * Design lineage:
 *   - `ECN_Clean_Academic_Look.txt` Module 4 (Threshold Oracle line 226:
 *     "Examples: If contradiction drop > 10% → allow.") and Module 5
 *     (MLE strategy orchestration).
 *   - `ECN_DESIGN_VS_IMPLEMENTATION_GAP.md` Gap #11 (MLE registry
 *     progression beyond the VV.25 minimal-spec).
 *   - VV.28 contradiction-vector chain (Gap #10 + Gap #2 + Gap #23)
 *     provides the metadata producers.
 *   - VV.30 sandbox/delta layer provides BehavioralDelta metadata.
 *
 * Strict scope (per VV.33 directive §"Forbidden steering"):
 *   - Steering NEVER derives facts.
 *   - Steering NEVER accepts conclusions.
 *   - Steering NEVER bypasses or skips Z3 / verifier.
 *   - Steering NEVER uses goal-substructure filters.
 *   - Steering NEVER uses output-shape pruning.
 *   - Steering NEVER branches on problem-source identifiers, seeds,
 *     shape-family classifiers, validity-flag metadata, or
 *     staged-suite labels.
 *   - Steering NEVER replicates phase-prefix or checkpoint-prefix
 *     behavior carried by earlier non-doctrine-clean attempts.
 *
 * Allowed steering surfaces in v0:
 *   - MLE StrategyRegistry ranking (see `selectNextStrategyWithSteering`
 *     in `mleSelector.ts`).
 *   - Threshold Oracle context-aware threshold nudges (bounded ±0.10
 *     in `thresholdOracle.getThresholds`).
 *   - IWNF applyRouting one-direction escalate-only lattice via RSG
 *     hint (in `noveltyFilter.applyRouting`).
 *
 * The orchestrator + audit log in this file is consumed by all three
 * surfaces. Audit decisions are recorded but NOT persisted; the log
 * is in-memory and accessible to tests/reports via `getDecisions()`.
 *
 * Class C (active-steering completion) + Class A wiring. No Class B
 * exposure verified by the doctrine-grep regression test.
 */

import type { BehavioralDeltaSummary } from '../sandbox/deltaComparator';
import type { ResolutionStrategyKind } from '../contradiction/resolutionStrategyGenerator';

// =============================================================================
// SAFETY INVARIANT CONSTANTS
// =============================================================================

/**
 * Per directive §"Strict scope" + mapping §E INV-10: Threshold Oracle
 * nudges are bounded to ±0.10 from the configured defaults. The Oracle
 * adjustment helper enforces this cap.
 */
export const THRESHOLD_NUDGE_CAP = 0.10;

/**
 * Per mapping §E INV-9: IWNF routing is escalate-only. The routing
 * lattice ordering used to enforce one-direction safety:
 *   approve_direct (0) → hold_fnaz (1) → store_creh (2) → hard_reject (3)
 * Higher number = more conservative. Steering may move UP only.
 */
export const IWNF_ROUTING_LATTICE: Readonly<Record<
  'approve_direct' | 'hold_fnaz' | 'store_creh' | 'hard_reject',
  number
>> = Object.freeze({
  approve_direct: 0,
  hold_fnaz: 1,
  store_creh: 2,
  hard_reject: 3,
});

/**
 * Threshold above which contradiction signal is considered "high".
 * Used by Threshold Oracle's tighten-when-unstable rule. Conservative
 * default; chosen below the existing pressureRegulator's
 * `getContradictionEntropy()` typical range (0..1).
 */
export const HIGH_CONTRADICTION_ENTROPY_THRESHOLD = 0.70;

/**
 * Below this, contradictionDelta is treated as "negative signal"
 * for Threshold Oracle tightening.
 */
export const NEGATIVE_CONTRADICTION_DELTA_THRESHOLD = -0.30;

/**
 * Above this, deltaB is treated as "high overall quality" signal.
 * Used by Threshold Oracle's loosen-when-positive rule.
 */
export const HIGH_DELTAB_THRESHOLD = 0.70;

// =============================================================================
// STEERING CONTEXT
// =============================================================================

/**
 * Snapshot of governance metadata available at a steering decision point.
 * Constructed at the discoveryLoop call site by aggregating
 * failureMemory summaries + pressureRegulator state + latest sandbox
 * delta. Passed by value to keep the steering layer pure.
 */
export interface SteeringContext {
  /** From `pressureRegulator.getContradictionEntropy()`. */
  readonly contradictionEntropy?: number;
  /** From failureMemory summaries (tag-prefix aggregations). */
  readonly recentContradictionCount?: number;
  readonly recentContradictionTypes?: ReadonlyArray<string>;
  readonly recentRsgKinds?: ReadonlyArray<string>;
  readonly recentCweKinds?: ReadonlyArray<string>;
  /** From the most recent sandbox run (or graduated FNAZ entry). */
  readonly lastBehavioralDelta?: BehavioralDeltaSummary;
  /** Optional immediate RSG hint when the steering call is per-candidate. */
  readonly rsgHint?: ResolutionStrategyKind;
  /** Round counter at decision time (audit only). */
  readonly currentRound?: number;
}

// =============================================================================
// AUDIT LOG
// =============================================================================

/**
 * One steering decision record per directive Phase 2.
 *
 * Every active steering decision MUST produce one of these and append
 * it to the in-memory log. The audit channel is the entire compliance
 * surface for the "no hidden steering / no silent priority changes"
 * rule.
 */
export interface SteeringDecision {
  surface: 'mle_ranking' | 'threshold_oracle' | 'iwnf_routing';
  metadataInputs: Readonly<{
    contradictionEntropy?: number;
    recentContradictionCount?: number;
    recentContradictionTypes?: ReadonlyArray<string>;
    recentRsgKinds?: ReadonlyArray<string>;
    recentCweKinds?: ReadonlyArray<string>;
    lastBehavioralDelta?: BehavioralDeltaSummary;
    rsgHint?: ResolutionStrategyKind;
  }>;
  /** Pre-steering result string (e.g., "SYNTHESIS p=20"). */
  decisionBefore: string;
  /** Post-steering result string. May equal `decisionBefore` if no nudge fired. */
  decisionAfter: string;
  /** Human-readable why. */
  reason: string;
  /** Round counter at decision time, or undefined if the caller did not supply one. */
  recordedAt?: number;
}

/**
 * In-memory audit log. Not persisted (per directive Phase 2: "can be
 * an audit log, not persistence"). Multiple instances may co-exist
 * (one global default + per-test instances for unit testing).
 */
export class ActiveSteeringAuditLog {
  private decisions: SteeringDecision[] = [];

  public record(decision: SteeringDecision): void {
    this.decisions.push({
      ...decision,
      metadataInputs: { ...decision.metadataInputs },
    });
  }

  public getDecisions(): ReadonlyArray<Readonly<SteeringDecision>> {
    return this.decisions.map(d => ({
      ...d,
      metadataInputs: { ...d.metadataInputs },
    }));
  }

  public bySurface(
    surface: SteeringDecision['surface'],
  ): ReadonlyArray<Readonly<SteeringDecision>> {
    return this.getDecisions().filter(d => d.surface === surface);
  }

  public count(): number {
    return this.decisions.length;
  }

  public clear(): void {
    this.decisions = [];
  }
}

/**
 * Default in-memory audit log used by all three steering surfaces
 * when no caller-supplied log is provided. Tests should clear it
 * between runs via `defaultSteeringAuditLog.clear()`.
 */
export const defaultSteeringAuditLog = new ActiveSteeringAuditLog();

// =============================================================================
// SAFETY HELPERS
// =============================================================================

/**
 * Enforce the IWNF routing one-direction lattice: steering may move
 * a candidate UP (toward more conservative) but NEVER DOWN. Returns
 * the more-conservative of the two routes.
 *
 * Used by `noveltyFilter.applyRouting` when an RSG hint is present.
 */
export function escalateRouting(
  base: keyof typeof IWNF_ROUTING_LATTICE,
  proposed: keyof typeof IWNF_ROUTING_LATTICE,
): keyof typeof IWNF_ROUTING_LATTICE {
  return IWNF_ROUTING_LATTICE[proposed] > IWNF_ROUTING_LATTICE[base]
    ? proposed
    : base;
}

/**
 * Map an RSG strategy kind to the routing tier it suggests when
 * applied as an IWNF hint. Returns undefined for advisory-only kinds
 * (observe / retry_later / local_rewrite_candidate).
 *
 * Per directive §"Allowed steering" + mapping §A.4:
 *   - RSG=quarantine                → suggest hold_fnaz
 *   - RSG=reject                    → suggest store_creh
 *   - RSG=global_policy_review      → suggest hard_reject
 *   - Other (observe/retry_later/local_rewrite_candidate) → no hint
 *
 * Returning `store_creh` (rather than `hard_reject`) for RSG=reject is
 * deliberately one step less conservative than full hard-reject: the
 * RSG generator distinguishes those two via `global_policy_review`,
 * which carries the strongest "reject" semantics (CIS impact >=
 * globalReview threshold).
 */
export function rsgKindToRoutingHint(
  kind: ResolutionStrategyKind,
): keyof typeof IWNF_ROUTING_LATTICE | undefined {
  switch (kind) {
    case 'quarantine':
      return 'hold_fnaz';
    case 'reject':
      return 'store_creh';
    case 'global_policy_review':
      return 'hard_reject';
    case 'observe':
    case 'retry_later':
    case 'local_rewrite_candidate':
      return undefined; // advisory only
    default:
      return undefined;
  }
}

/**
 * Bound a threshold-adjustment delta to `±THRESHOLD_NUDGE_CAP`. Used by
 * `thresholdOracle.getThresholds` when applying steering nudges.
 * Caps any incoming raw delta into the safe range, preserving
 * INV-10 from the VV33 mapping.
 */
export function boundThresholdNudge(rawDelta: number): number {
  if (!Number.isFinite(rawDelta)) return 0;
  if (rawDelta > THRESHOLD_NUDGE_CAP) return THRESHOLD_NUDGE_CAP;
  if (rawDelta < -THRESHOLD_NUDGE_CAP) return -THRESHOLD_NUDGE_CAP;
  return rawDelta;
}

// =============================================================================
// THRESHOLD NUDGE COMPUTATION
// =============================================================================

/**
 * Compute the per-threshold nudges given a steering context.
 *
 * Rules (in order; first match per dimension wins; nudges are additive
 * within a dimension):
 *
 *   - High contradictionEntropy (>= 0.70) AND negative
 *     contradictionDelta (<= -0.30) → tighten noveltyApproveThreshold
 *     +0.05 AND impactApproveThreshold +0.05. "Be more conservative
 *     when the system is unstable AND the recent sandbox run shows
 *     contradiction pressure."
 *
 *   - High deltaB (>= 0.70) → loosen impactStoreFloor -0.05. "Admit
 *     more borderline candidates to CREH-store when the recent
 *     sandbox run shows high overall quality." Bounded by
 *     hardRejectImpactFloor (cannot go below that).
 *
 *   - High recentContradictionCount (>= 5) → tighten
 *     noveltyHoldFloor +0.05. "When the rejection log is full of
 *     recent contradictions, demand higher novelty floor."
 *
 * All nudges are CAPPED to `±THRESHOLD_NUDGE_CAP` (i.e. ±0.10) via
 * `boundThresholdNudge`. If no context fields are present, all nudges
 * are 0 (backward-compat).
 *
 * Returns a structured nudge record. Callers apply nudges to the
 * threshold values themselves.
 */
export interface ThresholdNudges {
  noveltyApproveDelta: number;
  noveltyHoldDelta: number;
  impactApproveDelta: number;
  impactStoreDelta: number;
  reasons: ReadonlyArray<string>;
}

export function computeThresholdNudges(
  context: SteeringContext,
): ThresholdNudges {
  let noveltyApproveDelta = 0;
  let noveltyHoldDelta = 0;
  let impactApproveDelta = 0;
  let impactStoreDelta = 0;
  const reasons: string[] = [];

  // (1) High contradiction pressure + negative recent delta → tighten approves.
  if (
    context.contradictionEntropy !== undefined &&
    context.contradictionEntropy >= HIGH_CONTRADICTION_ENTROPY_THRESHOLD &&
    context.lastBehavioralDelta !== undefined &&
    context.lastBehavioralDelta.contradictionDelta <=
      NEGATIVE_CONTRADICTION_DELTA_THRESHOLD
  ) {
    noveltyApproveDelta += 0.05;
    impactApproveDelta += 0.05;
    reasons.push(
      `high contradictionEntropy=${context.contradictionEntropy.toFixed(2)} + negative contradictionDelta=${context.lastBehavioralDelta.contradictionDelta.toFixed(2)} → tighten approves +0.05`,
    );
  }

  // (2) High overall deltaB → loosen impactStoreFloor.
  if (
    context.lastBehavioralDelta !== undefined &&
    context.lastBehavioralDelta.deltaB >= HIGH_DELTAB_THRESHOLD
  ) {
    impactStoreDelta -= 0.05;
    reasons.push(
      `high deltaB=${context.lastBehavioralDelta.deltaB.toFixed(2)} → loosen impactStoreFloor -0.05`,
    );
  }

  // (3) High recent contradiction count → tighten novelty hold floor.
  if (
    context.recentContradictionCount !== undefined &&
    context.recentContradictionCount >= 5
  ) {
    noveltyHoldDelta += 0.05;
    reasons.push(
      `recentContradictionCount=${context.recentContradictionCount} >= 5 → tighten noveltyHoldFloor +0.05`,
    );
  }

  // Apply bounded-nudge cap to each dimension.
  noveltyApproveDelta = boundThresholdNudge(noveltyApproveDelta);
  noveltyHoldDelta = boundThresholdNudge(noveltyHoldDelta);
  impactApproveDelta = boundThresholdNudge(impactApproveDelta);
  impactStoreDelta = boundThresholdNudge(impactStoreDelta);

  return {
    noveltyApproveDelta,
    noveltyHoldDelta,
    impactApproveDelta,
    impactStoreDelta,
    reasons,
  };
}
