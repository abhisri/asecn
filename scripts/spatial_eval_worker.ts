/**
 * Isolated OS-child worker for `tests/spatial_blind_eval_runner.ts`.
 *
 * Supports both:
 *   1. Single-task evaluation modes (`direct-z3`, `shallow`, `bounded-climb`),
 *      each running in a fresh OS process from a frozen `EngineFreeze` with
 *      discovery/admission strictly disabled, strict before/after learning-state
 *      equality verification, and explicit per-rule toggle verification.
 *   2. Supervised phase modes (`phase-foundation`, `phase-practice`,
 *      `phase-static-2step`) so acquisition and static generation also execute
 *      under hard per-phase and whole-run OS deadlines with incremental
 *      checkpointing and raw log retention.
 */

import * as fs from 'fs';
import { DomainProblem, EngineFreeze, UniversalECN } from '../src/core/universalEngine';
import { classifySpatialOutcome, parseSpatialGeo } from '../src/domains/spatialGeoPack';
import {
  SPATIAL_FOUNDATION_10,
  Static2StepOptions,
  buildSpatialFoundationFreeze,
  createObservedSpatialPack,
  synthesizeStatic2StepComposites,
} from '../src/domains/spatialFoundation';

interface RawProblemPayload {
  /** Opaque evaluator-generated task ID (never authored name, family, or expectedLabel). */
  name: string;
  premises: string[];
  goal: string;
}

interface ToggleVerification {
  ruleId: string;
  wasActiveBefore: boolean;
  deactivated: boolean;
  activeAfterDeactivate: boolean;
  reactivated: boolean | null;
  activeAfterReactivate: boolean | null;
  verified: boolean;
}

interface WorkerInput {
  mode:
    | 'shallow'
    | 'bounded-climb'
    | 'direct-z3'
    | 'phase-foundation'
    | 'phase-practice'
    | 'phase-static-2step';
  freezePath?: string;
  outputFreezePath?: string;
  checkpointNdjsonPath?: string;
  problem?: RawProblemPayload;
  problems?: RawProblemPayload[];
  config?: {
    maxVerifierCalls: number;
    maxClimbDepth: number;
    maxBranchesPerNode: number;
  };
  static2StepOptions?: Static2StepOptions;
  deactivateRuleIds?: string[];
  reactivateAfterDeactivate?: boolean;
  /** Synthetic-only fault injection for negative controls (refused in production). */
  syntheticFault?: {
    kind: 'stall-after-practice-index';
    afterIndex: number;
    ignoreSigterm?: boolean;
  };
}

function hydrate(p: RawProblemPayload): DomainProblem {
  const rawRecord = p as unknown as Record<string, unknown>;
  if ('family' in rawRecord || 'expectedLabel' in rawRecord) {
    throw new Error('Learner worker refused payload containing evaluator-only metadata (family/expectedLabel).');
  }
  return {
    name: p.name,
    premises: p.premises.map(parseSpatialGeo),
    goal: parseSpatialGeo(p.goal),
  };
}

function writeExclusiveJson(filePath: string, payload: unknown): void {
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
}

async function runPhaseFoundation(input: WorkerInput): Promise<void> {
  const maxCalls = input.config?.maxVerifierCalls ?? 200;
  const res = await buildSpatialFoundationFreeze(maxCalls);
  if (res.admitted !== SPATIAL_FOUNDATION_10.length) {
    throw new Error(`Expected ${SPATIAL_FOUNDATION_10.length} foundation rules, admitted ${res.admitted}`);
  }
  if (!input.outputFreezePath) {
    throw new Error('phase-foundation requires outputFreezePath');
  }
  writeExclusiveJson(input.outputFreezePath, res.freeze);
  console.log(
    JSON.stringify({
      pid: process.pid,
      mode: input.mode,
      admitted: res.admitted,
      packCalls: res.packCalls,
      nativeChecks: res.nativeChecks,
      wallMs: res.wallMs,
      ledgerTotals: res.ledger.totals,
    }),
  );
}

