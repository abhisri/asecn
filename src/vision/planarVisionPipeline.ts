/**
 * End-to-End Planar Vision -> Observations -> ECN Reasoning Pipeline.
 *
 * Strictly separates:
 *   1. Fixed pixel-only perception (`extractPlanarObservationsFromPngFile`),
 *      receiving ONLY a PNG file path.
 *   2. Symbolic spatial reasoning (`UniversalECN` over frozen `SpatialGeoPack`).
 *   3. Honest 3-way semantic diagnosis on unproved queries:
 *        - `CONTRADICTED`: `P ∧ G` is UNSAT (`verify(P ∪ {G}, G)` reports
 *          `inconsistent-premises`).
 *        - `UNCERTAIN-PERCEPTION-MARGIN`: `P ∧ G` is SAT and `P ⊬ G`, and the
 *          adapter explicitly withheld a near-margin observation on the queried
 *          objects.
 *        - `OPEN-UNOBSERVABLE-3D`: `P ∧ G` is SAT and `P ⊬ G`, and the query
 *          asks a 3D predicate (`in_front`, `inside_3d`, `occludes`) that a
 *          single 2D view cannot determine.
 *        - `OPEN-UNDERDETERMINED`: `P ∧ G` is SAT and `P ⊬ G` for another
 *          reason (e.g., genuinely unconstrained 2D relation).
 *
 * Receives ZERO evaluator ground truth or expected answers.
 */

import { Term, termEquals, termKey } from '../core/term';
import { BoundedClimbReport, UniversalECN } from '../core/universalEngine';
import {
  classifySpatialOutcome,
  createSpatialGeoPack,
  parseSpatialGeo,
} from '../domains/spatialGeoPack';
import {
  PlanarAdapterOptions,
  PlanarPerceptionResult,
  extractPlanarObservationsFromPngFile,
} from './planarPerceptionAdapter';

export type VisionAnswerCategory =
  | 'ENTAILED-DIRECT-OBSERVATION'
  | 'ENTAILED-ECN-INFERRED'
  | 'UNPROVED-BY-ECN-ENTAILED-BY-Z3'
  | 'CONTRADICTED'
  | 'UNCERTAIN-PERCEPTION-MARGIN'
  | 'OPEN-UNOBSERVABLE-3D'
  | 'OPEN-UNDERDETERMINED'
  | 'INCONSISTENT-OBSERVATIONS'
  | 'VERIFIER-UNKNOWN'
  | 'BUDGET-BLOCKED';

export interface VisionReasoningResult {
  readonly pngPath: string;
  readonly query: string;
  readonly perception: PlanarPerceptionResult;
  readonly answerCategory: VisionAnswerCategory;
  readonly answerSummary: string;
  readonly directlyObservedByAdapter: boolean;
  readonly ecnReport: BoundedClimbReport;
  readonly ecnInferredRuleDetails: ReadonlyArray<{
    readonly ruleId: string;
    readonly origin: string;
    readonly parents: readonly string[];
    readonly ruleSignature: string;
  }>;
  readonly diagnosticCheck: {
    readonly ran: boolean;
    readonly premiseConsistencyAndGoalEntailed?: string;
    readonly premisesPlusGoalConsistency?: string;
    readonly diagnosticPackCalls: number;
  };
}

const THREE_D_PREDICATES = new Set<string>(['in_front', 'inside_3d', 'occludes']);

function queryObjectNames(goal: Term): string[] {
  if (goal.kind !== 'app') return [];
  const names: string[] = [];
  for (const a of goal.args) {
    if (a.kind === 'const') names.push(a.value);
    else if (a.kind === 'var') names.push(a.name);
  }
  return names;
}

function hasRelatedMarginUncertainty(
  perception: PlanarPerceptionResult,
  goal: Term,
): boolean {
  const objs = new Set(queryObjectNames(goal));
  if (objs.size === 0) return false;
  return perception.uncertainObservations.some(
    (u) => objs.has(u.objects[0]) && objs.has(u.objects[1]),
  );
}

/**
 * Runs pixel perception + non-mutating ECN reasoning on a single PNG image
 * and spatial query string.
 */
