/**
 * FOL substitution + alpha-equivalence — VV.57 Stage 1 foundation.
 *
 * Capture-avoiding substitution of terms for variables in FOL
 * formulas, plus alpha-equivalence checking via bound-variable
 * normalization (de Bruijn-style canonicalization).
 *
 * Per `core/FOL_DESIGN_AUDIT.md` §4.2, §4.3;
 * `core/VV57_FOL_STAGE1_FOUNDATION_MAP.md` Q3, Q4.
 *
 * The substitution algorithm follows standard textbook rules:
 *   substitute(φ, x, t) replaces all FREE occurrences of variable x
 *   in φ with term t, α-renaming any bound variable in φ that would
 *   otherwise capture a free variable of t.
 *
 * Alpha-equivalence: two formulas are α-equivalent iff they differ
 * only in the names of bound variables. Implemented by α-normalizing
 * both sides to a canonical form (bound variables renamed to
 * `_v0, _v1, ...` in left-to-right binder order) and comparing
 * canonical string serializations.
 */

import { FOLFormula, FOLTerm } from './types';

// =============================================================================
// FREE / BOUND VARIABLE EXTRACTION
// =============================================================================

/**
 * Return the set of free variable names occurring in `formula`.
 * A variable is "free" if it appears outside the scope of any
 * quantifier binding the same name. Stage 1 cells generally have
 * NO free variables (well-formed FOL formulas close all variables
 * under quantifiers), but the helper is useful for the
 * substitution algorithm and for diagnostic introspection.
 *
 * Per Stage 1 parser convention, term-position identifiers are
 * tagged as Constants by default; `freeVariables` is computed
 * from quantifier-bound names that the body references implicitly.
 * For Stage 1 cells this reduces to "variables that appear in
 * predicate-argument position but were NOT introduced by an
 * enclosing quantifier" — which under the constant-by-default
 * parser convention is empty. Stage 1.5 / VV.58 will refine the
 * parser-substitution boundary when instantiation rewrites
 * variables-as-constants back into constants.
 */
export function freeVariables(formula: FOLFormula): Set<string> {
  return collectVariables(formula, new Set<string>(), false);
}

/**
 * Return the set of bound variable names introduced by quantifiers
 * in `formula`. Useful for diagnostic and for the α-normalization
 * counter.
 */
export function boundVariables(formula: FOLFormula): Set<string> {
  const out = new Set<string>();
  walkFormula(formula, (f) => {
    if (f.kind === 'forall' || f.kind === 'exists') out.add(f.variable);
  });
  return out;
}

/**
 * Return the set of constant names appearing in `formula` (in
 * any term position). Used by VV.58 to bound the universal-
 * instantiation candidate space to constants already present in
 * the problem.
 */
export function freeConstants(formula: FOLFormula): Set<string> {
  const out = new Set<string>();
  walkTerms(formula, (t) => {
    if (t.kind === 'constant') out.add(t.name);
  });
  return out;
}

// =============================================================================
// CAPTURE-AVOIDING SUBSTITUTION
// =============================================================================

/**
 * Substitute term `t` for free occurrences of variable `x` in `formula`.
 * α-renames bound variables in `formula` to avoid capturing any free
 * variable of `t`.
 *
 * For Stage 1, this is the building block VV.58's `INSTANTIATE_UNIVERSAL`
 * primitive will use: substituting a constant `a` for a bound variable
 * `x` in the body of `∀x φ(x)` to get `φ(x:=a)`.
 *
 * Standard textbook rules per FOL_DESIGN_AUDIT §4.2.
 */
export function substituteTerm(formula: FOLFormula, x: string, t: FOLTerm): FOLFormula {
  // Compute, once, the set of names in `t` that a binder must avoid capturing
  // (used for capture-detection at every quantifier we descend through).
  // QA-088: this MUST include constant + function-symbol names, not just free
  // variables — otherwise a constant witness silently captures (see
  // termCaptureNames + tests/regression_qa088_fol_capture_avoidance).
  const captureNames = termCaptureNames(t);
  return substituteImpl(formula, x, t, captureNames);
}

