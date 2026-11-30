// spine/reasoningSpine.ts — THE ONE CONTRACT (S0 freeze; spike/wall-ledger, 2026-07-06, Fable 5).
//
// CLAIM, made type-level here and runtime-level in reasoningSpineFacade.ts:
// ECN's three reasoning domains already satisfy ONE abstracted "verify-a-record
// discovery" contract de facto:
//
//   classical  — DiscoveryLoop.runRound(problem)             (src/core/discoveryLoop.ts)
//   math0      — solveLivePose(pose, ctx)                    (src/domains/math0/liveLoop.ts)
//   gametheory — handleG0Pose … handleG5Pose(pose, …records) (src/domains/gametheory/g*.ts)
//
// THE CONTRACT. A domain satisfies the ReasoningSpine iff it exposes ONE
// resolve step
//
//     resolve(pose, ctx) → Outcome | Promise<Outcome>
//
// such that every native Outcome is TOTALLY classifiable into exactly one of
// three verdict classes:
//
//   'solved'    — SOLVED WITH EVIDENCE. The outcome carries the record that
//                 earned it (math0's LiveSolveRecord; gametheory's certificates
//                 and enumerated/verified sets; classical's promoted technique
//                 id + candidate/verification counts). Never a bare `true`.
//   'wall'      — TYPED BOUNDARY VERDICT. BLOCKED-* / REFUSED-* / REJECTED-* —
//                 the engine refusing to overreach, with a typed reason.
//                 Recognized by the SAME predicate the passive wall ledger
//                 (src/core/audit/wallLedger.ts, isWallTag) already applies to
//                 math0 + gametheory outcomes at runtime — the pre-existing
//                 runtime evidence that this shape was shared BEFORE this file
//                 named it.
//   'undecided' — honest non-decision. UNKNOWN-verifier (math0 / gametheory);
//                 a classical round that ends without a solve. Not a boundary
//                 claim — the pose remains open.
//
// WHAT THE CONTRACT DELIBERATELY DOES NOT REQUIRE — the two real divergences,
// stated rather than papered over (they are the design content of this seam):
//
// DIVERGENCE 1 — outcome dialect. math0/gametheory outcomes are unions
//   discriminated by a `status` string whose vocabulary IS the verdict
//   (SOLVED-* / BLOCKED-* / REJECTED-* / UNKNOWN-verifier). classical's
//   DiscoveryRoundResult predates the typed-boundary doctrine: it carries
//   `solved: boolean` and has NO wall vocabulary.
//   RESOLUTION (explicit call: contract-level admission, NOT façade
//   fabrication): the contract requires a TOTAL `classify` into the three
//   verdict classes — it does NOT require a `status` field. The status
//   dialect classifies through `classifySemanticStatus` below; classical
//   classifies through its own dialect. A1 UPDATE (2026-07-07): classical has
//   now EARNED a typed-boundary vocabulary — `DiscoveryRoundResult.wallTag`
//   carries 'BLOCKED-unsupported-fragment' (UNKNOWN-transformation gap) and
//   'BLOCKED-search-bound' (candidate paths exhausted), emitted post-hoc from
//   result fields, never from a solve-path branch. classify returns 'wall'
//   exactly when the tag is present; solves stay 'solved'; governance/rest
//   blocks stay honestly 'undecided'. No induction wall is invented — the
//   original doctrine stands: tags are emitted only where a real boundary
//   condition exists in the round's own evidence.
//
// DIVERGENCE 2 — context shape. math0 takes context as one explicit
//   LiveMathContext parameter; gametheory takes its earned license records
//   (patterns / classifiers / rules) as trailing parameters; classical's
//   context is the STATEFUL DiscoveryLoop instance itself (technique library,
//   engine, ledgers). RESOLUTION: Ctx is an OPAQUE type parameter. The spine
//   never constructs, mutates, or inspects a Ctx — a stateful-instance domain
//   satisfies the contract by passing its instance AS the ctx
//   ((problem, loop) => loop.runRound(problem)); a function-shaped domain
//   passes its record bundle. At the design level all three Ctx types are the
//   same thing — THE DOMAIN'S ACCUMULATED LEARNING + MACHINERY — with
//   ownership retained by the domain.
//
// RELATION TO DomainPack (src/core/domainPack.ts): DomainPack parameterizes
// the classical loop's INTERNAL substrate (gapAnalyzer / mutator / verifier /
// canonicalizer) — genericity WITHIN one engine. The ReasoningSpine is the
// seam ONE LEVEL UP: across engines. classical's spine binding routes through
// DiscoveryLoop, which is itself DomainPack-parameterizable — the two seams
// COMPOSE (spine across engines; pack within the classical engine); neither
// duplicates the other.
//
// SCOPE (explicit non-goals, unchanged from the spike brief): the three
// learning substrates (TechniqueLibrary / license-law registries / pattern
// records) are NOT unified; domain internals are NOT refactored; no runtime
// process is renamed. S0 is types + doc + one pure classifier. ZERO behaviour
// change — nothing in src/core or src/domains imports this file.

import { isWallTag } from '../core/audit/wallLedger';

/** The three verdict classes every spine outcome lands in — exactly one. */
export type SpineVerdict = 'solved' | 'wall' | 'undecided';

/**
 * THE ONE INTERFACE. A reasoning domain, seen from above: one resolve step
 * (sync or async — gametheory is sync, math0/classical are async; the spine
 * admits both) plus a TOTAL classification of the domain's NATIVE outcome
 * into the three verdict classes. Outcome stays the domain's own type — the
 * spine never rewrites, wraps, or copies it.
 */
export interface ReasoningSpine<Pose, Ctx, Outcome> {
  readonly domainId: string;
  resolve(pose: Pose, ctx: Ctx): Outcome | Promise<Outcome>;
  classify(outcome: Outcome): SpineVerdict;
}

/**
 * The shared classifier for the status-dialect domains (math0, gametheory):
 * SOLVED-* → 'solved'; wall-tagged (BLOCKED-* / REFUSED-* / REJECTED-*, the
 * wallLedger predicate — hyphen or underscore spellings) → 'wall'; everything
 * else (UNKNOWN-verifier, and training-side statuses like NO-UNIQUE-SURVIVOR
 * that never surface from a pose handler) → 'undecided'. Pure; total on
 * strings.
 */
export function classifySemanticStatus(status: string): SpineVerdict {
  if (status.startsWith('SOLVED')) return 'solved';
  if (isWallTag(status)) return 'wall';
  return 'undecided';
}

/**
 * What the façade hands back: the classification ALONGSIDE the outcome — never
 * instead of it. The `outcome` field is the EXACT reference the domain
 * returned, never copied and never rewritten (the wall-ledger identity
 * discipline: certificate identity and WeakSet brands survive the spine
 * untouched).
 */
export interface SpineResolution<Outcome> {
  readonly domainId: string;
  readonly verdict: SpineVerdict;
  /** The typed wall tag iff verdict === 'wall'; null otherwise. */
  readonly wallTag: string | null;
  /** The domain's native outcome — same reference, zero transformation. */
  readonly outcome: Outcome;
}
