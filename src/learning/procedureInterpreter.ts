/**
 * Bounded Typed Procedure Interpreter & Serializable Procedure Library
 * (`src/learning/procedureInterpreter.ts`).
 *
 * Strictly domain-agnostic: zero domain/vision imports.
 * Enforces explicit execution step, collection-iteration, and call-depth
 * budgets, resolves `call_proc` references dynamically against active retained
 * procedures in `ProcedureLibrary`, and never receives expected answers.
 */

import {
  AcquiredProcedure,
  DormantFailureEntry,
  ExecutionBudget,
  ExecutionErrorCode,
  ExecutionResult,
  PredictionRequest,
  PrimitiveOpSpec,
  PrimitiveRegistry,
  ProcCallTraceEntry,
  ProcExpr,
  ProcParamSpec,
  ProcedureLibraryFreeze,
  ProcedureLifecycleState,
} from './procedureTypes';

export const DEFAULT_EXECUTION_BUDGET: ExecutionBudget = Object.freeze({
  maxSteps: 120_000,
  maxCollectionItems: 4_096,
  maxCallDepth: 8,
});

// ── AST Analysis & Pretty-Printing Utilities ─────────────────────────────────

export function countAstNodes(expr: ProcExpr): number {
  switch (expr.kind) {
    case 'param':
    case 'var':
    case 'const':
      return 1;
    case 'prim':
    case 'call_proc':
      return 1 + expr.args.reduce((sum, a) => sum + countAstNodes(a), 0);
    case 'let':
      return 1 + countAstNodes(expr.value) + countAstNodes(expr.body);
    case 'if':
      return (
        1 +
        countAstNodes(expr.cond) +
        countAstNodes(expr.thenBranch) +
        countAstNodes(expr.elseBranch)
      );
    case 'filter':
      return 1 + countAstNodes(expr.list) + countAstNodes(expr.predicate);
    case 'map':
      return 1 + countAstNodes(expr.list) + countAstNodes(expr.mapper);
    case 'reduce':
      return (
        1 +
        countAstNodes(expr.list) +
        countAstNodes(expr.init) +
        countAstNodes(expr.reducer)
      );
  }
}

export function extractDependencies(expr: ProcExpr): string[] {
  const deps = new Set<string>();
  const walk = (node: ProcExpr): void => {
    switch (node.kind) {
      case 'param':
      case 'var':
      case 'const':
        return;
      case 'prim':
        for (const a of node.args) walk(a);
        return;
      case 'call_proc':
        deps.add(node.procId);
        for (const a of node.args) walk(a);
        return;
      case 'let':
        walk(node.value);
        walk(node.body);
        return;
      case 'if':
        walk(node.cond);
        walk(node.thenBranch);
        walk(node.elseBranch);
        return;
      case 'filter':
        walk(node.list);
        walk(node.predicate);
        return;
      case 'map':
        walk(node.list);
        walk(node.mapper);
        return;
      case 'reduce':
        walk(node.list);
        walk(node.init);
        walk(node.reducer);
        return;
    }
  };
  walk(expr);
  return [...deps].sort();
}

export function prettyPrintExpr(expr: ProcExpr): string {
  switch (expr.kind) {
    case 'param':
    case 'var':
      return expr.name;
    case 'const':
      return expr.value === null
        ? 'null'
        : typeof expr.value === 'string'
          ? JSON.stringify(expr.value)
          : String(expr.value);
    case 'prim':
      return `${expr.op}(${expr.args.map(prettyPrintExpr).join(', ')})`;
    case 'call_proc':
      return `call[${expr.procId}](${expr.args.map(prettyPrintExpr).join(', ')})`;
    case 'let':
      return `let ${expr.name} = ${prettyPrintExpr(expr.value)} in ${prettyPrintExpr(expr.body)}`;
    case 'if':
      return `if ${prettyPrintExpr(expr.cond)} then ${prettyPrintExpr(expr.thenBranch)} else ${prettyPrintExpr(expr.elseBranch)}`;
    case 'filter':
      return `filter(${prettyPrintExpr(expr.list)}, ${expr.itemVar} => ${prettyPrintExpr(expr.predicate)})`;
    case 'map':
      return `map(${prettyPrintExpr(expr.list)}, ${expr.itemVar} => ${prettyPrintExpr(expr.mapper)})`;
    case 'reduce':
      return `reduce(${prettyPrintExpr(expr.list)}, ${prettyPrintExpr(expr.init)}, (${expr.accVar}, ${expr.itemVar}) => ${prettyPrintExpr(expr.reducer)})`;
  }
}

