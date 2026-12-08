/**
 * ECN Targeted Mutator
 * 
 * Takes a GapSpec from the GapAnalyzer and generates candidate rules
 * that could fill that specific gap.
 * 
 * This is NOT random mutation. It's targeted synthesis based on the
 * structural pattern of what's missing.
 * 
 * The key insight: The gap pattern tells us the SHAPE of the rule we need.
 * We don't search randomly - we construct candidates that match the shape.
 */

import {
  GapSpec,
  GapPattern,
  PatternTemplate,
  TransformationType,
  StructuralForm,
  StructuralConstraints,
  formulasStructurallyEqual
} from './gapAnalyzer';

import {
  ProgramEnumerator,
  ProgramInterpreter,
  CandidateProgram,
  ProgramExpr,
  FormType,
  PrimitivePowerProfile,
  inferFormType,
  interpreter,
  getUsedInputs,
  getUsedVariables,
  usesBindings,
  unifyPatterns,
  Bindings,
  findTopLevelImplicationSplit,
  findTopLevelBinarySplitExported
} from './primitiveDSL';

// =============================================================================
// CANDIDATE RULE - What we generate
// =============================================================================

export interface CandidateRule {
  // Unique identifier
  ruleId: string;
  
  // Human-readable name (generated or assigned)
  name: string;
  
  // The gap this rule was created to fill
  sourceGapId: string;
  
  // Input patterns this rule matches
  inputPatterns: PatternTemplate[];
  
  // Output pattern this rule produces
  outputPattern: PatternTemplate;
  
  // The transformation logic (symbolic)
  transformation: RuleTransformation;
  
  // Confidence in this candidate
  confidence: number;
  
  // Has this been verified against the original problem?
  verified: boolean;
  
  // Has this been tested for generalization?
  generalizationTested: boolean;
  generalizationScore: number;
  
  // Metadata
  createdAt: number;
  problemsSolved: string[];
  problemsFailed: string[];

  /**
   * Generator-information receipt. This prevents bounded program synthesis
   * or template retrieval from being relabelled as semantic origination.
   */
  generationProvenance?: {
    mode: 'template-retrieval' | 'bounded-program-synthesis' | 'heuristic-template';
    claimTier: 'T0-template-retrieval' | 'T1-silhouette-program-synthesis' | 'T2-target-conditioned-relation-synthesis';
    namedRuleSilhouetteAvailable: boolean;
    targetAvailable: true;
    primitivePowerProfile: PrimitivePowerProfile;
  };

  /** Separated measurement axes; negative controls never inflate transfer. */
  generalizationEvidence?: CandidateGeneralizationEvidence;
}

export interface CandidateGeneralizationEvidence {
  scope: 'alpha-invariance-only';
  birthCorrect: boolean | null;
  alphaInvariance: { passed: number; total: number; rate: number };
  structuralTransfer: null;
  negativeSpecificity: { passed: number; total: number; rate: number | null };
  distractorRobustness: null;
  premiseOrderRobustness: null;
  representationTransfer: null;
  verification: 'exact' | 'structural-only';
}

export interface RuleTransformation {
  // The type of transformation (for reporting/logging, NOT for execution selection)
  type: TransformationType;
  
  // How to map input variables to output
  variableMapping: Map<string, string>;
  
  // The symbolic "recipe" for the transformation (legacy Path A)
  recipe: TransformationRecipe;
  
  // PATH B: Enumerated program from primitive DSL
  // If present, this is executed instead of using type-based switching
  program?: ProgramExpr;
  
  // Human-readable representation of the program
  programString?: string;
}

export type TransformationRecipe = 
  | { action: 'EXTRACT'; from: string; part: 'CONSEQUENT' | 'ANTECEDENT' | 'LEFT' | 'RIGHT' | 'INNER' }
  | { action: 'NEGATE'; target: string }
  | { action: 'COMPOSE'; first: string; second: string; link: string }
  | { action: 'ELIMINATE'; from: string; eliminated: string }
  | { action: 'CONSTRUCT'; template: PatternTemplate; bindings: Map<string, string> };

// =============================================================================
// CONFIGURATION
// =============================================================================

/**
 * Maximum premise count for UNKNOWN-pattern enumeration. Above this,
 * the synthesis pipeline skips enumeration and returns null, causing
 * natural fall-through to subgoal extension (Tier 3).
 *
 * Per ECN_UNKNOWN_GUARD_DESIGN.md: threshold of 8 chosen so that
 * worst-case arity-3 enumeration (8³ = 512) remains bounded, and
 * arity-2 (8² = 64) matches the existing MAX_COMBOS cap.
 *
 * Do NOT tune this value without authorization.
 */
const UNKNOWN_PREMISE_LIMIT = 8;

export interface MutatorConfig {
  /**
   * ENUM_ONLY mode: If true, the mutator returns no candidate when enumeration
   * does not find a working program, instead of falling back to a catalogue.
   *
   * This establishes bounded program synthesis without template fallback.
   * It does not establish semantic-family origination.
   *
   * Can also be set via ENUM_ONLY=true environment variable.
   */
  enumOnly?: boolean;

  /**
   * Whether to log synthesis path (enumeration vs template)
   */
  logSynthesisPath?: boolean;

  /**
   * Whether to activate the UNKNOWN pattern guard.
   *
   * When true: synthesizeFromPattern returns null immediately if the gap
   * pattern type is UNKNOWN AND premiseCount > UNKNOWN_PREMISE_LIMIT (= 8).
   * Returning null causes natural fall-through to Tier 3 subgoal extension.
   *
   * When false (default): existing behavior preserved (UNKNOWN patterns
   * proceed to enumeration, which may be unbounded).
   *
   * See ECN_UNKNOWN_GUARD_DESIGN.md for rationale and impact.
   */
  enableUnknownPatternGuard?: boolean;

