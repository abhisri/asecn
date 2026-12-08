// src/core/canonical.ts
// Canonical key generation for ECN. The shape-keying function for the SSE
// retrieval loop (MENTAL_MODEL §4): compute a problem's canonical shape so the
// top-N techniques stored for that shape can be retrieved. Foundational
// infrastructure — not just a regression-test bucketing utility.
//
// Alpha-renames variables by first-seen order and AC-flattens commutative
// operators so that alpha-equivalent problems (e.g. {P, P→Q}⊢Q and {A, A→B}⊢B)
// share a canonical key.
//
// Ported 2026-04-17 from ECN Code Old/core/canonical.ts (OI-ECN-028 anchor 1).
// Second pass 2026-04-17 (same session, after MENTAL_MODEL added):
//   - Fixed `sampleFromBuckets` biased-shuffle bug (see that function's note)
//   - Known limitations for multi-domain / L5+ work, left for future anchors:
//     * `acKey` paren-strip is a shallow heuristic — breaks on nested
//       expressions (e.g. Pierce's Law ((P→Q)→P)→P). Fine for L0–L4.
//     * `alphaRename` assumes single-uppercase-letter variables (P, Q, R).
//       Breaks for math domain (x, y, x1, var_a). Fine for classical logic.
//
// Normalization fix 2026-04-26 (Layer 1 follow-up per Monday directive):
//   Two bugs fixed:
//     1. alphaRename regex /[A-Z]/g only matched single uppercase Latin.
//        Greek (α, β), lowercase (a, b), subscripted (α₁), and multi-char
//        (var_x) atoms passed through unrenamed, breaking alpha-equivalence
//        for problems using non-Latin alphabets.
//     2. alphaRename was applied PER-FORMULA inside acKey, so the same
//        atom string appearing in two different formulas would get
//        renamed independently — losing cross-formula atom identity.
//        E.g. {A, A→B}⊢B and {A, B→A}⊢A both produced the same key.
//   Fix: broaden the atom regex to "non-operator maximal sequence" and
//   add a joint-rename helper used by canonicalKey to preserve atom
//   identity across an entire problem (premises + conclusion).

/**
 * Atom regex: maximal sequence of characters that are NOT propositional
 * operators or whitespace. Operators reserved: ¬ → ∨ ∧ ↔ ( ).
 * Anything else is treated as part of an atom name.
 */
const ATOM_REGEX = /[^¬→∨∧↔()\s]+/g;

/**
 * Replace atoms by first-seen order: P, Q, R, ...
 * Falls back to V{n} after the canonical letter pool is exhausted.
 *
 * Per-formula renaming. For problem-level renaming (where the same atom
 * string in different formulas must map to the same canonical name),
 * use `alphaRenameJoint`.
 */
export function alphaRename(formula: string): string {
  const map = new Map<string, string>();
  const names = 'PQRSTUVWXYZ';
  let i = 0;

  return formula.replace(ATOM_REGEX, (atom) => {
    if (!map.has(atom)) {
      map.set(atom, names[i] || `V${i}`);
      i++;
    }
    return map.get(atom)!;
  });
}

/**
 * Joint alpha-rename across multiple formulas. Atoms are renamed by
 * first-seen order across the ENTIRE input list. The same atom string
 * appearing in different formulas maps to the same canonical name.
 *
 * Used by `canonicalKey` to preserve cross-formula atom identity in
 * the rename step. Without this, two structurally-different problems
 * could collide on the same canonical key.
 */
export function alphaRenameJoint(formulas: string[]): string[] {
  const map = new Map<string, string>();
  const names = 'PQRSTUVWXYZ';
  let i = 0;

  return formulas.map(formula =>
    formula.replace(ATOM_REGEX, (atom) => {
      if (!map.has(atom)) {
        map.set(atom, names[i] || `V${i}`);
        i++;
      }
      return map.get(atom)!;
    })
  );
}

/**
 * Cheap parse-free AC-normalize for propositional formulas.
 * Intended for KEYING (bucketing, caching) only — not for use in proofs or verification.
 *
 * Calls per-formula `alphaRename` then AC-flattens. For problem-level
 * keys, use `canonicalKey` (which uses `alphaRenameJoint` internally).
 */
