/**
 * Finite Normal-Form Game Theory DomainPack — REAL Payoff-Matrix Evaluator & Equilibrium Verifier.
 *
 * Supports TWO seamlessly integrated modes on the exact same `Term` representation:
 *
 * 1. CONCRETE PAYOFF-MATRIX MODE (whenever `pay(r, c, u_row, u_col)` facts appear in `premises`):
 *    Parses the exact m×n payoff matrix from the `pay(...)` terms and INDEPENDENTLY
 *    computes from the raw payoffs:
 *      - Strict dominance (`dom(r1, r2)`, `dom_row(r1, r2)`, `dom_col(c1, c2)`)
 *      - Best responses (`br_row(r, c)`, `br(c, r)`, `br_col(c, r)`)
 *      - Iterative Elimination of Strictly Dominated Strategies (`elim`, `surv`, `iesds_eq`)
 *      - Pure Nash equilibria (`nash(r, c)`) and absence of pure Nash (`no_pure_nash()`)
 *    Returns `REJECTED-invalid` with a concrete numerical profitable-deviation
 *    counterexample whenever a claim fails on the matrix.
 *
 * 2. ABSTRACT SCHEMATIC MODE (no `pay(...)` facts — e.g. `alphaGeneralize` & schematic
 *    rule chaining in `UniversalECN`):
 *    Verifies entailment under the exact game-theoretic dominance / IESDS / Nash laws.
 */

import { Term, V, K, App, collectVars, substitute, termEquals } from '../core/term';
import { DomainPack, SchematicRule, VerificationOutcome } from '../core/domainPack';

// ── Functional-term parser supporting negative integer payoffs ───────────────

export function parseGameTerm(src: string): Term {
  const s = src.trim();
  const lp = s.indexOf('(');
  if (lp === -1) {
    if (/^-?[0-9]+$/.test(s)) return K(s);
    return V(s);
  }
  if (!s.endsWith(')')) throw new Error(`GameTheory parser: missing ')' in "${src}"`);
  const op = s.slice(0, lp).trim();
  const inner = s.slice(lp + 1, -1).trim();
  if (!inner) return App(op, []);

  const args: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '(') depth++;
    else if (inner[i] === ')') depth--;
    else if (inner[i] === ',' && depth === 0) {
      args.push(inner.slice(start, i).trim());
      start = i + 1;
    }
  }
  args.push(inner.slice(start).trim());
  return App(op, args.map(parseGameTerm));
}

export function printGameTerm(t: Term): string {
  if (t.kind === 'var') return t.name;
  if (t.kind === 'const') return t.value;
  return `${t.op}(${t.args.map(printGameTerm).join(', ')})`;
}

// ── Concrete Normal-Form Payoff Matrix Extraction & Independent Solver ───────

export interface PayoffCell {
  p0: number;
  p1: number;
}

export interface NormalFormMatrix {
  rows: string[];
  cols: string[];
  cells: Map<string, PayoffCell>; // key = `${row}|${col}`
}

function atomName(t: Term): string | null {
  if (t.kind === 'var') return t.name;
  if (t.kind === 'const') return t.value;
  return null;
}

function numVal(t: Term): number | null {
  if (t.kind === 'const' && /^-?[0-9]+$/.test(t.value)) return Number(t.value);
  return null;
}

export type PayoffMatrixExtraction =
  | { kind: 'none' }
  | { kind: 'invalid'; reason: string }
  | { kind: 'matrix'; matrix: NormalFormMatrix };

