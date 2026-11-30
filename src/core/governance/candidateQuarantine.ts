/**
 * CandidateQuarantine — FNAZ-aligned holding zone for new technique
 * promotions, gated by IWNF (VV.24 → VV.25).
 *
 * Renamed from ProgramExprQuarantine in VV.25: the original VV.24 spike
 * routed only ProgramExpr-backed Path-B candidates through quarantine
 * (gated on `candidate.transformation.program !== undefined`). VV.25
 * widens the scope: all new promotion calls flow through IWNF, and
 * IWNF's `hold_fnaz` routing decision places any candidate into this
 * zone — Path-B by default, pattern-derived only when IWNF impact/novelty
 * scores cross the FNAZ-hold boundary. Bootstrap-loaded techniques bypass
 * IWNF/FNAZ entirely (see VV25_FULL_GOVERNANCE_MAPPING.md §B).
 *
 * Original-design lineage:
 *   - FNAZ (Fuzzy Novelty Acceptance Zone) — `ECN_Clean_Academic_Look.txt`
 *     lines 1608-1671: `admit`, `evaluate_mutation`, `promote_if_valid`,
 *     `decay_cycle`. Sub-threshold mutations enter a holding `zone` map,
 *     accumulate `emergent_impact_score`, and graduate to the main mutation
 *     stream only once threshold + evidence criteria are met.
 *   - Module 8 IWNF (lines 431-482): "Mutation Sandbox Engine" runs
 *     isolated tests; rejected mutations route to FNAZ for weak-novelty
 *     incubation.
 *   - Three-tier mutation pipeline (lines 1758-1796): approve / FNAZ-hold /
 *     CREH-store / hard-reject.
 *
 * Scope of this spike:
 *   - Only ProgramExpr-backed candidates (Path-B / structural-synthesis)
 *     are routed through this zone. Non-ProgramExpr candidates continue
 *     to flow through the existing direct-promotion path.
 *   - Failed / expired entries drop (CREH re-injection is deferred —
 *     see `VV24_ORIGINAL_DESIGN_RECONCILIATION.md` § F item 3).
 *   - Single hard threshold (graduate at N passes, expire on first fail).
 *     Threshold Oracle / dynamic per-domain calibration deferred.
 *   - No MAL ledger — observability is via `getSnapshot()` and entry
 *     fields readable from tests / reports.
 *
 * Class C (missing original-design mechanism). Class B avoided:
 * routing is gated solely on the structural property
 * `candidate.transformation.program !== undefined`. No problem-source
 * identifiers, shape-family classifiers, or staged-suite labels are
 * referenced anywhere in this module.
 *
 * IMPACT GATE (2026-07-06 spike — replaces the VV.25 pass-ratio graduation):
 *   `emergentImpactScore` is now computed from ACCUMULATED behavioral-delta
 *   evidence (`entry.impactEvidence`, fed by the delta summaries the caller
 *   already supplies to `recordShadowResult`) instead of the trivial
 *   pass/(pass+fail+ε) ratio — which, with `graduateAtPasses: 1` and
 *   expire-on-first-fail, graduated any candidate on "passed once, didn't
 *   fail". Graduation now demands demonstrated impact, multiplicative on
 *   the hard pillars (any missing pillar zeroes the score):
 *     transfer      — ≥ graduateAtPasses full-closure clean shadow passes
 *                     (the candidate SOLVED problems it wasn't born from);
 *     distinctness  — latest novelty OR library-impact delta > 0 (the
 *                     library does not already carry this contribution);
 *     hygiene       — no unsound derivation ever observed in the window,
 *                     no material contradiction pressure emitted;
 *     efficiency    — soft band (0.7 + 0.3·mean), never a hard zero.
 *   `quarantineImpactDelta` is deliberately EXCLUDED: it measures zone
 *   congestion, not candidate merit. `deltaB` is deliberately NOT the
 *   gate: closure+soundness anchor the composite at ≈0.74 for any clean
 *   pass, so thresholding it is as trivial as the ratio it replaces.
 *   FAIL-CLOSED: a shadow pass recorded WITHOUT a delta summary counts
 *   toward passCount but contributes NO impact evidence — such an entry
 *   can never graduate and TTL-expires. First-fail expiry and TTL decay
 *   are unchanged; admit / recordShadowResult / decay shapes unchanged.
 *   The change is the graduation criterion only.
 */

import type { CandidateRule } from '../targetedMutator';
import type { PatternTemplate } from '../primitiveDSL';
import type { BehavioralDeltaSummary } from '../sandbox/deltaComparator';

