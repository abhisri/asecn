// run/math0PremiseSetEquivalence.ts — OI-146 Lane A (Sol directive,
// 2026-07-16; banked design: src/spine/GOLD_HUNT_OI146_ALPHA_SEPARATION_
// DESIGN.md §§1-2): THE EXACT STRUCTURAL PREMISE-SET EQUIVALENCE AUTHORITY
// for the FRESH-math0-corpus separation boundary.
//
// SCOPE: held-out input separation ONLY. This module does NOT replace
// math0PremiseSetKey / math0PremiseFamilyKey anywhere (those remain the
// ruled census/family keys, name-sensitivity finding and all), and the
// generic observation-corpus checkCorpusSeparation never consumes it.
//
// CONTRACT (frozen): two premise multisets are EQUIVALENT iff a premise
// pairing and ONE GLOBAL VARIABLE BIJECTION exist such that every paired
// equation matches with — premise order ignored but MULTIPLICITY
// preserved; equality-side orientation free (the frozen math0
// equivalence's side freedom); ADD compared by RECURSIVE FLATTENING into
// an unordered operand MULTISET under the same global bijection (the
// frozen equivalence's actual sortExpr freedom — association-free, not
// merely a binary swap); SUB ordered; MUL/POW positional; every `const`
// node abstracted to ONE sentinel (constant-shifted structural clones
// collide); all other operators and AST shapes exact.
// NO algebraic rewriting, NO theorem proving, NO Z3.
//
// LANE B (2026-07-16, Sol correction round; design §8.1): the matcher is
// COMPLETE under this declared relation — full-continuation backtracking
// explores every compatible variable-map extension arising from premise
// pairing, equality-side orientation, and flattened-ADD operand pairing;
// it never commits permanently to the first locally successful choice
// when a later premise could invalidate it. The Lane-A failure memo was
// REMOVED: it was keyed by (aIdx, bIdx, map) WITHOUT the
// used-target-premise bitset failure actually depends on — unsound; at
// MAX_PREMISES=12 under signature grouping a sound memo buys nothing.
//
// TOTALITY: malformed inputs, hostile shapes, parser throws, and ANY
// exceeded bound return typed INCOMPLETE — never DISTINCT, never a thrown
// exception.

import { MathExpr, MathEquation, parseEquation } from '../domains/math0/ast';

export type PremiseSetComparison =
  | { verdict: 'EQUIVALENT'; pairing: ReadonlyArray<{ a: number; b: number }>; variableMap: Readonly<Record<string, string>> }
  | { verdict: 'DISTINCT'; why: string }
  | { verdict: 'INCOMPLETE'; reason: string };

/** FROZEN BOUNDS (design §2) — exceeding ANY returns typed INCOMPLETE. */
export const EQUIVALENCE_BOUNDS = Object.freeze({
  MAX_PREMISES: 12,
  MAX_VARS: 24,
  MAX_NODES_PER_EQUATION: 200,
  MAX_MATCH_STEPS: 50_000,
});

type Verdict = PremiseSetComparison;

const incomplete = (reason: string): Verdict => ({ verdict: 'INCOMPLETE', reason });
const distinct = (why: string): Verdict => ({ verdict: 'DISTINCT', why });

function nodeCount(e: MathExpr): number {
  switch (e.kind) {
    case 'var': case 'const': return 1;
    default: return 1 + nodeCount(e.left) + nodeCount(e.right);
  }
}

function varsOf(eqs: ReadonlyArray<MathEquation>): Set<string> {
  const s = new Set<string>();
  const walk = (e: MathExpr): void => {
    if (e.kind === 'var') { s.add(e.name); return; }
    if (e.kind === 'const') return;
    walk(e.left); walk(e.right);
  };
  for (const eq of eqs) { walk(eq.left); walk(eq.right); }
  return s;
}

/** Flatten nested ADD chains into their operand list — the frozen
 *  sortExpr freedom's real shape (Lane B, design §8.1 defect 3). An
 *  operand is any maximal non-`add` subtree; nesting/association vanish. */
function flattenAdd(e: MathExpr, acc: MathExpr[]): void {
  if (e.kind === 'add') { flattenAdd(e.left, acc); flattenAdd(e.right, acc); return; }
  acc.push(e);
}

/** NAME-FREE ORIENTATION-CANONICAL SIGNATURE (design §2, Lane-B §8.1):
 *  vars → 'V', consts → '#'; `add` nodes FLATTEN to their full operand
 *  multiset with recursively canonicalized child signatures SORTED
 *  (association-free — differently-nested ADD trees of one multiset share
 *  a signature); the equation root takes the lexicographically smaller
 *  side order — a pure-shape pairing prune that shares the ruled
 *  freedoms and carries no variable names. */
