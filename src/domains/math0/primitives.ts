// math0/primitives.ts — the ECN-Math-0 structural primitive vocabulary + the
// program representation the discovery loop composes (Phase 1b, OI-ECN-083, path C).
//
// DOCTRINE (math-port/04 §4, Phase 0 §4): the primitives are WEAK and STRUCTURAL —
// accessors (LEFT/RIGHT/ARG0/ARG1) + constructors (MAKE_ADD/MAKE_EQ). A "technique"
// is a COMPOSITION of these (a ProgEq), discovered by enumeration, NOT a primitive.
// Nothing here names an algebra technique (no SOLVE/ISOLATE/DISTRIBUTE/SIMPLIFY) —
// `auditChapterTitleSmell()` enforces that.
//
// A ProgEq maps input equation(s) -> an output equation. Example discoveries the
// enumerator can reach:
//   symmetry      : MAKE_EQ(RIGHT(in0), LEFT(in0))         x=y |- y=x
//   transitivity  : MAKE_EQ(LEFT(in0),  RIGHT(in1))        x=y, y=z |- x=z

import { MathExpr, MathEquation, Eq, Add, Sub, constFold } from './ast';

// ── program representation (compositions of structural primitives) ───────────
export type ProgExpr =
  | { op: 'inLeft'; i: number }            // LEFT(input[i])
  | { op: 'inRight'; i: number }           // RIGHT(input[i])
  | { op: 'arg0'; of: ProgExpr }           // ARG0(add/sub) -> left child
  | { op: 'arg1'; of: ProgExpr }           // ARG1(add/sub) -> right child
  | { op: 'makeAdd'; l: ProgExpr; r: ProgExpr }
  | { op: 'makeSub'; l: ProgExpr; r: ProgExpr }
  | { op: 'iterate'; combiner: 'add' | 'sub'; base: ProgExpr; count: ProgExpr }
  // R0 (2026-07-25): the REPRESENTATION-EXTENSION node. Names a registered
  // extension by id and builds a term through its denotation. DEFAULT-INERT:
  // with nothing registered, interpretExpr returns undefined, and nothing
  // generates this node unless an extension is active — so every existing
  // path is byte-identical. This is the ONLY way the language can grow what
  // it EXPRESSES; caching or recombining ProgEqs never can.
  | { op: 'extBinary'; extId: string; l: ProgExpr; r: ProgExpr };   // ITERATE(op, base, count): fold the combiner op (ADD or SUB — a REAL slot the enumerator varies) `count` times over `base`. NO makeMul: a repeated sum must be DISCOVERED, and ADD is claim-bearing only because SUB is also enumerated and Z3 rejects it.
export interface ProgEq { op: 'makeEq'; l: ProgExpr; r: ProgExpr; }

// The allowed primitive names (for the anti-smuggling audit).
export const MATH0_PRIMITIVES = ['LEFT', 'RIGHT', 'ARG0', 'ARG1', 'MAKE_ADD', 'MAKE_SUB', 'MAKE_EQ', 'ITERATE'] as const;

// QA-105: ITERATE count is BOUNDED (no unbounded fold). Rung cap with margin so the
// cross-n claim set {2,3,5,10} stays reachable while a clearly-above-cap n (e.g. 100)
// fails safely. Configurable here per the math0 rung.
export const ITERATE_COUNT_CAP = 16;

/** Anti-smuggling: returns any primitive whose name is a school-algebra chapter
 *  title (should be empty). Structural accessors/constructors pass. */
export function auditChapterTitleSmell(): string[] {
  const banned = ['SOLVE', 'ISOLATE', 'DISTRIBUTE', 'FACTOR', 'SIMPLIFY', 'EXPAND',
    'COLLECT', 'NORMALIZE', 'CANCEL', 'REARRANGE', 'QUADRATIC'];
  return MATH0_PRIMITIVES.filter(p => banned.some(b => p.toUpperCase().includes(b)));
}

// ── interpreter ──────────────────────────────────────────────────────────────
/** Evaluate a ProgExpr against concrete input equations. Returns undefined if
 *  the program is not applicable (e.g. ARG0 of a non-Add). */
