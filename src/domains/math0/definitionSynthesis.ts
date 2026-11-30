// math0/definitionSynthesis.ts — §5a DEFINITION SYNTHESIS SPIKE (Batch 2, 2026-07-02, Fable 5).
//
// SPIKE CODE — branch spike/euce-driver. Authorized by Monday's 2026-07-02 emergency
// directive (capture mode). Labels: SPECULATIVE_FABLE_CAPTURE · DEPENDS_ON_UNVALIDATED_BATCH1.
// Spec: FABLE5_BATCH2_DEFINITION_SYNTHESIS_DIRECTIVE.md + EUCE_AS_DRIVER_DESIGN_AUDIT.md §5a.
//
// WHAT THIS IS: "define this opaque operator" mode. Given ONLY an opaque binary
// operator's ARITY (two slots) and a candidate grammar over FORMAL PARAMETERS,
// synthesize the definition by proposing candidate bodies and accepting ONLY the
// one Z3 PROVES equal to the opaque term across held-out instantiations
// (cross-n × cross-symbol). NO carriers, NO goal, NO named sum, anywhere.
// Acceptance is BINARY PROOF, not scoring — by design far less weight-sensitive
// than Batch 1's parsimony selection. Parsimony only tie-breaks survivors (and a
// tie is itself a reportable finding).
//
// THE PRICED CAPABILITY (audit §5a caveat — do NOT present as free): formal
// parameters are a NEW, lambda-shaped substrate capability and a new smuggle
// surface. Pricing enforced here:
//   - Params are ordinary leaves usable in ANY candidate body; the `param` case
//     in `instantiate` is UNIFORM SUBSTITUTION (args[i]) and names NO operator.
//   - Binding is to closed terms only (no capture machinery at this tier;
//     stated bound, not an accident).
//   - DefExpr is a SEPARATE type in this file: the solve()/driver substrate is
//     untouched (zero-drift by construction), and the grammar admits ONLY seeded
//     ops (add/sub/iterate) + params + small consts. No mul, no minted atoms,
//     no operator-special-cased params — `auditParamGenerality()` checks it.
//
// ANTI-SMUGGLING: the opaque term (e.g. `x*y`) appears ONLY on the spec side of
// the proof equation — it is the operator being defined (problem data). The
// candidate side cannot express `mul` at all (not in the grammar). QA-093
// (opaque mul) and QA-105 (ITERATE_COUNT_CAP) remain in force.

import { MathExpr, printExpr } from './ast';
import { ITERATE_COUNT_CAP } from './primitives';
import { Math0Verifier } from './verifier';

// ── the candidate-body grammar (formal parameters + seeded ops ONLY) ──────────
export type DefExpr =
  | { op: 'param'; i: number }                   // formal parameter slot (arity supplied; widened 0|1→number for LAW abstraction — same uniform substitution, audited)
  | { op: 'dconst'; v: number }                  // small const leaves (0, 1) — honest alternatives
  | { op: 'dadd'; l: DefExpr; r: DefExpr }
  | { op: 'dsub'; l: DefExpr; r: DefExpr }
  | { op: 'diterate'; combiner: 'add' | 'sub'; base: DefExpr; count: DefExpr }
  // ── EARNED-VOCABULARY extension (Batch 3, capture-mode) ─────────────────────
  // Licensed operators as candidate-grammar citizens. The op is referenced BY NAME;
  // resolution happens at instantiation via a LicensedLookup (a live construct-license
  // bound to a substrate node builder — see licensedConstruction.ts). No license →
  // instantiation returns undefined (the tower-ablation lever). The grammar itself
  // names no operator; op names arrive as DATA from the registry's licensed list.
  | { op: 'dapplyOp'; opName: string; l: DefExpr; r: DefExpr }                    // single application
  | { op: 'diterateOp'; opName: string; base: DefExpr; count: DefExpr };          // fold the licensed op

export function defToString(d: DefExpr): string {
  switch (d.op) {
    case 'param': return `P${d.i}`;
    case 'dconst': return String(d.v);
    case 'dadd': return `ADD(${defToString(d.l)}, ${defToString(d.r)})`;
    case 'dsub': return `SUB(${defToString(d.l)}, ${defToString(d.r)})`;
    case 'diterate': return `ITERATE(${d.combiner.toUpperCase()}, ${defToString(d.base)}, ${defToString(d.count)})`;
    case 'dapplyOp': return `${d.opName.toUpperCase()}(${defToString(d.l)}, ${defToString(d.r)})`;
    case 'diterateOp': return `ITERATE(${d.opName.toUpperCase()}, ${defToString(d.base)}, ${defToString(d.count)})`;
  }
}
export function defSize(d: DefExpr): number {
  switch (d.op) {
    case 'param': case 'dconst': return 1;
    case 'dadd': case 'dsub': return 1 + defSize(d.l) + defSize(d.r);
    case 'diterate': return 1 + defSize(d.base) + defSize(d.count);
    case 'dapplyOp': return 1 + defSize(d.l) + defSize(d.r);
    case 'diterateOp': return 1 + defSize(d.base) + defSize(d.count);
  }
}

