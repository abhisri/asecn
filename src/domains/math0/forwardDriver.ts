// math0/forwardDriver.ts — forward candidate generator.
//
// HISTORICAL ORIGIN: this began as the 2026-07-02 EUCE-as-driver Batch-1 spike.
// It is now called by the candidate-provider path, so the old "throwaway /
// do not merge" label is no longer a truthful runtime classification.
// FOUNDATION REPAIR (2026-07-30): production activation is fail-closed unless
// a hash-bound promoted state and a disjoint development-utility corpus are
// supplied. This file still has NO production positive witness; readiness is
// not inferred from its existence.
//
// WHAT THIS IS: a FORWARD generate-and-select discovery regime (audit §4.2, the
// minimal mechanism §5b). There is NO goal. From premises + legitimate carriers,
// generate sound consequences (Z3-judged), and let a parsimony/utility gradient
// SELECT the discovery instead of matching a named target. The repeated sum is
// never named anywhere; if it wins, it wins as the parsimonious sound
// re-expression of the opaque product.
//
// THE NAVIGABILITY MOVE (the spike's answer to audit §8 / §10.2): the forward
// frontier is searched in VALUE SPACE, not program space. Interpret the
// expression pool once against the premises, dedupe by produced value (keeping
// the simplest producing program per value), and form candidate equations over
// distinct value pairs. ~10^5 programs collapse to ~10^2 candidate equations;
// the parsimony prescore orders them; Z3 confirms top-down. EUCE-gradient
// steers, the verifier judges (never solves).
//
// THE SIX AUDIT REFINEMENTS, AS BUILT HERE:
//  §6.1 search-cost OUT of retention — promotion sees cost {0,0}; budget caps
//       live in the walk only.
//  §6.2/6.3 output-parsimony, counterfactual — implemented as ONE coverage-based
//       term (crossN: would this one program cover the held-out n-family?),
//       computed by TRYING it, never from realized ledger history. (Simplification
//       relative to the audit's two separate terms; flagged in the result doc.)
//  §6.4 latent utility — same coverage term; a candidate with zero realized
//       impact is never penalized for newness (no impact term at all).
//  §6.5 frozen-constant landmine — crossN perturbs CONSTANTS {2,3,5,10}
//       consistently across premises. Lives ONLY in this driver; solve() /
//       generalization() untouched → R1-R3 byte-identical by construction.
//  §6.6 the leash — candidates are compositions of seeded primitives by TYPE
//       (ProgExpr admits nothing else); any candidate whose OUTPUT contains an
//       opaque `mul` node is hard-rejected (-∞): re-expressions must land
//       entirely in seeded vocabulary. No MAKE_MUL, no lambda, no minted atoms.
//
// ANTI-SMUGGLING (audit §7, all preserved): mul opaque to ARG0/ARG1 (QA-093,
// enforced in primitives.ts, untouched); ITERATE(ADD|SUB) generic combiner —
// both enumerated, Z3 rejects SUB; count cap 16 (QA-105); cross-n GATES the
// claim; fixed-expansion and ITERATE-disabled controls must fail (spike runner).

import { EUCEngine, EuceConfig } from '../../core/euce';
import { DeterministicRNG } from '../../DeterministicRNG';
import { Math0Verifier } from './verifier';
import { MathEquation, MathExpr, printEquation, printExpr, constFold } from './ast';
import { ProgEq, ProgExpr, exprPool, interpretExpr, interpretEq, progEqToString, ITERATE_COUNT_CAP } from './primitives';

export interface ForwardTask {
  name: string;
  /** Premises incl. legitimate carriers (base/count as separate facts — audit
   *  Barrier 1 consensus: operands may be supplied; the sum / the rule may not). */
  premises: MathEquation[];
}

/** Captured promoted-program input. State hashes are checked by the provider. */
export interface ForwardPromotedProgram {
  id: string;
  program: ProgEq;
}

export interface ForwardSubstrateRead {
  id: string;
  orderedApplications: number;
  producedEquations: number;
}

export interface ForwardUtilityProblem {
  id: string;
  premises: MathEquation[];
  goal: MathEquation;
}

export interface ForwardDevelopmentUtility {
  corpusId: string;
  corpusSha256: string;
  problems: ReadonlyArray<ForwardUtilityProblem>;
  candidateLimit: number;
  verifierBudget: number;
}

export interface ForwardUtilityStage {
  corpusId: string;
  corpusSha256: string;
  complete: boolean;
  /**
   * Number of judged-valid candidates retained on the birth board within the
   * declared birth-verification budget and requiring utility measurement.
   */
  eligibleCandidates: number;
  /** False when candidateLimit cannot cover that judged-valid frontier. */
  frontierComplete: boolean;
  evaluatedCandidates: number;
  verifierChecks: number;
  candidateLimit: number;
  observations: ReadonlyArray<{
    prog: string;
    solvedProblemIds: string[];
    applicabilityCount: number;
    utilityScore: number;
  }>;
  refusal?: string;
}

export interface ForwardCandidate {
  eq: MathEquation;
  prog: ProgEq;
  /** QA-M0-009 (2026-07-10): the candidate's BIRTH REGIME — which construct
   *  class produced its value — carried from formation into every soundness
   *  check, so a value born in one rung can never reach the judge implicitly
   *  claiming another rung's birth-registry. Derived mechanically from the
   *  producing program itself (never self-declared). */
  birthRegime: BirthRegime;
  deOpac: number;         // connects seeded vocabulary to an opaque-defined quantity
  structNovelty: number;  // constructs structure not present in any premise
  compactness: number;    // parsimony of the MACRO (program), not the output string
  preScore: number;       // cheap gradient (no Z3) that ORDERS the frontier
  sound?: boolean;
  crossN?: number;        // held-out coverage {2,3,5,10} — the claim gate
  score?: number;         // final: 0.5*crossN + 0.25*deOpac + 0.15*novelty + 0.1*compact
  seq?: number;           // deterministic insertion index (cheap tiebreak — no tree printing)
  circular?: boolean;     // an opaque var appears on BOTH sides (Codex blocker 1) — never claim-bearing
  altProgs?: { l: ProgExpr[]; r: ProgExpr[] };   // alternate producers per side (V2; dedup-trap backstop)
  /** Promoted entries whose produced values occur in this candidate. */
  substrateIds?: string[];
  utilityScore?: number;
  utilitySolvedProblemIds?: string[];
}

