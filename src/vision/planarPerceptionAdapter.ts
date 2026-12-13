/**
 * Fixed Pixel-Only Planar Perception Adapter (PNG -> Observable 2D Relations).
 *
 * Reads ONLY raw PNG image bytes (or a PNG file path). Has ZERO access to
 * renderer ground-truth specs, expected answers, or ECN rule libraries.
 *
 * Explicit perception boundaries:
 *   1. Decodes 8-bit RGB/RGBA PNG pixels directly in pure TypeScript (`zlib`).
 *   2. Detects flat-colored objects using the disclosed fixed color palette.
 *   3. Converts pixel coordinates (`y` down) into `SpatialGeoPack` world
 *      coordinates (`y` up).
 *   4. Emits ONLY observable 2D planar relations with explicit pixel margins:
 *        - `covers_xy(outer, inner)` (inward margin >= `containMarginPx`)
 *        - `touch_x(A, B)` (exact flush horizontal contact, `gapX === 0` with
 *          positive vertical overlap)
 *        - Direct (transitive-reduced) `left_of(A, B)` and `above(A, B)` between
 *          top-level (uncovered) objects when `gap >= minSeparationPx`
 *   5. Withholds near-margin gaps (`0 < gap < minSeparationPx`) and near-edge
 *      coverage into `uncertainObservations` instead of guessing.
 *   6. NEVER emits derived `disjoint_xy` (left to ECN) and NEVER emits 3D
 *      predicates (`in_front`, `inside_3d`, `occludes`) from a single 2D view.
 */

import * as fs from 'fs';
import * as zlib from 'zlib';
import { Term } from '../core/term';
import { parseSpatialGeo } from '../domains/spatialGeoPack';
import { PLANAR_COLOR_PALETTE, PNG_SIGNATURE, crc32 } from './planarSceneRenderer';

export class UnsupportedTransparencyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedTransparencyError';
  }
}

export interface DecodedPngImage {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
  readonly hasTrnsChunk: boolean;
}

export interface DetectedPlanarBox {
  readonly id: string;
  readonly colorHex: string;
  readonly pixelCount: number;
  /** Inclusive-exclusive image pixel bounds (`x` right, `y` down). */
  readonly pixelBounds: {
    readonly xMin: number;
    readonly xMax: number;
    readonly yMin: number;
    readonly yMax: number;
  };
  /** `SpatialGeoPack` world bounds (`x` right, `y` up). */
  readonly worldBounds: {
    readonly xMin: number;
    readonly xMax: number;
    readonly yMin: number;
    readonly yMax: number;
  };
}

export interface UncertainObservation {
  readonly kind: 'horizontal-margin' | 'vertical-margin' | 'coverage-margin';
  readonly objects: readonly [string, string];
  readonly withheldCandidate: string;
  readonly measuredPx: number;
  readonly requiredMarginPx: number;
  readonly reason: string;
}

export interface PlanarAdapterOptions {
  readonly colorTolerance?: number;
  readonly minPixels?: number;
  readonly minSeparationPx?: number;
  readonly containMarginPx?: number;
}

export interface PlanarPerceptionResult {
  readonly imageWidth: number;
  readonly imageHeight: number;
  readonly detectedObjects: readonly DetectedPlanarBox[];
  readonly certainObservations: readonly string[];
  readonly certainTerms: readonly Term[];
  readonly uncertainObservations: readonly UncertainObservation[];
  readonly singleViewNotes: readonly string[];
  readonly adapterConfig: {
    readonly colorTolerance: number;
    readonly minPixels: number;
    readonly minSeparationPx: number;
    readonly containMarginPx: number;
    readonly emittedPredicates: readonly string[];
    readonly withheld3DPredicates: readonly string[];
    readonly policyNote: string;
  };
}

