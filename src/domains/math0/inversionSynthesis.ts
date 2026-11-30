// domains/math0/inversionSynthesis.ts — R0.5 Phase 4: INVERSION-GUIDED
// SYNTHESIS over receipt-admitted representation schemas (Opus-5, 2026-07-25).
//
// WHY. Phase 3 located the blocker: the cross-premise crossing program EXISTS
// and produces the goal, but blind forward enumeration reaches it only at index
// 152,027 (n=2) and beyond 600,000 (n=3). Raising the cap is not the remedy —
// the cost grows with n. Humans do not enumerate; they read the GOAL'S
// STRUCTURE and work backward into subgoals (means–ends analysis). ECN already
// owns that machinery: the direct-producer certifier inverts goals to prove
// DIRECT-PRODUCER-ABSENT. It simply was never told about admitted extensions.
//
// WHAT THIS IS NOT. This is not the deleted `extensionProgramFor`, which was a
// hand-written product-congruence-shaped fold — I wrote the answer. This kernel
// branches on NO family. The mapping from "target node kind" to "schema that
// can build it" comes from each family's DECLARED effect schema in the frozen
// authority. Add a seventh family tomorrow and this file needs no edit.
//
// DECLARED, THEN CORROBORATED (Sol review point 2). An earlier version of this
// kernel derived the output kind purely by PROBING — applying the denotation to
// two terms and reading the result's kind. That works for unconditional binary
// constructors like today's six and would quietly give the wrong answer for a
// guarded, partial, context-dependent or polymorphic extension. Probing is
// therefore a CHECK on the declaration, never the schema authority. Declaration
// and probe must agree or the schema contributes NOTHING, and guarded schemas
// are refused outright until a decomposition contract for them exists.
//
// TWO IDENTITIES, BOTH BOUND (Sol review point 1). A candidate program names an
// EPHEMERAL activation id (`extId`); the thing that survives a session is the
// CANONICAL semantic identity (`familyId`). Synthesis, execution and evidence
// all share the activation identity — a spike that verified under a different
// extId than it synthesised under produced a false refutation. Deduplication
// and later restoration use the semantic normal form instead, so the same
// discovery made in two sessions is recognised as one.
//
// Inspecting your own goal is not cheating; a solver is entitled to look at
// what it must prove. The forbidden shortcut is reading an EXPECTED ANSWER, or
// having target-specific code manufacture a known program. Neither happens
// here.
//
// AUTHORITY SEPARATION (binding). Inversion PROPOSES only:
//
//     backward synthesis proposes → forward interpretation executes
//                                 → the native judge accepts
//
// Nothing in this file declares soundness, admission, use, or success. Every
// candidate is re-verified by forward interpretation before it is returned, and
// acceptance remains the ordinary pipeline's business.
//
// SAME KERNEL, TWO AUTHORITY STATES. Under the original grammar this inversion
// yields DIRECT-PRODUCER-ABSENT; under the original grammar PLUS an admitted
// schema it yields the crossing. Those are not contradictory certificates —
// they are the same question asked of two different authorities, which is why
// every result here carries the authority digest and the active extension ids.

import { MathExpr, MathEquation, printExpr, printEquation, V } from './ast';
import { interpretEq, progEqToString } from './primitives';
import type { ProgEq, ProgExpr } from './primitives';
import { resolveDenotation, registryDigest, effectSchemaOf } from './math0SemanticFamilyAuthority';
import { injections } from './directProducerCertificate';
import { activeExtensionIds, activeExtensionFamily, activeExtensionDefinition } from './representationExtension';
import { matchDefinition, declaredOutputKind, instantiate as instantiateDef } from './definedSymbol';
import type { DefBody } from './definedSymbol';

/** Hard ceiling on emitted ways per subterm, mirroring the certifier's. */
export const INVERSION_WAYS_CEILING = 20000;

export class InversionSynthesisError extends Error {
  constructor(
    public readonly code: 'INVERSION-UNSUPPORTED-FRAGMENT' | 'INVERSION-BUDGET-INVALID',
    detail: string,
  ) {
    super(`${code}: ${detail}`);
    this.name = 'InversionSynthesisError';
  }
}

/** A schema the executor has ADMITTED, carrying BOTH identities. */
export interface AdmittedSchemaView {
  /** ephemeral, session-scoped activation identity — what programs name */
  readonly extId: string;
  /** canonical semantic identity — what survives across sessions */
  readonly familyId: string;
  /** the DECLARED output kind, corroborated by probing */
  readonly resultKind: string;
  readonly corroborated: boolean;
  /** present iff this is a DEFINED symbol — inverted by MATCHING, not by
   *  decomposing the target's children (see matchDefinition) */
  readonly definition?: DefBody;
}