export function canonicalExprKey(expr: ProcExpr): string {
  return prettyPrintExpr(expr);
}

// ── Serializable Procedure Library ───────────────────────────────────────────

function deepCloneJson<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

export class ProcedureLibrary {
  readonly domainId: string;
  readonly primitiveFloorVersion: string;
  private nextId = 1;
  private readonly procedures = new Map<string, AcquiredProcedure>();
  private dormantFailures: DormantFailureEntry[] = [];
  private readonly maxDormantFailures: number;

  constructor(
    domainId: string,
    primitiveFloorVersion: string,
    maxDormantFailures = 16,
  ) {
    this.domainId = domainId;
    this.primitiveFloorVersion = primitiveFloorVersion;
    this.maxDormantFailures = maxDormantFailures;
  }

  allocateId(prefix: string): string {
    const id = `${prefix}_${this.nextId}`;
    this.nextId++;
    return id;
  }

  addProcedure(proc: AcquiredProcedure, registry?: PrimitiveRegistry): AcquiredProcedure {
    const cloned = deepCloneJson(proc);
    if (registry) {
      const check = validateProcExpr(cloned.body, cloned.params, this, registry);
      if (!check.ok) {
        throw new Error(
          `Refused malformed procedure ${cloned.id}: ${check.errorCode} (${check.errorMessage})`,
        );
      }
      if (check.inferredType !== cloned.returnType) {
        throw new Error(
          `Refused procedure ${cloned.id}: body type ${check.inferredType} !== returnType ${cloned.returnType}`,
        );
      }
    }
    this.procedures.set(cloned.id, cloned);
    return deepCloneJson(cloned);
  }

  getProcedure(id: string): AcquiredProcedure | undefined {
    const p = this.procedures.get(id);
    return p ? deepCloneJson(p) : undefined;
  }

  getActiveProcedures(): AcquiredProcedure[] {
    return [...this.procedures.values()]
      .filter((p) => p.lifecycleState === 'active')
      .map((p) => deepCloneJson(p));
  }

  getAllProcedures(): AcquiredProcedure[] {
    return [...this.procedures.values()].map((p) => deepCloneJson(p));
  }

  /**
   * Direct lookup used internally by the interpreter without cloning on hot
   * execution paths; returns undefined if missing or not active.
   */
  resolveActiveForExecution(id: string): AcquiredProcedure | undefined {
    const p = this.procedures.get(id);
    if (!p || p.lifecycleState !== 'active') return undefined;
    return p;
  }

  setLifecycleState(id: string, state: ProcedureLifecycleState): boolean {
    const p = this.procedures.get(id);
    if (!p) return false;
    p.lifecycleState = state;
    return true;
  }

  recordObservedFailure(
    id: string,
    exampleId: string,
    summary: string,
    tags: readonly string[],
  ): void {
    const p = this.procedures.get(id);
    if (!p) return;
    p.observedFailures.push({ exampleId, summary, tags: [...tags] });
  }

  recordDormantFailure(entry: DormantFailureEntry): void {
    this.dormantFailures.push(deepCloneJson(entry));
    if (this.dormantFailures.length > this.maxDormantFailures) {
      // Keep highest-scoring recent promising failures within bounded store
      this.dormantFailures.sort((a, b) => b.score - a.score);
      this.dormantFailures = this.dormantFailures.slice(0, this.maxDormantFailures);
    }
  }

  getDormantFailures(): DormantFailureEntry[] {
    return deepCloneJson(this.dormantFailures);
  }

  exportFreeze(): ProcedureLibraryFreeze {
    return deepCloneJson({
      version: 'ECN-PROC-LIBRARY-1',
      domainId: this.domainId,
      primitiveFloorVersion: this.primitiveFloorVersion,
      nextId: this.nextId,
      procedures: [...this.procedures.values()],
      dormantFailures: this.dormantFailures,
    });
  }

