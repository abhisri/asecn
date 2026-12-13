/**
 * Pixel-Grounded OCR Active-Observation & Compositional Visual Reasoning Loop.
 *
 * Uses the unchanged shared `UniversalECN` core (`src/core/universalEngine.ts`,
 * zero edits) across two domain-sliced instances:
 *   1. `obsPolicyEngine` (`pixel-obs-policy`): chooses at most 1 additional
 *      observation (`inspect_native_crop` or `refocus_other_frame`) strictly
 *      from pixel-measured overview features (`overview_edge_crisp` vs.
 *      `overview_edge_soft` + `ocr_unreadable`).
 *   2. `spatialEngine` (`pixel-spatial`): formally derives `card_text_at` and
 *      compositional `holds_text_at` over pixel-detected `covers_xy` relations
 *      and real OCR tokens, preserving frame provenance and enforcing
 *      cross-frame continuity/correspondence gates.
 *
 * Enforced wrapper invariants:
 *   - Opaque PNG validation runs up front before any crop, blur, or OCR call.
 *   - Unused frames are loaded lazily and never decoded or read inside an episode.
 *   - All verification checks pass through `engine.verifier` / `solveCold` /
 *     `solveWithBoundedClimb`, converting `BudgetStop` -> `BUDGET-BLOCKED` and
 *     exceptions -> `VERIFIER-UNKNOWN`.
 *   - Terminal execution outcomes halt immediately with 0 further observations
 *     and 0 further OCR calls.
 *   - Queries are strictly answer-free (never contain expected text or trays).
 */

import { BudgetStop } from '../core/domainPack';
import { UniversalECN } from '../core/universalEngine';
import {
  DEFAULT_OVERVIEW_SHARP_THRESHOLD,
  DetectedColorBox,
  LocalOcrOptions,
  NamedColorSpec,
  NormalizedBox,
  OcrReadResult,
  cropNormalizedBoxFromOpaquePng,
  extractDirectContainmentFromOpaquePng,
  measureBoxLaplacianEnergy,
  runLocalOcrOnOpaquePng,
} from './localOcrAdapter';
import {
  PixelObsActionName,
  SUPPLIED_PIXEL_OBS_ACTIONS,
  parsePixelObsPolicyTerm,
  parsePixelSpatialTerm,
  printPixelSpatialTerm,
} from './pixelReadingPack';
import { decodeAndValidateOpaquePng } from './planarPerceptionAdapter';

export type CrossFrameGateStatus = 'confirmed' | 'uncertain' | 'mismatch';

export interface CrossFrameContinuityDisclosure {
  readonly sceneContinuity: CrossFrameGateStatus;
  readonly correspondence: CrossFrameGateStatus;
  readonly sourceDisclosure: string;
}

export type PixelObsPolicyMode =
  | 'ecn_learned'
  | 'fixed_always_native_crop'
  | 'fixed_always_refocus'
  | 'fixed_sharpness_heuristic';

export type PixelReasoningMode = 'ecn_shallow' | 'ecn_bounded_climb';

export type PixelReadingQuery =
  | {
      readonly kind: 'read_region_text';
      readonly regionId: string;
      readonly description: string;
    }
  | {
      readonly kind: 'find_tray_for_card';
      readonly cardRegionId: string;
      readonly candidateTrayIds: readonly string[];
      readonly description: string;
    };

export interface PixelReadingSceneInput {
  readonly sceneId: string;
  readonly anchorFrameId: string;
  readonly otherFrameId: string;
  readonly frame1OverviewPng: Buffer;
  /** Lazily invoked ONLY when `inspect_native_crop` is selected. */
  readonly getFrame1NativePng: () => Buffer;
  /** Lazily invoked ONLY when `refocus_other_frame` is selected. */
  readonly getFrame2NativePng: () => Buffer;
  readonly targetRegionId: string;
  readonly targetRegionBox: NormalizedBox;
  /** Optional flat-color container palette for pixel-derived `covers_xy` extraction. */
  readonly containerPalette?: readonly NamedColorSpec[];
  readonly crossFrameLink: CrossFrameContinuityDisclosure;
  readonly query: PixelReadingQuery;
  readonly overviewSharpThreshold?: number;
  readonly ocrOptions?: LocalOcrOptions;
}

