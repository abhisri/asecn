/**
 * Bounded Complementary-Focus Active-Observation Loop over Shared `UniversalECN`.
 *
 * Uses the unchanged `UniversalECN` core (`src/core/universalEngine.ts`) in two
 * domain-sliced roles:
 *   1. `focusPolicyEngine` (`ComplementaryFocusPolicyPack`): learns, retains,
 *      reloads, and ablates focus-selection preferences (`focus_near` / `focus_far`)
 *      from 0 rules, with a simple sharpness-based reference selector beside it.
 *   2. `evidenceEngine` (`ComplementaryEvidencePack`): retains sharp earlier
 *      observations with frame provenance (defocus blur in a later frame does
 *      NOT erase earlier crisp observations) and combines evidence across two
 *      frames ONLY when both scene continuity and correspondence are confirmed.
 *
 * Enforces both AO1 (opaque PNG validation before pixel reads) and AO2
 * (immediate stop on VERIFIER-UNKNOWN, BUDGET-BLOCKED, and
 * INCONSISTENT-OBSERVATIONS with zero extra fetches or policy learning).
 */

import { App, K, Term, V } from '../core/term';
import { BudgetStop, VerificationOutcome } from '../core/domainPack';
import { UniversalECN } from '../core/universalEngine';
import {
  DEFAULT_SHARP_THRESHOLD,
  FocusActionName,
  FrameObservationExtraction,
  PreCapturedFocusFrame,
  SUPPLIED_FOCUS_ACTIONS,
  SuppliedRegionSpec,
  extractFrameRegionObservations,
} from './complementaryFocusAdapter';
import {
  parseFocusEvidenceTerm,
  parseFocusPolicyTerm,
} from './complementaryFocusPack';

export type ComplementaryFocusQuery =
  | {
      readonly kind: 'region-detail';
      readonly targetRegionId: string;
      readonly questionText: string;
    }
  | {
      readonly kind: 'joint-detail';
      readonly regionIds: readonly [string, string];
      readonly questionText: string;
    };

export interface CrossFrameLinkDisclosure {
  readonly sceneContinuity: 'confirmed' | 'uncertain' | 'scene-changed';
  readonly correspondence: 'confirmed' | 'uncertain' | 'mismatch';
  readonly disclosureNote: string;
}

export type ComplementaryFocusCategory =
  | 'RESOLVED-INITIAL-FRAME'
  | 'RESOLVED-ECN-ACTIVE-FOCUS'
  | 'RESOLVED-COMBINED-TWO-FRAMES'
  | 'UNCERTAIN-BLURRED'
  | 'UNCERTAIN-PARTIAL-EVIDENCE'
  | 'UNCERTAIN-CORRESPONDENCE-UNRESOLVED'
  | 'OPEN-UNOBSERVABLE-OCCLUDED'
  | 'VERIFIER-UNKNOWN'
  | 'BUDGET-BLOCKED'
  | 'INCONSISTENT-OBSERVATIONS';

export interface FocusFetchStep {
  readonly stepIndex: number;
  readonly focusAction: FocusActionName;
  readonly targetRegionId: string;
  readonly fetchedFrameId: string;
  readonly selectedBy: 'learned-ecn-rule' | 'fixed-fallback-order';
  readonly learnedRuleIds: readonly string[];
  readonly targetSharpnessAfter: number;
  readonly targetStatusAfter: 'sharp' | 'blurred';
  readonly newlyUnlockedFacts: readonly string[];
  readonly preservedEarlierFrameFacts: readonly string[];
}

export interface ProvenanceBackedFact {
  readonly regionId: string;
  readonly detailToken: string;
  readonly humanDetail: string;
  readonly sourceFrameId: string;
  readonly laplacianEnergy: number;
  readonly sourceDisclosure: 'supplied-scaffolding-gated-by-pixel-sharpness';
}

