// run/goldHuntS12Authority.ts — the ONE total, closed-schema S12 authority
// (round-6 design §21.7; round-7 HARDENED per design §22.2/§22.3 after
// direct Codex probes accepted fabricated provenance and invented
// measurement evidence).
//
// ROUND-7 CORRECTIONS:
// - ACTIVATION requires the CANONICAL adoption root; fixture roots can
//   never activate.
// - At the canonical root the reader is REPO-BOUND: miner/generator source
//   bytes verified against the actual repository (activation: against the
//   committed blob at the recorded resolving commit); the COMPLETE source
//   universe recomputed via the closed-glob derivation and required exactly
//   equal; pose provenance verified (sourcePath ∈ universe; sourceCommit
//   resolves and its blob CONTAINS every premise literal); ordering/caps
//   recomputed. Non-canonical (fixture) roots skip repo-bound recomputes —
//   the receipt marks repoBound:false.
// - Closed PROVENANCE VARIANTS: 'MINED-SOURCE' (miner identity + fixed
//   universe + the V2 corpus file) and 'FRESH-TEMPLATE' (generator identity
//   + independently banked template-spec binding + the FRESH corpus file +
//   template-class distribution + the 5/≥3 families/≥2 classes/≥3
//   replacements breadth). No corpus filename is hardcoded across variants.
// - Measurement RUN shape: closed identity sets with exact closed source
//   lists (repo-verified at the canonical root); exact poseId×12-seed CELL
//   receipts (every cell exactly once); per-pose keys ≡ the frozen corpus;
//   unique canonical rows DERIVED from the cell receipts — never trusted;
//   families/donors derived from the verified SELECTION record; per-
//   canonical admission + independent-soundness receipts; a closed §1.2
//   outcome schema; RUN refused unless the selection is ADOPTED with
//   recomputed constraints MET.
// - TOTAL nested validation: poses:[null] and every malformed nested
//   element return typed refusals; the readers never throw (outer guards).
// - Receipts are deep-frozen.

import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';

export const S12_SELECTION_FILE = 'GOLD_STANDARD_HUNT_S12_SELECTION_RULING_RECORD_PROPOSED.json';
export const S12_MEASUREMENT_FILE = 'GOLD_STANDARD_HUNT_S12_MEASUREMENT_REPORT_PROPOSED.json';
export const S12_CORPUS_FILE = 'GOLD_STANDARD_HUNT_MATH0_CORPUS_PROPOSED_V2.json';
export const S12_FRESH_CORPUS_FILE = 'GOLD_STANDARD_HUNT_MATH0_FRESH_CORPUS_PROPOSED.json';
export const S12_FRESH_SPEC_FILE = 'GOLD_STANDARD_HUNT_MATH0_FRESH_CORPUS_DESIGN_SPEC_PROPOSED.json';
export const S12_SELECTION_KIND = 'S12-SELECTION-RULING-RECORD';
export const S12_MEASUREMENT_KIND = 'S12-MEASUREMENT-REPORT';
export const S12_MINER_SOURCE = 'scripts/generate_gold_math0_corpus_mining.ts';
export const S12_MINER_IDENTITY = 'gold-math0-corpus-miner';
export const S12_FRESH_GENERATOR_SOURCE = 'scripts/generate_gold_math0_fresh_corpus.ts';
export const S12_MINER_CLEAN_COMMITTED_NOTE = 'CLEAN_COMMITTED: miner source is tracked, path-clean, present at the recorded HEAD, and byte-identical to that committed blob';
export const S12_MINER_DIRTY_OR_UNVERIFIED_NOTE = 'DIRTY_OR_UNVERIFIED: miner source cleanliness or committed-byte identity was not established';
// OI-146 FREEZE (design §14.3.1): the FRESH generator binds its COMMITTED
// identity exactly like the miner — the closed clean receipt below is the
// only note activation accepts on a FRESH-TEMPLATE record.
export const S12_GENERATOR_CLEAN_COMMITTED_NOTE = 'CLEAN_COMMITTED: generator source is tracked, path-clean, present at the recorded HEAD, and byte-identical to that committed blob';
export const S12_GENERATOR_DIRTY_OR_UNVERIFIED_NOTE = 'DIRTY_OR_UNVERIFIED: generator source cleanliness or committed-byte identity was not established';
export const S12_RULING_AUTHORITIES: ReadonlyArray<string> = Object.freeze(['DIRECTOR+COUNCIL (Abhi; Codex/Gemini)']);
export const S12_FROZEN_SEEDS: ReadonlyArray<number> = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
export const S12_RETAINED_FAMILY_PREMISES: ReadonlyArray<string> = Object.freeze(['a * (2 + 3) = d', 's = a', 't = 2', 'u = 3']);
export const S12_PROVENANCE_VARIANTS: ReadonlyArray<string> = Object.freeze(['MINED-SOURCE', 'FRESH-TEMPLATE']);

/** OI-146 freeze authority: ONE closed policy value shared by the writer and
 * every reader of RUN-shaped measurement evidence.  An authorization is a
 * reviewed code change; report bytes can never authorize themselves.
 * §20.3 STAGE A (2026-07-21): THIS is that reviewed code change — the policy
 * below binds the committed director continuation ruling verbatim-scoped
 * (decision packet section "2026-07-21 — activation continuation ruling
 * after Steps 6–7", committed at limo 892fe0d). The authorization opens
 * ONLY the §20.3 measurement writer path; the committed-clean source
 * authority, the ADOPTED-selection requirement, and every later gate are
 * unchanged, so measurement still cannot execute from dirty authorization
 * source bytes. Prior policy (2026-07-18, NOT AUTHORIZED) is superseded by
 * the recorded ruling, not by report output. */
export const S20_3_MEASUREMENT_AUTHORIZATION = Object.freeze({
  authorized: true,
  ruling: 'provider measurement / §20.3: AUTHORIZED — director continuation ruling 2026-07-21 (DIRECTOR_S203_AND_POST_VALIDATION_B8_AUTHORIZED; GOLD_STANDARD_HUNT_DIRECTOR_DECISION_PACKET.md "activation continuation ruling after Steps 6–7", limo 892fe0d): the exact frozen FRESH-TEMPLATE §20.3 provider measurement may execute over the adopted corpus, provider population, seeds, criteria, thresholds, admission authority, and independent evaluators already recorded; B8 only after the measurement evidence is committed and the resulting final ECN HEAD is independently revalidated; Run-1 attestation and Run 1 / the hunt remain NOT AUTHORIZED; NON-VACUOUS permits the governed chain to continue while MECHANISM-INAPPLICABLE requires an immediate stop and return to council — the corpus, thresholds, seeds, criteria, and providers are never tuned or relaxed around the observation',
  date: '2026-07-21',
  // ROUND 2 (Codex delta 4): the MECHANICAL binding of the canonical
  // committed ruling — path + immutable limo commit + sha256 of the exact
  // blob `git show <commit>:<path>`. verifyS203RulingRecordBinding
  // recomputes this; substring pins are scope checks only.
  rulingRecord: Object.freeze({
    path: 'core/GOLD_STANDARD_HUNT_DIRECTOR_DECISION_PACKET.md',
    commit: '892fe0d2bb2ffa1424551fe57ea6da89c6b1419f',
    sha256: '21c5f671494712d9085498cb9d52ffb27b97caef7cda7e548dc12de2898cab75',
  }),
});

/** the closed §19(a) source-universe derivation — owned HERE (the miner
 *  imports it), so the reader can recompute the COMPLETE universe. */
export const SOURCE_UNIVERSE_GLOBS: ReadonlyArray<string> = Object.freeze(['tests/math0*', 'src/domains/math0/*', 'src/run/math*']);
export const SOURCE_UNIVERSE_FREEZE_ISO = '2026-07-03';
export function fixedSourceUniverse(repoRoot: string): string[] {
  try {
    const out = execFileSync('git', ['log', `--before=${SOURCE_UNIVERSE_FREEZE_ISO}T23:59:59`, '--name-only', '--format=', '--', ...SOURCE_UNIVERSE_GLOBS], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    return [...new Set(out.split('\n').map((s) => s.trim()).filter((s) => s.length > 0))].sort();
  } catch { return []; }
}

/** closed measurement identity sets (§22.3). */
export const S12_MEASUREMENT_IDENTITIES = Object.freeze({
  provider: Object.freeze({ id: 'math0-forward-candidate', sources: Object.freeze(['src/run/goldHuntCandidateProviders.ts', 'src/domains/math0/forwardDriver.ts']) }),
  admission: Object.freeze({ id: 'math0-executor-admission', sources: Object.freeze(['src/run/goldHuntMath0Evaluation.ts', 'src/run/goldHuntCandidateAuthority.ts']) }),
  evaluator: Object.freeze({ id: 'math0-commissioned-generalizable-plus-z3-soundness', sources: Object.freeze(['src/run/goldHuntMath0EvaluatorCommissioning.ts', 'src/domains/math0/verifier.ts']) }),
});
export const S20_3_MEASUREMENT_EXECUTION_SOURCES: ReadonlyArray<string> = Object.freeze([
  ...new Set([
    ...S12_MEASUREMENT_IDENTITIES.provider.sources,
    ...S12_MEASUREMENT_IDENTITIES.admission.sources,
    ...S12_MEASUREMENT_IDENTITIES.evaluator.sources,
    'scripts/measure_gold_math0_non_vacuity.ts',
    'src/run/goldHuntS12Authority.ts',
  ]),
]);
/** closed §1.2 outcome label set (§22.3). */
export const S12_G12_LABELS: ReadonlyArray<string> = Object.freeze([
  'PASS', 'FAIL', 'NO-HELD-OUT-VARIATION', 'EVALUATION-INCOMPLETE', 'NOT-EVALUATED',
]);

export type S12Mode = 'candidate' | 'activation';

/** round-10 §25.2 — the S12 measurement's condition (the math0 GOLD lane);
 *  the measured cell {conditionId, poseId, seed} threads through every
 *  replay authority call. */
export const S12_MEASURED_CONDITION = 'math0';
export interface S12MeasuredCell { conditionId: string; poseId: string; seed: number }

/** Read-only reachability hooks for permanent boundary controls. They do not
 * replace any production dependency; they fire immediately before the reader
 * would reach the named runtime authority. */
export interface S12MeasurementReadHooks {
  onProviderRuntimeReach?: () => void;
  onReplayAuthorityReach?: () => void;
}

/** round-8 §23.6 — the EXACT closed selection-rule objects (single source;
 *  the miner/generator import these; the readers require EXACT equality —
 *  never nonempty prose plus a self-computed hash). */
export const S12_MINED_SELECTION_RULE = Object.freeze({
  targetPoses: 5,
  maxPerFamily: 2,
  maxPerDonor: 2,
  heldOutCapability: 'pre-execution director-ruled: ≥1 numeric-constant premise (grammar-parsed)',
  jointBundleSemantics: 'array literals qualify only in joint-bundle use positions (premises:/premises= bindings or P(...) premise slots), decided by TypeScript-AST use-site classification; identifier-bound case lists are typed NOT-A-JOINT-PREMISE-BUNDLE rows',
  satisfiabilityEvidence: 'every accepted bundle carries EXPLICIT POSITIVE solver satisfiability evidence (z3 REJECTED-invalid outcome with countermodel on verify(premises, 0 = 1)); ok:true is INCONSISTENT-BUNDLE; UNKNOWN/halted/malformed are typed SATISFIABILITY-UNKNOWN rejections (fail-closed)',
  setupExclusion: 'MATH0_SETUP_PREMISE_KEYS',
  order: 'universe alphabetical, then line',
  breadthConstraints: Object.freeze({ poses: 5, families: 3, donors: 2, replacements: 3 }),
});
export const S12_FRESH_SELECTION_RULE = Object.freeze({
  targetPoses: 5,
  maxPerFamily: 2,
  heldOutCapability: 'pre-execution director-ruled: ≥1 numeric-constant premise (grammar-parsed)',
  templateProvenance: 'poses are built from the independently banked template specification — never mined from test/validation arrays, never derived from provider output',
  satisfiabilityEvidence: 'every accepted pose carries EXPLICIT POSITIVE solver satisfiability evidence (z3 REJECTED-invalid outcome with countermodel on verify(premises, 0 = 1)); UNKNOWN/halted/malformed are typed rejections (fail-closed)',
  separation: 'canonical separation by semantic premise key from the closed input-universe manifest (both quote styles; unclassified inputs surfaced fail-closed)',
  order: 'banked interleaved template order (design §21.6)',
  breadthConstraints: Object.freeze({ poses: 5, families: 3, templateClasses: 2, replacements: 3 }),
});

/** round-8 §23.6 — the CLOSED template-spec reader: byte-verified spec
 *  parsed into {templateId, templateClass, premises[]} rows. */
export function readFreshTemplateSpec(root: string, expectedSha256: string): { ok: true; templates: Array<{ templateId: string; templateClass: string; premises: string[] }>; specSha256: string } | { ok: false; error: string } {
  try {
    const cf = confinedRegularFile(root, path.join('core', S12_FRESH_SPEC_FILE));
    if (!cf.ok) return { ok: false, error: `template spec: ${cf.error}` };
    const bytes = fs.readFileSync(cf.abs);
    const actual = sha256(bytes);
    if (actual !== expectedSha256) return { ok: false, error: `template spec: on-disk bytes (${actual.slice(0, 12)}…) do not match the recorded templateSpec.sha256 (${expectedSha256.slice(0, 12)}…) — the spec is READ and verified, never trusted from shape` };
    let j: { templates?: unknown };
    try { j = JSON.parse(bytes.toString('utf8')) as { templates?: unknown }; } catch (e) { return { ok: false, error: `template spec: not JSON (${safeText(e)})` }; }
    const raw = j.templates;
    if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: 'template spec: templates[] missing/empty' };
    const templates: Array<{ templateId: string; templateClass: string; premises: string[] }> = [];
    for (const tu of raw) {
      if (tu === null || typeof tu !== 'object' || Array.isArray(tu)) return { ok: false, error: 'template spec: template row malformed' };
      const t = tu as Record<string, unknown>;
      if (typeof t.templateId !== 'string' || typeof t.templateClass !== 'string'
        || !Array.isArray(t.premises) || !(t.premises as unknown[]).every((x) => typeof x === 'string')) {
        return { ok: false, error: 'template spec: template rows require {templateId, templateClass, premises[]}' };
      }
      templates.push({ templateId: t.templateId, templateClass: t.templateClass, premises: [...(t.premises as string[])] });
    }
    return { ok: true, templates, specSha256: actual };
  } catch (e) {
    return { ok: false, error: `template spec: reader fault (${safeText(e)}) — typed` };
  }
}

/** round-8 §23.7 — corpus identity: the S12 receipt must name the EXACT
 *  math0 production corpus-freeze bytes. Corpus A can never establish
 *  evidence for corpus B. */
export function verifyS12CorpusIdentity(freezeEntry: { conditionId: string; sha256: string; poseCount: number }, receipt: { corpusSha256: string; poseCount: number }): { ok: true } | { ok: false; error: string } {
  try {
    if (freezeEntry.conditionId !== 'math0') return { ok: false, error: `corpus identity: freeze entry is for '${freezeEntry.conditionId}', not math0` };
    if (freezeEntry.sha256 !== receipt.corpusSha256) {
      return { ok: false, error: `corpus identity: the S12 selection corpus (${receipt.corpusSha256.slice(0, 12)}…) is NOT the math0 production corpus-freeze corpus (${freezeEntry.sha256.slice(0, 12)}…) — corpus A can never establish evidence for corpus B` };
    }
    if (freezeEntry.poseCount !== receipt.poseCount) return { ok: false, error: `corpus identity: poseCount ${receipt.poseCount} ≠ frozen ${freezeEntry.poseCount}` };
    return { ok: true };
  } catch (e) { return { ok: false, error: `corpus identity fault (${safeText(e)}) — typed` }; }
}

/** round-8 §23.1/§23.2 — THE REPLAY AUTHORITY: the exact executor
 *  canonicalizer, the REAL admission route (admitCandidateReturn with
 *  binding + expected domains — the R8-3-corrected path), the independent
 *  z3 soundness authority, and the COMMISSIONED §1.2 evaluator built over
 *  the exact verified corpus. Constructed lazily (no import cycles); no
 *  provider is ever run here. */
