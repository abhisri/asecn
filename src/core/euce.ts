/**
 * EUCE — Efficient Utility Criterion Engine (New Architecture)
 *
 * Quality gate for candidate technique promotion in the discovery loop.
 * Evaluates already-valid candidates across independently measured fitness
 * dimensions. Validity/admissibility is an upstream invariant; EUCE cannot
 * turn an invalid candidate into a valid one.
 *
 * Ported from legacy core/euce.ts but adapted to work with the new
 * discovery loop types (no ProofTrace dependency, no GoalSpec dependency).
 *
 * DESIGN:
 *   goalFit        → generalization pass rate (proxy for goal achievement)
 *   consistency     → contradiction pressure (low = consistent)
 *   stability       → an independent stability measurement, when available
 *   novelty         → IWNF impact score
 *   cost            → enumeration steps + time
 *   verifier        → VerificationService confidence
 *
 * The exploration tail (15% random keep for rejected candidates) prevents
 * premature convergence and is the correct escape valve for an evolutionary
 * system that's still actively learning (see L-ECN-009).
 */

// =============================================================================
// TYPES
// =============================================================================

/** Input for EUCE evaluation — maps discovery loop context to scoring dimensions */
export interface EuceEvalInput {
  /** Generalization pass rate (0..1) — proxy for goal fit */
  generalizationScore: number;

  /** Verifier confidence from VerificationService (0..1) */
  verifierConfidence: number;

  /** Contradiction entropy from SPR (0..1, low = stable), or null if unmeasured */
  contradictionEntropy: number | null;

  /**
   * IWNF impact score (0..1, how much this candidate changes behavior).
   * `0` is a measured zero. `null` means no novelty measurement exists.
   */
  noveltyImpact: number | null;

  /**
   * Independent stability/repeatability score. Generalization is deliberately
   * not reused here: doing so double-counted one signal under two labels.
   */
  stabilityScore?: number | null;

  /** Cost metrics from enumeration */
  cost: {
    enumerationSteps: number | null;
    timeMs: number | null;
  };

  /**
   * Retained for source compatibility only. Library size is not evidence that
   * an otherwise identical candidate is more stable.
   */
  librarySize?: number;
}

/** Result of EUCE evaluation */
export interface EuceEvalResult {
  /** Composite score 0..1 */
  score: number;

  /** Whether the candidate passes the quality gate */
  allow: boolean;

  /** Whether this candidate was rescued by the exploration tail */
  explorationRescue: boolean;

  /** Breakdown of dimension scores for logging */
  dimensions: {
    goalFit: number;
    consistency: number | null;
    stability: number | null;
    novelty: number | null;
    cost: number | null;
    verifier: number;
  };

  /** Dimensions recorded as absent; they never transfer weight to measured dimensions. */
  unmeasuredDimensions: string[];

  /** Fraction of configured scoring weight backed by an actual measurement. */
  measurementCoverage: number;

  /** Human-readable reasons for the decision */
  reasons: string[];
}

/** EUCE configuration — weights, thresholds, limits */
export interface EuceConfig {
  // Dimension weights (must sum to 1.0)
  wGoalFit: number;
  wConsistency: number;
  wStability: number;
  wNovelty: number;
  wCost: number;
  wVerifier: number;

  // Promotion threshold (candidate must score above this)
  promotionThreshold: number;

  // Cost normalization limits
  maxEnumerationSteps: number;
  maxTimeMs: number;

  // Exploration tail
  explorationTailEnabled: boolean;
  explorationRatio: number; // fraction of rejected candidates to rescue
}

// =============================================================================
// DEFAULTS
// =============================================================================

const DEFAULT_EUCE_CONFIG: EuceConfig = {
  // Weights from legacy EUCE — carefully tuned, don't change lightly
  wGoalFit: 0.28,
  wConsistency: 0.18,
  wStability: 0.18,
  wNovelty: 0.14,
  wCost: 0.10,
  wVerifier: 0.12,

  // Single threshold for technique promotion (legacy had per-artifact-type
  // thresholds, but in the new loop we only evaluate technique candidates)
  promotionThreshold: 0.50,

  // Cost limits — aligned with discovery loop's typical runtime
  maxEnumerationSteps: 256,
  maxTimeMs: 1000,

  // Exploration tail — 15% random rescue (from legacy filterByEUCE)
  explorationTailEnabled: true,
  explorationRatio: 0.15,
};

// =============================================================================
// EUCE ENGINE
// =============================================================================

export class EUCEngine {
  private config: EuceConfig;
  private rngNext: () => number;

  /**
   * Stage 1.1 (OI-ECN-067, 2026-04-18): accepts an optional `rngNext` closure
   * for the exploration-rescue dice roll (previously raw Math.random). When
   * provided, exploration-rescue becomes reproducible under a seeded RNG.
   * When omitted, falls back to Math.random for backward compatibility.
   */
  constructor(cfg: Partial<EuceConfig> = {}, rngNext?: () => number) {
    this.config = { ...DEFAULT_EUCE_CONFIG, ...cfg };
    this.rngNext = rngNext ?? Math.random;
  }

