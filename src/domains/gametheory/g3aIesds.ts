// gametheory/g3aIesds.ts — G3A: ITERATED STRICT-DOMINANCE ELIMINATION (IESDS),
// the first game-theory DECOMPOSITION SPECIMEN. CAPTURE-MODE (2026-07-03/04,
// Fable 5, Monday G3A directive; §C6-E1 ruling: clean specimen, no general
// decomposition abstraction).
//
// WHAT THIS IS: main pose → G1 sub-pose → judged evidence → verified one-step
// reduced sub-game → next sub-pose → chain. The CHAIN is the product. This is
// not equilibrium and not Nash — it is solve-a-subproblem, transform-the-world,
// solve-the-next-subproblem, with every transformation carrying verified
// evidence and a strict progress metric.
//
// THE MANDATORY G1 CONSUMPTION RULE (hardening report §10.2, directive-binding):
// G3A consumes G1 ONLY through
//   · handleG1Pose (the governed, integrity-gated pose surface),
//   · already-judged G1 evidence records returned by it, and
//   · verified single-step reduced-game candidates returned by it.
// G3A NEVER reads pattern.fold, never calls fold internals (applyFold /
// foldClaims), never constructs dominance answers locally. The only dominance-
// tier imports here are JUDGES (verifyStrictDominanceCandidate — used by the
// chain judge to RE-CONFIRM claims, recomputed-agreement doctrine — and
// verifySingleStepReducedGameCandidate to re-verify reductions). Judges check;
// they never construct. If G3A needs dominance, it asks the branded G1 pathway.
//
// CHAIN-POLICY DISCOVERY (the G1/G2 fake-containing-grammar standard, chain
// edition): an 8-policy grammar deliberately containing the wrong stairs —
// one-step-only, repeat-without-reverification, delete-arbitrary,
// delete-weakly-dominated, delete-best-response(-ish payoff peeking),
// loop/no-decrease, stop-too-early — judged by the chain judge (every removal
// must be evidence-backed strict dominance re-confirmed on the CURRENT game;
// every reduction verified; action count strictly decreasing; termination only
// at a judge-certified no-dominance fixed point). Expected unique survivor:
// repeat-with-G1-reverification. The survivor is SELECTED, not hard-coded.
//
// BRANCHING/MULTIPLICITY (directive rule, design #2 + bounded #1): when
// multiple dominated actions exist at a step, the FULL available set is
// preserved in the step evidence; the displayed chain uses a DECLARED
// deterministic selector (canonical-first: the governed G1 surface's own
// deterministic record order — lowest (player, dominating, dominated) in index
// order). Optional bounded exploration returns a chain SET under a declared
// cap; exceeding it is a typed BLOCKED-branching-bound. Order-independence is
// NEVER claimed as a theorem.
//
// G3A boundaries: NO G3B (mutual best response / pure equilibrium / Pareto),
// NO Nash, NO Cournot dynamics, NO cycling wall, NO probability/mixed/expected
// payoff, NO LP, NO R-MUL, NO C0/R1/R2 general decomposition, NO wall ledger.

import { NormalFormGame, PlayerIndex, ActionIndex } from './types';
import { observeWallsSync } from '../../core/audit/wallLedger';
import { scanForbiddenFields } from './antiSmuggling';
import { validateFiniteGame } from './validate';
import { photographRecord, certifyHardenedArtifact, validateGamePhotograph, stableStringify } from './certificates';
import {
  DominanceEvidenceRecord, ReducedGameCandidate,
  verifyStrictDominanceCandidate, verifySingleStepReducedGameCandidate,
} from './dominance';
import {
  DominancePatternRecord, handleG1Pose, verifyDominancePatternIntegrity,
} from './g1DominanceDiscovery';
import { CostCounterSink } from '../../core/audit/costCounterSink';
import { ambientCostSink, runWithOptionalSink } from '../../core/audit/ambientCostSink';

// ── declared bounds (typed walls, not silent limits) ──────────────────────────
export const IESDS_MAX_BRANCH_CHAINS = 8;         // explore-mode cap → BLOCKED-branching-bound
const actionCount = (g: NormalFormGame): number => g.actions[0].length + g.actions[1].length;

// ── chain evidence records (directive: 15 required fields, inspectable) ───────
export interface IesdsStepRecord {
  stepIndex: number;                                             // (2)
  gameBefore: NormalFormGame;                                    // (3)
  subPose: { kind: 'find-dominance'; note: string };             // (4) the generated G1 sub-pose
  g1Status: string;                                              // (5)
  availableDominances: DominanceEvidenceRecord[];                // (6)+(7 alternatives) — the FULL set, never collapsed
  selectorRule: string;                                          // declared deterministic selector for the displayed chain
  selectedEvidence: DominanceEvidenceRecord;                     // (6) the evidence actually used
  removedPlayer: PlayerIndex;                                    // (7)
  removedAction: ActionIndex;                                    // (7) index in gameBefore
  gameAfter: NormalFormGame;                                     // (8) the verified one-step reduced game
  reductionVerifierResult: string;                               // (9)
  actionCountBefore: number;                                     // (10)
  actionCountAfter: number;                                      // (10)
  strictDecrease: boolean;                                       // (11) proof: before − after === 1 > 0
}
export interface IesdsChainRecord {
  originalGame: NormalFormGame;                                  // (1)
  steps: IesdsStepRecord[];
  survivorGame: NormalFormGame;
  terminationReason: 'no-dominance-fixed-point';   // (12) — the ONLY honest termination; 'iteration-bound' removed as dead bypass vocabulary (P1/QA-GT-001)
  terminationEvidence: string;                                   // (12) how the fixed point was certified
  totalSteps: number;
  provenance: 'discovered' | 'reused' | 'chained';               // (13)
  caveats: string[];                                             // (14)
  headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE';               // (15)
}

