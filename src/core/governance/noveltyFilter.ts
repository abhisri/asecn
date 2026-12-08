/**
 * Impact-Weighted Novelty Filter (IWNF)
 *
 * VV.24 (pre): post-promotion observational logger.
 * VV.25 (this revision): pre-acceptance gate per
 *   `ECN_Clean_Academic_Look.txt` Module 4 + Module 8 + pseudocode at
 *   line 918-970 + mutation pipeline at line 1758-1796.
 *
 * Two layers preserved on this class:
 *
 *   - Legacy (VV.24): `captureSnapshot` + `calculateImpact` +
 *     `shouldKeepMutation`. Still wired post-promotion at
 *     `discoveryLoop.ts:4109-4119` for observability. Not removed.
 *
 *   - New (VV.25): `evaluate(input, oracle) → IwnfDecision` returning
 *     {noveltyScore, impactScore, routing} where routing is one of
 *     {approve_direct, hold_fnaz, store_creh, hard_reject}. Called
 *     BEFORE EUCE so EUCE's `noveltyImpact` slot consumes the real
 *     impact score (replacing the hard-coded 0 at
 *     `discoveryLoop.ts:3967` pre-VV.25).
 *
 * Class C (missing original-design pre-acceptance gate) + Class A
 * wiring (replacing observational call site with decision-driving one).
 * No Class B exposure — scoring is structural (transformation type +
 * program string + generalization pass rate); routing is candidate-
 * kind-aware but never references problem ids, shape labels,
 * expectedValid flags, curriculum names, or operator-specific paths.
 */

import type { CandidateRule } from '../targetedMutator';
import type { ThresholdOracle, ThresholdValues } from './thresholdOracle';
import type { BehavioralDeltaSummary } from '../sandbox/deltaComparator';
// VV.33: optional RSG hint for IWNF routing escalate-only steering.
import type { ResolutionStrategyKind } from '../contradiction/resolutionStrategyGenerator';
import { escalateRouting, rsgKindToRoutingHint, defaultSteeringAuditLog } from './activeSteering';
// VV.36: MAL — parallel audit feed at IWNF RSG escalation site.
import { defaultMutationAuditLedger } from '../audit/mutationAuditLedger';

// =============================================================================
// LEGACY (VV.24) — preserved for post-promotion observability
// =============================================================================

export interface SystemSnapshot {
    contradictionCount: number;
    solvedProblemCount: number;
    averageProofLength: number;
    timestamp: number;
}

// =============================================================================
// NEW (VV.25) — pre-acceptance gate types
// =============================================================================

/** Output routing tier per design Module 8 + pipeline at line 1758-1796. */
export type IwnfRouting = 'approve_direct' | 'hold_fnaz' | 'store_creh' | 'hard_reject';

/**
 * Minimal structural reference to an existing technique. Defined locally
 * to avoid a circular dependency with `techniqueLibrary.ts` (which itself
 * imports targetedMutator + others). The TechniqueTemplate from
 * techniqueLibrary satisfies this shape structurally.
 */
export interface IwnfTechniqueRef {
    transformationType?: string;
    outputPattern?: unknown;
    programString?: string;
}

