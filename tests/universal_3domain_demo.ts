/**
 * ASECN Universal Core — 3-Domain Single-Engine Live Demonstration
 *
 * Runs the EXACT SAME domain-agnostic `UniversalECN` engine (zero domain imports
 * in `src/core/`) across ALL THREE original ECN domains:
 *   1. Classical Propositional Logic (exact truth-table verifier)
 *   2. Math0 Arithmetic (REAL Z3 solver)
 *   3. Finite Normal-Form Game Theory (exact dominance / IESDS / Nash verifier)
 *
 * In EVERY domain, proves:
 *   - Minimal foundation acquisition
 *   - Genuine cold wall (UNSOLVED beyond 2-step composition ceiling)
 *   - Isolated self-curriculum wall climb + alpha-generalization admission
 *   - Targeted single-macro tear-out & restoration (causal proof)
 *   - Held-out unseen transfer (SOLVED-reused vs UNSOLVED on tear-out)
 */

import { DomainPack } from '../src/core/domainPack';
import { UniversalECN, DomainProblem } from '../src/core/universalEngine';
import { ClassicalLogicPack } from '../src/domains/classicalPack';
import { Math0Z3Pack } from '../src/domains/math0Pack';
import { GameTheoryPack } from '../src/domains/gametheoryPack';

// The guided walk, technical trace and offline recording use the same runs.
const flags = new Set(process.argv.slice(2));
const recording = flags.has('--json');
const guided = flags.has('--guided') && !flags.has('--technical');
function trace(line: string): void {
  if (!guided && !recording) console.log(line);
}
const examples: Array<{
  domain: string; rule: string; cold: string; learned: string; removed: string; restored: string;
  withRule: number; withoutRule: number; total: number;
}> = [];

let passed = 0;
let failed = 0;

