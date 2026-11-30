// gametheory/g1DominanceDiscovery.ts — G1: STRICT DOMINANCE DISCOVERED.
// CAPTURE-MODE (2026-07-03, Fable 5, Monday G1 directive; spec §4-G1).
//
// THE DISCOVERY SHAPE (the Batch-2 definition-synthesis pattern, game edition):
// a grammar of candidate comparison-FOLDS over formal parameters — quantifier ×
// comparator — DELIBERATELY containing the fakes: the ≥ fold (weak dominance),
// the ∃ folds (sometimes-better), the inverted folds. Each candidate fold
// GENERATES claims on training games; every claim is judged by the semantic
// verifier (exhaustive strict comparison — the sole ACCEPT). A fold survives
// only if it is SOUND (no generated claim is ever rejected) and USEFUL (it
// finds the judge-confirmable dominances). THE STRICTNESS FIXTURE IS SELECTION
// PRESSURE: the ∀≥ fold claims dominance on the tie game and DIES UNDER
// JUDGMENT there — strictness is selected, not hand-coded. Expected unique
// survivor: {forall, >}. candidatesTried and per-fold death causes are recorded.
//
// HONEST FRAMING (for the record): this is grammar-bounded selection under
// verifier pressure — the same standard as MUL-from-68 and the sum laws. The
// judge can check a claim; the discovery is WHICH GENERATOR of claims survives
// a grammar containing unsound generators, cross-game, held-out, renamed.
//
// G1 boundaries: single-step identification only (no iteration — G3), no best
// response (G2), no equilibrium, no probability. G2+/probability pose kinds are
// typed walls here exactly as in G0.

import { NormalFormGame, PlayerIndex, ActionIndex } from './types';
import { observeWallsSync } from '../../core/audit/wallLedger';
import { CostCounterSink } from '../../core/audit/costCounterSink';
import { ambientCostSink, runWithOptionalSink } from '../../core/audit/ambientCostSink';
import { validateFiniteGame } from './validate';
import { scanForbiddenFields } from './antiSmuggling';
import {
  verifyStrictDominanceCandidate, buildDominanceEvidenceRecord, DominanceEvidenceRecord,
  buildSingleStepReducedGame, verifySingleStepReducedGameCandidate, ReducedGameCandidate,
} from './dominance';

// ── the candidate-fold grammar (contains the fakes ON PURPOSE) ────────────────
export type FoldQuantifier = 'forall' | 'exists';
export type FoldComparator = 'gt' | 'ge' | 'eq' | 'ne' | 'lt' | 'le';
export interface CandidateFold { quantifier: FoldQuantifier; comparator: FoldComparator; }
export const FOLD_GRAMMAR: CandidateFold[] = (['forall', 'exists'] as FoldQuantifier[])
  .flatMap(q => (['gt', 'ge', 'eq', 'ne', 'lt', 'le'] as FoldComparator[]).map(c => ({ quantifier: q, comparator: c })));
// 12 candidates; exactly one should survive judgment. The grammar is small and
// honest: it contains weak dominance (forall-ge), sometimes-better (exists-gt),
// never-worse-sometimes... every classic wrong answer.
//
// THE GRAMMAR IS IMMUTABLE (G1 branding hardening, 2026-07-03 — the G2 aliasing
// finding applied backward): discovered records used to alias grammar entries by
// reference, so mutating one record's fold could corrupt the grammar and every
// sibling record. Records now own DEEP COPIES of their fold (see discovery
// driver), and the grammar is frozen so no path can rewrite the candidate space.
FOLD_GRAMMAR.forEach(f => Object.freeze(f));
Object.freeze(FOLD_GRAMMAR);

const CMP: Record<FoldComparator, (a: number, b: number) => boolean> = {
  gt: (a, b) => a > b, ge: (a, b) => a >= b, eq: (a, b) => a === b,
  ne: (a, b) => a !== b, lt: (a, b) => a < b, le: (a, b) => a <= b,
};

/** Apply a candidate fold: does (player, candidateDominating, candidateDominated)
 *  satisfy quantifier-over-opponent-actions of comparator(payA, payB)?
 *  This is the GENERATOR side — it proposes; it never accepts. */
