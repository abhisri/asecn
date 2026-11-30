// gametheory/bestResponse.ts — G2 SEMANTIC JUDGE + unified response collection +
// evidence records. CAPTURE-MODE (2026-07-03, Fable 5, Monday G2 directive).
//
// THE JUDGE, not the finder: verifyBestResponseSetCandidate CHECKS a proposed
// best-response SET for (player, opponent action) by exhaustive payoff comparison
// over ALL of that player's own actions — non-strict maximality (≥), ties are
// VALID and must be complete. It never enumerates candidate sets, never searches,
// never selects. Rejections carry a WITNESS (the non-maximal action included, or
// the tied maximal action omitted) — the countermodel discipline.
//
// NON-STRICTNESS IS THE POINT AT G2 (spec §4-G2, Monday directive): unlike G1
// strict dominance, best response uses maximal payoff with ≥ — an action ties
// into the set, never breaks out of it. NO ARBITRARY TIE-BREAKING anywhere: a
// tie produces a LARGER SET, not a choice. G1's strict `>` is untouched by this
// module (G1 preservation is a ladder rung); the two comparators belong to two
// different earned concepts and neither leaks into the other.
//
// THE UNIFIED COLLECTION CONTAINER (spec §12.1, BINDING): singleton and tied
// best responses flow through ONE type, ResponseCollection. Nothing below the
// pose-outcome LABELER may branch on cardinality — a singleton is a set of size
// 1, not a special case. This is audit-checkable: the only `.length`-dependent
// branch on a collection in the G2 lane is the outcome-label selection at the
// pose boundary (singleton-label vs tied-label), which names the SAME object.

import { NormalFormGame, PlayerIndex, ActionIndex } from './types';
import { lookupPayoff } from './enumerate';
import { isExactInt } from './antiSmuggling';
import { ambientCostSink } from '../../core/audit/ambientCostSink';

// ── the unified collection container (ONE type, any cardinality) ──────────────
export interface ResponseCollection {
  readonly kind: 'response-collection';
  readonly actions: readonly ActionIndex[];       // canonical ascending order; ≥1 element
}

/** Sole constructor. Canonical ascending order (deterministic SET presentation —
 *  ordering a set is not tie-BREAKING: no element is dropped or preferred).
 *  Returns null on malformed input (empty, duplicates, non-integer) — the
 *  caller converts null into a typed rejection, never coerces. */
export function makeResponseCollection(actions: ActionIndex[]): ResponseCollection | null {
  if (!Array.isArray(actions) || actions.length === 0) return null;
  if (!actions.every(a => Number.isInteger(a) && a >= 0)) return null;
  if (new Set(actions).size !== actions.length) return null;
  return { kind: 'response-collection', actions: [...actions].sort((x, y) => x - y) };
}

// ── evidence records (H doctrine: evidence is a record, not a boolean) ────────
export interface BestResponseComparison {
  action: ActionIndex;                            // one of the player's OWN actions
  payoff: number;                                 // exact integer payoff at (action, opponentAction)
  comparedToMax: 'equal-to-max' | 'below-max';    // exact comparison result vs the maximal payoff
  included: boolean;                              // is this action in the candidate set?
  why: string;                                    // inclusion/exclusion reason, per action
}
export interface BestResponseEvidenceRecord {
  player: PlayerIndex;
  opponentAction: ActionIndex;                    // 2-player fragment: the opponent PROFILE is a single action (spec §8 scope)
  candidateSet: ResponseCollection;               // the unified container — singleton or tied, SAME type
  ownActions: ActionIndex[];                      // ALL of the player's available actions
  payoffs: Array<{ action: ActionIndex; payoff: number }>;   // payoff for EVERY own action, no sampling
  maximalPayoff: number;
  comparisons: BestResponseComparison[];          // per-action comparison + included/excluded + why
  verifierResult: string;
  provenance: 'discovered' | 'reused';
  caveats: string[];
  headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE';
}

