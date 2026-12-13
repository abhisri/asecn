/**
 * VL0–VL1 Visual Curriculum, Deterministic Grayscale Renderer, and
 * Changed-Image Development Probes (`src/vision/learning/visualCurriculum.ts`).
 *
 * Strictly separates observation pixels (`GrayscaleImage`) from teacher-only
 * ground truth (`expectedMask`, `expectedBounds`). Candidate execution never
 * receives expected outputs.
 */

import { TrainingExample } from '../../learning/procedureTypes';
import {
  BoundsRecord,
  GrayscaleImage,
  PixelCoord,
} from './visualPrimitives';

export type MarkGeometryKind =
  | 'rect'
  | 'h_bar'
  | 'v_bar'
  | 'l_shape'
  | 'plus_cross'
  | 'hollow_frame'
  | 'notched_rect'
  | 'speckled_rect'
  | 'single_pixel'
  | 'diagonal'
  | 'empty';

export type ContrastPolarity = 'dark_on_light' | 'light_on_dark' | 'uneven_gradient';

export interface MarkSceneSpec {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly geometry: MarkGeometryKind;
  readonly polarity: ContrastPolarity;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly bgIntensity?: number;
  readonly fgIntensity?: number;
  readonly note: string;
}

export interface RenderedMarkScene {
  readonly spec: MarkSceneSpec;
  readonly image: GrayscaleImage;
  /** Teacher/evaluator ground-truth support coordinates (NEVER passed to candidate execution). */
  readonly expectedMask: {
    readonly coords: readonly PixelCoord[];
    readonly totalPixels: number;
  };
  /** Teacher/evaluator ground-truth tight bounds or null when empty. */
  readonly expectedBounds: BoundsRecord | null;
  /** Teacher/evaluator ground-truth bounding-box occupancy in [0..1] (0 when empty). */
  readonly expectedOccupancy: number;
  /** Teacher/evaluator ground-truth exact filled bounding-rectangle indicator (false when empty). */
  readonly expectedIsFilledRect: boolean;
}

/**
 * Deterministically renders an opaque grayscale test image and computes the
 * teacher/evaluator ground truth from the rendering specification.
 */