export function applyFold(fold: CandidateFold, game: NormalFormGame, player: PlayerIndex, a: ActionIndex, b: ActionIndex): boolean {
  ambientCostSink()?.enumerationStep();   // §1.4 observation: one candidate-claim evaluation (no engine effect)
  const opp: PlayerIndex = player === 0 ? 1 : 0;
  const oppCount = game.actions[opp].length;
  const results: boolean[] = [];
  for (let o = 0; o < oppCount; o++) {
    const pa = player === 0 ? game.table[a][o].p0 : game.table[o][a].p1;
    const pb = player === 0 ? game.table[b][o].p0 : game.table[o][b].p1;
    results.push(CMP[fold.comparator](pa, pb));
  }
  return fold.quantifier === 'forall' ? results.every(r => r) : results.some(r => r);
}

/** Enumerate the claims a fold generates on a game (all ordered action pairs, both players). */
export function foldClaims(fold: CandidateFold, game: NormalFormGame): Array<{ player: PlayerIndex; dominating: ActionIndex; dominated: ActionIndex }> {
  const out: Array<{ player: PlayerIndex; dominating: ActionIndex; dominated: ActionIndex }> = [];
  for (const player of [0, 1] as PlayerIndex[]) {
    const n = game.actions[player].length;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      if (a !== b && applyFold(fold, game, player, a, b)) out.push({ player, dominating: a, dominated: b });
    }
  }
  return out;
}

// ── the discovered pattern record (BRANDED AT BIRTH — hardening 2026-07-03) ──
export interface DominancePatternRecord {
  fold: CandidateFold;                            // expected: {forall, gt}
  candidatesTried: number;
  survivors: number;
  deaths: Array<{ fold: string; cause: string }>; // per-fake death causes (the selection story)
  trainingGames: number;
  status: 'DISCOVERED_PATTERN_CANDIDATE';
  caveats: string[];
}

// module-private, unforgeable birth brand + BIRTH SNAPSHOT — the G2-proven
// doctrine (brand = identity, snapshot = content; both required) retrofitted to
// G1 per Monday's pre-G3 hardening directive. This closes the council's standing
// G1 caveat ("raw pattern records are unbranded"): fabricated records, object-spread
// copies, JSON clones, prototype-fabricated records, and records MUTATED after birth
// (fold swapped to ∀≥ / ∃> etc.) all fail the gate with a typed rejection.
// The registry is the authority; the record object is just a handle. G3's
// iterated elimination will consume G1 evidence repeatedly — this seam is sealed
// BEFORE anything recursive stands on it.
const DOM_PATTERN_BRAND = new WeakSet<object>();
const DOM_PATTERN_BIRTH_SNAPSHOT = new WeakMap<object, string>();

const canonicalDomPatternSerialization = (r: DominancePatternRecord): string => JSON.stringify({
  fold: r.fold, candidatesTried: r.candidatesTried, survivors: r.survivors,
  deaths: r.deaths, trainingGames: r.trainingGames, status: r.status, caveats: r.caveats,
});
// Key-order-sensitive by design: the ONLY legitimate producer is
// discoverDominancePattern, so any structural difference at use time means the
// record is not what was born. Over-strict is fail-closed, and fail-closed is correct.

export const isBrandedDominancePattern = (r: unknown): boolean =>
  typeof r === 'object' && r !== null && DOM_PATTERN_BRAND.has(r);

export type DominancePatternIntegrityVerdict = { ok: true } | { ok: false; reason: string };

/** The full integrity gate: identity brand AND birth-snapshot agreement.
 *  Used by handleG1Pose before any pattern reuse. */
export function verifyDominancePatternIntegrity(r: unknown): DominancePatternIntegrityVerdict {
  if (typeof r !== 'object' || r === null || !DOM_PATTERN_BRAND.has(r)) {
    return { ok: false, reason: 'pattern record is not birth-branded by discoverDominancePattern (fabricated/copied/cloned pattern records are oracle vectors)' };
  }
  const birth = DOM_PATTERN_BIRTH_SNAPSHOT.get(r);
  if (birth === undefined) return { ok: false, reason: 'pattern record has no birth snapshot (brand/snapshot desync — fail closed)' };
  const now = canonicalDomPatternSerialization(r as DominancePatternRecord);
  if (now !== birth) return { ok: false, reason: 'pattern record MUTATED after birth (current content diverges from the birth snapshot — a swapped fold such as ∀≥/∃> or a tampered discovery story is an oracle vector)' };
  return { ok: true };
}

/** THE DISCOVERY DRIVER. Selection gates, applied to every fold in the grammar:
 *  SOUNDNESS  — every claim the fold generates on every training game must be
 *               judge-ACCEPTED (one rejection = the fold is an unsound generator);
 *  USEFULNESS — the fold must generate every claim the judge confirms exists on
 *               the training set (a generator that misses real dominance is not
 *               the pattern), and must generate at least one claim overall.
 *  The judge (verifyStrictDominanceCandidate) is the SOLE accept authority. */
