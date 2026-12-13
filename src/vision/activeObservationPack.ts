/**
 * Active-Observation DomainPack & Real-Pixel Inspection Primitives.
 *
 * Implements the "slicing the core" boundary:
 *   - Shared `UniversalECN` (`src/core/`) stays untouched and domain-agnostic.
 *   - This module supplies the vision-specific pixel inspection actions
 *     (4x coarse overview downsampling and 1x high-resolution local crops
 *     computed strictly from coarse detected bounding boxes) and a `DomainPack`
 *     (`active-obs`) that verifies candidate viewing rules experimentally on
 *     real rendered pixels.
 *
 * ZERO modifications to `src/core/` or `src/domains/spatialGeoPack.ts`.
 */

import { App, K, Term, V, collectVars, substitute, termEquals } from '../core/term';
import { DomainPack, SchematicRule, VerificationOutcome } from '../core/domainPack';
import {
  PLANAR_COLOR_PALETTE,
  PlanarSceneImageSpec,
  encodePngRgba,
  renderPlanarSceneToPng,
} from './planarSceneRenderer';
import {
  DetectedPlanarBox,
  PlanarAdapterOptions,
  PlanarPerceptionResult,
  assertOpaqueRgba,
  decodeAndValidateOpaquePng,
  extractPlanarObservationsFromPngBuffer,
} from './planarPerceptionAdapter';

export type InspectionActionName =
  | 'inspect_h_seam'
  | 'inspect_v_seam'
  | 'inspect_perimeter';

export const SUPPLIED_INSPECTION_ACTIONS: readonly InspectionActionName[] = Object.freeze([
  'inspect_h_seam',
  'inspect_v_seam',
  'inspect_perimeter',
]);

export interface HighResPlanarScene {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
  readonly png: Buffer;
}

export interface CropRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface InspectionExecutionResult {
  readonly action: InspectionActionName;
  readonly objects: readonly [string, string];
  readonly cropRect: CropRect;
  readonly cropPng: Buffer;
  readonly perception: PlanarPerceptionResult;
  readonly newlyResolvedObservations: readonly string[];
}

// ── Pure-TS Pixel Downsampling & Cropping ────────────────────────────────────

/**
 * Box-averages an opaque RGBA buffer by integer `factor` (default 4) to produce
 * a genuine lower-resolution overview PNG.
 */
export function downsampleRgba(
  rgba: Uint8Array,
  width: number,
  height: number,
  factor = 4,
): { width: number; height: number; rgba: Uint8Array; png: Buffer } {
  if (!Number.isInteger(factor) || factor < 1 || width % factor !== 0 || height % factor !== 0) {
    throw new Error(`Dimensions ${width}x${height} must be divisible by downsample factor ${factor}`);
  }
  if (rgba.length !== width * height * 4) {
    throw new Error(`RGBA buffer length ${rgba.length} does not match ${width}x${height}x4`);
  }
  // Enforce opaque-only contract before averaging can hide sparse alpha < 255 pixels
  assertOpaqueRgba(rgba);
  const outW = width / factor;
  const outH = height / factor;
  const out = new Uint8Array(outW * outH * 4);
  const blockPixels = factor * factor;

  for (let cy = 0; cy < outH; cy++) {
    for (let cx = 0; cx < outW; cx++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let dy = 0; dy < factor; dy++) {
        const py = cy * factor + dy;
        for (let dx = 0; dx < factor; dx++) {
          const px = cx * factor + dx;
          const srcIdx = (py * width + px) * 4;
          sr += rgba[srcIdx];
          sg += rgba[srcIdx + 1];
          sb += rgba[srcIdx + 2];
          sa += rgba[srcIdx + 3];
        }
      }
      const dstIdx = (cy * outW + cx) * 4;
      out[dstIdx] = Math.round(sr / blockPixels);
      out[dstIdx + 1] = Math.round(sg / blockPixels);
      out[dstIdx + 2] = Math.round(sb / blockPixels);
      out[dstIdx + 3] = Math.round(sa / blockPixels);
    }
  }

  return {
    width: outW,
    height: outH,
    rgba: out,
    png: encodePngRgba(outW, outH, out),
  };
}

/**
 * Extracts a 1x native-resolution RGBA sub-rectangle from a high-res image and
 * encodes it as a standalone PNG.
 */
