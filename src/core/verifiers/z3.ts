// src/core/verifiers/z3.ts
// Industrial-grade SMT verification via Z3 compiled to WebAssembly.
// Lazy-initialized — the `z3-solver` npm package is imported dynamically
// so missing dependency doesn't crash at module load. Factory catches init
// failures and falls back to TruthTable.
//
// Ported 2026-04-17 from ECN Code Old/core/verifiers/z3.ts (OI-ECN-028 anchor 4).
//
// NOTE (observation captured during mining): active tree's package.json does
// NOT include `z3-solver`. This verifier will throw at init and fall back.
// To actually use Z3: `npm install z3-solver` — then this works without
// further change. Flagged for fix-phase consideration, not acted on now.

import { Verifier } from '../verifier';
// VV.57 FOL Stage 1 additions — additive imports for FOL parsing + dispatch.
import { inferFormType } from '../primitiveDSL';
import { parseFOLFormula, containsFOLSyntax } from '../fol/parser';
import { FOLFormula, FOLTerm } from '../fol/types';

export class Z3Verifier implements Verifier {
  name = 'z3';
  private z3: any = null;
  private initialized = false;

  // ─── FOL Stage 1 state (VV.57, 2026-05-18) ─────────────────────────
  // Per `core/FOL_DESIGN_AUDIT.md` §5; `core/VV57_FOL_STAGE1_FOUNDATION_MAP.md` Q7-Q9.
  //
  // The FOL path uses a single uninterpreted domain sort `D`, plus
  // per-call maps for constant declarations and predicate declarations.
  // The maps are CLEARED at the start of every `entails`/`isTautology`/
  // `equivalent` call so constant declarations don't leak across cells.
  private folSort: any | null = null;
  private folConstMap: Map<string, any> = new Map();
  private folPredicateMap: Map<string, { fn: any; arity: number }> = new Map();
  private folFunctionMap: Map<string, { fn: any; arity: number }> = new Map();

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    try {
      // @ts-ignore — z3-solver is an optional runtime dependency.
      // When not installed, this import throws and we fall back to TruthTable via VerifierFactory.
      const { init } = await import('z3-solver');
      const { Context } = await init();
      this.z3 = new Context('main');
      this.initialized = true;
    } catch (error) {
      throw new Error(`Failed to initialize Z3: ${error}`);
    }
  }

  async isTautology(formula: string): Promise<boolean> {
    // Errors propagate to caller — silently returning false is unsafe because
    // it's indistinguishable from a real "not a tautology" answer. (Was a
    // catch+return-false here pre-2026-04-26 wiring; removed when wiring Z3
    // into verificationService so the caller can detect & fall back cleanly.)
    //
    // EXCEPTION (VV.57): FOL-specific errors (arity mismatch, unsupported
    // EXISTS verifier in Stage 1) are caught here and converted to
    // entails=false. Without this conversion, the error would bubble up
    // to `verificationService`, which falls back to the inline truth-table
    // parser — and that parser cannot interpret FOL formulas correctly,
    // producing wrong answers (e.g., `P(a) ⊢ P(a,b)` would incorrectly
    // return true via fallback). Returning false here is the conservative
    // soundness gate: when the FOL bridge cannot decide, we treat the
    // claim as not-entailed.
    await this.ensureInitialized();
    this.resetFOLPerCallState();
    try {
      const F = this.toZ3(formula);
      // ¬F is UNSAT ⇒ F is tautology
      const solver = new this.z3.Solver();
      solver.add(this.z3.Not(F));
      const result = await solver.check();
      return result === 'unsat';
    } catch (e: any) {
      if (this.isFOLConservativeError(e)) return false;
      throw e;
    }
  }

  async entails(premises: string[], conclusion: string): Promise<boolean> {
    await this.ensureInitialized();
    this.resetFOLPerCallState();
    try {
      const solver = new this.z3.Solver();
      premises.forEach(premise => {
        solver.add(this.toZ3(premise));
      });
      solver.add(this.z3.Not(this.toZ3(conclusion)));
      // premises ⊨ conclusion ⇔ (premises ∧ ¬conclusion) is UNSAT
      const result = await solver.check();
      return result === 'unsat';
    } catch (e: any) {
      // FOL-conservative-error path: per `core/FOL_DESIGN_AUDIT.md` §5.6
      // and `core/VV57_FOL_STAGE1_FOUNDATION_MAP.md` Q10, FOL-specific
      // errors return false rather than propagating to the truth-table
      // fallback (which cannot handle FOL syntax correctly).
      if (this.isFOLConservativeError(e)) return false;
      throw e;
    }
  }

  async equivalent(a: string, b: string): Promise<boolean> {
    await this.ensureInitialized();
    this.resetFOLPerCallState();
    try {
      const solver = new this.z3.Solver();
      solver.add(this.z3.Not(this.z3.Iff(this.toZ3(a), this.toZ3(b))));
      const result = await solver.check();
      return result === 'unsat';
    } catch (e: any) {
      if (this.isFOLConservativeError(e)) return false;
      throw e;
    }
  }

  /**
   * VV.57 FOL Stage 1: distinguish FOL-specific errors (arity mismatch,
   * unsupported EXISTS, FOL parser rejection of reserved-name predicates)
   * from infrastructure errors (Z3 not initialized, etc.). The former are
   * conservative entailment failures; the latter must propagate.
   */
  private isFOLConservativeError(e: any): boolean {
    const msg = String(e?.message ?? '');
    return (
      msg.includes('FOL bridge') ||
      msg.includes('FOL Stage 1') ||
      msg.includes('FOL parser')
    );
  }

  // ─── FOL Stage 1 helpers (VV.57) ──────────────────────────────────────
  // Per `core/FOL_DESIGN_AUDIT.md` §5.

  /**
   * Clear per-call FOL state (constant + predicate declaration maps) at
   * the start of every `entails`/`isTautology`/`equivalent` call. The
   * sort declaration `D` is initialized lazily and reused across calls
   * (Z3 treats it as a single uninterpreted sort regardless of call).
   */
  private resetFOLPerCallState(): void {
    this.folConstMap = new Map();
    this.folPredicateMap = new Map();
    this.folFunctionMap = new Map();
  }

  /**
   * Lazy initialization of the uninterpreted domain sort `D`. Called
   * the first time the FOL path is hit; reused for all subsequent
   * FOL formulas in the lifetime of this verifier instance.
   */
  private ensureFOLSort(): any {
    if (this.folSort === null) {
      this.folSort = this.z3.Sort.declare('D');
    }
    return this.folSort;
  }

  /**
   * Get or declare a Z3 constant of sort D for the given name. Cached
   * per-`entails` call via `folConstMap`.
   */
  private getOrDeclareConstant(name: string): any {
    if (this.folConstMap.has(name)) return this.folConstMap.get(name);
    const D = this.ensureFOLSort();
    const c = this.z3.Const(name, D);
    this.folConstMap.set(name, c);
    return c;
  }

  /**
   * Get or declare a Z3 function symbol for the given predicate name
   * and arity. Cached per-`entails` call via `folPredicateMap`.
   * Throws on arity mismatch (a predicate seen with one arity then
   * used with another arity within the same `entails` call).
   */
  private getOrDeclarePredicate(name: string, arity: number): any {
    const existing = this.folPredicateMap.get(name);
    if (existing) {
      if (existing.arity !== arity) {
        throw new Error(
          `Z3 FOL bridge: predicate "${name}" arity mismatch — declared as ${existing.arity}, now used as ${arity}`,
        );
      }
      return existing.fn;
    }
    const D = this.ensureFOLSort();
    // Function.declare(name, arg1Sort, ..., argNSort, retSort)
    // For unary: declare(name, D, Bool)
    // For n-ary: declare(name, D, D, ..., D, Bool)
    const sorts: any[] = [];
    for (let i = 0; i < arity; i++) sorts.push(D);
    sorts.push(this.z3.Bool.sort());
    const fn = (this.z3.Function.declare as any)(name, ...sorts);
    this.folPredicateMap.set(name, { fn, arity });
    return fn;
  }

  /**
   * Convert a FOL term to its Z3 representation. The `scope` map
   * provides quantifier-bound variable bindings (variable name → Z3
   * bound variable expression). Constants are declared/looked up
   * through `folConstMap`.
   */
  /**
   * Get or declare a Z3 function symbol `D^arity → D` (Stage-4 FOL function
   * terms). Distinct from predicates, which return Bool. Cached per-call.
   */
  private getOrDeclareFunction(name: string, arity: number): any {
    const existing = this.folFunctionMap.get(name);
    if (existing) {
      if (existing.arity !== arity) {
        throw new Error(`Z3 FOL bridge: function "${name}" arity mismatch — declared as ${existing.arity}, now used as ${arity}`);
      }
      return existing.fn;
    }
    const D = this.ensureFOLSort();
    const sorts: any[] = [];
    for (let i = 0; i < arity; i++) sorts.push(D);
    sorts.push(D); // return sort D (function into the domain, not Bool)
    const fn = (this.z3.Function.declare as any)(name, ...sorts);
    this.folFunctionMap.set(name, { fn, arity });
    return fn;
  }

  private folTermToZ3(term: FOLTerm, scope: Map<string, any>): any {
    if (term.kind === 'variable') {
      const bound = scope.get(term.name);
      if (bound !== undefined) return bound;
      // A variable that isn't bound by an enclosing quantifier is
      // treated as a free constant. Per audit §5.1 Q3, Stage 1
      // expects all variable occurrences to be bound; free
      // variables fall back to constant-encoding here for parser
      // robustness but are flagged via MAL in Stage 1.5+.
      return this.getOrDeclareConstant(term.name);
    }
    if (term.kind === 'function') {
      // Stage-4 FOL: f(t1,...,tn) → declared Z3 function applied to encoded args.
      const fn = this.getOrDeclareFunction(term.name, term.args.length);
      const args = term.args.map((a) => this.folTermToZ3(a, scope));
      return fn.call(...args);
    }
    // Constant
    if (scope.has(term.name)) return scope.get(term.name);
    return this.getOrDeclareConstant(term.name);
  }

  /**
   * Convert a FOL formula AST to its Z3 representation. The `scope`
   * map propagates quantifier-bound variable bindings through
   * recursive descent.
   *
   * Per audit §5.7 sketch. `EXISTS` throws — parser supports it,
   * verifier bridge defers to Stage 1.5.
   */
  private folFormulaToZ3(formula: FOLFormula, scope: Map<string, any>): any {
    switch (formula.kind) {
      case 'falsum':
        return this.z3.Bool.val(false);

      case 'atom':
        // Propositional atom inside a FOL formula — encode as Bool const
        // (matches the existing propositional path's encoding).
        return this.z3.Bool.const(formula.name);

      case 'predicate': {
        const fn = this.getOrDeclarePredicate(formula.name, formula.terms.length);
        const args = formula.terms.map((t) => this.folTermToZ3(t, scope));
        return fn.call(...args);
      }

      case 'equality': {
        // Stage-4 FOL: t1 = t2 over the uninterpreted domain D.
        const l = this.folTermToZ3(formula.left, scope);
        const r = this.folTermToZ3(formula.right, scope);
        return l.eq(r);
      }

      case 'negation':
        return this.z3.Not(this.folFormulaToZ3(formula.body, scope));

      case 'implication':
        return this.z3.Implies(
          this.folFormulaToZ3(formula.antecedent, scope),
          this.folFormulaToZ3(formula.consequent, scope),
        );

      case 'disjunction':
        return this.z3.Or(
          this.folFormulaToZ3(formula.left, scope),
          this.folFormulaToZ3(formula.right, scope),
        );

      case 'conjunction':
        return this.z3.And(
          this.folFormulaToZ3(formula.left, scope),
          this.folFormulaToZ3(formula.right, scope),
        );

      case 'forall': {
        // Introduce a fresh Z3 bound variable of sort D for the
        // quantifier; bind it in the scope; recurse.
        const D = this.ensureFOLSort();
        const z3BoundVar = this.z3.Const(formula.variable, D);
        const newScope = new Map(scope);
        newScope.set(formula.variable, z3BoundVar);
        const body = this.folFormulaToZ3(formula.body, newScope);
        return this.z3.ForAll([z3BoundVar], body);
      }

      case 'exists': {
        // Stage-4 FOL (2026-06-13): existential encoding, mirror of `forall`.
        // Introduce a fresh Z3 bound variable of sort D, bind it in scope,
        // recurse, and wrap in a native Z3 existential. Z3 decides validity of
        // ∃-bearing entailments directly (the soundness oracle for the
        // existential-generalization / -instantiation techniques).
        const D = this.ensureFOLSort();
        const z3BoundVar = this.z3.Const(formula.variable, D);
        const newScope = new Map(scope);
        newScope.set(formula.variable, z3BoundVar);
        const body = this.folFormulaToZ3(formula.body, newScope);
        return this.z3.Exists([z3BoundVar], body);
      }
    }
  }

  private toZ3(formula: string): any {
    if (!this.z3) {
      throw new Error('Z3 not initialized');
    }

    // ─── FOL Stage 1 dispatch (VV.57, 2026-05-18) ─────────────────────
    // If the formula contains FOL syntax (∀, ∃, or Name(args)), route
    // through the FOL bridge. Otherwise fall through to the existing
    // propositional path BYTE-IDENTICAL to pre-VV.57 behavior.
    //
    // Per `core/FOL_DESIGN_AUDIT.md` §5; `core/VV57_FOL_STAGE1_FOUNDATION_MAP.md` Q7.
    // Backwards-compat verified by `tests/regression_fol_z3_bridge.test.ts` T-9.
    if (containsFOLSyntax(formula)) {
      const ast = parseFOLFormula(formula);
      if (ast === null) {
        // FOL syntax present but parser failed (e.g., reserved-name
        // collision). Per Gemini/cowork hardening: reject conservatively
        // rather than falling through to propositional encoding (which
        // would silently treat `IMPLIES(a,b)` as a Bool constant).
        throw new Error(
          `Z3 FOL bridge: input contains FOL syntax but FOL parser rejected it: "${formula}"`,
        );
      }
      return this.folFormulaToZ3(ast, new Map());
    }

    // QA-CL-002: ASCII operator spellings must not collapse into opaque atoms.
    // The operator table below recognizes only the Unicode connectives, so an
    // ASCII-written formula (`A->B`, `~A|B`) previously matched NO operator and
    // fell through whole to `Bool.const("A->B")` — one opaque atom, silently
    // wrong verdict. Normalize the unambiguous ASCII spellings first (multi-
    // character before their substrings: <-> before ->; && before &; || before |).
    // Letters are never rewritten, so genuine atom names are untouched and
    // already-Unicode input is BYTE-IDENTICAL (every replacement is a no-op).
    formula = formula
      .replace(/<->/g, '↔')
      .replace(/->/g, '→')
      .replace(/&&/g, '∧').replace(/&/g, '∧')
      .replace(/\|\|/g, '∨').replace(/\|/g, '∨')
      .replace(/~/g, '¬');

    formula = formula.replace(/\s+/g, '');

    // Strip outer parens ONLY when the leading '(' pairs with the trailing ')'.
    // Naive `startsWith('(') && endsWith(')')` was wrong on e.g. (A∨B)∧(C∨D)
    // — it would strip non-matching parens and corrupt the expression.
    if (formula.length >= 2 && formula.startsWith('(') && formula.endsWith(')')) {
      let depth = 0;
      let pairsToEnd = true;
      for (let i = 0; i < formula.length; i++) {
        if (formula[i] === '(') depth++;
        else if (formula[i] === ')') {
          depth--;
          if (depth === 0 && i < formula.length - 1) { pairsToEnd = false; break; }
        }
      }
      if (pairsToEnd) {
        return this.toZ3(formula.slice(1, -1));
      }
    }

    // QA-031 fix (P38, 2026-04-28): operator-precedence ordering on leading-¬.
    //
    // Standard convention (per primitiveDSL.ts:864-869 documented spec): ¬
    // binds tighter than ∨/∧/→/↔. So `¬P∨Q` is a top-level DISJUNCTION whose
    // left operand is ¬P, NOT a negation of (P∨Q). Pre-fix, this branch fired
    // BEFORE the operator-split loop and consumed `¬` greedily, producing
    // Not(Or(P, Q)) instead of Or(Not(P), Q). The fix is the same shape used
    // in primitiveDSL.inferFormType: scan for top-level binary operators
    // FIRST, then fall through to leading-¬ as the genuine
    // whole-formula-negation case (e.g., ¬P or ¬(P∨Q) where the parens were
    // stripped by the outer-paren-strip block above).

    const operators = [
      { symbol: '↔', op: (a: any, b: any) => this.z3.Iff(a, b) },
      { symbol: '→', op: (a: any, b: any) => this.z3.Implies(a, b) },
      { symbol: '∨', op: (a: any, b: any) => this.z3.Or(a, b) },
      { symbol: '∧', op: (a: any, b: any) => this.z3.And(a, b) }
    ];

    for (const { symbol, op } of operators) {
      const parts = this.splitByOperator(formula, symbol);
      if (parts.length > 1) {
        if (symbol === '→') {
          // Right-associative for implications
          let result = this.toZ3(parts[parts.length - 1]);
          for (let i = parts.length - 2; i >= 0; i--) {
            result = op(this.toZ3(parts[i]), result);
          }
          return result;
        } else {
          // Left-associative for other operators
          let result = this.toZ3(parts[0]);
          for (let i = 1; i < parts.length; i++) {
            result = op(result, this.toZ3(parts[i]));
          }
          return result;
        }
      }
    }

    // After-operator fall-through: now the leading-¬ case is for genuine
    // whole-formula negations only (no top-level binary operator was found).
    if (formula.startsWith('¬')) {
      return this.z3.Not(this.toZ3(formula.slice(1)));
    }

    // Constants and falsum
    if (formula === 'true' || formula === '⊤') return this.z3.Bool.val(true);
    if (formula === 'false' || formula === '⊥') return this.z3.Bool.val(false);
    // QA-CL-002 (fail-loud half): anything reaching this point must BE an atom.
    // An operator spelling the normalizer above doesn't know (e.g. `A=>B`)
    // would otherwise become ONE opaque Bool constant and yield a confidently
    // wrong verdict. Identifier-shaped atoms only; junk fails loud (the public
    // methods rethrow non-FOL errors, so verificationService sees the failure
    // and falls back explicitly — never a silent collapse).
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(formula)) {
      throw new Error(`Z3 propositional encoder: "${formula}" is not a valid atom — unrecognized operator syntax fails loud, never encodes as an opaque constant`);
    }
    return this.z3.Bool.const(formula);
  }

  private splitByOperator(formula: string, operator: string): string[] {
    const parts: string[] = [];
    let current = '';
    let parenCount = 0;
    for (let i = 0; i < formula.length; i++) {
      const char = formula[i];
      if (char === '(') parenCount++;
      else if (char === ')') parenCount--;
      else if (char === operator && parenCount === 0) {
        parts.push(current);
        current = '';
        continue;
      }
      current += char;
    }
    if (current) parts.push(current);
    return parts;
  }

  dispose(): void {
    if (this.z3) {
      this.z3 = null;
      this.initialized = false;
    }
  }
}
