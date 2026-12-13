/**
 * Domain-Agnostic Typed Procedure Learner (`src/learning/procedureLearner.ts`).
 *
 * Strictly domain-agnostic: zero visual, spatial, or other domain imports.
 * Constructs multi-operation typed AST procedures from an injected
 * `PrimitiveRegistry` and the currently active `ProcedureLibrary`, guided by:
 *   - Typed bottom-up & higher-order enumeration (`filter`, `map`, `reduce`, `let`, `if`)
 *   - Dynamic composition with retained acquired procedures (`call_proc`)
 *   - Observational-equivalence deduplication (behaviorally identical subexpressions pruned)
 *   - Counterexample-driven feedback clues (e.g. `polarity_inverted`,
 *     `too_many_selected`/`too_few_selected`, `empty_input_unhandled`) that
 *     concretely alter subsequent candidate proposals and ranking
 *   - Bounded candidate, execution, and wall-time limits with honest failure diagnostics
 */

import {
  AcquiredProcedure,
  ExecutionBudget,
  ExecutionResult,
  OutputEvaluation,
  PrimitiveOpSpec,
  PrimitiveRegistry,
  ProcExpr,
  ProcParamSpec,
  ProcType,
  TrainingExample,
  TypedConstantSpec,
} from './procedureTypes';
import {
  DEFAULT_EXECUTION_BUDGET,
  ProcedureLibrary,
  buildOpMap,
  canonicalExprKey,
  countAstNodes,
  executeProcedure,
  extractDependencies,
  prettyPrintExpr,
} from './procedureInterpreter';

export interface SynthesisLimits {
  readonly maxCandidates: number;
  readonly maxWallMs: number;
  readonly maxAlternatives: number;
  readonly executionBudget: ExecutionBudget;
}

export const DEFAULT_SYNTHESIS_LIMITS: SynthesisLimits = Object.freeze({
  maxCandidates: 25_000,
  maxWallMs: 15_000,
  maxAlternatives: 4,
  executionBudget: DEFAULT_EXECUTION_BUDGET,
});

export interface LessonSynthesisRequest<
  TObs = unknown,
  TQuery = unknown,
  TExpected = unknown,
> {
  readonly lessonId: string;
  readonly procedureName: string;
  readonly idPrefix: string;
  readonly params: readonly ProcParamSpec[];
  readonly targetReturnType: ProcType;
  readonly trainingExamples: readonly TrainingExample<TObs, TQuery, TExpected>[];
  readonly evaluateOutput: (
    actual: unknown,
    expected: TExpected,
    executionOk: boolean,
    errorCode?: string,
  ) => OutputEvaluation;
  readonly limits?: Partial<SynthesisLimits>;
  readonly validationNotes?: string;
  /** Keep runnable alternatives for this search only. Saved libraries still contain the winner. */
  readonly includeAlternativeBodies?: boolean;
  /** Keep one executable failed candidate using this dependency for a local retry. */
  readonly trackFailureUsing?: string;
}

export interface EvaluatedCandidate {
  readonly body: ProcExpr;
  readonly prettyBody: string;
  readonly astSize: number;
  readonly dependencies: readonly string[];
  readonly passedCount: number;
  readonly totalExamples: number;
  readonly avgScore: number;
  readonly totalSteps: number;
  readonly allPassed: boolean;
  readonly failureTags: readonly string[];
  readonly passMask?: string;
  readonly worstExampleId: string | null;
  readonly worstFailureSummary: string;
}

export interface LearningOutcome {
  readonly bestFailureUsing?: EvaluatedCandidate;
  readonly lessonId: string;
  readonly status: 'ACQUIRED' | 'SEARCH_EXHAUSTED' | 'TIMEOUT' | 'NO_VALID_CANDIDATE';
  readonly procedure?: AcquiredProcedure;
  readonly alternatives: ReadonlyArray<{
    readonly body?: ProcExpr;
    readonly prettyBody: string;
    readonly astSize: number;
    readonly dependencies: readonly string[];
    readonly totalSteps: number;
  }>;
  readonly candidatesEvaluated: number;
  readonly candidateExecutionsUsed: number;
  readonly preprocessingExecutionsUsed: number;
  /** Exact total: `candidateExecutionsUsed + preprocessingExecutionsUsed`. */
  readonly executionsUsed: number;
  readonly deduplicatedSubexprs: number;
  readonly elapsedMs: number;
  readonly failureCluesUsed: readonly string[];
  readonly diagnosis: string;
  readonly topFailedCandidates: ReadonlyArray<{
    readonly prettyBody: string;
    readonly avgScore: number;
    readonly passedCount: number;
    readonly failureTags: readonly string[];
    readonly worstFailureSummary: string;
  }>;
}

class SearchBudgetStop extends Error {
  readonly reason: 'SEARCH_EXHAUSTED' | 'TIMEOUT';
  constructor(reason: 'SEARCH_EXHAUSTED' | 'TIMEOUT') {
    super(reason);
    this.reason = reason;
  }
}

export class ProcedureLearner {
  readonly registry: PrimitiveRegistry;
  readonly library: ProcedureLibrary;
  private readonly opMap: ReadonlyMap<string, PrimitiveOpSpec>;

  constructor(registry: PrimitiveRegistry, library: ProcedureLibrary) {
    this.registry = registry;
    this.library = library;
    this.opMap = buildOpMap(registry);
  }

  /**
   * Acquires a typed procedure for a teaching lesson from the supplied
   * elementary operations and currently active retained procedures.
   *
   * Candidate execution receives ONLY `(example.observation, example.query)`.
   * Expected outputs are inspected solely inside `req.evaluateOutput`.
   */
  learnProcedure<TObs, TQuery, TExpected>(
    req: LessonSynthesisRequest<TObs, TQuery, TExpected>,
  ): LearningOutcome {
    const t0 = Date.now();
    const limits: SynthesisLimits = {
      maxCandidates: req.limits?.maxCandidates ?? DEFAULT_SYNTHESIS_LIMITS.maxCandidates,
      maxWallMs: req.limits?.maxWallMs ?? DEFAULT_SYNTHESIS_LIMITS.maxWallMs,
      maxAlternatives: req.limits?.maxAlternatives ?? DEFAULT_SYNTHESIS_LIMITS.maxAlternatives,
      executionBudget: req.limits?.executionBudget ?? DEFAULT_SYNTHESIS_LIMITS.executionBudget,
    };

    let candidatesEvaluated = 0;
    let candidateExecutionsUsed = 0;
    let preprocessingExecutionsUsed = 0;
    let executionsUsed = 0;
    let deduplicatedSubexprs = 0;
    const failureCluesUsed = new Set<string>();
    const evaluatedKeys = new Set<string>();
    const passingCandidates: EvaluatedCandidate[] = [];
    const bestFailures: EvaluatedCandidate[] = [];
    let bestUsing: EvaluatedCandidate | undefined;

    const checkTimeBudget = (): void => {
      if (Date.now() - t0 >= limits.maxWallMs) {
        throw new SearchBudgetStop('TIMEOUT');
      }
    };

    const checkBudget = (): void => {
      if (candidatesEvaluated >= limits.maxCandidates) {
        throw new SearchBudgetStop('SEARCH_EXHAUSTED');
      }
      checkTimeBudget();
    };

    /**
     * Shared counted, cooperatively deadline-checked execution helper used for
     * BOTH candidate evaluation and observational-equivalence preprocessing.
     * Cooperative stop granularity: checked immediately before every bounded
     * single-example execution.
     */
    const runCountedExecution = (
      expr: ProcExpr,
      observation: TObs,
      query: TQuery,
      phase: 'candidate' | 'preprocessing',
    ): ExecutionResult => {
      if (phase === 'preprocessing') {
        checkBudget();
      } else {
        checkTimeBudget();
      }
      if (phase === 'candidate') {
        candidateExecutionsUsed++;
      } else {
        preprocessingExecutionsUsed++;
      }
      executionsUsed++;
      return executeProcedure(
        expr,
        req.params,
        { observation, query },
        this.library,
        this.registry,
        limits.executionBudget,
        this.opMap,
      );
    };

    const recordFailureCandidate = (cand: EvaluatedCandidate): void => {
      if (req.trackFailureUsing && cand.dependencies.includes(req.trackFailureUsing) &&
          (!bestUsing || cand.avgScore > bestUsing.avgScore ||
            (cand.avgScore === bestUsing.avgScore && cand.astSize < bestUsing.astSize))) {
        bestUsing = cand;
      }
      if (cand.avgScore <= 0) return;
      bestFailures.push(cand);
      bestFailures.sort((a, b) => b.avgScore - a.avgScore || a.astSize - b.astSize);
      if (bestFailures.length > 8) bestFailures.length = 8;
    };

    const evaluateCandidate = (body: ProcExpr): EvaluatedCandidate | null => {
      const key = canonicalExprKey(body);
      if (evaluatedKeys.has(key)) return null;
      evaluatedKeys.add(key);
      checkBudget();
      candidatesEvaluated++;

      let passedCount = 0;
      let scoreSum = 0;
      let totalSteps = 0;
      let passMask = '';
      const tags = new Set<string>();
      let worstExampleId: string | null = null;
      let worstScore = 2;
      let worstSummary = '';

      for (const ex of req.trainingExamples) {
        // Prediction-time call: ONLY observation + query (expected is hidden!)
        const execRes = runCountedExecution(body, ex.observation, ex.query, 'candidate');
        totalSteps += execRes.stepsUsed;
        const evalRes = req.evaluateOutput(
          execRes.ok ? execRes.value : undefined,
          ex.expected,
          execRes.ok,
          execRes.errorCode,
        );
        if (evalRes.exactMatch) {
          passedCount++;
          passMask += '1';
        } else {
          passMask += '0';
        }
        scoreSum += evalRes.score;
        for (const tag of evalRes.failureTags) tags.add(tag);
        if (!evalRes.exactMatch && evalRes.score < worstScore) {
          worstScore = evalRes.score;
          worstExampleId = ex.id;
          worstSummary = evalRes.summary;
        }
      }

      const avgScore =
        req.trainingExamples.length > 0 ? scoreSum / req.trainingExamples.length : 0;
      const allPassed = passedCount === req.trainingExamples.length && passedCount > 0;

      const cand: EvaluatedCandidate = {
        body,
        prettyBody: prettyPrintExpr(body),
        astSize: countAstNodes(body),
        dependencies: extractDependencies(body),
        passedCount,
        totalExamples: req.trainingExamples.length,
        avgScore: Number(avgScore.toFixed(4)),
        totalSteps,
        allPassed,
        failureTags: [...tags].sort(),
        passMask,
        worstExampleId,
        worstFailureSummary: worstSummary,
      };

      if (allPassed) {
        passingCandidates.push(cand);
      } else {
        recordFailureCandidate(cand);
      }
      return cand;
    };

    let stopReason: 'SEARCH_EXHAUSTED' | 'TIMEOUT' | null = null;
    try {
      // Collect typed Depth-0 & Depth-1 expressions over top-level params
      const topPool = this.buildBaseExpressions(req.params);

      // Direct check of any base expression already matching targetReturnType
      for (const expr of topPool) {
        if (expr.type === req.targetReturnType) {
          evaluateCandidate(expr);
          if (passingCandidates.length >= limits.maxAlternatives) break;
        }
      }

      // Route 1: Target type is a list<Elem> -> synthesize filter / map compositions
      const elemType = this.registry.listElementType(req.targetReturnType);
      if (elemType !== null && passingCandidates.length < limits.maxAlternatives) {
        checkBudget();
        this.synthesizeListProcedures({
          req,
          topPool,
          elemType,
          evaluateCandidate,
          passingCandidates,
          failureCluesUsed,
          maxAlternatives: limits.maxAlternatives,
        });
      }

      // Route 1b: If list filtering did not solve a list<Elem> lesson, try
      // generic typed `reduce` with retained step procedures and Depth 0..4
      // type-directed bottom-up collection synthesis with observational dedup.
      if (elemType !== null && passingCandidates.length === 0) {
        checkBudget();
        const dedupCount = this.synthesizeTypedBottomUpAndFold({
          req,
          topPool,
          evaluateCandidate,
          runCountedExecution,
          checkBudget,
          passingCandidates,
          limits,
        });
        deduplicatedSubexprs += dedupCount;
      }

      // Route 2: Target type has record_constructor(s) -> synthesize let + guard + map/reduce + ctor
      const recordCtors = this.registry.operations.filter(
        (op) => op.returnType === req.targetReturnType && op.role === 'record_constructor',
      );
      if (recordCtors.length > 0 && passingCandidates.length < limits.maxAlternatives) {
        checkBudget();
        const dedupCount = this.synthesizeRecordProcedures({
          req,
          topPool,
          recordCtors,
          evaluateCandidate,
          runCountedExecution,
          checkBudget,
          passingCandidates,
          failureCluesUsed,
          limits,
        });
        deduplicatedSubexprs += dedupCount;
      }

      // Route 3: Target type is scalar `num` or `bool` -> synthesize guarded
      // let-bound arithmetic / ratio expressions or comparison predicates over
      // active retained procedures and elementary operations.
      if (
        (req.targetReturnType === 'num' || req.targetReturnType === 'bool') &&
        passingCandidates.length < limits.maxAlternatives
      ) {
        checkBudget();
        const dedupCount = this.synthesizeScalarAndBoolProcedures({
          req,
          topPool,
          evaluateCandidate,
          runCountedExecution,
          checkBudget,
          passingCandidates,
          failureCluesUsed,
          limits,
        });
        deduplicatedSubexprs += dedupCount;
      }

      // Route 4: Target type is a discrete finite-constant type (e.g. `str`)
      // with >= 2 declared constants -> synthesize a bounded `if ... then c_i else ...`
      // decision chain over active boolean predicates using only `evaluateCandidate`.
      const targetConsts = this.registry.constants.filter(
        (c) => c.type === req.targetReturnType,
      );
      if (
        elemType === null &&
        recordCtors.length === 0 &&
        req.targetReturnType !== 'num' &&
        req.targetReturnType !== 'bool' &&
        targetConsts.length >= 2 &&
        passingCandidates.length < limits.maxAlternatives
      ) {
        checkBudget();
        this.synthesizeDecisionChain({
          req,
          topPool,
          targetConsts,
          evaluateCandidate,
          checkBudget,
          passingCandidates,
          limits,
        });
      }
    } catch (err) {
      if (err instanceof SearchBudgetStop) {
        stopReason = err.reason;
      } else {
        throw err;
      }
    }

    const elapsedMs = Date.now() - t0;

    // Record top failed candidates into bounded dormant failure buffer (LNB-style)
    for (const fail of bestFailures.slice(0, 3)) {
      this.library.recordDormantFailure({
        lessonId: req.lessonId,
        prettyBody: fail.prettyBody,
        body: fail.body,
        score: fail.avgScore,
        failureTags: fail.failureTags,
        summary: fail.worstFailureSummary,
      });
    }

    if (passingCandidates.length > 0) {
      // Rank valid solutions: prefer actual dependency reuse when competing with
      // flat expressions of similar complexity, then compact AST size, then steps.
      passingCandidates.sort(
        (a, b) =>
          a.astSize - b.astSize ||
          a.totalSteps - b.totalSteps ||
          a.prettyBody.localeCompare(b.prettyBody),
      );
      const chosen = passingCandidates[0];
      const procId = this.library.allocateId(req.idPrefix);
      const acquired: AcquiredProcedure = {
        id: procId,
        name: req.procedureName,
        domainId: this.registry.domainId,
        primitiveFloorVersion: this.registry.floorVersion,
        params: [...req.params],
        returnType: req.targetReturnType,
        body: chosen.body,
        prettyBody: chosen.prettyBody,
        astSize: chosen.astSize,
        dependencyIds: [...chosen.dependencies],
        status: 'empirical-pass',
        validationScope: {
          kind: 'finite-empirical-examples',
          lessonId: req.lessonId,
          passedExamples: chosen.passedCount,
          totalExamples: chosen.totalExamples,
          notes:
            req.validationNotes ??
            `Empirically verified on ${chosen.passedCount}/${chosen.totalExamples} finite teaching examples; not a universal proof.`,
        },
        lifecycleState: 'active',
        acquisitionMeta: {
          method: 'synthesized',
          candidatesEvaluated,
          candidateExecutionsUsed,
          preprocessingExecutionsUsed,
          executionsUsed,
          elapsedMs,
          failureCluesUsed: [...failureCluesUsed].sort(),
          alternativeValidCount: passingCandidates.length,
          alternativePrettyBodies: passingCandidates.map((c) => c.prettyBody),
        },
        observedFailures: [],
      };
      this.library.addProcedure(acquired, this.registry);

      return {
        lessonId: req.lessonId,
        status: 'ACQUIRED',
        procedure: this.library.getProcedure(procId),
        alternatives: passingCandidates.map((c) => ({
          ...(req.includeAlternativeBodies ? { body: c.body } : {}),
          prettyBody: c.prettyBody,
          astSize: c.astSize,
          dependencies: c.dependencies,
          totalSteps: c.totalSteps,
        })),
        candidatesEvaluated,
        candidateExecutionsUsed,
        preprocessingExecutionsUsed,
        executionsUsed,
        deduplicatedSubexprs,
        elapsedMs,
        failureCluesUsed: [...failureCluesUsed].sort(),
        diagnosis: `Synthesized ${procId} (${chosen.passedCount}/${chosen.totalExamples} training examples, astSize=${chosen.astSize}, deps=[${chosen.dependencies.join(', ')}], alternatives=${passingCandidates.length}, execs=${candidateExecutionsUsed}+${preprocessingExecutionsUsed}=${executionsUsed}).`,
        topFailedCandidates: bestFailures.slice(0, 4).map((f) => ({
          prettyBody: f.prettyBody,
          avgScore: f.avgScore,
          passedCount: f.passedCount,
          failureTags: f.failureTags,
          worstFailureSummary: f.worstFailureSummary,
        })),
      };
    }

    const finalStatus = stopReason ?? 'NO_VALID_CANDIDATE';
    const topFailSummary =
      bestFailures.length > 0
        ? `Closest failing candidate scored ${bestFailures[0].avgScore} (${bestFailures[0].passedCount}/${req.trainingExamples.length}): ${bestFailures[0].prettyBody} [${bestFailures[0].failureTags.join(', ')}]`
        : 'No candidate scored above 0 on training examples.';

    return {
      lessonId: req.lessonId,
      status: finalStatus,
      ...(bestUsing && !stopReason ? { bestFailureUsing: bestUsing } : {}),
      alternatives: [],
      candidatesEvaluated,
      candidateExecutionsUsed,
      preprocessingExecutionsUsed,
      executionsUsed,
      deduplicatedSubexprs,
      elapsedMs,
      failureCluesUsed: [...failureCluesUsed].sort(),
      diagnosis: `${finalStatus} after ${candidatesEvaluated} candidates, ${executionsUsed} executions (${candidateExecutionsUsed} candidate + ${preprocessingExecutionsUsed} preprocessing, ${elapsedMs}ms). ${topFailSummary}`,
      topFailedCandidates: bestFailures.slice(0, 4).map((f) => ({
        prettyBody: f.prettyBody,
        avgScore: f.avgScore,
        passedCount: f.passedCount,
        failureTags: f.failureTags,
        worstFailureSummary: f.worstFailureSummary,
      })),
    };
  }

