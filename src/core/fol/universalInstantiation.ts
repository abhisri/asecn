/**
 * FOL universal-instantiation — VV.59.
 *
 * The Stage-1 FOL mutation operator: given a `∀x φ(x)` premise and a
 * witness constant `c` already present in the problem, produce
 * `φ[x := c]` via capture-avoiding substitution.
 *
 * Pure module: takes `(premises: string[], conclusion: string)` and
 * returns `FOLInstantiationCandidate[]`. Does NOT touch global state,
 * does NOT call the verifier, does NOT call MAL. The hook in
 * `discoveryLoop.attemptFolUniversalInstantiation` drives this module
 * and is responsible for verification, MAL audit, and lifecycle
 * bookkeeping via `ContextLedger`.
 *
 * The mutation operator's logical shape:
 *
 *   ∀x φ(x), constant c    →    φ[x := c]
 *
 * Bounded witness rule (per VV.56 audit §6 + VV.59 directive Phase 1):
 *
 *   witnesses(problem) = ⋃ freeConstants(p) for p ∈ (premises ∪ {conclusion})
 *
 * No generated constants. No fresh witnesses. No existential
 * witnesses. No function terms. No equality. No Skolemization. No
 * quantifier swap.
 *
 * Per `core/VV59_FOL_UNIVERSAL_INSTANTIATION_MAP.md` Q4, Q5, Q6.
 */

import {
  containsFOLSyntax,
  parseFOLFormula,
} from './parser';
import {
  collectGroundSubterms,
  serializeFolTerm,
  serializeFormula,
  substituteTerm,
} from './substitution';
import { FOLFormula, FOLTerm } from './types';

// =============================================================================
// TYPES
// =============================================================================

/**
 * One universal-instantiation candidate produced by enumerating
 * (∀-premise, witness-constant) pairs over a problem.
 *
 * The caller (DiscoveryLoop hook) consumes the `instantiatedFormula`
 * string and pushes it onto the augmented premise set for the
 * recursive `runRound`.
 */
export interface FOLInstantiationCandidate {
  /** Index into the original premises array (for traceability). */
  readonly premiseIndex: number;
  /** Source ∀ premise (string form, exactly as it appeared in `premises[i]`). */
  readonly sourcePremise: string;
  /** Bound variable being instantiated (e.g., "x" for `∀x …`). */
  readonly boundVariable: string;
  /** Witness constant drawn from `freeConstants(problem)`. */
  readonly witness: string;
  /** φ[x := witness], serialized as a string. */
  readonly instantiatedFormula: string;
}

/**
 * Pre-result diagnostic. When `enumerateUniversalInstantiations`
 * cannot produce any candidates, the `reason` field explains why
 * (no ∀ premises / no constants / parse failure / arity mismatch /
 * etc.). The DiscoveryLoop hook emits a single MAL event with this
 * reason when no candidates were generated.
 */
export interface FOLInstantiationDiagnostic {
  readonly candidates: ReadonlyArray<FOLInstantiationCandidate>;
  readonly witnessesFound: ReadonlyArray<string>;
  readonly forallPremiseCount: number;
  readonly skippedPremises: ReadonlyArray<{
    readonly index: number;
    readonly premise: string;
    readonly reason: string;
  }>;
  readonly noCandidatesReason?: string;
}

// =============================================================================
// PRIMARY ENTRY POINT
// =============================================================================