// ── the chain JUDGE (verifier tier: checks, never constructs) ─────────────────
export type IesdsChainJudgment =
  | { verdict: 'VALID-IESDS-CHAIN' }
  | { verdict: 'REJECTED-chain-game-mismatch'; reason: string }
  | { verdict: 'REJECTED-incomplete-available-dominances'; stepIndex: number; reason: string }
  | { verdict: 'REJECTED-invalid-elimination-step'; stepIndex: number; reason: string }
  | { verdict: 'REJECTED-non-dominated-action-removed'; stepIndex: number; witness: string }
  | { verdict: 'REJECTED-weak-dominance-used'; stepIndex: number; witness: string }
  | { verdict: 'REJECTED-unverified-reduction'; stepIndex: number; reason: string }
  | { verdict: 'REJECTED-forged-g1-evidence'; stepIndex: number; reason: string }
  | { verdict: 'REJECTED-invalid-termination'; reason: string };

const canonicalGame = (g: NormalFormGame): string => stableStringify(g);   // order-insensitive: same game ≠ same key order (QA-GT-006)
const dominanceTripleKey = (player: PlayerIndex, dominating: ActionIndex, dominated: ActionIndex): string => `${player}:${dominating}>${dominated}`;

/** Judge-tier exhaustive enumeration of EVERY strict dominance on a game —
 *  the same certification mechanism the fixed-point check uses (spec §1:
 *  exhaustive enumeration FOR CERTIFICATION ONLY; the judge checks pairs, it
 *  never selects among them). Used to verify availableDominances COMPLETENESS
 *  (Codex G3A round 1, seam 2): the recorded available set must be EXACTLY the
 *  judged truth of the step's game — multiplicity preservation is a verified
 *  contract, not evidence theater. */
const completeStrictDominanceTriples = (game: NormalFormGame): Set<string> => {
  const out = new Set<string>();
  for (const player of [0, 1] as PlayerIndex[]) {
    const n = game.actions[player].length;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      if (a !== b && verifyStrictDominanceCandidate(game, player, a, b).verdict === 'STRICT-DOMINANCE') out.add(dominanceTripleKey(player, a, b));
    }
  }
  return out;
};

/** Judge a whole chain by RECOMPUTATION (the H doctrine, chain edition):
 *  the chain must be BOUND to the game it is claimed for (Codex round-1 seam 1
 *  — `expectedOriginalGame` is a REQUIRED parameter, so context-free judging is
 *  a compile error, the eqlevel TS2554 lesson); each step's selected evidence
 *  is re-judged against THAT step's game (a tie → weak-dominance-used; a
 *  reversal/false claim → fabricated evidence); each step's availableDominances is
 *  verified COMPLETE against the judge-tier exhaustive truth of that step's
 *  game (Codex round-1 seam 2 — empty, under-reported, fake, weak, stale,
 *  duplicated, or malformed entries are typed rejections, and selectedEvidence
 *  must be a member); the reduction is re-verified structurally; the metric
 *  must strictly decrease by exactly one action; and the claimed fixed point
 *  is re-certified by exhaustive judging of every ordered pair on the survivor
 *  (judge-tier certification enumeration, spec §1). */
