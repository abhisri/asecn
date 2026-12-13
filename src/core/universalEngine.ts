/**
 * ECN Universal Core Engine — ONE domain-agnostic discovery, self-curriculum
 * wall-climbing, contradiction-guard, and persistence engine.
 *
 * ZERO domain imports. Parameterized solely over `DomainPack`.
 *
 * Capabilities:
 *   1. Structural pattern-matching reuse (`matchTuple` with declared `symmetricOps`)
 *   2. Subterm rewriting for learned equivalence rules (`rewriteRelationOps`)
 *   3. Bounded 2-step composition (`r1` → intermediate `m` → `r2`)
 *   4. Isolated iterative-deepening self-curriculum wall climbing (`depth >= 1`)
 *      with multi-step macro folding & `domain.alphaGeneralize` admission gate
 *   5. Opt-in practice-only Schematic Rule Proposer (abstracts `premises ⊢ goal`
 *      into a schematic `Term` rule verified by `verify` + `alphaGeneralize`)
 *   6. Domain-agnostic Contradictions-as-Fuel (`ScopeGuard` synthesis on
 *      verifier-refuted applications, live adoption, persistent refutation log)
 *   7. Strict terminal preservation (`VERIFIER-UNKNOWN`, `BUDGET-BLOCKED`) and
 *      complete verifier-call accounting (`cold + climb + admission + reattack === total`)
 */

import {
  Term,
  V,
  collectVars,
  termEquals,
  termKey,
  matchTuple,
  substitute,
  rewriteSubterms,
  abstractToSchematicRule,
  genericGapRelevance,
  orderedTuples,
} from './term';
import {
  DomainPack,
  BudgetedDomainPack,
  BudgetStop,
  VerificationOutcome,
  SchematicRule,
} from './domainPack';
import {
  AtomicBrick,
  BrickExperienceMap,
  BrickUndecidedError,
  ProofStep,
  compressProofTraceMacros,
  discoverAtomicBricksFromProblem,
  extractProblemContextFeatures,
  solveByBrickChaining,
} from './atomicBrickDiscovery';
import {
  TermSelector,
  ScopePredicate,
  ScopeGuard,
  StructuralProgram,
  extractStructuralProgram,
  evalStructuralProgram,
  evaluateScopeGuard,
  synthesizeContrastGuard,
} from './scopeGuards';
import { assertNoOracleLeak } from './governance/oracleGuard';
import {
  VerificationScope,
  ArtifactLifecycleState,
  AdmissionRecord,
  GovernedAdmissionOptions,
  AdmissionPolicyError,
  normalizeAdmissionOptions,
  decideArtifactPlacement,
} from './governance/admissionPolicy';
import { CostLedger, CostPhase } from './governance/costLedger';

export {
  TermSelector,
  ScopePredicate,
  ScopeGuard,
  StructuralProgram,
  evaluateScopeGuard,
  VerificationScope,
  ArtifactLifecycleState,
  AdmissionRecord,
  GovernedAdmissionOptions,
  AdmissionPolicyError,
};

export interface DomainProblem {
  name: string;
  family?: string;
  premises: Term[];
  goal: Term;
}

export interface LearnedRule {
  id: string;
  premises: Term[];
  conclusion: Term;
  arity: number;
  active: boolean;
  origin: 'foundation' | 'self-curriculum' | 'schematic-proposer' | 'structural-birth' | 'contradiction-guard';
  parents: string[];
  birthName: string;
  birthPremises: Term[];
  birthGoal: Term;
  guard?: ScopeGuard;
  structuralProgram?: StructuralProgram;
  /** Recorded when governed admission is enabled: scope under which soundness was verified. */
  verificationScope?: VerificationScope;
  /** Recorded when governed admission is enabled: active vs retained-dormant vs deactivated. */
  lifecycleState?: ArtifactLifecycleState;
}

export interface EngineFreeze {
  version: 'ECN-UNIVERSAL-FREEZE-1';
  domainId: string;
  nextId: number;
  nextBrickId: number;
  rules: LearnedRule[];
  bricks: AtomicBrick[];
  brickExperience?: BrickExperienceMap;
  admissionLog?: AdmissionRecord[];
}

export type UniversalFinalStatus =
  | 'SOLVED-reused'
  | 'SOLVED-composed'
  | 'SOLVED-bricks'
  | 'SOLVED-self-curriculum'
  | 'SOLVED-proposer'
  | 'UNSOLVED'
  | 'VERIFIER-UNKNOWN'
  | 'BUDGET-BLOCKED';

export interface SolveReport {
  problemName: string;
  coldStatus: 'SOLVED-reused' | 'SOLVED-composed' | 'SOLVED-bricks' | 'UNSOLVED' | 'VERIFIER-UNKNOWN' | 'BUDGET-BLOCKED';
  finalStatus: UniversalFinalStatus;
  enteredClimber: boolean;
  reusedRuleIds: string[];
  admittedRuleId?: string;
  admittedRuleParents?: string[];
  discoveredBrickIds?: string[];
  brickStepsUsed?: number;
  proofSteps?: ProofStep[];
  contradictionReport?: ContradictionPassReport;
  coldCalls: number;
  climbCalls: number;
  admissionCalls: number;
  reattackCalls: number;
  totalCalls: number;
  /** Counted rule/matching evaluations during the initial cold solve. */
  coldRuleAttempts: number;
  /** Counted rule/matching evaluations inside `climbRecursive` (0 if climber not entered). */
  climbRuleAttempts: number;
  /** Counted rule/matching evaluations during post-admission cold re-attack (0 if no re-attack). */
  reattackRuleAttempts: number;
  /** Total counted rule/matching evaluations (`coldRuleAttempts + climbRuleAttempts + reattackRuleAttempts`). */
  ruleAttempts: number;
  /** Count of `climbRecursive` frames entered (0 if climber not entered). */
  climbNodes: number;
  /** Maximum recursion depth reached inside `climbRecursive` (0 if climber not entered). */
  maxDepthReached: number;
  /** Total premise-indexing operations across initial cold, climb children, and re-attacks (0 when indexing disabled). */
  indexBuildOps: number;
  /** Elapsed wall time in ms for this `solveWithLearning` call. */
  wallMs: number;
}

export interface BoundedClimbOptions {
  /** Override `config.maxClimbDepth` for this single non-mutating evaluation. */
  maxClimbDepth?: number;
  /** Override `config.maxBranchesPerNode` for this single non-mutating evaluation. */
  maxBranchesPerNode?: number;
}

export type BoundedClimbFinalStatus =
  | 'SOLVED-reused'
  | 'SOLVED-composed'
  | 'SOLVED-bricks'
  | 'SOLVED-climbed'
  | 'UNSOLVED'
  | 'VERIFIER-UNKNOWN'
  | 'BUDGET-BLOCKED';

export interface BoundedClimbReport {
  problemName: string;
  coldStatus: 'SOLVED-reused' | 'SOLVED-composed' | 'SOLVED-bricks' | 'UNSOLVED' | 'VERIFIER-UNKNOWN' | 'BUDGET-BLOCKED';
  finalStatus: BoundedClimbFinalStatus;
  enteredClimber: boolean;
  reusedRuleIds: string[];
  coldCalls: number;
  climbCalls: number;
  totalCalls: number;
  /**
   * Counted rule/matching evaluations across cold + climb: incremented once per
   * `(rule, orderedTuple)` check and once per `(unaryEquivRule, premise)` subterm
   * rewrite attempt in `applyActiveRules` (plus brick ruleAttempts when bricks run).
   */
  ruleAttempts: number;
  /** Count of `climbRecursive` frames entered (0 when solved cold or terminated before climber). */
  climbNodes: number;
  /** Maximum recursion depth reached in `climbRecursive` (0 if climber not entered). */
  maxDepthReached: number;
  /** Count of premise-indexing operations performed when `enableIndexedMatching` is true (0 when disabled). */
  indexBuildOps?: number;
  wallMs: number;
}

export interface ContradictionPassReport {
  problemName: string;
  checked: number;
  scopeExcluded: number;
  succeeded: number;
  refuted: number;
  /**
   * Count of `REJECTED-invalid` outcomes that lacked a usable counterexample
   * (e.g. inconsistent premises or non-countermodel rejections). Skipped without
   * mutating successes, applicability refutations, or guard recurrence.
   */
  unusableRejections?: number;
  guardsAdmitted: string[];
  deactivated: string[];
  verifierCalls: number;
}

export interface UniversalEngineConfig {
  maxVerifierCalls?: number;
  maxClimbDepth?: number;
  maxBranchesPerNode?: number;
  enableSchematicProposer?: boolean;
  enableAtomicBricks?: boolean;
  brickMaxSteps?: number;
  brickBeamWidth?: number;
  useExperiencePolicy?: boolean;
  enableMacroCompression?: boolean;
  enableAutoContradictionGuards?: boolean;
  contradictionRecurrence?: number;
  /** Opt-in unified admission/retention/activation policy across all library insertion sites. Default false. */
  enableGovernedAdmission?: boolean;
  /** Explicit bounded storage caps and staging policy when `enableGovernedAdmission` is true. */
  admissionPolicy?: GovernedAdmissionOptions;
  /** Opt-in non-double-counting phase CostLedger across acquisition, admission, and evaluation. Default false. */
  enableCostLedger?: boolean;
  /** Opt-in predicate/const-indexed tuple matching for schematic rules (exact order & provenance parity). Default false. */
  enableIndexedMatching?: boolean;
}

export interface RuleApplicationResult {
  term: Term;
  ruleId: string;
  tuple: number[];
}

export interface RuleApplicationStats {
  ruleAttempts: number;
  indexBuildOps: number;
}

/**
 * Pure 1-step rule application helper shared by `UniversalECN.applyActiveRules`
 * and differential parity tests.
 *
 * When `indexed` is `true`, schematic rules without `structuralProgram` filter
 * each premise slot `j` by exact `(op, arity)` or constant value while falling
 * back to `0..n-1` for wildcard (`var`) pattern slots and using the full
 * reference `orderedTuples` path for all `structuralProgram` rules. Because
 * every candidate index list is strictly ascending, emitted tuples form an
 * order-preserving subsequence of `orderedTuples(n, k)` containing every match,
 * preserving candidate order, deduplication winner, tuple provenance, guards,
 * match caps, symmetric matching, and subterm rewrites identically.
 */
