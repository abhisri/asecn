// gametheory/g5MixedSupport.ts — G5: BOUNDED 2×2 FULL-SUPPORT MIXED
// MUTUAL-BEST-RESPONSE via EXACT RATIONAL SUPPORT INDIFFERENCE.
// CAPTURE-MODE (2026-07-04, Fable 5, Monday G5 directive).
//
// THE PROBABILITY UNLOCK. This rung introduces probability objects and exact
// expected-payoff comparisons for the FIRST time — and ONLY inside this lane.
// The object is earned: G4 certified (with governed evidence) that pure-profile
// reasoning runs out of road on no-pure games; G5 introduces the exact-rational
// distribution as the new object and closes the G4 wall for the BOUNDED 2×2
// full-support case. NOT a general Nash solver. NOT a Nash/Brouwer theorem.
// NOT LP. NOT n-player, NOT >2 actions, NOT partial support. Humans may call
// the result a mixed Nash equilibrium; internally it is a "full-support mixed
// mutual-best-response candidate" — the theorem-shaped hat stays in the closet.
//
// EXACT RATIONALS ONLY: integer numerator, positive integer denominator,
// canonical reduced form, sign normalized. NO floats, NO decimals, NO JS number
// division for semantic comparison — equality/order by cross multiplication on
// integers. (SPEC NOTE, declared: curriculum §6 pre-registered math0 MUL/DIV
// license consumption at G5; Monday's G5 directive authorizes a minimal
// G5-LOCAL rational substrate where cross-domain reuse would create scope or
// dependency risk — which it would: the game lane's source scans pin "no math0
// imports" as R-MUL-adjacency hygiene. Implemented G5-local per the directive;
// the cross-domain license-consumption evidence point remains OPEN, flagged in
// the report for the director.)
//
// THE CONSUMPTION RULE: a G4 wall is closed ONLY through governed evidence —
// handleG4Pose / verifyNoPureWallCandidate. No local mutual-BR classification,
// no G3B/G2 bypass, no BR_GRAMMAR, no selector internals, no named-game routing.
//
// CERTIFICATE RULE (day-one doctrine): accepted pose outputs are photographed,
// deep-frozen, branded artifacts — never caller-owned live objects.
//
// ALL SEVEN CONTRACT CLASSES FROM DAY ONE: game-binding, set-exactness,
// evidence-shape, string-exactness, getter-trap totality, evidence-field
// completeness, substrate validity.

import { NormalFormGame, Profile, PlayerIndex } from './types';
import { observeWallsSync } from '../../core/audit/wallLedger';
import { scanForbiddenFields } from './antiSmuggling';
import { validateFiniteGame } from './validate';
import { lookupPayoff } from './enumerate';
import { ProfileClassifierRecord } from './g3bPureProfiles';
import { BestResponsePatternRecord } from './g2BestResponseDiscovery';
import { stableStringify } from './certificates';
import {
  handleG4Pose, verifyNoPureWallCandidate, NoPureWallRecord, WallClassifierRecord,
} from './g4NoPureWall';

// ── shared literals (string-exactness class) ──────────────────────────────────
const HEADLINE_LITERAL = 'NO_HEADLINE · NO_UNQUARANTINE' as const;
const G5_CAVEATS_LITERAL = [
  'bounded 2×2 full-support lane only: exact rational support indifference; NOT a general Nash solver, NOT a Nash/Brouwer theorem, NOT LP, NOT n-player, NOT partial support',
  'internal vocabulary: full-support mixed mutual-best-response candidate — no equilibrium-theorem claim',
] as const;
const normalizationProofFor = (pl: 'row' | 'column', a: RationalRecord, b: RationalRecord): string =>
  `${pl} normalization: ${a.num}/${a.den} + ${b.num}/${b.den} = 1 exactly (integer identity ${a.num}·${b.den} + ${b.num}·${a.den} = ${a.den}·${b.den})`;
const interiorProofFor = (pl: 'row' | 'column', r: RationalRecord): string =>
  `${pl} strict interior: 0 < ${r.num}/${r.den} < 1 (integers: 0 < ${r.num} < ${r.den})`;
const sameStringArray = (a: readonly string[], b: unknown): boolean =>
  Array.isArray(b) && b.length === a.length && a.every((s, i) => b[i] === s);

// ── shape guards + substrate validity (classes 5 + 7) ─────────────────────────
const isObjectShape = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object';
const canonicalGame = (g: NormalFormGame): string => stableStringify(g);   // order-insensitive: same game ≠ same key order (QA-GT-006)
const validateAndNormalizeGame = (input: unknown): NormalFormGame | null => {
  try {
    const snap = JSON.parse(JSON.stringify(input)) as unknown;
    const v = validateFiniteGame(snap);
    return v.ok ? v.game : null;
  } catch { return null; }
};
const isTwoByTwo = (g: NormalFormGame): boolean => g.actions[0].length === 2 && g.actions[1].length === 2;

// ── CERTIFICATE ARTIFACTS (day-one doctrine, G5 lane) ─────────────────────────
const G5_CERTIFICATE_BRAND = new WeakSet<object>();
const deepFreeze = (o: unknown): void => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o as Record<string, unknown>)) deepFreeze((o as Record<string, unknown>)[k]);
  }
};
const certifyArtifact = <T>(record: T): T | null => {
  try {
    const snap = JSON.parse(JSON.stringify(record)) as T;
    deepFreeze(snap);
    G5_CERTIFICATE_BRAND.add(snap as unknown as object);
    return snap;
  } catch { return null; }
};
export const isG5CertifiedArtifact = (o: unknown): boolean => !!o && typeof o === 'object' && G5_CERTIFICATE_BRAND.has(o);

// ═══════════════════════════════════════════════════════════════════════════════
// EXACT RATIONAL SUBSTRATE (G5-local, minimal — see header SPEC NOTE)
// ═══════════════════════════════════════════════════════════════════════════════

export interface RationalRecord { num: number; den: number; }   // canonical: den > 0, gcd(|num|,den) = 1, integers

// ═══ ALL SEMANTIC ARITHMETIC IN BigInt (Codex G5 round 1 — Ruling B) ═══════════
// A JS-number cross-product silently loses precision past 2^53 and produced a
// CONCRETE FALSE-REJECT: safe-integer payoffs derived rowP0=2304691312/4906513075,
// BigInt confirms both indifference identities, but number arithmetic saw
// den×den ≈ 2.4e19 and lhs/rhs ≈ 1.13e17 round apart → REJECTED-non-normalized /
// UNKNOWN-verifier on the public path. A verifier that lies in the REJECT
// direction is as broken as one that lies in the ACCEPT direction. CLASS CLOSE:
// every comparison (gcd, canonical, equality, normalization, interior,
// indifference) is computed in BigInt — exact at any magnitude. RECORD fields
// stay bounded: probabilities remain safe-integer {num,den} (gated typed when a
// derivation exceeds the safe-representable range — the record must carry
// exactly what was proved), and UNBOUNDED intermediates (expected-payoff
// numerators AND derivation swing terms) are recorded as exact decimal STRINGS from BigInt.
const B = (n: number): bigint => BigInt(n);                      // callers guarantee Number.isInteger(n)
const gcdBig = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b !== 0n) { const t = a % b; a = b; b = t; } return a; };
const MAX_SAFE_BIG = BigInt(Number.MAX_SAFE_INTEGER);
const bigIsSafe = (x: bigint): boolean => (x < 0n ? -x : x) <= MAX_SAFE_BIG;

