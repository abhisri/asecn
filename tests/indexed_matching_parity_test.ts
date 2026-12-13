/**
 * Differential parity and cost-measurement checks for opt-in predicate-indexed
 * tuple matching (`enableIndexedMatching`) in `UniversalECN`.
 *
 * Verifies:
 *   1. Exact candidate order, deduplication winner, tuple provenance, symmetric
 *      matching, match cap, wildcard fallback, ScopeGuard filtering,
 *      structuralProgram fallback, const matching, and unary subterm
 *      rewriting parity between `indexed: false` and `indexed: true`.
 *   2. End-to-end `UniversalECN` parity on `SpatialGeoPack` across `solveCold`,
 *      `solveWithBoundedClimb`, `solveWithLearning`, `VERIFIER-UNKNOWN`, and
 *      `BUDGET-BLOCKED`, with `enableIndexedMatching` defaulting to `false`.
 *   3. Measured rule-attempt reduction, `indexBuildOps`, identical pack calls,
 *      and wall time on a declared synthetic distractor fixture.
 */

import * as assert from 'assert';
import {
  App,
  K,
  V,
  Term,
  termKey,
} from '../src/core/term';
import {
  DomainPack,
  VerificationOutcome,
} from '../src/core/domainPack';
import {
  LearnedRule,
  RuleApplicationStats,
  UniversalECN,
  applyActiveRulesPass,
} from '../src/core/universalEngine';
import { createSpatialGeoPack, parseSpatialGeo } from '../src/domains/spatialGeoPack';
import { hydrateSpatialFoundation } from '../src/domains/spatialFoundation';
import { extractStructuralProgram } from '../src/core/scopeGuards';

interface CheckResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: CheckResult[] = [];

function check(id: string, name: string, fn: () => string): void {
  try {
    const detail = fn();
    results.push({ id, name, passed: true, detail });
    console.log(`  [PASS] ${id}: ${name} — ${detail}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, detail: msg });
    console.error(`  [FAIL] ${id}: ${name} — ${msg}`);
  }
}

async function checkAsync(id: string, name: string, fn: () => Promise<string>): Promise<void> {
  try {
    const detail = await fn();
    results.push({ id, name, passed: true, detail });
    console.log(`  [PASS] ${id}: ${name} — ${detail}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, detail: msg });
    console.error(`  [FAIL] ${id}: ${name} — ${msg}`);
  }
}

function A(op: string, ...args: Term[]): Term {
  return App(op, args);
}

function makeRule(
  id: string,
  premises: Term[],
  conclusion: Term,
  extras: Partial<LearnedRule> = {},
): LearnedRule {
  return {
    id,
    premises,
    conclusion,
    arity: premises.length,
    active: true,
    origin: 'foundation',
    parents: [],
    birthName: id,
    birthPremises: premises,
    birthGoal: conclusion,
    ...extras,
  };
}

function assertPassParity(
  label: string,
  premises: Term[],
  rules: LearnedRule[],
  symmetricOps: ReadonlySet<string>,
  rewriteRelationOps: ReadonlySet<string>,
): { refStats: RuleApplicationStats; idxStats: RuleApplicationStats; count: number } {
  const refStats: RuleApplicationStats = { ruleAttempts: 0, indexBuildOps: 0 };
  const idxStats: RuleApplicationStats = { ruleAttempts: 0, indexBuildOps: 0 };

  const refOut = applyActiveRulesPass(premises, rules, symmetricOps, rewriteRelationOps, {
    indexed: false,
    stats: refStats,
  });
  const idxOut = applyActiveRulesPass(premises, rules, symmetricOps, rewriteRelationOps, {
    indexed: true,
    stats: idxStats,
  });

  assert.strictEqual(
    JSON.stringify(idxOut),
    JSON.stringify(refOut),
    `[${label}] indexed output differed from reference output`,
  );
  assert.strictEqual(refStats.indexBuildOps, 0, `[${label}] reference mode must have 0 indexBuildOps`);
  assert.strictEqual(
    idxStats.indexBuildOps,
    premises.length,
    `[${label}] indexed mode should record 1 indexBuildOp per premise`,
  );
  return { refStats, idxStats, count: refOut.length };
}