export function applyActiveRulesPass(
  premises: readonly Term[],
  activeRules: readonly LearnedRule[],
  symmetricOps: ReadonlySet<string>,
  rewriteRelationOps: ReadonlySet<string>,
  options: { indexed?: boolean; stats?: RuleApplicationStats } = {},
): RuleApplicationResult[] {
  const indexed = options.indexed === true;
  const stats = options.stats;
  const results: RuleApplicationResult[] = [];
  const seen = new Set<string>(premises.map(termKey));

  let allIndices: number[] | null = null;
  let byOpArity: Map<string, number[]> | null = null;
  let byConst: Map<string, number[]> | null = null;

  if (indexed) {
    allIndices = new Array<number>(premises.length);
    byOpArity = new Map<string, number[]>();
    byConst = new Map<string, number[]>();
    for (let i = 0; i < premises.length; i++) {
      if (stats) stats.indexBuildOps++;
      allIndices[i] = i;
      const p = premises[i];
      if (p.kind === 'app') {
        const key = `${p.op}/${p.args.length}`;
        let bucket = byOpArity.get(key);
        if (!bucket) {
          bucket = [];
          byOpArity.set(key, bucket);
        }
        bucket.push(i);
      } else if (p.kind === 'const') {
        const key = `${typeof p.value}:${String(p.value)}`;
        let bucket = byConst.get(key);
        if (!bucket) {
          bucket = [];
          byConst.set(key, bucket);
        }
        bucket.push(i);
      }
    }
  }

  const evalTuple = (r: LearnedRule, tuple: number[]): void => {
    if (stats) stats.ruleAttempts++;
    const xs = tuple.map((i) => premises[i]);
    if (r.guard && !evaluateScopeGuard(r.guard, xs)) return;

    if (r.structuralProgram) {
      const derived = evalStructuralProgram(r.structuralProgram, xs);
      if (derived) {
        const k = termKey(derived);
        if (!seen.has(k)) {
          seen.add(k);
          results.push({ term: derived, ruleId: r.id, tuple });
        }
      }
      return;
    }

    for (const env of matchTuple(r.premises, xs, symmetricOps, 4)) {
      const derived = substitute(r.conclusion, env);
      const k = termKey(derived);
      if (!seen.has(k)) {
        seen.add(k);
        results.push({ term: derived, ruleId: r.id, tuple });
      }
    }
  };

  for (const r of activeRules) {
    if (r.arity > premises.length) continue;

    if (!indexed || r.structuralProgram || r.arity === 0 || r.arity !== r.premises.length) {
      const tuples = orderedTuples(premises.length, r.arity);
      for (const tuple of tuples) {
        evalTuple(r, tuple);
      }
    } else {
      const slotLists: number[][] = new Array(r.arity);
      let emptySlot = false;
      for (let j = 0; j < r.arity; j++) {
        const pat = r.premises[j];
        if (pat.kind === 'app') {
          const bucket = byOpArity!.get(`${pat.op}/${pat.args.length}`);
          if (!bucket || bucket.length === 0) {
            emptySlot = true;
            break;
          }
          slotLists[j] = bucket;
        } else if (pat.kind === 'const') {
          const bucket = byConst!.get(`${typeof pat.value}:${String(pat.value)}`);
          if (!bucket || bucket.length === 0) {
            emptySlot = true;
            break;
          }
          slotLists[j] = bucket;
        } else {
          // Wildcard pattern variable: fall back safely to all premise indices in ascending order
          slotLists[j] = allIndices!;
        }
      }
      if (!emptySlot) {
        const used = new Uint8Array(premises.length);
        const cur = new Array<number>(r.arity);
        const walk = (slot: number): void => {
          if (slot === r.arity) {
            evalTuple(r, cur.slice());
            return;
          }
          const cands = slotLists[slot];
          for (let ci = 0; ci < cands.length; ci++) {
            const idx = cands[ci];
            if (used[idx]) continue;
            used[idx] = 1;
            cur[slot] = idx;
            walk(slot + 1);
            used[idx] = 0;
          }
        };
        walk(0);
      }
    }

    // Subterm rewriting: if unary rule is an equivalence `rel(L, R)` where `rel ∈ rewriteRelationOps`,
    // try rewriting matching subterms inside every premise.
    if (
      r.arity === 1 &&
      r.premises[0].kind === 'app' &&
      r.conclusion.kind === 'app' &&
      r.premises[0].op === r.conclusion.op &&
      rewriteRelationOps.has(r.premises[0].op)
    ) {
      const pApp = r.premises[0];
      const cApp = r.conclusion;
      if (pApp.args.length === 2 && cApp.args.length === 2) {
        for (let i = 0; i < premises.length; i++) {
          if (stats) stats.ruleAttempts++;
          const rewrites = rewriteSubterms(premises[i], pApp, cApp, symmetricOps, 6);
          for (const rw of rewrites) {
            const k = termKey(rw);
            if (!seen.has(k)) {
              seen.add(k);
              results.push({ term: rw, ruleId: r.id, tuple: [i] });
            }
          }
        }
      }
    }
  }
  return results;
}

class UndecidedVerifierError extends Error {
  constructor(readonly outcome: VerificationOutcome) {
    super(`VERIFIER-UNKNOWN: ${outcome.label}`);
    this.name = 'UndecidedVerifierError';
  }
}

// ── Universal ECN Engine ─────────────────────────────────────────────────────

export class UniversalECN {
  readonly verifier: BudgetedDomainPack;
  readonly pack: DomainPack;
  readonly symmetricOps: ReadonlySet<string>;
  readonly rewriteRelationOps: ReadonlySet<string>;
  readonly config: Required<UniversalEngineConfig>;
  readonly admissionPolicy: Required<GovernedAdmissionOptions>;

  private rules: LearnedRule[] = [];
  private nextId = 1;
  private bricks: AtomicBrick[] = [];
  private nextBrickId = 1;
  private brickExperience: BrickExperienceMap = {};
  private successesByRule = new Map<string, Term[][]>();
  private refutationsByRule = new Map<string, Term[][]>();
  private admissionLog: AdmissionRecord[] = [];
  private readonly costLedger = new CostLedger();
  private ledgerDepth = 0;

  constructor(pack: DomainPack, cfg: UniversalEngineConfig = {}) {
    this.pack = pack;
    this.symmetricOps = new Set(pack.symmetricOps ?? []);
    this.rewriteRelationOps = new Set(pack.rewriteRelationOps ?? []);
    this.admissionPolicy = normalizeAdmissionOptions(cfg.admissionPolicy);
    this.config = {
      maxVerifierCalls: cfg.maxVerifierCalls ?? 10000,
      maxClimbDepth: cfg.maxClimbDepth ?? 2,
      maxBranchesPerNode: cfg.maxBranchesPerNode ?? 8,
      enableSchematicProposer: cfg.enableSchematicProposer ?? false,
      enableAtomicBricks: cfg.enableAtomicBricks ?? false,
      brickMaxSteps: cfg.brickMaxSteps ?? 7,
      brickBeamWidth: cfg.brickBeamWidth ?? 48,
      useExperiencePolicy: cfg.useExperiencePolicy ?? false,
      enableMacroCompression: cfg.enableMacroCompression ?? false,
      enableAutoContradictionGuards: cfg.enableAutoContradictionGuards ?? false,
      contradictionRecurrence: cfg.contradictionRecurrence ?? 2,
      enableGovernedAdmission: cfg.enableGovernedAdmission ?? false,
      admissionPolicy: this.admissionPolicy,
      enableCostLedger: cfg.enableCostLedger ?? false,
      enableIndexedMatching: cfg.enableIndexedMatching ?? false,
    };
    this.verifier = new BudgetedDomainPack(pack, this.config.maxVerifierCalls);
  }

  private recordCost(
    phase: CostPhase,
    label: string,
    verifierCalls: number | null,
    nodesExpanded: number | null,
    ruleAttempts: number | null,
    wallMs: number | null,
  ): void {
    if (!this.config.enableCostLedger) return;
    this.costLedger.record({ phase, label, verifierCalls, nodesExpanded, ruleAttempts, wallMs });
  }

  private logAdmission(
    artifactId: string,
    artifactKind: 'rule' | 'brick',
    origin: string,
    verificationScope: VerificationScope,
    lifecycleState: ArtifactLifecycleState,
    reason: string,
  ): void {
    this.admissionLog.push(
      Object.freeze({
        artifactId,
        artifactKind,
        origin,
        verificationScope,
        lifecycleState,
        reason,
        recordedAt: new Date().toISOString(),
      }),
    );
  }

  private insertRuleGoverned(
    rule: LearnedRule,
    scope: VerificationScope,
  ): { inserted: boolean; active: boolean } {
    if (!this.config.enableGovernedAdmission) {
      this.rules.push(rule);
      return { inserted: true, active: rule.active };
    }
    const currentStoredCount = this.rules.length;
    const decision = decideArtifactPlacement({
      kind: 'rule',
      origin: rule.origin,
      currentStoredCount,
      currentActiveMacroCount: 0,
      policy: this.admissionPolicy,
    });
    this.logAdmission(rule.id, 'rule', rule.origin, scope, decision.lifecycleState, decision.reason);
    if (!decision.accepted) {
      return { inserted: false, active: false };
    }
    rule.verificationScope = scope;
    rule.active = decision.active;
    rule.lifecycleState = decision.lifecycleState;
    this.rules.push(rule);
    return { inserted: true, active: decision.active };
  }

  private insertBrickGoverned(
    brick: AtomicBrick,
    scope: VerificationScope,
  ): { inserted: boolean; active: boolean } {
    if (!this.config.enableGovernedAdmission) {
      this.bricks.push(brick);
      return { inserted: true, active: brick.active };
    }
    const currentStoredCount = this.bricks.length;
    const currentActiveMacroCount = this.bricks.filter(
      (b) => b.active && b.origin === 'macro-compressed',
    ).length;
    const origin = brick.origin ?? 'atomic';
    const decision = decideArtifactPlacement({
      kind: 'brick',
      origin,
      currentStoredCount,
      currentActiveMacroCount,
      policy: this.admissionPolicy,
    });
    this.logAdmission(brick.id, 'brick', origin, scope, decision.lifecycleState, decision.reason);
    if (!decision.accepted) {
      return { inserted: false, active: false };
    }
    brick.verificationScope = scope;
    brick.active = decision.active;
    brick.lifecycleState = decision.lifecycleState;
    this.bricks.push(brick);
    return { inserted: true, active: decision.active };
  }

  private transitionRuleActive(id: string, requireRetained: boolean): boolean {
    const r = this.rules.find((x) => x.id === id);
    if (!r) return false;
    if (requireRetained && r.lifecycleState !== 'retained-dormant') return false;

    if (!this.config.enableGovernedAdmission) {
      r.active = true;
      if (requireRetained) r.lifecycleState = 'active';
      if (!this.successesByRule.has(r.id)) {
        this.successesByRule.set(r.id, [JSON.parse(JSON.stringify(r.birthPremises))]);
      }
      return true;
    }

    if (r.active && r.lifecycleState === 'active') return true;
    const scope = r.verificationScope ?? (r.structuralProgram ? 'birth-checked' : 'birth-plus-alpha');
    if (this.rules.length > this.admissionPolicy.maxStoredRules) {
      this.logAdmission(
        r.id,
        'rule',
        r.origin,
        scope,
        r.lifecycleState ?? 'deactivated',
        `${requireRetained ? 'reactivation' : 'activation'}-blocked-storage-cap:${this.rules.length}>${this.admissionPolicy.maxStoredRules}`,
      );
      return false;
    }

    r.active = true;
    r.lifecycleState = 'active';
    if (!this.successesByRule.has(r.id)) {
      this.successesByRule.set(r.id, [JSON.parse(JSON.stringify(r.birthPremises))]);
    }
    this.logAdmission(
      r.id,
      'rule',
      r.origin,
      scope,
      'active',
      requireRetained ? 'explicit-reactivation' : 'explicit-activation',
    );
    return true;
  }