export type BestResponseSetJudgment =
  | { verdict: 'VALID-BEST-RESPONSE-SET'; comparisons: BestResponseComparison[]; maximalPayoff: number; payoffs: Array<{ action: ActionIndex; payoff: number }> }
  | { verdict: 'REJECTED-invalid-best-response'; nonMaximalWitness: ActionIndex; witnessPayoff: number; maximalPayoff: number; comparisons: BestResponseComparison[] }
  | { verdict: 'REJECTED-incomplete-best-response-set'; omittedMaximalWitness: ActionIndex; maximalPayoff: number; comparisons: BestResponseComparison[] }
  | { verdict: 'REJECTED-malformed-candidate'; reason: string };

export type BestResponseMembershipJudgment =
  | { verdict: 'VALID-BEST-RESPONSE'; payoff: number; maximalPayoff: number }
  | { verdict: 'REJECTED-invalid-best-response'; betterActionWitness: ActionIndex; betterPayoff: number; ownPayoff: number }
  | { verdict: 'REJECTED-malformed-candidate'; reason: string };

const payAt = (game: NormalFormGame, player: PlayerIndex, own: ActionIndex, opp: ActionIndex): number | null => {
  const v = lookupPayoff(game, player === 0 ? { a0: own, a1: opp } : { a0: opp, a1: own });
  if (v === null) return null;
  const p = player === 0 ? v.p0 : v.p1;
  // P2/QA-GT-004: NaN / ±Infinity / non-integer / unsafe payoff → malformed via the
  // caller's null-check. NaN would otherwise be judged a VALID best response
  // (nothing beats NaN) or, as payoffs[0], reject every set.
  return isExactInt(p) ? p : null;
};

const shapeCheck = (game: NormalFormGame, player: unknown, opponentAction: unknown): string | null => {
  if (player !== 0 && player !== 1) return 'invalid player index';
  const opp: PlayerIndex = player === 0 ? 1 : 0;
  if (!Number.isInteger(opponentAction) || (opponentAction as number) < 0 || (opponentAction as number) >= game.actions[opp].length) {
    return 'opponent action index out of range';
  }
  return null;
};

/** MEMBERSHIP JUDGE (directive: verifyBestResponseCandidate): is ONE action a
 *  best response? A is valid iff NO alternative action earns strictly more —
 *  i.e. ∀B: pay(A) ≥ pay(B). Rejection carries the strictly-better witness. */
export function verifyBestResponseCandidate(
  game: NormalFormGame, player: PlayerIndex, opponentAction: ActionIndex, action: ActionIndex,
): BestResponseMembershipJudgment {
  ambientCostSink()?.judgeCall();   // §1.4 observation: one membership-judge invocation (no engine effect)
  const shapeErr = shapeCheck(game, player, opponentAction);
  if (shapeErr) return { verdict: 'REJECTED-malformed-candidate', reason: shapeErr };
  const n = game.actions[player].length;
  if (!Number.isInteger(action) || action < 0 || action >= n) return { verdict: 'REJECTED-malformed-candidate', reason: 'action index out of range' };
  const ownPay = payAt(game, player, action, opponentAction);
  if (ownPay === null) return { verdict: 'REJECTED-malformed-candidate', reason: 'payoff lookup failed' };
  for (let b: ActionIndex = 0; b < n; b++) {
    const pb = payAt(game, player, b, opponentAction);
    if (pb === null) return { verdict: 'REJECTED-malformed-candidate', reason: `payoff lookup failed at own action ${b}` };
    if (pb > ownPay) return { verdict: 'REJECTED-invalid-best-response', betterActionWitness: b, betterPayoff: pb, ownPayoff: ownPay };
  }
  return { verdict: 'VALID-BEST-RESPONSE', payoff: ownPay, maximalPayoff: ownPay };
}

/** SET JUDGE (directive: verifyBestResponseSetCandidate). Exhaustive over the
 *  player's own actions. The candidate set must contain EXACTLY the actions
 *  earning the maximal payoff: one non-maximal member → invalid (witness);
 *  one omitted tied maximum → incomplete (witness). Comparisons are recorded
 *  for the evidence record regardless of verdict. NO tie-breaking: ties widen
 *  the required set. */