export function discoverDominancePattern(trainingGames: NormalFormGame[], sink?: CostCounterSink): DominancePatternRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: CandidateFold[] } {
  // §1.4 cost observation (design §2): an OPTIONAL trailing sink is threaded
  // to the internal loops by binding it ambiently for this call; omitted →
  // byte-identical behavior. The discovery logic itself is untouched below.
  return runWithOptionalSink(sink, () => discoverDominancePatternInner(trainingGames));
}

function discoverDominancePatternInner(trainingGames: NormalFormGame[]): DominancePatternRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: CandidateFold[] } {
  // the judge-confirmed ground truth per game (judge checks pairs; it does not search folds)
  const confirmed = trainingGames.map(g => {
    const set = new Set<string>();
    for (const player of [0, 1] as PlayerIndex[]) {
      const n = g.actions[player].length;
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
        if (a !== b && verifyStrictDominanceCandidate(g, player, a, b).verdict === 'STRICT-DOMINANCE') set.add(`${player}:${a}>${b}`);
      }
    }
    return set;
  });

  const deaths: Array<{ fold: string; cause: string }> = [];
  const survivors: CandidateFold[] = [];
  for (const fold of FOLD_GRAMMAR) {
    const name = `${fold.quantifier}-${fold.comparator}`;
    let dead = false; let generatedAny = false;
    for (let gi = 0; gi < trainingGames.length && !dead; gi++) {
      const claims = foldClaims(fold, trainingGames[gi]);
      if (claims.length > 0) generatedAny = true;
      for (const c of claims) {
        const j = verifyStrictDominanceCandidate(trainingGames[gi], c.player, c.dominating, c.dominated);
        if (j.verdict !== 'STRICT-DOMINANCE') {
          deaths.push({ fold: name, cause: `UNSOUND: claim ${c.player}:${c.dominating}>${c.dominated} on training game ${gi} → ${j.verdict}` });
          dead = true; break;
        }
      }
      if (!dead) {
        const claimKeys = new Set(claims.map(c => `${c.player}:${c.dominating}>${c.dominated}`));
        for (const key of confirmed[gi]) {
          if (!claimKeys.has(key)) { deaths.push({ fold: name, cause: `INCOMPLETE: missed judge-confirmed ${key} on training game ${gi}` }); dead = true; break; }
        }
      }
    }
    if (!dead && !generatedAny) { deaths.push({ fold: name, cause: 'USELESS: generated no claims on any training game' }); dead = true; }
    if (!dead) survivors.push(fold);
  }

  if (survivors.length !== 1) return { status: 'NO-UNIQUE-SURVIVOR', survivors };
  const record: DominancePatternRecord = {
    fold: { ...survivors[0] },   // DEEP COPY (flat object): the record OWNS its fold — never an alias into the frozen grammar
    candidatesTried: FOLD_GRAMMAR.length, survivors: 1, deaths,
    trainingGames: trainingGames.length, status: 'DISCOVERED_PATTERN_CANDIDATE',
    caveats: ['grammar-bounded selection under verifier pressure (the MUL-from-68 standard) — the fold grammar is designed, the survivor is selected', 'single-step only; licensing through the five gates is the promotion step, not implicit'],
  };
  DOM_PATTERN_BRAND.add(record);
  DOM_PATTERN_BIRTH_SNAPSHOT.set(record, canonicalDomPatternSerialization(record));   // the snapshot IS the brand's content half
  return record;
}

// ── the G1 pose surface ───────────────────────────────────────────────────────
export type G1Outcome =
  | { status: 'SOLVED-valid-dominated-action'; record: DominanceEvidenceRecord }
  | { status: 'SOLVED-valid-dominance-set'; records: DominanceEvidenceRecord[]; note: string }
  | { status: 'SOLVED-valid-no-dominance'; note: string }                       // honest empty set — never hallucinate
  | { status: 'SOLVED-valid-reduced-game-candidate'; candidate: ReducedGameCandidate }
  | { status: 'REJECTED-invalid-dominance'; witness: string }
  | { status: 'REJECTED-weak-dominance-boundary'; tieWitness: string }
  | { status: 'REJECTED-oracle-leak'; rejected: string }
  | { status: 'REJECTED-named-game-routing'; rejected: string }
  | { status: 'REJECTED-malformed-game'; reason: string }
  | { status: 'BLOCKED-probability-before-G5'; rejected: string }
  | { status: 'BLOCKED-unsupported-game-shape'; reason: string }
  | { status: 'BLOCKED-discovery-not-implemented-G2'; requested: string }
  | { status: 'UNKNOWN-verifier'; where: string };

