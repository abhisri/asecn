// spike/stagedRungRegistry.ts — DEPENDENCY-STAGING REGISTRY (R1/R2 full-loop
// build, 2026-07-09, Fable 5). SPIKE-BRANCH-ONLY · NO_HEADLINE.
// Design: src/spine/R1R2_FULL_LOOP_DESIGN.md §D3 — read it first.
//
// THE STAGE-4 MACHINERY the OI-117 Stage-2 falsifier found absent: a place
// where a rung reconstructed to graduation-ELIGIBILITY is registered so the
// NEXT demand can route THROUGH it as a verified prerequisite — the chain
// compounds instead of each rung reconstructing in isolation.
//
// WHAT STAGING IS NOT (governance, load-bearing):
//  - NOT an install. The registry never touches a closure, never grants a
//    solver, never widens any universe. Domain classify outcomes are
//    byte-identical with the registry full or empty.
//  - NOT an eligibility source. stage() re-reads the holding zone's OWN
//    graduationEligible() at staging time (fail-closed): a property that is
//    not currently eligible in the zone can never stage, whatever the caller
//    asserts. The registry stores decoupled snapshots, never live references.
//  - NOT an actuator. There is no unlock / install / promote / graduate /
//    grant method here (the holding-zone discipline; the PoC greps for it).
//    Consumers are the RESPONDER layer (routing: which intermediates are
//    already covered) and the report surface.
//
// THE CONSUMPTION LEDGER: every time a staged rung is used as a prerequisite
// (by a compound case, by a cross-domain demand), consume() records the edge
// {rung, consumer, provenance}. "Gain N enabled gain N+1" thereby becomes an
// auditable record, not a narrative.

import { CaseHoldingZone } from './caseHoldingZone';

export interface StagedRung {
  readonly rungId: string;
  /** The capability axis this rung covers (opaque string; e.g. 'sign',
   *  'denominator'). Axis vocabulary is the DETECTOR's, copied through the
   *  recorded evidence — the registry never invents semantics. */
  readonly axis: string;
  /** Where the rung earned eligibility. */
  readonly zoneId: string;
  readonly propertyIds: ReadonlyArray<string>;
  /** The boundary events the rung was reconstructed from (content keys). */
  readonly provenance: ReadonlyArray<string>;
  /** Snapshot of the zone's eligibility reasons at staging time (audit). */
  readonly eligibilityEvidence: ReadonlyArray<{ propertyId: string; reason: string }>;
  readonly stagedAt: string;      // ISO-8601
  readonly note: string;
}

export interface ConsumptionEdge {
  readonly rungId: string;
  readonly axis: string;
  /** What consumed the staged rung as a prerequisite (audit description). */
  readonly consumer: string;
  /** Provenance identifiers of the consuming side (record ids or content
   *  keys — whatever vocabulary the consuming evidence carries). */
  readonly provenance: ReadonlyArray<string>;
  readonly consumedAt: string;    // ISO-8601
}

export type StageResult =
  | { staged: true; rungId: string }
  | { staged: false; refusal: string };

export class StagedRungRegistry {
  private readonly rungs = new Map<string, StagedRung>();      // by axis
  private readonly consumptions: ConsumptionEdge[] = [];
  private idCounter = 0;

  /**
   * Stage a reconstructed rung. FAIL-CLOSED ELIGIBILITY GATE: every named
   * property must be in the zone's OWN current graduationEligible() list —
   * the zone remains the single source of eligibility truth; the registry
   * cannot be talked into staging a held/rejected/ineligible property.
   * One rung per axis (a second staging on a covered axis is refused —
   * re-staging semantics are a later build's concern, stated not built).
   */
  public stage(input: {
    zone: CaseHoldingZone;
    zoneId: string;
    propertyIds: string[];
    axis: string;
    provenance: string[];
    note: string;
  }): StageResult {
    if (input.propertyIds.length === 0) {
      return { staged: false, refusal: 'no properties named — nothing to stage' };
    }
    if (this.rungs.has(input.axis)) {
      return { staged: false, refusal: `axis '${input.axis}' already staged (re-staging is out of scope, fail-closed)` };
    }
    // The zone is the eligibility authority — re-read it NOW.
    const eligibleNow = input.zone.graduationEligible(input.zoneId);
    const eligibleIds = new Set(eligibleNow.map((s) => s.propertyId));
    const missing = input.propertyIds.filter((id) => !eligibleIds.has(id));
    if (missing.length > 0) {
      return { staged: false, refusal: `not graduation-eligible in the zone right now: [${missing.join(', ')}] — staging refused (fail-closed)` };
    }
    if (input.provenance.length === 0) {
      return { staged: false, refusal: 'empty provenance — a staged rung must carry the boundary events it was reconstructed from' };
    }
    const rungId = `SR_${++this.idCounter}`;
    const rung: StagedRung = {
      rungId,
      axis: input.axis,
      zoneId: input.zoneId,
      propertyIds: [...input.propertyIds],
      provenance: [...input.provenance],
      eligibilityEvidence: eligibleNow
        .filter((s) => input.propertyIds.includes(s.propertyId))
        .map((s) => ({ propertyId: s.propertyId, reason: s.reason })),
      stagedAt: new Date().toISOString(),
      note: input.note,
    };
    this.rungs.set(input.axis, Object.freeze(rung));
    return { staged: true, rungId };
  }

  /** The routing lookup: is this axis covered by a staged rung? */
  public lookup(axis: string): StagedRung | null {
    return this.rungs.get(axis) ?? null;
  }

  /** Record a consumption edge — a staged rung used as a prerequisite.
   *  Unknown rung ids fail loud (an edge to nothing is a report corruption). */
  public consume(rungId: string, consumer: string, provenance: string[]): ConsumptionEdge {
    const rung = [...this.rungs.values()].find((r) => r.rungId === rungId);
    if (!rung) throw new Error(`stagedRungRegistry: unknown rung ${rungId} (fail-loud)`);
    const edge: ConsumptionEdge = Object.freeze({
      rungId,
      axis: rung.axis,
      consumer,
      provenance: [...provenance],
      consumedAt: new Date().toISOString(),
    });
    this.consumptions.push(edge);
    return edge;
  }

  /** Read-only view; decoupled clones (the F2 discipline). */
  public getSnapshot(): { rungs: StagedRung[]; consumptions: ConsumptionEdge[] } {
    return {
      rungs: [...this.rungs.values()].map((r) => structuredClone(r) as StagedRung),
      consumptions: this.consumptions.map((c) => structuredClone(c) as ConsumptionEdge),
    };
  }
}
