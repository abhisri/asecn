/**
 * RegressionTester - Backward Compatibility Verification
 * 
 * When a new technique is promoted to the library, we must verify that:
 * 1. Previously solved problems remain solvable
 * 2. No catastrophic performance drop on earlier levels
 * 3. The technique library remains stable
 * 
 * This is critical for POC_SUCCESS.md criteria:
 * "After each promotion, run a regression suite over earlier levels.
 *  Earlier levels must not suffer catastrophic drop."
 */

import { TechniqueLibrary, TechniqueTemplate } from './techniqueLibrary';
import { PatternTemplate } from './gapAnalyzer';
import {
  ProgramInterpreter,
  inferFormType,
  FormType,
  usesBindings,
  unifyPatterns,
  Bindings,
  wrapIfCompound
} from './primitiveDSL';
import { bucketByPrototype, takeFirstK } from './canonical';

// =============================================================================
// TYPES
// =============================================================================

export interface RegressionTestCase {
  id: string;
  premises: string[];
  conclusion: string;
  level: number;
  expectedSolvable: boolean;
  category?: string;
}

export interface RegressionResult {
  testCaseId: string;
  passed: boolean;
  wasExpectedSolvable: boolean;
  wasSolved: boolean;
  techniquesUsed: string[];
  stepsUsed: number;
  error?: string;
}

export interface RegressionSuiteResult {
  timestamp: number;
  totalTests: number;
  passed: number;
  failed: number;
  passRate: number;
  regressions: RegressionResult[];  // Only failed tests
  byLevel: Map<number, { total: number; passed: number; passRate: number }>;
  overallStatus: 'PASS' | 'FAIL' | 'DEGRADED';
  degradationThreshold: number;
}

export interface RegressionConfig {
  /** Maximum allowed drop in success rate (default 5%) */
  maxAllowedDrop: number;

  /** Minimum tests per level for valid regression check */
  minTestsPerLevel: number;

  /** Whether to fail on any regression */
  strictMode: boolean;

  /** Maximum time per test in ms */
  maxTestTimeMs: number;

  /**
   * OI-ECN-034: If true, `runRegressionForLevels` tests one representative per
   * canonical bucket (via `canonical.ts` alpha-renaming + AC-flattening) instead
   * of every instance in the suite. Safe under variable-agnostic technique
   * execution (which is the contract — see `INVARIANTS.md`). Default false to
   * preserve historical behavior. TechniqueLibrary opts in.
   */
  useCanonicalBucketing?: boolean;
}

// =============================================================================
// REGRESSION TESTER
// =============================================================================

export class RegressionTester {
  private config: RegressionConfig;
  private baselineResults: Map<string, boolean> = new Map();
  private testSuite: RegressionTestCase[] = [];
  
  constructor(config?: Partial<RegressionConfig>) {
    this.config = {
      maxAllowedDrop: 0.05,  // 5% max drop
      minTestsPerLevel: 5,
      strictMode: false,
      maxTestTimeMs: 1000,
      useCanonicalBucketing: false,  // OI-ECN-034: explicit default off; callers opt in
      ...config
    };
  }
  
  // ---------------------------------------------------------------------------
  // TEST SUITE MANAGEMENT
  // ---------------------------------------------------------------------------
  
  /**
   * Add a test case to the regression suite
   */
  addTestCase(testCase: RegressionTestCase): void {
    // Avoid duplicates
    if (!this.testSuite.find(t => t.id === testCase.id)) {
      this.testSuite.push(testCase);
    }
  }
  
  /**
   * Add multiple test cases
   */
  addTestCases(testCases: RegressionTestCase[]): void {
    for (const tc of testCases) {
      this.addTestCase(tc);
    }
  }
  
