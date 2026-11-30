// src/core/verifiers/truthTable.ts
// Offline truth-table verifier for propositional logic (≤4 variables).
// Always available — no external deps.
//
// Ported 2026-04-17 from ECN Code Old/core/verifiers/truthTable.ts (OI-ECN-028 anchor 4).
//
// NOTE (observation captured during mining, 2026-04-17): this file's
// `evaluateBooleanExpression` used a self-admitted placeholder string-split
// parser, structurally weaker than the tokenize + recursive-descent parser in
// `src/core/verificationService.ts`. FIXED 2026-07-06 (QA-CL-001 + QA-CL-005):
// the flat splitter stripped parentheses and split on connectives in a fixed
// order (precedence-blind — `(A → B) ↔ B` mis-evaluated), and variable
// extraction matched single capitals (`/[A-Z]/g` shattered multi-letter
// atoms). Replaced with the same grammar as the primary-path parser
// (↔ lowest/left-assoc < → right-assoc < ∨ < ∧ < ¬ < atom/parens) evaluated
// over a token stream with an assignment environment — no string substitution.
// Checks that were already correct are unchanged; ⊥/true/false literals and
// the public Verifier API kept. IMPORTANT: inability to decide (parse failure,
// variable cap, or infrastructure fault) THROWS. Returning false would conflate
// "refuted" with "the verifier did not run", which is unsound for consumers
// that use an exact false verdict as negative evidence.

import { Verifier } from '../verifier';

export class TruthTableVerifier implements Verifier {
  name = 'truth-table';

  async isTautology(formula: string): Promise<boolean> {
    return this.evaluateTautology(formula);
  }

  async entails(premises: string[], conclusion: string): Promise<boolean> {
    // premises ⊨ conclusion ⇔ (premises ∧ ¬conclusion) is unsatisfiable
    // Parenthesize EACH premise before conjunction. Without this, a premise
    // containing a low-precedence implication (P→Q) could absorb an adjacent
    // premise, so {P, P→Q} ⊨ Q was incorrectly reported false.
    const premiseConjunction = premises.length === 0
      ? 'true'
      : premises.map((p) => `(${p})`).join(' ∧ ');
    const combinedFormula = `(${premiseConjunction}) ∧ ¬(${conclusion})`;
    return !this.evaluateSatisfiable(combinedFormula);
  }

  async equivalent(a: string, b: string): Promise<boolean> {
    const equivalenceFormula = `(${a}) ↔ (${b})`;
    return this.evaluateTautology(equivalenceFormula);
  }

  private evaluateTautology(formula: string): boolean {
    const variables = this.extractVariables(formula);
    if (variables.length > 4) {
      throw new Error(`Truth-table limited to ≤4 variables, found ${variables.length}`);
    }
    const assignments = this.generateAssignments(variables);
    return assignments.every(assignment => this.evaluateFormula(formula, assignment));
  }

  private evaluateSatisfiable(formula: string): boolean {
    const variables = this.extractVariables(formula);
    if (variables.length > 4) {
      throw new Error(`Truth-table limited to ≤4 variables, found ${variables.length}`);
    }
    const assignments = this.generateAssignments(variables);
    return assignments.some(assignment => this.evaluateFormula(formula, assignment));
  }

  private extractVariables(formula: string): string[] {
    // QA-CL-005: atoms are full identifiers, not single letters — /[A-Z]/g
    // shattered 'Rain' into R,a,i,n. Uppercase-initiated identifiers only, so
    // single-letter formulas yield exactly the same variable set as before
    // (and 'true'/'false' literals, being lowercase, are never variables).
    const variables = formula.match(/[A-Z][A-Za-z0-9_]*/g) || [];
    return [...new Set(variables)].sort();
  }

  private generateAssignments(variables: string[]): Record<string, boolean>[] {
    const assignments: Record<string, boolean>[] = [];
    const count = Math.pow(2, variables.length);
    for (let i = 0; i < count; i++) {
      const assignment: Record<string, boolean> = {};
      variables.forEach((variable, index) => {
        assignment[variable] = ((i >> index) & 1) === 1;
      });
      assignments.push(assignment);
    }
    return assignments;
  }

