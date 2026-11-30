/**
 * Contradiction Taxonomy — Gap #10 minimal implementation (VV.28).
 *
 * Design source: `ECN_DESIGN_VS_IMPLEMENTATION_GAP.md` Gap #10
 * (line 79-83) specifies a 10-type taxonomy (axiomatic / goal-conflict /
 * semantic-inconsistency / epistemic / temporal / self-contradiction /
 * cross-ontology / constraint-violation / latent / meta-contradiction).
 *
 * VV.28 directive Phase 1 specifies a minimum 8-type set that maps
 * onto the design's 10-type via the table in
 * `VV28_CONTRADICTION_VECTOR_CHAIN_MAPPING.md` §B. Per directive:
 *
 *   "If the original design gives explicit types, use those.
 *    If the original design is incomplete or ambiguous, implement
 *    a minimal safe set and document the rest as deferred."
 *
 * We implement the directive's 8-type set as the PRIMARY taxonomy
 * (because it maps cleanly onto current implementation evidence
 * sources), and document the deferred design types.
 *
 * **Strict scope (per VV.28 directive)**:
 * - This file CLASSIFIES evidence. It does not steer solving.
 * - No problem-source identifiers, shape-family classifiers,
 *   validity-flag metadata, or staged-suite labels are referenced.
 * - No goal substructure inspection.
 * - Class C (missing design module). Class A wiring at consumers.
 */

/**
 * The 8-type taxonomy per VV.28 directive Phase 1.
 *
 * Mapping to design's 10-type (per VV28 mapping §B):
 *
 *   direct_negation_conflict  → semantic-inconsistency / self-contradiction
 *   self_contradiction        → self-contradiction
 *   scope_violation           → constraint-violation
 *   arity_or_type_mismatch    → semantic-inconsistency (FOE-adjacent)
 *   verifier_mismatch         → epistemic
 *   semantic_incompatibility  → semantic-inconsistency
 *   redundant_or_duplicate    → meta-contradiction / latent
 *   unknown                   → honest-fallback (no design analogue)
 *
 * Design types DEFERRED to future Class C:
 *   - axiomatic (would need axiom-set distinction)
 *   - goal-conflict (would need Goal Drift Monitor — Gap #12)
 *   - temporal (would need temporal-rule infrastructure)
 *   - cross-ontology (gated behind OPL — Gap #3)
 */
export type ContradictionType =
  | 'direct_negation_conflict'
  | 'self_contradiction'
  | 'scope_violation'
  | 'arity_or_type_mismatch'
  | 'verifier_mismatch'
  | 'semantic_incompatibility'
  | 'redundant_or_duplicate'
  | 'unknown';

/**
 * Evidence shape consumed by the classifier. All fields optional;
 * classifier returns 'unknown' when insufficient evidence is provided.
 *
 * Evidence is structurally typed — no problem-source identifiers in
 * runtime decisions. (Audit metadata fields like `sourceProblemId`
 * are allowed but never used as a routing input.)
 */
export interface ContradictionEvidence {
  /**
   * Two outputs whose conflict triggered classification. For direct
   * negation: outputA = X, outputB = ¬X. For arity mismatch: outputs
   * differ in atom count even after structural alignment.
   */
  outputA?: string;
  outputB?: string;
  /**
   * Pre-existing severity flag from the original `ContradictionEngine`.
   * Hard-coded to 1.0 in current code; future Class C work may make it
   * type-dependent.
   */
  preexistingSeverity?: number;
  /**
   * Did the verifier (Z3) reject the derivation that an upstream
   * classifier accepted? Drives `verifier_mismatch`.
   */
  verifierRejected?: boolean;
  /**
   * Was the candidate's pattern-arity different from the expected arity
   * at the point of unification / enumeration? Drives `arity_or_type_mismatch`.
   */
  arityMismatch?: boolean;
  /**
   * Was this contradiction logged identically in the recent past?
   * Drives `redundant_or_duplicate`.
   */
  isRecurrent?: boolean;
  /**
   * Did the contradiction arise from a goal-structurally-impossible
   * derivation (a candidate claiming to produce X but unable to
   * structurally reach it)? Drives `scope_violation`.
   */
  outOfScope?: boolean;
  /**
   * Are the conflicting terms structurally incompatible (different
   * operators / different ranks)? Drives `semantic_incompatibility`.
   */
  structurallyIncompatible?: boolean;
}

/**
 * Result of one classification call.
 */
export interface ContradictionClassification {
  type: ContradictionType;
  /** Severity in 0..1. Default 1.0 for direct negation; lower for soft types. */
  severity: number;
  /** Human-readable reason for the chosen type. */
  reason: string;
  /** Echoes the evidence considered (audit). */
  evidence: Readonly<ContradictionEvidence>;
}

/**
 * Classify a contradiction event from structural evidence.
 *
 * Classification is **deterministic, evidence-driven, and
 * test-set-agnostic**. No problem-source identifiers, no shape-family
 * classifiers, no validity-flag metadata, no staged-suite labels,
 * no phase-prefix or checkpoint-prefix branches. Falls through to
 * 'unknown' rather than guessing.
 *
 * Order of checks is load-bearing — first match wins:
 *
 *   1. direct_negation_conflict — most specific signal (¬X vs X).
 *   2. self_contradiction — same-rule outputs disagree.
 *   3. verifier_mismatch — Z3 rejected an accepted derivation.
 *   4. arity_or_type_mismatch — pattern arity / form-type disagree.
 *   5. scope_violation — output structurally unreachable from premises.
 *   6. semantic_incompatibility — operator/rank-level structural conflict.
 *   7. redundant_or_duplicate — recurring with no escalation.
 *   8. unknown — honest fallback.
 */