// ── QA-M0-009 fix (2026-07-10): birth-regime provenance at the judging boundary ──
//
// THE AUDIT FINDING: "a value born in one rung reaches another rung's judge
// trusting a different birth-registry" — candidates were judged by PRINTING
// premises + equation into Math0Verifier with no record of WHICH construct
// regime produced the value, and no registry guard at the judging boundary
// itself (the formation-time mul-leash did not protect the crossN re-judging
// path or any future caller).
//
// THE FIX, contained to this file: (1) every candidate carries `birthRegime`,
// derived mechanically from its producing program ('iterate-fold' iff any
// ITERATE node — the licensed bounded-fold lineage, count-capped at
// interpretation by ITERATE_COUNT_CAP; else 'core'); (2) soundnessGate() runs
// BEFORE every Z3 soundness check: a missing regime is REFUSED (typed — a
// candidate that cannot state its birth cannot be judged), and an equation
// carrying vocabulary OUTSIDE the judge's registry (mul/pow — never seeded,
// never licensed as candidate output) is REFUSED (typed) instead of silently
// judged under a registry its rung never earned; (3) the board reports each
// row's regime, so downstream novelty attribution reads recorded provenance,
// not an implicit default. No solver expansion, no new capability, no R-MUL
// unquarantine: the fold still EXPANDS to core vocabulary at interpretation
// (its license's own semantics); everything previously valid still passes
// (pre-fix, every candidate reaching sound() was already mul/pow-free — the
// gate makes that a judged invariant rather than a caller courtesy).

export type BirthRegime = 'core' | 'iterate-fold';

/** Mechanical regime derivation from the producing program — never self-declared. */
export function birthRegimeOf(prog: ProgEq | ProgExpr): BirthRegime {
  const walkExpr = (e: ProgExpr): boolean => {
    switch (e.op) {
      case 'inLeft': case 'inRight': return false;
      case 'arg0': case 'arg1': return walkExpr(e.of);
      case 'makeAdd': case 'makeSub': return walkExpr(e.l) || walkExpr(e.r);
      case 'iterate': return true;
      // R0: an extension node is NOT the iterate-fold regime; it is its own
      // representational species and reports as core for this classifier.
      case 'extBinary': return walkExpr(e.l) || walkExpr(e.r);
    }
  };
  const hasIterate = 'op' in prog && prog.op === 'makeEq'
    ? walkExpr(prog.l) || walkExpr(prog.r)
    : walkExpr(prog as ProgExpr);
  return hasIterate ? 'iterate-fold' : 'core';
}

/** Judge-registry vocabulary guard: candidate output may carry ONLY the seeded
 *  core constructors (add/sub over vars/consts). mul/pow in a CANDIDATE
 *  equation is material from an opaque/unlicensed rung. */
function registryForeign(e: MathExpr): string | null {
  switch (e.kind) {
    case 'var': case 'const': return null;
    case 'mul': return 'mul';
    case 'pow': return 'pow';
    case 'add': case 'sub': return registryForeign(e.left) ?? registryForeign(e.right);
  }
}

/** The pre-Z3 gate every soundness check runs. Pure; exported for regression. */
export function soundnessGate(eq: MathEquation, regime: BirthRegime | undefined):
  { ok: true } | { ok: false; refusal: string } {
  if (regime === undefined) {
    return { ok: false, refusal: 'REGIME-MISSING: candidate carries no birth regime — it cannot be judged (QA-M0-009 fail-closed)' };
  }
  const foreign = registryForeign(eq.left) ?? registryForeign(eq.right);
  if (foreign !== null) {
    return { ok: false, refusal: `REGIME-UNSUPPORTED: candidate output carries '${foreign}' — outside the judge's candidate registry (seeded core vocabulary); a value born in an opaque/unlicensed rung is not judged as core (QA-M0-009)` };
  }
  return { ok: true };
}

export interface ForwardOutcome {
  status: 'SELECTED' | 'NO-CANDIDATE' | 'REJECTED-BY-EUCE' | 'UTILITY-INCOMPLETE' | 'NO-DEVELOPMENT-UTILITY';
  winner?: ForwardCandidate;
  euceAllow?: boolean;
  euceScore?: number;
  /** Distinguishes a threshold pass from an evolutionary-policy rescue. */
  euceExplorationRescue?: boolean;
  euceSelectionMode?: 'threshold' | 'exploration-rescue' | 'rejected';
  uniqueValues: number;
  uniqueCandidates: number;
  z3Checks: number;
  /** Exact promoted entries consulted by this run, including zero-yield reads. */
  substrateReads: ForwardSubstrateRead[];
  utilityStage?: ForwardUtilityStage;
  /** §10.2 explosion watch (Chunk A): stage-by-stage counts — the spec-input for
   *  whether the judgment module (#11/#23) ever earns a build. */
  watch?: { poolSize: number; depth1Values: number; depth2Programs: number; depth2Values: number };
  /** every Z3-checked candidate, for the honest board in the result doc */
  board: { out: string; prog: string; program: ProgEq; preScore: number; sound: boolean; crossN: number; score: number; deOpac: number; circular?: boolean; birthRegime?: string; regimeRefusal?: string; substrateIds?: string[]; utilityScore?: number; utilitySolvedProblemIds?: string[] }[];
  note: string;
}

