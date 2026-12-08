// run/goldHuntMath0Evaluation.ts — OPTION-B PHASE 7: math0 evaluation
// components, built ONLY where semantics are mechanically specified by
// frozen records + existing validated code (design GOLD_HUNT_OPTION_B_
// DESIGN.md §16). NOTHING here is registered in a production registry —
// activation requires independent validation + formal adoption.
//
// HONESTY RULE (directive Phase 7): no new criterion, threshold, benchmark
// interpretation, novelty rule, or selection rule is invented. Where an
// authoritative existing definition is MISSING, the exact typed blocker is
// recorded below instead of a guess — and the evaluation authority already
// converts these into typed EVALUATION-INCOMPLETE → INFRASTRUCTURE_BLOCKED.

import { CandidateCanonicalizer, EvaluatorAdapters, CriterionOutcome, canonicalJson } from './goldHuntCandidateAuthority';

/** CANDIDATE-grade math0 body canonicalizer — MECHANICALLY SPECIFIED: the
 *  Batch-1 driver already emits canonical prints (printEquation for the
 *  equation, progEqToString for the producing program); identity = exactly
 *  those two fields, with provenance metadata (birthRegime) and flags
 *  (circular) excluded from identity. Falls back to whole-body canonical
 *  JSON for bodies not in the wrapper's emission shape (total). */
export const CANDIDATE_MATH0_CANONICALIZER: CandidateCanonicalizer = (body: unknown): string => {
  if (body !== null && typeof body === 'object') {
    const b = body as { out?: unknown; prog?: unknown };
    if (typeof b.out === 'string' && typeof b.prog === 'string') {
      return canonicalJson({ out: b.out, prog: b.prog });
    }
  }
  return canonicalJson(body);
};

/** round-9 §24.1/§24.2 — THE CLOSED math0 RUNTIME BODY SCHEMA and THE ONE
 *  canonical body projection. The math0 provider's lossless emission body is
 *  exactly {out, prog, birthRegime, circular}; candidate IDENTITY is the
 *  {out, prog} projection (the same two fields the canonicalizer above keys
 *  on — birthRegime is provenance metadata, circular a diagnostic flag).
 *  The projection is EXPLICIT and total: a body carrying keys outside the
 *  closed runtime schema REFUSES (nothing is silently discarded), and the
 *  full lossless body remains origin-bound through the cell transcript's
 *  stableJson rerun equality. Used by transcript-based emission persistence,
 *  canonicalization, program/output coherence, admission replay, and the
 *  strict reader's emission↔rawCandidate comparison. */
export const MATH0_RUNTIME_BODY_KEYS: ReadonlyArray<string> = Object.freeze(['out', 'prog', 'birthRegime', 'circular']);
export function projectCanonicalMath0Body(rawBody: unknown):
  { ok: true; body: { out: string; prog: string } } | { ok: false; error: string } {
  if (rawBody === null || rawBody === undefined || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return { ok: false, error: 'raw candidate body is not a plain object' };
  }
  const b = rawBody as Record<string, unknown>;
  if (typeof b.out !== 'string' || typeof b.prog !== 'string') {
    return { ok: false, error: 'raw candidate body lacks {out, prog} strings — not the math0 runtime body' };
  }
  const extra = Object.keys(b).filter((k) => !MATH0_RUNTIME_BODY_KEYS.includes(k));
  if (extra.length > 0) {
    return { ok: false, error: `raw candidate body carries key(s) outside the closed math0 runtime schema [${extra.join(', ')}] — refused, never silently discarded` };
  }
  return { ok: true, body: { out: b.out, prog: b.prog } };
}

/** The exact typed blockers for the four frozen criteria (recorded, not
 *  guessed). Each names the missing authoritative artifact that B2
 *  commissioning must deliver before a real evaluator can exist. */
export const MATH0_CRITERION_BLOCKERS: Readonly<Record<string, string>> = {
  nonCurriculum:
    'NOVELTY-COMPARABLE-FORMS-UNSPECIFIED: the novelty-inventory freeze pins curriculum SOURCES by sha256 (30 file-anchored entries), not comparable canonical forms; §5.1’s mechanical normalize-and-diff needs a director/council-issued comparable-forms inventory + the preregistered equivalence transforms as executable rules',
  generalizable:
    'GENERALIZABLE-EVALUATION-CONTEXT-UNSPECIFIED: the Batch-1 driver computes cross-n coverage DURING discovery against its own premise set ({2,3,5,10} constant perturbation — existing validated code); no frozen record specifies how an executor-side evaluator re-binds a DEDUPED candidate (possibly sighted across many poses) to premises for an independent held-out re-check',
  composable:
    'COMPOSABLE-ISOLATED-ADMISSION-HARNESS-UNSPECIFIED: five-gate licensing machinery exists, but no frozen record designates the isolated-state admission procedure or the benchmark derivation whose CONSUMPTION of the candidate proves load-bearing use',
  costReducing:
    'COST-BENCHMARK-RUNNER-UNSPECIFIED: the benchmark freeze pins families by source hash; no executable paired identical-seed runner exists for the frozen set, and building one involves benchmark-interpretation choices reserved to the director/council (B4 interacts)',
};

/** CANDIDATE-grade math0 adapter set: TOTAL and honest — every criterion
 *  returns its exact typed blocker, so any real classification attempt is
 *  EVALUATION-INCOMPLETE → INFRASTRUCTURE_BLOCKED (never provider-scored,
 *  never guessed). Replace criterion-by-criterion as the authoritative
 *  artifacts land and are independently validated. */
export function buildCandidateMath0EvaluatorAdapters(): EvaluatorAdapters {
  const blocked = (key: keyof typeof MATH0_CRITERION_BLOCKERS) =>
    async (): Promise<CriterionOutcome> => ({ ok: false, incomplete: MATH0_CRITERION_BLOCKERS[key] });
  return {
    nonCurriculum: blocked('nonCurriculum'),
    generalizable: blocked('generalizable'),
    composable: blocked('composable'),
    costReducing: blocked('costReducing'),
  };
}
