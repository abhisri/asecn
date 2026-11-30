// gametheory/g3cParetoTension.ts — G3C: PARETO DOMINANCE + PARETO FRONTIER +
// PARETO/STABILITY TENSION over pure profiles. CAPTURE-MODE (2026-07-04, Fable 5,
// Monday G3C directive; G4 cycling / mixed / probability deliberately excluded).
//
// THE CLASSIC TENSION this rung exhibits, as evidence records: a profile S is
// STABLE (a pure mutual-best-response profile under governed G3B evidence), a
// profile P PARETO-DOMINATES S (every player weakly better, someone strictly
// better), yet P is NOT stable (some player has a profitable unilateral
// deviation — evidenced by that player's action NOT being in its governed G2
// ResponseCollection at P). "Better for everyone" ≠ "chosen." Stable ≠ Pareto-
// best. Pure-profile analysis only — NOT mixed strategy, NOT expected payoff,
// NOT social-welfare optimization, NOT "Pareto optimum = solution."
//
// THE CONSUMPTION RULE (directive-binding): STABILITY comes ONLY from governed
// G3B — handleG3BPose and the judged PureProfileSetRecord it returns (which
// itself embeds governed G2 evidence). G3C NEVER reimplements mutual-best-
// response classification, never reads G2 selector internals or BR_GRAMMAR.
// PARETO comparison, by contrast, MAY read pure-profile payoffs directly —
// Pareto dominance is the NEW object of discovery at this rung (directive §).
//
// ALL FIVE CONTRACT CLASSES FROM DAY ONE (Monday: "the rake has already won
// tenure" — do not make Codex teach us the same lesson again): (1) game-binding
// — exported verifiers take a REQUIRED expectedGame and bind the record's game
// to it; (2) partition/set-exactness — dominated + undominated partition the
// profile set exactly, order-insensitive; (3) evidence-shape identity — records
// carry exact per-field shapes, verified; (4) string-exactness — shared literals
// / derived-exact, never pattern-matched; (5) getter-trap totality — shape
// guards on every external dereference + exported verifiers are total functions
// (outer try/catch → typed rejection, never throw). Discovered rule records are
// birth-branded + snapshotted (the house doctrine).

import { NormalFormGame, Profile, PlayerIndex, ActionIndex, PayoffVector, profileKey } from './types';
import { observeWallsSync } from '../../core/audit/wallLedger';
import { scanForbiddenFields } from './antiSmuggling';
import { validateFiniteGame } from './validate';
import { enumerateProfiles, lookupPayoff } from './enumerate';

// ── SUBSTRATE VALIDITY (Codex G3C round 1 — the SEVENTH contract class) ───────
// A BOUND malformed game is still malformed. The exported verifiers used to
// check game binding by structural equality only (canonicalGame ===), so a
// fabricated record over a NaN-payoff game verified VALID when the caller supplied
// the SAME malformed game as expectedGame — JSON.stringify coerces NaN→null, so
// the malformed pair binds, and NaN comparisons read as ordinary non-dominance.
// The pose surface was never affected (validateFiniteGame gates it); the hole
// was the direct exported surface. CLASS CLOSE: every exported G3C judgment
// surface now (1) PHOTOGRAPHS the game (JSON round-trip — one read per field;
// getters/toJSON collapse to plain data, NaN/Infinity coerce to null and then
// DIE at substrate validation), (2) VALIDATES the photograph through the G0
// substrate validator, and (3) judges/binds over the validated photograph only —
// never the caller's live object. Malformed context → typed rejection; an
// impersonating game object (toJSON fabricating another game's serialization)
// collapses to the fabricated photograph and is judged on that photograph's truth.
const validateAndNormalizeGame = (input: unknown): NormalFormGame | null => {
  try {
    const snap = JSON.parse(JSON.stringify(input)) as unknown;   // the photograph
    const v = validateFiniteGame(snap);
    return v.ok ? v.game : null;
  } catch { return null; }                                        // cycles / malformed getters / non-serializable → fail closed
};
import { PureProfileSetRecord, handleG3BPose, ProfileClassifierRecord } from './g3bPureProfiles';
import { BestResponsePatternRecord } from './g2BestResponseDiscovery';
import { photographRecord, certifyHardenedArtifact, stableStringify } from './certificates';
import { CostCounterSink } from '../../core/audit/costCounterSink';
import { ambientCostSink, runWithOptionalSink } from '../../core/audit/ambientCostSink';

// ── shared literals + derivations (string-exactness class, day one) ───────────
const HEADLINE_LITERAL = 'NO_HEADLINE · NO_UNQUARANTINE' as const;
const G4G5_STATUS_LITERAL = 'G4 (no-pure/cycling analysis) and G5 (mixed strategies) are NOT implemented — typed walls only';
const TENSION_CAVEATS_LITERAL = [
  'pure-profile analysis only — Pareto dominance and mutual-best-response stability; no mixed strategy, no expected payoff, no social-welfare-as-solution',
  'stable ≠ Pareto-best, and Pareto-better ≠ chosen; the tension is the exhibit, not a defect to resolve',
] as const;
const PARETO_CAVEATS_LITERAL = [
  'Pareto dominance over pure profiles: all players weakly improve AND at least one strictly improves',
  'not social welfare (sum), not one-player improvement, not a solution concept',
] as const;
const sameStringArray = (a: readonly string[], b: unknown): boolean =>
  Array.isArray(b) && b.length === a.length && a.every((s, i) => b[i] === s);

// ── shape guards (getter-trap totality class, day one) ────────────────────────
const isObjectShape = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object';
const isProfileShape = (p: unknown): p is Profile =>
  !!p && typeof p === 'object' && Number.isInteger((p as Profile).a0) && Number.isInteger((p as Profile).a1);
const canonicalGame = (g: NormalFormGame): string => stableStringify(g);   // order-insensitive: same game ≠ same key order (QA-GT-006)

const payVec = (game: NormalFormGame, p: Profile): PayoffVector | null => lookupPayoff(game, p);
const payOf = (v: PayoffVector, player: PlayerIndex): number => (player === 0 ? v.p0 : v.p1);

// ═══════════════════════════════════════════════════════════════════════════════
// PART A — PARETO DOMINANCE (the new object of discovery)
// ═══════════════════════════════════════════════════════════════════════════════

/** SEMANTIC JUDGE: does B Pareto-dominate A? Every player weakly ≥, at least one
 *  strictly >. Checks, never selects. SUBSTRATE-VALIDATED (Codex G3C round 1
 *  §10): a NaN/decimal/ragged game is MALFORMED, not "ordinary non-dominance" —
 *  fail closed before any payoff read when callers bypass handleG3CPose. */