  importFreeze(freeze: ProcedureLibraryFreeze, registry?: PrimitiveRegistry): void {
    if (freeze.version !== 'ECN-PROC-LIBRARY-1') {
      throw new Error(`Unsupported ProcedureLibraryFreeze version: ${String(freeze.version)}`);
    }
    if (freeze.domainId !== this.domainId) {
      throw new Error(
        `Domain mismatch on importFreeze: library=${this.domainId}, freeze=${freeze.domainId}`,
      );
    }
    if (freeze.primitiveFloorVersion !== this.primitiveFloorVersion) {
      throw new Error(
        `Primitive floor version mismatch: library=${this.primitiveFloorVersion}, freeze=${freeze.primitiveFloorVersion}`,
      );
    }
    // Load into a staging map first so invalid freezes fail transactionally when registry is provided
    const staged = new Map<string, AcquiredProcedure>();
    for (const proc of freeze.procedures) {
      staged.set(proc.id, deepCloneJson(proc));
    }
    if (registry) {
      const tempLib = new ProcedureLibrary(
        this.domainId,
        this.primitiveFloorVersion,
        this.maxDormantFailures,
      );
      tempLib.nextId = freeze.nextId;
      for (const [id, p] of staged.entries()) {
        tempLib.procedures.set(id, p);
      }
      const opMap = buildOpMap(registry);
      for (const proc of staged.values()) {
        if (proc.lifecycleState !== 'active') continue;
        const check = validateProcExpr(proc.body, proc.params, tempLib, registry, opMap);
        if (!check.ok) {
          throw new Error(
            `Refused malformed loaded procedure ${proc.id}: ${check.errorCode} (${check.errorMessage})`,
          );
        }
        if (check.inferredType !== proc.returnType) {
          throw new Error(
            `Refused loaded procedure ${proc.id}: body type ${check.inferredType} !== returnType ${proc.returnType}`,
          );
        }
      }
    }
    this.procedures.clear();
    this.nextId = freeze.nextId;
    for (const [id, p] of staged.entries()) {
      this.procedures.set(id, p);
    }
    this.dormantFailures = deepCloneJson([...freeze.dormantFailures]);
  }
}

// ── Bounded Typed Interpreter ────────────────────────────────────────────────