  /**
   * Generate standard regression suite for classical logic
   */
  generateClassicalLogicSuite(): void {
    const suite: RegressionTestCase[] = [];
    
    // Level 0: Tautologies (identity)
    const l0Vars = ['P', 'Q', 'R', 'A', 'B', 'C', 'X', 'Y'];
    for (let i = 0; i < l0Vars.length; i++) {
      suite.push({
        id: `reg_L0_taut_${i}`,
        premises: [l0Vars[i]],
        conclusion: l0Vars[i],
        level: 0,
        expectedSolvable: true,
        category: 'tautology'
      });
    }
    
    // Level 1: DETACHMENT problems
    const l1Pairs = [
      ['P', 'Q'], ['A', 'B'], ['X', 'Y'], ['R', 'S'],
      ['M', 'N'], ['C', 'D'], ['E', 'F'], ['G', 'H']
    ];
    for (let i = 0; i < l1Pairs.length; i++) {
      const [a, b] = l1Pairs[i];
      suite.push({
        id: `reg_L1_mp_${i}`,
        premises: [a, `${a}→${b}`],
        conclusion: b,
        level: 1,
        expectedSolvable: true,
        category: 'detachment'
      });
    }
    
    // Level 2: INVERSION problems
    for (let i = 0; i < l1Pairs.length; i++) {
      const [a, b] = l1Pairs[i];
      suite.push({
        id: `reg_L2_mt_${i}`,
        premises: [`${a}→${b}`, `¬${b}`],
        conclusion: `¬${a}`,
        level: 2,
        expectedSolvable: true,
        category: 'inversion'
      });
    }
    
    // Level 3: COMPOSITION problems
    const l3Triples = [
      ['P', 'Q', 'R'], ['A', 'B', 'C'], ['X', 'Y', 'Z'],
      ['M', 'N', 'O'], ['D', 'E', 'F']
    ];
    for (let i = 0; i < l3Triples.length; i++) {
      const [a, b, c] = l3Triples[i];
      suite.push({
        id: `reg_L3_hs_${i}`,
        premises: [`${a}→${b}`, `${b}→${c}`],
        conclusion: `${a}→${c}`,
        level: 3,
        expectedSolvable: true,
        category: 'composition'
      });
    }
    
    // Level 4: ELIMINATION problems
    for (let i = 0; i < l1Pairs.length; i++) {
      const [a, b] = l1Pairs[i];
      suite.push({
        id: `reg_L4_ds_${i}`,
        premises: [`${a}∨${b}`, `¬${a}`],
        conclusion: b,
        level: 4,
        expectedSolvable: true,
        category: 'elimination'
      });
    }
    
    // ── VV.80 (QA-033): L5+ coverage ──────────────────────────────────────
    // Previously the suite stopped at L4, so post-2026-04 technique classes
    // (CONJ_*/RESOLUTION/CASE_ANALYSIS) had no Gate-5 cases. These level>=5
    // cases are NEVER run by the promotion gate (`determineCapabilityLevel`
    // caps at L4 → `getTestsUpToLevel(<=4)` excludes them), so adding them does
    // NOT change promotion behavior. They are scored by callers that run the
    // full suite with an appropriate technique set (see
    // tests/regression_qa033_l5plus_coverage.test.ts). FOL/PREDICATE L5+ is
    // out of scope for the propositional RegressionTester (documented exclusion
    // in core/QA020_QA033_COVERAGE_MAP.md §Q5).

    // L5: multi-step DETACHMENT chains (solvable by chaining canonical DETACHMENT)
    const l5MpChains = [['P', 'Q', 'R'], ['A', 'B', 'C'], ['X', 'Y', 'Z'], ['M', 'N', 'O']];
    for (let i = 0; i < l5MpChains.length; i++) {
      const [a, b, c] = l5MpChains[i];
      suite.push({
        id: `reg_L5_chain_mp_${i}`,
        premises: [a, `${a}→${b}`, `${b}→${c}`],
        conclusion: c,
        level: 5,
        expectedSolvable: true,
        category: 'multi_step_detachment'
      });
    }

    // L5: multi-step COMPOSITION chains (solvable by chaining canonical COMPOSITION)
    const l5HsChains = [['P', 'Q', 'R', 'S'], ['A', 'B', 'C', 'D'], ['M', 'N', 'O', 'T']];
    for (let i = 0; i < l5HsChains.length; i++) {
      const [a, b, c, d] = l5HsChains[i];
      suite.push({
        id: `reg_L5_chain_hs_${i}`,
        premises: [`${a}→${b}`, `${b}→${c}`, `${c}→${d}`],
        conclusion: `${a}→${d}`,
        level: 5,
        expectedSolvable: true,
        category: 'multi_step_composition'
      });
    }

    // L5: new technique-class coverage (valid problems; require the matching
    // technique class to solve — validated in the QA-033 test). Not solvable by
    // the 4 canonical templates alone.
    suite.push({ id: 'reg_L5_conj_intro_0', premises: ['P', 'Q'], conclusion: 'P∧Q', level: 5, expectedSolvable: true, category: 'conj_intro' });
    suite.push({ id: 'reg_L5_conj_elim_0', premises: ['A∧B'], conclusion: 'A', level: 5, expectedSolvable: true, category: 'conj_elim' });
    suite.push({ id: 'reg_L5_resolution_0', premises: ['P∨Q', '¬P∨R'], conclusion: 'Q∨R', level: 5, expectedSolvable: true, category: 'resolution' });

    // L6: CASE_ANALYSIS / constructive dilemma — a genuine 3-INPUT shape that
    // exercises the QA-020 N>=3 findMatchingInputs path.
    suite.push({ id: 'reg_L6_case_analysis_0', premises: ['P∨Q', 'P→R', 'Q→R'], conclusion: 'R', level: 6, expectedSolvable: true, category: 'case_analysis' });

    // L5: negative controls — genuine INVALID problems; must be rejected.
    suite.push({ id: 'reg_L5_neg_resolution_0', premises: ['P∨Q', '¬P∨R'], conclusion: 'P∧R', level: 5, expectedSolvable: false, category: 'negative_control' });
    suite.push({ id: 'reg_L5_neg_chain_0', premises: ['P', 'P→Q', 'Q→R'], conclusion: '¬R', level: 5, expectedSolvable: false, category: 'negative_control' });

    this.addTestCases(suite);
    console.log(`📋 Generated regression suite: ${suite.length} test cases`);
  }
  
