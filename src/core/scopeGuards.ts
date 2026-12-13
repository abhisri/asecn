/**
 * Domain-Agnostic Structural Programs & Contrastive ScopeGuards
 * (Contradictions-as-Fuel).
 *
 * ZERO domain imports. Extracts path-projection structural programs from
 * concrete birth examples and synthesizes minimal `ScopeGuard` predicates
 * separating verified successes from verifier-refuted counterexamples.
 */

import { Term, K, App, termEquals } from './term';

export interface TermSelector {
  input: number;
  path: number[];
}

export type ScopePredicate =
  | { kind: 'op'; at: TermSelector; op: string }
  | { kind: 'termKind'; at: TermSelector; termKind: Term['kind'] }
  | { kind: 'identity'; left: TermSelector; right: TermSelector };

export interface ScopeGuard {
  terms: ScopePredicate[];
}

export type StructuralProgram =
  | { kind: 'sel'; at: TermSelector }
  | { kind: 'const'; value: string }
  | { kind: 'app'; op: string; args: StructuralProgram[] };

export function selectAt(tuple: readonly Term[], sel: TermSelector): Term | undefined {
  let cur: Term | undefined = tuple[sel.input];
  for (const idx of sel.path) {
    if (!cur || cur.kind !== 'app') return undefined;
    cur = cur.args[idx];
  }
  return cur;
}

export function collectSelectors(tuple: readonly Term[], maxDepth = 4): TermSelector[] {
  const out: TermSelector[] = [];
  const walk = (t: Term, input: number, path: number[]): void => {
    out.push({ input, path });
    if (t.kind === 'app' && path.length < maxDepth) {
      t.args.forEach((a, i) => walk(a, input, [...path, i]));
    }
  };
  tuple.forEach((t, i) => walk(t, i, []));
  return out;
}

export function extractStructuralProgram(premises: readonly Term[], goal: Term): StructuralProgram | null {
  const sels = collectSelectors(premises, 6);
  const build = (t: Term): StructuralProgram | null => {
    // Prefer direct selector match into premises (shortest path first)
    for (const sel of sels) {
      const sub = selectAt(premises, sel);
      if (sub && termEquals(sub, t)) {
        return { kind: 'sel', at: sel };
      }
    }
    if (t.kind === 'const') return { kind: 'const', value: t.value };
    if (t.kind === 'app') {
      const args: StructuralProgram[] = [];
      for (const a of t.args) {
        const subProg = build(a);
        if (!subProg) return null;
        args.push(subProg);
      }
      return { kind: 'app', op: t.op, args };
    }
    return null;
  };
  return build(goal);
}

export function evalStructuralProgram(prog: StructuralProgram, xs: readonly Term[]): Term | null {
  if (prog.kind === 'sel') {
    return selectAt(xs, prog.at) ?? null;
  }
  if (prog.kind === 'const') return K(prog.value);
  const args: Term[] = [];
  for (const a of prog.args) {
    const v = evalStructuralProgram(a, xs);
    if (!v) return null;
    args.push(v);
  }
  return App(prog.op, args);
}

export function evaluateScopeGuard(guard: ScopeGuard, tuple: readonly Term[]): boolean {
  for (const pred of guard.terms) {
    if (pred.kind === 'op') {
      const t = selectAt(tuple, pred.at);
      if (!t || t.kind !== 'app' || t.op !== pred.op) return false;
    } else if (pred.kind === 'termKind') {
      const t = selectAt(tuple, pred.at);
      if (!t || t.kind !== pred.termKind) return false;
    } else {
      const l = selectAt(tuple, pred.left);
      const r = selectAt(tuple, pred.right);
      if (!l || !r || !termEquals(l, r)) return false;
    }
  }
  return true;
}

export function synthesizeContrastGuard(
  successes: readonly (readonly Term[])[],
  refutations: readonly (readonly Term[])[],
): ScopeGuard | null {
  if (successes.length === 0 || refutations.length === 0) return null;
  const sels = collectSelectors(successes[0], 4);
  const atoms: ScopePredicate[] = [];
  const seen = new Set<string>();
  const addAtom = (p: ScopePredicate): void => {
    const k = JSON.stringify(p);
    if (seen.has(k)) return;
    seen.add(k);
    if (successes.every((s) => evaluateScopeGuard({ terms: [p] }, s))) {
      atoms.push(p);
    }
  };

  for (const at of sels) {
    const t = selectAt(successes[0], at);
    if (!t) continue;
    if (t.kind === 'app') addAtom({ kind: 'op', at, op: t.op });
    else addAtom({ kind: 'termKind', at, termKind: t.kind });
  }
  for (let i = 0; i < sels.length; i++) {
    for (let j = i + 1; j < sels.length; j++) {
      addAtom({ kind: 'identity', left: sels[i], right: sels[j] });
    }
  }

  // Try single-atom guards first, then pairs (minimal contrast guard)
  for (const a of atoms) {
    const g: ScopeGuard = { terms: [a] };
    if (refutations.every((r) => !evaluateScopeGuard(g, r))) return g;
  }
  for (let i = 0; i < atoms.length; i++) {
    for (let j = i + 1; j < atoms.length; j++) {
      const g: ScopeGuard = { terms: [atoms[i], atoms[j]] };
      if (refutations.every((r) => !evaluateScopeGuard(g, r))) return g;
    }
  }
  return null;
}
