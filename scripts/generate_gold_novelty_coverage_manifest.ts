// scripts/generate_gold_novelty_coverage_manifest.ts — R1: the PROPOSED
// closed-world novelty coverage manifest (final-authorities design §1).
//
// Spans every §1.1 curriculum identity via the authoritative typed
// registries (goldHuntCurriculumIdentityRegistries): classical L0–L6 ·
// math0 Tiers 0–6 + Chunks A–H · law records + licensed definitions ·
// game-theory G0–G7. Comparable forms are generated MECHANICALLY under the
// frozen §1.1 equivalences where formal forms exist; machinery items carry
// their typed classification. EXACT two-way agreement between the
// registries and the generated coverage is verified; any missing identity,
// unresolved source, hash mismatch or unclassified item → complete:false
// with a typed row. Council second-pass review remains mandatory for every
// mechanical no-match survivor. PROPOSED artifact — no live reader filename.
//
// Run: npm run generate:gold-novelty-coverage-manifest

import { envelope, writeArtifacts } from './goldFreezeCommon';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import {
  ALL_CURRICULUM_IDENTITIES, IDENTITY_BUILD_NOTES, CurriculumIdentity,
  deriveExpectedUniverse, deriveExpectedSemanticCoverage,
} from '../src/run/goldHuntCurriculumIdentityRegistries';
import {
  NONBLOCKING_NOVELTY_WARNING_PREFIXES,
  blockingNoveltyWarnings,
  isGovernedNonblockingNoveltyWarning,
} from '../src/run/goldHuntNoveltyWarningAuthority';

export {
  NONBLOCKING_NOVELTY_WARNING_PREFIXES,
  isGovernedNonblockingNoveltyWarning,
} from '../src/run/goldHuntNoveltyWarningAuthority';

export interface CoverageManifestRecord {
  domain: CurriculumIdentity['domain'];
  canonicalId: string;
  kind: CurriculumIdentity['kind'];
  sourcePath: string;
  sourceCommit: string;
  sourceSha256: string;
  comparableForms: Array<{ raw: string; normalized: string; nonCore: string | null }>;
  machineryClass?: string;
  content?: string;
  blobVerified: boolean;
  coverageStatus: NonNullable<CurriculumIdentity['coverageStatus']>;
  /** Codex delta A (2026-07-13): the record's SEMANTIC coverage — see
   *  goldHuntCurriculumIdentityRegistries.deriveSemanticCoverage.
   *  ROUND 3 (design §13.3 R3-D): the CLOSED typed ProjectionProvenance is
   *  part of the persisted schema and is validated totally below. */
  semanticBasis: 'full-content' | 'label-pointer';
  semantic: { status: 'form-bearing' | 'mechanically-disjoint' | 'unresolved-semantic-capture'; forms: string[]; witness: string; proof?: import('../src/run/goldHuntSemanticProjectors').SemanticProof; covered?: { count: number; unit: import('../src/run/goldHuntSemanticProjectors').ProvenanceCoverageUnit }; provenance?: import('../src/run/goldHuntSemanticProjectors').ProjectionProvenance };
  /** OI-144 (design §2): the frozen extraction rule and the captured-content
   *  byte hash — persisted so every classification is reviewable from the
   *  artifact alone. */
  extractionRule?: string;
  capturedContentSha256?: string;
  notes?: string[];
}

export interface CoverageManifest {
  records: CoverageManifestRecord[];
  expectedUniverse: { count: number; missingInRegistry: string[]; missingInExpected: string[] };
  agreement: { registryToManifest: boolean; manifestToRegistry: boolean };
  complete: boolean;
  missing: string[];
  warnings: string[];
  councilRule: string;
  /** 2026-07-13 closure lane, CODEX-CORRECTED: the CANDIDATE closed-basis
   *  summary. The original `closableByBasisAdoption:true` claim is
   *  WITHDRAWN — Codex demonstrated that identity-NAME agreement is not
   *  comparable-form closure (known curriculum equations passed as
   *  unmatched). `complete` stays governed by the frozen rule; the SEMANTIC
   *  basis below lists exactly which records still lack a mechanically
   *  derived comparable representation (the smallest unresolved basis). */
  closedBasis: {
    designIdentityRows: string[];
    residualAggregateRows: string[];
    basisDocument: string;
    /** true iff the ONLY thing separating the manifest from complete:true is
     *  the design-identity basis (plus its own typed rows). With the
     *  semantic-capture rows present this is FALSE — basis adoption alone
     *  can no longer close the universe. */
    closableByBasisAdoption: boolean;
  };
  /** Codex delta A1/A7: the semantic-coverage truth. Completeness requires
   *  every candidate-representable identity to carry a mechanically derived
   *  comparable representation; unresolvedSemanticCapture is the exact
   *  smallest unresolved basis keeping the manifest incomplete. */
  semanticBasis: {
    formBearing: number;
    mechanicallyDisjoint: number;
    unresolvedSemanticCapture: string[];
    pathAgreement: { compared: number; verdictDisagreements: string[]; formSetDifferences: number };
  };
}

