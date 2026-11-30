/**
 * GGMV ContextLedger — VV.52 Stage 1.
 *
 * Bookkeeping for the positive-assumption sub-discharge mechanism.
 * The ledger holds a stack of `AssumptionContext` records, each
 * representing a temporary local scope opened by the GGMV Stage 1 hook
 * in `discoveryLoop.ts`. The actual inner reasoning is performed by
 * recursive `runRound` calls (so derived facts naturally stay scoped to
 * each inner-call frame); the ledger is responsible for:
 *
 *   1. Generating context IDs (for MAL correlation).
 *   2. Tracking the open/closed/failed status of each context.
 *   3. Enforcing depth and active-context bounds.
 *   4. Exposing parent-context fact visibility (for downstream tooling).
 *   5. Refusing mutations on closed/failed contexts.
 *
 * What this module does NOT do:
 *   - It does NOT run the inner derivation pipeline. (That's
 *     `discoveryLoop.runRound` called recursively by the GGMV hook.)
 *   - It does NOT call the verifier. (That's the GGMV hook's job before
 *     accepting a discharge.)
 *   - It does NOT modify the technique library or any global fact set.
 *     Local facts are quarantined to per-context Sets; only the
 *     Z3-verified discharged implication propagates outward, and even
 *     that propagation happens in the GGMV hook, not here.
 *
 * Per `core/GGMV_DESIGN_AUDIT.md` §5.1 (Stage 1 design questions) and
 * `core/VV52_GGMV_STAGE1_IMPLEMENTATION_MAP.md` Q1-Q15.
 *
 * Scope — STRICT (per VV.52 directive §"Hard stops"):
 *   - NO Pigeonhole case-splitting in this module. (Stage 2.)
 *   - NO full SubgoalQueue. (Stage 3.)
 *   - NO depth-cap calibration tuning. (Stage 4.)
 *   - NO FOL / modal / Schema-Cluster / FOE / Path 2 / anti-unification.
 *   - NO verifier bypass.
 *   - NO global assumption leakage.
 *
 * Naming clarification (per audit §3):
 *   This module's `[ggmv_stage1]` MAL tag and the existing
 *   `src/core/governance/goalGuard.ts` `[GGMV]` console-log tag refer to
 *   DIFFERENT things. `goalGuard.ts` is a goal-mutation permission gate.
 *   This module is the FIRST IMPLEMENTATION of true GGMV /
 *   recursive subgoal decomposition. They live in different directories
 *   and operate at different layers. Both can coexist on trunk.
 */

// =============================================================================
// CONTEXT ID GENERATION
// =============================================================================

/**
 * Per-process counter for deterministic-within-a-process context IDs.
 * Timestamp prefix gives uniqueness across processes; counter suffix
 * gives ordering within a process. Test code can `setContextIdCounter`
 * to reset for reproducibility.
 */
let _contextIdCounter = 0;

export function generateContextId(): string {
  return `ggmv_ctx_${Date.now()}_${++_contextIdCounter}`;
}

/** Test-only — resets the within-process counter. */
export function _resetContextIdCounter(): void {
  _contextIdCounter = 0;
}

// =============================================================================
// TYPES
// =============================================================================

export type ContextStatus = 'open' | 'closed' | 'failed';

export interface AssumptionContext {
  /** Generated context id (unique within process). */
  id: string;
  /** Parent context id (undefined = top-level). */
  parentId?: string;
  /** The positive hypothesis formula introduced by this context. */
  assumption: string;
  /** Facts derived under this context's scope (and possibly ancestors). */
  localFacts: Set<string>;
  /**
   * Subset of localFacts that has passed the inner pipeline's soundness
   * gates (e.g., `soundDerivedFacts` from `reasoningEngine.attempt`).
   * Verifier-eligible facts are added here separately from raw
   * `localFacts` so a future Stage-3 unification can route them via
   * Threshold Oracle / FNAZ if desired. For Stage 1, only used by tests
   * to assert sound-vs-raw separation.
   */
  soundFacts: Set<string>;
  /** 1-based depth in the assumption stack. */
  depth: number;
  /** Lifecycle state. */
  status: ContextStatus;
  /** Optional reason populated by `failContext`. */
  failureReason?: string;
}

