// gametheory/g3bPureProfiles.ts — G3B: PURE MUTUAL-BEST-RESPONSE PROFILES,
// composed from governed G2 evidence. CAPTURE-MODE (2026-07-04, Fable 5,
// Monday G3B directive).
//
// WHAT THIS IS: for every pure action profile, ask the GOVERNED G2 surface for
// each player's best-response set against the other player's fixed action, and
// accept the profile iff every player's chosen action is a member of that
// player's judged set. Humans call the accepted profiles pure Nash equilibria;
// internally they are PURE MUTUAL-BEST-RESPONSE PROFILES — composition of
// already-earned G2 capability, NOT a seeded solver, NOT a Nash theorem, NOT a
// fixed-point theorem, NOT dynamics, NOT Pareto analysis (G3C), NOT mixed
// strategies (G5).
//
// THE MANDATORY G2 CONSUMPTION RULE (directive-binding): G3B consumes G2 ONLY
// through handleG2Pose (integrity-gated), the judged BestResponseEvidenceRecords
// it returns, and their ResponseCollections. The only G2-tier imports beyond
// the pose surface are JUDGES (verifyBestResponseCandidate for membership
// re-confirmation in the profile-set judge — recomputed agreement — and
// verifyBestResponseSetCandidate to re-judge recorded collections). No selector
// internals, no BR_GRAMMAR, no local payoff-max reimplementation in any accept
// path. G3B asks G2; it does not reinvent best response in the basement.
//
// PROFILE-SET COMPLETENESS IS A VERIFIED CONTRACT FROM DAY ONE (the G3A
// round-1 lesson applied forward): the set judge takes a REQUIRED expected-game
// context (context-free judging is a compile error), re-enumerates every pure
// profile, recomputes every membership through the G2 membership judge, and
// demands exact agreement — omissions, extras, duplicates, stale evidence,
// and fabricated collections are all typed rejections. No arbitrary first
// equilibrium, no arbitrary last, no "one is enough."
//
// NO-PURE GAMES ARE A TYPED WALL: BLOCKED-no-pure-equilibrium-G4, carrying
// evidence that EVERY profile was checked and none passed. No mixed strategy,
// no probability, no expected payoff, no LP is attempted — the wall is the
// designed pressure for G4/G5, not a failure to hide.

import { NormalFormGame, Profile, PlayerIndex, ActionIndex, profileKey } from './types';
import { observeWallsSync } from '../../core/audit/wallLedger';
import { CostCounterSink } from '../../core/audit/costCounterSink';
import { ambientCostSink, runWithOptionalSink } from '../../core/audit/ambientCostSink';
import { scanForbiddenFields } from './antiSmuggling';
import { validateFiniteGame } from './validate';
import { enumerateProfiles } from './enumerate';
import { verifyStrictDominanceCandidate } from './dominance';
import { photographRecord, certifyHardenedArtifact, validateGamePhotograph, stableStringify } from './certificates';
import {
  ResponseCollection, verifyBestResponseCandidate, verifyBestResponseSetCandidate,
} from './bestResponse';
import {
  BestResponsePatternRecord, handleG2Pose, verifyBestResponsePatternIntegrity,
} from './g2BestResponseDiscovery';

// ── PRODUCER LITERALS + DERIVATIONS (Codex G3B round 3): evidence strings are
// contract, and a contract checked by PATTERN (startsWith / regex / non-empty)
// is a contract with a hole in it — 'SOLVED-valid-FABRICATED-BY-CALLER' passed a
// prefix check; a contradictory g4g5Status passed a substring check; arbitrary
// rejection reasons passed a non-empty check. The fix closes the CLASS: every
// evidence string is either a SHARED LITERAL (defined once, used by producer
// AND judge — drift impossible) or DERIVED-EXACT from verified evidence (the
// judge recomputes the string from re-judged data and requires equality). ──
const HEADLINE_LITERAL = 'NO_HEADLINE · NO_UNQUARANTINE' as const;
const G4G5_STATUS_LITERAL = 'G4 (no-pure/cycling analysis) and G5 (mixed strategies) are NOT implemented — typed walls only';
const WALL_STATUS_LITERAL = 'BLOCKED-no-pure-equilibrium-G4: every pure profile was checked; none is a mutual best response. NO mixed strategy, NO probability, NO expected payoff, NO LP was attempted — G4/G5 are not implemented; this wall is the designed pressure for them.';
const REJECTION_REASON_LITERAL = 'not a mutual best response under judged G2 membership (see playerEvaluations)';
const EVAL_CAVEATS_LITERAL = ['pure strategies only; the opponent action is FIXED per evaluation (2-player fragment)'] as const;
const SET_CAVEATS_LITERAL = [
  'pure mutual-best-response profiles only (humans may call these pure Nash equilibria; no theorem, no existence claim)',
  'no Pareto analysis (G3C), no dynamics (G4), no mixed strategies (G5)',
] as const;
/** g2Status is DERIVED from the (re-judged) collection's cardinality — the governed
 *  surface emits exactly these two literals, so anything else is a fabricated story. */
const g2StatusFor = (collection: ResponseCollection): string =>
  collection.actions.length === 1 ? 'SOLVED-valid-singleton-best-response-set' : 'SOLVED-valid-tied-best-response-set';
/** why-strings are DERIVED from the row's data — one template, producer and judge. */
const whyFor = (isMember: boolean, player: PlayerIndex, ownAction: ActionIndex, oppAction: ActionIndex): string =>
  isMember
    ? `action ${ownAction} ∈ player ${player}'s judged best-response set against opponent action ${oppAction}`
    : `action ${ownAction} ∉ player ${player}'s judged best-response set against opponent action ${oppAction}`;
const completenessProofFor = (n: number): string =>
  `every one of the ${n} pure profiles was evaluated through governed G2 sub-poses (both players, judged ResponseCollections recorded); the set judge recomputes every membership via the G2 membership judge and requires exact agreement`;
const sameStringArray = (a: readonly string[], b: unknown): boolean =>
  Array.isArray(b) && b.length === a.length && a.every((s, i) => b[i] === s);

