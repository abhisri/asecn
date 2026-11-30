// tests/r1r2_full_loop_poc.ts — R1/R2 FULL CURRICULUM-EXTENSION LOOP —
// PROOF OF CONCEPT (2026-07-09, Fable 5). SPIKE-BRANCH-ONLY · NO_INSTALL ·
// NO_MERGE · NO_HEADLINE. Design: src/spine/R1R2_FULL_LOOP_DESIGN.md.
//
// THE CHAIN THIS HARNESS RUNS END TO END (directive §1's six stages):
//   1 DETECT   — typed walls at each boundary (real recorded events)
//   2 FRAME    — the blind producer forces each missing rung from events only
//   3 RECONSTRUCT — held-out scoring validates each rung (trusted-scorer path)
//   4 STAGE    — eligibility-gated staging; the COMPOUND demand routes THROUGH
//                the staged rungs as verified prerequisites (consumption edges)
//   5 VERIFY   — fresh compound instances transfer (wall in all three
//                sub-sorts; solve only in the composed sort)
//   6 CLIMB    — the original compound target reaches eligibility STANDING ON
//                the staged rungs; the answer exhibited, NOTHING installed
// plus the CROSS-DOMAIN leg: a gametheory demand (no-pure-equilibrium 2×2)
// consumes the denominator rung staged from MATH0 events; held-out G5 scores.
//
// SUBSTRATE: naturals → signed → rational (both upper rungs HELD OUT during
// framing; each touched only at its scoring step). Compound target 2·u+5=0
// (u = −5/2) — certified to need BOTH axes.
//
// Run: npm run test:r1r2-full-loop-poc

import * as fs from 'fs';
import * as path from 'path';
import { WallLedger, WallRecord, canonicalKey } from '../src/core/audit/wallLedger';
import { classify, classifyWiderSort, NumberSystemJudge, admitObject } from '../src/domains/math0/numberSystems';
import { C, V, Add, Sub, Mul, Eq, parseEquation, MathEquation } from '../src/domains/math0/ast';
import { produceExtensionCase, ExtensionCase, CaseDemand } from '../src/spike/wallForcedExtensionCase';
import { CaseHoldingZone, HeldOutScoreEvidence, issueScorerToken } from '../src/spike/caseHoldingZone';
import { classifyCompoundSort, CompoundSortJudge, CompoundSortCertificate } from '../src/spike/compoundSortClassifier';
import { StagedRungRegistry } from '../src/spike/stagedRungRegistry';
import { decomposeCompoundDemand } from '../src/spike/math0AxisDecomposer';
import { certifyMixedStrategyBoundary, MixedBoundaryJudge } from '../src/spike/gametheoryMixedBoundary';
import { probeAlgebraicBoundary, AlgebraicCertificate } from '../src/spike/algebraicBoundaryProbe';
import { detectFamilies, routeOf, respondToBoundaryFamilies } from '../src/spine/r2PracticeResponder';
import { respondToObjectFamilies } from '../src/spike/math0ObjectFamilyResponder';
import { assembleLifecycleTrace } from '../src/spike/capabilityLifecycle';
import { resolveOnSpine } from '../src/spine/reasoningSpineFacade';
import { NormalFormGame } from '../src/domains/gametheory/types';
import { discoverBestResponsePattern, BestResponsePatternRecord } from '../src/domains/gametheory/g2BestResponseDiscovery';
import { discoverProfileClassifier, ProfileClassifierRecord } from '../src/domains/gametheory/g3bPureProfiles';
import { discoverNoPureWallClassifier, WallClassifierRecord } from '../src/domains/gametheory/g4NoPureWall';
import { G1_STRICTNESS_FIXTURE } from '../src/domains/gametheory/g0Poses';

