/**
 * Primitive DSL for Rule Synthesis
 * 
 * This defines the atomic operations that can be composed to build inference rules.
 * Instead of hardcoding "buildDetachmentRule()", we enumerate programs over this DSL.
 * 
 * KEY PRINCIPLE: Discovery happens by searching over compositions of these primitives,
 * not by selecting from pre-built templates.
 */

import { parseFOLFormula } from './fol/parser';
import { substituteTerm, freeConstants } from './fol/substitution';
import { FOLFormula, FOLTerm } from './fol/types';

// =============================================================================
// PRIMITIVE OPERATIONS
// =============================================================================

/**
 * The atomic operations in our DSL.
 * These are the "building blocks" that can be combined to form inference rules.
 */
export type PrimitiveOp =
  // Extraction operations (decompose structure)
  | { op: 'EXTRACT_CONSEQUENT'; from: InputRef }      // X→Y => Y
  | { op: 'EXTRACT_ANTECEDENT'; from: InputRef }      // X→Y => X
  | { op: 'EXTRACT_LEFT'; from: InputRef }            // X∨Y => X, X∧Y => X
  | { op: 'EXTRACT_RIGHT'; from: InputRef }           // X∨Y => Y, X∧Y => Y
  | { op: 'EXTRACT_INNER'; from: InputRef }           // ¬X => X

  // Construction operations (build structure)
  | { op: 'NEGATE'; target: ProgramExpr }             // X => ¬X
  | { op: 'BUILD_IMPLICATION'; left: ProgramExpr; right: ProgramExpr }  // X, Y => X→Y
  | { op: 'BUILD_DISJUNCTION'; left: ProgramExpr; right: ProgramExpr }  // X, Y => X∨Y
  | { op: 'BUILD_CONJUNCTION'; left: ProgramExpr; right: ProgramExpr }  // X, Y => X∧Y

  // Direct reference (identity)
  | { op: 'INPUT_REF'; index: number }                // Reference input directly

  // Variable binding reference (reads from unification context)
  // This is the KEY primitive that enables semantic joins like MP/MT/DS
  | { op: 'VAR'; name: string }                       // Read bound variable from unification

  // Contradiction detection — added L5 slice 1 (OI-ECN-066) 2026-04-17.
  //
  // ANTI-SMUGGLING INVARIANT (pin-in-code-and-test, per L5_VERTICAL_SLICE_DESIGN.md):
  // CONTRADICT recognizes only strict unit-literal complementarity — `left` and
  // `right` must be structurally `X` and `¬X` (in either order, modulo
  // alpha-renaming at the atom level). It does NOT inspect clause contents,
  // does NOT chain further reasoning, and does NOT encode Resolution-the-rule.
  // Multi-step Resolution on non-unit clauses must emerge as a composition
  // [ELIMINATION → CONTRADICT], not as a primitive. That composition is the
  // honest-discovery claim; smuggling it into CONTRADICT defeats the thesis.
  | { op: 'CONTRADICT'; left: ProgramExpr; right: ProgramExpr }   // X, ¬X => ⊥

  // Case analysis — added Phase 4-A (OI-ECN-067) 2026-04-18.
  //
  // ANTI-SMUGGLING INVARIANT (pin-in-code-and-test, mirrors CONTRADICT):
  // CASE_MERGE recognizes only strict three-input case analysis —
  // `disj` must be structurally `X∨Y`, `implLeft` must be `X→Z`, and
  // `implRight` must be `Y→Z` (with X, Y, Z atomic), where the disjuncts
  // match the implication antecedents and both implications share the
  // same consequent. It does NOT search, does NOT chain, and does NOT
  // encode a branching planner — it is a single-step validator for the
  // classical disjunction-elimination pattern. Multi-step case reasoning
  // on non-atomic branches must emerge as a composition, not as a
  // primitive extension. That composition is the honest-discovery claim.
  | { op: 'CASE_MERGE'; disj: ProgramExpr; implLeft: ProgramExpr; implRight: ProgramExpr }  // X∨Y, X→Z, Y→Z => Z

  // Implication-level disjunction elimination — added 2026-04-26 (OI-073-disj-comp).
  //
  // SOUND DERIVATION: from `P → (X∨Y)` and `¬Y` (or `¬X`), derive `P → X` (or `P → Y`).
  // Justification: assume P; the implication gives X∨Y; combined with ¬Y by ELIM,
  // we get X. So P → X. Logically valid (just implication-introduction wrapping
  // the existing ELIM rule).
  //
  // ANTI-SMUGGLING INVARIANT: IMPL_DISJ_ELIM recognizes ONLY the strict two-input
  // shape — `impl` must be structurally `P→(X∨Y)`, `neg` must be structurally `¬X`
  // or `¬Y` matching exactly one disjunct, and the output is the implication
  // formed from P and the OTHER disjunct. It does NOT search across multiple
  // implications, does NOT chain, does NOT decompose non-disjunctive consequents,
  // and does NOT do un-justified disjunction decomposition. The negation must
  // exactly match one of the two disjuncts.
  //
  // Motivation: enables ECN to bridge across disjunctive consequents in
  // multi-step reasoning. Without this primitive, COMP cannot compose
  // (P→(X∨Y), Y→Z) because consequent X∨Y ≠ antecedent Y exactly. With this,
  // forward chain can derive P→X (when ¬Y available) and then COMP/DET
  // through normally.
  | { op: 'IMPL_DISJ_ELIM'; impl: ProgramExpr; neg: ProgramExpr }   // P→(X∨Y), ¬Y => P→X (or ¬X => P→Y)

  // Universal instantiation — added VV.91 (G3a spike, 2026-05-21).
  //
  // SOUND DERIVATION: from `∀x φ(x)` and a witness constant `c` already
  // present in the problem, derive `φ[x := c]`. Universal instantiation is
  // sound for ANY ground term in the domain; the Z3 promotion/verify gate
  // confirms the specific entailment. This is the G3a binding+substitution
  // mechanism (NO scoped assumptions, NO discharge — that is G3b).
  //
  // ANTI-SMUGGLING INVARIANT: INSTANTIATE_UNIVERSAL recognizes ONLY the
  // strict two-input shape — `forall` must parse to a top-level `∀x φ` node,
  // and `witness` must yield a ground constant (extracted via freeConstants
  // from a ground fact, or a bare constant token). The op performs exactly
  // ONE capture-avoiding substitution via the VV.57 `substituteTerm` and
  // serializes back. It does NOT enumerate witnesses, does NOT search, does
  // NOT chain, does NOT introduce or discharge assumptions, and does NOT
  // synthesize fresh constants. Witness enumeration lives in the discovery
  // hook / getInputCombinations; this op only EXECUTES one chosen pair.
  | { op: 'INSTANTIATE_UNIVERSAL'; forall: InputRef; witness: InputRef }   // ∀x φ(x), c => φ[x:=c]

  // ───────────────────────────────────────────────────────────────────────
  // G3b ASSUMPTION-DISCHARGE proof-structure ops — added Wheel 1 (2026-06-13,
  // PURE_EMERGENCE_ROADMAP). These are the natural-deduction proof-structure
  // primitives the G3 audit (§5) identified as MISSING from the representation:
  // assumption introduction + discharge. They are a STRICT SUPERSET — no
  // existing op changes, and no existing caller supplies a proof context, so
  // propositional ProgramExpr execution is byte-identical.
  //
  // KEY DESIGN (mirrors how INSTANTIATE_UNIVERSAL keeps witness ENUMERATION
  // out of the op and only EXECUTES one chosen pair): these ops carry proof
  // STRUCTURE, not a fixed sub-derivation. The sub-proof UNDER the assumption
  // is found at apply-time by a `ProofContext` (engine-backed, Z3-gated — wired
  // in Wheel 2). The op itself only declares the scope/discharge shape.
  //
  // SOUNDNESS: execution without a ProofContext THROWS (never silently wrong).
  // Every discharge a ProofContext performs is Z3-gated by the context impl —
  // an unsound discharge can never be reported as success. This is the same
  // trust boundary INSTANTIATE_UNIVERSAL relies on (Z3 at promote + reuse).
  //
  // ANTI-SMUGGLING: DISCHARGE_REDUCTIO recognizes ONLY "assume ¬goal, derive ⊥
  // under scope, conclude goal" (classical reductio). DISCHARGE_IMPLICATION
  // recognizes ONLY "assume antecedent, derive consequent under scope, conclude
  // antecedent→consequent" (implication introduction). Neither searches,
  // chains, or branches inside the op — that work is the ProofContext's
  // bounded sub-derivation (substrate), exactly as witness enumeration is
  // substrate for INSTANTIATE_UNIVERSAL.
  | { op: 'GOAL_REF' }                                                     // resolves to the current problem goal (via ProofContext)
  | { op: 'ASSUME'; formula: ProgramExpr }                                 // open a hypothesis scope with `formula`
  | { op: 'DISCHARGE_REDUCTIO'; goal: ProgramExpr }                        // [¬goal] ⊢ ⊥  ⟹  goal
  | { op: 'DISCHARGE_IMPLICATION'; antecedent: ProgramExpr; consequent: ProgramExpr }  // [antecedent] ⊢ consequent  ⟹  antecedent→consequent
  | { op: 'GENERALIZE_EXISTENTIAL'; goal: ProgramExpr }                    // Stage-4 FOL: Skolemize ∃-premises, derive ψ[x:=t], ⟹ ∃x.ψ (goal)
  ;

/**
 * Reference to an input premise
 */
export type InputRef = { inputIndex: number };

/**
 * A program expression - either a primitive op or a composition
 */
export type ProgramExpr = PrimitiveOp;

/** Expected failure to apply a valid program to a particular input/context. */
export class ProgramInapplicableError extends Error {
  readonly code = 'PROGRAM-INAPPLICABLE';
  constructor(message: string) {
    super(message);
    this.name = 'ProgramInapplicableError';
  }
}

/** The executable artifact itself is outside the supported program grammar. */
export class InvalidProgramError extends Error {
  readonly code = 'INVALID-PROGRAM';
  constructor(message: string) {
    super(message);
    this.name = 'InvalidProgramError';
  }
}

