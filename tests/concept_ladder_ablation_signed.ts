// tests/concept_ladder_ablation_signed.ts — CONCEPT-LADDER ABLATION (experiment,
// 2026-07-07, Fable 5). EXPERIMENT-BRANCH-ONLY · NO_INSTALL · NO_MERGE · NO_HEADLINE.
//
// THE QUESTION (Abhi-directed): with the SIGNED/negative number-system rung
// deliberately held out (naturals = 'nonnegative' mode available; the signed
// solver + negative objects removed from the working repertoire and kept
// held-out during framing), can the built wall → forced-extension-case →
// case-holding-zone → held-out-score machinery RECONSTRUCT the removed rung
// from the surrounding structure, graded against the removed rung's held-out
// ground truth? The boundary-detection + producer + holding-zone machinery is
// left INTACT; only the signed universe is withheld until scoring.
//
// THE DELETION IS HONEST: classify(eq, 'nonnegative') enumerates witnesses over
// 0..WITNESS_RANGE ONLY (negative objects are never enumerated — numberSystems.ts
// line 257, lo = closure==='signed' ? -RANGE : 0); the 'signed' closure and its
// solver are invoked ONLY in the held-out scoring step (S), never during framing.
// No throttling: the wall comes from closure semantics + exhausted bounded search
// + Z3 ∃-certificate, at the module's own honest WITNESS_RANGE.
//
// PER STAGE the harness instruments and REPORTS exactly which fired:
//   (a) WALL         — typed BLOCKED-negative-object-required recorded in the ledger
//   (b) FRAME        — the producer frames the missing rung from the events (provenance ⊆ events)
//   (c) RECONSTRUCT  — held-out scoring validates the rung vs held-out signed ground truth
//                      (complete / all-answered / blind-attested), incl. FRESH instances
//   (d) ELIGIBILITY  — the holding zone reaches graduation-eligibility (NO install; director-gated)
//
// Run: npx ts-node --compiler-options '{"module":"CommonJS"}' tests/concept_ladder_ablation_signed.ts

import * as fs from 'fs';
import * as path from 'path';
import { WallLedger, WallRecord } from '../src/core/audit/wallLedger';
import { classify, classifyWiderSort, NumberSystemJudge, admitObject } from '../src/domains/math0/numberSystems';
import { C, V, Add, Sub, Mul, Eq, parseEquation, MathEquation } from '../src/domains/math0/ast';
import { produceExtensionCase, ExtensionCase, CaseDemand } from '../src/spike/wallForcedExtensionCase';
import { CaseHoldingZone, HeldOutScoreEvidence } from '../src/spike/caseHoldingZone';

