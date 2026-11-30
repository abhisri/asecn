// math0/alphaTransform.ts — THE SHARED RUNTIME α-TRANSFORM AUTHORITY
// (OI-146 Lane B, 2026-07-16; design GOLD_HUNT_OI146_ALPHA_SEPARATION_
// DESIGN.md §8.3). ONE pure implementation of the alpha-variant renaming
// that `discovery.ts` has always applied at its generalization step —
// extracted so the OI-146 proofs consume the SAME code the runtime runs,
// never a duplicate (Sol P3: a proof about a copy is not a proof about
// the runtime).
//
// SEMANTICS (byte-identical to the pre-extraction discovery.ts locals):
//  - pool 'pqrstuvwabcdefgh' (16 names);
//  - variant v maps the idx-th variable of the caller-supplied enumeration
//    to pool[(idx + v + 1) % 16], suffixed String(v) for v ≥ 1;
//  - renameExpr/renameEq rename `var` nodes only — constants and every
//    operator shape pass through untouched (renames-only by construction).
//
// THE ENUMERATION IS THE CALLER'S: the runtime calls this with
// freeVars(...premises, goal) — which is SORTED and includes GOAL-ONLY
// variables, so goal variables interleave alphabetically and shift
// premise-variable indices. Proof-side consumers must model exactly that
// (design §8.3), not a premise-only or first-occurrence order.
//
// INJECTIVITY IS REPORTED, NEVER ASSUMED: past 16 total variables the
// modulo wraps and the map collapses names (for EVERY v — the shared
// suffix cannot separate wrapped indices).
//
// ROUND 2 (Codex DELTAS_REQUIRED 2026-07-16; design §9): reporting was
// not enough — the runtime destructured `{ map }` and IGNORED the report,
// so >16-variable problems were generalization-scored on collapsed
// variants (design §9.4 red log: technique ADMITTED, 6 verifier calls).
// `requireInjectiveAlphaVars` below is now THE single-sourced runtime
// gate: `Math0Discovery.generalization` refuses through it BEFORE any
// variant is built, and the OI-146 structural proof's overflow arm must
// obtain its refusal from THIS function (never a private re-check).

import { MathExpr, MathEquation } from './ast';

export const ALPHA_POOL: ReadonlyArray<string> = Object.freeze('pqrstuvwabcdefgh'.split(''));

/** The α-transform can rename at most this many total variables injectively. */
export const ALPHA_TOTAL_VARIABLE_BOUND = ALPHA_POOL.length;

export type AlphaInjectivityGate =
  | { ok: true; totalVars: number }
  | { ok: false; refusal: 'ALPHA-OVERFLOW-NONINJECTIVE'; totalVars: number; bound: number; detail: string };

/** THE runtime injectivity gate (round 2). Executable, not trusted: it
 *  CHECKS the pinned maps at every v the single k=6 call site uses
 *  (v ∈ 0..5) rather than reasoning about them. Any non-injective map ⇒
 *  typed refusal carrying the totals; all injective ⇒ ok. Pure and total. */
export function requireInjectiveAlphaVars(vars: ReadonlyArray<string>): AlphaInjectivityGate {
  for (let v = 0; v <= 5; v++) {
    if (!buildAlphaRenameMap(vars, v).injective) {
      return {
        ok: false,
        refusal: 'ALPHA-OVERFLOW-NONINJECTIVE',
        totalVars: vars.length,
        bound: ALPHA_TOTAL_VARIABLE_BOUND,
        detail: `the pinned ${ALPHA_TOTAL_VARIABLE_BOUND}-name pool cannot injectively rename ${vars.length} total variables (collision first observed at v=${v}) — alpha-variant generalization is untestable for this problem, so the candidate is REFUSED (typed); no variant may be produced, verified, scored, or promoted`,
      };
    }
  }
  return { ok: true, totalVars: vars.length };
}

/** The pinned map construction. Pure; total; reports injectivity. */
export function buildAlphaRenameMap(vars: ReadonlyArray<string>, v: number): { map: Map<string, string>; injective: boolean } {
  const map = new Map<string, string>();
  vars.forEach((name, idx) => map.set(name, ALPHA_POOL[(idx + v + 1) % ALPHA_POOL.length] + (v ? String(v) : '')));
  return { map, injective: new Set(map.values()).size === vars.length };
}

/** Renames-only expression walk (var nodes only; shape untouched). */
export function renameExpr(e: MathExpr, map: Map<string, string>): MathExpr {
  switch (e.kind) {
    case 'var': return { kind: 'var', name: map.get(e.name) ?? e.name };
    case 'const': return e;
    case 'add': return { kind: 'add', left: renameExpr(e.left, map), right: renameExpr(e.right, map) };
    case 'sub': return { kind: 'sub', left: renameExpr(e.left, map), right: renameExpr(e.right, map) };
    case 'mul': return { kind: 'mul', left: renameExpr(e.left, map), right: renameExpr(e.right, map) };
    case 'pow': return { kind: 'pow', left: renameExpr(e.left, map), right: renameExpr(e.right, map) };
  }
}

export function renameEq(eq: MathEquation, map: Map<string, string>): MathEquation {
  return { kind: 'eq', left: renameExpr(eq.left, map), right: renameExpr(eq.right, map) };
}
