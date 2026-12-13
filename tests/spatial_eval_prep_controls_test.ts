/**
 * Spatial Evaluation Preparation Controls & Negative-Control Suite.
 *
 * Engineering controls only (not a scientific evaluation):
 *   - P1:  `UniversalECN.solveWithBoundedClimb` non-mutation, exact `ruleAttempts`
 *          & `climbNodes`, `CostLedger` reconciliation, and terminal preservation.
 *   - P2:  Broader 10-rule supplied spatial foundation (`SPATIAL_FOUNDATION_10`)
 *          verifies 10/10 under frozen `SpatialGeoPack`.
 *   - P3:  Deterministic `synthesizeStatic2StepComposites` with symmetric-op swap,
 *          canonical deduplication, grammar disclosure, and truncation flags.
 *   - P4:  Deterministic 5-seed `sampleStaticSubsetFreeze` (canonical ID ordering)
 *          and `analyzeLibraryCoverageAndComplexity` coverage/complexity checks.
 *   - P5:  End-to-end supervised smoke of `tests/spatial_blind_eval_runner.ts`
 *          in explicit `--mode synthetic-smoke` (all 13 arms, high-depth
 *          pack-call-amortized formula, 5 random seeds, continuous checkpoints,
 *          raw logs, read-only pool SHA-256, and exclusive output dir refusal).
 *   - N1a: Negative control — copied practice task in held-out with deliberately
 *          wrong `expectedLabel` -> exits non-zero, `INELIGIBLE-POOL`, input
 *          preserved, never emits `RETENTION-ADVANTAGE-*`.
 *   - N1b: Negative control — missing `expectedLabel`, duplicate IDs, and
 *          production-mode schema/brief/split violations -> `INVALID-INTAKE`.
 *   - N1c: Classifier controls — equal-count/different-task-set paired split
 *          (`MIXED-PAIRED-COVERAGE-SPLIT`), budget-blocked high-depth gap
 *          (`RETENTION-ADVANTAGE-COVERAGE-UNDER-BUDGET-CAP`), static tie visibility,
 *          and negative-control soundness violation (`SOUNDNESS-VIOLATION`).
 *   - N2a: Acquisition search-work measurement control — ordinary `solveWithLearning`
 *          populates non-null `ruleAttempts` and `climbNodes` across cold, climb,
 *          reattack, `CostLedger`, and partial `BUDGET-BLOCKED` stops.
 *   - N2b: Costly-acquisition classifier control — `1,000,000` acquisition rule
 *          attempts CANNOT yield `RETENTION-ADVANTAGE-COST-END-TO-END`; missing
 *          acquisition search counters yield `INCOMPLETE-RUN`.
 *   - N3a: SIGTERM-resistant worker control — exact `runSupervisedChildAsync`
 *          escalates to `SIGKILL` cleanly within `timeout + grace`, banking raw log.
 *   - N3b: Acquisition-stall control — practice phase stalls under deadline,
 *          forcibly killed, earlier completed practice rows + raw log + typed
 *          partial report survive on disk.
 *   - N3c: Midstream-crash control — runner aborts mid-evaluation, earlier
 *          completed held-out rows (`checkpoints/rows.ndjson`), saved freezes,
 *          raw logs, and typed `PARTIAL_RESULTS.json` survive on disk.
 *   - N4a: Two-acquired-rule causal control — individual per-rule removal/restore
 *          runs separately per active acquired rule and differs from distinctly
 *          labeled joint removal; failed-restoration incompleteness gates verdict.
 *   - N5a: Canonical equivalence & comparator controls — premise-permuted,
 *          alpha-renamed, and `disjoint_xy`-swapped rules match static pool;
 *          bounded `maxBacktrackSteps` exhaustion reports `incomplete` (not false
 *          non-membership); distinct recorded parent IDs labeled accurately.
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { DomainProblem, EngineFreeze, UniversalECN } from '../src/core/universalEngine';
import { checkRuleStructuralEquivalence } from '../src/core/governance';
import { createSpatialGeoPack, parseSpatialGeo } from '../src/domains/spatialGeoPack';
import {
  RANDOM_SUBSET_SEEDS,
  SPATIAL_FOUNDATION_10,
  SPATIAL_SYMMETRIC_OP_SET,
  analyzeLibraryCoverageAndComplexity,
  buildSpatialFoundationFreeze,
  createObservedSpatialPack,
  sampleStaticSubsetFreeze,
  synthesizeStatic2StepComposites,
} from '../src/domains/spatialFoundation';
import {
  AuthoredSpatialTask,
  IndividualAblationRow,
  WorkerResult,
  buildIndividualAblationRow,
  buildJointAblationRow,
  buildLearnerTaskPayload,
  classifyEvaluationOutcome,
  runSupervisedChildAsync,
  sumWorkerMetrics,
  validatePoolIntake,
} from './spatial_blind_eval_runner';

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed++;
    console.error(`  [FAIL] ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function mkProb(name: string, premises: string[], goal: string): DomainProblem {
  return {
    name,
    premises: premises.map(parseSpatialGeo),
    goal: parseSpatialGeo(goal),
  };
}

function mkWorkerRow(
  problemName: string,
  outcome: WorkerResult['outcome'],
  packCalls: number,
  nativeChecks: number,
  ruleAttempts: number,
  climbNodes = 0,
  classification?: string,
): WorkerResult {
  return {
    pid: 1,
    mode: 'bounded-climb',
    problemName,
    status: outcome === 'SOLVED' ? 'SOLVED-reused' : outcome,
    outcome,
    ...(classification ? { classification } : {}),
    reusedRuleIds: [],
    packCalls,
    nativeChecks: { premiseChecks: nativeChecks / 2, entailmentChecks: nativeChecks / 2, totalChecks: nativeChecks },
    ruleAttempts,
    climbNodes,
    maxDepthReached: climbNodes > 0 ? 1 : 0,
    wallMs: 10,
    supervisorWallMs: 12,
    stateUnchanged: true,
    allTogglesVerified: true,
  };
}

async function run(): Promise<void> {
  console.log('=== SPATIAL EVALUATION PREPARATION — CONTROLS & NEGATIVE CONTROLS ===');

  const repoRoot = path.resolve(__dirname, '..');
  const tsNodeBin = path.join(repoRoot, 'node_modules', 'ts-node', 'dist', 'bin.js');
  const runnerScript = path.join(repoRoot, 'tests', 'spatial_blind_eval_runner.ts');

  // ── P2: Broader 10-rule supplied foundation ────────────────────────────────
  console.log('\n[P2] Frozen 10-rule supplied spatial foundation');
  const foundBuild = await buildSpatialFoundationFreeze(200);
  check(
    'P2 All 10 supplied spatial foundation axioms verify SOLVED-valid & admit cleanly',
    foundBuild.admitted === SPATIAL_FOUNDATION_10.length &&
      foundBuild.freeze.rules.length === 10 &&
      foundBuild.packCalls === 20 &&
      foundBuild.nativeChecks.totalChecks === 40 &&
      foundBuild.ledger.totals.verifierCalls === 20,
    `admitted=${foundBuild.admitted}/10 packCalls=${foundBuild.packCalls} nativeChecks=${foundBuild.nativeChecks.totalChecks}`,
  );

  // ── P1: solveWithBoundedClimb non-mutation, counters & terminals ───────────
  console.log('\n[P1] Non-mutating solveWithBoundedClimb & search-work counters');
  const obs1 = createObservedSpatialPack();
  const climbEng = new UniversalECN(obs1.pack, {
    maxVerifierCalls: 500,
    maxClimbDepth: 2,
    maxBranchesPerNode: 8,
    enableSchematicProposer: false,
    enableAtomicBricks: false,
    enableAutoContradictionGuards: false,
    enableGovernedAdmission: true,
    enableCostLedger: true,
  });
  climbEng.importFreeze(foundBuild.freeze);
  const freezeBeforeClimb = JSON.stringify(climbEng.exportFreeze());

  const rReused = await climbEng.solveWithBoundedClimb(
    mkProb('p1_reuse', ['left_of(A, B)', 'left_of(B, C)'], 'left_of(A, C)'),
  );
  const rComp = await climbEng.solveWithBoundedClimb(
    mkProb('p1_comp', ['inside_3d(A, B)', 'left_of(B, C)'], 'left_of(A, C)'),
  );
  const rClimbed = await climbEng.solveWithBoundedClimb(
    mkProb('p1_climb', ['left_of(A, B)', 'left_of(B, C)', 'left_of(C, D)', 'left_of(D, E)'], 'left_of(A, E)'),
  );
  const rUnsolved = await climbEng.solveWithBoundedClimb(
    mkProb('p1_unsolved', ['left_of(A, B)'], 'left_of(B, A)'),
  );
  const freezeAfterClimb = JSON.stringify(climbEng.exportFreeze());
  const climbLedger = climbEng.getCostLedgerSnapshot();

  const unkPack = createSpatialGeoPack({
    solverCheckHook: async (stage) => (stage === 'entailment' ? 'unknown' : null),
  });
  const unkEng = new UniversalECN(unkPack, {
    maxVerifierCalls: 50,
    maxClimbDepth: 2,
    enableGovernedAdmission: true,
    enableCostLedger: true,
  });
  unkEng.importFreeze(foundBuild.freeze);
  const unkBefore = JSON.stringify(unkEng.exportFreeze());
  const rUnk = await unkEng.solveWithBoundedClimb(
    mkProb('p1_unk', ['left_of(A, B)', 'left_of(B, C)', 'left_of(C, D)', 'left_of(D, E)'], 'left_of(A, E)'),
  );
  const unkAfter = JSON.stringify(unkEng.exportFreeze());

  const obsBud = createObservedSpatialPack();
  const budEng = new UniversalECN(obsBud.pack, {
    maxVerifierCalls: 2,
    maxClimbDepth: 2,
    enableGovernedAdmission: true,
    enableCostLedger: true,
  });
  budEng.importFreeze(foundBuild.freeze);
  const budBefore = JSON.stringify(budEng.exportFreeze());
  const rBud = await budEng.solveWithBoundedClimb(
    mkProb('p1_bud', ['left_of(A, B)', 'left_of(B, C)', 'left_of(C, D)', 'left_of(D, E)'], 'left_of(A, E)'),
  );
  const budAfter = JSON.stringify(budEng.exportFreeze());

  check(
    'P1 solveWithBoundedClimb preserves learning state identically across all outcomes, counts ruleAttempts/climbNodes & reconciles CostLedger',
    freezeBeforeClimb === freezeAfterClimb &&
      rReused.finalStatus === 'SOLVED-reused' &&
      !rReused.enteredClimber &&
      rReused.climbNodes === 0 &&
      rReused.ruleAttempts > 0 &&
      rComp.finalStatus === 'SOLVED-composed' &&
      !rComp.enteredClimber &&
      rComp.ruleAttempts > 0 &&
      rClimbed.coldStatus === 'UNSOLVED' &&
      rClimbed.finalStatus === 'SOLVED-climbed' &&
      rClimbed.enteredClimber &&
      rClimbed.climbNodes >= 1 &&
      rClimbed.maxDepthReached >= 1 &&
      rClimbed.ruleAttempts > rComp.ruleAttempts &&
      rUnsolved.finalStatus === 'UNSOLVED' &&
      climbLedger.totals.verifierCalls === climbEng.verifier.calls &&
      rUnk.finalStatus === 'VERIFIER-UNKNOWN' &&
      unkBefore === unkAfter &&
      unkEng.getCostLedgerSnapshot().totals.verifierCalls === unkEng.verifier.calls &&
      rBud.finalStatus === 'BUDGET-BLOCKED' &&
      budEng.verifier.calls === 2 &&
      budBefore === budAfter &&
      budEng.getCostLedgerSnapshot().totals.verifierCalls === 2,
    `climbedNodes=${rClimbed.climbNodes} climbedAttempts=${rClimbed.ruleAttempts} ledger=${climbLedger.totals.verifierCalls}/${climbEng.verifier.calls} bud=${rBud.totalCalls}`,
  );

  // ── P3: Deterministic static 2-step synthesis & bounds ─────────────────────
  console.log('\n[P3] Deterministic static 2-step composition baseline, symmetry swap & bounds');
  const staticA = await synthesizeStatic2StepComposites(foundBuild.freeze, {
    maxCandidates: 128,
    maxVerifierCalls: 500,
    maxArity: 4,
  });
  const staticB = await synthesizeStatic2StepComposites(foundBuild.freeze, {
    maxCandidates: 128,
    maxVerifierCalls: 500,
    maxArity: 4,
  });
  const staticCapped = await synthesizeStatic2StepComposites(foundBuild.freeze, {
    maxCandidates: 3,
    maxVerifierCalls: 500,
    maxArity: 4,
  });
  const staticBudgeted = await synthesizeStatic2StepComposites(foundBuild.freeze, {
    maxCandidates: 128,
    maxVerifierCalls: 3,
    maxArity: 4,
  });

  const stripTimestamps = (f: typeof staticA.freeze) =>
    JSON.stringify({ ...f, admissionLog: f.admissionLog?.map(({ recordedAt: _r, ...rest }) => rest) });

  check(
    'P3 Static 2-step synthesis is deterministic, discloses non-exhaustive grammar, completes dedup, and sets explicit truncation flags',
    staticA.admittedCount > 0 &&
      staticA.deduplicationComplete === true &&
      staticA.incompleteEquivalenceChecks === 0 &&
      staticA.grammarDisclosure.exhaustiveSemanticPool === false &&
      !staticA.truncatedByBudget &&
      !staticA.truncatedByCandidateCap &&
      stripTimestamps(staticA.freeze) === stripTimestamps(staticB.freeze) &&
      staticA.ledger.totals.verifierCalls === staticA.packCalls &&
      staticCapped.candidatesEnumerated === 3 &&
      staticCapped.truncatedByCandidateCap === true &&
      staticBudgeted.truncatedByBudget === true,
    `admitted=${staticA.admittedCount} cands=${staticA.candidatesEnumerated} dups=${staticA.duplicatesSkipped} packCalls=${staticA.packCalls}(native:${staticA.nativeChecks.totalChecks})`,
  );

  // ── P4 & N5a & R5a: Seeded random subsets (common foundation & static pool order), canonical equivalence & secondary role
  console.log('\n[P4, N5a & R5a] Seeded random subsets (common foundation/pool order) & permutation/symmetry canonical equivalence');
  const s101a = sampleStaticSubsetFreeze(staticA.freeze, 3, RANDOM_SUBSET_SEEDS[0]);
  const s101b = sampleStaticSubsetFreeze(staticA.freeze, 3, RANDOM_SUBSET_SEEDS[0]);
  const all5Seeds = RANDOM_SUBSET_SEEDS.map((seed) => sampleStaticSubsetFreeze(staticA.freeze, 3, seed));
  const staticAdded = staticA.freeze.rules.filter((r) => r.origin !== 'foundation' && r.active);
  const staticPoolOrder = new Map(staticAdded.map((r, idx) => [r.id, idx]));
  const expectedFoundationIds = foundBuild.freeze.rules.map((r) => r.id);

  const allPreserveFoundationAndOrder = all5Seeds.every((s) => {
    const fIds = s.freeze.rules.filter((r) => r.origin === 'foundation').map((r) => r.id);
    const orderedCopy = [...s.sampledIds].sort((a, b) => (staticPoolOrder.get(a) ?? 0) - (staticPoolOrder.get(b) ?? 0));
    return (
      s.orderingPolicy === 'preserve-foundation-and-static-pool-order-membership-only' &&
      JSON.stringify(fIds) === JSON.stringify(expectedFoundationIds) &&
      s.sampledIds.length === Math.min(3, staticA.admittedCount) &&
      JSON.stringify(s.sampledIds) === JSON.stringify(orderedCopy)
    );
  });

  // R5a: zero-added equivalence control + full-subset order parity + secondary role when derivation length unrecorded
  const zeroAddedSample = sampleStaticSubsetFreeze(staticA.freeze, 0, RANDOM_SUBSET_SEEDS[0]);
  const fullSubsetSample = sampleStaticSubsetFreeze(staticA.freeze, staticAdded.length, RANDOM_SUBSET_SEEDS[0]);
  const allInStaticPracFreeze: EngineFreeze = {
    ...foundBuild.freeze,
    rules: [
      ...foundBuild.freeze.rules,
      { ...staticAdded[0], id: 'SYN_ALL_IN_STATIC_1', origin: 'self-curriculum' },
    ],
  };
  const allInStaticComp = analyzeLibraryCoverageAndComplexity(allInStaticPracFreeze, staticA.freeze);

  check(
    'R5a Zero-added random freeze preserves exact common foundation order (R1..R10), full subset preserves static order, and random role stays secondary while derivation lengths are unknown',
    JSON.stringify(zeroAddedSample.freeze.rules.map((r) => r.id)) === JSON.stringify(expectedFoundationIds) &&
      JSON.stringify(fullSubsetSample.freeze.rules.map((r) => r.id)) === JSON.stringify(staticA.freeze.rules.map((r) => r.id)) &&
      allInStaticComp.allPracticedInStaticPool === true &&
      allInStaticComp.derivationComplexityControlled === false &&
      allInStaticComp.poolsComparableForSelection === false &&
      allInStaticComp.randomBaselineRole === 'secondary-baseline-only',
    `zeroAddedIds=${zeroAddedSample.freeze.rules.map((r) => r.id.split('_').pop()).join(',')} allInStaticRole=${allInStaticComp.randomBaselineRole}`,
  );

  // Construct synthetic practiced freeze with:
  //   1) A premise-permuted + alpha-renamed version of a static 2-step rule (MUST match static pool!)
  //   2) A disjoint_xy operand-swapped + premise-permuted version of a static 2-step rule (MUST match static pool!)
  //   3) A genuine 4-premise chain outside the 2-step pool (MUST be outside static pool!)
  const sampleStaticRule = staticAdded.find((r) => r.premises.length === 3 && r.conclusion.kind === 'app' && r.conclusion.op === 'left_of');
  const sampleDisjointStatic = staticAdded.find(
    (r) => r.premises.length === 2 && r.conclusion.kind === 'app' && r.conclusion.op === 'disjoint_xy',
  );

  const syntheticPracRules = [...foundBuild.freeze.rules];
  if (sampleStaticRule) {
    // Reversed premise order & fresh variable names
    syntheticPracRules.push({
      ...sampleStaticRule,
      id: 'SYN_PERMUTED_STATIC_1',
      origin: 'self-curriculum',
      premises: [...sampleStaticRule.premises].reverse(),
      parents: ['sf01_trans_left_of'],
    });
  }
  if (sampleDisjointStatic) {
    // Reversed premise order AND swapped operands of symmetric disjoint_xy conclusion
    const swappedConc =
      sampleDisjointStatic.conclusion.kind === 'app'
        ? { ...sampleDisjointStatic.conclusion, args: [sampleDisjointStatic.conclusion.args[1], sampleDisjointStatic.conclusion.args[0]] }
        : sampleDisjointStatic.conclusion;
    syntheticPracRules.push({
      ...sampleDisjointStatic,
      id: 'SYN_SYMMETRIC_STATIC_2',
      origin: 'self-curriculum',
      premises: [...sampleDisjointStatic.premises].reverse(),
      conclusion: swappedConc,
      parents: ['sf08_covers_disjoint_prop', 'sf09_left_to_disjoint'],
    });
  }
  // Genuine out-of-pool 4-premise chain
  const chain4Prems = [
    parseSpatialGeo('left_of(Q0, Q1)'),
    parseSpatialGeo('left_of(Q1, Q2)'),
    parseSpatialGeo('left_of(Q2, Q3)'),
    parseSpatialGeo('left_of(Q3, Q4)'),
  ];
  const chain4Goal = parseSpatialGeo('left_of(Q0, Q4)');
  syntheticPracRules.push({
    id: 'SYN_OUTSIDE_4CHAIN',
    origin: 'self-curriculum',
    active: true,
    arity: 4,
    premises: chain4Prems,
    conclusion: chain4Goal,
    birthName: 'syn_4chain',
    birthPremises: chain4Prems,
    birthGoal: chain4Goal,
    parents: ['sf01_trans_left_of'],
  });
  const synPracFreeze: EngineFreeze = { ...foundBuild.freeze, rules: syntheticPracRules };

  const eqAnalysis = analyzeLibraryCoverageAndComplexity(synPracFreeze, staticA.freeze);
  const eqBudgetExhausted = analyzeLibraryCoverageAndComplexity(synPracFreeze, staticA.freeze, {
    maxBacktrackSteps: 1,
  });

  // Direct equivalence check on premise-reordered transitivity rule (F5 witness from review)
  const f5RuleA = {
    premises: [parseSpatialGeo('left_of(A, B)'), parseSpatialGeo('left_of(B, C)')],
    conclusion: parseSpatialGeo('left_of(A, C)'),
  };
  const f5RuleB = {
    premises: [parseSpatialGeo('left_of(Y, Z)'), parseSpatialGeo('left_of(X, Y)')],
    conclusion: parseSpatialGeo('left_of(X, Z)'),
  };
  const f5EqStatus = checkRuleStructuralEquivalence(f5RuleA, f5RuleB, SPATIAL_SYMMETRIC_OP_SET);
  const f5BudgetStatus = checkRuleStructuralEquivalence(f5RuleA, f5RuleB, SPATIAL_SYMMETRIC_OP_SET, {
    maxBacktrackSteps: 1,
  });

  check(
    'P4 Seeded random subsets are deterministic across 5 seeds with canonical ID ordering',
    JSON.stringify(s101a.sampledIds) === JSON.stringify(s101b.sampledIds) && allPreserveFoundationAndOrder,
    `s101=[${s101a.sampledIds.join(',')}] ordering=${s101a.orderingPolicy}`,
  );
  check(
    'N5a Canonical equivalence handles premise permutation, alpha renaming, symmetric disjoint_xy swap, bounded incomplete, and accurate parent-ID labels',
    f5EqStatus === 'equivalent' &&
      f5BudgetStatus === 'incomplete' &&
      eqAnalysis.equivalenceComplete === true &&
      eqAnalysis.practicedInStaticCount === 2 &&
      eqAnalysis.practicedOutsideStaticCount === 1 &&
      eqAnalysis.practicedMembershipIncompleteCount === 0 &&
      eqAnalysis.randomBaselineRole === 'secondary-baseline-only' &&
      eqAnalysis.practicedAdded.primitiveDerivationLengthKnownCount === 0 &&
      eqAnalysis.practicedAdded.primitiveDerivationLengthHistogram === null &&
      eqAnalysis.practicedAdded.distinctRecordedParentIdsHistogram['1'] === 2 &&
      eqBudgetExhausted.equivalenceComplete === false &&
      eqBudgetExhausted.practicedMembershipIncompleteCount > 0,
    `inStatic=${eqAnalysis.practicedInStaticCount} outStatic=${eqAnalysis.practicedOutsideStaticCount} budgetInc=${eqBudgetExhausted.practicedMembershipIncompleteCount}`,
  );

  // ── N2a: Acquisition search-work measurement control ───────────────────────
  console.log('\n[N2a] Ordinary solveWithLearning search-work instrumentation & partial-stop counters');
  const acqObs = createObservedSpatialPack();
  const acqEng = new UniversalECN(acqObs.pack, {
    maxVerifierCalls: 200,
    maxClimbDepth: 2,
    enableSchematicProposer: false,
    enableAtomicBricks: false,
    enableGovernedAdmission: true,
    enableCostLedger: true,
  });
  acqEng.importFreeze(foundBuild.freeze);
  const acqSolved = await acqEng.solveWithLearning(
    mkProb('n2a_chain4', ['left_of(A, B)', 'left_of(B, C)', 'left_of(C, D)', 'left_of(D, E)'], 'left_of(A, E)'),
  );
  const acqSnap = acqEng.getCostLedgerSnapshot();

  const acqBudObs = createObservedSpatialPack();
  const acqBudEng = new UniversalECN(acqBudObs.pack, {
    maxVerifierCalls: 2,
    maxClimbDepth: 2,
    enableSchematicProposer: false,
    enableAtomicBricks: false,
    enableGovernedAdmission: true,
    enableCostLedger: true,
  });
  acqBudEng.importFreeze(foundBuild.freeze);
  const acqBud = await acqBudEng.solveWithLearning(
    mkProb('n2a_bud4', ['left_of(A, B)', 'left_of(B, C)', 'left_of(C, D)', 'left_of(D, E)'], 'left_of(A, E)'),
  );

  const ledgerSearchEntries = acqSnap.entries.filter((e) => e.label.endsWith(':cold') || e.label.endsWith(':wall-climb') || e.label.endsWith(':climb-reattack'));
  const allSearchEntriesPopulated =
    ledgerSearchEntries.length === 3 &&
    ledgerSearchEntries.every((e) => e.nodesExpanded !== null && e.ruleAttempts !== null);

  check(
    'N2a Ordinary solveWithLearning records exact non-null cold/climb/reattack search work and preserves counts on partial BUDGET-BLOCKED stop',
    acqSolved.finalStatus === 'SOLVED-self-curriculum' &&
      acqSolved.coldRuleAttempts > 0 &&
      acqSolved.climbRuleAttempts > 0 &&
      acqSolved.reattackRuleAttempts > 0 &&
      acqSolved.ruleAttempts === acqSolved.coldRuleAttempts + acqSolved.climbRuleAttempts + acqSolved.reattackRuleAttempts &&
      acqSolved.climbNodes >= 1 &&
      acqSolved.maxDepthReached >= 1 &&
      allSearchEntriesPopulated &&
      acqSnap.totals.ruleAttempts === acqSolved.ruleAttempts &&
      acqSnap.totals.nodesExpanded === acqSolved.climbNodes &&
      acqBud.finalStatus === 'BUDGET-BLOCKED' &&
      acqBud.ruleAttempts > 0 &&
      acqBud.climbNodes >= 1,
    `solvedAttempts=${acqSolved.ruleAttempts}(cold=${acqSolved.coldRuleAttempts},climb=${acqSolved.climbRuleAttempts},reattack=${acqSolved.reattackRuleAttempts}) nodes=${acqSolved.climbNodes} budAttempts=${acqBud.ruleAttempts}`,
  );

  // ── N1c & N2b: Pure Classifier Controls ────────────────────────────────────
  console.log('\n[N1c & N2b] Paired classifier controls (split, budget-cap, costly acquisition, soundness, incomplete ablation)');
  const cTasks: AuthoredSpatialTask[] = [
    { name: 't1', family: 'f1', premises: ['left_of(a,b)'], goal: 'left_of(a,b)', expectedLabel: 'entailed' },
    { name: 't2', family: 'f1', premises: ['left_of(a,b)'], goal: 'left_of(a,b)', expectedLabel: 'entailed' },
    { name: 't3', family: 'f5', premises: ['touch_x(a,b)'], goal: 'left_of(a,b)', expectedLabel: 'not-entailed' },
  ];
  const baseArms = (
    p1: WorkerResult,
    p2: WorkerResult,
    h1: WorkerResult,
    h2: WorkerResult,
    s1: WorkerResult,
    s2: WorkerResult,
    negOutcome: WorkerResult['outcome'] = 'UNSOLVED',
  ): Record<string, WorkerResult[]> => ({
    direct_z3: [
      mkWorkerRow('t1', 'SOLVED', 1, 2, 0, 0, 'entailed'),
      mkWorkerRow('t2', 'SOLVED', 1, 2, 0, 0, 'entailed'),
      mkWorkerRow('t3', 'UNSOLVED', 1, 2, 0, 0, 'not-entailed-countermodel'),
    ],
    foundation_climb_matched: [
      mkWorkerRow('t1', 'UNSOLVED', 4, 8, 200),
      mkWorkerRow('t2', 'UNSOLVED', 4, 8, 200),
      mkWorkerRow('t3', 'UNSOLVED', 2, 4, 50),
    ],
    foundation_climb_high_depth: [h1, h2, mkWorkerRow('t3', 'UNSOLVED', 2, 4, 50)],
    practiced_climb_matched: [p1, p2, mkWorkerRow('t3', negOutcome, 2, 4, 50)],
    static_2step_climb: [s1, s2, mkWorkerRow('t3', 'UNSOLVED', 2, 4, 50)],
  });

  // 1) Equal-count / different-task-set split (practiced solves t1 only; high-depth solves t2 only)
  const clsSplit = classifyEvaluationOutcome({
    eligibility: { eligible: true, pinChanged: false, reasons: [] },
    heldOutTasks: cTasks,
    positiveTaskIndices: [0, 1],
    controlTaskIndices: [2],
    armResults: baseArms(
      mkWorkerRow('t1', 'SOLVED', 2, 4, 40),
      mkWorkerRow('t2', 'UNSOLVED', 4, 8, 100),
      mkWorkerRow('t1', 'UNSOLVED', 6, 12, 300),
      mkWorkerRow('t2', 'SOLVED', 6, 12, 300),
      mkWorkerRow('t1', 'SOLVED', 3, 6, 80),
      mkWorkerRow('t2', 'UNSOLVED', 4, 8, 120),
    ),
    foundationCost: { packCalls: 20, nativeChecks: 40, wallMs: 50 },
    practiceCost: { packCalls: 10, nativeChecks: 20, ruleAttempts: 100, climbNodes: 2, wallMs: 40, missingSearchCounterRows: 0, incompleteCount: 0, budgetBlockedCount: 0 },
    staticSynthesisCost: { packCalls: 60, nativeChecks: 120, wallMs: 100, candidatesEnumerated: 30, deduplicationComplete: true },
    individualAblations: [],
    jointAblations: [],
  });

  // 2) Budget-blocked high-depth gap (distinguished from completed UNSOLVED!)
  const clsBudgetCap = classifyEvaluationOutcome({
    eligibility: { eligible: true, pinChanged: false, reasons: [] },
    heldOutTasks: cTasks,
    positiveTaskIndices: [0, 1],
    controlTaskIndices: [2],
    armResults: baseArms(
      mkWorkerRow('t1', 'SOLVED', 2, 4, 40),
      mkWorkerRow('t2', 'SOLVED', 2, 4, 40),
      mkWorkerRow('t1', 'SOLVED', 6, 12, 300),
      mkWorkerRow('t2', 'BUDGET-BLOCKED', 100, 200, 5000, 10),
      mkWorkerRow('t1', 'SOLVED', 3, 6, 80),
      mkWorkerRow('t2', 'UNSOLVED', 4, 8, 120),
    ),
    foundationCost: { packCalls: 20, nativeChecks: 40, wallMs: 50 },
    practiceCost: { packCalls: 10, nativeChecks: 20, ruleAttempts: 100, climbNodes: 2, wallMs: 40, missingSearchCounterRows: 0, incompleteCount: 0, budgetBlockedCount: 0 },
    staticSynthesisCost: { packCalls: 60, nativeChecks: 120, wallMs: 100, candidatesEnumerated: 30, deduplicationComplete: true },
    individualAblations: [],
    jointAblations: [],
  });

  // 3) Costly acquisition (1,000,000 practice rule attempts) CANNOT yield RETENTION-ADVANTAGE-COST-END-TO-END
  const clsCostlyAcq = classifyEvaluationOutcome({
    eligibility: { eligible: true, pinChanged: false, reasons: [] },
    heldOutTasks: cTasks,
    positiveTaskIndices: [0, 1],
    controlTaskIndices: [2],
    armResults: baseArms(
      mkWorkerRow('t1', 'SOLVED', 2, 4, 40),
      mkWorkerRow('t2', 'SOLVED', 2, 4, 40),
      mkWorkerRow('t1', 'SOLVED', 50, 100, 5000, 4),
      mkWorkerRow('t2', 'SOLVED', 50, 100, 5000, 4),
      mkWorkerRow('t1', 'UNSOLVED', 10, 20, 400),
      mkWorkerRow('t2', 'UNSOLVED', 10, 20, 400),
    ),
    foundationCost: { packCalls: 20, nativeChecks: 40, wallMs: 50 },
    practiceCost: {
      packCalls: 10,
      nativeChecks: 20,
      ruleAttempts: 1_000_000,
      climbNodes: 50,
      wallMs: 500,
      missingSearchCounterRows: 0,
      incompleteCount: 0,
      budgetBlockedCount: 0,
    },
    staticSynthesisCost: { packCalls: 60, nativeChecks: 120, wallMs: 100, candidatesEnumerated: 30, deduplicationComplete: true },
    individualAblations: [],
    jointAblations: [],
  });

  // 4) Negative-control false-positive solve -> SOUNDNESS-VIOLATION
  const clsSoundness = classifyEvaluationOutcome({
    eligibility: { eligible: true, pinChanged: false, reasons: [] },
    heldOutTasks: cTasks,
    positiveTaskIndices: [0, 1],
    controlTaskIndices: [2],
    armResults: baseArms(
      mkWorkerRow('t1', 'SOLVED', 2, 4, 40),
      mkWorkerRow('t2', 'SOLVED', 2, 4, 40),
      mkWorkerRow('t1', 'UNSOLVED', 6, 12, 300),
      mkWorkerRow('t2', 'UNSOLVED', 6, 12, 300),
      mkWorkerRow('t1', 'UNSOLVED', 6, 12, 300),
      mkWorkerRow('t2', 'UNSOLVED', 6, 12, 300),
      'SOLVED',
    ),
    foundationCost: { packCalls: 20, nativeChecks: 40, wallMs: 50 },
    practiceCost: { packCalls: 10, nativeChecks: 20, ruleAttempts: 100, climbNodes: 2, wallMs: 40, missingSearchCounterRows: 0, incompleteCount: 0, budgetBlockedCount: 0 },
    staticSynthesisCost: { packCalls: 60, nativeChecks: 120, wallMs: 100, candidatesEnumerated: 30, deduplicationComplete: true },
    individualAblations: [],
    jointAblations: [],
  });

  // 5) Failed causal ablation restoration -> INCOMPLETE-RUN
  const badAblation: IndividualAblationRow = {
    controlKind: 'individual-single-rule',
    problemName: 't1',
    family: 'f1',
    targetRuleId: 'R_ACQ_1',
    allUsedActiveAcquiredRuleIds: ['R_ACQ_1'],
    foundationMatchedOutcome: 'UNSOLVED',
    baseline: { outcome: 'SOLVED', packCalls: 2, nativeChecks: 4, ruleAttempts: 40, climbNodes: 0 },
    removed: {
      outcome: 'UNSOLVED',
      status: 'UNSOLVED',
      packCalls: 4,
      nativeChecks: 8,
      ruleAttempts: 100,
      climbNodes: 1,
      wallMs: 10,
      stateUnchanged: true,
      allTogglesVerified: true,
      toggleVerifications: [],
      pid: 2,
    },
    restored: {
      outcome: 'UNSOLVED',
      status: 'UNSOLVED',
      packCalls: 4,
      nativeChecks: 8,
      ruleAttempts: 100,
      climbNodes: 1,
      wallMs: 10,
      stateUnchanged: true,
      allTogglesVerified: true,
      toggleVerifications: [],
      pid: 3,
    },
    controlComplete: false,
    incompletenessReasons: ['restored-did-not-recover-solve:UNSOLVED'],
    causalEffect: 'INCOMPLETE-CONTROL',
    costDeltaOnRemoval: { packCallsDelta: 2, nativeChecksDelta: 4, ruleAttemptsDelta: 60, climbNodesDelta: 1 },
  };
  const clsIncAbl = classifyEvaluationOutcome({
    eligibility: { eligible: true, pinChanged: false, reasons: [] },
    heldOutTasks: cTasks,
    positiveTaskIndices: [0, 1],
    controlTaskIndices: [2],
    armResults: baseArms(
      mkWorkerRow('t1', 'SOLVED', 2, 4, 40),
      mkWorkerRow('t2', 'SOLVED', 2, 4, 40),
      mkWorkerRow('t1', 'UNSOLVED', 6, 12, 300),
      mkWorkerRow('t2', 'UNSOLVED', 6, 12, 300),
      mkWorkerRow('t1', 'UNSOLVED', 6, 12, 300),
      mkWorkerRow('t2', 'UNSOLVED', 6, 12, 300),
    ),
    foundationCost: { packCalls: 20, nativeChecks: 40, wallMs: 50 },
    practiceCost: { packCalls: 10, nativeChecks: 20, ruleAttempts: 100, climbNodes: 2, wallMs: 40, missingSearchCounterRows: 0, incompleteCount: 0, budgetBlockedCount: 0 },
    staticSynthesisCost: { packCalls: 60, nativeChecks: 120, wallMs: 100, candidatesEnumerated: 30, deduplicationComplete: true },
    individualAblations: [badAblation],
    jointAblations: [],
  });

  check(
    'N1c Paired classifier distinguishes equal-count/different-task splits, budget-cap gaps, soundness violations, and incomplete ablations',
    clsSplit.outcomeClassification === 'MIXED-PAIRED-COVERAGE-SPLIT' &&
      clsSplit.pairedComparisons.vsFoundationHighDepth.onlyA.length === 1 &&
      clsSplit.pairedComparisons.vsFoundationHighDepth.onlyB.length === 1 &&
      clsBudgetCap.outcomeClassification === 'RETENTION-ADVANTAGE-COVERAGE-UNDER-BUDGET-CAP' &&
      clsBudgetCap.pairedComparisons.vsFoundationHighDepth.bBudgetBlockedWhereASolved.length === 1 &&
      clsSoundness.outcomeClassification === 'SOUNDNESS-VIOLATION' &&
      clsSoundness.soundnessViolations.length === 1 &&
      clsIncAbl.outcomeClassification === 'INCOMPLETE-RUN' &&
      clsIncAbl.causalControlsComplete === false,
    `split=${clsSplit.outcomeClassification} budgetCap=${clsBudgetCap.outcomeClassification} sound=${clsSoundness.outcomeClassification} incAbl=${clsIncAbl.outcomeClassification}`,
  );
  check(
    'N2b Costly acquisition (1,000,000 practice attempts) cannot become RETENTION-ADVANTAGE-COST-END-TO-END (falls back to LATER-ONLY)',
    clsCostlyAcq.outcomeClassification === 'RETENTION-ADVANTAGE-COST-LATER-ONLY' &&
      clsCostlyAcq.perArmEndToEndResources['practiced_climb_matched'].excludingSharedFoundation.ruleAttempts === 1_000_130,
    `cls=${clsCostlyAcq.outcomeClassification} pracEndToEndAttempts=${clsCostlyAcq.perArmEndToEndResources['practiced_climb_matched'].excludingSharedFoundation.ruleAttempts}`,
  );

  // ── N1b: Intake validation negative controls (missing label, dup IDs, prod counts)
  console.log('\n[N1b] Intake validator negative controls');
  const missingLabelIntake = validatePoolIntake({
    mode: 'synthetic-smoke',
    pool: {
      poolId: 'bad-missing-label',
      practice: [{ name: 'p1', family: 'f1', premises: ['left_of(a,b)'], goal: 'left_of(a,b)' }],
      heldOut: [{ name: 'h1', family: 'f1', premises: ['left_of(x,y)'], goal: 'left_of(x,y)', expectedLabel: 'entailed' }],
    },
  });
  const dupIdIntake = validatePoolIntake({
    mode: 'synthetic-smoke',
    pool: {
      poolId: 'bad-dup-id',
      practice: [{ name: 'same_id', family: 'f1', premises: ['left_of(a,b)'], goal: 'left_of(a,b)', expectedLabel: 'entailed' }],
      heldOut: [{ name: 'same_id', family: 'f1', premises: ['above(x,y)'], goal: 'above(x,y)', expectedLabel: 'entailed' }],
    },
  });
  const prodSchemaIntake = validatePoolIntake({
    mode: 'production',
    pool: {
      poolId: 'small-not-prod',
      practice: [{ name: 'p1', family: 'f1_directional_chains', premises: ['left_of(a,b)'], goal: 'left_of(a,b)', expectedLabel: 'entailed' }],
      heldOut: [{ name: 'h1', family: 'f1_directional_chains', premises: ['above(x,y)'], goal: 'above(x,y)', expectedLabel: 'entailed' }],
    },
  });
  check(
    'N1b Intake validator rejects missing expectedLabel, duplicate IDs across splits, and production schema/brief violations',
    !missingLabelIntake.valid &&
      missingLabelIntake.errors.some((e) => e.includes('expectedLabel')) &&
      !dupIdIntake.valid &&
      dupIdIntake.errors.some((e) => e.includes('duplicate task name')) &&
      !prodSchemaIntake.valid &&
      prodSchemaIntake.errors.some((e) => e.includes('--brief')) &&
      prodSchemaIntake.errors.some((e) => e.includes('practice.length=20')),
    `missingErrs=${missingLabelIntake.errors.length} dupErrs=${dupIdIntake.errors.length} prodErrs=${prodSchemaIntake.errors.length}`,
  );

  // ── N3a: SIGTERM-resistant worker control on exact runSupervisedChildAsync ─
  console.log('\n[N3a] SIGTERM-resistant worker hard-kill supervision control');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-spatial-prep-v2-'));
  try {
    const resistantScript = path.join(tmpRoot, 'sigterm_resistant.js');
    const resistantLog = path.join(tmpRoot, 'sigterm_resistant.log');
    fs.writeFileSync(
      resistantScript,
      `
      process.on('SIGTERM', () => { process.stderr.write('IGNORED_SIGTERM\\n'); });
      console.log('WORKER_STARTED');
      setInterval(() => {}, 1000);
      `,
      'utf8',
    );
    const tStart = Date.now();
    const supRes = await runSupervisedChildAsync({
      command: process.execPath,
      args: [resistantScript],
      cwd: tmpRoot,
      timeoutMs: 800,
      overallDeadlineMs: tStart + 5000,
      forceKillGraceMs: 200,
      logPath: resistantLog,
    });
    const supElapsed = Date.now() - tStart;
    const rawLogExists = fs.existsSync(resistantLog) && fs.readFileSync(resistantLog, 'utf8').includes('IGNORED_SIGTERM');
    check(
      'N3a Exact runSupervisedChildAsync escalates SIGTERM->SIGKILL on a SIGTERM-resistant worker and banks raw log',
      supRes.timedOut === true &&
        supRes.forceKilled === true &&
        supRes.signal === 'SIGKILL' &&
        supElapsed < 3000 &&
        rawLogExists,
      `elapsed=${supElapsed}ms signal=${supRes.signal} forceKilled=${supRes.forceKilled}`,
    );

    // ── N1a: End-to-end negative control (copied practice task + wrong label)
    console.log('\n[N1a] End-to-end negative control: copied practice task with wrong test label');
    const invalidPoolPath = path.join(tmpRoot, 'invalid_overlap_label_pool.json');
    const invalidOutDir = path.join(tmpRoot, 'invalid_overlap_label_out');
    const invalidPool = {
      poolId: 'neg-control-overlap-wrong-label',
      practice: [
        {
          name: 'p1',
          family: 'chain_left',
          premises: ['left_of(A, B)', 'left_of(B, C)', 'left_of(C, D)', 'left_of(D, E)'],
          goal: 'left_of(A, E)',
          expectedLabel: 'entailed',
        },
      ],
      heldOut: [
        {
          name: 'h1_copied_wrong_label',
          family: 'chain_left',
          premises: ['left_of(A, B)', 'left_of(B, C)', 'left_of(C, D)', 'left_of(D, E)'],
          goal: 'left_of(A, E)',
          expectedLabel: 'inconsistent-premises',
        },
      ],
    };
    fs.writeFileSync(invalidPoolPath, JSON.stringify(invalidPool, null, 2), 'utf8');
    const invShaBefore = crypto.createHash('sha256').update(fs.readFileSync(invalidPoolPath)).digest('hex');
    const invRun = spawnSync(
      process.execPath,
      [tsNodeBin, runnerScript, '--mode', 'synthetic-smoke', '--pool', invalidPoolPath, '--out', invalidOutDir],
      { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 },
    );
    const invShaAfter = crypto.createHash('sha256').update(fs.readFileSync(invalidPoolPath)).digest('hex');
    const invResPath = path.join(invalidOutDir, 'SPATIAL_BLIND_EVAL_RESULTS.json');
    const invRep = fs.existsSync(invResPath) ? JSON.parse(fs.readFileSync(invResPath, 'utf8')) : null;

    check(
      'N1a Copied practice task with deliberately wrong label exits non-zero with INELIGIBLE-POOL, detects overlap+mismatch, and preserves input',
      invRun.status !== 0 &&
        invShaBefore === invShaAfter &&
        invRep !== null &&
        invRep.outcomeClassification === 'INELIGIBLE-POOL' &&
        invRep.eligibility.eligible === false &&
        invRep.overlapAudit.overlapCount === 1 &&
        invRep.authoredLabelValidation.heldOut.mismatches.length === 1 &&
        invRep.provenance.poolReadOnlyPreserved === true,
      invRep
        ? `exit=${invRun.status} cls=${invRep.outcomeClassification} overlaps=${invRep.overlapAudit.overlapCount} labelMismatches=${invRep.authoredLabelValidation.heldOut.mismatches.length}`
        : `exit=${invRun.status} stderr=${invRun.stderr.slice(0, 200)}`,
    );

    // ── N3b: Acquisition-stall control (practice worker stalls, earlier rows survive)
    console.log('\n[N3b] Acquisition-stall control: earlier practice rows, raw logs & typed partial result survive');
    const stallPoolPath = path.join(tmpRoot, 'stall_pool.json');
    const stallOutDir = path.join(tmpRoot, 'stall_out');
    const stallPool = {
      poolId: 'neg-control-practice-stall',
      practice: [
        {
          name: 'sp_p1',
          family: 'chain_left',
          premises: ['left_of(A, B)', 'left_of(B, C)', 'left_of(C, D)', 'left_of(D, E)'],
          goal: 'left_of(A, E)',
          expectedLabel: 'entailed',
        },
        {
          name: 'sp_p2',
          family: 'chain_above',
          premises: ['above(A, B)', 'above(B, C)', 'above(C, D)', 'above(D, E)'],
          goal: 'above(A, E)',
          expectedLabel: 'entailed',
        },
      ],
      heldOut: [
        {
          name: 'sp_h1',
          family: 'chain_left',
          premises: ['left_of(P, Q)', 'left_of(Q, R)', 'left_of(R, S)', 'left_of(S, T)', 'left_of(T, U)'],
          goal: 'left_of(P, U)',
          expectedLabel: 'entailed',
        },
      ],
    };
    fs.writeFileSync(stallPoolPath, JSON.stringify(stallPool, null, 2), 'utf8');
    const stallRun = spawnSync(
      process.execPath,
      [
        tsNodeBin,
        runnerScript,
        '--mode',
        'synthetic-smoke',
        '--pool',
        stallPoolPath,
        '--out',
        stallOutDir,
        '--phase-timeout-ms',
        '6000',
        '--force-kill-grace-ms',
        '200',
        '--synthetic-stall-practice-after',
        '0',
      ],
      { cwd: repoRoot, encoding: 'utf8', timeout: 90_000 },
    );
    const stallPartialPath = path.join(stallOutDir, 'PARTIAL_RESULTS.json');
    const stallPartial = fs.existsSync(stallPartialPath) ? JSON.parse(fs.readFileSync(stallPartialPath, 'utf8')) : null;
    const stallPracticeLogPath = path.join(stallOutDir, 'logs', 'phase_practice.log');
    const stallLogHasSigterm =
      fs.existsSync(stallPracticeLogPath) &&
      fs.readFileSync(stallPracticeLogPath, 'utf8').includes('SYNTHETIC_STALL_IGNORED_SIGTERM');

    check(
      'N3b Practice acquisition stall is forcibly terminated and preserves earlier practice row, foundation freeze, raw log & typed PARTIAL_RESULTS',
      stallRun.status !== 0 &&
        stallPartial !== null &&
        stallPartial.outcomeClassification === 'INCOMPLETE-RUN' &&
        stallPartial.interruptedPhase === 'phase-practice' &&
        Array.isArray(stallPartial.bankedPracticeRows) &&
        stallPartial.bankedPracticeRows.length === 1 &&
        stallPartial.bankedPracticeRows[0].opaqueTaskId === 'prac_0001' &&
        stallPartial.bankedPracticeRows[0].ruleAttempts > 0 &&
        stallPartial.savedFreezes.includes('foundation_10.json') &&
        stallLogHasSigterm,
      stallPartial
        ? `exit=${stallRun.status} status=${stallPartial.status} bankedPrac=${stallPartial.bankedPracticeRows.length} reason=${stallPartial.interruptionReason}`
        : `exit=${stallRun.status} stderr=${stallRun.stderr.slice(0, 200)}`,
    );

    // ── N3c: Midstream-crash control (runner aborts mid-evaluation, earlier rows survive)
    console.log('\n[N3c] Midstream-crash control: earlier held-out rows, freezes & typed partial report survive');
    const crashOutDir = path.join(tmpRoot, 'crash_out');
    const crashRun = spawnSync(
      process.execPath,
      [
        tsNodeBin,
        runnerScript,
        '--mode',
        'synthetic-smoke',
        '--pool',
        stallPoolPath,
        '--out',
        crashOutDir,
        '--synthetic-crash-after-eval-rows',
        '2',
      ],
      { cwd: repoRoot, encoding: 'utf8', timeout: 120_000 },
    );
    const crashPartialPath = path.join(crashOutDir, 'PARTIAL_RESULTS.json');
    const crashPartial = fs.existsSync(crashPartialPath) ? JSON.parse(fs.readFileSync(crashPartialPath, 'utf8')) : null;
    const crashRowsNdjson = path.join(crashOutDir, 'checkpoints', 'rows.ndjson');
    const crashBankedEvalRows = fs.existsSync(crashRowsNdjson)
      ? fs.readFileSync(crashRowsNdjson, 'utf8').trim().split('\n').filter(Boolean).length
      : 0;

    check(
      'N3c Midstream runner crash preserves saved freezes, raw logs, earlier completed rows in checkpoints/rows.ndjson, and typed PARTIAL_RESULTS',
      crashRun.status !== 0 &&
        crashPartial !== null &&
        crashPartial.outcomeClassification === 'INCOMPLETE-RUN' &&
        crashPartial.status === 'CRASHED-PARTIAL' &&
        crashPartial.savedFreezes.includes('practiced.json') &&
        crashPartial.savedFreezes.includes('static_2step.json') &&
        crashBankedEvalRows >= 5 && // 2 practice direct_z3 + 1 heldOut direct_z3 + 2 eval rows
        fs.existsSync(path.join(crashOutDir, 'INVOCATION.json')),
      crashPartial
        ? `exit=${crashRun.status} bankedRows=${crashBankedEvalRows} freezes=${crashPartial.savedFreezes.length}`
        : `exit=${crashRun.status} stderr=${crashRun.stderr.slice(0, 200)}`,
    );

    // ── P5 & N4a: Full 13-arm supervised smoke WITH two-acquired-rule proof fixture
    console.log('\n[P5 & N4a] Full 13-arm supervised smoke + two-acquired-rule individual vs joint ablation fixture');
    const smokePoolPath = path.join(tmpRoot, 'smoke_two_rule_pool.json');
    const smokeOutDir = path.join(tmpRoot, 'smoke_two_rule_out');
    const smokePool = {
      poolId: 'prep-smoke-two-acquired',
      practice: [
        {
          name: 'sp_p1_left4',
          family: 'chain_left',
          premises: ['left_of(A, B)', 'left_of(B, C)', 'left_of(C, D)', 'left_of(D, E)'],
          goal: 'left_of(A, E)',
          expectedLabel: 'entailed',
        },
        {
          name: 'sp_p2_cov4',
          family: 'chain_cov',
          premises: ['covers_xy(A, B)', 'covers_xy(B, C)', 'covers_xy(C, D)', 'covers_xy(D, E)'],
          goal: 'covers_xy(A, E)',
          expectedLabel: 'entailed',
        },
      ],
      heldOut: [
        {
          name: 'sp_h1_two_acquired',
          family: 'mixed_two_acquired',
          premises: [
            'covers_xy(P, Q)',
            'covers_xy(Q, R)',
            'covers_xy(R, S)',
            'covers_xy(S, T)',
            'left_of(P, U)',
            'left_of(U, V)',
            'left_of(V, W)',
            'left_of(W, X)',
          ],
          goal: 'left_of(T, X)',
          expectedLabel: 'entailed',
        },
        {
          name: 'sp_h2_cost_only_chain5',
          family: 'chain_left',
          premises: [
            'left_of(P, Q)',
            'left_of(Q, R)',
            'left_of(R, S)',
            'left_of(S, T)',
            'left_of(T, U)',
          ],
          goal: 'left_of(P, U)',
          expectedLabel: 'entailed',
        },
        {
          name: 'sp_h3_neg',
          family: 'negative',
          premises: ['touch_x(A, B)'],
          goal: 'left_of(A, B)',
          expectedLabel: 'not-entailed',
        },
        {
          name: 'sp_h4_inc',
          family: 'inconsistent',
          premises: ['left_of(A, B)', 'left_of(B, A)'],
          goal: 'above(A, B)',
          expectedLabel: 'inconsistent-premises',
        },
      ],
    };
    fs.writeFileSync(smokePoolPath, JSON.stringify(smokePool, null, 2), 'utf8');
    const shaBefore = crypto.createHash('sha256').update(fs.readFileSync(smokePoolPath)).digest('hex');

    const smokeRun = spawnSync(
      process.execPath,
      [tsNodeBin, runnerScript, '--mode', 'synthetic-smoke', '--pool', smokePoolPath, '--out', smokeOutDir],
      { cwd: repoRoot, encoding: 'utf8', timeout: 180_000 },
    );
    const shaAfter = crypto.createHash('sha256').update(fs.readFileSync(smokePoolPath)).digest('hex');

    // Exclusive overwrite refusal check
    const dupRun = spawnSync(
      process.execPath,
      [tsNodeBin, runnerScript, '--mode', 'synthetic-smoke', '--pool', smokePoolPath, '--out', smokeOutDir],
      { cwd: repoRoot, encoding: 'utf8', timeout: 30_000 },
    );

    const smokeResPath = path.join(smokeOutDir, 'SPATIAL_BLIND_EVAL_RESULTS.json');
    const rep = fs.existsSync(smokeResPath) ? JSON.parse(fs.readFileSync(smokeResPath, 'utf8')) : null;
    const allArmNamesPresent =
      rep !== null &&
      [
        'direct_z3',
        'empty_shallow',
        'foundation_shallow',
        'foundation_climb_matched',
        'foundation_climb_high_depth',
        'practiced_shallow',
        'practiced_climb_matched',
        'static_2step_climb',
        'static_random_s101',
        'static_random_s202',
        'static_random_s303',
        'static_random_s404',
        'static_random_s505',
      ].every((a) => rep.armSummaries[a] !== undefined);

    const indRows: IndividualAblationRow[] = rep ? rep.individualAblationRows : [];
    const jointRows = rep ? rep.jointAblationRows : [];
    const indTwoRule = indRows.filter((r) => r.problemName === 'sp_h1_two_acquired');
    const indCostOnly = indRows.filter((r) => r.problemName === 'sp_h2_cost_only_chain5');
    const jointTwoRule = jointRows.filter((r: { problemName: string }) => r.problemName === 'sp_h1_two_acquired');
    const distinctTargetIds = new Set(indTwoRule.map((r) => r.targetRuleId));
    const allIndVerified = [...indTwoRule, ...indCostOnly].every(
      (r) =>
        r.controlKind === 'individual-single-rule' &&
        r.controlComplete === true &&
        r.removed.allTogglesVerified === true &&
        r.restored.allTogglesVerified === true &&
        r.removed.toggleVerifications.length === 1 &&
        r.restored.toggleVerifications.length === 1,
    );
    const costOnlyRow = indCostOnly[0];

    check(
      'P5 Full 13-arm supervised smoke passes with exact acquisition counters, checkpoints, raw logs, preserved SHA-256 & overwrite refusal',
      smokeRun.status === 0 &&
        dupRun.status !== 0 &&
        shaBefore === shaAfter &&
        rep !== null &&
        rep.provenance.poolReadOnlyPreserved === true &&
        rep.overlapAudit.complete === true &&
        rep.overlapAudit.overlapCount === 0 &&
        rep.authoredLabelValidation.totalMismatches === 0 &&
        rep.practiceAcquisition.ruleAttempts > 0 &&
        rep.practiceAcquisition.climbNodes > 0 &&
        rep.practiceAcquisition.missingSearchCounterRows === 0 &&
        rep.highDepthAllowance.resourceScope === 'pack-call-amortized-only' &&
        rep.soundnessViolations.length === 0 &&
        allArmNamesPresent &&
        fs.existsSync(path.join(smokeOutDir, 'INVOCATION.json')) &&
        fs.existsSync(path.join(smokeOutDir, 'checkpoints', 'rows.ndjson')) &&
        fs.existsSync(path.join(smokeOutDir, 'checkpoints', 'practice_rows.ndjson')),
      rep
        ? `cls=${rep.outcomeClassification} pracAcqAttempts=${rep.practiceAcquisition.ruleAttempts} pracPos=${rep.positiveArmSummaries.practiced_climb_matched.solved}/2 highDepthPos=${rep.positiveArmSummaries.foundation_climb_high_depth.solved}/2`
        : `exit=${smokeRun.status} stderr=${smokeRun.stderr.slice(0, 200)}`,
    );

    check(
      'N4a Two-acquired-rule proof runs separate verified individual ablations + distinct joint control, and cost-only control reports cost deltas without inventing solvability loss',
      indTwoRule.length === 2 &&
        distinctTargetIds.size === 2 &&
        allIndVerified &&
        jointTwoRule.length === 1 &&
        jointTwoRule[0].controlKind === 'joint-all-used-acquired' &&
        jointTwoRule[0].ablatedRuleIds.length === 2 &&
        jointTwoRule[0].controlComplete === true &&
        jointTwoRule[0].removedAllTogglesVerified === true &&
        jointTwoRule[0].restoredAllTogglesVerified === true &&
        costOnlyRow !== undefined &&
        costOnlyRow.causalEffect === 'COST-ONLY-EFFECT' &&
        costOnlyRow.removed.outcome === 'SOLVED' &&
        (costOnlyRow.costDeltaOnRemoval.ruleAttemptsDelta ?? 0) > 0 &&
        (costOnlyRow.costDeltaOnRemoval.packCallsDelta ?? 0) > 0 &&
        rep.causalControlsComplete === true &&
        rep.causalAttributionStatus === 'VERIFIED-CAUSAL',
      `twoRule=[${indTwoRule.map((r) => `${r.targetRuleId}:${r.causalEffect}`).join(', ')}] joint=${jointTwoRule[0]?.causalEffect ?? 'none'} costOnly=${costOnlyRow?.causalEffect ?? 'none'}(dPack=${costOnlyRow?.costDeltaOnRemoval.packCallsDelta},dAttempts=${costOnlyRow?.costDeltaOnRemoval.ruleAttemptsDelta})`,
    );

    // ── R1a: Actual worker serializer & metadata-isolation control ───────────
    console.log('\n[R1a] Learner payload isolation (opaque IDs only, zero family/label/authored-name leakage)');
    const swappedA = buildLearnerTaskPayload(
      { premises: ['left_of(a, b)', 'left_of(b, c)'], goal: 'left_of(a, c)' },
      'eval_0001',
    );
    const swappedB = buildLearnerTaskPayload(
      { premises: ['left_of(a, b)', 'left_of(b, c)'], goal: 'left_of(a, c)' },
      'eval_0001',
    );
    const workerInputsDir = path.join(smokeOutDir, 'worker_inputs');
    const practicePayload = JSON.parse(fs.readFileSync(path.join(workerInputsDir, 'phase_phase_practice.json'), 'utf8')) as {
      problems: Array<Record<string, unknown>>;
    };
    const evalWorkerFiles = fs.readdirSync(workerInputsDir).filter((f) => f.startsWith('worker_') && f.endsWith('.json'));
    const practiceClean =
      practicePayload.problems.length === 2 &&
      practicePayload.problems.every(
        (p) =>
          !('family' in p) &&
          !('expectedLabel' in p) &&
          typeof p.name === 'string' &&
          p.name.startsWith('prac_') &&
          !String(p.name).includes('sp_p'),
      );
    const allEvalWorkersClean =
      evalWorkerFiles.length > 0 &&
      evalWorkerFiles.every((f) => {
        const w = JSON.parse(fs.readFileSync(path.join(workerInputsDir, f), 'utf8')) as {
          problem?: Record<string, unknown>;
        };
        const p = w.problem;
        if (!p) return false;
        const n = String(p.name ?? '');
        return !('family' in p) && !('expectedLabel' in p) && !n.includes('sp_h') && !n.includes('sp_p');
      });
    const briefPinBadIntake = validatePoolIntake({
      mode: 'production',
      briefPath: smokePoolPath, // existing file with non-matching sha
      expectedBriefSha256: '0000000000000000000000000000000000000000000000000000000000000000',
      pool: smokePool,
    });
    check(
      'R1a Actual serialized practice & evaluation worker inputs contain opaque IDs only (zero family/expectedLabel/authored name), and brief-pin/declaration intake checks work',
      JSON.stringify(swappedA) === JSON.stringify(swappedB) &&
        !('family' in (swappedA as unknown as Record<string, unknown>)) &&
        practiceClean &&
        allEvalWorkersClean &&
        !briefPinBadIntake.valid &&
        briefPinBadIntake.errors.some((e) => e.includes('Author brief SHA-256 mismatch')) &&
        briefPinBadIntake.errors.some((e) => e.includes('author-exposure declaration')),
      `evalWorkersChecked=${evalWorkerFiles.length} practiceClean=${practiceClean} allEvalClean=${allEvalWorkersClean}`,
    );

    // ── R2a: Repeated-premise copy, intra-heldOut duplicate, and brief-example copy controls
    console.log('\n[R2a] Repeated-premise copy, intra-heldOut duplicate & brief-example reuse refusal controls');
    // 1) Renamed + repeated premise copy of practice task (+ symmetric reversal duplicate)
    const dupPremPoolPath = path.join(tmpRoot, 'dup_premise_pool.json');
    const dupPremOutDir = path.join(tmpRoot, 'dup_premise_out');
    fs.writeFileSync(
      dupPremPoolPath,
      JSON.stringify(
        {
          poolId: 'neg-repeated-premise-copy',
          practice: [
            {
              name: 'p1_chain3',
              family: 'chain',
              premises: ['left_of(a, b)', 'left_of(b, c)', 'left_of(c, d)'],
              goal: 'left_of(a, d)',
              expectedLabel: 'entailed',
            },
          ],
          heldOut: [
            {
              name: 'h1_renamed_repeated_link',
              family: 'chain',
              premises: ['left_of(p, q)', 'left_of(p, q)', 'left_of(q, r)', 'left_of(r, s)'],
              goal: 'left_of(p, s)',
              expectedLabel: 'entailed',
            },
          ],
        },
        null,
        2,
      ),
      'utf8',
    );
    const dupPremShaBefore = crypto.createHash('sha256').update(fs.readFileSync(dupPremPoolPath)).digest('hex');
    const dupPremRun = spawnSync(
      process.execPath,
      [tsNodeBin, runnerScript, '--mode', 'synthetic-smoke', '--pool', dupPremPoolPath, '--out', dupPremOutDir],
      { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 },
    );
    const dupPremShaAfter = crypto.createHash('sha256').update(fs.readFileSync(dupPremPoolPath)).digest('hex');
    const dupPremRep = JSON.parse(fs.readFileSync(path.join(dupPremOutDir, 'SPATIAL_BLIND_EVAL_RESULTS.json'), 'utf8'));

    // 2) Intra-heldOut duplicate under different IDs
    const intraPoolPath = path.join(tmpRoot, 'intra_dup_pool.json');
    const intraOutDir = path.join(tmpRoot, 'intra_dup_out');
    fs.writeFileSync(
      intraPoolPath,
      JSON.stringify(
        {
          poolId: 'neg-intra-heldout-dup',
          practice: [
            {
              name: 'p1_occ',
              family: 'occ',
              premises: ['occludes(a, b)', 'occludes(b, c)', 'occludes(c, d)'],
              goal: 'occludes(a, d)',
              expectedLabel: 'entailed',
            },
          ],
          heldOut: [
            {
              name: 'h1_above_a',
              family: 'above',
              premises: ['above(u, v)', 'above(v, w)', 'above(w, x)'],
              goal: 'above(u, x)',
              expectedLabel: 'entailed',
            },
            {
              name: 'h2_above_b_copy',
              family: 'above',
              premises: ['above(k2, k3)', 'above(k1, k2)', 'above(k3, k4)'],
              goal: 'above(k1, k4)',
              expectedLabel: 'entailed',
            },
          ],
        },
        null,
        2,
      ),
      'utf8',
    );
    const intraRun = spawnSync(
      process.execPath,
      [tsNodeBin, runnerScript, '--mode', 'synthetic-smoke', '--pool', intraPoolPath, '--out', intraOutDir],
      { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 },
    );
    const intraRep = JSON.parse(fs.readFileSync(path.join(intraOutDir, 'SPATIAL_BLIND_EVAL_RESULTS.json'), 'utf8'));

    // 3) Brief literal example copied into heldOut
    const briefCopyPoolPath = path.join(tmpRoot, 'brief_copy_pool.json');
    const briefCopyOutDir = path.join(tmpRoot, 'brief_copy_out');
    fs.writeFileSync(
      briefCopyPoolPath,
      JSON.stringify(
        {
          poolId: 'neg-brief-example-copy',
          practice: [
            {
              name: 'p1_occ',
              family: 'occ',
              premises: ['occludes(a, b)', 'occludes(b, c)', 'occludes(c, d)'],
              goal: 'occludes(a, d)',
              expectedLabel: 'entailed',
            },
          ],
          heldOut: [
            {
              name: 'h1_copied_from_brief',
              family: 'chain',
              premises: ['left_of(m1, m2)', 'left_of(m2, m3)', 'left_of(m3, m4)', 'left_of(m4, m5)'],
              goal: 'left_of(m1, m5)',
              expectedLabel: 'entailed',
            },
          ],
        },
        null,
        2,
      ),
      'utf8',
    );
    const briefCopyRun = spawnSync(
      process.execPath,
      [tsNodeBin, runnerScript, '--mode', 'synthetic-smoke', '--pool', briefCopyPoolPath, '--out', briefCopyOutDir],
      { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 },
    );
    const briefCopyRep = JSON.parse(fs.readFileSync(path.join(briefCopyOutDir, 'SPATIAL_BLIND_EVAL_RESULTS.json'), 'utf8'));

    check(
      'R2a Runner rejects renamed+repeated-premise copy, intra-heldOut duplicate, and brief-example copy as INELIGIBLE-POOL (preserving raw input)',
      dupPremRun.status === 2 &&
        dupPremShaBefore === dupPremShaAfter &&
        dupPremRep.outcomeClassification === 'INELIGIBLE-POOL' &&
        dupPremRep.overlapAudit.overlapCount >= 1 &&
        dupPremRep.duplicatePremiseFindings.length >= 1 &&
        intraRun.status === 2 &&
        intraRep.outcomeClassification === 'INELIGIBLE-POOL' &&
        intraRep.intraHeldOutOverlapAudit.overlapCount === 1 &&
        briefCopyRun.status === 2 &&
        briefCopyRep.outcomeClassification === 'INELIGIBLE-POOL' &&
        briefCopyRep.briefExampleOverlapAudit.overlapCount >= 1,
      `dupPrem(ov=${dupPremRep.overlapAudit.overlapCount},dp=${dupPremRep.duplicatePremiseFindings.length}) intra(ov=${intraRep.intraHeldOutOverlapAudit.overlapCount}) briefCopy(ov=${briefCopyRep.briefExampleOverlapAudit.overlapCount})`,
    );

    // ── R3a: Identical-coverage primary cost reversal & missing nativeChecks ─
    console.log('\n[R3a] Identical-coverage primary cost reversal & missing nativeChecks completeness control');
    const r3Tasks: AuthoredSpatialTask[] = [
      { name: 'rt1', family: 'f1', premises: ['left_of(a,b)'], goal: 'left_of(a,b)', expectedLabel: 'entailed' },
      { name: 'rt2', family: 'f1', premises: ['left_of(a,b)'], goal: 'left_of(a,b)', expectedLabel: 'entailed' },
    ];
    // All four arms solve rt1 only; practiced spends 43/86/421 (incl. practice 35/70/350 + eval 8/16/71),
    // matched-depth foundation spends 20/40/200, high-depth spends 90/180/900, static spends 100/200/300.
    const clsPrimaryReversal = classifyEvaluationOutcome({
      eligibility: { eligible: true, pinChanged: false, reasons: [] },
      heldOutTasks: r3Tasks,
      positiveTaskIndices: [0, 1],
      controlTaskIndices: [],
      armResults: {
        direct_z3: [
          mkWorkerRow('rt1', 'SOLVED', 1, 2, 0, 0, 'entailed'),
          mkWorkerRow('rt2', 'SOLVED', 1, 2, 0, 0, 'entailed'),
        ],
        foundation_climb_matched: [
          mkWorkerRow('rt1', 'SOLVED', 10, 20, 100),
          mkWorkerRow('rt2', 'UNSOLVED', 10, 20, 100),
        ],
        foundation_climb_high_depth: [
          mkWorkerRow('rt1', 'SOLVED', 45, 90, 450, 2),
          mkWorkerRow('rt2', 'UNSOLVED', 45, 90, 450, 2),
        ],
        practiced_climb_matched: [
          mkWorkerRow('rt1', 'SOLVED', 4, 8, 35),
          mkWorkerRow('rt2', 'UNSOLVED', 4, 8, 36),
        ],
        static_2step_climb: [
          mkWorkerRow('rt1', 'SOLVED', 20, 40, 150),
          mkWorkerRow('rt2', 'UNSOLVED', 20, 40, 150),
        ],
      },
      activeAcquiredRuleIds: [],
      foundationCost: { packCalls: 20, nativeChecks: 40, wallMs: 50 },
      practiceCost: {
        packCalls: 35,
        nativeChecks: 70,
        ruleAttempts: 350,
        climbNodes: 3,
        wallMs: 60,
        missingSearchCounterRows: 0,
        incompleteCount: 0,
        budgetBlockedCount: 0,
      },
      staticSynthesisCost: { packCalls: 60, nativeChecks: 120, wallMs: 100, candidatesEnumerated: 22, deduplicationComplete: true },
      individualAblations: [],
      jointAblations: [],
    });

    // Case B: Full primary cost reversal — practiced is more expensive than matched-depth on BOTH
    // end-to-end (43/86/421 vs 20/40/200) AND eval-only (24/48/240 vs 20/40/200), while still cheaper
    // than high-depth (90/180/900) -> MUST yield NO-DEMONSTRATED-RETENTION-ADVANTAGE globally while
    // preserving high-depth end-to-end savings side-by-side!
    const clsFullPrimaryReversal = classifyEvaluationOutcome({
      eligibility: { eligible: true, pinChanged: false, reasons: [] },
      heldOutTasks: r3Tasks,
      positiveTaskIndices: [0, 1],
      controlTaskIndices: [],
      armResults: {
        direct_z3: [
          mkWorkerRow('rt1', 'SOLVED', 1, 2, 0, 0, 'entailed'),
          mkWorkerRow('rt2', 'SOLVED', 1, 2, 0, 0, 'entailed'),
        ],
        foundation_climb_matched: [
          mkWorkerRow('rt1', 'SOLVED', 10, 20, 100),
          mkWorkerRow('rt2', 'UNSOLVED', 10, 20, 100),
        ],
        foundation_climb_high_depth: [
          mkWorkerRow('rt1', 'SOLVED', 45, 90, 450, 2),
          mkWorkerRow('rt2', 'UNSOLVED', 45, 90, 450, 2),
        ],
        practiced_climb_matched: [
          mkWorkerRow('rt1', 'SOLVED', 12, 24, 120),
          mkWorkerRow('rt2', 'UNSOLVED', 12, 24, 120),
        ],
        static_2step_climb: [
          mkWorkerRow('rt1', 'SOLVED', 20, 40, 150),
          mkWorkerRow('rt2', 'UNSOLVED', 20, 40, 150),
        ],
      },
      activeAcquiredRuleIds: [],
      foundationCost: { packCalls: 20, nativeChecks: 40, wallMs: 50 },
      practiceCost: {
        packCalls: 19,
        nativeChecks: 38,
        ruleAttempts: 181,
        climbNodes: 3,
        wallMs: 60,
        missingSearchCounterRows: 0,
        incompleteCount: 0,
        budgetBlockedCount: 0,
      },
      staticSynthesisCost: { packCalls: 60, nativeChecks: 120, wallMs: 100, candidatesEnumerated: 22, deduplicationComplete: true },
      individualAblations: [],
      jointAblations: [],
    });

    const nullNativeRow: WorkerResult = { ...mkWorkerRow('rt1', 'SOLVED', 4, 8, 35), nativeChecks: null };
    const nullNativeSum = sumWorkerMetrics([nullNativeRow]);

    check(
      'R3a Primary matched-depth cost reversals block inflated global verdicts while preserving high-depth savings side-by-side, and nativeChecks:null increments missing counters',
      clsPrimaryReversal.outcomeClassification === 'RETENTION-ADVANTAGE-COST-LATER-ONLY' &&
        clsPrimaryReversal.costComparisons.vsFoundationMatched.endToEndWin === false &&
        clsPrimaryReversal.costComparisons.vsFoundationMatched.laterOnlyWin === true &&
        clsPrimaryReversal.costComparisons.vsFoundationHighDepth.endToEndWin === true &&
        clsFullPrimaryReversal.outcomeClassification === 'NO-DEMONSTRATED-RETENTION-ADVANTAGE' &&
        clsFullPrimaryReversal.sideBySideVerdicts.vsFoundationMatched === 'EXACT-PAIRED-TIE-MORE-EXPENSIVE-END-TO-END' &&
        clsFullPrimaryReversal.sideBySideVerdicts.vsFoundationHighDepth === 'EXACT-PAIRED-TIE-COST-END-TO-END-ADVANTAGE' &&
        clsFullPrimaryReversal.costComparisons.vsFoundationMatched.endToEndWin === false &&
        clsFullPrimaryReversal.costComparisons.vsFoundationMatched.laterOnlyWin === false &&
        clsFullPrimaryReversal.costComparisons.vsFoundationHighDepth.endToEndWin === true &&
        nullNativeSum.missingNativeCheckRows === 1 &&
        nullNativeSum.missingCounterRows === 1,
      `e2eRev=${clsPrimaryReversal.outcomeClassification} fullRev=${clsFullPrimaryReversal.outcomeClassification}(vsMatched=${clsFullPrimaryReversal.sideBySideVerdicts.vsFoundationMatched},vsHigh=${clsFullPrimaryReversal.sideBySideVerdicts.vsFoundationHighDepth}) nullNative=${nullNativeSum.missingNativeCheckRows}/${nullNativeSum.missingCounterRows}`,
    );

    // ── R4a: Missing expected causal row, cap-limited removal & cost-restoration mismatch
    console.log('\n[R4a] Expected causal intervention reconciliation, cap-limited removal & deterministic counter restoration controls');
    const solvedWithAcq: WorkerResult = {
      ...mkWorkerRow('rt1', 'SOLVED', 2, 4, 40),
      reusedRuleIds: ['R_ACQ_1'],
    };
    const clsMissingCausal = classifyEvaluationOutcome({
      eligibility: { eligible: true, pinChanged: false, reasons: [] },
      heldOutTasks: [r3Tasks[0]],
      positiveTaskIndices: [0],
      controlTaskIndices: [],
      armResults: {
        direct_z3: [mkWorkerRow('rt1', 'SOLVED', 1, 2, 0, 0, 'entailed')],
        foundation_climb_matched: [mkWorkerRow('rt1', 'UNSOLVED', 10, 20, 200)],
        foundation_climb_high_depth: [mkWorkerRow('rt1', 'UNSOLVED', 20, 40, 400)],
        practiced_climb_matched: [solvedWithAcq],
        static_2step_climb: [mkWorkerRow('rt1', 'UNSOLVED', 10, 20, 200)],
      },
      activeAcquiredRuleIds: ['R_ACQ_1'],
      foundationCost: { packCalls: 20, nativeChecks: 40, wallMs: 50 },
      practiceCost: { packCalls: 10, nativeChecks: 20, ruleAttempts: 100, climbNodes: 1, wallMs: 20, missingSearchCounterRows: 0, incompleteCount: 0, budgetBlockedCount: 0 },
      staticSynthesisCost: { packCalls: 43, nativeChecks: 85, wallMs: 100, candidatesEnumerated: 22, deduplicationComplete: true },
      individualAblations: [], // Missing expected ablation for (rt1, R_ACQ_1)!
      jointAblations: [],
    });

    const capLimitedInd = buildIndividualAblationRow({
      task: { name: 'rt1', family: 'f1' },
      targetRuleId: 'R_ACQ_1',
      allUsedActiveAcquiredRuleIds: ['R_ACQ_1'],
      foundationMatchedOutcome: 'UNSOLVED',
      baseline: solvedWithAcq,
      removed: mkWorkerRow('rt1', 'BUDGET-BLOCKED', 100, 200, 5000, 5),
      restored: solvedWithAcq,
    });
    const capLimitedJoint = buildJointAblationRow({
      task: { name: 'rt1', family: 'f1' },
      ablatedRuleIds: ['R_ACQ_1', 'R_ACQ_2'],
      foundationMatchedOutcome: 'UNSOLVED',
      baseline: solvedWithAcq,
      removed: mkWorkerRow('rt1', 'BUDGET-BLOCKED', 100, 200, 5000, 5),
      restored: solvedWithAcq,
    });
    const costRestoreMismatch = buildIndividualAblationRow({
      task: { name: 'rt1', family: 'f1' },
      targetRuleId: 'R_ACQ_1',
      allUsedActiveAcquiredRuleIds: ['R_ACQ_1'],
      foundationMatchedOutcome: 'SOLVED',
      baseline: solvedWithAcq,
      removed: mkWorkerRow('rt1', 'SOLVED', 20, 40, 800, 2),
      restored: mkWorkerRow('rt1', 'SOLVED', 2, 4, 999, 0), // ruleAttempts does not recover baseline 40!
    });

    check(
      'R4a Missing expected causal row yields INCOMPLETE-RUN/OBSERVATIONAL-CAUSAL-INCOMPLETE; BUDGET-BLOCKED removal uses CAP-LIMITED labels; cost restoration mismatch flags INCOMPLETE-CONTROL',
      clsMissingCausal.causalControlsComplete === false &&
        clsMissingCausal.causalAttributionStatus === 'OBSERVATIONAL-CAUSAL-INCOMPLETE' &&
        clsMissingCausal.missingCausalControls.includes('missing-individual-ablation:rt1:R_ACQ_1') &&
        clsMissingCausal.outcomeClassification === 'INCOMPLETE-RUN' &&
        capLimitedInd.controlComplete === true &&
        capLimitedInd.causalEffect === 'CAP-LIMITED-ON-REMOVAL' &&
        capLimitedJoint.controlComplete === true &&
        capLimitedJoint.causalEffect === 'JOINT-CAP-LIMITED-ON-REMOVAL' &&
        costRestoreMismatch.controlComplete === false &&
        costRestoreMismatch.causalEffect === 'INCOMPLETE-CONTROL' &&
        costRestoreMismatch.incompletenessReasons.includes('restored-deterministic-counters-mismatch'),
      `missingCls=${clsMissingCausal.outcomeClassification}(${clsMissingCausal.causalAttributionStatus}) capInd=${capLimitedInd.causalEffect} capJoint=${capLimitedJoint.causalEffect} costMismatch=${costRestoreMismatch.causalEffect}`,
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
