// math0/lawAbstraction.ts — LAW ABSTRACTION (Chunk A / Batch-4 Half B, capture-mode).
//
// Abhi's locked doctrine (MATH_CURRICULUM "Doctrine" + Batch-4 directive §2):
//   1. HIDE the law — never posed, never a target form, nowhere in the harness.
//   2. COMPRESS common structure across ≥3 concrete traces into an abstract
//      candidate over formal parameters.
//   3. HELD-OUT test — instantiate at unseen instances, Z3 each.
//   4. UNIVERSAL capstone — uniquely legitimate here: the fully-abstracted law IS
//      an NRA-decidable universal; Z3 judges the law ECN produced (it never produced
//      the law for ECN).
//   5. ANTI-OVERFIT — candidates reproducing only training shapes are REJECTED.
//
// Mechanism: ANTI-UNIFICATION with a SHARED binding table across both equation
// sides (params correspond across lhs/rhs), followed by DERIVED-PARAM RESOLUTION:
// a param whose binding tuple is reproduced by a seeded composition of other
// params' tuples (P_i + P_j / P_i − P_j) is rewritten as that composition — this
// is where hidden structure (a folded 5 = 2+3) is REDISCOVERED, not assumed.
//
// Anti-smuggling: this module names NO operator (opaque ops appear as dapplyOp
// with opName carried as DATA from the traces themselves); traces re-expressed in
// licensed vocabulary REQUIRE a live construct-license (revoke → no traces → no
// law: the tower ablation at the law level); no CAS anywhere; Z3 judges everything.
//
// Laws produced here are RECORDS (a new artifact class) — they license NOTHING.
// Usage semantics (law-as-rewrite) is a separate, five-gate-priced future unlock
// (Chunk D), exactly like unfold was deferred for definitions.

import { MathExpr, MathEquation, printExpr, printEquation, constFold, C } from './ast';
import { DefExpr, defToString, defSize, instantiate, LicensedLookup } from './definitionSynthesis';
import { EarnedVocabularyRegistry, VocabProvenance } from '../../core/governance/earnedVocabulary';
import { constructLicensedOp } from './licensedConstruction';
import { Math0Verifier } from './verifier';

// ── anti-unification (shared table) ──────────────────────────────────────────
interface AuTable { byKey: Map<string, number>; bindings: MathExpr[][]; }

function auKey(nodes: MathExpr[]): string { return nodes.map(printExpr).join('␟'); }

function antiUnify(nodes: MathExpr[], tab: AuTable): DefExpr {
  const kinds = new Set(nodes.map(n => n.kind));
  if (kinds.size === 1) {
    const k = nodes[0].kind;
    if (k === 'const' && nodes.every(n => (n as any).value === (nodes[0] as any).value)) {
      return { op: 'dconst', v: (nodes[0] as any).value };
    }
    if (k === 'add' || k === 'sub') {
      return {
        op: k === 'add' ? 'dadd' : 'dsub',
        l: antiUnify(nodes.map(n => (n as any).left), tab),
        r: antiUnify(nodes.map(n => (n as any).right), tab),
      };
    }
    if (k === 'mul' || k === 'pow') {
      // opaque op name flows through as DATA — the module names no operator
      return {
        op: 'dapplyOp', opName: k,
        l: antiUnify(nodes.map(n => (n as any).left), tab),
        r: antiUnify(nodes.map(n => (n as any).right), tab),
      };
    }
    // vars (same or differing names) fall through to the param table
  }
  const key = auKey(nodes);
  let idx = tab.byKey.get(key);
  if (idx === undefined) { idx = tab.bindings.length; tab.byKey.set(key, idx); tab.bindings.push(nodes); }
  return { op: 'param', i: idx };
}

// ── derived-param resolution (rediscovering hidden structure) ─────────────────
/** If a param's binding tuple equals a seeded composition (add/sub) of two other
 *  params' tuples — checked NUMERICALLY per instance via constFold — substitute the
 *  composition. This is how a folded joint-count (5) recovers its 2+3 structure:
 *  found by search over the seeded ops, never assumed. */
