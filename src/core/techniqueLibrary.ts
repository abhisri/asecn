/**
 * TechniqueLibrary - The "Top-K Strategies Per Domain" Abstraction
 * 
 * This is the cultural layer of ECN: where discovered reasoning techniques
 * are stored, versioned, and maintained for reuse across problems.
 * 
 * Key principles:
 * 1. Techniques are DISCOVERED, not hardcoded
 * 2. Promotion requires verification + generalization testing
 * 3. Backward compatibility is enforced via regression testing
 * 4. Library is persisted and survives restarts
 */

import { CandidateRule } from './targetedMutator';
import { PatternTemplate } from './gapAnalyzer';
import { RegressionTester, RegressionSuiteResult, createSolverFromTechniques } from './regressionTester';
import { VerificationService, VerificationResult, isExactVerification } from './verificationService';
import { ProgramExpr, ProgramInterpreter, unifyPatterns } from './primitiveDSL';
import { createHash } from 'crypto';

// =============================================================================
// TYPES
// =============================================================================

export type TransformationType =
  | 'DETACHMENT'    // Extract consequent from implication
  | 'INVERSION'     // Derive negation via contraposition
  | 'COMPOSITION'   // Chain implications
  | 'ELIMINATION'   // Remove disjunct
  | 'INTRODUCTION'  // Add structure
  | 'EQUIVALENCE'   // Bidirectional transform
  | 'RESOLUTION'    // Resolve clauses with complementary literals (L5) — added c-lite 2026-04-17
  | 'CASE_ANALYSIS' // From X∨Y, X→Z, Y→Z derive Z — added Phase 4-A 2026-04-18
  | 'CONJ_ELIM'     // From X∧Y derive X (or Y) — added GA-1 minimal extension 2026-04-27 (F3 OI-022)
  | 'CONJ_INTRO'    // From X, Y derive X∧Y — added GA-1 minimal extension 2026-04-27 (F4 OI-022)
  | 'CONSTR_DILEMMA' // From X∨Y, X→Z, Y→W derive Z∨W — added GA-1 minimal extension 2026-04-27 (F5 OI-022)
  | 'UNKNOWN';

export interface TechniqueTemplate {
  /** Unique identifier */
  id: string;
  
  /** Human-readable name (auto-generated, not rule labels like "MP") */
  name: string;
  
  /** Domain this technique belongs to */
  domain: string;
  
  /** Version number (incremented on updates) */
  version: number;
  
  /** What transformation this performs (for reporting/logging only, NOT for execution selection) */
  transformationType: TransformationType;
  
  /** Input pattern templates (using variables X, Y, Z) */
  inputPatterns: PatternTemplate[];
  
  /** Output pattern template */
  outputPattern: PatternTemplate;
  
  /** The actual transformation logic (legacy Path A) */
  transform: TechniqueTransform;
  
  /** 
   * PATH B: Enumerated program from primitive DSL.
   * If present, this is executed instead of using transformationType switching.
   * This is the key to making "discovered from primitives" defensible.
   */
  program?: ProgramExpr;
  
  /** Human-readable representation of the program */
  programString?: string;

  /**
   * Promotion-minted binding between the declared pattern contract and the
   * executable program. Imported executable techniques without a current,
   * matching receipt are quarantined rather than activated.
   */
  programContract?: {
    schemaVersion: 1;
    patternDigest: string;
    programDigest: string;
  };

  /** Honest scope of the evidence called "generalization" at promotion. */
  generalizationEvidence?: import('./targetedMutator').CandidateGeneralizationEvidence;

  /**
   * How the candidate was generated.  This is evidence, not decoration:
   * downstream reports must be able to distinguish a primitive enumeration
   * from a named silhouette/template fallback after the candidate has been
   * promoted and persisted.
   */
  generationProvenance?: NonNullable<import('./targetedMutator').CandidateRule['generationProvenance']>;
  
  /** When this technique was discovered */
  discoveredAt: number;
  
  /** Which problem triggered the discovery */
  originProblemId: string;
  
  /** 
   * Lineage - what prior techniques/primitives this builds on.
   * This is the "cultural transmission" record - tracks knowledge inheritance.
   */
  derivedFrom: string[];
  
  /**
   * Compression metadata: does this technique replace/compress multiple simpler ones?
   */
  replacesTechniques?: string[]; // IDs of techniques this supersedes
}

export interface TechniqueTransform {
  type: TransformationType;
  recipe: TransformRecipe;
}

export interface TransformRecipe {
  action: 'EXTRACT' | 'NEGATE' | 'COMPOSE' | 'ELIMINATE' | 'CONSTRUCT';
  sourceIndex?: number;
  targetComponent?: string;
  combineMethod?: string;
}

/**
 * Generalization statistics - tracks how well technique generalizes
 */
export interface GeneralizationStats {
  /** Overall generalization score (0-1) */
  score: number;
  
  /** Number of generalization tests run */
  testCount: number;
  
  /** Problems passed in generalization tests */
  passed: number;
  
  /** Problems failed in generalization tests */
  failed: number;
  
  /** Last generalization test timestamp */
  lastTested: number;
  
  /**
   * Test results by problem family (for analysis).
   *
   * Keep this JSON-native: library snapshots are persisted as JSON, where a
   * Map silently becomes `{}` and cannot be reconstructed after restart.
   */
  familyResults?: Record<string, { passed: number; total: number }>;

  /** `alpha-invariance-only` is local robustness, not disjoint-family transfer. */
  scope?: import('./targetedMutator').CandidateGeneralizationEvidence['scope'] | 'legacy-unspecified';
}

export interface TechniqueScore {
  /** EUCE fitness, null when that independent measurement was not performed. */
  euceScore: number | null;
  
  /** How many problems this technique has solved */
  problemsSolved: number;
  
  /** Generalization statistics (the key metric for cultural transmission) */
  generalizationStats: GeneralizationStats;
  
  /** Failure count (for demotion) */
  failureCount: number;
  
  /** Last used timestamp */
  lastUsed: number;
  
  /** Regression test results */
  regressionPassed: boolean;
  regressionLastRun: number;
  
  /** Compression score: does this replace many smaller techniques? */
  compressionScore?: number;
}

export interface TechniqueEntry {
  technique: TechniqueTemplate;
  score: TechniqueScore;
  status: 'active' | 'probation' | 'deprecated';
  /**
   * Imported knowledge is never activated from caller-supplied scores/status
   * alone. This is durable evidence, not the engine's pending authority. A
   * later, separately governed semantic-revalidation lane must transition the
   * private authority and update this evidence together.
   */
  importDisposition?: {
    kind: 'PENDING-SEMANTIC-REVALIDATION';
    programReceipt: 'MATCHED' | 'MISSING-OR-STALE' | 'NOT-APPLICABLE';
    reason: string;
  };
}

export interface LibrarySnapshot {
  domain: string;
  version: number;
  timestamp: number;
  techniques: TechniqueEntry[];
  config: LibraryConfig;
}

export class TechniqueLibraryImportError extends Error {
  constructor(
    public readonly code: 'IMPORT-NONEMPTY',
    detail: string,
  ) {
    super(`${code}: ${detail}`);
    this.name = 'TechniqueLibraryImportError';
  }
}

export interface LibraryConfig {
  /**
   * Global SAFETY VALVE only (W6a / OI-110, 2026-06-13). Retention is now
   * PER-SHAPE (see maxPerShape) — the §4 "top-N per problem shape" / SRL
   * phenotypic-taxonomy design. This high global cap exists only to guard
   * against pathological unbounded shape proliferation; it should effectively
   * never bind in normal operation. (Was 10 and GLOBAL, which conflated all
   * reasoning into one 10-slot bucket — see OI-110.)
   */
  maxTechniques: number;

  /**
   * W6a / OI-110: top-N retained PER CANONICAL SHAPE CLUSTER. Techniques of the
   * same shape (same transformationType + alpha-normalized signature) compete
   * for these slots; different shapes never evict each other. This is the real
   * anti-bloat bound (a handful of variants per problem-kind), so the library
   * grows across shapes while each cluster stays small and fast to search.
   */
  maxPerShape: number;

  /** Minimum generalization score for promotion */
  minGeneralizationScore: number;
  
  /** Minimum problems for confident scoring */
  minProblemsForConfidence: number;
  
  /** Failure threshold for demotion */
  demotionFailureThreshold: number;
  
  /** Enable duplicate merging (merge similar techniques instead of keeping both) */
  enableMerging: boolean;
  
  /** Similarity threshold for merging (0-1) */
  mergeSimilarityThreshold: number;
  
  /** Enable compression scoring (track if technique replaces multiple simpler ones) */
  enableCompressionScoring: boolean;
}

// =============================================================================
// TECHNIQUE LIBRARY
// =============================================================================

export class TechniqueLibrary {
  private techniques: Map<string, TechniqueEntry> = new Map();
  /**
   * Engine-owned quarantine authority. `importDisposition` is durable evidence
   * for observers and persistence, but it is deliberately not the authority:
   * a caller-visible field must never be able to grant execution by mutation.
   */
  readonly #pendingImportedEntries = new WeakSet<TechniqueEntry>();
  /** Import is a one-shot hydration boundary, including an empty snapshot. */
  #hasHydratedSnapshot: boolean = false;
  private domain: string;
  private version: number = 0;
  private config: LibraryConfig;
  private regressionTester: RegressionTester;
  private regressionEnabled: boolean = true;
  private lastRegressionResult: RegressionSuiteResult | null = null;
  