  private transitionBrickActive(id: string, requireRetained: boolean): boolean {
    const b = this.bricks.find((x) => x.id === id);
    if (!b) return false;
    if (requireRetained && b.lifecycleState !== 'retained-dormant') return false;

    if (!this.config.enableGovernedAdmission) {
      b.active = true;
      if (requireRetained) b.lifecycleState = 'active';
      return true;
    }

    if (b.active && b.lifecycleState === 'active') return true;
    const origin = b.origin ?? 'atomic';
    const scope = b.verificationScope ?? 'universal';
    if (this.bricks.length > this.admissionPolicy.maxStoredBricks) {
      this.logAdmission(
        b.id,
        'brick',
        origin,
        scope,
        b.lifecycleState ?? 'deactivated',
        `${requireRetained ? 'reactivation' : 'activation'}-blocked-storage-cap:${this.bricks.length}>${this.admissionPolicy.maxStoredBricks}`,
      );
      return false;
    }
    if (b.origin === 'macro-compressed') {
      const activeMacros = this.bricks.filter((x) => x.active && x.origin === 'macro-compressed').length;
      if (activeMacros >= this.admissionPolicy.maxActiveMacros) {
        this.logAdmission(
          b.id,
          'brick',
          origin,
          scope,
          b.lifecycleState ?? 'retained-dormant',
          `${requireRetained ? 'reactivation' : 'activation'}-blocked-active-macro-cap:${activeMacros}>=${this.admissionPolicy.maxActiveMacros}`,
        );
        return false;
      }
    }

    b.active = true;
    b.lifecycleState = 'active';
    this.logAdmission(
      b.id,
      'brick',
      origin,
      scope,
      'active',
      requireRetained ? 'explicit-reactivation' : 'explicit-activation',
    );
    return true;
  }

  getRules(): readonly LearnedRule[] {
    return JSON.parse(JSON.stringify(this.rules));
  }

  getActiveRules(): LearnedRule[] {
    return JSON.parse(JSON.stringify(this.rules.filter((r) => r.active)));
  }

  getRetainedRules(): LearnedRule[] {
    return JSON.parse(JSON.stringify(this.rules.filter((r) => r.lifecycleState === 'retained-dormant')));
  }

  getBricks(): readonly AtomicBrick[] {
    return JSON.parse(JSON.stringify(this.bricks));
  }

  getActiveBricks(): AtomicBrick[] {
    return JSON.parse(JSON.stringify(this.bricks.filter((b) => b.active)));
  }

  getRetainedBricks(): AtomicBrick[] {
    return JSON.parse(JSON.stringify(this.bricks.filter((b) => b.lifecycleState === 'retained-dormant')));
  }

  getAdmissionLog(): readonly AdmissionRecord[] {
    return Object.freeze(this.admissionLog.map((r) => Object.freeze({ ...r })));
  }

  /**
   * Returns a detached frozen snapshot of the phase `CostLedger`.
   * Note: `nodesExpanded` and `ruleAttempts` instrument the brick-chaining search
   * stage only; non-brick rule matching and verification stages record `null`
   * (counted in `missingCounts`), while `wallMs` measures full outer operation time.
   */
  getCostLedgerSnapshot(): ReturnType<CostLedger['toJSON']> {
    return this.costLedger.toJSON();
  }

  deactivateRule(id: string): boolean {
    const r = this.rules.find((x) => x.id === id);
    if (!r) return false;
    if (!this.config.enableGovernedAdmission) {
      r.active = false;
      return true;
    }
    if (!r.active && r.lifecycleState === 'deactivated') return true;
    r.active = false;
    r.lifecycleState = 'deactivated';
    this.logAdmission(
      r.id,
      'rule',
      r.origin,
      r.verificationScope ?? (r.structuralProgram ? 'birth-checked' : 'birth-plus-alpha'),
      'deactivated',
      'explicit-deactivation',
    );
    return true;
  }

  activateRule(id: string): boolean {
    return this.transitionRuleActive(id, false);
  }

  retainRuleDormant(id: string, reason = 'explicit-retain-dormant'): boolean {
    const r = this.rules.find((x) => x.id === id);
    if (!r || !r.active) return false;
    r.active = false;
    r.lifecycleState = 'retained-dormant';
    if (this.config.enableGovernedAdmission) {
      this.logAdmission(
        r.id,
        'rule',
        r.origin,
        r.verificationScope ?? (r.structuralProgram ? 'birth-checked' : 'birth-plus-alpha'),
        'retained-dormant',
        reason,
      );
    }
    return true;
  }

  activateRetainedRule(id: string): boolean {
    return this.transitionRuleActive(id, true);
  }

  deactivateBrick(id: string): boolean {
    const b = this.bricks.find((x) => x.id === id);
    if (!b) return false;
    if (!this.config.enableGovernedAdmission) {
      b.active = false;
      return true;
    }
    if (!b.active && b.lifecycleState === 'deactivated') return true;
    b.active = false;
    b.lifecycleState = 'deactivated';
    this.logAdmission(
      b.id,
      'brick',
      b.origin ?? 'atomic',
      b.verificationScope ?? 'universal',
      'deactivated',
      'explicit-deactivation',
    );
    return true;
  }

  activateBrick(id: string): boolean {
    return this.transitionBrickActive(id, false);
  }

  retainBrickDormant(id: string, reason = 'explicit-retain-dormant'): boolean {
    const b = this.bricks.find((x) => x.id === id);
    if (!b || !b.active) return false;
    b.active = false;
    b.lifecycleState = 'retained-dormant';
    if (this.config.enableGovernedAdmission) {
      this.logAdmission(
        b.id,
        'brick',
        b.origin ?? 'atomic',
        b.verificationScope ?? 'universal',
        'retained-dormant',
        reason,
      );
    }
    return true;
  }

  activateRetainedBrick(id: string): boolean {
    return this.transitionBrickActive(id, true);
  }

  getBrickExperience(): BrickExperienceMap {
    return JSON.parse(JSON.stringify(this.brickExperience));
  }

  clearBrickExperience(): void {
    this.brickExperience = {};
  }

  recordBrickExperience(
    solved: boolean,
    bricksUsed: readonly string[],
    proofSteps: readonly ProofStep[],
    brickExpansions: Record<string, number>,
    problem?: DomainProblem,
  ): void {
    const ensure = (id: string) => {
      if (!this.brickExperience[id]) {
        this.brickExperience[id] = { proofWins: 0, proofSteps: 0, expansions: 0, unsolvedExpansions: 0, contextWins: {} };
      }
      if (!this.brickExperience[id].contextWins) {
        this.brickExperience[id].contextWins = {};
      }
      return this.brickExperience[id];
    };
    for (const [id, count] of Object.entries(brickExpansions)) {
      const rec = ensure(id);
      rec.expansions += count;
      if (!solved) rec.unsolvedExpansions += count;
    }
    if (solved) {
      const feats = problem ? extractProblemContextFeatures(problem, this.rewriteRelationOps) : [];
      const stepCounts = new Map<string, number>();
      for (const s of proofSteps) {
        const baseId = s.action.replace(/ \((rev|inv)\)$/g, '').replace(/ \(rev\)$/g, '').replace(/ \(inv\)$/g, '');
        if (bricksUsed.includes(baseId)) {
          stepCounts.set(baseId, (stepCounts.get(baseId) ?? 0) + 1);
        }
      }
      for (const id of new Set(bricksUsed)) {
        const rec = ensure(id);
        rec.proofWins += 1;
        rec.proofSteps += stepCounts.get(id) ?? 1;
        for (const f of feats) {
          rec.contextWins![f] = (rec.contextWins![f] ?? 0) + 1;
        }
      }
    }
  }

  exportFreeze(): EngineFreeze {
    return JSON.parse(
      JSON.stringify({
        version: 'ECN-UNIVERSAL-FREEZE-1',
        domainId: this.pack.id,
        nextId: this.nextId,
        nextBrickId: this.nextBrickId,
        rules: this.rules,
        bricks: this.bricks,
        brickExperience: this.brickExperience,
        ...(this.admissionLog.length > 0 ? { admissionLog: this.admissionLog } : {}),
      }),
    );
  }

  importFreeze(freeze: EngineFreeze): void {
    if (freeze.domainId !== this.pack.id) {
      throw new Error(`Domain mismatch: freeze is ${freeze.domainId}, engine is ${this.pack.id}`);
    }
    const nextRules = JSON.parse(JSON.stringify(freeze.rules)) as LearnedRule[];
    const nextBricks = JSON.parse(JSON.stringify(freeze.bricks ?? [])) as AtomicBrick[];
    const nextExp = JSON.parse(JSON.stringify(freeze.brickExperience ?? {})) as BrickExperienceMap;
    const nextLog = freeze.admissionLog
      ? (JSON.parse(JSON.stringify(freeze.admissionLog)) as AdmissionRecord[]).map((r) => Object.freeze(r))
      : [];

    if (this.config.enableGovernedAdmission) {
      if (nextRules.length > this.admissionPolicy.maxStoredRules) {
        throw new AdmissionPolicyError(
          `Governed import refused: rules count ${nextRules.length} exceeds maxStoredRules ${this.admissionPolicy.maxStoredRules}`,
        );
      }
      if (nextBricks.length > this.admissionPolicy.maxStoredBricks) {
        throw new AdmissionPolicyError(
          `Governed import refused: bricks count ${nextBricks.length} exceeds maxStoredBricks ${this.admissionPolicy.maxStoredBricks}`,
        );
      }
      const incomingActiveMacros = nextBricks.filter(
        (b) => b.active && b.origin === 'macro-compressed',
      ).length;
      if (incomingActiveMacros > this.admissionPolicy.maxActiveMacros) {
        throw new AdmissionPolicyError(
          `Governed import refused: active macro count ${incomingActiveMacros} exceeds maxActiveMacros ${this.admissionPolicy.maxActiveMacros}`,
        );
      }
    }

    // Commit state atomically only after all policy validations succeed.
    this.nextId = freeze.nextId;
    this.nextBrickId = freeze.nextBrickId ?? 1;
    this.rules = nextRules;
    this.bricks = nextBricks;
    this.brickExperience = nextExp;
    this.admissionLog = nextLog;
    this.successesByRule.clear();
    for (const r of this.rules) {
      if (r.active || r.lifecycleState === 'retained-dormant') {
        this.successesByRule.set(r.id, [r.birthPremises]);
      }
    }
  }

  /** Helper: verify with strict UNKNOWN handling. */
  private async verifyStrict(premises: readonly Term[], conclusion: Term, site: string): Promise<VerificationOutcome> {
    const v = await this.verifier.verify(premises, conclusion, site);
    if (v.label === 'UNKNOWN-verifier' || (!v.ok && v.label !== 'REJECTED-invalid') || (v.ok && v.label !== 'SOLVED-valid')) {
      throw new UndecidedVerifierError(v);
    }
    return v;
  }