// ── local helpers (deliberately NOT imported from discovery.ts, which stays untouched) ──
function progComplexity(e: ProgExpr): number {
  switch (e.op) {
    case 'inLeft': case 'inRight': return 0;
    case 'arg0': case 'arg1': return 1 + progComplexity(e.of);
    case 'makeAdd': case 'makeSub': return 2 + progComplexity(e.l) + progComplexity(e.r);
    case 'iterate': return 2 + progComplexity(e.base) + progComplexity(e.count);
    case 'extBinary': return 2 + progComplexity(e.l) + progComplexity(e.r);
  }
}
function eqComplexity(p: ProgEq): number { return progComplexity(p.l) + progComplexity(p.r); }

function containsMul(e: MathExpr): boolean {
  switch (e.kind) {
    case 'var': case 'const': return false;
    case 'add': case 'sub': return containsMul(e.left) || containsMul(e.right);
    case 'mul': case 'pow': return true;   // pow is opaque-family too (verifier-only): not seeded vocabulary
  }
}
function exprVars(e: MathExpr, acc: Set<string>): void {
  if (e.kind === 'var') acc.add(e.name);
  else if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') { exprVars(e.left, acc); exprVars(e.right, acc); }
}
/** subterm prints of an expression (constructor nodes only) */
function constructorPrints(e: MathExpr, acc: Set<string>): void {
  if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') {
    acc.add(printExpr(e));
    constructorPrints(e.left, acc); constructorPrints(e.right, acc);
  }
}
function replaceConst(e: MathExpr, from: number, to: number): MathExpr {
  switch (e.kind) {
    case 'var': return e;
    case 'const': return e.value === from ? { kind: 'const', value: to } : e;
    case 'add': case 'sub': case 'mul': case 'pow':
      return { kind: e.kind, left: replaceConst(e.left, from, to), right: replaceConst(e.right, from, to) } as MathExpr;
  }
}
function collectConsts(e: MathExpr, acc: Set<number>): void {
  if (e.kind === 'const') acc.add(e.value);
  else if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') { collectConsts(e.left, acc); collectConsts(e.right, acc); }
}

export class Math0ForwardDriver {
  private verifier: Pick<Math0Verifier, 'verify'>;
  private rng: DeterministicRNG;
  private euce: EUCEngine;

  constructor(seed = 0x64726976 /* "driv" */, euceConfig: Partial<EuceConfig> = {},
    verifier: Pick<Math0Verifier, 'verify'> = new Math0Verifier()) {
    // A versioned provider can share its one process-owned verifier across
    // birth and utility phases. Existing callers retain the historical default.
    this.verifier = verifier;
    this.rng = new DeterministicRNG(seed);
    this.euce = new EUCEngine(euceConfig, () => this.rng.next());
  }

  /** QA-M0-009: every soundness check is regime-gated. The gate runs BEFORE
   *  Z3 — a refused candidate never reaches the judge, and the refusal is
   *  recorded on the driver (read by row()/the board, reset per discover()). */
  private lastRegimeRefusal: string | null = null;
  private async sound(premises: MathEquation[], eq: MathEquation, regime: BirthRegime | undefined): Promise<boolean> {
    const gate = soundnessGate(eq, regime);
    if (!gate.ok) { this.lastRegimeRefusal = gate.refusal; return false; }
    this.lastRegimeRefusal = null;
    const out = await this.verifier.verify(premises.map(printEquation), printEquation(eq));
    return out.ok && out.decider === 'z3';
  }

  /** Variables equated (by a premise) to an opaque mul-containing term.
   *  E.g. `a*3 = d` makes `d` opaque-defined. This is problem DATA, not the answer. */
  private opaqueDefinedVars(premises: MathEquation[]): Set<string> {
    const s = new Set<string>();
    for (const p of premises) {
      if (p.left.kind === 'var' && containsMul(p.right)) s.add(p.left.name);
      if (p.right.kind === 'var' && containsMul(p.left)) s.add(p.right.name);
    }
    return s;
  }

