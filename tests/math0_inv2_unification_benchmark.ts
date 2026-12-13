/**
 * Math0 Investigation 2 Workbook Benchmark — Term-Unification vs Rigid ProgEq
 *
 * Runs the EXACT SAME 36-problem October arithmetic workbook
 * (18 practice / 18 held-out across 6 families, proposer 100% OFF on strictly
 * isolated held-out evaluation) on `UniversalECN` + `Math0Z3Pack` (real Z3)
 * to measure whether Term-unification + symmetric-op matching breaks past the
 * 4/18 rigid-ProgEq transfer ceiling!
 */

import * as fs from 'fs';
import * as path from 'path';
import { UniversalECN, DomainProblem, EngineFreeze } from '../src/core/universalEngine';
import { Math0Z3Pack } from '../src/domains/math0Pack';
import { writeExclusiveBenchmarkJson } from './benchmarkOutput';

const POOL_PATH =
  process.env.ECN_POOL_PATH ||
  path.resolve(__dirname, '..', 'data', 'oi175_october_workbook.json');

function mkProb(name: string, family: string, premises: string[], goal: string): DomainProblem {
  return {
    name,
    family,
    premises: premises.map((p) => Math0Z3Pack.parse(p)),
    goal: Math0Z3Pack.parse(goal),
  };
}

const FOUNDATION: DomainProblem[] = [
  mkProb('f_trans', 'foundation', ['a = b', 'b = c'], 'a = c'),
  mkProb('f_cancel_add', 'foundation', ['a + c = b + c'], 'a = b'),
  mkProb('f_sub_left', 'foundation', ['a + b = c', 'a = d'], 'd + b = c'),
  mkProb('f_sub_right', 'foundation', ['a + b = c', 'b = d'], 'a + d = c'),
];

async function evalIsolated(
  freeze: EngineFreeze,
  problem: DomainProblem,
): Promise<{ status: string; solved: boolean; reused: string[]; calls: number }> {
  const fresh = new UniversalECN(Math0Z3Pack, { maxVerifierCalls: 2000, enableSchematicProposer: false });
  fresh.importFreeze(freeze);
  const res = await fresh.solveCold(problem);
  const solved = res.status === 'SOLVED-reused' || res.status === 'SOLVED-composed';
  return { status: res.status, solved, reused: res.reusedRuleIds, calls: res.calls };
}