// ── Pure-TS PNG Decoder (8-bit RGB / RGBA, filter types 0..4) ────────────────

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePngRgba(pngBuffer: Buffer): DecodedPngImage {
  if (pngBuffer.length < 8 || !pngBuffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Invalid PNG signature');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let sawIhdr = false;
  let sawIend = false;
  let hasTrnsChunk = false;
  const idatChunks: Buffer[] = [];

  while (offset + 12 <= pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset);
    const typeStart = offset + 4;
    const dataStart = offset + 8;
    const crcStart = dataStart + length;
    if (crcStart + 4 > pngBuffer.length) {
      throw new Error('Truncated PNG chunk');
    }
    const type = pngBuffer.toString('ascii', typeStart, dataStart);
    const data = pngBuffer.subarray(dataStart, crcStart);
    const expectedCrc = pngBuffer.readUInt32BE(crcStart);
    const actualCrc = crc32(pngBuffer.subarray(typeStart, crcStart));
    if (actualCrc !== expectedCrc) {
      throw new Error(`PNG CRC mismatch in chunk ${type}`);
    }

    if (type === 'IHDR') {
      if (length !== 13) throw new Error('Invalid IHDR length');
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      const compression = data[10];
      const filter = data[11];
      const interlace = data[12];
      if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
        throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`);
      }
      if (compression !== 0 || filter !== 0 || interlace !== 0) {
        throw new Error('Unsupported PNG compression/filter/interlace mode');
      }
      sawIhdr = true;
    } else if (type === 'tRNS') {
      hasTrnsChunk = true;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      sawIend = true;
      break;
    }

    offset = crcStart + 4;
  }

  if (!sawIhdr || !sawIend || width <= 0 || height <= 0) {
    throw new Error('Incomplete PNG stream');
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  if (raw.length !== (stride + 1) * height) {
    throw new Error(`Unexpected inflated PNG byte length: ${raw.length}`);
  }

  const recon = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filterType = raw[y * (stride + 1)];
    const srcRow = y * (stride + 1) + 1;
    const dstRow = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[srcRow + x];
      const a = x >= bpp ? recon[dstRow + x - bpp] : 0;
      const b = y > 0 ? recon[dstRow - stride + x] : 0;
      const c = x >= bpp && y > 0 ? recon[dstRow - stride + x - bpp] : 0;
      let outByte: number;
      if (filterType === 0) outByte = val;
      else if (filterType === 1) outByte = (val + a) & 0xff;
      else if (filterType === 2) outByte = (val + b) & 0xff;
      else if (filterType === 3) outByte = (val + ((a + b) >>> 1)) & 0xff;
      else if (filterType === 4) outByte = (val + paethPredictor(a, b, c)) & 0xff;
      else throw new Error(`Unsupported PNG filter type: ${filterType}`);
      recon[dstRow + x] = outByte;
    }
  }

  if (bpp === 4) {
    return { width, height, rgba: recon, hasTrnsChunk };
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < recon.length; i += 3, j += 4) {
    rgba[j] = recon[i];
    rgba[j + 1] = recon[i + 1];
    rgba[j + 2] = recon[i + 2];
    rgba[j + 3] = 255;
  }
  return { width, height, rgba, hasTrnsChunk };
}

// ── Pixel-Only Object Detection & Observable 2D Relation Extraction ──────────

function transitiveReductionPairs(pairs: ReadonlyArray<readonly [string, string]>): Array<readonly [string, string]> {
  const adj = new Map<string, Set<string>>();
  for (const [u, v] of pairs) {
    let s = adj.get(u);
    if (!s) {
      s = new Set<string>();
      adj.set(u, s);
    }
    s.add(v);
  }

  const out: Array<readonly [string, string]> = [];
  for (const [u, v] of pairs) {
    let hasIntermediate = false;
    const neighbors = adj.get(u);
    if (neighbors) {
      for (const mid of neighbors) {
        if (mid === v) continue;
        if (adj.get(mid)?.has(v)) {
          hasIntermediate = true;
          break;
        }
      }
    }
    if (!hasIntermediate) {
      out.push([u, v]);
    }
  }
  return out;
}

/**
 * Verifies that every pixel in an RGBA buffer has `alpha === 255` before any
 * downsampling, cropping, or observation extraction can hide partial alpha.
 */
export function assertOpaqueRgba(rgba: Uint8Array): void {
  let nonOpaquePixels = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] !== 255) nonOpaquePixels++;
  }
  if (nonOpaquePixels > 0) {
    throw new UnsupportedTransparencyError(
      `PNG contains ${nonOpaquePixels} non-opaque pixel(s) (alpha < 255); planar perception adapter requires fully opaque images.`,
    );
  }
}

/**
 * Decodes an 8-bit RGB/RGBA PNG and enforces the opaque-only contract
 * (rejecting both `tRNS` transparency chunks and any `alpha < 255` pixel).
 */
export function decodeAndValidateOpaquePng(pngBuffer: Buffer): DecodedPngImage {
  const decoded = decodePngRgba(pngBuffer);
  if (decoded.hasTrnsChunk) {
    throw new UnsupportedTransparencyError(
      'PNG contains an unsupported tRNS transparency chunk; planar perception adapter requires fully opaque images.',
    );
  }
  assertOpaqueRgba(decoded.rgba);
  return decoded;
}

export function extractPlanarObservationsFromPngBuffer(
  pngBuffer: Buffer,
  options: PlanarAdapterOptions = {},
): PlanarPerceptionResult {
  const colorTolerance = options.colorTolerance ?? 12;
  const minPixels = options.minPixels ?? 25;
  const minSeparationPx = options.minSeparationPx ?? 3;
  const containMarginPx = options.containMarginPx ?? 2;

  const { width, height, rgba } = decodeAndValidateOpaquePng(pngBuffer);
  const paletteEntries = Object.entries(PLANAR_COLOR_PALETTE);

  interface BoxAccum {
    id: string;
    colorHex: string;
    count: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }

  const accums = new Map<string, BoxAccum>();
  for (const [id, col] of paletteEntries) {
    accums.set(id, {
      id,
      colorHex: col.hex,
      count: 0,
      minX: width,
      maxX: -1,
      minY: height,
      maxY: -1,
    });
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      for (const [id, col] of paletteEntries) {
        if (
          Math.abs(r - col.r) <= colorTolerance &&
          Math.abs(g - col.g) <= colorTolerance &&
          Math.abs(b - col.b) <= colorTolerance
        ) {
          const acc = accums.get(id)!;
          acc.count++;
          if (x < acc.minX) acc.minX = x;
          if (x > acc.maxX) acc.maxX = x;
          if (y < acc.minY) acc.minY = y;
          if (y > acc.maxY) acc.maxY = y;
          break;
        }
      }
    }
  }

  const detectedObjects: DetectedPlanarBox[] = [];
  for (const acc of accums.values()) {
    if (acc.count < minPixels) continue;
    const xMin = acc.minX;
    const xMax = acc.maxX + 1;
    const yMinPx = acc.minY;
    const yMaxPx = acc.maxY + 1;
    // Flip vertical axis from pixel y-down to SpatialGeoPack world y-up
    const worldYMin = height - yMaxPx;
    const worldYMax = height - yMinPx;
    detectedObjects.push({
      id: acc.id,
      colorHex: acc.colorHex,
      pixelCount: acc.count,
      pixelBounds: { xMin, xMax, yMin: yMinPx, yMax: yMaxPx },
      worldBounds: { xMin, xMax, yMin: worldYMin, yMax: worldYMax },
    });
  }

  // Deterministic ordering by left-to-right, then top-to-bottom, then id
  detectedObjects.sort((a, b) =>
    a.worldBounds.xMin - b.worldBounds.xMin ||
    b.worldBounds.yMax - a.worldBounds.yMax ||
    a.id.localeCompare(b.id),
  );

  const uncertainObservations: UncertainObservation[] = [];
  const singleViewNotes: string[] = [];

  // 1. Detect 2D silhouette coverage (`covers_xy(outer, inner)`)
  const rawCoverPairs: Array<readonly [string, string]> = [];
  const coveredInnerIds = new Set<string>();

  for (const outer of detectedObjects) {
    const ob = outer.worldBounds;
    const outerArea = (ob.xMax - ob.xMin) * (ob.yMax - ob.yMin);
    for (const inner of detectedObjects) {
      if (outer.id === inner.id) continue;
      const ib = inner.worldBounds;
      const innerArea = (ib.xMax - ib.xMin) * (ib.yMax - ib.yMin);
      if (outerArea <= innerArea) continue;

      const margin = Math.min(
        ib.xMin - ob.xMin,
        ob.xMax - ib.xMax,
        ib.yMin - ob.yMin,
        ob.yMax - ib.yMax,
      );
      if (margin >= containMarginPx) {
        rawCoverPairs.push([outer.id, inner.id]);
        coveredInnerIds.add(inner.id);
      } else if (margin >= -1) {
        const interW = Math.max(0, Math.min(ob.xMax, ib.xMax) - Math.max(ob.xMin, ib.xMin));
        const interH = Math.max(0, Math.min(ob.yMax, ib.yMax) - Math.max(ob.yMin, ib.yMin));
        if (interW * interH >= 0.8 * innerArea) {
          uncertainObservations.push({
            kind: 'coverage-margin',
            objects: [outer.id, inner.id],
            withheldCandidate: `covers_xy(${outer.id}, ${inner.id})`,
            measuredPx: margin,
            requiredMarginPx: containMarginPx,
            reason: `Coverage boundary margin ${margin}px is below containMarginPx=${containMarginPx}px`,
          });
        }
      }
    }
  }

  const directCoverPairs = transitiveReductionPairs(rawCoverPairs);
  for (const [outerId, innerId] of directCoverPairs) {
    singleViewNotes.push(
      `covers_xy(${outerId}, ${innerId}) is a 2D silhouette observation only; a single orthographic image cannot establish in_front, inside_3d, or occludes.`,
    );
  }

  // 2. Detect top-level horizontal (`left_of`, `touch_x`) and vertical (`above`) relations
  const topLevelObjects = detectedObjects.filter((o) => !coveredInnerIds.has(o.id));
  const rawLeftPairs: Array<readonly [string, string]> = [];
  const rawAbovePairs: Array<readonly [string, string]> = [];
  const touchXPairs: Array<readonly [string, string]> = [];

  for (let i = 0; i < topLevelObjects.length; i++) {
    for (let j = 0; j < topLevelObjects.length; j++) {
      if (i === j) continue;
      const a = topLevelObjects[i];
      const b = topLevelObjects[j];
      const ab = a.worldBounds;
      const bb = b.worldBounds;

      // Horizontal gap from A's right edge to B's left edge
      const gapX = bb.xMin - ab.xMax;
      const overlapY = Math.min(ab.yMax, bb.yMax) - Math.max(ab.yMin, bb.yMin);
      if (gapX === 0 && overlapY > 0) {
        touchXPairs.push([a.id, b.id]);
      } else if (gapX >= minSeparationPx) {
        rawLeftPairs.push([a.id, b.id]);
      } else if (gapX > 0 && gapX < minSeparationPx) {
        uncertainObservations.push({
          kind: 'horizontal-margin',
          objects: [a.id, b.id],
          withheldCandidate: `left_of(${a.id}, ${b.id})`,
          measuredPx: gapX,
          requiredMarginPx: minSeparationPx,
          reason: `Horizontal gap ${gapX}px is inside uncertainty margin (0 < gap < ${minSeparationPx}px); neither left_of nor touch_x emitted`,
        });
      }

      // Vertical gap from B's top edge to A's bottom edge (`A` strictly above `B`)
      const gapY = ab.yMin - bb.yMax;
      if (gapY >= minSeparationPx) {
        rawAbovePairs.push([a.id, b.id]);
      } else if (gapY > 0 && gapY < minSeparationPx) {
        uncertainObservations.push({
          kind: 'vertical-margin',
          objects: [a.id, b.id],
          withheldCandidate: `above(${a.id}, ${b.id})`,
          measuredPx: gapY,
          requiredMarginPx: minSeparationPx,
          reason: `Vertical gap ${gapY}px is inside uncertainty margin (0 < gap < ${minSeparationPx}px); above withheld`,
        });
      }
    }
  }

  const directLeftPairs = transitiveReductionPairs(rawLeftPairs);
  const directAbovePairs = transitiveReductionPairs(rawAbovePairs);

  const certainObservations: string[] = [
    ...directCoverPairs.map(([o, i]) => `covers_xy(${o}, ${i})`),
    ...touchXPairs.map(([a, b]) => `touch_x(${a}, ${b})`),
    ...directLeftPairs.map(([a, b]) => `left_of(${a}, ${b})`),
    ...directAbovePairs.map(([a, b]) => `above(${a}, ${b})`),
  ];

  const certainTerms = certainObservations.map(parseSpatialGeo);

  return {
    imageWidth: width,
    imageHeight: height,
    detectedObjects,
    certainObservations,
    certainTerms,
    uncertainObservations,
    singleViewNotes,
    adapterConfig: {
      colorTolerance,
      minPixels,
      minSeparationPx,
      containMarginPx,
      emittedPredicates: ['covers_xy', 'touch_x', 'left_of', 'above'],
      withheld3DPredicates: ['in_front', 'inside_3d', 'occludes'],
      policyNote:
        'Emits direct (transitive-reduced) 2D covers_xy, touch_x, and top-level left_of/above observations outside explicit pixel margins. Never emits derived disjoint_xy or unobservable 3D depth/occlusion predicates.',
    },
  };
}

export function extractPlanarObservationsFromPngFile(
  pngPath: string,
  options: PlanarAdapterOptions = {},
): PlanarPerceptionResult {
  const buf = fs.readFileSync(pngPath);
  return extractPlanarObservationsFromPngBuffer(buf, options);
}
