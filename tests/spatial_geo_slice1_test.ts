/**
 * Spatial Slice 1 Verification Suite — Fixed-View Orthographic Opaque-Box Model.
 *
 * Tests parser/printer contracts, formal Z3 QF_LRA verification, independent
 * exact-BigInt countermodel checking, boundary-contact semantics, inconsistent-premise
 * rejection (no vacuous entailment), alphaGeneralize, UNKNOWN-verifier preservation,
 * and BudgetedDomainPack / UniversalECN call accounting.
 *
 * Parser and verifier controls only — no learning benchmark or efficiency claims.
 */

import * as fs from 'fs';
import * as path from 'path';
import { App, K, V, termEquals } from '../src/core/term';
import { BudgetedDomainPack, BudgetStop } from '../src/core/domainPack';
import { UniversalECN } from '../src/core/universalEngine';
import {
  SPATIAL_PREDICATES,
  SpatialBox,
  SpatialParseError,
  SpatialScene,
  SpatialGeoPack,
  classifySpatialOutcome,
  createSpatialGeoPack,
  evaluateSpatialTermOnScene,
  isWellFormedBox,
  makeRational,
  parseCountermodelScene,
  parseSpatialGeo,
  printSpatialGeo,
} from '../src/domains/spatialGeoPack';

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed++;
    console.error(`  [FAIL] ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function mkBox(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
): SpatialBox {
  return Object.freeze({
    xMin: makeRational(BigInt(x0)),
    xMax: makeRational(BigInt(x1)),
    yMin: makeRational(BigInt(y0)),
    yMax: makeRational(BigInt(y1)),
    zMin: makeRational(BigInt(z0)),
    zMax: makeRational(BigInt(z1)),
  });
}

function independentlyVerifyCountermodel(
  premises: readonly string[],
  conclusion: string,
  countermodel: Readonly<Record<string, string>> | undefined,
): { ok: boolean; reason: string } {
  if (!countermodel) return { ok: false, reason: 'missing-countermodel' };
  const scene = parseCountermodelScene(countermodel);
  for (const [obj, box] of Object.entries(scene)) {
    if (!isWellFormedBox(box)) {
      return { ok: false, reason: `ill-formed-box:${obj}` };
    }
  }
  for (const p of premises) {
    if (!evaluateSpatialTermOnScene(parseSpatialGeo(p), scene)) {
      return { ok: false, reason: `premise-false:${p}` };
    }
  }
  if (evaluateSpatialTermOnScene(parseSpatialGeo(conclusion), scene)) {
    return { ok: false, reason: `conclusion-true:${conclusion}` };
  }
  return { ok: true, reason: `verified-${Object.keys(scene).length}-boxes` };
}

async function run(): Promise<void> {
  console.log('=== SPATIAL SLICE 1 — FIXED ORTHOGRAPHIC OPAQUE-BOX VERIFIER SUITE ===');

  // ── S1: Parser, Printer, Round-Trips & Malformed-Input Rejection ───────────
  console.log('\n[S1] Parser, printer, round-trip & malformed-input rejection');

  const sampleAtoms = [
    'left_of(A, B)',
    'above(box_1, box_2)',
    'in_front(A, B)',
    'inside_3d(A, A)',
    'covers_xy(?0, ?1)',
    'occludes(frontObj, backObj)',
    'disjoint_xy(X, Y)',
    'touch_x(L, R)',
  ];
  const allRoundTrip = sampleAtoms.every((s) => {
    const t1 = parseSpatialGeo(s);
    const printed = printSpatialGeo(t1);
    const t2 = parseSpatialGeo(printed);
    return printed === s && termEquals(t1, t2);
  });
  check(
    'S1a All 8 declared predicates (+ schematic ?0/?1 & reflexive atoms) round-trip exactly',
    allRoundTrip && Object.keys(SPATIAL_PREDICATES).length === 8,
  );

  const malformedInputs = [
    '',
    '   ',
    'supports(A, B)',
    'clear_view(A)',
    'view_flip(A, B)',
    'inside(A, B)',
    'aligned_xy(A, B)',
    'left_of()',
    'left_of(A)',
    'left_of(A, B, C)',
    'left_of(A, B,)',
    'left_of(above(A, B), C)',
    'left_of(1, 2)',
    'left_of(A, B) trailing',
    'left_of(A, B',
    'A = B',
  ];
  const allMalformedRejected = malformedInputs.every((bad) => {
    try {
      parseSpatialGeo(bad);
      return false;
    } catch (e) {
      return e instanceof SpatialParseError;
    }
  });
  check(
    'S1b All 16 malformed/deferred/unknown predicate strings throw SpatialParseError',
    allMalformedRejected,
  );

  const malformedAsts = [
    V('A'),
    K('1'),
    App('supports', [V('A'), V('B')]),
    App('left_of', [V('A')]),
    App('left_of', [V('A'), V('B'), V('C')]),
    App('left_of', [App('above', [V('A'), V('B')]), V('C')]),
    App('left_of', [K('1'), V('B')]),
  ];
  const printerRejectsMalformed = malformedAsts.every((t) => {
    try {
      printSpatialGeo(t);
      return false;
    } catch (e) {
      return e instanceof SpatialParseError;
    }
  });
  let verifierUnknownOnMalformed = true;
  for (const bad of malformedAsts) {
    const out = await SpatialGeoPack.verify([], bad);
    if (out.ok || out.label !== 'UNKNOWN-verifier' || classifySpatialOutcome(out) !== 'verifier-unknown') {
      verifierUnknownOnMalformed = false;
    }
  }
  const badPremOut = await SpatialGeoPack.verify([App('supports', [V('A'), V('B')])], parseSpatialGeo('left_of(A, B)'));
  check(
    'S1c Malformed ASTs throw SpatialParseError on print and return UNKNOWN-verifier (never valid/invalid) on verify',
    printerRejectsMalformed &&
      verifierUnknownOnMalformed &&
      badPremOut.label === 'UNKNOWN-verifier' &&
      classifySpatialOutcome(badPremOut) === 'verifier-unknown',
  );

  // ── S2: Hand-Calculated Positive Entailment Theorems ───────────────────────
  console.log('\n[S2] Positive entailment theorems (Z3 QF_LRA) + hand-calculated concrete scenes');

  const positiveCases: Array<{ name: string; premises: string[]; goal: string }> = [
    { name: 'refl_inside_3d', premises: [], goal: 'inside_3d(A, A)' },
    { name: 'refl_covers_xy', premises: [], goal: 'covers_xy(A, A)' },
    { name: 'trans_left_of', premises: ['left_of(A, B)', 'left_of(B, C)'], goal: 'left_of(A, C)' },
    { name: 'trans_above', premises: ['above(A, B)', 'above(B, C)'], goal: 'above(A, C)' },
    { name: 'trans_in_front', premises: ['in_front(A, B)', 'in_front(B, C)'], goal: 'in_front(A, C)' },
    { name: 'inside3d_implies_coversxy', premises: ['inside_3d(A, B)'], goal: 'covers_xy(B, A)' },
    { name: 'inside3d_left_prop', premises: ['inside_3d(A, B)', 'left_of(B, C)'], goal: 'left_of(A, C)' },
    { name: 'coversxy_left_prop', premises: ['covers_xy(A, B)', 'left_of(A, C)'], goal: 'left_of(B, C)' },
    { name: 'coversxy_disjoint_prop', premises: ['covers_xy(A, B)', 'disjoint_xy(A, C)'], goal: 'disjoint_xy(B, C)' },
    { name: 'left_implies_disjoint', premises: ['left_of(A, B)'], goal: 'disjoint_xy(A, B)' },
    { name: 'above_implies_disjoint', premises: ['above(A, B)'], goal: 'disjoint_xy(A, B)' },
    { name: 'sym_disjoint', premises: ['disjoint_xy(A, B)'], goal: 'disjoint_xy(B, A)' },
    { name: 'sym_touch_x', premises: ['touch_x(A, B)'], goal: 'touch_x(B, A)' },
    { name: 'occ_intro', premises: ['in_front(A, B)', 'covers_xy(A, B)'], goal: 'occludes(A, B)' },
    { name: 'occ_elim_front', premises: ['occludes(A, B)'], goal: 'in_front(A, B)' },
    { name: 'occ_elim_cover', premises: ['occludes(A, B)'], goal: 'covers_xy(A, B)' },
    { name: 'occ_trans', premises: ['occludes(A, B)', 'occludes(B, C)'], goal: 'occludes(A, C)' },
    { name: 'occ_inside_transfer', premises: ['inside_3d(A, B)', 'occludes(C, B)'], goal: 'occludes(C, A)' },
    {
      name: 'chain3_inside_left',
      premises: ['inside_3d(A, B)', 'inside_3d(B, C)', 'left_of(C, D)'],
      goal: 'left_of(A, D)',
    },
  ];

  let posPassed = 0;
  for (const tc of positiveCases) {
    const out = await SpatialGeoPack.verify(tc.premises.map(parseSpatialGeo), parseSpatialGeo(tc.goal));
    if (out.ok && out.label === 'SOLVED-valid' && classifySpatialOutcome(out) === 'entailed') {
      posPassed++;
    } else {
      console.error(`    unexpected positive result on ${tc.name}: ${JSON.stringify(out)}`);
    }
  }
  check(
    'S2a All 19 positive orthographic spatial theorems verify SOLVED-valid (entailed)',
    posPassed === positiveCases.length,
    `${posPassed}/${positiveCases.length}`,
  );

  // Hand-calculated concrete 3-box occlusion chain scene verified with independent pure-BigInt evaluator
  const handOcclusionScene: SpatialScene = {
    A: mkBox(0, 10, 0, 10, 1, 2),
    B: mkBox(1, 9, 1, 9, 3, 4),
    C: mkBox(2, 8, 2, 8, 5, 6),
    D: mkBox(12, 15, 0, 10, 1, 6),
  };
  const handOk =
    Object.values(handOcclusionScene).every(isWellFormedBox) &&
    evaluateSpatialTermOnScene(parseSpatialGeo('occludes(A, B)'), handOcclusionScene) &&
    evaluateSpatialTermOnScene(parseSpatialGeo('occludes(B, C)'), handOcclusionScene) &&
    evaluateSpatialTermOnScene(parseSpatialGeo('occludes(A, C)'), handOcclusionScene) &&
    evaluateSpatialTermOnScene(parseSpatialGeo('left_of(A, D)'), handOcclusionScene) &&
    evaluateSpatialTermOnScene(parseSpatialGeo('left_of(C, D)'), handOcclusionScene) &&
    !evaluateSpatialTermOnScene(parseSpatialGeo('occludes(C, A)'), handOcclusionScene) &&
    !evaluateSpatialTermOnScene(parseSpatialGeo('inside_3d(B, A)'), handOcclusionScene);
  check(
    'S2b Independent pure-BigInt evaluator agrees on hand-calculated 4-box orthographic occlusion scene',
    handOk,
  );

  // ── S3: Negative / Underdetermined Scenes + Independent Countermodel Checks ─
  console.log('\n[S3] Negative/underdetermined scenes with independent BigInt countermodel verification');

  const negativeCases: Array<{ name: string; premises: string[]; goal: string }> = [
    { name: 'reversed_occ_cover', premises: ['in_front(A, B)', 'covers_xy(B, A)'], goal: 'occludes(A, B)' },
    { name: 'coversxy_not_inside3d', premises: ['covers_xy(B, A)'], goal: 'inside_3d(A, B)' },
    { name: 'in_front_not_disjoint', premises: ['in_front(A, B)'], goal: 'disjoint_xy(A, B)' },
    { name: 'disjoint_not_left', premises: ['disjoint_xy(A, B)'], goal: 'left_of(A, B)' },
    { name: 'disjoint_non_trans', premises: ['disjoint_xy(A, B)', 'disjoint_xy(B, C)'], goal: 'disjoint_xy(A, C)' },
    { name: 'outer_box_not_left', premises: ['inside_3d(B, A)', 'left_of(B, C)'], goal: 'left_of(A, C)' },
    { name: 'irrefl_left_of', premises: [], goal: 'left_of(A, A)' },
    { name: 'irrefl_occludes', premises: [], goal: 'occludes(A, A)' },
    { name: 'depth_without_cover', premises: ['in_front(A, B)', 'disjoint_xy(A, B)'], goal: 'occludes(A, B)' },
  ];

  let negIndepPassed = 0;
  for (const tc of negativeCases) {
    const out = await SpatialGeoPack.verify(tc.premises.map(parseSpatialGeo), parseSpatialGeo(tc.goal));
    const kind = classifySpatialOutcome(out);
    const indep = independentlyVerifyCountermodel(tc.premises, tc.goal, out.countermodel);
    if (!out.ok && out.label === 'REJECTED-invalid' && kind === 'not-entailed-countermodel' && indep.ok) {
      negIndepPassed++;
    } else {
      console.error(`    failed negative case ${tc.name}: kind=${kind} indep=${indep.reason} out=${JSON.stringify(out)}`);
    }
  }
  check(
    'S3 All 9 negative/underdetermined scenes return REJECTED-invalid + independently verified exact rational 3D countermodels',
    negIndepPassed === negativeCases.length,
    `${negIndepPassed}/${negativeCases.length}`,
  );

  // ── S4: Boundary-Contact Controls ──────────────────────────────────────────
  console.log('\n[S4] Boundary-contact controls (touch_x vs strict separation & closed containment)');

  const boundaryNegCases: Array<{ name: string; premises: string[]; goal: string }> = [
    { name: 'touch_x_not_left_of', premises: ['touch_x(A, B)'], goal: 'left_of(A, B)' },
    { name: 'touch_x_not_disjoint', premises: ['touch_x(A, B)'], goal: 'disjoint_xy(A, B)' },
    { name: 'touch_x_sym_breaks_left_chain', premises: ['touch_x(A, B)', 'left_of(B, C)'], goal: 'left_of(A, C)' },
  ];
  let boundaryNegOk = 0;
  for (const tc of boundaryNegCases) {
    const out = await SpatialGeoPack.verify(tc.premises.map(parseSpatialGeo), parseSpatialGeo(tc.goal));
    const indep = independentlyVerifyCountermodel(tc.premises, tc.goal, out.countermodel);
    if (!out.ok && classifySpatialOutcome(out) === 'not-entailed-countermodel' && indep.ok) {
      boundaryNegOk++;
    }
  }

  // Hand-calculated boundary scenes: edge-touching vs corner-only touch vs closed covers_xy boundary
  const boundaryScene: SpatialScene = {
    L: mkBox(0, 2, 0, 2, 1, 2),
    R: mkBox(2, 4, 1, 3, 1, 2), // shares x=2 with positive y-overlap (1,2) -> touch_x = true
    CORNER: mkBox(2, 4, 2, 4, 1, 2), // shares only corner (2,2), y-overlap is 0 -> touch_x = false
    OUTER: mkBox(0, 4, 0, 4, 1, 2), // closed boundary coincides with L at x=0,y=0 -> covers_xy(OUTER, L) = true
    FAR: mkBox(5, 6, 0, 4, 1, 2),
  };
  const handBoundaryOk =
    evaluateSpatialTermOnScene(parseSpatialGeo('touch_x(L, R)'), boundaryScene) &&
    evaluateSpatialTermOnScene(parseSpatialGeo('touch_x(R, L)'), boundaryScene) &&
    !evaluateSpatialTermOnScene(parseSpatialGeo('left_of(L, R)'), boundaryScene) &&
    !evaluateSpatialTermOnScene(parseSpatialGeo('disjoint_xy(L, R)'), boundaryScene) &&
    !evaluateSpatialTermOnScene(parseSpatialGeo('touch_x(L, CORNER)'), boundaryScene) &&
    evaluateSpatialTermOnScene(parseSpatialGeo('covers_xy(OUTER, L)'), boundaryScene) &&
    evaluateSpatialTermOnScene(parseSpatialGeo('left_of(OUTER, FAR)'), boundaryScene) &&
    evaluateSpatialTermOnScene(parseSpatialGeo('left_of(L, FAR)'), boundaryScene);

  check(
    'S4 Boundary-contact controls separate equality contact (touch_x) from strict gap, corner-only touch, and closed containment',
    boundaryNegOk === boundaryNegCases.length && handBoundaryOk,
    `z3BoundaryNeg=${boundaryNegOk}/${boundaryNegCases.length}`,
  );

  // ── S5: Inconsistent-Premise Controls (No Vacuous Entailment) ──────────────
  console.log('\n[S5] Inconsistent-premise controls (must reject, never vacuously SOLVED-valid)');

  const inconsistentCases: Array<{ name: string; premises: string[]; goal: string }> = [
    { name: 'cycle_left_of', premises: ['left_of(A, B)', 'left_of(B, A)'], goal: 'above(A, B)' },
    { name: 'left_and_touch_x', premises: ['left_of(A, B)', 'touch_x(A, B)'], goal: 'in_front(A, B)' },
    { name: 'front_and_inside3d', premises: ['in_front(A, B)', 'inside_3d(A, B)'], goal: 'left_of(A, B)' },
    { name: 'occludes_and_disjoint', premises: ['occludes(A, B)', 'disjoint_xy(A, B)'], goal: 'left_of(A, B)' },
    { name: 'self_left_of', premises: ['left_of(A, A)'], goal: 'above(A, A)' },
  ];

  const incBudget = new BudgetedDomainPack(SpatialGeoPack, 20);
  let incPassed = 0;
  for (const tc of inconsistentCases) {
    const out = await incBudget.verify(
      tc.premises.map(parseSpatialGeo),
      parseSpatialGeo(tc.goal),
      `inc:${tc.name}`,
    );
    if (
      !out.ok &&
      out.label === 'REJECTED-invalid' &&
      classifySpatialOutcome(out) === 'inconsistent-premises' &&
      out.countermodel === undefined
    ) {
      incPassed++;
    } else {
      console.error(`    failed inconsistent case ${tc.name}: ${JSON.stringify(out)}`);
    }
  }
  check(
    'S5 All 5 contradictory premise sets return REJECTED-invalid (inconsistent-premises, no countermodel) with exact charged calls',
    incPassed === inconsistentCases.length &&
      incBudget.calls === inconsistentCases.length &&
      incBudget.invalid === inconsistentCases.length &&
      incBudget.valid === 0,
    `passed=${incPassed}/${inconsistentCases.length} calls=${incBudget.calls}`,
  );

  // ── S6: alphaGeneralize, UNKNOWN-verifier, BudgetStop & Isolation ──────────
  console.log('\n[S6] alphaGeneralize, UNKNOWN-verifier, BUDGET-BLOCKED & core domain isolation');

  const genBudget = new BudgetedDomainPack(SpatialGeoPack, 10);
  const genValid = await SpatialGeoPack.alphaGeneralize(
    {
      premises: [parseSpatialGeo('in_front(?0, ?1)'), parseSpatialGeo('covers_xy(?0, ?1)')],
      conclusion: parseSpatialGeo('occludes(?0, ?1)'),
    },
    (p, c) => genBudget.verify(p, c, 'alpha-valid'),
  );
  const genInvalid = await SpatialGeoPack.alphaGeneralize(
    {
      premises: [parseSpatialGeo('in_front(?0, ?1)'), parseSpatialGeo('covers_xy(?1, ?0)')],
      conclusion: parseSpatialGeo('occludes(?0, ?1)'),
    },
    (p, c) => genBudget.verify(p, c, 'alpha-invalid'),
  );
  const genInconsistent = await SpatialGeoPack.alphaGeneralize(
    {
      premises: [parseSpatialGeo('left_of(?0, ?1)'), parseSpatialGeo('left_of(?1, ?0)')],
      conclusion: parseSpatialGeo('above(?0, ?1)'),
    },
    (p, c) => genBudget.verify(p, c, 'alpha-inconsistent'),
  );
  check(
    'S6a alphaGeneralize accepts valid schematic rule and rejects invalid & inconsistent-premise rules with exact call accounting',
    genValid.ok === true &&
      !genValid.undecided &&
      genInvalid.ok === false &&
      !genInvalid.undecided &&
      genInconsistent.ok === false &&
      !genInconsistent.undecided &&
      genBudget.calls === 3 &&
      genBudget.valid === 1 &&
      genBudget.invalid === 2,
    `calls=${genBudget.calls} valid=${genBudget.valid} invalid=${genBudget.invalid}`,
  );

  // UNKNOWN-verifier controls (premise stage unknown, entailment stage unknown, solver crash)
  const unkPremPack = createSpatialGeoPack({
    solverCheckHook: async (stage) => (stage === 'premise-consistency' ? 'unknown' : null),
  });
  const unkEntPack = createSpatialGeoPack({
    solverCheckHook: async (stage) => (stage === 'entailment' ? 'unknown' : null),
  });
  const crashPack = createSpatialGeoPack({
    solverCheckHook: async () => {
      throw new Error('simulated spatial Z3 failure');
    },
  });

  const bUnkPrem = new BudgetedDomainPack(unkPremPack, 5);
  const bUnkEnt = new BudgetedDomainPack(unkEntPack, 5);
  const bCrash = new BudgetedDomainPack(crashPack, 5);
  const rUnkPrem = await bUnkPrem.verify([parseSpatialGeo('left_of(A, B)')], parseSpatialGeo('disjoint_xy(A, B)'), 'u1');
  const rUnkEnt = await bUnkEnt.verify([parseSpatialGeo('left_of(A, B)')], parseSpatialGeo('disjoint_xy(A, B)'), 'u2');
  const rCrash = await bCrash.verify([parseSpatialGeo('left_of(A, B)')], parseSpatialGeo('disjoint_xy(A, B)'), 'u3');

  const unkEng = new UniversalECN(unkEntPack, { maxVerifierCalls: 5 });
  const engUnkRes = await unkEng.solveCold({
    name: 'sp_unk_cold',
    premises: [parseSpatialGeo('left_of(A, B)')],
    goal: parseSpatialGeo('left_of(A, B)'),
  });

  let invalidTimeoutRejected = false;
  try {
    createSpatialGeoPack({ timeoutMs: 0 });
  } catch (e) {
    invalidTimeoutRejected = e instanceof RangeError;
  }

  check(
    'S6b Solver unknown (premise & entailment), solver exception, and UniversalECN preserve UNKNOWN-verifier with charged calls',
    rUnkPrem.label === 'UNKNOWN-verifier' &&
      classifySpatialOutcome(rUnkPrem) === 'verifier-unknown' &&
      bUnkPrem.calls === 1 &&
      bUnkPrem.unknown === 1 &&
      rUnkEnt.label === 'UNKNOWN-verifier' &&
      bUnkEnt.calls === 1 &&
      bUnkEnt.unknown === 1 &&
      rCrash.label === 'UNKNOWN-verifier' &&
      bCrash.calls === 1 &&
      bCrash.unknown === 1 &&
      engUnkRes.status === 'VERIFIER-UNKNOWN' &&
      engUnkRes.calls === 1 &&
      invalidTimeoutRejected,
  );

  // BudgetStop controls (direct BudgetedDomainPack + UniversalECN)
  const tightBudget = new BudgetedDomainPack(SpatialGeoPack, 1);
  const firstCall = await tightBudget.verify(
    [parseSpatialGeo('left_of(A, B)')],
    parseSpatialGeo('disjoint_xy(A, B)'),
    'b1',
  );
  let secondBlocked = false;
  try {
    await tightBudget.verify([parseSpatialGeo('above(A, B)')], parseSpatialGeo('disjoint_xy(A, B)'), 'b2');
  } catch (e) {
    secondBlocked = e instanceof BudgetStop && e.calls === 1 && e.limit === 1;
  }
  const zeroBudgetEng = new UniversalECN(SpatialGeoPack, { maxVerifierCalls: 0 });
  const engBudgetRes = await zeroBudgetEng.solveCold({
    name: 'sp_budget_cold',
    premises: [parseSpatialGeo('left_of(A, B)')],
    goal: parseSpatialGeo('left_of(A, B)'),
  });

  // Core domain-isolation invariant check
  const coreDir = path.resolve(__dirname, '../src/core');
  const walkTs = (dir: string): string[] => {
    const out: string[] = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walkTs(full));
      else if (ent.name.endsWith('.ts')) out.push(full);
    }
    return out;
  };
  const coreDomainViolations = walkTs(coreDir).filter((f) => {
    const src = fs.readFileSync(f, 'utf8');
    return src.includes('../domains/') || src.includes('./domains/') || src.includes('spatialGeoPack');
  });

  check(
    'S6c BudgetStop enforced with exact call counts; UniversalECN preserves BUDGET-BLOCKED; 0 domain imports in src/core/**',
    firstCall.ok &&
      tightBudget.calls === 1 &&
      secondBlocked &&
      engBudgetRes.status === 'BUDGET-BLOCKED' &&
      engBudgetRes.calls === 0 &&
      coreDomainViolations.length === 0,
    `budgetCalls=${tightBudget.calls} coreViolations=${coreDomainViolations.length}`,
  );

  // S6d: Failure-only test seam enforcement (decisive sat/unsat injections rejected at runtime on both stages)
  const falsePrem = [parseSpatialGeo('left_of(A, B)')];
  const falseGoal = parseSpatialGeo('left_of(B, A)');
  const validGoal = parseSpatialGeo('disjoint_xy(A, B)');

  const spoofEntUnsat = createSpatialGeoPack({
    solverCheckHook: (async (stage: string) => (stage === 'entailment' ? 'unsat' : null)) as unknown as (
      stage: 'premise-consistency' | 'entailment',
    ) => Promise<'unknown' | null>,
  });
  const spoofPremUnsat = createSpatialGeoPack({
    solverCheckHook: (async (stage: string) => (stage === 'premise-consistency' ? 'unsat' : null)) as unknown as (
      stage: 'premise-consistency' | 'entailment',
    ) => Promise<'unknown' | null>,
  });
  const spoofEntSat = createSpatialGeoPack({
    solverCheckHook: (async (stage: string) => (stage === 'entailment' ? 'sat' : null)) as unknown as (
      stage: 'premise-consistency' | 'entailment',
    ) => Promise<'unknown' | null>,
  });
  const spoofPremSat = createSpatialGeoPack({
    solverCheckHook: (async (stage: string) => (stage === 'premise-consistency' ? 'sat' : null)) as unknown as (
      stage: 'premise-consistency' | 'entailment',
    ) => Promise<'unknown' | null>,
  });

  const bSpoofEnt = new BudgetedDomainPack(spoofEntUnsat, 2);
  const rSpoofEntDirect = await spoofEntUnsat.verify(falsePrem, falseGoal);
  const rSpoofEntWrapped = await bSpoofEnt.verify(falsePrem, falseGoal, 'spoof-ent-unsat');
  const rSpoofPremUnsat = await spoofPremUnsat.verify(falsePrem, validGoal);
  const rSpoofEntSat = await spoofEntSat.verify(falsePrem, validGoal);
  const rSpoofPremSat = await spoofPremSat.verify(falsePrem, validGoal);

  check(
    'S6d Failure-only test seam refuses decisive sat/unsat injections at runtime on both stages (never fabricates SOLVED-valid or inconsistent-premises)',
    !rSpoofEntDirect.ok &&
      rSpoofEntDirect.label === 'UNKNOWN-verifier' &&
      classifySpatialOutcome(rSpoofEntDirect) === 'verifier-unknown' &&
      Boolean(rSpoofEntDirect.detail?.startsWith('invalid-fault-hook-result@entailment:')) &&
      !rSpoofEntWrapped.ok &&
      rSpoofEntWrapped.label === 'UNKNOWN-verifier' &&
      bSpoofEnt.calls === 1 &&
      bSpoofEnt.unknown === 1 &&
      bSpoofEnt.valid === 0 &&
      !rSpoofPremUnsat.ok &&
      rSpoofPremUnsat.label === 'UNKNOWN-verifier' &&
      classifySpatialOutcome(rSpoofPremUnsat) === 'verifier-unknown' &&
      Boolean(rSpoofPremUnsat.detail?.startsWith('invalid-fault-hook-result@premise-consistency:')) &&
      rSpoofEntSat.label === 'UNKNOWN-verifier' &&
      rSpoofPremSat.label === 'UNKNOWN-verifier',
  );

  // S6e: Standalone direct runtime error containment, BudgetStop preservation & queue recovery
  let directCrashReturned: Awaited<ReturnType<typeof crashPack.verify>> | null = null;
  let directCrashThrew = false;
  try {
    directCrashReturned = await crashPack.verify(falsePrem, falseGoal);
  } catch {
    directCrashThrew = true;
  }

  const bDirectCrash = new BudgetedDomainPack(crashPack, 2);
  const wrappedCrashOut = await bDirectCrash.verify(falsePrem, falseGoal, 'wrapped-crash');

  const budgetStopHookPack = createSpatialGeoPack({
    solverCheckHook: async () => {
      throw new BudgetStop(1, 1, 'inner-spatial-hook');
    },
  });
  let budgetStopPreservedDirect = false;
  try {
    await budgetStopHookPack.verify(falsePrem, falseGoal);
  } catch (e) {
    budgetStopPreservedDirect = e instanceof BudgetStop;
  }
  const bInnerStop = new BudgetedDomainPack(budgetStopHookPack, 5);
  let budgetStopPreservedWrapped = false;
  try {
    await bInnerStop.verify(falsePrem, falseGoal, 'wrapped-budget-stop');
  } catch (e) {
    budgetStopPreservedWrapped = e instanceof BudgetStop;
  }

  // Subsequent real query proves the serialized queue recovers cleanly after failures
  const postFailureRecovery = await SpatialGeoPack.verify(falsePrem, validGoal);

  check(
    'S6e Standalone verify() contains runtime errors as UNKNOWN-verifier, preserves BudgetStop, charges wrapper calls & recovers queue',
    !directCrashThrew &&
      directCrashReturned !== null &&
      !directCrashReturned.ok &&
      directCrashReturned.label === 'UNKNOWN-verifier' &&
      classifySpatialOutcome(directCrashReturned) === 'verifier-unknown' &&
      Boolean(directCrashReturned.detail?.startsWith('solver-runtime-error:')) &&
      wrappedCrashOut.label === 'UNKNOWN-verifier' &&
      bDirectCrash.calls === 1 &&
      bDirectCrash.unknown === 1 &&
      bDirectCrash.valid === 0 &&
      bDirectCrash.invalid === 0 &&
      budgetStopPreservedDirect &&
      budgetStopPreservedWrapped &&
      postFailureRecovery.ok &&
      postFailureRecovery.label === 'SOLVED-valid',
    `wrappedCalls=${bDirectCrash.calls} queueRecovered=${postFailureRecovery.ok}`,
  );

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