export function verifyParetoDominance(game: NormalFormGame, a: Profile, b: Profile):
  { verdict: 'PARETO-DOMINATES' | 'NOT-PARETO-DOMINATES'; perPlayer: Array<{ player: PlayerIndex; payA: number; payB: number; cmp: 'improved' | 'worsened' | 'equal' }>; allWeaklyImproved: boolean; atLeastOneStrict: boolean }
  | { verdict: 'REJECTED-malformed-candidate'; reason: string } {
  ambientCostSink()?.judgeCall();   // §1.4 observation: one Pareto-judge invocation (no engine effect)
  const normalized = validateAndNormalizeGame(game);
  if (normalized === null) return { verdict: 'REJECTED-malformed-candidate', reason: 'game fails G0 substrate validation — Pareto dominance is not judged over malformed games (fail closed)' };
  const va = payVec(normalized, a), vb = payVec(normalized, b);
  if (va === null || vb === null) return { verdict: 'REJECTED-malformed-candidate', reason: 'profile out of range' };
  const perPlayer = ([0, 1] as PlayerIndex[]).map(player => {
    const payA = payOf(va, player), payB = payOf(vb, player);
    return { player, payA, payB, cmp: (payB > payA ? 'improved' : payB < payA ? 'worsened' : 'equal') as 'improved' | 'worsened' | 'equal' };
  });
  const allWeaklyImproved = perPlayer.every(x => x.payB >= x.payA);
  const atLeastOneStrict = perPlayer.some(x => x.payB > x.payA);
  return { verdict: allWeaklyImproved && atLeastOneStrict ? 'PARETO-DOMINATES' : 'NOT-PARETO-DOMINATES', perPlayer, allWeaklyImproved, atLeastOneStrict };
}

// ── the Pareto-rule grammar (contains the wrong folds on purpose) ─────────────
export type ParetoRuleName =
  | 'weak-all-and-strict-exists'   // THE EXPECTED SURVIVOR
  | 'strict-all'                   // ∀> — dies when one player is equal and another improves
  | 'exists-improvement'           // ∃> — too weak, ignores worsening
  | 'sum-welfare'                  // total payoff up — social-welfare fake
  | 'row-only'                     // only player 0 improves
  | 'column-only'                  // only player 1 improves
  | 'equality-only'                // all equal
  | 'reversed'                     // A dominates B (backwards)
  | 'max-row'                      // player-0 payoff maximal
  | 'max-column';                  // player-1 payoff maximal
export interface ParetoRule { name: ParetoRuleName; }
export const PARETO_RULE_GRAMMAR: ParetoRule[] = ([
  'weak-all-and-strict-exists', 'strict-all', 'exists-improvement', 'sum-welfare', 'row-only',
  'column-only', 'equality-only', 'reversed', 'max-row', 'max-column',
] as ParetoRuleName[]).map(name => ({ name }));
PARETO_RULE_GRAMMAR.forEach(r => Object.freeze(r));
Object.freeze(PARETO_RULE_GRAMMAR);

/** Apply a candidate Pareto rule: does it CLAIM that B dominates A? Generator
 *  side — proposes; the semantic judge accepts. */
export function applyParetoRule(rule: ParetoRule, game: NormalFormGame, a: Profile, b: Profile): boolean {
  ambientCostSink()?.enumerationStep();   // §1.4 observation: one candidate-rule application (no engine effect)
  const va = payVec(game, a)!, vb = payVec(game, b)!;
  const a0 = va.p0, a1 = va.p1, b0 = vb.p0, b1 = vb.p1;
  switch (rule.name) {
    case 'weak-all-and-strict-exists': return b0 >= a0 && b1 >= a1 && (b0 > a0 || b1 > a1);
    case 'strict-all': return b0 > a0 && b1 > a1;
    case 'exists-improvement': return b0 > a0 || b1 > a1;
    case 'sum-welfare': return (b0 + b1) > (a0 + a1);
    case 'row-only': return b0 > a0;
    case 'column-only': return b1 > a1;
    case 'equality-only': return b0 === a0 && b1 === a1;
    case 'reversed': return a0 >= b0 && a1 >= b1 && (a0 > b0 || a1 > b1);
    case 'max-row': return b0 >= a0;
    case 'max-column': return b1 >= a1;
  }
}

export interface ParetoRuleRecord {
  rule: ParetoRule; candidatesTried: number; survivors: number;
  deaths: Array<{ rule: string; cause: string }>; trainingGames: number;
  status: 'DISCOVERED_PARETO_RULE_CANDIDATE'; caveats: string[];
}
const PARETO_BRAND = new WeakSet<object>();
const PARETO_SNAP = new WeakMap<object, string>();
const canonicalParetoSerialization = (r: ParetoRuleRecord): string => JSON.stringify({
  rule: r.rule, candidatesTried: r.candidatesTried, survivors: r.survivors, deaths: r.deaths, trainingGames: r.trainingGames, status: r.status, caveats: r.caveats,
});
export function verifyParetoRuleIntegrity(r: unknown): { ok: true } | { ok: false; reason: string } {
  if (!isObjectShape(r) || !PARETO_BRAND.has(r)) return { ok: false, reason: 'Pareto-rule record not birth-branded (fabricated/copied)' };
  const s = PARETO_SNAP.get(r); if (s === undefined) return { ok: false, reason: 'no birth snapshot (fail closed)' };
  if (canonicalParetoSerialization(r as unknown as ParetoRuleRecord) !== s) return { ok: false, reason: 'Pareto-rule record MUTATED after birth' };
  return { ok: true };
}

/** DISCOVERY: every rule classifies every ordered profile pair of every training
 *  game; the semantic judge is the sole accept authority (one false accept =
 *  UNSOUND, one missed judged dominance = INCOMPLETE). Survivor branded at birth. */
export function discoverParetoRule(trainingGames: NormalFormGame[], sink?: CostCounterSink):
  ParetoRuleRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: string[] } {
  // §1.4 cost observation (design §2): optional trailing sink bound ambiently
  // for this call; omitted → byte-identical behavior. Logic untouched below.
  return runWithOptionalSink(sink, () => discoverParetoRuleInner(trainingGames));
}

