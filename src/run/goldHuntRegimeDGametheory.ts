// run/goldHuntRegimeDGametheory.ts — RESEARCH-SPIKE / NOT-RUN1-INSTRUMENT
// (vision §C-PRE, 2026-07-11): a goal-free abstract selector/rule generator
// whose eliminate->select COMPOSITION SPACE is NEW CAPABILITY WORK, not part
// of the frozen hunt instrument; it closes NO Run-1 mechanism gate.
// Preserved runnable on the research branch with its controls. Design:
// GOLD_HUNT_REGIME_D_EQUIVALENTS_DESIGN.md §4/§5 (as revised).
//
// SCIENTIFIC SCOPE (corrections, 2026-07-11): applyBRSelector EXECUTES a
// candidate; it does not by itself validate correctness — the GOVERNED judge
// verifyBestResponseSetCandidate (bestResponse.ts) is wired below as the
// INDEPENDENT correctness authority for selector outputs; relation-fold
// candidates have NO independently named semantic authority in this spike
// (execution-level only, typed CORRECTNESS-UNVALIDATED); non-empty +
// permutation-stable is EXECUTION/STRUCTURE evidence, never judge
// acceptance; the GD1 demonstration is a SELF-TEST, not Run-1 validation.
//
// THE FUNCTIONAL-EQUIVALENT SHAPE (vs the earlier wrapper): candidates are
// ABSTRACT PROGRAMS — relation folds (the promoted G1 grammar), best-response
// selectors (the promoted G2 grammar), and 2-STEP COMPOSITIONS
// eliminate-by-fold → select-by-selector over the reduced game. IDENTITY =
// the abstract program descriptor (never game/player/action indices or a
// boolean outcome); concrete (game, player, context, judgment) records are
// SIGHTINGS/evidence. The DOMAIN JUDGES validate every context (full payoff
// comparisons via applyFold / applyBRSelector — never constructed answers).
// A structural PERMUTATION RECHECK (action-order permutation of the same
// game) rejects index-lucky candidates. No named-game routing; no expected
// profile/response/equilibrium/relation input exists in this module.
//
// RANKING MEASUREMENT ONLY (vision §C-PRE): every row is
// CRITERION-INELIGIBLE ('ranked' at best) until a selection rule is
// independently validated and adopted by pre-execution amendment.
// KNOWN-PROMOTED marking comes from an INJECTED list of promoted program
// prints — the driver never hardcodes which rules are promoted.

import { NormalFormGame, PlayerIndex, ActionIndex, PayoffVector } from '../domains/gametheory/types';
import { validateFiniteGame } from '../domains/gametheory/validate';
import { FOLD_GRAMMAR, applyFold, CandidateFold } from '../domains/gametheory/g1DominanceDiscovery';
import { verifyStrictDominanceCandidate } from '../domains/gametheory/dominance';
import { BR_GRAMMAR, BRSelector, applyBRSelector, brSelectorName } from '../domains/gametheory/g2BestResponseDiscovery';
import { makeResponseCollection, verifyBestResponseSetCandidate } from '../domains/gametheory/bestResponse';
import { safeErrorText } from './goldHuntGateManifests';

export const GAMETHEORY_REGIME_D_VERSION = '0.1.0-candidate';
export const GT_RANKING_MEASUREMENT_ID = 'regime-d-ranking-measurement-v0 (proposed-unvalidated)';
export const GT_SELECTION_RULE_ID = GT_RANKING_MEASUREMENT_ID;   // back-compat alias — NOT a validated rule

export type AbstractGtProgram =
  | { kind: 'relation-fold'; fold: CandidateFold }
  | { kind: 'br-selector'; selector: BRSelector }
  | { kind: 'eliminate-then-select'; eliminateFold: CandidateFold; selector: BRSelector };