export function renderMarkScene(spec: MarkSceneSpec): RenderedMarkScene {
  const { width, height } = spec;
  const pixels = new Uint8Array(width * height);

  // Fill background
  if (spec.polarity === 'uneven_gradient') {
    // Deliberate out-of-scope failure probe: horizontal illumination ramp 40..235
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const t = width > 1 ? x / (width - 1) : 0;
        pixels[y * width + x] = Math.round(40 + t * 195);
      }
    }
  } else {
    const defaultBg = spec.polarity === 'dark_on_light' ? 240 : 22;
    const bg = spec.bgIntensity ?? defaultBg;
    pixels.fill(bg);
  }

  const fgSet = new Set<string>();
  const markPixel = (x: number, y: number): void => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    if (spec.polarity === 'uneven_gradient') {
      // Mark is locally 55 intensity levels darker than its ramp background
      const cur = pixels[y * width + x];
      pixels[y * width + x] = Math.max(0, cur - 55);
    } else {
      const defaultFg = spec.polarity === 'dark_on_light' ? 26 : 234;
      pixels[y * width + x] = spec.fgIntensity ?? defaultFg;
    }
    fgSet.add(`${x},${y}`);
  };

  const { x0, y0, x1, y1 } = spec;
  switch (spec.geometry) {
    case 'empty':
      break;

    case 'single_pixel':
      markPixel(x0, y0);
      break;

    case 'rect':
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) markPixel(x, y);
      }
      break;

    case 'h_bar': {
      const midY = Math.floor((y0 + y1) / 2);
      for (let y = midY; y <= Math.min(y1, midY + 1); y++) {
        for (let x = x0; x <= x1; x++) markPixel(x, y);
      }
      break;
    }

    case 'v_bar': {
      const midX = Math.floor((x0 + x1) / 2);
      for (let y = y0; y <= y1; y++) {
        for (let x = midX; x <= Math.min(x1, midX + 1); x++) markPixel(x, y);
      }
      break;
    }

    case 'l_shape': {
      for (let y = y0; y <= y1; y++) {
        markPixel(x0, y);
        if (x0 + 1 <= x1) markPixel(x0 + 1, y);
      }
      for (let x = x0; x <= x1; x++) {
        markPixel(x, y1);
        if (y1 - 1 >= y0) markPixel(x, y1 - 1);
      }
      break;
    }

    case 'plus_cross': {
      const cx = Math.floor((x0 + x1) / 2);
      const cy = Math.floor((y0 + y1) / 2);
      for (let x = x0; x <= x1; x++) markPixel(x, cy);
      for (let y = y0; y <= y1; y++) markPixel(cx, y);
      break;
    }

    case 'hollow_frame': {
      for (let x = x0; x <= x1; x++) {
        markPixel(x, y0);
        markPixel(x, y1);
      }
      for (let y = y0; y <= y1; y++) {
        markPixel(x0, y);
        markPixel(x1, y);
      }
      break;
    }

    case 'notched_rect': {
      // Filled rectangle missing a single interior-adjacent corner pixel at (x1, y1),
      // preserving the exact same bounding box [x0..x1] x [y0..y1] while dropping
      // occupancy strictly below 1.0 (for widths & heights >= 2).
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (x === x1 && y === y1 && (x1 > x0 || y1 > y0)) continue;
          markPixel(x, y);
        }
      }
      break;
    }

    case 'speckled_rect': {
      // Filled rectangle [x0..x1] x [y0..y1] plus one isolated dark speckle 3px outside
      // bottom-right (clipped inside image): exposes single-mark global-bounds sensitivity.
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) markPixel(x, y);
      }
      const sx = Math.min(width - 1, x1 + 3);
      const sy = Math.min(height - 1, y1 + 3);
      markPixel(sx, sy);
      break;
    }

    case 'diagonal': {
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let i = 0; i <= steps; i++) {
        const t = steps > 0 ? i / steps : 0;
        const px = Math.round(x0 + t * (x1 - x0));
        const py = Math.round(y0 + t * (y1 - y0));
        markPixel(px, py);
      }
      break;
    }
  }

  // Enumerate expected coords in row-major order and compute ground-truth bounds
  const coords: PixelCoord[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (fgSet.has(`${x},${y}`)) {
        coords.push({ x, y });
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const expectedBounds: BoundsRecord | null =
    coords.length > 0 ? { minX, maxX, minY, maxY } : null;
  const bboxArea =
    expectedBounds !== null
      ? (expectedBounds.maxX - expectedBounds.minX + 1) *
        (expectedBounds.maxY - expectedBounds.minY + 1)
      : 0;
  const expectedOccupancy = bboxArea > 0 ? coords.length / bboxArea : 0;
  const expectedIsFilledRect = bboxArea > 0 && coords.length === bboxArea;

  return {
    spec,
    image: { width, height, pixels },
    expectedMask: { coords, totalPixels: width * height },
    expectedBounds,
    expectedOccupancy,
    expectedIsFilledRect,
  };
}

// ── VL1 Curriculum Worksheets & Datasets ─────────────────────────────────────

export interface CurriculumWorksheet {
  readonly rungId: string;
  readonly motivatingProblem: string;
  readonly prerequisiteRungs: readonly string[];
  readonly targetReturnType: string;
  readonly wantedCapability: string;
  readonly shortcutCounterexample: string;
  readonly downstreamConsumer: string;
}

export const VL0_VL1_WORKSHEETS: readonly CurriculumWorksheet[] = Object.freeze([
  {
    rungId: 'VL1a',
    motivatingProblem: 'Identify the pixel support (mask) of a dark mark on a light background across varied positions, sizes, and shapes.',
    prerequisiteRungs: ['VL0 (elementary visual floor)'],
    targetReturnType: 'list<coord>',
    wantedCapability: 'Multi-operation coordinate-filtering procedure selecting foreground pixels from raw image intensities.',
    shortcutCounterexample: 'Empty image (0 mark pixels) and varied mark coordinates defeat constant coordinate lists or full-image selection.',
    downstreamConsumer: 'VL1b (tight bounds procedure invokes VL1a dynamically via call_proc).',
  },
  {
    rungId: 'VL1b',
    motivatingProblem: 'Compute tight bounding box { minX, maxX, minY, maxY } of the dark mark, returning null when the image is empty.',
    prerequisiteRungs: ['VL0', 'VL1a (retained pixel-selection procedure)'],
    targetReturnType: 'option<bounds>',
    wantedCapability: 'Multi-operation bounds procedure that invokes the retained VL1a mask procedure, guards empty support, projects x/y coordinates, reduces min/max, and constructs a bounds record.',
    shortcutCounterexample: 'Empty image defeats unguarded head/reduce and fixed default rectangles; asymmetric positions/shapes defeat swapped axes or constant extents.',
    downstreamConsumer: 'VL2/VL3 grouping, descriptors, and image-plane spatial relations.',
  },
  {
    rungId: 'VL1c',
    motivatingProblem: 'Contrast-reversal diagnostic & correction: diagnose dark-mark failure on light-on-dark images and synthesize a light-mark selector + downstream bounds procedure.',
    prerequisiteRungs: ['VL0', 'VL1a/VL1b failure diagnosis'],
    targetReturnType: 'list<coord> -> option<bounds>',
    wantedCapability: 'Demonstrate polarity-inversion failure feedback triggering dual-operator flip mutation and new downstream bounds reuse.',
    shortcutCounterexample: 'Empty dark image and varied light marks ensure true polarity inversion rather than memorization.',
    downstreamConsumer: 'Later contrast-invariant/local-contrast lessons.',
  },
]);

/**
 * 10 diverse teaching scenes for VL1a (pixel selection) & VL1b (tight bounds).
 * Covers 16x16 and 24x24 images, varied intensities, varied positions/sizes/
 * shapes, edge-touching marks, single pixel, and an empty-image counterexample.
 */
export const VL1_DARK_TEACHING_SPECS: readonly MarkSceneSpec[] = Object.freeze([
  {
    id: 'train_d01_rect_tl',
    width: 16,
    height: 16,
    geometry: 'rect',
    polarity: 'dark_on_light',
    x0: 2,
    y0: 3,
    x1: 6,
    y1: 7,
    bgIntensity: 242,
    fgIntensity: 24,
    note: 'Small rectangle in top-left quadrant',
  },
  {
    id: 'train_d02_rect_br',
    width: 16,
    height: 16,
    geometry: 'rect',
    polarity: 'dark_on_light',
    x0: 9,
    y0: 8,
    x1: 14,
    y1: 13,
    bgIntensity: 235,
    fgIntensity: 42,
    note: 'Shifted rectangle in bottom-right with slightly lighter dark ink',
  },
  {
    id: 'train_d03_hbar',
    width: 16,
    height: 16,
    geometry: 'h_bar',
    polarity: 'dark_on_light',
    x0: 1,
    y0: 11,
    x1: 13,
    y1: 13,
    bgIntensity: 248,
    fgIntensity: 18,
    note: 'Wide horizontal bar',
  },
  {
    id: 'train_d04_vbar',
    width: 16,
    height: 16,
    geometry: 'v_bar',
    polarity: 'dark_on_light',
    x0: 11,
    y0: 1,
    x1: 13,
    y1: 14,
    bgIntensity: 238,
    fgIntensity: 30,
    note: 'Tall vertical bar',
  },
  {
    id: 'train_d05_lshape',
    width: 16,
    height: 16,
    geometry: 'l_shape',
    polarity: 'dark_on_light',
    x0: 3,
    y0: 2,
    x1: 10,
    y1: 11,
    bgIntensity: 240,
    fgIntensity: 20,
    note: 'Non-rectangular L-shape',
  },
  {
    id: 'train_d06_cross',
    width: 24,
    height: 24,
    geometry: 'plus_cross',
    polarity: 'dark_on_light',
    x0: 5,
    y0: 4,
    x1: 15,
    y1: 18,
    bgIntensity: 230,
    fgIntensity: 55,
    note: '24x24 asymmetric plus-cross with mid-dark ink (55)',
  },
  {
    id: 'train_d07_hollow',
    width: 24,
    height: 24,
    geometry: 'hollow_frame',
    polarity: 'dark_on_light',
    x0: 4,
    y0: 7,
    x1: 18,
    y1: 20,
    bgIntensity: 244,
    fgIntensity: 16,
    note: '24x24 hollow frame (interior pixels are background)',
  },
  {
    id: 'train_d08_edge_touch',
    width: 16,
    height: 16,
    geometry: 'rect',
    polarity: 'dark_on_light',
    x0: 0,
    y0: 0,
    x1: 3,
    y1: 4,
    bgIntensity: 240,
    fgIntensity: 28,
    note: 'Mark touching top-left border (0, 0)',
  },
  {
    id: 'train_d09_single_px',
    width: 16,
    height: 16,
    geometry: 'single_pixel',
    polarity: 'dark_on_light',
    x0: 12,
    y0: 5,
    x1: 12,
    y1: 5,
    bgIntensity: 245,
    fgIntensity: 12,
    note: '1x1 single pixel mark (minX === maxX, minY === maxY)',
  },
  {
    id: 'train_d10_empty',
    width: 16,
    height: 16,
    geometry: 'empty',
    polarity: 'dark_on_light',
    x0: 0,
    y0: 0,
    x1: 0,
    y1: 0,
    bgIntensity: 240,
    note: 'Empty image counterexample: must return [] mask and null bounds',
  },
]);

/**
 * 8 visible development probes (changed resolution 32x32, unseen diagonal
 * geometry, extreme corners, new positions/intensities, empty 32x32).
 */
export const VL1_DARK_DEV_PROBES: readonly MarkSceneSpec[] = Object.freeze([
  {
    id: 'probe_01_diag_32',
    width: 32,
    height: 32,
    geometry: 'diagonal',
    polarity: 'dark_on_light',
    x0: 4,
    y0: 6,
    x1: 25,
    y1: 27,
    bgIntensity: 236,
    fgIntensity: 28,
    note: 'Changed resolution (32x32) and unseen diagonal stroke geometry',
  },
  {
    id: 'probe_02_lshape_32',
    width: 32,
    height: 32,
    geometry: 'l_shape',
    polarity: 'dark_on_light',
    x0: 14,
    y0: 3,
    x1: 29,
    y1: 19,
    bgIntensity: 228,
    fgIntensity: 48,
    note: '32x32 upper-right L-shape with softer contrast',
  },
  {
    id: 'probe_03_hollow_32',
    width: 32,
    height: 32,
    geometry: 'hollow_frame',
    polarity: 'dark_on_light',
    x0: 2,
    y0: 15,
    x1: 19,
    y1: 30,
    bgIntensity: 246,
    fgIntensity: 14,
    note: '32x32 lower-left hollow frame',
  },
  {
    id: 'probe_04_corner_0_0',
    width: 32,
    height: 32,
    geometry: 'single_pixel',
    polarity: 'dark_on_light',
    x0: 0,
    y0: 0,
    x1: 0,
    y1: 0,
    bgIntensity: 240,
    fgIntensity: 20,
    note: 'Single pixel at exact (0, 0) origin corner',
  },
  {
    id: 'probe_05_corner_max',
    width: 32,
    height: 32,
    geometry: 'single_pixel',
    polarity: 'dark_on_light',
    x0: 31,
    y0: 31,
    x1: 31,
    y1: 31,
    bgIntensity: 240,
    fgIntensity: 20,
    note: 'Single pixel at exact (31, 31) far corner',
  },
  {
    id: 'probe_06_cross_24',
    width: 24,
    height: 24,
    geometry: 'plus_cross',
    polarity: 'dark_on_light',
    x0: 1,
    y0: 10,
    x1: 22,
    y1: 22,
    bgIntensity: 232,
    fgIntensity: 52,
    note: 'Wide cross near bottom edge of 24x24 image',
  },
  {
    id: 'probe_07_rect_mid_gray',
    width: 24,
    height: 24,
    geometry: 'rect',
    polarity: 'dark_on_light',
    x0: 7,
    y0: 5,
    x1: 16,
    y1: 12,
    bgIntensity: 210,
    fgIntensity: 70,
    note: 'Moderate-contrast dark mark (70 on 210)',
  },
  {
    id: 'probe_08_empty_32',
    width: 32,
    height: 32,
    geometry: 'empty',
    polarity: 'dark_on_light',
    x0: 0,
    y0: 0,
    x1: 0,
    y1: 0,
    bgIntensity: 244,
    note: 'Empty 32x32 image: must return [] and null',
  },
]);

/**
 * VL1c contrast-reversed scenes (light marks on dark background):
 * Used first as failure probes on VL1a/VL1b, then as teaching + probe sets for VL1c.
 */
export const VL1C_LIGHT_TEACHING_SPECS: readonly MarkSceneSpec[] = Object.freeze([
  {
    id: 'train_l01_rect',
    width: 16,
    height: 16,
    geometry: 'rect',
    polarity: 'light_on_dark',
    x0: 3,
    y0: 4,
    x1: 8,
    y1: 10,
    bgIntensity: 22,
    fgIntensity: 236,
    note: 'Light rectangle on dark background',
  },
  {
    id: 'train_l02_lshape',
    width: 16,
    height: 16,
    geometry: 'l_shape',
    polarity: 'light_on_dark',
    x0: 6,
    y0: 2,
    x1: 13,
    y1: 12,
    bgIntensity: 30,
    fgIntensity: 220,
    note: 'Light L-shape on dark background',
  },
  {
    id: 'train_l03_cross',
    width: 24,
    height: 24,
    geometry: 'plus_cross',
    polarity: 'light_on_dark',
    x0: 4,
    y0: 6,
    x1: 17,
    y1: 19,
    bgIntensity: 26,
    fgIntensity: 215,
    note: '24x24 light plus-cross',
  },
  {
    id: 'train_l04_single_px',
    width: 16,
    height: 16,
    geometry: 'single_pixel',
    polarity: 'light_on_dark',
    x0: 14,
    y0: 1,
    x1: 14,
    y1: 1,
    bgIntensity: 18,
    fgIntensity: 245,
    note: 'Single bright pixel on dark background',
  },
  {
    id: 'train_l05_empty_dark',
    width: 16,
    height: 16,
    geometry: 'empty',
    polarity: 'light_on_dark',
    x0: 0,
    y0: 0,
    x1: 0,
    y1: 0,
    bgIntensity: 24,
    note: 'Empty dark image counterexample',
  },
]);

export const VL1C_LIGHT_DEV_PROBES: readonly MarkSceneSpec[] = Object.freeze([
  {
    id: 'probe_l01_diag_32',
    width: 32,
    height: 32,
    geometry: 'diagonal',
    polarity: 'light_on_dark',
    x0: 5,
    y0: 25,
    x1: 26,
    y1: 4,
    bgIntensity: 25,
    fgIntensity: 230,
    note: '32x32 contrast-reversed diagonal mark',
  },
  {
    id: 'probe_l02_hollow_24',
    width: 24,
    height: 24,
    geometry: 'hollow_frame',
    polarity: 'light_on_dark',
    x0: 3,
    y0: 5,
    x1: 19,
    y1: 18,
    bgIntensity: 32,
    fgIntensity: 210,
    note: '24x24 contrast-reversed hollow frame',
  },
  {
    id: 'probe_l03_empty_dark_32',
    width: 32,
    height: 32,
    geometry: 'empty',
    polarity: 'light_on_dark',
    x0: 0,
    y0: 0,
    x1: 0,
    y1: 0,
    bgIntensity: 20,
    note: '32x32 empty dark image',
  },
]);

/**
 * Out-of-scope failure probe: strong horizontal illumination gradient (40..235)
 * with a local mark darker than its neighborhood — exposes honestly where a
 * single global intensity threshold fails!
 */
export const VL1_OUT_OF_SCOPE_GRADIENT_PROBE: MarkSceneSpec = Object.freeze({
  id: 'probe_fail_uneven_gradient',
  width: 24,
  height: 24,
  geometry: 'rect',
  polarity: 'uneven_gradient',
  x0: 14,
  y0: 7,
  x1: 20,
  y1: 15,
  note: 'Deliberate failure probe: illumination ramp 40..235 where local mark pixels (~110..155) are lighter than the dark left background (40..90), breaking any single global threshold.',
});

export function buildMaskTrainingExamples(
  specs: readonly MarkSceneSpec[],
): TrainingExample<
  GrayscaleImage,
  null,
  { readonly coords: readonly PixelCoord[]; readonly totalPixels: number }
>[] {
  return specs.map((spec) => {
    const rendered = renderMarkScene(spec);
    return {
      id: spec.id,
      observation: rendered.image,
      query: null,
      expected: rendered.expectedMask,
      note: spec.note,
    };
  });
}

export function buildBoundsTrainingExamples(
  specs: readonly MarkSceneSpec[],
): TrainingExample<GrayscaleImage, null, BoundsRecord | null>[] {
  return specs.map((spec) => {
    const rendered = renderMarkScene(spec);
    return {
      id: spec.id,
      observation: rendered.image,
      query: null,
      expected: rendered.expectedBounds,
      note: spec.note,
    };
  });
}

// ── VL2 Bounded Descriptor Slice: Bounding-Box Occupancy & Filled-Rect Use ───

export const VL2_WORKSHEETS: readonly CurriculumWorksheet[] = Object.freeze([
  {
    rungId: 'VL2a',
    motivatingProblem:
      'A filled rectangle and a hollow frame can have identical tight bounding boxes. VL1 extent alone cannot distinguish their internal occupancy.',
    prerequisiteRungs: ['VL0 + VL2 floor extension (mul, div, option<bounds> accessors)', 'VL1a (retained pixel mask)', 'VL1b (retained tight bounds)'],
    targetReturnType: 'num',
    wantedCapability:
      'Reusable bounding-box occupancy descriptor computing mark pixel count divided by inclusive bounding-box area (0 on empty images), genuinely calling both retained VL1 mask and bounds procedures.',
    shortcutCounterexample:
      'Same-bounds filled vs hollow/cross/notched shapes defeat bounds-only rules; interleaved sizes (3x3 filled 9px < 7x7 hollow 24px < 5x5 filled 25px < 9x9 hollow 32px) defeat raw pixel-count shortcuts; 1x1 pixel defeats unshifted (max-min) area; empty image defeats unguarded null bounds.',
    downstreamConsumer:
      'VL2b (learned filled-rectangle classifier invokes VL2a dynamically via call_proc).',
  },
  {
    rungId: 'VL2b',
    motivatingProblem:
      'Distinguish fully filled bounding rectangles from partially occupied marks (hollow frames, L-shapes, crosses, notched rectangles) and empty images.',
    prerequisiteRungs: ['VL2a (retained visual occupancy descriptor)'],
    targetReturnType: 'bool',
    wantedCapability:
      'Learned boolean decision procedure consuming the retained VL2a occupancy descriptor via call_proc.',
    shortcutCounterexample:
      'Prerequisite control verifies VL2b cannot be synthesized from VL1 mask & bounds alone on the contrasting teaching set; 35/36 notched rectangle defeats coarse thresholds.',
    downstreamConsumer:
      'Later VL2/VL3 shape descriptors and structural region predicates.',
  },
]);

/**
 * 12 contrasting dark-on-light teaching scenes for VL2a (occupancy) & VL2b (filled rect).
 * Deliberately includes:
 *   - Identical 6x6 bounding box [3..8]x[3..8] with 4 distinct occupancies (1.0, 20/36, 11/36, 35/36)
 *   - Interleaved pixel counts (1, 9, 14, 25, 36 filled vs 0, 11, 20, 24, 28, 32, 35 partial/empty)
 *   - Non-square aspect ratio (2x7 filled) and 1x1 single-pixel edge case
 *   - Explicit empty-image counterexample (occupancy = 0, is_filled_rect = false)
 */
export const VL2_OCCUPANCY_TEACHING_SPECS: readonly MarkSceneSpec[] = Object.freeze([
  {
    id: 'train_occ_01_filled_6x6',
    width: 16,
    height: 16,
    geometry: 'rect',
    polarity: 'dark_on_light',
    x0: 3,
    y0: 3,
    x1: 8,
    y1: 8,
    bgIntensity: 242,
    fgIntensity: 24,
    note: 'Same 6x6 bounds [3..8]x[3..8]: fully filled (36/36 = 1.0, filled=true)',
  },
  {
    id: 'train_occ_02_hollow_6x6',
    width: 16,
    height: 16,
    geometry: 'hollow_frame',
    polarity: 'dark_on_light',
    x0: 3,
    y0: 3,
    x1: 8,
    y1: 8,
    bgIntensity: 242,
    fgIntensity: 24,
    note: 'Identical 6x6 bounds [3..8]x[3..8]: hollow frame (20/36 = 0.5556, filled=false)',
  },
  {
    id: 'train_occ_03_cross_6x6',
    width: 16,
    height: 16,
    geometry: 'plus_cross',
    polarity: 'dark_on_light',
    x0: 3,
    y0: 3,
    x1: 8,
    y1: 8,
    bgIntensity: 238,
    fgIntensity: 28,
    note: 'Identical 6x6 bounds [3..8]x[3..8]: plus-cross (11/36 = 0.3056, filled=false)',
  },
  {
    id: 'train_occ_04_notched_6x6',
    width: 16,
    height: 16,
    geometry: 'notched_rect',
    polarity: 'dark_on_light',
    x0: 3,
    y0: 3,
    x1: 8,
    y1: 8,
    bgIntensity: 240,
    fgIntensity: 20,
    note: 'Identical 6x6 bounds [3..8]x[3..8]: 1 corner pixel missing (35/36 = 0.9722, filled=false)',
  },
  {
    id: 'train_occ_05_filled_3x3',
    width: 16,
    height: 16,
    geometry: 'rect',
    polarity: 'dark_on_light',
    x0: 10,
    y0: 2,
    x1: 12,
    y1: 4,
    bgIntensity: 236,
    fgIntensity: 32,
    note: 'Small 3x3 filled rect (9 px, 9/9 = 1.0, filled=true): fewer pixels than hollow frames',
  },
  {
    id: 'train_occ_06_hollow_7x7',
    width: 16,
    height: 16,
    geometry: 'hollow_frame',
    polarity: 'dark_on_light',
    x0: 6,
    y0: 6,
    x1: 12,
    y1: 12,
    bgIntensity: 244,
    fgIntensity: 18,
    note: 'Medium 7x7 hollow frame (24 px, 24/49 = 0.4898, filled=false): more pixels than 3x3 filled',
  },
  {
    id: 'train_occ_07_filled_5x5',
    width: 16,
    height: 16,
    geometry: 'rect',
    polarity: 'dark_on_light',
    x0: 1,
    y0: 9,
    x1: 5,
    y1: 13,
    bgIntensity: 234,
    fgIntensity: 38,
    note: '5x5 filled rect (25 px, 25/25 = 1.0, filled=true): interleaved between 24px and 32px hollows',
  },
  {
    id: 'train_occ_08_hollow_9x9',
    width: 24,
    height: 24,
    geometry: 'hollow_frame',
    polarity: 'dark_on_light',
    x0: 11,
    y0: 10,
    x1: 19,
    y1: 18,
    bgIntensity: 240,
    fgIntensity: 22,
    note: 'Large 9x9 hollow frame (32 px, 32/81 = 0.3951, filled=false): more pixels than 5x5 filled',
  },
  {
    id: 'train_occ_09_filled_2x7',
    width: 16,
    height: 16,
    geometry: 'rect',
    polarity: 'dark_on_light',
    x0: 13,
    y0: 5,
    x1: 14,
    y1: 11,
    bgIntensity: 230,
    fgIntensity: 44,
    note: 'Tall 2x7 filled rectangle (14 px, 14/14 = 1.0, filled=true): non-square aspect ratio',
  },
  {
    id: 'train_occ_10_lshape_24',
    width: 24,
    height: 24,
    geometry: 'l_shape',
    polarity: 'dark_on_light',
    x0: 4,
    y0: 5,
    x1: 10,
    y1: 13,
    bgIntensity: 238,
    fgIntensity: 30,
    note: '24x24 asymmetric 7x9 L-shape (28/63 = 0.4444, filled=false)',
  },
  {
    id: 'train_occ_11_single_px',
    width: 16,
    height: 16,
    geometry: 'single_pixel',
    polarity: 'dark_on_light',
    x0: 14,
    y0: 1,
    x1: 14,
    y1: 1,
    bgIntensity: 245,
    fgIntensity: 15,
    note: '1x1 single pixel (1/1 = 1.0, filled=true): defeats unshifted (max-min)=0 denominator',
  },
  {
    id: 'train_occ_12_empty',
    width: 16,
    height: 16,
    geometry: 'empty',
    polarity: 'dark_on_light',
    x0: 0,
    y0: 0,
    x1: 0,
    y1: 0,
    bgIntensity: 240,
    note: 'Empty 16x16 image counterexample: occupancy = 0.0, filled = false',
  },
]);

/**
 * 8 changed-image visible development probes for VL2a & VL2b (24x24 and 32x32,
 * varied positions, aspect ratios, identical-bounds pairs, unseen diagonal,
 * corner 1x1, and 32x32 empty image).
 */
export const VL2_DEV_PROBES: readonly MarkSceneSpec[] = Object.freeze([
  {
    id: 'vl2_probe_01_filled_wide_32',
    width: 32,
    height: 32,
    geometry: 'rect',
    polarity: 'dark_on_light',
    x0: 5,
    y0: 4,
    x1: 18,
    y1: 7,
    bgIntensity: 238,
    fgIntensity: 26,
    note: '32x32 wide 14x4 filled rectangle (56/56 = 1.0, filled=true)',
  },
  {
    id: 'vl2_probe_02_hollow_same_bounds_32',
    width: 32,
    height: 32,
    geometry: 'hollow_frame',
    polarity: 'dark_on_light',
    x0: 5,
    y0: 4,
    x1: 18,
    y1: 7,
    bgIntensity: 238,
    fgIntensity: 26,
    note: '32x32 hollow frame with IDENTICAL bounds [5..18]x[4..7] as probe 01 (32/56 = 0.5714, filled=false)',
  },
  {
    id: 'vl2_probe_03_filled_8x6_24',
    width: 24,
    height: 24,
    geometry: 'rect',
    polarity: 'dark_on_light',
    x0: 14,
    y0: 15,
    x1: 21,
    y1: 20,
    bgIntensity: 224,
    fgIntensity: 52,
    note: '24x24 bottom-right 8x6 filled rectangle (48/48 = 1.0, filled=true)',
  },
  {
    id: 'vl2_probe_04_notched_same_bounds_24',
    width: 24,
    height: 24,
    geometry: 'notched_rect',
    polarity: 'dark_on_light',
    x0: 14,
    y0: 15,
    x1: 21,
    y1: 20,
    bgIntensity: 224,
    fgIntensity: 52,
    note: '24x24 notched rectangle with IDENTICAL bounds [14..21]x[15..20] as probe 03 (47/48 = 0.9792, filled=false)',
  },
  {
    id: 'vl2_probe_05_diag_32',
    width: 32,
    height: 32,
    geometry: 'diagonal',
    polarity: 'dark_on_light',
    x0: 4,
    y0: 10,
    x1: 21,
    y1: 27,
    bgIntensity: 242,
    fgIntensity: 20,
    note: '32x32 unseen diagonal stroke geometry (18/324 = 0.0556, filled=false)',
  },
  {
    id: 'vl2_probe_06_lshape_32',
    width: 32,
    height: 32,
    geometry: 'l_shape',
    polarity: 'dark_on_light',
    x0: 17,
    y0: 8,
    x1: 28,
    y1: 21,
    bgIntensity: 230,
    fgIntensity: 40,
    note: '32x32 shifted 12x14 L-shape (48/168 = 0.2857, filled=false)',
  },
  {
    id: 'vl2_probe_07_single_corner_32',
    width: 32,
    height: 32,
    geometry: 'single_pixel',
    polarity: 'dark_on_light',
    x0: 31,
    y0: 0,
    x1: 31,
    y1: 0,
    bgIntensity: 246,
    fgIntensity: 16,
    note: '32x32 top-right corner single pixel (1/1 = 1.0, filled=true)',
  },
  {
    id: 'vl2_probe_08_empty_32',
    width: 32,
    height: 32,
    geometry: 'empty',
    polarity: 'dark_on_light',
    x0: 0,
    y0: 0,
    x1: 0,
    y1: 0,
    bgIntensity: 240,
    note: '32x32 empty image (occupancy = 0.0, filled = false)',
  },
]);

/**
 * Honest remaining-failure & boundary probes for VL2:
 *   1. Contrast-reversed light-on-dark filled rect: fails because retained VL1
 *      mask selects dark background pixels instead of the light mark.
 *   2. Filled rectangle plus one detached 1px dark speckle: exposes honestly
 *      that global bounding-box occupancy (without connected-component grouping)
 *      is sensitive to stray foreground pixels outside the main mark.
 */
export const VL2_HONEST_FAILURE_PROBES: readonly MarkSceneSpec[] = Object.freeze([
  {
    id: 'vl2_fail_01_light_on_dark_filled',
    width: 24,
    height: 24,
    geometry: 'rect',
    polarity: 'light_on_dark',
    x0: 6,
    y0: 6,
    x1: 13,
    y1: 11,
    bgIntensity: 24,
    fgIntensity: 236,
    note: 'Out-of-scope contrast reversal: dark-mark VL1 mask selects the dark surround instead of the light rectangle, causing occupancy < 1 and wrong classification.',
  },
  {
    id: 'vl2_fail_02_speckled_rect',
    width: 24,
    height: 24,
    geometry: 'speckled_rect',
    polarity: 'dark_on_light',
    x0: 5,
    y0: 5,
    x1: 10,
    y1: 10,
    bgIntensity: 240,
    fgIntensity: 22,
    note: 'Global-bounds sensitivity boundary (exact on global mask, fragile to noise): a 6x6 filled rectangle plus 1 detached pixel 3px away expands global bounds to 9x9, dropping occupancy from 1.0 to 37/81 = 0.4568 and rejecting the main rectangle (motivates later connected-component grouping).',
  },
  {
    id: 'vl2_fail_03_uneven_gradient_filled',
    width: 24,
    height: 24,
    geometry: 'rect',
    polarity: 'uneven_gradient',
    x0: 14,
    y0: 7,
    x1: 20,
    y1: 15,
    note: 'Out-of-scope illumination gradient (40..235): dark-mark global threshold in VL1a fails to isolate the local mark, breaking both VL2a occupancy and VL2b filled-rectangle classification.',
  },
]);

export function buildOccupancyTrainingExamples(
  specs: readonly MarkSceneSpec[],
): TrainingExample<GrayscaleImage, null, number>[] {
  return specs.map((spec) => {
    const rendered = renderMarkScene(spec);
    return {
      id: spec.id,
      observation: rendered.image,
      query: null,
      expected: rendered.expectedOccupancy,
      note: spec.note,
    };
  });
}

export function buildFilledRectTrainingExamples(
  specs: readonly MarkSceneSpec[],
): TrainingExample<GrayscaleImage, null, boolean>[] {
  return specs.map((spec) => {
    const rendered = renderMarkScene(spec);
    return {
      id: spec.id,
      observation: rendered.image,
      query: null,
      expected: rendered.expectedIsFilledRect,
      note: spec.note,
    };
  });
}

// ── VL2c–VL2d Bounded Grouping & Per-Group Measurement Curriculum ────────────

export type MultiMarkShapeSpec =
  | {
      readonly kind: 'rect' | 'hollow_frame' | 'l_shape' | 'u_shape' | 'notched_rect';
      readonly x0: number;
      readonly y0: number;
      readonly x1: number;
      readonly y1: number;
    }
  | {
      readonly kind: 'single_pixel';
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly kind: 'coords';
      readonly coords: readonly PixelCoord[];
    };

export interface MultiMarkSceneSpec {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly polarity: 'dark_on_light' | 'light_on_dark';
  readonly bgIntensity?: number;
  readonly fgIntensity?: number;
  readonly shapes: readonly MultiMarkShapeSpec[];
  readonly note: string;
}

export interface RenderedMultiMarkScene {
  readonly spec: MultiMarkSceneSpec;
  readonly image: GrayscaleImage;
  /** Teacher/evaluator ground-truth foreground coordinates (NEVER passed to candidate execution). */
  readonly expectedMask: {
    readonly coords: readonly PixelCoord[];
    readonly totalPixels: number;
  };
  /** Teacher/evaluator ground-truth global bounding box (null if empty). */
  readonly expectedGlobalBounds: BoundsRecord | null;
  /**
   * Teacher/evaluator ground-truth 4-neighbour connected-component partition
   * computed strictly evaluator-side from rendered foreground pixels (NEVER
   * supplied to candidate execution or registered as a primitive).
   */
  readonly expectedGroups: readonly (readonly PixelCoord[])[];
  /** Teacher/evaluator subset of 4-connected groups whose bounding-box occupancy === 1.0. */
  readonly expectedFilledGroups: readonly (readonly PixelCoord[])[];
}

/**
 * Evaluator-only 4-neighbour partition reference used exclusively to construct
 * ground-truth teaching/probe labels from rendered foreground masks.
 */
function computeEvaluatorOnly4ConnectedGroups(
  coords: readonly PixelCoord[],
): PixelCoord[][] {
  const coordMap = new Map<string, PixelCoord>();
  for (const c of coords) coordMap.set(`${c.x},${c.y}`, c);
  const visited = new Set<string>();
  const groups: PixelCoord[][] = [];
  const dirs: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (const start of coords) {
    const sk = `${start.x},${start.y}`;
    if (visited.has(sk)) continue;
    const queue: PixelCoord[] = [start];
    visited.add(sk);
    const group: PixelCoord[] = [];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      group.push(cur);
      for (const [dx, dy] of dirs) {
        const nk = `${cur.x + dx},${cur.y + dy}`;
        if (!visited.has(nk) && coordMap.has(nk)) {
          visited.add(nk);
          queue.push(coordMap.get(nk)!);
        }
      }
    }
    groups.push(group);
  }
  return groups;
}

