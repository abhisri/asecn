/**
 * Universal domain-agnostic Term AST, structural pattern matching,
 * subterm rewriting, and schematic rule abstraction.
 *
 * ZERO domain knowledge lives here (no arithmetic, logic, or game-theory ops).
 */

export type Term =
  | { kind: 'var'; name: string }
  | { kind: 'const'; value: string }
  | { kind: 'app'; op: string; args: Term[] };

export const V = (name: string): Term => ({ kind: 'var', name });
export const K = (value: string): Term => ({ kind: 'const', value });
export const App = (op: string, args: Term[]): Term => ({ kind: 'app', op, args });

export function termEquals(a: Term, b: Term): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'var' && b.kind === 'var') return a.name === b.name;
  if (a.kind === 'const' && b.kind === 'const') return a.value === b.value;
  if (a.kind === 'app' && b.kind === 'app') {
    return a.op === b.op && a.args.length === b.args.length && a.args.every((x, i) => termEquals(x, b.args[i]));
  }
  return false;
}

export function termKey(t: Term): string {
  switch (t.kind) {
    case 'var': return `v:${t.name}`;
    case 'const': return `k:${t.value}`;
    case 'app': return `${t.op}(${t.args.map(termKey).join(',')})`;
  }
}

export function termSize(t: Term): number {
  if (t.kind !== 'app') return 1;
  return 1 + t.args.reduce((s, a) => s + termSize(a), 0);
}

export function collectVars(t: Term, out = new Set<string>()): Set<string> {
  if (t.kind === 'var') out.add(t.name);
  else if (t.kind === 'app') for (const a of t.args) collectVars(a, out);
  return out;
}

export function collectAtoms(t: Term, out = new Set<string>()): Set<string> {
  if (t.kind === 'var') out.add(`v:${t.name}`);
  else if (t.kind === 'const') out.add(`k:${t.value}`);
  else for (const a of t.args) collectAtoms(a, out);
  return out;
}

export type Substitution = Map<string, Term>;

function cloneEnv(env: Substitution): Substitution {
  return new Map(env);
}

/**
 * Structural pattern matching: binds `var` nodes in `pattern` to arbitrary
 * sub-terms in `target`. When `symmetricOps` contains a binary operator (e.g.
 * `eq`, `add`, `and`, `or`), matches both `(a, b)` and `(b, a)` orderings.
 *
 * Returns all valid consistent bindings (capped at `maxMatches`).
 */
export function matchPattern(
  pattern: Term,
  target: Term,
  initialEnv: Substitution = new Map(),
  symmetricOps: ReadonlySet<string> = new Set(),
  maxMatches = 8,
): Substitution[] {
  const results: Substitution[] = [];

  function rec(p: Term, t: Term, env: Substitution): Substitution[] {
    if (p.kind === 'var') {
      const bound = env.get(p.name);
      if (bound) return termEquals(bound, t) ? [env] : [];
      const next = cloneEnv(env);
      next.set(p.name, t);
      return [next];
    }
    if (p.kind === 'const') {
      return t.kind === 'const' && p.value === t.value ? [env] : [];
    }
    if (t.kind !== 'app' || p.op !== t.op || p.args.length !== t.args.length) {
      return [];
    }

    const matchSeq = (pArgs: Term[], tArgs: Term[], startEnv: Substitution): Substitution[] => {
      let envs = [startEnv];
      for (let i = 0; i < pArgs.length; i++) {
        const nextEnvs: Substitution[] = [];
        for (const e of envs) {
          for (const e2 of rec(pArgs[i], tArgs[i], e)) {
            nextEnvs.push(e2);
            if (nextEnvs.length >= maxMatches) break;
          }
          if (nextEnvs.length >= maxMatches) break;
        }
        envs = nextEnvs;
        if (envs.length === 0) return [];
      }
      return envs;
    };

    const direct = matchSeq(p.args, t.args, env);
    if (p.args.length === 2 && symmetricOps.has(p.op)) {
      const swapped = matchSeq([p.args[1], p.args[0]], t.args, env);
      const out = [...direct];
      for (const s of swapped) {
        if (out.length >= maxMatches) break;
        out.push(s);
      }
      return out;
    }
    return direct;
  }

  for (const e of rec(pattern, target, initialEnv)) {
    results.push(e);
    if (results.length >= maxMatches) break;
  }
  return results;
}

/** Match an ordered list of premise patterns against an ordered tuple of concrete terms. */
export function matchTuple(
  patterns: readonly Term[],
  targets: readonly Term[],
  symmetricOps: ReadonlySet<string> = new Set(),
  maxMatches = 8,
): Substitution[] {
  if (patterns.length !== targets.length) return [];
  let envs: Substitution[] = [new Map()];
  for (let i = 0; i < patterns.length; i++) {
    const next: Substitution[] = [];
    for (const env of envs) {
      for (const e2 of matchPattern(patterns[i], targets[i], env, symmetricOps, maxMatches)) {
        next.push(e2);
        if (next.length >= maxMatches) break;
      }
      if (next.length >= maxMatches) break;
    }
    envs = next;
    if (envs.length === 0) return [];
  }
  return envs;
}

export function substitute(pattern: Term, env: Substitution): Term {
  if (pattern.kind === 'var') {
    return env.get(pattern.name) ?? pattern;
  }
  if (pattern.kind === 'const') return pattern;
  return { kind: 'app', op: pattern.op, args: pattern.args.map((a) => substitute(a, env)) };
}

