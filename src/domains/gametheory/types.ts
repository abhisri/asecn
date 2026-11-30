// gametheory/types.ts — G0 SUBSTRATE TYPES (Phase 1 of the G0–G5 curriculum).
// CAPTURE-MODE (2026-07-03, Fable 5, Monday G0 directive; spec:
// limo-populated/core/game-theory-port/GAME_THEORY_CURRICULUM_G0_G5.md).
//
// G0 IS TRACK-LAYING, NOT TRAIN-RUNNING: finite normal-form game objects, exact
// payoff lookup, profile/deviation enumeration, verifier-only shape predicates,
// anti-smuggling gates, typed semantic outcomes. NO strategic content: no
// dominance discovery, no best response, no equilibrium search, no probability
// objects (BLOCKED-probability-before-G5), no Nash/LP solver, no named-game
// routing. Payoff tables are problem DATA (readable like premises; data ≠ answer).
//
// SCOPE (per spec §8): TWO-PLAYER finite games only at this tier. Other player
// counts are a typed block (BLOCKED-unsupported-game-shape), never mis-indexed.
// Payoff values are EXACT INTEGERS at G0 (rational payoff VALUES may enter later
// as value representation only; expected-payoff arithmetic is a G5 matter that
// must ride math0's earned licenses — never local).

// ── identity by POSITION, never by name (names exist for humans; the solver-
//    visible canonical forms are indices, so renaming cannot route anything) ──
export type PlayerIndex = 0 | 1;
export type ActionIndex = number;                 // 0..(nActions(player)-1)

/** A pure strategy profile: one action index per player, positionally keyed. */
export interface Profile { a0: ActionIndex; a1: ActionIndex; }

/** Exact integer payoffs, one per player. Floats are REJECTED at validation. */
export interface PayoffVector { p0: number; p1: number; }

/** Finite two-player normal-form game. `players`/`actions` carry display names
 *  (human-facing); ALL semantics run on indices. Payoff table is dense:
 *  table[a0][a1] = PayoffVector. Asymmetric action counts (e.g. 2×3) are legal. */
export interface NormalFormGame {
  players: [string, string];
  actions: [string[], string[]];                  // actions[i] = player i's action names
  table: PayoffVector[][];                        // [a0][a1]
}

/** Canonical solver-visible profile key: positional indices only. */
export const profileKey = (p: Profile): string => `${p.a0}|${p.a1}`;

// ── verifier-only candidate SHAPES (G0 checks structure, NEVER content/discovery;
//    these exist so future rungs have a wall to build against) ──
export interface DominanceCandidateShape { player: PlayerIndex; dominated: ActionIndex; dominator: ActionIndex; }
export interface BestResponseCandidateShape { player: PlayerIndex; givenOpponentAction: ActionIndex; responses: ActionIndex[]; }
export interface PureEquilibriumCandidateShape { profile: Profile; }
export interface ParetoCandidateShape { a: Profile; b: Profile; }

export interface VerificationResult { ok: boolean; reason?: string; }