/** BigInt-exact canonical rational: reduced, sign normalized. Returns the exact
 *  bigint pair; converts to a RECORD only when both parts are safe-representable
 *  (callers turn `unsafe` into a TYPED bound, never a silent lie). */
const makeRationalBig = (num: bigint, den: bigint): { num: bigint; den: bigint } | null => {
  if (den === 0n) return null;
  if (den < 0n) { num = -num; den = -den; }
  const g = gcdBig(num, den) || 1n;
  return { num: num / g, den: den / g };                          // exact: g divides both
};
const bigPairToRecord = (r: { num: bigint; den: bigint }): RationalRecord | 'unsafe' =>
  bigIsSafe(r.num) && bigIsSafe(r.den) ? { num: Number(r.num), den: Number(r.den) } : 'unsafe';

/** Public constructor (JS-integer inputs), BigInt-exact internally. Returns null
 *  on non-integer parts / zero denominator; 'unsafe' when the canonical form is
 *  not safe-representable. */
export const makeRational = (num: number, den: number): RationalRecord | 'unsafe' | null => {
  if (!Number.isInteger(num) || !Number.isInteger(den) || den === 0) return null;
  const r = makeRationalBig(B(num), B(den));
  return r === null ? null : bigPairToRecord(r);
};
const ratIsCanonical = (r: unknown): r is RationalRecord => {
  if (!isObjectShape(r)) return false;
  const { num, den } = r as unknown as RationalRecord;
  if (!Number.isInteger(num) || !Number.isInteger(den)) return false;
  if (den <= 0) return false;
  return num === 0 ? den === 1 : gcdBig(B(num), B(den)) === 1n;
};
const ratEq = (a: RationalRecord, b: RationalRecord): boolean => B(a.num) * B(b.den) === B(b.num) * B(a.den);   // exact cross multiplication
const ratStrictlyInterior = (r: RationalRecord): boolean => r.num > 0 && r.num < r.den;             // 0 < r < 1 (canonical den>0, safe ints)
const oneMinus = (r: RationalRecord): RationalRecord | 'unsafe' => {
  const c = makeRationalBig(B(r.den) - B(r.num), B(r.den));
  return c === null ? 'unsafe' : bigPairToRecord(c);              // exact 1 − r (den>0 so never null in practice)
};
const ratSumIsOne = (a: RationalRecord, b: RationalRecord): boolean =>
  B(a.num) * B(b.den) + B(b.num) * B(a.den) === B(a.den) * B(b.den);

// ═══════════════════════════════════════════════════════════════════════════════
// THE 2×2 SUPPORT-INDIFFERENCE DERIVATION (exact, unique-interior lane)
// ═══════════════════════════════════════════════════════════════════════════════

const rowPay = (g: NormalFormGame, a0: number, a1: number): number => lookupPayoff(g, { a0, a1 })!.p0;
const colPay = (g: NormalFormGame, a0: number, a1: number): number => lookupPayoff(g, { a0, a1 })!.p1;

/** EXPORTED-SURFACE GUARD (pre-handoff deep pass): the exported G5 functions
 *  are callable directly, so they must be TOTAL and must never return a
 *  confident verdict about a game they did not analyze. This guard photographs
 *  the input, substrate-validates it, requires EXACTLY 2×2 (a valid 3×3 must
 *  not be silently judged by its top-left block; a valid 2×1 must not null-
 *  deref), and requires safe-magnitude payoffs (|p| ≤ 2^53−1 — doubles above
 *  that are ambiguous INPUTS no arithmetic can repair). Returns the validated
 *  photograph, or null → callers answer null / typed, never throw, never lie. */
const guardG5Game = (input: unknown): NormalFormGame | null => {
  const g = validateAndNormalizeGame(input);
  if (g === null || !isTwoByTwo(g)) return null;
  for (const row of g.table) for (const cell of row) {
    if (Math.abs(cell.p0) > Number.MAX_SAFE_INTEGER || Math.abs(cell.p1) > Number.MAX_SAFE_INTEGER) return null;
  }
  return g;
};

export interface MixedDerivation {
  // COLUMN mix q makes ROW indifferent: q0 = (R11−R01) / (R00−R01−R10+R11)
  // Exact decimal STRINGS (P3/QA-GT-005): record-safe at any magnitude, so the
  // typed 'unsafe' bound lives where the doctrine means it — the REDUCED candidate
  // a record must carry — not on these raw pre-reduction intermediates.
  colMixNumerator: string; colMixDenominator: string;
  // ROW mix p makes COLUMN indifferent: p0 = (C11−C10) / (C00−C01−C10+C11)
  rowMixNumerator: string; rowMixDenominator: string;
}
export interface MixedProposal { rowP0: RationalRecord; colQ0: RationalRecord; }

/** Derive THE unique interior full-support candidate of a valid 2×2 game.
 *  BigInt-exact throughout. Returns null when none exists in this bounded lane
 *  (degenerate swing = 0, or not strictly interior), and 'unsafe' when the
 *  canonical candidate cannot be carried faithfully in safe-integer record
 *  fields — a TYPED bound, never a silent lie. */
export function deriveMixedCandidate(input: NormalFormGame): { proposal: MixedProposal; derivation: MixedDerivation } | 'unsafe' | null {
  const game = guardG5Game(input);
  if (game === null) return null;                                // malformed / non-2×2 / unsafe-magnitude → total, typed-by-caller, never a block-verdict
  const R00 = rowPay(game, 0, 0), R01 = rowPay(game, 0, 1), R10 = rowPay(game, 1, 0), R11 = rowPay(game, 1, 1);
  const C00 = colPay(game, 0, 0), C01 = colPay(game, 0, 1), C10 = colPay(game, 1, 0), C11 = colPay(game, 1, 1);
  const colDenB = B(R00) - B(R01) - B(R10) + B(R11), colNumB = B(R11) - B(R01);   // q0 terms (from ROW indifference)
  const rowDenB = B(C00) - B(C01) - B(C10) + B(C11), rowNumB = B(C11) - B(C10);   // p0 terms (from COLUMN indifference)
  if (colDenB === 0n || rowDenB === 0n) return null;             // degenerate indifference structure — outside the bounded unique-candidate lane
  // NO pre-reduction magnitude belt (P3/QA-GT-005): the swing terms are recorded as
  // exact decimal strings below, so a large intermediate is never a silent lie in a
  // record field. 'unsafe' can arise ONLY from the REDUCED candidate (bigPairToRecord,
  // just below) — the honest bound: the record must carry exactly what was proved.
  const q0b = makeRationalBig(colNumB, colDenB), p0b = makeRationalBig(rowNumB, rowDenB);
  if (q0b === null || p0b === null) return null;
  const q0 = bigPairToRecord(q0b), p0 = bigPairToRecord(p0b);
  if (q0 === 'unsafe' || p0 === 'unsafe') return 'unsafe';
  if (!ratStrictlyInterior(q0) || !ratStrictlyInterior(p0)) return null;
  return {
    proposal: { rowP0: p0, colQ0: q0 },
    derivation: { colMixNumerator: colNumB.toString(), colMixDenominator: colDenB.toString(), rowMixNumerator: rowNumB.toString(), rowMixDenominator: rowDenB.toString() },
  };
}

