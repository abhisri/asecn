/**
 * ThresholdOracle — context-aware threshold dispenser for IWNF routing
 * (VV.25 minimal implementation per `ECN_Clean_Academic_Look.txt` Module 4
 * line 226: "Threshold Oracle (TO): Stores contextual thresholds for
 * 'meaningful' change. Examples: If contradiction drop > 10% → allow.").
 *
 * Design intent (Module 4):
 *   - Contextual thresholds per domain / situation
 *   - Read by IWNF at decision time
 *   - Dynamic adaptation as system state evolves
 *
 * VV.25 minimal-spec behavior:
 *   - Static experiment-local defaults (NOT benchmark-specific).
 *   - getThresholds(context) currently returns constants regardless of
 *     context — context-aware adaptation deferred to future Class C.
 *   - tighten / loosen methods exist so calibration retunes during
 *     validation can be recorded as runtime changes.
 *   - snapshot() exposes a frozen read for tests/reports.
 *
 * Class C (missing original-design module, minimal scope). No Class B
 * exposure: thresholds are pure scalars, no problem ids / shape classes /
 * curriculum labels.
 */

// VV.33: import active-steering helpers + audit log to apply bounded
// context-aware threshold nudges. Import placed at the top of the
// type/value section for clarity.
import { computeThresholdNudges, defaultSteeringAuditLog } from './activeSteering';
// VV.36: MAL — observational parallel feed at every getThresholds call
// (not just when a nudge fires).
import { defaultMutationAuditLedger } from '../audit/mutationAuditLedger';

function clamp01(x: number): number {
  if (!Number.isFinite(x)) return 0;
  if (x > 1) return 1;
  if (x < 0) return 0;
  return x;
}

/**
 * Light context fed to the Oracle. All optional — Oracle returns sensible
 * defaults when fields are missing.
 */
export interface ThresholdContext {
  /** Routing differs by candidate kind (B.3 of VV25 mapping). */
  candidateKind?: 'program_expr' | 'pattern_derived' | 'schema_derived' | 'compression';
  /** Library maturity. Future: tighten as library grows. */
  librarySize?: number;
  /** System stability. Future: tighten when entropy is high. */
  contradictionEntropy?: number;
  /** Active goal lookup. Future: per-goal thresholds. */
  activeGoalId?: string;
  /**
   * VV.30 (Module 8 — Delta Comparator): optional behavioral-delta
   * summary observed for the candidate prior to the Oracle call.
   * PRESENT ONLY as future-Class-C affordance — `getThresholds()`
   * does NOT consume this field in VV.30 (per directive Phase 4:
   * "Threshold Oracle thresholds unless measurement wiring requires
   * adding fields"). The field exists so future calibration logic
   * can adjust thresholds based on observed delta without an
   * additional plumbing pass.
   */
  behavioralDelta?: import('../sandbox/deltaComparator').BehavioralDeltaSummary;
}

/**
 * Threshold values returned by the Oracle. Used by IWNF to route
 * scored candidates into {approve_direct, hold_fnaz, store_creh, hard_reject}.
 *
 * Interpretation (per `ECN_Clean_Academic_Look.txt` mutation pipeline
 * pseudocode lines 1758-1796 + Module 4 + Module 8):
 *
 *   novelty ≥ noveltyApproveThreshold AND impact ≥ impactApproveThreshold
 *     → approve_direct (or hold_fnaz default for Path-B)
 *
 *   novelty ≥ noveltyApproveThreshold AND impact < impactStoreFloor
 *     → store_creh (sub-impact rejection per design Module 8 line 480)
 *
 *   noveltyHoldFloor ≤ novelty < noveltyApproveThreshold
 *     → hold_fnaz (sub-novelty per design Module 8 line 479)
 *
 *   novelty < hardRejectNoveltyFloor AND impact < hardRejectImpactFloor
 *     → hard_reject (too weak to even store, design pipeline line 1793)
 */
export interface ThresholdValues {
  /** Above this, novelty stage clears (≥0..1). Design default: 0.7. Experiment default: 0.6 (conservative). */
  noveltyApproveThreshold: number;
  /** Between this and noveltyApproveThreshold → candidate for FNAZ hold. */
  noveltyHoldFloor: number;
  /** Below this, novelty is too weak to even FNAZ-admit. */
  hardRejectNoveltyFloor: number;