export const gtProgramPrint = (p: AbstractGtProgram): string =>
  p.kind === 'relation-fold' ? `fold(${p.fold.quantifier},${p.fold.comparator})`
  : p.kind === 'br-selector' ? `select(${brSelectorName(p.selector)})`
  : `eliminate(${p.eliminateFold.quantifier},${p.eliminateFold.comparator})->select(${brSelectorName(p.selector)})`;

const gtNodeCount = (p: AbstractGtProgram): number => (p.kind === 'eliminate-then-select' ? 2 : 1);

export interface GtProgramCandidate {
  programPrint: string;                   // THE identity
  kind: AbstractGtProgram['kind'];
  /** strata: executed-nonvacuous = the candidate EXECUTED with non-vacuous
   *  output (NOT judge acceptance); governed-correct = every applicable
   *  stage verified by its independent governed judge; 'ranked' is
   *  criterion-INELIGIBLE by design (no validated selection rule). */
  stratum: 'generated' | 'executed-nonvacuous' | 'governed-correct' | 'ranked';
  known: boolean;
  correctnessAuthority: string;
  /** D1 (two-stage correctness): every APPLIED elimination claim with its
   *  independent judge verdict on the PRE-REDUCTION game. */
  eliminationContext?: NormalFormGame;
  eliminationEvidence?: Array<{
    player: PlayerIndex;
    dominating: ActionIndex;
    dominated: ActionIndex;
    verdict: string;
    judgment: unknown;
  }>;
  reasons: string[];
  features: { permutationRecheck: number; structNovelty: number; compactnessNorm: number; rankScore: number };
  contexts: Array<{ player: PlayerIndex; context: string; judgment: string }>;
  nonVacuousJudgments: number;
}

export interface GametheoryRegimeDOutcome {
  status: 'COMPLETED';
  board: GtProgramCandidate[];
  generated: number; executedNonvacuous: number; governedCorrect: number; ranked: number;
  budgets: { maxPrograms: number };
  seedOffset: number;
}

// ── goal-free helpers over the anonymous structure (judges, never answers) ────

/** actions strictly eliminated for a player under a fold (single sweep —
 *  the promoted single-elimination shape; judged by the domain fold judge). */
export interface EliminationClaim { player: PlayerIndex; dominating: ActionIndex; dominated: ActionIndex }
function eliminatedActions(game: NormalFormGame, fold: CandidateFold, player: PlayerIndex): { removed: Set<ActionIndex>; claims: EliminationClaim[] } {
  const n = game.actions[player].length;
  const removed = new Set<ActionIndex>();
  const claims: EliminationClaim[] = [];
  for (let dominated = 0; dominated < n; dominated++) {
    for (let dominating = 0; dominating < n; dominating++) {
      if (dominated === dominating) continue;
      try {
        if (applyFold(fold, game, player, dominating, dominated)) {
          removed.add(dominated);
          // D1: PRESERVE the applied claim (player, dominating, dominated) —
          // judged independently on the PRE-REDUCTION game before any
          // composition may be governed-correct.
          claims.push({ player, dominating, dominated });
          break;
        }
      } catch { /* fold execution error -> not eliminated (typed at candidate level) */ }
    }
  }
  return removed.size < n ? { removed, claims } : { removed: new Set(), claims: [] };   // never eliminate ALL actions (degenerate)
}

/** the reduced game after removing eliminated actions for BOTH players. */
function reduceGame(game: NormalFormGame, fold: CandidateFold): { reduced: NormalFormGame; removed: number; claims: EliminationClaim[] } {
  const e0 = eliminatedActions(game, fold, 0);
  const e1 = eliminatedActions(game, fold, 1);
  const claims = [...e0.claims, ...e1.claims];
  if (e0.removed.size === 0 && e1.removed.size === 0) return { reduced: game, removed: 0, claims: [] };
  const keep0 = game.actions[0].map((_, i) => i).filter((i) => !e0.removed.has(i));
  const keep1 = game.actions[1].map((_, i) => i).filter((i) => !e1.removed.has(i));
  const reduced: NormalFormGame = {
    players: game.players,
    actions: [keep0.map((i) => game.actions[0][i]), keep1.map((i) => game.actions[1][i])],
    table: keep0.map((i) => keep1.map((j) => game.table[i][j])),
  };
  return { reduced, removed: e0.removed.size + e1.removed.size, claims };
}