async function main(): Promise<void> {
  const t0 = Date.now();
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

  console.log('═══════════════════════════════════════════════════════════════════════════');
  console.log('  UNIVERSAL CORE (TERM UNIFICATION) — OCTOBER ARITHMETIC WORKBOOK (18 / 18)');
  console.log('  Proposer ON in practice ONLY; 100% OFF on strictly isolated held-out eval');
  console.log('═══════════════════════════════════════════════════════════════════════════\n');

  const baseArm = new UniversalECN(Math0Z3Pack, { maxVerifierCalls: 6000, enableSchematicProposer: false });
  const propArm = new UniversalECN(Math0Z3Pack, { maxVerifierCalls: 6000, enableSchematicProposer: true });

  await baseArm.trainFoundation(FOUNDATION);
  await propArm.trainFoundation(FOUNDATION);

  console.log('━━ PHASE 1: PRACTICE STREAM (18 tasks) ━━\n');
  let basePSolved = 0;
  let propPSolved = 0;

  for (const p of practice) {
    const b = await baseArm.solveCold(p);
    if (b.status === 'SOLVED-reused' || b.status === 'SOLVED-composed') basePSolved++;

    const u = await propArm.solveWithLearning(p);
    if (u.finalStatus.startsWith('SOLVED')) propPSolved++;

    console.log(
      `  [${p.family}] ${p.name.padEnd(5)} BASE=${b.status.padEnd(16)}(${String(b.calls).padStart(2)}) | UNIF=${u.finalStatus.padEnd(22)}(id=${(u.admittedRuleId ?? '-').padEnd(10)}, ${String(u.totalCalls).padStart(2)} Z3)`,
    );
  }

  const baseFreeze = baseArm.exportFreeze();
  const propFreeze = propArm.exportFreeze();
  const learnedIds = propArm
    .getRules()
    .filter((r) => r.origin === 'schematic-proposer' || r.origin === 'self-curriculum')
    .map((r) => r.id);

  console.log(`\n  Practice solved: BASE=${basePSolved}/18 (${baseArm.verifier.calls} Z3) | UNIF=${propPSolved}/18 (${propArm.verifier.calls} Z3, learned=${learnedIds.length})\n`);

  console.log('━━ PHASE 2: STRICTLY ISOLATED HELD-OUT EVALUATION (18 tasks, proposer OFF) ━━\n');
  let baseHo = 0;
  let propHo = 0;
  let baseZ3 = 0;
  let propZ3 = 0;
  const wins: DomainProblem[] = [];

  for (const ho of heldOut) {
    const b = await evalIsolated(baseFreeze, ho);
    const u = await evalIsolated(propFreeze, ho);
    if (b.solved) baseHo++;
    if (u.solved) propHo++;
    baseZ3 += b.calls;
    propZ3 += u.calls;
    if (u.solved && !b.solved) wins.push(ho);

    const tag = u.solved && !b.solved ? `  <-- WIN (reused=[${u.reused.join(',')}])` : '';
    console.log(
      `  [${ho.family}] ${ho.name.padEnd(5)} BASE=${b.status.padEnd(16)}(${String(b.calls).padStart(2)}) | UNIF=${u.status.padEnd(16)}(${String(u.calls).padStart(2)})${tag}`,
    );
  }

  // Phase 3: Targeted tear-out on all held-out wins
  let ablatedSolved = 0;
  let restoredSolved = 0;
  if (wins.length > 0 && learnedIds.length > 0) {
    console.log(`\n━━ PHASE 3: TARGETED TEAR-OUT ON ${wins.length} HELD-OUT WINS ━━\n`);
    const ablatedFreeze: EngineFreeze = {
      ...propFreeze,
      rules: propFreeze.rules.map((r) => (learnedIds.includes(r.id) ? { ...r, active: false } : r)),
    };
    for (const w of wins) {
      const ab = await evalIsolated(ablatedFreeze, w);
      const rs = await evalIsolated(propFreeze, w);
      if (ab.solved) ablatedSolved++;
      if (rs.solved) restoredSolved++;
      console.log(`  [${w.family}] ${w.name.padEnd(5)} without learned rules: ${ab.status.padEnd(16)} | restored: ${rs.status} (${rs.calls} Z3)`);
    }
  }

  const sec = ((Date.now() - t0) / 1000).toFixed(2);
  console.log('\n═══════════════════════════════════════════════════════════════════════════');
  console.log(`  TERM-UNIFICATION BENCHMARK SUMMARY (${sec}s — zero reload Z3 overhead)`);
  console.log('═══════════════════════════════════════════════════════════════════════════');
  console.log(`  Practice solved (18):     BASE ${basePSolved}/18 (${baseArm.verifier.calls} Z3)  |  UNIF ${propPSolved}/18 (${propArm.verifier.calls} Z3)`);
  console.log(`  Held-out solved (18):     BASE ${baseHo}/18 (${baseZ3} Z3)  |  UNIF ${propHo}/18 (${propZ3} Z3)`);
  console.log(`  Learned rules (practice): ${learnedIds.length}`);
  console.log(`  Held-out wins over BASE:  ${wins.length} (${wins.map((w) => w.name).join(', ') || 'none'})`);
  if (wins.length > 0) {
    console.log(`  Targeted tear-out:        ablated=${ablatedSolved}/${wins.length}  |  restored=${restoredSolved}/${wins.length}`);
  }
  console.log('═══════════════════════════════════════════════════════════════════════════');

  const outFile = writeExclusiveBenchmarkJson(
    'unification',
    'INV2_UNIFICATION_RESULTS.json',
    {
      timestamp: new Date().toISOString(),
      elapsedSeconds: Number(sec),
      basePracticeSolved: basePSolved,
      propPracticeSolved: propPSolved,
      baseHoSolved: baseHo,
      propHoSolved: propHo,
      basePracticeZ3: baseArm.verifier.calls,
      propPracticeZ3: propArm.verifier.calls,
      baseHoZ3: baseZ3,
      propHoZ3: propZ3,
      learnedCount: learnedIds.length,
      wins: wins.map((w) => w.name),
      targetedTearOut: { ablatedSolved, restoredSolved, total: wins.length },
    },
    process.env.ECN_BENCHMARK_OUT_DIR,
  );
  console.log(`  Result JSON written to: ${outFile}`);
}

main().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
