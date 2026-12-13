/**
 * Spatial Slice 2 — Bounded Synthetic Learning & Guard-Refinement Witness.
 *
 * Uses the frozen Slice 1 `SpatialGeoPack` (`src/domains/spatialGeoPack.ts`,
 * zero edits) and separates two distinct tracks with independent engines,
 * freezes, native-check observers, and CostLedgers:
 *
 *   - Track A (Added Solving Capability via Wall Climber):
 *       Supplied foundation (3 minimal rules) -> genuine cold UNSOLVED on two
 *       4-premise spatial walls -> climber acquisition (`enableSchematicProposer: false`,
 *       `enableAtomicBricks: false`) -> alpha-renamed reuse controls + separate
 *       non-overlapping 5-premise composition probes -> isolated single-rule
 *       removal/restoration + empty/foundation/direct-Z3 baselines ->
 *       fresh-process OS reload.
 *
 *   - Track B (Procedural Guard Filtering via Explicit `observeContradictionFeedback`):
 *       Natural structural birth (`birth-checked`) -> semantic verification on
 *       invalid reversed-cover application -> inconsistent-premise exclusion
 *       (no guard synthesized, no refutation mutation) -> countermodel-backed
 *       tuple refutations -> contrastive ScopeGuard synthesis -> per-excluded-tuple
 *       0-call filtering + valid-scene semantic verification -> fresh-process OS reload.
 *
 * Synthetic implementation witness only — establishes neither image perception,
 * independent blind generalization, nor efficiency superiority over direct Z3.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { UniversalECN, DomainProblem, EngineFreeze } from '../src/core/universalEngine';
import { auditProblemOverlap } from '../src/core/governance/duplicateAudit';
import {
  classifySpatialOutcome,
  createSpatialGeoPack,
  parseSpatialGeo,
} from '../src/domains/spatialGeoPack';
import { writeExclusiveBenchmarkJson } from './benchmarkOutput';

interface RawProblem {
  name: string;
  premises: string[];
  goal: string;
}

interface NativeCounts {
  premiseChecks: number;
  entailmentChecks: number;
  totalChecks: number;
}

const WITNESS_SPEC = Object.freeze({
  trackA: Object.freeze({
    config: Object.freeze({
      maxVerifierCalls: 500,
      maxClimbDepth: 2,
      maxBranchesPerNode: 8,
      enableSchematicProposer: false,
      enableAtomicBricks: false,
      enableAutoContradictionGuards: false,
      enableGovernedAdmission: true,
      enableCostLedger: true,
    }),
    suppliedFoundation: [
      {
        name: 'f_inside_left',
        premises: ['inside_3d(A, B)', 'left_of(B, C)'],
        goal: 'left_of(A, C)',
      },
      {
        name: 'f_inside_occ',
        premises: ['inside_3d(A, B)', 'occludes(C, B)'],
        goal: 'occludes(C, A)',
      },
      {
        name: 'f_occ_trans',
        premises: ['occludes(A, B)', 'occludes(B, C)'],
        goal: 'occludes(A, C)',
      },
    ] as readonly RawProblem[],
    acquisitionWalls: [
      {
        name: 'wall_4_inside_left',
        premises: ['inside_3d(A, B)', 'inside_3d(B, C)', 'inside_3d(C, D)', 'left_of(D, E)'],
        goal: 'left_of(A, E)',
      },
      {
        name: 'wall_4_inside_occ',
        premises: ['inside_3d(A, B)', 'inside_3d(B, C)', 'occludes(D, C)', 'occludes(E, D)'],
        goal: 'occludes(E, A)',
      },
    ] as readonly RawProblem[],
    renamedReuseControls: [
      {
        name: 'reuse_4_inside_left',
        premises: ['inside_3d(P, Q)', 'inside_3d(Q, R)', 'inside_3d(R, S)', 'left_of(S, T)'],
        goal: 'left_of(P, T)',
        wallName: 'wall_4_inside_left',
      },
      {
        name: 'reuse_4_inside_occ',
        premises: ['inside_3d(P, Q)', 'inside_3d(Q, R)', 'occludes(S, R)', 'occludes(T, S)'],
        goal: 'occludes(T, P)',
        wallName: 'wall_4_inside_occ',
      },
    ] as ReadonlyArray<RawProblem & { wallName: string }>,
    compositionProbes: [
      {
        name: 'comp_5_inside_left',
        premises: [
          'inside_3d(P, Q)',
          'inside_3d(Q, R)',
          'inside_3d(R, S)',
          'inside_3d(S, T)',
          'left_of(T, U)',
        ],
        goal: 'left_of(P, U)',
        wallName: 'wall_4_inside_left',
      },
      {
        name: 'comp_5_inside_occ',
        premises: [
          'inside_3d(P, Q)',
          'inside_3d(Q, R)',
          'inside_3d(R, S)',
          'occludes(T, S)',
          'occludes(U, T)',
        ],
        goal: 'occludes(U, P)',
        wallName: 'wall_4_inside_occ',
      },
    ] as ReadonlyArray<RawProblem & { wallName: string }>,
  }),
  trackB: Object.freeze({
    config: Object.freeze({
      maxVerifierCalls: 500,
      enableSchematicProposer: false,
      enableAtomicBricks: false,
      enableAutoContradictionGuards: false,
      contradictionRecurrence: 3,
      enableGovernedAdmission: true,
      enableCostLedger: true,
    }),
    structuralBirth: {
      name: 'sb_occ_intro',
      premises: ['in_front(A, B)', 'covers_xy(A, B)'],
      goal: 'occludes(A, B)',
    } as RawProblem,
    inconsistentScenes: [
      {
        name: 'inc_front_inside_1',
        premises: ['in_front(P, Q)', 'inside_3d(P, Q)'],
        goal: 'occludes(P, Q)',
      },
      {
        name: 'inc_front_inside_2',
        premises: ['in_front(R, S)', 'inside_3d(R, S)'],
        goal: 'occludes(R, S)',
      },
    ] as readonly RawProblem[],
    misfireScenes: [
      {
        name: 'mis_rev_cover_1',
        premises: ['in_front(X, Y)', 'covers_xy(Y, X)'],
        goal: 'occludes(X, Y)',
      },
      {
        name: 'mis_rev_cover_2',
        premises: ['in_front(U, V)', 'covers_xy(V, U)'],
        goal: 'occludes(U, V)',
      },
    ] as readonly RawProblem[],
    postGuardMisfire: {
      name: 'mis_rev_cover_3',
      premises: ['in_front(M, N)', 'covers_xy(N, M)'],
      goal: 'occludes(M, N)',
    } as RawProblem,
    postGuardValid: {
      name: 'valid_occ_1',
      premises: ['in_front(M, N)', 'covers_xy(M, N)'],
      goal: 'occludes(M, N)',
    } as RawProblem,
  }),
});

function hydrate(raw: RawProblem): DomainProblem {
  return {
    name: raw.name,
    premises: raw.premises.map(parseSpatialGeo),
    goal: parseSpatialGeo(raw.goal),
  };
}

function createObservedSpatialPack() {
  const counts: NativeCounts = { premiseChecks: 0, entailmentChecks: 0, totalChecks: 0 };
  const pack = createSpatialGeoPack({
    solverCheckHook: async (stage) => {
      counts.totalChecks++;
      if (stage === 'premise-consistency') counts.premiseChecks++;
      else counts.entailmentChecks++;
      return null; // Pass-through observer only
    },
  });
  const snap = (): NativeCounts => ({ ...counts });
  const delta = (since: NativeCounts): NativeCounts => ({
    premiseChecks: counts.premiseChecks - since.premiseChecks,
    entailmentChecks: counts.entailmentChecks - since.entailmentChecks,
    totalChecks: counts.totalChecks - since.totalChecks,
  });
  return { pack, snap, delta };
}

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

async function evalFromFreeze(
  freeze: EngineFreeze | null,
  prob: DomainProblem,
  deactivateRuleId?: string,
  reactivateAfterDeactivate = false,
): Promise<{
  status: string;
  reusedRuleIds: string[];
  packCalls: number;
  nativeChecks: NativeCounts;
  ledgerTotals: ReturnType<UniversalECN['getCostLedgerSnapshot']>['totals'];
}> {
  const obs = createObservedSpatialPack();
  const ecn = new UniversalECN(obs.pack, { ...WITNESS_SPEC.trackA.config });
  if (freeze) ecn.importFreeze(freeze);
  if (deactivateRuleId) {
    ecn.deactivateRule(deactivateRuleId);
    if (reactivateAfterDeactivate) ecn.activateRule(deactivateRuleId);
  }
  const nBefore = obs.snap();
  const res = await ecn.solveCold(prob);
  return {
    status: res.status,
    reusedRuleIds: res.reusedRuleIds,
    packCalls: res.calls,
    nativeChecks: obs.delta(nBefore),
    ledgerTotals: ecn.getCostLedgerSnapshot().totals,
  };
}

async function run(): Promise<void> {
  console.log('=== SPATIAL SLICE 2 — BOUNDED LEARNING & GUARD-REFINEMENT WITNESS ===');
  const evidence: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    spec: WITNESS_SPEC,
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // TRACK A: Climber-Attributed Acquisition, Reuse, Composition, Ablation, Reload
  // ═══════════════════════════════════════════════════════════════════════════
  console.log('\n[Track A] Climber-attributed spatial composite acquisition, reuse & longer-chain composition');

  const obsA = createObservedSpatialPack();
  const engA = new UniversalECN(obsA.pack, { ...WITNESS_SPEC.trackA.config });

  // Phase A1: Supplied foundation rules
  const foundN0 = obsA.snap();
  const foundRes = await engA.trainFoundation(WITNESS_SPEC.trackA.suppliedFoundation.map(hydrate));
  const foundNative = obsA.delta(foundN0);
  const foundationFreeze = engA.exportFreeze();
  check(
    'A1 Supplied foundation (3 minimal 2-premise rules) admitted via Z3 + alphaGeneralize',
    foundRes.admitted === 3 &&
      engA.getActiveRules().length === 3 &&
      engA.getActiveRules().every((r) => r.origin === 'foundation' && r.verificationScope === 'birth-plus-alpha'),
    `packCalls=${foundRes.calls} nativeChecks=${foundNative.totalChecks}`,
  );

  // Phase A2: Wall climbing acquisition (proposer & bricks OFF)
  const acquiredByWall = new Map<string, string>();
  const wallReports: Array<Record<string, unknown>> = [];
  for (const rawWall of WITNESS_SPEC.trackA.acquisitionWalls) {
    const nBefore = obsA.snap();
    const rep = await engA.solveWithLearning(hydrate(rawWall));
    const nDelta = obsA.delta(nBefore);
    if (rep.admittedRuleId) acquiredByWall.set(rawWall.name, rep.admittedRuleId);
    wallReports.push({
      wall: rawWall.name,
      coldStatus: rep.coldStatus,
      finalStatus: rep.finalStatus,
      enteredClimber: rep.enteredClimber,
      admittedRuleId: rep.admittedRuleId ?? null,
      admittedRuleParents: rep.admittedRuleParents ?? [],
      reusedRuleIds: rep.reusedRuleIds,
      packCalls: {
        cold: rep.coldCalls,
        climb: rep.climbCalls,
        admission: rep.admissionCalls,
        reattack: rep.reattackCalls,
        total: rep.totalCalls,
      },
      nativeChecks: nDelta,
    });
  }
  const learnedFreezeA = engA.exportFreeze();
  const ledgerA = engA.getCostLedgerSnapshot();
  const acquiredRulesA = engA.getRules().filter((r) => r.origin === 'self-curriculum');

  check(
    'A2 Both 4-premise walls return UNSOLVED cold, enter climber, and admit self-curriculum composites with parent provenance',
    wallReports.length === 2 &&
      wallReports.every(
        (w) =>
          w.coldStatus === 'UNSOLVED' &&
          w.enteredClimber === true &&
          w.finalStatus === 'SOLVED-self-curriculum' &&
          typeof w.admittedRuleId === 'string' &&
          (w.admittedRuleParents as string[]).length >= 1,
      ) &&
      acquiredRulesA.length === 2 &&
      acquiredRulesA.every((r) => r.verificationScope === 'birth-plus-alpha' && r.lifecycleState === 'active') &&
      ledgerA.totals.verifierCalls === engA.verifier.calls &&
      // Acquisition search entries (cold, wall-climb, climb-reattack) record exact search counters,
      // while non-search entries (trainFoundation, climb-admit) preserve explicit null counts.
      ledgerA.totals.nodesExpanded > 0 &&
      ledgerA.totals.ruleAttempts > 0 &&
      ledgerA.totals.missingCounts.nodesExpanded ===
        ledgerA.entries.filter((e) => e.label === 'trainFoundation' || e.phase === 'admission').length &&
      ledgerA.totals.missingCounts.ruleAttempts ===
        ledgerA.entries.filter((e) => e.label === 'trainFoundation' || e.phase === 'admission').length,
    `acquired=[${acquiredRulesA.map((r) => `${r.id}(parents:${r.parents.join(',')})`).join(', ')}] packCalls=${engA.verifier.calls} nativeChecks=${obsA.snap().totalChecks}`,
  );

  // Phase A3: Overlap audit separating renamed reuse controls from non-overlapping 5-premise composition probes
  const fullAcquisitionSet: DomainProblem[] = [
    ...WITNESS_SPEC.trackA.suppliedFoundation.map(hydrate),
    ...WITNESS_SPEC.trackA.acquisitionWalls.map(hydrate),
  ];
  const symOps = new Set(obsA.pack.symmetricOps ?? []);
  const reuseOverlap = auditProblemOverlap(
    fullAcquisitionSet,
    WITNESS_SPEC.trackA.renamedReuseControls.map(hydrate),
    symOps,
  );
  const compOverlap = auditProblemOverlap(
    fullAcquisitionSet,
    WITNESS_SPEC.trackA.compositionProbes.map(hydrate),
    symOps,
  );
  check(
    'A3 Overlap audit flags renamed reuse controls as overlapping while clearing 5-premise composition probes (complete=true)',
    reuseOverlap.complete === true &&
      reuseOverlap.overlapCount === 2 &&
      compOverlap.complete === true &&
      compOverlap.overlapCount === 0,
    `reuseOverlaps=${reuseOverlap.overlapCount} compOverlaps=${compOverlap.overlapCount} complete=${reuseOverlap.complete && compOverlap.complete}`,
  );

  // Phase A4: Isolated per-probe evaluation across Empty, Foundation-only, Learned, Single-Rule Removal, Restoration & Direct Z3
  const allTrackAProbes = [
    ...WITNESS_SPEC.trackA.renamedReuseControls.map((p) => ({ ...p, category: 'renamed-reuse' as const })),
    ...WITNESS_SPEC.trackA.compositionProbes.map((p) => ({ ...p, category: 'longer-chain-composition' as const })),
  ];

  const probeRows: Array<Record<string, unknown>> = [];
  for (const probe of allTrackAProbes) {
    const dp = hydrate(probe);
    const targetRuleId = acquiredByWall.get(probe.wallName)!;

    const emptyRes = await evalFromFreeze(null, dp);
    const foundOnlyRes = await evalFromFreeze(foundationFreeze, dp);
    const learnedRes = await evalFromFreeze(learnedFreezeA, dp);
    const removedRes = await evalFromFreeze(learnedFreezeA, dp, targetRuleId, false);
    const restoredRes = await evalFromFreeze(learnedFreezeA, dp, targetRuleId, true);

    const directObs = createObservedSpatialPack();
    const directOut = await directObs.pack.verify(dp.premises, dp.goal);
    const directNative = directObs.snap();

    probeRows.push({
      name: probe.name,
      category: probe.category,
      targetAcquiredRuleId: targetRuleId,
      empty: emptyRes,
      foundationOnly: foundOnlyRes,
      learned: learnedRes,
      singleRuleRemoved: removedRes,
      singleRuleRestored: restoredRes,
      directZ3: {
        label: directOut.label,
        classification: classifySpatialOutcome(directOut),
        packCalls: 1,
        nativeChecks: directNative,
      },
    });
  }

  const reuseRows = probeRows.filter((r) => r.category === 'renamed-reuse');
  const compRows = probeRows.filter((r) => r.category === 'longer-chain-composition');

  const allTrackAProbesClean = probeRows.every((r) => {
    const tid = r.targetAcquiredRuleId as string;
    const empty = r.empty as { status: string };
    const foundOnly = r.foundationOnly as { status: string };
    const learned = r.learned as { status: string; reusedRuleIds: string[] };
    const removed = r.singleRuleRemoved as { status: string };
    const restored = r.singleRuleRestored as { status: string; reusedRuleIds: string[] };
    const direct = r.directZ3 as { label: string };
    const expectedLearnedStatus = r.category === 'renamed-reuse' ? 'SOLVED-reused' : 'SOLVED-composed';
    return (
      empty.status === 'UNSOLVED' &&
      foundOnly.status === 'UNSOLVED' &&
      learned.status === expectedLearnedStatus &&
      learned.reusedRuleIds.includes(tid) &&
      removed.status === 'UNSOLVED' &&
      restored.status === expectedLearnedStatus &&
      restored.reusedRuleIds.includes(tid) &&
      direct.label === 'SOLVED-valid'
    );
  });

  check(
    'A4 All 4 probes (2 renamed reuse + 2 five-premise compositions): Empty=0/4, Foundation=0/4, Learned=4/4 (using acquired rule), Single-rule removal=0/4, Restored=4/4',
    allTrackAProbesClean,
    `reuse=${reuseRows.length}/2(SOLVED-reused) comp=${compRows.length}/2(SOLVED-composed)`,
  );

  // Phase A5: Fresh-process OS restart for Track A
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-spatial-slice2-'));
  let childTrackAResult: Record<string, unknown> = {};
  let childTrackBResult: Record<string, unknown> = {};
  const repoRoot = path.resolve(__dirname, '..');
  const tsNodeBin = path.join(repoRoot, 'node_modules', 'ts-node', 'dist', 'bin.js');
  const childScript = path.join(repoRoot, 'scripts', 'verify_spatial_reload_child.ts');

  try {
    const freezeAPath = path.join(tmpDir, 'trackA_freeze.json');
    const inputAPath = path.join(tmpDir, 'trackA_child_input.json');
    fs.writeFileSync(freezeAPath, JSON.stringify(learnedFreezeA, null, 2), 'utf8');
    fs.writeFileSync(
      inputAPath,
      JSON.stringify({
        mode: 'trackA',
        freezePath: freezeAPath,
        problems: allTrackAProbes.map(({ name, premises, goal }) => ({ name, premises, goal })),
      }),
      'utf8',
    );
    const rawChildA = execFileSync(process.execPath, [tsNodeBin, childScript, inputAPath], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60000,
    }).trim();
    childTrackAResult = JSON.parse(rawChildA.split('\n').pop()!);
    const childARows = childTrackAResult.results as Array<{
      name: string;
      status: string;
      reusedRuleIds: string[];
      packCalls: number;
      nativeChecks: NativeCounts;
    }>;
    const childAOk =
      childTrackAResult.pid !== process.pid &&
      childTrackAResult.reloadedActiveRules === 5 &&
      childARows.length === 4 &&
      childARows.every((row, idx) => {
        const probe = allTrackAProbes[idx];
        const tid = acquiredByWall.get(probe.wallName)!;
        const expectedStatus = probe.category === 'renamed-reuse' ? 'SOLVED-reused' : 'SOLVED-composed';
        return row.status === expectedStatus && row.reusedRuleIds.includes(tid) && row.packCalls >= 1;
      });
    check(
      'A5 Fresh OS child process reloads Track A freeze and solves all 4 probes cold using acquired composites',
      childAOk,
      `childPid=${childTrackAResult.pid} packCalls=${childTrackAResult.packCallsTotal} nativeChecks=${(childTrackAResult.nativeChecksTotal as NativeCounts).totalChecks}`,
    );

    // ═════════════════════════════════════════════════════════════════════════
    // TRACK B: Natural Structural Birth, Inconsistent Exclusion & Guard Learning
    // ═════════════════════════════════════════════════════════════════════════
    console.log('\n[Track B] Procedural ScopeGuard filtering via explicit observeContradictionFeedback');

    const obsB = createObservedSpatialPack();
    const engB = new UniversalECN(obsB.pack, { ...WITNESS_SPEC.trackB.config });

    // B1: Natural structural birth
    const bBirthN0 = obsB.snap();
    const birthRes = await engB.trainStructuralRule(hydrate(WITNESS_SPEC.trackB.structuralBirth));
    const birthNative = obsB.delta(bBirthN0);
    const unguardedId = birthRes.rule?.id ?? '';

    // B2: Semantic verification check on invalid reversed-cover scene before guard adoption
    const bPreSemN0 = obsB.snap();
    const preGuardInvalidCold = await engB.solveCold(hydrate(WITNESS_SPEC.trackB.misfireScenes[0]));
    const preGuardInvalidNative = obsB.delta(bPreSemN0);
    check(
      'B1 Structural rule acquired from valid occlusion birth (birth-checked) and invalid reversed-cover still rejected semantically by solveCold',
      birthRes.admitted === true &&
        birthRes.rule?.verificationScope === 'birth-checked' &&
        preGuardInvalidCold.status === 'UNSOLVED' &&
        preGuardInvalidCold.calls >= 1,
      `rule=${unguardedId} birthCalls=${birthRes.verifierCalls}(native:${birthNative.totalChecks}) preGuardSemCalls=${preGuardInvalidCold.calls}(native:${preGuardInvalidNative.totalChecks})`,
    );

    // B3: Inconsistent-premise scenes must NOT mutate refutations or synthesize guards
    const rulesBeforeInc = JSON.stringify(engB.getRules());
    const incReports: Array<Record<string, unknown>> = [];
    for (const rawInc of WITNESS_SPEC.trackB.inconsistentScenes) {
      const n0 = obsB.snap();
      const rep = await engB.observeContradictionFeedback(hydrate(rawInc));
      incReports.push({ report: rep, nativeChecks: obsB.delta(n0) });
    }
    const rulesAfterInc = JSON.stringify(engB.getRules());
    check(
      'B2 Inconsistent spatial scenes are counted as unusableRejections with 0 refutations and 0 guards synthesized',
      rulesBeforeInc === rulesAfterInc &&
        incReports.every((r) => {
          const rep = r.report as { unusableRejections?: number; refuted: number; succeeded: number; guardsAdmitted: string[] };
          return (rep.unusableRejections ?? 0) >= 1 && rep.refuted === 0 && rep.succeeded === 0 && rep.guardsAdmitted.length === 0;
        }),
      `unusableTotal=${incReports.reduce((s, r) => s + ((r.report as { unusableRejections?: number }).unusableRejections ?? 0), 0)}`,
    );

    // B4: Explicit countermodel-backed refutations (tuple recurrence threshold = 3 across 2 reversed-cover scenes)
    const mis1N0 = obsB.snap();
    const mis1Rep = await engB.observeContradictionFeedback(hydrate(WITNESS_SPEC.trackB.misfireScenes[0]));
    const mis1Native = obsB.delta(mis1N0);

    const mis2N0 = obsB.snap();
    const mis2Rep = await engB.observeContradictionFeedback(hydrate(WITNESS_SPEC.trackB.misfireScenes[1]));
    const mis2Native = obsB.delta(mis2N0);

    const guardedRule = engB.getActiveRules().find((r) => r.origin === 'contradiction-guard');
    const deactivatedParent = engB.getRules().find((r) => r.id === unguardedId);
    const guardAcquisitionPackCalls = engB.verifier.calls;
    const guardAcquisitionNative = obsB.snap();

    check(
      'B3 Countermodel-backed reversed-cover tuple refutations (2 in scene 1, 1 triggering recurrence=3 in scene 2) synthesize ScopeGuard & deactivate unguarded parent',
      mis1Rep.refuted === 2 &&
        mis1Rep.guardsAdmitted.length === 0 &&
        mis2Rep.refuted === 1 &&
        mis2Rep.guardsAdmitted.length === 1 &&
        mis2Rep.deactivated.includes(unguardedId) &&
        guardedRule !== undefined &&
        guardedRule.verificationScope === 'birth-checked' &&
        guardedRule.parents.includes(unguardedId) &&
        deactivatedParent?.active === false &&
        deactivatedParent?.lifecycleState === 'deactivated',
      `guarded=${guardedRule?.id} guardTerms=${JSON.stringify(guardedRule?.guard?.terms)} acqPackCalls=${guardAcquisitionPackCalls} acqNativeChecks=${guardAcquisitionNative.totalChecks}`,
    );

    // B5: Post-guard per-excluded-tuple filtering vs valid-scene semantic verification
    const mis3N0 = obsB.snap();
    const mis3Rep = await engB.observeContradictionFeedback(hydrate(WITNESS_SPEC.trackB.postGuardMisfire));
    const mis3Native = obsB.delta(mis3N0);

    const valFbN0 = obsB.snap();
    const valFbRep = await engB.observeContradictionFeedback(hydrate(WITNESS_SPEC.trackB.postGuardValid));
    const valFbNative = obsB.delta(valFbN0);

    const valColdN0 = obsB.snap();
    const valColdRes = await engB.solveCold(hydrate(WITNESS_SPEC.trackB.postGuardValid));
    const valColdNative = obsB.delta(valColdN0);

    const ledgerB = engB.getCostLedgerSnapshot();
    const learnedFreezeB = engB.exportFreeze();

    check(
      'B4 Guard excludes both reversed-cover tuples at 0 pack / 0 native checks while valid occlusion still verifies & solves cold (CostLedger exact)',
      mis3Rep.scopeExcluded === 2 &&
        mis3Rep.checked === 0 &&
        mis3Rep.refuted === 0 &&
        mis3Rep.verifierCalls === 0 &&
        mis3Native.totalChecks === 0 &&
        valFbRep.succeeded >= 1 &&
        valFbRep.refuted === 0 &&
        valColdRes.status === 'SOLVED-reused' &&
        valColdRes.reusedRuleIds.includes(guardedRule!.id) &&
        valColdRes.calls === 1 &&
        valColdNative.totalChecks === 2 &&
        ledgerB.totals.verifierCalls === engB.verifier.calls &&
        ledgerB.totals.missingCounts.nodesExpanded === ledgerB.totals.entries,
      `mis3Calls=0(native:0) validFbSucc=${valFbRep.succeeded} validColdCalls=${valColdRes.calls}(native:${valColdNative.totalChecks}) ledger=${ledgerB.totals.verifierCalls}/${engB.verifier.calls}`,
    );

    // B6: Fresh-process OS restart for Track B
    const freezeBPath = path.join(tmpDir, 'trackB_freeze.json');
    const inputBPath = path.join(tmpDir, 'trackB_child_input.json');
    fs.writeFileSync(freezeBPath, JSON.stringify(learnedFreezeB, null, 2), 'utf8');
    fs.writeFileSync(
      inputBPath,
      JSON.stringify({
        mode: 'trackB',
        freezePath: freezeBPath,
        misfireScene: WITNESS_SPEC.trackB.postGuardMisfire,
        validScene: WITNESS_SPEC.trackB.postGuardValid,
        inconsistentScene: WITNESS_SPEC.trackB.inconsistentScenes[0],
      }),
      'utf8',
    );
    const rawChildB = execFileSync(process.execPath, [tsNodeBin, childScript, inputBPath], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60000,
    }).trim();
    childTrackBResult = JSON.parse(rawChildB.split('\n').pop()!);
    const cbMis = childTrackBResult.misfire as {
      report: { scopeExcluded: number; checked: number; verifierCalls: number };
      nativeChecks: NativeCounts;
    };
    const cbValCold = childTrackBResult.validCold as {
      status: string;
      reusedRuleIds: string[];
      packCalls: number;
      nativeChecks: NativeCounts;
    };
    const cbInc = childTrackBResult.inconsistent as {
      report: { unusableRejections?: number; refuted: number; guardsAdmitted: string[] };
    };
    const childBOk =
      childTrackBResult.pid !== process.pid &&
      childTrackBResult.reloadedActiveRules === 1 &&
      cbMis.report.scopeExcluded === 2 &&
      cbMis.report.checked === 0 &&
      cbMis.report.verifierCalls === 0 &&
      cbMis.nativeChecks.totalChecks === 0 &&
      cbValCold.status === 'SOLVED-reused' &&
      cbValCold.reusedRuleIds.includes(guardedRule!.id) &&
      cbValCold.packCalls === 1 &&
      cbValCold.nativeChecks.totalChecks === 2 &&
      (cbInc.report.unusableRejections ?? 0) >= 1 &&
      cbInc.report.refuted === 0 &&
      cbInc.report.guardsAdmitted.length === 0;

    check(
      'B5 Fresh OS child process reloads Track B freeze, preserves 0-call reversed-cover exclusion & valid-scene semantic verification',
      childBOk,
      `childPid=${childTrackBResult.pid} misPackCalls=${cbMis.report.verifierCalls} misNative=${cbMis.nativeChecks.totalChecks} validStatus=${cbValCold.status}`,
    );

    evidence.trackA = {
      foundation: { admitted: foundRes.admitted, packCalls: foundRes.calls, nativeChecks: foundNative },
      walls: wallReports,
      overlapAudit: {
        renamedReuseControls: reuseOverlap,
        compositionProbes: compOverlap,
      },
      probes: probeRows,
      acquisitionTotalPackCalls: engA.verifier.calls,
      acquisitionTotalNativeChecks: obsA.snap(),
      ledger: ledgerA,
      freshProcessReload: childTrackAResult,
      learnedFreeze: learnedFreezeA,
    };

    evidence.trackB = {
      structuralBirth: {
        admitted: birthRes.admitted,
        ruleId: unguardedId,
        packCalls: birthRes.verifierCalls,
        nativeChecks: birthNative,
      },
      preGuardSemanticCheck: {
        status: preGuardInvalidCold.status,
        packCalls: preGuardInvalidCold.calls,
        nativeChecks: preGuardInvalidNative,
      },
      inconsistentScenes: incReports,
      refutationPasses: [
        { report: mis1Rep, nativeChecks: mis1Native },
        { report: mis2Rep, nativeChecks: mis2Native },
      ],
      guardAcquisitionTotal: {
        packCalls: guardAcquisitionPackCalls,
        nativeChecks: guardAcquisitionNative,
      },
      postGuardMisfire: { report: mis3Rep, nativeChecks: mis3Native },
      postGuardValidFeedback: { report: valFbRep, nativeChecks: valFbNative },
      postGuardValidCold: {
        status: valColdRes.status,
        reusedRuleIds: valColdRes.reusedRuleIds,
        packCalls: valColdRes.calls,
        nativeChecks: valColdNative,
      },
      ledger: ledgerB,
      freshProcessReload: childTrackBResult,
      learnedFreeze: learnedFreezeB,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  evidence.summary = { passed, failed };

  if (process.env.ECN_SPATIAL_SLICE2_OUT_DIR) {
    const outPath = writeExclusiveBenchmarkJson(
      'spatial_slice2',
      'SPATIAL_SLICE2_WITNESS_RESULTS.json',
      evidence,
      process.env.ECN_SPATIAL_SLICE2_OUT_DIR,
    );
    console.log(`\n  Witness JSON written to: ${outPath}`);
  }

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