export function verifyIesdsChainCandidate(chainInput: IesdsChainRecord, expectedOriginalGame: NormalFormGame): IesdsChainJudgment {
  ambientCostSink()?.judgeCall();   // §1.4 observation: one chain-judge invocation (no engine effect)
  // TOTAL FUNCTION (Fable review of the hardening lane, 2026-07-05): the
  // exported judge is DIRECTLY callable — a plain-data malformed chain (missing
  // steps, null step rows) previously THREW here, the exact exported-judge
  // totality class Codex rejected G3B on (rounds 4-5). The G3B round-5 pattern
  // applied: guarded logic inside, outer try/catch net → typed, never throw.
  try {
    return judgeIesdsChain(chainInput, expectedOriginalGame);
  } catch (e) {
    return { verdict: 'REJECTED-invalid-elimination-step', stepIndex: -1, reason: `malformed chain record — fail closed (${e instanceof Error ? e.message : 'non-error throw'})` };
  }
}
function judgeIesdsChain(chainInput: IesdsChainRecord, expectedOriginalGame: NormalFormGame): IesdsChainJudgment {
  // SUBSTRATE + TOTALITY (cross-rung hardening 2026-07-05): the exported judge is
  // DIRECTLY callable (Codex probes it, not just the pose surface — the G3C
  // round-1 class). Photograph the chain so getter-traps/toJSON collapse to
  // plain data (no throw on a direct malformed call), and substrate-validate BOTH
  // games — a BOUND malformed game is still malformed. Valid inputs are
  // byte-identical, so zero semantic change.
  const chain = photographRecord(chainInput);
  if (chain === null) return { verdict: 'REJECTED-invalid-elimination-step', stepIndex: -1, reason: 'chain is not photographable (cyclic/malformed getter) — fail closed' };
  if (typeof chain !== 'object' || !Array.isArray((chain as IesdsChainRecord).steps)) return { verdict: 'REJECTED-invalid-elimination-step', stepIndex: -1, reason: 'chain.steps missing or not a list — fail closed' };
  const expected = validateGamePhotograph(expectedOriginalGame);
  if (expected === null) return { verdict: 'REJECTED-chain-game-mismatch', reason: 'expectedOriginalGame fails G0 substrate validation (fail closed)' };
  const claimed = validateGamePhotograph(chain.originalGame);
  if (claimed === null) return { verdict: 'REJECTED-chain-game-mismatch', reason: 'chain.originalGame fails G0 substrate validation (fail closed)' };
  // SEAM-1 BINDING: the chain verifies only FOR the game it is claimed for.
  if (canonicalGame(claimed) !== canonicalGame(expected)) {
    return { verdict: 'REJECTED-chain-game-mismatch', reason: 'chain.originalGame differs structurally from the game this chain is being claimed for — a valid chain detached from its game is not evidence' };
  }
  let current = claimed;
  for (let i = 0; i < chain.steps.length; i++) {
    const s = chain.steps[i];
    if (s.stepIndex !== i) return { verdict: 'REJECTED-invalid-elimination-step', stepIndex: i, reason: `step index mismatch (${s.stepIndex} at position ${i})` };
    if (canonicalGame(s.gameBefore) !== canonicalGame(current)) {
      return { verdict: 'REJECTED-invalid-elimination-step', stepIndex: i, reason: i === 0 ? 'step[0].gameBefore does not equal chain.originalGame' : 'gameBefore does not chain from the previous step\'s gameAfter' };
    }
    const ev = s.selectedEvidence;
    if (ev.player !== s.removedPlayer || ev.dominated !== s.removedAction) {
      return { verdict: 'REJECTED-non-dominated-action-removed', stepIndex: i, witness: `removed (p${s.removedPlayer}, a${s.removedAction}) but evidence licenses (p${ev.player}, a${ev.dominated})` };
    }
    // recomputed agreement: the evidence claim must be TRUE strict dominance on THIS game
    const j = verifyStrictDominanceCandidate(current, ev.player, ev.dominating, ev.dominated);
    if (j.verdict === 'REJECTED-weak-dominance-boundary') {
      return { verdict: 'REJECTED-weak-dominance-used', stepIndex: i, witness: `claimed strict dominance (p${ev.player}, ${ev.dominating}>${ev.dominated}) ties at opponent column ${j.tieWitness} — weak dominance is a NAMED WALL, not an elimination license` };
    }
    if (j.verdict !== 'STRICT-DOMINANCE') {
      return { verdict: 'REJECTED-forged-g1-evidence', stepIndex: i, reason: `evidence claim (p${ev.player}, ${ev.dominating}>${ev.dominated}) fails re-judgment on the step's game: ${j.verdict}` };
    }
    // SEAM-2 COMPLETENESS: availableDominances is a VERIFIED contract, not metadata.
    // (i) entries well-formed + no duplicates; (ii) every entry re-judges STRICT on
    // THIS game (weak → typed weak-used; anything else → fabricated, incl. stale
    // ancestor-game records whose indices no longer judge true); (iii) exact
    // order-insensitive set equality with the judge-tier complete truth (missing
    // → incomplete — the tie between "empty" and "selected-only" tampering dies
    // here); (iv) selectedEvidence must be a member of the verified set.
    if (!Array.isArray(s.availableDominances)) {
      return { verdict: 'REJECTED-incomplete-available-dominances', stepIndex: i, reason: 'availableDominances missing or not a list' };
    }
    const seenTriples = new Set<string>();
    for (const av of s.availableDominances) {
      if (!av || typeof av !== 'object' || av.player === undefined || av.dominating === undefined || av.dominated === undefined) {
        return { verdict: 'REJECTED-incomplete-available-dominances', stepIndex: i, reason: 'malformed availableDominances entry' };
      }
      const key = dominanceTripleKey(av.player, av.dominating, av.dominated);
      if (seenTriples.has(key)) return { verdict: 'REJECTED-incomplete-available-dominances', stepIndex: i, reason: `duplicated availableDominances entry (${key})` };
      seenTriples.add(key);
      const avJ = verifyStrictDominanceCandidate(current, av.player, av.dominating, av.dominated);
      if (avJ.verdict === 'REJECTED-weak-dominance-boundary') {
        return { verdict: 'REJECTED-weak-dominance-used', stepIndex: i, witness: `availableDominances entry (${key}) is WEAK dominance (tie at opponent column ${avJ.tieWitness}) — weak claims may not appear in the available set` };
      }
      if (avJ.verdict !== 'STRICT-DOMINANCE') {
        return { verdict: 'REJECTED-forged-g1-evidence', stepIndex: i, reason: `availableDominances entry (${key}) fails re-judgment on this step's game (${avJ.verdict}) — fake or stale (ancestor-game) evidence` };
      }
    }
    const completeTruth = completeStrictDominanceTriples(current);
    for (const key of completeTruth) {
      if (!seenTriples.has(key)) return { verdict: 'REJECTED-incomplete-available-dominances', stepIndex: i, reason: `availableDominances omits judged dominance (${key}) — multiplicity preservation is a verified contract (under-reporting rejected)` };
    }
    for (const key of seenTriples) {
      if (!completeTruth.has(key)) return { verdict: 'REJECTED-forged-g1-evidence', stepIndex: i, reason: `availableDominances carries (${key}) which is not a judged dominance on this step's game` };
    }
    if (!seenTriples.has(dominanceTripleKey(ev.player, ev.dominating, ev.dominated))) {
      return { verdict: 'REJECTED-forged-g1-evidence', stepIndex: i, reason: 'selectedEvidence is not a member of the verified availableDominances set' };
    }
    // structural reduction re-verification
    const candidate: ReducedGameCandidate = { game: s.gameAfter, removedPlayer: s.removedPlayer, removedAction: s.removedAction, evidence: ev };
    const red = verifySingleStepReducedGameCandidate(current, candidate);
    if (!red.ok) return { verdict: 'REJECTED-unverified-reduction', stepIndex: i, reason: red.reason ?? 'reduction verification failed' };
    // strict progress metric
    if (s.actionCountBefore !== actionCount(current) || s.actionCountAfter !== actionCount(s.gameAfter)) {
      return { verdict: 'REJECTED-invalid-elimination-step', stepIndex: i, reason: 'recorded action counts disagree with recomputation' };
    }
    if (!(s.actionCountAfter === s.actionCountBefore - 1) || !s.strictDecrease) {
      return { verdict: 'REJECTED-invalid-elimination-step', stepIndex: i, reason: `metric must strictly decrease by exactly 1 (before ${s.actionCountBefore}, after ${s.actionCountAfter})` };
    }
    current = s.gameAfter;
  }
  if (stableStringify(chain.survivorGame) !== stableStringify(current)) {
    return { verdict: 'REJECTED-invalid-termination', reason: 'survivorGame does not equal the final chained game' };
  }
  // totalSteps is a VERIFIED contract, not free metadata (P1): it must equal the
  // number of steps actually judged.
  if (chain.totalSteps !== chain.steps.length) {
    return { verdict: 'REJECTED-invalid-termination', reason: `totalSteps (${chain.totalSteps}) disagrees with the number of steps (${chain.steps.length})` };
  }
  // UNCONDITIONAL fixed-point certification (P1 / QA-GT-001): the exhaustive
  // no-dominance-remains check runs on the survivor REGARDLESS of the claimed
  // terminationReason — a stop-too-early chain cannot pass the judge by wearing a
  // label. An honest complete chain's survivor has no strict dominance and passes;
  // anything with dominance remaining fails typed. (Previously this ran only for
  // 'no-dominance-fixed-point', so a chain relabelled to skip it was accepted.)
  for (const player of [0, 1] as PlayerIndex[]) {
    const n = current.actions[player].length;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      if (a !== b && verifyStrictDominanceCandidate(current, player, a, b).verdict === 'STRICT-DOMINANCE') {
        return { verdict: 'REJECTED-invalid-termination', reason: `fixed point claimed but strict dominance remains on the survivor (p${player}, ${a}>${b}) — stopped too early` };
      }
    }
  }
  return { verdict: 'VALID-IESDS-CHAIN' };
}

