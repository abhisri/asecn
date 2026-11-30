// domains/math0/math0SemanticFamilyAuthority.ts — the FROZEN MATH0 SEMANTIC
// FAMILY AUTHORITY (Opus-5 gold experiment, R0.5 Phase 1, 2026-07-25).
//
// WHY THIS EXISTS. In R0 a proposal CARRIED its own executable denotation, and
// `registerExtension()` was public, so any caller could hand the runtime an
// arbitrary function and have it execute. That means R0 cannot support any
// claim about where the semantics CAME FROM: the answer was supplied.
//
// This module makes denotations unforgeable by construction. It is the ONLY
// place in math0 where a representational denotation may be obtained. A
// proposal is now inert DATA that NAMES a family; the executable meaning is
// resolved here, at admission time, against a frozen registry.
//
// WHAT THIS IS AND IS NOT. This is a LATENT VOCABULARY: the semantic families
// below already exist in math0's own AST. Selecting one of them is not
// inventing mathematics — it is discovering, under pressure, which already-
// expressible constructor the candidate language was missing. Saying otherwise
// would be the same overclaim R0 made. A later rung (R1) must originate a
// schema that is NOT an executable member of this registry.
//
// FREEZE DISCIPLINE. `registryDigest()` hashes the registry's observable
// content. Proposals and receipts bind to that digest, so an extension
// admitted against one authority version cannot be activated against another.
// R0.5 Phase 2 requires this digest to be frozen and recorded BEFORE the wall
// family is selected, so the vocabulary cannot be tuned to the target.

import * as crypto from 'crypto';
import { MathExpr, Add, Sub, Mul, Pow } from './ast';

/** What kind of binary constructor a registry member is. Projections are
 *  genuinely admissible binary constructors — they are simply degenerate, and
 *  a proposer that cannot tell must be able to propose them and be refused. */
export type Math0FamilyRole = 'algebraic-family' | 'degenerate-projection';

/** THE DECLARED EFFECT SCHEMA — the authority on what a family constructs.
 *
 *  Behavioural probing (apply the denotation to two probe terms, read the
 *  result's kind) is a CORROBORATION mechanism, not the schema authority. It
 *  happens to work for unconditional binary constructors like these, and it
 *  would quietly give the wrong answer for a guarded, partial, context-
 *  dependent or polymorphic extension. So the contract is DECLARED here and
 *  probing is used to check the declaration, fail-closed on disagreement. */
export interface Math0EffectSchemaV1 {
  /** MathExpr kinds this constructor accepts as children; 'any' = unrestricted */
  readonly inputKinds: 'any' | readonly string[];
  /** the MathExpr kind this constructor YIELDS — what inversion matches against */
  readonly outputKind: string;
  /** true when applicability is conditional; inversion refuses guarded schemas
   *  until a decomposition contract for them exists */
  readonly guarded: boolean;
  /** how a target node of `outputKind` decomposes into child obligations */
  readonly decomposition: 'binary-children';
}

export interface Math0SemanticFamilyV1 {
  readonly familyId: string;
  readonly role: Math0FamilyRole;
  readonly arity: 2;
  /** structural description; carries no executable meaning */
  readonly shape: string;
  readonly effectSchema: Math0EffectSchemaV1;
}

/** The denotations. PRIVATE — never exported, never reachable from a proposal. */
const DENOTATIONS: ReadonlyMap<string, (l: MathExpr, r: MathExpr) => MathExpr> = new Map([
  ['math0.binary.add', (l: MathExpr, r: MathExpr): MathExpr => Add(l, r)],
  ['math0.binary.sub', (l: MathExpr, r: MathExpr): MathExpr => Sub(l, r)],
  ['math0.binary.mul', (l: MathExpr, r: MathExpr): MathExpr => Mul(l, r)],
  ['math0.binary.pow', (l: MathExpr, r: MathExpr): MathExpr => Pow(l, r)],
  ['math0.binary.project-left', (l: MathExpr): MathExpr => l],
  ['math0.binary.project-right', (_l: MathExpr, r: MathExpr): MathExpr => r],
]);

