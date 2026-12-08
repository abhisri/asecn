// run/goldHuntObservationRunners.ts — OPTION-B OBSERVATION PATHS
// (design GOLD_HUNT_OPTION_B_DESIGN.md §9 + §17; director ruling 2026-07-11;
// Sol OPTION-B OBSERVATION REVISION 2026-07-11).
//
// REVISED PRINCIPLE (§17): an OBSERVATION_ONLY condition does NOT require a
// Batch-1-equivalent discovery mechanism — it requires a deterministic,
// existing, hash-pinned BASELINE EXECUTION PATH whose outcomes are
// candidate-ineligible. The baseline observers below execute the ALREADY
// VALIDATED live spine (resolveOnSpine) and record what the current system
// solves, where it stops, and which typed boundary appears. They emit NO
// RawHuntCandidate, add NO new search/composition grammar, NO selection
// rule, NO responder. MECHANISM_UNAVAILABLE remains the typed per-pose
// FALLBACK, used only where the existing spine truly has no execution path.

import { createHash } from 'crypto';
import { CorpusProvider, HuntPose, safeErrorText } from './goldHuntGateManifests';
import { assertNoAnswerBearingPayloadScoped } from './goldHuntCandidateProviders';
import { ObservationRecord, canonicalJson } from './goldHuntCandidateAuthority';
import { WallLedger } from '../core/audit/wallLedger';
import { resolveOnSpine, GameTheoryRungCtx } from '../spine/reasoningSpineFacade';
import { DiscoveryLoop, assertNoOracleLeak } from '../core/discoveryLoop';

// math0 baseline context — the committed conformance/spine-runner recipe
import { LivePose } from '../domains/math0/livePoses';
import { LiveMathContext } from '../domains/math0/liveLoop';
import { Math0Discovery } from '../domains/math0/discovery';
import { FunctionRegistry } from '../domains/math0/functionObjects';
import { DerivativeRegistry } from '../domains/math0/derivativeObjects';
import { SumLawRegistry } from '../domains/math0/integralObjects';
import { EarnedVocabularyRegistry } from '../core/governance/earnedVocabulary';
import { WhileFoldProgram } from '../domains/math0/controlPrimitives';
import { licensedBuilderLookup } from '../domains/math0/licensedConstruction';
import { RationalJudge } from '../domains/math0/rationalObjects';
import { NumberSystemJudge } from '../domains/math0/numberSystems';
import { Math0Verifier } from '../domains/math0/verifier';

// gametheory earned-record reconstruction — committed crib sources only
import { NormalFormGame } from '../domains/gametheory/types';
import { G1_STRICTNESS_FIXTURE } from '../domains/gametheory/g0Poses';
import { discoverDominancePattern, DominancePatternRecord } from '../domains/gametheory/g1DominanceDiscovery';
import { discoverBestResponsePattern, BestResponsePatternRecord } from '../domains/gametheory/g2BestResponseDiscovery';
import { discoverChainPolicy, ChainPolicyRecord } from '../domains/gametheory/g3aIesds';
import { discoverProfileClassifier, ProfileClassifierRecord } from '../domains/gametheory/g3bPureProfiles';
import { discoverParetoRule, discoverTensionRule, ParetoRuleRecord, TensionRuleRecord } from '../domains/gametheory/g3cParetoTension';
import { discoverNoPureWallClassifier, WallClassifierRecord } from '../domains/gametheory/g4NoPureWall';
import { discoverMixedSupportRule, MixedRuleRecord } from '../domains/gametheory/g5MixedSupport';
import { makeMath0CandidateProvider } from './goldHuntCandidateProviders';
import { MechanismConditionRecord, CorpusConditionRecord, ProviderRegistry } from './goldHuntGateManifests';

export const OBSERVER_VERSION = '0.2.0-observer';
export const MECHANISM_UNAVAILABLE_STATUS = 'observed-mechanism-unavailable';
export const MECHANISM_UNAVAILABLE_WALL = 'BLOCKED-mechanism-unavailable';
export const OBSERVED_SOLVED_STATUS = 'observed-solved-by-existing-baseline';
export const OBSERVED_WALL_STATUS = 'observed-wall-from-existing-baseline';
export const OBSERVED_UNDECIDED_STATUS = 'observed-undecided-by-existing-baseline';

const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

/** Presentation-only trace suppression around baseline execution (the spine
 *  domains log; the hunt console must stay the recorder's). Exception-safe. */
async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const orig = console.log;
  console.log = () => {};
  try { return await fn(); } finally { console.log = orig; }
}

/** Bounded, strict-JSON-safe evidence snapshot (small projections only). */
function boundedEvidence(x: unknown, cap = 2000): string {
  try {
    const s = canonicalJson(x);
    return s.length <= cap ? s : `${s.slice(0, cap)}…(truncated)`;
  } catch { return '(unserializable evidence projection)'; }
}

// ── classical baseline (design §17.2) ─────────────────────────────────────────

/** The committed spine-facade conformance configuration — the only
 *  DiscoveryLoop configuration ever validated THROUGH resolveOnSpine.
 *  NOT newly tuned; constructor defaults (maxDerivationSteps: 100) apply. */
export const BASELINE_CLASSICAL_CONFIG = Object.freeze({
  maxCandidatesPerGap: 5,
  generalizationTestCount: 20,
  minGeneralizationScore: 0.7,
  verbose: false,
});
export const BASELINE_CLASSICAL_CONFIG_SOURCE =
  'tests/spine_facade_conformance.test.ts (R4, committed @ 4f9c661) — the committed configuration validated through resolveOnSpine; maxDerivationSteps=100 from the committed constructor default';
