// gametheory/g2BestResponseDiscovery.ts — G2: BEST RESPONSE DISCOVERED.
// CAPTURE-MODE (2026-07-03, Fable 5, Monday G2 directive; spec §4-G2 + §12.1).
//
// THE DISCOVERY SHAPE (the G1/Batch-2 pattern, third strategic rung): a grammar
// of candidate SELECTORS over formal parameters — quantifier×comparator folds
// over OWN payoffs, positional heuristics, and wrong-target folds — DELIBERATELY
// containing the classic fakes: the strict-max fold (dies on ties: returns a
// hole where the tied set should be), the ∃ folds (sometimes-better / too-
// permissive), the min fold (wrong direction), first/last-action heuristics
// (tie-collapse + positional bias), the equality-only fold, the opponent-payoff
// fake (maximizes the WRONG player's payoff), and the inverted-player fake
// (reads the payoff table transposed). Each candidate generates a claimed
// best-response SET per (player, opponent-action) context on training games;
// every claimed set is judged by the semantic verifier (exhaustive non-strict
// maximality — the sole ACCEPT). Selection gates (Monday directive, all three):
//   SOUNDNESS        — one judge-rejected claimed set kills the fold;
//   USEFULNESS       — missing a judge-confirmed best response kills the fold
//                      (every finite context HAS a nonempty BR set — a fold
//                      that returns nothing for a context has missed it);
//   TIE COMPLETENESS — returning a proper subset when tied maxima exist kills
//                      the fold (this is the incomplete-set rejection).
// THE PRE-REGISTERED TIE FIXTURE (G1_STRICTNESS_FIXTURE, reused as G2 pressure):
// at (player 0, opponent x) both actions pay 3 — the strict-max fold and both
// positional heuristics die THERE, on the fixture that was armed at G0.
// Expected unique survivor: {forall, ≥} over own payoffs = maximal-payoff set
// construction. NOT hard-coded: the survivor is selected under judgment.
//
// NON-STRICT VS G1: G1's dominance is strict `>` and stays strict (preserved,
// ladder-checked). G2's best response is non-strict maximality `≥` BY DEFINITION
// — a tie widens the set. Neither comparator leaks into the other's lane.
//
// BIRTH BRANDING (the council caveat, applied to G2 from day one): Codex+Gemini
// flagged G1's caller-supplied pattern records as copyable ("unbranded pattern
// records"). G2 pattern records are BRANDED AT BIRTH in a module-private WeakSet
// by the discovery driver; handleG2Pose REJECTS unbranded records (typed as
// oracle-leak: a hand-built pattern record is an answer-carrier bypassing
// discovery). The brand is unforgeable from outside this module. (Retrofitting
// the same brand to G1 is queued as its own hardening commit — not smuggled
// into G2 scope.)
//
// G2 boundaries: single-context best response only. NO iteration, NO fixed
// points, NO equilibrium, NO Pareto, NO cycling, NO probability, NO expected
// payoff, NO Nash/LP, NO R-MUL. G3+/probability pose kinds are typed walls.

import { NormalFormGame, PlayerIndex, ActionIndex } from './types';
import { observeWallsSync } from '../../core/audit/wallLedger';
import { CostCounterSink } from '../../core/audit/costCounterSink';
import { ambientCostSink, runWithOptionalSink } from '../../core/audit/ambientCostSink';
import { validateFiniteGame } from './validate';
import { scanForbiddenFields } from './antiSmuggling';
import { certifyHardenedArtifact } from './certificates';
import {
  ResponseCollection, makeResponseCollection,
  verifyBestResponseSetCandidate, buildBestResponseEvidenceRecord, verifyBestResponseEvidenceRecord,
  BestResponseEvidenceRecord,
} from './bestResponse';

