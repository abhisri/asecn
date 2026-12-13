/**
 * VL5 Short-Strings Visual Curriculum, Renderer, Pre-Teaching Splits &
 * Supplied Reference Comparator (`src/vision/learning/vl5StringCurriculum.ts`).
 *
 * All visual semantics stay strictly inside `src/vision/learning/` — zero
 * imports from this directory exist in `src/core/` or `src/learning/`.
 *
 * Progression (VL5a -> VL5b -> VL5c):
 *   - VL5a-1 (`VL5_ISOLATE_MARKS`): `image -> list<image>`
 *     Uses retained `VL2_GROUP_8` + disclosed `coords_to_mask_image` adapter to
 *     isolate each connected component onto its own mask image (evaluated
 *     order-independently so group order is never pre-sorted).
 *   - VL5a-2 (`VL5_CLASSIFY_MARK`): `image -> str`
 *     Maps an isolated mark image to its taught token (`"I"`, `"L"`,
 *     `"MIRROR_L"`, `"O"`, or `"?"`) by composing retained VL4 discriminators.
 *   - VL5b-1 (`VL5_COMES_BEFORE`): `(image, image) -> bool`
 *     Learns pairwise reading order on isolated mark images with varied
 *     vertical offsets (both left-to-right and reversed right-to-left under
 *     identical images with reversed teacher answers).
 *   - VL5b-2 (`VL5_INSERT_ORDERED`): `(list<image>, image) -> list<image>`
 *     Constructs ordered-list insertion from elementary `prepend_image` /
 *     `concat_images` and the acquired `VL5_COMES_BEFORE` predicate (no sort
 *     primitive supplied).
 *   - VL5b-3 (`VL5_ORDER_MARKS`): `image -> list<image>`
 *     Folds `VL5_INSERT_ORDERED` over `VL5_ISOLATE_MARKS` via generic `reduce`
 *     to order arbitrary-length mark lists (0, 1, 2, 3, ... marks).
 *   - VL5c (`VL5_READ_STRING`): `image -> list<str>`
 *     Composes `VL5_ORDER_MARKS` and `VL5_CLASSIFY_MARK` via generic `map`
 *     directly from raw pixel images to ordered token sequences, then tests on
 *     reserved untaught pairs and previously unseen 3-symbol sequences.
 */

import {
  DEFAULT_EXECUTION_BUDGET,
  ProcedureLibrary,
  executeAcquiredProcedureById,
} from '../../learning/procedureInterpreter';
import { ExecutionBudget, PrimitiveRegistry, TrainingExample } from '../../learning/procedureTypes';
import {
  BoundsRecord,
  GrayscaleImage,
  PixelCoord,
  VISUAL_V5_PRIMITIVE_OPS,
} from './visualPrimitives';
import type { CurriculumWorksheet, Vl4GlyphClass } from './visualCurriculum';

export type Vl5GlyphToken = Vl4GlyphClass; // 'I' | 'O' | 'L' | 'MIRROR_L'
export type Vl5ExtendedShape = Vl5GlyphToken | 'GAMMA' | 'DIAG_PAIR' | 'Z_TETROMINO';

export interface Vl5PlacedGlyph {
  readonly shape: Vl5ExtendedShape;
  readonly x0: number;
  readonly y0: number;
  readonly width: number;
  readonly height: number;
}

export interface Vl5StringSceneSpec {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly polarity: 'dark_on_light' | 'light_on_dark';
  readonly bgIntensity?: number;
  readonly fgIntensity?: number;
  readonly glyphs: readonly Vl5PlacedGlyph[];
  /** Intended left-to-right token sequence (teacher/evaluator truth only). */
  readonly expectedLtrTokens: readonly string[];
  readonly note: string;
}

export interface RenderedVl5StringScene {
  readonly spec: Vl5StringSceneSpec;
  readonly image: GrayscaleImage;
  /** Isolated single-glyph mask images in intended left-to-right order. */
  readonly expectedLtrMarkImages: readonly GrayscaleImage[];
  readonly totalForegroundPixels: number;
}

function drawShapeCoords(g: Vl5PlacedGlyph): PixelCoord[] {
  const coords: PixelCoord[] = [];
  const x1 = g.x0 + g.width - 1;
  const y1 = g.y0 + g.height - 1;
  for (let y = g.y0; y <= y1; y++) {
    for (let x = g.x0; x <= x1; x++) {
      let on = false;
      switch (g.shape) {
        case 'I':
          on = true;
          break;
        case 'O':
          on = x === g.x0 || x === x1 || y === g.y0 || y === y1;
          break;
        case 'L':
          on = x === g.x0 || y === y1;
          break;
        case 'MIRROR_L':
          on = x === x1 || y === y1;
          break;
        case 'GAMMA':
          on = x === g.x0 || y === g.y0;
          break;
        case 'DIAG_PAIR':
          on = (x === g.x0 && y === g.y0) || (x === x1 && y === y1);
          break;
        case 'Z_TETROMINO':
          on =
            (x === g.x0 && (y === g.y0 + 1 || y === y1)) ||
            (x === x1 && (y === g.y0 || y === g.y0 + 1));
          break;
      }
      if (on) coords.push({ x, y });
    }
  }
  return coords;
}

export function renderVl5StringScene(spec: Vl5StringSceneSpec): RenderedVl5StringScene {
  const bg = spec.bgIntensity ?? (spec.polarity === 'dark_on_light' ? 236 : 24);
  const fg = spec.fgIntensity ?? (spec.polarity === 'dark_on_light' ? 22 : 236);
  const pixels = new Uint8Array(spec.width * spec.height);
  pixels.fill(bg);

  const perGlyphCoords: PixelCoord[][] = [];
  const fgSeen = new Set<string>();

  for (const g of spec.glyphs) {
    const coords = drawShapeCoords(g);
    perGlyphCoords.push(coords);
    for (const c of coords) {
      if (c.x < 0 || c.x >= spec.width || c.y < 0 || c.y >= spec.height) {
        throw new Error(
          `VL5 scene ${spec.id} pixel (${c.x},${c.y}) out of bounds (${spec.width}x${spec.height})`,
        );
      }
      pixels[c.y * spec.width + c.x] = fg;
      fgSeen.add(`${c.x},${c.y}`);
    }
  }

  const image: GrayscaleImage = { width: spec.width, height: spec.height, pixels };
  const isolateOp = VISUAL_V5_PRIMITIVE_OPS.find((op) => op.op === 'coords_to_mask_image')!;
  const sortedGlyphPairs = spec.glyphs
    .map((g, idx) => ({ g, coords: perGlyphCoords[idx] }))
    .sort((a, b) => a.g.x0 - b.g.x0 || a.g.y0 - b.g.y0);
  const expectedLtrMarkImages = sortedGlyphPairs.map(
    (entry) => isolateOp.execute([image, entry.coords]) as GrayscaleImage,
  );

  return {
    spec,
    image,
    expectedLtrMarkImages,
    totalForegroundPixels: fgSeen.size,
  };
}

// ── Executable Curriculum Worksheets for VL5a–VL5c ──────────────────────────