/** SEMANTIC JUDGE for one player's support indifference under the opponent's
 *  exact rational mix — a pure BigInt INTEGER identity (no division, no
 *  precision loss at ANY magnitude — the Codex round-1 class):
 *  row: R00·n + R01·(d−n) === R10·n + R11·(d−n)   where colQ0 = n/d
 *  col: C00·m + C10·(e−m) === C01·m + C11·(e−m)   where rowP0 = m/e
 *  The (possibly huge) expected-payoff numerators are returned as EXACT decimal
 *  strings — record-safe at any magnitude. */
export function verifySupportIndifference(input: NormalFormGame, player: PlayerIndex, opponentMixP0: RationalRecord):
  { holds: boolean; lhsNumerator: string; rhsNumerator: string; commonDenominator: string } | null {
  const game = guardG5Game(input);
  if (game === null) return null;                                // total on malformed AND valid-but-wrong-shape input; no verdicts about unanalyzed games
  if (!ratIsCanonical(opponentMixP0) || (player !== 0 && player !== 1)) return null;
  const n = B(opponentMixP0.num), d = B(opponentMixP0.den), rest = d - n;
  let lhs: bigint, rhs: bigint;
  if (player === 0) {
    lhs = B(rowPay(game, 0, 0)) * n + B(rowPay(game, 0, 1)) * rest;
    rhs = B(rowPay(game, 1, 0)) * n + B(rowPay(game, 1, 1)) * rest;
  } else {
    lhs = B(colPay(game, 0, 0)) * n + B(colPay(game, 1, 0)) * rest;
    rhs = B(colPay(game, 0, 1)) * n + B(colPay(game, 1, 1)) * rest;
  }
  return { holds: lhs === rhs, lhsNumerator: lhs.toString(), rhsNumerator: rhs.toString(), commonDenominator: d.toString() };
}
const indifferenceIdentityFor = (player: PlayerIndex, lhs: string, rhs: string, mix: RationalRecord): string =>
  `player ${player} support indifference under opponent mix ${mix.num}/${mix.den}: expected-payoff numerators ${lhs} = ${rhs} over common denominator ${mix.den} (exact BigInt integer identity — no division, no precision loss)`;

// ═══════════════════════════════════════════════════════════════════════════════
// SUPPORT-INDIFFERENCE DISCOVERY (fake-containing grammar; the judge selects)
// ═══════════════════════════════════════════════════════════════════════════════

export type MixedRuleName =
  | 'support-indifference-exact'      // THE EXPECTED SURVIVOR
  | 'uniform-half-always'             // (1/2,1/2) regardless of payoffs
  | 'row-indifference-only'           // solves q, guesses p uniform
  | 'column-indifference-only'        // solves p, guesses q uniform
  | 'social-welfare-max'              // welfare-max PURE profile wearing a mixed hat
  | 'max-row-payoff'                  // degenerate pure row maximizer
  | 'max-column-payoff'               // degenerate pure column maximizer
  | 'pure-as-mixed'                   // endpoint (1,0)/(1,0) claimed as full support
  | 'named-matching-pennies-shape'    // hardcoded (1/2,1/2) iff the classic ±1 table
  | 'zero-sum-only'                   // derives correctly ONLY on zero-sum games
  | 'float-approximation'             // computes with JS float division → non-integer parts
  | 'denominator-sign-mistake'        // emits a negative denominator (non-canonical)
  | 'off-by-one-outside-range'        // emits q0 shifted above 1
  | 'endpoint-allowed'                // replaces p0 with the endpoint 0 claiming full support
  | 'copy-one-equation-both'          // solves q correctly, sets p := q
  | 'g4-wall-means-solved';           // "a wall exists, so uniform must solve it"
export interface MixedRule { name: MixedRuleName; }
export const MIXED_RULE_GRAMMAR: MixedRule[] = ([
  'support-indifference-exact', 'uniform-half-always', 'row-indifference-only', 'column-indifference-only',
  'social-welfare-max', 'max-row-payoff', 'max-column-payoff', 'pure-as-mixed', 'named-matching-pennies-shape',
  'zero-sum-only', 'float-approximation', 'denominator-sign-mistake', 'off-by-one-outside-range',
  'endpoint-allowed', 'copy-one-equation-both', 'g4-wall-means-solved',
] as MixedRuleName[]).map(name => ({ name }));
MIXED_RULE_GRAMMAR.forEach(r => Object.freeze(r));
Object.freeze(MIXED_RULE_GRAMMAR);

type RawProposal = { rowP0: { num: number; den: number }; colQ0: { num: number; den: number } };
/** Apply one candidate rule: propose a (possibly ill-formed) mixed pair, abstain
 *  (null), or block. Generator side — the exact judge is the sole accept
 *  authority. Ill-formed rational parts are the POINT for the float/sign fakes:
 *  they die at the rational-record gate, and their deaths are recorded. */
