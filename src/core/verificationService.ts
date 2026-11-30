/**
 * VerificationService - ADAPTER over existing verifiers
 * 
 * This is a thin adapter that delegates to the existing verifier implementations:
 * - core/verifiers/truthTable.ts (default)
 * - core/verifiers/z3.ts (optional, for complex formulas)
 * - core/verifiers/coqExport.ts (optional, for audit trails)
 * 
 * DESIGN PRINCIPLE: We do NOT duplicate verification logic.
 * If a verifier doesn't exist or can't be loaded, we fall back to
 * the inline implementation, but the goal is to USE existing code.
 */

import { TechniqueTemplate, TransformationType } from './techniqueLibrary';
import { CandidateRule } from './targetedMutator';
import { canonicalKey, acKey } from './canonical';
import type { VerificationOutcome, Decider } from './domainPack';
import { containsFOLSyntax } from './fol/parser';
import { Z3Verifier } from './verifiers/z3';
import { ambientCostSink } from './audit/ambientCostSink';

import { TruthTableVerifier } from './verifiers/truthTable';

// =============================================================================
// TYPES
// =============================================================================

export type VerifierType = 'truth-table' | 'z3' | 'coq' | 'mock' | 'heuristic' | 'none';
export type VerificationDecision = 'entailed' | 'refuted' | 'inconclusive' | 'fault';

export interface VerificationResult {
  /**
   * Admission-grade result. `true` means an exact decider established the
   * claim. A heuristic guess is never represented as `valid: true`.
   */
  valid: boolean;
  verifier: VerifierType;
  /** Typed semantic outcome. In particular, `fault` is never a refutation. */
  decision: VerificationDecision;
  confidence: number;  // 0-1, how confident we are
  timeMs: number;
  /** Advisory output retained for diagnostics when an inexact heuristic ran. */
  advisoryValid?: boolean;
  error?: string;
  details?: {
    counterexample?: { premises: Record<string, boolean>; conclusion: boolean };
    proof?: string;
  };
}

// VER-1 (CL-2, 2026-07-02): confidence must reflect the TRUE decider, not a hardcoded 1.0.
// Exact decision procedures (z3, truth-table, a delegated exact verifier) are trusted; the inline
// heuristic is a structural GUESS (low confidence, so soundness callers fail CLOSED on it); 'none'
// means the verifier could NOT decide (errored / over-cap). This kills the "empirical lie" where a
// fallback/heuristic result was reported as z3 with confidence 1.0. Math0's denotational verifier
// (which callers trust only when decider==='z3') is the reference implementation.
function deciderConfidence(decider: VerifierType, valid: boolean): number {
  switch (decider) {
    case 'z3': case 'truth-table': case 'coq': return valid ? 1.0 : 0.9;  // exact procedures
    case 'heuristic': return 0.3;   // structural guess — NOT trusted for soundness
    default: return 0;              // 'none' / 'mock' — undecided, fail-closed
  }
}

/** The only verifier species allowed to establish a validity/admission claim. */
export function isExactVerifier(decider: VerifierType): boolean {
  return decider === 'z3' || decider === 'truth-table' || decider === 'coq';
}

/** Central admission predicate; callers must not reinvent this from confidence. */
export function isExactVerification(result: Pick<VerificationResult, 'valid' | 'verifier'>): boolean {
  return result.valid === true && isExactVerifier(result.verifier);
}

/** The only outcome permitted to establish negative/refutation evidence. */
export function isExactRefutation(
  result: Pick<VerificationResult, 'valid' | 'verifier' | 'decision'>,
): boolean {
  return result.valid === false
    && result.decision === 'refuted'
    && isExactVerifier(result.verifier);
}

export interface RuleSoundnessCheck {
  ruleId: string;
  inputPattern: string[];
  outputPattern: string;
  transformationType: TransformationType;
}

export interface DerivationCheck {
  premises: string[];
  conclusion: string;
  steps?: string[];
}

export interface VerificationConfig {
  /** Primary verifier to use */
  primaryVerifier: VerifierType;
  
  /** Fallback verifier if primary fails */
  fallbackVerifier?: VerifierType;
  
  /** Timeout in ms */
  timeoutMs: number;
  
  /** Whether to cache results */
  cacheResults: boolean;
  
