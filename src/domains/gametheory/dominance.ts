// gametheory/dominance.ts — G1 SEMANTIC JUDGE + evidence records + single-step
// reduced-game verification. CAPTURE-MODE (2026-07-03, Fable 5, Monday G1 directive).
//
// THE JUDGE, not the finder: verifyStrictDominanceCandidate CHECKS a proposed
// (player, dominating, dominated) claim by exhaustive payoff comparison over ALL
// opponent actions — strict `>` at every column, no exceptions. It never
// enumerates candidates, never searches, never eliminates. Rejections carry a
// WITNESS (the tie or reversal column) — the countermodel discipline.
//
// STRICTNESS IS BINDING (spec §4-G1): equality at ANY compared column is
// REJECTED-weak-dominance-boundary, never accepted. There is no ≥ anywhere in
// an accept path in this module. The pre-registered G1_STRICTNESS_FIXTURE is
// the permanent trap for that one-character degradation.

import { NormalFormGame, Profile, PlayerIndex, ActionIndex } from './types';
import { lookupPayoff } from './enumerate';
import { isExactInt } from './antiSmuggling';
import { ambientCostSink } from '../../core/audit/ambientCostSink';

// ── evidence records (H doctrine: evidence is a record, not a boolean) ────────
export interface DominanceComparison {
  opponentAction: ActionIndex;
  payDominating: number;
  payDominated: number;
  strict: boolean;                                // payDominating > payDominated, exactly
}
export interface DominanceEvidenceRecord {
  player: PlayerIndex;
  dominating: ActionIndex;
  dominated: ActionIndex;
  comparisons: DominanceComparison[];             // EVERY opponent action, no sampling
  verifierResult: string;
  provenance: 'discovered' | 'reused';
  caveats: string[];
  headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE';
}

export type DominanceJudgment =
  | { verdict: 'STRICT-DOMINANCE'; comparisons: DominanceComparison[] }
  | { verdict: 'REJECTED-weak-dominance-boundary'; tieWitness: ActionIndex; comparisons: DominanceComparison[] }
  | { verdict: 'REJECTED-invalid-dominance'; reversalWitness: ActionIndex; comparisons: DominanceComparison[] }
  | { verdict: 'REJECTED-malformed-candidate'; reason: string };

const payFor = (game: NormalFormGame, player: PlayerIndex, own: ActionIndex, opp: ActionIndex): number | null => {
  const profile: Profile = player === 0 ? { a0: own, a1: opp } : { a0: opp, a1: own };
  const v = lookupPayoff(game, profile);
  if (v === null) return null;
  const p = player === 0 ? v.p0 : v.p1;
  // P2/QA-GT-004: a payoff that is NaN / ±Infinity / non-integer / unsafe-magnitude
  // is malformed — return null so the caller's existing null-check routes it to
  // REJECTED-malformed-candidate, instead of NaN silently breaking the >/===/<
  // trichotomy and falling through to a false STRICT-DOMINANCE.
  return isExactInt(p) ? p : null;
};

/** THE SEMANTIC JUDGE. Exhaustive over opponent actions; strict `>` only.
 *  First tie → weak-dominance boundary (typed, with witness). First reversal
 *  (< at any column) → invalid (with witness). Comparisons are recorded for
 *  the evidence record regardless of verdict. */
