/**
 * FOL parser — VV.57 Stage 1 foundation.
 *
 * Recursive-descent parser for first-order-logic formulas. Returns
 * `null` when the input is purely propositional (so the
 * propositional pipeline takes over unambiguously) and returns an
 * `FOLFormula` AST when the input contains FOL syntax (`∀`, `∃`,
 * or predicate-with-arguments `Name(args)`).
 *
 * Operator precedence (lowest to highest, matching the existing
 * propositional parser convention in `src/core/verifiers/z3.ts`):
 *   ↔ < → < ∨ < ∧ < ¬
 * Right-associative: →
 * Left-associative: ∨, ∧
 *
 * Quantifiers parse at the lowest precedence:
 *   `∀x BODY`, `∀x(BODY)`, `∀x. BODY` — all accepted, where BODY is
 *   any formula. The quantifier consumes the rest of the string at
 *   its precedence level (so `∀x P(x) → Q(x)` parses as
 *   `∀x(P(x) → Q(x))` per standard convention).
 *
 * Per `core/FOL_DESIGN_AUDIT.md` §3, §5.7;
 * `core/VV57_FOL_STAGE1_FOUNDATION_MAP.md` Q2, Q11.
 *
 * Reserved-name hardening (per Gemini/cowork parser-goblin note,
 * directive Phase 2): predicate names whose identifier matches the
 * reserved list are rejected at parse time so that
 * `IMPLIES(a,b)`, `AND(a,b)`, `FORALL(a)` etc. cannot silently
 * become "ordinary user predicates wearing fake mustaches."
 */

import {
  FOLFormula,
  FOLTerm,
} from './types';

// =============================================================================
// RESERVED PREDICATE NAMES
// =============================================================================

/**
 * Predicate names rejected by the parser. These names look like
 * predicate identifiers but represent operators or constants in
 * the propositional / FOL language. Allowing them as user
 * predicates would create silent confusion downstream.
 *
 * Per VV.57 directive Phase 2 reserved-name hardening note.
 */
export const RESERVED_PREDICATE_NAMES: ReadonlySet<string> = new Set([
  // Logical operators (would clash with primitive operator vocabulary)
  'IMPLIES', 'AND', 'OR', 'NOT', 'IFF', 'XOR',
  // Quantifiers (would clash with parser keywords)
  'FORALL', 'EXISTS', 'FOR_ALL', 'THERE_EXISTS',
  // Truth constants
  'TRUE', 'FALSE', 'BOTTOM', 'TOP',
  // Short forms / aliases
  'IMPL', 'CONJ', 'DISJ', 'NEG', 'BOT',
]);

/**
 * Check whether a string is a reserved predicate name. Public for tests.
 */
export function isReservedPredicateName(name: string): boolean {
  return RESERVED_PREDICATE_NAMES.has(name);
}

// =============================================================================
// PUBLIC API
// =============================================================================

/**
 * Top-level parse entry point. Returns the FOL AST if the input
 * contains FOL syntax (∀, ∃, or `Name(args)`); returns null
 * otherwise so the caller falls through to the propositional
 * pipeline unambiguously.
 *
 * Returns null on parse failure for FOL-shaped inputs too — the
 * caller can distinguish "no FOL syntax" from "FOL syntax but
 * malformed" via `containsFOLSyntax(s)`.
 */
export function parseFOLFormula(input: string): FOLFormula | null {
  if (!containsFOLSyntax(input)) return null;
  try {
    const { formula, rest } = parseFormula(stripOuterParens(input.trim()), new Set<string>());
    if (rest.trim().length !== 0) return null;  // trailing garbage
    return formula;
  } catch {
    return null;
  }
}

/**
 * Cheap syntactic check: does the formula contain any FOL-specific
 * syntax (∀, ∃, or `Name(args)`)? Used as the dispatch gate so
 * propositional formulas remain unparsed by the FOL parser.
 */
