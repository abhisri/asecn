// spike/math0ObjectFamilyResponder.ts — OBJECT-FAMILY DOSSIER RESPONDER
// (R1/R2 moonshot delta, 2026-07-09, Fable 5). SPIKE-BRANCH-ONLY · NO_HEADLINE.
//
// WHAT THIS IS: R2's response surface for OBJECT-DEMANDING boundary families
// (math0 sort walls + the gametheory strategy-object wall), enriched with the
// one thing the generic dossier could not say: WHERE THE FAMILY STANDS
// RELATIVE TO THE STAGED-RUNG REGISTRY. For each axis the family's own
// recorded certificates name, the dossier now reports either
//   SATISFIED-BY-STAGED-RUNG (rung id + its eligibility zone + provenance
//   count — the director sees that the prerequisite is already a
//   reconstructed, eligibility-gated rung), or
//   NEW-RUNG-REQUIRED (no staged rung covers the axis — that rung's own
//   wall → frame → reconstruct loop, or a director-designed representation,
//   must come first).
//
// WHAT THIS IS NOT (claim discipline, load-bearing):
//  - NOT practice generation. Object walls are representation-shaped a
//    priori: the ZPD band moves a search/technique edge; it cannot invent
//    objects. practiceApplicability says so explicitly on every dossier.
//  - NOT routing/consumption. This responder only LOOKS UP the registry
//    (read-only); consumption edges belong to the axis decomposer at
//    routing time. A report must not leave "used" marks.
//  - NOT scoring. No held-out-score ingress is called from here (grep-pinned
//    by the OI-116 controls C7); no judge, no domain machinery is imported.
//  - NOT a lever. Proposal-only output; the director decides.
//
// BLIND BY CONSTRUCTION: inputs are recorded events + the registry. Axis
// names are copied opaquely from the records' own witness fields
// (axesNeeded / axis); a family whose records carry no axis vocabulary is
// reported 'axis-untyped-legacy-family' — never guessed.

import { WallRecord, canonicalKey as recordContentKey } from '../core/audit/wallLedger';
import { detectFamilies, routeOf } from '../spine/r2PracticeResponder';
import { StagedRungRegistry } from './stagedRungRegistry';

export interface AxisCrossReference {
  axis: string;
  routing: 'SATISFIED-BY-STAGED-RUNG' | 'NEW-RUNG-REQUIRED';
  /** Present exactly when routing is SATISFIED-BY-STAGED-RUNG. */
  stagedRung?: { rungId: string; zoneId: string; provenanceCount: number };
}

export interface ObjectFamilyDossier {
  status: 'NEW-OBJECT-PROPOSED';
  familyKey: string;
  domain: string;
  wallType: string;
  witnesses: string[];                     // content keys of the family's records
  /** Registry cross-reference per recorded axis; or the typed legacy marker. */
  axes: AxisCrossReference[] | 'axis-untyped-legacy-family';
  practiceApplicability: 'inapplicable-representation-shaped';
  practiceRationale: string;
  proposal: string;                        // director-directed; PROPOSAL, never a verdict
}

export interface ObjectFamilyResponse {
  dossiers: ObjectFamilyDossier[];
  /** Families seen but NOT responded to here (route ≠ dossier) — typed, so
   *  nothing is silently dropped. */
  skipped: Array<{ familyKey: string; route: string }>;
}

/** Opaque axis extraction from one record's witness: axesNeeded (string[])
 *  or axis (string). No semantics decoded — strings pass through. */
function axesOf(record: WallRecord): string[] {
  const w = record.witness as { wallEvent?: { witness?: { axesNeeded?: unknown; axis?: unknown } } } | null;
  const inner = w && typeof w === 'object' ? w.wallEvent?.witness : undefined;
  if (!inner || typeof inner !== 'object') return [];
  const out: string[] = [];
  if (Array.isArray(inner.axesNeeded)) {
    for (const a of inner.axesNeeded) if (typeof a === 'string') out.push(a);
  }
  if (typeof inner.axis === 'string') out.push(inner.axis);
  return out;
}

export function respondToObjectFamilies(
  records: ReadonlyArray<WallRecord>,
  registry: StagedRungRegistry,
  opts: { k?: number } = {},
): ObjectFamilyResponse {
  const k = opts.k ?? 3;
  const dossiers: ObjectFamilyDossier[] = [];
  const skipped: Array<{ familyKey: string; route: string }> = [];

  for (const fam of detectFamilies(records, k)) {
    const route = routeOf(fam.wallType);
    if (route !== 'dossier') {
      skipped.push({ familyKey: fam.familyKey, route });
      continue;
    }

    // Union of the family's recorded axis vocabulary (order-stable, deduped).
    const axisSet: string[] = [];
    for (const r of fam.records) {
      for (const a of axesOf(r)) if (!axisSet.includes(a)) axisSet.push(a);
    }

    let axes: AxisCrossReference[] | 'axis-untyped-legacy-family';
    let proposal: string;
    if (axisSet.length === 0) {
      axes = 'axis-untyped-legacy-family';
      proposal = `Family ${fam.familyKey}: object-demanding boundary with no recorded axis vocabulary (pre-axis certificate family). `
        + 'The dossier stands on the family evidence alone; registry cross-reference unavailable. A new object/tier may be required — DIRECTOR review requested.';
    } else {
      axes = axisSet.map((axis): AxisCrossReference => {
        const rung = registry.lookup(axis);
        return rung === null
          ? { axis, routing: 'NEW-RUNG-REQUIRED' }
          : { axis, routing: 'SATISFIED-BY-STAGED-RUNG', stagedRung: { rungId: rung.rungId, zoneId: rung.zoneId, provenanceCount: rung.provenance.length } };
      });
      const missing = axes.filter((a) => a.routing === 'NEW-RUNG-REQUIRED').map((a) => a.axis);
      proposal = missing.length === 0
        ? `Family ${fam.familyKey}: EVERY certified prerequisite axis [${axisSet.join(', ')}] is covered by a staged, `
          + 'eligibility-gated rung (ids in the cross-reference). The remaining decision is the composed universe/representation itself — '
          + 'an install-class decision this loop never takes. DIRECTOR review requested.'
        : `Family ${fam.familyKey}: axes [${missing.join(', ')}] have NO staged rung. Their reconstruction loops must run first — `
          + 'or, where no held-out ground truth exists for the axis, a DIRECTOR-designed representation must precede reconstruction. DIRECTOR review requested.';
    }

    dossiers.push({
      status: 'NEW-OBJECT-PROPOSED',
      familyKey: fam.familyKey,
      domain: fam.domain,
      wallType: fam.wallType,
      witnesses: fam.records.map((r) => recordContentKey(r)),
      axes,
      practiceApplicability: 'inapplicable-representation-shaped',
      practiceRationale: 'object walls are representation-shaped: in-capability practice moves a search/technique edge and cannot invent objects; '
        + 'no practice-shaped wall type exists in this domain\'s recorded vocabulary (bounded-search exhaustion is typed UNKNOWN-verifier, not a wall)',
      proposal,
    });
  }

  return { dossiers, skipped };
}