function isGroupFilledBoundingRect(group: readonly PixelCoord[]): boolean {
  if (group.length === 0) return false;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of group) {
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.y > maxY) maxY = c.y;
  }
  const area = (maxX - minX + 1) * (maxY - minY + 1);
  return group.length === area;
}

export function renderMultiMarkScene(spec: MultiMarkSceneSpec): RenderedMultiMarkScene {
  const { width, height } = spec;
  const pixels = new Uint8Array(width * height);
  const defaultBg = spec.polarity === 'dark_on_light' ? 242 : 22;
  const defaultFg = spec.polarity === 'dark_on_light' ? 24 : 234;
  pixels.fill(spec.bgIntensity ?? defaultBg);
  const fg = spec.fgIntensity ?? defaultFg;

  const fgSet = new Set<string>();
  const mark = (x: number, y: number): void => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    pixels[y * width + x] = fg;
    fgSet.add(`${x},${y}`);
  };

  for (const shape of spec.shapes) {
    if (shape.kind === 'single_pixel') {
      mark(shape.x, shape.y);
      continue;
    }
    if (shape.kind === 'coords') {
      for (const c of shape.coords) mark(c.x, c.y);
      continue;
    }
    const { x0, y0, x1, y1 } = shape;
    if (shape.kind === 'rect') {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) mark(x, y);
      }
    } else if (shape.kind === 'hollow_frame') {
      for (let x = x0; x <= x1; x++) {
        mark(x, y0);
        mark(x, y1);
      }
      for (let y = y0; y <= y1; y++) {
        mark(x0, y);
        mark(x1, y);
      }
    } else if (shape.kind === 'l_shape') {
      for (let y = y0; y <= y1; y++) mark(x0, y);
      for (let x = x0; x <= x1; x++) mark(x, y1);
    } else if (shape.kind === 'u_shape') {
      for (let y = y0; y <= y1; y++) {
        mark(x0, y);
        mark(x1, y);
      }
      for (let x = x0; x <= x1; x++) mark(x, y1);
    } else if (shape.kind === 'notched_rect') {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (x === x1 && y === y1 && (x1 > x0 || y1 > y0)) continue;
          mark(x, y);
        }
      }
    }
  }

  const coords: PixelCoord[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (fgSet.has(`${x},${y}`)) {
        coords.push({ x, y });
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const expectedGlobalBounds: BoundsRecord | null =
    coords.length > 0 ? { minX, maxX, minY, maxY } : null;
  const expectedGroups = computeEvaluatorOnly4ConnectedGroups(coords);
  const expectedFilledGroups = expectedGroups.filter(isGroupFilledBoundingRect);

  return {
    spec,
    image: { width, height, pixels },
    expectedMask: { coords, totalPixels: width * height },
    expectedGlobalBounds,
    expectedGroups,
    expectedFilledGroups,
  };
}

export const VL2_GROUPING_WORKSHEETS: readonly CurriculumWorksheet[] = Object.freeze([
  {
    rungId: 'VL2c-1',
    motivatingProblem:
      'Define local 4-neighbour pixel connectivity: horizontal/vertical unit neighbours connect; diagonal-only contact, identical pixels, and gap-2 pairs do not.',
    prerequisiteRungs: ['vl2-group-floor-v1 (+abs elementary math)'],
    targetReturnType: 'bool',
    wantedCapability:
      'Symmetric 4-neighbour adjacency predicate `(a: coord, b: coord) -> bool` (accepting Manhattan L1 == 1 or squared Euclidean == 1).',
    shortcutCounterexample:
      'Diagonal-only pairs ((3,3),(4,4)) -> false defeat 8-neighbour max(|dx|,|dy|)==1; same-pixel ((3,3),(3,3)) -> false defeats <= 1; gap-2 pairs defeat same-row/same-column shortcuts.',
    downstreamConsumer: 'VL2c-2 (point-to-group attachment predicate).',
  },
  {
    rungId: 'VL2c-2',
    motivatingProblem:
      'Determine whether a candidate foreground coordinate touches any pixel in an existing coordinate group.',
    prerequisiteRungs: ['VL2c-1 (retained 4-neighbour adjacency predicate)'],
    targetReturnType: 'bool',
    wantedCapability:
      'Reusable `(p: coord, g: list<coord>) -> bool` predicate filtering `g` with retained `VL2c-1` and checking non-emptiness / positive count.',
    shortcutCounterexample:
      'Empty group -> false, diagonal corner -> false, and middle-of-chain contact -> true defeat head-only or constant rules.',
    downstreamConsumer: 'VL2c-3 (incremental group merge step).',
  },
  {
    rungId: 'VL2c-3',
    motivatingProblem:
      'Given an existing partition `gs: list<list<coord>>` and a new foreground coordinate `p: coord`, merge `p` with all groups it touches (including bridging two previously separate branches in a U-bend) while preserving untouched groups.',
    prerequisiteRungs: ['VL2c-2 (retained point-to-group attachment)', 'generic list/nested-list ops'],
    targetReturnType: 'list<list<coord>>',
    wantedCapability:
      'Exact incremental merge step `(gs: list<list<coord>>, p: coord) -> list<list<coord>>` constructed by generic type-directed bottom-up search (no supplied grouping template).',
    shortcutCounterexample:
      'U-bend bridge example (pixel touching TWO existing groups simultaneously while a 3rd group stays separate) defeats single-group attach, all-in-one merge, and all-singleton shortcuts.',
    downstreamConsumer: 'VL2c-4 (full image 4-neighbour foreground grouping via generic reduce).',
  },
  {
    rungId: 'VL2c-4',
    motivatingProblem:
      'Partition all dark foreground pixels of an image into unordered 4-neighbour connected groups, returning [] on empty images and preserving detached single pixels as singleton groups.',
    prerequisiteRungs: ['VL1a (retained pixel mask)', 'VL2c-3 (retained incremental merge step)'],
    targetReturnType: 'list<list<coord>>',
    wantedCapability:
      'Image-to-partition procedure `reduce(call[VL1_MASK](img), empty_groups(), (acc, p) => call[VL2_MERGE_STEP](acc, p))`.',
    shortcutCounterexample:
      'Identical-global-bounds & identical-pixel-count connected vs. split pair defeats global-bounds and pixel-count shortcuts; diagonal-only contact defeats 8-neighbour; U-bend tests transitive bridge merging.',
    downstreamConsumer: 'VL2d (per-group filled-rectangle selection using retained VL2b/VL2a/VL1b/VL1a).',
  },
  {
    rungId: 'VL2d',
    motivatingProblem:
      'In an image containing multiple marks (e.g., a filled rectangle and a separate hollow frame), identify which 4-connected foreground group(s) are filled bounding rectangles by executing retained measurements on each group.',
    prerequisiteRungs: [
      'VL2c-4 (retained foreground grouping)',
      'VL2b (retained filled-rectangle classifier -> VL2a -> VL1b -> VL1a)',
      'disclosed coords_to_mask_image input adapter',
    ],
    targetReturnType: 'list<list<coord>>',
    wantedCapability:
      'Learned downstream procedure `filter(call[VL2_GROUP](img), g => call[VL2_IS_FILLED](coords_to_mask_image(img, g)))` (with VL2a occupancy alternatives).',
    shortcutCounterexample:
      'Horizontal/vertical filled+hollow pairs, two hollow frames ([]), two filled rects (both), and diagonal-corner-touching filled+notched pair defeat single-mark global classification and constant-count shortcuts.',
    downstreamConsumer: 'VL3 per-region visual relations and VL4–VL5 multi-character segmentation.',
  },
]);

/** VL2c-1 teaching examples: pairwise 4-neighbour adjacency `(a: coord, b: coord) -> bool`. */
export const VL2C_ADJ_TEACHING_EXAMPLES: readonly TrainingExample<
  PixelCoord,
  PixelCoord,
  boolean
>[] = Object.freeze([
  { id: 'adj_01_right', observation: { x: 3, y: 4 }, query: { x: 4, y: 4 }, expected: true, note: 'Horizontal +x neighbour' },
  { id: 'adj_02_left', observation: { x: 5, y: 2 }, query: { x: 4, y: 2 }, expected: true, note: 'Horizontal -x neighbour' },
  { id: 'adj_03_down', observation: { x: 2, y: 3 }, query: { x: 2, y: 4 }, expected: true, note: 'Vertical +y neighbour' },
  { id: 'adj_04_up', observation: { x: 7, y: 6 }, query: { x: 7, y: 5 }, expected: true, note: 'Vertical -y neighbour' },
  { id: 'adj_05_origin', observation: { x: 0, y: 0 }, query: { x: 0, y: 1 }, expected: true, note: 'Origin vertical neighbour' },
  { id: 'adj_06_diag_br', observation: { x: 3, y: 3 }, query: { x: 4, y: 4 }, expected: false, note: 'Diagonal bottom-right must NOT connect' },
  { id: 'adj_07_diag_tl', observation: { x: 5, y: 5 }, query: { x: 4, y: 4 }, expected: false, note: 'Diagonal top-left must NOT connect' },
  { id: 'adj_08_diag_tr', observation: { x: 2, y: 4 }, query: { x: 3, y: 3 }, expected: false, note: 'Diagonal top-right must NOT connect' },
  { id: 'adj_09_diag_bl', observation: { x: 6, y: 2 }, query: { x: 5, y: 3 }, expected: false, note: 'Diagonal bottom-left must NOT connect' },
  { id: 'adj_10_same', observation: { x: 3, y: 3 }, query: { x: 3, y: 3 }, expected: false, note: 'Identical coordinate is not a distinct neighbour' },
  { id: 'adj_11_gap2_x', observation: { x: 1, y: 4 }, query: { x: 3, y: 4 }, expected: false, note: 'Same row with gap-2 must NOT connect' },
  { id: 'adj_12_gap2_y', observation: { x: 4, y: 1 }, query: { x: 4, y: 3 }, expected: false, note: 'Same column with gap-2 must NOT connect' },
  { id: 'adj_13_far', observation: { x: 1, y: 1 }, query: { x: 7, y: 6 }, expected: false, note: 'Distant coordinates must NOT connect' },
  { id: 'adj_14_knight', observation: { x: 2, y: 2 }, query: { x: 4, y: 3 }, expected: false, note: 'Offset (2, 1) must NOT connect' },
]);

/** VL2c-2 teaching examples: point-to-group attachment `(p: coord, g: list<coord>) -> bool`. */
export const VL2C_TOUCHES_GROUP_TEACHING_EXAMPLES: readonly TrainingExample<
  PixelCoord,
  readonly PixelCoord[],
  boolean
>[] = Object.freeze([
  { id: 'tg_01_empty', observation: { x: 2, y: 2 }, query: [], expected: false, note: 'Empty group has no neighbours' },
  { id: 'tg_02_single_adj', observation: { x: 3, y: 2 }, query: [{ x: 2, y: 2 }], expected: true, note: 'Adjacent to single-pixel group' },
  { id: 'tg_03_single_diag', observation: { x: 3, y: 3 }, query: [{ x: 2, y: 2 }], expected: false, note: 'Diagonal to single-pixel group must NOT touch' },
  { id: 'tg_04_single_far', observation: { x: 6, y: 6 }, query: [{ x: 2, y: 2 }], expected: false, note: 'Distant from single-pixel group' },
  { id: 'tg_05_chain_mid', observation: { x: 3, y: 3 }, query: [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }], expected: true, note: 'Touches middle pixel of 3px bar' },
  { id: 'tg_06_chain_end', observation: { x: 5, y: 2 }, query: [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }], expected: true, note: 'Touches tail pixel of 3px bar' },
  { id: 'tg_07_chain_diag', observation: { x: 5, y: 3 }, query: [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }], expected: false, note: 'Diagonal corner of 3px bar must NOT touch' },
  { id: 'tg_08_lshape_adj', observation: { x: 4, y: 4 }, query: [{ x: 2, y: 2 }, { x: 2, y: 3 }, { x: 2, y: 4 }, { x: 3, y: 4 }], expected: true, note: 'Touches horizontal arm of L-shape' },
  { id: 'tg_09_lshape_gap', observation: { x: 4, y: 2 }, query: [{ x: 2, y: 2 }, { x: 2, y: 3 }, { x: 2, y: 4 }, { x: 3, y: 4 }], expected: false, note: 'Gap across L-shape interior must NOT touch' },
  { id: 'tg_10_same_only', observation: { x: 2, y: 2 }, query: [{ x: 2, y: 2 }], expected: false, note: 'Same coordinate alone is not an adjacent neighbour' },
]);