export interface ComplementaryFocusEpisodeResult {
  readonly caseId: string;
  readonly questionText: string;
  readonly initialFrameId: string;
  readonly initialCategory: ComplementaryFocusCategory;
  readonly initialExtraction: FrameObservationExtraction;
  readonly fetchSteps: readonly FocusFetchStep[];
  readonly additionalFramesFetched: number;
  readonly learnedRuleSelectedFirst: boolean;
  readonly learnedRuleIdsUsed: readonly string[];
  readonly finalCategory: ComplementaryFocusCategory;
  readonly finalEvidenceEcnStatus: string;
  readonly finalEvidenceRuleIds: readonly string[];
  readonly retainedFactsWithProvenance: readonly ProvenanceBackedFact[];
  readonly continuityAndCorrespondence: CrossFrameLinkDisclosure;
  readonly summary: string;
  readonly policyLearning?: {
    readonly attempted: boolean;
    readonly finalStatus?: string;
    readonly admittedRuleId?: string;
    readonly packCalls: number;
    readonly indexBuildOps: number;
  };
}

export function isFocusTerminalCategory(cat: ComplementaryFocusCategory): boolean {
  return (
    cat === 'VERIFIER-UNKNOWN' ||
    cat === 'BUDGET-BLOCKED' ||
    cat === 'INCONSISTENT-OBSERVATIONS'
  );
}

function isFocusResolvedCategory(cat: ComplementaryFocusCategory): boolean {
  return (
    cat === 'RESOLVED-INITIAL-FRAME' ||
    cat === 'RESOLVED-ECN-ACTIVE-FOCUS' ||
    cat === 'RESOLVED-COMBINED-TWO-FRAMES'
  );
}

function requiredRegionIds(query: ComplementaryFocusQuery): readonly string[] {
  return query.kind === 'region-detail' ? [query.targetRegionId] : query.regionIds;
}

function buildEvidencePremises(
  extractions: readonly FrameObservationExtraction[],
  link: CrossFrameLinkDisclosure,
): Term[] {
  const premises: Term[] = [];
  for (const ex of extractions) {
    for (const sf of ex.sharpFacts) {
      premises.push(parseFocusEvidenceTerm(`observed_sharp(${sf.frameId}, ${sf.regionId}, ${sf.detailToken})`));
    }
    for (const br of ex.blurredRegionIds) {
      premises.push(parseFocusEvidenceTerm(`region_blurred_in(${ex.frameId}, ${br})`));
    }
  }
  if (extractions.length >= 2) {
    for (let i = 0; i < extractions.length; i++) {
      for (let j = i + 1; j < extractions.length; j++) {
        const f1 = extractions[i].frameId;
        const f2 = extractions[j].frameId;
        if (link.sceneContinuity === 'confirmed') {
          premises.push(parseFocusEvidenceTerm(`scene_continuity_confirmed(${f1}, ${f2})`));
        }
        if (link.correspondence === 'confirmed') {
          premises.push(parseFocusEvidenceTerm(`correspondence_confirmed(${f1}, ${f2})`));
        }
      }
    }
  }
  return premises;
}

function collectRetainedFacts(extractions: readonly FrameObservationExtraction[]): ProvenanceBackedFact[] {
  const byRegion = new Map<string, ProvenanceBackedFact>();
  for (const ex of extractions) {
    for (const sf of ex.sharpFacts) {
      const prev = byRegion.get(sf.regionId);
      // Preserve sharper observation with its frame provenance; a later blurred frame never erases it
      if (!prev || sf.laplacianEnergy > prev.laplacianEnergy) {
        byRegion.set(sf.regionId, {
          regionId: sf.regionId,
          detailToken: sf.detailToken,
          humanDetail: sf.humanDetail,
          sourceFrameId: sf.frameId,
          laplacianEnergy: sf.laplacianEnergy,
          sourceDisclosure: sf.sourceDisclosure,
        });
      }
    }
  }
  return [...byRegion.values()];
}