export function interpretExpr(p: ProgExpr, inputs: MathEquation[]): MathExpr | undefined {
  switch (p.op) {
    case 'inLeft':  return inputs[p.i]?.left;
    case 'inRight': return inputs[p.i]?.right;
    // QA-093 (anti-smuggling): ARG0/ARG1 are OPAQUE to `mul` — they read children of
    // add/sub ONLY. Peeling the factor/count off `a*n` would let ITERATE reconstruct
    // a+a+...+a by decoding the answer; multiplication must be discovered, not read out.
    case 'arg0': { const e = interpretExpr(p.of, inputs); return e && (e.kind === 'add' || e.kind === 'sub') ? e.left : undefined; }
    case 'arg1': { const e = interpretExpr(p.of, inputs); return e && (e.kind === 'add' || e.kind === 'sub') ? e.right : undefined; }
    case 'makeAdd': {
      const l = interpretExpr(p.l, inputs); const r = interpretExpr(p.r, inputs);
      return l && r ? Add(l, r) : undefined;
    }
    case 'makeSub': {
      const l = interpretExpr(p.l, inputs); const r = interpretExpr(p.r, inputs);
      return l && r ? Sub(l, r) : undefined;
    }
    case 'extBinary': {
      const l = interpretExpr(p.l, inputs); const r = interpretExpr(p.r, inputs);
      if (!l || !r) return undefined;
      // late-bound to avoid a module cycle; unregistered id -> undefined
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { applyExtension } = require('./representationExtension') as typeof import('./representationExtension');
      return applyExtension(p.extId, l, r);
    }
    case 'iterate': {
      // Fold the combiner op (ADD or SUB) `count` times over `base`. `count` MUST resolve
      // to a positive-integer CONST within the cap (QA-105). With `mul` OPAQUE (arg0/arg1
      // above), the count can NOT be peeled off `a*n` — it must arrive via an explicit count
      // carrier, so the repeated sum is genuinely reconstructed, not decoded from the product.
      const base = interpretExpr(p.base, inputs);
      const rawCnt = interpretExpr(p.count, inputs);
      // Chunk-A (Half-A): const-fold the count over SEEDED ops so `2+3` resolves to 5
      // (the child computes it). Only affects iterate-enabled paths (opt-in); additive.
      const cnt = rawCnt ? constFold(rawCnt) : undefined;
      if (!base || !cnt || cnt.kind !== 'const' || !Number.isInteger(cnt.value)) return undefined;
      if (cnt.value < 1 || cnt.value > ITERATE_COUNT_CAP) return undefined;   // QA-105: bounded
      let acc: MathExpr = base;
      for (let i = 1; i < cnt.value; i++) acc = p.combiner === 'add' ? Add(acc, base) : Sub(acc, base);
      return acc;
    }
  }
}
/** Apply a ProgEq to inputs -> output equation (or undefined if not applicable). */
export function interpretEq(p: ProgEq, inputs: MathEquation[]): MathEquation | undefined {
  const l = interpretExpr(p.l, inputs); const r = interpretExpr(p.r, inputs);
  return l && r ? Eq(l, r) : undefined;
}

// ── printer (for legible technique display) ──────────────────────────────────
export function progExprToString(p: ProgExpr): string {
  switch (p.op) {
    case 'inLeft':  return `LEFT(in${p.i})`;
    case 'inRight': return `RIGHT(in${p.i})`;
    case 'arg0':    return `ARG0(${progExprToString(p.of)})`;
    case 'arg1':    return `ARG1(${progExprToString(p.of)})`;
    case 'makeAdd': return `MAKE_ADD(${progExprToString(p.l)}, ${progExprToString(p.r)})`;
    case 'makeSub': return `MAKE_SUB(${progExprToString(p.l)}, ${progExprToString(p.r)})`;
    case 'iterate': return `ITERATE(${p.combiner.toUpperCase()}, ${progExprToString(p.base)}, ${progExprToString(p.count)})`;
    case 'extBinary': return `EXT[${p.extId}](${progExprToString(p.l)}, ${progExprToString(p.r)})`;
  }
}
export function progEqToString(p: ProgEq): string {
  return `MAKE_EQ(${progExprToString(p.l)}, ${progExprToString(p.r)})`;
}

// ── enumerator ───────────────────────────────────────────────────────────────
/** Generate candidate accessor-expressions over the given number of inputs:
 *  LEFT/RIGHT of each input, plus one level of ARG0/ARG1 (for Add subterms). */
function leafExprs(numInputs: number): ProgExpr[] {
  const base: ProgExpr[] = [];
  for (let i = 0; i < numInputs; i++) {
    base.push({ op: 'inLeft', i }, { op: 'inRight', i });
  }
  const withArgs: ProgExpr[] = [...base];
  for (const e of base) {
    withArgs.push({ op: 'arg0', of: e }, { op: 'arg1', of: e });
  }
  return withArgs;
}

