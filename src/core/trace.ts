/**
 * TraceCollector — structured per-step logging for L6 vertical crucible (OI-ECN-067)
 *
 * Added 2026-04-18 as the foundation of Stage 1 instrumentation. Every
 * discovery-loop step + reasoning-engine forward-chain iteration emits a
 * TraceStep; each problem run produces a ProblemTrace that can be dumped to
 * disk as JSON for post-run analysis, ablation comparison, and failure
 * reproduction.
 *
 * Design goals (from L5_VERTICAL_SLICE_DESIGN.md / L6 design notes):
 *  - Never blind: every decision the engine makes leaves a trace entry
 *  - Ablation-friendly: traces from baseline vs no-reentry vs depth=3 runs
 *    should be mechanically comparable
 *  - Repro-capable: failure dumps contain enough state to replay deterministically
 *  - Zero-cost when disabled (trace collector optional; null = no logging)
 */
import { TransformationType } from './techniqueLibrary';

export type FailureType =
  | 'NO_TRANSFORMATION_FOUND'   // gap analyzer returned UNKNOWN or 0 candidates
  | 'DEPTH_LIMIT'               // enumeration depth exhausted
  | 'LOOP_DETECTED'             // visited-state tracking caught a cycle
  | 'NO_VALID_PATH'             // forward chainer tried all techniques + fact-pairs; no progress
  | 'TIMEOUT'                   // hard-cap attempts hit
  | 'GGMV_BLOCKED'              // GoalGuard denied discovery + no unlock conditions fired
  | 'PROMOTION_REJECTED'        // candidate synthesized but EUCE / regression / generalization rejected it
  | 'UNKNOWN';

/**
 * One step in a problem's trace. Emitted by both:
 *   - ReasoningEngine.attempt inner loop (technique-application attempts)
 *   - DiscoveryLoop.runRound milestones (gap analyzed, candidates generated, etc.)
 */
export interface TraceStep {
  step: number;                              // monotonic per-problem counter
  kind: 'chain' | 'gap_analysis' | 'candidate_gen' | 'verify' | 'promote' | 'block' | 'reentry';
  factsBefore: string[];                     // known set before this step
  factsAfter: string[];                      // known set after this step (may equal factsBefore)
  techniqueTried?: string;                   // technique id/name attempted this step (chain kind)
  candidateCount?: number;                   // how many candidates available at this step (branching factor)
  selectedTransformation?: TransformationType;
  success: boolean;                          // did this step make progress?
  deadEnd: boolean;                          // step produced no new facts despite trying
  notes?: string;                            // human-readable annotation
}

/**
 * Per-problem trace + summary stats. One of these per problem per run.
 */
export interface ProblemTrace {
  problemId: string;
  level: number;
  premises: string[];
  goal: string;

  // Run context — critical for reproducibility + ablation attribution
  seed: number;
  maxDepth: number;
  flags: Record<string, boolean>;
  timestamp: number;

  // Raw trace
  steps: TraceStep[];

  // Derived summary statistics
  transformationCounts: Record<string, number>;   // tried per transformation type
  firstSuccessAtDepth: number | null;              // depth at which first successful derivation occurred
  stepsToSolution: number | null;                  // length of the path that worked
  deadEndsHit: number;                             // count of wasted attempts
  branchingFactorMax: number;                      // max candidates considered in any one step
  branchingFactorAvg: number;                      // average across all steps
  reentryInvocations: number;                      // how many times runMaintenance fired for this problem

  // Outcome
  solved: boolean;
  failureType?: FailureType;
  finalSequence: string[];                         // technique ids/names in the successful path (or last-tried path if failed)

  // One-line summary for scan output
  summary: string;
}

/**
 * Minimal repro dump emitted on failure. Enough to rerun the exact problem
 * under the same seed + flags and reproduce the trace deterministically.
 */
export interface ReproDump {
  problemId: string;
  premises: string[];
  goal: string;
  level: number;
  seed: number;
  maxDepth: number;
  flags: Record<string, boolean>;
  failureType: FailureType;
  finalSequence: string[];
  stepsTaken: number;
  timestamp: number;
}

/**
 * Collector — call record() at each decision point; call finalize() to emit the summary.
 * Safe to construct and discard; if no record() calls, produces an empty trace.
 */
export class TraceCollector {
  private steps: TraceStep[] = [];
  private stepCounter = 0;
  private transformationCounts: Record<string, number> = {};
  private firstSuccessAtDepth: number | null = null;
  private deadEndsHit = 0;
  private reentryInvocations = 0;
  private branchingFactors: number[] = [];

  constructor(
    public readonly problemId: string,
    public readonly level: number,
    public readonly premises: string[],
    public readonly goal: string,
    public readonly seed: number,
    public readonly maxDepth: number,
    public readonly flags: Record<string, boolean>
  ) {}

  record(step: Omit<TraceStep, 'step'>): void {
    this.stepCounter++;
    const fullStep: TraceStep = { step: this.stepCounter, ...step };
    this.steps.push(fullStep);

    if (step.selectedTransformation) {
      const key = step.selectedTransformation;
      this.transformationCounts[key] = (this.transformationCounts[key] || 0) + 1;
    }
    if (step.candidateCount !== undefined) {
      this.branchingFactors.push(step.candidateCount);
    }
    if (step.success && this.firstSuccessAtDepth === null && step.kind === 'chain') {
      this.firstSuccessAtDepth = this.stepCounter;
    }
    if (step.deadEnd) {
      this.deadEndsHit++;
    }
    if (step.kind === 'reentry') {
      this.reentryInvocations++;
    }
  }

  /**
   * Compute summary + return finalized ProblemTrace.
   */
  finalize(params: {
    solved: boolean;
    failureType?: FailureType;
    finalSequence: string[];
    stepsToSolution: number | null;
  }): ProblemTrace {
    const bfMax = this.branchingFactors.length ? Math.max(...this.branchingFactors) : 0;
    const bfAvg = this.branchingFactors.length
      ? this.branchingFactors.reduce((a, b) => a + b, 0) / this.branchingFactors.length
      : 0;

    const outcomeStr = params.solved ? 'PASS' : (params.failureType || 'FAIL');
    const summary = `${this.problemId} | L${this.level} | ${outcomeStr} | steps=${this.stepCounter} | dead=${this.deadEndsHit} | depth=${this.maxDepth} | seed=${this.seed}`;

    return {
      problemId: this.problemId,
      level: this.level,
      premises: this.premises,
      goal: this.goal,
      seed: this.seed,
      maxDepth: this.maxDepth,
      flags: this.flags,
      timestamp: Date.now(),

      steps: this.steps,
      transformationCounts: this.transformationCounts,
      firstSuccessAtDepth: this.firstSuccessAtDepth,
      stepsToSolution: params.stepsToSolution,
      deadEndsHit: this.deadEndsHit,
      branchingFactorMax: bfMax,
      branchingFactorAvg: bfAvg,
      reentryInvocations: this.reentryInvocations,

      solved: params.solved,
      failureType: params.failureType,
      finalSequence: params.finalSequence,

      summary
    };
  }

  /**
   * Extract a minimal repro dump from the current collector state.
   */
  toRepro(failureType: FailureType, finalSequence: string[]): ReproDump {
    return {
      problemId: this.problemId,
      premises: this.premises,
      goal: this.goal,
      level: this.level,
      seed: this.seed,
      maxDepth: this.maxDepth,
      flags: this.flags,
      failureType,
      finalSequence,
      stepsTaken: this.stepCounter,
      timestamp: Date.now()
    };
  }
}
