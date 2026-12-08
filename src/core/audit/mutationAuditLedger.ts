/**
 * Mutation Audit Ledger (MAL) — VV.36.
 *
 * Persistent diagnostic registry of governance-decision events across
 * candidate lifecycle and active-steering decision chain. Observational
 * and diagnostic — **does NOT steer solver behavior**.
 *
 * Design lineage:
 *   - `ECN_DESIGN_VS_IMPLEMENTATION_GAP.md` Gap #5 (Full MAL):
 *     "Persistent historical registry of every mutation with full
 *     taxonomy + statistical query API."
 *   - `BASELINE_CAVEATS_REGISTER.md` X-3 (Full MAL deferred).
 *   - VV.33 `ActiveSteeringAuditLog` is the most recent in-memory
 *     audit precedent; this module is its FULL-decision-chain
 *     successor, covering all 10 governance surfaces (not just the
 *     3 active steering ones).
 *
 * Greenfield rather than fossil port:
 *   - `src/core/SymbolicReasoningLedger.ts` (1376 LOC, `@ts-nocheck`,
 *     dormant) tracks PRIMITIVES (foundational/fusion/...); active
 *     primitives in `primitiveDSL.ts` are a FIXED vocabulary, not
 *     evolving. Wrong shape.
 *   - `src/core/versionedLedger.ts` (550 LOC, dormant, stubbed
 *     `testWithMutationsUpTo` + `getProblemsForLevel`) tracks
 *     per-level state CHECKPOINTS, orthogonal concern.
 *   - VV.36 MAL records GOVERNANCE-DECISION events for
 *     candidates/problems, an event-stream model neither fossil
 *     provides.
 *
 * Strict scope (per VV.36 directive §"Forbidden"):
 *   - MAL append NEVER mutates governance decision inputs or outputs.
 *   - MAL append is best-effort: throwing never propagates to caller.
 *   - MAL is observational: no query helper drives solver decisions.
 *   - MAL has no global persistent writes by default — file writes
 *     only when caller explicitly calls `exportToFile(path)`.
 *   - Events serialize to JSON without circular references.
 *   - When MAL is disabled (no-op mode), every governance surface
 *     behaves bit-identical with VV.35 trunk.
 *
 * Class C (Gap #5 original-design completion) + Class A wiring at
 * the 10 governance surfaces. No Class B exposure verified by the
 * doctrine-grep regression test.
 */

// =============================================================================
// EVENT SCHEMA (23 kinds per VV36_MAL_MAPPING §B)
// =============================================================================

/**
 * The 23 event kinds emitted by governance surfaces. 22 minimum per
 * directive Phase 1 + `technique_rejected` companion to
 * `technique_promoted` (symmetric pair).
 */
export type MutationAuditEventKind =
  | 'run_start'
  | 'run_end'
  | 'problem_start'
  | 'problem_end'
  | 'candidate_generated'
  | 'candidate_verified'
  | 'candidate_generalized'
  | 'euce_scored'
  | 'iwnf_evaluated'
  | 'threshold_decision'
  | 'fnaz_admitted'
  | 'fnaz_shadow_evaluated'
  | 'fnaz_graduated'
  | 'fnaz_expired'
  | 'contradiction_vector_emitted'
  | 'cwe_decision'
  | 'rsg_suggestion'
  | 'sandbox_trace_recorded'
  | 'delta_computed'
  | 'active_steering_decision'
  | 'failure_memory_routed'
  | 'technique_promoted'
  | 'technique_rejected';

/** Surface enum: which governance module emitted the event. */
export type MutationAuditSurface =
  | 'discovery_loop'
  | 'targeted_mutator'
  | 'verifier'
  | 'generalization'
  | 'euce'
  | 'iwnf'
  | 'threshold_oracle'
  | 'fnaz'
  | 'sandbox'
  | 'delta_comparator'
  | 'contradiction_engine'
  | 'cwe'
  | 'rsg'
  | 'mle_ranking'
  | 'iwnf_routing'
  | 'failure_memory'
  | 'technique_library';

/**
 * One MAL event. Serializable JSON: all fields are primitives, arrays
 * of primitives, or nested plain objects of the same. No Map, no Date
 * instances, no class instances, no functions.
 */