/** The frozen, observable registry. Deep-frozen so no caller can extend it. */
export const MATH0_SEMANTIC_FAMILY_REGISTRY: readonly Math0SemanticFamilyV1[] = Object.freeze([
  Object.freeze({ familyId: 'math0.binary.add', role: 'algebraic-family' as const, arity: 2 as const, shape: 'sum of two terms',
    effectSchema: Object.freeze({ inputKinds: 'any' as const, outputKind: 'add', guarded: false, decomposition: 'binary-children' as const }) }),
  Object.freeze({ familyId: 'math0.binary.sub', role: 'algebraic-family' as const, arity: 2 as const, shape: 'difference of two terms',
    effectSchema: Object.freeze({ inputKinds: 'any' as const, outputKind: 'sub', guarded: false, decomposition: 'binary-children' as const }) }),
  Object.freeze({ familyId: 'math0.binary.mul', role: 'algebraic-family' as const, arity: 2 as const, shape: 'product of two terms',
    effectSchema: Object.freeze({ inputKinds: 'any' as const, outputKind: 'mul', guarded: false, decomposition: 'binary-children' as const }) }),
  Object.freeze({ familyId: 'math0.binary.pow', role: 'algebraic-family' as const, arity: 2 as const, shape: 'power of two terms',
    effectSchema: Object.freeze({ inputKinds: 'any' as const, outputKind: 'pow', guarded: false, decomposition: 'binary-children' as const }) }),
  Object.freeze({ familyId: 'math0.binary.project-left', role: 'degenerate-projection' as const, arity: 2 as const, shape: 'first argument, discarding the second',
    effectSchema: Object.freeze({ inputKinds: 'any' as const, outputKind: 'PROJECTION-NO-CONSTRUCTOR', guarded: false, decomposition: 'binary-children' as const }) }),
  Object.freeze({ familyId: 'math0.binary.project-right', role: 'degenerate-projection' as const, arity: 2 as const, shape: 'second argument, discarding the first',
    effectSchema: Object.freeze({ inputKinds: 'any' as const, outputKind: 'PROJECTION-NO-CONSTRUCTOR', guarded: false, decomposition: 'binary-children' as const }) }),
]);

export class Math0AuthorityError extends Error {
  constructor(
    public readonly code: 'FAMILY-NOT-IN-AUTHORITY' | 'AUTHORITY-INCOMPLETE',
    detail: string,
  ) {
    super(`${code}: ${detail}`);
    this.name = 'Math0AuthorityError';
  }
}

/** Content digest of the frozen registry. Binds proposals and receipts to a
 *  specific authority version so a vocabulary swap cannot go unnoticed. */
export function registryDigest(): string {
  const body = MATH0_SEMANTIC_FAMILY_REGISTRY
    .map((f) => `${f.familyId}|${f.role}|${f.arity}|${f.shape}|` +
      `${Array.isArray(f.effectSchema.inputKinds) ? f.effectSchema.inputKinds.join(',') : f.effectSchema.inputKinds}|` +
      `${f.effectSchema.outputKind}|${f.effectSchema.guarded}|${f.effectSchema.decomposition}`)
    .sort()
    .join('\n');
  return crypto.createHash('sha256').update(body).digest('hex').slice(0, 32);
}

export function admissibleFamilyIds(): readonly string[] {
  return Object.freeze(MATH0_SEMANTIC_FAMILY_REGISTRY.map((f) => f.familyId));
}

export function familyRole(familyId: string): Math0FamilyRole | undefined {
  return MATH0_SEMANTIC_FAMILY_REGISTRY.find((f) => f.familyId === familyId)?.role;
}

/** THE DECLARED contract for a family. This — not a probe — is the authority
 *  on what a constructor builds. A projection declares a sentinel outputKind
 *  that matches no MathExpr node, so it can never be selected by inversion. */
export function effectSchemaOf(familyId: string): Math0EffectSchemaV1 | undefined {
  return MATH0_SEMANTIC_FAMILY_REGISTRY.find((f) => f.familyId === familyId)?.effectSchema;
}

/** THE ONLY DENOTATION SOURCE. Refuses typed for anything not in the frozen
 *  registry — a name the authority does not know can never become executable. */
export function resolveDenotation(familyId: string): (l: MathExpr, r: MathExpr) => MathExpr {
  const d = DENOTATIONS.get(familyId);
  if (d === undefined) {
    throw new Math0AuthorityError('FAMILY-NOT-IN-AUTHORITY',
      `'${familyId}' is not a member of the frozen math0 semantic-family authority`);
  }
  if (!MATH0_SEMANTIC_FAMILY_REGISTRY.some((f) => f.familyId === familyId)) {
    throw new Math0AuthorityError('AUTHORITY-INCOMPLETE',
      `'${familyId}' has a denotation but no observable registry entry — the authority is inconsistent`);
  }
  return d;
}
