// run/goldHuntNoveltyCoverage.ts — TYPED NOVELTY COVERAGE for the gold-hunt
// §1.1 non-curriculum criterion.
//
// CODEX-CORRECTED SEMANTICS (2026-07-12, F1): an earlier revision of this
// module reported `complete:true` from registry-entry agreement + source
// hashes + declared-form parsing. Independent review proved that authority
// invalid — it established "these reviewed sources have the expected bytes",
// NOT "all comparable forms in those bytes were captured" (a new core
// equation added to a source under a consistently-updated freeze hash left
// `complete:true` while the form was uncaptured), and one form donor
// (mathFoundationDemo.ts, added post-freeze at 940f66a) was not pinned by
// the novelty freeze at all. The completeness claim is WITHDRAWN:
//
//   - THE MATCHER is mined MECHANICALLY from freeze-pinned sources only
//     (buildComparableFormsInventory — every donor sha256-verified against
//     the freeze). Curated/typed form lists are DOCUMENTATION and
//     REQUIREMENTS, never donors; unpinned donors are EXCLUDED by
//     construction and their exclusion is a typed row.
//   - `complete` is FALSE while form-capture exhaustiveness is unproven —
//     a standing typed row records exactly that gap, alongside per-identity
//     `uncovered-rung:` rows derived from the FROZEN math-poc blob (the
//     hash-bound d4718b7 problem goals — a requirements checklist that
//     donates nothing) and the unpinned-donor exclusion row. A no-match
//     therefore stays typed NOVELTY-INVENTORY-INCOMPLETE (containment K1/K2
//     discipline restored).
//   - Domain-kind separation must be MECHANICALLY supported: an entry's
//     grammar-disjoint claim is backed by zero parseable core-grammar
//     equation literals in its pinned bytes (minedCoreLiteralCount === 0)
//     or by per-form mul/pow witnesses — prose rationale length never
//     establishes anything (it remains documentation).
//
// SUPERSEDING V3 AUTHORITY (OI-144 round 3 + authorized activation re-pin):
// the full 284-row semantic projection now has zero unresolved rows and the
// manifest's exact matcher is the authority. `buildComparableFormsInventoryV3`
// becomes complete only after the separately governed donor/freeze re-pin;
// governed informational receipts remain visible, while any other warning or
// missing row keeps no-match evaluation typed incomplete. The V2 builder below
// deliberately retains the historical containment behavior for its controls.
//
// NO new mathematical/search capability: typed DATA + read-only
// verification. The frozen §1.1 equivalences live unchanged in
// goldHuntMath0EvaluatorCommissioning (lazily required to avoid a cycle).

import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { parseEquation, MathExpr } from '../domains/math0/ast';

const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');
const REPO = path.join(__dirname, '..', '..');

// Lazy imports (cycle-free): the FROZEN §1.1 normalizer + the mined matcher
// + the frozen-blob problem extraction, all unchanged.
/* eslint-disable @typescript-eslint/no-var-requires */
function commissioning(): typeof import('./goldHuntMath0EvaluatorCommissioning') {
  return require('./goldHuntMath0EvaluatorCommissioning');
}
/* eslint-enable @typescript-eslint/no-var-requires */

export interface CoverageForm {
  form: string;                 // parseable committed/curated equation text (DOCUMENTATION, never a matcher donor)
  note: string;                 // where/what it is
  normalized?: string;          // set at build
  nonCore?: string | null;      // set at build: 'mul'/'pow' when the AST carries a non-core node
}

export interface NoveltyCoverageEntry {
  entryId: string;              // EXACTLY a freeze entry id
  coverageKind: 'core-forms' | 'grammar-disjoint' | 'hybrid';
  coreForms: CoverageForm[];    // documentation rows (validated, auto-witnessed) — NOT matcher donors
  disjointRationale?: string;   // prose documentation — never an authority
  curatedFrom: string[];        // the freeze-pinned source paths this record covers
  verified?: boolean;           // set at build (sources present + sha256 match)
  minedCoreLiteralCount?: number;   // set at build: parseable core literals mined from this entry's pinned sources
  mechanicalSupport?: string;       // set at build: what mechanically backs the classification
}