export const VL5_STRING_WORKSHEETS: readonly CurriculumWorksheet[] = Object.freeze([
  {
    rungId: 'VL5a-1',
    motivatingProblem:
      'Isolate each connected foreground mark from a raw multi-glyph image onto its own mask-backed image without pre-sorting or discarding any component.',
    prerequisiteRungs: ['VL2c-4 (VL2_GROUP_8)', 'vl5-floor-v1 (coords_to_mask_image)'],
    targetReturnType: 'list<image>',
    wantedCapability:
      'Acquire `img: image -> list<image>` via generic `map` over `VL2_GROUP_8` and `coords_to_mask_image` (evaluated order-independently as a set of mark images).',
    shortcutCounterexample:
      'Multi-glyph scenes containing both filled (`I`) and partial (`L`, `O`, `MIRROR_L`) marks defeat `VL2_FILLED_GROUPS_9` and `VL3_PARTIAL_GROUPS_12`, forcing full `VL2_GROUP_8` reuse.',
    downstreamConsumer: 'VL5b-3 (`VL5_ORDER_MARKS`) and raw-group-order baseline comparison.',
  },
  {
    rungId: 'VL5a-2',
    motivatingProblem:
      'Map an isolated single-mark image to its taught symbol token (`"I"`, `"L"`, `"MIRROR_L"`, `"O"`, or `"?"` for empty/unrecognized marks) using the four retained VL4 discriminators.',
    prerequisiteRungs: [
      'VL4d (`VL4_IS_I_17`, `VL4_IS_L_18`, `VL4_IS_MIRROR_L_19`, `VL4_IS_O_20`)',
      'vl5-floor-v1 (taught token constants)',
    ],
    targetReturnType: 'str',
    wantedCapability:
      'Acquire `img: image -> str` as a conditional decision chain composing retained VL4 classifiers with `"?"` fallback.',
    shortcutCounterexample:
      'Including BOTH empty images AND non-empty 2x2 diagonal non-glyph marks labeled `"?"` prevents any glyph class from becoming the default `else` branch.',
    downstreamConsumer: 'VL5c (`VL5_READ_STRING`).',
  },
  {
    rungId: 'VL5b-1',
    motivatingProblem:
      'Decide which of two isolated mark images comes earlier in reading order, independent of vertical offsets and raw `VL2_GROUP_8` enumeration order.',
    prerequisiteRungs: ['VL1b (`VL1_BOUNDS_2`)', 'VL3a (`VL3_LEFT_OF_10`)'],
    targetReturnType: 'bool',
    wantedCapability:
      'Acquire `(a: image, b: image) -> bool` composing `VL1_BOUNDS_2` and `VL3_LEFT_OF_10` (and reversing arguments under reversed right-to-left teaching answers on the identical images).',
    shortcutCounterexample:
      'Distinct-symbol pairs with vertical offsets in both directions (left lower AND right lower) defeat raw group order and vertical `above` comparisons.',
    downstreamConsumer: 'VL5b-2 (`VL5_INSERT_ORDERED`).',
  },
  {
    rungId: 'VL5b-2',
    motivatingProblem:
      'Insert one isolated mark image into an already-ordered `list<image>` using the acquired pairwise ordering decision, without any supplied sorting primitive.',
    prerequisiteRungs: [
      'VL5b-1 (`VL5_COMES_BEFORE`)',
      'vl5-floor-v1 (`prepend_image`, `concat_images`)',
    ],
    targetReturnType: 'list<image>',
    wantedCapability:
      'Acquire `(xs: list<image>, x: image) -> list<image>` partitioning `xs` around `x` via `filter`, `not`, `prepend_image`, and `concat_images`.',
    shortcutCounterexample:
      'Front, back, middle, repeated-symbol, and X-overlapping insertion examples prevent dropping elements when neither mark is strictly left of the other.',
    downstreamConsumer: 'VL5b-3 (`VL5_ORDER_MARKS`).',
  },
  {
    rungId: 'VL5b-3',
    motivatingProblem:
      'Order all isolated marks extracted from a raw multi-glyph image (arbitrary length: 0, 1, 2, 3, ... marks) regardless of the order returned by `VL2_GROUP_8`.',
    prerequisiteRungs: [
      'VL5a-1 (`VL5_ISOLATE_MARKS`)',
      'VL5b-2 (`VL5_INSERT_ORDERED`)',
      'vl5-floor-v1 (`empty_images`)',
    ],
    targetReturnType: 'list<image>',
    wantedCapability:
      'Acquire `img: image -> list<image>` as `reduce(call[VL5_ISOLATE_MARKS](img), empty_images(), (acc, p) => call[VL5_INSERT_ORDERED](acc, p))`.',
    shortcutCounterexample:
      'Mixed vertical offsets where raw group order returns `[right, left]` defeat raw `VL5_ISOLATE_MARKS` (~50% accuracy).',
    downstreamConsumer: 'VL5c (`VL5_READ_STRING`).',
  },
  {
    rungId: 'VL5c',
    motivatingProblem:
      'Read a raw multi-glyph image directly into an ordered sequence of familiar tokens (`list<str>`), then transfer to reserved untaught ordered pairs and previously unseen 3-symbol sequences.',
    prerequisiteRungs: ['VL5b-3 (`VL5_ORDER_MARKS`)', 'VL5a-2 (`VL5_CLASSIFY_MARK`)'],
    targetReturnType: 'list<str>',
    wantedCapability:
      'Acquire `img: image -> list<str>` as `map(call[VL5_ORDER_MARKS](img), p => call[VL5_CLASSIFY_MARK](p))`, trained on 8 ordered pairs (including all 4 repetitions) + empty/singleton, and evaluated on 8 reserved untaught ordered pairs (24 layouts) plus 12 unseen 3-symbol strings.',
    shortcutCounterexample:
      'Mixed vertical offsets defeat raw-order `map(VL5_ISOLATE_MARKS, VL5_CLASSIFY_MARK)`; reserved reversals (`O L`, `L I`, `MIRROR_L O`, `I MIRROR_L`) and 3-symbol sequences defeat pair memorization.',
    downstreamConsumer: 'VL6 (active observation with acquired multi-glyph reader) and VL7.',
  },
]);

// ── Explicit Pre-Teaching Split & Training / Probe Datasets ─────────────────

/**
 * Explicit pre-teaching split of all 16 ordered pairs over `{I, L, MIRROR_L, O}`:
 *   - 8 TAUGHT ordered pairs: all 4 repetitions (`II`, `LL`, `MIRROR_L MIRROR_L`, `OO`)
 *     + 4 distinct pairs (`L O`, `I L`, `O MIRROR_L`, `MIRROR_L I`).
 *   - 8 RESERVED UNTAUGHT ordered pairs: all 4 reversals of the taught distinct pairs
 *     (`O L`, `L I`, `MIRROR_L O`, `I MIRROR_L`) + 4 remaining combinations
 *     (`I O`, `O I`, `L MIRROR_L`, `MIRROR_L L`).
 *   - 3-symbol strings: 0 shown during training; 12 evaluated as unseen-length probes.
 */
export const VL5C_TAUGHT_PAIR_LABELS: readonly (readonly [Vl5GlyphToken, Vl5GlyphToken])[] =
  Object.freeze([
    ['I', 'I'],
    ['L', 'L'],
    ['MIRROR_L', 'MIRROR_L'],
    ['O', 'O'],
    ['L', 'O'],
    ['I', 'L'],
    ['O', 'MIRROR_L'],
    ['MIRROR_L', 'I'],
  ]);

export const VL5C_RESERVED_UNTAUGHT_PAIR_LABELS: readonly (readonly [
  Vl5GlyphToken,
  Vl5GlyphToken,
])[] = Object.freeze([
  ['O', 'L'],
  ['L', 'I'],
  ['MIRROR_L', 'O'],
  ['I', 'MIRROR_L'],
  ['I', 'O'],
  ['O', 'I'],
  ['L', 'MIRROR_L'],
  ['MIRROR_L', 'L'],
]);