  /**
   * Candidate-grammar power. Relation-origination experiments should use
   * `compositional-core`; historical guided recovery defaults to `legacy-full`.
   */
  primitivePowerProfile?: PrimitivePowerProfile;
}

// =============================================================================
// THE TARGETED MUTATOR
// =============================================================================

export class TargetedMutator {
  private candidateHistory: CandidateRule[] = [];
  private ruleCounter = 0;
  private enumOnly: boolean;
  private logSynthesisPath: boolean;
  private enableUnknownPatternGuard: boolean;
  private readonly programEnumerator: ProgramEnumerator;

  // Track synthesis statistics
  private stats = {
    enumSuccesses: 0,
    enumFailures: 0,
    templateFallbacks: 0,
    totalAttempts: 0,
    unknownPatternGuardFires: 0
  };

  constructor(config: MutatorConfig = {}) {
    // Check environment variable first, then config
    this.enumOnly = process.env.ENUM_ONLY === 'true' || config.enumOnly || false;
    this.logSynthesisPath = config.logSynthesisPath ?? true;
    // UNKNOWN guard: env var fallback (same pattern as ENUM_ONLY) so tests can
    // toggle without modifying every call site. Default false.
    this.enableUnknownPatternGuard = process.env.UNKNOWN_GUARD === 'true' ||
                                      config.enableUnknownPatternGuard || false;
    this.programEnumerator = new ProgramEnumerator(
      config.primitivePowerProfile ?? 'legacy-full',
    );

    if (this.enumOnly) {
      console.log('⚠️  ENUM_ONLY mode enabled: template and heuristic catalogues are disabled');
    }
    if (this.enableUnknownPatternGuard) {
      console.log(`🛡️  UNKNOWN pattern guard enabled (premise limit = ${UNKNOWN_PREMISE_LIMIT})`);
    }
  }

  /**
   * UNKNOWN PATTERN GUARD: returns true if the gap pattern is UNKNOWN
   * AND the input size exceeds the safe threshold.
   *
   * When true, synthesizeFromPattern returns null immediately (skipping
   * enumeration), causing fall-through to Tier 3 subgoal extension.
   *
   * Per ECN_UNKNOWN_GUARD_DESIGN.md.
   */
  private shouldGuardUnknownPattern(gapSpec: GapSpec): boolean {
    if (!this.enableUnknownPatternGuard) return false;
    if (gapSpec.gapPattern.transformationType !== 'UNKNOWN') return false;
    const premiseCount = gapSpec.availableRaw?.length ?? 0;
    if (premiseCount <= UNKNOWN_PREMISE_LIMIT) return false;
    return true;
  }
  
  /**
   * Get synthesis statistics
   */
  getStats() {
    return { ...this.stats };
  }
  
  /**
   * Check if running in ENUM_ONLY mode
   */
  isEnumOnly(): boolean {
    return this.enumOnly;
  }

  /**
   * Main entry point: Generate candidate rules for a gap
   */
  generateCandidates(gapSpec: GapSpec, maxCandidates: number = 5): CandidateRule[] {
    console.log(`\n🧬 TargetedMutator: Generating candidates for gap ${gapSpec.gapId}`);
    console.log(`   Pattern type: ${gapSpec.gapPattern.transformationType}`);
    
    const candidates: CandidateRule[] = [];
    
    // Strategy 1: Direct synthesis from gap pattern
    const directCandidate = this.synthesizeFromPattern(gapSpec);
    if (directCandidate) {
      candidates.push(directCandidate);
      console.log(`   ✅ Direct synthesis: ${directCandidate.name}`);
    }
    
    // Strategy 2: Variations on the direct synthesis
    if (directCandidate && candidates.length < maxCandidates) {
      const variations = this.generateVariations(directCandidate, gapSpec, maxCandidates - 1);
      candidates.push(...variations);
      console.log(`   ✅ Generated ${variations.length} variations`);
    }
    
    // Strategy 3: If direct synthesis failed, try heuristic approaches
    if (candidates.length === 0 && !this.enumOnly) {
      const heuristicCandidates = this.heuristicGeneration(gapSpec, maxCandidates);
      candidates.push(...heuristicCandidates);
      console.log(`   ⚠️ Falling back to heuristics: ${heuristicCandidates.length} candidates`);
    }
    
    // Store all candidates
    this.candidateHistory.push(...candidates);
    
    return candidates;
  }