/** Deep scan for grammar-foreign nodes: a candidate output can never carry
 *  mul/pow (print grammar + REGIME-UNSUPPORTED), so a form containing one is
 *  a mechanically-witnessed non-collidable record. */
const nonCoreDeep = (e: MathExpr): string | null => {
  if (e.kind === 'var' || e.kind === 'const') return null;
  if (e.kind === 'mul' || e.kind === 'pow') return e.kind;
  return nonCoreDeep(e.left) ?? nonCoreDeep(e.right);
};

// Shared fold forms (the licensed MUL definition's core-grammar cash-outs).
const FOLD_FORMS: CoverageForm[] = [
  { form: 'd = x + x', note: 'iterated-add fold, n=2 (licensed mul definition cash-out)' },
  { form: 'd = (x + x) + x', note: 'iterated-add fold, n=3' },
  { form: 'd = ((x + x) + x) + x', note: 'iterated-add fold, n=4' },
  { form: 'd = ((x + x) + ((x + x) + x))', note: 'iterated-add fold, n=5 (chunk-A committed chain shape)' },
];

/** ONE TYPED RECORD PER FREEZE ENTRY — classification + documentation the
 *  freeze verifies. (Matcher forms come ONLY from mechanical mining.) */
export const TYPED_NOVELTY_COVERAGE: ReadonlyArray<Omit<NoveltyCoverageEntry, 'verified' | 'minedCoreLiteralCount' | 'mechanicalSupport'>> = [
  {
    entryId: 'classical-L0-L6-curriculum', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'The classical L0-L6 curriculum is PROPOSITIONAL-INFERENCE material (premises like \'P\', \'P→Q\', \'¬Q\' driving modus-ponens/tollens ladders in discoveryLoop/techniqueLibrary). Propositional atoms and \'→\' are not math0 equations — parseEquation cannot read them — so no core-grammar candidate output can match a classical rung. Kind-level documentation; the MECHANICAL backing is the mined-literal count on the pinned bytes.',
    curatedFrom: ['src/core/discoveryLoop.ts', 'src/core/techniqueLibrary.ts'],
  },
  {
    entryId: 'designed-unlock-rational', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'RationalJudge magnitude/gcd machinery (designed unlock) — judge code, not equation curriculum. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['src/domains/math0/rationalObjects.ts'],
  },
  {
    entryId: 'designed-unlock-signed', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'NumberSystemJudge signed-arithmetic unlock — judge machinery, not equation curriculum. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['src/domains/math0/numberSystems.ts'],
  },
  ...(['G0', 'G1', 'G2', 'G3A', 'G3B', 'G3C', 'G4', 'G5'] as const).map((g) => ({
    entryId: `gametheory-${g}`, coverageKind: 'grammar-disjoint' as const, coreForms: [] as CoverageForm[],
    disjointRationale: `Game-theory rung ${g}: NormalFormGame payoff-matrix machinery and solvers — not math0 equations. Mechanical backing: mined-literal count on the pinned bytes.`,
    curatedFrom: [({ G0: 'src/domains/gametheory/g0Poses.ts', G1: 'src/domains/gametheory/g1DominanceDiscovery.ts', G2: 'src/domains/gametheory/g2BestResponseDiscovery.ts', G3A: 'src/domains/gametheory/g3aIesds.ts', G3B: 'src/domains/gametheory/g3bPureProfiles.ts', G3C: 'src/domains/gametheory/g3cParetoTension.ts', G4: 'src/domains/gametheory/g4NoPureWall.ts', G5: 'src/domains/gametheory/g5MixedSupport.ts' } as Record<string, string>)[g]],
  })),
  {
    entryId: 'law-def-source:src/domains/math0/definitionSynthesis.ts', coverageKind: 'hybrid',
    coreForms: [
      ...FOLD_FORMS,
      { form: 'x * y = d', note: 'the opaque operator being defined (spec side; mul — non-core witness)' },
    ],
    disjointRationale: 'DefExpr candidate-grammar/synthesis machinery (params + dadd/dsub/diterate + licensed ops). Documentation rows list the fold cash-outs and the mul-sided spec witness; the matcher takes whatever the pinned bytes actually carry.',
    curatedFrom: ['src/domains/math0/definitionSynthesis.ts'],
  },
  {
    entryId: 'law-def-source:src/domains/math0/lawAbstraction.ts', coverageKind: 'hybrid',
    coreForms: [
      { form: 'x * 2 = x + x', note: 'abstracted mul-def law instance, n=2 (mul side — non-core witness)' },
      { form: 'x * 3 = (x + x) + x', note: 'abstracted mul-def law instance, n=3 (mul side — non-core witness)' },
    ],
    disjointRationale: 'LawCandidate/LawRecord/LawRegistry machinery abstracting fold laws over DefExpr traces; law equation instances are mul-sided (witnesses documented).',
    curatedFrom: ['src/domains/math0/lawAbstraction.ts'],
  },
  {
    entryId: 'law-def-source:src/domains/math0/lawUse.ts', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'Law-USE licensing (expand/contract transform permissions, match positions, chain caps) — transform machinery over already-recorded laws. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['src/domains/math0/lawUse.ts'],
  },
  {
    entryId: 'law-def-source:src/domains/math0/licensedConstruction.ts', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'Earned-vocabulary ADAPTER (license → mul/pow node builders, physical license brands, eliminability spot-check). Constructor machinery for NON-CORE nodes. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['src/domains/math0/licensedConstruction.ts'],
  },
  {
    entryId: 'law-def-source:src/domains/math0/functionObjects.ts', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'FunctionRegistry (functions-as-objects: bodies, evaluation, provenance) — function machinery; committed bodies are mul-bearing expressions. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['src/domains/math0/functionObjects.ts'],
  },
  {
    entryId: 'law-def-source:src/domains/math0/derivativeObjects.ts', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'DerivativeRegistry (difference quotients, derivative candidates) — mul/div-bearing calculus machinery. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['src/domains/math0/derivativeObjects.ts'],
  },
  {
    entryId: 'law-def-source:src/domains/math0/integralObjects.ts', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'SumLawRegistry / Riemann-sum / FTC machinery — sum laws are ADD-folds (documented under definitionSynthesis); integrands/results are mul-bearing. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['src/domains/math0/integralObjects.ts'],
  },
  {
    entryId: 'law-def-source:src/domains/math0/limitObjects.ts', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'Limit-candidate machinery (difference-quotient limits, h→0); committed limit results are mul-bearing expressions. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['src/domains/math0/limitObjects.ts'],
  },
  {
    entryId: 'math0-chunk-A', coverageKind: 'hybrid',
    coreForms: [
      { form: '((a + a) + ((a + a) + a)) = d', note: 'chunk-A committed 5-fold add chain (raw chain fixture)' },
      { form: 'a * (2 + 3) = d', note: 'chunk-A opaque-mul pose premise (non-core witness)' },
      { form: 'x * (4 + 6) = d', note: 'chunk-A second opaque-mul pose premise (non-core witness)' },
      { form: 's = a', note: 'chunk-A carrier premise (var = var)' },
      { form: 't = 2', note: 'chunk-A constant carrier premise' },
      { form: 'u = 3', note: 'chunk-A constant carrier premise' },
      { form: 't = 4', note: 'chunk-A constant carrier premise (pose 2)' },
      { form: 'u = 6', note: 'chunk-A constant carrier premise (pose 2)' },
    ],
    disjointRationale: 'Chunk A (opaque-mul definition discovery): documentation of the committed core add-chain + carrier premises and the mul-bearing setup witnesses; the matcher takes what the pinned bytes carry.',
    curatedFrom: ['tests/math0_chunkA_codex_validation.test.ts'],
  },
  {
    entryId: 'math0-chunk-B', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'Chunk B validates the LAW-RECORD lifecycle (abstraction → held-out gate → universal capstone) over the fold laws — validation machinery. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['tests/math0_chunkB_codex_validation.test.ts'],
  },
  {
    entryId: 'math0-chunk-C', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'Chunk C is the SIGNED number-system unlock (NumberSystemJudge) — judge machinery shared with designed-unlock-signed. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['src/domains/math0/numberSystems.ts'],
  },
  {
    entryId: 'math0-chunk-D', coverageKind: 'hybrid',
    coreForms: [
      { form: '(a * 2) + (a * 3) = a * (2 + 3)', note: 'chunk-D committed distributivity fixture (mul — non-core witness)' },
      { form: '(a * 3) + (2 * 3) = (a + 2) * 3', note: 'chunk-D committed right-distributivity fixture (mul — non-core witness)' },
    ],
    disjointRationale: 'Chunk D (polynomial depth / QUADRATIC-class forms): committed fixtures are distributivity/expansion equations over mul — every documented form carries a mul witness.',
    curatedFrom: ['tests/math0_chunkD_polynomial_depth_spike.ts'],
  },
  {
    entryId: 'math0-chunk-E', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'Chunk E (functions & graphs): FunctionRegistry/slope machinery over mul-bearing bodies; the shared distributivity fixture is documented under chunk D. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['tests/math0_chunkE_functions_graphs_spike.ts'],
  },
  {
    entryId: 'math0-chunk-F', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'Chunk F (limits): difference-quotient limit machinery; committed limit targets are mul-bearing expressions, not core equations. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['tests/math0_chunkF_limit_spike.ts'],
  },
  {
    entryId: 'math0-chunk-G', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'Chunk G (DIFFERENTIAL calculus): derivative-candidate construction over the function/limit registries — mul/div-bearing machinery. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['tests/math0_chunkG_differential_spike.ts'],
  },
  {
    entryId: 'math0-chunk-H', coverageKind: 'grammar-disjoint', coreForms: [],
    disjointRationale: 'Chunk H (INTEGRAL calculus / FTC): Riemann-sum and antiderivative machinery — mul-bearing integrands; ADD-fold sum shapes documented under definitionSynthesis. Mechanical backing: mined-literal count on the pinned bytes.',
    curatedFrom: ['tests/math0_chunkH_integral_ftc_spike.ts'],
  },
  {
    entryId: 'math0-tiers-0-6', coverageKind: 'hybrid',
    coreForms: [
      { form: 'x = y', note: 'tier equality-premise shape (documentation)' },
      { form: 'x = 10 - 3', note: 'tier one-step solve output shape (documentation)' },
      { form: 'x + 3 = 10', note: 'tier one-step solve pose shape (documentation)' },
    ],
    disjointRationale: 'Tiers 0-6 live ladder (liveLoop/livePoses): solve-equation forms are core; non-equation pose kinds are machinery. The FROZEN rung identities are checked against the matcher via the d4718b7 blob requirements checklist — uncovered identities are typed rows, and mathFoundationDemo.ts (post-freeze, UNPINNED) is EXCLUDED as a donor.',
    curatedFrom: ['src/domains/math0/liveLoop.ts', 'src/domains/math0/livePoses.ts'],
  },
  {
    entryId: 'staged-rung-denominator-axis-poc', coverageKind: 'hybrid', coreForms: [],
    disjointRationale: 'Staged-rung PoC artifact (denominator axis): spike staged-rung registry entries exercising division/denominator judges (WhileFold/div machinery). The pinned PoC sources DO carry core-grammar equation literals (staged-rung premises) — the mechanical scan found them, so the classification is HYBRID and those literals enter the matcher via mining.',
    curatedFrom: ['tests/r1r2_full_loop_poc.ts', 'src/spike/stagedRungRegistry.ts'],
  },
  {
    entryId: 'staged-rung-sign-axis-poc', coverageKind: 'hybrid', coreForms: [],
    disjointRationale: 'Staged-rung PoC artifact (sign axis): spike staged-rung registry entries exercising signed-number judges. The pinned PoC sources DO carry core-grammar equation literals (staged-rung premises) — the mechanical scan found them, so the classification is HYBRID and those literals enter the matcher via mining.',
    curatedFrom: ['tests/r1r2_full_loop_poc.ts', 'src/spike/stagedRungRegistry.ts'],
  },
];