/** Light routing context attached to one evaluate() call. */
export interface IwnfEvalInput {
    candidate: CandidateRule;
    /** Drives routing defaults per `VV25_FULL_GOVERNANCE_MAPPING.md` §B. */
    candidateKind: 'program_expr' | 'pattern_derived' | 'schema_derived' | 'compression';
    /** Already-computed by generalizationTester upstream. */
    generalizationScore: number;
    /** Current active library, used for novelty distance computation. */
    existingTechniques: ReadonlyArray<IwnfTechniqueRef>;
    /** Optional context for Threshold Oracle (future per-context adaptation). */
    contradictionEntropy?: number;
    librarySize?: number;
    activeGoalId?: string;
    /**
     * VV.30 (Module 8 — Delta Comparator): optional behavioral-delta
     * summary measured by the sandbox pipeline prior to this evaluate()
     * call. PRESENT ONLY as audit metadata in VV.30 — routing logic does
     * NOT consume this field (see directive Phase 4: "do not change
     * promotion thresholds or the existing scalar impact field unless
     * the new delta is a backward-compatible REPLACEMENT"). The field
     * exists so future Class C consumers can read it through the
     * existing decision-input surface without an additional plumbing
     * pass.
     */
    behavioralDelta?: BehavioralDeltaSummary;
    /**
     * VV.33: optional RSG hint from the upstream contradiction-vector
     * pipeline. When present, `applyRouting` consults the hint via the
     * one-direction escalate-only lattice in
     * `activeSteering.escalateRouting`. The hint can only make routing
     * MORE conservative (approve_direct → hold_fnaz → store_creh →
     * hard_reject); never less. When absent, routing decisions are
     * bit-identical with pre-VV.33 behavior.
     */
    rsgHint?: ResolutionStrategyKind;
}

/** Full pre-acceptance decision returned by evaluate(). */
export interface IwnfDecision {
    routing: IwnfRouting;
    noveltyScore: number;
    impactScore: number;
    reason: string;
    /** Thresholds in effect at decision time (audit). */
    thresholds: Readonly<ThresholdValues>;
    /** Candidate kind preserved on the decision for the event log. */
    candidateKind: IwnfEvalInput['candidateKind'];
    /**
     * VV.30 (Module 8 — Delta Comparator): echo of the optional
     * behavioral-delta summary carried in on the input, or undefined
     * if the caller did not measure one. Audit-only — see
     * `IwnfEvalInput.behavioralDelta` for the no-active-steering
     * constraint.
     */
    behavioralDelta?: BehavioralDeltaSummary;
}

// =============================================================================
// IWNF CLASS
// =============================================================================

export class ImpactWeightedNoveltyFilter {
    constructor() { }

    // ---------------------------------------------------------------------
    // VV.25 — pre-acceptance gate
    // ---------------------------------------------------------------------

    /**
     * Pre-acceptance evaluation per design Module 8 pseudocode (line 918).
     * Computes novelty + impact scores, applies Threshold Oracle routing
     * per candidate kind, returns the full decision.
     *
     * Called by `discoveryLoop` AFTER generalization tests pass + BEFORE
     * EUCE evaluates. EUCE's `noveltyImpact` slot consumes
     * `result.impactScore` (replacing the hard-coded 0 pre-VV.25).
     * Routing is consulted AFTER EUCE accepts, to decide
     * approve_direct vs hold_fnaz vs store_creh vs hard_reject.
     *
     * If EUCE rejects, the routing is moot — `failureMemory.routeRejection`
     * with tag 'euce_failed' is called by the caller. IWNF routing applies
     * only to EUCE-approved candidates.
     */
    public evaluate(input: IwnfEvalInput, oracle: ThresholdOracle): IwnfDecision {
        const noveltyScore = this.computeNoveltyScore(input);
        const impactScore = this.computeImpactScore(input);

        const thresholds = oracle.getThresholds({
            candidateKind: input.candidateKind,
            librarySize: input.librarySize ?? input.existingTechniques.length,
            contradictionEntropy: input.contradictionEntropy,
            activeGoalId: input.activeGoalId,
        });

        const { routing, reason } = this.applyRouting(
            { noveltyScore, impactScore },
            input.candidateKind,
            thresholds,
            input.rsgHint,
        );

        return {
            routing,
            noveltyScore,
            impactScore,
            reason,
            thresholds,
            candidateKind: input.candidateKind,
            // VV.30: echo behavioral delta as audit metadata; routing
            // does not branch on it.
            behavioralDelta: input.behavioralDelta,
        };
    }

