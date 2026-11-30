// run/goldHuntForeignFamilyFixtures.ts — FROZEN FIXTURE RECONSTRUCTION for
// the seven non-math0 benchmark families (non-math0 cost-authorities design
// §3). Every family resolves from the EXACT source hash in the benchmark
// freeze; inputs are reconstructed mechanically from those committed bytes
// via the bounded TypeScript-AST helper. Identifier, payload, order, and
// declared count are verified. Unsupported syntax or a declared/extracted
// disagreement is a TYPED blocker — freeze metadata is never guessed at or
// silently repaired, and post-freeze working files are never authority.

import * as fs from 'fs';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as tsAst from 'typescript';
import { parseFrozenBlob, evalLiteral, canonicalizeEvaluated, snapshotString } from './goldHuntFrozenBlobAst';

const REPO = path.join(__dirname, '..', '..');
const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

export interface FrozenFamilyBlob {
  familyId: string;
  sourceFile: string;
  sha256: string;
  frozenCommit: string;
  declaredCount: number | null;
  text: string;
}

export type BlobResolution = { ok: true; blob: FrozenFamilyBlob } | { ok: false; missing: string };

/** Resolve a family's FROZEN blob strictly by the freeze's pinned sha256. */
export function resolveFrozenFamilyBlob(familyId: string, opts?: { freezePath?: string; repoRoot?: string }): BlobResolution {
  const repoRoot = opts?.repoRoot ?? REPO;
  const freezePath = opts?.freezePath ?? path.join(repoRoot, 'artifacts', 'gold_standard_benchmark_freeze.json');
  let fam: { familyId: string; sourceFile: string; sha256: string | null; problemCount: number | null } | undefined;
  try {
    const j = JSON.parse(fs.readFileSync(freezePath, 'utf8')) as { body?: { families?: Array<{ familyId: string; sourceFile: string; sha256: string | null; problemCount: number | null }> } };
    fam = (j.body?.families ?? []).find((f) => f.familyId === familyId);
  } catch (e) { return { ok: false, missing: `benchmark freeze unreadable (${e instanceof Error ? e.message : String(e)})` }; }
  if (!fam) return { ok: false, missing: `family '${familyId}' absent from the benchmark freeze` };
  if (fam.sha256 === null) return { ok: false, missing: `family '${familyId}' has no pinned sha256` };
  let commits: string[] = [];
  try { commits = execFileSync('git', ['log', '--format=%H', '--', fam.sourceFile], { cwd: repoRoot, encoding: 'utf8' }).trim().split('\n').filter(Boolean); } catch (e) {
    return { ok: false, missing: `git history walk failed for '${fam.sourceFile}' (${e instanceof Error ? e.message : String(e)})` };
  }
  for (const c of commits) {
    let t: string;
    try { t = execFileSync('git', ['show', `${c}:${fam.sourceFile}`], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }); } catch { continue; }
    if (sha256(t) === fam.sha256) {
      return { ok: true, blob: { familyId, sourceFile: fam.sourceFile, sha256: fam.sha256, frozenCommit: c, declaredCount: fam.problemCount, text: t } };
    }
  }
  return { ok: false, missing: `the freeze's sha256 ${fam.sha256.slice(0, 12)}… resolves to NO committed blob of '${fam.sourceFile}'` };
}

// ── game-theory fixtures: ordered `const <name>: NormalFormGame = {…}` ────────

export interface FrozenGameFixture { ordinal: number; name: string; game: unknown; snapshot: string }
export type GameFixtureExtraction =
  | { ok: true; fixtures: FrozenGameFixture[]; declaredCount: number | null; countAgrees: boolean }
  | { ok: false; missing: string };