  /** Above this, impact stage clears. Design default: 0.5. Experiment default: 0.4. */
  impactApproveThreshold: number;
  /** Between this and impactApproveThreshold → CREH-store candidate. */
  impactStoreFloor: number;
  /** Below this, impact is too weak to even store in failure memory. */
  hardRejectImpactFloor: number;
}

export const DEFAULT_THRESHOLDS: ThresholdValues = {
  noveltyApproveThreshold: 0.6,
  noveltyHoldFloor: 0.3,
  hardRejectNoveltyFloor: 0.1,

  impactApproveThreshold: 0.4,
  impactStoreFloor: 0.2,
  hardRejectImpactFloor: 0.05,
};

export class ThresholdOracle {
  private thresholds: ThresholdValues;
  /** History of tighten/loosen events for the report. */
  private adjustmentLog: Array<{ at: number; reason: string; before: ThresholdValues; after: ThresholdValues }> = [];

  constructor(overrides: Partial<ThresholdValues> = {}) {
    this.thresholds = { ...DEFAULT_THRESHOLDS, ...overrides };
  }

  /**
   * Returns the threshold values that apply to the given context.
   *
   * VV.25 minimal: returns constants regardless of context.
   * VV.33 active steering: when `context` carries
   * `contradictionEntropy` AND/OR `behavioralDelta` AND/OR
   * `recentContradictionCount` (the last via the SteeringContext
   * adapter overload below), the Oracle applies bounded nudges per
   * `activeSteering.computeThresholdNudges`. All nudges are capped to
   * ±`THRESHOLD_NUDGE_CAP` (0.10) and recorded in the audit log.
   *
   * Backward-compat: if `context` is empty (no fields) OR contains
   * only the legacy candidateKind/librarySize/activeGoalId fields,
   * the Oracle returns constants bit-identical with pre-VV.33 behavior.
   */
  public getThresholds(context: ThresholdContext = {}): ThresholdValues {
    const base = { ...this.thresholds };

    // Fast-path: no contradiction/delta signal → return constants.
    if (
      context.contradictionEntropy === undefined &&
      context.behavioralDelta === undefined
    ) {
      // VV.36: append fast-path threshold_decision event (audit channel).
      defaultMutationAuditLedger.append({
        eventKind: 'threshold_decision',
        surface: 'threshold_oracle',
        decision: 'defaults',
        reason: 'no contradiction/delta signal in context',
        inputsSummary: {
          candidateKind: context.candidateKind,
          librarySize: context.librarySize,
          hasContradictionEntropy: false,
          hasBehavioralDelta: false,
        },
        outputsSummary: { thresholds: base, nudgesApplied: false },
        metrics: {
          noveltyApproveThreshold: base.noveltyApproveThreshold,
          noveltyHoldFloor: base.noveltyHoldFloor,
          impactApproveThreshold: base.impactApproveThreshold,
          impactStoreFloor: base.impactStoreFloor,
        },
        tags: ['nudge_neutral'],
      });
      return base;
    }

    // Use the activeSteering helper to compute bounded nudges.
    const nudges = computeThresholdNudges({
      contradictionEntropy: context.contradictionEntropy,
      lastBehavioralDelta: context.behavioralDelta,
    });

    // Apply nudges (with implicit clamp to [0,1]).
    const adjusted: ThresholdValues = {
      noveltyApproveThreshold: clamp01(base.noveltyApproveThreshold + nudges.noveltyApproveDelta),
      noveltyHoldFloor: clamp01(base.noveltyHoldFloor + nudges.noveltyHoldDelta),
      hardRejectNoveltyFloor: base.hardRejectNoveltyFloor,
      impactApproveThreshold: clamp01(base.impactApproveThreshold + nudges.impactApproveDelta),
      // Clamp impactStoreFloor not below hardRejectImpactFloor (safety:
      // store floor must remain >= hard reject floor).
      impactStoreFloor: Math.max(
        base.hardRejectImpactFloor,
        clamp01(base.impactStoreFloor + nudges.impactStoreDelta),
      ),
      hardRejectImpactFloor: base.hardRejectImpactFloor,
    };

    // Record steering decision if any nudge actually fired.
    const anyNudge =
      nudges.noveltyApproveDelta !== 0 ||
      nudges.noveltyHoldDelta !== 0 ||
      nudges.impactApproveDelta !== 0 ||
      nudges.impactStoreDelta !== 0;
    if (anyNudge) {
      defaultSteeringAuditLog.record({
        surface: 'threshold_oracle',
        metadataInputs: {
          contradictionEntropy: context.contradictionEntropy,
          lastBehavioralDelta: context.behavioralDelta,
        },
        decisionBefore: `n.approve=${base.noveltyApproveThreshold.toFixed(2)} n.hold=${base.noveltyHoldFloor.toFixed(2)} i.approve=${base.impactApproveThreshold.toFixed(2)} i.store=${base.impactStoreFloor.toFixed(2)}`,
        decisionAfter: `n.approve=${adjusted.noveltyApproveThreshold.toFixed(2)} n.hold=${adjusted.noveltyHoldFloor.toFixed(2)} i.approve=${adjusted.impactApproveThreshold.toFixed(2)} i.store=${adjusted.impactStoreFloor.toFixed(2)}`,
        reason: nudges.reasons.length > 0 ? nudges.reasons.join(' | ') : 'no rule fired (but nudge non-zero — shouldn\'t happen)',
      });
    }

    // VV.36: append threshold_decision event (audit channel; mirrors
    // the steering-audit-log entry but is captured even when nudges
    // are zero so downstream diagnostics can see all decisions).
    defaultMutationAuditLedger.append({
      eventKind: 'threshold_decision',
      surface: 'threshold_oracle',
      decision: anyNudge ? 'nudged' : 'defaults',
      reason: anyNudge
        ? nudges.reasons.join(' | ')
        : 'context had signal fields but no nudge rule triggered',
      inputsSummary: {
        candidateKind: context.candidateKind,
        librarySize: context.librarySize,
        contradictionEntropy: context.contradictionEntropy,
        hasBehavioralDelta: context.behavioralDelta !== undefined,
        deltaB: context.behavioralDelta?.deltaB,
        contradictionDelta: context.behavioralDelta?.contradictionDelta,
      },
      outputsSummary: {
        thresholds: adjusted,
        nudgesApplied: anyNudge,
        nudgeSummary: {
          noveltyApproveDelta: nudges.noveltyApproveDelta,
          noveltyHoldDelta: nudges.noveltyHoldDelta,
          impactApproveDelta: nudges.impactApproveDelta,
          impactStoreDelta: nudges.impactStoreDelta,
        },
      },
      metrics: {
        noveltyApproveThreshold: adjusted.noveltyApproveThreshold,
        noveltyHoldFloor: adjusted.noveltyHoldFloor,
        impactApproveThreshold: adjusted.impactApproveThreshold,
        impactStoreFloor: adjusted.impactStoreFloor,
      },
      tags: [anyNudge ? 'nudge_positive' : 'nudge_neutral'],
    });

    return adjusted;
  }