/**
 * Enumerate all universal-instantiation candidates for a problem.
 *
 * Algorithm:
 *   1. Parse every premise + conclusion as a FOL formula via
 *      `parseFOLFormula`. Formulas that don't contain FOL syntax,
 *      or that fail to parse, are SKIPPED (conservative).
 *   2. Collect the witness set:
 *        witnesses = ⋃ freeConstants(parsed)
 *      across all parsed formulas. If the witness set is empty,
 *      return zero candidates with reason='no_constants'.
 *   3. For each parsed premise whose top-level node is `forall`,
 *      and for each witness:
 *        - substitute the constant for the bound variable using
 *          VV.57 capture-avoiding `substituteTerm`;
 *        - serialize the result via `serializeFormula`;
 *        - re-parse the serialization as a sanity check (rejects
 *          any conservative arity / parse-failure case);
 *        - emit one `FOLInstantiationCandidate`.
 *
 * Stage 1 scope guards:
 *   - No EXISTS instantiation (the directive's "existential
 *     witnesses" hard-stop). Premises with `exists` at the top
 *     level are skipped with reason='exists_not_supported'.
 *   - No function terms (parser doesn't model them; if a future
 *     extension adds them, this module rejects them via parse
 *     failure on the substituted result).
 *   - No generated constants — the witness set is a strict subset
 *     of `freeConstants(problem)`.
 *
 * The result is a flat array of candidates; ordering is
 * (forall-premise-index ASC, witness-encounter-order). Determinism is
 * preserved by always iterating premises in index order and
 * witnesses in their first-encounter order.
 */