function substituteImpl(
  formula: FOLFormula,
  x: string,
  t: FOLTerm,
  // QA-088: capture-relevant names of `t` — ALL identifiers (variables +
  // constants + function symbols), not just free variables. See termCaptureNames.
  tFreeVars: ReadonlySet<string>,
): FOLFormula {
  switch (formula.kind) {
    case 'falsum':
    case 'atom':
      return formula;

    case 'predicate':
      return {
        kind: 'predicate',
        name: formula.name,
        terms: formula.terms.map((term) => substituteTermInTerm(term, x, t)),
      };

    case 'equality':
      return {
        kind: 'equality',
        left: substituteTermInTerm(formula.left, x, t),
        right: substituteTermInTerm(formula.right, x, t),
      };

    case 'negation':
      return { kind: 'negation', body: substituteImpl(formula.body, x, t, tFreeVars) };

    case 'implication':
      return {
        kind: 'implication',
        antecedent: substituteImpl(formula.antecedent, x, t, tFreeVars),
        consequent: substituteImpl(formula.consequent, x, t, tFreeVars),
      };

    case 'disjunction':
      return {
        kind: 'disjunction',
        left: substituteImpl(formula.left, x, t, tFreeVars),
        right: substituteImpl(formula.right, x, t, tFreeVars),
      };

    case 'conjunction':
      return {
        kind: 'conjunction',
        left: substituteImpl(formula.left, x, t, tFreeVars),
        right: substituteImpl(formula.right, x, t, tFreeVars),
      };

    case 'forall':
    case 'exists': {
      // Three sub-cases per §4.2 rule 6:
      // (a) The bound variable equals x → x is shadowed; nothing to substitute.
      if (formula.variable === x) {
        return formula;
      }
      // (b) The bound variable collides with NO capture-relevant name of t →
      //     recurse on body unchanged. (QA-088: the capture set now includes
      //     constants + function symbols, so a constant witness can't slip by.)
      if (!tFreeVars.has(formula.variable)) {
        return {
          kind: formula.kind,
          variable: formula.variable,
          body: substituteImpl(formula.body, x, t, tFreeVars),
        };
      }
      // (c) The bound variable collides with a capture-relevant name of t →
      //     α-rename the binder first.
      const fresh = freshVariableName(
        formula.variable,
        unionSets(collectVariables(formula.body, new Set(), true), tFreeVars, new Set([x])),
      );
      const renamedBody = substituteImpl(
        formula.body,
        formula.variable,
        { kind: 'variable', name: fresh },
        new Set([fresh]),
      );
      return {
        kind: formula.kind,
        variable: fresh,
        body: substituteImpl(renamedBody, x, t, tFreeVars),
      };
    }
  }
}

function substituteTermInTerm(term: FOLTerm, x: string, t: FOLTerm): FOLTerm {
  if (term.kind === 'variable') return term.name === x ? { ...t } : term;
  if (term.kind === 'function') {
    return { kind: 'function', name: term.name, args: term.args.map((a) => substituteTermInTerm(a, x, t)) };
  }
  return term; // constant
}

/**
 * Names in a replacement term that an enclosing binder must avoid capturing.
 *
 * QA-088 FIX: capture-avoidance must α-rename a binder whenever the replacement
 * term `t` contains ANY identifier colliding with the binder's name — not only
 * variable-kind names. Constants and bound variables share a single
 * serialization namespace (`serializeTerm` emits the bare name for both), so a
 * constant (or function-borne constant) witness whose name equals an inner
 * binder is silently captured the moment the formula is serialized into the
 * premise set. Collect variable names, constant names, and function-symbol
 * names, recursing into function arguments.
 *
 * (Previously `termFreeVars`: returned ∅ for a constant and only variable-kind
 * names from a function, letting constant/function witnesses slip past the
 * rename guard. See tests/regression_qa088_fol_capture_avoidance.)
 */
function termCaptureNames(t: FOLTerm): Set<string> {
  const out = new Set<string>();
  const visit = (term: FOLTerm): void => {
    if (term.kind === 'variable') out.add(term.name);
    else if (term.kind === 'constant') out.add(term.name);
    else { out.add(term.name); for (const a of term.args) visit(a); } // function: symbol + args
  };
  visit(t);
  return out;
}

// =============================================================================
// ALPHA-EQUIVALENCE + NORMALIZATION
// =============================================================================

/** The reserved α-normalization namespace: `_v0`, `_v1`, ... */
const RESERVED_CANONICAL = /^_v(\d+)$/;

