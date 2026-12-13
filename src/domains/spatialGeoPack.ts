/**
 * Fixed-View Orthographic Spatial Geometry DomainPack — backed by real Z3 (`QF_LRA`).
 *
 * Coordinate model (symbolic fixed orthographic projection, NOT a perception model):
 *   - Fixed camera looking along +z (smaller z is closer; all boxes have 0 < z_min < z_max).
 *   - +x points right, +y points up.
 *   - Every object identifier represents a solid, opaque, axis-aligned 3D box
 *     `[x_min, x_max] x [y_min, y_max] x [z_min, z_max]` with strict positive extents:
 *       `x_min < x_max`, `y_min < y_max`, `0 < z_min < z_max`.
 *
 * Outcome policy (4-way semantic distinction over DomainPack's 3-label contract):
 *   1. `SOLVED-valid` (`entailed`): premises are satisfiable AND `premises ∧ ¬conclusion` is UNSAT.
 *   2. `REJECTED-invalid` (`inconsistent-premises`): premises alone are UNSAT (never vacuously valid).
 *   3. `REJECTED-invalid` (`not-entailed-countermodel`): premises are satisfiable alongside `¬conclusion`;
 *      returns exact rational 3D box coordinates proving non-entailment (underdetermined or false).
 *   4. `UNKNOWN-verifier` (`verifier-unknown`): malformed/unsupported AST, solver timeout/unknown, or error.
 */

import { init as initZ3 } from 'z3-solver';
import { Term, V, App, collectVars, substitute } from '../core/term';
import { BudgetStop, DomainPack, SchematicRule, VerificationOutcome } from '../core/domainPack';
import { resolveZ3TimeoutMs } from './math0Pack';

export type SpatialPredicate =
  | 'left_of'
  | 'above'
  | 'in_front'
  | 'inside_3d'
  | 'covers_xy'
  | 'occludes'
  | 'disjoint_xy'
  | 'touch_x';

export interface SpatialPredicateSpec {
  readonly name: SpatialPredicate;
  readonly arity: 2;
  readonly symmetric: boolean;
}

export const SPATIAL_PREDICATES: Readonly<Record<SpatialPredicate, SpatialPredicateSpec>> = Object.freeze({
  left_of: Object.freeze({ name: 'left_of', arity: 2, symmetric: false }),
  above: Object.freeze({ name: 'above', arity: 2, symmetric: false }),
  in_front: Object.freeze({ name: 'in_front', arity: 2, symmetric: false }),
  inside_3d: Object.freeze({ name: 'inside_3d', arity: 2, symmetric: false }),
  covers_xy: Object.freeze({ name: 'covers_xy', arity: 2, symmetric: false }),
  occludes: Object.freeze({ name: 'occludes', arity: 2, symmetric: false }),
  disjoint_xy: Object.freeze({ name: 'disjoint_xy', arity: 2, symmetric: true }),
  touch_x: Object.freeze({ name: 'touch_x', arity: 2, symmetric: true }),
});

const PREDICATE_SET: ReadonlySet<string> = new Set(Object.keys(SPATIAL_PREDICATES));
const OBJECT_ID_RE = /^(?:\?[0-9]+|[A-Za-z][A-Za-z0-9_]*)$/;

export class SpatialParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SpatialParseError';
  }
}

export type SpatialOutcomeKind =
  | 'entailed'
  | 'inconsistent-premises'
  | 'not-entailed-countermodel'
  | 'verifier-unknown';

/** Classify a `SpatialGeoPack` verification outcome into its 4-way semantic status. */
export function classifySpatialOutcome(outcome: VerificationOutcome): SpatialOutcomeKind {
  if (outcome.ok && outcome.label === 'SOLVED-valid') return 'entailed';
  if (outcome.label === 'UNKNOWN-verifier') return 'verifier-unknown';
  if (outcome.detail?.startsWith('inconsistent-premises:')) return 'inconsistent-premises';
  if (outcome.label === 'REJECTED-invalid' && outcome.countermodel) return 'not-entailed-countermodel';
  return 'verifier-unknown';
}

// ── Parser & Printer ─────────────────────────────────────────────────────────

/**
 * Parse a single spatial predicate atom `pred(arg1, arg2)`.
 * Rejects unknown predicates, wrong arities, nested terms, numeric literals,
 * empty inputs, and trailing tokens with `SpatialParseError`.
 */
