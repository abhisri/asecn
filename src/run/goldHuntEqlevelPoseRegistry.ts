// run/goldHuntEqlevelPoseRegistry.ts — R4: the TYPED POSE REGISTRY for the
// frozen eqlevel-ladder benchmark family (final-authorities design §4).
//
// The benchmark freeze pins tests/math0_equation_level_integration_spike.ts
// by sha256; the file drifted post-freeze, so the FROZEN BLOB is the family
// authority (the math-poc pattern). This module re-declares the frozen
// ladder as typed data: the ordered `solveLivePose` pose sequence (29
// executions) PLUS the scripted license mutations between them (the ladder's
// own revocation choreography — part of its real semantics).
// `verifyEqlevelRegistryAgainstFrozenBlob` reconstructs and compares the
// complete canonical payloads, including nested/prototype-carried fields,
// plus the ordered action script. Any disagreement keeps the family typed
// unavailable.
//
// Poses carry tasks, never answers (the ladder's deliberate oracle-leak
// fixtures are typed as such — they are part of the frozen sequence and
// their BLOCKED outcomes are part of the family's real cost profile).

import * as fs from 'fs';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as tsAst from 'typescript';
import { V, C, Add, Sub, Mul, Eq } from '../domains/math0/ast';
import { LivePose } from '../domains/math0/livePoses';
import { parseFrozenBlob, evalLiteral, canonicalizeEvaluated, canonicalizeRuntime, snapshotString } from './goldHuntFrozenBlobAst';

const REPO = path.join(__dirname, '..', '..');
const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

export type LadderAction =
  | 'revoke:mul' | 'restore:mul'
  | 'revoke:div' | 'restore:div'
  | 'revoke:pow' | 'restore:pow'
  | 'register:powfn';

export interface EqlevelLadderStep {
  ordinal: number;               // 1-based frozen execution order
  problemId: string;             // stable id: eq-NN-<kind>
  kind: string;                  // the pose's kind literal (incl. the malformed-control kinds)
  role: 'oracle-leak-control' | 'positive' | 'negative-control' | 'malformed-control' | 'license-choreography';
  preActions?: LadderAction[];   // scripted context mutations BEFORE this pose (the frozen ladder's own choreography)
  buildPose: () => LivePose;     // reconstructs the FROZEN pose payload exactly
}

const step = (ordinal: number, kind: string, role: EqlevelLadderStep['role'], buildPose: () => LivePose, preActions?: LadderAction[]): EqlevelLadderStep => ({
  ordinal, problemId: `eq-${String(ordinal).padStart(2, '0')}-${kind}`, kind, role, preActions, buildPose,
});

