/**
 * Visual Substrate & Disclosed Elementary Operation Floor for VL0–VL1
 * (`src/vision/learning/visualPrimitives.ts`).
 *
 * All visual semantics stay strictly inside `src/vision/learning/` — zero
 * imports from this directory exist in `src/core/` or `src/learning/`.
 *
 * Supplied floor (`vl0-floor-v1`):
 *   - Input access: `img_width`, `img_height`, `pixel_at`, `all_coords`
 *   - Spatial access: `coord_x`, `coord_y`
 *   - Scalar logic: `lt`, `le`, `gt`, `ge`, `eq_num`, `add`, `sub`, `min_num`,
 *     `max_num`, `and`, `or`, `not`
 *   - Collections: `list_len`, `list_is_empty`, `list_head` (plus generic AST
 *     combinators `filter`, `map`, `reduce` from `src/learning/`)
 *   - Data construction: `make_bounds`, `null_bounds`
 *   - Legal scalar constants: `0, 1, 32, 64, 96, 128, 160, 192, 224`
 *
 * Explicitly NOT supplied: no thresholding solver, no mark detector, no
 * bounding-box routine, no connected components, no OCR backend.
 */

import {
  OutputEvaluation,
  PrimitiveOpSpec,
  PrimitiveRegistry,
  TypedConstantSpec,
} from '../../learning/procedureTypes';
import { encodePngRgba } from '../planarSceneRenderer';
import { decodeAndValidateOpaquePng } from '../planarPerceptionAdapter';

export const VISUAL_FLOOR_VERSION = 'vl0-floor-v1';

export interface GrayscaleImage {
  readonly width: number;
  readonly height: number;
  /** Row-major 8-bit luminance values [0..255], length = width * height. */
  readonly pixels: Uint8Array;
}

export interface PixelCoord {
  readonly x: number;
  readonly y: number;
}