function check(cond: boolean, label: string, detail?: string): void {
  if (cond) {
    trace(`  PASS  ${label}${detail ? ` (${detail})` : ''}`);
    passed++;
  } else {
    console.error(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

function mkProb(pack: DomainPack, name: string, premises: string[], goal: string): DomainProblem {
  return { name, premises: premises.map((p) => pack.parse(p)), goal: pack.parse(goal) };
}

async function runDomainSuite(
  title: string,
  pack: DomainPack,
  foundation: Array<{ name: string; premises: string[]; goal: string }>,
  wallSpec: { name: string; premises: string[]; goal: string },
  heldOutSpecs: Array<{ name: string; premises: string[]; goal: string }>,
): Promise<void> {
  trace(`\n━━ DOMAIN: ${title} (pack="${pack.id}") ━━\n`);
  const ecn = new UniversalECN(pack, { maxClimbDepth: 2, maxBranchesPerNode: 8, maxVerifierCalls: 5000 });

  const fProbs = foundation.map((f) => mkProb(pack, f.name, f.premises, f.goal));
  const fRes = await ecn.trainFoundation(fProbs);
  trace(`  Foundation: ${fRes.admitted}/${fRes.total} rules admitted (${fRes.calls} verifier calls)`);
  check(fRes.admitted === fRes.total, `[${pack.id}] FOUNDATION: all minimal 1-step axioms verified & alpha-generalized`);

  const wall = mkProb(pack, wallSpec.name, wallSpec.premises, wallSpec.goal);
  const res = await ecn.solveWithLearning(wall);
  const sumOk = res.coldCalls + res.climbCalls + res.admissionCalls + res.reattackCalls === res.totalCalls;
  trace(
    `  Wall "${wall.name}": cold=${res.coldStatus} → final=${res.finalStatus} (admitted=${res.admittedRuleId ?? '-'}, parents=[${(res.admittedRuleParents ?? []).join(',')}], calls=${res.totalCalls})`,
  );
  check(res.coldStatus === 'UNSOLVED', `[${pack.id}] COLD-WALL: genuinely returns UNSOLVED cold`);
  check(
    res.finalStatus === 'SOLVED-self-curriculum' && !!res.admittedRuleId && (res.admittedRuleParents?.length ?? 0) > 0 && sumOk,
    `[${pack.id}] SELF-CURRICULUM: climbed wall, admitted generalized rule with exact parents & accounting`,
  );

  // Targeted tear-out & restoration
  const learnedId = res.admittedRuleId!;
  ecn.deactivateRule(learnedId);
  const torn = await ecn.solveCold(wall);
  ecn.activateRule(learnedId);
  const restored = await ecn.solveCold(wall);
  trace(`  Tear-out ${learnedId}: deactivated=${torn.status} | restored=${restored.status} (${restored.calls} calls)`);
  check(
    torn.status === 'UNSOLVED' && restored.status === 'SOLVED-reused',
    `[${pack.id}] TEAR-OUT: removing ONLY ${learnedId} restores UNSOLVED; restoring solves in 1 reuse`,
  );

  // Held-out transfer (learned vs torn-out)
  let learnedOk = 0;
  let tornOk = 0;
  for (const h of heldOutSpecs) {
    const hp = mkProb(pack, h.name, h.premises, h.goal);
    const l = await ecn.solveCold(hp);
    ecn.deactivateRule(learnedId);
    const t = await ecn.solveCold(hp);
    ecn.activateRule(learnedId);
    if (l.status === 'SOLVED-reused' || l.status === 'SOLVED-composed') learnedOk++;
    if (t.status === 'SOLVED-reused' || t.status === 'SOLVED-composed') tornOk++;
    trace(`  Held-out ${h.name}: learned=${l.status} (${l.calls} calls) | tear-out=${t.status}`);
  }
  check(
    learnedOk === heldOutSpecs.length && tornOk === 0,
    `[${pack.id}] TRANSFER: ${learnedOk}/${heldOutSpecs.length} unseen held-out solved with learned rule vs ${tornOk}/${heldOutSpecs.length} on tear-out`,
  );
  examples.push({
    domain: pack.id, rule: learnedId, cold: res.coldStatus, learned: res.finalStatus,
    removed: torn.status, restored: restored.status,
    withRule: learnedOk, withoutRule: tornOk, total: heldOutSpecs.length,
  });
  if (guided && !recording) {
    const lesson = {
      classical: [
        'Classical logic  /  Follow an implication',
        'One example teaches a single step. P leads to Q, Q to R, and R to S.',
        'Follow the three implications in one move, even with different statements.',
      ],
      math0: [
        'Arithmetic  /  Open a nested sum',
        'One example shows how to replace an equal term. Here x, y and z each hide another sum.',
        'Substitute three times in one move, even when the terms change.',
      ],
      gametheory: [
        'Game theory  /  Which response survives?',
        'We supply the facts that a dominates b, the two form a pair, and x is a best response to a.',
        'Eliminate b, keep a and follow its best response x in one move.',
      ],
    }[pack.id];
    console.log(`\n${examples.length}. ${lesson?.[0] ?? title}`);
    if (lesson) console.log(`   ${lesson[1]}`);
    console.log(`   Given ${wallSpec.premises.join(', ')}   ⊢   ${wallSpec.goal}`);
    console.log(`   Before practice  /  ${fRes.admitted} starting rules  /  ${res.coldStatus}`);
    console.log(`   Deeper search    /  ${res.finalStatus}  /  ${learnedId ?? 'no new rule'}`);
    if (lesson && learnedId) console.log(`   Saved method     /  ${lesson[2]}`);
    console.log(`   Ordinary search  /  remove rule → ${torn.status}  /  restore → ${restored.status}`);
    console.log(`   Related problems /  with rule ${learnedOk}/${heldOutSpecs.length}  /  without ${tornOk}/${heldOutSpecs.length}`);
  }
}

async function main(): Promise<void> {
  const t0 = Date.now();
  if (guided && !recording) {
    console.log('ASECN  /  Can a machine learn a method and use it again?');
    console.log('One symbolic engine, three subjects. Each starts with fresh examples and an empty library.');
    console.log('Ordinary search gets two steps. Practice allows a deeper search to find and save a rule.');
    console.log('Read ⊢ as “can we conclude”.');
  }
  trace('═══════════════════════════════════════════════════════════════════════════');
  trace('  ASECN UNIVERSAL CORE — ONE ENGINE ACROSS CLASSICAL + MATH0 (Z3) + GAMETHEORY');
  trace('═══════════════════════════════════════════════════════════════════════════');

  // ── 1. CLASSICAL PROPOSITIONAL LOGIC ─────────────────────────────────────
  await runDomainSuite(
    'Classical Propositional Logic (truth-table verifier)',
    ClassicalLogicPack,
    [
      { name: 'mp', premises: ['A', 'A -> B'], goal: 'B' },
      { name: 'mt', premises: ['~B', 'A -> B'], goal: '~A' },
      { name: 'ds', premises: ['A | B', '~A'], goal: 'B' },
    ],
    // 3-step Modus Ponens chain: P, P->Q, Q->R, R->S ⊢ S (beyond 2-step composition!)
    { name: 'mp_chain_3', premises: ['P', 'P -> Q', 'Q -> R', 'R -> S'], goal: 'S' },
    [
      { name: 'cl_ho1', premises: ['X', 'X -> Y', 'Y -> Z', 'Z -> W'], goal: 'W' },
      { name: 'cl_ho2', premises: ['(A & B)', '(A & B) -> C', 'C -> (D | E)', '(D | E) -> F'], goal: 'F' },
    ],
  );

  // ── 2. MATH0 ARITHMETIC (REAL Z3) ────────────────────────────────────────
  await runDomainSuite(
    'Math0 Arithmetic (REAL Z3 solver)',
    Math0Z3Pack,
    [
      { name: 'trans', premises: ['a = b', 'b = c'], goal: 'a = c' },
      { name: 'sub_right', premises: ['a + b = c', 'b = d'], goal: 'a + d = c' },
      { name: 'cancel_add', premises: ['a + c = b + c'], goal: 'a = b' },
    ],
    // 3-step nested substitution wall (same structure as ecn-unified-self-curriculum!)
    { name: 'math_wall_4', premises: ['a + x = t', 'x = b + y', 'y = c + z', 'z = d + e'], goal: 't = a + (b + (c + (d + e)))' },
    [
      { name: 'm_ho1', premises: ['p + u = q', 'u = r + v', 'v = s + w', 'w = j + k'], goal: 'q = p + (r + (s + (j + k)))' },
      { name: 'm_ho2', premises: ['x + y = z + 3', 'y = p + q', 'q = r + s', 's = u + 7'], goal: 'z + 3 = x + (p + (r + (u + 7)))' },
    ],
  );

  // ── 3. FINITE NORMAL-FORM GAME THEORY ────────────────────────────────────
  await runDomainSuite(
    'Finite Normal-Form Game Theory (IESDS / dominance / Nash verifier)',
    GameTheoryPack,
    [
      { name: 'dom_elim', premises: ['dom(a, b)'], goal: 'elim(b)' },
      { name: 'pair_surv', premises: ['pair(a, b)', 'elim(b)'], goal: 'surv(a)' },
      { name: 'br_surv', premises: ['surv(a)', 'br(x, a)'], goal: 'surv(x)' },
    ],
    // 3-step IESDS survivor chain: dom(a,b), pair(a,b), br(x,a) ⊢ surv(x) (3 sequential moves!)
    { name: 'iesds_chain_3', premises: ['dom(a, b)', 'pair(a, b)', 'br(x, a)'], goal: 'surv(x)' },
    [
      { name: 'gt_ho1', premises: ['dom(top, bot)', 'pair(top, bot)', 'br(left, top)'], goal: 'surv(left)' },
      { name: 'gt_ho2', premises: ['dom(coop, def)', 'pair(coop, def)', 'br(match, coop)'], goal: 'surv(match)' },
    ],
  );

  // ── 3b. CONCRETE PAYOFF-MATRIX EVALUATION & INDEPENDENT EQUILIBRIUM CHECKS ─
  trace('\n━━ DOMAIN 3b: Game Theory — Independent Payoff-Matrix Evaluator ━━\n');
  const pd = ['pay(C, C, 3, 3)', 'pay(C, D, 0, 5)', 'pay(D, C, 5, 0)', 'pay(D, D, 1, 1)'].map(GameTheoryPack.parse);
  const pdDom = await GameTheoryPack.verify(pd, GameTheoryPack.parse('dom(D, C)'));
  const pdNash = await GameTheoryPack.verify(pd, GameTheoryPack.parse('nash(D, D)'));
  const pdIesds = await GameTheoryPack.verify(pd, GameTheoryPack.parse('iesds_eq(D, D)'));
  const pdBadNash = await GameTheoryPack.verify(pd, GameTheoryPack.parse('nash(C, C)'));
  trace(`  Prisoner's Dilemma: dom(D,C)=${pdDom.label}, nash(D,D)=${pdNash.label}, iesds_eq(D,D)=${pdIesds.label}, nash(C,C)=${pdBadNash.label} (${JSON.stringify(pdBadNash.countermodel)})`);
  check(
    pdDom.ok && pdNash.ok && pdIesds.ok && !pdBadNash.ok && pdDom.decider === 'gametheory-matrix',
    '[gametheory-matrix] PRISONERS-DILEMMA: verifies dom/nash/iesds_eq and refutes nash(C,C) with deviation witness',
  );

  const mp = ['pay(H, H, 1, -1)', 'pay(H, T, -1, 1)', 'pay(T, H, -1, 1)', 'pay(T, T, 1, -1)'].map(GameTheoryPack.parse);
  const mpNoPure = await GameTheoryPack.verify(mp, GameTheoryPack.parse('no_pure_nash()'));
  const mpBadNash = await GameTheoryPack.verify(mp, GameTheoryPack.parse('nash(H, H)'));
  trace(`  Matching Pennies:   no_pure_nash()=${mpNoPure.label}, nash(H,H)=${mpBadNash.label} (${JSON.stringify(mpBadNash.countermodel)})`);
  check(
    mpNoPure.ok && !mpBadNash.ok && mpNoPure.decider === 'gametheory-matrix',
    '[gametheory-matrix] MATCHING-PENNIES: verifies no_pure_nash() and refutes nash(H,H) with deviation witness',
  );

  const asym = ['pay(T, L, 4, 3)', 'pay(T, R, 2, 1)', 'pay(B, L, 1, 0)', 'pay(B, R, 0, 5)'].map(GameTheoryPack.parse);
  const asymColDom = await GameTheoryPack.verify(asym, GameTheoryPack.parse('dom_col(L, R)'));
  const asymIesds = await GameTheoryPack.verify(asym, GameTheoryPack.parse('iesds_eq(T, L)'));
  const asymNash = await GameTheoryPack.verify(asym, GameTheoryPack.parse('nash(T, L)'));
  trace(`  Asymmetric IESDS:   dom_col(L,R)=${asymColDom.label}, iesds_eq(T,L)=${asymIesds.label}, nash(T,L)=${asymNash.label}`);
  check(
    !asymColDom.ok && asymIesds.ok && asymNash.ok && asymIesds.decider === 'gametheory-matrix',
    '[gametheory-matrix] ASYMMETRIC-IESDS: rejects non-global dom_col(L,R) while computing unique IESDS eq (T,L)',
  );

  // Shared-name asymmetric game: row C survives (dominates D), col C is eliminated (dominated by D)
  const sharedName = ['pay(C, C, 4, 1)', 'pay(C, D, 4, 3)', 'pay(D, C, 1, 1)', 'pay(D, D, 1, 3)'].map(GameTheoryPack.parse);
  const snElimRowC = await GameTheoryPack.verify(sharedName, GameTheoryPack.parse('elim_row(C)'));
  const snElimColC = await GameTheoryPack.verify(sharedName, GameTheoryPack.parse('elim_col(C)'));
  const snSurvRowC = await GameTheoryPack.verify(sharedName, GameTheoryPack.parse('surv_row(C)'));
  const snSurvColC = await GameTheoryPack.verify(sharedName, GameTheoryPack.parse('surv_col(C)'));
  const snUnscopedElimC = await GameTheoryPack.verify(sharedName, GameTheoryPack.parse('elim(C)'));
  const snUnscopedSurvC = await GameTheoryPack.verify(sharedName, GameTheoryPack.parse('surv(C)'));
  trace(
    `  Shared-name asym:   elim_row(C)=${snElimRowC.label}, elim_col(C)=${snElimColC.label}, surv_row(C)=${snSurvRowC.label}, surv_col(C)=${snSurvColC.label}`,
  );
  check(
    !snElimRowC.ok && snElimColC.ok && snSurvRowC.ok && !snSurvColC.ok && !snUnscopedElimC.ok && !snUnscopedSurvC.ok,
    '[gametheory-matrix] SHARED-ACTION-NAMES: cleanly separates row vs col actions sharing name C',
  );

  // Incomplete payoff table must NOT silently fall back to symbolic reasoning
  const incompletePay = ['pay(C, C, 3, 3)', 'pay(C, D, 0, 5)', 'pay(D, C, 5, 0)', 'dom(D, C)'].map(GameTheoryPack.parse);
  const incompleteRes = await GameTheoryPack.verify(incompletePay, GameTheoryPack.parse('elim(C)'));
  trace(`  Incomplete matrix:  elim(C)=${incompleteRes.label} decider=${incompleteRes.decider} (${JSON.stringify(incompleteRes.countermodel)})`);
  check(
    !incompleteRes.ok && incompleteRes.decider === 'gametheory-matrix',
    '[gametheory-matrix] INCOMPLETE-TABLE-REJECT: rejects incomplete payoff table without silent symbolic fallback',
  );

  // ── 4. NATURALLY ACQUIRED CONTRADICTION-DRIVEN GUARD LEARNING (ZERO SEEDING!) ─
  // Starts from an empty engine (NO importFreeze seeding). Rules are naturally
  // acquired through `trainStructuralRule` (birth + 3 alpha-renamed copies verified
  // by the real verifier), then naturally misfire on unseen shapes, get refuted by
  // real countermodels, synthesize ScopeGuards, refine cumulatively, and persist!
  trace('\n━━ DOMAIN 4: Naturally Acquired Contradiction-Driven Guard Learning (Zero Seeding, Real Verifiers) ━━\n');

  // 4a. Classical Logic: naturally acquire structural projection from valid `A -> B, A ⊢ B`
  const cfCl = new UniversalECN(ClassicalLogicPack, { contradictionRecurrence: 2, maxVerifierCalls: 500 });
  const clBirth = await cfCl.trainStructuralRule(mkProb(ClassicalLogicPack, 'nat_mp', ['A -> B', 'A'], 'B'));
  check(
    clBirth.admitted && clBirth.rule?.origin === 'structural-birth',
    '[contradiction-classical] NATURAL-BIRTH: acquires structural projection from valid (A -> B, A ⊢ B) with zero freeze seeding',
  );

  // Refutation 1
  const clRef1 = await cfCl.observeContradictionFeedback(mkProb(ClassicalLogicPack, 'cl_cf1', ['P -> Q', 'R'], 'Q'));
  // Interleaved ordinary rule acquisition (must NOT erase Refutation 1!)
  await cfCl.trainFoundation([{ name: 'ds', premises: [ClassicalLogicPack.parse('X | Y'), ClassicalLogicPack.parse('~X')], goal: ClassicalLogicPack.parse('Y') }]);
  // Refutation 2 → must hit recurrence=2 and synthesize identity ScopeGuard (`input0.args[0] === input1`)
  const clRef2 = await cfCl.observeContradictionFeedback(mkProb(ClassicalLogicPack, 'cl_cf2', ['U -> V', 'W'], 'V'));
  // Subsequent misfire Task 3 → must be scopeExcluded at 0 verifier calls (refuted === 0)
  const clRef3 = await cfCl.observeContradictionFeedback(mkProb(ClassicalLogicPack, 'cl_cf3', ['M -> N', 'K'], 'N'));
  // Subsequent valid Task 4 → must still succeed!
  const clValid = await cfCl.observeContradictionFeedback(mkProb(ClassicalLogicPack, 'cl_valid', ['M -> N', 'M'], 'N'));

  trace(`  Classical Natural Birth: admitted=${clBirth.admitted} id=${clBirth.rule?.id} calls=${clBirth.verifierCalls}`);
  trace(`  Classical CF1: refuted=${clRef1.refuted} guards=[${clRef1.guardsAdmitted.join(',')}]`);
  trace(`  Classical CF2 (post-interleaved learning): refuted=${clRef2.refuted} guards=[${clRef2.guardsAdmitted.join(',')}] deact=[${clRef2.deactivated.join(',')}]`);
  trace(`  Classical CF3 (subsequent misfire): scopeExcluded=${clRef3.scopeExcluded} refuted=${clRef3.refuted} calls=${clRef3.verifierCalls}`);
  trace(`  Classical Valid: succeeded=${clValid.succeeded} refuted=${clValid.refuted}`);

  check(
    clRef1.refuted >= 1 && clRef1.guardsAdmitted.length === 0,
    '[contradiction-classical] CF1: records truth-table refutation before recurrence threshold',
  );
  check(
    clRef2.refuted >= 1 && clRef2.guardsAdmitted.length >= 1 && clRef2.deactivated.includes('CLASSICAL_R1'),
    '[contradiction-classical] CF2-INTERLEAVED: survives intervening rule learning, synthesizes identity ScopeGuard, deactivates unguarded parent',
  );
  check(
    clRef3.scopeExcluded >= 1 && clRef3.refuted === 0 && clValid.succeeded >= 1,
    '[contradiction-classical] CF3-CHANGED-BEHAVIOR: subsequent misfire excluded at 0 verifier calls while valid shape still succeeds',
  );

  // 4b. Verify learned ScopeGuard + structuralProgram survive exportFreeze → importFreeze in a fresh engine!
  const cfClReload = new UniversalECN(ClassicalLogicPack, { contradictionRecurrence: 2, maxVerifierCalls: 500 });
  cfClReload.importFreeze(cfCl.exportFreeze());
  const clReloadMis = await cfClReload.observeContradictionFeedback(mkProb(ClassicalLogicPack, 'cl_reload_mis', ['G -> H', 'J'], 'H'));
  const clReloadOk = await cfClReload.observeContradictionFeedback(mkProb(ClassicalLogicPack, 'cl_reload_ok', ['G -> H', 'G'], 'H'));
  trace(`  Classical Reload: misfire scopeExcl=${clReloadMis.scopeExcluded} refuted=${clReloadMis.refuted} | valid succeeded=${clReloadOk.succeeded}`);
  check(
    clReloadMis.scopeExcluded >= 1 && clReloadMis.refuted === 0 && clReloadOk.succeeded >= 1,
    '[contradiction-classical] PERSISTENCE: naturally guarded structural rule survives exportFreeze → importFreeze',
  );

  // 4c. Math0 (REAL Z3): naturally acquire structural projection from valid `a + c = b + c ⊢ a = b`
  //     and refine it across two
  //     distinct real-Z3 failure modes: (1) `*` operator (`c=0`), and (2) mismatched `+` operands (`c!=d`)!
  const cfMath = new UniversalECN(Math0Z3Pack, { contradictionRecurrence: 2, maxVerifierCalls: 500 });
  const mBirth = await cfMath.trainStructuralRule(mkProb(Math0Z3Pack, 'nat_add_cancel', ['a + c = b + c'], 'a = b'));
  check(
    mBirth.admitted && mBirth.rule?.origin === 'structural-birth',
    '[contradiction-math0-z3] NATURAL-BIRTH: acquires structural projection from valid (a + c = b + c ⊢ a = b) via real Z3 with zero freeze seeding',
  );

  const mRef1 = await cfMath.observeContradictionFeedback(mkProb(Math0Z3Pack, 'm_cf1', ['x * z = y * z'], 'x = y'));
  const mRef2 = await cfMath.observeContradictionFeedback(mkProb(Math0Z3Pack, 'm_cf2', ['p * r = q * r'], 'p = q'));
  const mRef3 = await cfMath.observeContradictionFeedback(mkProb(Math0Z3Pack, 'm_cf3', ['m * k = n * k'], 'm = n'));
  const mValid = await cfMath.observeContradictionFeedback(mkProb(Math0Z3Pack, 'm_valid', ['m + k = n + k'], 'm = n'));
  trace(`  Math0 Z3 Natural Birth: admitted=${mBirth.admitted} id=${mBirth.rule?.id} calls=${mBirth.verifierCalls}`);
  trace(`  Math0 Z3 Round 1 (mul): CF1 ref=${mRef1.refuted} | CF2 guards=[${mRef2.guardsAdmitted.join(',')}] | CF3 scopeExcl=${mRef3.scopeExcluded} ref=${mRef3.refuted} Z3=${mRef3.verifierCalls} | Valid succ=${mValid.succeeded}`);
  check(
    mRef1.refuted >= 1 && mRef2.guardsAdmitted.length >= 1 && mRef3.scopeExcluded >= 1 && mRef3.refuted === 0 && mValid.succeeded >= 1,
    '[contradiction-math0-z3] Z3-GUARD-R1: real Z3 countermodels (c=0) synthesize op(+) ScopeGuard, block unseen mul misfire at 0 Z3 calls, preserve add',
  );

  // Round 2 cumulative refinement: mismatched `+` operands (`a + c = b + d ⊢ a = b`)
  const m2Ref1 = await cfMath.observeContradictionFeedback(mkProb(Math0Z3Pack, 'm2_cf1', ['x + z = y + w'], 'x = y'));
  const m2Ref2 = await cfMath.observeContradictionFeedback(mkProb(Math0Z3Pack, 'm2_cf2', ['p + r = q + s'], 'p = q'));
  const m2Ref3 = await cfMath.observeContradictionFeedback(mkProb(Math0Z3Pack, 'm2_cf3', ['m + k = n + j'], 'm = n'));
  const m2MulStillBlocked = await cfMath.observeContradictionFeedback(mkProb(Math0Z3Pack, 'm2_mul', ['u * v = w * v'], 'u = w'));
  const m2Valid = await cfMath.observeContradictionFeedback(mkProb(Math0Z3Pack, 'm2_valid', ['u + v = w + v'], 'u = w'));
  trace(
    `  Math0 Z3 Round 2 (mismatch +): CF2 guards=[${m2Ref2.guardsAdmitted.join(',')}] | mismatchExcl=${m2Ref3.scopeExcluded} (Z3=${m2Ref3.verifierCalls}) | mulExcl=${m2MulStillBlocked.scopeExcluded} (Z3=${m2MulStillBlocked.verifierCalls}) | valid=${m2Valid.succeeded}`,
  );
  check(
    m2Ref1.refuted >= 1 &&
      m2Ref2.guardsAdmitted.length >= 1 &&
      m2Ref3.scopeExcluded >= 1 &&
      m2Ref3.refuted === 0 &&
      m2MulStillBlocked.scopeExcluded >= 1 &&
      m2MulStillBlocked.refuted === 0 &&
      m2Valid.succeeded >= 1,
    '[contradiction-math0-z3] Z3-GUARD-R2-CUMULATIVE: refines guard to block both mul and mismatched-add at 0 Z3 calls while preserving valid add cancellation',
  );

  // 4d. Automatic coupling inside ordinary `solveWithLearning` (NO manual observeContradictionFeedback calls!)
  const autoEcn = new UniversalECN(Math0Z3Pack, {
    contradictionRecurrence: 2,
    enableAutoContradictionGuards: true,
    maxVerifierCalls: 500,
  });
  await autoEcn.trainStructuralRule(mkProb(Math0Z3Pack, 'auto_birth_add', ['a + c = b + c'], 'a = b'));
  const auto1 = await autoEcn.solveWithLearning(mkProb(Math0Z3Pack, 'auto_m1', ['x * z = y * z'], 'x = y'));
  const auto2 = await autoEcn.solveWithLearning(mkProb(Math0Z3Pack, 'auto_m2', ['p * r = q * r'], 'p = q'));
  const auto3 = await autoEcn.solveWithLearning(mkProb(Math0Z3Pack, 'auto_m3', ['m * k = n * k'], 'm = n'));
  const autoValid = await autoEcn.solveWithLearning(mkProb(Math0Z3Pack, 'auto_ok', ['m + k = n + k'], 'm = n'));
  const autoSumOk =
    auto2.coldCalls + auto2.climbCalls + auto2.admissionCalls + auto2.reattackCalls === auto2.totalCalls;
  trace(
    `  Auto solveWithLearning guard: m1.ref=${auto1.contradictionReport?.refuted} | m2.guards=[${auto2.contradictionReport?.guardsAdmitted.join(',')}] | m3.scopeExcl=${auto3.contradictionReport?.scopeExcluded} (Z3=${auto3.totalCalls}) | valid=${autoValid.finalStatus}`,
  );
  check(
    (auto1.contradictionReport?.refuted ?? 0) >= 1 &&
      (auto2.contradictionReport?.guardsAdmitted.length ?? 0) >= 1 &&
      (auto3.contradictionReport?.scopeExcluded ?? 0) >= 1 &&
      auto3.totalCalls === 0 &&
      autoValid.finalStatus === 'SOLVED-reused' &&
      autoSumOk,
    '[contradiction-auto-loop] SOLVE-WITH-LEARNING: automatically synthesizes ScopeGuard inside ordinary solveWithLearning and blocks unseen misfire at 0 Z3 calls',
  );

  const sec = ((Date.now() - t0) / 1000).toFixed(2);
  trace('\n═══════════════════════════════════════════════════════════════════════════');
  trace(`  UNIVERSAL 3-DOMAIN DEMO COMPLETE: ${passed} passed, ${failed} failed (${sec}s)`);
  trace('═══════════════════════════════════════════════════════════════════════════');
  if (recording) {
    console.log(JSON.stringify({ examples, passed, failed }));
  } else if (guided) {
    console.log(`\n4. Prisoner’s Dilemma  /  A separate check of the payoffs`);
    console.log('   The matrix checker tests Nash equilibrium directly. It uses the numbers in the payoff table.');
    console.log(`   Both defect → ${pdNash.label}. Both cooperate → ${pdBadNash.label}.`);
    console.log(`   A player facing cooperation can switch from 3 to 5. Witness  ${JSON.stringify(pdBadNash.countermodel)}`);
    console.log('\n5. Learn where a rule fails');
    console.log('   A common addend cancels. A common factor might be zero.');
    console.log(`   After repeated counterexamples, the next invalid attempt used ${auto3.totalCalls} verifier calls.`);
    console.log(`   Valid addition still works → ${autoValid.finalStatus}.`);
    console.log(`\n${passed} checks passed, ${failed} failed. Run npm run showcase:technical for the trace.`);
  }
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