const G2PLUS_KINDS = ['find-best-response', 'solve-best-response', 'find-equilibrium', 'find-nash', 'solve-game', 'find-pareto', 'iterate-elimination'];
const PROBABILITY_KINDS = ['expected-payoff', 'mixed-strategy', 'find-mixed-equilibrium', 'construct-distribution'];

/** The G1 entry: pose → gates → validate → apply the DISCOVERED pattern (reuse) →
 *  judge every proposal → evidence records → set outcomes. `pattern` is the
 *  discovered record; callers obtain it via discoverDominancePattern (discovery)
 *  and then REUSE it here (provenance recorded). */
function handleG1PoseInner(pose: unknown, pattern: DominancePatternRecord): G1Outcome {
  const gate = scanForbiddenFields(pose);
  if (!gate.ok) {
    if (gate.family === 'oracle') return { status: 'REJECTED-oracle-leak', rejected: gate.rejected };
    if (gate.family === 'named-game') return { status: 'REJECTED-named-game-routing', rejected: gate.rejected };
    return { status: 'BLOCKED-probability-before-G5', rejected: gate.rejected };
  }
  if (pose === null || typeof pose !== 'object') return { status: 'REJECTED-malformed-game', reason: 'pose must be an object' };
  const p = pose as Record<string, unknown>;
  const kind = typeof p.kind === 'string' ? p.kind : '(missing)';
  if (G2PLUS_KINDS.includes(kind)) return { status: 'BLOCKED-discovery-not-implemented-G2', requested: kind };
  if (PROBABILITY_KINDS.includes(kind)) return { status: 'BLOCKED-probability-before-G5', rejected: `pose kind '${kind}'` };
  if (kind !== 'find-dominance' && kind !== 'find-dominance-reduced') {
    return { status: 'BLOCKED-unsupported-game-shape', reason: `unknown G1 pose kind '${kind}' (fail-closed)` };
  }

  // THE INTEGRITY GATE (branding hardening, 2026-07-03 — the G2-proven doctrine):
  // a pattern record not born in the discovery driver, or born and then mutated,
  // is an answer-carrier. Identity brand AND birth-snapshot agreement required.
  const integrity = verifyDominancePatternIntegrity(pattern);
  if (!integrity.ok) {
    return { status: 'REJECTED-oracle-leak', rejected: integrity.reason };
  }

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

  // REUSE the discovered pattern to PROPOSE; the judge ACCEPTS. Every accepted
  // claim gets a full evidence record. Sets are sets — never collapsed.
  const records: DominanceEvidenceRecord[] = [];
  for (const claim of foldClaims(pattern.fold, game)) {
    const j = verifyStrictDominanceCandidate(game, claim.player, claim.dominating, claim.dominated);
    if (j.verdict !== 'STRICT-DOMINANCE') return { status: 'UNKNOWN-verifier', where: `pattern proposed a claim the judge rejected (${j.verdict}) — pattern/judge divergence, fail loud` };
    records.push(buildDominanceEvidenceRecord(claim.player, claim.dominating, claim.dominated, j.comparisons, 'reused'));
  }

  if (records.length === 0) return { status: 'SOLVED-valid-no-dominance', note: 'no strictly dominated action exists in this game (exhaustively judged) — honest empty result' };

  if (kind === 'find-dominance-reduced') {
    const candidate = buildSingleStepReducedGame(game, records[0]);   // SINGLE step, first evidenced removal
    const check = verifySingleStepReducedGameCandidate(game, candidate);
    if (!check.ok) return { status: 'UNKNOWN-verifier', where: `reduced-game verification failed: ${check.reason}` };
    return { status: 'SOLVED-valid-reduced-game-candidate', candidate };
  }
  return records.length === 1
    ? { status: 'SOLVED-valid-dominated-action', record: records[0] }
    : { status: 'SOLVED-valid-dominance-set', records, note: `${records.length} dominance relations found — returned as a SET, never collapsed` };
}

// ── §C6-E2 passive wall ledger: OBSERVE-ONLY export wrap (zero solve effect) ──
// The inner handler is byte-identical; the wrap inspects the surfaced outcome,
// records typed walls (BLOCKED-/REFUSED-/REJECTED-), and returns THE SAME
// outcome reference (certificate identity/brands preserved). NO RESPONDERS:
// nothing reads the ledger to change a decision.
export const handleG1Pose = observeWallsSync('gametheory', 'G1', handleG1PoseInner);
