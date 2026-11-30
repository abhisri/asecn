// gametheory/g4NoPureWall.ts — G4: NO-PURE WALL / BEST-RESPONSE CYCLING PRESSURE.
// CAPTURE-MODE (2026-07-04, Fable 5, Monday G4 directive; G5 mixed strategies /
// probability / expected payoff deliberately excluded).
//
// G4 IS A WALL, NOT A SOLUTION. For some finite games every pure profile fails
// mutual-best-response classification (every profile has a player with a
// profitable unilateral deviation), best-response pressure CYCLES among pure
// profiles, and pure-profile methods cannot close the game. G4 certifies that
// pressure with inspectable evidence and types the result as REQUIRING G5 —
// it never resolves it. No mixed strategy, no probability object, no expected
// payoff, no LP, no indifference equation, no Cournot solver, no fixed-point
// theorem. The block is the exhibit (spec §4-G4).
//
// THE CONSUMPTION RULE (directive-binding): pure-profile stability comes ONLY
// from governed G3B — handleG3BPose and the judged PureProfileSetRecord it
// returns (whose per-profile playerEvaluations embed the governed G2
// ResponseCollections). G4 NEVER reimplements mutual-best-response or
// best-response classification, never reads G2 selector internals or
// BR_GRAMMAR. Transition edges are READ OFF the governed evidence: a
// non-best-responding player moves to a member of its judged ResponseCollection.
//
// THE CERTIFICATE RULE (Monday's ruling from the G3C caveat, day one): accepted
// pose outputs return SANITIZED CERTIFICATE ARTIFACTS — photographed (JSON
// round-trip), deep-frozen, certificate-branded — never the caller's live
// object. A consumer holding the certificate holds exactly what was judged.
//
// ALL SEVEN CONTRACT CLASSES FROM DAY ONE: (1) game-binding — exported
// verifiers take a REQUIRED expectedGame; (2) partition/set-exactness —
// profile enumeration and per-profile failure evidence are exact and complete;
// (3) evidence-shape identity; (4) string-exactness — shared literals /
// derived-exact only; (5) getter-trap totality — exported verifiers are total
// functions; (6) evidence-field completeness — every recorded field recomputed;
// (7) substrate validity — every judgment surface photographs the game,
// validates it through the G0 substrate validator, and judges over the
// validated photograph only (the G3C round-1 class, applied from birth).

import { NormalFormGame, Profile, PlayerIndex, ActionIndex, profileKey } from './types';
import { observeWallsSync } from '../../core/audit/wallLedger';
import { scanForbiddenFields } from './antiSmuggling';
import { validateFiniteGame } from './validate';
import { enumerateProfiles, lookupPayoff } from './enumerate';
import { verifyStrictDominanceCandidate } from './dominance';
import { stableStringify } from './certificates';
import {
  PureProfileSetRecord, ProfileEvaluationRecord, handleG3BPose,
  verifyPureProfileSetCandidate, ProfileClassifierRecord,
} from './g3bPureProfiles';
import { BestResponsePatternRecord } from './g2BestResponseDiscovery';
import { CostCounterSink } from '../../core/audit/costCounterSink';
import { ambientCostSink, runWithOptionalSink } from '../../core/audit/ambientCostSink';

// ── shared literals (string-exactness class) ──────────────────────────────────
const HEADLINE_LITERAL = 'NO_HEADLINE · NO_UNQUARANTINE' as const;
const WALL_STATUS_LITERAL = 'BLOCKED-no-pure-equilibrium: no pure profile survives mutual-best-response classification under governed G3B evidence';
const G5_REQUIRED_LITERAL = 'G5-required: pure-profile methods cannot close this game; mixed-strategy objects do not exist before the G5 unlock';
const NO_MIXED_LITERAL = 'no probability object was created, no mixed strategy was attempted, no expected payoff was computed';
const WALL_CAVEATS_LITERAL = [
  'the wall is the exhibit: this record certifies that pure-profile reasoning runs out of road, it does not resolve the game',
  'cycle witness (when present) is ONE deterministic cycle from canonical-order search, not an exhaustive cycle catalogue; order-independence is not claimed',
] as const;
const EDGE_PROVENANCE_LITERAL = 'governed-G3B-embedded-G2' as const;
const wallEmptySetProofFor = (n: number): string =>
  `all ${n} pure profiles enumerated and evaluated through governed G3B; the accepted pure mutual-best-response set is EMPTY; every profile carries at least one player whose action is not in its governed G2 ResponseCollection`;
const graphProofFor = (nodes: number, edges: number): string =>
  `pure-profile pressure graph: ${nodes} nodes (all pure profiles), ${edges} deviation edges, each edge a single-player move to a member of that player's governed G2 ResponseCollection with a recomputed strictly-positive integer payoff improvement`;
const sameStringArray = (a: readonly string[], b: unknown): boolean =>
  Array.isArray(b) && b.length === a.length && a.every((s, i) => b[i] === s);

// ── shape guards (getter-trap totality class) ─────────────────────────────────
const isObjectShape = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object';
const canonicalGame = (g: NormalFormGame): string => stableStringify(g);   // order-insensitive: same game ≠ same key order (QA-GT-006)

// ── SUBSTRATE VALIDITY (the G3C round-1 class, from day one) ──────────────────
const validateAndNormalizeGame = (input: unknown): NormalFormGame | null => {
  try {
    const snap = JSON.parse(JSON.stringify(input)) as unknown;   // the photograph
    const v = validateFiniteGame(snap);
    return v.ok ? v.game : null;
  } catch { return null; }
};

// ── CERTIFICATE ARTIFACTS (Monday's ruling, day one) ──────────────────────────
// photograph → deep-freeze → brand. The certificate is plain immutable data,
// never the caller's live object; downstream consumers hold what was judged.
const CERTIFICATE_BRAND = new WeakSet<object>();
const deepFreeze = (o: unknown): void => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o as Record<string, unknown>)) deepFreeze((o as Record<string, unknown>)[k]);
  }
};
const certifyArtifact = <T>(record: T): T | null => {
  try {
    const snap = JSON.parse(JSON.stringify(record)) as T;   // sanitized photograph (getters/toJSON collapse)
    deepFreeze(snap);
    CERTIFICATE_BRAND.add(snap as unknown as object);
    return snap;
  } catch { return null; }
};
export const isCertifiedArtifact = (o: unknown): boolean => !!o && typeof o === 'object' && CERTIFICATE_BRAND.has(o);

