/**
 * Failure Memory System
 *
 * Stores failed, rejected, or low-confidence proposals, then reactivates them
 * when system state shifts suggest they may now succeed.
 * Mimics "slow-burn insight".
 *
 * Phase B (OI-ECN-065): rejections carry a contradiction-vector snapshot of
 * system state at block time + a problem reference. checkForReentry detects
 * material divergence between stored and current state and returns candidates
 * for actual requeue by DiscoveryLoop.runMaintenance.
 */

/**
 * Snapshot of the system's contradiction/library state at the moment a
 * rejection was logged. Used by Phase B state-shift detection to decide
 * whether enough has changed to retry a blocked problem.
 */
export interface ContradictionVectorSnapshot {
    contradictionEntropy: number;
    contradictionCount: number;
    libraryTechniqueCount: number;
    activeGoalId: string;
}

/**
 * Minimal structural shape of a DiscoveryProblem stored for requeue.
 * Declared locally (not imported from discoveryLoop) to avoid a circular
 * dependency; DiscoveryProblem satisfies this shape structurally.
 */
export interface RejectedProblemSnapshot {
    id: string;
    premises: string[];
    conclusion: string;
    level: number;
}

export interface RejectedMutation {
    id: string;
    mutationDescription: string;
    rejectionReason: string;
    contextTags: string[]; // e.g. ["logic", "negation", "high-entropy"]
    timestamp: number;
    /** Phase B: full CE + active-goal state at block time */
    contextVector?: ContradictionVectorSnapshot;
    /** Phase B: the problem reference, so runMaintenance can requeue it */
    problemRef?: RejectedProblemSnapshot;
    /** VV.25: IWNF score snapshot when rejection came via IWNF/FNAZ gates. */
    iwnfNoveltyScore?: number;
    iwnfImpactScore?: number;
    /** VV.25: structured gate identifier for the report's CREH routing section. */
    rejectionGate?: RejectionGate;
}

/**
 * VV.25: structured rejection-gate taxonomy per directive Phase 4.
 *
 *   - 'fnaz_expired'             : entry exited FNAZ via TTL exhaustion.
 *   - 'fnaz_shadow_failed'       : entry exited FNAZ via shadow-eval fail.
 *   - 'iwnf_low_impact'          : IWNF approved novelty but impact below
 *                                  impactStoreFloor (design "store_creh").
 *   - 'iwnf_hard_reject'         : IWNF found both dims below floor.
 *   - 'threshold_oracle_rejected': Threshold Oracle returned a rejecting
 *                                  threshold context (currently subsumed
 *                                  by iwnf_* — reserved for future TO
 *                                  per-context calibration).
 *   - 'generalization_failed'    : passRate < minGeneralizationScore.
 *   - 'euce_failed'              : EUCE evaluate returned !allow.
 *
 * Note: the 'contradiction_vector_stub' tag is attached by `routeRejection`
 * to all entries, signaling that Gap #10 (Contradiction Taxonomy) is not
 * implemented and the contradiction-vector field is a placeholder.
 */
export type RejectionGate =
    | 'fnaz_expired'
    | 'fnaz_shadow_failed'
    | 'iwnf_low_impact'
    | 'iwnf_hard_reject'
    | 'threshold_oracle_rejected'
    | 'generalization_failed'
    | 'euce_failed';

/**
 * Input shape for `routeRejection`. Structured per directive Phase 4
 * tag taxonomy.
 */