// ── evidence records (directive: 14 per-profile fields + set-level contract) ──
export interface PlayerEvaluation {
  player: PlayerIndex;
  subPose: { kind: 'find-best-response'; player: PlayerIndex; opponentAction: ActionIndex };   // the governed G2 sub-pose
  g2Status: string;
  responseCollection: ResponseCollection;          // the judged G2 set (singleton or tied — ONE container)
  selectedAction: ActionIndex;                     // the profile's action for this player
  isMember: boolean;
  why: string;
}
export interface ProfileEvaluationRecord {
  originalGame: NormalFormGame;                    // (1)
  profile: Profile;                                // (2)
  profileKey: string;                              // (3) canonical key
  playerEvaluations: PlayerEvaluation[];           // (4)(5)(6)(7)(8)(9)
  accepted: boolean;                               // (10)
  rejectionReason?: string;                        // (11)
  provenance: 'discovered' | 'reused' | 'composed';// (12)
  caveats: string[];                               // (13)
  headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE'; // (14)
}
export interface PureProfileSetRecord {
  originalGame: NormalFormGame;
  allProfiles: Profile[];                          // every pure profile enumerated
  evaluations: ProfileEvaluationRecord[];          // accepted AND rejected, one each
  acceptedProfiles: Profile[];
  rejectedProfiles: Array<{ profile: Profile; reason: string }>;
  completenessProof: string;
  multiplicityCount: number;
  noPureWall: boolean;
  wallStatus?: string;                             // explicit no-mixed-attempted wording when empty
  g4g5Status: string;                              // G4/G5 not implemented, stated
  provenance: 'discovered' | 'reused' | 'composed';
  caveats: string[];
  headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE';
}