  /**
   * Get test cases for a specific level
   */
  getTestsForLevel(level: number): RegressionTestCase[] {
    return this.testSuite.filter(t => t.level === level);
  }
  
  /**
   * Get all test cases up to and including a level
   */
  getTestsUpToLevel(maxLevel: number): RegressionTestCase[] {
    return this.testSuite.filter(t => t.level <= maxLevel);
  }
  
  // ---------------------------------------------------------------------------
  // BASELINE MANAGEMENT
  // ---------------------------------------------------------------------------
  
  /**
   * Record baseline results (what was solvable before)
   */
  recordBaseline(results: Map<string, boolean>): void {
    this.baselineResults = new Map(results);
    console.log(`📊 Baseline recorded: ${this.baselineResults.size} test results`);
  }
  
  /**
   * Run tests and record as baseline
   */
  captureBaseline(
    solver: (premises: string[], conclusion: string, techniques: TechniqueTemplate[]) => boolean,
    techniques: TechniqueTemplate[]
  ): void {
    const results = new Map<string, boolean>();
    
    for (const testCase of this.testSuite) {
      const solved = solver(testCase.premises, testCase.conclusion, techniques);
      results.set(testCase.id, solved);
    }
    
    this.recordBaseline(results);
  }
  
  // ---------------------------------------------------------------------------
  // REGRESSION TESTING
  // ---------------------------------------------------------------------------
  
