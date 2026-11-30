/**
 * ContradictionVector — Gap #10 + Gap #23 minimal vector schema +
 * Contradiction Impact Scorer (CIS) — VV.28.
 *
 * Design source:
 *   - Gap #10: structured contradiction-type label upstream of routing.
 *   - Gap #23: CIS — "Ranks contradictions by Structural depth, Frequency
 *     of surfacing, Recency. Produces an 'instability index' per
 *     primitive." (ECN_DESIGN_VS_IMPLEMENTATION_GAP.md line 178-179.)
 *
 * VV.28 directive Phase 2-3 fields, with CIS formula reported in
 * `VV28_CONTRADICTION_VECTOR_CHAIN_MAPPING.md` §C:
 *
 *     impactScore = clamp01(
 *         0.3 * severity
 *       + 0.3 * normalizedStructuralDepth
 *       + 0.2 * normalizedFrequency
 *       + 0.2 * normalizedRecency
 *     )
 *
 *     normalizedStructuralDepth = min(1, depth / 10)
 *     normalizedFrequency       = min(1, freqWithinWindow / 20)
 *     normalizedRecency         = exp(−Δrounds / 50)
 *
 * **Strict scope**: serializable, no hidden runtime state, no
 * test-suite-identifying labels. Pure computation; consumers may
 * attach the vector to failureMemory entries or governance summaries
 * but the vector itself does not steer solving.
 */

import type { ContradictionType } from './contradictionTaxonomy';

/**
 * The structured contradiction vector. Serializable; all fields are
 * primitive types or arrays of primitives.
 *
 * Fields per VV.28 directive Phase 2:
 *   - type:            classification result (from contradictionTaxonomy)
 *   - severity:        0..1, from classifier or carrier
 *   - structuralDepth: AST depth of the conflicting form (≥0)
 *   - frequency:       count of identical / similar vectors in a recent window
 *   - recency:         Δrounds since previous identical vector (0 = same round)
 *   - candidateId:     audit only (NOT a routing input)
 *   - techniqueId:     audit only
 *   - source:          stage tag — where the vector was constructed (e.g., 'iwnf', 'fnaz', 'gen')
 *   - goalSafe:        true / false / unknown — does this contradiction threaten goal-state?
 *   - scope:           'local' | 'global' — bounded by candidate or system-wide
 *   - evidence:        free-form audit string list
 *   - tags:            additional tags propagated into failureMemory
 *   - impactScore:     computed by CIS (0..1, normalized)
 */
export interface ContradictionVector {
  type: ContradictionType;
  severity: number;
  structuralDepth: number;
  frequency: number;
  recency: number;
  candidateId: string;
  techniqueId?: string;
  source: ContradictionVectorSource;
  goalSafe: GoalSafetyTriValue;
  scope: ContradictionScope;
  evidence: ReadonlyArray<string>;
  tags: ReadonlyArray<string>;
  impactScore: number;
  /** Generation round number (audit; not a routing input). */
  recordedAt: number;
}

/** Origin of the vector — which stage in the pipeline constructed it. */
export type ContradictionVectorSource =
  | 'generalization'   // generalization gate failed
  | 'euce'             // EUCE composite-score gate failed
  | 'iwnf'             // IWNF routing rejected (store_creh / hard_reject)
  | 'fnaz_shadow'      // FNAZ shadow eval failed
  | 'fnaz_expire'      // FNAZ TTL expired without graduation
  | 'cde'              // direct contradiction-detection output
  | 'unknown';

/** Three-valued goal-safety flag. */
export type GoalSafetyTriValue = 'true' | 'false' | 'unknown';

/** Scope of the contradiction's impact. */
export type ContradictionScope = 'local' | 'global';

/**
 * Input to the CIS scorer + vector builder.
 *
 * All fields optional; the builder fills sensible defaults.
 */
export interface ContradictionVectorBuilderInput {
  type: ContradictionType;
  severity?: number;
  /** AST depth of the conflicting form (≥0). Default 1 if not provided. */
  structuralDepth?: number;
  /** Count of similar vectors observed in the recent window. Default 0. */
  frequency?: number;
  /** Δ rounds since previous identical vector. Default 0 (just now). */
  recency?: number;
  candidateId: string;
  techniqueId?: string;
  source: ContradictionVectorSource;
  goalSafe?: GoalSafetyTriValue;
  scope?: ContradictionScope;
  evidence?: ReadonlyArray<string>;
  tags?: ReadonlyArray<string>;
  /** Current round counter (for `recordedAt`). Default 0 (not yet known). */
  currentRound?: number;
}

/** CIS weight configuration. Constants documented in VV28 mapping §C. */
export const CIS_WEIGHTS = Object.freeze({
  wSeverity: 0.3,
  wStructuralDepth: 0.3,
  wFrequency: 0.2,
  wRecency: 0.2,
});

/** Normalization caps (also per VV28 mapping §C). */
export const CIS_NORMALIZATION = Object.freeze({
  depthCap: 10,
  frequencyCap: 20,
  /**
   * Decay constant for recency in rounds. recency=0 → 1.0 (just now);
   * recency=50 → ~0.37; recency=200 → ~0.018.
   */
  recencyDecayRounds: 50,
});

/**
 * Compute the CIS impact score per VV28 mapping §C.
 *
 * Inputs are taken from the vector itself, so this function works on
 * either a partially-built vector (during construction) or a fully-built
 * one (for re-scoring after a counter update).
 */