/** The standing capture-exhaustiveness gap — quoted everywhere the withdrawn
 *  completeness claim used to be. */
export const CAPTURE_EXHAUSTIVENESS_GAP =
  'form-capture exhaustiveness is UNPROVEN: the mined matcher mechanically extracts parseable equation literals from freeze-pinned sources, but no frozen machine-readable registry proves every §1.1 comparable form was captured (Codex F1) — completeness requires such a registry or a director/council-ruled coverage basis';

export interface TypedCoverageBuild {
  entries: NoveltyCoverageEntry[];
  /** ALWAYS false until a frozen machine-readable coverage registry exists
   *  (Codex F1). The typed rows in `missing` say exactly why. */
  complete: boolean;
  missing: string[];
  warnings: string[];
  /** requirements-checklist outcome: frozen-blob rung identities not present
   *  in the pinned matcher (each also appears in `missing` as
   *  `uncovered-rung:<name>`). */
  uncoveredRungs: string[];
  /** THE pinned mined matcher this build actually used (normalized core
   *  forms mined from the freeze-pinned sources, honoring the same override
   *  hook as hash verification) — the single source the controls audit. */
  pinnedMatcher: ReadonlyArray<string>;
}

/** Verify the typed registry against the freeze universe + on-disk sources
 *  and report the coverage TRUTH. This function can no longer return
 *  `complete:true` (Codex F1 — the claim is withdrawn): it verifies
 *  universe/registry agreement, per-source sha256, documentation-form
 *  parsing, MECHANICAL classification support (per-entry mined-literal
 *  counts), the frozen-blob requirements checklist, and emits typed rows for
 *  every gap including the standing capture-exhaustiveness gap. */
