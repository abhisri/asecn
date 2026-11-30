// spike/caseHoldingZone.ts — CASE HOLDING ZONE (research spike slice 3,
// 2026-07-06, Fable 5). SPIKE-BRANCH-ONLY · SELF_TESTED_UNVALIDATED · NO_HEADLINE.
//
// CLOSES THE LOOP STRUCTURALLY: recorded boundary events → blind producer →
// forced case → [THIS LAYER] → a validated, graduation-eligible case record.
// THE ACTUAL OBJECT UNLOCK IS NOT PERFORMED HERE and no API for it exists in
// this module — eligibility is the terminal output; the unlock remains a
// separate, director-gated decision (the discipline the domain itself
// follows: its unlock records are DESIGNED, authorized steps taken at the
// wall, never automatic).
//
// THE PATTERN MIRRORED (not wired): candidateQuarantine's
// admit → evidence-accumulation → graduate-only-if-earned shape, transposed
// from technique-candidates to case-artifacts:
//
//   technique quarantine                  case holding zone
//   ─────────────────────                 ─────────────────
//   candidate = a proposed technique      candidate = one PROPERTY of the
//                                         forced case (the unit of
//                                         eligibility — grades differ
//                                         per property)
//   shadow-solve rounds on live problems  the forced-vs-restated validation
//                                         (provenance → ablation →
//                                         blind-then-score): a case earns
//                                         eligibility from FORCED +
//                                         VALIDATED evidence, never from
//                                         solving anything
//   impactEvidence pillars (multiplica-   FOUR conjunctive checks, fail-
//   tive: transfer × distinctness ×       closed, no compensation:
//   hygiene × efficiency band)            provenance-integrity (zone-run) ∧
//                                         ablation-bites (zone-run) ∧
//                                         producer-faithfulness (zone-run;
//                                         review hardening 2026-07-07) ∧
//                                         held-out-score (reported, complete
//                                         + all-answered + blind-attested)
//   expireOnFirstFail (terminal)          any FAILED check ⇒ 'rejected'
//                                         (terminal)
//   delta-less pass accrues nothing       evidence-less property stays
//                                         'held' — never eligible
//   graduation → promoteCandidate into    eligibility → a record. NO
//   the live library                      promote/unlock method exists here
//   (no analogue)                         GRADE GATE: only instance-forced
//                                         can be eligible; inductive-
//                                         generalization and not-forced are
//                                         admitted-but-never-eligible on
//                                         this evidence
//   TTL / decay (shadow-window rounds)    no analogue this slice — cases are
//                                         not round-based; evidence
//                                         STALENESS (source records
//                                         changing) is a later slice's
//                                         concern, stated not built
//
// ZONE-SIDE vs REPORTED EVIDENCE (the trust boundary, stated): the zone
// VERIFIES ITSELF everything verifiable without domain machinery —
//   · provenance INTEGRITY: property + per-demand provenance non-empty,
//     every id among the admitted records, and the property's provenance
//     exactly the union of its demands' provenance (structural consistency);
//   · the ablation COUNTERFACTUAL: re-run the pure producer on
//     records-minus-provenance; the property must DISAPPEAR. Fabricated
//     provenance dies here — foreign ids die at integrity; real-but-wrong
//     ids die because the re-production still emits the property from the
//     untouched entailing events (ablation does not bite);
//   · PRODUCER FAITHFULNESS (review hardening 2026-07-07; tightened round
//     2): re-derive the canonical case from the same records; the graded
//     property must be IDENTICAL to its canonical twin IN FULL — id,
//     forcedness, statement, provenance sets, and every demand with its
//     equation, provenance set, and family set — and the grade gate reads
//     the CANONICAL twin's forcedness, never the supplied copy's. This
//     closes what the two checks above cannot: OVER-CITATION (true id plus
//     an unrelated real id still ablation-bites, because the true event
//     rides in the removed superset), UNPRODUCED IDS (the ablation
//     id-absence check is vacuously true for an id the producer never
//     emits), and RELABELLED FIELDS (round 2: forcedness/statement were
//     outside the round-1 subset comparison). The producer is pure and
//     deterministic — its re-derivation is ground truth; integrity +
//     ablation stay as corroboration.
// The held-out score requires domain judges (Z3, the answer rung), so it
// arrives as REPORTED evidence from the scorer and is gated fail-closed:
// absent ⇒ 'held'; incomplete / not-all-answered / not-blind ⇒ 'rejected'.
//
// READ-ONLY: additive module; imports ONLY the spike producer (a pure
// function) and the ledger's record TYPE. No import of candidateQuarantine
// (mirrored, not wired), no import of any domain module, no solve-path
// presence, no writes anywhere.

