/**
 * Resolution Strategy Generator (RSG) — Gap #23 sub-feature
 * (VV.28 Phase 5).
 *
 * Design source: `ECN_DESIGN_VS_IMPLEMENTATION_GAP.md` Gap #23
 * (line 178-183): "For each contradiction proposes possible rewrites,
 * marks goal-safe or goal-violating, suggests scope of mutation
 * (local/global)."
 *
 * Original 8-strategy design table (Axiom Reprioritization / Goal
 * Arbitration / Symbolic Refactor / Evidence Injection / Temporal
 * Rollback / Domain Isolation / Meta-Policy Override / Simulation
 * Probe) is mapped onto the VV.28 directive Phase 5 minimal set of
 * 6 strategy kinds:
 *
 *     observe                   ← Simulation Probe (low CIS)
 *     quarantine                ← Domain Isolation (arity/verifier mismatch)
 *     reject                    ← (no direct design analogue — new)
 *     retry_later               ← Temporal Rollback
 *     local_rewrite_candidate   ← Symbolic Refactor (scope=local)
 *     global_policy_review      ← Meta-Policy Override
 *
 * **Strict scope (per VV.28 directive)**:
 *   - METADATA ONLY.
 *   - No rewrites performed.
 *   - No technique mutation.
 *   - No solver-behavior change.
 *
 * Class C (Gap #23 sub-feature). Class A wiring at consumers.
 */

import type {
  ContradictionVector,
  ContradictionScope,
  GoalSafetyTriValue,
} from './contradictionVector';

/** The 6 strategy kinds per VV.28 directive Phase 5. */
export type ResolutionStrategyKind =
  | 'observe'
  | 'quarantine'
  | 'reject'
  | 'retry_later'
  | 'local_rewrite_candidate'
  | 'global_policy_review';

export interface RsgDecision {
  strategyKind: ResolutionStrategyKind;
  scope: ContradictionScope;
  goalSafe: GoalSafetyTriValue;
  /** Human-readable reason for the chosen strategy. */
  reason: string;
}

export interface RsgThresholds {
  /** Vector.impactScore ≥ this → global_policy_review. */
  globalReviewThreshold: number;
  /**
   * Vector.frequency ≥ this AND severity below `lowSeverityCutoff` → observe.
   * Otherwise frequency feeds the redundancy heuristic.
   */
  observeRedundancyThreshold: number;
  /** Below this severity, frequent-but-mild contradictions go to observe. */
  observeLowSeverityCutoff: number;
  /** structuralDepth ≥ this AND type=semantic_incompatibility → local_rewrite_candidate. */
  rewriteDepthThreshold: number;
}

/** Conservative defaults per VV28 mapping §E. */
export const DEFAULT_RSG_THRESHOLDS: RsgThresholds = Object.freeze({
  globalReviewThreshold: 0.75,
  observeRedundancyThreshold: 3,
  observeLowSeverityCutoff: 0.35,
  rewriteDepthThreshold: 3,
});

export class ResolutionStrategyGenerator {
  private thresholds: RsgThresholds;

  constructor(overrides: Partial<RsgThresholds> = {}) {
    this.thresholds = { ...DEFAULT_RSG_THRESHOLDS, ...overrides };
  }

