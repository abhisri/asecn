/**
 * SandboxRunner — Module 8 "Mutation Sandbox Engine" implementation (VV.30).
 *
 * Original-design lineage:
 *   - `ECN_Clean_Academic_Look.txt` lines 431-482 (Module 8 IWNF):
 *       "Mutation Sandbox Engine: Runs isolated tests of symbolic mutations."
 *   - `ECN_Clean_Academic_Look.txt` lines 1758-1796 (mutation pipeline):
 *       sandbox results feed the Acceptance Gate; rejected mutations route
 *       to FNAZ for weak-novelty incubation.
 *
 * Role in VV.30:
 *   - Factor out the inline sandbox previously embedded in
 *     `discoveryLoop.shadowEvaluateQuarantineEntry` into a standalone,
 *     reusable runner. The runner returns a richer `SandboxResult`
 *     (output / soundness / structural-reach / executed-flag / threw-flag /
 *     comboCount) that the Behavior Tracer + Delta Comparator consume.
 *
 * Isolation contract (per `VV30_SANDBOX_DELTA_MAPPING.md` §A.1):
 *   - Uses a private `ProgramInterpreter` instance per run.
 *   - Never mutates active library, never adds to active `known` facts,
 *     never updates attribution / techniqueId.
 *   - The optional verification handle is read-only — `run()` does not
 *     mutate the verifier state and does not cache outputs back into the
 *     verifier's caller-facing surface.
 *   - Deterministic: no `Math.random`, no `Date.now` in the result (a
 *     time field is allowed for telemetry but does not influence
 *     branching).
 *   - Bounded by `options.maxSteps` (default 16): the runner walks the
 *     candidate's program AST once before execution and aborts with
 *     `boundedAbort=true` if the node count exceeds the budget. The AST
 *     walk itself is bounded — see `countAstNodes` below.
 *
 * Class C (Module 8 formalization) + Class A wiring at downstream
 * consumers. Class B avoided: routing decisions are purely structural;
 * no problem-source identifiers, shape-family classifiers, or
 * test-suite-identifying labels are referenced anywhere in this module.
 *
 * Backward-compat note: the inline sandbox in `discoveryLoop` is wired
 * to delegate to this runner in Phase 4 (per mapping §E build order
 * step 9); the `ShadowOutcome` projection used by FNAZ must remain
 * bit-identical so VV.24 invariants (V1 admits / V2 graduates /
 * V3 reuses) stay green.
 */

import type { CandidateRule } from '../targetedMutator';
import type { ProgramExpr } from '../primitiveDSL';
import { ProgramInterpreter } from '../primitiveDSL';
import { formulasStructurallyEqual } from '../gapAnalyzer';
import type { VerificationService } from '../verificationService';

/**
 * Minimal structural shape for the problem instance the sandbox runs against.
 * Declared locally to avoid a circular import on `discoveryLoop.DiscoveryProblem`.
 * Consumers that already hold a `DiscoveryProblem` may pass it directly;
 * the runner only reads `premises` and `conclusion`. The optional `id` is
 * forwarded into the result as audit metadata (NOT used for branching).
 */
export interface SandboxProblem {
  readonly premises: ReadonlyArray<string>;
  readonly conclusion: string;
  readonly id?: string;
}

/** Bounded-execution + isolation options for a single sandbox run. */
export interface SandboxOptions {
  /**
   * Upper bound on AST node count for the candidate's program. Runs whose
   * program exceeds this budget abort immediately with `boundedAbort=true`
   * and `executed=false`. Default 16 — generous for current Path-B
   * candidates (typical depth ≤ 5), tight enough to reject pathological
   * deeply-nested programs.
   */
  readonly maxSteps?: number;
  /**
   * Optional read-only verification handle. When present, structurally-
   * matched outputs additionally pass through `verifyDerivation`. When
   * absent, the runner reports `sound=null` (verifier-unavailable);
   * downstream consumers treat `sound !== false` as not-rejected.
   */
  readonly verifier?: VerificationService;
}