export function parseSpatialGeo(src: string): Term {
  if (typeof src !== 'string' || src.trim().length === 0) {
    throw new SpatialParseError('Spatial parser: input must be a non-empty string');
  }
  const trimmed = src.trim();
  const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(([^()]*)\)$/.exec(trimmed);
  if (!match) {
    throw new SpatialParseError(`Spatial parser: malformed atom "${src}" (expected pred(obj1, obj2))`);
  }
  const pred = match[1];
  if (!PREDICATE_SET.has(pred)) {
    throw new SpatialParseError(`Spatial parser: unknown predicate "${pred}" in "${src}"`);
  }
  const rawArgs = match[2].split(',');
  if (rawArgs.length !== 2) {
    throw new SpatialParseError(
      `Spatial parser: predicate "${pred}" requires arity 2, got ${rawArgs.length} argument(s) in "${src}"`,
    );
  }
  const args: Term[] = [];
  for (const raw of rawArgs) {
    const id = raw.trim();
    if (!OBJECT_ID_RE.test(id)) {
      throw new SpatialParseError(`Spatial parser: invalid object identifier "${raw}" in "${src}"`);
    }
    args.push(V(id));
  }
  return App(pred, args);
}

function validateSpatialTerm(term: Term, context: string): { pred: SpatialPredicate; a: string; b: string } {
  if (!term || term.kind !== 'app') {
    throw new SpatialParseError(`${context}: expected predicate application, got ${term?.kind ?? String(term)}`);
  }
  if (!PREDICATE_SET.has(term.op)) {
    throw new SpatialParseError(`${context}: unsupported spatial predicate "${term.op}"`);
  }
  if (term.args.length !== 2) {
    throw new SpatialParseError(`${context}: predicate "${term.op}" requires 2 arguments, got ${term.args.length}`);
  }
  const [t0, t1] = term.args;
  if (t0.kind !== 'var' || !OBJECT_ID_RE.test(t0.name)) {
    throw new SpatialParseError(`${context}: argument 0 of "${term.op}" must be an object variable`);
  }
  if (t1.kind !== 'var' || !OBJECT_ID_RE.test(t1.name)) {
    throw new SpatialParseError(`${context}: argument 1 of "${term.op}" must be an object variable`);
  }
  return { pred: term.op as SpatialPredicate, a: t0.name, b: t1.name };
}

export function printSpatialGeo(term: Term): string {
  const { pred, a, b } = validateSpatialTerm(term, 'Spatial printer');
  return `${pred}(${a}, ${b})`;
}

// ── Exact BigInt Rational Scene Helpers (Independent of Z3) ──────────────────

export interface SpatialRational {
  readonly num: bigint;
  readonly den: bigint;
}

export interface SpatialBox {
  readonly xMin: SpatialRational;
  readonly xMax: SpatialRational;
  readonly yMin: SpatialRational;
  readonly yMax: SpatialRational;
  readonly zMin: SpatialRational;
  readonly zMax: SpatialRational;
}

export type SpatialScene = Record<string, SpatialBox>;

function absBigInt(x: bigint): bigint {
  return x < 0n ? -x : x;
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = absBigInt(a);
  let y = absBigInt(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function makeRational(num: bigint, den = 1n): SpatialRational {
  if (den === 0n) throw new RangeError('Division by zero in SpatialRational');
  let n = num;
  let d = den;
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcdBigInt(n, d);
  return Object.freeze({ num: n / g, den: d / g });
}

export function formatRational(r: SpatialRational): string {
  return r.den === 1n ? r.num.toString() : `${r.num.toString()}/${r.den.toString()}`;
}

export function parseRational(text: string): SpatialRational {
  const s = text.trim();
  const frac = /^(-?\d+)\s*\/\s*(\d+)$/.exec(s);
  if (frac) {
    return makeRational(BigInt(frac[1]), BigInt(frac[2]));
  }
  const intMatch = /^(-?\d+)$/.exec(s);
  if (intMatch) {
    return makeRational(BigInt(intMatch[1]), 1n);
  }
  throw new SpatialParseError(`Invalid rational literal "${text}"`);
}

function cmpRat(a: SpatialRational, b: SpatialRational): number {
  const lhs = a.num * b.den;
  const rhs = b.num * a.den;
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0;
}

const ZERO_RAT = makeRational(0n, 1n);

/** Check well-formed orthographic opaque box axioms: `xMin < xMax`, `yMin < yMax`, `0 < zMin < zMax`. */
export function isWellFormedBox(box: SpatialBox): boolean {
  return (
    cmpRat(box.xMin, box.xMax) < 0 &&
    cmpRat(box.yMin, box.yMax) < 0 &&
    cmpRat(ZERO_RAT, box.zMin) < 0 &&
    cmpRat(box.zMin, box.zMax) < 0
  );
}

const BOX_STR_RE =
  /^x=\[([^,\]]+),\s*([^\]]+)\],\s*y=\[([^,\]]+),\s*([^\]]+)\],\s*z=\[([^,\]]+),\s*([^\]]+)\]$/;

