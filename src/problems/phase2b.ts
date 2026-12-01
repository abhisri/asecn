/**
 * Phase 2-B Adversarial-Discovery Curriculum (OI-ECN-067 Phase 2-B, 2026-04-18)
 *
 * Follow-up to Phase 2-A's finding that chaining is architecturally deterministic
 * (L-ECN-029). Phase 2-B targets the DISCOVERY phase instead — that's where
 * ECN's two probabilistic paths (SPR throttle, EUCE exploration rescue) actually
 * live. Each problem deliberately withholds one or more techniques from library
 * priming, then presents a problem that requires the withheld technique. The
 * test harness (phase2b_discovery.test.ts) manages the priming; this file
 * defines the problem shapes + withholding-setup metadata.
 *
 * Honest scope note (grounded in architecture):
 * - GapAnalyzer uses fixed detector order → one gap type per analysis
 * - TargetedMutator's `generateCandidates` returns candidates in enumeration
 *   order → first passing EUCE+generalization promotes, loop breaks
 * - "Multiple plausible discoveries" requires either (a) candidates being
 *   near-threshold so EUCE exploration rescue fires seed-dependently, or
 *   (b) detector-level ambiguity (same problem matching multiple gap types)
 * - Neither is fully engineerable with current architecture — we design
 *   problems to STRESS discovery and observe what happens; seed-variance
 *   if any is a finding, absence is also a finding
 *
 * Phase 2-B problem types:
 *   1. mid-chain discovery with distractors (wasted chaining effort)
 *   2. discovery triggering cascade chain (measure post-discovery efficiency)
 *   3. undiscoverable problem (tests failure classification of discovery)
 *   4. discovery with multiple candidate alternatives (target EUCE-near-threshold)
 *
 * Oracle-safe IDs — no banned rule-label strings.
 */

import { DiscoveryProblem } from '../core/discoveryLoop';

export interface OraclePhase2BProblem {
  problem: DiscoveryProblem;
  oracle: {
    expectedRule: string;
    category: string;
    withhold: string[];       // technique ids/labels to withhold from priming
    expectedBehavior: string;  // human-readable expectation
  };
}

/**
 * Priming recipe (subset of the 6 normal prerequisites):
 *   L1_detachment:   {P, P→Q} ⊢ Q                (discovers DETACHMENT)
 *   L2_inversion:    {P→Q, ¬Q} ⊢ ¬P              (discovers INVERSION)
 *   L3_composition:  {P→Q, Q→R} ⊢ P→R            (discovers COMPOSITION)
 *   L4_elim_left:    {P∨Q, ¬P} ⊢ Q               (discovers ELIMINATION left)
 *   L4_elim_right:   {P∨Q, ¬Q} ⊢ P               (discovers ELIMINATION right)
 *   L5_unit:         {P, ¬P} ⊢ ⊥                 (discovers RESOLUTION)
 */
export type PrimingRecipe = Array<DiscoveryProblem>;

const L1: DiscoveryProblem = { id: 'prime_l1', premises: ['P', 'P→Q'], conclusion: 'Q', level: 1 };
const L2: DiscoveryProblem = { id: 'prime_l2', premises: ['P→Q', '¬Q'], conclusion: '¬P', level: 2 };
const L3: DiscoveryProblem = { id: 'prime_l3', premises: ['P→Q', 'Q→R'], conclusion: 'P→R', level: 3 };
const L4_LEFT: DiscoveryProblem = { id: 'prime_l4_left', premises: ['P∨Q', '¬P'], conclusion: 'Q', level: 4 };
const L4_RIGHT: DiscoveryProblem = { id: 'prime_l4_right', premises: ['P∨Q', '¬Q'], conclusion: 'P', level: 4 };
const L5: DiscoveryProblem = { id: 'prime_l5', premises: ['P', '¬P'], conclusion: '⊥', level: 5 };

export const PRIMING_RECIPES: Record<string, PrimingRecipe> = {
  full: [L1, L2, L3, L4_LEFT, L4_RIGHT, L5],
  no_inversion: [L1, L3, L4_LEFT, L4_RIGHT, L5],           // withhold L2
  no_right_elim: [L1, L2, L3, L4_LEFT, L5],                // withhold L4-right
  no_composition: [L1, L2, L4_LEFT, L4_RIGHT, L5],         // withhold L3
  no_inversion_no_composition: [L1, L4_LEFT, L4_RIGHT, L5] // withhold both
};