function exprSignature(e: MathExpr): string {
  switch (e.kind) {
    case 'var': return 'V';
    case 'const': return '#';
    case 'add': {
      const ops: MathExpr[] = [];
      flattenAdd(e, ops);
      return `(+ ${ops.map(exprSignature).sort().join(' ')})`;
    }
    case 'sub': return `(- ${exprSignature(e.left)} ${exprSignature(e.right)})`;
    case 'mul': return `(* ${exprSignature(e.left)} ${exprSignature(e.right)})`;
    case 'pow': return `(^ ${exprSignature(e.left)} ${exprSignature(e.right)})`;
  }
}
function equationSignature(eq: MathEquation): string {
  const l = exprSignature(eq.left); const r = exprSignature(eq.right);
  return l <= r ? `${l}=${r}` : `${r}=${l}`;
}

/** Parse one side of the comparison under the COMMITTED parser only.
 *  Returns null on any malformation (the caller types INCOMPLETE). */
function parseSide(premises: unknown): { eqs: MathEquation[]; problem: string | null } {
  if (!Array.isArray(premises)) return { eqs: [], problem: 'premises is not an array' };
  if (premises.length === 0) return { eqs: [], problem: 'premises is empty' };
  if (premises.length > EQUIVALENCE_BOUNDS.MAX_PREMISES) return { eqs: [], problem: `premise count ${premises.length} exceeds MAX_PREMISES=${EQUIVALENCE_BOUNDS.MAX_PREMISES}` };
  const eqs: MathEquation[] = [];
  for (const [i, p] of premises.entries()) {
    if (typeof p !== 'string') return { eqs: [], problem: `premises[${i}] is not a string` };
    let eq: MathEquation;
    try { eq = parseEquation(p); } catch (e) { return { eqs: [], problem: `premises[${i}] '${String(p).slice(0, 40)}' does not parse under the committed parser (${e instanceof Error ? e.message.slice(0, 60) : 'parse fault'})` }; }
    const n = nodeCount(eq.left) + nodeCount(eq.right);
    if (n > EQUIVALENCE_BOUNDS.MAX_NODES_PER_EQUATION) return { eqs: [], problem: `premises[${i}] carries ${n} nodes — exceeds MAX_NODES_PER_EQUATION=${EQUIVALENCE_BOUNDS.MAX_NODES_PER_EQUATION}` };
    eqs.push(eq);
  }
  return { eqs, problem: null };
}

