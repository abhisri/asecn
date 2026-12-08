/**
 * BehaviorTracer — Module 8 "Behavior Tracer" implementation (VV.30).
 *
 * Original-design lineage:
 *   - `ECN_Clean_Academic_Look.txt` lines 431-482 (Module 8 IWNF):
 *       "Behavior Tracer: Monitors symbolic graph execution
 *        (or proof tree resolution)."
 *
 * Role in VV.30:
 *   - Per-sandbox-run trace capturing what the candidate did during a
 *     `SandboxRunner.run()` invocation. The trace is the source-of-truth
 *     input to the `DeltaComparator` and the audit channel for
 *     post-hoc analysis of why a candidate was accepted, held, or
 *     rejected.
 *
 * Directive constraint (Phase 2):
 *   The trace MAY carry `problemId` as audit metadata. Downstream
 *   consumers (IWNF / FNAZ / failureMemory / MLE / Threshold Oracle)
 *   MUST NOT branch on it for routing decisions. The trace is the
 *   measurement record, not a routing input. This constraint is
 *   enforced by code review + the doctrine-grep regression test.
 *
 * Schema philosophy:
 *   - All fields are primitive types or arrays/objects of primitives.
 *   - The trace is `JSON.stringify`-safe.
 *   - The trace is immutable post-construction (consumers receive a
 *     `Readonly<BehaviorTrace>` view).
 *   - The contradiction-vectors-emitted + failureMemory-tags slots
 *     default to empty arrays; the tracer does not emit vectors itself
 *     — those come from `runRound`'s rejection routing. Callers that
 *     have access to the rejection bundle can attach a summary via the
 *     `withRejectionAnnotation` helper.
 *
 * Class C (Module 8 formalization). Class B avoided: no problem-source
 * identifiers, shape-family classifiers, or test-suite-identifying
 * labels participate in trace consumer decisions.
 */

import type { CandidateRule } from '../targetedMutator';
import type { TransformationType } from '../techniqueLibrary';
import type { SandboxProblem, SandboxResult } from './sandboxRunner';

/**
 * Compact summary of a contradiction vector emitted during or
 * downstream of the sandbox run. Mirrors the subset of fields the
 * Delta Comparator's `contradictionDelta` formula consumes.
 */
export interface BehaviorTraceContradictionEntry {
  readonly type: string;
  readonly source: string;
  readonly impactScore: number;
}

/**
 * Failure-memory routing summary attached after the IWNF/FNAZ
 * downstream pipeline runs. Optional — present only when the trace is
 * annotated post-routing via `withRejectionAnnotation`.
 */
export interface BehaviorTraceRouteSummary {
  readonly gate: string;
  readonly tags: ReadonlyArray<string>;
}

/**
 * The full per-sandbox-run behavior trace.
 *
 * Field documentation:
 *   - `candidateRuleId`:        opaque candidate id (e.g. "R_abc123"). NO
 *                               problem-source identifier embedded.
 *   - `candidateName`:          human-readable candidate name (audit).
 *   - `transformationType`:     TransformationType enum value (audit;
 *                               not a routing input on its own).
 *   - `programString`:          serialized program AST string from the
 *                               candidate (empty for non-program
 *                               candidates).
 *   - `inputArity`:             # of input patterns the candidate
 *                               expects. Used by Delta Comparator's
 *                               `efficiencyDelta` as a secondary signal.
 *   - `outputPatternKind`:      `PatternTemplate.type` of the candidate's
 *                               output pattern (categorical only;
 *                               not a value).
 *   - `premiseCount`:           # of premises in the source problem.
 *                               Used by Delta Comparator as a cost
 *                               denominator.
 *   - `conclusionLength`:       # of characters in the goal formula
 *                               (cheap structural proxy).
 *   - `derivedFacts`:           outputs the candidate produced
 *                               (length 0 or 1 in this minimal pass —
 *                               candidates produce a single output;
 *                               array shape leaves room for future
 *                               multi-output ops).
 *   - `soundDerivedFacts`:      subset of `derivedFacts` that the
 *                               verifier accepted. When no verifier
 *                               was supplied, this matches
 *                               `derivedFacts` (verifier-unavailable
 *                               is treated as not-rejected, mirroring
 *                               the inline sandbox's `if (verifier)`
 *                               guard).
 *   - `goalReached`:            true iff the candidate produced a
 *                               structurally-equal goal AND no
 *                               soundness rejection occurred. The
 *                               most-direct closure signal.
 *   - `structurallyReachesGoal`:true iff `formulasStructurallyEqual`
 *                               matched, regardless of soundness.
 *   - `contradictionVectorsEmitted`: defaults to empty array. Populated
 *                               via `withRejectionAnnotation` when
 *                               the IWNF/FNAZ downstream routes the
 *                               candidate to failureMemory with an
 *                               attached contradiction vector.
 *   - `failureMemoryRoute`:     optional rejection summary. Populated
 *                               via `withRejectionAnnotation`.
 *   - `comboCount`:             AST node count of the candidate's
 *                               program (echoed from SandboxResult).
 *   - `executionTimeMs`:        wall-clock cost of the sandbox run
 *                               (echoed from SandboxResult).
 *   - `boundedAbort`:           true iff the runner aborted on the
 *                               `maxSteps` pre-check.
 *   - `problemId`:              audit metadata. NEVER read by consumer
 *                               routing logic — see directive Phase 2
 *                               constraint above.
 */
