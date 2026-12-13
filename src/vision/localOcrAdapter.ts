/**
 * Fixed Local OCR Adapter (`tesseract`), Pure-TS Anti-Aliased Vector Text
 * Renderer, and Pixel-Grounded Nested-Container Scene Generator/Extractor.
 *
 * Explicit boundary disclosure:
 *   - Text recognition runs locally via `tesseract` using
 *     fixed parameters (`stdin stdout --psm 6 tsv`) across all policy arms.
 *   - No task answers, brand-specific word lists, or expected strings are
 *     passed to the OCR backend.
 *   - Opaque PNG validation (`decodeAndValidateOpaquePng`) is enforced before
 *     any OCR call, downsampling, cropping, blur, or box detection.
 *   - A sharp crop where OCR returns empty or below-threshold output remains
 *     `UNREADABLE` (`symbolicToken: null`); stored ground-truth strings are
 *     kept strictly evaluator-side and never consulted by the adapter.
 *   - Target region bounding boxes and cross-frame correspondence/continuity
 *     declarations are supplied scaffolding and disclosed explicitly.
 */

import { execFileSync } from 'child_process';
import { encodePngRgba } from './planarSceneRenderer';
import {
  assertOpaqueRgba,
  decodeAndValidateOpaquePng,
} from './planarPerceptionAdapter';

export interface NormalizedBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface PixelRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface OcrWordToken {
  readonly text: string;
  readonly confidence: number;
  readonly boxPx: PixelRect;
  readonly imageBoxPx: PixelRect;
}

export interface OcrBackendInfo {
  readonly name: string;
  readonly version: string;
  readonly binaryPath: string;
  readonly settings: readonly string[];
  readonly minTokenConfidence: number;
}

export type OcrReadStatus = 'READABLE' | 'UNREADABLE' | 'OCR-ERROR';

export interface OcrReadResult {
  readonly backend: OcrBackendInfo;
  readonly frameId: string;
  readonly sourceKind: 'overview' | 'native_crop' | 'refocus_crop' | 'full_frame';
  readonly imageSize: { readonly width: number; readonly height: number };
  readonly cropRectPx: PixelRect | null;
  readonly status: OcrReadStatus;
  readonly rawTokens: readonly OcrWordToken[];
  readonly acceptedTokens: readonly OcrWordToken[];
  readonly combinedRawText: string;
  readonly normalizedText: string;
  readonly symbolicToken: string | null;
  readonly meanConfidence: number;
  readonly elapsedMs: number;
  readonly error?: string;
}

export type RawTesseractRunner = (
  pngBuffer: Buffer,
  args: readonly string[],
) => string;

export interface LocalOcrOptions {
  readonly binaryPath?: string;
  readonly psm?: number;
  readonly minTokenConfidence?: number;
  readonly timeoutMs?: number;
  /** Test-only hook for deterministic error/timeout simulation (never answer injection). */
  readonly runnerOverride?: RawTesseractRunner;
}

export const DEFAULT_TESSERACT_BINARY = process.env.ECN_TESSERACT || 'tesseract';
export const DEFAULT_OCR_PSM = 6;
export const DEFAULT_MIN_OCR_CONFIDENCE = 80;
export const DEFAULT_OVERVIEW_SHARP_THRESHOLD = 1500.0;

let cachedTesseractVersion: string | null = null;

export function detectTesseractVersion(binaryPath = DEFAULT_TESSERACT_BINARY): string {
  if (cachedTesseractVersion && binaryPath === DEFAULT_TESSERACT_BINARY) {
    return cachedTesseractVersion;
  }
  try {
    const out = execFileSync(binaryPath, ['--version'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 5000,
    }).toString('utf8');
    const firstLine = out.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim() ?? 'unknown';
    if (binaryPath === DEFAULT_TESSERACT_BINARY) {
      cachedTesseractVersion = firstLine;
    }
    return firstLine;
  } catch {
    return 'unavailable';
  }
}

/**
 * Normalizes raw OCR text into a lowercase ASCII identifier token (e.g.
 * `"CARD K4"` -> `"text_card_k4"`). Returns `null` if fewer than 2
 * alphanumeric characters survive normalization.
 */
export function normalizeOcrTextToSymbol(rawText: string): {
  readonly normalizedText: string;
  readonly symbolicToken: string | null;
} {
  const cleaned = rawText
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  const alnumCount = cleaned.replace(/[^A-Z0-9]/g, '').length;
  if (alnumCount < 2) {
    return { normalizedText: cleaned, symbolicToken: null };
  }
  const slug = cleaned.toLowerCase().replace(/\s+/g, '_');
  return {
    normalizedText: cleaned,
    symbolicToken: `text_${slug}`,
  };
}

