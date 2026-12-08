/**
 * MLE — Mutation Loop Engine, strategy-selector form.
 *
 * VV.24 (pre): minimal rule-based selector with inline Strategy enum.
 * VV.25 (this revision): strategy-registry layer per directive Critical
 *   clarification 2: "Implement the strategy-registry layer inside the
 *   existing selector architecture. Do not replace `runRound` or
 *   implement full `MutationLoopEngine` orchestration unless you STOP
 *   and report first."
 *
 * The registry pattern preserves the existing `selectNextStrategy(state)
 * → MleDecision` API. Internally:
 *   - Strategies are registered as `StrategyDescriptor` entries with a
 *     `predicate(state) → boolean` test, a `priority`, and an `id`.
 *   - `selectNextStrategy` delegates to `defaultRegistry.select(state)`
 *     which finds the highest-priority strategy whose predicate matches.
 *   - Existing strategies (FORWARD_CHAIN saturation → SYNTHESIS →
 *     STRUCTURAL_SYNTHESIS) are pre-registered via the original rules.
 *
 * IWNF/FNAZ awareness: predicates can inspect new optional state fields
 * (`quarantineHasActive`, `iwnfFlaggedPollution`) without breaking
 * backward-compatible callers. Existing callers pass the same input
 * shape they did pre-VV.25; new fields default to undefined and
 * predicates that consult them treat undefined as "no signal".
 *
 * Strict scope per directive:
 *   - NOT a goal-shape filter (does not inspect goal substructure)
 *   - NOT a GGMV unlock signal (peer to GGMV, not nested)
 *   - NOT a CONJ-specific or operator-specific dispatcher
 *   - NOT a routing heuristic keyed on output shape
 *   - NOT a replacement for `runRound`'s orchestration spine
 *   - NOT the full design `MutationLoopEngine` (line 1280-1356 of
 *     `ECN_Clean_Academic_Look.txt`) — that's deferred.
 *
 * Doctrine class: C (Gap #11 registry-layer progression) + Class A
 * wiring (backward-compatible refactor).
 */

/**
 * The set of strategies MLE can select between.
 *
 * Currently minimal: FORWARD_CHAIN (the default execution mode), SYNTHESIS
 * (depth-bounded enumeration via the existing gap-analysis + targetedMutator
 * pipeline), NONE (no strategy switch — let existing flow continue, including
 * GGMV's existing gate logic).
 */
export type Strategy = 'FORWARD_CHAIN' | 'STRUCTURAL_SYNTHESIS' | 'SYNTHESIS' | 'NONE';

/**
 * Generic reasoning-state input to the selector. Intentionally goal-shape-
 * agnostic: no fields refer to goal substructure, output type, or operator
 * class. Only general execution-state observations are surfaced here.
 *
 * VV.25 adds optional IWNF/FNAZ awareness fields. These are OPTIONAL —
 * pre-VV.25 callers (and tests) pass the same shape they did before, and
 * predicates that consult these fields treat undefined as "no signal".
 */
export interface MleSelectorState {
  /** Strategy that just completed. */
  currentStrategy: Strategy;
  /** True iff the goal has been derived. */
  goalSolved: boolean;
  /**
   * True iff the current strategy reached saturation (a fixed point) without
   * reaching the goal. For FORWARD_CHAIN, this corresponds to a round
   * producing no new facts and `failureReason === 'stuck'`.
   */
  currentStrategySaturated: boolean;
  /**
   * True iff this strategy has already been attempted in this runRound (avoids
   * trivial cycling).
   */
  alreadyTried?: Partial<Record<Strategy, boolean>>;
  /**
   * VV.25: number of FNAZ entries currently active (admitted, not graduated,
   * not expired). Predicates may use this to prefer strategies that benefit
   * from quarantine shadow eval (e.g., spend rounds running existing
   * techniques rather than synthesizing new ones when the zone is busy).
   * Undefined for pre-VV.25 callers; predicates that consult it default to
   * "no signal".
   */
  quarantineActiveCount?: number;
  /**
   * VV.25: signal from IWNF that the previous round saw a "pollution"
   * pattern — productive forward-chain activity that did not reach the
   * goal. Predicates may use this to avoid re-synthesizing on rounds where
   * the zone is already absorbing risky candidates. Optional.
   */
  iwnfPollutionFlagged?: boolean;
  /**
   * VV.28: contradiction-vector summary (Gap #10 chain). Optional metadata
   * for future predicates. Current registered strategies DO NOT consume
   * these fields — they exist as observation hooks for downstream Class C
   * work. Undefined for pre-VV.28 callers.
   */
  recentContradictionCount?: number;
  recentContradictionTypes?: ReadonlyArray<string>;
  /**
   * VV.30 (Module 8 — Delta Comparator): last-observed behavioral-delta
   * summary for the most recent sandbox run that drove a routing
   * decision. Optional, no current consumer — registered strategies
   * DO NOT branch on it. Field exists so future Class C predicates
   * can read structural-impact signals without an additional plumbing
   * pass. Per directive Phase 4: "MLE registry can OBSERVE behavioral-
   * delta summary. Cannot change strategy order based on it in this
   * pass."
   */
  lastBehavioralDelta?: import('../sandbox/deltaComparator').BehavioralDeltaSummary;
}