import type { WallRecord } from '../core/audit/wallLedger';
import { ExtensionCase, ForcedProperty, produceExtensionCase } from './wallForcedExtensionCase';

// ── standings ─────────────────────────────────────────────────────────────────

/** Grade of a held item, derived from the case artifact itself. */
export type HeldGrade = 'instance-forced' | 'inductive-generalization' | 'not-forced';

/**
 *   'held'                — admitted, zone checks passed, awaiting the
 *                           reported held-out score. NEVER eligible as-is.
 *   'eligible'            — instance-forced + all three checks passed.
 *   'ineligible-by-grade' — admitted and honestly kept, but its grade can
 *                           never earn graduation on this evidence
 *                           (inductive-generalization / not-forced).
 *   'rejected'            — a check FAILED (terminal; mirrors quarantine's
 *                           expire-on-first-fail).
 */
export type PropertyStanding = 'held' | 'eligible' | 'ineligible-by-grade' | 'rejected';

/** The scorer's report for one property (the only evidence the zone cannot
 *  produce itself). `demandsScored` must cover EVERY demand of the property;
 *  `scoredBlind` attests the producer never saw the answer rung (the
 *  harness's banned-token + no-import discipline). */
export interface HeldOutScoreEvidence {
  check: 'held-out-score';
  demandsScored: number;
  demandsAnswered: number;
  scoredBlind: boolean;
  /** Audit-only description, e.g. which judge answered (never parsed). */
  detail: string;
}

export interface ZoneVerdicts {
  /** Zone-verified at admit. */
  provenanceIntact: boolean;
  /** Zone-verified at admit (counterfactual re-production). */
  ablationBites: boolean;
  /**
   * Zone-verified at admit (review hardening 2026-07-07, tightened in round
   * 2): the graded property must be IDENTICAL — full structural equality —
   * to what the deterministic producer emits from the same records: id,
   * forcedness, statement, provenance sets, and every demand (equation,
   * provenance set, family set). Closes what integrity + ablation alone
   * leave open: OVER-CITATION (true id plus an unrelated real id — ablation
   * still bites because the true event is in the removed superset),
   * UNPRODUCED IDS (an id the producer never emits passes the ablation
   * id-absence check vacuously), and RELABELLED FIELDS (round 2: a canonical
   * inductive-generalization property relabelled instance-forced passed the
   * round-1 subset comparison and reached the grade gate under the supplied
   * label). The grade gate additionally reads the CANONICAL twin's
   * forcedness, never the supplied copy's.
   */
  producerFaithful: boolean;
  /** Reported by the scorer; null until reported. */
  heldOutScore: HeldOutScoreEvidence | null;
}

export interface HeldPropertyState {
  readonly propertyId: string;
  readonly grade: HeldGrade;
  readonly property: ForcedProperty;
  readonly verdicts: ZoneVerdicts;
  standing: PropertyStanding;
  reason: string;
}

/** A not-forced absence from the case — admitted for the record, with a
 *  standing that can never change (there is nothing to validate: the case
 *  itself states the events do not force it). */
export interface HeldAbsence {
  readonly statement: string;
  readonly standing: 'ineligible-by-grade';
  readonly reason: string;
}

export interface CaseZoneSnapshot {
  readonly id: string;
  readonly directorGate: string;
  readonly sourceUniverse: string;
  readonly recordCount: number;
  readonly properties: ReadonlyArray<Readonly<HeldPropertyState>>;
  readonly absences: ReadonlyArray<HeldAbsence>;
  readonly counts: { held: number; eligible: number; ineligibleByGrade: number; rejected: number };
}