function discoverParetoRuleInner(trainingGames: NormalFormGame[]):
  ParetoRuleRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: string[] } {
  const deaths: Array<{ rule: string; cause: string }> = [];
  const survivors: ParetoRule[] = [];
  for (const rule of PARETO_RULE_GRAMMAR) {
    let dead = false;
    for (let gi = 0; gi < trainingGames.length && !dead; gi++) {
      const game = trainingGames[gi];
      const profiles = enumerateProfiles(game);
      for (const a of profiles) { for (const b of profiles) {
        if (profileKey(a) === profileKey(b)) continue;
        const claimed = applyParetoRule(rule, game, a, b);
        const truth = verifyParetoDominance(game, a, b);
        if ('perPlayer' in truth === false) { dead = true; deaths.push({ rule: rule.name, cause: 'malformed training pair' }); break; }
        const truthDom = (truth as { verdict: string }).verdict === 'PARETO-DOMINATES';
        if (claimed && !truthDom) { deaths.push({ rule: rule.name, cause: `UNSOUND: claimed ${profileKey(b)}≻${profileKey(a)} on training game ${gi}, not a Pareto domination` }); dead = true; break; }
        if (!claimed && truthDom) { deaths.push({ rule: rule.name, cause: `INCOMPLETE: missed judged Pareto domination ${profileKey(b)}≻${profileKey(a)} on training game ${gi}` }); dead = true; break; }
      } if (dead) break; }
    }
    if (!dead) survivors.push(rule);
  }
  if (survivors.length !== 1) return { status: 'NO-UNIQUE-SURVIVOR', survivors: survivors.map(s => s.name) };
  const record: ParetoRuleRecord = {
    rule: { ...survivors[0] }, candidatesTried: PARETO_RULE_GRAMMAR.length, survivors: 1, deaths, trainingGames: trainingGames.length,
    status: 'DISCOVERED_PARETO_RULE_CANDIDATE', caveats: [...PARETO_CAVEATS_LITERAL],
  };
  PARETO_BRAND.add(record); PARETO_SNAP.set(record, canonicalParetoSerialization(record));
  return record;
}

// ── Pareto frontier record + verifier (game-bound, exact partition) ───────────
export interface ParetoComparison { a: string; b: string; bDominatesA: boolean; }
export interface ParetoFrontierRecord {
  originalGame: NormalFormGame;
  allProfiles: Profile[];
  comparisons: ParetoComparison[];              // every ordered pair (a,b), a≠b
  dominatedProfiles: Profile[];
  undominatedProfiles: Profile[];               // the Pareto frontier
  completenessProof: string;
  provenance: 'discovered' | 'reused';
  caveats: string[];
  headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE';
}
const frontierCompletenessProof = (n: number): string =>
  `all ${n} pure profiles enumerated; every ordered pair judged by the semantic Pareto judge; a profile is undominated iff no other profile Pareto-dominates it; dominated ∪ undominated is an exact partition`;

export type ParetoFrontierJudgment =
  | { verdict: 'VALID-PARETO-FRONTIER' }
  | { verdict: 'REJECTED-stale-pareto-evidence'; reason: string }
  | { verdict: 'REJECTED-incomplete-pareto-frontier'; reason: string }
  | { verdict: 'REJECTED-extra-pareto-profile'; reason: string }
  | { verdict: 'REJECTED-duplicate-profile'; reason: string };

export function verifyParetoFrontierCandidate(record: ParetoFrontierRecord, expectedGame: NormalFormGame): ParetoFrontierJudgment {
  ambientCostSink()?.judgeCall();   // §1.4 observation: one frontier-judge invocation (no engine effect)
  try { return judgeParetoFrontier(record, expectedGame); }
  catch (e) { return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: `malformed frontier record — fail closed (${e instanceof Error ? e.message : 'non-error throw'})` }; }
}
function judgeParetoFrontier(record: ParetoFrontierRecord, expectedGame: NormalFormGame): ParetoFrontierJudgment {
  if (!isObjectShape(record)) return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: 'record is not an object — fail closed' };
  // SUBSTRATE FIRST (Codex G3C round 1): validate BOTH games before binding —
  // a matched malformed record/context pair must die typed, never bind.
  const expected = validateAndNormalizeGame(expectedGame);
  if (expected === null) return { verdict: 'REJECTED-stale-pareto-evidence', reason: 'expectedGame fails G0 substrate validation — a Pareto frontier cannot be certified over a malformed game (fail closed)' };
  const claimed = validateAndNormalizeGame(record.originalGame);
  if (claimed === null) return { verdict: 'REJECTED-stale-pareto-evidence', reason: 'record.originalGame fails G0 substrate validation (fail closed)' };
  if (canonicalGame(claimed) !== canonicalGame(expected)) return { verdict: 'REJECTED-stale-pareto-evidence', reason: 'frontier record.originalGame differs from the game it is claimed for' };
  const game = claimed;   // judge over the validated PHOTOGRAPH, never the caller's live object
  const truth = enumerateProfiles(game);
  const truthKeys = truth.map(profileKey);
  if (!Array.isArray(record.allProfiles) || record.allProfiles.length !== truth.length) return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: 'allProfiles is not the exact enumeration' };
  const seen = new Set<string>();
  for (const p of record.allProfiles) {
    if (!isProfileShape(p)) return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: 'malformed profile in allProfiles — fail closed' };
    const k = profileKey(p);
    if (seen.has(k)) return { verdict: 'REJECTED-duplicate-profile', reason: `duplicate profile ${k}` };
    seen.add(k);
    if (!truthKeys.includes(k)) return { verdict: 'REJECTED-stale-pareto-evidence', reason: `profile ${k} is not of this game` };
  }
  // recompute the truth: dominated iff some other profile Pareto-dominates it
  const dominatedTruth = new Set<string>();
  for (const a of truth) {
    for (const b of truth) {
      if (profileKey(a) === profileKey(b)) continue;
      const j = verifyParetoDominance(game, a, b);
      if ('verdict' in j && j.verdict === 'PARETO-DOMINATES') { dominatedTruth.add(profileKey(a)); break; }
    }
  }
  const undominatedTruth = truthKeys.filter(k => !dominatedTruth.has(k));
  // check the claimed sets exactly (order-insensitive), each a clean sub-partition
  if (!Array.isArray(record.dominatedProfiles) || !Array.isArray(record.undominatedProfiles)) return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: 'dominated/undominated missing or not lists' };
  const domKeys = new Set<string>(); for (const p of record.dominatedProfiles) { if (!isProfileShape(p)) return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: 'malformed dominated entry' }; const k = profileKey(p); if (domKeys.has(k)) return { verdict: 'REJECTED-duplicate-profile', reason: `duplicate dominated ${k}` }; domKeys.add(k); }
  const undKeys = new Set<string>(); for (const p of record.undominatedProfiles) { if (!isProfileShape(p)) return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: 'malformed undominated entry' }; const k = profileKey(p); if (undKeys.has(k)) return { verdict: 'REJECTED-duplicate-profile', reason: `duplicate undominated ${k}` }; if (domKeys.has(k)) return { verdict: 'REJECTED-extra-pareto-profile', reason: `${k} in BOTH dominated and undominated` }; undKeys.add(k); }
  if (domKeys.size + undKeys.size !== truth.length) return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: `dominated (${domKeys.size}) + undominated (${undKeys.size}) must partition all ${truth.length} profiles` };
  for (const k of dominatedTruth) if (!domKeys.has(k)) return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: `dominated profile ${k} omitted` };
  for (const k of domKeys) if (!dominatedTruth.has(k)) return { verdict: 'REJECTED-extra-pareto-profile', reason: `${k} claimed dominated but is undominated` };
  for (const k of undominatedTruth) if (!undKeys.has(k)) return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: `undominated (frontier) profile ${k} omitted` };
  for (const k of undKeys) if (!undominatedTruth.includes(k)) return { verdict: 'REJECTED-extra-pareto-profile', reason: `${k} claimed undominated but is dominated` };
  // EVIDENCE-FIELD CONTRACT (self-red-team, Codex round-3 class applied pre-emptively):
  // comparisons is a REQUIRED evidence field (directive) — recompute the exact
  // ordered-pair list and require the record to match it exactly (order, pairs,
  // verdicts). A descriptive field that isn't verified is a field that can lie.
  const truthComparisons: string[] = [];
  for (const a of truth) for (const b of truth) {
    if (profileKey(a) === profileKey(b)) continue;
    const d = verifyParetoDominance(game, a, b);
    truthComparisons.push(`${profileKey(a)}|${profileKey(b)}|${'verdict' in d && d.verdict === 'PARETO-DOMINATES'}`);
  }
  if (!Array.isArray(record.comparisons) || record.comparisons.length !== truthComparisons.length) return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: `comparisons list has ${record.comparisons?.length ?? 0} entries; expected ${truthComparisons.length} ordered pairs` };
  for (let i = 0; i < truthComparisons.length; i++) {
    const c = record.comparisons[i];
    if (!isObjectShape(c) || `${c.a}|${c.b}|${c.bDominatesA}` !== truthComparisons[i]) return { verdict: 'REJECTED-extra-pareto-profile', reason: `comparisons[${i}] tampered — expected ${truthComparisons[i]}` };
  }
  if (record.completenessProof !== frontierCompletenessProof(truth.length)) return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: 'completenessProof is not the exact producer derivation' };
  if (record.provenance !== 'reused') return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: 'frontier provenance tampered — the producer emits reused' };
  if (record.headlineStatus !== HEADLINE_LITERAL) return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: 'headlineStatus tampered' };
  if (!sameStringArray(PARETO_CAVEATS_LITERAL, record.caveats)) return { verdict: 'REJECTED-incomplete-pareto-frontier', reason: 'caveats tampered' };
  return { verdict: 'VALID-PARETO-FRONTIER' };
}