export interface QuarantineEntry {
  /** Quarantine-internal id (e.g. "QZ_1_..."). */
  id: string;
  /** The candidate as it would have been promoted directly. */
  candidate: CandidateRule;
  /** Source problem id that originated the candidate (audit only). */
  sourceProblemId: string;
  /** Human-readable program string (audit only). May be empty for pattern-derived candidates. */
  programString: string;
  /** Cached pattern slots from candidate for shadow-eval binding. */
  inputPatterns: PatternTemplate[];
  /** Cached output pattern from candidate for structural-match check. */
  outputPattern: PatternTemplate;
  /** Round index at admission (audit + TTL accounting). */
  firstSeenAt: number;
  /** Remaining shadow-eval rounds before expiry. */
  ttl: number;
  /** Shadow rounds in which candidate produced goal-reaching sound output. */
  passCount: number;
  /** Shadow rounds in which candidate fired but produced non-goal output. */
  failCount: number;
  /** Total rounds in which shadow eval was attempted on this entry. */
  shadowAttempts: number;
  /**
   * Emergent impact score per FNAZ design line 1642
   * (`emergent_impact_score`). 2026-07-06 IMPACT GATE: computed by
   * `computeEmergentImpactScore` from the accumulated `impactEvidence`
   * (transfer × distinctness × hygiene × efficiency band) — no longer the
   * VV.25 pass/(pass+fail+ε) ratio. Recomputed after each
   * `recordShadowResult` call. Used by `readyForGraduation` alongside
   * `passCount >= graduateAtPasses`. 0 until delta-backed evidence exists.
   */
  emergentImpactScore: number;
  /**
   * 2026-07-06 IMPACT GATE: accumulated behavioral-delta evidence across
   * this entry's counted shadow rounds. THE input to
   * `computeEmergentImpactScore`. Updated inside `recordShadowResult`
   * only when the caller supplies a delta summary (the wired
   * discoveryLoop path always does).
   */
  impactEvidence: ImpactEvidence;
  /**
   * VV.25: IWNF candidate-kind at admit time. Used by failureMemory
   * routing taxonomy when the entry expires or fails (CREH-store tag).
   */
  candidateKind: 'program_expr' | 'pattern_derived' | 'schema_derived' | 'compression';
  /** Set true once the candidate is graduated to the active library. */
  graduated: boolean;
  /** Set true once TTL exhausted or first shadow fail (per policy). */
  expired: boolean;
  /**
   * Evidence captured at admission and replayed at graduation. Shadow success
   * supplements this evidence; it never replaces birth soundness or the
   * measured generalization receipt.
   */
  admissionEvidence?: QuarantineAdmissionEvidence;
  /**
   * VV.30 (Module 8 — Delta Comparator): latest behavioral-delta
   * summary observed for this entry during shadow eval. Populated
   * post-`recordShadowResult` when the caller supplies a delta.
   * Optional + latest-only (intentionally not a history list — keeps
   * the entry compact). 2026-07-06 IMPACT GATE: no longer audit-only —
   * each supplied delta is folded into `impactEvidence`, which
   * `emergentImpactScore` (and therefore `readyForGraduation`) now
   * consumes. This field itself stays the latest-only audit view.
   */
  behavioralDeltaSummary?: BehavioralDeltaSummary;
}

export interface QuarantineAdmissionEvidence {
  sampleProblems: Array<{ premises: string[]; conclusion: string }>;
  generalization: { passed: number; total: number };
  /** Fitness may be unmeasured; null is not converted into candidate confidence. */
  euceScore: number | null;
}

/**
 * Accumulated behavioral-delta evidence for one quarantine entry —
 * the 2026-07-06 IMPACT GATE input. All fields derive solely from the
 * delta summaries supplied to `recordShadowResult`; rounds without a
 * delta contribute nothing (fail-closed).
 */