/**
 * Runs fixed local OCR (`tesseract stdin stdout --psm <psm> tsv`) on an opaque
 * PNG buffer. Enforces `decodeAndValidateOpaquePng` BEFORE invoking OCR so
 * transparent PNGs are rejected immediately with zero OCR calls.
 */
export function runLocalOcrOnOpaquePng(
  pngBuffer: Buffer,
  frameId: string,
  sourceKind: OcrReadResult['sourceKind'],
  cropRectPx: PixelRect | null = null,
  options: LocalOcrOptions = {},
): OcrReadResult {
  // Enforce opaque-only PNG contract BEFORE invoking OCR
  const decoded = decodeAndValidateOpaquePng(pngBuffer);

  const binaryPath = options.binaryPath ?? DEFAULT_TESSERACT_BINARY;
  const psm = options.psm ?? DEFAULT_OCR_PSM;
  const minTokenConfidence = options.minTokenConfidence ?? DEFAULT_MIN_OCR_CONFIDENCE;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const settings = Object.freeze(['stdin', 'stdout', '--psm', String(psm), 'tsv']);
  const backend: OcrBackendInfo = {
    name: 'tesseract',
    version: options.runnerOverride ? 'tesseract-injected-runner' : detectTesseractVersion(binaryPath),
    binaryPath,
    settings,
    minTokenConfidence,
  };

  const t0 = Date.now();
  let tsvOutput: string;
  try {
    if (options.runnerOverride) {
      tsvOutput = options.runnerOverride(pngBuffer, settings);
    } else {
      tsvOutput = execFileSync(binaryPath, [...settings], {
        input: pngBuffer,
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: timeoutMs,
      }).toString('utf8');
    }
  } catch (err) {
    const elapsedMs = Date.now() - t0;
    const msg = err instanceof Error ? err.message : String(err);
    return {
      backend,
      frameId,
      sourceKind,
      imageSize: { width: decoded.width, height: decoded.height },
      cropRectPx,
      status: 'OCR-ERROR',
      rawTokens: [],
      acceptedTokens: [],
      combinedRawText: '',
      normalizedText: '',
      symbolicToken: null,
      meanConfidence: 0,
      elapsedMs,
      error: msg,
    };
  }

  const elapsedMs = Date.now() - t0;
  const lines = tsvOutput.split(/\r?\n/).slice(1);
  const offsetX = cropRectPx ? cropRectPx.left : 0;
  const offsetY = cropRectPx ? cropRectPx.top : 0;

  const rawTokens: OcrWordToken[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const cols = line.split('\t');
    if (cols.length < 12) continue;
    const text = cols.slice(11).join('\t').trim();
    if (!text) continue;
    const conf = Number(cols[10]);
    const left = Number(cols[6]);
    const top = Number(cols[7]);
    const width = Number(cols[8]);
    const height = Number(cols[9]);
    if (!Number.isFinite(conf)) continue;
    rawTokens.push({
      text,
      confidence: Number(conf.toFixed(1)),
      boxPx: { left, top, width, height },
      imageBoxPx: { left: left + offsetX, top: top + offsetY, width, height },
    });
  }

  const acceptedTokens = rawTokens.filter(
    (tok) => tok.confidence >= minTokenConfidence && /[A-Za-z0-9]/.test(tok.text),
  );
  const combinedRawText = rawTokens.map((t) => t.text).join(' ').trim();
  const acceptedText = acceptedTokens.map((t) => t.text).join(' ').trim();
  const { normalizedText, symbolicToken } = normalizeOcrTextToSymbol(acceptedText);
  const meanConfidence =
    acceptedTokens.length > 0
      ? Number(
          (
            acceptedTokens.reduce((acc, t) => acc + t.confidence, 0) / acceptedTokens.length
          ).toFixed(1),
        )
      : 0;

  return {
    backend,
    frameId,
    sourceKind,
    imageSize: { width: decoded.width, height: decoded.height },
    cropRectPx,
    status: symbolicToken !== null ? 'READABLE' : 'UNREADABLE',
    rawTokens,
    acceptedTokens,
    combinedRawText,
    normalizedText,
    symbolicToken,
    meanConfidence,
    elapsedMs,
  };
}

// ── Opaque PNG Geometric & Sharpness Utilities ───────────────────────────────