  /**
   * Synthesize a rule directly from the gap pattern.
   * 
   * PATH B: Uses enumeration over primitive DSL when structural constraints
   * are available. Falls back to template-based synthesis otherwise.
   * 
   * ENUM_ONLY mode: if bounded synthesis fails, returns no candidate and
   * never falls through to a template or heuristic catalogue.
   */
  private synthesizeFromPattern(gapSpec: GapSpec): CandidateRule | null {
    const pattern = gapSpec.gapPattern;
    this.stats.totalAttempts++;

    // ─────── UNKNOWN PATTERN GUARD ───────
    // Per ECN_UNKNOWN_GUARD_DESIGN.md: bound enumeration on UNKNOWN patterns
    // at large input size. Returns null → natural fall-through to subgoal
    // extension (Tier 3). Default OFF; toggled by config.
    if (this.shouldGuardUnknownPattern(gapSpec)) {
      this.stats.unknownPatternGuardFires++;
      const premiseCount = gapSpec.availableRaw?.length ?? 0;
      if (this.logSynthesisPath) {
        console.log(`   🛡️  UNKNOWN_GUARDED: gap ${gapSpec.gapId} has UNKNOWN pattern with ${premiseCount} premises (> ${UNKNOWN_PREMISE_LIMIT}); skipping enumeration → Tier 3 fallthrough`);
      }
      return null;
    }
    // ─────────────────────────────────────

    // PATH B: target-conditioned bounded program synthesis over the fixed DSL.
    if (pattern.structuralConstraints) {
      const enumCandidate = this.synthesizeViaEnumeration(gapSpec, pattern.structuralConstraints);
      if (enumCandidate) {
        this.stats.enumSuccesses++;
        if (this.logSynthesisPath) {
          console.log(`   ✅ Enumeration synthesis: ${enumCandidate.name}`);
        }
        return enumCandidate;
      }
    }
    
    // ENUM_ONLY mode: terminate this proposal attempt without a candidate.
    if (this.enumOnly) {
      this.stats.enumFailures++;
      if (this.logSynthesisPath) {
        console.log(
          `   ⛔ ENUM_ONLY: no bounded program synthesized target for ${gapSpec.gapId}; `
          + `template and heuristic catalogues were not consulted`,
        );
      }
      return null;
    }
    
    // FALLBACK: Use template-based synthesis (Path A)
    this.stats.templateFallbacks++;
    
    let transformation: RuleTransformation | null = null;
    let name = '';
    
    switch (pattern.transformationType) {
      case 'DETACHMENT':
        transformation = this.buildDetachmentRule(pattern);
        name = `Detachment_${this.ruleCounter}`;
        break;
        
      case 'INVERSION':
        transformation = this.buildInversionRule(pattern);
        name = `Inversion_${this.ruleCounter}`;
        break;
        
      case 'COMPOSITION':
        transformation = this.buildCompositionRule(pattern);
        name = `Composition_${this.ruleCounter}`;
        break;
        
      case 'ELIMINATION':
        transformation = this.buildEliminationRule(pattern);
        name = `Elimination_${this.ruleCounter}`;
        break;
        
      case 'INTRODUCTION':
        transformation = this.buildIntroductionRule(pattern);
        name = `Introduction_${this.ruleCounter}`;
        break;
        
      case 'EQUIVALENCE':
        transformation = this.buildEquivalenceRule(pattern);
        name = `Equivalence_${this.ruleCounter}`;
        break;
        
      default:
        // Unknown transformation type - try generic synthesis
        transformation = this.buildGenericRule(pattern);
        name = `Generic_${this.ruleCounter}`;
    }
    
    if (!transformation) return null;
    
    this.ruleCounter++;
    if (this.logSynthesisPath) {
      console.log(`   ⚠️  Template synthesis (fallback): ${name}`);
    }
    
    return {
      ruleId: `rule_${Date.now()}_${this.ruleCounter}`,
      name,
      sourceGapId: gapSpec.gapId,
      inputPatterns: pattern.inputPatterns,
      outputPattern: pattern.outputPattern,
      transformation,
      confidence: this.assessSynthesisConfidence(pattern, transformation),
      verified: false,
      generalizationTested: false,
      generalizationScore: 0,
      createdAt: Date.now(),
      problemsSolved: [],
      problemsFailed: [],
      generationProvenance: {
        mode: 'template-retrieval',
        claimTier: 'T0-template-retrieval',
        namedRuleSilhouetteAvailable:
          gapSpec.analysisProvenance?.namedRuleSilhouetteAvailable ?? true,
        targetAvailable: true,
        primitivePowerProfile: this.programEnumerator.getPowerProfile(),
      },
    };
  }
  
