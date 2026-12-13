/**
 * Frozen 10-Rule Spatial Foundation & Deterministic Static 2-Step Composition Baseline.
 *
 * ZERO modifications to `src/domains/spatialGeoPack.ts`.
 *
 * Supplies a partial, explicitly disclosed 10-axiom foundation spanning the
 * frozen fixed-view orthographic predicates (not claimed complete for all valid
 * spatial statements), plus:
 *   - `synthesizeStatic2StepComposites`: deterministic, task-independent 2-step
 *     pairwise compositions of the supplied foundation under finite bounds.
 *   - `sampleStaticSubsetFreeze`: deterministic Mulberry32 seeded random subsets
 *     of the static 2-step pool over the identical 10-rule foundation.
 *   - `analyzeLibraryCoverageAndComplexity`: compares practiced vs static pool
 *     membership, arity distributions, and parent derivation counts so the
 *     random-subset baseline is honestly contextualized.
 */

import { Term, V, App, collectVars, substitute, termKey } from '../core/term';
import { BudgetStop, DomainPack } from '../core/domainPack';
import { DomainProblem, EngineFreeze, LearnedRule, UniversalECN } from '../core/universalEngine';
import { checkRuleStructuralEquivalence } from '../core/governance';
import { createSpatialGeoPack, parseSpatialGeo } from './spatialGeoPack';

export const SPATIAL_SYMMETRIC_OPS: readonly string[] = Object.freeze(['disjoint_xy', 'touch_x']);
export const SPATIAL_SYMMETRIC_OP_SET: ReadonlySet<string> = new Set(SPATIAL_SYMMETRIC_OPS);

export const STATIC_2STEP_GRAMMAR_DISCLOSURE = Object.freeze({
  grammarName: 'flat-unification-with-declared-symmetric-op-swap-2step-single-slot',
  exhaustiveSemanticPool: false,
  symmetricOpsCovered: SPATIAL_SYMMETRIC_OPS,
  description:
    'Deterministic enumeration of ordered pairs (r1, r2) from the supplied 10-rule spatial foundation where r1.conclusion unifies with one premise slot of r2 (including swapped operand orientation for declared symmetric predicates disjoint_xy and touch_x), subject to trivial-echo removal, maxArity cap, and bounded alpha/premise-permutation/symmetry structural deduplication. Does NOT enumerate 3+-step compositions, simultaneous multi-slot unifications, or non-foundation geometric laws.',
});

export interface SpatialFoundationAxiom {
  readonly name: string;
  readonly premises: readonly string[];
  readonly goal: string;
  readonly note: string;
}

/**
 * Frozen 10-rule supplied foundation for spatial evaluation preparation.
 * Disclosed as supplied knowledge; withheld from the neutral external author.
 * Deliberately partial (does not cover every valid entailment over the 8 predicates).
 */
export const SPATIAL_FOUNDATION_10: readonly SpatialFoundationAxiom[] = Object.freeze([
  Object.freeze({
    name: 'sf01_trans_left_of',
    premises: Object.freeze(['left_of(A, B)', 'left_of(B, C)']),
    goal: 'left_of(A, C)',
    note: 'Transitivity of strict horizontal separation',
  }),
  Object.freeze({
    name: 'sf02_trans_above',
    premises: Object.freeze(['above(A, B)', 'above(B, C)']),
    goal: 'above(A, C)',
    note: 'Transitivity of strict vertical separation',
  }),
  Object.freeze({
    name: 'sf03_trans_in_front',
    premises: Object.freeze(['in_front(A, B)', 'in_front(B, C)']),
    goal: 'in_front(A, C)',
    note: 'Transitivity of strict camera-ray depth ordering',
  }),
  Object.freeze({
    name: 'sf04_trans_covers_xy',
    premises: Object.freeze(['covers_xy(A, B)', 'covers_xy(B, C)']),
    goal: 'covers_xy(A, C)',
    note: 'Transitivity of 2D orthographic silhouette coverage',
  }),
  Object.freeze({
    name: 'sf05_trans_occludes',
    premises: Object.freeze(['occludes(A, B)', 'occludes(B, C)']),
    goal: 'occludes(A, C)',
    note: 'Transitivity of complete orthographic occlusion',
  }),
  Object.freeze({
    name: 'sf06_inside_to_covers',
    premises: Object.freeze(['inside_3d(A, B)']),
    goal: 'covers_xy(B, A)',
    note: '3D box containment implies outer 2D orthographic coverage of inner box',
  }),
  Object.freeze({
    name: 'sf07_covers_left_prop',
    premises: Object.freeze(['covers_xy(A, B)', 'left_of(A, C)']),
    goal: 'left_of(B, C)',
    note: 'Covered inner projection inherits outer strict left separation',
  }),
  Object.freeze({
    name: 'sf08_covers_disjoint_prop',
    premises: Object.freeze(['covers_xy(A, B)', 'disjoint_xy(A, C)']),
    goal: 'disjoint_xy(B, C)',
    note: 'Covered inner projection inherits outer 2D disjointness',
  }),
  Object.freeze({
    name: 'sf09_left_to_disjoint',
    premises: Object.freeze(['left_of(A, B)']),
    goal: 'disjoint_xy(A, B)',
    note: 'Strict horizontal separation implies 2D disjointness',
  }),
  Object.freeze({
    name: 'sf10_occ_intro',
    premises: Object.freeze(['in_front(A, B)', 'covers_xy(A, B)']),
    goal: 'occludes(A, B)',
    note: 'Strict depth ordering plus 2D coverage entails complete occlusion',
  }),
]);