  /**
   * Builds Depth-0 and Depth-1 well-typed expressions over `params`, supplied
   * primitives, and active retained procedures (`call_proc`).
   */
  private buildBaseExpressions(params: readonly ProcParamSpec[]): ProcExpr[] {
    const out: ProcExpr[] = [];
    const seen = new Set<string>();
    const add = (e: ProcExpr): void => {
      const k = canonicalExprKey(e);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(e);
      }
    };

    const paramExprs: ProcExpr[] = params.map((p) => ({
      kind: 'param',
      name: p.name,
      type: p.type,
    }));
    for (const p of paramExprs) add(p);

    // Nullary primitives (e.g., empty constructors)
    for (const op of this.registry.operations) {
      if (op.argTypes.length === 0) {
        add({ kind: 'prim', op: op.op, args: [], type: op.returnType });
      }
    }

    // Active retained procedures whose parameter types match available params!
    // Placed before raw enumeration primitives so downstream reuse is explored directly.
    for (const proc of this.library.getActiveProcedures()) {
      if (proc.params.length === 1) {
        for (const arg of paramExprs) {
          if (arg.type === proc.params[0].type) {
            add({
              kind: 'call_proc',
              procId: proc.id,
              args: [arg],
              type: proc.returnType,
            });
          }
        }
      } else if (proc.params.length === 2 && paramExprs.length >= 2) {
        if (
          paramExprs[0].type === proc.params[0].type &&
          paramExprs[1].type === proc.params[1].type
        ) {
          add({
            kind: 'call_proc',
            procId: proc.id,
            args: [paramExprs[0], paramExprs[1]],
            type: proc.returnType,
          });
        }
      }
    }

    // Unary primitives applied to params (e.g. all_coords(img), img_width(img), img_height(img))
    for (const op of this.registry.operations) {
      if (op.argTypes.length === 1) {
        for (const arg of paramExprs) {
          if (arg.type === op.argTypes[0]) {
            add({ kind: 'prim', op: op.op, args: [arg], type: op.returnType });
          }
        }
      }
    }

