// scripts/goldFreezeCommon.ts — shared plumbing for the three gold-standard
// freeze generators (pre-hunt mega build, 2026-07-09, Fable 5).
// SPIKE-BRANCH-ONLY. Pure helpers + dual-location artifact writer.

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { execSync } from 'child_process';
import * as ts from 'typescript';

export const FREEZE_DATE_ISO = '2026-07-03';   // GOLD_STANDARD_HUNT_PREREGISTRATION.md freeze date
export const PREREG_BASELINE = '5c52463';      // baseline at freeze (tag ecn-baseline-math0-eqlevel-live-spine-demo-clean)

export const REPO_ROOT = path.join(__dirname, '..');
export const LIMO_CORE = path.join(REPO_ROOT, '..', 'limo-populated', 'core');
export const ARTIFACTS = path.join(REPO_ROOT, 'artifacts');

/** Key-sorted deterministic serialization (the stableStringify idiom). */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const keys = Object.keys(v as object).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`).join(',')}}`;
}

export function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

export function sha256File(filePath: string): string | null {
  try { return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex'); } catch { return null; }
}

export function gitCommit(): string {
  try { return execSync('git rev-parse --short HEAD', { cwd: REPO_ROOT }).toString().trim(); } catch { return 'UNKNOWN'; }
}

export function gitLastCommitISO(relPath: string): string | null {
  try {
    const out = execSync(`git log -1 --format=%cI -- ${JSON.stringify(relPath)}`, { cwd: REPO_ROOT }).toString().trim();
    return out.length > 0 ? out : null;
  } catch { return null; }
}

/** Freeze-artifact envelope: contentHash covers EVERYTHING except the
 *  metadata block (generatedAt is wall-clock — never semantic).
 *
 *  Codex delta F1 (2026-07-13): the hash input is JSON-NORMALIZED first
 *  (serialize→parse), so explicitly-undefined optional fields — which
 *  Object.keys enumerates but persisted JSON drops — can no longer make the
 *  stored contentHash irreproducible from the persisted artifact. Invariant:
 *  contentHash === sha256(stableStringify({label, body, warnings}))
 *  recomputed from the PARSED persisted JSON (serialize→parse→rehash
 *  equality; pinned by a permanent control).
 *
 *  Codex delta F4: metadata records the WORKING-TREE state honestly — an
 *  artifact generated with uncommitted generator extensions says so and must
 *  be regenerated at the eventual committed HEAD before adoption. */
export function envelope<T>(label: string, body: T, warnings: string[]): {
  label: string; contentHash: string; body: T; warnings: string[];
  metadata: { generatedAt: string; generatorCommit: string; workingTree: string; preregistration: { freezeDate: string; baseline: string; file: string } };
} {
  const normalized = JSON.parse(JSON.stringify({ label, body, warnings })) as { label: string; body: T; warnings: string[] };
  const contentHash = sha256(stableStringify(normalized));
  let workingTree = 'UNKNOWN';
  try {
    const dirty = execSync('git status --porcelain', { cwd: REPO_ROOT }).toString().trim();
    workingTree = dirty.length === 0
      ? 'CLEAN'
      : `DIRTY (${dirty.split('\n').length} path(s)) — generatorCommit names the HEAD, NOT necessarily the generator content; regenerate at a clean committed HEAD before adoption`;
  } catch { /* stays UNKNOWN */ }
  return {
    label,
    contentHash,
    body: normalized.body,
    warnings,
    metadata: {
      generatedAt: new Date().toISOString(),
      generatorCommit: gitCommit(),
      workingTree,
      preregistration: { freezeDate: FREEZE_DATE_ISO, baseline: PREREG_BASELINE, file: 'limo-populated/core/GOLD_STANDARD_HUNT_PREREGISTRATION.md' },
    },
  };
}

/** Count typed `NormalFormGame` VARIABLE-DECLARATION bindings in a TS blob
 *  via the compiler AST (the governed G3B/G3C count ruling, 2026-07-12).
 *  The old `/NormalFormGame\s*=/` text pattern ALSO matched default-parameter
 *  type annotations (`(rec: unknown, game: NormalFormGame = T_ROW)`) — a
 *  metadata extraction defect reproduced independently by Codex. A binding is
 *  counted iff it is a variable declaration with an identifier name, an
 *  initializer, and the literal `NormalFormGame` type annotation — the same
 *  rule the fixture-reconstruction extractor applies. */
export function countNormalFormGameBindings(sourceText: string): number {
  const sf = ts.createSourceFile('frozen_blob.ts', sourceText, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TS);
  let count = 0;
  const visit = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer !== undefined) {
      const ty = n.type;
      if (ty !== undefined && ts.isTypeReferenceNode(ty) && ts.isIdentifier(ty.typeName) && ty.typeName.text === 'NormalFormGame') count++;
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return count;
}

/** The governed G3B/G3C count-metadata ruling (director/Codex, 2026-07-12):
 *  frozen source hashes, frozen commits, paths, dates, status fields and every
 *  other family byte are PRESERVED; only these two problemCounts and their
 *  countMethod descriptions are corrected. The generator and the correction
 *  script both consume THESE strings so the two routes stay byte-identical. */
export const GAMETHEORY_COUNT_RULING: ReadonlyArray<{ familyId: string; frozenCommit: string; countMethod: string }> = [
  {
    familyId: 'gametheory-g3b-set',
    frozenCommit: '82aa9e7213640edfba30c1c983559de67247b3e4',
    countMethod: 'mechanical TypeScript-AST typed NormalFormGame variable-binding extraction from the FROZEN blob at commit 82aa9e7213640edfba30c1c983559de67247b3e4 (sha256-matched; corrected 2026-07-12 by the director/Codex count ruling — the prior /NormalFormGame\\s*=/ text pattern also counted default-parameter type annotations, a metadata extraction defect)',
  },
  {
    familyId: 'gametheory-g3c-set',
    frozenCommit: '7dc20f7c8d4bae169b475eb42d14166d1a064d0d',
    countMethod: 'mechanical TypeScript-AST typed NormalFormGame variable-binding extraction from the FROZEN blob at commit 7dc20f7c8d4bae169b475eb42d14166d1a064d0d (sha256-matched; corrected 2026-07-12 by the director/Codex count ruling — the prior /NormalFormGame\\s*=/ text pattern also counted default-parameter type annotations, a metadata extraction defect)',
  },
];

/** Write to BOTH homes: ECN Code/artifacts (canonical working copy) and
 *  limo-populated/core (the committed record). Limo write is best-effort. */
export function writeArtifacts(artifactName: string, limoName: string, doc: unknown): { artifactPath: string; limoPath: string | null } {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const artifactPath = path.join(ARTIFACTS, artifactName);
  fs.writeFileSync(artifactPath, JSON.stringify(doc, null, 2) + '\n', 'utf8');
  const limoPath = path.join(LIMO_CORE, limoName);
  try { fs.writeFileSync(limoPath, JSON.stringify(doc, null, 2) + '\n', 'utf8'); return { artifactPath, limoPath }; }
  catch { return { artifactPath, limoPath: null }; }
}
