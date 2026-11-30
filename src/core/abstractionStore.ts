/**
 * Abstraction Store — cross-problem structural reuse (Phase 8, OI-ECN-076,
 * 2026-04-18).
 *
 * Records which technique transformation types were productive on each
 * canonical-form (premises → conclusion) shape, then guides future reasoning
 * on alpha-equivalent problems by injecting a scoring prior (NOT a solver
 * shortcut). The reasoning engine still drives derivation; the store only
 * tilts top-K selection toward techniques that worked on structurally-similar
 * problems before.
 *
 * Design constraints (per Phase 8 spec):
 *   - No hardcoded solutions
 *   - No direct shortcut solving
 *   - No bypassing discovery or reasoning
 *   - Deterministic
 *   - Structural (alpha-invariant) matching, not identifier-based
 *
 * Integration points:
 *   - DiscoveryLoop.runRound calls `match(problem)` before reasoning, passes
 *     productive-types to ReasoningEngine via EfficiencyState.
 *   - ReasoningEngine.scoreCombination adds +PATTERN_ASSIST_BONUS (5) for
 *     combos using techniques whose transformationType is in matchedProductiveTypes.
 *   - After a successful runRound, DiscoveryLoop calls `collect(problem,
 *     productiveTypes)` to update the store.
 *
 * Lifecycle: in-memory per DiscoveryLoop instance. Future work could persist
 * to disk; out of scope for Phase 8.
 */

import { TransformationType } from './gapAnalyzer';
import { canonicalKey } from './canonical';

/**
 * One stored pattern: canonical-key keyed record of what transformation
 * types have been productive on this shape. problemsSolved counts hits
 * (diagnostic / instrumentation only); firstSeenAt is a timestamp for
 * audit trail.
 */
export interface StoredPattern {
  key: string;
  productiveTechniqueTypes: Set<TransformationType>;
  problemsSolved: number;
  firstSeenAt: number;
  lastMatchedAt?: number;
}

export class AbstractionStore {
  private patterns: Map<string, StoredPattern> = new Map();

  /**
   * Derive the canonical key for a (premises, conclusion) pair. Uses
   * canonical.ts:canonicalKey which applies alpha-renaming + AC-flattening,
   * so `[A, A→B]⊢B` and `[P, P→Q]⊢Q` collapse to the same key. That's the
   * "structural reuse" primitive.
   */
  keyFor(premises: string[], conclusion: string): string {
    return canonicalKey(premises, conclusion);
  }

  /**
   * Look up whether we've seen an alpha-equivalent problem before. Returns
   * undefined if no match. Marking `lastMatchedAt` is mutation but it's
   * diagnostic only (not used by scoring).
   */
  match(premises: string[], conclusion: string): StoredPattern | undefined {
    const key = this.keyFor(premises, conclusion);
    const hit = this.patterns.get(key);
    if (hit) hit.lastMatchedAt = Date.now();
    return hit;
  }

  /**
   * Record a successful solve: merge productive technique types into the
   * stored pattern (or create a new entry). Idempotent — multiple solves of
   * the same shape reinforce existing entries rather than create duplicates.
   */
  collect(premises: string[], conclusion: string, productiveTypes: Set<TransformationType>): void {
    const key = this.keyFor(premises, conclusion);
    const existing = this.patterns.get(key);
    if (existing) {
      for (const t of productiveTypes) existing.productiveTechniqueTypes.add(t);
      existing.problemsSolved++;
    } else {
      this.patterns.set(key, {
        key,
        productiveTechniqueTypes: new Set(productiveTypes),
        problemsSolved: 1,
        firstSeenAt: Date.now()
      });
    }
  }

  /** Number of stored patterns (diagnostic only). */
  size(): number {
    return this.patterns.size;
  }

  /** All stored patterns (diagnostic / inspection). */
  all(): StoredPattern[] {
    return Array.from(this.patterns.values());
  }

  /** Clear the store (tests and tooling). */
  clear(): void {
    this.patterns.clear();
  }
}