export function extractPayoffMatrix(premises: readonly Term[]): PayoffMatrixExtraction {
  const anyPayTerms = premises.filter((t) => t.kind === 'app' && t.op === 'pay');
  if (anyPayTerms.length === 0) return { kind: 'none' };

  const rowSet = new Set<string>();
  const colSet = new Set<string>();
  const cells = new Map<string, PayoffCell>();

  for (const t of anyPayTerms) {
    if (t.kind !== 'app' || t.args.length !== 4) {
      return { kind: 'invalid', reason: `malformed pay() arity: ${printGameTerm(t)}` };
    }
    const r = atomName(t.args[0]);
    const c = atomName(t.args[1]);
    const u0 = numVal(t.args[2]);
    const u1 = numVal(t.args[3]);
    if (r === null || c === null || u0 === null || u1 === null) {
      return { kind: 'invalid', reason: `non-atomic action or non-integer payoff in ${printGameTerm(t)}` };
    }
    const key = `${r}|${c}`;
    const existing = cells.get(key);
    if (existing && (existing.p0 !== u0 || existing.p1 !== u1)) {
      return { kind: 'invalid', reason: `conflicting duplicate payoff cell (${r}, ${c})` };
    }
    rowSet.add(r);
    colSet.add(c);
    cells.set(key, { p0: u0, p1: u1 });
  }

  const rows = [...rowSet];
  const cols = [...colSet];
  // Require a complete m×n payoff table; never silently fall back to symbolic reasoning
  for (const r of rows) {
    for (const c of cols) {
      if (!cells.has(`${r}|${c}`)) {
        return { kind: 'invalid', reason: `incomplete payoff table: missing cell (${r}, ${c})` };
      }
    }
  }
  return { kind: 'matrix', matrix: { rows, cols, cells } };
}

function cell(m: NormalFormMatrix, r: string, c: string): PayoffCell {
  return m.cells.get(`${r}|${c}`)!;
}

function strictlyDominatesRow(m: NormalFormMatrix, r1: string, r2: string, activeCols: readonly string[]): boolean {
  if (r1 === r2 || activeCols.length === 0) return false;
  return activeCols.every((c) => cell(m, r1, c).p0 > cell(m, r2, c).p0);
}

function strictlyDominatesCol(m: NormalFormMatrix, c1: string, c2: string, activeRows: readonly string[]): boolean {
  if (c1 === c2 || activeRows.length === 0) return false;
  return activeRows.every((r) => cell(m, r, c1).p1 > cell(m, r, c2).p1);
}

function isRowBestResponse(m: NormalFormMatrix, r: string, c: string): { ok: boolean; better?: string; betterPayoff?: number; curPayoff?: number } {
  const cur = cell(m, r, c).p0;
  for (const rAlt of m.rows) {
    const alt = cell(m, rAlt, c).p0;
    if (alt > cur) return { ok: false, better: rAlt, betterPayoff: alt, curPayoff: cur };
  }
  return { ok: true };
}

function isColBestResponse(m: NormalFormMatrix, c: string, r: string): { ok: boolean; better?: string; betterPayoff?: number; curPayoff?: number } {
  const cur = cell(m, r, c).p1;
  for (const cAlt of m.cols) {
    const alt = cell(m, r, cAlt).p1;
    if (alt > cur) return { ok: false, better: cAlt, betterPayoff: alt, curPayoff: cur };
  }
  return { ok: true };
}

function computeIESDS(m: NormalFormMatrix): { survRows: string[]; survCols: string[]; elimRows: Set<string>; elimCols: Set<string> } {
  let survRows = [...m.rows];
  let survCols = [...m.cols];
  const elimRows = new Set<string>();
  const elimCols = new Set<string>();

  let changed = true;
  while (changed) {
    changed = false;
    for (const r2 of [...survRows]) {
      if (survRows.some((r1) => strictlyDominatesRow(m, r1, r2, survCols))) {
        survRows = survRows.filter((x) => x !== r2);
        elimRows.add(r2);
        changed = true;
      }
    }
    for (const c2 of [...survCols]) {
      if (survCols.some((c1) => strictlyDominatesCol(m, c1, c2, survRows))) {
        survCols = survCols.filter((x) => x !== c2);
        elimCols.add(c2);
        changed = true;
      }
    }
  }
  return { survRows, survCols, elimRows, elimCols };
}

