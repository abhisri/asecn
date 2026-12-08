/**
 * Gap #24 — Compositional Synthesis from Goal AST
 *
 * Per `COMPOSITIONAL_SYNTHESIS_GAP24.md`: deterministic single-pass goal-AST
 * traversal that emits a `ProgramExpr` constructing the goal from atomic
 * premises. Bounded by goal AST depth, not by config.
 *
 * NOT a goal-shape filter. The goal STRUCTURE is the input to a generator;
 * it is NOT used to filter outputs of forward-chain. No relevance gate,
 * no Step 2B revival.
 *
 * Uniform across operators — handles CONJ / DISJ / IMPL via BUILD_*, NEG
 * via NEGATE. No CONJ-specific special casing.
 *
 * Per-problem reasoning move (analogous to REDUCTIO probe). Does NOT
 * promote a technique. `newTechniquePromoted: false`.
 *
 * Scope of this minimal version (Class C experiment 2):
 *   - Atomic leaf must be present in premises (string-equality match).
 *     If missing → returns null. No synthesis of intermediate atoms.
 *   - Compound nodes mapped to BUILD_CONJUNCTION / BUILD_DISJUNCTION /
 *     BUILD_IMPLICATION / NEGATE — the existing primitives only.
 *   - BICONDITIONAL / FALSUM / UNKNOWN nodes → returns null.
 *   - Soundness asymmetry: BUILD_CONJ / BUILD_DISJ / BUILD_IMPL on premise
 *     atoms are unconditionally sound (`[a, b] ⊨ a∧b` etc.). NEGATE on a
 *     premise atom is UNSOUND in general (`[a] ⊭ ¬a`). The caller must
 *     verify the synthesized output via the existing entailment verifier
 *     (Z3) before accepting; this module only constructs the program.
 */

import { GapAnalyzer, StructuralForm } from '../gapAnalyzer';
import { ProgramExpr } from '../primitiveDSL';

export interface StructuralSynthesisResult {
  /** The constructed program (null if synthesis cannot apply). */
  program: ProgramExpr | null;
  /**
   * Premises actually referenced by the program, in the order their
   * `INPUT_REF(i)` index expects them. The caller must invoke
   * `interpreter.execute(program, inputs)` with this exact list.
   */
  inputs: string[];
  /** Human-readable explanation for logging. */
  reason: string;
}

/**
 * Walk the goal AST and emit a ProgramExpr that, when executed against
 * the matched premises, produces the goal. Returns null if any leaf is
 * not in premises or if the AST contains an unsupported node.
 */