export function classifyContradiction(
  evidence: ContradictionEvidence,
): ContradictionClassification {
  // (1) direct_negation_conflict
  if (evidence.outputA && evidence.outputB) {
    const trimmedA = evidence.outputA.trim();
    const trimmedB = evidence.outputB.trim();
    if (isDirectNegation(trimmedA, trimmedB)) {
      return {
        type: 'direct_negation_conflict',
        severity: evidence.preexistingSeverity ?? 1.0,
        reason: `direct negation: ${trimmedA} vs ${trimmedB}`,
        evidence: { ...evidence },
      };
    }
  }

  // (2) self_contradiction — outputs identical-but-marked-as-conflicting
  // (handled via preexistingSeverity high + outOfScope; rare in current code).
  if (
    evidence.outputA &&
    evidence.outputB &&
    evidence.outputA.trim() === evidence.outputB.trim() &&
    evidence.outOfScope === true
  ) {
    return {
      type: 'self_contradiction',
      severity: evidence.preexistingSeverity ?? 0.9,
      reason: `same output flagged as self-conflict (out-of-scope hint set)`,
      evidence: { ...evidence },
    };
  }

  // (3) verifier_mismatch
  if (evidence.verifierRejected === true) {
    return {
      type: 'verifier_mismatch',
      severity: evidence.preexistingSeverity ?? 0.7,
      reason: 'verifier rejected derivation that classifier accepted',
      evidence: { ...evidence },
    };
  }

  // (4) arity_or_type_mismatch
  if (evidence.arityMismatch === true) {
    return {
      type: 'arity_or_type_mismatch',
      severity: evidence.preexistingSeverity ?? 0.6,
      reason: 'candidate pattern arity disagrees with unification target',
      evidence: { ...evidence },
    };
  }

  // (5) scope_violation
  if (evidence.outOfScope === true) {
    return {
      type: 'scope_violation',
      severity: evidence.preexistingSeverity ?? 0.6,
      reason: 'output structurally unreachable from premises (out-of-scope)',
      evidence: { ...evidence },
    };
  }

  // (6) semantic_incompatibility
  if (evidence.structurallyIncompatible === true) {
    return {
      type: 'semantic_incompatibility',
      severity: evidence.preexistingSeverity ?? 0.5,
      reason: 'conflicting terms structurally incompatible (operator/rank mismatch)',
      evidence: { ...evidence },
    };
  }

  // (7) redundant_or_duplicate
  if (evidence.isRecurrent === true) {
    return {
      type: 'redundant_or_duplicate',
      severity: evidence.preexistingSeverity ?? 0.3,
      reason: 'recurring contradiction with no severity escalation',
      evidence: { ...evidence },
    };
  }

  // (8) unknown — honest fallback
  return {
    type: 'unknown',
    severity: evidence.preexistingSeverity ?? 0.4,
    reason: 'evidence insufficient for deterministic classification',
    evidence: { ...evidence },
  };
}

/**
 * Returns true iff one of the two strings is the direct negation of
 * the other (a literal `¬` prefix toggle, with whitespace normalized).
 *
 * Tolerates a single outermost paren wrap (e.g., `¬(A∧B)` vs `(A∧B)`).
 * Does NOT recognize logical equivalence beyond the surface negation
 * — that's a verifier-level concern, not a taxonomy-classifier concern.
 */
export function isDirectNegation(a: string, b: string): boolean {
  const stripOuterParens = (s: string): string => {
    let t = s.trim();
    while (t.startsWith('(') && t.endsWith(')')) {
      let depth = 0;
      let wraps = true;
      for (let i = 0; i < t.length - 1; i++) {
        if (t[i] === '(') depth++;
        else if (t[i] === ')') depth--;
        if (depth === 0 && i < t.length - 1) { wraps = false; break; }
      }
      if (!wraps) break;
      t = t.slice(1, -1).trim();
    }
    return t;
  };

  const aClean = stripOuterParens(a);
  const bClean = stripOuterParens(b);

  if (aClean.startsWith('¬') && stripOuterParens(aClean.slice(1)) === bClean) return true;
  if (bClean.startsWith('¬') && stripOuterParens(bClean.slice(1)) === aClean) return true;
  return false;
}

/**
 * Human-readable description of each type (audit / report use).
 * Loaded once; pure data, no logic.
 */
export const CONTRADICTION_TYPE_DESCRIPTIONS: Readonly<Record<ContradictionType, string>> = Object.freeze({
  direct_negation_conflict:
    'Two outputs differ by a single literal negation (¬X vs X). Highest-confidence semantic conflict.',
  self_contradiction:
    'Same rule or derivation produces conflicting outputs (REDUCTIO-shaped).',
  scope_violation:
    'Output claims to be derivable from premises but is structurally unreachable.',
  arity_or_type_mismatch:
    'Candidate pattern arity disagrees with unification target arity (FOE-adjacent).',
  verifier_mismatch:
    'Verifier (Z3) rejected a derivation that an upstream classifier had accepted.',
  semantic_incompatibility:
    'Conflicting terms have incompatible operators / ranks / structural shapes.',
  redundant_or_duplicate:
    'Same contradiction signature has appeared before without severity escalation.',
  unknown:
    'Evidence insufficient for deterministic classification; honest fallback.',
});