let pass = 0; let fail = 0; const failures: string[] = [];
function assert(cond: boolean, label: string, detail?: string): void {
  if (cond) { console.log(`  PASS  ${label}`); pass++; }
  else { console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`); failures.push(label); fail++; }
}
const fired: Array<{ stage: string; fired: boolean; evidence: string }> = [];
const mark = (stage: string, f: boolean, ev: string) => fired.push({ stage, fired: f, evidence: ev });
// OI-ECN-116: ONE director-issued scorer token for the whole harness — every
// zone below is constructed GATED; every held-out score presents this token
// (the trusted director path, enforced by object identity).
const SCORER = issueScorerToken();
const src = (rel: string): string => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

// The composed-universe scorer (harness = trusted director path; the SAME
// discipline as the ablation's held-out classify(...,'signed') calls —
// recordHeldOutScore keeps ZERO responder-side callers). ECN-side bounded
// enumeration of p/q; JS integer prefilter REJECT-ONLY; Z3 ground judge is
// the sole ACCEPT (coeff·p + offset·q = target·q — exact integer identity).
async function scoreComposed(
  judge: CompoundSortJudge, coeff: number, offset: number, target: number, range = 64,
): Promise<{ p: number; q: number } | null> {
  for (let q = 1; q <= range; q++) {
    for (let p = -range; p <= range; p++) {
      if (coeff * p + offset * q !== target * q) continue;            // prefilter: REJECT-ONLY
      const v = await judge.judgeGroundRational(coeff, offset, target, p, q);
      if (v === 'valid') return { p, q };
    }
  }
  return null;
}
const isIntegerRatio = (p: number, q: number): boolean => p % q === 0;

// ── gametheory fixtures (the G5 spike's own training set, verbatim) ──────────
const T_PD: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 3, p1: 3 }, { p0: 0, p1: 5 }], [{ p0: 5, p1: 0 }, { p0: 1, p1: 1 }]] };
const T_COORD: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 2, p1: 2 }, { p0: 0, p1: 0 }], [{ p0: 0, p1: 0 }, { p0: 1, p1: 1 }]] };
const T_NOPURE: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 1, p1: 0 }, { p0: 0, p1: 1 }], [{ p0: 0, p1: 1 }, { p0: 1, p1: 0 }]] };
const ASYM_MIX: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 5, p1: 1 }, { p0: 0, p1: 2 }], [{ p0: 1, p1: 3 }, { p0: 2, p1: 1 }]] };
// HELD-OUT asymmetric no-pure game (never trained): mixed equilibrium
// rowP0 = 3/4, colQ0 = 2/5 — non-integer, non-uniform rationals.
const H_ASYM: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 4, p1: 1 }, { p0: 0, p1: 2 }], [{ p0: 1, p1: 4 }, { p0: 2, p1: 1 }]] };
const T_G2A: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 4, p1: 1 }, { p0: 6, p1: 2 }], [{ p0: 1, p1: 3 }, { p0: 2, p1: 1 }]] };
const T_SKEW: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 0, p1: 1 }, { p0: 3, p1: 2 }], [{ p0: 1, p1: 3 }, { p0: 2, p1: 4 }]] };
const T_TRI: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b', 'c'], ['x']], table: [[{ p0: 5, p1: 1 }], [{ p0: 3, p1: 1 }], [{ p0: 1, p1: 1 }]] };
const CYCLE_PLUS_EQ: NormalFormGame = {
  players: ['R', 'C'], actions: [['a', 'b', 'c'], ['x', 'y', 'z']],
  table: [
    [{ p0: 1, p1: 0 }, { p0: 0, p1: 1 }, { p0: -5, p1: -5 }],
    [{ p0: 0, p1: 1 }, { p0: 1, p1: 0 }, { p0: -5, p1: -5 }],
    [{ p0: -5, p1: -5 }, { p0: -5, p1: -5 }, { p0: 3, p1: 3 }],
  ],
};

async function main(): Promise<void> {
  console.log('═══ R1/R2 FULL LOOP — PoC: staging + compounding + cross-domain reuse ═══\n');
  const judge = new NumberSystemJudge();
  const compoundJudge = new CompoundSortJudge();
  const registry = new StagedRungRegistry();
  WallLedger.reset(); WallLedger.setEnabled(true); WallLedger.setRunId('r1r2_full_loop_poc');

  const observeClassify = async (eq: MathEquation): Promise<string> => {
    const out = await classify(eq, 'nonnegative', judge);              // upper rungs HELD OUT
    WallLedger.observe('math0', 'chunkC-classify', eq, out);
    return out.status;
  };
  const sliceSince = (n: number): WallRecord[] => [...WallLedger.getRecords()].slice(n);

  // ═══════════════ RUNG A — the sign axis (naturals → signed) ═══════════════
  console.log('━━ RUNG A: the sign axis — detect, frame, reconstruct, STAGE ━━\n');
  const n0 = WallLedger.count();
  const DEFICIT: Array<[number, number]> = [[2, 9], [4, 11], [0, 6], [1, 3]];
  for (const [m, s] of DEFICIT) await observeClassify(Eq(Add(Sub(C(m), C(s)), C(s)), C(m)) as MathEquation);
  for (const eq of ['x + 8 = 3', '5 + x = 0', '2 - 7 = x', 'x + 9 = 2']) await observeClassify(parseEquation(eq));
  const solvA = await observeClassify(parseEquation('9 - 4 = x'));     // control: not recorded
  const recsA = sliceSince(n0);
  const wallsA = recsA.filter((r) => r.wall_type === 'BLOCKED-negative-object-required');
  assert(wallsA.length === 8 && recsA.length === 8 && solvA === 'SOLVED-valid',
    'A1-DETECT: 8 typed sign-axis walls recorded (4 deficit + 4 certificate); solvable control unrecorded', `walls=${wallsA.length}`);

  const caseA: ExtensionCase = produceExtensionCase(recsA);
  const idsA = caseA.properties.map((p) => p.id);
  assert(idsA.includes('P0-outside-universe') && idsA.includes('P1-instance-solutions') && idsA.includes('P2-zero-sum-partners'),
    'A2-FRAME: producer forces P0 + P1 + P2 from events alone', idsA.join(','));

  const zoneA = new CaseHoldingZone({ scorerAuthority: SCORER });
  const zoneAId = zoneA.admit({ extensionCase: caseA, records: recsA });
  const p1A = caseA.properties.find((p) => p.id === 'P1-instance-solutions')!;
  const p2A = caseA.properties.find((p) => p.id === 'P2-zero-sum-partners')!;
  // Held-out scoring (the ONLY place the signed closure is touched) + fresh transfer.
  let ansP1 = 0; let stillWall = 0; let outside = 0;
  for (const d of p1A.demands) {
    const s = await classify(d.equation, 'signed', judge);
    if (s.status === 'SOLVED-valid' && typeof s.witness === 'number') {
      ansP1++;
      try { admitObject(s.witness, 'nonnegative'); } catch { outside++; }
    }
    if ((await classify(d.equation, 'nonnegative', judge)).status === 'BLOCKED-negative-object-required') stillWall++;
  }
  let ansP2 = 0;
  for (const d of p2A.demands) {
    const s = await classify(d.equation, 'signed', judge);
    if (s.status === 'SOLVED-valid' && typeof s.witness === 'number' && s.witness < 0) ansP2++;
  }
  const FRESH_SIGN: Array<[number, number]> = [[13, 5], [20, 1], [9, 4]];   // u+a=t → t−a < 0
  let freshSignOk = 0;
  for (const [a, t] of FRESH_SIGN) {
    const eq = Eq(Add(V('u'), C(a)), C(t)) as MathEquation;
    const nn = await classify(eq, 'nonnegative', judge);
    const sg = await classify(eq, 'signed', judge);
    const w = (sg as { witness?: number }).witness;
    if (nn.status === 'BLOCKED-negative-object-required' && sg.status === 'SOLVED-valid' && typeof w === 'number' && w < 0) freshSignOk++;
  }
  const evA = (p: { demands: CaseDemand[] }, answered: number, extra: string): HeldOutScoreEvidence => ({
    check: 'held-out-score', demandsScored: p.demands.length, demandsAnswered: answered, scoredBlind: true,
    detail: `held-out sign-axis closure answered ${answered}/${p.demands.length}; ${extra}`,
  });
  zoneA.recordHeldOutScore(zoneAId, 'P1-instance-solutions', evA(p1A, ansP1, `naturals still wall ${stillWall}; witnesses outside naturals ${outside}; fresh transfer ${freshSignOk}/3`), SCORER);
  zoneA.recordHeldOutScore(zoneAId, 'P2-zero-sum-partners', evA(p2A, ansP2, 'zero-sum partner witnesses all below zero'), SCORER);
  const eligA = zoneA.graduationEligible(zoneAId).map((s) => s.propertyId);
  assert(ansP1 === p1A.demands.length && stillWall === p1A.demands.length && outside === p1A.demands.length && freshSignOk === 3,
    'A3-RECONSTRUCT: held-out closure answers every forced demand; naturals still wall; witnesses inadmissible; fresh transfer 3/3',
    `answered=${ansP1}/${p1A.demands.length} fresh=${freshSignOk}/3`);
  assert(eligA.includes('P1-instance-solutions') && eligA.includes('P2-zero-sum-partners'),
    'A4-ELIGIBILITY: P1 + P2 graduation-eligible (terminus — no install API exists)', eligA.join(','));

  const stA = registry.stage({
    zone: zoneA, zoneId: zoneAId, propertyIds: ['P1-instance-solutions', 'P2-zero-sum-partners'],
    axis: 'sign', provenance: wallsA.map((r) => canonicalKey(r)),
    note: 'sign-axis rung reconstructed from take-away boundary events; eligibility-gated; install withheld',
  });
  assert(stA.staged === true, 'A5-STAGE: sign rung staged (eligibility re-verified by the registry, fail-closed)');
  const stBad = registry.stage({
    zone: zoneA, zoneId: zoneAId, propertyIds: ['P1G-family-generalization'], axis: 'sign-universal',
    provenance: ['x'], note: 'must refuse',
  });
  assert(stBad.staged === false, 'A5b-CONTROL: staging a non-eligible property is REFUSED (the zone stays the eligibility authority)',
    (stBad as { refusal?: string }).refusal);
  mark('1+2+3+4 (rung A, sign)', stA.staged === true,
    `8 walls → P0/P1/P2 forced → held-out ${ansP1}/${p1A.demands.length} + fresh 3/3 → eligible → STAGED as '${'sign'}' (${(stA as { rungId?: string }).rungId})`);

  // ═══════════════ RUNG B — the denominator axis (integers → rationals) ═════
  console.log('\n━━ RUNG B: the denominator axis — detect, frame, reconstruct, STAGE ━━\n');
  const n1 = WallLedger.count();
  const DIV: Array<[number, number]> = [[3, 7], [5, 2], [7, 3], [2, 1], [3, 1]];   // u·b = a, b ∤ a
  for (const [b, a] of DIV) await classifyWiderSort(Eq(Mul(V('u'), C(b)), C(a)) as MathEquation, 'nonnegative', judge);
  const ctrlSolvable = await classifyWiderSort(Eq(Mul(V('u'), C(2)), C(6)) as MathEquation, 'nonnegative', judge);
  const ctrlNonlinear = await classifyWiderSort(Eq(Mul(V('u'), V('u')), C(2)) as MathEquation, 'nonnegative', judge);
  const recsB = sliceSince(n1);
  assert(recsB.length === 5 && recsB.every((r) => r.wall_type === 'BLOCKED-wider-sort-object-required')
    && (ctrlSolvable as { status: string }).status === 'IN-SORT-SOLVABLE'
    && (ctrlNonlinear as { status: string }).status === 'UNKNOWN-verifier',
    'B1-DETECT: 5 typed denominator-axis walls recorded; solvable + nonlinear controls unrecorded (fail-closed)', `records=${recsB.length}`);

  const caseB = produceExtensionCase(recsB);
  const idsB = caseB.properties.map((p) => p.id);
  assert(idsB.includes('R0-outside-universe') && idsB.includes('R1-instance-solutions') && idsB.includes('R2-unit-product-partners'),
    'B2-FRAME: producer forces R0 + R1 + R2 from events alone', idsB.join(','));

  const zoneB = new CaseHoldingZone({ scorerAuthority: SCORER });
  const zoneBId = zoneB.admit({ extensionCase: caseB, records: recsB });
  const scoreMulProperty = async (propId: string): Promise<{ scored: number; answered: number; nonint: number; isolated: number }> => {
    const prop = caseB.properties.find((p) => p.id === propId)!;
    let answered = 0; let nonint = 0; let isolated = 0;
    for (const d of prop.demands) {
      const w = await scoreComposed(compoundJudge, d.addend, 0, d.target);   // u·b=a ⇔ b·p+0·q=a·q
      if (w !== null && w.p > 0) {
        answered++;
        if (!isIntegerRatio(w.p, w.q)) nonint++;
      }
      // Mode isolation: the UNTOUCHED integer-sort classifier still refuses.
      if ((await classify(d.equation, 'signed', judge)).status === 'REJECTED-invalid') isolated++;
    }
    zoneB.recordHeldOutScore(zoneBId, propId, {
      check: 'held-out-score', demandsScored: prop.demands.length, demandsAnswered: answered, scoredBlind: true,
      detail: `held-out exact-rational enumeration answered ${answered}/${prop.demands.length}; ${nonint} witnesses non-integer; integer classifier still refuses ${isolated}`,
    }, SCORER);
    return { scored: prop.demands.length, answered, nonint, isolated };
  };
  const r1B = await scoreMulProperty('R1-instance-solutions');
  const r0B = await scoreMulProperty('R0-outside-universe');
  const r2B = await scoreMulProperty('R2-unit-product-partners');
  const FRESH_DEN: Array<[number, number]> = [[4, 6], [6, 8], [9, 6]];       // u·b=a fresh, non-integer
  let freshDenOk = 0;
  for (const [b, a] of FRESH_DEN) {
    const eq = Eq(Mul(V('u'), C(b)), C(a)) as MathEquation;
    const wall = await classifyWiderSort(eq, 'nonnegative', judge);
    const w = await scoreComposed(compoundJudge, b, 0, a);
    if ((wall as { status: string }).status === 'BLOCKED-wider-sort-object-required'
      && w !== null && w.p > 0 && !isIntegerRatio(w.p, w.q)) freshDenOk++;
  }
  const eligB = zoneB.graduationEligible(zoneBId).map((s) => s.propertyId);
  assert(r1B.answered === r1B.scored && r1B.nonint === r1B.scored && r1B.isolated === r1B.scored && freshDenOk === 3,
    'B3-RECONSTRUCT: exact-rational enumeration answers every forced demand (all non-integer; integer sorts still refuse); fresh transfer 3/3',
    `R1 ${r1B.answered}/${r1B.scored} fresh=${freshDenOk}/3`);
  assert(eligB.includes('R0-outside-universe') && eligB.includes('R1-instance-solutions') && eligB.includes('R2-unit-product-partners'),
    'B4-ELIGIBILITY: R0 + R1 + R2 graduation-eligible', eligB.join(','));

  const stB = registry.stage({
    zone: zoneB, zoneId: zoneBId, propertyIds: ['R0-outside-universe', 'R1-instance-solutions', 'R2-unit-product-partners'],
    axis: 'denominator', provenance: recsB.map((r) => canonicalKey(r)),
    note: 'denominator-axis rung reconstructed from product-form boundary events; eligibility-gated; install withheld',
  });
  assert(stB.staged === true, 'B5-STAGE: denominator rung staged');
  mark('1+2+3+4 (rung B, denominator)', stB.staged === true,
    `5 walls → R0/R1/R2 forced → held-out ${r1B.answered}/${r1B.scored} (+R0 ${r0B.answered}/${r0B.scored}, R2 ${r2B.answered}/${r2B.scored}) + fresh 3/3 → eligible → STAGED as 'denominator' (${(stB as { rungId?: string }).rungId})`);

  // ═══════════════ THE COMPOUND TARGET — 2·u + 5 = 0 (needs BOTH) ═══════════
  console.log('\n━━ COMPOUND: 2·u + 5 = 0 — per-axis certification, framing, STAGED ROUTING ━━\n');
  const n2 = WallLedger.count();
  const compoundPose = Eq(Add(Mul(C(2), V('u')), C(5)), C(0)) as MathEquation;
  const cOut = await classifyCompoundSort(compoundPose, 'nonnegative', compoundJudge);
  const cStatus = (cOut as { status: string }).status;
  const cert = (cOut as { wallEvent?: { witness: CompoundSortCertificate } }).wallEvent?.witness;
  assert(cStatus === 'BLOCKED-compound-sort-object-required'
    && cert !== undefined && cert.axesNeeded.length === 2
    && cert.axesNeeded.includes('sign') && cert.axesNeeded.includes('denominator')
    && cert.grantOnly.sign === 'unsat' && cert.grantOnly.denominator === 'unsat',
    'C1-DETECT: compound wall fires with BOTH axes certified needed (each single-axis grant stays UNSAT — Z3 grid)',
    `status=${cStatus} axes=${cert?.axesNeeded?.join(',')}`);
  assert(cert !== undefined && cert.intermediates.length === 2
    && cert.intermediates.some((i) => i.axis === 'sign' && i.op === 'add' && i.operand === 5 && i.target === 0)
    && cert.intermediates.some((i) => i.axis === 'denominator' && i.op === 'mul' && i.operand === 2 && i.target === 5),
    'C1b: both axis-isolating intermediates certified single-axis at detection (u+5=0 sign-only; u·2=5 denominator-only)');
  // Controls: a single-axis pose walls with ONE axis; a solvable pose does not wall.
  const cSingle = await classifyCompoundSort(parseEquation('x + 8 = 3'), 'nonnegative', compoundJudge);
  const cSolv = await classifyCompoundSort(Eq(Add(Mul(C(2), V('u')), C(1)), C(7)) as MathEquation, 'nonnegative', compoundJudge);
  const singleCert = (cSingle as { wallEvent?: { witness: CompoundSortCertificate } }).wallEvent?.witness;
  assert(singleCert !== undefined && singleCert.axesNeeded.length === 1 && singleCert.axesNeeded[0] === 'sign'
    && (cSolv as { status: string }).status === 'IN-SORT-SOLVABLE',
    'C1c-CONTROL: single-axis pose certifies exactly one axis; in-sort-solvable pose does not wall');

  const recsC = sliceSince(n2);
  const caseC = produceExtensionCase(recsC);
  const c1Prop = caseC.properties.find((p) => p.id === 'C1-compound-instance-solutions');
  assert(c1Prop !== undefined && c1Prop.demands.length === 1
    && c1Prop.demands[0].op === 'linear' && c1Prop.demands[0].coeff === 2
    && c1Prop.demands[0].addend === 5 && c1Prop.demands[0].target === 0
    && caseC.unconsumedRecordIds.length === 1,
    'C2-FRAME: producer forces C1 (coeff·u+addend=target) from the compound event; the parse-less single-axis record stays UNCONSUMED (fail-closed)',
    `demands=${c1Prop?.demands.length} unconsumed=${caseC.unconsumedRecordIds.length}`);

  const zoneC = new CaseHoldingZone({ scorerAuthority: SCORER });
  const zoneCId = zoneC.admit({ extensionCase: caseC, records: recsC });
  const c1State = zoneC.getSnapshot(zoneCId).properties.find((p) => p.propertyId === 'C1-compound-instance-solutions')!;
  assert(c1State.standing === 'held' && c1State.verdicts.provenanceIntact && c1State.verdicts.ablationBites && c1State.verdicts.producerFaithful,
    'C3-ZONE: C1 admitted — integrity + ablation + producer-faithfulness all pass on the extended producer', c1State.standing);

  // ── STAGE 4 — the dependency edges (and their order-dependence controls) ──
  const compoundDemand = c1Prop!.demands[0];
  const emptyReg = new StagedRungRegistry();
  const dEmpty = decomposeCompoundDemand(compoundDemand, emptyReg, 'control-empty');
  const partialReg = new StagedRungRegistry();
  const stPartial = partialReg.stage({
    zone: zoneA, zoneId: zoneAId, propertyIds: ['P1-instance-solutions'], axis: 'sign',
    provenance: wallsA.map((r) => canonicalKey(r)), note: 'partial-chain control',
  });
  const dPartial = decomposeCompoundDemand(compoundDemand, partialReg, 'control-partial');
  assert(dEmpty.status === 'PREREQUISITE-MISSING' && (dEmpty as { missingAxes: string[] }).missingAxes.length === 2,
    'C4a-CONTROL (empty registry): PREREQUISITE-MISSING with BOTH axes named — routing genuinely depends on staged state');
  assert(stPartial.staged === true && dPartial.status === 'PREREQUISITE-MISSING'
    && (dPartial as { missingAxes: string[] }).missingAxes.join(',') === 'denominator'
    && partialReg.getSnapshot().consumptions.length === 0,
    'C4b-CONTROL (sign only): PREREQUISITE-MISSING names exactly the denominator; a partial chain consumes NOTHING');
  const dFull = decomposeCompoundDemand(compoundDemand, registry, `compound case ${zoneCId}/C1-compound-instance-solutions`);
  const edges = registry.getSnapshot().consumptions;
  assert(dFull.status === 'DECOMPOSED-ALL-PREREQUISITES-STAGED'
    && edges.length === 2 && new Set(edges.map((e) => e.axis)).size === 2,
    'C4-STAGE: both certified prerequisites resolve to STAGED rungs; TWO consumption edges recorded — the dependency chain is real',
    `status=${dFull.status} edges=${edges.length}`);

  // ── STAGES 5+6 — held-out compound scoring, transfer, climb ───────────────
  const wC = await scoreComposed(compoundJudge, 2, 5, 0);
  const wNeg = wC !== null && wC.p / wC.q < 0;
  const wNonInt = wC !== null && !isIntegerRatio(wC.p, wC.q);
  zoneC.recordHeldOutScore(zoneCId, 'C1-compound-instance-solutions', {
    check: 'held-out-score', demandsScored: 1, demandsAnswered: wC !== null ? 1 : 0, scoredBlind: true,
    detail: `composed-universe enumeration answered u = ${wC?.p}/${wC?.q}; below zero AND non-integer — both staged axes exercised`,
  }, SCORER);
  const c1Final = zoneC.getSnapshot(zoneCId).properties.find((p) => p.propertyId === 'C1-compound-instance-solutions')!;
  assert(wC !== null && wNeg && wNonInt && c1Final.standing === 'eligible',
    'C5-RECONSTRUCT/CLIMB: composed universe answers the compound demand (u = −5/2: below zero ∧ non-integer); C1 → ELIGIBLE',
    `witness=${wC?.p}/${wC?.q} standing=${c1Final.standing}`);

  const FRESH_COMPOUND: Array<[number, number, number]> = [[3, 7, 0], [4, 3, 1], [5, 8, 6]];   // → −7/3, −1/2, −2/5
  let freshCompoundOk = 0;
  for (const [a, b, t] of FRESH_COMPOUND) {
    const eq = Eq(Add(Mul(C(a), V('u')), C(b)), C(t)) as MathEquation;
    const out = await classifyCompoundSort(eq, 'nonnegative', compoundJudge);
    const oCert = (out as { wallEvent?: { witness: CompoundSortCertificate } }).wallEvent?.witness;
    const w = await scoreComposed(compoundJudge, a, b, t);
    if (oCert !== undefined && oCert.axesNeeded.length === 2
      && w !== null && w.p / w.q < 0 && !isIntegerRatio(w.p, w.q)) freshCompoundOk++;
  }
  assert(freshCompoundOk === 3,
    'C6-VERIFY (transfer): 3/3 fresh compound poses — each walls in ALL three sub-sorts (certified) and solves only in the composed sort with a below-zero non-integer witness',
    `${freshCompoundOk}/3`);

  // Mode isolation after EVERYTHING: the untouched base classifier still refuses
  // the compound pose — nothing was installed anywhere.
  const stillRefused = await classify(compoundPose, 'nonnegative', judge);
  const noActuator = ['unlock', 'install', 'promote', 'graduate', 'grant'].every(
    (m) => typeof (registry as unknown as Record<string, unknown>)[m] === 'undefined'
      && typeof (zoneC as unknown as Record<string, unknown>)[m] === 'undefined');
  assert(stillRefused.status === 'REJECTED-invalid' && noActuator,
    'C7-GOVERNANCE: base classifier UNTOUCHED still refuses the compound pose; registry + zone expose NO unlock/install/promote/graduate/grant method',
    stillRefused.status);
  mark('4 (staging consumed) + 5 (transfer) + 6 (climb)', dFull.status === 'DECOMPOSED-ALL-PREREQUISITES-STAGED' && freshCompoundOk === 3 && c1Final.standing === 'eligible',
    `compound demand routed THROUGH 2 staged rungs (2 consumption edges); scored u=−5/2 in the composed universe; fresh transfer 3/3; C1 eligible; NOTHING installed (order-dependence controls: empty→missing both, sign-only→missing denominator, partial chain consumes nothing)`);

  // ═══════════════ CROSS-DOMAIN — gametheory consumes the math0-staged rung ═
  console.log('\n━━ CROSS-DOMAIN: a gametheory demand consumes the math0-staged denominator rung ━━\n');
  const g2disc = discoverBestResponsePattern([T_G2A, G1_STRICTNESS_FIXTURE.game, T_SKEW, T_TRI]);
  if (!('status' in g2disc) || g2disc.status !== 'DISCOVERED_BR_PATTERN_CANDIDATE') throw new Error('G2 prereq failed');
  const g2Pattern = g2disc as BestResponsePatternRecord;
  const g3bdisc = discoverProfileClassifier([T_G2A, T_PD, T_COORD, G1_STRICTNESS_FIXTURE.game, T_NOPURE], g2Pattern);
  if (!('status' in g3bdisc) || g3bdisc.status !== 'DISCOVERED_PROFILE_CLASSIFIER_CANDIDATE') throw new Error('G3B prereq failed');
  const g3bClassifier = g3bdisc as ProfileClassifierRecord;
  const wdisc = discoverNoPureWallClassifier([T_PD, T_COORD, T_NOPURE, CYCLE_PLUS_EQ], g2Pattern, g3bClassifier);
  if (!('status' in wdisc) || wdisc.status !== 'DISCOVERED_WALL_CLASSIFIER_CANDIDATE') throw new Error('G4 prereq failed');
  const g4Wall = wdisc as WallClassifierRecord;

  const n3 = WallLedger.count();
  const mixedJudge = new MixedBoundaryJudge();
  const gOut = await certifyMixedStrategyBoundary(H_ASYM, mixedJudge);
  const gCtrl = await certifyMixedStrategyBoundary(T_PD, mixedJudge);
  const recsG = sliceSince(n3);
  const gWall = (gOut as { status: string }).status === 'BLOCKED-mixed-strategy-object-required';
  assert(gWall && recsG.length === 1 && recsG[0].context.domain === 'gametheory'
    && (gCtrl as { status: string }).status === 'PURE-PROFILE-SOLVABLE',
    'X1-DETECT: mixed-strategy object wall fires on the held-out no-pure game and is RECORDED (gametheory domain); pure-solvable control does not wall');

  // Corroboration through the spine: the domain's own G4 rung certifies the
  // same boundary (below the held-out rung, so usable pre-scoring).
  const g4res = await resolveOnSpine({ domain: 'gametheory', pose: { kind: 'find-no-pure-wall', game: H_ASYM }, ctx: { rung: 'G4', g2Pattern, g3bClassifier, wallClassifier: g4Wall } });
  assert((g4res.outcome as { status: string }).status === 'SOLVED-valid-no-pure-wall',
    'X1b: the domain\'s own G4 rung (through resolveOnSpine) corroborates: no pure profile survives');

  const gAxis = (recsG[0].witness as { wallEvent?: { witness?: { axis?: string } } })?.wallEvent?.witness?.axis
    ?? (recsG[0].witness as { witness?: { axis?: string } })?.witness?.axis;
  const gRung = registry.lookup(typeof gAxis === 'string' ? gAxis : '(none)');
  assert(gRung !== null && gRung.axis === 'denominator' && gRung.provenance.length === 5,
    'X2-ROUTE: the recorded demand\'s axis resolves to the STAGED rung reconstructed from MATH0 events (5 math0 boundary events in its provenance)',
    `axis=${String(gAxis)}`);
  const gEdge = gRung !== null ? registry.consume(gRung.rungId, 'gametheory mixed-strategy demand (held-out 2×2 no-pure game)', [canonicalKey(recsG[0])]) : null;
  assert(gEdge !== null && registry.getSnapshot().consumptions.length === 3,
    'X3-STAGE: CROSS-DOMAIN consumption edge recorded — a rung staged from math0 events consumed by a gametheory demand');

  // HELD-OUT SCORING — the ONLY place G5 machinery is touched. Through the spine.
  const { discoverMixedSupportRule } = await import('../src/domains/gametheory/g5MixedSupport');
  const mdisc = discoverMixedSupportRule([ASYM_MIX, T_NOPURE, T_COORD, T_PD], new Set([0, 1]));
  if (!('rule' in mdisc)) throw new Error('G5 rule discovery failed');
  const g5res = await resolveOnSpine({
    domain: 'gametheory', pose: { kind: 'close-g4-wall-with-mixed', game: H_ASYM },
    ctx: { rung: 'G5', g2Pattern, g3bClassifier, g4WallClassifier: g4Wall, mixedRule: mdisc },
  });
  const g5out = g5res.outcome as { status: string; record?: { rowP0: { num: number; den: number }; colQ0: { num: number; den: number } } };
  const probs = g5out.record ? [g5out.record.rowP0, g5out.record.colQ0] : [];
  const allNonInteger = probs.length === 2 && probs.every((r) => r.den > 1);
  const interior = probs.length === 2 && probs.every((r) => r.num > 0 && r.num < r.den);
  assert(g5res.verdict === 'solved' && g5out.status === 'SOLVED-valid-g4-wall-closed-by-bounded-mixed-candidate'
    && allNonInteger && interior
    && g5out.record!.rowP0.num === 3 && g5out.record!.rowP0.den === 4
    && g5out.record!.colQ0.num === 2 && g5out.record!.colQ0.den === 5,
    'X4-SCORE: held-out G5 (through resolveOnSpine) answers with exact probability objects 3/4 and 2/5 — non-integer (denominator > 1), interior: exactly the staged axis\'s object family, and unreachable in any integer sort',
    `status=${g5out.status} probs=${probs.map((r) => `${r.num}/${r.den}`).join(',')}`);
  mark('cross-domain reuse (gametheory → math0-staged rung)', gEdge !== null && g5res.verdict === 'solved' && allNonInteger,
    `gametheory wall recorded → axis 'denominator' → staged rung SR from MATH0 events consumed (edge 3) → held-out G5 via the shared spine answers 3/4, 2/5 (non-integer, interior). Claim scope: REUSE of a staged rung across domains — NOT autonomous reconstruction of G5.`);

  // ═══════════════ THE THIRD AXIS — algebraic (the generality probe) ════════
  console.log('\n━━ THIRD AXIS: algebraic-object boundary — detection generality past the staged axes ━━\n');
  const n4 = WallLedger.count();
  const sq = (d: number): MathEquation => Eq(Mul(V('u'), V('u')), C(d)) as MathEquation;
  const alg2 = await probeAlgebraicBoundary(sq(2), compoundJudge);
  const alg3 = await probeAlgebraicBoundary(sq(3), compoundJudge);
  const alg5 = await probeAlgebraicBoundary(sq(5), compoundJudge);
  const algSq = await probeAlgebraicBoundary(sq(9), compoundJudge);        // 3·3 — in-sort
  const algNeg = await probeAlgebraicBoundary(sq(-4), compoundJudge);      // no real object
  const recsAlg = sliceSince(n4);
  const algWalls = recsAlg.filter((r) => r.wall_type === 'BLOCKED-algebraic-object-required');
  const algCert = (alg2 as { wallEvent?: { witness: AlgebraicCertificate } }).wallEvent?.witness;
  assert([alg2, alg3, alg5].every((o) => (o as { status: string }).status === 'BLOCKED-algebraic-object-required')
    && algCert !== undefined && algCert.integerUNSAT === true && algCert.realSAT === true && algCert.axis === 'algebraic'
    && (algSq as { status: string }).status === 'IN-SORT-SOLVABLE'
    && (algNeg as { status: string }).status === 'REJECTED-invalid'
    && algWalls.length === 3 && recsAlg.length === 4,
    'T1-DETECT (third axis): u·u∈{2,3,5} wall BLOCKED-algebraic-object-required (integer ∃ UNSAT ⇒ rational UNSAT by the monic bridge; real ∃ SAT); perfect square in-sort; negative radicand REJECTED-invalid (recorded as a boundary-REJECTED record, foreign to the family — the ablation\'s treatment); in-sort control unrecorded',
    `walls=${algWalls.length} recs=${recsAlg.length}`);
  assert(registry.lookup('algebraic') === null,
    'T2-ROUTE: no staged rung covers axis \'algebraic\' — the registry misses honestly (NEW-RUNG-REQUIRED shape; reconstruction blocked on a director-designed representation, no held-out ground truth exists)');
  mark('third-axis generality (algebraic — detection half)', recsAlg.length === 3 && registry.lookup('algebraic') === null,
    'the axis vocabulary extends past the staged pair on real certificates (monic square fragment; NIA+NRA); the RUNG half is deliberately unbuilt — no algebraic ground truth exists in-repo, so the family terminates at the R2 dossier (director-gated), the correct governance shape');

  // ═══════════════ R2 wiring — object-wall families route to DOSSIER ════════
  console.log('\n━━ R2 wiring: object-demanding families detected AND routed (dossier, proposal-only) ━━\n');
  const compoundRecs = [...WallLedger.getRecords()].filter((r) => r.wall_type === 'BLOCKED-compound-sort-object-required');
  const fams = detectFamilies(compoundRecs, 3);
  assert(fams.length === 1 && fams[0].records.length >= 4,
    'R2a: the recurring compound family IS detected (k≥3 distinct witnesses)',
    `families=${fams.length} witnesses=${fams[0]?.records.length}`);
  assert(routeOf('BLOCKED-compound-sort-object-required') === 'dossier'
    && routeOf('BLOCKED-negative-object-required') === 'dossier'
    && routeOf('BLOCKED-wider-sort-object-required') === 'dossier'
    && routeOf('BLOCKED-algebraic-object-required') === 'dossier'
    && routeOf('BLOCKED-mixed-strategy-object-required') === 'dossier'
    && routeOf('REFUSED-something-unknown') === 'unclassified',
    'R2b: the router now knows every object-demanding wall type → DOSSIER (representation-shaped a priori — practice cannot invent objects); unknown tags stay fail-closed');
  const r2Compound = await respondToBoundaryFamilies(compoundRecs, {});
  const r2Alg = await respondToBoundaryFamilies(recsAlg, {});
  assert(r2Compound.length === 1 && r2Compound[0].route === 'dossier' && r2Compound[0].shape === 'representation'
    && r2Compound[0].dossier !== undefined && r2Compound[0].dossier.status === 'NEW-OBJECT-PROPOSED'
    && r2Alg.length === 1 && r2Alg[0].dossier !== undefined && r2Alg[0].dossier.witnesses.length === 3,
    'R2c: respondToBoundaryFamilies emits proposal-only NEW-OBJECT-PROPOSED dossiers for the compound AND algebraic families (terminal; no capability lever — the director decides)');
  // ── the object-family responder: dossiers WITH registry cross-reference ────
  const ofr = respondToObjectFamilies(compoundRecs, registry);
  const ofrAlg = respondToObjectFamilies(recsAlg, registry);
  const dCompound = ofr.dossiers[0];
  const dAlg = ofrAlg.dossiers[0];
  const axesArr = Array.isArray(dCompound?.axes) ? dCompound.axes : [];
  const signXref = axesArr.find((a) => a.axis === 'sign');
  const denXref = axesArr.find((a) => a.axis === 'denominator');
  const regRungIds = new Set(registry.getSnapshot().rungs.map((r) => r.rungId));
  assert(ofr.dossiers.length === 1 && signXref?.routing === 'SATISFIED-BY-STAGED-RUNG' && denXref?.routing === 'SATISFIED-BY-STAGED-RUNG'
    && signXref.stagedRung !== undefined && denXref.stagedRung !== undefined
    && regRungIds.has(signXref.stagedRung.rungId) && regRungIds.has(denXref.stagedRung.rungId)
    && dCompound.practiceApplicability === 'inapplicable-representation-shaped'
    && dCompound.proposal.includes('DIRECTOR review requested'),
    'M1: object-family responder — the compound family\'s dossier cross-references BOTH staged rungs (real registry ids); practice explicitly inapplicable-representation-shaped; proposal-only',
    `axes=${JSON.stringify(axesArr.map((a) => `${a.axis}:${a.routing}`))}`);
  const algAxes = Array.isArray(dAlg?.axes) ? dAlg.axes : [];
  assert(ofrAlg.dossiers.length === 1 && algAxes.length === 1 && algAxes[0].axis === 'algebraic'
    && algAxes[0].routing === 'NEW-RUNG-REQUIRED' && algAxes[0].stagedRung === undefined
    && dAlg.proposal.includes('DIRECTOR-designed representation'),
    'M2: the algebraic family\'s dossier names its axis NEW-RUNG-REQUIRED and asks for a director-designed representation (no staged rung claimed, none exists)');
  // responder blindness + no-lever greps (the module can report, never act)
  const ofrSrc = src('src/spike/math0ObjectFamilyResponder.ts');
  assert(![/numberSystems/, /rationalObjects/, /g5MixedSupport/, /recordHeldOutScore/, /\.consume\(/, /\.stage\(/].some((re) => re.test(ofrSrc)),
    'M3: responder source is BLIND and LEVERLESS — no judge/domain imports, no scoring call, no consume/stage call (read-only lookup; report, not routing)');

  // ── the shared lifecycle surface: one trace vocabulary across domains ──────
  const traceSign = assembleLifecycleTrace({
    subject: 'sign rung', domain: 'math0',
    wallRecords: recsA, caseArtifact: caseA,
    zone: { snapshot: zoneA.getSnapshot(zoneAId), propertyIds: ['P1-instance-solutions', 'P2-zero-sum-partners'] },
    stagedRung: registry.getSnapshot().rungs.find((r) => r.axis === 'sign')!,
    consumptionEdges: registry.getSnapshot().consumptions.filter((e) => e.axis === 'sign'),
  });
  const traceAlg = assembleLifecycleTrace({
    subject: 'algebraic family', domain: 'math0',
    wallRecords: algWalls,
    dossier: { status: dAlg.status, proposal: dAlg.proposal },
  });
  const stagesOf = (t: typeof traceSign): string[] => t.stages.map((s) => s.stage);
  assert(JSON.stringify(stagesOf(traceSign)) === JSON.stringify(['wall-recorded', 'case-framed', 'zone-admitted', 'held-out-scored', 'eligibility', 'staged', 'consumed'])
    && traceSign.governance.installed === false && traceSign.governance.terminus === 'eligibility',
    'L1: lifecycle trace (sign rung) — all seven reconstruction stages present in canonical order; governance: installed=false, terminus=eligibility');
  assert(JSON.stringify(stagesOf(traceAlg)) === JSON.stringify(['wall-recorded', 'dossier-proposed'])
    && traceAlg.governance.installed === false && traceAlg.governance.terminus === 'dossier',
    'L2: lifecycle trace (algebraic family) — the representation-needed path reads wall-recorded → dossier-proposed; installed=false, terminus=dossier (same vocabulary, different honest terminus)');
  mark('shared lifecycle surface', traceSign.governance.terminus === 'eligibility' && traceAlg.governance.terminus === 'dossier',
    'ONE lifecycle vocabulary (wall→frame→admit→score→eligibility→stage→consume | wall→dossier) assembled read-only from domain-sovereign artifacts; installed=false structurally on every trace — lifecycle/governance/evidence discipline shared, solvers NOT unified (domain packs sovereign)');

  mark('R2 wiring (object walls → dossier)', r2Compound[0]?.dossier !== undefined && r2Alg[0]?.dossier !== undefined,
    'family detection + routing now WIRED for all object-demanding wall types (math0 + gametheory): dossier route, proposal-only, fail-closed default intact; math0 practice-bands remain inapplicable BY EVIDENCE SHAPE (no practice-shaped math0 wall type exists — bounded-search exhaustion is typed UNKNOWN-verifier, deliberately not a wall)');

  // ═══════════════ blindness + provenance discipline (source level) ═════════
  console.log('\n━━ Source-level blindness greps (the ablation discipline, extended) ━━\n');
  const producerSrc = src('src/spike/wallForcedExtensionCase.ts');
  const producerBlind = ![/signed/i, /negative/i, /\bunlock/i, /inverse/i, /numberSystems/i, /rationalObjects/i, /g5MixedSupport/i]
    .some((re) => re.test(producerSrc));
  const registrySrc = src('src/spike/stagedRungRegistry.ts');
  const decomposerSrc = src('src/spike/math0AxisDecomposer.ts');
  const routingBlind = ![/numberSystems/i, /rationalObjects/i, /g5MixedSupport/i, /z3-solver/i, /compoundSortClassifier/i]
    .some((re) => re.test(registrySrc) || re.test(decomposerSrc));
  assert(producerBlind, 'BLIND-1: producer source stays blind to answer-rung vocabulary (banned tokens absent, slice 5 included)');
  assert(routingBlind, 'BLIND-2: registry + decomposer import NO judge and NO answer machinery (routing is blind; scoring stays the trusted director path)');

  // ═══════════════ THE REPORT ═══════════════
  console.log('\n═══ FULL-LOOP REPORT — the six stages ═══');
  for (const f of fired) {
    console.log(`  ${f.fired ? '✔ FIRED' : '✘ DID NOT FIRE'}  ${f.stage}`);
    console.log(`      ${f.evidence}`);
  }
  const snap = registry.getSnapshot();
  console.log('\n  CONSUMPTION LEDGER (the compounding audit trail):');
  for (const e of snap.consumptions) console.log(`    ${e.rungId} [${e.axis}] ← ${e.consumer}`);
  console.log('\n  PRECISE TERMINUS: every rung and the compound case stop at graduation-');
  console.log('  ELIGIBILITY; staging is a routing fact, not an install; the consumption');
  console.log('  ledger records the dependency chain; the base classifiers are untouched');
  console.log('  and still refuse everything they refused before. Held-out machinery was');
  console.log('  touched ONLY inside scoring steps (trusted director/harness path —');
  console.log('  OI-ECN-116 scorer-token still open; ZERO responder-side callers).');
  console.log('  NO install · NO promotion · NO merge — the loop terminates here.');

  console.log(`\n═══ HARNESS COMPLETE: ${pass} passed, ${fail} failed ═══`);
  if (fail > 0) { for (const f of failures) console.log(`  ✗ ${f}`); process.exit(1); }
}

main().catch((e) => { console.error('HARNESS CRASHED (itself a failure):', e); process.exit(1); });
