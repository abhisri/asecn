/** VL6b. Decisions see only the exterior and, on request, one interior column. */
import { createHash } from 'node:crypto';
import { ProcedureLibrary, executeAcquiredProcedureById } from '../../learning/procedureInterpreter';
import { ExecutionErrorCode, ProcedureLibraryFreeze } from '../../learning/procedureTypes';
import { BoundsRecord, GrayscaleImage, PixelCoord } from './visualPrimitives';
import { ACTIONS, Action, Observation, loadViewLibrary, readOnce, viewRegistry } from './vl6ViewChoice';

export const COLUMNS = ['left', 'middle', 'right'] as const;
export type Column = typeof COLUMNS[number];
export type Mode = 'adaptive' | 'no-look' | 'always' | Column;
export const evidenceRegistry = {
  ...viewRegistry, floorVersion: 'vl6b-floor-v1',
  constants: [...viewRegistry.constants, ...COLUMNS.map(value => ({ type: 'column', value }))],
};
const VL6A_HASH = '867fb04cdc9d28a139e65e7dc56f1b9c9d282315020c1ad8ec3c574e417018af';
const OLD_SELECTOR = 'VL6_CHOOSE_28';
export const POLICY = { ask: 'VL6_ASK_29', where: 'VL6_WHERE_30', decide: 'VL6_DECIDE_31' };

export function loadEvidenceLibrary(snapshot: ProcedureLibraryFreeze) {
  const prior = snapshot.procedures.slice(0, 28);
  const bodies = prior.map(({ id, params, returnType, body, dependencyIds }) =>
    ({ id, params, returnType, body, dependencyIds }));
  if (createHash('sha256').update(JSON.stringify(bodies)).digest('hex') !== VL6A_HASH ||
      prior.some(p => p.lifecycleState !== 'active') ||
      new Set(snapshot.procedures.map(p => p.id)).size !== snapshot.procedures.length) {
    throw new Error('Expected the original 28 active VL6a procedures in acquisition order');
  }
  const library = new ProcedureLibrary(evidenceRegistry.domainId, evidenceRegistry.floorVersion);
  if (snapshot.primitiveFloorVersion === viewRegistry.floorVersion) {
    if (snapshot.procedures.length !== 28 || snapshot.nextId !== 29) throw new Error('Invalid VL6a library');
    loadViewLibrary(snapshot);
    library.importFreeze({ ...snapshot, primitiveFloorVersion: evidenceRegistry.floorVersion }, evidenceRegistry);
  } else {
    library.importFreeze(snapshot, evidenceRegistry);
  }
  return library;
}

export interface Evidence {
  dark: PixelCoord[];
  light: PixelCoord[];
}

export interface PixelSource {
  width: number;
  height: number;
  proposal: BoundsRecord;
  at(x: number, y: number): number;
}

export function sourceFor({ image, proposal }: Observation): PixelSource {
  const { width, height, pixels } = image;
  if (!(pixels instanceof Uint8Array) || pixels.length !== width * height) throw new RangeError('Invalid image buffer');
  return { width, height, proposal, at: (x, y) => pixels[y * width + x] };
}

export function columnX(b: BoundsRecord, col: Column) {
  if (col === 'middle') return Math.floor((b.minX + b.maxX) / 2);
  if (col === 'left') return b.minX;
  if (col === 'right') return b.maxX;
  throw new RangeError('Unknown observation');
}

class Stopped extends Error {
  constructor(readonly code: ExecutionErrorCode, readonly observer: Observer) { super(code); }
}

/** One instance per episode. Hidden pixels are never passed to a candidate.
 * The teacher can run independent trials to compare alternative measurements. */
