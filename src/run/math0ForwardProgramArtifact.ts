// OI-170 — source-bound envelope for a measurement-minted Math0 foundation
// replay. The replay proves what the live lifecycle retained; this envelope
// binds the exact committed implementation bytes that produced it.

import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  Math0FoundationReplayArtifact,
  serializeMintedMath0FoundationReplay,
  validateMath0FoundationReplayArtifact,
} from './math0ForwardProgramReplay';
import { manifestCanonicalJson, manifestSha256Of } from './math0PromotedStateManifest';

export const MATH0_FORWARD_PROGRAM_ARTIFACT_KIND = 'MATH0-FORWARD-PROGRAM-REPLAY-ARTIFACT' as const;
export const REPLAY_IMPLEMENTATION_PATHS = Object.freeze([
  'scripts/generate_math0_forward_program_replay.ts',
  'src/run/math0ForwardProgramArtifact.ts',
  'src/run/math0ForwardProgramReplay.ts',
  'src/run/mathFoundationDemo.ts',
  'src/domains/math0/discovery.ts',
  'src/domains/math0/primitives.ts',
  'src/domains/math0/ast.ts',
  'src/domains/math0/verifier.ts',
  'src/domains/math0/alphaTransform.ts',
  'src/domains/math0/gapAnalyzer.ts',
  'src/domains/math0/representationExtension.ts',
  'src/domains/math0/inversionSynthesis.ts',
  'src/core/euce.ts',
  'src/DeterministicRNG.ts',
  'package-lock.json',
] as const);

export interface ReplayImplementationBinding {
  path: typeof REPLAY_IMPLEMENTATION_PATHS[number];
  blobOid: string;
  sha256: string;
}

export interface ReplayImplementationAuthority {
  generatedFromCommit: string;
  implementationBindings: ReplayImplementationBinding[];
  implementationSha256: string;
}

export interface Math0ForwardProgramArtifact {
  schemaVersion: 1;
  artifactKind: typeof MATH0_FORWARD_PROGRAM_ARTIFACT_KIND;
  generatedFromCommit: string;
  implementationBindings: ReplayImplementationBinding[];
  implementationSha256: string;
  replay: Math0FoundationReplayArtifact;
  artifactSha256: string;
}

export class ForwardProgramArtifactRefusal extends Error {
  constructor(public readonly code:
    | 'ARTIFACT-AUTHORITY-UNMINTED'
    | 'ARTIFACT-MALFORMED'
    | 'ARTIFACT-HASH-MISMATCH'
    | 'ARTIFACT-IMPLEMENTATION-SOURCE-DRIFT'
    | 'ARTIFACT-IMPLEMENTATION-ROLE-MISMATCH'
    | 'ARTIFACT-IMPLEMENTATION-BYTE-MISMATCH',
  detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'ForwardProgramArtifactRefusal';
  }
}

const IMPLEMENTATION_MINTS = new WeakSet<object>();
const ARTIFACT_MINTS = new WeakSet<object>();
const HEX40 = /^[a-f0-9]{40}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const TOP_KEYS = [
  'artifactKind', 'artifactSha256', 'generatedFromCommit',
  'implementationBindings', 'implementationSha256', 'replay', 'schemaVersion',
].sort();
const BINDING_KEYS = ['blobOid', 'path', 'sha256'].sort();
const AUTHORITY_KEYS = ['generatedFromCommit', 'implementationBindings', 'implementationSha256'].sort();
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

export const math0ForwardArtifactDigest = (body: Omit<Math0ForwardProgramArtifact, 'artifactSha256'>): string =>
  manifestSha256Of(manifestCanonicalJson(body));
const implementationDigest = (bindings: readonly ReplayImplementationBinding[]): string =>
  manifestSha256Of(manifestCanonicalJson(bindings));