  /**
   * Run the full regression suite
   */
  runRegressionSuite(
    solver: (premises: string[], conclusion: string, techniques: TechniqueTemplate[]) => boolean,
    techniques: TechniqueTemplate[]
  ): RegressionSuiteResult {
    const results: RegressionResult[] = [];
    const byLevel = new Map<number, { total: number; passed: number; passRate: number }>();
    
    let totalPassed = 0;
    let totalFailed = 0;
    const regressions: RegressionResult[] = [];
    
    // Group by level first
    const levels = new Set(this.testSuite.map(t => t.level));
    
    for (const level of Array.from(levels).sort((a, b) => a - b)) {
      const levelTests = this.getTestsForLevel(level);
      let levelPassed = 0;
      
      for (const testCase of levelTests) {
        const startTime = Date.now();
        let solved = false;
        let error: string | undefined;
        
        try {
          solved = solver(testCase.premises, testCase.conclusion, techniques);
        } catch (e) {
          error = e instanceof Error ? e.message : String(e);
          solved = false;
        }
        
        const elapsed = Date.now() - startTime;
        if (elapsed > this.config.maxTestTimeMs) {
          error = `Timeout: ${elapsed}ms > ${this.config.maxTestTimeMs}ms`;
        }
        
        // Check against baseline if available
        const baselineResult = this.baselineResults.get(testCase.id);
        const isRegression = baselineResult === true && !solved;
        
        // Positive controls must solve; negative controls must NOT solve.
        // Treating every negative as an automatic pass made the soundness
        // floor vacuous: an always-true solver passed the whole negative arm.
        // A solver/infrastructure fault is not evidence that a negative case
        // remained unsolved. Without the error conjunct, a throwing solver
        // passed every negative row because the catch above sets solved=false.
        const passed = error === undefined
          && (testCase.expectedSolvable ? solved : !solved);
        
        const result: RegressionResult = {
          testCaseId: testCase.id,
          passed: passed && !isRegression,
          wasExpectedSolvable: testCase.expectedSolvable,
          wasSolved: solved,
          techniquesUsed: [],  // Could be populated if solver returns this info
          stepsUsed: 0,
          error
        };
        
        results.push(result);
        
        if (result.passed) {
          levelPassed++;
          totalPassed++;
        } else {
          totalFailed++;
          regressions.push(result);
        }
      }
      
      byLevel.set(level, {
        total: levelTests.length,
        passed: levelPassed,
        passRate: levelTests.length > 0 ? levelPassed / levelTests.length : 1
      });
    }
    
    const totalTests = this.testSuite.length;
    const passRate = totalTests > 0 ? totalPassed / totalTests : 1;
    
    // Determine overall status
    let overallStatus: 'PASS' | 'FAIL' | 'DEGRADED';
    if (passRate >= 1 - this.config.maxAllowedDrop) {
      overallStatus = 'PASS';
    } else if (passRate >= 0.8) {
      overallStatus = 'DEGRADED';
    } else {
      overallStatus = 'FAIL';
    }
    
    return {
      timestamp: Date.now(),
      totalTests,
      passed: totalPassed,
      failed: totalFailed,
      passRate,
      regressions,
      byLevel,
      overallStatus,
      degradationThreshold: this.config.maxAllowedDrop
    };
  }
  
  /**
   * Run regression tests for levels up to a specific level.
   *
   * OI-ECN-034 (2026-04-17): when `useCanonicalBucketing` is true, the narrowed
   * level-slice is further reduced to one representative per canonical bucket
   * before running. At the current 37-case classical-logic suite this collapses
   * to ~5 representatives (one per rule family) — ~86% reduction in regression
   * verification cost per promotion. Safe under variable-agnostic unification.
   */
  runRegressionForLevels(
    maxLevel: number,
    solver: (premises: string[], conclusion: string, techniques: TechniqueTemplate[]) => boolean,
    techniques: TechniqueTemplate[]
  ): RegressionSuiteResult {
    const originalSuite = this.testSuite;
    let narrowedSuite = this.getTestsUpToLevel(maxLevel);

    if (this.config.useCanonicalBucketing) {
      const buckets = bucketByPrototype(narrowedSuite);
      narrowedSuite = takeFirstK(buckets, 1);
    }

    this.testSuite = narrowedSuite;
    const result = this.runRegressionSuite(solver, techniques);

    this.testSuite = originalSuite;
    return result;
  }