const buildFrontier = (game: NormalFormGame): ParetoFrontierRecord => {
  const profiles = enumerateProfiles(game);
  const comparisons: ParetoComparison[] = [];
  const dominated = new Set<string>();
  for (const a of profiles) for (const b of profiles) {
    if (profileKey(a) === profileKey(b)) continue;
    const dom = verifyParetoDominance(game, a, b);
    const bDom = 'verdict' in dom && dom.verdict === 'PARETO-DOMINATES';
    comparisons.push({ a: profileKey(a), b: profileKey(b), bDominatesA: bDom });
    if (bDom) dominated.add(profileKey(a));
  }
  return {
    originalGame: game, allProfiles: profiles,
    comparisons,
    dominatedProfiles: profiles.filter(p => dominated.has(profileKey(p))),
    undominatedProfiles: profiles.filter(p => !dominated.has(profileKey(p))),
    completenessProof: frontierCompletenessProof(profiles.length),
    provenance: 'reused', caveats: [...PARETO_CAVEATS_LITERAL], headlineStatus: HEADLINE_LITERAL,
  };
};

// ═══════════════════════════════════════════════════════════════════════════════
// PART B — STABILITY (governed G3B consumption)
// ═══════════════════════════════════════════════════════════════════════════════

type StabilityView =
  | { kind: 'stability'; stableKeys: Set<string>; unstableKeys: Set<string>; record: PureProfileSetRecord }
  | { kind: 'no-pure'; record: PureProfileSetRecord }
  | { kind: 'error'; status: string };

/** THE ONLY stability doorway: governed G3B. Never reimplements mutual-BR. */
function stabilityFromG3B(game: NormalFormGame, g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord): StabilityView {
  const out = handleG3BPose({ kind: 'find-pure-mutual-best-response-profiles', game }, g2Pattern, g3bClassifier);
  if (out.status === 'BLOCKED-no-pure-equilibrium-G4') return { kind: 'no-pure', record: out.record };
  if (out.status === 'SOLVED-valid-singleton-pure-mutual-best-response-set' || out.status === 'SOLVED-valid-multiple-pure-mutual-best-response-set') {
    return {
      kind: 'stability',
      stableKeys: new Set(out.record.acceptedProfiles.map(profileKey)),
      unstableKeys: new Set(out.record.rejectedProfiles.map(r => profileKey(r.profile))),
      record: out.record,
    };
  }
  return { kind: 'error', status: out.status };   // integrity failure etc. — propagate
}

/** Per-player instability evidence for an unstable profile, read from the
 *  governed G3B record (the player(s) whose action ∉ their G2 ResponseCollection). */
function instabilityWitness(record: PureProfileSetRecord, pKey: string): Array<{ player: PlayerIndex; selectedAction: ActionIndex; responseSet: readonly ActionIndex[] }> {
  const ev = record.evaluations.find(e => profileKey(e.profile) === pKey);
  if (!ev) return [];
  return ev.playerEvaluations.filter(pe => !pe.isMember).map(pe => ({ player: pe.player, selectedAction: pe.selectedAction, responseSet: pe.responseCollection.actions }));
}

// ═══════════════════════════════════════════════════════════════════════════════
// PART C — PARETO/STABILITY TENSION
// ═══════════════════════════════════════════════════════════════════════════════

export interface TensionRecord {
  originalGame: NormalFormGame;
  stableProfile: Profile;                       // S — stable
  paretoSuperiorProfile: Profile;               // P — Pareto-dominates S, unstable
  sStableEvidence: string;                      // "S ∈ governed G3B accepted set"
  pUnstableEvidence: string;                    // "P ∈ governed G3B rejected set"
  pInstabilityWitness: Array<{ player: PlayerIndex; selectedAction: ActionIndex; responseSet: readonly ActionIndex[] }>;
  improvementVector: { p0: number; p1: number };// payoff(P) − payoff(S), per player
  provenance: 'discovered' | 'reused';
  caveats: string[];
  headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE';
}
export interface TensionSetRecord {
  originalGame: NormalFormGame;
  tensions: TensionRecord[];                     // every (S,P) tension pair, complete
  rejectedCandidates: Array<{ s: string; p: string; reason: string }>;
  completenessProof: string;
  provenance: 'discovered' | 'reused';
  caveats: string[];
  headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE';
}
const tensionCompletenessProof = (nStable: number, nProfiles: number): string =>
  `stability read from governed G3B (${nStable} stable profile(s)); every (stable S, other profile P) pair over ${nProfiles} profiles checked for P Pareto-dominates S ∧ P unstable`;
