// run/goldHuntRegimeDClassical.ts — RESEARCH-SPIKE / NOT-RUN1-INSTRUMENT
// (vision §C-PRE, 2026-07-11): a goal-free bounded PROGRAM SYNTHESIZER over
// a NEW 454-program composition space — this is CAPABILITY WORK, not part of
// the frozen hunt instrument, and closes NO Run-1 mechanism gate. Preserved
// runnable on the research branch with its controls; adoption would require
// its roadmap phase + independent evidence. Design:
// GOLD_HUNT_REGIME_D_EQUIVALENTS_DESIGN.md §3/§5 (as revised).
//
// THE FUNCTIONAL-EQUIVALENT SHAPE (vs the earlier wrapper): this driver
// GENERATES NEW REUSABLE PROGRAMS — bounded compositions of the primitive
// DSL's own constructors — and applies them forward over the fact state.
// CANDIDATE IDENTITY = the canonical program (never a formula); concrete
// (tuple → derived formula) applications are SIGHTINGS/evidence. The Z3
// judge validates every application (never constructs); an ALPHA-VARIANT
// recheck rejects instance-lucky programs; programs already ACTIVE in the
// supplied promoted snapshot are typed KNOWN-ACTIVE-PROGRAM (never new).
// NO goal parameter exists anywhere in this module.
//
// RANKING MEASUREMENT ONLY (vision §C-PRE: "a new selection rule is a
// protocol change" — undefined feature semantics cannot be repaired by
// dropping weight mass or a trivially satisfied threshold). The score below
// (0.5·alphaRecheck + 0.15·structNovelty + 0.1·compactness; 0.25 mass
// UNASSIGNED) is a RANKING MEASUREMENT, NOT a frozen or validated selection
// rule. EVERY row is CRITERION-INELIGIBLE ('ranked' at best — never
// 'selected') until a rule is independently validated and adopted by
// pre-execution amendment.
//
// SCIENTIFIC SCOPE (corrections, 2026-07-11): the alpha-variant recheck is a
// SPIKE-GRADE structural recheck, NOT the domain's standard cross-formula
// held-out gate; KNOWN-ACTIVE-PROGRAM is an EXACT-canonical-form comparison,
// not full known-technique/variant classification (variant classification is
// the evaluator's NON-CURRICULUM job); the CD1 demonstration is a SELF-TEST
// on a deliberately suitable structural family, not independent generality
// evidence; programs are applied over PREMISE TUPLES ONLY — there is no
// growing forward fact state in this spike.

import { ProgramInterpreter, ProgramExpr } from '../core/primitiveDSL';
import { VerificationService } from '../core/verificationService';
import { TechniqueEntry } from '../core/techniqueLibrary';
import { safeErrorText } from './goldHuntGateManifests';

export const CLASSICAL_REGIME_D_VERSION = '0.1.0-candidate';
export const RANKING_MEASUREMENT_ID = 'regime-d-ranking-measurement-v0 (proposed-unvalidated)';
export const SELECTION_RULE_ID = RANKING_MEASUREMENT_ID;   // back-compat alias — NOT a validated rule

export interface ClassicalRegimeDOpts {
  maxPrograms?: number;      // enumeration window (default 128)
  maxTuplesPerProgram?: number; // application budget per program (default 12)
  z3Budget?: number;         // judge budget (default 120 — mirrors Batch-1's cap role)
  // (maxPasses REMOVED 2026-07-11 — it was declared but unused; this spike
  //  applies programs over premise tuples only, with NO growing fact state.)
}

export interface ClassicalProgramCandidate {
  programPrint: string;      // canonical program (THE identity)
  arity: 1 | 2;
  /** strata: 'ranked' is the TOP stratum — criterion-INELIGIBLE by design
   *  (no validated selection rule exists; vision §C-PRE). */
  stratum: 'generated' | 'judge-accepted' | 'ranked';
  known: boolean;            // equals an ACTIVE program in the supplied snapshot
  reasons: string[];         // typed reasons for every non-selected row
  features: { alphaRecheck: number; structNovelty: number; compactnessNorm: number; rankScore: number };
  applications: Array<{ tuple: string[]; derived: string; sound: boolean; recheckSound?: boolean }>;
  soundApplications: number;
}

export interface ClassicalRegimeDOutcome {
  status: 'COMPLETED';
  board: ClassicalProgramCandidate[];     // FULL board — every stratum retained
  generated: number; judgeAccepted: number; ranked: number;
  z3Checks: number;
  budgets: Required<ClassicalRegimeDOpts>;
  seedOffset: number;
}