/** Seedless semantic identity of the frozen baseline configuration. */
export const BASELINE_CLASSICAL_CONFIG_SHA256 = sha256(canonicalJson(BASELINE_CLASSICAL_CONFIG));
const classicalCellHash = (seed: number): string =>
  sha256(canonicalJson({ config: BASELINE_CLASSICAL_CONFIG, maxDerivationSteps: 100, seed }));

interface ClassicalPayload { premises: string[]; conclusion: string; level?: number }
function classicalExecutable(payload: unknown): ClassicalPayload | null {
  if (payload === null || typeof payload !== 'object') return null;
  const p = payload as { premises?: unknown; conclusion?: unknown; level?: unknown };
  if (!Array.isArray(p.premises) || p.premises.length === 0 || !p.premises.every((x) => typeof x === 'string')) return null;
  if (typeof p.conclusion !== 'string' || p.conclusion.length === 0) return null;
  if (p.level !== undefined && typeof p.level !== 'number') return null;
  return { premises: [...(p.premises as string[])], conclusion: p.conclusion, level: p.level as number | undefined };
}

// ── gametheory baseline (design §17.3) ────────────────────────────────────────

/** Committed G1 training crib — verbatim the spine-facade conformance crib
 *  (T_ROW / T_COL / T_NONE) + the committed G1_STRICTNESS_FIXTURE game. */
const G1_CRIB_GAMES = Object.freeze([
  { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 4, p1: 1 }, { p0: 6, p1: 2 }], [{ p0: 1, p1: 3 }, { p0: 2, p1: 1 }]] },
  { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 2, p1: 1 }, { p0: 1, p1: 4 }], [{ p0: 1, p1: 2 }, { p0: 2, p1: 5 }]] },
  { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 3, p1: 0 }, { p0: 0, p1: 3 }], [{ p0: 0, p1: 3 }, { p0: 3, p1: 0 }]] },
]);
export const G1_CRIB_SOURCE =
  'tests/spine_facade_conformance.test.ts (R2 training crib, committed @ 4f9c661) + src/domains/gametheory/g0Poses.ts G1_STRICTNESS_FIXTURE';
export const G1_CRIB_SHA256 = sha256(canonicalJson({ source: G1_CRIB_SOURCE, cribGames: G1_CRIB_GAMES }));

/** Reconstructs the G1 earned dominance record from the committed crib —
 *  deterministic; deep-frozen; fresh per scheduled cell. Throws (typed) if
 *  the committed crib no longer yields a unique survivor: that is an
 *  instrument-integrity failure, never repaired. */
export function reconstructG1Pattern(): DominancePatternRecord {
  const disc = discoverDominancePattern([...G1_CRIB_GAMES.map((g) => JSON.parse(JSON.stringify(g))), G1_STRICTNESS_FIXTURE.game]);
  if (!('status' in disc) || disc.status !== 'DISCOVERED_PATTERN_CANDIDATE') {
    throw new Error(`G1 earned-record reconstruction failed from the committed crib (${G1_CRIB_SOURCE}): ${safeErrorText(disc)}`);
  }
  return Object.freeze(disc as DominancePatternRecord);
}

// ── FULL rung-context reconstruction (Sol P6: bind every already-validated
// rung with a deterministic committed context rather than understating
// current capability). Cribs are VERBATIM committed training sets: the
// spine-facade conformance crib (G1), the showcase runner's ladder setup
// (G2/G3B/G4/G5), and the G3A/G3C spike training sets. All embedded games
// are hash-pinned via GT_RECONSTRUCTION_SHA256 below.

export const GT_CRIB_SOURCES =
  'tests/spine_facade_conformance.test.ts R2 (G1 crib) + src/run/showcase_runner.ts gameTheoryLadder (G2/G3B/G4/G5 training sets) + tests/gametheory_g3a_iesds_spike.ts TRAINING + tests/gametheory_g3c_paretotension_spike.ts PARETO_TRAINING/TENSION_TRAINING + src/domains/gametheory/g0Poses.ts G1_STRICTNESS_FIXTURE — all committed @ 4f9c661';

