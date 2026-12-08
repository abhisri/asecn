/**
 * ECN Gap Analyzer
 * * The critical component that transforms ECN from combinatorial search
 * into goal-directed discovery.
 * * When a proof attempt fails, the GapAnalyzer:
 * 1. Examines what we had (premises, derived facts)
 * 2. Examines what we needed (target conclusion)
 * 3. Identifies the STRUCTURAL GAP - what kind of rule would bridge this
 * 4. Outputs a GapSpec that guides targeted mutation
 * * This is how humans discovered logic rules:
 * - They didn't randomly combine symbols
 * - They faced problems, got stuck, and the SHAPE of being stuck
 * revealed what kind of tool was needed
 */

// =============================================================================
// STRUCTURAL FORMS - How we represent the shape of logical expressions
// =============================================================================

export type StructuralForm =
  | { type: 'ATOM'; symbol: string }
  | { type: 'PREDICATE'; symbol: string }  // VV.68 Site 3c — `P(a)`, `Q(k)` — atom-like leaf, no sub-AST for args
  | { type: 'FALSUM' }  // ⊥ / empty clause — added c-lite 2026-04-17 for L5 Resolution (OI-ECN-066)
  | { type: 'NEGATION'; inner: StructuralForm }
  | { type: 'IMPLICATION'; antecedent: StructuralForm; consequent: StructuralForm }
  | { type: 'DISJUNCTION'; left: StructuralForm; right: StructuralForm }
  | { type: 'CONJUNCTION'; left: StructuralForm; right: StructuralForm }
  | { type: 'BICONDITIONAL'; left: StructuralForm; right: StructuralForm }
  | { type: 'UNKNOWN'; raw: string };

// =============================================================================
// GAP SPECIFICATION - The output that guides mutation
// =============================================================================

export interface GapSpec {
  // Unique identifier for this gap
  gapId: string;
  
  // What problem triggered this gap
  problemId: string;
  
  // What we had available
  availableForms: StructuralForm[];
  availableRaw: string[];
  
  // What we needed to derive
  targetForm: StructuralForm;
  targetRaw: string;
  
  // The structural pattern of the gap
  // This is the KEY insight - what SHAPE of rule would fill this?
  gapPattern: GapPattern;
  
  // Confidence that this gap analysis is correct
  confidence: number;
  
  // Human-readable explanation
  explanation: string;
  
  // Timestamp
  timestamp: number;

  /**
   * What semantic information the generator was given. This is a claim
   * boundary, not a quality score.
   */
  analysisProvenance?: {
    mode: 'guided-rule-recognition' | 'relation-agnostic';
    namedRuleSilhouetteAvailable: boolean;
    targetAvailable: true;
  };
}

export interface GapPattern {
  // What structural forms we have as inputs
  inputPatterns: PatternTemplate[];
  
  // What structural form we need as output
  outputPattern: PatternTemplate;
  
  // The transformation type this gap suggests (kept for compatibility, but not used for selection)
  transformationType: TransformationType;
  
  // Variables that appear in the pattern (for unification)
  variables: string[];
  
  // Constraints on the pattern
  constraints: PatternConstraint[];
  
  // NEW: Structural constraints for enumeration-based synthesis (Path B)
  // The enumerator uses these to search for programs, NOT the transformationType
  structuralConstraints?: StructuralConstraints;
}

// Pattern templates use variables (X, Y, Z) to represent any subformula
export interface PatternTemplate {
  // VV.91 (G3a spike): + 'FORALL_VAR' — a universal-formula pattern (∀-bound
  // var + body). Additive; only FOL/forall-gated paths construct it, so
  // propositional matching/enumeration is byte-identical.
  type: 'ATOM_VAR' | 'ANY_VAR' | 'NEGATION' | 'IMPLICATION' | 'DISJUNCTION' | 'CONJUNCTION' | 'FALSUM' | 'ANY' | 'FORALL_VAR';
  variable?: string;  // e.g., 'X', 'Y'; for FORALL_VAR: the ∀-bound variable name
  inner?: PatternTemplate;  // for NEGATION; for FORALL_VAR: the body pattern
  left?: PatternTemplate;   // for binary ops
  right?: PatternTemplate;  // for binary ops
}

export type TransformationType =
  | 'DETACHMENT'      // Extract consequent from implication
  | 'COMPOSITION'     // Combine two structures
  | 'INVERSION'       // Flip/negate structure
  | 'ELIMINATION'     // Remove a disjunct/conjunct
  | 'INTRODUCTION'    // Add logical structure
  | 'EQUIVALENCE'     // Transform to equivalent form
  | 'RESOLUTION'      // Resolve clauses with complementary literals → reduced clause or ⊥ (L5) — added c-lite 2026-04-17
  | 'CASE_ANALYSIS'   // From X∨Y, X→Z, Y→Z derive Z (classical disjunction elimination) — added Phase 4-A 2026-04-18
  | 'CONJ_ELIM'       // From X∧Y derive X (or Y) — conjunction elimination — added GA-1 minimal extension 2026-04-27 (F3 OI-022)
  | 'CONJ_INTRO'      // From X, Y derive X∧Y — conjunction introduction — added GA-1 minimal extension 2026-04-27 (F4 OI-022)
  | 'CONSTR_DILEMMA'  // From X∨Y, X→Z, Y→W derive Z∨W — constructive dilemma — added GA-1 minimal extension 2026-04-27 (F5 OI-022)
  | 'UNKNOWN';

export interface PatternConstraint {
  type: 'SHARED_VARIABLE' | 'NEGATED_MATCH' | 'STRUCTURAL_MATCH';
  variables: string[];
  description: string;
}

/**
 * Structural constraints for enumeration-based synthesis.
 * These describe WHAT the rule must do without naming it.
 * * This enables Path B: the enumerator generates programs that satisfy
 * these constraints, rather than selecting from named templates.
 */
export interface StructuralConstraints {
  // What types of inputs we have
  inputTypes: Array<'ATOM' | 'NEGATION' | 'IMPLICATION' | 'DISJUNCTION' | 'CONJUNCTION'>;

  // What type of output we need
  // FALSUM added for L5 Resolution (OI-ECN-066 slice 1) — outputs ⊥ / empty clause
  outputType: 'ATOM' | 'NEGATION' | 'IMPLICATION' | 'DISJUNCTION' | 'CONJUNCTION' | 'FALSUM';

  // Relationships between inputs and output
  relationships: StructuralRelationship[];
  
  // Maximum program depth to search
  maxDepth: number;
  
  // PATH B FIX: Which input indices MUST be used by the program
  // This prevents programs that ignore required premises (e.g., inferring ¬P from just implication)
  mustUseInputs?: number[];
}

export interface StructuralRelationship {
  // What part of an input should appear in the output?
  type:
    | 'OUTPUT_MATCHES_CONSEQUENT'      // output = consequent of some implication input
    | 'OUTPUT_MATCHES_ANTECEDENT'      // output = antecedent of some implication input
    | 'OUTPUT_IS_NEGATION_OF'          // output = ¬(something from input)
    | 'OUTPUT_MATCHES_DISJUNCT'        // output = one side of a disjunction input
    | 'OUTPUT_CHAINS_IMPLICATIONS'     // output = implication chaining two input implications
    | 'OUTPUT_MATCHES_INPUT'           // output = one of the inputs directly
    | 'OUTPUT_IS_FALSUM';              // output = ⊥ / empty clause (L5 Resolution, OI-ECN-066)
  
  // Which input index this applies to (if relevant)
  inputIndex?: number;
  
  // Additional details
  details?: string;
}

// =============================================================================
// PROOF ATTEMPT - What we analyze
// =============================================================================

export interface ProofAttempt {
  problemId: string;
  premises: string[];
  target: string;
  derivedFacts: string[];  // What we managed to derive before getting stuck
  stepsAttempted: AttemptedStep[];
  stuckPoint: StuckPoint;
}

export interface AttemptedStep {
  operation: string;
  inputs: string[];
  result: string | null;
  success: boolean;
  reason?: string;
}

export interface StuckPoint {
  // What we were trying to do
  goal: string;
  
  // What we had available at this point
  available: string[];
  
  // Why we couldn't proceed
  blockingReason: BlockingReason;
}

export type BlockingReason = 
  | { type: 'NO_APPLICABLE_RULE'; available: string[]; needed: string }
  | { type: 'MISSING_PREMISE'; have: string[]; need: string }
  | { type: 'STRUCTURAL_MISMATCH'; have: StructuralForm; need: StructuralForm }
  | { type: 'EXHAUSTED_OPTIONS'; triedRules: string[] };

// =============================================================================
// THE GAP ANALYZER
// =============================================================================

export class GapAnalyzer {
  private gapHistory: GapSpec[] = [];
  private patternCache: Map<string, GapPattern> = new Map();
  private readonly recognitionMode: 'guided-rule-recognition' | 'relation-agnostic';
  
  constructor(config: {
    recognitionMode?: 'guided-rule-recognition' | 'relation-agnostic';
  } = {}) {
    this.recognitionMode = config.recognitionMode ?? 'guided-rule-recognition';
  }