  // ---------------------------------------------------------------------------
  // CANONICAL BUCKETING (opt-in — L-ECN-002 port, 2026-04-17)
  // ---------------------------------------------------------------------------

  /**
   * Bucket the full test suite by canonical form. Alpha-equivalent problems
   * (e.g. {P, P→Q}⊢Q and {A, A→B}⊢B) land in the same bucket. Useful for
   * understanding how much structural diversity exists in the suite.
   */
  bucketTestCases(): Map<string, RegressionTestCase[]> {
    return bucketByPrototype(this.testSuite);
  }

  /**
   * Run regression over K representatives per canonical bucket instead of the
   * full suite. For classical logic L0–L4 this collapses ~37 tests to 5 (one
   * per rule family) at the cost of losing per-variable variance visibility.
   *
   * When to use: fast promotion gating during active discovery, where
   * alpha-equivalence across variable names is a safe assumption (techniques
   * execute via variable-agnostic unification).
   *
   * When NOT to use: deep audit before benchmark publication, or if a change
   * to the unification/binding logic itself needs validation — run the full
   * suite (runRegressionSuite) in those cases.
   */
  runBucketedRegressionSuite(
    solver: (premises: string[], conclusion: string, techniques: TechniqueTemplate[]) => boolean,
    techniques: TechniqueTemplate[],
    k: number = 1
  ): RegressionSuiteResult & { bucketCount: number; bucketReduction: number } {
    const originalSuite = this.testSuite;
    const buckets = this.bucketTestCases();
    const representatives = takeFirstK(buckets, k);

    this.testSuite = representatives;
    const result = this.runRegressionSuite(solver, techniques);
    this.testSuite = originalSuite;

    return {
      ...result,
      bucketCount: buckets.size,
      bucketReduction: originalSuite.length > 0
        ? 1 - (representatives.length / originalSuite.length)
        : 0,
    };
  }
  
  // ---------------------------------------------------------------------------
  // REPORTING
  // ---------------------------------------------------------------------------
  
  /**
   * Generate a human-readable report
   */
  generateReport(result: RegressionSuiteResult): string {
    const lines: string[] = [];
    
    lines.push('');
    lines.push('═══════════════════════════════════════════════════════════════');
    lines.push('  REGRESSION TEST REPORT');
    lines.push('═══════════════════════════════════════════════════════════════');
    lines.push('');
    
    const statusIcon = result.overallStatus === 'PASS' ? '✅' :
                       result.overallStatus === 'DEGRADED' ? '⚠️' : '❌';
    
    lines.push(`  Status: ${statusIcon} ${result.overallStatus}`);
    lines.push(`  Pass Rate: ${(result.passRate * 100).toFixed(1)}% (threshold: ${((1 - result.degradationThreshold) * 100).toFixed(1)}%)`);
    lines.push(`  Total: ${result.totalTests} | Passed: ${result.passed} | Failed: ${result.failed}`);
    lines.push('');
    
    lines.push('  By Level:');
    for (const [level, stats] of Array.from(result.byLevel.entries()).sort((a, b) => a[0] - b[0])) {
      const icon = stats.passRate >= 0.95 ? '✅' : stats.passRate >= 0.8 ? '⚠️' : '❌';
      lines.push(`    ${icon} Level ${level}: ${stats.passed}/${stats.total} (${(stats.passRate * 100).toFixed(0)}%)`);
    }
    
    if (result.regressions.length > 0) {
      lines.push('');
      lines.push('  Regressions:');
      for (const reg of result.regressions.slice(0, 10)) {  // Show max 10
        lines.push(`    ❌ ${reg.testCaseId}: ${reg.error || 'failed to solve'}`);
      }
      if (result.regressions.length > 10) {
        lines.push(`    ... and ${result.regressions.length - 10} more`);
      }
    }
    
    lines.push('');
    lines.push('═══════════════════════════════════════════════════════════════');
    lines.push('');
    
    return lines.join('\n');
  }
  
