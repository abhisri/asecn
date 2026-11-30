// domainPack.ts — the discovery-substrate seam (Phase 1a, OI-ECN-083).
//
// Introduced by the math-port refactor. This interface lets DiscoveryLoop be
// driven by a domain (classical logic today, math tomorrow) instead of
// hard-instantiating logic machinery. Named `DomainPack` (NOT `Domain`) to avoid
// colliding with DomainInfo/DomainRegistry in domain_persistence.ts (persistence,
// a different concept).
//
// Phase 1a contract: ADDITIVE + behavior-preserving. The classical DomainPack
// (src/domains/classical/classicalDomainPack.ts) delegates to the existing code,
// so routing the loop through this seam changes no classical behavior. Math adds
// a second DomainPack in Phase 1b.
//
// See: limo-populated/core/math-port/08a_PHASE1A_CHANGE_LIST.md

import { GapAnalyzer } from './gapAnalyzer';
import { TargetedMutator } from './targetedMutator';

/** VER-1 true-decider record. Never collapse a verification to a bare boolean. */
export type Decider = 'z3' | 'truth-table' | 'coq' | 'heuristic' | 'halted' | 'unknown';

export type SemanticLabel =
  | 'SOLVED-valid'
  | 'REJECTED-invalid'
  | 'EXPECTED-FAIL-preserved'
  | 'UNEXPECTED-SOLVE'
  | 'UNEXPECTED-FAIL'
  | 'BLOCKED'
  | 'UNKNOWN-verifier';

export interface VerificationOutcome {
  /** Back-compatible with the current bare-boolean verify(): valid/invalid. */
  ok: boolean;
  /** The decider that actually decided this (VER-1). */
  decider: Decider;
  label?: SemanticLabel;
  countermodel?: Record<string, string>;
}

/** Domain verifier. Classical: entailment over formula strings. Math (1b):
 *  denotational ∀vars. lhs=rhs over Z3 arithmetic. Returns an outcome, never a path. */
export interface DomainVerifier {
  verify(premises: string[], conclusion: string): Promise<VerificationOutcome>;
}

/** Shape-key function for the technique library's per-shape retention. Classical
 *  supplies the existing canonicalKey; math supplies a math canonicalizer (1b). */
export interface DomainCanonicalizer {
  shapeKey(premises: string[], conclusion: string): string;
}

/** The substrate bundle the discovery loop is parameterized over.
 *  1a surface only; 1b extends with ast / primitives / subgoalProposer /
 *  techniqueRenderer / canaries. */
export interface DomainPack {
  readonly id: string;
  /** Classical: a GapAnalyzer instance. The loop calls it exactly as before. */
  gapAnalyzer: GapAnalyzer;
  /** Classical: a TargetedMutator instance. */
  mutator: TargetedMutator;
  verifier: DomainVerifier;
  canonicalizer: DomainCanonicalizer;
}