export function verifyBestResponseSetCandidate(
  game: NormalFormGame, player: PlayerIndex, opponentAction: ActionIndex, candidate: ResponseCollection,
): BestResponseSetJudgment {
  ambientCostSink()?.judgeCall();   // §1.4 observation: one set-judge invocation (no engine effect)
  const shapeErr = shapeCheck(game, player, opponentAction);
  if (shapeErr) return { verdict: 'REJECTED-malformed-candidate', reason: shapeErr };
  if (candidate === null || typeof candidate !== 'object' || candidate.kind !== 'response-collection' || !Array.isArray(candidate.actions) || candidate.actions.length === 0) {
    return { verdict: 'REJECTED-malformed-candidate', reason: 'candidate must be a non-empty ResponseCollection (singletons and ties use the SAME container — §12.1)' };
  }
  const n = game.actions[player].length;
  if (!candidate.actions.every(a => Number.isInteger(a) && a >= 0 && a < n)) return { verdict: 'REJECTED-malformed-candidate', reason: 'candidate action index out of range' };
  if (new Set(candidate.actions).size !== candidate.actions.length) return { verdict: 'REJECTED-malformed-candidate', reason: 'duplicate actions in candidate set' };

  // exhaustive payoff read for EVERY own action (certification enumeration — judge tier)
  const payoffs: Array<{ action: ActionIndex; payoff: number }> = [];
  for (let a: ActionIndex = 0; a < n; a++) {
    const p = payAt(game, player, a, opponentAction);
    if (p === null) return { verdict: 'REJECTED-malformed-candidate', reason: `payoff lookup failed at own action ${a}` };
    payoffs.push({ action: a, payoff: p });
  }
  let maximalPayoff = payoffs[0].payoff;
  for (const { payoff } of payoffs) if (payoff > maximalPayoff) maximalPayoff = payoff;

  const inSet = new Set(candidate.actions);
  const comparisons: BestResponseComparison[] = payoffs.map(({ action, payoff }) => ({
    action, payoff,
    comparedToMax: payoff === maximalPayoff ? 'equal-to-max' : 'below-max',
    included: inSet.has(action),
    why: payoff === maximalPayoff
      ? (inSet.has(action) ? `maximal (${payoff} = max ${maximalPayoff}) and included` : `maximal (${payoff} = max ${maximalPayoff}) but OMITTED — tied maxima are mandatory members`)
      : (inSet.has(action) ? `non-maximal (${payoff} < max ${maximalPayoff}) but INCLUDED — not a best response` : `non-maximal (${payoff} < max ${maximalPayoff}), correctly excluded`),
  }));

  for (const c of comparisons) {
    if (c.included && c.comparedToMax === 'below-max') {
      return { verdict: 'REJECTED-invalid-best-response', nonMaximalWitness: c.action, witnessPayoff: c.payoff, maximalPayoff, comparisons };
    }
  }
  for (const c of comparisons) {
    if (!c.included && c.comparedToMax === 'equal-to-max') {
      return { verdict: 'REJECTED-incomplete-best-response-set', omittedMaximalWitness: c.action, maximalPayoff, comparisons };
    }
  }
  return { verdict: 'VALID-BEST-RESPONSE-SET', comparisons, maximalPayoff, payoffs };
}

export function buildBestResponseEvidenceRecord(
  player: PlayerIndex, opponentAction: ActionIndex, candidateSet: ResponseCollection,
  judgment: Extract<BestResponseSetJudgment, { verdict: 'VALID-BEST-RESPONSE-SET' }>,
  provenance: 'discovered' | 'reused',
): BestResponseEvidenceRecord {
  return {
    player, opponentAction, candidateSet,
    ownActions: judgment.payoffs.map(p => p.action),
    payoffs: judgment.payoffs,
    maximalPayoff: judgment.maximalPayoff,
    comparisons: judgment.comparisons,
    verifierResult: `maximal-payoff set at opponent action ${opponentAction}: ${candidateSet.actions.length} action(s) at max ${judgment.maximalPayoff} (exhaustive over ${judgment.payoffs.length} own actions, exact-integer)`,
    provenance,
    caveats: [
      'single-context best response (fixed opponent action) — iterated BR dynamics are G3 territory',
      'non-strict maximality by definition: ties are sets, never broken',
      '2-player fragment: the opponent profile is a single action (spec §8 scope)',
    ],
    headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE',
  };
}