const GT_PD: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 3, p1: 3 }, { p0: 0, p1: 5 }], [{ p0: 5, p1: 0 }, { p0: 1, p1: 1 }]] };
const GT_COORD: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 2, p1: 2 }, { p0: 0, p1: 0 }], [{ p0: 0, p1: 0 }, { p0: 1, p1: 1 }]] };
const GT_NO_PURE: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 1, p1: 0 }, { p0: 0, p1: 1 }], [{ p0: 0, p1: 1 }, { p0: 1, p1: 0 }]] };
const GT_ASYM_MIX: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 5, p1: 1 }, { p0: 0, p1: 2 }], [{ p0: 1, p1: 3 }, { p0: 2, p1: 1 }]] };
const GT_SKEW: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 0, p1: 1 }, { p0: 3, p1: 2 }], [{ p0: 1, p1: 3 }, { p0: 2, p1: 4 }]] };
const GT_TRI: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b', 'c'], ['x']], table: [[{ p0: 5, p1: 1 }], [{ p0: 3, p1: 1 }], [{ p0: 1, p1: 1 }]] };
const GT_CYCLE_PLUS_EQ: NormalFormGame = {
  players: ['R', 'C'], actions: [['a', 'b', 'c'], ['x', 'y', 'z']],
  table: [
    [{ p0: 1, p1: 0 }, { p0: 0, p1: 1 }, { p0: -5, p1: -5 }],
    [{ p0: 0, p1: 1 }, { p0: 1, p1: 0 }, { p0: -5, p1: -5 }],
    [{ p0: -5, p1: -5 }, { p0: -5, p1: -5 }, { p0: 3, p1: 3 }],
  ],
};
const GT_H_MULTI: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b', 'c'], ['x', 'y']], table: [[{ p0: 9, p1: 1 }, { p0: 9, p1: 1 }], [{ p0: 5, p1: 2 }, { p0: 6, p1: 2 }], [{ p0: 1, p1: 3 }, { p0: 2, p1: 3 }]] };
const GT_ALLTIE: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 1, p1: 1 }, { p0: 1, p1: 1 }], [{ p0: 1, p1: 1 }, { p0: 1, p1: 1 }]] };
const GT_WEAKSTRICT: NormalFormGame = { players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']], table: [[{ p0: 1, p1: 1 }, { p0: 0, p1: 0 }], [{ p0: 0, p1: 0 }, { p0: 2, p1: 1 }]] };

/** EVERY game used to reconstruct earned contexts — exported so the corpus
 *  separation check (Sol P6) can refuse any Run-1 pose that reuses a
 *  reconstruction input as a measurement input. */
export const ALL_GT_CRIB_GAMES: ReadonlyArray<NormalFormGame> = Object.freeze([
  ...G1_CRIB_GAMES as unknown as NormalFormGame[], G1_STRICTNESS_FIXTURE.game,
  GT_PD, GT_COORD, GT_NO_PURE, GT_ASYM_MIX, GT_SKEW, GT_TRI, GT_CYCLE_PLUS_EQ,
  GT_H_MULTI, GT_ALLTIE, GT_WEAKSTRICT,
]);
export const GT_RECONSTRUCTION_SHA256 = sha256(canonicalJson({ source: GT_CRIB_SOURCES, cribs: ALL_GT_CRIB_GAMES }));

const cloneGames = (gs: ReadonlyArray<NormalFormGame>): NormalFormGame[] => JSON.parse(JSON.stringify(gs));
const discovered = <T,>(what: string, r: unknown): T => {
  if (r === null || typeof r !== 'object' || !('status' in r) || !String((r as { status: unknown }).status).startsWith('DISCOVERED')) {
    throw new Error(`${what} earned-context reconstruction failed from the committed cribs (${GT_CRIB_SOURCES}): ${safeErrorText(r)}`);
  }
  return Object.freeze(r) as T;
};
const G1_GAMES = (): NormalFormGame[] => cloneGames(G1_CRIB_GAMES as unknown as NormalFormGame[]);
const reconstructG2 = (): BestResponsePatternRecord =>
  discovered('G2', discoverBestResponsePattern(cloneGames([G1_GAMES()[0], G1_STRICTNESS_FIXTURE.game, GT_SKEW, GT_TRI])));
const reconstructG3B = (g2: BestResponsePatternRecord): ProfileClassifierRecord =>
  discovered('G3B', discoverProfileClassifier(cloneGames([G1_GAMES()[0], GT_PD, GT_COORD, G1_STRICTNESS_FIXTURE.game, GT_NO_PURE]), g2));

/** Rungs the observer binds an earned context for — ALL eight validated
 *  rungs reconstruct deterministically from committed cribs (design §17.3
 *  as revised by Sol P6). A known rung OUTSIDE the effective table (e.g. a
 *  director-restricted binding) walls as BLOCKED-earned-context-unavailable. */
const KNOWN_GT_RUNGS = ['G0', 'G1', 'G2', 'G3A', 'G3B', 'G3C', 'G4', 'G5'] as const;
export const RECONSTRUCTIBLE_GT_RUNGS: Readonly<Record<string, () => GameTheoryRungCtx>> = {
  G0: () => ({ rung: 'G0' }),
  G1: () => ({ rung: 'G1', pattern: reconstructG1Pattern() }),
  G2: () => ({ rung: 'G2', pattern: reconstructG2() }),
  G3A: () => ({
    rung: 'G3A', g1Pattern: reconstructG1Pattern(),
    chainPolicy: discovered<ChainPolicyRecord>('G3A', discoverChainPolicy(cloneGames([...G1_GAMES(), G1_STRICTNESS_FIXTURE.game, GT_H_MULTI]), reconstructG1Pattern())),
  }),
  G3B: () => { const g2 = reconstructG2(); return { rung: 'G3B', g2Pattern: g2, classifier: reconstructG3B(g2) }; },
  G3C: () => {
    const g2 = reconstructG2(); const g3b = reconstructG3B(g2);
    return {
      rung: 'G3C', g2Pattern: g2, g3bClassifier: g3b,
      paretoRule: discovered<ParetoRuleRecord>('G3C-pareto', discoverParetoRule(cloneGames([GT_PD, GT_COORD, GT_ALLTIE, GT_WEAKSTRICT]))),
      tensionRule: discovered<TensionRuleRecord>('G3C-tension', discoverTensionRule(cloneGames([GT_PD, GT_COORD, GT_NO_PURE]), g2, g3b)),
    };
  },
  G4: () => {
    const g2 = reconstructG2(); const g3b = reconstructG3B(g2);
    return {
      rung: 'G4', g2Pattern: g2, g3bClassifier: g3b,
      wallClassifier: discovered<WallClassifierRecord>('G4', discoverNoPureWallClassifier(cloneGames([GT_PD, GT_COORD, GT_NO_PURE, GT_CYCLE_PLUS_EQ]), g2, g3b)),
    };
  },
  G5: () => {
    const g2 = reconstructG2(); const g3b = reconstructG3B(g2);
    return {
      rung: 'G5', g2Pattern: g2, g3bClassifier: g3b,
      g4WallClassifier: discovered<WallClassifierRecord>('G4', discoverNoPureWallClassifier(cloneGames([GT_PD, GT_COORD, GT_NO_PURE, GT_CYCLE_PLUS_EQ]), g2, g3b)),
      mixedRule: discovered<MixedRuleRecord>('G5', discoverMixedSupportRule(cloneGames([GT_ASYM_MIX, GT_NO_PURE, GT_COORD, GT_PD]), new Set([0, 1]))),
    };
  },
};

// ── math0 baseline context (design §17.4 — cross-domain routing leg) ──────────

export const MATH0_RECIPE_SOURCE =
  'tests/spine_facade_conformance.test.ts (R3 minimal live context — the spine-runner recipe, committed @ 4f9c661); fresh empty registries per scheduled cell';
export const MATH0_RECIPE_SHA256 = sha256(canonicalJson({
  source: MATH0_RECIPE_SOURCE,
  components: ['FunctionRegistry', 'EarnedVocabularyRegistry', 'EarnedVocabularyRegistry<WhileFoldProgram>', 'SumLawRegistry',
    'DerivativeRegistry', 'licensedBuilderLookup', 'Math0Verifier', 'NumberSystemJudge', 'RationalJudge', 'Math0Discovery'],
}));
function buildMath0BaselineContext(): LiveMathContext {
  const vocab = new EarnedVocabularyRegistry<never>();
  return {
    fnReg: new FunctionRegistry(),
    vocab: vocab as LiveMathContext['vocab'],
    divVocab: new EarnedVocabularyRegistry<WhileFoldProgram>(),
    sumLaws: new SumLawRegistry(),
    dReg: new DerivativeRegistry(),
    builders: licensedBuilderLookup(vocab as never),
    verifier: new Math0Verifier(),
    numJudge: new NumberSystemJudge(),
    ratJudge: new RationalJudge(),
    equationDriver: new Math0Discovery(),
  };
}

// ── record construction ───────────────────────────────────────────────────────

type Category = ObservationRecord['observationCategory'];
const categoryOf = (spineVerdict: string, nativeStatus: string): Category =>
  nativeStatus === MECHANISM_UNAVAILABLE_STATUS ? 'MECHANISM_UNAVAILABLE'
    : spineVerdict === 'solved' ? 'SOLVED_BY_EXISTING_BASELINE'
      : spineVerdict === 'wall' ? 'WALL_FROM_EXISTING_BASELINE'
        : 'UNDECIDED_BY_EXISTING_BASELINE';
const statusOf = (category: Category): string =>
  category === 'SOLVED_BY_EXISTING_BASELINE' ? OBSERVED_SOLVED_STATUS
    : category === 'WALL_FROM_EXISTING_BASELINE' ? OBSERVED_WALL_STATUS
      : category === 'MECHANISM_UNAVAILABLE' ? MECHANISM_UNAVAILABLE_STATUS
        : OBSERVED_UNDECIDED_STATUS;

function record(base: Omit<ObservationRecord, 'candidateEligibility' | 'criterionEligible' | 'observationCategory'>): { status: string; observation: ObservationRecord } {
  const category = categoryOf(base.spineVerdict, base.nativeStatus);
  const observation: ObservationRecord = {
    ...base, observationCategory: category,
    candidateEligibility: 'OBSERVATION_ONLY', criterionEligible: false,
  };
  return { status: statusOf(category), observation };
}

/** An observer-level typed wall (pose-shape / rung / earned-context /
 *  routing / fallback): explicitly observed under the CONDITION context —
 *  native spine walls need none of this (the wrapped exports already
 *  observe during the per-cell hunt capture). */
function observerWall(conditionId: string, poseId: string, seed: number, wallTag: string, witness: Record<string, unknown>): void {
  WallLedger.observe(conditionId, 'run1-observation', { poseId, seed }, { status: wallTag, witness });
}

// ── the baseline observers ────────────────────────────────────────────────────

export const EXISTING_SPINE_BASELINE_OBSERVER_ID = 'existing-spine-baseline-observer';
export const EXISTING_SPINE_ROUTING_OBSERVER_ID = 'existing-spine-routing-observer';

/** Classical baseline: the existing DiscoveryLoop/runRound path through
 *  resolveOnSpine; fresh isolated loop per scheduled cell (keyed by seed);
 *  scheduled seed bound into the frozen committed configuration. */
export function makeClassicalBaselineObserver(conditionId: string): CorpusProvider {
  const loops = new Map<number, DiscoveryLoop>();
  const loopFor = (seed: number): DiscoveryLoop => {
    let loop = loops.get(seed);
    if (loop === undefined) {
      loop = new DiscoveryLoop('classical_logic', { ...BASELINE_CLASSICAL_CONFIG, seed });
      loops.set(seed, loop);
    }
    return loop;
  };
  return {
    providerId: EXISTING_SPINE_BASELINE_OBSERVER_ID, providerVersion: OBSERVER_VERSION, conditionId,
    attempt: async (pose: HuntPose, seed: number) => quiet(async () => {
      const started = Date.now();
      // role-scoped payload discipline: `conclusion` is the goal-directed
      // TASK STATEMENT for an observation baseline (design §17.2); every
      // other answer-bearing key stays banned, and the domain's own
      // committed anti-cheat is applied to the built problem below.
      const leak = assertNoAnswerBearingPayloadScoped(pose.payload, ['conclusion']);
      if (leak) return { status: `POSE-REFUSED: answer-bearing payload key '${leak}'` };
      const executable = classicalExecutable(pose.payload);
      if (executable === null) {
        // goalless / non-executable shape: the goalless forward mechanism is
        // exactly what classical lacks — typed per-pose fallback (§17.2).
        const missingPiece = 'no goalless forward-generation mechanism exists for classical; the goal-directed baseline (DiscoveryLoop.runRound) requires premises: string[] + conclusion: string';
        observerWall(conditionId, pose.id, seed, MECHANISM_UNAVAILABLE_WALL, { conditionId, poseId: pose.id, missingPiece });
        return record({
          conditionId, seed, poseId: pose.id,
          observerId: EXISTING_SPINE_BASELINE_OBSERVER_ID, observerVersion: OBSERVER_VERSION,
          observerClass: 'EXISTING_SPINE_BASELINE_OBSERVER', nativeDomain: 'classical',
          nativeStatus: MECHANISM_UNAVAILABLE_STATUS, spineVerdict: 'not-executed', wallTag: null,
          evidence: boundedEvidence({ missingPiece }),
          contextSource: BASELINE_CLASSICAL_CONFIG_SOURCE, contextHash: classicalCellHash(seed),
          elapsedMs: Date.now() - started,
        });
      }
      const problem = { id: pose.id, premises: executable.premises, conclusion: executable.conclusion, level: executable.level ?? 1 };
      assertNoOracleLeak(problem, `observation pose ${pose.id}`);   // the domain's committed anti-cheat (throws → typed RUN-FAILED)
      const res = await resolveOnSpine({ domain: 'classical', pose: problem, ctx: loopFor(seed) });
      const out = res.outcome;
      const nativeStatus = out.wallTag !== undefined ? out.wallTag : (out.solved ? 'SOLVED-round' : 'UNDECIDED-round');
      const costCounters: Record<string, number> = { candidatesGenerated: out.candidatesGenerated, candidatesVerified: out.candidatesVerified };
      if (typeof out.combinationsAttempted === 'number') costCounters.combinationsAttempted = out.combinationsAttempted;
      if (typeof out.firstGoalReachAt === 'number') costCounters.firstGoalReachAt = out.firstGoalReachAt;
      return record({
        conditionId, seed, poseId: pose.id,
        observerId: EXISTING_SPINE_BASELINE_OBSERVER_ID, observerVersion: OBSERVER_VERSION,
        observerClass: 'EXISTING_SPINE_BASELINE_OBSERVER', nativeDomain: 'classical',
        nativeStatus, spineVerdict: res.verdict, wallTag: res.wallTag,
        evidence: boundedEvidence({ solved: out.solved, newTechniquePromoted: out.newTechniquePromoted, ...(out.techniqueId !== undefined ? { techniqueId: out.techniqueId } : {}), ...(out.wallTag !== undefined ? { wallTag: out.wallTag } : {}) }),
        contextSource: BASELINE_CLASSICAL_CONFIG_SOURCE, contextHash: classicalCellHash(seed),
        elapsedMs: Date.now() - started,
        techniqueEvidence: { newTechniquePromoted: out.newTechniquePromoted, techniqueId: out.techniqueId ?? null },
        costCounters,
      });
    }),
  };
}

/** Gametheory baseline: the existing validated rung handlers through
 *  resolveOnSpine, routed by the pose's DECLARED rung; earned records
 *  reconstructed fresh per cell from committed hash-pinned sources. The
 *  optional `reconstructible` table restricts which rungs bind a context
 *  (a director-restrictable binding); the default is ALL eight validated
 *  rungs — a known rung outside the effective table walls as
 *  BLOCKED-earned-context-unavailable. */
export function makeGametheoryBaselineObserver(
  conditionId: string,
  reconstructible: Readonly<Record<string, () => GameTheoryRungCtx>> = RECONSTRUCTIBLE_GT_RUNGS,
): CorpusProvider {
  const ctxCache = new Map<string, GameTheoryRungCtx>();   // key: `${seed}:${rung}` — fresh per cell
  return {
    providerId: EXISTING_SPINE_BASELINE_OBSERVER_ID, providerVersion: OBSERVER_VERSION, conditionId,
    attempt: async (pose: HuntPose, seed: number) => quiet(async () => {
      const started = Date.now();
      const leak = assertNoAnswerBearingPayloadScoped(pose.payload, []);
      if (leak) return { status: `POSE-REFUSED: answer-bearing payload key '${leak}'` };
      const base = {
        conditionId, seed, poseId: pose.id,
        observerId: EXISTING_SPINE_BASELINE_OBSERVER_ID, observerVersion: OBSERVER_VERSION,
        observerClass: 'EXISTING_SPINE_BASELINE_OBSERVER' as const, nativeDomain: 'gametheory',
        contextSource: GT_CRIB_SOURCES, contextHash: GT_RECONSTRUCTION_SHA256,
      };
      const wallOut = (wallTag: string, witness: Record<string, unknown>, rung?: string) => {
        observerWall(conditionId, pose.id, seed, wallTag, { conditionId, poseId: pose.id, ...witness });
        return record({
          ...base, nativeStatus: wallTag, spineVerdict: 'wall', wallTag,
          evidence: boundedEvidence(witness), elapsedMs: Date.now() - started, ...(rung !== undefined ? { rung } : {}),
        });
      };
      const payload = pose.payload as { rung?: unknown } | null;
      const rung = payload !== null && typeof payload === 'object' ? payload.rung : undefined;
      if (typeof rung !== 'string') {
        return wallOut('BLOCKED-rung-undeclared', { note: 'observation poses must DECLARE their supported rung (design §17.3); routing never guesses' });
      }
      if (!(KNOWN_GT_RUNGS as ReadonlyArray<string>).includes(rung)) {
        return wallOut('BLOCKED-rung-unsupported', { rung, known: [...KNOWN_GT_RUNGS] }, rung);
      }
      const buildCtx = reconstructible[rung];
      if (buildCtx === undefined) {
        return wallOut('BLOCKED-earned-context-unavailable', {
          rung, note: `no committed reconstruction crib bound for ${rung} under the effective binding; reconstructible here: ${Object.keys(reconstructible).join(', ')}`,
        }, rung);
      }
      const key = `${seed}:${rung}`;
      let ctx = ctxCache.get(key);
      if (ctx === undefined) { ctx = buildCtx(); ctxCache.set(key, ctx); }
      const { rung: _dropped, ...spinePayload } = JSON.parse(JSON.stringify(pose.payload)) as Record<string, unknown>;
      const res = await resolveOnSpine({ domain: 'gametheory', pose: spinePayload, ctx });
      const nativeStatus = (res.outcome as { status: string }).status;
      return record({
        ...base, nativeStatus, spineVerdict: res.verdict, wallTag: res.wallTag,
        evidence: boundedEvidence({ status: nativeStatus }), elapsedMs: Date.now() - started, rung,
      });
    }),
  };
}

/** Cross-domain routing observer: domain-tagged poses route through their
 *  ACTUAL domain baseline execution; genuine cross-pack composition requests
 *  wall as missing-shared-representation; routing success is never
 *  represented as cross-domain reasoning or a candidate.
 *  round-10 §26.3 (R10-F3): after routing, every domain-specific leg
 *  receives a FRESH DEEPLY-FROZEN {id, payload} projection — the routing
 *  domain and any routing metadata are NEVER leg-visible. The
 *  `testOnlyLegsOverride` parameter is an EXPLICIT TEST-ONLY injection seam
 *  (K-K3 spies the exact pose a leg receives); production callers never
 *  pass it. */
export function makeCrossDomainRoutingObserver(conditionId: string, testOnlyLegsOverride?: { classical?: CorpusProvider; gametheory?: CorpusProvider }): CorpusProvider {
  const classicalLeg = testOnlyLegsOverride?.classical ?? makeClassicalBaselineObserver(conditionId);
  const gametheoryLeg = testOnlyLegsOverride?.gametheory ?? makeGametheoryBaselineObserver(conditionId);
  const math0Ctxs = new Map<number, LiveMathContext>();
  const math0CtxFor = (seed: number): LiveMathContext => {
    let ctx = math0Ctxs.get(seed);
    if (ctx === undefined) { ctx = buildMath0BaselineContext(); math0Ctxs.set(seed, ctx); }
    return ctx;
  };
  const withRouting = (out: { status: string; observation?: ObservationRecord }, routedDomain: string): { status: string; observation?: ObservationRecord } =>
    out.observation === undefined ? out : {
      status: out.status,
      observation: {
        ...out.observation,
        observerId: EXISTING_SPINE_ROUTING_OBSERVER_ID,
        observerClass: 'EXISTING_SPINE_ROUTING_OBSERVER',
        routing: { routedDomain, routingSucceeded: true, requiredCrossPackRepresentation: false },
      },
    };
  return {
    providerId: EXISTING_SPINE_ROUTING_OBSERVER_ID, providerVersion: OBSERVER_VERSION, conditionId,
    attempt: async (pose: HuntPose, seed: number) => quiet(async () => {
      const started = Date.now();
      const base = {
        conditionId, seed, poseId: pose.id,
        observerId: EXISTING_SPINE_ROUTING_OBSERVER_ID, observerVersion: OBSERVER_VERSION,
        observerClass: 'EXISTING_SPINE_ROUTING_OBSERVER' as const,
        contextSource: MATH0_RECIPE_SOURCE, contextHash: MATH0_RECIPE_SHA256,
      };
      const payload = (pose.payload ?? null) as Record<string, unknown> | null;
      // an explicit cross-pack composition request IS the genuine boundary
      if (payload !== null && typeof payload === 'object' && payload.crossPackComposition !== undefined) {
        const wallTag = 'BLOCKED-missing-shared-representation';
        const witness = {
          requested: payload.crossPackComposition,
          sharedRepresentation: 'MISSING — no typed cross-pack candidate representation exists; multiple packs loaded is not cross-domain discovery',
        };
        observerWall(conditionId, pose.id, seed, wallTag, { conditionId, poseId: pose.id, ...witness });
        return record({
          ...base, nativeDomain: 'cross-domain', nativeStatus: wallTag, spineVerdict: 'wall', wallTag,
          evidence: boundedEvidence(witness), elapsedMs: Date.now() - started,
          routing: { routedDomain: 'cross-domain', routingSucceeded: false, requiredCrossPackRepresentation: true },
        });
      }
      // round-10 §25.4 (R10-4): the ruled envelope's TOP-LEVEL domain is the
      // ONLY routing authority — the payload.domain fallback is REMOVED
      // (payload interiors are never routing input anywhere).
      const tag = (pose as HuntPose & { domain?: unknown }).domain;
      // round-10 §26.3 (R10-F3): ROUTING CONSUMES the domain — every
      // domain-specific leg receives a FRESH DEEPLY-FROZEN {id, payload}
      // projection; domain and any other routing metadata never cross the
      // leg boundary.
      const legPose = (): HuntPose => {
        const clone = (v: unknown): unknown => v === null || typeof v !== 'object' ? v : JSON.parse(JSON.stringify(v));
        const freeze = (v: unknown): unknown => {
          if (v !== null && typeof v === 'object') {
            for (const k of Object.keys(v as object)) freeze((v as Record<string, unknown>)[k]);
            Object.freeze(v);
          }
          return v;
        };
        return freeze({ id: pose.id, payload: clone(pose.payload) }) as HuntPose;
      };
      if (tag === 'classical') return withRouting(await classicalLeg.attempt(legPose(), seed) as { status: string; observation?: ObservationRecord }, 'classical');
      if (tag === 'gametheory') return withRouting(await gametheoryLeg.attempt(legPose(), seed) as { status: string; observation?: ObservationRecord }, 'gametheory');
      if (tag === 'math0') {
        const kind = payload !== null && typeof payload.kind === 'string' ? payload.kind : undefined;
        if (kind === undefined) {
          const missingPiece = 'math0-tagged pose is not LivePose-shaped (no kind); the live spine (solveLivePose) has no execution path for premises-only payloads — the Batch-1 driver is the GOLD mechanism, not an observation baseline';
          observerWall(conditionId, pose.id, seed, MECHANISM_UNAVAILABLE_WALL, { conditionId, poseId: pose.id, missingPiece });
          return record({
            ...base, nativeDomain: 'math0', nativeStatus: MECHANISM_UNAVAILABLE_STATUS, spineVerdict: 'not-executed', wallTag: null,
            evidence: boundedEvidence({ missingPiece }), elapsedMs: Date.now() - started,
            routing: { routedDomain: 'math0', routingSucceeded: true, requiredCrossPackRepresentation: false },
          });
        }
        const livePose = JSON.parse(JSON.stringify(payload)) as LivePose;
        const res = await resolveOnSpine({ domain: 'math0', pose: livePose, ctx: math0CtxFor(seed) });
        const out = res.outcome as { status: string; value?: unknown };
        return record({
          ...base, nativeDomain: 'math0', nativeStatus: out.status, spineVerdict: res.verdict, wallTag: res.wallTag,
          evidence: boundedEvidence({ status: out.status, ...(typeof out.value === 'string' ? { value: out.value } : {}) }),
          elapsedMs: Date.now() - started,
          routing: { routedDomain: 'math0', routingSucceeded: true, requiredCrossPackRepresentation: false },
        });
      }
      const wallTag = 'BLOCKED-unroutable-pose';
      // round-10 §26.3 (R10-F3): the witness names ONLY the ruled top-level
      // routing domain (payload interiors are never routing input).
      const witness = { note: 'no top-level routing domain on the pose; routing never guesses', got: tag ?? null };
      observerWall(conditionId, pose.id, seed, wallTag, { conditionId, poseId: pose.id, ...witness });
      return record({
        ...base, nativeDomain: 'cross-domain', nativeStatus: wallTag, spineVerdict: 'wall', wallTag,
        evidence: boundedEvidence(witness), elapsedMs: Date.now() - started,
        routing: { routedDomain: 'UNROUTED', routingSucceeded: false, requiredCrossPackRepresentation: false },
      });
    }),
  };
}

// ── typed fallback observers (design §9-B — retained, now record-emitting) ────

/** MECHANISM_UNAVAILABLE_OBSERVER: the typed per-pose FALLBACK class. Every
 *  scheduled pose yields ONE typed wall event carrying the EXACT missing
 *  piece, and a completed observation record. NO candidate, ever. */
export function makeMechanismUnavailableObserver(conditionId: string, missingPiece: string): CorpusProvider {
  return {
    providerId: 'mechanism-unavailable-observer', providerVersion: OBSERVER_VERSION, conditionId,
    attempt: async (pose: HuntPose, seed: number) => {
      try {
        const started = Date.now();
        const leak = assertNoAnswerBearingPayloadScoped(pose.payload, []);
        if (leak) return { status: `POSE-REFUSED: answer-bearing payload key '${leak}'` };
        WallLedger.observe(conditionId, 'run1-observation', { poseId: pose.id, seed }, {
          status: MECHANISM_UNAVAILABLE_WALL,
          witness: { conditionId, missingPiece, note: 'preregistered-equivalent mechanism unavailable — valid Option-B observation outcome, not an infrastructure failure' },
        });
        return record({
          conditionId, seed, poseId: pose.id,
          observerId: 'mechanism-unavailable-observer', observerVersion: OBSERVER_VERSION,
          observerClass: 'MECHANISM_UNAVAILABLE_OBSERVER', nativeDomain: conditionId,
          nativeStatus: MECHANISM_UNAVAILABLE_STATUS, spineVerdict: 'not-executed', wallTag: null,
          evidence: boundedEvidence({ missingPiece }),
          contextSource: 'n/a (no execution path)', contextHash: sha256(canonicalJson({ missingPiece })),
          elapsedMs: Date.now() - started,
        });
      } catch (e) {
        // a failure while OBSERVING is an infrastructure failure (typed RUN-FAILED upstream)
        throw new Error(`observation recording failed (${safeErrorText(e)})`);
      }
    },
  };
}

/** Cross-domain fallback variant: reports PACK ROUTING and the
 *  missing-shared-representation boundary as routing EVIDENCE inside the
 *  wall witness. Routing evidence is never cross-domain discovery. */
export function makeCrossDomainRoutingUnavailableObserver(conditionId: string): CorpusProvider {
  return {
    providerId: 'cross-domain-routing-unavailable-observer', providerVersion: OBSERVER_VERSION, conditionId,
    attempt: async (pose: HuntPose, seed: number) => {
      try {
        const started = Date.now();
        const leak = assertNoAnswerBearingPayloadScoped(pose.payload, []);
        if (leak) return { status: `POSE-REFUSED: answer-bearing payload key '${leak}'` };
        // round-10 §25.4 (R10-4): TOP-LEVEL domain only — the
        // payload.domain fallback is REMOVED.
        const d = (pose as HuntPose & { domain?: unknown }).domain;
        const routed = d === 'classical' || d === 'math0' || d === 'gametheory' ? d : 'UNROUTABLE(missing-domain-tag)';
        const missingPiece = 'preregistered-equivalent cross-domain mechanism unavailable; multiple packs loaded is not cross-domain discovery';
        WallLedger.observe(conditionId, 'run1-observation', { poseId: pose.id, seed }, {
          status: MECHANISM_UNAVAILABLE_WALL,
          witness: {
            conditionId,
            routingEvidence: { routedPack: routed, translationBoundary: 'domain-tagged routing only', sharedRepresentation: 'MISSING — no typed cross-pack candidate representation exists' },
            missingPiece,
          },
        });
        return record({
          conditionId, seed, poseId: pose.id,
          observerId: 'cross-domain-routing-unavailable-observer', observerVersion: OBSERVER_VERSION,
          observerClass: 'MECHANISM_UNAVAILABLE_OBSERVER', nativeDomain: 'cross-domain',
          nativeStatus: MECHANISM_UNAVAILABLE_STATUS, spineVerdict: 'not-executed', wallTag: null,
          evidence: boundedEvidence({ missingPiece, routedPack: routed }),
          contextSource: 'n/a (no execution path)', contextHash: sha256(canonicalJson({ missingPiece })),
          elapsedMs: Date.now() - started,
          routing: { routedDomain: String(routed), routingSucceeded: false, requiredCrossPackRepresentation: false },
        });
      } catch (e) {
        throw new Error(`observation recording failed (${safeErrorText(e)})`);
      }
    },
  };
}

// ── the revised per-condition decisions + dispatch (design §17.1) ─────────────

/** REVISED (Sol OPTION-B OBSERVATION REVISION, 2026-07-11): the observation
 *  conditions execute the existing validated live spine; the prior
 *  all-MECHANISM_UNAVAILABLE defaults are WITHDRAWN. The fallback class
 *  remains implemented and legal for poses the spine truly cannot execute. */
export const OBSERVATION_DECISIONS: Readonly<Record<string, {
  observerId: string;
  baseline: string;
  fallback: string;
}>> = {
  classical: {
    observerId: EXISTING_SPINE_BASELINE_OBSERVER_ID,
    baseline: `existing classical spine (DiscoveryLoop.runRound via resolveOnSpine); frozen committed configuration ${BASELINE_CLASSICAL_CONFIG_SOURCE}; fresh isolated loop per cell; scheduled seed bound`,
    fallback: 'typed MECHANISM_UNAVAILABLE per goalless/non-executable pose (no goalless forward mechanism exists for classical)',
  },
  gametheory: {
    observerId: EXISTING_SPINE_BASELINE_OBSERVER_ID,
    baseline: `existing validated rung handlers via resolveOnSpine, routed by the pose's DECLARED rung; ALL EIGHT validated rungs (G0–G5) reconstruct earned contexts fresh per cell from committed cribs (${GT_CRIB_SOURCES}; semantic pin GT_RECONSTRUCTION_SHA256)`,
    fallback: 'precise typed walls for undeclared/unsupported rungs and rungs outside the effective (director-restrictable) binding; MECHANISM_UNAVAILABLE only where no validated path exists',
  },
  'cross-domain': {
    observerId: EXISTING_SPINE_ROUTING_OBSERVER_ID,
    baseline: 'existing shared routing surface: domain-tagged poses execute through their actual domain baselines (provenance preserved); genuine cross-pack composition requests wall as BLOCKED-missing-shared-representation',
    fallback: 'typed unroutable-pose walls for untagged poses; MECHANISM_UNAVAILABLE for routed payloads the live spine cannot execute',
  },
};

/** ONE dispatch surface from the recorded decisions to a constructed
 *  observer — the same surface a future B8 binding (director-owned) would
 *  consult. Never constructs a research-spike generator. */
export function makeObserverForCondition(conditionId: string): CorpusProvider {
  const decision = OBSERVATION_DECISIONS[conditionId];
  if (decision === undefined) throw new Error(`no observation decision recorded for condition '${conditionId}'`);
  switch (decision.observerId) {
    case EXISTING_SPINE_ROUTING_OBSERVER_ID: return makeCrossDomainRoutingObserver(conditionId);
    case EXISTING_SPINE_BASELINE_OBSERVER_ID:
      return conditionId === 'gametheory' ? makeGametheoryBaselineObserver(conditionId) : makeClassicalBaselineObserver(conditionId);
    case 'mechanism-unavailable-observer': return makeMechanismUnavailableObserver(conditionId, decision.fallback);
    default: throw new Error(`unknown observerId '${decision.observerId}' for condition '${conditionId}'`);
  }
}

// ── the CANDIDATE Option-B registry (Sol P5) — INDEPENDENT-VALIDATION ONLY ────
// Production activation remains FORBIDDEN in this lane:
// PRODUCTION_PROVIDER_REGISTRY stays EMPTY/INACTIVE. This registry exists so
// validation can prove the Option-B bindings resolve through the REAL
// bindProviders path (math0's validated candidate mechanism + the two
// baseline observers). The baseline factory dispatches classical vs
// gametheory FROM THE MECHANISM CONDITION RECORD; the routing factory binds
// ONLY cross-domain; anything else is a typed construction refusal (which
// bindProviders converts to a typed bind failure).
export const CANDIDATE_OPTION_B_REGISTRY: ProviderRegistry = new Map<
  string,
  (m: MechanismConditionRecord, c: CorpusConditionRecord) => CorpusProvider
>([
  ['math0-forward-candidate', (m) => {
    if (m.conditionId !== 'math0') throw new Error(`math0-forward-candidate binds ONLY the math0 condition (got '${m.conditionId}')`);
    return makeMath0CandidateProvider(m.conditionId);
  }],
  [EXISTING_SPINE_BASELINE_OBSERVER_ID, (m) => {
    if (m.conditionId === 'classical') return makeClassicalBaselineObserver('classical');
    if (m.conditionId === 'gametheory') return makeGametheoryBaselineObserver('gametheory');
    throw new Error(`existing-spine-baseline-observer binds ONLY classical|gametheory (got '${m.conditionId}')`);
  }],
  [EXISTING_SPINE_ROUTING_OBSERVER_ID, (m) => {
    if (m.conditionId !== 'cross-domain') throw new Error(`existing-spine-routing-observer binds ONLY cross-domain (got '${m.conditionId}')`);
    return makeCrossDomainRoutingObserver('cross-domain');
  }],
]);