export interface BoundsRecord {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

// ── Opaque PNG Interop (reusing existing opaque-only PNG codec) ──────────────

export function grayscaleImageToOpaquePng(img: GrayscaleImage): Buffer {
  const rgba = new Uint8Array(img.width * img.height * 4);
  for (let i = 0; i < img.width * img.height; i++) {
    const v = img.pixels[i];
    rgba[i * 4] = v;
    rgba[i * 4 + 1] = v;
    rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = 255;
  }
  return encodePngRgba(img.width, img.height, rgba);
}

/**
 * Decodes an opaque PNG buffer into a `GrayscaleImage`. Enforces opaque-only
 * PNG validation up front (`UnsupportedTransparencyError` on `tRNS` or any
 * pixel with `alpha < 255`).
 */
export function opaquePngToGrayscaleImage(pngBuffer: Buffer): GrayscaleImage {
  const decoded = decodeAndValidateOpaquePng(pngBuffer);
  const pixels = new Uint8Array(decoded.width * decoded.height);
  for (let i = 0; i < decoded.width * decoded.height; i++) {
    const r = decoded.rgba[i * 4];
    const g = decoded.rgba[i * 4 + 1];
    const b = decoded.rgba[i * 4 + 2];
    pixels[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  return { width: decoded.width, height: decoded.height, pixels };
}

// ── Disclosed Elementary Visual Operations ───────────────────────────────────

export const VISUAL_SCALAR_CONSTANTS: readonly TypedConstantSpec[] = Object.freeze([
  { value: 0, type: 'num' },
  { value: 1, type: 'num' },
  { value: 32, type: 'num' },
  { value: 64, type: 'num' },
  { value: 96, type: 'num' },
  { value: 128, type: 'num' },
  { value: 160, type: 'num' },
  { value: 192, type: 'num' },
  { value: 224, type: 'num' },
]);

export const VISUAL_PRIMITIVE_OPS: readonly PrimitiveOpSpec[] = Object.freeze([
  // Input access
  {
    op: 'img_width',
    family: 'input_access',
    argTypes: ['image'],
    returnType: 'num',
    description: 'Returns image width in pixels',
    execute: ([img]) => (img as GrayscaleImage).width,
  },
  {
    op: 'img_height',
    family: 'input_access',
    argTypes: ['image'],
    returnType: 'num',
    description: 'Returns image height in pixels',
    execute: ([img]) => (img as GrayscaleImage).height,
  },
  {
    op: 'pixel_at',
    family: 'input_access',
    argTypes: ['image', 'coord'],
    returnType: 'num',
    description: 'Returns grayscale intensity [0..255] at coordinate (x, y)',
    execute: ([img, coord]) => {
      const im = img as GrayscaleImage;
      const c = coord as PixelCoord;
      if (c.x < 0 || c.x >= im.width || c.y < 0 || c.y >= im.height) {
        throw new Error(`Coordinate out of bounds: (${c.x}, ${c.y})`);
      }
      return im.pixels[c.y * im.width + c.x];
    },
  },
  {
    op: 'all_coords',
    family: 'input_access',
    argTypes: ['image'],
    returnType: 'list<coord>',
    description: 'Enumerates all (x, y) pixel coordinates in row-major order',
    execute: ([img]) => {
      const im = img as GrayscaleImage;
      const out: PixelCoord[] = new Array(im.width * im.height);
      let idx = 0;
      for (let y = 0; y < im.height; y++) {
        for (let x = 0; x < im.width; x++) {
          out[idx++] = { x, y };
        }
      }
      return out;
    },
  },

  // Spatial access
  {
    op: 'coord_x',
    family: 'spatial_access',
    argTypes: ['coord'],
    returnType: 'num',
    description: 'Extracts x coordinate from a PixelCoord',
    execute: ([coord]) => (coord as PixelCoord).x,
  },
  {
    op: 'coord_y',
    family: 'spatial_access',
    argTypes: ['coord'],
    returnType: 'num',
    description: 'Extracts y coordinate from a PixelCoord',
    execute: ([coord]) => (coord as PixelCoord).y,
  },

  // Scalar logic & arithmetic
  {
    op: 'lt',
    family: 'scalar_logic',
    argTypes: ['num', 'num'],
    returnType: 'bool',
    role: 'comparison',
    dualOp: 'gt',
    description: 'Strict less-than comparison (a < b)',
    execute: ([a, b]) => (a as number) < (b as number),
  },
  {
    op: 'le',
    family: 'scalar_logic',
    argTypes: ['num', 'num'],
    returnType: 'bool',
    role: 'comparison',
    dualOp: 'ge',
    description: 'Less-than-or-equal comparison (a <= b)',
    execute: ([a, b]) => (a as number) <= (b as number),
  },
  {
    op: 'gt',
    family: 'scalar_logic',
    argTypes: ['num', 'num'],
    returnType: 'bool',
    role: 'comparison',
    dualOp: 'lt',
    description: 'Strict greater-than comparison (a > b)',
    execute: ([a, b]) => (a as number) > (b as number),
  },
  {
    op: 'ge',
    family: 'scalar_logic',
    argTypes: ['num', 'num'],
    returnType: 'bool',
    role: 'comparison',
    dualOp: 'le',
    description: 'Greater-than-or-equal comparison (a >= b)',
    execute: ([a, b]) => (a as number) >= (b as number),
  },
  {
    op: 'eq_num',
    family: 'scalar_logic',
    argTypes: ['num', 'num'],
    returnType: 'bool',
    role: 'comparison',
    description: 'Numeric equality (a === b)',
    execute: ([a, b]) => (a as number) === (b as number),
  },
  {
    op: 'add',
    family: 'scalar_logic',
    argTypes: ['num', 'num'],
    returnType: 'num',
    role: 'reducer_binary',
    description: 'Numeric addition (a + b)',
    execute: ([a, b]) => (a as number) + (b as number),
  },
  {
    op: 'sub',
    family: 'scalar_logic',
    argTypes: ['num', 'num'],
    returnType: 'num',
    description: 'Numeric subtraction (a - b)',
    execute: ([a, b]) => (a as number) - (b as number),
  },
  {
    op: 'min_num',
    family: 'scalar_logic',
    argTypes: ['num', 'num'],
    returnType: 'num',
    role: 'reducer_binary',
    description: 'Minimum of two numbers',
    execute: ([a, b]) => Math.min(a as number, b as number),
  },
  {
    op: 'max_num',
    family: 'scalar_logic',
    argTypes: ['num', 'num'],
    returnType: 'num',
    role: 'reducer_binary',
    description: 'Maximum of two numbers',
    execute: ([a, b]) => Math.max(a as number, b as number),
  },
  {
    op: 'and',
    family: 'scalar_logic',
    argTypes: ['bool', 'bool'],
    returnType: 'bool',
    role: 'boolean_binary',
    description: 'Boolean conjunction (a && b)',
    execute: ([a, b]) => Boolean(a) && Boolean(b),
  },
  {
    op: 'or',
    family: 'scalar_logic',
    argTypes: ['bool', 'bool'],
    returnType: 'bool',
    role: 'boolean_binary',
    description: 'Boolean disjunction (a || b)',
    execute: ([a, b]) => Boolean(a) || Boolean(b),
  },
  {
    op: 'not',
    family: 'scalar_logic',
    argTypes: ['bool'],
    returnType: 'bool',
    role: 'boolean_unary',
    description: 'Boolean negation (!a)',
    execute: ([a]) => !Boolean(a),
  },

  // Collection primitives
  {
    op: 'list_len_coord',
    family: 'collection',
    argTypes: ['list<coord>'],
    returnType: 'num',
    description: 'Number of coordinates in a list<coord>',
    execute: ([xs]) => (xs as readonly unknown[]).length,
  },
  {
    op: 'list_is_empty_coord',
    family: 'collection',
    argTypes: ['list<coord>'],
    returnType: 'bool',
    role: 'list_is_empty',
    description: 'True iff list<coord> has length 0',
    execute: ([xs]) => (xs as readonly unknown[]).length === 0,
  },
  {
    op: 'list_head_num',
    family: 'collection',
    argTypes: ['list<num>'],
    returnType: 'num',
    role: 'list_head',
    description: 'First numeric element of a non-empty list<num> (throws if empty)',
    execute: ([xs]) => {
      const arr = xs as readonly number[];
      if (arr.length === 0) {
        throw new Error('list_head_num called on empty list');
      }
      return arr[0];
    },
  },

  // Data construction
  {
    op: 'make_bounds',
    family: 'data_construction',
    argTypes: ['num', 'num', 'num', 'num'],
    returnType: 'option<bounds>',
    role: 'record_constructor',
    description: 'Constructs a BoundsRecord { minX, maxX, minY, maxY } from 4 numbers',
    execute: ([minX, maxX, minY, maxY]): BoundsRecord => ({
      minX: minX as number,
      maxX: maxX as number,
      minY: minY as number,
      maxY: maxY as number,
    }),
  },
  {
    op: 'null_bounds',
    family: 'data_construction',
    argTypes: [],
    returnType: 'option<bounds>',
    role: 'empty_constructor',
    description: 'Returns null representing absent/empty bounds',
    execute: () => null,
  },
]);

export function createVisualPrimitiveRegistry(): PrimitiveRegistry {
  return {
    domainId: 'vision-curriculum',
    floorVersion: VISUAL_FLOOR_VERSION,
    operations: VISUAL_PRIMITIVE_OPS,
    constants: VISUAL_SCALAR_CONSTANTS,
    listElementType: (t) => {
      const m = /^list<(.+)>$/.exec(t);
      return m ? m[1] : null;
    },
    makeListType: (elem) => `list<${elem}>`,
    fingerprintValue: (val) => {
      if (val === null) return 'null';
      if (typeof val === 'number' || typeof val === 'boolean' || typeof val === 'string') {
        return String(val);
      }
      if (Array.isArray(val)) {
        if (val.length === 0) return '[]';
        const sample = val.slice(0, 6).map((x) => JSON.stringify(x)).join(',');
        return `[len=${val.length}:${sample}]`;
      }
      return JSON.stringify(val);
    },
  };
}

// ── Disclosed VL2 Floor Extension (`vl2-floor-v1`) ───────────────────────────
// Supplied generic arithmetic (`mul`, `div`) and `option<bounds>` field/null
// accessors layered strictly on top of `vl0-floor-v1`. Disclosed openly as
// supplied substrate knowledge — NOT discovered by ECN.
// Explicitly NOT supplied: no bounding-box area, width/height span, occupancy,
// density, shape-classification, connected-components, or segmentation op.

export const VISUAL_V2_FLOOR_VERSION = 'vl2-floor-v1';

export const VISUAL_V2_EXTRA_OPS: readonly PrimitiveOpSpec[] = Object.freeze([
  {
    op: 'mul',
    family: 'scalar_logic',
    argTypes: ['num', 'num'],
    returnType: 'num',
    role: 'arithmetic_binary',
    commutative: true,
    description: 'Numeric multiplication (a * b)',
    execute: ([a, b]) => (a as number) * (b as number),
  },
  {
    op: 'div',
    family: 'scalar_logic',
    argTypes: ['num', 'num'],
    returnType: 'num',
    role: 'arithmetic_binary',
    description: 'Numeric division (a / b; throws on division by zero)',
    execute: ([a, b]) => {
      const denom = b as number;
      if (denom === 0) {
        throw new Error('Division by zero in div');
      }
      const res = (a as number) / denom;
      if (!Number.isFinite(res)) {
        throw new Error(`Non-finite quotient in div(${String(a)}, ${String(b)})`);
      }
      return res;
    },
  },
  {
    op: 'bounds_is_null',
    family: 'data_construction',
    argTypes: ['option<bounds>'],
    returnType: 'bool',
    role: 'option_is_null',
    description: 'True iff option<bounds> is null (absent/empty)',
    execute: ([b]) => b === null,
  },
  {
    op: 'bounds_min_x',
    family: 'spatial_access',
    argTypes: ['option<bounds>'],
    returnType: 'num',
    description: 'Reads minX from a non-null option<bounds> (throws if null)',
    execute: ([b]) => {
      if (b === null || typeof b !== 'object') {
        throw new Error('bounds_min_x called on null bounds');
      }
      return (b as BoundsRecord).minX;
    },
  },
  {
    op: 'bounds_max_x',
    family: 'spatial_access',
    argTypes: ['option<bounds>'],
    returnType: 'num',
    description: 'Reads maxX from a non-null option<bounds> (throws if null)',
    execute: ([b]) => {
      if (b === null || typeof b !== 'object') {
        throw new Error('bounds_max_x called on null bounds');
      }
      return (b as BoundsRecord).maxX;
    },
  },
  {
    op: 'bounds_min_y',
    family: 'spatial_access',
    argTypes: ['option<bounds>'],
    returnType: 'num',
    description: 'Reads minY from a non-null option<bounds> (throws if null)',
    execute: ([b]) => {
      if (b === null || typeof b !== 'object') {
        throw new Error('bounds_min_y called on null bounds');
      }
      return (b as BoundsRecord).minY;
    },
  },
  {
    op: 'bounds_max_y',
    family: 'spatial_access',
    argTypes: ['option<bounds>'],
    returnType: 'num',
    description: 'Reads maxY from a non-null option<bounds> (throws if null)',
    execute: ([b]) => {
      if (b === null || typeof b !== 'object') {
        throw new Error('bounds_max_y called on null bounds');
      }
      return (b as BoundsRecord).maxY;
    },
  },
]);

export const VISUAL_V2_PRIMITIVE_OPS: readonly PrimitiveOpSpec[] = Object.freeze([
  ...VISUAL_PRIMITIVE_OPS,
  ...VISUAL_V2_EXTRA_OPS,
]);

export function createVisualV2PrimitiveRegistry(): PrimitiveRegistry {
  const base = createVisualPrimitiveRegistry();
  return {
    ...base,
    floorVersion: VISUAL_V2_FLOOR_VERSION,
    operations: VISUAL_V2_PRIMITIVE_OPS,
    fingerprintValue: (val) => {
      if (typeof val === 'number') {
        return Number.isFinite(val) ? Number(val.toFixed(6)).toString() : String(val);
      }
      return base.fingerprintValue(val);
    },
  };
}

// ── Disclosed VL2 Grouping Floor Extension (`vl2-group-floor-v1`) ────────────
// Adds elementary scalar absolute value (`abs`), generic list / nested-list
// constructors & accessors (`empty_coords`, `prepend_coord`, `empty_groups`,
// `prepend_group`, `flatten_coords`, `list_is_empty_group`, `list_len_group`),
// and one explicitly disclosed mask-backed image adapter (`coords_to_mask_image`)
// so retained image-input procedures (`VL1_MASK_1`, `VL1_BOUNDS_2`,
// `VL2_OCCUPANCY_3`, `VL2_IS_FILLED_4`) execute directly on each group's pixels
// while preserving exact image dimensions, coordinates, and intensities.
//
// Explicitly NOT supplied: no connected-component solver, flood-fill, BFS/DFS,
// union-find, adjacency predicate, or segmentation routine.

export const VISUAL_V2_GROUP_FLOOR_VERSION = 'vl2-group-floor-v1';

export const VISUAL_V2_GROUP_EXTRA_OPS: readonly PrimitiveOpSpec[] = Object.freeze([
  {
    op: 'abs',
    family: 'scalar_logic',
    argTypes: ['num'],
    returnType: 'num',
    role: 'arithmetic_unary',
    description: 'Numeric absolute value (|a|)',
    execute: ([a]) => Math.abs(a as number),
  },
  {
    op: 'empty_coords',
    family: 'collection',
    argTypes: [],
    returnType: 'list<coord>',
    role: 'empty_constructor',
    description: 'Returns an empty coordinate list []',
    execute: (): PixelCoord[] => [],
  },
  {
    op: 'prepend_coord',
    family: 'collection',
    argTypes: ['coord', 'list<coord>'],
    returnType: 'list<coord>',
    description: 'Prepends a coordinate to the front of a list<coord>',
    execute: ([c, xs]): PixelCoord[] => [c as PixelCoord, ...(xs as readonly PixelCoord[])],
  },
  {
    op: 'empty_groups',
    family: 'collection',
    argTypes: [],
    returnType: 'list<list<coord>>',
    role: 'empty_constructor',
    description: 'Returns an empty nested list of coordinate groups []',
    execute: (): PixelCoord[][] => [],
  },
  {
    op: 'prepend_group',
    family: 'collection',
    argTypes: ['list<coord>', 'list<list<coord>>'],
    returnType: 'list<list<coord>>',
    description: 'Prepends a coordinate list to the front of a list<list<coord>>',
    execute: ([g, gs]): PixelCoord[][] => [
      [...(g as readonly PixelCoord[])],
      ...(gs as readonly (readonly PixelCoord[])[]).map((x) => [...x]),
    ],
  },
  {
    op: 'flatten_coords',
    family: 'collection',
    argTypes: ['list<list<coord>>'],
    returnType: 'list<coord>',
    description: 'Concatenates a list<list<coord>> one level into a flat list<coord>',
    execute: ([gs]): PixelCoord[] => {
      const out: PixelCoord[] = [];
      for (const g of gs as readonly (readonly PixelCoord[])[]) {
        for (const c of g) out.push(c);
      }
      return out;
    },
  },
  {
    op: 'list_is_empty_group',
    family: 'collection',
    argTypes: ['list<list<coord>>'],
    returnType: 'bool',
    role: 'list_is_empty',
    description: 'True iff list<list<coord>> has length 0',
    execute: ([gs]) => (gs as readonly unknown[]).length === 0,
  },
  {
    op: 'list_len_group',
    family: 'collection',
    argTypes: ['list<list<coord>>'],
    returnType: 'num',
    description: 'Number of groups in a list<list<coord>>',
    execute: ([gs]) => (gs as readonly unknown[]).length,
  },
  {
    op: 'coords_to_mask_image',
    family: 'input_access',
    argTypes: ['image', 'list<coord>'],
    returnType: 'image',
    description:
      'Disclosed mask-backed image adapter: copies original intensities of coords onto a neutral light (255) canvas preserving exact image width, height, and (x, y) coordinates',
    execute: ([img, coords]): GrayscaleImage => {
      const im = img as GrayscaleImage;
      const pixels = new Uint8Array(im.width * im.height);
      pixels.fill(255);
      for (const c of coords as readonly PixelCoord[]) {
        if (c.x < 0 || c.x >= im.width || c.y < 0 || c.y >= im.height) {
          throw new Error(`coords_to_mask_image coordinate out of bounds: (${c.x}, ${c.y})`);
        }
        const idx = c.y * im.width + c.x;
        pixels[idx] = im.pixels[idx];
      }
      return { width: im.width, height: im.height, pixels };
    },
  },
]);

export const VISUAL_V2_GROUP_PRIMITIVE_OPS: readonly PrimitiveOpSpec[] = Object.freeze([
  ...VISUAL_V2_PRIMITIVE_OPS,
  ...VISUAL_V2_GROUP_EXTRA_OPS,
]);

export function createVisualV2GroupPrimitiveRegistry(): PrimitiveRegistry {
  const v2 = createVisualV2PrimitiveRegistry();
  return {
    ...v2,
    floorVersion: VISUAL_V2_GROUP_FLOOR_VERSION,
    operations: VISUAL_V2_GROUP_PRIMITIVE_OPS,
    fingerprintValue: (val) => {
      if (typeof val === 'number') {
        return Number.isFinite(val) ? Number(val.toFixed(6)).toString() : String(val);
      }
      if (Array.isArray(val)) {
        // Exact serialization for small training coordinate lists & partitions
        // prevents false observational-equivalence collisions beyond index 6.
        return JSON.stringify(val);
      }
      return v2.fingerprintValue(val);
    },
  };
}

// ── Disclosed VL3 Image-Plane Relations Floor Extension (`vl3-floor-v1`) ─────
// Adds ONE elementary collection accessor (`list_head_group`, exact sibling of
// `list_head_num` from `vl0-floor-v1`) so acquired downstream predicates can
// extract the first group from a non-empty `list<list<coord>>` and guard empty
// lists via `list_is_empty_group`.
//
// Explicitly NOT supplied: no `left_of`, `above`, `contains`, `overlaps`,
// interval-comparison, or spatial-relation primitive. Those predicates are
// acquired by ECN from elementary `bounds_*` accessors and comparisons.

export const VISUAL_V3_FLOOR_VERSION = 'vl3-floor-v1';

export const VISUAL_V3_EXTRA_OPS: readonly PrimitiveOpSpec[] = Object.freeze([
  {
    op: 'list_head_group',
    family: 'collection',
    argTypes: ['list<list<coord>>'],
    returnType: 'list<coord>',
    role: 'list_head',
    description: 'First coordinate group of a non-empty list<list<coord>> (throws on empty list)',
    execute: ([gs]): PixelCoord[] => {
      const arr = gs as readonly (readonly PixelCoord[])[];
      if (arr.length === 0) {
        throw new Error('list_head_group called on empty list');
      }
      return [...arr[0]];
    },
  },
]);

export const VISUAL_V3_PRIMITIVE_OPS: readonly PrimitiveOpSpec[] = Object.freeze([
  ...VISUAL_V2_GROUP_PRIMITIVE_OPS,
  ...VISUAL_V3_EXTRA_OPS,
]);

export function createVisualV3PrimitiveRegistry(): PrimitiveRegistry {
  const v2g = createVisualV2GroupPrimitiveRegistry();
  return {
    ...v2g,
    floorVersion: VISUAL_V3_FLOOR_VERSION,
    operations: VISUAL_V3_PRIMITIVE_OPS,
  };
}

// ── Disclosed VL5 Short-Strings Floor Extension (`vl5-floor-v1`) ─────────────
// Layers strictly on top of `vl3-floor-v1` (preserving all earlier floors).
// Adds ONLY:
//   - 3 elementary `list<image>` constructors/concatenation (exact siblings of
//     `empty_coords`/`prepend_coord`/`empty_groups`/`prepend_group`):
//     `empty_images`, `prepend_image`, `concat_images`
//   - 5 taught symbol-token string constants (`'I'`, `'L'`, `'MIRROR_L'`, `'O'`, `'?'`)
//     representing arbitrary human symbol names + unresolved token `'?'`.
//
// Explicitly NOT supplied: no sorting primitive, no reading-order routine, no
// string-assembly/OCR/template-matching primitive, no glyph-to-token switch.
// Those procedures are acquired by ECN from elementary ops and retained VL1–VL4
// procedures through `ProcedureLearner`.

export const VISUAL_V5_FLOOR_VERSION = 'vl5-floor-v1';

export const VISUAL_V5_EXTRA_OPS: readonly PrimitiveOpSpec[] = Object.freeze([
  {
    op: 'empty_images',
    family: 'collection',
    argTypes: [],
    returnType: 'list<image>',
    role: 'empty_constructor',
    description: 'Returns an empty image list []',
    execute: (): GrayscaleImage[] => [],
  },
  {
    op: 'prepend_image',
    family: 'collection',
    argTypes: ['image', 'list<image>'],
    returnType: 'list<image>',
    description: 'Prepends an image to the front of a list<image>',
    execute: ([img, imgs]): GrayscaleImage[] => [
      img as GrayscaleImage,
      ...(imgs as readonly GrayscaleImage[]),
    ],
  },
  {
    op: 'concat_images',
    family: 'collection',
    argTypes: ['list<image>', 'list<image>'],
    returnType: 'list<image>',
    description: 'Concatenates two list<image> values preserving element order',
    execute: ([xs, ys]): GrayscaleImage[] => [
      ...(xs as readonly GrayscaleImage[]),
      ...(ys as readonly GrayscaleImage[]),
    ],
  },
]);

export const VISUAL_V5_TOKEN_CONSTANTS: readonly TypedConstantSpec[] = Object.freeze([
  { value: 'I', type: 'str' },
  { value: 'L', type: 'str' },
  { value: 'MIRROR_L', type: 'str' },
  { value: 'O', type: 'str' },
  { value: '?', type: 'str' },
]);

export const VISUAL_V5_PRIMITIVE_OPS: readonly PrimitiveOpSpec[] = Object.freeze([
  ...VISUAL_V3_PRIMITIVE_OPS,
  ...VISUAL_V5_EXTRA_OPS,
]);

export const VISUAL_V5_CONSTANTS: readonly TypedConstantSpec[] = Object.freeze([
  ...VISUAL_SCALAR_CONSTANTS,
  ...VISUAL_V5_TOKEN_CONSTANTS,
]);

export function canonicalImageKey(img: GrayscaleImage): string {
  return `${img.width}x${img.height}:${Buffer.from(img.pixels).toString('base64')}`;
}

function isGrayscaleImageLike(val: unknown): val is GrayscaleImage {
  return (
    val !== null &&
    typeof val === 'object' &&
    typeof (val as GrayscaleImage).width === 'number' &&
    typeof (val as GrayscaleImage).height === 'number' &&
    (val as GrayscaleImage).pixels instanceof Uint8Array
  );
}

export function createVisualV5PrimitiveRegistry(): PrimitiveRegistry {
  const v3 = createVisualV3PrimitiveRegistry();
  const fpValue = (val: unknown): string => {
    if (val === null) return 'null';
    if (typeof val === 'number') {
      return Number.isFinite(val) ? Number(val.toFixed(6)).toString() : String(val);
    }
    if (typeof val === 'boolean' || typeof val === 'string') {
      return JSON.stringify(val);
    }
    if (isGrayscaleImageLike(val)) {
      return canonicalImageKey(val);
    }
    if (Array.isArray(val)) {
      return `[${val.map(fpValue).join(',')}]`;
    }
    return JSON.stringify(val);
  };
  return {
    ...v3,
    floorVersion: VISUAL_V5_FLOOR_VERSION,
    operations: VISUAL_V5_PRIMITIVE_OPS,
    constants: VISUAL_V5_CONSTANTS,
    fingerprintValue: fpValue,
  };
}

// ── Teacher-Only Feedback Evaluators (Never Exposed to Candidate Execution) ──

function coordKey(c: PixelCoord): string {
  return `${c.x},${c.y}`;
}

export function evaluateCoordMaskOutput(
  actual: unknown,
  expected: { readonly coords: readonly PixelCoord[]; readonly totalPixels: number },
  executionOk: boolean,
  errorCode?: string,
): OutputEvaluation {
  if (!executionOk || !Array.isArray(actual)) {
    return {
      exactMatch: false,
      score: 0,
      failureTags: [errorCode ? `exec_${errorCode.toLowerCase()}` : 'invalid_output'],
      summary: `Execution failed (${errorCode ?? 'non-array output'})`,
    };
  }

  const predCoords = actual as PixelCoord[];
  const predSet = new Set(predCoords.map(coordKey));
  const expSet = new Set(expected.coords.map(coordKey));

  // Empty expected mask case
  if (expSet.size === 0) {
    if (predSet.size === 0) {
      return { exactMatch: true, score: 1, failureTags: [], summary: 'Exact empty mask match' };
    }
    const tags: string[] = ['too_many_selected'];
    if (predSet.size === expected.totalPixels) {
      tags.push('polarity_inverted');
    }
    return {
      exactMatch: false,
      score: 0,
      failureTags: tags,
      summary: `Expected empty mask (0 px), predicted ${predSet.size}/${expected.totalPixels} px`,
    };
  }

  let inter = 0;
  for (const k of predSet) {
    if (expSet.has(k)) inter++;
  }
  const union = predSet.size + expSet.size - inter;
  const iou = union > 0 ? inter / union : 0;

  if (inter === expSet.size && predSet.size === expSet.size) {
    return {
      exactMatch: true,
      score: 1,
      failureTags: [],
      summary: `Exact match (${expSet.size} px)`,
    };
  }

  const tags: string[] = [];
  // Detect complement selection: 0 overlap with expected and covers ~all background pixels!
  const complementSize = expected.totalPixels - expSet.size;
  if (inter === 0 && Math.abs(predSet.size - complementSize) <= Math.max(2, Math.floor(complementSize * 0.05))) {
    tags.push('polarity_inverted');
  } else if (predSet.size > expSet.size) {
    tags.push('too_many_selected');
  } else if (predSet.size < expSet.size) {
    tags.push('too_few_selected');
  } else {
    tags.push('mask_mismatch');
  }

  return {
    exactMatch: false,
    score: Number(iou.toFixed(4)),
    failureTags: tags,
    summary: `Mask IoU=${iou.toFixed(3)} (pred=${predSet.size}, exp=${expSet.size}, inter=${inter})`,
  };
}

export function evaluateBoundsOutput(
  actual: unknown,
  expected: BoundsRecord | null,
  executionOk: boolean,
  errorCode?: string,
): OutputEvaluation {
  if (!executionOk) {
    const tags: string[] = [errorCode ? `exec_${errorCode.toLowerCase()}` : 'exec_error'];
    if (expected === null) {
      tags.push('empty_input_unhandled');
    }
    return {
      exactMatch: false,
      score: 0,
      failureTags: tags,
      summary: `Execution failed (${errorCode ?? 'error'})`,
    };
  }

  if (expected === null) {
    if (actual === null) {
      return { exactMatch: true, score: 1, failureTags: [], summary: 'Exact null bounds on empty image' };
    }
    return {
      exactMatch: false,
      score: 0,
      failureTags: ['empty_input_unhandled'],
      summary: `Expected null bounds on empty image, got ${JSON.stringify(actual)}`,
    };
  }

  if (actual === null || typeof actual !== 'object') {
    return {
      exactMatch: false,
      score: 0,
      failureTags: ['unexpected_null_bounds'],
      summary: `Expected bounds ${JSON.stringify(expected)}, got ${String(actual)}`,
    };
  }

  const b = actual as BoundsRecord;
  const fields: Array<keyof BoundsRecord> = ['minX', 'maxX', 'minY', 'maxY'];
  let fieldScore = 0;
  let exactFields = 0;

  for (const f of fields) {
    const aVal = b[f];
    const eVal = expected[f];
    if (typeof aVal !== 'number' || !Number.isFinite(aVal)) continue;
    if (aVal === eVal) {
      exactFields++;
      fieldScore += 1.0;
    } else {
      const diff = Math.abs(aVal - eVal);
      // Smooth proximity reward in [0..0.5) so coordinate search moves toward exact fields
      fieldScore += 0.5 / (1 + diff);
    }
  }

  const avgFieldScore = fieldScore / fields.length;
  const exactMatch = exactFields === 4;
  return {
    exactMatch,
    score: Number(avgFieldScore.toFixed(4)),
    failureTags: exactMatch ? [] : ['bounds_mismatch'],
    summary: exactMatch
      ? `Exact bounds ${JSON.stringify(b)}`
      : `Bounds mismatch: pred=${JSON.stringify(b)} vs exp=${JSON.stringify(expected)} (${exactFields}/4 fields exact)`,
  };
}

export const NUMERIC_TOLERANCE = 1e-6;

export function evaluateNumericDescriptorOutput(
  actual: unknown,
  expected: number,
  executionOk: boolean,
  errorCode?: string,
): OutputEvaluation {
  if (!executionOk) {
    const tags: string[] = [errorCode ? `exec_${errorCode.toLowerCase()}` : 'exec_error'];
    if (expected === 0) {
      tags.push('empty_input_unhandled');
    } else if (errorCode === 'RUNTIME_ERROR') {
      tags.push('denominator_too_small_or_zero');
    }
    return {
      exactMatch: false,
      score: 0,
      failureTags: tags,
      summary: `Execution failed (${errorCode ?? 'error'}) vs expected=${expected.toFixed(4)}`,
    };
  }

  if (typeof actual !== 'number' || !Number.isFinite(actual)) {
    return {
      exactMatch: false,
      score: 0,
      failureTags: ['invalid_numeric_output'],
      summary: `Non-finite or non-numeric output: ${String(actual)}`,
    };
  }

  const diff = Math.abs(actual - expected);
  if (diff <= NUMERIC_TOLERANCE) {
    return {
      exactMatch: true,
      score: 1,
      failureTags: [],
      summary: `Exact match (${actual.toFixed(4)})`,
    };
  }

  const tags: string[] = [];
  if (expected === 0) {
    tags.push('empty_input_unhandled');
  } else if (actual < 0) {
    tags.push('negative_value');
  } else if (expected <= 1 && actual > 1 + NUMERIC_TOLERANCE) {
    tags.push('denominator_too_small_or_zero');
  } else {
    tags.push('value_mismatch');
  }

  const score = Number((1 / (1 + diff)).toFixed(4));
  return {
    exactMatch: false,
    score,
    failureTags: tags,
    summary: `Numeric mismatch: pred=${actual.toFixed(4)} vs exp=${expected.toFixed(4)} (|diff|=${diff.toFixed(4)})`,
  };
}

export function evaluateBooleanOutput(
  actual: unknown,
  expected: boolean,
  executionOk: boolean,
  errorCode?: string,
): OutputEvaluation {
  if (!executionOk) {
    const tags: string[] = [errorCode ? `exec_${errorCode.toLowerCase()}` : 'exec_error'];
    if (!expected) {
      tags.push('empty_input_unhandled');
    }
    return {
      exactMatch: false,
      score: 0,
      failureTags: tags,
      summary: `Execution failed (${errorCode ?? 'error'}) vs expected=${String(expected)}`,
    };
  }

  if (typeof actual !== 'boolean') {
    return {
      exactMatch: false,
      score: 0,
      failureTags: ['invalid_bool_output'],
      summary: `Expected boolean, got ${String(actual)}`,
    };
  }

  if (actual === expected) {
    return {
      exactMatch: true,
      score: 1,
      failureTags: [],
      summary: `Exact boolean match (${String(actual)})`,
    };
  }

  return {
    exactMatch: false,
    score: 0,
    failureTags: ['bool_mismatch'],
    summary: `Boolean mismatch: pred=${String(actual)} vs exp=${String(expected)}`,
  };
}

/**
 * Canonical, order- and name-independent key for a coordinate group.
 */
export function canonicalGroupKey(group: readonly PixelCoord[]): string {
  return [...group]
    .map((c) => `${c.x},${c.y}`)
    .sort()
    .join(';');
}

/**
 * Teacher-only partition evaluator (NEVER exposed to candidate execution).
 * Evaluates a predicted `list<list<coord>>` against expected unordered groups
 * independently of group ordering, group IDs, or pixel ordering inside a group.
 * Enforces non-empty groups and disjoint pixel membership across groups.
 */
export function evaluateCoordPartitionOutput(
  actual: unknown,
  expectedGroups: readonly (readonly PixelCoord[])[],
  executionOk: boolean,
  errorCode?: string,
): OutputEvaluation {
  if (!executionOk || !Array.isArray(actual)) {
    return {
      exactMatch: false,
      score: 0,
      failureTags: [errorCode ? `exec_${errorCode.toLowerCase()}` : 'invalid_partition_output'],
      summary: `Execution failed (${errorCode ?? 'non-array output'})`,
    };
  }

  const predGroups: PixelCoord[][] = [];
  const seenPixels = new Set<string>();
  let hasEmptyGroup = false;
  let hasDuplicatePixel = false;

  for (const rawGroup of actual) {
    if (!Array.isArray(rawGroup)) {
      return {
        exactMatch: false,
        score: 0,
        failureTags: ['invalid_group_element'],
        summary: 'Partition contained a non-array group element',
      };
    }
    if (rawGroup.length === 0) {
      hasEmptyGroup = true;
      continue;
    }
    const cleanGroup: PixelCoord[] = [];
    for (const rawCoord of rawGroup) {
      if (
        !rawCoord ||
        typeof rawCoord !== 'object' ||
        typeof (rawCoord as PixelCoord).x !== 'number' ||
        typeof (rawCoord as PixelCoord).y !== 'number'
      ) {
        return {
          exactMatch: false,
          score: 0,
          failureTags: ['invalid_coord_element'],
          summary: 'Group contained a malformed coordinate element',
        };
      }
      const c = rawCoord as PixelCoord;
      const k = `${c.x},${c.y}`;
      if (seenPixels.has(k)) {
        hasDuplicatePixel = true;
      } else {
        seenPixels.add(k);
      }
      cleanGroup.push(c);
    }
    predGroups.push(cleanGroup);
  }

  const expKeys = expectedGroups.map(canonicalGroupKey).sort();
  const predKeys = predGroups.map(canonicalGroupKey).sort();

  const expPixelSet = new Set<string>();
  for (const g of expectedGroups) {
    for (const c of g) expPixelSet.add(`${c.x},${c.y}`);
  }

  if (
    !hasEmptyGroup &&
    !hasDuplicatePixel &&
    predKeys.length === expKeys.length &&
    predKeys.every((k, i) => k === expKeys[i])
  ) {
    return {
      exactMatch: true,
      score: 1,
      failureTags: [],
      summary: `Exact partition match (${expKeys.length} group(s), ${expPixelSet.size} px)`,
    };
  }

  const tags: string[] = [];
  if (hasEmptyGroup) tags.push('empty_group_produced');
  if (hasDuplicatePixel) tags.push('overlapping_groups');
  if (seenPixels.size < expPixelSet.size) tags.push('missing_pixels');
  if (seenPixels.size > expPixelSet.size) tags.push('extra_pixels');
  if (predGroups.length < expectedGroups.length) tags.push('over_merged');
  if (predGroups.length > expectedGroups.length) tags.push('under_merged');
  if (tags.length === 0) tags.push('partition_mismatch');

  // Smooth partial score: average of exact-group Jaccard and pixel-coverage IoU
  const expKeyCounts = new Map<string, number>();
  for (const k of expKeys) expKeyCounts.set(k, (expKeyCounts.get(k) ?? 0) + 1);
  let matchedGroups = 0;
  for (const k of predKeys) {
    const rem = expKeyCounts.get(k) ?? 0;
    if (rem > 0) {
      matchedGroups++;
      expKeyCounts.set(k, rem - 1);
    }
  }
  const groupUnion = predKeys.length + expKeys.length - matchedGroups;
  const groupJaccard = groupUnion > 0 ? matchedGroups / groupUnion : 0;

  let pixelInter = 0;
  for (const p of seenPixels) {
    if (expPixelSet.has(p)) pixelInter++;
  }
  const pixelUnion = seenPixels.size + expPixelSet.size - pixelInter;
  const pixelIou = pixelUnion > 0 ? pixelInter / pixelUnion : 0;

  let score = 0.65 * groupJaccard + 0.35 * pixelIou;
  if (hasEmptyGroup || hasDuplicatePixel) score *= 0.5;

  return {
    exactMatch: false,
    score: Number(score.toFixed(4)),
    failureTags: tags,
    summary: `Partition mismatch: pred=${predGroups.length} group(s) (${seenPixels.size} px) vs exp=${expectedGroups.length} group(s) (${expPixelSet.size} px), matchedGroups=${matchedGroups}/${expKeys.length}`,
  };
}

/**
 * Teacher-only order-independent evaluator for `list<image>` (used in VL5a-1
 * component isolation so group ordering is never presupposed or pre-sorted).
 */
export function evaluateImageListSetOutput(
  actual: unknown,
  expectedImages: readonly GrayscaleImage[],
  executionOk: boolean,
  errorCode?: string,
): OutputEvaluation {
  if (!executionOk || !Array.isArray(actual)) {
    return {
      exactMatch: false,
      score: 0,
      failureTags: [errorCode ? `exec_${errorCode.toLowerCase()}` : 'invalid_image_list'],
      summary: `Execution failed (${errorCode ?? 'non-array output'})`,
    };
  }
  const predKeys: string[] = [];
  for (const item of actual) {
    if (!isGrayscaleImageLike(item)) {
      return {
        exactMatch: false,
        score: 0,
        failureTags: ['invalid_image_element'],
        summary: 'Output list contained a non-image element',
      };
    }
    predKeys.push(canonicalImageKey(item));
  }
  const expKeys = expectedImages.map(canonicalImageKey).sort();
  const sortedPred = [...predKeys].sort();

  if (
    sortedPred.length === expKeys.length &&
    sortedPred.every((k, i) => k === expKeys[i])
  ) {
    return {
      exactMatch: true,
      score: 1,
      failureTags: [],
      summary: `Exact isolated-image set match (${expKeys.length} mark(s))`,
    };
  }

  const remaining = new Map<string, number>();
  for (const k of expKeys) remaining.set(k, (remaining.get(k) ?? 0) + 1);
  let matched = 0;
  for (const k of sortedPred) {
    const rem = remaining.get(k) ?? 0;
    if (rem > 0) {
      matched++;
      remaining.set(k, rem - 1);
    }
  }
  const union = sortedPred.length + expKeys.length - matched;
  const score = union > 0 ? matched / union : 0;
  return {
    exactMatch: false,
    score: Number(score.toFixed(4)),
    failureTags: ['image_set_mismatch'],
    summary: `Image set mismatch: pred=${sortedPred.length} vs exp=${expKeys.length} (matched=${matched})`,
  };
}

/**
 * Teacher-only order-sensitive evaluator for `list<image>` (used in VL5b-2
 * insertion step and VL5b-3 ordered mark sequence).
 */
export function evaluateOrderedImageListOutput(
  actual: unknown,
  expectedImages: readonly GrayscaleImage[],
  executionOk: boolean,
  errorCode?: string,
): OutputEvaluation {
  if (!executionOk || !Array.isArray(actual)) {
    return {
      exactMatch: false,
      score: 0,
      failureTags: [errorCode ? `exec_${errorCode.toLowerCase()}` : 'invalid_image_list'],
      summary: `Execution failed (${errorCode ?? 'non-array output'})`,
    };
  }
  const predKeys: string[] = [];
  for (const item of actual) {
    if (!isGrayscaleImageLike(item)) {
      return {
        exactMatch: false,
        score: 0,
        failureTags: ['invalid_image_element'],
        summary: 'Output list contained a non-image element',
      };
    }
    predKeys.push(canonicalImageKey(item));
  }
  const expKeys = expectedImages.map(canonicalImageKey);

  if (predKeys.length === expKeys.length && predKeys.every((k, i) => k === expKeys[i])) {
    return {
      exactMatch: true,
      score: 1,
      failureTags: [],
      summary: `Exact ordered-image sequence match (${expKeys.length} mark(s))`,
    };
  }

  const maxLen = Math.max(predKeys.length, expKeys.length);
  let posMatches = 0;
  for (let i = 0; i < Math.min(predKeys.length, expKeys.length); i++) {
    if (predKeys[i] === expKeys[i]) posMatches++;
  }
  const posScore = maxLen > 0 ? posMatches / maxLen : 0;

  // Check if same multiset but wrong order
  const sameSet =
    predKeys.length === expKeys.length &&
    [...predKeys].sort().every((k, i) => k === [...expKeys].sort()[i]);
  const tags: string[] = [];
  if (sameSet) {
    tags.push('order_mismatch');
  } else if (predKeys.length < expKeys.length) {
    tags.push('missing_elements');
  } else if (predKeys.length > expKeys.length) {
    tags.push('extra_elements');
  } else {
    tags.push('sequence_mismatch');
  }

  return {
    exactMatch: false,
    score: Number((sameSet ? 0.5 + 0.4 * posScore : 0.5 * posScore).toFixed(4)),
    failureTags: tags,
    summary: `Ordered image mismatch: pred=${predKeys.length} vs exp=${expKeys.length}, positional=${posMatches}/${maxLen}${sameSet ? ' (same marks, wrong order)' : ''}`,
  };
}

/**
 * Teacher-only exact string-token evaluator (used in VL5a-2 mark classification).
 */
export function evaluateTokenOutput(
  actual: unknown,
  expected: string,
  executionOk: boolean,
  errorCode?: string,
): OutputEvaluation {
  if (!executionOk) {
    return {
      exactMatch: false,
      score: 0,
      failureTags: [errorCode ? `exec_${errorCode.toLowerCase()}` : 'exec_error'],
      summary: `Execution failed (${errorCode ?? 'error'}) vs expected=${JSON.stringify(expected)}`,
    };
  }
  if (typeof actual !== 'string') {
    return {
      exactMatch: false,
      score: 0,
      failureTags: ['invalid_str_output'],
      summary: `Expected string token, got ${String(actual)}`,
    };
  }
  if (actual === expected) {
    return {
      exactMatch: true,
      score: 1,
      failureTags: [],
      summary: `Exact token match (${JSON.stringify(actual)})`,
    };
  }
  return {
    exactMatch: false,
    score: 0,
    failureTags: ['token_mismatch'],
    summary: `Token mismatch: pred=${JSON.stringify(actual)} vs exp=${JSON.stringify(expected)}`,
  };
}

/**
 * Teacher-only exact token-sequence evaluator for `list<str>` (used in VL5c).
 */
export function evaluateTokenSequenceOutput(
  actual: unknown,
  expected: readonly string[],
  executionOk: boolean,
  errorCode?: string,
): OutputEvaluation {
  if (!executionOk || !Array.isArray(actual)) {
    return {
      exactMatch: false,
      score: 0,
      failureTags: [errorCode ? `exec_${errorCode.toLowerCase()}` : 'invalid_token_list'],
      summary: `Execution failed (${errorCode ?? 'non-array output'})`,
    };
  }
  const pred: string[] = [];
  for (const item of actual) {
    if (typeof item !== 'string') {
      return {
        exactMatch: false,
        score: 0,
        failureTags: ['invalid_token_element'],
        summary: 'Token sequence contained a non-string element',
      };
    }
    pred.push(item);
  }

  if (pred.length === expected.length && pred.every((t, i) => t === expected[i])) {
    return {
      exactMatch: true,
      score: 1,
      failureTags: [],
      summary: `Exact token sequence match [${pred.join(' ')}]`,
    };
  }

  const maxLen = Math.max(pred.length, expected.length);
  let posMatches = 0;
  for (let i = 0; i < Math.min(pred.length, expected.length); i++) {
    if (pred[i] === expected[i]) posMatches++;
  }
  const sameMultiset =
    pred.length === expected.length &&
    [...pred].sort().every((t, i) => t === [...expected].sort()[i]);
  const tags: string[] = [];
  if (sameMultiset) {
    tags.push('order_mismatch');
  } else if (pred.length !== expected.length) {
    tags.push('length_mismatch');
  } else {
    tags.push('token_sequence_mismatch');
  }
  const posScore = maxLen > 0 ? posMatches / maxLen : 0;
  return {
    exactMatch: false,
    score: Number((sameMultiset ? 0.5 + 0.4 * posScore : 0.5 * posScore).toFixed(4)),
    failureTags: tags,
    summary: `Token sequence mismatch: pred=[${pred.join(' ')}] vs exp=[${expected.join(' ')}]`,
  };
}