/**
 * Result of a single sandbox run. All fields are primitive types or
 * arrays of primitives — serializable for trace logging.
 *
 *   - `output`:                program return value (formula string) or
 *                              `null` if the candidate has no program /
 *                              execution returned null.
 *   - `executed`:              `true` iff the program ran to completion
 *                              without throwing and produced a non-null
 *                              output. Mirrors the inline sandbox's
 *                              "applicable" notion.
 *   - `threw`:                 `true` iff the interpreter threw during
 *                              execution (caught locally). Conservative
 *                              fallback: ShadowOutcome maps this to
 *                              `inapplicable`.
 *   - `structurallyReaches`:   `true` iff `executed` AND
 *                              `formulasStructurallyEqual(output, conclusion)`.
 *                              The most-direct goal-reach signal.
 *   - `sound`:                 `true` iff a verifier was supplied and
 *                              accepted `{premises, output}` as a
 *                              valid derivation. `null` if no verifier
 *                              was supplied (verifier-unavailable; the
 *                              ShadowOutcome projection treats this as
 *                              not-rejected, matching the inline
 *                              sandbox's `if (verifier)` guard).
 *                              `false` iff verifier explicitly rejected.
 *   - `comboCount`:            cost proxy — AST node count of the
 *                              candidate's program. Used by the Delta
 *                              Comparator's `efficiencyDelta` formula.
 *   - `boundedAbort`:          `true` iff `maxSteps` was exceeded. The
 *                              runner aborts BEFORE invoking the
 *                              interpreter (pre-check).
 *   - `executionTimeMs`:       wall-clock span between sandbox entry and
 *                              return. Telemetry only; not used for
 *                              branching anywhere.
 *   - `problemId`:             audit echo of the source problem's id
 *                              (forwarded from input; NOT a branch input).
 */
export interface SandboxResult {
  readonly output: string | null;
  readonly executed: boolean;
  readonly threw: boolean;
  readonly structurallyReaches: boolean;
  readonly sound: boolean | null;
  readonly comboCount: number;
  readonly boundedAbort: boolean;
  readonly executionTimeMs: number;
  readonly problemId?: string;
}

/** Default options applied when the caller omits fields. */
export const DEFAULT_SANDBOX_OPTIONS: Required<Pick<SandboxOptions, 'maxSteps'>> = {
  maxSteps: 16,
};

/**
 * Recursively count nodes in a `ProgramExpr` AST. Terminates on any
 * leaf op (INPUT_REF / VAR) and recurses on the structural children of
 * each compound op (NEGATE / BUILD_* / CONTRADICT / EXTRACT_*). Used by
 * the bounded-execution pre-check.
 *
 * Bounded: walks each AST node exactly once with no shared sub-expression
 * cycles (`ProgramExpr` is a tree, not a DAG). Worst-case linear in node
 * count; if a future op kind introduces a list, add a default branch
 * that counts that list's length.
 */
function countAstNodes(expr: ProgramExpr): number {
  // 1 for self.
  let count = 1;
  switch (expr.op) {
    case 'INPUT_REF':
    case 'VAR':
    case 'EXTRACT_CONSEQUENT':
    case 'EXTRACT_ANTECEDENT':
    case 'EXTRACT_LEFT':
    case 'EXTRACT_RIGHT':
    case 'EXTRACT_INNER':
      // Leaf-ish: extract ops reference an input index, not a sub-expr.
      return count;
    case 'NEGATE':
      return count + countAstNodes(expr.target);
    case 'BUILD_IMPLICATION':
    case 'BUILD_DISJUNCTION':
    case 'BUILD_CONJUNCTION':
    case 'CONTRADICT':
      return count + countAstNodes(expr.left) + countAstNodes(expr.right);
    default:
      // Unknown op kind: count as 1. Defensive — keeps the AST walk
      // total even if `PrimitiveOp` is extended in a later module.
      return count;
  }
}

/**
 * `SandboxRunner.run(candidate, problem, options)` executes the
 * candidate's program against the problem's premises in isolation and
 * returns a structured `SandboxResult`. See module-level docblock for
 * the isolation contract.
 *
 * The runner is stateless across calls — a new `ProgramInterpreter` is
 * instantiated for every `run()` invocation. Holding a long-lived
 * `SandboxRunner` instance carries no shared mutable state; the class
 * exists primarily as a typed entry point and a place to centralize
 * the contract.
 */
