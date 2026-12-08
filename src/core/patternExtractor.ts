/**
 * Pattern Extractor — unification-in-reverse (OI-ECN-067 Phase 3-D, 2026-04-18)
 *
 * Purpose: derive a generalized variable-based pattern from concrete premise
 * structures. The reverse of pattern unification — given concrete forms like
 * `[A, A→B, B→C]`, produce `[X, X→Y, Y→Z]` with X=A, Y=B, Z=C.
 *
 * Enables Phase 3-B compression discovery by providing the enumerator with
 * pattern-variables that were previously absent for synthetic compression gaps.
 *
 * Scope constraints (per Monday's Phase 3-D spec):
 *   - Simple implication chains + small structures (depth ≤ 3)
 *   - No higher-order unification
 *   - POC-level capability unlock, not a full abstraction engine
 *
 * Algorithm (straightforward, first-occurrence):
 *   1. Walk all premise + target structural forms depth-first
 *   2. Collect atoms in first-occurrence order across the traversal
 *   3. Assign each distinct atom a variable name (X, Y, Z, ...)
 *   4. Rebuild pattern templates with ATOM occurrences replaced by ATOM_VAR
 *   5. Preserve structure (NEGATION / IMPLICATION / DISJUNCTION / CONJUNCTION
 *      / FALSUM) without change
 *
 * Consistency: if atom "A" appears multiple times across premises, ALL
 * occurrences map to the same variable (X). This is what produces the
 * `[X, X→Y]` pattern from `[A, A→B]` — the shared X captures the structural
 * constraint that the antecedent matches the first premise.
 */

import { StructuralForm, PatternTemplate } from './gapAnalyzer';

const DEFAULT_VAR_NAMES = ['X', 'Y', 'Z', 'W', 'V', 'U', 'T', 'S', 'R', 'Q', 'PP', 'OO', 'NN', 'MM'];

export interface ExtractedPattern {
  inputPatterns: PatternTemplate[];
  outputPattern: PatternTemplate;
  variables: string[];              // assigned variable names, in order of first occurrence
  atomMap: Map<string, string>;     // original atom (e.g. "A") → variable name (e.g. "X")
}

/**
 * Extract a generalized pattern from concrete premises + target.
 * Used by DiscoveryLoop.attemptCompression to build a compression gap with
 * pattern-variables that the enumerator can bind.
 */
export function extractPatternFromForms(
  premiseForms: StructuralForm[],
  targetForm: StructuralForm
): ExtractedPattern {
  // Step 1: collect atoms in first-occurrence order across all forms
  const atomsInOrder: string[] = [];
  const seen = new Set<string>();

  const collectAtoms = (form: StructuralForm): void => {
    switch (form.type) {
      case 'ATOM':
      case 'PREDICATE':  // VV.68 Site 3c exhaustiveness — predicate is atom-like for variable collection; full symbol participates as a distinct atom token
        if (!seen.has(form.symbol)) {
          seen.add(form.symbol);
          atomsInOrder.push(form.symbol);
        }
        return;
      case 'FALSUM':
        return;
      case 'NEGATION':
        collectAtoms(form.inner);
        return;
      case 'IMPLICATION':
        collectAtoms(form.antecedent);
        collectAtoms(form.consequent);
        return;
      case 'DISJUNCTION':
      case 'CONJUNCTION':
      case 'BICONDITIONAL':
        collectAtoms(form.left);
        collectAtoms(form.right);
        return;
      case 'UNKNOWN':
        return;
    }
  };

  for (const f of premiseForms) collectAtoms(f);
  collectAtoms(targetForm);

  // Step 2: assign variable names (X, Y, Z, W, ...)
  const atomMap = new Map<string, string>();
  for (let i = 0; i < atomsInOrder.length; i++) {
    const varName = i < DEFAULT_VAR_NAMES.length
      ? DEFAULT_VAR_NAMES[i]
      : `V${i}`;
    atomMap.set(atomsInOrder[i], varName);
  }

  // Step 3: rebuild pattern templates with variables substituted
  const toPattern = (form: StructuralForm): PatternTemplate => {
    switch (form.type) {
      case 'ATOM':
      case 'PREDICATE': {  // VV.68 Site 3c exhaustiveness — predicate is atom-like at the pattern layer (maps to ATOM_VAR slot)
        const varName = atomMap.get(form.symbol);
        return { type: 'ATOM_VAR', variable: varName || 'UNKNOWN_VAR' };
      }
      case 'FALSUM':
        return { type: 'FALSUM' };
      case 'NEGATION':
        return { type: 'NEGATION', inner: toPattern(form.inner) };
      case 'IMPLICATION':
        return {
          type: 'IMPLICATION',
          left: toPattern(form.antecedent),
          right: toPattern(form.consequent)
        };
      case 'DISJUNCTION':
        return {
          type: 'DISJUNCTION',
          left: toPattern(form.left),
          right: toPattern(form.right)
        };
      case 'CONJUNCTION':
        return {
          type: 'CONJUNCTION',
          left: toPattern(form.left),
          right: toPattern(form.right)
        };
      case 'BICONDITIONAL':
        // BICONDITIONAL isn't in PatternTemplate's type union; treat as ANY
        // for the pattern layer (rare in current curriculum).
        return { type: 'ANY' };
      case 'UNKNOWN':
        return { type: 'ANY' };
    }
  };

  return {
    inputPatterns: premiseForms.map(toPattern),
    outputPattern: toPattern(targetForm),
    variables: Array.from(atomMap.values()),
    atomMap
  };
}