export function buildTypedNoveltyCoverage(opts?: {
  freezePath?: string;
  repoRoot?: string;
  overrideSourceText?: (rel: string) => string | null;
}): TypedCoverageBuild {
  const repoRoot = opts?.repoRoot ?? REPO;
  const freezePath = opts?.freezePath ?? path.join(repoRoot, 'artifacts', 'gold_standard_novelty_inventory_freeze.json');
  const missing: string[] = [];
  const warnings: string[] = [];
  const comm = commissioning();
  const normalize = comm.normalizeEquationString;

  // 1. The freeze universe.
  let freezeEntries: Array<{ id: string; provenance: { sourceFiles: Array<{ path: string; sha256: string | null }> } }> = [];
  try {
    const j = JSON.parse(fs.readFileSync(freezePath, 'utf8')) as { body?: { entries?: typeof freezeEntries } };
    freezeEntries = j.body?.entries ?? [];
    if (freezeEntries.length === 0) missing.push('novelty freeze has zero entries — universe unreadable');
  } catch (e) {
    missing.push(`novelty freeze unreadable (${e instanceof Error ? e.message : String(e)})`);
  }
  const freezeById = new Map(freezeEntries.map((e) => [e.id, e]));
  const registryById = new Map(TYPED_NOVELTY_COVERAGE.map((e) => [e.entryId, e]));

  // 2. Exact universe/registry agreement (both directions, both typed).
  for (const fe of freezeEntries) if (!registryById.has(fe.id)) missing.push(`freeze entry '${fe.id}' has NO typed coverage record`);
  for (const re of TYPED_NOVELTY_COVERAGE) if (freezeById.size > 0 && !freezeById.has(re.entryId)) missing.push(`typed record '${re.entryId}' is not named by the freeze — universe/registry disagreement`);

  // 3. The PINNED MATCHER (mechanical mining; the ONLY form donor) + a
  //    per-source mined-core-literal index for mechanical classification
  //    support. Mining honors the same override hook as hash verification.
  const readSource = (rel: string): string | null => {
    const o = opts?.overrideSourceText?.(rel);
    if (o !== null && o !== undefined) return o;
    try { return fs.readFileSync(path.join(repoRoot, rel), 'utf8'); } catch { return null; }
  };
  const minedBySource = new Map<string, number>();
  const pinnedMatcher = new Set<string>();
  for (const fe of freezeEntries) {
    for (const sf of fe.provenance.sourceFiles) {
      if (minedBySource.has(sf.path)) continue;
      const text = readSource(sf.path);
      if (text === null) { minedBySource.set(sf.path, 0); continue; }
      let count = 0;
      for (const m of text.matchAll(/'([^'\n]{3,80})'|"([^"\n]{3,80})"/g)) {
        const literal = (m[1] ?? m[2]).trim();
        if (!literal.includes('=')) continue;
        let normalized: string;
        let nc: string | null;
        try {
          const eq = parseEquation(literal);
          nc = nonCoreDeep(eq.left) ?? nonCoreDeep(eq.right);
          normalized = normalize(literal);
        } catch { continue; }
        count++;
        if (nc === null) pinnedMatcher.add(normalized);
      }
      minedBySource.set(sf.path, count);
    }
  }

  // 4. Per-entry verification: source hashes, documentation-form parsing,
  //    MECHANICAL classification support.
  const entries: NoveltyCoverageEntry[] = [];
  for (const rec of TYPED_NOVELTY_COVERAGE) {
    const fe = freezeById.get(rec.entryId);
    let verified = fe !== undefined;
    const pinned = new Map((fe?.provenance.sourceFiles ?? []).map((s) => [s.path, s.sha256]));
    for (const rel of rec.curatedFrom) {
      const frozenSha = pinned.get(rel);
      if (fe && frozenSha === undefined) { missing.push(`'${rec.entryId}': curated source '${rel}' is not pinned by its freeze entry`); verified = false; continue; }
      const text = readSource(rel);
      if (text === null) { missing.push(`'${rec.entryId}': source '${rel}' unreadable`); verified = false; continue; }
      const actual = sha256(text);
      if (frozenSha !== null && frozenSha !== undefined && actual !== frozenSha) {
        missing.push(`'${rec.entryId}': sha256 drift at '${rel}' (frozen ${String(frozenSha).slice(0, 12)}… ≠ on-disk ${actual.slice(0, 12)}…)`);
        verified = false;
      }
    }
    for (const [rel] of pinned) {
      if (!rec.curatedFrom.includes(rel)) { missing.push(`'${rec.entryId}': freeze pins '${rel}' but the typed record does not cover it`); verified = false; }
    }
    const coreForms: CoverageForm[] = [];
    for (const f of rec.coreForms) {
      try {
        const eq = parseEquation(f.form);
        const nc = nonCoreDeep(eq.left) ?? nonCoreDeep(eq.right);
        coreForms.push({ ...f, normalized: normalize(f.form), nonCore: nc });
      } catch (e) {
        missing.push(`'${rec.entryId}': documented form '${f.form}' does not parse (${e instanceof Error ? e.message : String(e)})`);
      }
    }
    const minedCoreLiteralCount = rec.curatedFrom.reduce((s, rel) => s + (minedBySource.get(rel) ?? 0), 0);
    let mechanicalSupport: string;
    if (rec.coverageKind === 'grammar-disjoint') {
      const coreMined = rec.curatedFrom.some((rel) => {
        const text = readSource(rel);
        if (text === null) return false;
        for (const m of text.matchAll(/'([^'\n]{3,80})'|"([^"\n]{3,80})"/g)) {
          const literal = (m[1] ?? m[2]).trim();
          if (!literal.includes('=')) continue;
          try { const eq = parseEquation(literal); if ((nonCoreDeep(eq.left) ?? nonCoreDeep(eq.right)) === null) return true; } catch { /* not an equation */ }
        }
        return false;
      });
      if (coreMined) {
        mechanicalSupport = 'WEAKENED: pinned bytes DO carry parseable core-grammar literals (they enter the mined matcher); the disjoint classification is documentation only';
        warnings.push(`'${rec.entryId}': declared grammar-disjoint but its pinned bytes carry core-grammar literals — classification weakened (the literals ARE in the matcher)`);
      } else {
        mechanicalSupport = 'mined-literal scan of the pinned bytes found ZERO parseable core-grammar equation literals — domain-kind separation mechanically supported';
      }
    } else {
      const witnessed = coreForms.filter((f) => !!f.nonCore).length;
      mechanicalSupport = `documentation rows carry ${witnessed} mul/pow-witnessed non-core form(s); core content enters the matcher ONLY via mechanical mining of the pinned bytes (${minedCoreLiteralCount} literal(s) mined)`;
    }
    entries.push({ ...rec, coreForms, verified, minedCoreLiteralCount, mechanicalSupport });
  }

  // 5. Requirements checklist from the FROZEN math-poc blob (hash-bound
  //    d4718b7 problem goals; donates NOTHING — it only demands coverage).
  const uncoveredRungs: string[] = [];
  try {
    const bench = comm.buildMathPocProblems({ repoRoot });
    if (bench.ok) {
      for (const { problemId, problem } of bench.problems) {
        let goalNorm: string;
        try { goalNorm = normalize(commissioningPrintEquation(problem.goal)); } catch { missing.push(`requirements checklist: frozen rung '${problemId}' goal failed to normalize`); continue; }
        if (!pinnedMatcher.has(goalNorm)) {
          uncoveredRungs.push(problemId);
          missing.push(`uncovered-rung:${problemId} — the frozen rung goal is NOT present in the pinned mined matcher`);
        }
      }
    } else {
      missing.push(`requirements checklist unavailable: ${bench.missing}`);
    }
  } catch (e) {
    missing.push(`requirements checklist failed (${e instanceof Error ? e.message : String(e)})`);
  }

  // 6. The standing typed gaps (Codex F1): capture exhaustiveness + the
  //    unpinned post-freeze donor exclusion.
  missing.push(CAPTURE_EXHAUSTIVENESS_GAP);
  missing.push("unpinned donor EXCLUDED: src/run/mathFoundationDemo.ts (added post-freeze at 940f66a) is not pinned by the novelty freeze's math0-tiers-0-6 entry (liveLoop.ts + livePoses.ts only) — its forms cannot enter the matcher or establish frozen completeness");

  return { entries, complete: false, missing, warnings, uncoveredRungs, pinnedMatcher: [...pinnedMatcher].sort() };
}

