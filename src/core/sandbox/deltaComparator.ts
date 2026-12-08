/**
 * DeltaComparator — Module 8 "Delta Comparator" implementation (VV.30).
 *
 * Original-design lineage:
 *   - `ECN_Clean_Academic_Look.txt` lines 431-482 (Module 8 IWNF):
 *       "Delta Comparator: Assesses pre- and post-mutation traces."
 *   - Formula (design): `ΔB = Σᵢ wᵢ × (Pᵢ_mutated − Pᵢ_baseline)`.
 *
 * Role in VV.30:
 *   - Consumes the `BehaviorTrace` produced by the `BehaviorTracer`
 *     and emits a structured `BehavioralDelta` carrying 7 minimum
 *     metrics + a composite `deltaB` scalar. The delta is the
 *     measurement output of the sandbox pipeline.
 *
 * Backward-compat (per directive Phase 4):
 *   - The legacy scalar paths (`noveltyFilter.computeImpactScore`,
 *     `candidateQuarantine.emergentImpactScore`, EUCE noveltyImpact
 *     slot) are PRESERVED unchanged. The new `BehavioralDelta` flows
 *     as parallel metadata via optional fields on `IwnfDecision`,
 *     `QuarantineEntry`, `RouteRejectionInput`, `ThresholdContext`,
 *     and `MleSelectorState`. No active solver steering is added
 *     in this pass.
 *
 * Formula transparency (per directive Phase 3):
 *   - Every per-metric formula is documented inline next to its
 *     implementation.
 *   - No hidden learned weights — defaults are fixed constants chosen
 *     to sum to 1.00 (uniform-ish, audit-friendly).
 *   - All metrics derive solely from `BehaviorTrace` fields + the
 *     supplied library/quarantine context. NO problem-source
 *     identifiers, shape-family classifiers, or test-suite-identifying
 *     labels participate in any formula.
 *
 * Class C (Module 8 formalization). Class B avoided.
 */

import type { BehaviorTrace } from './behaviorTracer';
import type { TransformationType } from '../techniqueLibrary';

/**
 * Library + quarantine snapshot the comparator needs. Caller is
 * responsible for constructing this from `techniqueLibrary` +
 * `candidateQuarantine` state. Kept as a plain interface so the
 * caller can supply mocks in tests without instantiating the full
 * library.
 */
export interface DeltaComparatorContext {
  /** Live transformation types currently in the active library. */
  readonly existingTransformationTypes: ReadonlySet<TransformationType>;
  /** Program strings already in the active library (for duplicate-check). */
  readonly existingProgramStrings: ReadonlySet<string>;
  /** Active library size at the moment of measurement. */
  readonly librarySize: number;
  /** Library cap (`maxTechniques`). */
  readonly libraryMaxSize: number;
  /** Active quarantine entry count at the moment of measurement. */
  readonly quarantineActiveCount: number;
  /**
   * Count of quarantine entries whose `outputPattern.type` matches the
   * candidate's `outputPatternKind`. Used by `quarantineImpactDelta`
   * as a structural-relatedness signal.
   */
  readonly quarantineRelatedCount: number;
  /**
   * Output-pattern kinds currently represented across all active
   * library techniques. Used by `noveltyDelta` to detect structural
   * duplication of the output shape.
   */
  readonly existingOutputPatternKinds: ReadonlySet<string>;
}

/** Per-metric weights for the composite `deltaB` scalar. Σ = 1.00. */
export interface DeltaWeights {
  readonly wClosure: number;
  readonly wSoundness: number;
  readonly wContradiction: number;
  readonly wNovelty: number;
  readonly wEfficiency: number;
  readonly wLibraryImpact: number;
  readonly wQuarantineImpact: number;
}

/**
 * Default weights — uniform-ish, audit-friendly, sum to 1.00.
 * Closure + Soundness carry the highest weight (most-direct correctness
 * signals); contradiction is weighted low to not penalize honest
 * exploration; efficiency + quarantine are tie-breakers.
 */
export const DEFAULT_DELTA_WEIGHTS: DeltaWeights = Object.freeze({
  wClosure: 0.20,
  wSoundness: 0.20,
  wContradiction: 0.10,
  wNovelty: 0.15,
  wEfficiency: 0.10,
  wLibraryImpact: 0.15,
  wQuarantineImpact: 0.10,
});

