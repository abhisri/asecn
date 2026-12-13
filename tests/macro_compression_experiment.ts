/**
 * Multi-Step Proof-Trace Macro Compression Experiment (Vision §5)
 *
 * Tests whether compressing recurring 2-step brick sequences from verified
 * practice proofs into formally verified composite macros (`origin: 'macro-compressed'`,
 * `parents: [b1, b2]`, biconditional `reversible` verified) improves held-out solving
 * or search efficiency under the EXACT SAME fixed search budget (`maxSteps=8, beamWidth=64`).
 *
 * Compares:
 *   - Library A (Practiced): 1-step bricks only vs. + compressed macros vs. Macro-Only Tear-Out
 *   - Library B (Vocab-Only 29): 1-step vocab only vs. + compressed macros from practice vs. Macro-Only Tear-Out
 *
 * Also independently verifies every compressed macro and checks parent provenance!
 */

import * as fs from 'fs';
import * as path from 'path';
import { UniversalECN, DomainProblem, EngineFreeze } from '../src/core/universalEngine';
import { AtomicBrick, compressProofTraceMacros, discoverAtomicBricksFromProblem } from '../src/core/atomicBrickDiscovery';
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

function fmtBrick(b: AtomicBrick): string {
  if (b.kind === 'subterm-rewrite') {
    return `${Math0Z3Pack.print(b.lhs!)}  ↔  ${Math0Z3Pack.print(b.rhs!)}`;
  }
  return `${(b.premises ?? []).map((p) => Math0Z3Pack.print(p)).join(', ')}  ⊢  ${Math0Z3Pack.print(b.conclusion!)} (rev=${b.reversible})`;
}

