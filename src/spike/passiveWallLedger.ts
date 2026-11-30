// spike/passiveWallLedger.ts — THE HUNT-FACING PASSIVE WALL LAYER
// (pre-hunt mega build, 2026-07-09, Fable 5). SPIKE-BRANCH-ONLY · NO_HEADLINE.
// Design: src/spine/PRE_HUNT_EXECUTION_DESIGN.md §5 — read it first.
//
// THE CORE PASSIVE LEDGER ALREADY EXISTS (src/core/audit/wallLedger.ts,
// C6-E2: append-only, observe-only, NO RESPONDERS, canonical keys, wrapped
// into every domain surface). This layer adds ONLY what the gold-standard
// hunt needs on top, and adds it READ-ONLY:
//
//   · per-run hunt context — run id, seed, substrate condition, sequence id;
//   · the E3 wall-shape classification (REACHABILITY / REPRESENTATION /
//     BOUND / UNKNOWN-wall-shape, fail-closed) over the FULL catalog (E4);
//   · a mechanical, deterministically-ordered wall-catalog export with an
//     EXPLICIT duplicate policy: every complete event is emitted in rawEvents;
//     the compatibility summary groups by canonicalKey and links each sighting
//     back to the exact raw event it summarizes.
//
// NEUTRALITY (load-bearing): this module never wraps a solve surface, never
// writes to the core ledger, holds no responder, no scorer, and no
// capability lever of any kind, and is imported by NOTHING in the
// production paths (default-off; the hunt harness attaches it explicitly).
// Capture is a floor-index + slice over records the core ledger already
// appended — removing this module changes zero solver behavior. The
// no-lever property is machine-pinned by the controls' source grep.

import { WallLedger, WallRecord, canonicalKey } from '../core/audit/wallLedger';

/** OI-ECN-147: v2 is the first hunt-catalog schema whose emitted form is
 * lossless for witnesses. The Run-1 manifest binds this exact version. */
export const WALL_CATALOG_SCHEMA_VERSION = 2 as const;

// ── hunt context ──────────────────────────────────────────────────────────────

export interface HuntCaptureSession {
  readonly runId: string;
  readonly seed: number;
  readonly substrateCondition: string;     // e.g. 'math0' | 'classical' | 'gametheory' | 'cross-domain'
  /** Core-ledger length at attach — the capture floor (read-only slice base). */
  readonly floor: number;
  readonly attachedAt: string;             // metadata only — never semantic
}

/** One hunt-enriched wall record. `seq` is the append order within the
 *  capture window — deterministic under replay; timestamps stay metadata. */
export interface HuntWallRecord {
  readonly record: WallRecord;
  readonly runId: string;
  readonly seed: number;
  readonly substrateCondition: string;
  readonly seq: number;
}

/** The authoritative emitted event table. This is intentionally the complete
 * HuntWallRecord shape: the frozen core record (including its witness) plus
 * the capture context. Grouped entries are a derived compatibility view. */
export interface WallCatalogRawEvent {
  readonly record: WallRecord;
  readonly runId: string;
  readonly seed: number;
  readonly substrateCondition: string;
  readonly seq: number;
}

/** Attach a capture session: stamps the run id on the core ledger (context
 *  labelling only — the ledger records with or without it) and snapshots the
 *  floor. Malformed context is refused typed (never silently coerced). */
export function attachHuntCapture(ctx: { runId: string; seed: number; substrateCondition: string }):
  | { ok: true; session: HuntCaptureSession }
  | { ok: false; refusal: string } {
  if (typeof ctx.runId !== 'string' || ctx.runId.length === 0) return { ok: false, refusal: 'runId must be a non-empty string' };
  if (!Number.isInteger(ctx.seed)) return { ok: false, refusal: 'seed must be an integer' };
  if (typeof ctx.substrateCondition !== 'string' || ctx.substrateCondition.length === 0) return { ok: false, refusal: 'substrateCondition must be a non-empty string' };
  WallLedger.setRunId(ctx.runId);
  return {
    ok: true,
    session: {
      runId: ctx.runId,
      seed: ctx.seed,
      substrateCondition: ctx.substrateCondition,
      floor: WallLedger.count(),
      attachedAt: new Date().toISOString(),
    },
  };
}

