// spike/wallForcedExtensionCase.ts — WALL-FORCED EXTENSION CASE (research spike,
// 2026-07-06, Fable 5). SPIKE-BRANCH-ONLY · SELF_TESTED_UNVALIDATED · NO_HEADLINE.
//
// THE QUESTION THIS SLICE ANSWERS: from recorded BOUNDARY EVENTS alone (the
// passive wall ledger's records — typed "no answer here" verdicts), can a
// component PRODUCE THE CASE that a new object with specific properties is
// needed — such that the case is FORCED by the recorded events rather than
// restated from an answer it was shown?
//
// WHAT THIS PRODUCER IS:
//   - An OFFLINE, read-only consumer of `WallRecord[]` (the downstream
//     "wall-catalogue" consumer the C6-E2 ledger build anticipated). It
//     produces a CASE ARTIFACT only. It does NOT add any object to any live
//     number system, does NOT touch domain code, and is NOT in any solve
//     path — the ledger's NO-RESPONDERS discipline (nothing reads the ledger
//     to change a decision) is fully preserved.
//   - BLIND by construction: input is ReadonlyArray<WallRecord> and nothing
//     else. This module imports the ledger's record TYPE and the math0 AST
//     constructors (the POSE vocabulary the events themselves are written
//     in) — and deliberately nothing from the module that defines the
//     curriculum's extension rung. The harness additionally enforces
//     blindness at source level (banned-token scan of this file) and
//     scores the case against the held-out rung only AFTER the blind run.
//
// WHAT "FORCED" MEANS HERE (the falsifiability contract, from line one):
//   A property P is FORCED by a set E of records iff
//     (i)   PROVENANCE — P carries the recordIds of E and every
//           machine-checkable demand in P is constructed ONLY from fields
//           of those records (witness numbers / pose structure);
//     (ii)  COUNTERFACTUAL — producing the case from the ledger WITHOUT E
//           yields a case in which P is absent (ablation);
//     (iii) BLINDNESS — the producer had no access to any answer key.
//   Additionally every property carries a FORCEDNESS GRADE:
//     'instance-forced'          — each demand is entailed by a specific
//                                  recorded refusal (the event certifies
//                                  that THIS equation has no solution among
//                                  the recorded universe's objects, so an
//                                  extension answering it must contain a
//                                  new object solving it);
//     'inductive-generalization' — a pattern claim over the recorded
//                                  family. Finitely many events cannot
//                                  force a universal statement; the claim
//                                  is labelled, never silently asserted.
//
// EXTRACTION PATHS (two independent event families, no cross-dependence —
// the harness ablates each family separately to prove independence):
//   - 'evaluation-deficit' witnesses carry (minuend, subtrahend, deficit)
//     numerically: the refused take-away identifies the demand
//     u + subtrahend = minuend directly from witness numbers.
//   - 'existential-certificate' witnesses carry only the certificate
//     booleans; the demand comes from a STRUCTURAL parse of the recorded
//     pose snapshot (supported shapes below). Records whose pose does not
//     parse are reported as UNCONSUMED — fail-closed, never guessed.
//   `wall_type` and event-name strings are treated as OPAQUE data (grouping
//   and reporting only) — the producer never decodes semantics from tag
//   text, so the case cannot be restated from the tag vocabulary.
//
// RELATION TO THE HOLDING-ZONE PATTERN (candidateQuarantine): the case is a
// proposed-but-unvalidated candidate in exactly the admit → validate →
// promote-only-if-earned discipline. THIS slice produces and validates
// (the harness is the monitor); admitting the case into a holding zone and
// any actual universe change belong to a later slice, deliberately.
//
// SECOND FAMILY (2026-07-06, slice 2 — the generality test): the producer now
// also consumes 'euclidean-remainder' witnesses — refusals where a product
// pose u × divisor = dividend has no object in the recorded universe, and the
// nearest decomposition dividend = quotient·divisor + remainder carries
// remainder ≠ 0. WHAT GENERALIZED CLEANLY: the witness-numeric extraction
// path (new kind, new op — demands become op-typed: u ∘ operand = target for
// ∘ ∈ {+, ×}); dedupe, provenance, and ablation semantics unchanged. WHAT DID
// NOT GENERALIZE (deliberately): the existential-certificate path — those
// certificates asserted outside-existence within the solver's sort; the
// product-form refusals carry no such certificate (their in-closure verdict
// has a sort ceiling and is identical for needs-new-object-family and
// unsolvable-anywhere), so the outside-existence property is NOT emitted for
// this family and its absence is stated in notForced. Field-name note (the
// reported accommodation): CaseDemand.addend keeps its slice-1 name and now
// means "the operand paired with u under op" — kept so the first slice's
// harness stays byte-identical.
//
// SLICE 4 (2026-07-06): the certificate path now generalizes EXACTLY as far
// as the evidence does. A new witness kind 'wider-sort-existential-certificate'
// (recorded by an additive domain certifier) carries inSortUNSAT ∧
// widerSortSAT — the product-form analogue of the additive family's
// existential certificate. When such records are present, the producer emits
// the outside-existence property (R0) for the demands those records entail:
// the absence slice 2 asserted becomes a present, FORCED property on real
// evidence. The pose reader now parses product shapes too (this family is
// pose-carried, like the additive certificate family). When NO wider-sort
// records exist (e.g. slice 2's composed events), behaviour is byte-identical
// to before: no R0, and the stated absence remains in notForced.
//
// SLICE 5 (2026-07-09, R1/R2 full-loop build — R1R2_FULL_LOOP_DESIGN.md §D2):
// the COMPOUND family. A new witness kind 'compound-sort-certificate'
// (recorded by the additive per-axis certifier) carries inSortUNSAT ∧
// fullSortSAT PLUS a per-axis necessity vector (axesNeeded, with the
// one-axis-granted ∃-results as evidence) and the certified axis-isolating
// intermediate demands. The producer consumes it into demand form
// 'linear' (coeff·u + operand = target, numbers from the witness's own
// recorded parse — the witness-numeric extraction path, the deficit-family
// precedent) and emits ONE property, C1-compound-instance-solutions
// (instance-forced). Axis names and intermediates are copied OPAQUELY from
// the recorded witness — the producer decodes no semantics from them.
// DELIBERATE NON-EXTENSION (the S2c doctrine): the pose reader for the
// OLDER families is NOT taught the compound linear shape. A plain
// wider-sort certificate on a compound pose certifies one jump to the
// terminal sort — it does NOT certify per-axis needs — so framing a
// compound demand from it would overreach its evidence. The parser extends
// exactly as far as the evidence does: compound demands are framed ONLY
// from compound-sort certificates; wider-sort records for compound poses
// stay UNCONSUMED, byte-identically to slice 4.

