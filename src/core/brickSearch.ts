/**
 * Domain-Agnostic Guided Brick Chaining (Eval-Time, Discovery OFF).
 *
 * ZERO domain imports. Runs bidirectional best-first beam search with:
 *   - Context-conditioned EUCE experience policy (stratified 75/25 beam)
 *   - Verified-reversible backward unfolding & reflexive closure
 *   - Primary step-level proof verification (`verifyProofSteps`) + whole-problem cross-check
 *   - Pairwise nuisance-variable subproblem decomposition
 */

import {
  Term,
  App,
  collectVars,
  termEquals,
  termKey,
  termSize,
  matchTuple,
  substitute,
  rewriteSubterms,
  replaceExactTerm,
  orderedTuples,
} from './term';
import { BudgetedDomainPack, DomainPack } from './domainPack';
import { DomainProblem } from './universalEngine';
import {
  AtomicBrick,
  BrickExperienceMap,
  ProofStep,
  assertDecided,
  extractProblemContextFeatures,
} from './brickTypes';
import { computeBrickUtility, selectStratifiedBeam } from './eucePolicy';

/** Extract multiset of leaf atoms on each side of a binary relation `rel(L, R)`. */
function sideAtomCounts(t: Term): Map<string, number> {
  const counts = new Map<string, number>();
  const walk = (x: Term): void => {
    if (x.kind === 'var' || x.kind === 'const') {
      const k = termKey(x);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    } else {
      for (const a of x.args) walk(a);
    }
  };
  walk(t);
  return counts;
}

function multisetDiff(a: Map<string, number>, b: Map<string, number>): number {
  let diff = 0;
  const keys = new Set([...a.keys(), ...b.keys()]);
  for (const k of keys) diff += Math.abs((a.get(k) ?? 0) - (b.get(k) ?? 0));
  return diff;
}

/** Net out atoms appearing equally on both sides (cancellable atoms). */
function netSideCounts(l: Map<string, number>, r: Map<string, number>): [Map<string, number>, Map<string, number>] {
  const nl = new Map(l);
  const nr = new Map(r);
  for (const [k, cl] of l.entries()) {
    const cr = r.get(k) ?? 0;
    const m = Math.min(cl, cr);
    if (m > 0) {
      nl.set(k, cl - m);
      nr.set(k, cr - m);
    }
  }
  return [nl, nr];
}

/**
 * Purely structural distance from a candidate equation `eq` to `goal`:
 *   - 0 if identical (or symmetric match on `symmetricOps`)
 *   - Lower when atoms are on the same side as `goal`, fewer stray ops, and closer AST size.
 */
function structuralDistance(eq: Term, goal: Term, symmetricOps: ReadonlySet<string>): number {
  if (termEquals(eq, goal)) return 0;
  if (eq.kind === 'app' && goal.kind === 'app' && eq.op === goal.op && eq.args.length === 2 && goal.args.length === 2) {
    if (symmetricOps.has(eq.op) && termEquals(eq.args[0], goal.args[1]) && termEquals(eq.args[1], goal.args[0])) {
      return 0;
    }
    const [gL, gR] = netSideCounts(sideAtomCounts(goal.args[0]), sideAtomCounts(goal.args[1]));
    const [eL, eR] = netSideCounts(sideAtomCounts(eq.args[0]), sideAtomCounts(eq.args[1]));

    const directSide = multisetDiff(eL, gL) + multisetDiff(eR, gR);
    const flippedSide = symmetricOps.has(eq.op) ? multisetDiff(eL, gR) + multisetDiff(eR, gL) : 999;
    const sideDist = Math.min(directSide, flippedSide);
    const sizeDist = Math.abs(termSize(eq) - termSize(goal)) * 0.25;
    return 1 + sideDist * 2 + sizeDist;
  }
  return 50 + Math.abs(termSize(eq) - termSize(goal));
}

/**
 * Attempt to solve `problem` using ONLY the supplied `bricks` via guided
 * best-first beam search (ZERO new learning during evaluation!).
 *
 * Every accepted proof has every individual transition verified by `verifyProofSteps`
 * plus a whole-problem cross-check via `verifier.verify(problem.premises, problem.goal)`.
 */