/** VL2c-3 teaching examples: incremental merge step `(gs: list<list<coord>>, p: coord) -> list<list<coord>>`. */
export const VL2C_MERGE_STEP_TEACHING_EXAMPLES: readonly TrainingExample<
  readonly (readonly PixelCoord[])[],
  PixelCoord,
  readonly (readonly PixelCoord[])[]
>[] = Object.freeze([
  {
    id: 'ms_01_empty_gs',
    observation: [],
    query: { x: 1, y: 1 },
    expected: [[{ x: 1, y: 1 }]],
    note: 'Inserting first pixel into empty partition yields one singleton group',
  },
  {
    id: 'ms_02_attach_one',
    observation: [[{ x: 1, y: 1 }]],
    query: { x: 2, y: 1 },
    expected: [[{ x: 1, y: 1 }, { x: 2, y: 1 }]],
    note: 'Adjacent pixel merges into existing group',
  },
  {
    id: 'ms_03_separate_new',
    observation: [[{ x: 1, y: 1 }, { x: 2, y: 1 }]],
    query: { x: 5, y: 1 },
    expected: [[{ x: 1, y: 1 }, { x: 2, y: 1 }], [{ x: 5, y: 1 }]],
    note: 'Separated pixel forms a second group without disturbing existing group',
  },
  {
    id: 'ms_04_diag_stays_separate',
    observation: [[{ x: 2, y: 2 }]],
    query: { x: 3, y: 3 },
    expected: [[{ x: 2, y: 2 }], [{ x: 3, y: 3 }]],
    note: 'Diagonal-only pixel stays a separate singleton group',
  },
  {
    id: 'ms_05_attach_one_preserve_other',
    observation: [[{ x: 1, y: 1 }], [{ x: 6, y: 6 }]],
    query: { x: 6, y: 5 },
    expected: [[{ x: 1, y: 1 }], [{ x: 6, y: 6 }, { x: 6, y: 5 }]],
    note: 'Attaches to second group while leaving first group untouched',
  },
  {
    id: 'ms_06_bridge_two_groups',
    observation: [
      [{ x: 1, y: 1 }, { x: 1, y: 2 }],
      [{ x: 3, y: 1 }, { x: 3, y: 2 }],
    ],
    query: { x: 2, y: 2 },
    expected: [[{ x: 1, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 1 }, { x: 3, y: 2 }]],
    note: 'U-bend bridge pixel touching BOTH groups merges them into one group',
  },
  {
    id: 'ms_07_bridge_two_preserve_third',
    observation: [
      [{ x: 1, y: 1 }, { x: 1, y: 2 }],
      [{ x: 3, y: 1 }, { x: 3, y: 2 }],
      [{ x: 7, y: 7 }],
    ],
    query: { x: 2, y: 2 },
    expected: [
      [{ x: 1, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 1 }, { x: 3, y: 2 }],
      [{ x: 7, y: 7 }],
    ],
    note: 'Merges the two bridged groups while preserving a separate third singleton group',
  },
]);

/**
 * VL2c-4 full-image teaching scenes (13 small 8x8..16x16 dark-on-light images):
 * Progresses from empty & single pixel -> local adjacency -> L-bend & U-bend chains ->
 * diagonal-only contact -> horizontal/vertical separated marks -> identical-global-bounds
 * & identical-pixel-count shortcut defeater pair -> filled rect + detached singleton pixel.
 */
export const VL2C_GROUP_TEACHING_SPECS: readonly MultiMarkSceneSpec[] = Object.freeze([
  {
    id: 'grp_train_01_empty',
    width: 8,
    height: 8,
    polarity: 'dark_on_light',
    shapes: [],
    note: 'Empty 8x8 image: 0 groups',
  },
  {
    id: 'grp_train_02_single_px',
    width: 8,
    height: 8,
    polarity: 'dark_on_light',
    shapes: [{ kind: 'single_pixel', x: 4, y: 3 }],
    note: 'Single foreground pixel: 1 singleton group',
  },
  {
    id: 'grp_train_03_local_h',
    width: 8,
    height: 8,
    polarity: 'dark_on_light',
    shapes: [{ kind: 'coords', coords: [{ x: 2, y: 4 }, { x: 3, y: 4 }] }],
    note: 'Local horizontal 2px pair: 1 group',
  },
  {
    id: 'grp_train_04_local_v',
    width: 8,
    height: 8,
    polarity: 'dark_on_light',
    shapes: [{ kind: 'coords', coords: [{ x: 5, y: 2 }, { x: 5, y: 3 }] }],
    note: 'Local vertical 2px pair: 1 group',
  },
  {
    id: 'grp_train_05_diag_2px',
    width: 8,
    height: 8,
    polarity: 'dark_on_light',
    shapes: [{ kind: 'coords', coords: [{ x: 2, y: 2 }, { x: 3, y: 3 }] }],
    note: 'Diagonal-only 2px contact: MUST stay 2 separate groups',
  },
  {
    id: 'grp_train_06_diag_blocks',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 2, y0: 2, x1: 3, y1: 3 },
      { kind: 'rect', x0: 4, y0: 4, x1: 5, y1: 5 },
    ],
    note: 'Two 2x2 blocks touching ONLY diagonally at corner (3,3)-(4,4): 2 separate groups',
  },
  {
    id: 'grp_train_07_l_bend',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [{ kind: 'l_shape', x0: 3, y0: 2, x1: 7, y1: 6 }],
    note: 'Connected L-bend chain: 1 group',
  },
  {
    id: 'grp_train_08_u_bend',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [{ kind: 'u_shape', x0: 2, y0: 2, x1: 6, y1: 6 }],
    note: 'U-bend whose two top arms join at the bottom row: MUST merge into 1 group',
  },
  {
    id: 'grp_train_09_two_horiz',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 1, y0: 3, x1: 3, y1: 6 },
      { kind: 'rect', x0: 7, y0: 3, x1: 9, y1: 6 },
    ],
    note: 'Two horizontally separated rectangles: 2 groups',
  },
  {
    id: 'grp_train_10_two_vert',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 3, y0: 1, x1: 7, y1: 3 },
      { kind: 'rect', x0: 3, y0: 7, x1: 7, y1: 9 },
    ],
    note: 'Two vertically separated rectangles: 2 groups',
  },
  {
    id: 'grp_train_11_same_bbox_count_connected',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [
      {
        kind: 'coords',
        // Exact global bounds [2..7]x[2..5], exact pixel count = 10, 1 connected component
        coords: [
          { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 },
          { x: 4, y: 3 }, { x: 4, y: 4 }, { x: 4, y: 5 },
          { x: 5, y: 5 }, { x: 6, y: 5 }, { x: 7, y: 5 },
          { x: 2, y: 3 },
        ],
      },
    ],
    note: 'Shortcut defeater A: bounds [2..7]x[2..5], 10 px, 1 connected group',
  },
  {
    id: 'grp_train_12_same_bbox_count_split',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [
      {
        kind: 'coords',
        // Exact SAME global bounds [2..7]x[2..5], exact SAME pixel count = 10, 2 separated groups!
        coords: [
          { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 3 }, { x: 2, y: 4 },
          { x: 6, y: 3 }, { x: 7, y: 3 }, { x: 6, y: 4 }, { x: 7, y: 4 }, { x: 7, y: 5 },
        ],
      },
    ],
    note: 'Shortcut defeater B: IDENTICAL global bounds [2..7]x[2..5] and IDENTICAL 10 px as A, but 2 separated groups',
  },
  {
    id: 'grp_train_13_rect_plus_detached_px',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 2, y0: 2, x1: 4, y1: 4 },
      { kind: 'single_pixel', x: 8, y: 8 },
    ],
    note: 'Filled 3x3 rectangle plus detached 1px mark: 2 groups (detached pixel is a legitimate singleton group)',
  },
]);

/** VL2d downstream teaching scenes (8 scenes, 12x12..16x16): identify filled-rectangle group(s). */
export const VL2D_FILLED_GROUPS_TEACHING_SPECS: readonly MultiMarkSceneSpec[] = Object.freeze([
  {
    id: 'vl2d_train_01_filled_and_hollow_h',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 1, y0: 4, x1: 4, y1: 8 },
      { kind: 'hollow_frame', x0: 8, y0: 4, x1: 12, y1: 8 },
    ],
    note: 'Horizontal pair: 4x5 filled rect + 5x5 hollow frame -> select ONLY filled rect',
  },
  {
    id: 'vl2d_train_02_hollow_and_filled_v',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'hollow_frame', x0: 4, y0: 1, x1: 9, y1: 5 },
      { kind: 'rect', x0: 4, y0: 9, x1: 9, y1: 12 },
    ],
    note: 'Vertical pair: 6x5 hollow frame + 6x4 filled rect -> select ONLY filled rect',
  },
  {
    id: 'vl2d_train_03_two_hollows',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'hollow_frame', x0: 1, y0: 2, x1: 5, y1: 6 },
      { kind: 'hollow_frame', x0: 9, y0: 8, x1: 13, y1: 12 },
    ],
    note: 'Two hollow frames -> select 0 filled groups ([])',
  },
  {
    id: 'vl2d_train_04_two_filled',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 1, y0: 2, x1: 4, y1: 4 },
      { kind: 'rect', x0: 9, y0: 9, x1: 12, y1: 13 },
    ],
    note: 'Two separate filled rectangles -> select BOTH groups',
  },
  {
    id: 'vl2d_train_05_filled_and_lshape',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'l_shape', x0: 1, y0: 2, x1: 5, y1: 7 },
      { kind: 'rect', x0: 10, y0: 3, x1: 13, y1: 6 },
    ],
    note: 'L-shape + filled rectangle -> select ONLY filled rect',
  },
  {
    id: 'vl2d_train_06_diag_filled_and_notched',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 2, y0: 2, x1: 4, y1: 4 },
      { kind: 'notched_rect', x0: 5, y0: 5, x1: 8, y1: 8 },
    ],
    note: 'Diagonal-only corner contact between 3x3 filled rect and 4x4 notched rect: stays 2 groups, selects ONLY filled rect',
  },
  {
    id: 'vl2d_train_07_single_hollow',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [{ kind: 'hollow_frame', x0: 3, y0: 3, x1: 8, y1: 8 }],
    note: 'Single hollow frame -> select 0 groups ([])',
  },
  {
    id: 'vl2d_train_08_empty',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [],
    note: 'Empty 12x12 image -> select 0 groups ([])',
  },
]);

/**
 * 8 changed-image visible development probes verifying BOTH VL2c grouping and
 * VL2d per-group filled-rectangle selection across varied positions, shapes,
 * sizes, and horizontal/vertical/diagonal arrangements.
 */
export const VL2CD_DEV_PROBES: readonly MultiMarkSceneSpec[] = Object.freeze([
  {
    id: 'vl2cd_probe_01_hollow_left_filled_right',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    bgIntensity: 236,
    fgIntensity: 32,
    shapes: [
      { kind: 'hollow_frame', x0: 1, y0: 2, x1: 5, y1: 7 },
      { kind: 'rect', x0: 10, y0: 9, x1: 14, y1: 12 },
    ],
    note: 'Swapped positions: top-left 5x6 hollow frame + bottom-right 5x4 filled rect (2 groups -> 1 filled)',
  },
  {
    id: 'vl2cd_probe_02_filled_top_hollow_bottom',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    bgIntensity: 230,
    fgIntensity: 40,
    shapes: [
      { kind: 'rect', x0: 3, y0: 1, x1: 10, y1: 3 },
      { kind: 'hollow_frame', x0: 3, y0: 7, x1: 10, y1: 12 },
    ],
    note: 'Vertical arrangement: wide 8x3 filled rect above 8x6 hollow frame (2 groups -> 1 filled)',
  },
  {
    id: 'vl2cd_probe_03_diag_touch_filled_and_hollow',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 2, y0: 2, x1: 5, y1: 4 },
      { kind: 'hollow_frame', x0: 6, y0: 5, x1: 11, y1: 10 },
    ],
    note: 'Diagonal-only corner contact (5,4)-(6,5) between 4x3 filled rect and 6x6 hollow frame (2 groups -> 1 filled)',
  },
  {
    id: 'vl2cd_probe_04_ubend_and_filled',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'u_shape', x0: 1, y0: 2, x1: 5, y1: 7 },
      { kind: 'rect', x0: 9, y0: 3, x1: 12, y1: 8 },
    ],
    note: 'U-bend (must merge into 1 non-filled group) + separate 4x6 filled rect (2 groups -> 1 filled)',
  },
  {
    id: 'vl2cd_probe_05_two_filled_varied_aspect',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 1, y0: 1, x1: 2, y1: 7 },
      { kind: 'rect', x0: 6, y0: 11, x1: 13, y1: 13 },
    ],
    note: 'Two separated filled rects with different aspect ratios (2x7 and 8x3): 2 groups -> 2 filled',
  },
  {
    id: 'vl2cd_probe_06_filled_plus_detached_px',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 3, y0: 3, x1: 6, y1: 6 },
      { kind: 'single_pixel', x: 12, y: 11 },
    ],
    note: '4x4 filled rect + detached 1px singleton: 2 groups (16px rect + 1px singleton; both have 1.0 bounding-box occupancy)',
  },
  {
    id: 'vl2cd_probe_07_hollow_and_lshape',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'hollow_frame', x0: 1, y0: 1, x1: 6, y1: 5 },
      { kind: 'l_shape', x0: 9, y0: 8, x1: 14, y1: 13 },
    ],
    note: 'Hollow frame + L-shape: 2 groups -> 0 filled rects ([])',
  },
  {
    id: 'vl2cd_probe_08_empty_16',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    shapes: [],
    note: 'Empty 16x16 image: 0 groups -> 0 filled rects ([])',
  },
]);