  /**
   * PATH B: Synthesize via enumeration over primitive DSL.
   * 
   * Searches possible programs up to a bounded depth for a known target.
   * Provenance below distinguishes named-silhouette synthesis (T1) from
   * relation-agnostic, target-conditioned synthesis (T2).
   */
  private synthesizeViaEnumeration(
    gapSpec: GapSpec,
    constraints: StructuralConstraints
  ): CandidateRule | null {
    // Debug: Always log entry
    console.log(`   🔎 synthesizeViaEnumeration called`);
    
    // Convert constraint types to FormTypes for the enumerator
    const inputTypes = constraints.inputTypes as FormType[];
    const outputType = constraints.outputType as FormType;
    
    // Get pattern variables for VAR program generation
    // This enables semantic joins (the key for MP/MT/DS discovery)
    const variables = gapSpec.gapPattern.variables || [];
    
    // Debug: Log what we're enumerating
    console.log(`      Enumerating with inputTypes=[${inputTypes.join(', ')}], outputType=${outputType}, maxDepth=${constraints.maxDepth}`);
    console.log(`      Pattern variables: [${variables.join(', ')}]`);
    
    // Enumerate all programs up to the max depth, including VAR programs
    let programs = this.programEnumerator.enumerate(
      inputTypes,
      outputType,
      constraints.maxDepth,
      variables,
    );
    
    // Debug: Log enumerated programs
    if (this.logSynthesisPath) {
      const varPrograms = programs.filter(p => p.expr.op === 'VAR' || (p.expr.op === 'NEGATE' && (p.expr as any).target?.op === 'VAR'));
      console.log(`      Enumerated ${programs.length} programs, ${varPrograms.length} are VAR-based`);
      for (const vp of varPrograms) {
        console.log(`        - ${interpreter.programToString(vp.expr)}`);
      }
    }
    
    if (programs.length === 0) {
      return null;
    }
    
    // Get the original problem from the gap spec to test programs
    const premises = gapSpec.availableRaw;
    const target = gapSpec.targetRaw;
    
    // Sort programs by depth (prefer simpler)
    programs.sort((a, b) => a.depth - b.depth);
    
    // PATH B FIX: Filter programs by mustUseInputs constraint
    // For VAR programs, all required inputs must participate in unification
    // For direct programs, check that INPUT[i] or EXTRACT_*(INPUT[i]) is used
    const mustUseInputs = constraints.mustUseInputs || [];
    const filteredPrograms = programs.filter(p => {
      if (usesBindings(p.expr)) {
        // VAR programs: mustUseInputs is enforced during unification (all patterns must match)
        // We allow these through and rely on unification to enforce the constraint
        return true;
      } else {
        // Direct programs: check direct input usage
        const usedInputs = getUsedInputs(p.expr);
        return mustUseInputs.every(i => usedInputs.has(i));
      }
    });
    
    // Test each program to find one that produces the expected output
    let bestProgram: CandidateProgram | null = null;
    let workingBindings: Bindings | null = null;
    
    // Debug: Log what we're working with
    const hasVarPrograms = filteredPrograms.some(p => usesBindings(p.expr));
    if (hasVarPrograms && this.logSynthesisPath) {
      console.log(`      Variables available: [${variables.join(', ')}]`);
      console.log(`      Testing ${filteredPrograms.length} programs (${filteredPrograms.filter(p => usesBindings(p.expr)).length} VAR programs)`);
    }
    
    for (const program of filteredPrograms) {
      // Try all input combinations to see if any produces the target
      const inputCombos = this.getInputCombinations(premises, inputTypes);
      
      for (const inputs of inputCombos) {
        try {
          // For VAR programs, we need to unify to get bindings
          let bindings: Bindings | undefined;
          
          if (usesBindings(program.expr)) {
            // Unify the input facts against the pattern to get variable bindings
            const unificationResult = unifyPatterns(inputs, gapSpec.gapPattern.inputPatterns);
            if (!unificationResult) {
              // Debug: Log unification failures for VAR programs
              if (this.logSynthesisPath && program.expr.op === 'VAR') {
                console.log(`      Unify failed: inputs=[${inputs.join(', ')}]`);
              }
              continue; // Unification failed - try next combination
            }
            bindings = unificationResult;
            
            // Debug: Log successful unifications
            if (this.logSynthesisPath && program.expr.op === 'VAR') {
              const bindingsStr = Array.from(unificationResult.entries()).map(([k,v]) => `${k}=${v}`).join(', ');
              console.log(`      Unify success: inputs=[${inputs.join(', ')}] -> {${bindingsStr}}`);
            }
          }
          
          const result = interpreter.execute(program.expr, inputs, bindings);

          // Debug: Log VAR execution results
          if (this.logSynthesisPath && program.expr.op === 'VAR' && bindings) {
            console.log(`      VAR(${(program.expr as any).name}) => "${result}", target="${target}"`);
          }

          // QA-077 fix (2026-04-30): use paren-aware structural equality
          // instead of strict string equality. Prior `result === target`
          // silently rejected programs whose output is logically equivalent
          // to the target but uses different parenthesisation (e.g.,
          // `BUILD_CONJ(A, BUILD_CONJ(B, C))` produces `A∧(B∧C)` via
          // wrapIfCompound; target string `A∧B∧C` would fail strict equality
          // even though both parse to the same AST). Same fix shape as
          // QA-044 in discoveryLoop.ts:3752 STRUCTURAL_SYNTHESIS gate;
          // `formulasStructurallyEqual` is the existing primitive added
          // for that fix.
          if (typeof result === 'string' && formulasStructurallyEqual(result, target)) {
            bestProgram = program;
            workingBindings = bindings || null;
            console.log(`      Found working program: ${interpreter.programToString(program.expr)}`);
            break;
          }
        } catch (e) {
          // Program execution failed - try next combination
        }
      }
      
      if (bestProgram) break;
    }
    
    if (!bestProgram) {
      // No program produced the expected output
      return null;
    }
    
    this.ruleCounter++;
    const name = `Synthesized_${this.ruleCounter}`;
    
    // Convert the program to a transformation
    // Use the gap's transformation type, not inferred from program
    // (VAR programs don't have an obvious type from structure alone)
    const transformation: RuleTransformation = {
      type: gapSpec.gapPattern.transformationType,
      variableMapping: new Map(),
      recipe: { 
        action: 'CONSTRUCT', 
        template: gapSpec.gapPattern.outputPattern,
        bindings: new Map()
      },
      // PATH B: Store the enumerated program
      program: bestProgram.expr,
      programString: interpreter.programToString(bestProgram.expr)
    };
    
    return {
      ruleId: `rule_enum_${Date.now()}_${this.ruleCounter}`,
      name,
      sourceGapId: gapSpec.gapId,
      inputPatterns: gapSpec.gapPattern.inputPatterns,
      outputPattern: gapSpec.gapPattern.outputPattern,
      transformation,
      confidence: 0.8, // Enumerated candidates start with good confidence
      verified: false,
      generalizationTested: false,
      generalizationScore: 0,
      createdAt: Date.now(),
      problemsSolved: [],
      problemsFailed: [],
      generationProvenance: {
        mode: 'bounded-program-synthesis',
        claimTier: gapSpec.analysisProvenance?.mode === 'relation-agnostic'
          ? 'T2-target-conditioned-relation-synthesis'
          : 'T1-silhouette-program-synthesis',
        namedRuleSilhouetteAvailable:
          gapSpec.analysisProvenance?.namedRuleSilhouetteAvailable ?? true,
        targetAvailable: true,
        primitivePowerProfile: this.programEnumerator.getPowerProfile(),
      },
    };
  }
  
