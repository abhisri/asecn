// core/governance/earnedVocabulary.ts — EARNED-VOCABULARY construct-license registry.
//
// CAPTURE-MODE IMPLEMENTATION (2026-07-02, Fable 5, Monday-directed) of the doctrine
// decided in EARNED_VOCABULARY_SEMANTICS_DECISION_NOTE.md:
//   A validated definition LICENSES a constructor for its operator — provenance-gated,
//   generic, eliminable-in-principle, ablation-tested, revocable — and licenses NOTHING else.
//
// The five gates, as they land here:
//   2.1 PROVENANCE — registerDefinition throws without a complete machine-readable
//       provenance record. No record → no constructor. Opaque seed nodes are never
//       provenance; only proofs ECN produced (a batch/commit/report/proof-label chain).
//   2.2 GENERICITY — this module names NO operator. One rule, uniformly applied:
//       the same mechanism that licenses one op refuses any op with no definition.
//   2.3 ELIMINABILITY — enforced by the consuming domain (spot-check expansions of
//       licensed constructions against the registered body; see math0/licensedConstruction.ts).
//   2.4 TOWER ABLATION — revokeLicense() makes any downstream discovery that consumed
//       the license fail; every batch using a license must include that ablation.
//   2.5 REVOCATION — status flips to 'revoked'; provenance chains recorded at grant
//       time make rollback mechanical (invalidate the root, the chain falls).
//
// What a license NEVER grants (typed as literal false — no API can enable them here):
//   - unfold/rewrite (separate, deferred license; decision B: DEFER);
//   - decomposition of posed problem-data (QA-093 stands; construction ≠ decomposition).
//
// Domain-generic: Body is opaque to the registry (math0 uses DefExpr). This registry is
// the first governance artifact intended to outlive math0 (integration audit §2).

export interface VocabProvenance {
  sourceBatch: string;    // e.g. "Batch2-definition-synthesis"
  sourceCommit: string;   // e.g. "99f063a"
  sourceReport: string;   // e.g. "DEFINITION_SYNTHESIS_SPIKE_RESULT.md"
  proofLabel: string;     // e.g. "DEFINED-valid; Codex: VALIDATED_DEFINITION_CANDIDATE"
  dependencies: string[]; // e.g. ["DEPENDS_ON_BATCH1_FRAGILE", "PROVISIONAL_CAPTURE_LICENSE"]
}

export type LicenseStatus = 'provisional' | 'validated' | 'revoked';

export interface LicenseFlags {
  construct: boolean;
  unfold: false;               // decision B: DEFERRED — not grantable via this registry
  decomposeProblemData: false; // NEVER grantable — construction ≠ decomposition
}

export interface VocabEntry<Body> {
  opName: string;
  arity: number;
  body: Body;
  provenance: VocabProvenance;
  status: LicenseStatus;
  flags: LicenseFlags;
  caveats: string[];
}

function deepFreezeOwn(value: unknown): void {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreezeOwn(child);
  }
}

export class EarnedVocabularyRegistry<Body> {
  private entries = new Map<string, VocabEntry<Body>>();
  private revoked = new Map<string, true>();

  /** Gate 2.1: no complete provenance record → no constructor (throws). */
  registerDefinition(e: {
    opName: string; arity: number; body: Body; provenance: VocabProvenance;
    status?: Exclude<LicenseStatus, 'revoked'>; caveats?: string[];
  }): VocabEntry<Body> {
    const p = e.provenance;
    if (!p || !p.sourceBatch || !p.sourceCommit || !p.sourceReport || !p.proofLabel || !Array.isArray(p.dependencies)) {
      throw new Error(`earnedVocabulary: PROVENANCE GATE — incomplete provenance for '${e.opName}'; no record, no constructor`);
    }
    // OI167-BF-1 (independent review 2026-08-23): stored knowledge is a
    // DETACHED DEEP-FROZEN copy — the C8/C9 public-read-boundary standard.
    // Caller fixtures and returned entries can no longer mutate registry-held
    // bodies, provenance, or caveats; a post-registration body pointer swap
    // through getConstructLicense refuses. Live revocation truth derives from
    // the revocation map (entries are immutable), so gate 2.5 is unchanged.
    const entry: VocabEntry<Body> = {
      opName: e.opName,
      arity: e.arity,
      body: structuredClone(e.body),
      provenance: {
        sourceBatch: p.sourceBatch,
        sourceCommit: p.sourceCommit,
        sourceReport: p.sourceReport,
        proofLabel: p.proofLabel,
        dependencies: [...p.dependencies],
      },
      status: e.status ?? 'provisional',
      flags: { construct: true, unfold: false, decomposeProblemData: false },
      caveats: [...(e.caveats ?? [])],
    };
    deepFreezeOwn(entry);
    this.entries.set(e.opName, entry);
    this.revoked.delete(e.opName);
    return entry;
  }

  /** The ONLY grant this registry issues. Revoked or unregistered → null. */
  getConstructLicense(opName: string): VocabEntry<Body> | null {
    const e = this.entries.get(opName);
    return e && !this.revoked.has(opName) && e.status !== 'revoked' && e.flags.construct ? e : null;
  }

  /** Gate 2.5 (and the tower-ablation lever, gate 2.4). Entries are frozen
   * (OI167-BF-1); the revocation map is the single live status authority, and
   * every reader already derives from it. Re-registration replaces the entry
   * and clears the mark, preserving the evaluator restore path. */
  revokeLicense(opName: string): void {
    if (this.entries.has(opName)) {
      this.revoked.set(opName, true);
    }
  }

  /** Human/audit-readable license explanation. */
  explainLicense(opName: string): string {
    const e = this.entries.get(opName);
    if (!e) return `${opName}: NO LICENSE (never registered — no proof record exists)`;
    const status = this.revoked.has(opName) ? 'revoked' : e.status;
    return `${opName}/${e.arity}: ${status.toUpperCase()} construct-license · from ${e.provenance.sourceBatch}@${e.provenance.sourceCommit} (${e.provenance.sourceReport}; ${e.provenance.proofLabel}) · deps [${e.provenance.dependencies.join(', ')}] · unfold=NO · decompose=NO${e.caveats.length ? ' · caveats: ' + e.caveats.join('; ') : ''}`;
  }

  /** Currently-licensed operator names (for generic candidate-grammar enumeration). */
  listLicensedOps(): string[] {
    return [...this.entries.values()].filter(e => !this.revoked.has(e.opName) && e.status !== 'revoked' && e.flags.construct).map(e => e.opName).sort();
  }
}