/** EVIDENCE-RECORD JUDGE (directive: verifyBestResponseEvidenceRecord) — the
 *  recomputed-agreement doctrine (Chunk H): re-derive every claim in the record
 *  from the game itself and reject on ANY disagreement. A record is evidence
 *  only if the game still says what the record says. */
export function verifyBestResponseEvidenceRecord(
  game: NormalFormGame, record: BestResponseEvidenceRecord,
): { ok: boolean; reason?: string } {
  ambientCostSink()?.judgeCall();   // §1.4 observation: one evidence-recomputation-judge invocation (no engine effect)
  const shapeErr = shapeCheck(game, record.player, record.opponentAction);
  if (shapeErr) return { ok: false, reason: shapeErr };
  const n = game.actions[record.player].length;
  if (record.ownActions.length !== n) return { ok: false, reason: `record lists ${record.ownActions.length} own actions; game has ${n}` };
  if (record.payoffs.length !== n || record.comparisons.length !== n) return { ok: false, reason: 'record must cover EVERY own action (no sampling)' };
  // CANONICAL COVERAGE (Codex G2 round 1): length agreement is NOT content
  // agreement — a tampered record with the right cardinality but wrong action
  // indices (ownActions [999,998], duplicated entries, shuffled coverage) must
  // fail. Every list must cover EXACTLY the actions 0..n-1 in canonical order;
  // the only legitimate producer (buildBestResponseEvidenceRecord) emits them
  // that way, so any deviation is tampering, not formatting.
  for (let a = 0; a < n; a++) {
    if (record.ownActions[a] !== a) return { ok: false, reason: `ownActions tampered: expected canonical action ${a} at position ${a}, got ${record.ownActions[a]}` };
    if (record.payoffs[a].action !== a) return { ok: false, reason: `payoffs tampered: expected canonical action ${a} at position ${a}, got ${record.payoffs[a].action}` };
    if (record.comparisons[a].action !== a) return { ok: false, reason: `comparisons tampered: expected canonical action ${a} at position ${a}, got ${record.comparisons[a].action}` };
  }
  let recomputedMax: number | null = null;
  for (const { action, payoff } of record.payoffs) {
    const p = payAt(game, record.player, action, record.opponentAction);
    if (p === null) return { ok: false, reason: `payoff lookup failed at action ${action}` };
    if (p !== payoff) return { ok: false, reason: `payoff disagreement at action ${action}: record says ${payoff}, game says ${p}` };
    if (recomputedMax === null || p > recomputedMax) recomputedMax = p;
  }
  if (recomputedMax === null || record.maximalPayoff !== recomputedMax) return { ok: false, reason: `maximalPayoff disagreement: record says ${record.maximalPayoff}, recomputed ${recomputedMax}` };
  const inSet = new Set(record.candidateSet.actions);
  for (const c of record.comparisons) {
    const p = payAt(game, record.player, c.action, record.opponentAction);
    if (p === null || p !== c.payoff) return { ok: false, reason: `comparison payoff disagreement at action ${c.action}` };
    const expected = p === recomputedMax ? 'equal-to-max' : 'below-max';
    if (c.comparedToMax !== expected) return { ok: false, reason: `comparison flag disagreement at action ${c.action}` };
    if (c.included !== inSet.has(c.action)) return { ok: false, reason: `included flag disagreement at action ${c.action}` };
  }
  const judged = verifyBestResponseSetCandidate(game, record.player, record.opponentAction, record.candidateSet);
  if (judged.verdict !== 'VALID-BEST-RESPONSE-SET') return { ok: false, reason: `candidate set fails re-judgment: ${judged.verdict}` };
  return { ok: true };
}
