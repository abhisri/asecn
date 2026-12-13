/** Re-express a whole scene on another integer grid. Opt in only for tasks
 * whose answers are invariant to blank margins and uniform magnification. */
import { PredictionRequest } from '../../learning/procedureTypes';
import { Variant } from '../../learning/disagreement';
import { BoundsRecord, GrayscaleImage } from './visualPrimitives';

type GridValue = BoundsRecord | GrayscaleImage | null;
type GridChange = { dx: number; dy: number; scale: number };

function transform(v: GridValue, { dx, dy, scale: s }: GridChange): GridValue | undefined {
  if (v === null) return null;
  if ('pixels' in v) {
    const { width: w, height: h, pixels } = v;
    if (w < 1 || h < 1 || w * h !== pixels.length) throw new RangeError('Invalid raster');
    const width = w * s + dx,
      height = h * s + dy;
    if (width * height > 4096) return;
    // Only infer padding from a uniform border. Never paint over the scene.
    if (dx || dy) {
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          if ((x === 0 || y === 0 || x === w - 1 || y === h - 1) && pixels[y * w + x] !== pixels[0])
            return;
        }
    }
    const out = new Uint8Array(width * height).fill(pixels[0]);
    for (let y = dy; y < height; y++)
      for (let x = dx; x < width; x++) {
        out[y * width + x] = pixels[Math.floor((y - dy) / s) * w + Math.floor((x - dx) / s)];
      }
    return { width, height, pixels: out };
  }
  // Bounds describe inclusive pixel cells. Map the far edge before rounding back.
  const b = {
    minX: v.minX * s + dx,
    minY: v.minY * s + dy,
    maxX: (v.maxX + 1) * s + dx - 1,
    maxY: (v.maxY + 1) * s + dy - 1,
  };
  if (![b.minX, b.minY, b.maxX, b.maxY].every(Number.isSafeInteger) || b.minX > b.maxX || b.minY > b.maxY)
    throw new RangeError('Invalid bounds');
  return b;
}

export function* gridVariants<O extends GridValue, Q extends GridValue>(
  inputs: readonly PredictionRequest<O, Q>[],
): Generator<Variant<O, Q>> {
  // One schedule for all inputs. No glyph, task, solution or class metadata.
  for (let n = 1; n <= 64; n *= 2) {
    for (const change of [
      { dx: n, dy: 0, scale: 1 },
      { dx: 0, dy: n, scale: 1 },
      { dx: 0, dy: 0, scale: 2 * n },
    ]) {
      for (const [source, row] of inputs.entries()) {
        const observation = transform(row.observation, change),
          query = transform(row.query, change);
        if (observation === undefined || query === undefined) continue;
        yield {
          source,
          change: JSON.stringify(change),
          input: { observation: observation as O, query: query as Q },
        };
      }
    }
  }
}