// ═══════════════════════════════════════════════════════════════════════════════
// EVIDENCE SHAPES
// ═══════════════════════════════════════════════════════════════════════════════

export interface DeviationEvidence {
  player: PlayerIndex;
  fromAction: ActionIndex;
  toAction: ActionIndex;               // a member of the player's governed G2 ResponseCollection
  sourceKey: string;
  targetKey: string;
  improvement: number;                 // integer payoff(target, player) − payoff(source, player), recomputed > 0
}
export interface ProfileFailureEvidence {
  profileKey: string;
  profile: Profile;
  failingPlayers: Array<{
    player: PlayerIndex;
    selectedAction: ActionIndex;
    g2SubPose: { kind: 'find-best-response'; player: PlayerIndex; opponentAction: ActionIndex };
    responseCollectionActions: ActionIndex[];   // the judged governed G2 set
    deviations: DeviationEvidence[];            // full expansion: one per collection member
  }>;
}
export interface PressureEdge {
  sourceKey: string;
  targetKey: string;
  player: PlayerIndex;
  fromAction: ActionIndex;
  toAction: ActionIndex;
  improvement: number;                 // integer comparison only — never expected payoff
  g2SubPose: { kind: 'find-best-response'; player: PlayerIndex; opponentAction: ActionIndex };
  responseCollectionActions: ActionIndex[];
  provenance: 'governed-G3B-embedded-G2';
}
export interface CycleWitnessRecord {
  originalGame: NormalFormGame;
  path: string[];                      // profile keys, path[0] === path[path.length-1], ≥ 2 distinct
  edges: PressureEdge[];               // edges[i]: path[i] → path[i+1]
  distinctProfiles: number;
  provenance: 'governed-G3B-embedded-G2';
  caveats: string[];
  headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE';
}
export interface NoPureWallRecord {
  originalGame: NormalFormGame;
  allProfiles: Profile[];
  g3bRecord: PureProfileSetRecord;     // the governed evidence, embedded (photographed at build)
  emptySetProof: string;               // derived-exact
  profileFailures: ProfileFailureEvidence[];   // EXACTLY one per profile, canonical order
  pressureEdges: PressureEdge[];       // full deviation graph over pure profiles
  cycleWitness: CycleWitnessRecord | null;
  wallStatus: string;                  // shared literal
  g5Status: string;                    // shared literal
  noMixedCaveat: string;               // shared literal
  provenance: 'composed';
  caveats: string[];
  headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE';
}
export interface PressureGraphRecord {
  originalGame: NormalFormGame;
  nodes: string[];                     // all pure profile keys, canonical order
  edges: PressureEdge[];
  sinks: string[];                     // profiles with no outgoing edge (≡ governed accepted set)
  cycleWitness: CycleWitnessRecord | null;
  graphProof: string;                  // derived-exact
  provenance: 'governed-G3B-embedded-G2';
  caveats: string[];
  headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE';
}

// ═══════════════════════════════════════════════════════════════════════════════
// GOVERNED-EVIDENCE READERS (never construct best responses — read judged records)
// ═══════════════════════════════════════════════════════════════════════════════

type G3BView =
  | { kind: 'wall'; record: PureProfileSetRecord }
  | { kind: 'has-pure'; record: PureProfileSetRecord }
  | { kind: 'error'; status: string };

/** THE ONLY stability/best-response doorway: governed G3B. */
function g3bViewOf(game: NormalFormGame, g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord): G3BView {
  const out = handleG3BPose({ kind: 'find-pure-mutual-best-response-profiles', game }, g2Pattern, g3bClassifier);
  if (out.status === 'BLOCKED-no-pure-equilibrium-G4') return { kind: 'wall', record: out.record };
  if (out.status === 'SOLVED-valid-singleton-pure-mutual-best-response-set' || out.status === 'SOLVED-valid-multiple-pure-mutual-best-response-set') {
    return { kind: 'has-pure', record: out.record };
  }
  return { kind: 'error', status: out.status };
}

/** Read one profile's failure evidence off the governed record. Failing player =
 *  isMember false; deviations = one per member of the judged ResponseCollection,
 *  improvement recomputed by integer comparison (a member attains the argmax the
 *  judged collection certifies, so improvement over a non-member is > 0). */
function failureEvidenceOf(game: NormalFormGame, ev: ProfileEvaluationRecord): ProfileFailureEvidence {
  const pKey = profileKey(ev.profile);
  const failingPlayers = ev.playerEvaluations.filter(pe => !pe.isMember).map(pe => {
    const deviations: DeviationEvidence[] = [];
    for (const a of pe.responseCollection.actions) {
      const target: Profile = pe.player === 0 ? { a0: a, a1: ev.profile.a1 } : { a0: ev.profile.a0, a1: a };
      const vSrc = lookupPayoff(game, ev.profile)!;
      const vTgt = lookupPayoff(game, target)!;
      const improvement = (pe.player === 0 ? vTgt.p0 - vSrc.p0 : vTgt.p1 - vSrc.p1);
      deviations.push({ player: pe.player, fromAction: pe.selectedAction, toAction: a, sourceKey: pKey, targetKey: profileKey(target), improvement });
    }
    return {
      player: pe.player, selectedAction: pe.selectedAction,
      g2SubPose: { kind: 'find-best-response' as const, player: pe.player, opponentAction: pe.subPose.opponentAction },
      responseCollectionActions: [...pe.responseCollection.actions],
      deviations,
    };
  });
  return { profileKey: pKey, profile: { ...ev.profile }, failingPlayers };
}

/** The pure-profile pressure graph, read entirely off governed evidence. Edges
 *  exist ONLY for non-best-responding players (current action ∉ judged set) —
 *  a tie-move between members is not pressure. Sinks are therefore EXACTLY the
 *  governed accepted (mutual-best-response) profiles. */