function makePairScene(
  id: string,
  left: Vl5GlyphToken,
  right: Vl5GlyphToken,
  opts: {
    readonly width?: number;
    readonly height?: number;
    readonly xL?: number;
    readonly yL: number;
    readonly wL?: number;
    readonly hL?: number;
    readonly xR?: number;
    readonly yR: number;
    readonly wR?: number;
    readonly hR?: number;
    readonly bgIntensity?: number;
    readonly fgIntensity?: number;
    readonly note: string;
  },
): Vl5StringSceneSpec {
  const wL = opts.wL ?? (left === 'I' ? 2 : 3);
  const hL = opts.hL ?? 4;
  const wR = opts.wR ?? (right === 'I' ? 2 : 3);
  const hR = opts.hR ?? 4;
  const xL = opts.xL ?? 1;
  const xR = opts.xR ?? xL + wL + 2;
  const width = opts.width ?? Math.max(12, xR + wR + 1);
  const height = opts.height ?? Math.max(10, Math.max(opts.yL + hL, opts.yR + hR) + 1);
  return {
    id,
    width,
    height,
    polarity: 'dark_on_light',
    bgIntensity: opts.bgIntensity,
    fgIntensity: opts.fgIntensity,
    glyphs: [
      { shape: left, x0: xL, y0: opts.yL, width: wL, height: hL },
      { shape: right, x0: xR, y0: opts.yR, width: wR, height: hR },
    ],
    expectedLtrTokens: [left, right],
    note: opts.note,
  };
}

// VL5a-1 teaching scenes (0, 1, 2 marks: filled + partial + mixed offsets)
export const VL5A_ISOLATE_TEACHING_SPECS: readonly Vl5StringSceneSpec[] = Object.freeze([
  {
    id: 'vl5a_iso_01_empty',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [],
    expectedLtrTokens: [],
    note: 'Empty 12x10 image -> 0 isolated marks',
  },
  {
    id: 'vl5a_iso_02_single_I',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [{ shape: 'I', x0: 4, y0: 2, width: 2, height: 5 }],
    expectedLtrTokens: ['I'],
    note: 'Single filled I -> 1 isolated mark (defeats VL3_PARTIAL_GROUPS_12)',
  },
  {
    id: 'vl5a_iso_03_single_O',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [{ shape: 'O', x0: 3, y0: 2, width: 4, height: 4 }],
    expectedLtrTokens: ['O'],
    note: 'Single hollow O -> 1 isolated mark (defeats VL2_FILLED_GROUPS_9)',
  },
  makePairScene('vl5a_iso_04_LO_rev', 'L', 'O', {
    xL: 1,
    yL: 1,
    wL: 3,
    hL: 4,
    xR: 7,
    yR: 4,
    wR: 4,
    hR: 4,
    note: 'L + O with right lower (raw order [O, L]); set evaluation ignores order',
  }),
  makePairScene('vl5a_iso_05_IL_fwd', 'I', 'L', {
    xL: 2,
    yL: 4,
    wL: 2,
    hL: 4,
    xR: 6,
    yR: 1,
    wR: 3,
    hR: 4,
    note: 'Filled I + partial L with left lower -> 2 isolated marks',
  }),
  makePairScene('vl5a_iso_06_OML_aligned', 'O', 'MIRROR_L', {
    xL: 1,
    yL: 3,
    wL: 3,
    hL: 4,
    xR: 6,
    yR: 3,
    wR: 3,
    hR: 4,
    note: 'Aligned O + MIRROR_L -> 2 isolated marks',
  }),
]);

// VL5a-2 teaching scenes (isolated I, L, MIRROR_L, O, empty, and non-glyph 2x2 diagonals -> "?")
export const VL5A_CLASSIFY_TEACHING_SPECS: readonly Vl5StringSceneSpec[] = Object.freeze([
  {
    id: 'vl5a_cls_01_empty',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [],
    expectedLtrTokens: ['?'],
    note: 'Empty image -> "?"',
  },
  {
    id: 'vl5a_cls_02_nonglyph_diag_a',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [{ shape: 'DIAG_PAIR', x0: 4, y0: 3, width: 2, height: 2 }],
    expectedLtrTokens: ['?'],
    note: 'Non-empty 2x2 diagonal non-glyph -> "?" (defeats making any glyph the default else branch!)',
  },
  {
    id: 'vl5a_cls_03_nonglyph_diag_b',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [{ shape: 'DIAG_PAIR', x0: 7, y0: 5, width: 2, height: 2 }],
    expectedLtrTokens: ['?'],
    note: 'Shifted 2x2 diagonal non-glyph -> "?"',
  },
  {
    id: 'vl5a_cls_04_I_a',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [{ shape: 'I', x0: 2, y0: 2, width: 2, height: 5 }],
    expectedLtrTokens: ['I'],
    note: 'Isolated 2x5 I -> "I"',
  },
  {
    id: 'vl5a_cls_05_I_b',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [{ shape: 'I', x0: 7, y0: 3, width: 3, height: 4 }],
    expectedLtrTokens: ['I'],
    note: 'Isolated 3x4 I -> "I"',
  },
  {
    id: 'vl5a_cls_06_L_a',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [{ shape: 'L', x0: 2, y0: 2, width: 3, height: 4 }],
    expectedLtrTokens: ['L'],
    note: 'Isolated 3x4 L -> "L"',
  },
  {
    id: 'vl5a_cls_07_L_b',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [{ shape: 'L', x0: 6, y0: 3, width: 4, height: 5 }],
    expectedLtrTokens: ['L'],
    note: 'Isolated 4x5 L -> "L"',
  },
  {
    id: 'vl5a_cls_08_ML_a',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [{ shape: 'MIRROR_L', x0: 2, y0: 2, width: 3, height: 4 }],
    expectedLtrTokens: ['MIRROR_L'],
    note: 'Isolated 3x4 MIRROR_L -> "MIRROR_L"',
  },
  {
    id: 'vl5a_cls_09_ML_b',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [{ shape: 'MIRROR_L', x0: 6, y0: 3, width: 4, height: 5 }],
    expectedLtrTokens: ['MIRROR_L'],
    note: 'Isolated 4x5 MIRROR_L -> "MIRROR_L"',
  },
  {
    id: 'vl5a_cls_10_O_a',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [{ shape: 'O', x0: 2, y0: 2, width: 3, height: 4 }],
    expectedLtrTokens: ['O'],
    note: 'Isolated 3x4 O -> "O"',
  },
  {
    id: 'vl5a_cls_11_O_b',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [{ shape: 'O', x0: 6, y0: 3, width: 4, height: 5 }],
    expectedLtrTokens: ['O'],
    note: 'Isolated 4x5 O -> "O"',
  },
]);

// VL5b-1 scenes: distinct-symbol pairs with vertical offsets producing BOTH raw group orders!
// Used identically for LTR teaching AND reversed RTL teaching (only the teacher boolean flips).
export const VL5B_ORDER_PAIR_SCENES: readonly Vl5StringSceneSpec[] = Object.freeze([
  makePairScene('vl5b_ord_01_LO_aligned', 'L', 'O', {
    xL: 1,
    yL: 2,
    xR: 7,
    yR: 2,
    note: 'Aligned L left of O (raw order [O, L])',
  }),
  makePairScene('vl5b_ord_02_LO_left_high', 'L', 'O', {
    xL: 1,
    yL: 1,
    xR: 7,
    yR: 4,
    note: 'Left L higher than right O (raw order [O, L]; defeats above)',
  }),
  makePairScene('vl5b_ord_03_LO_left_low', 'L', 'O', {
    xL: 1,
    yL: 4,
    xR: 7,
    yR: 1,
    note: 'Left L lower than right O (raw order [L, O]; defeats above)',
  }),
  makePairScene('vl5b_ord_04_IL_left_low', 'I', 'L', {
    xL: 2,
    yL: 4,
    xR: 6,
    yR: 1,
    note: 'Left I lower than right L (raw order [I, L])',
  }),
  makePairScene('vl5b_ord_05_OML_left_high', 'O', 'MIRROR_L', {
    xL: 1,
    yL: 1,
    xR: 6,
    yR: 4,
    note: 'Left O higher than right MIRROR_L (raw order [MIRROR_L, O])',
  }),
  makePairScene('vl5b_ord_06_MLI_aligned', 'MIRROR_L', 'I', {
    xL: 2,
    yL: 3,
    xR: 8,
    yR: 3,
    note: 'Aligned MIRROR_L left of I (raw order [I, MIRROR_L])',
  }),
]);