  // Formal verification service
  private verificationService: VerificationService;
  private formalVerificationEnabled: boolean = true;
  private lastVerificationResult: VerificationResult | null = null;
  private readonly programInterpreter = new ProgramInterpreter();
  
  constructor(domain: string, config?: Partial<LibraryConfig>) {
    this.domain = domain;
    this.config = {
      maxTechniques: 512,   // global safety valve only (W6a/OI-110); per-shape is the real cap
      maxPerShape: 10,      // top-N per canonical shape cluster (the §4 design)
      minGeneralizationScore: 0.7,
      minProblemsForConfidence: 5,
      demotionFailureThreshold: 3,
      enableMerging: true,
      mergeSimilarityThreshold: 0.95, // Higher threshold to avoid collapsing distinct techniques
      enableCompressionScoring: true,
      ...config
    };
    
    // Initialize regression tester with default suite
    this.regressionTester = new RegressionTester({
      maxAllowedDrop: 0.05,  // 5% max drop allowed
      strictMode: false,
      useCanonicalBucketing: true  // OI-ECN-034: one representative per canonical bucket per promotion
    });
    
    // Generate default regression suite for classical logic
    if (domain === 'classical_logic') {
      this.regressionTester.generateClassicalLogicSuite();
    }
    
    // Initialize formal verification service
    this.verificationService = new VerificationService({
      primaryVerifier: 'truth-table',
      timeoutMs: 5000,
      cacheResults: true,
      maxTruthTableVars: 10
    });
  }
  
  /**
   * Enable or disable formal verification
   */
  setFormalVerificationEnabled(enabled: boolean): void {
    this.formalVerificationEnabled = enabled;
  }
  
  /**
   * Get the verification service for external use
   */
  getVerificationService(): VerificationService {
    return this.verificationService;
  }
  
  /**
   * Get the last verification result
   */
  getLastVerificationResult(): VerificationResult | null {
    return this.lastVerificationResult;
  }
  
  /**
   * Enable or disable regression testing
   */
  setRegressionEnabled(enabled: boolean): void {
    this.regressionEnabled = enabled;
  }
  
  /**
   * Get the regression tester for external configuration
   */
  getRegressionTester(): RegressionTester {
    return this.regressionTester;
  }
  
  /**
   * Get the last regression result
   */
  getLastRegressionResult(): RegressionSuiteResult | null {
    return this.lastRegressionResult;
  }
  
  // ---------------------------------------------------------------------------
  // PROMOTION (from CandidateRule to Technique)
  // ---------------------------------------------------------------------------
  
  /**
   * Render a candidate's inputPatterns ⊢ outputPattern rewrite as concrete
   * formula strings by instantiating pattern metavariables with DISTINCT fresh
   * atoms — the most-general instance. For propositional schemata this is
   * exactly schema validity: the most-general instance is entailment-valid iff
   * every substitution instance is (substitution-invariance of ⊨), and shared
   * metavariables across input/output map to the SAME atom, mirroring the
   * shared-variable binding `unifyPattern` enforces at application time.
   * Returns null when any pattern falls outside the propositional fragment
   * (FORALL_VAR, assumption discharge, or a malformed node). The promotion
   * boundary refuses that result unless a future fragment-specific authority
   * is explicitly supplied; "not adjudicated" is not a passing gate.
   */
  private renderTransformEntailment(
    inputPatterns: PatternTemplate[],
    outputPattern: PatternTemplate,
  ): { premises: string[]; conclusion: string } | null {
    // A premise-free "transform" is not a standing-premise entailment: empty
    // inputPatterns signal an assumption-DISCHARGING technique (reductio /
    // conditional-proof — the discharged assumption is not a standing premise)
    // or an axiom schema. Rendering `⊢ conclusion` and demanding the conclusion
    // be a tautology is the wrong soundness test for these — their validity
    // comes from the proof system's discharge mechanism (and the Z3-gated
    // closure that admitted them), not from the output being valid-from-nothing.
    // The caller treats this as unavailable and refuses generic promotion.
    // Assumption-discharge techniques need a separate authority that binds the
    // scoped proof execution; birth theorem validity is insufficient.
    if (inputPatterns.length === 0) return null;
    const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const atomFor = new Map<string, string>();
    let next = 0;
    const mint = (): string | null => (next < LETTERS.length ? LETTERS[next++] : null);
    const render = (p: PatternTemplate): string | null => {
      switch (p.type) {
        case 'ATOM_VAR':
        case 'ANY_VAR': {
          if (p.variable === undefined) return mint();          // anonymous: independent occurrence
          const seen = atomFor.get(p.variable);
          if (seen) return seen;
          const fresh = mint();
          if (fresh === null) return null;
          atomFor.set(p.variable, fresh);
          return fresh;
        }
        case 'ANY':
          return mint();                                        // wildcard: each occurrence independent (most general)
        case 'FALSUM':
          return '⊥';
        case 'NEGATION': {
          const inner = p.inner ? render(p.inner) : null;
          return inner === null ? null : `¬(${inner})`;
        }
        case 'IMPLICATION':
        case 'DISJUNCTION':
        case 'CONJUNCTION': {
          const l = p.left ? render(p.left) : null;
          const r = p.right ? render(p.right) : null;
          if (l === null || r === null) return null;
          const op = p.type === 'IMPLICATION' ? '→' : p.type === 'DISJUNCTION' ? '∨' : '∧';
          return `(${l} ${op} ${r})`;
        }
        default:
          return null;                                          // FORALL_VAR / unknown: outside the propositional gate
      }
    };
    const premises: string[] = [];
    for (const pat of inputPatterns) {
      const rendered = render(pat);
      if (rendered === null) return null;
      premises.push(rendered);
    }
    const conclusion = render(outputPattern);
    if (conclusion === null) return null;
    return { premises, conclusion };
  }