export type PixelReadingOutcomeStatus =
  | 'RESOLVED'
  | 'UNRESOLVED-OCR-UNREADABLE'
  | 'UNRESOLVED-NO-LEARNED-ACTION'
  | 'UNRESOLVED-CROSS-FRAME-UNCERTAIN'
  | 'UNRESOLVED-REASONING-WALL'
  | 'OCR-ERROR'
  | 'VERIFIER-UNKNOWN'
  | 'BUDGET-BLOCKED'
  | 'INCONSISTENT-OBSERVATIONS';

export interface PixelReadingEpisodeResult {
  readonly sceneId: string;
  readonly policyMode: PixelObsPolicyMode;
  readonly reasoningMode: PixelReasoningMode;
  readonly query: PixelReadingQuery;
  readonly status: PixelReadingOutcomeStatus;
  readonly overviewLaplacianEnergy: number;
  readonly overviewSharpThreshold: number;
  readonly overviewFeature: 'overview_edge_crisp' | 'overview_edge_soft';
  readonly overviewOcr: OcrReadResult;
  readonly chosenAction: PixelObsActionName | null;
  readonly selectedBy: string;
  readonly matchedPolicyRuleIds: readonly string[];
  readonly additionalObservationsUsed: number;
  readonly framesRead: readonly string[];
  readonly postActionOcr: OcrReadResult | null;
  readonly postActionCropPng: Buffer | null;
  readonly detectedBoxes: readonly DetectedColorBox[];
  readonly pixelDerivedCovers: ReadonlyArray<{ readonly outer: string; readonly inner: string }>;
  readonly answeredText: string | null;
  readonly answeredSymbolicToken: string | null;
  readonly answeredTrayId: string | null;
  /** Frame-local OCR text retained when cross-frame transfer is blocked. */
  readonly frameLocalRetainedText: string | null;
  readonly spatialProofSteps: readonly string[];
  readonly spatialRulesUsed: readonly string[];
  readonly ocrCallsUsed: number;
  readonly policyVerifierCallsUsed: number;
  readonly spatialVerifierCallsUsed: number;
  readonly spatialNodesExpanded: number;
  readonly elapsedMs: number;
  readonly explanation: string;
}

interface NormalizedSpatialOutcome {
  readonly status:
    | 'SOLVED'
    | 'UNSOLVED'
    | 'VERIFIER-UNKNOWN'
    | 'BUDGET-BLOCKED'
    | 'INCONSISTENT-OBSERVATIONS';
  readonly ruleIds: readonly string[];
  readonly proofSteps: readonly string[];
  readonly nodesExpanded: number;
  readonly detail?: string;
}

function isSolvedStatus(status: string): boolean {
  return status.startsWith('SOLVED-');
}