/**
 * Scoped proof context for G3b assumption-discharge ops (Wheel 1, 2026-06-13).
 *
 * The pure ProgramInterpreter is a context-free fact-transformer; assumption
 * discharge needs a proof SCOPE (assume X, derive under it, discharge). Rather
 * than rewrite the interpreter into a context-carrying proof-term evaluator,
 * the discharge ops delegate the bounded sub-derivation to this context, which
 * the discovery loop supplies (engine-backed, Z3-gated) at apply-time.
 *
 * Wheel 1 ships the INTERFACE + interpreter wiring only. The engine-backed
 * implementation (bounded reductio / implication-intro sub-derivation +
 * Z3 discharge gate) is Wheel 2. When no context is supplied, the discharge
 * ops THROW — propositional execution never supplies one, so OI-022 is
 * byte-identical.
 *
 * Contract: each discharge method returns the discharged conclusion string on
 * a SOUND, sub-derivation-confirmed discharge, or `null` if the discharge does
 * not go through. Implementations MUST Z3-gate before returning non-null.
 */
export interface ProofContext {
  /** The current problem's goal/conclusion (what GOAL_REF resolves to). */
  readonly goal: string;
  /** Reductio: assume ¬goal, attempt to derive ⊥ under scope; return `goal` on a Z3-confirmed discharge, else null. */
  dischargeReductio(goal: string): string | null;
  /** Implication-introduction: assume antecedent, attempt to derive consequent under scope; return `antecedent→consequent` on a Z3-confirmed discharge, else null. */
  dischargeImplication(antecedent: string, consequent: string): string | null;
}

/**
 * A complete candidate program (rule)
 */
export interface CandidateProgram {
  id: string;
  expr: ProgramExpr;
  depth: number;
  inputTypes: FormType[];
  outputType: FormType;
}

/**
 * Formula types for type-checking
 */
export type FormType =
  | 'ATOM'
  | 'NEGATION'
  | 'IMPLICATION'
  | 'DISJUNCTION'
  | 'CONJUNCTION'
  | 'FALSUM'      // ⊥ / empty clause — added L5 slice 1 (OI-ECN-066) 2026-04-17
  | 'ANY'
  // ─── FOL Stage 1 additions (VV.57, 2026-05-18) ─────────────────────────
  // Per `core/FOL_DESIGN_AUDIT.md` §3 + `core/VV57_FOL_STAGE1_FOUNDATION_MAP.md` Q5.
  // Backwards-compatibility contract: existing 7 values UNCHANGED; new
  // values are additive. Existing propositional pipelines never produce
  // or consume these values unless they explicitly opt-in to FOL.
  | 'FORALL'       // ∀x φ — universal quantification (verifier supported in VV.57)
  | 'EXISTS'       // ∃x φ — existential quantification (PARSER ONLY in VV.57; Z3 bridge throws)
  | 'PREDICATE';   // P(t₁, ..., tₙ) with n ≥ 1 — distinct from propositional 'ATOM'

/**
 * Explicit power profile for candidate enumeration.
 *
 * `legacy-full` preserves the historical search grammar.
 * `compositional-core` withholds complete rule-level recognizers whose
 * semantics already encode case analysis, implication/disjunction
 * elimination, or unit contradiction. The interpreter may still execute
 * governed imported techniques containing those operations; this profile
 * controls what candidate generation is born knowing.
 */
export type PrimitivePowerProfile = 'legacy-full' | 'compositional-core';

// =============================================================================
// PROGRAM ENUMERATOR
// =============================================================================

export class ProgramEnumerator {
  private programCounter = 0;

  constructor(
    private readonly powerProfile: PrimitivePowerProfile = 'legacy-full',
  ) {}

  public getPowerProfile(): PrimitivePowerProfile {
    return this.powerProfile;
  }

  private allowsRuleLevelOp(
    op: 'CONTRADICT' | 'CASE_MERGE' | 'IMPL_DISJ_ELIM',
  ): boolean {
    void op;
    return this.powerProfile === 'legacy-full';
  }
  
  /**
   * Enumerate all programs up to a given depth that could transform
   * the given input types to the target output type.
   * 
   * @param inputTypes Types of the input formulas
   * @param targetOutputType Expected output type
   * @param maxDepth Maximum program depth
   * @param variables Optional: Pattern variables available for VAR programs
   */
  enumerate(
    inputTypes: FormType[],
    targetOutputType: FormType,
    maxDepth: number = 2,
    variables?: string[]
  ): CandidateProgram[] {
    const candidates: CandidateProgram[] = [];
    
    // Generate VAR programs first (depth 1) - these are the key for semantic joins
    if (variables && variables.length > 0) {
      for (const varName of variables) {
        // VAR programs can output any type (depends on what's bound)
        candidates.push(this.makeCandidate(
          { op: 'VAR', name: varName },
          1, inputTypes, targetOutputType // Assume it matches target
        ));

        // NEGATE(VAR) for negation outputs
        if (targetOutputType === 'NEGATION' || targetOutputType === 'ANY') {
          candidates.push(this.makeCandidate(
            { op: 'NEGATE', target: { op: 'VAR', name: varName } },
            2, inputTypes, 'NEGATION'
          ));
        }

        // CONTRADICT(VAR(X), NEGATE(VAR(X))) for FALSUM outputs — L5 slice 1.
        // Enumerates the strict unit-complement shape. At execution time the
        // CONTRADICT op verifies structural complementarity; this is not a
        // clause inspector (see anti-smuggling invariant at PrimitiveOp def).
        if (
          this.allowsRuleLevelOp('CONTRADICT')
          && (targetOutputType === 'FALSUM' || targetOutputType === 'ANY')
        ) {
          candidates.push(this.makeCandidate(
            {
              op: 'CONTRADICT',
              left: { op: 'VAR', name: varName },
              right: { op: 'NEGATE', target: { op: 'VAR', name: varName } }
            },
            3, inputTypes, 'FALSUM'
          ));
          candidates.push(this.makeCandidate(
            {
              op: 'CONTRADICT',
              left: { op: 'NEGATE', target: { op: 'VAR', name: varName } },
              right: { op: 'VAR', name: varName }
            },
            3, inputTypes, 'FALSUM'
          ));
        }
      }
    }

    // CONTRADICT(INPUT_REF(i), INPUT_REF(j)) for FALSUM outputs — direct unit-
    // complement detection when an atom and its negation sit at input positions.
    // Strict contract: CONTRADICT throws unless one is the structural negation
    // of the other.
    if (
      this.allowsRuleLevelOp('CONTRADICT')
      && (targetOutputType === 'FALSUM' || targetOutputType === 'ANY')
    ) {
      for (let i = 0; i < inputTypes.length; i++) {
        for (let j = 0; j < inputTypes.length; j++) {
          if (i === j) continue;
          // Plausibility check: one side should be ATOM / ANY and the other NEGATION / ANY.
          // Not a semantics check — the interpreter's CONTRADICT op enforces the real contract.
          const ti = inputTypes[i];
          const tj = inputTypes[j];
          const plausible =
            (ti === 'ATOM' && tj === 'NEGATION') ||
            (ti === 'NEGATION' && tj === 'ATOM') ||
            ti === 'ANY' || tj === 'ANY';
          if (!plausible) continue;
          candidates.push(this.makeCandidate(
            {
              op: 'CONTRADICT',
              left: { op: 'INPUT_REF', index: i },
              right: { op: 'INPUT_REF', index: j }
            },
            2, inputTypes, 'FALSUM'
          ));
        }
      }
    }

    // CASE_MERGE(INPUT_REF(d), INPUT_REF(il), INPUT_REF(ir)) for ATOM/DISJUNCTION
    // outputs — direct case analysis when a disjunction and two implications sit
    // at input positions. Strict contract: CASE_MERGE throws unless the disjuncts
    // match the implication antecedents AND the two implications share a consequent.
    // Added Phase 4-A (OI-ECN-067) 2026-04-18.
    // OI-073-disj fix (2026-04-26): extended target output coverage from ATOM-only
    // to ATOM-or-DISJUNCTION. CASE_MERGE's execution semantics already return the
    // shared consequent verbatim (whatever its shape), so disjunction outputs are
    // produced correctly without runtime change. Candidate's recorded outputType
    // reflects targetOutputType so type-matching downstream remains accurate.
    if (
      this.allowsRuleLevelOp('CASE_MERGE')
      && (targetOutputType === 'ATOM' || targetOutputType === 'DISJUNCTION' || targetOutputType === 'ANY')
    ) {
      for (let d = 0; d < inputTypes.length; d++) {
        if (inputTypes[d] !== 'DISJUNCTION' && inputTypes[d] !== 'ANY') continue;
        for (let il = 0; il < inputTypes.length; il++) {
          if (il === d) continue;
          if (inputTypes[il] !== 'IMPLICATION' && inputTypes[il] !== 'ANY') continue;
          for (let ir = 0; ir < inputTypes.length; ir++) {
            if (ir === d || ir === il) continue;
            if (inputTypes[ir] !== 'IMPLICATION' && inputTypes[ir] !== 'ANY') continue;
            candidates.push(this.makeCandidate(
              {
                op: 'CASE_MERGE',
                disj: { op: 'INPUT_REF', index: d },
                implLeft: { op: 'INPUT_REF', index: il },
                implRight: { op: 'INPUT_REF', index: ir }
              },
              // For ANY target, default to ATOM (preserves prior behavior); for
              // explicit DISJUNCTION/ATOM target, use that type.
              2, inputTypes, targetOutputType === 'ANY' ? 'ATOM' : targetOutputType
            ));
          }
        }
      }
    }

    // IMPL_DISJ_ELIM(INPUT_REF(impl_i), INPUT_REF(neg_i)) for IMPLICATION outputs —
    // sound disjunction-elimination at the implication level. From `P→(X∨Y)` and
    // `¬Y` (or `¬X`), produce `P→X` (or `P→Y`). Added 2026-04-26 (OI-073-disj-comp).
    //
    // Strict contract: IMPL_DISJ_ELIM throws unless impl is `P→(X∨Y)` and neg is
    // `¬X` or `¬Y` matching one disjunct exactly. Output is `P→<other>`.
    //
    // Motivation: enables ECN to bridge across disjunctive consequents in
    // multi-step reasoning. Without this primitive, COMP cannot compose
    // (P→(X∨Y), Y→Z) because consequent X∨Y ≠ antecedent Y. With this primitive
    // available via enumeration, forward chain can derive P→X (when ¬Y available)
    // and then COMP/DET through normally.
    if (
      this.allowsRuleLevelOp('IMPL_DISJ_ELIM')
      && (targetOutputType === 'IMPLICATION' || targetOutputType === 'ANY')
    ) {
      for (let impl_i = 0; impl_i < inputTypes.length; impl_i++) {
        if (inputTypes[impl_i] !== 'IMPLICATION' && inputTypes[impl_i] !== 'ANY') continue;
        for (let neg_i = 0; neg_i < inputTypes.length; neg_i++) {
          if (neg_i === impl_i) continue;
          if (inputTypes[neg_i] !== 'NEGATION' && inputTypes[neg_i] !== 'ANY') continue;
          candidates.push(this.makeCandidate(
            {
              op: 'IMPL_DISJ_ELIM',
              impl: { op: 'INPUT_REF', index: impl_i },
              neg: { op: 'INPUT_REF', index: neg_i }
            },
            2, inputTypes, 'IMPLICATION'
          ));
        }
      }
    }
    
    // Generate programs at each depth level
    for (let depth = 1; depth <= maxDepth; depth++) {
      const depthCandidates = this.generateAtDepth(inputTypes, targetOutputType, depth);
      candidates.push(...depthCandidates);
    }
    
    return candidates;
  }
  