  /** Admit a schematic rule only after real verification + domain alpha-generalization. */
  async admitSchematicRule(
    candidate: SchematicRule,
    birth: DomainProblem,
    origin: LearnedRule['origin'],
    parents: string[],
    guard?: ScopeGuard,
  ): Promise<LearnedRule | null> {
    assertNoOracleLeak(birth, 'UniversalECN.admitSchematicRule');
    // Take detached owned snapshots BEFORE the first async check so caller mutations
    // during/after verification cannot alter the verified or stored rule/provenance.
    const ownedCandidate: SchematicRule = JSON.parse(JSON.stringify(candidate));
    const ownedBirth: DomainProblem = JSON.parse(JSON.stringify(birth));
    const ownedParents = [...new Set(parents)];
    const ownedGuard: ScopeGuard | undefined = guard ? JSON.parse(JSON.stringify(guard)) : undefined;
    const ledgerBefore = this.verifier.snapshot();
    const ledgerT0 = Date.now();
    let completed = false;

    try {
      // Verify concrete birth instance first
      const vBirth = await this.verifyStrict(ownedBirth.premises, ownedBirth.goal, 'admit-birth');
      if (!vBirth.ok) {
        completed = true;
        return null;
      }

      // Verify alpha-generalization on fresh domain symbols/instances
      const gen = await this.pack.alphaGeneralize(ownedCandidate, (p, c) => this.verifier.verify(p, c, 'admit-alpha'));
      if (gen.undecided) {
        throw new UndecidedVerifierError({ ok: false, label: 'UNKNOWN-verifier', decider: this.pack.id });
      }
      if (!gen.ok) {
        completed = true;
        return null;
      }

      // Avoid exact duplicate active (or retained-dormant when governed) rule with same guard
      const sig = JSON.stringify({
        p: ownedCandidate.premises.map(termKey),
        c: termKey(ownedCandidate.conclusion),
        g: ownedGuard ?? null,
      });
      const dup = this.rules.find(
        (r) =>
          (r.active || (this.config.enableGovernedAdmission && r.lifecycleState === 'retained-dormant')) &&
          JSON.stringify({ p: r.premises.map(termKey), c: termKey(r.conclusion), g: r.guard ?? null }) === sig,
      );
      if (dup) {
        completed = true;
        return JSON.parse(JSON.stringify(dup));
      }

      const rule: LearnedRule = {
        id: `${this.pack.id.toUpperCase()}_R${this.nextId++}`,
        premises: ownedCandidate.premises,
        conclusion: ownedCandidate.conclusion,
        arity: ownedCandidate.premises.length,
        active: true,
        origin,
        parents: ownedParents,
        birthName: ownedBirth.name,
        birthPremises: ownedBirth.premises,
        birthGoal: ownedBirth.goal,
        ...(ownedGuard ? { guard: ownedGuard } : {}),
      };
      const placement = this.insertRuleGoverned(rule, 'birth-plus-alpha');
      completed = true;
      if (!placement.inserted) return null;
      this.successesByRule.set(rule.id, [JSON.parse(JSON.stringify(ownedBirth.premises))]);
      return JSON.parse(JSON.stringify(rule));
    } finally {
      if (this.ledgerDepth === 0) {
        const calls = this.verifier.delta(ledgerBefore).calls;
        if (completed || calls > 0) {
          this.recordCost('admission', `admit:${ownedBirth.name}`, calls, null, null, Date.now() - ledgerT0);
        }
      }
    }
  }

  /**
   * Train minimal foundation rules from concrete example problems (each abstracted
   * generically to a schematic rule and verified through `verify` + `alphaGeneralize`).
   */
  async trainFoundation(problems: DomainProblem[]): Promise<{ admitted: number; total: number; calls: number }> {
    const before = this.verifier.snapshot();
    const ledgerT0 = Date.now();
    let admitted = 0;
    let completed = false;
    this.ledgerDepth++;
    try {
      for (const p of problems) {
        assertNoOracleLeak(p, 'UniversalECN.trainFoundation');
        const abs = abstractToSchematicRule(p.premises, p.goal);
        if (!abs.valid) continue;
        const r = await this.admitSchematicRule({ premises: abs.premises, conclusion: abs.conclusion }, p, 'foundation', []);
        if (r) admitted++;
      }
      completed = true;
      return { admitted, total: problems.length, calls: this.verifier.delta(before).calls };
    } finally {
      this.ledgerDepth--;
      if (this.ledgerDepth === 0) {
        const calls = this.verifier.delta(before).calls;
        if (completed || calls > 0) {
          this.recordCost('acquisition', 'trainFoundation', calls, null, null, Date.now() - ledgerT0);
        }
      }
    }
  }

  /**
   * Generate all 1-step derived terms from `premises` using active library rules
   * (structural pattern matching + subterm rewriting for equivalence rules).
   *
   * When `stats` is supplied, `stats.ruleAttempts` increments once per
   * `(rule, orderedTuple)` evaluation and once per `(unaryEquivRule, premise)`
   * subterm-rewrite attempt.
   */
  private applyActiveRules(
    premises: readonly Term[],
    activeRules: readonly LearnedRule[],
    stats?: RuleApplicationStats,
  ): Array<{ term: Term; ruleId: string; tuple: number[] }> {
    return applyActiveRulesPass(premises, activeRules, this.symmetricOps, this.rewriteRelationOps, {
      indexed: this.config.enableIndexedMatching,
      stats,
    });
  }

  /**
   * Cold solve (no learning): tries 1-step reuse, then 2-step composition over active rules.
   * Returns captured 1-step intermediates for wall climbing if unsolved.
   */
  async solveCold(
    problem: DomainProblem,
    rulesOverride?: readonly LearnedRule[],
  ): Promise<{
    status: 'SOLVED-reused' | 'SOLVED-composed' | 'SOLVED-bricks' | 'UNSOLVED' | 'VERIFIER-UNKNOWN' | 'BUDGET-BLOCKED';
    reusedRuleIds: string[];
    brickStepsUsed?: number;
    proofSteps?: ProofStep[];
    nodesExpanded?: number;
    ruleAttempts?: number;
    ruleMatchAttempts: number;
    indexBuildOps: number;
    wallMs?: number;
    brickExpansions?: Record<string, number>;
    captures: Array<{ term: Term; ruleId: string; tuple: number[] }>;
    calls: number;
  }> {
    assertNoOracleLeak(problem, 'UniversalECN.solveCold');
    const before = this.verifier.snapshot();
    const t0 = Date.now();
    const active = rulesOverride ? rulesOverride.filter((r) => r.active) : this.rules.filter((r) => r.active);
    const matchStats: RuleApplicationStats = { ruleAttempts: 0, indexBuildOps: 0 };
    let brickNodesExpanded: number | undefined;
    let brickRuleAttempts: number | undefined;
    let brickWallMs: number | undefined;

    try {
      // Stage 0: Premise directly matches goal (even with an empty library/brick set)
      if (problem.premises.some((p) => this.matchesGoal(p, problem.goal))) {
        const v = await this.verifyStrict(problem.premises, problem.goal, 'cold-premise-direct');
        if (v.ok) {
          return {
            status: 'SOLVED-reused',
            reusedRuleIds: ['PREMISE-DIRECT'],
            ruleMatchAttempts: matchStats.ruleAttempts,
            indexBuildOps: matchStats.indexBuildOps,
            captures: [],
            calls: this.verifier.delta(before).calls,
          };
        }
      }

      // Stage 1: 1-step reuse (with symmetric matching on goal)
      const step1 = this.applyActiveRules(problem.premises, active, matchStats);
      for (const cand of step1) {
        if (this.matchesGoal(cand.term, problem.goal)) {
          const v = await this.verifyStrict(problem.premises, problem.goal, 'cold-reuse');
          if (v.ok) {
            return {
              status: 'SOLVED-reused',
              reusedRuleIds: [cand.ruleId],
              ruleMatchAttempts: matchStats.ruleAttempts,
              indexBuildOps: matchStats.indexBuildOps,
              captures: step1,
              calls: this.verifier.delta(before).calls,
            };
          }
        }
      }

      // Stage 2: 2-step composition (r1 produces m, r2 closes premises ∪ {m} ⊢ goal)
      // Rank step1 captures by generic gap relevance to prioritize useful bridges
      const rankedStep1 = [...step1].sort(
        (a, b) =>
          genericGapRelevance(b.term, problem.premises, problem.goal) -
          genericGapRelevance(a.term, problem.premises, problem.goal),
      );
      const step1Cap = rankedStep1.slice(0, 24);
      for (const s1 of step1Cap) {
        const aug = [...problem.premises, s1.term];
        const step2 = this.applyActiveRules(aug, active, matchStats);
        for (const s2 of step2) {
          if (this.matchesGoal(s2.term, problem.goal)) {
            const v1 = await this.verifyStrict(problem.premises, s1.term, 'cold-comp-mid');
            if (!v1.ok) continue;
            const v2 = await this.verifyStrict(aug, problem.goal, 'cold-comp-goal');
            if (v2.ok) {
              return {
                status: 'SOLVED-composed',
                reusedRuleIds: [...new Set([s1.ruleId, s2.ruleId])],
                ruleMatchAttempts: matchStats.ruleAttempts,
                indexBuildOps: matchStats.indexBuildOps,
                captures: step1,
                calls: this.verifier.delta(before).calls,
              };
            }
          }
        }
      }

      // Stage 3: Active atomic-brick chaining (zero new discovery during solveCold!)
      // Always runs when `enableAtomicBricks` is true — even with 0 bricks — so the
      // empty-library baseline has full access to built-in exact premise substitution.
      let brickExpansions: Record<string, number> | undefined;
      if (!rulesOverride && this.config.enableAtomicBricks) {
        const bRes = await solveByBrickChaining(problem, this.bricks, this.pack, this.verifier, {
          maxSteps: this.config.brickMaxSteps,
          beamWidth: this.config.brickBeamWidth,
          experience: this.brickExperience,
          useExperiencePolicy: this.config.useExperiencePolicy,
        });
        brickNodesExpanded = bRes.nodesExpanded;
        brickRuleAttempts = bRes.ruleAttempts;
        brickWallMs = bRes.wallMs;
        brickExpansions = bRes.brickExpansions;
        if (bRes.solved) {
          return {
            status: 'SOLVED-bricks',
            reusedRuleIds: bRes.bricksUsed,
            brickStepsUsed: bRes.stepsUsed,
            proofSteps: bRes.proofSteps,
            nodesExpanded: bRes.nodesExpanded,
            ruleAttempts: bRes.ruleAttempts,
            ruleMatchAttempts: matchStats.ruleAttempts,
            indexBuildOps: matchStats.indexBuildOps,
            wallMs: bRes.wallMs,
            brickExpansions: bRes.brickExpansions,
            captures: step1,
            calls: this.verifier.delta(before).calls,
          };
        }
      }

      return {
        status: 'UNSOLVED',
        reusedRuleIds: [],
        ...(brickNodesExpanded !== undefined ? { nodesExpanded: brickNodesExpanded } : {}),
        ...(brickRuleAttempts !== undefined ? { ruleAttempts: brickRuleAttempts } : {}),
        ruleMatchAttempts: matchStats.ruleAttempts,
        indexBuildOps: matchStats.indexBuildOps,
        ...(brickWallMs !== undefined ? { wallMs: brickWallMs } : {}),
        ...(brickExpansions !== undefined ? { brickExpansions } : {}),
        captures: step1,
        calls: this.verifier.delta(before).calls,
      };
    } catch (e) {
      if (e instanceof UndecidedVerifierError || e instanceof BrickUndecidedError) {
        return {
          status: 'VERIFIER-UNKNOWN',
          reusedRuleIds: [],
          ruleMatchAttempts: matchStats.ruleAttempts,
          indexBuildOps: matchStats.indexBuildOps,
          captures: [],
          calls: this.verifier.delta(before).calls,
        };
      }
      if (e instanceof BudgetStop) {
        return {
          status: 'BUDGET-BLOCKED',
          reusedRuleIds: [],
          ruleMatchAttempts: matchStats.ruleAttempts,
          indexBuildOps: matchStats.indexBuildOps,
          captures: [],
          calls: this.verifier.delta(before).calls,
        };
      }
      throw e;
    } finally {
      if (this.ledgerDepth === 0) {
        this.recordCost(
          'evaluation',
          `cold:${problem.name}`,
          this.verifier.delta(before).calls,
          brickNodesExpanded ?? null,
          brickRuleAttempts ?? null,
          Date.now() - t0,
        );
      }
    }
  }

