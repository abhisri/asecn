// gametheory/antiSmuggling.ts — the oracle-leak + named-game-routing + probability
// gates, G0 edition. CAPTURE-MODE (2026-07-03, Fable 5; HARDENED same-day per
// Codex G0 validation round 1 — two gate failures closed, see below).
//
// Inherits the math0 livePoses lessons IN FULL, plus the two Codex-G0 seams:
//   · banned-NAME check via the `in` operator per node (full prototype chain,
//     incl. non-enumerable — Object.create({expectedNash: …}) dies)
//   · CODEX G0 SEAM #1 CLOSED: recursion now descends through Reflect.ownKeys
//     across the object's OWN prototype chain — string keys AND symbol keys,
//     enumerable or NOT. The old for..in recursion skipped non-enumerable
//     containers, so a banned field hidden behind Object.defineProperty(…,
//     {enumerable: false}) was never visited. Now it is.
//   · CODEX G0 SEAM #2 CLOSED: forbidden CONSTRUCTOR names (findNash,
//     hardcoded2x2Formula, …) are banned as INPUT FIELDS too — an attached
//     solver is an oracle wearing a toolbelt.
//   · getter traps fail CLOSED: a property whose getter throws is treated as
//     smuggling (family 'oracle', 'unscannable property'), never skipped.
//   · cycle guard (malformed cyclic objects must not hang or crash the gate)
//   · built-in prototypes (Object/Array/Function.prototype) are chain-walk
//     TERMINATORS for recursion — their methods are not user payload — but the
//     `in` banned-name check still sees anything a user shadowed onto them.
//
// Three banned families, three typed outcomes:
//   ORACLE fields (incl. constructor names) → REJECTED-oracle-leak
//   NAMED-GAME routing                      → REJECTED-named-game-routing
//   PROBABILITY-before-G5                   → BLOCKED-probability-before-G5

import { reachableScan } from '../../core/reachableScan';

const ORACLE_FIELDS = [
  'id', 'problemId', 'oracle', 'hint', 'answer', 'solution', 'proof', 'label',
  'expected', 'expectedValid', 'expectedAnswer', 'expectedEquilibrium', 'expectedNash',
  'hasPureNash', 'targetStrategy', 'target', 'solutionConcept', 'groundTruth', 'shortcut',
  // CODEX G0 SEAM #2: forbidden-constructor names as input fields — a field
  // carrying (or naming) a solver IS an oracle:
  // G1 additions (Monday G1 directive forbidden list — gate-strengthening only):
  'expectedDominatedAction', 'expectedDominance', 'findBestResponse', 'solveBestResponse', 'findEquilibrium',
  // CODEX G1 SEAM (round 1): the CURRENT rung's own constructor names — each rung
  // bans its own family, not just future rungs' (the meta-lesson):
  'findDominance', 'solveDominance', 'eliminateDominated', 'findDominatedStrategies',
  // G2 additions (Monday G2 directive forbidden list + the G1 meta-lesson applied
  // ON TIME: G2's OWN constructor/oracle family banned in the same commit it lands):
  'expectedBestResponse', 'expectedBestResponseSet', 'bestResponseOracle', 'expectedBR', 'brAnswer',
  'bestResponses', 'bestResponseSet', 'computeBestResponse', 'discoverBestResponsePattern', 'handleG2Pose', 'argmaxOracle',
  // G3A additions (Monday G3A directive forbidden list + the meta-lesson applied
  // ON TIME: G3A's OWN constructor/oracle family banned in the same commit):
  'expectedEliminationSequence', 'expectedSurvivorGame', 'expectedIESDS', 'iesdsOracle', 'eliminationOracle',
  'findIESDS', 'solveIESDS', 'eliminateStrictlyDominated', 'iteratedEliminationAnswer',
  'handleG3APose', 'discoverChainPolicy', 'runIesdsChain', 'solveSurvivorGame', 'iesdsChain',
  // G3B additions (Monday G3B directive forbidden list + G3B's OWN family ON TIME):
  'expectedPureNash', 'expectedPureEquilibrium', 'expectedProfile', 'expectedProfileSet', 'expectedEquilibriumSet',
  'pureNashOracle', 'equilibriumOracle', 'mutualBestResponseOracle',
  'findPureNash', 'solvePureNash', 'solveEquilibrium', 'findMixedNash',
  'handleG3BPose', 'discoverProfileClassifier', 'findPureMutualBestResponseProfiles', 'pureProfileSet',
  // G3C additions (Monday G3C directive forbidden list + G3C's OWN family ON TIME):
  'expectedParetoFrontier', 'expectedParetoDominance', 'expectedParetoProfile', 'expectedTensionProfile', 'expectedTension',
  'paretoOracle', 'paretoFrontierOracle', 'tensionOracle', 'socialWelfareOracle',
  'findParetoFrontier', 'solvePareto', 'findTension', 'solveTension',
  'handleG3CPose', 'discoverParetoRule', 'discoverTensionRule',
  // G4 additions (Monday G4 directive forbidden list + G4's OWN family ON TIME):
  'expectedNoPureWall', 'expectedCycle', 'expectedPressureGraph', 'expectedMixedStrategy', 'expectedProbability',
  'noPureOracle', 'cycleOracle', 'pressureGraphOracle', 'matchingPenniesOracle',
  'findNoPureWall', 'solveNoPureWall', 'findCycle', 'solveCycle',
  'handleG4Pose', 'discoverNoPureWallClassifier', 'buildPressureGraph', 'findPressureCycle',
  // G5 additions (Monday G5 directive forbidden list + G5's OWN family ON TIME —
  // NOTE: G5's legitimate probability lives ONLY inside typed candidate records
  // whose field names (rowP0/colQ0/num/den) never collide with any banned name;
  // the G0–G4 probability-family walls are NOT weakened):
  'expectedMixedEquilibrium', 'expectedMixedCandidate', 'expectedSupport', 'expectedSupportIndifference', 'expectedDistribution',
  'mixedStrategyOracle', 'mixedEquilibriumOracle', 'supportOracle', 'supportIndifferenceOracle', 'probabilityOracle', 'exactMixedOracle',
  'findMixedEquilibrium', 'solveMixedEquilibrium', 'lpSolver', 'linearProgramOracle',
  'handleG5Pose', 'discoverMixedSupportRule', 'deriveMixedCandidate',
  'findNash', 'solveNash', 'solveMixedNash', 'linearProgramEquilibrium',
  'hardcoded2x2Formula', 'matchingPenniesSolver', 'prisonersDilemmaSolver',
] as const;