// ── the profile-set JUDGE (verifier tier; context REQUIRED — the G3A lesson) ──
export type PureProfileSetJudgment =
  | { verdict: 'VALID-PURE-PROFILE-SET' }
  | { verdict: 'REJECTED-stale-profile-evidence'; reason: string }
  | { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile'; profile: string; reason: string }
  | { verdict: 'REJECTED-incomplete-pure-profile-set'; reason: string }
  | { verdict: 'REJECTED-extra-invalid-profile'; profile: string; reason: string }
  | { verdict: 'REJECTED-duplicate-profile'; profile: string }
  | { verdict: 'REJECTED-invalid-wall-claim'; reason: string };

const canonicalGame = (g: NormalFormGame): string => stableStringify(g);   // order-insensitive: same game ≠ same key order (QA-GT-006)

// FAIL-CLOSED SHAPE GUARDS (Codex G3B round 4): verifyPureProfileSetCandidate
// is a PUBLIC verifier surface — malformed external records must produce TYPED
// rejections, never TypeErrors. Every dereference of external data is preceded
// by a shape check (the math0 poseShapeOk lesson, applied to the judge itself).
// Explicit guards, not a catch-all: genuine internal bugs must still fail loud.
const isProfileShape = (p: unknown): p is Profile =>
  !!p && typeof p === 'object' && Number.isInteger((p as Profile).a0) && Number.isInteger((p as Profile).a1);
const isObjectShape = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object';

/** Judge-tier recomputation of the mutual-best-response truth of one profile:
 *  each player's chosen action must be a VALID best response (G2 membership
 *  judge — checks, never constructs) against the opponent's fixed action. */
const recomputeMutual = (game: NormalFormGame, p: Profile): boolean => {
  const p0 = verifyBestResponseCandidate(game, 0, p.a1, p.a0);
  const p1 = verifyBestResponseCandidate(game, 1, p.a0, p.a1);
  return p0.verdict === 'VALID-BEST-RESPONSE' && p1.verdict === 'VALID-BEST-RESPONSE';
};

/** THE SET JUDGE. Binds the record to its claimed game (REQUIRED context),
 *  re-enumerates all pure profiles, recomputes every membership, re-judges
 *  every recorded ResponseCollection (fabricated G2 evidence dies), and demands
 *  the accepted set equals the recomputed truth EXACTLY. Empty accepted sets
 *  must claim the wall honestly (all checked, none passed, no mixed attempted). */
export function verifyPureProfileSetCandidate(record: PureProfileSetRecord, expectedGame: NormalFormGame): PureProfileSetJudgment {
  ambientCostSink()?.judgeCall();   // §1.4 observation: one set-judge invocation (no engine effect)
  // PUBLIC verifier surface — TOTAL function, never throws (Codex round 5). The
  // explicit shape guards in judgePureProfileSet give typed reasons for every
  // known malformation; this outer net catches any RESIDUAL throw — e.g. a
  // throwing property getter buried in caller data (a nested getter trap) that
  // fires during a field ACCESS the guards themselves perform. The scanner's
  // getter-trap-fail-closed doctrine, applied to the exported judge itself so it
  // matches the pose surface's guarantee: an exported verifier that callers rely
  // on must return a typed verdict on ANY input, never crash.
  try {
    return judgePureProfileSet(record, expectedGame);
  } catch (e) {
    return { verdict: 'REJECTED-incomplete-pure-profile-set', reason: `malformed profile-set record — fail closed (${e instanceof Error ? e.message : 'non-error throw'})` };
  }
}
function judgePureProfileSet(record: PureProfileSetRecord, expectedGame: NormalFormGame): PureProfileSetJudgment {
  if (!isObjectShape(record)) {
    return { verdict: 'REJECTED-incomplete-pure-profile-set', reason: 'record is not an object — fail closed' };
  }
  // SUBSTRATE FIRST (cross-rung hardening 2026-07-05, the G3C round-1 class for
  // G3B's exported judge — ledger #16 names this line): a BOUND malformed game
  // is still malformed. Validate BOTH games before binding so a matched
  // malformed pair (NaN/decimal/ragged/unsafe-magnitude/toJSON impersonation)
  // dies typed, never binds. Zero semantic change on valid games.
  const expected = validateGamePhotograph(expectedGame);
  if (expected === null) return { verdict: 'REJECTED-stale-profile-evidence', reason: 'expectedGame fails G0 substrate validation (fail closed)' };
  const claimed = validateGamePhotograph(record.originalGame);
  if (claimed === null) return { verdict: 'REJECTED-stale-profile-evidence', reason: 'record.originalGame fails G0 substrate validation (fail closed)' };
  if (canonicalGame(claimed) !== canonicalGame(expected)) {
    return { verdict: 'REJECTED-stale-profile-evidence', reason: 'record.originalGame differs structurally from the game this profile set is claimed for — profile evidence is game-bound' };
  }
  const game = claimed;
  const truth = enumerateProfiles(game);
  const truthKeys = truth.map(profileKey);
  // enumeration completeness: allProfiles must be EXACTLY the enumeration
  if (!Array.isArray(record.allProfiles) || record.allProfiles.length !== truth.length) {
    return { verdict: 'REJECTED-incomplete-pure-profile-set', reason: `allProfiles has ${record.allProfiles?.length ?? 0} entries; the game has ${truth.length} pure profiles` };
  }
  const seen = new Set<string>();
  for (const p of record.allProfiles) {
    if (!isProfileShape(p)) return { verdict: 'REJECTED-incomplete-pure-profile-set', reason: 'malformed entry in allProfiles (not a profile) — fail closed' };
    const k = profileKey(p);
    if (seen.has(k)) return { verdict: 'REJECTED-duplicate-profile', profile: k };
    seen.add(k);
    if (!truthKeys.includes(k)) return { verdict: 'REJECTED-stale-profile-evidence', reason: `profile ${k} is not a profile of this game` };
  }
  // THE PARTITION CONTRACT (Codex G3B round 1): acceptedProfiles and
  // rejectedProfiles are LISTS claiming an exact partition of the profile
  // space — verify them AS LISTS. JavaScript Set membership quietly
  // deduplicates, so cardinality and exclusivity must be checked explicitly:
  // duplicated accepted entries, contradictory accepted∩rejected overlap,
  // empty rejected lists despite rejected evaluations, reason-less rejections,
  // and out-of-game entries are all typed rejections. (The G3A seam-2 lesson
  // applied to OUTPUT lists, not just input lists — the half I missed.)
  if (!Array.isArray(record.acceptedProfiles) || !Array.isArray(record.rejectedProfiles)) {
    return { verdict: 'REJECTED-incomplete-pure-profile-set', reason: 'acceptedProfiles/rejectedProfiles missing or not lists' };
  }
  const acceptedKeys = new Set<string>();
  for (const ap of record.acceptedProfiles) {
    if (!isProfileShape(ap)) return { verdict: 'REJECTED-incomplete-pure-profile-set', reason: 'malformed entry in acceptedProfiles (not a profile) — fail closed' };
    const k = profileKey(ap);
    if (acceptedKeys.has(k)) return { verdict: 'REJECTED-duplicate-profile', profile: k };
    acceptedKeys.add(k);
    if (!truthKeys.includes(k)) return { verdict: 'REJECTED-stale-profile-evidence', reason: `accepted profile ${k} is not a profile of this game` };
  }
  const rejectedKeys = new Set<string>();
  const rejectedReasonByKey = new Map<string, string>();
  for (const rp of record.rejectedProfiles) {
    if (!isObjectShape(rp) || !isProfileShape(rp.profile)) return { verdict: 'REJECTED-incomplete-pure-profile-set', reason: 'malformed entry in rejectedProfiles (not a {profile, reason} record) — fail closed' };
    const k = profileKey(rp.profile);
    if (rejectedKeys.has(k)) return { verdict: 'REJECTED-duplicate-profile', profile: k };
    if (acceptedKeys.has(k)) return { verdict: 'REJECTED-duplicate-profile', profile: k };   // accepted∩rejected overlap = a profile counted twice across the partition
    rejectedKeys.add(k);
    if (!truthKeys.includes(k)) return { verdict: 'REJECTED-stale-profile-evidence', reason: `rejected profile ${k} is not a profile of this game` };
    if (typeof rp.reason !== 'string' || rp.reason.length === 0) return { verdict: 'REJECTED-incomplete-pure-profile-set', reason: `rejected profile ${k} carries no reason — rejections are evidence, not bookkeeping` };
    rejectedReasonByKey.set(k, rp.reason);
  }
  if (acceptedKeys.size + rejectedKeys.size !== truth.length) {
    return { verdict: 'REJECTED-incomplete-pure-profile-set', reason: `accepted (${acceptedKeys.size}) + rejected (${rejectedKeys.size}) must partition all ${truth.length} profiles exactly — no gaps, no double-counting` };
  }

  // evaluations: exactly one per profile
  if (!Array.isArray(record.evaluations) || record.evaluations.length !== truth.length) {
    return { verdict: 'REJECTED-incomplete-pure-profile-set', reason: `evaluations cover ${record.evaluations?.length ?? 0} profiles; expected ${truth.length} (every profile, accepted AND rejected)` };
  }
  const evalSeen = new Set<string>();
  for (const ev of record.evaluations) {
    if (!isObjectShape(ev) || !isProfileShape(ev.profile)) return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: '(malformed)', reason: 'malformed evaluation entry (not a ProfileEvaluationRecord with a profile) — fail closed' };
    const k = profileKey(ev.profile);
    if (evalSeen.has(k)) return { verdict: 'REJECTED-duplicate-profile', profile: k };
    evalSeen.add(k);
    if (canonicalGame(ev.originalGame) !== canonicalGame(game)) {
      return { verdict: 'REJECTED-stale-profile-evidence', reason: `evaluation for ${k} carries evidence from a different game` };
    }
    // EXACT EVIDENCE SHAPE (Codex G3B round 2): "two rows" is not "both
    // players" — a duplicated player-0 row with no player-1 evidence is a
    // fabricated evaluation wearing the right cardinality. The rows must be
    // EXACTLY {player 0, player 1}; each row's recorded sub-pose must be the
    // canonical governed G2 sub-pose for that player; the evaluation's
    // profileKey must be canonical; and the recorded g2Status/headlineStatus
    // must be what the only legitimate producer emits. Evidence strings are
    // contract, not decoration.
    if (ev.profileKey !== k) {
      return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: `evaluation profileKey '${ev.profileKey}' is not the canonical key for its profile` };
    }
    if (ev.headlineStatus !== HEADLINE_LITERAL) {
      return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: 'evaluation headlineStatus tampered — the record claims a headline posture the producer never emits' };
    }
    if (!Array.isArray(ev.playerEvaluations)) {
      return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: 'playerEvaluations missing or not a list — fail closed' };
    }
    if (ev.playerEvaluations.length !== 2 || ev.playerEvaluations[0]?.player !== 0 || ev.playerEvaluations[1]?.player !== 1) {
      return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: 'playerEvaluations must be EXACTLY one row for player 0 and one row for player 1, in canonical order — both players judged, no duplicated-player evidence' };
    }
    for (const pe of ev.playerEvaluations) {
      if (!isObjectShape(pe) || !isObjectShape(pe.subPose) || !isObjectShape(pe.responseCollection)) {
        return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: 'malformed player evaluation row (missing subPose or responseCollection) — fail closed' };
      }
      const oppAction = pe.player === 0 ? ev.profile.a1 : ev.profile.a0;
      const ownAction = pe.player === 0 ? ev.profile.a0 : ev.profile.a1;
      if (pe.subPose.kind !== 'find-best-response' || pe.subPose.player !== pe.player) {
        return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: `player ${pe.player} sub-pose tampered — must be the canonical governed G2 sub-pose (find-best-response for that player)` };
      }
      if (pe.subPose.opponentAction !== oppAction || pe.selectedAction !== ownAction) {
        return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: `player ${pe.player} evaluation does not match the profile's actions` };
      }
      // fabricated-G2-evidence check: the recorded collection must BE the valid BR set
      const collJ = verifyBestResponseSetCandidate(game, pe.player, oppAction, pe.responseCollection);
      if (collJ.verdict !== 'VALID-BEST-RESPONSE-SET') {
        return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: `fabricated G2 evidence: player ${pe.player}'s recorded ResponseCollection fails re-judgment (${collJ.verdict})` };
      }
      // membership flag must agree with the recomputed judge truth
      const memberTruth = verifyBestResponseCandidate(game, pe.player, oppAction, ownAction).verdict === 'VALID-BEST-RESPONSE';
      if (pe.isMember !== memberTruth) {
        return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: `player ${pe.player} membership flag disagrees with recomputation` };
      }
      // DERIVED-EXACT string contracts (Codex round 3): g2Status must be the exact
      // literal the governed surface emits for this (re-judged) collection's
      // cardinality — prefix-fabricated statuses like 'SOLVED-valid-FABRICATED-BY-CALLER'
      // die here; and the why-string must be the exact producer template.
      if (pe.g2Status !== g2StatusFor(pe.responseCollection)) {
        return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: `player ${pe.player} g2Status fabricated — must be exactly '${g2StatusFor(pe.responseCollection)}' for this judged collection` };
      }
      if (pe.why !== whyFor(memberTruth, pe.player, ownAction, oppAction)) {
        return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: `player ${pe.player} why-string tampered — must be the exact producer derivation` };
      }
    }
    const mutualTruth = recomputeMutual(game, ev.profile);
    if (ev.accepted !== mutualTruth) {
      return ev.accepted
        ? { verdict: 'REJECTED-extra-invalid-profile', profile: k, reason: 'accepted but not a mutual best response under recomputation' }
        : { verdict: 'REJECTED-incomplete-pure-profile-set', reason: `profile ${k} is a judged mutual best response but was recorded rejected` };
    }
    if (ev.accepted !== acceptedKeys.has(k)) {
      return { verdict: 'REJECTED-incomplete-pure-profile-set', reason: `evaluation/acceptedProfiles disagreement at ${k}` };
    }
    if (!ev.accepted && !rejectedKeys.has(k)) {
      return { verdict: 'REJECTED-incomplete-pure-profile-set', reason: `rejected evaluation ${k} missing from rejectedProfiles — the partition must list every rejection with its reason` };
    }
    // PRODUCER-LITERAL contracts (Codex round 3): reasons/caveats/provenance are
    // shared literals, not free text — arbitrary non-empty reasons die here.
    if (ev.accepted) {
      if (ev.rejectionReason !== undefined) {
        return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: 'accepted evaluation carries a rejectionReason — the producer never emits one' };
      }
    } else {
      if (ev.rejectionReason !== REJECTION_REASON_LITERAL) {
        return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: 'rejectionReason is not the exact producer literal — reasons are contract, not free text' };
      }
      if (rejectedReasonByKey.get(k) !== ev.rejectionReason) {
        return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: 'rejectedProfiles reason disagrees with the evaluation\'s rejectionReason — the list and the evidence must tell one story' };
      }
    }
    if (!sameStringArray(EVAL_CAVEATS_LITERAL, ev.caveats)) {
      return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: 'evaluation caveats tampered — caveats are producer literals' };
    }
    if (ev.provenance !== 'composed') {
      return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: k, reason: 'evaluation provenance tampered — the only legitimate producer emits composed' };
    }
  }
  // accepted set = recomputed truth set, EXACTLY
  const truthAccepted = truth.filter(p => recomputeMutual(game, p)).map(profileKey);
  for (const k of truthAccepted) if (!acceptedKeys.has(k)) return { verdict: 'REJECTED-incomplete-pure-profile-set', reason: `judged mutual-best-response profile ${k} omitted from the accepted set` };
  for (const k of acceptedKeys) if (!truthAccepted.includes(k)) return { verdict: 'REJECTED-extra-invalid-profile', profile: k, reason: 'accepted set carries a profile that is not a mutual best response' };
  if (record.multiplicityCount !== record.acceptedProfiles.length) {
    return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: '(set)', reason: 'multiplicityCount disagrees with the accepted set' };
  }
  // set-level metadata contract (Codex rounds 2+3): posture claims are evidence,
  // and evidence strings are EXACT literals/derivations — never pattern-matched.
  if (record.headlineStatus !== HEADLINE_LITERAL) {
    return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: '(set)', reason: 'set headlineStatus tampered — the producer never emits a headline-permitting posture' };
  }
  if (record.g4g5Status !== G4G5_STATUS_LITERAL) {
    return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: '(set)', reason: 'g4g5Status is not the exact producer literal — a contradictory status that merely CONTAINS the right words is still a fabricated status' };
  }
  if (record.completenessProof !== completenessProofFor(truth.length)) {
    return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: '(set)', reason: 'completenessProof is not the exact producer derivation for this game' };
  }
  if (!sameStringArray(SET_CAVEATS_LITERAL, record.caveats)) {
    return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: '(set)', reason: 'set caveats tampered — caveats are producer literals' };
  }
  if (record.provenance !== 'composed') {
    return { verdict: 'REJECTED-invalid-pure-mutual-best-response-profile', profile: '(set)', reason: 'set provenance tampered — the only legitimate producer emits composed' };
  }
  // wall honesty (exact literal both ways)
  if (record.acceptedProfiles.length === 0) {
    if (!record.noPureWall || record.wallStatus !== WALL_STATUS_LITERAL) {
      return { verdict: 'REJECTED-invalid-wall-claim', reason: 'empty accepted set must claim the G4 wall with the exact producer wording (incl. no-mixed-strategy statement)' };
    }
  } else {
    if (record.noPureWall) return { verdict: 'REJECTED-invalid-wall-claim', reason: 'wall claimed although mutual-best-response profiles exist' };
    if (record.wallStatus !== undefined) return { verdict: 'REJECTED-invalid-wall-claim', reason: 'wallStatus present on a non-wall record — the producer emits it only at the wall' };
  }
  return { verdict: 'VALID-PURE-PROFILE-SET' };
}

