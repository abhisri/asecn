// spike/math0AxisDecomposer.ts — THE MATH0 R1 LEG: AXIS DECOMPOSITION OF
// COMPOUND DEMANDS (R1/R2 full-loop build, 2026-07-09, Fable 5).
// SPIKE-BRANCH-ONLY · NO_HEADLINE.
// Design: src/spine/R1R2_FULL_LOOP_DESIGN.md §D4 — read it first.
//
// R1_DECOMPOSE_DESIGN.md D6 recorded the math0 generator as designed-not-
// built. This module builds it in the AXIS form the compound evidence
// supports: for a compound demand (one whose recorded certificate says the
// pose needs the CONJUNCTION of axis capabilities), propose the certified
// axis-isolating intermediates as R1 intermediate goals and route each
// against the STAGED-RUNG REGISTRY:
//
//   intermediate's axis staged   → SATISFIED-BY-STAGED-RUNG + a consumption
//                                  edge recorded (the dependency edge — the
//                                  stage-4 semantics this build adds)
//   intermediate's axis missing  → NEW-RUNG-REQUIRED, naming the demand that
//                                  would seed that rung's own wall → frame →
//                                  reconstruct loop
//
// The R1 shape, transposed: intermediate goals come from the pose's own
// material (recorded, certified at detection); every ACCEPTANCE is deferred
// to an end-to-end re-verification (held-out scoring of the compound demand
// in the composed universe — the D4 recomposition discipline); deaths and
// exhaustion are typed. The difference from classical R1: intermediates
// resolve against STAGED RUNGS (reconstructed capability) rather than
// promoted techniques.
//
// BLIND BY CONSTRUCTION (the producer's discipline, inherited):
//  - inputs are the framed demand (recorded evidence only) + the registry;
//  - no judge, no domain machinery, no import of any module that could
//    answer a demand — this module cannot solve anything, and deliberately
//    exposes no scoring path (the trusted-scorer boundary stays where it
//    is: recordHeldOutScore has ZERO responder-side callers, and this
//    module does not change that);
//  - fail-closed: a demand without certified prerequisites, or with any
//    axis unstaged, can never be reported ready for scoring.

import type { CaseDemand } from './wallForcedExtensionCase';
import { StagedRungRegistry, ConsumptionEdge } from './stagedRungRegistry';

export interface RoutedIntermediate {
  axis: string;
  /** The certified intermediate demand (opaque copy of recorded evidence). */
  intermediate: { axis: string; op: 'add' | 'mul'; operand: number; target: number };
  routing:
    | { status: 'SATISFIED-BY-STAGED-RUNG'; rungId: string; edge: ConsumptionEdge }
    | { status: 'NEW-RUNG-REQUIRED'; note: string }
    /** The axis IS staged but a sibling is not — nothing is consumed for a
     *  demand that cannot proceed (a partial chain consumes nothing). */
    | { status: 'STAGED-NOT-CONSUMED'; rungId: string; note: string };
}

export type AxisDecomposition =
  | {
      status: 'DECOMPOSED-ALL-PREREQUISITES-STAGED';
      demandKey: string;
      intermediates: RoutedIntermediate[];
      /** What "proceed" means — and does NOT mean — stated on the record. */
      note: string;
    }
  | {
      status: 'PREREQUISITE-MISSING';
      demandKey: string;
      intermediates: RoutedIntermediate[];
      missingAxes: string[];
    }
  | { status: 'NOT-A-COMPOUND-DEMAND'; demandKey: string; note: string }
  | { status: 'NO-CERTIFIED-PREREQUISITES'; demandKey: string; note: string };

const keyOf = (d: CaseDemand): string => `${d.op}|${d.coeff ?? ''}|${d.addend}|${d.target}`;

/**
 * Decompose ONE compound demand against the registry. Consumption edges are
 * recorded ONLY when the whole prerequisite set is staged (a partial chain
 * consumes nothing — routing must not leave dangling "used" marks for a
 * demand that cannot proceed).
 */
export function decomposeCompoundDemand(
  demand: CaseDemand,
  registry: StagedRungRegistry,
  consumer: string,
): AxisDecomposition {
  const demandKey = keyOf(demand);
  if (demand.op !== 'linear' || demand.axes === undefined) {
    return {
      status: 'NOT-A-COMPOUND-DEMAND',
      demandKey,
      note: 'only compound (linear-form, axis-certified) demands decompose here — single-axis demands belong to their own rung loops',
    };
  }
  const prereqs = demand.prerequisites ?? [];
  if (prereqs.length === 0 || prereqs.length !== demand.axes.length) {
    // Every certified-needed axis must carry a certified intermediate —
    // an axis whose intermediate died at detection cannot be routed.
    return {
      status: 'NO-CERTIFIED-PREREQUISITES',
      demandKey,
      note: `certified intermediates (${prereqs.length}) do not cover the certified axes (${demand.axes.length}) — fail-closed, not routable`,
    };
  }

  // Pass 1 — pure lookup (no edges yet).
  const lookups = prereqs.map((intermediate) => ({
    intermediate,
    rung: registry.lookup(intermediate.axis),
  }));
  const missingAxes = lookups.filter((l) => l.rung === null).map((l) => l.intermediate.axis);

  if (missingAxes.length > 0) {
    return {
      status: 'PREREQUISITE-MISSING',
      demandKey,
      missingAxes,
      intermediates: lookups.map(({ intermediate, rung }): RoutedIntermediate => ({
        axis: intermediate.axis,
        intermediate,
        routing: rung === null
          ? {
              status: 'NEW-RUNG-REQUIRED',
              note: `no staged rung covers axis '${intermediate.axis}' — the intermediate demand u ${intermediate.op === 'add' ? '+' : '·'} ${intermediate.operand} = ${intermediate.target} would seed that rung's own wall → frame → reconstruct loop`,
            }
          : {
              status: 'STAGED-NOT-CONSUMED',
              rungId: rung.rungId,
              note: `axis '${intermediate.axis}' is staged, but the chain is incomplete — nothing is consumed for a demand that cannot proceed`,
            },
      })),
    };
  }

  // Pass 2 — the whole set is staged: record the consumption edges.
  const intermediates: RoutedIntermediate[] = lookups.map(({ intermediate, rung }) => {
    const staged = rung!;
    const edge = registry.consume(staged.rungId, consumer, [...demand.provenance]);
    return {
      axis: intermediate.axis,
      intermediate,
      routing: { status: 'SATISFIED-BY-STAGED-RUNG', rungId: staged.rungId, edge },
    };
  });

  return {
    status: 'DECOMPOSED-ALL-PREREQUISITES-STAGED',
    demandKey,
    intermediates,
    note: 'every certified prerequisite axis is covered by a staged (graduation-eligible, director-gated) rung; '
      + 'the compound demand may proceed to HELD-OUT SCORING in the composed universe — this module decides '
      + 'routing only, never truth: acceptance belongs to the scorer and the holding zone (D4 recomposition '
      + 'discipline), and installs remain withheld everywhere',
  };
}