/**
 * Honest failure & limitation probes for VL2c–VL2d:
 *   1. Contrast reversal (`light_on_dark`): dark-mark VL1a selects the dark background.
 *   2. 4-neighbour touching marks: a filled rectangle touching an adjacent bar by an edge
 *      merges into 1 non-rectangular 4-connected group (connected groups != semantic objects).
 *   3. Dense 24x24 multi-block scene (~180 foreground pixels): hits `STEP_BUDGET_EXCEEDED`
 *      under `DEFAULT_EXECUTION_BUDGET.maxSteps = 120_000`, honestly exposing O(N^2) scaling.
 */
export const VL2CD_HONEST_FAILURE_PROBES: readonly MultiMarkSceneSpec[] = Object.freeze([
  {
    id: 'vl2cd_fail_01_light_on_dark_pair',
    width: 8,
    height: 8,
    polarity: 'light_on_dark',
    shapes: [
      { kind: 'rect', x0: 1, y0: 1, x1: 2, y1: 2 },
      { kind: 'hollow_frame', x0: 4, y0: 4, x1: 6, y1: 6 },
    ],
    note: 'Out-of-scope contrast reversal (8x8): dark-mark VL1_MASK_1 selects the 52 dark background pixels as 2 wrong groups (51px surround + 1px dark hole inside the light hollow frame) and classifies that wrong 1px singleton as filled, failing against the intended 2 light marks (8px hollow + 4px filled).',
  },
  {
    id: 'vl2cd_fail_02_touching_rect_and_bar',
    width: 16,
    height: 16,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 2, y0: 3, x1: 5, y1: 6 },
      // Directly touches (5, 4) via 4-neighbour pixel (6, 4)
      { kind: 'coords', coords: [{ x: 6, y: 4 }, { x: 7, y: 4 }, { x: 8, y: 4 }] },
    ],
    note: 'Semantic boundary (correct 4-connectivity, not object segmentation): a 4x4 filled rect touching a 3px bar at (5,4)-(6,4) merges into 1 non-rectangular 4-connected group (19/28 occupancy -> 0 filled rects).',
  },
  {
    id: 'vl2cd_fail_03_dense_step_budget_limit',
    width: 24,
    height: 24,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 1, y0: 1, x1: 10, y1: 9 }, // 90 px
      { kind: 'rect', x0: 13, y0: 12, x1: 22, y1: 20 }, // 90 px -> 180 total fg px
    ],
    note: 'Algorithmic scaling limit: 180 foreground pixels exceed DEFAULT_EXECUTION_BUDGET.maxSteps (120,000) under O(N^2) pairwise fold scanning, cleanly returning STEP_BUDGET_EXCEEDED.',
  },
]);

export function buildGroupTrainingExamples(
  specs: readonly MultiMarkSceneSpec[],
): TrainingExample<GrayscaleImage, null, readonly (readonly PixelCoord[])[]>[] {
  return specs.map((spec) => {
    const rendered = renderMultiMarkScene(spec);
    return {
      id: spec.id,
      observation: rendered.image,
      query: null,
      expected: rendered.expectedGroups,
      note: spec.note,
    };
  });
}

export function buildFilledGroupsTrainingExamples(
  specs: readonly MultiMarkSceneSpec[],
): TrainingExample<GrayscaleImage, null, readonly (readonly PixelCoord[])[]>[] {
  return specs.map((spec) => {
    const rendered = renderMultiMarkScene(spec);
    return {
      id: spec.id,
      observation: rendered.image,
      query: null,
      expected: rendered.expectedFilledGroups,
      note: spec.note,
    };
  });
}

// ── VL3 Image-Plane Relations & Symbolic Composition Curriculum ──────────────

export interface BoundsPairQuery {
  readonly a: BoundsRecord | null;
  readonly b: BoundsRecord | null;
}

export interface BoundsRelationExampleSpec {
  readonly id: string;
  readonly a: BoundsRecord | null;
  readonly b: BoundsRecord | null;
  readonly expected: boolean;
  readonly note: string;
}

export interface Vl3SceneBoolSpec {
  readonly spec: MultiMarkSceneSpec;
  readonly expectedFilledLeftOfPartial: boolean;
}

export interface Vl3SymbolicChainSceneSpec {
  readonly id: string;
  readonly category: 'positive_multihop_chain' | 'negative_refutation' | 'monocular_2d_3d_ambiguity';
  readonly scene: MultiMarkSceneSpec;
  readonly queryMode: 'leftmost_to_rightmost' | 'rightmost_to_leftmost' | 'monocular_3d_probes';
  readonly expectedOutcome: 'SOLVED-valid' | 'REJECTED-invalid';
  readonly note: string;
}

export const VL3_RELATION_WORKSHEETS: readonly CurriculumWorksheet[] = Object.freeze([
  {
    rungId: 'VL3a',
    motivatingProblem:
      'Compare two optional bounding boxes on the image plane to determine strict horizontal separation (`left_of`: a.maxX < b.minX), returning false on missing (null), overlapping, or X-touching bounds.',
    prerequisiteRungs: ['VL1b (option<bounds> representation)', 'vl3-floor-v1'],
    targetReturnType: 'bool',
    wantedCapability:
      'Acquire `(a: option<bounds>, b: option<bounds>) -> bool` for strict image-plane left-of with null guards and zero new spatial-relation primitives.',
    shortcutCounterexample:
      'Partial X-overlap ([1..6] vs [4..9]) defeats minX<minX; touching X (maxX===minX===5) defeats <=; vertical stack with identical X defeats above confusion; null-a/null-b require both null guards.',
    downstreamConsumer: 'VL3d (`is_filled_left_of_partial`) and VL3e (pixel-to-symbolic SpatialGeoPack bridge).',
  },
  {
    rungId: 'VL3b',
    motivatingProblem:
      'Compare two optional bounding boxes on the image plane to determine strict vertical separation (`above` in pixel top-down coordinates: a.maxY < b.minY), returning false on null, overlapping, or Y-touching bounds.',
    prerequisiteRungs: ['VL1b (option<bounds> representation)', 'vl3-floor-v1'],
    targetReturnType: 'bool',
    wantedCapability:
      'Acquire `(a: option<bounds>, b: option<bounds>) -> bool` for strict image-plane above with null guards and zero new spatial-relation primitives.',
    shortcutCounterexample:
      'Partial Y-overlap defeats minY<minY; touching Y (maxY===minY===5) defeats <=; horizontal same-Y pair defeats left_of confusion; null-a/null-b require both null guards.',
    downstreamConsumer: 'VL3e (pixel-to-symbolic SpatialGeoPack bridge with y_cartesian = imageHeight - y_pixel).',
  },
  {
    rungId: 'VL3c',
    motivatingProblem:
      'Select non-filled (partially occupied) foreground groups from a multi-mark image by reusing acquired 4-connected grouping and retained occupancy/filled classification.',
    prerequisiteRungs: ['VL2c-4 (acquired 4-connected grouping)', 'VL2a/VL2b (acquired occupancy / filled classifier)'],
    targetReturnType: 'list<list<coord>>',
    wantedCapability:
      'Acquire `(img: image) -> list<list<coord>>` filtering `VL2_GROUP` via `not(call[VL2_IS_FILLED](coords_to_mask_image(img, p)))` or `lt(VL2_OCCUPANCY, 1)`.',
    shortcutCounterexample:
      'Two-filled -> [] and two-hollow -> both defeat constant or polarity-inverted filters; diagonal-touching filled+notched keeps both groups distinct.',
    downstreamConsumer: 'VL3d (`is_filled_left_of_partial`).',
  },
  {
    rungId: 'VL3d',
    motivatingProblem:
      'Answer an end-to-end visual spatial question directly from pixels by composing acquired grouping, per-group classification, retained bounding boxes, and acquired `VL3a` left-of: is the filled rectangle wholly to the left of the non-filled mark?',
    prerequisiteRungs: ['VL1b', 'VL2c-4', 'VL2d', 'VL3a', 'VL3c', 'vl3-floor-v1 (+list_head_group)'],
    targetReturnType: 'bool',
    wantedCapability:
      'Acquire `(img: image) -> bool` deciding whether the filled group lies strictly left of the non-filled group via retained `VL2_FILLED_GROUPS`, `VL3_PARTIAL_GROUPS`, `VL1_BOUNDS`, and `VL3_LEFT_OF`.',
    shortcutCounterexample:
      'Vertical stack same-X defeats above; partial X-overlap and touching-X defeat relaxed comparisons; single-filled, single-hollow, and empty scenes require both empty-group guards; prerequisite control without VL3a fails with NO_VALID_CANDIDATE.',
    downstreamConsumer: 'Direct end-to-end pixel spatial query and dual-layer causal ablation.',
  },
  {
    rungId: 'VL3e',
    motivatingProblem:
      'Connect learned pixel-to-relation procedures to the unchanged shared `UniversalECN` (`SpatialGeoPack`, Z3 `QF_LRA`) symbolic core to answer multi-hop (4-hop and 5-hop) spatial chain questions directly from images without renderer object IDs or supplied bounding boxes.',
    prerequisiteRungs: ['VL1a', 'VL1b', 'VL2b', 'VL2c-4', 'VL3a', 'VL3b', 'Unchanged UniversalECN + SpatialGeoPack'],
    targetReturnType: 'bool',
    wantedCapability:
      'Extract pairwise image-plane observations strictly via acquired visual procedures, retain a 4-hop symbolic transitivity composite in `UniversalECN`, compose it on a 6-mark 5-hop scene, reject invalid/broken chains, and preserve monocular 2D != 3D ambiguity.',
    shortcutCounterexample:
      '4-hop and 5-hop chains defeat 1-axiom `solveCold` (0/4); reversed query and X-overlapping broken chain verify Z3 countermodel refutation; mark-inside-hollow-frame verifies 2D `covers_xy` does NOT entail `inside_3d` or `occludes`.',
    downstreamConsumer: 'Future VL4+ shape/part relations and active multi-view disambiguation.',
  },
]);

export const VL3A_LEFT_OF_TEACHING_SPECS: readonly BoundsRelationExampleSpec[] = Object.freeze([
  { id: 'vl3a_01_strict_left_gap', a: { minX: 1, maxX: 3, minY: 2, maxY: 5 }, b: { minX: 6, maxX: 9, minY: 2, maxY: 5 }, expected: true, note: 'Strict left with gap (3 < 6)' },
  { id: 'vl3a_02_strict_left_adj', a: { minX: 0, maxX: 4, minY: 7, maxY: 9 }, b: { minX: 5, maxX: 8, minY: 1, maxY: 3 }, expected: true, note: 'Strict left tight boundary (4 < 5), vertical stagger' },
  { id: 'vl3a_03_strict_left_bot_to_top', a: { minX: 2, maxX: 2, minY: 10, maxY: 12 }, b: { minX: 3, maxX: 7, minY: 0, maxY: 2 }, expected: true, note: 'Single-column box strictly left of wider box above it (2 < 3)' },
  { id: 'vl3a_04_strict_left_wide', a: { minX: 1, maxX: 6, minY: 0, maxY: 2 }, b: { minX: 10, maxX: 14, minY: 8, maxY: 11 }, expected: true, note: 'Wide left box above-left of right box (6 < 10)' },
  { id: 'vl3a_05_reversed_right', a: { minX: 8, maxX: 11, minY: 2, maxY: 5 }, b: { minX: 1, maxX: 4, minY: 2, maxY: 5 }, expected: false, note: 'Reversed: a is right of b' },
  { id: 'vl3a_06_reversed_adj', a: { minX: 5, maxX: 8, minY: 1, maxY: 3 }, b: { minX: 0, maxX: 4, minY: 7, maxY: 9 }, expected: false, note: 'Reversed tight boundary: a is right of b' },
  { id: 'vl3a_07_touching_x_edge', a: { minX: 1, maxX: 5, minY: 2, maxY: 4 }, b: { minX: 5, maxX: 9, minY: 6, maxY: 8 }, expected: false, note: 'Touching X edge (maxX === minX === 5): defeats <= shortcut' },
  { id: 'vl3a_08_partial_x_overlap', a: { minX: 1, maxX: 6, minY: 1, maxY: 3 }, b: { minX: 4, maxX: 9, minY: 6, maxY: 8 }, expected: false, note: 'Partial X overlap (minX 1 < 4, maxX 6 > 4): defeats minX < minX shortcut' },
  { id: 'vl3a_09_vertical_stack_same_x', a: { minX: 3, maxX: 7, minY: 1, maxY: 3 }, b: { minX: 3, maxX: 7, minY: 6, maxY: 9 }, expected: false, note: 'Vertical stack with identical X: defeats above confusion' },
  { id: 'vl3a_10_nested_x_a_in_b', a: { minX: 4, maxX: 6, minY: 1, maxY: 3 }, b: { minX: 2, maxX: 9, minY: 5, maxY: 8 }, expected: false, note: 'a X-span nested inside b X-span' },
  { id: 'vl3a_11_nested_x_b_in_a', a: { minX: 2, maxX: 9, minY: 1, maxY: 3 }, b: { minX: 4, maxX: 6, minY: 5, maxY: 8 }, expected: false, note: 'b X-span nested inside a X-span' },
  { id: 'vl3a_12_null_a', a: null, b: { minX: 5, maxX: 8, minY: 2, maxY: 4 }, expected: false, note: 'Missing left bounds (null) must return false' },
  { id: 'vl3a_13_null_b', a: { minX: 1, maxX: 3, minY: 2, maxY: 4 }, b: null, expected: false, note: 'Missing right bounds (null) must return false' },
  { id: 'vl3a_14_both_null', a: null, b: null, expected: false, note: 'Both bounds null must return false' },
]);

export const VL3B_ABOVE_TEACHING_SPECS: readonly BoundsRelationExampleSpec[] = Object.freeze([
  { id: 'vl3b_01_strict_above_gap', a: { minX: 2, maxX: 5, minY: 1, maxY: 3 }, b: { minX: 2, maxX: 5, minY: 6, maxY: 9 }, expected: true, note: 'Strict above with gap (3 < 6)' },
  { id: 'vl3b_02_strict_above_adj', a: { minX: 7, maxX: 10, minY: 0, maxY: 4 }, b: { minX: 1, maxX: 4, minY: 5, maxY: 8 }, expected: true, note: 'Strict above tight boundary (4 < 5), horizontal stagger' },
  { id: 'vl3b_03_strict_above_right_to_left', a: { minX: 10, maxX: 12, minY: 2, maxY: 2 }, b: { minX: 0, maxX: 3, minY: 3, maxY: 7 }, expected: true, note: 'Single-row box strictly above lower-left box (2 < 3)' },
  { id: 'vl3b_04_strict_above_tall', a: { minX: 0, maxX: 2, minY: 1, maxY: 5 }, b: { minX: 8, maxX: 11, minY: 9, maxY: 13 }, expected: true, note: 'Tall top-left box above bottom-right box (5 < 9)' },
  { id: 'vl3b_05_reversed_below', a: { minX: 2, maxX: 5, minY: 8, maxY: 11 }, b: { minX: 2, maxX: 5, minY: 1, maxY: 4 }, expected: false, note: 'Reversed: a is below b' },
  { id: 'vl3b_06_reversed_adj', a: { minX: 1, maxX: 4, minY: 5, maxY: 8 }, b: { minX: 7, maxX: 10, minY: 0, maxY: 4 }, expected: false, note: 'Reversed tight boundary: a is below b' },
  { id: 'vl3b_07_touching_y_edge', a: { minX: 2, maxX: 4, minY: 1, maxY: 5 }, b: { minX: 6, maxX: 8, minY: 5, maxY: 9 }, expected: false, note: 'Touching Y edge (maxY === minY === 5): defeats <= shortcut' },
  { id: 'vl3b_08_partial_y_overlap', a: { minX: 1, maxX: 3, minY: 1, maxY: 6 }, b: { minX: 6, maxX: 8, minY: 4, maxY: 9 }, expected: false, note: 'Partial Y overlap (minY 1 < 4, maxY 6 > 4): defeats minY < minY shortcut' },
  { id: 'vl3b_09_horizontal_pair_same_y', a: { minX: 1, maxX: 3, minY: 3, maxY: 7 }, b: { minX: 6, maxX: 9, minY: 3, maxY: 7 }, expected: false, note: 'Horizontal pair with identical Y: defeats left_of confusion' },
  { id: 'vl3b_10_nested_y_a_in_b', a: { minX: 1, maxX: 3, minY: 4, maxY: 6 }, b: { minX: 5, maxX: 8, minY: 2, maxY: 9 }, expected: false, note: 'a Y-span nested inside b Y-span' },
  { id: 'vl3b_11_nested_y_b_in_a', a: { minX: 1, maxX: 3, minY: 2, maxY: 9 }, b: { minX: 5, maxX: 8, minY: 4, maxY: 6 }, expected: false, note: 'b Y-span nested inside a Y-span' },
  { id: 'vl3b_12_null_a', a: null, b: { minX: 2, maxX: 4, minY: 5, maxY: 8 }, expected: false, note: 'Missing upper bounds (null) must return false' },
  { id: 'vl3b_13_null_b', a: { minX: 2, maxX: 4, minY: 1, maxY: 3 }, b: null, expected: false, note: 'Missing lower bounds (null) must return false' },
  { id: 'vl3b_14_both_null', a: null, b: null, expected: false, note: 'Both bounds null must return false' },
]);