  /**
   * Main entry point: Analyze a failed proof attempt and identify the gap
   */
  analyzeFailure(attempt: ProofAttempt): GapSpec {
    console.log(`\n🔍 GapAnalyzer: Analyzing failure for ${attempt.problemId}`);
    
    // Step 1: Parse all expressions into structural forms
    const premiseForms = attempt.premises.map(p => this.parseToForm(p));
    const targetForm = this.parseToForm(attempt.target);
    const derivedForms = attempt.derivedFacts.map(d => this.parseToForm(d));
    
    // Step 2: Combine what we have available
    const availableForms = [...premiseForms, ...derivedForms];
    const availableRaw = [...attempt.premises, ...attempt.derivedFacts];
    
    // Step 3: Identify the gap pattern
    const gapPattern = this.identifyGapPattern(availableForms, targetForm, attempt);
    
    // Step 4: Generate explanation
    const explanation = this.generateExplanation(availableForms, targetForm, gapPattern);
    
    // Step 5: Create the gap specification
    const gapSpec: GapSpec = {
      gapId: `gap_${attempt.problemId}_${Date.now()}`,
      problemId: attempt.problemId,
      availableForms,
      availableRaw,
      targetForm,
      targetRaw: attempt.target,
      gapPattern,
      confidence: this.assessConfidence(gapPattern),
      explanation,
      timestamp: Date.now(),
      analysisProvenance: {
        mode: this.recognitionMode,
        namedRuleSilhouetteAvailable: this.recognitionMode === 'guided-rule-recognition',
        targetAvailable: true,
      },
    };
    
    // Store for learning
    this.gapHistory.push(gapSpec);
    
    console.log(`   Gap identified: ${explanation}`);
    console.log(`   Transformation type: ${gapPattern.transformationType}`);
    
    return gapSpec;
  }

  /**
   * Parse a formula string into its structural form
   */
  parseToForm(formula: string): StructuralForm {
    const trimmed = formula.trim();

    // Handle falsum (empty clause / ⊥) — added c-lite 2026-04-17 for L5 Resolution
    if (trimmed === '⊥') {
      return { type: 'FALSUM' };
    }

    // QA-008 fix: leading-¬ check moved to AFTER all operator-split scans below.
    // Standard convention (per primitiveDSL.inferFormType:983): ¬ binds tighter
    // than ∨/∧/→/↔, so '¬P∨Q' is a top-level DISJUNCTION whose left operand is
    // ¬P, NOT a negation of (P∨Q). Pre-fix, this branch fired BEFORE the
    // operator-split scans and produced NEGATION{DISJUNCTION{P,Q}} instead of
    // DISJUNCTION{NEGATION{P}, Q}. Same fix shape as QA-031 in verifiers/z3.ts.

    // Handle implication: X→Y
    const implMatch = this.findMainOperator(trimmed, '→');
    if (implMatch) {
      return {
        type: 'IMPLICATION',
        antecedent: this.parseToForm(implMatch.left),
        consequent: this.parseToForm(implMatch.right)
      };
    }
    
    // Handle disjunction: X∨Y
    const disjMatch = this.findMainOperator(trimmed, '∨');
    if (disjMatch) {
      return {
        type: 'DISJUNCTION',
        left: this.parseToForm(disjMatch.left),
        right: this.parseToForm(disjMatch.right)
      };
    }
    
    // Handle conjunction: X∧Y
    const conjMatch = this.findMainOperator(trimmed, '∧');
    if (conjMatch) {
      return {
        type: 'CONJUNCTION',
        left: this.parseToForm(conjMatch.left),
        right: this.parseToForm(conjMatch.right)
      };
    }
    
    // Handle biconditional: X↔Y
    const biconMatch = this.findMainOperator(trimmed, '↔');
    if (biconMatch) {
      return {
        type: 'BICONDITIONAL',
        left: this.parseToForm(biconMatch.left),
        right: this.parseToForm(biconMatch.right)
      };
    }

    // QA-008 fix: leading-¬ check after all operator-split scans (genuine
    // whole-formula negation only — no top-level binary operator was found).
    if (trimmed.startsWith('¬')) {
      const inner = trimmed.substring(1);
      return {
        type: 'NEGATION',
        inner: this.parseToForm(inner)
      };
    }

    // Handle parentheses
    if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
      return this.parseToForm(trimmed.substring(1, trimmed.length - 1));
    }
    
    // Atom recognition.
    //
    // OI-ECN-100 (GA-3) fix, 2026-04-27 night: broaden the atom regex from
    // the single-uppercase-Latin pattern `/^[A-Z]$/` to a Latin-identifier
    // pattern `/^[A-Za-z][A-Za-z0-9_]*$/`. The narrower regex caused multi-
    // character atoms (e.g. `Q86`, `R24`, `var_x`, `X1`) to fall through
    // to UNKNOWN, which broke `checkCaseAnalysisGap`'s strict ATOM-type
    // check on disjuncts (line 700) and cascaded into `inferGeneralPattern`'s
    // heuristic dispatch (line 956+) producing atom-name-dependent gap
    // classifications. Empirical evidence: same structural shape `[a∨b,
    // a→c, b→c, ¬d] ⊨ c` produced CASE_ANALYSIS / DETACHMENT / ELIMINATION
    // for three different atom sets pre-fix. Mirrors the OI-086 fix to
    // `canonical.ts:39` (commit 173f546, 2026-04-26) which broadened the
    // canonicalization atom regex; the same fix was missed here.
    //
    // Per Monday's GA-3 directive: regex is intentionally Latin-identifier-
    // only (not maximal-non-operator like canonical.ts) to minimize blast
    // radius. Greek (α, β), subscripted (α₁), and other non-Latin atoms
    // remain UNKNOWN — addressing those would require a broader audit and
    // is out of scope for this minimal fix.
    if (/^[A-Za-z][A-Za-z0-9_]*$/.test(trimmed)) {
      return { type: 'ATOM', symbol: trimmed };
    }

    // VV.68 Site 3c (2026-05-18): predicate atom recognition.
    //
    // FOL predicate atoms (P(a), Q(k), R(x), Loves(a,b), etc.) are
    // structurally atomic from the inference-rule pattern-slot
    // perspective — they have no propositional sub-formulas and
    // cannot be decomposed by →/∨/∧/¬. Pre-VV.68, parseToForm fell
    // through to UNKNOWN for any string containing parens, which
    // cascaded into structuralSynthesis rejecting goal leaves with
    // "atom not in premises" and blocked Family C closure. This
    // branch recognizes the conservative shape:
    //   - uppercase predicate symbol: [A-Z][A-Za-z0-9_]*
    //   - paren
    //   - comma-separated lowercase argument list:
    //       [a-z][A-Za-z0-9_]*(\s*,\s*[a-z][A-Za-z0-9_]*)*
    //   - close paren
    //
    // The argument list is NOT recursively parsed into an AST (no full
    // FOL term structure here per VV.68 directive Phase 3 "Do not
    // implement full FOL AST inside gapAnalyzer"). symbol carries the
    // full predicate-with-args string, mirroring ATOM.symbol's role
    // for propositional atoms. Quantifier formulas (∀x(...), ∃x(...))
    // do not match this regex (they start with ∀/∃, not [A-Z]) so
    // they continue to fall through to UNKNOWN unchanged — preserves
    // the "Do not parse quantifier formulas here" directive boundary.
    // Per `core/VV68_PREDICATE_COMPATIBILITY_FIX_MAP.md` Q4.
    if (/^[A-Z][A-Za-z0-9_]*\(\s*[a-z][A-Za-z0-9_]*(\s*,\s*[a-z][A-Za-z0-9_]*)*\s*\)$/.test(trimmed)) {
      return { type: 'PREDICATE', symbol: trimmed };
    }