// ── the candidate-selector grammar (contains the fakes ON PURPOSE) ────────────
export type BRQuantifier = 'forall' | 'exists';
export type BRComparator = 'ge' | 'gt' | 'le' | 'lt' | 'eq';
export type BRSelector =
  | { family: 'fold'; quantifier: BRQuantifier; comparator: BRComparator }   // over OWN payoffs, B ranges over OTHER own actions
  | { family: 'first-action' }                                               // positional heuristic
  | { family: 'last-action' }                                                // positional heuristic
  | { family: 'opponent-payoff' }                                            // maximizes the WRONG player's payoff (∀≥ over opponent payoffs)
  | { family: 'inverted-player' };                                           // reads the payoff table TRANSPOSED (square games only)

export const BR_GRAMMAR: BRSelector[] = [
  ...(['forall', 'exists'] as BRQuantifier[]).flatMap(q =>
    (['ge', 'gt', 'le', 'lt', 'eq'] as BRComparator[]).map(c => ({ family: 'fold' as const, quantifier: q, comparator: c }))),
  { family: 'first-action' },
  { family: 'last-action' },
  { family: 'opponent-payoff' },
  { family: 'inverted-player' },
];
// THE GRAMMAR IS IMMUTABLE (Codex-round-1 collateral finding): discovered
// records used to alias grammar entries by reference, so mutating one record's
// selector corrupted the grammar and every sibling record — the snapshot gate
// caught it in-ladder. Structural fix: records own DEEP COPIES of their
// selector (see discovery driver), and the grammar itself is frozen so no
// path can rewrite the candidate space.
BR_GRAMMAR.forEach(s => Object.freeze(s));
Object.freeze(BR_GRAMMAR);
// 14 candidates; exactly one should survive judgment. The grammar covers every
// fake Monday's directive names: strict-max (fold forall-gt), exists-ge (too
// permissive), exists-gt (sometimes-better), min direction (forall-le / lt),
// first/last-action heuristics, equality-only (forall-eq / exists-eq),
// opponent-payoff fake, inverted-player fake.

export const brSelectorName = (s: BRSelector): string =>
  s.family === 'fold' ? `fold-${s.quantifier}-${s.comparator}` : s.family;

const CMP: Record<BRComparator, (a: number, b: number) => boolean> = {
  ge: (a, b) => a >= b, gt: (a, b) => a > b, le: (a, b) => a <= b, lt: (a, b) => a < b, eq: (a, b) => a === b,
};

const ownPayAt = (game: NormalFormGame, player: PlayerIndex, own: ActionIndex, opp: ActionIndex): number =>
  player === 0 ? game.table[own][opp].p0 : game.table[opp][own].p1;
const oppPayAt = (game: NormalFormGame, player: PlayerIndex, own: ActionIndex, opp: ActionIndex): number =>
  player === 0 ? game.table[own][opp].p1 : game.table[opp][own].p0;

/** Apply a candidate selector at one (player, opponent-action) context: which
 *  own actions does it CLAIM as the best-response set? This is the GENERATOR
 *  side — it proposes a set; it never accepts. Returns the claimed action list
 *  (possibly empty = the selector claims nothing here, which usefulness kills),
 *  or null when the selector is undefined for the context (inverted-player on
 *  non-square games) — also a usefulness death. */
export function applyBRSelector(sel: BRSelector, game: NormalFormGame, player: PlayerIndex, opponentAction: ActionIndex): ActionIndex[] | null {
  ambientCostSink()?.enumerationStep();   // §1.4 observation: one candidate-selector application (no engine effect)
  const n = game.actions[player].length;
  const all = Array.from({ length: n }, (_, a) => a as ActionIndex);

  switch (sel.family) {
    case 'fold': {
      // A is claimed iff QUANTIFIER over other own actions B≠A of CMP(pay(A), pay(B))
      return all.filter(a => {
        const pa = ownPayAt(game, player, a, opponentAction);
        const others = all.filter(b => b !== a);
        if (others.length === 0) return true;                 // single-action degenerate: trivially maximal
        const results = others.map(b => CMP[sel.comparator](pa, ownPayAt(game, player, b, opponentAction)));
        return sel.quantifier === 'forall' ? results.every(r => r) : results.some(r => r);
      });
    }
    case 'first-action': return [0];
    case 'last-action': return [n - 1];
    case 'opponent-payoff': {
      // the altruist fake: ∀≥ maximality over the OPPONENT's payoff at each own action
      return all.filter(a => {
        const pa = oppPayAt(game, player, a, opponentAction);
        return all.every(b => pa >= oppPayAt(game, player, b, opponentAction));
      });
    }
    case 'inverted-player': {
      // reads the table TRANSPOSED (own action indexed into the opponent slot).
      // Only defined on square games; undefined contexts return null (no claim).
      const nOpp = game.actions[player === 0 ? 1 : 0].length;
      if (n !== nOpp) return null;
      const invPay = (a: ActionIndex): number =>
        player === 0 ? game.table[opponentAction][a].p0 : game.table[a][opponentAction].p1;
      return all.filter(a => all.every(b => invPay(a) >= invPay(b)));
    }
  }
}