export function formatSpatialBox(box: SpatialBox): string {
  return `x=[${formatRational(box.xMin)}, ${formatRational(box.xMax)}], y=[${formatRational(box.yMin)}, ${formatRational(box.yMax)}], z=[${formatRational(box.zMin)}, ${formatRational(box.zMax)}]`;
}

/** Parse a `SpatialGeoPack` countermodel map into exact BigInt rational 3D boxes. */
export function parseCountermodelScene(countermodel: Readonly<Record<string, string>>): SpatialScene {
  const scene: SpatialScene = {};
  for (const [obj, raw] of Object.entries(countermodel)) {
    const m = BOX_STR_RE.exec(raw.trim());
    if (!m) {
      throw new SpatialParseError(`Malformed spatial countermodel box for "${obj}": "${raw}"`);
    }
    scene[obj] = Object.freeze({
      xMin: parseRational(m[1]),
      xMax: parseRational(m[2]),
      yMin: parseRational(m[3]),
      yMax: parseRational(m[4]),
      zMin: parseRational(m[5]),
      zMax: parseRational(m[6]),
    });
  }
  return scene;
}

/**
 * Evaluate a spatial predicate term directly on a concrete rational scene
 * using pure BigInt arithmetic (independent of Z3).
 */
export function evaluateSpatialTermOnScene(term: Term, scene: Readonly<SpatialScene>): boolean {
  const { pred, a, b } = validateSpatialTerm(term, 'Spatial scene evaluator');
  const boxA = scene[a];
  const boxB = scene[b];
  if (!boxA) throw new SpatialParseError(`Spatial scene missing object "${a}"`);
  if (!boxB) throw new SpatialParseError(`Spatial scene missing object "${b}"`);

  switch (pred) {
    case 'left_of':
      return cmpRat(boxA.xMax, boxB.xMin) < 0;
    case 'above':
      return cmpRat(boxA.yMin, boxB.yMax) > 0;
    case 'in_front':
      return cmpRat(boxA.zMax, boxB.zMin) < 0;
    case 'inside_3d':
      return (
        cmpRat(boxB.xMin, boxA.xMin) <= 0 &&
        cmpRat(boxA.xMax, boxB.xMax) <= 0 &&
        cmpRat(boxB.yMin, boxA.yMin) <= 0 &&
        cmpRat(boxA.yMax, boxB.yMax) <= 0 &&
        cmpRat(boxB.zMin, boxA.zMin) <= 0 &&
        cmpRat(boxA.zMax, boxB.zMax) <= 0
      );
    case 'covers_xy':
      return (
        cmpRat(boxA.xMin, boxB.xMin) <= 0 &&
        cmpRat(boxB.xMax, boxA.xMax) <= 0 &&
        cmpRat(boxA.yMin, boxB.yMin) <= 0 &&
        cmpRat(boxB.yMax, boxA.yMax) <= 0
      );
    case 'occludes':
      return (
        cmpRat(boxA.zMax, boxB.zMin) < 0 &&
        cmpRat(boxA.xMin, boxB.xMin) <= 0 &&
        cmpRat(boxB.xMax, boxA.xMax) <= 0 &&
        cmpRat(boxA.yMin, boxB.yMin) <= 0 &&
        cmpRat(boxB.yMax, boxA.yMax) <= 0
      );
    case 'disjoint_xy':
      return (
        cmpRat(boxA.xMax, boxB.xMin) < 0 ||
        cmpRat(boxB.xMax, boxA.xMin) < 0 ||
        cmpRat(boxA.yMax, boxB.yMin) < 0 ||
        cmpRat(boxB.yMax, boxA.yMin) < 0
      );
    case 'touch_x':
      return (
        (cmpRat(boxA.xMax, boxB.xMin) === 0 || cmpRat(boxB.xMax, boxA.xMin) === 0) &&
        cmpRat(boxA.yMin, boxB.yMax) < 0 &&
        cmpRat(boxB.yMin, boxA.yMax) < 0
      );
  }
}