// VL5c taught scenes (10 scenes: empty, single mark, 4 repeated pairs, 4 distinct pairs with varied offsets)
// Also reused for VL5b-3 (`VL5_ORDER_MARKS`) with expected ordered isolated mark images!
export const VL5C_TAUGHT_PAIR_SPECS: readonly Vl5StringSceneSpec[] = Object.freeze([
  {
    id: 'vl5c_tr_00_empty',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [],
    expectedLtrTokens: [],
    note: 'Empty 12x10 image -> []',
  },
  {
    id: 'vl5c_tr_01_single_L',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [{ shape: 'L', x0: 4, y0: 3, width: 3, height: 4 }],
    expectedLtrTokens: ['L'],
    note: 'Single L -> ["L"]',
  },
  // 4 repeated pairs (test multiplicity & order preservation)
  makePairScene('vl5c_tr_02_II', 'I', 'I', {
    xL: 2,
    yL: 1,
    xR: 7,
    yR: 4,
    note: 'Taught repetition: I I (left high, right low)',
  }),
  makePairScene('vl5c_tr_03_LL', 'L', 'L', {
    xL: 1,
    yL: 4,
    xR: 7,
    yR: 1,
    note: 'Taught repetition: L L (left low, right high)',
  }),
  makePairScene('vl5c_tr_04_MLML', 'MIRROR_L', 'MIRROR_L', {
    xL: 1,
    yL: 2,
    xR: 7,
    yR: 2,
    note: 'Taught repetition: MIRROR_L MIRROR_L (aligned)',
  }),
  makePairScene('vl5c_tr_05_OO', 'O', 'O', {
    xL: 1,
    yL: 1,
    xR: 7,
    yR: 4,
    note: 'Taught repetition: O O (left high, right low)',
  }),
  // 4 distinct pairs (varied vertical offsets forcing BOTH raw group orders!)
  makePairScene('vl5c_tr_06_LO_rev', 'L', 'O', {
    xL: 1,
    yL: 1,
    xR: 7,
    yR: 4,
    note: 'Taught distinct pair: L O (raw order [O, L] reversed!)',
  }),
  makePairScene('vl5c_tr_07_IL_fwd', 'I', 'L', {
    xL: 2,
    yL: 4,
    xR: 6,
    yR: 1,
    note: 'Taught distinct pair: I L (raw order [I, L] forward)',
  }),
  makePairScene('vl5c_tr_08_OML_rev', 'O', 'MIRROR_L', {
    xL: 1,
    yL: 3,
    xR: 7,
    yR: 3,
    note: 'Taught distinct pair: O MIRROR_L (aligned -> raw order [MIRROR_L, O] reversed!)',
  }),
  makePairScene('vl5c_tr_09_MLI_fwd', 'MIRROR_L', 'I', {
    xL: 1,
    yL: 4,
    xR: 7,
    yR: 1,
    note: 'Taught distinct pair: MIRROR_L I (raw order [MIRROR_L, I] forward)',
  }),
]);

// Helper to build 3 varied layouts (changed position, spacing, size, vertical offset) per pair
function buildPairProbeBatch(
  prefix: string,
  pairs: readonly (readonly [Vl5GlyphToken, Vl5GlyphToken])[],
  tag: string,
): readonly Vl5StringSceneSpec[] {
  const out: Vl5StringSceneSpec[] = [];
  const layouts: ReadonlyArray<{
    readonly suffix: string;
    readonly width: number;
    readonly height: number;
    readonly xL: number;
    readonly yL: number;
    readonly xR: number;
    readonly yR: number;
    readonly sizeBump: boolean;
    readonly desc: string;
  }> = [
    {
      suffix: 'aligned',
      width: 14,
      height: 10,
      xL: 1,
      yL: 2,
      xR: 8,
      yR: 2,
      sizeBump: false,
      desc: 'aligned rows (raw order reversed)',
    },
    {
      suffix: 'left_high',
      width: 15,
      height: 11,
      xL: 2,
      yL: 1,
      xR: 9,
      yR: 5,
      sizeBump: true,
      desc: 'left higher, wider spacing & taller glyphs (raw order reversed)',
    },
    {
      suffix: 'left_low',
      width: 14,
      height: 11,
      xL: 1,
      yL: 5,
      xR: 7,
      yR: 1,
      sizeBump: false,
      desc: 'left lower, tighter spacing (raw order forward)',
    },
  ];

  for (const [left, right] of pairs) {
    for (const lay of layouts) {
      const wL = left === 'I' ? (lay.sizeBump ? 2 : 1) : lay.sizeBump ? 4 : 3;
      const hL = lay.sizeBump ? 5 : 4;
      const wR = right === 'I' ? (lay.sizeBump ? 2 : 1) : lay.sizeBump ? 4 : 3;
      const hR = lay.sizeBump ? 5 : 4;
      out.push(
        makePairScene(`${prefix}_${left}_${right}_${lay.suffix}`, left, right, {
          width: lay.width,
          height: lay.height,
          xL: lay.xL,
          yL: lay.yL,
          wL,
          hL,
          xR: lay.xR,
          yR: lay.yR,
          wR,
          hR,
          bgIntensity: lay.sizeBump ? 230 : 236,
          fgIntensity: lay.sizeBump ? 34 : 22,
          note: `${tag}: ${left} ${right} — ${lay.desc}`,
        }),
      );
    }
  }
  return Object.freeze(out);
}

/** 24 reserved untaught ordered-pair probes (8 withheld ordered pairs x 3 varied layouts). */
export const VL5C_RESERVED_UNTAUGHT_PAIR_PROBES: readonly Vl5StringSceneSpec[] =
  buildPairProbeBatch('vl5c_unseen', VL5C_RESERVED_UNTAUGHT_PAIR_LABELS, 'Reserved untaught pair');

/** 24 changed-layout probes of the 8 taught pairs (including all 4 repetitions x 3 layouts). */
export const VL5C_CHANGED_TAUGHT_PAIR_PROBES: readonly Vl5StringSceneSpec[] =
  buildPairProbeBatch('vl5c_changed', VL5C_TAUGHT_PAIR_LABELS, 'Changed-layout taught pair');

function makeTripleScene(
  id: string,
  tokens: readonly [Vl5GlyphToken, Vl5GlyphToken, Vl5GlyphToken],
  yOffsets: readonly [number, number, number],
  opts?: {
    readonly gap1?: number;
    readonly gap2?: number;
    readonly x0?: number;
    readonly h?: number;
    readonly note?: string;
  },
): Vl5StringSceneSpec {
  const gap1 = opts?.gap1 ?? 2;
  const gap2 = opts?.gap2 ?? 2;
  const x0 = opts?.x0 ?? 1;
  const h = opts?.h ?? 4;
  const widths = tokens.map((t) => (t === 'I' ? 2 : 3));
  const x1 = x0 + widths[0] + gap1;
  const x2 = x1 + widths[1] + gap2;
  const width = x2 + widths[2] + 1;
  const height = Math.max(yOffsets[0], yOffsets[1], yOffsets[2]) + h + 1;
  return {
    id,
    width,
    height,
    polarity: 'dark_on_light',
    glyphs: [
      { shape: tokens[0], x0, y0: yOffsets[0], width: widths[0], height: h },
      { shape: tokens[1], x0: x1, y0: yOffsets[1], width: widths[1], height: h },
      { shape: tokens[2], x0: x2, y0: yOffsets[2], width: widths[2], height: h },
    ],
    expectedLtrTokens: [...tokens],
    note:
      opts?.note ??
      `Unseen 3-symbol string [${tokens.join(' ')}] with y=[${yOffsets.join(',')}]`,
  };
}

