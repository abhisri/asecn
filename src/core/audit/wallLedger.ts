/**
 * Passive Wall Ledger — §C6-E2 (spike build, 2026-07-06, Fable 5).
 *
 * Append-only recorder of TYPED WALLS: the outcomes where the engine refuses
 * to overreach and returns a typed boundary verdict (`BLOCKED-*`, `REFUSED-*`,
 * boundary `REJECTED-*`) instead of a solution. Walls are load-bearing
 * evidence — where the system tells the truth about its own boundaries — and
 * a downstream experiment catalogues them rather than mistaking them for
 * failures. One record per wall event: { pose, wall_type, witness, context }.
 *
 * Contract (mirrors observationalLedger.ts + mutationAuditLedger.ts):
 *   - Observational ONLY. Kernel-free. NO RESPONDERS: nothing reads this
 *     ledger to change a decision; no solve path branches on it.
 *   - `observe()` NEVER throws into the observed path (best-effort append,
 *     errors swallowed) and NEVER mutates or replaces pose/outcome — the
 *     wrapped surface returns the EXACT same outcome reference (certificate
 *     identity and WeakSet brands are preserved).
 *   - In-memory by default; NO file writes unless persistence is explicitly
 *     enabled (the MAL discipline: "no global persistent writes by default").
 *   - Cross-run file form is append-only JSONL via direct `fs`, one JSON
 *     object per line, tolerant loader — the observationalLedger idiom
 *     (map Q9: JSONL is line-oriented; the JSON-object FilesystemAdapter
 *     cannot append lines).
 */

import * as fs from 'fs';
import * as path from 'path';

export const WALL_LEDGER_SCHEMA_VERSION = 1 as const;

/** One append-only wall record. JSON-serializable plain data only. */
export interface WallRecord {
  version: number;
  recordId: string;
  timestamp: string;                       // ISO-8601
  context: {
    domain: string;                        // 'math0' | 'gametheory' | ...
    rung: string;                          // 'G0'..'G5' | 'live' | ...
    runId: string;
    poseKind?: string;                     // pose.kind when present (stage granularity)
  };
  wall_type: string;                       // the typed wall tag (BLOCKED-/REFUSED-/REJECTED- literal)
  pose: unknown;                           // snapshot of the input that hit the wall
  witness: unknown;                        // the outcome's own reason/evidence payload (minus the tag field)
}

/** Wall tags: BLOCKED-* / REFUSED-* / boundary REJECTED-* (hyphen or underscore
 *  spellings — e.g. BLOCKED_BY_INDUCTION_WALL). Purely a string-shape test. */
const WALL_TAG = /^(BLOCKED|REFUSED|REJECTED)[-_]/;
export function isWallTag(tag: unknown): tag is string {
  return typeof tag === 'string' && WALL_TAG.test(tag);
}

/** Extract the typed tag an outcome surfaces. A5 (2026-07-07): EXPORTED and
 *  shared with the spine (one extractor, no divergence), and extended with
 *  the `wallTag` field carrying classical's A1 typed boundaries (classical
 *  results are boolean-dialect — the tag rides its own field, not status). */
export function wallTagOf(outcome: unknown): string | null {
  if (outcome === null || typeof outcome !== 'object') return null;
  const o = outcome as { status?: unknown; verdict?: unknown; wallTag?: unknown };
  if (isWallTag(o.status)) return o.status;
  if (isWallTag(o.verdict)) return o.verdict;
  if (isWallTag(o.wallTag)) return o.wallTag;
  return null;
}

/** Snapshot for the ledger — A4 (2026-07-07): a STRUCTURED serializer that
 *  never throws into the observed path and no longer erases evidence:
 *  BigInt → {__bigint__}, Map → {__map__}, Set → {__set__}, cycles → a typed
 *  {__cycle__} marker, functions/symbols → typed {__unserializable__}.
 *  Class instances serialize by own enumerable props (best-effort structured
 *  form). The old JSON.parse(JSON.stringify(...)) threw on BigInt (degrading
 *  the WHOLE value to {unserializable}) and silently recorded a Map-shaped
 *  pose as {}. */
function safeSnapshot(value: unknown): unknown {
  try {
    return structuredSnapshot(value, new WeakSet());
  } catch {
    try {
      return { unserializable: String(value) };
    } catch {
      return { unserializable: '(value not stringifiable)' };
    }
  }
}

function structuredSnapshot(value: unknown, seen: WeakSet<object>): unknown {
  if (value === undefined) return null;
  if (value === null) return null;
  const t = typeof value;
  if (t === 'number' || t === 'string' || t === 'boolean') return value;
  if (t === 'bigint') return { __bigint__: (value as bigint).toString() };
  if (t === 'function') return { __unserializable__: 'function' };
  if (t === 'symbol') return { __unserializable__: 'symbol' };
  const obj = value as object;
  if (seen.has(obj)) return { __cycle__: true };
  seen.add(obj);
  try {
    if (Array.isArray(obj)) return obj.map((x) => structuredSnapshot(x, seen));
    if (obj instanceof Map) {
      return { __map__: [...obj.entries()].map(([k, v]) => [structuredSnapshot(k, seen), structuredSnapshot(v, seen)]) };
    }
    if (obj instanceof Set) {
      return { __set__: [...obj.values()].map((v) => structuredSnapshot(v, seen)) };
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = structuredSnapshot(v, seen);
    return out;
  } finally {
    seen.delete(obj);
  }
}

/** A3 (2026-07-07): records become IMMUTABLE on admission — a recursive
 *  freeze over the snapshot data (already plain, acyclic-marked forms), so
 *  getRecords() consumers can never corrupt the stored ledger by mutating
 *  the aliased record objects. Choice (a) freeze-on-admission over
 *  (b) clone-per-read: cheaper (one pass per record, no per-consumer copy)
 *  and strictly safer (even internal aliases are locked). */
function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  for (const v of Object.values(value as object)) deepFreeze(v);
  return Object.freeze(value);
}

