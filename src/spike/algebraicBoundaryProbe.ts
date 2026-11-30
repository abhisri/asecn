// spike/algebraicBoundaryProbe.ts — THE THIRD AXIS: ALGEBRAIC-OBJECT BOUNDARY
// PROBE (R1/R2 full-loop follow-up, 2026-07-09, Fable 5). SPIKE-BRANCH-ONLY ·
// NO_HEADLINE.
//
// WHAT THIS CLOSES (the "axis-vocabulary generality" edge, detection half):
// the staged-rung architecture is axis-string-generic, but the compound-sort
// grid certified only {sign, denominator} on the LINEAR fragment. This probe
// certifies a THIRD axis — 'algebraic' — on the smallest honest nonlinear
// fragment: poses of the exact shape u·u = d (integer d), where the linear
// classifiers rightly refuse (an LRA witness may be irrational — their
// stated fail-closed line).
//
// THE CERTIFICATE (same discipline: ∃-queries judge-side, models never read):
//   integer side — Z3 ∃ u ∈ ℤ : u·u = d  (ground-bounded NIA; Z3 decides the
//                  perfect-square question);
//   real side    — Z3 ∃ u ∈ ℝ : u·u = d  (NRA — decidable for polynomial
//                  arithmetic).
// HONESTY BRIDGE (the module's rational-coincidence note, the exact style of
// classifyWiderSort's LRA note): for MONIC u·u = d with integer d, any
// RATIONAL solution p/q in lowest terms forces q² | 1, i.e. q = 1 — a
// rational root must be an INTEGER (rational-root theorem, monic case). So
// integer-∃ UNSAT certifies rational-∃ UNSAT on this fragment, and
//   integer/rational ∃ UNSAT ∧ real ∃ SAT
// certifies: the required object lies OUTSIDE the composed signed-rational
// sort — an ALGEBRAIC object is demanded. The certificate never speaks
// outside the monic u·u = d shape (fail-closed guards below).
//
// THE RUNG HALF IS DELIBERATELY NOT BUILT (stated, not hidden): reconstructing
// an 'algebraic' rung to eligibility needs a held-out ground truth for
// algebraic objects, and NO such machinery exists in this repository (no
// algebraic-number representation, no symbolic-root arithmetic). Bounded p/q
// enumeration cannot enumerate irrationals. The honest terminus for this
// family is therefore the R2 DOSSIER (proposal-only, director-gated):
// registry.lookup('algebraic') misses → NEW-RUNG-REQUIRED → routeOf sends
// the family to 'dossier'. A director-designed representation must exist
// before the rung's wall → frame → reconstruct loop can run — exactly the
// governance shape the loop is built around.

import { MathExpr, MathEquation, freeVars, printEquation } from '../domains/math0/ast';
import { observeWallsAsync } from '../core/audit/wallLedger';
import { CompoundSortJudge } from './compoundSortClassifier';

export interface AlgebraicCertificate {
  kind: 'algebraic-existential-certificate';
  /** ∃ u ∈ ℤ : u·u = d — UNSAT; by the monic rational-root bridge this
   *  certifies rational-∃ UNSAT too (the module honesty note). */
  integerUNSAT: true;
  /** ∃ u ∈ ℝ : u·u = d — SAT (Z3 NRA). */
  realSAT: true;
  axis: 'algebraic';
  radicand: number;
}

export type AlgebraicProbeOutcome =
  | { status: 'IN-SORT-SOLVABLE'; note: string }
  | {
      status: 'BLOCKED-algebraic-object-required';
      wallEvent: {
        event: 'ALGEBRAIC_OBJECT_REQUIRED';
        problem: string;
        closure: 'signed-rational';
        attempted: string;
        verifierStatus: string;
        witness: AlgebraicCertificate;
        note: string;
      };
    }
  | { status: 'REJECTED-invalid'; note: string }
  | { status: 'UNKNOWN-verifier'; note: string };

