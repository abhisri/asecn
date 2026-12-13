/**
 * OI-116 Unforgeable Scorer Token & Held-Out Evaluation Ledger.
 *
 * ZERO domain imports. Evaluator-only authority: learner modules under
 * `src/core/` (outside `governance/scorerToken.ts` and `governance/index.ts`)
 * never import or call this API.
 *
 * Preserves typed incomplete outcomes (`VERIFIER-UNKNOWN`, `BUDGET-BLOCKED`,
 * `TIMEOUT`, `RUNTIME-ERROR`) separately from bounded `UNSOLVED` failures,
 * keeps unavailable counters as `null` (never coerced to `0`), and uses a
 * null-prototype dictionary for arbitrary arm names.
 */

export interface ScorerToken {
  readonly __brand: 'ECN_HELD_OUT_SCORER_TOKEN';
  readonly runId: string;
}

export type HeldOutOutcome =
  | 'SOLVED'
  | 'UNSOLVED'
  | 'VERIFIER-UNKNOWN'
  | 'BUDGET-BLOCKED'
  | 'TIMEOUT'
  | 'RUNTIME-ERROR';

const VALID_OUTCOMES: ReadonlySet<string> = new Set<HeldOutOutcome>([
  'SOLVED',
  'UNSOLVED',
  'VERIFIER-UNKNOWN',
  'BUDGET-BLOCKED',
  'TIMEOUT',
  'RUNTIME-ERROR',
]);

export interface HeldOutRecord {
  readonly problemName: string;
  readonly arm: string;
  readonly solved: boolean;
  readonly outcome: HeldOutOutcome;
  readonly verifierCalls: number | null;
  readonly nodesExpanded: number | null;
  readonly ruleAttempts: number | null;
  readonly wallMs: number | null;
  readonly recordedAt: string;
}

export interface HeldOutRecordInput {
  readonly problemName: string;
  readonly arm: string;
  readonly solved: boolean;
  readonly outcome?: HeldOutOutcome;
  readonly verifierCalls: number | null;
  readonly nodesExpanded?: number | null;
  readonly ruleAttempts?: number | null;
  readonly wallMs?: number | null;
}

export interface ScorerMissingCounts {
  readonly verifierCalls: number;
  readonly nodesExpanded: number;
  readonly ruleAttempts: number;
  readonly wallMs: number;
}

export interface ArmSummary {
  readonly total: number;
  readonly solved: number;
  readonly unsolved: number;
  readonly incomplete: number;
  readonly budgetBlocked: number;
  readonly verifierCalls: number;
  readonly nodesExpanded: number;
  readonly ruleAttempts: number;
  readonly wallMs: number;
  readonly missingCounterRows: number;
  readonly missingCounts: ScorerMissingCounts;
  /** True when at least one row in this arm had omitted or null counters (totals are partial). */
  readonly partialTotals: boolean;
}

export interface HeldOutSummary {
  readonly runId: string;
  readonly total: number;
  readonly solved: number;
  readonly incomplete: number;
  readonly partialTotals: boolean;
  readonly byArm: Readonly<Record<string, ArmSummary>>;
}

interface InternalLedgerState {
  readonly runId: string;
  readonly records: HeldOutRecord[];
  sealed: boolean;
}

/** Module-private authority registry — impossible to forge outside `issueScorerToken`. */
const VALID_TOKENS = new WeakMap<ScorerToken, InternalLedgerState>();

export class ScorerTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScorerTokenError';
  }
}

function assertNonEmptyString(val: unknown, field: string): string {
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new ScorerTokenError(`Invalid ${field}: expected non-empty string`);
  }
  return val;
}

function assertNullableNonNegInt(val: unknown, field: string): number | null {
  if (val === null) return null;
  if (typeof val !== 'number' || !Number.isSafeInteger(val) || val < 0) {
    throw new ScorerTokenError(`Invalid ${field}: expected null or finite non-negative integer, got ${String(val)}`);
  }
  return val;
}

function assertNullableNonNegFinite(val: unknown, field: string): number | null {
  if (val === null) return null;
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
    throw new ScorerTokenError(`Invalid ${field}: expected null or finite non-negative number, got ${String(val)}`);
  }
  return val;
}

/** Issue a fresh unforgeable `ScorerToken` for a held-out evaluation harness run. */
export function issueScorerToken(runId: string): ScorerToken {
  const validRunId = assertNonEmptyString(runId, 'runId');
  const token: ScorerToken = Object.freeze({
    __brand: 'ECN_HELD_OUT_SCORER_TOKEN' as const,
    runId: validRunId,
  });
  VALID_TOKENS.set(token, { runId: validRunId, records: [], sealed: false });
  return token;
}

/** Verify token authenticity without exposing mutable state. */
export function isValidScorerToken(token: unknown): token is ScorerToken {
  return typeof token === 'object' && token !== null && VALID_TOKENS.has(token as ScorerToken);
}

/**
 * Record one held-out evaluation outcome.
 * Validates all fields BEFORE mutating stored state; preserves typed incomplete
 * outcomes and normalizes omitted optional counters (`undefined`) to `null` so
 * unmeasured work is never confused with a measured `0`.
 */
