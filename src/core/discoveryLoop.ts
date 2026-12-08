/**
 * DiscoveryLoop - The Core ECN Evolution Engine
 * 
 * This is the main loop that implements goal-directed discovery:
 * 
 * PROBLEM → ATTEMPT → FAILURE → GAP ANALYSIS → TARGETED MUTATION →
 * VERIFICATION → GENERALIZATION → EUCE QUALITY GATE → PROMOTE
 * 
 * Key principle: The discoverer NEVER sees rule labels (MP, MT, etc).
 * Those exist only in the oracle for evaluation.
 */

import { GapAnalyzer, ProofAttempt, GapSpec, PatternTemplate, StructuralForm, formulasStructurallyEqual } from './gapAnalyzer';
import {
  TargetedMutator, CandidateRule, MutatorConfig, CandidateGeneralizationEvidence,
} from './targetedMutator';
import { TechniqueLibrary, TechniqueTemplate, TransformationType } from './techniqueLibrary';
import { VerificationService, isExactRefutation, isExactVerifier } from './verificationService';
import {
  ProgramInterpreter,
  ProgramExpr,
  inferFormType,
  FormType,
  usesBindings,
  isProofStructureProgram,
  ProofContext,
  unifyPatterns,
  Bindings,
  wrapIfCompound,
  findTopLevelImplicationSplit,
  decomposeNegationCompound,
  flattenTopLevelDisjunction
} from './primitiveDSL';
import { verify } from './verificationService';
import { DomainPack } from './domainPack';
import { makeClassicalDomainPack } from '../domains/classical/classicalDomainPack';
import { CostCounterSink } from './audit/costCounterSink';

// NEW: Governance Modules
import { ContradictionEngine } from './contradiction/contradictionEngine';
import { SymbolicPressureRegulator } from './governance/symbolicPressureRegulator';
import { GoalGuard } from './governance/goalGuard';
import { selectNextStrategy, selectNextStrategyWithSteering, computeAstDepth, Strategy } from './governance/mleSelector';
// VV.33: active contradiction-driven steering — types + helpers.
import type { SteeringContext } from './governance/activeSteering';
import { defaultSteeringAuditLog } from './governance/activeSteering';
import type { ResolutionStrategyKind } from './contradiction/resolutionStrategyGenerator';
// VV.36: MAL — observational governance-event ledger.
import { defaultMutationAuditLedger } from './audit/mutationAuditLedger';
// VV.52 (Stage 1 GGMV): ContextLedger for positive-assumption sub-discharge.
import { ContextLedger } from './ggmv/contextLedger';
// VV.59 — FOL universal-instantiation pure module + hook driver.
import { enumerateUniversalInstantiations, hasUniversalPremise } from './fol/universalInstantiation';
import { parseFOLFormula } from './fol/parser';
import { substituteTerm, serializeFormula, freeConstants } from './fol/substitution';
import { synthesizeFromGoalStructure } from './synthesis/structuralSynthesis';
import { FailureMemorySystem, ContradictionVectorSnapshot } from './memory/failureMemory';
import { TraceCollector } from './trace';
import { canonicalKey } from './canonical';
import { AbstractionStore } from './abstractionStore';
import { DeterministicRNG } from '../DeterministicRNG';
import { RNGState } from './persistence/QueueState';
// VV.83 — decision-affecting judgment (Option A): Ledger-informed ordering bias.
import { TechniqueJudgmentRecord, computeTechniqueKey } from './judgment/observationalLedger';
import { extractPatternFromForms } from './patternExtractor';
import { ImpactWeightedNoveltyFilter, IwnfDecision } from './governance/noveltyFilter';
import { ThresholdOracle } from './governance/thresholdOracle';
import { ContradictionWhitelistEngine } from './contradiction/contradictionWhitelistEngine';
import { ResolutionStrategyGenerator } from './contradiction/resolutionStrategyGenerator';
import type { ContradictionVector, ContradictionVectorSource } from './contradiction/contradictionVector';
import type { ContradictionEvidence } from './contradiction/contradictionTaxonomy';
import type { CweDecisionPayload, RsgDecisionPayload } from './memory/failureMemory';
// VV.30 Module 8 — standalone Mutation Sandbox Engine + Behavior Tracer +
// Delta Comparator. Measurement-only in this pass: no active solver steering.
import { SandboxRunner, projectToShadowOutcome } from './sandbox/sandboxRunner';
import { BehaviorTracer } from './sandbox/behaviorTracer';
import { DeltaComparator, summarizeDelta, DEFAULT_DELTA_WEIGHTS } from './sandbox/deltaComparator';
import type { BehavioralDelta, BehavioralDeltaSummary, DeltaComparatorContext } from './sandbox/deltaComparator';
import type { BehaviorTrace } from './sandbox/behaviorTracer';
import {
  CandidateQuarantine,
  QuarantineEntry,
  ShadowOutcome,
} from './governance/candidateQuarantine';
import { EUCEngine, EuceEvalInput } from './euce';
import { reachableScan } from './reachableScan';

// =============================================================================
// TYPES
// =============================================================================

/** Problem as seen by the discoverer (NO RULE LABELS) */
export interface DiscoveryProblem {
  id: string;
  premises: string[];
  conclusion: string;
  level: number;
}

/** BANNED FIELDS - these must NEVER appear in DiscoveryProblem */
const BANNED_ORACLE_FIELDS = [
  'meta', 'oracle', 'rule', 'expectedRule', 'groundTruth', 'label',
  'solution', 'proof', 'hint', 'answer', 'expected', 'target', 'annotation'
];
const BANNED_ORACLE_SET: ReadonlySet<PropertyKey> = new Set(BANNED_ORACLE_FIELDS);

/** BANNED VOCABULARY - these patterns must NEVER appear in string values */
const BANNED_VOCABULARY_PATTERNS = [
  /modus/i, /ponens/i, /tollens/i,
  /\bmp\b/i, /\bmt\b/i, /\bhs\b/i, /\bds\b/i,
  /ground.?truth/i, /expected.?rule/i
];

/** BANNED ID PATTERNS - IDs must not leak rule information */
const BANNED_ID_PATTERNS = [
  /^mp_/i, /^mt_/i, /^hs_/i, /^ds_/i,
  /_mp_/i, /_mt_/i, /_hs_/i, /_ds_/i,
  /modus/i, /ponens/i, /tollens/i
];

/**
 * Anti-cheat guard: Ensures a problem object contains no oracle leaks.
 * Throws an error if any banned field, vocabulary, or ID pattern is found.
 * 
 * This does DEEP TRAVERSAL to catch nested leaks.
 * 
 * This is CRITICAL for oracle separation - the discoverer must never see
 * what rule is "expected" to solve a problem.
 */
export function assertNoOracleLeak(problem: any, context: string = '', _visited: Set<any> = new Set()): void {
  // Non-object inputs (null / undefined / primitive / function) carry no reachable
  // fields — return silently, preserving the original defensive early-return.
  if (problem === null || typeof problem !== 'object') return;

  // Traversal is delegated to the shared `reachableScan` walker, which closes this
  // guard's prior COMPLETENESS gaps — the old `Object.keys` recursion missed banned
  // fields nested behind non-enumerable / symbol / prototype-inherited / Map-entry
  // links (SEAM-001) — and its TOTALITY gaps: a throwing getter now fails closed to
  // an ORACLE leak instead of crashing the gate, and a churning prototype chain is
  // bounded instead of hanging. Contract preserved: THROWS on a hit with an
  // ORACLE-prefixed message (the invariant suite regexes on /ORACLE/); the `visited`
  // parameter stays in the signature for callers (the walker owns its cycle guard).
  const stop = reachableScan<string>(problem, {
    onKeys: (keys, path) => {
      for (const k of keys) if (BANNED_ORACLE_SET.has(k)) {
        return `ORACLE LEAK DETECTED: banned field "${String(k)}" at ${path}. Context: ${context}. The discoverer must NEVER see rule labels or ground truth.`;
      }
      return null;
    },
    onString: (value, path) => {
      if (path.endsWith('.id')) {
        for (const p of BANNED_ID_PATTERNS) if (p.test(value)) return `ORACLE LEAK IN ID: id "${value}" at ${path} matches ${p}. IDs must not leak rule information.`;
      }
      for (const p of BANNED_VOCABULARY_PATTERNS) if (p.test(value)) return `ORACLE VOCABULARY LEAK: value "${value}" at ${path} matches ${p}. Context: ${context}`;
      return null;
    },
  }, context || 'problem');
  if (stop === null) return;
  if (stop.kind === 'unscannable') {
    throw new Error(`ORACLE LEAK DETECTED (fail-closed): unscannable input (${stop.reason}) at ${stop.path}. Context: ${context}. Unscannable input is treated as a leak.`);
  }
  throw new Error(stop.detail);
}

/** Result of attempting a problem */
export interface AttemptResult {
  success: boolean;
  derivedFacts: string[];
  stepsUsed: number;
  techniqueUsed?: string;
  failureReason?: 'stuck' | 'timeout' | 'error';
  /**
   * Phase 5 (OI-ECN-069): count of (technique, input-tuple) combinations
   * actually evaluated during this attempt. Reflects the true cost of
   * forward chaining — orthogonal to `stepsUsed` (successful derivations)
   * because set semantics collapses duplicates. Always populated; with
   * `searchEfficiency=true` this number is the primary signal of savings.
   */
  combinationsAttempted?: number;

  // ── Phase 6 (OI-ECN-070) path-bias instrumentation ──
  /** Combinations that passed top-K prioritization and were evaluated. */
  prioritizedCount?: number;
  /** Combinations filtered out by top-K (scored below the cap). */
  skippedByTopK?: number;
  /** True if a no-progress round triggered one-shot fail-safe fallback. */
  fallbackTriggered?: boolean;

  // ── Phase 3-C (OI-ECN-071) expectation / prediction-failure instrumentation ──
  /** Round index when fallback fired; -1 if never. */
  fallbackFiredAtRound?: number;
  /** Count of rounds where pathBias was active and produced new facts. */
  roundsWithPathBiasProgress?: number;
  /** Total rounds that ran in the attempt. */
  totalRounds?: number;
  /**
   * Classification of the attempt's expectation behavior:
   *   - 'n/a'     — pathBias was disabled (pathBiasK=0)
   *   - 'success' — pathBias ran every round without fallback
   *   - 'failure' — fallback fired at round 0 (pathBias never productive)
   *   - 'partial' — fallback fired at round ≥1 (pathBias productive for
   *                 some rounds, then required rescue)
   */
  expectationClassification?: 'n/a' | 'success' | 'failure' | 'partial';
  /** Per-round observation log (capped at 10 entries) for detailed inspection. */
  expectationLog?: Array<{
    round: number;
    pathBiasWasActive: boolean;
    madeProgress: boolean;
    fallbackFiredThisRound: boolean;
  }>;

  // ── Phase 3-F (OI-ECN-072) partial-failure analytics ──
  /**
   * Fine-grained (round, technique, combo) outcome log. Each entry records
   * one combo's score + execute outcome. Used for partial-failure analysis:
   * comparing heuristic predictions (prioritized-*) against what actually
   * worked (exhaustive-productive) to extract structural patterns. Capped
   * at 500 entries.
   */
  analyticsLog?: Array<{
    round: number;
    technique: string;
    inputs: string[];
    score: number;
    outcome: 'prioritized-productive' | 'prioritized-unproductive' | 'skipped' | 'exhaustive-productive' | 'exhaustive-unproductive';
    output?: string;
  }>;

  // ── Phase 7 (OI-ECN-074) feasibility-aware selection counters ──
  topKExecutableCount?: number;
  topKNonExecutableCount?: number;
  skippedExecutableCount?: number;
  skippedNonExecutableCount?: number;

  // ── Phase 8 (OI-ECN-076) pattern-assist bonus counter ──
  /** Count of combos that received the +5 pattern-assist bonus this attempt. */
  patternAssistBonusCount?: number;

  // ── VV.83 (decision-affecting judgment, Option A) bonus counter ──
  /** Count of combos that received the Ledger judgment bonus this attempt. */
  judgmentBonusCount?: number;

  // ── Phase 9 (OI-ECN-078) inter-technique prioritization instrumentation ──
  /**
   * Shared round budget (max combinations permitted per round across all
   * techniques). 0/undefined = Phase 9 disabled (each technique gets full
   * pathBiasK). When > 0, techniques compete for slots within this cap.
   */
  roundBudget?: number;
  /**
   * Count of (round, technique) pairs where the technique was deferred/skipped
   * because the round budget was exhausted. A non-zero value means memory
   * (matched-first ordering) denied execution slots to unmatched techniques.
   */
  techniquesDeferredByBudget?: number;
  /**
   * Per-technique total combos executed across the attempt — lets tests
   * verify that matched techniques received more budget than unmatched.
   * Indexed by technique.id (string key order matches ReasoningEngine run).
   */
  budgetConsumedByTechnique?: Array<[string, number]>;
  /**
   * Per-round budget log (capped at 10 rounds). Captures technique order,
   * which techniques were deferred, and how much each one consumed.
   */
  budgetLog?: Array<{
    round: number;
    orderedTechniques: string[];
    deferred: string[];
    consumed: Array<[string, number]>;
    budgetRemainingAfter: number;
  }>;

  // ── Layer 0 / Candidate 1 (OI-073, 2026-04-25) soundness instrumentation ──
  /**
   * Per-round soundness log (capped at 20 rounds). Each entry records the
   * total fact count, sound fact count, and sound-delta vs the previous
   * round. Sound delta = 0 indicates impasse perceived under Candidate 1
   * progress semantics — gap analysis should fire upstream as a result.
   */
  soundnessLog?: Array<{
    round: number;
    totalFacts: number;
    soundFacts: number;
    soundDelta: number;
  }>;
  /**
   * Layer 0 / Candidate 1 (OI-073, 2026-04-25). The sound subset of
   * `derivedFacts` — facts whose entire derivation chain is unification-
   * correct (premises + facts derived through verified unification at every
   * step). Used by `runRound` to feed the gap analyzer ONLY sound facts,
   * preventing OI-073's spurious COMPOSITION outputs from polluting gap
   * classification (which otherwise mis-identifies the gap because of
   * fictional implications and unsoundly-derived goal atoms).
   */
  soundDerivedFacts?: string[];

  /**
   * Layer 0 follow-up — Track 2 multi-solution probe (2026-04-25). When the
   * engine ran in multi-solution probe mode, this is the value of
   * `combinationsAttempted` at the moment of the first sound goal-reach.
   * Undefined when probe mode was off OR the goal was never sound-reached.
   * Validation scripts use this to identify which `analyticsLog` entries
   * were captured during the post-first-goal exploration window.
   */
  firstGoalReachAt?: number;
}

/** Result of a discovery round */
export interface DiscoveryRoundResult {
  problemId: string;
  solved: boolean;
  newTechniquePromoted: boolean;
  techniqueId?: string;
  gapSpec?: GapSpec;
  candidatesGenerated: number;
  candidatesVerified: number;
  /**
   * Phase 5: total combinations evaluated across all chaining attempts in
   * this round. Surfaced from ReasoningEngine.attempt's combinationsAttempted.
   * Orthogonal to stepsUsed (successful derivations). Primary efficiency metric.
   */
  combinationsAttempted?: number;
  /**
   * Layer 1 diagnostic (OI-073, 2026-04-26) — early-termination instrumentation
   * per Monday's directive: surface `firstGoalReachAt` (combinations attempted
   * at the moment of first goal reach) at the round level. Lets probes
   * compare time-to-first-solution vs total combinations explored.
   * Undefined when goal was not reached this round.
   * Pure observation; no behavior change.
   */
  firstGoalReachAt?: number;
  /**
   * A1 (2026-07-07, foundation-integrity): TYPED BOUNDARY for the two real
   * classical failure conditions — post-hoc typing derived from the round's
   * own result fields, NEVER a solve-path branch:
   *   'BLOCKED-unsupported-fragment' — the gap classified to an UNKNOWN
   *     transformation (structure the engine has no vocabulary for);
   *   'BLOCKED-search-bound'         — candidate paths were generated and
   *     exhausted without closing the goal.
   * Undefined on solves and on governance/rest blocks (GGMV, throttle),
   * which honestly remain 'undecided' — no induction wall is invented.
   */
  wallTag?: string;
}

/** Configuration for the discovery loop */
export interface DiscoveryConfig {
  /** Maximum candidates to generate per gap */
  maxCandidatesPerGap: number;

  /** Number of generalization tests per candidate */
  generalizationTestCount: number;

  /** Maximum derivation steps before timeout */
  maxDerivationSteps: number;

  /** Minimum generalization score for promotion */
  minGeneralizationScore: number;

  /** Whether to log verbose output */
  verbose: boolean;

  /**
   * ENUM_ONLY mode: If true, synthesis returns no candidate when bounded
   * enumeration cannot produce the target, instead of consulting templates.
   *
   * This establishes template-free bounded program synthesis only; the claim
   * tier still depends on what the gap analyzer and primitive grammar supplied.
   * Can also be set via ENUM_ONLY=true environment variable.
   */
  enumOnly?: boolean;

  /**
   * Withhold named rule recognizers from candidate generation. The mutator
   * receives typed facts and the target only. This supports a T2
   * target-conditioned relation-synthesis experiment; it still does not
   * constitute target-free semantic-family origination.
   */
  relationAgnosticSynthesis?: boolean;

  /** Candidate-grammar power, independently recorded from analyzer mode. */
  primitivePowerProfile?: import('./primitiveDSL').PrimitivePowerProfile;

  /**
   * L6 instrumentation (OI-ECN-067 Stage 1, 2026-04-18):
   * If set, overrides the per-gap `structuralConstraints.maxDepth` to
   * `Math.max(constraints.maxDepth, maxDepthOverride)`. Wired to ECN_DEPTH env var.
   */
  maxDepthOverride?: number;

  /**
   * L6 instrumentation: if true, DiscoveryLoop.runMaintenance() is a no-op.
   * Used to isolate first-try discovery signal from Phase B re-entry contribution
   * during ablation runs. Wired to ECN_DISABLE_REENTRY env var.
   */
  disableReentry?: boolean;

  /**
   * L6 instrumentation: hard cap on attempts-per-problem. If the reasoning
   * engine loops beyond this, returns with failureType=TIMEOUT. Default: 1000.
   */
  maxAttemptsPerProblem?: number;

  /**
   * Phase 5 (OI-ECN-069, 2026-04-18): enable freshness-filter + tried-combo
   * memoization in the forward chainer. Correctness-preserving controls that
   * reduce per-round work from O(|facts|^arity) to O(|fresh| × |facts|^(arity-1)).
   * Default true. Set false in tests to measure against pre-Phase-5 baseline.
   */
  searchEfficiency?: boolean;

  /**
   * Phase 6 (OI-ECN-070, 2026-04-18): path-bias top-K cap. When set to a
   * positive integer, the forward chainer only evaluates the top-K input
   * combinations per technique per round, scored by a deterministic heuristic
   * (goal-atom overlap + fresh-input bonus + technique-recency bonus). If a
   * round with pathBias active makes no progress, pathBias disables for the
   * rest of the attempt (fail-safe exhaustive fallback). Default undefined =
   * pure-Phase-5 behavior (no path bias). No randomness involved.
   */
  pathBiasK?: number;

  /**
   * Phase 7 (OI-ECN-074, 2026-04-18): enable feasibility-aware scoring.
   * When true (default), scoreCombination adds ±10 for executability
   * (unifyPatterns succeeds). When false, only the Phase 6 proximity/fresh/
   * recency components contribute — used by Phase 7 tests to measure the
   * delta vs pre-Phase-7 behavior. No effect when pathBiasK is undefined
   * or 0 (scoring is unused).
   */
  feasibilityAware?: boolean;

  /**
   * Phase 8 (OI-ECN-076, 2026-04-18): enable cross-problem pattern-assist.
   * When true (default), DiscoveryLoop maintains an AbstractionStore
   * keyed on canonical(problem) and seeds runRound's scoring with a +5
   * bonus for combos whose technique transformationType was productive on
   * a previously-solved alpha-equivalent problem. Patterns are collected
   * post-solve. Structural reuse, not shortcut solving. No effect when
   * pathBiasK is 0 (scoring is unused). Deterministic.
   */
  patternAssist?: boolean;

  /**
   * Phase 9 (OI-ECN-078, 2026-04-18): shared round budget for inter-technique
   * prioritization. When set to a positive integer, ReasoningEngine.attempt
   * enforces a cap on the total number of combinations evaluated per round
   * across all techniques. Techniques are ordered with
   * matchedProductiveTypes (Phase 8 memory) as the primary sort key and
   * recency as the secondary — matched techniques iterate first and get
   * first pick of the budget. When budget is exhausted, remaining techniques
   * are deferred for this round. If the prioritized pass makes no progress,
   * Phase 6's fail-safe fallback still fires (pathBiasActive=false, which
   * also disables the budget cap — the retry pass runs exhaustively).
   *
   * Default undefined = disabled (preserves Phase 8 behavior). No effect
   * when pathBiasK is 0 (no top-K / no memory influence). Deterministic.
   */
  interTechniqueBudget?: number;

  /**
   * Layer 0 follow-up — Track 2 multi-solution probe (2026-04-25). When set
   * to a positive integer N, the engine continues exploration for up to N
   * additional combinations after the first sound goal-reach, instead of
   * terminating immediately. This exposes alternative solution paths that
   * are otherwise hidden by first-hit early-exit, allowing observation of
   * whether ECN has a real decision surface or is purely first-hit
   * deterministic. Probe-only — default undefined preserves existing
   * behavior. The extra-step window terminates either when the budget is
   * exhausted OR via the existing stuck/timeout paths.
   */
  multiSolutionExtraStepBudget?: number;

  /**
   * Layer 0 follow-up — Track 2 selection-lock probes (2026-04-25 cont.).
   * Three test-only flags for diagnosing what locks path selection from
   * shifting under contamination + learning bias. All probe-only.
   *
   *   T1) shuffleCombinationsSeed: shuffle `findMatchingInputs` output with
   *       seeded RNG before iteration. Tests enumeration-order-determinism.
   *   T2) patternAssistBonus: override the +5 default in scoreCombination.
   *       Tests bias-strength as the lock.
   *   T3) shuffleTechniqueOrderSeed: shuffle technique iteration order each
   *       round. Approximation of cross-technique competition.
   *   T3') crossTechniqueCompetitionMode: full global top-K ranking. When
   *       true, the round body collects ALL candidate combinations across
   *       ALL techniques, scores them with the existing scoreCombination,
   *       sorts globally, and executes top-K in ranked order. Replaces the
   *       per-technique loop with a single global-competition loop. Tests
   *       whether lack of cross-technique competition is the lock.
   */
  shuffleCombinationsSeed?: number;
  patternAssistBonus?: number;
  shuffleTechniqueOrderSeed?: number;
  crossTechniqueCompetitionMode?: boolean;

  /**
   * VV.83 (decision-affecting judgment, Option A): when true AND a frozen
   * Ledger judgment snapshot is loaded (via `DiscoveryLoop.loadJudgmentSnapshot`),
   * `scoreCombination` adds a 6th term — a Ledger cross-run success-rate bonus
   * (0..JUDGMENT_MAX_BONUS) — that biases technique×input ORDERING within the
   * top-K. Default false = observational-only Ledger (VV.77 behavior),
   * byte-identical to baseline. Decision-affecting ONLY in the narrow ordering
   * sense, and ONLY when `pathBiasK > 0` (top-K pruning consumes the score).
   * No library mutation; no quarantine/decay/retire; no Gate-5 calls.
   */
  judgment?: boolean;

  /**
   * Stage 1a (OI-ECN-089, 2026-04-25): contradiction-signal activation gate.
   * Default false (Outcome B 2026-04-25 — signal live but no first-order
   * behavioral effect at PoC scale; council call by Monday/review/review is
   * to keep the conservative default until structured contradiction
   * processing exists upstream). Set to true to activate contradiction
   * logging against candidate/existing output patterns — used by the
   * governance signal experiment harness and reserved for future Stage 2
   * work that adds processing on top of the raw signal.
   */
  contradictionSignalActive?: boolean;

  /**
   * Phase 10.5 (OI-ECN-082, 2026-04-18) — TEST-ONLY root-cause isolation probes.
   *
   * Retained after the Phase 11 surgical fix (OI-ECN-081) landed because they
   * remain useful for regression guards / alternative-recovery experiments.
   * The `_p105_fallbackClearsFresh` probe was removed — its behavior is now
   * the default (see fallback site in ReasoningEngine.attempt).
   *
   *   _p105_disableFreshFilter: when true, skip Phase 5's fresh-facts filter
   *     entirely (memoization still applies). Observability: can the system
   *     solve without fresh-filter at all?
   *
   *   _p105_stickyFresh: when true, at end-of-round the fresh set is
   *     UNIONED with prior rounds' fresh facts (instead of replaced by the
   *     delta). Observability: does fresh narrowing over time matter?
   */
  _p105_disableFreshFilter?: boolean;
  _p105_stickyFresh?: boolean;

  /**
   * Phase 3-B (OI-ECN-067 Phase 3-B, 2026-04-18): proof-length threshold
   * above which a secondary compression-discovery pass is triggered after a
   * successful solve. When defined and solutionSteps > compressionThreshold,
   * runRound calls attemptCompression to synthesize a direct premises-to-
   * conclusion rule. The rule is stored as an alternative — it does NOT
   * replace existing techniques.
   *
   * Default undefined = disabled (preserves current behavior).
   * Wired to ECN_COMPRESSION_THRESHOLD env var.
   */
  compressionThreshold?: number;

  /**
   * Phase 3-B: max candidate programs the compression attempt may enumerate.
   * Defaults to 3. Bounded to prevent efficiency-discovery from becoming
   * an unbounded search.
   */
  compressionBudget?: number;

  /**
   * Phase 2.5 (OI-ECN-067 Phase 2.5, 2026-04-18): competition-window size.
   * When > 1, the discovery loop collects up to N candidates that pass
   * generalization + EUCE (without immediately promoting), then selects
   * the highest-EUCE-scoring one to actually promote. The remaining
   * qualified candidates are logged as "qualified but not selected" for
   * trace visibility — they do NOT pollute the technique library.
   *
   * Default 1 = current behavior (first qualified candidate promotes, break).
   *
   * Bounded by: min(N, candidates.length). If <N candidates qualify,
   * promote the best of what we have. If 0 qualify, no promotion.
   *
   * Wired to ECN_COMPETITION_N env var.
   */
  competitionWindowN?: number;

  /**
   * Stage 1.1 (OI-ECN-067, 2026-04-18): seed for DeterministicRNG that replaces
   * the two hot-path Math.random() sites (SPR throttle in runRound, EUCE
   * exploration rescue in euce.evaluate). When set, makes seed-dependent
   * probabilistic paths reproducible. Wired to ECN_SEED env var.
   *
   * Cosmetic Math.random usages (ID generation in failureMemory / contradictionEngine /
   * techniqueLibrary) are left unseeded — they don't affect decisions.
   */
  seed?: number;

  /**
   * §1.4 cost-counter exposure (non-math0 cost-authorities design §2,
   * 2026-07-12): OPTIONAL observation sink. When set, the loop reports its
   * candidate-enumeration steps and every governed judge (verification-
   * service) invocation to the sink, each increment adjacent to the measured
   * operation. The sink is OBSERVATION-ONLY: no solve path reads it, and with
   * the default undefined the loop's behavior is byte-identical (the domain
   * verifier is not even wrapped).
   */
  costCounterSink?: CostCounterSink;
}

// =============================================================================
// REASONING ENGINE (applies techniques to solve problems)
// =============================================================================

/**
 * A minimal reasoning engine that only knows how to apply TechniqueTemplates.
 * It has NO hardcoded knowledge of MP, MT, etc.
 */
/**
 * Per-attempt efficiency-filter state. Enables two correctness-preserving
 * controls in the forward chainer (Phase 5, OI-ECN-069, 2026-04-18):
 *
 *   1. Fresh-facts filter — after round 0, only consider input combinations
 *      that contain at least one fact derived in the previous round.
 *      Any combination over only-older facts was already considered in the
 *      round that produced those facts; re-trying adds no information.
 *
 *   2. Tried-combo memoization — skip (technique, input-tuple) tuples already
 *      attempted in this same `attempt()` call. Belt-and-suspenders with (1);
 *      catches edge cases where the same facts surface across rounds without
 *      being "fresh." Same inputs → same outputs, so one attempt is enough.
 *
 * Both controls preserve correctness (classical forward-chain saturation).
 * They reduce per-round work from O(|facts|^arity) to O(|fresh| × |facts|^(arity-1)).
 */
interface EfficiencyState {
  /** Facts derived in the previous round (or premises in round 0). */
  freshFacts: Set<string>;
  /**
   * Layer 0 soundness tracking (Candidate 1 / OI-073 mitigation, 2026-04-25).
   * Subset of derived facts whose entire derivation chain is unification-correct.
   * Premises are sound axiomatically. A derived fact is sound iff (a) every
   * input to its derivation is sound AND (b) the technique's unification
   * conditions actually hold. For VAR programs (`needsBindings=true`)
   * unification is enforced by `applyProgramTechnique`'s existing call to
   * `unifyPatterns`; for non-VAR programs (the OI-073 bypass path) unification
   * is probed observationally. Used by impasse detection: `madeProgress` and
   * goal-reached early-exit are gated on soundness, so OI-073's spurious
   * COMPOSITION outputs (and chains derived from them) cannot suppress
   * discovery by manufacturing fake progress. Behavior preserved on sound
   * paths; only fact-set growth and goal-reached signals are filtered.
   */
  soundFacts: Set<string>;
  /** `${techniqueId}::${input1}|${input2}|...` keys already tried this attempt. */
  triedCombos: Set<string>;
  /** Which round this is (for skipping filter in round 0). */
  round: number;
  /**
   * Total combinations that passed both the freshness filter and the
   * tried-combo memoization — i.e., were actually evaluated (unified +
   * executed). Core efficiency metric: with controls, this should be
   * dramatically lower than without.
   */
  combinationsAttempted: number;

  // ── Phase 6 (OI-ECN-070, 2026-04-18): path-bias / controlled selection ──
  /** Atoms appearing in the conclusion. Used for relevance scoring. */
  goalAtoms: Set<string>;
  /** techniqueId → most recent round in which this technique produced a new fact. */
  techniqueLastSuccessRound: Map<string, number>;
  /** Top-K cap per technique per round. 0 or undefined = disabled. */
  pathBiasK: number;
  /** Flipped to false after fail-safe fallback fires. Once false, stays false. */
  pathBiasActive: boolean;
  /** Count of combos that PASSED top-K prioritization (executed). */
  prioritizedCount: number;
  /** Count of combos SKIPPED by top-K pruning this attempt. */
  skippedByTopK: number;
  /** True if pathBias disabled mid-attempt due to no-progress. */
  fallbackTriggered: boolean;

  // ── Phase 3-C (OI-ECN-071, 2026-04-18): expectation / prediction-failure
  // instrumentation. Observational-only; no behavior change.
  /**
   * Round index at which fallback fired (-1 = never). Together with
   * `fallbackTriggered`, this lets callers distinguish expectation-failure
   * (fallback at round 0 — pathBias never worked) from partial-failure
   * (fallback at round ≥1 — pathBias worked initially then stalled).
   */
  fallbackFiredAtRound: number;
  /**
   * Count of rounds that ran with `pathBiasActive=true` AND produced at
   * least one new fact. Higher = pathBias expectations were productive.
   */
  roundsWithPathBiasProgress: number;
  /**
   * Total count of rounds that RAN (regardless of outcome). Used as the
   * denominator for expectation-accuracy ratio.
   */
  totalRounds: number;
  /**
   * Per-round observation log — up to first 10 rounds. Each entry is a
   * compact summary: round number, expected combo keys (top-K chosen by
   * pathBias for the hottest technique this round), whether fallback fired.
   * Capped to avoid log bloat; honest scope note: a fuller expected/actual
   * audit would be per-(technique, combo) but that balloons. This capture
   * is enough to detect patterns.
   */
  expectationLog: Array<{
    round: number;
    pathBiasWasActive: boolean;
    madeProgress: boolean;
    fallbackFiredThisRound: boolean;
  }>;

  // ── Phase 3-F (OI-ECN-072, 2026-04-18): partial-failure analytics log ──
  /**
   * Fine-grained per-(round, technique, combo) outcome log. Captures the
   * expected-vs-actual-productive comparison needed to analyze the 'partial'
   * expectation class from Phase 3-C. Each entry records:
   *   - round: round index when the attempt happened
   *   - technique: technique id that tried the combo
   *   - inputs: input tuple passed to the technique
   *   - score: combo's pathBias score (only meaningful when pathBias was active)
   *   - outcome:
   *     'prioritized-productive' — made it through top-K AND produced new fact
   *     'prioritized-unproductive' — made it through top-K but no new fact
   *     'skipped' — pruned by top-K (didn't execute)
   *     'exhaustive-productive' — pathBias off (fallback/disabled) AND productive
   *     'exhaustive-unproductive' — pathBias off, no new fact
   *   - output (optional): the derived fact, for productive outcomes
   * Capped at 500 entries to avoid log bloat on large attempts.
   */
  analyticsLog: Array<{
    round: number;
    technique: string;
    inputs: string[];
    score: number;
    outcome: 'prioritized-productive' | 'prioritized-unproductive' | 'skipped' | 'exhaustive-productive' | 'exhaustive-unproductive';
    output?: string;
  }>;

  // ── Phase 7 (OI-ECN-074, 2026-04-18): feasibility-aware selection metrics ──
  /** Top-K combos that passed the executability check (unifyPatterns succeeds). */
  topKExecutableCount: number;
  /** Top-K combos that failed the executability check. */
  topKNonExecutableCount: number;
  /** Below-K (skipped) combos that would have been executable had they been run. */
  skippedExecutableCount: number;
  /** Below-K (skipped) combos that were non-executable anyway. */
  skippedNonExecutableCount: number;
  /** Whether Phase 7 executability-aware scoring is enabled for this attempt. */
  feasibilityAware: boolean;

  // ── Phase 8 (OI-ECN-076) pattern-assist scoring prior ──
  /**
   * If the AbstractionStore had a hit on this problem's canonical shape,
   * these are the transformation types that were productive on previously-
   * solved alpha-equivalent problems. Score gets +PATTERN_ASSIST_BONUS for
   * combos whose technique.transformationType is in this set. Empty set =
   * no match / pattern-assist disabled — bonus never fires.
   */
  matchedProductiveTypes: Set<TransformationType>;
  /** Instrumentation: count of combos that received the pattern-assist bonus. */
  patternAssistBonusCount: number;

  // ── VV.83 (decision-affecting judgment, Option A) — Ledger ordering bias ──
  /**
   * True when judgment is enabled AND a frozen Ledger snapshot is loaded.
   * When false, the `scoreCombination` judgment clause is dead code
   * (byte-identical to baseline). Decision-affecting only when also
   * `pathBiasK > 0`.
   */
  judgmentActive: boolean;
  /**
   * Frozen pre-run cross-run judgment snapshot, keyed by deterministic
   * `techniqueKey` (transformationType + structural signature). Captured once
   * at run start; never re-derived mid-run (preserves V5 determinism).
   */
  judgmentRecords: Map<string, TechniqueJudgmentRecord>;
  /**
   * Per-attempt side-table: `technique.id → techniqueKey`. Built once at
   * `attempt()` start so `scoreCombination` does an O(1) Map.get rather than a
   * per-combination SHA1, and WITHOUT mutating Technique objects.
   */
  judgmentKeyById: Map<string, string>;
  /** Instrumentation: count of combos that received the judgment bonus. */
  judgmentBonusCount: number;

  // ── Phase 9 (OI-ECN-078, 2026-04-18): inter-technique prioritization ──
  /**
   * Shared round budget (max combinations per round across all techniques).
   * 0 = Phase 9 disabled. When > 0 AND pathBiasActive, techniques iterate
   * matched-first and consume from a shared `roundBudgetRemaining` pool;
   * exhausted techniques defer for this round.
   */
  roundBudget: number;
  /** Remaining budget slots for the current round (reset per round). */
  roundBudgetRemaining: number;
  /** Total count of (round, technique) defer events across the attempt. */
  techniquesDeferredByBudget: number;
  /** Per-technique total combinations executed (technique.id → count). */
  budgetConsumedByTechnique: Map<string, number>;
  /** Per-round observation log, capped at 10 rounds. */
  budgetLog: Array<{
    round: number;
    orderedTechniques: string[];
    deferred: string[];
    consumed: Array<[string, number]>;
    budgetRemainingAfter: number;
  }>;

  // ── Layer 0 / Candidate 1 (OI-073 mitigation, 2026-04-25) ──
  /**
   * Per-round soundness instrumentation. Captures total fact count and sound
   * fact count at end of each round, plus the sound-delta vs the prior round.
   * Used by validation scripts to verify the masking-neutralization claim
   * empirically (sound delta = 0 → impasse perceived → discovery fires).
   * Capped at 20 rounds to avoid bloat.
   */
  soundnessLog: Array<{
    round: number;
    totalFacts: number;
    soundFacts: number;
    soundDelta: number;
  }>;

  // ── Layer 0 follow-up — Track 2 multi-solution probe (2026-04-25) ──
  /**
   * Combinations attempted at the moment of the first sound goal-reach.
   * Set once when the goal first becomes sound-derivable. When the engine
   * is in multi-solution probe mode (`multiSolutionExtraStepBudget > 0`),
   * this anchors the extra-step budget: the loop continues until
   * `combinationsAttempted - firstGoalReachAt` exceeds the configured budget.
   * Undefined = goal not yet reached. Pre-Layer-0 default behavior is
   * unaffected when the budget is not set.
   */
  firstGoalReachAt: number | undefined;

  // ── Layer 0 follow-up — Track 2 selection-lock probes (2026-04-25 cont.) ──
  /**
   * (T1) When set, `findMatchingInputs` output is Fisher-Yates shuffled with
   *      a seeded RNG before iteration. Tests whether enumeration-order-
   *      determinism is the path-selection lock. Probe-only.
   */
  shuffleCombinationsSeed: number | undefined;
  /**
   * (T2) Override for pattern-assist bonus magnitude in scoreCombination.
   *      Default 5 preserves Phase 8 behavior. Higher values (e.g., 20) test
   *      whether the bonus magnitude was insufficient to flip path choice.
   */
  patternAssistBonus: number;

  // ── Phase 10.5 (OI-ECN-082) TEST-ONLY probes ──
  _p105_disableFreshFilter: boolean;
  _p105_stickyFresh: boolean;
}

/**
 * Extract atomic symbols from a formula string. Operators are →, ∨, ∧, ¬, ⊥,
 * plus parentheses and whitespace. Atoms are maximal alphanumeric runs.
 * Used for Phase 6 relevance scoring (goal-atom overlap).
 */
function extractAtomsFromFormula(formula: string): Set<string> {
  const atoms = new Set<string>();
  const matches = formula.match(/[A-Za-z][A-Za-z0-9]*/g);
  if (matches) for (const m of matches) atoms.add(m);
  return atoms;
}

/**
 * Layer 0 follow-up — Track 2 (T1) selection-lock probe (2026-04-25).
 * Deterministic Fisher-Yates shuffle of an array using a seeded mulberry32
 * PRNG. Used by `applyProgramTechnique` / `applyPatternTechnique` when
 * `eff.shuffleCombinationsSeed` is set, to test whether enumeration-order-
 * determinism is the lock blocking path-selection shifts.
 */
function shuffleWithSeed<T>(arr: T[], seed: number): T[] {
  let s = seed >>> 0;
  function next(): number {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Phase 3-F (OI-ECN-072) analytics logger. Records one (round, technique, combo)
 * outcome tuple into the attempt's analyticsLog. Capped at 500 entries to avoid
 * bloat on large attempts; past the cap, further calls silently drop.
 */
function logAnalytics(
  eff: EfficiencyState,
  technique: TechniqueTemplate,
  inputs: string[],
  outcome: EfficiencyState['analyticsLog'][number]['outcome'],
  output?: string
): void {
  if (eff.analyticsLog.length >= 500) return;
  const { score } = scoreCombination(technique, inputs, eff);
  eff.analyticsLog.push({
    round: eff.round,
    technique: technique.id,
    inputs: [...inputs],
    score,
    outcome,
    output
  });
}

/**
 * Phase 7 (OI-ECN-074, 2026-04-18) cheap executability pre-check. Returns
 * true if the combo's inputs satisfy the technique's inputPattern shared-
 * variable constraints (i.e., unifyPatterns would succeed). This is the
 * structural check Phase 3-F identified as the missing dimension in
 * Phase 6's scoring — proximity-to-goal without feasibility-given-current-
 * facts was the systematic failure mode.
 *
 * Deterministic. Runs once per combo per scoring call; cost is O(pattern
 * depth) and dominated by the technique's own inputPattern size.
 */
function isExecutable(technique: TechniqueTemplate, inputs: string[]): boolean {
  try {
    const result = unifyPatterns(inputs, technique.inputPatterns);
    return result !== null;
  } catch {
    return false;
  }
}

// VV.83 (decision-affecting judgment, Option A) scoring parameters.
// MAX_BONUS (8) is below the executability swing (20) so feasibility still
// dominates; MIN_OBS (3) prevents one lucky solve from dominating.
const JUDGMENT_MIN_OBS = 3;
const JUDGMENT_MAX_BONUS = 8;

/**
 * Phase 6 (OI-ECN-070) + Phase 7 (OI-ECN-074) scoring heuristic. Higher
 * score = higher priority. Deterministic (no randomness). Components:
 *   - +5 per input atom overlapping with goal atoms (relevance)
 *   - +3 per fresh input (chain-shortness proxy: fresh facts are one step
 *     closer to the goal than older facts in a forward chain)
 *   - +2 if this technique was successful in the most recent prior round
 *     (recency bias — techniques that just worked are likely to keep working)
 *   - +10 / −10 executability (Phase 7): symmetric swing. Executable combos
 *     (unifyPatterns succeeds on inputs vs inputPatterns) get +10; non-
 *     executable (structurally infeasible under current fact content) get
 *     −10. Total swing = 20, exceeding the max plausible goal-overlap bonus,
 *     so executability dominates ranking when it distinguishes combos.
 * Returns {score, executable} so callers can instrument executability
 * separately.
 */
function scoreCombination(
  technique: TechniqueTemplate,
  inputs: string[],
  eff: EfficiencyState
): { score: number; executable: boolean } {
  let score = 0;
  // Relevance: atoms overlapping with goal
  for (const input of inputs) {
    const inputAtoms = extractAtomsFromFormula(input);
    for (const a of inputAtoms) if (eff.goalAtoms.has(a)) score += 5;
  }
  // Fresh-input bonus
  for (const input of inputs) {
    if (eff.freshFacts.has(input)) score += 3;
  }
  // Technique-recency bonus
  const lastSuccess = eff.techniqueLastSuccessRound.get(technique.id);
  if (lastSuccess !== undefined && lastSuccess === eff.round - 1) score += 2;
  // Phase 7: executability term — +10 for executable, −10 for non-executable.
  // Gated on eff.feasibilityAware so tests can measure delta vs pre-Phase-7.
  const executable = isExecutable(technique, inputs);
  if (eff.feasibilityAware) {
    score += executable ? 10 : -10;
  }
  // Phase 8: pattern-assist bonus — +5 for combos using a technique type that
  // was productive on a previously-solved alpha-equivalent problem. Scoring
  // prior only; doesn't bypass reasoning. Magnitude deliberately smaller than
  // Phase 7's executability (±10) so feasibility still dominates — pattern-
  // assist is a tie-breaker between executable combos, not a new primary axis.
  // Layer 0 follow-up — Track 2 (T2) selection-lock probe (2026-04-25):
  // bonus magnitude is overridable via `eff.patternAssistBonus` so tests can
  // measure whether bonus weakness was the path-selection lock. Default 5
  // preserves Phase 8 behavior.
  if (eff.matchedProductiveTypes.size > 0) {
    const ttype = technique.transformationType as TransformationType;
    if (eff.matchedProductiveTypes.has(ttype)) {
      score += eff.patternAssistBonus ?? 5;
      eff.patternAssistBonusCount++;
    }
  }
  // VV.83 (decision-affecting judgment, Option A): 6th term — Ledger cross-run
  // success-rate bonus (0..JUDGMENT_MAX_BONUS). Biases ORDERING within the
  // top-K. Gated on judgmentActive AND pathBiasK>0 — the bonus is only added
  // when a top-K mode actually consumes the score, so judgment is provably
  // inert at pathBiasK=0 (Decision B). Keyed by the technique's OWN deterministic
  // techniqueKey via the side-table (no Technique mutation); NO transformationType
  // prior (Decision A: neutral-until-own-observations). Below JUDGMENT_MIN_OBS
  // observations → no bonus. Cap (8) < executability swing (20), so feasibility
  // still dominates ranking. Stacks with pattern-assist (counted separately).
  if (eff.judgmentActive && eff.pathBiasK > 0) {
    const tKey = eff.judgmentKeyById.get(technique.id);
    if (tKey !== undefined) {
      const rec = eff.judgmentRecords.get(tKey);
      if (rec) {
        const total = rec.successfulApplications + rec.failedApplications;
        if (total >= JUDGMENT_MIN_OBS) {
          const successRate = rec.successfulApplications / total;
          score += Math.round(successRate * JUDGMENT_MAX_BONUS);
          eff.judgmentBonusCount++;
        }
      }
    }
  }
  return { score, executable };
}

export class ReasoningEngine {
  private maxSteps: number;
  private interpreter: ProgramInterpreter;
  private searchEfficiency: boolean;
  private pathBiasK: number;
  private feasibilityAware: boolean;
  private interTechniqueBudget: number;
  // Phase 10.5 (OI-ECN-082) TEST-ONLY probe flags — default false
  private _p105_disableFreshFilter: boolean;
  private _p105_stickyFresh: boolean;
  // Layer 0 follow-up — Track 2 multi-solution probe (2026-04-25). When set
  // to a positive number, defers the goal-reached early-exit by N additional
  // combinations after the first sound goal-reach. Allows observation of
  // alternative solution paths that would otherwise be hidden by first-hit
  // termination. Probe-only; default `undefined` = pre-existing behavior.
  private multiSolutionExtraStepBudget: number | undefined;
  // Layer 0 follow-up — Track 2 selection-lock probes (2026-04-25 cont.).
  // (T1) shuffleCombinationsSeed: when set, shuffles `findMatchingInputs`
  //      output with a seeded RNG before iteration. Tests whether
  //      enumeration-order-determinism is the path-selection lock.
  // (T2) patternAssistBonus: overrides the +5 default in scoreCombination.
  //      Tests whether matched-bonus magnitude is the lock.
  // (T3) shuffleTechniqueOrderSeed: when set, shuffles the technique
  //      iteration order each round with a seeded RNG. Approximation of
  //      "cross-technique competition" — simpler than full global ranking
  //      but tests whether technique-sequence-determinism is the lock.
  //      Combined with T1 covers ordering-as-lock hypothesis.
  // (T3') crossTechniqueCompetitionMode: full global top-K ranking. When
  //      true, the round body collects ALL candidate combinations across
  //      ALL techniques, scores them with the existing scoreCombination,
  //      sorts globally, and executes top-K in ranked order. Replaces the
  //      per-technique loop. Tests whether lack of cross-technique
  //      competition is the primary selection lock.
  // All probe-only; defaults preserve pre-existing behavior.
  private shuffleCombinationsSeed: number | undefined;
  private patternAssistBonus: number;
  private shuffleTechniqueOrderSeed: number | undefined;
  private crossTechniqueCompetitionMode: boolean;
  // VV.83 (decision-affecting judgment, Option A): frozen Ledger snapshot.
  // `judgmentActive` is true only when judgment is enabled AND a snapshot is
  // loaded. `judgmentRecords` is keyed by deterministic techniqueKey. Both set
  // once per run via `setJudgmentSnapshot`; default off = byte-identical.
  private judgmentActive: boolean = false;
  private judgmentRecords: Map<string, TechniqueJudgmentRecord> | null = null;

  constructor(
    maxSteps: number = 100,
    searchEfficiency: boolean = true,
    pathBiasK: number = 0,
    feasibilityAware: boolean = true,
    interTechniqueBudget: number = 0,
    p105Flags?: { disableFreshFilter?: boolean; stickyFresh?: boolean },
    multiSolutionExtraStepBudget?: number,
    selectionLockProbes?: { shuffleCombinationsSeed?: number; patternAssistBonus?: number; shuffleTechniqueOrderSeed?: number; crossTechniqueCompetitionMode?: boolean }
  ) {
    this.maxSteps = maxSteps;
    this.interpreter = new ProgramInterpreter();
    this.searchEfficiency = searchEfficiency;
    this.pathBiasK = pathBiasK;
    this.feasibilityAware = feasibilityAware;
    this.interTechniqueBudget = interTechniqueBudget;
    this._p105_disableFreshFilter = !!p105Flags?.disableFreshFilter;
    this._p105_stickyFresh = !!p105Flags?.stickyFresh;
    this.multiSolutionExtraStepBudget = multiSolutionExtraStepBudget;
    this.shuffleCombinationsSeed = selectionLockProbes?.shuffleCombinationsSeed;
    this.patternAssistBonus = selectionLockProbes?.patternAssistBonus ?? 5;
    this.shuffleTechniqueOrderSeed = selectionLockProbes?.shuffleTechniqueOrderSeed;
    this.crossTechniqueCompetitionMode = !!selectionLockProbes?.crossTechniqueCompetitionMode;
  }

  /**
   * VV.83 (decision-affecting judgment, Option A): install the frozen pre-run
   * Ledger judgment snapshot. Called once per run by the DiscoveryLoop (which
   * derives records from the Ledger). `active` must be the `config.judgment`
   * flag AND records present. When inactive, `scoreCombination`'s judgment
   * clause is dead code. The snapshot is NOT mutated during the run.
   */
  setJudgmentSnapshot(active: boolean, records: Map<string, TechniqueJudgmentRecord> | null): void {
    this.judgmentActive = active && records !== null && records.size > 0;
    this.judgmentRecords = records;
  }

  /**
   * Attempt to derive the conclusion from premises using available techniques.
   * Returns null if stuck (no applicable technique makes progress).
   */
  attempt(
    premises: string[],
    conclusion: string,
    techniques: TechniqueTemplate[],
    tracer?: TraceCollector | null,
    techniqueSequence?: string[],
    // Phase 8 (OI-ECN-076): per-call pattern-match hint. When non-empty, scoring
    // gives a small bonus (+5) to combos whose technique.transformationType is
    // in this set. Collected from AbstractionStore by the DiscoveryLoop before
    // calling attempt. Empty/undefined = no assist. Purely advisory.
    matchedProductiveTypes?: Set<TransformationType>
  ): AttemptResult {
    // G3b Wheel 2: the normal forward chain is a fact-pair transformer and
    // never supplies a scoped ProofContext, so assumption-discharge techniques
    // (DISCHARGE_REDUCTIO / DISCHARGE_IMPLICATION / GOAL_REF / ASSUME) cannot
    // and must not be applied here. Filtering them out at the single entry
    // point keeps every downstream loop byte-identical when such a technique is
    // present in the library (e.g. after a Peirce solve promotes one). Their
    // reuse happens in the dedicated assumption-discharge branch in runRound.
    techniques = techniques.filter(t => !(t.program && isProofStructureProgram(t.program)));

    const known = new Set<string>(premises);
    let steps = 0;
    let lastUsedTechnique: string | undefined;

    // Phase 5 (OI-ECN-069, 2026-04-18): per-attempt efficiency state.
    // Always present (so combinationsAttempted is always counted), but
    // filtering is applied only when `searchEfficiency=true`. Round 0: all
    // premises are "fresh." Subsequent rounds: fresh = facts derived in
    // the immediately-prior round.
    //
    // Phase 6 (OI-ECN-070, 2026-04-18): path-bias fields. goalAtoms is the
    // set of atomic symbols in the conclusion, used for relevance scoring.
    // pathBiasActive starts true when pathBiasK>0; flipped to false one-shot
    // when a no-progress round triggers fail-safe fallback.
    // VV.83 (decision-affecting judgment, Option A): build the per-attempt
    // technique.id → deterministic techniqueKey side-table ONCE (no Technique
    // mutation). Only populated when judgment is active; otherwise empty.
    const judgmentKeyById = new Map<string, string>();
    if (this.judgmentActive && this.judgmentRecords) {
      for (const t of techniques) {
        if (!judgmentKeyById.has(t.id)) {
          judgmentKeyById.set(
            t.id,
            computeTechniqueKey(t.transformationType as string, t.inputPatterns, t.outputPattern)
          );
        }
      }
    }

    const eff: EfficiencyState = {
      freshFacts: new Set<string>(premises),
      // Layer 0 / Candidate 1 (OI-073, 2026-04-25): premises are sound axiomatically.
      // Derived facts inherit soundness only if all inputs sound AND unification holds.
      soundFacts: new Set<string>(premises),
      triedCombos: new Set<string>(),
      round: 0,
      combinationsAttempted: 0,
      goalAtoms: extractAtomsFromFormula(conclusion),
      techniqueLastSuccessRound: new Map<string, number>(),
      pathBiasK: this.pathBiasK,
      pathBiasActive: this.pathBiasK > 0,
      prioritizedCount: 0,
      skippedByTopK: 0,
      fallbackTriggered: false,
      fallbackFiredAtRound: -1,
      roundsWithPathBiasProgress: 0,
      totalRounds: 0,
      expectationLog: [],
      analyticsLog: [],
      topKExecutableCount: 0,
      topKNonExecutableCount: 0,
      skippedExecutableCount: 0,
      skippedNonExecutableCount: 0,
      feasibilityAware: this.feasibilityAware,
      matchedProductiveTypes: matchedProductiveTypes ?? new Set<TransformationType>(),
      patternAssistBonusCount: 0,
      // Phase 9 (OI-ECN-078): inter-technique round-budget cap
      roundBudget: this.interTechniqueBudget,
      roundBudgetRemaining: this.interTechniqueBudget,
      techniquesDeferredByBudget: 0,
      budgetConsumedByTechnique: new Map<string, number>(),
      budgetLog: [],
      // Layer 0 / Candidate 1 (OI-073): per-round soundness log
      soundnessLog: [],
      // Layer 0 follow-up — Track 2 multi-solution probe (2026-04-25):
      // Records combinations-attempted at first sound goal-reach. Set once.
      firstGoalReachAt: undefined,
      // Layer 0 follow-up — Track 2 selection-lock probes (2026-04-25 cont.):
      shuffleCombinationsSeed: this.shuffleCombinationsSeed,
      patternAssistBonus: this.patternAssistBonus,
      // VV.83 (decision-affecting judgment, Option A): frozen Ledger snapshot
      // + per-attempt key side-table. Inert unless judgmentActive && pathBiasK>0.
      judgmentActive: this.judgmentActive,
      judgmentRecords: this.judgmentRecords ?? new Map<string, TechniqueJudgmentRecord>(),
      judgmentKeyById,
      judgmentBonusCount: 0,
      // Phase 10.5 probes
      _p105_disableFreshFilter: this._p105_disableFreshFilter,
      _p105_stickyFresh: this._p105_stickyFresh
    };

    // ──────────────────────────────────────────────────────────────────
    // VV.8 attribution-equality alignment (2026-05-11 PM).
    //
    // Aligns the three cached-technique goal-reach checks below (Site 1
    // top-of-while, Site 2 global-competition, Site 3 per-technique) with
    // the STRUCTURAL_SYNTHESIS success branch at line ~3900, which already
    // uses `formulasStructurallyEqual` for the same logical question.
    //
    // The bug it fixes: the cached-technique attribution path used
    // strict-string-equality `fact === conclusion`, but the curriculum
    // generator and the `ProgramInterpreter` can produce semantically-
    // equivalent formulas with different harmless parenthesization (e.g.
    // curriculum-emitted `W∧(R∧(G))` with an unnecessary `(G)` paren around
    // an atom vs interpreter-produced `W∧(R∧G)`). Both parse to the same
    // `StructuralForm` AST, but `===` rejects them. Path-B (UNKNOWN_8 on
    // F-build cells) was structurally correct but uncredited.
    //
    // Class A correctness alignment. Fast-path-preserving (byte-equal
    // strings short-circuit in the helper's first `||` arm). Type-sensitive
    // AST equality, NOT logical equivalence — `formulasStructurallyEqual`
    // does NOT recognize commutativity, De Morgan, double-negation, or
    // implication reassociation. Soundness preserved because `eff.soundFacts.has(...)`
    // gating is retained at every site.
    //
    // See `ATTRIBUTION_STRUCTURAL_EQUALITY_FIX_PROPOSAL.md` for the VV.7
    // proposal that authorized this change.
    // ──────────────────────────────────────────────────────────────────
    const reachesConclusion = (fact: string): boolean =>
      fact === conclusion || formulasStructurallyEqual(fact, conclusion);

    // State-collapse / world-state deduplication (Phase 5 refinement,
    // OI-ECN-069, 2026-04-18). Track the canonical key of the known-fact set
    // at the start of each round; if we ever re-enter a previously-observed
    // state, the attempt has no further progress to make on this path — return
    // stuck. Uses `canonicalKey` (alpha-renaming + AC-flattening from
    // canonical.ts) so alpha-equivalent fact sets collapse to the same key.
    //
    // Honest scope: in the CURRENT monotone forward-chainer, `known` grows by
    // at most one fact per derivation, so the canonical key is monotonically
    // new in the typical case. The check rarely fires, but it is kept as:
    //   (a) a correctness safety net for future non-monotone paths (backward
    //       chain, goal-decomposition planner, state rewrites);
    //   (b) a cheap, always-correct early-exit that protects against bugs in
    //       derivation where a "new" fact is structurally equal to an old one;
    //   (c) an explicit Phase 5 control with traceable logging when it fires.
    const visitedStates = new Set<string>();
    let stateCollapseCount = 0;

    // ──────────────────────────────────────────────────────────────────
    // VV.20 A2 — Soundness-aware MLE trigger (progress-stall detection)
    // ──────────────────────────────────────────────────────────────────
    // Mechanism this addresses: a forward-chain technique that produces
    // sound output facts that are NOT the goal will keep flipping the
    // per-round `madeProgress` flag without ever satisfying the top-of-while
    // goal-reach check. The existing Phase 6 fail-safe fallback only fires
    // on `madeProgress===false`, so it never triggers. The attempt then
    // exhausts `maxSteps` and returns `failureReason='timeout'`, which does
    // NOT match `mleSaturated = (failureReason === 'stuck')` in `runRound`'s
    // MLE → structural-synthesis fallback. The downstream strategy-switch
    // never gets a chance to run.
    //
    // A2 fix: track consecutive rounds where the round made progress
    // (`madeProgress === true`) but no sound fact structurally reaches the
    // conclusion (the top-of-while goal-reach check just confirmed this by
    // failing). After PROGRESS_STALL_THRESHOLD consecutive such rounds,
    // return failure with `failureReason='stuck'` so the existing MLE
    // strategy-switch in `runRound` can fire as fallback.
    //
    // Class A — uses only existing primitives:
    //   - `madeProgress` (round-progress flag, unchanged semantics)
    //   - existing top-of-while goal-reach check (already in place,
    //     structural via the helper at the top of this method)
    //   - existing stuck-return shape (already used elsewhere in this
    //     method) which already triggers `runRound`'s MLE fallback
    //   - existing multi-solution probe handling
    //
    // Doctrine-clean:
    //   - No goal-substructure filtering; examines a flag and the negation
    //     of an existing structural goal-reach.
    //   - No answer-shape pruning; productive facts are NOT dropped, they
    //     remain in `known` and `eff.soundFacts`. Only control-flow is
    //     yielded to the existing higher-level fallback.
    //   - No problem-identity / curriculum / family conditions.
    //   - No operator-specific routing.
    //   - No special-case for any specific technique class; the trigger
    //     fires for ANY technique whose output pollutes the fact set
    //     without reaching the goal.
    //   - PROGRESS_STALL_THRESHOLD = 6 is a local constant. K must be ≥1
    //     to avoid first-round noise. K=6 chosen (VV.21, after VV.20
    //     evidence) to preserve the longest legitimate forward-chain
    //     multi-round derivation observed in the existing doctrine-clean
    //     test suite: the Class F FA1 5-combo extraction chain. FA1
    //     stalls for rounds 0..4 (each round sound-progress without
    //     goal-reach) and reaches goal at round 5; K=6 means the counter
    //     increments to 5 by start-of-round-5, fires at start-of-round-6,
    //     so FA1's round-5 goal-reach is preserved. Lower K (3) was
    //     rejected because it cut FA1 off at round 3 and forced the cell
    //     to solve via the higher-level fallback, bypassing the learned
    //     multi-round extraction. K=6 still fires on pollution scenarios
    //     where the stall persists well beyond 6 rounds (combos in the
    //     hundreds).
    //
    // See `tests/regression_soundness_aware_mle_trigger.test.ts` §6 for the
    // full doctrine forbidden-token grep on this region.
    // ──────────────────────────────────────────────────────────────────
    const PROGRESS_STALL_THRESHOLD = 6;
    let lastRoundMadeProgress = false;
    let consecutiveProgressStallRounds = 0;

    // Helper to build AttemptResult with Phase 5 + 6 + 3-C instrumentation.
    // Ensures every exit path surfaces the same metrics consistently.
    const classifyExpectation = (): AttemptResult['expectationClassification'] => {
      // 'n/a' only when pathBias was disabled at configuration time. When
      // pathBias is enabled, every attempt has a classification — even if the
      // attempt solves in the first few combos (before a full round boundary
      // fires) that's 'success' (the prediction was perfect: no violation).
      if (this.pathBiasK === 0) return 'n/a';
      if (!eff.fallbackTriggered) return 'success';
      if (eff.fallbackFiredAtRound === 0) return 'failure';
      return 'partial';
    };
    const makeResult = (r: Omit<AttemptResult, 'combinationsAttempted' | 'prioritizedCount' | 'skippedByTopK' | 'fallbackTriggered' | 'fallbackFiredAtRound' | 'roundsWithPathBiasProgress' | 'totalRounds' | 'expectationClassification' | 'expectationLog' | 'analyticsLog' | 'topKExecutableCount' | 'topKNonExecutableCount' | 'skippedExecutableCount' | 'skippedNonExecutableCount' | 'patternAssistBonusCount' | 'judgmentBonusCount' | 'roundBudget' | 'techniquesDeferredByBudget' | 'budgetConsumedByTechnique' | 'budgetLog' | 'soundnessLog' | 'soundDerivedFacts' | 'firstGoalReachAt'>): AttemptResult => ({
      ...r,
      combinationsAttempted: eff.combinationsAttempted,
      prioritizedCount: eff.prioritizedCount,
      skippedByTopK: eff.skippedByTopK,
      fallbackTriggered: eff.fallbackTriggered,
      fallbackFiredAtRound: eff.fallbackFiredAtRound,
      roundsWithPathBiasProgress: eff.roundsWithPathBiasProgress,
      totalRounds: eff.totalRounds,
      expectationClassification: classifyExpectation(),
      expectationLog: eff.expectationLog,
      analyticsLog: eff.analyticsLog,
      topKExecutableCount: eff.topKExecutableCount,
      topKNonExecutableCount: eff.topKNonExecutableCount,
      skippedExecutableCount: eff.skippedExecutableCount,
      skippedNonExecutableCount: eff.skippedNonExecutableCount,
      patternAssistBonusCount: eff.patternAssistBonusCount,
      judgmentBonusCount: eff.judgmentBonusCount,
      roundBudget: eff.roundBudget,
      techniquesDeferredByBudget: eff.techniquesDeferredByBudget,
      budgetConsumedByTechnique: Array.from(eff.budgetConsumedByTechnique.entries()),
      budgetLog: eff.budgetLog,
      // Layer 0 / Candidate 1 (OI-073, 2026-04-25): expose per-round soundness log
      soundnessLog: eff.soundnessLog,
      // Layer 0 / Candidate 1: expose sound subset of derived facts so
      // `runRound` can feed gap analyzer only sound facts (preventing
      // OI-073 spurious outputs from misclassifying the gap shape).
      soundDerivedFacts: Array.from(eff.soundFacts),
      // Layer 0 follow-up — Track 2 multi-solution probe: expose first
      // sound goal-reach moment for downstream analysis.
      firstGoalReachAt: eff.firstGoalReachAt
    });

    while (steps < this.maxSteps) {
      // Layer 0 / Candidate 1 (OI-073, 2026-04-25): success requires the
      // conclusion to be SOUND, not merely present in the fact set. An
      // unsound chain reaching the goal does not count — gap analysis
      // must fire instead so discovery has a chance to produce a sound
      // derivation. Pre-Layer-0 behavior was `if (known.has(conclusion))`.
      //
      // VV.8 (2026-05-11 PM): structural-equality goal-reach check.
      // First arm preserves the existing fast path (byte-equal hit, O(1)).
      // Second arm scans `eff.soundFacts` (the sound subset of `known`)
      // for any fact that structurally-reaches the conclusion despite
      // paren/whitespace differences. This is the soundness-preserving
      // fix per VV.7 §6 — iterating soundFacts is correct because
      // soundFacts ⊆ known by construction, so any "sound fact in known
      // that reaches the goal" is also "a fact in soundFacts that reaches
      // the goal." `f !== conclusion` skips the trivial case already
      // caught by the fast path. Class A correctness alignment with line
      // ~3900 STRUCTURAL_SYNTHESIS success branch.
      const goalReached =
        (known.has(conclusion) && eff.soundFacts.has(conclusion))
        || [...eff.soundFacts].some(f => f !== conclusion && reachesConclusion(f));
      if (goalReached) {
        // Layer 0 follow-up — Track 2 multi-solution probe (2026-04-25).
        // When probe mode is active AND we are inside the probe window
        // (firstGoalReachAt set, budget not yet exhausted), defer the
        // top-of-while exit so the loop continues exploring alternative
        // paths. Probe window is opened by the per-fact return below;
        // this top-of-while check is reached on subsequent while iterations
        // after the goal was derived. The trivial case (goal already in
        // premises with firstGoalReachAt undefined) is unaffected — we
        // exit immediately as before.
        const inProbeWindow = (
          this.multiSolutionExtraStepBudget !== undefined &&
          this.multiSolutionExtraStepBudget > 0 &&
          eff.firstGoalReachAt !== undefined &&
          (eff.combinationsAttempted - eff.firstGoalReachAt) < this.multiSolutionExtraStepBudget
        );
        if (!inProbeWindow) {
          return makeResult({
            success: true,
            derivedFacts: Array.from(known),
            stepsUsed: steps,
            techniqueUsed: lastUsedTechnique
          });
        }
        // else: inside probe window — fall through to round body for more exploration
      }

      // ──────────────────────────────────────────────────────────────
      // VV.20 A2 progress-stall check.
      //
      // If we reach this point, the goal-reach check above failed —
      // i.e., NO sound fact structurally reaches the conclusion. If the
      // previous round nonetheless made progress (added a new sound
      // fact via some technique), then progress is happening but not
      // toward the goal. Track consecutive such rounds; after K=6,
      // return failure with `failureReason='stuck'` so runRound's
      // existing MLE → STRUCTURAL_SYNTHESIS fallback can fire.
      //
      // Multi-solution probe handling: same as the goalReached return
      // above — if `firstGoalReachAt !== undefined` (probe opened the
      // window), report success instead of stuck.
      // ──────────────────────────────────────────────────────────────
      if (eff.round > 0 && lastRoundMadeProgress) {
        consecutiveProgressStallRounds++;
        if (consecutiveProgressStallRounds >= PROGRESS_STALL_THRESHOLD) {
          tracer?.record({
            kind: 'chain',
            factsBefore: Array.from(known),
            factsAfter: Array.from(known),
            success: false,
            deadEnd: true,
            notes: `progress_stall_threshold_reached_round${eff.round}_consecutive${consecutiveProgressStallRounds}`
          });
          return makeResult({
            success: eff.firstGoalReachAt !== undefined,
            derivedFacts: Array.from(known),
            stepsUsed: steps,
            failureReason: eff.firstGoalReachAt !== undefined ? undefined : 'stuck'
          });
        }
      } else {
        consecutiveProgressStallRounds = 0;
      }

      const currentKnownKey = canonicalKey(Array.from(known), conclusion);
      if (visitedStates.has(currentKnownKey)) {
        // Phase 5 state-collapse: current world-state already observed this
        // attempt. No further progress possible on this path; return stuck.
        stateCollapseCount++;
        tracer?.record({
          kind: 'chain',
          factsBefore: Array.from(known),
          factsAfter: Array.from(known),
          success: false,
          deadEnd: true,
          notes: `state_collapse_canonical_key_revisit_round${eff.round}`
        });
        // Layer 0 follow-up — Track 2 multi-solution probe (2026-04-25):
        // if probe mode opened a goal-reach window before this stuck path,
        // success has actually been reached — report it as success rather
        // than stuck. The probe just exhausted its exploration budget via
        // running out of progress instead of via the budget counter.
        return makeResult({
          success: eff.firstGoalReachAt !== undefined,
          derivedFacts: Array.from(known),
          stepsUsed: steps,
          failureReason: eff.firstGoalReachAt !== undefined ? undefined : 'stuck'
        });
      }
      visitedStates.add(currentKnownKey);

      let madeProgress = false;
      const justDerived: string[] = [];

      // Phase 6: order techniques by recency (last-success round, desc).
      // Deterministic tie-break on original index to keep behavior reproducible.
      // Applied only when pathBiasActive — otherwise preserves Phase-5 order.
      // Recomputed each round because lastSuccessRound changes as rules fire.
      //
      // Phase 9 (OI-ECN-078): when the round budget is active AND the store
      // returned a non-empty matched set, use matched-productive-types as the
      // PRIMARY sort key (matched first). This is where memory gains inter-
      // technique decision leverage — matched techniques iterate before
      // unmatched ones and claim budget slots first. When budget is not
      // active (Phase 8 or earlier), preserves pure-recency ordering so
      // existing validation results stay identical.
      const orderTechniques = () => {
        if (!eff.pathBiasActive) return techniques;
        const budgetActive = eff.roundBudget > 0;
        const matchedSet = eff.matchedProductiveTypes;
        return techniques
          .map((t, i) => ({
            t,
            i,
            last: eff.techniqueLastSuccessRound.get(t.id) ?? -1,
            matched: (budgetActive && matchedSet.size > 0 && matchedSet.has(t.transformationType as TransformationType)) ? 1 : 0
          }))
          .sort((a, b) => (b.matched - a.matched) || (b.last - a.last) || (a.i - b.i))
          .map(x => x.t);
      };

      // Phase 6 fallback retry: outer label wraps the technique loop so a
      // no-progress round with pathBias active can flip pathBias off and
      // retry the same round body WITHOUT re-entering the while-loop header
      // (which would trip the state-collapse check on the unchanged known-key).
      // Phase 9 (OI-ECN-078): round-level budget state. Lives above the
      // retry loop so a successful-on-retry-1-after-fallback round still
      // emits a single budget log entry capturing the round's activity.
      // Budget remaining is reset at start of each retry pass below; the
      // arrays accumulate across retries.
      const perRoundDeferred: string[] = [];
      const perRoundConsumed: Array<[string, number]> = [];
      let perRoundOrder: string[] = [];

      retryRound: for (let retry = 0; retry < 2; retry++) {
        let orderedTechniques = orderTechniques();
        // Layer 0 follow-up — Track 2 (T3) selection-lock probe (2026-04-25):
        // when shuffleTechniqueOrderSeed is set, shuffle the technique
        // iteration order each round. Approximation of "cross-technique
        // competition" — tests whether technique-sequence-determinism is
        // the path-selection lock. Per-round seed offset so different
        // rounds get distinct shuffles.
        if (this.shuffleTechniqueOrderSeed !== undefined) {
          const perRoundSeed = this.shuffleTechniqueOrderSeed + eff.round * 17239 + retry * 7919;
          orderedTechniques = shuffleWithSeed(orderedTechniques, perRoundSeed);
        }
        perRoundOrder = orderedTechniques.map(t => t.id);

        // Phase 9: reset remaining budget for this retry pass. When
        // pathBiasActive is true AND roundBudget > 0, techniques compete
        // for a shared pool of `roundBudget` combos. When pathBias falls
        // back to exhaustive (retry 1), budgetActiveThisRound = false and
        // no budget accounting happens — fallback is unconstrained.
        eff.roundBudgetRemaining = eff.roundBudget;
        const budgetActiveThisRound = eff.pathBiasActive && eff.roundBudget > 0;

      // ────────────────────────────────────────────────────────────────────
      // Layer 0 follow-up — Track 2 (T3') GLOBAL COMPETITION PROBE (2026-04-25)
      // When `crossTechniqueCompetitionMode` is set, replace the per-technique
      // iteration with a single global ranking pass: collect ALL candidate
      // combinations across ALL techniques, score them with the existing
      // scoreCombination, sort globally, execute top-(K × num-techniques) in
      // ranked order. Tests whether lack of global competition is the
      // primary lock preventing path selection from shifting.
      //
      // Preserved: soundness gating (Layer 0 / Candidate 1), goal-reached
      // semantics (Layer 0), multi-solution probe deferral, determinism
      // (seed-fixed). Bypassed: per-technique top-K (replaced with global
      // top-K), Phase 9 inter-technique budget (global pool replaces it),
      // Phase 6 fallback retry (global path doesn't iterate retry; one pass).
      //
      // Probe-only — does not affect behavior when flag is false.
      // ────────────────────────────────────────────────────────────────────
      if (this.crossTechniqueCompetitionMode) {
        const factsBeforeRound = Array.from(known);
        // Phase 1: collect all candidate (technique, inputs, score) tuples
        const allCandidates: Array<{ technique: TechniqueTemplate; inputs: string[]; score: number; needsBindings: boolean }> = [];
        for (const technique of orderedTechniques) {
          if (!technique.program) continue;  // global path handles program-based techniques only
          const expectedInputTypes = technique.inputPatterns.map(p => this.patternToFormType(p));
          let combos = this.findMatchingInputs(factsBeforeRound, expectedInputTypes);
          // T1 shuffle, if active
          if (eff.shuffleCombinationsSeed !== undefined) {
            const perCallSeed = eff.shuffleCombinationsSeed + eff.round * 31337 + (technique.id.length || 1);
            combos = shuffleWithSeed(combos, perCallSeed);
          }
          const tNeedsBindings = usesBindings(technique.program);
          for (const inputs of combos) {
            // Mirror Phase 5 freshness + memo filters
            if (this.searchEfficiency && eff) {
              if (!eff._p105_disableFreshFilter && eff.round > 0 && !inputs.some(i => eff.freshFacts.has(i))) continue;
              const key = `${technique.id}::${inputs.join('|')}`;
              if (eff.triedCombos.has(key)) continue;
            }
            const { score, executable } = scoreCombination(technique, inputs, eff);
            // CLASS A CACHED-TECHNIQUE PRE-FILTER (B-6, 2026-05-11): drop
            // combos that fail structural unification feasibility BEFORE
            // they enter the execution loop and increment
            // combinationsAttempted. Equivalent semantics to running
            // unifyPatterns() in the per-combo execution loop and
            // continuing on null/throw — `isExecutable` (line 826) is
            // already a wrapper around that exact unifyPatterns call,
            // computed inside scoreCombination() above. Promoting its
            // result from "score weight (±10)" to "filter" eliminates
            // wasted enumeration on combos that survive the FormType
            // pre-filter but fail full structural unification.
            //
            // Closure-preserving by construction: a combo that fails
            // unifyPatterns cannot produce productive output (the
            // existing execution path is `if (!unif) continue;`), so
            // skipping these combos before counting cannot remove any
            // productive derivation. Gated on `feasibilityAware` (Phase 7,
            // OI-ECN-074) so pre-Phase-7 probe mode is bit-identical.
            //
            // No goal substructure, no answer-shape, no operator-specific
            // routing, no benchmark conditions — purely premise / input-
            // pattern structural feasibility (Class A doctrine).
            if (eff.feasibilityAware && !executable) continue;
            allCandidates.push({ technique, inputs, score, needsBindings: tNeedsBindings });
          }
        }
        // Phase 2: sort globally by score desc (tie-broken by original push order — stable)
        allCandidates.sort((a, b) => b.score - a.score);
        // Phase 3: execute top-K globally. K = pathBiasK × num-techs if set, else all.
        const totalK = (eff.pathBiasK > 0)
          ? Math.min(allCandidates.length, eff.pathBiasK * orderedTechniques.length)
          : allCandidates.length;
        eff.skippedByTopK += allCandidates.length - totalK;
        for (let ci = 0; ci < totalK; ci++) {
          const cand = allCandidates[ci];
          // Memoize this combo so future rounds don't retry it
          if (this.searchEfficiency && eff) {
            const key = `${cand.technique.id}::${cand.inputs.join('|')}`;
            eff.triedCombos.add(key);
          }
          eff.combinationsAttempted++;
          let producedNewFact = false;
          let producedOutput: string | undefined;
          try {
            let bindings: Bindings | undefined;
            // OI-073 FIX (2026-04-26): always run unification — mirrors the
            // fix in applyProgramTechnique. inputPatterns shared-variable
            // constraints are enforced regardless of whether the program
            // uses VAR ops. Closes the OI-073 bypass at its source.
            const unif = unifyPatterns(cand.inputs, cand.technique.inputPatterns);
            if (!unif) {
              if (eff) logAnalytics(eff, cand.technique, cand.inputs, 'exhaustive-unproductive');
              continue;
            }
            bindings = cand.needsBindings ? unif : undefined;
            const output = this.interpreter.execute(cand.technique.program!, cand.inputs, bindings);
            if (output && !known.has(output)) {
              // Layer 0 / Candidate 1 soundness propagation (mirrors applyProgramTechnique)
              if (eff && eff.soundFacts) {
                const allInputsSound = cand.inputs.every(i => eff.soundFacts.has(i));
                const unificationOK = cand.needsBindings
                  ? true
                  : !!unifyPatterns(cand.inputs, cand.technique.inputPatterns);
                if (allInputsSound && unificationOK) {
                  eff.soundFacts.add(output);
                }
              }
              known.add(output);
              justDerived.push(output);
              producedNewFact = true;
              producedOutput = output;
              if (eff.soundFacts.has(output)) {
                madeProgress = true;
              }
              lastUsedTechnique = cand.technique.id;
              eff.techniqueLastSuccessRound.set(cand.technique.id, eff.round);
              steps++;
              if (techniqueSequence) techniqueSequence.push(cand.technique.id);
              tracer?.record({
                kind: 'chain',
                factsBefore: factsBeforeRound,
                factsAfter: Array.from(known),
                techniqueTried: cand.technique.id,
                selectedTransformation: cand.technique.transformationType,
                candidateCount: techniques.length,
                success: true,
                deadEnd: false
              });
            } else {
              producedOutput = output ?? undefined;
            }
          } catch (e) {
            // Expected non-applicability is represented as `null` by the
            // interpreter. Anything thrown here is a corrupt program or an
            // infrastructure defect and must not be relabelled "unproductive".
            throw e;
          }
          // Log analytics BEFORE the goal-reach return so the goal-reaching
          // firing is captured in analyticsLog (otherwise causal-trace can't
          // walk back from the goal and chain reconstruction is empty).
          if (eff) {
            const outcome: EfficiencyState['analyticsLog'][number]['outcome'] = producedNewFact
              ? 'exhaustive-productive'
              : 'exhaustive-unproductive';
            logAnalytics(eff, cand.technique, cand.inputs, outcome, producedOutput);
          }
          // Goal-reached check (Layer 0 sound-gated + multi-solution probe-aware)
          //
          // VV.8 (2026-05-11 PM): structural-equality goal-reach check.
          // Changed `soundFacts.has(conclusion)` → `soundFacts.has(producedOutput)`
          // because `producedOutput` is the just-derived fact whose own string
          // is the key in soundFacts (added by lines ~1324, 1837, 2071 when
          // all-inputs-sound). Replaced `producedOutput === conclusion` with
          // `reachesConclusion(producedOutput)` so structurally-equivalent
          // derivations are credited. Class A alignment per VV.7 §5.3.
          if (
            producedNewFact &&
            producedOutput !== undefined &&
            eff.soundFacts.has(producedOutput) &&
            reachesConclusion(producedOutput)
          ) {
            // Layer 1 diagnostic (OI-073, 2026-04-26): always record first goal-
            // reach moment for time-to-first-solution measurement, regardless of
            // probe mode. Pure instrumentation — doesn't affect return logic.
            if (eff.firstGoalReachAt === undefined) {
              eff.firstGoalReachAt = eff.combinationsAttempted;
            }
            if (this.multiSolutionExtraStepBudget !== undefined && this.multiSolutionExtraStepBudget > 0) {
              // continue — multi-solution probe wants more exploration
            } else {
              return makeResult({
                success: true,
                derivedFacts: Array.from(known),
                stepsUsed: steps,
                techniqueUsed: cand.technique.id
              });
            }
          }
        }
        // End of global-competition pass for this round. Skip per-technique loop.
        // The retry/fallback logic still applies if no progress was made.
      } else {

      for (const technique of orderedTechniques) {
        // Phase 9: budget gate. If the shared round budget is exhausted AND
        // the budget is active, defer this technique for this round. It may
        // get budget in a later round, and the Phase 6 fallback (which
        // flips pathBiasActive=false) naturally re-enables the full
        // exhaustive pass on no-progress retries.
        if (budgetActiveThisRound && eff.roundBudgetRemaining <= 0) {
          eff.techniquesDeferredByBudget++;
          perRoundDeferred.push(technique.id);
          continue;
        }

        // Phase 9: temporarily cap per-technique top-K at the remaining budget
        // so a single technique can't consume more than its share of the
        // round's slots. When the budget is inactive or generous, effectiveK
        // equals the configured pathBiasK (pre-Phase-9 behavior).
        const prevK = eff.pathBiasK;
        let effectiveK = eff.pathBiasK;
        if (budgetActiveThisRound) {
          effectiveK = Math.min(eff.pathBiasK, eff.roundBudgetRemaining);
          eff.pathBiasK = effectiveK;
        }
        const combosBeforeTech = eff.combinationsAttempted;

        const factsBefore = Array.from(known);
        // Pass eff regardless of mode — the count is always collected.
        // Filtering (freshness + memoization) is gated by this.searchEfficiency
        // inside the apply* methods below.
        const newFacts = this.tryApplyTechnique(technique, factsBefore, eff);

        if (budgetActiveThisRound) {
          eff.pathBiasK = prevK;
          const combosUsed = eff.combinationsAttempted - combosBeforeTech;
          eff.roundBudgetRemaining -= combosUsed;
          const prior = eff.budgetConsumedByTechnique.get(technique.id) ?? 0;
          eff.budgetConsumedByTechnique.set(technique.id, prior + combosUsed);
          perRoundConsumed.push([technique.id, combosUsed]);
        }

        let producedAnything = false;
        for (const fact of newFacts) {
          if (!known.has(fact)) {
            known.add(fact);
            justDerived.push(fact);
            producedAnything = true;
            // Layer 0 / Candidate 1 (OI-073, 2026-04-25): only sound facts
            // count toward `madeProgress`. Unsound facts (OI-073 spurious
            // outputs and any chain derived from them) still enter `known`
            // so existing fact-set semantics are preserved, but they cannot
            // mask impasse perception. If only unsound facts were produced
            // this round, `madeProgress` stays false and the loop falls
            // through to fallback / stuck → triggers gap analysis upstream.
            if (eff.soundFacts.has(fact)) {
              madeProgress = true;
            }
            lastUsedTechnique = technique.id;
            // Phase 6: record success round for technique-recency scoring
            eff.techniqueLastSuccessRound.set(technique.id, eff.round);
            steps++;
            if (techniqueSequence) techniqueSequence.push(technique.id);
            tracer?.record({
              kind: 'chain',
              factsBefore,
              factsAfter: Array.from(known),
              techniqueTried: technique.id,
              selectedTransformation: technique.transformationType,
              candidateCount: techniques.length,
              success: true,
              deadEnd: false
            });
            // Layer 0 / Candidate 1: success on goal-reached requires the
            // goal to be sound. Pre-Layer-0 behavior was unconditional.
            //
            // VV.8 (2026-05-11 PM): replaced `fact === conclusion` with
            // `reachesConclusion(fact)` so structurally-equivalent
            // derivations are credited. soundFacts.has(fact) is unchanged
            // — `fact` is already its own key. Class A alignment per
            // VV.7 §5.4.
            if (eff.soundFacts.has(fact) && reachesConclusion(fact)) {
              // Layer 1 diagnostic (OI-073, 2026-04-26): always record first
              // goal-reach moment for time-to-first-solution measurement,
              // regardless of probe mode. Pure instrumentation.
              if (eff.firstGoalReachAt === undefined) {
                eff.firstGoalReachAt = eff.combinationsAttempted;
              }
              // Layer 0 follow-up — Track 2 multi-solution probe (2026-04-25).
              // When probe mode is active, defer return: continue exploring
              // within the extra-step budget so alternative paths can be
              // observed. The top-of-while exit fires once the budget is
              // exhausted.
              if (this.multiSolutionExtraStepBudget !== undefined && this.multiSolutionExtraStepBudget > 0) {
                // Don't return; let the loop continue. The top-of-while check
                // will exit when (combinationsAttempted - firstGoalReachAt)
                // exceeds the budget.
              } else {
                return makeResult({
                  success: true,
                  derivedFacts: Array.from(known),
                  stepsUsed: steps,
                  techniqueUsed: technique.id
                });
              }
            }
          }
        }
        if (!producedAnything) {
          tracer?.record({
            kind: 'chain',
            factsBefore,
            factsAfter: factsBefore,
            techniqueTried: technique.id,
            selectedTransformation: technique.transformationType,
            candidateCount: techniques.length,
            success: false,
            deadEnd: true
          });
        }
      }
      } // end else (per-technique vs global-competition branch)

      // End of techniques loop. If we made progress, break out of the retry
      // loop. Otherwise, attempt Phase 6 fail-safe fallback (one-shot per
      // attempt): flip pathBias off and retry the round body exhaustively.
      if (madeProgress) break retryRound;
      if (retry === 0 && eff.pathBiasActive) {
        // Phase 6 fail-safe fallback: pathBias pruning may have excluded a
        // critical combination this round. Disable pathBias for the rest of
        // the attempt and retry the round body. Correctness over efficiency.
        eff.pathBiasActive = false;
        eff.fallbackTriggered = true;
        // Phase 3-C (OI-ECN-071): record round index of the fallback event
        // so downstream classification can distinguish "never worked"
        // (round 0) from "worked partially" (round ≥1).
        if (eff.fallbackFiredAtRound === -1) {
          eff.fallbackFiredAtRound = eff.round;
        }
        // Phase 11 (OI-ECN-081 surgical fix, 2026-04-18). When fallback
        // fires, reset the fresh-facts + tried-combo state so the retry
        // pass can revisit any combo, including goal-reaching combos that
        // Phase 9's matched-first budget deferred past round 0.
        //
        // Before this fix: Phase 6 fallback disabled pathBias but left
        // Phase 5's fresh-filter intact. Under adversarial executable
        // memory (Phase 10 Case B), the critical DETACHMENT combo was
        // deferred in round 0, then excluded in round 1+ because neither
        // input was in the fresh delta. The retry pass hit the same wall.
        //
        // Fix (confirmed by Phase 10.5 V2 probe): set freshFacts to the
        // full known-fact set (effectively disabling the fresh filter for
        // this retry pass — every combo now has at least one input in
        // fresh) and clear triedCombos (so combos pruned by top-K in the
        // prioritized pass can be tried in the exhaustive retry).
        //
        // Scope: ONLY at fallback fire — normal Phase 5 fresh-filter and
        // memoization behavior is preserved on every non-fallback round.
        // The cost is redundant re-exploration of combos already tried in
        // the prioritized pass, which is acceptable because fallback
        // signals that the prioritized pass failed.
        eff.freshFacts = new Set<string>(Array.from(known));
        eff.triedCombos.clear();
        tracer?.record({
          kind: 'chain',
          factsBefore: Array.from(known),
          factsAfter: Array.from(known),
          success: false,
          deadEnd: false,
          notes: `path_bias_fallback_triggered_round${eff.round}`
        });
        // Loop continues: retry === 1 next iteration, pathBiasActive=false.
      } else {
        // No pathBias to fall back on, or already fell back. Stuck.
        // Layer 0 follow-up — Track 2 multi-solution probe (2026-04-25):
        // if probe mode opened a goal-reach window before this stuck path,
        // success has actually been reached — report it as success rather
        // than stuck. The probe just exhausted its exploration budget via
        // running out of progress instead of via the budget counter.
        return makeResult({
          success: eff.firstGoalReachAt !== undefined,
          derivedFacts: Array.from(known),
          stepsUsed: steps,
          failureReason: eff.firstGoalReachAt !== undefined ? undefined : 'stuck'
        });
      }
      } // end retryRound for-loop

      if (!madeProgress) {
        // Exhausted retries with no progress — truly stuck.
        // Layer 0 follow-up — Track 2 multi-solution probe (2026-04-25):
        // if probe mode opened a goal-reach window before this stuck path,
        // success has actually been reached — report it as success rather
        // than stuck. The probe just exhausted its exploration budget via
        // running out of progress instead of via the budget counter.
        return makeResult({
          success: eff.firstGoalReachAt !== undefined,
          derivedFacts: Array.from(known),
          stepsUsed: steps,
          failureReason: eff.firstGoalReachAt !== undefined ? undefined : 'stuck'
        });
      }

      // Phase 3-C (OI-ECN-071): round-level observation log. Captures
      // whether pathBias was active this round, whether progress was made,
      // and whether fallback fired. Capped at 10 entries to avoid bloat.
      const fallbackFiredThisRound = (eff.fallbackFiredAtRound === eff.round);
      // "pathBiasWasActive this round" means pathBias was active BEFORE the
      // retry-fallback may have flipped it. Equivalent to: either it's still
      // active (no fallback this round) OR it fell back at this round.
      const pathBiasWasActive = eff.pathBiasActive || fallbackFiredThisRound;
      eff.totalRounds++;
      if (pathBiasWasActive && madeProgress && !fallbackFiredThisRound) {
        eff.roundsWithPathBiasProgress++;
      }
      if (eff.expectationLog.length < 10) {
        eff.expectationLog.push({
          round: eff.round,
          pathBiasWasActive,
          madeProgress,
          fallbackFiredThisRound
        });
      }

      // Phase 9 (OI-ECN-078): per-round budget log (capped at 10 entries).
      // Captures technique order for this round, which techniques were
      // deferred due to budget exhaustion, and per-technique consumption.
      // When budget is disabled (roundBudget=0) we still log the order so
      // test-side diagnostics can distinguish "order preserved" from "order
      // shifted by matched-first." Defer/consume arrays will be empty when
      // budget is inactive.
      if (eff.budgetLog.length < 10) {
        eff.budgetLog.push({
          round: eff.round,
          orderedTechniques: [...perRoundOrder],
          deferred: [...perRoundDeferred],
          consumed: perRoundConsumed.slice(),
          budgetRemainingAfter: eff.roundBudgetRemaining
        });
      }

      // Layer 0 / Candidate 1 (OI-073, 2026-04-25): per-round soundness
      // observation. Captures total facts, sound facts, and sound-delta
      // since prior round. Used by validation scripts to confirm masking
      // is neutralized: sound delta = 0 → impasse perceived → fallback
      // / stuck → gap analysis → discovery fires. Capped at 20 entries.
      if (eff.soundnessLog.length < 20) {
        const priorSoundCount = eff.soundnessLog.length > 0
          ? eff.soundnessLog[eff.soundnessLog.length - 1].soundFacts
          : premises.length;
        const currentSoundCount = eff.soundFacts.size;
        eff.soundnessLog.push({
          round: eff.round,
          totalFacts: known.size,
          soundFacts: currentSoundCount,
          soundDelta: currentSoundCount - priorSoundCount
        });
      }

      // Phase 5: update fresh set for the next round. Facts derived this
      // round become the "fresh" set; all earlier facts are no longer fresh.
      // Round 0's fresh set was the premises; from round 1 onward, it is the
      // delta produced in the previous round.
      // Phase 10.5 probe: stickyFresh unions with prior freshFacts instead
      // of replacing, so older facts remain revisitable. Test-only.
      if (eff._p105_stickyFresh) {
        for (const f of justDerived) eff.freshFacts.add(f);
      } else {
        eff.freshFacts = new Set<string>(justDerived);
      }
      // VV.20 A2: record this round's madeProgress for the next iteration's
      // progress-stall check at the top of the while loop.
      lastRoundMadeProgress = madeProgress;
      eff.round++;
    }

    return makeResult({
      success: false,
      derivedFacts: Array.from(known),
      stepsUsed: steps,
      failureReason: 'timeout'
    });
  }

  /**
   * Try to apply a technique to the current known facts.
   * Returns any new facts that can be derived.
   * 
   * CORE INVARIANT: Technique execution is ALWAYS generic - no type-based routing.
   * 
   * If technique has a program: execute it via ProgramInterpreter.
   * Otherwise: use generic pattern unification + binding instantiation.
   * 
   * This ensures Level 5-10 work without adding hardcoded executors.
   */
  private tryApplyTechnique(technique: TechniqueTemplate, facts: string[], eff?: EfficiencyState): string[] {
    // PATH B: Execute enumerated program if present
    if (technique.program) {
      return this.applyProgramTechnique(technique, facts, eff);
    }

    // GENERIC PATH: Pattern-based execution (no type switching)
    // This works for ANY technique, including future Level 5-10 techniques
    return this.applyPatternTechnique(technique, facts, eff);
  }

  /**
   * PATH B: Apply a technique by executing its enumerated program.
   * This is the key to making "discovered from primitives" defensible.
   * 
   * For VAR programs, we use unification to bind pattern variables before execution.
   * This enables semantic joins (the key for MP/MT/DS).
   */
  private applyProgramTechnique(technique: TechniqueTemplate, facts: string[], eff?: EfficiencyState): string[] {
    const results: string[] = [];

    if (!technique.program) return results;

    // Check if this program uses VAR (binding-based execution)
    const needsBindings = usesBindings(technique.program);

    // Get expected input types from the technique's input patterns
    const expectedInputTypes = technique.inputPatterns.map(p => this.patternToFormType(p));

    // Try all combinations of facts that match the expected input types
    let inputCombinations = this.findMatchingInputs(facts, expectedInputTypes);

    // Layer 0 follow-up — Track 2 (T1) selection-lock probe (2026-04-25):
    // when shuffleCombinationsSeed is set, shuffle combos using a seeded RNG
    // before iteration. Tests whether enumeration-order-determinism is the
    // path-selection lock. Per-technique seed offset by combo count and
    // round so different techniques get distinct shuffles per round.
    if (eff && eff.shuffleCombinationsSeed !== undefined) {
      const perCallSeed = eff.shuffleCombinationsSeed
        + eff.round * 31337
        + (technique.id.length || 1);
      inputCombinations = shuffleWithSeed(inputCombinations, perCallSeed);
    }

    // Phase 5 freshness + memoization pre-filter. When pathBias is inactive
    // (disabled or already fell back), memoization happens inline here — this
    // preserves the original Phase 5 behavior exactly. When pathBias is
    // active, memoization is deferred until after top-K so combos skipped by
    // top-K can be revisited on fail-safe fallback.
    const pathBiasApplies = !!(eff && eff.pathBiasActive && eff.pathBiasK > 0);
    const survivors: string[][] = [];
    for (const inputs of inputCombinations) {
      if (this.searchEfficiency && eff) {
        // Phase 10.5 probe: when disableFreshFilter is set, bypass the fresh gate
        if (!eff._p105_disableFreshFilter && eff.round > 0 && !inputs.some(i => eff.freshFacts.has(i))) continue;
        const key = `${technique.id}::${inputs.join('|')}`;
        if (eff.triedCombos.has(key)) continue;
        if (!pathBiasApplies) eff.triedCombos.add(key);  // inline memo (Phase-5-only path)
      }
      // CLASS A CACHED-TECHNIQUE PRE-FILTER (B-6, 2026-05-11): drop combos
      // that fail structural unification feasibility BEFORE they reach the
      // execution loop and increment combinationsAttempted. Mirrors the
      // global-competition path's pre-filter. `isExecutable` (line 826)
      // wraps the exact `unifyPatterns(inputs, technique.inputPatterns)`
      // call that the execution loop runs (line 1759 in applyProgram,
      // line 2003 in applyPattern). When that call returns null/throws,
      // the existing execution path is `continue;` with no productive
      // output. Skipping these combos before counting cannot eliminate
      // any productive derivation — strictly cheaper-equivalent path.
      //
      // Filtering at the survivors loop (not inside the scored-branch)
      // ensures BOTH branches (scored top-K vs all-survivors when
      // pathBiasApplies=false or survivors ≤ pathBiasK) operate on
      // already-filtered combos, satisfying the directive's contract:
      // "non-executable candidates must not enter execution and must not
      // increment combinationsAttempted when feasibilityAware=true."
      //
      // Gated on `feasibilityAware` (Phase 7, OI-ECN-074, 2026-04-18) so
      // pre-Phase-7 probe runs (feasibilityAware=false) are bit-identical
      // to pre-filter behavior. NO goal substructure, NO answer-shape,
      // NO operator-specific routing, NO benchmark/curriculum conditions
      // — purely premise / technique-input-pattern structural feasibility
      // (Class A doctrine).
      if (eff && eff.feasibilityAware && !isExecutable(technique, inputs)) continue;
      survivors.push(inputs);
    }

    // Phase 6 top-K — score survivors by the deterministic heuristic and
    // keep the top K. Skipped combos are counted but not evaluated AND not
    // memoized (so fallback can revisit them). When pathBiasActive is false
    // (disabled, or fallback fired), all survivors pass.
    let toExecute: string[][] = survivors;
    if (pathBiasApplies && survivors.length > eff!.pathBiasK) {
      // Phase 7: score now includes executability term; returns {score, executable}
      const scored = survivors.map(inputs => {
        const { score, executable } = scoreCombination(technique, inputs, eff!);
        return { inputs, score, executable };
      });
      scored.sort((a, b) => b.score - a.score);
      toExecute = scored.slice(0, eff!.pathBiasK).map(x => x.inputs);
      eff!.skippedByTopK += survivors.length - eff!.pathBiasK;
      eff!.prioritizedCount += eff!.pathBiasK;
      // Phase 7 instrumentation: count executable vs non-executable across top-K and skipped
      for (const s of scored.slice(0, eff!.pathBiasK)) {
        if (s.executable) eff!.topKExecutableCount++;
        else eff!.topKNonExecutableCount++;
      }
      for (const s of scored.slice(eff!.pathBiasK)) {
        if (s.executable) eff!.skippedExecutableCount++;
        else eff!.skippedNonExecutableCount++;
        logAnalytics(eff!, technique, s.inputs, 'skipped');
      }
    } else if (eff) {
      eff.prioritizedCount += survivors.length;
    }

    for (const inputs of toExecute) {
      // Deferred memoization: only for pathBias-active case. In Phase 5 mode
      // the add already happened in the pre-filter above.
      if (pathBiasApplies && this.searchEfficiency && eff) {
        const key = `${technique.id}::${inputs.join('|')}`;
        eff.triedCombos.add(key);
      }
      if (eff) eff.combinationsAttempted++;
      let producedNewFact = false;
      let producedOutput: string | undefined;
      try {
        let bindings: Bindings | undefined;

        // OI-073 FIX (2026-04-26): always run unification check regardless
        // of whether the program uses VAR ops. inputPatterns specify shared-
        // variable constraints (e.g., middle-atom equality in COMPOSITION's
        // [IMPL(X,Y), IMPL(Y,Z)]) that must be enforced for soundness, even
        // when the program itself doesn't reference the resulting bindings.
        // Pre-fix: non-VAR programs bypassed unification entirely, allowing
        // COMPOSITION to fire on any pair of implications regardless of
        // middle-atom match — the OI-073 spurious-output mechanism. This
        // closes the bypass at its source. Layer 0 (commit 5934496) was the
        // mitigation; this is the fix.
        const unificationResult = unifyPatterns(inputs, technique.inputPatterns);
        if (!unificationResult) {
          // Phase 3-F: log failed unification as unproductive
          if (eff) logAnalytics(eff, technique, inputs, pathBiasApplies ? 'prioritized-unproductive' : 'exhaustive-unproductive');
          continue;
        }
        // Preserve interpreter behavior: non-VAR programs receive undefined
        // bindings (they don't read from bindings anyway). VAR programs get
        // the actual bindings as before.
        bindings = needsBindings ? unificationResult : undefined;

        const output = this.interpreter.execute(technique.program, inputs, bindings);
        if (output && !facts.includes(output)) {
          results.push(output);
          producedNewFact = true;
          producedOutput = output;
          // Layer 0 / Candidate 1 (OI-073, 2026-04-25): track soundness of
          // this output. Sound iff (a) every input is sound AND (b) the
          // technique's unification conditions hold. For VAR programs
          // (`needsBindings=true`) unification was already verified above
          // and we get here only on success. For non-VAR programs (the
          // OI-073 bypass path) `unifyPatterns` was skipped — probe it
          // here observationally to determine soundness without changing
          // fact-set membership. Output is added to `results` either way.
          if (eff && eff.soundFacts) {
            const allInputsSound = inputs.every(i => eff.soundFacts.has(i));
            const unificationOK = needsBindings
              ? true  // already verified above (we'd have continued otherwise)
              : !!unifyPatterns(inputs, technique.inputPatterns);
            if (allInputsSound && unificationOK) {
              eff.soundFacts.add(output);
            }
          }
        } else {
          producedOutput = output ?? undefined;
        }
      } catch (e) {
        // Expected non-applicability is a null result. Preserve unexpected
        // implementation/program faults so the round cannot report STUCK.
        throw e;
      }
      // Phase 3-F: log execute outcome
      if (eff) {
        const outcome: EfficiencyState['analyticsLog'][number]['outcome'] = producedNewFact
          ? (pathBiasApplies ? 'prioritized-productive' : 'exhaustive-productive')
          : (pathBiasApplies ? 'prioritized-unproductive' : 'exhaustive-unproductive');
        logAnalytics(eff, technique, inputs, outcome, producedOutput);
      }
    }

    return results;
  }

  /**
   * Convert a PatternTemplate type to a FormType for input matching
   */
  private patternToFormType(pattern: PatternTemplate): FormType {
    switch (pattern.type) {
      case 'ATOM_VAR': return 'ATOM';
      case 'ANY_VAR': return 'ANY';  // ANY_VAR matches any form type (atoms, implications, etc.)
      case 'NEGATION': return 'NEGATION';
      case 'IMPLICATION': return 'IMPLICATION';
      case 'DISJUNCTION': return 'DISJUNCTION';
      case 'CONJUNCTION': return 'CONJUNCTION';
      case 'FORALL_VAR': return 'FORALL';  // VV.91 (G3a spike): ∀-pattern matches FORALL facts
      default: return 'ANY';
    }
  }

  /**
   * Find all combinations of facts that match expected input types
   */
  private findMatchingInputs(facts: string[], expectedTypes: FormType[]): string[][] {
    const combinations: string[][] = [];

    // Group facts by their form type
    const byType = new Map<FormType, string[]>();
    for (const fact of facts) {
      const type = inferFormType(fact);
      if (!byType.has(type)) byType.set(type, []);
      byType.get(type)!.push(fact);

      // Also add to ANY
      if (!byType.has('ANY')) byType.set('ANY', []);
      byType.get('ANY')!.push(fact);
    }

    // VV.68 Site 3a (2026-05-18): runtime mirror of VV.66.2a Layer 2's
    // synthesis-time `factsCompatibleWith` precedent in
    // `targetedMutator.getInputCombinations`. Predicate atoms (P(a), Q(k))
    // bucket as PREDICATE per inferFormType but are atom-like from the
    // inference-rule perspective (no sub-formulas, no decomposition).
    // Expected ATOM slots therefore admit PREDICATE facts. The widening
    // is asymmetric: expected PREDICATE does NOT admit ATOM (preserves
    // the propositional-vs-FOL distinction). No ANY_VAR widening — the
    // ANY bucket is populated identically to pre-VV.68 above.
    // Per `core/VV68_PREDICATE_COMPATIBILITY_FIX_MAP.md` Q2.
    const factsCompatibleWith = (exp: FormType): string[] => {
      if (exp === 'ATOM') {
        return [
          ...(byType.get('ATOM') || []),
          ...(byType.get('PREDICATE') || []),
        ];
      }
      return byType.get(exp) || [];
    };

    // Generate combinations (simple case: 2 inputs)
    if (expectedTypes.length === 2) {
      const type0Facts = factsCompatibleWith(expectedTypes[0]);
      const type1Facts = factsCompatibleWith(expectedTypes[1]);

      for (const f0 of type0Facts) {
        for (const f1 of type1Facts) {
          if (f0 !== f1) {
            combinations.push([f0, f1]);
            // Also try reversed order
            combinations.push([f1, f0]);
          }
        }
      }
    } else if (expectedTypes.length === 1) {
      const type0Facts = factsCompatibleWith(expectedTypes[0]);
      for (const f0 of type0Facts) {
        combinations.push([f0]);
      }
    } else if (expectedTypes.length >= 3) {
      // Phase 4-A (OI-ECN-067, 2026-04-18) extended by VV.17 / OI-ECN-068
      // (2026-05-12). N=3 input techniques (e.g., CASE_ANALYSIS requires
      // [DISJUNCTION, IMPLICATION, IMPLICATION]) AND N≥4 input techniques
      // (e.g., depth-≥4 right-nested DISJ/CONJ-build programs produced by
      // synthesis from goal structure, or Phase 3-B compression rules
      // with 5-8 inputs). Bounded Cartesian product across type buckets;
      // drops tuples that reuse the same fact in multiple slots.
      //
      // VV.17 closure: the prior `=== 3` guard silently returned `[]` for
      // N≥4, which was a pre-Path-B optimization that masked Path-B's
      // promoted depth-≥4 techniques at runtime. The N=3 enumerator was
      // ALREADY parameterized by `expectedTypes.length` (termination at
      // `idx === expectedTypes.length`); the only blocker was the surface
      // guard. Generalizing the guard from `=== 3` to `>= 3` activates
      // the same recursive Cartesian for arbitrary N with the same
      // MAX_COMBOS=64 cap and the same duplicate-fact-prevention via
      // `new Set(acc).size === acc.length`.
      //
      // Combinatorial-explosion bounding: the MAX_COMBOS=64 cap applies
      // uniformly at any N. Early-termination after the cap is reached
      // (both inside the recursion-end branch and at the loop level)
      // prevents pathological deep-branch enumeration. For typical
      // working fact sets (≤8 distinct atoms after a few rounds), N=4
      // generates ≤ 8·7·6·5 = 1680 permutations in the worst case but
      // is capped at 64; N=5 at 8·7·6·5·4 = 6720 capped at 64. The cap
      // is the same one OI-ECN-067 chose for N=3 and is preserved here
      // for behavioral continuity.
      //
      // Doctrine: Class A correctness fix at runtime application path.
      // See regression_findmatchinginputs_n4.test.ts §11 for the full
      // forbidden-token grep on this region.
      // VV.68 Site 3a (2026-05-18): use factsCompatibleWith helper so
      // expected ATOM slots in the 3+-input Cartesian branch also see
      // PREDICATE facts. Mirror of Layer 2's 3+-input branch widening
      // in `targetedMutator.getInputCombinations`. MAX_COMBOS=64 cap
      // preserved. Duplicate-tuple prevention (new Set(acc).size ===
      // acc.length, below) preserved. Combinatorial-budget invariant
      // for FB1-style propositional chains is unchanged (PREDICATE
      // bucket is empty for propositional premises).
      const typeBuckets = expectedTypes.map(t => factsCompatibleWith(t));
      const MAX_COMBOS = 64;
      const recurse = (idx: number, acc: string[]): void => {
        if (combinations.length >= MAX_COMBOS) return;
        if (idx === expectedTypes.length) {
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
   * GENERIC: Apply a technique using pattern unification + binding instantiation.
   * 
   * This is the core invariant: techniques execute via pattern matching, not type switching.
   * Works for ANY technique (Level 0-10+) without hardcoded executors.
   * 
   * Process:
   * 1. Enumerate fact combinations matching inputPatterns
   * 2. Unify each combination to get variable bindings
   * 3. Instantiate outputPattern using bindings
   * 4. Return derived facts
   */
  private applyPatternTechnique(technique: TechniqueTemplate, facts: string[], eff?: EfficiencyState): string[] {
    const results: string[] = [];

    // Get expected input types from patterns
    const expectedInputTypes = technique.inputPatterns.map(p => this.patternToFormType(p));

    // Enumerate all fact combinations matching the input patterns
    let inputCombinations = this.findMatchingInputs(facts, expectedInputTypes);

    // Layer 0 follow-up — Track 2 (T1) selection-lock probe (2026-04-25):
    // mirrors the shuffle in applyProgramTechnique for parity.
    if (eff && eff.shuffleCombinationsSeed !== undefined) {
      const perCallSeed = eff.shuffleCombinationsSeed
        + eff.round * 31337
        + (technique.id.length || 1);
      inputCombinations = shuffleWithSeed(inputCombinations, perCallSeed);
    }

    // Phase 5/6 filter stack — mirrors applyProgramTechnique exactly.
    const pathBiasApplies = !!(eff && eff.pathBiasActive && eff.pathBiasK > 0);
    const survivors: string[][] = [];
    for (const inputs of inputCombinations) {
      if (this.searchEfficiency && eff) {
        // Phase 10.5 probe: when disableFreshFilter is set, bypass the fresh gate
        if (!eff._p105_disableFreshFilter && eff.round > 0 && !inputs.some(i => eff.freshFacts.has(i))) continue;
        const key = `${technique.id}::${inputs.join('|')}`;
        if (eff.triedCombos.has(key)) continue;
        if (!pathBiasApplies) eff.triedCombos.add(key);  // inline memo (Phase-5-only path)
      }
      // CLASS A CACHED-TECHNIQUE PRE-FILTER (B-6, 2026-05-11): drop combos
      // that fail structural unification feasibility BEFORE they reach the
      // execution loop and increment combinationsAttempted. Mirrors the
      // global-competition path's pre-filter. `isExecutable` (line 826)
      // wraps the exact `unifyPatterns(inputs, technique.inputPatterns)`
      // call that the execution loop runs (line 1759 in applyProgram,
      // line 2003 in applyPattern). When that call returns null/throws,
      // the existing execution path is `continue;` with no productive
      // output. Skipping these combos before counting cannot eliminate
      // any productive derivation — strictly cheaper-equivalent path.
      //
      // Filtering at the survivors loop (not inside the scored-branch)
      // ensures BOTH branches (scored top-K vs all-survivors when
      // pathBiasApplies=false or survivors ≤ pathBiasK) operate on
      // already-filtered combos, satisfying the directive's contract:
      // "non-executable candidates must not enter execution and must not
      // increment combinationsAttempted when feasibilityAware=true."
      //
      // Gated on `feasibilityAware` (Phase 7, OI-ECN-074, 2026-04-18) so
      // pre-Phase-7 probe runs (feasibilityAware=false) are bit-identical
      // to pre-filter behavior. NO goal substructure, NO answer-shape,
      // NO operator-specific routing, NO benchmark/curriculum conditions
      // — purely premise / technique-input-pattern structural feasibility
      // (Class A doctrine).
      if (eff && eff.feasibilityAware && !isExecutable(technique, inputs)) continue;
      survivors.push(inputs);
    }

    let toExecute: string[][] = survivors;
    if (pathBiasApplies && survivors.length > eff!.pathBiasK) {
      const scored = survivors.map(inputs => {
        const { score, executable } = scoreCombination(technique, inputs, eff!);
        return { inputs, score, executable };
      });
      scored.sort((a, b) => b.score - a.score);
      toExecute = scored.slice(0, eff!.pathBiasK).map(x => x.inputs);
      eff!.skippedByTopK += survivors.length - eff!.pathBiasK;
      eff!.prioritizedCount += eff!.pathBiasK;
      for (const s of scored.slice(0, eff!.pathBiasK)) {
        if (s.executable) eff!.topKExecutableCount++;
        else eff!.topKNonExecutableCount++;
      }
      for (const s of scored.slice(eff!.pathBiasK)) {
        if (s.executable) eff!.skippedExecutableCount++;
        else eff!.skippedNonExecutableCount++;
        logAnalytics(eff!, technique, s.inputs, 'skipped');
      }
    } else if (eff) {
      eff.prioritizedCount += survivors.length;
    }

    for (const inputs of toExecute) {
      if (pathBiasApplies && this.searchEfficiency && eff) {
        const key = `${technique.id}::${inputs.join('|')}`;
        eff.triedCombos.add(key);
      }
      if (eff) eff.combinationsAttempted++;
      let producedNewFact = false;
      let producedOutput: string | undefined;
      try {
        // Unify input facts against input patterns to get variable bindings
        const bindings = unifyPatterns(inputs, technique.inputPatterns);
        if (!bindings) {
          if (eff) logAnalytics(eff, technique, inputs, pathBiasApplies ? 'prioritized-unproductive' : 'exhaustive-unproductive');
          continue;
        }

        // Instantiate output pattern using bindings
        const derivedFact = this.instantiatePattern(technique.outputPattern, bindings);
        if (derivedFact && !facts.includes(derivedFact) && !results.includes(derivedFact)) {
          results.push(derivedFact);
          producedNewFact = true;
          producedOutput = derivedFact;
          // Layer 0 / Candidate 1 (OI-073, 2026-04-25): track soundness.
          // applyPatternTechnique always enforces unification (no OI-073
          // bypass possible — `unifyPatterns` is unconditional above and
          // returns null on failure → we'd have `continue`d). Soundness
          // therefore depends only on input soundness.
          if (eff && eff.soundFacts) {
            const allInputsSound = inputs.every(i => eff.soundFacts.has(i));
            if (allInputsSound) {
              eff.soundFacts.add(derivedFact);
            }
          }
        } else {
          producedOutput = derivedFact ?? undefined;
        }
      } catch (e) {
        // Pattern instantiation failed - expected for non-matching inputs
      }
      if (eff) {
        const outcome: EfficiencyState['analyticsLog'][number]['outcome'] = producedNewFact
          ? (pathBiasApplies ? 'prioritized-productive' : 'exhaustive-productive')
          : (pathBiasApplies ? 'prioritized-unproductive' : 'exhaustive-unproductive');
        logAnalytics(eff, technique, inputs, outcome, producedOutput);
      }
    }

    return results;
  }

  /**
   * Instantiate a pattern template using variable bindings.
   * 
   * This is the generic way to derive facts from patterns - works for ANY pattern structure.
   */
  private instantiatePattern(template: PatternTemplate, bindings: Bindings): string | null {
    switch (template.type) {
      case 'ATOM_VAR':
      case 'ANY_VAR':
        // Variable pattern: return the bound value
        return template.variable ? (bindings.get(template.variable) || null) : null;

      case 'NEGATION':
        // QA-070 (2026-07-02): paren-wrap compound operands before concat — the ReasoningEngine
        // sibling of the fixed regressionTester QA-019 bug. Raw concat produced ambiguous formulas
        // (NEGATION(CONJUNCTION(A,B)) → `¬A∧B`, which parses as `(¬A)∧B`, not `¬(A∧B)`). `wrapIfCompound`
        // ensures `¬(A∧B)`, `(A∨B)→C`, etc. Same Theme-B paren-unaware class as QA-019/QA-032.
        const inner = template.inner ? this.instantiatePattern(template.inner, bindings) : null;
        return inner ? `¬${wrapIfCompound(inner)}` : null;

      case 'IMPLICATION':
        // Implication pattern: instantiate left and right; paren-wrap compound operands (QA-070)
        const left = template.left ? this.instantiatePattern(template.left, bindings) : null;
        const right = template.right ? this.instantiatePattern(template.right, bindings) : null;
        return (left && right) ? `${wrapIfCompound(left)}→${wrapIfCompound(right)}` : null;

      case 'DISJUNCTION':
        // Disjunction pattern: instantiate both sides; paren-wrap compound operands (QA-070)
        const dLeft = template.left ? this.instantiatePattern(template.left, bindings) : null;
        const dRight = template.right ? this.instantiatePattern(template.right, bindings) : null;
        return (dLeft && dRight) ? `${wrapIfCompound(dLeft)}∨${wrapIfCompound(dRight)}` : null;

      case 'CONJUNCTION':
        // Conjunction pattern: instantiate both sides; paren-wrap compound operands (QA-070)
        const cLeft = template.left ? this.instantiatePattern(template.left, bindings) : null;
        const cRight = template.right ? this.instantiatePattern(template.right, bindings) : null;
        return (cLeft && cRight) ? `${wrapIfCompound(cLeft)}∧${wrapIfCompound(cRight)}` : null;

      case 'ANY':
        // Any pattern: try to match any fact (not typically used in output patterns)
        return null;

      default:
        return null;
    }
  }
}

// =============================================================================
// GENERALIZATION TESTER
// =============================================================================

export type GeneralizationTestResult = CandidateGeneralizationEvidence & {
  /** Back-compatible scalar: now strictly the alpha-invariance rate. */
  passRate: number;
  /** Back-compatible counts: now strictly alpha-invariance rows. */
  passed: number;
  total: number;
};

export class GeneralizationTester {
  private engine: ReasoningEngine;
  // VV.16: optional verifier for ProgramExpr-aware testing. When present,
  // the ProgramExpr-aware path Z3-verifies each alpha-variant pass and each
  // invalid-control rejection. When absent (e.g. unit-test fixtures), the
  // ProgramExpr path falls back to structural-equality-only and relies on
  // the candidate's upstream `verified=true` flag for soundness attestation.
  private verificationService: VerificationService | undefined;
  private interpreter: ProgramInterpreter;
  /** §1.4 observation sink (design §2) — undefined unless the owning loop configured one. */
  private costSink?: CostCounterSink;

  constructor(engine: ReasoningEngine, verificationService?: VerificationService, costCounterSink?: CostCounterSink) {
    this.engine = engine;
    this.verificationService = verificationService;
    this.costSink = costCounterSink;
    this.interpreter = new ProgramInterpreter();
  }

  /**
   * Test a candidate rule on a suite of problems with similar structure.
   * Returns the pass rate (0 to 1).
   *
   * VV.16 (2026-05-12): ProgramExpr-aware dispatch. When `candidate.transformation.program`
   * is non-null AND `originalProblem` is provided, the candidate is tested via direct
   * `ProgramInterpreter.execute` (self-pass + alpha-variant pass + invalid-control pass),
   * BYPASSING `findMatchingInputs`'s N≥4 silent-return-empty scope-bound that masks
   * Path-B's depth-≥4 ProgramExpr candidates (see PROGRAMEXPR_GENERALIZATION_GATE_AUDIT.md
   * §3 for the empirical proof of this masking). When `program` is null or `originalProblem`
   * is missing, the existing chain-enumeration path is preserved — non-ProgramExpr behavior
   * is unchanged. ProgramExpr candidates without `originalProblem` fail closed (passRate=0)
   * to avoid silently degrading the soundness contract.
   */
  async test(
    candidate: CandidateRule,
    testSuite: DiscoveryProblem[],
    existingTechniques: TechniqueTemplate[],
    originalProblem?: DiscoveryProblem
  ): Promise<GeneralizationTestResult> {

    // VV.16 dispatch: ProgramExpr-aware path for candidates whose program is
    // INPUT_REF-only (no VAR binding requirements). VAR-based programs need
    // unification bindings to execute and are correctly tested via the existing
    // chain-enumeration path (engine.attempt → applyProgramTechnique → unifyPatterns
    // → interpreter.execute with bindings). The chain-enumeration N≥4 scope-bound
    // (OI-ECN-068) only masks INPUT_REF-only programs whose arity exceeds 3,
    // which is exactly the regime STRUCTURAL_SYNTHESIS produces. usesBindings
    // returns true iff the program contains any VAR op; this dispatch routes
    // INPUT_REF-only programs to the direct-execution path and VAR programs to
    // the existing path.
    if (candidate.transformation?.program && !usesBindings(candidate.transformation.program)) {
      if (originalProblem === undefined) {
        // Fail closed: INPUT_REF-only candidate without originalProblem cannot
        // be self-pass tested via direct execution. Return passRate=0 so the
        // upstream gate declines it, matching the conservative VV.15 §9.5 policy.
        const evidence: CandidateGeneralizationEvidence = {
          scope: 'alpha-invariance-only',
          birthCorrect: null,
          alphaInvariance: { passed: 0, total: 0, rate: 0 },
          structuralTransfer: null,
          negativeSpecificity: { passed: 0, total: 0, rate: null },
          distractorRobustness: null,
          premiseOrderRobustness: null,
          representationTransfer: null,
          verification: this.verificationService ? 'exact' : 'structural-only',
        };
        candidate.generalizationEvidence = evidence;
        return { passRate: 0, passed: 0, total: 0, ...evidence };
      }
      return this.testProgramExprCandidate(candidate, originalProblem, testSuite);
    }

    // Non-ProgramExpr path: unchanged from pre-VV.16 behavior.
    // Convert candidate to technique temporarily.
    // PATH B FIX: Copy program and programString so generalization tests
    // execute the actual enumerated program, not the hardcoded executors.
    const tempTechnique: TechniqueTemplate = {
      id: `temp_${candidate.ruleId}`,
      name: candidate.name,
      domain: 'test',
      version: 1,
      transformationType: candidate.transformation.type as TransformationType,
      inputPatterns: candidate.inputPatterns,
      outputPattern: candidate.outputPattern,
      transform: {
        type: candidate.transformation.type as TransformationType,
        recipe: candidate.transformation.recipe
      },
      // PATH B: Copy program from candidate if it exists
      program: candidate.transformation.program,
      programString: candidate.transformation.programString,
      discoveredAt: Date.now(),
      originProblemId: 'test',
      derivedFrom: []
    };

    const allTechniques = [...existingTechniques, tempTechnique];
    let passed = 0;

    for (const problem of testSuite) {
      const result = this.engine.attempt(problem.premises, problem.conclusion, allTechniques);
      this.costSink?.enumerationStep(result.combinationsAttempted ?? 0);   // §1.4 observation (no engine effect)
      if (result.success) {
        passed++;
      }
    }

    const rate = testSuite.length > 0 ? passed / testSuite.length : 0;
    const evidence: CandidateGeneralizationEvidence = {
      scope: 'alpha-invariance-only',
      birthCorrect: candidate.verified ? true : null,
      alphaInvariance: { passed, total: testSuite.length, rate },
      structuralTransfer: null,
      negativeSpecificity: { passed: 0, total: 0, rate: null },
      distractorRobustness: null,
      premiseOrderRobustness: null,
      representationTransfer: null,
      verification: 'structural-only',
    };
    candidate.generalizationEvidence = evidence;
    return {
      passRate: rate,
      passed,
      total: testSuite.length,
      ...evidence,
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // VV.16: ProgramExpr-aware generalization test
  //
  // Direct ProgramInterpreter execution bypasses the engine-chain enumeration
  // layer's `findMatchingInputs` N≥4 silent-return-empty scope-bound, which
  // masked Path-B's depth-≥4 ProgramExpr candidates at the generalization gate
  // (see PROGRAMEXPR_GENERALIZATION_GATE_AUDIT.md §3, VV.15 directive).
  //
  // Class A correctness alignment — uses only existing primitives
  // (`ProgramInterpreter.execute`, `formulasStructurallyEqual`,
  // `VerificationService.verifyDerivation`, the existing `generateTestSuite`).
  // Class B mechanisms explicitly excluded — see
  // regression_programexpr_generalization_gate.test.ts §9 for the doctrine grep.
  // Generic on candidate-type dispatch (`candidate.transformation.program`).
  //
  // Soundness preserved by:
  //   - structural equality check on every produced output (program-output ≡ goal)
  //   - Z3 verification on every alpha-variant pass (premises ⊨ output)
  //   - Z3 verification on every invalid-control rejection (premises ⊭ output)
  // ═══════════════════════════════════════════════════════════════════════════
  private async testProgramExprCandidate(
    candidate: CandidateRule,
    originalProblem: DiscoveryProblem,
    testSuite: DiscoveryProblem[]
  ): Promise<GeneralizationTestResult> {
    const program = candidate.transformation.program!;

    // (1) Self-pass: program already known to solve originalProblem at the
    // upstream STRUCTURAL_SYNTHESIS success branch (where it was Z3-verified).
    // Defensively re-execute and check structural equality. The candidate's
    // `verified=true` flag carries the upstream Z3 attestation; we don't
    // re-verify the original problem here (would be redundant work).
    const selfOutput = this.interpreter.execute(program, originalProblem.premises);
    const selfPass =
      selfOutput !== null &&
      formulasStructurallyEqual(selfOutput, originalProblem.conclusion) &&
      candidate.verified === true;
    let alphaPassed = 0;

    // (2) Alpha-variant pass: execute the program directly on each variant's
    // premises (positional). The `generateTestSuite` output (post-QA-069) is
    // alpha-renamed shape-preserving copies of the original problem. If the
    // candidate truly generalizes, direct execution on the variant's premises
    // should yield an output structurally equal to the variant's conclusion,
    // and Z3 should accept the derivation.
    for (const variant of testSuite) {
      const out = this.interpreter.execute(program, variant.premises);
      if (out === null) continue;
      if (!formulasStructurallyEqual(out, variant.conclusion)) continue;
      if (this.verificationService) {
        const verifyResult = await this.verificationService.verifyDerivation({
          premises: variant.premises,
          conclusion: out
        });
        if (!verifyResult.valid) continue;
      }
      alphaPassed++;
    }

    // (3) Negative-specificity candidates: construct minimal perturbations of
    // the original problem. Two canonical perturbations:
    //   (a) DROP one premise (program may return null on INPUT_REF[i] OOB, or
    //       a partial form that does not structurally equal the conclusion)
    //   (b) REPLACE one premise with a fresh atom disjoint from the original
    //       atom set (program output contains the fresh atom, which cannot
    //       structurally equal the original conclusion)
    // A perturbation is admitted to the denominator only if an exact decider
    // first proves the perturbed sequent invalid. This is load-bearing:
    // dropping one premise can leave another premise that independently
    // entails a disjunctive goal. Pure shape is not negative evidence.
    const invalidControls = this.buildInvalidControls(originalProblem);
    let negativePassed = 0;
    let negativeTotal = 0;
    for (const control of invalidControls) {
      // A generated negative earns evidential weight only when an exact
      // decider establishes that the perturbed sequent really is invalid.
      if (!this.verificationService) continue;
      const expected = await this.verificationService.verifyDerivation({
        premises: control.premises,
        conclusion: control.conclusion,
      });
      if (!isExactRefutation(expected)) continue;
      negativeTotal++;

      const out = this.interpreter.execute(program, control.premises);
      // Correctly didn't produce ANYTHING.
      if (out === null) { negativePassed++; continue; }
      // Correctly didn't produce the GOAL.
      if (!formulasStructurallyEqual(out, control.conclusion)) { negativePassed++; continue; }
      // Produced something that LOOKS like the goal — Z3 must veto.
      const verifyResult = await this.verificationService.verifyDerivation({
        premises: control.premises,
        conclusion: out
      });
      if (isExactRefutation(verifyResult)) {
        negativePassed++;
      }
    }

    // The promotion scalar is ALPHA INVARIANCE ONLY. Birth correctness and
    // negative specificity are reported separately and cannot inflate it.
    const alphaTotal = testSuite.length;
    const alphaRate = alphaTotal > 0 ? alphaPassed / alphaTotal : 0;
    const evidence: CandidateGeneralizationEvidence = {
      scope: 'alpha-invariance-only',
      birthCorrect: selfPass,
      alphaInvariance: { passed: alphaPassed, total: alphaTotal, rate: alphaRate },
      structuralTransfer: null,
      negativeSpecificity: {
        passed: negativePassed,
        total: negativeTotal,
        rate: negativeTotal > 0 ? negativePassed / negativeTotal : null,
      },
      distractorRobustness: null,
      premiseOrderRobustness: null,
      representationTransfer: null,
      verification: this.verificationService ? 'exact' : 'structural-only',
    };
    candidate.generalizationEvidence = evidence;
    return {
      passRate: alphaRate,
      passed: alphaPassed,
      total: alphaTotal,
      ...evidence,
    };
  }

  /**
   * Build proposed negative-specificity perturbations. The caller must
   * independently adjudicate their semantic invalidity before scoring them.
   *
   * Two perturbations:
   *   (a) drop-one-premise: remove premise[0]. Yields under-determined system;
   *       a candidate program referencing INPUT_REF[k] for k ≥ premises.length-1
   *       returns null (out-of-bounds) or a malformed string.
   *   (b) replace-one-premise: replace premise[0] with a fresh atom disjoint
   *       from the original atom set. Yields a wrong-atom system; the program's
   *       output will contain the fresh atom and cannot structurally equal the
   *       original conclusion (which uses original atoms).
   *
   * Both controls preserve the original conclusion as the target. A correct
   * candidate must NOT derive that conclusion from the perturbed premises.
   */
  private buildInvalidControls(originalProblem: DiscoveryProblem): DiscoveryProblem[] {
    const controls: DiscoveryProblem[] = [];
    if (originalProblem.premises.length === 0) return controls;

    // (a) drop-one-premise
    controls.push({
      id: `__invctl_drop_${originalProblem.id}`,
      premises: originalProblem.premises.slice(1),
      conclusion: originalProblem.conclusion,
      level: originalProblem.level
    });

    // (b) replace-one-premise with a fresh atom disjoint from the original
    // atom set. Whole-atom regex collects original atoms; pick a single-letter
    // fresh atom from the disjoint pool.
    const atomRegex = /[A-Z][A-Za-z0-9_]*/g;
    const seenAtoms = new Set<string>();
    const collectAtoms = (s: string): void => {
      let m: RegExpExecArray | null;
      while ((m = atomRegex.exec(s)) !== null) {
        seenAtoms.add(m[0]);
      }
      atomRegex.lastIndex = 0;
    };
    for (const p of originalProblem.premises) collectAtoms(p);
    collectAtoms(originalProblem.conclusion);

    const pool = ['Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
                  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J',
                  'K', 'L', 'M', 'N', 'O', 'P'];
    const fresh = pool.find(a => !seenAtoms.has(a));
    if (fresh !== undefined) {
      const replaced = [fresh, ...originalProblem.premises.slice(1)];
      controls.push({
        id: `__invctl_replace_${originalProblem.id}`,
        premises: replaced,
        conclusion: originalProblem.conclusion,
        level: originalProblem.level
      });
    }
    // If the original problem uses ALL 26 atoms, skip (b). (a) alone still
    // provides one invalid control.

    return controls;
  }

  /**
   * Generate test problems similar to the original problem.
   *
   * QA-069 fix (2026-04-30): the prior implementation hardcoded
   * `replace(/P/g, …).replace(/Q/g, …).replace(/R/g, …)`. For curriculum
   * problems whose original atoms are NOT P/Q/R (e.g. A, B, C, X, Y, Z),
   * the regex found nothing to replace and all `count` generated "variants"
   * were byte-identical to the original problem — making Gate 2
   * (generalization, ≥0.7 threshold) pass trivially for ~50% of the
   * curriculum.
   *
   * The corrected implementation:
   *   1. Extracts the actual atoms from the original problem (whole-atom
   *      regex).
   *   2. Picks a per-iteration substitution that maps each original atom
   *      to a fresh atom DISJOINT from the original atom set, so every
   *      generated variant has fresh names that the technique must
   *      generalize across.
   *   3. Substitutes via whole-atom replace (longest-first to handle
   *      multi-char atoms like A12) so partial matches inside larger atoms
   *      cannot collide.
   *
   * Class A: pure measurement-correctness fix on the test-infrastructure
   * path. No change to ECN's reasoning, candidate generation, verification
   * or promotion logic. Only changes WHICH atoms appear in the generated
   * test suite.
   */
  generateTestSuite(
    originalProblem: DiscoveryProblem,
    gapSpec: GapSpec,
    count: number
  ): DiscoveryProblem[] {
    const suite: DiscoveryProblem[] = [];

    // Extract the actual atoms in the original problem (in first-seen order).
    // Whole-atom regex matches uppercase-prefixed identifiers like A, B12.
    const atomRegex = /[A-Z][A-Za-z0-9_]*/g;
    const seenAtoms = new Set<string>();
    const originalAtoms: string[] = [];
    const collectAtoms = (s: string): void => {
      let m: RegExpExecArray | null;
      while ((m = atomRegex.exec(s)) !== null) {
        if (!seenAtoms.has(m[0])) {
          seenAtoms.add(m[0]);
          originalAtoms.push(m[0]);
        }
      }
      atomRegex.lastIndex = 0; // reset between calls (regex has /g flag)
    };
    for (const p of originalProblem.premises) collectAtoms(p);
    collectAtoms(originalProblem.conclusion);

    // Build the rename target pool from single-letter atoms NOT used in the
    // original problem. With at most 8 typical original atoms, we have at
    // least 18 disjoint single-letter targets to draw from.
    const candidatePool = ['A','B','C','D','E','F','G','H','I','J','K','L','M',
                           'N','O','P','Q','R','S','T','U','V','W','X','Y','Z'];
    const availableTargets = candidatePool.filter(v => !seenAtoms.has(v));

    // Defensive fallback: if for some reason the original problem uses ALL
    // 26 single-letter atoms (extremely unlikely), fall back to numbered
    // variants to keep the substitution one-to-one.
    if (availableTargets.length < originalAtoms.length) {
      for (let k = 0; availableTargets.length < originalAtoms.length; k++) {
        availableTargets.push(`Z${k}`);
      }
    }

    // Whole-atom replace helper: longest-first key sort + placeholder pass to
    // avoid double-substitution (prevents the "A → B then B → C" cascade).
    const renameWithSubst = (s: string, subst: Map<string, string>): string => {
      const sortedKeys = Array.from(subst.keys()).sort((a, b) => b.length - a.length);
      const placeholders = new Map<string, string>();
      sortedKeys.forEach((k, idx) => placeholders.set(k, `\x01ph${idx}\x02`));
      let r = s;
      for (const k of sortedKeys) {
        r = r.replace(new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'),
                      placeholders.get(k)!);
      }
      for (const k of sortedKeys) {
        r = r.split(placeholders.get(k)!).join(subst.get(k)!);
      }
      return r;
    };

    for (let i = 0; i < count; i++) {
      // Per-iteration substitution: rotate the start position through
      // availableTargets so different iterations get different substitutions.
      // The mapping is one-to-one within an iteration (each originalAtoms[j]
      // gets a distinct target).
      const start = (i * originalAtoms.length) % availableTargets.length;
      const subst = new Map<string, string>();
      for (let j = 0; j < originalAtoms.length; j++) {
        subst.set(originalAtoms[j], availableTargets[(start + j) % availableTargets.length]);
      }

      const newPremises = originalProblem.premises.map(p => renameWithSubst(p, subst));
      const newConclusion = renameWithSubst(originalProblem.conclusion, subst);

      suite.push({
        id: `gen_${originalProblem.id}_${i}`,
        premises: newPremises,
        conclusion: newConclusion,
        level: originalProblem.level
      });
    }

    return suite;
  }
}

// =============================================================================
// DISCOVERY LOOP
// =============================================================================

export class DiscoveryLoop {
  private domainPack!: DomainPack;
  private gapAnalyzer: GapAnalyzer;
  private targetedMutator: TargetedMutator;
  private techniqueLibrary: TechniqueLibrary;
  private reasoningEngine: ReasoningEngine;
  private generalizationTester: GeneralizationTester;
  private config: DiscoveryConfig;
  /** §1.4 observation sink (design §2) — undefined unless configured; never read by any solve path. */
  private costSink?: CostCounterSink;

  // Governance Modules
  private contradictionEngine: ContradictionEngine;
  private pressureRegulator: SymbolicPressureRegulator;
  private goalGuard: GoalGuard;
  private failureMemory: FailureMemorySystem;
  private noveltyFilter: ImpactWeightedNoveltyFilter;
  private euceEngine: EUCEngine;

  // VV.24 minimal FNAZ/IWNF quarantine — generalized in VV.25 to accept
  // both Path-B (program_expr) and pattern-derived candidates per
  // IWNF.evaluate routing decisions. See `governance/candidateQuarantine.ts`
  // header for design lineage.
  private candidateQuarantine: CandidateQuarantine;

  // VV.25 Threshold Oracle — per-context threshold dispenser consulted by
  // IWNF.evaluate. See `governance/thresholdOracle.ts` for design lineage
  // (Module 4 line 226). Currently returns constants; future Class C will
  // make thresholds context-aware (per librarySize / per contradiction
  // entropy / per active goal).
  private thresholdOracle: ThresholdOracle;

  // VV.30 Module 8 — Mutation Sandbox Engine + Behavior Tracer + Delta
  // Comparator. The sandbox runs candidates in isolation (no library
  // mutation, no fact insertion, no attribution writes); the tracer
  // captures a per-run BehaviorTrace; the comparator emits the
  // structured BehavioralDelta. Measurement-only in this pass: the
  // delta is attached to IwnfDecision / QuarantineEntry / route-
  // rejection payloads as audit metadata, but no routing or threshold
  // decision branches on it.
  private sandboxRunner: SandboxRunner;
  private behaviorTracer: BehaviorTracer;
  private deltaComparator: DeltaComparator;

  // VV.33 — Active contradiction-driven steering.
  // `lastBehavioralDeltaSummary` carries the most recent ΔB summary
  // observed across FNAZ shadow runs in this loop. Surfaced as
  // `MleSelectorState.lastBehavioralDelta` + `ThresholdContext.behavioralDelta`
  // at the next steering call site. Updated by `processCandidateQuarantine`.
  // `lastRsgHint` carries the most recent RSG strategy-kind decision
  // observed across this loop's contradiction-vector emissions. Surfaced
  // as `SteeringContext.rsgHint` at the next IWNF call site. Both
  // fields are read-only with respect to logical entailment; they are
  // pure measurement state.
  private lastBehavioralDeltaSummary?: BehavioralDeltaSummary;
  private lastRsgHint?: ResolutionStrategyKind;

  // VV.28 contradiction-vector chain — Gap #10 + Gap #2 + Gap #23.
  // CWE filters/triages contradictions by salience; RSG proposes metadata-
  // only strategies. Both are consulted at every `failureMemory.routeRejection`
  // call site so the rejection log carries structured contradiction-vector
  // metadata instead of the VV.25 `contradiction_vector_stub` placeholder.
  // METADATA ONLY — neither steers solver behavior in this pass.
  private contradictionWhitelistEngine: ContradictionWhitelistEngine;
  private resolutionStrategyGenerator: ResolutionStrategyGenerator;

  // L6 instrumentation — optional per-run trace collector (set via setTracer)
  private currentTracer: TraceCollector | null = null;

  /**
   * Phase 5 (OI-ECN-069): combinations attempted during the most recent
   * runRound's primary forward-chaining attempt. Populated from
   * ReasoningEngine.attempt's combinationsAttempted return field.
   * Orthogonal to stepsUsed — measures total work, not successful derivations.
   */
  private lastAttemptCombinations: number = 0;

  // Phase 6 (OI-ECN-070) path-bias instrumentation from the most recent attempt.
  private lastPathBiasPrioritized: number = 0;
  private lastPathBiasSkipped: number = 0;
  private lastPathBiasFallback: boolean = false;

  // Phase 3-C (OI-ECN-071) expectation / prediction-failure instrumentation.
  private lastFallbackFiredAtRound: number = -1;
  private lastRoundsWithPathBiasProgress: number = 0;
  private lastTotalRounds: number = 0;
  private lastExpectationClassification: 'n/a' | 'success' | 'failure' | 'partial' = 'n/a';
  private lastExpectationLog: Array<{
    round: number;
    pathBiasWasActive: boolean;
    madeProgress: boolean;
    fallbackFiredThisRound: boolean;
  }> = [];

  // Phase 3-F (OI-ECN-072) analyticsLog from most recent attempt.
  private lastAnalyticsLog: NonNullable<AttemptResult['analyticsLog']> = [];

  // Phase 7 (OI-ECN-074) feasibility-aware selection counters.
  private lastTopKExecutable: number = 0;
  private lastTopKNonExecutable: number = 0;
  private lastSkippedExecutable: number = 0;
  private lastSkippedNonExecutable: number = 0;

  // Phase 8 (OI-ECN-076) abstraction store + instrumentation from most recent attempt.
  private abstractionStore: AbstractionStore = new AbstractionStore();
  private patternAssistEnabled: boolean = true;
  private lastPatternMatched: boolean = false;
  private lastPatternKey: string | undefined;
  private lastPatternAssistBonusCount: number = 0;

  // Phase 9 (OI-ECN-078) inter-technique budget instrumentation from most recent attempt.
  private lastRoundBudget: number = 0;
  private lastTechniquesDeferredByBudget: number = 0;
  private lastBudgetConsumedByTechnique: Array<[string, number]> = [];
  private lastBudgetLog: AttemptResult['budgetLog'] = [];

  // Layer 0 / Candidate 1 (OI-073, 2026-04-25) per-round soundness log from most recent attempt.
  private lastSoundnessLog: NonNullable<AttemptResult['soundnessLog']> = [];

  // Layer 0 follow-up — Track 2 instrumentation (2026-04-25). Captures
  // contamination signal for AbstractionStore learning: per-productive-entry
  // soundness so downstream analysis can measure how much of pattern-assist's
  // learning data comes from unsound chains. Pure observation; AbstractionStore
  // collect() behavior is unchanged. Empty if patternAssistEnabled=false or
  // attempt produced no analytics entries. `collectedTypes` reflects what
  // AbstractionStore actually received (empty when attempt.success=false
  // because collect() is gated on success).
  private lastLearningContaminationLog: {
    problemId: string;
    attemptSuccess: boolean;
    collectFired: boolean;
    productiveEntries: Array<{
      techniqueType: string;
      output: string | undefined;
      outputIsSound: boolean;
    }>;
    collectedTypes: string[];
  } = {
    problemId: '',
    attemptSuccess: false,
    collectFired: false,
    productiveEntries: [],
    collectedTypes: []
  };

  // Layer 0 follow-up — Track 2 causal-attribution probe (2026-04-25 cont.).
  // Per Monday: success ≠ causation. Pattern-assist currently learns from
  // every productive technique firing. This probe traces backward from the
  // goal fact through the analyticsLog provenance graph to identify which
  // firings were actually on the derivation chain that produced the goal,
  // versus which fired productively but were "noise" (their outputs were
  // never consumed by anything that led to the goal). Pure observation; no
  // behavior change.
  //
  // Useful asymmetries:
  //   - productive AND causal: techniques that genuinely contributed
  //   - productive AND NOT causal: noise — would still contaminate
  //     AbstractionStore even though they didn't help reach the goal
  //   - causal but unsound: something derived the goal via fictional steps
  //     (typically an OI-073 bypass chain)
  private lastCausalAnalysis: {
    problemId: string;
    goalReached: boolean;
    goalReachedSoundly: boolean;
    productiveTypes: string[];
    causalTypes: string[];
    productiveButNotCausal: string[];
    causalChainEntries: Array<{
      techniqueType: string;
      inputs: string[];
      output: string | undefined;
      outputIsSound: boolean;
    }>;
  } = {
    problemId: '',
    goalReached: false,
    goalReachedSoundly: false,
    productiveTypes: [],
    causalTypes: [],
    productiveButNotCausal: [],
    causalChainEntries: []
  };

  // Layer 1 diagnostic (OI-073, 2026-04-26) — credit-assignment granularity
  // tracking per Monday's directive. For each runRound, append a record under
  // the problem's canonical key recording specific causal entries observed
  // (technique, inputs, output) plus round metadata. Lets probes compare
  // across runs for same canonical key — does the same canonical-key get
  // solved by the same SPECIFIC entries each time, or do inputs vary while
  // types stay constant? Pure observation; no behavior change.
  private causalEntriesByKey: Map<string, Array<{
    problemId: string;
    roundIndex: number;
    canonicalKey: string;
    goalReached: boolean;
    causalEntries: Array<{
      techniqueType: string;
      inputs: string[];
      output: string | undefined;
      outputIsSound: boolean;
    }>;
  }>> = new Map();
  private roundCounter: number = 0;

  // Stage 1.1 (OI-ECN-067) — seeded RNG for decision-affecting randomness
  // (SPR throttle + EUCE exploration rescue). Replaces Math.random at hot-path sites.
  private rng: DeterministicRNG;

  // Subgoal-aware extension (2026-04-26, OI-ECN-087).
  // Tracks how deep into recursive subgoal pursuit we are. Top-level call
  // sets this 0; every nested runRound increments. Mechanism is hard-bounded
  // by `_subgoalRecursionDepthMax` — extension fires only when current depth
  // is strictly less than the cap.
  //   • Initially depth=1 (single intermediate only).
  //   • Raised to 2 (Monday directive 2026-04-26) for two-level decomposition.
  //   • Raised to 3 (Monday directive 2026-04-26 cont.) on now-consistent
  //     pipeline (verify-augment uses runRound) to attempt Q1/Q2/Q8 unlock.
  // Candidate limit (max 3 per level) prevents combinatorial explosion:
  // worst case at depth=3 is 1 + 3 + 9 + 27 = 40 sub-rounds per top-level call,
  // bounded but larger than depth=2's 13. Augmented runRounds (which run at
  // the parent's depth, not parent's depth+1) add additional cost; eventually
  // bounded by candidate-already-in-premises filter.
  // Probe-only field for observation in tests.
  private _subgoalRecursionDepth: number = 0;
  private _subgoalRecursionDepthMax: number = 3;
  // Captures last round's subgoal-extension trace: which intermediate(s) were
  // tried, whether the sub-round solved, whether resuming the parent solved.
  // Empty array if extension didn't fire. Exposed for test inspection.
  private lastSubgoalTrace: Array<{
    intermediate: string;
    technique: string;
    subRoundSolved: boolean;
    parentResumed: boolean;
  }> = [];

  // GGMV Stage 1 — positive-assumption sub-discharge (2026-05-17, VV.52).
  // Tracks how deep into recursive positive-assumption pursuit we are.
  // Independent of `_subgoalRecursionDepth` (which gates the OI-ECN-087
  // backward-chain inverse extension). Hard-bounded by
  // `_ggmvAssumptionDepthMax`. Default 4 — enough for Nishimura N6
  // (needs depth 3 in its trace) with one level of headroom.
  // Per `core/GGMV_DESIGN_AUDIT.md` §5.1 and `core/VV52_GGMV_STAGE1_IMPLEMENTATION_MAP.md` Q14.
  private _ggmvAssumptionDepth: number = 0;
  private _ggmvAssumptionDepthMax: number = 4;
  // Per-loop ContextLedger instance. Constructed in the loop's
  // constructor below. Not shared across DiscoveryLoop instances —
  // crucibles with per-cell MAL isolation also get per-cell ContextLedger
  // isolation by virtue of constructing one DiscoveryLoop per cell.
  private contextLedger: ContextLedger;
  // Last round's GGMV trace (debug / test inspection). Empty if hook
  // didn't fire.
  private lastGgmvTrace: Array<{
    contextId: string;
    assumption: string;
    conclusion: string;
    innerSolved: boolean;
    verifierAccepted: boolean;
  }> = [];

  // VV.59 — FOL universal-instantiation hook trace (debug / test inspection).
  // Empty if hook didn't fire. Reset at the outermost recursion entry.
  // Tracks ONE record per (∀-premise, witness) pair attempted in the
  // most recent top-level runRound.
  private lastFolInstantiationTrace: Array<{
    contextId: string;
    sourcePremise: string;
    boundVariable: string;
    witness: string;
    instantiatedFormula: string;
    innerSolved: boolean;
    verifierAccepted: boolean;
  }> = [];

  // Reentrancy guard for the FOL universal-instantiation hook. Mirror
  // of `_ggmvAssumptionDepth`. Hard cap prevents pathological inputs
  // from triggering deep recursion via instantiation → augmented
  // runRound → instantiation chains. Default 2 (one outer + one
  // inner level — Stage 1 cells need 1).
  private _folInstantiationDepth: number = 0;
  private _folInstantiationDepthMax: number = 2;

  // Legacy VV.91 technique-only seam: when true, the FOL
  // universal-instantiation hook's AUGMENTATION path is disabled. A cell can
  // then close only if an already-active INSTANTIATE_UNIVERSAL library entry
  // was supplied through some independently governed path. The current generic
  // promotion authority cannot admit FORALL fragments, so an ordinary run
  // cannot create such an entry. Default false; diagnostic use only.
  private _folInstantiationTechniqueOnlyMode: boolean = false;

  /** VV.91 Chunk 3: enable/disable FOL-instantiation technique-only mode (AS-1 proof). */
  setFolInstantiationTechniqueOnlyMode(enabled: boolean): void {
    this._folInstantiationTechniqueOnlyMode = enabled;
  }

  // Legacy reductio technique-only seam: when true, the birth-problem
  // reductio path is disabled. A reductio goal can then close only if an
  // already-active DISCHARGE_REDUCTIO entry was supplied through an
  // independently governed path. The current generic promotion authority
  // refuses premise-free discharge fragments, so an ordinary run cannot
  // create that entry. Default false; diagnostic use only.
  private _reductioTechniqueOnlyMode: boolean = false;

  /** G3b Wheel 2: enable/disable REDUCTIO technique-only mode (AS-1 proof). */
  setReductioTechniqueOnlyMode(enabled: boolean): void {
    this._reductioTechniqueOnlyMode = enabled;
  }

  // Legacy implication-introduction technique-only seam: when true, the
  // reductio path is disabled and GGMV fires only for an already-active
  // DISCHARGE_IMPLICATION entry. The current generic promotion authority
  // refuses premise-free discharge fragments, so an ordinary run cannot
  // create that entry. Default false; diagnostic use only.
  private _implicationIntroTechniqueOnlyMode: boolean = false;

  /** G3b Wheel 3: enable/disable implication-introduction technique-only mode (AS-1 proof). */
  setImplicationIntroTechniqueOnlyMode(enabled: boolean): void {
    this._implicationIntroTechniqueOnlyMode = enabled;
  }

  // DEFAULT-ON reductio birth solver (2026-06-13, OI-ECN-111): proposes a
  // DISCHARGE_REDUCTIO proof-program, forms the negated assumption, searches
  // for contradiction with the general saturation substrate, and Z3-checks the
  // outer theorem. The old bespoke dispatch was removed. This can establish a
  // birth-problem solve, but the current generic promotion authority refuses
  // the premise-free discharge fragment; it does not currently create a
  // reusable library technique. `runBoundedReductio` remains as execution
  // substrate for scoped probes or independently supplied active entries.
  private _emergentDischargeMode: boolean = true;
  private _emergentDischargeDepth: number = 0;

  /** Emergent-discharge spike: enable synthesized (vs hand-coded) reductio first-discovery. */
  setEmergentDischargeMode(enabled: boolean): void {
    this._emergentDischargeMode = enabled;
  }

  // Test/diagnostic seam: disable the GGMV implication-introduction hook to
  // measure whether emergent reductio alone subsumes the implication-intro frontier.
  private _ggmvHookEnabled: boolean = true;
  setGgmvHookEnabled(enabled: boolean): void {
    this._ggmvHookEnabled = enabled;
  }

  /** G3b Wheel 3: does the library carry a promoted DISCHARGE_IMPLICATION technique? */
  private libraryHasImplicationIntroTechnique(): boolean {
    return this.techniqueLibrary.getActiveTechniques()
      .some(t => t.program && t.program.op === 'DISCHARGE_IMPLICATION');
  }

  /** W6b: does the library carry a promoted DISCHARGE_REDUCTIO technique? */
  private libraryHasReductioTechnique(): boolean {
    return this.techniqueLibrary.getActiveTechniques()
      .some(t => t.program && t.program.op === 'DISCHARGE_REDUCTIO');
  }

  /**
   * W6b library-first reuse (REDUCTIO). When the library already carries a
   * learned DISCHARGE_REDUCTIO technique, apply it (Z3-gated) BEFORE the
   * always-on reductio scaffold re-discovers it. The bounded reductio search is
   * substrate (the discovery faculty); what's learned is the recognition that
   * "this shape closes by reductio" — so reuse skips re-discovery + re-promotion
   * and attributes the solve to the library technique. Returns a solved result
   * or null (fall through to the scaffold). Self-guards on technique presence,
   * so it is a no-op on a fresh/empty library (byte-identical first-discovery path).
   */
  private async attemptReductioReuse(
    problem: DiscoveryProblem,
    techniques: TechniqueTemplate[],
    gapSpec: GapSpec | undefined,
    candidatesGenerated: number,
    candidatesVerified: number,
    combinationsAttempted: number | undefined,
    firstGoalReachAt: number | undefined,
  ): Promise<DiscoveryRoundResult | null> {
    const reductioTech = this.techniqueLibrary.getActiveTechniques()
      .find(t => t.program && t.program.op === 'DISCHARGE_REDUCTIO');
    if (!reductioTech || !reductioTech.program) return null;
    const ctx = this.makeReductioProofContext(problem, techniques);
    const interp = new ProgramInterpreter();
    let output: string | null = null;
    try { output = interp.execute(reductioTech.program, [], undefined, ctx); } catch { output = null; }
    if (output === null) return null;
    let ok = false;
    try { ok = (await this.domainPack.verifier.verify(problem.premises, output)).ok; } catch { ok = false; }
    if (!ok) return null;
    if (this.config.verbose) {
      console.log(`  ✓ [REDUCTIO-Reuse/W6b] solved ${problem.conclusion} via learned technique ${reductioTech.id} (library-first; scaffold not fired)`);
    }
    return {
      problemId: problem.id,
      solved: true,
      newTechniquePromoted: false,
      techniqueId: reductioTech.id,
      gapSpec,
      candidatesGenerated,
      candidatesVerified,
      combinationsAttempted,
      firstGoalReachAt,
    };
  }

  /**
   * EMERGENT-DISCHARGE first-discovery (spike, 2026-06-13). The genuinely
   * emergent counterpart to the hand-coded extended-REDUCTIO scaffold:
   *
   *  1. SYNTHESIZE the candidate move — a DISCHARGE_REDUCTIO proof-program
   *     (Wheel-1 op). Assumption-discharge is substrate (an op), proposed here
   *     as the move to try when the fact-transformer pipeline stalls on goal G.
   *  2. Form the assumption with the NEGATE substrate op (negate G) — NOT a
   *     hand-coded negation-compound decomposition.
   *  3. Find the SUB-PROOF by general SUBSTRATE refutation search
   *     (`saturateForContradiction`): bounded ⊥-saturation over premises ∪ {¬G}
   *     that composes the LEARNED techniques (INVERSION/MT, DETACHMENT, …) with
   *     structural decomposition (`decomposeNegationCompound`) and the CONTRADICT
   *     primitive. The search is goal-agnostic and contains NO reductio-specific
   *     or theorem-specific strategy.
   *  4. Z3-gate the OUTER theorem `premises ⊢ G`, then submit the proposed
   *     DISCHARGE_REDUCTIO proof-program to the generic promotion boundary.
   *     That boundary currently refuses premise-free proof fragments because
   *     it has no fragment-specific transform authority. The theorem can be
   *     solved here, but no reusable reductio technique is promoted yet.
   *
   * Reach: the full reductio frontier whose refutation composes from the learned
   * techniques + decomposition substrate — including Peirce `⊢((P→Q)→P)→P` (assume
   * ¬(((P→Q)→P)→P) → decompose → (P→Q)→P, ¬P → INVERSION/MT → ¬(P→Q) → decompose →
   * P → CONTRADICT ⊥) and LEM, as well as the non-contradiction class. The MOVE
   * (assume-discharge) is synthesized for the birth problem; the ⊥-search that
   * finds the sub-proof is substrate (proof search, like Z3). Reusable learning
   * remains blocked until a reductio-specific admission authority exists.
   * Returns a solved result (normally without promotion) or null.
   */
  private async attemptEmergentDischargeReductio(
    problem: DiscoveryProblem,
    techniques: TechniqueTemplate[],
    gapSpec: GapSpec | undefined,
    candidatesGenerated: number,
    candidatesVerified: number,
  ): Promise<DiscoveryRoundResult | null> {
    if (this._emergentDischargeDepth >= 1) return null; // no recursion into self
    const goal = problem.conclusion;
    const assumption = this.negateForReductioFormula(goal); // NEGATE substrate op
    if (problem.premises.includes(assumption)) return null;

    // SUB-PROOF via general SUBSTRATE refutation search — derive ⊥ from
    // premises ∪ {¬G} by bounded ⊥-saturation composing the learned techniques
    // + decomposition substrate. No bespoke reductio strategy, no runRound
    // recursion. Depth-guarded for symmetry with the recursion guard above.
    let subSolved = false;
    this._emergentDischargeDepth++;
    try {
      subSolved = this.saturateForContradiction(
        [...problem.premises, assumption], techniques, 3,
      );
    } catch {
      subSolved = false;
    } finally {
      this._emergentDischargeDepth--;
    }
    if (!subSolved) return null;

    // Z3 soundness gate on the OUTER theorem (premises ⊢ G).
    let verified = false;
    try { verified = (await this.domainPack.verifier.verify(problem.premises, goal)).ok; } catch { verified = false; }
    if (!verified) return null;

    // Attempt admission of the discovered DISCHARGE_REDUCTIO proof-program.
    // The generic transform authority deliberately refuses this premise-free
    // proof fragment until a reductio-specific authority is implemented.
    let promotedNew = false;
    let techId: string | undefined;
    try {
      const pr = await this.tryPromoteReductio(problem, techniques);
      if (pr.promoted) { promotedNew = pr.newlyPromoted; techId = pr.techniqueId; }
    } catch { /* closure preserved regardless */ }

    if (this.config.verbose) {
      console.log(`  ✓ [EMERGENT-DISCHARGE] synthesized DISCHARGE_REDUCTIO for ⊢ ${goal}; sub-derivation closed on the GENERAL loop (no hand-coded decomposition); Z3-verified${promotedNew ? `; promoted ${techId}` : ''}`);
    }
    return {
      problemId: problem.id,
      solved: true,
      newTechniquePromoted: promotedNew,
      techniqueId: techId,
      gapSpec,
      candidatesGenerated,
      candidatesVerified,
      combinationsAttempted: undefined,
      firstGoalReachAt: undefined,
    };
  }

  constructor(
    domain: string,
    config?: Partial<DiscoveryConfig>,
    domainPack?: DomainPack
  ) {
    this.config = {
      maxCandidatesPerGap: 5,
      generalizationTestCount: 20,
      maxDerivationSteps: 100,
      minGeneralizationScore: 0.7,
      verbose: true,
      ...config
    };

    // Stage 1.1: seeded RNG for decision-affecting randomness. If no seed is
    // given, DeterministicRNG defaults to Date.now() (non-reproducible) —
    // callers that need reproducibility should pass config.seed explicitly.
    this.rng = new DeterministicRNG(this.config.seed ?? Date.now());

    // Phase 1a (OI-ECN-083): the discovery substrate is supplied by a DomainPack.
    // Default = the classical-logic pack, which constructs the SAME GapAnalyzer /
    // TargetedMutator the loop used to build inline — byte-identical classical behavior.
    this.domainPack = domainPack ?? makeClassicalDomainPack({
      enumOnly: this.config.enumOnly,
      verbose: this.config.verbose,
      relationAgnosticSynthesis: this.config.relationAgnosticSynthesis,
      primitivePowerProfile: this.config.primitivePowerProfile,
    });
    // §1.4 cost-counter exposure (non-math0 cost-authorities design §2): the
    // sink feeds the loop's candidate-ENUMERATION sites below. Judge calls are
    // counted ONCE at the true chokepoint — VerificationService.verifyDerivation
    // (every domainPack.verifier.verify here routes through verifyOutcome →
    // defaultVerifier.verifyDerivation, as do the mutator's candidate checks
    // and the generalization tester) — via the ambient sink the paired runner
    // binds for the arm. Counting judge calls here TOO would double-count.
    this.costSink = this.config.costCounterSink;
    this.gapAnalyzer = this.domainPack.gapAnalyzer;
    // VV.52 (Stage 1 GGMV) — per-instance ContextLedger; bounds use ledger defaults
    // (MAX_ASSUMPTION_DEPTH=4, MAX_ACTIVE_CONTEXTS=32). See `core/ggmv/contextLedger.ts`.
    this.contextLedger = new ContextLedger({
      maxAssumptionDepth: this._ggmvAssumptionDepthMax,
    });
    this.targetedMutator = this.domainPack.mutator;
    this.techniqueLibrary = new TechniqueLibrary(domain, {
      minGeneralizationScore: this.config.minGeneralizationScore
    });
    this.reasoningEngine = new ReasoningEngine(
      this.config.maxDerivationSteps,
      this.config.searchEfficiency !== false,  // default true
      this.config.pathBiasK ?? 0,  // default 0 = disabled
      this.config.feasibilityAware !== false,  // Phase 7, default true
      this.config.interTechniqueBudget ?? 0,  // Phase 9, default 0 = disabled
      {
        // Phase 10.5 TEST-ONLY probes — all default false
        disableFreshFilter: this.config._p105_disableFreshFilter === true,
        stickyFresh: this.config._p105_stickyFresh === true
      },
      // Layer 0 follow-up — Track 2 multi-solution probe (2026-04-25)
      this.config.multiSolutionExtraStepBudget,
      // Layer 0 follow-up — Track 2 selection-lock probes (2026-04-25 cont.)
      {
        shuffleCombinationsSeed: this.config.shuffleCombinationsSeed,
        patternAssistBonus: this.config.patternAssistBonus,
        shuffleTechniqueOrderSeed: this.config.shuffleTechniqueOrderSeed,
        crossTechniqueCompetitionMode: this.config.crossTechniqueCompetitionMode
      }
    );
    this.patternAssistEnabled = this.config.patternAssist !== false;  // Phase 8, default true
    this.generalizationTester = new GeneralizationTester(
      this.reasoningEngine,
      this.techniqueLibrary.getVerificationService(),
      this.costSink   // §1.4 observation only; undefined = tester byte-identical
    );

    // Initialize Governance Modules
    this.contradictionEngine = new ContradictionEngine();
    this.pressureRegulator = new SymbolicPressureRegulator(this.contradictionEngine);
    this.goalGuard = new GoalGuard(this.pressureRegulator);
    this.failureMemory = new FailureMemorySystem();
    this.noveltyFilter = new ImpactWeightedNoveltyFilter();
    this.euceEngine = new EUCEngine({}, () => this.rng.next());
    this.candidateQuarantine = new CandidateQuarantine();
    this.thresholdOracle = new ThresholdOracle();
    this.contradictionWhitelistEngine = new ContradictionWhitelistEngine();
    this.resolutionStrategyGenerator = new ResolutionStrategyGenerator();
    // VV.30 — Module 8 sandbox subcomponents.
    this.sandboxRunner = new SandboxRunner();
    this.behaviorTracer = new BehaviorTracer();
    this.deltaComparator = new DeltaComparator();

    // Register default goal
    this.goalGuard.registerGoal({
      id: 'system_integrity',
      description: 'Maintain logical consistency',
      isImmutable: true,
      entropyThresholdForMutation: 0.8 // Only unlock if chaos is extreme
    });

    // Register domain-specific discovery goals (oracle-safe — no rule labels)
    this.goalGuard.registerDiscoveryGoal({
      id: 'basic_inference',
      description: 'Discover basic single-step inference techniques',
      levels: [0, 1, 2],
      minTechniquesRequired: 2,
      minGeneralizationScore: 0.7,
    });
    this.goalGuard.registerDiscoveryGoal({
      id: 'chained_inference',
      description: 'Discover multi-premise chaining techniques',
      levels: [3, 4],
      minTechniquesRequired: 3,
      minGeneralizationScore: 0.8,
    });
  }

  /**
   * L6 instrumentation — set the trace collector for the next runRound call.
   * Pass null to clear. Tracer is scoped per-problem; caller is responsible
   * for swapping between problems.
   */
  public setTracer(tracer: TraceCollector | null): void {
    this.currentTracer = tracer;
  }

  /**
   * Phase 5 (OI-ECN-069): returns the number of (technique, input-tuple)
   * combinations evaluated during the most recent runRound's forward-chain
   * attempt. Always populated after runRound, regardless of searchEfficiency
   * mode. Primary efficiency signal for Phase 5 measurements.
   */
  public getLastAttemptCombinations(): number {
    return this.lastAttemptCombinations;
  }

  /**
   * Phase 6 (OI-ECN-070): path-bias instrumentation from the most recent
   * runRound's forward-chain attempt. Populated regardless of whether
   * pathBiasK is set; all three counters are zero when pathBias is disabled.
   */
  public getLastPathBiasStats(): { prioritized: number; skipped: number; fallbackTriggered: boolean } {
    return {
      prioritized: this.lastPathBiasPrioritized,
      skipped: this.lastPathBiasSkipped,
      fallbackTriggered: this.lastPathBiasFallback
    };
  }

  /**
   * Phase 3-C (OI-ECN-071): expectation / prediction-failure classification
   * for the most recent runRound's forward-chain attempt. Observational.
   *
   *   classification:
   *     'n/a'     — pathBias was disabled
   *     'success' — pathBias ran every round, no fallback
   *     'failure' — fallback fired at round 0 (pathBias never productive)
   *     'partial' — fallback fired at round ≥1 (productive some rounds)
   *
   *   fallbackFiredAtRound: -1 if never, else the round index
   *   roundsWithPathBiasProgress: how many rounds pathBias delivered new facts
   *   totalRounds: how many rounds the attempt ran in total
   *   log: per-round entries (capped at 10) with fine-grained data
   */
  public getLastExpectationStats(): {
    classification: 'n/a' | 'success' | 'failure' | 'partial';
    fallbackFiredAtRound: number;
    roundsWithPathBiasProgress: number;
    totalRounds: number;
    log: Array<{ round: number; pathBiasWasActive: boolean; madeProgress: boolean; fallbackFiredThisRound: boolean }>;
  } {
    return {
      classification: this.lastExpectationClassification,
      fallbackFiredAtRound: this.lastFallbackFiredAtRound,
      roundsWithPathBiasProgress: this.lastRoundsWithPathBiasProgress,
      totalRounds: this.lastTotalRounds,
      log: this.lastExpectationLog
    };
  }

  /**
   * Phase 3-F (OI-ECN-072): fine-grained analyticsLog from the most recent
   * runRound's forward-chain attempt. Each entry is a (round, technique,
   * inputs, score, outcome) tuple. Outcomes:
   *   'prioritized-productive' — passed top-K AND produced new fact
   *   'prioritized-unproductive' — passed top-K, no new fact
   *   'skipped' — pruned by top-K (not executed)
   *   'exhaustive-productive' — pathBias off, produced new fact
   *   'exhaustive-unproductive' — pathBias off, no new fact
   * Capped at 500 entries per attempt. Used for partial-failure analysis.
   */
  public getLastAnalyticsLog(): NonNullable<AttemptResult['analyticsLog']> {
    return this.lastAnalyticsLog;
  }

  /**
   * Layer 0 / Candidate 1 (OI-073, 2026-04-25): per-round soundness log
   * from the most recent runRound's forward-chain attempt. Each entry
   * captures totalFacts, soundFacts, and soundDelta for that round.
   * Sound delta = 0 indicates impasse perceived under Candidate 1 progress
   * semantics (a round produced no new sound facts), which causes the
   * upstream loop to fall through to fallback / stuck → gap analysis →
   * discovery. Used by validation scripts to verify masking neutralization.
   */
  public getLastSoundnessLog(): NonNullable<AttemptResult['soundnessLog']> {
    return this.lastSoundnessLog;
  }

  /**
   * Layer 0 follow-up — Track 2 instrumentation (2026-04-25). Returns the
   * learning-contamination log captured during the most recent runRound.
   * Each entry records whether a productive analytics entry's output was
   * sound or not — alongside whether AbstractionStore.collect() actually
   * fired (gated on attempt.success). Used by validation scripts to measure
   * how much pattern-assist learning data comes from unsound chains.
   */
  public getLastLearningContaminationLog() {
    return this.lastLearningContaminationLog;
  }

  /**
   * Layer 0 follow-up — Track 2 causal-attribution probe (2026-04-25).
   * Returns the causal-chain analysis from the most recent runRound. Reports
   * which techniques were on the actual derivation chain that produced the
   * goal (causal) versus which fired productively without contributing
   * (non-causal noise). Used by validation scripts to measure causal vs
   * spurious learning signal — i.e., how much of pattern-assist's potential
   * input is actually evidence of "what caused success" rather than "what
   * happened to also fire."
   */
  public getLastCausalAnalysis() {
    return this.lastCausalAnalysis;
  }

  /**
   * Layer 1 diagnostic (OI-073, 2026-04-26) — credit-assignment granularity
   * getter. Returns a snapshot Map: canonical-key → array of per-round
   * causal records. Each record holds the specific causal entries observed
   * for that round (technique type, raw input atoms, output, soundness),
   * plus problem id and round index. Lets probes compare across runs of
   * alpha-equivalent problems whether the SAME canonical key gets solved
   * by the SAME specific causal entries (input atoms vary by alpha-renaming
   * but technique type + structural shape should be stable). Pure observation;
   * no behavior change.
   *
   * Returned map is a fresh shallow copy; inner arrays/records share
   * references (don't mutate them).
   */
  public getCausalEntriesByKey(): Map<string, Array<{
    problemId: string;
    roundIndex: number;
    canonicalKey: string;
    goalReached: boolean;
    causalEntries: Array<{
      techniqueType: string;
      inputs: string[];
      output: string | undefined;
      outputIsSound: boolean;
    }>;
  }>> {
    return new Map(this.causalEntriesByKey);
  }

  /**
   * Layer 0 follow-up — Track 2 instrumentation (2026-04-25). Returns a
   * read-only snapshot of the AbstractionStore's stored patterns. Each entry
   * is `{key, productiveTechniqueTypes (as array), problemsSolved, firstSeenAt,
   * lastMatchedAt}`. Used by cross-run validation to inspect what was learned
   * across a sequence of problems.
   */
  public getAbstractionStoreSnapshot() {
    return this.abstractionStore.all().map(p => ({
      key: p.key,
      productiveTechniqueTypes: Array.from(p.productiveTechniqueTypes).sort(),
      problemsSolved: p.problemsSolved,
      firstSeenAt: p.firstSeenAt,
      lastMatchedAt: p.lastMatchedAt
    }));
  }

  /**
   * Phase 7 (OI-ECN-074): feasibility-aware-selection counters from the most
   * recent runRound's forward-chain attempt. Captures how often executability
   * (unifyPatterns success) distinguished combos at top-K boundary.
   */
  public getLastFeasibilityStats(): {
    topKExecutable: number;
    topKNonExecutable: number;
    skippedExecutable: number;
    skippedNonExecutable: number;
  } {
    return {
      topKExecutable: this.lastTopKExecutable,
      topKNonExecutable: this.lastTopKNonExecutable,
      skippedExecutable: this.lastSkippedExecutable,
      skippedNonExecutable: this.lastSkippedNonExecutable
    };
  }

  /**
   * Phase 8 (OI-ECN-076): pattern-assist + AbstractionStore getters.
   *
   *   matched: did the AbstractionStore find a previously-solved alpha-
   *            equivalent problem before this attempt ran?
   *   matchedKey: canonical key of the matched pattern (or undefined)
   *   bonusCount: how many combos received the +5 pattern-assist bonus
   *   storeSize: total number of canonical patterns currently stored
   */
  public getLastPatternAssistStats(): {
    matched: boolean;
    matchedKey?: string;
    bonusCount: number;
    storeSize: number;
  } {
    return {
      matched: this.lastPatternMatched,
      matchedKey: this.lastPatternKey,
      bonusCount: this.lastPatternAssistBonusCount,
      storeSize: this.abstractionStore.size()
    };
  }

  /** Phase 8: direct access to the abstraction store (read-only inspection). */
  public getAbstractionStore(): AbstractionStore {
    return this.abstractionStore;
  }

  /**
   * Phase 9 (OI-ECN-078): inter-technique budget instrumentation from the
   * most recent runRound's forward-chain attempt. Populated regardless of
   * whether interTechniqueBudget is configured; all counters zero/empty
   * when the feature is disabled.
   *
   *   roundBudget: the configured shared cap per round (0 = disabled)
   *   techniquesDeferredByBudget: total (round, technique) defer events
   *   budgetConsumedByTechnique: per-technique total combos executed
   *   budgetLog: per-round observation entries (capped at 10)
   */
  public getLastBudgetStats(): {
    roundBudget: number;
    techniquesDeferredByBudget: number;
    budgetConsumedByTechnique: Array<[string, number]>;
    budgetLog: AttemptResult['budgetLog'];
  } {
    return {
      roundBudget: this.lastRoundBudget,
      techniquesDeferredByBudget: this.lastTechniquesDeferredByBudget,
      budgetConsumedByTechnique: this.lastBudgetConsumedByTechnique,
      budgetLog: this.lastBudgetLog
    };
  }

  /**
   * Run a single discovery round on a problem.
   *
   * GOVERNANCE PIPELINE (integrated 2026-02-19):
   *
   *   1. Anti-cheat guard (oracle separation)
   *   2. Attempt with current techniques
   *   3. SPR check: should we rest or mutate?
   *   4. GGMV check: is mutation allowed on this goal?
   *   5. Gap analysis + candidate generation
   *   6. CDE check: does candidate contradict existing techniques?
   *   7. Generalization testing
   *   8. EUCE quality gate: holistic multi-dimensional scoring
   *   9. Promotion to technique library
   *  10. IWNF check: did the mutation actually improve behavior?
   *  11. FailureMemory: log rejected candidates for re-entry
   */
  async runRound(problem: DiscoveryProblem): Promise<DiscoveryRoundResult> {
    // A1 (2026-07-07): the original body runs UNCHANGED inside this wrapper;
    // typed-boundary emission is post-hoc field addition on the result only.
    const roundResult = await (async (): Promise<DiscoveryRoundResult> => {
    // CRITICAL: Anti-cheat guard - ensure no oracle fields leaked to discoverer
    assertNoOracleLeak(problem, 'DiscoveryLoop.runRound');

    // VV.33: scope `lastRsgHint` to a SINGLE problem boundary. An RSG
    // decision recorded by a contradiction-vector emission on problem
    // N MUST NOT bias IWNF routing on problem N+1's candidates — that
    // would amount to cross-problem speculative steering, which Class F
    // FC3 (and likely other multi-problem suites) regress on. By
    // clearing the hint at runRound entry, RSG escalation in IWNF only
    // applies WITHIN the same problem's contradiction context — which
    // is the only context where the RSG decision is semantically valid.
    // `lastBehavioralDeltaSummary` is intentionally NOT cleared: ΔB
    // measurement is observational, not coercive.
    this.lastRsgHint = undefined;

    // VV.36: MAL — emit problem_start event.
    defaultMutationAuditLedger.append({
      eventKind: 'problem_start',
      surface: 'discovery_loop',
      problemId: problem.id,
      inputsSummary: {
        round: this.roundCounter,
        librarySize: this.techniqueLibrary.getActiveTechniques().length,
        fnazActiveCount: this.candidateQuarantine.getActive().length,
      },
      metrics: {
        round: this.roundCounter,
        level: problem.level,
        premiseCount: problem.premises.length,
        conclusionLength: problem.conclusion.length,
      },
      tags: [`level_${problem.level}`],
    });

    // VV.24 minimal FNAZ/IWNF quarantine — shadow-evaluate live entries
    // against this incoming problem BEFORE the attempt + before any new
    // admissions. Entries admitted on this same round will be evaluated
    // starting next round (their firstSeenAt matches the current cycle).
    // See `candidateQuarantine.ts` header for design lineage.
    await this.processCandidateQuarantine(problem);

    const techniques = this.techniqueLibrary.getActiveTechniques();

    // GOVERNANCE: Keep SPR updated with current primitive count
    this.pressureRegulator.updatePrimitiveCount(techniques.length + 1); // +1 avoids div-by-zero
    // One explicit CE sample per discovery round. All later reads—including
    // verbose diagnostics and GoalGuard checks—are observationally pure.
    this.pressureRegulator.sampleEntropy(this.roundCounter + 1);

    if (this.config.verbose) {
      console.log(`\n────────────────────────────────────────────────────────────────`);
      console.log(`  Problem: ${problem.id} (Level ${problem.level})`);
      console.log(`  Premises: ${problem.premises.join(', ')}`);
      console.log(`  Conclusion: ${problem.conclusion}`);
      console.log(`  Available techniques: ${techniques.length}`);
      console.log(`  CE: ${this.pressureRegulator.getContradictionEntropy().toFixed(3)} | `
        + `Mutation probability: ${this.pressureRegulator.getMutationPermissionProbability().toFixed(2)}`);
      console.log(`────────────────────────────────────────────────────────────────`);
    }

    // Phase 8 (OI-ECN-076): match the problem against the abstraction store
    // BEFORE reasoning. If an alpha-equivalent problem has been solved before,
    // pass its productive transformation-types to the reasoning engine as a
    // scoring prior (pattern-assist). Structural reuse, not a solver shortcut.
    const matched = this.patternAssistEnabled
      ? this.abstractionStore.match(problem.premises, problem.conclusion)
      : undefined;
    this.lastPatternMatched = matched !== undefined;
    this.lastPatternKey = matched?.key;
    const matchedProductiveTypes = matched?.productiveTechniqueTypes ?? new Set<TransformationType>();

    // STEP 1: Attempt with current techniques
    const techniqueSequence: string[] = [];
    const attempt = this.reasoningEngine.attempt(
      problem.premises,
      problem.conclusion,
      techniques,
      this.currentTracer,
      techniqueSequence,
      matchedProductiveTypes
    );
    // Phase 5: capture combination count for external inspection
    this.lastAttemptCombinations = attempt.combinationsAttempted ?? 0;
    this.costSink?.enumerationStep(this.lastAttemptCombinations);   // §1.4 observation (no engine effect)
    // Phase 6: capture path-bias instrumentation
    this.lastPathBiasPrioritized = attempt.prioritizedCount ?? 0;
    this.lastPathBiasSkipped = attempt.skippedByTopK ?? 0;
    this.lastPathBiasFallback = attempt.fallbackTriggered ?? false;
    // Phase 3-C: capture expectation classification
    this.lastFallbackFiredAtRound = attempt.fallbackFiredAtRound ?? -1;
    this.lastRoundsWithPathBiasProgress = attempt.roundsWithPathBiasProgress ?? 0;
    this.lastTotalRounds = attempt.totalRounds ?? 0;
    this.lastExpectationClassification = attempt.expectationClassification ?? 'n/a';
    this.lastExpectationLog = attempt.expectationLog ?? [];
    // Phase 3-F: capture analytics log
    this.lastAnalyticsLog = attempt.analyticsLog ?? [];
    // Phase 7: capture feasibility-aware selection counters
    this.lastTopKExecutable = attempt.topKExecutableCount ?? 0;
    this.lastTopKNonExecutable = attempt.topKNonExecutableCount ?? 0;
    this.lastSkippedExecutable = attempt.skippedExecutableCount ?? 0;
    this.lastSkippedNonExecutable = attempt.skippedNonExecutableCount ?? 0;
    // Phase 8: capture pattern-assist bonus count
    this.lastPatternAssistBonusCount = attempt.patternAssistBonusCount ?? 0;
    // Phase 9: capture inter-technique budget instrumentation
    this.lastRoundBudget = attempt.roundBudget ?? 0;
    this.lastTechniquesDeferredByBudget = attempt.techniquesDeferredByBudget ?? 0;
    this.lastBudgetConsumedByTechnique = attempt.budgetConsumedByTechnique ?? [];
    this.lastBudgetLog = attempt.budgetLog ?? [];
    // Layer 0 / Candidate 1 (OI-073, 2026-04-25): capture per-round soundness log
    this.lastSoundnessLog = attempt.soundnessLog ?? [];

    // Phase 8: collect structural reuse signal after a successful attempt.
    // Extract productive transformation types from analyticsLog (entries where
    // a combo produced a new fact — either under path-bias top-K or after
    // fallback). Store them against the problem's canonical key so future
    // alpha-equivalent problems can benefit from the scoring prior.
    //
    // Layer 0 follow-up — Track 2 instrumentation (2026-04-25). Records per-
    // productive-entry soundness alongside the existing collect() decision so
    // downstream analysis can measure learning contamination. Soundness check:
    // entry's output ∈ attempt.soundDerivedFacts. Behavior unchanged; this is
    // a pure observation layer.
    const soundFactSet = new Set(attempt.soundDerivedFacts ?? []);
    const contaminationEntries: Array<{
      techniqueType: string;
      output: string | undefined;
      outputIsSound: boolean;
    }> = [];
    let collectFiredThisRound = false;
    let collectedTypesThisRound: string[] = [];

    // Layer 1 (OI-073, 2026-04-26) — collect() call deferred to post-causal-walk
    // + post-compression so Site A's causal filter and compression-promoted-
    // type augmentation can be applied. This block now only populates
    // contaminationEntries for Track 2 instrumentation (unchanged behavior).
    for (const entry of attempt.analyticsLog ?? []) {
      if (entry.outcome === 'prioritized-productive' || entry.outcome === 'exhaustive-productive') {
        // Find the technique to get its transformationType. analyticsLog
        // stores technique.id (string); look up on the current library.
        const tech = techniques.find(t => t.id === entry.technique);
        if (tech) {
          contaminationEntries.push({
            techniqueType: tech.transformationType,
            output: entry.output,
            outputIsSound: entry.output ? soundFactSet.has(entry.output) : false
          });
        }
      }
    }

    this.lastLearningContaminationLog = {
      problemId: problem.id,
      attemptSuccess: !!attempt.success,
      collectFired: collectFiredThisRound,
      productiveEntries: contaminationEntries,
      collectedTypes: collectedTypesThisRound
    };

    // Layer 0 follow-up — Track 2 causal-attribution probe (2026-04-25).
    // Walk backward from the goal fact through the analyticsLog provenance
    // graph to identify which technique firings were actually on the chain
    // that produced the goal — versus which fired productively but were
    // noise. The provenance map keys each output to the first productive
    // entry that produced it (subsequent identical productions were skipped
    // by `!facts.includes(output)` so the first wins by construction).
    const goalAtom = problem.conclusion;
    const goalReached = attempt.derivedFacts.includes(goalAtom);
    const goalReachedSoundly = soundFactSet.has(goalAtom);
    const provenance = new Map<string, { technique: string; inputs: string[]; output?: string }>();
    for (const entry of attempt.analyticsLog ?? []) {
      if (entry.output && (entry.outcome === 'prioritized-productive' || entry.outcome === 'exhaustive-productive')) {
        if (!provenance.has(entry.output)) {
          provenance.set(entry.output, { technique: entry.technique, inputs: entry.inputs, output: entry.output });
        }
      }
    }
    const causalChainEntries: Array<{ techniqueType: string; inputs: string[]; output: string | undefined; outputIsSound: boolean }> = [];
    const causalTypesSet = new Set<string>();
    if (goalReached) {
      const visited = new Set<string>();
      const premiseSet = new Set<string>(problem.premises);
      const queue: string[] = [goalAtom];
      const seenEntryKeys = new Set<string>();
      while (queue.length > 0) {
        const fact = queue.shift()!;
        if (visited.has(fact) || premiseSet.has(fact)) continue;
        visited.add(fact);
        const entry = provenance.get(fact);
        if (!entry) continue; // fact wasn't produced by any logged firing (could be axiom or pre-existing)
        const entryKey = `${entry.technique}::${entry.inputs.join('|')}::${entry.output}`;
        if (seenEntryKeys.has(entryKey)) continue;
        seenEntryKeys.add(entryKey);
        const tech = techniques.find(t => t.id === entry.technique);
        const ttype = tech ? tech.transformationType : 'unknown';
        causalTypesSet.add(ttype);
        causalChainEntries.push({
          techniqueType: ttype,
          inputs: entry.inputs,
          output: entry.output,
          outputIsSound: entry.output ? soundFactSet.has(entry.output) : false
        });
        for (const inp of entry.inputs) queue.push(inp);
      }
    }
    const productiveTypesSet = new Set<string>();
    for (const e of contaminationEntries) productiveTypesSet.add(e.techniqueType);
    const productiveButNotCausal = Array.from(productiveTypesSet)
      .filter(t => !causalTypesSet.has(t))
      .sort();

    this.lastCausalAnalysis = {
      problemId: problem.id,
      goalReached,
      goalReachedSoundly,
      productiveTypes: Array.from(productiveTypesSet).sort(),
      causalTypes: Array.from(causalTypesSet).sort(),
      productiveButNotCausal,
      causalChainEntries
    };

    // Layer 1 diagnostic (OI-073, 2026-04-26) — credit-assignment granularity:
    // append per-round record under canonical key. Pure observation.
    this.roundCounter++;
    const canonicalKeyForRound = (this.abstractionStore as any).keyFor
      ? (this.abstractionStore as any).keyFor(problem.premises, problem.conclusion) as string
      : `${problem.premises.sort().join(';')}=>${problem.conclusion}`;
    const existing = this.causalEntriesByKey.get(canonicalKeyForRound) ?? [];
    existing.push({
      problemId: problem.id,
      roundIndex: this.roundCounter,
      canonicalKey: canonicalKeyForRound,
      goalReached,
      causalEntries: causalChainEntries.map(c => ({
        techniqueType: c.techniqueType,
        inputs: [...c.inputs],
        output: c.output,
        outputIsSound: c.outputIsSound
      }))
    });
    this.causalEntriesByKey.set(canonicalKeyForRound, existing);

    if (attempt.success) {
      if (this.config.verbose) {
        console.log(`  ✅ SOLVED using ${attempt.techniqueUsed || 'existing techniques'}`);
      }

      // Record success for the technique used
      if (attempt.techniqueUsed) {
        this.techniqueLibrary.recordSuccess(attempt.techniqueUsed, problem.id);
      }

      // Phase 3-B: efficiency-driven compression trigger.
      // If solution took more than compressionThreshold steps, attempt to
      // synthesize a direct premises-to-conclusion rule. Stored as alternative,
      // does not replace existing techniques.
      let compressionPromoted = false;
      let compressionTechniqueId: string | undefined;
      if (
        this.config.compressionThreshold !== undefined &&
        attempt.stepsUsed > this.config.compressionThreshold
      ) {
        const result = await this.attemptCompression(problem, attempt.stepsUsed);
        if (result.compressed) {
          compressionPromoted = true;
          compressionTechniqueId = result.techniqueId;
        }
      }

      // Layer 1 (OI-073, 2026-04-26) — Site A: causal-chain filter at collect.
      // Only types that appear on the backward-walk causal chain from goal
      // are stored. Compression-promoted technique (synthesized from the
      // goal-reaching forward chain) is augmented as a relevant abstraction.
      // See OI_073_LAYER1_RELEVANCE_DESIGN.md for the operational definition.
      if (this.patternAssistEnabled) {
        const causalEntryKeys = new Set<string>();
        for (const c of causalChainEntries) {
          causalEntryKeys.add(`${c.techniqueType}::${c.inputs.join('|')}::${c.output}`);
        }
        const relevantTypes = new Set<TransformationType>();
        for (const entry of attempt.analyticsLog ?? []) {
          if (entry.outcome !== 'prioritized-productive' && entry.outcome !== 'exhaustive-productive') continue;
          const tech = techniques.find(t => t.id === entry.technique);
          if (!tech) continue;
          const entryKey = `${tech.transformationType}::${entry.inputs.join('|')}::${entry.output ?? ''}`;
          if (!causalEntryKeys.has(entryKey)) continue;  // Layer 1 filter
          relevantTypes.add(tech.transformationType as TransformationType);
        }
        // Edge Case 2a: compression-discovery — distillation of causal forward chain.
        // The compression-promoted technique didn't fire in analyticsLog (it was
        // synthesized after the goal was reached) but is by construction a
        // relevant abstraction of the goal-causal path.
        if (compressionPromoted && compressionTechniqueId) {
          const cEntry = this.techniqueLibrary.getTechnique(compressionTechniqueId);
          if (cEntry) relevantTypes.add(cEntry.technique.transformationType as TransformationType);
        }
        if (relevantTypes.size > 0) {
          this.abstractionStore.collect(problem.premises, problem.conclusion, relevantTypes);
          collectFiredThisRound = true;
          collectedTypesThisRound = Array.from(relevantTypes).sort();
          // Update lastLearningContaminationLog so probes see current state
          this.lastLearningContaminationLog.collectFired = true;
          this.lastLearningContaminationLog.collectedTypes = collectedTypesThisRound;
        }
      }

      return {
        problemId: problem.id,
        solved: true,
        newTechniquePromoted: compressionPromoted,
        techniqueId: attempt.techniqueUsed,
        candidatesGenerated: 0,
        candidatesVerified: 0,
        combinationsAttempted: attempt.combinationsAttempted,
        firstGoalReachAt: attempt.firstGoalReachAt
      };
    }

    if (this.config.verbose) {
      console.log(`  ❌ STUCK - triggering gap analysis`);
    }

    // ═══════════════════════════════════════════════════════════════
    // GOVERNANCE GATE 1: SPR — Should we mutate or rest?
    // ═══════════════════════════════════════════════════════════════
    if (this.pressureRegulator.shouldTriggerRestCycle()) {
      if (this.config.verbose) {
        console.log(`  ⏸️  [SPR] REST CYCLE — entropy rising sharply, skipping mutation`);
      }
      // Phase B note: rest cycles are rest — no re-entry work here. The real
      // requeue path lives in runMaintenance(), invoked by poc_runner at
      // state-change boundaries (between levels / after technique promotion).
      return {
        problemId: problem.id,
        solved: false,
        newTechniquePromoted: false,
        candidatesGenerated: 0,
        candidatesVerified: 0,
        combinationsAttempted: attempt.combinationsAttempted,
        firstGoalReachAt: attempt.firstGoalReachAt
      };
    }

    // SPR probabilistic throttle: high entropy → lower probability of mutation
    const mutationProb = this.pressureRegulator.getMutationPermissionProbability();
    // Stage 1.1 (OI-ECN-067): this.rng replaces Math.random for reproducibility
    // under ECN_SEED. SPR throttle decisions now deterministic given a seed.
    if (this.rng.next() > mutationProb) {
      if (this.config.verbose) {
        console.log(`  🎲 [SPR] Mutation throttled (prob=${mutationProb.toFixed(2)}), skipping this round`);
      }
      return {
        problemId: problem.id,
        solved: false,
        newTechniquePromoted: false,
        candidatesGenerated: 0,
        candidatesVerified: 0,
        combinationsAttempted: attempt.combinationsAttempted,
        firstGoalReachAt: attempt.firstGoalReachAt
      };
    }

    // ═══════════════════════════════════════════════════════════════
    // GOVERNANCE GATE 2: GGMV + EUCE Exploration Tail
    //
    // GGMV protects system integrity, but during active discovery we
    // apply an EUCE-inspired exploration tail: when the library is
    // small and there are no contradictions, new technique discovery
    // is allowed with high probability. This prevents GGMV from
    // choking the system before it has a chance to build a toolkit.
    //
    // Rationale (from legacy euce.ts): 15% random keep rate for
    // failed artifacts prevents premature convergence. We invert
    // this during bootstrap: 85% exploration rate when library < 5.
    // ═══════════════════════════════════════════════════════════════
    // ═══════════════════════════════════════════════════════════════
    // MLE — Mutation Loop Engine, minimal strategy selector
    // (Class C, design-aligned per Gap #11; see governance/mleSelector.ts)
    //
    // Peer to GGMV. Observes generic reasoning-state signals (saturation =
    // forward chain reached fixed point without goal) and decides whether
    // to switch strategies. When MLE selects SYNTHESIS, the strategy-switch
    // decision authorizes invoking gap analysis + synthesis directly,
    // bypassing GGMV's signal-checking path.
    //
    // This is NOT a 6th GGMV unlock signal. GGMV remains responsible for
    // mutation safety under contradiction pressure (its design intent).
    // MLE is responsible for strategy orchestration under reasoning-state
    // observation (its design intent per ECN.md Module 5 / ECNCore tick).
    //
    // Strict scope (per directive 2026-04-29):
    //   - no goal-shape filter
    //   - no CONJ-specific or operator-specific routing
    //   - no output filtering
    //   - no patch to GGMV
    // ═══════════════════════════════════════════════════════════════
    const mleSaturated = attempt.failureReason === 'stuck';
    const alreadyTried: Partial<Record<Strategy, boolean>> = {};
    // VV.33: route MLE selection through the steering wrapper. The
    // wrapper falls back to bit-identical legacy behavior when no
    // steering context fields are present. The audit log records
    // both pre/post-steering decisions for compliance.
    const mleDecision = selectNextStrategyWithSteering(
      {
        currentStrategy: 'FORWARD_CHAIN',
        goalSolved: false, // we got here because attempt.success was false
        currentStrategySaturated: mleSaturated,
        alreadyTried,
        // VV.33 governance metadata pass-through. Backward-compat: these
        // fields are optional on MleSelectorState; predicates that
        // consult them treat undefined as "no signal".
        recentContradictionCount: this.failureMemory.countByTagPrefix('contradiction_'),
        recentContradictionTypes: this.failureMemory.summarizeContradictionTypes(),
        lastBehavioralDelta: this.lastBehavioralDeltaSummary,
      },
      this.buildSteeringContext(),
    );

    // Order ablation 2026-04-29: STRUCTURAL_SYNTHESIS no longer fires here.
    // mleSelector now returns SYNTHESIS first; STRUCTURAL_SYNTHESIS is
    // invoked as a last-chance fallback near the end of runRound (search
    // for "STRUCTURAL_SYNTHESIS fallback") AFTER the gap-analysis SYNTHESIS
    // path has been allowed to attempt technique promotion. This preserves
    // CONJ_INTRO promotion (and similar) that the original
    // STRUCTURAL_SYNTHESIS-first ordering preempted.

    const mleAuthorizedSynthesis = mleDecision.selectedStrategy === 'SYNTHESIS';
    if (mleAuthorizedSynthesis && this.config.verbose) {
      console.log(`  🎯 [MLE] Strategy switch FORWARD_CHAIN → SYNTHESIS: ${mleDecision.reason}`);
    }

    const ggmvAllowed = this.goalGuard.isMutationAllowed('system_integrity', `discover technique for problem ${problem.id}`);
    if (!ggmvAllowed && !mleAuthorizedSynthesis) {
      // ═════════════════════════════════════════════════════════════
      // GGMV escape path — OI-ECN-043 Track 3-doc Phase A (scaffold)
      //
      // PREVIOUSLY: `if (ce < 0.3 && Math.random() < explorationRate)`
      //   — probabilistic 85%/50%/15% escape tail injecting avoidable
      //     stochastic failures into curriculum progression.
      //
      // NOW: deterministic unlock conditions tied to observable state
      //   (CE pressure, bootstrap phase, goal-family failure proxy) +
      //   rich-context logging to FailureMemory so Phase B's re-entry
      //   engine (OI-ECN-065) can consume the rejection stream.
      //
      // THIS IS NOT THE FINAL FIX. This Phase A is infrastructure for
      // the real re-entry loop (Phase B / OI-ECN-065 — state-change
      // detection + actual requeue via runMaintenance). Doc-faithful
      // unlock triggers are contradiction entropy thresholds and
      // conflict-vector clustering decay; Phase A's tag-count proxy
      // approximates the latter until Phase B lands the principled form.
      // ═════════════════════════════════════════════════════════════
      const techniqueCount = techniques.length;
      const ce = this.pressureRegulator.getContradictionEntropy();

      // Deterministic unlock thresholds (tunable)
      const STABLE_CE = 0.3;                    // CE below = stable system
      const SOFT_PRESSURE = 0.6;                // CE above = pressure-driven unlock
      const BOOTSTRAP_LIBRARY_CAP = 7;          // lib size below = still composing (bumped to 7 for Phase 4-A CASE_ANALYSIS)
      const FAMILY_FAILURE_THRESHOLD = 2;       // prior blocks same problem → proxy for goal-family clustering

      const unlockReasons: string[] = [];

      // (1) CE pressure — doc-faithful primary unlock (see goalGuard
      //     entropyThresholdForMutation semantics at a softer threshold)
      if (ce > SOFT_PRESSURE) {
        unlockReasons.push(`CE pressure (${ce.toFixed(3)} > ${SOFT_PRESSURE})`);
      }
      // (2) Bootstrap — compositional-buildup phase; little mature state to protect
      if (ce < STABLE_CE && techniqueCount < BOOTSTRAP_LIBRARY_CAP) {
        unlockReasons.push(`bootstrap (lib=${techniqueCount}, ce=${ce.toFixed(3)})`);
      }
      // (3) Goal-family failure accumulation proxy — Phase A heuristic;
      //     Phase B will replace with true contradiction-vector clustering
      const shapeBlocks = this.failureMemory.countByTag(`problem_${problem.id}`);
      if (shapeBlocks >= FAMILY_FAILURE_THRESHOLD) {
        unlockReasons.push(`goal-family failure accumulation (n=${shapeBlocks}, Phase-A proxy)`);
      }

      // (4) Library structural inadequacy — OI-ECN-068 minimal unlock,
      //     2026-04-28. If no library technique successfully unified with
      //     any premise combination during the forward chain, the library
      //     is structurally unable to act on these premises and discovery
      //     is warranted regardless of CE/cap state. Per Monday's directive:
      //     "If no existing technique can unify with any premise
      //     combination, allow discovery (bypass GGMV block)."
      //
      //     Implementation: examine `attempt.analyticsLog` (already populated
      //     by ReasoningEngine.attempt before GGMV gates). Each entry tagged
      //     'productive' or 'unproductive' (whether 'exhaustive-' or
      //     'prioritized-') indicates a technique unified successfully.
      //     'skipped' entries (filter-rejected before unification) and
      //     missing entries (no input combo for the technique's types)
      //     indicate the technique did NOT unify. If NO entry indicates
      //     unification succeeded, no library technique can act on this
      //     problem — unlock.
      //
      //     Honest scope note: this signal correctly fires for problems
      //     where the library has NO structural fit (e.g., F4 pre-CONJ_INTRO,
      //     F5 pre-CONSTR_DILEMMA — atom-only premises with no IMPL/DISJ
      //     match). It does NOT fire when a partially-applicable technique
      //     (e.g. post-F5-promotion CONSTR_DILEMMA on F8's symmetric-
      //     consequent CASE_ANALYSIS shape) unifies productively but
      //     produces non-goal-reaching output. F8 in current state is the
      //     latter case; this minimal unlock will not unblock F8 alone —
      //     a stronger signal (goal-reachability) would be needed for
      //     that. Reporting this empirically is the point of this
      //     measurement; not silently widening the signal beyond
      //     directive scope.
      const anyTechniqueUnified = (attempt.analyticsLog ?? []).some(e =>
        e.outcome === 'exhaustive-productive' ||
        e.outcome === 'exhaustive-unproductive' ||
        e.outcome === 'prioritized-productive' ||
        e.outcome === 'prioritized-unproductive'
      );
      if (!anyTechniqueUnified) {
        unlockReasons.push(`library structural inadequacy (no technique unified with any premise combination)`);
      }

      // (5) Goal-progress inadequacy — OI-ECN-068 refinement, 2026-04-28.
      //     Refines (4) for "false competence": cases where techniques unify
      //     productively but produce facts that don't progress toward the
      //     goal, so signal (4) silently passes despite the library being
      //     structurally inadequate for THIS goal. Per Monday's directive:
      //     "If NO derived fact: structurally matches the goal, OR is a
      //     strict structural subcomponent of the goal, OR reduces distance
      //     to goal (basic structural match) — THEN treat as goal-inadequate
      //     and allow discovery."
      //
      //     F8 motivation: CONSTR_DILEMMA fires on [R∨S, R→T, S→T] producing
      //     T∨T. Productive unification (so (4) doesn't fire), but T∨T fails
      //     all three goal-progress predicates against goal T:
      //       (a) T∨T ≠ T (not equal)
      //       (b) T is atomic — no fact can be a strict subcomponent
      //       (c) T∨T has 1 operator vs goal's 0 — structurally further away
      //
      //     Constraints honored: NO modifications to gapAnalyzer / CONSTR_DILEMMA /
      //     UNKNOWN fallback. Inline string-level structural analysis using
      //     the post-OI-ECN-100 atom regex /[A-Za-z][A-Za-z0-9_]*/ for
      //     consistency with the rest of the pipeline. Deterministic — no
      //     RNG, no thresholds beyond the directive's literal predicates.
      //
      //     Honest scope note: this is a "basic structural match" signal,
      //     not a real goal-reachability solver. It will fire whenever the
      //     forward chain produced no atom-sharing-and-no-larger fact —
      //     which correctly flags F8 (T∨T case) and any future "false
      //     competence" of the same shape. It will NOT distinguish chains
      //     that derive intermediate facts useful for further chaining
      //     toward goal (those are caught by signal (4) or by the chain
      //     actually reaching goal).
      const goal = problem.conclusion;
      const goalOpCount = (goal.match(/[∨∧→↔¬]/g) ?? []).length;
      const goalAtomMatches = goal.match(/[A-Za-z][A-Za-z0-9_]*/g) ?? [];
      const goalAtomSet = new Set<string>(goalAtomMatches);
      const premiseSet = new Set<string>(problem.premises);
      const newDerivedFacts = (attempt.derivedFacts ?? []).filter(f => !premiseSet.has(f));

      const isGoalProgressive = (f: string): boolean => {
        // (a) structural match
        if (f === goal) return true;
        // (b) strict structural subcomponent — only meaningful for compound
        //     goals; for atomic goals, only (a) can hold.
        if (goalOpCount > 0 && f !== goal && goal.includes(f)) return true;
        // (c) reduces distance to goal — shares an atom with goal AND has
        //     ≤ operator count than goal (i.e., not structurally further).
        const fOpCount = (f.match(/[∨∧→↔¬]/g) ?? []).length;
        const fAtomMatches = f.match(/[A-Za-z][A-Za-z0-9_]*/g) ?? [];
        let sharesAtom = false;
        for (const a of fAtomMatches) {
          if (goalAtomSet.has(a)) { sharesAtom = true; break; }
        }
        if (sharesAtom && fOpCount <= goalOpCount) return true;
        return false;
      };

      const goalProgressiveFacts = newDerivedFacts.filter(isGoalProgressive);
      if (goalProgressiveFacts.length === 0) {
        unlockReasons.push(`goal-inadequate progress (${newDerivedFacts.length} new derived fact(s); none matches/sub-components/reduces-distance to goal '${goal}')`);
      }

      if (unlockReasons.length > 0) {
        if (this.config.verbose) {
          console.log(`  🔓 [GGMV] Deterministic unlock: ${unlockReasons.join(' | ')}`);
        }
        // Proceed — fall through to gap analysis
      } else {
        // Block — log to FailureMemory with full state vector + problem ref
        // for Phase B state-shift detection and requeue by runMaintenance.
        this.failureMemory.logRejection(
          `GGMV-blocked discovery for problem ${problem.id}`,
          'goal-guard block; no deterministic unlock conditions met',
          [
            'ggmv_blocked',
            `problem_${problem.id}`,
            `level_${problem.level}`,
            'goal_system_integrity',
            `ce_bucket_${Math.floor(ce * 10)}`,
            `libsize_${techniqueCount}`
          ],
          this.captureContextVector(),
          problem
        );
        if (this.config.verbose) {
          console.log(`  🛡️  [GGMV] Blocked (deterministic) + logged to FailureMemory for Phase-B re-entry (OI-ECN-065)`);
        }
        this.currentTracer?.record({
          kind: 'block',
          factsBefore: problem.premises,
          factsAfter: problem.premises,
          success: false,
          deadEnd: true,
          notes: `ggmv_blocked_ce=${ce.toFixed(3)}_lib=${techniqueCount}`
        });
        return {
          problemId: problem.id,
          solved: false,
          newTechniquePromoted: false,
          candidatesGenerated: 0,
          candidatesVerified: 0,
          combinationsAttempted: attempt.combinationsAttempted,
          firstGoalReachAt: attempt.firstGoalReachAt
        };
      }
    }

    // ═══════════════════════════════════════════════════════════════
    // STEP 2: Gap analysis on the failure
    // ═══════════════════════════════════════════════════════════════
    // Layer 0 / Candidate 1 (OI-073, 2026-04-25): feed gap analyzer only the
    // SOUND subset of derived facts. Without this filter, OI-073's spurious
    // COMPOSITION outputs (e.g., R→C from non-unifying inputs) and any
    // unsoundly-derived goal atom pollute the fact set the analyzer reasons
    // over — causing it to identify the wrong gap shape (e.g., DETACHMENT
    // when the real impasse is CASE_ANALYSIS) and generate candidates that
    // can never solve the actual problem. Falling back to derivedFacts
    // preserves pre-Layer-0 behavior when soundDerivedFacts is unavailable.
    const factsForGapAnalysis = attempt.soundDerivedFacts ?? attempt.derivedFacts;
    const proofAttempt = this.gapAnalyzer.createProofAttempt(
      problem.id,
      problem.premises,
      problem.conclusion,
      factsForGapAnalysis,
      [] // No steps attempted yet
    );

    const gapSpec = this.gapAnalyzer.analyzeFailure(proofAttempt);

    if (this.config.verbose) {
      console.log(`  Gap: ${gapSpec.explanation}`);
      console.log(`  Transformation needed: ${gapSpec.gapPattern.transformationType}`);
    }

    // L6 instrumentation: apply maxDepthOverride if set
    if (this.config.maxDepthOverride !== undefined && gapSpec.gapPattern.structuralConstraints) {
      gapSpec.gapPattern.structuralConstraints.maxDepth = Math.max(
        gapSpec.gapPattern.structuralConstraints.maxDepth,
        this.config.maxDepthOverride
      );
    }

    // MLE-routed synthesis: derive maxDepth from goal AST complexity (generic
    // structural property, not operator-specific). When MLE has switched to
    // SYNTHESIS due to forward-chain saturation, the existing gap classifiers'
    // default maxDepth (typically 2) may be insufficient for goals whose
    // construction requires deeper nesting. This raises the cap to the goal's
    // own AST depth — purely structural, no CONJ-specific or DISJ-specific
    // logic. See governance/mleSelector.ts:computeAstDepth.
    if (mleAuthorizedSynthesis && gapSpec.gapPattern.structuralConstraints) {
      const goalDepth = computeAstDepth(problem.conclusion);
      const existing = gapSpec.gapPattern.structuralConstraints.maxDepth ?? 2;
      if (goalDepth > existing) {
        if (this.config.verbose) {
          console.log(`  🎯 [MLE] Synthesis maxDepth override ${existing} → ${goalDepth} (goal AST depth)`);
        }
        gapSpec.gapPattern.structuralConstraints.maxDepth = goalDepth;
      }
    }

    // STEP 3: Generate targeted candidates
    const candidates = this.targetedMutator.generateCandidates(
      gapSpec,
      this.config.maxCandidatesPerGap
    );

    if (this.config.verbose) {
      console.log(`  Generated ${candidates.length} candidates`);
    }

    this.currentTracer?.record({
      kind: 'gap_analysis',
      factsBefore: problem.premises,
      factsAfter: problem.premises,
      selectedTransformation: gapSpec.gapPattern.transformationType,
      candidateCount: candidates.length,
      success: candidates.length > 0,
      deadEnd: candidates.length === 0,
      notes: `gap=${gapSpec.gapPattern.transformationType}`
    });

    // ═══════════════════════════════════════════════════════════════
    // GOVERNANCE: IWNF — Capture system state BEFORE mutation
    // ═══════════════════════════════════════════════════════════════
    const snapshotBefore = this.noveltyFilter.captureSnapshot(
      this.contradictionEngine.getContradictions().length,
      this.techniqueLibrary.getActiveTechniques().length,
      0  // Average proof length — placeholder
    );

    // STEP 4: Verify and test generalization for each candidate
    //
    // Phase 2.5 (OI-ECN-067): competition-window semantics.
    //   - competitionWindowN = 1 (default) → preserves original "first
    //     qualified candidate promotes + break" behavior
    //   - competitionWindowN ≥ 2 → collect up to N candidates that pass
    //     generalization + EUCE (without calling promoteCandidate yet),
    //     then select the highest-EUCE-scoring one to actually promote.
    //     Remaining qualified candidates are traced as "qualified but not
    //     selected" — they do NOT pollute the technique library.
    const competitionN = this.config.competitionWindowN ?? 1;
    const qualifiedCandidates: Array<{
      candidate: CandidateRule;
      euceScore: number;
      genResult: { passed: number; total: number; passRate: number };
      euceReasons: string[];
      testSuite: any[];
    }> = [];

    let promoted = false;
    let promotedId: string | undefined;
    let verified = 0;
    let solvedInRound = 0;

    for (const candidate of candidates) {
      this.costSink?.enumerationStep();   // §1.4 observation: one candidate considered (no engine effect)
      // ═════════════════════════════════════════════════════════════
      // GOVERNANCE GATE 3: CDE — Does this candidate contradict
      //                    any existing technique?
      // ═════════════════════════════════════════════════════════════
      let hasContradiction = false;
      for (const existingTech of techniques) {
        // Check if candidate's output pattern could produce a contradiction
        // with an existing technique applied to the same inputs
        // For PoC: check if candidate name/output conflicts with existing
        const candidateOutput = candidate.outputPattern;
        const existingOutput = existingTech.outputPattern;

        // If both are atom variables, they could produce different outputs from same inputs
        // — that's not necessarily a contradiction. The real check is:
        // does applying candidate + existing to the same premises yield P and ¬P?
        if (this.config.contradictionSignalActive === true && candidateOutput && existingOutput) {
          const contradiction = this.contradictionEngine.detectContradiction(
            candidate.ruleId,
            candidateOutput,
            existingTech.id,
            existingOutput
          );
          if (contradiction) {
            hasContradiction = true;
            if (this.config.verbose) {
              console.log(`  ⚡ [CDE] Contradiction detected: ${candidate.name} vs ${existingTech.name}`);
            }
            // Don't immediately reject — log the contradiction.
            // The SPR will pick up the increased entropy on the next round.
          }
        }
      }

      // Generate test suite
      const testSuite = this.generalizationTester.generateTestSuite(
        problem,
        gapSpec,
        this.config.generalizationTestCount
      );

      // Test generalization (VV.16: now async; ProgramExpr-aware dispatch internal)
      const genResult = await this.generalizationTester.test(
        candidate,
        testSuite,
        techniques,
        problem
      );

      if (genResult.passRate >= this.config.minGeneralizationScore) {
        verified++;

        // Mark as verified in mutator
        this.targetedMutator.markVerified(candidate.ruleId, problem.id);
        this.targetedMutator.updateGeneralizationScore(candidate.ruleId, genResult.passRate);

        // ═════════════════════════════════════════════════════════════
        // VV.25 IWNF Stage 1 — compute novelty + impact scores BEFORE
        // EUCE so EUCE's noveltyImpact slot consumes a real signal
        // (replacing the hard-coded 0). Per `VV25_FULL_GOVERNANCE_MAPPING.md`
        // §A.1 / §A.7. Routing decision is consulted AFTER EUCE accepts.
        // ═════════════════════════════════════════════════════════════
        // VV.25: candidate kind is determined by PATH-OF-ORIGIN, not by
        // surface program-shape inspection. This loop processes candidates
        // from the gap-analyzer / targetedMutator pipeline (Path-A,
        // pattern-derived). The Path-B (STRUCTURAL_SYNTHESIS) pipeline has
        // its own dedicated wrapper `tryPromoteStructuralSynthesisProgram`
        // (line ~5023) that hard-codes `candidateKind: 'program_expr'`.
        // Compression has its own loop below that hard-codes
        // `candidateKind: 'compression'`. So here: hard-code
        // 'pattern_derived' regardless of whether the candidate has a
        // program field (some gap-analyzer candidates carry INPUT_REF-only
        // programs from legacy DSL synthesis, but they are still
        // pattern-derived semantically).
        const iwnfDecision: IwnfDecision = this.noveltyFilter.evaluate({
          candidate,
          candidateKind: 'pattern_derived',
          generalizationScore: genResult.passRate,
          existingTechniques: techniques,
          librarySize: techniques.length,
          contradictionEntropy: this.pressureRegulator.getContradictionEntropy(),
          // VV.33: optional RSG hint from the loop-level steering state.
          // Escalate-only one-direction lattice enforced inside applyRouting.
          // When undefined, IWNF routing is bit-identical with pre-VV.33.
          rsgHint: this.lastRsgHint,
          // VV.30: behavioral delta surfaced for the IwnfDecision audit
          // echo. Routing still does not branch on this (VV.33 routing
          // is via rsgHint only).
          behavioralDelta: this.lastBehavioralDeltaSummary,
        }, this.thresholdOracle);
        // VV.36: MAL iwnf_evaluated event.
        defaultMutationAuditLedger.append({
          eventKind: 'iwnf_evaluated',
          surface: 'iwnf',
          problemId: problem.id,
          candidateId: candidate.ruleId,
          decision: iwnfDecision.routing,
          reason: iwnfDecision.reason,
          inputsSummary: {
            candidateKind: iwnfDecision.candidateKind,
            generalizationScore: genResult.passRate,
            librarySize: techniques.length,
            contradictionEntropy: this.pressureRegulator.getContradictionEntropy(),
            hasRsgHint: this.lastRsgHint !== undefined,
            hasBehavioralDelta: this.lastBehavioralDeltaSummary !== undefined,
          },
          outputsSummary: {
            noveltyScore: iwnfDecision.noveltyScore,
            impactScore: iwnfDecision.impactScore,
            routing: iwnfDecision.routing,
          },
          metrics: {
            noveltyScore: iwnfDecision.noveltyScore,
            impactScore: iwnfDecision.impactScore,
          },
          tags: [`kind_${iwnfDecision.candidateKind}`, `route_${iwnfDecision.routing}`],
        });
        if (this.config.verbose) {
          console.log(`  🔬 [IWNF] kind=${iwnfDecision.candidateKind} novelty=${iwnfDecision.noveltyScore.toFixed(2)} impact=${iwnfDecision.impactScore.toFixed(2)} route=${iwnfDecision.routing} (${iwnfDecision.reason})`);
        }

        // ═════════════════════════════════════════════════════════════
        // GOVERNANCE: EUCE Quality Gate
        //
        // Holistic multi-dimensional quality check before promotion.
        // Weighs goal fit, consistency, stability, novelty, cost, and
        // verifier confidence into a single composite score.
        //
        // VV.25: noveltyImpact now consumes IWNF's impactScore (was 0).
        // EUCE weights may need retuning per the IWNF↔EUCE seam — see
        // VV25_FULL_GOVERNANCE_MAPPING.md §D (highest-risk interface).
        // ═════════════════════════════════════════════════════════════
        const euceInput: EuceEvalInput = {
          generalizationScore: genResult.passRate,
          verifierConfidence: candidate.confidence,
          contradictionEntropy: this.pressureRegulator.getContradictionEntropy(),
          noveltyImpact: iwnfDecision.impactScore,
          cost: {
            enumerationSteps: candidate.transformation.program ? 1 : 0, // Enumeration succeeded = 1 step
            timeMs: 0, // Not tracked per-candidate yet; use 0 (neutral via cost formula)
          },
          librarySize: techniques.length,
        };

        const euceResult = this.euceEngine.evaluate(euceInput);

        if (this.config.verbose) {
          const tag = euceResult.explorationRescue ? '🔬 [EUCE rescue]' : '📐 [EUCE]';
          console.log(`  ${tag} score=${euceResult.score.toFixed(3)} allow=${euceResult.allow} (${euceResult.reasons.join(', ')})`);
        }

        if (!euceResult.allow) {
          // EUCE rejected — route via failureMemory (Phase 4 tag taxonomy).
          // VV.28: attach structured contradiction vector + CWE/RSG payload.
          const eucefailBundle = this.buildContradictionVectorBundle({
            evidence: { preexistingSeverity: 0.5 },
            candidateId: candidate.ruleId,
            source: 'euce',
            evidenceStrings: [`euce_score=${euceResult.score.toFixed(3)}`, ...euceResult.reasons],
          });
          this.failureMemory.routeRejection({
            candidateName: candidate.name,
            candidateRuleId: candidate.ruleId,
            gate: 'euce_failed',
            reason: `EUCE quality gate: ${euceResult.score.toFixed(3)} < threshold`,
            iwnfNoveltyScore: iwnfDecision.noveltyScore,
            iwnfImpactScore: iwnfDecision.impactScore,
            extraTags: [`level_${problem.level}`, gapSpec.gapPattern.transformationType.toLowerCase()],
            contradictionVector: eucefailBundle.contradictionVector,
            cweDecision: eucefailBundle.cweDecision,
            rsgDecision: eucefailBundle.rsgDecision,
          });
          if (this.config.verbose) {
            console.log(`  📝 [failureMemory][routeRejection] gate=euce_failed: ${candidate.name} cve=${eucefailBundle.contradictionVector.type} cwe=${eucefailBundle.cweDecision.kind} rsg=${eucefailBundle.rsgDecision.strategyKind}`);
          }
          continue; // Try next candidate
        }

        // ═════════════════════════════════════════════════════════════
        // VV.25 IWNF Stage 2 — apply routing on EUCE-approved candidate.
        // Per `VV25_FULL_GOVERNANCE_MAPPING.md` §B.3:
        //   - approve_direct → add to qualified pool (existing behavior)
        //   - hold_fnaz       → admit to candidateQuarantine
        //   - store_creh      → route to failureMemory
        //   - hard_reject     → route to failureMemory with hard-reject tag
        // ═════════════════════════════════════════════════════════════
        switch (iwnfDecision.routing) {
          case 'approve_direct':
            // Phase 2.5: add to qualified pool. Competition selects then promoteCandidate.
            qualifiedCandidates.push({
              candidate,
              euceScore: euceResult.score,
              genResult: { passed: genResult.passed, total: genResult.total, passRate: genResult.passRate },
              euceReasons: euceResult.reasons,
              testSuite
            });
            if (this.config.verbose) {
              console.log(`  🎯 QUALIFIED: ${candidate.name} (EUCE=${euceResult.score.toFixed(3)}, IWNF=approve_direct) — collected ${qualifiedCandidates.length}/${competitionN}`);
            }
            break;  // out of switch — competition-full check sits after the switch

          case 'hold_fnaz': {
            const quarantineId = this.candidateQuarantine.admit({
              candidate,
              sourceProblemId: problem.id,
              programString: candidate.transformation.programString ?? '',
              currentRound: this.roundCounter,
              candidateKind: iwnfDecision.candidateKind,
              admissionEvidence: {
                sampleProblems: testSuite.slice(0, 5).map((p) => ({
                  premises: [...p.premises],
                  conclusion: p.conclusion,
                })),
                generalization: { passed: genResult.passed, total: genResult.total },
                euceScore: euceResult.score,
              },
            });
            // VV.36: MAL fnaz_admitted event.
            defaultMutationAuditLedger.append({
              eventKind: 'fnaz_admitted',
              surface: 'fnaz',
              problemId: problem.id,
              candidateId: candidate.ruleId,
              decision: 'admit',
              reason: iwnfDecision.reason,
              inputsSummary: {
                candidateKind: iwnfDecision.candidateKind,
                quarantineId,
              },
              tags: [`kind_${iwnfDecision.candidateKind}`, 'fnaz_admit'],
            });
            if (this.config.verbose) {
              console.log(`  🛡 [quarantine][admit][${iwnfDecision.candidateKind}] ${quarantineId}: ${candidate.name} (${iwnfDecision.reason})`);
            }
            // Held in quarantine — try next candidate.
            continue;
          }

          case 'store_creh': {
            // VV.28: structured contradiction vector for IWNF low-impact rejection.
            const lowImpactBundle = this.buildContradictionVectorBundle({
              evidence: { preexistingSeverity: 0.4 },
              candidateId: candidate.ruleId,
              source: 'iwnf',
              evidenceStrings: [`iwnf_impact=${iwnfDecision.impactScore.toFixed(2)}`, `iwnf_novelty=${iwnfDecision.noveltyScore.toFixed(2)}`],
            });
            this.failureMemory.routeRejection({
              candidateName: candidate.name,
              candidateRuleId: candidate.ruleId,
              gate: 'iwnf_low_impact',
              reason: iwnfDecision.reason,
              iwnfNoveltyScore: iwnfDecision.noveltyScore,
              iwnfImpactScore: iwnfDecision.impactScore,
              extraTags: [`level_${problem.level}`, gapSpec.gapPattern.transformationType.toLowerCase()],
              contradictionVector: lowImpactBundle.contradictionVector,
              cweDecision: lowImpactBundle.cweDecision,
              rsgDecision: lowImpactBundle.rsgDecision,
            });
            if (this.config.verbose) {
              console.log(`  📝 [failureMemory][routeRejection] gate=iwnf_low_impact: ${candidate.name} cve=${lowImpactBundle.contradictionVector.type} cwe=${lowImpactBundle.cweDecision.kind} rsg=${lowImpactBundle.rsgDecision.strategyKind}`);
            }
            continue;
          }

          case 'hard_reject': {
            // VV.28: structured contradiction vector for IWNF hard-reject. Mark
            // structurallyIncompatible because both score dims fell below floor.
            const hardRejectBundle = this.buildContradictionVectorBundle({
              evidence: { preexistingSeverity: 0.7, structurallyIncompatible: true },
              candidateId: candidate.ruleId,
              source: 'iwnf',
              evidenceStrings: [`iwnf_hard_reject impact=${iwnfDecision.impactScore.toFixed(2)} novelty=${iwnfDecision.noveltyScore.toFixed(2)}`],
            });
            this.failureMemory.routeRejection({
              candidateName: candidate.name,
              candidateRuleId: candidate.ruleId,
              gate: 'iwnf_hard_reject',
              reason: iwnfDecision.reason,
              iwnfNoveltyScore: iwnfDecision.noveltyScore,
              iwnfImpactScore: iwnfDecision.impactScore,
              extraTags: [`level_${problem.level}`, gapSpec.gapPattern.transformationType.toLowerCase()],
              contradictionVector: hardRejectBundle.contradictionVector,
              cweDecision: hardRejectBundle.cweDecision,
              rsgDecision: hardRejectBundle.rsgDecision,
            });
            if (this.config.verbose) {
              console.log(`  📝 [failureMemory][routeRejection] gate=iwnf_hard_reject: ${candidate.name} cve=${hardRejectBundle.contradictionVector.type} cwe=${hardRejectBundle.cweDecision.kind} rsg=${hardRejectBundle.rsgDecision.strategyKind}`);
            }
            continue;
          }
        }

        // Reached only after the approve_direct case. Break early when
        // competition window is full.
        if (qualifiedCandidates.length >= competitionN) {
          break;
        }
      } else {
        // ═════════════════════════════════════════════════════════════
        // GOVERNANCE: FailureMemory — generalization failed
        // VV.25: routed via the structured tag taxonomy (Phase 4).
        // VV.28: attach structured contradiction vector. Failed
        // generalization → outOfScope=true (works on source, doesn't
        // generalize to alpha variants).
        // ═════════════════════════════════════════════════════════════
        const genfailBundle = this.buildContradictionVectorBundle({
          evidence: { preexistingSeverity: 0.6, outOfScope: true },
          candidateId: candidate.ruleId,
          source: 'generalization',
          evidenceStrings: [`gen_passRate=${genResult.passRate.toFixed(2)}`, `gen_threshold=${this.config.minGeneralizationScore}`],
        });
        this.failureMemory.routeRejection({
          candidateName: candidate.name,
          candidateRuleId: candidate.ruleId,
          gate: 'generalization_failed',
          reason: genResult.passRate < this.config.minGeneralizationScore
            ? `generalization too low: ${genResult.passRate.toFixed(2)} < ${this.config.minGeneralizationScore}`
            : 'promotion failed',
          extraTags: [`level_${problem.level}`, gapSpec.gapPattern.transformationType.toLowerCase()],
          contradictionVector: genfailBundle.contradictionVector,
          cweDecision: genfailBundle.cweDecision,
          rsgDecision: genfailBundle.rsgDecision,
        });
        if (this.config.verbose) {
          console.log(`  📝 [failureMemory][routeRejection] gate=generalization_failed: ${candidate.name} (pass rate: ${genResult.passRate.toFixed(2)}) cve=${genfailBundle.contradictionVector.type} cwe=${genfailBundle.cweDecision.kind} rsg=${genfailBundle.rsgDecision.strategyKind}`);
        }
      }
    }

    // ═══════════════════════════════════════════════════════════════
    // Phase 2.5 (OI-ECN-067): selection from competition window
    //
    // After the candidate loop, `qualifiedCandidates` holds up to
    // competitionN candidates that passed generalization + EUCE gates.
    // Select ONE via heuristic (highest EUCE score; ties → first), call
    // promoteCandidate on it, log the rest as qualified-but-not-selected.
    // ═══════════════════════════════════════════════════════════════
    if (qualifiedCandidates.length > 0) {
      // Selection heuristic: highest EUCE score wins (ties broken by
      // insertion order — reduce returns the first if scores are equal).
      const selected = qualifiedCandidates.reduce((best, cur) =>
        cur.euceScore > best.euceScore ? cur : best
      );

      if (this.config.verbose && qualifiedCandidates.length > 1) {
        console.log(`  🏆 Competition selection: ${selected.candidate.name} (EUCE=${selected.euceScore.toFixed(3)}) won over ${qualifiedCandidates.length - 1} alternative(s)`);
      }

      // Prepare sample problems for formal verification (from the selected's testSuite)
      const sampleProblems = selected.testSuite.slice(0, 5).map((p: any) => ({
        premises: p.premises,
        conclusion: p.conclusion
      }));

      const promotionResult = await this.techniqueLibrary.promoteCandidate(
        selected.candidate,
        selected.genResult.passRate,
        problem.id,
        sampleProblems,
        { passed: selected.genResult.passed, total: selected.genResult.total },
        selected.euceScore
      );

      if (promotionResult.promoted) {
        promoted = true;
        promotedId = promotionResult.techniqueId;
        solvedInRound++;

        // VV.36: MAL technique_promoted event (direct-approve path).
        defaultMutationAuditLedger.append({
          eventKind: 'technique_promoted',
          surface: 'technique_library',
          problemId: problem.id,
          candidateId: selected.candidate.ruleId,
          techniqueId: promotionResult.techniqueId,
          decision: 'accept',
          reason: 'EUCE-selected direct-approve path',
          inputsSummary: {
            euceScore: selected.euceScore,
            generalizationScore: selected.genResult.passRate,
            qualifiedCandidates: qualifiedCandidates.length,
          },
          outputsSummary: { libSizeAfter: this.techniqueLibrary.getActiveTechniques().length },
          tags: ['promote_direct_approve'],
        });

        if (this.config.verbose) {
          console.log(`  🎉 PROMOTED: ${promotedId} (EUCE=${selected.euceScore.toFixed(3)})`);
        }

        this.currentTracer?.record({
          kind: 'promote',
          factsBefore: problem.premises,
          factsAfter: problem.premises,
          techniqueTried: promotedId,
          selectedTransformation: gapSpec.gapPattern.transformationType,
          candidateCount: qualifiedCandidates.length,
          success: true,
          deadEnd: false,
          notes: `promoted_euce=${selected.euceScore.toFixed(3)}_from_pool_of_${qualifiedCandidates.length}`
        });
      }

      // Log non-selected qualified candidates for trace visibility.
      // They are NOT inserted into the technique library — this is audit only.
      for (const q of qualifiedCandidates) {
        if (q === selected) continue;
        this.currentTracer?.record({
          kind: 'verify',
          factsBefore: problem.premises,
          factsAfter: problem.premises,
          techniqueTried: q.candidate.name,
          selectedTransformation: gapSpec.gapPattern.transformationType,
          success: false,
          deadEnd: false,
          notes: `qualified_not_selected:${q.candidate.name}:euce=${q.euceScore.toFixed(3)}`
        });
        if (this.config.verbose) {
          console.log(`    ↩ Qualified-but-not-selected: ${q.candidate.name} (EUCE=${q.euceScore.toFixed(3)}) — not inserted into library`);
        }
      }
    }

    // ═══════════════════════════════════════════════════════════════
    // GOVERNANCE: IWNF — Capture AFTER state and evaluate impact
    // ═══════════════════════════════════════════════════════════════
    if (promoted) {
      const snapshotAfter = this.noveltyFilter.captureSnapshot(
        this.contradictionEngine.getContradictions().length,
        solvedInRound,
        0 // Average proof length placeholder
      );
      const impact = this.noveltyFilter.calculateImpact(snapshotBefore, snapshotAfter);
      if (this.config.verbose) {
        console.log(`  📊 [IWNF] Behavioral impact of promotion: ${impact.toFixed(2)}`);
      }
      // Note: In a full implementation, if impact < threshold, we could consider
      // rolling back the promotion. For now we log for observability.
    }

    // Layer 1 (OI-073, 2026-04-26) — Site B: gap-discovery storage.
    // When this round solved by promoting a new technique whose synthesis
    // targeted this goal, the promoted technique IS the causally-relevant
    // outcome (even though it didn't fire in analyticsLog this round —
    // verification happens via the generalization tester, not the per-round
    // forward chain). Feed AbstractionStore so subsequent alpha-equivalent
    // problems can bias toward this technique type.
    // See OI_073_LAYER1_RELEVANCE_DESIGN.md for the operational definition.
    if (promoted && promotedId && gapSpec?.targetRaw === problem.conclusion && this.patternAssistEnabled) {
      const pEntry = this.techniqueLibrary.getTechnique(promotedId);
      if (pEntry) {
        const promotedRelevantTypes = new Set<TransformationType>([pEntry.technique.transformationType as TransformationType]);
        this.abstractionStore.collect(problem.premises, problem.conclusion, promotedRelevantTypes);
        // Update lastLearningContaminationLog so probes see the Site B activation
        this.lastLearningContaminationLog.collectFired = true;
        this.lastLearningContaminationLog.collectedTypes = [pEntry.technique.transformationType];
      }
    }

    // Subgoal-aware extension (OI-ECN-087, 2026-04-26 — Monday-authorized).
    // If the round did not derive the goal AND no technique was promoted that
    // would solve it, try ONE level of subgoal pursuit: identify candidate
    // intermediates X such that some known transformation X → G exists and
    // X is "almost-derivable" from the current premises. Run the discovery
    // pipeline on each X as a sub-goal (recursion guard caps depth at 1).
    // If a sub-goal solves AND X becomes derivable, retry the parent goal
    // with X added to premises.
    //
    // Constraints honored: no forward-chain mutation, no recursion beyond
    // depth=1, all changes localized here + identifySubgoalCandidates.
    if (!attempt.success && !promoted && this._subgoalRecursionDepth < this._subgoalRecursionDepthMax) {
      const subgoalResult = await this.attemptSubgoalExtension(problem);
      if (subgoalResult) return subgoalResult;
    }

    // ═══════════════════════════════════════════════════════════════
    // Assumption-based REDUCTIO probe — OI-ECN-068 follow-on, 2026-04-28.
    //
    // Last-resort capability for problems where forward chain + GGMV +
    // gap analysis + subgoal extension all fail but the conclusion is
    // reachable via hypothesis introduction. Motivating case is F6
    // (`[A→B, A→¬B] ⊨ ¬A`) — existing INVERSION already produces ¬A
    // via modus tollens once A is in the premise set, but the engine
    // has no construct to assume A. This adds exactly that, minimally.
    //
    // MINIMAL contract per Monday's directive:
    //   - SINGLE assumption (negation-of-goal inverted: ¬K → K, K → ¬K)
    //   - SINGLE extra forward-chain pass (engine.attempt with the goal
    //     replaced by an unreachable sentinel, so the chain runs to
    //     exhaustion rather than early-exiting on a partial outcome)
    //   - Discharge if EITHER (A) the original goal appears as a sound
    //     derived fact, OR (B) any (X, ¬X) contradiction pair appears
    //   - NO new primitive; NO modification to gapAnalyzer / existing
    //     techniques; NO branching; NO multiple assumptions; NO recursion
    //   - Soundness gate: only `soundDerivedFacts` (not contaminated
    //     output) are considered, mirroring Layer 0 (OI-073) in the
    //     gap-analyzer call site at line ~3157.
    //
    // On success: synthesize a solved=true DiscoveryRoundResult with
    // newTechniquePromoted=false (REDUCTIO is a reasoning step, not a
    // new rule). On no discharge: fall through to the existing failure
    // return. The hook is a strict superset — it can only convert
    // existing failures into successes, never the reverse.
    //
    // ═══════════════════════════════════════════════════════════════
    // W6b — LIBRARY-FIRST dispatch (reductio). If the library already carries a
    // learned DISCHARGE_REDUCTIO technique, reuse it BEFORE re-firing the
    // discovery scaffold below — the engine runs on its accumulated knowledge
    // rather than re-discovering. On a fresh/empty library this is a no-op (no
    // technique → null → fall through), so the first-discovery scaffold path is
    // BYTE-IDENTICAL. The `_reductioTechniqueOnlyMode` disjunct keeps the AS-1
    // proof working (scaffold disabled; technique-only).
    // ═══════════════════════════════════════════════════════════════
    if (!attempt.success && !promoted && (this.libraryHasReductioTechnique() || this._reductioTechniqueOnlyMode)) {
      const reuse = await this.attemptReductioReuse(
        problem, techniques, gapSpec, candidates.length, verified,
        attempt.combinationsAttempted, attempt.firstGoalReachAt,
      );
      if (reuse) return reuse;
    }

    // EMERGENT-DISCHARGE first-discovery (DEFAULT-ON, OI-ECN-111). This is now
    // the trunk path for first-discovery of the reductio frontier — the hand-coded
    // extended-REDUCTIO dispatch scaffold that used to follow has been RETIRED
    // (see the retirement note below). The loop synthesizes a DISCHARGE_REDUCTIO
    // proof-program, forms the assumption via NEGATE, and finds the sub-proof by
    // general ⊥-saturation substrate search (saturateForContradiction) composing
    // the learned techniques (INVERSION/MT, DETACHMENT, CONJ_ELIM) + decomposition.
    // Closes Peirce, LEM, contraposition, double-negation, constructive dilemma,
    // and the non-contradiction class. Disabled only in the AS-1 technique-only
    // modes so the empty-library controls still fail.
    if (!attempt.success && !promoted && this._emergentDischargeMode
        && !this._reductioTechniqueOnlyMode && !this._implicationIntroTechniqueOnlyMode) {
      const ed = await this.attemptEmergentDischargeReductio(
        problem, techniques, gapSpec, candidates.length, verified,
      );
      if (ed) return ed;
    }

    // ═══════════════════════════════════════════════════════════════
    // RETIRED 2026-06-13 (OI-ECN-111): the hand-coded extended-REDUCTIO dispatch
    // scaffold previously lived here. The default birth solver now synthesizes
    // DISCHARGE_REDUCTIO → NEGATE assumption → general ⊥-saturation substrate
    // search (saturateForContradiction) → Z3-gate. Generic promotion refuses
    // pending a reductio-specific admission authority. The runBoundedReductio
    // METHOD remains as execution substrate for scoped probes or independently
    // supplied active entries; only the old dispatch STRATEGY branch is deleted.
    // ═══════════════════════════════════════════════════════════════

    // ═══════════════════════════════════════════════════════════════
    // (W6b: the REDUCTIO technique-reuse path moved ABOVE the scaffold as the
    // library-first dispatch block — see attemptReductioReuse. The old
    // post-scaffold technique-only reuse branch is subsumed by it.)

    // ═══════════════════════════════════════════════════════════════
    // GGMV Stage 1 — Positive-assumption sub-discharge (VV.52, 2026-05-17).
    //
    // Generic implication-introduction. When the goal has shape `X→Y`
    // and the existing pipeline (forward chain + subgoal extension +
    // extended REDUCTIO) has not produced a solve, this hook:
    //   1. Detects implication shape via paren-aware
    //      `findTopLevelImplicationSplit` (no formula-specific check).
    //   2. Opens an AssumptionContext with the antecedent.
    //   3. Recursively calls `runRound` with the consequent as the
    //      inner goal and `[...problem.premises, antecedent]` as the
    //      inner premises (scope barrier: facts derived in the inner
    //      call live in the inner call's local state — they never
    //      touch the outer call's variables).
    //   4. If inner solves, synthesizes the implication
    //      `${antecedent}→${consequent}` and verifies it with Z3
    //      against the OUTER premises (NOT the augmented inner
    //      premises). This is the soundness gate.
    //   5. On verify-success, returns `{solved=true, newTechniquePromoted=false}`
    //      (Option B per VV.52 Phase 5 — solve-only, promotion
    //      deferred to a future directive once safety pattern is
    //      established). On verify-fail OR inner-unsolved, fails
    //      the context and returns null → fall through to structural
    //      synthesis unchanged.
    //
    // Ordering rationale: GGMV runs AFTER extended REDUCTIO so that
    // existing REDUCTIO-discharged cells (L7-B LEM, L7-B Peirce,
    // L8-A depth-2 Peirce) continue to solve via their established
    // mechanism with unchanged MAL traces. GGMV is a strict superset —
    // it can only convert remaining failures into successes, never the
    // reverse, and never interferes with cells REDUCTIO already covers.
    //
    // Depth bound: `_ggmvAssumptionDepthMax = 4`. Active-contexts cap:
    // 32. Both enforced by `ContextLedger`. Nested implication-shape
    // goals recurse through this same hook — Nishimura needs depth 3.
    //
    // Doctrine-class A wiring (additive). No new PrimitiveOp. No new
    // ProgramExpr shape. No new MAL event-kind. No hard-coded
    // Nishimura/Pigeonhole/Peirce shape conditional. No `problem.id`
    // routing. No `expectedValid` use. No verifier bypass.
    //
    // Per `core/GGMV_DESIGN_AUDIT.md` §5.1, §6 (Option B), and
    // `core/VV52_GGMV_STAGE1_IMPLEMENTATION_MAP.md`.
    //
    // G3b Wheel 2/3: GGMV is the OTHER assumption-discharge scaffold.
    //   - Normal mode: GGMV can solve a verified birth implication, but it does
    //     not promote because reusable program execution/generalization remains
    //     unmeasured.
    //   - REDUCTIO technique-only mode (Wheel 2 proof): GGMV is OFF, else it
    //     would solve the reductio AS-1 control (it can close Peirce too).
    //   - IMPLICATION-INTRO technique-only mode (Wheel 3 proof): GGMV fires
    //     ONLY if the library carries a promoted DISCHARGE_IMPLICATION
    //     technique — so the empty-library control fails (AS-1).
    // ═══════════════════════════════════════════════════════════════
    const ggmvHookAllowed = this._ggmvHookEnabled
      && !this._reductioTechniqueOnlyMode
      && (!this._implicationIntroTechniqueOnlyMode || this.libraryHasImplicationIntroTechnique());
    if (!attempt.success && !promoted && ggmvHookAllowed) {
      const ggmvResult = await this.attemptGgmvAssumptionContext(problem);
      if (ggmvResult) return ggmvResult;
    }

    // ═══════════════════════════════════════════════════════════════
    // VV.59 — FOL universal-instantiation hook (2026-05-18).
    //
    // Stage 1 FOL mutation operator. When a ∀-prefixed premise is
    // present AND the propositional + REDUCTIO + GGMV layers have
    // not produced a solve, this hook:
    //   1. Detects ∀-prefixed FOL premises via `hasUniversalPremise`
    //      (no formula-specific check; no problem-id routing).
    //   2. Enumerates (∀-premise × witness-constant) candidates via
    //      the pure `enumerateUniversalInstantiations` module, where
    //      witnesses are bounded to `freeConstants(problem)`.
    //   3. For each candidate, opens an InstantiationContext on the
    //      ContextLedger (separate map from AssumptionContext);
    //      augments premises with the instantiated formula;
    //      recursively calls `runRound`. On inner solve, verifies
    //      the original problem (NOT the augmented one) via Z3.
    //   4. On verify-success, returns
    //      `{solved=true, newTechniquePromoted=false}` (Option B
    //      mirror of VV.52 — solve-only, promotion deferred to
    //      VV.60+). On verify-fail or inner-unsolved, fails the
    //      context and either tries the next candidate or falls
    //      through to STRUCTURAL_SYNTHESIS unchanged.
    //
    // Ordering rationale: FOL hook runs AFTER GGMV so existing
    // GGMV-discharged + REDUCTIO-discharged cells continue with
    // unchanged MAL traces. Propositional cells (no FOL syntax in
    // any premise) skip the hook entirely at the
    // `hasUniversalPremise` pre-filter — propositional behavior is
    // byte-identical to VV.58 trunk.
    //
    // Depth bound: `_folInstantiationDepthMax = 2`. Active
    // InstantiationContexts cap: 256 (enforced by ContextLedger).
    // Witness set is bounded to constants already present in the
    // problem — no generated constants, no fresh witnesses.
    //
    // Doctrine-class A wiring (additive). No new PrimitiveOp. No
    // new ProgramExpr shape. No new MAL event-kind (reuses
    // `candidate_generated` with `fol_instantiation` umbrella tag).
    // No hard-coded predicate or constant names. No `problem.id`
    // routing. No `expectedValid` use. No verifier bypass. No
    // truth-table fall-back for FOL surfaces (VV.57 Z3 bridge
    // handles the FOL-conservative-error gate).
    //
    // Per `core/VV59_FOL_UNIVERSAL_INSTANTIATION_MAP.md` and
    // `core/FOL_DESIGN_AUDIT.md` §6.
    // ═══════════════════════════════════════════════════════════════
    if (!attempt.success && !promoted) {
      const folResult = await this.attemptFolUniversalInstantiation(problem);
      if (folResult) return folResult;
    }

    // ═══════════════════════════════════════════════════════════════
    // FOL EXISTENTIAL hook (Stage-4 FOL, 2026-06-13). For an existential GOAL
    // `∃x.ψ`: Skolemize any existential PREMISES `∃y.φ` to fresh ground
    // constants `φ[y:=c]` (existential instantiation), feed them to a ground
    // sub-derivation (reusing the universal-instantiation hook + MP), and if
    // some witness t makes `ψ[x:=t]` derivable, discharge `∃x.ψ` by existential
    // generalization. The ORIGINAL theorem is Z3-gated, so soundness does not
    // depend on the Skolem search. Mirrors the universal-instantiation hook;
    // promotes a generic existential-discharge technique.
    // ═══════════════════════════════════════════════════════════════
    if (!attempt.success && !promoted) {
      const exResult = await this.attemptFolExistential(problem, gapSpec, candidates.length, verified);
      if (exResult) return exResult;
    }

    // ═══════════════════════════════════════════════════════════════
    // Gap #24 STRUCTURAL_SYNTHESIS — last-chance fallback (order ablation
    // 2026-04-29). Runs only when MLE recognized forward-chain saturation
    // AND the gap-analysis SYNTHESIS path did not promote a technique AND
    // REDUCTIO did not discharge the goal. Per-problem reasoning move,
    // no technique promotion (`newTechniquePromoted: false`).
    //
    // This is the symmetric peer of the SYNTHESIS path — same MLE selector,
    // re-called with SYNTHESIS marked tried. Goal-AST traversal is a
    // GENERATOR (not a goal-shape filter); see structuralSynthesis.ts.
    // ═══════════════════════════════════════════════════════════════
    if (mleSaturated && !promoted) {
      alreadyTried.SYNTHESIS = true;
      // VV.33: also route the fallback path through the steering
      // wrapper. With SYNTHESIS marked tried, the only eligible
      // strategy is STRUCTURAL_SYNTHESIS (per existing registry rules);
      // the wrapper's audit log still captures the decision.
      const fallbackDecision = selectNextStrategyWithSteering(
        {
          currentStrategy: 'FORWARD_CHAIN',
          goalSolved: false,
          currentStrategySaturated: mleSaturated,
          alreadyTried,
          recentContradictionCount: this.failureMemory.countByTagPrefix('contradiction_'),
          recentContradictionTypes: this.failureMemory.summarizeContradictionTypes(),
          lastBehavioralDelta: this.lastBehavioralDeltaSummary,
        },
        this.buildSteeringContext(),
      );
      if (fallbackDecision.selectedStrategy === 'STRUCTURAL_SYNTHESIS') {
        if (this.config.verbose) {
          console.log(`  🎯 [MLE] Strategy switch (fallback) SYNTHESIS → STRUCTURAL_SYNTHESIS: ${fallbackDecision.reason}`);
        }
        const structResult = synthesizeFromGoalStructure(problem.conclusion, problem.premises);
        if (structResult.program) {
          try {
            const localInterp = new ProgramInterpreter();
            const output = localInterp.execute(structResult.program, structResult.inputs);
            // QA-044 fix (2026-04-29): replaced strict `output === problem.conclusion`
            // string equality with `formulasStructurallyEqual` (paren-aware AST
            // equality via gapAnalyzer.parseToForm). Pre-fix the gate falsely
            // rejected logically-equivalent outputs that differed in surface
            // paren convention (e.g. interpreter outputs `A∧(B∧C)` for goal
            // `A∧B∧C` due to `wrapIfCompound` always wrapping compound operands;
            // both ASTs are `CONJ(A, CONJ(B, C))` under right-associative parse).
            // Z3 `verifyDerivation` still runs after the gate as the authoritative
            // soundness check (preserves the NEGATE-on-premise-atom rejection,
            // since `[A] ⊭ ¬A` is correctly caught by Z3 regardless of the gate).
            if (output !== null && formulasStructurallyEqual(output, problem.conclusion)) {
              const verifyResult = await this.techniqueLibrary.getVerificationService().verifyDerivation({
                premises: problem.premises,
                conclusion: output
              });
              if (verifyResult.valid) {
                if (this.config.verbose) {
                  console.log(`  ✅ [STRUCTURAL_SYNTHESIS] solved via ${localInterp.programToString(structResult.program)}`);
                }

                // ────────────────────────────────────────────────────────────
                // Path-B ProgramExpr promotion (Step VV.3 Option A, 2026-05-11 PM).
                //
                // Persistence-first closure-vs-learning experiment per the
                // original ECN design's "emergence of reusable logical
                // fragments" thesis (`ECN_Clean_Academic_Look.txt` lines 17-26)
                // and the §0 reconciliation in
                // `SCHEMA_CLUSTER_FOSSIL_ASSESSMENT.md`. The verified
                // `structResult.program` is wrapped as a CandidateRule with
                // `transformation.program = <ProgramExpr>` (Path B) and
                // submitted to the existing `generalizationTester.test` →
                // `techniqueLibrary.promoteCandidate` pipeline. Closure is
                // preserved unconditionally: promotion attempts are wrapped
                // in try/catch and `solved: true` is returned regardless of
                // promotion outcome — any rejection, exception, or gate
                // failure leaves the per-problem solve untouched.
                //
                // Class A wiring: reuses existing generalization tester
                // (Path-B-aware per line 2173), existing promoteCandidate
                // gates (Path-B-aware per `candidateToTechnique` at
                // `techniqueLibrary.ts:490-518`), existing parseToForm for
                // outputPattern construction. No new mechanisms, no new
                // transformation types, no goal-substructure filtering, no
                // answer-shape pruning, no benchmark-specific logic.
                // ────────────────────────────────────────────────────────────
                let structSynthTechniqueId: string | undefined = undefined;
                let structSynthPromoted = false;
                try {
                  const promotionAttempt = await this.tryPromoteStructuralSynthesisProgram(
                    structResult,
                    problem,
                    gapSpec,
                    localInterp
                  );
                  if (promotionAttempt.promoted) {
                    structSynthPromoted = true;
                    structSynthTechniqueId = promotionAttempt.techniqueId;
                    solvedInRound++;
                    if (this.config.verbose) {
                      console.log(`  🎓 [STRUCTURAL_SYNTHESIS] promoted as ${promotionAttempt.techniqueId} (genScore=${promotionAttempt.generalizationScore?.toFixed(2)})`);
                    }
                  } else if (this.config.verbose) {
                    console.log(`  ↩ [STRUCTURAL_SYNTHESIS] promotion declined: ${promotionAttempt.reason}`);
                  }
                } catch (err) {
                  // Promotion failure must NEVER break closure (directive Phase 2).
                  if (this.config.verbose) {
                    console.log(`  ⚠️  [STRUCTURAL_SYNTHESIS] promotion attempt threw: ${err} — closure preserved`);
                  }
                }

                return {
                  problemId: problem.id,
                  solved: true,
                  newTechniquePromoted: structSynthPromoted,
                  techniqueId: structSynthTechniqueId,
                  gapSpec,
                  candidatesGenerated: candidates.length,
                  candidatesVerified: verified,
                  combinationsAttempted: attempt.combinationsAttempted,
                  firstGoalReachAt: attempt.firstGoalReachAt
                };
              } else if (this.config.verbose) {
                console.log(`  ⚠️  [STRUCTURAL_SYNTHESIS] output matches goal string but verification rejected (e.g., NEG case) — falling through`);
              }
            } else if (this.config.verbose) {
              console.log(`  ⚠️  [STRUCTURAL_SYNTHESIS] program produced "${output}" not structurally equivalent to goal "${problem.conclusion}" — falling through`);
            }
          } catch (e) {
            if (this.config.verbose) {
              console.log(`  ⚠️  [STRUCTURAL_SYNTHESIS] interpreter threw: ${e} — falling through`);
            }
          }
        } else if (this.config.verbose) {
          console.log(`  ⚠️  [STRUCTURAL_SYNTHESIS] not applicable: ${structResult.reason}`);
        }
      }
    }

    return {
      problemId: problem.id,
      solved: promoted, // We consider it "solved" if we learned something
      newTechniquePromoted: promoted,
      techniqueId: promotedId,
      gapSpec,
      candidatesGenerated: candidates.length,
      candidatesVerified: verified,
      combinationsAttempted: attempt.combinationsAttempted,
      firstGoalReachAt: attempt.firstGoalReachAt
    };
    })();

    // A1 (2026-07-07): post-hoc typed-boundary emission from result fields
    // only. Solve behaviour is untouched: nothing reads wallTag on any solve
    // path; GGMV / rest / throttle blocks (no candidates generated) stay
    // untyped — honestly 'undecided', not a wall.
    if (!roundResult.solved && roundResult.wallTag === undefined) {
      if (roundResult.gapSpec?.gapPattern?.transformationType === 'UNKNOWN') {
        roundResult.wallTag = 'BLOCKED-unsupported-fragment';
      } else if (roundResult.candidatesGenerated > 0) {
        roundResult.wallTag = 'BLOCKED-search-bound';
      }
    }
    return roundResult;
  }

  /**
   * Subgoal-aware extension (OI-ECN-087, 2026-04-26).
   *
   * Depth=1 only — try at most one intermediate sub-goal per top-level call.
   * Reuses the existing discovery pipeline (runRound) for the sub-call. After
   * the sub-call, verifies X is actually derivable (sub-call may have promoted
   * a technique that doesn't fire on these premises), then re-attempts the
   * parent goal with X added to premises.
   *
   * Returns a synthesized success DiscoveryRoundResult if any subgoal worked,
   * or null otherwise (caller will return the original failure).
   *
   * Mechanism is shallow by design — not a planner. Higher-level coordinators
   * (e.g. backward-chaining, full goal-decomposition) are out of scope.
   */
  private async attemptSubgoalExtension(
    problem: DiscoveryProblem
  ): Promise<DiscoveryRoundResult | null> {
    this.lastSubgoalTrace = [];

    // Identify candidate intermediates from the current goal + premises.
    // Bounded breadth (max 3) keeps cost from exploding.
    const candidates = this.identifySubgoalCandidates(problem.conclusion, problem.premises);
    if (candidates.length === 0) return null;
    const toTry = candidates.slice(0, 3);

    const techniques = this.techniqueLibrary.getActiveTechniques();

    for (const X of toTry) {
      // Skip degenerate cases: X same as goal, X already in premises.
      if (X === problem.conclusion) continue;
      if (problem.premises.includes(X)) continue;

      // Construct sub-problem. Same premises; conclusion = candidate intermediate.
      // Distinct id so persistence/dedup logic doesn't conflate with parent.
      const subProblem: DiscoveryProblem = {
        id: `${problem.id}_subgoal_${X.replace(/[^A-Za-z0-9]/g, '_')}`,
        premises: [...problem.premises],
        conclusion: X,
        level: problem.level
      };

      // Recursion guard: increment before recursing, decrement in finally.
      // The hard cap (depth >= 1 → don't enter this method) is enforced at
      // the call site in runRound, but we double-guard here for safety.
      this._subgoalRecursionDepth++;
      let subResult: DiscoveryRoundResult;
      try {
        subResult = await this.runRound(subProblem);
      } finally {
        this._subgoalRecursionDepth--;
      }

      // After sub-round, check whether X is now derivable. The sub-round may
      // have grown the library with a new technique that lets the forward
      // chain reach X from the original premises. We verify by re-running
      // the forward chain rather than trusting `subResult.solved`, because
      // `solved` means "promoted" not "derived."
      const techsAfterSub = this.techniqueLibrary.getActiveTechniques();
      const verifyAttempt = this.reasoningEngine.attempt(
        problem.premises,
        X,
        techsAfterSub,
        null
      );
      this.costSink?.enumerationStep(verifyAttempt.combinationsAttempted ?? 0);   // §1.4 observation (no engine effect)
      const xDerivable = !!verifyAttempt.success;

      this.lastSubgoalTrace.push({
        intermediate: X,
        technique: subResult.techniqueId ?? '',
        subRoundSolved: xDerivable,
        parentResumed: false
      });

      if (!xDerivable) continue;

      // X is derivable — augment parent premises with X and retry parent goal.
      // Soundness: X was just shown derivable from the original premises by
      // forward chain on the (possibly grown) library. Adding X is sound
      // because it's a logical consequence, not an axiom shortcut.
      //
      // Verify-then-augment redesign (OI-ECN-088, Monday 2026-04-26):
      // Previously this was a forward-chain-only `engine.attempt` call. That
      // limited the parent-resume step to existing-library-only derivation —
      // mid-chain helper techniques (e.g., a symmetric ELIM variant) couldn't
      // be discovered, blocking cases like P4 where sub-round derives the
      // intermediate but parent still needs ANOTHER synthesis step. Per Monday
      // directive, replaced with `runRound` so the augmented retry runs the
      // full discovery pipeline (forward chain + gap analysis + synthesis +
      // promotion). Depth cap is unchanged: augmented runRound starts at
      // _subgoalRecursionDepth which was decremented after sub-round, so it's
      // back at the parent's level — still bounded by the same cap.
      const augmentedPremises = [...problem.premises, X];
      const augmentedProblem: DiscoveryProblem = {
        id: `${problem.id}_augmented_${X.replace(/[^A-Za-z0-9]/g, '_')}`,
        premises: augmentedPremises,
        conclusion: problem.conclusion,
        level: problem.level
      };

      // Run the full discovery pipeline on the augmented problem. This may
      // promote helper techniques (e.g., symmetric ELIM) that engine.attempt
      // alone cannot discover.
      await this.runRound(augmentedProblem);

      // After the augmented runRound, verify the goal is actually reachable
      // by the forward chain with the (possibly newly-promoted) library. We
      // check this with engine.attempt because runRound's `solved` field
      // means "promoted" not "derived" — promotion alone doesn't guarantee
      // the parent goal is reachable.
      const techsAfterAugmented = this.techniqueLibrary.getActiveTechniques();
      const finalCheck = this.reasoningEngine.attempt(
        augmentedPremises,
        problem.conclusion,
        techsAfterAugmented,
        null
      );
      this.costSink?.enumerationStep(finalCheck.combinationsAttempted ?? 0);   // §1.4 observation (no engine effect)

      if (finalCheck.success) {
        this.lastSubgoalTrace[this.lastSubgoalTrace.length - 1].parentResumed = true;
        return {
          problemId: problem.id,
          solved: true,
          newTechniquePromoted: subResult.newTechniquePromoted,
          techniqueId: subResult.techniqueId,
          gapSpec: subResult.gapSpec,
          candidatesGenerated: (subResult.candidatesGenerated ?? 0),
          candidatesVerified: (subResult.candidatesVerified ?? 0),
          combinationsAttempted: finalCheck.combinationsAttempted ?? 0,
          firstGoalReachAt: finalCheck.firstGoalReachAt
        };
      }
    }

    return null;
  }

  /**
   * Identify candidate intermediate sub-goals X for a parent goal G.
   *
   * For each known transformation type, ask: "if X were available, what single
   * fact X would let some known transformation produce G?" That X is a
   * subgoal candidate.
   *
   * Coverage (depth=1):
   *   • DETACHMENT: premise is X→G; missing antecedent X.
   *   • ELIMINATION: premise is Y∨G or G∨Y AND ¬Y is present; if disjunction
   *     missing, missing is the disjunction. (When ¬Y missing, no clean
   *     "single missing fact" — skip.)
   *   • CASE_ANALYSIS: premises include X∨Y AND X→Z, Y→Z (Z=G). All present?
   *     Then this isn't a gap. If only X→G or Y→G missing, that's the
   *     intermediate. Implementation-wise: skip (rare and complex; use Path B).
   *   • COMPOSITION: G is implication X→Z; premise has Y→Z; missing X→Y.
   *     Skip (depth=1 doesn't reach there cleanly).
   *
   * Strict bound: returns at most ~10 candidates; caller slices to 3.
   */
  private identifySubgoalCandidates(goal: string, premises: string[]): string[] {
    const candidates: string[] = [];

    // (a) DETACHMENT inversion: for each premise that is `X→goal`, add X.
    // Strict: consequent must equal goal exactly (no sub-form unification at
    // this level — that's what gap analyzer handles).
    //
    // Theme A consolidation, QA-014 (2026-04-29). Pre-fix the regex
    // `^(.+?)→(.+)$` was paren-unaware and would mis-split a premise like
    // `(P→Q)→C` (returning ante=`(P` and cons=`Q)→C`). Even when checking
    // cons === goal, the paren-mismatched fragments would never produce a
    // useful subgoal candidate. Uses paren-aware `findTopLevelImplicationSplit`.
    for (const p of premises) {
      const split = findTopLevelImplicationSplit(p);
      if (split && split.cons === goal) {
        candidates.push(split.ant);
      }
    }

    // (b) ELIMINATION inversion: for each negation premise ¬Y, look for a
    // disjunction `Y∨G` or `G∨Y` that would let ELIM fire. If the disjunction
    // is NOT a premise but COULD be derivable, the disjunction is the
    // intermediate.
    for (const p of premises) {
      const negM = p.match(/^¬(.+)$/);
      if (!negM) continue;
      const Y = negM[1].trim();
      // Candidate disjunctions: Y∨goal and goal∨Y.
      const cand1 = `${Y}∨${goal}`;
      const cand2 = `${goal}∨${Y}`;
      // Heuristic: only propose if some premise's structure suggests this
      // disjunction is reachable — e.g., an implication's consequent is the
      // disjunction shape (so DETACHMENT or CASE_ANALYSIS could derive it).
      // We don't enforce reachability here; the sub-pipeline will fail
      // cleanly if it isn't derivable.
      const reachable = premises.some(q => q.includes(cand1) || q.includes(cand2));
      if (reachable) {
        candidates.push(cand1);
        candidates.push(cand2);
      }
    }

    // Deduplicate while preserving order.
    const seen = new Set<string>();
    const out: string[] = [];
    for (const c of candidates) {
      if (!seen.has(c)) { seen.add(c); out.push(c); }
    }
    return out;
  }

  /**
   * Test/probe accessor for the most recent subgoal-extension trace.
   * Empty array if extension didn't fire this round.
   */
  getLastSubgoalTrace(): Array<{
    intermediate: string;
    technique: string;
    subRoundSolved: boolean;
    parentResumed: boolean;
  }> {
    return this.lastSubgoalTrace;
  }

  /**
   * GGMV Stage 1 — Positive-assumption sub-discharge attempt.
   *
   * Returns a `DiscoveryRoundResult` if discharge succeeds AND Z3
   * verifies the implication against the OUTER premises; otherwise
   * returns null (caller falls through to extended REDUCTIO unchanged).
   *
   * Generic implication-introduction. No formula-specific check. Per
   * `core/GGMV_DESIGN_AUDIT.md` §5.1 + `core/VV52_GGMV_STAGE1_IMPLEMENTATION_MAP.md`.
   */
  private async attemptGgmvAssumptionContext(
    problem: DiscoveryProblem,
  ): Promise<DiscoveryRoundResult | null> {
    // Reset trace only at the outermost GGMV call so nested levels
    // append their entries to a single observable trace.
    if (this._ggmvAssumptionDepth === 0) {
      this.lastGgmvTrace = [];
    }

    // Depth budget — fall through gracefully if exceeded.
    if (this._ggmvAssumptionDepth >= this._ggmvAssumptionDepthMax) {
      return null;
    }

    // Goal must be implication-shaped. Paren-aware split.
    const split = findTopLevelImplicationSplit(problem.conclusion);
    if (!split) return null;

    const antecedent = split.ant;
    const consequent = split.cons;
    if (antecedent.length === 0 || consequent.length === 0) return null;

    // Avoid redundant open when antecedent is already a premise.
    if (problem.premises.includes(antecedent)) return null;

    // Open assumption context. Bounds (depth, active count) enforced
    // by ContextLedger. Surface guard if bound exceeded.
    const parentCtxId = this.contextLedger.currentContextId();
    let ctx;
    try {
      ctx = this.contextLedger.openAssumption(parentCtxId, antecedent);
    } catch {
      return null;
    }

    // MAL: ggmv_context_opened
    try {
      defaultMutationAuditLedger.append({
        eventKind: 'candidate_generated',
        surface: 'mle_ranking',
        problemId: problem.id,
        decision: 'ggmv_context_opened',
        reason: `GGMV opened assumption context (depth=${ctx.depth}, parentId=${ctx.parentId ?? 'none'}): ${antecedent}`,
        inputsSummary: {
          contextId: ctx.id,
          parentId: ctx.parentId ?? null,
          assumption: antecedent,
          consequent,
          depth: ctx.depth,
        },
        metrics: { depth: ctx.depth },
        tags: ['ggmv_stage1', 'context_open'],
      });
    } catch { /* MAL best-effort */ }

    let result: DiscoveryRoundResult | null = null;
    try {
      this._ggmvAssumptionDepth++;

      // Recursive inner runRound. Premises = outer + assumption.
      // Goal = consequent. Inner state lives in the recursion frame —
      // no leakage to the outer call's local variables. The inner
      // call's MAL events naturally accumulate in the same
      // defaultMutationAuditLedger (which gives one auditable trail
      // across the whole context tree).
      const innerProblemId = `${problem.id}__ggmv_ctx_${ctx.id}`;
      const innerProblem: DiscoveryProblem = {
        id: innerProblemId,
        premises: [...problem.premises, antecedent],
        conclusion: consequent,
        level: problem.level,
      };

      // MAL: ggmv_inner_attempted (pre-recursion)
      try {
        defaultMutationAuditLedger.append({
          eventKind: 'candidate_generated',
          surface: 'mle_ranking',
          problemId: problem.id,
          decision: 'ggmv_inner_attempted',
          reason: `GGMV inner runRound on consequent (depth=${ctx.depth}): ${consequent}`,
          inputsSummary: { contextId: ctx.id, innerProblemId, consequent },
          metrics: { depth: ctx.depth },
          tags: ['ggmv_stage1', 'inner_attempt'],
        });
      } catch { /* */ }

      const innerResult = await this.runRound(innerProblem);

      if (innerResult.solved) {
        // Synthesize discharge implication via ContextLedger.
        const discharge = this.contextLedger.dischargeAsImplication(ctx.id, consequent);
        const implication = discharge.implication;

        // MAL: ggmv_discharge_attempted
        try {
          defaultMutationAuditLedger.append({
            eventKind: 'candidate_generated',
            surface: 'mle_ranking',
            problemId: problem.id,
            decision: 'ggmv_discharge_attempted',
            reason: `GGMV discharge attempted: ${implication}`,
            inputsSummary: {
              contextId: ctx.id,
              implication,
              assumption: antecedent,
              conclusion: consequent,
            },
            metrics: { depth: ctx.depth },
            tags: ['ggmv_stage1', 'discharge_attempt'],
          });
        } catch { /* */ }

        // Soundness gate — verify against OUTER premises, NOT augmented.
        let verified = false;
        try {
          verified = (await this.domainPack.verifier.verify(problem.premises, implication)).ok;
        } catch {
          verified = false;
        }

        if (verified) {
          // MAL: ggmv_discharge_verified
          try {
            defaultMutationAuditLedger.append({
              eventKind: 'candidate_generated',
              surface: 'verifier',
              problemId: problem.id,
              decision: 'ggmv_discharge_verified',
              reason: `Z3 verified ${problem.premises.length}-premise entailment of: ${implication}`,
              inputsSummary: {
                contextId: ctx.id,
                implication,
                premiseCount: problem.premises.length,
              },
              metrics: { depth: ctx.depth },
              tags: ['ggmv_stage1', 'discharge_verified'],
            });
          } catch { /* */ }

          this.contextLedger.closeContext(ctx.id);

          // MAL: ggmv_context_closed
          try {
            defaultMutationAuditLedger.append({
              eventKind: 'candidate_generated',
              surface: 'mle_ranking',
              problemId: problem.id,
              decision: 'ggmv_context_closed',
              reason: `GGMV context discharged successfully (depth=${ctx.depth})`,
              inputsSummary: { contextId: ctx.id, status: 'closed' },
              metrics: { depth: ctx.depth },
              tags: ['ggmv_stage1', 'context_close'],
            });
          } catch { /* */ }

          this.lastGgmvTrace.push({
            contextId: ctx.id,
            assumption: antecedent,
            conclusion: consequent,
            innerSolved: true,
            verifierAccepted: true,
          });

          // G3b Wheel 3: the discharge is sound (Z3-confirmed) — promote a
          // GENERIC DISCHARGE_IMPLICATION technique so implication-introduction
          // becomes LEARNED, not the VV.52 Option-B solve-only scaffold. Mirror
          // of the Wheel-2 REDUCTIO promotion; closure preserved via try/catch.
          let implTechniqueId: string | undefined = undefined;
          let implPromoted = false;
          try {
            const pr = await this.tryPromoteImplicationIntro(problem);
            if (pr.promoted) { implTechniqueId = pr.techniqueId; implPromoted = pr.newlyPromoted; }
          } catch (err) {
            if (this.config.verbose) {
              console.log(`  ⚠️  [IMPL_INTRO] promotion attempt threw: ${err} — closure preserved`);
            }
          }

          result = {
            problemId: problem.id,
            solved: true,
            newTechniquePromoted: implPromoted,
            techniqueId: implTechniqueId,
            candidatesGenerated: innerResult.candidatesGenerated,
            candidatesVerified: innerResult.candidatesVerified,
            combinationsAttempted: innerResult.combinationsAttempted,
            firstGoalReachAt: innerResult.firstGoalReachAt,
          };
        } else {
          // Discharge rejected by verifier — fail context, fall through.
          this.contextLedger.failContext(ctx.id, 'discharge_unverified');
          try {
            defaultMutationAuditLedger.append({
              eventKind: 'candidate_generated',
              surface: 'verifier',
              problemId: problem.id,
              decision: 'ggmv_context_failed',
              reason: `GGMV discharge rejected by Z3 verifier: ${implication}`,
              inputsSummary: {
                contextId: ctx.id,
                implication,
                failureReason: 'discharge_unverified',
              },
              metrics: { depth: ctx.depth },
              tags: ['ggmv_stage1', 'context_fail', 'verifier_rejected'],
            });
          } catch { /* */ }

          this.lastGgmvTrace.push({
            contextId: ctx.id,
            assumption: antecedent,
            conclusion: consequent,
            innerSolved: true,
            verifierAccepted: false,
          });
        }
      } else {
        // Inner pipeline did not solve — fail context, fall through.
        this.contextLedger.failContext(ctx.id, 'inner_unsolved');
        try {
          defaultMutationAuditLedger.append({
            eventKind: 'candidate_generated',
            surface: 'mle_ranking',
            problemId: problem.id,
            decision: 'ggmv_context_failed',
            reason: `GGMV inner pipeline did not derive consequent (depth=${ctx.depth}): ${consequent}`,
            inputsSummary: {
              contextId: ctx.id,
              consequent,
              failureReason: 'inner_unsolved',
            },
            metrics: { depth: ctx.depth },
            tags: ['ggmv_stage1', 'context_fail', 'inner_unsolved'],
          });
        } catch { /* */ }

        this.lastGgmvTrace.push({
          contextId: ctx.id,
          assumption: antecedent,
          conclusion: consequent,
          innerSolved: false,
          verifierAccepted: false,
        });
      }
    } finally {
      this._ggmvAssumptionDepth--;
    }

    return result;
  }

  /**
   * Test/probe accessor for the most recent GGMV trace across the
   * current top-level runRound's recursion tree. Empty if hook didn't
   * fire. Reset at the outermost GGMV entry point.
   */
  getLastGgmvTrace(): Array<{
    contextId: string;
    assumption: string;
    conclusion: string;
    innerSolved: boolean;
    verifierAccepted: boolean;
  }> {
    return this.lastGgmvTrace;
  }

  /** Test/probe accessor for the per-loop ContextLedger. */
  getContextLedger(): ContextLedger {
    return this.contextLedger;
  }

  // ═══════════════════════════════════════════════════════════════════════
  // VV.59 — FOL universal-instantiation hook (mirror of GGMV Stage 1 above).
  //
  // Per `core/VV59_FOL_UNIVERSAL_INSTANTIATION_MAP.md` Q3, Q7, Q11, Q12.
  // ═══════════════════════════════════════════════════════════════════════

  // ═══════════════════════════════════════════════════════════════════════
  // G3b Wheel 2 — assumption-discharge birth solver and admission boundary.
  //
  // The pieces below synthesize and measure a DISCHARGE_REDUCTIO marker for the
  // birth theorem. The reductio search procedure is substrate. The current
  // generic transform authority cannot adjudicate premise-free proof programs,
  // so library admission refuses pending a reductio-specific authority.
  // ═══════════════════════════════════════════════════════════════════════

  /**
   * Paren-aware negation toggle for reductio (exact mirror of the inline
   * `negateForReductio` in the extended-REDUCTIO hook; QA-015/QA-016). Positive
   * → ¬(wrapped); negated-atom → stripped; negated-compound → outer-stripped.
   */
  private negateForReductioFormula(formula: string): string {
    const f = formula.trim();
    // Only strip the leading ¬ when it scopes the WHOLE formula (top-level
    // NEGATION). For `¬(A∨B)→Y` the top-level connective is →, so the formula is
    // an IMPLICATION whose antecedent merely starts with ¬ — negating it must
    // WRAP, not strip (else the assumption is malformed and the reductio fails to
    // close a valid theorem). Checking the string prefix alone was the bug.
    if (inferFormType(f) === 'NEGATION') {
      const rest = f.slice(1).trim();
      if (rest.length >= 2 && rest[0] === '(' && rest[rest.length - 1] === ')') {
        let d = 0;
        let outerWraps = true;
        for (let i = 0; i < rest.length - 1; i++) {
          if (rest[i] === '(') d++;
          else if (rest[i] === ')') d--;
          if (d === 0) { outerWraps = false; break; }
        }
        if (outerWraps) return rest.slice(1, -1).trim();
      }
      return rest;
    }
    return `¬${wrapIfCompound(f)}`;
  }

  /**
   * SYNCHRONOUS bounded reductio reachability (substrate). Mirrors the extended-
   * REDUCTIO hook loop (assume ¬goal, decompose negation-compounds on empty-
   * premise theorems, forward-chain with existing techniques, discharge if the
   * goal or an (X,¬X) pair appears in sound facts). Returns whether a discharge
   * is REACHABLE — it does NOT establish soundness. The caller MUST Z3-gate via
   * `verify(premises, goal)` before treating a discharge as a solve/promotion.
   * No Z3 inside (keeps it sync for the interpreter's ProofContext).
   */
  /**
   * SUBSTRATE proof-search faculty — derive ⊥ from a seed fact set by bounded
   * saturation. Iterates (decompose-negation-compounds + forward-saturate over
   * the supplied LEARNED techniques + contradiction-pair detection) up to
   * maxDepth, then reports whether some formula and its negation are both
   * derivable.
   *
   * This is the GENERAL refutation faculty, not a reductio recipe: it is
   * goal-agnostic (always "can this fact set reach ⊥?"), contains NO
   * theorem-specific or reductio-specific strategy, and composes whatever is in
   * the technique library (e.g. INVERSION/MT, DETACHMENT) with the structural
   * decomposition substrate (`decomposeNegationCompound`) and the CONTRADICT
   * primitive. It is the same iterated decompose/saturate the hand-coded
   * extended-REDUCTIO scaffold (`runBoundedReductio`) performs, factored out as a
   * reusable substrate search so the EMERGENT discharge path
   * (`attemptEmergentDischargeReductio`) can find the sub-proof by general search
   * rather than a bespoke reductio strategy. Doctrinally this is substrate (proof
   * search, like Z3 / witness enumeration) — the LEARNED layer is the discharge
   * MOVE (DISCHARGE_REDUCTIO) plus the inference techniques this search composes.
   */
  /**
   * Refutation test for a saturated fact set. ⊥ is reached when either:
   *   (a) some formula X and its negation ¬X are both present (direct clash); or
   *   (b) a DISJUNCTION is FULLY REFUTED — every top-level disjunct's negation is
   *       present. Sound: `L1∨…∨Ln` asserts at least one Li holds; if every ¬Li is
   *       derivable, none can, so the set is unsatisfiable. This closes the De
   *       Morgan family (e.g. `¬A∨¬B` with `A` and `B` derivable ⇒ ⊥) without
   *       needing double-negation-introduction or disjunctive case-splitting.
   */
  private factSetHasContradiction(facts: Set<string>): boolean {
    for (const f of facts) {
      const neg = this.negateForReductioFormula(f);
      if (neg !== f && facts.has(neg)) return true;
    }
    for (const f of facts) {
      const disjuncts = flattenTopLevelDisjunction(f);
      if (disjuncts.length >= 2 && disjuncts.every(d => {
        const nd = this.negateForReductioFormula(d);
        return nd !== d && facts.has(nd);
      })) return true;
    }
    return false;
  }

  private saturateForContradiction(seedFacts: string[], techniques: TechniqueTemplate[], maxDepth: number): boolean {
    const SENTINEL = '__EMERGENT_DISCHARGE_PROBE_UNREACHABLE_SENTINEL__';
    let facts: string[] = [...seedFacts];
    // Immediate contradiction already in the seed?
    if (this.factSetHasContradiction(new Set(facts))) return true;
    for (let depth = 0; depth < maxDepth; depth++) {
      const newDecomposed: string[] = [];
      for (const f of facts) {
        for (const d of decomposeNegationCompound(f)) {
          if (!facts.includes(d) && !newDecomposed.includes(d)) newDecomposed.push(d);
        }
      }
      if (newDecomposed.length > 0) facts = [...facts, ...newDecomposed];
      const before = facts.length;
      // attempt() strips proof-structure techniques, so this sub-chain cannot
      // recurse into DISCHARGE_REDUCTIO itself.
      const hyp = this.reasoningEngine.attempt(facts, SENTINEL, techniques);
      this.costSink?.enumerationStep(hyp.combinationsAttempted ?? 0);   // §1.4 observation (no engine effect)
      const soundFacts = new Set<string>([
        ...facts,
        ...(hyp.soundDerivedFacts ?? hyp.derivedFacts ?? []),
      ]);
      facts = Array.from(soundFacts);
      const newChained = facts.length - before;
      if (this.factSetHasContradiction(soundFacts)) return true;
      if (newDecomposed.length === 0 && newChained === 0) break;
    }
    return false;
  }

  private runBoundedReductio(premises: string[], goal: string, techniques: TechniqueTemplate[]): boolean {
    const assumption = this.negateForReductioFormula(goal);
    if (premises.includes(assumption)) return false;
    const useExtendedDecomposition = premises.length === 0;
    const MAX_DEPTH = useExtendedDecomposition ? 3 : 1;
    const SENTINEL = '__REDUCTIO_PROBE_UNREACHABLE_SENTINEL__';
    let augmented: string[] = [...premises, assumption];
    for (let depth = 0; depth < MAX_DEPTH; depth++) {
      const newDecomposed: string[] = [];
      if (useExtendedDecomposition) {
        for (const f of augmented) {
          for (const d of decomposeNegationCompound(f)) {
            if (!augmented.includes(d) && !newDecomposed.includes(d)) newDecomposed.push(d);
          }
        }
      }
      if (newDecomposed.length > 0) augmented = [...augmented, ...newDecomposed];
      const before = augmented.length;
      // attempt() strips proof-structure techniques (Wheel 2 filter) so this
      // sub-chain cannot recurse into DISCHARGE_REDUCTIO itself.
      const hyp = this.reasoningEngine.attempt(augmented, SENTINEL, techniques);
      this.costSink?.enumerationStep(hyp.combinationsAttempted ?? 0);   // §1.4 observation (no engine effect)
      const soundFacts = new Set<string>([
        ...augmented,
        ...(hyp.soundDerivedFacts ?? hyp.derivedFacts ?? []),
      ]);
      augmented = Array.from(soundFacts);
      const newChained = augmented.length - before;
      if (soundFacts.has(goal)) return true;
      // Same refutation test as the emergent path (direct clash OR fully-refuted
      // disjunction) so the program executor + generalization probe agree with
      // what emergent first-discovery promotes.
      if (this.factSetHasContradiction(soundFacts)) return true;
      if (newDecomposed.length === 0 && newChained === 0) break;
    }
    return false;
  }

  /**
   * Build the scoped ProofContext a DISCHARGE_REDUCTIO program executes against.
   * `dischargeReductio` runs the sync bounded reductio (substrate) and returns
   * the goal on reachability; the discovery-loop caller Z3-gates afterwards.
   * `dischargeImplication` is Wheel-3 territory (GGMV) — returns null here.
   */
  private makeReductioProofContext(problem: DiscoveryProblem, techniques: TechniqueTemplate[]): ProofContext {
    return {
      goal: problem.conclusion,
      dischargeReductio: (g: string) =>
        (this.runBoundedReductio(problem.premises, g, techniques) ? g : null),
      dischargeImplication: (_ant: string, _cons: string) => null,
    };
  }

  /**
   * Propositional alpha-rename (atom-letter remap) for the generalization
   * probe. A renamed classical theorem is a theorem iff the original is, so
   * verifying the technique discharges renamed variants proves it generalizes
   * across atom names — i.e. it is NOT memorized to "P,Q,R,S". No answer leak.
   */
  private alphaRenameSequent(problem: DiscoveryProblem): DiscoveryProblem {
    const atomPattern = /\b[A-Z][A-Za-z0-9_]*\b/g;
    const atoms: string[] = [];
    const seen = new Set<string>();
    for (const formula of [...problem.premises, problem.conclusion]) {
      for (const atom of formula.match(atomPattern) ?? []) {
        if (!seen.has(atom)) {
          seen.add(atom);
          atoms.push(atom);
        }
      }
    }
    const pool = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter((atom) => !seen.has(atom));
    while (pool.length < atoms.length) pool.push(`RENAMED_${pool.length}`);
    const subst = new Map(atoms.map((atom, i) => [atom, pool[i]]));
    const rename = (formula: string): string =>
      formula.replace(atomPattern, (atom) => subst.get(atom) ?? atom);
    return {
      ...problem,
      id: `${problem.id}_alpha`,
      premises: problem.premises.map(rename),
      conclusion: rename(problem.conclusion),
    };
  }

  /**
   * G3b Wheel 2 — measure and submit a GENERIC DISCHARGE_REDUCTIO technique.
   *
   * Structurally parallels the VV.91 FOL-instantiation promotion helper. The
   * technique's program is the
   * formula-agnostic `DISCHARGE_REDUCTIO(GOAL)` — ONE technique covers every
   * reductio-provable goal, so every discharge yields an IDENTICAL signature
   * and alpha-dedups to the same id (no per-formula proliferation, AS-5). The
   * program is a proof-structure op, so `attempt()` skips it in the forward
   * chain (byte-identity); reuse goes through the dedicated discharge branch.
   *
   * Honest generalization signal: run the technique's PROGRAM (via a scoped
   * ProofContext) on the goal + alpha-renamed variants and Z3-verify each.
   * Z3 is the soundness gate at promotion AND the discharge was already
   * Z3-verified at the call site. The generic transform renderer cannot
   * adjudicate premise-free discharge programs, so promotion currently
   * refuses after measurement pending a reductio-specific authority.
   */
  private async tryPromoteReductio(
    problem: DiscoveryProblem,
    techniques: TechniqueTemplate[],
  ): Promise<{ promoted: boolean; techniqueId?: string; newlyPromoted: boolean; reason: string }> {
    const program: ProgramExpr = { op: 'DISCHARGE_REDUCTIO', goal: { op: 'GOAL_REF' } };
    const interp = new ProgramInterpreter();

    // Generic, formula-agnostic patterns → one technique covers all reductio
    // discharges; identical signature ⇒ alpha-dedup for free.
    const inputPatterns: PatternTemplate[] = [];
    const outputPattern: PatternTemplate = { type: 'ANY_VAR', variable: 'G' };

    // HONEST generalization probe: execute the DISCHARGE_REDUCTIO program on the
    // goal + alpha-renamed variants under a scoped ProofContext, Z3-verify each.
    const renamed = this.alphaRenameSequent(problem);
    const probes = [problem, renamed].filter((p, i, arr) =>
      arr.findIndex((q) => JSON.stringify([q.premises, q.conclusion])
        === JSON.stringify([p.premises, p.conclusion])) === i);
    let passed = 0;
    let total = 0;
    for (const probeProblem of probes) {
      // Planned probes count before execution. A null/throw is evidence that
      // the claimed reusable program did not generalize, never an excuse to
      // shrink the denominator.
      total++;
      const ctx = this.makeReductioProofContext(probeProblem, techniques);
      let output: string | null = null;
      try { output = interp.execute(program, [], undefined, ctx); } catch { output = null; }
      if (output === null) continue;
      let ok = false;
      try { ok = (await this.domainPack.verifier.verify(probeProblem.premises, output)).ok; } catch { ok = false; }
      if (ok) passed++;
    }
    const generalizationScore = passed / total;

    const candidateRule: CandidateRule = {
      ruleId: `reductio_${problem.id}_${Date.now()}`,
      name: `DISCHARGE_REDUCTIO`,
      sourceGapId: `assumption_discharge_reductio`,
      inputPatterns,
      outputPattern,
      transformation: {
        type: 'UNKNOWN' as TransformationType,
        variableMapping: new Map<string, string>(),
        recipe: { action: 'CONSTRUCT' as const, template: outputPattern, bindings: new Map<string, string>() },
        program,
        programString: interp.programToString(program),
      },
      confidence: 1.0,
      verified: true,
      generalizationTested: true,
      generalizationScore,
      createdAt: Date.now(),
      problemsSolved: [problem.id],
      problemsFailed: [],
    };

    const beforeIds = new Set(this.techniqueLibrary.getActiveTechniques().map(t => t.id));
    // Gate 3 (Z3) sample: original premises entail the goal (already verified
    // at the discharge call site; re-verified here as the promotion gate).
    const sampleProblems = [{ premises: problem.premises, conclusion: problem.conclusion }];
    const promotionResult = await this.techniqueLibrary.promoteCandidate(
      candidateRule,
      generalizationScore,
      problem.id,
      sampleProblems,
      { passed, total },
    );
    const newlyPromoted = promotionResult.promoted
      && promotionResult.techniqueId !== undefined
      && !beforeIds.has(promotionResult.techniqueId);
    if (this.config.verbose) {
      console.log(`  🎓 [REDUCTIO] promoteCandidate promoted=${promotionResult.promoted} id=${promotionResult.techniqueId} newly=${newlyPromoted} genScore=${generalizationScore.toFixed(2)} (${passed}/${total}) — ${promotionResult.reason}`);
    }
    return {
      promoted: promotionResult.promoted,
      techniqueId: promotionResult.techniqueId,
      newlyPromoted,
      reason: promotionResult.reason,
    };
  }

  /**
   * Stage-4 FOL — report the current GENERALIZE_EXISTENTIAL admission status.
   *
   * The birth discharge may be Z3-valid, but the reusable marker has no
   * executable generalization assay. This helper therefore refuses promotion.
   */
  private async tryPromoteExistential(
    problem: DiscoveryProblem,
  ): Promise<{ promoted: boolean; techniqueId?: string; newlyPromoted: boolean; reason: string }> {
    // The birth existential was verified, but GENERALIZE_EXISTENTIAL has no
    // executable proof context/generalization assay yet. Birth correctness is
    // not relabelled as 1/1 transfer evidence.
    const reason = 'Existential discharge solved the birth problem, but reusable program generalization is unmeasured';
    if (this.config.verbose) {
      console.log(`  ⚠️ [FOL-∃] not promoted: ${reason}`);
    }
    return {
      promoted: false,
      techniqueId: undefined,
      newlyPromoted: false,
      reason,
    };
  }

  /**
   * G3b Wheel 3 — report the current DISCHARGE_IMPLICATION admission status.
   *
   * GGMV may solve the birth implication, but the stored marker is not itself
   * executed by the reuse path and therefore has no honest program-transfer
   * evidence. This helper refuses promotion.
   */
  private async tryPromoteImplicationIntro(
    problem: DiscoveryProblem,
  ): Promise<{ promoted: boolean; techniqueId?: string; newlyPromoted: boolean; reason: string }> {
    const program: ProgramExpr = {
      op: 'DISCHARGE_IMPLICATION',
      antecedent: { op: 'GOAL_REF' },
      consequent: { op: 'GOAL_REF' },
    };
    const interp = new ProgramInterpreter();
    const inputPatterns: PatternTemplate[] = [];
    const outputPattern: PatternTemplate = { type: 'ANY_VAR', variable: 'G' };

    void program;
    void interp;
    void inputPatterns;
    void outputPattern;
    // The scaffold proved the birth implication. The stored marker program is
    // not itself executed by the current async GGMV reuse path, so theorem
    // validity cannot be presented as program generalization.
    const reason = 'Implication discharge solved the birth problem, but reusable program execution/generalization is unmeasured';
    if (this.config.verbose) {
      console.log(`  ⚠️ [IMPL_INTRO] not promoted: ${reason}`);
    }
    return {
      promoted: false,
      techniqueId: undefined,
      newlyPromoted: false,
      reason,
    };
  }

  // Stage-4 FOL existential hook (2026-06-13).
  private _folExistentialDepth: number = 0;
  private _folExistentialDepthMax: number = 1;

  /**
   * FOL existential discharge. Closes an existential GOAL `∃x.ψ` by:
   *   1. Existential INSTANTIATION (Skolemization): each existential premise
   *      `∃y.φ` is replaced by `φ[y:=c]` for a fresh ground constant c (an
   *      arbitrary witness name) — feeding ground facts to the sub-derivation.
   *   2. a ground SUB-DERIVATION (one nested runRound, like subgoal extension)
   *      reusing the universal-instantiation hook + MP to derive `ψ[x:=t]` for
   *      some candidate witness t (Skolem constants + free constants).
   *   3. existential GENERALIZATION: `ψ[x:=t]` derivable ⇒ `∃x.ψ` discharged.
   * Soundness: the ORIGINAL theorem `premises ⊢ ∃x.ψ` is Z3-gated independently,
   * so the Skolem search cannot produce an unsound closure. Reusable
   * GENERALIZE_EXISTENTIAL promotion remains refused until its executable
   * transfer assay exists.
   */
  private async attemptFolExistential(
    problem: DiscoveryProblem,
    gapSpec: GapSpec | undefined,
    candidatesGenerated: number,
    candidatesVerified: number,
  ): Promise<DiscoveryRoundResult | null> {
    if (this._folExistentialDepth >= this._folExistentialDepthMax) return null;
    const goalAst = parseFOLFormula(problem.conclusion);
    if (!goalAst || goalAst.kind !== 'exists') return null; // discharge target = ∃ goal

    // Collect used constant names (to mint fresh Skolem witnesses).
    const used = new Set<string>();
    for (const p of problem.premises) { const a = parseFOLFormula(p); if (a) freeConstants(a).forEach(c => used.add(c)); }
    freeConstants(goalAst).forEach(c => used.add(c));
    const pool = 'cdefghkmnstuvw'.split('').filter(x => !used.has(x));
    let pi = 0;
    const freshConst = (): string => { const n = pool[pi++] ?? `sk${pi}`; used.add(n); return n; };

    // Existential instantiation (Skolemize ∃ premises) → augmented ground premises.
    const augmented: string[] = [];
    const skolemWitnesses: string[] = [];
    for (const p of problem.premises) {
      const a = parseFOLFormula(p);
      if (a && a.kind === 'exists') {
        const c = freshConst();
        skolemWitnesses.push(c);
        augmented.push(serializeFormula(substituteTerm(a.body, a.variable, { kind: 'constant', name: c })));
      } else {
        augmented.push(p);
      }
    }

    const v = goalAst.variable;
    const body = goalAst.body;
    const witnesses = Array.from(new Set<string>([...skolemWitnesses, ...used]));

    let dischargeWitness: string | null = null;
    this._folExistentialDepth++;
    try {
      for (const t of witnesses) {
        const subGoal = serializeFormula(substituteTerm(body, v, { kind: 'constant', name: t }));
        let solved = augmented.includes(subGoal);
        if (!solved) {
          const r = await this.runRound({ id: `${problem.id}__exists`, premises: augmented, conclusion: subGoal, level: problem.level });
          solved = r.solved === true;
        }
        if (solved) { dischargeWitness = t; break; }
      }
    } catch {
      dischargeWitness = null;
    } finally {
      this._folExistentialDepth--;
    }
    if (dischargeWitness === null) return null;

    // Soundness gate on the ORIGINAL theorem.
    let verified = false;
    try { verified = (await this.domainPack.verifier.verify(problem.premises, problem.conclusion)).ok; } catch { verified = false; }
    if (!verified) return null;

    let promotedNew = false;
    let techId: string | undefined;
    try {
      const pr = await this.tryPromoteExistential(problem);
      if (pr.promoted) { promotedNew = pr.newlyPromoted; techId = pr.techniqueId; }
    } catch { /* closure preserved regardless */ }

    if (this.config.verbose) {
      console.log(`  ✓ [FOL-∃] discharged ${problem.conclusion} (witness ${dischargeWitness}; Skolem ${skolemWitnesses.join(',') || 'none'}); Z3-verified${promotedNew ? `; promoted ${techId}` : ''}`);
    }
    return {
      problemId: problem.id,
      solved: true,
      newTechniquePromoted: promotedNew,
      techniqueId: techId,
      gapSpec,
      candidatesGenerated,
      candidatesVerified,
      combinationsAttempted: undefined,
      firstGoalReachAt: undefined,
    };
  }

  private async attemptFolUniversalInstantiation(
    problem: DiscoveryProblem,
  ): Promise<DiscoveryRoundResult | null> {
    // Reset trace only at the outermost hook entry so nested levels
    // append into one observable trace per top-level runRound.
    if (this._folInstantiationDepth === 0) {
      this.lastFolInstantiationTrace = [];
    }

    // Legacy technique-only mode disables the hook's augmentation path. A FOL
    // cell can then close only through an independently supplied active
    // INSTANTIATE_UNIVERSAL entry; the generic admission authority cannot mint
    // one from this hook.
    if (this._folInstantiationTechniqueOnlyMode) {
      return null;
    }

    // Depth budget — fall through if exceeded.
    if (this._folInstantiationDepth >= this._folInstantiationDepthMax) {
      return null;
    }

    // Fast pre-filter: skip the hook entirely if NO premise contains a
    // ∀-prefixed FOL formula. This is the propositional-backcompat
    // guard — propositional cells never enter the hook body.
    if (!hasUniversalPremise(problem.premises)) {
      return null;
    }

    // Enumerate candidates via the pure recipe module.
    const diagnostic = enumerateUniversalInstantiations(
      problem.premises,
      problem.conclusion,
    );

    // No candidates → emit MAL event with reason, fall through.
    if (diagnostic.candidates.length === 0) {
      try {
        defaultMutationAuditLedger.append({
          eventKind: 'candidate_generated',
          surface: 'mle_ranking',
          problemId: problem.id,
          decision: 'fol_instantiation_no_candidates',
          reason: `FOL universal-instantiation produced no candidates: ${diagnostic.noCandidatesReason ?? 'unknown'}`,
          inputsSummary: {
            forallPremiseCount: diagnostic.forallPremiseCount,
            witnessCount: diagnostic.witnessesFound.length,
            skippedCount: diagnostic.skippedPremises.length,
            reason: diagnostic.noCandidatesReason ?? null,
          },
          tags: ['fol_instantiation', 'no_candidates'],
        });
      } catch { /* MAL best-effort */ }
      return null;
    }

    // Try each candidate in order. First verified discharge wins.
    let result: DiscoveryRoundResult | null = null;

    try {
      this._folInstantiationDepth++;

      for (const candidate of diagnostic.candidates) {
        this.costSink?.enumerationStep();   // §1.4 observation: one candidate considered (no engine effect)
        // Open InstantiationContext via the ledger (no parent ID at
        // the top level — Stage 1 doesn't nest inside GGMV's
        // AssumptionContext stack).
        let ctxId: string;
        try {
          const ctx = this.contextLedger.openInstantiation(
            undefined,
            candidate.sourcePremise,
            candidate.boundVariable,
            candidate.witness,
            candidate.instantiatedFormula,
          );
          ctxId = ctx.id;
        } catch {
          // Per-loop cap exceeded → stop trying further candidates.
          break;
        }

        // MAL: fol_instantiation_context_opened
        try {
          defaultMutationAuditLedger.append({
            eventKind: 'candidate_generated',
            surface: 'mle_ranking',
            problemId: problem.id,
            decision: 'fol_instantiation_context_opened',
            reason: `FOL instantiation context opened: ${candidate.sourcePremise} ⊕ ${candidate.witness} → ${candidate.instantiatedFormula}`,
            inputsSummary: {
              contextId: ctxId,
              sourcePremise: candidate.sourcePremise,
              boundVariable: candidate.boundVariable,
              witness: candidate.witness,
              instantiatedFormula: candidate.instantiatedFormula,
            },
            tags: ['fol_instantiation', 'context_open'],
          });
        } catch { /* */ }

        // MAL: fol_instantiation_generated (substitution result)
        try {
          defaultMutationAuditLedger.append({
            eventKind: 'candidate_generated',
            surface: 'mle_ranking',
            problemId: problem.id,
            decision: 'fol_instantiation_generated',
            reason: `Substituted ${candidate.boundVariable}:=${candidate.witness} into ${candidate.sourcePremise}`,
            inputsSummary: {
              contextId: ctxId,
              sourcePremise: candidate.sourcePremise,
              witness: candidate.witness,
              instantiatedFormula: candidate.instantiatedFormula,
            },
            tags: ['fol_instantiation', 'generated'],
          });
        } catch { /* */ }

        // Already-present guard: if the instantiated formula is
        // already in the premise set, augmentation is a no-op —
        // skip the recursive call but still emit a MAL trace so
        // the audit chain is complete.
        if (problem.premises.includes(candidate.instantiatedFormula)) {
          this.contextLedger.failInstantiation(ctxId, 'instantiation_already_premise');
          this.lastFolInstantiationTrace.push({
            contextId: ctxId,
            sourcePremise: candidate.sourcePremise,
            boundVariable: candidate.boundVariable,
            witness: candidate.witness,
            instantiatedFormula: candidate.instantiatedFormula,
            innerSolved: false,
            verifierAccepted: false,
          });
          continue;
        }

        // Construct inner problem with augmented premises.
        const innerProblemId = `${problem.id}__fol_inst_ctx_${ctxId}`;
        const innerProblem: DiscoveryProblem = {
          id: innerProblemId,
          premises: [...problem.premises, candidate.instantiatedFormula],
          conclusion: problem.conclusion,
          level: problem.level,
        };

        // MAL: fol_instantiation_attempted (pre-recursion)
        try {
          defaultMutationAuditLedger.append({
            eventKind: 'candidate_generated',
            surface: 'mle_ranking',
            problemId: problem.id,
            decision: 'fol_instantiation_attempted',
            reason: `FOL inner runRound with augmented premises (+${candidate.instantiatedFormula})`,
            inputsSummary: {
              contextId: ctxId,
              innerProblemId,
              augmentedPremiseCount: innerProblem.premises.length,
              conclusion: problem.conclusion,
            },
            tags: ['fol_instantiation', 'attempt'],
          });
        } catch { /* */ }

        const innerResult = await this.runRound(innerProblem);

        if (!innerResult.solved) {
          // Inner pipeline didn't derive the goal. Fail context, try next.
          this.contextLedger.failInstantiation(ctxId, 'inner_unsolved');
          try {
            defaultMutationAuditLedger.append({
              eventKind: 'candidate_generated',
              surface: 'mle_ranking',
              problemId: problem.id,
              decision: 'fol_instantiation_context_failed',
              reason: `FOL inner pipeline did not derive goal with augmentation ${candidate.instantiatedFormula}`,
              inputsSummary: {
                contextId: ctxId,
                failureReason: 'inner_unsolved',
                instantiatedFormula: candidate.instantiatedFormula,
              },
              tags: ['fol_instantiation', 'context_fail', 'inner_unsolved'],
            });
          } catch { /* */ }

          this.lastFolInstantiationTrace.push({
            contextId: ctxId,
            sourcePremise: candidate.sourcePremise,
            boundVariable: candidate.boundVariable,
            witness: candidate.witness,
            instantiatedFormula: candidate.instantiatedFormula,
            innerSolved: false,
            verifierAccepted: false,
          });
          continue;
        }

        // Inner solved. Soundness gate: verify the ORIGINAL problem
        // (NOT the augmented one) — Z3 must confirm that the
        // original premises (including the ∀ formula) entail the
        // goal directly. The VV.57 Z3 bridge handles ∀ premises
        // natively via `ctx.ForAll`. This is the gate that prevents
        // a spurious inner solve (e.g., if augmentation accidentally
        // introduced a too-strong fact) from leaking out.
        let verifierAccepted = false;
        try {
          verifierAccepted = (await this.domainPack.verifier.verify(problem.premises, problem.conclusion)).ok;
        } catch {
          verifierAccepted = false;
        }

        if (verifierAccepted) {
          this.contextLedger.closeInstantiation(ctxId);

          try {
            defaultMutationAuditLedger.append({
              eventKind: 'candidate_generated',
              surface: 'verifier',
              problemId: problem.id,
              decision: 'fol_instantiation_verified',
              reason: `Z3 verified original ${problem.premises.length}-premise entailment of ${problem.conclusion}`,
              inputsSummary: {
                contextId: ctxId,
                instantiatedFormula: candidate.instantiatedFormula,
                premiseCount: problem.premises.length,
                conclusion: problem.conclusion,
              },
              tags: ['fol_instantiation', 'verified'],
            });
          } catch { /* */ }

          try {
            defaultMutationAuditLedger.append({
              eventKind: 'candidate_generated',
              surface: 'mle_ranking',
              problemId: problem.id,
              decision: 'fol_instantiation_context_closed',
              reason: `FOL instantiation context discharged successfully via witness ${candidate.witness}`,
              inputsSummary: { contextId: ctxId, status: 'closed' },
              tags: ['fol_instantiation', 'context_close'],
            });
          } catch { /* */ }

          this.lastFolInstantiationTrace.push({
            contextId: ctxId,
            sourcePremise: candidate.sourcePremise,
            boundVariable: candidate.boundVariable,
            witness: candidate.witness,
            instantiatedFormula: candidate.instantiatedFormula,
            innerSolved: true,
            verifierAccepted: true,
          });

          // VV.91 Chunk 2 (G3a spike): on a Z3-verified discharge, ALSO emit an
          // INSTANTIATE_UNIVERSAL CandidateRule and route it through the standard
          // promoteCandidate gates (Z3 formal verification + regression +
          // alpha-dedup). This makes universal instantiation a discoverable/
          // promotable LIBRARY technique — superseding the VV.59 Option-B
          // "solve-only, promotion deferred" decision. Closure is preserved
          // unconditionally: promotion is wrapped in try/catch and never affects
          // `solved: true`. The augmentation path still fires (default-safe per
          // Q8), so default closure is never reduced.
          let folTechniqueId: string | undefined = undefined;
          let folNewlyPromoted = false;
          try {
            const promo = await this.tryPromoteFolInstantiation(
              problem,
              candidate,
              diagnostic.witnessesFound,
            );
            folTechniqueId = promo.techniqueId;
            folNewlyPromoted = promo.newlyPromoted;
          } catch (err) {
            // Promotion failure must NEVER break closure.
            if (this.config.verbose) {
              console.log(`  ⚠️  [FOL_INSTANTIATION] promotion attempt threw: ${err} — closure preserved`);
            }
          }

          result = {
            problemId: problem.id,
            solved: true,
            newTechniquePromoted: folNewlyPromoted,
            techniqueId: folTechniqueId,
            candidatesGenerated: innerResult.candidatesGenerated,
            candidatesVerified: innerResult.candidatesVerified,
            combinationsAttempted: innerResult.combinationsAttempted,
            firstGoalReachAt: innerResult.firstGoalReachAt,
          };
          break;  // First verified discharge wins.
        }

        // Verifier rejected → fail context, try next.
        this.contextLedger.failInstantiation(ctxId, 'verifier_rejected');
        try {
          defaultMutationAuditLedger.append({
            eventKind: 'candidate_generated',
            surface: 'verifier',
            problemId: problem.id,
            decision: 'fol_instantiation_rejected',
            reason: `Z3 rejected original entailment after inner-solve via instantiation ${candidate.instantiatedFormula}`,
            inputsSummary: {
              contextId: ctxId,
              instantiatedFormula: candidate.instantiatedFormula,
              failureReason: 'verifier_rejected',
            },
            tags: ['fol_instantiation', 'verifier_rejected'],
          });
        } catch { /* */ }

        this.lastFolInstantiationTrace.push({
          contextId: ctxId,
          sourcePremise: candidate.sourcePremise,
          boundVariable: candidate.boundVariable,
          witness: candidate.witness,
          instantiatedFormula: candidate.instantiatedFormula,
          innerSolved: true,
          verifierAccepted: false,
        });
      }
    } finally {
      this._folInstantiationDepth--;
    }

    return result;
  }

  /**
   * VV.91 Chunk 2 (G3a spike): measure universal instantiation and submit it to
   * the standard library boundary. On a Z3-verified discharge, build a GENERIC
   * INSTANTIATE_UNIVERSAL CandidateRule (Path B) and route it through
   * `promoteCandidate`. The generic propositional transform authority cannot
   * adjudicate FORALL fragments, so this currently refuses pending a
   * FOL-specific admission authority. A successful return must therefore not
   * be assumed until that authority exists.
   *
   * The technique is FORMULA-AGNOSTIC: inputPatterns [FORALL_VAR, ATOM_VAR]
   * match ANY (∀-formula, ground-atom) pair, and the program substitutes the
   * witness constant. ONE technique therefore covers all universals — so
   * alpha-variant and different-predicate discharges produce an IDENTICAL
   * signature and dedup to the SAME id (no per-formula proliferation). The
   * FORALL-gated input pattern keeps propositional matching/regression
   * byte-identical (input slot 0 needs a FORALL fact, which propositional
   * problems never have).
   *
   * Soundness: the discharge was already Z3-verified at the call site; Gate 3
   * re-verifies the sample entailment via Z3; the generalization signal is an
   * HONEST multi-witness probe that runs the technique's ACTUAL program and
   * Z3-verifies each output (existing problem constants only — NO synthesis).
   */
  private async tryPromoteFolInstantiation(
    problem: DiscoveryProblem,
    candidate: { sourcePremise: string; boundVariable: string; witness: string; instantiatedFormula: string },
    witnesses: readonly string[],
  ): Promise<{ promoted: boolean; techniqueId?: string; newlyPromoted: boolean; reason: string }> {
    const program: ProgramExpr = {
      op: 'INSTANTIATE_UNIVERSAL',
      forall: { inputIndex: 0 },
      witness: { inputIndex: 1 },
    };
    const interp = new ProgramInterpreter();
    const programString = interp.programToString(program);

    // Generic, formula-agnostic patterns → one technique covers all universals,
    // and every discharge yields an IDENTICAL signature (alpha-dedup for free).
    const inputPatterns: PatternTemplate[] = [
      { type: 'FORALL_VAR' },                  // input 0: any ∀ formula (→ FormType FORALL)
      { type: 'ATOM_VAR', variable: 'W' },     // input 1: any ground atom/predicate (witness source)
    ];
    const outputPattern: PatternTemplate = { type: 'ANY_VAR', variable: 'OUT' };

    // HONEST generalization signal: run the technique's PROGRAM on each
    // already-present witness constant and Z3-verify the output is entailed by
    // the ∀ premise alone. No fresh/synthesized constants. passRate is real.
    let passed = 0;
    let total = 0;
    const seenOutputs = new Set<string>();
    for (const w of witnesses.slice(0, 4)) {
      total++;
      let output: string | null = null;
      try {
        output = interp.execute(program, [candidate.sourcePremise, w]);
      } catch { output = null; }
      if (!output || seenOutputs.has(output)) continue;
      seenOutputs.add(output);
      let ok = false;
      try { ok = (await this.domainPack.verifier.verify([candidate.sourcePremise], output)).ok; } catch { ok = false; }
      if (ok) passed++;
    }
    const generalizationScore = total > 0 ? passed / total : 0;

    const candidateRule: CandidateRule = {
      ruleId: `folInst_${problem.id}_${Date.now()}`,
      name: `INSTANTIATE_UNIVERSAL`,
      sourceGapId: `fol_instantiation`,
      inputPatterns,
      outputPattern,
      transformation: {
        type: 'UNKNOWN' as TransformationType,
        variableMapping: new Map<string, string>(),
        recipe: { action: 'CONSTRUCT' as const, template: outputPattern, bindings: new Map<string, string>() },
        // Path B: this is what actually executes via ProgramInterpreter.
        program,
        programString,
      },
      confidence: 1.0,            // Z3 verifier accepted the discharge
      verified: true,             // Z3 confirmed valid at the call site
      generalizationTested: true,
      generalizationScore,
      createdAt: Date.now(),
      problemsSolved: [problem.id],
      problemsFailed: [],
    };

    // Snapshot existing ids so we can distinguish discovery (NEW id) from
    // dedup/merge (EXISTING id → reuse, AS-5).
    const beforeIds = new Set(this.techniqueLibrary.getActiveTechniques().map(t => t.id));

    // Gate 3 (Z3 formal verification) sample: the ∀ premise entails the
    // instantiated formula. Z3 is the soundness gate.
    const sampleProblems = [{
      premises: [candidate.sourcePremise],
      conclusion: candidate.instantiatedFormula,
    }];

    const promotionResult = await this.techniqueLibrary.promoteCandidate(
      candidateRule,
      generalizationScore,
      problem.id,
      sampleProblems,
      { passed, total },
    );

    const newlyPromoted = promotionResult.promoted
      && promotionResult.techniqueId !== undefined
      && !beforeIds.has(promotionResult.techniqueId);

    if (this.config.verbose) {
      console.log(`  🎓 [FOL_INSTANTIATION] promoteCandidate promoted=${promotionResult.promoted} id=${promotionResult.techniqueId} newly=${newlyPromoted} genScore=${generalizationScore.toFixed(2)} (${passed}/${total}) — ${promotionResult.reason}`);
    }

    return {
      promoted: promotionResult.promoted,
      techniqueId: promotionResult.techniqueId,
      newlyPromoted,
      reason: promotionResult.reason,
    };
  }

  /**
   * Test/probe accessor for the most recent FOL universal-instantiation
   * trace across the current top-level runRound's recursion tree.
   * Empty if hook didn't fire. Reset at the outermost FOL hook entry
   * point (mirror of getLastGgmvTrace).
   */
  getLastFolInstantiationTrace(): Array<{
    contextId: string;
    sourcePremise: string;
    boundVariable: string;
    witness: string;
    instantiatedFormula: string;
    innerSolved: boolean;
    verifierAccepted: boolean;
  }> {
    return this.lastFolInstantiationTrace;
  }

  /**
   * Run the discovery loop on a queue of problems.
   */
  async runQueue(problems: DiscoveryProblem[]): Promise<{
    results: DiscoveryRoundResult[];
    summary: {
      totalProblems: number;
      solved: number;
      newTechniques: number;
      finalLibrarySize: number;
    };
  }> {
    const results: DiscoveryRoundResult[] = [];
    let newTechniques = 0;

    for (const problem of problems) {
      const result = await this.runRound(problem);
      results.push(result);

      if (result.newTechniquePromoted) {
        newTechniques++;
      }
    }

    const solved = results.filter(r => r.solved).length;

    return {
      results,
      summary: {
        totalProblems: problems.length,
        solved,
        newTechniques,
        finalLibrarySize: this.techniqueLibrary.size()
      }
    };
  }

  /**
   * Get the technique library for persistence.
   */
  getLibrary(): TechniqueLibrary {
    return this.techniqueLibrary;
  }

  /**
   * Load a persisted library.
   */
  loadLibrary(snapshot: ReturnType<TechniqueLibrary['export']>): void {
    this.techniqueLibrary.import(snapshot);
  }

  /**
   * VV.83 (decision-affecting judgment, Option A) — install a FROZEN Ledger
   * judgment snapshot for cross-run ordering bias. Called once at run start by
   * the persistence wrapper (which loads Ledger events + derives the records).
   * Wires the snapshot to the MAIN reasoning engine ONLY — the generalization-
   * test harness engine is never judgment-affected. The bias activates only
   * when `config.judgment === true` AND records are present AND `pathBiasK > 0`.
   * Read-only on `records`; no Technique/library mutation. Deterministic.
   */
  loadJudgmentSnapshot(records: TechniqueJudgmentRecord[]): void {
    const map = new Map<string, TechniqueJudgmentRecord>();
    for (const r of records) map.set(r.techniqueKey, r);
    this.reasoningEngine.setJudgmentSnapshot(this.config.judgment === true, map);
  }

  /**
   * VV.71 Phase 2 (2026-05-19) — expose the loop's RNG state for persistence
   * snapshot. Pair with `setRNGState` for deterministic resume.
   *
   * Pre-VV.71: `this.rng` was private with no public accessor. Persistence-
   * layer save/load could capture the runner-level RNG (which poc_runner.ts
   * already does at lines 321 / 378) but could not capture the loop's
   * internal RNG (which is constructed in the loop's own constructor at
   * line 3048 from `this.config.seed`). On resume, the runner-RNG was
   * restored but the loop-RNG always started fresh from seed — breaking
   * deterministic-replay guarantees for any decision-path that consults
   * the loop's RNG (SPR throttle, EUCE exploration rescue).
   *
   * Post-VV.71: `getRNGState()` + `setRNGState()` close that gap. The
   * persistence wrapper (`src/run/persistent_runner.ts`) snapshots BOTH the
   * runner-RNG and the loop-RNG, restores BOTH on resume. V5 deterministic-
   * resume validation (VV.73) verifies the contract end-to-end.
   *
   * Per `core/VV71_PERSISTENCE_PHASE1_SPINE_MAP.md` Q6 + the VV.70 audit's
   * "single critical gap" finding (§1).
   */
  getRNGState(): RNGState {
    return this.rng.getState();
  }

  /**
   * VV.71 Phase 2 (2026-05-19) — restore the loop's RNG state from a
   * persisted snapshot. Pair with `getRNGState` for deterministic resume.
   * See `getRNGState` for full rationale.
   */
  setRNGState(state: RNGState): void {
    this.rng.setState(state);
  }

  /**
   * TEST HOOK — expose the internal FailureMemorySystem for Phase B validation
   * tests (`tests/phase_b_reentry.test.ts`). Lets a test inject a rejection
   * as if a GGMV block had fired, without having to construct the full library
   * + CE + goal state required to force the real block path. Not for runtime use.
   */
  public _getFailureMemoryForTesting(): FailureMemorySystem {
    return this.failureMemory;
  }

  /**
   * TEST HOOK — expose captureContextVector() so tests can log rejections with
   * the exact state vector runRound would have captured. Not for runtime use.
   */
  public _captureContextVectorForTesting(): ContradictionVectorSnapshot {
    return this.captureContextVector();
  }

  /**
   * Capture a snapshot of the current contradiction-vector state for the
   * FailureMemory log / state-shift detection (Phase B / OI-ECN-065).
   */
  private captureContextVector(): ContradictionVectorSnapshot {
    return {
      contradictionEntropy: this.pressureRegulator.getContradictionEntropy(),
      contradictionCount: this.contradictionEngine.getContradictions().length,
      libraryTechniqueCount: this.techniqueLibrary.getActiveTechniques().length,
      activeGoalId: 'system_integrity'
    };
  }

  /**
   * Run maintenance tasks — Phase B (OI-ECN-065) re-entry engine.
   *
   * Captures current system state, asks FailureMemory for rejections whose
   * stored state has materially diverged, and actually requeues them through
   * runRound (not just logs). Called by poc_runner at state-change moments
   * (between levels, after technique promotions).
   *
   * Returns per-problem requeue outcomes so the runner can update its own
   * solved/failed bookkeeping.
   */
  public async runMaintenance(): Promise<Array<{
    problemId: string;
    solved: boolean;
    newTechniquePromoted: boolean;
  }>> {
    // L6 instrumentation (OI-ECN-067): disableReentry flag makes this a no-op
    // for ablation runs that isolate first-try discovery from re-entry contribution.
    if (this.config.disableReentry) {
      if (this.config.verbose) {
        console.log(`  ⏸  [Maintenance] skipped (disableReentry flag set — L6 ablation)`);
      }
      return [];
    }

    const current = this.captureContextVector();
    const reEntries = this.failureMemory.checkForReentry(current);

    if (reEntries.length === 0) {
      return [];
    }

    if (this.config.verbose) {
      console.log(`  ♻️  [Maintenance] State shift detected — requeuing ${reEntries.length} blocked problem(s)`);
    }

    const outcomes: Array<{ problemId: string; solved: boolean; newTechniquePromoted: boolean }> = [];

    for (const entry of reEntries) {
      if (!entry.problemRef) continue; // checkForReentry guarantees this, defensive
      if (this.config.verbose) {
        console.log(`    ↻ Re-attempting ${entry.problemRef.id} (originally: ${entry.rejectionReason})`);
      }
      // L6 instrumentation: record re-entry event on the tracer if present.
      // Gets picked up by classifyFailure and reentryInvocations count.
      this.currentTracer?.record({
        kind: 'reentry',
        factsBefore: entry.problemRef.premises,
        factsAfter: entry.problemRef.premises,
        success: false,
        deadEnd: false,
        notes: `reentry_requeue_${entry.problemRef.id}:${entry.rejectionReason}`
      });
      const result = await this.runRound(entry.problemRef as DiscoveryProblem);
      outcomes.push({
        problemId: entry.problemRef.id,
        solved: result.solved,
        newTechniquePromoted: result.newTechniquePromoted
      });
    }

    return outcomes;
  }

  /**
   * Print summary of current state.
   */
  public debugState(): void {
    console.log(`\n=== ECN STATE ===`);
    console.log(`Contradictions: ${this.contradictionEngine.getContradictions().length}`);
    console.log(`Entropy: ${this.pressureRegulator.getContradictionEntropy().toFixed(2)}`);
    console.log(`Goals: 1 (System Integrity)`);
    console.log(`Failure Log: ${this.failureMemory.getLogSize()}`);
    console.log(`Example Contradiction: None`);
    console.log(`=================\n`);
  }

  /**
   * Phase 3-B (OI-ECN-067, 2026-04-18): attempt to synthesize a compression
   * rule after a successful long-chain solve. Builds a synthetic "gap" where
   * inputs = all problem premises and output = the conclusion, then asks the
   * mutator to enumerate direct-derivation programs.
   *
   * Bounded by compressionBudget (max candidates enumerated). Uses existing
   * generalization + EUCE gates. If a candidate qualifies, promotes it as
   * an ALTERNATIVE technique (library stores alongside existing rules;
   * no overwrite).
   *
   * Returns { compressed, techniqueId?, newLength? } — newLength is 1 if
   * the compressed rule directly produces the conclusion from premises in
   * a single step (verified by direct execution).
   */
  private async attemptCompression(
    problem: DiscoveryProblem,
    baselineSteps: number
  ): Promise<{ compressed: boolean; techniqueId?: string; newLength?: number; budgetUsed: number; candidatesGenerated: number }> {
    const budget = this.config.compressionBudget ?? 3;

    if (this.config.verbose) {
      console.log(`  🗜  [Compression] Attempting (baseline=${baselineSteps} steps, budget=${budget})`);
    }

    // Build synthetic compression gap — premises as inputs, conclusion as output
    const premiseForms = problem.premises.map(p => this.gapAnalyzer.parseToForm(p));
    const targetForm = this.gapAnalyzer.parseToForm(problem.conclusion);

    // Phase 3-D (2026-04-18): use pattern extractor (unification-in-reverse)
    // to derive a variable-based template from concrete premise forms. This
    // supplies the `variables` array and ATOM_VAR placeholders that the
    // enumerator needs to produce VAR-based programs. Without this step,
    // Phase 3-B compression synthesis failed 0/4 (L-ECN-031).
    const extracted = extractPatternFromForms(premiseForms, targetForm);
    const inputPatterns = extracted.inputPatterns;
    const outputPattern = extracted.outputPattern;

    if (this.config.verbose) {
      console.log(`  🗜  [Compression] Extracted pattern variables=[${extracted.variables.join(', ')}] atomMap=${Array.from(extracted.atomMap.entries()).map(([k, v]) => `${k}→${v}`).join(', ')}`);
    }

    // FormType mapping (FALSUM handled separately; otherwise use mapStructureToFormType)
    const inputTypes = premiseForms.map(f => {
      if (f.type === 'FALSUM') return 'ATOM' as const; // FALSUM not in constraint union; treat as atom sentinel
      return this.gapAnalyzer.mapStructureToFormTypePublic(f);
    });
    let outputType: any = 'ATOM';
    if (targetForm.type === 'FALSUM') outputType = 'FALSUM';
    else outputType = this.gapAnalyzer.mapStructureToFormTypePublic(targetForm);

    const syntheticGap: GapSpec = {
      gapId: `compression_${problem.id}_${Date.now()}`,
      problemId: problem.id,
      availableForms: premiseForms,
      availableRaw: problem.premises,
      targetForm,
      targetRaw: problem.conclusion,
      gapPattern: {
        inputPatterns,
        outputPattern,
        transformationType: 'UNKNOWN',  // use UNKNOWN to avoid polluting named transformation types
        variables: extracted.variables,  // Phase 3-D: now populated by pattern extractor
        constraints: [],
        structuralConstraints: {
          inputTypes,
          outputType,
          relationships: [{ type: 'OUTPUT_MATCHES_INPUT', inputIndex: 0, details: 'compression: output from premise structure' }],
          maxDepth: 3
        }
      },
      confidence: 0.5,
      explanation: `Compression attempt for ${problem.id} (baseline ${baselineSteps} steps, target 1 step)`,
      timestamp: Date.now()
    };

    this.currentTracer?.record({
      kind: 'gap_analysis',
      factsBefore: problem.premises,
      factsAfter: problem.premises,
      candidateCount: 0,
      success: false,
      deadEnd: false,
      notes: `compression_gap_baseline=${baselineSteps}_budget=${budget}`
    });

    // Generate candidates (bounded by budget)
    const candidates = this.targetedMutator.generateCandidates(syntheticGap, budget);
    const candidatesGenerated = candidates.length;

    if (this.config.verbose) {
      console.log(`  🗜  [Compression] Enumerated ${candidatesGenerated} candidate(s)`);
    }

    if (candidatesGenerated === 0) {
      this.currentTracer?.record({
        kind: 'candidate_gen',
        factsBefore: problem.premises,
        factsAfter: problem.premises,
        candidateCount: 0,
        success: false,
        deadEnd: true,
        notes: 'compression_no_candidates_generated'
      });
      return { compressed: false, budgetUsed: 0, candidatesGenerated: 0 };
    }

    // Test each candidate: direct-execution check + generalization
    const techniques = this.techniqueLibrary.getActiveTechniques();
    const { interpreter, usesBindings, unifyPatterns } = require('./primitiveDSL');
    for (const candidate of candidates) {
      this.costSink?.enumerationStep();   // §1.4 observation: one candidate considered (no engine effect)
      // Direct-execution test: does this candidate's program, applied to the
      // ACTUAL premises, produce the ACTUAL conclusion?
      let directlyProducesConclusion = false;
      const program = candidate.transformation?.program;
      if (program) {
        try {
          let bindings;
          if (usesBindings(program)) {
            bindings = unifyPatterns(problem.premises, candidate.inputPatterns);
            if (!bindings) {
              continue;
            }
          }
          const output = interpreter.execute(program, problem.premises, bindings);
          if (output === problem.conclusion) {
            directlyProducesConclusion = true;
          }
        } catch (e) {
          // candidate program doesn't execute on these inputs
        }
      }

      if (!directlyProducesConclusion) {
        if (this.config.verbose) {
          console.log(`  🗜  [Compression] Candidate ${candidate.name} does NOT directly produce conclusion — skip`);
        }
        continue; // not a valid compression — skip generalization test
      }

      if (this.config.verbose) {
        console.log(`  🗜  [Compression] Candidate ${candidate.name} directly produces '${problem.conclusion}' — testing generalization`);
      }

      // Generalization test
      const testSuite = this.generalizationTester.generateTestSuite(
        problem, syntheticGap, this.config.generalizationTestCount
      );
      const genResult = await this.generalizationTester.test(candidate as any, testSuite, techniques, problem);

      if (this.config.verbose) {
        console.log(`  🗜  [Compression] Generalization ${genResult.passed}/${genResult.total} = ${(genResult.passRate * 100).toFixed(0)}%`);
      }

      if (genResult.passRate < this.config.minGeneralizationScore) {
        if (this.config.verbose) {
          console.log(`  🗜  [Compression] Candidate ${candidate.name} direct-produces=true, but generalization ${(genResult.passRate * 100).toFixed(0)}% < ${this.config.minGeneralizationScore * 100}% — skip`);
        }
        continue;
      }

      // Phase 3-D: mark the candidate as verified so promoteCandidate's
      // Gate 1 doesn't reject it. The main discovery loop does this at
      // targetedMutator.ts after its generalization test; we mirror that here.
      this.targetedMutator.markVerified(candidate.ruleId, problem.id);
      this.targetedMutator.updateGeneralizationScore(candidate.ruleId, genResult.passRate);

      // VV.25 IWNF gating on compression candidates per
      // `VV25_FULL_GOVERNANCE_MAPPING.md` §B.2 ("All NEW promotion calls
      // flow through IWNF"). Compression candidates are 'compression' kind,
      // which defaults to approve_direct unless IWNF scores cross floors.
      const compressionIwnf: IwnfDecision = this.noveltyFilter.evaluate({
        candidate,
        candidateKind: 'compression',
        generalizationScore: genResult.passRate,
        existingTechniques: techniques,
        librarySize: techniques.length,
        contradictionEntropy: this.pressureRegulator.getContradictionEntropy(),
        // VV.33: loop-level RSG hint passthrough (escalate-only).
        rsgHint: this.lastRsgHint,
        behavioralDelta: this.lastBehavioralDeltaSummary,
      }, this.thresholdOracle);
      // VV.36: MAL iwnf_evaluated event (compression path).
      defaultMutationAuditLedger.append({
        eventKind: 'iwnf_evaluated',
        surface: 'iwnf',
        problemId: problem.id,
        candidateId: candidate.ruleId,
        decision: compressionIwnf.routing,
        reason: compressionIwnf.reason,
        inputsSummary: {
          candidateKind: 'compression',
          generalizationScore: genResult.passRate,
          librarySize: techniques.length,
        },
        outputsSummary: {
          noveltyScore: compressionIwnf.noveltyScore,
          impactScore: compressionIwnf.impactScore,
          routing: compressionIwnf.routing,
        },
        metrics: {
          noveltyScore: compressionIwnf.noveltyScore,
          impactScore: compressionIwnf.impactScore,
        },
        tags: ['kind_compression', `route_${compressionIwnf.routing}`],
      });
      if (this.config.verbose) {
        console.log(`  🗜  [Compression][IWNF] novelty=${compressionIwnf.noveltyScore.toFixed(2)} impact=${compressionIwnf.impactScore.toFixed(2)} route=${compressionIwnf.routing}`);
      }
      if (compressionIwnf.routing === 'hard_reject') {
        // VV.28: structured contradiction vector for compression IWNF hard-reject.
        const compHardRejectBundle = this.buildContradictionVectorBundle({
          evidence: { preexistingSeverity: 0.7, structurallyIncompatible: true },
          candidateId: candidate.ruleId,
          source: 'iwnf',
          evidenceStrings: [`compression iwnf_hard_reject impact=${compressionIwnf.impactScore.toFixed(2)}`],
        });
        this.failureMemory.routeRejection({
          candidateName: candidate.name,
          candidateRuleId: candidate.ruleId,
          gate: 'iwnf_hard_reject',
          reason: `compression: ${compressionIwnf.reason}`,
          iwnfNoveltyScore: compressionIwnf.noveltyScore,
          iwnfImpactScore: compressionIwnf.impactScore,
          extraTags: ['compression'],
          contradictionVector: compHardRejectBundle.contradictionVector,
          cweDecision: compHardRejectBundle.cweDecision,
          rsgDecision: compHardRejectBundle.rsgDecision,
        });
        continue;
      }
      if (compressionIwnf.routing === 'store_creh') {
        // VV.28: structured contradiction vector for compression IWNF low-impact.
        const compLowImpactBundle = this.buildContradictionVectorBundle({
          evidence: { preexistingSeverity: 0.4 },
          candidateId: candidate.ruleId,
          source: 'iwnf',
          evidenceStrings: [`compression iwnf_low_impact impact=${compressionIwnf.impactScore.toFixed(2)}`],
        });
        this.failureMemory.routeRejection({
          candidateName: candidate.name,
          candidateRuleId: candidate.ruleId,
          gate: 'iwnf_low_impact',
          reason: `compression: ${compressionIwnf.reason}`,
          iwnfNoveltyScore: compressionIwnf.noveltyScore,
          iwnfImpactScore: compressionIwnf.impactScore,
          extraTags: ['compression'],
          contradictionVector: compLowImpactBundle.contradictionVector,
          cweDecision: compLowImpactBundle.cweDecision,
          rsgDecision: compLowImpactBundle.rsgDecision,
        });
        continue;
      }
      if (compressionIwnf.routing === 'hold_fnaz') {
        const compressionQid = this.candidateQuarantine.admit({
          candidate,
          sourceProblemId: problem.id,
          programString: candidate.transformation.programString ?? '',
          currentRound: this.roundCounter,
          candidateKind: 'compression',
          admissionEvidence: {
            sampleProblems: testSuite.slice(0, 5).map((p) => ({
              premises: [...p.premises],
              conclusion: p.conclusion,
            })),
            generalization: { passed: genResult.passed, total: genResult.total },
            // Compression has not passed the full EUCE measurement. Preserve
            // that as unmeasured instead of fabricating the old fixed 0.8.
            euceScore: null,
          },
        });
        if (this.config.verbose) {
          console.log(`  🗜  [Compression][quarantine][admit] ${compressionQid}: ${candidate.name} (${compressionIwnf.reason})`);
        }
        continue;
      }
      // routing === 'approve_direct' → proceed to promoteCandidate

      // Attempt promotion as alternative rule (NOT overwriting existing rules)
      const sampleProblems = testSuite.slice(0, 5).map(p => ({
        premises: p.premises,
        conclusion: p.conclusion
      }));

      const promotionResult = await this.techniqueLibrary.promoteCandidate(
        candidate, genResult.passRate, problem.id, sampleProblems,
        { passed: genResult.passed, total: genResult.total },
        undefined, // EUCE unmeasured on this lane; do not fabricate a score
      );

      if (!promotionResult.promoted) {
        // VV.36: MAL technique_rejected event (compression path).
        defaultMutationAuditLedger.append({
          eventKind: 'technique_rejected',
          surface: 'technique_library',
          problemId: problem.id,
          candidateId: candidate.ruleId,
          decision: 'reject',
          reason: promotionResult.reason ?? 'compression promotion declined',
          tags: ['promote_compression_declined'],
        });
        if (this.config.verbose) {
          console.log(`  🗜  [Compression] Candidate ${candidate.name} failed promotion: ${promotionResult.reason}`);
        }
      }
      if (promotionResult.promoted) {
        // VV.36: MAL technique_promoted event (compression path).
        defaultMutationAuditLedger.append({
          eventKind: 'technique_promoted',
          surface: 'technique_library',
          problemId: problem.id,
          candidateId: candidate.ruleId,
          techniqueId: promotionResult.techniqueId,
          decision: 'accept',
          reason: `compression: reduces ${baselineSteps}→1 steps`,
          inputsSummary: {
            baselineSteps,
            generalizationScore: genResult.passRate,
          },
          outputsSummary: { libSizeAfter: this.techniqueLibrary.getActiveTechniques().length },
          tags: ['promote_compression'],
        });
        if (this.config.verbose) {
          console.log(`  🗜  [Compression] ✅ PROMOTED: ${promotionResult.techniqueId} (reduces ${baselineSteps}→1 steps, generalization ${(genResult.passRate * 100).toFixed(0)}%)`);
        }
        this.currentTracer?.record({
          kind: 'promote',
          factsBefore: problem.premises,
          factsAfter: problem.premises,
          techniqueTried: promotionResult.techniqueId,
          success: true,
          deadEnd: false,
          notes: `compression_promoted:baseline=${baselineSteps}_newlength=1_gen=${(genResult.passRate * 100).toFixed(0)}%`
        });
        return {
          compressed: true,
          techniqueId: promotionResult.techniqueId,
          newLength: 1,
          budgetUsed: candidates.indexOf(candidate) + 1,
          candidatesGenerated
        };
      }
    }

    if (this.config.verbose) {
      console.log(`  🗜  [Compression] No compression rule found (${candidatesGenerated} candidates tried, none qualified)`);
    }
    this.currentTracer?.record({
      kind: 'candidate_gen',
      factsBefore: problem.premises,
      factsAfter: problem.premises,
      candidateCount: candidatesGenerated,
      success: false,
      deadEnd: true,
      notes: `compression_no_qualified:budget=${budget}_tried=${candidatesGenerated}`
    });
    return { compressed: false, budgetUsed: candidatesGenerated, candidatesGenerated };
  }

  /**
   * Print summary of current state.
   */
  printSummary(): void {
    console.log(this.techniqueLibrary.summary());
  }

  /**
   * Get synthesis statistics (enum vs template)
   */
  getSynthesisStats(): { enumSuccesses: number; templateFallbacks: number; totalAttempts: number } {
    return this.targetedMutator.getStats();
  }

  /**
   * Check if running in ENUM_ONLY mode
   */
  isEnumOnly(): boolean {
    return this.targetedMutator.isEnumOnly();
  }

  // ═══════════════════════════════════════════════════════════════
  // Path-B ProgramExpr promotion helpers (Step VV.3 Option A, 2026-05-11 PM)
  //
  // Wraps a verified STRUCTURAL_SYNTHESIS ProgramExpr as a CandidateRule
  // (Path B), runs the existing generalization tester, and submits to
  // techniqueLibrary.promoteCandidate. Skips Gate 3 (formal verification
  // on sample problems) by passing an empty sampleProblems array. Reuses
  // existing parseToForm (gapAnalyzer) for outputPattern construction.
  // Class A wiring per `STRUCTURAL_SYNTHESIS_PROMOTION_FEASIBILITY.md`.
  // ═══════════════════════════════════════════════════════════════
  private async tryPromoteStructuralSynthesisProgram(
    structResult: { program: any; inputs: string[]; reason: string },
    problem: DiscoveryProblem,
    gapSpec: GapSpec,
    localInterp: ProgramInterpreter
  ): Promise<{ promoted: boolean; techniqueId?: string; reason: string; generalizationScore?: number }> {
    // F0 falsifier: if structResult has no inputs, there is nothing to abstract.
    // The program is a pure constant and is not generalizably reusable.
    if (!structResult.inputs || structResult.inputs.length === 0) {
      return { promoted: false, reason: 'F0: structResult.inputs empty (no atoms to abstract)' };
    }

    // Build atom-name → placeholder map in first-appearance order of inputs.
    // Placeholders are alphabet-driven (X, Y, Z, ...) — alphabet-only choice
    // is doctrine-clean (no semantic mapping, no curriculum coupling).
    const placeholderPool = ['X', 'Y', 'Z', 'W', 'V', 'U', 'T', 'S'];
    const atomToPlaceholder = new Map<string, string>();
    let placeholderIdx = 0;
    for (const atomName of structResult.inputs) {
      if (!atomToPlaceholder.has(atomName)) {
        const placeholder = placeholderIdx < placeholderPool.length
          ? placeholderPool[placeholderIdx]
          : `V_${placeholderIdx}`;
        atomToPlaceholder.set(atomName, placeholder);
        placeholderIdx++;
      }
    }

    // Input patterns positionally aligned with structResult.inputs.
    // ProgramExpr's INPUT_REF uses INDEX (not name), so positional order
    // is what binds runtime atoms back to the program. Same atom name
    // appearing twice in inputs → same placeholder → consistent binding.
    const inputPatterns: PatternTemplate[] = structResult.inputs.map(name => ({
      type: 'ATOM_VAR' as const,
      variable: atomToPlaceholder.get(name)
    }));

    // Output pattern from goal's StructuralForm (parseToForm exists on
    // gapAnalyzer; same one upstream gap analysis used).
    const goalForm = this.gapAnalyzer.parseToForm(problem.conclusion);
    const outputPattern = this.formToPatternTemplate(goalForm, atomToPlaceholder);

    const programString = localInterp.programToString(structResult.program);

    const candidate: CandidateRule = {
      ruleId: `structSynth_${problem.id}_${Date.now()}`,
      name: `STRUCTURAL_SYNTHESIS_${problem.id}_${this.techniqueLibrary.getActiveTechniques().length + 1}`,
      sourceGapId: gapSpec.gapId,
      inputPatterns,
      outputPattern,
      transformation: {
        type: 'UNKNOWN' as TransformationType,
        variableMapping: new Map<string, string>(),
        recipe: {
          action: 'CONSTRUCT' as const,
          template: outputPattern,
          bindings: new Map<string, string>()
        },
        // Path B: this is what actually executes via ProgramInterpreter.
        program: structResult.program,
        programString
      },
      confidence: 1.0,                    // Z3 verifier accepted
      verified: true,                     // Z3 confirmed valid
      generalizationTested: false,        // set below
      generalizationScore: 0,             // set below
      createdAt: Date.now(),
      problemsSolved: [problem.id],
      problemsFailed: []
    };

    // Generalization test via existing infrastructure (Path-B-aware per
    // generalizationTester.test temp-technique construction at line 2173).
    const testSuite = this.generalizationTester.generateTestSuite(
      problem, gapSpec, this.config.generalizationTestCount
    );
    const existingTechniques = this.techniqueLibrary.getActiveTechniques();
    const genResult = await this.generalizationTester.test(candidate, testSuite, existingTechniques, problem);

    candidate.generalizationTested = true;
    candidate.generalizationScore = genResult.passRate;

    // F1 falsifier diagnostic: log when generalization fails below threshold
    if (this.config.verbose && genResult.passRate < this.config.minGeneralizationScore) {
      console.log(`  📊 [STRUCTURAL_SYNTHESIS][F1] generalization passRate=${genResult.passRate.toFixed(2)} < minScore=${this.config.minGeneralizationScore.toFixed(2)} — candidate will not promote`);
    }

    // Gate the existing generalization threshold here so the quarantine
    // never sees a candidate the existing gates would have rejected.
    // Preserves the existing promotion-gate semantics — quarantine is an
    // ADDITIONAL holding tier, not a relaxed promotion path.
    if (genResult.passRate < this.config.minGeneralizationScore) {
      return {
        promoted: false,
        reason: `generalization passRate ${genResult.passRate.toFixed(2)} below minScore ${this.config.minGeneralizationScore.toFixed(2)}`,
        generalizationScore: genResult.passRate
      };
    }

    // VV.25 IWNF gating on Path-B ProgramExpr candidates. The candidate
    // has already cleared the existing upstream verification +
    // generalization gates. IWNF decides routing per
    // `VV25_FULL_GOVERNANCE_MAPPING.md` §A.12 + §B.3:
    //   - program_expr default: hold_fnaz (preserves VV.24 behavior).
    //   - approve_direct when novelty + impact both clear thresholds.
    //   - store_creh / hard_reject on sub-threshold scores.
    const iwnfDecision: IwnfDecision = this.noveltyFilter.evaluate({
      candidate,
      candidateKind: 'program_expr',
      generalizationScore: genResult.passRate,
      existingTechniques,
      librarySize: existingTechniques.length,
      contradictionEntropy: this.pressureRegulator.getContradictionEntropy(),
      // VV.33: loop-level RSG hint passthrough (escalate-only).
      rsgHint: this.lastRsgHint,
      behavioralDelta: this.lastBehavioralDeltaSummary,
    }, this.thresholdOracle);
    // VV.36: MAL iwnf_evaluated event (STRUCTURAL_SYNTHESIS Path-B path).
    defaultMutationAuditLedger.append({
      eventKind: 'iwnf_evaluated',
      surface: 'iwnf',
      problemId: problem.id,
      candidateId: candidate.ruleId,
      decision: iwnfDecision.routing,
      reason: iwnfDecision.reason,
      inputsSummary: {
        candidateKind: 'program_expr',
        generalizationScore: genResult.passRate,
        librarySize: existingTechniques.length,
      },
      outputsSummary: {
        noveltyScore: iwnfDecision.noveltyScore,
        impactScore: iwnfDecision.impactScore,
        routing: iwnfDecision.routing,
      },
      metrics: {
        noveltyScore: iwnfDecision.noveltyScore,
        impactScore: iwnfDecision.impactScore,
      },
      tags: ['kind_program_expr', `route_${iwnfDecision.routing}`],
    });
    if (this.config.verbose) {
      console.log(`  🔬 [STRUCTURAL_SYNTHESIS][IWNF] novelty=${iwnfDecision.noveltyScore.toFixed(2)} impact=${iwnfDecision.impactScore.toFixed(2)} route=${iwnfDecision.routing}`);
    }

    switch (iwnfDecision.routing) {
      case 'approve_direct': {
        const sampleProblems = [problem, ...testSuite].slice(0, 5).map((p) => ({
          premises: [...p.premises],
          conclusion: p.conclusion,
        }));
        const promotionResult = await this.techniqueLibrary.promoteCandidate(
          candidate,
          genResult.passRate,
          problem.id,
          sampleProblems,
          { passed: genResult.passed, total: genResult.total },
          undefined,
        );
        // VV.36: MAL technique_promoted/rejected (STRUCTURAL_SYNTHESIS approve_direct path).
        defaultMutationAuditLedger.append({
          eventKind: promotionResult.promoted ? 'technique_promoted' : 'technique_rejected',
          surface: 'technique_library',
          problemId: problem.id,
          candidateId: candidate.ruleId,
          techniqueId: promotionResult.techniqueId,
          decision: promotionResult.promoted ? 'accept' : 'reject',
          reason: promotionResult.reason ?? 'STRUCTURAL_SYNTHESIS IWNF approve_direct',
          inputsSummary: { generalizationScore: genResult.passRate, kind: 'program_expr' },
          outputsSummary: promotionResult.promoted
            ? { libSizeAfter: this.techniqueLibrary.getActiveTechniques().length }
            : { reason: promotionResult.reason },
          tags: [promotionResult.promoted ? 'promote_structural_synthesis' : 'promote_structural_synthesis_declined'],
        });
        if (this.config.verbose) {
          console.log(`  🎓 [STRUCTURAL_SYNTHESIS][IWNF approve_direct] ${promotionResult.promoted ? 'promoted' : 'declined'}: ${promotionResult.reason}`);
        }
        return {
          promoted: !!promotionResult.promoted,
          techniqueId: promotionResult.techniqueId,
          reason: promotionResult.reason,
          generalizationScore: genResult.passRate,
        };
      }

      case 'hold_fnaz': {
        // FNAZ-aligned holding tier (the VV.24 default for Path-B).
        const quarantineId = this.candidateQuarantine.admit({
          candidate,
          sourceProblemId: problem.id,
          programString,
          currentRound: this.roundCounter,
          candidateKind: 'program_expr',
          admissionEvidence: {
            sampleProblems: [problem, ...testSuite].slice(0, 5).map((p) => ({
              premises: [...p.premises],
              conclusion: p.conclusion,
            })),
            generalization: { passed: genResult.passed, total: genResult.total },
            euceScore: null,
          },
        });
        // VV.36: MAL fnaz_admitted (STRUCTURAL_SYNTHESIS path).
        defaultMutationAuditLedger.append({
          eventKind: 'fnaz_admitted',
          surface: 'fnaz',
          problemId: problem.id,
          candidateId: candidate.ruleId,
          decision: 'admit',
          inputsSummary: { candidateKind: 'program_expr', quarantineId },
          tags: ['kind_program_expr', 'fnaz_admit', 'structural_synthesis'],
        });
        if (this.config.verbose) {
          console.log(`  🛡 [STRUCTURAL_SYNTHESIS][quarantine] admitted as ${quarantineId} (TTL=${this.candidateQuarantine.getPolicy().ttl}, graduateAtPasses=${this.candidateQuarantine.getPolicy().graduateAtPasses}, IWNF=${iwnfDecision.reason})`);
        }
        return {
          promoted: false,
          reason: `quarantined as ${quarantineId} (IWNF hold_fnaz)`,
          generalizationScore: genResult.passRate,
        };
      }

      case 'store_creh': {
        // VV.28: structured contradiction vector for Path-B IWNF low-impact.
        const pathBLowImpactBundle = this.buildContradictionVectorBundle({
          evidence: { preexistingSeverity: 0.4 },
          candidateId: candidate.ruleId,
          source: 'iwnf',
          evidenceStrings: [`path-b iwnf_low_impact impact=${iwnfDecision.impactScore.toFixed(2)} novelty=${iwnfDecision.noveltyScore.toFixed(2)}`],
        });
        this.failureMemory.routeRejection({
          candidateName: candidate.name,
          candidateRuleId: candidate.ruleId,
          gate: 'iwnf_low_impact',
          reason: `STRUCTURAL_SYNTHESIS: ${iwnfDecision.reason}`,
          iwnfNoveltyScore: iwnfDecision.noveltyScore,
          iwnfImpactScore: iwnfDecision.impactScore,
          extraTags: ['structural_synthesis', `level_${problem.level}`],
          contradictionVector: pathBLowImpactBundle.contradictionVector,
          cweDecision: pathBLowImpactBundle.cweDecision,
          rsgDecision: pathBLowImpactBundle.rsgDecision,
        });
        return {
          promoted: false,
          reason: `IWNF store_creh: ${iwnfDecision.reason}`,
          generalizationScore: genResult.passRate,
        };
      }

      case 'hard_reject': {
        // VV.28: structured contradiction vector for Path-B IWNF hard-reject.
        const pathBHardRejectBundle = this.buildContradictionVectorBundle({
          evidence: { preexistingSeverity: 0.7, structurallyIncompatible: true },
          candidateId: candidate.ruleId,
          source: 'iwnf',
          evidenceStrings: [`path-b iwnf_hard_reject impact=${iwnfDecision.impactScore.toFixed(2)} novelty=${iwnfDecision.noveltyScore.toFixed(2)}`],
        });
        this.failureMemory.routeRejection({
          candidateName: candidate.name,
          candidateRuleId: candidate.ruleId,
          gate: 'iwnf_hard_reject',
          reason: `STRUCTURAL_SYNTHESIS: ${iwnfDecision.reason}`,
          iwnfNoveltyScore: iwnfDecision.noveltyScore,
          iwnfImpactScore: iwnfDecision.impactScore,
          extraTags: ['structural_synthesis', `level_${problem.level}`],
          contradictionVector: pathBHardRejectBundle.contradictionVector,
          cweDecision: pathBHardRejectBundle.cweDecision,
          rsgDecision: pathBHardRejectBundle.rsgDecision,
        });
        return {
          promoted: false,
          reason: `IWNF hard_reject: ${iwnfDecision.reason}`,
          generalizationScore: genResult.passRate,
        };
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // VV.24 minimal FNAZ/IWNF quarantine — shadow-evaluation + decay
  // + graduation orchestrator. Called from runRound's top, BEFORE
  // the attempt + before any new admissions, so an entry admitted
  // on the same round is not evaluated against its own source
  // problem. See `candidateQuarantine.ts` for the design lineage
  // (FNAZ.evaluate_mutation + FNAZ.promote_if_valid + FNAZ.decay_cycle).
  //
  // Order is load-bearing:
  //   (1) Shadow-evaluate every live entry against the current
  //       problem. Records pass / fail / inapplicable.
  //   (2) failFromShadow() — entries that just failed on a
  //       structurally-applicable case expire IMMEDIATELY. Conservative
  //       per directive: "expire after ... failCount > 0 on a
  //       structurally applicable shadow case."
  //   (3) readyForGraduation() — entries that have accumulated enough
  //       passes and zero fails graduate via the existing
  //       `techniqueLibrary.promoteCandidate` machinery (same 7 gates
  //       the direct-promotion path uses).
  //   (4) decay() — TTL decrement on remaining live entries.
  // ═══════════════════════════════════════════════════════════════
  private async processCandidateQuarantine(problem: DiscoveryProblem): Promise<void> {
    const active = this.candidateQuarantine.getActive();
    if (active.length === 0) return;

    const interpreter = new ProgramInterpreter();
    // VV.30: per-entry latest delta summary, captured during shadow eval.
    // Used as audit payload on failureMemory.routeRejection when the
    // entry exits via expire-on-fail or expire-on-TTL. Map id → summary.
    const deltaSummariesByEntry = new Map<string, BehavioralDeltaSummary>();
    for (const entry of active) {
      // Skip entries admitted on this same round counter — they would
      // trivially shadow-pass against their own source problem.
      if (entry.firstSeenAt >= this.roundCounter && entry.sourceProblemId === problem.id) {
        continue;
      }
      // VV.30: run sandbox once + build trace + compute delta. Outcome
      // projection ('pass' | 'fail' | 'inapplicable') is bit-identical
      // with the pre-VV.30 inline sandbox; the delta is parallel
      // metadata that does NOT alter outcome routing.
      const sandboxResult = await this.sandboxRunner.run(
        entry.candidate,
        { premises: problem.premises, conclusion: problem.conclusion, id: problem.id },
        { verifier: this.techniqueLibrary.getVerificationService() },
      );
      const outcome = projectToShadowOutcome(sandboxResult);
      const trace: BehaviorTrace = this.behaviorTracer.recordFromSandbox(entry.candidate, problem, sandboxResult);
      const delta: BehavioralDelta = this.deltaComparator.compare({
        trace,
        context: this.buildDeltaComparatorContext(entry.outputPattern?.type ?? 'unknown'),
      });
      const deltaSummary = summarizeDelta(delta);
      // Suppress unused-arg lint on the legacy interpreter reference;
      // the runner instantiates its own interpreter to honor the
      // isolation contract. Kept on the loop for back-compat with
      // mid-pass diagnostic probes.
      void interpreter;
      this.candidateQuarantine.recordShadowResult(entry.id, outcome, deltaSummary);
      deltaSummariesByEntry.set(entry.id, deltaSummary);
      // VV.33: surface the latest delta summary to the loop-level
      // steering context. The MOST RECENT shadow run wins; this is
      // intentional ("steering uses what just happened").
      this.lastBehavioralDeltaSummary = deltaSummary;
      // VV.36: MAL — emit 3 events per shadow run:
      // sandbox_trace_recorded + delta_computed + fnaz_shadow_evaluated.
      defaultMutationAuditLedger.append({
        eventKind: 'sandbox_trace_recorded',
        surface: 'sandbox',
        problemId: problem.id,
        candidateId: entry.candidate.ruleId,
        inputsSummary: {
          boundedAbort: sandboxResult.boundedAbort,
          executed: sandboxResult.executed,
          structurallyReaches: sandboxResult.structurallyReaches,
          sound: sandboxResult.sound,
          comboCount: sandboxResult.comboCount,
        },
        metrics: {
          comboCount: sandboxResult.comboCount,
          executionTimeMs: sandboxResult.executionTimeMs,
        },
        tags: [outcome === 'pass' ? 'sandbox_pass' : outcome === 'fail' ? 'sandbox_fail' : 'sandbox_inapplicable'],
      });
      defaultMutationAuditLedger.append({
        eventKind: 'delta_computed',
        surface: 'delta_comparator',
        problemId: problem.id,
        candidateId: entry.candidate.ruleId,
        outputsSummary: { ...deltaSummary },
        metrics: {
          deltaB: deltaSummary.deltaB,
          closureDelta: deltaSummary.closureDelta,
          soundnessDelta: deltaSummary.soundnessDelta,
          contradictionDelta: deltaSummary.contradictionDelta,
          noveltyDelta: deltaSummary.noveltyDelta,
          efficiencyDelta: deltaSummary.efficiencyDelta,
          libraryImpactDelta: deltaSummary.libraryImpactDelta,
          quarantineImpactDelta: deltaSummary.quarantineImpactDelta,
        },
        tags: [`deltaB_${deltaSummary.deltaB >= 0.7 ? 'high' : deltaSummary.deltaB >= 0.4 ? 'mid' : 'low'}`],
      });
      defaultMutationAuditLedger.append({
        eventKind: 'fnaz_shadow_evaluated',
        surface: 'fnaz',
        problemId: problem.id,
        candidateId: entry.candidate.ruleId,
        decision: outcome,
        inputsSummary: {
          candidateKind: entry.candidateKind,
          sourceProblemId: entry.sourceProblemId,
        },
        outputsSummary: {
          shadowOutcome: outcome,
          passCount: entry.passCount,
          failCount: entry.failCount,
          emergentImpactScore: entry.emergentImpactScore,
          ttl: entry.ttl,
        },
        metrics: {
          emergentImpactScore: entry.emergentImpactScore,
          ttl: entry.ttl,
          passCount: entry.passCount,
          failCount: entry.failCount,
        },
        tags: [`kind_${entry.candidateKind}`, `outcome_${outcome}`],
      });
      if (this.config.verbose && outcome !== 'inapplicable') {
        console.log(`  🛡 [quarantine][shadow] ${entry.id} on ${problem.id}: ${outcome} (pass=${entry.passCount}, fail=${entry.failCount}, ttl=${entry.ttl}, deltaB=${deltaSummary.deltaB.toFixed(2)})`);
      }
    }

    // Expire entries that just failed on a structurally-applicable case.
    // VV.25: also route to failureMemory via the structured tag taxonomy.
    // VV.28: attach structured contradiction vector. Shadow failure where
    // a program fired structurally but produced output ≠ goal is
    // best-classified as arity_or_type_mismatch (program produced an
    // output of unexpected shape/arity for the new problem).
    // VV.30: attach BehavioralDelta summary when available.
    const justFailed = this.candidateQuarantine.failFromShadow();
    for (const e of justFailed) {
      // VV.36: MAL — emit fnaz_expired event (shadow-fail path).
      defaultMutationAuditLedger.append({
        eventKind: 'fnaz_expired',
        surface: 'fnaz',
        problemId: problem.id,
        candidateId: e.candidate.ruleId,
        decision: 'expired_on_shadow_fail',
        reason: `passes=${e.passCount} fails=${e.failCount} emergent=${e.emergentImpactScore.toFixed(2)}`,
        inputsSummary: {
          candidateKind: e.candidateKind,
          passCount: e.passCount,
          failCount: e.failCount,
        },
        outputsSummary: { expireReason: 'shadow_fail' },
        metrics: { emergentImpactScore: e.emergentImpactScore },
        tags: [`kind_${e.candidateKind}`, 'expire_shadow_fail'],
      });
      const shadowFailBundle = this.buildContradictionVectorBundle({
        evidence: { preexistingSeverity: 0.6, arityMismatch: true },
        candidateId: e.candidate.ruleId,
        source: 'fnaz_shadow',
        evidenceStrings: [`fnaz_shadow passes=${e.passCount} fails=${e.failCount} emergent=${e.emergentImpactScore.toFixed(2)}`],
      });
      this.failureMemory.routeRejection({
        candidateName: e.candidate.name,
        candidateRuleId: e.candidate.ruleId,
        gate: 'fnaz_shadow_failed',
        reason: `FNAZ shadow eval failed (passes=${e.passCount}, fails=${e.failCount}, emergent=${e.emergentImpactScore.toFixed(2)})`,
        iwnfImpactScore: e.emergentImpactScore,
        extraTags: [`kind_${e.candidateKind}`],
        contradictionVector: shadowFailBundle.contradictionVector,
        cweDecision: shadowFailBundle.cweDecision,
        rsgDecision: shadowFailBundle.rsgDecision,
        behavioralDelta: deltaSummariesByEntry.get(e.id),
      });
      if (this.config.verbose) {
        console.log(`  🛡 [quarantine][expired-fail] ${e.id} (passes=${e.passCount}, fails=${e.failCount}, emergent=${e.emergentImpactScore.toFixed(2)}) — routed to failureMemory(fnaz_shadow_failed) cve=${shadowFailBundle.contradictionVector.type} cwe=${shadowFailBundle.cweDecision.kind} rsg=${shadowFailBundle.rsgDecision.strategyKind}`);
      }
    }

    // Graduate entries that satisfy the pass-threshold.
    const ready = this.candidateQuarantine.readyForGraduation();
    for (const entry of ready) {
      await this.graduateQuarantineEntry(entry);
    }

    // Decay TTL on remaining live entries.
    // VV.25: TTL-expired entries also route to failureMemory.
    // VV.28: attach structured contradiction vector. TTL expiry without
    // graduation = candidate failed to prove itself across the holding
    // window. Best classified as redundant_or_duplicate (recurring
    // inapplicability + no escalation).
    const expiredByTTL = this.candidateQuarantine.decay();
    for (const e of expiredByTTL) {
      // VV.36: MAL — emit fnaz_expired event (TTL path).
      defaultMutationAuditLedger.append({
        eventKind: 'fnaz_expired',
        surface: 'fnaz',
        problemId: problem.id,
        candidateId: e.candidate.ruleId,
        decision: 'expired_on_ttl',
        reason: `ttl exhausted; passes=${e.passCount} fails=${e.failCount} emergent=${e.emergentImpactScore.toFixed(2)}`,
        inputsSummary: {
          candidateKind: e.candidateKind,
          passCount: e.passCount,
          failCount: e.failCount,
        },
        outputsSummary: { expireReason: 'ttl_exhausted' },
        metrics: { emergentImpactScore: e.emergentImpactScore },
        tags: [`kind_${e.candidateKind}`, 'expire_ttl'],
      });
      const ttlExpireBundle = this.buildContradictionVectorBundle({
        evidence: { preexistingSeverity: 0.3, isRecurrent: true },
        candidateId: e.candidate.ruleId,
        source: 'fnaz_expire',
        evidenceStrings: [`fnaz_expire passes=${e.passCount} fails=${e.failCount} emergent=${e.emergentImpactScore.toFixed(2)} ttl_exhausted`],
      });
      this.failureMemory.routeRejection({
        candidateName: e.candidate.name,
        candidateRuleId: e.candidate.ruleId,
        gate: 'fnaz_expired',
        reason: `FNAZ TTL exhausted (passes=${e.passCount}, fails=${e.failCount}, emergent=${e.emergentImpactScore.toFixed(2)})`,
        iwnfImpactScore: e.emergentImpactScore,
        extraTags: [`kind_${e.candidateKind}`],
        contradictionVector: ttlExpireBundle.contradictionVector,
        cweDecision: ttlExpireBundle.cweDecision,
        rsgDecision: ttlExpireBundle.rsgDecision,
        // VV.30: attach the latest delta summary captured during the
        // entry's lifetime, if any. May be missing for entries that
        // never had a structurally-applicable shadow eval.
        behavioralDelta: deltaSummariesByEntry.get(e.id) ?? e.behavioralDeltaSummary,
      });
      if (this.config.verbose) {
        console.log(`  🛡 [quarantine][expired-ttl] ${e.id} (passes=${e.passCount}, fails=${e.failCount}, emergent=${e.emergentImpactScore.toFixed(2)}) — routed to failureMemory(fnaz_expired) cve=${ttlExpireBundle.contradictionVector.type} cwe=${ttlExpireBundle.cweDecision.kind} rsg=${ttlExpireBundle.rsgDecision.strategyKind}`);
      }
    }
  }

  /**
   * Shadow-evaluate one quarantine entry against the incoming problem.
   *
   *   - Inapplicable: program returns null (no binding from inputPatterns
   *     to premises) or execution throws. Conservative per directive
   *     Phase 3: do NOT count as a fail.
   *   - Fail: program executed and produced output, but output is not
   *     structurally equal to the problem's conclusion (would-have-polluted
   *     the fact set with an irrelevant valid output) OR the soundness
   *     check rejected the derivation.
   *   - Pass: program executed, produced output structurally equal to the
   *     conclusion, and (when a verifier is available) the derivation
   *     was confirmed sound.
   *
   * Never adds to `known`, never updates attribution, never alters
   * `techniqueId`, never affects active solving for the current round.
   */
  private async shadowEvaluateQuarantineEntry(
    entry: QuarantineEntry,
    problem: DiscoveryProblem,
    _interpreter: ProgramInterpreter,
  ): Promise<ShadowOutcome> {
    // VV.30: delegate to the standalone Module 8 SandboxRunner. The
    // result is projected back to the legacy ShadowOutcome taxonomy
    // ('pass' | 'fail' | 'inapplicable') so FNAZ callers see
    // bit-identical semantics with the pre-VV.30 inline sandbox:
    //
    //   - !program / threw / null-output / verifier-threw → 'inapplicable'
    //   - !structurallyReaches                            → 'fail'
    //   - sound===false                                   → 'fail'
    //   - otherwise                                       → 'pass'
    //
    // The interpreter argument is preserved on the signature for
    // backward-compat with internal callers; the runner instantiates
    // its own per-run interpreter to honor the isolation contract.
    const result = await this.sandboxRunner.run(
      entry.candidate,
      { premises: problem.premises, conclusion: problem.conclusion, id: problem.id },
      { verifier: this.techniqueLibrary.getVerificationService() },
    );
    return projectToShadowOutcome(result);
  }

  /**
   * Move one entry from quarantine into the active library by invoking
   * the existing `techniqueLibrary.promoteCandidate` machinery. All 7
   * existing promotion gates re-run at graduation time. On success,
   * the entry is marked graduated.
   *
   * If `promoteCandidate` rejects (e.g., duplicate detection finds an
   * existing technique post-quarantine), the entry stays in quarantine
   * and will be re-attempted on the next eligible round — unless TTL
   * expires it first.
   */
  private async graduateQuarantineEntry(entry: QuarantineEntry): Promise<void> {
    const evidence = entry.admissionEvidence;
    if (!evidence || evidence.sampleProblems.length === 0
        || evidence.generalization.total <= 0) {
      if (this.config.verbose) {
        console.log(`  🛡 [quarantine][graduation-refused] ${entry.id}: admission evidence missing or vacuous`);
      }
      return;
    }
    const promotionResult = await this.techniqueLibrary.promoteCandidate(
      entry.candidate,
      evidence.generalization.passed / evidence.generalization.total,
      entry.sourceProblemId,
      evidence.sampleProblems,
      evidence.generalization,
      evidence.euceScore ?? undefined,
    );
    if (promotionResult.promoted) {
      this.candidateQuarantine.markGraduated(entry.id);
      // VV.36: MAL — emit fnaz_graduated + technique_promoted events.
      defaultMutationAuditLedger.append({
        eventKind: 'fnaz_graduated',
        surface: 'fnaz',
        candidateId: entry.candidate.ruleId,
        techniqueId: promotionResult.techniqueId,
        decision: 'graduated',
        inputsSummary: {
          candidateKind: entry.candidateKind,
          passCount: entry.passCount,
          failCount: entry.failCount,
        },
        outputsSummary: { techniqueId: promotionResult.techniqueId },
        metrics: {
          emergentImpactScore: entry.emergentImpactScore,
          passCount: entry.passCount,
          ttlRemaining: entry.ttl,
        },
        tags: [`kind_${entry.candidateKind}`, 'fnaz_graduated'],
      });
      defaultMutationAuditLedger.append({
        eventKind: 'technique_promoted',
        surface: 'technique_library',
        candidateId: entry.candidate.ruleId,
        techniqueId: promotionResult.techniqueId,
        decision: 'accept',
        reason: 'graduated from FNAZ quarantine',
        outputsSummary: {
          libSizeAfter: this.techniqueLibrary.getActiveTechniques().length,
        },
        tags: [`kind_${entry.candidateKind}`, 'promote_via_fnaz'],
      });
      if (this.config.verbose) {
        console.log(`  🛡 [quarantine][graduate] ${entry.id} → ${promotionResult.techniqueId} (passes=${entry.passCount}, ttl-left=${entry.ttl})`);
      }
    } else {
      // VV.36: MAL — emit technique_rejected at graduation declined.
      defaultMutationAuditLedger.append({
        eventKind: 'technique_rejected',
        surface: 'technique_library',
        candidateId: entry.candidate.ruleId,
        decision: 'reject',
        reason: `graduation declined: ${promotionResult.reason}`,
        inputsSummary: {
          candidateKind: entry.candidateKind,
          passCount: entry.passCount,
          failCount: entry.failCount,
        },
        tags: [`kind_${entry.candidateKind}`, 'graduation_declined'],
      });
      if (this.config.verbose) {
        console.log(`  🛡 [quarantine][graduate-declined] ${entry.id}: ${promotionResult.reason}`);
      }
    }
  }

  /**
   * Public accessor for tests + reports. Returns a read-only snapshot of
   * the current quarantine state. Do NOT use for runtime decisions.
   */
  public getCandidateQuarantine(): CandidateQuarantine {
    return this.candidateQuarantine;
  }

  /**
   * VV.28: public accessor for the CWE engine (tests/reports).
   * Do NOT use for runtime decisions in the solver path.
   */
  public getContradictionWhitelistEngine(): ContradictionWhitelistEngine {
    return this.contradictionWhitelistEngine;
  }

  /**
   * VV.28: public accessor for the RSG (tests/reports).
   * Do NOT use for runtime decisions in the solver path.
   */
  public getResolutionStrategyGenerator(): ResolutionStrategyGenerator {
    return this.resolutionStrategyGenerator;
  }

  /**
   * VV.28: build a contradiction-vector + CWE/RSG payload bundle from
   * structured evidence for a rejection site. Encapsulates the
   * contradiction-vector-chain wiring so each rejection site stays
   * a one-line call.
   *
   * Pure metadata — no side effects on the candidate, technique library,
   * or solver state beyond updating `contradictionEngine`'s per-signature
   * frequency counter.
   *
   * **Strict scope**:
   *   - Input is structural evidence (negation flags, arity flags, etc.).
   *   - Output is a vector + CWE + RSG triple passed to routeRejection.
   *   - No problem-source identifiers / seeds / shape-family labels / test-suite identifiers.
   */
  private buildContradictionVectorBundle(input: {
    evidence: ContradictionEvidence;
    candidateId: string;
    techniqueId?: string;
    source: ContradictionVectorSource;
    structuralDepthOverride?: number;
    evidenceStrings?: ReadonlyArray<string>;
  }): {
    contradictionVector: ContradictionVector;
    cweDecision: CweDecisionPayload;
    rsgDecision: RsgDecisionPayload;
  } {
    const vector = this.contradictionEngine.recordContradictionEvidence({
      evidence: input.evidence,
      candidateId: input.candidateId,
      techniqueId: input.techniqueId,
      source: input.source,
      currentRound: this.roundCounter,
      structuralDepthOverride: input.structuralDepthOverride,
      evidenceStrings: input.evidenceStrings,
    });
    const cwe = this.contradictionWhitelistEngine.evaluate(vector);
    const rsg = this.resolutionStrategyGenerator.propose(vector);
    // VV.33: surface the latest RSG strategyKind to the loop-level
    // steering context. The MOST RECENT contradiction-vector emission
    // wins; subsequent steering calls (MLE, IWNF) may consume it.
    // Cast to ResolutionStrategyKind is safe: `rsg.strategyKind` is
    // typed as ResolutionStrategyKind in the RSG module.
    this.lastRsgHint = rsg.strategyKind as ResolutionStrategyKind;
    // VV.36: MAL — emit 3 events per bundle: vector + CWE + RSG.
    defaultMutationAuditLedger.append({
      eventKind: 'contradiction_vector_emitted',
      surface: 'contradiction_engine',
      candidateId: input.candidateId,
      techniqueId: input.techniqueId,
      decision: vector.type,
      inputsSummary: {
        source: input.source,
        evidenceStringCount: input.evidenceStrings?.length ?? 0,
      },
      outputsSummary: {
        type: vector.type,
        severity: vector.severity,
        scope: vector.scope,
        goalSafe: vector.goalSafe,
        frequency: vector.frequency,
        impactScore: vector.impactScore,
      },
      metrics: {
        severity: vector.severity,
        impactScore: vector.impactScore,
        structuralDepth: vector.structuralDepth,
        frequency: vector.frequency,
      },
      tags: [`contradiction_${vector.type}`, `source_${input.source}`],
    });
    defaultMutationAuditLedger.append({
      eventKind: 'cwe_decision',
      surface: 'cwe',
      candidateId: input.candidateId,
      decision: cwe.kind,
      reason: cwe.reason,
      outputsSummary: { kind: cwe.kind, salience: cwe.salience },
      metrics: { salience: cwe.salience },
      tags: [`cwe_${cwe.kind}`],
    });
    defaultMutationAuditLedger.append({
      eventKind: 'rsg_suggestion',
      surface: 'rsg',
      candidateId: input.candidateId,
      decision: rsg.strategyKind,
      reason: rsg.reason,
      outputsSummary: {
        strategyKind: rsg.strategyKind,
        scope: rsg.scope,
        goalSafe: rsg.goalSafe,
      },
      tags: [`rsg_${rsg.strategyKind}`, `scope_${rsg.scope}`],
    });
    return {
      contradictionVector: vector,
      cweDecision: { kind: cwe.kind, salience: cwe.salience, reason: cwe.reason },
      rsgDecision: {
        strategyKind: rsg.strategyKind,
        scope: rsg.scope,
        goalSafe: rsg.goalSafe,
        reason: rsg.reason,
      },
    };
  }

  /**
   * VV.33: assemble a `SteeringContext` snapshot from the loop's
   * structured-metadata sources (failureMemory tag summaries +
   * pressureRegulator entropy + latest sandbox delta).
   *
   * No problem-source identifiers / shape labels / validity-flag
   * metadata / staged-suite labels participate. The context is a
   * pure aggregate of structural signals.
   *
   * `rsgHint` is optional and provided by the caller when a per-
   * candidate RSG decision is already known (i.e., at IWNF call sites
   * that route a previously-rejected candidate). Otherwise the
   * loop-level `lastRsgHint` is used (may be undefined).
   */
  private buildSteeringContext(opts: { rsgHint?: ResolutionStrategyKind } = {}): SteeringContext {
    return {
      contradictionEntropy: this.pressureRegulator.getContradictionEntropy(),
      recentContradictionCount: this.failureMemory.countByTagPrefix('contradiction_'),
      recentContradictionTypes: this.failureMemory.summarizeContradictionTypes(),
      recentRsgKinds: this.failureMemory.summarizeRsgKinds(),
      recentCweKinds: this.failureMemory.summarizeCweKinds(),
      lastBehavioralDelta: this.lastBehavioralDeltaSummary,
      rsgHint: opts.rsgHint ?? this.lastRsgHint,
      currentRound: this.roundCounter,
    };
  }

  /**
   * VV.30: assemble a `DeltaComparatorContext` snapshot from the active
   * library + quarantine state. The comparator reads only structural
   * signals (transformation-type set, program-string set, output-pattern
   * kinds, sizes, quarantine counts). No problem-source identifiers or
   * test-suite-identifying labels participate.
   *
   * `candidateOutputPatternKind` is the kind of the candidate currently
   * being evaluated — used to compute `quarantineRelatedCount` against
   * sibling entries in the holding zone.
   */
  private buildDeltaComparatorContext(candidateOutputPatternKind: string): DeltaComparatorContext {
    const activeTechniques = this.techniqueLibrary.getActiveTechniques();
    const existingTransformationTypes = new Set<TransformationType>();
    const existingProgramStrings = new Set<string>();
    const existingOutputPatternKinds = new Set<string>();
    for (const t of activeTechniques) {
      if (t.transformationType) {
        existingTransformationTypes.add(t.transformationType);
      }
      if (typeof t.programString === 'string' && t.programString.length > 0) {
        existingProgramStrings.add(t.programString);
      }
      const k = t.outputPattern?.type;
      if (typeof k === 'string') existingOutputPatternKinds.add(k);
    }

    const activeEntries = this.candidateQuarantine.getActive();
    let quarantineRelatedCount = 0;
    for (const entry of activeEntries) {
      if ((entry.outputPattern?.type ?? 'unknown') === candidateOutputPatternKind) {
        quarantineRelatedCount++;
      }
    }

    return {
      existingTransformationTypes,
      existingProgramStrings,
      existingOutputPatternKinds,
      librarySize: activeTechniques.length,
      libraryMaxSize: this.techniqueLibrary.getMaxTechniques(),
      quarantineActiveCount: activeEntries.length,
      quarantineRelatedCount,
    };
  }

  /**
   * Walk a goal StructuralForm and emit a PatternTemplate, replacing each
   * ATOM by an ATOM_VAR using the provided atom→placeholder map. Atoms in
   * the goal that are not in the inputs list get a fresh placeholder
   * (extends the map in place). Bijective for propositional connectives;
   * BICONDITIONAL / UNKNOWN map to ANY (no PatternTemplate type exists
   * for BICONDITIONAL, and UNKNOWN forms cannot be cleanly abstracted).
   */
  private formToPatternTemplate(
    form: StructuralForm,
    atomToPlaceholder: Map<string, string>
  ): PatternTemplate {
    switch (form.type) {
      case 'ATOM': {
        let placeholder = atomToPlaceholder.get(form.symbol);
        if (placeholder === undefined) {
          // Goal atom not in inputs list — extend map with a fresh placeholder.
          placeholder = `Z${atomToPlaceholder.size}`;
          atomToPlaceholder.set(form.symbol, placeholder);
        }
        return { type: 'ATOM_VAR', variable: placeholder };
      }
      case 'FALSUM':
        return { type: 'FALSUM' };
      case 'NEGATION':
        return { type: 'NEGATION', inner: this.formToPatternTemplate(form.inner, atomToPlaceholder) };
      case 'IMPLICATION':
        return {
          type: 'IMPLICATION',
          left: this.formToPatternTemplate(form.antecedent, atomToPlaceholder),
          right: this.formToPatternTemplate(form.consequent, atomToPlaceholder)
        };
      case 'DISJUNCTION':
        return {
          type: 'DISJUNCTION',
          left: this.formToPatternTemplate(form.left, atomToPlaceholder),
          right: this.formToPatternTemplate(form.right, atomToPlaceholder)
        };
      case 'CONJUNCTION':
        return {
          type: 'CONJUNCTION',
          left: this.formToPatternTemplate(form.left, atomToPlaceholder),
          right: this.formToPatternTemplate(form.right, atomToPlaceholder)
        };
      case 'BICONDITIONAL':
      case 'UNKNOWN':
      default:
        return { type: 'ANY' };
    }
  }
}