    // Unknown structure
    return { type: 'UNKNOWN', raw: trimmed };
  }

  /**
   * Find the main (outermost) binary operator, respecting parentheses
   */
  private findMainOperator(formula: string, operator: string): { left: string; right: string } | null {
    let depth = 0;
    
    for (let i = 0; i < formula.length; i++) {
      const char = formula[i];
      
      if (char === '(') depth++;
      else if (char === ')') depth--;
      else if (depth === 0 && char === operator) {
        return {
          left: formula.substring(0, i).trim(),
          right: formula.substring(i + 1).trim()
        };
      }
    }
    
    return null;
  }

  /**
   * The core intelligence: Identify what pattern of rule would fill the gap
   */
  private identifyGapPattern(
    available: StructuralForm[], 
    target: StructuralForm,
    attempt: ProofAttempt
  ): GapPattern {
    
    // Relation-agnostic mode deliberately withholds all named rule
    // recognizers from generation. It still sees typed facts and the target,
    // so it supports target-conditioned relation/program synthesis—not
    // target-family origination.
    if (this.recognitionMode === 'relation-agnostic') {
      return this.inferGeneralPattern(available, target, false);
    }

    // Guided recovery: look for known gap patterns first, then generalize.
    
    // Check for DETACHMENT gap: Have [X, X→Y], need Y
    const detachGap = this.checkDetachmentGap(available, target);
    if (detachGap) return detachGap;
    
    // Check for INVERSION gap: Have [X→Y, ¬Y], need ¬X
    const invertGap = this.checkInversionGap(available, target);
    if (invertGap) return invertGap;
    
    // Check for COMPOSITION gap: Have [X→Y, Y→Z], need X→Z
    const composeGap = this.checkCompositionGap(available, target);
    if (composeGap) return composeGap;
    
    // Check for ELIMINATION gap: Have [X∨Y, ¬X], need Y
    const elimGap = this.checkEliminationGap(available, target);
    if (elimGap) return elimGap;

    // Check for RESOLUTION gap (L5 slice 1): Have [X, ¬X], need ⊥
    const resGap = this.checkResolutionGap(available, target);
    if (resGap) return resGap;

    // Check for CASE_ANALYSIS gap (Phase 4-A): Have [X∨Y, X→Z, Y→Z], need Z
    const caseGap = this.checkCaseAnalysisGap(available, target);
    if (caseGap) return caseGap;

    // Check for IMPL_DISJ_ELIM gap (OI-073-disj-comp 2026-04-26):
    //   Have [P→(X∨Y), ¬Y] (or ¬X), need P→X (or P→Y).
    //   Sound disjunction elimination at the implication level — closes the
    //   COMP coverage gap where chains hit a disjunctive consequent.
    const ideGap = this.checkImplDisjElimGap(available, target);
    if (ideGap) return ideGap;

    // Check for CONJ_ELIM gap (GA-1 minimal extension, 2026-04-27, F3 OI-022):
    //   Have [X∧Y], need X (or Y). Conjunction elimination — sound, single-step.
    const conjElimGap = this.checkConjElimGap(available, target);
    if (conjElimGap) return conjElimGap;

    // Check for CONJ_INTRO gap (GA-1 minimal extension, 2026-04-27, F4 OI-022):
    //   Have [X, Y], need X∧Y. Conjunction introduction — sound, single-step.
    const conjIntroGap = this.checkConjIntroGap(available, target);
    if (conjIntroGap) return conjIntroGap;

    // Check for CONSTR_DILEMMA gap (GA-1 minimal extension, 2026-04-27, F5 OI-022):
    //   Have [X∨Y, X→Z, Y→W], need Z∨W. Constructive dilemma — generalization of
    //   CASE_ANALYSIS to non-shared consequents. Distinct from CASE_ANALYSIS by the
    //   non-equality of the two implications' consequents.
    const constrDilemmaGap = this.checkConstrDilemmaGap(available, target);
    if (constrDilemmaGap) return constrDilemmaGap;

    // If no known pattern matches, try to infer a general pattern
    return this.inferGeneralPattern(available, target, true);
  }

  /**
   * Check if this looks like a DETACHMENT gap (X, X→Y ⊢ Y)
   * Pattern: Have [X, X→Y], need Y
   */
  private checkDetachmentGap(available: StructuralForm[], target: StructuralForm): GapPattern | null {
    // Look for an implication where consequent matches target
    for (const form of available) {
      if (form.type === 'IMPLICATION') {
        // Check if consequent structurally matches target (what we need)
        if (this.structurallyEqual(form.consequent, target)) {
          // Check if we have the antecedent
          const haveAntecedent = available.some(f => this.structurallyEqual(f, form.antecedent));
          
          if (haveAntecedent) {
            // We have [X, X→Y] and need Y - this IS a DETACHMENT gap!
            // EXPERT BLIND SPOT FIX: Return the gap even if we have the ingredients.
            // The fact that we are here means we failed to solve it, so we lack the rule.
            
            // Map types for the enumerator based on what we actually found
            const antType = this.mapStructureToFormType(form.antecedent);
            const conType = this.mapStructureToFormType(form.consequent);

            return {
              inputPatterns: [
                { type: 'ANY_VAR', variable: 'X' },
                { type: 'IMPLICATION', left: { type: 'ANY_VAR', variable: 'X' }, right: { type: 'ANY_VAR', variable: 'Y' } }
              ],
              outputPattern: { type: 'ANY_VAR', variable: 'Y' },
              transformationType: 'DETACHMENT',
              variables: ['X', 'Y'],
              constraints: [{
                type: 'SHARED_VARIABLE',
                variables: ['X'],
                description: 'Antecedent of implication must match the standalone premise'
              }],
              // Path B: Structural constraints for enumeration
              structuralConstraints: {
                inputTypes: [antType, 'IMPLICATION'],
                outputType: conType,
                relationships: [
                  { type: 'OUTPUT_MATCHES_CONSEQUENT', inputIndex: 1, details: 'Output should equal consequent of implication' }
                ],
                maxDepth: 2,
                mustUseInputs: [0, 1] // Must use both the premise and the implication
              }
            };
          }
        }
      }
    }
    
    return null;
  }

  /**
   * Check if this looks like an INVERSION gap (X→Y, ¬Y ⊢ ¬X)
   * Pattern: Have [X→Y, ¬Y], need ¬X
   */
  private checkInversionGap(available: StructuralForm[], target: StructuralForm): GapPattern | null {
    // Target should be a negation
    if (target.type !== 'NEGATION') return null;
    
    for (const form of available) {
      if (form.type === 'IMPLICATION') {
        // Check if ¬(consequent) exists in available
        const negatedConsequent = available.find(f => 
          f.type === 'NEGATION' && 
          this.structurallyEqual(f.inner, form.consequent)
        );
        
        // Check if target is ¬(antecedent)
        const targetMatchesNegatedAntecedent = this.structurallyEqual(target.inner, form.antecedent);
        
        if (negatedConsequent && targetMatchesNegatedAntecedent) {
          // We have [X→Y, ¬Y] and need ¬X - this is INVERSION gap!
          // EXPERT BLIND SPOT CHECK: We return this gap because we failed to solve it.

          // VV.45 Phase 1 fix (mirror of VV.39 checkEliminationGap ANY_VAR fix
          // at commit 059dfc2): INVERSION's semantics is `X→Y, ¬Y ⊨ ¬X` for
          // ANY formulas X, Y — not just atoms. The antecedent X (and consequent
          // Y) may legitimately be compound (e.g. X=(P→Q) in `(P→Q)→P, ¬P ⊨
          // ¬(P→Q)`, which is the inferential step VV.43 Stage-1 extended
          // REDUCTIO needs for Peirce's Law `⊢ ((P→Q)→P)→P`). After QA-034
          // (commit 72db280, 2026-04-29) tightened ATOM_VAR in unifyPattern,
          // INVERSION stopped binding compound IMPLICATION arguments; this fix
          // restores the original pre-QA-034 binding behavior for THIS specific
          // gap-pattern slot while keeping QA-034's strictness intact everywhere
          // else (DETACHMENT, COMPOSITION, RESOLUTION, CASE_ANALYSIS, etc.
          // still use ATOM_VAR correctly per their atomic-input intent).
          //
          // 4 single-token changes: input 0 IMPLICATION left+right (X, Y),
          // input 1 NEGATION inner (Y), output NEGATION inner (X).
          //
          // Per CLASSICAL_THEOREM_MACHINERY_DESIGN_AUDIT.md Stage-1.5 plan +
          // EXTENDED_REDUCTIO_STAGE1_REPORT.md §10 (Peirce root cause
          // localized) + Monday's VV.45 directive.
          return {
            inputPatterns: [
              { type: 'IMPLICATION', left: { type: 'ANY_VAR', variable: 'X' }, right: { type: 'ANY_VAR', variable: 'Y' } },
              { type: 'NEGATION', inner: { type: 'ANY_VAR', variable: 'Y' } }
            ],
            outputPattern: { type: 'NEGATION', inner: { type: 'ANY_VAR', variable: 'X' } },
            transformationType: 'INVERSION',
            variables: ['X', 'Y'],
            constraints: [{
              type: 'NEGATED_MATCH',
              variables: ['Y'],
              description: 'Negated premise must match consequent of implication'
            }],
            // Path B: Structural constraints for enumeration
            structuralConstraints: {
              inputTypes: ['IMPLICATION', 'NEGATION'],
              outputType: 'NEGATION',
              relationships: [
                { type: 'OUTPUT_IS_NEGATION_OF', inputIndex: 0, details: 'Output should be negation of antecedent of implication' }
              ],
              maxDepth: 2,
              mustUseInputs: [0, 1] // Must use both the implication and the negation
            }
          };
        }
      }
    }
    
    return null;
  }

  /**
   * Check if this looks like a COMPOSITION gap
   * Pattern: Have [X→Y, Y→Z], need X→Z
   */
  private checkCompositionGap(available: StructuralForm[], target: StructuralForm): GapPattern | null {
    if (target.type !== 'IMPLICATION') return null;
    
    const implications = available.filter(f => f.type === 'IMPLICATION') as Array<{ type: 'IMPLICATION'; antecedent: StructuralForm; consequent: StructuralForm }>;
    
    for (let i = 0; i < implications.length; i++) {
      for (let j = 0; j < implications.length; j++) {
        if (i === j) continue;
        
        const imp1 = implications[i];
        const imp2 = implications[j];
        
        // Check if imp1.consequent === imp2.antecedent (the chain link)
        if (this.structurallyEqual(imp1.consequent, imp2.antecedent)) {
          // Check if target is imp1.antecedent → imp2.consequent
          if (this.structurallyEqual(target.antecedent, imp1.antecedent) &&
              this.structurallyEqual(target.consequent, imp2.consequent)) {
            // This is COMPOSITION gap!
            return {
              inputPatterns: [
                { type: 'IMPLICATION', left: { type: 'ATOM_VAR', variable: 'X' }, right: { type: 'ATOM_VAR', variable: 'Y' } },
                { type: 'IMPLICATION', left: { type: 'ATOM_VAR', variable: 'Y' }, right: { type: 'ATOM_VAR', variable: 'Z' } }
              ],
              outputPattern: { type: 'IMPLICATION', left: { type: 'ATOM_VAR', variable: 'X' }, right: { type: 'ATOM_VAR', variable: 'Z' } },
              transformationType: 'COMPOSITION',
              variables: ['X', 'Y', 'Z'],
              constraints: [{
                type: 'SHARED_VARIABLE',
                variables: ['Y'],
                description: 'Consequent of first implication must match antecedent of second'
              }],
              // Path B: Structural constraints for enumeration
              structuralConstraints: {
                inputTypes: ['IMPLICATION', 'IMPLICATION'],
                outputType: 'IMPLICATION',
                relationships: [
                  { type: 'OUTPUT_CHAINS_IMPLICATIONS', details: 'Output chains antecedent of first with consequent of second' }
                ],
                maxDepth: 2,
                mustUseInputs: [0, 1] // Must use both implications
              }
            };
          }
        }
      }
    }
    
    return null;
  }

  /**
   * Check if this looks like an ELIMINATION gap
   * Pattern: Have [X∨Y, ¬X], need Y
   */
  private checkEliminationGap(available: StructuralForm[], target: StructuralForm): GapPattern | null {
    for (const form of available) {
      if (form.type === 'DISJUNCTION') {
        // Check if ¬(left) exists and target === right
        const negatedLeft = available.find(f => 
          f.type === 'NEGATION' && this.structurallyEqual(f.inner, form.left)
        );
        if (negatedLeft && this.structurallyEqual(target, form.right)) {
          return {
            // VV.39 Phase 6 fix (regression from 72db280 QA-034): ELIMINATION's
            // semantics is `X∨Y, ¬X ⊨ Y` for ANY literals X, Y — not just
            // atoms. Disjuncts may legitimately be negated literals (e.g. ¬P
            // in {¬P∨T, ¬T} ⊢ ¬P). After QA-034 enforced ATOM_VAR strictness
            // in unifyPattern, ATOM_VAR refused to bind NEGATION forms, so
            // existing-technique application of ELIMINATION_5 to such
            // disjunctions silently stopped working (L5 chained-Resolution
            // regression, slice 2 3/24 → 24/24 after fix). Per soundness:
            // disjunctive syllogism holds for any X, Y formulas; using
            // ANY_VAR restores the original pre-QA-034 binding behavior
            // for THIS specific gap-pattern slot while keeping QA-034's
            // strictness intact everywhere else (DETACHMENT, INVERSION,
            // COMPOSITION, RESOLUTION, etc. still use ATOM_VAR correctly).
            inputPatterns: [
              { type: 'DISJUNCTION', left: { type: 'ANY_VAR', variable: 'X' }, right: { type: 'ANY_VAR', variable: 'Y' } },
              { type: 'NEGATION', inner: { type: 'ANY_VAR', variable: 'X' } }
            ],
            outputPattern: { type: 'ANY_VAR', variable: 'Y' },
            transformationType: 'ELIMINATION',
            variables: ['X', 'Y'],
            constraints: [{
              type: 'NEGATED_MATCH',
              variables: ['X'],
              description: 'Negated premise must match left disjunct'
            }],
            // Path B: Structural constraints for enumeration
            structuralConstraints: {
              inputTypes: ['DISJUNCTION', 'NEGATION'],
              outputType: 'ATOM',
              relationships: [
                { type: 'OUTPUT_MATCHES_DISJUNCT', inputIndex: 0, details: 'Output should be the non-negated disjunct' }
              ],
              maxDepth: 2,
              mustUseInputs: [0, 1] // Must use both the disjunction and the negation
            }
          };
        }
        
        // Check if ¬(right) exists and target === left
        const negatedRight = available.find(f => 
          f.type === 'NEGATION' && this.structurallyEqual(f.inner, form.right)
        );
        if (negatedRight && this.structurallyEqual(target, form.left)) {
          return {
            // VV.39 Phase 6 fix (right-side mirror of LEFT-variant above —
            // see LEFT-variant comment for full rationale).
            inputPatterns: [
              { type: 'DISJUNCTION', left: { type: 'ANY_VAR', variable: 'X' }, right: { type: 'ANY_VAR', variable: 'Y' } },
              { type: 'NEGATION', inner: { type: 'ANY_VAR', variable: 'Y' } }
            ],
            outputPattern: { type: 'ANY_VAR', variable: 'X' },
            transformationType: 'ELIMINATION',
            variables: ['X', 'Y'],
            constraints: [{
              type: 'NEGATED_MATCH',
              variables: ['Y'],
              description: 'Negated premise must match right disjunct'
            }],
            // Path B: Structural constraints for enumeration
            structuralConstraints: {
              inputTypes: ['DISJUNCTION', 'NEGATION'],
              outputType: 'ATOM',
              relationships: [
                { type: 'OUTPUT_MATCHES_DISJUNCT', inputIndex: 0, details: 'Output should be the non-negated disjunct' }
              ],
              maxDepth: 2,
              mustUseInputs: [0, 1] // Must use both the disjunction and the negation
            }
          };
        }
      }
    }
    
    return null;
  }

  /**
   * Check if this looks like a RESOLUTION gap (L5 slice 1 — unit-clause Resolution).
   * Pattern: Have [X, ¬X], need ⊥ (strict unit-complement).
   *
   * Per L5_VERTICAL_SLICE_DESIGN.md anti-smuggling invariant: this detector
   * only fires on strict unit-literal complementarity. Non-unit clauses (e.g.
   * {P, ¬P∨Q, ¬Q} ⊢ ⊥) must be handled via a composition route (ELIMINATION
   * then CONTRADICT) discovered by the enumerator — slice 2 work, not here.
   */
  private checkResolutionGap(available: StructuralForm[], target: StructuralForm): GapPattern | null {
    if (target.type !== 'FALSUM') return null;

    // Find any premise X such that another premise is exactly ¬X.
    for (let i = 0; i < available.length; i++) {
      for (let j = 0; j < available.length; j++) {
        if (i === j) continue;
        const a = available[i];
        const b = available[j];
        // One should be negation of the other
        if (b.type === 'NEGATION' && this.structurallyEqual(b.inner, a)) {
          return {
            inputPatterns: [
              { type: 'ATOM_VAR', variable: 'X' },
              { type: 'NEGATION', inner: { type: 'ATOM_VAR', variable: 'X' } }
            ],
            outputPattern: { type: 'FALSUM' },
            transformationType: 'RESOLUTION',
            variables: ['X'],
            constraints: [{
              type: 'NEGATED_MATCH',
              variables: ['X'],
              description: 'The two premises must be a literal and its negation (unit-complement)'
            }],
            structuralConstraints: {
              inputTypes: ['ATOM', 'NEGATION'],
              outputType: 'FALSUM',
              relationships: [
                { type: 'OUTPUT_IS_FALSUM', inputIndex: 0, details: 'Output is ⊥ / empty clause' }
              ],
              maxDepth: 3,
              mustUseInputs: [0, 1]
            }
          };
        }
      }
    }
    return null;
  }

  /**
   * Check if this looks like a CASE_ANALYSIS gap — classical disjunction
   * elimination: Have [X∨Y, X→Z, Y→Z], need Z.
   *
   * Phase 4-A (OI-ECN-067) 2026-04-18. Detects the strict three-premise
   * case-analysis pattern. Single-step only — does not compose cases across
   * multiple disjunctions or branch-internal reasoning. Those would emerge as
   * compositions of CASE_ANALYSIS with other rules.
   */
  private checkCaseAnalysisGap(available: StructuralForm[], target: StructuralForm): GapPattern | null {
    // Target must be the shared consequent — atom OR disjunction.
    // OI-073-disj fix (2026-04-26): extended from atom-only to also accept
    // disjunction targets (e.g., V_α-style with disjunctive consequent).
    // Downstream CASE_MERGE primitive's execution semantics naturally
    // returns whatever string the implications' shared consequent is, so
    // disjunctive consequents are returned correctly without runtime change.
    if (target.type !== 'ATOM' && target.type !== 'DISJUNCTION') return null;

    for (let d = 0; d < available.length; d++) {
      const disj = available[d];
      if (disj.type !== 'DISJUNCTION') continue;
      // Disjuncts must be atoms (strict contract mirrors CASE_MERGE primitive).
      if (disj.left.type !== 'ATOM' || disj.right.type !== 'ATOM') continue;

      for (let il = 0; il < available.length; il++) {
        if (il === d) continue;
        const implL = available[il];
        if (implL.type !== 'IMPLICATION') continue;

        for (let ir = 0; ir < available.length; ir++) {
          if (ir === d || ir === il) continue;
          const implR = available[ir];
          if (implR.type !== 'IMPLICATION') continue;

          // Consequents must match each other and match the target.
          if (!this.structurallyEqual(implL.consequent, implR.consequent)) continue;
          if (!this.structurallyEqual(implL.consequent, target)) continue;

          // Antecedents must exactly cover the two disjuncts (either pairing).
          const pairingA =
            this.structurallyEqual(implL.antecedent, disj.left) &&
            this.structurallyEqual(implR.antecedent, disj.right);
          const pairingB =
            this.structurallyEqual(implL.antecedent, disj.right) &&
            this.structurallyEqual(implR.antecedent, disj.left);
          if (!pairingA && !pairingB) continue;

          return {
            inputPatterns: [
              {
                type: 'DISJUNCTION',
                left: { type: 'ATOM_VAR', variable: 'X' },
                right: { type: 'ATOM_VAR', variable: 'Y' }
              },
              {
                type: 'IMPLICATION',
                left: { type: 'ATOM_VAR', variable: 'X' },
                right: { type: 'ATOM_VAR', variable: 'Z' }
              },
              {
                type: 'IMPLICATION',
                left: { type: 'ATOM_VAR', variable: 'Y' },
                right: { type: 'ATOM_VAR', variable: 'Z' }
              }
            ],
            outputPattern: { type: 'ATOM_VAR', variable: 'Z' },
            transformationType: 'CASE_ANALYSIS',
            variables: ['X', 'Y', 'Z'],
            constraints: [{
              type: 'SHARED_VARIABLE',
              variables: ['X', 'Y', 'Z'],
              description: 'Disjuncts must match implication antecedents; implications must share a consequent which equals the target'
            }],
            structuralConstraints: {
              inputTypes: ['DISJUNCTION', 'IMPLICATION', 'IMPLICATION'],
              // OI-073-disj fix (2026-04-26): outputType derived from target so
              // CASE_ANALYSIS gap can correctly request DISJUNCTION-output programs
              // when the implications' shared consequent is disjunctive.
              outputType: this.mapStructureToFormType(target),
              relationships: [
                { type: 'OUTPUT_MATCHES_CONSEQUENT', inputIndex: 1, details: 'Output = shared consequent of both implications' }
              ],
              maxDepth: 3,
              mustUseInputs: [0, 1, 2]
            }
          };
        }
      }
    }
    return null;
  }

  /**
   * Check for IMPL_DISJ_ELIM gap (OI-073-disj-comp, 2026-04-26).
   * Pattern: Have [P→(X∨Y), ¬Y] (or ¬X), need P→X (or P→Y).
   *
   * Sound proof: assume P; from impl get X∨Y; with ¬Y eliminate to X;
   * discharge to get P→X. Mirrors the strict shape of the IMPL_DISJ_ELIM
   * primitive op in primitiveDSL.ts. Single-step only — multi-disjunct or
   * negated-implication variants compose via this primitive + others.
   *
   * Classified under ELIMINATION because semantically it's disjunction
   * elimination (just at the implication level); transformationType is used
   * for reporting/template-fallback only, not for execution dispatch (Path B
   * enumeration uses structuralConstraints).
   */
  private checkImplDisjElimGap(available: StructuralForm[], target: StructuralForm): GapPattern | null {
    // Target must be an implication.
    if (target.type !== 'IMPLICATION') return null;

    for (let i = 0; i < available.length; i++) {
      const impl = available[i];
      if (impl.type !== 'IMPLICATION') continue;
      // Implication's consequent must be a disjunction with atomic disjuncts
      // (mirrors IMPL_DISJ_ELIM primitive's strict contract).
      if (impl.consequent.type !== 'DISJUNCTION') continue;
      const dLeft = impl.consequent.left;
      const dRight = impl.consequent.right;
      if (dLeft.type !== 'ATOM' || dRight.type !== 'ATOM') continue;

      // Target's antecedent must match the implication's antecedent.
      if (!this.structurallyEqual(target.antecedent, impl.antecedent)) continue;

      // Target's consequent must be one of the two disjuncts.
      const matchesLeft = this.structurallyEqual(target.consequent, dLeft);
      const matchesRight = this.structurallyEqual(target.consequent, dRight);
      if (!matchesLeft && !matchesRight) continue;

      // The disjunct to eliminate is the OTHER one.
      const toEliminate = matchesLeft ? dRight : dLeft;

      // Find a negation premise that matches the disjunct-to-eliminate.
      for (let j = 0; j < available.length; j++) {
        if (j === i) continue;
        const neg = available[j];
        if (neg.type !== 'NEGATION') continue;
        if (!this.structurallyEqual(neg.inner, toEliminate)) continue;

        // Match — return gap pattern with structuralConstraints for Path B enumeration.
        return {
          inputPatterns: [
            {
              type: 'IMPLICATION',
              left: { type: 'ATOM_VAR', variable: 'P' },
              right: {
                type: 'DISJUNCTION',
                left: { type: 'ATOM_VAR', variable: 'X' },
                right: { type: 'ATOM_VAR', variable: 'Y' }
              }
            },
            { type: 'NEGATION', inner: { type: 'ATOM_VAR', variable: matchesLeft ? 'Y' : 'X' } }
          ],
          outputPattern: {
            type: 'IMPLICATION',
            left: { type: 'ATOM_VAR', variable: 'P' },
            right: { type: 'ATOM_VAR', variable: matchesLeft ? 'X' : 'Y' }
          },
          // Classified under ELIMINATION (disjunction elimination at impl level).
          transformationType: 'ELIMINATION',
          variables: ['P', 'X', 'Y'],
          constraints: [{
            type: 'NEGATED_MATCH',
            variables: [matchesLeft ? 'Y' : 'X'],
            description: 'Negated premise must match the disjunct to be eliminated from the implication consequent'
          }],
          structuralConstraints: {
            inputTypes: ['IMPLICATION', 'NEGATION'],
            outputType: 'IMPLICATION',
            relationships: [
              { type: 'OUTPUT_MATCHES_DISJUNCT', inputIndex: 0, details: 'Output antecedent = input antecedent; output consequent = non-negated disjunct' }
            ],
            maxDepth: 2,
            mustUseInputs: [0, 1]
          }
        };
      }
    }
    return null;
  }

  /**
   * Check for CONJ_ELIM gap (GA-1 minimal extension, 2026-04-27 — F3 OI-022).
   * Pattern: Have [X∧Y], need X (or Y).
   *
   * Sound, single-step: extracts a conjunct from a CONJUNCTION premise.
   * Mirrors the structure of `checkDetachmentGap` — locate a CONJUNCTION
   * premise where one side structurally equals the target. The promoted
   * technique will be position-asymmetric (CONJ_ELIM_left vs CONJ_ELIM_right)
   * just as ELIMINATION currently is (POS-1 / OI-099) — that's an existing
   * library-bloat concern, not a soundness or capability gap.
   *
   * The downstream enumerator at `primitiveDSL.ts` already supports
   * EXTRACT_LEFT/RIGHT on CONJUNCTION at the interpreter level; this
   * extension also adds the parallel CONJUNCTION block in the enumerator's
   * generateDepth1 so candidates actually get generated. The classifier in
   * targetedMutator's `inferTransformationType` is also extended to map
   * EXTRACT_LEFT/RIGHT-on-CONJUNCTION → CONJ_ELIM transformation type.
   *
   * Per Monday's GA-1 minimal-extension directive: NO changes to existing
   * checkXxxGap methods, NO changes to existing primitive ops, NO changes
   * to inferTransformationType's existing branches.
   */
  private checkConjElimGap(available: StructuralForm[], target: StructuralForm): GapPattern | null {
    // Look for a CONJUNCTION premise where one conjunct structurally equals target.
    for (const form of available) {
      if (form.type !== 'CONJUNCTION') continue;

      const matchesLeft = this.structurallyEqual(form.left, target);
      const matchesRight = this.structurallyEqual(form.right, target);
      if (!matchesLeft && !matchesRight) continue;

      // Output pattern: ATOM_VAR(X) for the projected conjunct's slot.
      // We use ATOM_VAR for both sides; the position the enumerator picks
      // (EXTRACT_LEFT vs EXTRACT_RIGHT) determines which conjunct is taken.
      // The promoted technique's inputPatterns + outputPattern together
      // encode the position the synthesis path discovered.
      const outVar = matchesLeft ? 'X' : 'Y';

      // Pattern uses ANY_VAR (not ATOM_VAR) so the synthesized technique
      // unifies against nested CONJUNCTIONs whose conjuncts are themselves
      // compound forms (Class F FA1 fix, 2026-04-28). Mirrors precedent
      // in checkDetachmentGap (line 450) which uses ANY_VAR for the same
      // reason. Safe because the inputPattern itself requires CONJUNCTION
      // type — only fires on CONJ premises, not arbitrary inputs.
      // Without this, multi-round forward chain stalls on nested CONJ
      // because ATOM_VAR refuses to bind a CONJUNCTION conjunct.
      // (CONJ_INTRO is intentionally NOT changed in this fix — the explosion
      // problem there is a separate concern, isolated for later.)
      return {
        inputPatterns: [
          {
            type: 'CONJUNCTION',
            left: { type: 'ANY_VAR', variable: 'X' },
            right: { type: 'ANY_VAR', variable: 'Y' }
          }
        ],
        outputPattern: { type: 'ANY_VAR', variable: outVar },
        transformationType: 'CONJ_ELIM',
        variables: ['X', 'Y'],
        constraints: [{
          type: 'STRUCTURAL_MATCH',
          variables: [outVar],
          description: matchesLeft
            ? 'Output equals left conjunct of the CONJUNCTION premise'
            : 'Output equals right conjunct of the CONJUNCTION premise'
        }],
        structuralConstraints: {
          inputTypes: ['CONJUNCTION'],
          // Output type derived from the matched conjunct (typically ATOM in F3,
          // but could be any structural type if the conjunct is non-atomic).
          outputType: this.mapStructureToFormType(matchesLeft ? form.left : form.right),
          relationships: [
            {
              type: 'OUTPUT_MATCHES_INPUT',
              inputIndex: 0,
              details: matchesLeft
                ? 'Output = left conjunct of input CONJUNCTION'
                : 'Output = right conjunct of input CONJUNCTION'
            }
          ],
          maxDepth: 1,
          mustUseInputs: [0]
        }
      };
    }
    return null;
  }

  /**
   * Check for CONJ_INTRO gap (GA-1 minimal extension, 2026-04-27 — F4 OI-022).
   * Pattern: Have [X, Y], need X∧Y.
   *
   * Sound, single-step: constructs a CONJUNCTION from two premise forms whose
   * structures match the goal's left and right conjuncts. Mirrors the structure
   * of `checkConjElimGap` (the inverse direction): `checkConjElimGap` extracts
   * a conjunct from a CONJUNCTION premise; `checkConjIntroGap` constructs a
   * CONJUNCTION from two premise forms.
   *
   * The downstream enumerator at `primitiveDSL.ts:generateCompositions` was
   * extended in this same closure to emit `BUILD_CONJUNCTION(VAR(X), VAR(Y))`
   * candidates when `outputType === 'CONJUNCTION'` (parallel to the existing
   * BUILD_IMPLICATION + BUILD_DISJUNCTION blocks). Without that enumerator
   * extension, this gap classifier alone would produce no working candidates.
   * The classifier in targetedMutator's `inferTransformationType` is also
   * extended to map BUILD_CONJUNCTION programs → CONJ_INTRO transformation
   * type (defensive consistency, mirror of the CONJ_ELIM clause).
   *
   * Per Monday's GA-1 minimal-extension directive: NO changes to existing
   * checkXxxGap methods; NO heuristics; NO change to inferGeneralPattern
   * dispatch ordering (this check is added BEFORE the fall-through, after
   * checkConjElimGap).
   */
  private checkConjIntroGap(available: StructuralForm[], target: StructuralForm): GapPattern | null {
    // Target must be a CONJUNCTION.
    if (target.type !== 'CONJUNCTION') return null;

    // Both conjuncts must be present in available premises (structural match).
    const leftPresent = available.some(f => this.structurallyEqual(f, target.left));
    const rightPresent = available.some(f => this.structurallyEqual(f, target.right));
    if (!leftPresent || !rightPresent) return null;

    return {
      inputPatterns: [
        { type: 'ATOM_VAR', variable: 'X' },
        { type: 'ATOM_VAR', variable: 'Y' }
      ],
      outputPattern: {
        type: 'CONJUNCTION',
        left: { type: 'ATOM_VAR', variable: 'X' },
        right: { type: 'ATOM_VAR', variable: 'Y' }
      },
      transformationType: 'CONJ_INTRO',
      variables: ['X', 'Y'],
      constraints: [{
        type: 'STRUCTURAL_MATCH',
        variables: ['X', 'Y'],
        description: 'Output is a CONJUNCTION whose conjuncts equal two distinct premises'
      }],
      structuralConstraints: {
        // Output type derived from the matched conjunct shapes (typically
        // ATOM × ATOM → CONJUNCTION in F4, but mapStructureToFormType is
        // robust to non-atomic conjuncts and falls through to ATOM).
        inputTypes: [
          this.mapStructureToFormType(target.left),
          this.mapStructureToFormType(target.right)
        ],
        outputType: 'CONJUNCTION',
        relationships: [
          {
            type: 'OUTPUT_MATCHES_INPUT',
            inputIndex: 0,
            details: 'Output left conjunct = first input premise'
          },
          {
            type: 'OUTPUT_MATCHES_INPUT',
            inputIndex: 1,
            details: 'Output right conjunct = second input premise'
          }
        ],
        maxDepth: 2,
        mustUseInputs: [0, 1]
      }
    };
  }

  /**
   * Check for CONSTR_DILEMMA gap (GA-1 minimal extension, 2026-04-27 — F5 OI-022).
   * Pattern: Have [X∨Y, X→Z, Y→W], need Z∨W.
   *
   * Constructive dilemma — sound, single-step at the rule level (composes from
   * existing primitives at the synthesis level: BUILD_DISJUNCTION over two
   * EXTRACT_CONSEQUENT extractions). Generalization of CASE_ANALYSIS to NON-
   * SHARED consequents: where CASE_ANALYSIS requires the two implications to
   * converge on the same Z (X→Z, Y→Z), CONSTR_DILEMMA allows divergent
   * consequents (X→Z, Y→W) and merges them into the disjunctive output Z∨W.
   *
   * Strict-shape contract (mirrors checkCaseAnalysisGap line 720+):
   *   - target.type === DISJUNCTION (the goal being constructed)
   *   - one premise is DISJUNCTION{ATOM, ATOM} (atoms-only contract mirrors
   *     CASE_MERGE primitive's strict shape)
   *   - two distinct premises are IMPLICATIONs whose antecedents cover the
   *     two disjuncts (either pairing) AND whose consequents structurally
   *     equal target.left and target.right (either pairing)
   *   - the two implication consequents must be DIFFERENT — equality means
   *     this is actually a CASE_ANALYSIS shape, which checkCaseAnalysisGap
   *     would have already returned earlier in the dispatch chain (this
   *     condition is defensive and ensures clean separation of the two
   *     classifiers)
   *
   * No new primitive needed. The synthesis path produces
   * `BUILD_DISJUNCTION(EXTRACT_CONSEQUENT(INPUT[1]), EXTRACT_CONSEQUENT(INPUT[2]))`
   * via the existing depth-2 enumerator (BUILD_DISJUNCTION block at
   * `primitiveDSL.ts:447-459`, OI-073-disj 2026-04-26).
   *
   * Per Monday's GA-1 minimal-extension directive: NO modifications to
   * existing detectors; NO heuristics; NO change to inferGeneralPattern
   * dispatch ordering (this check is added BEFORE the fall-through, after
   * checkConjIntroGap).
   */
  private checkConstrDilemmaGap(available: StructuralForm[], target: StructuralForm): GapPattern | null {
    // Target must be a DISJUNCTION (the goal being constructed).
    if (target.type !== 'DISJUNCTION') return null;

    for (let d = 0; d < available.length; d++) {
      const disj = available[d];
      if (disj.type !== 'DISJUNCTION') continue;
      // Strict atom-only disjuncts (mirrors CASE_MERGE primitive contract).
      if (disj.left.type !== 'ATOM' || disj.right.type !== 'ATOM') continue;

      for (let il = 0; il < available.length; il++) {
        if (il === d) continue;
        const implL = available[il];
        if (implL.type !== 'IMPLICATION') continue;

        for (let ir = 0; ir < available.length; ir++) {
          if (ir === d || ir === il) continue;
          const implR = available[ir];
          if (implR.type !== 'IMPLICATION') continue;

          // Antecedents must exactly cover the two disjuncts (either pairing).
          const antPairingA =
            this.structurallyEqual(implL.antecedent, disj.left) &&
            this.structurallyEqual(implR.antecedent, disj.right);
          const antPairingB =
            this.structurallyEqual(implL.antecedent, disj.right) &&
            this.structurallyEqual(implR.antecedent, disj.left);
          if (!antPairingA && !antPairingB) continue;

          // Consequents must structurally match target.left and target.right
          // (either pairing). Try both orderings to handle alpha-renaming /
          // disjunction-order variations in the goal.
          const conPairing1 =
            this.structurallyEqual(implL.consequent, target.left) &&
            this.structurallyEqual(implR.consequent, target.right);
          const conPairing2 =
            this.structurallyEqual(implL.consequent, target.right) &&
            this.structurallyEqual(implR.consequent, target.left);
          if (!conPairing1 && !conPairing2) continue;

          // The two implication consequents must be DIFFERENT — equality means
          // this is a CASE_ANALYSIS shape and checkCaseAnalysisGap would have
          // already matched earlier in the dispatch. Defensive separation.
          if (this.structurallyEqual(implL.consequent, implR.consequent)) continue;

          return {
            inputPatterns: [
              {
                type: 'DISJUNCTION',
                left: { type: 'ATOM_VAR', variable: 'X' },
                right: { type: 'ATOM_VAR', variable: 'Y' }
              },
              {
                type: 'IMPLICATION',
                left: { type: 'ATOM_VAR', variable: 'X' },
                right: { type: 'ATOM_VAR', variable: 'Z' }
              },
              {
                type: 'IMPLICATION',
                left: { type: 'ATOM_VAR', variable: 'Y' },
                right: { type: 'ATOM_VAR', variable: 'W' }
              }
            ],
            outputPattern: {
              type: 'DISJUNCTION',
              left: { type: 'ATOM_VAR', variable: 'Z' },
              right: { type: 'ATOM_VAR', variable: 'W' }
            },
            transformationType: 'CONSTR_DILEMMA',
            variables: ['X', 'Y', 'Z', 'W'],
            constraints: [{
              type: 'SHARED_VARIABLE',
              variables: ['X', 'Y', 'Z', 'W'],
              description:
                'Disjuncts X, Y match the two implication antecedents; consequents Z, W form the target disjunction Z∨W'
            }],
            structuralConstraints: {
              inputTypes: ['DISJUNCTION', 'IMPLICATION', 'IMPLICATION'],
              outputType: 'DISJUNCTION',
              relationships: [
                {
                  type: 'OUTPUT_MATCHES_DISJUNCT',
                  inputIndex: 1,
                  details: 'Output left disjunct = consequent of first implication'
                },
                {
                  type: 'OUTPUT_MATCHES_DISJUNCT',
                  inputIndex: 2,
                  details: 'Output right disjunct = consequent of second implication'
                }
              ],
              maxDepth: 3,
              mustUseInputs: [0, 1, 2]
            }
          };
        }
      }
    }
    return null;
  }

  /**
   * When no known pattern matches, derive a target-conditioned general
   * pattern. This is relation/program synthesis inside the fixed grammar;
   * it is not by itself evidence of rule-family origination.
   */
  private inferGeneralPattern(
    available: StructuralForm[],
    target: StructuralForm,
    inferNamedTransformationType: boolean,
  ): GapPattern {
    // Extract the structural types we have
    const availableTypes = available.map(f => f.type);
    const targetType = target.type;

    // ── Variable canonicalization (ablation follow-on, 2026-04-28) ─────
    // Pre-fix bug: input patterns used prefixes like `V0_left/V0_right`
    // while the output pattern used `OUT_left/OUT_right`. When the same
    // concrete atom (e.g. A) appeared in both an input and the target,
    // the emitted pattern gave it two unrelated variable names — so the
    // verifier's binder treated them as independent and the synthesized
    // candidate failed regression even when the underlying program was
    // structurally correct (e.g. EXTRACT_LEFT(INPUT[0]) for [A∧B] ⊨ A,
    // BUILD_CONJ(INPUT[0], INPUT[1]) for [A,B] ⊨ A∧B).
    //
    // Fix: build a single `symbol → variable-name` map shared across all
    // input patterns AND the output pattern. The first occurrence of an
    // atom symbol assigns the variable name (using the per-call prefix
    // path so distinct positions get distinct names); subsequent
    // occurrences of the same symbol REUSE the previously-assigned name.
    // The output pattern goes through the same canonicalizer with prefix
    // 'OUT', so any atom symbol already bound by the inputs is reused;
    // truly novel atoms in the target (none expected for a sound proof
    // gap, but possible) get fresh `OUT_*` names.
    //
    // Constraints honored: this is a PURE canonicalization fix —
    //   - no change to forward-chain logic
    //   - no change to primitiveDSL or enumerator
    //   - no change to verifier
    //   - no change to REDUCTIO hook
    //   - no change to other classifier methods
    //   - no new heuristics, no improved search
    //   - other callers of `formToPattern` (Phase 3-B compression via
    //     `formToPatternPublic`) are NOT affected — they keep the old
    //     non-canonicalized behavior. Local closure scoped to this
    //     method only.
    //
    // Side effect on F5 / CONSTR_DILEMMA shape (worth noting honestly):
    // pre-fix pattern was `[DISJ(V0_left,V0_right), IMPL(V1_ant,V1_con),
    // IMPL(V2_ant,V2_con)]` — the IMPL antecedents floated free and
    // could match anything. Post-fix correctly ties IMPL antecedents
    // to the DISJ disjuncts (because they are the same atoms in the
    // concrete shape). The new pattern is structurally MORE accurate,
    // not less — it captures the actual antecedent-disjunct correspondence
    // that defines CONSTR_DILEMMA. Synthesis must still find a depth-≤3
    // composition that produces the goal under the canonical pattern;
    // empirically validated by post-fix probe.
    const symbolToVar = new Map<string, string>();
    const canonicalize = (form: StructuralForm, varPrefix: string): PatternTemplate => {
      switch (form.type) {
        case 'ATOM':
        case 'PREDICATE': {  // VV.68 Site 3c exhaustiveness — atom-like leaf
          const existing = symbolToVar.get(form.symbol);
          if (existing) return { type: 'ATOM_VAR', variable: existing };
          symbolToVar.set(form.symbol, varPrefix);
          return { type: 'ATOM_VAR', variable: varPrefix };
        }
        case 'NEGATION':
          return { type: 'NEGATION', inner: canonicalize(form.inner, varPrefix + '_inner') };
        case 'IMPLICATION':
          return {
            type: 'IMPLICATION',
            left: canonicalize(form.antecedent, varPrefix + '_ant'),
            right: canonicalize(form.consequent, varPrefix + '_con')
          };
        case 'DISJUNCTION':
          return {
            type: 'DISJUNCTION',
            left: canonicalize(form.left, varPrefix + '_left'),
            right: canonicalize(form.right, varPrefix + '_right')
          };
        case 'CONJUNCTION':
          return {
            type: 'CONJUNCTION',
            left: canonicalize(form.left, varPrefix + '_left'),
            right: canonicalize(form.right, varPrefix + '_right')
          };
        default:
          return { type: 'ANY', variable: varPrefix };
      }
    };

    // Deduplicate `available` by structural equality before pattern emission.
    // Pre-fix bug: `available = [...premises, ...derivedFacts]` (set by
    // createProofAttempt) duplicates premises into the list when the forward
    // chain made no progress (derivedFacts === premises). The duplication
    // produces inputPatterns like `[CONJ(V0_left,V0_right), CONJ(V0_left,V0_right)]`
    // — two identical patterns with SHARED variables. When the regression test
    // applies the synthesized rule to alpha-variants where the two slots get
    // DIFFERENT fresh atoms (e.g. `[CONJ(X,Y), CONJ(P,Q)]`), unification of
    // CONJ(P,Q) against the pattern conflicts with V0_left=X already bound
    // from CONJ(X,Y) — so unification fails on every alpha-variant and pass
    // rate goes to 0. Deduplication produces the actual minimal pattern
    // shape (one `CONJ(V0_left, V0_right)` premise), which the regression
    // test can bind correctly.
    const uniqueAvailable: StructuralForm[] = [];
    for (const form of available) {
      if (!uniqueAvailable.some(u => this.structurallyEqual(u, form))) {
        uniqueAvailable.push(form);
      }
    }

    // Build input patterns from UNIQUE available forms (shared symbolToVar map)
    const inputPatterns: PatternTemplate[] = uniqueAvailable.slice(0, 3).map((form, i) =>
      canonicalize(form, `V${i}`)
    );

    // Build output pattern from target — reuses input variable names where atoms coincide
    const outputPattern = canonicalize(target, 'OUT');
    
    // Guess transformation type based on structural change
    let transformationType: TransformationType = 'UNKNOWN';
    
    if (inferNamedTransformationType) {
      if (availableTypes.includes('IMPLICATION') && targetType === 'ATOM') {
        transformationType = 'DETACHMENT';
      } else if (availableTypes.includes('DISJUNCTION') && availableTypes.includes('NEGATION')) {
        transformationType = 'ELIMINATION';
      } else if (availableTypes.filter(t => t === 'IMPLICATION').length >= 2 && targetType === 'IMPLICATION') {
        transformationType = 'COMPOSITION';
      } else if (targetType === 'NEGATION') {
        transformationType = 'INVERSION';
      }
    }
    
    // Variables list canonicalization (ablation follow-on, 2026-04-28).
    // The enumerator generates VAR(name) programs over `variables`, and the
    // interpreter looks up bindings by `name`. Bindings produced by
    // unification are keyed by the CANONICAL pattern variable names
    // (V0/V0_left/V1_con/etc.), NOT by concrete atom symbols. Pre-fix
    // `extractVariables` returned atom symbols (e.g. ['G','M']), so
    // `VAR(G)` looked up "G" in bindings keyed by `V0_left=G` → returned
    // null → no candidate worked.
    //
    // Fix: use the canonical names registered during pattern construction
    // (the values of symbolToVar). One name per distinct atom symbol.
    // This is part of the same canonicalization fix as the input/output
    // pattern naming above; the variables list MUST agree with what the
    // patterns themselves use, otherwise VAR programs cannot bind.
    const result: GapPattern = {
      inputPatterns,
      outputPattern,
      transformationType,
      variables: Array.from(symbolToVar.values()),
      constraints: []  // Unknown patterns have no known constraints yet
    };

    // OI-068 mitigation / UNKNOWN-fallback enhancement (2026-04-28):
    // when classifier returns UNKNOWN, enrich the gap pattern with
    // structuralConstraints derived from target outputPattern + premise
    // types. This lets `synthesizeViaEnumeration` attempt goal-shape-driven
    // synthesis even without a named classifier match. Without this
    // enrichment, UNKNOWN-classified gaps go to template-fallback (Generic_X)
    // which produces semantic-backbone-less candidates that always fail
    // verification.
    //
    // Soundness gate: Z3 verification (in `verificationService.checkEntailment`)
    // remains the final correctness oracle. Candidates produced via this
    // fallback are tested for soundness in the parameterized form before
    // promotion. Any candidate that produces the target on actual premises
    // but is logically unsound is rejected at verification time. So this
    // enhancement adds NO soundness risk — it only widens the search space
    // for candidates that the verifier subsequently filters.
    //
    // mustUseInputs: [] intentionally — distractor premises should be
    // allowed to be ignored. Forcing all-inputs-used would prevent the
    // synthesizer from discovering candidates that correctly identify
    // which premises are relevant. Verification gates correctness; the
    // synthesizer's job is enumeration breadth, not relevance pruning.
    //
    // maxDepth: 3 — covers BUILD_X(EXTRACT_X(...), EXTRACT_X(...)) shapes
    // (depth 2) plus one level of additional composition headroom. Beyond
    // depth 3 the candidate space grows expensively without commensurate
    // capability gain at this point in the architecture.
    //
    // Per Monday's directive (2026-04-28): enhance UNKNOWN fallback path
    // ONLY. No modifications to existing classifiers, no removed detectors,
    // no EUCE/verifier changes.
    if (transformationType === 'UNKNOWN') {
      // Use the SAME deduplicated + sliced input set as inputPatterns above,
      // so the enumerator's input-slot count matches the pattern's input-slot
      // count. Pre-canonicalization mismatch (e.g. inputPatterns.length=3,
      // inputTypes.length=4) caused the enumerator to look for INPUT[3]
      // bindings that didn't exist in the canonical pattern.
      result.structuralConstraints = {
        inputTypes: uniqueAvailable.slice(0, 3).map(f => this.mapStructureToFormType(f)),
        outputType: this.mapStructureToFormType(target),
        relationships: [],
        maxDepth: 3,
        mustUseInputs: []
      };
    }

    return result;
  }

  /**
   * Public accessor for mapStructureToFormType — used by DiscoveryLoop's
   * Phase 3-B compression attempt to build a synthetic compression gap
   * spec from a solved problem's premises + conclusion.
   */
  public mapStructureToFormTypePublic(form: StructuralForm): 'ATOM' | 'NEGATION' | 'IMPLICATION' | 'DISJUNCTION' | 'CONJUNCTION' {
    return this.mapStructureToFormType(form);
  }

  /**
   * Public accessor for formToPattern — used by DiscoveryLoop's Phase 3-B
   * compression gap construction.
   */
  public formToPatternPublic(form: StructuralForm, varPrefix: string): PatternTemplate {
    return this.formToPattern(form, varPrefix);
  }

  /**
   * Helper to map StructuralForm type to FormType for enumeration
   */
  private mapStructureToFormType(form: StructuralForm): 'ATOM' | 'NEGATION' | 'IMPLICATION' | 'DISJUNCTION' | 'CONJUNCTION' {
    switch(form.type) {
      case 'ATOM': return 'ATOM';
      case 'PREDICATE': return 'ATOM';  // VV.68 Site 3c exhaustiveness — predicate is atom-like for primitives bucketing; downstream findMatchingInputs/getInputCombinations widen ATOM⊇PREDICATE
      case 'NEGATION': return 'NEGATION';
      case 'IMPLICATION': return 'IMPLICATION';
      case 'DISJUNCTION': return 'DISJUNCTION';
      case 'CONJUNCTION': return 'CONJUNCTION';
      default: return 'ATOM'; // Fallback for complex/unknown types treated as atoms in primitives
    }
  }

  /**
   * Convert a structural form to a pattern template
   */
  private formToPattern(form: StructuralForm, varPrefix: string): PatternTemplate {
    switch (form.type) {
      case 'ATOM':
      case 'PREDICATE':  // VV.68 Site 3c exhaustiveness — atom-like leaf maps to ATOM_VAR pattern slot
        return { type: 'ATOM_VAR', variable: varPrefix };
      case 'NEGATION':
        return { type: 'NEGATION', inner: this.formToPattern(form.inner, varPrefix + '_inner') };
      case 'IMPLICATION':
        return { 
          type: 'IMPLICATION', 
          left: this.formToPattern(form.antecedent, varPrefix + '_ant'),
          right: this.formToPattern(form.consequent, varPrefix + '_con')
        };
      case 'DISJUNCTION':
        return {
          type: 'DISJUNCTION',
          left: this.formToPattern(form.left, varPrefix + '_left'),
          right: this.formToPattern(form.right, varPrefix + '_right')
        };
      case 'CONJUNCTION':
        return {
          type: 'CONJUNCTION',
          left: this.formToPattern(form.left, varPrefix + '_left'),
          right: this.formToPattern(form.right, varPrefix + '_right')
        };
      default:
        return { type: 'ANY', variable: varPrefix };
    }
  }

  /**
   * Extract unique variables from the structural forms
   */
  private extractVariables(available: StructuralForm[], target: StructuralForm): string[] {
    const vars = new Set<string>();
    
    const extract = (form: StructuralForm) => {
      if (form.type === 'ATOM' || form.type === 'PREDICATE') {  // VV.68 Site 3c exhaustiveness — atom-like leaf contributes its symbol to the variable set
        vars.add(form.symbol);
      } else if (form.type === 'NEGATION') {
        extract(form.inner);
      } else if (form.type === 'IMPLICATION') {
        extract(form.antecedent);
        extract(form.consequent);
      } else if (form.type === 'DISJUNCTION' || form.type === 'CONJUNCTION' || form.type === 'BICONDITIONAL') {
        extract(form.left);
        extract(form.right);
      }
    };
    
    available.forEach(extract);
    extract(target);
    
    return Array.from(vars);
  }

  /**
   * Check if two structural forms are equal
   */
  private structurallyEqual(a: StructuralForm, b: StructuralForm): boolean {
    if (a.type !== b.type) return false;

    switch (a.type) {
      case 'ATOM':
        return b.type === 'ATOM' && a.symbol === b.symbol;
      case 'PREDICATE':  // VV.68 Site 3c exhaustiveness — predicate equality is by full `symbol` string (predicate-name + arg list); no cross-type matching (PREDICATE only equals PREDICATE)
        return b.type === 'PREDICATE' && a.symbol === b.symbol;
      case 'NEGATION':
        return b.type === 'NEGATION' && this.structurallyEqual(a.inner, b.inner);
      case 'IMPLICATION':
        return b.type === 'IMPLICATION' &&
               this.structurallyEqual(a.antecedent, b.antecedent) &&
               this.structurallyEqual(a.consequent, b.consequent);
      case 'DISJUNCTION':
      case 'CONJUNCTION':
      case 'BICONDITIONAL':
        return b.type === a.type &&
               this.structurallyEqual(a.left, (b as any).left) &&
               this.structurallyEqual(a.right, (b as any).right);
      case 'UNKNOWN':
        return b.type === 'UNKNOWN' && a.raw === b.raw;
      default:
        return false;
    }
  }

  /**
   * Generate human-readable explanation of the gap
   */
  private generateExplanation(available: StructuralForm[], target: StructuralForm, pattern: GapPattern): string {
    const availableDesc = available.map(f => this.describeForm(f)).join(', ');
    const targetDesc = this.describeForm(target);
    
    let ruleDesc = '';
    switch (pattern.transformationType) {
      case 'DETACHMENT':
        ruleDesc = 'a detachment rule to extract consequent from implication';
        break;
      case 'INVERSION':
        ruleDesc = 'an inversion rule to derive negation via contraposition';
        break;
      case 'COMPOSITION':
        ruleDesc = 'a composition rule to chain implications';
        break;
      case 'ELIMINATION':
        ruleDesc = 'an elimination rule to eliminate disjunct';
        break;
      case 'CASE_ANALYSIS':
        ruleDesc = 'a case-analysis rule to merge disjunctive branches that share a consequent';
        break;
      default:
        ruleDesc = 'an unknown transformation';
    }
    
    return `Have [${availableDesc}], need [${targetDesc}]. Missing ${ruleDesc}.`;
  }

  /**
   * Describe a structural form in human terms
   */
  private describeForm(form: StructuralForm): string {
    switch (form.type) {
      case 'ATOM':
      case 'PREDICATE':  // VV.68 Site 3c exhaustiveness — predicate symbol carries the full `P(a)` string; render as-is
        return form.symbol;
      case 'FALSUM':
        return '⊥';
      case 'NEGATION':
        return `¬${this.describeForm(form.inner)}`;
      case 'IMPLICATION':
        return `${this.describeForm(form.antecedent)}→${this.describeForm(form.consequent)}`;
      case 'DISJUNCTION':
        return `${this.describeForm(form.left)}∨${this.describeForm(form.right)}`;
      case 'CONJUNCTION':
        return `${this.describeForm(form.left)}∧${this.describeForm(form.right)}`;
      case 'BICONDITIONAL':
        return `${this.describeForm(form.left)}↔${this.describeForm(form.right)}`;
      case 'UNKNOWN':
        return form.raw;
    }
  }

  /**
   * Assess confidence in the gap analysis
   */
  private assessConfidence(pattern: GapPattern): number {
    if (pattern.transformationType === 'UNKNOWN') return 0.3;
    if (pattern.constraints.length === 0) return 0.5;
    return 0.9;
  }

  // =============================================================================
  // PUBLIC UTILITIES
  // =============================================================================

  /**
   * Get all gaps that have been identified (for learning/analysis)
   */
  getGapHistory(): GapSpec[] {
    return [...this.gapHistory];
  }

  /**
   * Find similar gaps (for pattern recognition)
   */
  findSimilarGaps(gapSpec: GapSpec): GapSpec[] {
    return this.gapHistory.filter(g => 
      g.gapId !== gapSpec.gapId &&
      g.gapPattern.transformationType === gapSpec.gapPattern.transformationType
    );
  }

  /**
   * Serialize a gap pattern for use as mutation target
   */
  serializePattern(pattern: GapPattern): string {
    return JSON.stringify({
      inputs: pattern.inputPatterns,
      output: pattern.outputPattern,
      type: pattern.transformationType,
      vars: pattern.variables
    });
  }

  /**
   * Create a proof attempt from raw problem data
   */
  createProofAttempt(
    problemId: string,
    premises: string[],
    target: string,
    derivedFacts: string[] = [],
    stepsAttempted: AttemptedStep[] = []
  ): ProofAttempt {
    return {
      problemId,
      premises,
      target,
      derivedFacts,
      stepsAttempted,
      stuckPoint: {
        goal: target,
        available: [...premises, ...derivedFacts],
        blockingReason: {
          type: 'NO_APPLICABLE_RULE',
          available: [...premises, ...derivedFacts],
          needed: target
        }
      }
    };
  }
}

