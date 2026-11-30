// spike/capabilityLifecycle.ts — THE SHARED CAPABILITY-EXTENSION LIFECYCLE
// (moonshot delta §5, 2026-07-09, Fable 5). SPIKE-BRANCH-ONLY · NO_HEADLINE.
//
// WHAT IS ACTUALLY COMMON across math0, gametheory, and (natively) classical
// is NOT a solver — it is the LIFECYCLE + EVIDENCE DISCIPLINE every
// capability extension walks:
//
//   wall-recorded → case-framed → zone-admitted → held-out-scored →
//   eligibility → staged → consumed   (the reconstruction path)
//   wall-recorded → dossier-proposed  (the representation-needed path)
//
// This module makes that lifecycle a TYPE plus one PURE ASSEMBLER that turns
// domain-sovereign artifacts (wall records, a produced case, a zone
// snapshot, a registry snapshot, a dossier) into ONE uniform, read-only
// trace — the evidence surface a reviewer or the director reads, identical
// in vocabulary across domains.
//
// WHAT THIS DELIBERATELY IS NOT (the directive's own fence): not a universal
// executor, not a shared solver, not a new lane. Domain packs stay
// sovereign — they produce the artifacts; this module only ARRANGES already-
// produced evidence into the shared lifecycle vocabulary. It imports TYPES
// only, executes nothing, mutates nothing, and cannot: there is no method
// here that touches a domain, a zone, or the registry.

import type { WallRecord } from '../core/audit/wallLedger';
import type { ExtensionCase } from './wallForcedExtensionCase';
import type { CaseZoneSnapshot } from './caseHoldingZone';
import type { StagedRung, ConsumptionEdge } from './stagedRungRegistry';

/** The canonical stage order. A trace's stages always appear in this order;
 *  absent stages are simply absent (never faked, never padded). */
export const LIFECYCLE_STAGE_ORDER = [
  'wall-recorded',
  'case-framed',
  'zone-admitted',
  'held-out-scored',
  'eligibility',
  'staged',
  'consumed',
  'dossier-proposed',
] as const;
export type LifecycleStage = (typeof LIFECYCLE_STAGE_ORDER)[number];

export interface LifecycleStageEvidence {
  stage: LifecycleStage;
  /** One reviewer-readable line, derived from the artifact itself. */
  evidence: string;
}

export interface LifecycleTrace {
  subject: string;                       // e.g. "sign rung", "algebraic family"
  domain: string;
  stages: LifecycleStageEvidence[];      // canonical order, present-only
  governance: {
    installed: false;                    // structurally always false — nothing here can install
    terminus: 'eligibility' | 'dossier' | 'in-progress';
    note: string;
  };
}

/** Pure assembly of one lifecycle trace from domain-sovereign artifacts.
 *  Every input is optional past the subject/domain — the trace shows exactly
 *  the stages for which evidence was HANDED IN, nothing more. */
export function assembleLifecycleTrace(input: {
  subject: string;
  domain: string;
  wallRecords?: ReadonlyArray<WallRecord>;
  caseArtifact?: ExtensionCase;
  /** The zone snapshot plus which property ids belong to this subject. */
  zone?: { snapshot: CaseZoneSnapshot; propertyIds: ReadonlyArray<string> };
  stagedRung?: StagedRung;
  consumptionEdges?: ReadonlyArray<ConsumptionEdge>;
  dossier?: { status: string; proposal: string };
}): LifecycleTrace {
  const stages: LifecycleStageEvidence[] = [];

  if (input.wallRecords !== undefined && input.wallRecords.length > 0) {
    const types = [...new Set(input.wallRecords.map((r) => r.wall_type))];
    stages.push({ stage: 'wall-recorded', evidence: `${input.wallRecords.length} typed wall record(s): ${types.join(', ')}` });
  }
  if (input.caseArtifact !== undefined) {
    stages.push({
      stage: 'case-framed',
      evidence: `blind producer framed ${input.caseArtifact.properties.length} propert(ies) [${input.caseArtifact.properties.map((p) => p.id).join(', ')}] from ${input.caseArtifact.consumedRecordIds.length} event(s); ${input.caseArtifact.unconsumedRecordIds.length} unconsumed (fail-closed)`,
    });
  }
  if (input.zone !== undefined) {
    const mine = input.zone.snapshot.properties.filter((p) => input.zone!.propertyIds.includes(p.propertyId));
    if (mine.length > 0) {
      stages.push({ stage: 'zone-admitted', evidence: `zone ${input.zone.snapshot.id}: ${mine.map((p) => `${p.propertyId}(${p.verdicts.provenanceIntact ? 'integrity✓' : 'integrity✗'} ${p.verdicts.ablationBites ? 'ablation✓' : 'ablation✗'} ${p.verdicts.producerFaithful ? 'faithful✓' : 'faithful✗'})`).join('; ')}` });
      const scored = mine.filter((p) => p.verdicts.heldOutScore !== null);
      if (scored.length > 0) {
        stages.push({ stage: 'held-out-scored', evidence: scored.map((p) => `${p.propertyId}: ${p.verdicts.heldOutScore!.demandsAnswered}/${p.verdicts.heldOutScore!.demandsScored} answered, blind=${p.verdicts.heldOutScore!.scoredBlind}`).join('; ') });
      }
      const eligible = mine.filter((p) => p.standing === 'eligible');
      if (eligible.length > 0) {
        stages.push({ stage: 'eligibility', evidence: `${eligible.map((p) => p.propertyId).join(', ')} graduation-eligible; ${input.zone.snapshot.directorGate}` });
      }
    }
  }
  if (input.stagedRung !== undefined) {
    stages.push({ stage: 'staged', evidence: `rung ${input.stagedRung.rungId} staged on axis '${input.stagedRung.axis}' from zone ${input.stagedRung.zoneId} (${input.stagedRung.provenance.length} boundary event(s) in provenance)` });
  }
  if (input.consumptionEdges !== undefined && input.consumptionEdges.length > 0) {
    stages.push({ stage: 'consumed', evidence: input.consumptionEdges.map((e) => `${e.rungId}[${e.axis}] ← ${e.consumer}`).join('; ') });
  }
  if (input.dossier !== undefined) {
    stages.push({ stage: 'dossier-proposed', evidence: `${input.dossier.status}: ${input.dossier.proposal.slice(0, 160)}${input.dossier.proposal.length > 160 ? '…' : ''}` });
  }

  // Canonical order, present-only.
  stages.sort((a, b) => LIFECYCLE_STAGE_ORDER.indexOf(a.stage) - LIFECYCLE_STAGE_ORDER.indexOf(b.stage));

  const terminus: LifecycleTrace['governance']['terminus'] =
    stages.some((s) => s.stage === 'dossier-proposed') ? 'dossier'
      : stages.some((s) => s.stage === 'eligibility') ? 'eligibility'
        : 'in-progress';

  return {
    subject: input.subject,
    domain: input.domain,
    stages,
    governance: {
      installed: false,
      terminus,
      note: 'no stage in this lifecycle installs or activates capability; eligibility and dossiers are director-gated termini by construction',
    },
  };
}