export function cropRgbaToPng(
  rgba: Uint8Array,
  width: number,
  height: number,
  rect: CropRect,
): { cropRect: CropRect; rgba: Uint8Array; png: Buffer } {
  if (rgba.length !== width * height * 4) {
    throw new Error(`RGBA buffer length ${rgba.length} does not match ${width}x${height}x4`);
  }
  assertOpaqueRgba(rgba);
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(rect.x)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(rect.y)));
  const x1 = Math.max(x0 + 1, Math.min(width, Math.floor(rect.x + rect.width)));
  const y1 = Math.max(y0 + 1, Math.min(height, Math.floor(rect.y + rect.height)));
  const cw = x1 - x0;
  const ch = y1 - y0;
  const out = new Uint8Array(cw * ch * 4);

  for (let y = 0; y < ch; y++) {
    const srcStart = ((y0 + y) * width + x0) * 4;
    const dstStart = y * cw * 4;
    out.set(rgba.subarray(srcStart, srcStart + cw * 4), dstStart);
  }

  return {
    cropRect: { x: x0, y: y0, width: cw, height: ch },
    rgba: out,
    png: encodePngRgba(cw, ch, out),
  };
}

/**
 * Computes a 1x crop rectangle STRICTLY from coarse detected object bounds
 * (never from ground-truth scene specs), crops real high-resolution pixels,
 * encodes a PNG, and runs the fixed pixel-only adapter on that crop PNG.
 */
export function executeInspectionAction(
  hiResPng: Buffer,
  coarsePerception: PlanarPerceptionResult,
  action: InspectionActionName,
  objA: string,
  objB: string,
  options: {
    readonly zoomFactor?: number;
    readonly adapterOptions?: PlanarAdapterOptions;
  } = {},
): InspectionExecutionResult {
  const zoomFactor = options.zoomFactor ?? 4;
  // Validate the original source PNG (rejecting tRNS and any alpha < 255) before cropping
  const decoded = decodeAndValidateOpaquePng(hiResPng);
  const boxA: DetectedPlanarBox | undefined = coarsePerception.detectedObjects.find((o) => o.id === objA);
  const boxB: DetectedPlanarBox | undefined = coarsePerception.detectedObjects.find((o) => o.id === objB);

  let rawRect: CropRect;
  if (!boxA) {
    rawRect = { x: 0, y: 0, width: Math.min(32, decoded.width), height: Math.min(32, decoded.height) };
  } else {
    const aXMin = boxA.pixelBounds.xMin * zoomFactor;
    const aXMax = boxA.pixelBounds.xMax * zoomFactor;
    const aYMin = boxA.pixelBounds.yMin * zoomFactor;
    const aYMax = boxA.pixelBounds.yMax * zoomFactor;
    const aMidX = Math.floor((aXMin + aXMax) / 2);
    const aMidY = Math.floor((aYMin + aYMax) / 2);

    if (action === 'inspect_h_seam') {
      // Narrow horizontal strip centered vertically on A, spanning A's facing horizontal edge.
      const facingRight = !boxB || boxB.pixelBounds.xMin >= boxA.pixelBounds.xMin;
      const seamX = facingRight ? aXMax : aXMin;
      rawRect = {
        x: seamX - 24,
        y: aMidY - 14,
        width: 52,
        height: 28,
      };
    } else if (action === 'inspect_v_seam') {
      // Narrow vertical strip centered horizontally on A, spanning A's facing vertical edge.
      const facingDown = !boxB || boxB.pixelBounds.yMin >= boxA.pixelBounds.yMin;
      const seamY = facingDown ? aYMax : aYMin;
      rawRect = {
        x: aMidX - 14,
        y: seamY - 24,
        width: 28,
        height: 52,
      };
    } else {
      // Full-perimeter high-resolution crop around A's coarse silhouette (+4px margin).
      rawRect = {
        x: aXMin - 4,
        y: aYMin - 4,
        width: (aXMax - aXMin) + 8,
        height: (aYMax - aYMin) + 8,
      };
    }
  }

  const cropped = cropRgbaToPng(decoded.rgba, decoded.width, decoded.height, rawRect);
  const perception = extractPlanarObservationsFromPngBuffer(cropped.png, options.adapterOptions);

  // Guard against crop-border truncation artifacts:
  //   - A horizontal-seam crop for (objA, objB) can only certify horizontal
  //     relations ordered (objA, objB) where objA's right edge faces objB's left edge.
  //   - A vertical-seam crop for (objA, objB) can only certify vertical
  //     relations ordered (objA, objB) where objA's bottom edge faces objB's top edge.
  //   - A perimeter crop for (objA, objB) can only certify covers_xy(objA, objB)
  //     when objA's full silhouette is unclipped inside the crop.
  const existing = new Set(coarsePerception.certainObservations);
  const newlyResolvedObservations = perception.certainObservations.filter((obs) => {
    if (existing.has(obs)) return false;
    if (action === 'inspect_h_seam') {
      return obs === `left_of(${objA}, ${objB})` || obs === `touch_x(${objA}, ${objB})`;
    }
    if (action === 'inspect_v_seam') {
      return obs === `above(${objA}, ${objB})`;
    }
    const cropBoxA = perception.detectedObjects.find((o) => o.id === objA);
    const unclippedA = Boolean(
      cropBoxA &&
        cropBoxA.pixelBounds.xMin > 0 &&
        cropBoxA.pixelBounds.xMax < perception.imageWidth &&
        cropBoxA.pixelBounds.yMin > 0 &&
        cropBoxA.pixelBounds.yMax < perception.imageHeight,
    );
    return unclippedA && obs === `covers_xy(${objA}, ${objB})`;
  });

  return {
    action,
    objects: [objA, objB],
    cropRect: cropped.cropRect,
    cropPng: cropped.png,
    perception,
    newlyResolvedObservations,
  };
}