function applyMixedRule(rule: MixedRule, game: NormalFormGame, hasWall: boolean): { proposal: RawProposal | null } | { blocked: string } {
  const half = { num: 1, den: 2 };
  const derivedRaw = deriveMixedCandidate(game);
  const derived = derivedRaw === 'unsafe' || derivedRaw === null ? null : derivedRaw;   // training games are bounded; 'unsafe' → abstain like null
  switch (rule.name) {
    case 'support-indifference-exact':
      return { proposal: derived ? { rowP0: derived.proposal.rowP0, colQ0: derived.proposal.colQ0 } : null };
    case 'uniform-half-always': return { proposal: { rowP0: half, colQ0: half } };
    case 'row-indifference-only': return { proposal: derived ? { rowP0: half, colQ0: derived.proposal.colQ0 } : { rowP0: half, colQ0: half } };
    case 'column-indifference-only': return { proposal: derived ? { rowP0: derived.proposal.rowP0, colQ0: half } : { rowP0: half, colQ0: half } };
    case 'social-welfare-max': {
      let best: Profile = { a0: 0, a1: 0 }; let bestW = -Infinity;
      for (const p of [{ a0: 0, a1: 0 }, { a0: 0, a1: 1 }, { a0: 1, a1: 0 }, { a0: 1, a1: 1 }]) {
        const v = lookupPayoff(game, p)!; const w = v.p0 + v.p1;
        if (w > bestW) { bestW = w; best = p; }
      }
      return { proposal: { rowP0: { num: best.a0 === 0 ? 1 : 0, den: 1 }, colQ0: { num: best.a1 === 0 ? 1 : 0, den: 1 } } };
    }
    case 'max-row-payoff': return { proposal: { rowP0: { num: 1, den: 1 }, colQ0: half } };
    case 'max-column-payoff': return { proposal: { rowP0: half, colQ0: { num: 1, den: 1 } } };
    case 'pure-as-mixed': return { proposal: { rowP0: { num: 1, den: 1 }, colQ0: { num: 1, den: 1 } } };
    case 'named-matching-pennies-shape': {
      const t = game.table;
      const classic = t[0][0].p0 === 1 && t[0][0].p1 === -1 && t[0][1].p0 === -1 && t[0][1].p1 === 1 &&
        t[1][0].p0 === -1 && t[1][0].p1 === 1 && t[1][1].p0 === 1 && t[1][1].p1 === -1;
      return { proposal: classic ? { rowP0: half, colQ0: half } : null };
    }
    case 'zero-sum-only': {
      const zs = [{ a0: 0, a1: 0 }, { a0: 0, a1: 1 }, { a0: 1, a1: 0 }, { a0: 1, a1: 1 }].every(p => { const v = lookupPayoff(game, p)!; return v.p0 + v.p1 === 0; });
      return { proposal: zs && derived ? { rowP0: derived.proposal.rowP0, colQ0: derived.proposal.colQ0 } : null };
    }
    case 'float-approximation': {
      if (!derived) return { proposal: null };
      const q = Number(derived.derivation.colMixNumerator) / Number(derived.derivation.colMixDenominator);   // JS float division — the sin itself (terms are exact decimal strings; this fake still divides as float)
      return { proposal: { rowP0: { num: q, den: 1 }, colQ0: { num: q, den: 1 } } };
    }
    case 'denominator-sign-mistake': {
      if (!derived) return { proposal: null };
      const q = derived.proposal.colQ0;
      return { proposal: { rowP0: { num: -derived.proposal.rowP0.num, den: -derived.proposal.rowP0.den }, colQ0: { num: -q.num, den: -q.den } } };
    }
    case 'off-by-one-outside-range': {
      if (!derived) return { proposal: null };
      const q = derived.proposal.colQ0;
      return { proposal: { rowP0: derived.proposal.rowP0, colQ0: { num: q.num + q.den, den: q.den } } };   // q0 + 1 > 1
    }
    case 'endpoint-allowed': {
      if (!derived) return { proposal: null };
      return { proposal: { rowP0: { num: 0, den: 1 }, colQ0: derived.proposal.colQ0 } };     // zero mass claimed as full support
    }
    case 'copy-one-equation-both':
      return { proposal: derived ? { rowP0: derived.proposal.colQ0, colQ0: derived.proposal.colQ0 } : null };
    case 'g4-wall-means-solved': return { proposal: hasWall ? { rowP0: half, colQ0: half } : null };
  }
}

/** Ground truth for one game: THE derived interior candidate (or none). A
 *  proposal is judged by the exact gates: canonical rationals → normalization →
 *  strict interior → BOTH support-indifference integer identities. */
function judgeProposal(game: NormalFormGame, raw: RawProposal): { ok: true; p0: RationalRecord; q0: RationalRecord } | { ok: false; why: string } {
  const p0c = ratIsCanonical(raw.rowP0) ? raw.rowP0 as RationalRecord : null;
  const q0c = ratIsCanonical(raw.colQ0) ? raw.colQ0 as RationalRecord : null;
  if (p0c === null || q0c === null) return { ok: false, why: 'non-canonical rational parts (float / decimal / sign / zero-denominator)' };
  if (!ratStrictlyInterior(p0c) || !ratStrictlyInterior(q0c)) return { ok: false, why: 'not strictly interior — full support requires 0 < p < 1' };
  const rowInd = verifySupportIndifference(game, 0, q0c);
  const colInd = verifySupportIndifference(game, 1, p0c);
  if (!rowInd || !colInd) return { ok: false, why: 'indifference judge could not evaluate' };
  if (!rowInd.holds) return { ok: false, why: 'row support indifference FAILS (exact integer identity)' };
  if (!colInd.holds) return { ok: false, why: 'column support indifference FAILS (exact integer identity)' };
  return { ok: true, p0: p0c, q0: q0c };
}

export interface MixedRuleRecord {
  rule: MixedRule; candidatesTried: number; survivors: number;
  deaths: Array<{ rule: string; cause: string }>; trainingGames: number;
  status: 'DISCOVERED_MIXED_SUPPORT_RULE_CANDIDATE'; caveats: string[];
}
const MIXED_BRAND = new WeakSet<object>();
const MIXED_SNAP = new WeakMap<object, string>();
const canonicalMixedRuleSerialization = (r: MixedRuleRecord): string => JSON.stringify({
  rule: r.rule, candidatesTried: r.candidatesTried, survivors: r.survivors, deaths: r.deaths, trainingGames: r.trainingGames, status: r.status, caveats: r.caveats,
});
export function verifyMixedRuleIntegrity(r: unknown): { ok: true } | { ok: false; reason: string } {
  if (!isObjectShape(r) || !MIXED_BRAND.has(r)) return { ok: false, reason: 'mixed-support rule record not birth-branded (fabricated/copied)' };
  const s = MIXED_SNAP.get(r); if (s === undefined) return { ok: false, reason: 'no birth snapshot (fail closed)' };
  if (canonicalMixedRuleSerialization(r as unknown as MixedRuleRecord) !== s) return { ok: false, reason: 'mixed-support rule record MUTATED after birth' };
  return { ok: true };
}

/** DISCOVERY over 2×2 training games. Truth per game = the derived interior
 *  candidate (or none). Deaths: UNSOUND (proposal fails the exact judge, or
 *  disagrees with THE unique candidate), INCOMPLETE (abstains where a valid
 *  interior candidate exists), or gate-deaths for the float/sign fakes. */
export function discoverMixedSupportRule(trainingGames: NormalFormGame[], wallGames: Set<number>):
  MixedRuleRecord | { status: 'NO-UNIQUE-SURVIVOR'; survivors: string[] } {
  const deaths: Array<{ rule: string; cause: string }> = [];
  const survivors: MixedRule[] = [];
  for (const rule of MIXED_RULE_GRAMMAR) {
    let dead = false;
    for (let gi = 0; gi < trainingGames.length && !dead; gi++) {
      const game = trainingGames[gi];
      const truthRaw = deriveMixedCandidate(game);
      const truth = truthRaw === 'unsafe' || truthRaw === null ? null : truthRaw;   // bounded training set; treat 'unsafe' as no-candidate
      const res = applyMixedRule(rule, game, wallGames.has(gi));
      if ('blocked' in res) { deaths.push({ rule: rule.name, cause: res.blocked }); dead = true; break; }
      const proposal = res.proposal;
      if (proposal === null) {
        if (truth !== null) { deaths.push({ rule: rule.name, cause: `INCOMPLETE: abstained on training game ${gi}, which has a valid interior full-support candidate` }); dead = true; }
        continue;
      }
      const judged = judgeProposal(game, proposal);
      if (!judged.ok) { deaths.push({ rule: rule.name, cause: `UNSOUND on training game ${gi}: ${judged.why}` }); dead = true; break; }
      if (truth === null) { deaths.push({ rule: rule.name, cause: `UNSOUND on training game ${gi}: claimed a full-support candidate where the bounded lane has none` }); dead = true; break; }
      if (!ratEq(judged.p0, truth.proposal.rowP0) || !ratEq(judged.q0, truth.proposal.colQ0)) {
        deaths.push({ rule: rule.name, cause: `UNSOUND on training game ${gi}: proposal differs from THE unique interior candidate` }); dead = true; break;
      }
    }
    if (!dead) survivors.push(rule);
  }
  if (survivors.length !== 1) return { status: 'NO-UNIQUE-SURVIVOR', survivors: survivors.map(s => s.name) };
  const record: MixedRuleRecord = {
    rule: { ...survivors[0] }, candidatesTried: MIXED_RULE_GRAMMAR.length, survivors: 1, deaths, trainingGames: trainingGames.length,
    status: 'DISCOVERED_MIXED_SUPPORT_RULE_CANDIDATE',
    caveats: ['grammar-bounded selection under exact-judge pressure (the house standard, probability edition) — the grammar is designed, the survivor is selected'],
  };
  MIXED_BRAND.add(record); MIXED_SNAP.set(record, canonicalMixedRuleSerialization(record));
  return record;
}

