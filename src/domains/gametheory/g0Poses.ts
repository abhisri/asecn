// gametheory/g0Poses.ts — the G0 pose router: the ONLY entry surface, and the
// place where every not-yet-earned capability is a TYPED wall. CAPTURE-MODE
// (2026-07-03). Mirrors the math0 solveLivePose discipline: gate → shape →
// typed outcome; unknown kinds fail closed; strategic kinds are walls.

import { NormalFormGame, Profile, PlayerIndex } from './types';
import { observeWallsSync } from '../../core/audit/wallLedger';
import { GameTheoryOutcome } from './outcomes';
import { validateFiniteGame } from './validate';
import { scanForbiddenFields } from './antiSmuggling';
import { enumerateProfiles, lookupPayoff, enumerateUnilateralDeviations } from './enumerate';

export type G0Pose =
  | { kind: 'validate-game'; game: unknown }
  | { kind: 'enumerate-profiles'; game: unknown }
  | { kind: 'lookup-payoff'; game: unknown; profile: Profile }
  | { kind: 'enumerate-deviations'; game: unknown; player: PlayerIndex; profile: Profile };
// NOTE: strategic pose kinds (find-dominance / find-best-response / find-equilibrium /
// solve-game) and probability kinds (expected-payoff / mixed-*) are DELIBERATELY not
// in this union — at runtime they arrive anyway, and the router types them as walls.

const STRATEGIC_KINDS = ['find-dominance', 'eliminate-dominated', 'find-best-response', 'find-equilibrium', 'find-nash', 'solve-game', 'find-pareto'];
const PROBABILITY_KINDS = ['expected-payoff', 'mixed-strategy', 'find-mixed-equilibrium', 'construct-distribution'];

function handleG0PoseInner(pose: unknown): GameTheoryOutcome {
  // gates first — a smuggling pose dies before kind dispatch
  const gate = scanForbiddenFields(pose);
  if (!gate.ok) {
    if (gate.family === 'oracle') return { status: 'REJECTED-oracle-leak', rejected: gate.rejected };
    if (gate.family === 'named-game') return { status: 'REJECTED-named-game-routing', rejected: gate.rejected };
    return { status: 'BLOCKED-probability-before-G5', rejected: gate.rejected };
  }
  if (pose === null || typeof pose !== 'object') return { status: 'REJECTED-malformed-game', reason: 'pose must be an object' };
  const p = pose as Record<string, unknown>;
  const kind = typeof p.kind === 'string' ? p.kind : '(missing)';

  if (STRATEGIC_KINDS.includes(kind)) return { status: 'BLOCKED-discovery-not-implemented-G0', requested: kind };
  if (PROBABILITY_KINDS.includes(kind)) return { status: 'BLOCKED-probability-before-G5', rejected: `pose kind '${kind}'` };

  switch (kind) {
    case 'validate-game': {
      const v = validateFiniteGame(p.game);
      return v.ok ? { status: 'SOLVED-valid-substrate', note: `${v.game.actions[0].length}×${v.game.actions[1].length} two-player finite game validated` } : v.outcome;
    }
    case 'enumerate-profiles': {
      const v = validateFiniteGame(p.game);
      if (!v.ok) return v.outcome;
      const profiles = enumerateProfiles(v.game);
      return { status: 'SOLVED-valid-profile-enumeration', profiles, count: profiles.length };
    }
    case 'lookup-payoff': {
      const v = validateFiniteGame(p.game);
      if (!v.ok) return v.outcome;
      const prof = p.profile as Profile;
      const pay = prof && typeof prof === 'object' ? lookupPayoff(v.game, prof) : null;
      return pay !== null
        ? { status: 'SOLVED-valid-payoff-lookup', profile: prof, payoff: pay }
        : { status: 'REJECTED-malformed-game', reason: 'profile out of range or malformed' };
    }
    case 'enumerate-deviations': {
      const v = validateFiniteGame(p.game);
      if (!v.ok) return v.outcome;
      if (p.player !== 0 && p.player !== 1) return { status: 'REJECTED-malformed-game', reason: 'invalid player index' };
      const devs = (p.profile && typeof p.profile === 'object') ? enumerateUnilateralDeviations(v.game, p.player as PlayerIndex, p.profile as Profile) : null;
      return devs !== null
        ? { status: 'SOLVED-valid-unilateral-deviation-set', player: p.player as PlayerIndex, from: p.profile as Profile, deviations: devs }
        : { status: 'REJECTED-malformed-game', reason: 'profile out of range or malformed' };
    }
    default:
      return { status: 'BLOCKED-unsupported-game-shape', reason: `unknown pose kind '${kind}' (fail-closed, typed — never a crash)` };
  }
}

// ── FUTURE-G1 NEGATIVE-CONTROL FIXTURE (pre-registered per Codex audit caveat #3 /
// spec §4-G1 strictness clause): player 0's action 0 vs action 1 with a TIE at one
// opponent column (payoffs 3,3 vs the strictly-greater column 5>2). When G1 exists,
// any dominance candidate claiming 0-dominates-1 here MUST be rejected: strict
// dominance requires strict > at EVERY opponent action; equality anywhere kills it.
// G0 does nothing with this fixture except export it — no elimination API exists.
export const G1_STRICTNESS_FIXTURE: { game: NormalFormGame; note: string } = {
  game: {
    players: ['Row', 'Col'],
    actions: [['a', 'b'], ['x', 'y']],
    table: [
      [{ p0: 3, p1: 1 }, { p0: 5, p1: 0 }],   // a: ties b at x (3=3), beats b at y (5>2)
      [{ p0: 3, p1: 2 }, { p0: 2, p1: 4 }],   // b
    ],
  },
  note: 'FUTURE G1 NEGATIVE CONTROL: a does NOT strictly dominate b (tie at column x); any G1 fold accepting this pair is the ≥-degradation audit failure (spec §4-G1).',
};

// ── §C6-E2 passive wall ledger: OBSERVE-ONLY export wrap (zero solve effect) ──
// The inner handler is byte-identical; the wrap inspects the surfaced outcome,
// records typed walls (BLOCKED-/REFUSED-/REJECTED-), and returns THE SAME
// outcome reference (certificate identity/brands preserved). NO RESPONDERS:
// nothing reads the ledger to change a decision.
export const handleG0Pose = observeWallsSync('gametheory', 'G0', handleG0PoseInner);