  private matchesGoal(derived: Term, goal: Term): boolean {
    if (termEquals(derived, goal)) return true;
    if (
      derived.kind === 'app' &&
      goal.kind === 'app' &&
      derived.op === goal.op &&
      derived.args.length === 2 &&
      goal.args.length === 2 &&
      this.symmetricOps.has(derived.op)
    ) {
      return termEquals(derived.args[0], goal.args[1]) && termEquals(derived.args[1], goal.args[0]);
    }
    return false;
  }

  /**
   * Full unified solve:
   *   1. Cold solve (1-step reuse / 2-step composition).
   *   2. On `UNSOLVED`: optional Schematic Rule Proposer (practice-only), then
   *      isolated iterative-deepening wall climber (`premises ∪ {m} ⊢ goal`).
   *   3. Admits learned rule via `verify` + `alphaGeneralize`, then re-attacks cold.
   *   4. Strictly preserves `VERIFIER-UNKNOWN` and `BUDGET-BLOCKED` everywhere.
   */
  async solveWithLearning(target: DomainProblem): Promise<SolveReport> {
    assertNoOracleLeak(target, 'UniversalECN.solveWithLearning');
    const totalBefore = this.verifier.snapshot();
    const overallT0 = Date.now();
    this.ledgerDepth++;
    try {
      const coldT0 = Date.now();
      const cold = await this.solveCold(target);
      const coldRuleAttempts = (cold.ruleAttempts ?? 0) + cold.ruleMatchAttempts;
      const coldNodesExpanded = cold.nodesExpanded ?? 0;
      const coldIndexBuildOps = cold.indexBuildOps;
      this.recordCost(
        'evaluation',
        `${target.name}:cold`,
        cold.calls,
        coldNodesExpanded,
        coldRuleAttempts,
        Date.now() - coldT0,
      );

      if (cold.status === 'SOLVED-reused' || cold.status === 'SOLVED-composed' || cold.status === 'SOLVED-bricks') {
        if (cold.status === 'SOLVED-bricks' && cold.brickExpansions) {
          this.recordBrickExperience(true, cold.reusedRuleIds, cold.proofSteps ?? [], cold.brickExpansions, target);
        }
        let compressedIds: string[] = [];
        let compressCalls = 0;
        if (cold.status === 'SOLVED-bricks' && this.config.enableMacroCompression && cold.proofSteps) {
          const cBefore = this.verifier.snapshot();
          const cT0 = Date.now();
          try {
            const macros = await compressProofTraceMacros(
              cold.proofSteps,
              target.name,
              this.pack,
              this.verifier,
              this.bricks,
              () => `${this.pack.id.toUpperCase()}_MACRO_${this.nextBrickId++}`,
            );
            for (const m of macros) {
              const placement = this.insertBrickGoverned(m, 'universal');
              if (placement.inserted) compressedIds.push(m.id);
            }
            compressCalls = this.verifier.delta(cBefore).calls;
          } catch (e) {
            if (e instanceof UndecidedVerifierError || e instanceof BrickUndecidedError || e instanceof BudgetStop) {
              return {
                problemName: target.name,
                coldStatus: cold.status,
                finalStatus: e instanceof BudgetStop ? 'BUDGET-BLOCKED' : 'VERIFIER-UNKNOWN',
                enteredClimber: false,
                reusedRuleIds: cold.reusedRuleIds,
                ...(compressedIds.length > 0 ? { discoveredBrickIds: compressedIds } : {}),
                coldCalls: cold.calls,
                climbCalls: 0,
                admissionCalls: this.verifier.delta(cBefore).calls,
                reattackCalls: 0,
                totalCalls: this.verifier.delta(totalBefore).calls,
                coldRuleAttempts,
                climbRuleAttempts: 0,
                reattackRuleAttempts: 0,
                ruleAttempts: coldRuleAttempts,
                climbNodes: 0,
                maxDepthReached: 0,
                indexBuildOps: coldIndexBuildOps,
                wallMs: Date.now() - overallT0,
              };
            }
            throw e;
          } finally {
            this.recordCost(
              'admission',
              `${target.name}:macro-compress`,
              this.verifier.delta(cBefore).calls,
              null,
              null,
              Date.now() - cT0,
            );
          }
        }
        return {
          problemName: target.name,
          coldStatus: cold.status,
          finalStatus: cold.status,
          enteredClimber: false,
          reusedRuleIds: cold.reusedRuleIds,
          ...(compressedIds.length > 0 ? { discoveredBrickIds: compressedIds } : {}),
          ...(cold.brickStepsUsed !== undefined ? { brickStepsUsed: cold.brickStepsUsed } : {}),
          ...(cold.proofSteps ? { proofSteps: cold.proofSteps } : {}),
          coldCalls: cold.calls,
          climbCalls: 0,
          admissionCalls: compressCalls,
          reattackCalls: 0,
          totalCalls: this.verifier.delta(totalBefore).calls,
          coldRuleAttempts,
          climbRuleAttempts: 0,
          reattackRuleAttempts: 0,
          ruleAttempts: coldRuleAttempts,
          climbNodes: 0,
          maxDepthReached: 0,
          indexBuildOps: coldIndexBuildOps,
          wallMs: Date.now() - overallT0,
        };
      }
      if (cold.status === 'VERIFIER-UNKNOWN' || cold.status === 'BUDGET-BLOCKED') {
        return {
          problemName: target.name,
          coldStatus: cold.status,
          finalStatus: cold.status,
          enteredClimber: false,
          reusedRuleIds: [],
          coldCalls: cold.calls,
          climbCalls: 0,
          admissionCalls: 0,
          reattackCalls: 0,
          totalCalls: this.verifier.delta(totalBefore).calls,
          coldRuleAttempts,
          climbRuleAttempts: 0,
          reattackRuleAttempts: 0,
          ruleAttempts: coldRuleAttempts,
          climbNodes: 0,
          maxDepthReached: 0,
          indexBuildOps: coldIndexBuildOps,
          wallMs: Date.now() - overallT0,
        };
      }

      // Optional automatic Contradictions-as-Fuel coupling inside ordinary `solveWithLearning`:
      // Whenever `enableAutoContradictionGuards` is enabled and active structural rules exist,
      // automatically observe misfires, synthesize ScopeGuards on recurrence, and adopt live!
      let autoContradictionReport: ContradictionPassReport | undefined;
      let autoContradictionCalls = 0;
      if (this.config.enableAutoContradictionGuards && this.rules.some((r) => r.active && Boolean(r.structuralProgram))) {
        const acBefore = this.verifier.snapshot();
        const acT0 = Date.now();
        try {
          autoContradictionReport = await this.observeContradictionFeedback(target);
          autoContradictionCalls = autoContradictionReport.verifierCalls;
        } catch (e) {
          if (e instanceof UndecidedVerifierError || e instanceof BudgetStop) {
            return {
              problemName: target.name,
              coldStatus: cold.status,
              finalStatus: e instanceof BudgetStop ? 'BUDGET-BLOCKED' : 'VERIFIER-UNKNOWN',
              enteredClimber: false,
              reusedRuleIds: [],
              coldCalls: cold.calls,
              climbCalls: 0,
              admissionCalls: this.verifier.delta(totalBefore).calls - cold.calls,
              reattackCalls: 0,
              totalCalls: this.verifier.delta(totalBefore).calls,
              coldRuleAttempts,
              climbRuleAttempts: 0,
              reattackRuleAttempts: 0,
              ruleAttempts: coldRuleAttempts,
              climbNodes: 0,
              maxDepthReached: 0,
              indexBuildOps: coldIndexBuildOps,
              wallMs: Date.now() - overallT0,
            };
          }
          throw e;
        } finally {
          this.recordCost(
            'acquisition',
            `${target.name}:contradiction-feedback`,
            this.verifier.delta(acBefore).calls,
            null,
            null,
            Date.now() - acT0,
          );
        }
      }

      // Opt-in Atomic Brick Discovery (integrated into UniversalECN learning & persistence loop)
      let discoveredBrickIds: string[] = [];
      let brickDiscoveryCalls = autoContradictionCalls;
      let accumulatedReattackAttempts = 0;
      let accumulatedReattackIndexBuildOps = 0;
      if (this.config.enableAtomicBricks) {
        const admBefore = this.verifier.snapshot();
        const dT0 = Date.now();
        try {
          const newly = await discoverAtomicBricksFromProblem(
            target,
            this.pack,
            this.verifier,
            this.bricks,
            () => `${this.pack.id.toUpperCase()}_BRICK_${this.nextBrickId++}`,
          );
          for (const b of newly) {
            const placement = this.insertBrickGoverned(b, 'universal');
            if (placement.inserted) discoveredBrickIds.push(b.id);
          }
          brickDiscoveryCalls = autoContradictionCalls + this.verifier.delta(admBefore).calls;
        } catch (e) {
          const admCalls = autoContradictionCalls + this.verifier.delta(admBefore).calls;
          if (e instanceof UndecidedVerifierError || e instanceof BrickUndecidedError || e instanceof BudgetStop) {
            return {
              problemName: target.name,
              coldStatus: cold.status,
              finalStatus: e instanceof BudgetStop ? 'BUDGET-BLOCKED' : 'VERIFIER-UNKNOWN',
              enteredClimber: false,
              reusedRuleIds: [],
              discoveredBrickIds,
              coldCalls: cold.calls,
              climbCalls: 0,
              admissionCalls: admCalls,
              reattackCalls: 0,
              totalCalls: this.verifier.delta(totalBefore).calls,
              coldRuleAttempts,
              climbRuleAttempts: 0,
              reattackRuleAttempts: 0,
              ruleAttempts: coldRuleAttempts,
              climbNodes: 0,
              maxDepthReached: 0,
              indexBuildOps: coldIndexBuildOps + accumulatedReattackIndexBuildOps,
              wallMs: Date.now() - overallT0,
            };
          }
          throw e;
        } finally {
          this.recordCost(
            'acquisition',
            `${target.name}:brick-discovery`,
            this.verifier.delta(admBefore).calls,
            null,
            null,
            Date.now() - dT0,
          );
        }

        if (discoveredBrickIds.length === 0 && cold.brickExpansions) {
          this.recordBrickExperience(false, [], [], cold.brickExpansions, target);
        }
        if (discoveredBrickIds.length > 0) {
          const raT0 = Date.now();
          const reattack = await this.solveCold(target);
          const brickReattackAttempts = (reattack.ruleAttempts ?? 0) + reattack.ruleMatchAttempts;
          accumulatedReattackAttempts += brickReattackAttempts;
          accumulatedReattackIndexBuildOps += reattack.indexBuildOps;
          this.recordCost(
            'evaluation',
            `${target.name}:brick-reattack`,
            reattack.calls,
            reattack.nodesExpanded ?? 0,
            brickReattackAttempts,
            Date.now() - raT0,
          );
          if (reattack.brickExpansions) {
            this.recordBrickExperience(
              reattack.status === 'SOLVED-bricks',
              reattack.reusedRuleIds,
              reattack.proofSteps ?? [],
              reattack.brickExpansions,
              target,
            );
          }
          if (reattack.status === 'VERIFIER-UNKNOWN' || reattack.status === 'BUDGET-BLOCKED') {
            return {
              problemName: target.name,
              coldStatus: cold.status,
              finalStatus: reattack.status,
              enteredClimber: false,
              reusedRuleIds: [],
              discoveredBrickIds,
              coldCalls: cold.calls,
              climbCalls: 0,
              admissionCalls: brickDiscoveryCalls,
              reattackCalls: reattack.calls,
              totalCalls: this.verifier.delta(totalBefore).calls,
              coldRuleAttempts,
              climbRuleAttempts: 0,
              reattackRuleAttempts: accumulatedReattackAttempts,
              ruleAttempts: coldRuleAttempts + accumulatedReattackAttempts,
              climbNodes: 0,
              maxDepthReached: 0,
              indexBuildOps: coldIndexBuildOps + accumulatedReattackIndexBuildOps,
              wallMs: Date.now() - overallT0,
            };
          }
          if (reattack.status === 'SOLVED-bricks' || reattack.status === 'SOLVED-reused' || reattack.status === 'SOLVED-composed') {
            let compressCalls = 0;
            if (reattack.status === 'SOLVED-bricks' && this.config.enableMacroCompression && reattack.proofSteps) {
              const cBefore = this.verifier.snapshot();
              const cT0 = Date.now();
              try {
                const macros = await compressProofTraceMacros(
                  reattack.proofSteps,
                  target.name,
                  this.pack,
                  this.verifier,
                  this.bricks,
                  () => `${this.pack.id.toUpperCase()}_MACRO_${this.nextBrickId++}`,
                );
                for (const m of macros) {
                  const placement = this.insertBrickGoverned(m, 'universal');
                  if (placement.inserted) discoveredBrickIds.push(m.id);
                }
                compressCalls = this.verifier.delta(cBefore).calls;
              } catch (e) {
                if (e instanceof UndecidedVerifierError || e instanceof BrickUndecidedError || e instanceof BudgetStop) {
                  return {
                    problemName: target.name,
                    coldStatus: cold.status,
                    finalStatus: e instanceof BudgetStop ? 'BUDGET-BLOCKED' : 'VERIFIER-UNKNOWN',
                    enteredClimber: false,
                    reusedRuleIds: reattack.reusedRuleIds,
                    discoveredBrickIds,
                    coldCalls: cold.calls,
                    climbCalls: 0,
                    admissionCalls: brickDiscoveryCalls + this.verifier.delta(cBefore).calls,
                    reattackCalls: reattack.calls,
                    totalCalls: this.verifier.delta(totalBefore).calls,
                    coldRuleAttempts,
                    climbRuleAttempts: 0,
                    reattackRuleAttempts: accumulatedReattackAttempts,
                    ruleAttempts: coldRuleAttempts + accumulatedReattackAttempts,
                    climbNodes: 0,
                    maxDepthReached: 0,
                    indexBuildOps: coldIndexBuildOps + accumulatedReattackIndexBuildOps,
                    wallMs: Date.now() - overallT0,
                  };
                }
                throw e;
              } finally {
                this.recordCost(
                  'admission',
                  `${target.name}:macro-compress`,
                  this.verifier.delta(cBefore).calls,
                  null,
                  null,
                  Date.now() - cT0,
                );
              }
            }
            return {
              problemName: target.name,
              coldStatus: cold.status,
              finalStatus: reattack.status,
              enteredClimber: false,
              reusedRuleIds: reattack.reusedRuleIds,
              discoveredBrickIds,
              ...(reattack.brickStepsUsed !== undefined ? { brickStepsUsed: reattack.brickStepsUsed } : {}),
              ...(reattack.proofSteps ? { proofSteps: reattack.proofSteps } : {}),
              coldCalls: cold.calls,
              climbCalls: 0,
              admissionCalls: brickDiscoveryCalls + compressCalls,
              reattackCalls: reattack.calls,
              totalCalls: this.verifier.delta(totalBefore).calls,
              coldRuleAttempts,
              climbRuleAttempts: 0,
              reattackRuleAttempts: accumulatedReattackAttempts,
              ruleAttempts: coldRuleAttempts + accumulatedReattackAttempts,
              climbNodes: 0,
              maxDepthReached: 0,
              indexBuildOps: coldIndexBuildOps + accumulatedReattackIndexBuildOps,
              wallMs: Date.now() - overallT0,
            };
          }
        }
      }

      // Optional practice-only Schematic Rule Proposer (rejected calls are preserved in cumulativeAdmissionCalls!)
      let cumulativeAdmissionCalls = brickDiscoveryCalls;
      if (this.config.enableSchematicProposer) {
        const abs = abstractToSchematicRule(target.premises, target.goal);
        if (abs.valid) {
          const admBefore = this.verifier.snapshot();
          const pT0 = Date.now();
          let admitted: LearnedRule | null = null;
          try {
            admitted = await this.admitSchematicRule(
              { premises: abs.premises, conclusion: abs.conclusion },
              target,
              'schematic-proposer',
              [],
            );
            cumulativeAdmissionCalls += this.verifier.delta(admBefore).calls;
          } catch (e) {
            cumulativeAdmissionCalls += this.verifier.delta(admBefore).calls;
            if (e instanceof UndecidedVerifierError || e instanceof BrickUndecidedError) {
              return {
                problemName: target.name,
                coldStatus: cold.status,
                finalStatus: 'VERIFIER-UNKNOWN',
                enteredClimber: false,
                reusedRuleIds: [],
                ...(discoveredBrickIds.length > 0 ? { discoveredBrickIds } : {}),
                coldCalls: cold.calls,
                climbCalls: 0,
                admissionCalls: cumulativeAdmissionCalls,
                reattackCalls: 0,
                totalCalls: this.verifier.delta(totalBefore).calls,
                coldRuleAttempts,
                climbRuleAttempts: 0,
                reattackRuleAttempts: accumulatedReattackAttempts,
                ruleAttempts: coldRuleAttempts + accumulatedReattackAttempts,
                climbNodes: 0,
                maxDepthReached: 0,
                indexBuildOps: coldIndexBuildOps + accumulatedReattackIndexBuildOps,
                wallMs: Date.now() - overallT0,
              };
            }
            if (e instanceof BudgetStop) {
              return {
                problemName: target.name,
                coldStatus: cold.status,
                finalStatus: 'BUDGET-BLOCKED',
                enteredClimber: false,
                reusedRuleIds: [],
                ...(discoveredBrickIds.length > 0 ? { discoveredBrickIds } : {}),
                coldCalls: cold.calls,
                climbCalls: 0,
                admissionCalls: cumulativeAdmissionCalls,
                reattackCalls: 0,
                totalCalls: this.verifier.delta(totalBefore).calls,
                coldRuleAttempts,
                climbRuleAttempts: 0,
                reattackRuleAttempts: accumulatedReattackAttempts,
                ruleAttempts: coldRuleAttempts + accumulatedReattackAttempts,
                climbNodes: 0,
                maxDepthReached: 0,
                indexBuildOps: coldIndexBuildOps + accumulatedReattackIndexBuildOps,
                wallMs: Date.now() - overallT0,
              };
            }
            throw e;
          } finally {
            this.recordCost(
              'admission',
              `${target.name}:proposer-admit`,
              this.verifier.delta(admBefore).calls,
              null,
              null,
              Date.now() - pT0,
            );
          }

          if (admitted) {
            const raT0 = Date.now();
            const reattack = await this.solveCold(target);
            const propReattackAttempts = (reattack.ruleAttempts ?? 0) + reattack.ruleMatchAttempts;
            accumulatedReattackAttempts += propReattackAttempts;
            accumulatedReattackIndexBuildOps += reattack.indexBuildOps;
            this.recordCost(
              'evaluation',
              `${target.name}:proposer-reattack`,
              reattack.calls,
              reattack.nodesExpanded ?? 0,
              propReattackAttempts,
              Date.now() - raT0,
            );
            const finalStatus: UniversalFinalStatus =
              reattack.status === 'SOLVED-reused' || reattack.status === 'SOLVED-composed' || reattack.status === 'SOLVED-bricks'
                ? 'SOLVED-proposer'
                : reattack.status;
            return {
              problemName: target.name,
              coldStatus: cold.status,
              finalStatus,
              enteredClimber: false,
              reusedRuleIds: reattack.reusedRuleIds,
              admittedRuleId: admitted.id,
              admittedRuleParents: [],
              ...(discoveredBrickIds.length > 0 ? { discoveredBrickIds } : {}),
              coldCalls: cold.calls,
              climbCalls: 0,
              admissionCalls: cumulativeAdmissionCalls,
              reattackCalls: reattack.calls,
              totalCalls: this.verifier.delta(totalBefore).calls,
              coldRuleAttempts,
              climbRuleAttempts: 0,
              reattackRuleAttempts: accumulatedReattackAttempts,
              ruleAttempts: coldRuleAttempts + accumulatedReattackAttempts,
              climbNodes: 0,
              maxDepthReached: 0,
              indexBuildOps: coldIndexBuildOps + accumulatedReattackIndexBuildOps,
              wallMs: Date.now() - overallT0,
            };
          }
        }
      }

      // Isolated iterative-deepening wall climber
      const climbBefore = this.verifier.snapshot();
      const clT0 = Date.now();
      const frozenRules = JSON.parse(JSON.stringify(this.rules)) as LearnedRule[];
      const climbStats = { climbNodes: 0, ruleAttempts: 0, maxDepthReached: 0, indexBuildOps: 0 };
      let climbed: { solved: boolean; parentIds: string[] } = { solved: false, parentIds: [] };

      try {
        for (let depthLimit = 1; depthLimit <= this.config.maxClimbDepth; depthLimit++) {
          climbed = await this.climbRecursive(target, cold.captures, frozenRules, 1, depthLimit, climbStats);
          if (climbed.solved) break;
        }
      } catch (e) {
        const climbCalls = this.verifier.delta(climbBefore).calls;
        if (e instanceof UndecidedVerifierError || e instanceof BrickUndecidedError || e instanceof BudgetStop) {
          return {
            problemName: target.name,
            coldStatus: cold.status,
            finalStatus: e instanceof BudgetStop ? 'BUDGET-BLOCKED' : 'VERIFIER-UNKNOWN',
            enteredClimber: true,
            reusedRuleIds: [],
            ...(discoveredBrickIds.length > 0 ? { discoveredBrickIds } : {}),
            coldCalls: cold.calls,
            climbCalls,
            admissionCalls: cumulativeAdmissionCalls,
            reattackCalls: 0,
            totalCalls: this.verifier.delta(totalBefore).calls,
            coldRuleAttempts,
            climbRuleAttempts: climbStats.ruleAttempts,
            reattackRuleAttempts: accumulatedReattackAttempts,
            ruleAttempts: coldRuleAttempts + climbStats.ruleAttempts + accumulatedReattackAttempts,
            climbNodes: climbStats.climbNodes,
            maxDepthReached: climbStats.maxDepthReached,
            indexBuildOps: coldIndexBuildOps + climbStats.indexBuildOps + accumulatedReattackIndexBuildOps,
            wallMs: Date.now() - overallT0,
          };
        }
        throw e;
      } finally {
        this.recordCost(
          'acquisition',
          `${target.name}:wall-climb`,
          this.verifier.delta(climbBefore).calls,
          climbStats.climbNodes,
          climbStats.ruleAttempts,
          Date.now() - clT0,
        );
      }
      const climbCalls = this.verifier.delta(climbBefore).calls;

      if (!climbed.solved) {
        return {
          problemName: target.name,
          coldStatus: cold.status,
          finalStatus: 'UNSOLVED',
          enteredClimber: true,
          reusedRuleIds: [],
          ...(discoveredBrickIds.length > 0 ? { discoveredBrickIds } : {}),
          ...(autoContradictionReport ? { contradictionReport: autoContradictionReport } : {}),
          coldCalls: cold.calls,
          climbCalls,
          admissionCalls: cumulativeAdmissionCalls,
          reattackCalls: 0,
          totalCalls: this.verifier.delta(totalBefore).calls,
          coldRuleAttempts,
          climbRuleAttempts: climbStats.ruleAttempts,
          reattackRuleAttempts: accumulatedReattackAttempts,
          ruleAttempts: coldRuleAttempts + climbStats.ruleAttempts + accumulatedReattackAttempts,
          climbNodes: climbStats.climbNodes,
          maxDepthReached: climbStats.maxDepthReached,
          indexBuildOps: coldIndexBuildOps + climbStats.indexBuildOps + accumulatedReattackIndexBuildOps,
          wallMs: Date.now() - overallT0,
        };
      }

      // Abstract the climbed wall into a reusable schematic rule & verify via alphaGeneralize
      const admBefore = this.verifier.snapshot();
      const caT0 = Date.now();
      let admitted: LearnedRule | null = null;
      try {
        const abs = abstractToSchematicRule(target.premises, target.goal);
        if (abs.valid) {
          admitted = await this.admitSchematicRule(
            { premises: abs.premises, conclusion: abs.conclusion },
            target,
            'self-curriculum',
            climbed.parentIds,
          );
        }
      } catch (e) {
        cumulativeAdmissionCalls += this.verifier.delta(admBefore).calls;
        if (e instanceof UndecidedVerifierError || e instanceof BrickUndecidedError || e instanceof BudgetStop) {
          return {
            problemName: target.name,
            coldStatus: cold.status,
            finalStatus: e instanceof BudgetStop ? 'BUDGET-BLOCKED' : 'VERIFIER-UNKNOWN',
            enteredClimber: true,
            reusedRuleIds: [],
            ...(discoveredBrickIds.length > 0 ? { discoveredBrickIds } : {}),
            coldCalls: cold.calls,
            climbCalls,
            admissionCalls: cumulativeAdmissionCalls,
            reattackCalls: 0,
            totalCalls: this.verifier.delta(totalBefore).calls,
            coldRuleAttempts,
            climbRuleAttempts: climbStats.ruleAttempts,
            reattackRuleAttempts: accumulatedReattackAttempts,
            ruleAttempts: coldRuleAttempts + climbStats.ruleAttempts + accumulatedReattackAttempts,
            climbNodes: climbStats.climbNodes,
            maxDepthReached: climbStats.maxDepthReached,
            indexBuildOps: coldIndexBuildOps + climbStats.indexBuildOps + accumulatedReattackIndexBuildOps,
            wallMs: Date.now() - overallT0,
          };
        }
        throw e;
      } finally {
        this.recordCost(
          'admission',
          `${target.name}:climb-admit`,
          this.verifier.delta(admBefore).calls,
          null,
          null,
          Date.now() - caT0,
        );
      }
      cumulativeAdmissionCalls += this.verifier.delta(admBefore).calls;

      const crT0 = Date.now();
      const reattack = await this.solveCold(target);
      const climbReattackAttempts = (reattack.ruleAttempts ?? 0) + reattack.ruleMatchAttempts;
      accumulatedReattackAttempts += climbReattackAttempts;
      accumulatedReattackIndexBuildOps += reattack.indexBuildOps;
      this.recordCost(
        'evaluation',
        `${target.name}:climb-reattack`,
        reattack.calls,
        reattack.nodesExpanded ?? 0,
        climbReattackAttempts,
        Date.now() - crT0,
      );
      const finalStatus: UniversalFinalStatus =
        reattack.status === 'SOLVED-reused' || reattack.status === 'SOLVED-composed' || reattack.status === 'SOLVED-bricks'
          ? 'SOLVED-self-curriculum'
          : reattack.status;

      return {
        problemName: target.name,
        coldStatus: cold.status,
        finalStatus,
        enteredClimber: true,
        reusedRuleIds: reattack.reusedRuleIds,
        admittedRuleId: admitted?.id,
        admittedRuleParents: admitted?.parents,
        ...(discoveredBrickIds.length > 0 ? { discoveredBrickIds } : {}),
        coldCalls: cold.calls,
        climbCalls,
        admissionCalls: cumulativeAdmissionCalls,
        reattackCalls: reattack.calls,
        totalCalls: this.verifier.delta(totalBefore).calls,
        coldRuleAttempts,
        climbRuleAttempts: climbStats.ruleAttempts,
        reattackRuleAttempts: accumulatedReattackAttempts,
        ruleAttempts: coldRuleAttempts + climbStats.ruleAttempts + accumulatedReattackAttempts,
        climbNodes: climbStats.climbNodes,
        maxDepthReached: climbStats.maxDepthReached,
        indexBuildOps: coldIndexBuildOps + climbStats.indexBuildOps + accumulatedReattackIndexBuildOps,
        wallMs: Date.now() - overallT0,
      };
    } finally {
      this.ledgerDepth--;
    }
  }