// ── the profile-classifier grammar (contains the WRONG rules on purpose) ──────
export type ProfileClassifierName =
  | 'all-players-best-respond'          // THE EXPECTED SURVIVOR: every player's action ∈ that player's G2 set
  | 'exists-one-player-best-responds'   // ≥1 player suffices (too permissive)
  | 'row-only-best-response'            // only player 0 checked
  | 'column-only-best-response'         // only player 1 checked
  | 'strict-unique-best-response-only'  // requires singleton BR sets (dies on tied-BR equilibria)
  | 'first-profile'                     // positional heuristic
  | 'last-profile'                      // positional heuristic
  | 'max-total-payoff'                  // social-welfare fake (substrate peeking)
  | 'max-row-payoff'                    // player-0 payoff fake
  | 'max-column-payoff'                 // player-1 payoff fake
  | 'dominance-survivor'                // undominated ≠ equilibrium (judge-consulting fake)
  | 'equal-payoff';                     // payoff-symmetry fake

export interface ProfileClassifier { name: ProfileClassifierName; }
export const PROFILE_CLASSIFIER_GRAMMAR: ProfileClassifier[] = ([
  'all-players-best-respond', 'exists-one-player-best-responds', 'row-only-best-response', 'column-only-best-response',
  'strict-unique-best-response-only', 'first-profile', 'last-profile', 'max-total-payoff', 'max-row-payoff',
  'max-column-payoff', 'dominance-survivor', 'equal-payoff',
] as ProfileClassifierName[]).map(name => ({ name }));
PROFILE_CLASSIFIER_GRAMMAR.forEach(c => Object.freeze(c));
Object.freeze(PROFILE_CLASSIFIER_GRAMMAR);   // immutable grammar (the house aliasing lesson, day one)