// ── Real Z3 QF_LRA Verifier (Serialized SMT-LIB2 GC-Race Mitigation) ────────
//
// `z3-solver` runs `solver.check()` on an Emscripten pthread while JS wrappers
// (`Ast`, `Solver`, `Model`, `Params`) release native handles via V8
// `FinalizationRegistry` on the main thread. Allocating JS wrappers per call
// can race main-thread `dec_ref` against a running worker on the same context.
//
// As a tested mitigation on this runtime, this verifier keeps ONE persistent
// context and solver, submits constraints via SMT-LIB2 strings
// (`solver_from_string`), manages `params` and `model` handles synchronously
// when no check is active, and serializes calls through a promise queue.

interface SpatialZ3Runtime {
  readonly api: any;
  readonly ctx: any;
  readonly solver: any;
}

let spatialZ3RuntimePromise: Promise<SpatialZ3Runtime> | null = null;
let spatialZ3Queue: Promise<unknown> = Promise.resolve();

function getSpatialZ3Runtime(): Promise<SpatialZ3Runtime> {
  if (!spatialZ3RuntimePromise) {
    spatialZ3RuntimePromise = initZ3().then((api: any) => {
      const ctx = api.Context('spatial_ortho');
      const solver = new ctx.Solver();
      return { api, ctx, solver };
    });
  }
  return spatialZ3RuntimePromise;
}