import type { WallRecord } from '../core/audit/wallLedger';
import { MathEquation, MathExpr, C, V, Add, Mul, Eq } from '../domains/math0/ast';

// ── the case artifact ─────────────────────────────────────────────────────────

/** One machine-checkable demand: "u ∘ addend = target must have a solution
 *  object", ∘ ∈ {+, ×}. Normalized so the harness can execute it against any
 *  universe. `addend` keeps its slice-1 name and means the operand paired
 *  with u under `op` (the documented naming accommodation of slice 2).
 *  SLICE 5: op 'linear' adds the compound form coeff·u + addend = target;
 *  `coeff` is present exactly on that form. `axes` / `prerequisites` are
 *  copied OPAQUELY from the recorded compound witness (the certified axis
 *  vector and axis-isolating intermediates) — audit + routing data the
 *  producer never interprets. */
export interface CaseDemand {
  /** The operation the demand is posed under ('add' was slice 1's only op). */
  op: 'add' | 'mul' | 'linear';
  addend: number;
  target: number;
  /** SLICE 5: the coefficient of the compound linear form (that form only). */
  coeff?: number;
  /** SLICE 5: certified-needed axes, copied opaquely from the witness. */
  axes?: ReadonlyArray<string>;
  /** SLICE 5: certified axis-isolating intermediates, copied opaquely. */
  prerequisites?: ReadonlyArray<{ axis: string; op: 'add' | 'mul'; operand: number; target: number }>;
  /** The demand as a single-unknown equation in the pose vocabulary. */
  equation: MathEquation;
  /** recordIds of the boundary events entailing THIS demand. */
  provenance: string[];
  /** Which event families entailed it (audit; 'both' after dedupe-merge). */
  families: Array<'evaluation-deficit' | 'existential-certificate' | 'euclidean-remainder' | 'wider-sort-existential-certificate' | 'compound-sort-certificate'>;
}