// ── canonical program print (rename-free by construction: input indices only) ──
export function programPrint(p: ProgramExpr): string {
  const e = p as unknown as { op: string } & Record<string, any>;
  switch (e.op) {
    case 'INPUT_REF': return `in${e.index}`;
    case 'EXTRACT_CONSEQUENT': return `consequent(in${e.from.inputIndex})`;
    case 'EXTRACT_ANTECEDENT': return `antecedent(in${e.from.inputIndex})`;
    case 'EXTRACT_LEFT': return `left(in${e.from.inputIndex})`;
    case 'EXTRACT_RIGHT': return `right(in${e.from.inputIndex})`;
    case 'EXTRACT_INNER': return `inner(in${e.from.inputIndex})`;
    case 'NEGATE': return `neg(${programPrint(e.target)})`;
    case 'BUILD_IMPLICATION': return `impl(${programPrint(e.left)},${programPrint(e.right)})`;
    case 'BUILD_DISJUNCTION': return `disj(${programPrint(e.left)},${programPrint(e.right)})`;
    case 'BUILD_CONJUNCTION': return `conj(${programPrint(e.left)},${programPrint(e.right)})`;
    default: return `op:${e.op}`;
  }
}
const nodeCount = (p: ProgramExpr): number => {
  const e = p as unknown as { op: string } & Record<string, any>;
  switch (e.op) {
    case 'INPUT_REF': return 1;
    case 'NEGATE': return 1 + nodeCount(e.target);
    case 'BUILD_IMPLICATION': case 'BUILD_DISJUNCTION': case 'BUILD_CONJUNCTION':
      return 1 + nodeCount(e.left) + nodeCount(e.right);
    default: return 1;   // destructors carry an InputRef leaf
  }
};
const inputArity = (p: ProgramExpr): 1 | 2 => (programPrint(p).includes('in1') ? 2 : 1);

// ── the goal-free enumeration space (deterministic; DSL's own vocabulary) ─────
function enumerationSpace(): ProgramExpr[] {
  const inputRef = (i: number): ProgramExpr => ({ op: 'INPUT_REF', index: i } as ProgramExpr);
  const destructors: ProgramExpr[] = [];
  for (const i of [0, 1]) {
    for (const op of ['EXTRACT_CONSEQUENT', 'EXTRACT_ANTECEDENT', 'EXTRACT_LEFT', 'EXTRACT_RIGHT', 'EXTRACT_INNER']) {
      destructors.push({ op, from: { inputIndex: i } } as unknown as ProgramExpr);
    }
  }
  const atoms: ProgramExpr[] = [inputRef(0), inputRef(1), ...destructors];
  const space: ProgramExpr[] = [];
  // unary layer: destructors + negations of atoms
  space.push(...destructors);
  for (const a of atoms) space.push({ op: 'NEGATE', target: a } as ProgramExpr);
  // constructor layer: ordered pairs over the atom set (depth ≤ 2)
  for (const op of ['BUILD_IMPLICATION', 'BUILD_DISJUNCTION', 'BUILD_CONJUNCTION']) {
    for (const l of atoms) for (const r of atoms) {
      space.push({ op, left: l, right: r } as unknown as ProgramExpr);
    }
  }
  return space;   // 10 + 12 + 3·12·12 = 454 programs, fixed deterministic order
}

// alpha-variant renaming for the cross-formula recheck: consistent atom
// permutation over single-letter atoms (structure preserved exactly).
const RENAME: Record<string, string> = { a: 'p', b: 'q', c: 'r', d: 's', e: 't', f: 'u', p: 'a', q: 'b', r: 'c', s: 'd', t: 'e', u: 'f', m: 'x', n: 'y', x: 'm', y: 'n', z: 'w', w: 'z' };
export const alphaRename = (formula: string): string =>
  formula.replace(/[a-z]/g, (ch) => RENAME[ch] ?? ch);