export interface DischargeResult {
  /** ID of the context that produced the discharge. */
  contextId: string;
  /** The assumption that was introduced when the context opened. */
  assumption: string;
  /** The conclusion derived inside the context. */
  conclusion: string;
  /**
   * The synthesized implication `assumption → conclusion`. This is the
   * candidate that must be Z3-verified against the OUTER premises (not
   * the augmented inner premises) before propagating.
   */
  implication: string;
}

// =============================================================================
// VV.59 — InstantiationContext (FOL universal-instantiation lifecycle)
// =============================================================================

/**
 * Bookkeeping record for ONE universal-instantiation attempt:
 * a (∀-premise, witness-constant) pair plus the resulting
 * instantiated formula.
 *
 * Per `core/VV59_FOL_UNIVERSAL_INSTANTIATION_MAP.md` Q8.
 *
 * Lifecycle:
 *   `open` → either `closed` (verified discharge) or `failed`
 *   (verifier-rejected / inner-pipeline-unsolved / conservative
 *   reject).
 *
 * Unlike `AssumptionContext`, an `InstantiationContext` does NOT
 * carry localFacts / soundFacts / depth — instantiation is a
 * single-step substitution, not a nested reasoning frame. The
 * augmented-premise reasoning happens in the recursive `runRound`
 * call frame, not in this record. The record exists solely for
 * auditability (per directive Phase 4) — MAL events reference the
 * `id` field so the per-attempt trace is reconstructible.
 *
 * Stored in a SEPARATE `instantiationContexts` map on
 * `ContextLedger` so the existing `AssumptionContext` storage and
 * methods remain bit-identical (per directive Phase 4 §"Do not
 * change existing AssumptionContext behavior").
 */
export interface InstantiationContext {
  /** Generated context id (unique within process). */
  id: string;
  /** Parent context id (undefined = top-level). For nested ∀ inside an assumption. */
  parentId?: string;
  /** The ∀-prefixed source premise being instantiated (string form). */
  sourceFormula: string;
  /** The bound variable being substituted (e.g., "x" in `∀x …`). */
  boundVariable: string;
  /** The witness constant chosen (drawn from `freeConstants(problem)`). */
  witness: string;
  /** The result `φ[x := witness]` after capture-avoiding substitution. */
  instantiatedFormula: string;
  /** Lifecycle state. */
  status: ContextStatus;
  /** Optional reason populated by `failInstantiation`. */
  failureReason?: string;
}

/**
 * VV.59 extension to {@link ContextLedgerConfig}. Default cap is 256
 * which absorbs the cartesian product of ∀-premises × witnesses for
 * any plausible Stage 1 cell (typical: 1 ∀-premise × 1-3 witnesses).
 * The cap is per-loop-instance; per-cell isolation in tests is handled
 * by each cell constructing its own `DiscoveryLoop` and therefore its
 * own `ContextLedger`.
 */
export interface InstantiationLedgerConfig {
  /** Maximum InstantiationContexts retained (open + closed + failed). Default 256. */
  maxInstantiationContexts: number;
}

export const DEFAULT_INSTANTIATION_LEDGER_CONFIG: InstantiationLedgerConfig = {
  maxInstantiationContexts: 256,
};

/**
 * Configuration knobs for the ledger. Defaults are chosen to absorb
 * Nishimura N6 (depth 3) and L8-A depth-2 Peirce (depth 1-2) with
 * headroom, while keeping the active-context cap well under the
 * blowup point at depth-3+ branching (which is Stage 2 territory).
 */
export interface ContextLedgerConfig {
  /** Maximum nested depth of open assumption contexts. Default 4. */
  maxAssumptionDepth: number;
  /** Maximum simultaneously-open contexts. Default 32. */
  maxActiveContexts: number;
}

export const DEFAULT_CONTEXT_LEDGER_CONFIG: ContextLedgerConfig = {
  maxAssumptionDepth: 4,
  maxActiveContexts: 32,
};

// =============================================================================
// CONTEXT LEDGER
// =============================================================================

/**
 * Stack-of-contexts bookkeeping for GGMV Stage 1 positive-assumption
 * sub-discharge.
 *
 * One ContextLedger instance per `DiscoveryLoop` instance. Never shared
 * across loop instances. Per-cell isolation in crucibles is handled by
 * each crucible constructing its own `DiscoveryLoop`, which in turn
 * constructs its own `ContextLedger` (no module-level singleton).
 */
export class ContextLedger {
  private contexts: Map<string, AssumptionContext> = new Map();
  private openStack: string[] = []; // chronological order of currently-open contexts
  private readonly config: ContextLedgerConfig;