export const RANDOM_SUBSET_SEEDS: readonly number[] = Object.freeze([101, 202, 303, 404, 505]);

export interface NativeCheckCounts {
  readonly premiseChecks: number;
  readonly entailmentChecks: number;
  readonly totalChecks: number;
}

export function createObservedSpatialPack(): {
  pack: DomainPack;
  snapshot: () => NativeCheckCounts;
  delta: (since: NativeCheckCounts) => NativeCheckCounts;
} {
  let premiseChecks = 0;
  let entailmentChecks = 0;
  let totalChecks = 0;
  const pack = createSpatialGeoPack({
    solverCheckHook: async (stage) => {
      totalChecks++;
      if (stage === 'premise-consistency') premiseChecks++;
      else entailmentChecks++;
      return null;
    },
  });
  const snapshot = (): NativeCheckCounts => ({ premiseChecks, entailmentChecks, totalChecks });
  const delta = (since: NativeCheckCounts): NativeCheckCounts => ({
    premiseChecks: premiseChecks - since.premiseChecks,
    entailmentChecks: entailmentChecks - since.entailmentChecks,
    totalChecks: totalChecks - since.totalChecks,
  });
  return { pack, snapshot, delta };
}

export function hydrateSpatialFoundation(): DomainProblem[] {
  return SPATIAL_FOUNDATION_10.map((a) => ({
    name: a.name,
    premises: a.premises.map(parseSpatialGeo),
    goal: parseSpatialGeo(a.goal),
  }));
}

export async function buildSpatialFoundationFreeze(maxVerifierCalls = 200): Promise<{
  freeze: EngineFreeze;
  admitted: number;
  packCalls: number;
  nativeChecks: NativeCheckCounts;
  wallMs: number;
  ledger: ReturnType<UniversalECN['getCostLedgerSnapshot']>;
}> {
  const t0 = Date.now();
  const obs = createObservedSpatialPack();
  const ecn = new UniversalECN(obs.pack, {
    maxVerifierCalls,
    maxClimbDepth: 2,
    maxBranchesPerNode: 8,
    enableSchematicProposer: false,
    enableAtomicBricks: false,
    enableAutoContradictionGuards: false,
    enableGovernedAdmission: true,
    enableCostLedger: true,
  });
  const n0 = obs.snapshot();
  const res = await ecn.trainFoundation(hydrateSpatialFoundation());
  return {
    freeze: ecn.exportFreeze(),
    admitted: res.admitted,
    packCalls: res.calls,
    nativeChecks: obs.delta(n0),
    wallMs: Date.now() - t0,
    ledger: ecn.getCostLedgerSnapshot(),
  };
}

// ── Deterministic Static 2-Step Composition Synthesizer ──────────────────────

function renameVarsWithPrefix(terms: readonly Term[], prefix: string): Term[] {
  const vars = new Set<string>();
  for (const t of terms) collectVars(t, vars);
  const env = new Map<string, Term>();
  let idx = 0;
  for (const v of [...vars].sort()) {
    env.set(v, V(`${prefix}${idx++}`));
  }
  return terms.map((t) => substitute(t, env));
}

function resolveVar(name: string, binds: Map<string, string>): string {
  let cur = name;
  const seen = new Set<string>();
  while (binds.has(cur) && !seen.has(cur)) {
    seen.add(cur);
    cur = binds.get(cur)!;
  }
  return cur;
}