export interface RouteRejectionInput {
    /** Human-readable name (e.g., candidate.name). */
    candidateName: string;
    /** Stable id (e.g., candidate.ruleId). */
    candidateRuleId: string;
    /** Which gate routed the rejection — drives the structured tag. */
    gate: RejectionGate;
    /** Free-text detail (appended into rejectionReason). */
    reason: string;
    /** Optional IWNF score snapshot at the rejection point. */
    iwnfNoveltyScore?: number;
    iwnfImpactScore?: number;
    /** Optional domain/level tags (concatenated with the gate tag). */
    extraTags?: string[];
    /** State vector + problem ref for Phase B state-shift re-entry. */
    contextVector?: ContradictionVectorSnapshot;
    problemRef?: RejectedProblemSnapshot;
    /**
     * VV.28: optional structured contradiction vector + CWE/RSG decisions.
     * When present, `contradiction_vector_stub` tag is REPLACED with real
     * vector-specific tags (per VV.28 Phase 6 / VV28_CONTRADICTION_VECTOR_CHAIN_MAPPING.md §A.6+A.9).
     * Structurally typed via `unknown` here to avoid a circular dependency
     * with the contradiction module; the concrete shape is
     * `ContradictionVector` from `src/core/contradiction/contradictionVector.ts`.
     */
    contradictionVector?: ContradictionVectorPayload;
    cweDecision?: CweDecisionPayload;
    rsgDecision?: RsgDecisionPayload;
    /**
     * VV.30 (Module 8 — Delta Comparator): optional behavioral-delta
     * summary observed for the candidate. When present, `routeRejection`
     * appends a set of sign-coded tags (one per primary metric) to the
     * rejection record's tag list, and a delta-summary string to
     * `rejectionReason` for audit. The legacy tag taxonomy is
     * PRESERVED — sign-coded tags are additive and do not alter the
     * existing IWNF / contradiction / CWE / RSG tag set.
     */
    behavioralDelta?: BehavioralDeltaPayload;
}

/**
 * Structural BehavioralDelta payload, defined locally to avoid a
 * circular import with the sandbox module. The full
 * `BehavioralDeltaSummary` from `src/core/sandbox/deltaComparator.ts`
 * satisfies this shape structurally.
 */
export interface BehavioralDeltaPayload {
    closureDelta: number;
    soundnessDelta: number;
    contradictionDelta: number;
    noveltyDelta: number;
    efficiencyDelta: number;
    libraryImpactDelta: number;
    quarantineImpactDelta: number;
    deltaB: number;
}

/**
 * Minimal structural type for the contradiction vector payload, defined
 * locally to avoid a circular import with the contradiction module.
 * The full ContradictionVector type in
 * `src/core/contradiction/contradictionVector.ts` satisfies this shape
 * structurally.
 */
export interface ContradictionVectorPayload {
    type: string;
    severity: number;
    structuralDepth: number;
    frequency: number;
    recency: number;
    impactScore: number;
    candidateId: string;
    techniqueId?: string;
    source: string;
    goalSafe: string;
    scope: string;
    evidence: ReadonlyArray<string>;
    tags: ReadonlyArray<string>;
    recordedAt: number;
}

/** Structural CWE decision payload. */
export interface CweDecisionPayload {
    kind: string;
    salience: number;
    reason: string;
}

/** Structural RSG decision payload. */
export interface RsgDecisionPayload {
    strategyKind: string;
    scope: string;
    goalSafe: string;
    reason: string;
}

export class FailureMemorySystem {
    private rejectionLog: RejectedMutation[] = [];
    private retentionTimeMs: number = 5000; // Keep for 5s in PoC (simulate "long time")

    constructor() { }