/**
 * Box-average downsamples an opaque PNG by an integer factor (`factor >= 1`).
 * Enforces `decodeAndValidateOpaquePng` up front.
 */
export function downsampleOpaquePng(pngBuffer: Buffer, factor: number): Buffer {
  if (!Number.isInteger(factor) || factor < 1) {
    throw new Error(`downsampleOpaquePng requires integer factor >= 1, got ${factor}`);
  }
  const decoded = decodeAndValidateOpaquePng(pngBuffer);
  if (factor === 1) return pngBuffer;

  const outW = Math.max(1, Math.floor(decoded.width / factor));
  const outH = Math.max(1, Math.floor(decoded.height / factor));
  const outRgba = new Uint8Array(outW * outH * 4);

  for (let oy = 0; oy < outH; oy++) {
    for (let ox = 0; ox < outW; ox++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let n = 0;
      for (let dy = 0; dy < factor; dy++) {
        const sy = oy * factor + dy;
        if (sy >= decoded.height) continue;
        for (let dx = 0; dx < factor; dx++) {
          const sx = ox * factor + dx;
          if (sx >= decoded.width) continue;
          const si = (sy * decoded.width + sx) * 4;
          sr += decoded.rgba[si];
          sg += decoded.rgba[si + 1];
          sb += decoded.rgba[si + 2];
          n++;
        }
      }
      const di = (oy * outW + ox) * 4;
      outRgba[di] = Math.round(sr / n);
      outRgba[di + 1] = Math.round(sg / n);
      outRgba[di + 2] = Math.round(sb / n);
      outRgba[di + 3] = 255;
    }
  }
  return encodePngRgba(outW, outH, outRgba);
}

/**
 * Crops a normalized box `[x0, y0, x1, y1]` directly from an opaque PNG at
 * native pixel resolution (no enlargement or invented detail).
 * Enforces `decodeAndValidateOpaquePng` up front.
 */
export function cropNormalizedBoxFromOpaquePng(
  pngBuffer: Buffer,
  box: NormalizedBox,
): { readonly pngBuffer: Buffer; readonly cropRectPx: PixelRect } {
  const decoded = decodeAndValidateOpaquePng(pngBuffer);
  const left = Math.max(0, Math.min(decoded.width - 1, Math.floor(box.x0 * decoded.width)));
  const top = Math.max(0, Math.min(decoded.height - 1, Math.floor(box.y0 * decoded.height)));
  const right = Math.max(left + 1, Math.min(decoded.width, Math.ceil(box.x1 * decoded.width)));
  const bottom = Math.max(top + 1, Math.min(decoded.height, Math.ceil(box.y1 * decoded.height)));
  const width = right - left;
  const height = bottom - top;

  const outRgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const si = ((top + y) * decoded.width + (left + x)) * 4;
      const di = (y * width + x) * 4;
      outRgba[di] = decoded.rgba[si];
      outRgba[di + 1] = decoded.rgba[si + 1];
      outRgba[di + 2] = decoded.rgba[si + 2];
      outRgba[di + 3] = 255;
    }
  }
  return {
    pngBuffer: encodePngRgba(width, height, outRgba),
    cropRectPx: { left, top, width, height },
  };
}

/**
 * Computes mean squared 4-neighbor Laplacian luminance energy strictly inside a
 * normalized box on an opaque PNG. Enforces `decodeAndValidateOpaquePng` up front.
 */
export function measureBoxLaplacianEnergy(
  pngBuffer: Buffer,
  box: NormalizedBox,
): {
  readonly laplacianEnergy: number;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
} {
  const decoded = decodeAndValidateOpaquePng(pngBuffer);
  const { width, height, rgba } = decoded;
  const x0 = Math.max(1, Math.min(width - 2, Math.floor(box.x0 * width)));
  const x1 = Math.max(x0, Math.min(width - 2, Math.floor(box.x1 * width)));
  const y0 = Math.max(1, Math.min(height - 2, Math.floor(box.y0 * height)));
  const y1 = Math.max(y0, Math.min(height - 2, Math.floor(box.y1 * height)));

  const lum = (x: number, y: number): number => {
    const i = (y * width + x) * 4;
    return 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  };

  let sumSq = 0;
  let count = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const lap =
        4 * lum(x, y) -
        lum(x - 1, y) -
        lum(x + 1, y) -
        lum(x, y - 1) -
        lum(x, y + 1);
      sumSq += lap * lap;
      count++;
    }
  }

  return {
    laplacianEnergy: count > 0 ? Number((sumSq / count).toFixed(2)) : 0,
    pixelWidth: x1 - x0 + 1,
    pixelHeight: y1 - y0 + 1,
  };
}