  /**
   * Tighten the approve thresholds by `delta` (stricter — fewer
   * candidates clear the gate). Used during validation retunes when
   * IWNF over-approves and EUCE is overshooting.
   */
  public tighten(delta: number = 0.05, reason: string = 'unspecified'): void {
    const before = { ...this.thresholds };
    this.thresholds = {
      ...this.thresholds,
      noveltyApproveThreshold: Math.min(1.0, this.thresholds.noveltyApproveThreshold + delta),
      impactApproveThreshold: Math.min(1.0, this.thresholds.impactApproveThreshold + delta),
    };
    this.adjustmentLog.push({ at: Date.now(), reason: `tighten +${delta}: ${reason}`, before, after: { ...this.thresholds } });
  }

  /**
   * Loosen the approve thresholds by `delta` (more permissive — more
   * candidates clear the gate). Used when IWNF under-approves and
   * pattern-derived promotions are starved.
   */
  public loosen(delta: number = 0.05, reason: string = 'unspecified'): void {
    const before = { ...this.thresholds };
    this.thresholds = {
      ...this.thresholds,
      noveltyApproveThreshold: Math.max(0.0, this.thresholds.noveltyApproveThreshold - delta),
      impactApproveThreshold: Math.max(0.0, this.thresholds.impactApproveThreshold - delta),
    };
    this.adjustmentLog.push({ at: Date.now(), reason: `loosen -${delta}: ${reason}`, before, after: { ...this.thresholds } });
  }

  /** Pure-read snapshot for tests / reports. */
  public snapshot(): Readonly<ThresholdValues> {
    return { ...this.thresholds };
  }

  /** Adjustment history for the eventual report. */
  public getAdjustmentLog(): ReadonlyArray<Readonly<{ at: number; reason: string; before: ThresholdValues; after: ThresholdValues }>> {
    return this.adjustmentLog.map(e => ({ ...e, before: { ...e.before }, after: { ...e.after } }));
  }
}