async function evaluateEvidenceState(params: {
  readonly caseId: string;
  readonly stage: string;
  readonly initialFrameId: string;
  readonly query: ComplementaryFocusQuery;
  readonly extractions: readonly FrameObservationExtraction[];
  readonly link: CrossFrameLinkDisclosure;
  readonly evidenceEngine: UniversalECN;
  readonly regionsById: ReadonlyMap<string, SuppliedRegionSpec>;
  readonly isInitial: boolean;
}): Promise<{
  category: ComplementaryFocusCategory;
  ecnStatus: string;
  reusedRuleIds: readonly string[];
  missingRegionId: string | null;
  summary: string;
}> {
  const reqIds = requiredRegionIds(params.query);
  // Check for physically occluded target surface first
  for (const rid of reqIds) {
    const spec = params.regionsById.get(rid);
    if (spec?.physicallyOccluded) {
      return {
        category: 'OPEN-UNOBSERVABLE-OCCLUDED',
        ecnStatus: 'UNSOLVED',
        reusedRuleIds: [],
        missingRegionId: rid,
        summary: `Target region ${rid} is physically occluded from this camera viewpoint; changing focus plane cannot reveal it.`,
      };
    }
  }

  const facts = collectRetainedFacts(params.extractions);
  const factByRegion = new Map(facts.map((f) => [f.regionId, f]));

  // Find first required region that still lacks a sharp observation
  const missingRegionId = reqIds.find((rid) => !factByRegion.has(rid)) ?? null;
  if (missingRegionId) {
    const anyKnown = reqIds.some((rid) => factByRegion.has(rid));
    return {
      category: anyKnown ? 'UNCERTAIN-PARTIAL-EVIDENCE' : 'UNCERTAIN-BLURRED',
      ecnStatus: 'UNSOLVED',
      reusedRuleIds: [],
      missingRegionId,
      summary: anyKnown
        ? `Partial evidence obtained, but region ${missingRegionId} is still blurred (below sharpness threshold).`
        : `Region ${missingRegionId} is blurred in the available frame(s); detail cannot be reliably read.`,
    };
  }

  // All required regions have sharp observations -> ask shared UniversalECN evidenceEngine to verify/combine!
  const premises = buildEvidencePremises(params.extractions, params.link);
  let goal: Term;
  if (params.query.kind === 'region-detail') {
    const f = factByRegion.get(params.query.targetRegionId)!;
    // Anchor single-region queries to `initialFrameId` so later-frame sharp facts remain
    // frame-local unless both scene continuity and cross-frame correspondence are confirmed.
    goal = parseFocusEvidenceTerm(
      `known_detail_at(${params.initialFrameId}, ${f.regionId}, ${f.detailToken})`,
    );
  } else {
    const f1 = factByRegion.get(params.query.regionIds[0])!;
    const f2 = factByRegion.get(params.query.regionIds[1])!;
    goal = parseFocusEvidenceTerm(
      `joint_known(${f1.regionId}, ${f1.detailToken}, ${f2.regionId}, ${f2.detailToken})`,
    );
  }

  const rep = await params.evidenceEngine.solveWithBoundedClimb(
    {
      name: `${params.caseId}:${params.stage}`,
      premises,
      goal,
    },
    { maxClimbDepth: 2, maxBranchesPerNode: 12 },
  );

  if (rep.finalStatus === 'VERIFIER-UNKNOWN' || rep.finalStatus === 'BUDGET-BLOCKED') {
    return {
      category: rep.finalStatus,
      ecnStatus: rep.finalStatus,
      reusedRuleIds: [],
      missingRegionId: null,
      summary: `Evidence evaluation halted due to ${rep.finalStatus}.`,
    };
  }

  if (
    rep.finalStatus === 'SOLVED-reused' ||
    rep.finalStatus === 'SOLVED-composed' ||
    rep.finalStatus === 'SOLVED-climbed'
  ) {
    if (params.query.kind === 'joint-detail') {
      const f1 = factByRegion.get(params.query.regionIds[0])!;
      const f2 = factByRegion.get(params.query.regionIds[1])!;
      const distinctFrames = f1.sourceFrameId !== f2.sourceFrameId;
      return {
        category: params.isInitial
          ? 'RESOLVED-INITIAL-FRAME'
          : distinctFrames
            ? 'RESOLVED-COMBINED-TWO-FRAMES'
            : 'RESOLVED-ECN-ACTIVE-FOCUS',
        ecnStatus: rep.finalStatus,
        reusedRuleIds: rep.reusedRuleIds,
        missingRegionId: null,
        summary: distinctFrames
          ? `Combined sharp evidence across two frames under confirmed continuity & correspondence: ${f1.regionId}=${f1.detailToken} [${f1.sourceFrameId}] + ${f2.regionId}=${f2.detailToken} [${f2.sourceFrameId}].`
          : `Resolved ${f1.regionId}=${f1.detailToken} and ${f2.regionId}=${f2.detailToken} from frame ${f1.sourceFrameId}.`,
      };
    }
    const f = factByRegion.get(params.query.targetRegionId)!;
    return {
      category: params.isInitial ? 'RESOLVED-INITIAL-FRAME' : 'RESOLVED-ECN-ACTIVE-FOCUS',
      ecnStatus: rep.finalStatus,
      reusedRuleIds: rep.reusedRuleIds,
      missingRegionId: null,
      summary: `Resolved ${f.regionId}=${f.detailToken} from sharp frame ${f.sourceFrameId} (Laplacian=${f.laplacianEnergy}).`,
    };
  }

  // Fallback inconsistency diagnostic through the engine's protected BudgetedDomainPack verifier
  // (never raw `pack.verify`): enforces shared budget and contains exceptions as UNKNOWN.
  let directCheck: VerificationOutcome;
  try {
    directCheck = await params.evidenceEngine.verifier.verify(premises, goal);
  } catch (err) {
    if (err instanceof BudgetStop) {
      return {
        category: 'BUDGET-BLOCKED',
        ecnStatus: 'BUDGET-BLOCKED',
        reusedRuleIds: [],
        missingRegionId: null,
        summary: 'Evidence fallback diagnostic halted due to verifier call budget.',
      };
    }
    return {
      category: 'VERIFIER-UNKNOWN',
      ecnStatus: 'VERIFIER-UNKNOWN',
      reusedRuleIds: [],
      missingRegionId: null,
      summary: `Evidence fallback diagnostic returned UNKNOWN (${err instanceof Error ? err.message : String(err)}).`,
    };
  }

  if (directCheck.label === 'UNKNOWN-verifier') {
    return {
      category: 'VERIFIER-UNKNOWN',
      ecnStatus: 'VERIFIER-UNKNOWN',
      reusedRuleIds: [],
      missingRegionId: null,
      summary: 'Evidence verifier returned UNKNOWN.',
    };
  }
  if (directCheck.detail?.startsWith('inconsistent-premises:')) {
    return {
      category: 'INCONSISTENT-OBSERVATIONS',
      ecnStatus: 'UNSOLVED',
      reusedRuleIds: [],
      missingRegionId: null,
      summary: `Refused to answer due to inconsistent sharp observations (${directCheck.detail}).`,
    };
  }

  // Sharp observation(s) rely on a later frame, but continuity or correspondence is NOT confirmed
  const linkUnconfirmed =
    params.link.sceneContinuity !== 'confirmed' || params.link.correspondence !== 'confirmed';
  if (linkUnconfirmed) {
    if (params.query.kind === 'joint-detail') {
      return {
        category: 'UNCERTAIN-CORRESPONDENCE-UNRESOLVED',
        ecnStatus: rep.finalStatus,
        reusedRuleIds: [],
        missingRegionId: null,
        summary: `Both regions were observed sharply in separate frames, but ECN refuses to combine them because sceneContinuity=${params.link.sceneContinuity} and correspondence=${params.link.correspondence}.`,
      };
    }
    const f = factByRegion.get(params.query.targetRegionId)!;
    if (f.sourceFrameId !== params.initialFrameId) {
      return {
        category: 'UNCERTAIN-CORRESPONDENCE-UNRESOLVED',
        ecnStatus: rep.finalStatus,
        reusedRuleIds: [],
        missingRegionId: null,
        summary: `Later frame ${f.sourceFrameId} observed ${f.regionId}=${f.detailToken} sharply (retained frame-locally), but ECN refuses to resolve the target queried in ${params.initialFrameId} because sceneContinuity=${params.link.sceneContinuity} and correspondence=${params.link.correspondence}.`,
      };
    }
  }

  return {
    category: 'UNCERTAIN-PARTIAL-EVIDENCE',
    ecnStatus: rep.finalStatus,
    reusedRuleIds: [],
    missingRegionId: null,
    summary: 'Evidence engine could not derive the requested conclusion from the available observations.',
  };
}