// ── the discovered pattern record (BRANDED AT BIRTH) ──────────────────────────
export interface BestResponsePatternRecord {
  selector: BRSelector;                           // expected: {fold, forall, ge}
  candidatesTried: number;
  survivors: number;
  deaths: Array<{ selector: string; cause: string }>;   // per-fake death causes (the selection story)
  trainingGames: number;
  trainingContexts: number;                       // (game, player, opponentAction) triples judged
  status: 'DISCOVERED_BR_PATTERN_CANDIDATE';
  caveats: string[];
}

// module-private, unforgeable birth brand + BIRTH SNAPSHOT (the council-caveat
// fix, G2 edition — HARDENED per Codex G2 round 1: an identity-only brand lets
// a legitimately-born record be MUTATED after discovery and still pass the gate
// (Codex's probe: swap pattern.selector to last-action post-birth). That is the
// exact seam the Chunk-G rejection named and the post-H retro sweep closed
// registry-wide: brands must carry SNAPSHOTS, not just identity. The WeakMap
// holds the canonical serialization taken AT BIRTH by the only legitimate
// producer; the gate re-serializes at use and any drift is a typed rejection.
// The registry is the authority; the record object is just a handle.)
const BR_PATTERN_BRAND = new WeakSet<object>();
const BR_PATTERN_BIRTH_SNAPSHOT = new WeakMap<object, string>();

const canonicalPatternSerialization = (r: BestResponsePatternRecord): string => JSON.stringify({
  selector: r.selector, candidatesTried: r.candidatesTried, survivors: r.survivors,
  deaths: r.deaths, trainingGames: r.trainingGames, trainingContexts: r.trainingContexts,
  status: r.status, caveats: r.caveats,
});
// NOTE: serialization is key-order-sensitive by design — the ONLY legitimate
// producer is discoverBestResponsePattern, so ANY structural difference at use
// time (content, shape, or key order) means the record is not what was born.
// Over-strict is fail-closed here, and fail-closed is correct.

export const isBrandedBestResponsePattern = (r: unknown): boolean =>
  typeof r === 'object' && r !== null && BR_PATTERN_BRAND.has(r);

export type PatternIntegrityVerdict = { ok: true } | { ok: false; reason: string };

/** The full integrity gate: identity brand AND birth-snapshot agreement.
 *  Unbranded (fabricated/hand-built) and mutated-after-birth records both fail,
 *  with distinct reasons. Used by handleG2Pose before any pattern reuse. */
export function verifyBestResponsePatternIntegrity(r: unknown): PatternIntegrityVerdict {
  if (typeof r !== 'object' || r === null || !BR_PATTERN_BRAND.has(r)) {
    return { ok: false, reason: 'pattern record is not birth-branded by discoverBestResponsePattern (fabricated/hand-built pattern records are oracle vectors)' };
  }
  const birth = BR_PATTERN_BIRTH_SNAPSHOT.get(r);
  if (birth === undefined) return { ok: false, reason: 'pattern record has no birth snapshot (brand/snapshot desync — fail closed)' };
  const now = canonicalPatternSerialization(r as BestResponsePatternRecord);
  if (now !== birth) return { ok: false, reason: 'pattern record MUTATED after birth (current content diverges from the birth snapshot — a swapped selector or tampered discovery story is an oracle vector)' };
  return { ok: true };
}

