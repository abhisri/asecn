// Activation Plan Step 6 — production provider bindings.
//
// This module is intentionally separate from goldHuntGateManifests.  The
// gate-manifest module defines the provider interfaces and strict readers;
// importing the concrete observation runners from there would create a
// runtime cycle.  Here the already-reviewed constructors are captured once
// into module-private lexical bindings and exposed only through a closed,
// immutable ReadonlyMap facade.  Later replacement of the captured factory
// exports or of candidate-registry entries cannot redirect these production
// bindings.  The factories' transitive implementations remain governed by
// the exact proposed source hashes and the clean committed activation tree.

import { immutableReadonlyMap } from './goldHuntGateManifests';
import type {
  CorpusConditionRecord, CorpusProvider, HuntPose, MechanismConditionRecord, ProviderRegistry,
} from './goldHuntGateManifests';
import {
  makeMath0CandidateProvider, PromotedMath0State, Math0DevelopmentUtilityCorpus,
  createPromotedMath0State,
} from './goldHuntCandidateProviders';
import {
  Math0PromotedStateManifest, ManifestRefusal, makeGitCommittedBytesReader,
  manifestSha256Of, verifyManifestObject,
} from './math0PromotedStateManifest';
import {
  FORWARD_PROGRAM_STATE_KIND,
  ForwardProgramStateManifestRefusal,
  Math0ForwardProgramStateManifest,
  makeForwardProgramManifestGitReader,
  verifyMath0ForwardProgramStateManifest,
} from './math0ForwardProgramStateManifest';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  EXISTING_SPINE_BASELINE_OBSERVER_ID,
  EXISTING_SPINE_ROUTING_OBSERVER_ID,
  makeObserverForCondition,
} from './goldHuntObservationRunners';

const CAPTURED_MAKE_MATH0_PROVIDER = makeMath0CandidateProvider;
const CAPTURED_MAKE_OBSERVER = makeObserverForCondition;
// R1-D3: copy every caller-visible dependency used by the mint at module
// initialization. A later rewrite of a writable CommonJS export cannot
// redirect the object placed in the private authority set. Preload/transitive
// process substitution remains a named process-integrity boundary and is
// complemented by the exact committed-source check below.
const CAPTURED_CREATE_PROMOTED_MATH0_STATE = createPromotedMath0State;
const CAPTURED_VERIFY_MANIFEST_OBJECT = verifyManifestObject;
const CAPTURED_MAKE_GIT_COMMITTED_BYTES_READER = makeGitCommittedBytesReader;
const CAPTURED_MANIFEST_SHA256_OF = manifestSha256Of;
const CAPTURED_VERIFY_FORWARD_PROGRAM_MANIFEST = verifyMath0ForwardProgramStateManifest;
const CAPTURED_MAKE_FORWARD_PROGRAM_READER = makeForwardProgramManifestGitReader;

const LOADER_IMPLEMENTATION_PATHS = Object.freeze([
  'src/run/goldHuntProductionProviders.ts',
  'src/run/math0PromotedStateManifest.ts',
  'src/run/math0ForwardProgramStateManifest.ts',
  'src/run/math0ForwardProgramArtifact.ts',
  'src/run/math0ForwardProgramReplay.ts',
  'src/run/goldHuntCandidateProviders.ts',
  'src/domains/math0/discovery.ts',
  'src/domains/math0/forwardDriver.ts',
  'src/domains/math0/primitives.ts',
  'src/domains/math0/verifier.ts',
  'src/domains/math0/ast.ts',
  'src/core/euce.ts',
] as const);

function captureLoaderImplementationAuthority(repoRoot: string): {
  implementationHead: string;
  implementationSha256: string;
} {
  let implementationHead = '';
  try {
    implementationHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot }).toString('utf8').trim();
  } catch {
    throw new ManifestRefusal('IMPLEMENTATION-SOURCE-DRIFT', 'cannot resolve the executing repository HEAD');
  }
  const bindings: Array<{ path: string; sha256: string }> = [];
  for (const path of LOADER_IMPLEMENTATION_PATHS) {
    let committed: Buffer;
    let working: Buffer;
    try {
      committed = execFileSync('git', ['show', `HEAD:${path}`], {
        cwd: repoRoot, maxBuffer: 64 * 1024 * 1024,
      });
      working = readFileSync(resolve(repoRoot, path));
    } catch {
      throw new ManifestRefusal('IMPLEMENTATION-SOURCE-DRIFT', `${path}: committed or working bytes unavailable`);
    }
    if (!working.equals(committed)) {
      throw new ManifestRefusal('IMPLEMENTATION-SOURCE-DRIFT',
        `${path}: executing worktree bytes differ from HEAD; authority cannot be minted by dirty implementation source`);
    }
    bindings.push({ path, sha256: CAPTURED_MANIFEST_SHA256_OF(committed) });
  }
  return {
    implementationHead,
    implementationSha256: CAPTURED_MANIFEST_SHA256_OF(JSON.stringify(bindings)),
  };
}