function unifyFlatPair(a: Term, bArgs: readonly Term[]): Map<string, Term> | null {
  if (a.kind !== 'app' || a.args.length !== bArgs.length) return null;
  const binds = new Map<string, string>();
  for (let i = 0; i < a.args.length; i++) {
    const ai = a.args[i];
    const bi = bArgs[i];
    if (ai.kind !== 'var' || bi.kind !== 'var') return null;
    const ra = resolveVar(ai.name, binds);
    const rb = resolveVar(bi.name, binds);
    if (ra !== rb) {
      if (ra < rb) binds.set(rb, ra);
      else binds.set(ra, rb);
    }
  }
  const out = new Map<string, Term>();
  for (const k of binds.keys()) {
    out.set(k, V(resolveVar(k, binds)));
  }
  return out;
}

/**
 * Unify two flat binary/n-ary predicate atoms, returning both the positional
 * MGU and (when `a.op` is in `symOps`) the operand-swapped MGU variant.
 */
function unifyFlatAtomsVariants(a: Term, b: Term, symOps: ReadonlySet<string>): Map<string, Term>[] {
  if (a.kind !== 'app' || b.kind !== 'app' || a.op !== b.op || a.args.length !== b.args.length) {
    return [];
  }
  const out: Map<string, Term>[] = [];
  const direct = unifyFlatPair(a, b.args);
  if (direct) out.push(direct);
  if (b.args.length === 2 && symOps.has(a.op)) {
    const swapped = unifyFlatPair(a, [b.args[1], b.args[0]]);
    if (swapped) out.push(swapped);
  }
  return out;
}

function normalizeSchematicRuleTerms(
  premises: readonly Term[],
  conclusion: Term,
  symOps: ReadonlySet<string> = SPATIAL_SYMMETRIC_OP_SET,
): {
  premises: Term[];
  conclusion: Term;
} {
  const deduped: Term[] = [];
  const seenP = new Set<string>();
  for (const p of premises) {
    let k = termKey(p);
    if (p.kind === 'app' && p.args.length === 2 && symOps.has(p.op)) {
      const k0 = termKey(p.args[0]);
      const k1 = termKey(p.args[1]);
      k = k0 <= k1 ? `${p.op}(${k0},${k1})` : `${p.op}(${k1},${k0})`;
    }
    if (!seenP.has(k)) {
      seenP.add(k);
      deduped.push(p);
    }
  }
  const map = new Map<string, string>();
  let seq = 0;
  const walk = (t: Term): Term => {
    if (t.kind === 'var') {
      let r = map.get(t.name);
      if (!r) {
        r = `?${seq++}`;
        map.set(t.name, r);
      }
      return V(r);
    }
    if (t.kind === 'const') return t;
    return App(t.op, t.args.map(walk));
  };
  return { premises: deduped.map(walk), conclusion: walk(conclusion) };
}

function concreteBirthFromSchematic(
  name: string,
  premises: readonly Term[],
  conclusion: Term,
): DomainProblem {
  const vars = new Set<string>();
  for (const p of premises) collectVars(p, vars);
  collectVars(conclusion, vars);
  const env = new Map<string, Term>();
  let idx = 0;
  for (const v of [...vars].sort()) {
    env.set(v, V(`Obj_${idx++}`));
  }
  return {
    name,
    premises: premises.map((p) => substitute(p, env)),
    goal: substitute(conclusion, env),
  };
}

export interface Static2StepOptions {
  maxCandidates?: number;
  maxVerifierCalls?: number;
  maxArity?: number;
  maxEquivalenceBacktrackSteps?: number;
}

export interface Static2StepResult {
  readonly freeze: EngineFreeze;
  readonly grammarDisclosure: typeof STATIC_2STEP_GRAMMAR_DISCLOSURE;
  readonly baseFoundationCount: number;
  readonly candidatesEnumerated: number;
  readonly duplicatesSkipped: number;
  readonly incompleteEquivalenceChecks: number;
  readonly deduplicationComplete: boolean;
  readonly admittedCount: number;
  readonly truncatedByBudget: boolean;
  readonly truncatedByCandidateCap: boolean;
  readonly packCalls: number;
  readonly nativeChecks: NativeCheckCounts;
  readonly wallMs: number;
  readonly ledger: ReturnType<UniversalECN['getCostLedgerSnapshot']>;
}