// ── Pure-TS Anti-Aliased Vector Font & Scene Renderer ────────────────────────

type Segment = readonly [number, number, number, number];

// Clean uppercase sans-serif stroke glyphs in [0..10] x [0..14] coordinates.
const VECTOR_FONT: Readonly<Record<string, readonly Segment[]>> = Object.freeze({
  A: [[0, 14, 5, 0], [5, 0, 10, 14], [2, 9, 8, 9]],
  B: [
    [1, 0, 1, 14], [1, 0, 7, 0], [7, 0, 9, 2], [9, 2, 9, 5], [9, 5, 7, 7],
    [1, 7, 7, 7], [7, 7, 9, 9], [9, 9, 9, 12], [9, 12, 7, 14], [7, 14, 1, 14],
  ],
  C: [[9, 2, 7, 0], [7, 0, 3, 0], [3, 0, 1, 2], [1, 2, 1, 12], [1, 12, 3, 14], [3, 14, 7, 14], [7, 14, 9, 12]],
  D: [[1, 0, 1, 14], [1, 0, 6, 0], [6, 0, 9, 3], [9, 3, 9, 11], [9, 11, 6, 14], [6, 14, 1, 14]],
  E: [[1, 0, 1, 14], [1, 0, 9, 0], [1, 7, 7, 7], [1, 14, 9, 14]],
  F: [[1, 0, 1, 14], [1, 0, 9, 0], [1, 7, 7, 7]],
  G: [
    [9, 2, 7, 0], [7, 0, 3, 0], [3, 0, 1, 2], [1, 2, 1, 12],
    [1, 12, 3, 14], [3, 14, 7, 14], [7, 14, 9, 12], [9, 12, 9, 8], [9, 8, 5, 8],
  ],
  H: [[1, 0, 1, 14], [9, 0, 9, 14], [1, 7, 9, 7]],
  I: [[2, 0, 8, 0], [5, 0, 5, 14], [2, 14, 8, 14]],
  J: [[8, 0, 8, 11], [8, 11, 6, 14], [6, 14, 3, 14], [3, 14, 1, 11]],
  K: [[1, 0, 1, 14], [9, 0, 1, 7], [3, 5.5, 9, 14]],
  L: [[1, 0, 1, 14], [1, 14, 9, 14]],
  M: [[1, 14, 1, 0], [1, 0, 5, 8], [5, 8, 9, 0], [9, 0, 9, 14]],
  N: [[1, 14, 1, 0], [1, 0, 9, 14], [9, 14, 9, 0]],
  O: [
    [3, 0, 7, 0], [7, 0, 9, 2], [9, 2, 9, 12], [9, 12, 7, 14],
    [7, 14, 3, 14], [3, 14, 1, 12], [1, 12, 1, 2], [1, 2, 3, 0],
  ],
  P: [[1, 0, 1, 14], [1, 0, 7, 0], [7, 0, 9, 2], [9, 2, 9, 5], [9, 5, 7, 7], [7, 7, 1, 7]],
  R: [[1, 0, 1, 14], [1, 0, 7, 0], [7, 0, 9, 2], [9, 2, 9, 5], [9, 5, 7, 7], [7, 7, 1, 7], [5, 7, 9, 14]],
  S: [
    [9, 2, 7, 0], [7, 0, 3, 0], [3, 0, 1, 2], [1, 2, 1, 5], [1, 5, 3, 7],
    [3, 7, 7, 7], [7, 7, 9, 9], [9, 9, 9, 12], [9, 12, 7, 14], [7, 14, 3, 14], [3, 14, 1, 12],
  ],
  T: [[0, 0, 10, 0], [5, 0, 5, 14]],
  U: [[1, 0, 1, 12], [1, 12, 3, 14], [3, 14, 7, 14], [7, 14, 9, 12], [9, 12, 9, 0]],
  V: [[1, 0, 5, 14], [5, 14, 9, 0]],
  W: [[0, 0, 2.5, 14], [2.5, 14, 5, 5], [5, 5, 7.5, 14], [7.5, 14, 10, 0]],
  X: [[1, 0, 9, 14], [9, 0, 1, 14]],
  Y: [[1, 0, 5, 7], [9, 0, 5, 7], [5, 7, 5, 14]],
  Z: [[1, 0, 9, 0], [9, 0, 1, 14], [1, 14, 9, 14]],
  '0': [
    [3, 0, 7, 0], [7, 0, 9, 2], [9, 2, 9, 12], [9, 12, 7, 14],
    [7, 14, 3, 14], [3, 14, 1, 12], [1, 12, 1, 2], [1, 2, 3, 0],
  ],
  '1': [[3, 3, 5, 0], [5, 0, 5, 14], [2, 14, 8, 14]],
  '2': [[1, 3, 3, 0], [3, 0, 7, 0], [7, 0, 9, 3], [9, 3, 9, 5], [9, 5, 1, 14], [1, 14, 9, 14]],
  '3': [
    [1, 2, 3, 0], [3, 0, 7, 0], [7, 0, 9, 2], [9, 2, 9, 5], [9, 5, 7, 7],
    [4, 7, 7, 7], [7, 7, 9, 9], [9, 9, 9, 12], [9, 12, 7, 14], [7, 14, 3, 14], [3, 14, 1, 12],
  ],
  '4': [[7, 14, 7, 0], [7, 0, 1, 9], [1, 9, 9, 9]],
  '5': [
    [9, 0, 1, 0], [1, 0, 1, 6], [1, 6, 7, 6], [7, 6, 9, 8],
    [9, 8, 9, 12], [9, 12, 7, 14], [7, 14, 3, 14], [3, 14, 1, 12],
  ],
  '6': [
    [8, 1, 6, 0], [6, 0, 3, 0], [3, 0, 1, 3], [1, 3, 1, 12], [1, 12, 3, 14],
    [3, 14, 7, 14], [7, 14, 9, 12], [9, 12, 9, 8], [9, 8, 7, 6], [7, 6, 1, 6],
  ],
  '7': [[1, 0, 9, 0], [9, 0, 4, 14]],
  '8': [
    [3, 0, 7, 0], [7, 0, 9, 2], [9, 2, 9, 5], [9, 5, 7, 7], [7, 7, 3, 7],
    [3, 7, 1, 5], [1, 5, 1, 2], [1, 2, 3, 0], [3, 7, 1, 9], [1, 9, 1, 12],
    [1, 12, 3, 14], [3, 14, 7, 14], [7, 14, 9, 12], [9, 12, 9, 9], [9, 9, 7, 7],
  ],
  '9': [
    [9, 7, 3, 7], [3, 7, 1, 5], [1, 5, 1, 2], [1, 2, 3, 0],
    [3, 0, 7, 0], [7, 0, 9, 2], [9, 2, 9, 12], [9, 12, 7, 14], [7, 14, 2, 14],
  ],
  '-': [[2, 7, 8, 7]],
  ' ': [],
});

