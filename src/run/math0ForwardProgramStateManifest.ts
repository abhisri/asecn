// OI-170 — narrow production-substrate manifest. Unlike the older
// DEVELOPMENT-SUBSTRATE manifest, this object does not contain a caller-
// authored technique list. Its only causal payload is the exact committed
// replay artifact, whose four retained programs are derived during
// verification and again during loading.

import { execFileSync } from 'child_process';
import { ProgEq } from '../domains/math0/primitives';
import { createPromotedMath0State } from './goldHuntCandidateProviders';
import {
  CommittedBytesReader,
  DEVELOPMENT_COMPONENT_PATHS,
  DEVELOPMENT_SEMANTIC_AUTHORITY_PATHS,
  ManifestComponentBinding,
  makeGitCommittedBytesReader,
  manifestCanonicalJson,
  manifestSha256Of,
} from './math0PromotedStateManifest';
import {
  Math0ForwardProgramArtifact,
  validateMath0ForwardProgramArtifact,
  verifyMath0ForwardProgramArtifactImplementation,
} from './math0ForwardProgramArtifact';

export const FORWARD_PROGRAM_STATE_MANIFEST_KIND = 'MATH0-FORWARD-PROGRAM-STATE-MANIFEST' as const;
export const FORWARD_PROGRAM_STATE_KIND = 'MATH0-FORWARD-PROGRAM-SUBSTRATE' as const;
export const FORWARD_PROGRAM_REPLAY_ARTIFACT_PATH = 'artifacts/math0_forward_program_replay.json' as const;

export interface ForwardReplayBinding extends ManifestComponentBinding {
  path: typeof FORWARD_PROGRAM_REPLAY_ARTIFACT_PATH;
  causal: true;
}

export interface Math0ForwardProgramStateManifest {
  schemaVersion: 1;
  manifestKind: typeof FORWARD_PROGRAM_STATE_MANIFEST_KIND;
  stateKind: typeof FORWARD_PROGRAM_STATE_KIND;
  stateId: string;
  sourceCommit: string;
  replayArtifact: ForwardReplayBinding;
  components: {
    vocabularyRegistry: ManifestComponentBinding;
    lawRegistry: ManifestComponentBinding;
    licensedDefinitions: ManifestComponentBinding;
    techniqueLibrary: ManifestComponentBinding;
    grammarOptions: ManifestComponentBinding;
  };
  semanticAuthorities: {
    promotedDefinitionBodies: ManifestComponentBinding;
  };
  expectedReplayArtifactSha256: string;
  expectedReplaySha256: string;
  expectedCurriculumSha256: string;
  expectedTechniqueCount: 4;
  expectedStateSha256: string;
  manifestSha256: string;
}

export interface VerifiedMath0ForwardProgramStateManifest {
  manifest: Math0ForwardProgramStateManifest;
  componentHashes: {
    vocabularyRegistry: string;
    lawRegistry: string;
    licensedDefinitions: string;
    techniqueLibrary: string;
    grammarOptions: string;
  };
  techniques: ReadonlyArray<{ id: string; program: ProgEq }>;
  replayArtifact: Math0ForwardProgramArtifact;
}

export class ForwardProgramStateManifestRefusal extends Error {
  constructor(public readonly code:
    | 'FORWARD-MANIFEST-MALFORMED'
    | 'FORWARD-MANIFEST-KIND-REFUSED'
    | 'FORWARD-MANIFEST-HASH-MISMATCH'
    | 'FORWARD-MANIFEST-ROLE-MISMATCH'
    | 'FORWARD-MANIFEST-OID-MISMATCH'
    | 'FORWARD-MANIFEST-BYTE-MISMATCH'
    | 'FORWARD-MANIFEST-REPLAY-MISMATCH'
    | 'FORWARD-MANIFEST-STATE-MISMATCH',
  detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'ForwardProgramStateManifestRefusal';
  }
}