function verifyAgainstMatrix(m: NormalFormMatrix, conclusion: Term): VerificationOutcome {
  if (conclusion.kind !== 'app') {
    return { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { reason: 'non-predicate conclusion' } };
  }
  const op = conclusion.op;
  const a0 = conclusion.args[0] ? atomName(conclusion.args[0]) : null;
  const a1 = conclusion.args[1] ? atomName(conclusion.args[1]) : null;

  if ((op === 'dom' || op === 'dom_row') && a0 && a1) {
    if (!m.rows.includes(a0) || !m.rows.includes(a1)) {
      return { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { reason: `unknown row action` } };
    }
    if (strictlyDominatesRow(m, a0, a1, m.cols)) {
      return { ok: true, label: 'SOLVED-valid', decider: 'gametheory-matrix' };
    }
    const witnessCol = m.cols.find((c) => cell(m, a0, c).p0 <= cell(m, a1, c).p0) ?? m.cols[0];
    return {
      ok: false,
      label: 'REJECTED-invalid',
      decider: 'gametheory-matrix',
      countermodel: {
        col: witnessCol,
        detail: `${a0} gets ${cell(m, a0, witnessCol).p0} <= ${a1} gets ${cell(m, a1, witnessCol).p0} against ${witnessCol}`,
      },
    };
  }

  if (op === 'dom_col' && a0 && a1) {
    if (!m.cols.includes(a0) || !m.cols.includes(a1)) {
      return { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { reason: `unknown col action` } };
    }
    if (strictlyDominatesCol(m, a0, a1, m.rows)) {
      return { ok: true, label: 'SOLVED-valid', decider: 'gametheory-matrix' };
    }
    const witnessRow = m.rows.find((r) => cell(m, r, a0).p1 <= cell(m, r, a1).p1) ?? m.rows[0];
    return {
      ok: false,
      label: 'REJECTED-invalid',
      decider: 'gametheory-matrix',
      countermodel: {
        row: witnessRow,
        detail: `${a0} gets ${cell(m, witnessRow, a0).p1} <= ${a1} gets ${cell(m, witnessRow, a1).p1} against ${witnessRow}`,
      },
    };
  }

  if (op === 'br_row' && a0 && a1 && m.rows.includes(a0) && m.cols.includes(a1)) {
    const br = isRowBestResponse(m, a0, a1);
    return br.ok
      ? { ok: true, label: 'SOLVED-valid', decider: 'gametheory-matrix' }
      : {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'gametheory-matrix',
          countermodel: { deviation: `row ${br.better} (${br.betterPayoff}) > ${a0} (${br.curPayoff}) vs ${a1}` },
        };
  }

  if ((op === 'br' || op === 'br_col') && a0 && a1 && m.cols.includes(a0) && m.rows.includes(a1)) {
    const br = isColBestResponse(m, a0, a1);
    return br.ok
      ? { ok: true, label: 'SOLVED-valid', decider: 'gametheory-matrix' }
      : {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'gametheory-matrix',
          countermodel: { deviation: `col ${br.better} (${br.betterPayoff}) > ${a0} (${br.curPayoff}) vs ${a1}` },
        };
  }

  if (op === 'nash' && a0 && a1 && m.rows.includes(a0) && m.cols.includes(a1)) {
    const rBr = isRowBestResponse(m, a0, a1);
    if (!rBr.ok) {
      return {
        ok: false,
        label: 'REJECTED-invalid',
        decider: 'gametheory-matrix',
        countermodel: { player: 'row', deviation: `${rBr.better} (${rBr.betterPayoff}) > ${a0} (${rBr.curPayoff}) vs ${a1}` },
      };
    }
    const cBr = isColBestResponse(m, a1, a0);
    if (!cBr.ok) {
      return {
        ok: false,
        label: 'REJECTED-invalid',
        decider: 'gametheory-matrix',
        countermodel: { player: 'col', deviation: `${cBr.better} (${cBr.betterPayoff}) > ${a1} (${cBr.curPayoff}) vs ${a0}` },
      };
    }
    return { ok: true, label: 'SOLVED-valid', decider: 'gametheory-matrix' };
  }

  if (op === 'no_pure_nash' && conclusion.args.length === 0) {
    for (const r of m.rows) {
      for (const c of m.cols) {
        if (isRowBestResponse(m, r, c).ok && isColBestResponse(m, c, r).ok) {
          return {
            ok: false,
            label: 'REJECTED-invalid',
            decider: 'gametheory-matrix',
            countermodel: { pureNashWitness: `(${r}, ${c})` },
          };
        }
      }
    }
    return { ok: true, label: 'SOLVED-valid', decider: 'gametheory-matrix' };
  }

  const iesds = computeIESDS(m);
  if (op === 'elim_row' && a0) {
    if (!m.rows.includes(a0)) {
      return { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { reason: `unknown row action: ${a0}` } };
    }
    return iesds.elimRows.has(a0)
      ? { ok: true, label: 'SOLVED-valid', decider: 'gametheory-matrix' }
      : { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { survivingRow: a0 } };
  }
  if (op === 'elim_col' && a0) {
    if (!m.cols.includes(a0)) {
      return { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { reason: `unknown col action: ${a0}` } };
    }
    return iesds.elimCols.has(a0)
      ? { ok: true, label: 'SOLVED-valid', decider: 'gametheory-matrix' }
      : { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { survivingCol: a0 } };
  }
  if (op === 'elim' && a0) {
    const inRows = m.rows.includes(a0);
    const inCols = m.cols.includes(a0);
    if (!inRows && !inCols) {
      return { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { reason: `unknown action: ${a0}` } };
    }
    const ok = (inRows ? iesds.elimRows.has(a0) : true) && (inCols ? iesds.elimCols.has(a0) : true);
    return ok
      ? { ok: true, label: 'SOLVED-valid', decider: 'gametheory-matrix' }
      : { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { survivor: a0 } };
  }
  if (op === 'surv_row' && a0) {
    if (!m.rows.includes(a0)) {
      return { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { reason: `unknown row action: ${a0}` } };
    }
    return iesds.survRows.includes(a0)
      ? { ok: true, label: 'SOLVED-valid', decider: 'gametheory-matrix' }
      : { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { eliminatedRow: a0 } };
  }
  if (op === 'surv_col' && a0) {
    if (!m.cols.includes(a0)) {
      return { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { reason: `unknown col action: ${a0}` } };
    }
    return iesds.survCols.includes(a0)
      ? { ok: true, label: 'SOLVED-valid', decider: 'gametheory-matrix' }
      : { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { eliminatedCol: a0 } };
  }
  if (op === 'surv' && a0) {
    const inRows = m.rows.includes(a0);
    const inCols = m.cols.includes(a0);
    if (!inRows && !inCols) {
      return { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { reason: `unknown action: ${a0}` } };
    }
    const ok = (inRows ? iesds.survRows.includes(a0) : true) && (inCols ? iesds.survCols.includes(a0) : true);
    return ok
      ? { ok: true, label: 'SOLVED-valid', decider: 'gametheory-matrix' }
      : { ok: false, label: 'REJECTED-invalid', decider: 'gametheory-matrix', countermodel: { eliminated: a0 } };
  }
  if (op === 'iesds_eq' && a0 && a1) {
    const ok =
      iesds.survRows.length === 1 &&
      iesds.survCols.length === 1 &&
      iesds.survRows[0] === a0 &&
      iesds.survCols[0] === a1 &&
      isRowBestResponse(m, a0, a1).ok &&
      isColBestResponse(m, a1, a0).ok;
    return ok
      ? { ok: true, label: 'SOLVED-valid', decider: 'gametheory-matrix' }
      : {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'gametheory-matrix',
          countermodel: { survRows: iesds.survRows.join(','), survCols: iesds.survCols.join(',') },
        };
  }

  return {
    ok: false,
    label: 'REJECTED-invalid',
    decider: 'gametheory-matrix',
    countermodel: { reason: `unsupported or false matrix claim: ${printGameTerm(conclusion)}` },
  };
}