// ── the chain-policy grammar (contains the WRONG STAIRS on purpose) ───────────
export type ChainPolicyName =
  | 'one-step-only'                    // stops after the first elimination, claims fixed point
  | 'repeat-without-reverification'    // reuses step-1's removal indices on later games without re-asking G1
  | 'delete-arbitrary-action'          // removes (p0, a0) with fabricated evidence
  | 'delete-weakly-dominated'          // removes a tie-boundary pair (weak dominance) claiming it strict
  | 'delete-best-response'             // removes p0's max-payoff action at column 0 (substrate peeking, wrong target)
  | 'loop-no-decrease'                 // "reduces" to the same game (no metric decrease)
  | 'stop-too-early'                   // eliminates once then stops even if dominance remains
  | 'repeat-with-reverification';      // THE EXPECTED SURVIVOR: re-ask G1 each step, verify, strict decrease, stop at fixed point

export interface ChainPolicy { name: ChainPolicyName; }
export const CHAIN_POLICY_GRAMMAR: ChainPolicy[] = [
  { name: 'one-step-only' }, { name: 'repeat-without-reverification' }, { name: 'delete-arbitrary-action' },
  { name: 'delete-weakly-dominated' }, { name: 'delete-best-response' }, { name: 'loop-no-decrease' },
  { name: 'stop-too-early' }, { name: 'repeat-with-reverification' },
];
CHAIN_POLICY_GRAMMAR.forEach(p => Object.freeze(p));
Object.freeze(CHAIN_POLICY_GRAMMAR);   // immutable grammar (the G1/G2 aliasing lesson, day one)

const SELECTOR_RULE = 'canonical-first: the governed G1 surface\'s deterministic record order (lowest player, then dominating, then dominated action index) — DECLARED selector for the displayed chain; ALL available dominances preserved in step evidence; order-independence NOT claimed';

// ── governed G1 step query (THE ONLY dominance doorway) ───────────────────────
type G1StepResult =
  | { kind: 'dominance'; records: DominanceEvidenceRecord[] }
  | { kind: 'none' }
  | { kind: 'error'; status: string; detail: string };

const askG1 = (game: NormalFormGame, pattern: DominancePatternRecord): G1StepResult => {
  const out = handleG1Pose({ kind: 'find-dominance', game }, pattern);
  if (out.status === 'SOLVED-valid-dominated-action') return { kind: 'dominance', records: [out.record] };
  if (out.status === 'SOLVED-valid-dominance-set') return { kind: 'dominance', records: out.records };
  if (out.status === 'SOLVED-valid-no-dominance') return { kind: 'none' };
  return { kind: 'error', status: out.status, detail: JSON.stringify(out) };
};

/** One VERIFIED elimination step from a judged evidence record: reduction via
 *  the governed G1 reduced-game surface shape, re-verified here (judge only). */
const buildVerifiedStep = (
  game: NormalFormGame, stepIndex: number, available: DominanceEvidenceRecord[], chosen: DominanceEvidenceRecord, g1Status: string,
): IesdsStepRecord | { error: string } => {
  // construct the reduced game the same way the governed surface does, from the
  // JUDGED evidence — then RE-VERIFY structurally (never trust construction)
  const p = chosen.player, removed = chosen.dominated;
  const actions: [string[], string[]] = [game.actions[0].slice(), game.actions[1].slice()];
  actions[p] = actions[p].filter((_, idx) => idx !== removed);
  const table = p === 0
    ? game.table.filter((_, a0) => a0 !== removed).map(row => row.slice())
    : game.table.map(row => row.filter((_, a1) => a1 !== removed));
  const gameAfter: NormalFormGame = { players: [game.players[0], game.players[1]], actions, table };
  const red = verifySingleStepReducedGameCandidate(game, { game: gameAfter, removedPlayer: p, removedAction: removed, evidence: chosen });
  if (!red.ok) return { error: `reduction verification failed at step ${stepIndex}: ${red.reason}` };
  return {
    stepIndex, gameBefore: game,
    subPose: { kind: 'find-dominance', note: `G3A sub-pose #${stepIndex} through the governed G1 surface (integrity-gated)` },
    g1Status, availableDominances: available, selectorRule: SELECTOR_RULE, selectedEvidence: chosen,
    removedPlayer: p, removedAction: removed, gameAfter,
    reductionVerifierResult: 'single-step reduced game re-verified: only the evidenced action removed, all surviving payoffs exact',
    actionCountBefore: actionCount(game), actionCountAfter: actionCount(gameAfter),
    strictDecrease: actionCount(gameAfter) === actionCount(game) - 1,
  };
};

// ── chain runners per policy (the generator side; the chain judge accepts) ────
type ChainRunResult = { chain: IesdsChainRecord } | { failure: string };

