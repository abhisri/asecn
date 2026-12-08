// domains/math0/definedSymbol.ts — DEFINED COMPOSITE SYMBOLS (review-5 spike,
// 2026-07-25). The last origination route testable inside Semantic Basis v1.
//
// THE QUESTION. Every representational extension so far has been SELECTED from
// a hardcoded catalogue: the authority maps a `familyId` to a denotation it
// already holds as an executable function. The semantics were supplied. That is
// latent-vocabulary selection, not origination.
//
// A defined composite symbol is different in kind. The system proposes a
// DEFINITION — a term-with-holes over primitives it already has — as inert
// DATA. The denotation is then DERIVED from that structure by instantiation.
// Nobody hands over a function. The symbol did not exist in the registry, and
// its meaning is computed from what was proposed.
//
// This is the meta-language / object-vocabulary split: the meta-language (the
// definition grammar below) stays frozen, while the object vocabulary (the set
// of defined symbols) can grow as data. No AST node is added, so the
// cryptographic binding of `ast.ts` into Semantic Basis v1 is untouched — which
// is precisely why this route is testable where the `min` spike was not.
//
// DECLARED PREDICTION (before running, so it can be wrong on the record):
// this will produce symbols that are genuinely NEW and completely USELESS.
// A composite over add/sub is already reachable — the program grammar has
// makeAdd/makeSub, so any such composite inlines into an ordinary program and
// adds no reach. A composite containing `mul` DOES cross the product wall, but
// the `mul` came from the frozen registry, so it re-imports exactly the
// supplied-semantics problem this route was meant to escape.
//
// If that prediction is right, v1 closes on measurement rather than argument.
// If it is wrong, something interesting is happening and it must be examined.

import { MathExpr, Add, Sub, Mul, C, printExpr as printTerm } from './ast';

/** THE FROZEN META-LANGUAGE. A definition body is a term over two holes, small
 *  constants, and the primitive operations. This grammar is what stays fixed
 *  while the object vocabulary grows. */
export type DefBody =
  | { readonly node: 'hole'; readonly index: 0 | 1 }
  | { readonly node: 'const'; readonly value: number }
  | { readonly node: 'op'; readonly op: 'add' | 'sub' | 'mul'; readonly l: DefBody; readonly r: DefBody };

/** A proposed symbol. INERT DATA — it carries a structure, never a function. */
export interface DefinedSymbolV1 {
  readonly kind: 'MATH0-DEFINED-SYMBOL';
  readonly schemaVersion: 1;
  readonly symbolId: string;
  readonly arity: 2;
  /** the definition, as data. The denotation is derived from this. */
  readonly body: DefBody;
  /** which primitives the body was permitted to use — the arm's discriminator */
  readonly permittedOps: readonly string[];
}

export class DefinedSymbolError extends Error {
  constructor(public readonly code: 'DEFINITION-MALFORMED' | 'DEFINITION-USES-FORBIDDEN-OP', detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'DefinedSymbolError';
  }
}

/** Canonical text of a definition — the symbol's semantic identity. */
export function definitionText(b: DefBody): string {
  switch (b.node) {
    case 'hole': return `#${b.index}`;
    case 'const': return String(b.value);
    case 'op': return `(${definitionText(b.l)} ${b.op} ${definitionText(b.r)})`;
  }
}

/** DERIVE the denotation from the definition. This is the whole point: the
 *  meaning is COMPUTED from proposed data, not looked up in a table of
 *  functions the authority already held. */
export function instantiate(b: DefBody, arg0: MathExpr, arg1: MathExpr): MathExpr {
  switch (b.node) {
    case 'hole': return b.index === 0 ? arg0 : arg1;
    case 'const': return C(b.value);
    case 'op': {
      const l = instantiate(b.l, arg0, arg1);
      const r = instantiate(b.r, arg0, arg1);
      if (b.op === 'add') return Add(l, r);
      if (b.op === 'sub') return Sub(l, r);
      return Mul(l, r);
    }
  }
}

/** Does this definition mention an operation outside the permitted set? Used to
 *  keep the two arms honest: the add/sub arm must not smuggle a product. */
export function opsUsed(b: DefBody, into: Set<string> = new Set()): Set<string> {
  if (b.node === 'op') { into.add(b.op); opsUsed(b.l, into); opsUsed(b.r, into); }
  return into;
}

/** THE GENERIC ENUMERATOR. Emits every definition body up to `maxDepth` over
 *  the permitted operations. It receives no goal, no problem id, no expected
 *  answer — only a depth bound and which primitives it may use. */
/** THE production enumeration cap. Exported so no caller has to copy the
 *  literal: a copied bound silently diverges the moment this one moves, and a
 *  truncation proof written against a stale copy proves nothing. */
export const ENUMERATION_CAP = 20000;

/** AUTHORITATIVE enumeration metadata. Truncation happens to the PRE-DEDUP
 *  construction, and deduplication then shrinks the result — so a consumer
 *  cannot infer exhaustion from the returned length. A deduped result below the
 *  cap is perfectly consistent with a truncated construction, which would issue
 *  a false completeness certificate. Only the enumerator knows, so only the
 *  enumerator may say. */
export interface EnumerationMetadata {
  readonly generatedBeforeDedup: number;
  readonly returnedAfterDedup: number;
  readonly truncated: boolean;
  /** the deepest level actually completed before any cut-off */
  readonly completedDepth: number;
  readonly requestedDepth: number;
  readonly cap: number;
}