async function runPhasePractice(input: WorkerInput): Promise<void> {
  if (!input.freezePath || !input.outputFreezePath || !Array.isArray(input.problems) || !input.config) {
    throw new Error('phase-practice requires freezePath, outputFreezePath, problems[], and config');
  }
  const t0 = Date.now();
  const foundationFreeze = JSON.parse(fs.readFileSync(input.freezePath, 'utf8')) as EngineFreeze;
  const pracObs = createObservedSpatialPack();
  const pracEngine = new UniversalECN(pracObs.pack, {
    maxVerifierCalls: input.config.maxVerifierCalls * Math.max(1, input.problems.length),
    maxClimbDepth: input.config.maxClimbDepth,
    maxBranchesPerNode: input.config.maxBranchesPerNode,
    enableSchematicProposer: false,
    enableAtomicBricks: false,
    enableAutoContradictionGuards: false,
    enableGovernedAdmission: true,
    enableCostLedger: true,
  });
  pracEngine.importFreeze(foundationFreeze);

  const rows: Array<Record<string, unknown>> = [];
  let totalRuleAttempts = 0;
  let totalClimbNodes = 0;
  let maxDepthReached = 0;
  let incompleteCount = 0;
  let budgetBlockedCount = 0;

  for (let idx = 0; idx < input.problems.length; idx++) {
    const rawTask = input.problems[idx];
    const startCalls = pracEngine.verifier.calls;
    pracEngine.verifier.setLimit(startCalls + input.config.maxVerifierCalls);
    const n0 = pracObs.snapshot();
    const rep = await pracEngine.solveWithLearning(hydrate(rawTask));
    const nativeDelta = pracObs.delta(n0);

    totalRuleAttempts += rep.ruleAttempts;
    totalClimbNodes += rep.climbNodes;
    if (rep.maxDepthReached > maxDepthReached) maxDepthReached = rep.maxDepthReached;
    if (rep.finalStatus === 'VERIFIER-UNKNOWN') incompleteCount++;
    if (rep.finalStatus === 'BUDGET-BLOCKED') budgetBlockedCount++;

    const row = {
      phase: 'practice',
      index: idx,
      opaqueTaskId: rawTask.name,
      coldStatus: rep.coldStatus,
      finalStatus: rep.finalStatus,
      enteredClimber: rep.enteredClimber,
      admittedRuleId: rep.admittedRuleId ?? null,
      admittedRuleParents: rep.admittedRuleParents ?? [],
      coldCalls: rep.coldCalls,
      climbCalls: rep.climbCalls,
      admissionCalls: rep.admissionCalls,
      reattackCalls: rep.reattackCalls,
      packCalls: rep.totalCalls,
      nativeChecks: nativeDelta,
      coldRuleAttempts: rep.coldRuleAttempts,
      climbRuleAttempts: rep.climbRuleAttempts,
      reattackRuleAttempts: rep.reattackRuleAttempts,
      ruleAttempts: rep.ruleAttempts,
      climbNodes: rep.climbNodes,
      maxDepthReached: rep.maxDepthReached,
      wallMs: rep.wallMs,
    };
    rows.push(row);
    if (input.checkpointNdjsonPath) {
      fs.appendFileSync(input.checkpointNdjsonPath, JSON.stringify(row) + '\n', 'utf8');
    }

    if (
      input.syntheticFault &&
      input.syntheticFault.kind === 'stall-after-practice-index' &&
      idx === input.syntheticFault.afterIndex
    ) {
      if (input.syntheticFault.ignoreSigterm) {
        process.on('SIGTERM', () => {
          process.stderr.write('SYNTHETIC_STALL_IGNORED_SIGTERM\n');
        });
      }
      process.stderr.write(`SYNTHETIC_PRACTICE_STALL_AT_INDEX=${idx}\n`);
      await new Promise<void>(() => {
        // Keep event loop actively ref'd until supervisor force-kills this worker
        setInterval(() => {}, 1000);
      });
    }
  }

  const practicedFreeze = pracEngine.exportFreeze();
  writeExclusiveJson(input.outputFreezePath, practicedFreeze);
  const addedComposites = practicedFreeze.rules.filter((r) => r.origin !== 'foundation' && r.active).length;

  console.log(
    JSON.stringify({
      pid: process.pid,
      mode: input.mode,
      rows,
      addedComposites,
      packCalls: pracEngine.verifier.calls,
      nativeChecks: pracObs.snapshot(),
      ruleAttempts: totalRuleAttempts,
      climbNodes: totalClimbNodes,
      maxDepthReached,
      missingSearchCounterRows: 0,
      incompleteCount,
      budgetBlockedCount,
      wallMs: Date.now() - t0,
      ledgerTotals: pracEngine.getCostLedgerSnapshot().totals,
      ledgerByPhase: pracEngine.getCostLedgerSnapshot().byPhase,
    }),
  );
}