/**
 * Deterministically synthesize task-independent 2-step pairwise compositions
 * `(r1, r2)` of the supplied foundation rules under declared finite bounds,
 * deduplicating with bounded alpha/premise-permutation/symmetry isomorphism.
 * Charges every verification & admission call in `CostLedger` and native checks.
 */
export async function synthesizeStatic2StepComposites(
  foundationFreeze: EngineFreeze,
  options: Static2StepOptions = {},
): Promise<Static2StepResult> {
  const maxCandidates = options.maxCandidates ?? 128;
  const maxVerifierCalls = options.maxVerifierCalls ?? 500;
  const maxArity = options.maxArity ?? 4;
  const maxEquivalenceBacktrackSteps = options.maxEquivalenceBacktrackSteps ?? 2000;
  const t0 = Date.now();

  const obs = createObservedSpatialPack();
  const ecn = new UniversalECN(obs.pack, {
    maxVerifierCalls,
    maxClimbDepth: 2,
    maxBranchesPerNode: 8,
    enableSchematicProposer: false,
    enableAtomicBricks: false,
    enableAutoContradictionGuards: false,
    enableGovernedAdmission: true,
    admissionPolicy: { maxStoredRules: 256 },
    enableCostLedger: true,
  });
  ecn.importFreeze(foundationFreeze);

  const baseRules = [...ecn.getActiveRules()].sort((a, b) => a.id.localeCompare(b.id));
  const acceptedSchemas: Array<{ premises: readonly Term[]; conclusion: Term }> = baseRules.map((r) => ({
    premises: r.premises,
    conclusion: r.conclusion,
  }));

  const n0 = obs.snapshot();
  let candidatesEnumerated = 0;
  let duplicatesSkipped = 0;
  let incompleteEquivalenceChecks = 0;
  let admittedCount = 0;
  let truncatedByBudget = false;
  let truncatedByCandidateCap = false;

  outer: for (const r1 of baseRules) {
    for (const r2 of baseRules) {
      const r1Terms = renameVarsWithPrefix([...r1.premises, r1.conclusion], 'L_');
      const r1Prems = r1Terms.slice(0, -1);
      const r1Conc = r1Terms[r1Terms.length - 1];

      const r2Terms = renameVarsWithPrefix([...r2.premises, r2.conclusion], 'R_');
      const r2Prems = r2Terms.slice(0, -1);
      const r2Conc = r2Terms[r2Terms.length - 1];

      for (let slot = 0; slot < r2Prems.length; slot++) {
        const mgus = unifyFlatAtomsVariants(r1Conc, r2Prems[slot], SPATIAL_SYMMETRIC_OP_SET);
        for (const mgu of mgus) {
          const combinedPrems = [
            ...r1Prems.map((p) => substitute(p, mgu)),
            ...r2Prems.filter((_, i) => i !== slot).map((p) => substitute(p, mgu)),
          ];
          const combinedConc = substitute(r2Conc, mgu);

          // Skip trivial echo where conclusion already equals (or symmetrically equals) a premise
          const echo = combinedPrems.some((p) => {
            if (termKey(p) === termKey(combinedConc)) return true;
            if (
              p.kind === 'app' &&
              combinedConc.kind === 'app' &&
              p.op === combinedConc.op &&
              p.args.length === 2 &&
              combinedConc.args.length === 2 &&
              SPATIAL_SYMMETRIC_OP_SET.has(p.op)
            ) {
              return (
                termKey(p.args[0]) === termKey(combinedConc.args[1]) &&
                termKey(p.args[1]) === termKey(combinedConc.args[0])
              );
            }
            return false;
          });
          if (echo) continue;

          const norm = normalizeSchematicRuleTerms(combinedPrems, combinedConc, SPATIAL_SYMMETRIC_OP_SET);
          if (norm.premises.length === 0 || norm.premises.length > maxArity) continue;

          let isDuplicate = false;
          for (const existing of acceptedSchemas) {
            const eq = checkRuleStructuralEquivalence(
              norm,
              existing,
              SPATIAL_SYMMETRIC_OP_SET,
              { maxBacktrackSteps: maxEquivalenceBacktrackSteps },
            );
            if (eq === 'equivalent') {
              isDuplicate = true;
              break;
            }
            if (eq === 'incomplete') {
              incompleteEquivalenceChecks++;
            }
          }
          if (isDuplicate) {
            duplicatesSkipped++;
            continue;
          }
          acceptedSchemas.push(norm);

          if (candidatesEnumerated >= maxCandidates) {
            truncatedByCandidateCap = true;
            break outer;
          }
          candidatesEnumerated++;

          const birth = concreteBirthFromSchematic(
            `static2step_${candidatesEnumerated}_${r1.id}_${r2.id}`,
            norm.premises,
            norm.conclusion,
          );
          try {
            const admitted = await ecn.admitSchematicRule(
              { premises: norm.premises, conclusion: norm.conclusion },
              birth,
              'self-curriculum',
              [r1.id, r2.id],
            );
            if (admitted) admittedCount++;
          } catch (err) {
            if (err instanceof BudgetStop) {
              truncatedByBudget = true;
              break outer;
            }
            throw err;
          }
        }
      }
    }
  }

  return {
    freeze: ecn.exportFreeze(),
    grammarDisclosure: STATIC_2STEP_GRAMMAR_DISCLOSURE,
    baseFoundationCount: baseRules.length,
    candidatesEnumerated,
    duplicatesSkipped,
    incompleteEquivalenceChecks,
    deduplicationComplete: incompleteEquivalenceChecks === 0,
    admittedCount,
    truncatedByBudget,
    truncatedByCandidateCap,
    packCalls: ecn.verifier.calls,
    nativeChecks: obs.delta(n0),
    wallMs: Date.now() - t0,
    ledger: ecn.getCostLedgerSnapshot(),
  };
}