export function buildBoundsRelationTrainingExamples(
  specs: readonly BoundsRelationExampleSpec[],
): TrainingExample<BoundsRecord | null, BoundsRecord | null, boolean>[] {
  return specs.map((s) => ({
    id: s.id,
    observation: s.a,
    query: s.b,
    expected: s.expected,
    note: s.note,
  }));
}

export function buildPartialGroupsTrainingExamples(
  specs: readonly MultiMarkSceneSpec[],
): TrainingExample<GrayscaleImage, null, readonly (readonly PixelCoord[])[]>[] {
  return specs.map((spec) => {
    const rendered = renderMultiMarkScene(spec);
    const filledKeys = new Set(
      rendered.expectedFilledGroups.map((g) => g.map((c) => `${c.x},${c.y}`).sort().join(';')),
    );
    const partialGroups = rendered.expectedGroups.filter(
      (g) => !filledKeys.has(g.map((c) => `${c.x},${c.y}`).sort().join(';')),
    );
    return {
      id: spec.id,
      observation: rendered.image,
      query: null,
      expected: partialGroups,
      note: spec.note,
    };
  });
}

/** VL3d teaching scenes (10 compact scenes, <= 24 fg px): is filled rect strictly left of non-filled mark? */
export const VL3D_FILLED_LEFT_OF_PARTIAL_TEACHING_SPECS: readonly Vl3SceneBoolSpec[] = Object.freeze([
  {
    spec: {
      id: 'vl3d_train_01_filled_left_of_hollow',
      width: 14,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'rect', x0: 1, y0: 4, x1: 3, y1: 6 },
        { kind: 'hollow_frame', x0: 7, y0: 3, x1: 10, y1: 6 },
      ],
      note: '3x3 filled rect [1..3] strictly left of 4x4 hollow frame [7..10] -> true',
    },
    expectedFilledLeftOfPartial: true,
  },
  {
    spec: {
      id: 'vl3d_train_02_filled_right_of_hollow',
      width: 14,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'hollow_frame', x0: 1, y0: 3, x1: 4, y1: 6 },
        { kind: 'rect', x0: 8, y0: 4, x1: 10, y1: 6 },
      ],
      note: 'Swapped: 4x4 hollow frame [1..4] left of 3x3 filled rect [8..10] -> false',
    },
    expectedFilledLeftOfPartial: false,
  },
  {
    spec: {
      id: 'vl3d_train_03_filled_left_of_lshape',
      width: 14,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'rect', x0: 1, y0: 2, x1: 2, y1: 5 },
        { kind: 'l_shape', x0: 6, y0: 4, x1: 9, y1: 8 },
      ],
      note: '2x4 filled rect [1..2] strictly left of L-shape [6..9] -> true',
    },
    expectedFilledLeftOfPartial: true,
  },
  {
    spec: {
      id: 'vl3d_train_04_filled_left_of_ubend',
      width: 14,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'rect', x0: 1, y0: 6, x1: 3, y1: 7 },
        { kind: 'u_shape', x0: 7, y0: 2, x1: 10, y1: 5 },
      ],
      note: 'Bottom-left 3x2 filled rect [1..3] strictly left of top-right U-bend [7..10] -> true',
    },
    expectedFilledLeftOfPartial: true,
  },
  {
    spec: {
      id: 'vl3d_train_05_vertical_stack_same_x',
      width: 12,
      height: 14,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'rect', x0: 3, y0: 1, x1: 6, y1: 2 },
        { kind: 'hollow_frame', x0: 3, y0: 6, x1: 6, y1: 9 },
      ],
      note: 'Vertical stack with identical X [3..6]: above is true but left_of is false',
    },
    expectedFilledLeftOfPartial: false,
  },
  {
    spec: {
      id: 'vl3d_train_06_partial_x_overlap',
      width: 14,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'rect', x0: 2, y0: 1, x1: 5, y1: 2 },
        { kind: 'hollow_frame', x0: 4, y0: 5, x1: 7, y1: 8 },
      ],
      note: 'Partial X overlap ([2..5] vs [4..7]): defeats minX-only shortcut -> false',
    },
    expectedFilledLeftOfPartial: false,
  },
  {
    spec: {
      id: 'vl3d_train_07_touching_x_column',
      width: 14,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'rect', x0: 2, y0: 1, x1: 4, y1: 2 },
        { kind: 'hollow_frame', x0: 4, y0: 5, x1: 7, y1: 8 },
      ],
      note: 'Touching X column (maxX 4 === minX 4): defeats <= shortcut -> false',
    },
    expectedFilledLeftOfPartial: false,
  },
  {
    spec: {
      id: 'vl3d_train_08_single_filled_only',
      width: 12,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [{ kind: 'rect', x0: 2, y0: 3, x1: 4, y1: 5 }],
      note: 'Only a filled rect (no partial group) -> false (guards empty partial list)',
    },
    expectedFilledLeftOfPartial: false,
  },
  {
    spec: {
      id: 'vl3d_train_09_single_hollow_only',
      width: 12,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [{ kind: 'hollow_frame', x0: 3, y0: 3, x1: 6, y1: 6 }],
      note: 'Only a hollow frame (no filled group) -> false (guards empty filled list)',
    },
    expectedFilledLeftOfPartial: false,
  },
  {
    spec: {
      id: 'vl3d_train_10_empty',
      width: 12,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [],
      note: 'Empty 12x12 image -> false (guards both empty group lists)',
    },
    expectedFilledLeftOfPartial: false,
  },
]);

export function buildVl3dTrainingExamples(
  specs: readonly Vl3SceneBoolSpec[],
): TrainingExample<GrayscaleImage, null, boolean>[] {
  return specs.map((item) => {
    const rendered = renderMultiMarkScene(item.spec);
    return {
      id: item.spec.id,
      observation: rendered.image,
      query: null,
      expected: item.expectedFilledLeftOfPartial,
      note: item.spec.note,
    };
  });
}

/** 8 changed-image visible development probes for acquired VL3d (`VL3_FILLED_LEFT_OF_PARTIAL`). */
export const VL3D_DEV_PROBES: readonly Vl3SceneBoolSpec[] = Object.freeze([
  {
    spec: {
      id: 'vl3d_probe_01_filled_top_left_hollow_bot_right',
      width: 16,
      height: 14,
      polarity: 'dark_on_light',
      bgIntensity: 234,
      fgIntensity: 34,
      shapes: [
        { kind: 'rect', x0: 1, y0: 1, x1: 3, y1: 3 },
        { kind: 'hollow_frame', x0: 9, y0: 8, x1: 12, y1: 11 },
      ],
      note: 'Changed contrast & diagonal placement: top-left 3x3 filled [1..3] left of bottom-right 4x4 hollow [9..12] -> true',
    },
    expectedFilledLeftOfPartial: true,
  },
  {
    spec: {
      id: 'vl3d_probe_02_filled_bot_left_notched_top_right',
      width: 16,
      height: 14,
      polarity: 'dark_on_light',
      bgIntensity: 228,
      fgIntensity: 42,
      shapes: [
        { kind: 'rect', x0: 2, y0: 9, x1: 4, y1: 10 },
        { kind: 'notched_rect', x0: 8, y0: 2, x1: 10, y1: 4 },
      ],
      note: 'Bottom-left 3x2 filled [2..4] left of top-right notched rect [8..10] -> true',
    },
    expectedFilledLeftOfPartial: true,
  },
  {
    spec: {
      id: 'vl3d_probe_03_hollow_left_filled_right_diag',
      width: 16,
      height: 14,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'hollow_frame', x0: 2, y0: 2, x1: 5, y1: 5 },
        { kind: 'rect', x0: 7, y0: 8, x1: 9, y1: 10 },
      ],
      note: 'Hollow frame [2..5] left of filled rect [7..9] -> false',
    },
    expectedFilledLeftOfPartial: false,
  },
  {
    spec: {
      id: 'vl3d_probe_04_tight_zero_gap_strict_left',
      width: 14,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'rect', x0: 2, y0: 2, x1: 4, y1: 3 },
        { kind: 'l_shape', x0: 5, y0: 6, x1: 8, y1: 9 },
      ],
      note: 'Tight strict boundary (maxX 4 < minX 5, vertically separated so 2 groups) -> true',
    },
    expectedFilledLeftOfPartial: true,
  },
  {
    spec: {
      id: 'vl3d_probe_05_x_nested_under_hollow',
      width: 16,
      height: 14,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'hollow_frame', x0: 2, y0: 1, x1: 7, y1: 4 },
        { kind: 'rect', x0: 4, y0: 7, x1: 5, y1: 8 },
      ],
      note: 'Filled rect X=[4..5] nested inside hollow frame X=[2..7] -> false',
    },
    expectedFilledLeftOfPartial: false,
  },
  {
    spec: {
      id: 'vl3d_probe_06_ubend_left_filled_right',
      width: 16,
      height: 14,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'u_shape', x0: 1, y0: 4, x1: 4, y1: 7 },
        { kind: 'rect', x0: 9, y0: 4, x1: 11, y1: 6 },
      ],
      note: 'U-bend [1..4] left of filled rect [9..11] -> false',
    },
    expectedFilledLeftOfPartial: false,
  },
  {
    spec: {
      id: 'vl3d_probe_07_two_partials_no_filled',
      width: 14,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'hollow_frame', x0: 1, y0: 2, x1: 4, y1: 5 },
        { kind: 'l_shape', x0: 8, y0: 5, x1: 11, y1: 8 },
      ],
      note: 'Two partial marks, 0 filled rects -> false',
    },
    expectedFilledLeftOfPartial: false,
  },
  {
    spec: {
      id: 'vl3d_probe_08_two_filled_no_partial',
      width: 14,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'rect', x0: 1, y0: 2, x1: 3, y1: 4 },
        { kind: 'rect', x0: 8, y0: 6, x1: 10, y1: 8 },
      ],
      note: 'Two filled rects, 0 partial marks -> false',
    },
    expectedFilledLeftOfPartial: false,
  },
]);

/** Honest VL3d failure & limitation probes (multi-group head ambiguity, polarity reversal, step budget). */
export const VL3D_HONEST_FAILURE_PROBES: readonly MultiMarkSceneSpec[] = Object.freeze([
  {
    id: 'vl3_fail_01_multi_filled_order_ambiguity',
    width: 16,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 1, y0: 4, x1: 2, y1: 5 },
      { kind: 'hollow_frame', x0: 5, y0: 3, x1: 8, y1: 6 },
      { kind: 'rect', x0: 11, y0: 4, x1: 12, y1: 5 },
    ],
    note: 'Quantifier/order limitation: TWO filled rects flank a hollow frame (one left, one right). `list_head_group` inspects only the first group in arbitrary partition order rather than quantifying across all filled groups.',
  },
  {
    id: 'vl3_fail_02_light_on_dark_contrast',
    width: 8,
    height: 7,
    polarity: 'light_on_dark',
    shapes: [
      { kind: 'rect', x0: 1, y0: 2, x1: 2, y1: 3 },
      { kind: 'hollow_frame', x0: 4, y0: 2, x1: 6, y1: 4 },
    ],
    note: 'Out-of-scope contrast reversal (8x7 `light_on_dark`): intended light filled rect [1..2] is strictly left of light hollow frame [4..6] (true), but dark-mark VL1_MASK_1 selects the 44 dark background pixels (43px surround + 1px dark hole at (5,3)), returning false.',
  },
  {
    id: 'vl3_fail_03_dense_step_budget_limit',
    width: 24,
    height: 24,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 1, y0: 1, x1: 10, y1: 9 },
      { kind: 'rect', x0: 13, y0: 12, x1: 22, y1: 20 },
    ],
    note: 'Algorithmic scaling limit: 180 foreground pixels exceed DEFAULT_EXECUTION_BUDGET.maxSteps (120,000), cleanly returning STEP_BUDGET_EXCEEDED.',
  },
]);

/**
 * Component B (`VL3e`) scenes: raw pixels -> acquired VL2/VL3 visual procedures
 * -> unchanged `UniversalECN` (`SpatialGeoPack`, Z3 `QF_LRA`) symbolic composition.
 * All scenes keep total foreground pixels <= 28 so single-pass `VL2_GROUP_8`
 * executes well inside `DEFAULT_EXECUTION_BUDGET.maxSteps = 120_000`.
 */