  /**
   * The driver. NO goal parameter — that is the whole point.
   * Generates sound consequences forward and SELECTS by parsimony gradient.
   */
  async discover(task: ForwardTask, opts?: {
    enableIterate?: boolean;
    crossNSet?: number[];
    z3Budget?: number;
    /** Chunk A (Half-A): scoped depth-2 — constructors over DISTINCT-VALUE representatives
     *  (value-space collapse applied recursively, the §10.2 mitigation). Off by default. */
    depth2?: boolean;
    /** Chunk A bounds (§10.2): admitted-value tree-size cap; pair-loop restriction to
     *  opaque-touching values (mining runs); hard candidate cap. Defaults are safe. */
    valueSizeCap?: number;
    requireOpaqueTouch?: boolean;
    /** Numeric spot-test PREFILTER (counterexample-guided; Phase-0 spike lineage):
     *  candidates failing on sampled premise-consistent assignments are rejected
     *  WITHOUT spending Z3 budget. Reject-only — Z3 remains the sole accept judge.
     *  Opt-in; default OFF (baselines byte-identical). */
    numericPrefilter?: boolean;
    /** GRADIENT V2 (Chunk A; Gemini review debt 2): bundles the mining-era heuristics —
     *  const-folded value dedup, size cap, input-count dedup tiebreak + alt-producers,
     *  re-expression bonus, prescore compaction, seq tiebreak. Defaults to mining mode
     *  (requireOpaqueTouch) so mining poses get it and the BATCH-1 BASELINE PATH stays
     *  byte-identical to its Codex-validated run (90 values / 4158 candidates / 120 Z3). */
    gradientV2?: boolean;
    /**
     * Captured promoted substrate. Programs are applied over ordered premise
     * tuples and their produced expression values enter the same value-space
     * walk. This is construction input, not a score label.
     */
    promotedPrograms?: ReadonlyArray<ForwardPromotedProgram>;
    /**
     * Frozen development-only utility corpus. When present, already-valid
     * candidates are evaluated here after birth-pose judging and before EUCE
     * admission. Gold/hunt poses must never be supplied through this field.
     */
    developmentUtility?: ForwardDevelopmentUtility;
  }): Promise<ForwardOutcome> {
    const premises = task.premises;
    const enableIterate = opts?.enableIterate ?? true;
    const crossNSet = opts?.crossNSet ?? [2, 3, 5, 10];
    const z3Budget = opts?.z3Budget ?? 120;
    const g2 = opts?.gradientV2 ?? opts?.requireOpaqueTouch ?? false;

    // 1. VALUE-SPACE COLLAPSE: interpret the pool once; dedupe by produced value
    //    (const-folded over seeded ops in gradient-V2 mode), keeping the simplest
    //    producing program per value (+ alt-producers in V2, the dedup-trap backstop).
    const pool = exprPool(premises.length, enableIterate);
    const valueByPrint = new Map<string, {
      v: MathExpr;
      prog: ProgExpr;
      cx: number;
      alts: ProgExpr[];
      substrateIds: string[];
    }>();
    const sizeCap = opts?.valueSizeCap ?? 40;
    const exprSize = (x: MathExpr): number =>
      (x.kind === 'var' || x.kind === 'const') ? 1 : 1 + exprSize((x as any).left) + exprSize((x as any).right);
    // Distinct premise-inputs a program reads — the dedup tiebreak. Among equal-complexity
    // producers of the SAME value, prefer the one reading MORE distinct inputs: a
    // count-READING program (fold(a,t)) generalizes where a fixed expansion (a+a) cannot,
    // and dedup keeping the fixed producer silently kills the cross-n claim (found the
    // hard way — the Chunk-A split's claim died at the gate while a claim-bearing
    // producer of the same value existed). Information-usage as a generality proxy; generic.
    const progInputs = (pe: ProgExpr): number => {
      const s = new Set<number>();
      const walk = (e: ProgExpr): void => {
        if (e.op === 'inLeft' || e.op === 'inRight') s.add(e.i);
        else if (e.op === 'arg0' || e.op === 'arg1') walk(e.of);
        else if (e.op === 'makeAdd' || e.op === 'makeSub') { walk(e.l); walk(e.r); }
        else if (e.op === 'iterate') { walk(e.base); walk(e.count); }
      };
      walk(pe);
      return s.size;
    };
    const admit = (rawV: MathExpr | undefined, pe: ProgExpr, substrateIds: ReadonlyArray<string> = []) => {
      if (!rawV) return;
      const v = g2 ? constFold(rawV) : rawV;                       // V2: canonical const-folded values
      if (g2 && exprSize(v) > sizeCap) return;                     // §10.2 bound (V2): huge folds are not candidates
      const key = printExpr(v);
      const cx = progComplexity(pe);
      const prev = valueByPrint.get(key);
      const better = !prev || cx < prev.cx || (g2 && cx === prev.cx && progInputs(pe) > progInputs(prev.prog));
      if (better) {
        // ALT-PRODUCER retention (V2; Gemini debt 1 — the robust dedup-trap successor):
        // the displaced producer survives as an alternate; the walk retries alts when
        // the primary producer fails the cross-n claim gate.
        const alts = prev && g2 ? [prev.prog, ...prev.alts].slice(0, 2) : [];
        valueByPrint.set(key, {
          v, prog: pe, cx, alts,
          substrateIds: [...new Set(substrateIds)].sort(),
        });
      } else if (prev && g2 && prev.alts.length < 2) {
        prev.alts.push(pe);                                        // keep a couple of alternates
      }
    };
    for (const pe of pool) admit(interpretExpr(pe, premises), pe);

    // Apply the promoted substrate and remap its programs back into the
    // original premise coordinates. The resulting values can participate in
    // new compositions while every emitted program remains reproducible from
    // the original pose (no hidden augmented-premise slot).
    const programArity = (p: ProgEq): number => {
      let max = -1;
      const walk = (e: ProgExpr): void => {
        if (e.op === 'inLeft' || e.op === 'inRight') max = Math.max(max, e.i);
        else if (e.op === 'arg0' || e.op === 'arg1') walk(e.of);
        else if (e.op === 'makeAdd' || e.op === 'makeSub' || e.op === 'extBinary') { walk(e.l); walk(e.r); }
        else if (e.op === 'iterate') { walk(e.base); walk(e.count); }
      };
      walk(p.l); walk(p.r);
      return max + 1;
    };
    const orderedIndexTuples = (available: number[], k: number): number[][] => {
      if (k <= 0) return [[]];
      const out: number[][] = [];
      for (let i = 0; i < available.length; i++) {
        const chosen = available[i];
        const rest = available.filter((_, j) => j !== i);
        for (const tail of orderedIndexTuples(rest, k - 1)) out.push([chosen, ...tail]);
      }
      return out;
    };
    const remapInputs = (e: ProgExpr, tuple: number[]): ProgExpr => {
      switch (e.op) {
        case 'inLeft': return { op: 'inLeft', i: tuple[e.i] };
        case 'inRight': return { op: 'inRight', i: tuple[e.i] };
        case 'arg0': return { op: 'arg0', of: remapInputs(e.of, tuple) };
        case 'arg1': return { op: 'arg1', of: remapInputs(e.of, tuple) };
        case 'makeAdd': return { op: 'makeAdd', l: remapInputs(e.l, tuple), r: remapInputs(e.r, tuple) };
        case 'makeSub': return { op: 'makeSub', l: remapInputs(e.l, tuple), r: remapInputs(e.r, tuple) };
        case 'iterate': return {
          op: 'iterate', combiner: e.combiner,
          base: remapInputs(e.base, tuple),
          count: remapInputs(e.count, tuple),
        };
        case 'extBinary': return {
          op: 'extBinary', extId: e.extId,
          l: remapInputs(e.l, tuple),
          r: remapInputs(e.r, tuple),
        };
      }
    };
    const substrateReads: ForwardSubstrateRead[] = [];
    for (const promoted of opts?.promotedPrograms ?? []) {
      const arity = programArity(promoted.program);
      let orderedApplications = 0;
      let producedEquations = 0;
      if (arity <= premises.length) {
        for (const tuple of orderedIndexTuples([...premises.keys()], arity)) {
          orderedApplications++;
          const eq = interpretEq(promoted.program, tuple.map((i) => premises[i]));
          if (!eq) continue;
          producedEquations++;
          admit(eq.left, remapInputs(promoted.program.l, tuple), [promoted.id]);
          admit(eq.right, remapInputs(promoted.program.r, tuple), [promoted.id]);
        }
      }
      substrateReads.push({ id: promoted.id, orderedApplications, producedEquations });
    }
    const depth1Count = valueByPrint.size;

    // 1b. SCOPED DEPTH-2 (opt-in): constructors over the distinct-value REPRESENTATIVE
    //     programs — not over the raw pool (that would be the §10.2 explosion). Each new
    //     program is interpreted through the real interpreter (incl. ITERATE count folding).
    let depth2Programs = 0;
    if (opts?.depth2) {
      // §10.2 bounds (measured by the watch): depth-2 builds ADD/SUB over all depth-1
      // representatives, plus ITERATE restricted to CONST-VALUED count reps (a fold's
      // count must be a resolvable const anyway — this keeps iterate-at-depth-2 bounded
      // to |reps|×|constReps| instead of |reps|², an honest computability bound).
      const repCap = 170;
      const sorted = [...valueByPrint.values()].sort((a, b) => exprSize(a.v) - exprSize(b.v) || a.cx - b.cx).slice(0, repCap);
      const reps = sorted.map(r => r.prog);
      const constReps = sorted.filter(r => r.v.kind === 'const' && Number.isInteger((r.v as any).value) && (r.v as any).value >= 1 && (r.v as any).value <= ITERATE_COUNT_CAP).map(r => r.prog);
      for (const a of reps) {
        for (const b of reps) {
          const built: ProgExpr[] = [
            { op: 'makeAdd', l: a, r: b },
            { op: 'makeSub', l: a, r: b },
          ];
          for (const pe of built) { depth2Programs++; admit(interpretExpr(pe, premises), pe); }
        }
        for (const c of constReps) {
          const pe: ProgExpr = { op: 'iterate', combiner: 'add', base: a, count: c };
          depth2Programs++; admit(interpretExpr(pe, premises), pe);
        }
      }
    }
    const values = [...valueByPrint.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1); // deterministic

    // 2. CANDIDATE EQUATIONS over distinct value pairs, with the hard gates.
    const premisePrints = new Set(premises.map(printEquation));
    const premiseConstructorPrints = new Set<string>();
    for (const p of premises) { constructorPrints(p.left, premiseConstructorPrints); constructorPrints(p.right, premiseConstructorPrints); }
    const opaqueVars = this.opaqueDefinedVars(premises);

    // Numeric spot-test setup (prefilter mode; Phase-0 spike lineage): deterministic
    // premise-CONSISTENT samples, built by seeding ONE var at a time and propagating
    // premises to fixpoint between seeds (equational chains flow: s=a, d=a*(2+3)).
    // Applied at candidate FORMATION with per-value memoized numerics — junk never
    // enters the candidate set, so compaction cannot displace real consequences.
    // Reject-only: Z3 remains the sole accept judge.
    const evalNum = (e: MathExpr, env: Map<string, number>): number | null => {
      switch (e.kind) {
        case 'var': return env.has(e.name) ? env.get(e.name)! : null;
        case 'const': return e.value;
        case 'add': case 'sub': case 'mul': case 'pow': {
          const l = evalNum(e.left, env); const r = evalNum(e.right, env);
          if (l === null || r === null) return null;
          return e.kind === 'add' ? l + r : e.kind === 'sub' ? l - r
            : e.kind === 'mul' ? l * r : Math.pow(l, r);
        }
      }
    };
    const samples: Map<string, number>[] = [];
    if (opts?.numericPrefilter) {
      for (const seedSet of [[1.5, 2.25, 3.75, 5.5, 7.25], [2, 7, 11, 13, 17]]) {
        const env = new Map<string, number>();
        const allVars = new Set<string>(); for (const p of premises) { exprVars(p.left, allVars); exprVars(p.right, allVars); }
        let si = 0;
        for (let guard = 0; guard <= allVars.size + 1; guard++) {
          let changed = true;
          while (changed) {
            changed = false;
            for (const p of premises) {
              if (p.left.kind === 'var' && !env.has(p.left.name)) { const r = evalNum(p.right, env); if (r !== null) { env.set(p.left.name, r); changed = true; } }
              if (p.right.kind === 'var' && !env.has(p.right.name)) { const l = evalNum(p.left, env); if (l !== null) { env.set(p.right.name, l); changed = true; } }
            }
          }
          // Seed order matters: NEVER seed an opaque-DEFINED var (d) while any other
          // var remains — seeding the derived quantity independently makes the sample
          // premise-INCONSISTENT and spot-rejects every genuine consequence (found by
          // Codex's harder pose, where `d` sorted alphabetically before the base `x`).
          const sortedVars = [...allVars].sort();
          const un = sortedVars.find(v => !env.has(v) && !opaqueVars.has(v))
                  ?? sortedVars.find(v => !env.has(v));
          if (!un) break;
          env.set(un, seedSet[si++ % seedSet.length]);
        }
        samples.push(env);
      }
    }

    // Precompute per-value metadata ONCE (the values² pair loop must not re-walk trees).
    const meta = values.map(([key, r]) => {
      const vs = new Set<string>(); exprVars(r.v, vs);
      const cps = new Set<string>(); constructorPrints(r.v, cps);
      let novel = 0; for (const c of cps) if (!premiseConstructorPrints.has(c)) novel++;
      return {
        key, r,
        hasMul: containsMul(r.v),
        touchesOpaque: [...vs].some(v => opaqueVars.has(v)),
        atomicOpaque: r.v.kind === 'var' && opaqueVars.has(r.v.name),
        hasNonOpaqueVar: [...vs].some(v => !opaqueVars.has(v)),
        opaqueTouched: [...vs].filter(v => opaqueVars.has(v)),   // for circularity detection (Codex blocker 1)
        novelPrints: [...cps].filter(c => !premiseConstructorPrints.has(c)),
        cx: progComplexity(r.prog),
        nums: samples.map(env => evalNum(r.v, env)),   // memoized numerics per sample
      };
    });
    const candidates: ForwardCandidate[] = [];
    const candidateCap = 80000;                                    // hard §10.2 bound
    let seqBase = 0;                                               // monotone across compactions
    // Mining mode (requireOpaqueTouch): pair ONLY atomic-opaque values × everything —
    // the declared purpose of a mining pose is re-expressing the opaque-defined quantity,
    // and this collapses the pair loop from |values|² to O(|values|) (§10.2 bound).
    const leftSet = opts?.requireOpaqueTouch ? meta.filter(m => m.atomicOpaque) : meta;
    const pairSides: [typeof meta, typeof meta][] = opts?.requireOpaqueTouch
      ? [[leftSet, meta], [meta, leftSet]]
      : [[meta, meta]];
    outer:
    for (const [Ls, Rs] of pairSides)
    for (const L of Ls) {
      if (L.hasMul) continue;                                      // §6.6 LEASH (precomputed)
      for (const R of Rs) {
        if (candidates.length >= candidateCap) break outer;
        if (R.hasMul) continue;
        if (L.key === R.key) continue;                             // trivial X = X
        // CIRCULARITY HARD-REJECTION in mining mode (Codex validation blocker 1):
        // a mining pose seeks RE-EXPRESSIONS of the opaque quantity; a candidate that
        // pairs the opaque atom with an expression CONTAINING that same atom
        // (d = (4+d)-4) re-expresses nothing — universally true, claim-shaped, and
        // hollow. Excluded at formation, mining mode only (defaults untouched).
        if (opts?.requireOpaqueTouch) {
          if (L.atomicOpaque && R.touchesOpaque) continue;
          if (R.atomicOpaque && L.touchesOpaque) continue;
        }
        const print = `${L.key} = ${R.key}`;
        if (premisePrints.has(print)) continue;                    // premise echo
        // Numeric spot-test at FORMATION (memoized, O(1)): a numeric countermodel on a
        // premise-consistent sample rejects without entering the candidate set.
        if (opts?.numericPrefilter) {
          let refuted = false;
          for (let k = 0; k < samples.length; k++) {
            const lv = L.nums[k], rv = R.nums[k];
            if (lv !== null && rv !== null && Math.abs(lv - rv) > 1e-9) { refuted = true; break; }
          }
          if (refuted) continue;
        }
        const eq: MathEquation = { kind: 'eq', left: L.r.v, right: R.r.v };
        const prog: ProgEq = { op: 'makeEq', l: L.r.prog, r: R.r.prog };
        const altProgs = g2 ? { l: L.r.alts, r: R.r.alts } : undefined;   // dedup-trap backstop (V2)

        // circular = some opaque var appears on BOTH sides (self-referential; can never
        // be an R-MUL-class re-expression claim — recorded for the ledger claim guard)
        const circular = L.opaqueTouched.some(v => R.opaqueTouched.includes(v));
        const deOpac = (L.touchesOpaque || R.touchesOpaque) ? 1 : 0;
        let novel = L.novelPrints.length;
        for (const c of R.novelPrints) if (!L.novelPrints.includes(c)) novel++;
        const structNovelty = Math.min(1, novel / 2);
        const compactness = 1 / (1 + (L.cx + R.cx) / 6);

        // RE-EXPRESSION bonus (Chunk A, the sharpened gradient): candidates that DEFINE
        // an opaque-equated atom via constructed structure — one side is a bare opaque
        // var, the other constructs novel structure FROM NON-OPAQUE MATERIAL (circularity
        // exclusion: (d+d)-d = d "re-expresses" d via d and earns nothing). The same
        // de-opacification principle as Batch 1, generic, not any law's shape.
        const reExpr = (g2 && ((L.atomicOpaque && R.novelPrints.length > 0 && !R.touchesOpaque)
                     || (R.atomicOpaque && L.novelPrints.length > 0 && !L.touchesOpaque))) ? 0.2 : 0;

        const preScore = 0.45 * deOpac + 0.3 * structNovelty + 0.25 * compactness + reExpr;
        const substrateIds = [...new Set([...L.r.substrateIds, ...R.r.substrateIds])].sort();
        candidates.push({
          eq, prog, birthRegime: birthRegimeOf(prog), deOpac, structNovelty,
          compactness, preScore, seq: candidates.length + seqBase, circular,
          altProgs, ...(substrateIds.length > 0 ? { substrateIds } : {}),
        });
        // Prescore-aware compaction (V2 only — NOT insertion-order truncation, which
        // could drop the best candidate): periodically keep the top half by gradient.
        // Tiebreak by deterministic insertion index (printing big trees is O(death)).
        if (g2 && candidates.length >= 4000) {
          candidates.sort((a, b) => b.preScore - a.preScore || a.seq! - b.seq!);
          candidates.length = 2000;
          seqBase += 2000;
        }
      }
    }
    // deterministic gradient order: prescore desc; V2 tiebreak = insertion sequence,
    // baseline (V1) tiebreak = program string (byte-identical to the validated Batch-1 run)
    candidates.sort((a, b) => b.preScore - a.preScore
      || (g2 ? (a.seq ?? 0) - (b.seq ?? 0) : (progEqToString(a.prog) < progEqToString(b.prog) ? -1 : 1)));

    // 3. WALK the ordered frontier: Z3 soundness, then crossN for the sound ones.
    const distinctConsts = new Set<number>();
    for (const p of premises) { collectConsts(p.left, distinctConsts); collectConsts(p.right, distinctConsts); }

    let z3Checks = 0;
    let best: ForwardCandidate | undefined;
    const board: ForwardOutcome['board'] = [];

    for (const cand of candidates) {
      if (z3Checks >= z3Budget) break;
      z3Checks++;
      cand.sound = await this.sound(premises, cand.eq, cand.birthRegime);
      if (!cand.sound) { board.push(this.row(cand)); continue; }

      // §6.3/§6.4/§6.5: crossN — perturb each premise constant value consistently
      // across the held-out set; re-INTERPRET the same program; Z3-judge each.
      // Counterfactual by construction: computed by trying, not from history.
      const evalCrossN = async (prog: ProgEq): Promise<number> => {
        let covered = 0, tried = 0;
        for (const baseConst of (distinctConsts.size ? distinctConsts : new Set([NaN]))) {
          for (const n of crossNSet) {
            // Full coverage is a claim gate. If the judge budget cannot execute
            // the whole declared family, the candidate has not established it.
            if (!Number.isNaN(baseConst) && z3Checks >= z3Budget) return 0;
            tried++;
            if (Number.isNaN(baseConst)) { // no consts to perturb: coverage = re-verify base
              covered += cand.sound ? 1 : 0; continue;
            }
            const premN = premises.map(p => ({
              kind: 'eq' as const,
              left: replaceConst(p.left, baseConst, n),
              right: replaceConst(p.right, baseConst, n),
            }));
            const eqN = interpretEq(prog, premN);
            if (!eqN) continue;
            z3Checks++;
            if (await this.sound(premN, eqN, cand.birthRegime)) covered++;
          }
        }
        return tried ? covered / tried : 0;
      };
      cand.crossN = await evalCrossN(cand.prog);
      // ALT-PRODUCER RETRY (V2; Gemini debt 1 — the robust dedup-trap successor):
      // the cross-n CLAIM attaches to the best-generalizing PRODUCER of the value, not
      // to whichever producer won dedup. If the primary fails the claim gate, retry the
      // retained alternates (all were genuinely enumerated) and keep the best program.
      if (g2 && cand.crossN < 1 && cand.altProgs && z3Checks < z3Budget) {
        const variants: ProgEq[] = [];
        for (const al of cand.altProgs.l) variants.push({ op: 'makeEq', l: al, r: cand.prog.r });
        for (const ar of cand.altProgs.r) variants.push({ op: 'makeEq', l: cand.prog.l, r: ar });
        for (const vp of variants) {
          if (z3Checks >= z3Budget) break;
          const c2 = await evalCrossN(vp);
          if (c2 > (cand.crossN ?? 0)) { cand.crossN = c2; cand.prog = vp; cand.birthRegime = birthRegimeOf(vp); }
          if (cand.crossN === 1) break;
        }
      }
      cand.score = 0.5 * cand.crossN + 0.25 * cand.deOpac + 0.15 * cand.structNovelty + 0.1 * cand.compactness;
      board.push(this.row(cand));
      if (!best || (cand.score ?? 0) > (best.score ?? 0)) best = cand;
    }

    // 4. Birth-pose claim gate. This establishes validity/generalization only;
    // it is NOT the production utility objective.
    if (!best || (best.crossN ?? 0) < 1.0) {
      return {
        status: 'NO-CANDIDATE', uniqueValues: values.length, uniqueCandidates: candidates.length,
        z3Checks, board, substrateReads,
        watch: { poolSize: pool.length, depth1Values: depth1Count, depth2Programs, depth2Values: values.length },
        note: best
          ? `best sound candidate ${printEquation(best.eq)} has crossN=${best.crossN} < 1.0 — fails the claim gate`
          : 'no sound non-trivial mul-free candidate found within budget',
      };
    }

    // 5. Optional development-utility stage. It evaluates the complete
    // judged-valid frontier retained on the candidate board within the
    // declared birth-verification budget. It does not claim completeness over
    // candidates the bounded birth walk never judged. Selection is by
    // cross-problem utility first, with birth score only as a deterministic
    // tie-break.
    // A missing stage preserves the historical development-driver behaviour;
    // the production registry separately refuses to bind without this input.
    let utilityStage: ForwardUtilityStage | undefined;
    if (opts?.developmentUtility) {
      const u = opts.developmentUtility;
      const eligible = candidates
        .filter((c) => c.sound === true && (c.crossN ?? 0) >= 1)
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0)
          || (progEqToString(a.prog) < progEqToString(b.prog) ? -1 : 1));
      // candidateLimit is a governed measurement-capacity bound, not
      // permission to claim a global utility winner from a birth-score top-K.
      // If the judged-valid retained frontier exceeds it, nothing is selected.
      if (eligible.length > u.candidateLimit) {
        utilityStage = {
          corpusId: u.corpusId,
          corpusSha256: u.corpusSha256,
          complete: false,
          eligibleCandidates: eligible.length,
          frontierComplete: false,
          evaluatedCandidates: 0,
          verifierChecks: 0,
          candidateLimit: u.candidateLimit,
          observations: [],
          refusal: `development utility frontier has ${eligible.length} valid candidates, exceeding candidateLimit=${u.candidateLimit}; a birth-score-truncated utility winner is not authoritative`,
        };
        return {
          status: 'UTILITY-INCOMPLETE',
          uniqueValues: values.length,
          uniqueCandidates: candidates.length,
          z3Checks,
          board,
          substrateReads,
          utilityStage,
          watch: { poolSize: pool.length, depth1Values: depth1Count, depth2Programs, depth2Values: values.length },
          note: utilityStage.refusal!,
        };
      }
      let verifierChecks = 0;
      let complete = true;
      const observations: Array<ForwardUtilityStage['observations'][number]> = [];
      for (const cand of eligible) {
        const solvedProblemIds: string[] = [];
        let applicabilityCount = 0;
        for (const problem of u.problems) {
          const produced = interpretEq(cand.prog, problem.premises);
          if (!produced || printEquation(produced) !== printEquation(problem.goal)) continue;
          applicabilityCount++;
          if (verifierChecks >= u.verifierBudget) {
            complete = false;
            break;
          }
          verifierChecks++;
          if (await this.sound(problem.premises, problem.goal, cand.birthRegime)) {
            solvedProblemIds.push(problem.id);
          }
        }
        cand.utilitySolvedProblemIds = solvedProblemIds;
        cand.utilityScore = u.problems.length > 0 ? solvedProblemIds.length / u.problems.length : 0;
        observations.push({
          prog: progEqToString(cand.prog),
          solvedProblemIds: solvedProblemIds.slice(),
          applicabilityCount,
          utilityScore: cand.utilityScore,
        });
        if (!complete) break;
      }
      for (const row of board) {
        const observed = observations.find((o) => o.prog === row.prog);
        if (observed) {
          row.utilityScore = observed.utilityScore;
          row.utilitySolvedProblemIds = observed.solvedProblemIds.slice();
        }
      }
      utilityStage = {
        corpusId: u.corpusId,
        corpusSha256: u.corpusSha256,
        complete,
        eligibleCandidates: eligible.length,
        frontierComplete: true,
        evaluatedCandidates: observations.length,
        verifierChecks,
        candidateLimit: u.candidateLimit,
        observations,
        ...(!complete ? { refusal: 'development utility verifier budget exhausted before the declared frontier was evaluated' } : {}),
      };
      if (!complete) {
        return {
          status: 'UTILITY-INCOMPLETE',
          uniqueValues: values.length,
          uniqueCandidates: candidates.length,
          z3Checks,
          board,
          substrateReads,
          utilityStage,
          watch: { poolSize: pool.length, depth1Values: depth1Count, depth2Programs, depth2Values: values.length },
          note: utilityStage.refusal!,
        };
      }
      const utilityRanked = eligible
        .filter((c) => c.utilityScore !== undefined)
        .sort((a, b) => (b.utilityScore ?? 0) - (a.utilityScore ?? 0)
          || (b.score ?? 0) - (a.score ?? 0)
          || (progEqToString(a.prog) < progEqToString(b.prog) ? -1 : 1));
      if (utilityRanked.length === 0 || (utilityRanked[0].utilityScore ?? 0) <= 0) {
        return {
          status: 'NO-DEVELOPMENT-UTILITY',
          uniqueValues: values.length,
          uniqueCandidates: candidates.length,
          z3Checks,
          board,
          substrateReads,
          utilityStage,
          watch: { poolSize: pool.length, depth1Values: depth1Count, depth2Programs, depth2Values: values.length },
          note: 'valid birth-pose alternatives exist, but none solved a declared development-utility problem',
        };
      }
      best = utilityRanked[0];
    }

    // 6. EUCE fitness gate. Unknown signals stay unknown; measured zero stays
    // zero. Deterministic judge calls are the available cost measurement.
    const res = this.euce.evaluate({
      generalizationScore: best.crossN!,
      verifierConfidence: 1.0,
      contradictionEntropy: null,
      stabilityScore: null,
      noveltyImpact: best.structNovelty,
      cost: { enumerationSteps: z3Checks, timeMs: null },
    });

    return {
      status: res.allow ? 'SELECTED' : 'REJECTED-BY-EUCE',
      winner: best,
      euceAllow: res.allow,
      euceScore: res.score,
      euceExplorationRescue: res.explorationRescue,
      euceSelectionMode: res.allow
        ? (res.explorationRescue ? 'exploration-rescue' : 'threshold')
        : 'rejected',
      uniqueValues: values.length, uniqueCandidates: candidates.length, z3Checks, board, substrateReads,
      ...(utilityStage ? { utilityStage } : {}),
      watch: { poolSize: pool.length, depth1Values: depth1Count, depth2Programs, depth2Values: values.length },
      note: res.allow
        ? `selected ${printEquation(best.eq)} via ${progEqToString(best.prog)} (crossN=${best.crossN}, never named in any goal)`
        : `EUCE rejected ${printEquation(best.eq)} at score ${res.score.toFixed(3)}; valid alternatives remain on the board but none is selected`,
    };
  }

  private row(c: ForwardCandidate) {
    return {
      out: printEquation(c.eq),
      prog: progEqToString(c.prog),
      program: structuredClone(c.prog),
      preScore: +c.preScore.toFixed(3),
      sound: !!c.sound, crossN: c.crossN ?? 0, score: +(c.score ?? 0).toFixed(3),
      deOpac: c.deOpac,   // additive (Codex claim-guard input: claim-bearing needs crossN=1 AND deOpac=1)
      circular: c.circular ?? false,   // claim guard: circular candidates are never claim-bearing
      birthRegime: c.birthRegime,      // QA-M0-009: recorded provenance — novelty attribution reads this, not a default
      ...(c.substrateIds && c.substrateIds.length > 0 ? { substrateIds: c.substrateIds.slice() } : {}),
      ...(this.lastRegimeRefusal !== null && c.sound === false ? { regimeRefusal: this.lastRegimeRefusal } : {}),
    };
  }
}