// printEquation is only reachable through the commissioning module's imports;
// re-derive it lazily to keep this module cycle-free.
function commissioningPrintEquation(eq: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { printEquation } = require('../domains/math0/ast') as typeof import('../domains/math0/ast');
  return printEquation(eq as Parameters<typeof printEquation>[0]);
}

/** The PINNED mined matcher set (normalized core forms a candidate output
 *  could hit) — exactly the matcher THIS build mined (override-consistent).
 *  Mining is the only donor path — typed documentation rows and unpinned
 *  sources contribute nothing. */
export function coverageCoreFormSet(built: TypedCoverageBuild): Set<string> {
  return new Set(built.pinnedMatcher);
}

/** Inventory V3 — R1 (director-ruled): the matcher is the mined pinned-source
 *  forms ∪ the coverage MANIFEST's core comparable forms (every donor commit-
 *  and-hash-pinned through the typed identity registries), and `complete`
 *  comes ONLY from the manifest's closed-world verification (two-way
 *  registry agreement; per-record source/hash/classification checks). The
 *  F1-era V2 builder below is retained UNCHANGED for the containment-era
 *  control suites. */
export interface CoverageManifestLike {
  records: Array<{
    canonicalId: string; sourcePath: string; sourceCommit: string; sourceSha256: string;
    comparableForms: Array<{ raw: string; normalized: string; nonCore: string | null }>;
    machineryClass?: string;
  }>;
  agreement: { registryToManifest: boolean; manifestToRegistry: boolean };
  complete: boolean;
  missing: string[];
  warnings: string[];
}