function resolveDerivedParams(gen: DefExpr, tab: AuTable): DefExpr {
  const numeric: (number | null)[][] = tab.bindings.map(tuple =>
    tuple.map(e => { const f = constFold(e); return f.kind === 'const' ? f.value : null; }));
  const derived = new Map<number, DefExpr>();
  for (let k = 0; k < tab.bindings.length; k++) {
    if (numeric[k].some(v => v === null)) continue;
    outer:
    for (let i = 0; i < tab.bindings.length; i++) {
      for (let j = 0; j < tab.bindings.length; j++) {
        // canonical direction: derive k ONLY from lower-indexed (earlier-encountered)
        // params — else the resolver rewrites the independent params via the derived
        // one (P1 = P3−P2), inflating arity and breaking instantiation.
        if (i >= k || j >= k) continue;
        if (numeric[i].some(v => v === null) || numeric[j].some(v => v === null)) continue;
        for (const op of ['dadd', 'dsub'] as const) {
          const ok = numeric[k].every((v, t) =>
            v === (op === 'dadd' ? (numeric[i][t]! + numeric[j][t]!) : (numeric[i][t]! - numeric[j][t]!)));
          if (ok) { derived.set(k, { op, l: { op: 'param', i }, r: { op: 'param', i: j } }); break outer; }
        }
      }
    }
  }
  const rewrite = (d: DefExpr): DefExpr => {
    switch (d.op) {
      case 'param': return derived.get(d.i) ?? d;
      case 'dconst': return d;
      case 'dadd': case 'dsub': return { op: d.op, l: rewrite(d.l), r: rewrite(d.r) };
      case 'diterate': return { op: 'diterate', combiner: d.combiner, base: rewrite(d.base), count: rewrite(d.count) };
      case 'dapplyOp': return { op: 'dapplyOp', opName: d.opName, l: rewrite(d.l), r: rewrite(d.r) };
      case 'diterateOp': return { op: 'diterateOp', opName: d.opName, base: rewrite(d.base), count: rewrite(d.count) };
    }
  };
  return rewrite(gen);
}

// ── the law candidate ─────────────────────────────────────────────────────────
export interface LawCandidate {
  lhs: DefExpr; rhs: DefExpr;
  arity: number;                      // params surviving in the resolved law
  trainingTraces: string[];
}
export function lawToString(l: LawCandidate): string { return `${defToString(l.lhs)} = ${defToString(l.rhs)}`; }

/** Compress ≥3 instance equations (each Z3-valid premise-free) into a law candidate.
 *  Doctrine minimum is THREE distinct traces (Codex validation blocker 2 — two traces
 *  under-constrain the abstraction). Shared table across sides so params correspond;
 *  derived-param pass after. */
export function abstractLaw(tracesIn: (MathEquation | undefined)[]): LawCandidate | null {
  const traces = tracesIn.filter((t): t is MathEquation => !!t);
  const distinct = [...new Map(traces.map(t => [printEquation(t), t])).values()];
  if (distinct.length < 3) return null;   // doctrine: ≥3 DISTINCT traces
  return abstractLawUnchecked(distinct);
}
function abstractLawUnchecked(traces: MathEquation[]): LawCandidate | null {
  const tab: AuTable = { byKey: new Map(), bindings: [] };
  const lhs0 = antiUnify(traces.map(t => t.left), tab);
  const rhs0 = antiUnify(traces.map(t => t.right), tab);
  const lhs = resolveDerivedParams(lhs0, tab);
  const rhs = resolveDerivedParams(rhs0, tab);
  const used = new Set<number>();
  const collect = (d: DefExpr): void => {
    if (d.op === 'param') used.add(d.i);
    else if (d.op === 'dadd' || d.op === 'dsub' || d.op === 'dapplyOp') { collect(d.l), collect(d.r); }
    else if (d.op === 'diterate' || d.op === 'diterateOp') { collect(d.base), collect(d.count); }
  };
  collect(lhs); collect(rhs);
  return { lhs, rhs, arity: used.size, trainingTraces: traces.map(printEquation) };
}

