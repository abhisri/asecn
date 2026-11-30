/**
 * Goal-Guarded Mutation Validator (GGMV)
 * 
 * Ensures mutations align with system goals. 
 * Supports dynamic goal mutation ONLY under strict contradiction entropy thresholds.
 */

import { SymbolicPressureRegulator } from './symbolicPressureRegulator';

export interface Goal {
    id: string;
    description: string;
    isImmutable: boolean;  // "Locked" goals
    entropyThresholdForMutation?: number; // CE required to unlock this goal
}

/**
 * Domain-specific discovery goals.
 *
 * Unlike the legacy GoalSpec (which contained oracle labels like 'MP', 'MT'),
 * these goals describe desired *system behaviors* without specifying which
 * rules should be discovered. The oracle-layer GoalSpec lives in poc_runner
 * for evaluation; these goals live in the governance layer for guidance.
 */
export interface DiscoveryGoal {
    id: string;
    description: string;
    /** Which curriculum levels this goal applies to */
    levels: number[];
    /** Minimum technique library size to consider this goal met */
    minTechniquesRequired: number;
    /** Minimum generalization score for techniques under this goal */
    minGeneralizationScore: number;
}

export class GoalGuard {
    private goals: Map<string, Goal> = new Map();
    private discoveryGoals: Map<string, DiscoveryGoal> = new Map();
    private spr: SymbolicPressureRegulator;
    private bootstrapThreshold: number;

    /**
     * @param spr - Symbolic Pressure Regulator for entropy checks
     * @param bootstrapThreshold - Minimum primitive count before goal locks engage.
     *   Below this count, all mutations are allowed unconditionally.
     *   Rationale: you can't protect system integrity when there's no system yet.
     */
    constructor(spr: SymbolicPressureRegulator, bootstrapThreshold: number = 2) {
        this.spr = spr;
        this.bootstrapThreshold = bootstrapThreshold;
    }

    public registerGoal(goal: Goal): void {
        this.goals.set(goal.id, goal);
    }

    /**
     * Checks if a mutation affecting a specific goal/primitive is allowed.
     */
    public isMutationAllowed(goalId: string, mutationDescription: string): boolean {
        const goal = this.goals.get(goalId);
        if (!goal) return true; // Unknown goal, assume allowed or handle otherwise

        if (!goal.isImmutable) return true; // Mutable goals are always open

        // BOOTSTRAP EXEMPTION: Can't protect a system that doesn't exist yet.
        // If primitive count is below threshold, allow all mutations unconditionally.
        const primitiveCount = this.spr.getPrimitiveCount?.() ?? 0;
        if (primitiveCount < this.bootstrapThreshold) {
            console.log(`[GGMV] BOOTSTRAP: allowing mutation (${primitiveCount} primitives < threshold ${this.bootstrapThreshold})`);
            return true;
        }

        // If goal is immutable, check if pressure is high enough to unlock it
        if (goal.entropyThresholdForMutation !== undefined) {
            const currentEntropy = this.spr.getContradictionEntropy();

            if (currentEntropy > goal.entropyThresholdForMutation) {
                console.log(`[GGMV] UNLOCKING goal '${goal.id}' due to high entropy (${currentEntropy} > ${goal.entropyThresholdForMutation})`);
                return true;
            }
        }

        // Otherwise, blocked
        console.log(`[GGMV] BLOCKED mutation on locked goal '${goal.id}': ${mutationDescription}`);
        return false;
    }

    // ─────────────────────────────────────────────────────────
    // Discovery Goal Management
    // ─────────────────────────────────────────────────────────

    public registerDiscoveryGoal(goal: DiscoveryGoal): void {
        this.discoveryGoals.set(goal.id, goal);
    }

    /**
     * Get the discovery goal applicable to a given level.
     * Returns the most specific goal (narrowest level range) if multiple match.
     */
    public getDiscoveryGoalForLevel(level: number): DiscoveryGoal | undefined {
        let bestMatch: DiscoveryGoal | undefined;
        let bestSpecificity = Infinity;

        for (const goal of this.discoveryGoals.values()) {
            if (goal.levels.includes(level)) {
                if (goal.levels.length < bestSpecificity) {
                    bestMatch = goal;
                    bestSpecificity = goal.levels.length;
                }
            }
        }
        return bestMatch;
    }

    /**
     * Check whether a discovery goal is satisfied given current state.
     */
    public isDiscoveryGoalMet(
        goalId: string,
        techniqueCount: number,
        avgGeneralizationScore: number
    ): boolean {
        const goal = this.discoveryGoals.get(goalId);
        if (!goal) return false;
        return techniqueCount >= goal.minTechniquesRequired
            && avgGeneralizationScore >= goal.minGeneralizationScore;
    }

    /**
     * Get all registered discovery goals.
     */
    public getDiscoveryGoals(): DiscoveryGoal[] {
        return Array.from(this.discoveryGoals.values());
    }
}
