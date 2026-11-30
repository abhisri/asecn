// spine/reasoningSpineFacade.ts — S1: the thin routing layer (spike/wall-ledger,
// 2026-07-06, Fable 5).
//
// One dispatch surface, three domains, ONE contract (reasoningSpine.ts). Each
// binding below is a few lines that ADAPT NOTHING BUT SHAPE: it forwards the
// pose and the domain's own context to the domain's EXISTING public entry
// point and classifies the native outcome. No domain internals are touched,
// no outcome is copied or rewritten, no behaviour changes.
//
// ROUTING DISCIPLINE (load-bearing):
//   - The façade calls the ALREADY-EXPORTED entry points — for math0 and
//     gametheory those are the C6-E2 wall-ledger-wrapped exports — so the
//     passive wall ledger observes EXACTLY ONCE per resolve, same as a direct
//     call. The façade adds no second wrap and bypasses no existing one.
//   - `SpineResolution.outcome` is the exact reference the domain returned
//     (toResolution never clones): certificate identity and WeakSet brands
//     are preserved across the spine.
//   - Ctx stays domain-owned and opaque (contract DIVERGENCE 2): classical's
//     ctx IS the stateful DiscoveryLoop instance; math0's is its
//     LiveMathContext; gametheory's is the rung's earned license records.
//   - Exceptions from domain code propagate unchanged — the façade catches
//     nothing.
//
// Conformance is stated with `satisfies` — the three bindings compile ONLY if
// classical, math0, and gametheory actually fit the one interface. That plus
// the runtime controls in tests/spine_facade_conformance.test.ts is the
// spike's whole demonstration.

import { ReasoningSpine, SpineResolution, SpineVerdict, classifySemanticStatus } from './reasoningSpine';
import { isWallTag, wallTagOf, observeWallsAsync } from '../core/audit/wallLedger';

// classical — the stateful-instance domain
import { DiscoveryLoop, DiscoveryProblem, DiscoveryRoundResult } from '../core/discoveryLoop';

// math0 — the explicit-context domain
import { LivePose } from '../domains/math0/livePoses';
import { solveLivePose, LiveMathContext, LiveOutcome } from '../domains/math0/liveLoop';

// gametheory — the earned-records-as-context domain (8 rung handlers)
import { handleG0Pose } from '../domains/gametheory/g0Poses';
import { GameTheoryOutcome } from '../domains/gametheory/outcomes';
import { handleG1Pose, G1Outcome, DominancePatternRecord } from '../domains/gametheory/g1DominanceDiscovery';
import { handleG2Pose, G2Outcome, BestResponsePatternRecord } from '../domains/gametheory/g2BestResponseDiscovery';
import { handleG3APose, G3AOutcome, ChainPolicyRecord } from '../domains/gametheory/g3aIesds';
import { handleG3BPose, G3BOutcome, ProfileClassifierRecord } from '../domains/gametheory/g3bPureProfiles';
import { handleG3CPose, G3COutcome, ParetoRuleRecord, TensionRuleRecord } from '../domains/gametheory/g3cParetoTension';
import { handleG4Pose, G4Outcome, WallClassifierRecord } from '../domains/gametheory/g4NoPureWall';
import { handleG5Pose, G5Outcome, MixedRuleRecord } from '../domains/gametheory/g5MixedSupport';

// ── the three bindings ────────────────────────────────────────────────────────

/** classical: pose = DiscoveryProblem; ctx = the stateful DiscoveryLoop
 *  INSTANCE (contract DIVERGENCE 2 — instance-as-context). A1 (2026-07-07):
 *  classical has now EARNED a typed-boundary vocabulary — runRound emits
 *  `wallTag` at its two real failure conditions (unsupported fragment /
 *  search bound), so classify returns 'wall' exactly when a tag is present
 *  (still the boolean dialect otherwise), and the resolve path is
 *  C6-E2-wrapped so classical walls reach the passive ledger like
 *  math0/gametheory. Governance/rest blocks stay honestly 'undecided'. */
export const classicalSpine = {
  domainId: 'classical' as const,
  resolve: observeWallsAsync('classical', 'discovery-round',
    (pose: DiscoveryProblem, ctx: DiscoveryLoop) => ctx.runRound(pose)),
  classify: (r: DiscoveryRoundResult): SpineVerdict =>
    (r.wallTag !== undefined ? classifySemanticStatus(r.wallTag) : (r.solved ? 'solved' : 'undecided')),
} satisfies ReasoningSpine<DiscoveryProblem, DiscoveryLoop, DiscoveryRoundResult>;

/** math0: pose = LivePose; ctx = LiveMathContext (registries, licenses, judges,
 *  the live driver). resolve IS the existing wall-ledger-wrapped export. */
export const math0Spine = {
  domainId: 'math0' as const,
  resolve: (pose: LivePose, ctx: LiveMathContext) => solveLivePose(pose, ctx),
  classify: (o: LiveOutcome) => classifySemanticStatus(o.status),
} satisfies ReasoningSpine<LivePose, LiveMathContext, LiveOutcome>;

/** gametheory ctx: the rung selector PLUS that rung's earned license records —
 *  exactly the trailing parameters each handler already takes, named
 *  identically. G0 has no earned records (the substrate rung). */