/** Candidate output-EXPRESSIONS over the inputs: the leaf accessors, plus one
 *  level of MAKE_ADD over pairs of leaves. This lets "add the same term to both
 *  sides" (congruence) be REACHED as a composition MAKE_EQ(MAKE_ADD(.,t), MAKE_ADD(.,t)),
 *  without templating that shape (no smuggling — it falls out of the general grammar). */
export function exprPool(numInputs: number, enableIterate = false): ProgExpr[] {
  const leaves = leafExprs(numInputs);
  const pool: ProgExpr[] = [...leaves];
  for (const a of leaves) {
    for (const b of leaves) {
      pool.push({ op: 'makeAdd', l: a, r: b });
      pool.push({ op: 'makeSub', l: a, r: b });   // SUB enables isolation (solve-for-unknown)
      if (enableIterate) {
        // ITERATE with a REAL combiner slot: enumerate BOTH folds. ADD is only claim-bearing
        // because SUB is also tried and Z3 rejects it. OFF by default so R1-R3 / QA-091/094 /
        // the POC enumerate the exact pre-R-MUL candidate set (R-MUL is opt-in per solve).
        pool.push({ op: 'iterate', combiner: 'add', base: a, count: b });
        pool.push({ op: 'iterate', combiner: 'sub', base: a, count: b });
      }
    }
  }
  return pool;
}

/** Bounded enumeration of candidate techniques (ProgEq) for `numInputs` premises.
 *  Forms MAKE_EQ(l, r) over expression pairs (leaves + depth-1 MAKE_ADD), ordered
 *  simplest-first (leaf/leaf programs before any MAKE_ADD), capped at `maxCombos`
 *  to bound the search (the math analog of the classical MAX_COMBOS visibility cap). */
/** R0: bounded nesting depth for extension terms in the enumerator. Depth n
 *  makes k-fold folds up to k = n+1 reachable. */
export const EXT_MAX_NESTING = 4;

export function enumeratePrograms(numInputs: number, maxCombos = 4000, enableIterate = false, activeExtIds: readonly string[] = []): ProgEq[] {
  if (numInputs === 0) return []; // no premises -> nothing to compose (M0/M1 plumbing)
  let pool = exprPool(numInputs, enableIterate);
  // R0 (2026-07-25): when a representation extension is ACTIVE, the enumerator
  // may build terms through it, so the solver DISCOVERS the crossing by its
  // ordinary search rather than being handed a program. DEFAULT-INERT: with
  // no active extension the pool is byte-identical to before.
  if (activeExtIds.length > 0) {
    // Grow over the RAW LEAVES only, with bounded nesting. An earlier version
    // grew over the whole pool and produced ~480k expressions, so the
    // maxCombos cap was consumed pairing the FIRST expression against
    // everything and the target program was never emitted at any cap. Keeping
    // the extension base small is what makes the crossing findable at all.
    const leaves = leafExprs(numInputs).filter((e) => e.op === 'inLeft' || e.op === 'inRight');
    const extNodes: ProgExpr[] = [];
    for (const extId of activeExtIds) {
      let level: ProgExpr[] = [...leaves];
      for (let depth = 0; depth < EXT_MAX_NESTING; depth++) {
        const next: ProgExpr[] = [];
        for (const l of level) for (const r of leaves) next.push({ op: 'extBinary', extId, l, r });
        extNodes.push(...next);
        level = next;
      }
    }
    pool = [...pool, ...extNodes];
  }
  const complexity = (e: ProgExpr): number =>
    (e.op === 'makeAdd' || e.op === 'makeSub') ? 2 + complexity(e.l) + complexity(e.r)
    : (e.op === 'iterate') ? 2 + complexity(e.base) + complexity(e.count)
    : (e.op === 'extBinary') ? 2 + complexity(e.l) + complexity(e.r)
    : (e.op === 'arg0' || e.op === 'arg1') ? 1 + complexity(e.of) : 0;
  const sorted = [...pool].sort((a, b) => complexity(a) - complexity(b));
  const progs: ProgEq[] = [];
  for (const l of sorted) {
    for (const r of sorted) {
      progs.push({ op: 'makeEq', l, r });
      if (progs.length >= maxCombos) return progs;
    }
  }
  return progs;
}
