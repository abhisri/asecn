/**
 * Domain-Agnostic Multi-Step Proof-Trace Macro Compression.
 *
 * ZERO domain imports, ZERO templates. Compresses consecutive verified 2-step
 * brick sequences into formally verified composite macro bricks.
 */

import { Term, V, App, termEquals, termKey, termSize, substitute } from './term';
import { BudgetedDomainPack, DomainPack } from './domainPack';
import { AtomicBrick, ProofStep, assertDecided } from './brickTypes';

function stripStepTag(action: string): string {
  return action.replace(/ \((rev|inv)\)$/g, '').replace(/ \(rev\)$/g, '').replace(/ \(inv\)$/g, '');
}

/** Find the minimal differing subterm pair `(subA, subB)` between two same-op trees. */
function minimalDiffPair(a: Term, b: Term): { a: Term; b: Term } | null {
  if (termEquals(a, b)) return null;
  if (a.kind === 'app' && b.kind === 'app' && a.op === b.op && a.args.length === b.args.length) {
    let diffIdx = -1;
    let diffCount = 0;
    for (let i = 0; i < a.args.length; i++) {
      if (!termEquals(a.args[i], b.args[i])) {
        diffIdx = i;
        diffCount++;
      }
    }
    if (diffCount === 1 && diffIdx >= 0) {
      return minimalDiffPair(a.args[diffIdx], b.args[diffIdx]) ?? { a: a.args[diffIdx], b: b.args[diffIdx] };
    }
  }
  return { a, b };
}

/** Consistently abstract all variables in `(t1, t2)` into `?0, ?1, ...` in encounter order. */
function abstractPair(
  t1: Term,
  t2: Term,
): { a: Term; b: Term; varCount: number; varsA: Set<string>; varsB: Set<string> } {
  const map = new Map<string, string>();
  let seq = 0;
  const rename = (t: Term, seen: Set<string>): Term => {
    if (t.kind === 'var') {
      let m = map.get(t.name);
      if (!m) {
        m = `?${seq++}`;
        map.set(t.name, m);
      }
      seen.add(m);
      return V(m);
    }
    if (t.kind === 'const') return t;
    return App(
      t.op,
      t.args.map((c) => rename(c, seen)),
    );
  };
  const varsA = new Set<string>();
  const varsB = new Set<string>();
  const a = rename(t1, varsA);
  const b = rename(t2, varsB);
  return { a, b, varCount: seq, varsA, varsB };
}

/**
 * Compress consecutive 2-step brick sequences from a verified `proofSteps` trace
 * into formally verified composite macro bricks (`origin: 'macro-compressed'`,
 * `parents: [b1, b2]`). Zero templates, zero domain imports.
 */