/** Codex round-3 D6 — the ONE effective-matcher derivation: mined donor
 *  forms ∪ every manifest record's comparable forms (nonCore INCLUDED per
 *  delta A2), deduped at the normalized level, SORTED. The manifest
 *  generator persists exactly this set (+ its hash) in the artifact body,
 *  and the evaluator consumes the matcher SOLELY from the parsed persisted
 *  artifact — construction proves regenerated exact equality. */
export function buildEffectiveMatcherForms(manifest: CoverageManifestLike): Array<{ normalized: string; literal: string; sourcePath: string; sourceSha256: string }> {
  const { buildComparableFormsInventory } = commissioning();
  const mined = buildComparableFormsInventory();
  const forms: Array<{ normalized: string; literal: string; sourcePath: string; sourceSha256: string }> = [];
  const seen = new Set<string>();
  for (const f of mined.forms) { if (!seen.has(f.normalized)) { seen.add(f.normalized); forms.push(f); } }
  for (const r of manifest.records) {
    for (const cf of r.comparableForms) {
      if (seen.has(cf.normalized)) continue;
      seen.add(cf.normalized);
      forms.push({ normalized: cf.normalized, literal: cf.raw, sourcePath: `manifest:${r.canonicalId} (${r.sourcePath}@${r.sourceCommit.slice(0, 12)})`, sourceSha256: r.sourceSha256 });
    }
  }
  forms.sort((a, b) => (a.normalized < b.normalized ? -1 : 1));
  return forms;
}