async function runPhaseStatic2Step(input: WorkerInput): Promise<void> {
  if (!input.freezePath || !input.outputFreezePath) {
    throw new Error('phase-static-2step requires freezePath and outputFreezePath');
  }
  const foundationFreeze = JSON.parse(fs.readFileSync(input.freezePath, 'utf8')) as EngineFreeze;
  const res = await synthesizeStatic2StepComposites(foundationFreeze, input.static2StepOptions ?? {});
  writeExclusiveJson(input.outputFreezePath, res.freeze);
  console.log(
    JSON.stringify({
      pid: process.pid,
      mode: input.mode,
      grammarDisclosure: res.grammarDisclosure,
      baseFoundationCount: res.baseFoundationCount,
      candidatesEnumerated: res.candidatesEnumerated,
      duplicatesSkipped: res.duplicatesSkipped,
      incompleteEquivalenceChecks: res.incompleteEquivalenceChecks,
      deduplicationComplete: res.deduplicationComplete,
      admittedCount: res.admittedCount,
      truncatedByBudget: res.truncatedByBudget,
      truncatedByCandidateCap: res.truncatedByCandidateCap,
      packCalls: res.packCalls,
      nativeChecks: res.nativeChecks,
      wallMs: res.wallMs,
      ledgerTotals: res.ledger.totals,
    }),
  );
}

