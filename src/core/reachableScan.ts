// core/reachableScan.ts — the SHARED structural-reachability walker.
//
// One traversal engine behind the three domain guards that each check whether a
// caller-provided object carries any denylisted property name anywhere reachable:
//   · gametheory  scanForbiddenFields   (antiSmuggling.ts)
//   · math0       validatePose          (livePoses.ts)
//   · kernel      assertNoOracleLeak     (discoveryLoop.ts)
// The three hand-written traversals had each covered only PART of the reachable
// surface (Object.keys missed non-enumerable/symbol/inherited; for..in missed
// non-enumerable/symbol; none scanned Map/Set contents) and diverged on totality
// (only one handled throwing accessors; none bounded a churning prototype chain).
// This module is traversal ONLY — no denylists, no verdicts. Each domain supplies
// hooks and keeps its own denylist + verdict shape as a thin wrapper.
//
// COMPLETENESS: visits every node reachable via own AND inherited keys, string
// AND symbol, enumerable AND non-enumerable; descends into function values; scans
// Map/Set entries (contents live in internal slots, invisible to key enumeration).
//
// NAME CHECKS RIDE THE BOUNDED ENUMERATION, NOT `in`. A domain's denylisted-name
// test is fed the keys the walker already enumerates at each prototype level, via
// the `onKeys` hook. This is deliberate: the `in` operator walks the whole
// prototype chain per call, so on a Proxy whose getPrototypeOf trap fabricates a
// fresh object every call, `f in node` HANGS — and a hang is uncatchable by
// try/catch. Enumerating per level under a depth budget bounds it. (Trade-off: a
// denylisted name shadowed onto a BUILT-IN prototype — Object.prototype.answer —
// is not caught here; that is global-prototype-pollution, a separate concern from
// per-input scanning, and no honest or test input exercises it.)
//
// TOTALITY (fail-closed — never throws, never hangs): every meta-op
// (Reflect.ownKeys, getPrototypeOf, the property read, the hooks) is wrapped, so a
// throwing Proxy trap or getter becomes a typed 'unscannable' stop. A prototype
// chain that never terminates is bounded by a per-node depth budget; an
// identity-churning read trap that defeats the cycle guard is bounded by a global
// node budget. Built-in prototypes terminate the walk so honest class-shaped values
// (Map, Date, …) are not over-walked into receiver-mismatch TypeErrors.

const BUILTIN_PROTOS: ReadonlySet<object> = new Set<object>(
  [
    Object.prototype, Array.prototype, Function.prototype,
    Date.prototype, RegExp.prototype, Map.prototype, Set.prototype,
    WeakMap.prototype, WeakSet.prototype, Promise.prototype, Error.prototype,
  ].filter((p): p is object => !!p),
);

const NODE_BUDGET = 1_000_000;   // total nodes visited across the scan — bounds identity-churn recursion
const DEPTH_BUDGET = 10_000;     // prototype-chain depth per node — bounds getPrototypeOf churn

/** Classify a node as a built-in keyed collection via INTERNAL-SLOT method calls.
 *  `instanceof` is unusable here: it walks the prototype chain, so it HANGS on a
 *  getPrototypeOf-churning Proxy (and a hang is uncatchable). A slot method
 *  (`Map.prototype.has.call`) touches only the internal slot — bounded — and
 *  throws on any receiver lacking that slot, so detection is exact and total. */
function collectionKind(node: object): 'map' | 'set' | 'weak' | null {
  try { WeakMap.prototype.has.call(node as never, {} as never); return 'weak'; } catch { /* not a WeakMap */ }
  try { WeakSet.prototype.has.call(node as never, {} as never); return 'weak'; } catch { /* not a WeakSet */ }
  try { Map.prototype.has.call(node as never, undefined as never); return 'map'; } catch { /* not a Map */ }
  try { Set.prototype.has.call(node as never, undefined as never); return 'set'; } catch { /* not a Set */ }
  return null;
}

export type ScanResult<T> =
  | { kind: 'hit'; detail: T; path: string }
  | { kind: 'unscannable'; reason: string; path: string }
  | null;

