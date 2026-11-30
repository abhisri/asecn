// run/goldHuntMath0EvaluatorCommissioning.ts — MATH0 CRITERION EVALUATION
// SURFACES, FAIL-CLOSED AFTER INDEPENDENT REVIEW.
//
// STATUS: ACTIVATION STEP-6 BINDINGS BUILT, LIVE AUTHORITY STILL REQUIRED.
// The approved evaluator and canonicalizer bindings are exposed through
// runtime-immutable production registry facades. They cannot execute a Run-1
// bundle until the strict committed LIVE manifests and activation receipts
// bind; provider measurement remains separately unauthorized.
//
// BOUNDARY (design §15): everything below is EVALUATION INSTRUMENTATION
// over frozen semantics. The four criteria and thresholds are the
// preregistration's §1 VERBATIM (quoted at each evaluator); the crossN set
// {2,3,5,10} and full-coverage claim gate are the Batch-1 driver's own; the
// prog parser consumes the committed print grammar. Exhaustive novelty
// coverage, normal-admission/subsequent-benchmark composition, and the real
// candidate-and-seed-bound frozen-family cost runners remain uncommissioned
// and therefore return typed EVALUATION-INCOMPLETE.
// Nothing here feeds search, changes a criterion/threshold, alters the
// Option-B eligibility population, or touches the archived generators.

import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import {
  DedupedCandidate, CriterionOutcome, EvaluatorAdapters, canonicalJson,
} from './goldHuntCandidateAuthority';
import { CorpusProvider, HuntPose, safeErrorText } from './goldHuntGateManifests';
import { CANDIDATE_MATH0_CANONICALIZER } from './goldHuntMath0Evaluation';
import { CANDIDATE_OPTION_B_REGISTRY } from './goldHuntObservationRunners';
import { parseEquation, printEquation, printExpr, MathEquation, MathExpr } from '../domains/math0/ast';
import { ProgEq, ProgExpr, interpretEq, interpretExpr } from '../domains/math0/primitives';
import { birthRegimeOf, soundnessGate } from '../domains/math0/forwardDriver';
import { Math0Verifier } from '../domains/math0/verifier';
import { DefExpr } from '../domains/math0/definitionSynthesis';
import { MATH_FOUNDATION_RUNGS, foundationProblem } from './mathFoundationDemo';
import { Math0Discovery, MathProblem, MathTechnique, SolveOutcome, progEqToString, describeAdmissionRefusal } from '../domains/math0/discovery';
import { blockingNoveltyWarnings } from './goldHuntNoveltyWarningAuthority';

const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');
const REPO = path.join(__dirname, '..', '..');

// ── equation normalization (the FROZEN §1.1 equivalences, nothing more) ───────
// (a) variable renaming → canonical placeholder order; (b) commutation/
// association for `add` ONLY (the licensed core operation; `sub` order is
// PRESERVED); (c) equation side order (equality symmetry). Constants stay
// literal. Deterministic fixpoint over the tiny core grammar.

const blindPrint = (e: MathExpr): string => {
  switch (e.kind) {
    case 'var': return '?';
    case 'const': return `#${e.value}`;
    case 'add': case 'sub': case 'mul': case 'pow':
      return `(${blindPrint(e.left)} ${e.kind} ${blindPrint(e.right)})`;
  }
};

const flattenAdd = (e: MathExpr): MathExpr[] =>
  e.kind === 'add' ? [...flattenAdd(e.left), ...flattenAdd(e.right)] : [e];

function sortExpr(e: MathExpr): MathExpr {
  switch (e.kind) {
    case 'var': case 'const': return e;
    case 'add': {
      const ops = flattenAdd(e).map(sortExpr);
      ops.sort((a, b) => {
        const ba = blindPrint(a); const bb = blindPrint(b);
        if (ba !== bb) return ba < bb ? -1 : 1;
        const pa = printExpr(a); const pb = printExpr(b);
        return pa < pb ? -1 : pa > pb ? 1 : 0;
      });
      return ops.reduce((l, r) => ({ kind: 'add', left: l, right: r }));
    }
    case 'sub': case 'mul': case 'pow':
      return { kind: e.kind, left: sortExpr(e.left), right: sortExpr(e.right) } as MathExpr;
  }
}

function renameVars(eq: MathEquation): MathEquation {
  const map = new Map<string, string>();
  const walk = (e: MathExpr): MathExpr => {
    switch (e.kind) {
      case 'var': {
        if (!map.has(e.name)) map.set(e.name, `v${map.size}`);
        return { kind: 'var', name: map.get(e.name)! };
      }
      case 'const': return e;
      case 'add': case 'sub': case 'mul': case 'pow': {
        const left = walk(e.left);
        return { kind: e.kind, left, right: walk(e.right) } as MathExpr;
      }
    }
  };
  const left = walk(eq.left);
  return { kind: 'eq', left, right: walk(eq.right) };
}

/** Canonical prints for a premise SET under a SHARED renaming: per-equation
 *  canonicalization (add sort + side orientation) happens variable-name-
 *  blind, the set is ordered, and variables are then renamed ACROSS the
 *  whole set in first-occurrence order — so cross-premise variable
 *  CONNECTIVITY is preserved ({x=y, y=z} ≠ {x=y, z=w}). Deterministic
 *  fixpoint. Throws on a non-parsing premise — callers guard. */

/** OI167-CG-1: the commissioning lane's promoted-vocabulary construction,
 * exported so a control can pin the exact bodies this site registers.
 * Lazy-requires match this file's load-order discipline. */
export function buildEqlevelPromotedMath0Vocab(
  prov: import('../core/governance/earnedVocabulary').VocabProvenance,
): import('../core/governance/earnedVocabulary').EarnedVocabularyRegistry<import('../domains/math0/definitionSynthesis').DefExpr> {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { EarnedVocabularyRegistry } = require('../core/governance/earnedVocabulary') as typeof import('../core/governance/earnedVocabulary');
  const { registerPromotedMath0Definitions } = require('../domains/math0/promotedDefinitionBodies') as typeof import('../domains/math0/promotedDefinitionBodies');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const vocab = new EarnedVocabularyRegistry<import('../domains/math0/definitionSynthesis').DefExpr>();
  registerPromotedMath0Definitions(vocab, prov);
  return vocab;
}

export function normalizePremiseSet(premises: ReadonlyArray<string>): string[] {
  let eqs: MathEquation[] = premises.map((p) => parseEquation(p));
  let prev = '';
  for (let iter = 0; iter < 4; iter++) {
    eqs = eqs.map((eq) => {
      let left = sortExpr(eq.left);
      let right = sortExpr(eq.right);
      const bl = blindPrint(left); const br = blindPrint(right);
      if (br < bl || (br === bl && printExpr(right) < printExpr(left))) { const t = left; left = right; right = t; }
      return { kind: 'eq' as const, left, right };
    });
    eqs.sort((a, b) => {
      const ba = `${blindPrint(a.left)}=${blindPrint(a.right)}`;
      const bb = `${blindPrint(b.left)}=${blindPrint(b.right)}`;
      if (ba !== bb) return ba < bb ? -1 : 1;
      const pa = printEquation(a); const pb = printEquation(b);
      return pa < pb ? -1 : pa > pb ? 1 : 0;
    });
    // SHARED rename across the ordered set
    const map = new Map<string, string>();
    const walk = (e: MathExpr): MathExpr => {
      switch (e.kind) {
        case 'var': {
          if (!map.has(e.name)) map.set(e.name, `v${map.size}`);
          return { kind: 'var', name: map.get(e.name)! };
        }
        case 'const': return e;
        case 'add': case 'sub': case 'mul': case 'pow': {
          const left = walk(e.left);
          return { kind: e.kind, left, right: walk(e.right) } as MathExpr;
        }
      }
    };
    eqs = eqs.map((eq) => ({ kind: 'eq' as const, left: walk(eq.left), right: walk(eq.right) }));
    const p = eqs.map(printEquation).join(' | ');
    if (p === prev) break;
    prev = p;
  }
  return eqs.map(printEquation);
}

/** Canonical print under the frozen §1.1 equivalences. Throws on a
 *  non-parsing input — callers guard (typed incomplete, never a crash). */
export function normalizeEquationString(src: string): string {
  let eq = parseEquation(src);
  let prev = '';
  for (let i = 0; i < 4; i++) {
    let left = sortExpr(eq.left);
    let right = sortExpr(eq.right);
    const bl = blindPrint(left); const br = blindPrint(right);
    if (br < bl || (br === bl && printExpr(right) < printExpr(left))) { const t = left; left = right; right = t; }
    eq = renameVars({ kind: 'eq', left, right });
    const p = printEquation(eq);
    if (p === prev) break;
    prev = p;
  }
  return prev;
}

// ── strict parser for the committed prog print grammar ───────────────────────
// Grammar (progEqToString/progExprToString, primitives.ts — consumed, never
// extended): MAKE_EQ(E, E); E := LEFT(inN) | RIGHT(inN) | ARG0(E) | ARG1(E)
// | MAKE_ADD(E, E) | MAKE_SUB(E, E) | ITERATE(ADD|SUB, E, E).

export type ParseProgOutcome = { ok: true; prog: ProgEq } | { ok: false; error: string };

export function parseProgEq(src: string): ParseProgOutcome {
  let pos = 0;
  const s = src.trim();
  const fail = (why: string): { ok: false; error: string } => ({ ok: false, error: `prog parse: ${why} at ${pos} in '${s.slice(Math.max(0, pos - 10), pos + 14)}'` });
  const ws = (): void => { while (pos < s.length && /\s/.test(s[pos])) pos++; };
  const lit = (t: string): boolean => { ws(); if (s.startsWith(t, pos)) { pos += t.length; return true; } return false; };
  const parseExpr = (): ProgExpr | { error: string } => {
    ws();
    for (const [kw, op] of [['LEFT', 'inLeft'], ['RIGHT', 'inRight']] as const) {
      if (s.startsWith(`${kw}(in`, pos)) {
        pos += kw.length + 3;
        const m = /^(\d+)\)/.exec(s.slice(pos));
        if (!m) return { error: `malformed ${kw}(in…)` };
        pos += m[0].length;
        return { op, i: Number(m[1]) };
      }
    }
    for (const [kw, op] of [['ARG0', 'arg0'], ['ARG1', 'arg1']] as const) {
      if (s.startsWith(`${kw}(`, pos)) {
        pos += kw.length + 1;
        const inner = parseExpr();
        if ('error' in inner) return inner;
        if (!lit(')')) return { error: `${kw} missing ')'` };
        return { op, of: inner };
      }
    }
    for (const [kw, op] of [['MAKE_ADD', 'makeAdd'], ['MAKE_SUB', 'makeSub']] as const) {
      if (s.startsWith(`${kw}(`, pos)) {
        pos += kw.length + 1;
        const l = parseExpr();
        if ('error' in l) return l;
        if (!lit(',')) return { error: `${kw} missing ','` };
        const r = parseExpr();
        if ('error' in r) return r;
        if (!lit(')')) return { error: `${kw} missing ')'` };
        return { op, l, r };
      }
    }
    if (s.startsWith('ITERATE(', pos)) {
      pos += 'ITERATE('.length;
      ws();
      const comb = s.startsWith('ADD', pos) ? 'add' : s.startsWith('SUB', pos) ? 'sub' : null;
      if (comb === null) return { error: 'ITERATE combiner must be ADD|SUB' };
      pos += 3;
      if (!lit(',')) return { error: 'ITERATE missing first ,' };
      const base = parseExpr();
      if ('error' in base) return base;
      if (!lit(',')) return { error: 'ITERATE missing second ,' };
      const count = parseExpr();
      if ('error' in count) return count;
      if (!lit(')')) return { error: "ITERATE missing ')'" };
      return { op: 'iterate', combiner: comb, base, count };
    }
    return { error: 'unknown token (closed grammar — never extended)' };
  };
  if (!lit('MAKE_EQ(')) return fail("expected 'MAKE_EQ('");
  const l = parseExpr();
  if ('error' in l) { return fail(l.error); }
  if (!lit(',')) return fail("expected ','");
  const r = parseExpr();
  if ('error' in r) { return fail(r.error); }
  if (!lit(')')) return fail("expected ')'");
  ws();
  if (pos !== s.length) return fail('trailing content');
  return { ok: true, prog: { op: 'makeEq', l, r } };
}

// ── mechanical prog → DefExpr conversion (representation plumbing) ────────────
// Selector leaves (maximal in/arg chains) become formal parameter slots in
// first-occurrence order; makeAdd→dadd, makeSub→dsub, iterate→diterate.

const isLeaf = (e: ProgExpr): boolean =>
  e.op === 'inLeft' || e.op === 'inRight' || e.op === 'arg0' || e.op === 'arg1';