function freezeMintedStateSnapshot<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) freezeMintedStateSnapshot(child);
    Object.freeze(value);
  }
  return value;
}
// Production authority is identity-minted by the future exact-commit loader,
// never inferred from a public object's self-consistent hashes. OI-167 keeps
// this set empty until that loader can reconstruct and validate the real A-H
// executable payload. This deliberately makes production binding impossible
// during the prerequisite repair rather than preserving a false ready path.
const LOADER_AUTHENTICATED_MATH0_STATES = new WeakSet<object>();
let productionAttemptCount = 0;

/**
 * OI-167 remainder (D1–D3 as proposed 2026-08-23; D4 OPTION (a) established in design spec
 * 2026-08-24): the ONLY path that mints production authority. It consumes
 * exclusively COMMITTED bytes — the manifest is read from HEAD (a worktree
 * copy that drifts refuses), every component blob is resolved and re-hashed at
 * the manifest's source commit, the state is rebuilt through the hardened
 * capture, and the exact rebuilt object is inserted into the private mint set.
 * Public/self-consistent states keep refusing (A9). stateKind
 * 'AH-PRODUCTION' refuses until a real assembled A–H substrate exists and is
 * independently reviewed — this loader deliberately cannot overclaim.
 */
export function loadCommittedMath0ProductionState(manifestRelPath: string): {
  state: PromotedMath0State;
  receipt: {
    manifestRelPath: string;
    manifestSha256: string;
    sourceCommit: string;
    stateKind: Math0PromotedStateManifest['stateKind'];
    stateSha256: string;
    implementationHead: string;
    implementationSha256: string;
    causalComponents: string[];
    provenanceOnlyComponents: string[];
  };
} {
  const repoRoot = resolve(__dirname, '..', '..');
  const implementation = captureLoaderImplementationAuthority(repoRoot);
  let committedBytes: Buffer;
  try {
    committedBytes = execFileSync('git', ['show', `HEAD:${manifestRelPath}`], {
      cwd: repoRoot, maxBuffer: 16 * 1024 * 1024,
    });
  } catch {
    throw new ManifestRefusal('MANIFEST-NOT-COMMITTED',
      `${manifestRelPath} is not readable from HEAD; the loader consumes committed bytes only`);
  }
  let worktreeBytes: Buffer | null = null;
  try { worktreeBytes = readFileSync(resolve(repoRoot, manifestRelPath)); } catch { worktreeBytes = null; }
  if (worktreeBytes === null || !worktreeBytes.equals(committedBytes)) {
    throw new ManifestRefusal('MANIFEST-WORKTREE-DRIFT',
      `${manifestRelPath}: the worktree copy differs from HEAD; commit or restore it before loading`);
  }
  let manifest: Math0PromotedStateManifest;
  try {
    manifest = JSON.parse(committedBytes.toString('utf8')) as Math0PromotedStateManifest;
  } catch (e) {
    throw new ManifestRefusal('MANIFEST-MALFORMED', `manifest JSON parse failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  // The scientific claim boundary is local to the mint. Even a dependency
  // substituted before CommonJS module initialization cannot turn the verifier's
  // return value into permission to load an A–H claim through the development
  // path. Full schema/byte verification remains in the captured authority.
  if (manifest.stateKind !== 'DEVELOPMENT-SUBSTRATE') {
    throw new ManifestRefusal('MANIFEST-KIND-REFUSED',
      `stateKind '${String(manifest.stateKind)}' is not loadable: AH-PRODUCTION requires the separately reviewed real A–H substrate`);
  }
  const { componentHashes } = CAPTURED_VERIFY_MANIFEST_OBJECT(
    manifest,
    CAPTURED_MAKE_GIT_COMMITTED_BYTES_READER(repoRoot),
  );
  const constructedState = CAPTURED_CREATE_PROMOTED_MATH0_STATE({
    stateId: manifest.stateId,
    componentHashes,
    techniques: manifest.techniques.map((t) => ({ id: t.id, program: t.program })),
  });
  // Even a dependency substituted before this module initializes cannot make
  // its caller-owned object become the private mint identity: the loader owns
  // a fresh detached, recursively frozen snapshot. Structural validity and
  // the aggregate hash are checked again by the production provider capture.
  const state = freezeMintedStateSnapshot(structuredClone(constructedState)) as PromotedMath0State;
  if (state.stateId !== manifest.stateId
    || JSON.stringify(state.componentHashes) !== JSON.stringify(componentHashes)
    || JSON.stringify(state.techniques.map((t) => ({ id: t.id, program: t.program })))
      !== JSON.stringify(manifest.techniques.map((t) => ({ id: t.id, program: t.program })))) {
    throw new ManifestRefusal('STATE-HASH-MISMATCH',
      'constructed state context differs from the committed manifest input');
  }
  if (state.stateSha256 !== manifest.expectedStateSha256) {
    throw new ManifestRefusal('STATE-HASH-MISMATCH',
      `rebuilt state ${state.stateSha256.slice(0, 12)}… does not match manifest expectedStateSha256 ${String(manifest.expectedStateSha256).slice(0, 12)}…`);
  }
  LOADER_AUTHENTICATED_MATH0_STATES.add(state as unknown as object);
  return {
    state,
    receipt: {
      manifestRelPath,
      manifestSha256: CAPTURED_MANIFEST_SHA256_OF(committedBytes),
      sourceCommit: manifest.sourceCommit,
      stateKind: manifest.stateKind,
      stateSha256: state.stateSha256,
      implementationHead: implementation.implementationHead,
      implementationSha256: implementation.implementationSha256,
      // R1-D2: derived from the closed schema-v1 contract, never from
      // manifest-authored booleans. A later causal component requires a
      // versioned reviewed loader contract plus runtime removal evidence.
      causalComponents: ['techniques'],
      provenanceOnlyComponents: [
        'vocabularyRegistry', 'lawRegistry', 'licensedDefinitions',
        'techniqueLibrary', 'grammarOptions', 'promotedDefinitionBodies',
      ],
    },
  };
}

/**
 * OI-170: load the only production substrate schema-v1 can honestly consume.
 * The manifest carries no technique payload. Its exact committed replay
 * artifact is verified, and the four programs are derived from that artifact
 * inside the captured verification boundary before a fresh loader-owned state
 * identity enters the private production mint set.
 */
export function loadCommittedMath0ForwardProgramState(manifestRelPath: string): {
  state: PromotedMath0State;
  receipt: {
    manifestRelPath: string;
    manifestSha256: string;
    sourceCommit: string;
    stateKind: typeof FORWARD_PROGRAM_STATE_KIND;
    stateSha256: string;
    replayArtifactSha256: string;
    replaySha256: string;
    curriculumSha256: string;
    techniqueCount: number;
    implementationHead: string;
    implementationSha256: string;
    causalComponents: string[];
    provenanceOnlyComponents: string[];
  };
} {
  const repoRoot = resolve(__dirname, '..', '..');
  const implementation = captureLoaderImplementationAuthority(repoRoot);
  let committedBytes: Buffer;
  try {
    committedBytes = execFileSync('git', ['show', `HEAD:${manifestRelPath}`], {
      cwd: repoRoot, maxBuffer: 16 * 1024 * 1024,
    });
  } catch {
    throw new ManifestRefusal('MANIFEST-NOT-COMMITTED',
      `${manifestRelPath} is not readable from HEAD; the loader consumes committed bytes only`);
  }
  let worktreeBytes: Buffer | null = null;
  try { worktreeBytes = readFileSync(resolve(repoRoot, manifestRelPath)); } catch { worktreeBytes = null; }
  if (worktreeBytes === null || !worktreeBytes.equals(committedBytes)) {
    throw new ManifestRefusal('MANIFEST-WORKTREE-DRIFT',
      `${manifestRelPath}: the worktree copy differs from HEAD; commit or restore it before loading`);
  }
  let manifest: Math0ForwardProgramStateManifest;
  try {
    manifest = JSON.parse(committedBytes.toString('utf8')) as Math0ForwardProgramStateManifest;
  } catch (e) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-MALFORMED',
      `manifest JSON parse failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  // Local claim boundary: neither a substituted verifier nor a relabelled old
  // DEVELOPMENT/AH manifest may authorize this narrower mint.
  if (manifest.stateKind !== FORWARD_PROGRAM_STATE_KIND) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-KIND-REFUSED',
      `stateKind '${String(manifest.stateKind)}' is not ${FORWARD_PROGRAM_STATE_KIND}`);
  }
  const verified = CAPTURED_VERIFY_FORWARD_PROGRAM_MANIFEST(
    manifest,
    CAPTURED_MAKE_FORWARD_PROGRAM_READER(repoRoot),
  );
  // A captured CommonJS export can itself be substituted before this module
  // initializes. Therefore the verifier result is not authority merely
  // because it came through the captured function. Bind it again, locally,
  // to the exact committed manifest and replay bytes. This is intentionally a
  // small context check rather than a second full verifier implementation.
  let replayOid = '';
  let replayBytes: Buffer;
  try {
    replayOid = execFileSync('git', ['rev-parse', '--verify',
      `${manifest.sourceCommit}:${manifest.replayArtifact.path}`], { cwd: repoRoot }).toString('utf8').trim();
    replayBytes = execFileSync('git', ['cat-file', 'blob', replayOid], {
      cwd: repoRoot, maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-BYTE-MISMATCH',
      'loader-local replay bytes are not readable at the committed source context');
  }
  let localArtifact: {
    artifactSha256?: unknown;
    replay?: { replaySha256?: unknown; curriculumSha256?: unknown; finalLibrary?: unknown };
  };
  try { localArtifact = JSON.parse(replayBytes.toString('utf8')) as typeof localArtifact; }
  catch {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-MALFORMED',
      'loader-local replay artifact JSON is malformed');
  }
  const localLibrary = localArtifact.replay?.finalLibrary;
  const localTechniques = Array.isArray(localLibrary)
    ? localLibrary.map((entry) => {
      const e = entry as { id?: unknown; program?: unknown };
      return { id: e.id, program: e.program };
    })
    : [];
  const localComponentHashes = {
    vocabularyRegistry: manifest.components?.vocabularyRegistry?.sha256,
    lawRegistry: manifest.components?.lawRegistry?.sha256,
    licensedDefinitions: manifest.components?.licensedDefinitions?.sha256,
    techniqueLibrary: manifest.components?.techniqueLibrary?.sha256,
    grammarOptions: manifest.components?.grammarOptions?.sha256,
  };
  const rawReplaySha = createHash('sha256').update(replayBytes).digest('hex');
  if (manifest.replayArtifact?.path !== 'artifacts/math0_forward_program_replay.json'
    || manifest.replayArtifact?.causal !== true
    || replayOid !== manifest.replayArtifact?.blobOid
    || rawReplaySha !== manifest.replayArtifact?.sha256
    || localArtifact.artifactSha256 !== manifest.expectedReplayArtifactSha256
    || localArtifact.replay?.replaySha256 !== manifest.expectedReplaySha256
    || localArtifact.replay?.curriculumSha256 !== manifest.expectedCurriculumSha256
    || localTechniques.length !== manifest.expectedTechniqueCount
    || JSON.stringify(verified.manifest) !== JSON.stringify(manifest)
    || JSON.stringify(verified.componentHashes) !== JSON.stringify(localComponentHashes)
    || JSON.stringify(verified.techniques) !== JSON.stringify(localTechniques)
    || JSON.stringify(verified.replayArtifact) !== JSON.stringify(localArtifact)) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-STATE-MISMATCH',
      'captured verifier result differs from loader-local committed manifest/replay context');
  }
  const constructedState = CAPTURED_CREATE_PROMOTED_MATH0_STATE({
    stateId: verified.manifest.stateId,
    componentHashes: verified.componentHashes,
    techniques: verified.techniques.map((t) => ({ id: t.id, program: t.program })),
  });
  const state = freezeMintedStateSnapshot(structuredClone(constructedState)) as PromotedMath0State;
  if (state.stateId !== verified.manifest.stateId
    || JSON.stringify(state.componentHashes) !== JSON.stringify(verified.componentHashes)
    || JSON.stringify(state.techniques.map((t) => ({ id: t.id, program: t.program })))
      !== JSON.stringify(verified.techniques.map((t) => ({ id: t.id, program: t.program })))
    || state.stateSha256 !== verified.manifest.expectedStateSha256) {
    throw new ForwardProgramStateManifestRefusal('FORWARD-MANIFEST-STATE-MISMATCH',
      'loader-owned state differs from the replay-derived verified context');
  }
  LOADER_AUTHENTICATED_MATH0_STATES.add(state as object);
  return {
    state,
    receipt: {
      manifestRelPath,
      manifestSha256: CAPTURED_MANIFEST_SHA256_OF(committedBytes),
      sourceCommit: verified.manifest.sourceCommit,
      stateKind: FORWARD_PROGRAM_STATE_KIND,
      stateSha256: state.stateSha256,
      replayArtifactSha256: verified.replayArtifact.artifactSha256,
      replaySha256: verified.replayArtifact.replay.replaySha256,
      curriculumSha256: verified.replayArtifact.replay.curriculumSha256,
      techniqueCount: state.techniques.length,
      implementationHead: implementation.implementationHead,
      implementationSha256: implementation.implementationSha256,
      causalComponents: ['replayArtifact.finalLibrary.programs'],
      provenanceOnlyComponents: [
        'vocabularyRegistry', 'lawRegistry', 'licensedDefinitions',
        'techniqueLibrary', 'grammarOptions', 'promotedDefinitionBodies',
      ],
    },
  };
}

