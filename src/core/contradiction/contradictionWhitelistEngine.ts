/**
 * Contradiction Whitelist Engine (CWE) — Gap #2 minimal implementation
 * (VV.28 Phase 4).
 *
 * Design source: `ECN_Clean_Academic_Look.txt` Module 7 (lines 372-431)
 * + CWE pseudocode (lines 1363-1432). Filters / triages contradictions
 * by salience and recurrence; forwards only non-trivial / non-redundant
 * to MCP or CREH queue.
 *
 * Original 4-tier classification (Peripheral / Structural / Meta /
 * Redundant) is mapped onto the VV.28 directive Phase 4 routing
 * decision set:
 *
 *     forward_to_failureMemory   ← Structural / non-redundant + nontrivial salience
 *     ignore_as_redundant        ← Redundant (high recurrence, low severity)
 *     mark_for_observation       ← Peripheral (moderate salience)
 *     escalate_to_governance     ← Meta / high-impact (≥ESCALATE_THRESHOLD)
 *
 * **Strict scope (per VV.28 directive)**:
 *   - METADATA ONLY.
 *   - Must NOT suppress sound candidate promotion based on test-suite identity.
 *   - Must NOT become a relevance gate on legitimate solving.
 *   - All thresholds are scalar constants; no test-suite-specific reads.
 *
 * Class C (missing original-design module — Module 7).
 */

import type { ContradictionVector } from './contradictionVector';

/** Decision the CWE returns. Consumers (failureMemory, governance) read this. */
export type CweDecisionKind =
  | 'forward_to_failureMemory'
  | 'ignore_as_redundant'
  | 'mark_for_observation'
  | 'escalate_to_governance';

export interface CweDecision {
  kind: CweDecisionKind;
  /** Salience score (0..1, same scale as vector.impactScore). */
  salience: number;
  /** Human-readable reason for the decision. */
  reason: string;
}

export interface CweThresholds {
  /** Salience ≥ this → escalate_to_governance. */
  escalateThreshold: number;
  /** Salience ≥ this → forward_to_failureMemory (when not escalating). */
  forwardThreshold: number;
  /** Recurrence (vector.frequency) ≥ this AND severity < 0.5 → ignore_as_redundant. */
  redundancyFrequencyThreshold: number;
  /** Severity below this is considered "low" for the redundancy filter. */
  redundancyMaxSeverity: number;
}

/** Conservative defaults per VV28 mapping §D. */
export const DEFAULT_CWE_THRESHOLDS: CweThresholds = Object.freeze({
  escalateThreshold: 0.75,
  forwardThreshold: 0.30,
  redundancyFrequencyThreshold: 5,
  redundancyMaxSeverity: 0.5,
});

export class ContradictionWhitelistEngine {
  private thresholds: CweThresholds;
  /**
   * Per-signature counter of recent decisions (for downstream telemetry).
   * NOT used as a routing input — routing reads `vector.frequency` which is
   * already computed by the vector builder before CWE sees it.
   */
  private decisionsBySignature: Map<string, number> = new Map();

  constructor(overrides: Partial<CweThresholds> = {}) {
    this.thresholds = { ...DEFAULT_CWE_THRESHOLDS, ...overrides };
  }

  /**
   * Evaluate a contradiction vector against CWE salience policy.
   * Pure metadata; no side effects on the vector or downstream state
   * beyond the internal `decisionsBySignature` counter.
   *
   * Order is load-bearing:
   *   1. Escalation: high salience → escalate_to_governance (overrides redundancy).
   *   2. Redundancy filter: high frequency + low severity → ignore_as_redundant.
   *   3. Forward: nontrivial salience → forward_to_failureMemory.
   *   4. Else: mark_for_observation (low salience).
   */
  public evaluate(vector: ContradictionVector): CweDecision {
    const salience = vector.impactScore;

    // (1) Escalate on high impact regardless of recurrence.
    if (salience >= this.thresholds.escalateThreshold) {
      this.bump(vector);
      return {
        kind: 'escalate_to_governance',
        salience,
        reason: `salience ${salience.toFixed(2)} ≥ escalate threshold ${this.thresholds.escalateThreshold} (high-impact contradiction)`,
      };
    }

    // (2) Redundancy filter.
    if (
      vector.frequency >= this.thresholds.redundancyFrequencyThreshold &&
      vector.severity < this.thresholds.redundancyMaxSeverity
    ) {
      this.bump(vector);
      return {
        kind: 'ignore_as_redundant',
        salience,
        reason: `redundant: frequency ${vector.frequency} ≥ ${this.thresholds.redundancyFrequencyThreshold} AND severity ${vector.severity.toFixed(2)} < ${this.thresholds.redundancyMaxSeverity}`,
      };
    }

    // (3) Forward on nontrivial salience.
    if (salience >= this.thresholds.forwardThreshold) {
      this.bump(vector);
      return {
        kind: 'forward_to_failureMemory',
        salience,
        reason: `salience ${salience.toFixed(2)} ≥ forward threshold ${this.thresholds.forwardThreshold} (nontrivial; route to failureMemory)`,
      };
    }

    // (4) Default: mark_for_observation.
    this.bump(vector);
    return {
      kind: 'mark_for_observation',
      salience,
      reason: `salience ${salience.toFixed(2)} below forward threshold ${this.thresholds.forwardThreshold}; log for observation only`,
    };
  }

  /** Snapshot of current thresholds (for tests / report). */
  public getThresholds(): Readonly<CweThresholds> {
    return { ...this.thresholds };
  }

  /** Telemetry surface: how often has each signature been evaluated. */
  public getDecisionCounts(): ReadonlyMap<string, number> {
    return new Map(this.decisionsBySignature);
  }

  /** Reset (test helper). */
  public reset(): void {
    this.decisionsBySignature.clear();
  }

  private bump(vector: ContradictionVector): void {
    const key = `${vector.type}|${vector.candidateId}|${vector.source}`;
    this.decisionsBySignature.set(key, (this.decisionsBySignature.get(key) ?? 0) + 1);
  }
}