/** The one sentence every snapshot carries — the loop closes at ELIGIBILITY,
 *  never at an unlock. */
export const DIRECTOR_GATE_NOTE =
  'OBJECT UNLOCK NOT PERFORMED — this zone terminates at graduation-eligibility; '
  + 'the unlock is a separate, director-gated decision outside this layer.';

interface ZoneEntry {
  id: string;
  extensionCase: ExtensionCase;
  records: ReadonlyArray<WallRecord>;
  states: Map<string, HeldPropertyState>;
  absences: HeldAbsence[];
}

// ── the scorer token (OI-ECN-116) ────────────────────────────────────────────

/** An unforgeable director-issued scorer capability. Authorization is by
 *  OBJECT IDENTITY (===), never by shape — a structurally identical clone
 *  does not authorize. The director creates one, injects it at zone
 *  construction, hands it ONLY to the trusted scorer path, and never to
 *  responder-side code. */
export type ScorerToken = { readonly __scorerToken: true };
export function issueScorerToken(): ScorerToken {
  return Object.freeze({ __scorerToken: true }) as ScorerToken;
}

/** OI-ECN-116: the director-injected scorer authority, held in a MODULE-SCOPED
 *  WeakMap rather than an instance field — TypeScript `private` is
 *  compile-time only, so an instance field could be read back off the zone
 *  reference at runtime and the token stolen. The WeakMap is unreachable
 *  outside this module (the WeakSet-brand precedent): holding a zone
 *  reference grants NO path to its authority. */
const zoneScorerAuthority = new WeakMap<CaseHoldingZone, ScorerToken>();

// ── the zone ──────────────────────────────────────────────────────────────────

export class CaseHoldingZone {
  private readonly entries = new Map<string, ZoneEntry>();
  private idCounter = 0;

  /** When constructed WITH a director-issued `scorerAuthority`, every
   *  recordHeldOutScore call must carry THE SAME token object (identity), or
   *  it is refused fail-loud with nothing recorded. When constructed without
   *  (legacy zones — the pre-token director harnesses), behaviour is
   *  byte-identical to before; that ungated mode is TRANSITIONAL and must be
   *  retired the moment any responder-side scoring is wired (the OI-116
   *  trigger). There is deliberately no getter and no instance field: the
   *  authority cannot be read back out of the zone. */
  constructor(opts?: { scorerAuthority?: ScorerToken }) {
    if (opts?.scorerAuthority !== undefined) zoneScorerAuthority.set(this, opts.scorerAuthority);
  }