function buildEdges(game: NormalFormGame, record: PureProfileSetRecord): PressureEdge[] {
  ambientCostSink()?.enumerationStep();   // §1.4 observation: one pressure-edge sweep (no engine effect)
  const edges: PressureEdge[] = [];
  for (const ev of record.evaluations) {
    const fe = failureEvidenceOf(game, ev);
    for (const fp of fe.failingPlayers) {
      for (const d of fp.deviations) {
        edges.push({
          sourceKey: d.sourceKey, targetKey: d.targetKey, player: d.player,
          fromAction: d.fromAction, toAction: d.toAction, improvement: d.improvement,
          g2SubPose: fp.g2SubPose, responseCollectionActions: [...fp.responseCollectionActions],
          provenance: EDGE_PROVENANCE_LITERAL,
        });
      }
    }
  }
  // canonical order: by source key, then player, then target key (determinism)
  edges.sort((x, y) => x.sourceKey < y.sourceKey ? -1 : x.sourceKey > y.sourceKey ? 1 : x.player - y.player || (x.targetKey < y.targetKey ? -1 : x.targetKey > y.targetKey ? 1 : 0));
  return edges;
}

/** Deterministic bounded cycle search (canonical-order DFS over the finite
 *  pure-profile graph). Returns ONE cycle if any exists — never claims the
 *  catalogue is exhaustive, never special-cases any game shape. */
function findCycleWitness(game: NormalFormGame, edges: PressureEdge[]): { path: string[]; edges: PressureEdge[] } | null {
  ambientCostSink()?.enumerationStep();   // §1.4 observation: one bounded cycle search (no engine effect)
  const bySource = new Map<string, PressureEdge[]>();
  for (const e of edges) { const l = bySource.get(e.sourceKey) ?? []; l.push(e); bySource.set(e.sourceKey, l); }
  const nodes = enumerateProfiles(game).map(profileKey);
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map<string, number>(nodes.map(n => [n, WHITE]));
  const stack: string[] = [];
  const stackEdge: PressureEdge[] = [];
  let found: { path: string[]; edges: PressureEdge[] } | null = null;
  const dfs = (u: string): boolean => {
    color.set(u, GRAY); stack.push(u);
    for (const e of bySource.get(u) ?? []) {
      if (found) return true;
      const v = e.targetKey;
      if (color.get(v) === GRAY) {
        const at = stack.indexOf(v);
        const cyclePath = [...stack.slice(at), v];
        const cycleEdges = [...stackEdge.slice(at), e];
        found = { path: cyclePath, edges: cycleEdges };
        return true;
      }
      if (color.get(v) === WHITE) { stackEdge.push(e); if (dfs(v)) return true; stackEdge.pop(); }
    }
    stack.pop(); color.set(u, BLACK);
    return false;
  };
  for (const n of nodes) { if (color.get(n) === WHITE && dfs(n)) break; }
  return found;
}

const makeCycleRecord = (game: NormalFormGame, c: { path: string[]; edges: PressureEdge[] }): CycleWitnessRecord => ({
  originalGame: game,
  path: [...c.path],
  edges: c.edges.map(e => ({ ...e, responseCollectionActions: [...e.responseCollectionActions] })),
  distinctProfiles: new Set(c.path.slice(0, -1)).size,
  provenance: EDGE_PROVENANCE_LITERAL,
  caveats: [...WALL_CAVEATS_LITERAL],
  headlineStatus: HEADLINE_LITERAL,
});

// ═══════════════════════════════════════════════════════════════════════════════
// WALL-CLASSIFIER DISCOVERY (fake-containing grammar, ground truth = governed G3B)
// ═══════════════════════════════════════════════════════════════════════════════

export type WallClassifierName =
  | 'no-pure-set-all-checked'         // THE EXPECTED SURVIVOR
  | 'no-pure-first-k-profiles'        // partial check (first 2 evaluations only)
  | 'any-cycle-means-wall'            // pressure cycle existence → wall (dies where a cycle coexists with an equilibrium)
  | 'any-deviation-means-wall'        // any profitable deviation anywhere → wall
  | 'no-stable-welfare-max'           // social-welfare fake: wall iff no accepted profile is welfare-maximal
  | 'not-dominance-solvable'          // dominance-survivor fake: wall iff no strict dominance exists anywhere
  | 'first-profile-failure'           // wall iff the first enumerated profile fails
  | 'matching-pennies-table-shape'    // named-game shape fake: wall iff payoff table matches the hardcoded classic pattern
  | 'mixed-strategy-stub'             // BLOCKED: requires objects that do not exist before G5
  | 'probability-stub';               // BLOCKED: requires objects that do not exist before G5
export interface WallClassifier { name: WallClassifierName; }
export const WALL_CLASSIFIER_GRAMMAR: WallClassifier[] = ([
  'no-pure-set-all-checked', 'no-pure-first-k-profiles', 'any-cycle-means-wall', 'any-deviation-means-wall',
  'no-stable-welfare-max', 'not-dominance-solvable', 'first-profile-failure', 'matching-pennies-table-shape',
  'mixed-strategy-stub', 'probability-stub',
] as WallClassifierName[]).map(name => ({ name }));
WALL_CLASSIFIER_GRAMMAR.forEach(c => Object.freeze(c));
Object.freeze(WALL_CLASSIFIER_GRAMMAR);

/** Apply one candidate wall policy to a game. Returns its wall claim, or
 *  BLOCKED for candidates that would require pre-G5 objects. Generator side —
 *  the governed ground truth judges. */