// ── gates ─────────────────────────────────────────────────────────────────────
export async function heldOutGate(
  law: LawCandidate, instantiations: MathExpr[][], licensed: LicensedLookup, verifier: Math0Verifier,
): Promise<{ ok: boolean; note: string }> {
  // PARAM-COVERAGE requirement (Codex validation blocker 3 — the fake-generality guard):
  // every supplied held-out argument position must be CONSUMED by the law. A law whose
  // constants accidentally froze (all traces shared 2,3,5 → arity collapsed) would
  // otherwise pass a vacuous held-out check by silently ignoring the varied arguments.
  const used = new Set<number>();
  const collect = (d: DefExpr): void => {
    if (d.op === 'param') used.add(d.i);
    else if (d.op === 'dadd' || d.op === 'dsub' || d.op === 'dapplyOp') { collect(d.l); collect(d.r); }
    else if (d.op === 'diterate' || d.op === 'diterateOp') { collect(d.base); collect(d.count); }
  };
  collect(law.lhs); collect(law.rhs);
  for (const args of instantiations) {
    for (let i = 0; i < args.length; i++) {
      if (!used.has(i)) {
        return { ok: false, note: `held-out arg P${i} UNUSED by the law (arity ${used.size}) — vacuous held-out rejected (fake-generality guard)` };
      }
    }
    const l = instantiate(law.lhs, args, licensed);
    const r = instantiate(law.rhs, args, licensed);
    if (!l || !r) return { ok: false, note: `held-out instantiation not constructible (license live?)` };
    const v = await verifier.verify([], `${printExpr(l)} = ${printExpr(r)}`);
    if (!(v.ok && v.decider === 'z3')) return { ok: false, note: `held-out FAILED at [${args.map(printExpr).join(', ')}]` };
  }
  return { ok: true, note: `${instantiations.length}/${instantiations.length} held-out instances Z3-valid (all supplied args consumed)` };
}

/** The uniquely-legitimate universal check: bind every param to a FRESH VARIABLE and
 *  ask Z3 premise-free — free vars are universally quantified by the verifier, and a
 *  mul-vocabulary law is an NRA-decidable universal. Z3 judges the law ECN produced. */
export async function universalCapstone(
  law: LawCandidate, licensed: LicensedLookup, verifier: Math0Verifier,
): Promise<{ ok: boolean; claim: string }> {
  const fresh = 'uvwxyz'.split('');
  const maxParam = 8;
  const args: MathExpr[] = [];
  for (let i = 0; i < maxParam; i++) args.push({ kind: 'var', name: `${fresh[i % fresh.length]}${i}` });
  const l = instantiate(law.lhs, args, licensed);
  const r = instantiate(law.rhs, args, licensed);
  if (!l || !r) return { ok: false, claim: '(not constructible)' };
  const claim = `${printExpr(l)} = ${printExpr(r)}`;
  const v = await verifier.verify([], claim);
  return { ok: v.ok && v.decider === 'z3', claim };
}

// ── licensed re-expression (trace preparation; tower-ablation carrier) ────────
/** Recognize a subexpression as an instance of a LICENSED definition's body and
 *  re-express it as the licensed word — the cash-IN direction, definition-driven
 *  (structural match against instantiate(body, [t, n]); no chain logic of its own),
 *  license-gated (revoked → no recognition), and Z3-receipted by the caller. */
export function reexpressLicensed(
  e: MathExpr, registry: EarnedVocabularyRegistry<DefExpr>, opNames: string[], cap = 16,
): MathExpr {
  const collectLeaves = (x: MathExpr, acc: MathExpr[]) => {
    if (x.kind === 'var' || x.kind === 'const') acc.push(x);
    else if (x.kind === 'add' || x.kind === 'sub') { collectLeaves(x.left, acc); collectLeaves(x.right, acc); }
  };
  const tryWhole = (x: MathExpr): MathExpr | null => {
    for (const opName of opNames) {
      const lic = registry.getConstructLicense(opName);
      if (!lic) continue;
      const leaves: MathExpr[] = []; collectLeaves(x, leaves);
      const distinct = [...new Map(leaves.map(l => [printExpr(l), l])).values()];
      for (const t of distinct) {
        for (let n = 2; n <= cap; n++) {
          const body = instantiate(lic.body, [t, C(n)]);
          if (body && printExpr(body) === printExpr(x)) {
            const word = constructLicensedOp(registry, opName, t, C(n));
            if (word) return word.expr;
          }
        }
      }
    }
    return null;
  };
  const whole = tryWhole(e);
  if (whole) return whole;
  if (e.kind === 'add' || e.kind === 'sub') {
    return { kind: e.kind, left: reexpressLicensed(e.left, registry, opNames, cap), right: reexpressLicensed(e.right, registry, opNames, cap) };
  }
  return e;
}