function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function drawAntiAliasedTextInRgba(
  rgba: Uint8Array,
  width: number,
  height: number,
  text: string,
  centerX: number,
  centerY: number,
  scale: number,
  strokeRadius: number,
  inkRgb: readonly [number, number, number] = [14, 18, 26],
): void {
  const upper = text.toUpperCase();
  const charAdvance = 13 * scale;
  const glyphHeight = 14 * scale;
  const totalW = upper.length * charAdvance - 3 * scale;
  const startX = centerX - totalW / 2;
  const startY = centerY - glyphHeight / 2;

  for (let ci = 0; ci < upper.length; ci++) {
    const segs = VECTOR_FONT[upper[ci]] ?? [];
    if (segs.length === 0) continue;
    const ox = startX + ci * charAdvance;
    const minY = Math.max(0, Math.floor(startY - strokeRadius - 2));
    const maxY = Math.min(height - 1, Math.ceil(startY + glyphHeight + strokeRadius + 2));
    const minX = Math.max(0, Math.floor(ox - strokeRadius - 2));
    const maxX = Math.min(width - 1, Math.ceil(ox + 10 * scale + strokeRadius + 2));

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        let minD = 999;
        for (const [x1, y1, x2, y2] of segs) {
          const d = distToSegment(
            px,
            py,
            ox + x1 * scale,
            startY + y1 * scale,
            ox + x2 * scale,
            startY + y2 * scale,
          );
          if (d < minD) minD = d;
        }
        const alpha = Math.max(0, Math.min(1, strokeRadius + 0.6 - minD));
        if (alpha > 0) {
          const idx = (py * width + px) * 4;
          rgba[idx] = Math.round(rgba[idx] * (1 - alpha) + inkRgb[0] * alpha);
          rgba[idx + 1] = Math.round(rgba[idx + 1] * (1 - alpha) + inkRgb[1] * alpha);
          rgba[idx + 2] = Math.round(rgba[idx + 2] * (1 - alpha) + inkRgb[2] * alpha);
          rgba[idx + 3] = 255;
        }
      }
    }
  }
}