// ── Active-Observation Symbolic Terms & DomainPack ───────────────────────────

const OBS_PREDICATES = new Map<string, number>([
  ['uncertain_h', 2],
  ['uncertain_v', 2],
  ['uncertain_cov', 2],
  ['covers_xy', 2],
  ['query_3d', 2],
  ['choose_action', 3],
]);

const ACTION_CONSTS = new Set<string>(SUPPLIED_INSPECTION_ACTIONS);

export function parseActiveObsTerm(text: string): Term {
  const s = text.trim();
  const m = /^([a-z][a-z0-9_]*)\(([^()]*)\)$/.exec(s);
  if (!m) {
    throw new Error(`Invalid active-obs atom: ${text}`);
  }
  const op = m[1];
  const expectedArity = OBS_PREDICATES.get(op);
  if (expectedArity === undefined) {
    throw new Error(`Unknown active-obs predicate: ${op}`);
  }
  const rawArgs = m[2].split(',').map((a) => a.trim()).filter((a) => a.length > 0);
  if (rawArgs.length !== expectedArity) {
    throw new Error(`Predicate ${op} expects ${expectedArity} args, got ${rawArgs.length}`);
  }
  const args: Term[] = rawArgs.map((arg, idx) => {
    if (op === 'choose_action' && idx === 0) {
      if (!ACTION_CONSTS.has(arg)) {
        throw new Error(`Unknown inspection action: ${arg}`);
      }
      return K(arg);
    }
    if (arg.startsWith('?')) return V(arg);
    return V(arg);
  });
  return App(op, args);
}

export function printActiveObsTerm(term: Term): string {
  if (term.kind === 'var') return term.name;
  if (term.kind === 'const') return term.value;
  return `${term.op}(${term.args.map(printActiveObsTerm).join(', ')})`;
}

/**
 * Builds a real rendered high-resolution calibration scene matching a set of
 * coarse-ambiguity premises over two distinct palette IDs, so `verify` tests
 * candidate viewing rules strictly against real rendered pixels.
 */