const leafKey = (e: ProgExpr): string => {
  switch (e.op) {
    case 'inLeft': return `L${e.i}`;
    case 'inRight': return `R${e.i}`;
    case 'arg0': return `A0(${leafKey(e.of)})`;
    case 'arg1': return `A1(${leafKey(e.of)})`;
    default: return '(non-leaf)';
  }
};

export type ProgToDefOutcome =
  | { ok: true; body: DefExpr; arity: number; leaves: ProgExpr[] }
  | { ok: false; error: string };

export function progToDefExpr(rhs: ProgExpr): ProgToDefOutcome {
  const leaves: ProgExpr[] = [];
  const index = new Map<string, number>();
  const walk = (e: ProgExpr): DefExpr | { error: string } => {
    if (isLeaf(e)) {
      const k = leafKey(e);
      if (!index.has(k)) { index.set(k, leaves.length); leaves.push(e); }
      return { op: 'param', i: index.get(k)! };
    }
    switch (e.op) {
      case 'makeAdd': case 'makeSub': {
        const l = walk(e.l);
        if ('error' in l) return l;
        const r = walk(e.r);
        if ('error' in r) return r;
        return { op: e.op === 'makeAdd' ? 'dadd' : 'dsub', l, r };
      }
      case 'iterate': {
        const base = walk(e.base);
        if ('error' in base) return base;
        const count = walk(e.count);
        if ('error' in count) return count;
        return { op: 'diterate', combiner: e.combiner, base, count };
      }
      default: return { error: `unconvertible prog node '${(e as { op: string }).op}'` };
    }
  };
  const body = walk(rhs);
  if ('error' in body) return { ok: false, error: body.error };
  return { ok: true, body, arity: leaves.length, leaves };
}

// ── the comparable-form inventory (design §8 — §5.1 mechanical first pass) ────

export interface ComparableForm { normalized: string; literal: string; sourcePath: string; sourceSha256: string }
export interface ComparableFormsInventory {
  forms: ComparableForm[];
  warnings: string[];
  sourceCount: number;
  /** False until every preregistered curriculum rung, law record and licensed
   * definition is enumerated by a typed source rather than source-text mining. */
  complete: boolean;
  missingCoverage: string[];
}

/** Mines KNOWN core-grammar equation forms MECHANICALLY from exactly the
 *  sources the committed novelty-inventory freeze pins (each sha256-VERIFIED
 *  against the freeze first — drift is a typed warning, never silent). */