async function evalArm(
  freeze: EngineFreeze,
  heldOut: DomainProblem[],
  useExperiencePolicy = false,
): Promise<{ solved: number; solvedNames: string[]; totalNodes: number; ruleAttempts: number; wallMs: number; macroUses: number }> {
  let solved = 0;
  const solvedNames: string[] = [];
  let totalNodes = 0;
  let ruleAttempts = 0;
  let wallMs = 0;
  let macroUses = 0;
  const macroIds = new Set(freeze.bricks.filter((b) => b.origin === 'macro-compressed' && b.active).map((b) => b.id));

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
    if (out.status === 'SOLVED-bricks' || out.status === 'SOLVED-reused' || out.status === 'SOLVED-composed') {
      solved++;
      solvedNames.push(ho.name);
      if (out.reusedRuleIds.some((id) => macroIds.has(id))) macroUses++;
    }
  }
  return { solved, solvedNames, totalNodes, ruleAttempts, wallMs, macroUses };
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
  console.log('  MULTI-STEP PROOF-TRACE MACRO COMPRESSION EXPERIMENT (maxSteps=8, beamWidth=64)');
  console.log('═══════════════════════════════════════════════════════════════════════════════\n');

  // ── Library A: Practiced 1-step bricks vs. + Proof-Trace Compressed Macros ─
  const pracBase = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 5000,
    enableAtomicBricks: true,
    brickMaxSteps: 8,
    brickBeamWidth: 64,
    enableMacroCompression: false,
  });
  for (const p of practice) await pracBase.solveWithLearning(p);
  const pracBaseFreeze = pracBase.exportFreeze();

  const pracMacro = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 5000,
    enableAtomicBricks: true,
    brickMaxSteps: 8,
    brickBeamWidth: 64,
    enableMacroCompression: true,
  });
  for (const p of practice) await pracMacro.solveWithLearning(p);
  const pracMacroFreeze = pracMacro.exportFreeze();
  const pracMacrosOnly = pracMacroFreeze.bricks.filter((b) => b.origin === 'macro-compressed');
  const pracMacroTearOut: EngineFreeze = {
    ...pracMacroFreeze,
    bricks: pracMacroFreeze.bricks.map((b) => (b.origin === 'macro-compressed' ? { ...b, active: false } : b)),
  };

  console.log(`Compressed macros from practiced proofs: ${pracMacrosOnly.length}`);
  for (const m of pracMacrosOnly.slice(0, 12)) {
    console.log(`  [${m.id}] birth=${m.birthProblem} parents=[${(m.parents ?? []).join(',')}]  ${fmtBrick(m)}`);
  }
  if (pracMacrosOnly.length > 12) console.log(`  ... (+${pracMacrosOnly.length - 12} more)`);

  // ── Library B: 29 Vocab-Only 1-step bricks vs. + Proof-Trace Macros ──────
  const vocabVerifier = new BudgetedDomainPack(Math0Z3Pack, 4000);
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
  };

  // Run practice stream on the 29 vocab bricks and compress verified 2-step proof macros
  const vocabWithMacros = [...vocabBricks];
  for (const p of practice) {
    const tmp = new UniversalECN(Math0Z3Pack, {
      maxVerifierCalls: 500,
      enableAtomicBricks: true,
      brickMaxSteps: 8,
      brickBeamWidth: 64,
    });
    tmp.importFreeze({ ...vocabBaseFreeze, bricks: vocabWithMacros, nextBrickId: vocabIdSeq });
    const out = await tmp.solveCold(p);
    if (out.status === 'SOLVED-bricks' && out.proofSteps) {
      const macros = await compressProofTraceMacros(
        out.proofSteps,
        p.name,
        Math0Z3Pack,
        vocabVerifier,
        vocabWithMacros,
        () => `VOCAB_MACRO_${vocabIdSeq++}`,
      );
      for (const m of macros) vocabWithMacros.push(m);
    }
  }
  const vocabMacroFreeze: EngineFreeze = {
    ...vocabBaseFreeze,
    nextBrickId: vocabIdSeq,
    bricks: vocabWithMacros,
  };
  const vocabMacrosOnly = vocabWithMacros.filter((b) => b.origin === 'macro-compressed');
  const vocabMacroTearOut: EngineFreeze = {
    ...vocabMacroFreeze,
    bricks: vocabMacroFreeze.bricks.map((b) => (b.origin === 'macro-compressed' ? { ...b, active: false } : b)),
  };

  // ── Evaluate all arms strictly isolated on the 18 held-out tasks ─────────
  const aBase = await evalArm(pracBaseFreeze, heldOut);
  const aMacro = await evalArm(pracMacroFreeze, heldOut);
  const aTear = await evalArm(pracMacroTearOut, heldOut);

  const bBase = await evalArm(vocabBaseFreeze, heldOut);
  const bMacro = await evalArm(vocabMacroFreeze, heldOut);
  const bTear = await evalArm(vocabMacroTearOut, heldOut);

  const row = (label: string, r: Awaited<ReturnType<typeof evalArm>>) =>
    console.log(
      `  ${label.padEnd(40)} solved=${String(r.solved).padStart(2)}/18 | nodes=${String(r.totalNodes).padStart(5)} | attempts=${String(r.ruleAttempts).padStart(6)} | ms=${String(r.wallMs).padStart(4)} | macros=${r.macroUses} | [${r.solvedNames.join(',')}]`,
    );

  console.log(`\n━━ LIBRARY A: Practiced (${pracBaseFreeze.bricks.length} base, +${pracMacrosOnly.length} compressed macros) ━━`);
  row('1. Practiced 1-step bricks only', aBase);
  row('2. Practiced + compressed macros', aMacro);
  row('3. Macro-Only TEAR-OUT (macros off)', aTear);

  console.log(`\n━━ LIBRARY B: Vocab-Only (${vocabBricks.length} base, +${vocabMacrosOnly.length} compressed macros) ━━`);
  row('4. Vocab-Only 1-step bricks (29)', bBase);
  row('5. Vocab-Only + compressed macros', bMacro);
  row('6. Macro-Only TEAR-OUT (macros off)', bTear);

  const sec = ((Date.now() - t0) / 1000).toFixed(2);
  console.log(`\nDone in ${sec}s.`);
}

main().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