/**
 * Canonical-namespace disjointness (QA-CL-006): the counter for minted `_v<n>`
 * names must start ABOVE every reserved-style name occurring FREE in the input.
 * A free `_v0` survives normalization verbatim (free variables are never
 * renamed), so minting `_v0` for a binder would CAPTURE it — making a formula
 * with a free variable α-equivalent to a closed one. Only FREE occurrences
 * matter: bound reserved-style names are consistently renamed away, and
 * floor-counting them would break `alphaEquivalent(f, alphaNormalize(f))`
 * (normalization must stay idempotent). Formulas with no free reserved-style
 * names get floor 0 → byte-identical output to the pre-fix behavior.
 */
function reservedCanonicalFloor(formula: FOLFormula): number {
  let floor = 0;
  const visitTerm = (t: FOLTerm, bound: ReadonlySet<string>): void => {
    if (t.kind === 'variable') {
      if (!bound.has(t.name)) {
        const m = RESERVED_CANONICAL.exec(t.name);
        if (m) floor = Math.max(floor, Number(m[1]) + 1);
      }
    } else if (t.kind === 'function') {
      for (const a of t.args) visitTerm(a, bound);
    }
  };
  const visit = (f: FOLFormula, bound: Set<string>): void => {
    switch (f.kind) {
      case 'falsum':
      case 'atom':
        return;
      case 'predicate':
        for (const t of f.terms) visitTerm(t, bound);
        return;
      case 'equality':
        visitTerm(f.left, bound);
        visitTerm(f.right, bound);
        return;
      case 'negation':
        return visit(f.body, bound);
      case 'implication':
        visit(f.antecedent, bound);
        return visit(f.consequent, bound);
      case 'conjunction':
      case 'disjunction':
        visit(f.left, bound);
        return visit(f.right, bound);
      case 'forall':
      case 'exists': {
        const inner = new Set(bound);
        inner.add(f.variable);
        return visit(f.body, inner);
      }
    }
  };
  visit(formula, new Set());
  return floor;
}

/**
 * α-normalize a formula: rewrite all bound variables to canonical
 * fresh names `_v0`, `_v1`, ... in left-to-right binder order.
 * The result is a canonical representative of the formula's
 * α-equivalence class.
 * Minted names are guaranteed disjoint from every reserved-style name
 * occurring free in the input (see reservedCanonicalFloor — QA-CL-006).
 */
export function alphaNormalize(formula: FOLFormula): FOLFormula {
  const counter = { n: reservedCanonicalFloor(formula) };
  return alphaNormalizeImpl(formula, new Map(), counter);
}

function alphaNormalizeImpl(
  formula: FOLFormula,
  renaming: Map<string, string>,
  counter: { n: number },
): FOLFormula {
  switch (formula.kind) {
    case 'falsum':
    case 'atom':
      return formula;

    case 'predicate': {
      const renameTerm = (term: FOLTerm): FOLTerm => {
        if (term.kind === 'variable' && renaming.has(term.name)) {
          return { kind: 'variable', name: renaming.get(term.name)! };
        }
        if (term.kind === 'function') {
          return { kind: 'function', name: term.name, args: term.args.map(renameTerm) }; // recurse into f(...) args
        }
        return term;
      };
      return { kind: 'predicate', name: formula.name, terms: formula.terms.map(renameTerm) };
    }

    case 'equality': {
      const renameTerm = (term: FOLTerm): FOLTerm => {
        if (term.kind === 'variable' && renaming.has(term.name)) return { kind: 'variable', name: renaming.get(term.name)! };
        if (term.kind === 'function') return { kind: 'function', name: term.name, args: term.args.map(renameTerm) };
        return term;
      };
      return { kind: 'equality', left: renameTerm(formula.left), right: renameTerm(formula.right) };
    }

    case 'negation':
      return { kind: 'negation', body: alphaNormalizeImpl(formula.body, renaming, counter) };

    case 'implication':
      return {
        kind: 'implication',
        antecedent: alphaNormalizeImpl(formula.antecedent, renaming, counter),
        consequent: alphaNormalizeImpl(formula.consequent, renaming, counter),
      };

    case 'disjunction':
      return {
        kind: 'disjunction',
        left: alphaNormalizeImpl(formula.left, renaming, counter),
        right: alphaNormalizeImpl(formula.right, renaming, counter),
      };

    case 'conjunction':
      return {
        kind: 'conjunction',
        left: alphaNormalizeImpl(formula.left, renaming, counter),
        right: alphaNormalizeImpl(formula.right, renaming, counter),
      };

    case 'forall':
    case 'exists': {
      const fresh = `_v${counter.n++}`;
      const newRenaming = new Map(renaming);
      newRenaming.set(formula.variable, fresh);
      return {
        kind: formula.kind,
        variable: fresh,
        body: alphaNormalizeImpl(formula.body, newRenaming, counter),
      };
    }
  }
}