  /**
   * Generate all valid programs at exactly the given depth
   */
  private generateAtDepth(
    inputTypes: FormType[],
    targetOutputType: FormType,
    depth: number
  ): CandidateProgram[] {
    const candidates: CandidateProgram[] = [];
    
    if (depth === 1) {
      // Depth 1: Direct input references and single extractions
      candidates.push(...this.generateDepth1(inputTypes, targetOutputType));
    } else {
      // Depth 2+: Compositions
      candidates.push(...this.generateCompositions(inputTypes, targetOutputType, depth));
    }
    
    return candidates;
  }
  
  /**
   * Generate depth-1 programs (single operations)
   */
  private generateDepth1(
    inputTypes: FormType[],
    targetOutputType: FormType
  ): CandidateProgram[] {
    const candidates: CandidateProgram[] = [];
    
    // For each input, try direct extraction operations
    for (let i = 0; i < inputTypes.length; i++) {
      const inputType = inputTypes[i];
      
      // Direct reference (identity)
      if (this.typeMatches(inputType, targetOutputType)) {
        candidates.push(this.makeCandidate(
          { op: 'INPUT_REF', index: i },
          1, inputTypes, inputType
        ));
      }
      
      // Extraction from implication
      if (inputType === 'IMPLICATION') {
        // EXTRACT_CONSEQUENT: X→Y => Y (atom)
        if (this.typeMatches('ATOM', targetOutputType)) {
          candidates.push(this.makeCandidate(
            { op: 'EXTRACT_CONSEQUENT', from: { inputIndex: i } },
            1, inputTypes, 'ATOM'
          ));
        }
        // EXTRACT_ANTECEDENT: X→Y => X (atom)
        if (this.typeMatches('ATOM', targetOutputType)) {
          candidates.push(this.makeCandidate(
            { op: 'EXTRACT_ANTECEDENT', from: { inputIndex: i } },
            1, inputTypes, 'ATOM'
          ));
        }
      }
      
      // Extraction from disjunction
      if (inputType === 'DISJUNCTION') {
        if (this.typeMatches('ATOM', targetOutputType)) {
          candidates.push(this.makeCandidate(
            { op: 'EXTRACT_LEFT', from: { inputIndex: i } },
            1, inputTypes, 'ATOM'
          ));
          candidates.push(this.makeCandidate(
            { op: 'EXTRACT_RIGHT', from: { inputIndex: i } },
            1, inputTypes, 'ATOM'
          ));
        }
      }

      // Extraction from conjunction — GA-1 minimal extension 2026-04-27 (F3 OI-022).
      // Mirrors the DISJUNCTION block above. The interpreter cases for
      // EXTRACT_LEFT/RIGHT (lines 526-542) already handle both ∨ and ∧ — only
      // the enumerator was missing this block, so previously CONJ_ELIM gaps
      // produced 0 working programs and fell through to template synthesis
      // (Generic_X), which then failed verification. With this block,
      // EXTRACT_LEFT/RIGHT(INPUT[i]) candidates are generated for CONJUNCTION
      // inputs — one of them will return the matching conjunct that equals
      // the target, and the candidate will pass enumeration's "did it produce
      // the goal?" check. Classification as CONJ_ELIM happens downstream in
      // targetedMutator's `inferTransformationType`.
      if (inputType === 'CONJUNCTION') {
        if (this.typeMatches('ATOM', targetOutputType)) {
          candidates.push(this.makeCandidate(
            { op: 'EXTRACT_LEFT', from: { inputIndex: i } },
            1, inputTypes, 'ATOM'
          ));
          candidates.push(this.makeCandidate(
            { op: 'EXTRACT_RIGHT', from: { inputIndex: i } },
            1, inputTypes, 'ATOM'
          ));
        }
      }

      // Extraction from negation
      if (inputType === 'NEGATION') {
        if (this.typeMatches('ATOM', targetOutputType)) {
          candidates.push(this.makeCandidate(
            { op: 'EXTRACT_INNER', from: { inputIndex: i } },
            1, inputTypes, 'ATOM'
          ));
        }
      }
    }
    
    return candidates;
  }
  
  /**
   * Generate depth-2+ programs (compositions)
   */
  private generateCompositions(
    inputTypes: FormType[],
    targetOutputType: FormType,
    depth: number
  ): CandidateProgram[] {
    const candidates: CandidateProgram[] = [];
    
    // Get sub-expressions from depth-1
    const subExprs = this.generateDepth1(inputTypes, 'ANY');
    
    // NEGATE: wrap any expression in negation
    if (targetOutputType === 'NEGATION' || targetOutputType === 'ANY') {
      for (const sub of subExprs) {
        if (sub.outputType === 'ATOM') {
          candidates.push(this.makeCandidate(
            { op: 'NEGATE', target: sub.expr },
            depth, inputTypes, 'NEGATION'
          ));
        }
      }
    }
    
    // BUILD_IMPLICATION: combine two atoms into implication
    if (targetOutputType === 'IMPLICATION' || targetOutputType === 'ANY') {
      const atomExprs = subExprs.filter(s => s.outputType === 'ATOM');
      for (const left of atomExprs) {
        for (const right of atomExprs) {
          if (left.id !== right.id) {
            candidates.push(this.makeCandidate(
              { op: 'BUILD_IMPLICATION', left: left.expr, right: right.expr },
              depth, inputTypes, 'IMPLICATION'
            ));
          }
        }
      }
    }

    // BUILD_DISJUNCTION: combine two atoms into disjunction
    // OI-073-disj fix (2026-04-26): mirror BUILD_IMPLICATION so disjunctive-output
    // gaps have an enumerable program shape. Without this, the synthesizer cannot
    // construct candidates that produce disjunctive outputs.
    if (targetOutputType === 'DISJUNCTION' || targetOutputType === 'ANY') {
      const atomExprs = subExprs.filter(s => s.outputType === 'ATOM');
      for (const left of atomExprs) {
        for (const right of atomExprs) {
          if (left.id !== right.id) {
            candidates.push(this.makeCandidate(
              { op: 'BUILD_DISJUNCTION', left: left.expr, right: right.expr },
              depth, inputTypes, 'DISJUNCTION'
            ));
          }
        }
      }
    }

    // BUILD_CONJUNCTION: combine two atoms into conjunction.
    // F4 / GA-1 minimal extension (2026-04-27): mirror BUILD_IMPLICATION +
    // BUILD_DISJUNCTION so conjunctive-output gaps (CONJ_INTRO) have an
    // enumerable program shape. Pre-fix: BUILD_CONJUNCTION existed in
    // PrimitiveOp + interpreter + programToString + getUsedInputs, but the
    // enumerator never generated it as a candidate, so synthesizeViaEnumeration
    // returned 0 working programs even when checkConjIntroGap correctly
    // classified the gap as CONJ_INTRO with outputType='CONJUNCTION'. Same
    // shape as the F3 CONJ_ELIM closure where EXTRACT_LEFT/RIGHT had
    // interpreter support for ∧ but the enumerator only generated them for
    // DISJUNCTION inputs.
    if (targetOutputType === 'CONJUNCTION' || targetOutputType === 'ANY') {
      const atomExprs = subExprs.filter(s => s.outputType === 'ATOM');
      for (const left of atomExprs) {
        for (const right of atomExprs) {
          if (left.id !== right.id) {
            candidates.push(this.makeCandidate(
              { op: 'BUILD_CONJUNCTION', left: left.expr, right: right.expr },
              depth, inputTypes, 'CONJUNCTION'
            ));
          }
        }
      }
    }

    // NOTE: No pattern-specific shortcuts here!
    // All compositions are generic: NEGATE(any-atom), BUILD_IMPL(atom, atom),
    // BUILD_DISJ(atom, atom), BUILD_CONJ(atom, atom). The enumerator doesn't
    // know about DETACHMENT/INVERSION/COMPOSITION/ELIMINATION/CASE_ANALYSIS/
    // CONJ_ELIM/CONJ_INTRO shapes. Programs must be discovered through
    // genuine search + verification.
    
    return candidates;
  }
  
  /**
   * Check if two types match (ANY matches anything)
   */
  private typeMatches(actual: FormType, expected: FormType): boolean {
    if (expected === 'ANY' || actual === 'ANY') return true;
    return actual === expected;
  }
  
  /**
   * Create a candidate program object
   */
  private makeCandidate(
    expr: ProgramExpr,
    depth: number,
    inputTypes: FormType[],
    outputType: FormType
  ): CandidateProgram {
    return {
      id: `prog_${++this.programCounter}`,
      expr,
      depth,
      inputTypes,
      outputType
    };
  }
}

// =============================================================================
// PROGRAM INTERPRETER
// =============================================================================

/**
 * Bindings map from pattern variables to concrete formulas.
 * E.g., after unifying [P, P→Q] with pattern [X, X→Y], we get { X: "P", Y: "Q" }
 */
export type Bindings = Map<string, string>;

/**
 * VV.91 (G3a spike): serialize a (post-instantiation, Stage-1 quantifier-free)
 * FOL formula into the SAME string format the ProgramInterpreter's BUILD_* ops
 * emit (wrapIfCompound on operands) — NOT serializeFormula's always-parenthesized
 * canonical form. This keeps INSTANTIATE_UNIVERSAL output byte-compatible with
 * the propositional forward chain, so instantiated facts with COMPOUND
 * subformulas (e.g. (P(a)∧Q(a))→R(a)) chain with CONJ_INTRO/DETACHMENT during
 * technique reuse. (serializeFormula emits `(P(a)∧Q(a))` while BUILD_CONJUNCTION
 * emits `(P(a))∧(Q(a))` — the mismatch broke multi-step reuse on compounds.)
 */
function folTermToInterpreterString(t: FOLTerm): string {
  // Stage-4 FOL: function terms serialize as `f(args)`; vars/consts as their name.
  if (t.kind === 'function') return `${t.name}(${t.args.map(folTermToInterpreterString).join(',')})`;
  return t.name;
}

