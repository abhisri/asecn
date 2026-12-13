/**
 * Complementary-Focus Pixel Sharpness Analyzer, Synthetic Two-Plane Renderer,
 * Sharpness-Gated Observation Adapter, and Simple Sharpness-Based Reference.
 *
 * Explicit boundary disclosure:
 *   - Region pixel sharpness (Laplacian energy) is computed directly from raw
 *     opaque PNG pixels (enforcing `decodeAndValidateOpaquePng` up front).
 *   - Region bounding boxes, depth-plane tags (`near` / `far`), semantic labels
 *     readable when sharp, and cross-frame continuity/correspondence statuses
 *     are explicitly disclosed supplied perception-backend scaffolding — NEVER
 *     silently presented as learned pixel recognition.
 *   - A region whose measured pixel sharpness falls below `sharpThreshold` has
 *     its fine semantic detail withheld (`region_blurred`), even if the frame
 *     metadata contains a label.
 */

import * as fs from 'fs';
import { encodePngRgba } from './planarSceneRenderer';
import {
  assertOpaqueRgba,
  decodeAndValidateOpaquePng,
} from './planarPerceptionAdapter';

export type FocusPlane = 'near' | 'far';
export type FocusActionName = 'focus_near' | 'focus_far';

export const SUPPLIED_FOCUS_ACTIONS: readonly FocusActionName[] = Object.freeze([
  'focus_near',
  'focus_far',
]);

export interface NormalizedRegionBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface SuppliedRegionSpec {
  readonly regionId: string;
  readonly plane: FocusPlane;
  readonly box: NormalizedRegionBox;
  /** Semantic token readable by a fixed recognizer ONLY when this region is sharp. */
  readonly sharpDetailToken: string;
  /** Human-readable description of that detail when sharp. */
  readonly humanDetailWhenSharp: string;
  /** True when the target surface is physically occluded from this camera angle. */
  readonly physicallyOccluded?: boolean;
}

export interface PreCapturedFocusFrame {
  readonly frameId: string;
  readonly focusAction: FocusActionName;
  readonly pngBuffer: Buffer;
  readonly pngFilename?: string;
  readonly label: string;
}

export interface RegionSharpnessReading {
  readonly frameId: string;
  readonly regionId: string;
  readonly plane: FocusPlane;
  readonly box: NormalizedRegionBox;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly laplacianEnergy: number;
  readonly sharpThreshold: number;
  readonly status: 'sharp' | 'blurred';
}

export interface FrameObservationExtraction {
  readonly frameId: string;
  readonly focusAction: FocusActionName;
  readonly readings: readonly RegionSharpnessReading[];
  /** Sharpness-gated facts unlocked strictly on regions measuring >= sharpThreshold. */
  readonly sharpFacts: ReadonlyArray<{
    readonly frameId: string;
    readonly regionId: string;
    readonly detailToken: string;
    readonly humanDetail: string;
    readonly laplacianEnergy: number;
    readonly sourceDisclosure: 'supplied-scaffolding-gated-by-pixel-sharpness';
  }>;
  readonly blurredRegionIds: readonly string[];
  readonly occludedRegionIds: readonly string[];
}

export interface SharpnessReferenceResult {
  readonly targetRegionId: string;
  readonly framesInspected: number;
  readonly readingsByFrame: ReadonlyArray<{
    readonly frameId: string;
    readonly focusAction: FocusActionName;
    readonly laplacianEnergy: number;
    readonly status: 'sharp' | 'blurred';
  }>;
  readonly selectedFrameId: string | null;
  readonly selectedFocusAction: FocusActionName | null;
  readonly note: string;
}

export const DEFAULT_SHARP_THRESHOLD = 40.0;

// ── Real Pixel Laplacian Sharpness Measurement ───────────────────────────────

/**
 * Measures real pixel sharpness (mean squared discrete 4-neighbor Laplacian of
 * luminance) inside a normalized region box `[x0, y0, x1, y1]`.
 * Enforces opaque-only PNG validation before inspecting pixels.
 */