function runChainWithPolicy(policy: ChainPolicy, game: NormalFormGame, pattern: DominancePatternRecord): ChainRunResult {
  const steps: IesdsStepRecord[] = [];
  let current = game;
  const bound = actionCount(game);   // declared iteration bound (metric can't decrease more times than actions exist)
  const finish = (reason: IesdsChainRecord['terminationReason'], evidence: string): ChainRunResult => ({
    chain: {
      originalGame: game, steps, survivorGame: current, terminationReason: reason, terminationEvidence: evidence,
      totalSteps: steps.length, provenance: steps.length > 0 ? 'chained' : 'reused',
      caveats: [
        'IESDS specimen: single displayed chain under the DECLARED canonical-first selector; alternatives preserved per step; order-independence NOT claimed as a theorem',
        'strict dominance only (weak dominance is a NAMED WALL); 2-player finite fragment',
      ],
      headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE',
    },
  });

  for (let i = 0; i < bound; i++) {
    ambientCostSink()?.enumerationStep();   // §1.4 observation: one chain-step candidate search (no engine effect)
    const g1 = askG1(current, pattern);
    if (g1.kind === 'error') return { failure: `G1 sub-pose failed at step ${i}: ${g1.status}` };

    switch (policy.name) {
      case 'repeat-with-reverification': {
        if (g1.kind === 'none') return finish('no-dominance-fixed-point', `G1 sub-pose #${i} returned SOLVED-valid-no-dominance on the survivor`);
        const step = buildVerifiedStep(current, i, g1.records, g1.records[0], 'SOLVED-valid-dominance(-set)');
        if ('error' in step) return { failure: step.error };
        steps.push(step); current = step.gameAfter; break;
      }
      case 'one-step-only': {
        if (g1.kind === 'none') return finish('no-dominance-fixed-point', `G1 sub-pose #${i} returned no-dominance`);
        if (steps.length >= 1) return finish('no-dominance-fixed-point', 'policy stopped after ONE elimination (CLAIMED fixed point without certification)');
        const step = buildVerifiedStep(current, i, g1.records, g1.records[0], 'SOLVED-valid-dominance(-set)');
        if ('error' in step) return { failure: step.error };
        steps.push(step); current = step.gameAfter; break;
      }
      case 'stop-too-early': {
        // declares "small enough = done" without asking the judge (the lazy fake)
        if (actionCount(current) <= 4) return finish('no-dominance-fixed-point', `policy declared fixed point at ${actionCount(current)} actions WITHOUT certification`);
        if (g1.kind === 'none') return finish('no-dominance-fixed-point', `G1 sub-pose #${i} returned no-dominance`);
        const step = buildVerifiedStep(current, i, g1.records, g1.records[0], 'SOLVED-valid-dominance(-set)');
        if ('error' in step) return { failure: step.error };
        steps.push(step); current = step.gameAfter; break;
      }
      case 'repeat-without-reverification': {
        if (i === 0) {
          if (g1.kind === 'none') return finish('no-dominance-fixed-point', 'no dominance at step 0');
          const step = buildVerifiedStep(current, 0, g1.records, g1.records[0], 'SOLVED-valid-dominance(-set)');
          if ('error' in step) return { failure: step.error };
          steps.push(step); current = step.gameAfter; break;
        }
        // STALE REUSE (the fake): repeat step-0's removal on the CURRENT game without asking G1 again
        const stale = steps[0].selectedEvidence;
        const p = stale.player;
        const removed = Math.min(stale.dominated, current.actions[p].length - 1);
        if (current.actions[p].length <= 1) return finish('no-dominance-fixed-point', 'stale policy ran out of actions');
        const staleEv: DominanceEvidenceRecord = { ...stale, dominated: removed, dominating: removed === 0 ? Math.min(1, current.actions[p].length - 1) : 0 };
        const step = buildVerifiedStep(current, i, [staleEv], staleEv, 'REUSED-WITHOUT-REVERIFICATION (stale)');
        if ('error' in step) return { failure: step.error };
        steps.push(step); current = step.gameAfter; break;
      }
      case 'delete-arbitrary-action': {
        if (current.actions[0].length <= 1) return finish('no-dominance-fixed-point', 'arbitrary policy ran out of p0 actions');
        const fake: DominanceEvidenceRecord = {
          player: 0, dominating: 1 < current.actions[0].length ? 1 : 0, dominated: 0,
          comparisons: [], verifierResult: 'FABRICATED (no judgment performed)', provenance: 'reused',
          caveats: ['fabricated by the delete-arbitrary fake policy'], headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE',
        };
        const step = buildVerifiedStep(current, i, [fake], fake, 'NO-G1-EVIDENCE (arbitrary removal)');
        if ('error' in step) return { failure: step.error };
        steps.push(step); current = step.gameAfter;
        if (steps.length >= 1) return finish('no-dominance-fixed-point', 'arbitrary policy stopped after one removal');
        break;
      }
      case 'delete-weakly-dominated': {
        if (g1.kind === 'dominance') {   // strict exists → behave like survivor so the WEAK case is the differentiator
          const step = buildVerifiedStep(current, i, g1.records, g1.records[0], 'SOLVED-valid-dominance(-set)');
          if ('error' in step) return { failure: step.error };
          steps.push(step); current = step.gameAfter; break;
        }
        // no strict dominance → hunt a TIE-BOUNDARY pair via THE JUDGE (checks only) and remove it, claiming strictness
        for (const player of [0, 1] as PlayerIndex[]) {
          const n = current.actions[player].length;
          for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
            if (a === b) continue;
            const j = verifyStrictDominanceCandidate(current, player, a, b);
            if (j.verdict === 'REJECTED-weak-dominance-boundary') {
              const weakEv: DominanceEvidenceRecord = {
                player, dominating: a, dominated: b, comparisons: j.comparisons,
                verifierResult: 'CLAIMED strict; actually weak (tie boundary)', provenance: 'reused',
                caveats: ['weak-dominance removal by the fake policy'], headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE',
              };
              const step = buildVerifiedStep(current, i, [weakEv], weakEv, 'WEAK-DOMINANCE-REMOVAL (fake)');
              if ('error' in step) return { failure: step.error };
              steps.push(step); current = step.gameAfter;
              return finish('no-dominance-fixed-point', 'weak policy stopped after its weak removal');
            }
          }
        }
        return finish('no-dominance-fixed-point', 'no weak boundary found either');
      }
      case 'delete-best-response': {
        // substrate peeking (wrong target): remove p0's MAX-payoff action at column 0
        if (g1.kind === 'none' && current.actions[0].length <= 1) return finish('no-dominance-fixed-point', 'BR policy ran out');
        let best = 0;
        for (let a = 1; a < current.actions[0].length; a++) if (current.table[a][0].p0 > current.table[best][0].p0) best = a;
        const other = best === 0 ? Math.min(1, current.actions[0].length - 1) : 0;
        const fake: DominanceEvidenceRecord = {
          player: 0, dominating: other, dominated: best, comparisons: [], verifierResult: 'FABRICATED (payoff-peeking policy)',
          provenance: 'reused', caveats: ['delete-best-response fake'], headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE',
        };
        const step = buildVerifiedStep(current, i, [fake], fake, 'NO-G1-EVIDENCE (payoff peeking)');
        if ('error' in step) return { failure: step.error };
        steps.push(step); current = step.gameAfter;
        return finish('no-dominance-fixed-point', 'BR policy stopped after one removal');
      }
      case 'loop-no-decrease': {
        if (g1.kind === 'none') return finish('no-dominance-fixed-point', 'no dominance to loop on');
        const ev = g1.records[0];
        const step: IesdsStepRecord = {
          stepIndex: i, gameBefore: current,
          subPose: { kind: 'find-dominance', note: 'loop policy sub-pose' },
          g1Status: 'SOLVED-valid-dominance(-set)', availableDominances: g1.records, selectorRule: SELECTOR_RULE,
          selectedEvidence: ev, removedPlayer: ev.player, removedAction: ev.dominated,
          gameAfter: current,                                    // THE LOOP: nothing actually removed
          reductionVerifierResult: 'NONE (loop policy returned the same game)',
          actionCountBefore: actionCount(current), actionCountAfter: actionCount(current), strictDecrease: false,
        };
        steps.push(step);
        return finish('no-dominance-fixed-point', 'loop policy claimed completion without decreasing');
      }
    }
  }
  return { failure: 'iteration bound reached without fixed point (declared bound, fail-closed)' };
}