function folFormulaToInterpreterString(f: FOLFormula): string {
  switch (f.kind) {
    case 'falsum': return '⊥';
    case 'atom': return f.name;
    case 'predicate': return `${f.name}(${f.terms.map(folTermToInterpreterString).join(',')})`;
    case 'equality': return `${folTermToInterpreterString(f.left)}=${folTermToInterpreterString(f.right)}`;
    case 'negation': return `¬${wrapIfCompound(folFormulaToInterpreterString(f.body))}`;
    case 'implication':
      return `${wrapIfCompound(folFormulaToInterpreterString(f.antecedent))}→${wrapIfCompound(folFormulaToInterpreterString(f.consequent))}`;
    case 'disjunction':
      return `${wrapIfCompound(folFormulaToInterpreterString(f.left))}∨${wrapIfCompound(folFormulaToInterpreterString(f.right))}`;
    case 'conjunction':
      return `${wrapIfCompound(folFormulaToInterpreterString(f.left))}∧${wrapIfCompound(folFormulaToInterpreterString(f.right))}`;
    case 'forall':
      return `∀${f.variable}(${folFormulaToInterpreterString(f.body)})`;
    case 'exists':
      return `∃${f.variable}(${folFormulaToInterpreterString(f.body)})`;
  }
}

export class ProgramInterpreter {
  /**
   * Scoped proof context for G3b assumption-discharge ops (Wheel 1).
   * Null for all propositional/FOL-instantiation execution (byte-identical
   * path). Set transiently during execute() when a context is supplied, and
   * cleared in finally so it never leaks across calls.
   */
  private _proofContext: ProofContext | null = null;

  /**
   * Execute a program on concrete inputs to produce an output.
   * Returns null if the program cannot be executed (type mismatch, etc.)
   *
   * @param program The program to execute
   * @param inputs The concrete input formulas
   * @param bindings Optional variable bindings from unification (for VAR ops)
   * @param proofContext Optional scoped proof context for G3b discharge ops
   *        (Wheel 1). Omitted for all propositional/FOL execution — discharge
   *        ops THROW without it, so the byte-identical path is preserved.
   */
  execute(program: ProgramExpr, inputs: string[], bindings?: Bindings, proofContext?: ProofContext): string | null {
    this._proofContext = proofContext ?? null;
    try {
      return this.evalExpr(program, inputs, bindings || new Map());
    } catch (e) {
      if (e instanceof ProgramInapplicableError) return null;
      throw e;
    } finally {
      this._proofContext = null;
    }
  }
  
  private evalExpr(expr: ProgramExpr, inputs: string[], bindings: Bindings): string {
    switch (expr.op) {
      case 'INPUT_REF':
        if (inputs[expr.index] === undefined) {
          throw new ProgramInapplicableError(`INPUT_REF[${expr.index}] is out of bounds for ${inputs.length} inputs`);
        }
        return inputs[expr.index];
      
      // VAR: Read from bindings context (the key primitive for semantic joins)
      case 'VAR': {
        const value = bindings.get(expr.name);
        if (!value) throw new ProgramInapplicableError(`Unbound variable: ${expr.name}`);
        return value;
      }
        
      case 'EXTRACT_CONSEQUENT': {
        // Theme A consolidation, QA-001 (2026-04-29). Pre-fix the regex
        // `^(.+?)→(.+)$` matched the LEFTMOST `→` regardless of paren
        // depth, returning truncated garbage on `(A→B)→C` (returned `B)→C`
        // as consequent instead of `C`). Same bug class as EXTRACT_LEFT/RIGHT
        // closed by f9cb273. Uses paren-aware `findTopLevelImplicationSplit`.
        const imp = inputs[expr.from.inputIndex];
        if (imp === undefined) {
          throw new ProgramInapplicableError(`EXTRACT_CONSEQUENT input ${expr.from.inputIndex} is missing`);
        }
        const split = findTopLevelImplicationSplit(imp);
        if (!split) throw new ProgramInapplicableError('Not an implication');
        return split.cons;
      }

      case 'EXTRACT_ANTECEDENT': {
        // Theme A consolidation, QA-001 (2026-04-29). See EXTRACT_CONSEQUENT
        // comment above. Uses paren-aware `findTopLevelImplicationSplit`.
        const imp = inputs[expr.from.inputIndex];
        if (imp === undefined) {
          throw new ProgramInapplicableError(`EXTRACT_ANTECEDENT input ${expr.from.inputIndex} is missing`);
        }
        const split = findTopLevelImplicationSplit(imp);
        if (!split) throw new ProgramInapplicableError('Not an implication');
        return split.ant;
      }
      
      case 'EXTRACT_LEFT': {
        // Paren-aware top-level split — required for nested binary structures
        // (Class F FA1 fix, 2026-04-28). Pre-fix the regex `^(.+?)∧(.+)$`
        // matched the INNERMOST ∧ (non-greedy, paren-unaware), returning
        // truncated garbage on `((((A∧M)∧X)∧H)∧B)∧J` (returned `((((A`
        // instead of the proper top-level left conjunct). Mirrors the
        // paren-depth scan in `inferFormType` (line 867+).
        const form = inputs[expr.from.inputIndex];
        if (form === undefined) {
          throw new ProgramInapplicableError(`EXTRACT_LEFT input ${expr.from.inputIndex} is missing`);
        }
        const split = findTopLevelBinarySplit(form);
        if (!split) throw new ProgramInapplicableError('Not a binary connective');
        return split.left;
      }

      case 'EXTRACT_RIGHT': {
        // Paren-aware top-level split (see EXTRACT_LEFT comment above).
        const form = inputs[expr.from.inputIndex];
        if (form === undefined) {
          throw new ProgramInapplicableError(`EXTRACT_RIGHT input ${expr.from.inputIndex} is missing`);
        }
        const split = findTopLevelBinarySplit(form);
        if (!split) throw new ProgramInapplicableError('Not a binary connective');
        return split.right;
      }
      
      case 'EXTRACT_INNER': {
        const neg = inputs[expr.from.inputIndex];
        if (neg === undefined) {
          throw new ProgramInapplicableError(`EXTRACT_INNER input ${expr.from.inputIndex} is missing`);
        }
        if (!neg.startsWith('¬')) throw new ProgramInapplicableError('Not a negation');
        return neg.slice(1).trim();
      }
      
      case 'NEGATE': {
        const inner = this.evalExpr(expr.target, inputs, bindings);
        return `¬${wrapIfCompound(inner)}`;
      }

      case 'BUILD_IMPLICATION': {
        const left = this.evalExpr(expr.left, inputs, bindings);
        const right = this.evalExpr(expr.right, inputs, bindings);
        return `${wrapIfCompound(left)}→${wrapIfCompound(right)}`;
      }

      case 'BUILD_DISJUNCTION': {
        const left = this.evalExpr(expr.left, inputs, bindings);
        const right = this.evalExpr(expr.right, inputs, bindings);
        return `${wrapIfCompound(left)}∨${wrapIfCompound(right)}`;
      }

      case 'BUILD_CONJUNCTION': {
        const left = this.evalExpr(expr.left, inputs, bindings);
        const right = this.evalExpr(expr.right, inputs, bindings);
        return `${wrapIfCompound(left)}∧${wrapIfCompound(right)}`;
      }

      case 'CONTRADICT': {
        // ANTI-SMUGGLING INVARIANT (see PrimitiveOp definition for full wording):
        // CONTRADICT recognizes ONLY strict unit-literal complementarity.
        // left and right must be structurally X and ¬X (in either order, modulo
        // whitespace). No clause inspection, no transitive reasoning.
        const left = this.evalExpr(expr.left, inputs, bindings).trim();
        const right = this.evalExpr(expr.right, inputs, bindings).trim();
        const isLeftNegOfRight = left === `¬${right}`;
        const isRightNegOfLeft = right === `¬${left}`;
        if (isLeftNegOfRight || isRightNegOfLeft) {
          return '⊥';
        }
        throw new ProgramInapplicableError(`CONTRADICT: inputs not complementary unit literals (got "${left}", "${right}")`);
      }

      case 'CASE_MERGE': {
        // ANTI-SMUGGLING INVARIANT (see PrimitiveOp definition for full wording):
        // CASE_MERGE recognizes ONLY strict three-input case analysis.
        // disj must be X∨Y, implLeft must be X→Z, implRight must be Y→Z (in
        // either order of the two implications), where the two implications
        // share the same consequent and the disjuncts match the antecedents.
        //
        // Theme A consolidation, QA-002 (2026-04-29). Pre-fix the three regex
        // splits were paren-unaware non-greedy and would mis-split compound
        // disjuncts/antecedents. Now uses `findTopLevelBinarySplit` (with
        // op-check `∨`) for the disjunction and `findTopLevelImplicationSplit`
        // for the two implications. Anti-smuggling invariants preserved.
        const disj = this.evalExpr(expr.disj, inputs, bindings).trim();
        const implL = this.evalExpr(expr.implLeft, inputs, bindings).trim();
        const implR = this.evalExpr(expr.implRight, inputs, bindings).trim();

        const disjSplit = findTopLevelBinarySplit(disj);
        const lSplit = findTopLevelImplicationSplit(implL);
        const rSplit = findTopLevelImplicationSplit(implR);
        if (!disjSplit || disjSplit.op !== '∨' || !lSplit || !rSplit) {
          throw new ProgramInapplicableError(`CASE_MERGE: expected [X∨Y, X→Z, Y→Z] (got "${disj}", "${implL}", "${implR}")`);
        }
        const dLeft = disjSplit.left;
        const dRight = disjSplit.right;
        const lAnte = lSplit.ant;
        const lCons = lSplit.cons;
        const rAnte = rSplit.ant;
        const rCons = rSplit.cons;

        if (lCons !== rCons) {
          throw new ProgramInapplicableError(`CASE_MERGE: implications have different consequents ("${lCons}" vs "${rCons}")`);
        }
        // Antecedents must be exactly the disjuncts, in either pairing.
        const pairingA = (lAnte === dLeft && rAnte === dRight);
        const pairingB = (lAnte === dRight && rAnte === dLeft);
        if (!pairingA && !pairingB) {
          throw new ProgramInapplicableError(`CASE_MERGE: disjuncts {${dLeft}, ${dRight}} do not match implication antecedents {${lAnte}, ${rAnte}}`);
        }
        return lCons;
      }

      case 'IMPL_DISJ_ELIM': {
        // ANTI-SMUGGLING INVARIANT (see PrimitiveOp definition for full wording):
        // IMPL_DISJ_ELIM recognizes ONLY the strict two-input shape:
        // impl must be `P→(X∨Y)`, neg must be `¬X` or `¬Y` matching one disjunct
        // exactly. Output is `P→<other-disjunct>`. No search, no chaining, no
        // un-justified decomposition.
        //
        // Theme A consolidation, QA-003 (2026-04-29). Pre-fix the implication
        // and consequent-disjunction splits were paren-unaware and would
        // mis-split standard input `P→(X∨Y), ¬X` (cons split returned
        // left=`(X`, right=`Y)`, both paren-mismatched, so the negAtom check
        // never matched). Now uses `findTopLevelImplicationSplit` for the
        // implication and `findTopLevelBinarySplit` (with op-check `∨`) for
        // the consequent disjunction. Negation strip is fine since the
        // invariant requires `¬<atom>` (paren wrap on inner only matters for
        // compound negations, which the invariant rejects via the disjunct
        // exact-match check).
        const impl = this.evalExpr(expr.impl, inputs, bindings).trim();
        const neg = this.evalExpr(expr.neg, inputs, bindings).trim();

        const implSplit = findTopLevelImplicationSplit(impl);
        if (!implSplit) {
          throw new ProgramInapplicableError(`IMPL_DISJ_ELIM: first input must be implication (got "${impl}")`);
        }
        const ante = implSplit.ant;
        const cons = implSplit.cons;

        const consDisjSplit = findTopLevelBinarySplit(cons);
        if (!consDisjSplit || consDisjSplit.op !== '∨') {
          throw new ProgramInapplicableError(`IMPL_DISJ_ELIM: implication consequent must be disjunction (got "${cons}")`);
        }
        const dLeft = consDisjSplit.left;
        const dRight = consDisjSplit.right;

        const negMatch = neg.match(/^¬(.+)$/);
        if (!negMatch) {
          throw new ProgramInapplicableError(`IMPL_DISJ_ELIM: second input must be negation (got "${neg}")`);
        }
        const negAtom = negMatch[1].trim();

        // ¬negAtom must equal exactly one of the disjuncts; output is implication
        // from antecedent to the OTHER disjunct.
        if (negAtom === dRight) return `${ante}→${dLeft}`;
        if (negAtom === dLeft) return `${ante}→${dRight}`;
        throw new ProgramInapplicableError(`IMPL_DISJ_ELIM: negated atom "${negAtom}" does not match either disjunct {${dLeft}, ${dRight}}`);
      }

      case 'INSTANTIATE_UNIVERSAL': {
        // ANTI-SMUGGLING INVARIANT (see PrimitiveOp definition for full
        // wording): exactly ONE capture-avoiding substitution of a witness
        // constant for the bound variable of a top-level ∀ formula. No
        // enumeration, no search, no assumption introduction/discharge, no
        // fresh-constant synthesis. Reuses the VV.57 FOL substitution.
        const forallStr = inputs[expr.forall.inputIndex];
        const witnessStr = inputs[expr.witness.inputIndex];
        if (forallStr === undefined || witnessStr === undefined) {
          throw new ProgramInapplicableError('INSTANTIATE_UNIVERSAL: missing input');
        }
        // The ∀ source must parse to a top-level universal (FORALL-gated).
        const forallForm = parseFOLFormula(forallStr.trim());
        if (forallForm === null || forallForm.kind !== 'forall') {
          throw new ProgramInapplicableError(`INSTANTIATE_UNIVERSAL: first input is not ∀ (got "${forallStr}")`);
        }
        // Witness constant: prefer a ground constant from the witness fact
        // (e.g. `a` from `P(a)`); fall back to a bare constant token. The
        // witness must already exist in the problem — no synthesis.
        let witnessConst: string | null = null;
        const witnessForm = parseFOLFormula(witnessStr.trim());
        if (witnessForm !== null) {
          const consts = [...freeConstants(witnessForm)];
          if (consts.length > 0) witnessConst = consts[0];
        }
        if (witnessConst === null) {
          const bare = witnessStr.trim();
          if (/^[A-Za-z][A-Za-z0-9_]*$/.test(bare)) witnessConst = bare;
        }
        if (witnessConst === null) {
          throw new ProgramInapplicableError(`INSTANTIATE_UNIVERSAL: no witness constant in "${witnessStr}"`);
        }
        // Substitute on the BODY (discharge the binder) and serialize back to
        // the canonical string — the same form the FOL hook produces via
        // enumerateUniversalInstantiations.
        const instantiated = substituteTerm(
          forallForm.body,
          forallForm.variable,
          { kind: 'constant', name: witnessConst },
        );
        // Emit in the interpreter's own BUILD_* format (wrapIfCompound), NOT
        // serializeFormula's canonical form, so the result chains with the
        // propositional forward chain during technique reuse.
        return folFormulaToInterpreterString(instantiated);
      }

      // ───────────────────────────────────────────────────────────────────
      // G3b assumption-discharge ops (Wheel 1, 2026-06-13). These REQUIRE a
      // scoped ProofContext; without one they throw (never silently wrong),
      // which is exactly why propositional execution — which never supplies a
      // context — is byte-identical. The context performs the bounded,
      // Z3-gated sub-derivation under the assumption.
      // ───────────────────────────────────────────────────────────────────
      case 'GOAL_REF': {
        if (this._proofContext === null) {
          throw new ProgramInapplicableError('GOAL_REF requires a scoped proof context (G3b)');
        }
        return this._proofContext.goal;
      }

      case 'ASSUME': {
        // ASSUME is a scope-opener; standalone it has no fact value. It is a
        // structural marker that pairs with a DISCHARGE_* op. Executing it on
        // its own is meaningless, so it returns the assumed formula string for
        // round-trip/trace purposes only — the actual scoping is the context's
        // job inside the discharge. (No context needed to render the formula.)
        return this.evalExpr(expr.formula, inputs, bindings);
      }

      case 'DISCHARGE_REDUCTIO': {
        // [¬goal] ⊢ ⊥  ⟹  goal. The context assumes ¬goal, runs a bounded
        // sub-derivation seeking a contradiction, Z3-gates, and returns `goal`
        // on a sound discharge.
        if (this._proofContext === null) {
          throw new ProgramInapplicableError('DISCHARGE_REDUCTIO requires a scoped proof context (G3b)');
        }
        const goal = this.evalExpr(expr.goal, inputs, bindings);
        const out = this._proofContext.dischargeReductio(goal);
        if (out === null) {
          throw new ProgramInapplicableError(`DISCHARGE_REDUCTIO: reductio of "${goal}" did not discharge`);
        }
        return out;
      }

      case 'DISCHARGE_IMPLICATION': {
        // [antecedent] ⊢ consequent  ⟹  antecedent→consequent. The context
        // assumes the antecedent, runs a bounded sub-derivation seeking the
        // consequent, Z3-gates, and returns the implication on a sound discharge.
        if (this._proofContext === null) {
          throw new ProgramInapplicableError('DISCHARGE_IMPLICATION requires a scoped proof context (G3b)');
        }
        const antecedent = this.evalExpr(expr.antecedent, inputs, bindings);
        const consequent = this.evalExpr(expr.consequent, inputs, bindings);
        const out = this._proofContext.dischargeImplication(antecedent, consequent);
        if (out === null) {
          throw new ProgramInapplicableError(`DISCHARGE_IMPLICATION: [${antecedent}] ⊢ ${consequent} did not discharge`);
        }
        return out;
      }

      case 'GENERALIZE_EXISTENTIAL':
        // Stage-4 FOL: a proof-structure marker. Discharge is performed by the
        // discovery-loop hook `attemptFolExistential` (Skolemize ∃-premises →
        // ground sub-derivation → existential generalization, Z3-gated). Like
        // DISCHARGE_REDUCTIO, it is not executable in the forward chain.
        throw new ProgramInapplicableError('GENERALIZE_EXISTENTIAL requires the existential discharge hook (Stage-4 FOL)');

      default:
        throw new InvalidProgramError(`Unknown op: ${(expr as any).op}`);
    }
  }
  
