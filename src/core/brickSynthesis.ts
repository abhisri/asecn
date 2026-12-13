/**
 * Domain-Agnostic Atomic Brick Synthesis.
 *
 * ZERO domain imports, ZERO hardcoded algebra or logic rules.
 * Discovers verified 3-leaf subterm rewrites, 2-variable cancellations,
 * top-level relational moves (with converse reversibility checks), and
 * pairwise equation combiners from a practice problem.
 */

import { Term, V, App, termEquals, termKey, substitute } from './term';
import { BudgetedDomainPack, DomainPack } from './domainPack';
import { DomainProblem } from './universalEngine';
import { AtomicBrick, assertDecided, collectBinaryOps, collectDepth2Shapes } from './brickTypes';

/** Enumerate all compact 3-leaf binary trees over `(x, y, z)` using `ops`. */
function enumerate3LeafTrees(vars: [Term, Term, Term], ops: readonly string[]): Term[] {
  const perms: Array<[Term, Term, Term]> = [
    [vars[0], vars[1], vars[2]],
    [vars[0], vars[2], vars[1]],
    [vars[1], vars[0], vars[2]],
    [vars[1], vars[2], vars[0]],
    [vars[2], vars[0], vars[1]],
    [vars[2], vars[1], vars[0]],
  ];
  const out: Term[] = [];
  const seen = new Set<string>();
  const add = (t: Term): void => {
    const k = termKey(t);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  };
  for (const [a, b, c] of perms) {
    for (const op1 of ops) {
      for (const op2 of ops) {
        add(App(op1, [App(op2, [a, b]), c]));
        add(App(op1, [a, App(op2, [b, c])]));
      }
    }
  }
  return out;
}

/**
 * Discover atomic bricks from a practice problem using ONLY the domain verifier.
 * Skips any shape/brick already present in `existingBricks`.
 */