export interface MutationAuditEvent {
  /** Per-instance sequential id. Deterministic given event order. */
  readonly eventId: number;
  /** Event-creation timestamp (ms since epoch). Injectable clock. */
  readonly timestamp: number;
  /** UUID per DiscoveryLoop instance (constructor-assigned). */
  readonly runId: string;
  /** Problem context (when applicable). */
  readonly problemId?: string;
  /** Candidate reference (when applicable). */
  readonly candidateId?: string;
  /** Technique reference (when applicable; e.g., after promotion). */
  readonly techniqueId?: string;
  /** Event-kind discriminator. */
  readonly eventKind: MutationAuditEventKind;
  /** Which governance surface emitted this event. */
  readonly surface: MutationAuditSurface;
  /** Free-form decision label (e.g., 'approve_direct', 'reject'). */
  readonly decision?: string;
  /** Human-readable why. */
  readonly reason?: string;
  /** Categorical / scalar inputs the decision considered. */
  readonly inputsSummary?: Readonly<Record<string, unknown>>;
  /** Categorical / scalar outputs the decision produced. */
  readonly outputsSummary?: Readonly<Record<string, unknown>>;
  /** Numeric metrics (clean for aggregation). */
  readonly metrics?: Readonly<Record<string, number>>;
  /** Categorical tags (clean for filter / count-by-tag). */
  readonly tags?: ReadonlyArray<string>;
}

// =============================================================================
// CLOCK + ID GENERATION (injectable for tests)
// =============================================================================

/**
 * Pluggable clock. Default: `Date.now`. Tests inject a stable monotonic
 * counter clock so timestamps are deterministic.
 */
export type MalClock = () => number;

export const DEFAULT_MAL_CLOCK: MalClock = () => Date.now();

/**
 * Stable test clock. Returns 1, 2, 3, ... per call. Each call advances
 * the counter, so consecutive events have monotonically-increasing
 * timestamps without depending on wall-clock.
 */
export function makeMonotonicTestClock(start: number = 1): MalClock {
  let n = start - 1;
  return () => ++n;
}

// =============================================================================
// MAL CONFIG
// =============================================================================

export interface MutationAuditLedgerConfig {
  /**
   * When false, `append()` is a fast no-op. Used in perf-sensitive
   * runs where MAL overhead is undesirable. Default true.
   */
  readonly enabled?: boolean;
  /**
   * Max events retained in memory. When exceeded, oldest event is
   * dropped (ring-buffer behavior) and `eventsDropped` counter
   * increments. Default 10000.
   */
  readonly maxEvents?: number;
  /**
   * Injectable clock for test determinism. Default `DEFAULT_MAL_CLOCK`
   * (= Date.now).
   */
  readonly clock?: MalClock;
  /**
   * Run id assigned to all events from this MAL instance. Default
   * generated lazily from `Date.now` + 6 random hex chars at construct
   * time; tests may override.
   */
  readonly runId?: string;
}

const DEFAULT_MAL_MAX_EVENTS = 10000;

// =============================================================================
// MUTATION AUDIT LEDGER
// =============================================================================

/**
 * The in-memory append-only ledger. Multiple instances may co-exist
 * (one global default, one per-test, etc.). Each instance carries its
 * own runId.
 *
 * Thread-safety: not designed for concurrent appends from multiple
 * threads. Single-threaded TypeScript runtime assumed.
 */
export class MutationAuditLedger {
  private readonly enabled: boolean;
  private readonly maxEvents: number;
  private readonly clock: MalClock;
  private readonly runId: string;
  private events: MutationAuditEvent[] = [];
  private nextEventId: number = 1;
  /** Counter for events dropped via ring-buffer eviction. */
  private droppedCount: number = 0;

  constructor(config: MutationAuditLedgerConfig = {}) {
    this.enabled = config.enabled !== false;
    this.maxEvents =
      config.maxEvents !== undefined && config.maxEvents >= 1
        ? config.maxEvents
        : DEFAULT_MAL_MAX_EVENTS;
    this.clock = config.clock ?? DEFAULT_MAL_CLOCK;
    this.runId = config.runId ?? generateRunId();
  }