export interface ForcedProperty {
  id:
    | 'P0-outside-universe' | 'P1-instance-solutions' | 'P2-zero-sum-partners' | 'P1G-family-generalization'
    | 'R0-outside-universe' | 'R1-instance-solutions' | 'R2-unit-product-partners' | 'R1G-family-generalization'
    | 'C1-compound-instance-solutions';
  forcedness: 'instance-forced' | 'inductive-generalization';
  statement: string;
  demands: CaseDemand[];
  /** Union of demand provenance — every id is a recorded boundary event. */
  provenance: string[];
}

export interface ExtensionCase {
  /** The universe the events refused in — copied opaquely from the records. */
  sourceUniverse: string;
  consumedRecordIds: string[];
  /** Records this producer could not honestly consume (fail-closed). */
  unconsumedRecordIds: string[];
  properties: ForcedProperty[];
  /** What the recorded events do NOT force — stated absences. */
  notForced: string[];
}

// ── defensive readers over ledger snapshots (plain JSON data) ────────────────

interface DeficitWitness { kind: 'evaluation-deficit'; minuend: number; subtrahend: number; deficit: number }
interface CertWitness { kind: 'existential-certificate'; closureUNSAT: boolean; unrestrictedSAT: boolean }
interface EuclideanWitness { kind: 'euclidean-remainder'; dividend: number; divisor: number; quotient: number; remainder: number }
interface WiderSortWitness { kind: 'wider-sort-existential-certificate'; inSortUNSAT: boolean; widerSortSAT: boolean }
interface CompoundSortWitness {
  kind: 'compound-sort-certificate';
  inSortUNSAT: boolean;
  fullSortSAT: boolean;
  axesNeeded: string[];
  parse: { coeff: number; offset: number; target: number };
  intermediates: Array<{ axis: string; op: 'add' | 'mul'; operand: number; target: number }>;
}