export function buildComparableFormsInventoryV3(): {
  forms: Array<{ normalized: string; literal: string; sourcePath: string; sourceSha256: string }>;
  warnings: string[];
  sourceCount: number;
  complete: boolean;
  missingCoverage: string[];
  manifest: CoverageManifestLike;
} {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { buildNoveltyCoverageManifest } = require('../../scripts/generate_gold_novelty_coverage_manifest') as { buildNoveltyCoverageManifest: (opts?: { excludeIdentity?: string }) => CoverageManifestLike };
  const { buildComparableFormsInventory } = commissioning();
  const mined = buildComparableFormsInventory();
  const manifest = buildNoveltyCoverageManifest();
  const forms = buildEffectiveMatcherForms(manifest);
  return {
    forms,
    warnings: [...manifest.warnings, ...mined.warnings.map((w: string) => `mined-matcher: ${w}`)],
    sourceCount: mined.sourceCount,
    complete: manifest.complete,
    missingCoverage: manifest.missing,
    manifest,
  };
}

/** Inventory V2 — the mined matcher (donor-pinned by construction) + the
 *  typed coverage TRUTH (complete is ALWAYS false with typed rows; Codex F1).
 *  Shape-compatible with the commissioning ComparableFormsInventory. */
export function buildComparableFormsInventoryV2(opts?: {
  freezePath?: string; repoRoot?: string; overrideSourceText?: (rel: string) => string | null;
}): {
  forms: Array<{ normalized: string; literal: string; sourcePath: string; sourceSha256: string }>;
  warnings: string[];
  sourceCount: number;
  complete: boolean;
  missingCoverage: string[];
  typedCoverage: TypedCoverageBuild;
} {
  const { buildComparableFormsInventory } = commissioning();
  const typed = buildTypedNoveltyCoverage(opts);
  const mined = buildComparableFormsInventory(opts ? {
    freezePath: opts.freezePath,
    repoRoot: opts.repoRoot,
    overrideSourceText: opts.overrideSourceText,
  } : undefined);
  return {
    forms: mined.forms,
    warnings: [...typed.warnings, ...mined.warnings.map((w: string) => `mined-matcher: ${w}`)],
    sourceCount: mined.sourceCount,
    complete: false,
    missingCoverage: typed.missing,
    typedCoverage: typed,
  };
}