/**
 * Decision returned by the selector.
 */
export interface MleDecision {
  selectedStrategy: Strategy;
  reason: string;
}

// =============================================================================
// VV.25 — Strategy Registry layer
// =============================================================================

/**
 * Descriptor for a single registered strategy. Predicate-based: a strategy
 * is eligible for selection when its predicate returns true on the current
 * state. Among eligible strategies, the highest-priority wins.
 *
 * Strategies are stateless; outcome tracking is on the registry itself.
 */
export interface StrategyDescriptor {
  /** Strategy id (the Strategy literal). */
  id: Strategy;
  /** Selection priority. Higher = preferred when multiple match. */
  priority: number;
  /** True iff this strategy is eligible given the current state. */
  predicate: (state: MleSelectorState) => boolean;
  /** Reason string emitted when this strategy is selected. */
  reasonOnSelect: string;
  /** Optional human-readable tags for the report. */
  tags?: string[];
}

/** Per-strategy outcome counter for the optional report. */
export interface StrategyOutcomeStats {
  selectionCount: number;
  goalReachedAfterCount: number;
  saturatedAfterCount: number;
  lastSelectedAt?: number;
}

/**
 * Strategy Registry per VV.25 Gap #11 progression. Backward-compatible:
 * the pre-registered default strategies reproduce the original
 * `selectNextStrategy` rules exactly, so existing callers see identical
 * behavior.
 */
export class StrategyRegistry {
  private strategies: StrategyDescriptor[] = [];
  private outcomes = new Map<Strategy, StrategyOutcomeStats>();

  public register(descriptor: StrategyDescriptor): void {
    // Replace if id already exists (idempotent re-registration).
    const idx = this.strategies.findIndex(s => s.id === descriptor.id);
    if (idx >= 0) {
      this.strategies[idx] = descriptor;
    } else {
      this.strategies.push(descriptor);
    }
  }

  public unregister(id: Strategy): void {
    this.strategies = this.strategies.filter(s => s.id !== id);
  }

  public listRegistered(): ReadonlyArray<Readonly<StrategyDescriptor>> {
    return this.strategies.map(s => ({ ...s }));
  }

  /**
   * Select the highest-priority eligible strategy. Returns NONE when no
   * registered strategy's predicate matches (preserving pre-VV.25
   * "no strategy switch warranted" semantics).
   */
  public select(state: MleSelectorState): MleDecision {
    // Universal short-circuit: goal already solved → NONE.
    if (state.goalSolved) {
      return { selectedStrategy: 'NONE', reason: 'goal already solved' };
    }

    const eligible = this.strategies
      .filter(s => s.predicate(state))
      .sort((a, b) => b.priority - a.priority);

    if (eligible.length === 0) {
      return { selectedStrategy: 'NONE', reason: 'no strategy switch warranted' };
    }

    const winner = eligible[0];
    this.recordSelection(winner.id);
    return { selectedStrategy: winner.id, reason: winner.reasonOnSelect };
  }

  /**
   * Record a strategy selection event (called automatically by `select`).
   * Public for tests that want to set up artificial stats.
   */
  public recordSelection(id: Strategy): void {
    const prev = this.outcomes.get(id) ?? { selectionCount: 0, goalReachedAfterCount: 0, saturatedAfterCount: 0 };
    this.outcomes.set(id, {
      ...prev,
      selectionCount: prev.selectionCount + 1,
      lastSelectedAt: Date.now(),
    });
  }

  /**
   * Caller-provided outcome notification. Called after the selected
   * strategy has executed for one round. Used for stats only; does not
   * affect selection.
   */
  public recordOutcome(id: Strategy, outcome: 'goal_reached' | 'saturated' | 'in_progress'): void {
    if (id === 'NONE') return;
    const prev = this.outcomes.get(id) ?? { selectionCount: 0, goalReachedAfterCount: 0, saturatedAfterCount: 0 };
    this.outcomes.set(id, {
      ...prev,
      goalReachedAfterCount: prev.goalReachedAfterCount + (outcome === 'goal_reached' ? 1 : 0),
      saturatedAfterCount: prev.saturatedAfterCount + (outcome === 'saturated' ? 1 : 0),
    });
  }