export interface BehaviorTrace {
  readonly candidateRuleId: string;
  readonly candidateName: string;
  readonly transformationType: TransformationType;
  readonly programString: string;
  readonly inputArity: number;
  readonly outputPatternKind: string;
  readonly premiseCount: number;
  readonly conclusionLength: number;
  readonly derivedFacts: ReadonlyArray<string>;
  readonly soundDerivedFacts: ReadonlyArray<string>;
  readonly goalReached: boolean;
  readonly structurallyReachesGoal: boolean;
  readonly contradictionVectorsEmitted: ReadonlyArray<BehaviorTraceContradictionEntry>;
  readonly failureMemoryRoute?: BehaviorTraceRouteSummary;
  readonly comboCount: number;
  readonly executionTimeMs: number;
  readonly boundedAbort: boolean;
  readonly problemId?: string;
}

/**
 * BehaviorTracer — builder + small post-construction annotation helpers.
 *
 * The tracer is stateless: each call to `recordFromSandbox` is
 * independent. Consumers may instantiate a single tracer and reuse it
 * across runs, or instantiate per-run; either is safe.
 */
export class BehaviorTracer {
  /**
   * Build a `BehaviorTrace` from a sandbox result. Captures all
   * primitive-typed fields needed by the Delta Comparator; the
   * contradiction-vectors slot and route summary default to empty/
   * undefined and may be filled later via `withRejectionAnnotation`.
   */
  public recordFromSandbox(
    candidate: CandidateRule,
    problem: SandboxProblem,
    sandboxResult: SandboxResult,
  ): BehaviorTrace {
    const programString =
      candidate.transformation.programString ?? '';
    const outputPatternKind = candidate.outputPattern?.type ?? 'unknown';
    const derivedFacts: string[] =
      sandboxResult.executed && sandboxResult.output !== null
        ? [sandboxResult.output]
        : [];
    // Sound-derived: if executed AND structurally reaches AND
    // (sound===true OR sound===null), the output is in the "accepted"
    // set. sound===false means verifier explicitly rejected →
    // soundDerivedFacts is empty.
    const soundDerivedFacts: string[] =
      derivedFacts.length > 0 &&
      sandboxResult.structurallyReaches &&
      sandboxResult.sound !== false
        ? [sandboxResult.output as string]
        : [];

    const goalReached =
      sandboxResult.structurallyReaches && sandboxResult.sound !== false;

    return {
      candidateRuleId: candidate.ruleId,
      candidateName: candidate.name,
      transformationType: candidate.transformation.type,
      programString,
      inputArity: candidate.inputPatterns.length,
      outputPatternKind,
      premiseCount: problem.premises.length,
      conclusionLength: problem.conclusion.length,
      derivedFacts,
      soundDerivedFacts,
      goalReached,
      structurallyReachesGoal: sandboxResult.structurallyReaches,
      contradictionVectorsEmitted: [],
      // `failureMemoryRoute` left undefined intentionally.
      comboCount: sandboxResult.comboCount,
      executionTimeMs: sandboxResult.executionTimeMs,
      boundedAbort: sandboxResult.boundedAbort,
      problemId: sandboxResult.problemId,
    };
  }
}

/**
 * Return a new trace with contradiction-vector entries and an optional
 * rejection-route summary attached. Pure: does not mutate `original`.
 *
 * Used by the IWNF/FNAZ downstream pipeline after the rejection bundle
 * (contradictionVector + CWE decision + RSG decision) is constructed,
 * to back-annotate the trace for the Delta Comparator and for audit
 * logging.
 */
export function withRejectionAnnotation(
  original: BehaviorTrace,
  entries: ReadonlyArray<BehaviorTraceContradictionEntry>,
  route?: BehaviorTraceRouteSummary,
): BehaviorTrace {
  return {
    ...original,
    contradictionVectorsEmitted: entries,
    failureMemoryRoute: route ?? original.failureMemoryRoute,
  };
}