export async function buildS12ReplayAuthority(corpusPoses: ReadonlyMap<string, ReadonlyArray<{ id: string; payload: { premises: string[] } }>>): Promise<{
  canonicalize: (body: unknown) => string;
  /** the envelope route — ONLY for callers with no raw object and no
   *  measured cell (injected fixture deps); measured paths use admitRaw. */
  admit: (args: { body: unknown; poseId: string; provider: { id: string; version: string }; cell?: S12MeasuredCell }) => Promise<{ admitted: boolean; receipt: string }>;
  /** round-9 §24.2 + round-10 §25.2: admission replay on the EXACT
   *  provider-emitted raw candidate object, bound to the ACTUAL measured
   *  cell {conditionId, poseId, seed} — never a seed-0 substitute. */
  admitRaw: (args: { rawCandidate: unknown; cell: S12MeasuredCell; provider: { id: string; version: string } }) => Promise<{ admitted: boolean; receipt: string }>;
  /** round-9 §24.3: program/body coherence for a pose. */
  programCoheres: (body: { out: string; prog: string }, poseId: string) => { ok: boolean; why: string };
  independentSoundness: (args: { body: unknown; cell: S12MeasuredCell }) => Promise<{ sound: boolean; receipt: string }>;
  generalizable: (args: { canonicalId: string; body: unknown; cell: S12MeasuredCell }) => Promise<{ label: string; receipt: string }>;
}> {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { CANDIDATE_MATH0_CANONICALIZER, projectCanonicalMath0Body: projectBody } = require('./goldHuntMath0Evaluation') as {
    CANDIDATE_MATH0_CANONICALIZER: (body: unknown) => string;
    projectCanonicalMath0Body: (rawBody: unknown) => { ok: true; body: { out: string; prog: string } } | { ok: false; error: string };
  };
  const { admitCandidateReturn } = require('./goldHuntCandidateAuthority') as { admitCandidateReturn: (raw: unknown, cell: { conditionId: string; seed: number; poseId: string }, bound?: unknown, opts?: unknown) => { ok: boolean; refusal?: string } };
  const { Math0Verifier } = require('../domains/math0/verifier') as typeof import('../domains/math0/verifier');
  const comm = require('./goldHuntMath0EvaluatorCommissioning') as {
    GOLD_HUNT_DECLARED_SEED: number;
    buildFrozenBenchmarkFamilyAdaptersV4: (d: { resolvePosePremises: (poseId: string) => string[] | null; seed: number }) => { adapters: unknown[]; pendingDecisions?: unknown[] };
    buildCommissionedMath0Evaluators: (d: unknown) => { generalizable: (c: unknown) => Promise<{ ok: boolean; value?: { pass: boolean; evidenceRef: string }; incomplete?: string }> };
  };
  /* eslint-enable @typescript-eslint/no-var-requires */
  const verifier = new Math0Verifier();
  // (the commissioned §1.2 evaluator is constructed below, AFTER premisesOf
  //  — see the STAGE-B READER-CYCLE CORRECTION block)

  const premisesOf = (poseId: string): string[] | null => {
    // ROUND 2 (Codex delta 1, recorded): CONDITION-SCOPED to 'math0' with
    // the former payload validation — a same-id pose under another
    // condition never resolves, and premises must be a string array.
    for (const pose of corpusPoses.get('math0') ?? []) {
      if (pose.id !== poseId) continue;
      const pl = (pose as { payload?: { premises?: unknown } }).payload;
      if (pl !== null && typeof pl === 'object' && Array.isArray(pl.premises) && pl.premises.every((x) => typeof x === 'string')) {
        return pl.premises as string[];
      }
      return null;
    }
    return null;
  };
  // STAGE-B READER-CYCLE CORRECTION (Sol/Codex 2026-07-22): the former
  // route — buildCandidateRun1Registries → buildMath0EvaluatorWorld →
  // activation-bundle construction — STRICT-READS the S12 measurement
  // report, and on a RUN-shaped report every nested read builds another
  // replay authority: RECURSIVE AUTHORITY CONSTRUCTION (the 20GB OOM was
  // this recursion, not genuine per-emission demand). The commissioned
  // §1.2 evaluator is now constructed DIRECTLY from the SAME
  // implementation over the SAME inputs the registries route produced:
  // the persisted novelty artifact's matcher forms through the ONE shared
  // artifact reader, the frozen benchmark family table, premise
  // resolution over THIS verified corpus, and composition null (the
  // registries route passes no validated adoption, so its evaluator was
  // exactly buildCommissionedMath0Evaluators({…, composition: null})).
  // No evaluator semantics are duplicated — the adapters are built by the
  // same constructor; only the WIRING no longer traverses the bundle.
  /* eslint-disable @typescript-eslint/no-var-requires */
  const bundleMod = require('./goldHuntRun1BundleConstructor') as { readNoveltyAuthorityArtifact: (o: { mode: 'candidate' | 'activation'; regeneratedManifest?: unknown }) => { ok: true; artifact: { regeneratedMatcherEquals: boolean }; forms: Array<{ normalized: string; literal: string; sourcePath: string; sourceSha256: string }> } | { ok: false; error: string } };
  const novMod = require('./goldHuntNoveltyCoverage') as { buildComparableFormsInventoryV3: () => { complete: boolean; warnings: string[]; missingCoverage: string[]; manifest: { semanticBasis?: { unresolvedSemanticCapture?: string[] } } } };
  /* eslint-enable @typescript-eslint/no-var-requires */
  const inventory = novMod.buildComparableFormsInventoryV3();
  const unresolvedSemantic = inventory.manifest.semanticBasis?.unresolvedSemanticCapture ?? ['semanticBasis missing from the manifest (typed)'];
  const semanticallyComplete = inventory.complete === true && unresolvedSemantic.length === 0;
  const noveltyRead = bundleMod.readNoveltyAuthorityArtifact({ mode: 'candidate', regeneratedManifest: inventory.manifest });
  const artifactForms = noveltyRead.ok ? noveltyRead.forms : [];
  const replayResolvePremises = (poseId: string): string[] | null => premisesOf(poseId);
  const frozenTable = comm.buildFrozenBenchmarkFamilyAdaptersV4({ resolvePosePremises: replayResolvePremises, seed: comm.GOLD_HUNT_DECLARED_SEED });
  const g12 = comm.buildCommissionedMath0Evaluators({
    comparableForms: artifactForms,
    comparableInventory: { complete: semanticallyComplete && noveltyRead.ok && noveltyRead.artifact.regeneratedMatcherEquals, warnings: inventory.warnings, missingCoverage: inventory.missingCoverage },
    resolvePosePremises: replayResolvePremises,
    benchmark: { adapters: frozenTable.adapters, pendingDecisions: frozenTable.pendingDecisions },
    composition: null,
  } as never);
  /* eslint-disable @typescript-eslint/no-var-requires */
  const commFull = require('./goldHuntMath0EvaluatorCommissioning') as { parseProgEq: (src: string) => { ok: boolean; prog?: unknown; error?: string }; normalizeEquationString: (s: string) => string };
  const prim = require('../domains/math0/primitives') as { interpretEq: (prog: unknown, premises: unknown[]) => unknown };
  const astMod = require('../domains/math0/ast') as { parseEquation: (s: string) => unknown; printEquation?: (e: unknown) => string };
  /* eslint-enable @typescript-eslint/no-var-requires */
  // round-9 §24.3 — PROGRAM/BODY COHERENCE: the candidate program must
  // parse, interpret under the pose premises, and produce body.out (both
  // normalized). "TEST_ONLY_PROGRAM" refuses even for tautologies.
  const programCoheres = (body: { out: string; prog: string }, premises: string[]): { ok: boolean; why: string } => {
    try {
      const parsed = commFull.parseProgEq(body.prog);
      if (!parsed.ok || parsed.prog === undefined) return { ok: false, why: `program does not parse (${String((parsed as { error?: string }).error ?? 'no prog').slice(0, 60)})` };
      const premEqs = premises.map((pp) => astMod.parseEquation(pp));
      const eq = prim.interpretEq(parsed.prog, premEqs);
      if (eq === undefined || eq === null) return { ok: false, why: 'program does not interpret under the pose premises' };
      const printed = (astMod.printEquation !== undefined ? astMod.printEquation(eq) : String(eq));
      const norm = (x: string): string => { try { return commFull.normalizeEquationString(x); } catch { return x; } };
      if (norm(printed) !== norm(body.out)) return { ok: false, why: `interpreted program yields '${printed.slice(0, 40)}' ≠ recorded out '${body.out.slice(0, 40)}'` };
      return { ok: true, why: 'program interprets to the recorded out equation' };
    } catch (e) { return { ok: false, why: `coherence fault (${safeText(e)}) — typed` }; }
  };
  // ── round-10 §26.1 (R10-F1): EXPLICIT CELL-INVARIANT CORES ─────────────────
  // The ONLY cross-cell caching permitted. Each core's SIGNATURE carries no
  // seed — seed CANNOT reach the computation — and K-K1 additionally tests
  // the invariance behaviorally at two seeds. Every authority RESULT is
  // rendered through the CURRENT cell (receipts name it), and the executor
  // admission route itself runs PER CELL with the actual cell.
  const entailCache = new Map<string, { ok: boolean; label: string }>();
  /** z3 entailment of `out` under the pose premises — f(poseId, out). */
  const entailmentCore = async (poseId: string, out: string): Promise<{ ok: boolean; label: string }> => {
    const k = `${poseId}|${out}`;
    let v = entailCache.get(k);
    if (v === undefined) {
      const r = await verifier.verify(premisesOf(poseId) ?? [], out);
      v = { ok: r.ok === true && (r as { decider?: string }).decider === 'z3', label: String((r as { label?: string }).label ?? 'unknown') };
      entailCache.set(k, v);
    }
    return v;
  };
  const coherCache = new Map<string, { ok: boolean; why: string }>();
  /** program/body coherence — f(poseId, body). */
  const coherenceCore = (poseId: string, body: { out: string; prog: string }): { ok: boolean; why: string } => {
    const k = `${poseId}|${body.out}|${body.prog}`;
    let v = coherCache.get(k);
    if (v === undefined) {
      const prem = premisesOf(poseId);
      v = prem === null ? { ok: false, why: `pose '${poseId}' not in the verified corpus` } : programCoheres(body, prem);
      coherCache.set(k, v);
    }
    return v;
  };
  /** the commissioned §1.2 evaluator — f(canonicalId, body, poseId). The
   *  evaluator reads ONLY s.poseId from sightings (structural fact of
   *  goldHuntMath0EvaluatorCommissioning's generalizable; K-K1 tests it at
   *  two seeds); the core sighting carries the DECLARED sentinel below —
   *  never a cell, never rendered into any receipt. */
  const G12_CORE_SENTINEL_SEED = -1;
  const g12Cache = new Map<string, { label: string; receipt: string }>();
  const g12Core = async (canonicalId: string, body: unknown, poseId: string): Promise<{ label: string; receipt: string }> => {
    // round-10 §26.7 (L1) — CACHE IDENTITY GUARD: the (poseId, canonicalId)
    // key is a sound body identity ONLY after the body↔canonicalId
    // equality is mechanically established. The body is projected and
    // canonicalized UNDER GUARD before ANY cache access; a malformed body
    // or an identity mismatch returns typed EVALUATION-INCOMPLETE and
    // NEVER consults an earlier cache entry (the Sol two-call probe:
    // a reused canonicalId with a different body can no longer surface a
    // cached PASS).
    let computedId: string;
    try {
      const projG = projectBody(body);
      if (!projG.ok) return { label: 'EVALUATION-INCOMPLETE', receipt: `§1.2 cache-identity guard: ${projG.error} — cache never consulted` };
      computedId = CANDIDATE_MATH0_CANONICALIZER(projG.body);
    } catch (e) {
      return { label: 'EVALUATION-INCOMPLETE', receipt: `§1.2 cache-identity guard fault (${safeText(e)}) — typed; cache never consulted` };
    }
    if (computedId !== canonicalId) {
      return { label: 'EVALUATION-INCOMPLETE', receipt: `§1.2 cache-identity guard: the supplied canonicalId does not equal the body's canonical identity — cache never consulted` };
    }
    const k = `${poseId}|${canonicalId}`;
    let v = g12Cache.get(k);
    if (v === undefined) {
      if (g12 === undefined || typeof g12.generalizable !== 'function') {
        v = { label: 'EVALUATION-INCOMPLETE', receipt: 'commissioned generalizable adapter absent' };
      } else {
        const cand = {
          canonicalId, domain: 'math0', representationKind: 'math0-prog-equation',
          body, sightings: [{ runIndex: 1, conditionId: 'math0', seed: G12_CORE_SENTINEL_SEED, poseId }],
          displayIds: [canonicalId], provenance: [], judgeEvidence: [], measurements: [], selection: [], evidenceExamples: [],
        };
        try {
          const out = await g12.generalizable(cand);
          v = out.ok === true
            ? { label: out.value!.pass ? 'PASS' : 'FAIL', receipt: String(out.value!.evidenceRef).slice(0, 160) }
            : { label: /NO-HELD-OUT-VARIATION/.test(String(out.incomplete ?? '')) ? 'NO-HELD-OUT-VARIATION' : 'EVALUATION-INCOMPLETE', receipt: String(out.incomplete ?? '').slice(0, 160) };
        } catch (e) { v = { label: 'EVALUATION-INCOMPLETE', receipt: `evaluator fault (${safeText(e)}) — typed` }; }
      }
      g12Cache.set(k, v);
    }
    return v;
  };
  return {
    canonicalize: (body) => CANDIDATE_MATH0_CANONICALIZER(body),
    // round-9 §24.2 — REAL RAW ADMISSION: replay admitCandidateReturn on
    // the EXACT provider-emitted raw candidate (never a manufactured
    // envelope around a body).
    admitRaw: async ({ rawCandidate, cell, provider }: { rawCandidate: unknown; cell: { conditionId: string; poseId: string; seed: number }; provider: { id: string; version: string } }): Promise<{ admitted: boolean; receipt: string }> => {
      // round-10 §26.1 (R10-F1): the executor admission route runs PER
      // CELL with the ACTUAL {conditionId, poseId, seed} — never memoized
      // across cells; only the seed-free entailment CORE below is cached.
      const a = admitCandidateReturn(rawCandidate, { conditionId: cell.conditionId, seed: cell.seed, poseId: cell.poseId },
        { providerId: provider.id, providerVersion: provider.version }, { expectedDomains: [cell.conditionId] });
      if (!a.ok) return { admitted: false, receipt: `executor admission refused the RAW candidate: ${String((a as { refusal?: string }).refusal).slice(0, 120)} @ cell ${cell.conditionId}/${cell.poseId}×${cell.seed}` };
      // round-9 §24: THE canonical body projection — the entailment leg runs
      // on the explicit {out, prog} projection of the raw body (closed
      // runtime schema; extra keys refuse, never silently discarded).
      const proj = projectBody((rawCandidate as { body?: unknown }).body);
      if (!proj.ok) return { admitted: false, receipt: `executor admission: ${proj.error} @ cell ${cell.conditionId}/${cell.poseId}×${cell.seed}` };
      if (premisesOf(cell.poseId) === null) return { admitted: false, receipt: `executor admission: pose '${cell.poseId}' is not in the verified corpus @ cell ${cell.conditionId}/${cell.poseId}×${cell.seed}` };
      const v = await entailmentCore(cell.poseId, proj.body.out);
      return { admitted: v.ok, receipt: `executor admission route (RAW) + z3 entailment (${v.label}) @ cell ${cell.conditionId}/${cell.poseId}×${cell.seed}` };
    },
    programCoheres: (body: { out: string; prog: string }, poseId: string): { ok: boolean; why: string } => {
      const prem = premisesOf(poseId);
      if (prem === null) return { ok: false, why: `pose '${poseId}' not in the verified corpus` };
      return programCoheres(body, prem);
    },
    admit: async ({ body, poseId, provider, cell }) => {
      // the REAL executor admission route (strict JSON, banned keys,
      // provenance/binding, expected domains) — never a custom shortcut.
      // round-10 §25.2: this envelope route serves ONLY callers with no raw
      // object and no measured cell (injected fixture deps); when a cell is
      // given it binds exactly, and measured paths use admitRaw.
      const envelope = {
        domain: 'math0', representationKind: 'math0-prog-equation', body,
        provenance: { providerId: provider.id, providerVersion: provider.version },
      };
      const boundCell = cell ?? { conditionId: 'math0', poseId, seed: 0 };
      const a = admitCandidateReturn(envelope, { conditionId: boundCell.conditionId, seed: boundCell.seed, poseId: boundCell.poseId },
        { providerId: provider.id, providerVersion: provider.version }, { expectedDomains: [boundCell.conditionId] });
      if (!a.ok) return { admitted: false, receipt: `executor admission refused: ${String((a as { refusal?: string }).refusal).slice(0, 120)}` };
      // the executor's own entailment leg (never provider claims).
      const outEq = (body as { out?: unknown }).out;
      if (typeof outEq !== 'string') return { admitted: false, receipt: 'executor admission: candidate body lacks an out equation' };
      const prem = premisesOf(poseId);
      if (prem === null) return { admitted: false, receipt: `executor admission: pose '${poseId}' is not in the verified corpus` };
      const v = await verifier.verify(prem, outEq);
      const okz3 = v.ok === true && (v as { decider?: string }).decider === 'z3';
      return { admitted: okz3, receipt: `executor admission route + z3 entailment (${(v as { label?: string }).label ?? 'unknown'})` };
    },
    independentSoundness: async ({ body, cell }) => {
      // round-9 §24: soundness consumes THE canonical projection (total —
      // non-projectable bodies are typed refusals, never silent).
      // round-10 §26.1 (R10-F1): the seed-free coherence + entailment CORES
      // are the only cached computation; the RESULT renders through the
      // CURRENT cell.
      const projS = projectBody(body);
      if (!projS.ok) return { sound: false, receipt: `independent soundness: ${projS.error} @ cell ${cell.conditionId}/${cell.poseId}×${cell.seed}` };
      if (premisesOf(cell.poseId) === null) return { sound: false, receipt: `independent soundness: pose '${cell.poseId}' not in the verified corpus @ cell ${cell.conditionId}/${cell.poseId}×${cell.seed}` };
      const coh = coherenceCore(cell.poseId, projS.body);
      if (!coh.ok) return { sound: false, receipt: `program/body coherence REFUSED: ${coh.why} @ cell ${cell.conditionId}/${cell.poseId}×${cell.seed}` };
      const v = await entailmentCore(cell.poseId, projS.body.out);
      return { sound: v.ok, receipt: `program coheres + independent z3 re-check (${v.label}) @ cell ${cell.conditionId}/${cell.poseId}×${cell.seed}` };
    },
    generalizable: async ({ canonicalId, body, cell }) => {
      // round-10 §26.1 (R10-F1): the seed-free §1.2 CORE (the evaluator
      // reads only poseId from sightings) is cached; the RESULT renders
      // through the CURRENT cell.
      const v = await g12Core(canonicalId, body, cell.poseId);
      return { label: v.label, receipt: `${v.receipt} @ cell ${cell.conditionId}/${cell.poseId}×${cell.seed}` };
    },
  };
}