class InterpreterAbort extends Error {
  readonly code: ExecutionErrorCode;
  constructor(code: ExecutionErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

interface ExecState {
  stepsUsed: number;
  maxCollectionSeen: number;
  readonly calledProcIds: Set<string>;
  readonly callTrace: ProcCallTraceEntry[];
  readonly opMap: ReadonlyMap<string, PrimitiveOpSpec>;
  readonly library: ProcedureLibrary;
  readonly budget: ExecutionBudget;
}

function evalNode(
  expr: ProcExpr,
  env: ReadonlyMap<string, unknown>,
  depth: number,
  state: ExecState,
): unknown {
  state.stepsUsed++;
  if (state.stepsUsed > state.budget.maxSteps) {
    throw new InterpreterAbort(
      'STEP_BUDGET_EXCEEDED',
      `Exceeded maxSteps (${state.budget.maxSteps})`,
    );
  }

  switch (expr.kind) {
    case 'param':
    case 'var': {
      if (!env.has(expr.name)) {
        throw new InterpreterAbort('UNBOUND_VARIABLE', `Unbound symbol: ${expr.name}`);
      }
      return env.get(expr.name);
    }

    case 'const':
      return expr.value;

    case 'prim': {
      const spec = state.opMap.get(expr.op);
      if (!spec) {
        throw new InterpreterAbort('UNKNOWN_PRIMITIVE', `Unknown primitive: ${expr.op}`);
      }
      if (expr.args.length !== spec.argTypes.length) {
        throw new InterpreterAbort(
          'TYPE_ERROR',
          `Primitive ${expr.op} expects ${spec.argTypes.length} arg(s), got ${expr.args.length}`,
        );
      }
      const argVals = expr.args.map((a) => evalNode(a, env, depth, state));
      for (let i = 0; i < spec.argTypes.length; i++) {
        const expectedT = spec.argTypes[i];
        const actualV = argVals[i];
        if (expectedT === 'num' && (typeof actualV !== 'number' || !Number.isFinite(actualV))) {
          throw new InterpreterAbort(
            'TYPE_ERROR',
            `Primitive ${expr.op} arg[${i}] expects finite num, got ${typeof actualV}`,
          );
        }
        if (expectedT === 'bool' && typeof actualV !== 'boolean') {
          throw new InterpreterAbort(
            'TYPE_ERROR',
            `Primitive ${expr.op} arg[${i}] expects bool, got ${typeof actualV}`,
          );
        }
        if ((expectedT === 'str' || expectedT === 'string') && typeof actualV !== 'string') {
          throw new InterpreterAbort(
            'TYPE_ERROR',
            `Primitive ${expr.op} arg[${i}] expects ${expectedT}, got ${typeof actualV}`,
          );
        }
      }
      try {
        const out = spec.execute(argVals);
        if (spec.returnType === 'num' && (typeof out !== 'number' || !Number.isFinite(out))) {
          throw new InterpreterAbort(
            'RUNTIME_ERROR',
            `Primitive ${expr.op} produced non-finite num: ${String(out)}`,
          );
        }
        if (Array.isArray(out) && out.length > state.maxCollectionSeen) {
          state.maxCollectionSeen = out.length;
          if (out.length > state.budget.maxCollectionItems) {
            throw new InterpreterAbort(
              'COLLECTION_BUDGET_EXCEEDED',
              `Collection size ${out.length} exceeds limit ${state.budget.maxCollectionItems}`,
            );
          }
        }
        return out;
      } catch (err) {
        if (err instanceof InterpreterAbort) throw err;
        throw new InterpreterAbort(
          'RUNTIME_ERROR',
          `Primitive ${expr.op} threw: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    case 'call_proc': {
      if (depth + 1 > state.budget.maxCallDepth) {
        throw new InterpreterAbort(
          'CALL_DEPTH_EXCEEDED',
          `Exceeded maxCallDepth (${state.budget.maxCallDepth}) calling ${expr.procId}`,
        );
      }
      const proc = state.library.resolveActiveForExecution(expr.procId);
      if (!proc) {
        throw new InterpreterAbort(
          'MISSING_OR_INACTIVE_DEPENDENCY',
          `Retained procedure ${expr.procId} is missing or inactive`,
        );
      }
      if (expr.args.length !== proc.params.length) {
        throw new InterpreterAbort(
          'TYPE_ERROR',
          `Procedure ${expr.procId} expects ${proc.params.length} args, got ${expr.args.length}`,
        );
      }
      const argVals = expr.args.map((a) => evalNode(a, env, depth, state));
      const childEnv = new Map<string, unknown>();
      for (let i = 0; i < proc.params.length; i++) {
        childEnv.set(proc.params[i].name, argVals[i]);
      }
      const stepsBefore = state.stepsUsed;
      state.calledProcIds.add(proc.id);
      const res = evalNode(proc.body, childEnv, depth + 1, state);
      state.callTrace.push({
        procId: proc.id,
        depth: depth + 1,
        stepsUsed: state.stepsUsed - stepsBefore,
      });
      return res;
    }

    case 'let': {
      const val = evalNode(expr.value, env, depth, state);
      const nextEnv = new Map(env);
      nextEnv.set(expr.name, val);
      return evalNode(expr.body, nextEnv, depth, state);
    }

    case 'if': {
      const cond = evalNode(expr.cond, env, depth, state);
      if (typeof cond !== 'boolean') {
        throw new InterpreterAbort('TYPE_ERROR', `Expected boolean condition, got ${typeof cond}`);
      }
      return cond
        ? evalNode(expr.thenBranch, env, depth, state)
        : evalNode(expr.elseBranch, env, depth, state);
    }

    case 'filter': {
      const listVal = evalNode(expr.list, env, depth, state);
      if (!Array.isArray(listVal)) {
        throw new InterpreterAbort('TYPE_ERROR', 'filter expects a list');
      }
      if (listVal.length > state.budget.maxCollectionItems) {
        throw new InterpreterAbort(
          'COLLECTION_BUDGET_EXCEEDED',
          `filter input length ${listVal.length} exceeds ${state.budget.maxCollectionItems}`,
        );
      }
      if (listVal.length > state.maxCollectionSeen) {
        state.maxCollectionSeen = listVal.length;
      }
      const out: unknown[] = [];
      const itemEnv = new Map(env);
      for (let i = 0; i < listVal.length; i++) {
        itemEnv.set(expr.itemVar, listVal[i]);
        const keep = evalNode(expr.predicate, itemEnv, depth, state);
        if (typeof keep !== 'boolean') {
          throw new InterpreterAbort('TYPE_ERROR', 'filter predicate must return boolean');
        }
        if (keep) out.push(listVal[i]);
      }
      return out;
    }

    case 'map': {
      const listVal = evalNode(expr.list, env, depth, state);
      if (!Array.isArray(listVal)) {
        throw new InterpreterAbort('TYPE_ERROR', 'map expects a list');
      }
      if (listVal.length > state.budget.maxCollectionItems) {
        throw new InterpreterAbort(
          'COLLECTION_BUDGET_EXCEEDED',
          `map input length ${listVal.length} exceeds ${state.budget.maxCollectionItems}`,
        );
      }
      if (listVal.length > state.maxCollectionSeen) {
        state.maxCollectionSeen = listVal.length;
      }
      const out: unknown[] = new Array(listVal.length);
      const itemEnv = new Map(env);
      for (let i = 0; i < listVal.length; i++) {
        itemEnv.set(expr.itemVar, listVal[i]);
        out[i] = evalNode(expr.mapper, itemEnv, depth, state);
      }
      return out;
    }

    case 'reduce': {
      const listVal = evalNode(expr.list, env, depth, state);
      if (!Array.isArray(listVal)) {
        throw new InterpreterAbort('TYPE_ERROR', 'reduce expects a list');
      }
      if (listVal.length > state.budget.maxCollectionItems) {
        throw new InterpreterAbort(
          'COLLECTION_BUDGET_EXCEEDED',
          `reduce input length ${listVal.length} exceeds ${state.budget.maxCollectionItems}`,
        );
      }
      if (listVal.length > state.maxCollectionSeen) {
        state.maxCollectionSeen = listVal.length;
      }
      let acc = evalNode(expr.init, env, depth, state);
      const itemEnv = new Map(env);
      for (let i = 0; i < listVal.length; i++) {
        itemEnv.set(expr.accVar, acc);
        itemEnv.set(expr.itemVar, listVal[i]);
        acc = evalNode(expr.reducer, itemEnv, depth, state);
      }
      return acc;
    }
  }
}

export function buildOpMap(registry: PrimitiveRegistry): ReadonlyMap<string, PrimitiveOpSpec> {
  const map = new Map<string, PrimitiveOpSpec>();
  for (const op of registry.operations) {
    map.set(op.op, op);
  }
  return map;
}

// ── Structural AST Type & Arity Validator (F2) ───────────────────────────────

export type AstValidationResult =
  | { readonly ok: true; readonly inferredType: string }
  | {
      readonly ok: false;
      readonly errorCode:
        | 'TYPE_ERROR'
        | 'UNKNOWN_PRIMITIVE'
        | 'UNBOUND_VARIABLE'
        | 'MISSING_OR_INACTIVE_DEPENDENCY';
      readonly errorMessage: string;
    };

function validateNode(
  expr: ProcExpr,
  typeEnv: ReadonlyMap<string, string>,
  library: ProcedureLibrary,
  registry: PrimitiveRegistry,
  opMap: ReadonlyMap<string, PrimitiveOpSpec>,
  visitedProcIds: Set<string>,
): AstValidationResult {
  if (!expr || typeof expr !== 'object' || typeof expr.kind !== 'string') {
    return { ok: false, errorCode: 'TYPE_ERROR', errorMessage: 'Malformed AST node' };
  }

  switch (expr.kind) {
    case 'param':
    case 'var': {
      const boundType = typeEnv.get(expr.name);
      if (boundType === undefined) {
        return {
          ok: false,
          errorCode: 'UNBOUND_VARIABLE',
          errorMessage: `Unbound ${expr.kind}: ${expr.name}`,
        };
      }
      if (expr.type !== boundType) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `Symbol ${expr.name} declared as ${expr.type}, bound as ${boundType}`,
        };
      }
      return { ok: true, inferredType: boundType };
    }

    case 'const': {
      if (expr.type === 'num') {
        if (typeof expr.value !== 'number' || !Number.isFinite(expr.value)) {
          return {
            ok: false,
            errorCode: 'TYPE_ERROR',
            errorMessage: `Const declared as num has non-number value ${String(expr.value)}`,
          };
        }
      } else if (expr.type === 'bool') {
        if (typeof expr.value !== 'boolean') {
          return {
            ok: false,
            errorCode: 'TYPE_ERROR',
            errorMessage: `Const declared as bool has non-boolean value ${String(expr.value)}`,
          };
        }
      } else if (expr.type === 'string' || expr.type === 'str') {
        if (typeof expr.value !== 'string') {
          return {
            ok: false,
            errorCode: 'TYPE_ERROR',
            errorMessage: `Const declared as ${expr.type} has non-string value ${String(expr.value)}`,
          };
        }
      }
      return { ok: true, inferredType: expr.type };
    }

    case 'prim': {
      const spec = opMap.get(expr.op);
      if (!spec) {
        return {
          ok: false,
          errorCode: 'UNKNOWN_PRIMITIVE',
          errorMessage: `Unknown primitive: ${expr.op}`,
        };
      }
      if (!Array.isArray(expr.args) || expr.args.length !== spec.argTypes.length) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `Primitive ${expr.op} expects ${spec.argTypes.length} arg(s), got ${Array.isArray(expr.args) ? expr.args.length : 'non-array'}`,
        };
      }
      if (expr.type !== spec.returnType) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `Primitive ${expr.op} returns ${spec.returnType}, node annotated as ${expr.type}`,
        };
      }
      for (let i = 0; i < spec.argTypes.length; i++) {
        const argRes = validateNode(
          expr.args[i],
          typeEnv,
          library,
          registry,
          opMap,
          visitedProcIds,
        );
        if (!argRes.ok) return argRes;
        if (argRes.inferredType !== spec.argTypes[i]) {
          return {
            ok: false,
            errorCode: 'TYPE_ERROR',
            errorMessage: `Primitive ${expr.op} arg[${i}] expects ${spec.argTypes[i]}, got ${argRes.inferredType}`,
          };
        }
      }
      return { ok: true, inferredType: spec.returnType };
    }

    case 'call_proc': {
      const proc = library.resolveActiveForExecution(expr.procId);
      if (!proc) {
        return {
          ok: false,
          errorCode: 'MISSING_OR_INACTIVE_DEPENDENCY',
          errorMessage: `Retained procedure ${expr.procId} is missing or inactive`,
        };
      }
      if (!Array.isArray(expr.args) || expr.args.length !== proc.params.length) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `Procedure ${expr.procId} expects ${proc.params.length} arg(s), got ${Array.isArray(expr.args) ? expr.args.length : 'non-array'}`,
        };
      }
      if (expr.type !== proc.returnType) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `Procedure ${expr.procId} returns ${proc.returnType}, call annotated as ${expr.type}`,
        };
      }
      for (let i = 0; i < proc.params.length; i++) {
        const argRes = validateNode(
          expr.args[i],
          typeEnv,
          library,
          registry,
          opMap,
          visitedProcIds,
        );
        if (!argRes.ok) return argRes;
        if (argRes.inferredType !== proc.params[i].type) {
          return {
            ok: false,
            errorCode: 'TYPE_ERROR',
            errorMessage: `Procedure ${expr.procId} arg[${i}] expects ${proc.params[i].type}, got ${argRes.inferredType}`,
          };
        }
      }
      if (!visitedProcIds.has(proc.id)) {
        visitedProcIds.add(proc.id);
        const calleeEnv = new Map<string, string>();
        for (const p of proc.params) calleeEnv.set(p.name, p.type);
        const bodyRes = validateNode(
          proc.body,
          calleeEnv,
          library,
          registry,
          opMap,
          visitedProcIds,
        );
        if (!bodyRes.ok) return bodyRes;
        if (bodyRes.inferredType !== proc.returnType) {
          return {
            ok: false,
            errorCode: 'TYPE_ERROR',
            errorMessage: `Loaded procedure ${proc.id} body has type ${bodyRes.inferredType}, declared returnType ${proc.returnType}`,
          };
        }
      }
      return { ok: true, inferredType: proc.returnType };
    }

    case 'let': {
      const valRes = validateNode(
        expr.value,
        typeEnv,
        library,
        registry,
        opMap,
        visitedProcIds,
      );
      if (!valRes.ok) return valRes;
      const nextEnv = new Map(typeEnv);
      nextEnv.set(expr.name, valRes.inferredType);
      const bodyRes = validateNode(
        expr.body,
        nextEnv,
        library,
        registry,
        opMap,
        visitedProcIds,
      );
      if (!bodyRes.ok) return bodyRes;
      if (bodyRes.inferredType !== expr.type) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `let body has type ${bodyRes.inferredType}, annotated as ${expr.type}`,
        };
      }
      return { ok: true, inferredType: expr.type };
    }

    case 'if': {
      const condRes = validateNode(
        expr.cond,
        typeEnv,
        library,
        registry,
        opMap,
        visitedProcIds,
      );
      if (!condRes.ok) return condRes;
      if (condRes.inferredType !== 'bool') {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `if condition expects bool, got ${condRes.inferredType}`,
        };
      }
      const thenRes = validateNode(
        expr.thenBranch,
        typeEnv,
        library,
        registry,
        opMap,
        visitedProcIds,
      );
      if (!thenRes.ok) return thenRes;
      const elseRes = validateNode(
        expr.elseBranch,
        typeEnv,
        library,
        registry,
        opMap,
        visitedProcIds,
      );
      if (!elseRes.ok) return elseRes;
      if (thenRes.inferredType !== expr.type || elseRes.inferredType !== expr.type) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `if branch types (${thenRes.inferredType}, ${elseRes.inferredType}) do not match annotated type ${expr.type}`,
        };
      }
      return { ok: true, inferredType: expr.type };
    }

    case 'filter': {
      const listRes = validateNode(
        expr.list,
        typeEnv,
        library,
        registry,
        opMap,
        visitedProcIds,
      );
      if (!listRes.ok) return listRes;
      const elemT = registry.listElementType(listRes.inferredType);
      if (elemT === null || elemT !== expr.itemType) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `filter input type ${listRes.inferredType} incompatible with itemType ${expr.itemType}`,
        };
      }
      if (expr.type !== listRes.inferredType) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `filter output type ${expr.type} must match input list type ${listRes.inferredType}`,
        };
      }
      const predEnv = new Map(typeEnv);
      predEnv.set(expr.itemVar, expr.itemType);
      const predRes = validateNode(
        expr.predicate,
        predEnv,
        library,
        registry,
        opMap,
        visitedProcIds,
      );
      if (!predRes.ok) return predRes;
      if (predRes.inferredType !== 'bool') {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `filter predicate expects bool, got ${predRes.inferredType}`,
        };
      }
      return { ok: true, inferredType: expr.type };
    }

    case 'map': {
      const listRes = validateNode(
        expr.list,
        typeEnv,
        library,
        registry,
        opMap,
        visitedProcIds,
      );
      if (!listRes.ok) return listRes;
      const elemT = registry.listElementType(listRes.inferredType);
      if (elemT === null || elemT !== expr.itemType) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `map input type ${listRes.inferredType} incompatible with itemType ${expr.itemType}`,
        };
      }
      const mapEnv = new Map(typeEnv);
      mapEnv.set(expr.itemVar, expr.itemType);
      const mapRes = validateNode(
        expr.mapper,
        mapEnv,
        library,
        registry,
        opMap,
        visitedProcIds,
      );
      if (!mapRes.ok) return mapRes;
      const expectedOutType = registry.makeListType(mapRes.inferredType);
      if (expr.type !== expectedOutType) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `map output annotated as ${expr.type}, mapper produces ${expectedOutType}`,
        };
      }
      return { ok: true, inferredType: expectedOutType };
    }

    case 'reduce': {
      const listRes = validateNode(
        expr.list,
        typeEnv,
        library,
        registry,
        opMap,
        visitedProcIds,
      );
      if (!listRes.ok) return listRes;
      const elemT = registry.listElementType(listRes.inferredType);
      if (elemT === null || elemT !== expr.itemType) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `reduce input type ${listRes.inferredType} incompatible with itemType ${expr.itemType}`,
        };
      }
      const initRes = validateNode(
        expr.init,
        typeEnv,
        library,
        registry,
        opMap,
        visitedProcIds,
      );
      if (!initRes.ok) return initRes;
      if (initRes.inferredType !== expr.type) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `reduce init type ${initRes.inferredType} does not match annotated type ${expr.type}`,
        };
      }
      const redEnv = new Map(typeEnv);
      redEnv.set(expr.accVar, expr.type);
      redEnv.set(expr.itemVar, expr.itemType);
      const redRes = validateNode(
        expr.reducer,
        redEnv,
        library,
        registry,
        opMap,
        visitedProcIds,
      );
      if (!redRes.ok) return redRes;
      if (redRes.inferredType !== expr.type) {
        return {
          ok: false,
          errorCode: 'TYPE_ERROR',
          errorMessage: `reduce reducer returns ${redRes.inferredType}, expected ${expr.type}`,
        };
      }
      return { ok: true, inferredType: expr.type };
    }

    default:
      return {
        ok: false,
        errorCode: 'TYPE_ERROR',
        errorMessage: `Unsupported AST node kind: ${String((expr as { kind?: unknown }).kind)}`,
      };
  }
}

export function validateProcExpr(
  expr: ProcExpr,
  params: readonly ProcParamSpec[],
  library: ProcedureLibrary,
  registry: PrimitiveRegistry,
  precomputedOpMap?: ReadonlyMap<string, PrimitiveOpSpec>,
): AstValidationResult {
  const opMap = precomputedOpMap ?? buildOpMap(registry);
  const typeEnv = new Map<string, string>();
  for (const p of params) {
    typeEnv.set(p.name, p.type);
  }
  return validateNode(expr, typeEnv, library, registry, opMap, new Set<string>());
}

/**
 * Prediction-time execution contract:
 *   `executeProcedure(body, params, request, library, registry, budget)`
 *
 * Validates AST arities/types structurally BEFORE executing any primitive or
 * procedure call. `PredictionRequest` carries ONLY `(observation, query)` —
 * never the expected answer for the image/example being predicted.
 */
export function executeProcedure(
  body: ProcExpr,
  params: readonly ProcParamSpec[],
  request: PredictionRequest,
  library: ProcedureLibrary,
  registry: PrimitiveRegistry,
  budget: ExecutionBudget = DEFAULT_EXECUTION_BUDGET,
  precomputedOpMap?: ReadonlyMap<string, PrimitiveOpSpec>,
): ExecutionResult {
  const opMap = precomputedOpMap ?? buildOpMap(registry);

  // Structural type & arity validation before executing any primitive
  const validation = validateProcExpr(body, params, library, registry, opMap);
  if (!validation.ok) {
    return {
      ok: false,
      errorCode: validation.errorCode,
      errorMessage: validation.errorMessage,
      stepsUsed: 0,
      maxCollectionSeen: 0,
      calledProcIds: [],
      callTrace: [],
    };
  }

  const env = new Map<string, unknown>();
  if (params.length >= 1) {
    env.set(params[0].name, request.observation);
  }
  if (params.length >= 2) {
    env.set(params[1].name, request.query);
  }

  const state: ExecState = {
    stepsUsed: 0,
    maxCollectionSeen: 0,
    calledProcIds: new Set<string>(),
    callTrace: [],
    opMap,
    library,
    budget,
  };

  try {
    const value = evalNode(body, env, 0, state);
    return {
      ok: true,
      value,
      stepsUsed: state.stepsUsed,
      maxCollectionSeen: state.maxCollectionSeen,
      calledProcIds: [...state.calledProcIds],
      callTrace: state.callTrace,
    };
  } catch (err) {
    if (err instanceof InterpreterAbort) {
      return {
        ok: false,
        errorCode: err.code,
        errorMessage: err.message,
        stepsUsed: state.stepsUsed,
        maxCollectionSeen: state.maxCollectionSeen,
        calledProcIds: [...state.calledProcIds],
        callTrace: state.callTrace,
      };
    }
    return {
      ok: false,
      errorCode: 'RUNTIME_ERROR',
      errorMessage: err instanceof Error ? err.message : String(err),
      stepsUsed: state.stepsUsed,
      maxCollectionSeen: state.maxCollectionSeen,
      calledProcIds: [...state.calledProcIds],
      callTrace: state.callTrace,
    };
  }
}

/**
 * Convenience wrapper to execute a retained `AcquiredProcedure` by ID directly
 * through the active `ProcedureLibrary` (verifying it is active!).
 */
export function executeAcquiredProcedureById(
  procId: string,
  request: PredictionRequest,
  library: ProcedureLibrary,
  registry: PrimitiveRegistry,
  budget: ExecutionBudget = DEFAULT_EXECUTION_BUDGET,
): ExecutionResult {
  const proc = library.resolveActiveForExecution(procId);
  if (!proc) {
    return {
      ok: false,
      errorCode: 'MISSING_OR_INACTIVE_DEPENDENCY',
      errorMessage: `Procedure ${procId} is missing or inactive`,
      stepsUsed: 0,
      maxCollectionSeen: 0,
      calledProcIds: [],
      callTrace: [],
    };
  }
  const opMap = buildOpMap(registry);
  const v = validateProcExpr(proc.body, proc.params, library, registry, opMap);
  if (!v.ok) {
    return {
      ok: false,
      errorCode: v.errorCode,
      errorMessage: v.errorMessage,
      stepsUsed: 0,
      maxCollectionSeen: 0,
      calledProcIds: [],
      callTrace: [],
    };
  }
  if (v.inferredType !== proc.returnType) {
    return {
      ok: false,
      errorCode: 'TYPE_ERROR',
      errorMessage: `Procedure ${procId} body has type ${v.inferredType}, declared returnType ${proc.returnType}`,
      stepsUsed: 0,
      maxCollectionSeen: 0,
      calledProcIds: [],
      callTrace: [],
    };
  }
  return executeProcedure(proc.body, proc.params, request, library, registry, budget, opMap);
}