// ── universal-trace extraction from driver boards ─────────────────────────────
/** From one pose's sound discoveries: form cross-candidate equations that hold
 *  PREMISE-FREE (pose-independent truths — what laws are made of). Generic: pairs
 *  of sound candidates sharing one printed side; the shared side is eliminated. */
export async function extractUniversalTraces(
  soundCandidates: { eq: MathEquation }[], verifier: Math0Verifier, maxPairs = 12,
): Promise<MathEquation[]> {
  const out: MathEquation[] = [];
  let tried = 0;
  for (let i = 0; i < soundCandidates.length && tried < maxPairs; i++) {
    for (let j = i + 1; j < soundCandidates.length && tried < maxPairs; j++) {
      const a = soundCandidates[i].eq, b = soundCandidates[j].eq;
      const combos: [MathExpr, MathExpr][] = [];
      if (printExpr(a.right) === printExpr(b.right)) combos.push([a.left, b.left]);
      if (printExpr(a.left) === printExpr(b.left)) combos.push([a.right, b.right]);
      for (const [l, r] of combos) {
        if (printExpr(l) === printExpr(r)) continue;
        tried++;
        const v = await verifier.verify([], `${printExpr(l)} = ${printExpr(r)}`);
        if (v.ok && v.decider === 'z3') out.push({ kind: 'eq', left: l, right: r });
      }
    }
  }
  return out;
}

// ── the law registry (records only — NO usage grant) ─────────────────────────
export interface LawLicenseFlags {
  canRecognize: boolean;          // may be consulted/read as a record
  canRewrite: false;              // NEVER grantable here — the cobra stays caged (typed literal false)
  canGenerateCandidates: false;   // no candidate-generation grant either; a future five-gate unlock
}
export interface LawRecord {
  id: string;
  law: LawCandidate;
  provenance: VocabProvenance;
  status: 'candidate' | 'validated' | 'revoked';
  heldOutPassed: boolean;
  universal: boolean;
  flags: LawLicenseFlags;
  caveats: string[];
}

const LAW_RECORD_BORN = new WeakMap<LawRecord, string>();
const LAW_RECORD_REVOKED = new WeakSet<LawRecord>();
function lawRecordSnapshot(r: LawRecord): string {
  return JSON.stringify({
    id: r.id,
    law: r.law,
    provenance: r.provenance,
    heldOutPassed: r.heldOutPassed,
    universal: r.universal,
    flags: r.flags,
    caveats: r.caveats,
  });
}
export function isBornLawRecord(r: LawRecord): boolean {
  return LAW_RECORD_BORN.get(r) === lawRecordSnapshot(r) && !LAW_RECORD_REVOKED.has(r);
}

export class LawRegistry {
  private laws = new Map<string, LawRecord>();
  private revoked = new Set<string>();
  register(id: string, law: LawCandidate, provenance: VocabProvenance, heldOutPassed: boolean, universal: boolean, caveats: string[] = []): LawRecord {
    if (!provenance?.sourceBatch || !provenance?.sourceCommit || !provenance?.proofLabel) {
      throw new Error('lawRegistry: PROVENANCE GATE — no record, no law');
    }
    const rec: LawRecord = {
      id, law, provenance, status: 'candidate', heldOutPassed, universal,
      flags: { canRecognize: true, canRewrite: false, canGenerateCandidates: false },
      caveats,
    };
    this.laws.set(id, rec);
    LAW_RECORD_BORN.set(rec, lawRecordSnapshot(rec));
    LAW_RECORD_REVOKED.delete(rec);
    this.revoked.delete(id);
    return rec;
  }
  get(id: string): LawRecord | null {
    const r = this.laws.get(id);
    return r && !this.revoked.has(id) && r.status !== 'revoked' && isBornLawRecord(r) ? r : null;
  }
  revoke(id: string): void {
    const r = this.laws.get(id);
    if (r) {
      this.revoked.add(id);
      LAW_RECORD_REVOKED.add(r);
      r.status = 'revoked';
    }
  }
  list(): LawRecord[] { return [...this.laws.values()]; }
}