const REPO = path.join(__dirname, '..', '..');
const CANONICAL_LIMO_ROOT = path.join(REPO, '..', 'limo-populated');

const sha256 = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');
const stableJson = (v: unknown): string => {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  const keys = Object.keys(v as object).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`).join(',')}}`;
};
export const s12RuleHash = (rule: unknown): string => sha256(stableJson(JSON.parse(JSON.stringify(rule))));

/** round-9 §24 — THE canonical math0 body projection (single-sourced from
 *  the evaluation module beside the ruled canonicalizer; late require keeps
 *  the module graph cycle-free). */
const projectMath0Body = (rawBody: unknown): { ok: true; body: { out: string; prog: string } } | { ok: false; error: string } => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { projectCanonicalMath0Body } = require('./goldHuntMath0Evaluation') as {
    projectCanonicalMath0Body: (b: unknown) => { ok: true; body: { out: string; prog: string } } | { ok: false; error: string };
  };
  /* eslint-enable @typescript-eslint/no-var-requires */
  return projectCanonicalMath0Body(rawBody);
};

const safeText = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 160);

const gitOk = (root: string, args: string[]): boolean => {
  try { execFileSync('git', ['-C', root, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }); return true; } catch { return false; }
};
const gitShow = (root: string, spec: string): Buffer | null => {
  try { return execFileSync('git', ['-C', root, 'show', spec], { maxBuffer: 32 * 1024 * 1024 }); } catch { return null; }
};

function isCanonicalRoot(root: string): boolean {
  try { return fs.realpathSync(root) === fs.realpathSync(CANONICAL_LIMO_ROOT); } catch { return false; }
}

/** exported for the L28k10 boundary control only. */
export const __testConfinedRegularFile = (root: string, rel: string): { ok: true; abs: string } | { ok: false; error: string } => confinedRegularFile(root, rel);
function confinedRegularFile(root: string, rel: string): { ok: true; abs: string } | { ok: false; error: string } {
  let rootReal: string;
  try { rootReal = fs.realpathSync(root); } catch { return { ok: false, error: `root '${root}' does not resolve` }; }
  const abs = path.join(rootReal, rel);
  let st: fs.Stats;
  try { st = fs.lstatSync(abs); } catch { return { ok: false, error: `'${rel}' absent under the confined root` }; }
  if (st.isSymbolicLink() || !st.isFile()) return { ok: false, error: `'${rel}' is not a regular non-link file` };
  let real: string;
  try { real = fs.realpathSync(abs); } catch { return { ok: false, error: `'${rel}' does not resolve` }; }
  if (!real.startsWith(rootReal + path.sep)) return { ok: false, error: `'${rel}' escapes the confined root` };
  return { ok: true, abs };
}

/** Verify the complete current git state of one authority path.  Worktree
 *  and index are checked separately: `git diff HEAD` alone can miss an
 *  index-only change whose worktree bytes were restored to HEAD. */
export function verifyTrackedAndCleanPath(root: string, rel: string, what: string): string | null {
  if (!gitOk(root, ['ls-files', '--error-unmatch', rel])) return `${what} '${rel}' is not git-tracked — activation binds committed bytes`;
  if (!gitOk(root, ['diff', '--cached', '--quiet', 'HEAD', '--', rel])) return `${what} '${rel}' has an index state different from HEAD — refused`;
  if (!gitOk(root, ['diff', '--quiet', '--', rel])) return `${what} '${rel}' has uncommitted worktree bytes — refused`;
  const cf = confinedRegularFile(root, rel);
  if (!cf.ok) return `${what} ${cf.error}`;
  const head = gitShow(root, `HEAD:${rel}`);
  if (head === null) return `${what} '${rel}' is not present at the current HEAD — refused`;
  let onDisk: Buffer;
  try { onDisk = fs.readFileSync(cf.abs); } catch (e) { return `${what} '${rel}' is unreadable (${safeText(e)})`; }
  if (sha256(onDisk) !== sha256(head)) return `${what} '${rel}' does not equal its current-HEAD blob — refused`;
  return null;
}

/** Pre-runtime source authority for an authorized §20.3 writer execution.
 * This intentionally includes the instrument and this authority module: an
 * authorization edit cannot execute until the exact code has been committed. */
/** ROUND 2 (Codex delta 4): recompute the canonical ruling-record binding —
 *  the exact blob at the immutable limo commit must hash to the policy's
 *  pinned sha256 AND carry the decision token and its AUTHORIZE
 *  dispositions. Later appends to the live file can never affect this
 *  (the read is at the pinned commit). */
export function verifyS203RulingRecordBinding(limoRoot: string): { ok: true; sha256: string } | { ok: false; error: string } {
  const rr = S20_3_MEASUREMENT_AUTHORIZATION.rulingRecord;
  let shown: string;
  try {
    shown = execFileSync('git', ['show', `${rr.commit}:${rr.path}`], { cwd: limoRoot, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  } catch (e) {
    return { ok: false, error: `ruling-record binding: 'git show ${rr.commit.slice(0, 12)}…:${rr.path}' failed (${safeText(e).slice(0, 120)}) — the canonical committed ruling is unreadable` };
  }
  const sha = createHash('sha256').update(shown, 'utf8').digest('hex');
  if (sha !== rr.sha256) {
    return { ok: false, error: `ruling-record binding: committed ruling blob hashes ${sha.slice(0, 12)}… but the policy pins ${rr.sha256.slice(0, 12)}… — the mechanical binding is BROKEN` };
  }
  if (!/DIRECTOR_S203_AND_POST_VALIDATION_B8_AUTHORIZED/.test(shown)
      || !/2026-07-21/.test(shown)
      || !/OI-146 §20\.3 frozen provider measurement:\s+AUTHORIZE/.test(shown)
      || !/B8 after measurement and final validation:\s+AUTHORIZE/.test(shown)) {
    return { ok: false, error: 'ruling-record binding: the committed blob hash matches but the decision token / AUTHORIZE dispositions are not present in it — the pinned bytes are not the continuation ruling' };
  }
  return { ok: true, sha256: sha };
}

/** ROUND 2 (Codex delta 2): injectable committed-tree state for boundary
 *  controls. The default reads the REAL repository. */
export interface S203SourceWorld { gitStatus?: (repoRoot: string) => string }

export function verifyS203MeasurementExecutionSources(repoRoot: string, world: S203SourceWorld = {}): { ok: true } | { ok: false; error: string } {
  // ROUND 2 (Codex delta 2): an enumerated list cannot close over runtime
  // dependency drift (goldFreezeCommon, math0/ast, primitives, evaluator
  // dependencies, …). The boundary is therefore the ENTIRE ECN index and
  // worktree: any porcelain entry — modified, staged, or untracked — other
  // than the governed foreign-path exclusion ('.claude/', the standing B7
  // note) refuses before provider loading.
  // Production disables rename coalescing and uses NUL records, so every
  // affected pathname is independently visible. The fallback parser below
  // also splits legacy `old -> new` records used by focused controls.
  const statusOf = world.gitStatus ?? ((root: string): string => execFileSync(
    'git', ['status', '--porcelain=v1', '-z', '-uall', '--no-renames'],
    { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  ));
  let porcelain: string;
  try { porcelain = statusOf(repoRoot); } catch (e) {
    return { ok: false, error: `§20.3 execution source: repository state unreadable (${safeText(e).slice(0, 120)}) — an unknown tree state never authorizes provider loading` };
  }
  const records = (porcelain.includes('\0') ? porcelain.split('\0') : porcelain.split('\n'))
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 3);
  const cleanPath = (p: string): string => p.replace(/^"|"$/g, '');
  const isClaudeInternal = (rel: string): boolean => rel === '.claude' || rel === '.claude/' || rel.startsWith('.claude/');
  const offending = records.flatMap((record) => {
    const status = record.slice(0, 2);
    const payload = record.slice(3);
    const paths = payload.includes(' -> ') ? payload.split(' -> ').map(cleanPath) : [cleanPath(payload)];
    return paths.filter((rel) => !isClaudeInternal(rel)).map((rel) => ({ status, rel }));
  });
  if (offending.length > 0) {
    const first = offending[0];
    return { ok: false, error: `§20.3 execution source: the ENTIRE ECN index and worktree must be clean before provider loading — '${first.rel}' is ${first.status === '??' ? 'untracked' : 'modified/staged'} (${offending.length} offending path(s); enumerated lists cannot close over runtime dependency drift)` };
  }
  for (const rel of S20_3_MEASUREMENT_EXECUTION_SOURCES) {
    const failure = verifyTrackedAndCleanPath(repoRoot, rel, '§20.3 execution source');
    if (failure !== null) return { ok: false, error: failure };
  }
  return { ok: true };
}

/** ROUND 3 (Codex round-2 delta 1) — the IMMUTABLE, CONTEXT-BOUND evidence
 *  authority that REPLACES the round-2 broad mutable brand. A clearance is
 *  minted ONLY by `mintS203MeasurementEvidenceClearance`, which drives the
 *  canonical activation-grade strict authorities itself: ADOPTED strict
 *  selection, strict measurement report in ACTIVATION mode over that
 *  selection, receipt status ADOPTED, verified provider origin, and
 *  reader-derived NON-VACUOUS over the EXPECTED selection/corpus. The
 *  clearance object is deep-frozen and its context lives in a
 *  module-private WeakMap — candidate-mode outcomes, NOT-RUN, failures,
 *  structural copies, and post-return-modified values can never clear. */
const S203_EVIDENCE_CONTEXTS = new WeakMap<object, Readonly<{
  kind: 'S203-MEASUREMENT-EVIDENCE-CLEARANCE'; root: string; mode: 'activation';
  selectionSha256: string; corpusSha256: string; fileSha256: string;
  derivedDisposition: string; providerOriginVerified: true;
}>>();
export async function mintS203MeasurementEvidenceClearance(limoRoot: string): Promise<{ ok: true; clearance: object } | { ok: false; error: string }> {
  const sel = readStrictS12SelectionRecord(limoRoot, 'activation');
  if (!sel.ok) return { ok: false, error: `evidence clearance: strict ACTIVATION selection refused (${String(sel.error).slice(0, 140)})` };
  // STAGE-B READER-CYCLE CORRECTION (mint ordering): a PROPOSED report can
  // NEVER mint, so it is refused on the raw status field BEFORE the
  // expensive full replay. Candidate-mode independent verification is
  // untouched — it still performs the complete replay; and an ADOPTED
  // report still goes through the full strict ACTIVATION read below (the
  // cheap pre-check can only refuse, never accept).
  const confinedEv = confinedRegularFile(limoRoot, path.join('core', S12_MEASUREMENT_FILE));
  if (!confinedEv.ok) {
    return { ok: false, error: `evidence clearance: ${confinedEv.error} — refused by the confined regular-file authority before reading bytes` };
  }
  try {
    const rawStatus = (JSON.parse(fs.readFileSync(confinedEv.abs, 'utf8')) as { status?: unknown }).status;
    if (rawStatus !== 'ADOPTED') {
      return { ok: false, error: `evidence clearance: measurement report status '${String(rawStatus)}' is not ADOPTED — refused before replay (cheap pre-check; adoption is the council's evidence step, and the strict ACTIVATION read still governs adopted reports)` };
    }
  } catch (e) {
    return { ok: false, error: `evidence clearance: measurement report unreadable for the cheap status pre-check (${safeText(e)})` };
  }
  const outcome = await readStrictS12MeasurementReport(limoRoot, 'activation', sel.receipt.fileSha256);
  if (!outcome.ok) return { ok: false, error: `evidence clearance: strict ACTIVATION measurement read refused (${String(outcome.error).slice(0, 160)})` };
  const r = outcome.receipt;
  if (r.status !== 'ADOPTED') return { ok: false, error: `evidence clearance: measurement report status '${r.status}' is not ADOPTED — a proposed report is never evidence` };
  if (!/^NON-VACUOUS/.test(r.derivedDisposition)) return { ok: false, error: `evidence clearance: reader-derived disposition '${r.derivedDisposition.slice(0, 100)}' is not NON-VACUOUS` };
  if (r.providerOriginVerified !== true) return { ok: false, error: 'evidence clearance: provider origin is NOT verified — recorded claims are never evidence' };
  if (r.selectionSha256 !== sel.receipt.fileSha256 || r.corpusSha256 !== sel.receipt.corpusSha256) {
    return { ok: false, error: 'evidence clearance: the report does not bind the EXPECTED selection/corpus — cross-corpus evidence is refused' };
  }
  const context = Object.freeze({
    kind: 'S203-MEASUREMENT-EVIDENCE-CLEARANCE' as const, root: path.resolve(limoRoot), mode: 'activation' as const,
    selectionSha256: r.selectionSha256, corpusSha256: r.corpusSha256, fileSha256: r.fileSha256,
    derivedDisposition: r.derivedDisposition, providerOriginVerified: true as const,
  });
  const clearance = deepFreeze({ ...context });
  S203_EVIDENCE_CONTEXTS.set(clearance as object, context);
  return { ok: true, clearance: clearance as object };
}
/** Returns the MINT-TIME context (never the object's own live fields) iff
 *  the value is a registered clearance; null for copies/forgeries. */
export function consumeS203MeasurementEvidenceClearance(o: unknown): null | Readonly<{ root: string; mode: 'activation'; selectionSha256: string; corpusSha256: string; fileSha256: string; derivedDisposition: string; providerOriginVerified: true }> {
  if (typeof o !== 'object' || o === null) return null;
  const ctx = S203_EVIDENCE_CONTEXTS.get(o);
  return ctx ?? null;
}

/** ROUND 2 (Codex delta 1): SYNC evidence-state classifier for the readiness
 *  gate's typed RED detail. It can only ever justify RED — a RUN-shaped
 *  report is 'RUN-SHAPED-UNVERIFIED' until the async strict reader (the
 *  activation-grade authority) verifies it; report bytes are never
 *  evidence by themselves. */
export function classifyS203MeasurementEvidenceSync(limoRoot: string): { state: 'SELECTION-NOT-ADOPTED' | 'NOT-RUN' | 'RUN-SHAPED-UNVERIFIED' | 'UNREADABLE'; detail: string } {
  const sel = readStrictS12SelectionRecord(limoRoot, 'activation');
  if (!sel.ok) return { state: 'SELECTION-NOT-ADOPTED', detail: String(sel.error).slice(0, 160) };
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(limoRoot, 'core', S12_MEASUREMENT_FILE), 'utf8')) as { measurement?: unknown; notRunReason?: unknown };
    if (raw.measurement === null) return { state: 'NOT-RUN', detail: `strict report derives NOT-RUN (${String(raw.notRunReason ?? '(no reason)').slice(0, 140)})` };
    return { state: 'RUN-SHAPED-UNVERIFIED', detail: 'a RUN-shaped report is not reader-derived evidence until the async strict measurement authority verifies it' };
  } catch (e) {
    return { state: 'UNREADABLE', detail: safeText(e).slice(0, 140) };
  }
}

