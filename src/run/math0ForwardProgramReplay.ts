// OI-170 — measurement-minted replay of the frozen Math0 foundation ladder.
//
// This module is deliberately narrower than the A–H tower. It executes the
// real Math0Discovery lifecycle from an engine-owned EMPTY library and captures
// the complete retained ProgEq library plus every curriculum outcome. The
// result is the only payload schema-v1's forward provider can causally consume.
// It does not claim to serialize laws, vocabulary, functions, limits,
// derivatives, integral records, or any other A–H authority.

import { Math0Discovery, SolveOutcome, snapshotProgEq } from '../domains/math0/discovery';
import { printEquation } from '../domains/math0/ast';
import { ProgEq, progEqToString } from '../domains/math0/primitives';
import { MATH_FOUNDATION_RUNGS, foundationProblem } from './mathFoundationDemo';
import { manifestCanonicalJson, manifestSha256Of } from './math0PromotedStateManifest';

export const MATH0_FORWARD_REPLAY_KIND = 'MATH0-FOUNDATION-FORWARD-PROGRAM-REPLAY' as const;
export const MATH0_FORWARD_REPLAY_CURRICULUM_ID = 'math0-foundation-m0-m3-v1' as const;
export const MATH0_FORWARD_REPLAY_CONFIG = Object.freeze({
  maxCombos: 4000,
  gapDirected: true,
  seed: 0x6d617468,
  enableIterate: false,
});

export type Math0FoundationRungId = typeof MATH_FOUNDATION_RUNGS[number]['id'];

export interface Math0ReplayTechnique {
  id: string;
  program: ProgEq;
  canonicalProgram: string;
  programSha256: string;
  arity: number;
  solvedCount: number;
  generalizationScore: number;
  firstAdmittedAt: Math0FoundationRungId;
}

export interface Math0ReplayRow {
  rungId: Math0FoundationRungId;
  role: typeof MATH_FOUNDATION_RUNGS[number]['role'];
  problem: { name: string; rung: string; premises: string[]; goal: string };
  problemSha256: string;
  status: SolveOutcome['status'];
  enumerationSteps: number;
  librarySizeBefore: number;
  librarySizeAfter: number;
  libraryDelta: number;
  technique: null | {
    id: string;
    program: ProgEq;
    canonicalProgram: string;
    programSha256: string;
    generalizationScore: number;
  };
  reusedId: string | null;
  note: string | null;
}

export interface Math0FoundationReplayArtifact {
  schemaVersion: 1;
  replayKind: typeof MATH0_FORWARD_REPLAY_KIND;
  curriculumId: typeof MATH0_FORWARD_REPLAY_CURRICULUM_ID;
  config: typeof MATH0_FORWARD_REPLAY_CONFIG;
  initialLibrarySize: 0;
  curriculumSha256: string;
  rows: Math0ReplayRow[];
  finalLibrary: Math0ReplayTechnique[];
  negativeControl: {
    rungId: 'unsound-control';
    status: SolveOutcome['status'];
    libraryDelta: number;
    problemSha256: string;
  };
  replaySha256: string;
}

export class ReplayRefusal extends Error {
  constructor(public readonly code:
    | 'REPLAY-AUTHORITY-UNMINTED'
    | 'REPLAY-MALFORMED'
    | 'REPLAY-HASH-MISMATCH'
    | 'REPLAY-CURRICULUM-MISMATCH'
    | 'REPLAY-PROGRAM-MISMATCH'
    | 'REPLAY-PROGRAM-NOT-UNIQUE'
    | 'REPLAY-REUSE-MISMATCH'
    | 'REPLAY-NEGATIVE-CONTROL-MISMATCH',
  detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'ReplayRefusal';
  }
}

const REPLAY_MINTS = new WeakSet<object>();
const SHA256 = /^[a-f0-9]{64}$/;
const TOP_KEYS = [
  'config', 'curriculumId', 'curriculumSha256', 'finalLibrary',
  'initialLibrarySize', 'negativeControl', 'replayKind', 'replaySha256',
  'rows', 'schemaVersion',
].sort();
const ROW_KEYS = [
  'enumerationSteps', 'libraryDelta', 'librarySizeAfter', 'librarySizeBefore',
  'note', 'problem', 'problemSha256', 'reusedId', 'role', 'rungId', 'status',
  'technique',
].sort();
const PROBLEM_KEYS = ['goal', 'name', 'premises', 'rung'].sort();
const ROW_TECHNIQUE_KEYS = [
  'canonicalProgram', 'generalizationScore', 'id', 'program', 'programSha256',
].sort();
const FINAL_TECHNIQUE_KEYS = [
  'arity', 'canonicalProgram', 'firstAdmittedAt', 'generalizationScore', 'id',
  'program', 'programSha256', 'solvedCount',
].sort();
const NEGATIVE_KEYS = ['libraryDelta', 'problemSha256', 'rungId', 'status'].sort();
const CONFIG_KEYS = ['enableIterate', 'gapDirected', 'maxCombos', 'seed'].sort();

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const exactKeys = (v: unknown, keys: readonly string[]): v is Record<string, unknown> =>
  isRecord(v) && JSON.stringify(Object.keys(v).sort()) === JSON.stringify([...keys].sort());