    /**
     * Logs a failed mutation for later re-evaluation.
     * Phase B (OI-ECN-065): accepts optional contextVector + problemRef.
     * Problem-level rejections (e.g. GGMV-block) should pass both so
     * runMaintenance can detect state shift and requeue. Candidate-level
     * rejections (EUCE / gen-failed) can omit them — they are recorded
     * for audit only, not eligible for requeue.
     */
    public logRejection(
        description: string,
        reason: string,
        tags: string[],
        contextVector?: ContradictionVectorSnapshot,
        problemRef?: RejectedProblemSnapshot,
        opts?: { iwnfNoveltyScore?: number; iwnfImpactScore?: number; rejectionGate?: RejectionGate }
    ): void {
        const entry: RejectedMutation = {
            id: `rej_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            mutationDescription: description,
            rejectionReason: reason,
            contextTags: tags,
            timestamp: Date.now(),
            contextVector,
            problemRef,
            iwnfNoveltyScore: opts?.iwnfNoveltyScore,
            iwnfImpactScore: opts?.iwnfImpactScore,
            rejectionGate: opts?.rejectionGate,
        };
        this.rejectionLog.push(entry);
    }

    /**
     * VV.25: structured rejection routing per directive Phase 4 tag
     * taxonomy. Wraps `logRejection` with:
     *
     *   - Standard tag list:
     *       ['logic', `gate_${input.gate}`, 'contradiction_vector_stub', ...input.extraTags]
     *     The `contradiction_vector_stub` tag is mandatory and signals
     *     that Gap #10 (Contradiction Taxonomy) is unimplemented — the
     *     contradiction-vector field is a placeholder pending future
     *     Class C work.
     *
     *   - IWNF score notation appended to rejectionReason for audit.
     *
     *   - rejectionGate field on RejectedMutation for the report's CREH
     *     routing section.
     *
     * Per directive Critical clarification 3: "use honest placeholder
     * tags; do not fake full contradiction vectors; do not claim full
     * CREH implementation; record this as deferred Gap #10 / Gap #2
     * dependency."
     */
    public routeRejection(input: RouteRejectionInput): void {
        // VV.28 Phase 6: when a real ContradictionVector is provided, replace
        // the `contradiction_vector_stub` tag with vector-specific tags. When
        // no vector is provided, preserve VV.25 backward-compat behavior
        // (stub tag) so existing callers and tests continue to work unchanged.
        const baseTags = ['logic', `gate_${input.gate}`];
        if (input.contradictionVector === undefined) {
            baseTags.push('contradiction_vector_stub');
        } else {
            baseTags.push('contradiction_vector');
            baseTags.push(`contradiction_${input.contradictionVector.type}`);
        }
        if (input.cweDecision !== undefined) {
            baseTags.push(`cwe_${input.cweDecision.kind}`);
        }
        if (input.rsgDecision !== undefined) {
            baseTags.push(`rsg_${input.rsgDecision.strategyKind}`);
        }
        // VV.30: append sign-coded tags from the behavioral delta when
        // present. Sign-coded (positive | neutral | negative) — avoids
        // exposing numeric values into the tag taxonomy. The 5 primary
        // per-metric tags follow the same `<dimension>_<sign>` pattern
        // as other VV.28 tags.
        if (input.behavioralDelta !== undefined) {
            const d = input.behavioralDelta;
            baseTags.push(`delta_closure_${signOf(d.closureDelta)}`);
            baseTags.push(`delta_soundness_${signOf(d.soundnessDelta)}`);
            baseTags.push(`delta_contradiction_${signOf(d.contradictionDelta)}`);
            baseTags.push(`delta_novelty_${signOf(d.noveltyDelta)}`);
            baseTags.push(`delta_efficiency_${signOf(d.efficiencyDelta)}`);
        }
        const tags = input.extraTags ? [...baseTags, ...input.extraTags] : baseTags;

        let augmentedReason = input.reason;
        if (input.iwnfNoveltyScore !== undefined || input.iwnfImpactScore !== undefined) {
            const n = input.iwnfNoveltyScore !== undefined ? input.iwnfNoveltyScore.toFixed(2) : '?';
            const i = input.iwnfImpactScore !== undefined ? input.iwnfImpactScore.toFixed(2) : '?';
            augmentedReason += ` [iwnf novelty=${n}, impact=${i}]`;
        }
        if (input.contradictionVector !== undefined) {
            const v = input.contradictionVector;
            augmentedReason += ` [contradiction type=${v.type} sev=${v.severity.toFixed(2)} depth=${v.structuralDepth} freq=${v.frequency} impact=${v.impactScore.toFixed(2)} scope=${v.scope} goalSafe=${v.goalSafe}]`;
        }
        if (input.cweDecision !== undefined) {
            augmentedReason += ` [cwe ${input.cweDecision.kind} salience=${input.cweDecision.salience.toFixed(2)}]`;
        }
        if (input.rsgDecision !== undefined) {
            augmentedReason += ` [rsg ${input.rsgDecision.strategyKind} scope=${input.rsgDecision.scope} goalSafe=${input.rsgDecision.goalSafe}]`;
        }
        if (input.behavioralDelta !== undefined) {
            const d = input.behavioralDelta;
            augmentedReason += ` [delta closure=${d.closureDelta.toFixed(2)} sound=${d.soundnessDelta.toFixed(2)} contradiction=${d.contradictionDelta.toFixed(2)} novelty=${d.noveltyDelta.toFixed(2)} efficiency=${d.efficiencyDelta.toFixed(2)} library=${d.libraryImpactDelta.toFixed(2)} quarantine=${d.quarantineImpactDelta.toFixed(2)} deltaB=${d.deltaB.toFixed(2)}]`;
        }

        this.logRejection(
            `${input.candidateName} (${input.candidateRuleId})`,
            augmentedReason,
            tags,
            input.contextVector,
            input.problemRef,
            {
                iwnfNoveltyScore: input.iwnfNoveltyScore,
                iwnfImpactScore: input.iwnfImpactScore,
                rejectionGate: input.gate,
            },
        );

        // VV.36 — MAL: emit failure_memory_routed event as audit channel.
        // Best-effort; throw never propagates per MAL's INV-2. Lazy import
        // (via require) keeps failureMemory.ts self-contained for environments
        // that may not load the audit module.
        try {
            // eslint-disable-next-line @typescript-eslint/no-var-requires
            const { defaultMutationAuditLedger } = require('../audit/mutationAuditLedger');
            defaultMutationAuditLedger.append({
                eventKind: 'failure_memory_routed',
                surface: 'failure_memory',
                candidateId: input.candidateRuleId,
                decision: input.gate,
                reason: augmentedReason,
                inputsSummary: {
                    candidateName: input.candidateName,
                    contradictionType: input.contradictionVector?.type,
                    cweKind: input.cweDecision?.kind,
                    rsgKind: input.rsgDecision?.strategyKind,
                    hasDelta: input.behavioralDelta !== undefined,
                    iwnfNoveltyScore: input.iwnfNoveltyScore,
                    iwnfImpactScore: input.iwnfImpactScore,
                },
                outputsSummary: {
                    rejectionReason: augmentedReason,
                    tagCount: tags.length,
                },
                tags,
            });
        } catch {
            // INV-2: best-effort. Failures here never block routing.
        }
    }

    public getLogSize(): number {
        return this.rejectionLog.length;
    }

    /**
     * Count rejections whose contextTags contain the given tag.
     * Used by the GGMV deterministic unlock path to detect goal-family
     * failure accumulation (OI-ECN-043 Track 3-doc Phase A scaffold).
     *
     * Note: this is a proxy for contradiction-vector-clustering analysis.
     * Phase B (checkForReentry) now does state-shift detection directly
     * via contextVector snapshots; this tag-count interface remains as a
     * same-round fallback for the GGMV unlock path (within a single
     * runQueue pass, before runMaintenance fires between levels).
     */
    public countByTag(tag: string): number {
        return this.rejectionLog.filter(e => e.contextTags.includes(tag)).length;
    }

    /**
     * VV.33: count rejections whose contextTags contain ANY tag starting
     * with the given prefix. Used by active-steering context builders to
     * aggregate structured tag families (e.g., `contradiction_` for any
     * contradiction-type, `rsg_` for any RSG strategy kind, `cwe_` for
     * any CWE decision kind, `delta_` for any sign-coded delta tag).
     */
    public countByTagPrefix(prefix: string): number {
        return this.rejectionLog.filter(e =>
            e.contextTags.some(t => t.startsWith(prefix))
        ).length;
    }

    /**
     * VV.33: summarize recent contradiction types from the rejection log.
     * Returns an array of distinct `<type>` values (without the
     * `contradiction_` prefix) ordered by count descending. Audit-only:
     * the returned array is suitable for `MleSelectorState.recentContradictionTypes`.
     * `limit` caps the returned array length (default 8 = the
     * VV.28 8-type taxonomy max).
     */
    public summarizeContradictionTypes(limit: number = 8): ReadonlyArray<string> {
        const counts = new Map<string, number>();
        for (const entry of this.rejectionLog) {
            for (const tag of entry.contextTags) {
                if (tag.startsWith('contradiction_') && tag !== 'contradiction_vector' && tag !== 'contradiction_vector_stub') {
                    const type = tag.substring('contradiction_'.length);
                    counts.set(type, (counts.get(type) ?? 0) + 1);
                }
            }
        }
        return Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, limit)
            .map(([t]) => t);
    }

    /**
     * VV.33: summarize recent RSG strategy kinds from the rejection log.
     * Returns an array of distinct `<kind>` values (without the `rsg_`
     * prefix) ordered by count descending. Audit-only.
     */
    public summarizeRsgKinds(limit: number = 6): ReadonlyArray<string> {
        const counts = new Map<string, number>();
        for (const entry of this.rejectionLog) {
            for (const tag of entry.contextTags) {
                if (tag.startsWith('rsg_')) {
                    const kind = tag.substring('rsg_'.length);
                    counts.set(kind, (counts.get(kind) ?? 0) + 1);
                }
            }
        }
        return Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, limit)
            .map(([k]) => k);
    }

    /**
     * VV.33: summarize recent CWE decision kinds from the rejection log.
     * Returns an array of distinct `<kind>` values (without the `cwe_`
     * prefix) ordered by count descending. Audit-only.
     */
    public summarizeCweKinds(limit: number = 4): ReadonlyArray<string> {
        const counts = new Map<string, number>();
        for (const entry of this.rejectionLog) {
            for (const tag of entry.contextTags) {
                if (tag.startsWith('cwe_')) {
                    const kind = tag.substring('cwe_'.length);
                    counts.set(kind, (counts.get(kind) ?? 0) + 1);
                }
            }
        }
        return Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, limit)
            .map(([k]) => k);
    }

    /**
     * Phase B (OI-ECN-065): state-shift re-entry detection.
     *
     * Given the current contradiction-vector state, return rejections
     * whose stored context has materially diverged — i.e. enough has
     * changed that a retry may now succeed. Material divergence:
     *  - CE delta ≥ CE_DELTA_MIN (pressure rose or decayed)
     *  - Library grew by ≥ LIB_DELTA_MIN techniques (new composition
     *    material available)
     *  - Contradiction count changed (topology shift)
     *
     * Entries without a stored contextVector (legacy / candidate-level
     * rejections) are NOT eligible for re-entry and stay in the log.
     * Entries without a problemRef stay too — nothing to requeue.
     *
     * Re-entered entries are removed from the log; if a retry blocks
     * again it will be re-logged with the new current state, preventing
     * thrash.
     */
    public checkForReentry(current: ContradictionVectorSnapshot): RejectedMutation[] {
        const now = Date.now();
        const toReenter: RejectedMutation[] = [];
        const remaining: RejectedMutation[] = [];

        const CE_DELTA_MIN = 0.2;
        const LIB_DELTA_MIN = 1;
        const MIN_INCUBATION_MS = 100;

        for (const entry of this.rejectionLog) {
            // Guard: minimum incubation — don't retry what was just logged
            if (now - entry.timestamp < MIN_INCUBATION_MS) {
                remaining.push(entry);
                continue;
            }

            // Guard: eligibility — need both state vector and problem to retry
            if (!entry.contextVector || !entry.problemRef) {
                remaining.push(entry);
                continue;
            }

            const stored = entry.contextVector;
            const ceShift = Math.abs(current.contradictionEntropy - stored.contradictionEntropy) >= CE_DELTA_MIN;
            const libShift = (current.libraryTechniqueCount - stored.libraryTechniqueCount) >= LIB_DELTA_MIN;
            const contradictionShift = current.contradictionCount !== stored.contradictionCount;

            if (ceShift || libShift || contradictionShift) {
                toReenter.push(entry);
            } else {
                remaining.push(entry);
            }
        }

        this.rejectionLog = remaining;
        return toReenter;
    }
}

/**
 * VV.30: sign-coded label for a behavioral-delta metric. Used by
 * `routeRejection` to emit sign-coded tags into the rejection record's
 * tag taxonomy. Threshold ±0.05 chosen as a small dead-band so that
 * trivially-small floating-point noise around zero is reported as
 * 'neutral' rather than alternating positive / negative.
 */
function signOf(value: number): 'positive' | 'neutral' | 'negative' {
    if (!Number.isFinite(value)) return 'neutral';
    if (value > 0.05) return 'positive';
    if (value < -0.05) return 'negative';
    return 'neutral';
}