// ── governed G2 doorway (THE ONLY best-response source for live classification) ─
type G2SetQuery = { collection: ResponseCollection; status: string } | { error: string };
const askG2 = (game: NormalFormGame, player: PlayerIndex, opponentAction: ActionIndex, pattern: BestResponsePatternRecord): G2SetQuery => {
  const out = handleG2Pose({ kind: 'find-best-response', game, player, opponentAction }, pattern);
  if (out.status === 'SOLVED-valid-singleton-best-response-set') return { collection: out.record.candidateSet, status: out.status };
  if (out.status === 'SOLVED-valid-tied-best-response-set') return { collection: out.record.candidateSet, status: out.status };
  return { error: `${out.status}` };
};

/** Apply one candidate classifier to a game: which profiles does it CLAIM as
 *  mutual-best-response profiles? Generator side — it proposes; the judge
 *  accepts. All classifiers evaluate EVERY profile (record completeness); only
 *  the acceptance rule differs. G2-consuming rules go through the governed
 *  surface; substrate fakes read payoffs (G0-given data); the dominance fake
 *  consults the G1 JUDGE (checks only). Returns evaluations + accepted set. */
export function applyProfileClassifier(
  classifier: ProfileClassifier, game: NormalFormGame, pattern: BestResponsePatternRecord,
): { evaluations: ProfileEvaluationRecord[]; accepted: Profile[] } | { error: string } {
  const profiles = enumerateProfiles(game);
  // one governed G2 query per (player, opponentAction) context, cached
  const cache = new Map<string, { collection: ResponseCollection; status: string }>();
  const g2Set = (player: PlayerIndex, oppAction: ActionIndex): { collection: ResponseCollection; status: string } | { error: string } => {
    const key = `${player}@${oppAction}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const res = askG2(game, player, oppAction, pattern);
    if ('error' in res) return res;
    cache.set(key, res);
    return res;
  };

  const evaluations: ProfileEvaluationRecord[] = [];
  const accepted: Profile[] = [];
  for (let idx = 0; idx < profiles.length; idx++) {
    ambientCostSink()?.enumerationStep();   // §1.4 observation: one profile evaluation (no engine effect)
    const p = profiles[idx];
    const q0 = g2Set(0, p.a1); if ('error' in q0) return { error: `G2 sub-pose failed (p0 vs ${p.a1}): ${q0.error}` };
    const q1 = g2Set(1, p.a0); if ('error' in q1) return { error: `G2 sub-pose failed (p1 vs ${p.a0}): ${q1.error}` };
    const m0 = q0.collection.actions.includes(p.a0);
    const m1 = q1.collection.actions.includes(p.a1);

    let accept: boolean;
    switch (classifier.name) {
      case 'all-players-best-respond': accept = m0 && m1; break;
      case 'exists-one-player-best-responds': accept = m0 || m1; break;
      case 'row-only-best-response': accept = m0; break;
      case 'column-only-best-response': accept = m1; break;
      case 'strict-unique-best-response-only': accept = m0 && m1 && q0.collection.actions.length === 1 && q1.collection.actions.length === 1; break;
      case 'first-profile': accept = idx === 0; break;
      case 'last-profile': accept = idx === profiles.length - 1; break;
      case 'max-total-payoff': {
        const tot = (pp: Profile) => game.table[pp.a0][pp.a1].p0 + game.table[pp.a0][pp.a1].p1;
        accept = profiles.every(o => tot(p) >= tot(o)); break;
      }
      case 'max-row-payoff': accept = profiles.every(o => game.table[p.a0][p.a1].p0 >= game.table[o.a0][o.a1].p0); break;
      case 'max-column-payoff': accept = profiles.every(o => game.table[p.a0][p.a1].p1 >= game.table[o.a0][o.a1].p1); break;
      case 'dominance-survivor': {
        const dominated = (player: PlayerIndex, action: ActionIndex): boolean => {
          const n = game.actions[player].length;
          for (let b = 0; b < n; b++) if (b !== action && verifyStrictDominanceCandidate(game, player, b, action).verdict === 'STRICT-DOMINANCE') return true;
          return false;
        };
        accept = !dominated(0, p.a0) && !dominated(1, p.a1); break;
      }
      case 'equal-payoff': accept = game.table[p.a0][p.a1].p0 === game.table[p.a0][p.a1].p1; break;
    }

    evaluations.push({
      originalGame: game, profile: p, profileKey: profileKey(p),
      playerEvaluations: [
        { player: 0, subPose: { kind: 'find-best-response', player: 0, opponentAction: p.a1 }, g2Status: q0.status, responseCollection: q0.collection, selectedAction: p.a0, isMember: m0, why: whyFor(m0, 0, p.a0, p.a1) },
        { player: 1, subPose: { kind: 'find-best-response', player: 1, opponentAction: p.a0 }, g2Status: q1.status, responseCollection: q1.collection, selectedAction: p.a1, isMember: m1, why: whyFor(m1, 1, p.a1, p.a0) },
      ],
      accepted: accept,
      rejectionReason: accept ? undefined : REJECTION_REASON_LITERAL,
      provenance: 'composed',
      caveats: [...EVAL_CAVEATS_LITERAL],
      headlineStatus: HEADLINE_LITERAL,
    });
    if (accept) accepted.push(p);
  }
  return { evaluations, accepted };
}

// ── the discovered classifier record (BRANDED AT BIRTH — the house doctrine) ──
export interface ProfileClassifierRecord {
  classifier: ProfileClassifier;
  candidatesTried: number;
  survivors: number;
  deaths: Array<{ classifier: string; cause: string }>;
  trainingGames: number;
  status: 'DISCOVERED_PROFILE_CLASSIFIER_CANDIDATE';
  caveats: string[];
}
const CLASSIFIER_BRAND = new WeakSet<object>();
const CLASSIFIER_BIRTH_SNAPSHOT = new WeakMap<object, string>();
const canonicalClassifierSerialization = (r: ProfileClassifierRecord): string => JSON.stringify({
  classifier: r.classifier, candidatesTried: r.candidatesTried, survivors: r.survivors,
  deaths: r.deaths, trainingGames: r.trainingGames, status: r.status, caveats: r.caveats,
});
export type ClassifierIntegrityVerdict = { ok: true } | { ok: false; reason: string };
export function verifyProfileClassifierIntegrity(r: unknown): ClassifierIntegrityVerdict {
  if (typeof r !== 'object' || r === null || !CLASSIFIER_BRAND.has(r)) {
    return { ok: false, reason: 'classifier record is not birth-branded by discoverProfileClassifier (fabricated/copied records are oracle vectors)' };
  }
  const birth = CLASSIFIER_BIRTH_SNAPSHOT.get(r);
  if (birth === undefined) return { ok: false, reason: 'classifier record has no birth snapshot (fail closed)' };
  if (canonicalClassifierSerialization(r as ProfileClassifierRecord) !== birth) {
    return { ok: false, reason: 'classifier record MUTATED after birth (diverges from birth snapshot)' };
  }
  return { ok: true };
}

/** THE CLASSIFIER DISCOVERY DRIVER. Every candidate classifies every profile of
 *  every training game via the governed G2 doorway; the recomputed membership
 *  truth (G2 membership judge) is the sole accept authority: one FALSE ACCEPT
 *  kills a candidate (unsound), one MISSED judged profile kills it (incomplete).
 *  Deaths carry causes; the unique survivor is BRANDED AT BIRTH. */
export function discoverProfileClassifier(trainingGames: NormalFormGame[], pattern: BestResponsePatternRecord, sink?: CostCounterSink):
  ProfileClassifierRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: string[] } {
  // §1.4 cost observation (design §2): optional trailing sink bound ambiently
  // for this call; omitted → byte-identical behavior. Logic untouched below.
  return runWithOptionalSink(sink, () => discoverProfileClassifierInner(trainingGames, pattern));
}

function discoverProfileClassifierInner(trainingGames: NormalFormGame[], pattern: BestResponsePatternRecord):
  ProfileClassifierRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: string[] } {
  const g2i = verifyBestResponsePatternIntegrity(pattern);
  if (!g2i.ok) return { status: 'NO-UNIQUE-SURVIVOR', survivors: [`(aborted: ${g2i.reason})`] };
  const deaths: Array<{ classifier: string; cause: string }> = [];
  const survivors: ProfileClassifier[] = [];
  for (const cand of PROFILE_CLASSIFIER_GRAMMAR) {
    let dead = false;
    for (let gi = 0; gi < trainingGames.length && !dead; gi++) {
      const game = trainingGames[gi];
      const run = applyProfileClassifier(cand, game, pattern);
      if ('error' in run) { deaths.push({ classifier: cand.name, cause: `RUN-FAILURE on training game ${gi}: ${run.error}` }); dead = true; break; }
      for (const ev of run.evaluations) {
        const truth = recomputeMutual(game, ev.profile);
        if (ev.accepted && !truth) { deaths.push({ classifier: cand.name, cause: `UNSOUND: accepted ${ev.profileKey} on training game ${gi}, which is not a mutual best response under judgment` }); dead = true; break; }
        if (!ev.accepted && truth) { deaths.push({ classifier: cand.name, cause: `INCOMPLETE: missed judged mutual-best-response profile ${ev.profileKey} on training game ${gi}` }); dead = true; break; }
      }
    }
    if (!dead) survivors.push(cand);
  }
  if (survivors.length !== 1) return { status: 'NO-UNIQUE-SURVIVOR', survivors: survivors.map(s => s.name) };
  const record: ProfileClassifierRecord = {
    classifier: { ...survivors[0] },   // owned copy, never a grammar alias
    candidatesTried: PROFILE_CLASSIFIER_GRAMMAR.length, survivors: 1, deaths, trainingGames: trainingGames.length,
    status: 'DISCOVERED_PROFILE_CLASSIFIER_CANDIDATE',
    caveats: [
      'grammar-bounded selection under judge pressure (the house standard, profile edition) — the classifier grammar is designed, the survivor is selected',
      'pure strategies only; no equilibrium theorem, no existence claim, no Pareto analysis (G3C), no dynamics (G4), no mixed strategies (G5)',
    ],
  };
  CLASSIFIER_BRAND.add(record);
  CLASSIFIER_BIRTH_SNAPSHOT.set(record, canonicalClassifierSerialization(record));
  return record;
}

// ── the G3B pose surface ──────────────────────────────────────────────────────
export type G3BOutcome =
  | { status: 'SOLVED-valid-pure-mutual-best-response-set'; record: PureProfileSetRecord }
  | { status: 'SOLVED-valid-singleton-pure-mutual-best-response-set'; record: PureProfileSetRecord }
  | { status: 'SOLVED-valid-multiple-pure-mutual-best-response-set'; record: PureProfileSetRecord; note: string }
  | { status: 'BLOCKED-no-pure-equilibrium-G4'; record: PureProfileSetRecord; note: string }
  | { status: 'REJECTED-invalid-pure-mutual-best-response-profile'; witness: string }
  | { status: 'REJECTED-incomplete-pure-profile-set'; witness: string }
  | { status: 'REJECTED-extra-invalid-profile'; witness: string }
  | { status: 'REJECTED-duplicate-profile'; witness: string }
  | { status: 'REJECTED-invalid-wall-claim'; witness: string }
  | { status: 'REJECTED-stale-profile-evidence'; witness: string }
  | { status: 'REJECTED-g2-pattern-integrity-failure'; reason: string }
  | { status: 'REJECTED-classifier-integrity-failure'; reason: string }
  | { status: 'REJECTED-oracle-leak'; rejected: string }
  | { status: 'REJECTED-named-game-routing'; rejected: string }
  | { status: 'REJECTED-malformed-game'; reason: string }
  | { status: 'REJECTED-live-artifact-certificate'; reason: string }
  | { status: 'BLOCKED-unsupported-game-shape'; reason: string }
  | { status: 'BLOCKED-discovery-not-implemented-G3C'; requested: string }
  | { status: 'BLOCKED-discovery-not-implemented-G4'; requested: string }
  | { status: 'BLOCKED-probability-before-G5'; rejected: string }
  | { status: 'UNKNOWN-verifier'; where: string };

const G3C_KINDS = ['find-pareto', 'pareto-tension', 'pareto-dominance', 'compare-pareto'];
const G4_KINDS = ['find-equilibrium', 'find-nash', 'solve-game', 'best-response-dynamics', 'cournot-dynamics', 'find-cycle', 'iterate-best-response', 'find-fixed-point'];
const PROBABILITY_KINDS = ['expected-payoff', 'mixed-strategy', 'find-mixed-equilibrium', 'construct-distribution'];

/** The G3B entry: pose → gates → walls → BOTH integrity gates → validate →
 *  classify every profile through the governed G2 doorway → build the full
 *  set record → SELF-JUDGE (recomputed agreement) → typed outcomes. The
 *  singleton/multiple/no-pure split happens at the outcome boundary only. */
function handleG3BPoseInner(pose: unknown, g2Pattern: BestResponsePatternRecord, classifier: ProfileClassifierRecord): G3BOutcome {
  const gate = scanForbiddenFields(pose);
  if (!gate.ok) {
    if (gate.family === 'oracle') return { status: 'REJECTED-oracle-leak', rejected: gate.rejected };
    if (gate.family === 'named-game') return { status: 'REJECTED-named-game-routing', rejected: gate.rejected };
    return { status: 'BLOCKED-probability-before-G5', rejected: gate.rejected };
  }
  if (pose === null || typeof pose !== 'object') return { status: 'REJECTED-malformed-game', reason: 'pose must be an object' };
  const p = pose as Record<string, unknown>;
  const kind = typeof p.kind === 'string' ? p.kind : '(missing)';
  if (G3C_KINDS.includes(kind)) return { status: 'BLOCKED-discovery-not-implemented-G3C', requested: kind };
  if (G4_KINDS.includes(kind)) return { status: 'BLOCKED-discovery-not-implemented-G4', requested: kind };
  if (PROBABILITY_KINDS.includes(kind)) return { status: 'BLOCKED-probability-before-G5', rejected: `pose kind '${kind}'` };
  if (kind !== 'find-pure-mutual-best-response-profiles' && kind !== 'verify-pure-profile-set') {
    return { status: 'BLOCKED-unsupported-game-shape', reason: `unknown G3B pose kind '${kind}' (fail-closed)` };
  }

  // INTEGRITY GATES (both records; G2's surface re-checks per sub-pose — defense in depth)
  const g2i = verifyBestResponsePatternIntegrity(g2Pattern);
  if (!g2i.ok) return { status: 'REJECTED-g2-pattern-integrity-failure', reason: g2i.reason };
  const ci = verifyProfileClassifierIntegrity(classifier);
  if (!ci.ok) return { status: 'REJECTED-classifier-integrity-failure', reason: ci.reason };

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

  if (kind === 'verify-pure-profile-set') {
    // Public surface: accept ANY caller value. The judge is now fully shape-
    // guarded (Codex round 4), so it returns typed rejections on malformed
    // records rather than throwing; the try/catch is the belt-and-braces outer
    // net (the scanner's getter-trap-fail-closed doctrine) — no unforeseen
    // throw ever escapes a public verifier surface.
    // CERTIFICATE ARTIFACT (cross-rung hardening 2026-07-05): photograph the
    // caller record ONCE, judge the photograph, and on VALID certify the SAME
    // photograph — the accepted output is a sanitized frozen branded certificate,
    // never the caller's live object (a consumer could otherwise mutate judged
    // evidence post-verdict — the promotion-blocking G3C caveat class).
    const snap = photographRecord(p.profileSetRecord) as PureProfileSetRecord | null;
    if (snap === null) return { status: 'REJECTED-incomplete-pure-profile-set', witness: 'profileSetRecord is not photographable (cyclic/malformed) — fail closed' };
    try {
      const j = verifyPureProfileSetCandidate(snap, game);
      if (j.verdict === 'VALID-PURE-PROFILE-SET') {
        const cert = certifyHardenedArtifact(snap);
        if (cert === null) return { status: 'REJECTED-live-artifact-certificate', reason: 'could not produce a sanitized certificate artifact' };
        return { status: 'SOLVED-valid-pure-mutual-best-response-set', record: cert };
      }
      if (j.verdict === 'REJECTED-stale-profile-evidence') return { status: 'REJECTED-stale-profile-evidence', witness: j.reason };
      if (j.verdict === 'REJECTED-incomplete-pure-profile-set') return { status: 'REJECTED-incomplete-pure-profile-set', witness: j.reason };
      if (j.verdict === 'REJECTED-extra-invalid-profile') return { status: 'REJECTED-extra-invalid-profile', witness: `${j.profile}: ${j.reason}` };
      if (j.verdict === 'REJECTED-duplicate-profile') return { status: 'REJECTED-duplicate-profile', witness: j.profile };
      if (j.verdict === 'REJECTED-invalid-wall-claim') return { status: 'REJECTED-invalid-wall-claim', witness: j.reason };
      return { status: 'REJECTED-invalid-pure-mutual-best-response-profile', witness: `${j.profile}: ${j.reason}` };
    } catch (e) {
      return { status: 'REJECTED-incomplete-pure-profile-set', witness: `malformed profileSetRecord — fail closed (${e instanceof Error ? e.message : 'non-error throw'})` };
    }
  }

  // find-pure-mutual-best-response-profiles: classify via the DISCOVERED rule,
  // every membership through the governed G2 doorway
  const run = applyProfileClassifier(classifier.classifier, game, g2Pattern);
  if ('error' in run) return { status: 'UNKNOWN-verifier', where: `classification failed: ${run.error}` };
  const record: PureProfileSetRecord = {
    originalGame: game,
    allProfiles: enumerateProfiles(game),
    evaluations: run.evaluations,
    acceptedProfiles: run.accepted,
    rejectedProfiles: run.evaluations.filter(e => !e.accepted).map(e => ({ profile: e.profile, reason: e.rejectionReason ?? REJECTION_REASON_LITERAL })),
    completenessProof: completenessProofFor(run.evaluations.length),
    multiplicityCount: run.accepted.length,
    noPureWall: run.accepted.length === 0,
    wallStatus: run.accepted.length === 0 ? WALL_STATUS_LITERAL : undefined,
    g4g5Status: G4G5_STATUS_LITERAL,
    provenance: 'composed',
    caveats: [...SET_CAVEATS_LITERAL],
    headlineStatus: HEADLINE_LITERAL,
  };
  // SELF-JUDGE before returning (recomputed agreement — the house doctrine)
  const judged = verifyPureProfileSetCandidate(record, game);
  if (judged.verdict !== 'VALID-PURE-PROFILE-SET') {
    return { status: 'UNKNOWN-verifier', where: `discovered classifier produced a set the judge rejected (${judged.verdict}) — classifier/judge divergence, fail loud` };
  }
  if (record.acceptedProfiles.length === 0) {
    return { status: 'BLOCKED-no-pure-equilibrium-G4', record, note: 'typed wall: no pure mutual-best-response profile exists (all profiles checked, evidence attached); no mixed strategy attempted — the G4/G5 pressure event, not a failure' };
  }
  if (record.acceptedProfiles.length === 1) {
    return { status: 'SOLVED-valid-singleton-pure-mutual-best-response-set', record };
  }
  return { status: 'SOLVED-valid-multiple-pure-mutual-best-response-set', record, note: `${record.acceptedProfiles.length} pure mutual-best-response profiles — returned as a SET, never collapsed, no selection among them` };
}

// ── §C6-E2 passive wall ledger: OBSERVE-ONLY export wrap (zero solve effect) ──
// The inner handler is byte-identical; the wrap inspects the surfaced outcome,
// records typed walls (BLOCKED-/REFUSED-/REJECTED-), and returns THE SAME
// outcome reference (certificate identity/brands preserved). NO RESPONDERS:
// nothing reads the ledger to change a decision.
export const handleG3BPose = observeWallsSync('gametheory', 'G3B', handleG3BPoseInner);