// derived-exact evidence-string literals (Codex round-3 class, pre-empted)
const sStableEvidenceFor = (sKey: string): string => `S=${sKey} ∈ governed G3B accepted (stable) set`;
const pUnstableEvidenceFor = (pKey: string): string => `P=${pKey} ∈ governed G3B rejected (unstable) set`;

// ── the tension-rule grammar (contains the wrong rules on purpose) ────────────
export type TensionRuleName =
  | 'stable-S-dominated-by-unstable-P'   // THE EXPECTED SURVIVOR
  | 'pareto-dominating-ignore-stability' // P dominates S, ignores whether P stable
  | 'stable-S-ignore-pareto'             // S stable, ignores Pareto
  | 'P-also-stable-called-tension'       // S,P both stable — wrongly called tension
  | 'social-welfare-max'                 // welfare max only
  | 'any-unstable-profile'               // any unstable — no S, no Pareto
  | 'any-undominated-profile';           // any frontier profile
export interface TensionRule { name: TensionRuleName; }
export const TENSION_RULE_GRAMMAR: TensionRule[] = ([
  'stable-S-dominated-by-unstable-P', 'pareto-dominating-ignore-stability', 'stable-S-ignore-pareto',
  'P-also-stable-called-tension', 'social-welfare-max', 'any-unstable-profile', 'any-undominated-profile',
] as TensionRuleName[]).map(name => ({ name }));
TENSION_RULE_GRAMMAR.forEach(r => Object.freeze(r));
Object.freeze(TENSION_RULE_GRAMMAR);

/** Does (S,P) satisfy a candidate tension rule? Generator side. Stability comes
 *  from the governed view; Pareto from the semantic judge. */
function applyTensionRule(rule: TensionRule, game: NormalFormGame, s: Profile, p: Profile, view: StabilityView): boolean {
  ambientCostSink()?.enumerationStep();   // §1.4 observation: one candidate-rule application (no engine effect)
  const stable = (k: string) => view.kind === 'stability' && view.stableKeys.has(k);
  const unstable = (k: string) => view.kind === 'stability' && view.unstableKeys.has(k);
  const sK = profileKey(s), pK = profileKey(p);
  const pDomS = (() => { const j = verifyParetoDominance(game, s, p); return 'verdict' in j && j.verdict === 'PARETO-DOMINATES'; })();
  const welfare = (pp: Profile) => { const v = payVec(game, pp)!; return v.p0 + v.p1; };
  switch (rule.name) {
    case 'stable-S-dominated-by-unstable-P': return stable(sK) && pDomS && unstable(pK);
    case 'pareto-dominating-ignore-stability': return pDomS;
    case 'stable-S-ignore-pareto': return stable(sK);
    case 'P-also-stable-called-tension': return stable(sK) && pDomS && stable(pK);
    case 'social-welfare-max': return welfare(p) >= welfare(s) && enumerateProfiles(game).every(o => welfare(p) >= welfare(o));
    case 'any-unstable-profile': return unstable(pK);
    case 'any-undominated-profile': { const j = verifyParetoDominance(game, s, p); return 'verdict' in j; }
  }
}

/** Ground truth: (S,P) is a genuine tension iff S stable, P Pareto-dominates S,
 *  P unstable. */
function isTensionTruth(game: NormalFormGame, s: Profile, p: Profile, view: StabilityView): boolean {
  if (view.kind !== 'stability') return false;
  const sK = profileKey(s), pK = profileKey(p);
  if (!view.stableKeys.has(sK)) return false;
  if (!view.unstableKeys.has(pK)) return false;
  const j = verifyParetoDominance(game, s, p);
  return 'verdict' in j && j.verdict === 'PARETO-DOMINATES';
}

export interface TensionRuleRecord {
  rule: TensionRule; candidatesTried: number; survivors: number;
  deaths: Array<{ rule: string; cause: string }>; trainingGames: number;
  status: 'DISCOVERED_TENSION_RULE_CANDIDATE'; caveats: string[];
}
const TENSION_BRAND = new WeakSet<object>();
const TENSION_SNAP = new WeakMap<object, string>();
const canonicalTensionSerialization = (r: TensionRuleRecord): string => JSON.stringify({
  rule: r.rule, candidatesTried: r.candidatesTried, survivors: r.survivors, deaths: r.deaths, trainingGames: r.trainingGames, status: r.status, caveats: r.caveats,
});
export function verifyTensionRuleIntegrity(r: unknown): { ok: true } | { ok: false; reason: string } {
  if (!isObjectShape(r) || !TENSION_BRAND.has(r)) return { ok: false, reason: 'tension-rule record not birth-branded (fabricated/copied)' };
  const s = TENSION_SNAP.get(r); if (s === undefined) return { ok: false, reason: 'no birth snapshot (fail closed)' };
  if (canonicalTensionSerialization(r as unknown as TensionRuleRecord) !== s) return { ok: false, reason: 'tension-rule record MUTATED after birth' };
  return { ok: true };
}

/** DISCOVERY of the tension rule. Stability from governed G3B; the ground-truth
 *  classifier is the sole accept authority (false accept = UNSOUND, miss =
 *  INCOMPLETE). Training games that are no-pure contribute no tensions (all
 *  candidates must agree there). Survivor branded at birth. */
export function discoverTensionRule(trainingGames: NormalFormGame[], g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord, sink?: CostCounterSink):
  TensionRuleRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: string[] } {
  // §1.4 cost observation (design §2): optional trailing sink bound ambiently
  // for this call; omitted → byte-identical behavior. Logic untouched below.
  return runWithOptionalSink(sink, () => discoverTensionRuleInner(trainingGames, g2Pattern, g3bClassifier));
}