  /**
   * Non-mutating deeper-search evaluation: runs `solveCold` and, if `UNSOLVED`,
   * invokes the exact existing `climbRecursive` up to `maxClimbDepth` without
   * admitting, mutating, or persisting any rules, bricks, experience, admission
   * history, or feedback histories.
   */
  async solveWithBoundedClimb(
    target: DomainProblem,
    options: BoundedClimbOptions = {},
  ): Promise<BoundedClimbReport> {
    assertNoOracleLeak(target, 'UniversalECN.solveWithBoundedClimb');
    const maxClimbDepth = options.maxClimbDepth ?? this.config.maxClimbDepth;
    const maxBranchesPerNode = options.maxBranchesPerNode ?? this.config.maxBranchesPerNode;
    if (!Number.isSafeInteger(maxClimbDepth) || maxClimbDepth < 0) {
      throw new RangeError(`Invalid maxClimbDepth: expected integer >= 0, got ${String(maxClimbDepth)}`);
    }
    if (!Number.isSafeInteger(maxBranchesPerNode) || maxBranchesPerNode < 1) {
      throw new RangeError(`Invalid maxBranchesPerNode: expected integer >= 1, got ${String(maxBranchesPerNode)}`);
    }

    const totalBefore = this.verifier.snapshot();
    const overallT0 = Date.now();
    this.ledgerDepth++;
    try {
      const coldT0 = Date.now();
      const cold = await this.solveCold(target);
      const coldWallMs = Date.now() - coldT0;
      const coldAttempts = (cold.ruleAttempts ?? 0) + cold.ruleMatchAttempts;
      this.recordCost(
        'evaluation',
        `${target.name}:bounded-cold`,
        cold.calls,
        cold.nodesExpanded ?? 0,
        coldAttempts,
        coldWallMs,
      );

      if (cold.status !== 'UNSOLVED' || maxClimbDepth === 0) {
        return {
          problemName: target.name,
          coldStatus: cold.status,
          finalStatus: cold.status,
          enteredClimber: false,
          reusedRuleIds: cold.reusedRuleIds,
          coldCalls: cold.calls,
          climbCalls: 0,
          totalCalls: this.verifier.delta(totalBefore).calls,
          ruleAttempts: coldAttempts,
          climbNodes: 0,
          maxDepthReached: 0,
          indexBuildOps: cold.indexBuildOps,
          wallMs: Date.now() - overallT0,
        };
      }

      const climbBefore = this.verifier.snapshot();
      const climbT0 = Date.now();
      const frozenRules = JSON.parse(JSON.stringify(this.rules)) as LearnedRule[];
      const climbStats = { climbNodes: 0, ruleAttempts: 0, maxDepthReached: 0, indexBuildOps: 0 };
      let climbed: { solved: boolean; parentIds: string[] } = { solved: false, parentIds: [] };

      try {
        for (let depthLimit = 1; depthLimit <= maxClimbDepth; depthLimit++) {
          climbed = await this.climbRecursive(
            target,
            cold.captures,
            frozenRules,
            1,
            depthLimit,
            climbStats,
            maxBranchesPerNode,
          );
          if (climbed.solved) break;
        }
      } catch (e) {
        const climbCalls = this.verifier.delta(climbBefore).calls;
        if (e instanceof UndecidedVerifierError || e instanceof BrickUndecidedError || e instanceof BudgetStop) {
          return {
            problemName: target.name,
            coldStatus: cold.status,
            finalStatus: e instanceof BudgetStop ? 'BUDGET-BLOCKED' : 'VERIFIER-UNKNOWN',
            enteredClimber: true,
            reusedRuleIds: [],
            coldCalls: cold.calls,
            climbCalls,
            totalCalls: this.verifier.delta(totalBefore).calls,
            ruleAttempts: coldAttempts + climbStats.ruleAttempts,
            climbNodes: climbStats.climbNodes,
            maxDepthReached: climbStats.maxDepthReached,
            indexBuildOps: cold.indexBuildOps + climbStats.indexBuildOps,
            wallMs: Date.now() - overallT0,
          };
        }
        throw e;
      } finally {
        this.recordCost(
          'evaluation',
          `${target.name}:bounded-climb`,
          this.verifier.delta(climbBefore).calls,
          climbStats.climbNodes,
          climbStats.ruleAttempts,
          Date.now() - climbT0,
        );
      }

      const climbCalls = this.verifier.delta(climbBefore).calls;
      return {
        problemName: target.name,
        coldStatus: cold.status,
        finalStatus: climbed.solved ? 'SOLVED-climbed' : 'UNSOLVED',
        enteredClimber: true,
        reusedRuleIds: climbed.solved ? climbed.parentIds : [],
        coldCalls: cold.calls,
        climbCalls,
        totalCalls: this.verifier.delta(totalBefore).calls,
        ruleAttempts: coldAttempts + climbStats.ruleAttempts,
        climbNodes: climbStats.climbNodes,
        maxDepthReached: climbStats.maxDepthReached,
        indexBuildOps: cold.indexBuildOps + climbStats.indexBuildOps,
        wallMs: Date.now() - overallT0,
      };
    } finally {
      this.ledgerDepth--;
    }
  }