  /**
   * Get all combinations of inputs that match expected types
   */
  private getInputCombinations(premises: string[], expectedTypes: FormType[]): string[][] {
    const combinations: string[][] = [];
    
    // Group premises by type
    const byType = new Map<FormType, string[]>();
    for (const p of premises) {
      const type = inferFormType(p);
      if (!byType.has(type)) byType.set(type, []);
      byType.get(type)!.push(p);
    }
    
    if (expectedTypes.length === 2) {
      // VV.66.2 (2026-05-18): treat PREDICATE as ATOM-compatible at the
      // bucket-lookup layer. Mirror of the FALSUM-as-ATOM-compatible
      // precedent at lines 591 + 608 in the N-input branches. The
      // 2-input branch did not previously have any widening — this fix
      // adds ONLY PREDICATE widening (not FALSUM) to minimize behavior
      // change vs prior 2-input semantics. Closes OI-VV63-1 Family C
      // when combined with VV.66.1's unifyPattern ATOM_VAR widening.
      // Per PREDICATE_ATOM_COMPATIBILITY_REPORT.md Layer 2.
      const factsCompatibleWith = (exp: FormType): string[] => {
        if (exp === 'ATOM') {
          return [
            ...(byType.get('ATOM') || []),
            ...(byType.get('PREDICATE') || []),
          ];
        }
        return byType.get(exp) || [];
      };
      const type0Facts = factsCompatibleWith(expectedTypes[0]);
      const type1Facts = factsCompatibleWith(expectedTypes[1]);

      for (const f0 of type0Facts) {
        for (const f1 of type1Facts) {
          combinations.push([f0, f1]);
          // Also try reversed
          combinations.push([f1, f0]);
        }
      }
    } else if (expectedTypes.length === 1) {
      const type0Facts = byType.get(expectedTypes[0]) || [];
      for (const f0 of type0Facts) {
        combinations.push([f0]);
      }
    } else if (expectedTypes.length >= 3) {
      // Phase 3-D (OI-ECN-067, 2026-04-18): N-input case for compression gaps.
      // Pattern extractor builds positional input patterns from concrete
      // premises, so the natural combination is identity order — premises
      // passed through in their original order. This enables multi-input
      // rule synthesis (e.g., a single compression rule consuming all
      // premises of a long MP chain).
      if (premises.length === expectedTypes.length) {
        // Verify each premise's type matches the expected type at that position.
        // ANY matches anything. Special-case: ATOM expected matches FALSUM fact too
        // (FALSUM is treated as an atom-like sentinel in the type system for now).
        const typesMatch = premises.every((p, i) => {
          const t = inferFormType(p);
          const exp = expectedTypes[i];
          // VV.66.2 (2026-05-18): PREDICATE atoms are atom-like — mirror
          // of the existing FALSUM-as-ATOM precedent. Closes OI-VV63-1
          // Family C when combined with VV.66.1 + 2-input-branch widening.
          return t === exp || exp === 'ANY' ||
                 (exp === 'ATOM' && (t === 'FALSUM' || t === 'PREDICATE'));
        });
        if (typesMatch) {
          combinations.push([...premises]);
        }
      }

      // Phase 4-A (OI-ECN-067, 2026-04-18): N-input Cartesian product from type
      // buckets. Gap analyzer passes premises + derivedFacts (N may exceed
      // expectedTypes.length) and positional identity no longer works.
      // Mirrors the 2-input Cartesian logic above, generalized to arbitrary N.
      // Deduplicates premises first (gap analyzer doubles them by concatenating
      // premises + derivedFacts on fresh rounds).
      const uniquePremises = Array.from(new Set(premises));
      const typeBuckets = expectedTypes.map(t => {
        return uniquePremises.filter(p => {
          const pt = inferFormType(p);
          // VV.66.2 (2026-05-18): PREDICATE atoms are atom-like — mirror
          // of the existing FALSUM-as-ATOM precedent. This branch is the
          // primary path for Family C (premises.length > expectedTypes.length
          // after FOL hook augmentation). Closes OI-VV63-1 Family C when
          // combined with VV.66.1 unifyPattern fix + 2-input + positional
          // branch widenings.
          return pt === t || t === 'ANY' ||
                 (t === 'ATOM' && (pt === 'FALSUM' || pt === 'PREDICATE'));
        });
      });
      // Bounded Cartesian product — cap at MAX_COMBOS to avoid combinatorial
      // explosion for high-N cases with many same-typed premises.
      const MAX_COMBOS = 64;
      const recurse = (idx: number, acc: string[]): void => {
        if (combinations.length >= MAX_COMBOS) return;
        if (idx === expectedTypes.length) {
          // Ensure no duplicate positions (each premise used at most once in a tuple)
          if (new Set(acc).size === acc.length) {
            combinations.push([...acc]);
          }
          return;
        }
        for (const p of typeBuckets[idx]) {
          acc.push(p);
          recurse(idx + 1, acc);
          acc.pop();
          if (combinations.length >= MAX_COMBOS) return;
        }
      };
      recurse(0, []);
    }

    return combinations;
  }
  
  /**
   * Infer transformation type from a synthesized program
   */
  private inferTransformationType(program: CandidateProgram): TransformationType {
    const expr = program.expr;

    // Analyze the program structure to infer type
    if (expr.op === 'EXTRACT_CONSEQUENT') return 'DETACHMENT';
    if (expr.op === 'NEGATE') return 'INVERSION';
    if (expr.op === 'BUILD_IMPLICATION') return 'COMPOSITION';
    if (expr.op === 'BUILD_CONJUNCTION') return 'CONJ_INTRO';  // F4 GA-1 (2026-04-27, mirror of CONJ_ELIM clause below)
    if (expr.op === 'CONTRADICT') return 'RESOLUTION';  // L5 slice 1 (OI-ECN-066)
    if (expr.op === 'CASE_MERGE') return 'CASE_ANALYSIS';  // Phase 4-A (OI-ECN-067)
    if (expr.op === 'EXTRACT_LEFT' || expr.op === 'EXTRACT_RIGHT') {
      // Could be elimination, conjunction-elimination, or just extraction.
      // Order matters: ELIMINATION (DISJUNCTION + NEGATION inputs) must be
      // checked first to preserve the existing classification path. The
      // CONJ_ELIM branch is added 2026-04-27 (GA-1 minimal extension, F3
      // OI-022): when input is CONJUNCTION (alone — single-premise extraction),
      // classify as CONJ_ELIM. Existing DISJUNCTION/NEGATION-pair behavior
      // unchanged.
      if (program.inputTypes.includes('DISJUNCTION') && program.inputTypes.includes('NEGATION')) {
        return 'ELIMINATION';
      }
      if (program.inputTypes.includes('CONJUNCTION')) {
        return 'CONJ_ELIM';
      }
    }

    return 'UNKNOWN';
  }

