/**
 * Math0 Arithmetic DomainPack — backed by REAL Z3 (`z3-solver`).
 *
 * Syntax: equations `lhs = rhs` with `+`, `-`, `*`, parentheses, integer constants, variables.
 * Verifier: Z3 Int theory (premises ∧ ¬conclusion UNSAT ⇒ SOLVED-valid; SAT ⇒ REJECTED-invalid + countermodel).
 */

import { init as initZ3 } from 'z3-solver';
import { Term, V, K, App, collectVars, substitute } from '../core/term';
import { DomainPack, SchematicRule, VerificationOutcome } from '../core/domainPack';

// ── Parser ───────────────────────────────────────────────────────────────────

type Tok = { kind: 'id' | 'num' | 'op' | 'lp' | 'rp'; text: string };

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '(') { toks.push({ kind: 'lp', text: '(' }); i++; continue; }
    if (ch === ')') { toks.push({ kind: 'rp', text: ')' }); i++; continue; }
    if (ch === '=' || ch === '+' || ch === '-' || ch === '*') {
      toks.push({ kind: 'op', text: ch }); i++; continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9]/.test(src[j])) j++;
      toks.push({ kind: 'num', text: src.slice(i, j) }); i = j; continue;
    }
    if (/[A-Za-z_?]/.test(ch)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_?]/.test(src[j])) j++;
      toks.push({ kind: 'id', text: src.slice(i, j) }); i = j; continue;
    }
    throw new Error(`Math0 parser: unexpected char '${ch}' in "${src}"`);
  }
  return toks;
}

export function parseMath0(src: string): Term {
  const toks = tokenize(src);
  let pos = 0;
  const peek = () => toks[pos];
  const consume = () => toks[pos++];

  function parseEq(): Term {
    const left = parseAddSub();
    if (consume()?.text !== '=') throw new Error(`Expected '=' in "${src}"`);
    const right = parseAddSub();
    return App('eq', [left, right]);
  }
  function parseAddSub(): Term {
    let left = parseMul();
    while (peek()?.text === '+' || peek()?.text === '-') {
      const op = consume().text === '+' ? 'add' : 'sub';
      left = App(op, [left, parseMul()]);
    }
    return left;
  }
  function parseMul(): Term {
    let left = parseAtom();
    while (peek()?.text === '*') {
      consume();
      left = App('mul', [left, parseAtom()]);
    }
    return left;
  }
  function parseAtom(): Term {
    if (peek()?.text === '-') {
      consume();
      return App('sub', [K('0'), parseAtom()]);
    }
    if (peek()?.kind === 'lp') {
      consume();
      const inner = parseAddSub();
      if (consume()?.kind !== 'rp') throw new Error(`Missing ')' in "${src}"`);
      return inner;
    }
    const tok = consume();
    if (!tok) throw new Error(`Unexpected end of input in "${src}"`);
    if (tok.kind === 'num') return K(tok.text);
    if (tok.kind === 'id') return V(tok.text);
    throw new Error(`Unexpected token "${tok.text}" in "${src}"`);
  }

  const eq = parseEq();
  if (pos !== toks.length) throw new Error(`Trailing token "${toks[pos].text}" in "${src}"`);
  return eq;
}

export function printMath0(t: Term): string {
  if (t.kind === 'var') return t.name;
  if (t.kind === 'const') return t.value;
  if (t.op === 'eq') return `${printMath0(t.args[0])} = ${printMath0(t.args[1])}`;
  const sym: Record<string, string> = { add: '+', sub: '-', mul: '*' };
  return `(${printMath0(t.args[0])} ${sym[t.op] ?? t.op} ${printMath0(t.args[1])})`;
}

// ── Real Z3 Verifier ─────────────────────────────────────────────────────────

let z3CtxPromise: Promise<any> | null = null;
function getZ3(): Promise<any> {
  if (!z3CtxPromise) {
    z3CtxPromise = initZ3().then(({ Context }) => Context('main'));
  }
  return z3CtxPromise;
}

