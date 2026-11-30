// gametheory/outcomes.ts — G0 typed semantic outcomes. CAPTURE-MODE (2026-07-03).
// Explicit outcomes, never generic booleans (spec §3; Monday G0 directive).
// G1+ outcomes (dominance/BR/equilibrium/mixed) DO NOT EXIST YET — strategic
// pose kinds route to BLOCKED-discovery-not-implemented-G0, and anything
// probability-shaped routes to BLOCKED-probability-before-G5. The walls are
// typed so future rungs must EARN their outcomes, not inherit them.

import { PayoffVector, Profile } from './types';

export type GameTheoryOutcome =
  | { status: 'SOLVED-valid-substrate'; note: string }
  | { status: 'SOLVED-valid-profile-enumeration'; profiles: Profile[]; count: number }
  | { status: 'SOLVED-valid-payoff-lookup'; profile: Profile; payoff: PayoffVector }
  | { status: 'SOLVED-valid-unilateral-deviation-set'; player: 0 | 1; from: Profile; deviations: Profile[] }
  | { status: 'REJECTED-malformed-game'; reason: string }
  | { status: 'REJECTED-oracle-leak'; rejected: string }
  | { status: 'REJECTED-named-game-routing'; rejected: string }
  | { status: 'BLOCKED-probability-before-G5'; rejected: string }
  | { status: 'BLOCKED-discovery-not-implemented-G0'; requested: string }
  | { status: 'BLOCKED-unsupported-game-shape'; reason: string }
  | { status: 'UNKNOWN-verifier'; where: string };