  /**
   * Build a DETACHMENT rule (extracts consequent from implication)
   * Input: [X, X→Y] Output: Y
   */
  private buildDetachmentRule(pattern: GapPattern): RuleTransformation {
    // Find the implication pattern
    const implPattern = pattern.inputPatterns.find(p => p.type === 'IMPLICATION');
    
    if (!implPattern) {
      // Fallback: assume first input is atom, second is implication
      return {
        type: 'DETACHMENT',
        variableMapping: new Map([['X', 'X'], ['Y', 'Y']]),
        recipe: { action: 'EXTRACT', from: 'IMPLICATION', part: 'CONSEQUENT' }
      };
    }
    
    return {
      type: 'DETACHMENT',
      variableMapping: new Map([
        [implPattern.left?.variable || 'X', implPattern.left?.variable || 'X'],
        [implPattern.right?.variable || 'Y', implPattern.right?.variable || 'Y']
      ]),
      recipe: { action: 'EXTRACT', from: 'IMPLICATION', part: 'CONSEQUENT' }
    };
  }

  /**
   * Build an INVERSION rule (derives negation via contraposition)
   * Input: [X→Y, ¬Y] Output: ¬X
   */
  private buildInversionRule(pattern: GapPattern): RuleTransformation {
    return {
      type: 'INVERSION',
      variableMapping: new Map([['X', 'X'], ['Y', 'Y']]),
      recipe: { action: 'NEGATE', target: 'ANTECEDENT' }
    };
  }

  /**
   * Build a COMPOSITION rule (chains implications)
   * Input: [X→Y, Y→Z] Output: X→Z
   */
  private buildCompositionRule(pattern: GapPattern): RuleTransformation {
    return {
      type: 'COMPOSITION',
      variableMapping: new Map([['X', 'X'], ['Y', 'Y'], ['Z', 'Z']]),
      recipe: { action: 'COMPOSE', first: 'IMP1', second: 'IMP2', link: 'Y' }
    };
  }

  /**
   * Build an ELIMINATION rule (removes disjunct)
   * Input: [X∨Y, ¬X] Output: Y
   */
  private buildEliminationRule(pattern: GapPattern): RuleTransformation {
    return {
      type: 'ELIMINATION',
      variableMapping: new Map([['X', 'X'], ['Y', 'Y']]),
      recipe: { action: 'ELIMINATE', from: 'DISJUNCTION', eliminated: 'LEFT' }
    };
  }

  /**
   * Build an introduction rule (adds logical structure)
   */
  private buildIntroductionRule(pattern: GapPattern): RuleTransformation {
    return {
      type: 'INTRODUCTION',
      variableMapping: new Map(pattern.variables.map(v => [v, v])),
      recipe: { 
        action: 'CONSTRUCT', 
        template: pattern.outputPattern,
        bindings: new Map(pattern.variables.map(v => [v, v]))
      }
    };
  }

  /**
   * Build an equivalence rule
   */
  private buildEquivalenceRule(pattern: GapPattern): RuleTransformation {
    return {
      type: 'EQUIVALENCE',
      variableMapping: new Map(pattern.variables.map(v => [v, v])),
      recipe: { 
        action: 'CONSTRUCT', 
        template: pattern.outputPattern,
        bindings: new Map(pattern.variables.map(v => [v, v]))
      }
    };
  }

  /**
   * Build a generic rule when we don't know the transformation type
   */
  private buildGenericRule(pattern: GapPattern): RuleTransformation {
    return {
      type: 'UNKNOWN',
      variableMapping: new Map(pattern.variables.map(v => [v, v])),
      recipe: { 
        action: 'CONSTRUCT', 
        template: pattern.outputPattern,
        bindings: new Map(pattern.variables.map(v => [v, v]))
      }
    };
  }

  /**
   * Generate variations on a candidate rule
   */
  private generateVariations(
    baseCandidate: CandidateRule, 
    gapSpec: GapSpec,
    maxVariations: number
  ): CandidateRule[] {
    const variations: CandidateRule[] = [];
    
    // Variation 1: Commutative version (swap input order)
    if (baseCandidate.inputPatterns.length === 2) {
      const commutativeVar = this.createCommutativeVariation(baseCandidate);
      if (commutativeVar) variations.push(commutativeVar);
    }
    
    // Variation 2: Contrapositive version (for implications)
    if (baseCandidate.transformation.type === 'DETACHMENT' || 
        baseCandidate.transformation.type === 'INVERSION') {
      const contrapositiveVar = this.createContrapositiveVariation(baseCandidate);
      if (contrapositiveVar) variations.push(contrapositiveVar);
    }
    
    return variations.slice(0, maxVariations);
  }

  /**
   * Create a commutative variation (swap input order)
   */
  private createCommutativeVariation(base: CandidateRule): CandidateRule | null {
    if (base.inputPatterns.length !== 2) return null;
    
    this.ruleCounter++;
    
    return {
      ...base,
      ruleId: `rule_${Date.now()}_${this.ruleCounter}`,
      name: `${base.name}_commuted`,
      inputPatterns: [base.inputPatterns[1], base.inputPatterns[0]],
      confidence: base.confidence * 0.9, // Slightly lower confidence for variation
      verified: false,
      generalizationTested: false,
      generalizationScore: 0,
      createdAt: Date.now(),
      problemsSolved: [],
      problemsFailed: []
    };
  }