export class Observer {
  steps = 0;
  exteriorPixels = 0;
  extraPixels = 0;
  private readonly exterior: GrayscaleImage;
  readonly initial: Evidence;
  constructor(readonly library: ProcedureLibrary, private readonly source: PixelSource) {
    const { width, height, proposal: b } = source;
    if (![width,height,b.minX,b.maxX,b.minY,b.maxY].every(Number.isSafeInteger) ||
        b.minX < 0 || b.minY < 0 || b.minX > b.maxX || b.minY > b.maxY ||
        b.maxX >= width || b.maxY >= height) throw new RangeError('Invalid image or crop');
    // White padding supplies a coordinate frame for VL1_BOUNDS. Never count
    // that padding as an observed pixel in either list.
    this.exterior = { width, height, pixels: new Uint8Array(width * height).fill(255) };
    const points: PixelCoord[] = [];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY) continue;
      this.exterior.pixels[y * width + x] = source.at(x, y);
      points.push({x, y});
    }
    this.exteriorPixels = points.length;
    const dark = this.call<PixelCoord[]>('VL1_MASK_1', this.exterior);
    const seen = new Set(dark.map(p => p.y * width + p.x));
    this.initial = { dark, light: points.filter(p => !seen.has(p.y * width + p.x)) };
  }

  call<T>(id: string, observation: unknown, query: unknown = null): T {
    const res = executeAcquiredProcedureById(id, { observation, query }, this.library, evidenceRegistry);
    this.steps += res.stepsUsed;
    if (!res.ok) throw new Stopped(res.errorCode!, this);
    return res.value as T;
  }

  bounds() {
    return this.call<BoundsRecord | null>('VL1_BOUNDS_2', this.exterior);
  }

  /** Measure just one column using the frozen VL1 mask on a one-pixel-wide image. */
  look(col: Column): Evidence {
    if (this.extraPixels) throw new Error('Only one extra observation is allowed');
    const b = this.source.proposal;
    const x = columnX(b, col);
    const height = b.maxY - b.minY + 1;
    const pixels = new Uint8Array(height);
    for (let y = 0; y < height; y++) pixels[y] = this.source.at(x, b.minY + y);
    this.extraPixels = height;
    const mask = this.call<PixelCoord[]>('VL1_MASK_1', {width: 1, height, pixels});
    const darkRows = new Set(mask.map(p => p.y));
    const dark: PixelCoord[] = [], light: PixelCoord[] = [];
    for (let y = 0; y < height; y++) {
      (darkRows.has(y) ? dark : light).push({ x, y: b.minY + y });
    }
    return {dark, light};
  }
}

export interface Decision {
  exterior: [number, number];
  column: Column | null;
  sample: [number, number] | null;
  action: Action | null;
  error?: ExecutionErrorCode;
  steps: number;
  exteriorPixels: number;
  extraPixels: number;
}

/** Fixed-location baselines use the same learned ask gate and final decoder.
 * 'always' bypasses the gate and still uses the learned location policy. */
export function decide(source: PixelSource, library: ProcedureLibrary, mode: Mode): Decision {
  const trace: Decision = {exterior:[0,0], column:null, sample:null, action:null,
    steps:0, exteriorPixels:0, extraPixels:0};
  let observer: Observer | undefined;
  try {
    observer = new Observer(library, source);
    const {dark, light} = observer.initial;
    trace.exterior = [dark.length, light.length];
    const ask = mode === 'always' || (mode !== 'no-look' &&
      observer.call<boolean>(POLICY.ask, dark, light));
    if (ask) {
      const col = mode === 'adaptive' || mode === 'always'
        ? observer.call<Column>(POLICY.where, observer.bounds(), source.proposal) : mode;
      if (!COLUMNS.includes(col)) throw new Error('Invalid column');
      trace.column = col;
      const sample = observer.look(col);
      trace.sample = [sample.dark.length, sample.light.length];
      trace.action = observer.call<Action>(POLICY.decide, sample.dark, sample.light);
    } else {
      trace.action = observer.call<Action>(OLD_SELECTOR, dark, light);
    }
    if (!ACTIONS.includes(trace.action)) throw new Error('Invalid action');
  } catch (e) {
    if (!(e instanceof Stopped)) throw e;
    observer = e.observer;
    trace.error = e.code;
  }
  trace.steps = observer.steps;
  trace.exteriorPixels = observer.exteriorPixels;
  trace.extraPixels = observer.extraPixels;
  return trace;
}

// Only after a decision is final can the reader receive a full image.
export function readWithEvidence(input: Observation, library: ProcedureLibrary, mode: Mode) {
  const decision = decide(sourceFor(input), library, mode);
  const reading = decision.action ? readOnce(input, library, decision.action) : null;
  return { decision, reading };
}