/**
 * Per-metric scoring config — the constants that govern the 7
 * transparent formulas. Exposed for test introspection and to make
 * the constants discoverable without reading the function bodies.
 */
export const DELTA_FORMULA_CONFIG = Object.freeze({
  // closureDelta
  closureFullGoalReached: 1.0,
  closureStructuralOnly: 0.5,
  // contradictionDelta
  contradictionImpactCap: 3.0,
  // noveltyDelta
  noveltyNewTypeBonus: 1.0,
  noveltyProgramBonus: 0.3,
  noveltyDuplicatePenalty: -0.3,
  // efficiencyDelta
  efficiencyComboBudget: 64,
  // libraryImpactDelta
  libraryUniqueBonus: 0.5,
  libraryDuplicatePenalty: -0.3,
  libraryUnderpopulatedBonus: 0.2,
  // quarantineImpactDelta
  quarantineRelatedBonus: 0.3,
  quarantineSaturationPenalty: -0.5,
  quarantineSaturationThreshold: 5,
});

/**
 * Structured measurement output of the comparator. All metrics are in
 * [-1, +1] (or [-1, 0] for contradiction). `deltaB` is the composite
 * scalar in [0, 1] (clamped). `formulasReport` is a per-metric string
 * dump for audit logs.
 */
export interface BehavioralDelta {
  readonly closureDelta: number;
  readonly soundnessDelta: number;
  readonly contradictionDelta: number;
  readonly noveltyDelta: number;
  readonly efficiencyDelta: number;
  readonly libraryImpactDelta: number;
  readonly quarantineImpactDelta: number;
  readonly deltaB: number;
  readonly weights: DeltaWeights;
  readonly formulasReport: ReadonlyArray<string>;
}

/**
 * Compact summary of a delta for storage on `QuarantineEntry`,
 * `IwnfDecision`, `RouteRejectionInput`, etc. Smaller payload than
 * the full delta — avoids carrying the formulas-report into every
 * stored audit record.
 */
export interface BehavioralDeltaSummary {
  readonly closureDelta: number;
  readonly soundnessDelta: number;
  readonly contradictionDelta: number;
  readonly noveltyDelta: number;
  readonly efficiencyDelta: number;
  readonly libraryImpactDelta: number;
  readonly quarantineImpactDelta: number;
  readonly deltaB: number;
}

function clampUnit(x: number): number {
  if (!Number.isFinite(x)) return 0;
  if (x > 1) return 1;
  if (x < -1) return -1;
  return x;
}

function clamp01(x: number): number {
  if (!Number.isFinite(x)) return 0;
  if (x > 1) return 1;
  if (x < 0) return 0;
  return x;
}

/** Project the full delta to its summary shape (no formulas-report). */
export function summarizeDelta(d: BehavioralDelta): BehavioralDeltaSummary {
  return {
    closureDelta: d.closureDelta,
    soundnessDelta: d.soundnessDelta,
    contradictionDelta: d.contradictionDelta,
    noveltyDelta: d.noveltyDelta,
    efficiencyDelta: d.efficiencyDelta,
    libraryImpactDelta: d.libraryImpactDelta,
    quarantineImpactDelta: d.quarantineImpactDelta,
    deltaB: d.deltaB,
  };
}

/**
 * Sign of a metric, used to derive sign-coded tags for failureMemory
 * routing. The sign-coded tag scheme avoids exposing numeric values
 * into the tag taxonomy — only the qualitative direction.
 */
export function deltaSign(value: number): 'positive' | 'neutral' | 'negative' {
  if (value > 0.05) return 'positive';
  if (value < -0.05) return 'negative';
  return 'neutral';
}

/**
 * DeltaComparator — stateless. Caller supplies the trace + context.
 */
export class DeltaComparator {
  private readonly weights: DeltaWeights;

  constructor(weights: DeltaWeights = DEFAULT_DELTA_WEIGHTS) {
    // Weights must sum to 1.0 within numerical tolerance for the
    // composite formula to be a clean weighted average. We don't
    // enforce hard-fail here (tests can verify); record both values.
    this.weights = weights;
  }