/** Structural guard: exactly the shape u·u = d (or d = u·u), same variable on
 *  both mul sides, d an integer constant. Anything else → null (fail-closed —
 *  the certificate never speaks outside its fragment). */
function parseSquareShape(eq: MathEquation): { name: string; d: number } | null {
  const asMulVarVar = (e: MathExpr): string | null =>
    e.kind === 'mul' && e.left.kind === 'var' && e.right.kind === 'var' && e.left.name === e.right.name
      ? e.left.name : null;
  const asInt = (e: MathExpr): number | null =>
    e.kind === 'const' && Number.isFinite(e.value) && Number.isInteger(e.value) ? e.value : null;
  const l = asMulVarVar(eq.left); const rd = asInt(eq.right);
  if (l !== null && rd !== null) return { name: l, d: rd };
  const r = asMulVarVar(eq.right); const ld = asInt(eq.left);
  if (r !== null && ld !== null) return { name: r, d: ld };
  return null;
}

async function probeAlgebraicBoundaryInner(
  eq: MathEquation,
  judge: CompoundSortJudge,
): Promise<AlgebraicProbeOutcome> {
  const unknowns = freeVars(eq);
  const problem = printEquation(eq);
  if (unknowns.length !== 1) {
    return { status: 'UNKNOWN-verifier', note: `algebraic probe admits exactly one unknown (got ${unknowns.length}) — fail-closed` };
  }
  const shape = parseSquareShape(eq);
  if (shape === null) {
    return { status: 'UNKNOWN-verifier', note: 'pose is not the monic square shape u·u = d — outside this probe\'s honest fragment (the rational-root bridge holds only there); fail-closed' };
  }

  // Integer side (Z3 NIA on the ground-bounded square shape).
  const zInt = await judge.existsInCell(eq, 'integer', false);
  if (zInt === 'unknown') return { status: 'UNKNOWN-verifier', note: 'Z3 unknown on the integer ∃-certificate' };
  if (zInt === 'sat') {
    return { status: 'IN-SORT-SOLVABLE', note: 'an integer object squares to the radicand — the composed signed-rational sort already answers (witness search is a solver\'s job, not this probe\'s)' };
  }
  // Real side (Z3 NRA).
  const zReal = await judge.existsInCell(eq, 'rational', false);   // Z3 Real sort = ℝ; on THIS fragment the witness may be irrational — that is the point
  if (zReal === 'unknown') return { status: 'UNKNOWN-verifier', note: 'Z3 unknown on the real ∃-certificate' };
  if (zReal === 'unsat') {
    return { status: 'REJECTED-invalid', note: 'no real object squares to the radicand (negative radicand) — genuinely unsolvable in the real sort; not a boundary this ladder can pose' };
  }
  return {
    status: 'BLOCKED-algebraic-object-required',
    wallEvent: {
      event: 'ALGEBRAIC_OBJECT_REQUIRED',
      problem,
      closure: 'signed-rational',
      attempted: 'integer ∃-certificate (Z3 NIA) + real ∃-certificate (Z3 NRA) on the monic square fragment',
      verifierStatus: 'Z3: integer ∃ UNSAT (⇒ rational ∃ UNSAT by the monic rational-root bridge, in-module note); real ∃ SAT — models never read as answers',
      witness: {
        kind: 'algebraic-existential-certificate',
        integerUNSAT: true,
        realSAT: true,
        axis: 'algebraic',
        radicand: shape.d,
      },
      note: `no object of the signed-rational sort satisfies ${problem} (monic rational-root bridge), but a real object does — the required object is ALGEBRAIC, outside every staged axis; reconstruction is blocked on a director-designed representation (no held-out ground truth for algebraic objects exists in this repository)`,
    },
  };
}

/** C6-E2 observe-only export wrap — algebraic walls are REAL recorded events. */
export const probeAlgebraicBoundary = observeWallsAsync('math0', 'spike-algebraic-probe', probeAlgebraicBoundaryInner);