function innerWitnessOf(record: WallRecord): DeficitWitness | CertWitness | EuclideanWitness | WiderSortWitness | CompoundSortWitness | null {
  const w = record.witness as { wallEvent?: { witness?: { kind?: unknown } } } | null;
  const inner = w && typeof w === 'object' ? w.wallEvent?.witness : undefined;
  if (!inner || typeof inner !== 'object') return null;
  const k = (inner as { kind?: unknown }).kind;
  if (k === 'evaluation-deficit') {
    const d = inner as Partial<DeficitWitness>;
    if (typeof d.minuend === 'number' && typeof d.subtrahend === 'number' && typeof d.deficit === 'number'
      && Number.isFinite(d.minuend) && Number.isFinite(d.subtrahend) && Number.isFinite(d.deficit)) {
      return { kind: 'evaluation-deficit', minuend: d.minuend, subtrahend: d.subtrahend, deficit: d.deficit };
    }
    return null;
  }
  if (k === 'existential-certificate') {
    const c = inner as Partial<CertWitness>;
    if (c.closureUNSAT === true && typeof c.unrestrictedSAT === 'boolean') {
      return { kind: 'existential-certificate', closureUNSAT: true, unrestrictedSAT: c.unrestrictedSAT };
    }
    return null;
  }
  if (k === 'euclidean-remainder') {
    // Slice-2 family: consumed only when the numeric failure shape is fully
    // present AND the remainder is nonzero (a zero remainder is not a wall).
    const e = inner as Partial<EuclideanWitness>;
    if (typeof e.dividend === 'number' && typeof e.divisor === 'number'
      && typeof e.quotient === 'number' && typeof e.remainder === 'number'
      && Number.isFinite(e.dividend) && Number.isFinite(e.divisor)
      && Number.isFinite(e.quotient) && Number.isFinite(e.remainder)
      && e.remainder !== 0) {
      return { kind: 'euclidean-remainder', dividend: e.dividend, divisor: e.divisor, quotient: e.quotient, remainder: e.remainder };
    }
    return null;
  }
  if (k === 'wider-sort-existential-certificate') {
    // Slice-4 family: the certificate that no object of the recorded sort
    // solves the pose while an object of a wider sort does. Consumed only
    // when BOTH halves are affirmatively present (fail-closed).
    const c = inner as Partial<WiderSortWitness>;
    if (c.inSortUNSAT === true && c.widerSortSAT === true) {
      return { kind: 'wider-sort-existential-certificate', inSortUNSAT: true, widerSortSAT: true };
    }
    return null;
  }
  if (k === 'compound-sort-certificate') {
    // Slice-5 family: consumed only when BOTH certificate halves are
    // affirmatively present, the axis vector is a non-empty string array,
    // AND the recorded structural parse is fully numeric (the demand's
    // numbers come from the witness's own fields — the deficit-family
    // precedent). Intermediates are validated shallowly and copied
    // opaquely; a malformed intermediate drops the record (fail-closed).
    const c = inner as {
      inSortUNSAT?: unknown; fullSortSAT?: unknown; axesNeeded?: unknown;
      parse?: { coeff?: unknown; offset?: unknown; target?: unknown } | null;
      intermediates?: unknown;
    };
    const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    if (c.inSortUNSAT !== true || c.fullSortSAT !== true) return null;
    if (!Array.isArray(c.axesNeeded) || c.axesNeeded.length === 0
      || !c.axesNeeded.every((a) => typeof a === 'string')) return null;
    if (!c.parse || !num(c.parse.coeff) || !num(c.parse.offset) || !num(c.parse.target)) return null;
    if (!Array.isArray(c.intermediates)) return null;
    const inters: Array<{ axis: string; op: 'add' | 'mul'; operand: number; target: number }> = [];
    for (const it of c.intermediates) {
      const o = it as { axis?: unknown; op?: unknown; operand?: unknown; target?: unknown };
      if (typeof o.axis !== 'string' || (o.op !== 'add' && o.op !== 'mul') || !num(o.operand) || !num(o.target)) return null;
      inters.push({ axis: o.axis, op: o.op, operand: o.operand, target: o.target });
    }
    return {
      kind: 'compound-sort-certificate',
      inSortUNSAT: true,
      fullSortSAT: true,
      axesNeeded: c.axesNeeded as string[],
      parse: { coeff: c.parse.coeff as number, offset: c.parse.offset as number, target: c.parse.target as number },
      intermediates: inters,
    };
  }
  return null;
}

function universeOf(record: WallRecord): string | null {
  const w = record.witness as { wallEvent?: { closure?: unknown } } | null;
  const c = w && typeof w === 'object' ? w.wallEvent?.closure : undefined;
  return typeof c === 'string' ? c : null;
}