async function runSpatialQuerySafe(
  engine: UniversalECN,
  reasoningMode: PixelReasoningMode,
  name: string,
  premises: ReturnType<typeof parsePixelSpatialTerm>[],
  goal: ReturnType<typeof parsePixelSpatialTerm>,
): Promise<NormalizedSpatialOutcome> {
  try {
    if (reasoningMode === 'ecn_bounded_climb') {
      const rep = await engine.solveWithBoundedClimb({ name, premises, goal });
      if (rep.finalStatus === 'VERIFIER-UNKNOWN') {
        return {
          status: 'VERIFIER-UNKNOWN',
          ruleIds: [],
          proofSteps: [],
          nodesExpanded: rep.climbNodes,
          detail: 'Bounded climb verifier returned UNKNOWN',
        };
      }
      if (rep.finalStatus === 'BUDGET-BLOCKED') {
        return {
          status: 'BUDGET-BLOCKED',
          ruleIds: [],
          proofSteps: [],
          nodesExpanded: rep.climbNodes,
          detail: 'Bounded climb verifier budget exhausted',
        };
      }
      if (isSolvedStatus(rep.finalStatus)) {
        return {
          status: 'SOLVED',
          ruleIds: rep.reusedRuleIds,
          proofSteps: rep.reusedRuleIds.map((r) => `[${r}] => ${printPixelSpatialTerm(goal)}`),
          nodesExpanded: rep.climbNodes + rep.ruleAttempts,
        };
      }
      return {
        status: 'UNSOLVED',
        ruleIds: [],
        proofSteps: [],
        nodesExpanded: rep.climbNodes + rep.ruleAttempts,
      };
    }

    const rep = await engine.solveCold({ name, premises, goal });
    if (rep.status === 'VERIFIER-UNKNOWN') {
      return {
        status: 'VERIFIER-UNKNOWN',
        ruleIds: [],
        proofSteps: [],
        nodesExpanded: rep.ruleMatchAttempts,
        detail: 'Spatial cold verifier returned UNKNOWN',
      };
    }
    if (rep.status === 'BUDGET-BLOCKED') {
      return {
        status: 'BUDGET-BLOCKED',
        ruleIds: [],
        proofSteps: [],
        nodesExpanded: rep.ruleMatchAttempts,
        detail: 'Spatial cold verifier budget exhausted',
      };
    }
    if (isSolvedStatus(rep.status)) {
      const steps =
        rep.captures.length > 0
          ? rep.captures.map(
              (c) => `[${c.ruleId}] => ${printPixelSpatialTerm(c.term)}`,
            )
          : rep.reusedRuleIds.map((r) => `[${r}] => ${printPixelSpatialTerm(goal)}`);
      return {
        status: 'SOLVED',
        ruleIds: rep.reusedRuleIds,
        proofSteps: steps,
        nodesExpanded: rep.ruleMatchAttempts,
      };
    }

    // Distinguish inconsistent observations from mere unprovability through the
    // protected engine verifier (never calling raw pack.verify directly).
    const vCheck = await engine.verifier.verify(premises, goal);
    if (vCheck.label === 'UNKNOWN-verifier') {
      return {
        status: 'VERIFIER-UNKNOWN',
        ruleIds: [],
        proofSteps: [],
        nodesExpanded: rep.ruleMatchAttempts,
        detail: vCheck.detail,
      };
    }
    if (
      vCheck.label === 'REJECTED-invalid' &&
      (vCheck.detail?.startsWith('INCONSISTENT-PREMISES:') ?? false)
    ) {
      return {
        status: 'INCONSISTENT-OBSERVATIONS',
        ruleIds: [],
        proofSteps: [],
        nodesExpanded: rep.ruleMatchAttempts,
        detail: vCheck.detail,
      };
    }

    return {
      status: 'UNSOLVED',
      ruleIds: [],
      proofSteps: [],
      nodesExpanded: rep.ruleMatchAttempts,
    };
  } catch (err) {
    if (err instanceof BudgetStop) {
      return {
        status: 'BUDGET-BLOCKED',
        ruleIds: [],
        proofSteps: [],
        nodesExpanded: 0,
        detail: err.message,
      };
    }
    return {
      status: 'VERIFIER-UNKNOWN',
      ruleIds: [],
      proofSteps: [],
      nodesExpanded: 0,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

async function selectPolicyActionEcn(
  obsPolicyEngine: UniversalECN,
  regionId: string,
  overviewFeature: 'overview_edge_crisp' | 'overview_edge_soft',
): Promise<
  | {
      readonly kind: 'selected';
      readonly action: PixelObsActionName | null;
      readonly matchedRuleIds: readonly string[];
      readonly verifierCalls: number;
    }
  | {
      readonly kind: 'terminal';
      readonly status: 'VERIFIER-UNKNOWN' | 'BUDGET-BLOCKED' | 'INCONSISTENT-OBSERVATIONS';
      readonly detail: string;
      readonly verifierCalls: number;
    }
> {
  const beforeCalls = obsPolicyEngine.verifier.calls;
  const premises = [
    parsePixelObsPolicyTerm(`ocr_unreadable(${regionId})`),
    parsePixelObsPolicyTerm(`${overviewFeature}(${regionId})`),
  ];

  // Try each supplied camera action through the learned policy engine
  for (const candAction of SUPPLIED_PIXEL_OBS_ACTIONS) {
    const goal = parsePixelObsPolicyTerm(`choose_obs(${candAction}, ${regionId})`);
    try {
      const rep = await obsPolicyEngine.solveCold({
        name: `policy_${regionId}_${candAction}`,
        premises,
        goal,
      });
      if (rep.status === 'VERIFIER-UNKNOWN') {
        return {
          kind: 'terminal',
          status: 'VERIFIER-UNKNOWN',
          detail: 'Policy verifier returned UNKNOWN',
          verifierCalls: obsPolicyEngine.verifier.calls - beforeCalls,
        };
      }
      if (rep.status === 'BUDGET-BLOCKED') {
        return {
          kind: 'terminal',
          status: 'BUDGET-BLOCKED',
          detail: 'Policy verifier budget exhausted',
          verifierCalls: obsPolicyEngine.verifier.calls - beforeCalls,
        };
      }
      if (isSolvedStatus(rep.status)) {
        return {
          kind: 'selected',
          action: candAction,
          matchedRuleIds: rep.reusedRuleIds,
          verifierCalls: obsPolicyEngine.verifier.calls - beforeCalls,
        };
      }
    } catch (err) {
      const verifierCalls = obsPolicyEngine.verifier.calls - beforeCalls;
      if (err instanceof BudgetStop) {
        return {
          kind: 'terminal',
          status: 'BUDGET-BLOCKED',
          detail: err.message,
          verifierCalls,
        };
      }
      return {
        kind: 'terminal',
        status: 'VERIFIER-UNKNOWN',
        detail: err instanceof Error ? err.message : String(err),
        verifierCalls,
      };
    }
  }

  return {
    kind: 'selected',
    action: null,
    matchedRuleIds: [],
    verifierCalls: obsPolicyEngine.verifier.calls - beforeCalls,
  };
}

/**
 * Executes one pixel-grounded OCR observation + compositional spatial reasoning
 * episode under a strict 1-additional-observation budget.
 */
export async function runPixelReadingEpisode(params: {
  readonly scene: PixelReadingSceneInput;
  readonly obsPolicyEngine: UniversalECN | null;
  readonly spatialEngine: UniversalECN;
  readonly policyMode: PixelObsPolicyMode;
  readonly reasoningMode?: PixelReasoningMode;
}): Promise<PixelReadingEpisodeResult> {
  const t0 = Date.now();
  const { scene, obsPolicyEngine, spatialEngine, policyMode } = params;
  const reasoningMode: PixelReasoningMode = params.reasoningMode ?? 'ecn_shallow';
  const overviewSharpThreshold =
    scene.overviewSharpThreshold ?? DEFAULT_OVERVIEW_SHARP_THRESHOLD;
  const ocrOptions = scene.ocrOptions ?? {};

  // Validate anchor overview PNG is opaque BEFORE any measurements or OCR
  decodeAndValidateOpaquePng(scene.frame1OverviewPng);

  const framesRead: string[] = [`${scene.anchorFrameId}_overview`];
  let ocrCallsUsed = 0;
  let policyVerifierCallsUsed = 0;
  let spatialVerifierCallsUsed = 0;
  let spatialNodesExpanded = 0;

  // 1. Measure pixel sharpness and run real local OCR on the starting overview
  const ovLap = measureBoxLaplacianEnergy(scene.frame1OverviewPng, scene.targetRegionBox);
  const overviewFeature: 'overview_edge_crisp' | 'overview_edge_soft' =
    ovLap.laplacianEnergy >= overviewSharpThreshold
      ? 'overview_edge_crisp'
      : 'overview_edge_soft';

  const ovCrop = cropNormalizedBoxFromOpaquePng(
    scene.frame1OverviewPng,
    scene.targetRegionBox,
  );
  ocrCallsUsed++;
  const overviewOcr = runLocalOcrOnOpaquePng(
    ovCrop.pngBuffer,
    scene.anchorFrameId,
    'overview',
    ovCrop.cropRectPx,
    ocrOptions,
  );

  // Extract local containment relations from actual overview pixels if a container palette is present
  let detectedBoxes: readonly DetectedColorBox[] = [];
  let pixelDerivedCovers: ReadonlyArray<{ readonly outer: string; readonly inner: string }> = [];
  if (scene.containerPalette && scene.containerPalette.length > 0) {
    const extracted = extractDirectContainmentFromOpaquePng(
      scene.frame1OverviewPng,
      scene.containerPalette,
    );
    detectedBoxes = extracted.detectedBoxes;
    pixelDerivedCovers = extracted.directCoversRelations;
  }

  const makeEarlyExit = (
    status: PixelReadingOutcomeStatus,
    explanation: string,
    extras: Partial<PixelReadingEpisodeResult> = {},
  ): PixelReadingEpisodeResult => ({
    sceneId: scene.sceneId,
    policyMode,
    reasoningMode,
    query: scene.query,
    status,
    overviewLaplacianEnergy: ovLap.laplacianEnergy,
    overviewSharpThreshold,
    overviewFeature,
    overviewOcr,
    chosenAction: extras.chosenAction ?? null,
    selectedBy: extras.selectedBy ?? policyMode,
    matchedPolicyRuleIds: extras.matchedPolicyRuleIds ?? [],
    additionalObservationsUsed: extras.additionalObservationsUsed ?? 0,
    framesRead,
    postActionOcr: extras.postActionOcr ?? null,
    postActionCropPng: extras.postActionCropPng ?? null,
    detectedBoxes,
    pixelDerivedCovers,
    answeredText: extras.answeredText ?? null,
    answeredSymbolicToken: extras.answeredSymbolicToken ?? null,
    answeredTrayId: extras.answeredTrayId ?? null,
    frameLocalRetainedText: extras.frameLocalRetainedText ?? null,
    spatialProofSteps: extras.spatialProofSteps ?? [],
    spatialRulesUsed: extras.spatialRulesUsed ?? [],
    ocrCallsUsed,
    policyVerifierCallsUsed,
    spatialVerifierCallsUsed,
    spatialNodesExpanded,
    elapsedMs: Date.now() - t0,
    explanation,
  });

  if (overviewOcr.status === 'OCR-ERROR') {
    return makeEarlyExit('OCR-ERROR', `Overview OCR error: ${overviewOcr.error ?? 'unknown'}`);
  }

  let activeOcr: OcrReadResult = overviewOcr;
  let activeOcrFrameId = scene.anchorFrameId;
  let chosenAction: PixelObsActionName | null = null;
  let selectedBy = 'overview-already-readable';
  let matchedPolicyRuleIds: readonly string[] = [];
  let additionalObservationsUsed = 0;
  let postActionOcr: OcrReadResult | null = null;
  let postActionCropPng: Buffer | null = null;

  // 2. If overview OCR is unreadable, select AT MOST 1 additional observation
  if (overviewOcr.status === 'UNREADABLE') {
    if (policyMode === 'ecn_learned') {
      if (!obsPolicyEngine) {
        return makeEarlyExit(
          'VERIFIER-UNKNOWN',
          'ecn_learned mode requires an initialized obsPolicyEngine',
        );
      }
      const sel = await selectPolicyActionEcn(
        obsPolicyEngine,
        scene.targetRegionId,
        overviewFeature,
      );
      policyVerifierCallsUsed += sel.verifierCalls;
      if (sel.kind === 'terminal') {
        return makeEarlyExit(
          sel.status,
          `Observation policy halted (${sel.status}): ${sel.detail}`,
          { selectedBy: 'ecn_learned-terminal' },
        );
      }
      chosenAction = sel.action;
      matchedPolicyRuleIds = sel.matchedRuleIds;
      selectedBy =
        chosenAction !== null
          ? `ecn_learned(${sel.matchedRuleIds.join('+')})`
          : 'ecn_learned-no-matching-rule';
    } else if (policyMode === 'fixed_always_native_crop') {
      chosenAction = 'inspect_native_crop';
      selectedBy = 'fixed_always_native_crop';
    } else if (policyMode === 'fixed_always_refocus') {
      chosenAction = 'refocus_other_frame';
      selectedBy = 'fixed_always_refocus';
    } else {
      chosenAction =
        overviewFeature === 'overview_edge_crisp'
          ? 'inspect_native_crop'
          : 'refocus_other_frame';
      selectedBy = 'fixed_sharpness_heuristic';
    }

    if (chosenAction === null) {
      return makeEarlyExit(
        'UNRESOLVED-NO-LEARNED-ACTION',
        `Overview OCR unreadable (${overviewFeature}, ovLap=${ovLap.laplacianEnergy}) and ECN policy library has no matching learned rule.`,
        { chosenAction: null, selectedBy, matchedPolicyRuleIds },
      );
    }

    // Execute the single chosen observation lazily (never reads the unselected frame)
    additionalObservationsUsed = 1;
    const targetNativePng =
      chosenAction === 'inspect_native_crop'
        ? scene.getFrame1NativePng()
        : scene.getFrame2NativePng();
    const obsFrameId =
      chosenAction === 'inspect_native_crop' ? scene.anchorFrameId : scene.otherFrameId;
    framesRead.push(
      chosenAction === 'inspect_native_crop'
        ? `${scene.anchorFrameId}_native`
        : `${scene.otherFrameId}_native`,
    );

    // Enforces opaque PNG validation before cropping or OCR
    const crop = cropNormalizedBoxFromOpaquePng(targetNativePng, scene.targetRegionBox);
    postActionCropPng = crop.pngBuffer;
    ocrCallsUsed++;
    postActionOcr = runLocalOcrOnOpaquePng(
      crop.pngBuffer,
      obsFrameId,
      chosenAction === 'inspect_native_crop' ? 'native_crop' : 'refocus_crop',
      crop.cropRectPx,
      ocrOptions,
    );

    if (postActionOcr.status === 'OCR-ERROR') {
      return makeEarlyExit(
        'OCR-ERROR',
        `Post-action OCR error after ${chosenAction}: ${postActionOcr.error ?? 'unknown'}`,
        {
          chosenAction,
          selectedBy,
          matchedPolicyRuleIds,
          additionalObservationsUsed,
          postActionOcr,
          postActionCropPng,
        },
      );
    }

    activeOcr = postActionOcr;
    activeOcrFrameId = obsFrameId;
  }

  // If OCR still failed to read any reliable text token, stay honestly UNREADABLE
  if (activeOcr.status !== 'READABLE' || !activeOcr.symbolicToken) {
    return makeEarlyExit(
      'UNRESOLVED-OCR-UNREADABLE',
      `OCR remained unreadable after ${chosenAction ?? 'overview'} (raw="${activeOcr.combinedRawText}", tokens passing confidence filter=${activeOcr.acceptedTokens.length}, no usable text symbol). Stored labels are never consulted.`,
      {
        chosenAction,
        selectedBy,
        matchedPolicyRuleIds,
        additionalObservationsUsed,
        postActionOcr,
        postActionCropPng,
      },
    );
  }

  // 3. Build pixel-derived premises for shared `UniversalECN` (`pixel-spatial`)
  const ocrToken = activeOcr.symbolicToken;
  const spatialPremises = [
    parsePixelSpatialTerm(
      `observed_ocr(${activeOcrFrameId}, ${scene.targetRegionId}, ${ocrToken})`,
    ),
  ];

  // Cross-frame continuity & correspondence facts are added ONLY when explicitly confirmed
  if (activeOcrFrameId !== scene.anchorFrameId) {
    if (scene.crossFrameLink.sceneContinuity === 'confirmed') {
      spatialPremises.push(
        parsePixelSpatialTerm(
          `scene_continuity_confirmed(${scene.anchorFrameId}, ${activeOcrFrameId})`,
        ),
      );
    }
    if (scene.crossFrameLink.correspondence === 'confirmed') {
      spatialPremises.push(
        parsePixelSpatialTerm(
          `correspondence_confirmed(${scene.anchorFrameId}, ${activeOcrFrameId})`,
        ),
      );
    }
  }

  for (const rel of pixelDerivedCovers) {
    spatialPremises.push(parsePixelSpatialTerm(`covers_xy(${rel.outer}, ${rel.inner})`));
  }

  // 4. First establish `card_text_at(anchorFrameId, targetRegionId, ocrToken)` via shared ECN
  const cardGoal = parsePixelSpatialTerm(
    `card_text_at(${scene.anchorFrameId}, ${scene.targetRegionId}, ${ocrToken})`,
  );
  const beforeCardCalls = spatialEngine.verifier.calls;
  const cardRes = await runSpatialQuerySafe(
    spatialEngine,
    reasoningMode,
    `card_text_${scene.sceneId}`,
    spatialPremises,
    cardGoal,
  );
  spatialVerifierCallsUsed += spatialEngine.verifier.calls - beforeCardCalls;
  spatialNodesExpanded += cardRes.nodesExpanded;

  if (
    cardRes.status === 'BUDGET-BLOCKED' ||
    cardRes.status === 'VERIFIER-UNKNOWN' ||
    cardRes.status === 'INCONSISTENT-OBSERVATIONS'
  ) {
    return makeEarlyExit(
      cardRes.status,
      cardRes.detail ?? `Spatial engine terminated with ${cardRes.status}`,
      {
        chosenAction,
        selectedBy,
        matchedPolicyRuleIds,
        additionalObservationsUsed,
        postActionOcr,
        postActionCropPng,
      },
    );
  }

  if (cardRes.status !== 'SOLVED') {
    // Cross-frame continuity or correspondence was not confirmed -> retain frame-local text only!
    const crossFrameBlocked =
      activeOcrFrameId !== scene.anchorFrameId &&
      (scene.crossFrameLink.sceneContinuity !== 'confirmed' ||
        scene.crossFrameLink.correspondence !== 'confirmed');
    return makeEarlyExit(
      crossFrameBlocked ? 'UNRESOLVED-CROSS-FRAME-UNCERTAIN' : 'UNRESOLVED-REASONING-WALL',
      crossFrameBlocked
        ? `OCR read "${activeOcr.normalizedText}" in ${activeOcrFrameId}, but cross-frame transfer to ${scene.anchorFrameId} is blocked (continuity=${scene.crossFrameLink.sceneContinuity}, correspondence=${scene.crossFrameLink.correspondence}).`
        : `Spatial engine could not derive card_text_at (${cardRes.status}).`,
      {
        chosenAction,
        selectedBy,
        matchedPolicyRuleIds,
        additionalObservationsUsed,
        postActionOcr,
        postActionCropPng,
        frameLocalRetainedText: activeOcr.normalizedText,
      },
    );
  }

  // If the query is strictly single-region text reading, we are resolved!
  if (scene.query.kind === 'read_region_text') {
    return makeEarlyExit(
      'RESOLVED',
      `Resolved region text "${activeOcr.normalizedText}" (${activeOcr.meanConfidence}% OCR conf) via ${chosenAction ?? 'overview'}.`,
      {
        chosenAction,
        selectedBy,
        matchedPolicyRuleIds,
        additionalObservationsUsed,
        postActionOcr,
        postActionCropPng,
        answeredText: activeOcr.normalizedText,
        answeredSymbolicToken: ocrToken,
        spatialProofSteps: cardRes.proofSteps,
        spatialRulesUsed: cardRes.ruleIds,
      },
    );
  }

  // 5. Compositional spatial query: which candidate outer tray holds the OCR-read card text?
  const matchedTrays: Array<{
    trayId: string;
    proofSteps: readonly string[];
    rulesUsed: readonly string[];
  }> = [];

  for (const trayId of scene.query.candidateTrayIds) {
    const trayGoal = parsePixelSpatialTerm(
      `holds_text_at(${scene.anchorFrameId}, ${trayId}, ${ocrToken})`,
    );
    const beforeCalls = spatialEngine.verifier.calls;
    const trayRes = await runSpatialQuerySafe(
      spatialEngine,
      reasoningMode,
      `tray_${scene.sceneId}_${trayId}`,
      spatialPremises,
      trayGoal,
    );
    spatialVerifierCallsUsed += spatialEngine.verifier.calls - beforeCalls;
    spatialNodesExpanded += trayRes.nodesExpanded;

    if (
      trayRes.status === 'BUDGET-BLOCKED' ||
      trayRes.status === 'VERIFIER-UNKNOWN' ||
      trayRes.status === 'INCONSISTENT-OBSERVATIONS'
    ) {
      return makeEarlyExit(
        trayRes.status,
        trayRes.detail ?? `Spatial engine terminated with ${trayRes.status} while checking ${trayId}`,
        {
          chosenAction,
          selectedBy,
          matchedPolicyRuleIds,
          additionalObservationsUsed,
          postActionOcr,
          postActionCropPng,
          frameLocalRetainedText: activeOcr.normalizedText,
        },
      );
    }

    if (trayRes.status === 'SOLVED') {
      matchedTrays.push({
        trayId,
        proofSteps: trayRes.proofSteps,
        rulesUsed: trayRes.ruleIds,
      });
    }
  }

  if (matchedTrays.length === 1) {
    const win = matchedTrays[0];
    return makeEarlyExit(
      'RESOLVED',
      `OCR read "${activeOcr.normalizedText}" (${activeOcr.meanConfidence}%) via ${chosenAction ?? 'overview'}; ECN derived holds_text_at(${scene.anchorFrameId}, ${win.trayId}, ${ocrToken}) in ${win.proofSteps.length} step(s).`,
      {
        chosenAction,
        selectedBy,
        matchedPolicyRuleIds,
        additionalObservationsUsed,
        postActionOcr,
        postActionCropPng,
        answeredText: activeOcr.normalizedText,
        answeredSymbolicToken: ocrToken,
        answeredTrayId: win.trayId,
        spatialProofSteps: win.proofSteps,
        spatialRulesUsed: win.rulesUsed,
      },
    );
  }

  return makeEarlyExit(
    'UNRESOLVED-REASONING-WALL',
    `OCR read "${activeOcr.normalizedText}" cleanly, and pixel containment extracted ${pixelDerivedCovers.length} local covers_xy edges, but ${reasoningMode} could not chain multi-level containment within its active library/depth.`,
    {
      chosenAction,
      selectedBy,
      matchedPolicyRuleIds,
      additionalObservationsUsed,
      postActionOcr,
      postActionCropPng,
      answeredText: activeOcr.normalizedText,
      answeredSymbolicToken: ocrToken,
      answeredTrayId: null,
      frameLocalRetainedText: activeOcr.normalizedText,
    },
  );
}