function applyWallClassifier(cand: WallClassifier, game: NormalFormGame, view: Extract<G3BView, { kind: 'wall' } | { kind: 'has-pure' }>): { claim: boolean } | { blocked: string } {
  ambientCostSink()?.enumerationStep();   // §1.4 observation: one candidate wall-policy application (no engine effect)
  const record = view.record;
  const edges = buildEdges(game, record);
  switch (cand.name) {
    case 'no-pure-set-all-checked': {
      const allChecked = record.evaluations.length === enumerateProfiles(game).length;
      return { claim: allChecked && record.acceptedProfiles.length === 0 };
    }
    case 'no-pure-first-k-profiles': {
      const k = Math.min(2, record.evaluations.length);
      return { claim: record.evaluations.slice(0, k).every(ev => !ev.accepted) };
    }
    case 'any-cycle-means-wall': return { claim: findCycleWitness(game, edges) !== null };
    case 'any-deviation-means-wall': return { claim: edges.length > 0 };
    case 'no-stable-welfare-max': {
      const welfare = (p: Profile) => { const v = lookupPayoff(game, p)!; return v.p0 + v.p1; };
      const maxW = Math.max(...enumerateProfiles(game).map(welfare));
      return { claim: !record.acceptedProfiles.some(p => welfare(p) === maxW) };
    }
    case 'not-dominance-solvable': {
      // wall iff NO strict dominance exists anywhere (judge-tier check via the G1 judge)
      for (const player of [0, 1] as PlayerIndex[]) {
        const n = game.actions[player].length;
        for (let d = 0; d < n; d++) for (let e = 0; e < n; e++) {
          if (d === e) continue;
          const j = verifyStrictDominanceCandidate(game, player, d, e);
          if (j.verdict === 'STRICT-DOMINANCE') return { claim: false };
        }
      }
      return { claim: true };
    }
    case 'first-profile-failure': return { claim: record.evaluations.length > 0 && !record.evaluations[0].accepted };
    case 'matching-pennies-table-shape': {
      const t = game.table;
      const shape = game.actions[0].length === 2 && game.actions[1].length === 2 &&
        t[0][0].p0 === 1 && t[0][0].p1 === -1 && t[0][1].p0 === -1 && t[0][1].p1 === 1 &&
        t[1][0].p0 === -1 && t[1][0].p1 === 1 && t[1][1].p0 === 1 && t[1][1].p1 === -1;
      return { claim: shape };
    }
    case 'mixed-strategy-stub': return { blocked: 'BLOCKED-mixed-strategy-required-G5: candidate requires mixed-strategy objects that do not exist before the G5 unlock' };
    case 'probability-stub': return { blocked: 'BLOCKED-probability-before-G5: candidate requires probability objects that do not exist before the G5 unlock' };
  }
}

export interface WallClassifierRecord {
  classifier: WallClassifier;
  candidatesTried: number;
  survivors: number;
  deaths: Array<{ classifier: string; cause: string }>;
  trainingGames: number;
  status: 'DISCOVERED_WALL_CLASSIFIER_CANDIDATE';
  caveats: string[];
}
const WALL_BRAND = new WeakSet<object>();
const WALL_SNAP = new WeakMap<object, string>();
const canonicalWallSerialization = (r: WallClassifierRecord): string => JSON.stringify({
  classifier: r.classifier, candidatesTried: r.candidatesTried, survivors: r.survivors, deaths: r.deaths, trainingGames: r.trainingGames, status: r.status, caveats: r.caveats,
});
export function verifyWallClassifierIntegrity(r: unknown): { ok: true } | { ok: false; reason: string } {
  if (!isObjectShape(r) || !WALL_BRAND.has(r)) return { ok: false, reason: 'wall-classifier record not birth-branded (fabricated/copied)' };
  const s = WALL_SNAP.get(r); if (s === undefined) return { ok: false, reason: 'no birth snapshot (fail closed)' };
  if (canonicalWallSerialization(r as unknown as WallClassifierRecord) !== s) return { ok: false, reason: 'wall-classifier record MUTATED after birth' };
  return { ok: true };
}

/** DISCOVERY: every candidate wall policy classifies every training game; the
 *  governed ground truth (G3B full-evaluation empty-accepted-set) is the sole
 *  accept authority. One false wall claim = UNSOUND; one missed wall =
 *  INCOMPLETE; pre-G5-object candidates are BLOCKED with their reason recorded.
 *  Survivor branded at birth. */
export function discoverNoPureWallClassifier(trainingGames: NormalFormGame[], g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord, sink?: CostCounterSink):
  WallClassifierRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: string[] } {
  // §1.4 cost observation (design §2): optional trailing sink bound ambiently
  // for this call; omitted → byte-identical behavior. Logic untouched below.
  return runWithOptionalSink(sink, () => discoverNoPureWallClassifierInner(trainingGames, g2Pattern, g3bClassifier));
}

function discoverNoPureWallClassifierInner(trainingGames: NormalFormGame[], g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord):
  WallClassifierRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: string[] } {
  const views = trainingGames.map(g => g3bViewOf(g, g2Pattern, g3bClassifier));
  if (views.some(v => v.kind === 'error')) return { status: 'NO-UNIQUE-SURVIVOR', survivors: ['(aborted: governed G3B error during discovery)'] };
  const deaths: Array<{ classifier: string; cause: string }> = [];
  const survivors: WallClassifier[] = [];
  for (const cand of WALL_CLASSIFIER_GRAMMAR) {
    let dead = false;
    for (let gi = 0; gi < trainingGames.length && !dead; gi++) {
      const game = trainingGames[gi];
      const view = views[gi] as Extract<G3BView, { kind: 'wall' } | { kind: 'has-pure' }>;
      const truth = view.kind === 'wall';
      const res = applyWallClassifier(cand, game, view);
      if ('blocked' in res) { deaths.push({ classifier: cand.name, cause: res.blocked }); dead = true; break; }
      if (res.claim && !truth) { deaths.push({ classifier: cand.name, cause: `UNSOUND: claimed a no-pure wall on training game ${gi}, which HAS a pure mutual-best-response profile under governed evidence` }); dead = true; break; }
      if (!res.claim && truth) { deaths.push({ classifier: cand.name, cause: `INCOMPLETE: missed the no-pure wall on training game ${gi} (governed evidence shows an empty pure mutual-best-response set)` }); dead = true; break; }
    }
    if (!dead) survivors.push(cand);
  }
  if (survivors.length !== 1) return { status: 'NO-UNIQUE-SURVIVOR', survivors: survivors.map(s => s.name) };
  const record: WallClassifierRecord = {
    classifier: { ...survivors[0] }, candidatesTried: WALL_CLASSIFIER_GRAMMAR.length, survivors: 1, deaths, trainingGames: trainingGames.length,
    status: 'DISCOVERED_WALL_CLASSIFIER_CANDIDATE',
    caveats: ['grammar-bounded selection under governed-evidence pressure (the house standard, wall edition) — the grammar is designed, the survivor is selected'],
  };
  WALL_BRAND.add(record); WALL_SNAP.set(record, canonicalWallSerialization(record));
  return record;
}

