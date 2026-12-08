// run/math0PromotedStateManifest.ts — committed-bytes manifest for promoted
// Math0 state (OI-167 remainder; design ruling D1–D3, D4 OPTION (a) as ruled
// in design spec 2026-08-24; proposal AH_LOADER_ASSEMBLER_DESIGN_RULING_PROPOSAL_
// 2026-08-23.md).
//
// A manifest binds an exact source commit, per-component {path, blobOid,
// sha256} for the five state components, the semantic-authority bytes for the
// canonical definition bodies (review finding TN-1), and the executable
// technique programs. Per D4(a) the four registry components are explicitly
// `causal: false` — provenance-bound committed bytes, not yet consumed by the
// production driver; ONLY the technique programs are causal today. No
// consumer may read a provenance-only hash as evidence of causal use.
//
// stateKind is a claim boundary: 'DEVELOPMENT-SUBSTRATE' is the only kind the
// v1 loader accepts. 'AH-PRODUCTION' exists in the schema so the refusal is
// typed, and stays refused until a real assembled A–H substrate is committed
// and independently reviewed (forbidden-claims list, OI-167 review §6).

import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import { ProgEq } from '../domains/math0/primitives';

export type Math0StateManifestKind = 'DEVELOPMENT-SUBSTRATE' | 'AH-PRODUCTION';

export const DEVELOPMENT_COMPONENT_PATHS = Object.freeze({
  vocabularyRegistry: 'src/core/governance/earnedVocabulary.ts',
  lawRegistry: 'src/domains/math0/lawAbstraction.ts',
  licensedDefinitions: 'src/domains/math0/promotedDefinitionBodies.ts',
  techniqueLibrary: 'src/core/techniqueLibrary.ts',
  grammarOptions: 'src/domains/math0/primitives.ts',
} as const);
export const DEVELOPMENT_SEMANTIC_AUTHORITY_PATHS = Object.freeze({
  promotedDefinitionBodies: 'src/domains/math0/promotedDefinitionBodies.ts',
} as const);

export interface ManifestComponentBinding {
  path: string;
  blobOid: string;
  sha256: string;
  /** D4(a): false = provenance-bound bytes, NOT yet causally consumed. */
  causal: boolean;
}

export interface Math0PromotedStateManifest {
  schemaVersion: 1;
  manifestKind: 'MATH0-PROMOTED-STATE-MANIFEST';
  stateKind: Math0StateManifestKind;
  stateId: string;
  sourceCommit: string;
  components: {
    vocabularyRegistry: ManifestComponentBinding;
    lawRegistry: ManifestComponentBinding;
    licensedDefinitions: ManifestComponentBinding;
    techniqueLibrary: ManifestComponentBinding;
    grammarOptions: ManifestComponentBinding;
  };
  /** TN-1: the canonical definition-body bytes are first-class provenance. */
  semanticAuthorities: {
    promotedDefinitionBodies: ManifestComponentBinding;
  };
  /** The causal payload: executable equation programs, committed with the
   * manifest itself. */
  techniques: ReadonlyArray<{ id: string; program: ProgEq }>;
  /** Exact aggregate hash the rebuilt PromotedMath0State must carry. */
  expectedStateSha256: string;
  /** Self-hash over the canonical JSON of everything above. */
  manifestSha256: string;
}