export function verifyStrictDominanceCandidate(
  game: NormalFormGame, player: PlayerIndex, dominating: ActionIndex, dominated: ActionIndex,
): DominanceJudgment {
  ambientCostSink()?.judgeCall();   // §1.4 observation: one semantic-judge invocation (no engine effect)
  if (player !== 0 && player !== 1) return { verdict: 'REJECTED-malformed-candidate', reason: 'invalid player index' };
  const n = game.actions[player].length;
  if (!Number.isInteger(dominating) || !Number.isInteger(dominated) || dominating < 0 || dominated < 0 || dominating >= n || dominated >= n) {
    return { verdict: 'REJECTED-malformed-candidate', reason: 'action index out of range' };
  }
  if (dominating === dominated) return { verdict: 'REJECTED-malformed-candidate', reason: 'an action cannot dominate itself' };

  const oppCount = game.actions[player === 0 ? 1 : 0].length;
  const comparisons: DominanceComparison[] = [];
  for (let o: ActionIndex = 0; o < oppCount; o++) {
    const pa = payFor(game, player, dominating, o);
    const pb = payFor(game, player, dominated, o);
    if (pa === null || pb === null) return { verdict: 'REJECTED-malformed-candidate', reason: `payoff lookup failed at opponent action ${o}` };
    comparisons.push({ opponentAction: o, payDominating: pa, payDominated: pb, strict: pa > pb });
    if (pa === pb) return { verdict: 'REJECTED-weak-dominance-boundary', tieWitness: o, comparisons };
    if (pa < pb) return { verdict: 'REJECTED-invalid-dominance', reversalWitness: o, comparisons };
  }
  return { verdict: 'STRICT-DOMINANCE', comparisons };
}

export function buildDominanceEvidenceRecord(
  player: PlayerIndex, dominating: ActionIndex, dominated: ActionIndex,
  comparisons: DominanceComparison[], provenance: 'discovered' | 'reused',
): DominanceEvidenceRecord {
  return {
    player, dominating, dominated, comparisons,
    verifierResult: `strict > at all ${comparisons.length} opponent actions (exhaustive, exact-integer)`,
    provenance,
    caveats: ['single-step G1 identification — iterated elimination is G3 territory', 'STRICT only; weak dominance is a NAMED WALL'],
    headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE',
  };
}

// ── single-step reduced game (OPTIONAL per directive; cleanly supported) ──────
export interface ReducedGameCandidate {
  game: NormalFormGame;                           // the reduced game
  removedPlayer: PlayerIndex;
  removedAction: ActionIndex;                     // index IN THE ORIGINAL game
  evidence: DominanceEvidenceRecord;              // why the removal is licensed
}

/** Construct the game minus ONE dominated action. Pure construction from a
 *  judged evidence record — never called without one (the caller enforces). */
export function buildSingleStepReducedGame(
  game: NormalFormGame, evidence: DominanceEvidenceRecord,
): ReducedGameCandidate {
  const p = evidence.player, removed = evidence.dominated;
  const actions: [string[], string[]] = [game.actions[0].slice(), game.actions[1].slice()];
  actions[p] = actions[p].filter((_, i) => i !== removed);
  const table = p === 0
    ? game.table.filter((_, a0) => a0 !== removed).map(row => row.slice())
    : game.table.map(row => row.filter((_, a1) => a1 !== removed));
  return { game: { players: [game.players[0], game.players[1]], actions, table }, removedPlayer: p, removedAction: removed, evidence };
}

/** Judge for reduced-game candidates: ONLY the evidenced action was removed;
 *  all surviving payoffs correspond exactly to the original's. */
export function verifySingleStepReducedGameCandidate(
  original: NormalFormGame, candidate: ReducedGameCandidate,
): { ok: boolean; reason?: string } {
  ambientCostSink()?.judgeCall();   // §1.4 observation: one reduction-judge invocation (no engine effect)
  const p = candidate.removedPlayer, removed = candidate.removedAction;
  const g = candidate.game;
  if (g.actions[p].length !== original.actions[p].length - 1) return { ok: false, reason: 'removed-player action count wrong' };
  const other: PlayerIndex = p === 0 ? 1 : 0;
  if (g.actions[other].length !== original.actions[other].length) return { ok: false, reason: 'other player action count changed' };
  const mapIdx = (i: number) => (i >= removed ? i + 1 : i);   // reduced index → original index for player p
  for (let a0 = 0; a0 < g.actions[0].length; a0++) {
    for (let a1 = 0; a1 < g.actions[1].length; a1++) {
      const orig = lookupPayoff(original, { a0: p === 0 ? mapIdx(a0) : a0, a1: p === 1 ? mapIdx(a1) : a1 });
      const red = lookupPayoff(g, { a0, a1 });
      if (!orig || !red || orig.p0 !== red.p0 || orig.p1 !== red.p1) return { ok: false, reason: `payoff mismatch at reduced [${a0},${a1}]` };
    }
  }
  return { ok: true };
}
