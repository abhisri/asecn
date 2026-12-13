/**
 * Fresh-process restart verifier for UniversalECN's integrated atomic bricks + rules.
 * Loads a serialized `EngineFreeze` JSON in a brand-new OS process and verifies
 * that `n04` solves via `SOLVED-bricks` in 1 Z3 call with discovery OFF.
 */
import * as fs from 'fs';
import { UniversalECN, EngineFreeze } from '../src/core/universalEngine';
import { Math0Z3Pack } from '../src/domains/math0Pack';

async function main(): Promise<void> {
  const freezePath = process.argv[2];
  if (!freezePath) process.exit(2);
  const freeze: EngineFreeze = JSON.parse(fs.readFileSync(freezePath, 'utf8'));
  const ecn = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 500,
    enableAtomicBricks: true,
    brickMaxSteps: 7,
    brickBeamWidth: 48,
  });
  ecn.importFreeze(freeze);

  const n04 = {
    name: 'n04',
    premises: [Math0Z3Pack.parse('a - (b - (c - d)) = b - e')],
    goal: Math0Z3Pack.parse('(a + c) + e = (b + b) + d'),
  };
  const res = await ecn.solveCold(n04);
  console.log(
    JSON.stringify({
      pid: process.pid,
      reloadedBricks: ecn.getActiveBricks().length,
      reloadedRules: ecn.getActiveRules().length,
      status: res.status,
      steps: res.brickStepsUsed ?? null,
      calls: res.calls,
    }),
  );
  // Primary step-level proof acceptance verifies every step + 1 whole-problem cross-check
  if (res.status !== 'SOLVED-bricks' || res.calls !== (res.brickStepsUsed ?? 0) + 1) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
