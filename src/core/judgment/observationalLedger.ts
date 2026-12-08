/**
 * Observational Judgment Ledger — VV.76 (Layer 2 Judgment, step 1).
 *
 * The first Layer 2 substrate: an append-only, cross-run, JSONL Ledger that
 * makes learned-technique history inspectable ACROSS runs. It is the durable,
 * technique-keyed PROJECTION of two existing trunk surfaces:
 *   - the MAL (`src/core/audit/mutationAuditLedger.ts`) — per-run, in-memory
 *     event store with `technique_promoted` / `technique_rejected` events;
 *   - the `TechniqueLibrary` export — per-technique fitness/lineage/status.
 *
 * Contract — what this module IS:
 *   - Observational ONLY. Zero solver effect. The solver never reads the Ledger.
 *   - Append-only JSONL, one JSON object per line, with a `version` per event.
 *   - Cross-run: every event carries the `runId` that produced it.
 *   - Deterministically keyed: `TechniqueJudgmentRecord.techniqueKey` is derived
 *     from `transformationType` + a structural signature of the technique's
 *     input/output patterns — NOT the non-deterministic
 *     `tech_<domain>_<millis>_<rand>` id (see C-Persist-5). Raw ids are stored
 *     as labels in `rawTechniqueIds[]`.
 *
 * Contract — what this module is NOT:
 *   - NOT decision-affecting (no quarantine/retire/rollback that changes the
 *     solver). That is VV.78+, gated behind the VV.77 BCE canary.
 *   - NOT embedded in `RunState` (keeps V5 determinism decoupled from Ledger
 *     growth).
 *   - NO robust_persistence / domain_persistence (atomic/checksum/multi-domain
 *     is VV.78 — OI-ECN-054 / OI-ECN-055). NO checksums, NO autoSave, NO
 *     compression.
 *   - NO oracle / expected-validity / answer-shaped fields. NO duplication of
 *     the full MAL event stream — only the technique-judgment projection.
 *
 * Storage uses direct `fs` (mirroring `src/core/persistence/runState.ts`, the
 * established trunk persistence idiom) because JSONL is line-oriented and the
 * JSON-object `FilesystemAdapter` cannot append lines. Per
 * `core/VV76_OBSERVATIONAL_LEDGER_MAP.md` Q9.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';

import { MutationAuditEvent } from '../audit/mutationAuditLedger';
import { LibrarySnapshot, TransformationType } from '../techniqueLibrary';

// =============================================================================
// SCHEMA
// =============================================================================

/** Schema version stamped on every Ledger event. */
export const LEDGER_SCHEMA_VERSION = 1 as const;

export type LedgerEventKind =
  | 'technique_promoted'
  | 'technique_rejected'
  | 'technique_loaded'
  | 'technique_applied'
  | 'technique_succeeded'
  | 'technique_failed'
  | 'library_loaded'
  | 'library_saved'
  | 'run_started'
  | 'run_completed'
  // VV.78 BCE canary load-gate accept/reject of a persisted-library import.
  // These are LOAD-scoped decisions only — not solver-decision-affecting.
  | 'bce_accepted'
  | 'bce_rejected';

/**
 * One append-only Ledger event. JSON-serializable: primitives, arrays of
 * primitives, nested plain objects only. No Map, no Date, no class instances.
 */
export interface LedgerEvent {
  version: number;
  eventId: string;
  runId: string;
  timestamp: string; // ISO-8601
  kind: LedgerEventKind;
  techniqueId?: string;       // raw, non-deterministic; label only
  techniqueKey?: string;      // deterministic aggregate key when resolvable
  transformationType?: string;
  problemId?: string;
  source?: 'mal' | 'library' | 'persistence' | 'runner' | 'bce';
  metrics?: Record<string, unknown>;
  tags?: string[];
}

/**
 * Cross-run aggregate view of one technique's judgment history. Recomputed
 * (derived) from the event log + the current library export; never persisted
 * as the source of truth (the event log is).
 */
export interface TechniqueJudgmentRecord {
  techniqueKey: string;
  rawTechniqueIds: string[];
  transformationType?: string;
  firstSeenRunId?: string;
  firstSeenProblemId?: string;
  successfulApplications: number;
  failedApplications: number;
  promotedCount: number;
  rejectedCount: number;
  lastSeenAt?: string;
  status: 'observed' | 'active' | 'probation' | 'deprecated' | 'unknown';
  score?: number;
  lineage?: string[];
}

// =============================================================================
// DETERMINISTIC KEYING
// =============================================================================

/**
 * Stable JSON: deterministic key order, so structurally-equal patterns
 * stringify identically regardless of insertion order.
 */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(obj[k])).join(',') + '}';
}

/**
 * Deterministic technique key: `transformationType::<sha1(patterns)[0:12]>`.
 * Input/output patterns are structural (type + canonical variable), so this is
 * stable across runs and alpha-variants — unlike the raw `tech_…` id.
 */