export async function runComplementaryFocusEpisode(params: {
  readonly caseId: string;
  readonly query: ComplementaryFocusQuery;
  readonly initialFrame: PreCapturedFocusFrame;
  readonly availableFrames: readonly PreCapturedFocusFrame[];
  readonly regions: readonly SuppliedRegionSpec[];
  readonly link: CrossFrameLinkDisclosure;
  readonly evidenceEngine: UniversalECN;
  readonly focusPolicyEngine: UniversalECN;
  readonly fallbackOrder?: readonly FocusActionName[];
  readonly allowPolicyLearning?: boolean;
  readonly sharpThreshold?: number;
}): Promise<ComplementaryFocusEpisodeResult> {
  const sharpThreshold = params.sharpThreshold ?? DEFAULT_SHARP_THRESHOLD;
  const fallbackOrder = params.fallbackOrder ?? SUPPLIED_FOCUS_ACTIONS;
  const regionsById = new Map(params.regions.map((r) => [r.regionId, r]));

  // Step 1: Validate initial opaque PNG and measure real pixel sharpness
  const initialExtraction = extractFrameRegionObservations(
    params.initialFrame,
    params.regions,
    sharpThreshold,
  );
  const extractions: FrameObservationExtraction[] = [initialExtraction];

  // Step 2: Initial evidence evaluation (no unfetched frames are read here)
  const initialEval = await evaluateEvidenceState({
    caseId: params.caseId,
    stage: 'initial',
    initialFrameId: params.initialFrame.frameId,
    query: params.query,
    extractions,
    link: params.link,
    evidenceEngine: params.evidenceEngine,
    regionsById,
    isInitial: true,
  });

  // Halt immediately on resolved, terminal, or physically occluded initial states (0 additional fetches!)
  if (
    isFocusResolvedCategory(initialEval.category) ||
    isFocusTerminalCategory(initialEval.category) ||
    initialEval.category === 'OPEN-UNOBSERVABLE-OCCLUDED'
  ) {
    return {
      caseId: params.caseId,
      questionText: params.query.questionText,
      initialFrameId: params.initialFrame.frameId,
      initialCategory: initialEval.category,
      initialExtraction,
      fetchSteps: [],
      additionalFramesFetched: 0,
      learnedRuleSelectedFirst: false,
      learnedRuleIdsUsed: [],
      finalCategory: initialEval.category,
      finalEvidenceEcnStatus: initialEval.ecnStatus,
      finalEvidenceRuleIds: initialEval.reusedRuleIds,
      retainedFactsWithProvenance: collectRetainedFacts(extractions),
      continuityAndCorrespondence: params.link,
      summary: initialEval.summary,
    };
  }

  const targetRegionId = initialEval.missingRegionId;
  const targetSpec = targetRegionId ? regionsById.get(targetRegionId) : undefined;
  if (!targetRegionId || !targetSpec) {
    return {
      caseId: params.caseId,
      questionText: params.query.questionText,
      initialFrameId: params.initialFrame.frameId,
      initialCategory: initialEval.category,
      initialExtraction,
      fetchSteps: [],
      additionalFramesFetched: 0,
      learnedRuleSelectedFirst: false,
      learnedRuleIdsUsed: [],
      finalCategory: initialEval.category,
      finalEvidenceEcnStatus: initialEval.ecnStatus,
      finalEvidenceRuleIds: initialEval.reusedRuleIds,
      retainedFactsWithProvenance: collectRetainedFacts(extractions),
      continuityAndCorrespondence: params.link,
      summary: initialEval.summary,
    };
  }

  // Step 3: Consult shared UniversalECN focusPolicyEngine (non-mutating solveCold)
  const policyPremises: Term[] = [
    parseFocusPolicyTerm(`need_detail(${targetRegionId})`),
    parseFocusPolicyTerm(`region_blurred(${targetRegionId})`),
    parseFocusPolicyTerm(`plane_of(${targetRegionId}, ${targetSpec.plane})`),
  ];

  const learnedCandidates: Array<{ action: FocusActionName; ruleIds: string[] }> = [];
  for (const act of SUPPLIED_FOCUS_ACTIONS) {
    const goal = App('choose_focus', [K(act), V(targetRegionId)]);
    const cold = await params.focusPolicyEngine.solveCold({
      name: `${params.caseId}:policy_query_${act}`,
      premises: policyPremises,
      goal,
    });
    if (cold.status === 'VERIFIER-UNKNOWN' || cold.status === 'BUDGET-BLOCKED') {
      return {
        caseId: params.caseId,
        questionText: params.query.questionText,
        initialFrameId: params.initialFrame.frameId,
        initialCategory: initialEval.category,
        initialExtraction,
        fetchSteps: [],
        additionalFramesFetched: 0,
        learnedRuleSelectedFirst: false,
        learnedRuleIdsUsed: [],
        finalCategory: cold.status,
        finalEvidenceEcnStatus: cold.status,
        finalEvidenceRuleIds: [],
        retainedFactsWithProvenance: collectRetainedFacts(extractions),
        continuityAndCorrespondence: params.link,
        summary: `Halted during focus-policy selection due to ${cold.status} (0 additional frames fetched).`,
      };
    }
    if (cold.status === 'SOLVED-reused' || cold.status === 'SOLVED-composed') {
      learnedCandidates.push({ action: act, ruleIds: [...cold.reusedRuleIds] });
    }
  }

  const orderedPlan: Array<{
    action: FocusActionName;
    selectedBy: 'learned-ecn-rule' | 'fixed-fallback-order';
    learnedRuleIds: string[];
  }> = [];
  const seenActions = new Set<FocusActionName>();
  for (const lc of learnedCandidates) {
    if (!seenActions.has(lc.action)) {
      seenActions.add(lc.action);
      orderedPlan.push({
        action: lc.action,
        selectedBy: 'learned-ecn-rule',
        learnedRuleIds: lc.ruleIds,
      });
    }
  }
  for (const act of fallbackOrder) {
    if (!seenActions.has(act)) {
      seenActions.add(act);
      orderedPlan.push({
        action: act,
        selectedBy: 'fixed-fallback-order',
        learnedRuleIds: [],
      });
    }
  }

  // Step 4: Request complementary pre-captured focus frame(s) not already inspected
  const fetchedFrameIds = new Set<string>([params.initialFrame.frameId]);
  const fetchSteps: FocusFetchStep[] = [];
  let currentEval = initialEval;
  let winningAction: FocusActionName | null = null;

  for (const planned of orderedPlan) {
    const candidateFrame = params.availableFrames.find(
      (f) => f.focusAction === planned.action && !fetchedFrameIds.has(f.frameId),
    );
    if (!candidateFrame) continue;

    const earlierFacts = collectRetainedFacts(extractions).map(
      (f) => `${f.regionId}=${f.detailToken} [${f.sourceFrameId}]`,
    );
    const nextExtraction = extractFrameRegionObservations(
      candidateFrame,
      params.regions,
      sharpThreshold,
    );
    fetchedFrameIds.add(candidateFrame.frameId);
    extractions.push(nextExtraction);

    const targetReading = nextExtraction.readings.find((r) => r.regionId === targetRegionId);
    const newlyUnlocked = nextExtraction.sharpFacts.map(
      (sf) => `${sf.regionId}=${sf.detailToken} [${sf.frameId}]`,
    );

    currentEval = await evaluateEvidenceState({
      caseId: params.caseId,
      stage: `after_fetch_${fetchSteps.length + 1}`,
      initialFrameId: params.initialFrame.frameId,
      query: params.query,
      extractions,
      link: params.link,
      evidenceEngine: params.evidenceEngine,
      regionsById,
      isInitial: false,
    });

    fetchSteps.push({
      stepIndex: fetchSteps.length + 1,
      focusAction: planned.action,
      targetRegionId,
      fetchedFrameId: candidateFrame.frameId,
      selectedBy: planned.selectedBy,
      learnedRuleIds: planned.learnedRuleIds,
      targetSharpnessAfter: targetReading?.laplacianEnergy ?? 0,
      targetStatusAfter: targetReading?.status ?? 'blurred',
      newlyUnlockedFacts: newlyUnlocked,
      preservedEarlierFrameFacts: earlierFacts,
    });

    if (targetReading?.status === 'sharp') {
      winningAction = planned.action;
    }

    if (
      isFocusResolvedCategory(currentEval.category) ||
      isFocusTerminalCategory(currentEval.category) ||
      currentEval.category === 'UNCERTAIN-CORRESPONDENCE-UNRESOLVED'
    ) {
      break;
    }
  }

  // Step 5: Optional practice-time focus-policy learning via shared UniversalECN
  let policyLearning: ComplementaryFocusEpisodeResult['policyLearning'];
  if (
    params.allowPolicyLearning &&
    winningAction &&
    isFocusResolvedCategory(currentEval.category)
  ) {
    const learnGoal = parseFocusPolicyTerm(`choose_focus(${winningAction}, ${targetRegionId})`);
    const learnRep = await params.focusPolicyEngine.solveWithLearning({
      name: `${params.caseId}:learn_${winningAction}`,
      premises: policyPremises,
      goal: learnGoal,
    });
    policyLearning = {
      attempted: true,
      finalStatus: learnRep.finalStatus,
      admittedRuleId: learnRep.admittedRuleId,
      packCalls: learnRep.totalCalls,
      indexBuildOps: learnRep.indexBuildOps,
    };
  }

  const firstStep = fetchSteps[0];
  return {
    caseId: params.caseId,
    questionText: params.query.questionText,
    initialFrameId: params.initialFrame.frameId,
    initialCategory: initialEval.category,
    initialExtraction,
    fetchSteps,
    additionalFramesFetched: fetchSteps.length,
    learnedRuleSelectedFirst: Boolean(firstStep && firstStep.selectedBy === 'learned-ecn-rule'),
    learnedRuleIdsUsed: firstStep ? firstStep.learnedRuleIds : [],
    finalCategory: currentEval.category,
    finalEvidenceEcnStatus: currentEval.ecnStatus,
    finalEvidenceRuleIds: currentEval.reusedRuleIds,
    retainedFactsWithProvenance: collectRetainedFacts(extractions),
    continuityAndCorrespondence: params.link,
    summary: currentEval.summary,
    ...(policyLearning ? { policyLearning } : {}),
  };
}