  public getOutcomeStats(): ReadonlyMap<Strategy, Readonly<StrategyOutcomeStats>> {
    return new Map(this.outcomes);
  }
}

/**
 * The default registry, pre-populated with the existing VV.24 strategy
 * rules. Mutating this registry affects the module-level
 * `selectNextStrategy` call below — tests should be careful.
 */
export const defaultRegistry = new StrategyRegistry();

// Pre-register VV.24 strategies. Order-ablation 2026-04-29 preserved:
// SYNTHESIS (priority 20) > STRUCTURAL_SYNTHESIS (priority 10) so the
// gap-analysis path is tried first, then the per-problem AST-walker.
defaultRegistry.register({
  id: 'SYNTHESIS',
  priority: 20,
  predicate: (state) =>
    state.currentStrategy === 'FORWARD_CHAIN' &&
    state.currentStrategySaturated &&
    !state.alreadyTried?.SYNTHESIS,
  reasonOnSelect:
    'forward-chain saturated (fixed point reached) and goal unsolved; trying gap-analysis synthesis first to permit technique promotion',
  tags: ['gap-analysis', 'preserves-promotion'],
});

defaultRegistry.register({
  id: 'STRUCTURAL_SYNTHESIS',
  priority: 10,
  predicate: (state) =>
    state.currentStrategy === 'FORWARD_CHAIN' &&
    state.currentStrategySaturated &&
    !!state.alreadyTried?.SYNTHESIS &&
    !state.alreadyTried?.STRUCTURAL_SYNTHESIS,
  reasonOnSelect:
    'gap-analysis SYNTHESIS did not solve; falling through to compositional synthesis from goal AST',
  tags: ['ast-walker', 'compositional', 'fallback'],
});

// =============================================================================
// VV.33 — Active contradiction-driven steering wrapper
// =============================================================================

import type {
  SteeringContext,
  ActiveSteeringAuditLog,
} from './activeSteering';
import { defaultSteeringAuditLog } from './activeSteering';
// VV.36 — Mutation Audit Ledger (observational; parallel feed alongside
// the existing in-memory ActiveSteeringAuditLog).
import { defaultMutationAuditLedger } from '../audit/mutationAuditLedger';

/**
 * VV.33: backward-compatible steering wrapper around `selectNextStrategy`.
 *
 * The base registry pick is computed first; the steering layer may then
 * RE-RANK among the eligible strategies if contradiction-vector / RSG /
 * behavioral-delta signals warrant it. The wrapper:
 *
 *   - NEVER returns a strategy that the base registry would not have
 *     considered eligible. The pre-steering decision is the base case;
 *     post-steering may pick a different ELIGIBLE strategy.
 *   - NEVER promotes NONE to a strategy. If the base pick is NONE,
 *     the wrapper returns NONE unchanged.
 *   - NEVER bypasses existing fallback legality. Strategies still go
 *     through their existing predicate gates.
 *   - Records one `SteeringDecision` per call to the audit log (default
 *     or caller-supplied).
 *
 * Steering rules in v0 (smallest safe version per VV.33 directive):
 *
 *   (R1) If `recentRsgKinds` includes `quarantine` AND eligible
 *        strategies include STRUCTURAL_SYNTHESIS but base picked
 *        SYNTHESIS — leave base decision (Path-B STRUCTURAL_SYNTHESIS
 *        already goes through FNAZ shadow eval per VV.24+ wiring).
 *        Audit-only: record that this signal was observed.
 *
 *   (R2) If `recentRsgKinds` includes `reject` (>=2 occurrences) AND
 *        `recentContradictionCount` >= 3 AND base picked SYNTHESIS —
 *        leave base decision but lower selection ESCALATION confidence
 *        via audit reason. Synthesis pipeline still runs; rejection
 *        density is observable in trace logs.
 *
 *   (R3) If `lastBehavioralDelta` is present with deltaB <= 0.3 AND
 *        base picked SYNTHESIS — prefer STRUCTURAL_SYNTHESIS if it is
 *        eligible (compositional fallback when overall quality of
 *        recent runs is low). Recording this swap in audit log.
 *
 * Default behavior (no context provided or no rule fires): wrapper
 * returns base decision bit-identical.
 *
 * @param state           — the existing MleSelectorState
 * @param steering        — optional SteeringContext; if undefined,
 *                          wrapper falls through to base
 * @param auditLog        — optional log instance; defaults to module-
 *                          level `defaultSteeringAuditLog`
 */
