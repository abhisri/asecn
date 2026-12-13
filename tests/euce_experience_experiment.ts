/**
 * Fixed-Library Experience-Guided EUCE Control Experiment
 *
 * Tests ONE concrete causal link: does recorded practice experience
 * (`BrickExperience`: proofWins, proofSteps, expansions, unsolvedExpansions)
 * causally improve subsequent search decisions when the brick library AND
 * search budget (`maxSteps=8, beamWidth=64`) are held STRICTLY FIXED?
 *
 * Compares 6 arms on the 18 held-out October arithmetic problems (strictly isolated
 * `importFreeze + solveCold`, ZERO learning during eval):
 *   1. 23-brick practiced library — Static heuristic (experience OFF)
 *   2. 23-brick practiced library — EUCE Experience policy (experience ON)
 *   3. 23-brick practiced library — Experience TEAR-OUT (experience cleared, same 23 bricks)
 *   4. 23-brick practiced library — SHUFFLED Experience control (deterministic permutation)
 *   5. 29-brick vocab-only library — Static heuristic (experience OFF)
 *   6. 29-brick vocab-only library — EUCE Experience policy (experience trained on 18 practice tasks)
 *   7. 29-brick vocab-only library — Experience TEAR-OUT (experience cleared, same 29 bricks)
 *   8. 29-brick vocab-only library — SHUFFLED Experience control
 *
 * Reports BOTH solved count (/18) AND total search effort (nodesExpanded).
 */

import * as fs from 'fs';
import * as path from 'path';
import { UniversalECN, DomainProblem, EngineFreeze } from '../src/core/universalEngine';
import { BrickExperienceMap, discoverAtomicBricksFromProblem } from '../src/core/atomicBrickDiscovery';
import { BudgetedDomainPack } from '../src/core/domainPack';
import { Math0Z3Pack } from '../src/domains/math0Pack';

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