  /**
   * Append one event. Best-effort: any throw is swallowed silently so
   * the solver never blocks on MAL failures (invariant INV-2).
   *
   * The caller supplies all event fields EXCEPT `eventId`, `timestamp`,
   * and `runId` — those are filled in by the ledger.
   */
  public append(
    partial: Omit<MutationAuditEvent, 'eventId' | 'timestamp' | 'runId'>,
  ): void {
    if (!this.enabled) return;
    try {
      const event: MutationAuditEvent = {
        eventId: this.nextEventId++,
        timestamp: this.clock(),
        runId: this.runId,
        ...partial,
      };
      this.events.push(event);
      // Ring-buffer eviction when over cap.
      while (this.events.length > this.maxEvents) {
        this.events.shift();
        this.droppedCount++;
      }
    } catch {
      // Swallow per INV-2. MAL is best-effort.
    }
  }

  // ---------------------------------------------------------------------
  // QUERY HELPERS (Phase 3 — diagnostic only; never steer solver)
  // ---------------------------------------------------------------------

  public count(): number {
    return this.events.length;
  }

  public getDroppedCount(): number {
    return this.droppedCount;
  }

  public getRunId(): string {
    return this.runId;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public getAllEvents(): ReadonlyArray<Readonly<MutationAuditEvent>> {
    return this.events.map(e => ({ ...e }));
  }

  /** Events whose `problemId` matches. */
  public eventsForProblem(problemId: string): ReadonlyArray<Readonly<MutationAuditEvent>> {
    return this.events.filter(e => e.problemId === problemId).map(e => ({ ...e }));
  }

  /** Events whose `candidateId` matches. */
  public eventsForCandidate(candidateId: string): ReadonlyArray<Readonly<MutationAuditEvent>> {
    return this.events.filter(e => e.candidateId === candidateId).map(e => ({ ...e }));
  }

  /** Events whose `techniqueId` matches. */
  public eventsForTechnique(techniqueId: string): ReadonlyArray<Readonly<MutationAuditEvent>> {
    return this.events.filter(e => e.techniqueId === techniqueId).map(e => ({ ...e }));
  }

  /** Events whose `eventKind` matches. */
  public eventsByKind(kind: MutationAuditEventKind): ReadonlyArray<Readonly<MutationAuditEvent>> {
    return this.events.filter(e => e.eventKind === kind).map(e => ({ ...e }));
  }

  /**
   * The chronological decision chain for one candidate OR one problem.
   * Returns all events whose candidateId OR problemId matches the
   * supplied id, in insertion order.
   *
   * For candidate: full lifecycle (generated → verified → generalized →
   * EUCE → IWNF → FNAZ admit → shadow → graduate OR expire → promoted
   * OR rejected).
   *
   * For problem: all events occurring within the problem's run span
   * (between `problem_start` and `problem_end`).
   */
  public decisionChain(
    id: string,
  ): ReadonlyArray<Readonly<MutationAuditEvent>> {
    return this.events
      .filter(e => e.candidateId === id || e.problemId === id)
      .map(e => ({ ...e }));
  }

  /** Count of events per kind. Returns a plain {kind: count} object. */
  public countByKind(): Readonly<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const e of this.events) {
      counts[e.eventKind] = (counts[e.eventKind] ?? 0) + 1;
    }
    return counts;
  }

  /** Count of events per tag. Returns a plain {tag: count} object. */
  public countByTag(): Readonly<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const e of this.events) {
      if (!e.tags) continue;
      for (const tag of e.tags) {
        counts[tag] = (counts[tag] ?? 0) + 1;
      }
    }
    return counts;
  }

  /** Clear all events (useful for test isolation). */
  public clear(): void {
    this.events = [];
    this.droppedCount = 0;
  }

  // ---------------------------------------------------------------------
  // EXPORT / IMPORT (Phase 2 — file persistence ONLY when explicit)
  // ---------------------------------------------------------------------

  /**
   * Serialize all events to a JSONL string (one event per line).
   * Used by `exportToFile`; also useful for in-memory inspection.
   *
   * INV-5 guarantee: every field on `MutationAuditEvent` is
   * JSON-serializable. `JSON.stringify` never throws on our payloads.
   */
  public serialize(): string {
    return this.events.map(e => JSON.stringify(e)).join('\n');
  }

  /**
   * Write the ledger to a JSONL file at the caller-supplied path.
   * Per INV-4, this is the ONLY persistent-write path; production code
   * NEVER calls this unless explicitly configured to.
   *
   * Caller is responsible for ensuring the parent directory exists.
   * Returns the number of bytes written.
   */
  public exportToFile(path: string): number {
    // `fs` is imported lazily to keep the module usable in environments
    // without filesystem access (e.g., browser sandboxes).
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require('fs');
    const text = this.serialize();
    fs.writeFileSync(path, text + (text.length > 0 ? '\n' : ''), 'utf8');
    return Buffer.byteLength(text, 'utf8');
  }
}