export const PHASE2B_PROBLEMS: OraclePhase2BProblem[] = [
  // 1. MT discovery triggered mid-problem, with HS-able distractor premises
  //    that generate wasted chaining work before gap analysis runs.
  {
    problem: {
      id: 'P2B_inversion_needed_distractors',
      premises: ['P→Q', '¬Q', 'X→Y', 'Y→Z'],
      conclusion: '¬P',
      level: 8
    },
    oracle: {
      expectedRule: 'inversion_synthesis_amid_distractor_chain',
      category: 'mid_chain_discovery_with_distractors',
      withhold: ['no_inversion'],
      expectedBehavior: 'HS(X→Y,Y→Z)→X→Z fires in chain as distractor; chain stalls; gap analysis detects INVERSION; synthesizes MT candidate; promotes; re-chain derives ¬P'
    }
  },

  // 2. Right-side ELIMINATION discovery with HS-able distractors
  {
    problem: {
      id: 'P2B_rightelim_needed_distractors',
      premises: ['P∨Q', '¬Q', 'A→B', 'B→C'],
      conclusion: 'P',
      level: 8
    },
    oracle: {
      expectedRule: 'right_elim_synthesis_amid_distractor_chain',
      category: 'mid_chain_discovery_with_distractors',
      withhold: ['no_right_elim'],
      expectedBehavior: 'HS(A→B,B→C)→A→C as distractor; no chain reaches P; gap analysis on target P + disjunction + negation; ELIMINATION right-side synthesized; promotes; fires on (P∨Q, ¬Q) → P'
    }
  },

  // 3. MT discovery followed by post-discovery cascade (measure cost past promotion)
  {
    problem: {
      id: 'P2B_cascade_after_inversion_discovery',
      premises: ['P→Q', 'Q→R', 'R→S', '¬S'],
      conclusion: '¬P',
      level: 8
    },
    oracle: {
      expectedRule: 'inversion_then_cascade_three_mt_applications',
      category: 'discovery_then_cascade',
      withhold: ['no_inversion'],
      expectedBehavior: 'Chain tries HS (in library), yields P→R, Q→S, etc. Stuck — no ¬P derivable. Gap analysis on (R→S, ¬S, target ¬R)... actually detects on the FIRST matching implication with matching negation. Synthesizes INVERSION. Re-chain: MT(R→S,¬S)→¬R, MT(Q→R,¬R)→¬Q, MT(P→Q,¬Q)→¬P'
    }
  },

  // 4. Undiscoverable — test classifier behavior on failure
  //    No valid INVERSION candidate exists because the premise structure
  //    doesn't support deriving ¬P. System should try discovery, fail to
  //    find a working candidate, stop.
  {
    problem: {
      id: 'P2B_undiscoverable',
      premises: ['P→Q', '¬R'],
      conclusion: '¬P',
      level: 8
    },
    oracle: {
      expectedRule: 'no_valid_discovery_expected',
      category: 'discovery_failure',
      withhold: ['no_inversion'],
      expectedBehavior: 'Chain stalls (nothing applicable). Gap analysis sees ¬P target + implication + unrelated negation. checkInversionGap fails (¬Y doesnt match). inferGeneralPattern returns INVERSION with weak pattern. Mutator enumerates — no candidate that works on (P→Q, ¬R) produces ¬P. Discovery fails. Problem unsolved.'
    }
  },

  // 5. Composition withheld, problem requires 3-implication chain.
  //    Empirical finding (2026-04-18): DOES NOT SOLVE via single discovery pass.
  //    The mutator can synthesize an HS rule on 2-implication problems, but
  //    single-step synthesis can't produce target P→S from (P→Q, Q→R, R→S)
  //    because the pattern unifier matches only *pairs* of implications at a time
  //    — (P→Q, Q→R) → P→R or (Q→R, R→S) → Q→S, neither equals target P→S.
  //    Would need HS discovered first on a 2-implication problem, THEN forward-
  //    chained on this one. Left as empirical data point for Phase 2-B.
  {
    problem: {
      id: 'P2B_composition_needed',
      premises: ['P→Q', 'Q→R', 'R→S'],
      conclusion: 'P→S',
      level: 8
    },
    oracle: {
      expectedRule: 'none_single_step_discovery_insufficient',
      category: 'discovery_failure',  // empirically observed, not designed
      withhold: ['no_composition'],
      expectedBehavior: 'EMPIRICAL: gap analyzer detects COMPOSITION but no single-step synthesis produces P→S from 3 implications. Template fallback fires but template doesnt generalize for target. No promotion. Finding: single-step discovery insufficient for cascaded-chain targets.'
    }
  },
];

export { L1, L2, L3, L4_LEFT, L4_RIGHT, L5 };