/** deterministic action-order permutation (reverse) — the structural
 *  recheck: an abstract program's judgments must be index-free. */
function permuteGame(game: NormalFormGame): NormalFormGame {
  const n0 = game.actions[0].length; const n1 = game.actions[1].length;
  const p0 = [...Array(n0).keys()].reverse(); const p1 = [...Array(n1).keys()].reverse();
  const table: PayoffVector[][] = p0.map((i) => p1.map((j) => game.table[i][j]));
  return { players: game.players, actions: [p0.map((i) => game.actions[0][i]), p1.map((j) => game.actions[1][j])], table };
}

/** Judgments are recorded by ACTION NAMES — names survive permutation and
 *  reduction, so the structural recheck compares SEMANTIC content, not
 *  indices. Positional (index-lucky) selectors genuinely fail it. */
function evaluateProgram(p: AbstractGtProgram, game: NormalFormGame): { contexts: GtProgramCandidate['contexts']; nonVacuous: number; judgmentByKey: Map<string, string> } {
  const contexts: GtProgramCandidate['contexts'] = [];
  const judgmentByKey = new Map<string, string>();
  let nonVacuous = 0;
  try {
    if (p.kind === 'relation-fold') {
      for (const player of [0, 1] as const) {
        const n = game.actions[player].length;
        for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
          if (a === b) continue;
          const holds = applyFold(p.fold, game, player, a, b);
          const key = `p${player}:pair(${game.actions[player][a]},${game.actions[player][b]})`;
          const judgment = holds ? 'holds' : 'fails';
          contexts.push({ player, context: key, judgment });
          judgmentByKey.set(key, judgment);
          if (holds) nonVacuous++;
        }
      }
    } else {
      const base = p.kind === 'eliminate-then-select' ? reduceGame(game, p.eliminateFold) : { reduced: game, removed: 0 };
      if (p.kind === 'eliminate-then-select' && base.removed === 0) {
        contexts.push({ player: 0, context: 'elimination', judgment: 'inapplicable(no-elimination)' });
        return { contexts, nonVacuous: 0, judgmentByKey };   // the first step must fire to be non-vacuous
      }
      const g = base.reduced;
      const sel = p.selector;
      for (const player of [0, 1] as const) {
        const other = player === 0 ? 1 : 0;
        for (let opp = 0; opp < g.actions[other].length; opp++) {
          let r: ActionIndex[] | null = null;
          try { r = applyBRSelector(sel, g, player, opp); } catch { r = null; }
          const names = r === null ? null : r.map((i) => g.actions[player][i]).sort();
          const key = `p${player}:opp(${g.actions[other][opp]})`;
          const judgment = names === null ? 'inapplicable' : (names.length > 0 ? `selects[${names.join(',')}]` : 'empty');
          contexts.push({ player, context: key, judgment });
          judgmentByKey.set(key, judgment);
          if (names !== null && names.length > 0) nonVacuous++;
        }
      }
    }
  } catch (e) {
    contexts.push({ player: 0, context: 'evaluation', judgment: `judge-error(${safeErrorText(e).slice(0, 40)})` });
  }
  return { contexts, nonVacuous, judgmentByKey };
}

/** name-level structural equality of two judgment maps (same keys, same content). */
function judgmentsMatch(a: Map<string, string>, b: Map<string, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}

/** THE DRIVER. Input = anonymous validated game structure; NO expected
 *  profile/response/equilibrium/relation parameter exists. */
