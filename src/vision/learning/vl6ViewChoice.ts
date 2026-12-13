/** One view decision before a single call to the frozen VL5 reader. */
import { createHash } from 'node:crypto';
import { ProcedureLibrary, executeAcquiredProcedureById } from '../../learning/procedureInterpreter';
import { ExecutionErrorCode, ProcedureLibraryFreeze } from '../../learning/procedureTypes';
import {
  BoundsRecord, GrayscaleImage, PixelCoord, VISUAL_V5_FLOOR_VERSION, createVisualV5PrimitiveRegistry,
} from './visualPrimitives';

export const ACTIONS = ['keep', 'crop', 'invert'] as const;
export type Action = typeof ACTIONS[number];
export type Strategy = Action | 'learned';
export interface Observation {
  image: GrayscaleImage;
  proposal: BoundsRecord; // inclusive coordinates supplied with the image
}

// Extend only the output vocabulary. All 43 operations retain their VL5 semantics.
const previous = createVisualV5PrimitiveRegistry();
export const viewRegistry = {
  ...previous,
  floorVersion: 'vl6a-floor-v1',
  constants: [...previous.constants, ...ACTIONS.map(value => ({ type: 'view', value }))],
};

const MASK = 'VL1_MASK_1';
const READER = 'VL5_READ_STRING_LTR_26';
const VL5_BODY_HASH = '01b5190b689e0e2d6186607a8af8a87ae8ccd7dc198363d2156ab4a2fe3cf40e';

export function loadViewLibrary(snapshot: ProcedureLibraryFreeze): ProcedureLibrary {
  const prior = snapshot.procedures.slice(0, 26);
  const bodies = prior.map(({id, params, returnType, body, dependencyIds}) =>
    ({id, params, returnType, body, dependencyIds}));
  const digest = createHash('sha256').update(JSON.stringify(bodies)).digest('hex');
  const initial = snapshot.primitiveFloorVersion === VISUAL_V5_FLOOR_VERSION;
  if (digest !== VL5_BODY_HASH || prior.some(p => p.lifecycleState !== 'active') ||
      (initial && (snapshot.procedures.length !== 26 || snapshot.nextId !== 27)) ||
      new Set(snapshot.procedures.map(p => p.id)).size !== snapshot.procedures.length) {
    throw new Error('Expected the original 26 active VL5 programs in acquisition order');
  }
  const library = new ProcedureLibrary(viewRegistry.domainId, viewRegistry.floorVersion);
  // Preserve each procedure's actual acquisition floor when extending the library.
  library.importFreeze(initial ? { ...snapshot, primitiveFloorVersion: viewRegistry.floorVersion } : snapshot,
    viewRegistry);
  return library;
}

function validate({ image, proposal }: Observation): void {
  const { width, height, pixels } = image;
  const { minX, maxX, minY, maxY } = proposal;
  if (![width, height, minX, maxX, minY, maxY].every(Number.isSafeInteger) ||
      !(pixels instanceof Uint8Array) || width * height !== pixels.length ||
      minX < 0 || minY < 0 || minX > maxX || minY > maxY || maxX >= width || maxY >= height) {
    throw new RangeError('Invalid image or proposed crop');
  }
}

export function applyView(input: Observation, action: Action): GrayscaleImage {
  validate(input);
  const { image, proposal: box } = input;
  if (action === 'keep') return image;
  if (action === 'invert') return { ...image, pixels: image.pixels.map(p => 255 - p) };
  if (action !== 'crop') throw new RangeError('Unknown view');
  const width = box.maxX - box.minX + 1, height = box.maxY - box.minY + 1;
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const start = (box.minY + y) * image.width + box.minX;
    pixels.set(image.pixels.subarray(start, start + width), y * width);
  }
  return { width, height, pixels };
}

/**
 * Supplied spatial projection. Partition just the coordinates that the proposed
 * crop would discard, using the acquired mask. Both lists reach the learner.
 * No candidate view has been generated or read at this point.
 */
export function projectExterior(input: Observation, library: ProcedureLibrary) {
  validate(input);
  const { image, proposal: b } = input;
  const mask = executeAcquiredProcedureById(MASK, { observation: image, query: null }, library, viewRegistry);
  if (!mask.ok) return { ok: false as const, steps: mask.stepsUsed, error: mask.errorCode! };
  const indices = new Set((mask.value as PixelCoord[]).map(p => p.y * image.width + p.x));
  const dark: PixelCoord[] = [], light: PixelCoord[] = [];
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY) continue;
      const bucket = indices.has(y * image.width + x) ? dark : light;
      bucket.push({ x, y });
    }
  }
  return { ok: true as const, dark, light, steps: mask.stepsUsed, scanned: image.pixels.length };
}

export interface Reading {
  action: Action | null;
  tokens: string[] | null;
  error?: ExecutionErrorCode;
  fallback: boolean;
  exterior?: { dark: number; light: number };
  maskSteps: number;
  policySteps: number;
  projectionPixels: number;
  transforms: number;
  readerCalls: number;
  readerSteps: number;
}

/** Only the deliberate removal control requests fallback. All execution errors stop. */
export function readOnce(input: Observation, library: ProcedureLibrary, strategy: Strategy,
                         selectorId?: string, fallbackOnDisabled = false): Reading {
  const r: Reading = {
    action: null, tokens: null, fallback: false, maskSteps: 0, policySteps: 0,
    projectionPixels: 0, transforms: 0, readerCalls: 0, readerSteps: 0,
  };
  if (strategy !== 'learned') {
    r.action = strategy;
  } else if (!selectorId) {
    throw new Error('Missing selector ID');
  } else if (fallbackOnDisabled && library.getProcedure(selectorId)?.lifecycleState === 'disabled') {
    r.action = 'keep';
    r.fallback = true;
  } else {
    const evidence = projectExterior(input, library);
    r.maskSteps = evidence.steps;
    if (!evidence.ok) return { ...r, error: evidence.error };
    r.exterior = { dark: evidence.dark.length, light: evidence.light.length };
    r.projectionPixels = evidence.scanned;
    const decision = executeAcquiredProcedureById(selectorId, {
      observation: evidence.dark, query: evidence.light,
    }, library, viewRegistry);
    r.policySteps = decision.stepsUsed;
    if (!decision.ok) return { ...r, error: decision.errorCode };
    if (!ACTIONS.includes(decision.value as Action)) throw new Error('Invalid selector output');
    r.action = decision.value as Action;
  }
  const view = applyView(input, r.action);
  r.transforms = Number(r.action !== 'keep');
  const read = executeAcquiredProcedureById(READER, { observation: view, query: null }, library, viewRegistry);
  r.readerCalls = 1;
  r.readerSteps = read.stepsUsed;
  if (!read.ok) return { ...r, error: read.errorCode };
  r.tokens = read.value as string[];
  return r;
}