/**
 * 12 previously unseen 3-symbol string probes (ZERO 3-symbol images shown in training!).
 * Exercises every permutation of raw group order (forward, full reversal, middle-first,
 * cyclic, tail-swap), distinct triples, and repeated-symbol triples.
 */
export const VL5C_THREE_SYMBOL_PROBES: readonly Vl5StringSceneSpec[] = Object.freeze([
  makeTripleScene('vl5c_tri_01_LOI_rev', ['L', 'O', 'I'], [1, 2, 4], {
    note: '3-symbol [L O I], descending y=[1,2,4] -> raw group order [I, O, L] (full reversal)',
  }),
  makeTripleScene('vl5c_tri_02_IOL_mid_low', ['I', 'O', 'L'], [1, 4, 2], {
    note: '3-symbol [I O L], middle lowest y=[1,4,2] -> raw group order [O, L, I] (cyclic)',
  }),
  makeTripleScene('vl5c_tri_03_OIML_mid_high', ['O', 'I', 'MIRROR_L'], [4, 1, 2], {
    gap1: 1,
    gap2: 3,
    note: '3-symbol [O I MIRROR_L], y=[4,1,2] -> raw group order [O, MIRROR_L, I] (tail swap)',
  }),
  makeTripleScene('vl5c_tri_04_MLLO_aligned', ['MIRROR_L', 'L', 'O'], [2, 2, 2], {
    note: '3-symbol [MIRROR_L L O], aligned y=[2,2,2] -> raw group order [O, L, MIRROR_L]',
  }),
  makeTripleScene('vl5c_tri_05_LMLI_fwd', ['L', 'MIRROR_L', 'I'], [4, 2, 1], {
    note: '3-symbol [L MIRROR_L I], ascending y=[4,2,1] -> raw group order [L, MIRROR_L, I] (forward)',
  }),
  makeTripleScene('vl5c_tri_06_ILML_mid_low', ['I', 'L', 'MIRROR_L'], [2, 5, 1], {
    note: '3-symbol [I L MIRROR_L], y=[2,5,1] -> raw group order [L, I, MIRROR_L]',
  }),
  makeTripleScene('vl5c_tri_07_LLO_rep', ['L', 'L', 'O'], [1, 3, 2], {
    note: '3-symbol repetition [L L O], y=[1,3,2] -> raw group order [L2, O, L1]',
  }),
  makeTripleScene('vl5c_tri_08_OLO_rep', ['O', 'L', 'O'], [2, 4, 1], {
    note: '3-symbol repetition [O L O], y=[2,4,1] -> raw group order [L, O1, O2]',
  }),
  makeTripleScene('vl5c_tri_09_III_rep', ['I', 'I', 'I'], [1, 4, 2], {
    gap1: 2,
    gap2: 3,
    note: '3-symbol repetition [I I I] (multiplicity preservation)',
  }),
  makeTripleScene('vl5c_tri_10_OOL_rep', ['O', 'O', 'L'], [1, 2, 4], {
    gap1: 1,
    gap2: 2,
    note: '3-symbol repetition [O O L] (two Os + L, compact 3x4 glyphs)',
  }),
  makeTripleScene('vl5c_tri_11_MLMLI_rep', ['MIRROR_L', 'MIRROR_L', 'I'], [3, 1, 4], {
    note: '3-symbol repetition [MIRROR_L MIRROR_L I], y=[3,1,4]',
  }),
  makeTripleScene('vl5c_tri_12_OOO_rep', ['O', 'O', 'O'], [1, 3, 2], {
    gap1: 1,
    gap2: 1,
    note: '3-symbol repetition [O O O] (heaviest 3-symbol step-count stress check)',
  }),
]);

/**
 * 5 honest failure & boundary probes covering distinct failure modes:
 *   1. Touching glyphs (4-neighbour contact -> segmentation merges into 1 group -> incorrect string)
 *   2. Unseen confusable glyph (`GAMMA` + `O` -> 2 groups, `GAMMA` misclassified as `L` -> incorrect string)
 *   3. Vertically stacked / X-overlapping glyphs (`L` directly above `O` -> ambiguous horizontal order)
 *   4. Contrast-reversed light-on-dark pair (`VL1_MASK_1` selects huge dark background -> `STEP_BUDGET_EXCEEDED`)
 *   5. Dense oversized 4-glyph string (four 6x7 Os -> `STEP_BUDGET_EXCEEDED` under 120k step limit)
 */
export const VL5_HONEST_FAILURE_PROBES: readonly (Vl5StringSceneSpec & {
  readonly expectedFailureCategory:
    | 'incorrect_string'
    | 'ambiguous_order'
    | 'ambiguous_classification'
    | 'execution_limit';
  readonly failureReason: string;
})[] = Object.freeze([
  {
    id: 'vl5_fail_01_touching_LO',
    width: 12,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [
      { shape: 'L', x0: 2, y0: 2, width: 3, height: 4 },
      // Directly touches L's right edge at x=4 -> x0=5 shares 4-neighbour edge at y=5!
      { shape: 'O', x0: 5, y0: 2, width: 4, height: 4 },
    ],
    expectedLtrTokens: ['L', 'O'],
    expectedFailureCategory: 'incorrect_string',
    failureReason:
      'Segmentation boundary: 4-neighbour touching L and O merge into 1 connected component, yielding a single misclassified token instead of ["L", "O"].',
    note: 'Touching L and O sharing a 4-neighbour edge (segmentation failure, not ordering failure)',
  },
  {
    id: 'vl5_fail_02_confusable_GAMMA_O',
    width: 14,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [
      { shape: 'GAMMA', x0: 1, y0: 1, width: 3, height: 4 },
      { shape: 'O', x0: 7, y0: 4, width: 4, height: 4 },
    ],
    expectedLtrTokens: ['GAMMA', 'O'],
    expectedFailureCategory: 'incorrect_string',
    failureReason:
      'Recognition boundary: segmentation finds 2 groups and orders them cleanly, but untaught vertical-flip GAMMA shares L’s horizontal ink balance and is misclassified as "L".',
    note: 'Confusable untaught GAMMA + O (recognition failure with correct segmentation & ordering)',
  },
  {
    id: 'vl5_fail_03_vertical_stack_ambiguous_order',
    width: 12,
    height: 13,
    polarity: 'dark_on_light',
    glyphs: [
      { shape: 'L', x0: 4, y0: 1, width: 3, height: 4 },
      { shape: 'O', x0: 4, y0: 7, width: 3, height: 4 },
    ],
    expectedLtrTokens: ['L', 'O'],
    expectedFailureCategory: 'ambiguous_order',
    failureReason:
      'Ambiguous horizontal reading order: L and O have identical X intervals [4..6], so VL3_LEFT_OF_10 returns false in both directions (neither is strictly left of the other).',
    note: 'Vertically stacked L over O with identical X bounds (ambiguous 1D horizontal reading order)',
  },
  {
    id: 'vl5_fail_04_light_on_dark_LO',
    width: 14,
    height: 10,
    polarity: 'light_on_dark',
    glyphs: [
      { shape: 'L', x0: 1, y0: 2, width: 3, height: 4 },
      { shape: 'O', x0: 7, y0: 2, width: 4, height: 4 },
    ],
    expectedLtrTokens: ['L', 'O'],
    expectedFailureCategory: 'execution_limit',
    failureReason:
      'Polarity + step-budget boundary: dark-mark VL1_MASK_1 selects the large dark background (~120 px), exceeding DEFAULT_EXECUTION_BUDGET.maxSteps (120,000) cleanly with STEP_BUDGET_EXCEEDED.',
    note: 'Out-of-scope contrast reversal (light-on-dark L + O)',
  },
  {
    id: 'vl5_fail_05_dense_4glyph_budget_limit',
    width: 32,
    height: 11,
    polarity: 'dark_on_light',
    glyphs: [
      { shape: 'O', x0: 1, y0: 2, width: 6, height: 7 },
      { shape: 'O', x0: 9, y0: 2, width: 6, height: 7 },
      { shape: 'O', x0: 17, y0: 2, width: 6, height: 7 },
      { shape: 'O', x0: 25, y0: 2, width: 6, height: 7 },
    ],
    expectedLtrTokens: ['O', 'O', 'O', 'O'],
    expectedFailureCategory: 'execution_limit',
    failureReason:
      'Algorithmic scaling boundary: 4 large 6x7 Os (~88 fg px on 32x11 canvas) exceed DEFAULT_EXECUTION_BUDGET.maxSteps (120,000) under O(N^2) grouping + per-glyph checks, returning STEP_BUDGET_EXCEEDED.',
    note: 'Dense 4-glyph string hitting default 120,000-step execution limit',
  },
  {
    id: 'vl5_fail_06_unrecognized_mark_in_pair',
    width: 14,
    height: 10,
    polarity: 'dark_on_light',
    glyphs: [
      { shape: 'L', x0: 1, y0: 2, width: 3, height: 4 },
      { shape: 'Z_TETROMINO', x0: 8, y0: 3, width: 2, height: 3 },
    ],
    expectedLtrTokens: ['L', '?'],
    expectedFailureCategory: 'ambiguous_classification',
    failureReason:
      'Unrecognized 4-connected non-glyph (2x3 Z-tetromino): segmentation finds 2 groups and orders them cleanly, but 0 of 4 VL4 classifiers fire on the Z-tetromino (occ=4/6, left=right=0.5 < 1), honestly returning ["L", "?"] under ambiguous_classification.',
    note: 'Recognized L paired with a 4-connected unrecognized 2x3 Z-tetromino ("?")',
  },
]);