  /**
   * Convert a program to human-readable string
   */
  programToString(expr: ProgramExpr): string {
    switch (expr.op) {
      case 'INPUT_REF':
        return `INPUT[${expr.index}]`;
      case 'VAR':
        return `VAR(${expr.name})`;
      case 'EXTRACT_CONSEQUENT':
        return `CONSEQUENT(INPUT[${expr.from.inputIndex}])`;
      case 'EXTRACT_ANTECEDENT':
        return `ANTECEDENT(INPUT[${expr.from.inputIndex}])`;
      case 'EXTRACT_LEFT':
        return `LEFT(INPUT[${expr.from.inputIndex}])`;
      case 'EXTRACT_RIGHT':
        return `RIGHT(INPUT[${expr.from.inputIndex}])`;
      case 'EXTRACT_INNER':
        return `INNER(INPUT[${expr.from.inputIndex}])`;
      case 'NEGATE':
        return `NEGATE(${this.programToString(expr.target)})`;
      case 'BUILD_IMPLICATION':
        return `IMPL(${this.programToString(expr.left)}, ${this.programToString(expr.right)})`;
      case 'BUILD_DISJUNCTION':
        return `DISJ(${this.programToString(expr.left)}, ${this.programToString(expr.right)})`;
      case 'BUILD_CONJUNCTION':
        return `CONJ(${this.programToString(expr.left)}, ${this.programToString(expr.right)})`;
      case 'CONTRADICT':
        return `CONTRADICT(${this.programToString(expr.left)}, ${this.programToString(expr.right)})`;
      case 'CASE_MERGE':
        return `CASE_MERGE(${this.programToString(expr.disj)}, ${this.programToString(expr.implLeft)}, ${this.programToString(expr.implRight)})`;
      case 'IMPL_DISJ_ELIM':
        return `IMPL_DISJ_ELIM(${this.programToString(expr.impl)}, ${this.programToString(expr.neg)})`;
      case 'INSTANTIATE_UNIVERSAL':
        return `INSTANTIATE_UNIVERSAL(INPUT[${expr.forall.inputIndex}], INPUT[${expr.witness.inputIndex}])`;
      case 'GOAL_REF':
        return `GOAL`;
      case 'ASSUME':
        return `ASSUME(${this.programToString(expr.formula)})`;
      case 'DISCHARGE_REDUCTIO':
        return `DISCHARGE_REDUCTIO(${this.programToString(expr.goal)})`;
      case 'DISCHARGE_IMPLICATION':
        return `DISCHARGE_IMPLICATION(${this.programToString(expr.antecedent)}, ${this.programToString(expr.consequent)})`;
      case 'GENERALIZE_EXISTENTIAL':
        return `GENERALIZE_EXISTENTIAL(${this.programToString(expr.goal)})`;
      default:
        return `UNKNOWN`;
    }
  }
}