  /**
   * Create a contrapositive variation
   */
  private createContrapositiveVariation(base: CandidateRule): CandidateRule | null {
    this.ruleCounter++;
    
    // For a detachment rule, create an inversion variant
    // For an inversion rule, create a detachment variant
    const newType = base.transformation.type === 'DETACHMENT' ? 'INVERSION' : 'DETACHMENT';
    
    return {
      ...base,
      ruleId: `rule_${Date.now()}_${this.ruleCounter}`,
      name: `${base.name}_contrapositive`,
      transformation: {
        ...base.transformation,
        type: newType as TransformationType
      },
      confidence: base.confidence * 0.8,
      verified: false,
      generalizationTested: false,
      generalizationScore: 0,
      createdAt: Date.now(),
      problemsSolved: [],
      problemsFailed: []
    };
  }

  /**
   * Heuristic generation when direct synthesis fails
   */
  private heuristicGeneration(gapSpec: GapSpec, maxCandidates: number): CandidateRule[] {
    const candidates: CandidateRule[] = [];
    const pattern = gapSpec.gapPattern;
    
    // Heuristic 1: Try all standard transformation types
    const standardTypes: TransformationType[] = [
      'DETACHMENT', 'INVERSION', 'COMPOSITION', 'ELIMINATION'
    ];
    
    for (const type of standardTypes) {
      if (candidates.length >= maxCandidates) break;
      
      this.ruleCounter++;
      
      const candidate: CandidateRule = {
        ruleId: `rule_heuristic_${Date.now()}_${this.ruleCounter}`,
        name: `Heuristic_${type}_${this.ruleCounter}`,
        sourceGapId: gapSpec.gapId,
        inputPatterns: pattern.inputPatterns,
        outputPattern: pattern.outputPattern,
        transformation: {
          type,
          variableMapping: new Map(pattern.variables.map(v => [v, v])),
          recipe: { 
            action: 'CONSTRUCT', 
            template: pattern.outputPattern,
            bindings: new Map(pattern.variables.map(v => [v, v]))
          }
        },
        confidence: 0.3, // Low confidence for heuristic
        verified: false,
        generalizationTested: false,
        generalizationScore: 0,
        createdAt: Date.now(),
        problemsSolved: [],
        problemsFailed: [],
        generationProvenance: {
          mode: 'heuristic-template',
          claimTier: 'T0-template-retrieval',
          namedRuleSilhouetteAvailable:
            gapSpec.analysisProvenance?.namedRuleSilhouetteAvailable ?? true,
          targetAvailable: true,
          primitivePowerProfile: this.programEnumerator.getPowerProfile(),
        },
      };
      
      candidates.push(candidate);
    }
    
    return candidates;
  }

  /**
   * Assess confidence in a synthesized transformation
   */
  private assessSynthesisConfidence(pattern: GapPattern, transformation: RuleTransformation): number {
    let confidence = 0.5; // Base confidence
    
    // Higher confidence if transformation type matches pattern type
    if (transformation.type === pattern.transformationType) {
      confidence += 0.3;
    }
    
    // Higher confidence if we have constraints to validate against
    if (pattern.constraints.length > 0) {
      confidence += 0.1;
    }
    
    // Lower confidence for unknown transformation types
    if (transformation.type === 'UNKNOWN') {
      confidence = 0.3;
    }
    
    return Math.min(confidence, 1.0);
  }

  // =============================================================================
  // RULE APPLICATION - Try applying a candidate rule
  // =============================================================================

  /**
   * Try to apply a candidate rule to inputs and produce output
   */
  applyRule(rule: CandidateRule, inputs: string[]): { success: boolean; output: string | null; reason: string } {
    // Parse inputs into structural forms
    // This is a simplified version - full implementation would do proper unification
    
    if (inputs.length !== rule.inputPatterns.length) {
      return { 
        success: false, 
        output: null, 
        reason: `Expected ${rule.inputPatterns.length} inputs, got ${inputs.length}` 
      };
    }
    
    // Try to match inputs to patterns and extract variable bindings
    const bindings = this.matchInputsToPatterns(inputs, rule.inputPatterns);
    
    if (!bindings) {
      return { 
        success: false, 
        output: null, 
        reason: 'Inputs do not match expected patterns' 
      };
    }
    
    // Apply the transformation to produce output
    const output = this.applyTransformation(rule.transformation, bindings);
    
    if (!output) {
      return { 
        success: false, 
        output: null, 
        reason: 'Transformation failed to produce output' 
      };
    }
    
    return { success: true, output, reason: 'Rule applied successfully' };
  }

  /**
   * Match concrete inputs to pattern templates and extract bindings
   */
  private matchInputsToPatterns(
    inputs: string[], 
    patterns: PatternTemplate[]
  ): Map<string, string> | null {
    const bindings = new Map<string, string>();
    
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i];
      const pattern = patterns[i];
      
