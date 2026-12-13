/**
 * Generic Typed Executable Procedure AST, Primitive Registry Contracts, and
 * Serializable Artifact/Library Types (`src/learning/`).
 *
 * Strictly domain-agnostic: zero visual, spatial, arithmetic, or other
 * domain-specific imports or semantics live in this module. Domains inject
 * their own type names, elementary operations, scalar constants, and training
 * feedback scorers via `PrimitiveRegistry`.
 *
 * Epistemic boundary:
 *   Procedures verified only on finite teaching examples carry
 *   `validationScope.kind = 'finite-empirical-examples'` and status
 *   `'empirical-pass'` (or `'empirical-partial'`), never mislabeled as
 *   universally proved formal theorems.
 */

export type ProcType = string;

export type ProcScalar = number | boolean | string | null;

export type ProcExpr =
  | {
      readonly kind: 'param';
      readonly name: string;
      readonly type: ProcType;
    }
  | {
      readonly kind: 'var';
      readonly name: string;
      readonly type: ProcType;
    }
  | {
      readonly kind: 'const';
      readonly value: ProcScalar;
      readonly type: ProcType;
    }
  | {
      readonly kind: 'prim';
      readonly op: string;
      readonly args: readonly ProcExpr[];
      readonly type: ProcType;
    }
  | {
      readonly kind: 'call_proc';
      readonly procId: string;
      readonly args: readonly ProcExpr[];
      readonly type: ProcType;
    }
  | {
      readonly kind: 'let';
      readonly name: string;
      readonly value: ProcExpr;
      readonly body: ProcExpr;
      readonly type: ProcType;
    }
  | {
      readonly kind: 'if';
      readonly cond: ProcExpr;
      readonly thenBranch: ProcExpr;
      readonly elseBranch: ProcExpr;
      readonly type: ProcType;
    }
  | {
      readonly kind: 'filter';
      readonly list: ProcExpr;
      readonly itemVar: string;
      readonly itemType: ProcType;
      readonly predicate: ProcExpr;
      readonly type: ProcType;
    }
  | {
      readonly kind: 'map';
      readonly list: ProcExpr;
      readonly itemVar: string;
      readonly itemType: ProcType;
      readonly mapper: ProcExpr;
      readonly type: ProcType;
    }
  | {
      readonly kind: 'reduce';
      readonly list: ProcExpr;
      readonly itemVar: string;
      readonly itemType: ProcType;
      readonly accVar: string;
      readonly init: ProcExpr;
      readonly reducer: ProcExpr;
      readonly type: ProcType;
    };

export interface ProcParamSpec {
  readonly name: string;
  readonly type: ProcType;
}

export interface PrimitiveOpSpec {
  readonly op: string;
  readonly family:
    | 'input_access'
    | 'scalar_logic'
    | 'collection'
    | 'spatial_access'
    | 'data_construction';
  readonly argTypes: readonly ProcType[];
  readonly returnType: ProcType;
  readonly description: string;
  /** Optional generic category tag for typed synthesis (never a task answer). */
  readonly role?:
    | 'comparison'
    | 'boolean_unary'
    | 'boolean_binary'
    | 'arithmetic_unary'
    | 'arithmetic_binary'
    | 'reducer_binary'
    | 'list_is_empty'
    | 'option_is_null'
    | 'list_head'
    | 'record_constructor'
    | 'empty_constructor';
  /** True for commutative binary ops (e.g. add, mul) to avoid symmetric duplicate synthesis. */
  readonly commutative?: boolean;
  /** Optional dual operator name for generic polarity-flip mutation (e.g. lt <-> gt). */
  readonly dualOp?: string;
  readonly execute: (args: readonly unknown[]) => unknown;
}

export interface TypedConstantSpec {
  readonly value: ProcScalar;
  readonly type: ProcType;
}

export interface PrimitiveRegistry {
  readonly domainId: string;
  readonly floorVersion: string;
  readonly operations: readonly PrimitiveOpSpec[];
  readonly constants: readonly TypedConstantSpec[];
  /** Element type lookup for generic list types (e.g. `'list<coord>' -> 'coord'`). */
  readonly listElementType: (listType: ProcType) => ProcType | null;
  /** Constructs the list type name for an element type (e.g. `'num' -> 'list<num>'`). */
  readonly makeListType: (elemType: ProcType) => ProcType;
  /** Canonical behavioral fingerprint for observational-equivalence deduplication. */
  readonly fingerprintValue: (value: unknown) => string;
}