export function computeTechniqueKey(
  transformationType: string,
  inputPatterns: unknown,
  outputPattern: unknown,
): string {
  const sig = stableStringify(inputPatterns) + '->' + stableStringify(outputPattern);
  const hash = crypto.createHash('sha1').update(sig).digest('hex').slice(0, 12);
  return `${transformationType}::${hash}`;
}

// =============================================================================
// EVENT-ID + PATH HELPERS
// =============================================================================

let _eventCounter = 0;

/** Monotonic-ish event id; uniqueness only (not a determinism-critical field). */
function nextEventId(runId: string): string {
  _eventCounter += 1;
  return `${runId}_e${_eventCounter}`;
}

/** Ledger path for a domain — co-located with run_state.json (gitignored). */
export function getLedgerPath(domain: string): string {
  return path.join(process.cwd(), 'ecn_data_domains', domain, 'ecn_ledger.jsonl');
}

/** Construct a well-formed LedgerEvent with version + id + ISO timestamp filled. */
export function makeLedgerEvent(
  runId: string,
  kind: LedgerEventKind,
  fields: Partial<Omit<LedgerEvent, 'version' | 'eventId' | 'runId' | 'timestamp' | 'kind'>> = {},
): LedgerEvent {
  return {
    version: LEDGER_SCHEMA_VERSION,
    eventId: nextEventId(runId),
    runId,
    timestamp: new Date().toISOString(),
    kind,
    ...fields,
  };
}

// =============================================================================
// JSONL STORE (direct fs — mirrors runState.ts; FilesystemAdapter is
// JSON-object-oriented and cannot append lines, per map Q9)
// =============================================================================

/** Append one event as a JSON line. Creates parent dirs. */
export function appendLedgerEvent(ledgerPath: string, event: LedgerEvent): void {
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  fs.appendFileSync(ledgerPath, JSON.stringify(event) + '\n', 'utf8');
}

/** Append many events in order. */
export function appendLedgerEvents(ledgerPath: string, events: LedgerEvent[]): void {
  if (events.length === 0) return;
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  fs.appendFileSync(ledgerPath, events.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
}

/**
 * Load all events, in order. Missing file → empty Ledger. Skips blank lines.
 * QA-090: tolerates malformed/truncated lines (a crash mid-append leaves a partial
 * final line) — unparseable lines are skipped, never thrown, so a corrupted
 * diagnostic ledger cannot abort resume.
 */
export function loadLedgerEvents(ledgerPath: string): LedgerEvent[] {
  if (!fs.existsSync(ledgerPath)) return [];
  const text = fs.readFileSync(ledgerPath, 'utf8');
  const out: LedgerEvent[] = [];
  let skipped = 0;
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    // QA-090: the Ledger is append-only JSONL written via plain appendFileSync (NO
    // atomic write / checksum, per this module's contract), so a crash mid-append
    // can leave a truncated/malformed final line. Skip unparseable lines rather than
    // throw — the Ledger feeds judgment-bias only, never the solver, so a corrupted
    // diagnostic must fail closed, not abort resume. Mirrors the MAL importer
    // (mutationAuditLedger.ts) + persistence adapter (adapter.ts).
    try {
      out.push(JSON.parse(trimmed) as LedgerEvent);
    } catch {
      skipped += 1;
    }
  }
  if (skipped > 0) {
    console.warn(`[observationalLedger] skipped ${skipped} malformed/truncated JSONL line(s) in ${ledgerPath}`);
  }
  return out;
}

// =============================================================================
// PROJECTION: MAL → Ledger events
// =============================================================================

/**
 * Project the technique-judgment-relevant subset of MAL events into Ledger
 * events. Pure: no I/O, no MAL mutation. Only `technique_promoted` /
 * `technique_rejected` are projected — the Ledger does not duplicate the full
 * MAL stream. `runId` overrides the per-MAL runId so the Ledger groups by the
 * persistence-run that produced them.
 */
export function projectMalToLedgerEvents(
  malEvents: ReadonlyArray<MutationAuditEvent>,
  runId: string,
): LedgerEvent[] {
  const out: LedgerEvent[] = [];
  for (const e of malEvents) {
    let kind: LedgerEventKind | null = null;
    if (e.eventKind === 'technique_promoted') kind = 'technique_promoted';
    else if (e.eventKind === 'technique_rejected') kind = 'technique_rejected';
    if (kind === null) continue;

    const transformationType =
      typeof e.outputsSummary?.transformationType === 'string'
        ? (e.outputsSummary.transformationType as string)
        : typeof e.inputsSummary?.transformationType === 'string'
          ? (e.inputsSummary.transformationType as string)
          : undefined;

    out.push(
      makeLedgerEvent(runId, kind, {
        techniqueId: e.techniqueId,
        transformationType,
        problemId: e.problemId,
        source: 'mal',
        metrics: e.metrics ? { ...e.metrics } : undefined,
        tags: e.tags ? [...e.tags] : undefined,
      }),
    );
  }
  return out;
}

// =============================================================================
// PROJECTION: TechniqueLibrary export → judgment record skeletons
// =============================================================================