  /**
   * Check if a promotion should be blocked due to regression
   */
  shouldBlockPromotion(result: RegressionSuiteResult): boolean {
    if (this.config.strictMode) {
      return result.overallStatus !== 'PASS';
    }
    return result.overallStatus === 'FAIL';
  }
  
  // ---------------------------------------------------------------------------
  // PERSISTENCE
  // ---------------------------------------------------------------------------
  
  /**
   * Export the test suite for persistence
   */
  exportSuite(): { testCases: RegressionTestCase[]; baseline: [string, boolean][] } {
    return {
      testCases: this.testSuite,
      baseline: Array.from(this.baselineResults.entries())
    };
  }
  
  /**
   * Import a test suite
   */
  importSuite(data: { testCases: RegressionTestCase[]; baseline: [string, boolean][] }): void {
    this.testSuite = data.testCases;
    this.baselineResults = new Map(data.baseline);
    console.log(`📋 Imported regression suite: ${this.testSuite.length} tests, ${this.baselineResults.size} baseline results`);
  }
}

// =============================================================================
// CONVENIENCE FUNCTIONS
// =============================================================================

/**
 * Create a solver function from a TechniqueLibrary for regression testing
 */
export function createSolverFromTechniques(
  techniques: TechniqueTemplate[],
  maxSteps: number = 50
): (premises: string[], conclusion: string, techs: TechniqueTemplate[]) => boolean {
  
  return (premises: string[], conclusion: string, techs: TechniqueTemplate[]): boolean => {
    const known = new Set<string>(premises);
    let steps = 0;
    
    while (steps < maxSteps) {
      if (known.has(conclusion)) {
        return true;
      }
      
      let madeProgress = false;
      
      for (const technique of techs) {
        const newFacts = applyTechnique(technique, Array.from(known));
        for (const fact of newFacts) {
          if (!known.has(fact)) {
            known.add(fact);
            madeProgress = true;
            steps++;
            if (fact === conclusion) return true;
          }
        }
      }
      
      if (!madeProgress) break;
    }
    
    return false;
  };
}

// Shared interpreter instance for program execution
const programInterpreter = new ProgramInterpreter();

/**
 * Apply a technique to known facts (helper)
 * 
 * CORE INVARIANT: Technique execution is ALWAYS generic - no type-based routing.
 * 
 * If technique has a program: execute it via ProgramInterpreter.
 * Otherwise: use generic pattern unification + binding instantiation.
 * 
 * This ensures regression tests validate techniques generically, not hardcoded executors.
 */
function applyTechnique(technique: TechniqueTemplate, facts: string[]): string[] {
  // PATH B: Execute enumerated program if present
  if (technique.program) {
    return applyProgramTechnique(technique, facts);
  }
  
  // GENERIC PATH: Pattern-based execution (no type switching)
  return applyPatternTechnique(technique, facts);
}

/**
 * GENERIC: Apply a technique using pattern unification + binding instantiation.
 * 
 * This is the core invariant: techniques execute via pattern matching, not type switching.
 * Works for ANY technique (Level 0-10+) without hardcoded executors.
 */