  /**
   * Propose a strategy for a contradiction vector. Metadata only.
   *
   * Decision order (load-bearing; first match wins):
   *
   *   1. impactScore ≥ globalReviewThreshold → global_policy_review (scope=global, goalSafe=false)
   *   2. type=direct_negation_conflict + high severity → reject (scope=local, goalSafe=true — the rejection itself is goal-safe)
   *   3. type=arity_or_type_mismatch OR type=verifier_mismatch → quarantine (scope=local, goalSafe=unknown)
   *   4. type=scope_violation + frequency LOW → retry_later (scope=local, goalSafe=unknown)
   *   5. type=semantic_incompatibility + structuralDepth ≥ threshold → local_rewrite_candidate (scope=local, goalSafe=unknown)
   *   6. type=redundant_or_duplicate OR (frequency ≥ observeRedundancyThreshold AND severity low) → observe (scope=local, goalSafe=true)
   *   7. Default → observe (scope=local, goalSafe=unknown)
   *
   * **Per directive Phase 5**: outputs are metadata only. No rewrites
   * happen. The `local_rewrite_candidate` label is a SUGGESTION to a
   * downstream consumer (which does not exist yet in this spike).
   */
  public propose(vector: ContradictionVector): RsgDecision {
    // (1) Global escalation: high impact → review (overrides everything).
    if (vector.impactScore >= this.thresholds.globalReviewThreshold) {
      return {
        strategyKind: 'global_policy_review',
        scope: 'global',
        goalSafe: 'false',
        reason: `impactScore ${vector.impactScore.toFixed(2)} ≥ globalReview threshold ${this.thresholds.globalReviewThreshold}`,
      };
    }

    // (2) Direct negation with high severity → reject (the contradiction
    // itself is unambiguous; rejecting the candidate is goal-safe).
    if (vector.type === 'direct_negation_conflict' && vector.severity >= 0.7) {
      return {
        strategyKind: 'reject',
        scope: 'local',
        goalSafe: 'true',
        reason: `direct negation with severity ${vector.severity.toFixed(2)} ≥ 0.7 — reject candidate`,
      };
    }

    // (3) Arity / verifier mismatch → quarantine (hold for shadow eval).
    if (vector.type === 'arity_or_type_mismatch' || vector.type === 'verifier_mismatch') {
      return {
        strategyKind: 'quarantine',
        scope: 'local',
        goalSafe: 'unknown',
        reason: `${vector.type} — defer to quarantine for shadow evaluation`,
      };
    }

    // (4) Scope violation with low frequency → retry_later (state may evolve).
    if (vector.type === 'scope_violation' && vector.frequency < this.thresholds.observeRedundancyThreshold) {
      return {
        strategyKind: 'retry_later',
        scope: 'local',
        goalSafe: 'unknown',
        reason: `scope_violation, frequency ${vector.frequency} < observeRedundancy ${this.thresholds.observeRedundancyThreshold} — may resolve as derivation state evolves`,
      };
    }

    // (5) Deep semantic incompatibility → local rewrite candidate.
    if (
      vector.type === 'semantic_incompatibility' &&
      vector.structuralDepth >= this.thresholds.rewriteDepthThreshold
    ) {
      return {
        strategyKind: 'local_rewrite_candidate',
        scope: 'local',
        goalSafe: 'unknown',
        reason: `semantic_incompatibility, depth ${vector.structuralDepth} ≥ rewriteDepth ${this.thresholds.rewriteDepthThreshold} — suggest local rewrite (no rewrite performed)`,
      };
    }

    // (6) Redundant or mild-frequent → observe.
    if (
      vector.type === 'redundant_or_duplicate' ||
      (vector.frequency >= this.thresholds.observeRedundancyThreshold && vector.severity < this.thresholds.observeLowSeverityCutoff)
    ) {
      return {
        strategyKind: 'observe',
        scope: 'local',
        goalSafe: 'true',
        reason: vector.type === 'redundant_or_duplicate'
          ? 'redundant_or_duplicate — observe only'
          : `frequency ${vector.frequency} ≥ ${this.thresholds.observeRedundancyThreshold} + low severity ${vector.severity.toFixed(2)} — observe only`,
      };
    }

    // (7) Default fallback.
    return {
      strategyKind: 'observe',
      scope: 'local',
      goalSafe: 'unknown',
      reason: `default observe (type=${vector.type}, severity=${vector.severity.toFixed(2)}, depth=${vector.structuralDepth})`,
    };
  }

  public getThresholds(): Readonly<RsgThresholds> {
    return { ...this.thresholds };
  }
}