export interface ImpactEvidence {
  /** Counted (pass/fail) shadow rounds that carried a delta summary. */
  deltaBackedRounds: number;
  /**
   * Delta-backed PASS rounds showing full goal closure AND clean
   * soundness — the TRANSFER pillar ("new solves beyond the birth
   * problem"). Structural-only closure (0.5) deliberately not counted.
   */
  fullClosureCleanPasses: number;
  /**
   * Latest observed novelty / library-impact deltas — the DISTINCTNESS
   * pillar, measured against the library as of the MOST RECENT shadow
   * round (if a sibling graduates mid-window and makes this entry
   * redundant, "latest" honestly reflects that; "best-ever" would not).
   * null until a delta-backed round occurs.
   */
  latestNoveltyDelta: number | null;
  latestLibraryImpactDelta: number | null;
  /** Worst (minimum) soundness delta observed — HYGIENE pillar part 1. */
  minSoundnessDelta: number | null;
  /** Worst (minimum) contradiction delta observed — HYGIENE pillar part 2. */
  minContradictionDelta: number | null;
  /** Σ efficiencyDelta over delta-backed rounds (mean = sum / rounds). */
  efficiencyDeltaSum: number;
}

/** A fresh, evidence-free accumulator (entry state at admission). */
export function emptyImpactEvidence(): ImpactEvidence {
  return {
    deltaBackedRounds: 0,
    fullClosureCleanPasses: 0,
    latestNoveltyDelta: null,
    latestLibraryImpactDelta: null,
    minSoundnessDelta: null,
    minContradictionDelta: null,
    efficiencyDeltaSum: 0,
  };
}

/**
 * The IMPACT GATE constants — exposed in one object (the
 * DELTA_FORMULA_CONFIG idiom) so the gate is auditable without reading
 * the function body. Semantics are tied to the documented
 * deltaComparator ranges, not tuned to any suite.
 */
export const IMPACT_GATE_CONFIG = Object.freeze({
  /** closureDelta at/above this = full goal closure (comparator emits 1.0). */
  fullClosureMin: 0.999,
  /** soundnessDelta at/above this = all derived facts sound (comparator emits 1.0). */
  cleanSoundnessMin: 0.999,
  /** Distinctness requires novelty OR library-impact STRICTLY above this. */
  distinctnessFloor: 0.0,
  /** Hygiene: no observed soundness delta below this (any unsound round = -1). */
  soundnessWorstFloor: 0.0,
  /**
   * Hygiene: worst observed contradiction delta must be at/above this.
   * -1/3 of the comparator range ⇒ tolerates CVE impact sums up to ~1.0
   * of the 3.0 cap (honest-exploration tolerance, mirroring the low
   * wContradiction weight), blocks materially contradiction-generating
   * candidates.
   */
  contradictionWorstFloor: -0.34,
  /**
   * Efficiency is a SOFT band, never a hard zero: score is scaled by
   * base + span·meanEfficiency, so with all hard pillars met the score
   * lands in [base, base+span] = [0.7, 1.0]. The default
   * `promoteImpactThreshold` of 0.5 therefore means "all hard pillars";
   * thresholds above `efficiencyBase` additionally demand efficiency.
   */
  efficiencyBase: 0.7,
  efficiencySpan: 0.3,
});

/**
 * The 2026-07-06 graduation score: multiplicative on the hard pillars —
 * transfer × distinctness × hygiene — scaled by the soft efficiency
 * band. Any missing pillar zeroes the score (conjunctive semantics: no
 * pillar can compensate for another). Pure function of the accumulated
 * evidence; exported for direct pinning by controls.
 */
export function computeEmergentImpactScore(evidence: ImpactEvidence, graduateAtPasses: number): number {
  if (evidence.deltaBackedRounds <= 0 || evidence.fullClosureCleanPasses <= 0) return 0;

  const transfer = Math.min(1, evidence.fullClosureCleanPasses / Math.max(1, graduateAtPasses));
  const distinct =
    (evidence.latestNoveltyDelta ?? 0) > IMPACT_GATE_CONFIG.distinctnessFloor ||
    (evidence.latestLibraryImpactDelta ?? 0) > IMPACT_GATE_CONFIG.distinctnessFloor
      ? 1 : 0;
  const hygiene =
    (evidence.minSoundnessDelta ?? 0) >= IMPACT_GATE_CONFIG.soundnessWorstFloor &&
    (evidence.minContradictionDelta ?? 0) >= IMPACT_GATE_CONFIG.contradictionWorstFloor
      ? 1 : 0;
  const meanEfficiencyRaw = evidence.efficiencyDeltaSum / evidence.deltaBackedRounds;
  const meanEfficiency = Number.isFinite(meanEfficiencyRaw)
    ? Math.min(1, Math.max(0, meanEfficiencyRaw))
    : 0;

  return transfer * distinct * hygiene *
    (IMPACT_GATE_CONFIG.efficiencyBase + IMPACT_GATE_CONFIG.efficiencySpan * meanEfficiency);
}

