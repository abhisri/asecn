// gametheory/enumerate.ts — G0 substrate operations: profile enumeration, exact
// payoff lookup, unilateral-deviation enumeration, exact comparison, renaming.
// CAPTURE-MODE (2026-07-03). These are the "strategically-numerate child" seeds
// (spec §1): list the options, look up what you get, list what ONE player could
// do differently, compare two numbers. NOTHING here ranks, eliminates, optimizes,
// or searches — that is G1+ discovery content and does not exist at this tier.

import { NormalFormGame, Profile, PayoffVector, PlayerIndex, ActionIndex } from './types';

/** All pure profiles, in canonical index order (a0-major). Count = n0 × n1. */
export function enumerateProfiles(game: NormalFormGame): Profile[] {
  const out: Profile[] = [];
  for (let a0 = 0; a0 < game.actions[0].length; a0++)
    for (let a1 = 0; a1 < game.actions[1].length; a1++)
      out.push({ a0, a1 });
  return out;
}

/** Exact payoff lookup. Fail-loud on out-of-range indices (no clamping, ever). */
export function lookupPayoff(game: NormalFormGame, p: Profile): PayoffVector | null {
  if (!Number.isInteger(p.a0) || !Number.isInteger(p.a1)) return null;
  if (p.a0 < 0 || p.a0 >= game.actions[0].length) return null;
  if (p.a1 < 0 || p.a1 >= game.actions[1].length) return null;
  return game.table[p.a0][p.a1];
}

/** All profiles reachable by ONE player changing ONLY their own action.
 *  Excludes the original profile. This is enumeration, not evaluation — the
 *  deviations are listed, never ranked (ranking is strategic content, G1+). */
export function enumerateUnilateralDeviations(game: NormalFormGame, player: PlayerIndex, from: Profile): Profile[] | null {
  if (lookupPayoff(game, from) === null) return null;      // malformed origin fails loud
  const out: Profile[] = [];
  const n = game.actions[player].length;
  for (let a: ActionIndex = 0; a < n; a++) {
    if (player === 0) { if (a !== from.a0) out.push({ a0: a, a1: from.a1 }); }
    else { if (a !== from.a1) out.push({ a0: from.a0, a1: a }); }
  }
  return out;
}

/** Exact integer comparison. -1 | 0 | 1. No epsilon, no float path. */
export function comparePayoff(a: number, b: number): -1 | 0 | 1 {
  if (!Number.isInteger(a) || !Number.isInteger(b)) throw new Error('comparePayoff: exact integers only');
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Rename players/actions (display names only). Semantics are POSITIONAL, so the
 *  renamed game has identical profiles, payoffs, and deviations by construction —
 *  the renaming-robustness tests prove no code path consults names. */
export function renameGame(game: NormalFormGame, playerNames: [string, string], actionNames: [string[], string[]]): NormalFormGame {
  if (actionNames[0].length !== game.actions[0].length || actionNames[1].length !== game.actions[1].length) {
    throw new Error('renameGame: action-name arrays must match original arities');
  }
  return { players: playerNames, actions: actionNames, table: game.table };
}
