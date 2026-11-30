// math0/licensedConstruction.ts — the math0 ADAPTER for earned-vocabulary licenses.
//
// CAPTURE-MODE (2026-07-02, Fable 5). The registry (core/governance/earnedVocabulary.ts)
// licenses operator NAMES; this adapter binds licensed names to math0 AST node builders.
// The builder table is DATA (which opaque binary nodes the substrate can represent) —
// presence in the table grants NOTHING; only a live construct-license does.
//
// CONSTRUCTION ≠ DECOMPOSITION: this module can BUILD licensed nodes. It cannot and
// does not read children out of posed opaque nodes — ARG0/ARG1 stay closed on mul/pow
// (QA-093, primitives.ts), and no API here touches problem data.

import { MathExpr, MathEquation, Mul, Pow, C, printExpr } from './ast';
import { EarnedVocabularyRegistry, VocabProvenance } from '../../core/governance/earnedVocabulary';
import { DefExpr, instantiate } from './definitionSynthesis';
import { Math0Verifier } from './verifier';

/** Opaque binary AST nodes the math0 substrate can represent. DATA, not a grant:
 *  pow is listed and yet unconstructible today (no license until POW is earned). */
export const MATH0_BINARY_NODE_BUILDERS: Record<string, (l: MathExpr, r: MathExpr) => MathExpr> = {
  mul: Mul,
  pow: Pow,
};

export interface LicensedTerm {
  expr: MathExpr;
  provenance: VocabProvenance;   // the constructed term carries its license's receipt
  opName: string;
}

/** Construct a licensed operator term. Returns undefined (never throws) when the
 *  license is absent/revoked, the arity mismatches, or the substrate has no node. */
export function constructLicensedOp(
  registry: EarnedVocabularyRegistry<DefExpr>,
  opName: string, l: MathExpr, r: MathExpr,
): LicensedTerm | undefined {
  const lic = registry.getConstructLicense(opName);
  if (!lic || lic.arity !== 2) return undefined;
  const build = MATH0_BINARY_NODE_BUILDERS[opName];
  if (!build) return undefined;
  const expr = build(l, r);
  LICENSE_BUILT.set(expr as object, { opName, registry });   // constructLicensedOp carries the same brand
  return { expr, provenance: lic.provenance, opName };
}

/** A licensed-builder lookup for the definition-synthesis grammar: resolves an op
 *  name to a node builder IFF a live construct-license exists. This closure is the
 *  tower-ablation lever — revoke the license and the builder disappears. */
// CODEX FIX (Chunk H gate failure 4): the construction license is PHYSICAL — nodes
// built through a live license carry an unexported WeakSet brand. Downstream gates
// (e.g. finiteRiemannSum) can require that mul/pow nodes in a consumed body were
// LICENSE-BUILT, distinguishing earned constructions from raw-constructor smuggling.
// The brand cannot be fabricated from outside this module.
// DEEP-ADVERSARIAL UPGRADE (Codex round 2): the brand is a WeakMap carrying the
// BIRTH RECORD (opName + issuing registry). Consumption-time checks verify:
//  (1) the node still IS what was licensed (kind === recorded op — mutation caught),
//  (2) the license is STILL LIVE in the issuing registry (revocation caught).
// Brands are live gates, not birth souvenirs — the tower's revocability doctrine.
const LICENSE_BUILT = new WeakMap<object, { opName: string; registry: EarnedVocabularyRegistry<DefExpr> }>();
export function wasLicenseBuilt(node: MathExpr): boolean { return LICENSE_BUILT.has(node as object); }
export function licenseBrandLive(node: MathExpr): boolean {
  const rec = LICENSE_BUILT.get(node as object);
  return !!rec && (node as any).kind === rec.opName && !!rec.registry.getConstructLicense(rec.opName);
}

export function licensedBuilderLookup(registry: EarnedVocabularyRegistry<DefExpr>) {
  return {
    get(opName: string): ((l: MathExpr, r: MathExpr) => MathExpr) | undefined {
      const lic = registry.getConstructLicense(opName);
      if (!lic || lic.arity !== 2) return undefined;
      const raw = MATH0_BINARY_NODE_BUILDERS[opName];
      if (!raw) return undefined;
      return (l: MathExpr, r: MathExpr) => {
        const node = raw(l, r);
        LICENSE_BUILT.set(node as object, { opName, registry });   // birth record: op + issuing registry
        return node;
      };
    },
  };
}

/** Gate 2.3 — ELIMINABILITY spot-check (the cash-out requirement / anti-definition-gaming):
 *  for sampled concrete counts, the licensed word must expand to its registered body and
 *  Z3-verify equal. A fake/wrong registered body FAILS here even though the node's native
 *  Z3 semantics would happily verify downstream uses. Run before consuming a license. */
export async function eliminabilitySpotCheck(
  registry: EarnedVocabularyRegistry<DefExpr>,
  opName: string,
  verifier: Math0Verifier,
  samples: { t: MathExpr; n: number }[],
): Promise<{ ok: boolean; note: string }> {
  const lic = registry.getConstructLicense(opName);
  if (!lic) return { ok: false, note: `no live construct-license for '${opName}'` };
  const liveDependencies = licensedBuilderLookup(registry);
  // A definition may cash out through already-earned dependencies, but never
  // through the operator being validated. Otherwise POW := POW(P0,P1) could
  // construct the native node and certify itself without an eliminable body.
  const cashOutLookup = {
    get(dependencyName: string): ((l: MathExpr, r: MathExpr) => MathExpr) | undefined {
      return dependencyName === opName ? undefined : liveDependencies.get(dependencyName);
    },
  };
  for (const s of samples) {
    const word = constructLicensedOp(registry, opName, s.t, C(s.n));
    if (!word) return { ok: false, note: 'construction refused' };
    let cashed: MathExpr | undefined;
    try {
      cashed = instantiate(lic.body, [s.t, C(s.n)], cashOutLookup);
    } catch (error) {
      return {
        ok: false,
        note: `body cash-out fault at (${printExpr(s.t)}, ${s.n}): ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    if (!cashed) return { ok: false, note: `body not instantiable at (${printExpr(s.t)}, ${s.n})` };
    const v = await verifier.verify([], `${printExpr(word.expr)} = ${printExpr(cashed)}`);
    if (!(v.ok && v.decider === 'z3')) {
      return { ok: false, note: `SPOT-CHECK FAILED at (${printExpr(s.t)}, ${s.n}): ${printExpr(word.expr)} ≠ ${printExpr(cashed)} — the word does not cash out to its registered body` };
    }
  }
  return { ok: true, note: `${samples.length}/${samples.length} expansions verify — the word cashes out` };
}