export async function compressProofTraceMacros(
  proofSteps: readonly ProofStep[],
  problemName: string,
  pack: DomainPack,
  verifier: BudgetedDomainPack,
  existingBricks: readonly AtomicBrick[],
  nextBrickId: () => string,
  maxNewMacros = 4,
): Promise<AtomicBrick[]> {
  if (proofSteps.length < 2) return [];
  const symOps = new Set(pack.symmetricOps ?? []);
  const relOps = new Set(pack.rewriteRelationOps ?? []);
  const relOp = [...relOps][0];
  if (!relOp) return [];

  const existingKeys = new Set<string>();
  for (const b of existingBricks) {
    if (b.kind === 'subterm-rewrite' && b.lhs && b.rhs) {
      existingKeys.add(`RW:${termKey(b.lhs)}->${termKey(b.rhs)}`);
      existingKeys.add(`RW:${termKey(b.rhs)}->${termKey(b.lhs)}`);
    } else if (b.premises && b.conclusion) {
      existingKeys.add(`MV:${b.premises.map(termKey).join(';')}->${termKey(b.conclusion)}`);
    }
  }

  const knownBrickIds = new Set(existingBricks.map((b) => b.id));
  const compressed: AtomicBrick[] = [];

  const isTrivialSym = (a: Term, b: Term): boolean => {
    if (termEquals(a, b)) return true;
    if (
      a.kind === 'app' &&
      b.kind === 'app' &&
      a.op === b.op &&
      a.args.length === 2 &&
      b.args.length === 2 &&
      symOps.has(a.op)
    ) {
      if (isTrivialSym(a.args[0], b.args[0]) && isTrivialSym(a.args[1], b.args[1])) return true;
      if (isTrivialSym(a.args[0], b.args[1]) && isTrivialSym(a.args[1], b.args[0])) return true;
    }
    return false;
  };

  for (let i = 0; i + 1 < proofSteps.length && compressed.length < maxNewMacros; i++) {
    const s1 = proofSteps[i];
    const s2 = proofSteps[i + 1];
    if (s1.from.includes(' ; ') || s2.from.includes(' ; ')) continue;
    if (s1.to !== s2.from) continue;

    const p1 = stripStepTag(s1.action);
    const p2 = stripStepTag(s2.action);
    if (!knownBrickIds.has(p1) || !knownBrickIds.has(p2)) continue;
    if (p1 === p2) continue;

    let startTerm: Term;
    let endTerm: Term;
    if (s1.fromTerms && s1.fromTerms.length === 1 && s2.toTerm) {
      startTerm = s1.fromTerms[0];
      endTerm = s2.toTerm;
    } else {
      try {
        startTerm = pack.parse(s1.from);
        endTerm = pack.parse(s2.to);
      } catch {
        continue;
      }
    }
    if (termEquals(startTerm, endTerm)) continue;

    // Case 1: Subterm rewrite macro (only one side / localized subterm changed)
    const diff = minimalDiffPair(startTerm, endTerm);
    if (
      diff &&
      !(diff.a.kind === 'app' && relOps.has(diff.a.op)) &&
      !(diff.b.kind === 'app' && relOps.has(diff.b.op)) &&
      termSize(diff.a) >= 3 &&
      termSize(diff.a) <= 9 &&
      termSize(diff.b) >= 1 &&
      termSize(diff.b) <= 9
    ) {
      const abs = abstractPair(diff.a, diff.b);
      const sameVars =
        abs.varCount <= 4 &&
        [...abs.varsB].every((v) => abs.varsA.has(v)) &&
        [...abs.varsA].every((v) => abs.varsB.has(v));
      if (sameVars && !termEquals(abs.a, abs.b)) {
        const key = `RW:${termKey(abs.a)}->${termKey(abs.b)}`;
        if (!existingKeys.has(key)) {
          const env = new Map<string, Term>();
          for (let k = 0; k < abs.varCount; k++) env.set(`?${k}`, V(`mc_${k}`));
          const eqTerm = App(relOp, [substitute(abs.a, env), substitute(abs.b, env)]);
          const v = assertDecided(await verifier.verify([], eqTerm, 'macro-subterm'));
          if (v.ok && v.label === 'SOLVED-valid') {
            existingKeys.add(key);
            existingKeys.add(`RW:${termKey(abs.b)}->${termKey(abs.a)}`);
            compressed.push({
              id: nextBrickId(),
              kind: 'subterm-rewrite',
              active: true,
              origin: 'macro-compressed',
              parents: [p1, p2],
              reversible: symOps.has(relOp),
              lhs: abs.a,
              rhs: abs.b,
              birthProblem: problemName,
            });
            continue;
          }
        }
      }
    }

    // Case 2: Top-level relational-move macro (both sides of relation transformed)
    if (
      startTerm.kind === 'app' &&
      endTerm.kind === 'app' &&
      relOps.has(startTerm.op) &&
      relOps.has(endTerm.op) &&
      termSize(startTerm) <= 9 &&
      termSize(endTerm) <= 9 &&
      !isTrivialSym(startTerm, endTerm)
    ) {
      const abs = abstractPair(startTerm, endTerm);
      const subsetVars = abs.varCount <= 4 && [...abs.varsB].every((v) => abs.varsA.has(v));
      if (subsetVars && !isTrivialSym(abs.a, abs.b)) {
        const key = `MV:${termKey(abs.a)}->${termKey(abs.b)}`;
        if (!existingKeys.has(key)) {
          const env = new Map<string, Term>();
          for (let k = 0; k < abs.varCount; k++) env.set(`?${k}`, V(`mm_${k}`));
          const instPrem = substitute(abs.a, env);
          const instConc = substitute(abs.b, env);
          const v = assertDecided(await verifier.verify([instPrem], instConc, 'macro-move'));
          if (v.ok && v.label === 'SOLVED-valid') {
            const vRev = assertDecided(await verifier.verify([instConc], instPrem, 'macro-move-rev'));
            existingKeys.add(key);
            compressed.push({
              id: nextBrickId(),
              kind: 'relational-move',
              active: true,
              origin: 'macro-compressed',
              parents: [p1, p2],
              reversible: vRev.ok && vRev.label === 'SOLVED-valid',
              premises: [abs.a],
              conclusion: abs.b,
              birthProblem: problemName,
            });
          }
        }
      }
    }
  }

  return compressed;
}