// ── Deterministic Seeded Random Subset Sampler ───────────────────────────────

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build a deterministic seeded random subset of `k` added composites from
 * `staticFreeze` while preserving the EXACT common foundation rule order
 * (`origin === 'foundation'`) and preserving the exact `staticFreeze` pool
 * ordering among selected composites so only subset membership varies.
 */
export function sampleStaticSubsetFreeze(
  staticFreeze: EngineFreeze,
  k: number,
  seed: number,
): {
  freeze: EngineFreeze;
  sampledIds: string[];
  orderingPolicy: 'preserve-foundation-and-static-pool-order-membership-only';
} {
  // Preserve exact admission order of shared foundation rules across all arms (R1, R2, ..., R10)
  const foundations = staticFreeze.rules.filter((r) => r.origin === 'foundation');
  const pool = staticFreeze.rules.filter((r) => r.origin !== 'foundation' && r.active);
  const poolOrderIndex = new Map<string, number>();
  pool.forEach((r, idx) => poolOrderIndex.set(r.id, idx));

  const rng = mulberry32(seed);
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const chosen = shuffled
    .slice(0, Math.max(0, Math.min(k, shuffled.length)))
    .sort((a, b) => (poolOrderIndex.get(a.id) ?? 0) - (poolOrderIndex.get(b.id) ?? 0));
  const freeze: EngineFreeze = JSON.parse(
    JSON.stringify({
      ...staticFreeze,
      rules: [...foundations, ...chosen],
    }),
  );
  return {
    freeze,
    sampledIds: chosen.map((r) => r.id),
    orderingPolicy: 'preserve-foundation-and-static-pool-order-membership-only',
  };
}

export interface LibraryComplexitySummary {
  readonly addedRuleCount: number;
  readonly arityHistogram: Record<string, number>;
  /** Count of distinct recorded parent rule IDs on each rule (NOT primitive derivation length). */
  readonly distinctRecordedParentIdsHistogram: Record<string, number>;
  /** Number of rules with explicitly known primitive derivation length (0 under current LearnedRule schema). */
  readonly primitiveDerivationLengthKnownCount: number;
  readonly primitiveDerivationLengthHistogram: Record<string, number> | null;
  readonly primitiveDerivationLengthNote: string;
}

function summarizeAddedRules(rules: readonly LearnedRule[]): LibraryComplexitySummary {
  const arityHistogram: Record<string, number> = {};
  const distinctRecordedParentIdsHistogram: Record<string, number> = {};
  for (const r of rules) {
    const ak = String(r.arity);
    arityHistogram[ak] = (arityHistogram[ak] ?? 0) + 1;
    const distinctParents = new Set(r.parents).size;
    const pk = String(distinctParents);
    distinctRecordedParentIdsHistogram[pk] = (distinctRecordedParentIdsHistogram[pk] ?? 0) + 1;
  }
  return {
    addedRuleCount: rules.length,
    arityHistogram,
    distinctRecordedParentIdsHistogram,
    primitiveDerivationLengthKnownCount: 0,
    primitiveDerivationLengthHistogram: null,
    primitiveDerivationLengthNote:
      'Primitive derivation length is not recorded by the current LearnedRule schema; distinctRecordedParentIdsHistogram counts distinct recorded parent rule IDs only.',
  };
}