/**
 * Retained export for back-compat (was the div-by-zero guard of the
 * VV.25 pass-ratio formula). The 2026-07-06 IMPACT GATE no longer uses
 * it; no in-repo importers exist as of the change.
 */
export const EMERGENT_IMPACT_EPSILON = 0.01;

export interface QuarantinePolicy {
  /** Default rounds an entry remains in the zone before forced eviction. */
  ttl: number;
  /** Shadow passes required to graduate. */
  graduateAtPasses: number;
  /**
   * Emergent impact score required to graduate (FNAZ design line 1645,
   * `promotion_threshold=0.5`). 2026-07-06 IMPACT GATE: the score is now
   * `computeEmergentImpactScore` over accumulated delta evidence —
   * transfer × distinctness × hygiene × efficiency band — so the 0.5
   * default is MEANINGFUL: all hard pillars met yields a score in
   * [0.7, 1.0]; any pillar missing yields 0. Raising the threshold above
   * 0.7 additionally demands shadow-run efficiency (combo economy).
   */
  promoteImpactThreshold: number;
  /**
   * If true, the first shadow fail expires the entry. Conservative default.
   * The directive's Phase 1 policy: "expire after: ... OR failCount > 0
   * on a structurally applicable shadow case".
   */
  expireOnFirstFail: boolean;
}

export const DEFAULT_QUARANTINE_POLICY: QuarantinePolicy = {
  ttl: 10,
  graduateAtPasses: 1,
  promoteImpactThreshold: 0.5,
  expireOnFirstFail: true,
};

/**
 * Result of one shadow-evaluation attempt on a quarantine entry.
 *
 *   - 'pass'          : program executed, output structurally matches
 *                       conclusion, and (when available) a soundness check
 *                       confirmed the output. Counts toward graduation.
 *   - 'fail'          : program executed on a structurally-applicable
 *                       binding but produced output that does not reach
 *                       the goal. Indicates pollution risk.
 *   - 'inapplicable'  : entry's input patterns could not be bound to the
 *                       problem's facts, or execution threw. Conservative
 *                       handling per directive: do not count as fail.
 */
export type ShadowOutcome = 'pass' | 'fail' | 'inapplicable';

export class CandidateQuarantine {
  private readonly zone = new Map<string, QuarantineEntry>();
  private idCounter = 0;
  private readonly policy: QuarantinePolicy;

  constructor(policy: Partial<QuarantinePolicy> = {}) {
    this.policy = { ...DEFAULT_QUARANTINE_POLICY, ...policy };
  }

  /**
   * Admit a candidate into the holding zone. Returns the quarantine id.
   * Mirrors FNAZ.admit() (`ECN_Clean_Academic_Look.txt` line 1620).
   */
  public admit(params: {
    candidate: CandidateRule;
    sourceProblemId: string;
    programString: string;
    currentRound: number;
    /**
     * VV.25: candidate kind from the IWNF routing decision that placed
     * this entry into the zone. Used by failureMemory tagging when the
     * entry exits via expire/fail. Backward-compatible: defaults to
     * 'program_expr' to match VV.24 behavior.
     */
    candidateKind?: 'program_expr' | 'pattern_derived' | 'schema_derived' | 'compression';
    admissionEvidence?: QuarantineAdmissionEvidence;
  }): string {
    const id = `QZ_${++this.idCounter}`;
    const candidate = structuredClone(params.candidate);
    const entry: QuarantineEntry = {
      id,
      candidate,
      sourceProblemId: params.sourceProblemId,
      programString: params.programString,
      inputPatterns: candidate.inputPatterns,
      outputPattern: candidate.outputPattern,
      firstSeenAt: params.currentRound,
      ttl: this.policy.ttl,
      passCount: 0,
      failCount: 0,
      shadowAttempts: 0,
      emergentImpactScore: 0,
      impactEvidence: emptyImpactEvidence(),
      candidateKind: params.candidateKind ?? 'program_expr',
      graduated: false,
      expired: false,
      admissionEvidence: params.admissionEvidence === undefined
        ? undefined
        : structuredClone(params.admissionEvidence),
    };
    this.zone.set(id, entry);
    return id;
  }