export async function discoverAtomicBricksFromProblem(
  problem: DomainProblem,
  pack: DomainPack,
  verifier: BudgetedDomainPack,
  existingBricks: readonly AtomicBrick[],
  nextBrickId: () => string,
): Promise<AtomicBrick[]> {
  const relOps = new Set(pack.rewriteRelationOps ?? []);
  const relOp = (pack.rewriteRelationOps ?? [])[0];
  if (!relOp) return [];

  const allTerms = [...problem.premises, problem.goal];
  const binOps = collectBinaryOps(allTerms, relOps);
  if (binOps.length === 0) return [];

  const discovered: AtomicBrick[] = [];
  const existingKeys = new Set(
    existingBricks.map((b) =>
      b.kind === 'subterm-rewrite'
        ? `RW:${termKey(b.lhs!)}->${termKey(b.rhs!)}`
        : `MV:${(b.premises ?? []).map(termKey).join(';')}->${termKey(b.conclusion!)}`,
    ),
  );
  const triedShapes = new Set(
    existingBricks.filter((b) => b.kind === 'subterm-rewrite').map((b) => termKey(b.lhs!)),
  );

  // 1. Subterm Equivalence Bricks (depth-2 shapes → verified 3-leaf rewrites)
  const v0 = V('?0');
  const v1 = V('?1');
  const v2 = V('?2');
  const shapes = collectDepth2Shapes(allTerms, relOps);
  const candidates3 = enumerate3LeafTrees([v0, v1, v2], binOps);

  for (const s of shapes) {
    const lhs =
      s.shape === 'right'
        ? App(s.op1, [v0, App(s.op2, [v1, v2])])
        : App(s.op1, [App(s.op2, [v0, v1]), v2]);
    if (triedShapes.has(termKey(lhs))) continue;
    triedShapes.add(termKey(lhs));

    let foundForShape = 0;
    for (const rhs of candidates3) {
      if (termEquals(lhs, rhs)) continue;
      // Prefer structurally distinct re-grouping (different nesting or top op)
      if (lhs.kind === 'app' && rhs.kind === 'app') {
        const lhsNest = lhs.args[0].kind === 'app' ? 'L' : 'R';
        const rhsNest = rhs.args[0].kind === 'app' ? 'L' : 'R';
        if (lhsNest === rhsNest && lhs.op === rhs.op) continue;
      }

      const key = `RW:${termKey(lhs)}->${termKey(rhs)}`;
      if (existingKeys.has(key)) continue;

      // Verify universally with fresh variables
      const freshEnv = new Map<string, Term>([
        ['?0', V('b_x')],
        ['?1', V('b_y')],
        ['?2', V('b_z')],
      ]);
      const eqTerm = App(relOp, [substitute(lhs, freshEnv), substitute(rhs, freshEnv)]);
      const v = assertDecided(await verifier.verify([], eqTerm, 'brick-subterm'));
      if (v.ok && v.label === 'SOLVED-valid') {
        existingKeys.add(key);
        discovered.push({
          id: nextBrickId(),
          kind: 'subterm-rewrite',
          active: true,
          reversible: (pack.symmetricOps ?? []).includes(relOp),
          lhs,
          rhs,
          birthProblem: problem.name,
        });
        foundForShape++;
        // Keep up to 2 distinct canonical rewrites per depth-2 shape to keep branching tight
        if (foundForShape >= 2) break;
      }
    }
  }

  // 1b. 2-Variable Cancellation Bricks (`op1(op2(?0, ?1), ?1) ↔ ?0`, etc.)
  for (const op1 of binOps) {
    for (const op2 of binOps) {
      const cancelCands: Array<{ lhs: Term; rhs: Term }> = [
        { lhs: App(op1, [App(op2, [v0, v1]), v1]), rhs: v0 },
        { lhs: App(op1, [App(op2, [v0, v1]), v0]), rhs: v1 },
        { lhs: App(op1, [v0, App(op2, [v0, v1])]), rhs: v1 },
      ];
      for (const cc of cancelCands) {
        const key = `RW:${termKey(cc.lhs)}->${termKey(cc.rhs)}`;
        if (existingKeys.has(key)) continue;
        const freshEnv = new Map<string, Term>([
          ['?0', V('c_x')],
          ['?1', V('c_y')],
        ]);
        const eqTerm = App(relOp, [substitute(cc.lhs, freshEnv), substitute(cc.rhs, freshEnv)]);
        const v = assertDecided(await verifier.verify([], eqTerm, 'brick-cancel'));
        if (v.ok && v.label === 'SOLVED-valid') {
          existingKeys.add(key);
          discovered.push({
            id: nextBrickId(),
            kind: 'subterm-rewrite',
            active: true,
            reversible: (pack.symmetricOps ?? []).includes(relOp),
            lhs: cc.lhs,
            rhs: cc.rhs,
            birthProblem: problem.name,
          });
        }
      }
    }
  }

  // 2. Top-Level Relational Move Bricks (`rel(op(?0, ?1), ?2) ⊢ rel(?0, op'(?2, ?1))`)
  for (const op of binOps) {
    const prem = App(relOp, [App(op, [v0, v1]), v2]);
    const moveTargets: Term[] = [];
    for (const op2 of binOps) {
      moveTargets.push(App(relOp, [v0, App(op2, [v2, v1])]));
      moveTargets.push(App(relOp, [v1, App(op2, [v0, v2])]));
      moveTargets.push(App(relOp, [v1, App(op2, [v2, v0])]));
    }
    for (const conc of moveTargets) {
      const key = `MV:${termKey(prem)}->${termKey(conc)}`;
      if (existingKeys.has(key)) continue;
      const freshEnv = new Map<string, Term>([
        ['?0', V('m_x')],
        ['?1', V('m_y')],
        ['?2', V('m_z')],
      ]);
      const instPrem = substitute(prem, freshEnv);
      const instConc = substitute(conc, freshEnv);
      const v = assertDecided(await verifier.verify([instPrem], instConc, 'brick-move'));
      if (v.ok && v.label === 'SOLVED-valid') {
        const vRev = assertDecided(await verifier.verify([instConc], instPrem, 'brick-move-rev'));
        existingKeys.add(key);
        discovered.push({
          id: nextBrickId(),
          kind: 'relational-move',
          active: true,
          reversible: vRev.ok && vRev.label === 'SOLVED-valid',
          premises: [prem],
          conclusion: conc,
          birthProblem: problem.name,
        });
      }
    }
  }

  // 2b. Same-Side Cancellation Bricks (`rel(op(?0, ?1), op(?2, ?1)) ⊢ rel(?0, ?2)`)
  for (const op of binOps) {
    const prem = App(relOp, [App(op, [v0, v1]), App(op, [v2, v1])]);
    const conc = App(relOp, [v0, v2]);
    const key = `MV:${termKey(prem)}->${termKey(conc)}`;
    if (existingKeys.has(key)) continue;
    const freshEnv = new Map<string, Term>([
      ['?0', V('sc_x')],
      ['?1', V('sc_y')],
      ['?2', V('sc_z')],
    ]);
    const instPrem = substitute(prem, freshEnv);
    const instConc = substitute(conc, freshEnv);
    const v = assertDecided(await verifier.verify([instPrem], instConc, 'brick-side-cancel'));
    if (v.ok && v.label === 'SOLVED-valid') {
      const vRev = assertDecided(await verifier.verify([instConc], instPrem, 'brick-side-cancel-rev'));
      existingKeys.add(key);
      discovered.push({
        id: nextBrickId(),
        kind: 'relational-move',
        active: true,
        reversible: vRev.ok && vRev.label === 'SOLVED-valid',
        premises: [prem],
        conclusion: conc,
        birthProblem: problem.name,
      });
    }
  }

  // 2c. Self-Doubling Cancellation Bricks (`rel(op(?0, ?0), op(?1, ?1)) ⊢ rel(?0, ?1)`)
  for (const op of binOps) {
    const prem = App(relOp, [App(op, [v0, v0]), App(op, [v1, v1])]);
    const conc = App(relOp, [v0, v1]);
    const key = `MV:${termKey(prem)}->${termKey(conc)}`;
    if (existingKeys.has(key)) continue;
    const freshEnv = new Map<string, Term>([
      ['?0', V('sd_x')],
      ['?1', V('sd_y')],
    ]);
    const instPrem = substitute(prem, freshEnv);
    const instConc = substitute(conc, freshEnv);
    const v = assertDecided(await verifier.verify([instPrem], instConc, 'brick-double-cancel'));
    if (v.ok && v.label === 'SOLVED-valid') {
      const vRev = assertDecided(await verifier.verify([instConc], instPrem, 'brick-double-cancel-rev'));
      existingKeys.add(key);
      discovered.push({
        id: nextBrickId(),
        kind: 'relational-move',
        active: true,
        reversible: vRev.ok && vRev.label === 'SOLVED-valid',
        premises: [prem],
        conclusion: conc,
        birthProblem: problem.name,
      });
    }
  }

  // 3. Pairwise Equation Combiner Bricks (`rel(?0, ?1), rel(?2, ?3) ⊢ rel(op(?0, ?2), op(?1, ?3))`)
  if (problem.premises.length >= 2) {
    const v3 = V('?3');
    for (const op of binOps) {
      const p1 = App(relOp, [v0, v1]);
      const p2 = App(relOp, [v2, v3]);
      const conc = App(relOp, [App(op, [v0, v2]), App(op, [v1, v3])]);
      const key = `MV:${termKey(p1)};${termKey(p2)}->${termKey(conc)}`;
      if (existingKeys.has(key)) continue;
      const freshEnv = new Map<string, Term>([
        ['?0', V('p_a')],
        ['?1', V('p_b')],
        ['?2', V('p_c')],
        ['?3', V('p_d')],
      ]);
      const v = assertDecided(
        await verifier.verify([substitute(p1, freshEnv), substitute(p2, freshEnv)], substitute(conc, freshEnv), 'brick-pair'),
      );
      if (v.ok && v.label === 'SOLVED-valid') {
        existingKeys.add(key);
        discovered.push({
          id: nextBrickId(),
          kind: 'pair-combine',
          active: true,
          premises: [p1, p2],
          conclusion: conc,
          birthProblem: problem.name,
        });
      }
    }
  }

  return discovered;
}