/**
 * The LIVE artifact has two authoritative homes.  Unlike the PROPOSED
 * generator's historical best-effort mirror, LIVE generation is a
 * transaction: success means both homes contain the exact same bytes.
 *
 * The deliberately small operation seam lets the focused controls exercise a
 * second-write failure deterministically without touching either repository.
 */
export interface LiveNoveltyDualWriteOps {
  mkdir(dirPath: string): void;
  exists(filePath: string): boolean;
  read(filePath: string): Buffer;
  write(filePath: string, bytes: Buffer): void;
  remove(filePath: string): void;
}

const LIVE_NOVELTY_FS_OPS: LiveNoveltyDualWriteOps = Object.freeze({
  mkdir: (dirPath: string): void => { fs.mkdirSync(dirPath, { recursive: true }); },
  exists: (filePath: string): boolean => fs.existsSync(filePath),
  read: (filePath: string): Buffer => fs.readFileSync(filePath),
  write: (filePath: string, bytes: Buffer): void => { fs.writeFileSync(filePath, bytes); },
  remove: (filePath: string): void => { fs.unlinkSync(filePath); },
});

type PriorFileState = { existed: true; bytes: Buffer } | { existed: false };

function restoreLiveNoveltyDestination(
  filePath: string,
  prior: PriorFileState,
  ops: LiveNoveltyDualWriteOps,
): string | null {
  try {
    if (prior.existed) ops.write(filePath, prior.bytes);
    else if (ops.exists(filePath)) ops.remove(filePath);
    if (prior.existed) {
      if (!ops.exists(filePath) || !ops.read(filePath).equals(prior.bytes)) {
        return `${filePath}: restored bytes did not verify`;
      }
    } else if (ops.exists(filePath)) {
      return `${filePath}: newly-created destination still exists after rollback`;
    }
    return null;
  } catch (e) {
    return `${filePath}: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** A pre-existing LIVE authority may be replaced only when its current bytes
 *  are already a regular, tracked, clean file in its owning repository.
 *  Missing targets are the legitimate first-activation state. */
export function preflightLiveNoveltyDestination(
  repoRoot: string,
  relativePath: string,
): { ok: true } | { ok: false; error: string } {
  const root = path.resolve(repoRoot);
  const absolute = path.resolve(root, relativePath);
  if (!absolute.startsWith(`${root}${path.sep}`)) {
    return { ok: false, error: `LIVE novelty target '${relativePath}' escapes its owning repository` };
  }
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(absolute);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    return code === 'ENOENT'
      ? { ok: true }
      : { ok: false, error: `LIVE novelty target '${relativePath}' cannot be inspected (${e instanceof Error ? e.message : String(e)})` };
  }
  try {
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return { ok: false, error: `LIVE novelty target '${relativePath}' is not a regular non-link file` };
    }
    execFileSync('git', ['ls-files', '--error-unmatch', '--', relativePath], {
      cwd: root, stdio: 'ignore',
    });
    execFileSync('git', ['diff', '--quiet', 'HEAD', '--', relativePath], {
      cwd: root, stdio: 'ignore',
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `LIVE novelty target '${relativePath}' is not tracked and clean (${e instanceof Error ? e.message : String(e)})` };
  }
}

export function writeLiveNoveltyArtifactsAtomically(
  artifactPath: string,
  limoPath: string,
  doc: unknown,
  ops: LiveNoveltyDualWriteOps = LIVE_NOVELTY_FS_OPS,
): { ok: true; artifactPath: string; limoPath: string } | { ok: false; error: string } {
  const expected = Buffer.from(`${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  let artifactPrior: PriorFileState;
  let limoPrior: PriorFileState;
  try {
    ops.mkdir(path.dirname(artifactPath));
    ops.mkdir(path.dirname(limoPath));
    artifactPrior = ops.exists(artifactPath)
      ? { existed: true, bytes: Buffer.from(ops.read(artifactPath)) }
      : { existed: false };
    limoPrior = ops.exists(limoPath)
      ? { existed: true, bytes: Buffer.from(ops.read(limoPath)) }
      : { existed: false };
  } catch (e) {
    return { ok: false, error: `LIVE novelty dual-write could not capture prior state (${e instanceof Error ? e.message : String(e)})` };
  }

  try {
    ops.write(artifactPath, expected);
    ops.write(limoPath, expected);
    const artifactBytes = ops.read(artifactPath);
    const limoBytes = ops.read(limoPath);
    if (!artifactBytes.equals(expected) || !limoBytes.equals(expected) || !artifactBytes.equals(limoBytes)) {
      throw new Error('post-write byte equality check failed');
    }
    return { ok: true, artifactPath, limoPath };
  } catch (e) {
    // Restore both destinations.  This covers a second write that raised
    // after partially changing its destination as well as the first write.
    const rollbackErrors = [
      restoreLiveNoveltyDestination(limoPath, limoPrior, ops),
      restoreLiveNoveltyDestination(artifactPath, artifactPrior, ops),
    ].filter((x): x is string => x !== null);
    const suffix = rollbackErrors.length === 0
      ? 'prior bytes restored and verified'
      : `ROLLBACK_INCOMPLETE (${rollbackErrors.join('; ')})`;
    return {
      ok: false,
      error: `LIVE novelty dual-write refused (${e instanceof Error ? e.message : String(e)}); ${suffix}`,
    };
  }
}

export function buildNoveltyCoverageManifest(opts?: { excludeIdentity?: string; identitiesOverride?: { identities: CurriculumIdentity[]; buildNotes: string[] }; degradePath2TypedProjection?: boolean }): CoverageManifest {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { normalizeEquationString } = require('../src/run/goldHuntMath0EvaluatorCommissioning') as typeof import('../src/run/goldHuntMath0EvaluatorCommissioning');
  const { parseEquation } = require('../src/domains/math0/ast') as typeof import('../src/domains/math0/ast');
  /* eslint-enable @typescript-eslint/no-var-requires */
  // OI-144 (design §6 S9): identitiesOverride is a TEST-ONLY injection seam
  // — fixture identity sets prove the fail-closed plumbing (typed rows,
  // complete:false, PROPOSED status) without dirtying the tree. Production
  // callers pass nothing and consume the module-level registry.
  const sourceIdentities = opts?.identitiesOverride?.identities ?? (ALL_CURRICULUM_IDENTITIES as unknown as CurriculumIdentity[]);
  const sourceNotes = opts?.identitiesOverride?.buildNotes ?? (IDENTITY_BUILD_NOTES as unknown as string[]);
  /* eslint-disable-next-line @typescript-eslint/no-var-requires */
  const ctorForAdoption = require('../src/run/goldHuntRun1BundleConstructor') as typeof import('../src/run/goldHuntRun1BundleConstructor');
  const s11Adopted = ((): boolean => {
    try {
      const limoRoot = require('path').join(__dirname, '..', '..', 'limo-populated');
      return ctorForAdoption.readStrictAdoptionRecord('noveltyClosedBasis', limoRoot, ctorForAdoption.ADOPTION_RECORD_PATHS.noveltyClosedBasis, 'candidate').ok === true;
    } catch { return false; }
  })();
  const missing: string[] = [];
  const warnings: string[] = [];
  for (const n of sourceNotes) {
    const rendered = `registry build: ${n}`;
    // The S11 ruling closes exactly this decision-pending note. It does not
    // erase the identities or claim a built rung; those rows remain in the
    // conservative matcher universe and are reported below as warnings.
    if (s11Adopted && n.includes('game-theory G6/G7 are CONSERVATIVE DESIGN IDENTITIES')) warnings.push(`NONBLOCKING:S11-G6-G7: ${rendered}`);
    else missing.push(rendered);
  }

  const nonCoreDeep = (e: { kind: string; left?: unknown; right?: unknown }): string | null => {
    if (e.kind === 'var' || e.kind === 'const') return null;
    if (e.kind === 'mul' || e.kind === 'pow') return e.kind;
    return nonCoreDeep(e.left as never) ?? nonCoreDeep(e.right as never);
  };

  const records: CoverageManifestRecord[] = [];
  for (const id of sourceIdentities) {
    if (opts?.excludeIdentity !== undefined && id.canonicalId === opts.excludeIdentity) continue;   // control probe
    const comparableForms: CoverageManifestRecord['comparableForms'] = [];
    const seenNorm = new Set<string>();
    for (const raw of id.formalForms) {
      try {
        const eq = parseEquation(raw);
        const normalized = normalizeEquationString(raw);
        if (seenNorm.has(normalized)) continue;
        seenNorm.add(normalized);
        comparableForms.push({ raw, normalized, nonCore: nonCoreDeep(eq.left as never) ?? nonCoreDeep(eq.right as never) });
      } catch (e) {
        missing.push(`'${id.canonicalId}': formal form '${raw}' does not parse (${e instanceof Error ? e.message : String(e)})`);
      }
    }
    // Codex delta A: the record's mechanically DERIVED semantic forms join
    // its comparable forms (deduped at the normalized level) — semantic
    // coverage feeds the matcher, never just the record metadata.
    const semantic = id.semantic ?? { status: 'unresolved-semantic-capture' as const, forms: [], witness: 'registry supplied no semantic coverage (typed)' };
    for (const normalized of semantic.forms) {
      if (seenNorm.has(normalized)) continue;
      seenNorm.add(normalized);
      let nonCore: string | null = null;
      try { const eq = parseEquation(normalized); nonCore = nonCoreDeep(eq.left as never) ?? nonCoreDeep(eq.right as never); } catch { nonCore = null; }
      comparableForms.push({ raw: normalized, normalized, nonCore });
    }
    records.push({
      domain: id.domain, canonicalId: id.canonicalId, kind: id.kind,
      sourcePath: id.sourcePath, sourceCommit: id.sourceCommit, sourceSha256: id.sourceSha256,
      comparableForms, machineryClass: id.machineryClass, content: id.content,
      blobVerified: id.blobVerified,
      coverageStatus: id.coverageStatus ?? 'exact-identity',
      semanticBasis: id.semanticBasis ?? 'label-pointer',
      semantic,
      extractionRule: id.extractionRule,
      capturedContentSha256: id.capturedContentSha256,
      notes: id.notes as string[] | undefined,
    });
  }

  // TWO-WAY exact agreement.
  const regIds = new Set(sourceIdentities.map((i) => i.canonicalId));
  const manIds = new Set(records.map((r) => r.canonicalId));
  let registryToManifest = true;
  for (const id of regIds) if (!manIds.has(id)) { registryToManifest = false; missing.push(`identity '${id}' has NO coverage record — registry→manifest agreement broken`); }
  let manifestToRegistry = true;
  for (const id of manIds) if (!regIds.has(id)) { manifestToRegistry = false; missing.push(`coverage record '${id}' maps to NO registry identity — manifest→registry agreement broken`); }

  // Per-record verification: unresolved source / hash mismatch / unclassified
  // / unresolved semantic capture (Codex delta A1 — a generic machineryClass
  // never makes a candidate-representable identity count as covered).
  /* eslint-disable-next-line @typescript-eslint/no-var-requires */
  const { validateProjectionProvenance } = require('../src/run/goldHuntSemanticProjectors') as typeof import('../src/run/goldHuntSemanticProjectors');
  for (const r of records) {
    if (!r.blobVerified) missing.push(`'${r.canonicalId}': source unresolved or hash-mismatched (blobVerified=false)`);
    {
      // ROUND 3 (design §13.3 R3-D): TOTAL provenance validation — missing,
      // duplicated-semantics, extra, or mistyped fields are typed rows.
      const defect = validateProjectionProvenance(r.semantic?.provenance);
      if (defect !== null) missing.push(`'${r.canonicalId}': PROVENANCE — ${defect} (the closed ProjectionProvenance schema is required on every row)`);
    }
    if (!/^[0-9a-f]{40}$/.test(r.sourceCommit)) missing.push(`'${r.canonicalId}': sourceCommit is not a full 40-hex hash ('${r.sourceCommit.slice(0, 16)}…')`);
    if (r.comparableForms.length === 0 && !r.machineryClass) missing.push(`'${r.canonicalId}': UNCLASSIFIED — no comparable forms and no machinery classification`);
    if (r.semantic.status === 'unresolved-semantic-capture') {
      missing.push(`'${r.canonicalId}': SEMANTIC-CAPTURE-MISSING — ${r.semantic.witness}`);
    }
    if (r.coverageStatus === 'design-identity') {
      // S11/S13/S14 ADOPTIONS LANE (design GOLD_HUNT_S11_S13_S14_
      // INTEGRATED_ADOPTIONS_DESIGN.md §2.4): the wording is ADOPTION-AWARE
      // through THE strict S11 reader — never a prose flag. With a
      // validated record the rows carry the ADOPTED basis (they REMAIN
      // design-identity rows: adoption resolves the identity-universe
      // question only and claims no capability); without one (the entire
      // pre-commit period) the pending wording is unchanged.
      if (s11Adopted) {
        warnings.push(`NONBLOCKING:S11-G6-G7: '${r.canonicalId}': coverageStatus=design-identity — a CONSERVATIVE DESIGN IDENTITY (curriculum exclusion pinned to the committed preregistration; not a built rung) — the closed-basis decision is ADOPTED (S11-CLOSED-BASIS record, director ruling 2026-07-18; strict reader verified): the row is covered BY CONSERVATIVE DESIGN EXCLUSION, reported as variant-by-exclusion territory; it remains a design identity, never a built rung`);
      } else {
        missing.push(`'${r.canonicalId}': coverageStatus=design-identity — a CONSERVATIVE DESIGN IDENTITY (curriculum exclusion pinned to the committed preregistration; not a built rung) — universe closure pends the dated closed-basis decision (GOLD_STANDARD_HUNT_NOVELTY_CLOSED_BASIS_DECISION_PROPOSAL.md) or the rung's construction`);
      }
    } else if (r.coverageStatus !== 'exact-identity') {
      missing.push(`'${r.canonicalId}': coverageStatus=${r.coverageStatus} — the preregistered identity universe is not closed`);
    }
  }

  // Codex delta A6: the two-path SEMANTIC agreement — path 2 independently
  // re-derives per-identity comparable forms; a form-bearing verdict one
  // path cannot reproduce is a typed row, and normalized-form-set
  // differences are surfaced (semantic coverage is derived twice, never the
  // same identity labels repeated).
  // OI-144 CORRECTION ROUND (design §11.2): the two derivation routes are
  // GENUINELY independent (typed runtime-object projection vs committed
  // TS/frozen-blob AST projection) and must agree EXACTLY per row on FOUR
  // fields: status · projected normalized-form MULTISET · proof kind ·
  // observed source identity. A union is never taken; any inequality is a
  // typed row that blocks completeness.
  const path2 = deriveExpectedSemanticCoverage(sourceIdentities, { degradeTypedProjection: opts?.degradePath2TypedProjection === true });
  for (const n of path2.notes) missing.push(`semantic-path-2: ${n}`);
  const verdictDisagreements: string[] = [];
  let formSetDifferences = 0;
  for (const r of records) {
    if (opts?.excludeIdentity !== undefined && r.canonicalId === opts.excludeIdentity) continue;
    const s1 = r.semantic.status;
    const s2 = path2.statusById.get(r.canonicalId) ?? 'unresolved-semantic-capture';
    const p2Forms = path2.formsById.get(r.canonicalId) ?? [];
    const k1 = r.semantic.proof?.kind ?? null;
    const k2 = path2.proofKindById.get(r.canonicalId) ?? null;
    const sha2 = path2.sourceShaById.get(r.canonicalId) ?? 'UNREADABLE';
    // ROUND 3 (design §13.3 R3-C): path 2 binds the FULL source identity by
    // its own reads; ALL THREE fields compare exactly.
    const src2 = path2.sourceIdentityById.get(r.canonicalId) ?? { sourcePath: 'UNREADABLE', sourceCommit: 'UNREADABLE', sourceSha256: 'UNREADABLE' };
    if (s1 !== s2) {
      verdictDisagreements.push(r.canonicalId);
      missing.push(`semantic-derivation-disagreement: '${r.canonicalId}' — path 1 says ${s1}, independent path 2 says ${s2} (${p2Forms.length} form(s)) — one derivation under-covers (typed either way)`);
    } else if (s1 === 'mechanically-disjoint' && k1 !== k2) {
      verdictDisagreements.push(r.canonicalId);
      missing.push(`semantic-derivation-disagreement: '${r.canonicalId}' — the paths agree on disjointness but disagree on the PROOF KIND (path 1 ${String(k1)}, path 2 ${String(k2)}) — typed`);
    } else if (sha2 !== r.sourceSha256) {
      verdictDisagreements.push(r.canonicalId);
      missing.push(`semantic-derivation-disagreement: '${r.canonicalId}' — path 2's OBSERVED source bytes (${sha2.slice(0, 12)}…) do not reproduce the row's pinned source identity (${r.sourceSha256.slice(0, 12)}…) — typed`);
    } else if (src2.sourcePath !== r.sourcePath) {
      verdictDisagreements.push(r.canonicalId);
      missing.push(`semantic-derivation-disagreement: '${r.canonicalId}' — path 2's OWN sourcePath ('${src2.sourcePath}') does not reproduce the row's pinned sourcePath ('${r.sourcePath}') — a changed source path is a typed derivation difference even when the bytes agree (round 3 R3-C)`);
    } else if (src2.sourceCommit !== r.sourceCommit) {
      verdictDisagreements.push(r.canonicalId);
      missing.push(`semantic-derivation-disagreement: '${r.canonicalId}' — path 2's OWN sourceCommit (${src2.sourceCommit.slice(0, 12)}…) does not reproduce the row's pinned sourceCommit (${r.sourceCommit.slice(0, 12)}…) — a changed commit is a typed derivation difference even when the bytes agree (round 3 R3-C)`);
    } else {
      // ROUND 3 (design §13.3 R3-B): MULTISET equality for EVERY semantic
      // status — unresolved rows' preserved forms included (design §11.2:
      // duplicates count; no union is ever taken).
      const a = [...r.semantic.forms].sort();
      const b = [...p2Forms].sort();
      if (a.length !== b.length || a.some((f, i) => f !== b[i])) formSetDifferences++;
    }
  }
  if (formSetDifferences > 0) {
    missing.push(`semantic-derivation-form-set-differences: ${formSetDifferences} identity record(s) agree on status but carry DIFFERENT projected normalized-form MULTISETS (every semantic status is compared — unresolved rows' preserved forms included) — NO union is taken (the matcher consumes path 1's records only), and the difference keeps completeness false until the projections are reconciled`);
  }

  // NON-R2 §A.3 — second-path known-id derivation, compared BOTH directions.
  // This is an internal consistency check, not an exhaustiveness proof; the
  // aggregate/design-only sentinels above retain authority over completeness.
  const expected = deriveExpectedUniverse();
  for (const n of expected.notes) {
    const rendered = `expected-universe: ${n}`;
    // R-H records that a documentation literal was correctly excluded from
    // the call-site universe. It is evidence that the scanner behaved as
    // specified, not an unresolved identity.
    if (n.includes('excluded an in-literal .register match') && n.includes('documentation, not a call site')) warnings.push(`NONBLOCKING:R-H-SCANNER: ${rendered}`);
    else missing.push(rendered);
  }
  const expectedSet = new Set(expected.expectedIds);
  const missingInRegistry = expected.expectedIds.filter((id) => !regIds.has(id));
  const missingInExpected = [...regIds].filter((id) => !expectedSet.has(id));
  for (const id of missingInRegistry) missing.push(`independent-universe: expected identity '${id}' has NO registry record`);
  for (const id of missingInExpected) missing.push(`independent-universe: registry identity '${id}' is NOT derivable from the frozen curriculum sources by the independent rules — either the registry over-claims or the derivation rules under-cover (typed either way)`);

  const designIdentityRows = records.filter((r) => r.coverageStatus === 'design-identity').map((r) => r.canonicalId);
  const residualAggregateRows = records.filter((r) => r.coverageStatus !== 'exact-identity' && r.coverageStatus !== 'design-identity').map((r) => r.canonicalId);
  // closable-by-basis: every missing row is attributable to a design-identity
  // row (its coverageStatus row) — nothing else keeps completeness false.
  const designRowTexts = new Set(designIdentityRows);
  const closableByBasisAdoption = missing.length > 0 && residualAggregateRows.length === 0
    && missing.every((m) => {
      const idMatch = /^'([^']+)':/.exec(m);
      if (idMatch !== null) return designRowTexts.has(idMatch[1]);
      // the registry's own basis build-note is part of the same basis
      return m.includes('CONSERVATIVE DESIGN IDENTITIES (curriculum exclusions)');
    });
  return {
    records,
    expectedUniverse: { count: expected.expectedIds.length, missingInRegistry, missingInExpected },
    agreement: { registryToManifest, manifestToRegistry },
    complete: missing.length === 0,
    missing,
    warnings,
    councilRule: 'COUNCIL REVIEW REQUIRED for every mechanical no-match survivor (preregistration §5.1 second pass) — this manifest is the mechanical FIRST pass only',
    closedBasis: {
      designIdentityRows,
      residualAggregateRows,
      basisDocument: 'GOLD_STANDARD_HUNT_NOVELTY_CLOSED_BASIS_DECISION_PROPOSAL.md',
      closableByBasisAdoption,
    },
    semanticBasis: {
      formBearing: records.filter((r) => r.semantic.status === 'form-bearing').length,
      mechanicallyDisjoint: records.filter((r) => r.semantic.status === 'mechanically-disjoint').length,
      unresolvedSemanticCapture: records.filter((r) => r.semantic.status === 'unresolved-semantic-capture').map((r) => r.canonicalId),
      pathAgreement: { compared: records.length, verdictDisagreements, formSetDifferences },
    },
  };
}