    /**
     * Stage 1 — symbolic novelty per design line 947.
     *
     * Structural proxy: how distinct is the candidate from existing
     * techniques along three observable axes? Pure structural inspection,
     * no benchmark labels, no goal substructure.
     */
    public computeNoveltyScore(input: IwnfEvalInput): number {
        const { candidate, existingTechniques } = input;

        // Baseline novelty for any candidate that reached this point.
        let novelty = 0.3;

        // (1) Transformation-type uniqueness in active library.
        const typesInLib = new Set(
            existingTechniques.map(t => t.transformationType).filter((x): x is string => !!x),
        );
        if (!typesInLib.has(candidate.transformation.type)) {
            novelty += 0.3;
        }

        // (2) ProgramExpr / programString uniqueness (Path-B specific).
        // Duplicate programs are LESS novel; new programs are MORE novel.
        const candidateProgramString = candidate.transformation.programString;
        if (candidateProgramString !== undefined && candidateProgramString !== null && candidateProgramString.length > 0) {
            const programStringsInLib = new Set(
                existingTechniques.map(t => t.programString).filter((x): x is string => typeof x === 'string' && x.length > 0),
            );
            if (programStringsInLib.has(candidateProgramString)) {
                novelty -= 0.2;
            } else {
                novelty += 0.3;
            }
        }

        // (3) Output-pattern surface differentiation: if the candidate's
        // output pattern's serialized form doesn't match any existing
        // technique's, that's a minor novelty signal. Keep weight small
        // because output patterns share atom-variable placeholders by
        // construction.
        const candidateOutputKey = this.serializeOutputPattern(candidate.outputPattern);
        if (candidateOutputKey) {
            const outputKeysInLib = new Set(
                existingTechniques.map(t => this.serializeOutputPattern(t.outputPattern)).filter((x): x is string => !!x),
            );
            if (!outputKeysInLib.has(candidateOutputKey)) {
                novelty += 0.1;
            }
        }

        return clamp01(novelty);
    }

    /**
     * Stage 2 — behavioral impact per design line 953.
     *
     * Direct empirical signal: generalization passRate measures "does
     * this candidate work across diverse inputs." Bonus for ProgramExpr
     * candidates reflects the emergent compositional learning that
     * Path-B introduces. No sandbox simulation in this minimal spike
     * — the full Mutation Sandbox Engine (Module 8 line 461) is
     * deferred to future Class C.
     */
    public computeImpactScore(input: IwnfEvalInput): number {
        let impact = clamp01(input.generalizationScore);

        // Light ProgramExpr bonus: structural synthesis output is the
        // first concrete instance of compositional learning entering
        // the library, so it carries extra impact signal beyond
        // generalization pass rate alone.
        if (input.candidate.transformation.program !== undefined && input.candidate.transformation.program !== null) {
            impact += 0.05;
        }

        return clamp01(impact);
    }

    /**
     * Apply Threshold Oracle routing per candidate kind. Bootstrap-loaded
     * techniques never reach this method — they bypass IWNF entirely
     * (see `VV25_FULL_GOVERNANCE_MAPPING.md` §B.1).
     *
     * Per-kind defaults (§B.3):
     *   - program_expr   : hold_fnaz default; approve_direct only if both
     *                      novelty + impact clear approve thresholds.
     *   - pattern_derived: approve_direct default; deviate only when
     *                      scores cross the floor thresholds.
     *   - compression    : approve_direct default (compression candidates
     *                      already proven-derivable; pattern-derived behavior).
     *   - schema_derived : currently mirrors pattern_derived; will be
     *                      revisited when schema-derived candidates land.
     */
    private applyRouting(
        scores: { noveltyScore: number; impactScore: number },
        kind: IwnfEvalInput['candidateKind'],
        t: ThresholdValues,
        rsgHint?: ResolutionStrategyKind,
    ): { routing: IwnfRouting; reason: string } {
        const base = this.applyRoutingBase(scores, kind, t);
        if (rsgHint === undefined) {
            return base;
        }
        return this.applyRsgEscalation(base, rsgHint, scores);
    }