export function captureReplayImplementationAuthority(repoRoot: string): ReplayImplementationAuthority {
  let generatedFromCommit = '';
  try { generatedFromCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot }).toString('utf8').trim(); }
  catch { throw new ForwardProgramArtifactRefusal('ARTIFACT-IMPLEMENTATION-SOURCE-DRIFT', 'cannot resolve HEAD'); }
  const implementationBindings: ReplayImplementationBinding[] = [];
  for (const path of REPLAY_IMPLEMENTATION_PATHS) {
    let blobOid = '';
    let committed: Buffer;
    let working: Buffer;
    try {
      blobOid = execFileSync('git', ['rev-parse', '--verify', `HEAD:${path}`], { cwd: repoRoot }).toString('utf8').trim();
      committed = execFileSync('git', ['cat-file', 'blob', blobOid], { cwd: repoRoot, maxBuffer: 64 * 1024 * 1024 });
      working = readFileSync(resolve(repoRoot, path));
    } catch {
      throw new ForwardProgramArtifactRefusal('ARTIFACT-IMPLEMENTATION-SOURCE-DRIFT', `${path}: committed or working bytes unavailable`);
    }
    if (!working.equals(committed)) {
      throw new ForwardProgramArtifactRefusal('ARTIFACT-IMPLEMENTATION-SOURCE-DRIFT', `${path}: working bytes differ from HEAD`);
    }
    implementationBindings.push({ path, blobOid, sha256: manifestSha256Of(committed) });
  }
  const authority = freezeDeep({
    generatedFromCommit,
    implementationBindings,
    implementationSha256: implementationDigest(implementationBindings),
  });
  IMPLEMENTATION_MINTS.add(authority as object);
  return authority;
}

export function makeMath0ForwardProgramArtifact(
  replay: Math0FoundationReplayArtifact,
  execution: ReplayImplementationAuthority,
): Math0ForwardProgramArtifact {
  if (!IMPLEMENTATION_MINTS.has(execution as object)) {
    throw new ForwardProgramArtifactRefusal('ARTIFACT-AUTHORITY-UNMINTED', 'implementation authority was not captured by this process');
  }
  // Serialization is the replay's private mint check. A structural clone or
  // caller-authored object refuses before it can enter the durable artifact.
  const capturedReplay = JSON.parse(serializeMintedMath0FoundationReplay(replay)) as Math0FoundationReplayArtifact;
  const body: Omit<Math0ForwardProgramArtifact, 'artifactSha256'> = {
    schemaVersion: 1,
    artifactKind: MATH0_FORWARD_PROGRAM_ARTIFACT_KIND,
    generatedFromCommit: execution.generatedFromCommit,
    implementationBindings: structuredClone(execution.implementationBindings),
    implementationSha256: execution.implementationSha256,
    replay: capturedReplay,
  };
  const artifact = freezeDeep({ ...body, artifactSha256: math0ForwardArtifactDigest(body) });
  ARTIFACT_MINTS.add(artifact as object);
  return artifact;
}

export function serializeMintedMath0ForwardProgramArtifact(artifact: Math0ForwardProgramArtifact): string {
  if (!ARTIFACT_MINTS.has(artifact as object)) {
    throw new ForwardProgramArtifactRefusal('ARTIFACT-AUTHORITY-UNMINTED', 'only the exact minted artifact may be written');
  }
  return JSON.stringify(artifact, null, 2) + '\n';
}