function shuffleExperience(exp: BrickExperienceMap, brickIds: string[], seed = 20261128): BrickExperienceMap {
  let s = seed >>> 0;
  const rand = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const vals = brickIds.map((id) => exp[id] ?? { proofWins: 0, proofSteps: 0, expansions: 0, unsolvedExpansions: 0 });
  const perm = [...vals];
  for (let i = perm.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  const out: BrickExperienceMap = {};
  brickIds.forEach((id, i) => {
    out[id] = { ...perm[i] };
  });
  return out;
}

async function evalArm(
  freeze: EngineFreeze,
  heldOut: DomainProblem[],
  useExperiencePolicy: boolean,
): Promise<{ solved: number; solvedNames: string[]; totalNodes: number; ruleAttempts: number; wallMs: number; totalZ3: number }> {
  let solved = 0;
  const solvedNames: string[] = [];
  let totalNodes = 0;
  let ruleAttempts = 0;
  let wallMs = 0;
  let totalZ3 = 0;

  for (const ho of heldOut) {
    const fresh = new UniversalECN(Math0Z3Pack, {
      maxVerifierCalls: 500,
      enableAtomicBricks: true,
      brickMaxSteps: 8,
      brickBeamWidth: 64,
      useExperiencePolicy,
    });
    fresh.importFreeze(freeze);
    const out = await fresh.solveCold(ho);
    totalNodes += out.nodesExpanded ?? 0;
    ruleAttempts += out.ruleAttempts ?? 0;
    wallMs += out.wallMs ?? 0;
    totalZ3 += out.calls;
    if (out.status === 'SOLVED-bricks' || out.status === 'SOLVED-reused' || out.status === 'SOLVED-composed') {
      solved++;
      solvedNames.push(ho.name);
    }
  }
  return { solved, solvedNames, totalNodes, ruleAttempts, wallMs, totalZ3 };
}

async function main(): Promise<void> {
  const t0 = Date.now();
  const raw = JSON.parse(fs.readFileSync(POOL_PATH, 'utf8'));
  const byFam = new Map<string, any[]>();
  for (const p of raw.problems) {
    const arr = byFam.get(p.family) ?? [];
    arr.push(p);
    byFam.set(p.family, arr);
  }
  const practice: DomainProblem[] = [];
  const heldOut: DomainProblem[] = [];
  for (const [fam, list] of byFam.entries()) {
    const half = Math.floor(list.length / 2);
    list.slice(0, half).forEach((p) => practice.push(mkProb(p.name, fam, p.premises, p.goal)));
    list.slice(half).forEach((p) => heldOut.push(mkProb(p.name, fam, p.premises, p.goal)));
  }

  console.log('═══════════════════════════════════════════════════════════════════════════════');
  console.log('  FIXED-LIBRARY EXPERIENCE-GUIDED EUCE EXPERIMENT (maxSteps=8, beamWidth=64)');
  console.log('  Note: exposed October arithmetic workbook; strict fixed-library + fixed-budget');
  console.log('═══════════════════════════════════════════════════════════════════════════════\n');

  // ── 1. Build 23-brick practiced library (recording experience during practice) ─
  const practicedEcn = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 4000,
    enableAtomicBricks: true,
    brickMaxSteps: 8,
    brickBeamWidth: 64,
    useExperiencePolicy: true,
  });
  for (const p of practice) {
    await practicedEcn.solveWithLearning(p);
  }
  const pracFreeze = practicedEcn.exportFreeze();
  const pracTearOut: EngineFreeze = { ...pracFreeze, brickExperience: {} };
  const pracShuffled: EngineFreeze = {
    ...pracFreeze,
    brickExperience: shuffleExperience(
      pracFreeze.brickExperience ?? {},
      pracFreeze.bricks.map((b) => b.id),
    ),
  };

  // ── 2. Build 29-brick vocab-only library, then train ONLY experience on practice ─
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
  const vocabBaseFreeze: EngineFreeze = {
    version: 'ECN-UNIVERSAL-FREEZE-1',
    domainId: Math0Z3Pack.id,
    nextId: 1,
    nextBrickId: vocabIdSeq,
    rules: [],
    bricks: vocabBricks,
    brickExperience: {},
  };

  // Run practice stream on the FIXED 29-brick library to accumulate experience only (no new bricks)
  const vocabTrained = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 4000,
    enableAtomicBricks: true,
    brickMaxSteps: 8,
    brickBeamWidth: 64,
    useExperiencePolicy: true,
  });
  vocabTrained.importFreeze(vocabBaseFreeze);
  for (const p of practice) {
    const out = await vocabTrained.solveCold(p);
    if (out.brickExpansions) {
      vocabTrained.recordBrickExperience(
        out.status === 'SOLVED-bricks',
        out.reusedRuleIds,
        out.proofSteps ?? [],
        out.brickExpansions,
        p,
      );
    }
  }
  const vocabExpFreeze = vocabTrained.exportFreeze();
  const vocabShuffled: EngineFreeze = {
    ...vocabExpFreeze,
    brickExperience: shuffleExperience(
      vocabExpFreeze.brickExperience ?? {},
      vocabExpFreeze.bricks.map((b) => b.id),
    ),
  };

  // ── 3. Evaluate all 8 arms strictly isolated on the 18 held-out tasks ────
  const pStatic = await evalArm(pracFreeze, heldOut, false);
  const pEuce = await evalArm(pracFreeze, heldOut, true);
  const pTear = await evalArm(pracTearOut, heldOut, true);
  const pShuf = await evalArm(pracShuffled, heldOut, true);

  const vStatic = await evalArm(vocabBaseFreeze, heldOut, false);
  const vEuce = await evalArm(vocabExpFreeze, heldOut, true);
  const vTear = await evalArm(vocabBaseFreeze, heldOut, true);
  const vShuf = await evalArm(vocabShuffled, heldOut, true);

  const row = (label: string, r: Awaited<ReturnType<typeof evalArm>>) =>
    console.log(
      `  ${label.padEnd(40)} solved=${String(r.solved).padStart(2)}/18 | nodes=${String(r.totalNodes).padStart(5)} | attempts=${String(r.ruleAttempts).padStart(6)} | ms=${String(r.wallMs).padStart(4)} | [${r.solvedNames.join(',')}]`,
    );

  console.log(`━━ FIXED LIBRARY A: ${pracFreeze.bricks.length} Practiced Bricks ━━`);
  row('1. Static heuristic (exp OFF)', pStatic);
  row('2. EUCE experience policy (exp ON)', pEuce);
  row('3. Experience TEAR-OUT (cleared)', pTear);
  row('4. Shuffled experience (permuted)', pShuf);

  console.log(`\n━━ FIXED LIBRARY B: ${vocabBricks.length} Vocabulary-Only Bricks ━━`);
  row('5. Static heuristic (exp OFF)', vStatic);
  row('6. EUCE experience policy (exp ON)', vEuce);
  row('7. Experience TEAR-OUT (cleared)', vTear);
  row('8. Shuffled experience (permuted)', vShuf);

  const sec = ((Date.now() - t0) / 1000).toFixed(2);
  console.log(`\nDone in ${sec}s.`);
}

main().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