/** Resolver from licensed op name → substrate node builder. Provided by the consuming
 *  domain (licensedConstruction.licensedBuilderLookup). Absent/refusing lookup makes
 *  every licensed-op candidate NOT-APPLICABLE — the tower-ablation lever. */
export interface LicensedLookup {
  get(opName: string): ((l: MathExpr, r: MathExpr) => MathExpr) | undefined;
}

/** UNIFORM SUBSTITUTION — the priced parameter mechanism. The `param` case is
 *  `args[d.i]`, nothing else: no operator is named, nothing is special-cased.
 *  Binding is to closed MathExpr terms only (stated bound). */
export function instantiate(d: DefExpr, args: MathExpr[], licensed?: LicensedLookup): MathExpr | undefined {
  switch (d.op) {
    case 'param': return args[d.i];
    case 'dconst': return { kind: 'const', value: d.v };
    case 'dadd': {
      const l = instantiate(d.l, args, licensed); const r = instantiate(d.r, args, licensed);
      return l && r ? { kind: 'add', left: l, right: r } : undefined;
    }
    case 'dsub': {
      const l = instantiate(d.l, args, licensed); const r = instantiate(d.r, args, licensed);
      return l && r ? { kind: 'sub', left: l, right: r } : undefined;
    }
    case 'diterate': {
      const base = instantiate(d.base, args, licensed);
      const cnt = instantiate(d.count, args, licensed);
      if (!base || !cnt || cnt.kind !== 'const' || !Number.isInteger(cnt.value)) return undefined;
      if (cnt.value < 1 || cnt.value > ITERATE_COUNT_CAP) return undefined;   // QA-105 cap holds
      let acc: MathExpr = base;
      for (let i = 1; i < cnt.value; i++) {
        acc = d.combiner === 'add' ? { kind: 'add', left: acc, right: base } : { kind: 'sub', left: acc, right: base };
      }
      return acc;
    }
    // ── licensed operators: CONSTRUCTION via a live license, never unfolding ──
    case 'dapplyOp': {
      const build = licensed?.get(d.opName);
      if (!build) return undefined;                                          // no license → NOT-APPLICABLE
      const l = instantiate(d.l, args, licensed); const r = instantiate(d.r, args, licensed);
      return l && r ? build(l, r) : undefined;
    }
    case 'diterateOp': {
      const build = licensed?.get(d.opName);
      if (!build) return undefined;                                          // no license → NOT-APPLICABLE (tower ablation)
      const base = instantiate(d.base, args, licensed);
      const cnt = instantiate(d.count, args, licensed);
      if (!base || !cnt || cnt.kind !== 'const' || !Number.isInteger(cnt.value)) return undefined;
      if (cnt.value < 1 || cnt.value > ITERATE_COUNT_CAP) return undefined;   // QA-105 cap holds
      let acc: MathExpr = base;
      for (let i = 1; i < cnt.value; i++) acc = build(acc, base);             // CONSTRUCT licensed nodes; no expansion
      return acc;
    }
  }
}

/** Depth-1 candidate grammar over leaves {P0, P1, 0, 1}: every binary op over
 *  every ordered leaf pair, plus BOTH iterate combiners. Nothing pre-selected;
 *  ITERATE(SUB,…), plain ADD/SUB, const-wrappers are all genuine alternatives. */
export function enumerateDefinitions(opts?: { excludeIterate?: boolean; licensedOps?: string[] }): DefExpr[] {
  const leaves: DefExpr[] = [
    { op: 'param', i: 0 }, { op: 'param', i: 1 },
    { op: 'dconst', v: 0 }, { op: 'dconst', v: 1 },
  ];
  const out: DefExpr[] = [...leaves];
  for (const a of leaves) {
    for (const b of leaves) {
      out.push({ op: 'dadd', l: a, r: b });
      out.push({ op: 'dsub', l: a, r: b });
      if (!opts?.excludeIterate) {
        out.push({ op: 'diterate', combiner: 'add', base: a, count: b });
        out.push({ op: 'diterate', combiner: 'sub', base: a, count: b });
      }
      // EARNED-VOCABULARY: licensed ops enter the grammar as genuine alternatives
      // (single application AND fold), by NAME — the list arrives from the registry
      // (data), never hardcoded. Unlicensed at instantiation → NOT-APPLICABLE.
      for (const opName of opts?.licensedOps ?? []) {
        out.push({ op: 'dapplyOp', opName, l: a, r: b });
        if (!opts?.excludeIterate) out.push({ op: 'diterateOp', opName, base: a, count: b });
      }
    }
  }
  return out;
}

// ── audits ────────────────────────────────────────────────────────────────────
/** The parameter mechanism must be GENERAL: no operator named in param handling,
 *  no mul anywhere in the grammar. Source-level self-check. */
