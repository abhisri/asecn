/**
 * Unified Acquisition + Evaluation Cost Ledger.
 *
 * ZERO domain imports. Integrated into `UniversalECN` when `enableCostLedger`
 * is enabled (default `false` for unchanged disabled-path parity).
 *
 * Preserves key accounting invariants:
 *   - Keeps `verifierCalls`, `nodesExpanded`, `ruleAttempts`, and `wallMs`
 *     strictly separate (never blended into one scalar).
 *   - Coverage note: in `UniversalECN`, `nodesExpanded` and `ruleAttempts`
 *     instrument the brick-chaining search stage only; non-brick rule matching
 *     and verification stages leave them `null` (tracked in `missingCounts`).
 *   - Unknown/unavailable counters remain `null` (never silently substituted
 *     with `0`) and increment `missingCounts` in summaries.
 *   - Rejects NaN, Infinity, negative, or fractional counts without partial mutation.
 *   - Returns detached frozen snapshots so callers cannot tamper with totals.
 */

export type CostPhase = 'acquisition' | 'evaluation' | 'admission' | 'verification' | 'other';

const VALID_PHASES: ReadonlySet<string> = new Set<CostPhase>([
  'acquisition',
  'evaluation',
  'admission',
  'verification',
  'other',
]);

export interface CostEntry {
  readonly phase: CostPhase;
  readonly label: string;
  readonly verifierCalls: number | null;
  readonly nodesExpanded: number | null;
  readonly ruleAttempts: number | null;
  readonly wallMs: number | null;
}

export interface MissingCounterSummary {
  readonly verifierCalls: number;
  readonly nodesExpanded: number;
  readonly ruleAttempts: number;
  readonly wallMs: number;
}

export interface CostTotals {
  readonly entries: number;
  readonly verifierCalls: number;
  readonly nodesExpanded: number;
  readonly ruleAttempts: number;
  readonly wallMs: number;
  readonly missingCounts: MissingCounterSummary;
}

export class CostLedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CostLedgerError';
  }
}

interface MutableTotals {
  entries: number;
  verifierCalls: number;
  nodesExpanded: number;
  ruleAttempts: number;
  wallMs: number;
  missingCounts: {
    verifierCalls: number;
    nodesExpanded: number;
    ruleAttempts: number;
    wallMs: number;
  };
}

function emptyTotals(): MutableTotals {
  return {
    entries: 0,
    verifierCalls: 0,
    nodesExpanded: 0,
    ruleAttempts: 0,
    wallMs: 0,
    missingCounts: { verifierCalls: 0, nodesExpanded: 0, ruleAttempts: 0, wallMs: 0 },
  };
}

function freezeTotals(t: MutableTotals): CostTotals {
  return Object.freeze({
    entries: t.entries,
    verifierCalls: t.verifierCalls,
    nodesExpanded: t.nodesExpanded,
    ruleAttempts: t.ruleAttempts,
    wallMs: t.wallMs,
    missingCounts: Object.freeze({ ...t.missingCounts }),
  });
}

function addInto(acc: MutableTotals, e: CostEntry): void {
  acc.entries += 1;
  if (e.verifierCalls === null) acc.missingCounts.verifierCalls += 1;
  else acc.verifierCalls += e.verifierCalls;

  if (e.nodesExpanded === null) acc.missingCounts.nodesExpanded += 1;
  else acc.nodesExpanded += e.nodesExpanded;

  if (e.ruleAttempts === null) acc.missingCounts.ruleAttempts += 1;
  else acc.ruleAttempts += e.ruleAttempts;

  if (e.wallMs === null) acc.missingCounts.wallMs += 1;
  else acc.wallMs += e.wallMs;
}

function assertNullableNonNegInt(val: unknown, field: string): number | null {
  if (val === null) return null;
  if (typeof val !== 'number' || !Number.isSafeInteger(val) || val < 0) {
    throw new CostLedgerError(`Invalid ${field}: expected null or finite non-negative integer, got ${String(val)}`);
  }
  return val;
}

function assertNullableNonNegFinite(val: unknown, field: string): number | null {
  if (val === null) return null;
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
    throw new CostLedgerError(`Invalid ${field}: expected null or finite non-negative number, got ${String(val)}`);
  }
  return val;
}

export class CostLedger {
  private readonly entries: CostEntry[] = [];

  record(entry: CostEntry): void {
    if (!entry || typeof entry !== 'object') {
      throw new CostLedgerError('Invalid CostEntry: expected object');
    }
    if (typeof entry.phase !== 'string' || !VALID_PHASES.has(entry.phase)) {
      throw new CostLedgerError(`Invalid phase: "${String(entry.phase)}"`);
    }
    if (typeof entry.label !== 'string' || entry.label.trim().length === 0) {
      throw new CostLedgerError('Invalid label: expected non-empty string');
    }
    const verifierCalls = assertNullableNonNegInt(entry.verifierCalls, 'verifierCalls');
    const nodesExpanded = assertNullableNonNegInt(entry.nodesExpanded, 'nodesExpanded');
    const ruleAttempts = assertNullableNonNegInt(entry.ruleAttempts, 'ruleAttempts');
    const wallMs = assertNullableNonNegFinite(entry.wallMs, 'wallMs');

    this.entries.push(
      Object.freeze({
        phase: entry.phase,
        label: entry.label,
        verifierCalls,
        nodesExpanded,
        ruleAttempts,
        wallMs,
      }),
    );
  }

  /** Returns a detached, frozen snapshot of all recorded cost entries. */
  getEntries(): readonly CostEntry[] {
    return Object.freeze(this.entries.map((e) => Object.freeze({ ...e })));
  }

  summary(): CostTotals {
    const totals = emptyTotals();
    for (const e of this.entries) addInto(totals, e);
    return freezeTotals(totals);
  }

  byPhase(): Readonly<Record<CostPhase, CostTotals>> {
    const out: Record<CostPhase, MutableTotals> = {
      acquisition: emptyTotals(),
      evaluation: emptyTotals(),
      admission: emptyTotals(),
      verification: emptyTotals(),
      other: emptyTotals(),
    };
    for (const e of this.entries) addInto(out[e.phase], e);
    return Object.freeze({
      acquisition: freezeTotals(out.acquisition),
      evaluation: freezeTotals(out.evaluation),
      admission: freezeTotals(out.admission),
      verification: freezeTotals(out.verification),
      other: freezeTotals(out.other),
    });
  }

  toJSON(): {
    readonly totals: CostTotals;
    readonly byPhase: Readonly<Record<CostPhase, CostTotals>>;
    readonly entries: readonly CostEntry[];
  } {
    return Object.freeze({
      totals: this.summary(),
      byPhase: this.byPhase(),
      entries: this.getEntries(),
    });
  }
}