export const manifestCanonicalJson = (value: unknown): string => {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(manifestCanonicalJson).join(',')}]`;
  const o = value as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${manifestCanonicalJson(o[k])}`).join(',')}}`;
};
export const manifestSha256Of = (value: string | Buffer): string =>
  createHash('sha256').update(value).digest('hex');

export function computeManifestSelfHash(manifest: Omit<Math0PromotedStateManifest, 'manifestSha256'>): string {
  return manifestSha256Of(manifestCanonicalJson(manifest));
}

export class ManifestRefusal extends Error {
  constructor(public readonly code:
    | 'MANIFEST-MALFORMED'
    | 'MANIFEST-HASH-MISMATCH'
    | 'MANIFEST-KIND-REFUSED'
    | 'MANIFEST-CAUSALITY-MISMATCH'
    | 'COMPONENT-ROLE-MISMATCH'
    | 'COMPONENT-OID-MISMATCH'
    | 'COMPONENT-BYTE-HASH-MISMATCH'
    | 'MANIFEST-NOT-COMMITTED'
    | 'MANIFEST-WORKTREE-DRIFT'
    | 'IMPLEMENTATION-SOURCE-DRIFT'
    | 'STATE-HASH-MISMATCH',
  detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'ManifestRefusal';
  }
}

/** Injectable committed-bytes reader so the verification core is a pure,
 * independently testable function. The production reader wraps git. */
export interface CommittedBytesReader {
  resolveBlobOid(commit: string, path: string): string | null;
  readBlob(oid: string): Buffer | null;
}

export function makeGitCommittedBytesReader(repoRoot: string): CommittedBytesReader {
  const git = (args: string[]): Buffer | null => {
    try {
      return execFileSync('git', args, { cwd: repoRoot, maxBuffer: 64 * 1024 * 1024 });
    } catch {
      return null;
    }
  };
  return {
    resolveBlobOid(commit: string, path: string): string | null {
      const out = git(['rev-parse', '--verify', `${commit}:${path}`]);
      return out === null ? null : out.toString('utf8').trim();
    },
    readBlob(oid: string): Buffer | null {
      return git(['cat-file', 'blob', oid]);
    },
  };
}

const HEX64 = /^[a-f0-9]{64}$/;
const HEX40 = /^[a-f0-9]{40}$/;
const COMPONENT_KEYS = Object.keys(DEVELOPMENT_COMPONENT_PATHS).sort();
const SEMANTIC_AUTHORITY_KEYS = Object.keys(DEVELOPMENT_SEMANTIC_AUTHORITY_PATHS).sort();
const TOP_LEVEL_KEYS = [
  'components', 'expectedStateSha256', 'manifestKind', 'manifestSha256',
  'schemaVersion', 'semanticAuthorities', 'sourceCommit', 'stateId',
  'stateKind', 'techniques',
].sort();
const BINDING_KEYS = ['blobOid', 'causal', 'path', 'sha256'].sort();

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const hasExactOwnKeys = (value: unknown, expected: readonly string[]): value is Record<string, unknown> =>
  isRecord(value)
  && JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...expected].sort());

function requireBinding(
  value: unknown,
  role: string,
  expectedPath: string,
): ManifestComponentBinding {
  if (!hasExactOwnKeys(value, BINDING_KEYS)) {
    throw new ManifestRefusal('MANIFEST-MALFORMED', `${role}: binding keys must be exactly ${BINDING_KEYS.join(',')}`);
  }
  const b = value as unknown as ManifestComponentBinding;
  if (typeof b.path !== 'string' || !HEX40.test(b.blobOid) || !HEX64.test(b.sha256) || typeof b.causal !== 'boolean') {
    throw new ManifestRefusal('MANIFEST-MALFORMED', `${role}: incomplete binding`);
  }
  if (b.path !== expectedPath) {
    throw new ManifestRefusal('COMPONENT-ROLE-MISMATCH',
      `${role}: path '${b.path}' cannot satisfy the closed role '${expectedPath}'`);
  }
  // D4 option (a), made authoritative after R1: in schema v1 the six source
  // bindings are provenance-only. Techniques are the sole causal payload and
  // are derived as such by the loader, never asserted through JSON booleans.
  if (b.causal !== false) {
    throw new ManifestRefusal('MANIFEST-CAUSALITY-MISMATCH',
      `${role}: schema-v1 DEVELOPMENT source bindings are provenance-only; causal use requires a versioned reviewed contract`);
  }
  return b;
}

/** Verify one manifest OBJECT against committed bytes. Throws ManifestRefusal;
 * returns the five component sha256s in PromotedMath0State order. */
export function verifyManifestObject(
  manifest: Math0PromotedStateManifest,
  reader: CommittedBytesReader,
): { componentHashes: Record<'vocabularyRegistry' | 'lawRegistry' | 'licensedDefinitions' | 'techniqueLibrary' | 'grammarOptions', string> } {
  if (!hasExactOwnKeys(manifest, TOP_LEVEL_KEYS)) {
    throw new ManifestRefusal('MANIFEST-MALFORMED', `top-level keys must be exactly ${TOP_LEVEL_KEYS.join(',')}`);
  }
  if (manifest.schemaVersion !== 1 || manifest.manifestKind !== 'MATH0-PROMOTED-STATE-MANIFEST') {
    throw new ManifestRefusal('MANIFEST-MALFORMED', 'schemaVersion/manifestKind unrecognized');
  }
  if (typeof manifest.stateId !== 'string' || manifest.stateId.trim().length === 0
    || !HEX64.test(manifest.expectedStateSha256)
    || !Array.isArray(manifest.techniques)) {
    throw new ManifestRefusal('MANIFEST-MALFORMED', 'stateId/expectedStateSha256/techniques malformed');
  }
  const { manifestSha256, ...body } = manifest;
  const recomputed = computeManifestSelfHash(body);
  if (manifestSha256 !== recomputed) {
    throw new ManifestRefusal('MANIFEST-HASH-MISMATCH', `declared ${String(manifestSha256).slice(0, 12)}… recomputed ${recomputed.slice(0, 12)}…`);
  }
  if (manifest.stateKind !== 'DEVELOPMENT-SUBSTRATE') {
    throw new ManifestRefusal('MANIFEST-KIND-REFUSED',
      `stateKind '${manifest.stateKind}' is not loadable: the assembled A–H substrate does not exist yet (OI-167 review §6); only DEVELOPMENT-SUBSTRATE manifests load`);
  }
  if (!HEX40.test(manifest.sourceCommit)) {
    throw new ManifestRefusal('MANIFEST-MALFORMED', 'sourceCommit must be a full commit oid');
  }
  if (!hasExactOwnKeys(manifest.components, COMPONENT_KEYS)) {
    throw new ManifestRefusal('MANIFEST-MALFORMED', `component roles must be exactly ${COMPONENT_KEYS.join(',')}`);
  }
  if (!hasExactOwnKeys(manifest.semanticAuthorities, SEMANTIC_AUTHORITY_KEYS)) {
    throw new ManifestRefusal('MANIFEST-MALFORMED', `semantic-authority roles must be exactly ${SEMANTIC_AUTHORITY_KEYS.join(',')}`);
  }
  const components = Object.fromEntries(COMPONENT_KEYS.map((name) => [
    name,
    requireBinding(
      (manifest.components as unknown as Record<string, unknown>)[name],
      `components.${name}`,
      DEVELOPMENT_COMPONENT_PATHS[name as keyof typeof DEVELOPMENT_COMPONENT_PATHS],
    ),
  ])) as unknown as Math0PromotedStateManifest['components'];
  const promotedDefinitionBodies = requireBinding(
    manifest.semanticAuthorities.promotedDefinitionBodies,
    'semanticAuthorities.promotedDefinitionBodies',
    DEVELOPMENT_SEMANTIC_AUTHORITY_PATHS.promotedDefinitionBodies,
  );
  const bindings: Array<[string, ManifestComponentBinding]> = [
    ...Object.entries(components),
    ['semanticAuthorities.promotedDefinitionBodies', promotedDefinitionBodies],
  ];
  for (const [name, b] of bindings) {
    const oid = reader.resolveBlobOid(manifest.sourceCommit, b.path);
    if (oid !== b.blobOid) {
      throw new ManifestRefusal('COMPONENT-OID-MISMATCH',
        `${name}: ${b.path} at ${manifest.sourceCommit.slice(0, 8)} is ${oid ? oid.slice(0, 12) : 'ABSENT'}, manifest says ${b.blobOid.slice(0, 12)}`);
    }
    const bytes = reader.readBlob(b.blobOid);
    if (bytes === null) {
      throw new ManifestRefusal('COMPONENT-BYTE-HASH-MISMATCH', `${name}: blob ${b.blobOid.slice(0, 12)} unreadable`);
    }
    const digest = manifestSha256Of(bytes);
    if (digest !== b.sha256) {
      throw new ManifestRefusal('COMPONENT-BYTE-HASH-MISMATCH',
        `${name}: committed bytes hash ${digest.slice(0, 12)}…, manifest says ${b.sha256.slice(0, 12)}…`);
    }
  }
  return {
    componentHashes: {
      vocabularyRegistry: components.vocabularyRegistry.sha256,
      lawRegistry: components.lawRegistry.sha256,
      licensedDefinitions: components.licensedDefinitions.sha256,
      techniqueLibrary: components.techniqueLibrary.sha256,
      grammarOptions: components.grammarOptions.sha256,
    },
  };
}