function buildCalibrationSceneForPremises(
  premises: readonly Term[],
  objA: string,
  objB: string,
): { spec: PlanarSceneImageSpec; has3DQuery: boolean; expectedUncKind: 'horizontal-margin' | 'vertical-margin' | 'coverage-margin' | null } {
  let hasUncH = false;
  let hasUncV = false;
  let hasUncCov = false;
  let hasCovers = false;
  let has3DQuery = false;

  const pairMatch = (t: Term, op: string): boolean => {
    if (t.kind !== 'app' || t.op !== op || t.args.length !== 2) return false;
    const a0 = t.args[0].kind === 'var' ? t.args[0].name : t.args[0].kind === 'const' ? t.args[0].value : '';
    const a1 = t.args[1].kind === 'var' ? t.args[1].name : t.args[1].kind === 'const' ? t.args[1].value : '';
    return a0 === objA && a1 === objB;
  };

  for (const p of premises) {
    if (pairMatch(p, 'uncertain_h')) hasUncH = true;
    if (pairMatch(p, 'uncertain_v')) hasUncV = true;
    if (pairMatch(p, 'uncertain_cov')) hasUncCov = true;
    if (pairMatch(p, 'covers_xy')) hasCovers = true;
    if (pairMatch(p, 'query_3d')) has3DQuery = true;
  }

  const aId = objA as keyof typeof PLANAR_COLOR_PALETTE;
  const bId = objB as keyof typeof PLANAR_COLOR_PALETTE;

  if (hasUncH && !hasUncV && !hasUncCov) {
    return {
      spec: {
        width: 640,
        height: 320,
        rects: [
          { id: aId, x: 120, y: 100, width: 120, height: 120 },
          { id: bId, x: 246, y: 100, width: 120, height: 120 }, // 6px world gap -> 2px coarse gap
        ],
      },
      has3DQuery,
      expectedUncKind: 'horizontal-margin',
    };
  }

  if (hasUncV && !hasUncH && !hasUncCov) {
    return {
      spec: {
        width: 640,
        height: 320,
        rects: [
          { id: aId, x: 220, y: 60, width: 120, height: 80 },
          { id: bId, x: 220, y: 146, width: 120, height: 80 }, // 6px world vertical gap -> 2px coarse gap
        ],
      },
      has3DQuery,
      expectedUncKind: 'vertical-margin',
    };
  }

  if (hasUncCov && !hasUncH && !hasUncV) {
    return {
      spec: {
        width: 640,
        height: 320,
        rects: [
          { id: aId, x: 120, y: 80, width: 160, height: 160 },
          { id: bId, x: 124, y: 84, width: 152, height: 152 }, // 4px world margin -> 1px coarse margin
        ],
      },
      has3DQuery,
      expectedUncKind: 'coverage-margin',
    };
  }

  if (hasCovers) {
    return {
      spec: {
        width: 640,
        height: 320,
        rects: [
          { id: aId, x: 120, y: 80, width: 160, height: 160 },
          { id: bId, x: 144, y: 104, width: 112, height: 112 },
        ],
      },
      has3DQuery,
      expectedUncKind: null,
    };
  }

  return {
    spec: {
      width: 640,
      height: 320,
      rects: [
        { id: aId, x: 80, y: 100, width: 100, height: 100 },
        { id: bId, x: 360, y: 100, width: 100, height: 100 },
      ],
    },
    has3DQuery,
    expectedUncKind: null,
  };
}

const PALETTE_IDS = Object.keys(PLANAR_COLOR_PALETTE);

function mapObjectNameToPalette(name: string, used: Set<string>): string {
  if (PLANAR_COLOR_PALETTE[name] && !used.has(name)) {
    used.add(name);
    return name;
  }
  for (const id of PALETTE_IDS) {
    if (!used.has(id)) {
      used.add(id);
      return id;
    }
  }
  throw new Error('Exhausted planar palette during calibration verification');
}

/**
 * Creates a `DomainPack` that experimentally verifies candidate active-viewing
 * rules on real rendered 4x-downsampled overview PNGs and 1x crop PNGs.
 */