/** round-6 E6 — THE generator's own body composition, exported so the
 *  bundle constructor can prove EXACT FULL body+warnings equality (no field
 *  subsets). The persisted artifact's body IS this function's output (JSON-
 *  normalized by the envelope); the LIVE variant differs only in status. */
export function composeManifestBody(m: CoverageManifest, opts?: { status?: 'PROPOSED_NOT_LIVE' | 'LIVE' }): { body: Record<string, unknown>; warnings: string[] } {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { buildEffectiveMatcherForms } = require('../src/run/goldHuntNoveltyCoverage') as { buildEffectiveMatcherForms: (m: unknown) => Array<{ normalized: string; literal: string; sourcePath: string; sourceSha256: string }> };
  const { stableStringify, sha256 } = require('./goldFreezeCommon') as { stableStringify: (v: unknown) => string; sha256: (s: string) => string };
  /* eslint-enable @typescript-eslint/no-var-requires */
  const effectiveMatcherForms = buildEffectiveMatcherForms(m);
  const matcherFormsSha256 = sha256(stableStringify(JSON.parse(JSON.stringify(effectiveMatcherForms))));
  return {
    body: {
      basis: 'director ruling R1 (2026-07-12) + closure rules 1–4 (2026-07-13 final-authority-closure lane): frozen machine-readable registries — goldHuntCurriculumIdentityRegistries.ts',
      records: m.records,
      expectedUniverse: m.expectedUniverse,
      agreement: m.agreement,
      complete: m.complete,
      missing: m.missing,
      closedBasis: m.closedBasis,
      semanticBasis: m.semanticBasis,
      effectiveMatcherForms,
      matcherFormsSha256,
      councilRule: m.councilRule,
      status: opts?.status ?? 'PROPOSED_NOT_LIVE',
    },
    warnings: m.warnings,
  };
}