export function validateMath0ForwardProgramArtifact(value: unknown): Math0ForwardProgramArtifact {
  if (!exactKeys(value, TOP_KEYS)) {
    throw new ForwardProgramArtifactRefusal('ARTIFACT-MALFORMED', `top-level keys must be exactly ${TOP_KEYS.join(',')}`);
  }
  const a = value as unknown as Math0ForwardProgramArtifact;
  if (a.schemaVersion !== 1 || a.artifactKind !== MATH0_FORWARD_PROGRAM_ARTIFACT_KIND
    || !HEX40.test(a.generatedFromCommit) || !HEX64.test(a.implementationSha256)
    || !HEX64.test(a.artifactSha256) || !Array.isArray(a.implementationBindings)) {
    throw new ForwardProgramArtifactRefusal('ARTIFACT-MALFORMED', 'schema/kind/commit/digests/bindings malformed');
  }
  const { artifactSha256: _drop, ...body } = a;
  if (math0ForwardArtifactDigest(body) !== a.artifactSha256) {
    throw new ForwardProgramArtifactRefusal('ARTIFACT-HASH-MISMATCH', 'artifact digest differs from the body');
  }
  if (a.implementationBindings.length !== REPLAY_IMPLEMENTATION_PATHS.length) {
    throw new ForwardProgramArtifactRefusal('ARTIFACT-IMPLEMENTATION-ROLE-MISMATCH', 'implementation binding count differs from the closed role set');
  }
  for (let i = 0; i < a.implementationBindings.length; i++) {
    const b = a.implementationBindings[i];
    if (!exactKeys(b, BINDING_KEYS) || b.path !== REPLAY_IMPLEMENTATION_PATHS[i]) {
      throw new ForwardProgramArtifactRefusal('ARTIFACT-IMPLEMENTATION-ROLE-MISMATCH', `binding ${i} does not satisfy ${REPLAY_IMPLEMENTATION_PATHS[i]}`);
    }
    if (!HEX40.test(b.blobOid) || !HEX64.test(b.sha256)) {
      throw new ForwardProgramArtifactRefusal('ARTIFACT-MALFORMED', `binding ${i} oid/hash malformed`);
    }
  }
  if (implementationDigest(a.implementationBindings) !== a.implementationSha256) {
    throw new ForwardProgramArtifactRefusal('ARTIFACT-IMPLEMENTATION-BYTE-MISMATCH', 'implementation digest differs from bindings');
  }
  validateMath0FoundationReplayArtifact(a.replay);
  return freezeDeep(structuredClone(a));
}

/** Pure committed-byte verification used by the future loader. */
export function verifyMath0ForwardProgramArtifactImplementation(
  authority: unknown,
  resolveBlobOid: (commit: string, path: string) => string | null,
  readBlob: (oid: string) => Buffer | null,
): ReplayImplementationAuthority {
  if (!exactKeys(authority, AUTHORITY_KEYS)) {
    throw new ForwardProgramArtifactRefusal('ARTIFACT-MALFORMED', 'implementation authority shape is open or malformed');
  }
  const a = authority as unknown as ReplayImplementationAuthority;
  if (!HEX40.test(a.generatedFromCommit) || !HEX64.test(a.implementationSha256)
    || !Array.isArray(a.implementationBindings)
    || a.implementationBindings.length !== REPLAY_IMPLEMENTATION_PATHS.length) {
    throw new ForwardProgramArtifactRefusal('ARTIFACT-MALFORMED', 'implementation authority values malformed');
  }
  for (let i = 0; i < a.implementationBindings.length; i++) {
    const b = a.implementationBindings[i];
    if (!exactKeys(b, BINDING_KEYS) || b.path !== REPLAY_IMPLEMENTATION_PATHS[i]) {
      throw new ForwardProgramArtifactRefusal('ARTIFACT-IMPLEMENTATION-ROLE-MISMATCH', `binding ${i} role/path differs`);
    }
    const oid = resolveBlobOid(a.generatedFromCommit, b.path);
    if (oid !== b.blobOid) {
      throw new ForwardProgramArtifactRefusal('ARTIFACT-IMPLEMENTATION-BYTE-MISMATCH', `${b.path}: committed oid differs`);
    }
    const bytes = readBlob(b.blobOid);
    if (bytes === null || manifestSha256Of(bytes) !== b.sha256) {
      throw new ForwardProgramArtifactRefusal('ARTIFACT-IMPLEMENTATION-BYTE-MISMATCH', `${b.path}: committed bytes differ`);
    }
  }
  if (implementationDigest(a.implementationBindings) !== a.implementationSha256) {
    throw new ForwardProgramArtifactRefusal('ARTIFACT-IMPLEMENTATION-BYTE-MISMATCH', 'aggregate implementation digest differs');
  }
  return freezeDeep(structuredClone(a));
}