const HEX40 = /^[a-f0-9]{40}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const TOP_KEYS = [
  'components', 'expectedCurriculumSha256', 'expectedReplayArtifactSha256',
  'expectedReplaySha256', 'expectedStateSha256', 'expectedTechniqueCount',
  'manifestKind', 'manifestSha256', 'replayArtifact', 'schemaVersion',
  'semanticAuthorities', 'sourceCommit', 'stateId', 'stateKind',
].sort();
const COMPONENT_KEYS = ['grammarOptions', 'lawRegistry', 'licensedDefinitions', 'techniqueLibrary', 'vocabularyRegistry'].sort();
const SEMANTIC_KEYS = ['promotedDefinitionBodies'];
const BINDING_KEYS = ['blobOid', 'causal', 'path', 'sha256'].sort();
const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const exactKeys = (v: unknown, keys: readonly string[]): v is Record<string, unknown> =>
  isRecord(v) && JSON.stringify(Object.keys(v).sort()) === JSON.stringify([...keys].sort());
const freezeDeep = <T>(v: T): T => {
  if (v !== null && typeof v === 'object' && !Object.isFrozen(v)) {
    for (const child of Object.values(v as Record<string, unknown>)) freezeDeep(child);
    Object.freeze(v);
  }
  return v;
};

export const withoutForwardManifestHash = (
  value: Math0ForwardProgramStateManifest,
): Omit<Math0ForwardProgramStateManifest, 'manifestSha256'> => {
  const { manifestSha256: _drop, ...body } = value;
  return body;
};
export const computeForwardProgramManifestSelfHash = (
  body: Omit<Math0ForwardProgramStateManifest, 'manifestSha256'>,
): string => manifestSha256Of(manifestCanonicalJson(body));

export const gitHead = (repoRoot: string): string =>
  execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot }).toString('utf8').trim();
export const makeForwardProgramManifestGitReader = (repoRoot: string): CommittedBytesReader =>
  makeGitCommittedBytesReader(repoRoot);

const bindPath = (
  reader: CommittedBytesReader,
  commit: string,
  path: string,
  causal: boolean,
): ManifestComponentBinding => {
  const blobOid = reader.resolveBlobOid(commit, path);
  if (blobOid === null) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-OID-MISMATCH', `${commit}:${path} is absent`);
  }
  const bytes = reader.readBlob(blobOid);
  if (bytes === null) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-BYTE-MISMATCH', `${path}: blob unreadable`);
  }
  return { path, blobOid, sha256: manifestSha256Of(bytes), causal };
};