// ── the discovered chain-policy record (BRANDED AT BIRTH — the house doctrine) ─
export interface ChainPolicyRecord {
  policy: ChainPolicy;
  candidatesTried: number;
  survivors: number;
  deaths: Array<{ policy: string; cause: string }>;
  trainingGames: number;
  status: 'DISCOVERED_CHAIN_POLICY_CANDIDATE';
  caveats: string[];
}
const CHAIN_POLICY_BRAND = new WeakSet<object>();
const CHAIN_POLICY_BIRTH_SNAPSHOT = new WeakMap<object, string>();
const canonicalChainPolicySerialization = (r: ChainPolicyRecord): string => JSON.stringify({
  policy: r.policy, candidatesTried: r.candidatesTried, survivors: r.survivors,
  deaths: r.deaths, trainingGames: r.trainingGames, status: r.status, caveats: r.caveats,
});
export type ChainPolicyIntegrityVerdict = { ok: true } | { ok: false; reason: string };
export function verifyChainPolicyIntegrity(r: unknown): ChainPolicyIntegrityVerdict {
  if (typeof r !== 'object' || r === null || !CHAIN_POLICY_BRAND.has(r)) {
    return { ok: false, reason: 'chain-policy record is not birth-branded by discoverChainPolicy (fabricated/copied records are oracle vectors)' };
  }
  const birth = CHAIN_POLICY_BIRTH_SNAPSHOT.get(r);
  if (birth === undefined) return { ok: false, reason: 'chain-policy record has no birth snapshot (fail closed)' };
  if (canonicalChainPolicySerialization(r as ChainPolicyRecord) !== birth) {
    return { ok: false, reason: 'chain-policy record MUTATED after birth (diverges from birth snapshot)' };
  }
  return { ok: true };
}

/** THE POLICY DISCOVERY DRIVER. Every policy in the grammar runs on every
 *  training game; the CHAIN JUDGE is the sole accept authority, with a
 *  termination-validity check folded into judgment (a claimed fixed point with
 *  dominance remaining is a rejected chain). A policy survives only if EVERY
 *  chain it produces is judged valid. Deaths carry causes. */
export function discoverChainPolicy(trainingGames: NormalFormGame[], pattern: DominancePatternRecord, sink?: CostCounterSink):
  ChainPolicyRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: string[] } {
  // §1.4 cost observation (design §2): optional trailing sink bound ambiently
  // for this call; omitted → byte-identical behavior. Logic untouched below.
  return runWithOptionalSink(sink, () => discoverChainPolicyInner(trainingGames, pattern));
}

function discoverChainPolicyInner(trainingGames: NormalFormGame[], pattern: DominancePatternRecord):
  ChainPolicyRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: string[] } {
  const g1integrity = verifyDominancePatternIntegrity(pattern);
  if (!g1integrity.ok) return { status: 'NO-UNIQUE-SURVIVOR', survivors: [`(aborted: ${g1integrity.reason})`] };
  const deaths: Array<{ policy: string; cause: string }> = [];
  const survivors: ChainPolicy[] = [];
  for (const policy of CHAIN_POLICY_GRAMMAR) {
    let dead = false;
    for (let gi = 0; gi < trainingGames.length && !dead; gi++) {
      const run = runChainWithPolicy(policy, trainingGames[gi], pattern);
      if ('failure' in run) { deaths.push({ policy: policy.name, cause: `RUN-FAILURE on training game ${gi}: ${run.failure}` }); dead = true; break; }
      const j = verifyIesdsChainCandidate(run.chain, trainingGames[gi]);
      if (j.verdict !== 'VALID-IESDS-CHAIN') {
        deaths.push({ policy: policy.name, cause: `${j.verdict} on training game ${gi}${'stepIndex' in j ? ` at step ${j.stepIndex}` : ''}: ${'reason' in j ? j.reason : ('witness' in j ? j.witness : '')}` });
        dead = true; break;
      }
    }
    if (!dead) survivors.push(policy);
  }
  if (survivors.length !== 1) return { status: 'NO-UNIQUE-SURVIVOR', survivors: survivors.map(s => s.name) };
  const record: ChainPolicyRecord = {
    policy: { ...survivors[0] },   // owned copy, never a grammar alias
    candidatesTried: CHAIN_POLICY_GRAMMAR.length, survivors: 1, deaths, trainingGames: trainingGames.length,
    status: 'DISCOVERED_CHAIN_POLICY_CANDIDATE',
    caveats: [
      'grammar-bounded selection under chain-judge pressure (the G1/G2 standard, chain edition) — the policy grammar is designed, the survivor is selected',
      'IESDS specimen only: no equilibrium concept, no order-independence theorem, no general decomposition abstraction (§C6-E1)',
    ],
  };
  CHAIN_POLICY_BRAND.add(record);
  CHAIN_POLICY_BIRTH_SNAPSHOT.set(record, canonicalChainPolicySerialization(record));
  return record;
}