/** Collect the walls appended since the session floor, enriched. Read-only:
 *  the core records are already frozen-on-admission; this never mutates. */
export function collectHuntRecords(session: HuntCaptureSession): HuntWallRecord[] {
  const all = WallLedger.getRecords();
  return all.slice(session.floor).map((record, i) => ({
    record,
    runId: session.runId,
    seed: session.seed,
    substrateCondition: session.substrateCondition,
    seq: session.floor + i,
  }));
}

// ── E3: the mechanical wall-shape table (fail-closed; full catalog, E4) ──────

export type WallShape =
  | 'REACHABILITY-shaped'      // machinery exists; search/chaining did not find the path
  | 'REPRESENTATION-shaped'    // no licensed vocabulary can express the step / object missing
  | 'BOUND-shaped'             // budget/depth exhaustion — resolvable by budget alone
  | 'UNKNOWN-wall-shape';      // fail-closed default — never guessed

const SHAPE_TABLE: ReadonlyArray<readonly [RegExp, WallShape]> = [
  // BOUND — budget/depth/bound exhaustion.
  [/^BLOCKED[-_]search[-_]bound/i, 'BOUND-shaped'],
  [/^BLOCKED[-_]BY[-_]INDUCTION[-_]WALL/i, 'BOUND-shaped'],
  [/^BLOCKED[-_]induction[-_]wall/i, 'BOUND-shaped'],
  // REACHABILITY — a vocabulary/technique gap, empirically reachable (R2's
  // practice route decides).
  [/^BLOCKED[-_]unsupported[-_]fragment/i, 'REACHABILITY-shaped'],
  // REPRESENTATION — object-demanding walls (the R1/R2 dossier route).
  [/object[-_]required/i, 'REPRESENTATION-shaped'],              // negative / wider-sort / compound-sort / algebraic / mixed-strategy
  [/^BLOCKED[-_]unrepresentable/i, 'REPRESENTATION-shaped'],
  [/^BLOCKED[-_]license[-_]required/i, 'REPRESENTATION-shaped'],
  [/^BLOCKED[-_]probability[-_]before[-_]G5/i, 'REPRESENTATION-shaped'],
  [/^BLOCKED[-_]mixed[-_]strategy[-_]required/i, 'REPRESENTATION-shaped'],
  [/^BLOCKED[-_]no[-_]pure[-_]equilibrium/i, 'REPRESENTATION-shaped'],
];

/** Pure, total, fail-closed. Boundary REJECTED-* records are honest refusals
 *  (not capability walls) — they stay UNKNOWN-wall-shape and are carried in
 *  the catalog rather than dropped (E4: full catalog, never a subset). */
export function wallShapeOf(wallType: string): WallShape {
  for (const [re, shape] of SHAPE_TABLE) if (re.test(wallType)) return shape;
  return 'UNKNOWN-wall-shape';
}

// ── the mechanical catalog export ─────────────────────────────────────────────

export interface WallCatalogEntry {
  /** Stable content key (core canonicalKey — domain/rung/wall_type/pose). */
  readonly key: string;
  readonly wallType: string;
  readonly domain: string;
  readonly rung: string;
  readonly shape: WallShape;
  /** DUPLICATE POLICY (explicit): identical-content walls collapse into ONE
   *  entry. Losslessness lives in WallCatalog.rawEvents; every sighting below
   *  points to the precise raw event it summarizes. */
  readonly occurrences: number;
  readonly sightings: ReadonlyArray<{
    runId: string;
    seed: number;
    substrateCondition: string;
    seq: number;
    rawEventIndex: number;
  }>;
  /** Compatibility fields from the first grouped event. The canonical key
   *  does not include witness, so rawEvents — not this representative value —
   *  is authoritative for witness-level analysis. */
  readonly pose: unknown;
  readonly witness: unknown;
}