/** TOTAL plain-snapshot guard (accessor/Proxy/cycle faults → typed). */
function snapshotPlain(v: unknown): { ok: true; value: unknown } | { ok: false; error: string } {
  if (v === null || typeof v !== 'object') return { ok: false, error: `not a JSON object (got ${v === null ? 'null' : typeof v})` };
  try {
    const s = JSON.stringify(v);
    if (typeof s !== 'string') return { ok: false, error: 'value does not serialize' };
    return { ok: true, value: JSON.parse(s) };
  } catch (e) {
    return { ok: false, error: `value could not even be inspected (accessor/Proxy fault: ${safeText(e)})` };
  }
}

function deepFreeze<T>(x: T): T {
  if (x !== null && typeof x === 'object') {
    for (const k of Object.keys(x as object)) deepFreeze((x as Record<string, unknown>)[k]);
    Object.freeze(x);
  }
  return x;
}

// ── the CLOSED selection-rule contracts ──────────────────────────────────────

const MINED_RULE_KEYS = ['targetPoses', 'maxPerFamily', 'maxPerDonor', 'heldOutCapability', 'jointBundleSemantics', 'satisfiabilityEvidence', 'setupExclusion', 'order', 'breadthConstraints'] as const;
const MINED_BREADTH_KEYS = ['poses', 'families', 'donors', 'replacements'] as const;
export const S12_BREADTH_CONSTRAINTS = Object.freeze({ poses: 5, families: 3, donors: 2, replacements: 3 });
const FRESH_RULE_KEYS = ['targetPoses', 'maxPerFamily', 'heldOutCapability', 'templateProvenance', 'satisfiabilityEvidence', 'separation', 'order', 'breadthConstraints'] as const;
const FRESH_BREADTH_KEYS = ['poses', 'families', 'templateClasses', 'replacements'] as const;
export const S12_FRESH_BREADTH_CONSTRAINTS = Object.freeze({ poses: 5, families: 3, templateClasses: 2, replacements: 3 });

interface S12PoseCommon { id: string; domain: string; payload: { premises: string[] }; sourcePath?: string; sourceCommit?: string; templateClass?: string; templateId?: string }

export interface S12SelectionRecord {
  schemaVersion: 1;
  kind: typeof S12_SELECTION_KIND;
  provenance: 'MINED-SOURCE' | 'FRESH-TEMPLATE';
  status: 'PROPOSED_NOT_ADOPTED' | 'ADOPTED';
  rulingAuthority: string;
  directorRuling: string;
  miner?: { source: string; identity: string; sha256: string; headCommit: string; workingTreeNote: string };
  generator?: { source: string; sha256: string; headCommit: string; workingTreeNote: string };
  templateSpec?: { file: string; sha256: string; ruleHash: string };
  fixedSourceUniverse?: string[];
  selectionRule: Record<string, unknown>;
  ruleHash: string;
  corpus: { file: string; sha256: string; poseCount: number };
  poses: S12PoseCommon[];
  familyDistribution: Record<string, number>;
  donorDistribution?: Record<string, number>;
  templateClassDistribution?: Record<string, number>;
  constraints: { met: boolean; shortfalls: string[] };
}

const MINED_SELECTION_KEYS = ['schemaVersion', 'kind', 'provenance', 'status', 'rulingAuthority', 'directorRuling', 'miner', 'fixedSourceUniverse', 'selectionRule', 'ruleHash', 'corpus', 'poses', 'familyDistribution', 'donorDistribution', 'constraints'] as const;
const FRESH_SELECTION_KEYS = ['schemaVersion', 'kind', 'provenance', 'status', 'rulingAuthority', 'directorRuling', 'generator', 'templateSpec', 'selectionRule', 'ruleHash', 'corpus', 'poses', 'familyDistribution', 'templateClassDistribution', 'constraints'] as const;

function keySetError(what: string, keys: string[], expected: ReadonlyArray<string>): string | null {
  const ks = [...keys].sort();
  const es = [...expected].sort();
  if (JSON.stringify(ks) === JSON.stringify(es)) return null;
  const extra = ks.filter((k) => !es.includes(k));
  const missing = es.filter((k) => !ks.includes(k));
  return `${what}: CLOSED schema violated — extra [${extra.join(', ')}], missing [${missing.join(', ')}]`;
}

/** Closed-schema SHAPE validation (variant-aware; TOTAL — never throws). */
export function validateS12SelectionShape(v: unknown): { ok: true; rec: S12SelectionRecord } | { ok: false; error: string } {
  try {
    const snap = snapshotPlain(v);
    if (!snap.ok) return { ok: false, error: `selection record: ${snap.error}` };
    const j = snap.value as Record<string, unknown>;
    if (Array.isArray(j)) return { ok: false, error: 'selection record: an array is not a record' };
    if (j.schemaVersion !== 1) return { ok: false, error: 'selection record: schemaVersion must be 1' };
    if (j.kind !== S12_SELECTION_KIND) return { ok: false, error: `selection record: kind '${String(j.kind).slice(0, 50)}' is not '${S12_SELECTION_KIND}'` };
    if (j.provenance !== 'MINED-SOURCE' && j.provenance !== 'FRESH-TEMPLATE') return { ok: false, error: `selection record: provenance '${String(j.provenance).slice(0, 40)}' is not a closed variant (MINED-SOURCE | FRESH-TEMPLATE)` };
    const mined = j.provenance === 'MINED-SOURCE';
    const kerr = keySetError('selection record', Object.keys(j), mined ? MINED_SELECTION_KEYS : FRESH_SELECTION_KEYS);
    if (kerr !== null) return { ok: false, error: kerr };
    if (j.status !== 'PROPOSED_NOT_ADOPTED' && j.status !== 'ADOPTED') return { ok: false, error: `selection record: status '${String(j.status).slice(0, 50)}' is not in the closed set` };
    if (typeof j.rulingAuthority !== 'string' || !S12_RULING_AUTHORITIES.includes(j.rulingAuthority)) return { ok: false, error: 'selection record: rulingAuthority is not in the closed authority set' };
    if (typeof j.directorRuling !== 'string' || j.directorRuling.length === 0) return { ok: false, error: 'selection record: directorRuling missing' };
    if (mined) {
      const m = j.miner as Record<string, unknown> | null;
      if (m === null || typeof m !== 'object' || Array.isArray(m)) return { ok: false, error: 'selection record: miner block missing' };
      if (m.source !== S12_MINER_SOURCE) return { ok: false, error: `selection record: miner.source '${String(m.source).slice(0, 60)}' is not the closed miner source '${S12_MINER_SOURCE}'` };
      if (m.identity !== S12_MINER_IDENTITY) return { ok: false, error: `selection record: miner.identity '${String(m.identity).slice(0, 40)}' is not the closed miner identity '${S12_MINER_IDENTITY}'` };
      if (typeof m.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(m.sha256)) return { ok: false, error: 'selection record: miner.sha256 missing/invalid' };
      if (typeof m.headCommit !== 'string' || !/^[0-9a-f]{40}$/.test(m.headCommit)) return { ok: false, error: 'selection record: miner.headCommit missing/invalid' };
      if (typeof m.workingTreeNote !== 'string') return { ok: false, error: 'selection record: miner.workingTreeNote missing' };
      const u = j.fixedSourceUniverse;
      if (!Array.isArray(u) || u.length === 0 || !u.every((x) => typeof x === 'string' && x.length > 0)) return { ok: false, error: 'selection record: fixedSourceUniverse missing/empty' };
      for (let i = 1; i < u.length; i++) if (!((u[i - 1] as string) < (u[i] as string))) return { ok: false, error: 'selection record: fixedSourceUniverse is not strictly sorted/unique' };
      if (j.corpus === null || typeof j.corpus !== 'object' || (j.corpus as { file?: unknown }).file !== S12_CORPUS_FILE) return { ok: false, error: `selection record: MINED-SOURCE corpus binding must name '${S12_CORPUS_FILE}'` };
    } else {
      const g = j.generator as Record<string, unknown> | null;
      if (g === null || typeof g !== 'object' || Array.isArray(g)) return { ok: false, error: 'selection record: generator block missing' };
      // OI-146 FREEZE (design §14.3.1): the generator block's key set is
      // CLOSED and carries the committed identity, mirroring the miner.
      const gkerr = keySetError('selection record generator block', Object.keys(g), ['source', 'sha256', 'headCommit', 'workingTreeNote']);
      if (gkerr !== null) return { ok: false, error: gkerr };
      if (g.source !== S12_FRESH_GENERATOR_SOURCE) return { ok: false, error: `selection record: generator.source '${String(g.source).slice(0, 60)}' is not the closed fresh generator '${S12_FRESH_GENERATOR_SOURCE}'` };
      if (typeof g.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(g.sha256)) return { ok: false, error: 'selection record: generator.sha256 missing/invalid' };
      if (typeof g.headCommit !== 'string' || !/^[0-9a-f]{40}$/.test(g.headCommit)) return { ok: false, error: 'selection record: generator.headCommit missing/invalid (the FRESH generator binds its committed identity)' };
      if (typeof g.workingTreeNote !== 'string') return { ok: false, error: 'selection record: generator.workingTreeNote missing' };
      const t = j.templateSpec as Record<string, unknown> | null;
      if (t === null || typeof t !== 'object' || Array.isArray(t) || t.file !== S12_FRESH_SPEC_FILE || typeof t.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(String(t.sha256)) || typeof t.ruleHash !== 'string' || !/^[0-9a-f]{64}$/.test(String(t.ruleHash))) {
        return { ok: false, error: `selection record: templateSpec binding {file=${S12_FRESH_SPEC_FILE}, 64-hex sha256, 64-hex ruleHash} missing/invalid` };
      }
      if (j.corpus === null || typeof j.corpus !== 'object' || (j.corpus as { file?: unknown }).file !== S12_FRESH_CORPUS_FILE) return { ok: false, error: `selection record: FRESH-TEMPLATE corpus binding must name '${S12_FRESH_CORPUS_FILE}'` };
    }
    const rule = j.selectionRule as Record<string, unknown> | null;
    if (rule === null || typeof rule !== 'object' || Array.isArray(rule)) return { ok: false, error: 'selection record: selectionRule missing' };
    // round-8 §23.6: the EXACT closed selection-rule object — never
    // arbitrary nonempty prose plus a self-computed hash. Both variants
    // compare against the canonical constants owned by this module.
    const canonicalRule = mined ? S12_MINED_SELECTION_RULE : S12_FRESH_SELECTION_RULE;
    if (stableJson(JSON.parse(JSON.stringify(rule))) !== stableJson(JSON.parse(JSON.stringify(canonicalRule)))) {
      return { ok: false, error: `selection record: selectionRule is not the EXACT closed canonical ${mined ? 'MINED' : 'FRESH'} rule object — every operative property is compared, never trusted from prose` };
    }
    if (typeof j.ruleHash !== 'string' || !/^[0-9a-f]{64}$/.test(j.ruleHash)) return { ok: false, error: 'selection record: ruleHash missing/invalid' };
    if (j.ruleHash !== s12RuleHash(rule)) return { ok: false, error: 'selection record: ruleHash does not reproduce from the recorded selectionRule (altered rule with unchanged hash, or vice versa) — refused' };
    const c = j.corpus as Record<string, unknown>;
    if (typeof c.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(String(c.sha256)) || !Number.isSafeInteger(c.poseCount)) {
      return { ok: false, error: 'selection record: corpus binding {64-hex sha256, integer poseCount} missing/invalid' };
    }
    const poses = j.poses;
    if (!Array.isArray(poses) || poses.length !== c.poseCount) return { ok: false, error: `selection record: embedded poses (${Array.isArray(poses) ? poses.length : 'none'}) ≠ corpus.poseCount (${String(c.poseCount)})` };
    for (const p of poses as unknown[]) {
      if (p === null || typeof p !== 'object' || Array.isArray(p)) return { ok: false, error: 'selection record: embedded pose is not an object (null/scalar/array elements are typed refusals, never thrown)' };
      const pr = p as Record<string, unknown>;
      const payload = pr.payload as { premises?: unknown } | null;
      // round-10 §25.4 (R10-4, STRICT ruled envelope): ordinary corpus poses
      // FORBID the domain key — the S12 corpus IS the math0 condition; a
      // per-pose domain is a misplaced field.
      if (typeof pr.id !== 'string' || 'domain' in pr || payload === null || typeof payload !== 'object' || Array.isArray(payload)
        || !Array.isArray(payload.premises) || payload.premises.length === 0 || !payload.premises.every((x: unknown) => typeof x === 'string')) {
        return { ok: false, error: 'selection record: embedded pose malformed (id/payload.premises; per-pose domain FORBIDDEN under the round-10 strict ruled envelope)' };
      }
      if (mined && (typeof pr.sourcePath !== 'string' || typeof pr.sourceCommit !== 'string')) return { ok: false, error: 'selection record: MINED-SOURCE pose lacks sourcePath/sourceCommit provenance' };
      if (!mined && (typeof pr.templateClass !== 'string' || typeof pr.templateId !== 'string')) return { ok: false, error: 'selection record: FRESH-TEMPLATE pose lacks templateClass/templateId provenance' };
    }
    for (const distKey of mined ? (['familyDistribution', 'donorDistribution'] as const) : (['familyDistribution', 'templateClassDistribution'] as const)) {
      const d = j[distKey] as Record<string, unknown> | null;
      if (d === null || typeof d !== 'object' || Array.isArray(d) || !Object.values(d).every((n) => Number.isSafeInteger(n) && (n as number) > 0)) {
        return { ok: false, error: `selection record: ${distKey} missing/malformed` };
      }
    }
    const cons = j.constraints as Record<string, unknown> | null;
    if (cons === null || typeof cons !== 'object' || Array.isArray(cons) || typeof cons.met !== 'boolean' || !Array.isArray(cons.shortfalls) || !cons.shortfalls.every((s: unknown) => typeof s === 'string')) {
      return { ok: false, error: 'selection record: constraints {met, shortfalls[]} missing/malformed' };
    }
    return { ok: true, rec: j as unknown as S12SelectionRecord };
  } catch (e) {
    return { ok: false, error: `selection record: shape validation fault (${safeText(e)}) — typed, never an escaped exception` };
  }
}