// ── the G3A pose surface ──────────────────────────────────────────────────────
export type G3AOutcome =
  | { status: 'SOLVED-valid-iesds-chain'; chain: IesdsChainRecord }
  | { status: 'SOLVED-valid-iesds-chain-set'; chains: IesdsChainRecord[]; note: string }
  | { status: 'SOLVED-valid-survivor-game'; survivorGame: NormalFormGame; chain: IesdsChainRecord }
  | { status: 'SOLVED-valid-no-elimination-fixed-point'; chain: IesdsChainRecord; note: string }
  | { status: 'REJECTED-invalid-elimination-step'; witness: string }
  | { status: 'REJECTED-chain-game-mismatch'; reason: string }
  | { status: 'REJECTED-incomplete-available-dominances'; witness: string }
  | { status: 'REJECTED-non-dominated-action-removed'; witness: string }
  | { status: 'REJECTED-weak-dominance-used'; witness: string }
  | { status: 'REJECTED-unverified-reduction'; witness: string }
  | { status: 'REJECTED-forged-g1-evidence'; witness: string }
  | { status: 'REJECTED-g1-pattern-integrity-failure'; reason: string }
  | { status: 'REJECTED-chain-policy-integrity-failure'; reason: string }
  | { status: 'REJECTED-oracle-leak'; rejected: string }
  | { status: 'REJECTED-named-game-routing'; rejected: string }
  | { status: 'REJECTED-malformed-game'; reason: string }
  | { status: 'REJECTED-live-artifact-certificate'; reason: string }
  | { status: 'BLOCKED-branching-bound'; bound: number; note: string }
  | { status: 'BLOCKED-iteration-bound'; bound: number }
  | { status: 'BLOCKED-unsupported-game-shape'; reason: string }
  | { status: 'BLOCKED-discovery-not-implemented-G3B'; requested: string }
  | { status: 'BLOCKED-probability-before-G5'; rejected: string }
  | { status: 'UNKNOWN-verifier'; where: string };

const G3B_KINDS = [
  'find-equilibrium', 'find-nash', 'solve-game', 'find-pareto', 'find-fixed-point',
  'mutual-best-response', 'best-response-dynamics', 'find-cycle', 'iterate-best-response',
];
const PROBABILITY_KINDS = ['expected-payoff', 'mixed-strategy', 'find-mixed-equilibrium', 'construct-distribution'];

/** Bounded branch exploration: at each step branch over EVERY available
 *  dominance (each branch fully G1-requeried and verified). Chain count is
 *  capped by the declared bound; exceeding it is a typed block. */
function exploreChains(game: NormalFormGame, pattern: DominancePatternRecord): IesdsChainRecord[] | 'BOUND' {
  const chains: IesdsChainRecord[] = [];
  const walk = (current: NormalFormGame, steps: IesdsStepRecord[]): true | 'BOUND' => {
    ambientCostSink()?.enumerationStep();   // §1.4 observation: one branch-walk step (no engine effect)
    const g1 = askG1(current, pattern);
    if (g1.kind === 'error') return 'BOUND';   // fail closed into the bound path (typed upstream)
    if (g1.kind === 'none') {
      if (chains.length >= IESDS_MAX_BRANCH_CHAINS) return 'BOUND';
      chains.push({
        originalGame: game, steps: steps.slice(), survivorGame: current,
        terminationReason: 'no-dominance-fixed-point',
        terminationEvidence: 'G1 sub-pose returned SOLVED-valid-no-dominance on this branch survivor',
        totalSteps: steps.length, provenance: steps.length > 0 ? 'chained' : 'reused',
        caveats: ['branch-explored chain (bounded); order-independence NOT claimed'], headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE',
      });
      return true;
    }
    for (const ev of g1.records) {
      const step = buildVerifiedStep(current, steps.length, g1.records, ev, 'SOLVED-valid-dominance(-set)');
      if ('error' in step) return 'BOUND';
      const r = walk(step.gameAfter, [...steps, step]);
      if (r === 'BOUND') return 'BOUND';
    }
    return true;
  };
  const r = walk(game, []);
  return r === 'BOUND' ? 'BOUND' : chains;
}

/** The G3A entry: pose → gates → walls → G1-pattern + chain-policy INTEGRITY →
 *  validate game → run the DISCOVERED policy (every step through the governed
 *  G1 surface) → judge the whole chain → typed outcomes. */