export type GameTheoryRungCtx =
  | { rung: 'G0' }
  | { rung: 'G1'; pattern: DominancePatternRecord }
  | { rung: 'G2'; pattern: BestResponsePatternRecord }
  | { rung: 'G3A'; g1Pattern: DominancePatternRecord; chainPolicy: ChainPolicyRecord }
  | { rung: 'G3B'; g2Pattern: BestResponsePatternRecord; classifier: ProfileClassifierRecord }
  | { rung: 'G3C'; g2Pattern: BestResponsePatternRecord; g3bClassifier: ProfileClassifierRecord; paretoRule: ParetoRuleRecord; tensionRule: TensionRuleRecord }
  | { rung: 'G4'; g2Pattern: BestResponsePatternRecord; g3bClassifier: ProfileClassifierRecord; wallClassifier: WallClassifierRecord }
  | { rung: 'G5'; g2Pattern: BestResponsePatternRecord; g3bClassifier: ProfileClassifierRecord; g4WallClassifier: WallClassifierRecord; mixedRule: MixedRuleRecord };

/** The union of the eight rungs' native outcome types — all status-dialect. */
export type GameTheoryAnyOutcome =
  | GameTheoryOutcome | G1Outcome | G2Outcome | G3AOutcome
  | G3BOutcome | G3COutcome | G4Outcome | G5Outcome;

/** gametheory: pose stays `unknown` BY DESIGN — the handlers' own anti-
 *  smuggling gates (scanForbiddenFields) are the authority on pose shape; the
 *  spine forwards untouched and never pre-validates. resolve is sync (the
 *  contract admits it: Outcome | Promise<Outcome>). */
export const gameTheorySpine = {
  domainId: 'gametheory' as const,
  resolve: (pose: unknown, ctx: GameTheoryRungCtx): GameTheoryAnyOutcome => {
    switch (ctx.rung) {
      case 'G0': return handleG0Pose(pose);
      case 'G1': return handleG1Pose(pose, ctx.pattern);
      case 'G2': return handleG2Pose(pose, ctx.pattern);
      case 'G3A': return handleG3APose(pose, ctx.g1Pattern, ctx.chainPolicy);
      case 'G3B': return handleG3BPose(pose, ctx.g2Pattern, ctx.classifier);
      case 'G3C': return handleG3CPose(pose, ctx.g2Pattern, ctx.g3bClassifier, ctx.paretoRule, ctx.tensionRule);
      case 'G4': return handleG4Pose(pose, ctx.g2Pattern, ctx.g3bClassifier, ctx.wallClassifier);
      case 'G5': return handleG5Pose(pose, ctx.g2Pattern, ctx.g3bClassifier, ctx.g4WallClassifier, ctx.mixedRule);
      default: {
        const exhaustive: never = ctx;
        throw new Error(`unreachable rung ${JSON.stringify(exhaustive)}`);
      }
    }
  },
  classify: (o: GameTheoryAnyOutcome) => classifySemanticStatus(o.status),
} satisfies ReasoningSpine<unknown, GameTheoryRungCtx, GameTheoryAnyOutcome>;

// ── the routing surface ───────────────────────────────────────────────────────

/** One request shape for the whole engine: which domain, its pose, its ctx. */
export type SpineRequest =
  | { domain: 'classical'; pose: DiscoveryProblem; ctx: DiscoveryLoop }
  | { domain: 'math0'; pose: LivePose; ctx: LiveMathContext }
  | { domain: 'gametheory'; pose: unknown; ctx: GameTheoryRungCtx };

/** Classification alongside the outcome — `outcome` is THE SAME REFERENCE the
 *  domain returned (no clone; the neutrality controls assert identity). */
export function toResolution<O>(
  spine: Pick<ReasoningSpine<never, never, O>, 'domainId' | 'classify'>,
  outcome: O,
): SpineResolution<O> {
  const verdict: SpineVerdict = spine.classify(outcome);
  // A5 (2026-07-07): the SAME extractor the ledger uses (status OR verdict OR
  // wallTag) — spine and ledger can no longer diverge on tag extraction.
  const tag = wallTagOf(outcome);
  return {
    domainId: spine.domainId,
    verdict,
    wallTag: verdict === 'wall' && tag !== null && isWallTag(tag) ? tag : null,
    outcome,
  };
}

export function resolveOnSpine(req: Extract<SpineRequest, { domain: 'classical' }>): Promise<SpineResolution<DiscoveryRoundResult>>;
export function resolveOnSpine(req: Extract<SpineRequest, { domain: 'math0' }>): Promise<SpineResolution<LiveOutcome>>;
export function resolveOnSpine(req: Extract<SpineRequest, { domain: 'gametheory' }>): Promise<SpineResolution<GameTheoryAnyOutcome>>;
export function resolveOnSpine(req: SpineRequest): Promise<SpineResolution<DiscoveryRoundResult | LiveOutcome | GameTheoryAnyOutcome>>;
export async function resolveOnSpine(
  req: SpineRequest,
): Promise<SpineResolution<DiscoveryRoundResult | LiveOutcome | GameTheoryAnyOutcome>> {
  switch (req.domain) {
    case 'classical': return toResolution(classicalSpine, await classicalSpine.resolve(req.pose, req.ctx));
    case 'math0': return toResolution(math0Spine, await math0Spine.resolve(req.pose, req.ctx));
    case 'gametheory': return toResolution(gameTheorySpine, gameTheorySpine.resolve(req.pose, req.ctx));
  }
}