export function fillOpaqueRect(
  rgba: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgb: readonly [number, number, number],
): void {
  const cx0 = Math.max(0, Math.floor(x0));
  const cy0 = Math.max(0, Math.floor(y0));
  const cx1 = Math.min(width - 1, Math.floor(x1));
  const cy1 = Math.min(height - 1, Math.floor(y1));
  for (let y = cy0; y <= cy1; y++) {
    for (let x = cx0; x <= cx1; x++) {
      const i = (y * width + x) * 4;
      rgba[i] = rgb[0];
      rgba[i + 1] = rgb[1];
      rgba[i + 2] = rgb[2];
      rgba[i + 3] = 255;
    }
  }
}

export function boxBlurRgbaRectInPlace(
  rgba: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius: number,
  passes = 3,
): void {
  assertOpaqueRgba(rgba);
  const cx0 = Math.max(0, Math.floor(x0));
  const cy0 = Math.max(0, Math.floor(y0));
  const cx1 = Math.min(width - 1, Math.floor(x1));
  const cy1 = Math.min(height - 1, Math.floor(y1));

  let src = new Uint8Array(rgba);
  let dst = new Uint8Array(rgba);

  for (let p = 0; p < passes; p++) {
    for (let y = cy0; y <= cy1; y++) {
      for (let x = cx0; x <= cx1; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let n = 0;
        for (let dx = -radius; dx <= radius; dx++) {
          const sx = Math.max(cx0, Math.min(cx1, x + dx));
          const idx = (y * width + sx) * 4;
          sr += src[idx];
          sg += src[idx + 1];
          sb += src[idx + 2];
          n++;
        }
        const di = (y * width + x) * 4;
        dst[di] = Math.round(sr / n);
        dst[di + 1] = Math.round(sg / n);
        dst[di + 2] = Math.round(sb / n);
        dst[di + 3] = 255;
      }
    }
    src = new Uint8Array(dst);
    for (let y = cy0; y <= cy1; y++) {
      for (let x = cx0; x <= cx1; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let n = 0;
        for (let dy = -radius; dy <= radius; dy++) {
          const sy = Math.max(cy0, Math.min(cy1, y + dy));
          const idx = (sy * width + x) * 4;
          sr += src[idx];
          sg += src[idx + 1];
          sb += src[idx + 2];
          n++;
        }
        const di = (y * width + x) * 4;
        dst[di] = Math.round(sr / n);
        dst[di + 1] = Math.round(sg / n);
        dst[di + 2] = Math.round(sb / n);
        dst[di + 3] = 255;
      }
    }
    src = new Uint8Array(dst);
  }
  rgba.set(src);
}

// ── Synthetic Text-Panel & Nested-Container Scene Generator + Pixel Detector ─

export interface NamedColorSpec {
  readonly id: string;
  readonly rgb: readonly [number, number, number];
}

export interface NestedTrayStackSpec {
  readonly tray: NamedColorSpec;
  readonly box: NamedColorSpec;
  readonly sleeve: NamedColorSpec;
  readonly cardId: string;
  /** Evaluator-side ground-truth text printed on the card (or `''` for blank/unreadable). */
  readonly printedText: string;
  /** X/Y center fraction of this stack inside the scene. */
  readonly offsetX: number;
  readonly offsetY: number;
  /** Optional dark occluder bar obscuring the text on the card. */
  readonly occluded?: boolean;
}

export type FocusBlurMode =
  | 'frame1_sharp_frame2_blurred'
  | 'frame1_blurred_frame2_sharp'
  | 'both_blurred'
  | 'both_sharp';

export interface RenderedNestedTextScene {
  readonly width: number;
  readonly height: number;
  readonly overviewFactor: number;
  readonly frame1NativePng: Buffer;
  readonly frame2NativePng: Buffer;
  readonly frame1OverviewPng: Buffer;
  readonly targetCardBox: NormalizedBox;
  readonly allColorEntries: readonly NamedColorSpec[];
  readonly cardRegionId: string;
  readonly candidateTrayIds: readonly string[];
}

const CARD_WHITE_RGB: readonly [number, number, number] = [252, 252, 250];
const CARD_ALT_CREAM_RGB: readonly [number, number, number] = [248, 240, 196];
const BG_SLATE_RGB: readonly [number, number, number] = [226, 232, 240];