export function containsFOLSyntax(input: string): boolean {
  if (input.indexOf('∀') !== -1) return true;
  if (input.indexOf('∃') !== -1) return true;
  if (input.indexOf('=') !== -1) return true; // Stage-4 FOL equality (= is not propositional syntax)
  // Look for predicate-shape: uppercase-leading identifier followed by '('.
  // This regex must not match propositional atoms (which have no '(' after them).
  return /[A-Z][A-Za-z0-9_]*\s*\(/.test(input);
}

// =============================================================================
// PARSER (recursive descent)
// =============================================================================

interface ParseResult {
  formula: FOLFormula;
  rest: string;  // unconsumed remainder
}

/**
 * Parse a complete formula at the lowest-precedence level.
 * Handles ↔ (not in Stage 1 cells; reserved for parser completeness)
 * and falls through to implication.
 *
 * `scope` is the set of currently-bound variable names; used by
 * `parseTerm` to tag identifiers as variables (if in scope) or
 * constants (if not). Threaded through every recursive parser call
 * so that the body of a quantifier sees its binder in scope.
 */
function parseFormula(s: string, scope: ReadonlySet<string>): ParseResult {
  return parseImplication(s, scope);
}

/**
 * Implication: right-associative. `a → b → c` ≡ `a → (b → c)`.
 */
function parseImplication(s: string, scope: ReadonlySet<string>): ParseResult {
  const leftResult = parseDisjunction(s, scope);
  const trimmed = leftResult.rest.trimStart();
  if (trimmed.startsWith('→')) {
    const rightResult = parseImplication(trimmed.slice('→'.length).trimStart(), scope);
    return {
      formula: { kind: 'implication', antecedent: leftResult.formula, consequent: rightResult.formula },
      rest: rightResult.rest,
    };
  }
  return leftResult;
}

/**
 * Disjunction: left-associative. `a ∨ b ∨ c` ≡ `(a ∨ b) ∨ c`.
 */
function parseDisjunction(s: string, scope: ReadonlySet<string>): ParseResult {
  let result = parseConjunction(s, scope);
  while (true) {
    const trimmed = result.rest.trimStart();
    if (!trimmed.startsWith('∨')) break;
    const next = parseConjunction(trimmed.slice('∨'.length).trimStart(), scope);
    result = {
      formula: { kind: 'disjunction', left: result.formula, right: next.formula },
      rest: next.rest,
    };
  }
  return result;
}

/**
 * Conjunction: left-associative. `a ∧ b ∧ c` ≡ `(a ∧ b) ∧ c`.
 */
function parseConjunction(s: string, scope: ReadonlySet<string>): ParseResult {
  let result = parseNegation(s, scope);
  while (true) {
    const trimmed = result.rest.trimStart();
    if (!trimmed.startsWith('∧')) break;
    const next = parseNegation(trimmed.slice('∧'.length).trimStart(), scope);
    result = {
      formula: { kind: 'conjunction', left: result.formula, right: next.formula },
      rest: next.rest,
    };
  }
  return result;
}

/**
 * Negation: prefix operator. `¬φ` binds tighter than the binary
 * operators, matching the existing propositional parser convention
 * (per `src/core/verifiers/z3.ts` QA-031 fix note).
 */
function parseNegation(s: string, scope: ReadonlySet<string>): ParseResult {
  const trimmed = s.trimStart();
  if (trimmed.startsWith('¬')) {
    const inner = parseNegation(trimmed.slice('¬'.length).trimStart(), scope);
    return {
      formula: { kind: 'negation', body: inner.formula },
      rest: inner.rest,
    };
  }
  return parseAtom(trimmed, scope);
}

/**
 * Atom-level: parenthesized subformula, quantifier, predicate,
 * propositional atom, or falsum.
 */
function parseAtom(s: string, scope: ReadonlySet<string>): ParseResult {
  const trimmed = s.trimStart();
  if (trimmed.length === 0) throw new Error('FOL parser: empty atom');

  // Parenthesized subformula
  if (trimmed.startsWith('(')) {
    const end = findMatchingParen(trimmed, 0);
    if (end === -1) throw new Error('FOL parser: unmatched "("');
    const inner = trimmed.slice(1, end);
    const innerParsed = parseFormula(stripOuterParens(inner.trim()), scope);
    if (innerParsed.rest.trim().length !== 0) {
      throw new Error(`FOL parser: trailing garbage inside parens: "${innerParsed.rest}"`);
    }
    return { formula: innerParsed.formula, rest: trimmed.slice(end + 1) };
  }

  // Quantifier prefix
  if (trimmed.startsWith('∀') || trimmed.startsWith('∃')) {
    return parseQuantifier(trimmed, scope);
  }

  // Equality `t1 = t2` (Stage-4 FOL). A term LHS starts with a lowercase
  // identifier (constant / variable / function symbol); predicates are
  // uppercase, so a lowercase-leading atom is necessarily an equality.
  if (/^[a-z]/.test(trimmed)) {
    const left = parseTermPrefix(trimmed, scope);
    const afterLeft = left.rest.trimStart();
    if (afterLeft.startsWith('=')) {
      const right = parseTermPrefix(afterLeft.slice(1).trimStart(), scope);
      return { formula: { kind: 'equality', left: left.term, right: right.term }, rest: right.rest };
    }
    throw new Error(`FOL parser: lowercase term not followed by '=' at "${trimmed.slice(0, 20)}"`);
  }

  // Falsum
  if (trimmed.startsWith('⊥')) {
    return { formula: { kind: 'falsum' }, rest: trimmed.slice('⊥'.length) };
  }

  // Predicate or propositional atom — must start with an identifier
  // character. The existing propositional parser convention is
  // single uppercase letters, but we accept longer names too for
  // FOL-style identifiers (e.g., `Predicate1`).
  const idMatch = trimmed.match(/^([A-Z][A-Za-z0-9_]*)/);
  if (!idMatch) {
    throw new Error(`FOL parser: expected identifier at "${trimmed.slice(0, 20)}..."`);
  }
  const name = idMatch[1];
  const afterId = trimmed.slice(name.length);

  // Predicate with arguments?
  if (afterId.trimStart().startsWith('(')) {
    if (isReservedPredicateName(name)) {
      // Reserved-name hardening (Gemini/cowork note): reject silently
      // so the FOL parser returns null at the top level, allowing
      // the propositional pipeline to take over. We throw here to
      // signal the parse failure to the recursive descent; the top-
      // level `parseFOLFormula` catches and returns null.
      throw new Error(`FOL parser: predicate name "${name}" is reserved`);
    }
    const afterTrimmed = afterId.trimStart();
    const closeIdx = findMatchingParen(afterTrimmed, 0);
    if (closeIdx === -1) throw new Error(`FOL parser: unmatched "(" after predicate ${name}`);
    const argsStr = afterTrimmed.slice(1, closeIdx);
    const terms = parseTermList(argsStr, scope);
    if (terms.length === 0) {
      throw new Error(`FOL parser: predicate "${name}" must have at least one argument`);
    }
    return {
      formula: { kind: 'predicate', name, terms },
      rest: afterTrimmed.slice(closeIdx + 1),
    };
  }

  // QA-104 (2026-07-02): reject a BARE reserved name too, not just `RESERVED(...)`. Previously
  // the reserved-name check only fired for predicates with args (the `(` branch above), so a bare
  // `FORALL` / `EXISTS` / `IMPLIES` silently parsed as a propositional atom. Throw so the top-level
  // parseFOLFormula returns null and the propositional pipeline takes over unambiguously — symmetric
  // with the reserved-predicate rejection, closing the reserved-name story on the FOL-parser side.
  if (isReservedPredicateName(name)) {
    throw new Error(`FOL parser: bare atom name "${name}" is reserved`);
  }
  // Bare uppercase identifier → propositional atom (for mixed formulas)
  return { formula: { kind: 'atom', name }, rest: afterId };
}

/**
 * Parse a quantifier prefix: `∀x BODY`, `∀x(BODY)`, or `∀x. BODY`.
 * Adds the bound variable to `scope` before parsing the body so
 * that occurrences of the name in term position are tagged as
 * variables rather than constants.
 */
function parseQuantifier(s: string, scope: ReadonlySet<string>): ParseResult {
  const kind = s.startsWith('∀') ? 'forall' : 'exists';
  const symbol = s.charAt(0);
  const after = s.slice(symbol.length).trimStart();

  // Variable name
  const varMatch = after.match(/^([a-z][a-zA-Z0-9_]*)/);
  if (!varMatch) {
    throw new Error(`FOL parser: expected variable name after ${symbol}`);
  }
  const variable = varMatch[1];
  let afterVar = after.slice(variable.length).trimStart();

  // Optional `.` separator (parser convention)
  if (afterVar.startsWith('.')) {
    afterVar = afterVar.slice(1).trimStart();
  }

  // Body: parse with the bound variable in scope.
  const innerScope = new Set(scope);
  innerScope.add(variable);
  const bodyResult = parseFormula(afterVar, innerScope);
  return {
    formula: { kind, variable, body: bodyResult.formula },
    rest: bodyResult.rest,
  };
}

/**
 * Parse a comma-separated list of terms (the arguments of a predicate).
 */
function parseTermList(s: string, scope: ReadonlySet<string>): FOLTerm[] {
  const trimmed = s.trim();
  if (trimmed.length === 0) return [];
  const terms: FOLTerm[] = [];
  const parts = splitTopLevel(trimmed, ',');
  for (const part of parts) {
    const t = part.trim();
    if (t.length === 0) {
      throw new Error('FOL parser: empty term in argument list');
    }
    terms.push(parseTerm(t, scope));
  }
  return terms;
}

/**
 * Parse a single term. Tag as variable if the name is in `scope`
 * (i.e., bound by an enclosing quantifier); else tag as constant.
 * This is the scope-aware tagging step that lets α-equivalence and
 * substitution work cleanly.
 */
/**
 * Consume ONE term from the start of `s` (an identifier, optionally a function
 * application `f(args)`), returning the term and the unconsumed remainder.
 * Used by equality parsing where the term is a prefix of a longer stream.
 */
function parseTermPrefix(s: string, scope: ReadonlySet<string>): { term: FOLTerm; rest: string } {
  const t = s.trimStart();
  const m = t.match(/^([a-z][a-zA-Z0-9_]*)/);
  if (!m) throw new Error(`FOL parser: expected term at "${t.slice(0, 20)}"`);
  const name = m[1];
  const after = t.slice(name.length);
  if (after.trimStart().startsWith('(')) {
    const at = after.trimStart();
    const close = findMatchingParen(at, 0);
    if (close === -1) throw new Error('FOL parser: unmatched "(" in function term');
    const args = parseTermList(at.slice(1, close), scope);
    if (args.length === 0) throw new Error(`FOL parser: function term "${name}" has no arguments`);
    return { term: { kind: 'function', name, args }, rest: at.slice(close + 1) };
  }
  const term: FOLTerm = scope.has(name) ? { kind: 'variable', name } : { kind: 'constant', name };
  return { term, rest: after };
}

function parseTerm(s: string, scope: ReadonlySet<string>): FOLTerm {
  const trimmed = s.trim();
  // Function application `f(t1,...,tn)` (Stage-4 FOL). Detect a leading
  // identifier followed by a parenthesized, balanced argument list spanning
  // the whole term; recurse on the arguments.
  const fnMatch = trimmed.match(/^([a-z][a-zA-Z0-9_]*)\((.*)\)$/);
  if (fnMatch) {
    const inner = fnMatch[2];
    // Confirm the opening paren matches the FINAL paren (whole-term application,
    // not e.g. `f(x)g(y)` which would be malformed anyway).
    let depth = 0, wraps = true;
    for (let i = trimmed.indexOf('('); i < trimmed.length - 1; i++) {
      if (trimmed[i] === '(') depth++;
      else if (trimmed[i] === ')') depth--;
      if (depth === 0 && i < trimmed.length - 1) { wraps = false; break; }
    }
    if (wraps) {
      const args = parseTermList(inner, scope);
      if (args.length === 0) {
        throw new Error(`FOL parser: function term "${trimmed}" has no arguments`);
      }
      return { kind: 'function', name: fnMatch[1], args };
    }
  }
  const match = trimmed.match(/^([a-z][a-zA-Z0-9_]*)$/);
  if (!match) {
    throw new Error(`FOL parser: invalid term "${trimmed}"`);
  }
  const name = match[1];
  if (scope.has(name)) {
    return { kind: 'variable', name };
  }
  return { kind: 'constant', name };
}

// =============================================================================
// UTILITIES
// =============================================================================

/**
 * Strip outer parens iff they form a balanced wrapper around the
 * entire string. Conservative: returns input unchanged if outer
 * parens don't wrap.
 */
function stripOuterParens(input: string): string {
  let s = input.trim();
  while (s.length >= 2 && s.charAt(0) === '(' && s.charAt(s.length - 1) === ')') {
    let depth = 0;
    let outerWraps = true;
    for (let i = 0; i < s.length - 1; i++) {
      if (s.charAt(i) === '(') depth++;
      else if (s.charAt(i) === ')') depth--;
      if (depth === 0) { outerWraps = false; break; }
    }
    if (!outerWraps) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

/**
 * Find the index of the matching ')' for the '(' at position `openIdx`.
 * Returns -1 if unmatched.
 */
function findMatchingParen(s: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    if (s.charAt(i) === '(') depth++;
    else if (s.charAt(i) === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Split a string on the given delimiter, but only at paren depth 0.
 */
function splitTopLevel(s: string, delim: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === delim && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.length > 0) parts.push(current);
  return parts;
}