export function extractGameFixtures(blob: FrozenFamilyBlob): GameFixtureExtraction {
  try {
    const sf = parseFrozenBlob(blob.text, `${blob.familyId}.ts`);
    const env = new Map<string, tsAst.Expression>();
    const ordered: Array<{ pos: number; name: string; init: tsAst.Expression }> = [];
    const visit = (n: tsAst.Node): void => {
      if (tsAst.isVariableDeclaration(n) && tsAst.isIdentifier(n.name) && n.initializer !== undefined) {
        env.set(n.name.text, n.initializer);
        // a NormalFormGame binding is identified by its declared type annotation
        const ty = n.type;
        if (ty !== undefined && tsAst.isTypeReferenceNode(ty) && tsAst.isIdentifier(ty.typeName) && ty.typeName.text === 'NormalFormGame') {
          ordered.push({ pos: n.getStart(sf), name: n.name.text, init: n.initializer });
        }
      }
      tsAst.forEachChild(n, visit);
    };
    visit(sf);
    ordered.sort((a, b) => a.pos - b.pos);
    const fixtures: FrozenGameFixture[] = [];
    const names = new Set<string>();
    for (let i = 0; i < ordered.length; i++) {
      if (names.has(ordered[i].name)) return { ok: false, missing: `duplicate frozen fixture identifier '${ordered[i].name}'` };
      names.add(ordered[i].name);
      const r = evalLiteral(ordered[i].init, env);
      if (!r.ok) return { ok: false, missing: `fixture '${ordered[i].name}': unsupported frozen syntax — ${r.why}` };
      fixtures.push({ ordinal: i + 1, name: ordered[i].name, game: r.value, snapshot: snapshotString(canonicalizeEvaluated(r.value)) });
    }
    const countAgrees = blob.declaredCount === null ? false : fixtures.length === blob.declaredCount;
    if (blob.declaredCount !== null && !countAgrees) {
      return { ok: false, missing: `declared/extracted count disagreement: freeze declares ${blob.declaredCount} but the frozen blob carries ${fixtures.length} NormalFormGame binding(s) — a typed blocker (freeze metadata is never silently repaired)` };
    }
    if (blob.declaredCount === null) {
      return { ok: false, missing: `family '${blob.familyId}' has a null declared count — a typed pre-run decision (the eqlevel/math-poc governance pattern), not a runner default` };
    }
    return { ok: true, fixtures, declaredCount: blob.declaredCount, countAgrees };
  } catch (e) {
    return { ok: false, missing: `AST extraction fault (${e instanceof Error ? e.message : String(e)})` };
  }
}

// ── classical problems: ordered { id, premises, conclusion, level } rows ──────

export interface FrozenClassicalProblem { ordinal: number; id: string; premises: string[]; conclusion: string; level: number; snapshot: string }
export type ClassicalExtraction =
  | { ok: true; problems: FrozenClassicalProblem[]; declaredCount: number | null; countAgrees: boolean }
  | { ok: false; missing: string };

export function extractClassicalProblems(blob: FrozenFamilyBlob): ClassicalExtraction {
  try {
    const sf = parseFrozenBlob(blob.text, 'classical_poc.ts');
    const env = new Map<string, tsAst.Expression>();
    const rows: Array<{ pos: number; node: tsAst.ObjectLiteralExpression }> = [];
    const visit = (n: tsAst.Node): void => {
      if (tsAst.isVariableDeclaration(n) && tsAst.isIdentifier(n.name) && n.initializer !== undefined) env.set(n.name.text, n.initializer);
      if (tsAst.isObjectLiteralExpression(n)) {
        const names = new Set(n.properties.filter(tsAst.isPropertyAssignment).map((p) => (tsAst.isIdentifier(p.name) || tsAst.isStringLiteral(p.name) ? p.name.text : '')));
        if (names.has('id') && names.has('premises') && names.has('conclusion')) rows.push({ pos: n.getStart(sf), node: n });
      }
      tsAst.forEachChild(n, visit);
    };
    visit(sf);
    rows.sort((a, b) => a.pos - b.pos);
    const problems: FrozenClassicalProblem[] = [];
    const ids = new Set<string>();
    for (let i = 0; i < rows.length; i++) {
      const r = evalLiteral(rows[i].node, env);
      if (!r.ok) return { ok: false, missing: `classical problem ${i + 1}: unsupported frozen syntax — ${r.why}` };
      const v = r.value as { id?: unknown; premises?: unknown; conclusion?: unknown; level?: unknown };
      if (typeof v.id !== 'string' || !Array.isArray(v.premises) || !v.premises.every((p) => typeof p === 'string')
          || typeof v.conclusion !== 'string' || !Number.isInteger(v.level) || (v.level as number) < 0) {
        return { ok: false, missing: `classical problem ${i + 1}: row shape incomplete after evaluation` };
      }
      if (ids.has(v.id)) return { ok: false, missing: `duplicate frozen classical problem id '${v.id}'` };
      ids.add(v.id);
      problems.push({
        ordinal: i + 1, id: v.id, premises: v.premises as string[], conclusion: v.conclusion,
        level: typeof v.level === 'number' ? v.level : -1,
        snapshot: snapshotString(canonicalizeEvaluated(r.value)),
      });
    }
    const countAgrees = blob.declaredCount === null ? false : problems.length === blob.declaredCount;
    if (blob.declaredCount !== null && !countAgrees) {
      return { ok: false, missing: `declared/extracted count disagreement: freeze declares ${blob.declaredCount} but the frozen blob carries ${problems.length} problem row(s) — a typed blocker` };
    }
    if (blob.declaredCount === null) return { ok: false, missing: 'classical-poc declared count is null — typed pre-run decision required' };
    return { ok: true, problems, declaredCount: blob.declaredCount, countAgrees };
  } catch (e) {
    return { ok: false, missing: `AST extraction fault (${e instanceof Error ? e.message : String(e)})` };
  }
}