const parseReplayArtifact = (bytes: Buffer): Math0ForwardProgramArtifact => {
  let parsed: unknown;
  try { parsed = JSON.parse(bytes.toString('utf8')); }
  catch (e) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-MALFORMED',
      `replay artifact JSON failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  return validateMath0ForwardProgramArtifact(parsed);
};

const replayTechniques = (artifact: Math0ForwardProgramArtifact): Array<{ id: string; program: ProgEq }> =>
  artifact.replay.finalLibrary.map((entry) => ({ id: entry.id, program: structuredClone(entry.program) }));
const replayImplementationAuthority = (artifact: Math0ForwardProgramArtifact) => ({
  generatedFromCommit: artifact.generatedFromCommit,
  implementationBindings: artifact.implementationBindings,
  implementationSha256: artifact.implementationSha256,
});

export function buildMath0ForwardProgramStateManifest(
  repoRoot: string,
  sourceCommit = gitHead(repoRoot),
): Math0ForwardProgramStateManifest {
  const reader = makeForwardProgramManifestGitReader(repoRoot);
  const replayArtifact = bindPath(reader, sourceCommit, FORWARD_PROGRAM_REPLAY_ARTIFACT_PATH, true) as ForwardReplayBinding;
  const replayBytes = reader.readBlob(replayArtifact.blobOid);
  if (replayBytes === null) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-BYTE-MISMATCH', 'replay artifact blob unreadable');
  }
  const artifact = parseReplayArtifact(replayBytes);
  verifyMath0ForwardProgramArtifactImplementation(
    replayImplementationAuthority(artifact), reader.resolveBlobOid, reader.readBlob,
  );
  const components = {
    vocabularyRegistry: bindPath(reader, sourceCommit, DEVELOPMENT_COMPONENT_PATHS.vocabularyRegistry, false),
    lawRegistry: bindPath(reader, sourceCommit, DEVELOPMENT_COMPONENT_PATHS.lawRegistry, false),
    licensedDefinitions: bindPath(reader, sourceCommit, DEVELOPMENT_COMPONENT_PATHS.licensedDefinitions, false),
    techniqueLibrary: bindPath(reader, sourceCommit, DEVELOPMENT_COMPONENT_PATHS.techniqueLibrary, false),
    grammarOptions: bindPath(reader, sourceCommit, DEVELOPMENT_COMPONENT_PATHS.grammarOptions, false),
  };
  const semanticAuthorities = {
    promotedDefinitionBodies: bindPath(reader, sourceCommit,
      DEVELOPMENT_SEMANTIC_AUTHORITY_PATHS.promotedDefinitionBodies, false),
  };
  const techniques = replayTechniques(artifact);
  if (techniques.length !== 4) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-REPLAY-MISMATCH',
      `foundation replay retained ${techniques.length}, expected exactly 4`);
  }
  const stateId = `math0-forward-program-${artifact.replay.replaySha256.slice(0, 20)}`;
  const state = createPromotedMath0State({
    stateId,
    componentHashes: {
      vocabularyRegistry: components.vocabularyRegistry.sha256,
      lawRegistry: components.lawRegistry.sha256,
      licensedDefinitions: components.licensedDefinitions.sha256,
      techniqueLibrary: components.techniqueLibrary.sha256,
      grammarOptions: components.grammarOptions.sha256,
    },
    techniques,
  });
  const body: Omit<Math0ForwardProgramStateManifest, 'manifestSha256'> = {
    schemaVersion: 1,
    manifestKind: FORWARD_PROGRAM_STATE_MANIFEST_KIND,
    stateKind: FORWARD_PROGRAM_STATE_KIND,
    stateId,
    sourceCommit,
    replayArtifact,
    components,
    semanticAuthorities,
    expectedReplayArtifactSha256: artifact.artifactSha256,
    expectedReplaySha256: artifact.replay.replaySha256,
    expectedCurriculumSha256: artifact.replay.curriculumSha256,
    expectedTechniqueCount: 4,
    expectedStateSha256: state.stateSha256,
  };
  return freezeDeep({ ...body, manifestSha256: computeForwardProgramManifestSelfHash(body) });
}

function verifyBinding(
  role: string,
  value: unknown,
  expectedPath: string,
  expectedCausal: boolean,
  commit: string,
  reader: CommittedBytesReader,
): ManifestComponentBinding {
  if (!exactKeys(value, BINDING_KEYS)) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-MALFORMED', `${role}: binding shape differs`);
  }
  const b = value as unknown as ManifestComponentBinding;
  if (b.path !== expectedPath || b.causal !== expectedCausal) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-ROLE-MISMATCH',
      `${role}: expected path=${expectedPath} causal=${expectedCausal}`);
  }
  if (!HEX40.test(b.blobOid) || !HEX64.test(b.sha256)) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-MALFORMED', `${role}: oid/hash malformed`);
  }
  const oid = reader.resolveBlobOid(commit, expectedPath);
  if (oid !== b.blobOid) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-OID-MISMATCH', `${role}: committed oid differs`);
  }
  const bytes = reader.readBlob(b.blobOid);
  if (bytes === null || manifestSha256Of(bytes) !== b.sha256) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-BYTE-MISMATCH', `${role}: committed bytes differ`);
  }
  return b;
}

export function verifyMath0ForwardProgramStateManifest(
  value: unknown,
  reader: CommittedBytesReader,
): VerifiedMath0ForwardProgramStateManifest {
  if (!exactKeys(value, TOP_KEYS)) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-MALFORMED',
      `top-level keys must be exactly ${TOP_KEYS.join(',')}`);
  }
  const m = value as unknown as Math0ForwardProgramStateManifest;
  if (m.schemaVersion !== 1 || m.manifestKind !== FORWARD_PROGRAM_STATE_MANIFEST_KIND
    || m.stateKind !== FORWARD_PROGRAM_STATE_KIND || typeof m.stateId !== 'string' || m.stateId.length === 0
    || !HEX40.test(m.sourceCommit) || !HEX64.test(m.manifestSha256)
    || !HEX64.test(m.expectedReplayArtifactSha256) || !HEX64.test(m.expectedReplaySha256)
    || !HEX64.test(m.expectedCurriculumSha256) || !HEX64.test(m.expectedStateSha256)
    || m.expectedTechniqueCount !== 4
    || !exactKeys(m.components, COMPONENT_KEYS) || !exactKeys(m.semanticAuthorities, SEMANTIC_KEYS)) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-MALFORMED', 'closed schema values differ');
  }
  if (computeForwardProgramManifestSelfHash(withoutForwardManifestHash(m)) !== m.manifestSha256) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-HASH-MISMATCH', 'manifest self-hash differs');
  }
  const replayBinding = verifyBinding('replayArtifact', m.replayArtifact,
    FORWARD_PROGRAM_REPLAY_ARTIFACT_PATH, true, m.sourceCommit, reader) as ForwardReplayBinding;
  const components = {
    vocabularyRegistry: verifyBinding('vocabularyRegistry', m.components.vocabularyRegistry,
      DEVELOPMENT_COMPONENT_PATHS.vocabularyRegistry, false, m.sourceCommit, reader),
    lawRegistry: verifyBinding('lawRegistry', m.components.lawRegistry,
      DEVELOPMENT_COMPONENT_PATHS.lawRegistry, false, m.sourceCommit, reader),
    licensedDefinitions: verifyBinding('licensedDefinitions', m.components.licensedDefinitions,
      DEVELOPMENT_COMPONENT_PATHS.licensedDefinitions, false, m.sourceCommit, reader),
    techniqueLibrary: verifyBinding('techniqueLibrary', m.components.techniqueLibrary,
      DEVELOPMENT_COMPONENT_PATHS.techniqueLibrary, false, m.sourceCommit, reader),
    grammarOptions: verifyBinding('grammarOptions', m.components.grammarOptions,
      DEVELOPMENT_COMPONENT_PATHS.grammarOptions, false, m.sourceCommit, reader),
  };
  verifyBinding('promotedDefinitionBodies', m.semanticAuthorities.promotedDefinitionBodies,
    DEVELOPMENT_SEMANTIC_AUTHORITY_PATHS.promotedDefinitionBodies, false, m.sourceCommit, reader);
  const replayBytes = reader.readBlob(replayBinding.blobOid);
  if (replayBytes === null) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-BYTE-MISMATCH', 'replay artifact bytes absent');
  }
  const artifact = parseReplayArtifact(replayBytes);
  verifyMath0ForwardProgramArtifactImplementation(
    replayImplementationAuthority(artifact), reader.resolveBlobOid, reader.readBlob,
  );
  if (artifact.artifactSha256 !== m.expectedReplayArtifactSha256
    || artifact.replay.replaySha256 !== m.expectedReplaySha256
    || artifact.replay.curriculumSha256 !== m.expectedCurriculumSha256
    || artifact.replay.finalLibrary.length !== m.expectedTechniqueCount) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-REPLAY-MISMATCH',
      'replay artifact identity/count differs from the manifest');
  }
  const techniques = replayTechniques(artifact);
  const componentHashes = {
    vocabularyRegistry: components.vocabularyRegistry.sha256,
    lawRegistry: components.lawRegistry.sha256,
    licensedDefinitions: components.licensedDefinitions.sha256,
    techniqueLibrary: components.techniqueLibrary.sha256,
    grammarOptions: components.grammarOptions.sha256,
  };
  const state = createPromotedMath0State({ stateId: m.stateId, componentHashes, techniques });
  if (state.stateSha256 !== m.expectedStateSha256) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-STATE-MISMATCH',
      'state reconstructed from replay bytes differs from expectedStateSha256');
  }
  return freezeDeep({
    manifest: structuredClone(m),
    componentHashes,
    techniques,
    replayArtifact: artifact,
  });
}