async function main(): Promise<void> {
  console.log('\n=== Indexed Matching Differential Parity & Measurement Checks ===\n');

  const symOps = new Set<string>(['disjoint_xy', 'touch_x', 'eq']);
  const rewriteOps = new Set<string>(['eq']);

  // P1: Repeated predicates + symmetric ops + arity 1..4
  check('P1', 'Repeated predicates, symmetry, and arity 1..4 exact order & provenance', () => {
    const premises: Term[] = [
      A('left_of', K('a'), K('b')),
      A('left_of', K('b'), K('c')),
      A('above', K('a'), K('d')),
      A('disjoint_xy', K('c'), K('e')),
      A('covers_xy', K('f'), K('a')),
      A('left_of', K('c'), K('g')),
      A('touch_x', K('g'), K('h')),
    ];
    const rules: LearnedRule[] = [
      makeRule('r_trans', [A('left_of', V('x'), V('y')), A('left_of', V('y'), V('z'))], A('left_of', V('x'), V('z'))),
      makeRule(
        'r_3chain',
        [A('left_of', V('x'), V('y')), A('left_of', V('y'), V('z')), A('left_of', V('z'), V('w'))],
        A('left_of', V('x'), V('w')),
      ),
      makeRule(
        'r_sym_disj',
        [A('disjoint_xy', V('x'), V('y')), A('covers_xy', V('x'), V('z'))],
        A('disjoint_xy', V('z'), V('y')),
      ),
      makeRule(
        'r_sym_touch',
        [A('touch_x', V('x'), V('y'))],
        A('disjoint_xy', V('x'), V('y')),
      ),
      makeRule(
        'r_4step',
        [
          A('covers_xy', V('o'), V('i')),
          A('left_of', V('o'), V('b')),
          A('left_of', V('b'), V('c')),
          A('left_of', V('c'), V('g')),
        ],
        A('left_of', V('i'), V('g')),
      ),
    ];
    const { refStats, idxStats, count } = assertPassParity('P1', premises, rules, symOps, rewriteOps);
    assert.ok(count > 0, 'Expected non-empty derivations');
    assert.ok(idxStats.ruleAttempts < refStats.ruleAttempts, 'Expected fewer attempts with index');
    return `derived=${count}, refAttempts=${refStats.ruleAttempts}, idxAttempts=${idxStats.ruleAttempts}, indexBuildOps=${idxStats.indexBuildOps}`;
  });

  // P2: Wildcard variable premise slots (`kind === 'var'`) + const slots + arity 0 fallback
  check('P2', 'Wildcard var slots, const slots, and arity-0 fallback parity', () => {
    const premises: Term[] = [
      A('fact', K('p')),
      A('implies', A('fact', K('p')), A('fact', K('q'))),
      K('alpha'),
      K('beta'),
      A('tag', K('ok')),
    ];
    const rules: LearnedRule[] = [
      makeRule('r_mp', [V('P'), A('implies', V('P'), V('Q'))], V('Q')),
      makeRule('r_const_a', [K('alpha'), A('tag', V('x'))], A('alpha_fired', V('x'))),
      makeRule('r_const_b', [K('beta'), A('tag', V('x'))], A('beta_fired', V('x'))),
      makeRule('r_zero', [], A('always', K('true'))),
    ];
    const { refStats, idxStats, count } = assertPassParity('P2', premises, rules, symOps, rewriteOps);
    assert.strictEqual(count, 4, 'Expected exactly 4 distinct derivations');
    return `derived=${count}, refAttempts=${refStats.ruleAttempts}, idxAttempts=${idxStats.ruleAttempts}`;
  });

  // P3: ScopeGuard filtering + structuralProgram fallback outside birth operator
  check('P3', 'ScopeGuard and structuralProgram fallback preserve exact parity', () => {
    const birthPremises: Term[] = [A('left_of', K('x'), K('y'))];
    const birthGoal: Term = A('disjoint_xy', K('x'), K('y'));
    const prog = extractStructuralProgram(birthPremises, birthGoal);
    assert.ok(prog !== null, 'Expected valid structural program');

    const premises: Term[] = [
      A('above', K('a'), K('b')),
      A('left_of', K('c'), K('d')),
      A('covers_xy', K('e'), K('f')),
    ];
    const rules: LearnedRule[] = [
      // Structural program with birth op `left_of` must still run on `above` and `covers_xy`
      makeRule('r_struct', birthPremises, birthGoal, {
        origin: 'structural-birth',
        structuralProgram: prog!,
      }),
      // Guarded rule: only fires when premise 0 has op === 'left_of'
      makeRule('r_guarded', [V('p')], A('guarded_ok', V('p')), {
        guard: {
          terms: [{ kind: 'op', at: { input: 0, path: [] }, op: 'left_of' }],
        },
      }),
    ];
    const { refStats, idxStats, count } = assertPassParity('P3', premises, rules, symOps, rewriteOps);
    assert.strictEqual(count, 4, 'Expected 3 structural derivations + 1 guarded derivation');
    return `derived=${count}, refAttempts=${refStats.ruleAttempts}, idxAttempts=${idxStats.ruleAttempts}`;
  });

  // P4: Unary rewriteSubterms + no-match rules + arity mismatch / empty bucket
  check('P4', 'Unary subterm rewrites and empty-bucket/no-match rules preserve exact parity', () => {
    const premises: Term[] = [
      A('eq', A('add', K('a'), K('0')), K('a')),
      A('eq', A('mul', A('add', K('a'), K('0')), K('b')), K('z')),
      A('left_of', K('a'), K('b')),
    ];
    const rules: LearnedRule[] = [
      makeRule('r_add0', [A('eq', A('add', V('x'), K('0')), V('x'))], A('eq', V('x'), A('add', V('x'), K('0')))),
      makeRule('r_missing', [A('in_front', V('x'), V('y')), A('left_of', V('y'), V('z'))], A('never', V('x'))),
      makeRule(
        'r_too_big',
        [
          A('left_of', V('a'), V('b')),
          A('left_of', V('b'), V('c')),
          A('left_of', V('c'), V('d')),
          A('left_of', V('d'), V('e')),
        ],
        A('never2', V('a')),
      ),
    ];
    const { refStats, idxStats, count } = assertPassParity('P4', premises, rules, symOps, rewriteOps);
    assert.ok(count >= 1, 'Expected at least 1 derivation from unary rewrite / match');
    return `derived=${count}, refAttempts=${refStats.ruleAttempts}, idxAttempts=${idxStats.ruleAttempts}`;
  });

  // P5: Deduplication winner order when two rules derive the same term from different tuples
  check('P5', 'Deduplication winner ruleId and tuple provenance match reference exactly', () => {
    const premises: Term[] = [
      A('above', K('a'), K('b')),
      A('left_of', K('a'), K('b')),
      A('touch_x', K('a'), K('b')),
    ];
    const rules: LearnedRule[] = [
      makeRule('r_first', [A('left_of', V('x'), V('y'))], A('disjoint_xy', V('x'), V('y'))),
      makeRule('r_second', [A('above', V('x'), V('y'))], A('disjoint_xy', V('x'), V('y'))),
      makeRule('r_third', [A('touch_x', V('x'), V('y'))], A('disjoint_xy', V('x'), V('y'))),
    ];
    const { count } = assertPassParity('P5', premises, rules, symOps, rewriteOps);
    // r_first wins disjoint_xy(a,b) at tuple [1]; r_third adds symmetric disjoint_xy(b,a) via touch_x at tuple [2]
    assert.strictEqual(count, 2);
    const out = applyActiveRulesPass(premises, rules, symOps, rewriteOps, { indexed: true });
    assert.strictEqual(out[0].ruleId, 'r_first');
    assert.deepStrictEqual(out[0].tuple, [1]);
    assert.strictEqual(out[1].ruleId, 'r_third');
    assert.deepStrictEqual(out[1].tuple, [2]);
    return `winners=[${out[0].ruleId}@${out[0].tuple}, ${out[1].ruleId}@${out[1].tuple}]`;
  });

  // P6: End-to-end UniversalECN parity on SpatialGeoPack (default=false, solveWithBoundedClimb, solveWithLearning)
  await checkAsync('P6', 'End-to-end UniversalECN parity on SpatialGeoPack (default off + enabled parity)', async () => {
    const pack = createSpatialGeoPack();
    const foundations = hydrateSpatialFoundation();

    const defaultEng = new UniversalECN(pack, { maxVerifierCalls: 500 });
    assert.strictEqual(defaultEng.config.enableIndexedMatching, false, 'enableIndexedMatching must default to false');

    const engRef = new UniversalECN(pack, {
      maxVerifierCalls: 500,
      maxClimbDepth: 3,
      maxBranchesPerNode: 20,
      enableSchematicProposer: false,
      enableIndexedMatching: false,
    });
    const engIdx = new UniversalECN(pack, {
      maxVerifierCalls: 500,
      maxClimbDepth: 3,
      maxBranchesPerNode: 20,
      enableSchematicProposer: false,
      enableIndexedMatching: true,
    });

    await engRef.trainFoundation(foundations);
    await engIdx.trainFoundation(foundations);

    const problem = {
      name: 'spatial_chain_3',
      premises: [
        parseSpatialGeo('covers_xy(outer, inner)'),
        parseSpatialGeo('left_of(outer, mid)'),
        parseSpatialGeo('left_of(mid, far)'),
      ],
      goal: parseSpatialGeo('disjoint_xy(inner, far)'),
    };

    const climbRef = await engRef.solveWithBoundedClimb(problem, { maxClimbDepth: 3, maxBranchesPerNode: 20 });
    const climbIdx = await engIdx.solveWithBoundedClimb(problem, { maxClimbDepth: 3, maxBranchesPerNode: 20 });
    assert.strictEqual(climbIdx.finalStatus, climbRef.finalStatus);
    assert.strictEqual(climbIdx.finalStatus, 'SOLVED-climbed');
    assert.deepStrictEqual(climbIdx.reusedRuleIds, climbRef.reusedRuleIds);
    assert.strictEqual(climbIdx.totalCalls, climbRef.totalCalls);
    assert.strictEqual(climbIdx.climbNodes, climbRef.climbNodes);
    assert.strictEqual(climbIdx.maxDepthReached, climbRef.maxDepthReached);
    assert.strictEqual(climbRef.indexBuildOps, 0);
    assert.ok((climbIdx.indexBuildOps ?? 0) > 0, 'Expected positive indexBuildOps when enabled');
    assert.ok(climbIdx.ruleAttempts < climbRef.ruleAttempts, 'Expected fewer ruleAttempts in indexed climb');

    // Observe actual solveCold indexBuildOps during acquisition to prove exact 1x summing
    let observedLearnIndexOps = 0;
    const origSolveCold = engIdx.solveCold.bind(engIdx);
    engIdx.solveCold = async (...args) => {
      const r = await origSolveCold(...args);
      observedLearnIndexOps += r.indexBuildOps;
      return r;
    };

    const learnRef = await engRef.solveWithLearning(problem);
    const learnIdx = await engIdx.solveWithLearning(problem);
    assert.strictEqual(learnIdx.finalStatus, learnRef.finalStatus);
    assert.strictEqual(learnIdx.finalStatus, 'SOLVED-self-curriculum');
    assert.strictEqual(learnIdx.totalCalls, learnRef.totalCalls);
    assert.strictEqual(learnIdx.admittedRuleId, learnRef.admittedRuleId);
    assert.deepStrictEqual(learnIdx.admittedRuleParents, learnRef.admittedRuleParents);
    assert.strictEqual(learnRef.indexBuildOps, 0, 'Disabled learning must report 0 indexBuildOps');
    assert.ok(learnIdx.indexBuildOps > 0, 'Enabled learning must report positive indexBuildOps');
    assert.strictEqual(
      learnIdx.indexBuildOps,
      observedLearnIndexOps,
      'SolveReport.indexBuildOps must equal the exact sum of actual cold/climb/reattack solveCold indexBuildOps',
    );
    assert.strictEqual(JSON.stringify(engIdx.exportFreeze()), JSON.stringify(engRef.exportFreeze()));

    return `climb=${climbIdx.finalStatus}, calls=${climbIdx.totalCalls}, refAttempts=${climbRef.ruleAttempts}, idxAttempts=${climbIdx.ruleAttempts}, climbIndexOps=${climbIdx.indexBuildOps}, learnIndexOps=${learnIdx.indexBuildOps}, freezeEqual=true`;
  });

  // P7: Terminal preservation parity (`VERIFIER-UNKNOWN` and `BUDGET-BLOCKED`)
  await checkAsync('P7', 'VERIFIER-UNKNOWN and BUDGET-BLOCKED terminal preservation parity', async () => {
    const unknownPack: DomainPack = {
      id: 'stub-unknown',
      symmetricOps: [],
      rewriteRelationOps: [],
      parse: (s: string) => parseSpatialGeo(s),
      print: (t: Term) => termKey(t),
      verify: async (): Promise<VerificationOutcome> => ({
        ok: false,
        label: 'UNKNOWN-verifier',
        decider: 'stub-unknown',
        detail: 'injected unknown',
      }),
      alphaGeneralize: async () => ({ ok: false, undecided: true }),
    };

    const problem = {
      name: 'term_check',
      premises: [parseSpatialGeo('left_of(a, b)'), parseSpatialGeo('left_of(b, c)')],
      goal: parseSpatialGeo('left_of(a, c)'),
    };

    const seedFreeze = {
      version: 'ECN-UNIVERSAL-FREEZE-1' as const,
      domainId: 'stub-unknown',
      nextId: 2,
      nextBrickId: 1,
      rules: [
        makeRule(
          'R1',
          [A('left_of', V('x'), V('y')), A('left_of', V('y'), V('z'))],
          A('left_of', V('x'), V('z')),
        ),
      ],
      bricks: [],
    };

    const uRef = new UniversalECN(unknownPack, { maxVerifierCalls: 50, enableIndexedMatching: false });
    const uIdx = new UniversalECN(unknownPack, { maxVerifierCalls: 50, enableIndexedMatching: true });
    uRef.importFreeze(seedFreeze);
    uIdx.importFreeze(seedFreeze);

    const rRef = await uRef.solveWithBoundedClimb(problem);
    const rIdx = await uIdx.solveWithBoundedClimb(problem);
    assert.strictEqual(rRef.finalStatus, 'VERIFIER-UNKNOWN');
    assert.strictEqual(rIdx.finalStatus, 'VERIFIER-UNKNOWN');
    assert.strictEqual(rIdx.totalCalls, rRef.totalCalls);

    const realPack = createSpatialGeoPack();
    const realSeedFreeze = { ...seedFreeze, domainId: realPack.id };
    const bRef = new UniversalECN(realPack, { maxVerifierCalls: 0, enableIndexedMatching: false });
    const bIdx = new UniversalECN(realPack, { maxVerifierCalls: 0, enableIndexedMatching: true });
    bRef.importFreeze(realSeedFreeze);
    bIdx.importFreeze(realSeedFreeze);

    const brRef = await bRef.solveWithBoundedClimb(problem);
    const brIdx = await bIdx.solveWithBoundedClimb(problem);
    assert.strictEqual(brRef.finalStatus, 'BUDGET-BLOCKED');
    assert.strictEqual(brIdx.finalStatus, 'BUDGET-BLOCKED');
    assert.strictEqual(brIdx.totalCalls, brRef.totalCalls);

    // Partial indexBuildOps preservation inside solveWithLearning on UNKNOWN and mid-climb BUDGET-BLOCKED
    const ulRef = await uRef.solveWithLearning(problem);
    const ulIdx = await uIdx.solveWithLearning(problem);
    assert.strictEqual(ulRef.finalStatus, 'VERIFIER-UNKNOWN');
    assert.strictEqual(ulIdx.finalStatus, 'VERIFIER-UNKNOWN');
    assert.strictEqual(ulRef.indexBuildOps, 0);
    assert.strictEqual(ulIdx.indexBuildOps, problem.premises.length);

    const foundEng = new UniversalECN(realPack, { maxVerifierCalls: 500 });
    await foundEng.trainFoundation(hydrateSpatialFoundation());
    const foundFreeze = foundEng.exportFreeze();
    const midClimbProb = {
      name: 'mid_climb_budget_stop',
      premises: [
        parseSpatialGeo('covers_xy(outer, inner)'),
        parseSpatialGeo('left_of(outer, mid)'),
        parseSpatialGeo('left_of(mid, far)'),
      ],
      goal: parseSpatialGeo('disjoint_xy(inner, far)'),
    };
    // Budget of 2 calls allows cold + first climb verification, then stops mid-climb
    const mcRef = new UniversalECN(realPack, {
      maxVerifierCalls: 2,
      maxClimbDepth: 3,
      enableSchematicProposer: false,
      enableIndexedMatching: false,
    });
    const mcIdx = new UniversalECN(realPack, {
      maxVerifierCalls: 2,
      maxClimbDepth: 3,
      enableSchematicProposer: false,
      enableIndexedMatching: true,
    });
    mcRef.importFreeze(foundFreeze);
    mcIdx.importFreeze(foundFreeze);
    let observedMidOps = 0;
    const origMcCold = mcIdx.solveCold.bind(mcIdx);
    mcIdx.solveCold = async (...args) => {
      const r = await origMcCold(...args);
      observedMidOps += r.indexBuildOps;
      return r;
    };
    const mRepRef = await mcRef.solveWithLearning(midClimbProb);
    const mRepIdx = await mcIdx.solveWithLearning(midClimbProb);
    assert.strictEqual(mRepRef.finalStatus, 'BUDGET-BLOCKED');
    assert.strictEqual(mRepIdx.finalStatus, 'BUDGET-BLOCKED');
    assert.strictEqual(mRepRef.indexBuildOps, 0);
    assert.ok(mRepIdx.indexBuildOps > 0, 'Expected partial indexBuildOps preserved on mid-climb BUDGET-BLOCKED');
    assert.strictEqual(mRepIdx.indexBuildOps, observedMidOps);

    return `VERIFIER-UNKNOWN=parity (learnIndexOps=${ulIdx.indexBuildOps}), midClimbBudget=parity (learnIndexOps=${mRepIdx.indexBuildOps})`;
  });

  // P8: Measured effect on a declared synthetic 12-premise distractor fixture with arity-4/5 rules
  await checkAsync('P8', 'Measured effect on declared synthetic 12-premise spatial distractor fixture', async () => {
    const pack = createSpatialGeoPack();
    const foundations = hydrateSpatialFoundation();

    const baseEng = new UniversalECN(pack, { maxVerifierCalls: 500 });
    await baseEng.trainFoundation(foundations);
    const baseFreeze = baseEng.exportFreeze();

    // Add realistic higher-arity spatial rules (arity 4 and 5) to the freeze
    const extraRules: LearnedRule[] = [
      makeRule(
        'acq_4_cover_chain',
        [
          A('covers_xy', V('?0'), V('?1')),
          A('left_of', V('?0'), V('?2')),
          A('left_of', V('?2'), V('?3')),
          A('left_of', V('?3'), V('?4')),
        ],
        A('disjoint_xy', V('?1'), V('?4')),
        { origin: 'self-curriculum' },
      ),
      makeRule(
        'acq_4_above_occl',
        [
          A('covers_xy', V('?0'), V('?1')),
          A('in_front', V('?0'), V('?1')),
          A('above', V('?0'), V('?2')),
          A('above', V('?2'), V('?3')),
        ],
        A('disjoint_xy', V('?1'), V('?3')),
        { origin: 'self-curriculum' },
      ),
      makeRule(
        'acq_5_mixed',
        [
          A('covers_xy', V('?0'), V('?1')),
          A('left_of', V('?0'), V('?2')),
          A('left_of', V('?2'), V('?3')),
          A('touch_x', V('?3'), V('?4')),
          A('left_of', V('?4'), V('?5')),
        ],
        A('disjoint_xy', V('?1'), V('?5')),
        { origin: 'self-curriculum' },
      ),
    ];

    const extendedFreeze = {
      ...baseFreeze,
      nextId: baseFreeze.nextId + extraRules.length,
      rules: [...baseFreeze.rules, ...extraRules],
    };

    const distractorProblem = {
      name: 'synthetic_12premise_distractor_fixture',
      premises: [
        parseSpatialGeo('covers_xy(o1, i1)'),
        parseSpatialGeo('left_of(o1, m1)'),
        parseSpatialGeo('left_of(m1, m2)'),
        parseSpatialGeo('left_of(m2, t1)'),
        // 8 unrelated distractors across other predicates
        parseSpatialGeo('above(d1, d2)'),
        parseSpatialGeo('above(d3, d4)'),
        parseSpatialGeo('above(d5, d6)'),
        parseSpatialGeo('touch_x(d7, d8)'),
        parseSpatialGeo('touch_x(d9, d10)'),
        parseSpatialGeo('in_front(d1, d3)'),
        parseSpatialGeo('in_front(d4, d5)'),
        parseSpatialGeo('disjoint_xy(d2, d6)'),
      ],
      goal: parseSpatialGeo('disjoint_xy(i1, t1)'),
    };

    const refEng = new UniversalECN(pack, {
      maxVerifierCalls: 500,
      maxClimbDepth: 2,
      maxBranchesPerNode: 20,
      enableIndexedMatching: false,
    });
    const idxEng = new UniversalECN(pack, {
      maxVerifierCalls: 500,
      maxClimbDepth: 2,
      maxBranchesPerNode: 20,
      enableIndexedMatching: true,
    });
    refEng.importFreeze(extendedFreeze);
    idxEng.importFreeze(extendedFreeze);

    const repRef = await refEng.solveWithBoundedClimb(distractorProblem, { maxClimbDepth: 2, maxBranchesPerNode: 20 });
    const repIdx = await idxEng.solveWithBoundedClimb(distractorProblem, { maxClimbDepth: 2, maxBranchesPerNode: 20 });

    assert.strictEqual(repIdx.finalStatus, repRef.finalStatus);
    assert.strictEqual(repIdx.finalStatus, 'SOLVED-reused');
    assert.deepStrictEqual(repIdx.reusedRuleIds, repRef.reusedRuleIds);
    assert.strictEqual(repIdx.totalCalls, repRef.totalCalls);
    assert.ok(repIdx.ruleAttempts < repRef.ruleAttempts, 'Expected large attempt reduction on distractor fixture');

    const reductionPct = ((1 - repIdx.ruleAttempts / repRef.ruleAttempts) * 100).toFixed(2);
    return `status=${repIdx.finalStatus}, reused=[${repIdx.reusedRuleIds.join(',')}], packCalls=${repIdx.totalCalls} (parity), refAttempts=${repRef.ruleAttempts} (${repRef.wallMs}ms) -> idxAttempts=${repIdx.ruleAttempts} (${repIdx.wallMs}ms, -${reductionPct}%), indexBuildOps=${repIdx.indexBuildOps}`;
  });

  const passed = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passed}/${results.length} checks passed.`);
  if (passed !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