/**
 * Renders a deterministic 768x512 opaque PNG pair containing two nested
 * container stacks (`tray > box > sleeve > card`), with genuine vector-stroke
 * text printed onto each card and genuine multi-pass box blur applied to
 * defocused regions.
 *
 * Notice:
 *   - At 1x native (768x512), card glyphs (~18-22px tall) are cleanly readable
 *     by local Tesseract OCR when in focus.
 *   - At 6x box-averaged overview (128x85), card glyphs (~3px tall) smear
 *     below OCR readability, while crisp-in-focus regions retain higher
 *     overview Laplacian edge energy than heavily defocused regions.
 */
export function renderNestedTextScenePair(params: {
  readonly stacks: readonly NestedTrayStackSpec[];
  readonly targetStackIndex: number;
  readonly focusMode: FocusBlurMode;
  readonly overviewFactor?: number;
  readonly textScale?: number;
}): RenderedNestedTextScene {
  const width = 768;
  const height = 512;
  const overviewFactor = params.overviewFactor ?? 6;
  const textScale = params.textScale ?? 1.55;

  const paintBase = (): {
    rgba: Uint8Array;
    cardRects: PixelRect[];
    allColorEntries: NamedColorSpec[];
  } => {
    const rgba = new Uint8Array(width * height * 4);
    fillOpaqueRect(rgba, width, height, 0, 0, width - 1, height - 1, BG_SLATE_RGB);

    const cardRects: PixelRect[] = [];
    const allColorEntries: NamedColorSpec[] = [];

    params.stacks.forEach((st, idx) => {
      const cx = Math.round(st.offsetX * width);
      const cy = Math.round(st.offsetY * height);

      // Outer tray: 310 x 360
      fillOpaqueRect(rgba, width, height, cx - 155, cy - 180, cx + 155, cy + 180, st.tray.rgb);
      // Mid box: 256 x 284
      fillOpaqueRect(rgba, width, height, cx - 128, cy - 142, cx + 128, cy + 142, st.box.rgb);
      // Inner sleeve: 212 x 212
      fillOpaqueRect(rgba, width, height, cx - 106, cy - 106, cx + 106, cy + 106, st.sleeve.rgb);
      // Card: 176 x 112 (pure white/cream card; overview sharpness comes strictly from actual text/ink strokes)
      const cardRgb = idx === 0 ? CARD_WHITE_RGB : CARD_ALT_CREAM_RGB;
      const cl = cx - 88;
      const ct = cy - 56;
      const cr = cx + 88;
      const cb = cy + 56;
      fillOpaqueRect(rgba, width, height, cl, ct, cr, cb, cardRgb);

      if (st.printedText.trim().length > 0) {
        drawAntiAliasedTextInRgba(
          rgba,
          width,
          height,
          st.printedText,
          cx,
          cy,
          textScale,
          1.4,
          [12, 16, 22],
        );
      }

      if (st.occluded) {
        // Solid opaque dark occluder strip across the printed text region
        fillOpaqueRect(rgba, width, height, cl + 10, cy - 20, cr - 10, cy + 20, [34, 38, 46]);
      }

      cardRects.push({ left: cl, top: ct, width: cr - cl + 1, height: cb - ct + 1 });
      allColorEntries.push(st.tray, st.box, st.sleeve, { id: st.cardId, rgb: cardRgb });
    });

    return { rgba, cardRects, allColorEntries };
  };

  const base1 = paintBase();
  const base2 = paintBase();
  const targetRect = base1.cardRects[params.targetStackIndex];

  const blurTargetIn = (rgba: Uint8Array): void => {
    boxBlurRgbaRectInPlace(
      rgba,
      width,
      height,
      targetRect.left + 8,
      targetRect.top + 10,
      targetRect.left + targetRect.width - 9,
      targetRect.top + targetRect.height - 11,
      14,
      4,
    );
  };

  if (params.focusMode === 'frame1_sharp_frame2_blurred') {
    blurTargetIn(base2.rgba);
  } else if (params.focusMode === 'frame1_blurred_frame2_sharp') {
    blurTargetIn(base1.rgba);
  } else if (params.focusMode === 'both_blurred') {
    blurTargetIn(base1.rgba);
    blurTargetIn(base2.rgba);
  }

  const frame1NativePng = encodePngRgba(width, height, base1.rgba);
  const frame2NativePng = encodePngRgba(width, height, base2.rgba);
  const frame1OverviewPng = downsampleOpaquePng(frame1NativePng, overviewFactor);

  // Target crop box covers the text window strictly inside the card frame
  const targetCardBox: NormalizedBox = {
    x0: Number(((targetRect.left + 8) / width).toFixed(4)),
    y0: Number(((targetRect.top + 10) / height).toFixed(4)),
    x1: Number(((targetRect.left + targetRect.width - 8) / width).toFixed(4)),
    y1: Number(((targetRect.top + targetRect.height - 10) / height).toFixed(4)),
  };

  return {
    width,
    height,
    overviewFactor,
    frame1NativePng,
    frame2NativePng,
    frame1OverviewPng,
    targetCardBox,
    allColorEntries: base1.allColorEntries,
    cardRegionId: params.stacks[params.targetStackIndex].cardId,
    candidateTrayIds: params.stacks.map((s) => s.tray.id),
  };
}