/** Why an active schema was excluded from inversion. Absence is never silent. */
export interface SchemaExclusion {
  readonly extId: string;
  readonly familyId: string;
  readonly reason: 'NO-DECLARED-EFFECT-SCHEMA' | 'GUARDED-NO-DECOMPOSITION-CONTRACT'
    | 'DECLARATION-PROBE-MISMATCH' | 'DENOTATION-UNAPPLICABLE';
  readonly detail: string;
}

/** Resolve admitted schemas from DECLARED effect schemas, corroborated by
 *  behavioural probing. Fail-closed: any disagreement excludes the schema. */
export function admittedSchemaViews(): { views: AdmittedSchemaView[]; excluded: SchemaExclusion[] } {
  const probeL = V('QQprobeL'), probeR = V('QQprobeR');
  const views: AdmittedSchemaView[] = [];
  const excluded: SchemaExclusion[] = [];
  for (const extId of activeExtensionIds()) {
    const familyId = activeExtensionFamily(extId);
    if (familyId === undefined) continue;
    // DEFINED SYMBOL: its contract comes from its own definition, which IS the
    // declaration — read off the structure, corroborated by instantiation.
    const definition = activeExtensionDefinition(extId);
    if (definition !== undefined) {
      const declaredKind = declaredOutputKind(definition);
      const probed = instantiateDef(definition, probeL, probeR).kind;
      if (declaredKind !== probed) {
        excluded.push({ extId, familyId, reason: 'DECLARATION-PROBE-MISMATCH',
          detail: `definition declares '${declaredKind}', instantiation built '${probed}'` });
        continue;
      }
      views.push({ extId, familyId, resultKind: declaredKind, corroborated: true, definition });
      continue;
    }
    const declared = effectSchemaOf(familyId);
    if (declared === undefined) {
      excluded.push({ extId, familyId, reason: 'NO-DECLARED-EFFECT-SCHEMA',
        detail: 'the frozen authority declares no effect schema for this family' });
      continue;
    }
    if (declared.guarded) {
      excluded.push({ extId, familyId, reason: 'GUARDED-NO-DECOMPOSITION-CONTRACT',
        detail: 'inversion refuses guarded schemas: applicability is conditional and no decomposition contract exists' });
      continue;
    }
    let probedKind: string;
    try {
      probedKind = resolveDenotation(familyId)(probeL, probeR).kind;
    } catch (e) {
      excluded.push({ extId, familyId, reason: 'DENOTATION-UNAPPLICABLE', detail: String(e).slice(0, 120) });
      continue;
    }
    if (probedKind !== declared.outputKind) {
      // A projection declares a sentinel outputKind and probes as 'var' — it
      // lands here by design, and can never be selected by inversion.
      excluded.push({ extId, familyId, reason: 'DECLARATION-PROBE-MISMATCH',
        detail: `declared '${declared.outputKind}', probe built '${probedKind}'` });
      continue;
    }
    views.push({ extId, familyId, resultKind: declared.outputKind, corroborated: true });
  }
  return { views, excluded };
}

/** SEMANTIC NORMAL FORM: the program with every ephemeral activation id
 *  replaced by its canonical family id. Two sessions produce different extIds
 *  and the same normal form, which is what deduplication and restoration need. */
export function semanticNormalForm(prog: ProgEq, views: readonly AdmittedSchemaView[]): string {
  const byExt = new Map(views.map((v) => [v.extId, v.familyId]));
  const walk = (e: ProgExpr): string => {
    const o = e as unknown as { op: string; extId?: string; l?: ProgExpr; r?: ProgExpr; of?: ProgExpr; i?: number };
    if (o.op === 'extBinary') return `EXT<${byExt.get(o.extId!) ?? `UNKNOWN:${o.extId!}`}>(${walk(o.l!)}, ${walk(o.r!)})`;
    if (o.l !== undefined && o.r !== undefined) return `${o.op}(${walk(o.l)}, ${walk(o.r)})`;
    if (o.of !== undefined) return `${o.op}(${walk(o.of)})`;
    return `${o.op}${o.i !== undefined ? `#${o.i}` : ''}`;
  };
  return `EQ(${walk(prog.l)}, ${walk(prog.r)})`;
}