// ── Abstract Schematic Closure (when no concrete `pay(...)` matrix is present) ─

function closureEntails(premises: readonly Term[], conclusion: Term): boolean {
  const facts: Term[] = [...premises];
  const has = (t: Term): boolean => facts.some((f) => termEquals(f, t));
  const add = (t: Term): boolean => {
    if (has(t)) return false;
    facts.push(t);
    return true;
  };

  let changed = true;
  let guard = 0;
  while (changed && guard++ < 64) {
    changed = false;
    const snap = [...facts];
    for (const f of snap) {
      if (f.kind !== 'app') continue;
      if (f.op === 'dom' && f.args.length === 2) {
        if (add(App('elim', [f.args[1]]))) changed = true;
        for (const g of snap) {
          if (g.kind === 'app' && g.op === 'dom' && g.args.length === 2 && termEquals(f.args[1], g.args[0])) {
            if (add(App('dom', [f.args[0], g.args[1]]))) changed = true;
          }
        }
      }
      if (f.op === 'pair' && f.args.length === 2) {
        if (has(App('elim', [f.args[1]]))) {
          if (add(App('surv', [f.args[0]]))) changed = true;
        }
      }
      if (f.op === 'surv' && f.args.length === 1) {
        for (const g of snap) {
          if (g.kind === 'app' && g.op === 'br' && g.args.length === 2 && termEquals(g.args[1], f.args[0])) {
            if (add(App('surv', [g.args[0]]))) changed = true;
          }
        }
      }
      if (f.op === 'br_row' && f.args.length === 2) {
        const [a, x] = f.args;
        if (has(App('br', [x, a]))) {
          if (add(App('nash', [a, x]))) changed = true;
          if (has(App('surv', [a])) && has(App('surv', [x]))) {
            if (add(App('iesds_eq', [a, x]))) changed = true;
          }
        }
      }
    }
    if (has(conclusion)) return true;
  }
  return has(conclusion);
}

