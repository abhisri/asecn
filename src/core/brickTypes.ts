/**
 * Shared types and AST helpers for domain-agnostic atomic brick discovery,
 * EUCE search policy, macro compression, and guided brick chaining.
 *
 * ZERO domain imports.
 */

import { Term } from './term';
import { VerificationOutcome } from './domainPack';
import { DomainProblem } from './universalEngine';
import { ArtifactLifecycleState, VerificationScope } from './governance/admissionPolicy';

export class BrickUndecidedError extends Error {
  constructor(readonly outcome: VerificationOutcome) {
    super(`VERIFIER-UNKNOWN in atomic brick path: ${outcome.label}`);
    this.name = 'BrickUndecidedError';
  }
}

export interface ProofStep {
  action: string;
  from: string;
  to: string;
  /** Structured AST terms carried directly to avoid fragile string round-tripping. */
  fromTerms?: Term[];
  toTerm?: Term;
}

/**
 * Domain-agnostic experience record per atomic brick (EUCE search policy).
 * Recorded during practice solves; persisted in `EngineFreeze`; individually
 * ablatable by clearing `brickExperience` while keeping the exact same bricks.
 */
export interface BrickExperience {
  proofWins: number;
  proofSteps: number;
  expansions: number;
  unsolvedExpansions: number;
  /** Context-conditioned win counts keyed by domain-agnostic structural features (arity + depth-2 op shapes). */
  contextWins?: Record<string, number>;
}

export type BrickExperienceMap = Record<string, BrickExperience>;

export interface AtomicBrick {
  id: string;
  kind: 'subterm-rewrite' | 'relational-move' | 'pair-combine';
  active: boolean;
  /** Whether discovered as a 1-step atomic brick or compressed from a verified multi-step proof trace. */
  origin?: 'atomic' | 'macro-compressed';
  /** Parent brick IDs when `origin === 'macro-compressed'`. */
  parents?: string[];
  /** True iff the converse direction (`rhs -> lhs` or `conclusion ⊢ premise`) was formally verified. */
  reversible?: boolean;
  /** For `subterm-rewrite`: `lhs -> rhs` (valid universally). */
  lhs?: Term;
  rhs?: Term;
  /** For `relational-move` / `pair-combine`: `premises ⊢ conclusion`. */
  premises?: Term[];
  conclusion?: Term;
  birthProblem: string;
  /** Recorded when governed admission is enabled: scope under which soundness was verified. */
  verificationScope?: VerificationScope;
  /** Recorded when governed admission is enabled: active vs retained-dormant vs deactivated. */
  lifecycleState?: ArtifactLifecycleState;
}

export function assertDecided(v: VerificationOutcome): VerificationOutcome {
  if (
    v.label === 'UNKNOWN-verifier' ||
    (!v.ok && v.label !== 'REJECTED-invalid') ||
    (v.ok && v.label !== 'SOLVED-valid')
  ) {
    throw new BrickUndecidedError(v);
  }
  return v;
}

/** Extract all binary operators (excluding the top-level relation op) present in `terms`. */
export function collectBinaryOps(terms: readonly Term[], relOps: ReadonlySet<string>): string[] {
  const ops = new Set<string>();
  const walk = (t: Term): void => {
    if (t.kind !== 'app') return;
    if (t.args.length === 2 && !relOps.has(t.op)) ops.add(t.op);
    for (const a of t.args) walk(a);
  };
  for (const t of terms) walk(t);
  return [...ops].sort();
}

/** Collect all distinct depth-2 binary operator shapes `(shapeKind, op1, op2)` present in `terms`. */
export function collectDepth2Shapes(
  terms: readonly Term[],
  relOps: ReadonlySet<string>,
): Array<{ shape: 'right' | 'left'; op1: string; op2: string }> {
  const seen = new Set<string>();
  const out: Array<{ shape: 'right' | 'left'; op1: string; op2: string }> = [];
  const walk = (t: Term): void => {
    if (t.kind !== 'app') return;
    if (t.args.length === 2 && !relOps.has(t.op)) {
      const [l, r] = t.args;
      if (r.kind === 'app' && r.args.length === 2 && !relOps.has(r.op)) {
        const k = `R:${t.op}:${r.op}`;
        if (!seen.has(k)) {
          seen.add(k);
          out.push({ shape: 'right', op1: t.op, op2: r.op });
        }
      }
      if (l.kind === 'app' && l.args.length === 2 && !relOps.has(l.op)) {
        const k = `L:${t.op}:${l.op}`;
        if (!seen.has(k)) {
          seen.add(k);
          out.push({ shape: 'left', op1: t.op, op2: l.op });
        }
      }
    }
    for (const a of t.args) walk(a);
  };
  for (const t of terms) walk(t);
  return out;
}

/**
 * Extract domain-agnostic structural context features from a problem's AST
 * (premise count + distinct depth-2 binary operator shapes).
 */
export function extractProblemContextFeatures(
  problem: DomainProblem,
  relOps: ReadonlySet<string>,
): string[] {
  const feats = new Set<string>();
  feats.add(`arity:${problem.premises.length}`);
  const allTerms = [...problem.premises, problem.goal];
  for (const s of collectDepth2Shapes(allTerms, relOps)) {
    feats.add(`d2:${s.shape}:${s.op1}:${s.op2}`);
  }
  return [...feats].sort();
}