/** The frozen ladder, re-declared as typed data (29 pose executions). */
export const EQLEVEL_POSE_REGISTRY: ReadonlyArray<EqlevelLadderStep> = [
  step(1, 'construct-function-evaluation', 'oracle-leak-control', () => ({ kind: 'construct-function-evaluation', fnId: 'sq', args: [5], expectedAnswer: 25 } as unknown as LivePose)),
  step(2, 'construct-slope', 'oracle-leak-control', () => ({ kind: 'construct-slope', p1: { x: 0, y: 0 }, p2: { x: 2, y: 6 }, hint: 'rise/run' } as unknown as LivePose)),
  step(3, 'construct-slope', 'oracle-leak-control', () => ({ kind: 'construct-slope', p1: { x: 0, y: 0 }, p2: { x: 2, y: 6, answer: 3 } } as unknown as LivePose)),
  step(4, 'construct-function-evaluation', 'oracle-leak-control', () => Object.assign(Object.create({ expectedAnswer: 25 }), { kind: 'construct-function-evaluation', fnId: 'sq', args: [5] }) as unknown as LivePose),
  step(5, 'construct-slope', 'oracle-leak-control', () => ({ kind: 'construct-slope', p1: Object.create({ hint: 'up' }), p2: { x: 2, y: 6 } } as unknown as LivePose)),
  step(6, 'construct-function-evaluation', 'positive', () => ({ kind: 'construct-function-evaluation', fnId: 'sq', args: [7] })),
  step(7, 'construct-slope', 'positive', () => ({ kind: 'construct-slope', p1: { x: 1, y: 2 }, p2: { x: 4, y: 11 } })),
  step(8, 'construct-limit-candidate', 'positive', () => ({ kind: 'construct-limit-candidate', fnId: 'sq' })),
  step(9, 'construct-derivative-candidate', 'positive', () => ({ kind: 'construct-derivative-candidate', fnId: 'sq' })),
  step(10, 'construct-antiderivative-candidate', 'positive', () => ({ kind: 'construct-antiderivative-candidate', fnId: 'sq' })),
  step(11, 'construct-definite-integral-candidate', 'positive', () => ({ kind: 'construct-definite-integral-candidate', fnId: 'sq', a: 0, b: 2 })),
  step(12, 'construct-ftc-evidence-candidate', 'positive', () => ({ kind: 'construct-ftc-evidence-candidate', fnId: 'lin3', a: 0, b: 2 })),
  step(13, 'prove-expression-equivalence', 'positive', () => ({
    kind: 'prove-expression-equivalence',
    left: Mul(Add(V('x'), C(1)), Add(V('x'), C(1))),
    right: Add(Add(Mul(V('x'), V('x')), Mul(C(2), V('x'))), C(1)),
  })),
  step(14, 'evaluate-expression', 'positive', () => ({ kind: 'evaluate-expression', body: Sub(Mul(V('x'), V('x')), C(5)), param: 'x', at: 4 })),
  step(15, 'solve-equation', 'positive', () => ({ kind: 'solve-equation', premises: [Eq(Add(V('x'), C(0)), V('x'))], goal: Eq(Add(V('x'), C(0)), V('x')) })),
  step(16, 'prove-expression-equivalence', 'negative-control', () => ({ kind: 'prove-expression-equivalence', left: Mul(V('x'), V('x')), right: Mul(C(2), V('x')) })),
  step(17, 'prove-forall-n-sum', 'negative-control', () => ({ kind: 'prove-forall-n-sum', base: 'i2' })),
  step(18, 'construct-slope', 'negative-control', () => ({ kind: 'construct-slope', p1: { x: 2, y: 1 }, p2: { x: 2, y: 9 } })),
  step(19, 'construct-derivative-candidate', 'negative-control', () => ({ kind: 'construct-derivative-candidate', fnId: 'ghost' })),
  step(20, 'solve-everything', 'malformed-control', () => ({ kind: 'solve-everything', payload: 42 } as unknown as LivePose)),
  step(21, 'construct-slope', 'malformed-control', () => ({ kind: 'construct-slope', p1: { x: 1, y: 2 } } as unknown as LivePose)),
  step(22, 'evaluate-expression', 'malformed-control', () => ({ kind: 'evaluate-expression', body: { kind: 'add', left: { kind: 'var', name: 'x' } }, param: 'x', at: 2 } as unknown as LivePose)),
  step(23, 'solve-equation', 'malformed-control', () => ({ kind: 'solve-equation', premises: [{ oops: true }], goal: Eq(V('x'), V('x')) } as unknown as LivePose)),
  step(24, 'construct-definite-integral-candidate', 'negative-control', () => ({ kind: 'construct-definite-integral-candidate', fnId: 'sq', a: 0, b: 3 })),
  step(25, 'construct-derivative-candidate', 'license-choreography', () => ({ kind: 'construct-derivative-candidate', fnId: 'sq' }), ['revoke:mul']),
  step(26, 'construct-derivative-candidate', 'license-choreography', () => ({ kind: 'construct-derivative-candidate', fnId: 'sq' }), ['restore:mul']),
  step(27, 'construct-definite-integral-candidate', 'license-choreography', () => ({ kind: 'construct-definite-integral-candidate', fnId: 'sq', a: 0, b: 2 }), ['revoke:div']),
  step(28, 'construct-derivative-candidate', 'license-choreography', () => ({ kind: 'construct-derivative-candidate', fnId: 'powfn' }), ['restore:div', 'register:powfn', 'revoke:pow']),
  step(29, 'construct-limit-candidate', 'positive', () => ({ kind: 'construct-limit-candidate', fnId: 'sq' }), ['restore:pow']),
];

export interface EqlevelBlobVerification {
  ok: boolean;
  why?: string;
  frozenCommit?: string;
  frozenSha256?: string;
  registryCount: number;
  blobKindSequence: string[];
  kindSequenceAgrees: boolean;
  payloadSequenceAgrees: boolean;
  actionSequenceAgrees: boolean;
  mismatches: string[];
}

// ── FROZEN-LADDER MECHANICAL EXTRACTION (non-R2 design §B) ────────────────────
// The frozen blob is parsed with the TypeScript compiler API; every complete
// pose payload (nested + prototype-carried fields), the execution ordering,
// and the license-action script are reconstructed WITHOUT executing blob
// code, then compared as canonical semantic snapshots against this registry.

export interface FrozenLadderStep { ordinal: number; kind: string; snapshot: string; preActions: string[] }
export type FrozenLadderExtraction =
  | { ok: true; steps: FrozenLadderStep[] }
  | { ok: false; why: string };

export interface EqlevelRegistryComparison {
  kindSequenceAgrees: boolean;
  payloadSequenceAgrees: boolean;
  actionSequenceAgrees: boolean;
  mismatches: string[];
}