/** Read-only process-local activity receipt for the Step-6/7 evidence writer.
 *  It is diagnostic only: authorization never derives from this counter. */
export function readProductionProviderActivity(): Readonly<{ attempts: number }> {
  return Object.freeze({ attempts: productionAttemptCount });
}

function activityCounted(provider: CorpusProvider): CorpusProvider {
  const receiver = provider;
  const attempt = provider.attempt;
  return Object.freeze({
    providerId: provider.providerId,
    providerVersion: provider.providerVersion,
    conditionId: provider.conditionId,
    attempt: (pose: HuntPose, seed: number) => {
      productionAttemptCount += 1;
      return Reflect.apply(attempt, receiver, [pose, seed]);
    },
  });
}

const providerFactory = (
  providerId: string,
  math0State?: PromotedMath0State,
  math0UtilityCorpus?: Math0DevelopmentUtilityCorpus,
): ((mechanism: MechanismConditionRecord, corpus: CorpusConditionRecord) => CorpusProvider) => {
  switch (providerId) {
    case 'math0-forward-candidate':
      return (mechanism) => {
        if (mechanism.conditionId !== 'math0') {
          throw new Error(`math0-forward-candidate binds ONLY math0 (got '${mechanism.conditionId}')`);
        }
        if (math0State === undefined) {
          throw new Error(
            'PROMOTED-STATE-MISSING: the production mechanism manifest has no bound '
            + 'vocabulary/law/licensed-definition/technique/grammar state; activation refuses',
          );
        }
        if (!LOADER_AUTHENTICATED_MATH0_STATES.has(math0State as object)) {
          throw new Error(
            'PROMOTED-STATE-AUTHORITY-UNMINTED: a public/self-consistent state is integrity data, '
            + 'not production authority; bind only an exact state minted by a committed production-substrate loader',
          );
        }
        if (math0UtilityCorpus === undefined) {
          throw new Error(
            'UTILITY-CORPUS-MISSING: production selection requires a hash-bound '
            + 'development corpus disjoint from the hunt corpus',
          );
        }
        return activityCounted(CAPTURED_MAKE_MATH0_PROVIDER('math0', math0State, math0UtilityCorpus));
      };
    case EXISTING_SPINE_BASELINE_OBSERVER_ID:
      return (mechanism) => {
        if (mechanism.conditionId !== 'classical' && mechanism.conditionId !== 'gametheory') {
          throw new Error(`existing-spine-baseline-observer binds ONLY classical|gametheory (got '${mechanism.conditionId}')`);
        }
        return activityCounted(CAPTURED_MAKE_OBSERVER(mechanism.conditionId));
      };
    case EXISTING_SPINE_ROUTING_OBSERVER_ID:
      return (mechanism) => {
        if (mechanism.conditionId !== 'cross-domain') {
          throw new Error(`existing-spine-routing-observer binds ONLY cross-domain (got '${mechanism.conditionId}')`);
        }
        return activityCounted(CAPTURED_MAKE_OBSERVER('cross-domain'));
      };
    default:
      throw new Error(`unknown production provider identity '${providerId}'`);
  }
};

export function buildProductionProviderRegistry(deps?: {
  math0State: PromotedMath0State;
  math0UtilityCorpus: Math0DevelopmentUtilityCorpus;
}): ProviderRegistry {
  return immutableReadonlyMap([
    ['math0-forward-candidate', providerFactory(
      'math0-forward-candidate', deps?.math0State, deps?.math0UtilityCorpus,
    )],
    [EXISTING_SPINE_BASELINE_OBSERVER_ID, providerFactory(EXISTING_SPINE_BASELINE_OBSERVER_ID)],
    [EXISTING_SPINE_ROUTING_OBSERVER_ID, providerFactory(EXISTING_SPINE_ROUTING_OBSERVER_ID)],
  ]);
}

/**
 * Default activation registry. It deliberately has no invented promoted
 * Math0 state; binding the math0 provider therefore fails closed until a
 * manifest reader supplies a hash-verified state to
 * buildProductionProviderRegistry().
 */
export const PRODUCTION_PROVIDER_REGISTRY: ProviderRegistry = buildProductionProviderRegistry();
