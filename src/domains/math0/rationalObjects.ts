// math0/rationalObjects.ts — CHUNK C Stages 4–5: RATIONALS AS OBJECTS via the DIV license.
// CAPTURE-MODE (2026-07-02, Fable 5, Monday Chunk-C directive).
//
// DOCTRINE: a rational is DIVISION-AS-OBJECT — the object unlock that rides the
// validated (bounded) constructive-division license. Construction is GATED on a live
// `div` construct-license in the EarnedVocabularyRegistry: revoke the license and
// rational construction refuses (tower ablation, the same discipline as POW-on-MUL).
//
// SEMANTICS (exact, never float):
//  - Rational(num, den): den ≠ 0 (fail-loud), integers only (fail-loud);
//  - sign normalization as REPRESENTATION HYGIENE only (den > 0; sign lives on num;
//    -0 canonicalizes) — never an algebra step;
//  - equivalence by CROSS-MULTIPLICATION judged by Z3 as a ground integer formula
//    (num1·den2 = num2·den1) — no float equality, no epsilon, no decimal expansion;
//  - addition/multiplication construct new pairs ((ad+cb)/bd, (ac)/(bd)) — CONSTRUCTION,
//    then Z3 judges any claimed equality by cross-multiplication. No reduction/GCD
//    machinery in the SEMANTICS (equivalence never needs it), no CAS, no simplifier.
//
// MAGNITUDE BELT (QA-M0-003, ledger-#12 discipline, 2026-07-06): the construction
// cross-products are computed EXACTLY in bigint (shared core/exactRational lane).
// The RAW unreduced pair is returned whenever it is safe-representable — byte-
// identical to the historical construction. gcd-reduction fires ONLY at the 2^53
// representability boundary, as MAGNITUDE HYGIENE (the integralObjects `canon`
// rationale, extended here — never an algebra step; the judge stays cross-
// multiplication and never needs reduction). A pair unrepresentable even in
// lowest terms returns the typed 'unsafe' wall — never a silently-rounded value
// (the G5 mixed-support / FTC discipline). makeRational additionally refuses
// unsafe-magnitude INPUT integers fail-loud: an integer-shaped double past
// 2^53−1 is an ambiguous input whose corruption predates any arithmetic.
//
// The bounded-DIV caveat is inherited and recorded: the license this rides is
// BOUNDED constructive division (WHILE_FOLD_CAP), not unqualified division.

import { EarnedVocabularyRegistry } from '../../core/governance/earnedVocabulary';
import { WhileFoldProgram } from './controlPrimitives';
import { makeRationalBig, bigPairToRecord, bigIsSafe } from '../../core/exactRational';

export interface RationalObject { num: number; den: number; }   // canonical: den > 0

export const RATIONAL_OBJECT_UNLOCK = {
  event: 'OBJECT_UNLOCK_VIA_EARNED_LICENSE',
  candidate: 'RATIONAL_OBJECT_UNLOCK_CANDIDATE',
  date: '2026-07-02',
  rides: "the 'div' construct-license (Body = the validated μ-program; BOUNDED constructive division)",
  semantics: 'exact pair semantics; equivalence by cross-multiplication (Z3 ground); no floats, no decimals-as-semantics',
  caveat: 'inherits the bounded-DIV caveat; decimals are notation only, out of scope here',
} as const;

/** License-gated construction. No live `div` license → REFUSE (null).
 *  Malformed input → fail-loud throw (never a silent wrong object). */
export function makeRational(
  registry: EarnedVocabularyRegistry<WhileFoldProgram>,
  num: number, den: number,
): RationalObject | null {
  if (!registry.getConstructLicense('div')) return null;   // tower ablation lever
  if (!Number.isInteger(num) || !Number.isInteger(den) || !Number.isFinite(num) || !Number.isFinite(den)) {
    throw new Error(`rationalObjects: malformed pair (${num}, ${den}) — integers only (fail-loud)`);
  }
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den)) {
    // MAGNITUDE BELT (ledger #12): an integer-shaped double past 2^53−1 is an
    // AMBIGUOUS INPUT — the intended integer may not be representable, so the
    // corruption predates any arithmetic here. Fail loud, never carry the lie.
    throw new Error(`rationalObjects: unsafe-magnitude pair (${num}, ${den}) — |n| ≤ 2^53−1 required (fail-loud, ledger #12)`);
  }
  if (den === 0) throw new Error('rationalObjects: zero denominator rejected (fail-loud)');
  // representation hygiene ONLY: den > 0, sign on num, -0 canonical.
  const s = den < 0 ? -1 : 1;
  const n = Object.is(num * s, -0) ? 0 : num * s;
  const d = Object.is(den * s, -0) ? 0 : den * s;
  return { num: n, den: d };
}