  /**
   * Update entry state after one shadow-evaluation attempt.
   * Mirrors FNAZ.evaluate_mutation() (line 1637).
   *
   * 'inapplicable' is not counted as an attempt — be conservative per
   * directive Phase 3: "If it produces wrong output or fails
   * applicability, either ignore or count fail only when clearly
   * structurally applicable. Be conservative."
   */
  public recordShadowResult(id: string, outcome: ShadowOutcome, deltaSummary?: BehavioralDeltaSummary): void {
    const entry = this.zone.get(id);
    if (!entry || entry.graduated || entry.expired) return;

    if (outcome === 'inapplicable') return;

    entry.shadowAttempts++;
    if (outcome === 'pass') entry.passCount++;
    else if (outcome === 'fail') entry.failCount++;

    // 2026-07-06 IMPACT GATE: fold the supplied delta into the entry's
    // accumulated evidence. Rounds WITHOUT a delta summary contribute
    // passCount/failCount but NO impact evidence — fail-closed: an entry
    // whose passes carry no evidence can never graduate (TTL-expires).
    if (deltaSummary !== undefined) {
      const ev = entry.impactEvidence;
      ev.deltaBackedRounds++;
      if (
        outcome === 'pass' &&
        deltaSummary.closureDelta >= IMPACT_GATE_CONFIG.fullClosureMin &&
        deltaSummary.soundnessDelta >= IMPACT_GATE_CONFIG.cleanSoundnessMin
      ) {
        ev.fullClosureCleanPasses++;
      }
      ev.latestNoveltyDelta = deltaSummary.noveltyDelta;
      ev.latestLibraryImpactDelta = deltaSummary.libraryImpactDelta;
      ev.minSoundnessDelta = ev.minSoundnessDelta === null
        ? deltaSummary.soundnessDelta
        : Math.min(ev.minSoundnessDelta, deltaSummary.soundnessDelta);
      ev.minContradictionDelta = ev.minContradictionDelta === null
        ? deltaSummary.contradictionDelta
        : Math.min(ev.minContradictionDelta, deltaSummary.contradictionDelta);
      ev.efficiencyDeltaSum += deltaSummary.efficiencyDelta;
      // VV.30 latest-only audit view, unchanged.
      entry.behavioralDeltaSummary = deltaSummary;
    }

    // Recompute the graduation score from the accumulated evidence
    // (replaces the VV.25 pass/(pass+fail+ε) ratio at the same slot —
    // MAL / failureMemory metrics that log this field now carry the
    // evidence-based score).
    entry.emergentImpactScore = computeEmergentImpactScore(
      entry.impactEvidence,
      this.policy.graduateAtPasses,
    );
  }

  /**
   * Decrement TTL for all live entries and mark TTL-exhausted ones as
   * expired. Mirrors FNAZ.decay_cycle() (line 1650). Returns the list of
   * entries that expired in this decay step.
   */
  public decay(): QuarantineEntry[] {
    const expired: QuarantineEntry[] = [];
    for (const entry of this.zone.values()) {
      if (entry.graduated || entry.expired) continue;
      entry.ttl--;
      if (entry.ttl <= 0) {
        entry.expired = true;
        expired.push(structuredClone(entry)); // F2: decoupled clone (no reviving an expired entry via the return)
      }
    }
    return expired;
  }

  /**
   * Apply the configured expire-on-first-fail rule. Returns entries
   * that just transitioned to expired due to a shadow fail.
   *
   * Caller invokes this AFTER `recordShadowResult` for all live entries
   * in the current round so a single-fail entry is dropped before
   * graduation evaluation. Without this rule, the order
   * (1 pass + 1 fail in same round) could incorrectly graduate.
   */
  public failFromShadow(): QuarantineEntry[] {
    if (!this.policy.expireOnFirstFail) return [];
    const justFailed: QuarantineEntry[] = [];
    for (const entry of this.zone.values()) {
      if (entry.graduated || entry.expired) continue;
      if (entry.failCount > 0) {
        entry.expired = true;
        justFailed.push(structuredClone(entry)); // F2: decoupled clone
      }
    }
    return justFailed;
  }

