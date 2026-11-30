// spike/gametheoryMixedBoundary.ts — MIXED-STRATEGY OBJECT BOUNDARY CERTIFIER
// (R1/R2 full-loop build, 2026-07-09, Fable 5). SPIKE-BRANCH-ONLY · NO_HEADLINE.
// Design: src/spine/R1R2_FULL_LOOP_DESIGN.md §D5 — read it first.
//
// THE CROSS-DOMAIN LEG: a 2×2 game with no pure equilibrium demands strategy
// objects OUTSIDE the pure sort — interior probabilities, which are
// NON-INTEGER RATIONALS (no integer lies strictly between 0 and 1; the axis
// assignment is structural, not empirical). That is the SAME object family
// as the math0 denominator rung: a capability staged from math0 boundary
// events is consumable by a gametheory demand — reuse of a staged rung
// across domains, through the shared spine.
//
// WHAT THIS CERTIFIER IS (and is not):
//  - The exact discipline of the math0 sort certifiers, transposed: two Z3
//    ∃-queries over the pose's OWN payoff material —
//      pure ∃:  disjunction over the four pure profiles of both players'
//               best-response conditions (definitional, G2/G3B-level
//               knowledge — pre-G5) → UNSAT = no pure equilibrium;
//      mixed ∃: 0 < p < 1 ∧ 0 < q < 1 ∧ row indifference ∧ column
//               indifference over LRA → SAT = an interior profile exists.
//    Models are NEVER read — the probability objects arrive ONLY from the
//    held-out G5 rung at scoring time, exactly as the ablation touched the
//    held-out closure only when scoring.
//  - HONESTY SCOPE: two players, exactly 2×2, finite integer payoffs —
//    outside that fragment the certifier refuses (fail-closed). For 2×2,
//    an interior equilibrium of a game with rational payoffs is rational
//    (linear indifference), so the LRA certificate speaks exactly as far
//    as the linear evidence does (the classifyWiderSort honesty note,
//    transposed).
//  - ADDITIVE: nothing existing calls this; G4/G5 machinery untouched.

import { NormalFormGame } from '../domains/gametheory/types';
import { observeWallsAsync } from '../core/audit/wallLedger';

export interface MixedStrategyCertificate {
  kind: 'mixed-strategy-existential-certificate';
  pureProfilesUNSAT: true;
  mixedRationalSAT: true;
  /** Structural axis assignment: interior probabilities are non-integer
   *  rationals — the denominator-axis object family. */
  axis: 'denominator';
}

export type MixedBoundaryOutcome =
  | { status: 'PURE-PROFILE-SOLVABLE'; note: string }
  | {
      status: 'BLOCKED-mixed-strategy-object-required';
      wallEvent: {
        event: 'MIXED_STRATEGY_OBJECT_REQUIRED';
        problem: string;
        closure: 'pure-strategy-profiles';
        attempted: string;
        verifierStatus: string;
        witness: MixedStrategyCertificate;
        note: string;
      };
    }
  | { status: 'REJECTED-no-interior-profile'; note: string }
  | { status: 'UNKNOWN-verifier'; note: string };

export class MixedBoundaryJudge {
  private z3: any = null;
  private initialized = false;
  public z3Checks = 0;

  private async ensure(): Promise<void> {
    if (this.initialized) return;
    // @ts-ignore — z3-solver optional runtime dep (RationalJudge init pattern)
    const { init } = await import('z3-solver');
    const { Context } = await init();
    this.z3 = new Context('gametheory-mixed-boundary');
    this.initialized = true;
  }

  /** ∃ pure profile that is a mutual best response? Encoded as a ground
   *  Boolean over the four profiles (definitional BR conditions). */
  async existsPureEquilibrium(R: number[][], C: number[][]): Promise<'sat' | 'unsat' | 'unknown'> {
    await this.ensure(); this.z3Checks++;
    const z3 = this.z3;
    const I = (n: number) => z3.Int.val(n);
    const profiles: any[] = [];
    for (const i of [0, 1]) {
      for (const j of [0, 1]) {
        profiles.push(z3.And(
          I(R[i][j]).ge(I(R[1 - i][j])),   // row cannot gain by deviating
          I(C[i][j]).ge(I(C[i][1 - j])),   // column cannot gain by deviating
        ));
      }
    }
    const solver = new z3.Solver();
    solver.add(z3.Or(...profiles));
    const res = await solver.check();
    return res === 'sat' ? 'sat' : res === 'unsat' ? 'unsat' : 'unknown';
  }