/** Binary children of a MathExpr node, or null for leaves. Structural only. */
function childrenOf(e: MathExpr): { left: MathExpr; right: MathExpr } | null {
  const anyE = e as unknown as { left?: MathExpr; right?: MathExpr };
  if (anyE.left !== undefined && anyE.right !== undefined) {
    return { left: anyE.left, right: anyE.right };
  }
  return null;
}

interface Ways { ways: ProgExpr[]; truncated: boolean }

/** All programs building term `T` from `inputs`, using premise projections,
 *  the base constructors, and any admitted schema whose RESULT KIND matches
 *  `T`'s kind. Memoised by target-subterm × input signature × authority. */
function waysToBuildExt(
  T: MathExpr,
  inputs: readonly MathEquation[],
  schemasByKind: ReadonlyMap<string, readonly AdmittedSchemaView[]>,
  memo: Map<string, Ways>,
  inputSig: string,
): Ways {
  const key = `${inputSig}|${printExpr(T)}`;
  const hit = memo.get(key);
  if (hit !== undefined) return hit;

  const out: ProgExpr[] = [];
  let truncated = false;
  const tp = printExpr(T);

  // 1. PREMISE PROJECTIONS. Every leaf a candidate can use must be reachable
  //    from an actual input premise — this is what stops goal material that
  //    appears in NO premise from being copied into a program.
  for (let i = 0; i < inputs.length; i++) {
    for (const [side, root] of [['inLeft', inputs[i].left], ['inRight', inputs[i].right]] as const) {
      const stack: Array<{ e: MathExpr; p: ProgExpr }> = [{ e: root, p: { op: side, i } as ProgExpr }];
      while (stack.length > 0) {
        const { e, p } = stack.pop()!;
        if (printExpr(e) === tp) out.push(p);
        // ARG0/ARG1 remain opaque to non-additive families (QA-093).
        if (e.kind === 'add' || e.kind === 'sub') {
          stack.push({ e: e.left, p: { op: 'arg0', of: p } });
          stack.push({ e: e.right, p: { op: 'arg1', of: p } });
        }
      }
    }
  }

  const kids = childrenOf(T);
  if (kids !== null) {
    // 2. BASE CONSTRUCTORS — the grammar's own, unchanged.
    const baseOp = T.kind === 'add' ? 'makeAdd' : T.kind === 'sub' ? 'makeSub' : null;
    // 3. ADMITTED SCHEMAS whose result kind matches this target node.
    const schemas = schemasByKind.get(T.kind) ?? [];

    // DEFINED SYMBOLS invert by MATCHING the whole target against the
    // definition and solving for the holes — their children are NOT the
    // target's children, so structural decomposition would miss them entirely.
    for (const s of schemasByKind.get(T.kind) ?? []) {
      if (s.definition === undefined) continue;
      const bound = matchDefinition(s.definition, T);
      if (bound === null) continue;
      const h0 = bound.get(0), h1 = bound.get(1);
      // An unbound hole is unconstrained: the definition ignores it, so any
      // legally built term may fill that argument position.
      const waysFor = (m: MathExpr | undefined): Ways =>
        m === undefined
          ? waysToBuildExt(inputs[0].left, inputs, schemasByKind, memo, inputSig)
          : waysToBuildExt(m, inputs, schemasByKind, memo, inputSig);
      const a = waysFor(h0), b = waysFor(h1);
      truncated = truncated || a.truncated || b.truncated;
      for (const x of a.ways) {
        for (const y of b.ways) {
          out.push({ op: 'extBinary', extId: s.extId, l: x, r: y } as ProgExpr);
          if (out.length > INVERSION_WAYS_CEILING) {
            const res = { ways: out, truncated: true };
            memo.set(key, res); return res;
          }
        }
      }
    }

    if (baseOp !== null || schemas.length > 0) {
      const l = waysToBuildExt(kids.left, inputs, schemasByKind, memo, inputSig);
      const r = waysToBuildExt(kids.right, inputs, schemasByKind, memo, inputSig);
      truncated = truncated || l.truncated || r.truncated;
      for (const a of l.ways) {
        for (const b of r.ways) {
          if (baseOp !== null) out.push({ op: baseOp, l: a, r: b } as ProgExpr);
          for (const s of schemas) {
            if (s.definition !== undefined) continue;   // handled by matching above
            out.push({ op: 'extBinary', extId: s.extId, l: a, r: b } as ProgExpr);
          }
          if (out.length > INVERSION_WAYS_CEILING) {
            const res = { ways: out, truncated: true };
            memo.set(key, res);
            return res;
          }
        }
      }
    }
  }

  const res = { ways: out, truncated };
  memo.set(key, res);
  return res;
}