export const VL3E_SYMBOLIC_CHAIN_SCENES: readonly Vl3SymbolicChainSceneSpec[] = Object.freeze([
  {
    id: 'vl3e_pos_01_five_rects_4hop',
    category: 'positive_multihop_chain',
    scene: {
      id: 'vl3e_pos_01_five_rects_4hop',
      width: 20,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'rect', x0: 1, y0: 4, x1: 2, y1: 5 },
        { kind: 'rect', x0: 5, y0: 4, x1: 6, y1: 5 },
        { kind: 'rect', x0: 9, y0: 4, x1: 10, y1: 5 },
        { kind: 'rect', x0: 13, y0: 4, x1: 14, y1: 5 },
        { kind: 'rect', x0: 17, y0: 4, x1: 18, y1: 5 },
      ],
      note: '5 row-aligned disjoint marks forming a clean 4-hop left_of practice chain (20 px, zero incidental above premises)',
    },
    queryMode: 'leftmost_to_rightmost',
    expectedOutcome: 'SOLVED-valid',
    note: 'Clean 4-hop practice scene (genuine cold wall for 1-axiom foundation `solveCold`); climber retains general 4-hop `left_of` composite without incidental `above` distractors',
  },
  {
    id: 'vl3e_pos_02_five_mixed_shapes_4hop',
    category: 'positive_multihop_chain',
    scene: {
      id: 'vl3e_pos_02_five_mixed_shapes_4hop',
      width: 22,
      height: 12,
      polarity: 'dark_on_light',
      bgIntensity: 232,
      fgIntensity: 36,
      shapes: [
        { kind: 'rect', x0: 1, y0: 3, x1: 2, y1: 4 },
        { kind: 'l_shape', x0: 5, y0: 2, x1: 7, y1: 4 },
        { kind: 'rect', x0: 10, y0: 6, x1: 11, y1: 7 },
        { kind: 'u_shape', x0: 13, y0: 2, x1: 15, y1: 4 },
        { kind: 'hollow_frame', x0: 18, y0: 5, x1: 20, y1: 7 },
      ],
      note: 'Mixed-shape 4-hop chain (filled rect -> L-shape -> rect -> U-bend -> hollow frame, 28 px)',
    },
    queryMode: 'leftmost_to_rightmost',
    expectedOutcome: 'SOLVED-valid',
    note: 'Mixed shapes all grouped & measured by acquired VL1/VL2/VL3 procedures, then solved via retained symbolic rule',
  },
  {
    id: 'vl3e_pos_03_five_chain_plus_vertical_distractor',
    category: 'positive_multihop_chain',
    scene: {
      id: 'vl3e_pos_03_five_chain_plus_vertical_distractor',
      width: 20,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'rect', x0: 1, y0: 2, x1: 2, y1: 3 },
        { kind: 'rect', x0: 5, y0: 5, x1: 6, y1: 6 },
        { kind: 'rect', x0: 9, y0: 1, x1: 10, y1: 2 },
        { kind: 'rect', x0: 13, y0: 5, x1: 14, y1: 6 },
        { kind: 'rect', x0: 17, y0: 2, x1: 18, y1: 3 },
        { kind: 'rect', x0: 9, y0: 8, x1: 10, y1: 9 },
      ],
      note: '5-mark horizontal chain plus a 6th mark directly below mark 3 (adds acquired `above` distractor premise, 24 px)',
    },
    queryMode: 'leftmost_to_rightmost',
    expectedOutcome: 'SOLVED-valid',
    note: 'Acquired `above` distractor premise coexists with 4-hop `left_of` chain without breaking symbolic reuse',
  },
  {
    id: 'vl3e_pos_04_six_mark_5hop_composition',
    category: 'positive_multihop_chain',
    scene: {
      id: 'vl3e_pos_04_six_mark_5hop_composition',
      width: 14,
      height: 12,
      polarity: 'dark_on_light',
      bgIntensity: 226,
      fgIntensity: 38,
      shapes: [
        { kind: 'rect', x0: 1, y0: 2, x1: 2, y1: 3 },
        { kind: 'rect', x0: 3, y0: 7, x1: 4, y1: 8 },
        { kind: 'rect', x0: 5, y0: 2, x1: 6, y1: 3 },
        { kind: 'rect', x0: 7, y0: 7, x1: 8, y1: 8 },
        { kind: 'rect', x0: 9, y0: 2, x1: 10, y1: 3 },
        { kind: 'rect', x0: 11, y0: 7, x1: 12, y1: 8 },
      ],
      note: '6-mark (5-hop!) tight zero-gap staggered columns ([1..2]..[11..12], 24 px): longer than 4-hop training chain',
    },
    queryMode: 'leftmost_to_rightmost',
    expectedOutcome: 'SOLVED-valid',
    note: 'Longer-chain composition probe: requires composing the retained 4-hop rule with the 2-hop foundation axiom in `solveCold` (`SOLVED-composed`)',
  },
  {
    id: 'vl3e_neg_01_reversed_4hop_query',
    category: 'negative_refutation',
    scene: {
      id: 'vl3e_neg_01_reversed_4hop_query',
      width: 20,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'rect', x0: 1, y0: 2, x1: 2, y1: 3 },
        { kind: 'rect', x0: 5, y0: 5, x1: 6, y1: 6 },
        { kind: 'rect', x0: 9, y0: 2, x1: 10, y1: 3 },
        { kind: 'rect', x0: 13, y0: 5, x1: 14, y1: 6 },
        { kind: 'rect', x0: 17, y0: 2, x1: 18, y1: 3 },
      ],
      note: '5-mark chain queried in the REVERSED direction `left_of(rightmost, leftmost)` -> must be rejected with Z3 countermodel',
    },
    queryMode: 'rightmost_to_leftmost',
    expectedOutcome: 'REJECTED-invalid',
    note: 'Soundness check: reversed spatial query is rejected by Z3 with an explicit countermodel',
  },
  {
    id: 'vl3e_neg_02_overlapping_x_not_left',
    category: 'negative_refutation',
    scene: {
      id: 'vl3e_neg_02_overlapping_x_not_left',
      width: 16,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'rect', x0: 1, y0: 1, x1: 10, y1: 1 },
        { kind: 'rect', x0: 2, y0: 4, x1: 3, y1: 5 },
        { kind: 'rect', x0: 5, y0: 7, x1: 6, y1: 8 },
        { kind: 'rect', x0: 8, y0: 4, x1: 9, y1: 5 },
        { kind: 'rect', x0: 9, y0: 10, x1: 14, y1: 10 },
      ],
      note: 'Wide top bar g0 [1..10] overlaps g4 [9..14] in X while inner marks g1->g2->g3 form a partial left_of subchain (28 px): leftmost->rightmost left_of(g0, g4) is unentailed',
    },
    queryMode: 'leftmost_to_rightmost',
    expectedOutcome: 'REJECTED-invalid',
    note: 'Soundness check: overlapping X extents omit left_of edges from g0, so Z3 returns a rational countermodel for left_of(g0, g4)',
  },
  {
    id: 'vl3e_ambig_01_mark_inside_hollow_frame_2d',
    category: 'monocular_2d_3d_ambiguity',
    scene: {
      id: 'vl3e_ambig_01_mark_inside_hollow_frame_2d',
      width: 12,
      height: 12,
      polarity: 'dark_on_light',
      shapes: [
        { kind: 'hollow_frame', x0: 2, y0: 2, x1: 8, y1: 8 },
        { kind: 'rect', x0: 5, y0: 5, x1: 6, y1: 6 },
      ],
      note: '2x2 filled mark inside the interior opening of a 7x7 hollow frame (28 px, 2 separate groups): 2D bounds satisfy covers_xy(outer, inner), but monocular 2D observations do NOT entail inside_3d or occludes',
    },
    queryMode: 'monocular_3d_probes',
    expectedOutcome: 'REJECTED-invalid',
    note: 'Monocular 2D != 3D epistemic check: SpatialGeoPack Z3 produces countermodels for both inside_3d(inner, outer) and occludes(outer, inner) given only 2D covers_xy',
  },
]);

// ── VL4 Isolated Block Glyphs & Precursor Spatial-Distribution Curriculum ────
// Uses ONLY the existing `vl3-floor-v1` (40 elementary ops — ZERO new primitives,
// zero OCR, zero stored glyph bitmaps, zero per-letter ops or glyph templates).

export type Vl4GlyphClass = 'I' | 'O' | 'L' | 'MIRROR_L';

export type Vl4ShapeKind =
  | Vl4GlyphClass
  | 'empty'
  | 'GAMMA'
  | 'U'
  | 'PLUS'
  | 'C'
  | 'TWO_GLYPHS_L_O';

export interface Vl4GlyphSceneSpec {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly glyph: Vl4ShapeKind;
  readonly polarity: 'dark_on_light' | 'light_on_dark';
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly bgIntensity?: number;
  readonly fgIntensity?: number;
  readonly note: string;
}

export interface RenderedVl4GlyphScene {
  readonly spec: Vl4GlyphSceneSpec;
  readonly image: GrayscaleImage;
  readonly coords: readonly PixelCoord[];
  readonly bounds: BoundsRecord | null;
  readonly pixelCount: number;
  readonly occupancy: number;
  readonly meanX: number;
  readonly boxMidX: number;
  readonly horizOffset: number;
}