export function computeImpactScore(input: {
  severity: number;
  structuralDepth: number;
  frequency: number;
  recency: number;
}): number {
  const sev = clamp01(input.severity);
  const depthN = Math.min(1, Math.max(0, input.structuralDepth) / CIS_NORMALIZATION.depthCap);
  const freqN = Math.min(1, Math.max(0, input.frequency) / CIS_NORMALIZATION.frequencyCap);
  const recN = Math.exp(-Math.max(0, input.recency) / CIS_NORMALIZATION.recencyDecayRounds);

  const raw =
    CIS_WEIGHTS.wSeverity * sev +
    CIS_WEIGHTS.wStructuralDepth * depthN +
    CIS_WEIGHTS.wFrequency * freqN +
    CIS_WEIGHTS.wRecency * recN;

  return clamp01(raw);
}

/**
 * Build a ContradictionVector from structured input. Fills sensible
 * defaults for optional fields and computes the CIS impact score.
 *
 * **No test-suite-identifying labels accepted**. The `evidence` and
 * `tags` arrays are free-form strings (audit metadata), but per
 * directive must not encode problem-source identifiers / seeds /
 * shape-family classifiers / validity-flag metadata / staged-suite
 * identifiers as routing inputs. The vector's TYPE + structural
 * fields drive downstream consumers; evidence/tags are audit-only.
 */
export function buildContradictionVector(
  input: ContradictionVectorBuilderInput,
): ContradictionVector {
  const severity = clamp01(input.severity ?? 0.5);
  const structuralDepth = Math.max(0, Math.round(input.structuralDepth ?? 1));
  const frequency = Math.max(0, Math.round(input.frequency ?? 0));
  const recency = Math.max(0, Math.round(input.recency ?? 0));

  const impactScore = computeImpactScore({
    severity, structuralDepth, frequency, recency,
  });

  return Object.freeze({
    type: input.type,
    severity,
    structuralDepth,
    frequency,
    recency,
    candidateId: input.candidateId,
    techniqueId: input.techniqueId,
    source: input.source,
    goalSafe: input.goalSafe ?? 'unknown',
    scope: input.scope ?? 'local',
    evidence: Object.freeze([...(input.evidence ?? [])]),
    tags: Object.freeze([...(input.tags ?? [])]),
    impactScore,
    recordedAt: input.currentRound ?? 0,
  }) as ContradictionVector;
}

/**
 * Best-effort AST-depth estimate from a formula string. Reuses the
 * paren-aware scan pattern used in `mleSelector.computeAstDepth` but
 * returns 1 for atomic forms and propagates depth through standard
 * propositional connectives + leading negation.
 *
 * Used by the builder when callers don't supply an explicit
 * structuralDepth and the conflicting form is a string. Conservative
 * caller behavior is encouraged — pass `structuralDepth` directly when
 * known.
 */
export function estimateStructuralDepth(formula: string | undefined): number {
  if (!formula) return 1;
  let f = formula.trim();
  while (f.length >= 2 && f.startsWith('(') && f.endsWith(')')) {
    let depth = 0;
    let outerWraps = true;
    for (let i = 0; i < f.length - 1; i++) {
      if (f[i] === '(') depth++;
      else if (f[i] === ')') depth--;
      if (depth === 0) { outerWraps = false; break; }
    }
    if (!outerWraps) break;
    f = f.slice(1, -1).trim();
  }
  if (f.length === 0 || f === '⊥') return 1;

  let depth = 0;
  let topBicond = -1, topImpl = -1, topDisj = -1, topConj = -1;
  for (let i = 0; i < f.length; i++) {
    const c = f[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (depth === 0) {
      if (c === '↔' && topBicond === -1) topBicond = i;
      else if (c === '→' && topImpl === -1) topImpl = i;
      else if (c === '∨' && topDisj === -1) topDisj = i;
      else if (c === '∧' && topConj === -1) topConj = i;
    }
  }
  let splitAt = -1;
  if (topBicond !== -1) splitAt = topBicond;
  else if (topImpl !== -1) splitAt = topImpl;
  else if (topDisj !== -1) splitAt = topDisj;
  else if (topConj !== -1) splitAt = topConj;
  if (splitAt !== -1) {
    return 1 + Math.max(
      estimateStructuralDepth(f.slice(0, splitAt)),
      estimateStructuralDepth(f.slice(splitAt + 1)),
    );
  }
  if (f.startsWith('¬')) return 1 + estimateStructuralDepth(f.slice(1));
  return 1;
}

/**
 * Optional helper: serialize a vector to a canonical signature string
 * for frequency/recency tracking. Two vectors with the same signature
 * are considered "identical" by the CIS frequency counter.
 *
 * Signature shape (audit-friendly): `${type}|${candidateId}|${techniqueId ?? '-'}|${source}|${scope}`.
 *
 * NOT used for routing decisions — solely a frequency-bucket key.
 */
export function vectorSignature(vector: ContradictionVector): string {
  return `${vector.type}|${vector.candidateId}|${vector.techniqueId ?? '-'}|${vector.source}|${vector.scope}`;
}

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------

function clamp01(x: number): number {
  if (!isFinite(x)) return 0;
  return Math.max(0, Math.min(1, x));
}
