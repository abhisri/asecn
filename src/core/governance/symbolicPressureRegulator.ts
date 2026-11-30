/**
 * Symbolic Pressure Regulator (SPR)
 * 
 * Prevents uncontrolled symbolic mutation that destabilizes reasoning.
 * Acts like a governor: when contradiction rate is too high, ECN slows itself down.
 */

import { ContradictionEngine } from '../contradiction/contradictionEngine';

export class SymbolicPressureRegulator {
    private contradictionEngine: ContradictionEngine;
    private totalPrimitives: number = 0;
    private mutationThreshold: number = 0.5; // Configurable
    private entropyHistory: number[] = [];
    private sampledRoundIds: Set<string> = new Set();

    constructor(contradictionEngine: ContradictionEngine) {
        this.contradictionEngine = contradictionEngine;
    }

    /**
     * Updates the count of total primitives in the system.
     * This is the denominator for entropy calculation.
     */
    public updatePrimitiveCount(count: number): void {
        this.totalPrimitives = count;
    }

    /** Returns the current primitive count (used by GoalGuard for bootstrap check) */
    public getPrimitiveCount(): number {
        return this.totalPrimitives;
    }

    /**
     * Calculates current Contradiction Entropy (CE)
     * CE = active_contradictions / total_primitives
     */
    public getContradictionEntropy(): number {
        if (this.totalPrimitives === 0) return 0;

        const contradictions = this.contradictionEngine.getContradictions();
        return contradictions.length / this.totalPrimitives;
    }

    /**
     * Sample CE exactly once for a caller-owned round identity.
     *
     * Reads remain pure; only this explicit operation affects the trend used
     * by shouldTriggerRestCycle(). Repeating diagnostics for the same round is
     * idempotent and therefore cannot alter governance.
     */
    public sampleEntropy(roundId: string | number): number {
        const key = String(roundId);
        const entropy = this.getContradictionEntropy();
        if (this.sampledRoundIds.has(key)) return entropy;

        this.sampledRoundIds.add(key);
        this.entropyHistory.push(entropy);
        if (this.entropyHistory.length > 100) this.entropyHistory.shift();
        if (this.sampledRoundIds.size > 200) {
            const oldest = this.sampledRoundIds.values().next().value as string | undefined;
            if (oldest !== undefined) this.sampledRoundIds.delete(oldest);
        }
        return entropy;
    }

    /**
     * Determines if mutation should be allowed based on current pressure.
     * Returns a probability (0.0 to 1.0) of allowing mutation.
     */
    public getMutationPermissionProbability(): number {
        const ce = this.getContradictionEntropy();

        if (ce < 0.2) {
            // Low pressure: Encourage exploration
            return 1.0;
        } else if (ce < this.mutationThreshold) {
            // Moderate pressure: Linear backoff
            return 1.0 - ((ce - 0.2) / (this.mutationThreshold - 0.2));
        } else {
            // Critical pressure: Throttle completely, or very low probability
            return 0.05; // Emergency brake
        }
    }

    /**
     * Checks if the system needs a "Rest Cycle" (consolidation only, no mutation)
     */
    public shouldTriggerRestCycle(): boolean {
        // If entropy is rising sharply (last 3 points increasing)
        if (this.entropyHistory.length < 3) return false;

        const h = this.entropyHistory;
        const len = h.length;
        return h[len - 1] > h[len - 2] && h[len - 2] > h[len - 3] && h[len - 1] > 0.3;
    }

    /** Test/report surface: a detached snapshot, never the mutable history. */
    public getEntropyHistory(): ReadonlyArray<number> {
        return [...this.entropyHistory];
    }
}