/** Structural pose reader: normalizes a recorded single-unknown pose to an
 *  op-typed demand "u ∘ addend = target". Supported shapes (mirrored across
 *  the equation as well):
 *    var + const_s = const_m   →  add (s, m)
 *    const_s + var = const_m   →  add (s, m)
 *    const_m - const_s = var   →  add (s, m)
 *    var × const_b = const_a   →  mul (b, a)     (slice 4 — the wider-sort
 *    const_b × var = const_a   →  mul (b, a)      family is pose-carried)
 *  Anything else → null (the record stays unconsumed; never guessed).
 *  Slice 2 deliberately did NOT parse product shapes because no product-form
 *  certificate existed to back them; slice 4's recorded certificate is that
 *  backing — the parser extends exactly when the evidence does. */
function demandFromPose(pose: unknown): { op: 'add' | 'mul'; addend: number; target: number } | null {
  if (pose === null || typeof pose !== 'object') return null;
  const eq = pose as { kind?: unknown; left?: unknown; right?: unknown };
  if (eq.kind !== 'eq') return null;

  const asConst = (e: unknown): number | null => {
    const n = e as { kind?: unknown; value?: unknown } | null;
    return n && typeof n === 'object' && n.kind === 'const' && typeof n.value === 'number' && Number.isFinite(n.value)
      ? n.value : null;
  };
  const isVar = (e: unknown): boolean => {
    const n = e as { kind?: unknown } | null;
    return !!n && typeof n === 'object' && n.kind === 'var';
  };
  const asBin = (e: unknown, kind: string): { left: unknown; right: unknown } | null => {
    const n = e as { kind?: unknown; left?: unknown; right?: unknown } | null;
    return n && typeof n === 'object' && n.kind === kind ? { left: n.left, right: n.right } : null;
  };

  const trySides = (a: unknown, b: unknown): { op: 'add' | 'mul'; addend: number; target: number } | null => {
    // shape: add(var, const) = const  OR  add(const, var) = const
    const add = asBin(a, 'add');
    const m = asConst(b);
    if (add && m !== null) {
      const sR = asConst(add.right);
      if (isVar(add.left) && sR !== null) return { op: 'add', addend: sR, target: m };
      const sL = asConst(add.left);
      if (sL !== null && isVar(add.right)) return { op: 'add', addend: sL, target: m };
    }
    // shape: mul(var, const) = const  OR  mul(const, var) = const  (slice 4)
    const mul = asBin(a, 'mul');
    if (mul && m !== null) {
      const fR = asConst(mul.right);
      if (isVar(mul.left) && fR !== null) return { op: 'mul', addend: fR, target: m };
      const fL = asConst(mul.left);
      if (fL !== null && isVar(mul.right)) return { op: 'mul', addend: fL, target: m };
    }
    // shape: sub(const_m, const_s) = var
    const sub = asBin(a, 'sub');
    if (sub && isVar(b)) {
      const mm = asConst(sub.left);
      const ss = asConst(sub.right);
      if (mm !== null && ss !== null) return { op: 'add', addend: ss, target: mm };
    }
    return null;
  };

  return trySides(eq.left, eq.right) ?? trySides(eq.right, eq.left);
}

// ── the producer ──────────────────────────────────────────────────────────────

const demandKey = (op: 'add' | 'mul' | 'linear', addend: number, target: number, coeff?: number): string =>
  coeff === undefined ? `${op}|${addend}|${target}` : `${op}|${coeff}|${addend}|${target}`;

