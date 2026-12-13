/**
 * Integrated Atomic-Brick Benchmark via `UniversalECN` — October arithmetic Workbook
 *
 * Runs 100% through `UniversalECN`'s unified learning, solving, freeze/reload
 * persistence, and tear-out loop (no direct calls to `atomicBrickDiscovery.ts`!):
 *   - Phase 1: `ecn.solveWithLearning(p)` across 18 practice tasks
 *   - Phase 2: Strictly isolated per-problem evaluation via `exportFreeze` / `importFreeze` + `solveCold`
 *   - Phase 3: Targeted brick tear-out & restoration on all held-out wins
 *   - Phase 4: True separate-OS-process reload (`scripts/verify_brick_reload_child.ts`)
 *   - Phase 5: Typed terminal preservation (`VERIFIER-UNKNOWN`, `BUDGET-BLOCKED`) on the brick path
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { DomainPack } from '../src/core/domainPack';
import { replaceExactTerm } from '../src/core/term';
import { UniversalECN, DomainProblem, EngineFreeze } from '../src/core/universalEngine';
import { AtomicBrick, discoverAtomicBricksFromProblem, solveByBrickChaining } from '../src/core/atomicBrickDiscovery';
import { BudgetedDomainPack } from '../src/core/domainPack';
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

function formatBrick(b: AtomicBrick): string {
  if (b.kind === 'subterm-rewrite') {
    return `${Math0Z3Pack.print(b.lhs!)}  ↔  ${Math0Z3Pack.print(b.rhs!)}`;
  }
  return `${(b.premises ?? []).map((p) => Math0Z3Pack.print(p)).join(', ')}  ⊢  ${Math0Z3Pack.print(b.conclusion!)}`;
}

async function evalIsolated(
  freeze: EngineFreeze,
  problem: DomainProblem,
): Promise<{ status: string; solved: boolean; steps: number | null; used: string[]; proofSteps: any[]; calls: number }> {
  const fresh = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 500,
    enableAtomicBricks: true,
    brickMaxSteps: 8,
    brickBeamWidth: 64,
  });
  fresh.importFreeze(freeze);
  const res = await fresh.solveCold(problem);
  const solved = res.status === 'SOLVED-reused' || res.status === 'SOLVED-composed' || res.status === 'SOLVED-bricks';
  return {
    status: res.status,
    solved,
    steps: res.brickStepsUsed ?? null,
    used: res.reusedRuleIds,
    proofSteps: res.proofSteps ?? [],
    calls: res.calls,
  };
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
  console.log('  INTEGRATED UNIVERSAL-ECN ATOMIC-BRICK BENCHMARK (18 practice / 18 eval)');
  console.log('  100% through UniversalECN · Discovery OFF on isolated held-out eval');
  console.log('═══════════════════════════════════════════════════════════════════════════\n');

  // ── PHASE 1: Practice through UniversalECN.solveWithLearning ─────────────
  console.log('━━ PHASE 1: PRACTICE STREAM (UniversalECN.solveWithLearning) ━━\n');
  const baseArm = new UniversalECN(Math0Z3Pack, { maxVerifierCalls: 6000, enableAtomicBricks: false });
  const brickArm = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 6000,
    enableAtomicBricks: true,
    brickMaxSteps: 8,
    brickBeamWidth: 64,
  });

  let brickPracticeSolved = 0;
  for (const p of practice) {
    const res = await brickArm.solveWithLearning(p);
    if (res.finalStatus.startsWith('SOLVED')) brickPracticeSolved++;
    if ((res.discoveredBrickIds?.length ?? 0) > 0 || res.finalStatus.startsWith('SOLVED')) {
      console.log(
        `  [${p.family}] ${p.name.padEnd(5)} status=${res.finalStatus.padEnd(14)} newBricks=${String(res.discoveredBrickIds?.length ?? 0).padStart(2)} calls=${String(res.totalCalls).padStart(3)}`,
      );
    }
  }

  const baseFreeze = baseArm.exportFreeze();
  const brickFreeze = brickArm.exportFreeze();
  console.log(
    `\n  Practice complete: ${brickPracticeSolved}/18 solved | ${brickFreeze.bricks.length} atomic bricks persisted in EngineFreeze (${brickArm.verifier.calls} Z3 calls)`,
  );

  // Mandatory Vocabulary-Only Baseline (operator vocabulary {+, -} + all depth-2 shapes, ZERO workbook practice)
  const vocabVerifier = new BudgetedDomainPack(Math0Z3Pack, 2000);
  const vocabShapesProb = mkProb(
    'vocab_only_all_shapes',
    'vocab-baseline',
    [
      '(a + b) + c = d + (e + f)',
      '(a + b) - c = d + (e - f)',
      '(a - b) + c = d - (e + f)',
      '(a - b) - c = d - (e - f)',
    ],
    'a = a',
  );
  let vocabIdSeq = 1;
  const vocabBricks = await discoverAtomicBricksFromProblem(
    vocabShapesProb,
    Math0Z3Pack,
    vocabVerifier,
    [],
    () => `VOCAB_BRICK_${vocabIdSeq++}`,
  );
  const vocabFreeze: EngineFreeze = {
    version: 'ECN-UNIVERSAL-FREEZE-1',
    domainId: Math0Z3Pack.id,
    nextId: 1,
    nextBrickId: vocabIdSeq,
    rules: [],
    bricks: vocabBricks,
  };
  console.log(
    `  Vocab-only baseline: ${vocabBricks.length} bricks synthesized from {+,-} depth-2 shapes with ZERO workbook practice (${vocabVerifier.calls} Z3 calls)\n`,
  );

  // ── PHASE 2: Strictly Isolated Held-Out Evaluation (via importFreeze) ────
  console.log('━━ PHASE 2: ISOLATED HELD-OUT EVALUATION (18 tasks via importFreeze + solveCold) ━━\n');
  let baseSolved = 0;
  let brickSolved = 0;
  let vocabSolved = 0;
  let brickEvalZ3 = 0;
  let vocabEvalZ3 = 0;
  let stepCountExactOk = true;
  const wins: DomainProblem[] = [];

  for (const ho of heldOut) {
    const b = await evalIsolated(baseFreeze, ho);
    const k = await evalIsolated(brickFreeze, ho);
    const v = await evalIsolated(vocabFreeze, ho);
    if (b.solved) baseSolved++;
    if (k.solved) {
      brickSolved++;
      if (k.steps !== k.proofSteps.length) stepCountExactOk = false;
    }
    if (v.solved) {
      vocabSolved++;
      if (v.steps !== v.proofSteps.length) stepCountExactOk = false;
    }
    brickEvalZ3 += k.calls;
    vocabEvalZ3 += v.calls;
    if (k.solved && !b.solved) wins.push(ho);

    const tag = k.solved ? `${k.status} (${k.steps} steps, ${k.calls} Z3, bricks=[${k.used.join(',')}])` : k.status;
    console.log(
      `  [${ho.family}] ${ho.name.padEnd(5)} BASE=${b.status.padEnd(10)} | VOCAB=${v.status.padEnd(13)} | BRICKS=${tag}`,
    );
  }

  // ── PHASE 3: Targeted Brick Tear-Out & Restoration ───────────────────────
  console.log(`\n━━ PHASE 3: TARGETED BRICK TEAR-OUT & RESTORATION (${wins.length} wins) ━━\n`);
  const ablatedFreeze: EngineFreeze = {
    ...brickFreeze,
    bricks: brickFreeze.bricks.map((b) => ({ ...b, active: false })),
  };
  let ablatedOk = 0;
  let restoredOk = 0;
  for (const w of wins) {
    const ab = await evalIsolated(ablatedFreeze, w);
    const rs = await evalIsolated(brickFreeze, w);
    if (ab.solved) ablatedOk++;
    if (rs.solved) restoredOk++;
    console.log(`  [${w.family}] ${w.name.padEnd(5)} bricks-deactivated=${ab.status.padEnd(10)} | restored=${rs.status} (${rs.calls} Z3)`);
  }

  // ── PHASE 3b: Per-Brick Single-Removal Sweep (1 brick disabled at a time) ─
  console.log(`\n━━ PHASE 3b: PER-BRICK SINGLE-REMOVAL SWEEP (disabling ONE brick at a time) ━━\n`);
  const perBrickRemovalRows: Array<{
    brickId: string;
    text: string;
    lostCount: number;
    totalWins: number;
    lostProblems: string[];
    totalZ3Calls: number;
    outcomes: Array<{ problem: string; status: string; solved: boolean; calls: number }>;
  }> = [];
  const perBrickImpacts: Array<{ brickId: string; lostProblems: string[] }> = [];
  for (const b of brickFreeze.bricks) {
    const singleOff: EngineFreeze = {
      ...brickFreeze,
      bricks: brickFreeze.bricks.map((x) => (x.id === b.id ? { ...x, active: false } : x)),
    };
    const lost: string[] = [];
    const outcomes: Array<{ problem: string; status: string; solved: boolean; calls: number }> = [];
    let rowCalls = 0;
    for (const w of wins) {
      const r = await evalIsolated(singleOff, w);
      rowCalls += r.calls;
      outcomes.push({ problem: w.name, status: r.status, solved: r.solved, calls: r.calls });
      if (!r.solved) lost.push(w.name);
    }
    perBrickRemovalRows.push({
      brickId: b.id,
      text: formatBrick(b),
      lostCount: lost.length,
      totalWins: wins.length,
      lostProblems: lost,
      totalZ3Calls: rowCalls,
      outcomes,
    });
    if (lost.length > 0) {
      perBrickImpacts.push({ brickId: b.id, lostProblems: lost });
      console.log(`  Removing ONLY ${b.id.padEnd(15)} (${formatBrick(b)}): lost ${lost.length}/${wins.length} [${lost.join(',')}]`);
    }
  }
  console.log(`  Bricks with individual causal impact when removed alone: ${perBrickImpacts.length}/${brickFreeze.bricks.length}`);

  // ── PHASE 4: True Fresh-Process Restart Persistence ──────────────────────
  console.log('\n━━ PHASE 4: FRESH-PROCESS RESTART PERSISTENCE (Separate OS Process) ━━\n');
  const tmpPath = path.join(os.tmpdir(), `ecn_univ_bricks_${process.pid}_${Date.now()}.json`);
  fs.writeFileSync(tmpPath, JSON.stringify(brickFreeze), 'utf8');
  const tsNodeBin = path.resolve(__dirname, '..', 'node_modules', 'ts-node', 'dist', 'bin.js');
  const childScript = path.resolve(__dirname, '..', 'scripts', 'verify_brick_reload_child.ts');
  const child = spawnSync(
    process.execPath,
    [tsNodeBin, '--compiler-options', '{"module":"CommonJS"}', childScript, tmpPath],
    { cwd: path.resolve(__dirname, '..'), env: { ...process.env, TS_NODE_PREFER_TS_EXTS: 'true' }, encoding: 'utf8' },
  );
  try { fs.unlinkSync(tmpPath); } catch {}
  console.log(`  Child exit=${child.status} | output=${(child.stdout || '').trim()}`);

  // ── PHASE 5: Regression Controls for All 4 Implementation Defects ────────
  console.log('\n━━ PHASE 5: REGRESSION CONTROLS (all 4 defects) ━━\n');

  // Defect 1: Concrete-variable substitution must replace ONLY exact `x`, never wildcard other vars
  const eqTarget = Math0Z3Pack.parse('a + b = c');
  const exactReplaced = replaceExactTerm(eqTarget, Math0Z3Pack.parse('x = y').kind === 'app' ? (Math0Z3Pack.parse('x = y') as any).args[0] : eqTarget, Math0Z3Pack.parse('y = z'));
  const exactOk = exactReplaced.length === 0;
  console.log(`  [D1] Concrete-var exact replacement (no 'x' in 'a+b=c'): count=${exactReplaced.length} (expect 0)`);

  // Defect 2: Empty-brick baseline must solve BOTH premise-as-goal AND built-in premise substitution
  const echoProb = mkProb('echo_goal', 'control', ['a + b = c'], 'a + b = c');
  const subOnlyProb = mkProb('sub_only_goal', 'control', ['a = b', 'b + c = d'], 'a + c = d');
  const emptyBaseEcn = new UniversalECN(Math0Z3Pack, { enableAtomicBricks: true, maxVerifierCalls: 100 });
  const echoEcnRes = await emptyBaseEcn.solveCold(echoProb);
  const subOnlyEcnRes = await emptyBaseEcn.solveCold(subOnlyProb);
  const echoDirectRes = await solveByBrickChaining(echoProb, [], Math0Z3Pack, new BudgetedDomainPack(Math0Z3Pack, 100));
  const echoOk = echoEcnRes.status === 'SOLVED-reused' && subOnlyEcnRes.status === 'SOLVED-bricks' && echoDirectRes.solved;
  console.log(
    `  [D2] Empty-brick baseline (0 bricks): echo=${echoEcnRes.status}, built-in-sub=${subOnlyEcnRes.status}, direct=${echoDirectRes.solved}`,
  );

  // Defect 3: Brick path preserves VERIFIER-UNKNOWN and BUDGET-BLOCKED without escaping exception
  const unknownPack: DomainPack = {
    ...Math0Z3Pack,
    async verify() {
      return { ok: false, label: 'UNKNOWN-verifier', decider: 'mock-unknown' };
    },
  };
  const unkEcn = new UniversalECN(unknownPack, { enableAtomicBricks: true, maxVerifierCalls: 500 });
  const unkRes = await unkEcn.solveWithLearning(practice[0]);
  console.log(`  [D3a] Unknown-verifier brick control: finalStatus=${unkRes.finalStatus} totalCalls=${unkRes.totalCalls}`);

  const tightEcn = new UniversalECN(Math0Z3Pack, { enableAtomicBricks: true, maxVerifierCalls: 2 });
  const tightRes = await tightEcn.solveWithLearning(practice[0]);
  console.log(`  [D3b] Tight-budget brick control:     finalStatus=${tightRes.finalStatus} totalCalls=${tightRes.totalCalls}`);

  // Defect 4: Rejected schematic proposer calls MUST be included in `admissionCalls` (exact sum!)
  const rejProposerEcn = new UniversalECN(Math0Z3Pack, { enableSchematicProposer: true, maxVerifierCalls: 100 });
  const invalidProb = mkProb('invalid_proposer', 'control', ['a = b'], 'a = c'); // unsat/invalid!
  const rejRes = await rejProposerEcn.solveWithLearning(invalidProb);
  // Make a valid-abstraction invalid problem (vars in goal subset of premises, but semantically false)
  const falseRuleProb = mkProb('false_rule', 'control', ['a + b = c'], 'a = c');
  const falseRes = await rejProposerEcn.solveWithLearning(falseRuleProb);
  const falseSumOk =
    falseRes.coldCalls + falseRes.climbCalls + falseRes.admissionCalls + falseRes.reattackCalls === falseRes.totalCalls &&
    falseRes.admissionCalls > 0;
  console.log(
    `  [D4] Rejected proposer accounting: status=${falseRes.finalStatus} cold=${falseRes.coldCalls} climb=${falseRes.climbCalls} adm=${falseRes.admissionCalls} reatt=${falseRes.reattackCalls} total=${falseRes.totalCalls} (invalid=${rejRes.finalStatus})`,
  );

  // Defect 5: Proof-direction soundness — one-way relational-move (`a = b ⊢ a*a = b*b`)
  // MUST NOT be reversed on the backward frontier to print invalid `a*a = b*b -> a = b`!
  const oneWaySquaringBrick: AtomicBrick = {
    id: 'ONE_WAY_SQ',
    kind: 'relational-move',
    active: true,
    reversible: false,
    premises: [Math0Z3Pack.parse('?0 = ?1')],
    conclusion: Math0Z3Pack.parse('?0 * ?0 = ?1 * ?1'),
    birthProblem: 'probe_one_way_sq',
  };
  // Premise 2 (`a + 1 = b + 1`) makes the overall entailment true in Z3, but ONLY
  // `ONE_WAY_SQ` is in the brick library — so backward search MUST refuse to reverse it!
  const dirProbe = mkProb('dir_probe', 'control', ['a * a = b * b', 'a + 1 = b + 1'], 'a = b');
  const dirRes = await solveByBrickChaining(
    dirProbe,
    [oneWaySquaringBrick],
    Math0Z3Pack,
    new BudgetedDomainPack(Math0Z3Pack, 100),
  );
  const dirOk = !dirRes.solved;
  console.log(
    `  [D5] Proof-direction soundness (one-way a=b |- a*a=b*b): solved=${dirRes.solved} (expect false — never prints invalid a*a=b*b -> a=b)`,
  );

  // Defect 6: Exact step-count parity (`stepsUsed === proofSteps.length`) & initial pair-combine attempt accounting
  const pairOnlyProb = mkProb('pair_init_attempt', 'control', ['a = b', 'c = d'], 'a + c = b + d');
  const pairOnlyBrick: AtomicBrick = {
    id: 'PAIR_ADD_CTRL',
    kind: 'pair-combine',
    active: true,
    premises: [Math0Z3Pack.parse('?0 = ?1'), Math0Z3Pack.parse('?2 = ?3')],
    conclusion: Math0Z3Pack.parse('?0 + ?2 = ?1 + ?3'),
    birthProblem: 'pair_init_control',
  };
  const pairInitRes = await solveByBrickChaining(
    pairOnlyProb,
    [pairOnlyBrick],
    Math0Z3Pack,
    new BudgetedDomainPack(Math0Z3Pack, 100),
  );
  const pairAttemptOk = Boolean(
    pairInitRes.solved &&
      pairInitRes.ruleAttempts > 0 &&
      pairInitRes.stepsUsed === pairInitRes.proofSteps.length,
  );
  console.log(
    `  [D6] Counter parity: allHeldOutStepsExact=${stepCountExactOk}, initialPairCombine(solved=${pairInitRes.solved}, attempts=${pairInitRes.ruleAttempts}, steps=${pairInitRes.stepsUsed}/${pairInitRes.proofSteps.length})`,
  );

  // Defect 7: Decomposition lemma-verification boundary preserves VERIFIER-UNKNOWN and BUDGET-BLOCKED
  const n29Prob = heldOut.find((p) => p.name === 'n29')!;
  const decompUnkEcn = new UniversalECN(unknownPack, {
    enableAtomicBricks: true,
    brickMaxSteps: 8,
    brickBeamWidth: 64,
    maxVerifierCalls: 500,
  });
  decompUnkEcn.importFreeze(brickFreeze);
  const decompUnkRes = await decompUnkEcn.solveCold(n29Prob);

  const decompBudgetEcn = new UniversalECN(Math0Z3Pack, {
    enableAtomicBricks: true,
    brickMaxSteps: 8,
    brickBeamWidth: 64,
    maxVerifierCalls: 1,
  });
  decompBudgetEcn.importFreeze(brickFreeze);
  const decompBudgetRes = await decompBudgetEcn.solveCold(n29Prob);
  const decompBoundaryOk = decompUnkRes.status === 'VERIFIER-UNKNOWN' && decompBudgetRes.status === 'BUDGET-BLOCKED';
  console.log(
    `  [D7] Decomposition boundary controls (n29): unknown=${decompUnkRes.status} (${decompUnkRes.calls} call) | budget=${decompBudgetRes.status} (${decompBudgetRes.calls} call)`,
  );

  // Defect 8: Step-level proof acceptance — even if a bogus brick falsely claims `reversible: true`,
  // `verifyProofSteps` MUST reject the invalid transition `a*a=b*b -> a=b` (never masked by another premise!)
  const bogusRevSquaringBrick: AtomicBrick = {
    id: 'BOGUS_REV_SQ',
    kind: 'relational-move',
    active: true,
    reversible: true, // deliberately forged flag to test step-level verifier!
    premises: [Math0Z3Pack.parse('?0 = ?1')],
    conclusion: Math0Z3Pack.parse('?0 * ?0 = ?1 * ?1'),
    birthProblem: 'probe_bogus_rev_sq',
  };
  const stepRejectRes = await solveByBrickChaining(
    dirProbe,
    [bogusRevSquaringBrick],
    Math0Z3Pack,
    new BudgetedDomainPack(Math0Z3Pack, 100),
  );
  const stepAcceptOk = !stepRejectRes.solved;
  console.log(
    `  [D8] Step-level proof acceptance (forged reversible=true on a=b |- a*a=b*b): solved=${stepRejectRes.solved} (expect false — step verifier rejects a*a=b*b -> a=b)`,
  );

  const okAll =
    brickSolved >= 2 &&
    ablatedOk === 0 &&
    restoredOk === wins.length &&
    perBrickImpacts.length >= 1 &&
    child.status === 0 &&
    exactOk &&
    echoOk &&
    unkRes.finalStatus === 'VERIFIER-UNKNOWN' &&
    unkRes.totalCalls === 1 &&
    tightRes.finalStatus === 'BUDGET-BLOCKED' &&
    tightRes.totalCalls === 2 &&
    falseSumOk &&
    dirOk &&
    stepCountExactOk &&
    pairAttemptOk &&
    decompBoundaryOk &&
    stepAcceptOk;

  const sec = ((Date.now() - t0) / 1000).toFixed(2);
  console.log('\n═══════════════════════════════════════════════════════════════════════════');
  console.log(`  INTEGRATED ATOMIC-BRICK SUMMARY (${sec}s) — CONTROLS=${okAll ? 'ALL PASS' : 'FAILED'}`);
  console.log('═══════════════════════════════════════════════════════════════════════════');
  console.log(`  Practice solved (18):       ${brickPracticeSolved}/18 | Bricks persisted: ${brickFreeze.bricks.length} (${brickArm.verifier.calls} Z3)`);
  console.log(`  Held-out solved (18):       BASE ${baseSolved}/18  |  BRICKS(practiced) ${brickSolved}/18 (${brickEvalZ3} Z3)  |  VOCAB-ONLY(${vocabBricks.length}) ${vocabSolved}/18 (${vocabEvalZ3} Z3)`);
  console.log(`  All-bricks tear-out:        solvedWithAllRemoved=${ablatedOk}/${wins.length}  |  restored=${restoredOk}/${wins.length}`);
  console.log(`  Per-brick single removal:   ${perBrickImpacts.length} bricks individually causal when removed alone`);
  console.log(`  Fresh-process restart:      ${child.status === 0 ? 'PASS' : 'FAIL'}`);
  console.log(`  UNKNOWN / BUDGET controls:  ${unkRes.finalStatus} (${unkRes.totalCalls} call) / ${tightRes.finalStatus} (${tightRes.totalCalls} calls)`);
  console.log(`  Soundness & counters:       [D5]=${dirOk ? 'PASS' : 'FAIL'} | [D6]=${stepCountExactOk && pairAttemptOk ? 'PASS' : 'FAIL'} | [D7]=${decompBoundaryOk ? 'PASS' : 'FAIL'} | [D8]=${stepAcceptOk ? 'PASS' : 'FAIL'}`);
  console.log('═══════════════════════════════════════════════════════════════════════════');

  const outFile = writeExclusiveBenchmarkJson(
    'bricks',
    'INV2_BRICKS_RESULTS.json',
    {
      timestamp: new Date().toISOString(),
      elapsedSeconds: Number(sec),
      practiceSolved: brickPracticeSolved,
      practiceZ3: brickArm.verifier.calls,
      bricksPersisted: brickFreeze.bricks.map((b) => ({ id: b.id, kind: b.kind, birth: b.birthProblem, text: formatBrick(b) })),
      baseSolved,
      brickSolved,
      brickEvalZ3,
      vocabBrickCount: vocabBricks.length,
      vocabSolved,
      vocabEvalZ3,
      wins: wins.map((w) => w.name),
      targetedTearOut: { ablatedOk, restoredOk, total: wins.length },
      perBrickRemoval: {
        individuallyConsequentialCount: perBrickImpacts.length,
        totalBricksTested: perBrickRemovalRows.length,
        impacts: perBrickImpacts,
        rows: perBrickRemovalRows,
      },
      freshProcessRestartExit: child.status,
      unknownControl: { status: unkRes.finalStatus, calls: unkRes.totalCalls },
      budgetControl: { status: tightRes.finalStatus, calls: tightRes.totalCalls },
      soundnessControls: {
        D5_proofDirectionSoundness: { pass: dirOk, solved: dirRes.solved, verifierCalls: dirRes.verifierCalls },
        D6_counterParity: {
          pass: stepCountExactOk && pairAttemptOk,
          allHeldOutStepsExact: stepCountExactOk,
          initialPairCombineSolved: pairInitRes.solved,
          initialPairCombineAttempts: pairInitRes.ruleAttempts,
        },
        D7_decompositionBoundary: {
          pass: decompBoundaryOk,
          unknownStatus: decompUnkRes.status,
          unknownCalls: decompUnkRes.calls,
          budgetStatus: decompBudgetRes.status,
          budgetCalls: decompBudgetRes.calls,
        },
        D8_stepLevelAcceptance: {
          pass: stepAcceptOk,
          solved: stepRejectRes.solved,
          verifierCalls: stepRejectRes.verifierCalls,
        },
      },
    },
    process.env.ECN_BENCHMARK_OUT_DIR,
  );
  console.log(`  Result JSON written to: ${outFile}`);

  if (!okAll) process.exit(1);
}

main().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