function applyPatternTechnique(technique: TechniqueTemplate, facts: string[]): string[] {
  const results: string[] = [];
  
  // Get expected input types from patterns
  const expectedInputTypes = technique.inputPatterns.map(p => patternToFormType(p));
  
  // Enumerate all fact combinations matching the input patterns
  const inputCombinations = findMatchingInputs(facts, expectedInputTypes);
  
  for (const inputs of inputCombinations) {
    try {
      // Unify input facts against input patterns to get variable bindings
      const bindings = unifyPatterns(inputs, technique.inputPatterns);
      if (!bindings) {
        continue; // Unification failed - try next combination
      }
      
      // Instantiate output pattern using bindings
      const derivedFact = instantiatePattern(technique.outputPattern, bindings);
      if (derivedFact && !facts.includes(derivedFact) && !results.includes(derivedFact)) {
        results.push(derivedFact);
      }
    } catch (e) {
      // Pattern mismatch returns null; thrown failures are infrastructure
      // faults and must make the regression run fail closed.
      throw e;
    }
  }
  
  return results;
}

/**
 * Instantiate a pattern template using variable bindings.
 * 
 * This is the generic way to derive facts from patterns - works for ANY pattern structure.
 */
function instantiatePattern(template: PatternTemplate, bindings: Bindings): string | null {
  // Theme A consolidation, QA-019 (2026-04-29). Pre-fix the IMPL/DISJ/CONJ
  // cases used raw string concat (`${left}${op}${right}`) which produced
  // ambiguous formulas: `IMPLICATION(DISJUNCTION(A,B), C)` serialized as
  // `A∨B→C` (parses as `A∨(B→C)`), not `(A∨B)→C`. Same Theme B bug class
  // as QA-032 (already fixed for BUILD_*/NEGATE via `wrapIfCompound`).
  // Now uses `wrapIfCompound` on each operand to ensure compound sub-
  // expressions get paren-wrapped before concatenation. NEGATION's inner
  // is also wrapped (`¬(A∧B)` not `¬A∧B`).
  switch (template.type) {
    case 'ATOM_VAR':
      // Variable pattern: return the bound value
      return template.variable ? (bindings.get(template.variable) || null) : null;

    case 'NEGATION': {
      // Negation pattern: instantiate inner, then wrap with ¬ (paren-wrap if compound)
      const inner = template.inner ? instantiatePattern(template.inner, bindings) : null;
      return inner ? `¬${wrapIfCompound(inner)}` : null;
    }

    case 'IMPLICATION': {
      // Implication pattern: instantiate left and right; paren-wrap compound operands
      const left = template.left ? instantiatePattern(template.left, bindings) : null;
      const right = template.right ? instantiatePattern(template.right, bindings) : null;
      return (left && right) ? `${wrapIfCompound(left)}→${wrapIfCompound(right)}` : null;
    }

    case 'DISJUNCTION': {
      // Disjunction pattern: instantiate both sides; paren-wrap compound operands
      const dLeft = template.left ? instantiatePattern(template.left, bindings) : null;
      const dRight = template.right ? instantiatePattern(template.right, bindings) : null;
      return (dLeft && dRight) ? `${wrapIfCompound(dLeft)}∨${wrapIfCompound(dRight)}` : null;
    }

    case 'CONJUNCTION': {
      // Conjunction pattern: instantiate both sides; paren-wrap compound operands
      const cLeft = template.left ? instantiatePattern(template.left, bindings) : null;
      const cRight = template.right ? instantiatePattern(template.right, bindings) : null;
      return (cLeft && cRight) ? `${wrapIfCompound(cLeft)}∧${wrapIfCompound(cRight)}` : null;
    }
      
    case 'ANY':
      // Any pattern: try to match any fact (not typically used in output patterns)
      return null;
      
    default:
      return null;
  }
}

/**
 * PATH B: Apply a technique by executing its enumerated program.
 * This ensures regression tests validate the actual discovered program,
 * not the hardcoded type-based executors.
 * 
 * For VAR programs, we use unification to bind pattern variables before execution.
 */