// ── Training-Example Builders for VL5a–VL5c ─────────────────────────────────

export function buildVl5IsolateExamples(
  specs: readonly Vl5StringSceneSpec[],
): TrainingExample<GrayscaleImage, null, readonly GrayscaleImage[]>[] {
  return specs.map((spec) => {
    const r = renderVl5StringScene(spec);
    return {
      id: spec.id,
      observation: r.image,
      query: null,
      expected: r.expectedLtrMarkImages,
      note: spec.note,
    };
  });
}

export function buildVl5ClassifyExamples(
  specs: readonly Vl5StringSceneSpec[],
): TrainingExample<GrayscaleImage, null, string>[] {
  return specs.map((spec) => {
    const r = renderVl5StringScene(spec);
    return {
      id: spec.id,
      observation: r.image,
      query: null,
      expected: spec.expectedLtrTokens[0] ?? '?',
      note: spec.note,
    };
  });
}

/**
 * Builds pairwise `(a: image, b: image) -> bool` training examples from
 * distinct-symbol pair scenes using the RAW (unsorted!) output of
 * `VL5_ISOLATE_MARKS` — never pre-sorting groups. When `direction === 'rtl'`,
 * the exact same image pairs receive the opposite reading-order answers.
 */
export function buildVl5OrderDecisionExamples(
  specs: readonly Vl5StringSceneSpec[],
  library: ProcedureLibrary,
  registry: PrimitiveRegistry,
  isolateProcId: string,
  direction: 'ltr' | 'rtl',
): TrainingExample<GrayscaleImage, GrayscaleImage, boolean>[] {
  const examples: TrainingExample<GrayscaleImage, GrayscaleImage, boolean>[] = [];
  for (const spec of specs) {
    const rendered = renderVl5StringScene(spec);
    const isoRes = executeAcquiredProcedureById(
      isolateProcId,
      { observation: rendered.image, query: null },
      library,
      registry,
      DEFAULT_EXECUTION_BUDGET,
    );
    if (!isoRes.ok || !Array.isArray(isoRes.value) || isoRes.value.length !== 2) {
      throw new Error(`Expected 2 isolated marks on ${spec.id}, got ${isoRes.errorCode ?? String(isoRes.value)}`);
    }
    const [m0, m1] = isoRes.value as GrayscaleImage[];
    // Teacher checks which isolated mark matches the left-most ground-truth glyph
    const leftKey = Buffer.from(rendered.expectedLtrMarkImages[0].pixels).toString('base64');
    const m0IsLeft = Buffer.from(m0.pixels).toString('base64') === leftKey;
    const m0ComesBeforeM1 = direction === 'ltr' ? m0IsLeft : !m0IsLeft;
    examples.push({
      id: `${spec.id}_${direction}_raw`,
      observation: m0,
      query: m1,
      expected: m0ComesBeforeM1,
      note: `${spec.note} (raw pair [m0, m1], direction=${direction})`,
    });
    examples.push({
      id: `${spec.id}_${direction}_swap`,
      observation: m1,
      query: m0,
      expected: !m0ComesBeforeM1,
      note: `${spec.note} (swapped pair [m1, m0], direction=${direction})`,
    });
  }
  return examples;
}

/**
 * Builds ordered-list insertion training examples `(xs: list<image>, x: image) -> list<image>`
 * covering empty list, insert-at-front, insert-at-back, insert-in-middle,
 * repeated symbols at distinct X, and one X-overlapping pair (so neither mark
 * may be dropped when strict left-of is false in both directions).
 */
export function buildVl5InsertOrderedExamples(
  direction: 'ltr' | 'rtl',
): TrainingExample<readonly GrayscaleImage[], GrayscaleImage, readonly GrayscaleImage[]>[] {
  const tri1 = renderVl5StringScene(
    makeTripleScene('vl5b_ins_tri1', ['L', 'O', 'I'], [1, 3, 2]),
  ).expectedLtrMarkImages;
  const [mL, mO, mI] = direction === 'ltr' ? tri1 : [...tri1].reverse();

  const repPair = renderVl5StringScene(
    makePairScene('vl5b_ins_rep', 'L', 'L', { xL: 1, yL: 1, xR: 7, yR: 4, note: 'rep LL' }),
  ).expectedLtrMarkImages;
  const [r1, r2] = direction === 'ltr' ? repPair : [...repPair].reverse();

  const overlapPair = renderVl5StringScene({
    id: 'vl5b_ins_overlap',
    width: 12,
    height: 12,
    polarity: 'dark_on_light',
    glyphs: [
      { shape: 'L', x0: 4, y0: 1, width: 3, height: 4 },
      { shape: 'O', x0: 4, y0: 7, width: 3, height: 4 },
    ],
    expectedLtrTokens: ['L', 'O'],
    note: 'X-overlapping pair to prevent dropping elements when neither is strictly before',
  }).expectedLtrMarkImages;
  const [ovA, ovB] = overlapPair;

  return [
    {
      id: `ins_${direction}_01_empty`,
      observation: [],
      query: mO,
      expected: [mO],
      note: 'Insert into empty list -> [mO]',
    },
    {
      id: `ins_${direction}_02_front`,
      observation: [mO],
      query: mL,
      expected: [mL, mO],
      note: 'Insert earlier mark before [mO] -> [mL, mO]',
    },
    {
      id: `ins_${direction}_03_back`,
      observation: [mL],
      query: mO,
      expected: [mL, mO],
      note: 'Insert later mark after [mL] -> [mL, mO]',
    },
    {
      id: `ins_${direction}_04_middle`,
      observation: [mL, mI],
      query: mO,
      expected: [mL, mO, mI],
      note: 'Insert middle mark into [mL, mI] -> [mL, mO, mI]',
    },
    {
      id: `ins_${direction}_05_front_of_two`,
      observation: [mO, mI],
      query: mL,
      expected: [mL, mO, mI],
      note: 'Insert earliest mark into [mO, mI] -> [mL, mO, mI]',
    },
    {
      id: `ins_${direction}_06_back_of_two`,
      observation: [mL, mO],
      query: mI,
      expected: [mL, mO, mI],
      note: 'Insert latest mark into [mL, mO] -> [mL, mO, mI]',
    },
    {
      id: `ins_${direction}_07_repeated_symbol`,
      observation: [r2],
      query: r1,
      expected: [r1, r2],
      note: 'Repeated glyph symbol at distinct X -> preserves both copies in order',
    },
    {
      id: `ins_${direction}_08_overlap_preserve`,
      observation: [ovA],
      query: ovB,
      expected: [ovB, ovA],
      note: 'X-overlapping marks -> preserves both marks without dropping ovA',
    },
  ];
}