export async function answerPlanarVisionQuery(
  pngPath: string,
  query: string,
  engine: UniversalECN,
  options: {
    readonly maxClimbDepth?: number;
    readonly maxBranchesPerNode?: number;
    readonly adapterOptions?: PlanarAdapterOptions;
    readonly problemName?: string;
  } = {},
): Promise<VisionReasoningResult> {
  const perception = extractPlanarObservationsFromPngFile(pngPath, options.adapterOptions);
  const goalTerm = parseSpatialGeo(query);
  const problemName = options.problemName ?? `vision_query:${query}`;

  const directlyObservedByAdapter = perception.certainTerms.some((t) => termEquals(t, goalTerm));

  const ecnReport = await engine.solveWithBoundedClimb(
    {
      name: problemName,
      premises: [...perception.certainTerms],
      goal: goalTerm,
    },
    {
      maxClimbDepth: options.maxClimbDepth ?? 3,
      maxBranchesPerNode: options.maxBranchesPerNode ?? 20,
    },
  );

  // Build readable provenance for any rules ECN used
  const allRules = engine.getRules();
  const ruleMap = new Map(allRules.map((r) => [r.id, r]));
  const ecnInferredRuleDetails = ecnReport.reusedRuleIds.map((rid) => {
    const r = ruleMap.get(rid);
    if (!r) {
      return { ruleId: rid, origin: 'unknown', parents: [], ruleSignature: rid };
    }
    const premStr = r.premises.map(termKey).join(' ∧ ');
    return {
      ruleId: r.id,
      origin: r.origin,
      parents: [...r.parents],
      ruleSignature: `${premStr} ⇒ ${termKey(r.conclusion)}`,
    };
  });

  if (ecnReport.finalStatus === 'VERIFIER-UNKNOWN') {
    return {
      pngPath,
      query,
      perception,
      answerCategory: 'VERIFIER-UNKNOWN',
      answerSummary: `Verifier returned UNKNOWN while checking ${query}.`,
      directlyObservedByAdapter,
      ecnReport,
      ecnInferredRuleDetails,
      diagnosticCheck: { ran: false, diagnosticPackCalls: 0 },
    };
  }

  if (ecnReport.finalStatus === 'BUDGET-BLOCKED') {
    return {
      pngPath,
      query,
      perception,
      answerCategory: 'BUDGET-BLOCKED',
      answerSummary: `Verifier call budget exhausted before deciding ${query}.`,
      directlyObservedByAdapter,
      ecnReport,
      ecnInferredRuleDetails,
      diagnosticCheck: { ran: false, diagnosticPackCalls: 0 },
    };
  }

  if (
    ecnReport.finalStatus === 'SOLVED-reused' ||
    ecnReport.finalStatus === 'SOLVED-composed' ||
    ecnReport.finalStatus === 'SOLVED-bricks' ||
    ecnReport.finalStatus === 'SOLVED-climbed'
  ) {
    if (directlyObservedByAdapter) {
      return {
        pngPath,
        query,
        perception,
        answerCategory: 'ENTAILED-DIRECT-OBSERVATION',
        answerSummary: `${query} is directly observed by the 2D planar adapter (verified consistent with extracted observations).`,
        directlyObservedByAdapter: true,
        ecnReport,
        ecnInferredRuleDetails,
        diagnosticCheck: { ran: false, diagnosticPackCalls: 0 },
      };
    }

    return {
      pngPath,
      query,
      perception,
      answerCategory: 'ENTAILED-ECN-INFERRED',
      answerSummary: `${query} was NOT directly observed by the adapter; ECN inferred it (${ecnReport.finalStatus}) by combining adapter observations using [${ecnReport.reusedRuleIds.join(', ') || 'bounded-climb'}].`,
      directlyObservedByAdapter: false,
      ecnReport,
      ecnInferredRuleDetails,
      diagnosticCheck: { ran: false, diagnosticPackCalls: 0 },
    };
  }

  // Unproved by ECN: run explicit 3-way semantic diagnosis on the extracted observations
  // using a fresh frozen SpatialGeoPack verifier (zero engine mutation).
  const diagPack = createSpatialGeoPack();
  const entailOutcome = await diagPack.verify(perception.certainTerms, goalTerm);
  const entailClass = classifySpatialOutcome(entailOutcome);

  const satPlusGoalOutcome = await diagPack.verify(
    [...perception.certainTerms, goalTerm],
    goalTerm,
  );
  const satPlusGoalClass = classifySpatialOutcome(satPlusGoalOutcome);
  const diagnosticPackCalls = 2;

  if (entailClass === 'verifier-unknown' || satPlusGoalClass === 'verifier-unknown') {
    return {
      pngPath,
      query,
      perception,
      answerCategory: 'VERIFIER-UNKNOWN',
      answerSummary: `Diagnostic Z3 check returned UNKNOWN on ${query}.`,
      directlyObservedByAdapter: false,
      ecnReport,
      ecnInferredRuleDetails,
      diagnosticCheck: {
        ran: true,
        premiseConsistencyAndGoalEntailed: entailClass,
        premisesPlusGoalConsistency: satPlusGoalClass,
        diagnosticPackCalls,
      },
    };
  }

  if (entailClass === 'inconsistent-premises') {
    return {
      pngPath,
      query,
      perception,
      answerCategory: 'INCONSISTENT-OBSERVATIONS',
      answerSummary: `Extracted 2D observations are mutually inconsistent in SpatialGeoPack; refusing to answer ${query}.`,
      directlyObservedByAdapter: false,
      ecnReport,
      ecnInferredRuleDetails,
      diagnosticCheck: {
        ran: true,
        premiseConsistencyAndGoalEntailed: entailClass,
        premisesPlusGoalConsistency: satPlusGoalClass,
        diagnosticPackCalls,
      },
    };
  }

  if (entailClass === 'entailed') {
    return {
      pngPath,
      query,
      perception,
      answerCategory: 'UNPROVED-BY-ECN-ENTAILED-BY-Z3',
      answerSummary: `ECN did not derive ${query} within its current library/depth cap, although SpatialGeoPack Z3 reports it is entailed by the extracted observations.`,
      directlyObservedByAdapter: false,
      ecnReport,
      ecnInferredRuleDetails,
      diagnosticCheck: {
        ran: true,
        premiseConsistencyAndGoalEntailed: entailClass,
        premisesPlusGoalConsistency: satPlusGoalClass,
        diagnosticPackCalls,
      },
    };
  }

  if (satPlusGoalClass === 'inconsistent-premises') {
    return {
      pngPath,
      query,
      perception,
      answerCategory: 'CONTRADICTED',
      answerSummary: `${query} is CONTRADICTED by the adapter's certain 2D observations (P ∧ G is unsatisfiable in SpatialGeoPack).`,
      directlyObservedByAdapter: false,
      ecnReport,
      ecnInferredRuleDetails,
      diagnosticCheck: {
        ran: true,
        premiseConsistencyAndGoalEntailed: entailClass,
        premisesPlusGoalConsistency: satPlusGoalClass,
        diagnosticPackCalls,
      },
    };
  }

  // P ∧ G is satisfiable AND P ⊬ G: distinguish perception-margin abstention vs 3D unobservability vs general open
  if (hasRelatedMarginUncertainty(perception, goalTerm)) {
    return {
      pngPath,
      query,
      perception,
      answerCategory: 'UNCERTAIN-PERCEPTION-MARGIN',
      answerSummary: `${query} is UNCERTAIN: the adapter withheld a near-margin pixel observation for the queried objects, so ECN abstains rather than guessing.`,
      directlyObservedByAdapter: false,
      ecnReport,
      ecnInferredRuleDetails,
      diagnosticCheck: {
        ran: true,
        premiseConsistencyAndGoalEntailed: entailClass,
        premisesPlusGoalConsistency: satPlusGoalClass,
        diagnosticPackCalls,
      },
    };
  }

  if (goalTerm.kind === 'app' && THREE_D_PREDICATES.has(goalTerm.op)) {
    return {
      pngPath,
      query,
      perception,
      answerCategory: 'OPEN-UNOBSERVABLE-3D',
      answerSummary: `${query} is OPEN (unobservable from a single 2D view): both ${query} and its negation are consistent with the extracted 2D observations; depth or another viewpoint is required.`,
      directlyObservedByAdapter: false,
      ecnReport,
      ecnInferredRuleDetails,
      diagnosticCheck: {
        ran: true,
        premiseConsistencyAndGoalEntailed: entailClass,
        premisesPlusGoalConsistency: satPlusGoalClass,
        diagnosticPackCalls,
      },
    };
  }

  return {
    pngPath,
    query,
    perception,
    answerCategory: 'OPEN-UNDERDETERMINED',
    answerSummary: `${query} is OPEN (neither entailed nor contradicted by the extracted certain observations).`,
    directlyObservedByAdapter: false,
    ecnReport,
    ecnInferredRuleDetails,
    diagnosticCheck: {
      ran: true,
      premiseConsistencyAndGoalEntailed: entailClass,
      premisesPlusGoalConsistency: satPlusGoalClass,
      diagnosticPackCalls,
    },
  };
}