export interface ExecutionBudget {
  readonly maxSteps: number;
  readonly maxCollectionItems: number;
  readonly maxCallDepth: number;
}

export interface ProcCallTraceEntry {
  readonly procId: string;
  readonly depth: number;
  readonly stepsUsed: number;
}

export type ExecutionErrorCode =
  | 'UNKNOWN_PRIMITIVE'
  | 'UNBOUND_VARIABLE'
  | 'MISSING_OR_INACTIVE_DEPENDENCY'
  | 'TYPE_ERROR'
  | 'STEP_BUDGET_EXCEEDED'
  | 'COLLECTION_BUDGET_EXCEEDED'
  | 'CALL_DEPTH_EXCEEDED'
  | 'RUNTIME_ERROR';

export interface ExecutionResult {
  readonly ok: boolean;
  readonly value?: unknown;
  readonly errorCode?: ExecutionErrorCode;
  readonly errorMessage?: string;
  readonly stepsUsed: number;
  readonly maxCollectionSeen: number;
  readonly calledProcIds: readonly string[];
  readonly callTrace: readonly ProcCallTraceEntry[];
}

export type ProcedureEpistemicStatus =
  | 'empirical-pass'
  | 'empirical-partial'
  | 'taught';

export type ProcedureLifecycleState = 'active' | 'dormant' | 'disabled';

export interface ObservedFailureRecord {
  readonly exampleId: string;
  readonly summary: string;
  readonly tags: readonly string[];
}

export interface AcquiredProcedure {
  readonly id: string;
  readonly name: string;
  readonly domainId: string;
  readonly primitiveFloorVersion: string;
  readonly params: readonly ProcParamSpec[];
  readonly returnType: ProcType;
  readonly body: ProcExpr;
  readonly prettyBody: string;
  readonly astSize: number;
  /** Direct retained procedure IDs invoked via `call_proc` in `body`. */
  readonly dependencyIds: readonly string[];
  readonly status: ProcedureEpistemicStatus;
  readonly validationScope: {
    readonly kind: 'finite-empirical-examples';
    readonly lessonId: string;
    readonly passedExamples: number;
    readonly totalExamples: number;
    readonly notes: string;
    /** A finite pass can still depend on an unsettled helper choice. */
    readonly provisional?: 'UNRESOLVED_CAP_REACHED' | 'INCOMPLETE';
  };
  lifecycleState: ProcedureLifecycleState;
  readonly acquisitionMeta: {
    readonly method: 'synthesized' | 'parameter-adapted' | 'taught';
    readonly candidatesEvaluated: number;
    readonly candidateExecutionsUsed: number;
    readonly preprocessingExecutionsUsed: number;
    /** Exact sum: `candidateExecutionsUsed + preprocessingExecutionsUsed`. */
    readonly executionsUsed: number;
    readonly elapsedMs: number;
    readonly failureCluesUsed: readonly string[];
    readonly alternativeValidCount: number;
    readonly alternativePrettyBodies: readonly string[];
  };
  readonly observedFailures: ObservedFailureRecord[];
}

export interface DormantFailureEntry {
  readonly lessonId: string;
  readonly prettyBody: string;
  readonly body: ProcExpr;
  readonly score: number;
  readonly failureTags: readonly string[];
  readonly summary: string;
}

export interface ProcedureLibraryFreeze {
  readonly version: 'ECN-PROC-LIBRARY-1';
  readonly domainId: string;
  readonly primitiveFloorVersion: string;
  readonly nextId: number;
  readonly procedures: readonly AcquiredProcedure[];
  readonly dormantFailures: readonly DormantFailureEntry[];
}

/**
 * Runtime prediction request — intentionally omits expected answers so
 * candidate execution can never inspect ground truth.
 */
export interface PredictionRequest<TObs = unknown, TQuery = unknown> {
  readonly observation: TObs;
  readonly query: TQuery;
}

/**
 * Training example visible ONLY to the teacher/evaluator, never passed to
 * candidate execution.
 */
export interface TrainingExample<
  TObs = unknown,
  TQuery = unknown,
  TExpected = unknown,
> {
  readonly id: string;
  readonly observation: TObs;
  readonly query: TQuery;
  readonly expected: TExpected;
  readonly note?: string;
}

export interface OutputEvaluation {
  readonly exactMatch: boolean;
  /** Continuous [0..1] quality score guiding feedback-directed search. */
  readonly score: number;
  /** Structured failure clues (e.g. 'polarity_inverted', 'empty_input_unhandled'). */
  readonly failureTags: readonly string[];
  readonly summary: string;
}