/** Recompute distributions + the frozen breadth constraints (variant-aware,
 *  the SAME shortfall strings the writers use). */
export function recomputeS12Constraints(poses: ReadonlyArray<{ payload: { premises: string[] }; sourcePath?: string; templateClass?: string }>, provenance: 'MINED-SOURCE' | 'FRESH-TEMPLATE' = 'MINED-SOURCE'): {
  familyDistribution: Record<string, number>;
  donorDistribution: Record<string, number>;
  templateClassDistribution: Record<string, number>;
  families: number; donors: number; templateClasses: number; replacements: number;
  met: boolean; shortfalls: string[];
} {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { math0PremiseFamilyKey } = require('./goldHuntCorpusProposal') as { math0PremiseFamilyKey: (p: ReadonlyArray<string>) => string };
  /* eslint-enable @typescript-eslint/no-var-requires */
  const familyDistribution: Record<string, number> = {};
  const donorDistribution: Record<string, number> = {};
  const templateClassDistribution: Record<string, number> = {};
  const retained = math0PremiseFamilyKey(S12_RETAINED_FAMILY_PREMISES);
  let replacements = 0;
  for (const p of poses) {
    const fk = math0PremiseFamilyKey(p.payload.premises);
    familyDistribution[fk] = (familyDistribution[fk] ?? 0) + 1;
    if (p.sourcePath !== undefined) donorDistribution[p.sourcePath] = (donorDistribution[p.sourcePath] ?? 0) + 1;
    if (p.templateClass !== undefined) templateClassDistribution[p.templateClass] = (templateClassDistribution[p.templateClass] ?? 0) + 1;
    if (fk !== retained) replacements++;
  }
  const families = Object.keys(familyDistribution).length;
  const donors = Object.keys(donorDistribution).length;
  const templateClasses = Object.keys(templateClassDistribution).length;
  const shortfalls: string[] = [];
  if (provenance === 'MINED-SOURCE') {
    if (poses.length !== S12_BREADTH_CONSTRAINTS.poses) shortfalls.push(`SELECTION-SHORTFALL: ${poses.length} pose(s) accepted (five required)`);
    if (families < S12_BREADTH_CONSTRAINTS.families) shortfalls.push(`FAMILY-SHORTFALL: ${families} structural family key(s) (≥3 required)`);
    if (donors < S12_BREADTH_CONSTRAINTS.donors) shortfalls.push(`DONOR-SHORTFALL: ${donors} donor location(s) (≥2 required)`);
    if (replacements < S12_BREADTH_CONSTRAINTS.replacements) shortfalls.push(`REPLACEMENT-SHORTFALL: ${replacements} genuine replacement(s) outside the retained family (≥3 required)`);
  } else {
    if (poses.length !== S12_FRESH_BREADTH_CONSTRAINTS.poses) shortfalls.push(`SELECTION-SHORTFALL: ${poses.length} pose(s) accepted (five required)`);
    if (families < S12_FRESH_BREADTH_CONSTRAINTS.families) shortfalls.push(`FAMILY-SHORTFALL: ${families} structural family key(s) (≥3 required)`);
    if (templateClasses < S12_FRESH_BREADTH_CONSTRAINTS.templateClasses) shortfalls.push(`TEMPLATE-CLASS-SHORTFALL: ${templateClasses} template class(es) (≥2 required)`);
    if (replacements < S12_FRESH_BREADTH_CONSTRAINTS.replacements) shortfalls.push(`REPLACEMENT-SHORTFALL: ${replacements} genuine replacement(s) outside the retained family (≥3 required)`);
  }
  return { familyDistribution, donorDistribution, templateClassDistribution, families, donors, templateClasses, replacements, met: shortfalls.length === 0, shortfalls };
}

/** round-7 §22.2 — REPO-BOUND provenance verification (canonical root):
 *  miner/generator source BYTES, commit resolution+containment (activation),
 *  the COMPLETE recomputed source universe, and per-pose provenance. */