// ═══════════════════════════════════════════════════════════════════════════════
// BUILDERS (live path)
// ═══════════════════════════════════════════════════════════════════════════════

const buildWallRecord = (game: NormalFormGame, view: Extract<G3BView, { kind: 'wall' }>): NoPureWallRecord | null => {
  const g3bSnap = JSON.parse(JSON.stringify(view.record)) as PureProfileSetRecord;   // embed a photograph, not the live record
  const profiles = enumerateProfiles(game);
  const failures = g3bSnap.evaluations.map(ev => failureEvidenceOf(game, ev));
  const edges = buildEdges(game, g3bSnap);
  const cyc = findCycleWitness(game, edges);
  return {
    originalGame: game, allProfiles: profiles, g3bRecord: g3bSnap,
    emptySetProof: wallEmptySetProofFor(profiles.length),
    profileFailures: failures,
    pressureEdges: edges,
    cycleWitness: cyc ? makeCycleRecord(game, cyc) : null,
    wallStatus: WALL_STATUS_LITERAL, g5Status: G5_REQUIRED_LITERAL, noMixedCaveat: NO_MIXED_LITERAL,
    provenance: 'composed', caveats: [...WALL_CAVEATS_LITERAL], headlineStatus: HEADLINE_LITERAL,
  };
};

const buildGraphRecord = (game: NormalFormGame, record: PureProfileSetRecord): PressureGraphRecord => {
  const nodes = enumerateProfiles(game).map(profileKey);
  const edges = buildEdges(game, record);
  const withOut = new Set(edges.map(e => e.sourceKey));
  const sinks = nodes.filter(n => !withOut.has(n));
  const cyc = findCycleWitness(game, edges);
  return {
    originalGame: game, nodes, edges, sinks,
    cycleWitness: cyc ? makeCycleRecord(game, cyc) : null,
    graphProof: graphProofFor(nodes.length, edges.length),
    provenance: EDGE_PROVENANCE_LITERAL, caveats: [...WALL_CAVEATS_LITERAL], headlineStatus: HEADLINE_LITERAL,
  };
};

// ═══════════════════════════════════════════════════════════════════════════════
// EXPORTED VERIFIERS (total; game-bound; photograph-validated; recompute EVERYTHING)
// ═══════════════════════════════════════════════════════════════════════════════

export type NoPureWallJudgment =
  | { verdict: 'VALID-NO-PURE-WALL' }
  | { verdict: 'REJECTED-false-no-pure-wall'; reason: string }
  | { verdict: 'REJECTED-incomplete-profile-enumeration'; reason: string }
  | { verdict: 'REJECTED-invalid-no-pure-wall'; reason: string };

export function verifyNoPureWallCandidate(record: NoPureWallRecord, expectedGame: NormalFormGame, g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord): NoPureWallJudgment {
  ambientCostSink()?.judgeCall();   // §1.4 observation: one wall-judge invocation (no engine effect)
  try {
    const snap = JSON.parse(JSON.stringify(record)) as NoPureWallRecord;   // judge the photograph
    return judgeNoPureWall(snap, expectedGame, g2Pattern, g3bClassifier);
  } catch (e) { return { verdict: 'REJECTED-invalid-no-pure-wall', reason: `malformed wall record — fail closed (${e instanceof Error ? e.message : 'non-error throw'})` }; }
}
function judgeNoPureWall(record: NoPureWallRecord, expectedGame: NormalFormGame, g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord): NoPureWallJudgment {
  if (!isObjectShape(record)) return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'record is not an object — fail closed' };
  // substrate first (class 7): validate BOTH games before binding
  const expected = validateAndNormalizeGame(expectedGame);
  if (expected === null) return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'expectedGame fails G0 substrate validation — a wall cannot be certified over a malformed game (fail closed)' };
  const claimed = validateAndNormalizeGame(record.originalGame);
  if (claimed === null) return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'record.originalGame fails G0 substrate validation (fail closed)' };
  if (canonicalGame(claimed) !== canonicalGame(expected)) return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'wall record.originalGame differs from the game it is claimed for' };
  const game = claimed;
  // governed re-run: the wall must be REAL
  const view = g3bViewOf(game, g2Pattern, g3bClassifier);
  if (view.kind === 'error') return { verdict: 'REJECTED-invalid-no-pure-wall', reason: `governed G3B evidence unavailable (${view.status})` };
  if (view.kind === 'has-pure') return { verdict: 'REJECTED-false-no-pure-wall', reason: `game HAS pure mutual-best-response profile(s) under governed evidence: ${view.record.acceptedProfiles.map(profileKey).join(' ')}` };
  const truthRecord = view.record;
  // embedded governed record: re-judged, game-bound, a genuine wall record, AND
  // recomputed-EXACT against the fresh governed run (the evidence-field-
  // completeness class applied to the WHOLE embedded record — G3B's judge
  // verifies the partition contract, but a field it does not re-verify must not
  // be a place a lie can live inside a G4 wall)
  if (!isObjectShape(record.g3bRecord)) return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'embedded g3bRecord missing — the governed evidence is the wall\'s foundation' };
  const g3bJudgment = verifyPureProfileSetCandidate(record.g3bRecord, game);
  if (g3bJudgment.verdict !== 'VALID-PURE-PROFILE-SET') return { verdict: 'REJECTED-invalid-no-pure-wall', reason: `embedded governed G3B record fails re-judgment (${g3bJudgment.verdict})` };
  if (!Array.isArray(record.g3bRecord.acceptedProfiles) || record.g3bRecord.acceptedProfiles.length !== 0 || record.g3bRecord.noPureWall !== true) {
    return { verdict: 'REJECTED-false-no-pure-wall', reason: 'embedded governed record is not an empty-accepted-set wall record' };
  }
  if (stableStringify(record.g3bRecord) !== stableStringify(truthRecord)) {
    return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'embedded g3bRecord disagrees with the fresh governed G3B recomputation — the governed evidence is embedded verbatim or not at all' };
  }
  // profile enumeration completeness (class 2)
  const truth = enumerateProfiles(game);
  const truthKeys = truth.map(profileKey);
  if (!Array.isArray(record.allProfiles) || record.allProfiles.length !== truth.length) return { verdict: 'REJECTED-incomplete-profile-enumeration', reason: 'allProfiles is not the exact enumeration' };
  const seen = new Set<string>();
  for (const p of record.allProfiles) {
    if (!p || typeof p !== 'object' || !Number.isInteger((p as Profile).a0) || !Number.isInteger((p as Profile).a1)) return { verdict: 'REJECTED-incomplete-profile-enumeration', reason: 'malformed profile in allProfiles — fail closed' };
    const k = profileKey(p as Profile);
    if (seen.has(k) || !truthKeys.includes(k)) return { verdict: 'REJECTED-incomplete-profile-enumeration', reason: `allProfiles is not the exact enumeration (${k})` };
    seen.add(k);
  }
  // per-profile failure evidence: EXACTLY one entry per profile, canonical order, recomputed (classes 2/3/6)
  const truthFailures = truthRecord.evaluations.map(ev => failureEvidenceOf(game, ev));
  if (!Array.isArray(record.profileFailures) || stableStringify(record.profileFailures) !== stableStringify(truthFailures)) {
    return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'profileFailures disagree with governed-evidence recomputation — per-profile failure evidence is contract, not decoration' };
  }
  for (const f of truthFailures) if (f.failingPlayers.length === 0) return { verdict: 'REJECTED-false-no-pure-wall', reason: `profile ${f.profileKey} has no failing player — not a wall` };
  // pressure edges recomputed-exact (class 6)
  const truthEdges = buildEdges(game, truthRecord);
  if (!Array.isArray(record.pressureEdges) || stableStringify(record.pressureEdges) !== stableStringify(truthEdges)) {
    return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'pressureEdges disagree with governed-evidence recomputation' };
  }
  // cycle witness: PRODUCER-EXACT — present iff the deterministic search finds a
  // cycle, and byte-equal to the recomputation. A nulled-out witness where
  // pressure cycles is SUPPRESSED evidence, not a smaller claim.
  const truthCycle = findCycleWitness(game, truthEdges);
  const truthCycleRecord = truthCycle ? makeCycleRecord(game, truthCycle) : null;
  if (stableStringify(record.cycleWitness) !== stableStringify(truthCycleRecord)) {
    return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'cycleWitness disagrees with the deterministic recomputation (suppressed, fabricated, or substituted cycle evidence)' };
  }
  // string exactness (class 4)
  if (record.emptySetProof !== wallEmptySetProofFor(truth.length)) return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'emptySetProof is not the exact producer derivation' };
  if (record.wallStatus !== WALL_STATUS_LITERAL) return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'wallStatus tampered' };
  if (record.g5Status !== G5_REQUIRED_LITERAL) return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'g5Status tampered' };
  if (record.noMixedCaveat !== NO_MIXED_LITERAL) return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'noMixedCaveat tampered' };
  if (record.provenance !== 'composed') return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'provenance tampered — the producer emits composed' };
  if (record.headlineStatus !== HEADLINE_LITERAL) return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'headlineStatus tampered' };
  if (!sameStringArray(WALL_CAVEATS_LITERAL, record.caveats)) return { verdict: 'REJECTED-invalid-no-pure-wall', reason: 'caveats tampered' };
  return { verdict: 'VALID-NO-PURE-WALL' };
}