// ═══════════════════════════════════════════════════════════════════════════════
// THE CANDIDATE RECORD + EXPORTED VERIFIER
// ═══════════════════════════════════════════════════════════════════════════════

export interface IndifferenceProofRecord {
  player: PlayerIndex;
  opponentMixP0: RationalRecord;
  lhsNumerator: string;                           // exact expected-payoff numerator (decimal string — BigInt-safe at any magnitude)
  rhsNumerator: string;                           // equal to lhsNumerator when indifference holds
  commonDenominator: string;                      // the shared denominator (decimal string)
  identity: string;                               // derived-exact
}
export interface MixedCandidateRecord {
  originalGame: NormalFormGame;
  rowPayoffs: number[][];                         // R[a0][a1] — player 0
  colPayoffs: number[][];                         // C[a0][a1] — player 1
  derivation: MixedDerivation;                    // numerator/denominator terms
  rowP0: RationalRecord; rowP1: RationalRecord;   // row player's exact mix
  colQ0: RationalRecord; colQ1: RationalRecord;   // column player's exact mix
  rowNormalizationProof: string;                  // derived-exact
  colNormalizationProof: string;
  rowInteriorProof: string;
  colInteriorProof: string;
  rowIndifference: IndifferenceProofRecord;       // player 0 indifferent under colQ
  colIndifference: IndifferenceProofRecord;       // player 1 indifferent under rowP
  g4WallEvidence: NoPureWallRecord | null;        // governed wall (photograph) when closing
  provenance: 'derived';
  caveats: string[];
  headlineStatus: 'NO_HEADLINE · NO_UNQUARANTINE';
}

/** Builds the record from a derived candidate. Returns 'unsafe' if the exact
 *  complement 1−p is not safe-representable (never a silent lie). */
const buildCandidateRecord = (game: NormalFormGame, d: { proposal: MixedProposal; derivation: MixedDerivation }, wall: NoPureWallRecord | null): MixedCandidateRecord | 'unsafe' => {
  const p0 = d.proposal.rowP0, q0 = d.proposal.colQ0;
  const p1 = oneMinus(p0), q1 = oneMinus(q0);
  if (p1 === 'unsafe' || q1 === 'unsafe') return 'unsafe';
  const rowInd = verifySupportIndifference(game, 0, q0)!;
  const colInd = verifySupportIndifference(game, 1, p0)!;
  return {
    originalGame: game,
    rowPayoffs: [[rowPay(game, 0, 0), rowPay(game, 0, 1)], [rowPay(game, 1, 0), rowPay(game, 1, 1)]],
    colPayoffs: [[colPay(game, 0, 0), colPay(game, 0, 1)], [colPay(game, 1, 0), colPay(game, 1, 1)]],
    derivation: { ...d.derivation },
    rowP0: p0, rowP1: p1, colQ0: q0, colQ1: q1,
    rowNormalizationProof: normalizationProofFor('row', p0, p1),
    colNormalizationProof: normalizationProofFor('column', q0, q1),
    rowInteriorProof: interiorProofFor('row', p0),
    colInteriorProof: interiorProofFor('column', q0),
    rowIndifference: { player: 0, opponentMixP0: q0, lhsNumerator: rowInd.lhsNumerator, rhsNumerator: rowInd.rhsNumerator, commonDenominator: rowInd.commonDenominator, identity: indifferenceIdentityFor(0, rowInd.lhsNumerator, rowInd.rhsNumerator, q0) },
    colIndifference: { player: 1, opponentMixP0: p0, lhsNumerator: colInd.lhsNumerator, rhsNumerator: colInd.rhsNumerator, commonDenominator: colInd.commonDenominator, identity: indifferenceIdentityFor(1, colInd.lhsNumerator, colInd.rhsNumerator, p0) },
    g4WallEvidence: wall ? JSON.parse(JSON.stringify(wall)) as NoPureWallRecord : null,
    provenance: 'derived', caveats: [...G5_CAVEATS_LITERAL], headlineStatus: HEADLINE_LITERAL,
  };
};

export type MixedCandidateJudgment =
  | { verdict: 'VALID-FULL-SUPPORT-MIXED-CANDIDATE' }
  | { verdict: 'REJECTED-invalid-mixed-candidate'; reason: string }
  | { verdict: 'REJECTED-invalid-probability-record'; reason: string }
  | { verdict: 'REJECTED-float-probability'; reason: string }
  | { verdict: 'REJECTED-decimal-probability'; reason: string }
  | { verdict: 'REJECTED-non-normalized-distribution'; reason: string }
  | { verdict: 'REJECTED-non-interior-full-support'; reason: string }
  | { verdict: 'REJECTED-support-indifference-failure'; reason: string }
  | { verdict: 'REJECTED-stale-mixed-candidate'; reason: string }
  | { verdict: 'REJECTED-extra-mixed-candidate'; reason: string }
  | { verdict: 'REJECTED-g4-wall-integrity-failure'; reason: string };

const checkRationalField = (r: unknown, name: string): MixedCandidateJudgment | null => {
  if (!isObjectShape(r)) return { verdict: 'REJECTED-invalid-probability-record', reason: `${name} missing or not a rational record` };
  const { num, den } = r as { num: unknown; den: unknown };
  if (typeof num === 'string' || typeof den === 'string') {
    const s = `${num}/${den}`;
    return s.includes('.') ? { verdict: 'REJECTED-decimal-probability', reason: `${name} carries a decimal string — exact integer rationals only` } : { verdict: 'REJECTED-invalid-probability-record', reason: `${name} carries string parts` };
  }
  if (typeof num !== 'number' || typeof den !== 'number') return { verdict: 'REJECTED-invalid-probability-record', reason: `${name} parts are not numbers` };
  if (!Number.isInteger(num) || !Number.isInteger(den)) return { verdict: 'REJECTED-float-probability', reason: `${name} carries non-integer (float) parts — no floats, no decimals, no approximation` };
  if (den <= 0) return { verdict: 'REJECTED-invalid-probability-record', reason: `${name} denominator must be a positive integer (canonical form)` };
  if (!(num === 0 ? den === 1 : gcdBig(B(num), B(den)) === 1n)) return { verdict: 'REJECTED-invalid-probability-record', reason: `${name} is not in canonical reduced form` };
  return null;
};