export interface ScanHooks<T> {
  /** Runs with the own keys of every visited level (own object AND each prototype
   *  level, string + symbol, enumerable or not). The domain checks membership in
   *  its denylist here. Return a non-null detail to STOP with a hit. */
  onKeys?: (keys: PropertyKey[], path: string) => T | null;
  /** Runs on every visited string value (only the kernel's vocabulary check uses
   *  this). Return a non-null detail to STOP with a hit. */
  onString?: (value: string, path: string) => T | null;
}

export function reachableScan<T>(input: unknown, hooks: ScanHooks<T>, rootPath = 'input'): ScanResult<T> {
  const seen = new Set<object>();
  let budget = NODE_BUDGET;

  const check = (keys: PropertyKey[], path: string): ScanResult<T> => {
    if (!hooks.onKeys) return null;
    let hit: T | null;
    try { hit = hooks.onKeys(keys, path); } catch { return { kind: 'unscannable', reason: 'onKeys hook threw', path }; }
    return hit != null ? { kind: 'hit', detail: hit, path } : null;
  };

  const walk = (o: unknown, path: string): ScanResult<T> => {
    if (typeof o === 'string') {
      if (hooks.onString) {
        let hit: T | null;
        try { hit = hooks.onString(o, path); } catch { return { kind: 'unscannable', reason: 'string hook threw', path }; }
        if (hit != null) return { kind: 'hit', detail: hit, path };
      }
      return null;
    }
    if (o === null || (typeof o !== 'object' && typeof o !== 'function')) return null;
    const node = o as object;
    if (seen.has(node)) return null;
    seen.add(node);
    if (--budget <= 0) return { kind: 'unscannable', reason: 'node budget exhausted (identity-churn or pathological size)', path };

    // Map/Set entries live in internal slots — invisible to key enumeration.
    // Detect by internal slot (bounded), never `instanceof` (which walks — and
    // hangs on — a churning prototype chain).
    let mapEntries: [unknown, unknown][] | null = null;
    let setValues: unknown[] | null = null;
    const kind = collectionKind(node);
    if (kind === 'weak') return { kind: 'unscannable', reason: 'WeakMap/WeakSet contents are unenumerable — fail closed', path };
    try {
      if (kind === 'map') mapEntries = Array.from((node as Map<unknown, unknown>).entries());
      else if (kind === 'set') setValues = Array.from((node as Set<unknown>).values());
    } catch { return { kind: 'unscannable', reason: 'collection introspection threw', path }; }
    if (mapEntries) {
      const strKeys = mapEntries.map(([k]) => k).filter((k): k is string => typeof k === 'string') as PropertyKey[];
      const kh = check(strKeys, `${path}<map-key>`); if (kh) return kh;   // denylisted names hiding as string keys
      for (let i = 0; i < mapEntries.length; i++) {
        const [k, v] = mapEntries[i];
        const hk = walk(k, `${path}<map-key[${i}]>`); if (hk) return hk;
        const hv = walk(v, `${path}<map-val[${i}]>`); if (hv) return hv;
      }
    }
    if (setValues) {
      for (let i = 0; i < setValues.length; i++) { const hs = walk(setValues[i], `${path}<set[${i}]>`); if (hs) return hs; }
    }

    // enumerate own keys across the prototype chain (string + symbol, enumerable or
    // not), terminating at built-ins; check each level's keys against the denylist
    // AND recurse into each value to reach nested containers hanging off any level.
    let level: object | null = node;
    let depth = 0;
    while (level !== null && !BUILTIN_PROTOS.has(level)) {
      if (++depth > DEPTH_BUDGET) return { kind: 'unscannable', reason: 'prototype chain exceeded depth budget (getPrototypeOf churn)', path };
      let keys: PropertyKey[];
      try { keys = Reflect.ownKeys(level); } catch { return { kind: 'unscannable', reason: 'Reflect.ownKeys trap threw', path }; }
      const kh = check(keys, path); if (kh) return kh;
      for (const key of keys) {
        let value: unknown;
        try { value = (node as Record<PropertyKey, unknown>)[key as never]; } catch { return { kind: 'unscannable', reason: `getter for "${String(key)}" threw`, path: `${path}.${String(key)}` }; }
        const hit = walk(value, `${path}.${String(key)}`);
        if (hit) return hit;
      }
      try { level = Object.getPrototypeOf(level); } catch { return { kind: 'unscannable', reason: 'getPrototypeOf trap threw', path }; }
    }
    return null;
  };

  return walk(input, rootPath);
}