export function validateLiveNoveltyAuthorityState(m: Pick<CoverageManifest, 'complete' | 'missing' | 'warnings'>):
  { ok: true; governedInformationalWarnings: number }
  | { ok: false; error: string } {
  if (m.complete !== true || !Array.isArray(m.missing) || m.missing.length !== 0) {
    return { ok: false, error: `LIVE novelty requires complete:true and zero missing rows (complete=${String(m.complete)}, missing=${Array.isArray(m.missing) ? m.missing.length : 'malformed'})` };
  }
  if (!Array.isArray(m.warnings) || !m.warnings.every((x) => typeof x === 'string')) {
    return { ok: false, error: 'LIVE novelty warning authority is malformed' };
  }
  const blocking = blockingNoveltyWarnings(m.warnings);
  if (blocking.length > 0) {
    return { ok: false, error: `LIVE novelty has ${blocking.length} unclassified blocking warning(s): ${blocking[0]}` };
  }
  return { ok: true, governedInformationalWarnings: m.warnings.length };
}

export function generateNoveltyCoverageArtifact(mode: 'PROPOSED' | 'LIVE' = 'PROPOSED'):
  { ok: true; manifest: CoverageManifest; doc: ReturnType<typeof envelope>; artifactPath: string; limoPath: string | null }
  | { ok: false; error: string } {
  if (mode === 'LIVE') {
    const repoRoot = path.join(__dirname, '..');
    const limoRoot = path.join(repoRoot, '..', 'limo-populated');
    let dirty: string;
    try { dirty = execFileSync('git', ['status', '--porcelain'], { cwd: repoRoot, encoding: 'utf8' }).trim(); }
    catch (e) { return { ok: false, error: `LIVE generation cannot inspect the ECN tree (${e instanceof Error ? e.message : String(e)})` }; }
    if (dirty !== '') return { ok: false, error: `LIVE generation is clean-HEAD-only (found ${dirty.split('\n').length} dirty path(s))` };
    const targets = [
      preflightLiveNoveltyDestination(repoRoot, 'artifacts/gold_standard_hunt_novelty_coverage_manifest.json'),
      preflightLiveNoveltyDestination(limoRoot, 'core/GOLD_STANDARD_HUNT_NOVELTY_COVERAGE_MANIFEST.json'),
    ];
    const refused = targets.find((result): result is { ok: false; error: string } => !result.ok);
    if (refused !== undefined) return refused;
  }
  const m = buildNoveltyCoverageManifest();
  if (mode === 'LIVE') {
    const ready = validateLiveNoveltyAuthorityState(m);
    if (!ready.ok) return { ok: false, error: ready.error };
  }
  // Codex round-3 D6: persist the exact SORTED effective matcher form set
  // (+ its hash) — the evaluator consumes the matcher SOLELY from this
  // artifact, and construction proves regenerated exact equality.
  // round-6 E6: the persisted body comes from the SAME composeManifestBody
  // the constructor's equality proof consumes.
  const live = mode === 'LIVE';
  const composed = composeManifestBody(m, { status: live ? 'LIVE' : 'PROPOSED_NOT_LIVE' });
  const doc = envelope(live ? 'GOLD_STANDARD_HUNT_NOVELTY_COVERAGE_MANIFEST' : 'GOLD_STANDARD_HUNT_NOVELTY_COVERAGE_MANIFEST_PROPOSED', composed.body, composed.warnings);
  if (live) {
    const out = writeLiveNoveltyArtifactsAtomically(
      path.join(__dirname, '..', 'artifacts', 'gold_standard_hunt_novelty_coverage_manifest.json'),
      path.join(__dirname, '..', '..', 'limo-populated', 'core', 'GOLD_STANDARD_HUNT_NOVELTY_COVERAGE_MANIFEST.json'),
      doc,
    );
    if (!out.ok) return out;
    return { ok: true, manifest: m, doc, artifactPath: out.artifactPath, limoPath: out.limoPath };
  }
  // PROPOSED generation deliberately preserves its established best-effort
  // mirror semantics. Only the authority-bearing LIVE mode is transactional.
  const out = writeArtifacts(
    'gold_standard_hunt_novelty_coverage_manifest_proposed.json',
    'GOLD_STANDARD_HUNT_NOVELTY_COVERAGE_MANIFEST_PROPOSED.json',
    doc,
  );
  return { ok: true, manifest: m, doc, artifactPath: out.artifactPath, limoPath: out.limoPath };
}

if (require.main === module) {
  const mode = process.argv.includes('--live') ? 'LIVE' : 'PROPOSED';
  const generated = generateNoveltyCoverageArtifact(mode);
  if (!generated.ok) { console.error(`coverage manifest refused: ${generated.error}`); process.exit(1); }
  const { manifest: m, doc, artifactPath, limoPath } = generated;
  console.log(`coverage manifest: ${m.records.length} record(s); agreement r→m=${m.agreement.registryToManifest} m→r=${m.agreement.manifestToRegistry}; complete=${m.complete}; ${m.missing.length} missing row(s)`);
  console.log(`  contentHash: ${doc.contentHash}`);
  console.log(`  status: ${mode}`);
  console.log(`  written: ${artifactPath}${limoPath ? ` + ${limoPath}` : ' (limo copy FAILED)'}`);
  for (const row of m.missing.slice(0, 12)) console.log(`  MISSING: ${row}`);
}