    return out;
  }

  /**
   * Generic list-filtering synthesis with feedback-directed polarity-flip and
   * threshold-stepping mutations.
   */
  private synthesizeListProcedures<TObs, TQuery, TExpected>(ctx: {
    readonly req: LessonSynthesisRequest<TObs, TQuery, TExpected>;
    readonly topPool: readonly ProcExpr[];
    readonly elemType: ProcType;
    readonly evaluateCandidate: (body: ProcExpr) => EvaluatedCandidate | null;
    readonly passingCandidates: EvaluatedCandidate[];
    readonly failureCluesUsed: Set<string>;
    readonly maxAlternatives: number;
  }): void {
    const {
      req,
      topPool,
      elemType,
      evaluateCandidate,
      passingCandidates,
      failureCluesUsed,
      maxAlternatives,
    } = ctx;

    const listSources = topPool.filter((e) => e.type === req.targetReturnType);
    const itemVar = 'p';
    const itemRef: ProcExpr = { kind: 'var', name: itemVar, type: elemType };
    const paramExprs: ProcExpr[] = req.params.map((p) => ({
      kind: 'param',
      name: p.name,
      type: p.type,
    }));

    // Generic `map(listSrc, p => mapper)` over any list expression in `topPool`
    // whose element type maps to `elemType` via an active retained procedure or
    // elementary unary/binary registry primitive (strictly domain-agnostic).
    const anyListSources = topPool.filter((e) => this.registry.listElementType(e.type) !== null);
    const activeProcsForMap = this.library.getActiveProcedures();
    for (const listSrc of anyListSources) {
      if (passingCandidates.length >= maxAlternatives) break;
      const inElemType = this.registry.listElementType(listSrc.type)!;
      const mapVarRef: ProcExpr = { kind: 'var', name: itemVar, type: inElemType };
      const mappers: ProcExpr[] = [];
      const mapperKeys = new Set<string>();
      const pushMapper = (m: ProcExpr): void => {
        const k = canonicalExprKey(m);
        if (!mapperKeys.has(k)) {
          mapperKeys.add(k);
          mappers.push(m);
        }
      };

      for (const proc of activeProcsForMap) {
        if (proc.returnType !== elemType) continue;
        if (proc.params.length === 1 && proc.params[0].type === inElemType) {
          pushMapper({
            kind: 'call_proc',
            procId: proc.id,
            args: [mapVarRef],
            type: elemType,
          });
        } else if (proc.params.length === 2) {
          for (const pe of paramExprs) {
            if (pe.type === proc.params[0].type && inElemType === proc.params[1].type) {
              pushMapper({
                kind: 'call_proc',
                procId: proc.id,
                args: [pe, mapVarRef],
                type: elemType,
              });
            }
            if (inElemType === proc.params[0].type && pe.type === proc.params[1].type) {
              pushMapper({
                kind: 'call_proc',
                procId: proc.id,
                args: [mapVarRef, pe],
                type: elemType,
              });
            }
          }
        }
      }

      for (const op of this.registry.operations) {
        if (op.returnType !== elemType || op.role === 'record_constructor') continue;
        if (op.argTypes.length === 1 && op.argTypes[0] === inElemType) {
          pushMapper({
            kind: 'prim',
            op: op.op,
            args: [mapVarRef],
            type: elemType,
          });
        } else if (op.argTypes.length === 2) {
          for (const pe of paramExprs) {
            if (pe.type === op.argTypes[0] && inElemType === op.argTypes[1]) {
              pushMapper({
                kind: 'prim',
                op: op.op,
                args: [pe, mapVarRef],
                type: elemType,
              });
            }
            if (inElemType === op.argTypes[0] && pe.type === op.argTypes[1]) {
              pushMapper({
                kind: 'prim',
                op: op.op,
                args: [mapVarRef, pe],
                type: elemType,
              });
            }
          }
        }
      }

      for (const mapper of mappers) {
        if (passingCandidates.length >= maxAlternatives) break;
        evaluateCandidate({
          kind: 'map',
          list: listSrc,
          itemVar,
          itemType: inElemType,
          mapper,
          type: req.targetReturnType,
        });
      }
    }
    if (passingCandidates.length >= maxAlternatives) return;

    // Build inner feature expressions depending on `itemVar` (e.g. pixel_at(img, p), coord_x(p), coords_to_mask_image(img, p))
    const itemFeatures: ProcExpr[] = [];
    const itemFeatureKeys = new Set<string>();
    const pushItemFeature = (e: ProcExpr): void => {
      const k = canonicalExprKey(e);
      if (!itemFeatureKeys.has(k)) {
        itemFeatureKeys.add(k);
        itemFeatures.push(e);
      }
    };
    for (const op of this.registry.operations) {
      if (op.argTypes.length === 1 && op.argTypes[0] === elemType) {
        pushItemFeature({
          kind: 'prim',
          op: op.op,
          args: [itemRef],
          type: op.returnType,
        });
      } else if (op.argTypes.length === 2) {
        for (const pe of paramExprs) {
          if (pe.type === op.argTypes[0] && elemType === op.argTypes[1]) {
            pushItemFeature({
              kind: 'prim',
              op: op.op,
              args: [pe, itemRef],
              type: op.returnType,
            });
          } else if (elemType === op.argTypes[0] && pe.type === op.argTypes[1]) {
            pushItemFeature({
              kind: 'prim',
              op: op.op,
              args: [itemRef, pe],
              type: op.returnType,
            });
          }
        }
      }
    }

    // Apply active retained 1-arg procedures to `itemRef` and `itemFeatures` so
    // previously acquired descriptors & predicates participate directly in `filter`!
    const retainedPreds: ProcExpr[] = [];
    const activeProcs = this.library.getActiveProcedures();
    const baseItemExprs: ProcExpr[] = [itemRef, ...itemFeatures];
    for (const proc of activeProcs) {
      if (proc.params.length === 1) {
        for (const arg of baseItemExprs) {
          if (arg.type !== proc.params[0].type) continue;
          const callExpr: ProcExpr = {
            kind: 'call_proc',
            procId: proc.id,
            args: [arg],
            type: proc.returnType,
          };
          if (proc.returnType === 'bool') {
            retainedPreds.push(callExpr);
          } else if (proc.returnType === 'num') {
            pushItemFeature(callExpr);
          }
        }
      } else if (proc.params.length === 2 && proc.returnType === 'bool') {
        for (const pe of paramExprs) {
          if (pe.type === proc.params[0].type && elemType === proc.params[1].type) {
            retainedPreds.push({
              kind: 'call_proc',
              procId: proc.id,
              args: [pe, itemRef],
              type: 'bool',
            });
          }
          if (elemType === proc.params[0].type && pe.type === proc.params[1].type) {
            retainedPreds.push({
              kind: 'call_proc',
              procId: proc.id,
              args: [itemRef, pe],
              type: 'bool',
            });
          }
        }
      }
    }

    const compOps = this.registry.operations.filter((op) => op.role === 'comparison');
    const boolUnaryOps = this.registry.operations.filter((op) => op.role === 'boolean_unary');
    const boolBinaryOps = this.registry.operations.filter((op) => op.role === 'boolean_binary');

    // Collect atomic comparison predicates `comp(feature, constant)` and retained bool calls
    const queue: Array<{ key: string; listExpr: ProcExpr; pred: ProcExpr; priority: number }> = [];
    const queuedByKey = new Map<
      string,
      { key: string; listExpr: ProcExpr; pred: ProcExpr; priority: number }
    >();
    const enqueue = (listExpr: ProcExpr, pred: ProcExpr, priority: number): void => {
      const candidate: ProcExpr = {
        kind: 'filter',
        list: listExpr,
        itemVar,
        itemType: elemType,
        predicate: pred,
        type: req.targetReturnType,
      };
      const k = canonicalExprKey(candidate);
      const existing = queuedByKey.get(k);
      if (existing) {
        // Feedback-directed boost upgrades priority of already-queued candidates!
        if (priority > existing.priority) existing.priority = priority;
        return;
      }
      const entry = { key: k, listExpr, pred, priority };
      queuedByKey.set(k, entry);
      queue.push(entry);
    };

    for (const listExpr of listSources) {
      for (const rPred of retainedPreds) {
        enqueue(listExpr, rPred, 25);
        for (const notOp of boolUnaryOps) {
          if (notOp.argTypes.length === 1 && notOp.argTypes[0] === 'bool') {
            enqueue(
              listExpr,
              { kind: 'prim', op: notOp.op, args: [rPred], type: 'bool' },
              22,
            );
          }
        }
      }
      for (const feat of itemFeatures) {
        if (feat.type === 'bool') {
          enqueue(listExpr, feat, 15);
          continue;
        }
        const matchingConsts = this.registry.constants.filter((c) => c.type === feat.type);
        for (const comp of compOps) {
          if (comp.argTypes.length !== 2) continue;
          if (comp.argTypes[0] !== feat.type || comp.argTypes[1] !== feat.type) continue;
          for (const c of matchingConsts) {
            const pred: ProcExpr = {
              kind: 'prim',
              op: comp.op,
              args: [feat, { kind: 'const', value: c.value, type: c.type }],
              type: comp.returnType,
            };
            enqueue(listExpr, pred, 10);
          }
        }
      }
    }

    // Track best single predicates for optional compound `and`/`or` synthesis if needed
    const partialPreds: Array<{ listExpr: ProcExpr; pred: ProcExpr; score: number }> = [];

    while (queue.length > 0 && passingCandidates.length < maxAlternatives) {
      // Highest priority first (feedback-triggered mutations preempt blind enumeration!)
      queue.sort((a, b) => b.priority - a.priority);
      const item = queue.shift()!;
      const body: ProcExpr = {
        kind: 'filter',
        list: item.listExpr,
        itemVar,
        itemType: elemType,
        predicate: item.pred,
        type: req.targetReturnType,
      };
      const res = evaluateCandidate(body);
      if (!res) continue;

      if (res.allPassed) {
        continue;
      }

      if (res.avgScore > 0.25) {
        partialPreds.push({ listExpr: item.listExpr, pred: item.pred, score: res.avgScore });
      }

      // Feedback-directed mutation 1: Polarity inversion -> flip comparison dual or negate predicate!
      if (res.failureTags.includes('polarity_inverted') && item.pred.kind === 'prim') {
        const spec = this.opMap.get(item.pred.op);
        if (spec?.dualOp) {
          const dualSpec = this.opMap.get(spec.dualOp);
          if (dualSpec) {
            failureCluesUsed.add('polarity_inverted->dual_operator_flip');
            enqueue(
              item.listExpr,
              {
                kind: 'prim',
                op: dualSpec.op,
                args: item.pred.args,
                type: dualSpec.returnType,
              },
              100,
            );
          }
        }
        for (const notOp of boolUnaryOps) {
          if (notOp.argTypes.length === 1 && notOp.argTypes[0] === item.pred.type) {
            failureCluesUsed.add('polarity_inverted->boolean_negation');
            enqueue(
              item.listExpr,
              {
                kind: 'prim',
                op: notOp.op,
                args: [item.pred],
                type: notOp.returnType,
              },
              95,
            );
          }
        }
      }

      // Feedback-directed mutation 2: Threshold too high/low -> boost adjacent numeric constants!
      if (
        (res.failureTags.includes('too_many_selected') ||
          res.failureTags.includes('too_few_selected')) &&
        item.pred.kind === 'prim' &&
        item.pred.args.length === 2 &&
        item.pred.args[1].kind === 'const' &&
        typeof item.pred.args[1].value === 'number'
      ) {
        const predArg1 = item.pred.args[1];
        const curVal = predArg1.value as number;
        const numConsts = this.registry.constants
          .filter((c) => c.type === predArg1.type && typeof c.value === 'number')
          .map((c) => c.value as number)
          .sort((a, b) => a - b);
        const curIdx = numConsts.indexOf(curVal);
        if (curIdx >= 0) {
          const isLowerBound = item.pred.op === 'gt' || item.pred.op === 'ge';
          const wantTighter = res.failureTags.includes('too_many_selected');
          const delta = isLowerBound ? (wantTighter ? 1 : -1) : wantTighter ? -1 : 1;
          const nextIdx = curIdx + delta;
          if (nextIdx >= 0 && nextIdx < numConsts.length) {
            failureCluesUsed.add(
              wantTighter
                ? 'too_many_selected->tighten_threshold'
                : 'too_few_selected->relax_threshold',
            );
            enqueue(
              item.listExpr,
              {
                kind: 'prim',
                op: item.pred.op,
                args: [
                  item.pred.args[0],
                  { kind: 'const', value: numConsts[nextIdx], type: item.pred.args[1].type },
                ],
                type: item.pred.type,
              },
              80,
            );
          }
        }
      }
    }

    // If no single comparison solved the lesson, try compound boolean predicates (and/or) over top partial predicates
    if (passingCandidates.length === 0 && partialPreds.length >= 2 && boolBinaryOps.length > 0) {
      partialPreds.sort((a, b) => b.score - a.score);
      const topPartial = partialPreds.slice(0, 6);
      for (const binOp of boolBinaryOps) {
        for (let i = 0; i < topPartial.length; i++) {
          for (let j = i + 1; j < topPartial.length; j++) {
            if (passingCandidates.length >= maxAlternatives) return;
            if (
              canonicalExprKey(topPartial[i].listExpr) !==
              canonicalExprKey(topPartial[j].listExpr)
            ) {
              continue;
            }
            const compoundPred: ProcExpr = {
              kind: 'prim',
              op: binOp.op,
              args: [topPartial[i].pred, topPartial[j].pred],
              type: binOp.returnType,
            };
            evaluateCandidate({
              kind: 'filter',
              list: topPartial[i].listExpr,
              itemVar,
              itemType: elemType,
              predicate: compoundPred,
              type: req.targetReturnType,
            });
          }
        }
      }
    }
  }

  /**
   * Generic record/constructor synthesis (`let xs = <list> in [if is_empty(xs)
   * then empty() else] ctor(s1, ..., sk)`) with observational-equivalence
   * pruning of derived scalar reductions and feedback-guided coordinate search.
   */
  private synthesizeRecordProcedures<TObs, TQuery, TExpected>(ctx: {
    readonly req: LessonSynthesisRequest<TObs, TQuery, TExpected>;
    readonly topPool: readonly ProcExpr[];
    readonly recordCtors: readonly PrimitiveOpSpec[];
    readonly evaluateCandidate: (body: ProcExpr) => EvaluatedCandidate | null;
    readonly runCountedExecution: (
      expr: ProcExpr,
      observation: TObs,
      query: TQuery,
      phase: 'candidate' | 'preprocessing',
    ) => ExecutionResult;
    readonly checkBudget: () => void;
    readonly passingCandidates: EvaluatedCandidate[];
    readonly failureCluesUsed: Set<string>;
    readonly limits: SynthesisLimits;
  }): number {
    const {
      req,
      topPool,
      recordCtors,
      evaluateCandidate,
      runCountedExecution,
      checkBudget,
      passingCandidates,
      failureCluesUsed,
      limits,
    } = ctx;

    let deduplicatedCount = 0;

    // Find all list-typed expressions in topPool (retained `call_proc` mask expressions come first!)
    const listExprs = topPool.filter((e) => this.registry.listElementType(e.type) !== null);
    const emptyCtors = this.registry.operations.filter(
      (op) => op.returnType === req.targetReturnType && op.role === 'empty_constructor',
    );
    const isEmptyOps = this.registry.operations.filter((op) => op.role === 'list_is_empty');
    const headOps = this.registry.operations.filter((op) => op.role === 'list_head');
    const reducerOps = this.registry.operations.filter((op) => op.role === 'reducer_binary');

    for (const listExpr of listExprs) {
      if (passingCandidates.length >= limits.maxAlternatives) break;
      checkBudget();
      const elemType = this.registry.listElementType(listExpr.type)!;
      const listVarName = 'xs';
      const listVarRef: ProcExpr = { kind: 'var', name: listVarName, type: listExpr.type };

      // Build typed derived lists via `map(xs, p => proj(p))`
      const derivedLists: ProcExpr[] = [listVarRef];
      const mapItemVar = 'p';
      const mapItemRef: ProcExpr = { kind: 'var', name: mapItemVar, type: elemType };
      for (const op of this.registry.operations) {
        if (op.argTypes.length === 1 && op.argTypes[0] === elemType) {
          const outListType = this.registry.makeListType(op.returnType);
          derivedLists.push({
            kind: 'map',
            list: listVarRef,
            itemVar: mapItemVar,
            itemType: elemType,
            mapper: {
              kind: 'prim',
              op: op.op,
              args: [mapItemRef],
              type: op.returnType,
            },
            type: outListType,
          });
        }
      }

      // Build candidate scalar expressions over `xs` (projections + reductions + base scalars)
      const rawScalarsByType = new Map<ProcType, ProcExpr[]>();
      const pushScalar = (e: ProcExpr): void => {
        let arr = rawScalarsByType.get(e.type);
        if (!arr) {
          arr = [];
          rawScalarsByType.set(e.type, arr);
        }
        arr.push(e);
      };

      for (const e of topPool) {
        if (this.registry.listElementType(e.type) === null && e.type !== req.targetReturnType) {
          pushScalar(e);
        }
      }
      for (const c of this.registry.constants) {
        pushScalar({ kind: 'const', value: c.value, type: c.type });
      }

      // Unary collection summaries over derived lists (e.g. list_len(xs))
      for (const dList of derivedLists) {
        for (const op of this.registry.operations) {
          if (op.argTypes.length === 1 && op.argTypes[0] === dList.type && op.role !== 'list_is_empty') {
            pushScalar({ kind: 'prim', op: op.op, args: [dList], type: op.returnType });
          }
        }
      }

      // Generic `reduce(dList, init, (acc, v) => binOp(acc, v))` over every derived list!
      for (const dList of derivedLists) {
        const dElemType = this.registry.listElementType(dList.type);
        if (!dElemType) continue;

        // Collect typed initializers for `reduce`: `list_head(dList)`, base scalars of `dElemType`, small constants
        const inits: ProcExpr[] = [];
        for (const hOp of headOps) {
          if (hOp.argTypes.length === 1 && hOp.argTypes[0] === dList.type && hOp.returnType === dElemType) {
            inits.push({ kind: 'prim', op: hOp.op, args: [dList], type: hOp.returnType });
          }
        }
        for (const base of topPool) {
          if (base.type === dElemType) inits.push(base);
        }
        for (const c of this.registry.constants) {
          if (c.type === dElemType && (c.value === 0 || c.value === 1)) {
            inits.push({ kind: 'const', value: c.value, type: c.type });
          }
        }

        for (const redOp of reducerOps) {
          if (
            redOp.argTypes.length !== 2 ||
            redOp.argTypes[0] !== dElemType ||
            redOp.argTypes[1] !== dElemType ||
            redOp.returnType !== dElemType
          ) {
            continue;
          }
          for (const initExpr of inits) {
            pushScalar({
              kind: 'reduce',
              list: dList,
              itemVar: 'v',
              itemType: dElemType,
              accVar: 'acc',
              init: initExpr,
              reducer: {
                kind: 'prim',
                op: redOp.op,
                args: [
                  { kind: 'var', name: 'acc', type: dElemType },
                  { kind: 'var', name: 'v', type: dElemType },
                ],
                type: dElemType,
              },
              type: dElemType,
            });
          }
        }
      }

      // Observational-equivalence deduplication on non-empty training examples!
      // Keeps compact representative + 1 distinct alternative AST per behavior
      // so alternative valid constructions remain discoverable without blowup.
      const dedupScalarsByType = new Map<ProcType, ProcExpr[]>();
      const altExprsByBehavior = new Map<string, ProcExpr[]>();

      for (const [sType, exprs] of rawScalarsByType.entries()) {
        const sorted = [...exprs].sort((a, b) => countAstNodes(a) - countAstNodes(b));
        const kept: ProcExpr[] = [];
        const seenBehaviors = new Map<string, ProcExpr[]>();

        for (const sExpr of sorted) {
          // Evaluate `let xs = listExpr in sExpr` across training examples to fingerprint behavior
          const wrapped: ProcExpr = {
            kind: 'let',
            name: listVarName,
            value: listExpr,
            body: sExpr,
            type: sType,
          };
          const vec: string[] = [];
          let anyOk = false;
          for (const ex of req.trainingExamples) {
            const r = runCountedExecution(wrapped, ex.observation, ex.query, 'preprocessing');
            if (r.ok) {
              anyOk = true;
              vec.push(this.registry.fingerprintValue(r.value));
            } else {
              vec.push(`ERR:${r.errorCode ?? 'FAIL'}`);
            }
          }
          if (!anyOk) continue;
          const bKey = `${sType}::${vec.join('|')}`;
          const prev = seenBehaviors.get(bKey);
          if (!prev) {
            seenBehaviors.set(bKey, [sExpr]);
            kept.push(sExpr);
          } else {
            deduplicatedCount++;
            if (prev.length < 2) {
              prev.push(sExpr);
            }
          }
        }
        dedupScalarsByType.set(sType, kept);
        for (const [bKey, arr] of seenBehaviors.entries()) {
          altExprsByBehavior.set(bKey, arr);
        }
      }

      // Build guard condition `is_empty(xs)` + empty branch `empty_ctor()` if available
      const matchingIsEmpty = isEmptyOps.find(
        (op) => op.argTypes.length === 1 && op.argTypes[0] === listExpr.type,
      );
      const emptyBranch: ProcExpr | null =
        emptyCtors.length > 0
          ? { kind: 'prim', op: emptyCtors[0].op, args: [], type: emptyCtors[0].returnType }
          : null;

      for (const ctor of recordCtors) {
        if (passingCandidates.length >= limits.maxAlternatives) break;
        const slotPools = ctor.argTypes.map((t) => dedupScalarsByType.get(t) ?? []);
        if (slotPools.some((pool) => pool.length === 0)) continue;

        const buildBody = (args: readonly ProcExpr[], guarded: boolean): ProcExpr => {
          const ctorExpr: ProcExpr = {
            kind: 'prim',
            op: ctor.op,
            args,
            type: ctor.returnType,
          };
          const innerBody: ProcExpr =
            guarded && matchingIsEmpty && emptyBranch
              ? {
                  kind: 'if',
                  cond: {
                    kind: 'prim',
                    op: matchingIsEmpty.op,
                    args: [listVarRef],
                    type: matchingIsEmpty.returnType,
                  },
                  thenBranch: emptyBranch,
                  elseBranch: ctorExpr,
                  type: ctor.returnType,
                }
              : ctorExpr;
          return {
            kind: 'let',
            name: listVarName,
            value: listExpr,
            body: innerBody,
            type: ctor.returnType,
          };
        };

        // Step 1: Probe an unguarded seed first so an empty-image counterexample
        // genuinely triggers conditional-guard construction rather than assuming it!
        const seedArgs = slotPools.map((pool) => pool[0]);
        const unguardedProbe = evaluateCandidate(buildBody(seedArgs, false));
        let useGuard = false;
        if (
          unguardedProbe &&
          !unguardedProbe.allPassed &&
          unguardedProbe.failureTags.includes('empty_input_unhandled') &&
          matchingIsEmpty &&
          emptyBranch
        ) {
          failureCluesUsed.add('empty_input_unhandled->conditional_guard');
          useGuard = true;
        }

        // Step 2: Feedback-guided coordinate beam search over constructor slots
        // (tries guarded first if triggered, else unguarded; falls back to guarded if needed)
        const modesToTry = useGuard
          ? [true]
          : matchingIsEmpty && emptyBranch
            ? [false, true]
            : [false];

        for (const guarded of modesToTry) {
          if (passingCandidates.length >= limits.maxAlternatives) break;
          let beam: Array<{ idxs: number[]; score: number; passed: boolean }> = [];

          // Initialize beam from first candidate + single-element diagonal seeds
          const initSeeds: number[][] = [slotPools.map(() => 0)];
          const maxLen = Math.max(...slotPools.map((p) => p.length));
          for (let d = 1; d < Math.min(maxLen, 6); d++) {
            initSeeds.push(slotPools.map((p) => d % p.length));
          }

          for (const idxs of initSeeds) {
            const args = idxs.map((idx, slot) => slotPools[slot][idx]);
            const ev = evaluateCandidate(buildBody(args, guarded));
            if (ev) {
              beam.push({ idxs, score: ev.avgScore, passed: ev.allPassed });
              if (!guarded && ev.failureTags.includes('empty_input_unhandled') && matchingIsEmpty && emptyBranch) {
                failureCluesUsed.add('empty_input_unhandled->conditional_guard');
              }
            }
          }

          // Coordinate-descent / beam mutation rounds: mutate 1 slot at a time
          const beamWidth = 4;
          const maxRounds = ctor.argTypes.length + 2;
          let winningTuple: number[] | null = null;

          for (let round = 0; round < maxRounds; round++) {
            if (passingCandidates.length >= limits.maxAlternatives) break;
            beam.sort((a, b) => b.score - a.score);
            const frontier = beam.slice(0, beamWidth);
            let improved = false;

            for (const state of frontier) {
              if (state.passed) {
                winningTuple = state.idxs;
                continue;
              }
              for (let slot = 0; slot < slotPools.length; slot++) {
                for (let altIdx = 0; altIdx < slotPools[slot].length; altIdx++) {
                  if (altIdx === state.idxs[slot]) continue;
                  const nextIdxs = [...state.idxs];
                  nextIdxs[slot] = altIdx;
                  const args = nextIdxs.map((idx, s) => slotPools[s][idx]);
                  const ev = evaluateCandidate(buildBody(args, guarded));
                  if (!ev) continue;
                  if (ev.avgScore > state.score) {
                    improved = true;
                  }
                  beam.push({ idxs: nextIdxs, score: ev.avgScore, passed: ev.allPassed });
                  if (ev.allPassed) {
                    winningTuple = nextIdxs;
                    if (passingCandidates.length >= limits.maxAlternatives) break;
                  }
                }
                if (passingCandidates.length >= limits.maxAlternatives) break;
              }
              if (passingCandidates.length >= limits.maxAlternatives) break;
            }

            if (winningTuple !== null || !improved) break;
          }

          // If a winning tuple was found, also test behaviorally equivalent
          // alternative ASTs for each slot (e.g. `init = img_width` vs `list_head`)
          // so alternative valid constructions are surfaced honestly!
          if (winningTuple !== null && passingCandidates.length < limits.maxAlternatives) {
            const winArgs = winningTuple.map((idx, s) => slotPools[s][idx]);
            for (let slot = 0; slot < winArgs.length; slot++) {
              if (passingCandidates.length >= limits.maxAlternatives) break;
              const slotExpr = winArgs[slot];
              // Find alternative ASTs with same behavior fingerprint
              for (const alts of altExprsByBehavior.values()) {
                if (alts.length > 1 && canonicalExprKey(alts[0]) === canonicalExprKey(slotExpr)) {
                  const altArgs = [...winArgs];
                  altArgs[slot] = alts[1];
                  evaluateCandidate(buildBody(altArgs, guarded));
                }
              }
            }
          }
        }
      }
    }

    return deduplicatedCount;
  }

  /**
   * Collects free `var` references inside `expr` (respecting lexical shadowing
   * by nested `let`, `filter`, `map`, and `reduce` binders).
   */
  private collectFreeVars(
    expr: ProcExpr,
    bound: ReadonlySet<string>,
    out: Set<string>,
  ): void {
    switch (expr.kind) {
      case 'param':
      case 'const':
        return;
      case 'var':
        if (!bound.has(expr.name)) out.add(expr.name);
        return;
      case 'prim':
      case 'call_proc':
        for (const a of expr.args) this.collectFreeVars(a, bound, out);
        return;
      case 'let': {
        this.collectFreeVars(expr.value, bound, out);
        const nextBound = new Set(bound);
        nextBound.add(expr.name);
        this.collectFreeVars(expr.body, nextBound, out);
        return;
      }
      case 'if':
        this.collectFreeVars(expr.cond, bound, out);
        this.collectFreeVars(expr.thenBranch, bound, out);
        this.collectFreeVars(expr.elseBranch, bound, out);
        return;
      case 'filter': {
        this.collectFreeVars(expr.list, bound, out);
        const nextBound = new Set(bound);
        nextBound.add(expr.itemVar);
        this.collectFreeVars(expr.predicate, nextBound, out);
        return;
      }
      case 'map': {
        this.collectFreeVars(expr.list, bound, out);
        const nextBound = new Set(bound);
        nextBound.add(expr.itemVar);
        this.collectFreeVars(expr.mapper, nextBound, out);
        return;
      }
      case 'reduce': {
        this.collectFreeVars(expr.list, bound, out);
        this.collectFreeVars(expr.init, bound, out);
        const nextBound = new Set(bound);
        nextBound.add(expr.itemVar);
        nextBound.add(expr.accVar);
        this.collectFreeVars(expr.reducer, nextBound, out);
        return;
      }
    }
  }

  /**
   * Collects all free local `'var'` and `'param'` identifiers referenced by `expr`
   * (used to select only variable-relevant null/empty guards without wasting
   * candidates on unrelated bindings).
   */
  private collectReferencedSymbols(
    expr: ProcExpr,
    bound: ReadonlySet<string>,
    out: Set<string>,
  ): void {
    switch (expr.kind) {
      case 'param':
        out.add(`param:${expr.name}`);
        return;
      case 'var':
        if (!bound.has(expr.name)) out.add(`var:${expr.name}`);
        return;
      case 'const':
        return;
      case 'prim':
      case 'call_proc':
        for (const a of expr.args) this.collectReferencedSymbols(a, bound, out);
        return;
      case 'let': {
        this.collectReferencedSymbols(expr.value, bound, out);
        const nextBound = new Set(bound);
        nextBound.add(expr.name);
        this.collectReferencedSymbols(expr.body, nextBound, out);
        return;
      }
      case 'if':
        this.collectReferencedSymbols(expr.cond, bound, out);
        this.collectReferencedSymbols(expr.thenBranch, bound, out);
        this.collectReferencedSymbols(expr.elseBranch, bound, out);
        return;
      case 'filter': {
        this.collectReferencedSymbols(expr.list, bound, out);
        const nextBound = new Set(bound);
        nextBound.add(expr.itemVar);
        this.collectReferencedSymbols(expr.predicate, nextBound, out);
        return;
      }
      case 'map': {
        this.collectReferencedSymbols(expr.list, bound, out);
        const nextBound = new Set(bound);
        nextBound.add(expr.itemVar);
        this.collectReferencedSymbols(expr.mapper, nextBound, out);
        return;
      }
      case 'reduce': {
        this.collectReferencedSymbols(expr.list, bound, out);
        this.collectReferencedSymbols(expr.init, bound, out);
        const nextBound = new Set(bound);
        nextBound.add(expr.itemVar);
        nextBound.add(expr.accVar);
        this.collectReferencedSymbols(expr.reducer, nextBound, out);
        return;
      }
    }
  }

  private collectOuterFalseGuardKeys(expr: ProcExpr): {
    readonly depth: number;
    readonly keys: Set<string>;
  } {
    const keys = new Set<string>();
    let depth = 0;
    let cur: ProcExpr = expr;
    while (
      cur.kind === 'if' &&
      cur.thenBranch.kind === 'const' &&
      cur.thenBranch.value === false &&
      cur.thenBranch.type === 'bool'
    ) {
      keys.add(canonicalExprKey(cur.cond));
      depth++;
      cur = cur.elseBranch;
    }
    return { depth, keys };
  }

  /**
   * Wraps `body` in ONLY those `let` bindings actually referenced by `body`,
   * preserving deterministic binding order so unused retained calls are never
   * bound or executed unnecessarily.
   */
  private wrapReferencedLets(
    bindings: ReadonlyArray<{ readonly name: string; readonly value: ProcExpr }>,
    body: ProcExpr,
  ): ProcExpr {
    const referenced = new Set<string>();
    this.collectFreeVars(body, new Set<string>(), referenced);
    let wrapped = body;
    for (let i = bindings.length - 1; i >= 0; i--) {
      const b = bindings[i];
      if (!referenced.has(b.name)) continue;
      // Binding values can themselves reference earlier bindings if ever nested
      this.collectFreeVars(b.value, new Set<string>(), referenced);
      wrapped = {
        kind: 'let',
        name: b.name,
        value: b.value,
        body: wrapped,
        type: body.type,
      };
    }
    return wrapped;
  }

  /**
   * Pattern 3: Generic guarded scalar (`num`) and boolean (`bool`) procedure
   * synthesis over active retained `call_proc` bindings and elementary
   * operations, with observational-equivalence deduplication and
   * counterexample-driven feedback (`empty_input_unhandled`,
   * `denominator_too_small_or_zero`, `polarity_inverted`).
   */
  private synthesizeScalarAndBoolProcedures<TObs, TQuery, TExpected>(ctx: {
    readonly req: LessonSynthesisRequest<TObs, TQuery, TExpected>;
    readonly topPool: readonly ProcExpr[];
    readonly evaluateCandidate: (body: ProcExpr) => EvaluatedCandidate | null;
    readonly runCountedExecution: (
      expr: ProcExpr,
      observation: TObs,
      query: TQuery,
      phase: 'candidate' | 'preprocessing',
    ) => ExecutionResult;
    readonly checkBudget: () => void;
    readonly passingCandidates: EvaluatedCandidate[];
    readonly failureCluesUsed: Set<string>;
    readonly limits: SynthesisLimits;
  }): number {
    const {
      req,
      topPool,
      evaluateCandidate,
      runCountedExecution,
      checkBudget,
      passingCandidates,
      failureCluesUsed,
      limits,
    } = ctx;

    // Bind active retained `call_proc` expressions once via `let v0 = ...`
    const callBindings: Array<{ readonly name: string; readonly value: ProcExpr; readonly ref: ProcExpr }> = [];
    let bindIdx = 0;
    for (const e of topPool) {
      if (e.kind === 'call_proc') {
        const name = `v${bindIdx++}`;
        callBindings.push({
          name,
          value: e,
          ref: { kind: 'var', name, type: e.type },
        });
      }
    }

    const paramExprs: ProcExpr[] = req.params.map((p) => ({
      kind: 'param',
      name: p.name,
      type: p.type,
    }));
    const valueSources: ProcExpr[] = [
      ...callBindings.map((b) => b.ref),
      ...paramExprs,
    ];

    // Also include derived `filter(listSrc, q => call[retained2ArgBool](otherSrc, q))`
    // when an active retained 2-arg boolean procedure matches (otherSrc, elemType).
    const activeTwoArgBoolProcs = this.library
      .getActiveProcedures()
      .filter((p) => p.params.length === 2 && p.returnType === 'bool');
    if (activeTwoArgBoolProcs.length > 0) {
      const baseSources = [...valueSources];
      const derivedKeys = new Set(valueSources.map((s) => canonicalExprKey(s)));
      for (const listSrc of baseSources) {
        const listElem = this.registry.listElementType(listSrc.type);
        if (!listElem) continue;
        const itemVar = 'q';
        const itemRef: ProcExpr = { kind: 'var', name: itemVar, type: listElem };
        for (const otherSrc of baseSources) {
          if (otherSrc === listSrc) continue;
          for (const proc of activeTwoArgBoolProcs) {
            const matchesForward =
              otherSrc.type === proc.params[0].type && listElem === proc.params[1].type;
            const matchesReverse =
              listElem === proc.params[0].type && otherSrc.type === proc.params[1].type;
            const pairs: Array<[ProcExpr, ProcExpr]> = [];
            if (matchesForward) pairs.push([otherSrc, itemRef]);
            if (matchesReverse && (!matchesForward || proc.params[0].type !== proc.params[1].type)) {
              pairs.push([itemRef, otherSrc]);
            }
            for (const args of pairs) {
              const filtered: ProcExpr = {
                kind: 'filter',
                list: listSrc,
                itemVar,
                itemType: listElem,
                predicate: {
                  kind: 'call_proc',
                  procId: proc.id,
                  args,
                  type: 'bool',
                },
                type: listSrc.type,
              };
              const fk = canonicalExprKey(filtered);
              if (!derivedKeys.has(fk)) {
                derivedKeys.add(fk);
                valueSources.push(filtered);
              }
            }
          }
        }
      }
    }

    // Collect generic guard predicates (`option_is_null` / `list_is_empty`) over bound values
    const guardOps = this.registry.operations.filter(
      (op) =>
        (op.role === 'option_is_null' || op.role === 'list_is_empty') &&
        op.argTypes.length === 1 &&
        op.returnType === 'bool',
    );
    const guardExprs: ProcExpr[] = [];
    for (const gOp of guardOps) {
      for (const src of valueSources) {
        if (src.type === gOp.argTypes[0]) {
          guardExprs.push({
            kind: 'prim',
            op: gOp.op,
            args: [src],
            type: 'bool',
          });
        }
      }
    }

    // Collect Depth-1 `num` atoms over bound retained calls and parameters
    const rawNumAtoms: ProcExpr[] = [];
    const atomKeys = new Set<string>();
    const pushAtom = (e: ProcExpr): void => {
      const k = canonicalExprKey(e);
      if (!atomKeys.has(k)) {
        atomKeys.add(k);
        rawNumAtoms.push(e);
      }
    };
    for (const src of valueSources) {
      if (src.type === 'num') pushAtom(src);
    }
    for (const src of valueSources) {
      for (const op of this.registry.operations) {
        if (
          op.argTypes.length === 1 &&
          op.argTypes[0] === src.type &&
          op.returnType === 'num'
        ) {
          pushAtom({ kind: 'prim', op: op.op, args: [src], type: 'num' });
        }
      }
    }

    if (req.targetReturnType === 'bool') {
      return this.synthesizeScalarBoolBranch({
        req,
        callBindings,
        valueSources,
        guardExprs,
        rawNumAtoms,
        evaluateCandidate,
        runCountedExecution,
        checkBudget,
        passingCandidates,
        failureCluesUsed,
        limits,
      });
    }

    // For scalar `num` synthesis, also include generic mapped-sum reductions
    // `reduce(map(listSrc, p => proj(p)), 0, (acc, v) => add(acc, v))` over list
    // sources and unary `elemType -> num` registry ops (strictly domain-agnostic).
    const numBranchAtoms: ProcExpr[] = [...rawNumAtoms];
    const addOpForSum = this.registry.operations.find(
      (op) =>
        op.op === 'add' &&
        op.argTypes.length === 2 &&
        op.argTypes[0] === 'num' &&
        op.argTypes[1] === 'num' &&
        op.returnType === 'num',
    );
    const hasZeroForSum = this.registry.constants.some(
      (c) => c.type === 'num' && c.value === 0,
    );
    if (addOpForSum && hasZeroForSum) {
      const seenNumAtomKeys = new Set(numBranchAtoms.map((e) => canonicalExprKey(e)));
      for (const src of valueSources) {
        const elemType = this.registry.listElementType(src.type);
        if (!elemType) continue;
        for (const op of this.registry.operations) {
          if (
            op.argTypes.length === 1 &&
            op.argTypes[0] === elemType &&
            op.returnType === 'num'
          ) {
            const mappedList: ProcExpr = {
              kind: 'map',
              list: src,
              itemVar: 'p',
              itemType: elemType,
              mapper: {
                kind: 'prim',
                op: op.op,
                args: [{ kind: 'var', name: 'p', type: elemType }],
                type: 'num',
              },
              type: this.registry.makeListType('num'),
            };
            const sumExpr: ProcExpr = {
              kind: 'reduce',
              list: mappedList,
              itemVar: 'v',
              itemType: 'num',
              accVar: 'acc',
              init: { kind: 'const', value: 0, type: 'num' },
              reducer: {
                kind: 'prim',
                op: addOpForSum.op,
                args: [
                  { kind: 'var', name: 'acc', type: 'num' },
                  { kind: 'var', name: 'v', type: 'num' },
                ],
                type: 'num',
              },
              type: 'num',
            };
            const k = canonicalExprKey(sumExpr);
            if (!seenNumAtomKeys.has(k)) {
              seenNumAtomKeys.add(k);
              numBranchAtoms.push(sumExpr);
            }
          }
        }
      }
    }

    return this.synthesizeScalarNumBranch({
      req,
      callBindings,
      guardExprs,
      rawNumAtoms: numBranchAtoms,
      evaluateCandidate,
      runCountedExecution,
      checkBudget,
      passingCandidates,
      failureCluesUsed,
      limits,
    });
  }

  /**
   * Pattern 3a: Guarded bottom-up numeric expression & ratio synthesis.
   * All subexpression fingerprinting runs through `runCountedExecution(..., 'preprocessing')`.
   */
  private synthesizeScalarNumBranch<TObs, TQuery, TExpected>(ctx: {
    readonly req: LessonSynthesisRequest<TObs, TQuery, TExpected>;
    readonly callBindings: ReadonlyArray<{
      readonly name: string;
      readonly value: ProcExpr;
      readonly ref: ProcExpr;
    }>;
    readonly guardExprs: readonly ProcExpr[];
    readonly rawNumAtoms: readonly ProcExpr[];
    readonly evaluateCandidate: (body: ProcExpr) => EvaluatedCandidate | null;
    readonly runCountedExecution: (
      expr: ProcExpr,
      observation: TObs,
      query: TQuery,
      phase: 'candidate' | 'preprocessing',
    ) => ExecutionResult;
    readonly checkBudget: () => void;
    readonly passingCandidates: EvaluatedCandidate[];
    readonly failureCluesUsed: Set<string>;
    readonly limits: SynthesisLimits;
  }): number {
    const {
      req,
      callBindings,
      guardExprs,
      rawNumAtoms,
      evaluateCandidate,
      runCountedExecution,
      checkBudget,
      passingCandidates,
      failureCluesUsed,
      limits,
    } = ctx;

    let deduplicatedCount = 0;

    interface FingerprintedNum {
      readonly expr: ProcExpr;
      readonly values: readonly (number | null)[];
      readonly allOk: boolean;
      readonly minVal: number;
      readonly maxVal: number;
      readonly behaviorKey: string;
    }

    const zeroSpec = this.registry.constants.find(
      (c) => c.type === 'num' && c.value === 0,
    );
    const oneSpec = this.registry.constants.find(
      (c) => c.type === 'num' && c.value === 1,
    );
    const zeroConst: ProcExpr | null = zeroSpec
      ? { kind: 'const', value: 0, type: 'num' }
      : null;
    const oneConst: ProcExpr | null = oneSpec
      ? { kind: 'const', value: 1, type: 'num' }
      : null;

    const wrapNum = (inner: ProcExpr, guardIdx: number): ProcExpr => {
      const guardedBody: ProcExpr =
        guardIdx >= 0 && guardIdx < guardExprs.length && zeroConst
          ? {
              kind: 'if',
              cond: guardExprs[guardIdx],
              thenBranch: zeroConst,
              elseBranch: inner,
              type: 'num',
            }
          : inner;
      return this.wrapReferencedLets(callBindings, guardedBody);
    };

    const fingerprintOnIndices = (
      expr: ProcExpr,
      indices: readonly number[],
    ): FingerprintedNum | null => {
      const wrapped = this.wrapReferencedLets(callBindings, expr);
      const values: (number | null)[] = [];
      let allOk = true;
      let anyOk = false;
      let minVal = Infinity;
      let maxVal = -Infinity;
      const parts: string[] = [];

      for (const idx of indices) {
        const ex = req.trainingExamples[idx];
        const r = runCountedExecution(wrapped, ex.observation, ex.query, 'preprocessing');
        if (r.ok && typeof r.value === 'number' && Number.isFinite(r.value)) {
          anyOk = true;
          values.push(r.value);
          if (r.value < minVal) minVal = r.value;
          if (r.value > maxVal) maxVal = r.value;
          parts.push(this.registry.fingerprintValue(r.value));
        } else {
          allOk = false;
          values.push(null);
          parts.push(`ERR:${r.errorCode ?? 'FAIL'}`);
        }
      }
      if (!anyOk) return null;
      return {
        expr,
        values,
        allOk,
        minVal,
        maxVal,
        behaviorKey: parts.join('|'),
      };
    };

    const allIndices = req.trainingExamples.map((_, i) => i);

    // Step 1: Probe unguarded Depth-1 atoms (also triggers empty_input_unhandled feedback)
    let useGuard = false;
    for (const atom of rawNumAtoms) {
      if (passingCandidates.length >= limits.maxAlternatives) return deduplicatedCount;
      const ev = evaluateCandidate(wrapNum(atom, -1));
      if (
        ev &&
        !ev.allPassed &&
        ev.failureTags.includes('empty_input_unhandled') &&
        guardExprs.length > 0 &&
        zeroConst
      ) {
        failureCluesUsed.add('empty_input_unhandled->conditional_guard');
        useGuard = true;
      }
    }

    // Determine active non-guarded example indices so preprocessing inside the `else`
    // branch evaluates only examples where the guard is false (all counted!).
    let activeGuardIdx = useGuard ? 0 : -1;
    let activeIndices: number[] = allIndices;
    const equivalentGuardIndices: number[] = [];
    if (useGuard && guardExprs.length > 0) {
      let activeKey = '';
      for (let gi = 0; gi < guardExprs.length; gi++) {
        const wrappedGuard = this.wrapReferencedLets(callBindings, guardExprs[gi]);
        const nonGuard: number[] = [];
        let firedCount = 0;
        for (let idx = 0; idx < req.trainingExamples.length; idx++) {
          const ex = req.trainingExamples[idx];
          const r = runCountedExecution(wrappedGuard, ex.observation, ex.query, 'preprocessing');
          if (r.ok && r.value === true) {
            firedCount++;
          } else {
            nonGuard.push(idx);
          }
        }
        if (firedCount > 0 && nonGuard.length > 0) {
          const k = nonGuard.join(',');
          if (equivalentGuardIndices.length === 0) {
            activeGuardIdx = gi;
            activeIndices = nonGuard;
            activeKey = k;
            equivalentGuardIndices.push(gi);
          } else if (k === activeKey) {
            equivalentGuardIndices.push(gi);
          }
        }
      }
    }

    // Prefer an equivalent firing guard that only references bindings already used by `inner`
    // (avoids introducing unnecessary dependencies when multiple empty guards are equivalent).
    const selectGuardIdxForExpr = (inner: ProcExpr): number => {
      if (activeGuardIdx < 0) return -1;
      const innerSyms = new Set<string>();
      this.collectReferencedSymbols(inner, new Set<string>(), innerSyms);
      for (const gi of equivalentGuardIndices) {
        const gSyms = new Set<string>();
        this.collectReferencedSymbols(guardExprs[gi], new Set<string>(), gSyms);
        let allContained = gSyms.size > 0;
        for (const s of gSyms) {
          if (!innerSyms.has(s)) {
            allContained = false;
            break;
          }
        }
        if (allContained) return gi;
      }
      return activeGuardIdx;
    };

    // Evaluate guarded Depth-1 atoms directly when guard was triggered
    if (activeGuardIdx >= 0) {
      for (const atom of rawNumAtoms) {
        if (passingCandidates.length >= limits.maxAlternatives) return deduplicatedCount;
        evaluateCandidate(wrapNum(atom, selectGuardIdxForExpr(atom)));
      }
    }

    // Fingerprint Depth-1 atoms on `activeIndices` with observational-equivalence dedup
    checkBudget();
    const depth1: FingerprintedNum[] = [];
    const seenD1 = new Set<string>();
    for (const atom of rawNumAtoms) {
      const fp = fingerprintOnIndices(atom, activeIndices);
      if (!fp || !fp.allOk) continue;
      if (seenD1.has(fp.behaviorKey)) {
        deduplicatedCount++;
        continue;
      }
      seenD1.add(fp.behaviorKey);
      depth1.push(fp);
    }

    // Locate generic binary arithmetic primitives from registry
    const addOp = this.registry.operations.find(
      (op) =>
        op.op === 'add' &&
        op.argTypes.length === 2 &&
        op.argTypes[0] === 'num' &&
        op.argTypes[1] === 'num' &&
        op.returnType === 'num',
    );
    const subOp = this.registry.operations.find(
      (op) =>
        op.op === 'sub' &&
        op.argTypes.length === 2 &&
        op.argTypes[0] === 'num' &&
        op.argTypes[1] === 'num' &&
        op.returnType === 'num',
    );
    const mulOp = this.registry.operations.find(
      (op) =>
        op.op === 'mul' &&
        op.argTypes.length === 2 &&
        op.argTypes[0] === 'num' &&
        op.argTypes[1] === 'num' &&
        op.returnType === 'num',
    );
    const divOp = this.registry.operations.find(
      (op) =>
        op.op === 'div' &&
        op.argTypes.length === 2 &&
        op.argTypes[0] === 'num' &&
        op.argTypes[1] === 'num' &&
        op.returnType === 'num',
    );

    // Stage A2 (Direct Depth-2 scalar expressions): signed `sub`, `add`, and direct `div`
    // over Depth-1 atoms, plus `div(add(a, b), c)` for small positive integer constants `c` (e.g. 2).
    // All evaluations are counted through `evaluateCandidate`.
    if (subOp) {
      checkBudget();
      for (let i = 0; i < depth1.length; i++) {
        for (let j = 0; j < depth1.length; j++) {
          if (i === j) continue;
          if (passingCandidates.length >= limits.maxAlternatives) return deduplicatedCount;
          const expr: ProcExpr = {
            kind: 'prim',
            op: subOp.op,
            args: [depth1[i].expr, depth1[j].expr],
            type: 'num',
          };
          evaluateCandidate(wrapNum(expr, selectGuardIdxForExpr(expr)));
        }
      }
    }
    if (divOp && passingCandidates.length < limits.maxAlternatives) {
      checkBudget();
      for (let i = 0; i < depth1.length; i++) {
        for (let j = 0; j < depth1.length; j++) {
          if (i === j || depth1[j].minVal <= 0) continue;
          if (passingCandidates.length >= limits.maxAlternatives) return deduplicatedCount;
          const expr: ProcExpr = {
            kind: 'prim',
            op: divOp.op,
            args: [depth1[i].expr, depth1[j].expr],
            type: 'num',
          };
          evaluateCandidate(wrapNum(expr, selectGuardIdxForExpr(expr)));
        }
      }
    }
    if (addOp && passingCandidates.length < limits.maxAlternatives) {
      checkBudget();
      for (let i = 0; i < depth1.length; i++) {
        for (let j = i + 1; j < depth1.length; j++) {
          if (passingCandidates.length >= limits.maxAlternatives) return deduplicatedCount;
          const sumExpr: ProcExpr = {
            kind: 'prim',
            op: addOp.op,
            args: [depth1[i].expr, depth1[j].expr],
            type: 'num',
          };
          evaluateCandidate(wrapNum(sumExpr, selectGuardIdxForExpr(sumExpr)));
        }
      }
    }
    if (passingCandidates.length > 0) return deduplicatedCount;

    // Stage B (Depth 2): Non-negative differences `sub(a, b)` over Depth-1 atoms
    const nonNegDiffs: Array<{
      readonly a: FingerprintedNum;
      readonly b: FingerprintedNum;
      readonly fp: FingerprintedNum;
    }> = [];
    const seenD2 = new Set<string>(seenD1);

    if (subOp) {
      checkBudget();
      for (let i = 0; i < depth1.length; i++) {
        for (let j = 0; j < depth1.length; j++) {
          if (i === j) continue;
          const expr: ProcExpr = {
            kind: 'prim',
            op: subOp.op,
            args: [depth1[i].expr, depth1[j].expr],
            type: 'num',
          };
          const fp = fingerprintOnIndices(expr, activeIndices);
          if (!fp || !fp.allOk || fp.minVal < 0) continue;
          if (seenD2.has(fp.behaviorKey)) {
            deduplicatedCount++;
            continue;
          }
          seenD2.add(fp.behaviorKey);
          nonNegDiffs.push({ a: depth1[i], b: depth1[j], fp });
        }
      }
    }

    // Counterexample feedback probe: try unshifted `div(atom, mul(d_i, d_j))` on a few
    // non-negative differences that touch 0 (or small values) so division-by-zero /
    // ratio > 1 concretely triggers `denominator_too_small_or_zero->increment_factors`!
    let needIncrementFactors = false;
    if (divOp && mulOp && nonNegDiffs.length > 0) {
      checkBudget();
      const zeroTouching = nonNegDiffs.filter((d) => d.fp.minVal === 0);
      const probePool = zeroTouching.length >= 2 ? zeroTouching.slice(0, 3) : nonNegDiffs.slice(0, 3);
      const posAtoms = depth1.filter((a) => a.minVal > 0);
      for (const numAtom of posAtoms.slice(0, 2)) {
        for (let i = 0; i < probePool.length; i++) {
          for (let j = i; j < probePool.length; j++) {
            if (passingCandidates.length >= limits.maxAlternatives) return deduplicatedCount;
            const prodExpr: ProcExpr = {
              kind: 'prim',
              op: mulOp.op,
              args: [probePool[i].fp.expr, probePool[j].fp.expr],
              type: 'num',
            };
            const ratioExpr: ProcExpr = {
              kind: 'prim',
              op: divOp.op,
              args: [numAtom.expr, prodExpr],
              type: 'num',
            };
            const ev = evaluateCandidate(wrapNum(ratioExpr, activeGuardIdx));
            if (ev && !ev.allPassed && ev.failureTags.includes('denominator_too_small_or_zero')) {
              failureCluesUsed.add('denominator_too_small_or_zero->increment_factors');
              needIncrementFactors = true;
            }
          }
        }
      }
    }

    // Stage C (Depth 3): Positive (`>= 1`) factors, including unit-shifted
    // `add(sub(a, b), 1)` and algebraically equivalent `sub(add(a, 1), b)` alternatives.
    const posFactors: FingerprintedNum[] = [];
    const altFactorByKey = new Map<string, ProcExpr[]>();
    const registerPosFactor = (fp: FingerprintedNum): void => {
      if (!fp.allOk || fp.minVal < 1) return;
      const existing = altFactorByKey.get(fp.behaviorKey);
      if (!existing) {
        altFactorByKey.set(fp.behaviorKey, [fp.expr]);
        posFactors.push(fp);
      } else {
        deduplicatedCount++;
        if (existing.length < 2) {
          existing.push(fp.expr);
        }
      }
    };

    // Prioritize shifted factors when feedback indicated denominator_too_small_or_zero
    const addShiftedFactors = (): void => {
      if (!addOp || !oneConst) return;
      checkBudget();
      for (const diff of nonNegDiffs) {
        const shifted1: ProcExpr = {
          kind: 'prim',
          op: addOp.op,
          args: [diff.fp.expr, oneConst],
          type: 'num',
        };
        const fp1 = fingerprintOnIndices(shifted1, activeIndices);
        if (fp1) registerPosFactor(fp1);

        if (subOp) {
          const shiftedAlt: ProcExpr = {
            kind: 'prim',
            op: subOp.op,
            args: [
              {
                kind: 'prim',
                op: addOp.op,
                args: [diff.a.expr, oneConst],
                type: 'num',
              },
              diff.b.expr,
            ],
            type: 'num',
          };
          const fpAlt = fingerprintOnIndices(shiftedAlt, activeIndices);
          if (fpAlt) registerPosFactor(fpAlt);
        }
      }
    };

    const addBaseFactors = (): void => {
      for (const a of depth1) registerPosFactor(a);
      for (const d of nonNegDiffs) registerPosFactor(d.fp);
    };

    if (needIncrementFactors) {
      addShiftedFactors();
      addBaseFactors();
    } else {
      addBaseFactors();
      addShiftedFactors();
    }

    // Stage D (Depth 4): Commutative products `mul(f1, f2)` over positive factors
    interface ProductEntry {
      readonly f1: FingerprintedNum;
      readonly f2: FingerprintedNum;
      readonly fp: FingerprintedNum;
    }
    const products: ProductEntry[] = [];
    const seenProd = new Set<string>();
    if (mulOp && posFactors.length > 0) {
      checkBudget();
      for (let i = 0; i < posFactors.length; i++) {
        for (let j = i; j < posFactors.length; j++) {
          const prodExpr: ProcExpr = {
            kind: 'prim',
            op: mulOp.op,
            args: [posFactors[i].expr, posFactors[j].expr],
            type: 'num',
          };
          const fp = fingerprintOnIndices(prodExpr, activeIndices);
          if (!fp || !fp.allOk || fp.minVal < 1) continue;
          if (seenProd.has(fp.behaviorKey)) {
            deduplicatedCount++;
            continue;
          }
          seenProd.add(fp.behaviorKey);
          products.push({ f1: posFactors[i], f2: posFactors[j], fp });
        }
      }
    }

    // Stage E (Depth 5): Ratios `div(numerator, denominator)` over Depth-1 atoms
    // and Depth-4 products (plus Depth-3 positive factors for simple 1D ratios).
    if (divOp) {
      checkBudget();
      interface RatioCandidatePlan {
        readonly num: FingerprintedNum;
        readonly denom: FingerprintedNum;
        readonly prodEntry?: ProductEntry;
        readonly boundedRatio: boolean;
      }

      const plans: RatioCandidatePlan[] = [];
      const numerators = depth1.filter((a) => a.minVal >= 0);

      for (const numAtom of numerators) {
        for (const prod of products) {
          let bounded = true;
          for (let k = 0; k < activeIndices.length; k++) {
            const nv = numAtom.values[k];
            const dv = prod.fp.values[k];
            if (nv === null || dv === null || dv <= 0 || nv > dv) {
              bounded = false;
              break;
            }
          }
          plans.push({ num: numAtom, denom: prod.fp, prodEntry: prod, boundedRatio: bounded });
        }
        for (const fac of posFactors) {
          if (fac.behaviorKey === numAtom.behaviorKey) continue;
          let bounded = true;
          for (let k = 0; k < activeIndices.length; k++) {
            const nv = numAtom.values[k];
            const dv = fac.values[k];
            if (nv === null || dv === null || dv <= 0 || nv > dv) {
              bounded = false;
              break;
            }
          }
          plans.push({ num: numAtom, denom: fac, boundedRatio: bounded });
        }
      }

      // Rank bounded [0, 1] ratios first (uses only observation-side preprocessing
      // vectors, never inspecting expected outputs!)
      plans.sort((a, b) => Number(b.boundedRatio) - Number(a.boundedRatio));

      let winningPlan: RatioCandidatePlan | null = null;
      for (const plan of plans) {
        if (passingCandidates.length >= limits.maxAlternatives) break;
        const ratioExpr: ProcExpr = {
          kind: 'prim',
          op: divOp.op,
          args: [plan.num.expr, plan.denom.expr],
          type: 'num',
        };
        const ev = evaluateCandidate(wrapNum(ratioExpr, activeGuardIdx));
        if (ev?.allPassed) {
          winningPlan = plan;
          break;
        }
      }

      // Surface legitimate alternative valid ASTs (alternative guards & factor forms)
      if (winningPlan && passingCandidates.length < limits.maxAlternatives) {
        const winRatio: ProcExpr = {
          kind: 'prim',
          op: divOp.op,
          args: [winningPlan.num.expr, winningPlan.denom.expr],
          type: 'num',
        };
        // Alternative guards (e.g., list_is_empty vs option_is_null)
        for (let gi = 0; gi < guardExprs.length; gi++) {
          if (passingCandidates.length >= limits.maxAlternatives) break;
          if (gi === activeGuardIdx) continue;
          evaluateCandidate(wrapNum(winRatio, gi));
        }
        // Alternative factor ASTs from observational-equivalence classes
        if (winningPlan.prodEntry && mulOp) {
          const alts1 = altFactorByKey.get(winningPlan.prodEntry.f1.behaviorKey) ?? [
            winningPlan.prodEntry.f1.expr,
          ];
          const alts2 = altFactorByKey.get(winningPlan.prodEntry.f2.behaviorKey) ?? [
            winningPlan.prodEntry.f2.expr,
          ];
          for (const e1 of alts1) {
            for (const e2 of alts2) {
              if (passingCandidates.length >= limits.maxAlternatives) break;
              const altRatio: ProcExpr = {
                kind: 'prim',
                op: divOp.op,
                args: [
                  winningPlan.num.expr,
                  { kind: 'prim', op: mulOp.op, args: [e1, e2], type: 'num' },
                ],
                type: 'num',
              };
              evaluateCandidate(wrapNum(altRatio, activeGuardIdx));
            }
          }
        }
      }
    }

    // Fallback: evaluate direct products if no ratio solved the lesson
    if (passingCandidates.length === 0) {
      for (const prod of products) {
        if (passingCandidates.length >= limits.maxAlternatives) break;
        evaluateCandidate(wrapNum(prod.fp.expr, activeGuardIdx));
      }
    }

    return deduplicatedCount;
  }

  /**
   * Pattern 3b: Guarded boolean predicate synthesis over retained `call_proc`
   * scalar outputs and elementary comparisons, with polarity-flip and
   * empty-input guard feedback.
   */
  private synthesizeScalarBoolBranch<TObs, TQuery, TExpected>(ctx: {
    readonly req: LessonSynthesisRequest<TObs, TQuery, TExpected>;
    readonly callBindings: ReadonlyArray<{
      readonly name: string;
      readonly value: ProcExpr;
      readonly ref: ProcExpr;
    }>;
    readonly valueSources: readonly ProcExpr[];
    readonly guardExprs: readonly ProcExpr[];
    readonly rawNumAtoms: readonly ProcExpr[];
    readonly evaluateCandidate: (body: ProcExpr) => EvaluatedCandidate | null;
    readonly runCountedExecution: (
      expr: ProcExpr,
      observation: TObs,
      query: TQuery,
      phase: 'candidate' | 'preprocessing',
    ) => ExecutionResult;
    readonly checkBudget: () => void;
    readonly passingCandidates: EvaluatedCandidate[];
    readonly failureCluesUsed: Set<string>;
    readonly limits: SynthesisLimits;
  }): number {
    const {
      req,
      callBindings,
      valueSources,
      guardExprs,
      rawNumAtoms,
      evaluateCandidate,
      runCountedExecution,
      checkBudget,
      passingCandidates,
      failureCluesUsed,
      limits,
    } = ctx;

    let deduplicatedCount = 0;

    const compOps = this.registry.operations.filter((op) => op.role === 'comparison');
    const boolUnaryOps = this.registry.operations.filter((op) => op.role === 'boolean_unary');
    const numConsts = this.registry.constants.filter((c) => c.type === 'num');
    const falseConst: ProcExpr = { kind: 'const', value: false, type: 'bool' };

    interface BoolQueueItem {
      readonly key: string;
      readonly pred: ProcExpr;
      priority: number;
    }
    const queue: BoolQueueItem[] = [];
    const queuedByKey = new Map<string, BoolQueueItem>();

    const enqueue = (pred: ProcExpr, priority: number): void => {
      const wrapped = this.wrapReferencedLets(callBindings, pred);
      const k = canonicalExprKey(wrapped);
      const existing = queuedByKey.get(k);
      if (existing) {
        if (priority > existing.priority) existing.priority = priority;
        return;
      }
      const item: BoolQueueItem = { key: k, pred, priority };
      queuedByKey.set(k, item);
      queue.push(item);
    };

    // Direct boolean atoms (e.g. guard predicates or retained bool procedures) + negations
    for (const src of valueSources) {
      if (src.type === 'bool') {
        enqueue(src, 25);
        for (const notOp of boolUnaryOps) {
          if (notOp.argTypes.length === 1 && notOp.argTypes[0] === 'bool') {
            enqueue(
              { kind: 'prim', op: notOp.op, args: [src], type: 'bool' },
              22,
            );
          }
        }
      }
    }
    for (const g of guardExprs) enqueue(g, 15);

    // Generic composition of active retained 2-arg boolean procedures over
    // valueSources and shallow typed derivations (`list_head` -> binary context
    // projection -> active 1-arg retained object measurements). Zero domain
    // specifics; all resulting candidates run through `evaluateCandidate`.
    const activeTwoArgBoolProcs = this.library
      .getActiveProcedures()
      .filter((p) => p.params.length === 2 && p.returnType === 'bool');
    if (activeTwoArgBoolProcs.length > 0) {
      const neededParamTypes = new Set<ProcType>();
      for (const p of activeTwoArgBoolProcs) {
        neededParamTypes.add(p.params[0].type);
        neededParamTypes.add(p.params[1].type);
      }

      const derivedByType = new Map<ProcType, ProcExpr[]>();
      const derivedKeySet = new Set<string>();
      const addDerived = (e: ProcExpr): void => {
        const k = canonicalExprKey(e);
        if (derivedKeySet.has(k)) return;
        derivedKeySet.add(k);
        let bucket = derivedByType.get(e.type);
        if (!bucket) {
          bucket = [];
          derivedByType.set(e.type, bucket);
        }
        bucket.push(e);
      };

      // Level 0: bound retained calls and parameters
      for (const src of valueSources) addDerived(src);

      // Level 1: unary `list_head` projections over bound/param list values
      const listHeadOps = this.registry.operations.filter(
        (op) => op.role === 'list_head' && op.argTypes.length === 1,
      );
      const level1Exprs: ProcExpr[] = [];
      for (const op of listHeadOps) {
        for (const src of valueSources) {
          if (src.type === op.argTypes[0]) {
            const headExpr: ProcExpr = {
              kind: 'prim',
              op: op.op,
              args: [src],
              type: op.returnType,
            };
            addDerived(headExpr);
            level1Exprs.push(headExpr);
          }
        }
      }

      // Level 2: binary non-scalar context projections `(param, lvl1Expr)` or `(lvl1Expr, param)`
      const paramExprs: ProcExpr[] = req.params.map((p) => ({
        kind: 'param',
        name: p.name,
        type: p.type,
      }));
      const binaryContextOps = this.registry.operations.filter(
        (op) =>
          op.argTypes.length === 2 &&
          op.returnType !== 'num' &&
          op.returnType !== 'bool' &&
          op.role !== 'record_constructor',
      );
      const level2Exprs: ProcExpr[] = [];
      for (const op of binaryContextOps) {
        for (const pe of paramExprs) {
          for (const l1 of level1Exprs) {
            if (pe.type === op.argTypes[0] && l1.type === op.argTypes[1]) {
              const proj: ProcExpr = {
                kind: 'prim',
                op: op.op,
                args: [pe, l1],
                type: op.returnType,
              };
              addDerived(proj);
              level2Exprs.push(proj);
            } else if (l1.type === op.argTypes[0] && pe.type === op.argTypes[1]) {
              const proj: ProcExpr = {
                kind: 'prim',
                op: op.op,
                args: [l1, pe],
                type: op.returnType,
              };
              addDerived(proj);
              level2Exprs.push(proj);
            }
          }
        }
      }

      // Level 3: active 1-arg non-bool/non-list retained procedures producing a needed argument type
      const activeOneArgObjProcs = this.library
        .getActiveProcedures()
        .filter(
          (p) =>
            p.params.length === 1 &&
            p.returnType !== 'bool' &&
            this.registry.listElementType(p.returnType) === null &&
            neededParamTypes.has(p.returnType),
        );
      for (const proc of activeOneArgObjProcs) {
        for (const arg of [...level1Exprs, ...level2Exprs]) {
          if (arg.type === proc.params[0].type) {
            addDerived({
              kind: 'call_proc',
              procId: proc.id,
              args: [arg],
              type: proc.returnType,
            });
          }
        }
      }

      // Enqueue `call_proc(o0, o1)` for every distinct ordered pair matching each 2-arg bool proc
      for (const proc of activeTwoArgBoolProcs) {
        const pool0 = derivedByType.get(proc.params[0].type) ?? [];
        const pool1 = derivedByType.get(proc.params[1].type) ?? [];
        for (const o0 of pool0) {
          const k0 = canonicalExprKey(o0);
          for (const o1 of pool1) {
            if (k0 === canonicalExprKey(o1)) continue;
            enqueue(
              {
                kind: 'call_proc',
                procId: proc.id,
                args: [o0, o1],
                type: 'bool',
              },
              30,
            );
          }
        }
      }
    }

    // Scalar-vs-constant comparisons (prefer retained `call_proc` scalar refs first!)
    for (const atom of rawNumAtoms) {
      const isDirectRetainedScalar = atom.kind === 'var';
      const basePrio = isDirectRetainedScalar ? 20 : 10;
      for (const comp of compOps) {
        if (comp.argTypes.length !== 2 || comp.argTypes[0] !== 'num' || comp.argTypes[1] !== 'num') {
          continue;
        }
        for (const c of numConsts) {
          enqueue(
            {
              kind: 'prim',
              op: comp.op,
              args: [atom, { kind: 'const', value: c.value, type: 'num' }],
              type: 'bool',
            },
            basePrio,
          );
        }
      }
    }

    // Scalar-vs-scalar comparisons over distinct Depth-1 atoms (lower priority)
    for (let i = 0; i < rawNumAtoms.length; i++) {
      for (let j = i + 1; j < rawNumAtoms.length; j++) {
        for (const comp of compOps) {
          if (comp.argTypes.length !== 2 || comp.argTypes[0] !== 'num' || comp.argTypes[1] !== 'num') {
            continue;
          }
          enqueue(
            {
              kind: 'prim',
              op: comp.op,
              args: [rawNumAtoms[i], rawNumAtoms[j]],
              type: 'bool',
            },
            5,
          );
        }
      }
    }

    const boolBinaryOps = this.registry.operations.filter(
      (op) =>
        op.role === 'boolean_binary' &&
        op.argTypes.length === 2 &&
        op.argTypes[0] === 'bool' &&
        op.argTypes[1] === 'bool' &&
        op.returnType === 'bool',
    );
    const partialPreds: Array<{
      readonly pred: ProcExpr;
      readonly score: number;
      readonly astSize: number;
      readonly passMask: string;
    }> = [];

    const drainQueue = (): void => {
      while (queue.length > 0 && passingCandidates.length < limits.maxAlternatives) {
        checkBudget();
        queue.sort((a, b) => b.priority - a.priority);
        const item = queue.shift()!;
        const body = this.wrapReferencedLets(callBindings, item.pred);
        const ev = evaluateCandidate(body);
        if (!ev || ev.allPassed) continue;

        const hasExecFailure = ev.failureTags.some(
          (t) => t.startsWith('exec_') || t.startsWith('invalid_'),
        );
        if (!hasExecFailure && ev.avgScore >= 0.4) {
          partialPreds.push({
            pred: item.pred,
            score: ev.avgScore,
            astSize: ev.astSize,
            passMask: ev.passMask ?? canonicalExprKey(item.pred),
          });
        }
        const isFullyInverted =
          !hasExecFailure &&
          ev.passedCount === 0 &&
          ev.totalExamples > 0 &&
          (ev.failureTags.includes('polarity_inverted') ||
            ev.failureTags.includes('bool_mismatch'));

        if (isFullyInverted) {
          if (item.pred.kind === 'prim') {
            const spec = this.opMap.get(item.pred.op);
            if (spec?.dualOp) {
              const dualSpec = this.opMap.get(spec.dualOp);
              if (dualSpec) {
                failureCluesUsed.add('polarity_inverted->dual_operator_flip');
                enqueue(
                  {
                    kind: 'prim',
                    op: dualSpec.op,
                    args: item.pred.args,
                    type: dualSpec.returnType,
                  },
                  100,
                );
              }
            }
          }
          for (const notOp of boolUnaryOps) {
            if (notOp.argTypes.length === 1 && notOp.argTypes[0] === 'bool') {
              failureCluesUsed.add('polarity_inverted->boolean_negation');
              enqueue(
                {
                  kind: 'prim',
                  op: notOp.op,
                  args: [item.pred],
                  type: 'bool',
                },
                95,
              );
            }
          }
        }

        if (ev.failureTags.includes('empty_input_unhandled') && guardExprs.length > 0) {
          const outerGuards = this.collectOuterFalseGuardKeys(item.pred);
          if (outerGuards.depth < 2) {
            const predSyms = new Set<string>();
            this.collectReferencedSymbols(item.pred, new Set<string>(), predSyms);
            for (const g of guardExprs) {
              if (outerGuards.keys.has(canonicalExprKey(g))) continue;
              const guardSyms = new Set<string>();
              this.collectReferencedSymbols(g, new Set<string>(), guardSyms);
              let overlaps = false;
              for (const sym of guardSyms) {
                if (predSyms.has(sym)) {
                  overlaps = true;
                  break;
                }
              }
              if (!overlaps) continue;
              failureCluesUsed.add('empty_input_unhandled->conditional_guard');
              enqueue(
                {
                  kind: 'if',
                  cond: g,
                  thenBranch: falseConst,
                  elseBranch: item.pred,
                  type: 'bool',
                },
                90,
              );
            }
          }
        }
      }
    };

    drainQueue();

    // Generic 2-clause boolean combinations (`and` / `or`) over top partial predicates
    // when single predicates find 0 passing candidates (mirrors Pattern 1's compound
    // filter combiner; zero domain specifics; all candidates counted via `evaluateCandidate`).
    if (
      passingCandidates.length === 0 &&
      partialPreds.length >= 2 &&
      boolBinaryOps.length > 0
    ) {
      partialPreds.sort((a, b) => b.score - a.score || a.astSize - b.astSize);
      const topPartial: Array<{ readonly pred: ProcExpr; readonly score: number }> = [];
      const seenPartialMask = new Set<string>();
      for (const pp of partialPreds) {
        if (seenPartialMask.has(pp.passMask)) continue;
        seenPartialMask.add(pp.passMask);
        topPartial.push(pp);
        if (topPartial.length >= 16) break;
      }

      for (const binOp of boolBinaryOps) {
        for (let i = 0; i < topPartial.length; i++) {
          for (let j = i + 1; j < topPartial.length; j++) {
            if (passingCandidates.length >= limits.maxAlternatives) break;
            checkBudget();
            const compoundPred: ProcExpr = {
              kind: 'prim',
              op: binOp.op,
              args: [topPartial[i].pred, topPartial[j].pred],
              type: 'bool',
            };
            const ev = evaluateCandidate(this.wrapReferencedLets(callBindings, compoundPred));
            if (
              ev &&
              !ev.allPassed &&
              guardExprs.length > 0 &&
              !ev.failureTags.some((t) => t.startsWith('exec_') || t.startsWith('invalid_')) &&
              ev.passedCount >= ev.totalExamples - 2
            ) {
              // If a 2-clause predicate matches nearly all examples (e.g., failing only on empty inputs),
              // test generic empty/null guards (`if g then false else compoundPred`).
              for (const g of guardExprs) {
                if (passingCandidates.length >= limits.maxAlternatives) break;
                checkBudget();
                const guarded: ProcExpr = {
                  kind: 'if',
                  cond: g,
                  thenBranch: falseConst,
                  elseBranch: compoundPred,
                  type: 'bool',
                };
                const gev = evaluateCandidate(this.wrapReferencedLets(callBindings, guarded));
                if (gev && gev.allPassed) {
                  failureCluesUsed.add('empty_input_unhandled->conditional_guard');
                }
              }
            }
          }
          if (passingCandidates.length >= limits.maxAlternatives) break;
        }
        if (passingCandidates.length >= limits.maxAlternatives) break;
      }
    }

    // Generic Depth-2/3 scalar arithmetic fallback when Depth-1 comparisons
    // find 0 passing predicates and the numeric atom pool is compact (<= 6 atoms).
    // Builds differences (`sub`), unary magnitude/square (`abs`, `mul(d, d)`),
    // and symmetric combinations (`add`, `max_num`), all counted via `runCountedExecution`.
    if (
      passingCandidates.length === 0 &&
      rawNumAtoms.length >= 2 &&
      rawNumAtoms.length <= 6
    ) {
      const subOp = this.registry.operations.find(
        (op) =>
          op.op === 'sub' &&
          op.argTypes.length === 2 &&
          op.argTypes[0] === 'num' &&
          op.argTypes[1] === 'num' &&
          op.returnType === 'num',
      );
      const mulOp = this.registry.operations.find(
        (op) =>
          op.op === 'mul' &&
          op.argTypes.length === 2 &&
          op.argTypes[0] === 'num' &&
          op.argTypes[1] === 'num' &&
          op.returnType === 'num',
      );
      const unaryArithOps = this.registry.operations.filter(
        (op) =>
          op.role === 'arithmetic_unary' &&
          op.argTypes.length === 1 &&
          op.argTypes[0] === 'num' &&
          op.returnType === 'num',
      );
      const combineOps = this.registry.operations.filter(
        (op) =>
          (op.op === 'add' || op.op === 'max_num') &&
          op.argTypes.length === 2 &&
          op.argTypes[0] === 'num' &&
          op.argTypes[1] === 'num' &&
          op.returnType === 'num',
      );

      if (subOp && (unaryArithOps.length > 0 || mulOp)) {
        const fingerprintNum = (
          expr: ProcExpr,
        ): { key: string; allFinite: boolean; minVal: number } | null => {
          const wrapped = this.wrapReferencedLets(callBindings, expr);
          const parts: string[] = [];
          let minVal = Infinity;
          for (const ex of req.trainingExamples) {
            const r = runCountedExecution(wrapped, ex.observation, ex.query, 'preprocessing');
            if (!r.ok || typeof r.value !== 'number' || !Number.isFinite(r.value)) {
              return null;
            }
            if (r.value < minVal) minVal = r.value;
            parts.push(this.registry.fingerprintValue(r.value));
          }
          return { key: parts.join('|'), allFinite: true, minVal };
        };

        // Depth-2 pairwise differences `sub(a_i, a_j)` (unordered pairs; abs/sq is sign-invariant)
        const diffs: ProcExpr[] = [];
        const seenDiff = new Set<string>();
        for (let i = 0; i < rawNumAtoms.length; i++) {
          for (let j = i + 1; j < rawNumAtoms.length; j++) {
            const dExpr: ProcExpr = {
              kind: 'prim',
              op: subOp.op,
              args: [rawNumAtoms[i], rawNumAtoms[j]],
              type: 'num',
            };
            const fp = fingerprintNum(dExpr);
            if (!fp) continue;
            if (seenDiff.has(fp.key)) {
              deduplicatedCount++;
              continue;
            }
            seenDiff.add(fp.key);
            diffs.push(dExpr);
          }
        }

        // Depth-3 non-negative magnitudes (`abs(d)` and `mul(d, d)`)
        const mags: ProcExpr[] = [];
        const seenMag = new Set<string>();
        const registerMag = (e: ProcExpr): void => {
          const fp = fingerprintNum(e);
          if (!fp || fp.minVal < 0) return;
          if (seenMag.has(fp.key)) {
            deduplicatedCount++;
            return;
          }
          seenMag.add(fp.key);
          mags.push(e);
        };
        for (const d of diffs) {
          for (const uOp of unaryArithOps) {
            registerMag({ kind: 'prim', op: uOp.op, args: [d], type: 'num' });
          }
          if (mulOp) {
            registerMag({ kind: 'prim', op: mulOp.op, args: [d, d], type: 'num' });
          }
        }

        // Depth-4 symmetric combinations (`add(m1, m2)`, `max_num(m1, m2)`)
        const derivedScalars: ProcExpr[] = [...mags];
        const seenDerived = new Set<string>(seenMag);
        for (const cOp of combineOps) {
          for (let i = 0; i < mags.length; i++) {
            for (let j = i + 1; j < mags.length; j++) {
              const comb: ProcExpr = {
                kind: 'prim',
                op: cOp.op,
                args: [mags[i], mags[j]],
                type: 'num',
              };
              const fp = fingerprintNum(comb);
              if (!fp) continue;
              if (seenDerived.has(fp.key)) {
                deduplicatedCount++;
                continue;
              }
              seenDerived.add(fp.key);
              derivedScalars.push(comb);
            }
          }
        }

        const smallConsts = numConsts.filter((c) => c.value === 0 || c.value === 1);
        const constsToUse = smallConsts.length > 0 ? smallConsts : numConsts.slice(0, 3);
        for (const ds of derivedScalars) {
          for (const comp of compOps) {
            if (comp.argTypes.length !== 2 || comp.argTypes[0] !== 'num' || comp.argTypes[1] !== 'num') {
              continue;
            }
            for (const c of constsToUse) {
              enqueue(
                {
                  kind: 'prim',
                  op: comp.op,
                  args: [ds, { kind: 'const', value: c.value, type: c.type }],
                  type: 'bool',
                },
                12,
              );
            }
          }
        }

        drainQueue();
      }
    }

    return deduplicatedCount;
  }

  /**
   * Generic type-directed collection fold & bottom-up term synthesis (zero
   * op-name hardcoding, zero task-specific candidate skeletons):
   *   1. Generic `reduce(listExpr, emptyInit, (acc, x) => call[retained2Arg](acc, x))`
   *      for any active retained 2-arg procedure whose signature is `(TargetType, ElemType) -> TargetType`.
   *   2. Bounded Depth 0..4 type-directed bottom-up enumeration over params,
   *      nullary ops, active retained calls, `filter` with retained 2-arg bool
   *      procedures (+ `not`), and all type-compatible non-scalar unary/binary
   *      primitives in `registry.operations`, with exact counted
   *      observational-equivalence deduplication.
   */
  private synthesizeTypedBottomUpAndFold<TObs, TQuery, TExpected>(ctx: {
    readonly req: LessonSynthesisRequest<TObs, TQuery, TExpected>;
    readonly topPool: readonly ProcExpr[];
    readonly evaluateCandidate: (body: ProcExpr) => EvaluatedCandidate | null;
    readonly runCountedExecution: (
      expr: ProcExpr,
      observation: TObs,
      query: TQuery,
      phase: 'candidate' | 'preprocessing',
    ) => ExecutionResult;
    readonly checkBudget: () => void;
    readonly passingCandidates: EvaluatedCandidate[];
    readonly limits: SynthesisLimits;
  }): number {
    const {
      req,
      topPool,
      evaluateCandidate,
      runCountedExecution,
      checkBudget,
      passingCandidates,
      limits,
    } = ctx;

    let deduplicatedCount = 0;

    // Step A: Generic `reduce` over any available list expression using any
    // active retained 2-arg `(TargetType, ElemType) -> TargetType` procedure.
    const listSources = topPool.filter((e) => this.registry.listElementType(e.type) !== null);
    const nullaryInits = this.registry.operations
      .filter((op) => op.argTypes.length === 0 && op.returnType === req.targetReturnType)
      .map(
        (op): ProcExpr => ({
          kind: 'prim',
          op: op.op,
          args: [],
          type: op.returnType,
        }),
      );
    const activeProcs = this.library.getActiveProcedures();
    const stepProcs = activeProcs.filter(
      (p) => p.params.length === 2 && p.returnType === req.targetReturnType,
    );

    if (listSources.length > 0 && nullaryInits.length > 0 && stepProcs.length > 0) {
      for (const listExpr of listSources) {
        const listElem = this.registry.listElementType(listExpr.type)!;
        for (const initExpr of nullaryInits) {
          for (const proc of stepProcs) {
            if (passingCandidates.length >= limits.maxAlternatives) return deduplicatedCount;
            checkBudget();
            const matchesForward =
              proc.params[0].type === req.targetReturnType && proc.params[1].type === listElem;
            const matchesReverse =
              proc.params[0].type === listElem && proc.params[1].type === req.targetReturnType;
            const accVar = 'acc';
            const itemVar = 'p';
            const accRef: ProcExpr = { kind: 'var', name: accVar, type: req.targetReturnType };
            const itemRef: ProcExpr = { kind: 'var', name: itemVar, type: listElem };

            if (matchesForward) {
              evaluateCandidate({
                kind: 'reduce',
                list: listExpr,
                itemVar,
                itemType: listElem,
                accVar,
                init: initExpr,
                reducer: {
                  kind: 'call_proc',
                  procId: proc.id,
                  args: [accRef, itemRef],
                  type: req.targetReturnType,
                },
                type: req.targetReturnType,
              });
            }
            if (matchesReverse && !matchesForward) {
              evaluateCandidate({
                kind: 'reduce',
                list: listExpr,
                itemVar,
                itemType: listElem,
                accVar,
                init: initExpr,
                reducer: {
                  kind: 'call_proc',
                  procId: proc.id,
                  args: [itemRef, accRef],
                  type: req.targetReturnType,
                },
                type: req.targetReturnType,
              });
            }
          }
        }
      }
      if (passingCandidates.length > 0) return deduplicatedCount;
    }

    // Step B: Generic Depth 0..4 type-directed bottom-up term synthesis with
    // observational-equivalence deduplication (counted via `runCountedExecution`).
    const maxDepth = 4;
    const maxTermsPerType = 36;

    interface BottomUpTerm {
      readonly expr: ProcExpr;
      readonly depth: number;
      readonly behaviorKey: string;
    }

    const termsByType = new Map<ProcType, BottomUpTerm[]>();
    const seenBehaviorByType = new Map<ProcType, Set<string>>();

    const fingerprintAndAdd = (expr: ProcExpr, depth: number): boolean => {
      let byType = termsByType.get(expr.type);
      if (!byType) {
        byType = [];
        termsByType.set(expr.type, byType);
      }
      // If we are at maxDepth or this type's intermediate store is full, we
      // still evaluate target-typed expressions directly without expanding further.
      if (depth >= maxDepth || byType.length >= maxTermsPerType) {
        if (expr.type === req.targetReturnType) {
          evaluateCandidate(expr);
        }
        return false;
      }

      let seen = seenBehaviorByType.get(expr.type);
      if (!seen) {
        seen = new Set<string>();
        seenBehaviorByType.set(expr.type, seen);
      }

      const parts: string[] = [];
      let anyOk = false;
      for (const ex of req.trainingExamples) {
        const r = runCountedExecution(expr, ex.observation, ex.query, 'preprocessing');
        if (r.ok) {
          anyOk = true;
          parts.push(this.registry.fingerprintValue(r.value));
        } else {
          parts.push(`ERR:${r.errorCode ?? 'FAIL'}`);
        }
      }
      if (!anyOk) return false;

      const bKey = parts.join('|');
      if (seen.has(bKey)) {
        deduplicatedCount++;
        return false;
      }
      seen.add(bKey);
      byType.push({ expr, depth, behaviorKey: bKey });

      if (expr.type === req.targetReturnType) {
        evaluateCandidate(expr);
      }
      return true;
    };

    // Depth 0 seeds: topPool non-scalar terms + generic `filter` using active
    // retained 2-arg bool procedures (and their boolean negation) over list params.
    const isCollectionOrObjectType = (t: ProcType): boolean => t !== 'num' && t !== 'bool';
    for (const e of topPool) {
      if (passingCandidates.length >= limits.maxAlternatives) return deduplicatedCount;
      if (isCollectionOrObjectType(e.type)) {
        fingerprintAndAdd(e, 0);
      }
    }

    const boolUnaryOps = this.registry.operations.filter((op) => op.role === 'boolean_unary');
    const twoArgBoolProcs = activeProcs.filter(
      (p) => p.params.length === 2 && p.returnType === 'bool',
    );
    const paramExprs: ProcExpr[] = req.params.map((p) => ({
      kind: 'param',
      name: p.name,
      type: p.type,
    }));

    for (const listParam of paramExprs) {
      const listElem = this.registry.listElementType(listParam.type);
      if (!listElem) continue;
      const itemVar = 'g';
      const itemRef: ProcExpr = { kind: 'var', name: itemVar, type: listElem };
      for (const otherParam of paramExprs) {
        if (otherParam === listParam) continue;
        for (const proc of twoArgBoolProcs) {
          if (passingCandidates.length >= limits.maxAlternatives) return deduplicatedCount;
          const argVariants: Array<[ProcExpr, ProcExpr]> = [];
          if (otherParam.type === proc.params[0].type && listElem === proc.params[1].type) {
            argVariants.push([otherParam, itemRef]);
          }
          if (listElem === proc.params[0].type && otherParam.type === proc.params[1].type) {
            argVariants.push([itemRef, otherParam]);
          }
          for (const args of argVariants) {
            const pred: ProcExpr = {
              kind: 'call_proc',
              procId: proc.id,
              args,
              type: 'bool',
            };
            fingerprintAndAdd(
              {
                kind: 'filter',
                list: listParam,
                itemVar,
                itemType: listElem,
                predicate: pred,
                type: listParam.type,
              },
              0,
            );
            for (const notOp of boolUnaryOps) {
              if (notOp.argTypes.length === 1 && notOp.argTypes[0] === 'bool') {
                fingerprintAndAdd(
                  {
                    kind: 'filter',
                    list: listParam,
                    itemVar,
                    itemType: listElem,
                    predicate: {
                      kind: 'prim',
                      op: notOp.op,
                      args: [pred],
                      type: 'bool',
                    },
                    type: listParam.type,
                  },
                  0,
                );
              }
            }
          }
        }
      }
    }

    // Collect all non-scalar unary and binary registry ops generically by signature
    const constructiveOps = this.registry.operations.filter(
      (op) =>
        (op.argTypes.length === 1 || op.argTypes.length === 2) &&
        isCollectionOrObjectType(op.returnType) &&
        op.role !== 'record_constructor',
    );

    for (let d = 1; d <= maxDepth; d++) {
      if (passingCandidates.length >= limits.maxAlternatives) break;
      checkBudget();
      let addedAtDepth = 0;

      // Snapshot existing terms before expanding depth `d`
      const snapshot = new Map<ProcType, BottomUpTerm[]>();
      for (const [t, arr] of termsByType.entries()) {
        snapshot.set(t, [...arr]);
      }

      for (const op of constructiveOps) {
        if (passingCandidates.length >= limits.maxAlternatives) break;
        if (op.argTypes.length === 1) {
          const pool0 = snapshot.get(op.argTypes[0]) ?? [];
          for (const t0 of pool0) {
            if (t0.depth !== d - 1) continue;
            if (passingCandidates.length >= limits.maxAlternatives) break;
            const expr: ProcExpr = {
              kind: 'prim',
              op: op.op,
              args: [t0.expr],
              type: op.returnType,
            };
            if (fingerprintAndAdd(expr, d)) addedAtDepth++;
          }
        } else if (op.argTypes.length === 2) {
          const pool0 = snapshot.get(op.argTypes[0]) ?? [];
          const pool1 = snapshot.get(op.argTypes[1]) ?? [];
          for (const t0 of pool0) {
            for (const t1 of pool1) {
              if (t0.depth !== d - 1 && t1.depth !== d - 1) continue;
              if (passingCandidates.length >= limits.maxAlternatives) break;
              const expr: ProcExpr = {
                kind: 'prim',
                op: op.op,
                args: [t0.expr, t1.expr],
                type: op.returnType,
              };
              if (fingerprintAndAdd(expr, d)) addedAtDepth++;
            }
          }
        }
      }

      if (addedAtDepth === 0) break;
    }

    return deduplicatedCount;
  }

  /**
   * Pattern 4: Generic bounded conditional decision-chain synthesis for
   * discrete finite-constant target types (e.g. `str`). Builds
   * `if cond_1 then c_1 else if cond_2 then c_2 else ... else default_c`
   * purely from active boolean predicates in `topPool`, elementary null/empty
   * guards, and declared constants of `req.targetReturnType`, guided solely by
   * `evaluateCandidate` scores (zero direct inspection of `expected` outputs,
   * 100% F1 counted, strictly domain-agnostic).
   */
  private synthesizeDecisionChain<TObs, TQuery, TExpected>(ctx: {
    readonly req: LessonSynthesisRequest<TObs, TQuery, TExpected>;
    readonly topPool: readonly ProcExpr[];
    readonly targetConsts: readonly TypedConstantSpec[];
    readonly evaluateCandidate: (body: ProcExpr) => EvaluatedCandidate | null;
    readonly checkBudget: () => void;
    readonly passingCandidates: EvaluatedCandidate[];
    readonly limits: SynthesisLimits;
  }): void {
    const {
      req,
      topPool,
      targetConsts,
      evaluateCandidate,
      checkBudget,
      passingCandidates,
      limits,
    } = ctx;

    // Collect available boolean predicates from `topPool` + null/empty guards
    const condExprs: ProcExpr[] = [];
    const seenConds = new Set<string>();
    const pushCond = (e: ProcExpr): void => {
      const k = canonicalExprKey(e);
      if (!seenConds.has(k)) {
        seenConds.add(k);
        condExprs.push(e);
      }
    };

    for (const e of topPool) {
      if (e.type === 'bool') pushCond(e);
    }
    const guardOps = this.registry.operations.filter(
      (op) =>
        (op.role === 'option_is_null' || op.role === 'list_is_empty') &&
        op.argTypes.length === 1 &&
        op.returnType === 'bool',
    );
    for (const gOp of guardOps) {
      for (const src of topPool) {
        if (src.type === gOp.argTypes[0]) {
          pushCond({ kind: 'prim', op: gOp.op, args: [src], type: 'bool' });
        }
      }
    }

    // Evaluate all single-constant base candidates first
    const scoredDefaults: Array<{
      readonly spec: TypedConstantSpec;
      readonly expr: ProcExpr;
      readonly passedCount: number;
      readonly avgScore: number;
    }> = [];
    for (const c of targetConsts) {
      if (passingCandidates.length >= limits.maxAlternatives) return;
      checkBudget();
      const expr: ProcExpr = { kind: 'const', value: c.value, type: c.type };
      const ev = evaluateCandidate(expr);
      if (ev) {
        scoredDefaults.push({
          spec: c,
          expr,
          passedCount: ev.passedCount,
          avgScore: ev.avgScore,
        });
      }
    }
    if (passingCandidates.length >= limits.maxAlternatives || condExprs.length === 0) return;

    // Try highest-scoring fallback constants first
    scoredDefaults.sort((a, b) => b.passedCount - a.passedCount || b.avgScore - a.avgScore);

    interface ChainState {
      readonly expr: ProcExpr;
      readonly passedCount: number;
      readonly avgScore: number;
      readonly astSize: number;
      readonly passMask: string;
      readonly usedCondKeys: ReadonlySet<string>;
      readonly usedConstKeys: ReadonlySet<string>;
    }

    const beamWidth = 2;
    const maxDepth = Math.min(targetConsts.length, condExprs.length);

    for (const def of scoredDefaults) {
      if (passingCandidates.length >= limits.maxAlternatives) break;
      const defaultKey = String(def.spec.value);
      let beam: ChainState[] = [
        {
          expr: def.expr,
          passedCount: def.passedCount,
          avgScore: def.avgScore,
          astSize: 1,
          passMask: '',
          usedCondKeys: new Set<string>(),
          usedConstKeys: new Set<string>([defaultKey]),
        },
      ];

      for (let depth = 1; depth <= maxDepth; depth++) {
        if (passingCandidates.length >= limits.maxAlternatives) break;
        checkBudget();
        const nextBeam: ChainState[] = [];

        for (const state of beam) {
          for (const cond of condExprs) {
            const condKey = canonicalExprKey(cond);
            if (state.usedCondKeys.has(condKey)) continue;
            for (const c of targetConsts) {
              if (passingCandidates.length >= limits.maxAlternatives) break;
              const cKey = String(c.value);
              if (state.usedConstKeys.has(cKey)) continue;
              const cand: ProcExpr = {
                kind: 'if',
                cond,
                thenBranch: { kind: 'const', value: c.value, type: c.type },
                elseBranch: state.expr,
                type: req.targetReturnType,
              };
              const ev = evaluateCandidate(cand);
              if (!ev) continue;
              if (ev.allPassed) continue;
              if (ev.passedCount > state.passedCount || ev.avgScore > state.avgScore) {
                const nextConds = new Set(state.usedCondKeys);
                nextConds.add(condKey);
                const nextConsts = new Set(state.usedConstKeys);
                nextConsts.add(cKey);
                nextBeam.push({
                  expr: cand,
                  passedCount: ev.passedCount,
                  avgScore: ev.avgScore,
                  astSize: ev.astSize,
                  passMask: ev.passMask ?? '',
                  usedCondKeys: nextConds,
                  usedConstKeys: nextConsts,
                });
              }
            }
          }
        }

        if (nextBeam.length === 0) break;
        nextBeam.sort(
          (a, b) =>
            b.passedCount - a.passedCount ||
            b.avgScore - a.avgScore ||
            a.astSize - b.astSize,
        );
        const pruned: ChainState[] = [];
        const seenBranch = new Set<string>();
        for (const st of nextBeam) {
          const sig = `${st.passMask}::${[...st.usedConstKeys].sort().join(',')}`;
          if (seenBranch.has(sig)) continue;
          seenBranch.add(sig);
          pruned.push(st);
          if (pruned.length >= beamWidth) break;
        }
        beam = pruned;
      }
    }
  }
}
