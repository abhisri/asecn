/**
 * Exclusive, non-overwriting benchmark output helper (H4).
 *
 * Uses OS-level `wx` (`O_CREAT | O_EXCL`) to avoid check-then-write races and
 * guarantee existing result artifacts are NEVER silently overwritten, even when
 * `ECN_BENCHMARK_OUT_DIR` points to an existing directory.
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export function writeExclusiveBenchmarkJson(
  defaultPrefix: string,
  filename: string,
  payload: unknown,
  explicitOutDir?: string,
  repoRoot: string = path.resolve(__dirname, '..'),
): string {
  const dir = explicitOutDir
    ? path.resolve(explicitOutDir)
    : path.resolve(
        repoRoot,
        'runs',
        `${defaultPrefix}_${new Date().toISOString().replace(/[:.]/g, '-')}_${crypto.randomBytes(3).toString('hex')}`,
      );
  fs.mkdirSync(dir, { recursive: true });
  const outFile = path.join(dir, filename);
  try {
    fs.writeFileSync(outFile, JSON.stringify(payload, null, 2), { encoding: 'utf8', flag: 'wx' });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EEXIST') {
      throw new Error(`Refused to overwrite existing benchmark output: ${outFile}`);
    }
    throw err;
  }
  return outFile;
}