  /**
   * Admit a produced case together with the EXACT records it was produced
   * from. The zone runs its own checks immediately (they are deterministic
   * functions of case + records): provenance integrity, the ablation
   * counterfactual, and — review hardening, 2026-07-07 — PRODUCER
   * FAITHFULNESS: the property must match what the pure producer itself
   * derives from the same records (same id, identical provenance sets,
   * declared and per-demand). The producer is deterministic, so its
   * re-derivation is ground truth; integrity + ablation remain as
   * corroboration. Standing after admit:
   *   failed check          → 'rejected' (terminal, reason says which)
   *   instance-forced       → 'held' (awaiting the reported score)
   *   any other grade       → 'ineligible-by-grade' (checks still recorded)
   * The case's notForced absences are admitted as never-eligible markers.
   */
  public admit(input: { extensionCase: ExtensionCase; records: ReadonlyArray<WallRecord> }): string {
    const id = `CZ_${++this.idCounter}`;
    const recordIds = new Set(input.records.map((r) => r.recordId));
    const states = new Map<string, HeldPropertyState>();
    // Ground truth for the faithfulness gate: what the pure producer ACTUALLY
    // emits from these records (computed once per admission).
    const canonical = produceExtensionCase(input.records);

    for (const property of input.extensionCase.properties) {
      const provenanceIntact = this.checkProvenanceIntegrity(property, recordIds);
      // Only run the counterfactual when the ids are at least real — a
      // foreign-id property is already dead, and ablating unknown ids would
      // re-produce the identical case (a vacuous non-bite).
      const ablationBites = provenanceIntact
        ? this.checkAblationBites(property, input.records)
        : false;
      const producerFaithful = this.checkProducerFaithful(property, canonical);
      // Review round 2 (2026-07-07): grade from the CANONICAL twin, never
      // the supplied copy — belt-and-braces atop full-equality faithfulness
      // (even a field a future comparison missed could not steer the gate;
      // the supplied label is used only when no twin exists, where the
      // property is already rejected as unproduced).
      const canonicalTwin = canonical.properties.find((p) => p.id === property.id);
      const grade = (canonicalTwin ?? property).forcedness;

      let standing: PropertyStanding;
      let reason: string;
      if (!provenanceIntact) {
        standing = 'rejected';
        reason = 'provenance integrity failed: ids missing, foreign to the admitted records, or inconsistent with the demands';
      } else if (!ablationBites) {
        standing = 'rejected';
        reason = 'counterfactual ablation did not bite: re-producing without the cited events still emits this property — the cited ids are not its entailing events';
      } else if (!producerFaithful) {
        standing = 'rejected';
        reason = 'producer-faithfulness failed: the pure producer, re-run on the admitted records, does not emit this property EXACTLY as supplied '
          + '(over-/mis-cited provenance, a never-produced id, or any relabelled/reworded field — grade and statement included) — '
          + 'self-declared fields are not evidence';
      } else if (grade !== 'instance-forced') {
        standing = 'ineligible-by-grade';
        reason = `grade '${grade}' can never graduate on this evidence (finitely many events cannot force a universal); admitted and honestly held`;
      } else {
        standing = 'held';
        reason = 'zone checks passed (integrity + ablation + producer-faithfulness); awaiting the reported held-out score (fail-closed until it arrives)';
      }

      states.set(property.id, {
        propertyId: property.id,
        grade,
        property,
        verdicts: { provenanceIntact, ablationBites, producerFaithful, heldOutScore: null },
        standing,
        reason,
      });
    }

    const absences: HeldAbsence[] = input.extensionCase.notForced.map((statement) => ({
      statement,
      standing: 'ineligible-by-grade',
      reason: 'not-forced absence — admitted for the record; there is no evidence that could make it eligible',
    }));

    this.entries.set(id, {
      id,
      extensionCase: input.extensionCase,
      records: input.records,
      states,
      absences,
    });
    return id;
  }