/** THE DISCOVERY DRIVER. Every selector in the grammar generates a claimed
 *  best-response set for EVERY (player, opponent-action) context on every
 *  training game; the semantic set judge is the SOLE accept authority.
 *  Death causes are typed: UNSOUND (judged invalid — a non-maximal member),
 *  TIE-INCOMPLETE (judged incomplete — a tied maximum omitted; Monday's gate 3),
 *  MISSED-CONTEXT (empty/undefined claim where a judge-confirmed BR set exists —
 *  every finite context has one). The unique survivor is BRANDED AT BIRTH. */
export function discoverBestResponsePattern(trainingGames: NormalFormGame[], sink?: CostCounterSink):
  BestResponsePatternRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: string[] } {
  // §1.4 cost observation (design §2): optional trailing sink bound ambiently
  // for this call; omitted → byte-identical behavior. Logic untouched below.
  return runWithOptionalSink(sink, () => discoverBestResponsePatternInner(trainingGames));
}

function discoverBestResponsePatternInner(trainingGames: NormalFormGame[]):
  BestResponsePatternRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: string[] } {
  const deaths: Array<{ selector: string; cause: string }> = [];
  const survivors: BRSelector[] = [];
  let contexts = 0;

  for (const sel of BR_GRAMMAR) {
    const name = brSelectorName(sel);
    let dead = false;
    let contextCount = 0;
    for (let gi = 0; gi < trainingGames.length && !dead; gi++) {
      const game = trainingGames[gi];
      for (const player of [0, 1] as PlayerIndex[]) {
        if (dead) break;
        const oppCount = game.actions[player === 0 ? 1 : 0].length;
        for (let o: ActionIndex = 0; o < oppCount && !dead; o++) {
          contextCount++;
          const claimed = applyBRSelector(sel, game, player, o);
          if (claimed === null || claimed.length === 0) {
            // every finite context has a nonempty judge-confirmed BR set — an
            // empty/undefined claim IS a missed best response (usefulness gate)
            deaths.push({ selector: name, cause: `MISSED-CONTEXT: no claim at (game ${gi}, player ${player}, oppAction ${o}) where a judge-confirmed best response exists` });
            dead = true; break;
          }
          const collection = makeResponseCollection(claimed);
          if (collection === null) {
            deaths.push({ selector: name, cause: `MALFORMED-CLAIM: at (game ${gi}, player ${player}, oppAction ${o})` });
            dead = true; break;
          }
          const j = verifyBestResponseSetCandidate(game, player, o, collection);
          if (j.verdict === 'REJECTED-invalid-best-response') {
            deaths.push({ selector: name, cause: `UNSOUND: claimed non-maximal action ${j.nonMaximalWitness} (pay ${j.witnessPayoff} < max ${j.maximalPayoff}) at (game ${gi}, player ${player}, oppAction ${o})` });
            dead = true; break;
          }
          if (j.verdict === 'REJECTED-incomplete-best-response-set') {
            deaths.push({ selector: name, cause: `TIE-INCOMPLETE: omitted tied maximal action ${j.omittedMaximalWitness} (max ${j.maximalPayoff}) at (game ${gi}, player ${player}, oppAction ${o}) — tie collapse` });
            dead = true; break;
          }
          if (j.verdict !== 'VALID-BEST-RESPONSE-SET') {
            deaths.push({ selector: name, cause: `MALFORMED-CLAIM: ${j.verdict} at (game ${gi}, player ${player}, oppAction ${o})` });
            dead = true; break;
          }
        }
      }
    }
    if (!dead) survivors.push(sel);
    contexts = Math.max(contexts, contextCount);
  }

  if (survivors.length !== 1) return { status: 'NO-UNIQUE-SURVIVOR', survivors: survivors.map(brSelectorName) };
  const record: BestResponsePatternRecord = {
    selector: { ...survivors[0] },   // DEEP COPY (flat union): the record OWNS its selector — never an alias into the frozen grammar
    candidatesTried: BR_GRAMMAR.length, survivors: 1, deaths,
    trainingGames: trainingGames.length, trainingContexts: contexts,
    status: 'DISCOVERED_BR_PATTERN_CANDIDATE',
    caveats: [
      'grammar-bounded selection under verifier pressure (the MUL-from-68 / G1 standard) — the selector grammar is designed, the survivor is selected',
      'single-context best response only; BR dynamics/iteration is G3 territory and does not exist here',
      'pattern record is BRANDED AT BIRTH (module-private WeakSet) — unbranded records are rejected at the pose surface (council caveat, G2-native fix)',
    ],
  };
  BR_PATTERN_BRAND.add(record);
  BR_PATTERN_BIRTH_SNAPSHOT.set(record, canonicalPatternSerialization(record));   // the snapshot IS the brand's content half
  return record;
}