export function createActiveObservationPack(): DomainPack {
  return {
    id: 'active-obs',
    symmetricOps: [],
    rewriteRelationOps: [],
    parse: parseActiveObsTerm,
    print: printActiveObsTerm,

    async verify(premises: readonly Term[], conclusion: Term): Promise<VerificationOutcome> {
      if (
        conclusion.kind !== 'app' ||
        conclusion.op !== 'choose_action' ||
        conclusion.args.length !== 3 ||
        conclusion.args[0].kind !== 'const'
      ) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'active-obs-pixel-verifier',
          detail: 'Conclusion must be choose_action(action, objA, objB)',
        };
      }

      const action = conclusion.args[0].value as InspectionActionName;
      if (!ACTION_CONSTS.has(action)) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'active-obs-pixel-verifier',
          detail: `Unsupported action: ${action}`,
        };
      }

      const rawA = conclusion.args[1].kind === 'var' ? conclusion.args[1].name : conclusion.args[1].kind === 'const' ? conclusion.args[1].value : '';
      const rawB = conclusion.args[2].kind === 'var' ? conclusion.args[2].name : conclusion.args[2].kind === 'const' ? conclusion.args[2].value : '';
      if (!rawA || !rawB || rawA === rawB) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'active-obs-pixel-verifier',
          detail: 'Action arguments must be two distinct object symbols',
        };
      }

      // Map object names to distinct concrete palette colors for real-pixel rendering
      const used = new Set<string>();
      const palA = mapObjectNameToPalette(rawA, used);
      const palB = mapObjectNameToPalette(rawB, used);
      const env = new Map<string, Term>([
        [rawA, V(palA)],
        [rawB, V(palB)],
      ]);
      const mappedPremises = premises.map((p) => substitute(p, env));

      const cal = buildCalibrationSceneForPremises(mappedPremises, palA, palB);
      if (cal.has3DQuery) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'active-obs-pixel-verifier',
          countermodel: { reason: '2D crop cannot resolve 3D depth/occlusion query' },
          detail: 'Single-view 2D inspection action cannot resolve a 3D predicate',
        };
      }
      if (!cal.expectedUncKind) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'active-obs-pixel-verifier',
          countermodel: { reason: 'Premises do not establish an actionable 2D margin uncertainty' },
          detail: 'No matching 2D margin uncertainty in premises',
        };
      }

      // Render high-res scene -> 4x coarse overview -> pixel adapter -> 1x crop for `action` -> pixel adapter
      const hiRes = renderPlanarSceneToPng(cal.spec);
      const coarse = downsampleRgba(hiRes.rgba, hiRes.width, hiRes.height, 4);
      const coarseObs = extractPlanarObservationsFromPngBuffer(coarse.png);
      const sawExpectedUnc = coarseObs.uncertainObservations.some(
        (u) => u.kind === cal.expectedUncKind && u.objects[0] === palA && u.objects[1] === palB,
      );
      if (!sawExpectedUnc) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'active-obs-pixel-verifier',
          detail: `Calibration coarse PNG did not exhibit ${cal.expectedUncKind}`,
        };
      }

      const exec = executeInspectionAction(hiRes.png, coarseObs, action, palA, palB, { zoomFactor: 4 });
      if (exec.newlyResolvedObservations.length > 0) {
        return {
          ok: true,
          label: 'SOLVED-valid',
          decider: 'active-obs-pixel-verifier',
          detail: `1x ${action} resolved [${exec.newlyResolvedObservations.join(', ')}] from real pixels`,
        };
      }

      return {
        ok: false,
        label: 'REJECTED-invalid',
        decider: 'active-obs-pixel-verifier',
        countermodel: {
          action,
          expectedUncertainty: cal.expectedUncKind,
          cropObservations: exec.perception.certainObservations.join(',') || '(none)',
        },
        detail: `1x ${action} failed to resolve ${cal.expectedUncKind} on rendered calibration pixels`,
      };
    },

    async alphaGeneralize(
      rule: SchematicRule,
      verifyFn: (premises: readonly Term[], conclusion: Term) => Promise<VerificationOutcome>,
    ): Promise<{ ok: boolean; undecided?: boolean }> {
      // Instantiate schematic variables with two fresh palette colors distinct from common birth pairs
      const vars = new Set<string>();
      for (const p of rule.premises) collectVars(p, vars);
      collectVars(rule.conclusion, vars);
      const varList = [...vars].sort();
      if (varList.length > PALETTE_IDS.length) return { ok: false };

      // Check two distinct color-pair instantiations to confirm color/identity invariance on real pixels
      const freshPairs: readonly (readonly string[])[] = [
        ['box_purple', 'box_teal', 'box_orange', 'box_green', 'box_blue', 'box_red'],
        ['box_orange', 'box_green', 'box_teal', 'box_purple', 'box_red', 'box_blue'],
      ];

      for (const palettePerm of freshPairs) {
        const env = new Map<string, Term>();
        for (let i = 0; i < varList.length; i++) {
          env.set(varList[i], V(palettePerm[i]));
        }
        const instPremises = rule.premises.map((p) => substitute(p, env));
        const instConclusion = substitute(rule.conclusion, env);
        // Reject trivial echo rules
        if (instPremises.some((p) => termEquals(p, instConclusion))) {
          return { ok: false };
        }
        const out = await verifyFn(instPremises, instConclusion);
        if (out.label === 'UNKNOWN-verifier') return { ok: false, undecided: true };
        if (!out.ok) return { ok: false };
      }

      return { ok: true };
    },
  };
}