// =============================================================================
// PROGRAM ANALYSIS
// =============================================================================

/**
 * Compute which input indices a program directly uses (INPUT_REF and EXTRACT_* ops).
 * Note: VAR ops don't directly use inputs - they read from bindings.
 */
export function getUsedInputs(expr: ProgramExpr): Set<number> {
  const used = new Set<number>();
  
  function walk(e: ProgramExpr) {
    switch (e.op) {
      case 'INPUT_REF':
        used.add(e.index);
        break;
      case 'VAR':
        // VAR reads from bindings, not direct inputs
        // The inputs are used implicitly during unification
        break;
      case 'EXTRACT_CONSEQUENT':
      case 'EXTRACT_ANTECEDENT':
      case 'EXTRACT_LEFT':
      case 'EXTRACT_RIGHT':
      case 'EXTRACT_INNER':
        used.add(e.from.inputIndex);
        break;
      case 'NEGATE':
        walk(e.target);
        break;
      case 'BUILD_IMPLICATION':
      case 'BUILD_DISJUNCTION':
      case 'BUILD_CONJUNCTION':
      case 'CONTRADICT':
        walk(e.left);
        walk(e.right);
        break;
      case 'CASE_MERGE':
        walk(e.disj);
        walk(e.implLeft);
        walk(e.implRight);
        break;
      case 'IMPL_DISJ_ELIM':
        walk(e.impl);
        walk(e.neg);
        break;
      case 'INSTANTIATE_UNIVERSAL':
        // forall + witness are InputRefs (not sub-programs).
        used.add(e.forall.inputIndex);
        used.add(e.witness.inputIndex);
        break;
      // G3b assumption-discharge ops (Wheel 1). GOAL_REF uses no input.
      case 'GOAL_REF':
        break;
      case 'ASSUME':
        walk(e.formula);
        break;
      case 'DISCHARGE_REDUCTIO':
        walk(e.goal);
        break;
      case 'DISCHARGE_IMPLICATION':
        walk(e.antecedent);
        walk(e.consequent);
        break;
      case 'GENERALIZE_EXISTENTIAL':
        walk(e.goal);
        break;
    }
  }

  walk(expr);
  return used;
}

/**
 * Compute which variable names a program uses (VAR ops).
 */
export function getUsedVariables(expr: ProgramExpr): Set<string> {
  const used = new Set<string>();

  function walk(e: ProgramExpr) {
    switch (e.op) {
      case 'VAR':
        used.add(e.name);
        break;
      case 'NEGATE':
        walk(e.target);
        break;
      case 'BUILD_IMPLICATION':
      case 'BUILD_DISJUNCTION':
      case 'BUILD_CONJUNCTION':
      case 'CONTRADICT':
        walk(e.left);
        walk(e.right);
        break;
      case 'CASE_MERGE':
        walk(e.disj);
        walk(e.implLeft);
        walk(e.implRight);
        break;
      case 'IMPL_DISJ_ELIM':
        walk(e.impl);
        walk(e.neg);
        break;
      // INPUT_REF and EXTRACT_* don't use variables
    }
  }

  walk(expr);
  return used;
}

/**
 * Check if a program uses VAR ops (binding-based execution)
 */
export function usesBindings(expr: ProgramExpr): boolean {
  return getUsedVariables(expr).size > 0;
}

/**
 * True iff the program's top-level op is a G3b assumption-discharge
 * proof-structure op (Wheel 1). Such programs REQUIRE a scoped ProofContext to
 * execute and are NOT fact-pair transformers — the normal forward chain must
 * SKIP them (it never supplies a context), so this guard keeps propositional
 * reasoning byte-identical. Reuse of these techniques happens via the discovery
 * loop's dedicated assumption-discharge branch, not the forward chain.
 */
export function isProofStructureProgram(expr: ProgramExpr): boolean {
  return expr.op === 'GOAL_REF'
    || expr.op === 'ASSUME'
    || expr.op === 'DISCHARGE_REDUCTIO'
    || expr.op === 'DISCHARGE_IMPLICATION'
    || expr.op === 'GENERALIZE_EXISTENTIAL';
}

// =============================================================================
// EXPORTS
// =============================================================================

export const enumerator = new ProgramEnumerator();
export const interpreter = new ProgramInterpreter();

/**
 * Infer the type of a formula string.
 *
 * Precedence: ¬ binds tighter than ∨/∧/→. So `¬P∨Q` is a DISJUNCTION
 * (left=¬P, right=Q), NOT a NEGATION. To classify correctly, we scan for
 * a top-level binary operator (outside any parentheses) first; only if
 * none exists do we check for a leading ¬. Fixed 2026-04-18 (slice 2a,
 * OI-ECN-066) — pre-existing bug exposed by L5 Resolution curriculum.
 */
/**
 * QA-032 fix helper: wrap a formula in parentheses iff it is compound
 * (anything other than a single atom). Used by NEGATE / BUILD_IMPLICATION /
 * BUILD_DISJUNCTION / BUILD_CONJUNCTION to preserve structural meaning of
 * compound operands. Without this, `BUILD_DISJ(A∧B, C)` produced raw
 * `A∧B∨C` (parses as `A∧(B∨C)`, wrong meaning) instead of `(A∧B)∨C`.
 *
 * Per QA_FINDINGS_LOG.md QA-032 (HIGH, INVESTIGATE_NOW) and Theme B
 * recommendation. Atoms are passed through unchanged so existing atom-only
 * outputs (DETACHMENT, INVERSION, ELIMINATION, etc.) keep their string form.
 */
export function wrapIfCompound(formula: string): string {
  if (inferFormType(formula) === 'ATOM') return formula;
  // Idempotence: if formula is already wrapped in matched outer parens, don't double-wrap.
  const f = formula.trim();
  if (f.length >= 2 && f[0] === '(' && f[f.length - 1] === ')') {
    let depth = 0;
    let outerWraps = true;
    for (let i = 0; i < f.length - 1; i++) {
      if (f[i] === '(') depth++;
      else if (f[i] === ')') depth--;
      if (depth === 0) { outerWraps = false; break; }
    }
    if (outerWraps) return f;
  }
  return `(${f})`;
}

/**
 * Paren-aware split of a binary connective formula at its TOP-LEVEL operator.
 *
 * Returns the left and right operand strings (with outer parens intact on
 * each side, which is correct: an extracted compound subformula needs to
 * remain self-contained for downstream parsing). Returns null if the
 * formula has no top-level ∨ or ∧ operator.
 *
 * Mirrors `inferFormType`'s paren-aware scanning (lines below) so EXTRACT_LEFT
 * and EXTRACT_RIGHT correctly handle nested binary structures like
 * `((((A∧M)∧X)∧H)∧B)∧J`. Pre-fix the regex `^(.+?)∧(.+)$` matched the
 * INNERMOST ∧ (non-greedy, paren-unaware), returning truncated substrings
 * like `((((A` for the left side.
 *
 * Precedence preserved from the pre-fix regex: ∨ checked before ∧, so a
 * formula with both at top level returns the ∨-split first. This matches
 * pre-fix behavior on flat inputs (which were the only inputs the buggy
 * regex could correctly handle).
 *
 * Class F FA1 fix, 2026-04-28 (restored to MLE+Gap24 lineage 2026-04-29
 * per directive — was collateral-dropped from clean-truth-baseline-v2
 * cherry-pick scope). Used by EXTRACT_LEFT, EXTRACT_RIGHT, and
 * unifyPattern's CONJUNCTION case.
 */
/**
 * Paren-aware split of an IMPLICATION formula at its TOP-LEVEL `→` operator.
 *
 * Returns `{ ant, cons }` (antecedent and consequent strings, with outer
 * parens stripped from the formula and trimmed children returned). Returns
 * null if the formula has no top-level `→`. Mirrors the structure of
 * `findTopLevelBinarySplit` but for the `→` operator only.
 *
 * Theme A consolidation, 2026-04-29 (QA-001 / QA-003 / QA-004 IMPL site):
 * pre-fix the regex `^(.+?)→(.+)$` matched the LEFTMOST `→` regardless of
 * paren depth, returning truncated/garbage substrings on nested IMPL like
 * `(A→B)→C` (returning ant=`(A`, cons=`B)→C`). Post-fix scans for `→` at
 * paren depth 0 only, mirroring the precedence-aware paren-depth scan in
 * `inferFormType`.
 *
 * Note on right-associativity: `→` is right-associative, so `A→B→C` should
 * parse as `A→(B→C)`. The leftmost top-level `→` IS the correct split
 * point — splits into ant=`A` and cons=`B→C`. Re-applying the helper to
 * `B→C` then splits into ant=`B`, cons=`C`. Consistent with right-assoc.
 *
 * Used by EXTRACT_CONSEQUENT, EXTRACT_ANTECEDENT, CASE_MERGE (the two
 * implication operands), IMPL_DISJ_ELIM (the implication and the inner
 * disjunction extraction is via `findTopLevelBinarySplit` with op-check),
 * and unifyPattern's IMPLICATION case.
 */
export function findTopLevelImplicationSplit(formula: string): { ant: string; cons: string } | null {
  let f = formula.trim();

  // Strip redundant outer parens (mirrors inferFormType + findTopLevelBinarySplit)
  while (f.length >= 2 && f[0] === '(' && f[f.length - 1] === ')') {
    let d = 0;
    let outerWraps = true;
    for (let i = 0; i < f.length - 1; i++) {
      if (f[i] === '(') d++;
      else if (f[i] === ')') d--;
      if (d === 0) { outerWraps = false; break; }
    }
    if (!outerWraps) break;
    f = f.slice(1, -1).trim();
  }

  // Scan for top-level `→` at paren depth 0
  let depth = 0;
  for (let i = 0; i < f.length; i++) {
    const ch = f[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && ch === '→') {
      return { ant: f.slice(0, i).trim(), cons: f.slice(i + 1).trim() };
    }
  }
  return null;
}

/**
 * Re-export of `findTopLevelBinarySplit` so cross-file callers (e.g.
 * `targetedMutator.matchSinglePattern`, `discoveryLoop.identifySubgoalCandidates`)
 * can use the same paren-aware split as the in-file callers (EXTRACT_LEFT/RIGHT,
 * unifyPattern CONJ/DISJ). Theme A consolidation 2026-04-29.
 */