export const GameTheoryPack: DomainPack = {
  id: 'gametheory',
  symmetricOps: [],
  rewriteRelationOps: [],
  parse: parseGameTerm,
  print: printGameTerm,

  async verify(premises: readonly Term[], conclusion: Term): Promise<VerificationOutcome> {
    // 1. If any `pay(...)` fact is present, require a valid, complete payoff matrix
    //    and evaluate directly (never silently fall back to symbolic reasoning).
    const extracted = extractPayoffMatrix(premises);
    if (extracted.kind === 'invalid') {
      return {
        ok: false,
        label: 'REJECTED-invalid',
        decider: 'gametheory-matrix',
        countermodel: { reason: extracted.reason },
      };
    }
    if (extracted.kind === 'matrix') {
      return verifyAgainstMatrix(extracted.matrix, conclusion);
    }
    // 2. Otherwise (zero `pay(...)` facts) verify abstract schematic entailment
    if (closureEntails(premises, conclusion)) {
      return { ok: true, label: 'SOLVED-valid', decider: 'gametheory-axioms' };
    }
    return {
      ok: false,
      label: 'REJECTED-invalid',
      decider: 'gametheory-axioms',
      countermodel: { note: `${printGameTerm(conclusion)} not entailed by premises` },
    };
  },

  async alphaGeneralize(
    rule: SchematicRule,
    verifyFn: (p: readonly Term[], c: Term) => Promise<VerificationOutcome>,
  ): Promise<{ ok: boolean; undecided?: boolean }> {
    const vars = new Set<string>();
    for (const p of rule.premises) collectVars(p, vars);
    collectVars(rule.conclusion, vars);
    const env = new Map<string, Term>();
    let idx = 0;
    for (const v of [...vars].sort()) env.set(v, V(`act_${idx++}`));

    const instP = rule.premises.map((p) => substitute(p, env));
    const instC = substitute(rule.conclusion, env);
    const res = await verifyFn(instP, instC);
    if (res.label === 'UNKNOWN-verifier') return { ok: false, undecided: true };
    return { ok: res.ok && res.label === 'SOLVED-valid' };
  },
};