  private async climbRecursive(
    problem: DomainProblem,
    captures: Array<{ term: Term; ruleId: string; tuple: number[] }>,
    frozenRules: readonly LearnedRule[],
    depth: number,
    depthLimit: number,
    stats?: { climbNodes: number; ruleAttempts: number; maxDepthReached: number; indexBuildOps?: number },
    maxBranchesOverride?: number,
  ): Promise<{ solved: boolean; parentIds: string[] }> {
    if (depth > depthLimit) return { solved: false, parentIds: [] };
    if (stats) {
      stats.climbNodes++;
      if (depth > stats.maxDepthReached) stats.maxDepthReached = depth;
    }

    const ranked = [...captures].sort(
      (a, b) =>
        genericGapRelevance(b.term, problem.premises, problem.goal) -
        genericGapRelevance(a.term, problem.premises, problem.goal),
    );

    const branchCap = maxBranchesOverride ?? this.config.maxBranchesPerNode;
    const soundCandidates: Array<{ term: Term; ruleId: string }> = [];
    for (const c of ranked) {
      if (soundCandidates.length >= branchCap) break;
      const v = await this.verifyStrict(problem.premises, c.term, 'climb-mid-sound');
      if (!v.ok) continue;
      soundCandidates.push({ term: c.term, ruleId: c.ruleId });
    }

    for (const cand of soundCandidates) {
      const residual: DomainProblem = {
        name: `${problem.name}__d${depth}`,
        premises: [...problem.premises, cand.term],
        goal: problem.goal,
      };
      const child = await this.solveCold(residual, frozenRules);
      if (stats) {
        stats.ruleAttempts += child.ruleMatchAttempts;
        if (stats.indexBuildOps !== undefined) stats.indexBuildOps += child.indexBuildOps;
      }
      if (child.status === 'VERIFIER-UNKNOWN') {
        throw new UndecidedVerifierError({ ok: false, label: 'UNKNOWN-verifier', decider: this.pack.id });
      }
      if (child.status === 'BUDGET-BLOCKED') {
        throw new BudgetStop(this.verifier.calls, this.config.maxVerifierCalls, 'climb-child');
      }
      if (child.status === 'SOLVED-reused' || child.status === 'SOLVED-composed') {
        return { solved: true, parentIds: [...new Set([cand.ruleId, ...child.reusedRuleIds])] };
      }
      if (depth < depthLimit && child.captures.length > 0) {
        const deeper = await this.climbRecursive(
          residual,
          child.captures,
          frozenRules,
          depth + 1,
          depthLimit,
          stats,
          maxBranchesOverride,
        );
        if (deeper.solved) {
          return { solved: true, parentIds: [...new Set([cand.ruleId, ...deeper.parentIds])] };
        }
      }
    }
    return { solved: false, parentIds: [] };
  }