  /** Maximum variables for truth-table (default 4) */
  maxTruthTableVars: number;
}

// =============================================================================
// VERIFICATION SERVICE
// =============================================================================

export class VerificationService {
  private config: VerificationConfig;
  private cache: Map<string, VerificationResult> = new Map();
  private stats = {
    totalChecks: 0,
    cacheHits: 0,
    truthTableChecks: 0,
    z3Checks: 0,
    z3Failures: 0,
    failures: 0,
    delegatedToExisting: 0,
    usedInlineFallback: 0
  };

  // Delegate to existing verifier if available
  private existingVerifier: any = null;

  /**
   * Z3 integration (added 2026-04-26 per Monday directive: "Plug Z3 directly
   * into verificationService"). Lazy-initialized on first call so the cost of
   * loading the WASM is only paid when a verification actually happens.
   *   z3Verifier    — instance (created lazily)
   *   z3Status      — 'untried' | 'ok' | 'unavailable' (sticky after first probe)
   * Per directive: do NOT use verifierFactory or verifierManager here.
   */
  private z3Verifier: Z3Verifier | null = null;
  private z3Status: 'untried' | 'ok' | 'unavailable' = 'untried';

  constructor(config?: Partial<VerificationConfig>) {
    this.config = {
      primaryVerifier: 'truth-table',
      fallbackVerifier: undefined,
      timeoutMs: 5000,
      cacheResults: true,
      maxTruthTableVars: 4,
      ...config
    };

    // Try to use existing verifier
    if (TruthTableVerifier) {
      try {
        this.existingVerifier = new TruthTableVerifier();
        console.log('📋 VerificationService: Using existing TruthTableVerifier');
      } catch (e) {
        console.log('📋 VerificationService: Using inline fallback implementation');
      }
    }
  }