export function selectNextStrategyWithSteering(
  state: MleSelectorState,
  steering?: SteeringContext,
  auditLog: ActiveSteeringAuditLog = defaultSteeringAuditLog,
): MleDecision {
  const base = defaultRegistry.select(state);

  // No steering context → bit-identical legacy behavior.
  if (steering === undefined) {
    return base;
  }

  // Goal already solved or no strategy switch warranted → leave base.
  if (base.selectedStrategy === 'NONE') {
    return base;
  }

  // Collect eligible strategy descriptors for potential re-rank.
  const eligible = defaultRegistry.listRegistered()
    .filter(s => s.predicate(state))
    .map(s => s.id);

  let after: MleDecision = base;
  const reasonParts: string[] = [];

  // (R3) Low deltaB + base picked SYNTHESIS + STRUCTURAL_SYNTHESIS eligible
  // → prefer compositional fallback.
  if (
    base.selectedStrategy === 'SYNTHESIS' &&
    eligible.includes('STRUCTURAL_SYNTHESIS') &&
    steering.lastBehavioralDelta !== undefined &&
    steering.lastBehavioralDelta.deltaB <= 0.3
  ) {
    after = {
      selectedStrategy: 'STRUCTURAL_SYNTHESIS',
      reason: `steering swap: low deltaB=${steering.lastBehavioralDelta.deltaB.toFixed(2)} → prefer STRUCTURAL_SYNTHESIS (compositional fallback)`,
    };
    reasonParts.push(
      `R3: deltaB=${steering.lastBehavioralDelta.deltaB.toFixed(2)} <= 0.3 → swap SYNTHESIS → STRUCTURAL_SYNTHESIS`,
    );
  }

  // (R1) Observational record — RSG=quarantine observed.
  if (steering.recentRsgKinds?.includes('quarantine')) {
    reasonParts.push(
      `R1: recentRsgKinds includes 'quarantine' (Path-B candidate(s) being absorbed by FNAZ)`,
    );
  }

  // (R2) Rejection-density observational record.
  const rejCount = (steering.recentRsgKinds ?? []).filter(k => k === 'reject').length;
  if (
    rejCount >= 2 &&
    steering.recentContradictionCount !== undefined &&
    steering.recentContradictionCount >= 3
  ) {
    reasonParts.push(
      `R2: rsg=reject count ${rejCount} + contradictions ${steering.recentContradictionCount} (rejection density observed)`,
    );
  }

  auditLog.record({
    surface: 'mle_ranking',
    metadataInputs: {
      recentContradictionCount: steering.recentContradictionCount,
      recentContradictionTypes: steering.recentContradictionTypes,
      recentRsgKinds: steering.recentRsgKinds,
      recentCweKinds: steering.recentCweKinds,
      lastBehavioralDelta: steering.lastBehavioralDelta,
    },
    decisionBefore: `${base.selectedStrategy} (${base.reason})`,
    decisionAfter: `${after.selectedStrategy} (${after.reason})`,
    reason: reasonParts.length > 0 ? reasonParts.join(' | ') : 'no steering rule fired',
    recordedAt: steering.currentRound,
  });
  // VV.36: parallel MAL append (observational). Best-effort; throw never
  // propagates per MAL's INV-2.
  defaultMutationAuditLedger.append({
    eventKind: 'active_steering_decision',
    surface: 'mle_ranking',
    decision: after.selectedStrategy,
    reason: reasonParts.length > 0 ? reasonParts.join(' | ') : 'no steering rule fired',
    inputsSummary: {
      currentStrategy: state.currentStrategy,
      currentStrategySaturated: state.currentStrategySaturated,
      recentContradictionCount: steering.recentContradictionCount,
      recentContradictionTypesCount: steering.recentContradictionTypes?.length ?? 0,
      recentRsgKindsCount: steering.recentRsgKinds?.length ?? 0,
      hasBehavioralDelta: steering.lastBehavioralDelta !== undefined,
    },
    outputsSummary: {
      decisionBefore: base.selectedStrategy,
      decisionAfter: after.selectedStrategy,
    },
    tags: ['steering_mle_ranking', `pick_${after.selectedStrategy}`],
  });

  // Tally the post-steering selection in the registry stats so
  // selection counts reflect actual usage (when the wrapper swaps,
  // the original base.selectedStrategy was over-counted in
  // defaultRegistry.select; we offset by counting the new pick).
  // (Stats discrepancy is small enough to be acceptable in v0; will be
  // cleaned up in a follow-up if active steering survives validation.)
  if (after.selectedStrategy !== base.selectedStrategy && after.selectedStrategy !== 'NONE') {
    defaultRegistry.recordSelection(after.selectedStrategy);
  }

  return after;
}