export function verifyMixedCandidateRecord(record: MixedCandidateRecord, expectedGame: NormalFormGame, g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord): MixedCandidateJudgment {
  try {
    const snap = JSON.parse(JSON.stringify(record)) as MixedCandidateRecord;   // judge the photograph
    return judgeMixedCandidate(snap, expectedGame, g2Pattern, g3bClassifier);
  } catch (e) { return { verdict: 'REJECTED-invalid-mixed-candidate', reason: `malformed candidate record — fail closed (${e instanceof Error ? e.message : 'non-error throw'})` }; }
}
function judgeMixedCandidate(record: MixedCandidateRecord, expectedGame: NormalFormGame, g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord): MixedCandidateJudgment {
  if (!isObjectShape(record)) return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'record is not an object — fail closed' };
  // substrate first (class 7)
  const expected = validateAndNormalizeGame(expectedGame);
  if (expected === null) return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'expectedGame fails G0 substrate validation (fail closed)' };
  const claimed = validateAndNormalizeGame(record.originalGame);
  if (claimed === null) return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'record.originalGame fails G0 substrate validation (fail closed)' };
  if (canonicalGame(claimed) !== canonicalGame(expected)) return { verdict: 'REJECTED-stale-mixed-candidate', reason: 'candidate record.originalGame differs from the game it is claimed for' };
  const game = claimed;
  if (!isTwoByTwo(game)) return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'bounded lane is 2×2 only' };
  // probability records: structural + exact (float/decimal/sign/reduced) — every one of the four
  for (const [r, name] of [[record.rowP0, 'rowP0'], [record.rowP1, 'rowP1'], [record.colQ0, 'colQ0'], [record.colQ1, 'colQ1']] as Array<[unknown, string]>) {
    const bad = checkRationalField(r, name); if (bad) return bad;
  }
  // normalization + strict interior
  if (!ratSumIsOne(record.rowP0, record.rowP1)) return { verdict: 'REJECTED-non-normalized-distribution', reason: 'row mix does not sum to exactly 1' };
  if (!ratSumIsOne(record.colQ0, record.colQ1)) return { verdict: 'REJECTED-non-normalized-distribution', reason: 'column mix does not sum to exactly 1' };
  for (const [r, name] of [[record.rowP0, 'rowP0'], [record.rowP1, 'rowP1'], [record.colQ0, 'colQ0'], [record.colQ1, 'colQ1']] as Array<[RationalRecord, string]>) {
    if (!ratStrictlyInterior(r)) return { verdict: 'REJECTED-non-interior-full-support', reason: `${name} = ${r.num}/${r.den} is not strictly interior — full support requires 0 < p < 1` };
  }
  // payoff matrices are contract (evidence-field completeness)
  const R = [[rowPay(game, 0, 0), rowPay(game, 0, 1)], [rowPay(game, 1, 0), rowPay(game, 1, 1)]];
  const C = [[colPay(game, 0, 0), colPay(game, 0, 1)], [colPay(game, 1, 0), colPay(game, 1, 1)]];
  if (stableStringify(record.rowPayoffs) !== stableStringify(R) || stableStringify(record.colPayoffs) !== stableStringify(C)) {
    return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'rowPayoffs/colPayoffs disagree with the game (evidence fields are contract)' };
  }
  // THE candidate: recomputed from the game; the record must be exactly it
  const truth = deriveMixedCandidate(game);
  if (truth === 'unsafe') return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'this game derives a candidate whose exact canonical form exceeds safe-integer record range — bounded-arithmetic limit, typed (not a silent lie)' };
  if (truth === null) return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'the bounded lane has NO interior full-support candidate for this game — a claimed candidate here is fabricated' };
  if (stableStringify(record.derivation) !== stableStringify(truth.derivation)) return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'derivation terms disagree with recomputation' };
  if (!ratEq(record.rowP0, truth.proposal.rowP0) || !ratEq(record.colQ0, truth.proposal.colQ0)) {
    return { verdict: 'REJECTED-extra-mixed-candidate', reason: 'candidate differs from THE unique interior full-support candidate of this game (recomputed)' };
  }
  const p1truth = oneMinus(truth.proposal.rowP0), q1truth = oneMinus(truth.proposal.colQ0);
  if (p1truth === 'unsafe' || q1truth === 'unsafe') return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'complement exceeds safe-integer record range — bounded-arithmetic limit, typed' };
  if (!ratEq(record.rowP1, p1truth) || !ratEq(record.colQ1, q1truth)) {
    return { verdict: 'REJECTED-non-normalized-distribution', reason: 'complement probabilities disagree with exact 1 − p' };
  }
  // support indifference: recomputed BigInt integer identities, both players (exact at any magnitude)
  const rowInd = verifySupportIndifference(game, 0, record.colQ0);
  const colInd = verifySupportIndifference(game, 1, record.rowP0);
  if (!rowInd || !rowInd.holds) return { verdict: 'REJECTED-support-indifference-failure', reason: 'row support indifference fails on recomputation' };
  if (!colInd || !colInd.holds) return { verdict: 'REJECTED-support-indifference-failure', reason: 'column support indifference fails on recomputation' };
  const rowProof: IndifferenceProofRecord = { player: 0, opponentMixP0: record.colQ0, lhsNumerator: rowInd.lhsNumerator, rhsNumerator: rowInd.rhsNumerator, commonDenominator: rowInd.commonDenominator, identity: indifferenceIdentityFor(0, rowInd.lhsNumerator, rowInd.rhsNumerator, record.colQ0) };
  const colProof: IndifferenceProofRecord = { player: 1, opponentMixP0: record.rowP0, lhsNumerator: colInd.lhsNumerator, rhsNumerator: colInd.rhsNumerator, commonDenominator: colInd.commonDenominator, identity: indifferenceIdentityFor(1, colInd.lhsNumerator, colInd.rhsNumerator, record.rowP0) };
  if (stableStringify(record.rowIndifference) !== stableStringify(rowProof)) return { verdict: 'REJECTED-support-indifference-failure', reason: 'rowIndifference evidence disagrees with exact recomputation' };
  if (stableStringify(record.colIndifference) !== stableStringify(colProof)) return { verdict: 'REJECTED-support-indifference-failure', reason: 'colIndifference evidence disagrees with exact recomputation' };
  // derived-exact strings + literals
  if (record.rowNormalizationProof !== normalizationProofFor('row', record.rowP0, record.rowP1)) return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'rowNormalizationProof is not the exact producer derivation' };
  if (record.colNormalizationProof !== normalizationProofFor('column', record.colQ0, record.colQ1)) return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'colNormalizationProof is not the exact producer derivation' };
  if (record.rowInteriorProof !== interiorProofFor('row', record.rowP0)) return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'rowInteriorProof is not the exact producer derivation' };
  if (record.colInteriorProof !== interiorProofFor('column', record.colQ0)) return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'colInteriorProof is not the exact producer derivation' };
  if (record.provenance !== 'derived') return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'provenance tampered — the producer emits derived' };
  if (record.headlineStatus !== HEADLINE_LITERAL) return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'headlineStatus tampered' };
  if (!sameStringArray(G5_CAVEATS_LITERAL, record.caveats)) return { verdict: 'REJECTED-invalid-mixed-candidate', reason: 'caveats tampered' };
  // governed wall evidence, when present: re-judged + game-bound (never trusted)
  if (record.g4WallEvidence !== null) {
    if (!isObjectShape(record.g4WallEvidence)) return { verdict: 'REJECTED-g4-wall-integrity-failure', reason: 'g4WallEvidence malformed' };
    const wj = verifyNoPureWallCandidate(record.g4WallEvidence, game, g2Pattern, g3bClassifier);
    if (wj.verdict !== 'VALID-NO-PURE-WALL') return { verdict: 'REJECTED-g4-wall-integrity-failure', reason: `embedded G4 wall evidence fails governed re-judgment (${wj.verdict})` };
  }
  return { verdict: 'VALID-FULL-SUPPORT-MIXED-CANDIDATE' };
}