export function recordHeldOutResult(token: ScorerToken, entry: HeldOutRecordInput): void {
  const state = VALID_TOKENS.get(token);
  if (!state) {
    throw new ScorerTokenError('Refused held-out score write: invalid or forged ScorerToken');
  }
  if (state.sealed) {
    throw new ScorerTokenError(`Refused held-out score write: run "${state.runId}" is already sealed`);
  }

  const problemName = assertNonEmptyString(entry.problemName, 'problemName');
  const arm = assertNonEmptyString(entry.arm, 'arm');
  if (typeof entry.solved !== 'boolean') {
    throw new ScorerTokenError(`Invalid solved: expected boolean, got ${typeof entry.solved}`);
  }
  const outcome: HeldOutOutcome = entry.outcome ?? (entry.solved ? 'SOLVED' : 'UNSOLVED');
  if (!VALID_OUTCOMES.has(outcome)) {
    throw new ScorerTokenError(`Invalid outcome: "${String(outcome)}"`);
  }
  if (entry.solved && outcome !== 'SOLVED') {
    throw new ScorerTokenError(`Inconsistent outcome: solved=true cannot have outcome="${outcome}"`);
  }
  if (!entry.solved && outcome === 'SOLVED') {
    throw new ScorerTokenError('Inconsistent outcome: solved=false cannot have outcome="SOLVED"');
  }

  const verifierCalls = assertNullableNonNegInt(entry.verifierCalls, 'verifierCalls');
  const nodesExpanded =
    entry.nodesExpanded === undefined ? null : assertNullableNonNegInt(entry.nodesExpanded, 'nodesExpanded');
  const ruleAttempts =
    entry.ruleAttempts === undefined ? null : assertNullableNonNegInt(entry.ruleAttempts, 'ruleAttempts');
  const wallMs = entry.wallMs === undefined ? null : assertNullableNonNegFinite(entry.wallMs, 'wallMs');

  const record: HeldOutRecord = Object.freeze({
    problemName,
    arm,
    solved: entry.solved,
    outcome,
    verifierCalls,
    nodesExpanded,
    ruleAttempts,
    wallMs,
    recordedAt: new Date().toISOString(),
  });
  state.records.push(record);
}

/** Permanently seal a held-out run so no further score mutations are possible. */
export function sealHeldOutRun(token: ScorerToken): void {
  const state = VALID_TOKENS.get(token);
  if (!state) {
    throw new ScorerTokenError('Refused seal: invalid or forged ScorerToken');
  }
  state.sealed = true;
}

/**
 * Read a detached, frozen summary of a held-out run.
 * Uses a null-prototype dictionary for `byArm` so arbitrary arm names
 * (including `__proto__` and `constructor`) cannot pollute `Object.prototype`.
 * Any omitted or `null` counter increments `missingCounts` and marks `partialTotals: true`.
 */
export function getHeldOutSummary(token: ScorerToken): HeldOutSummary {
  const state = VALID_TOKENS.get(token);
  if (!state) {
    throw new ScorerTokenError('Refused summary read: invalid or forged ScorerToken');
  }
  const buckets = new Map<
    string,
    {
      total: number;
      solved: number;
      unsolved: number;
      incomplete: number;
      budgetBlocked: number;
      verifierCalls: number;
      nodesExpanded: number;
      ruleAttempts: number;
      wallMs: number;
      missingCounterRows: number;
      missingCounts: {
        verifierCalls: number;
        nodesExpanded: number;
        ruleAttempts: number;
        wallMs: number;
      };
    }
  >();
  let solved = 0;
  let incomplete = 0;
  let anyPartial = false;
  for (const r of state.records) {
    let b = buckets.get(r.arm);
    if (!b) {
      b = {
        total: 0,
        solved: 0,
        unsolved: 0,
        incomplete: 0,
        budgetBlocked: 0,
        verifierCalls: 0,
        nodesExpanded: 0,
        ruleAttempts: 0,
        wallMs: 0,
        missingCounterRows: 0,
        missingCounts: { verifierCalls: 0, nodesExpanded: 0, ruleAttempts: 0, wallMs: 0 },
      };
      buckets.set(r.arm, b);
    }
    b.total++;
    if (r.outcome === 'SOLVED') {
      solved++;
      b.solved++;
    } else if (r.outcome === 'UNSOLVED') {
      b.unsolved++;
    } else if (r.outcome === 'BUDGET-BLOCKED') {
      b.budgetBlocked++;
    } else {
      incomplete++;
      b.incomplete++;
    }

    let rowMissing = false;
    if (r.verifierCalls === null) {
      b.missingCounts.verifierCalls++;
      rowMissing = true;
    } else {
      b.verifierCalls += r.verifierCalls;
    }

    if (r.nodesExpanded === null) {
      b.missingCounts.nodesExpanded++;
      rowMissing = true;
    } else {
      b.nodesExpanded += r.nodesExpanded;
    }

    if (r.ruleAttempts === null) {
      b.missingCounts.ruleAttempts++;
      rowMissing = true;
    } else {
      b.ruleAttempts += r.ruleAttempts;
    }

    if (r.wallMs === null) {
      b.missingCounts.wallMs++;
      rowMissing = true;
    } else {
      b.wallMs += r.wallMs;
    }

    if (rowMissing) {
      b.missingCounterRows++;
      anyPartial = true;
    }
  }

  const byArm: Record<string, ArmSummary> = Object.create(null);
  for (const [arm, stats] of buckets.entries()) {
    Object.defineProperty(byArm, arm, {
      value: Object.freeze({
        total: stats.total,
        solved: stats.solved,
        unsolved: stats.unsolved,
        incomplete: stats.incomplete,
        budgetBlocked: stats.budgetBlocked,
        verifierCalls: stats.verifierCalls,
        nodesExpanded: stats.nodesExpanded,
        ruleAttempts: stats.ruleAttempts,
        wallMs: stats.wallMs,
        missingCounterRows: stats.missingCounterRows,
        missingCounts: Object.freeze({ ...stats.missingCounts }),
        partialTotals: stats.missingCounterRows > 0,
      }),
      enumerable: true,
      writable: false,
      configurable: false,
    });
  }
  Object.freeze(byArm);

  return Object.freeze({
    runId: state.runId,
    total: state.records.length,
    solved,
    incomplete,
    partialTotals: anyPartial,
    byArm,
  });
}