  /**
   * The graduation predicate — SINGLE SOURCE OF TRUTH for "may this entry
   * graduate right now". Used by BOTH readyForGraduation() (the query) and
   * markGraduated() (the mutation) so the gate cannot be satisfied at the query
   * and bypassed at the mutation (council round-3, Class B). Criteria:
   *   - N DELTA-BACKED full-closure clean passes, not raw passCount (council F1):
   *     an empty `pass` increments passCount but carries no evidence; raw-passCount
   *     padding let a candidate graduate on ONE clean pass. Gate on
   *     fullClosureCleanPasses (always <= passCount).
   *   - no disqualifying fail (expire-on-first-fail mirror).
   *   - a demonstrated emergent-impact score >= threshold. `emergentImpactScore`
   *     is the evidence-based score (transfer × distinctness × hygiene × efficiency
   *     band over accumulated delta summaries): a clean pass with no real impact
   *     (duplicate, contradiction pressure, unsound round, or no delta evidence)
   *     scores 0 and does not graduate.
   */
  private meetsGraduationCriteria(entry: QuarantineEntry): boolean {
    if (entry.graduated || entry.expired) return false;
    const passesMet =
      entry.impactEvidence.fullClosureCleanPasses >= this.policy.graduateAtPasses;
    const noFails = !this.policy.expireOnFirstFail || entry.failCount === 0;
    const impactMet = entry.emergentImpactScore >= this.policy.promoteImpactThreshold;
    return passesMet && noFails && impactMet;
  }

  /**
   * Entries that satisfy the graduation criteria right now. Mirrors
   * FNAZ.promote_if_valid() (line 1642) — but caller is responsible
   * for actually invoking the existing `TechniqueLibrary.promoteCandidate`
   * machinery and calling `markGraduated(id)` afterward. The helper
   * keeps state only; promotion remains the library's responsibility.
   */
  public readyForGraduation(): QuarantineEntry[] {
    const ready: QuarantineEntry[] = [];
    for (const entry of this.zone.values()) {
      if (this.meetsGraduationCriteria(entry)) {
        ready.push(structuredClone(entry)); // F2: decoupled clone — mutating a to-be-promoted entry can't alter the internal payload/state
      }
    }
    return ready;
  }

  /**
   * Mark an entry graduated. The graduation gate lives HERE, at the mutation
   * point, not only in the readyForGraduation() query (council round-3, Class B):
   * a direct markGraduated() on an entry that has NOT met the delta-backed
   * clean-pass / impact criteria is an evidence-free graduation — refuse it and
   * fail loud. Idempotent for an already-graduated id; unknown id fails loud.
   * The one production caller (discoveryLoop.graduateQuarantineEntry) only calls
   * this after readyForGraduation() + promoteCandidate() succeed, so the gate is
   * a no-op on the wired path and a hard stop on any direct bypass.
   */
  public markGraduated(id: string): void {
    const entry = this.zone.get(id);
    if (!entry) {
      throw new Error(`candidateQuarantine: markGraduated on unknown id ${id} (fail-loud)`);
    }
    if (entry.graduated) return; // idempotent
    if (!this.meetsGraduationCriteria(entry)) {
      throw new Error(
        `candidateQuarantine: markGraduated(${id}) refused — graduation criteria not met `
        + `(cleanPasses ${entry.impactEvidence.fullClosureCleanPasses}/${this.policy.graduateAtPasses}, `
        + `impact ${entry.emergentImpactScore.toFixed(3)}/${this.policy.promoteImpactThreshold}, `
        + `failCount ${entry.failCount}${entry.expired ? ', EXPIRED' : ''})`,
      );
    }
    entry.graduated = true;
  }

  /**
   * Live entries (not graduated, not expired) — these are the ones a
   * shadow evaluator should consider on the current round.
   */
  public getActive(): QuarantineEntry[] {
    const live: QuarantineEntry[] = [];
    for (const entry of this.zone.values()) {
      // 2026-07-07 aliasing fix (council F2): return a decoupled deep clone, not
      // the internal entry reference — a consumer mutating a returned entry must
      // not reach the engine's graduation state. (Entries mutate over time, so
      // freeze-on-admission cannot apply here as it does for the wall ledger.)
      if (!entry.graduated && !entry.expired) live.push(structuredClone(entry));
    }
    return live;
  }

  /** Test / report observation surface. Pure read. */
  public getSnapshot(): {
    total: number;
    active: number;
    graduated: number;
    expired: number;
    entries: ReadonlyArray<Readonly<QuarantineEntry>>;
  } {
    let active = 0;
    let graduated = 0;
    let expired = 0;
    for (const entry of this.zone.values()) {
      if (entry.graduated) graduated++;
      else if (entry.expired) expired++;
      else active++;
    }
    return {
      total: this.zone.size,
      active,
      graduated,
      expired,
      entries: [...this.zone.values()].map((e) => structuredClone(e)), // F2: decoupled clones
    };
  }

  public getPolicy(): Readonly<QuarantinePolicy> {
    return { ...this.policy }; // F2 (council): shallow clone of the flat config — getPolicy() can no longer mutate the live gate (graduateAtPasses/threshold)
  }
}