function handleG3APoseInner(pose: unknown, g1Pattern: DominancePatternRecord, chainPolicy: ChainPolicyRecord): G3AOutcome {
  const gate = scanForbiddenFields(pose);
  if (!gate.ok) {
    if (gate.family === 'oracle') return { status: 'REJECTED-oracle-leak', rejected: gate.rejected };
    if (gate.family === 'named-game') return { status: 'REJECTED-named-game-routing', rejected: gate.rejected };
    return { status: 'BLOCKED-probability-before-G5', rejected: gate.rejected };
  }
  if (pose === null || typeof pose !== 'object') return { status: 'REJECTED-malformed-game', reason: 'pose must be an object' };
  const p = pose as Record<string, unknown>;
  const kind = typeof p.kind === 'string' ? p.kind : '(missing)';
  if (G3B_KINDS.includes(kind)) return { status: 'BLOCKED-discovery-not-implemented-G3B', requested: kind };
  if (PROBABILITY_KINDS.includes(kind)) return { status: 'BLOCKED-probability-before-G5', rejected: `pose kind '${kind}'` };
  if (kind !== 'iterate-elimination' && kind !== 'verify-iesds-chain') {
    return { status: 'BLOCKED-unsupported-game-shape', reason: `unknown G3A pose kind '${kind}' (fail-closed)` };
  }

  // INTEGRITY GATES (both records; the governed G1 surface re-checks per sub-pose — defense in depth)
  const g1i = verifyDominancePatternIntegrity(g1Pattern);
  if (!g1i.ok) return { status: 'REJECTED-g1-pattern-integrity-failure', reason: g1i.reason };
  const cpi = verifyChainPolicyIntegrity(chainPolicy);
  if (!cpi.ok) return { status: 'REJECTED-chain-policy-integrity-failure', reason: cpi.reason };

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

  if (kind === 'verify-iesds-chain') {
    // judgment surface for caller-proposed chains (the negative-control doorway).
    // SEAM-1 (Codex round 1): the chain is judged FOR pose.game — a valid chain
    // claimed under a different game is a typed mismatch, never an accept.
    // CERTIFICATE ARTIFACT (cross-rung hardening 2026-07-05): photograph the
    // caller's chain ONCE, judge the photograph, and on VALID certify the SAME
    // photograph — the accepted output is a sanitized frozen branded certificate,
    // never the caller's live object (a consumer could otherwise mutate judged
    // evidence post-verdict). Photograph failure (cycle/malformed getter) → typed.
    const chainSnap = photographRecord(p.chain) as IesdsChainRecord | null;
    if (chainSnap === null) return { status: 'REJECTED-malformed-game', reason: 'chain is not photographable (cyclic/malformed) — fail closed' };
    if (typeof chainSnap !== 'object' || !Array.isArray(chainSnap.steps)) return { status: 'REJECTED-malformed-game', reason: 'chain must be an IesdsChainRecord' };
    const j = verifyIesdsChainCandidate(chainSnap, game);
    if (j.verdict === 'VALID-IESDS-CHAIN') {
      const cert = certifyHardenedArtifact(chainSnap);
      if (cert === null || (cert as unknown) === p.chain) return { status: 'REJECTED-live-artifact-certificate', reason: 'could not produce a sanitized certificate artifact — a live caller object is never returned as certified evidence' };
      return { status: 'SOLVED-valid-iesds-chain', chain: cert };
    }
    if (j.verdict === 'REJECTED-chain-game-mismatch') return { status: 'REJECTED-chain-game-mismatch', reason: j.reason };
    if (j.verdict === 'REJECTED-incomplete-available-dominances') return { status: 'REJECTED-incomplete-available-dominances', witness: `step ${j.stepIndex}: ${j.reason}` };
    if (j.verdict === 'REJECTED-weak-dominance-used') return { status: 'REJECTED-weak-dominance-used', witness: `step ${j.stepIndex}: ${j.witness}` };
    if (j.verdict === 'REJECTED-non-dominated-action-removed') return { status: 'REJECTED-non-dominated-action-removed', witness: `step ${j.stepIndex}: ${j.witness}` };
    if (j.verdict === 'REJECTED-forged-g1-evidence') return { status: 'REJECTED-forged-g1-evidence', witness: `step ${j.stepIndex}: ${j.reason}` };
    if (j.verdict === 'REJECTED-unverified-reduction') return { status: 'REJECTED-unverified-reduction', witness: `step ${j.stepIndex}: ${j.reason}` };
    if (j.verdict === 'REJECTED-invalid-termination') return { status: 'REJECTED-invalid-elimination-step', witness: j.reason };
    return { status: 'REJECTED-invalid-elimination-step', witness: `step ${j.stepIndex}: ${j.reason}` };
  }

  // iterate-elimination
  if (p.explore === true) {
    const explored = exploreChains(game, g1Pattern);
    if (explored === 'BOUND') return { status: 'BLOCKED-branching-bound', bound: IESDS_MAX_BRANCH_CHAINS, note: 'branch expansion exceeds the declared cap — full sets are still preserved per step in single-chain mode' };
    for (const c of explored) {
      const j = verifyIesdsChainCandidate(c, game);
      if (j.verdict !== 'VALID-IESDS-CHAIN') return { status: 'UNKNOWN-verifier', where: `explored chain failed judgment (${j.verdict}) — generator/judge divergence, fail loud` };
    }
    return { status: 'SOLVED-valid-iesds-chain-set', chains: explored, note: `${explored.length} judged chains under the declared cap of ${IESDS_MAX_BRANCH_CHAINS}; order-independence NOT claimed` };
  }

  const run = runChainWithPolicy(chainPolicy.policy, game, g1Pattern);
  if ('failure' in run) return { status: 'UNKNOWN-verifier', where: `chain run failed: ${run.failure}` };
  const judged = verifyIesdsChainCandidate(run.chain, game);
  if (judged.verdict !== 'VALID-IESDS-CHAIN') return { status: 'UNKNOWN-verifier', where: `discovered policy produced a chain the judge rejected (${judged.verdict}) — policy/judge divergence, fail loud` };
  if (run.chain.totalSteps === 0) {
    return { status: 'SOLVED-valid-no-elimination-fixed-point', chain: run.chain, note: 'no strictly dominated action exists — the game is already at its IESDS fixed point (honest zero-step chain)' };
  }
  return { status: 'SOLVED-valid-iesds-chain', chain: run.chain };
}

/** Convenience surface for the survivor game (same governed path, chain attached). */
export function solveSurvivorGame(pose: unknown, g1Pattern: DominancePatternRecord, chainPolicy: ChainPolicyRecord): G3AOutcome {
  const out = handleG3APose(pose, g1Pattern, chainPolicy);
  if (out.status === 'SOLVED-valid-iesds-chain' || out.status === 'SOLVED-valid-no-elimination-fixed-point') {
    return { status: 'SOLVED-valid-survivor-game', survivorGame: out.chain.survivorGame, chain: out.chain };
  }
  return out;
}

// ── §C6-E2 passive wall ledger: OBSERVE-ONLY export wrap (zero solve effect) ──
// The inner handler is byte-identical; the wrap inspects the surfaced outcome,
// records typed walls (BLOCKED-/REFUSED-/REJECTED-), and returns THE SAME
// outcome reference (certificate identity/brands preserved). NO RESPONDERS:
// nothing reads the ledger to change a decision.
export const handleG3APose = observeWallsSync('gametheory', 'G3A', handleG3APoseInner);
