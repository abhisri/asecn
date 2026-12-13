/**
 * Classical Propositional Logic DomainPack (~100 lines).
 *
 * Syntax: ~ (not), & (and), | (or), -> (implies), <-> (iff), parentheses, atoms [A-Za-z][A-Za-z0-9_]*
 * Verifier: Exact truth-table entailment decider (returns concrete countermodel on refutation).
 */

import { Term, V, App, collectVars, substitute } from '../core/term';
import { DomainPack, SchematicRule, VerificationOutcome } from '../core/domainPack';

// ── Parser ───────────────────────────────────────────────────────────────────

type Tok = { kind: 'id' | 'op' | 'lp' | 'rp'; text: string };

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '(') { toks.push({ kind: 'lp', text: '(' }); i++; continue; }
    if (ch === ')') { toks.push({ kind: 'rp', text: ')' }); i++; continue; }
    if (src.slice(i, i + 3) === '<->') { toks.push({ kind: 'op', text: '<->' }); i += 3; continue; }
    if (src.slice(i, i + 2) === '->') { toks.push({ kind: 'op', text: '->' }); i += 2; continue; }
    if (ch === '~' || ch === '!' || ch === '¬') { toks.push({ kind: 'op', text: '~' }); i++; continue; }
    if (ch === '&' || ch === '∧') { toks.push({ kind: 'op', text: '&' }); i++; continue; }
    if (ch === '|' || ch === '∨') { toks.push({ kind: 'op', text: '|' }); i++; continue; }
    if (/[A-Za-z_?]/.test(ch)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_?]/.test(src[j])) j++;
      toks.push({ kind: 'id', text: src.slice(i, j) });
      i = j;
      continue;
    }
    throw new Error(`Classical parser: unexpected char '${ch}' at ${i} in "${src}"`);
  }
  return toks;
}

export function parseClassical(src: string): Term {
  const toks = tokenize(src);
  let pos = 0;
  const peek = () => toks[pos];
  const consume = () => toks[pos++];

  function parseIff(): Term {
    let left = parseImpl();
    while (peek()?.text === '<->') {
      consume();
      left = App('iff', [left, parseImpl()]);
    }
    return left;
  }
  function parseImpl(): Term {
    const left = parseOr();
    if (peek()?.text === '->') {
      consume();
      return App('impl', [left, parseImpl()]);
    }
    return left;
  }
  function parseOr(): Term {
    let left = parseAnd();
    while (peek()?.text === '|') {
      consume();
      left = App('or', [left, parseAnd()]);
    }
    return left;
  }
  function parseAnd(): Term {
    let left = parseUnary();
    while (peek()?.text === '&') {
      consume();
      left = App('and', [left, parseUnary()]);
    }
    return left;
  }
  function parseUnary(): Term {
    if (peek()?.text === '~') {
      consume();
      return App('not', [parseUnary()]);
    }
    if (peek()?.kind === 'lp') {
      consume();
      const inner = parseIff();
      if (consume()?.kind !== 'rp') throw new Error(`Missing ')' in "${src}"`);
      return inner;
    }
    const tok = consume();
    if (!tok || tok.kind !== 'id') throw new Error(`Expected atom in "${src}"`);
    return V(tok.text);
  }

  const res = parseIff();
  if (pos !== toks.length) throw new Error(`Trailing token "${toks[pos].text}" in "${src}"`);
  return res;
}

export function printClassical(t: Term): string {
  if (t.kind === 'var') return t.name;
  if (t.kind === 'const') return t.value;
  if (t.op === 'not') return `~${printClassical(t.args[0])}`;
  const sym: Record<string, string> = { and: '&', or: '|', impl: '->', iff: '<->' };
  return `(${printClassical(t.args[0])} ${sym[t.op] ?? t.op} ${printClassical(t.args[1])})`;
}

function evalClassical(t: Term, assign: Record<string, boolean>): boolean {
  if (t.kind === 'var') return !!assign[t.name];
  if (t.kind === 'const') return t.value === 'true';
  switch (t.op) {
    case 'not': return !evalClassical(t.args[0], assign);
    case 'and': return evalClassical(t.args[0], assign) && evalClassical(t.args[1], assign);
    case 'or': return evalClassical(t.args[0], assign) || evalClassical(t.args[1], assign);
    case 'impl': return !evalClassical(t.args[0], assign) || evalClassical(t.args[1], assign);
    case 'iff': return evalClassical(t.args[0], assign) === evalClassical(t.args[1], assign);
    default: throw new Error(`Unknown classical op: ${t.op}`);
  }
}

export const ClassicalLogicPack: DomainPack = {
  id: 'classical',
  symmetricOps: ['and', 'or', 'iff'],
  rewriteRelationOps: ['iff'],
  parse: parseClassical,
  print: printClassical,

  async verify(premises: readonly Term[], conclusion: Term): Promise<VerificationOutcome> {
    const vars = new Set<string>();
    for (const p of premises) collectVars(p, vars);
    collectVars(conclusion, vars);
    const list = [...vars].sort();
    if (list.length > 14) {
      return { ok: false, label: 'UNKNOWN-verifier', decider: 'truth-table', detail: 'too many propositional vars' };
    }

    const total = 1 << list.length;
    for (let mask = 0; mask < total; mask++) {
      const assign: Record<string, boolean> = {};
      for (let i = 0; i < list.length; i++) assign[list[i]] = Boolean((mask >> i) & 1);
      if (premises.every((p) => evalClassical(p, assign)) && !evalClassical(conclusion, assign)) {
        const cm: Record<string, string> = {};
        for (const k of list) cm[k] = String(assign[k]);
        return { ok: false, label: 'REJECTED-invalid', decider: 'truth-table', countermodel: cm };
      }
    }
    return { ok: true, label: 'SOLVED-valid', decider: 'truth-table' };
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
    for (const v of [...vars].sort()) env.set(v, V(`ALPHA_P${idx++}`));

    const instP = rule.premises.map((p) => substitute(p, env));
    const instC = substitute(rule.conclusion, env);
    const res = await verifyFn(instP, instC);
    if (res.label === 'UNKNOWN-verifier') return { ok: false, undecided: true };
    return { ok: res.ok && res.label === 'SOLVED-valid' };
  },
};