// ── the G2 pose surface ───────────────────────────────────────────────────────
export type G2Outcome =
  | { status: 'SOLVED-valid-singleton-best-response-set'; record: BestResponseEvidenceRecord }
  | { status: 'SOLVED-valid-tied-best-response-set'; record: BestResponseEvidenceRecord; note: string }
  | { status: 'SOLVED-valid-best-response-set'; records: BestResponseEvidenceRecord[]; note: string }   // the per-opponent-action MAPPING
  | { status: 'REJECTED-invalid-best-response'; witness: string }
  | { status: 'REJECTED-incomplete-best-response-set'; witness: string }
  | { status: 'REJECTED-oracle-leak'; rejected: string }
  | { status: 'REJECTED-named-game-routing'; rejected: string }
  | { status: 'REJECTED-malformed-game'; reason: string }
  | { status: 'REJECTED-live-artifact-certificate'; reason: string }
  | { status: 'BLOCKED-probability-before-G5'; rejected: string }
  | { status: 'BLOCKED-unsupported-game-shape'; reason: string }
  | { status: 'BLOCKED-discovery-not-implemented-G3'; requested: string }
  | { status: 'UNKNOWN-verifier'; where: string };

const G3PLUS_KINDS = [
  'find-equilibrium', 'find-nash', 'solve-game', 'find-pareto', 'find-fixed-point',
  'iterate-best-response', 'iterate-elimination', 'best-response-dynamics', 'find-cycle',
];
const PROBABILITY_KINDS = ['expected-payoff', 'mixed-strategy', 'find-mixed-equilibrium', 'construct-distribution'];

/** The G2 entry: pose → gates → validate → BRANDED-pattern check → apply the
 *  DISCOVERED selector (reuse) → judge every claimed set → evidence records
 *  (recomputed-agreement-verified) → typed outcomes. The singleton/tied label
 *  split happens HERE at the boundary and ONLY here — the record's container
 *  is the same ResponseCollection type in both cases (§12.1: everything below
 *  the label is cardinality-blind). */