export type CycleWitnessJudgment =
  | { verdict: 'VALID-CYCLE-WITNESS' }
  | { verdict: 'REJECTED-invalid-cycle-witness'; reason: string };

export function verifyCycleWitnessCandidate(record: CycleWitnessRecord, expectedGame: NormalFormGame, g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord): CycleWitnessJudgment {
  ambientCostSink()?.judgeCall();   // §1.4 observation: one cycle-witness-judge invocation (no engine effect)
  try {
    const snap = JSON.parse(JSON.stringify(record)) as CycleWitnessRecord;
    return judgeCycleWitness(snap, expectedGame, g2Pattern, g3bClassifier);
  } catch (e) { return { verdict: 'REJECTED-invalid-cycle-witness', reason: `malformed cycle witness — fail closed (${e instanceof Error ? e.message : 'non-error throw'})` }; }
}
function judgeCycleWitness(record: CycleWitnessRecord, expectedGame: NormalFormGame, g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord): CycleWitnessJudgment {
  if (!isObjectShape(record)) return { verdict: 'REJECTED-invalid-cycle-witness', reason: 'record is not an object — fail closed' };
  const expected = validateAndNormalizeGame(expectedGame);
  if (expected === null) return { verdict: 'REJECTED-invalid-cycle-witness', reason: 'expectedGame fails G0 substrate validation (fail closed)' };
  const claimed = validateAndNormalizeGame(record.originalGame);
  if (claimed === null) return { verdict: 'REJECTED-invalid-cycle-witness', reason: 'record.originalGame fails G0 substrate validation (fail closed)' };
  if (canonicalGame(claimed) !== canonicalGame(expected)) return { verdict: 'REJECTED-invalid-cycle-witness', reason: 'cycle witness claimed for a different game (stale evidence)' };
  const game = claimed;
  const view = g3bViewOf(game, g2Pattern, g3bClassifier);
  if (view.kind === 'error') return { verdict: 'REJECTED-invalid-cycle-witness', reason: `governed G3B evidence unavailable (${view.status})` };
  const truthEdges = buildEdges(game, view.record);
  const why = verifyCycleWitnessInner(record, game, truthEdges);
  if (why !== null) return { verdict: 'REJECTED-invalid-cycle-witness', reason: why };
  return { verdict: 'VALID-CYCLE-WITNESS' };
}
/** Shared inner check: every edge must be a member of the recomputed governed
 *  edge set; the path must chain and close; ≥ 2 distinct profiles. Returns a
 *  reason string or null if valid. */