// ── the cross-multiplication judge (Z3 ground; exact; never float) ────────────
export class RationalJudge {
  private z3: any = null;
  private initialized = false;
  public z3Checks = 0;

  private async ensure(): Promise<void> {
    if (this.initialized) return;
    // @ts-ignore — z3-solver optional runtime dep
    const { init } = await import('z3-solver');
    const { Context } = await init();
    this.z3 = new Context('math0-rational');
    this.initialized = true;
  }

  /** a/b ≡ c/d  ⇔  a·d = c·b (ground integer formula; Z3 decides validity). */
  async equivalent(x: RationalObject, y: RationalObject): Promise<boolean> {
    await this.ensure(); this.z3Checks++;
    const z3 = this.z3;
    const I = (n: number) => z3.Int.val(n);
    const solver = new z3.Solver();
    solver.add(z3.Not(I(x.num).mul(I(y.den)).eq(I(y.num).mul(I(x.den)))));
    const res = await solver.check();
    if (res === 'unknown') throw new Error('RationalJudge: Z3 unknown on ground cross-multiplication (fail-loud)');
    return res === 'unsat';
  }
}

// ── small constructive arithmetic (construction; equality claims go to the judge) ──
/** Exact construction lane (QA-M0-003): cross-products in bigint — exact at any
 *  magnitude. Raw (unreduced) pair returned whenever safe-representable (the
 *  byte-identical path); gcd-reduction ONLY at the 2^53 boundary (magnitude
 *  hygiene, never algebra); typed 'unsafe' when even lowest terms do not fit.
 *  License refusal stays null and is checked FIRST — revocation refuses before
 *  any arithmetic happens (tower ablation ordering preserved). */
function constructExact(
  registry: EarnedVocabularyRegistry<WhileFoldProgram>,
  num: bigint, den: bigint,
): RationalObject | 'unsafe' | null {
  if (!registry.getConstructLicense('div')) return null;   // the outermost wall, as before
  if (bigIsSafe(num) && bigIsSafe(den)) {
    return makeRational(registry, Number(num), Number(den));   // raw pair — byte-identical to the historical lane
  }
  const reduced = makeRationalBig(num, den);
  if (reduced === null) throw new Error('rationalObjects: zero denominator rejected (fail-loud)');
  const rec = bigPairToRecord(reduced);
  if (rec === 'unsafe') return 'unsafe';
  return makeRational(registry, rec.num, rec.den);
}

export function addRational(
  registry: EarnedVocabularyRegistry<WhileFoldProgram>,
  x: RationalObject, y: RationalObject,
): RationalObject | 'unsafe' | null {
  return constructExact(registry, BigInt(x.num) * BigInt(y.den) + BigInt(y.num) * BigInt(x.den), BigInt(x.den) * BigInt(y.den));
}
export function mulRational(
  registry: EarnedVocabularyRegistry<WhileFoldProgram>,
  x: RationalObject, y: RationalObject,
): RationalObject | 'unsafe' | null {
  return constructExact(registry, BigInt(x.num) * BigInt(y.num), BigInt(x.den) * BigInt(y.den));
}

// ── Stage 5: proportionality mini-rung ────────────────────────────────────────
// Solve  a/b = c/x  by ECN-side bounded witness enumeration (REJECT-ONLY JS prefilter
// via integer cross-products; Z3 judges the accepted witness). Labels/units are NEVER
// solver-visible — the solver sees only the four integers.
export const PROPORTION_WITNESS_RANGE = 256;

export async function solveProportion(
  registry: EarnedVocabularyRegistry<WhileFoldProgram>,
  judge: RationalJudge,
  a: number, b: number, c: number,
): Promise<{ status: 'SOLVED-valid'; x: number } | { status: 'NO-WITNESS' } | { status: 'REFUSED-no-license' }> {
  const lhs = makeRational(registry, a, b);
  if (!lhs) return { status: 'REFUSED-no-license' };
  for (let x = -PROPORTION_WITNESS_RANGE; x <= PROPORTION_WITNESS_RANGE; x++) {
    if (x === 0) continue;                                  // zero denominator: never an object
    if (a * x !== c * b) continue;                          // JS prefilter — REJECT-ONLY
    const rhs = makeRational(registry, c, x);
    if (!rhs) return { status: 'REFUSED-no-license' };
    if (await judge.equivalent(lhs, rhs)) return { status: 'SOLVED-valid', x };   // Z3 = sole accept
  }
  return { status: 'NO-WITNESS' };
}