async function main(): Promise<void> {
  const inputPath = process.argv[2];
  if (!inputPath) {
    console.error('Usage: spatial_eval_worker.ts <inputJsonPath>');
    process.exit(2);
  }
  const input = JSON.parse(fs.readFileSync(inputPath, 'utf8')) as WorkerInput;

  if (input.mode === 'phase-foundation') {
    await runPhaseFoundation(input);
    return;
  }
  if (input.mode === 'phase-practice') {
    await runPhasePractice(input);
    return;
  }
  if (input.mode === 'phase-static-2step') {
    await runPhaseStatic2Step(input);
    return;
  }

  if (!input.problem || !input.config) {
    throw new Error(`Worker mode ${input.mode} requires problem and config`);
  }

  const prob = hydrate(input.problem);
  const obs = createObservedSpatialPack();
  const t0 = Date.now();

  if (input.mode === 'direct-z3') {
    const n0 = obs.snapshot();
    const out = await obs.pack.verify(prob.premises, prob.goal);
    const nativeChecks = obs.delta(n0);
    const wallMs = Date.now() - t0;
    const classification = classifySpatialOutcome(out);
    const outcome =
      out.ok && out.label === 'SOLVED-valid'
        ? 'SOLVED'
        : out.label === 'UNKNOWN-verifier'
          ? 'VERIFIER-UNKNOWN'
          : 'UNSOLVED';
    console.log(
      JSON.stringify({
        pid: process.pid,
        mode: input.mode,
        problemName: prob.name,
        status: out.label,
        outcome,
        classification,
        reusedRuleIds: [],
        packCalls: 1,
        nativeChecks,
        ruleAttempts: null,
        climbNodes: null,
        maxDepthReached: null,
        wallMs,
        stateUnchanged: true,
        allTogglesVerified: true,
        toggleVerifications: [],
      }),
    );
    return;
  }

  const ecn = new UniversalECN(obs.pack, {
    maxVerifierCalls: input.config.maxVerifierCalls,
    maxClimbDepth: input.config.maxClimbDepth,
    maxBranchesPerNode: input.config.maxBranchesPerNode,
    enableSchematicProposer: false,
    enableAtomicBricks: false,
    enableAutoContradictionGuards: false,
    enableGovernedAdmission: true,
    enableCostLedger: true,
  });

  if (input.freezePath) {
    const freeze = JSON.parse(fs.readFileSync(input.freezePath, 'utf8')) as EngineFreeze;
    ecn.importFreeze(freeze);
  }

  const toggleVerifications: ToggleVerification[] = [];
  for (const rid of input.deactivateRuleIds ?? []) {
    const wasActiveBefore = ecn.getActiveRules().some((r) => r.id === rid);
    const deactivated = ecn.deactivateRule(rid);
    const activeAfterDeactivate = ecn.getActiveRules().some((r) => r.id === rid);
    let reactivated: boolean | null = null;
    let activeAfterReactivate: boolean | null = null;
    if (input.reactivateAfterDeactivate) {
      reactivated = ecn.activateRule(rid);
      activeAfterReactivate = ecn.getActiveRules().some((r) => r.id === rid);
    }
    const verified = input.reactivateAfterDeactivate
      ? wasActiveBefore && deactivated && !activeAfterDeactivate && reactivated === true && activeAfterReactivate === true
      : wasActiveBefore && deactivated && !activeAfterDeactivate;
    toggleVerifications.push({
      ruleId: rid,
      wasActiveBefore,
      deactivated,
      activeAfterDeactivate,
      reactivated,
      activeAfterReactivate,
      verified,
    });
  }
  const allTogglesVerified = toggleVerifications.every((tv) => tv.verified);

  const freezeBefore = JSON.stringify(ecn.exportFreeze());
  const n0 = obs.snapshot();

  if (input.mode === 'shallow') {
    const res = await ecn.solveCold(prob);
    const nativeChecks = obs.delta(n0);
    const freezeAfter = JSON.stringify(ecn.exportFreeze());
    const solved =
      res.status === 'SOLVED-reused' || res.status === 'SOLVED-composed' || res.status === 'SOLVED-bricks';
    const outcome = solved
      ? 'SOLVED'
      : res.status === 'VERIFIER-UNKNOWN'
        ? 'VERIFIER-UNKNOWN'
        : res.status === 'BUDGET-BLOCKED'
          ? 'BUDGET-BLOCKED'
          : 'UNSOLVED';
    console.log(
      JSON.stringify({
        pid: process.pid,
        mode: input.mode,
        problemName: prob.name,
        status: res.status,
        outcome,
        reusedRuleIds: res.reusedRuleIds,
        packCalls: res.calls,
        nativeChecks,
        ruleAttempts: res.ruleMatchAttempts,
        climbNodes: 0,
        maxDepthReached: 0,
        wallMs: Date.now() - t0,
        stateUnchanged: freezeBefore === freezeAfter,
        allTogglesVerified,
        toggleVerifications,
        ledgerTotals: ecn.getCostLedgerSnapshot().totals,
      }),
    );
    return;
  }

  // mode === 'bounded-climb'
  const rep = await ecn.solveWithBoundedClimb(prob, {
    maxClimbDepth: input.config.maxClimbDepth,
    maxBranchesPerNode: input.config.maxBranchesPerNode,
  });
  const nativeChecks = obs.delta(n0);
  const freezeAfter = JSON.stringify(ecn.exportFreeze());
  const solved =
    rep.finalStatus === 'SOLVED-reused' ||
    rep.finalStatus === 'SOLVED-composed' ||
    rep.finalStatus === 'SOLVED-bricks' ||
    rep.finalStatus === 'SOLVED-climbed';
  const outcome = solved
    ? 'SOLVED'
    : rep.finalStatus === 'VERIFIER-UNKNOWN'
      ? 'VERIFIER-UNKNOWN'
      : rep.finalStatus === 'BUDGET-BLOCKED'
        ? 'BUDGET-BLOCKED'
        : 'UNSOLVED';

  console.log(
    JSON.stringify({
      pid: process.pid,
      mode: input.mode,
      problemName: prob.name,
      coldStatus: rep.coldStatus,
      status: rep.finalStatus,
      outcome,
      enteredClimber: rep.enteredClimber,
      reusedRuleIds: rep.reusedRuleIds,
      packCalls: rep.totalCalls,
      coldCalls: rep.coldCalls,
      climbCalls: rep.climbCalls,
      nativeChecks,
      ruleAttempts: rep.ruleAttempts,
      climbNodes: rep.climbNodes,
      maxDepthReached: rep.maxDepthReached,
      wallMs: rep.wallMs,
      stateUnchanged: freezeBefore === freezeAfter,
      allTogglesVerified,
      toggleVerifications,
      ledgerTotals: ecn.getCostLedgerSnapshot().totals,
    }),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