/** Enumerate, and report HOW the enumeration terminated. */
export function enumerateDefinitionsWithMetadata(
  permittedOps: readonly ('add' | 'sub' | 'mul')[],
  maxDepth: number,
  constants: readonly number[] = [0, 1, 2],
  cap = ENUMERATION_CAP,
): { bodies: DefBody[]; metadata: EnumerationMetadata } {
  const leaves: DefBody[] = [
    { node: 'hole', index: 0 }, { node: 'hole', index: 1 },
    ...constants.map((v) => ({ node: 'const' as const, value: v })),
  ];
  const all: DefBody[] = [...leaves];
  let truncated = false;
  let completedDepth = 0;
  for (let d = 1; d <= maxDepth; d++) {
    const next: DefBody[] = [];
    let cut = false;
    for (const op of permittedOps) {
      for (const l of all) {
        for (const r of all) {
          next.push({ node: 'op', op, l, r });
          if (all.length + next.length > cap) { cut = true; break; }
        }
        if (cut) break;
      }
      if (cut) break;
    }
    all.push(...next);
    if (cut) { truncated = true; break; }
    completedDepth = d;
    if (all.length > cap) { truncated = true; break; }
  }
  const generatedBeforeDedup = all.length;
  const seen = new Map<string, DefBody>();
  for (const b of all) {
    const t = definitionText(b);
    if (!seen.has(t)) seen.set(t, b);
  }
  const bodies = [...seen.values()];
  return {
    bodies,
    metadata: {
      generatedBeforeDedup, returnedAfterDedup: bodies.length,
      truncated, completedDepth, requestedDepth: maxDepth, cap,
    },
  };
}

/** THE PUBLIC ENUMERATOR — a thin delegation, NOT a second implementation.
 *
 *  This function previously carried its own copy of the construction loop while
 *  `enumerateDefinitionsWithMetadata` carried another. Two loops that happen to
 *  agree are not one authority: QA3 called one and production callers called the
 *  other, so the metadata implementation could not certify production behaviour,
 *  and a fix applied to either would silently diverge them. There is now exactly
 *  ONE loop, above, and both public APIs consume it.
 *
 *  Byte/order-identical output through both entry points is pinned by control
 *  across a fixture universe including the truncating cap-3000 case. */
export function enumerateDefinitions(
  permittedOps: readonly ('add' | 'sub' | 'mul')[],
  maxDepth: number,
  constants: readonly number[] = [0, 1, 2],
  cap = ENUMERATION_CAP,
): DefBody[] {
  return enumerateDefinitionsWithMetadata(permittedOps, maxDepth, constants, cap).bodies;
}

/** A definition is DEGENERATE when it CONSTRUCTS NOTHING: a bare leaf, or a
 *  body with no hole at all (a constant function).
 *
 *  CORRECTED 2026-07-25: an earlier version also rejected any body that used
 *  only one hole. That was wrong, and it would have hidden the most important
 *  case in this lane — `f(x, y) = x + 1` ignores its second argument and is
 *  nonetheless a perfectly good constructor, and the only kind that can cross a
 *  constant-introduction wall. Ignoring an argument is not degeneracy;
 *  constructing nothing is. */
export function isDegenerate(b: DefBody): boolean {
  if (b.node !== 'op') return true;
  const t = definitionText(b);
  return !t.includes('#0') && !t.includes('#1');
}

export function mintDefinedSymbol(
  body: DefBody, permittedOps: readonly ('add' | 'sub' | 'mul')[], seq: number,
): DefinedSymbolV1 {
  const used = opsUsed(body);
  for (const op of used) {
    if (!permittedOps.includes(op as 'add' | 'sub' | 'mul')) {
      throw new DefinedSymbolError('DEFINITION-USES-FORBIDDEN-OP',
        `definition uses '${op}' which is outside the permitted set [${permittedOps.join(', ')}]`);
    }
  }
  return {
    kind: 'MATH0-DEFINED-SYMBOL', schemaVersion: 1,
    symbolId: `def-${String(seq).padStart(4, '0')}`,
    arity: 2, body, permittedOps: [...permittedOps],
  };
}

/** UNIFY a target term against a definition body, solving for the holes.
 *
 *  Inversion's ordinary decomposition rule assumes an extension's children ARE
 *  the target's children. For a DEFINED symbol that is false: `f(x,y) = x + 1`
 *  applied to `a` yields `(a + 1)`, whose children are `a` and `1` — and `1` is
 *  not buildable from any premise. Decomposing structurally would therefore
 *  fail to invert a symbol that plainly produces the target.
 *
 *  So a defined symbol is inverted by MATCHING instead: walk the definition and
 *  the target together, bind holes to the subterms they align with, and require
 *  every non-hole position to agree exactly. Returns the hole bindings, or null
 *  when the target is not an instance of this definition. */
export function matchDefinition(
  body: DefBody, target: MathExpr,
  binding: Map<0 | 1, MathExpr> = new Map(),
): Map<0 | 1, MathExpr> | null {
  switch (body.node) {
    case 'hole': {
      const prior = binding.get(body.index);
      if (prior !== undefined) {
        return printTerm(prior) === printTerm(target) ? binding : null;
      }
      binding.set(body.index, target);
      return binding;
    }
    case 'const':
      return target.kind === 'const' && target.value === body.value ? binding : null;
    case 'op': {
      if (target.kind !== body.op) return null;
      const t = target as unknown as { left: MathExpr; right: MathExpr };
      const l = matchDefinition(body.l, t.left, binding);
      if (l === null) return null;
      return matchDefinition(body.r, t.right, l);
    }
  }
}

/** The root operation a definition constructs — its DECLARED output kind. Read
 *  off the structure, not probed, so it cannot disagree with the definition. */
export function declaredOutputKind(body: DefBody): string {
  return body.node === 'op' ? body.op : body.node === 'const' ? 'const' : 'HOLE-NO-CONSTRUCTOR';
}