    /**
     * VV.33: After `applyRoutingBase` computes the base routing, this
     * helper consults the optional RSG hint and applies a ONE-DIRECTION
     * escalate-only swap. The hint can move routing UP the
     * `IWNF_ROUTING_LATTICE` (more conservative) but NEVER DOWN. Audit
     * log entry recorded only when the hint changes the route.
     */
    private applyRsgEscalation(
        base: { routing: IwnfRouting; reason: string },
        rsgHint: ResolutionStrategyKind,
        scores: { noveltyScore: number; impactScore: number },
    ): { routing: IwnfRouting; reason: string } {
        const proposed = rsgKindToRoutingHint(rsgHint);
        if (proposed === undefined) {
            // Advisory-only RSG kinds (observe/retry_later/local_rewrite_candidate).
            return base;
        }
        const escalated = escalateRouting(base.routing, proposed);
        if (escalated === base.routing) {
            // RSG hint suggests something less or equal conservative —
            // one-direction lock keeps base.
            return base;
        }
        const after = {
            routing: escalated,
            reason: `${base.reason}; VV.33 RSG escalation: hint=${rsgHint} (suggests ${proposed}) → escalated to ${escalated}`,
        };
        defaultSteeringAuditLog.record({
            surface: 'iwnf_routing',
            metadataInputs: {
                rsgHint,
            },
            decisionBefore: `${base.routing} (n=${scores.noveltyScore.toFixed(2)}, i=${scores.impactScore.toFixed(2)})`,
            decisionAfter: `${escalated}`,
            reason: `RSG hint '${rsgHint}' → proposed '${proposed}' → escalated from '${base.routing}' to '${escalated}'`,
        });
        // VV.36: parallel MAL append.
        defaultMutationAuditLedger.append({
            eventKind: 'active_steering_decision',
            surface: 'iwnf_routing',
            decision: escalated,
            reason: `RSG hint '${rsgHint}' → proposed '${proposed}' → escalated from '${base.routing}' to '${escalated}'`,
            inputsSummary: {
                noveltyScore: scores.noveltyScore,
                impactScore: scores.impactScore,
                rsgHint,
                proposed,
            },
            outputsSummary: {
                decisionBefore: base.routing,
                decisionAfter: escalated,
            },
            metrics: {
                noveltyScore: scores.noveltyScore,
                impactScore: scores.impactScore,
            },
            tags: ['steering_iwnf_routing', `route_${escalated}`, `rsg_${rsgHint}`],
        });
        return after;
    }

    /**
     * VV.25 routing logic, extracted into a private helper to make
     * VV.33 RSG escalation cleanly composable. Behavior is bit-identical
     * with the pre-VV.33 `applyRouting` body.
     */
    private applyRoutingBase(
        scores: { noveltyScore: number; impactScore: number },
        kind: IwnfEvalInput['candidateKind'],
        t: ThresholdValues,
    ): { routing: IwnfRouting; reason: string } {
        const { noveltyScore: n, impactScore: i } = scores;

        // Universal hard-reject: BOTH dimensions below their floor.
        if (n < t.hardRejectNoveltyFloor && i < t.hardRejectImpactFloor) {
            return {
                routing: 'hard_reject',
                reason: `hard_reject — both dims below floor (n=${n.toFixed(2)} < ${t.hardRejectNoveltyFloor}, i=${i.toFixed(2)} < ${t.hardRejectImpactFloor})`,
            };
        }

        if (kind === 'program_expr') {
            // VV.25 conservative default per directive Phase 1: ProgramExpr-
            // backed candidates ALWAYS go through quarantine, regardless of
            // novelty/impact scores. This preserves VV.24's empirically-
            // validated invariant ("V1 admits, V2 graduates, V3 reuses")
            // that the 16-cell OI-022 pollution regression was resolved by.
            //
            // The Threshold Oracle approve_direct override path is reserved
            // for future calibration when we have empirical evidence about
            // which ProgramExpr candidates can safely bypass shadow
            // evaluation. Until then: source-problem scores are not enough
            // to clear runtime activation; alpha-variant shadow evidence is
            // required.
            //
            // Exception: high-novelty / zero-impact candidates route to
            // CREH-store rather than holding (they would never graduate
            // anyway — shadow evaluation can only confirm impact, not
            // generate it from nothing).
            if (n >= t.noveltyApproveThreshold && i < t.hardRejectImpactFloor) {
                return {
                    routing: 'store_creh',
                    reason: `program_expr novel but zero impact (n=${n.toFixed(2)} ≥ ${t.noveltyApproveThreshold}, i=${i.toFixed(2)} < ${t.hardRejectImpactFloor}) — would not graduate`,
                };
            }
            return {
                routing: 'hold_fnaz',
                reason: `program_expr default hold for shadow eval (n=${n.toFixed(2)}, i=${i.toFixed(2)})`,
            };
        }

        // pattern_derived / compression / schema_derived (default: approve)
        if (i < t.impactStoreFloor) {
            return {
                routing: 'store_creh',
                reason: `${kind} impact below store floor (i=${i.toFixed(2)} < ${t.impactStoreFloor})`,
            };
        }
        if (n < t.noveltyHoldFloor && i < t.impactApproveThreshold) {
            return {
                routing: 'hold_fnaz',
                reason: `${kind} borderline novelty + impact (n=${n.toFixed(2)} < ${t.noveltyHoldFloor}, i=${i.toFixed(2)} < ${t.impactApproveThreshold})`,
            };
        }
        return {
            routing: 'approve_direct',
            reason: `${kind} default approve (n=${n.toFixed(2)}, i=${i.toFixed(2)})`,
        };
    }