/**
 * α-equivalence: two formulas are α-equivalent iff their α-normalized
 * forms are structurally identical (and serialize to the same string).
 */
export function alphaEquivalent(a: FOLFormula, b: FOLFormula): boolean {
  return serializeFormula(alphaNormalize(a)) === serializeFormula(alphaNormalize(b));
}

// =============================================================================
// GROUND SUBTERMS (Stage-4 FOL — witness enumeration for instantiation)
// =============================================================================

/** True iff `t` contains no variables (a ground term). */
function isGroundTerm(t: FOLTerm): boolean {
  if (t.kind === 'variable') return false;
  if (t.kind === 'function') return t.args.every(isGroundTerm);
  return true; // constant
}

/**
 * Collect all GROUND subterms occurring in `formula` (constants and ground
 * function applications, including nested subterms), deduped by serialization,
 * in first-encounter order. These are the bounded witness candidates for
 * universal instantiation — e.g. `P(f(f(a)))` yields `a`, `f(a)`, `f(f(a))`.
 * Variable-bearing terms (e.g. `f(x)` under a binder) are excluded.
 */
export function collectGroundSubterms(formula: FOLFormula): FOLTerm[] {
  const out: FOLTerm[] = [];
  const seen = new Set<string>();
  const visit = (t: FOLTerm): void => {
    if (t.kind === 'function') for (const a of t.args) visit(a); // subterms first
    if (isGroundTerm(t)) {
      const key = serializeTerm(t);
      if (!seen.has(key)) { seen.add(key); out.push(t); }
    }
  };
  walkTerms(formula, visit);
  return out;
}

/** Public serializer for a single term (`a`, `f(a)`, `f(f(a))`, …). */
export function serializeFolTerm(t: FOLTerm): string {
  return serializeTerm(t);
}

// =============================================================================
// SERIALIZATION (for canonical-string comparison)
// =============================================================================

/**
 * Serialize a FOL formula to a canonical string. Useful for
 * α-equivalence comparison and for debugging output.
 */
export function serializeFormula(formula: FOLFormula): string {
  switch (formula.kind) {
    case 'falsum':
      return '⊥';
    case 'atom':
      return formula.name;
    case 'predicate':
      return `${formula.name}(${formula.terms.map(serializeTerm).join(',')})`;
    case 'equality':
      return `${serializeTerm(formula.left)}=${serializeTerm(formula.right)}`;
    case 'negation':
      return `¬(${serializeFormula(formula.body)})`;
    case 'implication':
      return `(${serializeFormula(formula.antecedent)}→${serializeFormula(formula.consequent)})`;
    case 'disjunction':
      return `(${serializeFormula(formula.left)}∨${serializeFormula(formula.right)})`;
    case 'conjunction':
      return `(${serializeFormula(formula.left)}∧${serializeFormula(formula.right)})`;
    case 'forall':
      return `∀${formula.variable}.${serializeFormula(formula.body)}`;
    case 'exists':
      return `∃${formula.variable}.${serializeFormula(formula.body)}`;
  }
}

function serializeTerm(t: FOLTerm): string {
  if (t.kind === 'function') return `${t.name}(${t.args.map(serializeTerm).join(',')})`;
  return t.name;  // variables and constants serialize to their name
}

// =============================================================================
// INTERNAL UTILITIES
// =============================================================================

/**
 * Collect variable-position names in `formula`. If `includeBoundBinders`
 * is true, also include quantifier-bound names; otherwise only
 * free-position names (term positions in predicates).
 *
 * For Stage 1 (where parsed term positions default to constants),
 * this returns variable-tagged names only — which arise after
 * substitution renaming. Pre-substitution, this returns ∅.
 */