  /** ∃ interior mixed profile (0<p<1, 0<q<1) satisfying both players'
   *  indifference conditions? LRA; the model is NEVER read. */
  async existsInteriorMixedProfile(R: number[][], C: number[][]): Promise<'sat' | 'unsat' | 'unknown'> {
    await this.ensure(); this.z3Checks++;
    const z3 = this.z3;
    const Rv = (n: number) => z3.Real.val(n);
    const p = z3.Real.const('p');   // row's probability on action 0
    const q = z3.Real.const('q');   // column's probability on action 0
    const solver = new z3.Solver();
    solver.add(p.gt(Rv(0))); solver.add(p.lt(Rv(1)));
    solver.add(q.gt(Rv(0))); solver.add(q.lt(Rv(1)));
    // Row indifferent between its two actions under column's mix q:
    //   q·R00 + (1−q)·R01 = q·R10 + (1−q)·R11
    const one = Rv(1);
    solver.add(
      q.mul(Rv(R[0][0])).add(one.sub(q).mul(Rv(R[0][1])))
        .eq(q.mul(Rv(R[1][0])).add(one.sub(q).mul(Rv(R[1][1])))),
    );
    // Column indifferent between its two actions under row's mix p:
    //   p·C00 + (1−p)·C10 = p·C01 + (1−p)·C11
    solver.add(
      p.mul(Rv(C[0][0])).add(one.sub(p).mul(Rv(C[1][0])))
        .eq(p.mul(Rv(C[0][1])).add(one.sub(p).mul(Rv(C[1][1])))),
    );
    const res = await solver.check();
    return res === 'sat' ? 'sat' : res === 'unsat' ? 'unsat' : 'unknown';
  }
}

async function certifyMixedStrategyBoundaryInner(
  game: NormalFormGame,
  judge: MixedBoundaryJudge,
): Promise<MixedBoundaryOutcome> {
  // HONESTY SCOPE guards — exactly 2 players, exactly 2×2, finite integer payoffs.
  if (game.players.length !== 2 || game.actions.length !== 2
    || game.actions[0].length !== 2 || game.actions[1].length !== 2) {
    return { status: 'UNKNOWN-verifier', note: 'mixed-boundary certifier admits exactly 2×2 two-player games — fail-closed' };
  }
  const R: number[][] = [[0, 0], [0, 0]];
  const C: number[][] = [[0, 0], [0, 0]];
  for (const i of [0, 1]) {
    for (const j of [0, 1]) {
      const cell = game.table[i]?.[j];
      if (!cell || !Number.isFinite(cell.p0) || !Number.isInteger(cell.p0)
        || !Number.isFinite(cell.p1) || !Number.isInteger(cell.p1)) {
        return { status: 'UNKNOWN-verifier', note: 'malformed or non-integer payoff cell — fail-closed' };
      }
      R[i][j] = cell.p0;
      C[i][j] = cell.p1;
    }
  }

  const pure = await judge.existsPureEquilibrium(R, C);
  if (pure === 'unknown') return { status: 'UNKNOWN-verifier', note: 'Z3 unknown on the pure-profile ∃-certificate' };
  if (pure === 'sat') {
    return { status: 'PURE-PROFILE-SOLVABLE', note: 'a pure profile is a mutual best response — no object boundary here (finding it is the pure rungs\' job, not this certifier\'s)' };
  }
  const mixed = await judge.existsInteriorMixedProfile(R, C);
  if (mixed === 'unknown') return { status: 'UNKNOWN-verifier', note: 'Z3 unknown on the interior-mixed ∃-certificate' };
  if (mixed === 'unsat') {
    return { status: 'REJECTED-no-interior-profile', note: 'no interior indifference profile exists either (LRA ∃ UNSAT) — outside this certifier\'s 2×2 full-support scope, refused rather than over-claimed' };
  }
  return {
    status: 'BLOCKED-mixed-strategy-object-required',
    wallEvent: {
      event: 'MIXED_STRATEGY_OBJECT_REQUIRED',
      problem: `2x2 game [{${R[0][0]},${C[0][0]}},{${R[0][1]},${C[0][1]}};{${R[1][0]},${C[1][0]}},{${R[1][1]},${C[1][1]}}]`,
      closure: 'pure-strategy-profiles',
      attempted: 'pure-profile ∃-certificate (mutual best response over 4 profiles) + interior-mixed ∃-certificate (LRA indifference)',
      verifierStatus: 'Z3: pure ∃ UNSAT; interior-mixed ∃ (LRA) SAT — models never read as answers',
      witness: {
        kind: 'mixed-strategy-existential-certificate',
        pureProfilesUNSAT: true,
        mixedRationalSAT: true,
        axis: 'denominator',
      },
      note: 'no pure profile is an equilibrium of this game, but an interior mixed profile exists — the required '
        + 'strategy objects are probabilities strictly between 0 and 1, hence non-integer rationals: the '
        + 'denominator-axis object family',
    },
  };
}

/** C6-E2 observe-only export wrap — the mixed-strategy wall is a REAL
 *  recorded event (exact inner reference returned; exceptions propagate). */
export const certifyMixedStrategyBoundary = observeWallsAsync('gametheory', 'spike-mixed-boundary', certifyMixedStrategyBoundaryInner);