export function produceExtensionCase(records: ReadonlyArray<WallRecord>): ExtensionCase {
  const demands = new Map<string, CaseDemand>();
  // Slice 4: demands entailed by wider-sort certificates, kept as their OWN
  // demand objects (provenance = the certifying events only) so the
  // outside-existence property ablates on exactly those events.
  const widerDemands = new Map<string, CaseDemand>();
  // Slice 5: compound demands, their own family entirely — they never join
  // the add/mul pools (P0/P1/R0/R1 semantics stay byte-identical).
  const compoundDemands = new Map<string, CaseDemand>();
  const consumed: string[] = [];
  const unconsumed: string[] = [];
  const universes = new Set<string>();

  for (const record of records) {
    const inner = innerWitnessOf(record);

    // Slice 5: the compound family is handled whole (its demand carries a
    // coefficient and the opaque axis evidence — outside the pair form).
    if (inner?.kind === 'compound-sort-certificate') {
      consumed.push(record.recordId);
      const u = universeOf(record);
      if (u !== null) universes.add(u);
      const { coeff, offset, target } = inner.parse;
      const key = demandKey('linear', offset, target, coeff);
      const existing = compoundDemands.get(key);
      if (existing) {
        existing.provenance.push(record.recordId);
      } else {
        compoundDemands.set(key, {
          op: 'linear',
          coeff,
          addend: offset,
          target,
          axes: [...inner.axesNeeded],
          prerequisites: inner.intermediates.map((it) => ({ ...it })),
          equation: Eq(Add(Mul(C(coeff), V('u')), C(offset)), C(target)) as MathEquation,
          provenance: [record.recordId],
          families: ['compound-sort-certificate'],
        });
      }
      continue;
    }
    let pair: { op: 'add' | 'mul'; addend: number; target: number } | null = null;
    let family: 'evaluation-deficit' | 'existential-certificate' | 'euclidean-remainder' | 'wider-sort-existential-certificate' | null = null;

    if (inner?.kind === 'evaluation-deficit') {
      // The refused take-away IS the demand: an object u with
      // u + subtrahend = minuend (the event certifies no current object is).
      pair = { op: 'add', addend: inner.subtrahend, target: inner.minuend };
      family = 'evaluation-deficit';
    } else if (inner?.kind === 'existential-certificate' && inner.unrestrictedSAT === true) {
      // The certificate says: no object of the recorded universe solves the
      // pose, but an object outside it does. The demand structure comes from
      // the recorded pose itself.
      pair = demandFromPose(record.pose);
      family = 'existential-certificate';
    } else if (inner?.kind === 'euclidean-remainder') {
      // The refused product pose IS the demand: an object u with
      // u × divisor = dividend (the event certifies no current object is,
      // and carries the nearest decomposition's nonzero remainder).
      pair = { op: 'mul', addend: inner.divisor, target: inner.dividend };
      family = 'euclidean-remainder';
    } else if (inner?.kind === 'wider-sort-existential-certificate') {
      // Slice 4: the certificate says no object of the recorded sort solves
      // the pose, but an object of a WIDER sort does. The demand structure
      // comes from the recorded pose (this family is pose-carried, like the
      // additive certificate family).
      pair = demandFromPose(record.pose);
      family = 'wider-sort-existential-certificate';
    }

    if (pair === null || family === null) {
      unconsumed.push(record.recordId);
      continue;
    }

    consumed.push(record.recordId);
    const u = universeOf(record);
    if (u !== null) universes.add(u);

    const key = demandKey(pair.op, pair.addend, pair.target);
    const existing = demands.get(key);
    if (existing) {
      existing.provenance.push(record.recordId);
      if (!existing.families.includes(family)) existing.families.push(family);
    } else {
      demands.set(key, {
        op: pair.op,
        addend: pair.addend,
        target: pair.target,
        equation: (pair.op === 'add'
          ? Eq(Add(V('u'), C(pair.addend)), C(pair.target))
          : Eq(Mul(V('u'), C(pair.addend)), C(pair.target))) as MathEquation,
        provenance: [record.recordId],
        families: [family],
      });
    }

    // Slice 4: the wider-sort family ALSO accumulates its own demand view,
    // provenance-restricted to the certifying events (see widerDemands note).
    if (family === 'wider-sort-existential-certificate') {
      const wExisting = widerDemands.get(key);
      if (wExisting) {
        wExisting.provenance.push(record.recordId);
      } else {
        widerDemands.set(key, {
          op: pair.op,
          addend: pair.addend,
          target: pair.target,
          equation: (pair.op === 'add'
            ? Eq(Add(V('u'), C(pair.addend)), C(pair.target))
            : Eq(Mul(V('u'), C(pair.addend)), C(pair.target))) as MathEquation,
          provenance: [record.recordId],
          families: ['wider-sort-existential-certificate'],
        });
      }
    }
  }

  const allDemands = [...demands.values()];
  const addDemands = allDemands.filter((d) => d.op === 'add');
  const mulDemands = allDemands.filter((d) => d.op === 'mul');
  const provenanceOf = (ds: CaseDemand[]): string[] => [...new Set(ds.flatMap((d) => d.provenance))];
  const properties: ForcedProperty[] = [];

  if (addDemands.length > 0) {
    properties.push({
      id: 'P0-outside-universe',
      forcedness: 'instance-forced',
      statement:
        'Every solution object demanded below lies OUTSIDE the recorded universe: each source event is a typed '
        + 'refusal certifying that no object of that universe satisfies its equation (and, where certified, that '
        + 'an object outside it does). The extension therefore requires NEW objects, not a rearrangement of '
        + 'existing ones.',
      demands: addDemands,
      provenance: provenanceOf(addDemands),
    });
    properties.push({
      id: 'P1-instance-solutions',
      forcedness: 'instance-forced',
      statement:
        'For each recorded refusal pair (target, addend): the extended universe must contain an object u with '
        + 'u + addend = target. Each demand is entailed by the specific recorded event(s) in its provenance.',
      demands: addDemands,
      provenance: provenanceOf(addDemands),
    });
  }

  const zeroSum = addDemands.filter((d) => d.target === 0);
  if (zeroSum.length > 0) {
    properties.push({
      id: 'P2-zero-sum-partners',
      forcedness: 'instance-forced',
      statement:
        'For each recorded refusal with target 0: the extended universe must contain, for that addend b, an '
        + 'object u with u + b = 0 — a zero-sum partner of b. Entailed only by the target-0 events.',
      demands: zeroSum,
      provenance: provenanceOf(zeroSum),
    });
  }

  if (addDemands.length >= 2) {
    properties.push({
      id: 'P1G-family-generalization',
      forcedness: 'inductive-generalization',
      statement:
        'PATTERN CLAIM over the recorded family (labelled, not forced): every recorded demand has target < '
        + 'addend + target-shortfall structure u = target − addend outside the universe; the family suggests the '
        + 'extended universe answers u + b = a for ALL object pairs (a, b), not only the recorded ones. Finitely '
        + 'many events cannot force this universal — it is scored on held-out pairs and carries its grade openly.',
      demands: addDemands,
      provenance: provenanceOf(addDemands),
    });
  }

  // Slice 4: the outside-existence property for the wider-sort-certified
  // demands. Emitted ONLY when certifying records exist — with none (e.g.
  // slice 2's composed events), behaviour is byte-identical to slice 2: no
  // R0, and the stated absence below remains in notForced.
  const widerDemandList = [...widerDemands.values()];
  if (widerDemandList.length > 0) {
    properties.push({
      id: 'R0-outside-universe',
      forcedness: 'instance-forced',
      statement:
        'Every solution object demanded here lies OUTSIDE the recorded sort: each source event carries a '
        + 'certificate that no object of the recorded sort satisfies its pose while an object of a WIDER sort '
        + 'does. The extension therefore requires NEW objects, not a rearrangement of existing ones.',
      demands: widerDemandList,
      provenance: provenanceOf(widerDemandList),
    });
  }

  if (mulDemands.length > 0) {
    // NOTE (slice 2, revised in slice 4): the outside-universe property for
    // this family is emitted ABOVE exactly when wider-sort certificates are
    // recorded ('euclidean-remainder' events alone carry no such
    // certificate — their in-closure verdict has a sort ceiling and is
    // identical for needs-new-object-family and unsolvable-anywhere). What
    // the events DO force is recorded below; what they cannot force lands
    // in notForced.
    properties.push({
      id: 'R1-instance-solutions',
      forcedness: 'instance-forced',
      statement:
        'For each recorded product-form refusal (dividend, divisor): the extended universe must contain an '
        + 'object u with u × divisor = dividend. Each event certifies no object of the recorded universe '
        + 'satisfies it, and carries the nearest decomposition dividend = quotient·divisor + remainder with '
        + 'remainder ≠ 0. Each demand is entailed by the specific recorded event(s) in its provenance.',
      demands: mulDemands,
      provenance: provenanceOf(mulDemands),
    });
    const unitProduct = mulDemands.filter((d) => d.target === 1);
    if (unitProduct.length > 0) {
      properties.push({
        id: 'R2-unit-product-partners',
        forcedness: 'instance-forced',
        statement:
          'For each recorded product-form refusal with dividend 1: the extended universe must contain, for '
          + 'that divisor b, an object u with u × b = 1 — a unit-product partner of b. Entailed only by the '
          + 'dividend-1 events.',
        demands: unitProduct,
        provenance: provenanceOf(unitProduct),
      });
    }
    if (mulDemands.length >= 2) {
      properties.push({
        id: 'R1G-family-generalization',
        forcedness: 'inductive-generalization',
        statement:
          'PATTERN CLAIM over the recorded product family (labelled, not forced): the family suggests the '
          + 'extended universe answers u × b = a for ALL object pairs (a, b) with b ≠ 0, not only the recorded '
          + 'ones. Finitely many events cannot force this universal — it is scored on held-out pairs and '
          + 'carries its grade openly.',
        demands: mulDemands,
        provenance: provenanceOf(mulDemands),
      });
    }
  }

  // Slice 5: the compound property — instance-forced, one per case, entailed
  // only by compound-sort-certificate events. Axis names and intermediates
  // ride the demands opaquely (recorded evidence, never interpreted here).
  const compoundDemandList = [...compoundDemands.values()];
  if (compoundDemandList.length > 0) {
    properties.push({
      id: 'C1-compound-instance-solutions',
      forcedness: 'instance-forced',
      statement:
        'For each recorded compound refusal (coeff, addend, target): the extended universe must contain an '
        + 'object u with coeff·u + addend = target. Each source event certifies that no object of the recorded '
        + 'sort satisfies it, that an object of the full composed sort does, AND that each certified axis is '
        + 'individually necessary (granting any one axis alone stays refused) — the demand requires the '
        + 'CONJUNCTION of the certified axis capabilities. Each demand is entailed by the specific recorded '
        + 'event(s) in its provenance.',
      demands: compoundDemandList,
      provenance: provenanceOf(compoundDemandList),
    });
  }

  return {
    sourceUniverse: [...universes].join(',') || '(none recorded)',
    consumedRecordIds: consumed,
    unconsumedRecordIds: unconsumed,
    properties,
    notForced: [
      'an order relation on the new objects — no recorded event constrains how new objects compare',
      'uniqueness of each solution object — a property of the existing operation, not entailed by the refusal events',
      'behavior of other recorded operations (e.g. mul) on the new objects — no boundary events about them were recorded',
      ...(mulDemands.length > 0 && widerDemands.size === 0
        ? ['outside-existence for the product-form family — the recorded refusals carry no wider-sort '
           + 'certificate (their in-closure verdict is identical for needs-new-object-family and '
           + 'unsolvable-anywhere); certifying it is part of the stated-missing recording']
        : []),
      ...(compoundDemandList.length > 0
        ? ['a universal claim over the compound family — each compound demand is instance-forced by its own '
           + 'per-axis certificate; finitely many events cannot force the family universal']
        : []),
    ],
  };
}