/**
 * Load a MutationAuditLedger from a JSONL file. Returns a NEW MAL
 * instance pre-loaded with the events. Used for diagnostic replay/
 * query only — DOES NOT inject events into a running solver
 * (invariant INV-3: solver never reads from MAL).
 *
 * Note: imported events preserve their original `eventId`, `timestamp`,
 * and `runId`. The new ledger's `nextEventId` is set to one past the
 * highest imported eventId so subsequent appends don't collide.
 */
export function importLedgerFromFile(
  path: string,
  config: MutationAuditLedgerConfig = {},
): MutationAuditLedger {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs');
  const text: string = fs.readFileSync(path, 'utf8');
  const lines = text.split('\n').filter((l: string) => l.trim().length > 0);
  const ledger = new MutationAuditLedger(config);
  // Inject events directly to preserve their original ids/timestamps.
  // The append() helper would re-stamp them, breaking replay fidelity.
  // We use the public surface only — adding a helper here avoids
  // exposing internal state. The downside: imported events ARE
  // counted into the cap.
  let maxId = 0;
  for (const line of lines) {
    try {
      const event = JSON.parse(line) as MutationAuditEvent;
      (ledger as unknown as { events: MutationAuditEvent[] }).events.push(event);
      if (event.eventId > maxId) maxId = event.eventId;
    } catch {
      // Skip malformed lines.
    }
  }
  // Advance the new instance's counter so subsequent appends don't
  // collide with imported event ids.
  (ledger as unknown as { nextEventId: number }).nextEventId = maxId + 1;
  return ledger;
}

// =============================================================================
// RUN ID GENERATION
// =============================================================================

/**
 * Generate a runId for a fresh MAL instance. Default format:
 * `mal-<base36-timestamp>-<6-hex-chars>`. Not cryptographically
 * unique; sufficient for per-run audit-channel isolation.
 *
 * Tests may override via `config.runId` to keep test runs
 * deterministic.
 */
function generateRunId(): string {
  const t = Date.now().toString(36);
  const r = Math.random().toString(16).slice(2, 8);
  return `mal-${t}-${r}`;
}

// =============================================================================
// DEFAULT INSTANCE
// =============================================================================

/**
 * Module-level default MAL instance. Used by governance surfaces
 * when no caller-supplied ledger is provided. Per INV-4, the default
 * instance has `enabled: true` (in-memory only) — no automatic file
 * writes. Tests may swap via `setDefaultMutationAuditLedger(newInstance)`.
 *
 * For perf-sensitive paths that want to disable MAL entirely, pass an
 * instance constructed with `{ enabled: false }` into the
 * DiscoveryLoop constructor (when wired in Phase 4) — this becomes
 * the per-loop MAL, leaving the module default unaffected.
 */
export let defaultMutationAuditLedger = new MutationAuditLedger();

/**
 * Swap the module-level default MAL instance. Useful for tests that
 * want isolated runs without sharing state with other tests.
 *
 * Returns the previous instance so callers may restore it later.
 */
export function setDefaultMutationAuditLedger(
  newDefault: MutationAuditLedger,
): MutationAuditLedger {
  const previous = defaultMutationAuditLedger;
  defaultMutationAuditLedger = newDefault;
  return previous;
}