function handleG2PoseInner(pose: unknown, pattern: BestResponsePatternRecord): G2Outcome {
  const gate = scanForbiddenFields(pose);
  if (!gate.ok) {
    if (gate.family === 'oracle') return { status: 'REJECTED-oracle-leak', rejected: gate.rejected };
    if (gate.family === 'named-game') return { status: 'REJECTED-named-game-routing', rejected: gate.rejected };
    return { status: 'BLOCKED-probability-before-G5', rejected: gate.rejected };
  }
  if (pose === null || typeof pose !== 'object') return { status: 'REJECTED-malformed-game', reason: 'pose must be an object' };
  const p = pose as Record<string, unknown>;
  const kind = typeof p.kind === 'string' ? p.kind : '(missing)';
  if (G3PLUS_KINDS.includes(kind)) return { status: 'BLOCKED-discovery-not-implemented-G3', requested: kind };
  if (PROBABILITY_KINDS.includes(kind)) return { status: 'BLOCKED-probability-before-G5', rejected: `pose kind '${kind}'` };
  if (kind !== 'find-best-response' && kind !== 'find-best-response-mapping' && kind !== 'verify-best-response') {
    return { status: 'BLOCKED-unsupported-game-shape', reason: `unknown G2 pose kind '${kind}' (fail-closed)` };
  }

  // THE INTEGRITY GATE (council caveat + Codex G2 round 1): a pattern record
  // not born in the discovery driver is an answer-carrier, and a record MUTATED
  // after birth is a swapped answer-carrier wearing a legitimate brand. Both
  // fail loud — identity AND birth-snapshot agreement are required.
  const integrity = verifyBestResponsePatternIntegrity(pattern);
  if (!integrity.ok) {
    return { status: 'REJECTED-oracle-leak', rejected: integrity.reason };
  }

  const v = validateFiniteGame(p.game);
  if (!v.ok) {
    const o = v.outcome;
    if (o.status === 'REJECTED-oracle-leak') return { status: 'REJECTED-oracle-leak', rejected: o.rejected };
    if (o.status === 'REJECTED-named-game-routing') return { status: 'REJECTED-named-game-routing', rejected: o.rejected };
    if (o.status === 'BLOCKED-probability-before-G5') return { status: 'BLOCKED-probability-before-G5', rejected: o.rejected };
    if (o.status === 'BLOCKED-unsupported-game-shape') return { status: 'BLOCKED-unsupported-game-shape', reason: o.reason };
    if (o.status === 'REJECTED-malformed-game') return { status: 'REJECTED-malformed-game', reason: o.reason };
    return { status: 'UNKNOWN-verifier', where: 'validateFiniteGame' };
  }
  const game = v.game;

  // pose-field shape checks BEFORE dereference (the poseShapeOk lesson)
  if (p.player !== 0 && p.player !== 1) return { status: 'REJECTED-malformed-game', reason: 'invalid player index' };
  const player = p.player as PlayerIndex;
  const oppCount = game.actions[player === 0 ? 1 : 0].length;

  // ── verify-best-response: judge a CALLER-proposed candidate set (the judgment
  //    surface for the invalid/incomplete typed rejections) ──
  if (kind === 'verify-best-response') {
    if (!Number.isInteger(p.opponentAction) || (p.opponentAction as number) < 0 || (p.opponentAction as number) >= oppCount) {
      return { status: 'REJECTED-malformed-game', reason: 'opponent action index out of range' };
    }
    const collection = Array.isArray(p.responses) ? makeResponseCollection(p.responses as ActionIndex[]) : null;
    if (collection === null) return { status: 'REJECTED-malformed-game', reason: 'responses must be a non-empty duplicate-free action list' };
    const j = verifyBestResponseSetCandidate(game, player, p.opponentAction as ActionIndex, collection);
    if (j.verdict === 'REJECTED-invalid-best-response') {
      return { status: 'REJECTED-invalid-best-response', witness: `action ${j.nonMaximalWitness} (pay ${j.witnessPayoff}) is below max ${j.maximalPayoff} — not a best response` };
    }
    if (j.verdict === 'REJECTED-incomplete-best-response-set') {
      return { status: 'REJECTED-incomplete-best-response-set', witness: `tied maximal action ${j.omittedMaximalWitness} (max ${j.maximalPayoff}) omitted — ties are mandatory members, no tie-breaking` };
    }
    if (j.verdict === 'REJECTED-malformed-candidate') return { status: 'REJECTED-malformed-game', reason: j.reason };
    const rec = buildBestResponseEvidenceRecord(player, p.opponentAction as ActionIndex, collection, j, 'reused');
    const echo = verifyBestResponseEvidenceRecord(game, rec);
    if (!echo.ok) return { status: 'UNKNOWN-verifier', where: `evidence-record recomputation failed: ${echo.reason}` };
    // CERTIFICATE ARTIFACT (cross-rung hardening 2026-07-05): the accepted verify
    // output is a sanitized frozen branded certificate — never a live object a
    // consumer could mutate post-verdict. rec is producer-built here, but the
    // certificate rule is applied uniformly across all accepted verify surfaces.
    const cert = certifyHardenedArtifact(rec);
    if (cert === null) return { status: 'REJECTED-live-artifact-certificate', reason: 'could not produce a sanitized certificate artifact' };
    return cert.candidateSet.actions.length === 1
      ? { status: 'SOLVED-valid-singleton-best-response-set', record: cert }
      : { status: 'SOLVED-valid-tied-best-response-set', record: cert, note: `${cert.candidateSet.actions.length} tied maximal actions — returned as a SET, never collapsed` };
  }

  // ── find-best-response / find-best-response-mapping: REUSE the discovered
  //    selector to PROPOSE; the judge ACCEPTS; evidence recomputed ──
  const solveContext = (opponentAction: ActionIndex): BestResponseEvidenceRecord | G2Outcome => {
    const claimed = applyBRSelector(pattern.selector, game, player, opponentAction);
    if (claimed === null || claimed.length === 0) return { status: 'UNKNOWN-verifier', where: `discovered selector produced no claim at oppAction ${opponentAction} — pattern/judge divergence, fail loud` };
    const collection = makeResponseCollection(claimed);
    if (collection === null) return { status: 'UNKNOWN-verifier', where: `discovered selector produced a malformed claim at oppAction ${opponentAction}` };
    const j = verifyBestResponseSetCandidate(game, player, opponentAction, collection);
    if (j.verdict !== 'VALID-BEST-RESPONSE-SET') return { status: 'UNKNOWN-verifier', where: `pattern proposed a set the judge rejected (${j.verdict}) at oppAction ${opponentAction} — pattern/judge divergence, fail loud` };
    const rec = buildBestResponseEvidenceRecord(player, opponentAction, collection, j, 'reused');
    const echo = verifyBestResponseEvidenceRecord(game, rec);
    if (!echo.ok) return { status: 'UNKNOWN-verifier', where: `evidence-record recomputation failed: ${echo.reason}` };
    return rec;
  };

  if (kind === 'find-best-response') {
    if (!Number.isInteger(p.opponentAction) || (p.opponentAction as number) < 0 || (p.opponentAction as number) >= oppCount) {
      return { status: 'REJECTED-malformed-game', reason: 'opponent action index out of range' };
    }
    const res = solveContext(p.opponentAction as ActionIndex);
    if (!('candidateSet' in res)) return res;
    return res.candidateSet.actions.length === 1
      ? { status: 'SOLVED-valid-singleton-best-response-set', record: res }
      : { status: 'SOLVED-valid-tied-best-response-set', record: res, note: `${res.candidateSet.actions.length} tied maximal actions — returned as a SET, never collapsed` };
  }

  // find-best-response-mapping: one record per opponent action — the BR MAPPING.
  // Cardinality-blind by construction: every context flows through the identical
  // path; singleton and tied sets sit side by side in the same records array.
  const records: BestResponseEvidenceRecord[] = [];
  for (let o: ActionIndex = 0; o < oppCount; o++) {
    const res = solveContext(o);
    if (!('candidateSet' in res)) return res;
    records.push(res);
  }
  return {
    status: 'SOLVED-valid-best-response-set', records,
    note: `best-response mapping for player ${player}: one judged set per opponent action (${records.length} contexts; sets of any cardinality share one container)`,
  };
}

// ── §C6-E2 passive wall ledger: OBSERVE-ONLY export wrap (zero solve effect) ──
// The inner handler is byte-identical; the wrap inspects the surfaced outcome,
// records typed walls (BLOCKED-/REFUSED-/REJECTED-), and returns THE SAME
// outcome reference (certificate identity/brands preserved). NO RESPONDERS:
// nothing reads the ledger to change a decision.
export const handleG2Pose = observeWallsSync('gametheory', 'G2', handleG2PoseInner);