function discoverTensionRuleInner(trainingGames: NormalFormGame[], g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord):
  TensionRuleRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: string[] } {
  const views = trainingGames.map(g => stabilityFromG3B(g, g2Pattern, g3bClassifier));
  if (views.some(v => v.kind === 'error')) return { status: 'NO-UNIQUE-SURVIVOR', survivors: ['(aborted: governed G3B error during discovery)'] };
  const deaths: Array<{ rule: string; cause: string }> = [];
  const survivors: TensionRule[] = [];
  for (const rule of TENSION_RULE_GRAMMAR) {
    let dead = false;
    for (let gi = 0; gi < trainingGames.length && !dead; gi++) {
      const game = trainingGames[gi]; const view = views[gi];
      const profiles = enumerateProfiles(game);
      for (const s of profiles) { for (const p of profiles) {
        if (profileKey(s) === profileKey(p)) continue;
        const claimed = applyTensionRule(rule, game, s, p, view);
        const truth = isTensionTruth(game, s, p, view);
        if (claimed && !truth) { deaths.push({ rule: rule.name, cause: `UNSOUND: claimed tension (${profileKey(s)},${profileKey(p)}) on training game ${gi}, not a genuine stable-S/Pareto-dominating-unstable-P tension` }); dead = true; break; }
        if (!claimed && truth) { deaths.push({ rule: rule.name, cause: `INCOMPLETE: missed genuine tension (${profileKey(s)},${profileKey(p)}) on training game ${gi}` }); dead = true; break; }
      } if (dead) break; }
    }
    if (!dead) survivors.push(rule);
  }
  if (survivors.length !== 1) return { status: 'NO-UNIQUE-SURVIVOR', survivors: survivors.map(s => s.name) };
  const record: TensionRuleRecord = {
    rule: { ...survivors[0] }, candidatesTried: TENSION_RULE_GRAMMAR.length, survivors: 1, deaths, trainingGames: trainingGames.length,
    status: 'DISCOVERED_TENSION_RULE_CANDIDATE', caveats: [...TENSION_CAVEATS_LITERAL],
  };
  TENSION_BRAND.add(record); TENSION_SNAP.set(record, canonicalTensionSerialization(record));
  return record;
}

// ── tension-set verifier (game-bound, complete, recomputed) ───────────────────
export type TensionSetJudgment =
  | { verdict: 'VALID-TENSION-SET' }
  | { verdict: 'REJECTED-stale-pareto-evidence'; reason: string }
  | { verdict: 'REJECTED-invalid-tension-candidate'; reason: string }
  | { verdict: 'REJECTED-incomplete-tension-set'; reason: string };

export function verifyTensionSetCandidate(record: TensionSetRecord, expectedGame: NormalFormGame, g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord): TensionSetJudgment {
  ambientCostSink()?.judgeCall();   // §1.4 observation: one tension-set-judge invocation (no engine effect)
  try { return judgeTensionSet(record, expectedGame, g2Pattern, g3bClassifier); }
  catch (e) { return { verdict: 'REJECTED-invalid-tension-candidate', reason: `malformed tension record — fail closed (${e instanceof Error ? e.message : 'non-error throw'})` }; }
}
function judgeTensionSet(record: TensionSetRecord, expectedGame: NormalFormGame, g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord): TensionSetJudgment {
  if (!isObjectShape(record)) return { verdict: 'REJECTED-invalid-tension-candidate', reason: 'record not an object — fail closed' };
  // SUBSTRATE FIRST (Codex G3C round 1): validate BOTH games before binding —
  // symmetric with the frontier judge; explicit, not transitively-via-G3B.
  const expected = validateAndNormalizeGame(expectedGame);
  if (expected === null) return { verdict: 'REJECTED-stale-pareto-evidence', reason: 'expectedGame fails G0 substrate validation — a tension set cannot be certified over a malformed game (fail closed)' };
  const claimed = validateAndNormalizeGame(record.originalGame);
  if (claimed === null) return { verdict: 'REJECTED-stale-pareto-evidence', reason: 'record.originalGame fails G0 substrate validation (fail closed)' };
  if (canonicalGame(claimed) !== canonicalGame(expected)) return { verdict: 'REJECTED-stale-pareto-evidence', reason: 'tension record.originalGame differs from the game it is claimed for' };
  const game = claimed;   // judge over the validated PHOTOGRAPH, never the caller's live object
  const view = stabilityFromG3B(game, g2Pattern, g3bClassifier);
  if (view.kind === 'error') return { verdict: 'REJECTED-invalid-tension-candidate', reason: `governed G3B stability unavailable (${view.status})` };
  if (!Array.isArray(record.tensions)) return { verdict: 'REJECTED-invalid-tension-candidate', reason: 'tensions missing or not a list' };
  // recompute the genuine tension set
  const profiles = enumerateProfiles(game);
  const truthPairs = new Set<string>();
  if (view.kind === 'stability') {
    for (const s of profiles) for (const p of profiles) {
      if (profileKey(s) === profileKey(p)) continue;
      if (isTensionTruth(game, s, p, view)) truthPairs.add(`${profileKey(s)}»${profileKey(p)}`);
    }
  }
  const stableRec = view.kind === 'stability' ? view.record : null;
  const claimedPairs = new Set<string>();
  for (const t of record.tensions) {
    if (!isObjectShape(t) || !isProfileShape(t.stableProfile) || !isProfileShape(t.paretoSuperiorProfile)) return { verdict: 'REJECTED-invalid-tension-candidate', reason: 'malformed tension entry — fail closed' };
    const sKey = profileKey(t.stableProfile), pKey = profileKey(t.paretoSuperiorProfile);
    const key = `${sKey}»${pKey}`;
    if (claimedPairs.has(key)) return { verdict: 'REJECTED-invalid-tension-candidate', reason: `duplicate tension ${key}` };
    claimedPairs.add(key);
    if (!truthPairs.has(key)) return { verdict: 'REJECTED-invalid-tension-candidate', reason: `claimed tension ${key} is not a genuine stable-S/Pareto-dominating-unstable-P tension under governed evidence` };
    // per-entry game binding (game-binding class, per-entry) — substrate-validated
    // photograph, same doctrine as the record-level binding
    const entryGame = validateAndNormalizeGame(t.originalGame);
    if (entryGame === null || canonicalGame(entryGame) !== canonicalGame(game)) return { verdict: 'REJECTED-invalid-tension-candidate', reason: `tension entry ${key} carries a different or malformed originalGame` };
    // recompute the improvement vector exactly
    const vs = payVec(game, t.stableProfile)!, vp = payVec(game, t.paretoSuperiorProfile)!;
    if (!isObjectShape(t.improvementVector) || t.improvementVector.p0 !== vp.p0 - vs.p0 || t.improvementVector.p1 !== vp.p1 - vs.p1) return { verdict: 'REJECTED-invalid-tension-candidate', reason: `improvementVector for ${key} disagrees with recomputation` };
    // derived-exact evidence strings (Codex round-3 class)
    if (t.sStableEvidence !== sStableEvidenceFor(sKey)) return { verdict: 'REJECTED-invalid-tension-candidate', reason: `${key} sStableEvidence is not the exact producer derivation` };
    if (t.pUnstableEvidence !== pUnstableEvidenceFor(pKey)) return { verdict: 'REJECTED-invalid-tension-candidate', reason: `${key} pUnstableEvidence is not the exact producer derivation` };
    // pInstabilityWitness recomputed EXACTLY from governed G3B (the load-bearing evidence)
    const witnessTruth = stableRec ? instabilityWitness(stableRec, pKey) : [];
    if (stableStringify(t.pInstabilityWitness) !== stableStringify(witnessTruth)) return { verdict: 'REJECTED-invalid-tension-candidate', reason: `${key} pInstabilityWitness disagrees with governed G3B recomputation — the instability proof is contract, not decoration` };
    if (t.provenance !== 'reused') return { verdict: 'REJECTED-invalid-tension-candidate', reason: `${key} provenance tampered — the producer emits reused` };
    if (t.headlineStatus !== HEADLINE_LITERAL) return { verdict: 'REJECTED-invalid-tension-candidate', reason: `${key} headlineStatus tampered` };
    if (!sameStringArray(TENSION_CAVEATS_LITERAL, t.caveats)) return { verdict: 'REJECTED-invalid-tension-candidate', reason: `${key} caveats tampered` };
  }
  for (const key of truthPairs) if (!claimedPairs.has(key)) return { verdict: 'REJECTED-incomplete-tension-set', reason: `genuine tension ${key} omitted` };
  // rejectedCandidates is a producer-emitted field — it is deterministically empty; anything else is fabricated
  if (!Array.isArray(record.rejectedCandidates) || record.rejectedCandidates.length !== 0) return { verdict: 'REJECTED-invalid-tension-candidate', reason: 'rejectedCandidates must be exactly [] (the producer emits no near-miss catalogue at this rung) — a populated list is fabricated evidence' };
  if (record.completenessProof !== tensionCompletenessProof(view.kind === 'stability' ? view.stableKeys.size : 0, profiles.length)) return { verdict: 'REJECTED-incomplete-tension-set', reason: 'completenessProof is not the exact producer derivation' };
  if (record.provenance !== 'reused') return { verdict: 'REJECTED-invalid-tension-candidate', reason: 'set provenance tampered — the producer emits reused' };
  if (record.headlineStatus !== HEADLINE_LITERAL) return { verdict: 'REJECTED-invalid-tension-candidate', reason: 'set headlineStatus tampered' };
  if (!sameStringArray(TENSION_CAVEATS_LITERAL, record.caveats)) return { verdict: 'REJECTED-invalid-tension-candidate', reason: 'set caveats tampered' };
  return { verdict: 'VALID-TENSION-SET' };
}