/**
 * Subterm rewriting: given a rewrite rule `lhs -> rhs`, produces all single-step
 * rewrites of `target` where `lhs` matches ANY subterm of `target`.
 */
export function rewriteSubterms(
  target: Term,
  lhsPattern: Term,
  rhsPattern: Term,
  symmetricOps: ReadonlySet<string> = new Set(),
  maxResults = 12,
): Term[] {
  const out: Term[] = [];
  const seen = new Set<string>();
  const emit = (t: Term): void => {
    const k = termKey(t);
    if (seen.has(k) || termEquals(t, target)) return;
    seen.add(k);
    out.push(t);
  };

  // Match at root
  for (const env of matchPattern(lhsPattern, target, new Map(), symmetricOps, 4)) {
    emit(substitute(rhsPattern, env));
    if (out.length >= maxResults) return out;
  }

  // Recurse into children
  if (target.kind === 'app') {
    for (let i = 0; i < target.args.length; i++) {
      const subRewrites = rewriteSubterms(target.args[i], lhsPattern, rhsPattern, symmetricOps, maxResults);
      for (const rw of subRewrites) {
        const newArgs = target.args.map((a, j) => (j === i ? rw : a));
        emit({ kind: 'app', op: target.op, args: newArgs });
        if (out.length >= maxResults) return out;
      }
    }
  }
  return out;
}

/**
 * Exact subterm replacement (NO wildcard pattern matching): replaces each
 * occurrence of `exactFrom` (by `termEquals`) inside `target` with `exactTo`.
 * Used for concrete premise equality substitution so `V('x')` matches ONLY `x`,
 * never arbitrary subterms.
 */
export function replaceExactTerm(
  target: Term,
  exactFrom: Term,
  exactTo: Term,
  maxResults = 8,
): Term[] {
  const out: Term[] = [];
  const seen = new Set<string>();
  const emit = (t: Term): void => {
    const k = termKey(t);
    if (seen.has(k) || termEquals(t, target)) return;
    seen.add(k);
    out.push(t);
  };

  if (termEquals(target, exactFrom)) {
    emit(exactTo);
    if (out.length >= maxResults) return out;
  }
  if (target.kind === 'app') {
    for (let i = 0; i < target.args.length; i++) {
      for (const rw of replaceExactTerm(target.args[i], exactFrom, exactTo, maxResults)) {
        const newArgs = target.args.map((a, j) => (j === i ? rw : a));
        emit({ kind: 'app', op: target.op, args: newArgs });
        if (out.length >= maxResults) return out;
      }
    }
  }
  return out;
}

/**
 * Convert a concrete `(premises ⊢ conclusion)` into a schematic inference rule
 * by mapping every concrete `var` to a canonical pattern variable (`?0`, `?1`, ...).
 * Constants stay concrete unless they also appear structurally; all variables in
 * `conclusion` must be bound by `premises` (otherwise the rule cannot fire!).
 */
export function abstractToSchematicRule(
  premises: readonly Term[],
  conclusion: Term,
): { premises: Term[]; conclusion: Term; valid: boolean } {
  const varMap = new Map<string, string>();
  const rename = (t: Term, allowNew: boolean): Term | null => {
    if (t.kind === 'var') {
      let mapped = varMap.get(t.name);
      if (!mapped) {
        if (!allowNew) return null;
        mapped = `?${varMap.size}`;
        varMap.set(t.name, mapped);
      }
      return { kind: 'var', name: mapped };
    }
    if (t.kind === 'const') return t;
    const args: Term[] = [];
    for (const a of t.args) {
      const r = rename(a, allowNew);
      if (!r) return null;
      args.push(r);
    }
    return { kind: 'app', op: t.op, args };
  };

  const pAbs = premises.map((p) => rename(p, true)!);
  const cAbs = rename(conclusion, false);
  if (!cAbs) return { premises: pAbs, conclusion, valid: false };
  return { premises: pAbs, conclusion: cAbs, valid: true };
}

/**
 * Structural gap relevance score between a candidate intermediate `m` and a
 * problem `(premises, goal)`: measures atom overlap with `goal` minus bloat.
 * Purely domain-agnostic (zero domain operators referenced).
 */
export function genericGapRelevance(m: Term, premises: readonly Term[], goal: Term): number {
  const goalAtoms = collectAtoms(goal);
  const mAtoms = collectAtoms(m);
  let overlap = 0;
  for (const a of mAtoms) if (goalAtoms.has(a)) overlap++;
  const premiseKeys = new Set(premises.map(termKey));
  if (premiseKeys.has(termKey(m))) return -100;
  const sizePenalty = Math.max(0, termSize(m) - termSize(goal)) * 0.1;
  return overlap * 2.0 - sizePenalty;
}

/** Ordered k-tuples of distinct indices from `0..n-1`. */
export function orderedTuples(n: number, k: number): number[][] {
  if (k === 0) return [[]];
  const indices = Array.from({ length: n }, (_, i) => i);
  const out: number[][] = [];
  const rec = (cur: number[], used: Set<number>): void => {
    if (cur.length === k) {
      out.push([...cur]);
      return;
    }
    for (const i of indices) {
      if (used.has(i)) continue;
      used.add(i);
      cur.push(i);
      rec(cur, used);
      cur.pop();
      used.delete(i);
    }
  };
  rec([], new Set());
  return out;
}