export function synthesizeFromGoalStructure(
  goalStr: string,
  premises: string[]
): StructuralSynthesisResult {
  const ga = new GapAnalyzer();
  const goalAst = ga.parseToForm(goalStr);

  // Map atom symbol → first premise index that matches by structural equality.
  // We pre-parse premises so we can match on either string equality or AST
  // equality (handles paren-trivia cases like 'A' vs '(A)').
  const premiseAst: StructuralForm[] = premises.map(p => ga.parseToForm(p));
  // VV.68 Site 3d (2026-05-18): leaf matching widened from ATOM-only to
  // ATOM ∪ PREDICATE. Predicate atoms (P(a), Q(k), etc.) are atom-like at
  // the inference-rule pattern-slot level — they have no sub-formulas and
  // cannot be decomposed by →/∨/∧/¬. Matching remains strict by exact
  // (type, symbol) pair so ATOM leaves only match ATOM premises and
  // PREDICATE leaves only match PREDICATE premises — no cross-type
  // matching (which would be unsound: `P` and `P(a)` are distinct atoms).
  // Paired with Site 3c (gapAnalyzer.parseToForm returning PREDICATE for
  // `P(a)`-shaped strings); without 3c this widening would be dead code.
  // Per `core/VV68_PREDICATE_COMPATIBILITY_FIX_MAP.md` Q5 + Q6.
  const findPremiseIndex = (leaf: StructuralForm): number => {
    if (leaf.type === 'ATOM' || leaf.type === 'PREDICATE') {
      for (let i = 0; i < premiseAst.length; i++) {
        const p = premiseAst[i];
        if (p.type === leaf.type && p.symbol === leaf.symbol) return i;
      }
    }
    return -1;
  };

  const usedPremiseIndices: number[] = [];

  const walk = (form: StructuralForm): ProgramExpr | null => {
    switch (form.type) {
      case 'ATOM':
      case 'PREDICATE': {  // VV.68 Site 3d exhaustiveness — predicate leaf is atom-like: look up in premises and emit INPUT_REF
        const idx = findPremiseIndex(form);
        if (idx === -1) return null;
        // Track which premise index this leaf consumed (for the inputs list).
        // We allow re-use of premise indices across multiple leaves.
        if (!usedPremiseIndices.includes(idx)) usedPremiseIndices.push(idx);
        // Emit INPUT_REF — the program will reference this premise via the
        // inputs array passed to interpreter.execute.
        return { op: 'INPUT_REF', index: idx };
      }
      case 'CONJUNCTION': {
        const left = walk(form.left);
        const right = walk(form.right);
        if (!left || !right) return null;
        return { op: 'BUILD_CONJUNCTION', left, right };
      }
      case 'DISJUNCTION': {
        const left = walk(form.left);
        const right = walk(form.right);
        if (!left || !right) return null;
        return { op: 'BUILD_DISJUNCTION', left, right };
      }
      case 'IMPLICATION': {
        const ant = walk(form.antecedent);
        const con = walk(form.consequent);
        if (!ant || !con) return null;
        return { op: 'BUILD_IMPLICATION', left: ant, right: con };
      }
      case 'NEGATION': {
        // Negation is structurally constructible but soundness must be
        // checked by the verifier (the caller does this). We allow walking
        // the inner formula; if the inner is a premise atom, the resulting
        // `¬<atom>` will be string-correct but unsound — Z3 will reject it.
        const inner = walk(form.inner);
        if (!inner) return null;
        return { op: 'NEGATE', target: inner };
      }
      case 'FALSUM':
      case 'BICONDITIONAL':
      case 'UNKNOWN':
      default:
        // Out of minimal-scope. BICONDITIONAL has no BUILD_BICONDITIONAL
        // primitive in the current DSL. FALSUM is constructed via
        // CONTRADICT(x, ¬x) which structural synthesis cannot generally
        // discover. UNKNOWN means parse failed.
        return null;
    }
  };

  const program = walk(goalAst);
  if (!program) {
    return {
      program: null,
      inputs: [],
      reason: 'goal contains atom not in premises, or unsupported node (BICONDITIONAL/FALSUM/UNKNOWN)',
    };
  }

  // Build the inputs array: one entry per premise index referenced.
  // INPUT_REF indices in the program point INTO this inputs array, NOT
  // into the original premises array. We reindex the program so that
  // INPUT_REF(0) → inputs[0], etc.
  const inputs = usedPremiseIndices.map(i => premises[i]);
  const reindexed = reindexProgramInputs(program, usedPremiseIndices);

  return {
    program: reindexed,
    inputs,
    reason: `program built from goal AST; references ${inputs.length} of ${premises.length} premises`,
  };
}

/**
 * Reindex INPUT_REF indices: original premise-index → position in usedPremiseIndices.
 * Recursive over ProgramExpr.
 */
function reindexProgramInputs(
  program: ProgramExpr,
  usedPremiseIndices: number[]
): ProgramExpr {
  const map = new Map<number, number>();
  usedPremiseIndices.forEach((origIdx, newIdx) => map.set(origIdx, newIdx));
  const walk = (p: ProgramExpr): ProgramExpr => {
    switch (p.op) {
      case 'INPUT_REF':
        return { op: 'INPUT_REF', index: map.get(p.index) ?? p.index };
      case 'NEGATE':
        return { op: 'NEGATE', target: walk(p.target) };
      case 'BUILD_CONJUNCTION':
        return { op: 'BUILD_CONJUNCTION', left: walk(p.left), right: walk(p.right) };
      case 'BUILD_DISJUNCTION':
        return { op: 'BUILD_DISJUNCTION', left: walk(p.left), right: walk(p.right) };
      case 'BUILD_IMPLICATION':
        return { op: 'BUILD_IMPLICATION', left: walk(p.left), right: walk(p.right) };
      default:
        return p;
    }
  };
  return walk(program);
}