export function buildComparableFormsInventory(opts?: {
  freezePath?: string;
  repoRoot?: string;
  /** Test-only/source-reader seam shared with the typed coverage builder so
   *  completeness controls exercise the exact inventory consumed by the
   *  evaluator rather than a parallel intermediate matcher. */
  overrideSourceText?: (rel: string) => string | null;
}): ComparableFormsInventory {
  const repoRoot = opts?.repoRoot ?? REPO;
  const freezePath = opts?.freezePath ?? path.join(repoRoot, 'artifacts', 'gold_standard_novelty_inventory_freeze.json');
  const warnings: string[] = [];
  const forms: ComparableForm[] = [];
  const seen = new Set<string>();
  let sourceCount = 0;
  let freeze: { body?: { entries?: Array<{ id: string; provenance: { sourceFiles: Array<{ path: string; sha256: string | null }> } }> } };
  try { freeze = JSON.parse(fs.readFileSync(freezePath, 'utf8')); } catch (e) {
    return {
      forms,
      warnings: [`novelty freeze unreadable (${safeErrorText(e)}) — no forms mined`],
      sourceCount: 0,
      complete: false,
      missingCoverage: ['novelty freeze unreadable'],
    };
  }
  const files = new Map<string, string | null>();
  for (const entry of freeze.body?.entries ?? []) {
    for (const sf of entry.provenance.sourceFiles) files.set(sf.path, sf.sha256);
  }
  for (const [rel, frozenSha] of [...files.entries()].sort()) {
    sourceCount++;
    let text: string;
    const overridden = opts?.overrideSourceText?.(rel);
    if (overridden !== null && overridden !== undefined) text = overridden;
    else {
      try { text = fs.readFileSync(path.join(repoRoot, rel), 'utf8'); } catch { warnings.push(`${rel}: unreadable — skipped`); continue; }
    }
    const actual = sha256(text);
    // NOTE: sha256File hashes bytes; utf8 text hash matches for these sources.
    if (frozenSha !== null && actual !== frozenSha) warnings.push(`${rel}: sha256 drift vs the novelty freeze (frozen ${String(frozenSha).slice(0, 12)}… ≠ on-disk ${actual.slice(0, 12)}…) — forms mined from the ON-DISK file, flagged UNVERIFIED`);
    for (const m of text.matchAll(/'([^'\n]{3,80})'|"([^"\n]{3,80})"/g)) {
      const literal = (m[1] ?? m[2]).trim();
      if (!literal.includes('=') || /[(){}[\];:`$]|=>|==|!=|<=|>=/.test(literal.replace(/\(|\)/g, (c) => c))) {
        // cheap pre-filter only — the parser is the authority below
      }
      if (!literal.includes('=')) continue;
      let normalized: string;
      try { normalized = normalizeEquationString(literal); } catch { continue; }
      const key = normalized;
      if (seen.has(key)) continue;
      seen.add(key);
      forms.push({ normalized, literal, sourcePath: rel, sourceSha256: actual });
    }
  }
  forms.sort((a, b) => (a.normalized < b.normalized ? -1 : 1));
  const normalized = new Set(forms.map((f) => f.normalized));
  const missingCoverage = MATH_FOUNDATION_RUNGS
    .map((r) => ({ id: r.id, normalized: normalizeEquationString(r.goal) }))
    .filter((r) => !normalized.has(r.normalized))
    .map((r) => `math-foundation:${r.id}`);
  // The source-text miner is only a useful negative-match cache. It cannot
  // establish the preregistered exhaustive universe of Chunks A-H, all law
  // records and all licensed definitions. Keep the criterion fail-closed
  // until a typed coverage manifest is commissioned.
  missingCoverage.push('typed coverage manifest for math0 Tiers 0-6, Chunks A-H, law records and licensed definitions');
  return { forms, warnings, sourceCount, complete: false, missingCoverage };
}

// ── B. generalizable machinery (the Batch-1 crossN, executor-side) ───────────

/** The Batch-1 held-out set — the driver's own default, quoted (frozen). */
export const CROSS_N_SET: ReadonlyArray<number> = [2, 3, 5, 10];

const replaceConst = (e: MathExpr, from: number, to: number): MathExpr => {
  switch (e.kind) {
    case 'var': return e;
    case 'const': return e.value === from ? { kind: 'const', value: to } : e;
    case 'add': case 'sub': case 'mul': case 'pow':
      return { kind: e.kind, left: replaceConst(e.left, from, to), right: replaceConst(e.right, from, to) } as MathExpr;
  }
};
const collectConsts = (e: MathExpr, acc: Set<number>): void => {
  if (e.kind === 'const') { acc.add(e.value); return; }
  if (e.kind === 'var') return;
  collectConsts(e.left, acc); collectConsts(e.right, acc);
};

export interface CrossNResult { tried: number; covered: number; failures: Array<{ baseConst: number | null; n: number; why: string }> }

/** EXACT Batch-1 semantics, re-run independently: perturb each distinct
 *  premise constant to each n ∈ {2,3,5,10} consistently, re-interpret the
 *  SAME program, judge each instance behind the SAME soundnessGate with a
 *  fresh Math0Verifier. Provider claims are never read. */
export async function rebindCrossN(prog: ProgEq, premises: MathEquation[], verifier: Math0Verifier): Promise<CrossNResult> {
  const regime = birthRegimeOf(prog);
  const sound = async (prem: MathEquation[], eq: MathEquation): Promise<boolean> => {
    const gate = soundnessGate(eq, regime);
    if (!gate.ok) return false;
    const out = await verifier.verify(prem.map(printEquation), printEquation(eq));
    return out.ok && out.decider === 'z3';
  };
  const consts = new Set<number>();
  for (const p of premises) { collectConsts(p.left, consts); collectConsts(p.right, consts); }
  const failures: CrossNResult['failures'] = [];
  let tried = 0; let covered = 0;
  if (consts.size === 0) {
    failures.push({ baseConst: null, n: CROSS_N_SET[0], why: 'NO-HELD-OUT-VARIATION: constant-free premises provide no cross-n rebinding axis' });
    return { tried: 0, covered: 0, failures };
  }
  for (const baseConst of [...consts].sort((a, b) => a - b)) {
    for (const n of CROSS_N_SET) {
      tried++;
      const premN = premises.map((p) => ({ kind: 'eq' as const, left: replaceConst(p.left, baseConst, n), right: replaceConst(p.right, baseConst, n) }));
      const eqN = interpretEq(prog, premN);
      if (eqN === undefined) { failures.push({ baseConst, n, why: 'program does not interpret on the perturbed premises' }); continue; }
      if (await sound(premN, eqN)) covered++;
      else failures.push({ baseConst, n, why: `unsound at (${baseConst}→${n})` });
    }
  }
  return { tried, covered, failures };
}

// ── C. isolated admission/consumption harness (the five gates, unchanged) ────

export interface AdmissionConsumptionResult {
  ok: boolean;
  admitted?: boolean;
  consumed?: boolean;
  solved?: boolean;
  counterfactualBlocked?: boolean;
  edge?: { opName: string; benchmarkRef: string; instantiatedAt: string };
  incomplete?: string;
  note?: string;
}

/** Retired birth-pose replay harness. It remains exported only so permanent
 * controls prove the former positive path stays closed. A replacement must
 * bind the normal admission authority and a separate frozen benchmark. */
export async function runIsolatedAdmissionConsumption(
  candidate: DedupedCandidate,
  opts?: { resolvePosePremises?: (poseId: string) => string[] | null; revokeAfterAdmission?: boolean },
): Promise<AdmissionConsumptionResult> {
  void candidate; void opts;
  return {
    ok: false,
    incomplete: 'COMPOSITION-SUBSEQUENT-BENCHMARK-RUNNER-MISSING: birth-pose replay is not a subsequent benchmark derivation, and direct registry insertion is not the normal five-gate admission path',
  };
}

// ── C-v2. NORMAL-ADMISSION / SEPARATE-FROZEN-BENCHMARK composition authority ──
// (missing-authorities design §4). The preregistration's own clause — "after
// promotion to the technique library … under the normal five gates, it is
// CONSUMED by at least one subsequent derivation that solves a benchmark
// problem" — is realized on the technique-library governance path: admission
// DELEGATES to Math0Discovery's own promote() gates via the additive
// admitExternalTechnique entry (generalization test + EUCE quality gate,
// unchanged; refusal is a real outcome), and consumption is a benchmark
// solve whose ROUTE names the admitted technique (reusedId). The five-gate
// EARNED-VOCABULARY path cannot admit a core-grammar candidate end-to-end —
// MATH0_BINARY_NODE_BUILDERS carries only mul/pow, so gate 2.3's consuming-
// domain eliminability spot-check is unreachable for a candidate opName.
// That exact missing interface is recorded here and NOT worked around.

/** The lane's single declared seed for evaluation instances ("GOLD"). */
export const GOLD_HUNT_DECLARED_SEED = 0x474f4c44;

/** The frozen math-poc benchmark family, bound to THE FROZEN BLOB ITSELF:
 *  the committed benchmark freeze pins (sourceFile, sha256); that sha256 must
 *  resolve to a real committed blob of the path (`git show`, the corpus
 *  miner's C3 provenance pattern), and the problem list is extracted
 *  MECHANICALLY from that blob's `P(name, rung, [premises], goal)` rows —
 *  the family AS FROZEN, immune to post-freeze source evolution (the runner
 *  file was reworked on 2026-07-10; the freeze's own problemCount=2 counts
 *  its regex's two `premises:` literals in the P-helper, a recorded quirk).
 *  A cross-check against the CURRENT typed MATH_FOUNDATION_RUNGS is recorded
 *  in the provenance (agreement expected; divergence is a warning — the
 *  frozen list is what runs). */
export function buildMathPocProblems(opts?: { freezePath?: string; repoRoot?: string }):
  | {
      ok: true;
      problems: Array<{ problemId: string; problem: MathProblem }>;
      provenance: {
        familyId: string; sourceFile: string; sha256: string; frozenCommit: string;
        extraction: string; rowCount: number; typedRegistryAgreement: boolean; notes: string[];
        /** Codex F3: the freeze's declared problemCount and the blob's
         *  extracted executable rows DISAGREE — a typed PRE-RUN DECISION
         *  (freeze regeneration before attestation if governance permits, or
         *  a director ruling naming the authoritative interpretation). The
         *  runner never silently prefers either; until resolved the family
         *  is a PARTIAL CANDIDATE INSTRUMENT only. */
        countDisagreement: { declaredCount: number | null; extractedCount: number; decision: string } | null;
      };
    }
  | { ok: false; missing: string } {
  const repoRoot = opts?.repoRoot ?? REPO;
  const freezePath = opts?.freezePath ?? path.join(repoRoot, 'artifacts', 'gold_standard_benchmark_freeze.json');
  let fam: { familyId: string; sourceFile: string; sha256: string; problemCount?: number | null } | undefined;
  try {
    const j = JSON.parse(fs.readFileSync(freezePath, 'utf8')) as { body?: { families?: Array<{ familyId: string; sourceFile: string; sha256: string; problemCount?: number | null }> } };
    fam = (j.body?.families ?? []).find((f) => f.familyId === 'math-poc');
  } catch (e) { return { ok: false, missing: `benchmark freeze unreadable (${safeErrorText(e)})` }; }
  if (!fam) return { ok: false, missing: 'benchmark freeze names no math-poc family' };

  // Resolve the FROZEN BLOB (read-only git; the miner's provenance pattern).
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { execFileSync } = require('child_process') as typeof import('child_process');
  let blobText: string | null = null;
  let frozenCommit = '';
  try {
    const commits = execFileSync('git', ['log', '--format=%H', '--', fam.sourceFile], { cwd: repoRoot, encoding: 'utf8' })
      .trim().split('\n').filter(Boolean);
    for (const c of commits) {
      let t: string;
      try { t = execFileSync('git', ['show', `${c}:${fam.sourceFile}`], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }); } catch { continue; }
      if (sha256(t) === fam.sha256) { blobText = t; frozenCommit = c; break; }
    }
  } catch (e) { return { ok: false, missing: `git blob resolution failed for '${fam.sourceFile}' (${safeErrorText(e)})` }; }
  if (blobText === null) return { ok: false, missing: `the freeze's sha256 ${fam.sha256.slice(0, 12)}… does not correspond to ANY committed blob of '${fam.sourceFile}' — the frozen family content is unrecoverable` };

  // Mechanical extraction of the frozen problem rows.
  const rows: Array<{ problemId: string; problem: MathProblem }> = [];
  const notes: string[] = [];
  try {
    for (const m of blobText.matchAll(/P\('([^']*)',\s*'([^']*)',\s*\[([^\]]*)\],\s*'([^']*)'\)/g)) {
      const [, name, rung, premisesRaw, goal] = m;
      const premises = premisesRaw.split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.replace(/^'|'$/g, ''));
      rows.push({
        problemId: name,
        problem: { name, rung, premises: premises.map((p) => parseEquation(p)), goal: parseEquation(goal) },
      });
    }
  } catch (e) { return { ok: false, missing: `frozen problem extraction failed (${safeErrorText(e)})` }; }
  if (rows.length === 0) return { ok: false, missing: `the frozen blob of '${fam.sourceFile}' carries no extractable P(...) problem rows` };

  // Cross-check: the current typed foundation registry should carry the SAME
  // problem semantics (the 2026-07-10 rework extracted these rows verbatim).
  let typedRegistryAgreement = false;
  try {
    const key = (premises: MathEquation[], goal: MathEquation): string =>
      `${premises.map(printEquation).sort().join(' | ')} ⊢ ${printEquation(goal)}`;
    const frozenKeys = new Set(rows.map((r) => key(r.problem.premises, r.problem.goal)));
    const currentKeys = new Set(MATH_FOUNDATION_RUNGS.map((r) => { const p = foundationProblem(r); return key(p.premises, p.goal); }));
    typedRegistryAgreement = frozenKeys.size === currentKeys.size && [...frozenKeys].every((k) => currentKeys.has(k));
    if (!typedRegistryAgreement) notes.push('the CURRENT MATH_FOUNDATION_RUNGS semantics differ from the frozen rows — the FROZEN rows run; investigate the registry drift');
  } catch (e) { notes.push(`typed-registry cross-check failed (${safeErrorText(e)}) — the FROZEN rows run regardless`); }
  notes.push('the on-disk runner evolved post-freeze (2026-07-10 presentation rework); the family binds to the FROZEN blob content');

  // Codex F3: declared vs extracted count — a typed pre-run decision, never
  // a silent preference for the extracted 10.
  const declaredCount = typeof fam.problemCount === 'number' ? fam.problemCount : null;
  const countDisagreement = declaredCount === rows.length ? null : {
    declaredCount,
    extractedCount: rows.length,
    decision: `MATH-POC-COUNT-DISAGREEMENT: the benchmark freeze declares problemCount=${declaredCount ?? 'null'} (its countMethod counts \`premises:\`/\`pose:\` literal occurrences) but the hash-bound frozen blob carries ${rows.length} executable P(...) problem rows — a typed PRE-RUN DECISION is required (correct/regenerate the freeze before attestation if governance permits, or obtain a director ruling naming the authoritative interpretation); the runner refuses to silently prefer either count and the family remains a PARTIAL CANDIDATE INSTRUMENT until resolved`,
  };

  return {
    ok: true,
    problems: rows,
    provenance: {
      familyId: fam.familyId, sourceFile: fam.sourceFile, sha256: fam.sha256, frozenCommit,
      extraction: "P('name','rung',[premises],'goal') literal rows from the sha256-matched committed blob",
      rowCount: rows.length, typedRegistryAgreement, notes, countDisagreement,
    },
  };
}

export interface CompositionEdge { techniqueId: string; benchmarkRef: string; route: string; atOrdinal: number }
export interface CompositionProblemRow {
  benchmarkRef: string;
  refused?: string;                    // e.g. BENCHMARK-EQUALS-SIGHTING — recorded, never silent
  withRoute?: string;
  consumed?: boolean;
  solved?: boolean;
  counterfactualRoute?: string;
  counterfactualRouteAbsent?: boolean;
  counterfactualNote?: string;
}
export interface CompositionRunValue {
  pass: boolean;
  evidenceRef: string;
  admission: { techniqueId: string; gen: number; note?: string } | null;
  edges: CompositionEdge[];
  problems: CompositionProblemRow[];
}
export type CompositionRunOutcome = { ok: true; value: CompositionRunValue } | { ok: false; incomplete: string };

/** RESEARCH INSTRUMENT — NOT a §1.3 pass authority (Codex F2, 2026-07-12).
 *  §1.3 requires promotion under the NORMAL FIVE GATES (earned-vocabulary
 *  2.1–2.5); this runner's admission delegates to Math0Discovery.promote()
 *  (generalization + EUCE), which is NOT that interface — the five-gate path
 *  is unavailable for core-grammar candidates (gate 2.3 unreachable), so the
 *  composable criterion stays typed EVALUATION-INCOMPLETE regardless of this
 *  instrument's outcome. What the instrument measures, honestly: promote-gate
 *  admission (refusal is a real outcome, receipt recorded), consumption of
 *  the admitted technique by a SEPARATE frozen benchmark problem (route
 *  NAMES the technique), and the counterfactual arm (same seed, no
 *  admission) lacking that route. Benchmarks colliding with any candidate
 *  sighting are typed refused rows; the whole frozen family is evaluated in
 *  frozen order and every row is retained. */
export async function runNormalAdmissionComposition(
  candidate: DedupedCandidate,
  deps: { resolvePosePremises: (poseId: string) => string[] | null; seed?: number; freezePath?: string; repoRoot?: string },
): Promise<CompositionRunOutcome> {
  try {
    if (candidate.domain !== 'math0') return { ok: false, incomplete: `composition: candidate domain '${candidate.domain}' is not math0` };
    const b = candidate.body as { out?: unknown; prog?: unknown } | null;
    if (b === null || typeof b !== 'object' || typeof b.out !== 'string' || typeof b.prog !== 'string') {
      return { ok: false, incomplete: 'composition: candidate body is not the wrapper {out, prog} shape' };
    }
    const parsed = parseProgEq(b.prog);
    if (!parsed.ok) return { ok: false, incomplete: `composition: ${parsed.error}` };
    let outEq: MathEquation;
    try { outEq = parseEquation(b.out); } catch (e) { return { ok: false, incomplete: `composition: candidate out does not parse (${safeErrorText(e)})` }; }
    if (candidate.sightings.length === 0) return { ok: false, incomplete: 'composition: no executor-owned sightings — the admission-gating context is undefined' };

    // Admission-gating context = the FIRST executor-owned sighting (exactly how
    // a discovered technique is gated on its originating problem). Sighting
    // premise sets are ALSO the benchmark-disjointness reference.
    const sightingKeys = new Set<string>();
    let gating: MathProblem | null = null;
    for (const s of candidate.sightings) {
      const prem = deps.resolvePosePremises(s.poseId);
      if (prem === null) return { ok: false, incomplete: `composition: sighting pose '${s.poseId}' does not resolve to premises` };
      let key: string;
      try { key = normalizePremiseSet(prem).join(' | '); } catch (e) { return { ok: false, incomplete: `composition: sighting '${s.poseId}' premises do not normalize (${safeErrorText(e)})` }; }
      sightingKeys.add(key);
      if (gating === null) {
        try {
          gating = { name: `gold-hunt-admission:${candidate.canonicalId}`, rung: 'gold-hunt-admission', premises: prem.map((p) => parseEquation(p)), goal: outEq };
        } catch (e) { return { ok: false, incomplete: `composition: sighting '${s.poseId}' premises do not parse (${safeErrorText(e)})` }; }
      }
    }
    const bench = buildMathPocProblems({ freezePath: deps.freezePath, repoRoot: deps.repoRoot });
    if (!bench.ok) return { ok: false, incomplete: `composition: ${bench.missing}` };
    const seed = deps.seed ?? GOLD_HUNT_DECLARED_SEED;
    const candidateProgPrint = progEqToString(parsed.prog);

    // Admission receipt (deterministic probe — the same gate every per-problem
    // instance re-traverses).
    const probe = new Math0Discovery(4000, true, seed);
    // ROUND 3 (design §10.1, P2.6): the admission is consumed as the CLOSED
    // ATOMIC AdmissionOutcome — the refusal SPECIES is read from the typed
    // result, never inferred from null.
    const probeOutcome = await probe.admitExternalTechnique(parsed.prog, gating as MathProblem);
    if (probeOutcome.kind !== 'ADMITTED') {
      return {
        ok: true,
        value: {
          pass: false,
          evidenceRef: `the normal promotion gate REFUSED admission (typed ${probeOutcome.kind}${probeOutcome.kind === 'REFUSED_ALPHA_OVERFLOW' ? `: ${probeOutcome.receipt.refused}, ${probeOutcome.receipt.totalVars} total variables > bound ${probeOutcome.receipt.bound}` : probeOutcome.kind === 'REFUSED_EUCE' ? `: score ${probeOutcome.receipt.score.toFixed(3)} below threshold ${probeOutcome.receipt.threshold}` : `: ${probeOutcome.receipt.refused}`}) — §1.3 cannot be satisfied without promotion under the normal gates; this evaluator performs no direct installation (the public-library design question is OI-ECN-152)`,
          admission: null, edges: [], problems: [],
        },
      };
    }
    const receipt = probeOutcome.technique;

    const rows: CompositionProblemRow[] = [];
    const edges: CompositionEdge[] = [];
    let ordinal = 0;
    for (const { problemId, problem } of bench.problems) {
      ordinal++;
      const benchmarkRef = `math-poc:${problemId}`;
      let benchKey: string | null = null;
      try { benchKey = normalizePremiseSet(problem.premises.map(printEquation)).join(' | '); } catch { benchKey = null; }
      if (benchKey !== null && benchKey !== '' && sightingKeys.has(benchKey)) {
        rows.push({ benchmarkRef, refused: 'BENCHMARK-EQUALS-SIGHTING: a candidate sighting pose is not a subsequent benchmark' });
        continue;
      }
      // WITH arm: fresh instance → normal-gate admission → solve.
      const discW = new Math0Discovery(4000, true, seed);
      const admittedOutcome = await discW.admitExternalTechnique(parsed.prog, gating as MathProblem);
      if (admittedOutcome.kind !== 'ADMITTED') { rows.push({ benchmarkRef, refused: `ADMISSION-REFUSED on the per-problem instance (typed ${admittedOutcome.kind}; gate determinism violated — investigate)` }); continue; }
      const admitted = admittedOutcome.technique;
      const w = await discW.solve(problem);
      const consumed = (w.status === 'SOLVED-reused' || w.status === 'SOLVED-composed') && w.reusedId === admitted.id;
      const solved = w.status === 'SOLVED-reused' || w.status === 'SOLVED-discovered' || w.status === 'SOLVED-composed' || w.status === 'PLUMBING-valid';
      // COUNTERFACTUAL arm: same seed/config, NO admission.
      const discC = new Math0Discovery(4000, true, seed);
      const c = await discC.solve(problem);
      const cTech = c.technique ? progEqToString(c.technique.program) : null;
      const cConsumesCandidate = (c.status === 'SOLVED-reused' || c.status === 'SOLVED-composed') && cTech === candidateProgPrint;
      const row: CompositionProblemRow = {
        benchmarkRef,
        withRoute: `${w.status}${w.reusedId ? `/${w.reusedId}` : ''}`,
        consumed, solved,
        counterfactualRoute: `${c.status}${c.reusedId ? `/${c.reusedId}` : ''}`,
        counterfactualRouteAbsent: !cConsumesCandidate,
        counterfactualNote: c.status.startsWith('SOLVED') && consumed
          ? `goal still reachable without the candidate via ${c.status} (independent rediscovery) — the CONSUMPTION route itself exists only under admission; cost impact is §1.4's measurement`
          : undefined,
      };
      rows.push(row);
      if (consumed && solved && row.counterfactualRouteAbsent) {
        edges.push({ techniqueId: admitted.id, benchmarkRef, route: w.status, atOrdinal: ordinal });
      }
    }
    const pass = edges.length >= 1;
    return {
      ok: true,
      value: {
        pass,
        evidenceRef: `NORMAL-ADMISSION composition over the frozen math-poc family ('${bench.provenance.sourceFile}' sha ${bench.provenance.sha256.slice(0, 12)}…, seed ${seed}): candidate ADMITTED via the unchanged promote gates (gen=${receipt.gen.toFixed(2)}); ${edges.length} consumption edge(s) [${edges.map((e) => `${e.benchmarkRef}@${e.route}`).join(', ')}] across ${rows.length} retained problem row(s); ${pass ? 'load-bearing (§1.3: consumed by a subsequent benchmark derivation)' : 'admitted but NEVER consumed by any benchmark route — a museum piece is not composition'}; rows: ${canonicalJson(rows).slice(0, 1200)}`,
        admission: { techniqueId: receipt.id, gen: receipt.gen, note: receipt.note },
        edges, problems: rows,
      },
    };
  } catch (e) {
    return { ok: false, incomplete: `composition: evaluator fault (${safeErrorText(e)}) — typed, never an escaped exception` };
  }
}

// ── D. paired cost evaluation (frozen §1.4 thresholds, verbatim) ─────────────

export type CostCounters = { enumerationSteps: number; z3Checks: number } | { missing: string };

/** CLOSED typed comparison role (Codex final-pass F2 correction, 2026-07-13).
 *  CANDIDATE_SENSITIVE — the family's engine can hold the installed candidate
 *  (math-poc, eqlevel-ladder): its rows are eligible to count toward the §1.4
 *  ≥15% positive-reduction threshold.
 *  NO_REGRESSION_ONLY — the family has no candidate-installation interface
 *  (classical-poc + the six game-theory families under Option-B domain
 *  isolation): its rows enforce ONLY the "no regression on the rest" clause,
 *  and because the candidate cannot reach that engine, paired counters that
 *  DIFFER are a typed COST-ISOLATION-MISMATCH, never a reduction or a
 *  regression reading. The role is DECLARED on the adapter and carried into
 *  every CostPair — the evaluator never infers it from problemId text. */
export type CostComparisonRole = 'CANDIDATE_SENSITIVE' | 'NO_REGRESSION_ONLY';

/** The closed family→role declaration table (all nine frozen families). */
export const FAMILY_COMPARISON_ROLES: ReadonlyMap<string, CostComparisonRole> = new Map<string, CostComparisonRole>([
  ['math-poc', 'CANDIDATE_SENSITIVE'],
  ['eqlevel-ladder', 'CANDIDATE_SENSITIVE'],
  ['classical-poc', 'NO_REGRESSION_ONLY'],
  ['gametheory-g1-set', 'NO_REGRESSION_ONLY'],
  ['gametheory-g2-set', 'NO_REGRESSION_ONLY'],
  ['gametheory-g3a-set', 'NO_REGRESSION_ONLY'],
  ['gametheory-g3b-set', 'NO_REGRESSION_ONLY'],
  ['gametheory-g3c-set', 'NO_REGRESSION_ONLY'],
  ['gametheory-g4-set', 'NO_REGRESSION_ONLY'],
]);

export interface CostPair { problemId: string; role?: CostComparisonRole; withCandidate: CostCounters; withoutCandidate: CostCounters }

/** §1.4 VERBATIM: "total solve cost (enumeration steps + Z3 checks) with the
 *  discovery in the library is lower than without it, measured by paired
 *  runs with identical seeds. Threshold: ≥15% reduction on at least 3
 *  benchmark problems, no regression >5% on the rest." Missing counters or
 *  incomplete pairs → typed EVALUATION-INCOMPLETE, never a guessed zero.
 *  Every problem and both costs are retained; no early stopping.
 *
 *  TYPED COMPARISON ROLES (Codex final-pass F2, 2026-07-13 — the mechanical
 *  enforcement, not prose): every pair must carry its adapter-declared role.
 *  ≥15% positive reductions are counted ONLY from CANDIDATE_SENSITIVE rows;
 *  the no-regression rule is enforced across EVERY row; a NO_REGRESSION_ONLY
 *  row whose paired counters differ (component-wise) is a typed
 *  COST-ISOLATION-MISMATCH — the candidate cannot reach that engine, so any
 *  difference is an isolation fault, never a reduction. A missing/unknown
 *  role fails closed. The pre-existing zero-cost degenerate blocker is
 *  preserved exactly (its treatment stays a pre-execution decision — F3). */
export function evaluateCostReduction(pairs: ReadonlyArray<CostPair>): CriterionOutcome {
  try {
    if (pairs.length === 0) return { ok: false, incomplete: 'COST-PAIRS-MISSING: no benchmark pairs supplied — the paired runner produced nothing to evaluate' };
    const rows: Array<{ problemId: string; role: CostComparisonRole; withCost: number; withoutCost: number; ratio: number }> = [];
    for (const p of pairs) {
      if ('missing' in p.withCandidate) return { ok: false, incomplete: `COST-COUNTER-MISSING: '${p.problemId}' with-candidate — ${p.withCandidate.missing}` };
      if ('missing' in p.withoutCandidate) return { ok: false, incomplete: `COST-COUNTER-MISSING: '${p.problemId}' without-candidate — ${p.withoutCandidate.missing}` };
      if (p.role !== 'CANDIDATE_SENSITIVE' && p.role !== 'NO_REGRESSION_ONLY') {
        return { ok: false, incomplete: `COST-ROLE-MISSING: '${p.problemId}' carries no declared comparison role (got ${JSON.stringify(p.role ?? null)}) — roles are DECLARED by the family adapter, never inferred; fail closed` };
      }
      const w = p.withCandidate.enumerationSteps + p.withCandidate.z3Checks;
      const wo = p.withoutCandidate.enumerationSteps + p.withoutCandidate.z3Checks;
      if (!Number.isFinite(w) || !Number.isFinite(wo) || w < 0 || wo < 0) return { ok: false, incomplete: `COST-COUNTER-INVALID: '${p.problemId}' non-finite/negative counters` };
      if (wo === 0) return { ok: false, incomplete: `COST-PAIR-DEGENERATE: '${p.problemId}' without-candidate cost is 0 — the ratio is undefined; the pair is incomplete` };
      if (p.role === 'NO_REGRESSION_ONLY'
          && (p.withCandidate.enumerationSteps !== p.withoutCandidate.enumerationSteps
            || p.withCandidate.z3Checks !== p.withoutCandidate.z3Checks)) {
        return {
          ok: false,
          incomplete: `COST-ISOLATION-MISMATCH: '${p.problemId}' is NO_REGRESSION_ONLY (no candidate-installation interface) yet its paired counters differ (with e=${p.withCandidate.enumerationSteps}/j=${p.withCandidate.z3Checks} vs without e=${p.withoutCandidate.enumerationSteps}/j=${p.withoutCandidate.z3Checks}) — the candidate cannot reach that engine, so a difference is an isolation fault, never a reduction or regression reading`,
        };
      }
      rows.push({ problemId: p.problemId, role: p.role, withCost: w, withoutCost: wo, ratio: w / wo });
    }
    // Positive reductions count ONLY from CANDIDATE_SENSITIVE rows; the
    // no-regression rule is inspected across EVERY retained row.
    const reductions = rows.filter((r) => r.role === 'CANDIDATE_SENSITIVE' && r.ratio <= 0.85);
    const regressions = rows.filter((r) => r.ratio > 1.05);
    const pass = reductions.length >= 3 && regressions.length === 0;
    return {
      ok: true,
      value: {
        pass,
        evidenceRef: `paired identical-seed runs over ${rows.length} problem(s), all retained (roles declared per adapter; positive threshold counts CANDIDATE_SENSITIVE rows only): reductions>=15%: ${reductions.length} [${reductions.map((r) => r.problemId).join(', ')}]; regressions>5%: ${regressions.length} [${regressions.map((r) => r.problemId).join(', ')}]; no-regression-only rows verified component-equal: ${rows.filter((r) => r.role === 'NO_REGRESSION_ONLY').length}; rows: ${canonicalJson(rows).slice(0, 900)}`,
      },
    };
  } catch (e) {
    return { ok: false, incomplete: `cost evaluation fault (${safeErrorText(e)})` };
  }
}

// ── §1.4 ZERO-BASELINE candidate surface (Run-1 final-authority-closure lane,
//    2026-07-13; proposal: limo core/
//    GOLD_STANDARD_HUNT_ZERO_COST_BENCHMARK_AMENDMENT_PROPOSAL.md,
//    PROPOSED_NOT_ADOPTED). The FROZEN evaluateCostReduction above is
//    byte-unchanged and remains the DEFAULT — its COST-PAIR-DEGENERATE
//    outcome on genuine zero-baseline rows is the honest current truth. This
//    V2 surface binds ONLY where explicitly injected (the fixture world; a
//    future adopted activation). It does not reduce any threshold and never
//    discards a row.

export interface ZeroBaselineCostRow {
  problemId: string;
  role: CostComparisonRole;
  withEnumerationSteps: number;
  withZ3Checks: number;
  withoutEnumerationSteps: number;
  withoutZ3Checks: number;
  numerator: number;             // with-arm total (raw)
  denominator: number;           // without-arm total (raw; 0 ⇒ percentage undefined)
  disposition:
    | 'POSITIVE-REDUCTION-ELIGIBLE'          // nonzero CANDIDATE_SENSITIVE row
    | 'ZERO-BASELINE-NO-REGRESSION'          // 0/0 retained; win-ineligible
    | 'NO-REGRESSION-ONLY-ROW';              // foreign row; win-ineligible
  ratio: number | null;          // null exactly when denominator == 0
}

/** The exact problem-ID universe the paired runner produces for an adapter
 *  table: `${familyId}:${problemId}` per executable problem; `${familyId}:*`
 *  for a family with no commissioned executor (its typed missing row). The
 *  §1.4 zero-baseline surface REQUIRES this set and enforces exact two-way
 *  agreement (Codex delta C1 — the frozen benchmark universe is enforced,
 *  never inferred from whatever rows arrive). */
export function expectedCostProblemIds(adapters: ReadonlyArray<FamilyAdapter>): string[] {
  const ids: string[] = [];
  for (const fam of adapters) {
    if (fam.runProblem === null) { ids.push(`${fam.familyId}:*`); continue; }
    for (const p of fam.problems) ids.push(`${fam.familyId}:${p.problemId}`);
  }
  return ids;
}

/** §1.4 under the zero-baseline clarification: every row retained and
 *  reported with raw numerator/denominator/components/role/disposition;
 *  zero-baseline rows must be regression-free (with>0 against 0 is a typed
 *  refusal) and are INELIGIBLE for the ≥15% positive count; at least three
 *  NONZERO CANDIDATE_SENSITIVE rows must still reduce ≥15%; every nonzero
 *  row keeps the frozen >5% regression ceiling; NO_REGRESSION_ONLY rows
 *  never contribute wins and keep their component-equality isolation rule;
 *  missing/unknown roles fail closed. Codex deltas C1–C3: the supplied rows
 *  must agree EXACTLY (two-way) with the frozen expected problem-ID set —
 *  duplicate, missing, and extra ids are typed refusals — and every
 *  individual counter component must be a finite non-negative integer
 *  BEFORE any summing. */
export function evaluateCostReductionZeroBaselineV2(
  pairs: ReadonlyArray<CostPair>,
  expectedProblemIds: ReadonlyArray<string>,
): CriterionOutcome {
  try {
    if (!Array.isArray(expectedProblemIds) || expectedProblemIds.length === 0) {
      return { ok: false, incomplete: 'COST-EXPECTED-SET-MISSING: no frozen expected problem-ID set supplied — the benchmark universe is enforced, never inferred from arriving rows' };
    }
    if (pairs.length === 0) return { ok: false, incomplete: 'COST-PAIRS-MISSING: no benchmark pairs supplied — the paired runner produced nothing to evaluate' };
    // C1/C2 — exact two-way agreement with the frozen universe.
    const expected = new Set(expectedProblemIds);
    if (expected.size !== expectedProblemIds.length) {
      return { ok: false, incomplete: 'COST-EXPECTED-SET-INVALID: the supplied expected problem-ID set itself contains duplicates' };
    }
    const seen = new Set<string>();
    for (const p of pairs) {
      if (seen.has(p.problemId)) return { ok: false, incomplete: `COST-PROBLEM-ID-DUPLICATE: '${p.problemId}' appears more than once — duplicate rows could multiply one win into three; refused` };
      seen.add(p.problemId);
      if (!expected.has(p.problemId)) return { ok: false, incomplete: `COST-PROBLEM-ID-EXTRA: '${p.problemId}' is not in the frozen expected benchmark set — foreign rows are refused, never counted` };
    }
    for (const id of expectedProblemIds) {
      if (!seen.has(id)) return { ok: false, incomplete: `COST-PROBLEM-ID-MISSING: frozen benchmark row '${id}' was not evaluated — a partial set can never pass §1.4` };
    }
    const rows: ZeroBaselineCostRow[] = [];
    for (const p of pairs) {
      if ('missing' in p.withCandidate) return { ok: false, incomplete: `COST-COUNTER-MISSING: '${p.problemId}' with-candidate — ${p.withCandidate.missing}` };
      if ('missing' in p.withoutCandidate) return { ok: false, incomplete: `COST-COUNTER-MISSING: '${p.problemId}' without-candidate — ${p.withoutCandidate.missing}` };
      if (p.role !== 'CANDIDATE_SENSITIVE' && p.role !== 'NO_REGRESSION_ONLY') {
        return { ok: false, incomplete: `COST-ROLE-MISSING: '${p.problemId}' carries no declared comparison role (got ${JSON.stringify(p.role ?? null)}) — roles are DECLARED by the family adapter, never inferred; fail closed` };
      }
      // C3 — every COMPONENT validated individually before summing (a -1
      // component must never be masked by a larger partner component).
      // Codex round-2 C7: SAFE integers only (Number.isInteger accepts
      // MAX_VALUE and lets Infinity/NaN reach the arithmetic), and the
      // addition itself is CHECKED — an overflowing sum is a typed refusal,
      // never a silently unsafe intermediate.
      const components: Array<[string, number]> = [
        ['withCandidate.enumerationSteps', p.withCandidate.enumerationSteps],
        ['withCandidate.z3Checks', p.withCandidate.z3Checks],
        ['withoutCandidate.enumerationSteps', p.withoutCandidate.enumerationSteps],
        ['withoutCandidate.z3Checks', p.withoutCandidate.z3Checks],
      ];
      for (const [name, v] of components) {
        if (!Number.isSafeInteger(v) || v < 0) {
          return { ok: false, incomplete: `COST-COUNTER-INVALID: '${p.problemId}' component ${name}=${String(v)} is not a SAFE non-negative integer — counters are event counts; fractional, negative, NaN, infinite, or beyond-MAX_SAFE_INTEGER components are refused before any summing` };
        }
      }
      const checkedAdd = (a: number, b: number, what: string): number | null => {
        const s = a + b;
        if (!Number.isSafeInteger(s)) { return null; }
        void what;
        return s;
      };
      const wSum = checkedAdd(p.withCandidate.enumerationSteps, p.withCandidate.z3Checks, 'with');
      const woSum = checkedAdd(p.withoutCandidate.enumerationSteps, p.withoutCandidate.z3Checks, 'without');
      if (wSum === null || woSum === null) {
        return { ok: false, incomplete: `COST-COUNTER-INVALID: '${p.problemId}' component sum OVERFLOWS the safe-integer range — checked addition refused the pair (arithmetic must stay finite and safe)` };
      }
      const w = wSum;
      const wo = woSum;
      if (wo !== 0 && !Number.isFinite(w / wo)) {
        return { ok: false, incomplete: `COST-COUNTER-INVALID: '${p.problemId}' ratio is non-finite — refused` };
      }
      if (p.role === 'NO_REGRESSION_ONLY'
          && (p.withCandidate.enumerationSteps !== p.withoutCandidate.enumerationSteps
            || p.withCandidate.z3Checks !== p.withoutCandidate.z3Checks)) {
        return {
          ok: false,
          incomplete: `COST-ISOLATION-MISMATCH: '${p.problemId}' is NO_REGRESSION_ONLY (no candidate-installation interface) yet its paired counters differ (with e=${p.withCandidate.enumerationSteps}/j=${p.withCandidate.z3Checks} vs without e=${p.withoutCandidate.enumerationSteps}/j=${p.withoutCandidate.z3Checks}) — the candidate cannot reach that engine, so a difference is an isolation fault, never a reduction or regression reading`,
        };
      }
      if (wo === 0 && w > 0) {
        return { ok: false, incomplete: `COST-ZERO-BASELINE-REGRESSION: '${p.problemId}' has a zero without-candidate baseline but a POSITIVE with-candidate cost (${w}) — a regression against a zero baseline is refused (the percentage is undefined; the absolute increase is not)` };
      }
      const disposition: ZeroBaselineCostRow['disposition'] = p.role === 'NO_REGRESSION_ONLY'
        ? 'NO-REGRESSION-ONLY-ROW'
        : wo === 0
          ? 'ZERO-BASELINE-NO-REGRESSION'
          : 'POSITIVE-REDUCTION-ELIGIBLE';
      rows.push({
        problemId: p.problemId, role: p.role,
        withEnumerationSteps: p.withCandidate.enumerationSteps, withZ3Checks: p.withCandidate.z3Checks,
        withoutEnumerationSteps: p.withoutCandidate.enumerationSteps, withoutZ3Checks: p.withoutCandidate.z3Checks,
        numerator: w, denominator: wo,
        disposition,
        ratio: wo === 0 ? null : w / wo,
      });
    }
    const eligible = rows.filter((r) => r.disposition === 'POSITIVE-REDUCTION-ELIGIBLE');
    const reductions = eligible.filter((r) => (r.ratio as number) <= 0.85);
    const regressions = rows.filter((r) => r.ratio !== null && r.ratio > 1.05);
    const zeroRows = rows.filter((r) => r.disposition === 'ZERO-BASELINE-NO-REGRESSION');
    const pass = reductions.length >= 3 && regressions.length === 0;
    return {
      ok: true,
      value: {
        pass,
        evidenceRef: `zero-baseline §1.4 clarification (proposal-backed candidate surface): ${rows.length} row(s) ALL retained — eligible nonzero CANDIDATE_SENSITIVE: ${eligible.length}; reductions>=15% (eligible only): ${reductions.length} [${reductions.map((r) => r.problemId).join(', ')}]; regressions>5% (all nonzero rows): ${regressions.length} [${regressions.map((r) => r.problemId).join(', ')}]; zero-baseline no-regression rows (win-INELIGIBLE): ${zeroRows.length} [${zeroRows.map((r) => r.problemId).join(', ')}]; no-regression-only rows verified component-equal: ${rows.filter((r) => r.disposition === 'NO-REGRESSION-ONLY-ROW').length}; per-row raw report: ${canonicalJson(rows).slice(0, 1400)}`,
      },
    };
  } catch (e) {
    return { ok: false, incomplete: `zero-baseline cost evaluation fault (${safeErrorText(e)})` };
  }
}

/** The paired runner: executes every benchmark problem BOTH ways through the
 *  supplied family adapters (identical seeds; no early stopping). A family
 *  without a counter-instrumented executor yields typed missing rows. */
export interface FamilyAdapter {
  familyId: string;
  /** Adapter-DECLARED comparison role (Codex F2): CANDIDATE_SENSITIVE only
   *  for candidate-installable families (math-poc, eqlevel-ladder). Absent →
   *  the evaluator fails closed on every row of this family. */
  comparisonRole?: CostComparisonRole;
  problems: ReadonlyArray<{ problemId: string; seed: number }>;
  runProblem: ((request: {
    problemId: string;
    seed: number;
    candidate: DedupedCandidate;
    withCandidate: boolean;
  }) => Promise<CostCounters>) | null;
  missing?: string;
}

export async function runPairedCostBenchmark(
  adapters: ReadonlyArray<FamilyAdapter>,
  candidate: DedupedCandidate,
): Promise<CostPair[]> {
  const pairs: CostPair[] = [];
  for (const fam of adapters) {
    // the role rides EVERY pair from the adapter's declaration (Codex F2);
    // an undeclared role is carried as-is and fails closed at evaluation.
    if (fam.runProblem === null) {
      pairs.push({
        problemId: `${fam.familyId}:*`,
        role: fam.comparisonRole,
        withCandidate: { missing: fam.missing ?? `family '${fam.familyId}' has no candidate-and-seed-bound counter-instrumented executor commissioned` },
        withoutCandidate: { missing: fam.missing ?? `family '${fam.familyId}' has no candidate-and-seed-bound counter-instrumented executor commissioned` },
      });
      continue;
    }
    for (const p of fam.problems) {
      pairs.push({
        problemId: `${fam.familyId}:${p.problemId}`,
        role: fam.comparisonRole,
        withCandidate: await fam.runProblem({ problemId: p.problemId, seed: p.seed, candidate, withCandidate: true }),
        withoutCandidate: await fam.runProblem({ problemId: p.problemId, seed: p.seed, candidate, withCandidate: false }),
      });
    }
  }
  return pairs;
}

/** The frozen-family adapter table, built from the committed benchmark
 *  freeze: every family is present; families without counter-instrumented
 *  executors in this lane carry a typed `missing` (honest — evaluation on
 *  the real set stays EVALUATION-INCOMPLETE until activation binds them). */
export function buildFrozenBenchmarkFamilyAdapters(opts?: { freezePath?: string }): { adapters: FamilyAdapter[]; warnings: string[] } {
  const freezePath = opts?.freezePath ?? path.join(REPO, 'artifacts', 'gold_standard_benchmark_freeze.json');
  const warnings: string[] = [];
  let families: Array<{ familyId: string }> = [];
  try {
    const j = JSON.parse(fs.readFileSync(freezePath, 'utf8')) as { body?: { families?: Array<{ familyId: string }> } };
    families = j.body?.families ?? [];
  } catch (e) { warnings.push(`benchmark freeze unreadable (${safeErrorText(e)})`); }
  return {
    adapters: families.map((f) => ({
      familyId: f.familyId, comparisonRole: FAMILY_COMPARISON_ROLES.get(f.familyId), problems: [], runProblem: null,
      missing: `family '${f.familyId}': no candidate-and-seed-bound counter-instrumented paired executor is commissioned; this is a capability blocker, not an activation-only task`,
    })),
    warnings,
  };
}

// ── D-v2. REAL candidate-and-seed-bound math-poc cost runner ──────────────────
// (missing-authorities design §5). The math-poc family runs its OWN semantics:
// one evolving Math0Discovery instance per arm processing the whole frozen
// problem list in order, seeded by ONE declared config — a cross-arm seed
// mismatch is structurally impossible. Candidate installation uses the SAME
// governed mechanism as composition (admitExternalTechnique → promote gates).
// COST = enumeration steps (the solve outcome's own counter) + Z3 checks (a
// delegating counting wrapper — observation only). The admission's own checks
// are EXCLUDED (counter reset after admission): §1.4 prices solving WITH the
// discovery in the library, not installing it.

/** Observation-only Z3-check counter (delegates; no semantic change). */
export class CountingMath0Verifier extends Math0Verifier {
  count = 0;
  async verify(premises: string[], conclusion: string): ReturnType<Math0Verifier['verify']> {
    this.count++;
    return super.verify(premises, conclusion);
  }
}

export interface MathPocRunLogRow { candidate: string; problemId: string; seed: number; withCandidate: boolean }
export interface MathPocRunMeta { withArm?: { admissionZ3Checks: number; countersResetAfterAdmission: boolean } }
export interface MathPocFamilyHandle {
  adapter: FamilyAdapter & { lastRunLog: MathPocRunLogRow[]; lastRunMeta: MathPocRunMeta | null };
  warnings: string[];
}

export function buildMathPocFamilyAdapter(deps: {
  resolvePosePremises: (poseId: string) => string[] | null;
  seed?: number;
  freezePath?: string;
  repoRoot?: string;
}): MathPocFamilyHandle {
  const seed = deps.seed ?? GOLD_HUNT_DECLARED_SEED;
  const warnings: string[] = [];
  const src = buildMathPocProblems({ freezePath: deps.freezePath, repoRoot: deps.repoRoot });
  const lastRunLog: MathPocRunLogRow[] = [];
  let lastRunMeta: MathPocRunMeta | null = null;
  if (!src.ok) {
    warnings.push(src.missing);
    const adapter = {
      familyId: 'math-poc', comparisonRole: 'CANDIDATE_SENSITIVE' as const, problems: [] as Array<{ problemId: string; seed: number }>, runProblem: null,
      missing: `family 'math-poc': ${src.missing}`,
      get lastRunLog() { return lastRunLog; },
      get lastRunMeta() { return lastRunMeta; },
    };
    return { adapter: adapter as MathPocFamilyHandle['adapter'], warnings };
  }
  // Memoized FULL-FAMILY arm runs (the family's own sequential semantics);
  // per-problem counters are captured between solves.
  // LANE B ROUND 5 (design §12.1): memo entries are {rows, meta} — the run
  // metadata is CANDIDATE-ASSOCIATED, never adapter-global. Round 4 kept one
  // `lastRunMeta`: a success set it and a later refusal for a DIFFERENT
  // candidate left it standing, so a refusal exposed the earlier candidate's
  // success metadata, and memo hits never re-installed the metadata
  // belonging to the entry they returned (§12.3 L22a/L22d red, both
  // families). EVERY armRows call now installs the consumed entry's meta:
  // success → its {withArm…}, refusal → null, memo hit → that entry's meta.
  const memo = new Map<string, { rows: Map<string, CostCounters>; meta: MathPocRunMeta | null }>();
  const armRows = async (candidate: DedupedCandidate, withCandidate: boolean): Promise<Map<string, CostCounters>> => {
    const key = `${candidate.canonicalId}::${withCandidate}`;
    const hit = memo.get(key);
    if (hit) { lastRunMeta = hit.meta; return hit.rows; }
    const rows = new Map<string, CostCounters>();
    let entryMeta: MathPocRunMeta | null = null;
    const counting = new CountingMath0Verifier();
    const disc = new Math0Discovery(4000, true, seed, counting);
    let installFailure: string | null = null;
    if (withCandidate) {
      const b = candidate.body as { out?: unknown; prog?: unknown } | null;
      const shaped = b !== null && typeof b === 'object' && typeof b.out === 'string' && typeof b.prog === 'string';
      if (!shaped) installFailure = 'CANDIDATE-NOT-INSTALLABLE: body is not the wrapper {out, prog} shape';
      else {
        const parsed = parseProgEq((b as { prog: string }).prog);
        if (!parsed.ok) installFailure = `CANDIDATE-NOT-INSTALLABLE: ${parsed.error}`;
        else if (candidate.sightings.length === 0) installFailure = 'CANDIDATE-NOT-INSTALLABLE: no executor-owned sightings — the admission-gating context is undefined';
        else {
          const prem = deps.resolvePosePremises(candidate.sightings[0].poseId);
          if (prem === null) installFailure = `CANDIDATE-NOT-INSTALLABLE: sighting pose '${candidate.sightings[0].poseId}' does not resolve to premises`;
          else {
            try {
              const gating: MathProblem = {
                name: `gold-hunt-admission:${candidate.canonicalId}`, rung: 'gold-hunt-admission',
                premises: prem.map((p) => parseEquation(p)), goal: parseEquation((b as { out: string }).out),
              };
              // LANE B ROUND 4 (design §11.1): the CLOSED union is switched
              // on exhaustively. Round 3 left `admitted === null` here — an
              // ALWAYS-FALSE test against an object-valued union — so a typed
              // refusal fell into the `else` and was recorded as a successful
              // installation: lastRunMeta set, counters reset, and the
              // family's rows then priced from an EMPTY-library candidate arm
              // (§11.3 L18a red: lastRunMeta={"withArm":{"admissionZ3Checks":0,
              // "countersResetAfterAdmission":true}}, 10 ordinary cost rows).
              // On a refusal NOTHING is reset and lastRunMeta stays unset.
              const admitted = await disc.admitExternalTechnique(parsed.prog, gating);
              if (admitted.kind !== 'ADMITTED') {
                installFailure = `CANDIDATE-NOT-INSTALLABLE: the normal promotion gate refused admission — ${describeAdmissionRefusal(admitted)}`;
              } else {
                entryMeta = { withArm: { admissionZ3Checks: counting.count, countersResetAfterAdmission: true } };
                counting.count = 0;   // §1.4 prices SOLVING with the library, not installation
              }
            } catch (e) { installFailure = `CANDIDATE-NOT-INSTALLABLE: gating context does not parse (${safeErrorText(e)})`; }
          }
        }
      }
    }
    for (const { problemId, problem } of src.problems) {
      if (installFailure !== null) { rows.set(problemId, { missing: installFailure }); continue; }
      const before = counting.count;
      try {
        const out = await disc.solve(problem);
        rows.set(problemId, { enumerationSteps: out.enumerationSteps, z3Checks: counting.count - before });
      } catch (e) {
        rows.set(problemId, { missing: `solve fault on '${problemId}' (${safeErrorText(e)})` });
      }
    }
    memo.set(key, { rows, meta: entryMeta });
    lastRunMeta = entryMeta;   // ROUND 5: corresponds to THIS key, or null
    return rows;
  };
  const adapter = {
    familyId: 'math-poc',
    comparisonRole: 'CANDIDATE_SENSITIVE' as const,
    problems: src.problems.map((p) => ({ problemId: p.problemId, seed })),
    runProblem: async (request: { problemId: string; seed: number; candidate: DedupedCandidate; withCandidate: boolean }): Promise<CostCounters> => {
      if (request.seed !== seed) return { missing: `SEED-MISMATCH: family 'math-poc' declared seed ${seed} but the request carries ${request.seed} — both arms must run the declared seed` };
      lastRunLog.push({ candidate: request.candidate.canonicalId, problemId: request.problemId, seed: request.seed, withCandidate: request.withCandidate });
      const rows = await armRows(request.candidate, request.withCandidate);
      return rows.get(request.problemId) ?? { missing: `problem '${request.problemId}' is not in the frozen math-poc list` };
    },
    get lastRunLog() { return lastRunLog; },
    get lastRunMeta() { return lastRunMeta; },
  };
  return { adapter: adapter as MathPocFamilyHandle['adapter'], warnings };
}

// ── D-v3. REAL eqlevel-ladder runner (R4; final-authorities design §4) ────────
// The frozen ladder (29 pose executions + its own license choreography) runs
// through the REAL math0 live path: a full LiveMathContext built the frozen
// spike's own way, with ONE CountingMath0Verifier per arm (judge calls) and a
// CountingMath0Discovery as the equationDriver (enumeration steps; also the
// candidate-injection point — the with-arm admits the candidate through the
// promote-gated instrument entry, admission cost excluded by counter reset).

/** Observation-only enumeration-step accumulator (delegates; no change). */
export class CountingMath0Discovery extends Math0Discovery {
  enumTotal = 0;
  async solve(problem: MathProblem, opts?: Parameters<Math0Discovery['solve']>[1]): Promise<SolveOutcome> {
    const r = await super.solve(problem, opts);
    this.enumTotal += r.enumerationSteps;
    return r;
  }
}

export function buildEqlevelFamilyAdapter(deps: {
  resolvePosePremises: (poseId: string) => string[] | null;
  seed?: number;
  freezePath?: string;
  repoRoot?: string;
}): MathPocFamilyHandle {
  const seed = deps.seed ?? GOLD_HUNT_DECLARED_SEED;
  const warnings: string[] = [];
  const lastRunLog: MathPocRunLogRow[] = [];
  let lastRunMeta: MathPocRunMeta | null = null;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const eqReg = require('./goldHuntEqlevelPoseRegistry') as typeof import('./goldHuntEqlevelPoseRegistry');
  const v = eqReg.verifyEqlevelRegistryAgainstFrozenBlob({ freezePath: deps.freezePath, repoRoot: deps.repoRoot });
  if (!v.ok || !v.frozenCommit) {
    warnings.push(`eqlevel-ladder: ${v.why ?? 'frozen-blob verification failed'}`);
    const adapter = {
      familyId: 'eqlevel-ladder', comparisonRole: 'CANDIDATE_SENSITIVE' as const, problems: [] as Array<{ problemId: string; seed: number }>, runProblem: null,
      missing: `family 'eqlevel-ladder': ${v.why ?? 'typed pose registry does not verify against the frozen blob'}`,
      get lastRunLog() { return lastRunLog; },
      get lastRunMeta() { return lastRunMeta; },
    };
    return { adapter: adapter as MathPocFamilyHandle['adapter'], warnings };
  }
  // LANE B ROUND 5 (design §12.1): memo entries are {rows, meta} — the run
  // metadata is CANDIDATE-ASSOCIATED, never adapter-global. Round 4 kept one
  // `lastRunMeta`: a success set it and a later refusal for a DIFFERENT
  // candidate left it standing, so a refusal exposed the earlier candidate's
  // success metadata, and memo hits never re-installed the metadata
  // belonging to the entry they returned (§12.3 L22a/L22d red, both
  // families). EVERY armRows call now installs the consumed entry's meta:
  // success → its {withArm…}, refusal → null, memo hit → that entry's meta.
  const memo = new Map<string, { rows: Map<string, CostCounters>; meta: MathPocRunMeta | null }>();
  const armRows = async (candidate: DedupedCandidate, withCandidate: boolean): Promise<Map<string, CostCounters>> => {
    const key = `${candidate.canonicalId}::${withCandidate}`;
    const hit = memo.get(key);
    if (hit) { lastRunMeta = hit.meta; return hit.rows; }
    const rows = new Map<string, CostCounters>();
    let entryMeta: MathPocRunMeta | null = null;
    /* eslint-disable @typescript-eslint/no-var-requires */
    const { solveLivePose } = require('../domains/math0/liveLoop') as typeof import('../domains/math0/liveLoop');
    const { FunctionRegistry } = require('../domains/math0/functionObjects') as typeof import('../domains/math0/functionObjects');
    const { DerivativeRegistry } = require('../domains/math0/derivativeObjects') as typeof import('../domains/math0/derivativeObjects');
    const { SumLawRegistry, abstractSumLaw } = require('../domains/math0/integralObjects') as typeof import('../domains/math0/integralObjects');
    const { EarnedVocabularyRegistry } = require('../core/governance/earnedVocabulary') as typeof import('../core/governance/earnedVocabulary');
    const { licensedBuilderLookup } = require('../domains/math0/licensedConstruction') as typeof import('../domains/math0/licensedConstruction');
    const {
      registerPromotedMath0Definition,
    } = require('../domains/math0/promotedDefinitionBodies') as typeof import('../domains/math0/promotedDefinitionBodies');
    const { RationalJudge } = require('../domains/math0/rationalObjects') as typeof import('../domains/math0/rationalObjects');
    const { NumberSystemJudge } = require('../domains/math0/numberSystems') as typeof import('../domains/math0/numberSystems');
    const { V, C } = require('../domains/math0/ast') as typeof import('../domains/math0/ast');
    /* eslint-enable @typescript-eslint/no-var-requires */

    const DIV_BODY = { init: 'in0' as const, step: 'in1' as const, combiner: 'sub' as const, guardLhs: 'acc' as const, guardOp: 'ge' as const, guardRhs: 'in1' as const };
    const VPROV = {
      sourceBatch: 'GoldHunt-EqlevelCostArm', sourceCommit: v.frozenCommit ?? 'frozen-blob',
      sourceReport: 'GOLD_HUNT_FINAL_AUTHORITIES_DESIGN.md §4', proofLabel: 'frozen-ladder context reconstruction (the spike\'s own earned bodies)',
      dependencies: ['EVALUATION-ONLY'],
    };
    const FPROV = (src: string, dep: string[]): { sourceExpression: string; sourceChunk: string; sourceReport: string; dependencies: string[] } =>
      ({ sourceExpression: src, sourceChunk: 'EquationLevel', sourceReport: 'GOLD_HUNT_FINAL_AUTHORITIES_DESIGN.md §4', dependencies: dep });

    try {
      const counting = new CountingMath0Verifier();
      const driver = new CountingMath0Discovery(4000, true, seed, counting);
      const vocab = buildEqlevelPromotedMath0Vocab(VPROV);
      const divVocab = new EarnedVocabularyRegistry<typeof DIV_BODY>();
      divVocab.registerDefinition({ opName: 'div', arity: 2, body: DIV_BODY, provenance: VPROV });
      const builders = licensedBuilderLookup(vocab);
      const mk = builders.get('mul');
      if (!mk) throw new Error('mul builder unavailable at context build');
      const fnReg = new FunctionRegistry();
      fnReg.register({ id: 'sq', params: ['x'], body: mk(V('x'), V('x')), provenance: FPROV('x^2', ['mul']) });
      fnReg.register({ id: 'lin3', params: ['x'], body: mk(C(3), V('x')), provenance: FPROV('3x', ['mul']) });
      const sumLaws = new SumLawRegistry();
      for (const base of ['one', 'i', 'i2'] as const) {
        const law = abstractSumLaw(base, [2, 3, 4], [5, 6, 8, 10]);
        if (law.status !== 'LAW-CANDIDATE') throw new Error(`sum-law '${base}' failed to abstract: ${law.status}`);
        sumLaws.add(law.law);
      }
      const ctx = {
        fnReg, vocab, divVocab, sumLaws, dReg: new DerivativeRegistry(), builders,
        verifier: counting, numJudge: new NumberSystemJudge(), ratJudge: new RationalJudge(),
        equationDriver: driver,
      };

      let installFailure: string | null = null;
      if (withCandidate) {
        const b = candidate.body as { out?: unknown; prog?: unknown } | null;
        const shaped = b !== null && typeof b === 'object' && typeof b.out === 'string' && typeof b.prog === 'string';
        if (!shaped) installFailure = 'CANDIDATE-NOT-INSTALLABLE: body is not the wrapper {out, prog} shape';
        else {
          const parsed = parseProgEq((b as { prog: string }).prog);
          if (!parsed.ok) installFailure = `CANDIDATE-NOT-INSTALLABLE: ${parsed.error}`;
          else if (candidate.sightings.length === 0) installFailure = 'CANDIDATE-NOT-INSTALLABLE: no executor-owned sightings';
          else {
            const prem = deps.resolvePosePremises(candidate.sightings[0].poseId);
            if (prem === null) installFailure = `CANDIDATE-NOT-INSTALLABLE: sighting pose '${candidate.sightings[0].poseId}' does not resolve`;
            else {
              const gating: MathProblem = {
                name: `gold-hunt-admission:${candidate.canonicalId}`, rung: 'gold-hunt-admission',
                premises: prem.map((p) => parseEquation(p)), goal: parseEquation((b as { out: string }).out),
              };
              // LANE B ROUND 4 (design §11.1): the second always-false
              // `admitted === null` site (§11.3 L18b red: 29 ordinary
              // eqlevel-ladder rows priced off a refused candidate). Same
              // exhaustive switch; on a refusal neither counter is reset.
              const admitted = await driver.admitExternalTechnique(parsed.prog, gating);
              if (admitted.kind !== 'ADMITTED') {
                installFailure = `CANDIDATE-NOT-INSTALLABLE: the promote gate refused admission — ${describeAdmissionRefusal(admitted)}`;
              } else {
                entryMeta = { withArm: { admissionZ3Checks: counting.count, countersResetAfterAdmission: true } };
                counting.count = 0;
                driver.enumTotal = 0;
              }
            }
          }
        }
      }

      const act = (a: import('./goldHuntEqlevelPoseRegistry').LadderAction): void => {
        switch (a) {
          case 'revoke:mul': vocab.revokeLicense('mul'); break;
          case 'restore:mul': registerPromotedMath0Definition(vocab, 'mul', VPROV); break;
          case 'revoke:div': divVocab.revokeLicense('div'); break;
          case 'restore:div': divVocab.registerDefinition({ opName: 'div', arity: 2, body: DIV_BODY, provenance: VPROV }); break;
          case 'revoke:pow': vocab.revokeLicense('pow'); break;
          case 'restore:pow': registerPromotedMath0Definition(vocab, 'pow', { ...VPROV, dependencies: [...VPROV.dependencies, 'mul'] }); break;
          case 'register:powfn': {
            const mkPow = builders.get('pow');
            if (!mkPow) throw new Error('pow builder unavailable for powfn registration');
            fnReg.register({ id: 'powfn', params: ['x'], body: mkPow(V('x'), C(2)), provenance: FPROV('x^2 via pow', ['pow']) });
            break;
          }
        }
      };

      for (const stepDef of eqReg.EQLEVEL_POSE_REGISTRY) {
        if (installFailure !== null) { rows.set(stepDef.problemId, { missing: installFailure }); continue; }
        try {
          for (const a of stepDef.preActions ?? []) act(a);
          const e0 = driver.enumTotal;
          const z0 = counting.count;
          await solveLivePose(stepDef.buildPose() as never, ctx as never);
          rows.set(stepDef.problemId, { enumerationSteps: driver.enumTotal - e0, z3Checks: counting.count - z0 });
        } catch (e) {
          rows.set(stepDef.problemId, { missing: `pose '${stepDef.problemId}' faulted (${safeErrorText(e)})` });
        }
      }
    } catch (e) {
      for (const stepDef of eqReg.EQLEVEL_POSE_REGISTRY) rows.set(stepDef.problemId, { missing: `eqlevel context build failed (${safeErrorText(e)})` });
    }
    memo.set(key, { rows, meta: entryMeta });
    lastRunMeta = entryMeta;   // ROUND 5: corresponds to THIS key, or null
    return rows;
  };
  const adapter = {
    familyId: 'eqlevel-ladder',
    comparisonRole: 'CANDIDATE_SENSITIVE' as const,
    problems: eqReg.EQLEVEL_POSE_REGISTRY.map((s) => ({ problemId: s.problemId, seed })),
    runProblem: async (request: { problemId: string; seed: number; candidate: DedupedCandidate; withCandidate: boolean }): Promise<CostCounters> => {
      if (request.seed !== seed) return { missing: `SEED-MISMATCH: family 'eqlevel-ladder' declared seed ${seed} but the request carries ${request.seed}` };
      lastRunLog.push({ candidate: request.candidate.canonicalId, problemId: request.problemId, seed: request.seed, withCandidate: request.withCandidate });
      const rows = await armRows(request.candidate, request.withCandidate);
      return rows.get(request.problemId) ?? { missing: `pose '${request.problemId}' is not in the frozen eqlevel registry` };
    },
    get lastRunLog() { return lastRunLog; },
    get lastRunMeta() { return lastRunMeta; },
  };
  return { adapter: adapter as MathPocFamilyHandle['adapter'], warnings };
}

/** The V3 frozen-family adapter table (Codex-corrected): math-poc and eqlevel
 *  bind REAL frozen-family runners only when their full authorities verify.
 *  Classical-poc + the six game-theory families retain their exact counter
 *  interface gaps. */
export function buildFrozenBenchmarkFamilyAdaptersV3(deps: {
  resolvePosePremises: (poseId: string) => string[] | null;
  seed?: number;
  freezePath?: string;
  repoRoot?: string;
}): { adapters: FamilyAdapter[]; warnings: string[]; realFamilies: string[]; missingFamilies: string[]; pendingDecisions: string[] } {
  const repoRoot = deps.repoRoot ?? REPO;
  const freezePath = deps.freezePath ?? path.join(repoRoot, 'artifacts', 'gold_standard_benchmark_freeze.json');
  const warnings: string[] = [];
  const pendingDecisions: string[] = [];
  let families: Array<{ familyId: string }> = [];
  try {
    const j = JSON.parse(fs.readFileSync(freezePath, 'utf8')) as { body?: { families?: Array<{ familyId: string }> } };
    families = j.body?.families ?? [];
  } catch (e) { warnings.push(`benchmark freeze unreadable (${safeErrorText(e)})`); }
  const adapters: FamilyAdapter[] = [];
  const realFamilies: string[] = [];
  const missingFamilies: string[] = [];
  for (const f of families) {
    if (f.familyId === 'math-poc') {
      const h = buildMathPocFamilyAdapter(deps);
      warnings.push(...h.warnings);
      adapters.push(h.adapter);
      (h.adapter.runProblem === null ? missingFamilies : realFamilies).push('math-poc');
      const src = buildMathPocProblems({ freezePath, repoRoot });
      if (src.ok && src.provenance.countDisagreement) pendingDecisions.push(src.provenance.countDisagreement.decision);
      continue;
    }
    if (f.familyId === 'eqlevel-ladder') {
      // NON-R2 lane (design §B): the frozen-payload authority now exists —
      // extractFrozenLadder reconstructs every pose payload (nested +
      // prototype-carried fields) and the license-action script from the
      // frozen blob via the TypeScript AST, and
      // verifyEqlevelRegistryAgainstFrozenBlob requires FULL agreement
      // (kinds + payloads + actions). The family binds the REAL adapter
      // exactly when that verification holds; any disagreement keeps it a
      // typed gap naming the first mismatch.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const eqReg = require('./goldHuntEqlevelPoseRegistry') as typeof import('./goldHuntEqlevelPoseRegistry');
      const v = eqReg.verifyEqlevelRegistryAgainstFrozenBlob({ freezePath, repoRoot });
      if (v.ok) {
        const h = buildEqlevelFamilyAdapter(deps);
        warnings.push(...h.warnings);
        adapters.push(h.adapter);
        (h.adapter.runProblem === null ? missingFamilies : realFamilies).push('eqlevel-ladder');
      } else {
        const gap = `family 'eqlevel-ladder': frozen-payload authority does not verify — ${v.why ?? 'payload/action disagreement'}; the paired runner stays PARTIAL research evidence`;
        adapters.push({ familyId: 'eqlevel-ladder', comparisonRole: 'CANDIDATE_SENSITIVE', problems: [], runProblem: null, missing: gap });
        missingFamilies.push('eqlevel-ladder');
      }
      continue;
    }
    const gap = f.familyId === 'classical-poc'
      ? "family 'classical-poc': the classical DiscoveryLoop engine exposes no per-problem enumeration/judge counters through a public single-problem execution interface — commissioning requires a counter-exposing paired-execution API; paired arms without REAL counters are forbidden (copied numbers never count)"
      : `family '${f.familyId}': the game-theory rung handlers expose no enumeration/judge counters — commissioning requires counter exposure on the real runners; paired arms without REAL counters are forbidden (copied numbers never count)`;
    adapters.push({ familyId: f.familyId, comparisonRole: FAMILY_COMPARISON_ROLES.get(f.familyId), problems: [], runProblem: null, missing: gap });
    missingFamilies.push(f.familyId);
  }
  return { adapters, warnings, realFamilies, missingFamilies, pendingDecisions };
}

/** The V4 frozen-family adapter table (non-math0 cost-authorities design §5):
 *  every family binds a REAL paired runner exactly when BOTH its authorities
 *  hold — fixture authority (frozen blob resolves by sha, extraction agrees
 *  with the declared count, and for gametheory the §11.2 declaration-to-problem
 *  mapping is mechanical) AND counter authority (the engines' §2 observation
 *  sites, read as per-invocation deltas by the runner). Otherwise the family
 *  keeps a typed gap naming which authority failed. math-poc and eqlevel-ladder
 *  bind their existing commissioned runners unchanged. Production registries
 *  stay EMPTY — this table is validation instrumentation, not activation. */
export function buildFrozenBenchmarkFamilyAdaptersV4(deps: {
  resolvePosePremises: (poseId: string) => string[] | null;
  seed?: number;
  freezePath?: string;
  repoRoot?: string;
}): { adapters: FamilyAdapter[]; warnings: string[]; realFamilies: string[]; missingFamilies: string[]; pendingDecisions: string[] } {
  const repoRoot = deps.repoRoot ?? REPO;
  const freezePath = deps.freezePath ?? path.join(repoRoot, 'artifacts', 'gold_standard_benchmark_freeze.json');
  const seed = deps.seed ?? GOLD_HUNT_DECLARED_SEED;
  const v3 = buildFrozenBenchmarkFamilyAdaptersV3(deps);
  const warnings = [...v3.warnings];
  const pendingDecisions = [...v3.pendingDecisions];
  const adapters: FamilyAdapter[] = [];
  const realFamilies: string[] = [];
  const missingFamilies: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const foreign = require('./goldHuntForeignFamilyRunners') as typeof import('./goldHuntForeignFamilyRunners');
  for (const a of v3.adapters) {
    if (a.familyId === 'math-poc' || a.familyId === 'eqlevel-ladder') {
      adapters.push(a);
      (a.runProblem === null ? missingFamilies : realFamilies).push(a.familyId);
      continue;
    }
    const h = a.familyId === 'classical-poc'
      ? foreign.buildClassicalFamilyAdapter({ seed, freezePath, repoRoot })
      : foreign.buildGametheoryFamilyAdapter(a.familyId, { seed, freezePath, repoRoot });
    warnings.push(...h.warnings);
    // the ForeignFamilyAdapter is structurally a FamilyAdapter (same contract)
    adapters.push(h.adapter as unknown as FamilyAdapter);
    (h.adapter.runProblem === null ? missingFamilies : realFamilies).push(a.familyId);
  }
  return { adapters, warnings, realFamilies, missingFamilies, pendingDecisions };
}

/** The V2 frozen-family adapter table: math-poc binds the REAL runner; every
 *  other family stays typed missing with its EXACT interface gap named.
 *  Partial coverage keeps the full-set §1.4 verdict honestly incomplete. */
export function buildFrozenBenchmarkFamilyAdaptersV2(deps: {
  resolvePosePremises: (poseId: string) => string[] | null;
  seed?: number;
  freezePath?: string;
  repoRoot?: string;
}): { adapters: FamilyAdapter[]; warnings: string[]; realFamilies: string[]; missingFamilies: string[]; pendingDecisions: string[] } {
  const repoRoot = deps.repoRoot ?? REPO;
  const freezePath = deps.freezePath ?? path.join(repoRoot, 'artifacts', 'gold_standard_benchmark_freeze.json');
  const warnings: string[] = [];
  const pendingDecisions: string[] = [];
  let families: Array<{ familyId: string }> = [];
  try {
    const j = JSON.parse(fs.readFileSync(freezePath, 'utf8')) as { body?: { families?: Array<{ familyId: string }> } };
    families = j.body?.families ?? [];
  } catch (e) { warnings.push(`benchmark freeze unreadable (${safeErrorText(e)})`); }
  const adapters: FamilyAdapter[] = [];
  const realFamilies: string[] = [];
  const missingFamilies: string[] = [];
  for (const f of families) {
    if (f.familyId === 'math-poc') {
      const h = buildMathPocFamilyAdapter(deps);
      warnings.push(...h.warnings);
      adapters.push(h.adapter);
      (h.adapter.runProblem === null ? missingFamilies : realFamilies).push('math-poc');
      const src = buildMathPocProblems({ freezePath, repoRoot });
      if (src.ok && src.provenance.countDisagreement) pendingDecisions.push(src.provenance.countDisagreement.decision);
      continue;
    }
    const gap = f.familyId === 'eqlevel-ladder'
      ? "family 'eqlevel-ladder': poses are inline AST constructions in the pinned spike script (freeze problemCount is null) — no typed importable problem registry exists; commissioning requires one"
      : `family '${f.familyId}': its executor cannot install a math0 candidate — no cross-domain candidate-installation interface exists`;
    adapters.push({ familyId: f.familyId, comparisonRole: FAMILY_COMPARISON_ROLES.get(f.familyId), problems: [], runProblem: null, missing: gap });
    missingFamilies.push(f.familyId);
  }
  return { adapters, warnings, realFamilies, missingFamilies, pendingDecisions };
}

// ── the commissioned adapter set (TOTAL; every fault → typed incomplete) ─────

export interface CommissionedDeps {
  comparableForms: ReadonlyArray<{ normalized: string; sourcePath: string; literal?: string }>;
  comparableInventory?: Pick<ComparableFormsInventory, 'complete' | 'warnings' | 'missingCoverage'>;
  resolvePosePremises: (poseId: string) => string[] | null;
  /** The §1.3 composition authority runner. R2 (director-ruled): ONLY the
   *  genuine five-gate route (goldHuntFiveGateComposition) may be wired
   *  here; null keeps the criterion typed EVALUATION-INCOMPLETE with the F2
   *  truth. The promote()-path instrument must never be bound. Outcomes are
   *  structurally CompositionRunOutcome-compatible. */
  composition?: { run: (c: DedupedCandidate) => Promise<{ ok: true; value: { pass: boolean; evidenceRef: string } } | { ok: false; incomplete: string }> } | null;
  benchmark: { adapters: ReadonlyArray<FamilyAdapter>; pendingDecisions?: ReadonlyArray<string> } | null;
  /** §1.4 evaluation function over the paired rows. DEFAULT (absent) is the
   *  FROZEN evaluateCostReduction — unchanged behavior everywhere. The only
   *  alternative is the proposal-backed zero-baseline candidate surface
   *  (evaluateCostReductionZeroBaselineV2), injected explicitly by the
   *  closure lane's fixture world; never bound by default. */
  costEvaluate?: (pairs: ReadonlyArray<CostPair>) => CriterionOutcome;
}

export function buildCommissionedMath0Evaluators(deps: CommissionedDeps): EvaluatorAdapters {
  // round-10 §26.1 operational: the generalizable criterion's z3 verifier is
  // constructed AT MOST ONCE per adapter set (lazy slot) — a per-call
  // construction boots one z3 WASM runtime per call and exhausts the heap
  // under the total-consumption replay volume. Behavior is unchanged: the
  // verifier is stateless across verify() calls and this adapter's calls
  // are sequential on its single context.
  const adapterVerifierSlot: { v?: InstanceType<typeof Math0Verifier> } = {};
  const total = (name: string, fn: (c: DedupedCandidate) => Promise<CriterionOutcome>) =>
    async (c: DedupedCandidate): Promise<CriterionOutcome> => {
      try {
        if (c.domain !== 'math0') return { ok: false, incomplete: `${name}: candidate domain '${c.domain}' is not math0 — only the GOLD_ELIGIBLE math0 population reaches criterion evaluation` };
        return await fn(c);
      } catch (e) { return { ok: false, incomplete: `${name}: evaluator fault (${safeErrorText(e)}) — typed, never an escaped exception` }; }
    };
  const bodyOf = (c: DedupedCandidate): { out: string; prog: string } | null => {
    const b = c.body as { out?: unknown; prog?: unknown } | null;
    return b !== null && typeof b === 'object' && typeof b.out === 'string' && typeof b.prog === 'string'
      ? { out: b.out, prog: b.prog } : null;
  };
  return {
    nonCurriculum: total('nonCurriculum', async (c) => {
      const b = bodyOf(c);
      if (b === null) return { ok: false, incomplete: 'nonCurriculum: candidate body is not the wrapper {out, prog} shape' };
      let normalized: string;
      try { normalized = normalizeEquationString(b.out); } catch (e) { return { ok: false, incomplete: `nonCurriculum: candidate out does not parse (${safeErrorText(e)})` }; }
      const hit = deps.comparableForms.find((f) => f.normalized === normalized);
      if (hit) {
        return { ok: true, value: { pass: false, evidenceRef: `MATCHED known comparable form '${hit.normalized}' (source ${hit.sourcePath}) under the frozen §1.1 equivalences — a curriculum variant, not novel` } };
      }
      const warnings = deps.comparableInventory?.warnings ?? [];
      const blockingWarnings = blockingNoveltyWarnings(warnings);
      if (deps.comparableInventory?.complete !== true || blockingWarnings.length > 0) {
        const missing = deps.comparableInventory?.missingCoverage ?? ['typed comparable-form coverage status not supplied'];
        return {
          ok: false,
          incomplete: `NOVELTY-INVENTORY-INCOMPLETE: mechanical no-match cannot count while coverage is incomplete; missing=[${missing.join('; ')}] blockingWarnings=[${blockingWarnings.join('; ')}] governedInformationalWarnings=${warnings.length - blockingWarnings.length}`,
        };
      }
      return { ok: true, value: { pass: true, evidenceRef: `no mechanical match among ${deps.comparableForms.length} known comparable forms — COUNCIL REVIEW REQUIRED for this survivor (§5.1 second pass; mechanical no-match is never a novelty claim by itself)` } };
    }),
    generalizable: total('generalizable', async (c) => {
      const b = bodyOf(c);
      if (b === null) return { ok: false, incomplete: 'generalizable: candidate body is not the wrapper {out, prog} shape' };
      const parsed = parseProgEq(b.prog);
      if (!parsed.ok) return { ok: false, incomplete: `generalizable: ${parsed.error}` };
      if (c.sightings.length === 0) return { ok: false, incomplete: 'generalizable: no executor-owned sightings — rebinding is undefined' };
      // round-10 §26.1 operational note: ONE verifier per ADAPTER (hoisted
      // via the lazy slot below), never one per CALL — each Math0Verifier
      // boots its own z3 WASM runtime, and a per-call construction
      // multiplied by the round-10 total-consumption replay volume
      // exhausted the 8-GB suite heap during WASM instantiation. Calls stay
      // sequential on this adapter's single context (never the deadlocking
      // many-contexts-one-runtime pattern).
      const verifier = (adapterVerifierSlot.v ??= new Math0Verifier());
      const perSighting: string[] = [];
      let allFull = true;
      for (const s of c.sightings) {
        const premisesStr = deps.resolvePosePremises(s.poseId);
        if (premisesStr === null) return { ok: false, incomplete: `generalizable: sighting pose '${s.poseId}' does not resolve to premises — ambiguous rebinding is typed incomplete, never false` };
        let premises: MathEquation[];
        try { premises = premisesStr.map((p) => parseEquation(p)); } catch (e) { return { ok: false, incomplete: `generalizable: sighting '${s.poseId}' premises do not parse (${safeErrorText(e)})` }; }
        const r = await rebindCrossN(parsed.prog, premises, verifier);
        if (r.tried === 0) {
          return { ok: false, incomplete: `generalizable: NO-HELD-OUT-VARIATION at sighting '${s.poseId}' — constant-free premises cannot satisfy cross-n by repeating the base instance` };
        }
        const coverage = r.tried === 0 ? 0 : r.covered / r.tried;
        perSighting.push(`${s.poseId}: crossN=${coverage.toFixed(2)} (${r.covered}/${r.tried}${r.failures.length ? `; first failure ${r.failures[0].baseConst}→${r.failures[0].n}: ${r.failures[0].why}` : ''})`);
        if (coverage < 1) allFull = false;
      }
      return {
        ok: true,
        value: {
          pass: allFull,
          evidenceRef: `independent held-out re-check over {${CROSS_N_SET.join(',')}} at every sighting (threshold: full coverage crossN=1.0, the frozen claim gate): ${perSighting.join(' | ')}`,
        },
      };
    }),
    composable: total('composable', async (c) => {
      // R2 Codex review (2026-07-12): goldHuntFiveGateComposition is a useful
      // research instrument, but its candidate/body consistency probe is NOT
      // gate 2.3. The authority therefore remains unbound and fail-closed.
      if (!deps.composition) {
        return {
          ok: false,
          incomplete: 'composable: §1.3 FIVE-GATE ADMISSION INTERFACE UNAVAILABLE for core-grammar candidates (gate 2.3 eliminability spot-check unreachable — no substrate node builder), so the NORMAL-ADMISSION + SUBSEQUENT-BENCHMARK authority remains uncommissioned; the technique-library promote() path is NOT the preregistered five gates; runNormalAdmissionComposition is a research instrument, not a §1.3 pass authority; an alternative route requires a pre-execution amendment and a director/council ruling; birth-pose replay stays forbidden',
        };
      }
      const r = await deps.composition.run(c);
      return r.ok ? { ok: true, value: { pass: r.value.pass, evidenceRef: r.value.evidenceRef } } : r;
    }),
    costReducing: total('costReducing', async (c) => {
      if (deps.benchmark === null) return { ok: false, incomplete: 'costReducing: no benchmark binding supplied — the paired runner has nothing to execute' };
      if (!Array.isArray(deps.benchmark.adapters)) {
        return { ok: false, incomplete: 'costReducing: CANDIDATE-BOUND paired runner adapters are missing — precomputed candidate-independent pairs are refused' };
      }
      // Codex F3: a pending pre-run decision refuses the §1.4 AUTHORITY path
      // outright (direct adapter access remains a research instrument). The
      // refusal names the decision(s) AND the families still lacking
      // commissioned executors, so the full gap surface is one typed row.
      if (deps.benchmark.pendingDecisions?.length) {
        const missingFams = deps.benchmark.adapters.filter((a) => a.runProblem === null).map((a) => a.familyId);
        return {
          ok: false,
          incomplete: `costReducing: PRE-RUN DECISION(S) PENDING — ${deps.benchmark.pendingDecisions.join(' ; ')} — additionally, families with no counter-instrumented candidate-and-seed-bound executor commissioned: [${missingFams.join(', ')}]; the full-set §1.4 verdict is typed EVALUATION-INCOMPLETE`,
        };
      }
      const pairs = await runPairedCostBenchmark(deps.benchmark.adapters, c);
      return (deps.costEvaluate ?? evaluateCostReduction)(pairs);
    }),
  };
}

// ── the CANDIDATE Run-1 registries (validation-only; NOTHING activated) ──────

export interface CandidateRun1Registries {
  providers: typeof CANDIDATE_OPTION_B_REGISTRY;
  evaluators: ReadonlyMap<string, EvaluatorAdapters>;
  canonicalizers: ReadonlyMap<string, (body: unknown) => string>;
}

/** The exact candidate registry object handed to Codex for independent
 *  validation. Step 6 now exposes the approved counterparts through closed
 *  production registry facades; this candidate entry point remains distinct
 *  and never substitutes for a strict LIVE activation bundle.
 *
 *  Codex delta E1 (2026-07-13): this surface DELEGATES to the ONE shared
 *  construction core (goldHuntRun1BundleConstructor.buildMath0EvaluatorWorld)
 *  — its former independent construction logic is removed; there is no
 *  second registry world. Pose identities are condition-scoped by the core
 *  (delta E3), so `corpusPoses` keys MUST be condition ids. */
export async function buildCandidateRun1Registries(deps: {
  corpusPoses: ReadonlyMap<string, ReadonlyArray<HuntPose>>;
}): Promise<CandidateRun1Registries> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { buildMath0EvaluatorWorld } = require('./goldHuntRun1BundleConstructor') as typeof import('./goldHuntRun1BundleConstructor');
  const world = await buildMath0EvaluatorWorld({ corpora: deps.corpusPoses });
  if (world.refusal !== null) throw new Error(`buildCandidateRun1Registries: shared construction core refused — ${world.refusal}`);
  return { providers: CANDIDATE_OPTION_B_REGISTRY, evaluators: world.evaluators, canonicalizers: world.canonicalizers };
}

// re-exported so consumers of the commissioning surface see the provider type
export type { CorpusProvider };