export function buildVl5OrderMarksExamples(
  specs: readonly Vl5StringSceneSpec[],
  direction: 'ltr' | 'rtl',
): TrainingExample<GrayscaleImage, null, readonly GrayscaleImage[]>[] {
  return specs.map((spec) => {
    const r = renderVl5StringScene(spec);
    const expected =
      direction === 'ltr'
        ? r.expectedLtrMarkImages
        : [...r.expectedLtrMarkImages].reverse();
    return {
      id: `${spec.id}_${direction}`,
      observation: r.image,
      query: null,
      expected,
      note: `${spec.note} (ordered marks, direction=${direction})`,
    };
  });
}

export function buildVl5ReadStringExamples(
  specs: readonly Vl5StringSceneSpec[],
  direction: 'ltr' | 'rtl',
): TrainingExample<GrayscaleImage, null, readonly string[]>[] {
  return specs.map((spec) => {
    const r = renderVl5StringScene(spec);
    const expected =
      direction === 'ltr'
        ? spec.expectedLtrTokens
        : [...spec.expectedLtrTokens].reverse();
    return {
      id: `${spec.id}_${direction}`,
      observation: r.image,
      query: null,
      expected,
      note: `${spec.note} (token sequence, direction=${direction})`,
    };
  });
}

// ── Supplied Reference Ordering Comparator & Rich Error/Ambiguity Diagnostics ─

export type Vl5OutcomeCategory =
  | 'exact_match'
  | 'missing_dependency'
  | 'execution_limit'
  | 'ambiguous_order'
  | 'ambiguous_classification'
  | 'incorrect_string';

export interface Vl5ComponentDiagnostic {
  readonly index: number;
  readonly bounds: BoundsRecord | null;
  readonly firedClasses: readonly Vl5GlyphToken[];
  readonly classifierErrors: Readonly<Record<string, string>>;
}

export interface Vl5ReadEvaluation {
  readonly ok: boolean;
  readonly category: Vl5OutcomeCategory;
  readonly tokens: readonly string[] | null;
  readonly errorCode?: string;
  readonly stepsUsed: number;
  readonly calledProcIds: readonly string[];
  readonly componentCount: number;
  readonly ambiguousOrderPairs: number;
  readonly ambiguousComponents: number;
  readonly componentDiagnostics: readonly Vl5ComponentDiagnostic[];
}

const VL4_GLYPH_ORDER: readonly Vl5GlyphToken[] = ['I', 'L', 'MIRROR_L', 'O'];

function classifyErrorCategory(errorCode?: string): Vl5OutcomeCategory {
  if (errorCode === 'MISSING_OR_INACTIVE_DEPENDENCY') return 'missing_dependency';
  if (
    errorCode === 'STEP_BUDGET_EXCEEDED' ||
    errorCode === 'COLLECTION_BUDGET_EXCEEDED' ||
    errorCode === 'CALL_DEPTH_EXCEEDED'
  ) {
    return 'execution_limit';
  }
  return 'incorrect_string';
}

/**
 * Inspects per-component VL4 classifier firings, execution errors, and pairwise
 * `VL3_LEFT_OF_10` strict-order resolvability on an image (used for diagnostic
 * reporting so missing dependencies, execution limits, ambiguous readings, and
 * incorrect strings are ALWAYS surfaced separately).
 */
export function inspectComponentsDiagnostics(
  image: GrayscaleImage,
  library: ProcedureLibrary,
  registry: PrimitiveRegistry,
  ids: {
    readonly groupProcId: string;
    readonly boundsProcId: string;
    readonly leftOfProcId: string;
    readonly glyphProcIds: Readonly<Record<Vl5GlyphToken, string>>;
  },
  budget: ExecutionBudget = DEFAULT_EXECUTION_BUDGET,
): {
  readonly ok: boolean;
  readonly errorCode?: string;
  readonly components: readonly Vl5ComponentDiagnostic[];
  readonly ambiguousOrderPairs: number;
  readonly ambiguousComponents: number;
} {
  const gRes = executeAcquiredProcedureById(
    ids.groupProcId,
    { observation: image, query: null },
    library,
    registry,
    budget,
  );
  if (!gRes.ok || !Array.isArray(gRes.value)) {
    return {
      ok: false,
      errorCode: gRes.errorCode ?? 'RUNTIME_ERROR',
      components: [],
      ambiguousOrderPairs: 0,
      ambiguousComponents: 0,
    };
  }
  const isolateOp = registry.operations.find((op) => op.op === 'coords_to_mask_image')!;
  const groups = gRes.value as PixelCoord[][];
  const components: Vl5ComponentDiagnostic[] = [];
  const boxes: (BoundsRecord | null)[] = [];
  let ambiguousComponents = 0;

  for (let i = 0; i < groups.length; i++) {
    const maskImg = isolateOp.execute([image, groups[i]]) as GrayscaleImage;
    const bRes = executeAcquiredProcedureById(
      ids.boundsProcId,
      { observation: maskImg, query: null },
      library,
      registry,
      budget,
    );
    const bounds = bRes.ok ? (bRes.value as BoundsRecord | null) : null;
    boxes.push(bounds);

    const firedClasses: Vl5GlyphToken[] = [];
    const classifierErrors: Record<string, string> = {};
    for (const cls of VL4_GLYPH_ORDER) {
      const r = executeAcquiredProcedureById(
        ids.glyphProcIds[cls],
        { observation: maskImg, query: null },
        library,
        registry,
        budget,
      );
      if (!r.ok) {
        classifierErrors[cls] = r.errorCode ?? 'RUNTIME_ERROR';
      } else if (r.value === true) {
        firedClasses.push(cls);
      }
    }
    if (Object.keys(classifierErrors).length === 0 && firedClasses.length !== 1) {
      ambiguousComponents++;
    }
    components.push({ index: i, bounds, firedClasses, classifierErrors });
  }

  let ambiguousOrderPairs = 0;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const ab = executeAcquiredProcedureById(
        ids.leftOfProcId,
        { observation: boxes[i], query: boxes[j] },
        library,
        registry,
        budget,
      );
      const ba = executeAcquiredProcedureById(
        ids.leftOfProcId,
        { observation: boxes[j], query: boxes[i] },
        library,
        registry,
        budget,
      );
      if (ab.ok && ba.ok && ab.value === ba.value) {
        ambiguousOrderPairs++;
      }
    }
  }

  return {
    ok: true,
    components,
    ambiguousOrderPairs,
    ambiguousComponents,
  };
}

/**
 * Evaluates a retained executable reader procedure (`image -> list<str>`) on a
 * raw image against expected tokens, separating missing dependencies, execution
 * limits, ambiguous horizontal order, ambiguous classification, and incorrect
 * strings.
 */