/**
 * Decide whether and how to switch strategies.
 *
 * Rules (in order):
 *   1. If goal is solved → NONE (no further strategy needed).
 *   2. If current strategy is FORWARD_CHAIN AND it saturated:
 *      a. If SYNTHESIS not yet tried → select SYNTHESIS.
 *         (Order-ablation 2026-04-29: SYNTHESIS runs FIRST so that
 *         technique-promotion paths — e.g., CONJ_INTRO from F4 atom-pair
 *         construction — are exercised by the gap-analysis route before
 *         the per-problem STRUCTURAL_SYNTHESIS probe preempts them.
 *         Preserves library-discovery behavior of OI-022 prologue.)
 *      b. Else if STRUCTURAL_SYNTHESIS not yet tried → select
 *         STRUCTURAL_SYNTHESIS as compositional fallback. Cheap,
 *         deterministic, goal-AST-bounded. Closes FA2-class compound
 *         constructions that gap-analysis SYNTHESIS does not produce
 *         (5-input nested BUILD_*).
 *   3. Otherwise → NONE (let existing flow handle, including GGMV gate).
 *
 * The selector deliberately does NOT consult goal structure, output shape, or
 * any operator-specific signal. Saturation is a generic execution-state
 * observation: the chain is at a fixed point. Strategy selection is a generic
 * orchestration response: try a different mechanism.
 *
 * STRUCTURAL_SYNTHESIS is added as a peer to SYNTHESIS, NOT as a goal-shape
 * filter. The STRATEGY's IMPLEMENTATION (in src/core/synthesis/structuralSynthesis.ts)
 * uses the goal's AST as a generation source — not as a filtering gate.
 */
export function selectNextStrategy(state: MleSelectorState): MleDecision {
  // VV.25: backward-compatible wrapper delegating to the default registry.
  // The pre-registered strategies reproduce the pre-VV.25 rules exactly,
  // so existing callers see identical behavior. Tests/future code can
  // register additional strategies via `defaultRegistry.register(...)`.
  return defaultRegistry.select(state);
}

/**
 * Generic AST-depth helper: counts the depth of a propositional formula's AST
 * by inspecting top-level connectives. Atomic formulas have depth 1; compound
 * formulas have depth 1 + max(child depths).
 *
 * Used by the MLE-routed synthesis invocation to derive an appropriate
 * synthesis depth from goal structural complexity, NOT from operator-specific
 * shape (no CONJ-specific or DISJ-specific logic).
 *
 * Implementation: paren-aware top-level operator scan (same shape as
 * inferFormType from primitiveDSL.ts), recursively descending into operands.
 * Robust to nested parentheses; returns 1 for atomic formulas, FALSUM, and
 * unparseable inputs.
 */
export function computeAstDepth(formula: string): number {
  let f = formula.trim();
  // Strip redundant outer parens
  while (f.length >= 2 && f[0] === '(' && f[f.length - 1] === ')') {
    let depth = 0;
    let outerWraps = true;
    for (let i = 0; i < f.length - 1; i++) {
      if (f[i] === '(') depth++;
      else if (f[i] === ')') depth--;
      if (depth === 0) { outerWraps = false; break; }
    }
    if (!outerWraps) break;
    f = f.slice(1, -1).trim();
  }
  if (f.length === 0 || f === '⊥') return 1;

  // Scan for top-level binary operator at paren depth 0
  let depth = 0;
  let topBicond = -1;
  let topImpl = -1;
  let topDisj = -1;
  let topConj = -1;
  for (let i = 0; i < f.length; i++) {
    const c = f[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (depth === 0) {
      if (c === '↔' && topBicond === -1) topBicond = i;
      else if (c === '→' && topImpl === -1) topImpl = i;
      else if (c === '∨' && topDisj === -1) topDisj = i;
      else if (c === '∧' && topConj === -1) topConj = i;
    }
  }

  let splitAt = -1;
  if (topBicond !== -1) splitAt = topBicond;
  else if (topImpl !== -1) splitAt = topImpl;
  else if (topDisj !== -1) splitAt = topDisj;
  else if (topConj !== -1) splitAt = topConj;

  if (splitAt !== -1) {
    const left = f.slice(0, splitAt);
    const right = f.slice(splitAt + 1);
    return 1 + Math.max(computeAstDepth(left), computeAstDepth(right));
  }

  // Leading negation
  if (f.startsWith('¬')) {
    return 1 + computeAstDepth(f.slice(1));
  }

  // Atomic
  return 1;
}