export function acKey(formula: string): string {
  return acFlattenAfterRename(alphaRename(formula));
}

/**
 * Structural canonicalization (P38, 2026-04-28): parse the (already-renamed)
 * formula into an AST, sort commutative children, serialize in fully-
 * parenthesized normal form. STRUCTURE-PRESERVING — distinct ASTs always
 * produce distinct canonical strings.
 *
 * Replaces the prior shallow paren-strip + token-sort heuristic, which
 * collapsed semantically distinct formulas like `(P∨Q)∧R` and `P∨(Q∧R)`
 * to the same canonical `P|Q&R`. That collision corrupted the verification
 * cache (QA-011): the cache returned the first query's verdict for any
 * later query that flattened to the same key, bypassing Z3 silently.
 *
 * Public surface: `acKey` and `canonicalKey` both consume this. Their
 * external API is unchanged; only the canonical string format changes.
 *
 * The canonical form for a binary operator OP at a node is
 * `(canonical(left))OP(canonical(right))` — always parenthesized, no
 * exceptions for atomic operands. Commutative operators (∧, ∨, ↔) sort
 * their children lexicographically by canonical string. Implications (→)
 * preserve operand order. NEGATION wraps its inner canonical in parens
 * unconditionally. Atoms serialize as themselves.
 */

type CanonicalAST =
  | { type: 'atom'; name: string }
  | { type: 'neg'; inner: CanonicalAST }
  | { type: 'and' | 'or' | 'iff'; left: CanonicalAST; right: CanonicalAST }
  | { type: 'impl'; left: CanonicalAST; right: CanonicalAST };

/**
 * Strip redundant outer parens that wrap the entire formula. Mirrors the
 * logic in primitiveDSL.inferFormType / gapAnalyzer.parseToForm.
 */
function stripOuterParens(s: string): string {
  let r = s;
  while (r.length >= 2 && r[0] === '(' && r[r.length - 1] === ')') {
    let depth = 0;
    let wraps = true;
    for (let i = 0; i < r.length - 1; i++) {
      if (r[i] === '(') depth++;
      else if (r[i] === ')') depth--;
      if (depth === 0) { wraps = false; break; }
    }
    if (!wraps) break;
    r = r.slice(1, -1);
  }
  return r;
}

/**
 * Paren-aware parser. Operator precedence (lowest first, scanned first):
 * ↔ < → < ∨ < ∧. Negation binds tighter than any binary operator. Used
 * only by canonical-string generation; not a substitute for the engine's
 * primary parsers.
 */
function parseFormulaStructural(input: string): CanonicalAST {
  const s = stripOuterParens(input.replace(/\s+/g, ''));

  let depth = 0;
  let topIff = -1, topImpl = -1, topOr = -1, topAnd = -1;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (depth === 0) {
      if (c === '↔' && topIff === -1) topIff = i;
      else if (c === '→' && topImpl === -1) topImpl = i;
      else if (c === '∨' && topOr === -1) topOr = i;
      else if (c === '∧' && topAnd === -1) topAnd = i;
    }
  }
  if (topIff !== -1) return { type: 'iff', left: parseFormulaStructural(s.slice(0, topIff)), right: parseFormulaStructural(s.slice(topIff + 1)) };
  if (topImpl !== -1) return { type: 'impl', left: parseFormulaStructural(s.slice(0, topImpl)), right: parseFormulaStructural(s.slice(topImpl + 1)) };
  if (topOr !== -1) return { type: 'or', left: parseFormulaStructural(s.slice(0, topOr)), right: parseFormulaStructural(s.slice(topOr + 1)) };
  if (topAnd !== -1) return { type: 'and', left: parseFormulaStructural(s.slice(0, topAnd)), right: parseFormulaStructural(s.slice(topAnd + 1)) };
  if (s.startsWith('¬')) return { type: 'neg', inner: parseFormulaStructural(s.slice(1)) };
  return { type: 'atom', name: s };
}

/**
 * Serialize AST to canonical string. Structure-preserving, fully
 * parenthesized. Commutative operators sort their two children
 * lexicographically by canonical string so that `A∧B` and `B∧A`
 * canonicalize to the same key (both become `(A)∧(B)`).
 */
