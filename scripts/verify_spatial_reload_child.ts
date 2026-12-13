/**
 * Fresh-process restart verifier for Spatial Slice 2 (Track A and Track B).
 *
 * Loads a serialized `EngineFreeze` JSON in a separate OS Node process,
 * attaches a pass-through native-check observer to `createSpatialGeoPack`,
 * runs the specified cold reuse/composition or guarded-feedback probes, and
 * emits a structured JSON report on stdout.
 */

import * as fs from 'fs';
import { UniversalECN, DomainProblem, EngineFreeze } from '../src/core/universalEngine';
import { createSpatialGeoPack, parseSpatialGeo } from '../src/domains/spatialGeoPack';

interface RawProblem {
  name: string;
  premises: string[];
  goal: string;
}

interface ChildInput {
  mode: 'trackA' | 'trackB';
  freezePath: string;
  problems?: RawProblem[];
  misfireScene?: RawProblem;
  validScene?: RawProblem;
  inconsistentScene?: RawProblem;
}

function hydrate(raw: RawProblem): DomainProblem {
  return {
    name: raw.name,
    premises: raw.premises.map(parseSpatialGeo),
    goal: parseSpatialGeo(raw.goal),
  };
}

function createObservedPack() {
  const native = { premiseChecks: 0, entailmentChecks: 0, totalChecks: 0 };
  const pack = createSpatialGeoPack({
    solverCheckHook: async (stage) => {
      native.totalChecks++;
      if (stage === 'premise-consistency') native.premiseChecks++;
      else native.entailmentChecks++;
      return null;
    },
  });
  const snap = () => ({ ...native });
  const delta = (since: ReturnType<typeof snap>) => ({
    premiseChecks: native.premiseChecks - since.premiseChecks,
    entailmentChecks: native.entailmentChecks - since.entailmentChecks,
    totalChecks: native.totalChecks - since.totalChecks,
  });
  return { pack, snap, delta };
}

async function main(): Promise<void> {
  const inputPath = process.argv[2];
  if (!inputPath) {
    console.error('Usage: verify_spatial_reload_child.ts <inputJsonPath>');
    process.exit(2);
  }
  const input = JSON.parse(fs.readFileSync(inputPath, 'utf8')) as ChildInput;
  const freeze = JSON.parse(fs.readFileSync(input.freezePath, 'utf8')) as EngineFreeze;

  const obs = createObservedPack();

  if (input.mode === 'trackA') {
    const ecn = new UniversalECN(obs.pack, {
      maxVerifierCalls: 500,
      maxClimbDepth: 2,
      maxBranchesPerNode: 8,
      enableSchematicProposer: false,
      enableAtomicBricks: false,
      enableAutoContradictionGuards: false,
      enableGovernedAdmission: true,
      enableCostLedger: true,
    });
    ecn.importFreeze(freeze);

    const results: Array<{
      name: string;
      status: string;
      reusedRuleIds: string[];
      packCalls: number;
      nativeChecks: { premiseChecks: number; entailmentChecks: number; totalChecks: number };
    }> = [];

    for (const raw of input.problems ?? []) {
      const nBefore = obs.snap();
      const res = await ecn.solveCold(hydrate(raw));
      results.push({
        name: raw.name,
        status: res.status,
        reusedRuleIds: res.reusedRuleIds,
        packCalls: res.calls,
        nativeChecks: obs.delta(nBefore),
      });
    }

    console.log(
      JSON.stringify({
        pid: process.pid,
        mode: 'trackA',
        reloadedRulesTotal: ecn.getRules().length,
        reloadedActiveRules: ecn.getActiveRules().length,
        results,
        packCallsTotal: ecn.verifier.calls,
        nativeChecksTotal: obs.snap(),
        ledgerTotals: ecn.getCostLedgerSnapshot().totals,
      }),
    );
    return;
  }

  // Track B: guarded structural rule reload verification
  const ecn = new UniversalECN(obs.pack, {
    maxVerifierCalls: 500,
    enableSchematicProposer: false,
    enableAtomicBricks: false,
    enableAutoContradictionGuards: false,
    contradictionRecurrence: 3,
    enableGovernedAdmission: true,
    enableCostLedger: true,
  });
  ecn.importFreeze(freeze);

  const nMis = obs.snap();
  const misReport = await ecn.observeContradictionFeedback(hydrate(input.misfireScene!));
  const misNative = obs.delta(nMis);

  const nValFb = obs.snap();
  const valReport = await ecn.observeContradictionFeedback(hydrate(input.validScene!));
  const valFbNative = obs.delta(nValFb);

  const nValCold = obs.snap();
  const valCold = await ecn.solveCold(hydrate(input.validScene!));
  const valColdNative = obs.delta(nValCold);

  const nInc = obs.snap();
  const incReport = await ecn.observeContradictionFeedback(hydrate(input.inconsistentScene!));
  const incNative = obs.delta(nInc);

  console.log(
    JSON.stringify({
      pid: process.pid,
      mode: 'trackB',
      reloadedRulesTotal: ecn.getRules().length,
      reloadedActiveRules: ecn.getActiveRules().length,
      misfire: { report: misReport, nativeChecks: misNative },
      validFeedback: { report: valReport, nativeChecks: valFbNative },
      validCold: {
        status: valCold.status,
        reusedRuleIds: valCold.reusedRuleIds,
        packCalls: valCold.calls,
        nativeChecks: valColdNative,
      },
      inconsistent: { report: incReport, nativeChecks: incNative },
      packCallsTotal: ecn.verifier.calls,
      nativeChecksTotal: obs.snap(),
      ledgerTotals: ecn.getCostLedgerSnapshot().totals,
    }),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