  // VV.59 — separate storage for InstantiationContexts (per Q8).
  // Kept distinct from `contexts` so existing AssumptionContext code
  // paths remain byte-identical.
  private instantiationContexts: Map<string, InstantiationContext> = new Map();
  private readonly instantiationConfig: InstantiationLedgerConfig;

  constructor(
    config?: Partial<ContextLedgerConfig>,
    instantiationConfig?: Partial<InstantiationLedgerConfig>,
  ) {
    this.config = { ...DEFAULT_CONTEXT_LEDGER_CONFIG, ...config };
    this.instantiationConfig = {
      ...DEFAULT_INSTANTIATION_LEDGER_CONFIG,
      ...instantiationConfig,
    };
  }

  // ─── Read accessors ────────────────────────────────────────────────────

  /** Top-of-stack open context id, or undefined if the stack is empty. */
  currentContextId(): string | undefined {
    return this.openStack[this.openStack.length - 1];
  }

  /** Returns the current open-context depth (0 if none open). */
  currentDepth(): number {
    return this.openStack.length;
  }

  /** Count of contexts currently in `open` status. */
  activeContextCount(): number {
    return this.openStack.length;
  }

  /**
   * Returns a snapshot of all visible facts at the given context: the
   * context's own assumption + localFacts, plus every ancestor's
   * assumption + localFacts. Does NOT include any outer/global
   * known-facts — those come from the caller's `DiscoveryProblem.premises`.
   */
  getVisibleFacts(contextId: string): Set<string> {
    const ctx = this.requireContext(contextId);
    const visible = new Set<string>();
    let cur: AssumptionContext | undefined = ctx;
    while (cur) {
      visible.add(cur.assumption);
      for (const f of cur.localFacts) visible.add(f);
      cur = cur.parentId ? this.contexts.get(cur.parentId) : undefined;
    }
    return visible;
  }

  /** Test/probe accessor — returns the named context (read-only view). */
  getContext(contextId: string): AssumptionContext | undefined {
    return this.contexts.get(contextId);
  }

  /** Test/probe accessor — returns ALL contexts (open, closed, failed). */
  getAllContexts(): AssumptionContext[] {
    return Array.from(this.contexts.values());
  }

  /** Configuration accessor (mostly for tests). */
  getConfig(): ContextLedgerConfig {
    return { ...this.config };
  }

  // ─── Mutators ──────────────────────────────────────────────────────────

  /**
   * Open a new assumption context. The parent context (if any) must
   * exist and be `open`. Enforces `maxAssumptionDepth` and
   * `maxActiveContexts`.
   *
   * @throws Error if a bound is exceeded or the parent is invalid.
   */
  openAssumption(parentId: string | undefined, assumption: string): AssumptionContext {
    if (assumption.length === 0) {
      throw new Error('ContextLedger.openAssumption: assumption must be non-empty');
    }

    let depth: number;
    if (parentId === undefined) {
      depth = 1;
    } else {
      const parent = this.contexts.get(parentId);
      if (!parent) {
        throw new Error(`ContextLedger.openAssumption: unknown parent context "${parentId}"`);
      }
      if (parent.status !== 'open') {
        throw new Error(
          `ContextLedger.openAssumption: parent context "${parentId}" is ${parent.status}, not open`,
        );
      }
      depth = parent.depth + 1;
    }

    if (depth > this.config.maxAssumptionDepth) {
      throw new Error(
        `ContextLedger.openAssumption: depth ${depth} exceeds MAX_ASSUMPTION_DEPTH=${this.config.maxAssumptionDepth}`,
      );
    }

    if (this.activeContextCount() >= this.config.maxActiveContexts) {
      throw new Error(
        `ContextLedger.openAssumption: active context count ${this.activeContextCount()} reached MAX_ACTIVE_CONTEXTS=${this.config.maxActiveContexts}`,
      );
    }

    const ctx: AssumptionContext = {
      id: generateContextId(),
      parentId,
      assumption,
      localFacts: new Set<string>(),
      soundFacts: new Set<string>(),
      depth,
      status: 'open',
    };
    this.contexts.set(ctx.id, ctx);
    this.openStack.push(ctx.id);
    return ctx;
  }

  /**
   * Add a fact to a specific context's `localFacts`. If `sound=true`,
   * the fact is ALSO added to `soundFacts`. Refuses mutation if the
   * context is not open.
   *
   * @throws Error if the context is unknown, closed, or failed.
   */
  addLocalFact(contextId: string, fact: string, sound: boolean): void {
    const ctx = this.requireOpenContext(contextId, 'addLocalFact');
    ctx.localFacts.add(fact);
    if (sound) ctx.soundFacts.add(fact);
  }