function toZ3Expr(t: Term, Z3: any, env: Map<string, any>): any {
  if (t.kind === 'const') return Z3.Int.val(t.value);
  if (t.kind === 'var') {
    let v = env.get(t.name);
    if (!v) {
      v = Z3.Int.const(t.name);
      env.set(t.name, v);
    }
    return v;
  }
  if (t.op === 'add') return toZ3Expr(t.args[0], Z3, env).add(toZ3Expr(t.args[1], Z3, env));
  if (t.op === 'sub') return toZ3Expr(t.args[0], Z3, env).sub(toZ3Expr(t.args[1], Z3, env));
  if (t.op === 'mul') return toZ3Expr(t.args[0], Z3, env).mul(toZ3Expr(t.args[1], Z3, env));
  if (t.op === 'eq') return toZ3Expr(t.args[0], Z3, env).eq(toZ3Expr(t.args[1], Z3, env));
  throw new Error(`Unsupported Math0 op: ${t.op}`);
}

export const DEFAULT_Z3_TIMEOUT_MS = 5000;
export const MAX_Z3_TIMEOUT_MS = 3_600_000;

/**
 * Validate `ECN_Z3_TIMEOUT_MS`: returns `DEFAULT_Z3_TIMEOUT_MS` (5000) when unset/empty,
 * or a strictly positive integer in `[1, MAX_Z3_TIMEOUT_MS]`. Throws `RangeError` on
 * zero, negative, fractional, nonnumeric, or out-of-range values (never silently unlimited).
 */
export function resolveZ3TimeoutMs(raw: string | undefined = process.env.ECN_Z3_TIMEOUT_MS): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_Z3_TIMEOUT_MS;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new RangeError(`Invalid ECN_Z3_TIMEOUT_MS="${raw}": expected positive integer in [1, ${MAX_Z3_TIMEOUT_MS}]`);
  }
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_Z3_TIMEOUT_MS) {
    throw new RangeError(`Invalid ECN_Z3_TIMEOUT_MS="${raw}": expected positive integer in [1, ${MAX_Z3_TIMEOUT_MS}]`);
  }
  return n;
}

export const Math0Z3Pack: DomainPack = {
  id: 'math0',
  symmetricOps: ['eq', 'add', 'mul'],
  rewriteRelationOps: ['eq'],
  parse: parseMath0,
  print: printMath0,

  async verify(premises: readonly Term[], conclusion: Term): Promise<VerificationOutcome> {
    const timeoutMs = resolveZ3TimeoutMs();
    const Z3 = await getZ3();
    const solver = new Z3.Solver();
    solver.set('timeout', timeoutMs);
    const env = new Map<string, any>();

    for (const p of premises) solver.add(toZ3Expr(p, Z3, env));
    solver.add(Z3.Not(toZ3Expr(conclusion, Z3, env)));

    const res = await solver.check();
    if (res === 'unsat') {
      return { ok: true, label: 'SOLVED-valid', decider: 'z3' };
    }
    if (res === 'sat') {
      const model = solver.model();
      const cm: Record<string, string> = {};
      for (const [name, sym] of env.entries()) {
        cm[name] = String(model.eval(sym));
      }
      return { ok: false, label: 'REJECTED-invalid', decider: 'z3', countermodel: cm };
    }
    return { ok: false, label: 'UNKNOWN-verifier', decider: 'z3', detail: String(res) };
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
    for (const v of [...vars].sort()) env.set(v, V(`alpha_u${idx++}`));

    const instP = rule.premises.map((p) => substitute(p, env));
    const instC = substitute(rule.conclusion, env);
    const res = await verifyFn(instP, instC);
    if (res.label === 'UNKNOWN-verifier') return { ok: false, undecided: true };
    return { ok: res.ok && res.label === 'SOLVED-valid' };
  },
};