  /**
   * Attempt to promote a verified candidate rule to a technique.
   * Returns true if promoted, false if rejected.
   *
   * Includes:
   * - FORMAL VERIFICATION (truth-table) to ensure logical soundness
   * - REGRESSION TESTING to ensure backward compatibility
   */
  async promoteCandidate(
    candidate: CandidateRule,
    generalizationScore: number,
    originProblemId: string,
    sampleProblems?: Array<{ premises: string[]; conclusion: string }>,
    generalizationTestResults?: { passed: number; total: number },
    euceScore?: number
  ): Promise<{ promoted: boolean; reason: string; techniqueId?: string; regressionResult?: RegressionSuiteResult; verificationResult?: VerificationResult }> {
    
    // Gate 1: Must be verified
    if (!candidate.verified) {
      return { promoted: false, reason: 'Candidate not verified' };
    }

    if (!Number.isFinite(generalizationScore)
        || generalizationScore < 0 || generalizationScore > 1) {
      return {
        promoted: false,
        reason: 'Generalization score must be a finite number in [0,1]',
      };
    }
    if (euceScore !== undefined
        && (!Number.isFinite(euceScore) || euceScore < 0 || euceScore > 1)) {
      return {
        promoted: false,
        reason: 'EUCE score must be absent or a finite number in [0,1]',
      };
    }
    
    // Gate 2: Must pass generalization threshold
    if (generalizationScore < this.config.minGeneralizationScore) {
      return { 
        promoted: false, 
        reason: `Generalization score ${(generalizationScore * 100).toFixed(0)}% below threshold ${(this.config.minGeneralizationScore * 100).toFixed(0)}%`
      };
    }

    // The score is evidence-derived, not a caller assertion. A zero-test or
    // inconsistent receipt cannot satisfy promotion.
    if (!generalizationTestResults
        || !Number.isSafeInteger(generalizationTestResults.total)
        || !Number.isSafeInteger(generalizationTestResults.passed)
        || generalizationTestResults.total <= 0
        || generalizationTestResults.passed < 0
        || generalizationTestResults.passed > generalizationTestResults.total) {
      return {
        promoted: false,
        reason: 'Generalization evidence missing or malformed (requires finite integer passed/total with total > 0)',
      };
    }
    const measuredGeneralization = generalizationTestResults.passed / generalizationTestResults.total;
    if (Math.abs(measuredGeneralization - generalizationScore) > 1e-9) {
      return {
        promoted: false,
        reason: `Generalization score is not evidence-derived: declared=${generalizationScore}, measured=${measuredGeneralization}`,
      };
    }
    if (this.formalVerificationEnabled && (!sampleProblems || sampleProblems.length === 0)) {
      return { promoted: false, reason: 'Formal-verification samples missing (promotion fails closed)' };
    }
    
    // Create generalization stats from ACTUAL test results (not fake math)
    // If test results provided, use them; otherwise initialize with score only
    const generalizationStats: GeneralizationStats = generalizationTestResults
      ? {
          score: generalizationScore,
          testCount: generalizationTestResults.total,
          passed: generalizationTestResults.passed,
          failed: generalizationTestResults.total - generalizationTestResults.passed,
          lastTested: Date.now(),
          scope: candidate.generalizationEvidence?.scope ?? 'legacy-unspecified',
        }
      : {
          // Fallback: if no test results provided, initialize with score only
          // This should only happen in tests or legacy code paths
          score: generalizationScore,
          testCount: 0,
          passed: 0,
          failed: 0,
          lastTested: Date.now(),
          scope: candidate.generalizationEvidence?.scope ?? 'legacy-unspecified',
        };
    
    // Gate 3: FORMAL VERIFICATION - ensure logical soundness
    if (this.formalVerificationEnabled && sampleProblems && sampleProblems.length > 0) {
      const verifyResult = await this.verificationService.verifyTechnique(
        // Create a temporary technique for verification
        {
          id: 'temp',
          name: candidate.name,
          domain: this.domain,
          version: 1,
          transformationType: candidate.transformation.type as TransformationType,
          inputPatterns: candidate.inputPatterns,
          outputPattern: candidate.outputPattern,
          transform: {
            type: candidate.transformation.type as TransformationType,
            recipe: candidate.transformation.recipe
          },
          discoveredAt: Date.now(),
          originProblemId,
          derivedFrom: []
        },
        sampleProblems
      );
      
      this.lastVerificationResult = verifyResult.results[0] || null;

      if (!verifyResult.allValid || verifyResult.results.some((r) => !isExactVerification(r))) {
        console.log(`\n⚠️ FORMAL VERIFICATION FAILED: "${candidate.name}"`);
        console.log(`   Pass rate: ${(verifyResult.passRate * 100).toFixed(1)}%`);
        return {
          promoted: false,
          reason: `Formal verification failed: ${(verifyResult.passRate * 100).toFixed(1)}% pass rate`,
          verificationResult: this.lastVerificationResult ?? undefined
        };
      }

      console.log(`   ✅ Formal verification passed: ${(verifyResult.passRate * 100).toFixed(1)}%`);
    }

    // Gate 3b (QA-CL-007): TRANSFORM VALIDITY — verify the candidate's OWN
    // rewrite, not just caller-supplied samples. Gate 3 and the transform were
    // decoupled: every sample can be a valid derivation while the
    // inputPatterns ⊢ outputPattern rewrite the technique will actually
    // perform is something else entirely — and Gate 3 is skipped outright when
    // sampleProblems is empty (an unsound X ⊢ ¬X was promotable that way).
    // This gate needs no caller-supplied data: it instantiates the candidate's
    // patterns with distinct fresh atoms (the most-general instance) and
    // requires the rewrite to be entailment-valid. Runs whenever formal
    // verification is enabled, samples or not; the sample gate above is kept
    // unchanged. Patterns outside the propositional fragment (FORALL_VAR)
    // cannot be judged here and fall through with a logged note.
    const renderedTransform = this.formalVerificationEnabled
      ? this.renderTransformEntailment(candidate.inputPatterns, candidate.outputPattern)
      : null;
    if (this.formalVerificationEnabled) {
      const rendered = renderedTransform;
      if (rendered === null) {
        return {
          promoted: false,
          reason: 'Transform validity unavailable for this pattern fragment; no fragment-specific admission authority was supplied',
        };
      } else {
        const transformResult = await this.verificationService.verifyDerivation({
          premises: rendered.premises,
          conclusion: rendered.conclusion
        });
        if (!isExactVerification(transformResult)) {
          this.lastVerificationResult = transformResult;
          console.log(`\n⚠️ TRANSFORM VALIDITY FAILED: "${candidate.name}"`);
          console.log(`   ${rendered.premises.join(', ')} ⊬ ${rendered.conclusion} (the technique's own rewrite is not validity-preserving)`);
          return {
            promoted: false,
            reason: `Transform validity failed: the technique's own rewrite ${rendered.premises.join(', ')} ⊢ ${rendered.conclusion} is not entailment-valid`,
            verificationResult: transformResult
          };
        }
        console.log(`   ✅ Transform validity verified: ${rendered.premises.join(', ')} ⊢ ${rendered.conclusion}`);
      }
    }

    // Gate 3c: the executable program must implement the declared pattern
    // contract. Verifying only inputPatterns ⊨ outputPattern allowed a
    // candidate to declare X ⊢ X while storing NEGATE(INPUT0).
    if (this.formalVerificationEnabled && candidate.transformation.program !== undefined) {
      if (renderedTransform === null) {
        return { promoted: false, reason: 'Program/pattern binding cannot be adjudicated for this pattern fragment' };
      }
      const bindings = unifyPatterns(renderedTransform.premises, candidate.inputPatterns);
      if (bindings === null) {
        return { promoted: false, reason: 'Program/pattern binding witness does not unify with the declared inputs' };
      }
      const produced = this.programInterpreter.execute(
        candidate.transformation.program,
        renderedTransform.premises,
        bindings,
      );
      if (produced === null) {
        return { promoted: false, reason: 'Program/pattern binding failed: executable produced no output on the most-general witness' };
      }
      const [forward, backward] = await Promise.all([
        this.verificationService.verifyDerivation({ premises: [produced], conclusion: renderedTransform.conclusion }),
        this.verificationService.verifyDerivation({ premises: [renderedTransform.conclusion], conclusion: produced }),
      ]);
      if (!isExactVerification(forward) || !isExactVerification(backward)) {
        return {
          promoted: false,
          reason: `Program/pattern binding failed: executable output '${produced}' is not exactly equivalent to declared output '${renderedTransform.conclusion}'`,
          verificationResult: !isExactVerification(forward) ? forward : backward,
        };
      }
    }
    
    // Create new technique (tentatively)
    const technique = this.candidateToTechnique(candidate, originProblemId);
    
    // Gate 5: REGRESSION TESTING - ensure backward compatibility
    // Only test levels we should already be able to solve (based on existing techniques)
    if (this.regressionEnabled && this.techniques.size > 0) {
      const tentativeTechniques = [...this.getActiveTechniques(), technique];
      const solver = createSolverFromTechniques(tentativeTechniques);
      
      // Determine the max level we should test based on current techniques
      // Only test regression on levels we already have capability for
      const currentMaxLevel = this.determineCapabilityLevel();
      
      const regressionResult = this.regressionTester.runRegressionForLevels(
        currentMaxLevel,
        solver,
        tentativeTechniques
      );
      
      this.lastRegressionResult = regressionResult;
      
      if (this.regressionTester.shouldBlockPromotion(regressionResult)) {
        console.log(`\n⚠️ REGRESSION BLOCKED: "${technique.name}"`);
        console.log(`   Pass rate: ${(regressionResult.passRate * 100).toFixed(1)}% (levels 0-${currentMaxLevel})`);
        console.log(`   Regressions: ${regressionResult.regressions.length}`);
        return { 
          promoted: false, 
          reason: `Regression test failed: ${(regressionResult.passRate * 100).toFixed(1)}% pass rate`,
          regressionResult
        };
      }
      
      console.log(`   ✅ Regression test passed: ${(regressionResult.passRate * 100).toFixed(1)}% (levels 0-${currentMaxLevel})`);
    }

    // Gate 4: duplicate/merge decisions happen only after the candidate has
    // passed verification, program binding, and regression. A duplicate is not
    // an escape hatch around safety gates.
    const existing = this.findSimilarTechnique(candidate);
    if (existing) {
      if (this.config.enableMerging) {
        const merged = this.mergeTechnique(existing.technique.id, candidate, generalizationStats);
        return {
          promoted: merged,
          reason: merged ? `Merged into existing technique: ${existing.technique.id}` : `Similar technique exists, candidate not better: ${existing.technique.id}`,
          techniqueId: existing.technique.id,
          regressionResult: this.lastRegressionResult ?? undefined,
        };
      }
      this.updateExistingTechnique(existing.technique.id, generalizationStats);
      return {
        promoted: false,
        reason: `Similar technique already exists: ${existing.technique.id}`,
        techniqueId: existing.technique.id,
        regressionResult: this.lastRegressionResult ?? undefined,
      };
    }
    
    // Compute lineage: which existing techniques this builds on
    const lineage = this.computeLineage(candidate);
    
    // Compute compression score: does this replace multiple simpler techniques?
    const compressionScore = this.config.enableCompressionScoring 
      ? this.computeCompressionScore(technique)
      : undefined;
    
    const entry: TechniqueEntry = {
      technique: {
        ...technique,
        derivedFrom: lineage
      },
      score: {
        // Candidate confidence is validity-adjacent, not evolutionary fitness.
        // Preserve absent EUCE measurement as absent.
        euceScore: euceScore ?? null,
        problemsSolved: 1,
        generalizationStats,
        failureCount: 0,
        lastUsed: Date.now(),
        regressionPassed: true,
        regressionLastRun: Date.now(),
        compressionScore
      },
      status: 'active'
    };
    
    // Gate 6 (W6a/OI-110): PER-SHAPE Top-N management. Retention is clustered by
    // canonical shape — a technique only competes with others of its OWN shape,
    // so learning a proof technique never evicts a sorting technique. The global
    // maxTechniques is now a high safety valve only.
    const candidateShapeKey = this.techniqueShapeKey(
      candidate.inputPatterns, candidate.outputPattern, candidate.transformation.type as string,
    );
    // Prune/merge before the per-shape capacity check (cleanup is harmless/global).
    if (this.countInShape(candidateShapeKey) >= this.config.maxPerShape) {
      const { pruned, merged } = this.pruneAndMerge();
      if (pruned > 0 || merged > 0) {
        console.log(`🧹 Cultural cleanup: pruned ${pruned}, merged ${merged}`);
      }
    }
    // Per-shape capacity: evict the weakest WITHIN this shape cluster only.
    if (this.countInShape(candidateShapeKey) >= this.config.maxPerShape) {
      const evicted = this.evictWeakestInShape(candidateShapeKey);
      if (!evicted) {
        return { promoted: false, reason: 'Shape cluster at capacity, no weaker same-shape technique to evict' };
      }
      console.log(`📤 Evicted same-shape technique ${evicted} to make room (shape cluster full)`);
    }

    // Global safety valve (should effectively never bind): guards against
    // pathological unbounded shape proliferation. Evicts globally-weakest.
    if (this.retainedEntryCount() >= this.config.maxTechniques) {
      const evicted = this.evictWeakest();
      if (!evicted) {
        return { promoted: false, reason: 'Library at global safety capacity, no weak technique to evict' };
      }
      console.log(`📤 [safety-valve] Evicted technique ${evicted} (global cap ${this.config.maxTechniques})`);
    }

    this.techniques.set(technique.id, entry);
    this.version++;
    
    console.log(`\n🎓 PROMOTED: "${technique.name}" (${technique.transformationType})`);
    console.log(`   Generalization: ${(generalizationStats.score * 100).toFixed(0)}%`);
    console.log(`   Origin: ${originProblemId}`);
    if (lineage.length > 0) {
      console.log(`   Lineage: builds on ${lineage.length} technique(s)`);
    }
    if (compressionScore && compressionScore > 0) {
      console.log(`   Compression: replaces ${technique.replacesTechniques?.length || 0} technique(s)`);
    }
    
    return { promoted: true, reason: 'Success', techniqueId: technique.id, regressionResult: this.lastRegressionResult ?? undefined };
  }
  