export function verifyMinedProvenanceAgainstRepo(rec: Record<string, unknown>, repoRoot: string, mode: S12Mode): { ok: true } | { ok: false; error: string } {
  try {
    const provenance = rec.provenance;
    if (provenance === 'MINED-SOURCE') {
      const m = rec.miner as { source: string; sha256: string; headCommit: string; workingTreeNote: string };
      const abs = path.join(repoRoot, m.source);
      let onDisk: Buffer;
      try { onDisk = fs.readFileSync(abs); } catch { return { ok: false, error: `miner source '${m.source}' does not exist in the repository — invented provenance refused` }; }
      if (mode === 'activation') {
        if (m.workingTreeNote !== S12_MINER_CLEAN_COMMITTED_NOTE) {
          return { ok: false, error: 'activation requires the exact CLEAN_COMMITTED miner working-tree receipt — dirty or unverified source provenance cannot activate' };
        }
        if (!gitOk(repoRoot, ['rev-parse', '--verify', `${m.headCommit}^{commit}`])) return { ok: false, error: `miner.headCommit ${m.headCommit.slice(0, 12)}… does not resolve to a commit in the repository — invented provenance refused` };
        const committed = gitShow(repoRoot, `${m.headCommit}:${m.source}`);
        if (committed === null) return { ok: false, error: `the recorded commit does not CONTAIN the miner source '${m.source}'` };
        if (sha256(committed) !== m.sha256) return { ok: false, error: `miner.sha256 does not match the COMMITTED miner bytes at the recorded commit — activation binds committed miner bytes` };
      } else {
        if (sha256(onDisk) !== m.sha256) return { ok: false, error: 'miner.sha256 does not match the actual miner source bytes — regenerate the selection record after miner changes (invented hashes refused)' };
        if (!gitOk(repoRoot, ['rev-parse', '--verify', `${m.headCommit}^{commit}`])) return { ok: false, error: `miner.headCommit ${m.headCommit.slice(0, 12)}… does not resolve to a commit in the repository — invented provenance refused` };
      }
      const recordedUniverse = rec.fixedSourceUniverse as string[];
      const actualUniverse = fixedSourceUniverse(repoRoot);
      if (actualUniverse.length === 0) return { ok: false, error: 'the source universe could not be recomputed from the repository' };
      if (stableJson(recordedUniverse) !== stableJson(actualUniverse)) {
        const extra = recordedUniverse.filter((x) => !actualUniverse.includes(x)).slice(0, 3);
        const missing = actualUniverse.filter((x) => !recordedUniverse.includes(x)).slice(0, 3);
        return { ok: false, error: `fixedSourceUniverse does not equal the recomputed closed-glob universe (fabricated entries [${extra.join(', ')}]; missing [${missing.join(', ')}]) — the COMPLETE universe is recomputed, never trusted` };
      }
      const universeSet = new Set(recordedUniverse);
      const donorCount = new Map<string, number>();
      const seenIds: string[] = [];
      for (const pu of rec.poses as Array<Record<string, unknown>>) {
        const p = pu as { id: string; payload: { premises: string[] }; sourcePath: string; sourceCommit: string };
        seenIds.push(p.id);
        if (!universeSet.has(p.sourcePath)) return { ok: false, error: `pose '${p.id}' provenance '${p.sourcePath}' is not in the fixed source universe` };
        if (!gitOk(repoRoot, ['rev-parse', '--verify', `${p.sourceCommit}^{commit}`])) return { ok: false, error: `pose '${p.id}' sourceCommit does not resolve` };
        const blob = gitShow(repoRoot, `${p.sourceCommit}:${p.sourcePath}`);
        if (blob === null) return { ok: false, error: `pose '${p.id}' sourceCommit does not contain '${p.sourcePath}'` };
        const text = blob.toString('utf8');
        for (const prem of p.payload.premises) {
          if (!text.includes(`'${prem}'`)) return { ok: false, error: `pose '${p.id}' premise '${prem.slice(0, 40)}' does not occur in its committed donor blob — provenance refused` };
        }
        const dc = (donorCount.get(p.sourcePath) ?? 0) + 1;
        donorCount.set(p.sourcePath, dc);
        if (dc > 2) return { ok: false, error: `donor cap violated: '${p.sourcePath}' contributes ${dc} poses (≤2 required by the banked rule)` };
      }
      for (let i = 0; i < seenIds.length; i++) {
        if (seenIds[i] !== `math0-p${String(i + 1).padStart(3, '0')}`) return { ok: false, error: `pose ordering/ids are not the sequential banked selection order (position ${i + 1} carries '${seenIds[i]}')` };
      }
      return { ok: true };
    }
    // FRESH-TEMPLATE
    const g = rec.generator as { source: string; sha256: string; headCommit: string; workingTreeNote: string };
    let genBytes: Buffer;
    try { genBytes = fs.readFileSync(path.join(repoRoot, g.source)); } catch { return { ok: false, error: `generator source '${g.source}' does not exist in the repository — invented provenance refused` }; }
    if (sha256(genBytes) !== g.sha256) return { ok: false, error: 'generator.sha256 does not match the actual generator source bytes — regenerate the selection record after generator changes' };
    // OI-146 FREEZE (design §14.3.1): the generator's COMMITTED identity is
    // verified like the miner's — activation binds committed generator
    // bytes plus the exact closed clean receipt; candidate mode still
    // requires the recorded commit to resolve.
    if (mode === 'activation') {
      const currentGenerator = verifyTrackedAndCleanPath(repoRoot, g.source, 'generator source');
      if (currentGenerator !== null) return { ok: false, error: currentGenerator };
      if (g.workingTreeNote !== S12_GENERATOR_CLEAN_COMMITTED_NOTE) {
        return { ok: false, error: 'activation requires the exact CLEAN_COMMITTED generator working-tree receipt — dirty or unverified generator provenance cannot activate' };
      }
      if (!gitOk(repoRoot, ['rev-parse', '--verify', `${g.headCommit}^{commit}`])) return { ok: false, error: `generator.headCommit ${g.headCommit.slice(0, 12)}… does not resolve to a commit in the repository — invented provenance refused` };
      const committedGen = gitShow(repoRoot, `${g.headCommit}:${g.source}`);
      if (committedGen === null) return { ok: false, error: `the recorded commit does not CONTAIN the generator source '${g.source}'` };
      if (sha256(committedGen) !== g.sha256) return { ok: false, error: 'generator.sha256 does not match the COMMITTED generator bytes at the recorded commit — activation binds committed generator bytes' };
    } else if (!gitOk(repoRoot, ['rev-parse', '--verify', `${g.headCommit}^{commit}`])) {
      return { ok: false, error: `generator.headCommit ${g.headCommit.slice(0, 12)}… does not resolve to a commit in the repository — invented provenance refused` };
    }
    const seenIds = (rec.poses as Array<{ id: string }>).map((p) => p.id);
    for (let i = 0; i < seenIds.length; i++) {
      if (seenIds[i] !== `math0-fresh-p${String(i + 1).padStart(3, '0')}`) return { ok: false, error: `fresh pose ordering/ids are not sequential (position ${i + 1} carries '${seenIds[i]}')` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `provenance verification fault (${safeText(e)}) — typed, never an escaped exception` };
  }
}

export interface S12SelectionReceipt {
  fileSha256: string;
  provenance: 'MINED-SOURCE' | 'FRESH-TEMPLATE';
  /** FRESH-TEMPLATE: the byte-verified template-spec hash (null for MINED). */
  specSha256: string | null;
  status: 'PROPOSED_NOT_ADOPTED' | 'ADOPTED';
  ruleHash: string;
  corpusFile: string;
  corpusSha256: string;
  poseCount: number;
  repoBound: boolean;
  recomputed: { met: boolean; shortfalls: string[]; families: number; donors: number; templateClasses: number; replacements: number };
}

export type S12SelectionOutcome = { ok: true; rec: S12SelectionRecord; receipt: S12SelectionReceipt } | { ok: false; error: string };

/** The strict S12 SELECTION reader (candidate + activation paths; TOTAL). */
export function readStrictS12SelectionRecord(root: string, mode: S12Mode): S12SelectionOutcome {
  try {
    const canonical = isCanonicalRoot(root);
    if (mode === 'activation' && !canonical) {
      return { ok: false, error: 'S12 selection: ACTIVATION reads only the CANONICAL adoption root — a fixture/isolated root can never activate' };
    }
    const rel = path.join('core', S12_SELECTION_FILE);
    const cf = confinedRegularFile(root, rel);
    if (!cf.ok) return { ok: false, error: `S12 selection: ${cf.error}` };
    let raw: string;
    try { raw = fs.readFileSync(cf.abs, 'utf8'); } catch (e) { return { ok: false, error: `S12 selection: unreadable (${safeText(e)})` }; }
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch (e) { return { ok: false, error: `S12 selection: not JSON (${safeText(e)})` }; }
    const shape = validateS12SelectionShape(parsed);
    if (!shape.ok) return { ok: false, error: `S12 selection: ${shape.error}` };
    const rec = shape.rec;
    // corpus bytes + full-object pose equality (variant-selected filename).
    const corpusRel = path.join('core', rec.corpus.file);
    const ccf = confinedRegularFile(root, corpusRel);
    if (!ccf.ok) return { ok: false, error: `S12 selection: corpus ${ccf.error}` };
    const corpusBytes = fs.readFileSync(ccf.abs);
    if (sha256(corpusBytes) !== rec.corpus.sha256) return { ok: false, error: 'S12 selection: corpus file bytes do not match the recorded corpus hash — altered corpus bytes refused' };
    let corpusDoc: { poses?: unknown };
    try { corpusDoc = JSON.parse(corpusBytes.toString('utf8')) as { poses?: unknown }; } catch (e) { return { ok: false, error: `S12 selection: corpus not JSON (${safeText(e)})` }; }
    if (!Array.isArray(corpusDoc.poses) || corpusDoc.poses.length !== rec.corpus.poseCount) {
      return { ok: false, error: `S12 selection: corpus file carries ${Array.isArray(corpusDoc.poses) ? corpusDoc.poses.length : 'no'} pose(s) ≠ recorded poseCount ${rec.corpus.poseCount}` };
    }
    if (stableJson(JSON.parse(JSON.stringify(rec.poses))) !== stableJson(JSON.parse(JSON.stringify(corpusDoc.poses)))) {
      return { ok: false, error: 'S12 selection: embedded poses ≠ corpus file poses (full-object equality required)' };
    }
    // distributions + constraints recomputed; invented counts refuse.
    const rc = recomputeS12Constraints(rec.poses as never, rec.provenance);
    if (stableJson(rc.familyDistribution) !== stableJson(rec.familyDistribution)) {
      return { ok: false, error: 'S12 selection: familyDistribution does not recompute from the embedded poses — invented counts refused' };
    }
    if (rec.provenance === 'MINED-SOURCE' && stableJson(rc.donorDistribution) !== stableJson(rec.donorDistribution ?? {})) {
      return { ok: false, error: 'S12 selection: donorDistribution does not recompute from the embedded poses — invented counts refused' };
    }
    if (rec.provenance === 'FRESH-TEMPLATE' && stableJson(rc.templateClassDistribution) !== stableJson(rec.templateClassDistribution ?? {})) {
      return { ok: false, error: 'S12 selection: templateClassDistribution does not recompute from the embedded poses — invented counts refused' };
    }
    if (rc.met !== rec.constraints.met || stableJson(rc.shortfalls) !== stableJson(rec.constraints.shortfalls)) {
      return { ok: false, error: `S12 selection: constraints do not recompute (recorded met=${rec.constraints.met}/${rec.constraints.shortfalls.length} shortfall(s); recomputed met=${rc.met}/${rc.shortfalls.length}) — readiness can never come from recorded flags alone` };
    }
    // round-8 §23.6: EVERY operative rule is recomputed — the per-family cap
    // (maxPerFamily=2) refuses a 3/1/1 distribution outright (both
    // variants), and the MINED per-donor cap refuses >2 per donor.
    for (const [fk, n] of Object.entries(rc.familyDistribution)) {
      if (n > 2) return { ok: false, error: `S12 selection: family cap VIOLATED — family '${fk.slice(0, 50)}…' carries ${n} pose(s) (maxPerFamily=2); minimum-breadth satisfaction never excuses a cap violation` };
    }
    if (rec.provenance === 'MINED-SOURCE') {
      for (const [dk, n] of Object.entries(rc.donorDistribution)) {
        if (n > 2) return { ok: false, error: `S12 selection: donor cap VIOLATED — '${dk}' carries ${n} pose(s) (maxPerDonor=2)` };
      }
    }
    // round-8 §23.6: FRESH-TEMPLATE spec authority — the spec bytes are
    // READ, hash-verified, parsed by the closed reader, and every embedded
    // pose must be a spec-template member in spec order.
    let specSha256: string | null = null;
    if (rec.provenance === 'FRESH-TEMPLATE') {
      const t = rec.templateSpec as { sha256: string; ruleHash: string };
      const spec = readFreshTemplateSpec(root, t.sha256);
      if (!spec.ok) return { ok: false, error: `S12 selection: ${spec.error}` };
      specSha256 = spec.specSha256;
      if (t.ruleHash !== rec.ruleHash) return { ok: false, error: 'S12 selection: templateSpec.ruleHash does not equal the record ruleHash — the spec binding and the rule must be one authority' };
      const specOrder = spec.templates.map((tp) => tp.templateId);
      let cursor = -1;
      for (const pu of rec.poses) {
        const pose = pu as { id: string; payload: { premises: string[] }; templateId?: string; templateClass?: string };
        const tpl = spec.templates.find((tp) => tp.templateId === pose.templateId);
        if (tpl === undefined) return { ok: false, error: `S12 selection: pose '${pose.id}' names template '${String(pose.templateId)}' which is NOT in the byte-verified spec — template membership is proven, never trusted` };
        if (tpl.templateClass !== pose.templateClass) return { ok: false, error: `S12 selection: pose '${pose.id}' template class disagrees with the spec` };
        if (stableJson(pose.payload.premises) !== stableJson(tpl.premises)) {
          return { ok: false, error: `S12 selection: pose '${pose.id}' premises do not equal spec template '${tpl.templateId}' premises — membership is byte-exact` };
        }
        const idx = specOrder.indexOf(tpl.templateId);
        if (idx <= cursor) return { ok: false, error: `S12 selection: pose '${pose.id}' violates the banked spec template ORDER` };
        cursor = idx;
      }
    }
    // repo-bound provenance verification at the canonical root (both modes).
    let repoBound = false;
    if (canonical) {
      const pv = verifyMinedProvenanceAgainstRepo(rec as unknown as Record<string, unknown>, REPO, mode);
      if (!pv.ok) return { ok: false, error: `S12 selection: ${pv.error}` };
      repoBound = true;
    }
    if (mode === 'activation') {
      if (rec.status !== 'ADOPTED') return { ok: false, error: `S12 selection: activation requires the terminal ADOPTED status — '${rec.status}' (PROPOSED records can never make activation ready)` };
      // round-9 §24 (I-K6): activation additionally requires the FRESH
      // template spec in its TRACKED, COMMITTED, CLEAN form (the bytes were
      // already hash-verified above) — an edited-on-disk spec can never
      // back an activation.
      const activationTracked: Array<[string, string]> = [[rel, 'selection record'], [corpusRel, 'corpus']];
      if (rec.provenance === 'FRESH-TEMPLATE') activationTracked.push([path.join('core', S12_FRESH_SPEC_FILE), 'template spec']);
      for (const [r, what] of activationTracked) {
        const tc = verifyTrackedAndCleanPath(root, r, what);
        if (tc !== null) return { ok: false, error: `S12 selection: ${tc}` };
      }
    }
    return {
      ok: true,
      rec,
      receipt: deepFreeze({
        fileSha256: sha256(raw),
        provenance: rec.provenance,
        specSha256,
        status: rec.status,
        ruleHash: rec.ruleHash,
        corpusFile: rec.corpus.file,
        corpusSha256: rec.corpus.sha256,
        poseCount: rec.corpus.poseCount,
        repoBound,
        recomputed: { met: rc.met, shortfalls: [...rc.shortfalls], families: rc.families, donors: rc.donors, templateClasses: rc.templateClasses, replacements: rc.replacements },
      }),
    };
  } catch (e) {
    return { ok: false, error: `S12 selection: reader fault (${safeText(e)}) — typed, never an escaped exception` };
  }
}

// ── measurement ───────────────────────────────────────────────────────────────

export interface S12CellEmission {
  canonicalId: string;
  /** round-8 §23.1: the strict replayable candidate body — REQUIRED in
   *  persisted RUN-shape reports (recorded booleans are never authority). */
  body?: { out: string; prog: string };
  /** round-9 §24.2: the COMPLETE provider-emitted raw candidate. */
  rawCandidate?: unknown;
  admitted: boolean;
  admissionReceipt: string;
  independentlySound: boolean;
  soundnessReceipt: string;
  g12Label: string;
}
export interface S12Cell {
  poseId: string;
  seed: number;
  raw: number;
  /** round-9 §24.1: the COMPLETE provider raw return for this cell. */
  transcript?: unknown[];
  emissions: S12CellEmission[];
}

export interface S12UniqueCanonicalRow {
  canonicalId: string;
  poses: string[];
  families: string[];
  donors: string[];
  admitted: boolean;
  independentlySound: boolean;
  seedRepetitions?: number;
}

/** The banked §20.3 DISTRIBUTED non-vacuity derivation (unchanged). */
export function deriveMeasurementDisposition(rows: ReadonlyArray<S12UniqueCanonicalRow>): { disposition: string; reasons: string[] } {
  const reasons: string[] = [];
  const byId = new Map<string, S12UniqueCanonicalRow>();
  for (const r of rows) {
    const prev = byId.get(r.canonicalId);
    if (prev === undefined) {
      byId.set(r.canonicalId, { ...r, poses: [...new Set(r.poses)], families: [...new Set(r.families)], donors: [...new Set(r.donors)] });
    } else {
      prev.poses = [...new Set([...prev.poses, ...r.poses])];
      prev.families = [...new Set([...prev.families, ...r.families])];
      prev.donors = [...new Set([...prev.donors, ...r.donors])];
      prev.admitted = prev.admitted && r.admitted;
      prev.independentlySound = prev.independentlySound && r.independentlySound;
    }
  }
  const unique = [...byId.values()];
  const qualifying = unique.filter((r) => r.admitted && r.independentlySound);
  if (unique.length !== rows.length) reasons.push(`${rows.length} row(s) collapse to ${unique.length} unique canonical candidate(s) — repetitions are one item of evidence`);
  const dropped = unique.length - qualifying.length;
  if (dropped > 0) reasons.push(`${dropped} canonical candidate(s) failed executor admission or the independent soundness re-check`);
  const poses = new Set(qualifying.flatMap((r) => r.poses));
  const families = new Set(qualifying.flatMap((r) => r.families));
  const donors = new Set(qualifying.flatMap((r) => r.donors));
  const distributed = qualifying.length > 0 && poses.size >= 3 && families.size >= 3 && donors.size >= 2;
  reasons.push(`distributed productivity: ${qualifying.length} qualifying canonical(s) over ${poses.size} pose(s) / ${families.size} family(ies) / ${donors.size} donor(s) (need >0 / ≥3 / ≥3 / ≥2)`);
  return distributed
    ? { disposition: `NON-VACUOUS (banked §20.3 distributed criteria met: ${reasons[reasons.length - 1]})`, reasons }
    : { disposition: `MECHANISM-INAPPLICABLE (banked §20.3 distributed criteria NOT met — return to council; selection is never tuned around this measurement)`, reasons };
}

/** round-7 §22.3 — DERIVE the unique canonical rows from the immutable cell
 *  receipts + the VERIFIED selection record (families/donors come from the
 *  selection poses, never from measurement prose). */
export function deriveUniqueCanonicalsFromCells(cells: ReadonlyArray<S12Cell>, selection: S12SelectionRecord): S12UniqueCanonicalRow[] {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { math0PremiseFamilyKey } = require('./goldHuntCorpusProposal') as { math0PremiseFamilyKey: (p: ReadonlyArray<string>) => string };
  /* eslint-enable @typescript-eslint/no-var-requires */
  const poseMeta = new Map<string, { family: string; donor: string }>();
  for (const p of selection.poses) {
    poseMeta.set(p.id, {
      family: math0PremiseFamilyKey(p.payload.premises),
      donor: p.sourcePath ?? `template:${p.templateClass ?? 'unknown'}`,
    });
  }
  const byId = new Map<string, S12UniqueCanonicalRow & { seedRepetitions: number }>();
  for (const cell of cells) {
    const meta = poseMeta.get(cell.poseId);
    if (meta === undefined) continue;   // coverage checks refuse separately
    for (const e of cell.emissions) {
      // round-10 §25.1: typed NON-PROJECTABLE dispositions carry no
      // canonical identity — only EVALUATED (body-bearing) emissions
      // derive rows. Suppression is impossible: the reader's positional
      // total-consumption rule forces every projectable member into the
      // evaluated set before this derivation runs.
      if (e.body === undefined) continue;
      const prev = byId.get(e.canonicalId);
      if (prev === undefined) {
        byId.set(e.canonicalId, { canonicalId: e.canonicalId, poses: [cell.poseId], families: [meta.family], donors: [meta.donor], admitted: e.admitted, independentlySound: e.independentlySound, seedRepetitions: 1 });
      } else {
        if (!prev.poses.includes(cell.poseId)) prev.poses.push(cell.poseId);
        if (!prev.families.includes(meta.family)) prev.families.push(meta.family);
        if (!prev.donors.includes(meta.donor)) prev.donors.push(meta.donor);
        prev.admitted = prev.admitted && e.admitted;
        prev.independentlySound = prev.independentlySound && e.independentlySound;
        prev.seedRepetitions++;
      }
    }
  }
  return [...byId.values()];
}

export interface S12MeasurementReceipt {
  fileSha256: string;
  status: 'PROPOSED_NOT_ADOPTED' | 'ADOPTED';
  selectionSha256: string;
  corpusSha256: string;
  derivedDisposition: string;
  reasons: string[];
  /** round-9 §24.1: true iff the provider-origin rerun verified every
   *  cell's complete transcript (always true for accepted RUN shapes;
   *  false for NOT-RUN shapes where no evidence exists to verify). */
  providerOriginVerified: boolean;
}

export type S12MeasurementOutcome = { ok: true; receipt: S12MeasurementReceipt } | { ok: false; error: string };

export type S12MeasurementWriterEntryOutcome =
  | { ok: true; state: 'ABSENT' }
  | { ok: true; state: 'VALID-NOT-RUN'; fileSha256: string }
  | { ok: false; error: string };

type S12MeasurementWriterInspectionHooks = {
  readFile: (abs: string) => Buffer;
};

/** Non-writing entry authority for the canonical measurement writer.
 *
 * The preservation rule is deliberately asymmetric: absence and a strictly
 * valid PROPOSED NOT-RUN report are the only states from which measurement
 * may proceed.  Any other existing artifact is evidence-or-ambiguity and is
 * preserved fail-closed.  In particular, parse/read/confinement failures can
 * never be reinterpreted as absence and can never fall through to the
 * writer's report-refresh or provider path.
 *
 * This accepts a root only so isolated controls can exercise the pure,
 * non-writing authority.  The production writer passes its fixed canonical
 * root and exposes no caller-supplied repository or filesystem world. */
async function inspectS12MeasurementArtifactForWriterInner(
  root: string,
  hooks: S12MeasurementWriterInspectionHooks,
): Promise<S12MeasurementWriterEntryOutcome> {
  const rel = path.join('core', S12_MEASUREMENT_FILE);
  let rootReal: string;
  try { rootReal = fs.realpathSync(root); }
  catch (e) {
    return { ok: false, error: `MEASUREMENT-EVIDENCE-PRESERVATION-INCOMPLETE: confined root is unreadable (${safeText(e)})` };
  }
  const abs = path.join(rootReal, rel);
  try {
    fs.lstatSync(abs);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') return { ok: true, state: 'ABSENT' };
    return { ok: false, error: `MEASUREMENT-EVIDENCE-PRESERVATION-INCOMPLETE: existing report state cannot be established (${safeText(e)})` };
  }
  const confined = confinedRegularFile(root, rel);
  if (!confined.ok) {
    return { ok: false, error: `MEASUREMENT-EVIDENCE-PRESERVATION-INCOMPLETE: ${confined.error}` };
  }
  let bytes: Buffer;
  try { bytes = hooks.readFile(confined.abs); }
  catch (e) {
    return { ok: false, error: `MEASUREMENT-EVIDENCE-PRESERVATION-INCOMPLETE: existing report is unreadable (${safeText(e)})` };
  }
  let parsed: unknown;
  try { parsed = JSON.parse(bytes.toString('utf8')); }
  catch (e) {
    return { ok: false, error: `MEASUREMENT-EVIDENCE-PRESERVATION-INCOMPLETE: existing report is not JSON (${safeText(e)})` };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'MEASUREMENT-EVIDENCE-PRESERVATION-INCOMPLETE: existing report is not a JSON object' };
  }
  const report = parsed as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(report, 'measurement')) {
    return { ok: false, error: "MEASUREMENT-EVIDENCE-PRESERVATION-INCOMPLETE: existing report has no own 'measurement' field" };
  }
  if (report.measurement !== null) {
    return { ok: false, error: 'MEASUREMENT-EVIDENCE-ALREADY-RECORDED: the canonical measurement report carries a non-null measurement field — a writer invocation is refused before preflight/provider loading and the bytes remain untouched; superseding or invalidating evidence requires a separate directed act' };
  }
  if (report.status !== 'PROPOSED_NOT_ADOPTED') {
    return { ok: false, error: `MEASUREMENT-EVIDENCE-PRESERVATION-INCOMPLETE: a NOT-RUN report is writable only at status PROPOSED_NOT_ADOPTED (got '${String(report.status).slice(0, 60)}')` };
  }
  const selection = readStrictS12SelectionRecord(root, 'candidate');
  if (!selection.ok) {
    return { ok: false, error: `MEASUREMENT-EVIDENCE-PRESERVATION-INCOMPLETE: the existing NOT-RUN report's selection authority does not verify (${selection.error})` };
  }
  const strict = await readStrictS12MeasurementReport(root, 'candidate', selection.receipt.fileSha256);
  if (!strict.ok) {
    return { ok: false, error: `MEASUREMENT-EVIDENCE-PRESERVATION-INCOMPLETE: the existing NOT-RUN report does not strictly verify (${strict.error})` };
  }
  if (!/^MEASUREMENT-NOT-RUN/.test(strict.receipt.derivedDisposition) || strict.receipt.providerOriginVerified !== false) {
    return { ok: false, error: `MEASUREMENT-EVIDENCE-PRESERVATION-INCOMPLETE: the existing null-measurement report did not derive the closed NOT-RUN/no-provider-origin state ('${strict.receipt.derivedDisposition.slice(0, 100)}')` };
  }
  return { ok: true, state: 'VALID-NOT-RUN', fileSha256: strict.receipt.fileSha256 };
}

export async function inspectS12MeasurementArtifactForWriter(root: string): Promise<S12MeasurementWriterEntryOutcome> {
  return inspectS12MeasurementArtifactForWriterInner(root, {
    readFile: (abs) => fs.readFileSync(abs),
  });
}

/** Non-writing test surface for deterministic read-failure coverage.  The
 * canonical writer never receives this hook: its fixed-root production path
 * always calls inspectS12MeasurementArtifactForWriter above. */
export async function __testInspectS12MeasurementArtifactForWriter(
  root: string,
  hooks: Partial<S12MeasurementWriterInspectionHooks> = {},
): Promise<S12MeasurementWriterEntryOutcome> {
  return inspectS12MeasurementArtifactForWriterInner(root, {
    readFile: hooks.readFile ?? ((abs) => fs.readFileSync(abs)),
  });
}