  /**
   * Learn a structural path-projection rule from a valid birth problem.
   *
   * Verifies BOTH the birth problem AND 3 fresh alpha-renamed copies of the birth
   * problem against the real domain verifier (Z3 / truth-table / matrix judge).
   * Because the learned rule is a structural path extractor without premise-operator
   * or cross-position equality guards at birth, it can genuinely over-fire on
   * unseen shapes and be refined via `observeContradictionFeedback`.
   */
  async trainStructuralRule(problem: DomainProblem): Promise<{
    admitted: boolean;
    rule?: LearnedRule;
    verifierCalls: number;
  }> {
    assertNoOracleLeak(problem, 'UniversalECN.trainStructuralRule');
    const ownedProblem: DomainProblem = JSON.parse(JSON.stringify(problem));
    const before = this.verifier.snapshot();
    const ledgerT0 = Date.now();
    let completed = false;
    try {
      const prog = extractStructuralProgram(ownedProblem.premises, ownedProblem.goal);
      if (!prog) {
        completed = true;
        return { admitted: false, verifierCalls: 0 };
      }

      // Verify birth problem + 3 alpha-renamed copies via the real domain verifier
      const v0 = await this.verifyStrict(ownedProblem.premises, ownedProblem.goal, 'structural-birth-check');
      if (!v0.ok) {
        completed = true;
        return { admitted: false, verifierCalls: this.verifier.delta(before).calls };
      }

      const vars = new Set<string>();
      for (const p of ownedProblem.premises) collectVars(p, vars);
      collectVars(ownedProblem.goal, vars);
      const varList = [...vars].sort();

      for (let trial = 1; trial <= 3; trial++) {
        const env = new Map<string, Term>();
        varList.forEach((v, idx) => env.set(v, V(`sb_${trial}_${idx}`)));
        const renP = ownedProblem.premises.map((p) => substitute(p, env));
        const renG = evalStructuralProgram(prog, renP);
        if (!renG) {
          completed = true;
          return { admitted: false, verifierCalls: this.verifier.delta(before).calls };
        }
        const vt = await this.verifyStrict(renP, renG, 'structural-birth-alpha');
        if (!vt.ok) {
          completed = true;
          return { admitted: false, verifierCalls: this.verifier.delta(before).calls };
        }
      }

      const rule: LearnedRule = {
        id: `${this.pack.id.toUpperCase()}_R${this.nextId++}`,
        premises: ownedProblem.premises,
        conclusion: ownedProblem.goal,
        arity: ownedProblem.premises.length,
        active: true,
        origin: 'structural-birth',
        parents: [],
        birthName: ownedProblem.name,
        birthPremises: JSON.parse(JSON.stringify(ownedProblem.premises)),
        birthGoal: JSON.parse(JSON.stringify(ownedProblem.goal)),
        structuralProgram: JSON.parse(JSON.stringify(prog)),
      };
      const placement = this.insertRuleGoverned(rule, 'birth-checked');
      completed = true;
      if (!placement.inserted) {
        return { admitted: false, verifierCalls: this.verifier.delta(before).calls };
      }
      this.successesByRule.set(rule.id, [JSON.parse(JSON.stringify(ownedProblem.premises))]);
      return { admitted: true, rule: JSON.parse(JSON.stringify(rule)), verifierCalls: this.verifier.delta(before).calls };
    } finally {
      if (this.ledgerDepth === 0) {
        const calls = this.verifier.delta(before).calls;
        if (completed || calls > 0) {
          this.recordCost('acquisition', `structural:${ownedProblem.name}`, calls, null, null, Date.now() - ledgerT0);
        }
      }
    }
  }

  /**
   * Domain-agnostic Contradictions-as-Fuel pass:
   * Observes EVERY active rule on `problem.premises` (no rule selected by name).
   * When a rule's pattern matches but the domain verifier REFUTES its output
   * (`REJECTED-invalid` + countermodel), records the refutation. On recurrence
   * >= `contradictionRecurrence`, synthesizes a minimal `ScopeGuard`, admits the
   * guarded child rule, and deactivates the unguarded parent live!
   */
  async observeContradictionFeedback(problem: DomainProblem): Promise<ContradictionPassReport> {
    assertNoOracleLeak(problem, 'UniversalECN.observeContradictionFeedback');
    const before = this.verifier.snapshot();
    const ledgerT0 = Date.now();
    let checked = 0;
    let scopeExcluded = 0;
    let succeeded = 0;
    let refuted = 0;
    let unusableRejections = 0;
    const guardsAdmitted: string[] = [];
    const deactivated: string[] = [];
    let completed = false;

    try {
      const activeSnapshot = this.rules.filter((r) => r.active);
      for (const rule of activeSnapshot) {
        if (!rule.active || rule.arity > problem.premises.length) continue;
        for (const tuple of orderedTuples(problem.premises.length, rule.arity)) {
          if (!rule.active) break;
          const xs = tuple.map((i) => problem.premises[i]);
          if (rule.guard && !evaluateScopeGuard(rule.guard, xs)) {
            scopeExcluded++;
            continue;
          }
          let out: Term | null = null;
          if (rule.structuralProgram) {
            out = evalStructuralProgram(rule.structuralProgram, xs);
          } else {
            const matches = matchTuple(rule.premises, xs, this.symmetricOps, 2);
            if (matches.length > 0) out = substitute(rule.conclusion, matches[0]);
          }
          if (!out) continue;
          if (problem.premises.some((p) => termEquals(p, out!))) continue;

          checked++;
          const v = await this.verifyStrict(problem.premises, out, 'contradiction-observe');
          if (v.ok) {
            succeeded++;
            const list = this.successesByRule.get(rule.id) ?? [];
            list.push(xs);
            this.successesByRule.set(rule.id, list);
          } else {
            const isInconsistent = v.detail?.startsWith('inconsistent-premises:') === true;
            const hasCountermodel =
              v.countermodel !== undefined &&
              v.countermodel !== null &&
              Object.keys(v.countermodel).length > 0;
            if (isInconsistent || !hasCountermodel) {
              unusableRejections++;
              continue;
            }

            refuted++;
            const refs = this.refutationsByRule.get(rule.id) ?? [];
            refs.push(xs);
            this.refutationsByRule.set(rule.id, refs);

            if (refs.length >= this.config.contradictionRecurrence) {
              const succs = this.successesByRule.get(rule.id) ?? [rule.birthPremises];
              const guard = synthesizeContrastGuard(succs, refs);
              if (guard) {
                const mergedTerms = rule.guard ? [...rule.guard.terms, ...guard.terms] : guard.terms;
                const guarded: LearnedRule = {
                  id: `${this.pack.id.toUpperCase()}_R${this.nextId++}`,
                  premises: rule.premises,
                  conclusion: rule.conclusion,
                  arity: rule.arity,
                  active: true,
                  origin: 'contradiction-guard',
                  parents: [rule.id],
                  birthName: rule.birthName,
                  birthPremises: rule.birthPremises,
                  birthGoal: rule.birthGoal,
                  guard: { terms: mergedTerms },
                  ...(rule.structuralProgram ? { structuralProgram: rule.structuralProgram } : {}),
                };
                const placement = this.insertRuleGoverned(guarded, 'birth-checked');
                if (placement.inserted) {
                  this.successesByRule.set(guarded.id, [...succs]);
                  rule.active = false;
                  if (this.config.enableGovernedAdmission) {
                    rule.lifecycleState = 'deactivated';
                  }
                  guardsAdmitted.push(guarded.id);
                  deactivated.push(rule.id);
                }
              }
            }
          }
        }
      }

      completed = true;
      return {
        problemName: problem.name,
        checked,
        scopeExcluded,
        succeeded,
        refuted,
        ...(unusableRejections > 0 ? { unusableRejections } : {}),
        guardsAdmitted,
        deactivated,
        verifierCalls: this.verifier.delta(before).calls,
      };
    } finally {
      if (this.ledgerDepth === 0) {
        const calls = this.verifier.delta(before).calls;
        if (completed || calls > 0) {
          this.recordCost('acquisition', `contradiction:${problem.name}`, calls, null, null, Date.now() - ledgerT0);
        }
      }
    }
  }
}