export class SandboxRunner {
  /**
   * Run one isolation-protected evaluation of `candidate` against
   * `problem`. Never mutates the candidate, the problem, the verifier,
   * or any other handle reachable from the call site.
   */
  public async run(
    candidate: CandidateRule,
    problem: SandboxProblem,
    options: SandboxOptions = {},
  ): Promise<SandboxResult> {
    const startedAtMs = Date.now();
    const maxSteps = options.maxSteps ?? DEFAULT_SANDBOX_OPTIONS.maxSteps;

    const program = candidate.transformation.program;
    if (!program) {
      // Candidate has no executable program (legacy Path-A pattern-derived
      // candidates land here). Report as not-executed, not-threw; the
      // ShadowOutcome projection treats this as `inapplicable`.
      return {
        output: null,
        executed: false,
        threw: false,
        structurallyReaches: false,
        sound: null,
        comboCount: 0,
        boundedAbort: false,
        executionTimeMs: Date.now() - startedAtMs,
        problemId: problem.id,
      };
    }

    const comboCount = countAstNodes(program);
    if (comboCount > maxSteps) {
      // Pre-check abort: the program's AST is larger than the runtime
      // budget. Reject without executing.
      return {
        output: null,
        executed: false,
        threw: false,
        structurallyReaches: false,
        sound: null,
        comboCount,
        boundedAbort: true,
        executionTimeMs: Date.now() - startedAtMs,
        problemId: problem.id,
      };
    }

    // Isolation: fresh interpreter per run, no shared bindings table,
    // premises array passed by value-copy to defend against in-program
    // mutation attempts (current `ProgramInterpreter.execute` does not
    // mutate its inputs, but the defensive copy guarantees future op
    // kinds cannot violate the contract retroactively).
    const interpreter = new ProgramInterpreter();
    const premisesCopy = [...problem.premises];

    let output: string | null = null;
    let threw = false;
    try {
      output = interpreter.execute(program, premisesCopy);
    } catch {
      threw = true;
      output = null;
    }

    const executed = !threw && output !== null;
    const structurallyReaches =
      executed && output !== null
        ? formulasStructurallyEqual(output, problem.conclusion)
        : false;

    let sound: boolean | null = null;
    if (executed && structurallyReaches && options.verifier && output !== null) {
      try {
        const verifyResult = await options.verifier.verifyDerivation({
          premises: premisesCopy,
          conclusion: output,
        });
        sound = verifyResult.valid;
      } catch {
        // Verifier threw — mirror the inline sandbox's conservative
        // handling: treat as `inapplicable` by reporting `executed=false`.
        // We model this here as `sound=null` + a downstream projection
        // step (see `projectToShadowOutcome` below) that returns
        // `inapplicable` when the verifier was requested but threw.
        sound = null;
        return {
          output,
          executed: false,
          threw: false,
          structurallyReaches,
          sound,
          comboCount,
          boundedAbort: false,
          executionTimeMs: Date.now() - startedAtMs,
          problemId: problem.id,
        };
      }
    }

    return {
      output,
      executed,
      threw,
      structurallyReaches,
      sound,
      comboCount,
      boundedAbort: false,
      executionTimeMs: Date.now() - startedAtMs,
      problemId: problem.id,
    };
  }
}

/**
 * Project a `SandboxResult` to the legacy `ShadowOutcome` taxonomy
 * (`pass | fail | inapplicable`) for FNAZ-side callers that have not
 * yet been migrated to read the richer result. Preserves the inline
 * sandbox's mapping bit-identical:
 *
 *   - !executed (including !program / threw / null-output / boundedAbort
 *     / verifier-threw) → 'inapplicable'
 *   - executed && !structurallyReaches            → 'fail'
 *   - executed && structurallyReaches && sound===false → 'fail'
 *   - executed && structurallyReaches && sound!==false → 'pass'
 *     (where sound===null means no verifier supplied; matches inline
 *      sandbox's `if (verifier)` skip)
 */
export type ShadowOutcomeProjection = 'pass' | 'fail' | 'inapplicable';

export function projectToShadowOutcome(result: SandboxResult): ShadowOutcomeProjection {
  if (!result.executed) return 'inapplicable';
  if (!result.structurallyReaches) return 'fail';
  if (result.sound === false) return 'fail';
  return 'pass';
}