  private candidateToTechnique(candidate: CandidateRule, originProblemId: string): TechniqueTemplate {
    const id = `tech_${this.domain}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const inputPatterns = this.deepFreezePlain(
      JSON.parse(JSON.stringify(candidate.inputPatterns)) as PatternTemplate[],
    );
    const outputPattern = this.deepFreezePlain(
      JSON.parse(JSON.stringify(candidate.outputPattern)) as PatternTemplate,
    );
    
    // Extract program from candidate if it was enumerated (Path B)
    const program = candidate.transformation.program === undefined
      ? undefined
      : this.deepFreezePlain(JSON.parse(JSON.stringify(candidate.transformation.program)) as ProgramExpr);
    const programString = program === undefined ? undefined : this.programInterpreter.programToString(program);
    const programContract = program === undefined ? undefined : this.programContractFor(
      inputPatterns,
      outputPattern,
      program,
    );
    
    return {
      id,
      name: `${candidate.transformation.type}_${this.techniques.size + 1}`,
      domain: this.domain,
      version: 1,
      transformationType: candidate.transformation.type as TransformationType,
      inputPatterns,
      outputPattern,
      transform: {
        type: candidate.transformation.type as TransformationType,
        recipe: this.deepFreezePlain(
          JSON.parse(JSON.stringify(candidate.transformation.recipe)) as TransformRecipe,
        ),
      },
      // PATH B: Store the enumerated program if present
      program,
      programString,
      programContract,
      generalizationEvidence: candidate.generalizationEvidence === undefined
        ? undefined
        : this.deepFreezePlain(structuredClone(candidate.generalizationEvidence)),
      generationProvenance: candidate.generationProvenance === undefined
        ? undefined
        : this.deepFreezePlain(structuredClone(candidate.generationProvenance)),
      discoveredAt: Date.now(),
      originProblemId,
      derivedFrom: []
    };
  }
  
  private findSimilarTechnique(candidate: CandidateRule): TechniqueEntry | null {
    for (const entry of this.techniques.values()) {
      // Imported knowledge awaiting semantic revalidation is evidence, not an
      // ordinary duplicate/merge target. A freshly adjudicated equivalent
      // must receive its own active identity; only a future explicit
      // revalidation route may replace or reactivate this stored import.
      if (this.isPendingImport(entry)) continue;
      if (entry.technique.transformationType === candidate.transformation.type) {
        // QA-055 fix (2026-04-30): use JOINT alpha-invariant equality on
        // the whole technique signature (inputs ∪ {output}). Pattern
        // variables are shared across inputs AND output within a single
        // technique — X in `inputPatterns[0].left` and X in `outputPattern`
        // refer to the same binding slot. A joint walk that threads the
        // variable mapping through ALL pattern children correctly:
        //   (a) IDENTIFIES alpha-renamed dupes (e.g., {X,Y}+VAR(Y) ≡
        //       {V0_ant,V0_con}+VAR(V0_con)), the original QA-055 case
        //   (b) DISTINGUISHES techniques that share input shape but
        //       reference different positional bindings in the output
        //       (e.g., CONJ_ELIM_LEFT outputs X while CONJ_ELIM_RIGHT
        //       outputs Y over the same input CONJ(X,Y)), preventing a
        //       false-merge that would lose the right-projection.
        //
        // Per-pair-mapping comparison would have collapsed (b); joint
        // mapping correctly rejects.
        if (this.techniqueSignaturesAlphaEqual(
              { inputs: entry.technique.inputPatterns, output: entry.technique.outputPattern },
              { inputs: candidate.inputPatterns,         output: candidate.outputPattern })) {
          // 2026-06-13 fix (cross-family discharge collision): two Path-B
          // techniques with the SAME generic signature but DIFFERENT programs
          // are DIFFERENT techniques — the program IS the technique. Without
          // this, DISCHARGE_REDUCTIO and DISCHARGE_IMPLICATION (both
          // transformationType=UNKNOWN, both empty-input → ANY_VAR output)
          // collide and the library can hold only one — silently losing a whole
          // assumption-discharge family and breaking cross-run accumulation.
          // Within a family the programStrings are identical (e.g. every
          // reductio discharge is DISCHARGE_REDUCTIO(GOAL)), so genuine
          // alpha-variant dedup (QA-055) is preserved.
          const ep = entry.technique.programString;
          const cp = candidate.transformation.programString;
          if (ep && cp && ep !== cp) {
            continue; // same signature, different program → distinct technique
          }
          return entry;
        }
      }
    }
    return null;
  }

  /**
   * QA-055 helper: joint alpha-invariant equality across a technique's
   * full pattern signature (inputs[] ∪ output). Variable mapping is shared
   * across all patterns, so X-bound-in-input must map consistently when
   * referenced in output (and vice versa).
   *
   * Input patterns are compared POSITIONALLY (not set-wise) because the
   * positional index of an input pattern determines which INPUT_REF the
   * program references. Two techniques with swapped inputs may have
   * structurally-different programs.
   */
  private techniqueSignaturesAlphaEqual(
    a: { inputs: PatternTemplate[]; output: PatternTemplate },
    b: { inputs: PatternTemplate[]; output: PatternTemplate }
  ): boolean {
    if (a.inputs.length !== b.inputs.length) return false;
    const aToB = new Map<string, string>();
    const bToA = new Map<string, string>();
    const childEq = (xc: PatternTemplate | undefined, yc: PatternTemplate | undefined,
                     walk: (x: PatternTemplate, y: PatternTemplate) => boolean): boolean => {
      if (xc === undefined && yc === undefined) return true;
      if (xc === undefined || yc === undefined) return false;
      return walk(xc, yc);
    };
    const walk = (x: PatternTemplate, y: PatternTemplate): boolean => {
      if (x.type !== y.type) return false;
      if (x.type === 'ATOM_VAR' || x.type === 'ANY_VAR') {
        const xv = x.variable;
        const yv = y.variable;
        if (xv === undefined || yv === undefined) return xv === yv;
        if (aToB.has(xv) && aToB.get(xv) !== yv) return false;
        if (bToA.has(yv) && bToA.get(yv) !== xv) return false;
        aToB.set(xv, yv);
        bToA.set(yv, xv);
        return true;
      }
      if (x.type === 'NEGATION') return childEq(x.inner, y.inner, walk);
      if (x.type === 'IMPLICATION' || x.type === 'DISJUNCTION' || x.type === 'CONJUNCTION') {
        return childEq(x.left, y.left, walk) && childEq(x.right, y.right, walk);
      }
      // FALSUM / ANY / etc — constant nullary types
      return true;
    };
    // Walk inputs in lockstep order (positional binding semantics).
    for (let i = 0; i < a.inputs.length; i++) {
      if (!walk(a.inputs[i], b.inputs[i])) return false;
    }
    // Walk output sharing the same accumulated variable mapping.
    return walk(a.output, b.output);
  }

  /**
   * QA-055 helper: alpha-invariant equality on a single PatternTemplate
   * AST. Two patterns are equal iff they have the same tree structure,
   * same operator types, and a CONSISTENT bidirectional variable rename
   * holds across the entire tree.
   *
   * Walks both ASTs in lockstep. For every (ATOM_VAR | ANY_VAR) pair
   * encountered, records the bidirectional mapping between the variable
   * names in the two patterns; a contradiction with a previously-recorded
   * mapping causes the comparison to return false.
   *
   * For non-variable nodes (NEGATION, IMPLICATION, DISJUNCTION,
   * CONJUNCTION, FALSUM, ANY) the comparison is structural over children.
   *
   * Class A — pure pattern-comparison upgrade. No semantic change to
   * promotion, verification or merge gates beyond "is this a dupe?"
   */
  private patternsAlphaEqual(a: PatternTemplate, b: PatternTemplate): boolean {
    const aToB = new Map<string, string>();
    const bToA = new Map<string, string>();
    // Symmetric child-comparison helper: if BOTH children are absent, treat
    // as vacuously equal (preserves the prior JSON.stringify-based equality
    // on minimal pattern-shorthand like `{type: 'IMPLICATION'}` used in
    // test mocks). If ONE is absent and the other present, that's a true
    // structural mismatch → false.
    const childEq = (xc: PatternTemplate | undefined, yc: PatternTemplate | undefined,
                     walk: (x: PatternTemplate, y: PatternTemplate) => boolean): boolean => {
      if (xc === undefined && yc === undefined) return true;
      if (xc === undefined || yc === undefined) return false;
      return walk(xc, yc);
    };
    const walk = (x: PatternTemplate, y: PatternTemplate): boolean => {
      if (x.type !== y.type) return false;
      if (x.type === 'ATOM_VAR' || x.type === 'ANY_VAR') {
        const xv = x.variable;
        const yv = y.variable;
        // If either side lacks a variable name, fall back to identity check
        // (defensive — well-formed PatternTemplates always have it for these types).
        if (xv === undefined || yv === undefined) return xv === yv;
        if (aToB.has(xv) && aToB.get(xv) !== yv) return false;
        if (bToA.has(yv) && bToA.get(yv) !== xv) return false;
        aToB.set(xv, yv);
        bToA.set(yv, xv);
        return true;
      }
      if (x.type === 'NEGATION') {
        return childEq(x.inner, y.inner, walk);
      }
      if (x.type === 'IMPLICATION' || x.type === 'DISJUNCTION' || x.type === 'CONJUNCTION') {
        return childEq(x.left, y.left, walk) && childEq(x.right, y.right, walk);
      }
      // FALSUM / ANY are constant nullary types
      return true;
    };
    return walk(a, b);
  }

  /**
   * QA-055 helper: alpha-invariant equality on an ARRAY of input patterns.
   * Set-equality up to alpha-renaming: arrays are equal iff they have the
   * same length AND there is a permutation of `b` matching `a` element-wise
   * under `patternsAlphaEqual` (with INDEPENDENT variable mappings per pair
   * — two distinct positions in the input list don't share a rename
   * binding because they correspond to distinct technique inputs).
   *
   * O(n²) worst-case in the input-pattern count. Bounded to ≤ 4 in
   * practice (techniques rarely exceed 3-4 inputs) so cost is negligible.
   */
  private patternListsAlphaEqual(a: PatternTemplate[], b: PatternTemplate[]): boolean {
    if (a.length !== b.length) return false;
    const used = new Array<boolean>(b.length).fill(false);
    for (const ax of a) {
      let matched = false;
      for (let j = 0; j < b.length; j++) {
        if (used[j]) continue;
        if (this.patternsAlphaEqual(ax, b[j])) {
          used[j] = true;
          matched = true;
          break;
        }
      }
      if (!matched) return false;
    }
    return true;
  }

  /**
   * QA-055 helper (static): alpha-invariant program-string comparator.
   *
   * Two program strings are equivalent if they normalize to the same
   * canonical form, where every VAR(name) reference has its `name` rewritten
   * to V0/V1/V2... in occurrence order. This collapses programs that differ
   * only by variable-naming convention (e.g., `VAR(Y)` vs `VAR(V0_con)`)
   * while preserving structural and positional differences (INPUT_REF
   * indices, opcode shape, argument order).
   *
   * Used by `findSimilarTechnique` so two candidates with the same
   * input/output pattern shape but different programs (e.g., CONJ_ELIM_LEFT
   * with `INPUT_REF(0)` vs CONJ_ELIM_RIGHT with `INPUT_REF(1)`) are NOT
   * collapsed; only true alpha-equivalent programs (same shape, same
   * INPUT_REF indices, possibly-different VAR names) are matched.
   *
   * Cheap surface form (regex-based) — operates on the program-string
   * representation produced by `interpreter.programToString`. The string
   * format includes VAR names verbatim like `VAR(name)` so the regex can
   * find them.
   */
  private static programsAlphaEqualByString(a: string, b: string): boolean {
    if (a === b) return true;  // fast path
    const normalize = (s: string): string => {
      const seen = new Map<string, string>();
      let counter = 0;
      // Match VAR(<name>) substring; rename <name> to V0/V1/V2…
      return s.replace(/VAR\(([^)]+)\)/g, (_m, name: string) => {
        if (!seen.has(name)) {
          seen.set(name, `V${counter++}`);
        }
        return `VAR(${seen.get(name)})`;
      });
    };
    return normalize(a) === normalize(b);
  }

  /**
   * Public-facing pattern-equality check used by lineage detection
   * (computeLineage, line ~693) and compression-score computation
   * (computeCompressionScore, line ~717).
   *
   * QA-055 fix (2026-04-30): re-implemented as a wrapper around
   * `patternsAlphaEqual` so these sites get the same alpha-invariant
   * dedup semantics that `findSimilarTechnique` now has. Prior body was
   * `JSON.stringify(a) === JSON.stringify(b)` which had the same
   * variable-name sensitivity as the dedup site. The fix is a strict
   * superset (the new equality returns true for everything the old one did,
   * plus alpha-equivalent pairs the old one missed) so lineage detection
   * gets correctly tighter and compression-score detection gets correctly
   * tighter — both consistent with the QA-055 closure intent.
   */
  private patternEquals(a: PatternTemplate, b: PatternTemplate): boolean {
    return this.patternsAlphaEqual(a, b);
  }
  
  /**
   * Update existing technique with new generalization stats (running average)
   */
  private updateExistingTechnique(id: string, newStats: GeneralizationStats): boolean {
    const entry = this.techniques.get(id);
    if (entry && !this.isPendingImport(entry)) {
      const old = entry.score.generalizationStats;
      // Running average: combine actual test results, not scores
      const totalPassed = old.passed + newStats.passed;
      const totalTests = old.testCount + newStats.testCount;
      const newScore = totalTests > 0 ? totalPassed / totalTests : 0;
      
      entry.score.generalizationStats = {
        score: newScore,
        testCount: totalTests,
        passed: totalPassed,
        failed: old.failed + newStats.failed,
        lastTested: Date.now(),
        familyResults: this.mergeFamilyResults(old.familyResults, newStats.familyResults),
        scope: old.scope === newStats.scope ? old.scope : 'legacy-unspecified',
      };
      entry.score.lastUsed = Date.now();
      return true;
    }
    return false;
  }

  /** Combine independently measured family counts without averaging ratios. */
  private mergeFamilyResults(
    a: GeneralizationStats['familyResults'],
    b: GeneralizationStats['familyResults'],
  ): GeneralizationStats['familyResults'] {
    if (a === undefined && b === undefined) return undefined;
    const merged: NonNullable<GeneralizationStats['familyResults']> = {};
    for (const source of [a, b]) {
      if (source === undefined) continue;
      for (const [family, result] of Object.entries(source)) {
        const prior = merged[family] ?? { passed: 0, total: 0 };
        merged[family] = {
          passed: prior.passed + result.passed,
          total: prior.total + result.total,
        };
      }
    }
    return merged;
  }
  
  /**
   * Merge candidate into existing technique if candidate is better.
   * Returns true if merged (candidate was better), false if kept existing.
   */
  private mergeTechnique(existingId: string, candidate: CandidateRule, candidateStats: GeneralizationStats): boolean {
    const existing = this.techniques.get(existingId);
    if (!existing || this.isPendingImport(existing)) return false;
    
    const existingScore = existing.score.generalizationStats.score;
    const candidateScore = candidateStats.score;
    
    // Merge if candidate is significantly better
    if (candidateScore > existingScore + 0.1) {
      // Admission already established that this executable implements the
      // declared pattern contract. The library must nevertheless take
      // ownership here exactly as it does on first promotion: caller-owned
      // mutable objects are not executable authority.
      if (candidate.transformation.program && !existing.technique.program) {
        const capturedProgram = this.deepFreezePlain(
          structuredClone(candidate.transformation.program) as ProgramExpr,
        );
        existing.technique.program = capturedProgram;
        existing.technique.programString = this.programInterpreter.programToString(capturedProgram);
        existing.technique.programContract = this.deepFreezePlain(this.programContractFor(
          existing.technique.inputPatterns,
          existing.technique.outputPattern,
          capturedProgram,
        ));
      }
      
      // Update generalization stats
      this.updateExistingTechnique(existingId, candidateStats);
      
      // Increment version
      existing.technique.version++;
      
      return true;
    }
    
    // Candidate not better, just update stats
    this.updateExistingTechnique(existingId, candidateStats);
    return false;
  }
  
  /**
   * Compute lineage: which existing techniques this candidate builds on.
   * This tracks "cultural transmission" - knowledge inheritance.
   */
  private computeLineage(candidate: CandidateRule): string[] {
    const lineage: string[] = [];
    
    // Check if candidate's input patterns match output patterns of existing techniques
    // This identifies "composition" - building on prior techniques
    for (const entry of this.techniques.values()) {
      if (entry.status !== 'active' || this.isPendingImport(entry)) continue;
      
      // Check if any of candidate's inputs match any existing technique's output
      for (const candidateInput of candidate.inputPatterns) {
        if (this.patternEquals(candidateInput, entry.technique.outputPattern)) {
          lineage.push(entry.technique.id);
        }
      }
    }
    
    return lineage;
  }
  
  /**
   * Compute compression score: does this technique replace multiple simpler ones?
   * Higher score = more compression = more valuable (replaces more techniques).
   */
  private computeCompressionScore(technique: TechniqueTemplate): number {
    let compression = 0;
    const replaced: string[] = [];
    
    // Check if this technique can solve problems that multiple existing techniques solve
    for (const entry of this.techniques.values()) {
      if (entry.status !== 'active' || this.isPendingImport(entry)) continue;
      if (entry.technique.id === technique.id) continue;
      
      // If this technique's output pattern matches another's, and inputs are simpler,
      // this might replace it
      if (this.patternEquals(technique.outputPattern, entry.technique.outputPattern)) {
        // This technique produces same output - check if it's simpler
        if (technique.inputPatterns.length <= entry.technique.inputPatterns.length) {
          compression += 0.5;
          replaced.push(entry.technique.id);
        }
      }
    }
    
    // Store which techniques this replaces
    if (replaced.length > 0) {
      technique.replacesTechniques = replaced;
    }
    
    // Normalize to 0-1
    return Math.min(compression / 5, 1.0);
  }
  
  private evictWeakest(): string | null {
    let weakest: TechniqueEntry | null = null;
    let weakestId: string | null = null;

    for (const [id, entry] of this.techniques) {
      if (!this.countsTowardRetention(entry)) continue;

      if (!weakest || this.compareStrength(entry, weakest) < 0) {
        weakest = entry;
        weakestId = id;
      }
    }

    if (weakestId && weakest) {
      weakest.status = 'deprecated';
      this.techniques.delete(weakestId);
      return weakestId;
    }

    return null;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // W6a / OI-110 (2026-06-13): per-canonical-shape clustered retention.
  // The cap is PER SHAPE, not global — §4 "top-N per problem shape" / the SRL
  // phenotypic taxonomy. A technique's SHAPE = its transformationType + the
  // alpha-normalized signature of (inputPatterns ∪ outputPattern). Techniques
  // of the SAME shape (e.g. multiple sort algorithms for the same I/O shape, or
  // reductio + implication-intro which share the empty→ANY signature) compete
  // within one cluster's top-N; DIFFERENT shapes (DETACHMENT vs ELIMINATION vs
  // sorting) live in separate clusters and NEVER evict each other. The library
  // therefore grows across shapes while each cluster stays small + fast.
  // ─────────────────────────────────────────────────────────────────────────

  /** Canonical, alpha-normalized shape key for clustering retention. */
  private techniqueShapeKey(
    inputs: PatternTemplate[],
    output: PatternTemplate,
    transformationType: string,
  ): string {
    const varMap = new Map<string, string>();
    const ser = (p: PatternTemplate | undefined): string => {
      if (!p) return '_';
      switch (p.type) {
        case 'ATOM_VAR':
        case 'ANY_VAR':
        case 'FORALL_VAR': {
          const v = p.variable;
          if (v === undefined) return `${p.type}(?)`;
          if (!varMap.has(v)) varMap.set(v, `V${varMap.size}`);
          return `${p.type}(${varMap.get(v)})`;
        }
        case 'NEGATION': return `NEG(${ser(p.inner)})`;
        case 'IMPLICATION': return `IMPL(${ser(p.left)},${ser(p.right)})`;
        case 'DISJUNCTION': return `DISJ(${ser(p.left)},${ser(p.right)})`;
        case 'CONJUNCTION': return `CONJ(${ser(p.left)},${ser(p.right)})`;
        default: return p.type; // FALSUM / ANY / etc.
      }
    };
    // Joint, positional alpha-normalization across inputs then output (shared map).
    const inStr = inputs.map(ser).join('|');
    const outStr = ser(output);
    return `${transformationType}::${inStr}=>${outStr}`;
  }

  /** Shape key of an existing library entry. */
  private entryShapeKey(entry: TechniqueEntry): string {
    return this.techniqueShapeKey(
      entry.technique.inputPatterns,
      entry.technique.outputPattern,
      entry.technique.transformationType as string,
    );
  }

  /** Imported evidence awaiting revalidation is outside active retention. */
  private isPendingImport(entry: TechniqueEntry): boolean {
    return this.#pendingImportedEntries.has(entry);
  }

  /** Whether an entry competes for active-library capacity and eviction. */
  private countsTowardRetention(entry: TechniqueEntry): boolean {
    return entry.status !== 'deprecated' && !this.isPendingImport(entry);
  }

  /** Count active-library inventory, excluding stored pending imports. */
  private retainedEntryCount(): number {
    let count = 0;
    for (const entry of this.techniques.values()) {
      if (this.countsTowardRetention(entry)) count++;
    }
    return count;
  }

  /** Count retained techniques in the given shape cluster. */
  private countInShape(shapeKey: string): number {
    let n = 0;
    for (const entry of this.techniques.values()) {
      if (!this.countsTowardRetention(entry)) continue;
      if (this.entryShapeKey(entry) === shapeKey) n++;
    }
    return n;
  }

  /** Evict the weakest technique WITHIN a shape cluster (never cross-shape). */
  private evictWeakestInShape(shapeKey: string): string | null {
    let weakest: TechniqueEntry | null = null;
    let weakestId: string | null = null;
    for (const [id, entry] of this.techniques) {
      if (!this.countsTowardRetention(entry)) continue;
      if (this.entryShapeKey(entry) !== shapeKey) continue;
      if (!weakest || this.compareStrength(entry, weakest) < 0) {
        weakest = entry;
        weakestId = id;
      }
    }
    if (weakestId && weakest) {
      weakest.status = 'deprecated';
      this.techniques.delete(weakestId);
      return weakestId;
    }
    return null;
  }
  
  /**
   * Compare technique strength for Top-K eviction.
   * Considers: generalization, problems solved, compression, failures.
   */
  private compareStrength(a: TechniqueEntry, b: TechniqueEntry): number {
    const genA = a.score.generalizationStats.score;
    const genB = b.score.generalizationStats.score;
    
    // Base score: generalization * problems solved
    const baseA = genA * a.score.problemsSolved;
    const baseB = genB * b.score.problemsSolved;
    
    // Compression bonus: techniques that replace multiple others are more valuable
    const compressionA = (a.score.compressionScore || 0) * 0.3;
    const compressionB = (b.score.compressionScore || 0) * 0.3;
    
    // Failure penalty
    const failurePenaltyA = a.score.failureCount * 0.1;
    const failurePenaltyB = b.score.failureCount * 0.1;
    
    const scoreA = (baseA + compressionA) * (1 - failurePenaltyA);
    const scoreB = (baseB + compressionB) * (1 - failurePenaltyB);
    
    return scoreA - scoreB; // Higher is stronger
  }
  
  /**
   * Prune deprecated techniques and merge near-duplicates.
   * This is the "cultural cleanup" - removes noise, keeps signal.
   */
  pruneAndMerge(): { pruned: number; merged: number } {
    let pruned = 0;
    let merged = 0;
    
    // Step 1: Remove deprecated techniques
    for (const [id, entry] of this.techniques.entries()) {
      if (entry.status === 'deprecated' && !this.isPendingImport(entry)) {
        this.techniques.delete(id);
        pruned++;
      }
    }
    
    // Step 2: Merge near-duplicates if enabled
    if (this.config.enableMerging) {
      const toMerge: Array<{ keep: string; remove: string }> = [];
      
      for (const [id1, entry1] of this.techniques.entries()) {
        if (entry1.status !== 'active' || this.isPendingImport(entry1)) continue;
        
        for (const [id2, entry2] of this.techniques.entries()) {
          if (id1 >= id2) continue; // Avoid duplicate pairs
          if (entry2.status !== 'active' || this.isPendingImport(entry2)) continue;
          
          // Check similarity
          const similarity = this.computeSimilarity(entry1.technique, entry2.technique);
          if (similarity >= this.config.mergeSimilarityThreshold) {
            // Keep the stronger one
            const strength = this.compareStrength(entry1, entry2);
            if (strength > 0) {
              toMerge.push({ keep: id1, remove: id2 });
            } else {
              toMerge.push({ keep: id2, remove: id1 });
            }
          }
        }
      }
      
      // Perform merges
      for (const { keep, remove } of toMerge) {
        const keepEntry = this.techniques.get(keep);
        const removeEntry = this.techniques.get(remove);
        
        if (keepEntry && removeEntry
            && !this.isPendingImport(keepEntry)
            && !this.isPendingImport(removeEntry)) {
          // Merge evidence counts, then derive the score. Averaging two ratios
          // gives a different answer whenever the sample sizes differ.
          const keepStats = keepEntry.score.generalizationStats;
          const removeStats = removeEntry.score.generalizationStats;
          const testCount = keepStats.testCount + removeStats.testCount;
          const passed = keepStats.passed + removeStats.passed;
          const mergedStats: GeneralizationStats = {
            score: testCount > 0 ? passed / testCount : 0,
            testCount,
            passed,
            failed: keepStats.failed + removeStats.failed,
            lastTested: Date.now(),
            familyResults: this.mergeFamilyResults(
              keepStats.familyResults,
              removeStats.familyResults,
            ),
            scope: keepStats.scope === removeStats.scope
              ? keepStats.scope
              : 'legacy-unspecified',
          };
          keepEntry.score.generalizationStats = mergedStats;
          
          // Update lineage
          if (!keepEntry.technique.derivedFrom.includes(remove)) {
            // Imported entries own frozen lineage snapshots. Replace rather
            // than mutate so cleanup remains valid after governed
            // reactivation and the stored lineage stays immutable.
            keepEntry.technique.derivedFrom = this.deepFreezePlain([
              ...keepEntry.technique.derivedFrom,
              remove,
            ]);
          }
          
          // Remove duplicate
          this.techniques.delete(remove);
          merged++;
        }
      }
    }
    
    return { pruned, merged };
  }
  
  /**
   * Compute similarity between two techniques (0-1).
   * Used for duplicate detection and merging.
   * 
   * Considers:
   * - Input arity (number of inputs)
   * - Operator types in patterns
   * - Binding structure (variable usage)
   * - Behavioral similarity (overlap of solved problems)
   * - Pattern structure (not just shallow matching)
   */
  private computeSimilarity(a: TechniqueTemplate, b: TechniqueTemplate): number {
    // Must be same transformation type
    if (a.transformationType !== b.transformationType) return 0;

    // 2026-06-13 fix (cross-family discharge collision, merge path): two Path-B
    // techniques with DIFFERENT programs are different techniques — the program
    // IS the technique. Without this, the cap-eviction merge would collapse
    // DISCHARGE_REDUCTIO and DISCHARGE_IMPLICATION (same UNKNOWN type, arity 0,
    // ANY_VAR output → structural similarity 1.0) under cap pressure, silently
    // losing a whole assumption-discharge family. Mirrors the findSimilarTechnique
    // guard; within a family programStrings are identical so genuine merges hold.
    if (a.programString && b.programString && a.programString !== b.programString) return 0;

    // Arity check: different arity = different technique
    if (a.inputPatterns.length !== b.inputPatterns.length) return 0;
    
    // Pattern structure similarity (considers operator types, not just shape)
    const inputSimilarity = this.patternsSimilarityDeep(a.inputPatterns, b.inputPatterns);
    const outputSimilarity = this.patternEqualsDeep(a.outputPattern, b.outputPattern) ? 1.0 : 0.0;
    
    // Structural similarity (weighted)
    const structuralSim = (inputSimilarity * 0.6 + outputSimilarity * 0.4);
    
    // Behavioral similarity: overlap of solved problems
    // (This requires tracking which problems each technique solved)
    // For now, we use structural similarity but require high threshold
    // In future, could add: solvedProblemsOverlap(a, b)
    
    // Require high structural similarity to merge (avoid collapsing distinct techniques)
    // This is especially important for Level 5+ where patterns can look similar
    // but represent different operations (e.g., ∧-intro vs ∧-elim)
    return structuralSim;
  }
  
  /**
   * Deep pattern similarity - considers operator types and structure, not just shape.
   */
  private patternsSimilarityDeep(a: PatternTemplate[], b: PatternTemplate[]): number {
    if (a.length !== b.length) return 0;
    
    // Match patterns by position and type
    let matches = 0;
    for (let i = 0; i < a.length; i++) {
      if (this.patternEqualsDeep(a[i], b[i])) {
        matches++;
      }
    }
    
    return matches / a.length;
  }
  
  /**
   * Deep pattern equality - checks type, structure, and operator types.
   */
  private patternEqualsDeep(a: PatternTemplate, b: PatternTemplate): boolean {
    // Type must match
    if (a.type !== b.type) return false;
    
    // For variable patterns, variable name must match (or both undefined)
    if (a.variable !== b.variable) return false;
    
    // Recursively check nested patterns
    if (a.inner && b.inner) {
      if (!this.patternEqualsDeep(a.inner, b.inner)) return false;
    } else if (a.inner || b.inner) {
      return false; // One has inner, other doesn't
    }
    
    if (a.left && b.left) {
      if (!this.patternEqualsDeep(a.left, b.left)) return false;
    } else if (a.left || b.left) {
      return false;
    }
    
    if (a.right && b.right) {
      if (!this.patternEqualsDeep(a.right, b.right)) return false;
    } else if (a.right || b.right) {
      return false;
    }
    
    return true;
  }
  
  /**
   * Compute similarity between pattern arrays (0-1).
   * @deprecated Use patternsSimilarityDeep for better accuracy
   */
  private patternsSimilarity(a: PatternTemplate[], b: PatternTemplate[]): number {
    return this.patternsSimilarityDeep(a, b);
  }
  
  // ---------------------------------------------------------------------------
  // USAGE TRACKING
  // ---------------------------------------------------------------------------
  
  recordSuccess(techniqueId: string, problemId: string): void {
    const entry = this.techniques.get(techniqueId);
    if (entry) {
      // Imported knowledge has not earned current-runtime execution authority.
      // A usage counter is not semantic revalidation and must not modify or
      // reactivate the quarantined entry. A future governed revalidation API
      // is the sole authority allowed to transition the private pending state
      // and its serialized disposition evidence together.
      if (this.isPendingImport(entry)) {
        console.warn(`⚠️ Ignored success for quarantined imported technique ${techniqueId}; semantic revalidation is still pending`);
        return;
      }
      entry.score.problemsSolved++;
      entry.score.lastUsed = Date.now();
      
      // Restore from probation if doing well
      if (entry.status === 'probation' && entry.score.problemsSolved > entry.score.failureCount * 2) {
        entry.status = 'active';
        console.log(`✅ ${techniqueId} restored from probation`);
      }
    }
  }
  
  recordFailure(techniqueId: string, problemId: string): void {
    const entry = this.techniques.get(techniqueId);
    if (entry) {
      if (this.isPendingImport(entry)) {
        console.warn(`⚠️ Ignored failure for quarantined imported technique ${techniqueId}; semantic revalidation is still pending`);
        return;
      }
      entry.score.failureCount++;
      entry.score.lastUsed = Date.now();
      
      // Demote if too many failures
      if (entry.score.failureCount >= this.config.demotionFailureThreshold) {
        if (entry.status === 'active') {
          entry.status = 'probation';
          console.log(`⚠️ ${techniqueId} demoted to probation`);
        } else if (entry.status === 'probation') {
          entry.status = 'deprecated';
          console.log(`❌ ${techniqueId} deprecated due to failures`);
        }
      }
    }
  }
  
  /**
   * Determine the max capability level by MEASURING performance on regression suite.
   * 
   * NO HARDCODED TYPE→LEVEL MAPPING. This computes the highest level L where 
   * the current solver passes >= threshold% of regression tests up to level L.
   * 
   * This is the ONLY defensible way to determine capability - by actual measurement,
   * not by checking which transformation types exist.
   */
  private determineCapabilityLevel(): number {
    const techniques = this.getActiveTechniques();
    
    // If no techniques, we can only do level 0 (identity)
    if (techniques.length === 0) {
      return 0;
    }
    
    // Create solver from current techniques
    const solver = createSolverFromTechniques(techniques);
    
    // Test each level and find the highest one where we pass >= 90%
    const threshold = 0.9;
    let maxCapableLevel = 0;
    
    for (let level = 0; level <= 4; level++) {
      const result = this.regressionTester.runRegressionForLevels(level, solver, techniques);
      
      if (result.passRate >= threshold) {
        maxCapableLevel = level;
      } else {
        // If we fail at this level, don't test higher levels
        break;
      }
    }
    
    return maxCapableLevel;
  }
  
  // ---------------------------------------------------------------------------
  // RETRIEVAL
  // ---------------------------------------------------------------------------
  
  getActiveTechniques(): TechniqueTemplate[] {
    return Array.from(this.techniques.values())
      .filter(e => e.status === 'active' && !this.isPendingImport(e))
      .map(e => this.snapshotEntry(e).technique);
  }
  
  getTechnique(id: string): TechniqueEntry | undefined {
    const entry = this.techniques.get(id);
    return entry === undefined ? undefined : this.snapshotEntry(entry);
  }
  
  getAllEntries(): TechniqueEntry[] {
    return Array.from(this.techniques.values(), (entry) => this.snapshotEntry(entry));
  }
  
  getByTransformationType(type: TransformationType): TechniqueTemplate[] {
    return Array.from(this.techniques.values())
      .filter(e => e.status === 'active'
        && !this.isPendingImport(e)
        && e.technique.transformationType === type)
      .map(e => this.snapshotEntry(e).technique);
  }
  
  size(): number {
    return Array.from(this.techniques.values())
      .filter(e => e.status === 'active' && !this.isPendingImport(e))
      .length;
  }

  /**
   * VV.30: pure-read accessor for the configured library cap.
   * Used by `discoveryLoop.buildDeltaComparatorContext` so the Delta
   * Comparator's `libraryImpactDelta` formula can detect an
   * under-populated library. Returns `config.maxTechniques`.
   */
  getMaxTechniques(): number {
    return this.config.maxTechniques;
  }

  // ---------------------------------------------------------------------------
  // PERSISTENCE
  // ---------------------------------------------------------------------------
  
  export(): LibrarySnapshot {
    return {
      domain: this.domain,
      version: this.version,
      timestamp: Date.now(),
      techniques: Array.from(this.techniques.values()).map((entry) => this.cloneEntry(entry)),
      config: { ...this.config },
    };
  }
  
  import(snapshot: LibrarySnapshot): void {
    if (this.#hasHydratedSnapshot || this.techniques.size !== 0) {
      throw new TechniqueLibraryImportError(
        'IMPORT-NONEMPTY',
        'Refusing to replace an already populated or previously hydrated library; use a separately governed merge/revalidation route',
      );
    }

    if (snapshot.domain !== this.domain) {
      throw new Error(`Domain mismatch: expected ${this.domain}, got ${snapshot.domain}`);
    }
    
    if (!Array.isArray(snapshot.techniques)) {
      throw new Error('Malformed library snapshot: techniques must be an array');
    }

    for (const sourceEntry of snapshot.techniques) {
      const entry = this.cloneEntry(sourceEntry);
      const program = entry.technique.program;
      let programReceipt: NonNullable<TechniqueEntry['importDisposition']>['programReceipt'] = 'NOT-APPLICABLE';
      if (program !== undefined) {
        const expected = this.programContractFor(
          entry.technique.inputPatterns,
          entry.technique.outputPattern,
          program,
        );
        const recorded = entry.technique.programContract;
        const contractCurrent = recorded?.schemaVersion === 1
          && recorded.patternDigest === expected.patternDigest
          && recorded.programDigest === expected.programDigest;
        programReceipt = contractCurrent ? 'MATCHED' : 'MISSING-OR-STALE';
      }

      // A digest can detect drift, but it cannot prove that caller-supplied
      // executable knowledge remains sound under the current interpreter and
      // verifier. Import therefore restores data, not executable authority.
      const imported: TechniqueEntry = {
        ...entry,
        status: 'probation',
        importDisposition: {
          kind: 'PENDING-SEMANTIC-REVALIDATION',
          programReceipt,
          reason: 'Imported knowledge requires current-runtime semantic revalidation before activation',
        },
      };
      this.#pendingImportedEntries.add(imported);
      this.techniques.set(imported.technique.id, imported);
      console.warn(`⚠️ Imported technique ${entry.technique.id} quarantined pending semantic revalidation (program receipt: ${programReceipt})`);
    }
    this.version = snapshot.version;
    this.#hasHydratedSnapshot = true;

    // The frozen current-run policy is authoritative. A knowledge snapshot may
    // not silently change thresholds, capacity, regression policy, or other
    // experiment configuration.
    console.log(`📚 Loaded ${this.techniques.size} quarantined techniques for domain "${this.domain}" (snapshot config ignored)`);
  }

  private cloneEntry(entry: TechniqueEntry): TechniqueEntry {
    const clonePlain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
    const technique: TechniqueTemplate = {
      ...entry.technique,
      inputPatterns: this.deepFreezePlain(clonePlain(entry.technique.inputPatterns)),
      outputPattern: this.deepFreezePlain(clonePlain(entry.technique.outputPattern)),
      transform: this.deepFreezePlain(clonePlain(entry.technique.transform)),
      program: entry.technique.program === undefined
        ? undefined
        : this.deepFreezePlain(clonePlain(entry.technique.program)),
      programContract: entry.technique.programContract === undefined
        ? undefined
        : this.deepFreezePlain(clonePlain(entry.technique.programContract)),
      generalizationEvidence: entry.technique.generalizationEvidence === undefined
        ? undefined
        : this.deepFreezePlain(clonePlain(entry.technique.generalizationEvidence)),
      generationProvenance: entry.technique.generationProvenance === undefined
        ? undefined
        : this.deepFreezePlain(clonePlain(entry.technique.generationProvenance)),
      derivedFrom: this.deepFreezePlain([...entry.technique.derivedFrom]),
      replacesTechniques: entry.technique.replacesTechniques === undefined
        ? undefined
        : this.deepFreezePlain([...entry.technique.replacesTechniques]),
    };
    const familyResults = entry.score.generalizationStats.familyResults;
    return {
      technique,
      score: {
        ...entry.score,
        generalizationStats: {
          ...entry.score.generalizationStats,
          familyResults: familyResults === undefined
            ? undefined
            : clonePlain(familyResults),
        },
      },
      status: entry.status,
      importDisposition: entry.importDisposition === undefined
        ? undefined
        : clonePlain(entry.importDisposition),
    };
  }

  /** Public read boundary: detached and recursively immutable. */
  private snapshotEntry(entry: TechniqueEntry): TechniqueEntry {
    return this.deepFreezePlain(this.cloneEntry(entry));
  }

  private programContractFor(
    inputs: PatternTemplate[],
    output: PatternTemplate,
    program: ProgramExpr,
  ): NonNullable<TechniqueTemplate['programContract']> {
    const sha = (value: string): string => createHash('sha256').update(value).digest('hex');
    return {
      schemaVersion: 1,
      patternDigest: sha(JSON.stringify({ inputs, output })),
      programDigest: sha(this.programInterpreter.programToString(program)),
    };
  }

  private deepFreezePlain<T>(value: T): T {
    if (value !== null && typeof value === 'object') {
      for (const child of Object.values(value as Record<string, unknown>)) this.deepFreezePlain(child);
      Object.freeze(value);
    }
    return value;
  }
  
  // ---------------------------------------------------------------------------
  // REGRESSION TESTING (on demand)
  // ---------------------------------------------------------------------------
  
  /**
   * Run regression tests on current library
   */
  runRegressionTests(): RegressionSuiteResult {
    const techniques = this.getActiveTechniques();
    const solver = createSolverFromTechniques(techniques);
    
    const result = this.regressionTester.runRegressionSuite(solver, techniques);
    this.lastRegressionResult = result;
    
    // Update regression status for all techniques
    for (const entry of this.techniques.values()) {
      if (entry.status === 'active' && !this.isPendingImport(entry)) {
        entry.score.regressionPassed = result.overallStatus === 'PASS';
        entry.score.regressionLastRun = Date.now();
      }
    }
    
    return result;
  }
  
  /**
   * Print regression test report
   */
  printRegressionReport(): void {
    if (this.lastRegressionResult) {
      console.log(this.regressionTester.generateReport(this.lastRegressionResult));
    } else {
      console.log('No regression test results available. Run runRegressionTests() first.');
    }
  }
  
  // ---------------------------------------------------------------------------
  // CULTURAL LAYER OPERATIONS
  // ---------------------------------------------------------------------------
  
  /**
   * Perform cultural cleanup: prune deprecated, merge duplicates.
   * This is the "cultural transmission" maintenance - keeps library healthy.
   * 
   * Call this periodically (e.g., after N promotions) to maintain Top-K quality.
   */
  performCulturalCleanup(): { pruned: number; merged: number } {
    return this.pruneAndMerge();
  }
  
  /**
   * Get cultural layer statistics (lineage, compression, etc.)
   */
  getCulturalStats(): {
    totalTechniques: number;
    activeTechniques: number;
    techniquesWithLineage: number;
    techniquesWithCompression: number;
    averageLineageDepth: number;
  } {
    const active = this.getActiveTechniques();
    const withLineage = active.filter(t => t.derivedFrom.length > 0);
    const withCompression = Array.from(this.techniques.values())
      .filter(e => e.status === 'active'
        && !this.isPendingImport(e)
        && (e.score.compressionScore || 0) > 0);
    
    const totalLineageDepth = active.reduce((sum, t) => sum + t.derivedFrom.length, 0);
    const avgLineage = active.length > 0 ? totalLineageDepth / active.length : 0;
    
    return {
      totalTechniques: this.techniques.size,
      activeTechniques: active.length,
      techniquesWithLineage: withLineage.length,
      techniquesWithCompression: withCompression.length,
      averageLineageDepth: avgLineage
    };
  }
  
  // ---------------------------------------------------------------------------
  // SUMMARY
  // ---------------------------------------------------------------------------
  
  summary(): string {
    const active = this.getActiveTechniques();
    const lines = [
      `\n═══════════════════════════════════════════════════════════════`,
      `  TECHNIQUE LIBRARY: ${this.domain} (v${this.version})`,
      `═══════════════════════════════════════════════════════════════`,
      `  Active techniques: ${active.length}/${this.config.maxTechniques}`,
      ``
    ];
    
    for (const entry of this.techniques.values()) {
      const statusIcon = entry.status === 'active' ? '✅' : 
                         entry.status === 'probation' ? '⚠️' : '❌';
      const regIcon = entry.score.regressionPassed ? '🔒' : '⚠️';
      lines.push(`  ${statusIcon} ${entry.technique.name} ${regIcon}`);
      lines.push(`     Type: ${entry.technique.transformationType}`);
      lines.push(`     Solved: ${entry.score.problemsSolved} | Gen: ${(entry.score.generalizationStats.score * 100).toFixed(0)}%`);
      if (entry.technique.derivedFrom.length > 0) {
        lines.push(`     Lineage: ${entry.technique.derivedFrom.length} ancestor(s)`);
      }
      if (entry.score.compressionScore && entry.score.compressionScore > 0) {
        lines.push(`     Compression: ${(entry.score.compressionScore * 100).toFixed(0)}%`);
      }
    }
    
    // Show last regression result if available
    if (this.lastRegressionResult) {
      const regStatus = this.lastRegressionResult.overallStatus;
      const regIcon = regStatus === 'PASS' ? '✅' : regStatus === 'DEGRADED' ? '⚠️' : '❌';
      lines.push(``);
      lines.push(`  Regression: ${regIcon} ${regStatus} (${(this.lastRegressionResult.passRate * 100).toFixed(1)}%)`);
    }
    
    lines.push(`═══════════════════════════════════════════════════════════════\n`);
    return lines.join('\n');
  }
}