function applyProgramTechnique(technique: TechniqueTemplate, facts: string[]): string[] {
  const results: string[] = [];
  
  if (!technique.program) return results;
  
  // Check if this program uses VAR (binding-based execution)
  const needsBindings = usesBindings(technique.program);
  
  // Get expected input types from the technique's input patterns
  const expectedInputTypes = technique.inputPatterns.map(p => patternToFormType(p));
  
  // Find all combinations of facts that match expected input types
  const inputCombinations = findMatchingInputs(facts, expectedInputTypes);
  
  for (const inputs of inputCombinations) {
    try {
      let bindings: Bindings | undefined;
      
      if (needsBindings) {
        // Unify the input facts against the pattern to get variable bindings
        const unificationResult = unifyPatterns(inputs, technique.inputPatterns);
        if (!unificationResult) {
          continue; // Unification failed - try next combination
        }
        bindings = unificationResult;
      }
      
      const output = programInterpreter.execute(technique.program, inputs, bindings);
      if (output && !facts.includes(output) && !results.includes(output)) {
        results.push(output);
      }
    } catch (e) {
      // Program mismatch returns null. Never collapse an invalid program or
      // interpreter defect into ordinary non-applicability.
      throw e;
    }
  }
  
  return results;
}

/**
 * Convert a PatternTemplate type to a FormType
 */
function patternToFormType(pattern: any): FormType {
  switch (pattern.type) {
    case 'ATOM_VAR': return 'ATOM';
    case 'NEGATION': return 'NEGATION';
    case 'IMPLICATION': return 'IMPLICATION';
    case 'DISJUNCTION': return 'DISJUNCTION';
    case 'CONJUNCTION': return 'CONJUNCTION';
    default: return 'ANY';
  }
}

/**
 * Find all combinations of facts that match expected input types
 */
function findMatchingInputs(facts: string[], expectedTypes: FormType[]): string[][] {
  const combinations: string[][] = [];
  
  // Group facts by their form type
  const byType = new Map<FormType, string[]>();
  for (const fact of facts) {
    const type = inferFormType(fact);
    if (!byType.has(type)) byType.set(type, []);
    byType.get(type)!.push(fact);
  }
  
  // Generate combinations
  if (expectedTypes.length === 2) {
    const type0Facts = byType.get(expectedTypes[0]) || [];
    const type1Facts = byType.get(expectedTypes[1]) || [];
    
    for (const f0 of type0Facts) {
      for (const f1 of type1Facts) {
        if (f0 !== f1) {
          combinations.push([f0, f1]);
          combinations.push([f1, f0]); // Also try reversed
        }
      }
    }
  } else if (expectedTypes.length === 1) {
    const type0Facts = byType.get(expectedTypes[0]) || [];
    for (const f0 of type0Facts) {
      combinations.push([f0]);
    }
  } else if (expectedTypes.length >= 3) {
    // QA-020 (VV.80): general N-ary combination search for N>=3 input
    // techniques. Previously there was no branch for length>=3, so
    // `findMatchingInputs` returned [] and 3-input techniques (e.g.
    // CASE_ANALYSIS / CONSTRUCTIVE_DILEMMA) were silently never tested in
    // regression. This generates ordered tuples where position i draws from
    // facts of type `expectedTypes[i]`; facts are distinct across positions;
    // ordering is deterministic (follows `facts` insertion order via byType).
    // Bounded by MAX_NARY_COMBOS to avoid combinatorial blow-up — normal
    // Gate-5 fact sets are tiny so this cap never binds there. The N=1 and
    // N=2 branches above are intentionally left unchanged.
    const MAX_NARY_COMBOS = 4096;
    const perPosition = expectedTypes.map((t) => byType.get(t) || []);
    const anyEmpty = perPosition.some((p) => p.length === 0);
    if (!anyEmpty) {
      const build = (pos: number, current: string[]): void => {
        if (combinations.length >= MAX_NARY_COMBOS) return;
        if (pos === perPosition.length) {
          combinations.push([...current]);
          return;
        }
        for (const f of perPosition[pos]) {
          if (current.includes(f)) continue; // distinct facts only
          current.push(f);
          build(pos + 1, current);
          current.pop();
          if (combinations.length >= MAX_NARY_COMBOS) return;
        }
      };
      build(0, []);
    }
  }

  return combinations;
}