export function extractFrozenLadder(blobText: string): FrozenLadderExtraction {
  try {
    const sf = parseFrozenBlob(blobText, 'eqlevel_frozen.ts');
    const env = new Map<string, tsAst.Expression>();
    const calls: Array<{ pos: number; node: tsAst.CallExpression }> = [];
    const visit = (n: tsAst.Node): void => {
      if (tsAst.isVariableDeclaration(n) && tsAst.isIdentifier(n.name) && n.initializer !== undefined) {
        env.set(n.name.text, n.initializer);
      }
      if (tsAst.isCallExpression(n)) calls.push({ pos: n.getStart(sf), node: n });
      tsAst.forEachChild(n, visit);
    };
    visit(sf);
    calls.sort((a, b) => a.pos - b.pos);

    type Site = { kind: 'pose'; arg: tsAst.Expression } | { kind: 'action'; action: string };
    const sites: Site[] = [];
    for (const { node } of calls) {
      const callee = node.expression;
      if (tsAst.isIdentifier(callee) && callee.text === 'solveLivePose' && node.arguments.length >= 1) {
        sites.push({ kind: 'pose', arg: node.arguments[0] });
        continue;
      }
      if (tsAst.isPropertyAccessExpression(callee) && tsAst.isIdentifier(callee.expression)) {
        const recv = callee.expression.text;
        const method = callee.name.text;
        if ((recv === 'vocab' || recv === 'divVocab') && method === 'revokeLicense' && node.arguments.length === 1) {
          const op = evalLiteral(node.arguments[0], env);
          if (op.ok && typeof op.value === 'string') sites.push({ kind: 'action', action: `revoke:${op.value}` });
          continue;
        }
        if ((recv === 'vocab' || recv === 'divVocab') && method === 'registerDefinition' && node.arguments.length === 1) {
          const spec = evalLiteral(node.arguments[0], env);
          const op = spec.ok && spec.value !== null && typeof spec.value === 'object' ? (spec.value as Record<string, unknown>).opName : undefined;
          if (typeof op === 'string') sites.push({ kind: 'action', action: `restore:${op}` });
          continue;
        }
        if (recv === 'fnReg' && method === 'register' && node.arguments.length === 1) {
          // The registration payload carries builder calls (mkPow(...)) the
          // bounded evaluator rightly refuses — the ACTION identity needs
          // only the `id` property, read SYNTACTICALLY from the literal.
          let id: string | undefined;
          const arg = node.arguments[0];
          if (tsAst.isObjectLiteralExpression(arg)) {
            for (const p of arg.properties) {
              if (tsAst.isPropertyAssignment(p) && tsAst.isIdentifier(p.name) && p.name.text === 'id' && tsAst.isStringLiteral(p.initializer)) {
                id = p.initializer.text;
              }
            }
          }
          if (id === 'powfn') sites.push({ kind: 'action', action: 'register:powfn' });
          // sq/lin3 registrations are CONTEXT SETUP (pre-ladder) — and they
          // occur before the first pose site, so the pending-action gate
          // below excludes them mechanically even without this id check.
          continue;
        }
      }
    }

    const steps: FrozenLadderStep[] = [];
    let pending: string[] = [];
    let sawFirstPose = false;
    for (const s of sites) {
      if (s.kind === 'action') {
        if (sawFirstPose) pending.push(s.action);   // setup actions before pose 1 are context construction
        continue;
      }
      const v = evalLiteral(s.arg, env);
      if (!v.ok) return { ok: false, why: `pose ${steps.length + 1}: ${v.why}` };
      const snap = canonicalizeEvaluated(v.value);
      const kind = snap !== null && typeof snap === 'object' && !Array.isArray(snap) && typeof (snap as Record<string, unknown>).kind === 'string'
        ? String((snap as Record<string, unknown>).kind)
        : '(kind-missing)';
      steps.push({ ordinal: steps.length + 1, kind, snapshot: snapshotString(snap), preActions: pending });
      pending = [];
      sawFirstPose = true;
    }
    return { ok: true, steps };
  } catch (e) {
    return { ok: false, why: `AST extraction fault (${e instanceof Error ? e.message : String(e)})` };
  }
}