// ═══════════════════════════════════════════════════════════════════════════════
// THE G5 POSE SURFACE
// ═══════════════════════════════════════════════════════════════════════════════

export type G5Outcome =
  | { status: 'SOLVED-valid-full-support-mixed-mutual-best-response'; record: MixedCandidateRecord; note: string }
  | { status: 'SOLVED-valid-g4-wall-closed-by-bounded-mixed-candidate'; record: MixedCandidateRecord; note: string }
  | { status: 'SOLVED-valid-exact-support-indifference'; record: MixedCandidateRecord; note: string }
  | { status: 'REJECTED-invalid-mixed-candidate'; witness: string }
  | { status: 'REJECTED-invalid-probability-record'; witness: string }
  | { status: 'REJECTED-non-normalized-distribution'; witness: string }
  | { status: 'REJECTED-non-interior-full-support'; witness: string }
  | { status: 'REJECTED-support-indifference-failure'; witness: string }
  | { status: 'REJECTED-float-probability'; witness: string }
  | { status: 'REJECTED-decimal-probability'; witness: string }
  | { status: 'REJECTED-stale-mixed-candidate'; witness: string }
  | { status: 'REJECTED-duplicate-mixed-candidate'; witness: string }
  | { status: 'REJECTED-extra-mixed-candidate'; witness: string }
  | { status: 'REJECTED-g4-wall-integrity-failure'; witness: string }
  | { status: 'REJECTED-mixed-rule-integrity-failure'; reason: string }
  | { status: 'REJECTED-false-no-pure-wall'; witness: string }
  | { status: 'REJECTED-oracle-leak'; rejected: string }
  | { status: 'REJECTED-named-game-routing'; rejected: string }
  | { status: 'REJECTED-malformed-game'; reason: string }
  | { status: 'REJECTED-malformed-candidate'; reason: string }
  | { status: 'REJECTED-live-artifact-certificate'; reason: string }
  | { status: 'BLOCKED-unsupported-mixed-shape-G5'; reason: string }
  | { status: 'BLOCKED-no-interior-full-support-candidate-G5'; reason: string }
  | { status: 'BLOCKED-general-nash-solver-not-implemented'; rejected: string }
  | { status: 'BLOCKED-lp-solver-not-implemented'; rejected: string }
  | { status: 'UNKNOWN-verifier'; where: string };

const GENERAL_SOLVER_KINDS = ['solve-nash', 'find-nash', 'solve-mixed-nash', 'find-mixed-nash', 'solve-game', 'find-equilibrium', 'prove-nash-existence', 'find-fixed-point'];
const LP_KINDS = ['lp-solve', 'linear-program', 'solve-lp'];
const G5_POSE_KINDS = ['find-full-support-mixed', 'close-g4-wall-with-mixed', 'verify-mixed-candidate'];