export interface WallCatalog {
  readonly schemaVersion: typeof WALL_CATALOG_SCHEMA_VERSION;
  readonly label: 'MECHANICAL-WALL-CATALOG';
  /** Complete, deterministic, pre-collapse event table. */
  readonly rawEvents: ReadonlyArray<WallCatalogRawEvent>;
  readonly entries: ReadonlyArray<WallCatalogEntry>;
  /** The E3 routing histogram over the FULL catalog (E4 honesty clause). */
  readonly shapeHistogram: Readonly<Record<WallShape, number>>;
  readonly totalWallEvents: number;        // pre-collapse count (occurrences sum)
}

export interface WallCatalogSummary {
  readonly entries: ReadonlyArray<WallCatalogEntry>;
  readonly shapeHistogram: Readonly<Record<WallShape, number>>;
  readonly totalWallEvents: number;
}

/** Deterministic compatibility view derived ONLY from the emitted raw table.
 * Exported so serialize/reload controls and later migrations can reproduce the
 * grouped view without consulting the live ledger. */
export function deriveWallCatalogSummary(rawEvents: ReadonlyArray<WallCatalogRawEvent>): WallCatalogSummary {
  const byKey = new Map<string, { events: Array<{ event: WallCatalogRawEvent; rawEventIndex: number }> }>();
  rawEvents.forEach((event, rawEventIndex) => {
    const key = canonicalKey(event.record);
    const g = byKey.get(key);
    if (g) g.events.push({ event, rawEventIndex });
    else byKey.set(key, { events: [{ event, rawEventIndex }] });
  });
  const entries: WallCatalogEntry[] = [...byKey.entries()]
    .map(([key, { events }]) => {
      const sorted = [...events].sort((a, b) => a.event.seq - b.event.seq || a.rawEventIndex - b.rawEventIndex);
      const first = sorted[0].event;
      return Object.freeze({
        key,
        wallType: first.record.wall_type,
        domain: first.record.context.domain,
        rung: first.record.context.rung,
        shape: wallShapeOf(first.record.wall_type),
        occurrences: sorted.length,
        sightings: Object.freeze(sorted.map(({ event, rawEventIndex }) => Object.freeze({
          runId: event.runId,
          seed: event.seed,
          substrateCondition: event.substrateCondition,
          seq: event.seq,
          rawEventIndex,
        }))),
        pose: first.record.pose,
        witness: first.record.witness,
      });
    })
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.sightings[0].seq - b.sightings[0].seq));

  const histogram: Record<WallShape, number> = {
    'REACHABILITY-shaped': 0, 'REPRESENTATION-shaped': 0, 'BOUND-shaped': 0, 'UNKNOWN-wall-shape': 0,
  };
  for (const e of entries) histogram[e.shape] += 1;

  return Object.freeze({
    entries: Object.freeze(entries),
    shapeHistogram: Object.freeze(histogram),
    totalWallEvents: rawEvents.length,
  });
}

const compareRawEvents = (a: WallCatalogRawEvent, b: WallCatalogRawEvent): number =>
  a.seq - b.seq
  || a.runId.localeCompare(b.runId)
  || a.seed - b.seed
  || a.substrateCondition.localeCompare(b.substrateCondition)
  || a.record.recordId.localeCompare(b.record.recordId);

/** Deterministic export. rawEvents is authoritative and ordered by capture
 * sequence with closed metadata tie-breaks; the legacy grouped fields are
 * derived from those emitted events and cannot discard witness variants. */
export function exportWallCatalog(records: ReadonlyArray<HuntWallRecord>): WallCatalog {
  const rawEvents: ReadonlyArray<WallCatalogRawEvent> = Object.freeze(records
    .map((r) => Object.freeze({
      record: r.record,
      runId: r.runId,
      seed: r.seed,
      substrateCondition: r.substrateCondition,
      seq: r.seq,
    }))
    .sort(compareRawEvents));
  const summary = deriveWallCatalogSummary(rawEvents);
  return Object.freeze({
    schemaVersion: WALL_CATALOG_SCHEMA_VERSION,
    label: 'MECHANICAL-WALL-CATALOG',
    rawEvents,
    ...summary,
  });
}
