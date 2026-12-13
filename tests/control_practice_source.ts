/**
 * CONTROL — where does the atomic-brick held-out score come from?
 *
 * Holds the engine, settings and the 18 held-out problems fixed and varies only
 * the practice material, so the contribution of the pool's practice problems can
 * be separated from the contribution of the brick templates themselves.
 *
 *   A  all 18 pool practice problems (the shipped benchmark)
 *   B  the first pool practice problem only
 *   C  4 dummy problems that are not in the pool (they only contain + and -)
 *   D  no practice at all
 *
 * Same split and same engine config as tests/math0_inv2_bricks_benchmark.ts.
 * Read-only: writes no result files.
 *
 * Run:  node scripts/run.js tests/control_practice_source.ts
 * Pool: set ECN_POOL_PATH to override the default location.
 *
 * Added 2026-11-28. First recorded result on that date:
 *   A 23 bricks 7/18 | B 13 bricks 3/18 | C 17 bricks 4/18 | D 0 bricks 0/18
 */
import * as fs from 'fs';
import * as path from 'path';
import { UniversalECN, DomainProblem, EngineFreeze } from '../src/core/universalEngine';
import { Math0Z3Pack } from '../src/domains/math0Pack';

const POOL_PATH =
  process.env.ECN_POOL_PATH ??
  path.resolve(__dirname, '..', 'data', 'oi175_october_workbook.json');

const ENGINE_CFG = { enableAtomicBricks: true, brickMaxSteps: 8, brickBeamWidth: 64 };

function mkProb(name: string, family: string, premises: string[], goal: string): DomainProblem {
  return { name, family, premises: premises.map((p) => Math0Z3Pack.parse(p)), goal: Math0Z3Pack.parse(goal) };
}

async function solvedIsolated(freeze: EngineFreeze, problem: DomainProblem): Promise<boolean> {
  const fresh = new UniversalECN(Math0Z3Pack, { maxVerifierCalls: 500, ...ENGINE_CFG });
  fresh.importFreeze(freeze);
  const res = await fresh.solveCold(problem);
  return res.status === 'SOLVED-reused' || res.status === 'SOLVED-composed' || res.status === 'SOLVED-bricks';
}

async function runArm(label: string, practice: DomainProblem[], heldOut: DomainProblem[]): Promise<void> {
  const engine = new UniversalECN(Math0Z3Pack, { maxVerifierCalls: 6000, ...ENGINE_CFG });
  for (const p of practice) await engine.solveWithLearning(p);
  const freeze = engine.exportFreeze();
  const wins: string[] = [];
  for (const h of heldOut) if (await solvedIsolated(freeze, h)) wins.push(h.name);
  console.log(
    `  ${label.padEnd(46)} bricks=${String(freeze.bricks.length).padStart(2)}  held-out=${String(wins.length).padStart(2)}/${heldOut.length}  ${wins.join(',')}`,
  );
}

async function main(): Promise<void> {
  const raw = JSON.parse(fs.readFileSync(POOL_PATH, 'utf8'));
  const byFamily = new Map<string, any[]>();
  for (const p of raw.problems) {
    const arr = byFamily.get(p.family) ?? [];
    arr.push(p);
    byFamily.set(p.family, arr);
  }
  const practice: DomainProblem[] = [];
  const heldOut: DomainProblem[] = [];
  for (const [fam, list] of byFamily.entries()) {
    const half = Math.floor(list.length / 2);
    list.slice(0, half).forEach((p) => practice.push(mkProb(p.name, fam, p.premises, p.goal)));
    list.slice(half).forEach((p) => heldOut.push(mkProb(p.name, fam, p.premises, p.goal)));
  }

  // Not from the pool. Each only exposes + and - in the four nestings; one goal per problem that is not solvable cold.
  const dummies: DomainProblem[] = [
    mkProb('d1', 'dummy', ['(p + q) - r = s', 'p - (q + r) = t'], 's + r = p + q'),
    mkProb('d2', 'dummy', ['(p - q) + r = s', 'p + (q - r) = t'], 's + q = p + r'),
    mkProb('d3', 'dummy', ['(p + q) + r = s', 'p + (q + r) = t'], 's - r = p + q'),
    mkProb('d4', 'dummy', ['(p - q) - r = s', 'p - (q - r) = t'], 's + r = p - q'),
  ];

  console.log('CONTROL: practice-source ablation for the atomic-brick benchmark\n');
  await runArm('A  all 18 pool practice problems (as shipped)', practice, heldOut);
  await runArm('B  first pool practice problem only', practice.slice(0, 1), heldOut);
  await runArm('C  4 dummy problems, none from the pool', dummies, heldOut);
  await runArm('D  no practice', [], heldOut);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