const MEASUREMENT_BASE_KEYS = ['schemaVersion', 'kind', 'status', 'selectionRecord', 'corpus', 'measurement', 'notRunReason', 'priorMeasurementInvalidated', 'bankedMeasurementCriteria', 'disposition'] as const;
const MEASUREMENT_RUN_KEYS = ['provider', 'admission', 'evaluator', 'seeds', 'expectedCells', 'cells', 'perPose', 'uniqueCanonicals', 'sectionOneTwoOutcomes'] as const;

/** The strict S12 MEASUREMENT reader (TOTAL; round-7 hardened). */
/** STAGE-B READER-CYCLE CORRECTION: module-private re-entrancy depth. The
 *  strict reader must NEVER be re-entered while a read is in flight — that
 *  is exactly the recursive-authority-construction species (reader →
 *  replay authority → bundle → reader). Nested entry refuses TYPED,
 *  fail-closed. Reads are sequential throughout this codebase (the z3
 *  single-context discipline); a false trip from deliberate concurrent
 *  reads would be a loud typed refusal, never silent corruption. */
let strictMeasurementReadInFlight = 0;
export async function readStrictS12MeasurementReport(root: string, mode: S12Mode, expectedSelectionSha256: string, hooks: S12MeasurementReadHooks = {}): Promise<S12MeasurementOutcome> {
  if (strictMeasurementReadInFlight > 0) {
    return { ok: false, error: 'S12 measurement: RECURSIVE-READER-ENTRY — the strict measurement reader was re-entered while a read was in flight (the recursive-authority-construction species: reader → replay authority → bundle → reader). Nested reads refuse fail-closed; authority construction must never traverse the strict reader.' };
  }
  strictMeasurementReadInFlight++;
  try {
    return await readStrictS12MeasurementReportGuardedInner(root, mode, expectedSelectionSha256, hooks);
  } finally {
    strictMeasurementReadInFlight--;
  }
}
async function readStrictS12MeasurementReportGuardedInner(root: string, mode: S12Mode, expectedSelectionSha256: string, hooks: S12MeasurementReadHooks = {}): Promise<S12MeasurementOutcome> {
  try {
    const canonical = isCanonicalRoot(root);
    if (mode === 'activation' && !canonical) return { ok: false, error: 'S12 measurement: ACTIVATION reads only the CANONICAL adoption root' };
    const rel = path.join('core', S12_MEASUREMENT_FILE);
    const cf = confinedRegularFile(root, rel);
    if (!cf.ok) return { ok: false, error: `S12 measurement: ${cf.error}` };
    let raw: string;
    try { raw = fs.readFileSync(cf.abs, 'utf8'); } catch (e) { return { ok: false, error: `S12 measurement: unreadable (${safeText(e)})` }; }
    let parsedU: unknown;
    try { parsedU = JSON.parse(raw); } catch (e) { return { ok: false, error: `S12 measurement: not JSON (${safeText(e)})` }; }
    const snap = snapshotPlain(parsedU);
    if (!snap.ok) return { ok: false, error: `S12 measurement: ${snap.error}` };
    const j = snap.value as Record<string, unknown>;
    if (Array.isArray(j)) return { ok: false, error: 'S12 measurement: an array is not a report' };
    const keys = Object.keys(j);
    const extra = keys.filter((k) => !(MEASUREMENT_BASE_KEYS as ReadonlyArray<string>).includes(k));
    if (extra.length > 0) return { ok: false, error: `S12 measurement: CLOSED schema violated — extra keys [${extra.join(', ')}]` };
    for (const k of ['schemaVersion', 'kind', 'status', 'selectionRecord', 'corpus', 'measurement'] as const) {
      if (!(k in j)) return { ok: false, error: `S12 measurement: required key '${k}' missing` };
    }
    if (j.schemaVersion !== 1) return { ok: false, error: 'S12 measurement: schemaVersion must be 1' };
    if (j.kind !== S12_MEASUREMENT_KIND) return { ok: false, error: `S12 measurement: kind '${String(j.kind).slice(0, 50)}' is not '${S12_MEASUREMENT_KIND}'` };
    if (j.status !== 'PROPOSED_NOT_ADOPTED' && j.status !== 'ADOPTED') return { ok: false, error: 'S12 measurement: status not in the closed set' };
    const sr = j.selectionRecord as Record<string, unknown> | null;
    if (sr === null || typeof sr !== 'object' || Array.isArray(sr) || sr.file !== S12_SELECTION_FILE || typeof sr.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(String(sr.sha256))) {
      return { ok: false, error: `S12 measurement: selectionRecord binding {file=${S12_SELECTION_FILE}, 64-hex sha256} missing/invalid` };
    }
    // the measurement is only readable THROUGH the verified selection.
    const selRead = readStrictS12SelectionRecord(root, mode === 'activation' ? 'activation' : 'candidate');
    if (!selRead.ok) return { ok: false, error: `S12 measurement: the bound selection record does not verify — ${selRead.error}` };
    const selBytesSha = selRead.receipt.fileSha256;
    if (sr.sha256 !== selBytesSha) return { ok: false, error: `S12 measurement: bound selection hash ${String(sr.sha256).slice(0, 12)}… is stale — the selection file bytes hash ${selBytesSha.slice(0, 12)}… (selection↔measurement mismatch refused)` };
    if (expectedSelectionSha256 !== selBytesSha) return { ok: false, error: 'S12 measurement: caller-verified selection hash does not match the selection file bytes' };
    const co = j.corpus as Record<string, unknown> | null;
    if (co === null || typeof co !== 'object' || Array.isArray(co) || co.file !== selRead.receipt.corpusFile || typeof co.sha256 !== 'string' || co.sha256 !== selRead.receipt.corpusSha256) {
      return { ok: false, error: `S12 measurement: corpus binding must equal the verified selection corpus (${selRead.receipt.corpusFile} @ ${selRead.receipt.corpusSha256.slice(0, 12)}…)` };
    }
    // Activation authority over the REPORT itself is established before a
    // RUN-shaped body can reach any dynamic provider/replay code.  A future
    // authorization cannot make a PROPOSED, dirty, staged-only, or
    // non-current report executable.
    if (mode === 'activation') {
      if (j.status !== 'ADOPTED') return { ok: false, error: 'S12 measurement: activation requires the terminal ADOPTED status' };
      const tc = verifyTrackedAndCleanPath(root, rel, 'measurement report');
      if (tc !== null) return { ok: false, error: `S12 measurement: ${tc}` };
    }

    let derived: { disposition: string; reasons: string[] };
    let providerOriginVerified = false;
    const meas = j.measurement;
    if (meas === null) {
      if (typeof j.notRunReason !== 'string' || j.notRunReason.length === 0) return { ok: false, error: 'S12 measurement: NOT-RUN shape requires a typed notRunReason' };
      derived = { disposition: `MEASUREMENT-NOT-RUN: ${j.notRunReason}`, reasons: ['measurement fields absent (measurement: null) — the reader derives NOT-RUN'] };
    } else if (typeof meas === 'object' && !Array.isArray(meas)) {
      const mm = meas as Record<string, unknown>;
      // round-7 §22.3: a RUN shape is only VALID over an ADOPTED,
      // constraints-met selection — invented "runs" on unadopted or
      // constraint-failing selections refuse outright.
      if (selRead.receipt.status !== 'ADOPTED') return { ok: false, error: 'S12 measurement: a RUN-shape measurement over a NON-ADOPTED selection is refused — adoption precedes any run' };
      if (!selRead.receipt.recomputed.met) return { ok: false, error: 'S12 measurement: a RUN-shape measurement over a selection whose recomputed constraints are UNMET is refused' };
      // The policy gate binds the canonical project authority. Noncanonical
      // candidate fixtures retain the replay path so permanent mutation
      // controls remain non-vacuous; noncanonical activation is refused at
      // the function entry and can never authorize a real run.
      if (canonical && !S20_3_MEASUREMENT_AUTHORIZATION.authorized) {
        return { ok: false, error: `S12 measurement: MEASUREMENT-NOT-AUTHORIZED: ${S20_3_MEASUREMENT_AUTHORIZATION.ruling}` };
      }
      const mKeys = Object.keys(mm).sort();
      if (JSON.stringify(mKeys) !== JSON.stringify([...MEASUREMENT_RUN_KEYS].sort())) {
        return { ok: false, error: `S12 measurement: RUN shape must carry exactly [${MEASUREMENT_RUN_KEYS.join(', ')}] (got [${mKeys.join(', ')}])` };
      }
      // closed identities + exact closed source lists (+ repo verification
      // at the canonical root).
      for (const idKey of ['provider', 'admission', 'evaluator'] as const) {
        const expected = S12_MEASUREMENT_IDENTITIES[idKey];
        const blk = mm[idKey] as Record<string, unknown> | null;
        if (blk === null || typeof blk !== 'object' || Array.isArray(blk)) return { ok: false, error: `S12 measurement: ${idKey} identity block missing` };
        if (blk.id !== expected.id) return { ok: false, error: `S12 measurement: ${idKey}.id '${String(blk.id).slice(0, 50)}' is not the closed identity '${expected.id}'` };
        if (typeof blk.version !== 'string' || (blk.version as string).length === 0) return { ok: false, error: `S12 measurement: ${idKey}.version missing — replay binds the exact identity version` };
        const shs = blk.sourceHashes;
        if (!Array.isArray(shs)) return { ok: false, error: `S12 measurement: ${idKey}.sourceHashes missing` };
        const paths = shs.map((s: unknown) => (s as { path?: unknown }).path);
        if (JSON.stringify([...paths].sort()) !== JSON.stringify([...expected.sources].sort())) {
          return { ok: false, error: `S12 measurement: ${idKey} sources must be exactly the CLOSED list [${expected.sources.join(', ')}] — nonexistent/invented sources refused` };
        }
        for (const s of shs as Array<Record<string, unknown>>) {
          if (s === null || typeof s !== 'object' || typeof s.path !== 'string' || typeof s.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(String(s.sha256))) {
            return { ok: false, error: `S12 measurement: ${idKey} sourceHashes entry malformed` };
          }
          if (canonical) {
            let bytes: Buffer;
            try { bytes = fs.readFileSync(path.join(REPO, s.path)); } catch { return { ok: false, error: `S12 measurement: ${idKey} source '${s.path}' does not exist in the repository — invented evidence refused` }; }
            if (mode === 'activation') {
              const clean = verifyTrackedAndCleanPath(REPO, s.path, `${idKey} source`);
              if (clean !== null) return { ok: false, error: `S12 measurement: ${clean}` };
              const head = (() => { try { return execFileSync('git', ['-C', REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return null; } })();
              const committed = head === null ? null : gitShow(REPO, `${head}:${s.path}`);
              if (committed === null || sha256(committed) !== s.sha256 || sha256(bytes) !== s.sha256) return { ok: false, error: `S12 measurement: ${idKey} source '${s.path}' hash does not match its clean current-HEAD/on-disk bytes` };
            } else if (sha256(bytes) !== s.sha256) {
              return { ok: false, error: `S12 measurement: ${idKey} source '${s.path}' hash does not match the actual repository bytes — invented evidence refused` };
            }
          }
        }
        // Version resolution occurs only after every closed source path has
        // passed the relevant byte/cleanliness authority.
        if (idKey === 'provider') {
          hooks.onProviderRuntimeReach?.();
          /* eslint-disable @typescript-eslint/no-var-requires */
          const { MATH0_CANDIDATE_PROVIDER_VERSION } = require('./goldHuntCandidateProviders') as { MATH0_CANDIDATE_PROVIDER_VERSION: string };
          /* eslint-enable @typescript-eslint/no-var-requires */
          if (blk.version !== MATH0_CANDIDATE_PROVIDER_VERSION) {
            return { ok: false, error: `S12 measurement: provider.version '${String(blk.version).slice(0, 30)}' is not the EXACT production version '${MATH0_CANDIDATE_PROVIDER_VERSION}' — a self-stated version is never provider identity` };
          }
        }
      }
      if (stableJson(mm.seeds) !== stableJson([...S12_FROZEN_SEEDS])) return { ok: false, error: 'S12 measurement: seeds are not the exact frozen 12-seed set' };
      const poseIds = selRead.rec.poses.map((p) => p.id);
      if (mm.expectedCells !== poseIds.length * S12_FROZEN_SEEDS.length) return { ok: false, error: `S12 measurement: expectedCells ≠ poseCount×12 (${poseIds.length}×12)` };
      // EXACT cell coverage: every poseId × seed exactly once.
      const cells = mm.cells;
      if (!Array.isArray(cells)) return { ok: false, error: 'S12 measurement: cells receipts missing — evidence must be recomputable from per-cell receipts' };
      const seen = new Set<string>();
      for (const cu of cells as unknown[]) {
        if (cu === null || typeof cu !== 'object' || Array.isArray(cu)) return { ok: false, error: 'S12 measurement: cell receipt is not an object (typed, never thrown)' };
        const c = cu as Record<string, unknown>;
        if (typeof c.poseId !== 'string' || !poseIds.includes(c.poseId)) return { ok: false, error: `S12 measurement: cell poseId '${String(c.poseId).slice(0, 30)}' is not a frozen corpus pose` };
        if (!Number.isSafeInteger(c.seed) || !S12_FROZEN_SEEDS.includes(c.seed as number)) return { ok: false, error: 'S12 measurement: cell seed is not in the frozen seed set' };
        const key = `${c.poseId}×${c.seed}`;
        if (seen.has(key)) return { ok: false, error: `S12 measurement: duplicate cell ${key} — every cell exactly once` };
        seen.add(key);
        if (!Number.isSafeInteger(c.raw) || (c.raw as number) < 0) return { ok: false, error: 'S12 measurement: cell raw count malformed' };
        // round-9 §24.1: every cell persists the COMPLETE provider raw
        // return (the transcript) — the origin-replay basis.
        const transcript = c.transcript;
        if (!Array.isArray(transcript)) return { ok: false, error: `S12 measurement: cell ${key} lacks the provider TRANSCRIPT (the complete raw return) — self-recorded bodies are never provider-origin evidence` };
        for (const tu of transcript as unknown[]) {
          if (tu === null || typeof tu !== 'object' || Array.isArray(tu)) return { ok: false, error: `S12 measurement: cell ${key} transcript member malformed (typed, never thrown)` };
        }
        if ((c.raw as number) !== (transcript as unknown[]).length) return { ok: false, error: `S12 measurement: cell ${key} raw count ${String(c.raw)} ≠ transcript length ${(transcript as unknown[]).length}` };
        const ems = c.emissions;
        if (!Array.isArray(ems)) return { ok: false, error: 'S12 measurement: cell emissions missing' };
        // round-10 §25.1 (R10-1): TOTAL TRANSCRIPT CONSUMPTION — the
        // evaluated emission set is DERIVED from the complete transcript:
        // exactly ONE emission per transcript member, SAME ORDER
        // (emissions[i].rawCandidate ≡ transcript[i]). Removal, duplication
        // and reordering all refuse positionally — under-recording was an
        // evidence-suppression channel (a FAILING sighting of a canonical
        // that also appears on another pose could be dropped, flipping the
        // AND-ed qualification).
        if (ems.length !== (transcript as unknown[]).length) {
          return { ok: false, error: `S12 measurement: cell ${key} records ${ems.length} emission(s) for ${(transcript as unknown[]).length} transcript member(s) — EVERY member is consumed exactly once, in transcript order (an emission removed while the transcript stands, or duplicated, refuses)` };
        }
        for (let ei = 0; ei < (ems as unknown[]).length; ei++) {
          const eu = (ems as unknown[])[ei];
          if (eu === null || typeof eu !== 'object' || Array.isArray(eu)) return { ok: false, error: 'S12 measurement: emission receipt malformed (typed, never thrown)' };
          const e = eu as Record<string, unknown>;
          if (typeof e.canonicalId !== 'string' || typeof e.admitted !== 'boolean' || typeof e.admissionReceipt !== 'string'
            || typeof e.independentlySound !== 'boolean' || typeof e.soundnessReceipt !== 'string' || typeof e.g12Label !== 'string') {
            return { ok: false, error: 'S12 measurement: emission receipt lacks {canonicalId, admitted, admissionReceipt, independentlySound, soundnessReceipt, g12Label}' };
          }
          const rc = e.rawCandidate;
          if (rc === null || rc === undefined || typeof rc !== 'object' || Array.isArray(rc)) {
            return { ok: false, error: `S12 measurement: emission '${String(e.canonicalId).slice(0, 30)}' lacks the complete provider-emitted rawCandidate — provenance is never manufactured around a body after the fact` };
          }
          // POSITIONAL binding: emission[i] carries EXACTLY transcript[i].
          const member = (transcript as unknown[])[ei];
          if (stableJson(JSON.parse(JSON.stringify(rc))) !== stableJson(JSON.parse(JSON.stringify(member)))) {
            return { ok: false, error: `S12 measurement: cell ${key} emission[${ei}] rawCandidate is not transcript member [${ei}] — multiplicity and order are exact (reordered/duplicated/substituted emissions refuse)` };
          }
          const rcBodyRaw = (rc as { body?: unknown }).body;
          const rcProj = rcBodyRaw === null || rcBodyRaw === undefined
            ? { ok: false as const, error: 'rawCandidate carries no body — not the strict runtime candidate shape' }
            : projectMath0Body(rcBodyRaw);
          if (rcProj.ok) {
            // PROJECTABLE member → the full round-9 evaluated shape.
            if (!S12_G12_LABELS.includes(e.g12Label)) return { ok: false, error: `S12 measurement: g12Label '${String(e.g12Label).slice(0, 40)}' is not in the closed §1.2 outcome set` };
            const b = e.body as Record<string, unknown> | null | undefined;
            if (b === null || b === undefined || typeof b !== 'object' || Array.isArray(b) || typeof (b as { out?: unknown }).out !== 'string' || typeof (b as { prog?: unknown }).prog !== 'string') {
              return { ok: false, error: `S12 measurement: emission '${String(e.canonicalId).slice(0, 30)}' lacks replayable body evidence ({out, prog} strict JSON) — recorded booleans and receipt strings are never authority` };
            }
            if (stableJson(JSON.parse(JSON.stringify(b))) !== stableJson(rcProj.body)) {
              return { ok: false, error: `S12 measurement: emission '${String(e.canonicalId).slice(0, 30)}' body diverges from the canonical projection of its rawCandidate body` };
            }
          } else {
            // NON-PROJECTABLE member → the EXPLICIT TYPED DISPOSITION shape
            // (round-10 §25.1): it never disappears silently and is never a
            // fake evaluated row.
            if (e.canonicalId !== 'NON-PROJECTABLE-BODY'
              || 'body' in e
              || e.admitted !== false
              || !String(e.admissionReceipt).startsWith('BODY-PROJECTION-REFUSED')
              || e.independentlySound !== false
              || e.g12Label !== 'NOT-EVALUATED') {
              return { ok: false, error: `S12 measurement: cell ${key} transcript member [${ei}] refuses the canonical projection (${String((rcProj as { error?: string }).error).slice(0, 80)}) — it requires the explicit typed disposition {canonicalId:'NON-PROJECTABLE-BODY', no body, admitted:false, admissionReceipt:'BODY-PROJECTION-REFUSED…', independentlySound:false, g12Label:'NOT-EVALUATED'}` };
            }
          }
        }
      }
      // perPose keys ≡ the frozen corpus; tallies recomputed from cells.
      const perPose = mm.perPose as Record<string, unknown> | null;
      if (perPose === null || typeof perPose !== 'object' || Array.isArray(perPose)) return { ok: false, error: 'S12 measurement: perPose missing' };
      if (JSON.stringify(Object.keys(perPose).sort()) !== JSON.stringify([...poseIds].sort())) return { ok: false, error: 'S12 measurement: perPose keys do not equal the frozen corpus pose ids exactly' };
      // §1.2 outcomes: closed labels, per-pose, tallies recomputed from cells.
      const g12 = mm.sectionOneTwoOutcomes as Record<string, unknown> | null;
      if (g12 === null || typeof g12 !== 'object' || Array.isArray(g12)) return { ok: false, error: 'S12 measurement: sectionOneTwoOutcomes missing' };
      if (JSON.stringify(Object.keys(g12).sort()) !== JSON.stringify([...poseIds].sort())) return { ok: false, error: 'S12 measurement: sectionOneTwoOutcomes keys do not equal the frozen corpus pose ids' };
      // round-10 §25.1: tallies count the EVALUATED (body-bearing) emissions
      // only — typed NON-PROJECTABLE dispositions are surfaced rows, never
      // §1.2 outcomes. Both sides of every recompute use this same rule.
      const g12Recomputed: Record<string, Record<string, number>> = {};
      for (const pid of poseIds) g12Recomputed[pid] = {};
      for (const cu of cells as Array<{ poseId: string; emissions: Array<{ g12Label: string; body?: unknown }> }>) {
        for (const e of cu.emissions) {
          if (e.body === undefined) continue;
          g12Recomputed[cu.poseId][e.g12Label] = (g12Recomputed[cu.poseId][e.g12Label] ?? 0) + 1;
        }
      }
      if (stableJson(g12) !== stableJson(g12Recomputed)) return { ok: false, error: 'S12 measurement: sectionOneTwoOutcomes do not recompute from the cell receipts — invented §1.2 tallies refused' };
      // round-8 §23.1: EVERY perPose VALUE is recomputed from the cells
      // (values, not merely keys).
      const perPoseRecomputed: Record<string, { raw: number; emissions: number }> = {};
      for (const pid of poseIds) perPoseRecomputed[pid] = { raw: 0, emissions: 0 };
      for (const cu of cells as Array<{ poseId: string; raw: number; emissions: Array<{ body?: unknown }> }>) {
        perPoseRecomputed[cu.poseId].raw += cu.raw;
        // round-10 §25.1: perPose.emissions counts the EVALUATED
        // (body-bearing) emissions — typed NON-PROJECTABLE dispositions are
        // counted in raw only.
        perPoseRecomputed[cu.poseId].emissions += cu.emissions.filter((e) => e.body !== undefined).length;
      }
      if (stableJson(perPose) !== stableJson(perPoseRecomputed)) {
        return { ok: false, error: 'S12 measurement: perPose VALUES do not recompute from the cell receipts — invented per-pose tallies refused' };
      }
      // round-8 §23.1: DETERMINISTIC REPLAY through the real authorities —
      // the exact canonicalizer, the REAL executor admission route, the
      // independent soundness authority, and the commissioned §1.2
      // evaluator. Recorded verdicts must EQUAL the replay.
      const corpusAbs2 = path.join(fs.realpathSync(root), 'core', selRead.receipt.corpusFile);
      const corpusDoc2 = JSON.parse(fs.readFileSync(corpusAbs2, 'utf8')) as { poses: Array<{ id: string; payload: { premises: string[] } }> };
      const providerIdentity = { id: String((mm.provider as { id: string }).id), version: String((mm.provider as { version: string }).version) };
      // ROUND 3 (Codex delta 3): on the CANONICAL root, RUN-shaped
      // evidence acceptance consults the mechanical ruling binding BEFORE
      // the replay authority is built — a missing/mismatched canonical
      // ruling refuses typed with zero replay/provider reach. Fixture
      // roots (non-canonical) exercise their own refusal paths untouched.
      if (canonical) {
        const rb = verifyS203RulingRecordBinding(root);
        if (!rb.ok) return { ok: false, error: `S12 measurement: RULING-RECORD-BINDING-INCOMPLETE on the canonical RUN acceptance path — ${rb.error}` };
      }
      let replay: Awaited<ReturnType<typeof buildS12ReplayAuthority>>;
      try {
        hooks.onReplayAuthorityReach?.();
        replay = await buildS12ReplayAuthority(new Map([['math0', corpusDoc2.poses]]));
      } catch (e) {
        return { ok: false, error: `S12 measurement: the replay authority could not be constructed (${safeText(e)}) — evidence without a replay authority is never authority` };
      }
      // ── round-9 §24.1: PROVIDER-ORIGIN REPLAY ─────────────────────────────
      // Reconstruct the EXACT closed production provider and RERUN it for
      // every frozen pose×seed cell over the projected pose; the rerun's
      // COMPLETE raw batch must equal the recorded transcript (exact count,
      // exact sequence, exact strict objects) BEFORE any canonicalization
      // or evaluation. A mismatch reruns once more: differing reruns type
      // PROVIDER-REPLAY-NONDETERMINISTIC (acceptance would then require a
      // separately committed independent execution-validation artifact —
      // none exists); stable reruns type the fabrication refusal.
      {
        hooks.onProviderRuntimeReach?.();
        /* eslint-disable @typescript-eslint/no-var-requires */
        const { makeMath0CandidateProvider, unpackBatch } = require('./goldHuntCandidateProviders') as {
          makeMath0CandidateProvider: (id: string) => { attempt: (pose: unknown, seed: number) => Promise<unknown> };
          unpackBatch: (body: unknown) => Array<Record<string, unknown>>;
        };
        /* eslint-enable @typescript-eslint/no-var-requires */
        const originProvider = makeMath0CandidateProvider('math0');
        const poseById = new Map(corpusDoc2.poses.map((pp) => [pp.id, pp]));
        const rerunCell = async (poseId: string, seed: number): Promise<string[]> => {
          const pz = poseById.get(poseId)!;
          const domainField = (pz as { domain?: unknown }).domain;
          const projected = { id: pz.id, payload: pz.payload, ...(typeof domainField === 'string' ? { domain: domainField } : {}) };
          const out = await originProvider.attempt(projected, seed) as { candidate?: unknown };
          return unpackBatch(out.candidate).map((r) => stableJson(JSON.parse(JSON.stringify(r))));
        };
        for (const cu of cells as Array<{ poseId: string; seed: number; transcript: unknown[] }>) {
          const recorded = (cu.transcript as unknown[]).map((t) => stableJson(JSON.parse(JSON.stringify(t))));
          let rerun1: string[];
          try { rerun1 = await rerunCell(cu.poseId, cu.seed); } catch (e) {
            return { ok: false, error: `S12 measurement: provider-origin rerun FAULTED for cell ${cu.poseId}×${cu.seed} (${safeText(e)}) — origin cannot be established` };
          }
          if (JSON.stringify(rerun1) !== JSON.stringify(recorded)) {
            let rerun2: string[];
            try { rerun2 = await rerunCell(cu.poseId, cu.seed); } catch (e) {
              return { ok: false, error: `S12 measurement: provider-origin re-rerun FAULTED for cell ${cu.poseId}×${cu.seed} (${safeText(e)})` };
            }
            if (JSON.stringify(rerun1) !== JSON.stringify(rerun2)) {
              return { ok: false, error: `S12 measurement: PROVIDER-REPLAY-NONDETERMINISTIC at cell ${cu.poseId}×${cu.seed} — deterministic provider replay cannot be guaranteed; acceptance requires a separately committed, hash-bound independent execution-validation artifact (none exists); self-recorded bodies are never provider-origin evidence` };
            }
            return { ok: false, error: `S12 measurement: cell ${cu.poseId}×${cu.seed} transcript does NOT match the deterministic provider rerun (${recorded.length} recorded vs ${rerun1.length} rerun member(s)) — evidence not emitted by the production provider refuses, even when every evaluator passes it` };
          }
        }
      }
      // round-10 §26.1 (R10-F1): the replay runs PER CELL — the executor
      // admission executes with the ACTUAL {conditionId, poseId, seed} for
      // EVERY cell and every receipt renders through the current cell; the
      // ONLY cross-cell caching lives inside the authority's explicitly
      // declared seed-free cores (entailment/coherence/§1.2 — signatures
      // without seed; K-K1 tests the invariance behaviorally). No reader-
      // level verdict/receipt memo exists.
      for (const cu of cells as Array<{ poseId: string; seed: number; emissions: Array<Record<string, unknown>> }>) {
        for (const e of cu.emissions) {
          if (e.body === undefined) continue;   // typed NON-PROJECTABLE dispositions carry no evaluated verdicts
          const body = e.body as { out: string; prog: string };
          const cell = { conditionId: S12_MEASURED_CONDITION, poseId: cu.poseId, seed: cu.seed };
          let cid: string;
          try { cid = replay.canonicalize(body); } catch (er) {
            return { ok: false, error: `S12 measurement: replay canonicalization FAULTED for emission '${String(e.canonicalId).slice(0, 30)}' (${safeText(er)}) — refused` };
          }
          if (cid !== e.canonicalId) {
            return { ok: false, error: `S12 measurement: recorded canonicalId '${String(e.canonicalId).slice(0, 40)}' ≠ replayed canonical identity — invented canonical ids refused` };
          }
          const adm = await replay.admitRaw({ rawCandidate: e.rawCandidate, cell, provider: providerIdentity });
          if (adm.admitted !== e.admitted) {
            return { ok: false, error: `S12 measurement: recorded admitted=${String(e.admitted)} contradicts the replayed RAW executor admission (${adm.receipt.slice(0, 90)}) — recorded booleans are never authority` };
          }
          const snd = await replay.independentSoundness({ body, cell });
          if (snd.sound !== e.independentlySound) {
            return { ok: false, error: `S12 measurement: recorded independentlySound=${String(e.independentlySound)} contradicts the replayed independent soundness (${snd.receipt.slice(0, 90)})` };
          }
          const g = await replay.generalizable({ canonicalId: cid, body, cell });
          if (g.label !== e.g12Label) {
            return { ok: false, error: `S12 measurement: recorded g12Label '${String(e.g12Label)}' contradicts the replayed commissioned §1.2 evaluator ('${g.label}')` };
          }
        }
      }
      if (seen.size !== poseIds.length * S12_FROZEN_SEEDS.length) {
        return { ok: false, error: `S12 measurement: cell coverage incomplete — ${seen.size}/${poseIds.length * S12_FROZEN_SEEDS.length} cells (every poseId × seed exactly once; no missing/extra cells)` };
      }

      // unique canonical rows DERIVED from cells — recorded rows must equal
      // the derivation exactly (invented rows are impossible).
      const derivedRows = deriveUniqueCanonicalsFromCells(cells as S12Cell[], selRead.rec);
      const recordedRows = mm.uniqueCanonicals;
      if (!Array.isArray(recordedRows)) return { ok: false, error: 'S12 measurement: uniqueCanonicals missing' };
      const norm = (rows: unknown): string => stableJson(JSON.parse(JSON.stringify((rows as S12UniqueCanonicalRow[]).map((r) => ({ ...r, poses: [...r.poses].sort(), families: [...r.families].sort(), donors: [...r.donors].sort() })).sort((a, b) => (a.canonicalId < b.canonicalId ? -1 : 1)))));
      if (norm(recordedRows) !== norm(derivedRows)) {
        return { ok: false, error: `S12 measurement: uniqueCanonicals do not equal the reader's derivation from the cell receipts (recorded ${(recordedRows as unknown[]).length} row(s); derived ${derivedRows.length}) — canonical rows are DERIVED, never trusted` };
      }
      derived = deriveMeasurementDisposition(derivedRows);
      providerOriginVerified = true;   // every cell's transcript matched the deterministic rerun
    } else {
      return { ok: false, error: 'S12 measurement: measurement must be null (NOT-RUN) or the closed RUN object' };
    }
    if (typeof j.disposition === 'string') {
      const proseHead = j.disposition.split(' (')[0].split(':')[0].trim();
      if (!derived.disposition.startsWith(proseHead)) {
        return { ok: false, error: `S12 measurement: prose disposition '${String(j.disposition).slice(0, 60)}' contradicts the reader-derived '${derived.disposition.slice(0, 60)}' — dispositions are derived, never trusted from prose` };
      }
    }
    return {
      ok: true,
      receipt: deepFreeze({
        fileSha256: sha256(raw),
        status: j.status as 'PROPOSED_NOT_ADOPTED' | 'ADOPTED',
        selectionSha256: selBytesSha,
        corpusSha256: co.sha256 as string,
        derivedDisposition: derived.disposition,
        reasons: [...derived.reasons],
        providerOriginVerified,
      }),
    };
  } catch (e) {
    return { ok: false, error: `S12 measurement: reader fault (${safeText(e)}) — typed, never an escaped exception` };
  }
}