export interface DetectedColorBox {
  readonly id: string;
  readonly xMin: number;
  readonly yMin: number;
  readonly xMax: number;
  readonly yMax: number;
  readonly pixelCount: number;
}

/**
 * Fixed flat-color pixel detector for nested containers & cards.
 * Enforces opaque PNG validation up front, scans actual image pixels to find
 * each object's bounding box, and emits direct `covers_xy(Outer, Inner)`
 * containment relations strictly from observed bounding-box nesting (using a
 * strict containment hierarchy so only immediate parent-child pairs are emitted
 * directly, preventing shortcuts that would bypass multi-step reasoning).
 */
export function extractDirectContainmentFromOpaquePng(
  pngBuffer: Buffer,
  palette: readonly NamedColorSpec[],
  colorTolerance = 26,
): {
  readonly detectedBoxes: readonly DetectedColorBox[];
  readonly directCoversRelations: ReadonlyArray<{ readonly outer: string; readonly inner: string }>;
} {
  const decoded = decodeAndValidateOpaquePng(pngBuffer);
  const { width, height, rgba } = decoded;

  const accum = new Map<
    string,
    { xMin: number; yMin: number; xMax: number; yMax: number; count: number }
  >();

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];

      let bestId: string | null = null;
      let bestDist = colorTolerance + 1;
      for (const entry of palette) {
        const d =
          Math.abs(r - entry.rgb[0]) +
          Math.abs(g - entry.rgb[1]) +
          Math.abs(b - entry.rgb[2]);
        if (d < bestDist) {
          bestDist = d;
          bestId = entry.id;
        }
      }
      if (!bestId) continue;
      const prev = accum.get(bestId);
      if (!prev) {
        accum.set(bestId, { xMin: x, yMin: y, xMax: x, yMax: y, count: 1 });
      } else {
        if (x < prev.xMin) prev.xMin = x;
        if (y < prev.yMin) prev.yMin = y;
        if (x > prev.xMax) prev.xMax = x;
        if (y > prev.yMax) prev.yMax = y;
        prev.count++;
      }
    }
  }

  const detectedBoxes: DetectedColorBox[] = [];
  for (const entry of palette) {
    const a = accum.get(entry.id);
    if (a && a.count >= 12) {
      detectedBoxes.push({
        id: entry.id,
        xMin: a.xMin,
        yMin: a.yMin,
        xMax: a.xMax,
        yMax: a.yMax,
        pixelCount: a.count,
      });
    }
  }

  const strictlyCovers = (outer: DetectedColorBox, inner: DetectedColorBox): boolean =>
    outer.id !== inner.id &&
    outer.xMin <= inner.xMin - 1 &&
    outer.yMin <= inner.yMin - 1 &&
    outer.xMax >= inner.xMax + 1 &&
    outer.yMax >= inner.yMax + 1;

  const area = (b: DetectedColorBox): number => (b.xMax - b.xMin + 1) * (b.yMax - b.yMin + 1);

  // Emit ONLY immediate parent-child covers_xy(outer, inner) (transitive reduction
  // of observed nesting) so the adapter supplies local visual containment facts
  // and ECN must compose multi-level nesting relations.
  const directCoversRelations: Array<{ outer: string; inner: string }> = [];
  for (const inner of detectedBoxes) {
    const coveringParents = detectedBoxes.filter((cand) => strictlyCovers(cand, inner));
    if (coveringParents.length === 0) continue;
    coveringParents.sort((a, b) => area(a) - area(b));
    const immediateParent = coveringParents[0];
    directCoversRelations.push({ outer: immediateParent.id, inner: inner.id });
  }

  return { detectedBoxes, directCoversRelations };
}