// =============================================================================
// EXPORTS
// =============================================================================

/**
 * Public structural-equality check for two formula STRINGS.
 * Parses both via `parseToForm` (paren-aware AST parser) and compares the
 * resulting `StructuralForm` ASTs recursively.
 *
 * QA-044 fix, 2026-04-29. Used by `discoveryLoop.runRound` STRUCTURAL_SYNTHESIS
 * fallback (Gap #24) to validate that the synthesized program's interpreter
 * output is structurally equivalent to the goal — replacing the prior strict
 * string equality which falsely rejected logically-equivalent outputs that
 * differ in surface paren convention (e.g. `A∧B∧C` vs `A∧(B∧C)` — both parse
 * to `CONJ(A, CONJ(B, C))` under right-associativity).
 *
 * Soundness asymmetry (NEGATE on premise atom: `[A] ⊭ ¬A`) is preserved by
 * the downstream Z3 `verifyDerivation` check, which still runs after this
 * structural-equality gate; the gate just no longer rejects valid outputs.
 *
 * Note: this is NOT a logical-equivalence check (e.g. doesn't recognize
 * commutativity, De Morgan, double-negation elimination, etc.) — only AST
 * equality after paren-aware parsing. The downstream Z3 verifyDerivation is
 * the authoritative check for logical entailment.
 */
export function formulasStructurallyEqual(a: string, b: string): boolean {
  if (a === b) return true;  // fast path: byte-equal strings
  const ga = new GapAnalyzer();
  const formA = ga.parseToForm(a);
  const formB = ga.parseToForm(b);
  // structurallyEqual is a private method on GapAnalyzer; access via cast.
  // Inlining the recursion here would duplicate the logic; the cast is a
  // minimal API hole that keeps the recursion in one place.
  return (ga as any).structurallyEqual(formA, formB);
}

export default GapAnalyzer;

// For CommonJS compatibility
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { GapAnalyzer, formulasStructurallyEqual };
}