  /**
   * Synthesize the discharged implication from the context's
   * assumption and a derived conclusion. Does NOT verify; the caller
   * is responsible for Z3-verifying against the OUTER premises before
   * accepting the discharge.
   *
   * @throws Error if the context is not open.
   */
  dischargeAsImplication(contextId: string, conclusion: string): DischargeResult {
    const ctx = this.requireOpenContext(contextId, 'dischargeAsImplication');
    if (conclusion.length === 0) {
      throw new Error('ContextLedger.dischargeAsImplication: conclusion must be non-empty');
    }
    return {
      contextId,
      assumption: ctx.assumption,
      conclusion,
      implication: `${ctx.assumption}→${conclusion}`,
    };
  }

  /**
   * Close a context successfully (e.g., after a verified discharge).
   * Pops from the open stack. Local facts are NOT cleared (preserved
   * for post-hoc inspection / MAL audit) but the context's status
   * becomes `closed` and further mutation throws.
   */
  closeContext(contextId: string): void {
    const ctx = this.requireOpenContext(contextId, 'closeContext');
    ctx.status = 'closed';
    this.popFromStack(contextId);
  }

  /**
   * Fail a context (e.g., inner pipeline failed to derive the goal, or
   * the discharge did not pass Z3 verification). Records a reason for
   * post-hoc triage. Local facts are preserved for inspection but the
   * context becomes immutable.
   */
  failContext(contextId: string, reason: string): void {
    const ctx = this.requireOpenContext(contextId, 'failContext');
    ctx.status = 'failed';
    ctx.failureReason = reason;
    this.popFromStack(contextId);
  }

  // ─── Internal helpers ──────────────────────────────────────────────────

  private requireContext(contextId: string): AssumptionContext {
    const ctx = this.contexts.get(contextId);
    if (!ctx) {
      throw new Error(`ContextLedger: unknown context "${contextId}"`);
    }
    return ctx;
  }

  private requireOpenContext(contextId: string, op: string): AssumptionContext {
    const ctx = this.requireContext(contextId);
    if (ctx.status !== 'open') {
      throw new Error(
        `ContextLedger.${op}: cannot mutate ${ctx.status} context "${contextId}"`,
      );
    }
    return ctx;
  }

  private popFromStack(contextId: string): void {
    const idx = this.openStack.lastIndexOf(contextId);
    if (idx >= 0) {
      this.openStack.splice(idx, 1);
    }
  }

  // ─── VV.59 InstantiationContext lifecycle ──────────────────────────────
  //
  // These methods are PARALLEL to the AssumptionContext methods above but
  // operate on a SEPARATE storage map. They do not touch
  // `this.contexts`, `this.openStack`, or `this.config`. Existing
  // AssumptionContext behavior is byte-identical.
  //
  // Per `core/VV59_FOL_UNIVERSAL_INSTANTIATION_MAP.md` Q8 / Phase 4.

  /**
   * Open a new InstantiationContext for a (∀-premise, witness) pair.
   * Caller is expected to have already produced the
   * `instantiatedFormula` via capture-avoiding substitution; this
   * method records the attempt.
   *
   * The `parentId` is optional and may reference an existing
   * AssumptionContext (e.g., when instantiation fires inside an
   * already-open assumption frame) — the ledger does not require it
   * to point to another InstantiationContext.
   *
   * @throws Error if the per-loop cap is exceeded or arguments are empty.
   */
  openInstantiation(
    parentId: string | undefined,
    sourceFormula: string,
    boundVariable: string,
    witness: string,
    instantiatedFormula: string,
  ): InstantiationContext {
    if (sourceFormula.length === 0 || boundVariable.length === 0 ||
        witness.length === 0 || instantiatedFormula.length === 0) {
      throw new Error('ContextLedger.openInstantiation: all string arguments must be non-empty');
    }
    if (this.instantiationContexts.size >= this.instantiationConfig.maxInstantiationContexts) {
      throw new Error(
        `ContextLedger.openInstantiation: instantiation context count ${this.instantiationContexts.size} reached MAX_INSTANTIATION_CONTEXTS=${this.instantiationConfig.maxInstantiationContexts}`,
      );
    }
    const ctx: InstantiationContext = {
      id: generateInstantiationContextId(),
      parentId,
      sourceFormula,
      boundVariable,
      witness,
      instantiatedFormula,
      status: 'open',
    };
    this.instantiationContexts.set(ctx.id, ctx);
    return ctx;
  }