  /**
   * Record the scorer's held-out report for one property. Standing
   * transitions ONLY from 'held':
   *   complete ∧ all-answered ∧ blind-attested  → 'eligible'
   *   anything less / malformed                 → 'rejected' (a failed check is
   *                                      terminal — the expire-on-first-fail
   *                                      mirror)
   * 'rejected' and 'ineligible-by-grade' keep their standing (the evidence
   * is still stored for the record). Unknown ids fail loud.
   *
   * ── TRUSTED-SCORER BOUNDARY (council round-3, Class B) ──────────────────────
   * `scoredBlind` is an ATTESTATION the zone CANNOT structurally verify: it
   * asserts the producer never saw the answer rung, and is enforced UPSTREAM by
   * harness discipline (banned-token + no-import), not here. This method is the
   * trusted blind-scorer ingress and must be driven ONLY by that harness / the
   * director path. Responder-side code must NEVER call it — wiring it to
   * responder-controlled input would be an evidence-forgery path (a caller could
   * assert {complete, all-answered, blind} with no real blind scorer). Counts
   * ARE checked fail-closed below against the property's OWN demands (not the
   * caller's claim); only blindness is attested.
   *
   * ── OI-ECN-116 TOKEN GATE (2026-07-09, candidate) ───────────────────────────
   * When the zone was constructed with a director-issued `scorerAuthority`,
   * this method REQUIRES the identical token object (identity comparison) —
   * missing or mismatched (including a structurally identical clone) throws
   * fail-loud BEFORE anything is recorded: no evidence lands, no standing
   * moves. Legacy zones (no authority injected) keep the pre-token behaviour
   * byte-identically; that mode is transitional and dies when responder-side
   * scoring wiring lands. Still ZERO responder-side callers (grep-pinned in
   * the OI-116 controls).
   */
  public recordHeldOutScore(zoneId: string, propertyId: string, evidence: HeldOutScoreEvidence, scorerToken?: ScorerToken): void {
    const authority = zoneScorerAuthority.get(this);
    if (authority !== undefined && scorerToken !== authority) {
      throw new Error('caseHoldingZone: recordHeldOutScore is director-gated (OI-ECN-116) — scorer token missing or mismatched; nothing recorded (fail-loud)');
    }
    const entry = this.entries.get(zoneId);
    if (!entry) throw new Error(`caseHoldingZone: unknown zone id ${zoneId} (fail-loud)`);
    const state = entry.states.get(propertyId);
    if (!state) throw new Error(`caseHoldingZone: unknown property ${propertyId} in ${zoneId} (fail-loud)`);

    state.verdicts.heldOutScore = evidence;
    if (state.standing !== 'held') return;   // terminal / grade standings never move

    const demandCount = state.property.demands.length;
    // Fail-closed structural coherence — everything the zone CAN verify against
    // its own data (blindness is attested, see boundary note above). A malformed
    // or over-claimed report can never reach 'eligible'.
    const wellFormed =
      Number.isInteger(evidence.demandsScored) && evidence.demandsScored >= 0 &&
      Number.isInteger(evidence.demandsAnswered) && evidence.demandsAnswered >= 0 &&
      evidence.demandsScored <= demandCount &&
      evidence.demandsAnswered <= evidence.demandsScored;
    const complete = wellFormed && evidence.demandsScored === demandCount;
    const allAnswered = wellFormed && evidence.demandsAnswered === evidence.demandsScored;
    if (complete && allAnswered && evidence.scoredBlind === true) {
      state.standing = 'eligible';
      state.reason = 'instance-forced + provenance intact + ablation bites + producer-faithful + held-out score complete, all-answered, blind-attested';
    } else {
      state.standing = 'rejected';
      state.reason = `held-out score failed: scored ${evidence.demandsScored}/${demandCount} demand(s), `
        + `answered ${evidence.demandsAnswered}/${evidence.demandsScored}, blind=${evidence.scoredBlind}`
        + `${wellFormed ? '' : ' (malformed counts)'}`;
    }
  }

  /** The graduation-eligible properties — and nothing else. There is no
   *  method to act on them: the unlock is outside this layer by design. */
  public graduationEligible(zoneId: string): ReadonlyArray<Readonly<HeldPropertyState>> {
    const entry = this.entries.get(zoneId);
    if (!entry) throw new Error(`caseHoldingZone: unknown zone id ${zoneId} (fail-loud)`);
    // F2: return decoupled deep clones — a consumer mutating a returned state
    // must not reach the zone's internal eligibility. (States mutate over time,
    // so freeze-on-admission cannot apply here.)
    return [...entry.states.values()]
      .filter((s) => s.standing === 'eligible')
      .map((s) => structuredClone(s));
  }

  /** Full read-only view (test / report surface). */
  public getSnapshot(zoneId: string): CaseZoneSnapshot {
    const entry = this.entries.get(zoneId);
    if (!entry) throw new Error(`caseHoldingZone: unknown zone id ${zoneId} (fail-loud)`);
    const states = [...entry.states.values()].map((s) => structuredClone(s)); // F2: decoupled clones
    const count = (standing: PropertyStanding) => states.filter((s) => s.standing === standing).length;
    return {
      id: entry.id,
      directorGate: DIRECTOR_GATE_NOTE,
      sourceUniverse: entry.extensionCase.sourceUniverse,
      recordCount: entry.records.length,
      properties: states,
      absences: entry.absences.map((a) => structuredClone(a)), // F2: decoupled clones
      counts: {
        held: count('held'),
        eligible: count('eligible'),
        ineligibleByGrade: count('ineligible-by-grade'),
        rejected: count('rejected'),
      },
    };
  }