export function discoverGtPrograms(args: {
  game: unknown;
  seed: number;
  knownPromotedPrints?: ReadonlyArray<string>;   // injected promoted-rule prints (never hardcoded)
  opts?: { maxPrograms?: number };
}): GametheoryRegimeDOutcome | { status: 'REFUSED'; refusal: string } {
  const v = validateFiniteGame(args.game);
  if (!(v as { ok?: boolean }).ok) {
    return { status: 'REFUSED', refusal: `invalid finite game (${safeErrorText((v as { error?: unknown }).error ?? v).slice(0, 80)})` };
  }
  const game = args.game as NormalFormGame;
  const known = new Set(args.knownPromotedPrints ?? []);

  // deterministic goal-free space: 12 folds + 14 selectors + 12×14 compositions
  const space: AbstractGtProgram[] = [
    ...FOLD_GRAMMAR.map((fold) => ({ kind: 'relation-fold', fold } as AbstractGtProgram)),
    ...BR_GRAMMAR.map((selector) => ({ kind: 'br-selector', selector } as AbstractGtProgram)),
    ...FOLD_GRAMMAR.flatMap((eliminateFold) =>
      BR_GRAMMAR.filter((s) => s.family === 'fold').map((selector) =>
        ({ kind: 'eliminate-then-select', eliminateFold, selector } as AbstractGtProgram))),
  ];
  const maxPrograms = args.opts?.maxPrograms ?? 96;
  const seedOffset = ((args.seed % space.length) + space.length) % space.length;
  const window: AbstractGtProgram[] = [];
  for (let k = 0; k < Math.min(maxPrograms, space.length); k++) window.push(space[(seedOffset + k) % space.length]);

  const permuted = permuteGame(game);
  const board: GtProgramCandidate[] = [];
  for (const p of window) {
    const print = gtProgramPrint(p);
    const cand: GtProgramCandidate = {
      programPrint: print, kind: p.kind, stratum: 'generated', known: known.has(print),
      correctnessAuthority: p.kind === 'relation-fold'
        ? 'NONE — CORRECTNESS-UNVALIDATED (execution-level fold evaluation only; an independently named semantic authority for relation folds is pending)'
        : p.kind === 'eliminate-then-select'
          ? 'verifyStrictDominanceCandidate + verifyBestResponseSetCandidate (governed, two-stage: every applied elimination claim AND every selector set)'
          : 'verifyBestResponseSetCandidate (governed, bestResponse.ts)',
      reasons: [], features: { permutationRecheck: 0, structNovelty: 0, compactnessNorm: 0, rankScore: 0 },
      contexts: [], nonVacuousJudgments: 0,
    };
    board.push(cand);
    const base = evaluateProgram(p, game);
    cand.contexts = base.contexts;
    cand.nonVacuousJudgments = base.nonVacuous;
    if (base.nonVacuous === 0) {
      cand.reasons.push('EXECUTED-VACUOUS: no non-vacuous output in any structural context of this game (execution evidence, not a judgment)');
      continue;
    }
    cand.stratum = 'executed-nonvacuous';
    // GOVERNED CORRECTNESS (independent authority; selectors/compositions
    // only): every selector output set must be verified as a CORRECT
    // best-response set by verifyBestResponseSetCandidate on the game it was
    // computed over. Plausible-but-wrong selectors (e.g. opponent-payoff)
    // die HERE, not at structure.
    let governedCorrect = false;
    if (p.kind === 'relation-fold') {
      cand.reasons.push('CORRECTNESS-UNVALIDATED: relation folds have no independently named semantic authority in this spike (execution-level only)');
    } else {
      // D1 STAGE 1 (compositions only): every APPLIED elimination claim is
      // independently judged by verifyStrictDominanceCandidate on the
      // PRE-REDUCTION game. Evidence retained regardless of outcome.
      let eliminationOk = true;
      let reduction: { reduced: NormalFormGame; removed: number; claims: EliminationClaim[] } | null = null;
      if (p.kind === 'eliminate-then-select') {
        reduction = reduceGame(game, p.eliminateFold);
        cand.eliminationContext = structuredClone(game);
        cand.eliminationEvidence = reduction.claims.map((c) => {
          let verdict = 'JUDGE-ERROR';
          let judgment: unknown;
          try {
            const j = verifyStrictDominanceCandidate(game, c.player, c.dominating, c.dominated);
            verdict = j.verdict;
            judgment = structuredClone(j);
          } catch (e) {
            judgment = { verdict, reason: safeErrorText(e).slice(0, 80) };
          }
          return { ...c, verdict, judgment };
        });
        eliminationOk = cand.eliminationEvidence.length > 0
          && cand.eliminationEvidence.every((e) => e.verdict === 'STRICT-DOMINANCE');
      }
      const g = reduction ? reduction.reduced : game;
      let checked = 0; let valid = 0;
      for (const player of [0, 1] as const) {
        const other = player === 0 ? 1 : 0;
        for (let opp = 0; opp < g.actions[other].length; opp++) {
          let r: ActionIndex[] | null = null;
          try { r = applyBRSelector(p.selector, g, player, opp); } catch { r = null; }
          if (r === null || r.length === 0) continue;
          checked++;
          const coll = makeResponseCollection(r);
          const j = coll ? verifyBestResponseSetCandidate(g, player, opp, coll) : null;
          if (j && j.verdict === 'VALID-BEST-RESPONSE-SET') valid++;
        }
      }
      const selectorOk = checked > 0 && valid === checked;
      // D1 STAGE GATE: governed-correct requires BOTH stages — every applied
      // elimination claim STRICT-DOMINANCE and every selector set VALID.
      governedCorrect = selectorOk && eliminationOk;
      if (!selectorOk) {
        cand.reasons.push(`REJECTED-GOVERNED-JUDGE: ${valid}/${checked} output sets verified as correct best-response sets by verifyBestResponseSetCandidate — execution success is not correctness`);
      }
      if (!eliminationOk && p.kind === 'eliminate-then-select') {
        const bad = (cand.eliminationEvidence ?? []).filter((e) => e.verdict !== 'STRICT-DOMINANCE').length;
        cand.reasons.push(`REJECTED-ELIMINATION-JUDGE: ${bad}/${(cand.eliminationEvidence ?? []).length} applied elimination claim(s) rejected by verifyStrictDominanceCandidate on the pre-reduction game — a correct selector on a wrongly-reduced game is not correctness (evidence retained from both stages)`);
      }
      if (governedCorrect) cand.stratum = 'governed-correct';
    }
    // STRUCTURAL RECHECK (evidence, not judgment): name-mapped action
    // permutation — index-lucky candidates fail it.
    const re = evaluateProgram(p, permuted);
    const permOk = judgmentsMatch(base.judgmentByKey, re.judgmentByKey) ? 1 : 0;
    const novel = gtNodeCount(p) > 1 ? 1 : 0;      // composes >=2 grammar operations
    const compact = 1 / (1 + gtNodeCount(p));
    const rankScore = 0.5 * permOk + 0.15 * novel + 0.1 * compact;   // RANKING MEASUREMENT only
    cand.features = { permutationRecheck: permOk, structNovelty: novel, compactnessNorm: compact, rankScore };
    if (cand.known) cand.reasons.push('KNOWN-PROMOTED-RULE (exact-print comparison): equals an injected promoted program print — never a new candidate');
    else if (permOk <= 0) cand.reasons.push('REJECTED-STRUCTURAL-RECHECK: judgments changed under action permutation (index-lucky, not abstract)');
    else if (governedCorrect && !cand.known) {
      cand.stratum = 'ranked';
      cand.reasons.push('CRITERION-INELIGIBLE: ranked under a ranking MEASUREMENT, not a validated selection rule (vision §C-PRE)');
    }
  }
  return {
    status: 'COMPLETED', board,
    generated: board.length,
    executedNonvacuous: board.filter((c) => c.stratum !== 'generated').length,
    governedCorrect: board.filter((c) => c.stratum === 'governed-correct' || c.stratum === 'ranked').length,
    ranked: board.filter((c) => c.stratum === 'ranked').length,
    budgets: { maxPrograms }, seedOffset,
  };
}