/** THE AUTHORITY. Total; typed; never throws. */
export function compareMath0PremiseSets(aPremises: unknown, bPremises: unknown): PremiseSetComparison {
  try {
    const A = parseSide(aPremises);
    if (A.problem !== null) return incomplete(`side A: ${A.problem}`);
    const B = parseSide(bPremises);
    if (B.problem !== null) return incomplete(`side B: ${B.problem}`);
    if (A.eqs.length !== B.eqs.length) return distinct(`premise multiplicity differs (${A.eqs.length} vs ${B.eqs.length})`);
    const aVars = varsOf(A.eqs); const bVars = varsOf(B.eqs);
    if (aVars.size > EQUIVALENCE_BOUNDS.MAX_VARS || bVars.size > EQUIVALENCE_BOUNDS.MAX_VARS) {
      return incomplete(`variable count ${Math.max(aVars.size, bVars.size)} exceeds MAX_VARS=${EQUIVALENCE_BOUNDS.MAX_VARS}`);
    }
    if (aVars.size !== bVars.size) return distinct(`variable counts differ (${aVars.size} vs ${bVars.size}) — no bijection exists`);

    // signature grouping (pure shape; shares the ruled orientation freedoms).
    const aSigs = A.eqs.map(equationSignature);
    const bSigs = B.eqs.map(equationSignature);
    const groupCount = (sigs: string[]): Map<string, number[]> => {
      const g = new Map<string, number[]>();
      sigs.forEach((s, i) => { const arr = g.get(s) ?? []; arr.push(i); g.set(s, arr); });
      return g;
    };
    const aGroups = groupCount(aSigs);
    const bGroups = groupCount(bSigs);
    if (aGroups.size !== bGroups.size) return distinct('structural signature groups differ');
    for (const [sig, idxs] of aGroups) {
      const other = bGroups.get(sig);
      if (other === undefined || other.length !== idxs.length) {
        return distinct(`structural signature multiplicity differs for shape ${sig.slice(0, 40)}`);
      }
    }

    // COMPLETE backtracking pairing with ONE GLOBAL variable bijection
    // (Lane B, design §8.1): continuation-passing search — a match step
    // succeeds iff SOME way of matching admits the continuation, so a
    // later premise's failure resumes EVERY earlier alternative (premise
    // pairing × equality orientation × flattened-ADD operand pairing ×
    // variable-map extension). Each var frame owns its binding and undoes
    // it locally on failure — the map is exactly the successful bindings
    // on true, and clean on false. NO failure memo (§8.1 defect 2).
    let steps = 0;
    const fwd = new Map<string, string>();   // A var → B var
    const rev = new Map<string, string>();   // B var → A var
    const step = (): void => { if (++steps > EQUIVALENCE_BOUNDS.MAX_MATCH_STEPS) throw new BoundExceeded(); };

    const matchExprK = (x: MathExpr, y: MathExpr, k: () => boolean): boolean => {
      step();
      if (x.kind === 'var') {
        if (y.kind !== 'var') return false;
        const f = fwd.get(x.name); const r = rev.get(y.name);
        if (f !== undefined || r !== undefined) return f === y.name && r === x.name && k();
        fwd.set(x.name, y.name); rev.set(y.name, x.name);
        if (k()) return true;
        fwd.delete(x.name); rev.delete(y.name);
        return false;
      }
      if (x.kind === 'const') return y.kind === 'const' && k();   // ONE sentinel — all constants collide (frozen abstraction rule)
      if (x.kind === 'add') {
        // Flattened n-ary ADD (the frozen sortExpr freedom, §8.1 defect 3):
        // operands compare as an UNORDERED MULTISET under the same global
        // bijection — every injective operand pairing is explored.
        if (y.kind !== 'add') return false;
        const xs: MathExpr[] = []; flattenAdd(x, xs);
        const ys: MathExpr[] = []; flattenAdd(y, ys);
        if (xs.length !== ys.length) return false;
        const used = new Array<boolean>(ys.length).fill(false);
        const choose = (i: number): boolean => {
          if (i === xs.length) return k();
          step();
          for (let j = 0; j < ys.length; j++) {
            if (used[j]) continue;
            used[j] = true;
            if (matchExprK(xs[i], ys[j], () => choose(i + 1))) return true;
            used[j] = false;
          }
          return false;
        };
        return choose(0);
      }
      if (x.kind !== y.kind) return false;
      const yb = y as Extract<MathExpr, { left: MathExpr }>;
      // SUB stays ordered; MUL/POW positional (design §1).
      return matchExprK(x.left, yb.left, () => matchExprK(x.right, yb.right, k));
    };
    // equality-side orientation (the frozen equivalence's freedom) — the
    // second orientation runs only after EVERY alternative of the first
    // (including all downstream-premise continuations) is exhausted.
    const matchEquationK = (x: MathEquation, y: MathEquation, k: () => boolean): boolean =>
      matchExprK(x.left, y.left, () => matchExprK(x.right, y.right, k))
      || matchExprK(x.left, y.right, () => matchExprK(x.right, y.left, k));

    const usedB = new Array<boolean>(B.eqs.length).fill(false);
    const pairing: Array<{ a: number; b: number }> = [];
    const assign = (aIdx: number): boolean => {
      if (aIdx === A.eqs.length) return true;
      const sig = aSigs[aIdx];
      for (const bIdx of bGroups.get(sig) ?? []) {
        if (usedB[bIdx]) continue;
        usedB[bIdx] = true;
        pairing.push({ a: aIdx, b: bIdx });
        if (matchEquationK(A.eqs[aIdx], B.eqs[bIdx], () => assign(aIdx + 1))) return true;
        pairing.pop();
        usedB[bIdx] = false;
      }
      return false;
    };

    try {
      if (assign(0)) {
        const variableMap: Record<string, string> = {};
        for (const [k, v] of fwd) variableMap[k] = v;
        return { verdict: 'EQUIVALENT', pairing: Object.freeze([...pairing]), variableMap: Object.freeze(variableMap) };
      }
      return distinct('no premise pairing admits one global variable bijection under the frozen orientation freedoms');
    } catch (e) {
      if (e instanceof BoundExceeded) return incomplete(`match-step bound exceeded (MAX_MATCH_STEPS=${EQUIVALENCE_BOUNDS.MAX_MATCH_STEPS}) — fails open to INCOMPLETE, never DISTINCT`);
      throw e;
    }
  } catch (e) {
    return incomplete(`comparison fault (${e instanceof Error ? e.message.slice(0, 80) : String(e).slice(0, 80)}) — typed, never thrown`);
  }
}

class BoundExceeded extends Error { constructor() { super('bound exceeded'); } }