/** THE DRIVER. NO goal parameter — that is the whole point. */
export async function discoverClassicalPrograms(args: {
  premises: string[];
  seed: number;
  promotedSnapshot: ReadonlyArray<TechniqueEntry>;
  verification: VerificationService;
  opts?: ClassicalRegimeDOpts;
}): Promise<ClassicalRegimeDOutcome> {
  const budgets: Required<ClassicalRegimeDOpts> = {
    maxPrograms: args.opts?.maxPrograms ?? 128,
    maxTuplesPerProgram: args.opts?.maxTuplesPerProgram ?? 12,
    z3Budget: args.opts?.z3Budget ?? 120,
  };
  const interpreter = new ProgramInterpreter();
  const space = enumerationSpace();
  // SEED (meaningful + deterministic, budget-neutral): rotates the starting
  // offset of the enumeration window — different seeds explore different
  // legal regions of the SAME space under the SAME budgets and rules.
  const seedOffset = ((args.seed % space.length) + space.length) % space.length;
  const window: ProgramExpr[] = [];
  for (let k = 0; k < Math.min(budgets.maxPrograms, space.length); k++) {
    window.push(space[(seedOffset + k) % space.length]);
  }
  const knownPrints = new Set(
    args.promotedSnapshot
      .filter((t) => t.status === 'active' && t.technique.program !== undefined)
      .map((t) => programPrint(t.technique.program!)),
  );

  let z3Checks = 0;
  const judge = async (tuple: string[], derived: string): Promise<boolean | null> => {
    if (z3Checks >= budgets.z3Budget) return null;   // typed budget exhaustion, never silent
    z3Checks++;
    try {
      const v = await args.verification.verifyDerivation({ premises: tuple, conclusion: derived });
      return v.valid === true;
    } catch (e) { void safeErrorText(e); return false; }
  };

  // PREMISE TUPLES ONLY — no growing fact state in this spike (corrected doc).
  const board: ClassicalProgramCandidate[] = [];
  const facts: string[] = [...args.premises];
  for (const prog of window) {
    const print = programPrint(prog);
    const arity = inputArity(prog);
    const cand: ClassicalProgramCandidate = {
      programPrint: print, arity, stratum: 'generated', known: knownPrints.has(print),
      reasons: [], features: { alphaRecheck: 0, structNovelty: 0, compactnessNorm: 0, rankScore: 0 },
      applications: [], soundApplications: 0,
    };
    board.push(cand);
    const tuples: string[][] = arity === 1
      ? facts.map((f) => [f])
      : facts.flatMap((a) => facts.map((b) => [a, b])).filter(([a, b]) => a !== b);
    let recheckSoundCount = 0; let recheckTried = 0;
    for (const tuple of tuples.slice(0, budgets.maxTuplesPerProgram)) {
      let derived: string | null = null;
      try { derived = interpreter.execute(prog, tuple); } catch { derived = null; }
      if (!derived || tuple.includes(derived)) continue;            // inapplicable / trivial echo
      const sound = await judge(tuple, derived);
      if (sound === null) { cand.reasons.push('Z3-BUDGET-EXHAUSTED: remaining applications unjudged (typed)'); break; }
      const app: ClassicalProgramCandidate['applications'][number] = { tuple, derived, sound };
      if (sound) {
        cand.soundApplications++;
        // ALPHA-VARIANT RECHECK (cross-formula): rename the tuple
        // consistently, re-run the SAME program, re-judge. Instance-lucky
        // programs die here.
        const renamedTuple = tuple.map(alphaRename);
        let renamedDerived: string | null = null;
        try { renamedDerived = interpreter.execute(prog, renamedTuple); } catch { renamedDerived = null; }
        recheckTried++;
        if (renamedDerived !== null) {
          const rSound = await judge(renamedTuple, renamedDerived);
          app.recheckSound = rSound === true;
          if (rSound === true) recheckSoundCount++;
        } else { app.recheckSound = false; }
      }
      cand.applications.push(app);
    }
    // strata + features + the declared selection rule
    if (cand.soundApplications > 0) {
      cand.stratum = 'judge-accepted';
      const alphaOk = recheckTried > 0 ? recheckSoundCount / recheckTried : 0;
      const outputs = cand.applications.filter((x) => x.sound).map((x) => x.derived);
      const novel = outputs.some((o) => !facts.some((f) => o === f))
        && String((prog as { op: string }).op).startsWith('BUILD_') ? 1 : 0;   // constructs structure beyond projections
      const compact = 1 / (1 + nodeCount(prog));
      const rankScore = 0.5 * alphaOk + 0.15 * novel + 0.1 * compact;   // RANKING MEASUREMENT only (0.25 mass unassigned)
      cand.features = { alphaRecheck: alphaOk, structNovelty: novel, compactnessNorm: compact, rankScore };
      if (cand.known) {
        cand.reasons.push('KNOWN-ACTIVE-PROGRAM (exact-canonical-form comparison only — variant classification is the evaluator\'s NON-CURRICULUM job): equals an active program in the supplied snapshot');
      } else if (alphaOk <= 0) {
        cand.reasons.push('REJECTED-ALPHA-RECHECK (spike-grade structural recheck; NOT the standard cross-formula held-out gate): sound on instance(s) but failed under consistent renaming');
      } else {
        cand.stratum = 'ranked';
        cand.reasons.push('CRITERION-INELIGIBLE: ranked under a ranking MEASUREMENT, not a validated selection rule (vision §C-PRE — adoption requires independent validation + pre-execution amendment)');
      }
    } else {
      cand.reasons.push(cand.applications.length === 0
        ? 'INAPPLICABLE: no premise tuple matched the program shape'
        : 'NOT-JUDGE-ACCEPTED: every applicable derivation judged unsound');
    }
  }
  return {
    status: 'COMPLETED', board,
    generated: board.length,
    judgeAccepted: board.filter((c) => c.stratum !== 'generated').length,
    ranked: board.filter((c) => c.stratum === 'ranked').length,
    z3Checks, budgets, seedOffset,
  };
}
