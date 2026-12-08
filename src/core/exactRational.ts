// core/exactRational.ts — the SHARED exact-rational primitive.
//
// Doctrine (lifted from the gametheory G5 lane, which invented, reviewed, and
// shipped it — g5MixedSupport.ts): ALL integer/rational arithmetic and
// comparisons happen in `bigint`, so they are exact at ANY magnitude; records
// carry safe-integer `number` num/den at the interface; a canonical value whose
// numerator or denominator exceeds 2^53 becomes a typed `'unsafe'` outcome — an
// honest wall at the representability boundary, never a silently-rounded lie.
// gcd-reduction is REPRESENTATION HYGIENE only; equivalence is cross-
// multiplication, which is reduction-invariant, so reduction is never an algebra
// step. This is the shared home so math0 inherits the cure rather than growing a
// third divergent rational implementation (G5 convergence onto this module is a
// separate, deliberate step — its copy is review-validated and untouched here).

export const gcdBig = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a; b = b < 0n ? -b : b;
  while (b !== 0n) { const t = a % b; a = b; b = t; }
  return a;
};

export const MAX_SAFE_BIG = BigInt(Number.MAX_SAFE_INTEGER);

/** |x| ≤ 2^53−1 — the record-representability belt. */
export const bigIsSafe = (x: bigint): boolean => (x < 0n ? -x : x) <= MAX_SAFE_BIG;

/** Canonical bigint rational: reduced to lowest terms, den > 0, sign on num.
 *  Returns null on a zero denominator (a malformed pair, never a valid rational). */
export const makeRationalBig = (num: bigint, den: bigint): { num: bigint; den: bigint } | null => {
  if (den === 0n) return null;
  const s = den < 0n ? -1n : 1n;
  const n = num * s, d = den * s;
  const g = gcdBig(n, d) || 1n;
  return { num: n / g, den: d / g };
};

/** Downcast a canonical bigint rational to a safe-integer number record, or the
 *  typed `'unsafe'` wall when either part exceeds 2^53 (unrepresentable as an
 *  exact double). Callers thread `'unsafe'` as a typed blocked outcome. */
export const bigPairToRecord = (r: { num: bigint; den: bigint }): { num: number; den: number } | 'unsafe' =>
  bigIsSafe(r.num) && bigIsSafe(r.den) ? { num: Number(r.num), den: Number(r.den) } : 'unsafe';

/** Exact cross-multiplication equality of two integer-pair rationals — reduction-
 *  invariant, exact at any magnitude (the judge, done in bigint). */
export const ratEqBig = (x: { num: number; den: number }, y: { num: number; den: number }): boolean =>
  BigInt(x.num) * BigInt(y.den) === BigInt(y.num) * BigInt(x.den);