const NAMED_GAME_FIELDS = [
  'gameType', 'gameName', 'isPrisonersDilemma', 'isMatchingPennies', 'isChicken',
  'isStagHunt', 'isBattleOfSexes',
] as const;

const PROBABILITY_FIELDS = [
  'probability', 'probabilities', 'mixedStrategy', 'mixed', 'distribution',
  'support', 'expectedPayoff', 'weights',
] as const;

export type GateVerdict =
  | { ok: true }
  | { ok: false; family: 'oracle' | 'named-game' | 'probability'; rejected: string };

// O(1) membership sets over the three families (the walker feeds us each level's
// keys; we test membership — no `in`, so a churning prototype can't hang the check).
const ORACLE_SET: ReadonlySet<PropertyKey> = new Set(ORACLE_FIELDS);
const NAMED_GAME_SET: ReadonlySet<PropertyKey> = new Set(NAMED_GAME_FIELDS);
const PROBABILITY_SET: ReadonlySet<PropertyKey> = new Set(PROBABILITY_FIELDS);

/** Fail-loud structural gate: any banned name ANYWHERE reachable from the input —
 *  nested, array element, symbol-keyed, NON-ENUMERABLE, prototype-inherited, or
 *  carried as a Map/Set entry — is caught before any substrate code sees the input.
 *  Traversal is delegated to the shared `reachableScan` walker (total: throwing
 *  traps, cyclic/churning prototypes, and Weak collections all fail closed to a
 *  typed rejection; honest class-shaped inputs are not over-walked). Only the
 *  banned-name POLICY (the three families, oracle → named-game → probability
 *  precedence) lives here — the walker is traversal only. */
export function scanForbiddenFields(input: unknown): GateVerdict {
  const stop = reachableScan<{ family: 'oracle' | 'named-game' | 'probability'; rejected: string }>(input, {
    onKeys: (keys, path) => {
      for (const k of keys) if (ORACLE_SET.has(k)) return { family: 'oracle', rejected: `${path}.${String(k)}` };
      for (const k of keys) if (NAMED_GAME_SET.has(k)) return { family: 'named-game', rejected: `${path}.${String(k)}` };
      for (const k of keys) if (PROBABILITY_SET.has(k)) return { family: 'probability', rejected: `${path}.${String(k)}` };
      return null;
    },
  });
  if (stop === null) return { ok: true };
  if (stop.kind === 'unscannable') return { ok: false, family: 'oracle', rejected: `${stop.path} (unscannable: ${stop.reason} — fail closed)` };
  return { ok: false, family: stop.detail.family, rejected: stop.detail.rejected };
}

/** Decimal wall: G0 payoffs are exact integers; any non-integer numeric anywhere
 *  in a payoff position is a malformed game (and a decimal PROBABILITY simply has
 *  no place to live — the probability fields are banned above).
 *  MAGNITUDE BELT (ledger #12, cross-rung hardening 2026-07-05): "exact" now
 *  also means SAFE — |n| ≤ 2^53−1. Above that bound a JS double is an ambiguous
 *  INPUT (Number.isInteger(2^53+2) is true, but the intended integer may not be
 *  representable — the corruption predates any arithmetic), so integer-shaped
 *  unsafe values fail CLOSED at the substrate, before any semantic verdict.
 *  This is the ladder-wide gate the G5 Codex overflow class pointed at; G5's
 *  own BigInt lane keeps its additional internal 'unsafe' typing for derived
 *  terms (swings/canonical parts) that exceed record range. */
export const isExactInt = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && Number.isInteger(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER;