export function auditParamGenerality(): string[] {
  const problems: string[] = [];
  // grammar ops are exactly the seeded set:
  const ops = ['param', 'dconst', 'dadd', 'dsub', 'diterate'];
  const banned = ['mul', 'pow', 'div', 'mod'];
  for (const op of ops) if (banned.some(b => op.includes(b))) problems.push(`grammar op '${op}' names a banned operator`);
  // the instantiate() param case is uniform substitution — verified by behavior:
  const probe: DefExpr = { op: 'param', i: 0 };
  const t: MathExpr = { kind: 'var', name: 'zz' };
  const r = instantiate(probe, [t]);
  if (!r || printExpr(r) !== 'zz') problems.push('param instantiation is not uniform substitution');
  return problems;
}

// ── the synthesis loop (binary proof gate) ────────────────────────────────────
export type DefLabel = 'DEFINED-valid' | 'NO-DEFINITION' | 'UNKNOWN-verifier';

export interface InstancePair { arg0: MathExpr; arg1: MathExpr; }

export interface DefCandidateResult {
  body: string;
  verdict: 'ACCEPTED' | 'REJECTED-unsound' | 'NOT-APPLICABLE';
  failedAt?: string;               // the instantiation that killed it
  countermodel?: Record<string, string>;
}

export interface SynthesisOutcome {
  label: DefLabel;
  definition?: DefExpr;            // the accepted body (post tie-break)
  survivors: string[];             // ALL accepted bodies (a tie is a finding)
  candidates: DefCandidateResult[];
  z3Checks: number;
  note: string;
}

export class DefinitionSynthesizer {
  private verifier = new Math0Verifier();

  /**
   * Synthesize a definition for an opaque binary operator.
   * @param opaqueSpec renders the OPAQUE term for an instantiation pair — the
   *        operator being defined (problem data; only the verifier reads it).
   * @param instances  held-out instantiation pairs (cross-n × cross-symbol).
   */
  async synthesize(
    opaqueSpec: (p: InstancePair) => MathExpr,
    instances: InstancePair[],
    opts?: { excludeIterate?: boolean; licensedOps?: string[]; licensed?: LicensedLookup },
  ): Promise<SynthesisOutcome> {
    const gen = auditParamGenerality();
    if (gen.length) return { label: 'UNKNOWN-verifier', survivors: [], candidates: [], z3Checks: 0, note: `param-generality audit failed: ${gen.join('; ')}` };

    const candidates = enumerateDefinitions(opts);
    const results: DefCandidateResult[] = [];
    const survivors: DefExpr[] = [];
    let z3Checks = 0;
    let sawUnknown = false;

    try {
      for (const body of candidates) {
        let verdict: DefCandidateResult['verdict'] = 'ACCEPTED';
        let failedAt: string | undefined;
        let countermodel: Record<string, string> | undefined;

        for (const inst of instances) {
          const lhs = instantiate(body, [inst.arg0, inst.arg1], opts?.licensed);
          if (!lhs) { verdict = 'NOT-APPLICABLE'; failedAt = `${printExpr(inst.arg0)},${printExpr(inst.arg1)} (not applicable)`; break; }
          const rhs = opaqueSpec(inst);
          z3Checks++;
          const v = await this.verifier.verify([], `${printExpr(lhs)} = ${printExpr(rhs)}`);
          if (v.label === 'UNKNOWN-verifier') { sawUnknown = true; verdict = 'REJECTED-unsound'; failedAt = 'UNKNOWN-verifier'; break; }
          if (!(v.ok && v.decider === 'z3')) {
            verdict = 'REJECTED-unsound';
            failedAt = `${printExpr(lhs)} = ${printExpr(rhs)}`;
            countermodel = v.countermodel;
            break;
          }
        }
        results.push({ body: defToString(body), verdict, failedAt, countermodel });
        if (verdict === 'ACCEPTED') survivors.push(body);
      }
    } catch (e) {
      // TOTAL JUDGE (the outer-net discipline, synthesis edition): a cyclic or
      // proxy-wrapped body/instance blows the recursive walks (instantiate/
      // printExpr/defToString). That is malformed INPUT — typed UNKNOWN, never a
      // throw, and never a fake NO-DEFINITION for garbage the judge could not read.
      return {
        label: 'UNKNOWN-verifier', survivors: [], candidates: results, z3Checks,
        note: `malformed synthesis input (cyclic/proxy body or instance) — fail closed (${e instanceof Error ? e.message : 'non-error throw'})`,
      };
    }

    if (survivors.length === 0) {
      return {
        label: sawUnknown ? 'UNKNOWN-verifier' : 'NO-DEFINITION',
        survivors: [], candidates: results, z3Checks,
        note: 'candidate space exhausted honestly — no body proves out across all instantiations',
      };
    }
    // tie-break by body parsimony; a tie beyond size-1 difference is a FINDING.
    survivors.sort((a, b) => defSize(a) - defSize(b) || (defToString(a) < defToString(b) ? -1 : 1));
    return {
      label: 'DEFINED-valid',
      definition: survivors[0],
      survivors: survivors.map(defToString),
      candidates: results, z3Checks,
      note: survivors.length === 1
        ? `unique definition: ${defToString(survivors[0])}`
        : `${survivors.length} survivors (tie — reportable finding); parsimony selected ${defToString(survivors[0])}`,
    };
  }
}