export function enumerateUniversalInstantiations(
  premises: readonly string[],
  conclusion: string,
): FOLInstantiationDiagnostic {
  const skipped: { index: number; premise: string; reason: string }[] = [];

  // ─── Parse every formula in the problem ──────────────────────────────────
  // We collect the parsed shape (or `null`) for each premise so we can
  // (a) detect ∀-shaped premises (instantiation sources) and (b) extract
  // constants from non-∀ premises (witness pool).
  const parsedPremises: (FOLFormula | null)[] = premises.map((p, i) => {
    if (!containsFOLSyntax(p)) {
      // Propositional premise — contributes no FOL data to instantiation.
      return null;
    }
    const parsed = parseFOLFormula(p);
    if (parsed === null) {
      skipped.push({ index: i, premise: p, reason: 'parse_failed' });
    }
    return parsed;
  });

  // Parse conclusion too (contributes to witness pool but not as instantiation source).
  const parsedConclusion: FOLFormula | null = containsFOLSyntax(conclusion)
    ? parseFOLFormula(conclusion)
    : null;

  // ─── Collect witness set ────────────────────────────────────────────────
  // Per VV.59 directive Phase 1 bounded witness rule:
  //   witnesses = ⋃ freeConstants(p) for p ∈ (premises ∪ {conclusion})
  // Order is preserved by first-encounter (Map insertion order in JS).
  // Stage-4 FOL: witnesses are GROUND SUBTERMS of premises+conclusion (constants
  // AND ground function applications like `f(a)`, `f(f(a))`) — bounded by the
  // problem's term structure, so nested function targets (`P(f(f(a)))`) are
  // reachable without an unbounded term generator. Pre-Stage-4 (no function
  // terms) this reduces exactly to the free-constant set.
  const witnessOrder: string[] = [];
  const witnessTerms: FOLTerm[] = [];
  const witnessSet = new Set<string>();
  const addWitness = (t: FOLTerm): void => {
    const key = serializeFolTerm(t);
    if (!witnessSet.has(key)) { witnessSet.add(key); witnessOrder.push(key); witnessTerms.push(t); }
  };
  for (const p of parsedPremises) {
    if (p === null) continue;
    for (const t of collectGroundSubterms(p)) addWitness(t);
  }
  if (parsedConclusion !== null) {
    for (const t of collectGroundSubterms(parsedConclusion)) addWitness(t);
  }

  // ─── Identify ∀-shaped premises ──────────────────────────────────────────
  const forallPremises: { index: number; node: { kind: 'forall'; variable: string; body: FOLFormula }; source: string }[] = [];
  for (let i = 0; i < parsedPremises.length; i++) {
    const p = parsedPremises[i];
    if (p === null) continue;
    if (p.kind === 'forall') {
      forallPremises.push({ index: i, node: p, source: premises[i] });
    } else if (p.kind === 'exists') {
      // Stage 1: EXISTS not supported as instantiation source.
      // (Existential elimination is a distinct deduction step;
      // implementing it requires Skolemization or assumption
      // introduction, both explicitly excluded from VV.59.)
      skipped.push({ index: i, premise: premises[i], reason: 'exists_not_supported' });
    }
    // Non-∀ FOL premises (e.g., `P(a)`, `P(a)→Q(a)`) are valid but
    // not instantiation sources; they're silently ignored as "no ∀
    // to expand", not added to `skipped`.
  }

  // ─── Early exit: no ∀ premises ───────────────────────────────────────────
  if (forallPremises.length === 0) {
    return {
      candidates: [],
      witnessesFound: witnessOrder,
      forallPremiseCount: 0,
      skippedPremises: skipped,
      noCandidatesReason: 'no_forall_premises',
    };
  }

  // ─── Early exit: no witnesses ────────────────────────────────────────────
  // Per directive Phase 1 §"If no constants exist in the problem, the recipe
  // should generate zero candidates and record a conservative reason."
  if (witnessOrder.length === 0) {
    return {
      candidates: [],
      witnessesFound: [],
      forallPremiseCount: forallPremises.length,
      skippedPremises: skipped,
      noCandidatesReason: 'no_constants',
    };
  }

  // ─── Enumerate (∀-premise × witness) cross product ──────────────────────
  const candidates: FOLInstantiationCandidate[] = [];
  for (const fp of forallPremises) {
    for (let wi = 0; wi < witnessTerms.length; wi++) {
      const witnessTerm = witnessTerms[wi];
      const witness = witnessOrder[wi]; // serialized form (for the candidate record)
      // VV.57 capture-avoiding substitution applied to the BODY of
      // the ∀ formula (not the whole forall node — we're discharging
      // the binder). The bound variable from the forall node is the
      // substitution target; the witness term may be a constant OR a
      // ground function application (Stage-4 FOL).
      let instantiated: FOLFormula;
      try {
        instantiated = substituteTerm(
          fp.node.body,
          fp.node.variable,
          witnessTerm,
        );
      } catch (e: any) {
        // VV.57 substituteTerm should not throw on Stage 1 shapes; if
        // it does (e.g., due to a future term extension producing
        // capture clashes the helper cannot resolve), reject
        // conservatively.
        skipped.push({
          index: fp.index,
          premise: fp.source,
          reason: `substitution_threw:${(e?.message ?? 'unknown').slice(0, 60)}`,
        });
        continue;
      }

      // Serialize back to string. The string form is what the
      // DiscoveryLoop will splice into the augmented premise set.
      const serialized = serializeFormula(instantiated);

      // Sanity: re-parse the serialization to confirm the result is
      // a well-formed FOL formula (catches arity mismatch in the
      // forward direction even though substitution can't produce
      // arity changes for Stage 1 shapes; this is the conservative
      // arity guard from Q6).
      const reparsed = parseFOLFormula(serialized);
      if (reparsed === null) {
        skipped.push({
          index: fp.index,
          premise: fp.source,
          reason: `roundtrip_parse_failed:${serialized.slice(0, 40)}`,
        });
        continue;
      }

      candidates.push({
        premiseIndex: fp.index,
        sourcePremise: fp.source,
        boundVariable: fp.node.variable,
        witness,
        instantiatedFormula: serialized,
      });
    }
  }

  return {
    candidates,
    witnessesFound: witnessOrder,
    forallPremiseCount: forallPremises.length,
    skippedPremises: skipped,
  };
}

// =============================================================================
// CONVENIENCE
// =============================================================================

/**
 * Quick check: does the problem contain at least one ∀-prefixed FOL
 * premise? Used by the DiscoveryLoop hook as a fast pre-filter to
 * avoid even attempting parse work for propositional cells.
 */
export function hasUniversalPremise(premises: readonly string[]): boolean {
  for (const p of premises) {
    if (!containsFOLSyntax(p)) continue;
    const parsed = parseFOLFormula(p);
    if (parsed !== null && parsed.kind === 'forall') return true;
  }
  return false;
}