function serializeStructural(ast: CanonicalAST): string {
  switch (ast.type) {
    case 'atom': return ast.name;
    case 'neg':  return `¬(${serializeStructural(ast.inner)})`;
    case 'and':  {
      const a = serializeStructural(ast.left);
      const b = serializeStructural(ast.right);
      const [x, y] = a <= b ? [a, b] : [b, a];
      return `(${x})∧(${y})`;
    }
    case 'or':   {
      const a = serializeStructural(ast.left);
      const b = serializeStructural(ast.right);
      const [x, y] = a <= b ? [a, b] : [b, a];
      return `(${x})∨(${y})`;
    }
    case 'iff':  {
      const a = serializeStructural(ast.left);
      const b = serializeStructural(ast.right);
      const [x, y] = a <= b ? [a, b] : [b, a];
      return `(${x})↔(${y})`;
    }
    case 'impl': return `(${serializeStructural(ast.left)})→(${serializeStructural(ast.right)})`;
  }
}

/**
 * Canonicalization step (replaces former `acFlattenAfterRename`). Receives
 * an already alpha-renamed formula and returns its structural canonical
 * string. Function name preserved for caller compatibility (acKey,
 * canonicalKey); semantics changed from token-flatten to structure-preserving.
 */
function acFlattenAfterRename(formula: string): string {
  return serializeStructural(parseFormulaStructural(formula));
}

/**
 * Canonical key for a problem instance (premises ⊢ conclusion).
 * Two instances with the same canonical key are alpha-equivalent and
 * should behave identically under any variable-agnostic technique.
 *
 * Joint-rename pass first (preserves atom identity across all formulas
 * of the problem), then per-formula AC-flatten on the renamed strings,
 * then sort + join into the key.
 */
export function canonicalKey(premises: string[], conclusion: string): string {
  // Joint rename across all premises + conclusion in one pass.
  const renamed = alphaRenameJoint([...premises, conclusion]);
  const renamedPremises = renamed.slice(0, premises.length);
  const renamedConclusion = renamed[premises.length];

  // Per-formula AC-flatten (no renaming inside; already done jointly above).
  const premKeys = renamedPremises.map(acFlattenAfterRename).sort();
  const conclKey = acFlattenAfterRename(renamedConclusion);
  return `⊢:${premKeys.join(';')}=>${conclKey}`;
}

/**
 * Bucket instances by canonical key. Each bucket holds all alpha-equivalent instances.
 */
export function bucketByPrototype<T extends { premises: string[]; conclusion: string }>(
  instances: T[]
): Map<string, T[]> {
  const buckets = new Map<string, T[]>();

  for (const instance of instances) {
    const key = canonicalKey(instance.premises, instance.conclusion);
    if (!buckets.has(key)) {
      buckets.set(key, []);
    }
    buckets.get(key)!.push(instance);
  }

  return buckets;
}

/**
 * Take the first K representatives from each bucket (stable order — preserves
 * the order instances arrived in bucketByPrototype). Used when you want one or
 * two examples per canonical form rather than the full bucket.
 */
export function takeFirstK<T>(
  buckets: Map<string, T[]>,
  k: number
): T[] {
  const representatives: T[] = [];

  for (const [_, instances] of buckets) {
    representatives.push(...instances.slice(0, k));
  }

  return representatives;
}

/**
 * Random sample across all buckets for mastery testing / robustness checks.
 * Not stratified — use when you want a uniform random draw.
 *
 * Note (2026-04-17 second pass): the original legacy implementation used
 * `.sort(() => Math.random() - 0.5)` as a shuffle — this is the well-known
 * biased-shuffle antipattern (V8's sort is not stable under non-deterministic
 * comparators; positions have non-uniform stay-probabilities). Replaced with
 * Fisher-Yates. Directly matters for canary selection when distinguishing
 * alternate-valid techniques from canary-overfit (MENTAL_MODEL §8.3): a biased
 * sampler is exactly what would confound that distinction.
 */
export function sampleFromBuckets<T>(
  buckets: Map<string, T[]>,
  sampleSize: number
): T[] {
  const allInstances: T[] = [];
  for (const [_, instances] of buckets) {
    allInstances.push(...instances);
  }

  // Fisher-Yates shuffle — uniform over permutations
  const shuffled = [...allInstances];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, sampleSize);
}