export function findTopLevelBinarySplitExported(formula: string): { left: string; right: string; op: '∨' | '∧' } | null {
  return findTopLevelBinarySplit(formula);
}

function findTopLevelBinarySplit(formula: string): { left: string; right: string; op: '∨' | '∧' } | null {
  let f = formula.trim();

  // Strip redundant outer parens (mirrors inferFormType lines 883-893)
  while (f.length >= 2 && f[0] === '(' && f[f.length - 1] === ')') {
    let d = 0;
    let outerWraps = true;
    for (let i = 0; i < f.length - 1; i++) {
      if (f[i] === '(') d++;
      else if (f[i] === ')') d--;
      if (d === 0) { outerWraps = false; break; }
    }
    if (!outerWraps) break;
    f = f.slice(1, -1).trim();
  }

  // Scan for top-level ∨ or ∧ at paren depth 0 (mirror inferFormType lines 901-914)
  let depth = 0;
  let topDisj = -1;
  let topConj = -1;
  for (let i = 0; i < f.length; i++) {
    const ch = f[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0) {
      if (ch === '∨' && topDisj === -1) topDisj = i;
      else if (ch === '∧' && topConj === -1) topConj = i;
    }
  }

  if (topDisj !== -1) {
    return { left: f.slice(0, topDisj).trim(), right: f.slice(topDisj + 1).trim(), op: '∨' };
  }
  if (topConj !== -1) {
    return { left: f.slice(0, topConj).trim(), right: f.slice(topConj + 1).trim(), op: '∧' };
  }
  return null;
}

/**
 * Decompose a negation-compound formula into classically-equivalent sub-facts.
 *
 * Used exclusively by the EXTENDED REDUCTIO probe (VV.43 / OI-VV40-1 Stage 1)
 * in `discoveryLoop.ts`. Pure helper — no side effects, no globals.
 *
 *   ¬(A → B)  →  [A, ¬B]
 *   ¬(A ∨ B)  →  [¬A, ¬B]      (DeMorgan)
 *   ¬¬A       →  [A]
 *   anything else  →  []
 *
 * Soundness justification: all three rules are classical tautologies.
 * - `¬(A → B) ⇔ A ∧ ¬B` is the standard equivalence (P → Q is `¬P ∨ Q`,
 *   so `¬(P → Q) ⇔ ¬(¬P ∨ Q) ⇔ P ∧ ¬Q`).
 * - `¬(A ∨ B) ⇔ ¬A ∧ ¬B` is one half of De Morgan.
 * - `¬¬A ⇔ A` is classical double-negation elimination.
 *
 * What's INTENTIONALLY OMITTED for Stage 1:
 * - `¬(A ∧ B) → ¬A ∨ ¬B` (the other De Morgan half): the result is a
 *   DISJUNCTION which requires case-split reasoning to use. Deferred to
 *   Stage 2 (Schema Cluster activation).
 * - `¬(A ↔ B)`: BICONDITIONAL not in current FormType union beyond
 *   parser; no in-trunk consumer.
 * - Nested decomposition in a single call: the REDUCTIO probe's outer
 *   loop iterates and re-applies this helper to the newly-decomposed
 *   facts, so one call per layer is sufficient.
 *
 * Paren-awareness: re-uses the same paren-aware stripping logic as
 * `negateForReductio` in discoveryLoop.ts (paren-depth scan; only strip
 * outer parens if they enclose the whole formula).
 */
export function decomposeNegationCompound(f: string): string[] {
  const trimmed = f.trim();
  if (!trimmed.startsWith('¬')) return [];

  // Strip outer ¬ + matched outer parens around the inner formula.
  const rest = trimmed.slice(1).trim();
  let inner: string;
  if (rest.length >= 2 && rest[0] === '(' && rest[rest.length - 1] === ')') {
    let d = 0;
    let outerWraps = true;
    for (let i = 0; i < rest.length - 1; i++) {
      if (rest[i] === '(') d++;
      else if (rest[i] === ')') d--;
      if (d === 0) { outerWraps = false; break; }
    }
    inner = outerWraps ? rest.slice(1, -1).trim() : rest;
  } else {
    inner = rest;
  }

  const innerType = inferFormType(inner);

  if (innerType === 'NEGATION') {
    // ¬¬A → A. The inner is itself a negation; strip its ¬ paren-aware.
    const innerRest = inner.startsWith('¬') ? inner.slice(1).trim() : inner;
    let a: string;
    if (innerRest.length >= 2 && innerRest[0] === '(' && innerRest[innerRest.length - 1] === ')') {
      let d = 0;
      let outerWraps = true;
      for (let i = 0; i < innerRest.length - 1; i++) {
        if (innerRest[i] === '(') d++;
        else if (innerRest[i] === ')') d--;
        if (d === 0) { outerWraps = false; break; }
      }
      a = outerWraps ? innerRest.slice(1, -1).trim() : innerRest;
    } else {
      a = innerRest;
    }
    return [a];
  }

  if (innerType === 'IMPLICATION') {
    const split = findTopLevelImplicationSplit(inner);
    if (!split) return [];
    return [split.ant, `¬${wrapIfCompound(split.cons)}`];
  }

  if (innerType === 'DISJUNCTION') {
    const split = findTopLevelBinarySplitExported(inner);
    if (!split || split.op !== '∨') return [];
    return [`¬${wrapIfCompound(split.left)}`, `¬${wrapIfCompound(split.right)}`];
  }

  if (innerType === 'CONJUNCTION') {
    const split = findTopLevelBinarySplitExported(inner);
    if (!split || split.op !== '∧') return [];
    // ¬(A∧B) ≡ ¬A∨¬B (classical De Morgan). CRITICAL: emit the SINGLE disjunctive
    // fact, NOT two separate facts [¬A, ¬B] — ¬(A∧B) entails NEITHER ¬A nor ¬B
    // individually, so [¬A,¬B] would be unsound. The disjunction is sound and the
    // forward chain can discharge it via ELIMINATION / RESOLUTION / CASE_ANALYSIS,
    // or by the fully-refuted-disjunction contradiction check.
    return [`¬${wrapIfCompound(split.left)}∨¬${wrapIfCompound(split.right)}`];
  }

  return [];
}

/**
 * Flatten a top-level disjunction into its disjuncts (recursively, so
 * `A∨(B∨C)` → [A, B, C]). Returns [] if `f` is not a top-level disjunction.
 * Used by the fully-refuted-disjunction contradiction check: a disjunction all
 * of whose disjuncts are refuted is itself ⊥.
 */
export function flattenTopLevelDisjunction(f: string): string[] {
  const t = f.trim();
  if (inferFormType(t) !== 'DISJUNCTION') return [];
  const split = findTopLevelBinarySplitExported(t);
  if (!split || split.op !== '∨') return [];
  const flat = (x: string): string[] =>
    inferFormType(x) === 'DISJUNCTION' ? flattenTopLevelDisjunction(x) : [x.trim()];
  return [...flat(split.left), ...flat(split.right)];
}

export function inferFormType(formula: string): FormType {
  formula = formula.trim();

  // FC-1 / OI-098 fix (2026-04-27): strip redundant outer parens before
  // scanning for top-level operators. Without this, derived facts emitted
  // by the unifier with bracket-wrapping (e.g. DETACHMENT chains binding
  // `Y = (B→C)` from the right-hand-side of `A→(B→C)`) get misclassified
  // as ATOM — because the `→` lives at paren depth 1, not depth 0. That
  // breaks `findMatchingInputs` type bucketing in `discoveryLoop`, which
  // in turn prevents multi-step forward chaining (the FC-1 limitation
  // observed in the OI-022 generalization benchmark).
  //
  // The strip is structurally safe: outer parens that wrap the entire
  // formula carry no semantic content. We only strip when the outermost
  // '(' actually matches the outermost ')' (depth never reaches 0
  // before the final character), so e.g. "(P)→(Q)" is left untouched.
  while (formula.length >= 2 && formula[0] === '(' && formula[formula.length - 1] === ')') {
    let d = 0;
    let outerWraps = true;
    for (let i = 0; i < formula.length - 1; i++) {
      if (formula[i] === '(') d++;
      else if (formula[i] === ')') d--;
      if (d === 0) { outerWraps = false; break; }
    }
    if (!outerWraps) break;
    formula = formula.slice(1, -1).trim();
  }

  if (formula === '⊥') return 'FALSUM';

  // Scan for the top-level binary operator at paren depth 0.
  // Order matters: → (lowest precedence) is the top-level split first if
  // multiple operators share a formula, then ∨, then ∧. We return on the
  // first top-level operator found, preferring the lowest-precedence one.
  let depth = 0;
  let topImpl = -1;
  let topDisj = -1;
  let topConj = -1;
  for (let i = 0; i < formula.length; i++) {
    const ch = formula[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0) {
      if (ch === '→' && topImpl === -1) topImpl = i;
      else if (ch === '∨' && topDisj === -1) topDisj = i;
      else if (ch === '∧' && topConj === -1) topConj = i;
    }
  }
  if (topImpl !== -1) return 'IMPLICATION';
  if (topDisj !== -1) return 'DISJUNCTION';
  if (topConj !== -1) return 'CONJUNCTION';

  // No top-level binary operator — now check for leading ¬ (applies to whole).
  if (formula.startsWith('¬')) return 'NEGATION';

  // ─── FOL Stage 1 additions (VV.57, 2026-05-18) ─────────────────────────
  // Per `core/FOL_DESIGN_AUDIT.md` §3.4 + `core/VV57_FOL_STAGE1_FOUNDATION_MAP.md` Q5.
  //
  // BACKWARDS-COMPATIBILITY CONTRACT: these checks are insertion-only,
  // placed BEFORE the ATOM fallback. Propositional inputs (`P`, `Q`,
  // single-letter atoms, etc.) do NOT match these patterns and continue
  // to return 'ATOM' exactly as pre-VV.57. Verified by Phase 6 of VV.57
  // (regression-fol-parser T-3 "propositional formulas still parse/infer
  // as before").
  //
  // (1) Quantifier prefix: ∀x... or ∃x... at the (already paren-stripped)
  //     start of the formula. Pre-VV.57 these characters never appeared
  //     in any propositional formula, so the check is safe.
  if (formula.startsWith('∀')) return 'FORALL';
  if (formula.startsWith('∃')) return 'EXISTS';

  // (2) Predicate-with-args: Name(args) shape. The check is paren-aware
  //     — the leading uppercase identifier must be followed by '(' and
  //     the parens must match through to the end of the formula. We
  //     defer to the FOL parser for accept/reject on reserved names;
  //     here we only need the syntactic shape check.
  const predMatch = formula.match(/^([A-Z][A-Za-z0-9_]*)\((.+)\)$/);
  if (predMatch) {
    // Verify that the leading '(' matches the trailing ')' (paren-aware).
    // Without this, `P(a)→Q(b)` could be misclassified — but the top-
    // level operator scan above already returned IMPLICATION for that
    // case. This check is a final safety: only single-predicate atoms
    // reach this point.
    const afterName = formula.slice(predMatch[1].length);
    if (afterName.startsWith('(') && afterName.endsWith(')')) {
      let depth = 0;
      let pairs = true;
      for (let i = 0; i < afterName.length; i++) {
        if (afterName.charAt(i) === '(') depth++;
        else if (afterName.charAt(i) === ')') {
          depth--;
          if (depth === 0 && i < afterName.length - 1) { pairs = false; break; }
        }
      }
      if (pairs) return 'PREDICATE';
    }
  }

  return 'ATOM';
}