export function measureRegionSharpnessFromPng(
  pngBuffer: Buffer,
  region: { readonly regionId: string; readonly plane: FocusPlane; readonly box: NormalizedRegionBox },
  frameId: string,
  sharpThreshold = DEFAULT_SHARP_THRESHOLD,
): RegionSharpnessReading {
  const decoded = decodeAndValidateOpaquePng(pngBuffer);
  const { width, height, rgba } = decoded;
  const x0 = Math.max(1, Math.min(width - 2, Math.floor(region.box.x0 * width)));
  const x1 = Math.max(x0, Math.min(width - 2, Math.floor(region.box.x1 * width)));
  const y0 = Math.max(1, Math.min(height - 2, Math.floor(region.box.y0 * height)));
  const y1 = Math.max(y0, Math.min(height - 2, Math.floor(region.box.y1 * height)));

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

  const laplacianEnergy = count > 0 ? Number((sumSq / count).toFixed(2)) : 0;
  return {
    frameId,
    regionId: region.regionId,
    plane: region.plane,
    box: region.box,
    pixelWidth: x1 - x0 + 1,
    pixelHeight: y1 - y0 + 1,
    laplacianEnergy,
    sharpThreshold,
    status: laplacianEnergy >= sharpThreshold ? 'sharp' : 'blurred',
  };
}

/**
 * Extracts sharpness-gated region observations from one pre-captured opaque PNG.
 * Fine semantic details are withheld whenever measured Laplacian energy is below
 * `sharpThreshold` or when a region's target surface is physically occluded.
 */
export function extractFrameRegionObservations(
  frame: PreCapturedFocusFrame,
  regions: readonly SuppliedRegionSpec[],
  sharpThreshold = DEFAULT_SHARP_THRESHOLD,
): FrameObservationExtraction {
  // Validate opaque contract once up front
  decodeAndValidateOpaquePng(frame.pngBuffer);

  const readings: RegionSharpnessReading[] = [];
  const sharpFacts: FrameObservationExtraction['sharpFacts'][number][] = [];
  const blurredRegionIds: string[] = [];
  const occludedRegionIds: string[] = [];

  for (const reg of regions) {
    if (reg.physicallyOccluded) {
      occludedRegionIds.push(reg.regionId);
      // Still measure pixel sharpness of the visible exterior region for transparency
      readings.push(measureRegionSharpnessFromPng(frame.pngBuffer, reg, frame.frameId, sharpThreshold));
      continue;
    }

    const reading = measureRegionSharpnessFromPng(frame.pngBuffer, reg, frame.frameId, sharpThreshold);
    readings.push(reading);
    if (reading.status === 'sharp') {
      sharpFacts.push({
        frameId: frame.frameId,
        regionId: reg.regionId,
        detailToken: reg.sharpDetailToken,
        humanDetail: reg.humanDetailWhenSharp,
        laplacianEnergy: reading.laplacianEnergy,
        sourceDisclosure: 'supplied-scaffolding-gated-by-pixel-sharpness',
      });
    } else {
      blurredRegionIds.push(reg.regionId);
    }
  }

  return {
    frameId: frame.frameId,
    focusAction: frame.focusAction,
    readings,
    sharpFacts,
    blurredRegionIds,
    occludedRegionIds,
  };
}

// ── Simple Sharpness-Based Reference Selector ────────────────────────────────

/**
 * Reference baseline: inspects ALL available pre-captured frames, computes raw
 * pixel Laplacian sharpness on `targetRegion` for each frame, and picks the
 * sharpest frame meeting `sharpThreshold`.
 *
 * Notice what this reference requires vs. ECN:
 *   - Must read and measure pixels from EVERY candidate frame (`framesInspected = frames.length`).
 *   - Does not predict which focus action to request before fetching.
 *   - Does not check occlusion semantics or cross-frame continuity/correspondence.
 */
export function runSharpnessReferenceSelector(
  frames: readonly PreCapturedFocusFrame[],
  targetRegion: SuppliedRegionSpec,
  sharpThreshold = DEFAULT_SHARP_THRESHOLD,
): SharpnessReferenceResult {
  const readingsByFrame = frames.map((f) => {
    const r = measureRegionSharpnessFromPng(f.pngBuffer, targetRegion, f.frameId, sharpThreshold);
    return {
      frameId: f.frameId,
      focusAction: f.focusAction,
      laplacianEnergy: r.laplacianEnergy,
      status: r.status,
    };
  });

  let best: (typeof readingsByFrame)[number] | null = null;
  for (const r of readingsByFrame) {
    if (r.status === 'sharp' && (!best || r.laplacianEnergy > best.laplacianEnergy)) {
      best = r;
    }
  }

  return {
    targetRegionId: targetRegion.regionId,
    framesInspected: frames.length,
    readingsByFrame,
    selectedFrameId: best ? best.frameId : null,
    selectedFocusAction: best ? best.focusAction : null,
    note:
      'Simple sharpness reference inspects all available frames to pick maximum Laplacian energy; it does not predict focus choice before fetching or gate cross-frame evidence on continuity/correspondence.',
  };
}