  private evaluateFormula(formula: string, assignment: Record<string, boolean>): boolean {
    // QA-CL-001: parse once and evaluate against the assignment environment —
    // no string substitution, no paren-stripping, no flat splitting.
    const tokens = this.tokenizeFormula(formula);
    return this.parseAndEvaluate(tokens, assignment);
  }

  private tokenizeFormula(formula: string): string[] {
    const tokens: string[] = [];
    let i = 0;
    while (i < formula.length) {
      const ch = formula[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '¬' || ch === '∧' || ch === '∨' || ch === '→' || ch === '↔' || ch === '(' || ch === ')' || ch === '⊥') {
        tokens.push(ch); i++; continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        let j = i + 1;
        while (j < formula.length && /[A-Za-z0-9_]/.test(formula[j])) j++;
        tokens.push(formula.slice(i, j)); i = j; continue;
      }
      // Unknown character: throw. The public methods intentionally propagate
      // inability to decide; callers must not relabel a parser fault as false.
      throw new Error(`truth-table tokenizer: unexpected character '${ch}'`);
    }
    return tokens;
  }

  private parseAndEvaluate(tokens: string[], assignment: Record<string, boolean>): boolean {
    // Same grammar as the primary-path parser in verificationService:
    // ↔ (lowest, left-assoc) < → (RIGHT-assoc: A→B→C = A→(B→C)) < ∨ < ∧ < ¬ < atom/(...).
    let pos = 0;
    const parseExpr = (): boolean => parseBiconditional();
    const parseBiconditional = (): boolean => {
      let left = parseImplication();
      while (pos < tokens.length && tokens[pos] === '↔') { pos++; const right = parseImplication(); left = left === right; }
      return left;
    };
    const parseImplication = (): boolean => {
      const left = parseDisjunction();
      if (pos < tokens.length && tokens[pos] === '→') { pos++; const right = parseImplication(); return !left || right; }
      return left;
    };
    const parseDisjunction = (): boolean => {
      let left = parseConjunction();
      while (pos < tokens.length && tokens[pos] === '∨') { pos++; const right = parseConjunction(); left = left || right; }
      return left;
    };
    const parseConjunction = (): boolean => {
      let left = parseNegation();
      while (pos < tokens.length && tokens[pos] === '∧') { pos++; const right = parseNegation(); left = left && right; }
      return left;
    };
    const parseNegation = (): boolean => {
      if (pos < tokens.length && tokens[pos] === '¬') { pos++; return !parseNegation(); }
      return parseAtom();
    };
    const parseAtom = (): boolean => {
      if (pos >= tokens.length) throw new Error('truth-table parser: unexpected end of formula');
      const tok = tokens[pos];
      if (tok === '(') {
        pos++;
        const result = parseExpr();
        if (pos >= tokens.length || tokens[pos] !== ')') throw new Error('truth-table parser: unbalanced parentheses');
        pos++;
        return result;
      }
      pos++;
      // ⊥ (falsum / empty clause) evaluates to false. Added c-lite 2026-04-17
      // for L5 Resolution (OI-ECN-066). entails(premises, ⊥) then reduces to
      // "(premises) ∧ ¬⊥ = (premises) ∧ true = premises" — entailment holds
      // iff premises are UNSAT, which is exactly the Resolution completion target.
      if (tok === '⊥') return false;
      if (tok === 'true') return true;
      if (tok === 'false') return false;
      if (Object.prototype.hasOwnProperty.call(assignment, tok)) return assignment[tok];
      throw new Error(`truth-table parser: unbound atom '${tok}'`);
    };
    const result = parseExpr();
    if (pos !== tokens.length) throw new Error(`truth-table parser: trailing tokens at position ${pos}`);
    return result;
  }
}