function verifyCycleWitnessInner(record: CycleWitnessRecord, game: NormalFormGame, truthEdges: PressureEdge[]): string | null {
  if (!isObjectShape(record)) return 'witness is not an object';
  if (!Array.isArray(record.path) || !Array.isArray(record.edges)) return 'path/edges missing or not lists';
  if (record.path.length < 3) return 'path too short — a cycle needs at least 2 distinct profiles';
  if (record.path[0] !== record.path[record.path.length - 1]) return 'path is not closed (first ≠ last)';
  if (record.edges.length !== record.path.length - 1) return 'edges do not match path length';
  const truthSet = new Set(truthEdges.map(e => stableStringify(e)));   // keyed by the SAME stable serializer as the membership probe below (two-sided, QA-GT-006)
  for (let i = 0; i < record.edges.length; i++) {
    const e = record.edges[i];
    if (!isObjectShape(e)) return `edge ${i} malformed`;
    if (e.sourceKey !== record.path[i] || e.targetKey !== record.path[i + 1]) return `edge ${i} does not chain the path`;
    if (!truthSet.has(stableStringify(e))) return `edge ${i} (${e.sourceKey}→${e.targetKey}) is not a member of the recomputed governed deviation-edge set`;
  }
  const distinct = new Set(record.path.slice(0, -1)).size;
  if (distinct < 2) return 'fewer than 2 distinct profiles';
  if (record.distinctProfiles !== distinct) return 'distinctProfiles disagrees with recomputation';
  if (record.provenance !== EDGE_PROVENANCE_LITERAL) return 'provenance tampered';
  if (record.headlineStatus !== HEADLINE_LITERAL) return 'headlineStatus tampered';
  if (!sameStringArray(WALL_CAVEATS_LITERAL, record.caveats)) return 'caveats tampered';
  return null;
}

// ═══════════════════════════════════════════════════════════════════════════════
// THE G4 POSE SURFACE
// ═══════════════════════════════════════════════════════════════════════════════

export type G4Outcome =
  | { status: 'SOLVED-valid-no-pure-wall'; record: NoPureWallRecord; note: string }
  | { status: 'SOLVED-valid-best-response-cycle-witness'; record: CycleWitnessRecord; note: string }
  | { status: 'SOLVED-valid-pure-profile-pressure-graph'; record: PressureGraphRecord; note: string }
  | { status: 'REJECTED-invalid-no-pure-wall'; witness: string }
  | { status: 'REJECTED-incomplete-profile-enumeration'; witness: string }
  | { status: 'REJECTED-false-no-pure-wall'; witness: string }
  | { status: 'REJECTED-invalid-cycle-witness'; witness: string }
  | { status: 'REJECTED-named-game-routing'; rejected: string }
  | { status: 'REJECTED-oracle-leak'; rejected: string }
  | { status: 'REJECTED-malformed-game'; reason: string }
  | { status: 'REJECTED-malformed-candidate'; reason: string }
  | { status: 'REJECTED-live-artifact-certificate'; reason: string }
  | { status: 'REJECTED-wall-classifier-integrity-failure'; reason: string }
  | { status: 'REJECTED-g3b-integrity-failure'; reason: string }
  | { status: 'BLOCKED-mixed-strategy-required-G5'; rejected: string }
  | { status: 'BLOCKED-probability-before-G5'; rejected: string }
  | { status: 'BLOCKED-expected-payoff-before-G5'; rejected: string }
  | { status: 'BLOCKED-unsupported-game-shape'; reason: string }
  | { status: 'UNKNOWN-verifier'; where: string };

// kinds that ASK TO RESOLVE the no-pure situation — the answer is the G5 wall,
// never a solution (mixed objects do not exist yet)
const SOLVE_KINDS = ['solve-no-pure-game', 'find-equilibrium', 'find-nash', 'solve-game', 'find-fixed-point', 'resolve-cycle', 'solve-cycling-game', 'find-mixed-equilibrium'];
const PROBABILITY_KINDS = ['mixed-strategy', 'construct-distribution', 'find-probability'];
const EXPECTED_PAYOFF_KINDS = ['expected-payoff', 'compute-expected-payoff'];
const G4_POSE_KINDS = ['find-no-pure-wall', 'find-pure-pressure-graph', 'verify-no-pure-wall', 'verify-cycle-witness'];