  /**
   * Evaluate a single candidate technique against the EUCE quality gate.
   *
   * Called between generalization testing and promoteCandidate() in the
   * discovery loop. The candidate has already passed:
   *   - Anti-cheat guard
   *   - SPR throttle
   *   - GGMV gate (or exploration tail)
   *   - Verification
   *   - Generalization testing
   *
   * EUCE adds a holistic quality check that weighs ALL dimensions together.
   */
  evaluate(input: EuceEvalInput): EuceEvalResult {
    const C = this.config;
    const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

    // ── Dimension scoring ────────────────────────────────────────

    // goalFit: generalization score IS the goal fit proxy.
    // High generalization = the candidate works across diverse inputs = goal-aligned.
    const goalFit = clamp01(input.generalizationScore);

    // consistency: inverse of contradiction entropy.
    // Low entropy = system is consistent = safe to add more.
    // High entropy = system is unstable = be cautious about adding.
    const consistency = input.contradictionEntropy === null
      ? null
      : 1.0 - clamp01(input.contradictionEntropy);

    // stability is independent evidence or it is absent. Library size is not
    // a substitute for candidate-level repeatability.
    const stability = input.stabilityScore === undefined || input.stabilityScore === null
      ? null
      : clamp01(input.stabilityScore);

    // A measured zero stays zero; absence is represented by null and excluded.
    const novelty = input.noveltyImpact === null ? null : clamp01(input.noveltyImpact);

    // cost: penalize expensive enumeration. Blend steps and time.
    const costParts: number[] = [];
    if (input.cost.enumerationSteps !== null) {
      costParts.push(input.cost.enumerationSteps / C.maxEnumerationSteps);
    }
    if (input.cost.timeMs !== null) {
      costParts.push(input.cost.timeMs / C.maxTimeMs);
    }
    const cost = costParts.length === 0
      ? null
      : 1.0 - Math.min(1.0, costParts.reduce((a, b) => a + b, 0) / costParts.length);

    // verifier: direct pass-through of VerificationService confidence.
    const verifier = clamp01(input.verifierConfidence);

    // ── Weighted composite ───────────────────────────────────────
    const measured: Array<{ name: string; weight: number; value: number }> = [
      { name: 'goalFit', weight: C.wGoalFit, value: goalFit },
      { name: 'verifier', weight: C.wVerifier, value: verifier },
    ];
    const unmeasuredDimensions: string[] = [];
    const addMeasured = (name: string, weight: number, value: number | null): void => {
      if (value === null) unmeasuredDimensions.push(name);
      else measured.push({ name, weight, value });
    };
    addMeasured('consistency', C.wConsistency, consistency);
    addMeasured('stability', C.wStability, stability);
    addMeasured('novelty', C.wNovelty, novelty);
    addMeasured('cost', C.wCost, cost);
    const measuredWeight = measured.reduce((n, d) => n + d.weight, 0);
    const configuredWeight = C.wGoalFit + C.wConsistency + C.wStability
      + C.wNovelty + C.wCost + C.wVerifier;
    // Missing evidence must not improve fitness. Preserve null in the
    // dimension record, but keep the denominator fixed: an unmeasured
    // dimension contributes zero evidence instead of redistributing its
    // weight to whichever dimensions the caller supplied.
    const score = measured.reduce((n, d) => n + d.weight * d.value, 0) / configuredWeight;
    const measurementCoverage = measuredWeight / configuredWeight;

    // ── Gate decision ────────────────────────────────────────────
    const passesThreshold = score >= C.promotionThreshold;

    // Exploration tail: random rescue for candidates that are close but
    // didn't quite make it. This prevents premature convergence.
    let explorationRescue = false;
    if (!passesThreshold && C.explorationTailEnabled) {
      // Stage 1.1 (OI-ECN-067): use injected rngNext for reproducibility.
      if (this.rngNext() < C.explorationRatio) {
        explorationRescue = true;
      }
    }

    const allow = passesThreshold || explorationRescue;

    // ── Build result ─────────────────────────────────────────────
    const dimensions = { goalFit, consistency, stability, novelty, cost, verifier };
    const fmt = (v: number | null): string => v === null ? 'UNMEASURED' : v.toFixed(2);

    const reasons: string[] = [
      `score=${score.toFixed(3)}`,
      `threshold=${C.promotionThreshold}`,
      `goalFit=${goalFit.toFixed(2)}`,
      `consistency=${fmt(consistency)}`,
      `stability=${fmt(stability)}`,
      `novelty=${fmt(novelty)}`,
      `cost=${fmt(cost)}`,
      `verifier=${verifier.toFixed(2)}`,
      `measurementCoverage=${measurementCoverage.toFixed(2)}`,
    ];

    if (explorationRescue) {
      reasons.push('EXPLORATION_RESCUE');
    }

    if (!allow) {
      reasons.push(`BLOCKED (${score.toFixed(3)} < ${C.promotionThreshold})`);
    }

    return { score, allow, explorationRescue, dimensions, unmeasuredDimensions, measurementCoverage, reasons };
  }

  /**
   * Get the current configuration (for logging/debugging).
   */
  getConfig(): Readonly<EuceConfig> {
    return { ...this.config };
  }

  /**
   * Update configuration at runtime (e.g., tighten thresholds as library matures).
   */
  updateConfig(updates: Partial<EuceConfig>): void {
    this.config = { ...this.config, ...updates };
  }
}