function collectVariables(
  formula: FOLFormula,
  acc: Set<string>,
  includeBoundBinders: boolean,
): Set<string> {
  switch (formula.kind) {
    case 'falsum':
    case 'atom':
      return acc;

    case 'predicate': {
      const addTermVars = (t: FOLTerm): void => {
        if (t.kind === 'variable') acc.add(t.name);
        else if (t.kind === 'function') for (const a of t.args) addTermVars(a); // recurse into f(...) args
      };
      for (const term of formula.terms) addTermVars(term);
      return acc;
    }

    case 'equality': {
      const addTermVars = (t: FOLTerm): void => {
        if (t.kind === 'variable') acc.add(t.name);
        else if (t.kind === 'function') for (const a of t.args) addTermVars(a);
      };
      addTermVars(formula.left);
      addTermVars(formula.right);
      return acc;
    }

    case 'negation':
      return collectVariables(formula.body, acc, includeBoundBinders);

    case 'implication':
      collectVariables(formula.antecedent, acc, includeBoundBinders);
      return collectVariables(formula.consequent, acc, includeBoundBinders);

    case 'disjunction':
      collectVariables(formula.left, acc, includeBoundBinders);
      return collectVariables(formula.right, acc, includeBoundBinders);

    case 'conjunction':
      collectVariables(formula.left, acc, includeBoundBinders);
      return collectVariables(formula.right, acc, includeBoundBinders);

    case 'forall':
    case 'exists': {
      if (includeBoundBinders) {
        // "all names" mode: include the binder itself and descend (no subtraction).
        acc.add(formula.variable);
        return collectVariables(formula.body, acc, includeBoundBinders);
      }
      // QA-100 (2026-07-02): FREE-variable mode — the quantifier BINDS `formula.variable`
      // over its body, so subtract it on quantifier exit. Previously the body's occurrences
      // of the bound name leaked out, so freeVariables(∀x.P(x)) wrongly returned {x} instead
      // of ∅ — the exact latent trap that could mask a future QA-088-class capture bug. Uses a
      // fresh set per binder so an occurrence of the same name in an OUTER/sibling scope stays free.
      const bodyVars = collectVariables(formula.body, new Set<string>(), false);
      bodyVars.delete(formula.variable);
      for (const v of bodyVars) acc.add(v);
      return acc;
    }
  }
}

/**
 * Walk every subformula and call `cb` on it.
 */
function walkFormula(formula: FOLFormula, cb: (f: FOLFormula) => void): void {
  cb(formula);
  switch (formula.kind) {
    case 'falsum':
    case 'atom':
    case 'predicate':
    case 'equality':
      return; // no sub-FORMULAS (equality's terms are handled by walkTerms)
    case 'negation':
      return walkFormula(formula.body, cb);
    case 'implication':
      walkFormula(formula.antecedent, cb);
      return walkFormula(formula.consequent, cb);
    case 'disjunction':
    case 'conjunction':
      walkFormula(formula.left, cb);
      return walkFormula(formula.right, cb);
    case 'forall':
    case 'exists':
      return walkFormula(formula.body, cb);
  }
}

/**
 * Walk every term in every predicate position and call `cb` on it.
 */
function walkTerms(formula: FOLFormula, cb: (t: FOLTerm) => void): void {
  const walkTerm = (t: FOLTerm): void => {
    cb(t);
    if (t.kind === 'function') for (const a of t.args) walkTerm(a); // recurse into f(...) args
  };
  walkFormula(formula, (f) => {
    if (f.kind === 'predicate') {
      for (const term of f.terms) walkTerm(term);
    } else if (f.kind === 'equality') {
      walkTerm(f.left);
      walkTerm(f.right);
    }
  });
}

/**
 * Generate a fresh variable name not in `avoid`. Tries `base`, then
 * `base'`, `base''`, ..., then `base_2`, `base_3`, ...
 * Never mints into the reserved α-normalization namespace `_v<n>` (QA-CL-006):
 * the first branch used to return a reserved-style `base` verbatim, re-arming
 * the canonical-name collision on the next alphaNormalize/alphaEquivalent.
 * Bases outside the reserved style behave byte-identically to before.
 */
function freshVariableName(base: string, avoid: ReadonlySet<string>): string {
  const ok = (name: string): boolean => !avoid.has(name) && !RESERVED_CANONICAL.test(name);
  if (ok(base)) return base;
  let candidate = base + "'";
  if (ok(candidate)) return candidate;
  for (let i = 2; i < 1000; i++) {
    candidate = `${base}_${i}`;
    if (ok(candidate)) return candidate;
  }
  // Extremely unlikely to be reached, but defensive.
  throw new Error(`freshVariableName: cannot generate fresh name for base "${base}"`);
}

function unionSets<T>(...sets: ReadonlySet<T>[]): Set<T> {
  const out = new Set<T>();
  for (const s of sets) {
    for (const x of s) out.add(x);
  }
  return out;
}