/** A6 (2026-07-07): deterministic CONTENT key for consumers — a canonical
 *  key-sorted serialization over {domain, rung, wall_type, pose}, excluding
 *  recordId / timestamp / runId (all wall-clock/nondeterministic). Two
 *  records of identical content share a key across runs. */
export function canonicalKey(record: Pick<WallRecord, 'wall_type' | 'pose' | 'context'>): string {
  const stable = (v: unknown): string => {
    if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
    if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
    const keys = Object.keys(v as object).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
  };
  return stable({
    domain: record.context.domain,
    rung: record.context.rung,
    wall_type: record.wall_type,
    pose: record.pose,
  });
}

/** The outcome minus its tag field — the wall's own evidence payload. */
function witnessOf(outcome: unknown, tag: string): unknown {
  if (outcome === null || typeof outcome !== 'object') return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(outcome as Record<string, unknown>)) {
    if ((k === 'status' || k === 'verdict' || k === 'wallTag') && v === tag) continue;
    out[k] = v;
  }
  return out;
}

let _recordCounter = 0;

class WallLedgerImpl {
  private records: WallRecord[] = [];
  private enabled = true;
  private filePath: string | null = null;
  private runId = `wl_${process.pid}_${Date.now().toString(36)}`;

  /** OBSERVE-ONLY: inspect an outcome as it surfaces; append a record iff it is
   *  wall-typed. Reads pose/outcome, never mutates them; never throws. */
  observe(domain: string, rung: string, pose: unknown, outcome: unknown): void {
    if (!this.enabled) return;
    try {
      const tag = wallTagOf(outcome);
      if (tag === null) return;
      _recordCounter += 1;
      const record: WallRecord = {
        version: WALL_LEDGER_SCHEMA_VERSION,
        recordId: `${this.runId}_w${_recordCounter}`,
        timestamp: new Date().toISOString(),
        context: {
          domain,
          rung,
          runId: this.runId,
          poseKind:
            pose !== null && typeof pose === 'object' && typeof (pose as { kind?: unknown }).kind === 'string'
              ? ((pose as { kind: string }).kind)
              : undefined,
        },
        wall_type: tag,
        pose: safeSnapshot(pose),
        witness: safeSnapshot(witnessOf(outcome, tag)),
      };
      deepFreeze(record);   // A3: immutable to every consumer from admission on
      this.records.push(record);
      if (this.filePath !== null) {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        fs.appendFileSync(this.filePath, JSON.stringify(record) + '\n', 'utf8');
      }
    } catch {
      // best-effort by contract: the observer must never break the observed.
    }
  }

  // ── inspection (read-only; nothing in the solve path calls these) ───────────
  getRecords(): ReadonlyArray<WallRecord> { return [...this.records]; }
  count(): number { return this.records.length; }

  // ── lifecycle / configuration (test + experiment plumbing, not solver API) ──
  setEnabled(enabled: boolean): void { this.enabled = enabled; }
  isEnabled(): boolean { return this.enabled; }
  reset(): void { this.records = []; }
  setRunId(runId: string): void { this.runId = runId; }
  getRunId(): string { return this.runId; }

  /** Opt-in cross-run persistence: append-only JSONL at `filePath`
   *  (default: ecn_data_domains/wall_ledger.jsonl, mirroring getLedgerPath). */
  enableFilePersistence(filePath?: string): string {
    this.filePath = filePath ?? path.join(process.cwd(), 'ecn_data_domains', 'wall_ledger.jsonl');
    return this.filePath;
  }
  disableFilePersistence(): void { this.filePath = null; }

  /** Tolerant JSONL loader (the observationalLedger QA-090 idiom): missing
   *  file → empty; unparseable/truncated lines skipped, never thrown. */
  loadFromFile(filePath: string): WallRecord[] {
    if (!fs.existsSync(filePath)) return [];
    const out: WallRecord[] = [];
    for (const line of fs.readFileSync(filePath, 'utf8').split('\n')) {
      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      try { out.push(JSON.parse(trimmed) as WallRecord); } catch { /* skip malformed */ }
    }
    return out;
  }
}

/** The process-wide passive ledger. */
export const WallLedger = new WallLedgerImpl();

// ── the neutral hook: observe-only export wraps ───────────────────────────────
// A domain outcome flows out of its driver/handler; the wrap inspects it,
// records it iff wall-typed, and returns THE SAME value untouched. Exceptions
// from the wrapped function propagate unchanged (no try around the call).

export function observeWallsSync<A extends unknown[], R>(
  domain: string, rung: string, fn: (...args: A) => R,
): (...args: A) => R {
  return (...args: A): R => {
    const out = fn(...args);
    WallLedger.observe(domain, rung, args[0], out);
    return out;
  };
}

export function observeWallsAsync<A extends unknown[], R>(
  domain: string, rung: string, fn: (...args: A) => Promise<R>,
): (...args: A) => Promise<R> {
  return async (...args: A): Promise<R> => {
    const out = await fn(...args);
    WallLedger.observe(domain, rung, args[0], out);
    return out;
  };
}