  /**
   * Try the Z3 SMT solver. Returns:
   *   { kind: 'ok',          valid: boolean, ms: number }  — Z3 decided
   *   { kind: 'unavailable', error?: string }              — Z3 not loadable / crashed
   * Marks z3Status sticky-unavailable after the first failure so we don't
   * re-pay the failed-init cost on every call.
   */
  private async tryZ3(premises: string[], conclusion: string): Promise<
    { kind: 'ok'; valid: boolean; ms: number } | { kind: 'unavailable'; error?: string }
  > {
    if (this.z3Status === 'unavailable') return { kind: 'unavailable' };
    if (this.z3Verifier === null) {
      this.z3Verifier = new Z3Verifier();
    }
    try {
      const t0 = Date.now();
      const valid = await this.z3Verifier.entails(premises, conclusion);
      const ms = Date.now() - t0;
      if (this.z3Status === 'untried') {
        this.z3Status = 'ok';
        console.log(`📋 VerificationService: Z3 ACTIVE (first query ${ms}ms)`);
      }
      this.stats.z3Checks++;
      console.log(`   ⚙️  Z3: entails=${valid} (${ms}ms, atoms≈${this.estimateAtoms(premises, conclusion)})`);
      return { kind: 'ok', valid, ms };
    } catch (e) {
      this.stats.z3Failures++;
      if (this.z3Status === 'untried') {
        this.z3Status = 'unavailable';
        console.warn(`📋 VerificationService: Z3 UNAVAILABLE (${e instanceof Error ? e.message : e}); using inline fallback`);
      }
      return { kind: 'unavailable', error: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Quick atom estimate for log line (uses inline regex; same as inline path). */
  private estimateAtoms(premises: string[], conclusion: string): number {
    const all = [...premises, conclusion].join(' ');
    const m = all.match(/[A-Z]/g) || [];
    return new Set(m).size;
  }

  /**
   * Z3 path for tautology checks. Parallels tryZ3() — same lazy-init,
   * same sticky-status policy. Added 2026-04-26 to close the verifyTautology
   * silent-FALSE-above-cap bug + the inline parseImplication left-associativity
   * bug (both surfaced empirically by tests/__validate_z3_pipeline.ts E2/E3).
   */
  private async tryZ3Tautology(formula: string): Promise<
    { kind: 'ok'; valid: boolean; ms: number } | { kind: 'unavailable'; error?: string }
  > {
    if (this.z3Status === 'unavailable') return { kind: 'unavailable' };
    if (this.z3Verifier === null) {
      this.z3Verifier = new Z3Verifier();
    }
    try {
      const t0 = Date.now();
      const valid = await this.z3Verifier.isTautology(formula);
      const ms = Date.now() - t0;
      if (this.z3Status === 'untried') {
        this.z3Status = 'ok';
        console.log(`📋 VerificationService: Z3 ACTIVE (first query ${ms}ms)`);
      }
      this.stats.z3Checks++;
      console.log(`   ⚙️  Z3 (taut): isTautology=${valid} (${ms}ms)`);
      return { kind: 'ok', valid, ms };
    } catch (e) {
      this.stats.z3Failures++;
      if (this.z3Status === 'untried') {
        this.z3Status = 'unavailable';
        console.warn(`📋 VerificationService: Z3 UNAVAILABLE (${e instanceof Error ? e.message : e}); using inline fallback`);
      }
      return { kind: 'unavailable', error: e instanceof Error ? e.message : String(e) };
    }
  }
  
  // ---------------------------------------------------------------------------
  // MAIN VERIFICATION METHODS
  // ---------------------------------------------------------------------------
  
  /**
   * Verify that a derivation is sound: premises ⊨ conclusion
   */
  async verifyDerivation(check: DerivationCheck): Promise<VerificationResult> {
    // §1.4 observation (non-math0 cost-authorities design §2): verifyDerivation
    // is THE verification-service chokepoint — the free verify()/verifyOutcome()
    // helpers, the classical DomainPack verifier, candidate/technique checks and
    // the generalization tester ALL route through here. One entry increment
    // counts every governed judge invocation exactly once; with no ambient sink
    // bound (the default) this line is a no-op and behavior is unchanged.
    ambientCostSink()?.judgeCall();
    const startTime = Date.now();
    this.stats.totalChecks++;
    
    // Check cache
    const cacheKey = this.makeCacheKey('derivation', check);
    if (this.config.cacheResults && this.cache.has(cacheKey)) {
      this.stats.cacheHits++;
      return this.cache.get(cacheKey)!;
    }
    
    try {
      const result = await this.checkEntailment(check.premises, check.conclusion);

      const exact = isExactVerifier(result.decider);
      const verificationResult: VerificationResult = {
        valid: exact && result.valid,
        verifier: result.decider,                                    // VER-1: the TRUE decider, not always the primary
        decision: exact ? (result.valid ? 'entailed' : 'refuted') : 'inconclusive',
        confidence: deciderConfidence(result.decider, result.valid), // VER-1: honest — heuristic/none are low, not 1.0
        timeMs: Date.now() - startTime,
        ...(!exact ? { advisoryValid: result.valid } : {}),
      };

      if (this.config.cacheResults) {
        this.cache.set(cacheKey, verificationResult);
      }

      return verificationResult;

    } catch (error) {
      this.stats.failures++;
      return {
        valid: false,                     // fail-CLOSED: an error never yields a "valid" soundness claim
        verifier: 'none',                 // VER-1: no verifier decided — do not claim the primary decided
        decision: 'fault',
        confidence: 0,
        timeMs: Date.now() - startTime,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }
  
  /**
   * Verify that a candidate rule is sound for a specific instance
   */
  async verifyCandidateRule(
    candidate: CandidateRule,
    testCase: { premises: string[]; expectedConclusion: string }
  ): Promise<VerificationResult> {
    // For a rule to be sound, applying it to the premises should entail the conclusion
    return this.verifyDerivation({
      premises: testCase.premises,
      conclusion: testCase.expectedConclusion
    });
  }
  
  /**
   * Verify that a technique is sound by checking multiple instances
   */
  async verifyTechnique(
    technique: TechniqueTemplate,
    testCases: Array<{ premises: string[]; conclusion: string }>
  ): Promise<{ allValid: boolean; results: VerificationResult[]; passRate: number }> {
    const results: VerificationResult[] = [];
    let passed = 0;

    for (const testCase of testCases) {
      const result = await this.verifyDerivation({
        premises: testCase.premises,
        conclusion: testCase.conclusion
      });
      results.push(result);
      if (isExactVerification(result)) passed++;
    }

    return {
      allValid: passed === testCases.length,
      results,
      passRate: testCases.length > 0 ? passed / testCases.length : 0
    };
  }
  
  /**
   * Check if a formula is a tautology
   */
  async verifyTautology(formula: string): Promise<VerificationResult> {
    const startTime = Date.now();
    this.stats.totalChecks++;
    
    const cacheKey = this.makeCacheKey('tautology', { formula });
    if (this.config.cacheResults && this.cache.has(cacheKey)) {
      this.stats.cacheHits++;
      return this.cache.get(cacheKey)!;
    }
    
    try {
      const result = await this.checkTautology(formula);
      
      const exact = isExactVerifier(result.decider);
      const verificationResult: VerificationResult = {
        valid: exact && result.valid,
        verifier: result.decider,                                    // VER-1: true decider
        decision: exact ? (result.valid ? 'entailed' : 'refuted') : 'inconclusive',
        confidence: deciderConfidence(result.decider, result.valid), // VER-1: honest confidence
        timeMs: Date.now() - startTime,
        ...(!exact ? { advisoryValid: result.valid } : {}),
      };
      
      if (this.config.cacheResults) {
        this.cache.set(cacheKey, verificationResult);
      }
      
      return verificationResult;
      
    } catch (error) {
      this.stats.failures++;
      return {
        valid: false,                     // fail-CLOSED: an error never yields a "valid" soundness claim
        verifier: 'none',                 // VER-1: no verifier decided — do not claim the primary decided
        decision: 'fault',
        confidence: 0,
        timeMs: Date.now() - startTime,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }
  
  // ---------------------------------------------------------------------------
  // CORE VERIFICATION LOGIC (Truth Table Implementation)
  // ---------------------------------------------------------------------------
  
  private async checkEntailment(premises: string[], conclusion: string): Promise<{ valid: boolean; decider: VerifierType }> {
    // Z3 SMT first — no atom cap, handles CASE_ANALYSIS, exact decision procedure.
    // Per Monday's directive (2026-04-26): Z3 is the new primary; inline truth
    // table + heuristic stays as fallback for when Z3 is unavailable.
    const z3Result = await this.tryZ3(premises, conclusion);
    if (z3Result.kind === 'ok') {
      return { valid: z3Result.valid, decider: 'z3' };   // VER-1: Z3 truly decided
    }

    // Delegate to the exact in-repo verifier. Its inability to decide MUST
    // propagate to verifyDerivation's typed `fault`; falling through after a
    // parse/cap exception would turn "did not decide" into an exact false.
    if (this.existingVerifier) {
      this.stats.delegatedToExisting++;
      return { valid: await this.existingVerifier.entails(premises, conclusion), decider: 'truth-table' };
    }

    // INLINE FALLBACK: premises ⊨ conclusion ⇔ (premises ∧ ¬conclusion) is unsatisfiable

    // Extract all variables
    const allFormulas = [...premises, conclusion];
    const variables = this.extractVariables(allFormulas.join(' '));
    console.log(`   ⚙️  Inline fallback used (atoms=${variables.length})`);

    if (variables.length > this.config.maxTruthTableVars) {
      console.warn(`Too many variables (${variables.length}) for truth-table — HEURISTIC guess (VER-1: reported as decider='heuristic', low confidence, so soundness callers fail CLOSED)`);
      return { valid: this.heuristicEntailmentCheck(premises, conclusion), decider: 'heuristic' };
    }

    this.stats.truthTableChecks++;

    // Generate all truth assignments
    const assignments = this.generateAssignments(variables);

    // Check if there exists an assignment where all premises are true but conclusion is false
    for (const assignment of assignments) {
      const premisesTrue = premises.every(p => this.evaluateFormula(p, assignment));
      const conclusionTrue = this.evaluateFormula(conclusion, assignment);

      // If we find a counterexample, entailment fails
      if (premisesTrue && !conclusionTrue) {
        return { valid: false, decider: 'truth-table' };
      }
    }

    // No counterexample found, entailment holds
    return { valid: true, decider: 'truth-table' };
  }
  
  private async checkTautology(formula: string): Promise<{ valid: boolean; decider: VerifierType }> {
    // Z3 SMT first — handles any atom count, parses right-associative
    // implications correctly.
    const z3Result = await this.tryZ3Tautology(formula);
    if (z3Result.kind === 'ok') {
      return { valid: z3Result.valid, decider: 'z3' };
    }

    // Delegate to the same strict exact verifier used by entailment. Its
    // tokenizer rejects unknown characters, its parser rejects malformed
    // syntax, and its variable cap throws. verifyTautology's outer catch turns
    // any such inability-to-decide into a typed fault; it is never relabelled
    // as an exact false verdict.
    if (this.existingVerifier) {
      this.stats.delegatedToExisting++;
      return {
        valid: await this.existingVerifier.isTautology(formula),
        decider: 'truth-table',
      };
    }

    // No exact fallback is installed. Do not resurrect the historical lenient
    // inline parser: absence is explicitly inconclusive.
    return { valid: false, decider: 'none' };
  }
  
  /**
   * Heuristic check for entailment when truth-table is too expensive
   */
  private heuristicEntailmentCheck(premises: string[], conclusion: string): boolean {
    // Simple structural checks for common patterns

    // Check: conclusion is one of the premises (identity)
    if (premises.includes(conclusion)) {
      return true;
    }

    // Iterated forward-chain MP: if we have A and A→B, derive B; repeat to fixed point.
    // Covers N-step MP chains (A, A→B, B→C, …) that single-step heuristics miss.
    {
      const derived = new Set<string>(premises);
      let changed = true;
      while (changed) {
        changed = false;
        for (const f of Array.from(derived)) {
          const m = f.match(/^(.+?)→(.+)$/);
          if (!m) continue;
          const antecedent = m[1].trim();
          const consequent = m[2].trim();
          if (derived.has(antecedent) && !derived.has(consequent)) {
            derived.add(consequent);
            changed = true;
            if (consequent === conclusion) return true;
          }
        }
      }
      if (derived.has(conclusion)) return true;
    }

    // Check: DETACHMENT pattern (P, P→Q ⊢ Q)
    // If we have P and P→Q, then Q is entailed
    for (const premise of premises) {
      const implMatch = premise.match(/^(.+?)→(.+)$/);
      if (implMatch) {
        const antecedent = implMatch[1].trim();
        const consequent = implMatch[2].trim();
        if (premises.includes(antecedent) && consequent === conclusion) {
          return true;
        }
      }
    }

    // Check: INVERSION pattern (P→Q, ¬Q ⊢ ¬P)
    // If we have P→Q and ¬Q, then ¬P is entailed
    for (const premise of premises) {
      const implMatch = premise.match(/^(.+?)→(.+)$/);
      if (implMatch) {
        const antecedent = implMatch[1].trim();
        const consequent = implMatch[2].trim();
        if (premises.includes(`¬${consequent}`) && conclusion === `¬${antecedent}`) {
          return true;
        }
      }
    }

    // Check: COMPOSITION pattern (P→Q, Q→R ⊢ P→R)
    // If we have P→Q and Q→R, then P→R is entailed
    const implConclusion = conclusion.match(/^(.+?)→(.+)$/);
    if (implConclusion) {
      const startVar = implConclusion[1].trim();
      const endVar = implConclusion[2].trim();

      // Look for a chain
      for (const p1 of premises) {
        const m1 = p1.match(/^(.+?)→(.+)$/);
        if (m1 && m1[1].trim() === startVar) {
          const mid = m1[2].trim();
          for (const p2 of premises) {
            const m2 = p2.match(/^(.+?)→(.+)$/);
            if (m2 && m2[1].trim() === mid && m2[2].trim() === endVar) {
              return true;
            }
          }
        }
      }
    }

    // Check: ELIMINATION pattern (P∨Q, ¬P ⊢ Q)
    // If we have P∨Q and ¬P, then Q is entailed
    for (const premise of premises) {
      const disjMatch = premise.match(/^(.+?)∨(.+)$/);
      if (disjMatch) {
        const left = disjMatch[1].trim();
        const right = disjMatch[2].trim();
        if (premises.includes(`¬${left}`) && right === conclusion) {
          return true;
        }
        if (premises.includes(`¬${right}`) && left === conclusion) {
          return true;
        }
      }
    }

    // Check: CASE_ANALYSIS pattern (P∨Q, P→R, Q→R ⊢ R)
    // Added 2026-04-26: empirically the heuristic was returning silent-FALSE
    // on H4-shape problems because no pattern matched. Closes that hole for
    // disjunctive elimination converging on a shared consequent.
    for (const premise of premises) {
      const disjMatch = premise.match(/^(.+?)∨(.+)$/);
      if (!disjMatch) continue;
      const left = disjMatch[1].trim();
      const right = disjMatch[2].trim();
      const leftImpl = `${left}→${conclusion}`;
      const rightImpl = `${right}→${conclusion}`;
      if (premises.includes(leftImpl) && premises.includes(rightImpl)) {
        return true;
      }
    }

    // Cannot determine - return false (conservative)
    console.warn(`Heuristic check inconclusive for: ${premises.join(', ')} ⊨ ${conclusion}`);
    return false;
  }
  
  // ---------------------------------------------------------------------------
  // FORMULA EVALUATION
  // ---------------------------------------------------------------------------
  
  private extractVariables(formula: string): string[] {
    // Extract single capital letters as variables
    const matches = formula.match(/[A-Z]/g) || [];
    return [...new Set(matches)].sort();
  }
  
  private generateAssignments(variables: string[]): Record<string, boolean>[] {
    const assignments: Record<string, boolean>[] = [];
    const count = Math.pow(2, variables.length);
    
    for (let i = 0; i < count; i++) {
      const assignment: Record<string, boolean> = {};
      variables.forEach((variable, index) => {
        assignment[variable] = ((i >> index) & 1) === 1;
      });
      assignments.push(assignment);
    }
    
    return assignments;
  }
  
  private evaluateFormula(formula: string, assignment: Record<string, boolean>): boolean {
    // Tokenize and parse
    const tokens = this.tokenize(formula);
    return this.parseAndEvaluate(tokens, assignment);
  }
  
  private tokenize(formula: string): string[] {
    const tokens: string[] = [];
    let i = 0;
    
    while (i < formula.length) {
      const char = formula[i];
      
      // Skip whitespace
      if (/\s/.test(char)) {
        i++;
        continue;
      }
      
      // Operators
      if (char === '¬' || char === '∧' || char === '∨' || char === '→' || char === '↔') {
        tokens.push(char);
        i++;
        continue;
      }
      
      // Parentheses
      if (char === '(' || char === ')') {
        tokens.push(char);
        i++;
        continue;
      }
      
      // Variables (single capital letters)
      if (/[A-Z]/.test(char)) {
        tokens.push(char);
        i++;
        continue;
      }
      
      // Skip unknown characters
      i++;
    }
    
    return tokens;
  }
  
  private parseAndEvaluate(tokens: string[], assignment: Record<string, boolean>): boolean {
    let pos = 0;
    
    const parseExpr = (): boolean => {
      return parseBiconditional();
    };
    
    const parseBiconditional = (): boolean => {
      let left = parseImplication();
      while (pos < tokens.length && tokens[pos] === '↔') {
        pos++;
        const right = parseImplication();
        left = left === right;
      }
      return left;
    };
    
    const parseImplication = (): boolean => {
      // Right-associative: A→B→C parses as A→(B→C). Was left-associative
      // pre-2026-04-26; that bug made the K combinator (A→B→A) evaluate as
      // (A→B)→A — falsifiable at A=F — and silently report it as not a
      // tautology. Recurse for the RHS instead of looping on LHS.
      const left = parseDisjunction();
      if (pos < tokens.length && tokens[pos] === '→') {
        pos++;
        const right = parseImplication();  // recursive call → right-assoc
        return !left || right;
      }
      return left;
    };
    
    const parseDisjunction = (): boolean => {
      let left = parseConjunction();
      while (pos < tokens.length && tokens[pos] === '∨') {
        pos++;
        const right = parseConjunction();
        left = left || right;
      }
      return left;
    };
    
    const parseConjunction = (): boolean => {
      let left = parseNegation();
      while (pos < tokens.length && tokens[pos] === '∧') {
        pos++;
        const right = parseNegation();
        left = left && right;
      }
      return left;
    };
    
    const parseNegation = (): boolean => {
      if (pos < tokens.length && tokens[pos] === '¬') {
        pos++;
        return !parseNegation();
      }
      return parseAtom();
    };
    
    const parseAtom = (): boolean => {
      if (pos < tokens.length && tokens[pos] === '(') {
        pos++;
        const result = parseExpr();
        if (pos < tokens.length && tokens[pos] === ')') {
          pos++;
        }
        return result;
      }
      
      if (pos < tokens.length && /[A-Z]/.test(tokens[pos])) {
        const variable = tokens[pos];
        pos++;
        return assignment[variable] ?? false;
      }
      
      // Unexpected token
      return false;
    };
    
    return parseExpr();
  }
  
  // ---------------------------------------------------------------------------
  // UTILITY METHODS
  // ---------------------------------------------------------------------------
  
  private makeCacheKey(type: string, data: any): string {
    // Canonical keying (OI-ECN-035): alpha-equivalent derivation/tautology queries share a cache entry.
    // {P, P→Q}⊨Q, {A, A→B}⊨B, {X, X→Y}⊨Y → all hit the same key.
    // Backed by `canonical.ts` (first mining anchor).
    // FOL guard (Stage-4): `canonicalKey`/`acKey` are PROPOSITIONAL alpha-renamers
    // and can COLLIDE distinct FOL formulas (e.g. they rename constants, so
    // `R(a,b)⊢R(b,a)` and `R(a,b)⊢R(a,c)` would share a key — an unsound cache
    // hit). For any FOL-bearing query, key on the EXACT formulas instead, so the
    // propositional alpha-caching benefit is preserved without FOL collisions.
    if (type === 'derivation' && data && Array.isArray(data.premises) && typeof data.conclusion === 'string') {
      const isFol = data.premises.some((p: string) => containsFOLSyntax(p)) || containsFOLSyntax(data.conclusion);
      if (isFol) return `derivation-fol:${JSON.stringify({ p: data.premises, c: data.conclusion })}`;
      return `derivation:${canonicalKey(data.premises, data.conclusion)}`;
    }
    if (type === 'tautology' && data && typeof data.formula === 'string') {
      if (containsFOLSyntax(data.formula)) return `tautology-fol:${data.formula}`;
      return `tautology:${acKey(data.formula)}`;
    }
    // Fallback for any future cache-key type not covered above.
    return `${type}:${JSON.stringify(data)}`;
  }
  
  /**
   * Get verification statistics
   */
  getStats(): typeof this.stats {
    return { ...this.stats };
  }
  
  /**
   * Clear the cache
   */
  clearCache(): void {
    this.cache.clear();
  }
  
  /**
   * Get config
   */
  getConfig(): VerificationConfig {
    return { ...this.config };
  }
  
  /**
   * Update config
   */
  updateConfig(config: Partial<VerificationConfig>): void {
    this.config = { ...this.config, ...config };
  }
}

// =============================================================================
// CONVENIENCE EXPORTS
// =============================================================================

/** Default verification service instance */
export const defaultVerifier = new VerificationService();

/**
 * Quick verification helper
 */
export async function verify(
  premises: string[],
  conclusion: string
): Promise<boolean> {
  const result = await defaultVerifier.verifyDerivation({ premises, conclusion });
  return isExactVerification(result);
}

/**
 * verifyOutcome — same decision as verify(), but carries the VER-1 true decider
 * instead of collapsing to a bare boolean. Phase 1a (OI-ECN-083): the classical
 * DomainPack's verifier delegates here; `.ok` is byte-identical to verify()'s
 * return because both read `verifyDerivation(...).valid` from the same default
 * verifier. The decider is surfaced for the math pack and for honest verifier-path
 * reporting; nothing in the classical path reads it, so behavior is unchanged.
 */
export async function verifyOutcome(
  premises: string[],
  conclusion: string
): Promise<VerificationOutcome> {
  const result = await defaultVerifier.verifyDerivation({ premises, conclusion });
  const v = String(result.verifier);
  // Post-CL-2/VER-1: the classical service now reports the TRUE decider incl. the new
  // 'heuristic' and 'none' values — map them to DomainPack semantics precisely
  // (Fable review follow-up 2026-07-02: 'heuristic' was falling to 'unknown').
  const decider: Decider =
    v === 'z3' ? 'z3'
    : (v.indexOf('truth') !== -1 || v === 'tt') ? 'truth-table'
    : v === 'coq' ? 'coq'
    : (v === 'heuristic' || v === 'mock') ? 'heuristic'
    : v === 'none' ? 'halted'
    : 'unknown';
  return { ok: isExactVerification(result), decider };
}

/**
 * Quick tautology check
 */
export async function isTautology(formula: string): Promise<boolean> {
  const result = await defaultVerifier.verifyTautology(formula);
  return isExactVerification(result);
}