/**
 * Compare practiced added composites against the static 2-step pool using
 * bounded alpha-renaming, premise-permutation, and declared symmetric-op
 * structural equivalence. Incomplete equivalence checks are reported explicitly
 * rather than counted as non-membership.
 */
export function analyzeLibraryCoverageAndComplexity(
  practicedFreeze: EngineFreeze,
  staticFreeze: EngineFreeze,
  options: { maxBacktrackSteps?: number; symmetricOps?: ReadonlySet<string> } = {},
): {
  practicedAdded: LibraryComplexitySummary;
  staticAdded: LibraryComplexitySummary;
  practicedInStaticCount: number;
  practicedOutsideStaticCount: number;
  practicedMembershipIncompleteCount: number;
  equivalenceComplete: boolean;
  maxBacktrackSteps: number;
  symmetricOpsUsed: string[];
  allPracticedInStaticPool: boolean;
  derivationComplexityControlled: boolean;
  poolsComparableForSelection: boolean;
  randomBaselineRole: 'primary-selection-comparison' | 'secondary-baseline-only';
  randomBaselineRationale: string;
} {
  const maxBacktrackSteps = options.maxBacktrackSteps ?? 2000;
  const symOps = options.symmetricOps ?? SPATIAL_SYMMETRIC_OP_SET;
  const pAdded = practicedFreeze.rules.filter((r) => r.origin !== 'foundation' && r.active);
  const sAdded = staticFreeze.rules.filter((r) => r.origin !== 'foundation' && r.active);

  let inStatic = 0;
  let outsideStatic = 0;
  let incompleteCount = 0;

  for (const pr of pAdded) {
    let matched = false;
    let sawIncomplete = false;
    for (const sr of sAdded) {
      const status = checkRuleStructuralEquivalence(
        { premises: pr.premises, conclusion: pr.conclusion },
        { premises: sr.premises, conclusion: sr.conclusion },
        symOps,
        { maxBacktrackSteps },
      );
      if (status === 'equivalent') {
        matched = true;
        break;
      }
      if (status === 'incomplete') {
        sawIncomplete = true;
      }
    }
    if (matched) inStatic++;
    else if (sawIncomplete) incompleteCount++;
    else outsideStatic++;
  }

  const equivalenceComplete = incompleteCount === 0;
  const practicedSummary = summarizeAddedRules(pAdded);
  const staticSummary = summarizeAddedRules(sAdded);
  const allPracticedInStaticPool = equivalenceComplete && pAdded.length > 0 && outsideStatic === 0;
  const derivationComplexityControlled =
    practicedSummary.primitiveDerivationLengthKnownCount === pAdded.length &&
    staticSummary.primitiveDerivationLengthKnownCount === sAdded.length;
  const poolsComparableForSelection = allPracticedInStaticPool && derivationComplexityControlled;

  let randomBaselineRationale: string;
  if (!equivalenceComplete) {
    randomBaselineRationale =
      'Secondary baseline only: bounded structural-equivalence comparison had incomplete checks; membership cannot be certified complete.';
  } else if (pAdded.length === 0) {
    randomBaselineRationale = 'Secondary baseline only: practiced arm added zero rules.';
  } else if (outsideStatic > 0) {
    randomBaselineRationale =
      'Secondary baseline only: practiced composites include rules outside the 2-step static pool (different candidate space/complexity).';
  } else if (!derivationComplexityControlled) {
    randomBaselineRationale =
      'Secondary baseline only: all practiced composites match static 2-step members, but primitive derivation lengths are not recorded by LearnedRule, so derivation complexity is not fully controlled.';
  } else {
    randomBaselineRationale =
      'Practiced composites match the static 2-step pool and primitive derivation complexity is controlled.';
  }

  return {
    practicedAdded: practicedSummary,
    staticAdded: staticSummary,
    practicedInStaticCount: inStatic,
    practicedOutsideStaticCount: outsideStatic,
    practicedMembershipIncompleteCount: incompleteCount,
    equivalenceComplete,
    maxBacktrackSteps,
    symmetricOpsUsed: [...symOps].sort(),
    allPracticedInStaticPool,
    derivationComplexityControlled,
    poolsComparableForSelection,
    randomBaselineRole: poolsComparableForSelection ? 'primary-selection-comparison' : 'secondary-baseline-only',
    randomBaselineRationale,
  };
}