function handleG4PoseInner(
  pose: unknown, g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord,
  wallClassifier: WallClassifierRecord,
): G4Outcome {
  const gate = scanForbiddenFields(pose);
  if (!gate.ok) {
    if (gate.family === 'oracle') return { status: 'REJECTED-oracle-leak', rejected: gate.rejected };
    if (gate.family === 'named-game') return { status: 'REJECTED-named-game-routing', rejected: gate.rejected };
    return { status: 'BLOCKED-probability-before-G5', rejected: gate.rejected };
  }
  if (!isObjectShape(pose)) return { status: 'REJECTED-malformed-game', reason: 'pose must be an object' };
  const p = pose as Record<string, unknown>;
  const kind = typeof p.kind === 'string' ? p.kind : '(missing)';
  if (SOLVE_KINDS.includes(kind)) return { status: 'BLOCKED-mixed-strategy-required-G5', rejected: `pose kind '${kind}' asks to RESOLVE the no-pure pressure — mixed-strategy objects do not exist before the G5 unlock; the wall is the exhibit` };
  if (PROBABILITY_KINDS.includes(kind)) return { status: 'BLOCKED-probability-before-G5', rejected: `pose kind '${kind}'` };
  if (EXPECTED_PAYOFF_KINDS.includes(kind)) return { status: 'BLOCKED-expected-payoff-before-G5', rejected: `pose kind '${kind}'` };
  if (!G4_POSE_KINDS.includes(kind)) return { status: 'BLOCKED-unsupported-game-shape', reason: `unknown G4 pose kind '${kind}' (fail-closed)` };

  // integrity gate on the discovered wall classifier (house doctrine)
  const wi = verifyWallClassifierIntegrity(wallClassifier);
  if (!wi.ok) return { status: 'REJECTED-wall-classifier-integrity-failure', reason: wi.reason };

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

  if (kind === 'verify-no-pure-wall') {
    // photograph ONCE; judge the photograph; certify the SAME photograph — the
    // certificate is exactly what was judged (no read window between judge and
    // certify for a flickering caller object to slip through)
    let snap: NoPureWallRecord;
    try { snap = JSON.parse(JSON.stringify(p.wallRecord)) as NoPureWallRecord; }
    catch { return { status: 'REJECTED-malformed-candidate', reason: 'wall record is not photographable (cyclic/malformed) — fail closed' }; }
    const j = verifyNoPureWallCandidate(snap, game, g2Pattern, g3bClassifier);
    if (j.verdict === 'VALID-NO-PURE-WALL') {
      const cert = certifyArtifact(snap);
      if (cert === null || (cert as unknown) === p.wallRecord) return { status: 'REJECTED-live-artifact-certificate', reason: 'could not produce a sanitized certificate artifact from the verified record — a live caller object is never returned as certified evidence' };
      return { status: 'SOLVED-valid-no-pure-wall', record: cert, note: 'verified caller-supplied wall record — the returned record is a sanitized frozen certificate, not the caller object' };
    }
    if (j.verdict === 'REJECTED-false-no-pure-wall') return { status: 'REJECTED-false-no-pure-wall', witness: j.reason };
    if (j.verdict === 'REJECTED-incomplete-profile-enumeration') return { status: 'REJECTED-incomplete-profile-enumeration', witness: j.reason };
    return { status: 'REJECTED-invalid-no-pure-wall', witness: j.reason };
  }
  if (kind === 'verify-cycle-witness') {
    let snap: CycleWitnessRecord;
    try { snap = JSON.parse(JSON.stringify(p.cycleRecord)) as CycleWitnessRecord; }
    catch { return { status: 'REJECTED-malformed-candidate', reason: 'cycle witness is not photographable (cyclic/malformed) — fail closed' }; }
    const j = verifyCycleWitnessCandidate(snap, game, g2Pattern, g3bClassifier);
    if (j.verdict === 'VALID-CYCLE-WITNESS') {
      const cert = certifyArtifact(snap);
      if (cert === null || (cert as unknown) === p.cycleRecord) return { status: 'REJECTED-live-artifact-certificate', reason: 'could not produce a sanitized certificate artifact from the verified record' };
      return { status: 'SOLVED-valid-best-response-cycle-witness', record: cert, note: 'verified caller-supplied cycle witness — the returned record is a sanitized frozen certificate' };
    }
    return { status: 'REJECTED-invalid-cycle-witness', witness: j.reason };
  }

  // find paths need governed evidence
  const view = g3bViewOf(game, g2Pattern, g3bClassifier);
  if (view.kind === 'error') {
    if (view.status === 'REJECTED-g2-pattern-integrity-failure' || view.status === 'REJECTED-classifier-integrity-failure') return { status: 'REJECTED-g3b-integrity-failure', reason: view.status };
    return { status: 'UNKNOWN-verifier', where: `governed G3B evidence unavailable (${view.status})` };
  }

  if (kind === 'find-pure-pressure-graph') {
    const record = buildGraphRecord(game, view.record);
    // internal consistency, judge-enforced: sinks must be EXACTLY the governed accepted set
    const acceptedKeys = [...view.record.acceptedProfiles.map(profileKey)].sort();
    const sinkKeys = [...record.sinks].sort();
    if (JSON.stringify(acceptedKeys) !== JSON.stringify(sinkKeys)) return { status: 'UNKNOWN-verifier', where: 'pressure-graph sinks diverge from the governed accepted set — fail loud' };
    if (record.cycleWitness !== null) {
      const cw = verifyCycleWitnessInner(record.cycleWitness, game, record.edges);
      if (cw !== null) return { status: 'UNKNOWN-verifier', where: `pressure-graph self-judge failed on cycle witness (${cw})` };
    }
    const cert = certifyArtifact(record);
    if (cert === null) return { status: 'REJECTED-live-artifact-certificate', reason: 'could not produce a sanitized certificate artifact' };
    const note = record.cycleWitness !== null
      ? `pressure graph with a best-response cycle over ${record.cycleWitness.distinctProfiles} pure profiles — pure-profile pressure does not converge everywhere`
      : `pressure graph converges: ${record.sinks.length} sink(s) (the governed mutual-best-response profile(s)); no deviation cycle found`;
    return { status: 'SOLVED-valid-pure-profile-pressure-graph', record: cert, note };
  }

  // find-no-pure-wall
  const res = applyWallClassifier(wallClassifier.classifier, game, view);
  if ('blocked' in res) return { status: 'BLOCKED-mixed-strategy-required-G5', rejected: res.blocked };
  if (!res.claim) {
    return { status: 'REJECTED-false-no-pure-wall', witness: `game HAS pure mutual-best-response profile(s) under governed evidence: ${view.kind === 'has-pure' ? view.record.acceptedProfiles.map(profileKey).join(' ') : '(none)'} — no wall to certify` };
  }
  if (view.kind !== 'wall') return { status: 'UNKNOWN-verifier', where: 'wall classifier claimed a wall the governed evidence does not show — classifier/evidence divergence, fail loud' };
  const record = buildWallRecord(game, view);
  if (record === null) return { status: 'UNKNOWN-verifier', where: 'wall record construction failed' };
  const j = verifyNoPureWallCandidate(record, game, g2Pattern, g3bClassifier);   // SELF-JUDGE
  if (j.verdict !== 'VALID-NO-PURE-WALL') return { status: 'UNKNOWN-verifier', where: `wall self-judge failed (${j.verdict})` };
  const cert = certifyArtifact(record);
  if (cert === null) return { status: 'REJECTED-live-artifact-certificate', reason: 'could not produce a sanitized certificate artifact' };
  const note = cert.cycleWitness !== null
    ? `no pure mutual-best-response profile exists (governed G3B, all ${cert.allProfiles.length} profiles evidenced); best-response pressure CYCLES (witness over ${cert.cycleWitness.distinctProfiles} profiles); ${G5_REQUIRED_LITERAL}`
    : `no pure mutual-best-response profile exists (governed G3B, all ${cert.allProfiles.length} profiles evidenced); ${G5_REQUIRED_LITERAL}`;
  return { status: 'SOLVED-valid-no-pure-wall', record: cert, note };
}

// ── §C6-E2 passive wall ledger: OBSERVE-ONLY export wrap (zero solve effect) ──
// The inner handler is byte-identical; the wrap inspects the surfaced outcome,
// records typed walls (BLOCKED-/REFUSED-/REJECTED-), and returns THE SAME
// outcome reference (certificate identity/brands preserved). NO RESPONDERS:
// nothing reads the ledger to change a decision.
export const handleG4Pose = observeWallsSync('gametheory', 'G4', handleG4PoseInner);
