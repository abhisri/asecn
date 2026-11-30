// tests/oi116_scorer_token_controls.test.ts — OI-ECN-116 SCORER-TOKEN GATE
// CONTROLS (2026-07-09, Fable 5). SPIKE-BRANCH-ONLY · NO_HEADLINE.
//
// The gate under test: CaseHoldingZone constructed WITH a director-issued
// scorer authority refuses recordHeldOutScore() unless the IDENTICAL token
// object is presented (identity, not shape); refusal is fail-loud and
// records NOTHING. Legacy zones (no authority) keep pre-token behaviour
// byte-identically. The authority lives in a module-scoped WeakMap — a zone
// reference grants no path to it.
//
// Run: npm run test:oi116-scorer-token

import * as fs from 'fs';
import * as path from 'path';
import { WallRecord } from '../src/core/audit/wallLedger';
import { produceExtensionCase } from '../src/spike/wallForcedExtensionCase';
import { CaseHoldingZone, issueScorerToken, HeldOutScoreEvidence } from '../src/spike/caseHoldingZone';

let pass = 0; let fail = 0; const failures: string[] = [];
function assert(cond: boolean, label: string, detail?: string): void {
  if (cond) { console.log(`  PASS  ${label}`); pass++; }
  else { console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`); failures.push(label); fail++; }
}

// Minimal real boundary events (evaluation-deficit family) — enough for the
// producer to frame P0/P1, so the zone has a genuine 'held' property to score.
const rec = (id: string, minuend: number, subtrahend: number): WallRecord => ({
  version: 1,
  recordId: id,
  timestamp: '2026-07-09T00:00:00.000Z',
  context: { domain: 'math0', rung: 'oi116-controls', runId: 'oi116' },
  wall_type: 'BLOCKED-negative-object-required',
  pose: { kind: 'eq' },
  witness: { wallEvent: { closure: 'nonnegative', witness: { kind: 'evaluation-deficit', minuend, subtrahend, deficit: minuend - subtrahend } } },
});

const RECORDS: WallRecord[] = [rec('w1', 2, 9), rec('w2', 4, 11)];

function freshHeldZone(opts?: { scorerAuthority?: ReturnType<typeof issueScorerToken> }): { zone: CaseHoldingZone; zoneId: string; demandCount: number } {
  const theCase = produceExtensionCase(RECORDS);
  const zone = new CaseHoldingZone(opts);
  const zoneId = zone.admit({ extensionCase: theCase, records: RECORDS });
  const p1 = theCase.properties.find((p) => p.id === 'P1-instance-solutions')!;
  return { zone, zoneId, demandCount: p1.demands.length };
}

const goodEvidence = (n: number): HeldOutScoreEvidence => ({
  check: 'held-out-score', demandsScored: n, demandsAnswered: n, scoredBlind: true,
  detail: 'controls harness — trusted director path',
});

function p1state(zone: CaseHoldingZone, zoneId: string) {
  return zone.getSnapshot(zoneId).properties.find((p) => p.propertyId === 'P1-instance-solutions')!;
}

function main(): void {
  console.log('═══ OI-ECN-116 — SCORER-TOKEN GATE CONTROLS ═══\n');

  // ── C1: gated zone + CORRECT token → the positive path works ────────────────
  {
    const token = issueScorerToken();
    const { zone, zoneId, demandCount } = freshHeldZone({ scorerAuthority: token });
    zone.recordHeldOutScore(zoneId, 'P1-instance-solutions', goodEvidence(demandCount), token);
    assert(p1state(zone, zoneId).standing === 'eligible',
      'C1 gated zone + correct token: held → eligible (director/harness scoring still works)');
  }

  // ── C2: gated zone + MISSING token → fail-loud, NOTHING recorded ────────────
  {
    const token = issueScorerToken();
    const { zone, zoneId, demandCount } = freshHeldZone({ scorerAuthority: token });
    let threw = false;
    try { zone.recordHeldOutScore(zoneId, 'P1-instance-solutions', goodEvidence(demandCount)); }
    catch (e) { threw = /OI-ECN-116/.test((e as Error).message); }
    const st = p1state(zone, zoneId);
    assert(threw && st.standing === 'held' && st.verdicts.heldOutScore === null,
      'C2 missing token: throws the OI-116 refusal; standing stays held; NO evidence recorded',
      `threw=${threw} standing=${st.standing} evidence=${st.verdicts.heldOutScore === null ? 'null' : 'RECORDED'}`);
  }

  // ── C3: WRONG tokens — a structurally identical clone AND a second real
  //        issued token both refuse (authorization is identity, not shape) ─────
  {
    const token = issueScorerToken();
    const { zone, zoneId, demandCount } = freshHeldZone({ scorerAuthority: token });
    const clone = Object.freeze({ __scorerToken: true as const });
    const otherReal = issueScorerToken();
    let cloneThrew = false; let otherThrew = false;
    try { zone.recordHeldOutScore(zoneId, 'P1-instance-solutions', goodEvidence(demandCount), clone); }
    catch (e) { cloneThrew = /OI-ECN-116/.test((e as Error).message); }
    try { zone.recordHeldOutScore(zoneId, 'P1-instance-solutions', goodEvidence(demandCount), otherReal); }
    catch (e) { otherThrew = /OI-ECN-116/.test((e as Error).message); }
    const st = p1state(zone, zoneId);
    assert(cloneThrew && otherThrew && st.standing === 'held' && st.verdicts.heldOutScore === null,
      'C3 wrong token: a structural CLONE and a DIFFERENT issued token both refuse — identity, not shape; still nothing recorded');
  }

  // ── C4: LEGACY zone (no authority) → pre-token behaviour byte-identical ─────
  {
    const { zone, zoneId, demandCount } = freshHeldZone();
    zone.recordHeldOutScore(zoneId, 'P1-instance-solutions', goodEvidence(demandCount));
    assert(p1state(zone, zoneId).standing === 'eligible',
      'C4 legacy zone (no authority): tokenless scoring works exactly as before (transitional mode — dies at responder wiring)');
  }

  // ── C5: UNSUPPORTED SCORE ASSERTION — a correct token does NOT bypass the
  //        count-coherence gate (authorization ≠ truth) ────────────────────────
  {
    const token = issueScorerToken();
    const { zone, zoneId, demandCount } = freshHeldZone({ scorerAuthority: token });
    zone.recordHeldOutScore(zoneId, 'P1-instance-solutions',
      { check: 'held-out-score', demandsScored: demandCount + 5, demandsAnswered: demandCount + 5, scoredBlind: true, detail: 'over-claimed counts' },
      token);
    assert(p1state(zone, zoneId).standing === 'rejected',
      'C5 unsupported score assertion: over-claimed counts are REJECTED even with the correct token (the fail-closed count gate is orthogonal to authorization)');
  }

  // ── C6: the authority is UNREACHABLE from a zone reference ──────────────────
  {
    const token = issueScorerToken();
    const { zone } = freshHeldZone({ scorerAuthority: token });
    const instanceLeak = Object.entries(zone as unknown as Record<string, unknown>)
      .filter(([, v]) => v === token);
    const methodLeak = ['getScorerAuthority', 'getToken', 'authority'].some((m) => typeof (zone as unknown as Record<string, unknown>)[m] === 'function');
    assert(instanceLeak.length === 0 && !methodLeak,
      'C6 no leak: the injected authority is not an instance property and no getter exposes it (module-scoped WeakMap — a zone reference grants no path to its token)');
  }

  // ── C7: ZERO responder-side callers, machine-pinned ─────────────────────────
  {
    const SRC = path.join(__dirname, '..', 'src');
    const hits: string[] = [];
    const walk = (dir: string): void => {
      for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        if (fs.statSync(full).isDirectory()) { walk(full); continue; }
        if (!full.endsWith('.ts')) continue;
        if (full.endsWith(path.join('spike', 'caseHoldingZone.ts'))) continue;   // the definition itself
        const text = fs.readFileSync(full, 'utf8');
        if (text.includes('.recordHeldOutScore(')) hits.push(path.relative(SRC, full));
      }
    };
    walk(SRC);
    assert(hits.length === 0,
      'C7 zero responder-side callers of recordHeldOutScore anywhere in src/ (machine-pinned; scoring remains the director/harness path)',
      `hits=[${hits.join(', ')}]`);
  }

  console.log(`\n═══ OI-116 CONTROLS COMPLETE: ${pass} passed, ${fail} failed ═══`);
  if (fail > 0) { for (const f of failures) console.log(`  ✗ ${f}`); process.exit(1); }
}

main();