/** Pure comparison seam used by both the live verifier and mutation controls. */
export function compareEqlevelRegistryToExtraction(
  registry: ReadonlyArray<EqlevelLadderStep>,
  steps: ReadonlyArray<FrozenLadderStep>,
): EqlevelRegistryComparison {
  const kindSequenceAgrees = steps.length === registry.length
    && steps.every((s, i) => s.kind === registry[i].kind);
  const mismatches: string[] = [];
  let payloadSequenceAgrees = steps.length === registry.length;
  let actionSequenceAgrees = steps.length === registry.length;
  if (steps.length === registry.length) {
    for (let i = 0; i < registry.length; i++) {
      const reg = registry[i];
      const blobStep = steps[i];
      let regSnap = '';
      try { regSnap = snapshotString(canonicalizeRuntime(reg.buildPose())); }
      catch (e) { regSnap = `<<buildPose fault: ${e instanceof Error ? e.message : String(e)}>>`; }
      if (regSnap !== blobStep.snapshot) {
        payloadSequenceAgrees = false;
        mismatches.push(`ordinal ${i + 1} (${reg.kind}): PAYLOAD registry=${regSnap.slice(0, 140)} ≠ blob=${blobStep.snapshot.slice(0, 140)}`);
      }
      const regActions = reg.preActions ?? [];
      const blobActions = blobStep.preActions;
      if (regActions.length !== blobActions.length || regActions.some((a, j) => a !== blobActions[j])) {
        actionSequenceAgrees = false;
        mismatches.push(`ordinal ${i + 1} (${reg.kind}): ACTIONS registry=[${regActions.join(',')}] ≠ blob=[${blobActions.join(',')}]`);
      }
    }
  }
  return { kindSequenceAgrees, payloadSequenceAgrees, actionSequenceAgrees, mismatches };
}

/** Resolve the FROZEN eqlevel blob via the benchmark freeze's sha256, then
 *  verify this registry against it COMPLETELY: the ordered kind sequence,
 *  EVERY canonical pose payload (nested + prototype-carried fields), and the
 *  license-action script. The paired runner is authoritative ONLY when all
 *  three agree (ok:true). */
export function verifyEqlevelRegistryAgainstFrozenBlob(opts?: { freezePath?: string; repoRoot?: string }): EqlevelBlobVerification {
  const repoRoot = opts?.repoRoot ?? REPO;
  const freezePath = opts?.freezePath ?? path.join(repoRoot, 'artifacts', 'gold_standard_benchmark_freeze.json');
  const base: EqlevelBlobVerification = { ok: false, registryCount: EQLEVEL_POSE_REGISTRY.length, blobKindSequence: [], kindSequenceAgrees: false, payloadSequenceAgrees: false, actionSequenceAgrees: false, mismatches: [] };
  let fam: { sourceFile: string; sha256: string } | undefined;
  try {
    const j = JSON.parse(fs.readFileSync(freezePath, 'utf8')) as { body?: { families?: Array<{ familyId: string; sourceFile: string; sha256: string }> } };
    fam = (j.body?.families ?? []).find((f) => f.familyId === 'eqlevel-ladder');
  } catch (e) { return { ...base, why: `benchmark freeze unreadable (${e instanceof Error ? e.message : String(e)})` }; }
  if (!fam) return { ...base, why: 'eqlevel-ladder family absent from the freeze' };
  let blob: string | null = null; let frozenCommit = '';
  try {
    const commits = execFileSync('git', ['log', '--format=%H', '--', fam.sourceFile], { cwd: repoRoot, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    for (const c of commits) {
      let t2: string;
      try { t2 = execFileSync('git', ['show', `${c}:${fam.sourceFile}`], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }); } catch { continue; }
      if (sha256(t2) === fam.sha256) { blob = t2; frozenCommit = c; break; }
    }
  } catch (e) { return { ...base, why: `git blob resolution failed (${e instanceof Error ? e.message : String(e)})` }; }
  if (blob === null) return { ...base, why: `the freeze's sha256 ${fam.sha256.slice(0, 12)}… resolves to no committed blob of '${fam.sourceFile}'` };

  const extracted = extractFrozenLadder(blob);
  if (!extracted.ok) return { ...base, frozenCommit, frozenSha256: fam.sha256, why: `frozen-ladder extraction failed: ${extracted.why}` };
  const seq = extracted.steps.map((s) => s.kind);
  const { kindSequenceAgrees, payloadSequenceAgrees, actionSequenceAgrees, mismatches } =
    compareEqlevelRegistryToExtraction(EQLEVEL_POSE_REGISTRY, extracted.steps);
  const ok = kindSequenceAgrees && payloadSequenceAgrees && actionSequenceAgrees;
  return {
    ok,
    why: ok ? undefined
      : !kindSequenceAgrees ? `kind-sequence disagreement: blob has ${seq.length} site(s); registry declares ${EQLEVEL_POSE_REGISTRY.length}`
      : `payload/action disagreement (${mismatches.length}): ${mismatches[0] ?? ''}`,
    frozenCommit, frozenSha256: fam.sha256,
    registryCount: EQLEVEL_POSE_REGISTRY.length,
    blobKindSequence: seq,
    kindSequenceAgrees,
    payloadSequenceAgrees,
    actionSequenceAgrees,
    mismatches,
  };
}