// =============================================================================
// PATTERN UNIFICATION
// =============================================================================

/**
 * Pattern template types (matches the structure in gapAnalyzer/techniqueLibrary)
 */
export interface PatternTemplate {
  // VV.91 (G3a spike): 'FORALL_VAR' is an allowed `type` here (type is
  // already `string`); it uses `variable` (∀-bound var) + `inner` (body
  // pattern). Mirrors the gapAnalyzer.ts PatternTemplate union addition.
  type: string;
  variable?: string;
  left?: PatternTemplate;
  right?: PatternTemplate;
  inner?: PatternTemplate;
}

/**
 * Try to unify a concrete formula against a pattern template.
 * Returns bindings if successful, null if unification fails.
 * 
 * Examples:
 *   unifyPattern("P", { type: 'ATOM_VAR', variable: 'X' }) => { X: "P" }
 *   unifyPattern("P→Q", { type: 'IMPLICATION', left: { type: 'ATOM_VAR', variable: 'X' }, right: { type: 'ATOM_VAR', variable: 'Y' } })
 *     => { X: "P", Y: "Q" }
 */
export function unifyPattern(formula: string, pattern: PatternTemplate, bindings: Bindings = new Map()): Bindings | null {
  formula = formula.trim();

  // FC-1 / OI-098 fix (2026-04-27): strip redundant outer parens before
  // structural matching. The structural regexes below (e.g. /^(.+?)→(.+)$/)
  // are non-paren-aware and split a wrapped formula like "(B→C)" into the
  // garbage halves "(B" and "C)". Mirror the strip we now do in
  // `inferFormType` so unification sees the canonical form. Also matters for
  // VAR-binding consistency: two derivation paths producing "(B→C)" and
  // "B→C" must bind a shared variable to the same string, otherwise the
  // shared-variable equality check at line ~908 spuriously fails.
  while (formula.length >= 2 && formula[0] === '(' && formula[formula.length - 1] === ')') {
    let d = 0;
    let outerWraps = true;
    for (let i = 0; i < formula.length - 1; i++) {
      if (formula[i] === '(') d++;
      else if (formula[i] === ')') d--;
      if (d === 0) { outerWraps = false; break; }
    }
    if (!outerWraps) break;
    formula = formula.slice(1, -1).trim();
  }

  // Variable patterns (ATOM_VAR, ANY_VAR) bind to the formula.
  //
  // QA-034 fix: ATOM_VAR enforces atomic-only bindings. Pre-fix this branch
  // treated `ATOM_VAR` and `ANY_VAR` identically — `pattern.type.endsWith('_VAR')`
  // bound any formula. Per the type-name semantics (and per gap-classifier
  // intent across DETACHMENT, INVERSION, COMPOSITION, ELIMINATION, CASE_ANALYSIS,
  // CONSTR_DILEMMA, IMPL_DISJ_ELIM, CONJ_ELIM, CONJ_INTRO), `ATOM_VAR` must
  // refuse to bind compound forms. `ANY_VAR` continues to bind any form.
  // Recommendation per QA_FINDINGS_LOG.md Theme D.
  if (pattern.type.endsWith('_VAR')) {
    // VV.66.1 (2026-05-18): widen ATOM_VAR to accept PREDICATE (P(a)/Q(k)/etc.)
    // in addition to ATOM. Predicate atoms are structurally atomic from the
    // perspective of inference-rule pattern slots — they have no propositional
    // sub-formulas, cannot be decomposed by →/∨/∧/¬, and compose with all
    // existing propositional inference rules (CONJ_INTRO, DETACHMENT, etc.)
    // identically to bare atoms. The QA-034 hardening intent ("refuse compound
    // forms") is preserved because all of IMPLICATION / CONJUNCTION /
    // DISJUNCTION / NEGATION / FORALL / EXISTS / BICONDITIONAL / FALSUM /
    // UNKNOWN remain rejected. Pre-VV.57 there was no `'PREDICATE'` FormType,
    // so this case didn't exist; post-VV.57, predicate atoms silently failed
    // to bind ATOM_VAR slots even though they should — closing OI-VV63-1
    // Family C pressure-ladder cells. Per CHECKCONJINTROGAP_ANYVAR_STOP_REPORT.md
    // Option C′ — corrected after VV.66's checkConjIntroGap ANY_VAR attempt
    // hard-stopped on Class F combinatorial regression.
    const formType = inferFormType(formula);
    if (
      pattern.type === 'ATOM_VAR' &&
      formType !== 'ATOM' &&
      formType !== 'PREDICATE'
    ) {
      return null;
    }
    if (pattern.variable) {
      const existing = bindings.get(pattern.variable);
      if (existing !== undefined) {
        // Variable already bound - must match
        return existing === formula ? bindings : null;
      }
      // Bind the variable
      const newBindings = new Map(bindings);
      newBindings.set(pattern.variable, formula);
      return newBindings;
    }
    return bindings;
  }
  
  // Check type match
  const formulaType = inferFormType(formula);
  if (pattern.type === 'ATOM' && formulaType !== 'ATOM') return null;
  if (pattern.type === 'NEGATION' && formulaType !== 'NEGATION') return null;
  if (pattern.type === 'IMPLICATION' && formulaType !== 'IMPLICATION') return null;
  if (pattern.type === 'DISJUNCTION' && formulaType !== 'DISJUNCTION') return null;
  if (pattern.type === 'CONJUNCTION' && formulaType !== 'CONJUNCTION') return null;
  
  // Handle structured patterns
  if (pattern.type === 'IMPLICATION' || formulaType === 'IMPLICATION') {
    // Theme A consolidation, QA-004 IMPL site (2026-04-29). Pre-fix the regex
    // `^(.+?)→(.+)$` matched the LEFTMOST `→` regardless of paren depth, so
    // binding against `(P→Q)→R` would set ant=`(P` and cons=`Q)→R` (paren-
    // mismatched garbage). Same bug class as the CONJUNCTION case fix shipped
    // in the f9cb273 restoration. Uses paren-aware `findTopLevelImplicationSplit`.
    const split = findTopLevelImplicationSplit(formula);
    if (!split) return null;

    let result = bindings;
    if (pattern.left) {
      const leftResult = unifyPattern(split.ant, pattern.left, result);
      if (!leftResult) return null;
      result = leftResult;
    }
    if (pattern.right) {
      const rightResult = unifyPattern(split.cons, pattern.right, result);
      if (!rightResult) return null;
      result = rightResult;
    }
    return result;
  }

  if (pattern.type === 'NEGATION' || formulaType === 'NEGATION') {
    if (!formula.startsWith('¬')) return null;
    const inner = formula.slice(1).trim();

    if (pattern.inner) {
      return unifyPattern(inner, pattern.inner, bindings);
    }
    return bindings;
  }

  if (pattern.type === 'DISJUNCTION' || formulaType === 'DISJUNCTION') {
    // Theme A consolidation, QA-004 DISJ site (2026-04-29). Same bug class
    // as the CONJUNCTION case fix shipped in the f9cb273 restoration —
    // pre-fix `^(.+?)∨(.+)$` mis-split nested DISJ. Uses the same
    // `findTopLevelBinarySplit` helper with op-check `∨`.
    const split = findTopLevelBinarySplit(formula);
    if (!split || split.op !== '∨') return null;

    let result = bindings;
    if (pattern.left) {
      const leftResult = unifyPattern(split.left, pattern.left, result);
      if (!leftResult) return null;
      result = leftResult;
    }
    if (pattern.right) {
      const rightResult = unifyPattern(split.right, pattern.right, result);
      if (!rightResult) return null;
      result = rightResult;
    }
    return result;
  }
  
  if (pattern.type === 'CONJUNCTION' || formulaType === 'CONJUNCTION') {
    // Paren-aware top-level split — required for nested CONJUNCTIONs
    // (Class F FA1 fix, 2026-04-28). Pre-fix the regex `^(.+?)∧(.+)$`
    // matched the INNERMOST ∧ (non-greedy, paren-unaware), so binding
    // VAR(X) against `((((A∧M)∧X)∧H)∧B)∧J` would set X = "((((A"
    // (truncated garbage) instead of the proper left conjunct
    // `(((A∧M)∧X)∧H)∧B`. Same fix as EXTRACT_LEFT/RIGHT above; uses
    // the same `findTopLevelBinarySplit` helper.
    //
    // Theme A consolidation, 2026-04-29: the prior scope-flag (DISJUNCTION
    // and IMPLICATION cases left untouched) is now obsolete — both sister
    // sites are fixed in this same pass via the same paren-aware approach.
    const split = findTopLevelBinarySplit(formula);
    if (!split || split.op !== '∧') return null;

    let result = bindings;
    if (pattern.left) {
      const leftResult = unifyPattern(split.left, pattern.left, result);
      if (!leftResult) return null;
      result = leftResult;
    }
    if (pattern.right) {
      const rightResult = unifyPattern(split.right, pattern.right, result);
      if (!rightResult) return null;
      result = rightResult;
    }
    return result;
  }
  
  // ATOM type - just needs to match type
  if (pattern.type === 'ATOM' && formulaType === 'ATOM') {
    return bindings;
  }
  
  return bindings;
}

/**
 * Try to unify a list of facts against a list of patterns.
 * Returns combined bindings if all unifications succeed, null otherwise.
 */
export function unifyPatterns(facts: string[], patterns: PatternTemplate[]): Bindings | null {
  if (facts.length !== patterns.length) return null;
  
  let bindings: Bindings = new Map();
  
  for (let i = 0; i < facts.length; i++) {
    const result = unifyPattern(facts[i], patterns[i], bindings);
    if (!result) return null;
    bindings = result;
  }
  
  return bindings;
}