function handleG5PoseInner(
  pose: unknown, g2Pattern: BestResponsePatternRecord, g3bClassifier: ProfileClassifierRecord,
  g4WallClassifier: WallClassifierRecord, mixedRule: MixedRuleRecord,
): G5Outcome {
  const gate = scanForbiddenFields(pose);
  if (!gate.ok) {
    if (gate.family === 'oracle') return { status: 'REJECTED-oracle-leak', rejected: gate.rejected };
    if (gate.family === 'named-game') return { status: 'REJECTED-named-game-routing', rejected: gate.rejected };
    // probability-FAMILY names on a pose remain oracle-shaped smuggling even in
    // G5: legitimate probability lives ONLY inside typed G5 records, whose field
    // names (rowP0/colQ0/num/den) never collide with the banned family
    return { status: 'REJECTED-oracle-leak', rejected: `${gate.rejected} (probability-family field on a pose — G5 probability lives only inside typed candidate records)` };
  }
  if (!isObjectShape(pose)) return { status: 'REJECTED-malformed-game', reason: 'pose must be an object' };
  const p = pose as Record<string, unknown>;
  const kind = typeof p.kind === 'string' ? p.kind : '(missing)';
  if (GENERAL_SOLVER_KINDS.includes(kind)) return { status: 'BLOCKED-general-nash-solver-not-implemented', rejected: `pose kind '${kind}' — G5 is the bounded 2×2 full-support support-indifference lane, not a general solver and not a theorem` };
  if (LP_KINDS.includes(kind)) return { status: 'BLOCKED-lp-solver-not-implemented', rejected: `pose kind '${kind}'` };
  if (!G5_POSE_KINDS.includes(kind)) return { status: 'BLOCKED-unsupported-mixed-shape-G5', reason: `unknown G5 pose kind '${kind}' (fail-closed)` };

  const mi = verifyMixedRuleIntegrity(mixedRule);
  if (!mi.ok) return { status: 'REJECTED-mixed-rule-integrity-failure', reason: mi.reason };

  const v = validateFiniteGame(p.game);
  if (!v.ok) {
    const o = v.outcome;
    if (o.status === 'REJECTED-oracle-leak') return { status: 'REJECTED-oracle-leak', rejected: o.rejected };
    if (o.status === 'REJECTED-named-game-routing') return { status: 'REJECTED-named-game-routing', rejected: o.rejected };
    if (o.status === 'BLOCKED-probability-before-G5') return { status: 'REJECTED-oracle-leak', rejected: `${o.rejected} (probability-family field on a GAME object — answers do not ride in through probability-looking fields)` };
    if (o.status === 'BLOCKED-unsupported-game-shape') return { status: 'BLOCKED-unsupported-mixed-shape-G5', reason: o.reason };
    if (o.status === 'REJECTED-malformed-game') return { status: 'REJECTED-malformed-game', reason: o.reason };
    return { status: 'UNKNOWN-verifier', where: 'validateFiniteGame' };
  }
  const game = v.game;
  if (!isTwoByTwo(game)) return { status: 'BLOCKED-unsupported-mixed-shape-G5', reason: `bounded G5 lane is 2 players × 2 actions; got ${game.actions[0].length}×${game.actions[1].length} (typed block, per directive scope)` };

  if (kind === 'verify-mixed-candidate') {
    if (Array.isArray(p.candidateRecords) && (p.candidateRecords as unknown[]).length > 1) {
      return { status: 'REJECTED-duplicate-mixed-candidate', witness: 'the bounded lane certifies THE unique interior candidate — a multi-candidate submission is duplicated/fabricated evidence' };
    }
    let snap: MixedCandidateRecord;
    try { snap = JSON.parse(JSON.stringify(p.candidateRecord)) as MixedCandidateRecord; }
    catch { return { status: 'REJECTED-malformed-candidate', reason: 'candidate record is not photographable (cyclic/malformed) — fail closed' }; }
    const j = verifyMixedCandidateRecord(snap, game, g2Pattern, g3bClassifier);
    if (j.verdict === 'VALID-FULL-SUPPORT-MIXED-CANDIDATE') {
      const cert = certifyArtifact(snap);
      if (cert === null || (cert as unknown) === p.candidateRecord) return { status: 'REJECTED-live-artifact-certificate', reason: 'could not produce a sanitized certificate artifact — a live caller object is never returned as certified evidence' };
      return { status: 'SOLVED-valid-exact-support-indifference', record: cert, note: 'verified caller-supplied candidate — the returned record is a sanitized frozen certificate, not the caller object' };
    }
    const witness = ('reason' in j ? j.reason : 'rejected');
    switch (j.verdict) {
      case 'REJECTED-invalid-probability-record': return { status: 'REJECTED-invalid-probability-record', witness };
      case 'REJECTED-float-probability': return { status: 'REJECTED-float-probability', witness };
      case 'REJECTED-decimal-probability': return { status: 'REJECTED-decimal-probability', witness };
      case 'REJECTED-non-normalized-distribution': return { status: 'REJECTED-non-normalized-distribution', witness };
      case 'REJECTED-non-interior-full-support': return { status: 'REJECTED-non-interior-full-support', witness };
      case 'REJECTED-support-indifference-failure': return { status: 'REJECTED-support-indifference-failure', witness };
      case 'REJECTED-stale-mixed-candidate': return { status: 'REJECTED-stale-mixed-candidate', witness };
      case 'REJECTED-extra-mixed-candidate': return { status: 'REJECTED-extra-mixed-candidate', witness };
      case 'REJECTED-g4-wall-integrity-failure': return { status: 'REJECTED-g4-wall-integrity-failure', witness };
      default: return { status: 'REJECTED-invalid-mixed-candidate', witness };
    }
  }

  if (kind === 'find-full-support-mixed') {
    const derived = deriveMixedCandidate(game);
    if (derived === 'unsafe') return { status: 'BLOCKED-unsupported-mixed-shape-G5', reason: 'the derived candidate exceeds safe-integer record range — bounded-arithmetic limit, typed block (exactness is preserved by refusing to emit a record we cannot carry faithfully)' };
    if (derived === null) return { status: 'BLOCKED-no-interior-full-support-candidate-G5', reason: 'no strictly-interior full-support candidate exists in the bounded 2×2 unique-candidate lane (degenerate indifference structure or boundary solution)' };
    const record = buildCandidateRecord(game, derived, null);
    if (record === 'unsafe') return { status: 'BLOCKED-unsupported-mixed-shape-G5', reason: 'candidate complement exceeds safe-integer record range — bounded-arithmetic limit, typed block' };
    const j = verifyMixedCandidateRecord(record, game, g2Pattern, g3bClassifier);   // SELF-JUDGE
    if (j.verdict !== 'VALID-FULL-SUPPORT-MIXED-CANDIDATE') return { status: 'UNKNOWN-verifier', where: `candidate self-judge failed (${j.verdict})` };
    const cert = certifyArtifact(record);
    if (cert === null) return { status: 'REJECTED-live-artifact-certificate', reason: 'could not produce a sanitized certificate artifact' };
    return { status: 'SOLVED-valid-full-support-mixed-mutual-best-response', record: cert, note: `exact full-support candidate: row mix (${cert.rowP0.num}/${cert.rowP0.den}, ${cert.rowP1.num}/${cert.rowP1.den}), column mix (${cert.colQ0.num}/${cert.colQ0.den}, ${cert.colQ1.num}/${cert.colQ1.den}) — both support-indifference identities verified by exact BigInt arithmetic` };
  }

  // close-g4-wall-with-mixed — governed consumption of the G4 wall, then closure
  const wallOut = handleG4Pose({ kind: 'find-no-pure-wall', game }, g2Pattern, g3bClassifier, g4WallClassifier);
  if (wallOut.status === 'REJECTED-false-no-pure-wall') return { status: 'REJECTED-false-no-pure-wall', witness: wallOut.witness };
  if (wallOut.status === 'REJECTED-wall-classifier-integrity-failure' || wallOut.status === 'REJECTED-g3b-integrity-failure') {
    return { status: 'REJECTED-g4-wall-integrity-failure', witness: `governed G4 wall unavailable (${wallOut.status})` };
  }
  if (wallOut.status !== 'SOLVED-valid-no-pure-wall') return { status: 'UNKNOWN-verifier', where: `governed G4 wall unavailable (${wallOut.status})` };
  const derived = deriveMixedCandidate(game);
  if (derived === 'unsafe') return { status: 'BLOCKED-unsupported-mixed-shape-G5', reason: 'the G4 wall stands, but the bounded 2×2 candidate exceeds safe-integer record range — bounded-arithmetic limit, typed block (not a forced answer, not a silent lie)' };
  if (derived === null) return { status: 'BLOCKED-no-interior-full-support-candidate-G5', reason: 'the G4 wall stands, but the bounded 2×2 lane has no strictly-interior candidate to close it with — honest block, not a forced answer' };
  const record = buildCandidateRecord(game, derived, wallOut.record);
  if (record === 'unsafe') return { status: 'BLOCKED-unsupported-mixed-shape-G5', reason: 'candidate complement exceeds safe-integer record range — bounded-arithmetic limit, typed block' };
  const j = verifyMixedCandidateRecord(record, game, g2Pattern, g3bClassifier);   // SELF-JUDGE (re-judges the wall too)
  if (j.verdict !== 'VALID-FULL-SUPPORT-MIXED-CANDIDATE') return { status: 'UNKNOWN-verifier', where: `closure self-judge failed (${j.verdict})` };
  const cert = certifyArtifact(record);
  if (cert === null) return { status: 'REJECTED-live-artifact-certificate', reason: 'could not produce a sanitized certificate artifact' };
  return {
    status: 'SOLVED-valid-g4-wall-closed-by-bounded-mixed-candidate', record: cert,
    note: `G4 showed pure-profile reasoning exhausted (governed wall evidence embedded); G5 introduced the exact-rational probability object; the bounded 2×2 full-support candidate — row (${cert.rowP0.num}/${cert.rowP0.den}, ${cert.rowP1.num}/${cert.rowP1.den}), column (${cert.colQ0.num}/${cert.colQ0.den}, ${cert.colQ1.num}/${cert.colQ1.den}) — closes the wall. NOT a general Nash claim.`,
  };
}

// ── §C6-E2 passive wall ledger: OBSERVE-ONLY export wrap (zero solve effect) ──
// The inner handler is byte-identical; the wrap inspects the surfaced outcome,
// records typed walls (BLOCKED-/REFUSED-/REJECTED-), and returns THE SAME
// outcome reference (certificate identity/brands preserved). NO RESPONDERS:
// nothing reads the ledger to change a decision.
export const handleG5Pose = observeWallsSync('gametheory', 'G5', handleG5PoseInner);