export async function solveByBrickChaining(
  problem: DomainProblem,
  bricks: readonly AtomicBrick[],
  pack: DomainPack,
  verifier: BudgetedDomainPack,
  opts: {
    maxSteps?: number;
    beamWidth?: number;
    experience?: BrickExperienceMap;
    useExperiencePolicy?: boolean;
    allowDecomposition?: boolean;
  } = {},
): Promise<{
  solved: boolean;
  stepsUsed: number;
  bricksUsed: string[];
  proofSteps: ProofStep[];
  verifierCalls: number;
  nodesExpanded: number;
  ruleAttempts: number;
  wallMs: number;
  brickExpansions: Record<string, number>;
}> {
  const searchT0 = Date.now();
  const maxSteps = opts.maxSteps ?? 8;
  const beamWidth = opts.beamWidth ?? 64;
  const symOps = new Set(pack.symmetricOps ?? []);
  const relOps = new Set(pack.rewriteRelationOps ?? []);
  const before = verifier.snapshot();

  const useExp = Boolean(opts.useExperiencePolicy && opts.experience && Object.keys(opts.experience).length > 0);
  const contextFeatures = useExp ? extractProblemContextFeatures(problem, relOps) : [];
  const utilityCache = new Map<string, { utility: number; chronicDeadEnd: boolean }>();
  if (useExp) {
    for (const b of bricks) {
      const u = computeBrickUtility(b.id, opts.experience, contextFeatures);
      if (u) utilityCache.set(b.id, u);
    }
  }
  const hasActiveExp = useExp && utilityCache.size > 0;
  const byUtilityDesc = (a: AtomicBrick, b: AtomicBrick): number => {
    if (!hasActiveExp) return 0;
    const ua = utilityCache.get(a.id)?.utility ?? 0;
    const ub = utilityCache.get(b.id)?.utility ?? 0;
    return ub - ua;
  };

  const activeBricks = bricks.filter((b) => b.active);
  const subtermBricks = activeBricks.filter((b) => b.kind === 'subterm-rewrite').sort(byUtilityDesc);
  const moveBricks = activeBricks.filter((b) => b.kind === 'relational-move').sort(byUtilityDesc);
  const pairBricks = activeBricks.filter((b) => b.kind === 'pair-combine').sort(byUtilityDesc);

  // O(1) top-level operator-signature guard for move bricks so adding macros never wastes
  // match attempts on equations whose top-level `(lhsOp, rhsOp)` cannot match the brick.
  const canMoveMatchEq = (mb: AtomicBrick, eq: Term): boolean => {
    const p = mb.premises?.[0];
    if (!p || p.kind !== 'app' || eq.kind !== 'app' || p.op !== eq.op || p.args.length !== 2 || eq.args.length !== 2) {
      return true;
    }
    const checkSide = (pat: Term, tgt: Term): boolean =>
      pat.kind !== 'app' || (tgt.kind === 'app' && pat.op === tgt.op && pat.args.length === tgt.args.length);
    if (checkSide(p.args[0], eq.args[0]) && checkSide(p.args[1], eq.args[1])) return true;
    if (symOps.has(eq.op) && checkSide(p.args[0], eq.args[1]) && checkSide(p.args[1], eq.args[0])) return true;
    return false;
  };

  const brickExpansions: Record<string, number> = {};
  const bumpExp = (id: string): void => {
    brickExpansions[id] = (brickExpansions[id] ?? 0) + 1;
  };
  let nodesExpanded = 0;
  let ruleAttempts = 0;

  // Canonical key modulo top-level symmetry (e.g. `a = b` and `b = a` share one key)
  const canonEqKey = (eq: Term): string => {
    const k1 = termKey(eq);
    if (eq.kind === 'app' && eq.args.length === 2 && symOps.has(eq.op)) {
      const k2 = termKey(App(eq.op, [eq.args[1], eq.args[0]]));
      return k1 < k2 ? k1 : k2;
    }
    return k1;
  };

  interface Node {
    eq: Term;
    dist: number;
    priority: number;
    bricksUsed: string[];
    trace: ProofStep[];
    depth: number;
  }

  const computePriority = (dist: number, used: readonly string[]): number => {
    if (!hasActiveExp || used.length === 0) return dist;
    let sumU = 0;
    for (const id of used) {
      const info = utilityCache.get(id);
      if (info) sumU += info.utility;
    }
    const avgU = sumU / used.length;
    // Strict tie-breaking EUCE adjustment (< 0.25 step of structuralDistance):
    // never overrides a strictly closer structural state, only breaks ties & orders bricks.
    return dist - 0.2 * avgU;
  };

  // Meet-in-the-middle: expand BOTH forward from premises AND backward from goal!
  const fwdVisited = new Map<string, Node>();
  const bwdVisited = new Map<string, Node>();
  let fwdFrontier: Node[] = [];
  let bwdFrontier: Node[] = [];

  const maxSize = Math.max(termSize(problem.goal), ...problem.premises.map(termSize)) + 28;

  const containsVar = (t: Term, varName: string): boolean => {
    if (t.kind === 'var') return t.name === varName;
    if (t.kind === 'const') return false;
    return t.args.some((a) => containsVar(a, varName));
  };
  const replaceAllVar = (t: Term, varName: string, rep: Term): Term => {
    if (t.kind === 'var') return t.name === varName ? rep : t;
    if (t.kind === 'const') return t;
    return App(
      t.op,
      t.args.map((a) => replaceAllVar(a, varName, rep)),
    );
  };

  // Pre-extract acyclic variable-definition premises `var = expr` (where `var ∉ vars(expr)`)
  // for sound, reversible backward goal unfolding (domain-agnostic equivalence elimination).
  const varDefs: Array<{ varName: string; expr: Term; premStr: string }> = [];
  for (const prem of problem.premises) {
    if (prem.kind === 'app' && prem.args.length === 2 && relOps.has(prem.op) && symOps.has(prem.op)) {
      const [pl, pr] = prem.args;
      if (pl.kind === 'var' && !containsVar(pr, pl.name)) {
        varDefs.push({ varName: pl.name, expr: pr, premStr: pack.print(prem) });
      } else if (pr.kind === 'var' && !containsVar(pl, pr.name)) {
        varDefs.push({ varName: pr.name, expr: pl, premStr: pack.print(prem) });
      }
    }
  }

  const pushSide = (
    eq: Term,
    used: string[],
    trace: ProofStep[],
    depth: number,
    target: Term,
    visitedMap: Map<string, Node>,
    bucket: Node[],
    otherVisited?: Map<string, Node>,
    isBackwardSide = false,
  ): boolean => {
    if (termSize(eq) > maxSize) return false;
    const k = canonEqKey(eq);
    if (visitedMap.has(k)) return false;
    const dist =
      isBackwardSide && eq.kind === 'app' && eq.args.length === 2 && relOps.has(eq.op)
        ? Math.min(
            structuralDistance(eq, target, symOps),
            multisetDiff(sideAtomCounts(eq.args[0]), sideAtomCounts(eq.args[1])) * 2 +
              (termEquals(eq.args[0], eq.args[1]) ? 0 : 1 + Math.abs(termSize(eq.args[0]) - termSize(eq.args[1])) * 0.25),
          )
        : structuralDistance(eq, target, symOps);
    const node: Node = { eq, dist, priority: computePriority(dist, used), bricksUsed: used, trace, depth };
    visitedMap.set(k, node);
    bucket.push(node);
    if (otherVisited && otherVisited.has(k)) return true;
    if (
      isBackwardSide &&
      eq.kind === 'app' &&
      eq.args.length === 2 &&
      relOps.has(eq.op) &&
      symOps.has(eq.op) &&
      termEquals(eq.args[0], eq.args[1])
    ) {
      return true;
    }
    return false;
  };

  for (const p of problem.premises) {
    pushSide(p, [], [], 0, problem.goal, fwdVisited, fwdFrontier);
  }
  if (problem.premises.length >= 2 && pairBricks.length > 0) {
    for (const [i, j] of orderedTuples(problem.premises.length, 2)) {
      const xs = [problem.premises[i], problem.premises[j]];
      for (const pb of pairBricks) {
        ruleAttempts++;
        for (const env of matchTuple(pb.premises!, xs, symOps, 2)) {
          bumpExp(pb.id);
          const derived = substitute(pb.conclusion!, env);
          const stepRec: ProofStep = {
            action: pb.id,
            from: `${pack.print(xs[0])} ; ${pack.print(xs[1])}`,
            to: pack.print(derived),
            fromTerms: [xs[0], xs[1]],
            toTerm: derived,
          };
          pushSide(derived, [pb.id], [stepRec], 1, problem.goal, fwdVisited, fwdFrontier);
        }
      }
    }
  }

  // Seed backward frontier from `problem.goal`
  const primaryPremise = problem.premises[0];
  pushSide(problem.goal, [], [], 0, primaryPremise, bwdVisited, bwdFrontier);

  /**
   * Primary proof-step acceptance: independently verifies EVERY transition in
   * `steps` via the domain verifier before accepting a proof (so an unrelated
   * premise can never mask an invalid brick transition like `a*a=b*b -> a=b`).
   */
  const verifyProofSteps = async (steps: readonly ProofStep[], stepPremises: readonly Term[]): Promise<boolean> => {
    for (const s of steps) {
      let toTerm: Term;
      if (s.toTerm) {
        toTerm = s.toTerm;
      } else {
        try {
          toTerm = pack.parse(s.to);
        } catch {
          return false;
        }
      }
      if (s.fromTerms && s.fromTerms.length > 1) {
        const v = assertDecided(await verifier.verify(s.fromTerms, toTerm, 'proof-step-pair'));
        if (!v.ok || v.label !== 'SOLVED-valid') return false;
      } else if (!s.fromTerms && s.from.includes(' ; ')) {
        const parts = s.from.split(' ; ').map((x) => x.trim());
        let fromTerms: Term[];
        try {
          fromTerms = parts.map((p) => pack.parse(p));
        } catch {
          return false;
        }
        const v = assertDecided(await verifier.verify(fromTerms, toTerm, 'proof-step-pair'));
        if (!v.ok || v.label !== 'SOLVED-valid') return false;
      } else {
        let fromTerm: Term;
        if (s.fromTerms && s.fromTerms.length === 1) {
          fromTerm = s.fromTerms[0];
        } else {
          try {
            fromTerm = pack.parse(s.from);
          } catch {
            return false;
          }
        }
        const usesPremise =
          s.action.startsWith('SUBST(') ||
          s.action.startsWith('SUBST-REV(') ||
          s.action.startsWith('UNFOLD(');
        const ctx = usesPremise ? [...stepPremises, fromTerm] : [fromTerm];
        const v = assertDecided(
          await verifier.verify(ctx, toTerm, usesPremise ? 'proof-step-subst' : 'proof-step-brick'),
        );
        if (!v.ok || v.label !== 'SOLVED-valid') return false;
      }
    }
    return true;
  };

  const rejectedMeetKeys = new Set<string>();
  const rejectedReflKeys = new Set<string>();

  const checkIntersection = async (): Promise<{
    solved: boolean;
    stepsUsed: number;
    bricksUsed: string[];
    proofSteps: ProofStep[];
  } | null> => {
    // 1. Direct meet-in-the-middle intersection between forward and backward frontiers
    for (const [k, fNode] of fwdVisited.entries()) {
      const bNode = bwdVisited.get(k);
      if (bNode) {
        const meetSig = `${k}|${fNode.trace.length}|${bNode.trace.length}`;
        if (rejectedMeetKeys.has(meetSig)) continue;
        const reversedBwd: ProofStep[] = [...bNode.trace].reverse().map((s) => ({
          action: `${s.action} (inv)`,
          from: s.to,
          to: s.from,
          ...(s.toTerm ? { fromTerms: [s.toTerm] } : {}),
          ...(s.fromTerms && s.fromTerms.length === 1 ? { toTerm: s.fromTerms[0] } : {}),
        }));
        const proofSteps = [...fNode.trace, ...reversedBwd];
        const stepsOk = await verifyProofSteps(proofSteps, problem.premises);
        if (!stepsOk) {
          rejectedMeetKeys.add(meetSig);
          continue;
        }
        const v = assertDecided(await verifier.verify(problem.premises, problem.goal, 'brick-chain-meet-crosscheck'));
        if (v.ok && v.label === 'SOLVED-valid') {
          return {
            solved: true,
            stepsUsed: proofSteps.length,
            bricksUsed: [...new Set([...fNode.bricksUsed, ...bNode.bricksUsed])],
            proofSteps,
          };
        }
        rejectedMeetKeys.add(meetSig);
      }
    }
    // 2. Reflexive closure on backward frontier
    for (const [rk, bNode] of bwdVisited.entries()) {
      if (
        bNode.eq.kind === 'app' &&
        bNode.eq.args.length === 2 &&
        relOps.has(bNode.eq.op) &&
        symOps.has(bNode.eq.op) &&
        termEquals(bNode.eq.args[0], bNode.eq.args[1])
      ) {
        const reflSig = `${rk}|${bNode.trace.length}`;
        if (rejectedReflKeys.has(reflSig)) continue;
        const reversedBwd: ProofStep[] = [...bNode.trace].reverse().map((s) => ({
          action: `${s.action} (inv)`,
          from: s.to,
          to: s.from,
          ...(s.toTerm ? { fromTerms: [s.toTerm] } : {}),
          ...(s.fromTerms && s.fromTerms.length === 1 ? { toTerm: s.fromTerms[0] } : {}),
        }));
        const stepsOk = await verifyProofSteps(reversedBwd, problem.premises);
        if (!stepsOk) {
          rejectedReflKeys.add(reflSig);
          continue;
        }
        const v = assertDecided(await verifier.verify(problem.premises, problem.goal, 'brick-chain-refl-crosscheck'));
        if (v.ok && v.label === 'SOLVED-valid') {
          return {
            solved: true,
            stepsUsed: reversedBwd.length,
            bricksUsed: [...new Set(bNode.bricksUsed)],
            proofSteps: reversedBwd,
          };
        }
        rejectedReflKeys.add(reflSig);
      }
    }
    return null;
  };

  const expandOneSide = (
    beam: Node[],
    step: number,
    target: Term,
    visitedMap: Map<string, Node>,
    otherVisited: Map<string, Node>,
    allowPremiseSub: boolean,
  ): Node[] => {
    const isBackward = !allowPremiseSub;
    const next: Node[] = [];
    for (const node of beam) {
      nodesExpanded++;
      const fromStr = pack.print(node.eq);
      // A. Subterm rewrites
      for (const b of subtermBricks) {
        if (isBackward && b.reversible === false) continue;
        ruleAttempts++;
        for (const rw of rewriteSubterms(node.eq, b.lhs!, b.rhs!, symOps, 4)) {
          bumpExp(b.id);
          if (
            pushSide(
              rw,
              [...node.bricksUsed, b.id],
              [...node.trace, { action: b.id, from: fromStr, to: pack.print(rw), fromTerms: [node.eq], toTerm: rw }],
              step,
              target,
              visitedMap,
              next,
              otherVisited,
              isBackward,
            )
          ) {
            return next;
          }
        }
        if (termSize(b.rhs!) > 1 && b.reversible !== false) {
          ruleAttempts++;
          for (const rw of rewriteSubterms(node.eq, b.rhs!, b.lhs!, symOps, 3)) {
            bumpExp(b.id);
            if (
              pushSide(
                rw,
                [...node.bricksUsed, b.id],
                [...node.trace, { action: `${b.id} (rev)`, from: fromStr, to: pack.print(rw), fromTerms: [node.eq], toTerm: rw }],
                step,
                target,
                visitedMap,
                next,
                otherVisited,
                isBackward,
              )
            ) {
              return next;
            }
          }
        }
      }
      // B. Top-level relational moves (backward only applies verified-reversible moves)
      for (const mb of moveBricks) {
        if (isBackward && mb.reversible !== true) continue;
        if (!canMoveMatchEq(mb, node.eq)) continue;
        ruleAttempts++;
        for (const env of matchTuple(mb.premises!, [node.eq], symOps, 4)) {
          bumpExp(mb.id);
          const derived = substitute(mb.conclusion!, env);
          if (
            pushSide(
              derived,
              [...node.bricksUsed, mb.id],
              [...node.trace, { action: mb.id, from: fromStr, to: pack.print(derived), fromTerms: [node.eq], toTerm: derived }],
              step,
              target,
              visitedMap,
              next,
              otherVisited,
              isBackward,
            )
          ) {
            return next;
          }
        }
      }
      // B2. Reversible backward goal unfolding via acyclic variable-definition premises
      if (isBackward && varDefs.length > 0) {
        for (const def of varDefs) {
          if (containsVar(node.eq, def.varName)) {
            ruleAttempts++;
            const unfolded = replaceAllVar(node.eq, def.varName, def.expr);
            if (
              pushSide(
                unfolded,
                node.bricksUsed,
                [...node.trace, { action: `UNFOLD(${def.premStr})`, from: fromStr, to: pack.print(unfolded), fromTerms: [node.eq], toTerm: unfolded }],
                step,
                target,
                visitedMap,
                next,
                otherVisited,
                true,
              )
            ) {
              return next;
            }
          }
        }
      }
      // C. Multi-premise pairwise combination on forward side
      if (allowPremiseSub && problem.premises.length >= 2 && pairBricks.length > 0 && step <= problem.premises.length + 1) {
        for (const prem of problem.premises) {
          for (const pb of pairBricks) {
            ruleAttempts++;
            for (const env of matchTuple(pb.premises!, [node.eq, prem], symOps, 2)) {
              bumpExp(pb.id);
              const derived = substitute(pb.conclusion!, env);
              if (
                pushSide(
                  derived,
                  [...node.bricksUsed, pb.id],
                  [...node.trace, { action: pb.id, from: `${fromStr} ; ${pack.print(prem)}`, to: pack.print(derived), fromTerms: [node.eq, prem], toTerm: derived }],
                  step,
                  target,
                  visitedMap,
                  next,
                  otherVisited,
                )
              ) {
                return next;
              }
            }
          }
        }
      }
      // D. Exact premise substitution on forward side
      if (allowPremiseSub) {
        for (const prem of problem.premises) {
          if (prem.kind === 'app' && relOps.has(prem.op) && prem.args.length === 2) {
            const [pl, pr] = prem.args;
            if (!termEquals(pl, pr)) {
              ruleAttempts++;
              for (const rw of replaceExactTerm(node.eq, pl, pr, 2)) {
                if (
                  pushSide(
                    rw,
                    node.bricksUsed,
                    [...node.trace, { action: `SUBST(${pack.print(prem)})`, from: fromStr, to: pack.print(rw), fromTerms: [node.eq], toTerm: rw }],
                    step,
                    target,
                    visitedMap,
                    next,
                    otherVisited,
                  )
                ) {
                  return next;
                }
              }
              for (const rw of replaceExactTerm(node.eq, pr, pl, 2)) {
                if (
                  pushSide(
                    rw,
                    node.bricksUsed,
                    [...node.trace, { action: `SUBST-REV(${pack.print(prem)})`, from: fromStr, to: pack.print(rw), fromTerms: [node.eq], toTerm: rw }],
                    step,
                    target,
                    visitedMap,
                    next,
                    otherVisited,
                  )
                ) {
                  return next;
                }
              }
            }
          }
        }
      }
    }
    return next;
  };

  const hit0 = await checkIntersection();
  if (hit0) {
    return {
      ...hit0,
      verifierCalls: verifier.delta(before).calls,
      nodesExpanded,
      ruleAttempts,
      wallMs: Date.now() - searchT0,
      brickExpansions,
    };
  }

  for (let step = 1; step <= maxSteps; step++) {
    if (fwdFrontier.length > 0) {
      fwdFrontier = expandOneSide(
        selectStratifiedBeam(fwdFrontier, beamWidth, hasActiveExp),
        step,
        problem.goal,
        fwdVisited,
        bwdVisited,
        true,
      );
    }
    const hit1 = await checkIntersection();
    if (hit1) {
      return {
        ...hit1,
        verifierCalls: verifier.delta(before).calls,
        nodesExpanded,
        ruleAttempts,
        wallMs: Date.now() - searchT0,
        brickExpansions,
      };
    }

    if (bwdFrontier.length > 0) {
      bwdFrontier = expandOneSide(
        selectStratifiedBeam(bwdFrontier, beamWidth, hasActiveExp),
        step,
        primaryPremise,
        bwdVisited,
        fwdVisited,
        false,
      );
    }
    const hit2 = await checkIntersection();
    if (hit2) {
      return {
        ...hit2,
        verifierCalls: verifier.delta(before).calls,
        nodesExpanded,
        ruleAttempts,
        wallMs: Date.now() - searchT0,
        brickExpansions,
      };
    }

    if (fwdFrontier.length === 0 && bwdFrontier.length === 0) break;
  }

  // ── Goal-Driven Subproblem Decomposition ───────────────────────────────────
  if (opts.allowDecomposition !== false && activeBricks.length > 0 && problem.premises.length >= 2 && pairBricks.length > 0) {
    const goalVars = new Set<string>();
    collectVars(problem.goal, goalVars);

    const nuisanceScore = (t: Term): number => {
      const vs = new Set<string>();
      collectVars(t, vs);
      let nuis = 0;
      for (const v of vs) {
        if (!goalVars.has(v)) nuis++;
      }
      return nuis * 10 + termSize(t);
    };

    const derivedLemmas: Array<{ eq: Term; bricksUsed: string[]; trace: ProofStep[] }> = [];
    const seenLemmaKeys = new Set<string>(problem.premises.map(canonEqKey));

    for (let i = 0; i < problem.premises.length && derivedLemmas.length < 4; i++) {
      const vi = new Set<string>();
      collectVars(problem.premises[i], vi);
      for (let j = i + 1; j < problem.premises.length && derivedLemmas.length < 4; j++) {
        const vj = new Set<string>();
        collectVars(problem.premises[j], vj);
        let shared = false;
        for (const v of vi) {
          if (vj.has(v)) {
            shared = true;
            break;
          }
        }
        if (!shared) continue;

        const pairPrem = [problem.premises[i], problem.premises[j]];
        const baseScore = Math.min(nuisanceScore(pairPrem[0]), nuisanceScore(pairPrem[1]));

        const subVisited = new Map<string, { eq: Term; score: number; bricksUsed: string[]; trace: ProofStep[] }>();
        let subFrontier: Array<{ eq: Term; score: number; bricksUsed: string[]; trace: ProofStep[] }> = [];
        const subPush = (eq: Term, used: string[], trace: ProofStep[]): void => {
          if (termSize(eq) > maxSize) return;
          const k = canonEqKey(eq);
          if (subVisited.has(k)) return;
          const node = { eq, score: nuisanceScore(eq), bricksUsed: used, trace };
          subVisited.set(k, node);
          subFrontier.push(node);
        };

        for (const pb of pairBricks) {
          for (const xs of [pairPrem, [pairPrem[1], pairPrem[0]]]) {
            ruleAttempts++;
            for (const env of matchTuple(pb.premises!, xs, symOps, 2)) {
              bumpExp(pb.id);
              const d = substitute(pb.conclusion!, env);
              subPush(d, [pb.id], [{ action: pb.id, from: `${pack.print(xs[0])} ; ${pack.print(xs[1])}`, to: pack.print(d), fromTerms: [xs[0], xs[1]], toTerm: d }]);
            }
          }
        }

        let best: { eq: Term; score: number; bricksUsed: string[]; trace: ProofStep[] } | null = null;
        for (let s = 1; s <= 5 && subFrontier.length > 0; s++) {
          subFrontier.sort((a, b) => a.score - b.score);
          const subBeam = subFrontier.slice(0, 24);
          const nextSub: typeof subFrontier = [];
          for (const n of subBeam) {
            nodesExpanded++;
            if (
              !seenLemmaKeys.has(canonEqKey(n.eq)) &&
              n.score < baseScore &&
              !(n.eq.kind === 'app' && n.eq.args.length === 2 && termEquals(n.eq.args[0], n.eq.args[1]))
            ) {
              if (!best || n.score < best.score) best = n;
            }
            const fromStr = pack.print(n.eq);
            for (const b of subtermBricks) {
              ruleAttempts++;
              for (const rw of rewriteSubterms(n.eq, b.lhs!, b.rhs!, symOps, 4)) {
                bumpExp(b.id);
                const k = canonEqKey(rw);
                if (!subVisited.has(k) && termSize(rw) <= maxSize) {
                  const nn = {
                    eq: rw,
                    score: nuisanceScore(rw),
                    bricksUsed: [...n.bricksUsed, b.id],
                    trace: [...n.trace, { action: b.id, from: fromStr, to: pack.print(rw), fromTerms: [n.eq], toTerm: rw }],
                  };
                  subVisited.set(k, nn);
                  nextSub.push(nn);
                }
              }
              if (termSize(b.rhs!) > 1 && b.reversible !== false) {
                ruleAttempts++;
                for (const rw of rewriteSubterms(n.eq, b.rhs!, b.lhs!, symOps, 2)) {
                  bumpExp(b.id);
                  const k = canonEqKey(rw);
                  if (!subVisited.has(k) && termSize(rw) <= maxSize) {
                    const nn = {
                      eq: rw,
                      score: nuisanceScore(rw),
                      bricksUsed: [...n.bricksUsed, b.id],
                      trace: [...n.trace, { action: `${b.id} (rev)`, from: fromStr, to: pack.print(rw), fromTerms: [n.eq], toTerm: rw }],
                    };
                    subVisited.set(k, nn);
                    nextSub.push(nn);
                  }
                }
              }
            }
            for (const mb of moveBricks) {
              if (!canMoveMatchEq(mb, n.eq)) continue;
              ruleAttempts++;
              for (const env of matchTuple(mb.premises!, [n.eq], symOps, 3)) {
                bumpExp(mb.id);
                const d = substitute(mb.conclusion!, env);
                const k = canonEqKey(d);
                if (!subVisited.has(k) && termSize(d) <= maxSize) {
                  const nn = {
                    eq: d,
                    score: nuisanceScore(d),
                    bricksUsed: [...n.bricksUsed, mb.id],
                    trace: [...n.trace, { action: mb.id, from: fromStr, to: pack.print(d), fromTerms: [n.eq], toTerm: d }],
                  };
                  subVisited.set(k, nn);
                  nextSub.push(nn);
                }
              }
            }
          }
          subFrontier = nextSub;
        }
        for (const n of subFrontier) {
          if (
            !seenLemmaKeys.has(canonEqKey(n.eq)) &&
            n.score < baseScore &&
            !(n.eq.kind === 'app' && n.eq.args.length === 2 && termEquals(n.eq.args[0], n.eq.args[1]))
          ) {
            if (!best || n.score < best.score) best = n;
          }
        }

        if (best) {
          const vLem = assertDecided(await verifier.verify(pairPrem, best.eq, 'brick-subgoal-lemma'));
          if (vLem.ok && vLem.label === 'SOLVED-valid') {
            seenLemmaKeys.add(canonEqKey(best.eq));
            derivedLemmas.push({ eq: best.eq, bricksUsed: best.bricksUsed, trace: best.trace });
          }
        }
      }
    }

    if (derivedLemmas.length > 0) {
      const augmented: DomainProblem = {
        name: `${problem.name}__decomp`,
        family: problem.family,
        premises: [...problem.premises, ...derivedLemmas.map((l) => l.eq)],
        goal: problem.goal,
      };
      const reRes = await solveByBrickChaining(augmented, bricks, pack, verifier, {
        ...opts,
        maxSteps: Math.min(maxSteps, 6),
        allowDecomposition: false,
      });
      nodesExpanded += reRes.nodesExpanded;
      ruleAttempts += reRes.ruleAttempts;
      for (const [id, c] of Object.entries(reRes.brickExpansions)) {
        brickExpansions[id] = (brickExpansions[id] ?? 0) + c;
      }
      if (reRes.solved) {
        const lemmaTraces = derivedLemmas.flatMap((l) => l.trace);
        const lemmaStepsOk = await verifyProofSteps(lemmaTraces, problem.premises);
        if (lemmaStepsOk) {
          const vWhole = assertDecided(
            await verifier.verify(problem.premises, problem.goal, 'brick-decomp-whole-crosscheck'),
          );
          if (vWhole.ok && vWhole.label === 'SOLVED-valid') {
            const lemmaBricks = derivedLemmas.flatMap((l) => l.bricksUsed);
            const proofSteps = [...lemmaTraces, ...reRes.proofSteps];
            return {
              solved: true,
              stepsUsed: proofSteps.length,
              bricksUsed: [...new Set([...lemmaBricks, ...reRes.bricksUsed])],
              proofSteps,
              verifierCalls: verifier.delta(before).calls,
              nodesExpanded,
              ruleAttempts,
              wallMs: Date.now() - searchT0,
              brickExpansions,
            };
          }
        }
      }
    }
  }

  return {
    solved: false,
    stepsUsed: maxSteps * 2,
    bricksUsed: [],
    proofSteps: [],
    verifierCalls: verifier.delta(before).calls,
    nodesExpanded,
    ruleAttempts,
    wallMs: Date.now() - searchT0,
    brickExpansions,
  };
}