  // ── zone-side checks ──────────────────────────────────────────────────────

  /** Structural: provenance non-empty, every id among the admitted records,
   *  per-demand provenance likewise, and the property's provenance exactly
   *  the union of its demands' provenance. */
  private checkProvenanceIntegrity(property: ForcedProperty, recordIds: ReadonlySet<string>): boolean {
    if (property.provenance.length === 0) return false;
    if (!property.provenance.every((id) => recordIds.has(id))) return false;
    for (const demand of property.demands) {
      if (demand.provenance.length === 0) return false;
      if (!demand.provenance.every((id) => recordIds.has(id))) return false;
    }
    const union = new Set(property.demands.flatMap((d) => d.provenance));
    const declared = new Set(property.provenance);
    if (union.size !== declared.size) return false;
    for (const id of union) if (!declared.has(id)) return false;
    return true;
  }

  /** Counterfactual: re-produce from records WITHOUT the cited events; the
   *  property must disappear. Runs the same pure producer the case came
   *  from — no domain machinery involved. */
  private checkAblationBites(property: ForcedProperty, records: ReadonlyArray<WallRecord>): boolean {
    const cited = new Set(property.provenance);
    const ablated = records.filter((r) => !cited.has(r.recordId));
    const reproduced = produceExtensionCase(ablated);
    return reproduced.properties.every((p) => p.id !== property.id);
  }

  /** Review hardening, ROUND 2 (2026-07-07): faithfulness is FULL structural
   *  identity with the canonical twin — id, forcedness, statement, provenance
   *  sets, and every demand including its equation, provenance set, and
   *  family set. cb2cee5 compared a chosen SUBSET (id + provenance + demand
   *  keys), so a relabelled forcedness — or any other omitted field — passed
   *  faithfulness while the grade gate read the SUPPLIED label: an
   *  un-forceable universal graded as forced. The producer is pure and
   *  deterministic, so a faithful property is IDENTICAL to what it emits;
   *  comparing everything is sound and future-proof (fields added later are
   *  covered automatically). Sets compare order-insensitively; everything
   *  else must match exactly (equation ASTs by canonical JSON — the
   *  producer's constructors emit deterministic key order, and JSON clones
   *  preserve it; a hand-reordered AST fails faithfulness, which is
   *  fail-closed: stricter, never looser). */
  private checkProducerFaithful(property: ForcedProperty, canonical: ExtensionCase): boolean {
    const ref = canonical.properties.find((p) => p.id === property.id);
    if (!ref) return false;                               // unproduced id — never eligible
    return this.canonicalPropertyKey(property) === this.canonicalPropertyKey(ref);
  }

  /** Order-insensitive canonical serialization of a WHOLE ForcedProperty.
   *  Slice 5 (2026-07-09): the compound-demand fields (coeff / axes /
   *  prerequisites) are serialized too, so two demands differing only there
   *  can never pass as faithful twins. Absent optional fields are dropped by
   *  JSON.stringify on BOTH sides uniformly — pre-slice-5 serializations are
   *  byte-identical (fail-closed: stricter for new data, unchanged for old). */
  private canonicalPropertyKey(p: ForcedProperty): string {
    const demandKey = (d: ForcedProperty['demands'][number]): string => `${d.op}|${d.coeff ?? ''}|${d.addend}|${d.target}`;
    return JSON.stringify({
      id: p.id,
      forcedness: p.forcedness,
      statement: p.statement,
      provenance: [...p.provenance].sort(),
      demands: [...p.demands]
        .sort((a, b) => (demandKey(a) < demandKey(b) ? -1 : demandKey(a) > demandKey(b) ? 1 : 0))
        .map((d) => ({
          op: d.op,
          coeff: d.coeff,
          axes: d.axes === undefined ? undefined : [...d.axes],
          prerequisites: d.prerequisites === undefined ? undefined : [...d.prerequisites],
          addend: d.addend,
          target: d.target,
          equation: d.equation,
          provenance: [...d.provenance].sort(),
          families: [...d.families].sort(),
        })),
    });
  }
}