      const matched = this.matchSinglePattern(input, pattern, bindings);
      if (!matched) return null;
    }
    
    return bindings;
  }

  /**
   * Match a single input to a pattern and update bindings
   */
  private matchSinglePattern(
    input: string, 
    pattern: PatternTemplate, 
    bindings: Map<string, string>
  ): boolean {
    switch (pattern.type) {
      case 'ATOM_VAR':
        // Match any atom to this variable
        if (pattern.variable) {
          const existing = bindings.get(pattern.variable);
          if (existing && existing !== input) return false;
          bindings.set(pattern.variable, input);
        }
        return true;
        
      case 'NEGATION':
        if (!input.startsWith('¬')) return false;
        const inner = input.substring(1);
        return pattern.inner ? this.matchSinglePattern(inner, pattern.inner, bindings) : true;
        
      case 'IMPLICATION': {
        // Theme A consolidation, QA-005 (2026-04-29). Pre-fix the regex
        // `/^(.+)→(.+)$/` was GREEDY paren-unaware (.+ matches as much as
        // possible), which grabbed the LAST `→` regardless of paren depth.
        // Structurally worse than the non-greedy variant fixed elsewhere.
        // Uses paren-aware `findTopLevelImplicationSplit`.
        const implSplit = findTopLevelImplicationSplit(input);
        if (!implSplit) return false;
        const leftOk = pattern.left ? this.matchSinglePattern(implSplit.ant, pattern.left, bindings) : true;
        const rightOk = pattern.right ? this.matchSinglePattern(implSplit.cons, pattern.right, bindings) : true;
        return leftOk && rightOk;
      }

      case 'DISJUNCTION': {
        // Theme A consolidation, QA-005 DISJ site (2026-04-29). Same fix shape.
        const disjSplit = findTopLevelBinarySplitExported(input);
        if (!disjSplit || disjSplit.op !== '∨') return false;
        const dLeftOk = pattern.left ? this.matchSinglePattern(disjSplit.left, pattern.left, bindings) : true;
        const dRightOk = pattern.right ? this.matchSinglePattern(disjSplit.right, pattern.right, bindings) : true;
        return dLeftOk && dRightOk;
      }

      case 'CONJUNCTION': {
        // Theme A consolidation, QA-005 CONJ site (2026-04-29). Same fix shape.
        const conjSplit = findTopLevelBinarySplitExported(input);
        if (!conjSplit || conjSplit.op !== '∧') return false;
        const cLeftOk = pattern.left ? this.matchSinglePattern(conjSplit.left, pattern.left, bindings) : true;
        const cRightOk = pattern.right ? this.matchSinglePattern(conjSplit.right, pattern.right, bindings) : true;
        return cLeftOk && cRightOk;
      }
        
      case 'ANY':
        if (pattern.variable) {
          bindings.set(pattern.variable, input);
        }
        return true;
        
      default:
        return false;
    }
  }

  /**
   * Apply transformation recipe to produce output
   */
  private applyTransformation(
    transformation: RuleTransformation, 
    bindings: Map<string, string>
  ): string | null {
    const recipe = transformation.recipe;
    
    switch (recipe.action) {
      case 'EXTRACT':
        // Extract a part from a bound variable
        return bindings.get(recipe.part === 'CONSEQUENT' ? 'Y' : 'X') || null;
        
      case 'NEGATE':
        // Negate a bound variable
        const target = bindings.get('X');
        return target ? `¬${target}` : null;
        
      case 'COMPOSE':
        // Compose two implications
        const x = bindings.get('X');
        const z = bindings.get('Z');
        return (x && z) ? `${x}→${z}` : null;
        
      case 'ELIMINATE':
        // Return the non-eliminated disjunct
        return bindings.get(recipe.eliminated === 'LEFT' ? 'Y' : 'X') || null;
        
      case 'CONSTRUCT':
        // Build output from template and bindings
        return this.constructFromTemplate(recipe.template, bindings);
        
      default:
        return null;
    }
  }

  /**
   * Construct output string from a pattern template and bindings
   */
  private constructFromTemplate(template: PatternTemplate, bindings: Map<string, string>): string | null {
    switch (template.type) {
      case 'ATOM_VAR':
        return template.variable ? (bindings.get(template.variable) || null) : null;
        
      case 'NEGATION':
        const inner = template.inner ? this.constructFromTemplate(template.inner, bindings) : null;
        return inner ? `¬${inner}` : null;
        
      case 'IMPLICATION':
        const left = template.left ? this.constructFromTemplate(template.left, bindings) : null;
        const right = template.right ? this.constructFromTemplate(template.right, bindings) : null;
        return (left && right) ? `${left}→${right}` : null;
        
      case 'DISJUNCTION':
        const dLeft = template.left ? this.constructFromTemplate(template.left, bindings) : null;
        const dRight = template.right ? this.constructFromTemplate(template.right, bindings) : null;
        return (dLeft && dRight) ? `${dLeft}∨${dRight}` : null;
        
      case 'CONJUNCTION':
        const cLeft = template.left ? this.constructFromTemplate(template.left, bindings) : null;
        const cRight = template.right ? this.constructFromTemplate(template.right, bindings) : null;
        return (cLeft && cRight) ? `${cLeft}∧${cRight}` : null;
        
      default:
        return null;
    }
  }

  // =============================================================================
  // VERIFICATION AND GENERALIZATION
  // =============================================================================

  /**
   * Mark a candidate as verified (solved the original problem)
   */
  markVerified(ruleId: string, problemId: string): void {
    const candidate = this.candidateHistory.find(c => c.ruleId === ruleId);
    if (candidate) {
      candidate.verified = true;
      candidate.problemsSolved.push(problemId);
    }
  }

  /**
   * Mark a candidate as failed on a problem
   */
  markFailed(ruleId: string, problemId: string): void {
    const candidate = this.candidateHistory.find(c => c.ruleId === ruleId);
    if (candidate) {
      candidate.problemsFailed.push(problemId);
    }
  }

  /**
   * Update generalization score based on testing
   */
  updateGeneralizationScore(ruleId: string, score: number): void {
    const candidate = this.candidateHistory.find(c => c.ruleId === ruleId);
    if (candidate) {
      candidate.generalizationTested = true;
      candidate.generalizationScore = score;
    }
  }

  /**
   * Get candidates that are verified and generalize well
   * These are the ones to promote to primitives
   */
  getPromotionCandidates(minGeneralizationScore: number = 0.8): CandidateRule[] {
    return this.candidateHistory.filter(c => 
      c.verified && 
      c.generalizationTested && 
      c.generalizationScore >= minGeneralizationScore
    );
  }

  /**
   * Get all candidate history (for analysis)
   */
  getCandidateHistory(): CandidateRule[] {
    return [...this.candidateHistory];
  }
}

// =============================================================================
// EXPORTS
// =============================================================================

export default TargetedMutator;

// For CommonJS compatibility
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { TargetedMutator };
}