export interface SynthesisRequest {
  readonly premises: readonly MathEquation[];
  readonly goal: MathEquation;
  readonly candidateBudget: number;
}

export interface SynthesisResult {
  /** normalised, deduplicated, each RE-VERIFIED by forward interpretation */
  readonly candidates: readonly ProgEq[];
  readonly consideredBeforeVerification: number;
  readonly truncated: boolean;
  /** which authority and which admitted schemas produced this result */
  readonly authorityDigest: string;
  /** ephemeral activation identities that were usable for inversion */
  readonly activeExtIds: readonly string[];
  /** canonical semantic identities behind those activations */
  readonly semanticFamilyIds: readonly string[];
  /** semantic normal form of each candidate — stable across sessions */
  readonly candidateSemanticForms: readonly string[];
  /** active schemas inversion REFUSED to use, and why. Never silent. */
  readonly excludedSchemas: readonly SchemaExclusion[];
}

/** Synthesise candidate programs by inverting the goal.
 *
 *  Takes ONLY premises, goal and a budget. It cannot be handed a problem id, a
 *  family id, an expected answer, grader data, a caller-authored program, or a
 *  denotation function — the admitted schemas are read from executor state and
 *  their meanings come from the frozen authority. */
export function synthesizeTowardGoal(req: SynthesisRequest): SynthesisResult {
  if (!Number.isInteger(req.candidateBudget) || req.candidateBudget <= 0) {
    throw new InversionSynthesisError('INVERSION-BUDGET-INVALID',
      `candidateBudget must be a positive integer, got ${String(req.candidateBudget)}`);
  }
  const { views, excluded } = admittedSchemaViews();
  const byKind = new Map<string, AdmittedSchemaView[]>();
  for (const v of views) {
    const list = byKind.get(v.resultKind) ?? [];
    list.push(v);
    byKind.set(v.resultKind, list);
  }

  // QUANTIFY OVER ORDERED INPUT TUPLES, exactly as `completeDirectProducers`
  // does. An earlier version inverted only against the premises in their given
  // order and MISSED producers that use them permuted — the completeness
  // control caught it against the certifier. `injections` is imported from the
  // certifier rather than reimplemented, so there is one definition, not two.
  const memo = new Map<string, Ways>();
  const candidates = new Map<string, ProgEq>();
  let considered = 0;
  let truncated = false;
  const goalPrinted = printEquation(req.goal);
  const n = req.premises.length;

  outer:
  for (let k = 1; k <= n; k++) {
    for (const asg of injections(n, k)) {
      const inputs = asg.map((i) => req.premises[i]);
      const inputSig = inputs.map((p) => printEquation(p)).join(';');
      const ls = waysToBuildExt(req.goal.left, inputs, byKind, memo, inputSig);
      const rs = waysToBuildExt(req.goal.right, inputs, byKind, memo, inputSig);
      truncated = truncated || ls.truncated || rs.truncated;
      for (const l of ls.ways) {
        for (const r of rs.ways) {
          considered++;
          if (considered > req.candidateBudget) { truncated = true; break outer; }
          const prog: ProgEq = { op: 'makeEq', l, r };
          const printed = progEqToString(prog);
          if (candidates.has(printed)) continue;
          // FORWARD RE-VERIFICATION under SOME ordered tuple of the problem's
          // own premises — the certifier's self-check, same shape. Inversion
          // proposes; interpretation decides whether the proposal really
          // produces the goal. Soundness and admission stay with the judge.
          let verified = false;
          for (const t of injections(n, k)) {
            const e = interpretEq(prog, t.map((i) => req.premises[i]));
            if (e !== undefined && printEquation(e) === goalPrinted) { verified = true; break; }
          }
          if (verified) candidates.set(printed, prog);
        }
      }
    }
  }

  const finalists = [...candidates.values()];
  return {
    candidates: finalists,
    consideredBeforeVerification: considered,
    truncated,
    authorityDigest: registryDigest(),
    activeExtIds: views.map((v) => v.extId).sort(),
    semanticFamilyIds: [...new Set(views.map((v) => v.familyId))].sort(),
    candidateSemanticForms: finalists.map((c) => semanticNormalForm(c, views)),
    excludedSchemas: excluded,
  };
}