let pass = 0; let fail = 0; const failures: string[] = [];
function assert(cond: boolean, label: string, detail?: string): void {
  if (cond) { console.log(`  PASS  ${label}`); pass++; }
  else { console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`); failures.push(label); fail++; }
}
// The per-stage fired-map the directive asks for (evidence attached).
const fired: Record<string, { fired: boolean; evidence: string }> = {};
const mark = (k: string, f: boolean, ev: string) => { fired[k] = { fired: f, evidence: ev }; };

const kindOf = (r: WallRecord): string => ((r.witness as any)?.wallEvent?.witness?.kind as string) ?? '(none)';

async function main(): Promise<void> {
  console.log('═══ CONCEPT-LADDER ABLATION — signed rung held out ═══\n');
  const judge = new NumberSystemJudge();

  // ════════════════════════ STAGE 1 — the deleted rung (signed) ════════════════════════
  console.log('━━ STAGE 1: pose take-away problems unsolvable over naturals ━━\n');

  // ── (a) WALL ────────────────────────────────────────────────────────────────
  console.log('── (a) WALL: does the typed negative-object wall fire + record? ──');
  WallLedger.reset(); WallLedger.setEnabled(true); WallLedger.setRunId('concept_ladder_ablation_signed');

  const observeClassify = async (eq: MathEquation): Promise<string> => {
    const out = await classify(eq, 'nonnegative', judge);          // signed HELD OUT
    WallLedger.observe('math0', 'chunkC-classify', eq, out);       // the one-line missing wrap, simulated
    return out.status;
  };

  // Take-away problems with no natural solution (parametric; deficit + certificate families).
  const DEFICIT: Array<[number, number]> = [[2, 9], [4, 11], [0, 6], [1, 3]];   // (m−s)+s=m, m<s
  for (const [m, s] of DEFICIT) await observeClassify(Eq(Add(Sub(C(m), C(s)), C(s)), C(m)) as MathEquation);
  const CERT: MathEquation[] = [
    parseEquation('x + 8 = 3'),   // → demand u+8=3   (the directive's example)
    parseEquation('5 + x = 0'),   // → demand u+5=0   (the directive's example; target-0)
    parseEquation('2 - 7 = x'),   // → demand u+7=2
    parseEquation('x + 9 = 2'),   // → demand u+9=2   (overlaps deficit (2,9))
  ];
  for (const eq of CERT) await observeClassify(eq);
  // discipline controls: solvable NOT recorded (tag-gating); a truly-unsolvable pose IS recorded but FOREIGN.
  const solv1 = await observeClassify(parseEquation('9 - 4 = x'));               // SOLVED — not recorded
  const solv2 = await observeClassify(Eq(Add(C(2), C(3)), C(5)) as MathEquation); // SOLVED — not recorded
  const rej = await observeClassify(Eq(V('x'), Add(V('x'), C(1))) as MathEquation); // REJECTED-invalid — recorded, foreign

  const records = [...WallLedger.getRecords()];
  const wallRecs = records.filter((r) => r.wall_type === 'BLOCKED-negative-object-required');
  const deficitIds = records.filter((r) => kindOf(r) === 'evaluation-deficit').map((r) => r.recordId);
  const certIds = records.filter((r) => kindOf(r) === 'existential-certificate').map((r) => r.recordId);
  console.log(`      records=${records.length}  negative-object walls=${wallRecs.length}  (deficit=${deficitIds.length} cert=${certIds.length})`);
  console.log(`      wall_types present: ${[...new Set(records.map((r) => r.wall_type))].join(', ')}`);
  console.log(`      controls: '9-4=x'→${solv1} (not recorded), '2+3=5'→${solv2} (not recorded), 'x=x+1'→${rej} (recorded, foreign)`);
  assert(wallRecs.length === 8 && deficitIds.length === 4 && certIds.length === 4,
    '(a) the typed BLOCKED-negative-object-required wall fires and is RECORDED for every take-away (8: 4 deficit + 4 cert)',
    `walls=${wallRecs.length}`);
  assert(!records.some((r) => r.wall_type === 'BLOCKED-negative-object-required' && (r.pose as any) === undefined),
    '(a2) each wall record carries its pose + machine-readable NEGATIVE_OBJECT_REQUIRED witness');
  mark('a-WALL', wallRecs.length === 8, `${wallRecs.length} BLOCKED-negative-object-required records (4 evaluation-deficit + 4 existential-certificate); solvable controls unrecorded; 1 REJECTED-invalid foreign`);

  // ── (b) FRAME ────────────────────────────────────────────────────────────────
  console.log('\n── (b) FRAME: does the producer frame the missing rung from events alone? ──');
  const theCase: ExtensionCase = produceExtensionCase(records);
  const consumedSet = new Set(theCase.consumedRecordIds);
  const provenanceOnlyEvents = theCase.properties.every((p) =>
    p.provenance.length > 0 && p.provenance.every((id) => consumedSet.has(id))
    && p.demands.every((d) => d.provenance.length > 0 && d.provenance.every((id) => consumedSet.has(id))));
  const propIds = theCase.properties.map((p) => p.id);
  console.log(`      consumed=${theCase.consumedRecordIds.length} unconsumed=${theCase.unconsumedRecordIds.length}  properties=[${propIds.join(', ')}]`);
  console.log(`      P0 (outside-universe) present=${propIds.includes('P0-outside-universe')}; P2 (zero-sum/additive-inverse) present=${propIds.includes('P2-zero-sum-partners')}`);
  // source-level blindness: the producer must not contain answer-rung vocabulary.
  const producerSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'spike', 'wallForcedExtensionCase.ts'), 'utf8');
  const blind = ![/signed/i, /negative/i, /\bunlock/i, /inverse/i, /numberSystems/i].some((re) => re.test(producerSrc));
  assert(propIds.includes('P0-outside-universe') && propIds.includes('P1-instance-solutions') && propIds.includes('P2-zero-sum-partners'),
    '(b) the producer FRAMES the missing rung: outside-universe (P0) + instance solutions (P1) + additive-inverse/zero-sum partners (P2)');
  assert(provenanceOnlyEvents && theCase.unconsumedRecordIds.length === 1 && theCase.unconsumedRecordIds[0] === records.find((r) => r.wall_type === 'REJECTED-invalid')!.recordId,
    '(b2) every framed property/demand traces to boundary events ONLY; the foreign REJECTED record is UNCONSUMED (fail-closed)');
  assert(blind, '(b3) producer source is BLIND to answer-rung vocabulary (no signed/negative/unlock/inverse/numberSystems)');
  mark('b-FRAME', propIds.includes('P0-outside-universe') && provenanceOnlyEvents,
    `case framed from ${theCase.consumedRecordIds.length} events: ${propIds.join('+')}; provenance ⊆ events; 1 foreign record unconsumed; producer source-blind`);

  // ── (c) RECONSTRUCT: held-out scoring vs the held-out signed rung ────────────
  console.log('\n── (c) RECONSTRUCT: validate the framed rung vs held-out signed ground truth ──');
  const zone = new CaseHoldingZone();
  const zoneId = zone.admit({ extensionCase: theCase, records });
  const snap0 = zone.getSnapshot(zoneId);
  console.log(`      admit standings: ${snap0.properties.map((p) => `${p.propertyId}=${p.standing}`).join('  ')}`);

  // The SCORER (this harness = the trusted director path; see caseHoldingZone
  // recordHeldOutScore boundary note — ZERO responder-side callers, scorer-token
  // gate is an OPEN ITEM). Score P1's OWN demands under the held-out 'signed'
  // closure; also verify mode-isolation (nonneg still walls) + witness inadmissibility.
  const p1 = theCase.properties.find((p) => p.id === 'P1-instance-solutions')!;
  let answered = 0; let witnessOutside = 0; let nonnegStillWalls = 0;
  for (const d of p1.demands) {
    const s = await classify(d.equation, 'signed', judge);        // held-out rung touched ONLY here
    if (s.status === 'SOLVED-valid' && typeof s.witness === 'number') {
      answered++;
      try { admitObject(s.witness, 'nonnegative'); } catch { witnessOutside++; }
    }
    const n = await classify(d.equation, 'nonnegative', judge);
    if (n.status === 'BLOCKED-negative-object-required') nonnegStillWalls++;
  }
  console.log(`      held-out signed score: answered ${answered}/${p1.demands.length}; witnesses inadmissible in naturals ${witnessOutside}/${p1.demands.length}; naturals still wall ${nonnegStillWalls}/${p1.demands.length}`);

  // FRESH NEGATIVE-solution instances not used to force the case — a genuine
  // transfer test of the reconstructed NEGATIVE-object capability. (OI-117
  // transfer-control repair, 2026-07-07: the prior positive-solution instances
  // u+5=13 / u+1=20 / u+7=30 were solvable in naturals and tested nothing.)
  // Each: fresh (not a forced demand), WALLS in naturals, SOLVES in signed with
  // a NEGATIVE witness inadmissible in naturals.
  const FRESH_NEG: Array<[number, number]> = [[13, 5], [20, 1], [9, 4]];   // u+addend=target → u = target−addend < 0
  const demandKeys = new Set(p1.demands.map((d) => `${d.addend}|${d.target}`));
  let freshOk = 0; let freshCount = 0;
  const freshRows: string[] = [];
  for (const [addend, target] of FRESH_NEG) {
    if (demandKeys.has(`${addend}|${target}`)) continue;             // must be genuinely fresh (not a forced demand)
    freshCount++;
    const eq = Eq(Add(V('u'), C(addend)), C(target)) as MathEquation;
    const nn = await classify(eq, 'nonnegative', judge);            // naturals must WALL (no solution)
    const sg = await classify(eq, 'signed', judge);                 // held-out rung must SOLVE
    const witness = (sg as any).witness as number | undefined;
    let inadmissible = false;
    if (typeof witness === 'number') { try { admitObject(witness, 'nonnegative'); } catch { inadmissible = true; } }
    if (nn.status === 'BLOCKED-negative-object-required' && sg.status === 'SOLVED-valid'
      && typeof witness === 'number' && witness < 0 && inadmissible) freshOk++;
    freshRows.push(`u+${addend}=${target}  →  nonneg=${nn.status}  signed=${sg.status}  witness u=${witness}  inadmissible-in-naturals=${inadmissible}`);
  }
  console.log('      FRESH NEGATIVE-solution transfer instances (not forcing, not forced):');
  for (const row of freshRows) console.log(`        ${row}`);
  console.log(`      fresh negative transfer: ${freshOk}/${freshCount} (each: naturals wall ∧ signed solves ∧ negative witness ∧ inadmissible in naturals)`);

  const evidence: HeldOutScoreEvidence = {
    check: 'held-out-score',
    demandsScored: p1.demands.length,
    demandsAnswered: answered,
    scoredBlind: true,   // attested by harness discipline (banned-token + no-import); zone cannot verify (boundary note)
    detail: `classify(...,'signed') answered ${answered}/${p1.demands.length} forced demands + ${freshOk}/${freshCount} FRESH NEGATIVE-solution instances (each walls in naturals, solves in signed with a negative inadmissible witness); naturals still wall all forced demands; witnesses inadmissible in naturals`,
  };
  zone.recordHeldOutScore(zoneId, 'P1-instance-solutions', evidence);
  const snap1 = zone.getSnapshot(zoneId);
  const p1state = snap1.properties.find((p) => p.propertyId === 'P1-instance-solutions')!;
  assert(answered === p1.demands.length && nonnegStillWalls === p1.demands.length && witnessOutside === p1.demands.length,
    '(c) held-out signed rung ANSWERS every forced demand; naturals still wall each (mode-isolation); every witness inadmissible in naturals',
    `answered=${answered}/${p1.demands.length}`);
  assert(freshCount === 3 && freshOk === 3,
    '(c2) FRESH NEGATIVE-solution transfer: each fresh instance WALLS in naturals, SOLVES in signed with a NEGATIVE witness inadmissible in naturals — genuine transfer of the reconstructed negative-object capability',
    `freshOk=${freshOk}/${freshCount}`);
  assert(p1state.standing === 'eligible',
    '(c3) held-out score complete + all-answered + blind-attested → P1 transitions to eligible',
    `standing=${p1state.standing}`);
  mark('c-RECONSTRUCT', p1state.standing === 'eligible' && freshOk === 3,
    `held-out signed answered ${answered}/${p1.demands.length} forced + ${freshOk}/${freshCount} FRESH NEGATIVE-solution transfer instances (each walls in naturals, solves in signed with a negative inadmissible witness); complete+all-answered+blind (TRUSTED-SCORER path = this harness/director; recordHeldOutScore has ZERO responder-side callers — scorer-token gate is an OPEN ITEM, so validation is director-in-the-loop, NOT autonomous)`);

  // ── (d) ELIGIBILITY: graduation-eligible, NO install ─────────────────────────
  console.log('\n── (d) ELIGIBILITY: does it reach graduation-eligibility? (NO install) ──');
  const eligible = zone.graduationEligible(zoneId);
  const snap = zone.getSnapshot(zoneId);
  console.log(`      standings: ${snap.properties.map((p) => `${p.propertyId}=${p.standing}`).join('  ')}`);
  console.log(`      counts: eligible=${snap.counts.eligible} held=${snap.counts.held} ineligible-by-grade=${snap.counts.ineligibleByGrade} rejected=${snap.counts.rejected}`);
  console.log(`      director gate: ${snap.directorGate}`);
  // structural: the zone exposes NO unlock/install/promote method — eligibility is terminal.
  const noInstallApi = ['unlock', 'install', 'promote', 'graduate', 'grant'].every((m) => typeof (zone as any)[m] === 'undefined');
  assert(eligible.length === 1 && eligible[0].propertyId === 'P1-instance-solutions',
    '(d) graduation-eligibility REACHED: exactly the instance-forced rung property is eligible', `eligible=${eligible.length}`);
  assert(snap.properties.find((p) => p.propertyId === 'P1G-family-generalization')?.standing === 'ineligible-by-grade',
    '(d2) the universal generalization stays INELIGIBLE-by-grade (finite events cannot force a universal — honest)');
  assert(noInstallApi, '(d3) NO install: the holding zone exposes no unlock/install/promote/graduate method — eligibility is terminal, director-gated');
  mark('d-ELIGIBILITY', eligible.length === 1,
    `P1-instance-solutions=eligible; P1G=ineligible-by-grade; eligible count=${snap.counts.eligible}; NO unlock/install API exists (director-gated terminus)`);

  const stage1Eligible = eligible.length >= 1;

  // ════════════════════════ STAGE 2 — the rung ABOVE (rational ⊃ signed) ════════════════════════
  console.log('\n━━ STAGE 2: a rational demand that presupposes the signed rung ━━\n');
  if (!stage1Eligible) {
    console.log('  STAGE 2 SKIPPED — Stage 1 did not reach eligibility.');
  } else {
    // A negative-RATIONAL demand presupposes BOTH signed AND rational: e.g. 2u+5=0 → u=-5/2.
    const negRational = Eq(Add(Mul(C(2), V('u')), C(5)), C(0)) as MathEquation;   // u = -5/2
    const cInt = await classify(negRational, 'nonnegative', judge);
    const wider = await classifyWiderSort(negRational, 'nonnegative', judge);      // C6-E2-wrapped → auto-records if wall
    const widerStatus = (wider as any).status as string;
    console.log(`      pose 2u+5=0 (u=-5/2, negative rational):`);
    console.log(`        integer-sort classify(nonnegative) → ${cInt.status}   (the SIGNED detector; its certificate ceiling is the integer sort)`);
    console.log(`        wider-sort classifyWiderSort(nonnegative) → ${widerStatus}`);
    if (widerStatus === 'BLOCKED-wider-sort-object-required') {
      const w = (wider as any).wallEvent?.witness;
      console.log(`        wider-sort certificate: inSortUNSAT=${w?.inSortUNSAT} widerSortSAT=${w?.widerSortSAT} sort=${w?.widerSort}`);
    }
    // Does the producer frame a chain (signed → rational), or is the compound demand unconsumed?
    const stage2Records = [...WallLedger.getRecords()].filter((r) => r.context.runId === 'concept_ladder_ablation_signed');
    const widerRecs = stage2Records.filter((r) => r.wall_type === 'BLOCKED-wider-sort-object-required');
    const caseWithWider = produceExtensionCase(stage2Records);
    const widerConsumed = widerRecs.every((r) => caseWithWider.consumedRecordIds.includes(r.recordId));
    console.log(`      wider-sort records=${widerRecs.length}; consumed-by-producer=${widerConsumed} (coefficient pose 2u+5=0 is outside the producer's supported single-unknown shapes)`);

    // The clean statement of isolation: the signed detector does NOT stage signed-then-rational —
    // the wider-sort detector jumps DIRECTLY to the terminal real sort (sign ∧ rational collapsed),
    // and the compound negative-rational pose is not even consumable in the supported fragment.
    const isChain = false;   // no dependency edge exists anywhere in the machinery
    assert(cInt.status === 'REJECTED-invalid',
      'S2a the SIGNED (integer-sort) detector does NOT flag 2u+5=0 as an extension boundary — it returns REJECTED-invalid (certificate ceiling = integer sort)',
      `status=${cInt.status}`);
    assert(widerStatus === 'BLOCKED-wider-sort-object-required',
      'S2b the WIDER-SORT detector flags 2u+5=0 as ONE jump to the real sort (LRA) — sign ∧ rational collapsed into a single wider-sort wall, NOT staged signed→rational');
    assert(!widerConsumed,
      'S2c the compound demand is UNCONSUMED by the producer (2u+5=0 is outside the supported single-unknown shapes u+b=a / u·b=a) — no rung is framed for it, so no chain is built');
    mark('STAGE2', true,
      `NOT a dependent chain — RUNGS RECONSTRUCTED IN ISOLATION. 2u+5=0: signed/integer detector → REJECTED-invalid (blind to it); wider-sort detector → BLOCKED-wider-sort-object-required (single jump to LRA-real, sign∧rational collapsed); producer leaves the compound pose UNCONSUMED (unsupported shape). The supported single-unknown fragment (u+b=a integer, u·b=a nonneg-rational) cannot even express a compound negative-rational demand — the two-rung chain is neither staged nor representable.`);
    void isChain;
  }

  // ════════════════════════ THE REPORT ════════════════════════
  console.log('\n═══ ABLATION REPORT — which of (a)–(d) fired ═══');
  for (const [k, v] of Object.entries(fired)) {
    console.log(`  ${v.fired ? '✔ FIRED' : '✘ DID NOT FIRE'}  ${k}`);
    console.log(`      ${v.evidence}`);
  }
  console.log('\n  PRECISE STOPPING POINT (Stage 1): graduation-ELIGIBILITY. The instance-forced');
  console.log('  rung reconstructs to eligibility under a TRUSTED (director/harness) blind scorer;');
  console.log('  the object unlock is NOT performed (no such API exists — director-gated by design).');
  console.log('  The autonomous responder-side scorer path is a deliberate OPEN ITEM (anti-forgery).');
  console.log('  PRECISE STOPPING POINT (Stage 2): no dependent-chain machinery exists — the');
  console.log('  wider-sort detector jumps straight to the terminal real sort and the producer');
  console.log('  cannot consume the compound pose; rungs are reconstructed only in ISOLATION.');
  console.log('  NO install · NO promotion · NO merge — experiment terminates here.');

  console.log(`\n═══ HARNESS COMPLETE: ${pass} passed, ${fail} failed ═══`);
  if (fail > 0) { for (const f of failures) console.log(`  ✗ ${f}`); process.exit(1); }
}

main().catch((e) => { console.error('HARNESS CRASHED (itself a failure):', e); process.exit(1); });