const buildTensionSet = (game: NormalFormGame, view: Extract<StabilityView, { kind: 'stability' }>): TensionSetRecord => {
  const profiles = enumerateProfiles(game);
  const tensions: TensionRecord[] = [];
  const rejectedCandidates: Array<{ s: string; p: string; reason: string }> = [];
  for (const s of profiles) for (const p of profiles) {
    if (profileKey(s) === profileKey(p)) continue;
    if (isTensionTruth(game, s, p, view)) {
      const vs = payVec(game, s)!, vp = payVec(game, p)!;
      tensions.push({
        originalGame: game, stableProfile: s, paretoSuperiorProfile: p,
        sStableEvidence: sStableEvidenceFor(profileKey(s)),
        pUnstableEvidence: pUnstableEvidenceFor(profileKey(p)),
        pInstabilityWitness: instabilityWitness(view.record, profileKey(p)),
        improvementVector: { p0: vp.p0 - vs.p0, p1: vp.p1 - vs.p1 },
        provenance: 'reused', caveats: [...TENSION_CAVEATS_LITERAL], headlineStatus: HEADLINE_LITERAL,
      });
    }
  }
  return {
    originalGame: game, tensions, rejectedCandidates,
    completenessProof: tensionCompletenessProof(view.stableKeys.size, profiles.length),
    provenance: 'reused', caveats: [...TENSION_CAVEATS_LITERAL], headlineStatus: HEADLINE_LITERAL,
  };
};

// ═══════════════════════════════════════════════════════════════════════════════
// THE G3C POSE SURFACE
// ═══════════════════════════════════════════════════════════════════════════════
export type G3COutcome =
  | { status: 'SOLVED-valid-pareto-dominance'; a: string; b: string; perPlayer: unknown }
  | { status: 'SOLVED-valid-pareto-frontier'; record: ParetoFrontierRecord }
  | { status: 'SOLVED-valid-pareto-stability-tension'; record: TensionSetRecord; note: string }
  | { status: 'SOLVED-valid-no-pareto-stability-tension'; record: TensionSetRecord; note: string }
  | { status: 'REJECTED-invalid-pareto-dominance'; witness: string }
  | { status: 'REJECTED-incomplete-pareto-frontier'; witness: string }
  | { status: 'REJECTED-extra-pareto-profile'; witness: string }
  | { status: 'REJECTED-stale-pareto-evidence'; witness: string }
  | { status: 'REJECTED-invalid-tension-candidate'; witness: string }
  | { status: 'REJECTED-incomplete-tension-set'; witness: string }
  | { status: 'REJECTED-g3b-profile-set-integrity-failure'; reason: string }
  | { status: 'REJECTED-pareto-rule-integrity-failure'; reason: string }
  | { status: 'REJECTED-tension-rule-integrity-failure'; reason: string }
  | { status: 'REJECTED-oracle-leak'; rejected: string }
  | { status: 'REJECTED-named-game-routing'; rejected: string }
  | { status: 'REJECTED-malformed-game'; reason: string }
  | { status: 'REJECTED-live-artifact-certificate'; reason: string }
  | { status: 'BLOCKED-no-pure-equilibrium-G4'; note: string }
  | { status: 'BLOCKED-discovery-not-implemented-G4'; requested: string }
  | { status: 'BLOCKED-probability-before-G5'; rejected: string }
  | { status: 'BLOCKED-unsupported-game-shape'; reason: string }
  | { status: 'UNKNOWN-verifier'; where: string };

const G4_KINDS = ['find-equilibrium', 'find-nash', 'solve-game', 'best-response-dynamics', 'cournot-dynamics', 'find-cycle', 'iterate-best-response', 'find-fixed-point', 'find-no-pure-resolution'];
const PROBABILITY_KINDS = ['expected-payoff', 'mixed-strategy', 'find-mixed-equilibrium', 'construct-distribution'];

