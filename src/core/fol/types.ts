/**
 * FOL AST types — VV.57 Stage 1 foundation.
 *
 * Minimal first-order-logic AST for ECN's Phase VI domain expansion.
 * Stage 1 covers what's needed to parse and Z3-verify the target
 * `∀x(P(x) → Q(x)), P(a) ⊢ Q(a)`:
 *   - terms (variables + constants);
 *   - n-ary predicates (Stage 1 effectively unary; the AST is
 *     polymorphic so VV.58+ can add n-ary without retyping);
 *   - propositional connectives over predicate atoms;
 *   - universal quantifier;
 *   - existential quantifier (PARSER ONLY in Stage 1 — Z3 bridge throws).
 *
 * NOT in Stage 1:
 *   - function symbols;
 *   - equality;
 *   - Skolemization;
 *   - existential verifier support (parser support included, verifier
 *     bridge throws `'FOL Stage 1: ∃ verifier bridge deferred'`).
 *
 * Per `core/FOL_DESIGN_AUDIT.md` (VV.56) §3, §5 and
 * `core/VV57_FOL_STAGE1_FOUNDATION_MAP.md` Q1.
 *
 * BACKWARDS-COMPATIBILITY CONTRACT: this module is NEW; nothing else
 * changes. Propositional atoms remain typed as `'ATOM'` and continue
 * to flow through the existing propositional pipeline. The FOL AST
 * is engaged ONLY when a formula contains `∀`, `∃`, or
 * predicate-with-arguments `Name(args)` syntax.
 */

// =============================================================================
// TERMS
// =============================================================================

/**
 * A FOL term is either a Variable (bound by an enclosing quantifier or free)
 * or a Constant (a name without arguments, e.g., `a`, `b`, `c`).
 *
 * Convention: variable names lowercase (`x`, `y`, `z`, `x1`, ...).
 * Constant names lowercase (`a`, `b`, `c`, `a1`, ...) but distinct from
 * variable names in practice; the parser distinguishes them by context
 * — a name introduced by a quantifier binder becomes a variable in
 * its scope; everywhere else, lowercase names default to constants.
 */
export type FOLTerm =
  | { kind: 'variable'; name: string }
  | { kind: 'constant'; name: string }
  | { kind: 'function'; name: string; args: FOLTerm[] };   // Stage-4 FOL: f(t1,...,tn)

/**
 * The FOL formula AST. Closed under propositional connectives so the
 * body of a quantifier can be any formula (predicate atom, negation,
 * implication, disjunction, conjunction, or another quantifier).
 *
 * The `atom` case (propositional atomic formula, no arguments) is
 * included so that mixed formulas like `P → ∀x Q(x)` can parse
 * — but Stage 1 cells (per audit §7) do not require this; it's
 * forward-compatibility.
 *
 * The `falsum` case represents ⊥ for compatibility with the existing
 * propositional FALSUM handling, in case a FOL formula resolves to ⊥
 * post-substitution.
 */
export type FOLFormula =
  // Atomic
  | { kind: 'predicate'; name: string; terms: FOLTerm[] }   // P(t1, ..., tn), n >= 1
  | { kind: 'equality'; left: FOLTerm; right: FOLTerm }     // t1 = t2  (Stage-4 FOL)
  | { kind: 'atom'; name: string }                          // P (propositional atom — for mixed formulas)
  | { kind: 'falsum' }                                      // ⊥
  // Propositional connectives over FOL subformulas
  | { kind: 'negation'; body: FOLFormula }
  | { kind: 'implication'; antecedent: FOLFormula; consequent: FOLFormula }
  | { kind: 'disjunction'; left: FOLFormula; right: FOLFormula }
  | { kind: 'conjunction'; left: FOLFormula; right: FOLFormula }
  // Quantifiers
  | { kind: 'forall'; variable: string; body: FOLFormula }
  | { kind: 'exists'; variable: string; body: FOLFormula };  // parser only in VV.57

/**
 * Type guards (handy for downstream consumers).
 */
export function isQuantifier(f: FOLFormula): f is { kind: 'forall' | 'exists'; variable: string; body: FOLFormula } {
  return f.kind === 'forall' || f.kind === 'exists';
}

export function isPredicate(f: FOLFormula): f is { kind: 'predicate'; name: string; terms: FOLTerm[] } {
  return f.kind === 'predicate';
}

export function isTermVariable(t: FOLTerm): t is { kind: 'variable'; name: string } {
  return t.kind === 'variable';
}

export function isTermConstant(t: FOLTerm): t is { kind: 'constant'; name: string } {
  return t.kind === 'constant';
}