// ── Synthetic Multi-Focus Two-Plane Renderer (Pure TS, Real Box Blur) ────────

function boxBlurRegionInPlace(
  rgba: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius: number,
  passes = 2,
): void {
  assertOpaqueRgba(rgba);
  let src = new Uint8Array(rgba);
  let dst = new Uint8Array(rgba);

  for (let p = 0; p < passes; p++) {
    // Horizontal pass inside [x0..x1] x [y0..y1]
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let n = 0;
        for (let dx = -radius; dx <= radius; dx++) {
          const sx = Math.max(x0, Math.min(x1, x + dx));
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
    // Vertical pass
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let n = 0;
        for (let dy = -radius; dy <= radius; dy++) {
          const sy = Math.max(y0, Math.min(y1, y + dy));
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

/**
 * Renders a deterministic pair of synthetic opaque two-plane PNGs:
 *   - Left panel (`far` plane): crisp high-contrast horizontal wave/horizon bars
 *   - Right panel (`near` plane): crisp high-contrast fine vertical label stripes
 * Applies genuine multi-pass box blur to whichever plane is out of focus so
 * Laplacian energy drops sharply on the defocused plane while staying high on
 * the focused plane.
 */
export function renderSyntheticFocusPair(
  farRegionId = 'far_panel',
  nearRegionId = 'near_panel',
  seedShift = 0,
): {
  readonly farSharpPng: Buffer;
  readonly nearSharpPng: Buffer;
  readonly regions: readonly SuppliedRegionSpec[];
} {
  const width = 240;
  const height = 160;

  const paintBase = (): Uint8Array => {
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        rgba[i] = 236;
        rgba[i + 1] = 239;
        rgba[i + 2] = 244;
        rgba[i + 3] = 255;
      }
    }
    // Far panel (left): crisp sea/boat horizontal + checker micro-texture
    for (let y = 36; y <= 124; y++) {
      for (let x = 18; x <= 104; x++) {
        const i = (y * width + x) * 4;
        const stripe = ((y + seedShift) % 4 < 2) !== ((x + seedShift) % 6 < 3);
        rgba[i] = stripe ? 32 : 196;
        rgba[i + 1] = stripe ? 92 : 220;
        rgba[i + 2] = stripe ? 148 : 238;
        rgba[i + 3] = 255;
      }
    }
    // Near panel (right): crisp label lettering-like fine vertical/checker micro-texture
    for (let y = 26; y <= 134; y++) {
      for (let x = 136; x <= 220; x++) {
        const i = (y * width + x) * 4;
        const glyph = ((x + seedShift) % 4 < 2) && ((y + seedShift) % 5 < 3);
        rgba[i] = glyph ? 28 : 218;
        rgba[i + 1] = glyph ? 24 : 176;
        rgba[i + 2] = glyph ? 20 : 62;
        rgba[i + 3] = 255;
      }
    }
    return rgba;
  };

  // Frame 1 (focus_far): far panel sharp, near panel heavily blurred
  const farRgba = paintBase();
  boxBlurRegionInPlace(farRgba, width, height, 130, 20, 226, 140, 5, 3);
  const farSharpPng = encodePngRgba(width, height, farRgba);

  // Frame 2 (focus_near): near panel sharp, far panel heavily blurred
  const nearRgba = paintBase();
  boxBlurRegionInPlace(nearRgba, width, height, 12, 30, 110, 130, 5, 3);
  const nearSharpPng = encodePngRgba(width, height, nearRgba);

  const regions: SuppliedRegionSpec[] = [
    {
      regionId: farRegionId,
      plane: 'far',
      box: { x0: 0.1, y0: 0.28, x1: 0.4, y1: 0.72 },
      sharpDetailToken: `${farRegionId}_pattern_verified`,
      humanDetailWhenSharp: 'Far plane pattern clearly resolved',
    },
    {
      regionId: nearRegionId,
      plane: 'near',
      box: { x0: 0.6, y0: 0.22, x1: 0.88, y1: 0.78 },
      sharpDetailToken: `${nearRegionId}_label_verified`,
      humanDetailWhenSharp: 'Near plane label clearly resolved',
    },
  ];

  return { farSharpPng, nearSharpPng, regions };
}

export function loadPngFileBuffer(pngPath: string): Buffer {
  return fs.readFileSync(pngPath);
}