interface LibraryProjection {
  records: Map<string, TechniqueJudgmentRecord>;
  /** raw technique id → deterministic techniqueKey (lets MAL events fold in). */
  rawIdToKey: Map<string, string>;
}

/**
 * Build judgment-record skeletons from a library export. Read-only: never
 * mutates the library. Seeds counts from the library's existing stats
 * (problemsSolved, failureCount, status, lastUsed, lineage, euceScore).
 */
export function deriveJudgmentFromLibrary(libraryExport: LibrarySnapshot): LibraryProjection {
  const records = new Map<string, TechniqueJudgmentRecord>();
  const rawIdToKey = new Map<string, string>();

  for (const entry of libraryExport.techniques) {
    const t = entry.technique;
    const tType = t.transformationType as TransformationType as string;
    const key = computeTechniqueKey(tType, t.inputPatterns, t.outputPattern);
    rawIdToKey.set(t.id, key);

    const existing = records.get(key);
    if (existing) {
      if (!existing.rawTechniqueIds.includes(t.id)) existing.rawTechniqueIds.push(t.id);
      existing.successfulApplications += entry.score.problemsSolved ?? 0;
      existing.failedApplications += entry.score.failureCount ?? 0;
      continue;
    }

    records.set(key, {
      techniqueKey: key,
      rawTechniqueIds: [t.id],
      transformationType: tType,
      firstSeenRunId: undefined,
      firstSeenProblemId: t.originProblemId,
      successfulApplications: entry.score.problemsSolved ?? 0,
      failedApplications: entry.score.failureCount ?? 0,
      promotedCount: 0,
      rejectedCount: 0,
      lastSeenAt: entry.score.lastUsed ? new Date(entry.score.lastUsed).toISOString() : undefined,
      status: entry.status, // 'active' | 'probation' | 'deprecated'
      score: entry.score.euceScore ?? undefined,
      lineage: t.derivedFrom ? [...t.derivedFrom] : undefined,
    });
  }

  return { records, rawIdToKey };
}

// =============================================================================
// DERIVE: fold events into library-seeded records (the aggregate view)
// =============================================================================

/**
 * Compute the cross-run `TechniqueJudgmentRecord[]` aggregate. The library
 * (if provided) seeds the current fitness snapshot; the event log provides the
 * longitudinal history. Events are joined to records by raw id → key (from the
 * library), falling back to the event's own `techniqueKey`, then to a
 * transformationType bucket, then to an `unknown::…` record.
 *
 * Pure: no I/O. Read-only on both inputs.
 */
export function deriveJudgmentRecords(
  events: ReadonlyArray<LedgerEvent>,
  libraryExport?: LibrarySnapshot,
): TechniqueJudgmentRecord[] {
  const proj = libraryExport
    ? deriveJudgmentFromLibrary(libraryExport)
    : { records: new Map<string, TechniqueJudgmentRecord>(), rawIdToKey: new Map<string, string>() };
  const { records, rawIdToKey } = proj;

  const ensure = (key: string, tType?: string): TechniqueJudgmentRecord => {
    let r = records.get(key);
    if (!r) {
      r = {
        techniqueKey: key,
        rawTechniqueIds: [],
        transformationType: tType,
        successfulApplications: 0,
        failedApplications: 0,
        promotedCount: 0,
        rejectedCount: 0,
        status: 'observed',
      };
      records.set(key, r);
    }
    return r;
  };

  for (const ev of events) {
    // Resolve the aggregate key for this event.
    let key: string | undefined;
    if (ev.techniqueId && rawIdToKey.has(ev.techniqueId)) key = rawIdToKey.get(ev.techniqueId);
    else if (ev.techniqueKey) key = ev.techniqueKey;
    else if (ev.transformationType) key = `${ev.transformationType}::unkeyed`;
    else if (ev.techniqueId) key = `unknown::${ev.techniqueId}`;

    if (key === undefined) continue; // run/library lifecycle event with no technique

    const rec = ensure(key, ev.transformationType);
    if (ev.techniqueId && !rec.rawTechniqueIds.includes(ev.techniqueId)) {
      rec.rawTechniqueIds.push(ev.techniqueId);
    }
    if (rec.transformationType === undefined && ev.transformationType) {
      rec.transformationType = ev.transformationType;
    }
    if (rec.firstSeenRunId === undefined) rec.firstSeenRunId = ev.runId;
    if (rec.firstSeenProblemId === undefined && ev.problemId) rec.firstSeenProblemId = ev.problemId;
    rec.lastSeenAt = ev.timestamp;

    switch (ev.kind) {
      case 'technique_promoted':
        rec.promotedCount += 1;
        break;
      case 'technique_rejected':
        rec.rejectedCount += 1;
        break;
      case 'technique_succeeded':
        rec.successfulApplications += 1;
        break;
      case 'technique_failed':
        rec.failedApplications += 1;
        break;
      default:
        break; // technique_loaded / technique_applied: provenance only
    }
  }

  return Array.from(records.values());
}