  /**
   * Compute the full multi-metric BehavioralDelta from a trace +
   * context snapshot.
   *
   * Per-metric formulas (matching `VV30_SANDBOX_DELTA_MAPPING.md` §B):
   *
   *   closureDelta:
   *     +1.0 if goalReached === true
   *     +0.5 if structurallyReachesGoal === true AND !goalReached
   *      0.0 otherwise.  Clamped [-1, +1].
   *
   *   soundnessDelta:
   *     +1.0 if all derivedFacts are in soundDerivedFacts AND derivedFacts.length > 0
   *      0.0 if derivedFacts.length === 0
   *     -1.0 if any derivedFact is NOT in soundDerivedFacts.
   *
   *   contradictionDelta:
   *     let cveImpactSum = Σ over contradictionVectorsEmitted of v.impactScore
   *     return -clamp01(cveImpactSum / 3.0).  Range [-1, 0].
   *
   *   noveltyDelta:
   *     +1.0 if transformationType is new in library
   *     +0.3 bonus if programString.length > 0
   *     -0.3 penalty if outputPatternKind matches existing
   *      0.0 otherwise.  Clamped [-1, +1].
   *
   *   efficiencyDelta:
   *     1.0 - clamp01(comboCount / 64).  Clamped [-1, +1].
   *
   *   libraryImpactDelta:
   *     +0.5 if NOT duplicate (programString || transformationType unique)
   *     -0.3 if WOULD be duplicate
   *     +0.2 bonus if librarySize < libraryMaxSize / 2.  Clamped [-1, +1].
   *
   *   quarantineImpactDelta:
   *      0.0 if no related entries (signature mismatch)
   *     +0.3 if a related entry exists
   *     -0.5 if quarantineActiveCount > 5 (saturation).  Clamped [-1, +1].
   *
   *   Composite deltaB = clamp01(
   *       Σᵢ wᵢ × (Pᵢ + 1) / 2     -- shift each metric to [0,1] before weighting
   *   )
   */
  public compare(input: {
    trace: BehaviorTrace;
    context: DeltaComparatorContext;
  }): BehavioralDelta {
    const { trace, context } = input;

    // === closureDelta ===
    const closureDelta = clampUnit(
      trace.goalReached
        ? DELTA_FORMULA_CONFIG.closureFullGoalReached
        : trace.structurallyReachesGoal
          ? DELTA_FORMULA_CONFIG.closureStructuralOnly
          : 0.0,
    );

    // === soundnessDelta ===
    let soundnessDelta: number;
    if (trace.derivedFacts.length === 0) {
      soundnessDelta = 0.0;
    } else {
      const soundSet = new Set(trace.soundDerivedFacts);
      const allSound = trace.derivedFacts.every((f) => soundSet.has(f));
      soundnessDelta = allSound ? 1.0 : -1.0;
    }
    soundnessDelta = clampUnit(soundnessDelta);

    // === contradictionDelta ===
    const cveImpactSum = trace.contradictionVectorsEmitted.reduce(
      (acc, v) => acc + v.impactScore,
      0,
    );
    const contradictionDelta = -clamp01(
      cveImpactSum / DELTA_FORMULA_CONFIG.contradictionImpactCap,
    );

    // === noveltyDelta ===
    let noveltyAcc = 0;
    if (!context.existingTransformationTypes.has(trace.transformationType)) {
      noveltyAcc += DELTA_FORMULA_CONFIG.noveltyNewTypeBonus;
    }
    if (trace.programString.length > 0) {
      noveltyAcc += DELTA_FORMULA_CONFIG.noveltyProgramBonus;
    }
    if (context.existingOutputPatternKinds.has(trace.outputPatternKind)) {
      noveltyAcc += DELTA_FORMULA_CONFIG.noveltyDuplicatePenalty;
    }
    const noveltyDelta = clampUnit(noveltyAcc);

    // === efficiencyDelta ===
    const comboFraction = clamp01(
      trace.comboCount / DELTA_FORMULA_CONFIG.efficiencyComboBudget,
    );
    const efficiencyDelta = clampUnit(1.0 - comboFraction);

    // === libraryImpactDelta ===
    const isDuplicate =
      (trace.programString.length > 0 &&
        context.existingProgramStrings.has(trace.programString)) ||
      context.existingTransformationTypes.has(trace.transformationType);
    let libraryAcc = isDuplicate
      ? DELTA_FORMULA_CONFIG.libraryDuplicatePenalty
      : DELTA_FORMULA_CONFIG.libraryUniqueBonus;
    if (
      context.libraryMaxSize > 0 &&
      context.librarySize < context.libraryMaxSize / 2
    ) {
      libraryAcc += DELTA_FORMULA_CONFIG.libraryUnderpopulatedBonus;
    }
    const libraryImpactDelta = clampUnit(libraryAcc);

    // === quarantineImpactDelta ===
    let quarantineAcc = 0.0;
    if (context.quarantineRelatedCount > 0) {
      quarantineAcc += DELTA_FORMULA_CONFIG.quarantineRelatedBonus;
    }
    if (
      context.quarantineActiveCount >
      DELTA_FORMULA_CONFIG.quarantineSaturationThreshold
    ) {
      quarantineAcc += DELTA_FORMULA_CONFIG.quarantineSaturationPenalty;
    }
    const quarantineImpactDelta = clampUnit(quarantineAcc);

    // === composite deltaB ===
    // Shift each metric from [-1, +1] (or [-1, 0]) into [0, 1] before
    // weighting, then weighted sum.
    const w = this.weights;
    const deltaB = clamp01(
      ((closureDelta + 1) / 2) * w.wClosure +
        ((soundnessDelta + 1) / 2) * w.wSoundness +
        ((contradictionDelta + 1) / 2) * w.wContradiction +
        ((noveltyDelta + 1) / 2) * w.wNovelty +
        ((efficiencyDelta + 1) / 2) * w.wEfficiency +
        ((libraryImpactDelta + 1) / 2) * w.wLibraryImpact +
        ((quarantineImpactDelta + 1) / 2) * w.wQuarantineImpact,
    );

    const formulasReport: string[] = [
      `closureDelta=${closureDelta.toFixed(3)}  (goalReached=${trace.goalReached}, structuralOnly=${trace.structurallyReachesGoal && !trace.goalReached})`,
      `soundnessDelta=${soundnessDelta.toFixed(3)}  (derived=${trace.derivedFacts.length}, sound=${trace.soundDerivedFacts.length})`,
      `contradictionDelta=${contradictionDelta.toFixed(3)}  (cveImpactSum=${cveImpactSum.toFixed(3)})`,
      `noveltyDelta=${noveltyDelta.toFixed(3)}  (newType=${!context.existingTransformationTypes.has(trace.transformationType)}, hasProgram=${trace.programString.length > 0}, duplicateOutputKind=${context.existingOutputPatternKinds.has(trace.outputPatternKind)})`,
      `efficiencyDelta=${efficiencyDelta.toFixed(3)}  (comboCount=${trace.comboCount}/${DELTA_FORMULA_CONFIG.efficiencyComboBudget})`,
      `libraryImpactDelta=${libraryImpactDelta.toFixed(3)}  (duplicate=${isDuplicate}, librarySize=${context.librarySize}/${context.libraryMaxSize})`,
      `quarantineImpactDelta=${quarantineImpactDelta.toFixed(3)}  (related=${context.quarantineRelatedCount}, active=${context.quarantineActiveCount})`,
      `deltaB=${deltaB.toFixed(3)}  (weights: closure=${w.wClosure}, soundness=${w.wSoundness}, contradiction=${w.wContradiction}, novelty=${w.wNovelty}, efficiency=${w.wEfficiency}, library=${w.wLibraryImpact}, quarantine=${w.wQuarantineImpact})`,
    ];

    return {
      closureDelta,
      soundnessDelta,
      contradictionDelta,
      noveltyDelta,
      efficiencyDelta,
      libraryImpactDelta,
      quarantineImpactDelta,
      deltaB,
      weights: this.weights,
      formulasReport,
    };
  }

  public getWeights(): Readonly<DeltaWeights> {
    return this.weights;
  }
}