const sha = (v: unknown): string => manifestSha256Of(manifestCanonicalJson(v));
const deepFreeze = <T>(v: T): T => {
  if (v !== null && typeof v === 'object' && !Object.isFrozen(v)) {
    for (const child of Object.values(v as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(v);
  }
  return v;
};

function captureProgram(program: unknown): { program: ProgEq; canonicalProgram: string; programSha256: string } {
  const captured = snapshotProgEq(program);
  if (!captured.ok) {
    throw new ReplayRefusal('REPLAY-PROGRAM-MISMATCH', captured.receipt.detail);
  }
  const canonicalProgram = progEqToString(captured.snapshot);
  return {
    program: captured.snapshot,
    canonicalProgram,
    programSha256: sha(captured.snapshot),
  };
}

function curriculumPayload(): Array<{
  rungId: Math0FoundationRungId;
  role: typeof MATH_FOUNDATION_RUNGS[number]['role'];
  problem: { name: string; rung: string; premises: string[]; goal: string };
}> {
  return MATH_FOUNDATION_RUNGS.map((rung) => {
    const p = foundationProblem(rung);
    return {
      rungId: rung.id,
      role: rung.role,
      problem: {
        name: p.name,
        rung: p.rung,
        premises: p.premises.map(printEquation),
        goal: printEquation(p.goal),
      },
    };
  });
}

function artifactBody(a: Math0FoundationReplayArtifact): Omit<Math0FoundationReplayArtifact, 'replaySha256'> {
  const { replaySha256: _drop, ...body } = a;
  return body;
}

export async function runMath0FoundationProgramReplay(): Promise<Math0FoundationReplayArtifact> {
  const engine = new Math0Discovery(
    MATH0_FORWARD_REPLAY_CONFIG.maxCombos,
    MATH0_FORWARD_REPLAY_CONFIG.gapDirected,
    MATH0_FORWARD_REPLAY_CONFIG.seed,
  );
  if (engine.library.length !== 0) {
    throw new ReplayRefusal('REPLAY-MALFORMED', 'foundation replay did not begin from an empty library');
  }

  const curriculum = curriculumPayload();
  const rows: Math0ReplayRow[] = [];
  const firstAdmission = new Map<string, Math0FoundationRungId>();
  for (let i = 0; i < MATH_FOUNDATION_RUNGS.length; i++) {
    const rung = MATH_FOUNDATION_RUNGS[i];
    const before = engine.library.length;
    const outcome = await engine.solve(foundationProblem(rung), {
      enableIterate: MATH0_FORWARD_REPLAY_CONFIG.enableIterate,
    });
    const after = engine.library.length;
    const t = outcome.technique === undefined ? null : captureProgram(outcome.technique.program);
    if (after > before && outcome.technique !== undefined) firstAdmission.set(outcome.technique.id, rung.id);
    const problem = curriculum[i].problem;
    rows.push({
      rungId: rung.id,
      role: rung.role,
      problem,
      problemSha256: sha(problem),
      status: outcome.status,
      enumerationSteps: outcome.enumerationSteps,
      librarySizeBefore: before,
      librarySizeAfter: after,
      libraryDelta: after - before,
      technique: outcome.technique === undefined ? null : {
        id: outcome.technique.id,
        ...t!,
        generalizationScore: outcome.technique.gen,
      },
      reusedId: outcome.reusedId ?? null,
      note: outcome.note ?? null,
    });
  }

  const finalLibrary: Math0ReplayTechnique[] = engine.library.map((t) => {
    const captured = captureProgram(t.program);
    const admittedAt = firstAdmission.get(t.id);
    if (admittedAt === undefined) {
      throw new ReplayRefusal('REPLAY-MALFORMED', `retained technique ${t.id} has no live admission row`);
    }
    return {
      id: t.id,
      ...captured,
      arity: t.arity,
      solvedCount: t.solvedCount,
      generalizationScore: t.gen,
      firstAdmittedAt: admittedAt,
    };
  });
  const negative = rows.find((r) => r.rungId === 'unsound-control');
  if (negative === undefined) throw new ReplayRefusal('REPLAY-MALFORMED', 'unsound control row absent');

  const body: Omit<Math0FoundationReplayArtifact, 'replaySha256'> = {
    schemaVersion: 1,
    replayKind: MATH0_FORWARD_REPLAY_KIND,
    curriculumId: MATH0_FORWARD_REPLAY_CURRICULUM_ID,
    config: MATH0_FORWARD_REPLAY_CONFIG,
    initialLibrarySize: 0,
    curriculumSha256: sha(curriculum),
    rows,
    finalLibrary,
    negativeControl: {
      rungId: 'unsound-control',
      status: negative.status,
      libraryDelta: negative.libraryDelta,
      problemSha256: negative.problemSha256,
    },
  };
  const replay = deepFreeze({ ...body, replaySha256: sha(body) }) as Math0FoundationReplayArtifact;
  REPLAY_MINTS.add(replay as object);
  return replay;
}

export function serializeMintedMath0FoundationReplay(value: Math0FoundationReplayArtifact): string {
  if (!REPLAY_MINTS.has(value as object)) {
    throw new ReplayRefusal('REPLAY-AUTHORITY-UNMINTED', 'only the exact live replay result may be serialized');
  }
  return JSON.stringify(value, null, 2) + '\n';
}

/** Pure validation used by the future committed-bytes loader and by controls. */
export function validateMath0FoundationReplayArtifact(value: unknown): Math0FoundationReplayArtifact {
  if (!exactKeys(value, TOP_KEYS)) {
    throw new ReplayRefusal('REPLAY-MALFORMED', `top-level keys must be exactly ${TOP_KEYS.join(',')}`);
  }
  const a = value as unknown as Math0FoundationReplayArtifact;
  if (a.schemaVersion !== 1 || a.replayKind !== MATH0_FORWARD_REPLAY_KIND
    || a.curriculumId !== MATH0_FORWARD_REPLAY_CURRICULUM_ID
    || a.initialLibrarySize !== 0 || !SHA256.test(a.replaySha256)
    || !Array.isArray(a.rows) || !Array.isArray(a.finalLibrary)) {
    throw new ReplayRefusal('REPLAY-MALFORMED', 'schema/kind/curriculum/initial state/hash/arrays malformed');
  }
  if (!exactKeys(a.config, CONFIG_KEYS)
    || manifestCanonicalJson(a.config) !== manifestCanonicalJson(MATH0_FORWARD_REPLAY_CONFIG)) {
    throw new ReplayRefusal('REPLAY-CURRICULUM-MISMATCH', 'replay config differs from the frozen contract');
  }
  if (sha(artifactBody(a)) !== a.replaySha256) {
    throw new ReplayRefusal('REPLAY-HASH-MISMATCH', 'replay aggregate digest does not match the artifact body');
  }

  const expectedCurriculum = curriculumPayload();
  if (a.curriculumSha256 !== sha(expectedCurriculum) || a.rows.length !== expectedCurriculum.length) {
    throw new ReplayRefusal('REPLAY-CURRICULUM-MISMATCH', 'curriculum digest or row count differs from the live frozen curriculum');
  }
  const admitted = new Map<string, { canonicalProgram: string; programSha256: string; firstAdmittedAt: Math0FoundationRungId }>();
  let priorSize = 0;
  for (let i = 0; i < a.rows.length; i++) {
    const row = a.rows[i];
    const expected = expectedCurriculum[i];
    if (!exactKeys(row, ROW_KEYS) || !exactKeys(row.problem, PROBLEM_KEYS)) {
      throw new ReplayRefusal('REPLAY-MALFORMED', `row ${i} has an open or malformed shape`);
    }
    if (row.rungId !== expected.rungId || row.role !== expected.role
      || manifestCanonicalJson(row.problem) !== manifestCanonicalJson(expected.problem)
      || row.problemSha256 !== sha(expected.problem)) {
      throw new ReplayRefusal('REPLAY-CURRICULUM-MISMATCH', `row ${i} does not bind the expected problem`);
    }
    if (!Number.isSafeInteger(row.enumerationSteps) || row.enumerationSteps < 0
      || !Number.isSafeInteger(row.librarySizeBefore) || !Number.isSafeInteger(row.librarySizeAfter)
      || row.librarySizeBefore !== priorSize
      || row.libraryDelta !== row.librarySizeAfter - row.librarySizeBefore
      || row.libraryDelta < 0 || row.libraryDelta > 1) {
      throw new ReplayRefusal('REPLAY-MALFORMED', `row ${i} library/cost evidence is incoherent`);
    }
    priorSize = row.librarySizeAfter;
    if (row.technique !== null) {
      if (!exactKeys(row.technique, ROW_TECHNIQUE_KEYS)) {
        throw new ReplayRefusal('REPLAY-MALFORMED', `row ${i} technique has an open shape`);
      }
      const captured = captureProgram(row.technique.program);
      if (captured.canonicalProgram !== row.technique.canonicalProgram
        || captured.programSha256 !== row.technique.programSha256
        || typeof row.technique.id !== 'string' || row.technique.id.length === 0
        || typeof row.technique.generalizationScore !== 'number'
        || !Number.isFinite(row.technique.generalizationScore)) {
        throw new ReplayRefusal('REPLAY-PROGRAM-MISMATCH', `row ${i} program identity/evidence differs`);
      }
      if (row.libraryDelta === 1) {
        if (admitted.has(row.technique.id)) throw new ReplayRefusal('REPLAY-PROGRAM-MISMATCH', `duplicate admission id ${row.technique.id}`);
        admitted.set(row.technique.id, {
          canonicalProgram: captured.canonicalProgram,
          programSha256: captured.programSha256,
          firstAdmittedAt: row.rungId,
        });
      } else {
        const retained = admitted.get(row.technique.id);
        if (retained === undefined || row.reusedId !== row.technique.id
          || retained.canonicalProgram !== captured.canonicalProgram
          || retained.programSha256 !== captured.programSha256) {
          throw new ReplayRefusal('REPLAY-REUSE-MISMATCH',
            `row ${i} does not reuse the already-admitted program bound to ${row.technique.id}`);
        }
      }
    } else if (row.libraryDelta !== 0) {
      throw new ReplayRefusal('REPLAY-PROGRAM-MISMATCH', `row ${i} grows the library without a technique outcome`);
    }
    if (row.reusedId !== null
      && (typeof row.reusedId !== 'string' || row.reusedId.length === 0 || !admitted.has(row.reusedId))) {
      throw new ReplayRefusal('REPLAY-REUSE-MISMATCH', `row ${i} names an unavailable reused technique`);
    }
  }

  if (a.finalLibrary.length !== priorSize || a.finalLibrary.length !== admitted.size) {
    throw new ReplayRefusal('REPLAY-PROGRAM-MISMATCH', 'final library does not equal the live admission set');
  }
  const ids = new Set<string>();
  const programDigests = new Set<string>();
  for (let i = 0; i < a.finalLibrary.length; i++) {
    const t = a.finalLibrary[i];
    if (!exactKeys(t, FINAL_TECHNIQUE_KEYS)) {
      throw new ReplayRefusal('REPLAY-MALFORMED', `final technique ${i} has an open shape`);
    }
    const captured = captureProgram(t.program);
    const origin = admitted.get(t.id);
    if (ids.has(t.id) || origin === undefined
      || captured.canonicalProgram !== t.canonicalProgram
      || captured.programSha256 !== t.programSha256
      || origin.canonicalProgram !== t.canonicalProgram
      || origin.programSha256 !== t.programSha256
      || origin.firstAdmittedAt !== t.firstAdmittedAt
      || !Number.isSafeInteger(t.arity) || t.arity < 0
      || !Number.isSafeInteger(t.solvedCount) || t.solvedCount < 1
      || typeof t.generalizationScore !== 'number' || !Number.isFinite(t.generalizationScore)) {
      throw new ReplayRefusal('REPLAY-PROGRAM-MISMATCH', `final technique ${i} identity/lineage is incoherent`);
    }
    if (programDigests.has(t.programSha256)) {
      throw new ReplayRefusal('REPLAY-PROGRAM-NOT-UNIQUE',
        `final technique ${i} duplicates an already-retained executable program`);
    }
    ids.add(t.id);
    programDigests.add(t.programSha256);
  }

  if (!exactKeys(a.negativeControl, NEGATIVE_KEYS)
    || a.negativeControl.rungId !== 'unsound-control'
    || a.negativeControl.status !== 'UNSOLVED'
    || a.negativeControl.libraryDelta !== 0) {
    throw new ReplayRefusal('REPLAY-NEGATIVE-CONTROL-MISMATCH', 'unrelated-equalities control was absent, altered, or admitted');
  }
  const negativeRow = a.rows.find((r) => r.rungId === 'unsound-control');
  if (negativeRow === undefined || negativeRow.problemSha256 !== a.negativeControl.problemSha256
    || negativeRow.status !== a.negativeControl.status
    || negativeRow.libraryDelta !== a.negativeControl.libraryDelta) {
    throw new ReplayRefusal('REPLAY-NEGATIVE-CONTROL-MISMATCH', 'negative-control summary differs from its measured row');
  }

  return deepFreeze(structuredClone(a));
}
