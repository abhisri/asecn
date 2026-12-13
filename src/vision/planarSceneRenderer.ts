/**
 * Pure-TypeScript 2D Planar Scene Renderer & PNG Encoder.
 *
 * Renders simple flat-colored axis-aligned rectangles into standard 8-bit RGBA
 * PNG files using Node's built-in `zlib` (zero external dependencies).
 *
 * Boundary discipline:
 *   - Scene definitions (`PlanarRectSpec`) and expected answers belong strictly
 *     to the renderer / evaluator side (`EvaluatorSceneSpec`).
 *   - Downstream perception receives ONLY the rendered PNG path or raw PNG
 *     bytes and never receives ground-truth rectangles or labels.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';

export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly hex: string;
}

/**
 * Fixed, explicitly disclosed object color palette for the planar vision
 * prototype. Every object color is separated by large Euclidean RGB distance
 * from the background, gridlines, and all other palette entries.
 */
export const PLANAR_COLOR_PALETTE: Readonly<Record<string, RgbColor>> = Object.freeze({
  box_red: Object.freeze({ r: 214, g: 56, b: 56, hex: '#D63838' }),
  box_blue: Object.freeze({ r: 46, g: 111, b: 207, hex: '#2E6FCF' }),
  box_green: Object.freeze({ r: 46, g: 158, b: 91, hex: '#2E9E5B' }),
  box_orange: Object.freeze({ r: 235, g: 140, b: 36, hex: '#EB8C24' }),
  box_purple: Object.freeze({ r: 132, g: 76, b: 196, hex: '#844CC4' }),
  box_teal: Object.freeze({ r: 28, g: 162, b: 170, hex: '#1CA2AA' }),
});

export const CANVAS_BG_RGB: RgbColor = Object.freeze({ r: 244, g: 246, b: 249, hex: '#F4F6F9' });
export const CANVAS_GRID_RGB: RgbColor = Object.freeze({ r: 229, g: 234, b: 241, hex: '#E5EAF1' });

/**
 * Axis-aligned rectangle in image pixel coordinates (`x` right, `y` down).
 * Occupied pixel columns are `[x, x + width - 1]` and rows `[y, y + height - 1]`.
 */
export interface PlanarRectSpec {
  readonly id: keyof typeof PLANAR_COLOR_PALETTE;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PlanarSceneImageSpec {
  readonly width: number;
  readonly height: number;
  /** Painted in array order; place nested inner boxes after their outer box. */
  readonly rects: readonly PlanarRectSpec[];
  readonly gridSpacingPx?: number;
}

// ── Pure-TS CRC32 & PNG Encoder ──────────────────────────────────────────────

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  if (typeBuf.length !== 4) {
    throw new Error(`Invalid PNG chunk type: ${type}`);
  }
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

export const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/**
 * Encodes an 8-bit RGBA pixel buffer (`length === width * height * 4`) into a
 * valid PNG file buffer (color type 6, filter type 0 per scanline).
 */
export function encodePngRgba(width: number, height: number, rgba: Uint8Array): Buffer {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error(`Invalid PNG dimensions: ${width}x${height}`);
  }
  if (rgba.length !== width * height * 4) {
    throw new Error(`RGBA buffer length ${rgba.length} does not match ${width}x${height}x4`);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression: deflate
  ihdr[11] = 0; // filter: adaptive
  ihdr[12] = 0; // interlace: none

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0 (None)
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }

  const compressed = zlib.deflateSync(raw, { level: 6 });

  return Buffer.concat([
    PNG_SIGNATURE,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Renders a `PlanarSceneImageSpec` into an RGBA buffer and PNG bytes.
 */
export function renderPlanarSceneToPng(spec: PlanarSceneImageSpec): {
  width: number;
  height: number;
  rgba: Uint8Array;
  png: Buffer;
} {
  const { width, height, rects, gridSpacingPx = 32 } = spec;
  const rgba = new Uint8Array(width * height * 4);

  // Fill background + subtle coordinate grid
  for (let y = 0; y < height; y++) {
    const isGridY = gridSpacingPx > 0 && y % gridSpacingPx === 0;
    for (let x = 0; x < width; x++) {
      const isGrid = isGridY || (gridSpacingPx > 0 && x % gridSpacingPx === 0);
      const col = isGrid ? CANVAS_GRID_RGB : CANVAS_BG_RGB;
      const idx = (y * width + x) * 4;
      rgba[idx] = col.r;
      rgba[idx + 1] = col.g;
      rgba[idx + 2] = col.b;
      rgba[idx + 3] = 255;
    }
  }

  // Paint solid rectangles in explicit order
  for (const rect of rects) {
    const col = PLANAR_COLOR_PALETTE[rect.id];
    if (!col) {
      throw new Error(`Unknown palette id: ${rect.id}`);
    }
    const x0 = Math.max(0, Math.floor(rect.x));
    const y0 = Math.max(0, Math.floor(rect.y));
    const x1 = Math.min(width, Math.floor(rect.x + rect.width));
    const y1 = Math.min(height, Math.floor(rect.y + rect.height));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = col.r;
        rgba[idx + 1] = col.g;
        rgba[idx + 2] = col.b;
        rgba[idx + 3] = 255;
      }
    }
  }

  return {
    width,
    height,
    rgba,
    png: encodePngRgba(width, height, rgba),
  };
}

export function writePlanarScenePng(spec: PlanarSceneImageSpec, outPath: string): {
  outPath: string;
  byteLength: number;
} {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const { png } = renderPlanarSceneToPng(spec);
  fs.writeFileSync(outPath, png);
  return { outPath, byteLength: png.length };
}