    /** Best-effort serialization of an outputPattern for novelty comparison. */
    private serializeOutputPattern(pattern: unknown): string | undefined {
        if (!pattern || typeof pattern !== 'object') return undefined;
        try {
            return JSON.stringify(pattern, (_k, v) => v instanceof Map ? Array.from(v.entries()) : v);
        } catch {
            return undefined;
        }
    }

    // ---------------------------------------------------------------------
    // VV.24 LEGACY (preserved for post-promotion observability)
    // ---------------------------------------------------------------------

    /**
     * Captures the current state of the system for comparison.
     */
    public captureSnapshot(
        contradictionCount: number,
        solvedProblemCount: number,
        averageProofLength: number,
    ): SystemSnapshot {
        return {
            contradictionCount,
            solvedProblemCount,
            averageProofLength,
            timestamp: Date.now(),
        };
    }

    /**
     * Calculates the "Behavioral Delta" between two snapshots.
     * A high delta means the system behavior changed significantly.
     */
    public calculateImpact(before: SystemSnapshot, after: SystemSnapshot): number {
        let impactScore = 0;
        if (after.solvedProblemCount > before.solvedProblemCount) {
            impactScore += (after.solvedProblemCount - before.solvedProblemCount) * 1.0;
        }
        if (after.contradictionCount < before.contradictionCount) {
            impactScore += (before.contradictionCount - after.contradictionCount) * 0.5;
        }
        if (after.averageProofLength < before.averageProofLength) {
            impactScore += 0.2;
        }
        return impactScore;
    }

    /**
     * Legacy binary keep/reject from VV.24.
     *
     * Pre-VV.25 this method was dead code (no callers anywhere in the
     * codebase). VV.25 retains it as a thin functional wrapper over the
     * snapshot-based impact calculation, for callers who want a simple
     * binary check on the post-promotion impact log. The richer
     * pre-acceptance routing decision is provided by `evaluate()`
     * (line 96 of this file) and is the path that
     * `discoveryLoop.runRound` actually uses for promotion gating.
     */
    public shouldKeepMutation(
        before: SystemSnapshot,
        after: SystemSnapshot,
        threshold: number = 0.1,
    ): boolean {
        const impact = this.calculateImpact(before, after);
        return impact >= threshold;
    }
}

// =============================================================================
// HELPERS
// =============================================================================

function clamp01(x: number): number {
    return Math.max(0.0, Math.min(1.0, x));
}