function handleG3CPoseInner(
  pose: unknown, g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord,
  paretoRule: ParetoRuleRecord, tensionRule: TensionRuleRecord,
): G3COutcome {
  const gate = scanForbiddenFields(pose);
  if (!gate.ok) {
    if (gate.family === 'oracle') return { status: 'REJECTED-oracle-leak', rejected: gate.rejected };
    if (gate.family === 'named-game') return { status: 'REJECTED-named-game-routing', rejected: gate.rejected };
    return { status: 'BLOCKED-probability-before-G5', rejected: gate.rejected };
  }
  if (!isObjectShape(pose)) return { status: 'REJECTED-malformed-game', reason: 'pose must be an object' };
  const p = pose as Record<string, unknown>;
  const kind = typeof p.kind === 'string' ? p.kind : '(missing)';
  if (G4_KINDS.includes(kind)) return { status: 'BLOCKED-discovery-not-implemented-G4', requested: kind };
  if (PROBABILITY_KINDS.includes(kind)) return { status: 'BLOCKED-probability-before-G5', rejected: `pose kind '${kind}'` };
  if (kind !== 'find-pareto-frontier' && kind !== 'find-pareto-stability-tension' && kind !== 'verify-pareto-frontier' && kind !== 'verify-tension-set') {
    return { status: 'BLOCKED-unsupported-game-shape', reason: `unknown G3C pose kind '${kind}' (fail-closed)` };
  }
  // integrity gates on the discovered rules (house doctrine)
  const pi = verifyParetoRuleIntegrity(paretoRule); if (!pi.ok) return { status: 'REJECTED-pareto-rule-integrity-failure', reason: pi.reason };
  const ti = verifyTensionRuleIntegrity(tensionRule); if (!ti.ok) return { status: 'REJECTED-tension-rule-integrity-failure', reason: ti.reason };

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

  if (kind === 'verify-pareto-frontier') {
    // CERTIFICATE ARTIFACT (cross-rung hardening 2026-07-05): photograph once,
    // judge the photograph, certify it — the accepted output is a sanitized
    // frozen branded certificate, never the caller's live record (THE original
    // G3C accepted caveat, now closed). The judge already substrate-validates
    // (round 1); the photograph adds getter-trap totality at the pose surface.
    const snap = photographRecord(p.frontierRecord) as ParetoFrontierRecord | null;
    if (snap === null) return { status: 'REJECTED-incomplete-pareto-frontier', witness: 'frontierRecord is not photographable (cyclic/malformed) — fail closed' };
    const j = verifyParetoFrontierCandidate(snap, game);
    if (j.verdict === 'VALID-PARETO-FRONTIER') {
      const cert = certifyHardenedArtifact(snap);
      if (cert === null) return { status: 'REJECTED-live-artifact-certificate', reason: 'could not produce a sanitized certificate artifact' };
      return { status: 'SOLVED-valid-pareto-frontier', record: cert };
    }
    if (j.verdict === 'REJECTED-stale-pareto-evidence') return { status: 'REJECTED-stale-pareto-evidence', witness: j.reason };
    if (j.verdict === 'REJECTED-extra-pareto-profile') return { status: 'REJECTED-extra-pareto-profile', witness: j.reason };
    return { status: 'REJECTED-incomplete-pareto-frontier', witness: j.reason };
  }
  if (kind === 'verify-tension-set') {
    const snap = photographRecord(p.tensionRecord) as TensionSetRecord | null;
    if (snap === null) return { status: 'REJECTED-invalid-tension-candidate', witness: 'tensionRecord is not photographable (cyclic/malformed) — fail closed' };
    const j = verifyTensionSetCandidate(snap, game, g2Pattern, g3bClassifier);
    if (j.verdict === 'VALID-TENSION-SET') {
      const cert = certifyHardenedArtifact(snap);
      if (cert === null) return { status: 'REJECTED-live-artifact-certificate', reason: 'could not produce a sanitized certificate artifact' };
      return { status: 'SOLVED-valid-pareto-stability-tension', record: cert, note: 'verified caller-supplied tension set (returned as a sanitized frozen certificate, not the caller object)' };
    }
    if (j.verdict === 'REJECTED-stale-pareto-evidence') return { status: 'REJECTED-stale-pareto-evidence', witness: j.reason };
    if (j.verdict === 'REJECTED-incomplete-tension-set') return { status: 'REJECTED-incomplete-tension-set', witness: j.reason };
    return { status: 'REJECTED-invalid-tension-candidate', witness: j.reason };
  }

  if (kind === 'find-pareto-frontier') {
    const record = buildFrontier(game);
    const j = verifyParetoFrontierCandidate(record, game);   // SELF-JUDGE
    if (j.verdict !== 'VALID-PARETO-FRONTIER') return { status: 'UNKNOWN-verifier', where: `frontier self-judge failed (${j.verdict})` };
    return { status: 'SOLVED-valid-pareto-frontier', record };
  }

  // find-pareto-stability-tension
  const view = stabilityFromG3B(game, g2Pattern, g3bClassifier);
  if (view.kind === 'error') {
    if (view.status === 'REJECTED-g2-pattern-integrity-failure' || view.status === 'REJECTED-classifier-integrity-failure') return { status: 'REJECTED-g3b-profile-set-integrity-failure', reason: view.status };
    return { status: 'UNKNOWN-verifier', where: `governed G3B stability unavailable (${view.status})` };
  }
  if (view.kind === 'no-pure') {
    // no stable profile exists → propagate the G4 wall, NOT a fabricated tension
    return { status: 'BLOCKED-no-pure-equilibrium-G4', note: 'no pure mutual-best-response profile exists (governed G3B), so no stable S to build a tension on — propagating the typed G4 wall, not inventing tension; no mixed strategy attempted' };
  }
  const record = buildTensionSet(game, view);
  const j = verifyTensionSetCandidate(record, game, g2Pattern, g3bClassifier);   // SELF-JUDGE
  if (j.verdict !== 'VALID-TENSION-SET') return { status: 'UNKNOWN-verifier', where: `tension self-judge failed (${j.verdict})` };
  return record.tensions.length > 0
    ? { status: 'SOLVED-valid-pareto-stability-tension', record, note: `${record.tensions.length} Pareto/stability tension(s): a stable profile Pareto-dominated by an unstable one` }
    : { status: 'SOLVED-valid-no-pareto-stability-tension', record, note: 'no Pareto/stability tension in this game (every stable profile is Pareto-undominated, or no Pareto-superior profile is unstable) — honest empty' };
}

// ── §C6-E2 passive wall ledger: OBSERVE-ONLY export wrap (zero solve effect) ──
// The inner handler is byte-identical; the wrap inspects the surfaced outcome,
// records typed walls (BLOCKED-/REFUSED-/REJECTED-), and returns THE SAME
// outcome reference (certificate identity/brands preserved). NO RESPONDERS:
// nothing reads the ledger to change a decision.
export const handleG3CPose = observeWallsSync('gametheory', 'G3C', handleG3CPoseInner);