export function evaluateExecutableStringReader(
  image: GrayscaleImage,
  expectedTokens: readonly string[],
  readerProcId: string,
  library: ProcedureLibrary,
  registry: PrimitiveRegistry,
  diagIds: {
    readonly groupProcId: string;
    readonly boundsProcId: string;
    readonly leftOfProcId: string;
    readonly glyphProcIds: Readonly<Record<Vl5GlyphToken, string>>;
  },
  budget: ExecutionBudget = DEFAULT_EXECUTION_BUDGET,
): Vl5ReadEvaluation {
  const execRes = executeAcquiredProcedureById(
    readerProcId,
    { observation: image, query: null },
    library,
    registry,
    budget,
  );
  const diag = inspectComponentsDiagnostics(image, library, registry, diagIds, budget);

  if (!execRes.ok || !Array.isArray(execRes.value)) {
    return {
      ok: false,
      category: classifyErrorCategory(execRes.errorCode),
      tokens: null,
      errorCode: execRes.errorCode ?? 'RUNTIME_ERROR',
      stepsUsed: execRes.stepsUsed,
      calledProcIds: execRes.calledProcIds,
      componentCount: diag.components.length,
      ambiguousOrderPairs: diag.ambiguousOrderPairs,
      ambiguousComponents: diag.ambiguousComponents,
      componentDiagnostics: diag.components,
    };
  }

  const tokens = execRes.value as string[];
  const exact =
    tokens.length === expectedTokens.length &&
    tokens.every((t, i) => t === expectedTokens[i]);

  let category: Vl5OutcomeCategory;
  if (diag.ambiguousOrderPairs > 0) {
    category = 'ambiguous_order';
  } else if (diag.ambiguousComponents > 0 || tokens.includes('?')) {
    category = 'ambiguous_classification';
  } else if (exact) {
    category = 'exact_match';
  } else {
    category = 'incorrect_string';
  }

  return {
    ok: exact && category === 'exact_match',
    category,
    tokens,
    stepsUsed: execRes.stepsUsed,
    calledProcIds: execRes.calledProcIds,
    componentCount: diag.components.length,
    ambiguousOrderPairs: diag.ambiguousOrderPairs,
    ambiguousComponents: diag.ambiguousComponents,
    componentDiagnostics: diag.components,
  };
}

/**
 * Explicitly disclosed **SUPPLIED REFERENCE BASELINE** (NOT a learned reader):
 * hand-wired JS harness that invokes retained `VL2_GROUP_8`, `coords_to_mask_image`,
 * `VL1_BOUNDS_2`, `VL3_LEFT_OF_10`, and the four VL4 discriminators, sorting in
 * TypeScript and assembling tokens externally. Used purely as a reference
 * comparator alongside raw group order and ECN's learned executable reader.
 */
export function runSuppliedReferenceStringReader(
  image: GrayscaleImage,
  expectedTokens: readonly string[],
  library: ProcedureLibrary,
  registry: PrimitiveRegistry,
  ids: {
    readonly groupProcId: string;
    readonly boundsProcId: string;
    readonly leftOfProcId: string;
    readonly glyphProcIds: Readonly<Record<Vl5GlyphToken, string>>;
  },
  direction: 'ltr' | 'rtl' = 'ltr',
  budget: ExecutionBudget = DEFAULT_EXECUTION_BUDGET,
): {
  readonly ok: boolean;
  readonly category: Vl5OutcomeCategory;
  readonly rawTokens: readonly string[] | null;
  readonly orderedTokens: readonly string[] | null;
  readonly errorCode?: string;
  readonly totalSteps: number;
  readonly componentCount: number;
} {
  let totalSteps = 0;
  const gRes = executeAcquiredProcedureById(
    ids.groupProcId,
    { observation: image, query: null },
    library,
    registry,
    budget,
  );
  totalSteps += gRes.stepsUsed;
  if (!gRes.ok || !Array.isArray(gRes.value)) {
    return {
      ok: false,
      category: classifyErrorCategory(gRes.errorCode),
      rawTokens: null,
      orderedTokens: null,
      errorCode: gRes.errorCode,
      totalSteps,
      componentCount: 0,
    };
  }

  const isolateOp = registry.operations.find((op) => op.op === 'coords_to_mask_image')!;
  const groups = gRes.value as PixelCoord[][];
  const entries: Array<{
    readonly bounds: BoundsRecord | null;
    readonly token: string;
    readonly ambiguous: boolean;
  }> = [];

  for (const g of groups) {
    const maskImg = isolateOp.execute([image, g]) as GrayscaleImage;
    const bRes = executeAcquiredProcedureById(
      ids.boundsProcId,
      { observation: maskImg, query: null },
      library,
      registry,
      budget,
    );
    totalSteps += bRes.stepsUsed;
    if (!bRes.ok) {
      return {
        ok: false,
        category: classifyErrorCategory(bRes.errorCode),
        rawTokens: null,
        orderedTokens: null,
        errorCode: bRes.errorCode,
        totalSteps,
        componentCount: groups.length,
      };
    }

    const fired: Vl5GlyphToken[] = [];
    for (const cls of VL4_GLYPH_ORDER) {
      const r = executeAcquiredProcedureById(
        ids.glyphProcIds[cls],
        { observation: maskImg, query: null },
        library,
        registry,
        budget,
      );
      totalSteps += r.stepsUsed;
      if (!r.ok) {
        return {
          ok: false,
          category: classifyErrorCategory(r.errorCode),
          rawTokens: null,
          orderedTokens: null,
          errorCode: r.errorCode,
          totalSteps,
          componentCount: groups.length,
        };
      }
      if (r.value === true) fired.push(cls);
    }

    entries.push({
      bounds: bRes.value as BoundsRecord | null,
      token: fired.length === 1 ? fired[0] : '?',
      ambiguous: fired.length !== 1,
    });
  }

  const rawTokens = entries.map((e) => e.token);

  // Pairwise strict order via VL3_LEFT_OF_10
  let ambiguousOrder = false;
  const rank = new Array<number>(entries.length).fill(0);
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const ab = executeAcquiredProcedureById(
        ids.leftOfProcId,
        { observation: entries[i].bounds, query: entries[j].bounds },
        library,
        registry,
        budget,
      );
      const ba = executeAcquiredProcedureById(
        ids.leftOfProcId,
        { observation: entries[j].bounds, query: entries[i].bounds },
        library,
        registry,
        budget,
      );
      totalSteps += ab.stepsUsed + ba.stepsUsed;
      if (!ab.ok || !ba.ok) {
        return {
          ok: false,
          category: classifyErrorCategory(ab.errorCode ?? ba.errorCode),
          rawTokens,
          orderedTokens: null,
          errorCode: ab.errorCode ?? ba.errorCode,
          totalSteps,
          componentCount: groups.length,
        };
      }
      if (ab.value === ba.value) {
        ambiguousOrder = true;
      } else if (ab.value === true) {
        rank[j]++;
      } else {
        rank[i]++;
      }
    }
  }

  const orderedEntries = entries
    .map((e, i) => ({ e, r: rank[i] }))
    .sort((a, b) => (direction === 'ltr' ? a.r - b.r : b.r - a.r))
    .map((x) => x.e);
  const orderedTokens = orderedEntries.map((e) => e.token);

  const expected =
    direction === 'ltr' ? expectedTokens : [...expectedTokens].reverse();
  const exact =
    orderedTokens.length === expected.length &&
    orderedTokens.every((t, i) => t === expected[i]);

  let category: Vl5OutcomeCategory;
  if (ambiguousOrder) {
    category = 'ambiguous_order';
  } else if (entries.some((e) => e.ambiguous)) {
    category = 'ambiguous_classification';
  } else if (exact) {
    category = 'exact_match';
  } else {
    category = 'incorrect_string';
  }

  return {
    ok: exact && category === 'exact_match',
    category,
    rawTokens,
    orderedTokens,
    totalSteps,
    componentCount: groups.length,
  };
}