function runSerializedZ3<T>(fn: () => Promise<T>): Promise<T> {
  const next = spatialZ3Queue.then(fn, fn);
  spatialZ3Queue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function setSolverTimeoutSync(rt: SpatialZ3Runtime, timeoutMs: number): void {
  const { Z3 } = rt.api;
  const ctxPtr = rt.ctx.ptr;
  const params = Z3.mk_params(ctxPtr);
  Z3.params_inc_ref(ctxPtr, params);
  try {
    const sym = Z3.mk_string_symbol(ctxPtr, 'timeout');
    Z3.params_set_uint(ctxPtr, params, sym, timeoutMs);
    Z3.solver_set_params(ctxPtr, rt.solver.ptr, params);
  } finally {
    Z3.params_dec_ref(ctxPtr, params);
  }
}

function readSolverModelStringSync(rt: SpatialZ3Runtime): string {
  const { Z3 } = rt.api;
  const ctxPtr = rt.ctx.ptr;
  const mPtr = Z3.solver_get_model(ctxPtr, rt.solver.ptr);
  Z3.model_inc_ref(ctxPtr, mPtr);
  try {
    return String(Z3.model_to_string(ctxPtr, mPtr));
  } finally {
    Z3.model_dec_ref(ctxPtr, mPtr);
  }
}

function smtSym(obj: string, field: string): string {
  return `|${obj}__${field}|`;
}

function smtAtom(parsed: { pred: SpatialPredicate; a: string; b: string }): string {
  const aX0 = smtSym(parsed.a, 'xmin');
  const aX1 = smtSym(parsed.a, 'xmax');
  const aY0 = smtSym(parsed.a, 'ymin');
  const aY1 = smtSym(parsed.a, 'ymax');
  const aZ0 = smtSym(parsed.a, 'zmin');
  const aZ1 = smtSym(parsed.a, 'zmax');
  const bX0 = smtSym(parsed.b, 'xmin');
  const bX1 = smtSym(parsed.b, 'xmax');
  const bY0 = smtSym(parsed.b, 'ymin');
  const bY1 = smtSym(parsed.b, 'ymax');
  const bZ0 = smtSym(parsed.b, 'zmin');
  const bZ1 = smtSym(parsed.b, 'zmax');

  switch (parsed.pred) {
    case 'left_of':
      return `(< ${aX1} ${bX0})`;
    case 'above':
      return `(> ${aY0} ${bY1})`;
    case 'in_front':
      return `(< ${aZ1} ${bZ0})`;
    case 'inside_3d':
      return `(and (<= ${bX0} ${aX0}) (<= ${aX1} ${bX1}) (<= ${bY0} ${aY0}) (<= ${aY1} ${bY1}) (<= ${bZ0} ${aZ0}) (<= ${aZ1} ${bZ1}))`;
    case 'covers_xy':
      return `(and (<= ${aX0} ${bX0}) (<= ${bX1} ${aX1}) (<= ${aY0} ${bY0}) (<= ${bY1} ${aY1}))`;
    case 'occludes':
      return `(and (< ${aZ1} ${bZ0}) (<= ${aX0} ${bX0}) (<= ${bX1} ${aX1}) (<= ${aY0} ${bY0}) (<= ${bY1} ${aY1}))`;
    case 'disjoint_xy':
      return `(or (< ${aX1} ${bX0}) (< ${bX1} ${aX0}) (< ${aY1} ${bY0}) (< ${bY1} ${aY0}))`;
    case 'touch_x':
      return `(and (or (= ${aX1} ${bX0}) (= ${bX1} ${aX0})) (< ${aY0} ${bY1}) (< ${bY0} ${aY1}))`;
  }
}

function buildPremiseSmt2(
  objs: readonly string[],
  premises: ReadonlyArray<{ pred: SpatialPredicate; a: string; b: string }>,
): string {
  const lines: string[] = [];
  for (const obj of objs) {
    for (const field of ['xmin', 'xmax', 'ymin', 'ymax', 'zmin', 'zmax']) {
      lines.push(`(declare-const ${smtSym(obj, field)} Real)`);
    }
    lines.push(`(assert (< ${smtSym(obj, 'xmin')} ${smtSym(obj, 'xmax')}))`);
    lines.push(`(assert (< ${smtSym(obj, 'ymin')} ${smtSym(obj, 'ymax')}))`);
    lines.push(`(assert (< 0.0 ${smtSym(obj, 'zmin')}))`);
    lines.push(`(assert (< ${smtSym(obj, 'zmin')} ${smtSym(obj, 'zmax')}))`);
  }
  for (const p of premises) {
    lines.push(`(assert ${smtAtom(p)})`);
  }
  return lines.join('\n');
}

function parseDecimalToRational(raw: string): SpatialRational {
  const s = raw.trim();
  const dec = /^(-?\d+)\.(\d+)$/.exec(s);
  if (dec) {
    const neg = dec[1].startsWith('-');
    const whole = BigInt(neg ? dec[1].slice(1) : dec[1]);
    const frac = dec[2];
    const scale = 10n ** BigInt(frac.length);
    const num = whole * scale + BigInt(frac);
    return makeRational(neg ? -num : num, scale);
  }
  return parseRational(s);
}

function parseSmt2RealExpr(raw: string): SpatialRational {
  const s = raw.trim();
  if (!s.startsWith('(')) {
    return parseDecimalToRational(s);
  }
  if (!s.endsWith(')')) {
    throw new Error(`Malformed SMT-LIB2 Real expression: "${raw}"`);
  }
  const inner = s.slice(1, -1).trim();
  const toks: string[] = [];
  let i = 0;
  while (i < inner.length) {
    if (/\s/.test(inner[i])) {
      i++;
      continue;
    }
    if (inner[i] === '(') {
      let depth = 0;
      const start = i;
      while (i < inner.length) {
        if (inner[i] === '(') depth++;
        else if (inner[i] === ')') {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
        i++;
      }
      toks.push(inner.slice(start, i));
    } else {
      const start = i;
      while (i < inner.length && !/\s/.test(inner[i]) && inner[i] !== '(' && inner[i] !== ')') i++;
      toks.push(inner.slice(start, i));
    }
  }
  if (toks[0] === '-' && toks.length === 2) {
    const v = parseSmt2RealExpr(toks[1]);
    return makeRational(-v.num, v.den);
  }
  if (toks[0] === '/' && toks.length === 3) {
    const a = parseSmt2RealExpr(toks[1]);
    const b = parseSmt2RealExpr(toks[2]);
    return makeRational(a.num * b.den, a.den * b.num);
  }
  throw new Error(`Unsupported SMT-LIB2 Real expression: "${raw}"`);
}

function extractCountermodelFromSmt2(modelText: string, objs: readonly string[]): Record<string, string> {
  const values = new Map<string, SpatialRational>();
  // Parse each `(define-fun <name> () Real <expr>)` block from Z3's model string.
  const defRe = /\(define-fun\s+(?:\|([^|]+)\||([^\s()]+))\s+\(\)\s+Real\s+([\s\S]*?)\)\s*(?=\(define-fun|\s*$)/g;
  let m: RegExpExecArray | null;
  while ((m = defRe.exec(modelText)) !== null) {
    const sym = m[1] ?? m[2];
    const expr = m[3].trim();
    values.set(sym, parseSmt2RealExpr(expr));
  }

  const cm: Record<string, string> = {};
  for (const name of [...objs].sort()) {
    const get = (field: string): SpatialRational => {
      const v = values.get(`${name}__${field}`);
      if (!v) throw new Error(`Z3 spatial model missing coordinate ${name}__${field}`);
      return v;
    };
    const ratBox: SpatialBox = {
      xMin: get('xmin'),
      xMax: get('xmax'),
      yMin: get('ymin'),
      yMax: get('ymax'),
      zMin: get('zmin'),
      zMax: get('zmax'),
    };
    cm[name] = formatSpatialBox(ratBox);
  }
  return cm;
}

export type SpatialFaultHookResult = 'unknown' | null | undefined;

export interface SpatialGeoPackOptions {
  /** Override Z3 solver timeout in ms (validated positive int when omitted via resolveZ3TimeoutMs). */
  timeoutMs?: number;
  /**
   * Failure-only test seam: may return `null`/`undefined` (pass through to real Z3),
   * `'unknown'` (inject UNKNOWN-verifier), or throw an error. Decisive solver values
   * such as `'sat'` or `'unsat'` are rejected at runtime and cannot manufacture
   * `SOLVED-valid` or `inconsistent-premises` outcomes.
   */
  solverCheckHook?: (stage: 'premise-consistency' | 'entailment') => Promise<SpatialFaultHookResult>;
}

async function runFaultInjectionHook(
  hook: NonNullable<SpatialGeoPackOptions['solverCheckHook']>,
  stage: 'premise-consistency' | 'entailment',
): Promise<VerificationOutcome | null> {
  const injected: unknown = await hook(stage);
  if (injected === null || injected === undefined) {
    return null;
  }
  if (injected === 'unknown') {
    return {
      ok: false,
      label: 'UNKNOWN-verifier',
      decider: 'z3-spatial-lra',
      detail: `injected-unknown@${stage}`,
    };
  }
  return {
    ok: false,
    label: 'UNKNOWN-verifier',
    decider: 'z3-spatial-lra',
    detail: `invalid-fault-hook-result@${stage}: expected null, undefined, or 'unknown', got ${String(injected)}`,
  };
}

export function createSpatialGeoPack(options: SpatialGeoPackOptions = {}): DomainPack {
  const fixedTimeoutMs =
    options.timeoutMs !== undefined ? resolveZ3TimeoutMs(String(options.timeoutMs)) : undefined;

  return {
    id: 'spatial-ortho',
    symmetricOps: ['disjoint_xy', 'touch_x'],
    rewriteRelationOps: [],
    parse: parseSpatialGeo,
    print: printSpatialGeo,

    async verify(premises: readonly Term[], conclusion: Term): Promise<VerificationOutcome> {
      const parsedPremises: Array<{ pred: SpatialPredicate; a: string; b: string }> = [];
      let parsedConclusion: { pred: SpatialPredicate; a: string; b: string };
      try {
        for (let i = 0; i < premises.length; i++) {
          parsedPremises.push(validateSpatialTerm(premises[i], `premise[${i}]`));
        }
        parsedConclusion = validateSpatialTerm(conclusion, 'conclusion');
      } catch (err) {
        return {
          ok: false,
          label: 'UNKNOWN-verifier',
          decider: 'z3-spatial-lra',
          detail: `unsupported-term: ${err instanceof Error ? err.message : String(err)}`,
        };
      }

      // Preserve deliberate configuration refusal (RangeError on invalid ECN_Z3_TIMEOUT_MS).
      const timeoutMs = fixedTimeoutMs ?? resolveZ3TimeoutMs();
      const objSet = new Set<string>([parsedConclusion.a, parsedConclusion.b]);
      for (const p of parsedPremises) {
        objSet.add(p.a);
        objSet.add(p.b);
      }
      const objs = [...objSet].sort();
      const premiseSmt2 = buildPremiseSmt2(objs, parsedPremises);
      const negConclusionSmt2 = `(assert (not ${smtAtom(parsedConclusion)}))`;

      return runSerializedZ3(async (): Promise<VerificationOutcome> => {
        try {
          const rt = await getSpatialZ3Runtime();
          const { Z3 } = rt.api;
          const startMs = Date.now();

          Z3.solver_reset(rt.ctx.ptr, rt.solver.ptr);
          setSolverTimeoutSync(rt, timeoutMs);
          Z3.solver_from_string(rt.ctx.ptr, rt.solver.ptr, premiseSmt2);

          // Step 1: Premise consistency check (prevents vacuous entailment from contradictory scenes).
          if (options.solverCheckHook) {
            const faultOutcome = await runFaultInjectionHook(options.solverCheckHook, 'premise-consistency');
            if (faultOutcome) return faultOutcome;
          }
          const premRes = await rt.solver.check();
          if (premRes === 'unsat') {
            return {
              ok: false,
              label: 'REJECTED-invalid',
              decider: 'z3-spatial-lra',
              detail: 'inconsistent-premises: premise constraints admit no valid orthographic 3D box assignment',
            };
          }
          if (premRes !== 'sat') {
            return {
              ok: false,
              label: 'UNKNOWN-verifier',
              decider: 'z3-spatial-lra',
              detail: `solver-unknown@premise-consistency: ${String(premRes)}`,
            };
          }

          // Step 2: Entailment check (premises ∧ ¬conclusion).
          const remainingMs = Math.max(1, timeoutMs - (Date.now() - startMs));
          setSolverTimeoutSync(rt, remainingMs);
          Z3.solver_from_string(rt.ctx.ptr, rt.solver.ptr, negConclusionSmt2);

          if (options.solverCheckHook) {
            const faultOutcome = await runFaultInjectionHook(options.solverCheckHook, 'entailment');
            if (faultOutcome) return faultOutcome;
          }
          const entRes = await rt.solver.check();
          if (entRes === 'unsat') {
            return {
              ok: true,
              label: 'SOLVED-valid',
              decider: 'z3-spatial-lra',
              detail: 'entailed-over-all-valid-boxes',
            };
          }
          if (entRes === 'sat') {
            const modelStr = readSolverModelStringSync(rt);
            const cm = extractCountermodelFromSmt2(modelStr, objs);
            return {
              ok: false,
              label: 'REJECTED-invalid',
              decider: 'z3-spatial-lra',
              countermodel: cm,
              detail: 'not-entailed-countermodel: premises are satisfiable alongside negated conclusion',
            };
          }
          return {
            ok: false,
            label: 'UNKNOWN-verifier',
            decider: 'z3-spatial-lra',
            detail: `solver-unknown@entailment: ${String(entRes)}`,
          };
        } catch (err) {
          if (err instanceof BudgetStop) {
            throw err;
          }
          const detail = err instanceof Error ? err.message : String(err);
          return {
            ok: false,
            label: 'UNKNOWN-verifier',
            decider: 'z3-spatial-lra',
            detail: `solver-runtime-error: ${detail}`,
          };
        }
      });
    },

    async alphaGeneralize(
      rule: SchematicRule,
      verifyFn: (p: readonly Term[], c: Term) => Promise<VerificationOutcome>,
    ): Promise<{ ok: boolean; undecided?: boolean }> {
      const vars = new Set<string>();
      for (const p of rule.premises) collectVars(p, vars);
      collectVars(rule.conclusion, vars);
      const env = new Map<string, Term>();
      let idx = 0;
      for (const v of [...vars].sort()) env.set(v, V(`sp_obj_${idx++}`));

      const instP = rule.premises.map((p) => substitute(p, env));
      const instC = substitute(rule.conclusion, env);
      const res = await verifyFn(instP, instC);
      if (res.label === 'UNKNOWN-verifier') return { ok: false, undecided: true };
      return { ok: res.ok && res.label === 'SOLVED-valid' };
    },
  };
}

export const SpatialGeoPack: DomainPack = createSpatialGeoPack();