  /**
   * Update the recorded `instantiatedFormula` on an open
   * InstantiationContext. Intended for cases where a caller opens
   * the context with a provisional formula and refines it (e.g.,
   * after α-renaming). Refuses mutation if the context is not open.
   *
   * In typical VV.59 flow the formula is final at open-time; this
   * method exists for symmetry with the directive Phase 4 interface
   * spec and as a forward-compat seam for VV.60+ refinements.
   *
   * @throws Error if the context is unknown or not open.
   */
  recordInstantiatedFormula(contextId: string, formula: string): void {
    const ctx = this.requireOpenInstantiationContext(contextId, 'recordInstantiatedFormula');
    if (formula.length === 0) {
      throw new Error('ContextLedger.recordInstantiatedFormula: formula must be non-empty');
    }
    ctx.instantiatedFormula = formula;
  }

  /**
   * Mark an InstantiationContext as awaiting verification. This is a
   * status hint for downstream observability — the actual Z3 verify
   * call lives in the caller (the DiscoveryLoop hook), not here.
   * Per `ContextLedger` separation of concerns (see module header),
   * the ledger never calls the verifier.
   *
   * @throws Error if the context is unknown or not open.
   */
  verifyInstantiation(contextId: string): void {
    this.requireOpenInstantiationContext(contextId, 'verifyInstantiation');
    // No-op beyond the open-context assertion. The status remains
    // 'open' until closeInstantiation or failInstantiation is called.
  }

  /**
   * Close an InstantiationContext successfully (caller's Z3 verifier
   * accepted the discharge). The record is preserved for post-hoc
   * audit but becomes immutable.
   *
   * @throws Error if the context is unknown or not open.
   */
  closeInstantiation(contextId: string): void {
    const ctx = this.requireOpenInstantiationContext(contextId, 'closeInstantiation');
    ctx.status = 'closed';
  }

  /**
   * Fail an InstantiationContext (caller's verifier rejected, or
   * the inner pipeline could not derive the goal, or a conservative
   * parse/arity guard fired). Reason is preserved for post-hoc
   * triage.
   *
   * @throws Error if the context is unknown or not open.
   */
  failInstantiation(contextId: string, reason: string): void {
    const ctx = this.requireOpenInstantiationContext(contextId, 'failInstantiation');
    ctx.status = 'failed';
    ctx.failureReason = reason;
  }

  /** Test/probe accessor — returns the named instantiation context. */
  getInstantiationContext(contextId: string): InstantiationContext | undefined {
    return this.instantiationContexts.get(contextId);
  }

  /** Test/probe accessor — returns ALL instantiation contexts. */
  getAllInstantiationContexts(): InstantiationContext[] {
    return Array.from(this.instantiationContexts.values());
  }

  /** Test/probe — current count of instantiation contexts (any status). */
  instantiationContextCount(): number {
    return this.instantiationContexts.size;
  }

  /** Configuration accessor for the instantiation half (mostly for tests). */
  getInstantiationConfig(): InstantiationLedgerConfig {
    return { ...this.instantiationConfig };
  }

  private requireOpenInstantiationContext(contextId: string, op: string): InstantiationContext {
    const ctx = this.instantiationContexts.get(contextId);
    if (!ctx) {
      throw new Error(`ContextLedger.${op}: unknown instantiation context "${contextId}"`);
    }
    if (ctx.status !== 'open') {
      throw new Error(
        `ContextLedger.${op}: cannot mutate ${ctx.status} instantiation context "${contextId}"`,
      );
    }
    return ctx;
  }
}

// =============================================================================
// VV.59 — InstantiationContext ID generation
// =============================================================================

/**
 * Per-process counter for instantiation context IDs. Distinct prefix
 * from `generateContextId` so the two ID spaces are visually
 * separable in MAL logs and test fixtures.
 */
let _instantiationCtxIdCounter = 0;

export function generateInstantiationContextId(): string {
  return `fol_inst_ctx_${Date.now()}_${++_instantiationCtxIdCounter}`;
}

/** Test-only — reset the within-process counter. */
export function _resetInstantiationContextIdCounter(): void {
  _instantiationCtxIdCounter = 0;
}