export function renderVl4GlyphScene(spec: Vl4GlyphSceneSpec): RenderedVl4GlyphScene {
  const { width, height, x0, y0, x1, y1 } = spec;
  const pixels = new Uint8Array(width * height);
  const bg = spec.bgIntensity ?? (spec.polarity === 'dark_on_light' ? 240 : 22);
  const fg = spec.fgIntensity ?? (spec.polarity === 'dark_on_light' ? 24 : 234);
  pixels.fill(bg);

  const fgSet = new Set<string>();
  const mark = (x: number, y: number): void => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    pixels[y * width + x] = fg;
    fgSet.add(`${x},${y}`);
  };

  switch (spec.glyph) {
    case 'empty':
      break;
    case 'I':
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) mark(x, y);
      }
      break;
    case 'O':
      for (let x = x0; x <= x1; x++) {
        mark(x, y0);
        mark(x, y1);
      }
      for (let y = y0; y <= y1; y++) {
        mark(x0, y);
        mark(x1, y);
      }
      break;
    case 'L':
      for (let y = y0; y <= y1; y++) mark(x0, y);
      for (let x = x0; x <= x1; x++) mark(x, y1);
      break;
    case 'MIRROR_L':
      for (let y = y0; y <= y1; y++) mark(x1, y);
      for (let x = x0; x <= x1; x++) mark(x, y1);
      break;
    case 'GAMMA':
      for (let y = y0; y <= y1; y++) mark(x0, y);
      for (let x = x0; x <= x1; x++) mark(x, y0);
      break;
    case 'U':
      for (let y = y0; y <= y1; y++) {
        mark(x0, y);
        mark(x1, y);
      }
      for (let x = x0; x <= x1; x++) mark(x, y1);
      break;
    case 'PLUS': {
      const mx = Math.floor((x0 + x1) / 2);
      const my = Math.floor((y0 + y1) / 2);
      for (let x = x0; x <= x1; x++) mark(x, my);
      for (let y = y0; y <= y1; y++) mark(mx, y);
      break;
    }
    case 'C':
      for (let y = y0; y <= y1; y++) mark(x0, y);
      for (let x = x0; x <= x1; x++) {
        mark(x, y0);
        mark(x, y1);
      }
      break;
    case 'TWO_GLYPHS_L_O': {
      // Unsegmented two-glyph scene: L on left + O on right (VL5 handoff frontier)
      for (let y = y0; y <= y1; y++) mark(x0, y);
      for (let x = x0; x <= x0 + 3; x++) mark(x, y1);
      const ox0 = x0 + 6;
      const ox1 = Math.min(width - 2, ox0 + 4);
      for (let x = ox0; x <= ox1; x++) {
        mark(x, y0);
        mark(x, y1);
      }
      for (let y = y0; y <= y1; y++) {
        mark(ox0, y);
        mark(ox1, y);
      }
      break;
    }
  }

  const coords: PixelCoord[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let sumX = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (fgSet.has(`${x},${y}`)) {
        coords.push({ x, y });
        sumX += x;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const bounds: BoundsRecord | null = coords.length > 0 ? { minX, maxX, minY, maxY } : null;
  const area = bounds ? (bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1) : 0;
  const occupancy = area > 0 ? coords.length / area : 0;
  const meanX = coords.length > 0 ? sumX / coords.length : 0;
  const boxMidX = bounds ? (bounds.minX + bounds.maxX) / 2 : 0;
  const horizOffset = coords.length > 0 ? meanX - boxMidX : 0;

  return {
    spec,
    image: { width, height, pixels },
    coords,
    bounds,
    pixelCount: coords.length,
    occupancy,
    meanX,
    boxMidX,
    horizOffset,
  };
}

export const VL4_GLYPH_WORKSHEETS: readonly CurriculumWorksheet[] = Object.freeze([
  {
    rungId: 'VL4a',
    motivatingProblem:
      'Before attempting mirrored glyphs that tie on bounds and occupancy, learn to compute the mean horizontal coordinate of dark foreground pixels (0 on empty images) using ONLY existing `vl3-floor-v1` operations (zero new primitives, zero new constants).',
    prerequisiteRungs: ['VL1a (dark pixel mask)', 'vl3-floor-v1 (zero new primitives)'],
    targetReturnType: 'num',
    wantedCapability:
      'Acquire `(img: image) -> num` returning `div(sum(map(VL1_MASK(img), coord_x)), list_len_coord(VL1_MASK(img)))`, guarded `0` on empty.',
    shortcutCounterexample:
      'Asymmetric 3-pixel to 5-pixel clusters where meanX differs from `minX`, `maxX`, and box midpoint defeat bounding-box shortcuts; empty image requires empty-list guard.',
    downstreamConsumer: 'VL4b (`left_mass_dist`) and VL4c (`right_mass_dist`).',
  },
  {
    rungId: 'VL4b',
    motivatingProblem:
      'Measure how far the horizontal ink center-of-mass sits from the left edge of the bounding box (`meanX - minX`, 0 on empty images) — translation-invariant across image positions.',
    prerequisiteRungs: ['VL1b (mark bounds)', 'VL4a (mean X)', 'vl3-floor-v1 (zero new primitives)'],
    targetReturnType: 'num',
    wantedCapability:
      'Acquire `(img: image) -> num` returning `sub(call[VL4_MEAN_X](img), bounds_min_x(call[VL1_BOUNDS](img)))`, guarded `0` on empty.',
    shortcutCounterexample:
      'Shifted asymmetric clusters with different `minX` defeat absolute `meanX` and box-width shortcuts; empty image requires null-bounds guard.',
    downstreamConsumer: 'VL4d isolated block glyph discriminators (`L`, `MIRROR_L`, `O`).',
  },
  {
    rungId: 'VL4c',
    motivatingProblem:
      'Measure how far the horizontal ink center-of-mass sits from the right edge of the bounding box (`maxX - meanX`, 0 on empty images) so left-vs-right balance can be compared directly without needing a division-by-2 constant.',
    prerequisiteRungs: ['VL1b (mark bounds)', 'VL4a (mean X)', 'vl3-floor-v1 (zero new primitives)'],
    targetReturnType: 'num',
    wantedCapability:
      'Acquire `(img: image) -> num` returning `sub(bounds_max_x(call[VL1_BOUNDS](img)), call[VL4_MEAN_X](img))`, guarded `0` on empty.',
    shortcutCounterexample:
      'Left-heavy vs right-heavy mirror pairs have swapped `left_mass_dist` and `right_mass_dist`, preventing reuse of VL4b.',
    downstreamConsumer: 'VL4d isolated block glyph discriminators (`L`, `MIRROR_L`, `O`).',
  },
  {
    rungId: 'VL4d',
    motivatingProblem:
      'Distinguish four isolated block glyphs (`I`, `O`, `L`, and mirrored `MIRROR_L`) across varied positions and sizes using common candidate machinery across all four classes, where `L` and `MIRROR_L` share identical bounding boxes, ink counts, and occupancy, `6x6 O` ties `3x3 L`/`MIRROR_L` on occupancy (`5/9`), and pixel counts interleave across classes.',
    prerequisiteRungs: ['VL1b', 'VL2b (is_filled)', 'VL4b (left_mass_dist)', 'VL4c (right_mass_dist)'],
    targetReturnType: 'bool',
    wantedCapability:
      'Acquire four reusable `(img: image) -> bool` discriminators (`VL4_IS_I`, `VL4_IS_L`, `VL4_IS_MIRROR_L`, `VL4_IS_O`) that return false on empty images, pass changed-position/size probes, and expose honest confusions on unsupported shapes (`GAMMA`, `U`, `PLUS`, `C`).',
    shortcutCounterexample:
      'Matched-bounds/matched-ink `L` vs `MIRROR_L` pairs defeat bounds, pixel-count, and occupancy shortcuts; matched-occupancy `6x6 O` vs `3x3 L` (`5/9`) and interleaved pixel counts (`4x4 O` 12px on 16x16 vs `9x9 L` 17px on 12x12) defeat occupancy and ink-count shortcuts for `O`; empty image requires empty guard.',
    downstreamConsumer: 'Future VL5 multi-glyph string reading over segmented glyph regions.',
  },
]);

/**
 * Simple non-glyph spatial-distribution teaching scenes for precursor lessons
 * VL4a (`mean_x`), VL4b (`box_mid_x`), and VL4c (`horiz_offset`).
 * Deliberately uses simple pixel clusters / asymmetric bars — NOT glyphs!
 */
export const VL4_PRECURSOR_TEACHING_SPECS: readonly MultiMarkSceneSpec[] = Object.freeze([
  {
    id: 'vl4p_01_single_px_left',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [{ kind: 'single_pixel', x: 2, y: 4 }],
    note: 'Single pixel at x=2 -> meanX=2, midX=2, offset=0',
  },
  {
    id: 'vl4p_02_single_px_right',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [{ kind: 'single_pixel', x: 9, y: 7 }],
    note: 'Single pixel at x=9 -> meanX=9, midX=9, offset=0',
  },
  {
    id: 'vl4p_03_asym_left_cluster_a',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [
      {
        kind: 'coords',
        coords: [
          { x: 2, y: 3 },
          { x: 2, y: 4 },
          { x: 2, y: 5 },
          { x: 5, y: 4 },
        ],
      },
    ],
    note: 'Left-heavy 4px cluster in [2..5] -> meanX=2.75, midX=3.5, offset=-0.75',
  },
  {
    id: 'vl4p_04_asym_right_cluster_a',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [
      {
        kind: 'coords',
        coords: [
          { x: 2, y: 4 },
          { x: 5, y: 3 },
          { x: 5, y: 4 },
          { x: 5, y: 5 },
        ],
      },
    ],
    note: 'Right-heavy mirror of #3 in [2..5] -> meanX=4.25, midX=3.5, offset=+0.75',
  },
  {
    id: 'vl4p_05_asym_left_shifted',
    width: 14,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [
      {
        kind: 'coords',
        coords: [
          { x: 6, y: 2 },
          { x: 6, y: 3 },
          { x: 6, y: 4 },
          { x: 6, y: 5 },
          { x: 10, y: 5 },
        ],
      },
    ],
    note: 'Shifted left-heavy 5px cluster in [6..10] -> meanX=6.8, midX=8, offset=-1.2',
  },
  {
    id: 'vl4p_06_asym_right_shifted',
    width: 14,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [
      {
        kind: 'coords',
        coords: [
          { x: 6, y: 5 },
          { x: 10, y: 2 },
          { x: 10, y: 3 },
          { x: 10, y: 4 },
          { x: 10, y: 5 },
        ],
      },
    ],
    note: 'Shifted right-heavy 5px cluster in [6..10] -> meanX=9.2, midX=8, offset=+1.2',
  },
  {
    id: 'vl4p_07_sym_bar',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [{ kind: 'rect', x0: 3, y0: 5, x1: 8, y1: 6 }],
    note: 'Symmetric horizontal bar in [3..8] -> meanX=5.5, midX=5.5, offset=0',
  },
  {
    id: 'vl4p_08_sym_two_cols',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [
      { kind: 'rect', x0: 2, y0: 2, x1: 2, y1: 6 },
      { kind: 'rect', x0: 8, y0: 2, x1: 8, y1: 6 },
    ],
    note: 'Symmetric split columns at x=2 and x=8 -> meanX=5, midX=5, offset=0',
  },
  {
    id: 'vl4p_09_asym_triple',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [
      {
        kind: 'coords',
        coords: [
          { x: 1, y: 2 },
          { x: 1, y: 3 },
          { x: 4, y: 2 },
        ],
      },
    ],
    note: 'Asymmetric 3px cluster in [1..4] -> meanX=2, midX=2.5, offset=-0.5',
  },
  {
    id: 'vl4p_10_empty',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    shapes: [],
    note: 'Empty image -> meanX=0, midX=0, offset=0 (requires empty/null guard)',
  },
]);

export function buildVl4PrecursorExamples(
  specs: readonly MultiMarkSceneSpec[],
  metric: 'meanX' | 'leftMassDist' | 'rightMassDist',
): TrainingExample<GrayscaleImage, null, number>[] {
  return specs.map((spec) => {
    const rendered = renderMultiMarkScene(spec);
    const coords = rendered.expectedMask.coords;
    const b = rendered.expectedGlobalBounds;
    let sumX = 0;
    for (const c of coords) sumX += c.x;
    const meanX = coords.length > 0 ? sumX / coords.length : 0;
    const leftMassDist = b ? meanX - b.minX : 0;
    const rightMassDist = b ? b.maxX - meanX : 0;
    const expected =
      metric === 'meanX' ? meanX : metric === 'leftMassDist' ? leftMassDist : rightMassDist;
    return {
      id: spec.id,
      observation: rendered.image,
      query: null,
      expected,
      note: spec.note,
    };
  });
}

/**
 * 13 teaching scenes for the 4 isolated block glyphs (`I`, `O`, `L`, `MIRROR_L`) + empty.
 * Every `L` has an exact matched-bounds, matched-ink `MIRROR_L` twin; `6x6 O`
 * matches `3x3 L`/`MIRROR_L` on exact occupancy (`20/36 === 5/9`); and `4x4 O`
 * (12 px on 16x16) vs `9x9 L`/`MIRROR_L` (17 px on 12x12) interleaves pixel
 * counts and defeats `pixelCount >= img_width` shortcuts.
 */
export const VL4_GLYPH_TEACHING_SPECS: readonly Vl4GlyphSceneSpec[] = Object.freeze([
  // Class I (3 varied positions & sizes — includes wide 4x5 I matching O's width to defeat width shortcuts!)
  { id: 'vl4_tr_I_01', width: 14, height: 14, glyph: 'I', polarity: 'dark_on_light', x0: 5, y0: 2, x1: 6, y1: 7, note: '2x6 solid block I at (5,2)' },
  { id: 'vl4_tr_I_02', width: 14, height: 14, glyph: 'I', polarity: 'dark_on_light', x0: 2, y0: 5, x1: 5, y1: 9, note: '4x5 wide solid block I (same 4px width as 4x4 O; defeats half-width > 1 shortcut for O!)' },
  { id: 'vl4_tr_I_03', width: 16, height: 16, glyph: 'I', polarity: 'dark_on_light', x0: 9, y0: 3, x1: 10, y1: 11, note: '2x9 solid block I at (9,3)' },
  // Class O (3 varied positions & sizes: 6x6 20px = 5/9 occ, narrow 3x5 12px on 16x16 defeating width > 3 & pixelCount >= img_width, 5x5 16px on 18x18)
  { id: 'vl4_tr_O_01', width: 14, height: 14, glyph: 'O', polarity: 'dark_on_light', x0: 2, y0: 2, x1: 7, y1: 7, note: '6x6 hollow O (20/36 = 5/9 occupancy, ties 3x3 L and MIRROR_L!)' },
  { id: 'vl4_tr_O_02', width: 16, height: 16, glyph: 'O', polarity: 'dark_on_light', x0: 6, y0: 4, x1: 8, y1: 8, note: '3x5 narrow hollow O (12 px < img_width 16 and half-width=1.0; defeats width > 3 and pixelCount >= img_width shortcuts!)' },
  { id: 'vl4_tr_O_03', width: 18, height: 18, glyph: 'O', polarity: 'dark_on_light', x0: 4, y0: 6, x1: 8, y1: 10, note: '5x5 hollow O (16 px < img_width 18)' },
  // Class L (3 varied positions & sizes: 3x3 5px = 5/9 occ, 4x5 8px, 9x9 17px on 12x12)
  { id: 'vl4_tr_L_01', width: 14, height: 14, glyph: 'L', polarity: 'dark_on_light', x0: 4, y0: 4, x1: 6, y1: 6, note: '3x3 block L (5/9 occupancy, matched twin of MIRROR_L_01 & ties O_01 occupancy)' },
  { id: 'vl4_tr_L_02', width: 14, height: 14, glyph: 'L', polarity: 'dark_on_light', x0: 2, y0: 3, x1: 5, y1: 7, note: '4x5 block L (8/20 occupancy, matched twin of MIRROR_L_02)' },
  { id: 'vl4_tr_L_03', width: 12, height: 12, glyph: 'L', polarity: 'dark_on_light', x0: 1, y0: 1, x1: 9, y1: 9, note: '9x9 block L (17 px > img_width 12 and > 4x4/5x5 O, matched twin of MIRROR_L_03)' },
  // Class MIRROR_L (3 exact matched-bounds, matched-ink twins of L_01..L_03!)
  { id: 'vl4_tr_ML_01', width: 14, height: 14, glyph: 'MIRROR_L', polarity: 'dark_on_light', x0: 4, y0: 4, x1: 6, y1: 6, note: '3x3 mirrored L (IDENTICAL bounds [4..6]x[4..6], 5 px, 5/9 occupancy as L_01)' },
  { id: 'vl4_tr_ML_02', width: 14, height: 14, glyph: 'MIRROR_L', polarity: 'dark_on_light', x0: 2, y0: 3, x1: 5, y1: 7, note: '4x5 mirrored L (IDENTICAL bounds [2..5]x[3..7], 8 px, 8/20 occupancy as L_02)' },
  { id: 'vl4_tr_ML_03', width: 12, height: 12, glyph: 'MIRROR_L', polarity: 'dark_on_light', x0: 1, y0: 1, x1: 9, y1: 9, note: '9x9 mirrored L (IDENTICAL bounds [1..9]x[1..9], 17 px as L_03)' },
  // Empty image (false for all 4 glyph classes)
  { id: 'vl4_tr_empty', width: 12, height: 12, glyph: 'empty', polarity: 'dark_on_light', x0: 0, y0: 0, x1: 0, y1: 0, note: 'Empty image -> false for all 4 glyph discriminators' },
]);

export function buildVl4GlyphTrainingExamples(
  specs: readonly Vl4GlyphSceneSpec[],
  targetClass: Vl4GlyphClass,
): TrainingExample<GrayscaleImage, null, boolean>[] {
  return specs.map((spec) => {
    const rendered = renderVl4GlyphScene(spec);
    return {
      id: spec.id,
      observation: rendered.image,
      query: null,
      expected: spec.glyph === targetClass,
      note: spec.note,
    };
  });
}

/**
 * 17 changed-position, changed-size, and changed-contrast development probes
 * (4 per glyph class including matched L/MIRROR_L twins + 1 empty rejection probe).
 */
export const VL4_GLYPH_DEV_PROBES: readonly Vl4GlyphSceneSpec[] = Object.freeze([
  // 4 unseen I probes
  { id: 'vl4_pr_I_01', width: 16, height: 16, glyph: 'I', polarity: 'dark_on_light', x0: 1, y0: 1, x1: 2, y1: 6, bgIntensity: 232, fgIntensity: 36, note: 'Top-left 2x6 I (changed contrast)' },
  { id: 'vl4_pr_I_02', width: 20, height: 20, glyph: 'I', polarity: 'dark_on_light', x0: 12, y0: 7, x1: 15, y1: 15, note: 'Bottom-right 4x9 I on 20x20 grid' },
  { id: 'vl4_pr_I_03', width: 16, height: 16, glyph: 'I', polarity: 'dark_on_light', x0: 7, y0: 3, x1: 7, y1: 12, note: '1px-thin vertical 1x10 I' },
  { id: 'vl4_pr_I_04', width: 18, height: 16, glyph: 'I', polarity: 'dark_on_light', x0: 4, y0: 9, x1: 6, y1: 13, note: 'Compact 3x5 I' },
  // 4 unseen O probes
  { id: 'vl4_pr_O_01', width: 16, height: 16, glyph: 'O', polarity: 'dark_on_light', x0: 8, y0: 2, x1: 13, y1: 9, bgIntensity: 228, fgIntensity: 40, note: 'Top-right 6x8 O (changed contrast)' },
  { id: 'vl4_pr_O_02', width: 20, height: 20, glyph: 'O', polarity: 'dark_on_light', x0: 2, y0: 10, x1: 9, y1: 17, note: 'Large 8x8 O on 20x20 grid' },
  { id: 'vl4_pr_O_03', width: 16, height: 16, glyph: 'O', polarity: 'dark_on_light', x0: 5, y0: 5, x1: 7, y1: 8, note: 'Small 3x4 O' },
  { id: 'vl4_pr_O_04', width: 18, height: 18, glyph: 'O', polarity: 'dark_on_light', x0: 10, y0: 9, x1: 16, y1: 14, note: 'Wide 7x6 O' },
  // 4 unseen L probes (matched twins of ML_01..ML_04 below!)
  { id: 'vl4_pr_L_01', width: 16, height: 16, glyph: 'L', polarity: 'dark_on_light', x0: 9, y0: 7, x1: 12, y1: 12, bgIntensity: 230, fgIntensity: 38, note: 'Bottom-right 4x6 L (matched twin of ML_01)' },
  { id: 'vl4_pr_L_02', width: 20, height: 20, glyph: 'L', polarity: 'dark_on_light', x0: 3, y0: 2, x1: 8, y1: 9, note: 'Large 6x8 L on 20x20 grid (matched twin of ML_02)' },
  { id: 'vl4_pr_L_03', width: 16, height: 16, glyph: 'L', polarity: 'dark_on_light', x0: 1, y0: 8, x1: 5, y1: 12, note: 'Square 5x5 L (matched twin of ML_03)' },
  { id: 'vl4_pr_L_04', width: 18, height: 16, glyph: 'L', polarity: 'dark_on_light', x0: 11, y0: 2, x1: 13, y1: 6, note: 'Narrow 3x5 L (matched twin of ML_04)' },
  // 4 unseen MIRROR_L probes (EXACT matched bounds & ink counts as L_01..L_04!)
  { id: 'vl4_pr_ML_01', width: 16, height: 16, glyph: 'MIRROR_L', polarity: 'dark_on_light', x0: 9, y0: 7, x1: 12, y1: 12, bgIntensity: 230, fgIntensity: 38, note: 'Bottom-right 4x6 mirrored L (IDENTICAL bounds/ink as L_01)' },
  { id: 'vl4_pr_ML_02', width: 20, height: 20, glyph: 'MIRROR_L', polarity: 'dark_on_light', x0: 3, y0: 2, x1: 8, y1: 9, note: 'Large 6x8 mirrored L on 20x20 grid (IDENTICAL bounds/ink as L_02)' },
  { id: 'vl4_pr_ML_03', width: 16, height: 16, glyph: 'MIRROR_L', polarity: 'dark_on_light', x0: 1, y0: 8, x1: 5, y1: 12, note: 'Square 5x5 mirrored L (IDENTICAL bounds/ink as L_03)' },
  { id: 'vl4_pr_ML_04', width: 18, height: 16, glyph: 'MIRROR_L', polarity: 'dark_on_light', x0: 11, y0: 2, x1: 13, y1: 6, note: 'Narrow 3x5 mirrored L (IDENTICAL bounds/ink as L_04)' },
  // 1 unseen empty rejection probe
  { id: 'vl4_pr_empty_16', width: 16, height: 16, glyph: 'empty', polarity: 'dark_on_light', x0: 0, y0: 0, x1: 0, y1: 0, note: 'Empty 16x16 image -> all 4 glyph discriminators return false' },
]);

/**
 * 6 honest confusion & unsupported-input probes exposing the exact boundary of
 * occupancy + horizontal ink balance (VL4d):
 *   1. `GAMMA` (vertical flip of L) -> confused with L (lacks vertical balance)
 *   2. `U` (top-open frame) -> confused with O (lacks top-closure / vertical balance)
 *   3. `PLUS` (`+` cross) -> confused with O (lacks hole / loop topology)
 *   4. `C` (left-heavy open bracket) -> confused with L (lacks stroke-count / vertical balance)
 *   5. `light_on_dark` L -> contrast reversal breaks dark-mark VL1_MASK_1
 *   6. `TWO_GLYPHS_L_O` -> unsegmented multi-glyph image (VL5 handoff frontier)
 */
export const VL4_GLYPH_HONEST_FAILURE_PROBES: readonly Vl4GlyphSceneSpec[] = Object.freeze([
  { id: 'vl4_fail_01_confusable_gamma', width: 14, height: 14, glyph: 'GAMMA', polarity: 'dark_on_light', x0: 4, y0: 3, x1: 7, y1: 8, note: 'Vertical flip of L (GAMMA): left-heavy (horizOffset < 0), honestly confused as L because horizontal ink balance alone does not inspect vertical asymmetry' },
  { id: 'vl4_fail_02_confusable_U', width: 14, height: 14, glyph: 'U', polarity: 'dark_on_light', x0: 4, y0: 3, x1: 8, y1: 8, note: 'Top-open U: non-filled and horizontally symmetric (horizOffset === 0), honestly confused as O because horizontal balance alone does not test top closure' },
  { id: 'vl4_fail_03_confusable_plus', width: 15, height: 15, glyph: 'PLUS', polarity: 'dark_on_light', x0: 4, y0: 4, x1: 10, y1: 10, note: 'Symmetric plus cross (+): non-filled and horizontally symmetric (horizOffset === 0), honestly confused as O because no enclosed-loop/hole descriptor was learned yet' },
  { id: 'vl4_fail_04_confusable_C', width: 14, height: 14, glyph: 'C', polarity: 'dark_on_light', x0: 4, y0: 3, x1: 7, y1: 8, note: 'Left-heavy C: horizOffset < 0, honestly confused as L because horizontal balance alone does not distinguish 2-bar L from 3-bar C' },
  { id: 'vl4_fail_05_light_on_dark_L', width: 14, height: 14, glyph: 'L', polarity: 'light_on_dark', x0: 4, y0: 3, x1: 7, y1: 8, note: 'Out-of-scope contrast reversal (light-on-dark L): dark-mark VL1_MASK_1 selects the dark background instead of the light glyph' },
  { id: 'vl4_fail_06_two_glyphs_unsegmented', width: 18, height: 14, glyph: 'TWO_GLYPHS_L_O', polarity: 'dark_on_light', x0: 2, y0: 4, x1: 13, y1: 9, note: 'Multi-glyph image (L + O side-by-side without per-group segmentation): isolated-glyph classifiers operate on the whole image mask rather than per-group regions (VL5 frontier)' },
]);
