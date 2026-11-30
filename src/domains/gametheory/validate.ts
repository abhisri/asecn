// gametheory/validate.ts — G0 strict game-shape validation. CAPTURE-MODE (2026-07-03).
// Fail-loud, typed outcomes, no silent coercion. Every field dereference is
// preceded by a shape check (the math0 poseShapeOk lesson). Asymmetric action
// counts (2×3 etc.) are LEGAL and index-checked — never silently mis-indexed
// (Codex audit caveat #2, spec §5-G0). Player counts ≠ 2 are a TYPED block.

import { NormalFormGame, PayoffVector } from './types';
import { scanForbiddenFields, isExactInt } from './antiSmuggling';
import { GameTheoryOutcome } from './outcomes';

export type GameValidation =
  | { ok: true; game: NormalFormGame }
  | { ok: false; outcome: GameTheoryOutcome };

const reject = (reason: string): GameValidation =>
  ({ ok: false, outcome: { status: 'REJECTED-malformed-game', reason } });

/** Strict finite-game validation. Order: smuggling gates FIRST (nothing malformed
 *  gets to smuggle by also being malformed), then shape, then payoff exactness. */
export function validateFiniteGame(input: unknown): GameValidation {
  // ── gates before shape: banned fields die even on otherwise-broken objects ──
  const gate = scanForbiddenFields(input);
  if (!gate.ok) {
    if (gate.family === 'oracle') return { ok: false, outcome: { status: 'REJECTED-oracle-leak', rejected: gate.rejected } };
    if (gate.family === 'named-game') return { ok: false, outcome: { status: 'REJECTED-named-game-routing', rejected: gate.rejected } };
    return { ok: false, outcome: { status: 'BLOCKED-probability-before-G5', rejected: gate.rejected } };
  }

  if (input === null || typeof input !== 'object' || Array.isArray(input)) return reject('game must be a plain object');
  const g = input as Record<string, unknown>;

  // players: exactly two at this tier — other counts are a TYPED block, not an error
  if (!Array.isArray(g.players)) return reject('players must be an array');
  if (g.players.length !== 2) {
    return { ok: false, outcome: { status: 'BLOCKED-unsupported-game-shape', reason: `G0 substrate is two-player finite; got ${g.players.length} players (typed block, per spec §8 scope)` } };
  }
  if (!g.players.every(p => typeof p === 'string' && p.length > 0)) return reject('player names must be non-empty strings');
  if (g.players[0] === g.players[1]) return reject('duplicate player names');

  // actions: [string[], string[]], non-empty, no duplicates; ASYMMETRIC counts legal
  if (!Array.isArray(g.actions) || g.actions.length !== 2) return reject('actions must be a 2-element array of action-name arrays');
  for (let i = 0; i < 2; i++) {
    const acts = (g.actions as unknown[])[i];
    if (!Array.isArray(acts) || acts.length === 0) return reject(`player ${i} has an empty or non-array action set`);
    if (!acts.every(a => typeof a === 'string' && a.length > 0)) return reject(`player ${i} action names must be non-empty strings`);
    if (new Set(acts as string[]).size !== acts.length) return reject(`player ${i} has duplicate action names`);
  }
  const [n0, n1] = [(g.actions as string[][])[0].length, (g.actions as string[][])[1].length];

  // table: DENSE n0×n1, every cell an exact-integer PayoffVector — asymmetric
  // shapes are index-verified cell by cell (never inferred, never padded)
  if (!Array.isArray(g.table)) return reject('payoff table must be an array');
  if ((g.table as unknown[]).length !== n0) return reject(`payoff table has ${(g.table as unknown[]).length} rows; expected ${n0} (one per player-0 action)`);
  for (let a0 = 0; a0 < n0; a0++) {
    const row = (g.table as unknown[])[a0];
    if (!Array.isArray(row)) return reject(`payoff table row ${a0} is not an array`);
    if (row.length !== n1) return reject(`payoff table row ${a0} has ${row.length} cells; expected ${n1} (ragged/missing entries)`);
    for (let a1 = 0; a1 < n1; a1++) {
      const cell = row[a1] as Record<string, unknown> | null;
      if (cell === null || typeof cell !== 'object') return reject(`missing payoff entry at [${a0}][${a1}]`);
      if (!isExactInt(cell.p0) || !isExactInt(cell.p1)) return reject(`payoff at [${a0}][${a1}] must be exact SAFE integers (no floats/decimals in any accept path; |payoff| ≤ 2^53−1 — unsafe-magnitude doubles are ambiguous inputs and fail closed)`);
    }
  }

  // QA-GT-006 companion (2026-07-09): the validated game is REBUILT into OWNED
  // arrays and fresh {p0, p1} cells — canonical-by-construction. The caller's
  // object is never aliased, so post-validation mutation of the input cannot
  // reach the validated photograph (the read-once aliasing seam), and stray
  // extra fields on rows/cells are dropped rather than carried into evidence.
  // Behaviour-neutral for every honest caller: the accepted VALUES are
  // byte-identical; only ownership and field-set are canonicalized.
  const players: [string, string] = [(g.players as string[])[0], (g.players as string[])[1]];
  const actions: [string[], string[]] = [[...(g.actions as string[][])[0]], [...(g.actions as string[][])[1]]];
  const table: PayoffVector[][] = [];
  for (let a0 = 0; a0 < n0; a0++) {
    const srcRow = (g.table as unknown[])[a0] as Array<Record<string, unknown>>;
    const row: PayoffVector[] = [];
    for (let a1 = 0; a1 < n1; a1++) row.push({ p0: srcRow[a1].p0 as number, p1: srcRow[a1].p1 as number });
    table.push(row);
  }
  return { ok: true, game: { players, actions, table } };
}
