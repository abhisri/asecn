import { MathEquation, MathExpr, printExpr } from './ast';
import { ProgEq, ProgExpr, interpretEq } from './primitives';
import { canonical } from './oi175/evidence';

/** Scope is a prefilter, never a proof. Selector steps retain the program
 * vocabulary's add/sub-only descent; opaque operators remain opaque. */
export interface ScopeSelector { input: number; side: 'left' | 'right'; path: (0 | 1)[] }
export type ScopeCondition =
  | { kind: 'operator'; at: ScopeSelector; is: MathExpr['kind'] }
  | { kind: 'identity'; left: ScopeSelector; right: ScopeSelector }
  | { kind: 'and'; terms: ScopeCondition[] };
/** Bindings preserve the original parent context after macro inlining.
 * They are existing ProgEq data, not extra predicates or synthesis rules.
 * The consumer generates only conditions; composition transports bindings. */
export interface ScopeFrame { inputs: ProgEq[]; condition: ScopeCondition }
export interface ApplicabilityScope {
  version: 'MATH0-SCOPE-1'; frames: ScopeFrame[]; provenance: string[];
}
export class ScopeRefusal extends Error {
  constructor(message: string) { super(message); this.name = 'ScopeRefusal'; }
}
const ensure = (ok: unknown, message: string): void => { if (!ok) throw new ScopeRefusal(message); };
function data(x: unknown, keys: string[]): Record<string, unknown> {
  ensure(x !== null && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype, 'scope: plain object');
  const o = x as Record<string, unknown>, actual = Reflect.ownKeys(o);
  ensure(actual.length === keys.length && actual.every(k => typeof k === 'string' && keys.includes(k)), 'scope: closed fields');
  for (const k of keys) ensure('value' in Object.getOwnPropertyDescriptor(o, k)!, 'scope: data fields');
  return o;
}
function array(x: unknown, max: number): unknown[] {
  ensure(Array.isArray(x) && x.length <= max, 'scope: bounded array');
  const a = x as unknown[];
  ensure(Reflect.ownKeys(a).length === a.length + 1, 'scope: dense array');
  for (let i = 0; i < a.length; i++) ensure('value' in (Object.getOwnPropertyDescriptor(a, String(i)) ?? {}), 'scope: dense data array');
  return a;
}
function index(x: unknown): number { ensure(Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) < 256 && !Object.is(x, -0), 'scope: input index 0..255'); return x as number; }
function selector(x: unknown, arity: number): ScopeSelector {
  const o = data(x, ['input', 'side', 'path']), i = index(o.input);
  ensure(i < arity && (o.side === 'left' || o.side === 'right'), 'scope: selector input/side');
  const path = array(o.path, 64).map(v => { ensure(v === 0 || v === 1, 'scope: selector step'); return v as 0 | 1; });
  return { input: i, side: o.side as 'left' | 'right', path };
}
function condition(x: unknown, arity: number, budget: { left: number }, depth = 0): ScopeCondition {
  ensure(depth <= 64 && --budget.left >= 0, 'scope: condition size');
  ensure(x !== null && typeof x === 'object', 'scope: condition object');
  const tag = Object.getOwnPropertyDescriptor(x, 'kind'); ensure(tag && 'value' in tag, 'scope: condition tag');
  if (tag!.value === 'operator') {
    const o = data(x, ['kind', 'at', 'is']); ensure(['var','const','add','sub','mul','pow'].includes(o.is as string), 'scope: operator kind');
    return { kind: 'operator', at: selector(o.at, arity), is: o.is as MathExpr['kind'] };
  }
  if (tag!.value === 'identity') {
    const o = data(x, ['kind', 'left', 'right']); return { kind: 'identity', left: selector(o.left, arity), right: selector(o.right, arity) };
  }
  const o = data(x, ['kind', 'terms']); ensure(o.kind === 'and', 'scope: condition kind');
  const terms = array(o.terms, 256); ensure(terms.length > 0, 'scope: nonempty conjunction');
  return { kind: 'and', terms: terms.map(t => condition(t, arity, budget, depth + 1)) };
}
function freeze<T>(x: T): T { if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x); } return x; }
export type ProgramCapture = (p: unknown) => { ok: true; snapshot: ProgEq } | { ok: false; receipt: { detail: string } };
/** Caller supplies the native program snapshotter, avoiding a second program
 * grammar. Capture all scope data synchronously, before verification awaits. */
export function snapshotScope(x: unknown, captureProgram: ProgramCapture): ApplicabilityScope {
  const o = data(x, ['version', 'frames', 'provenance']); ensure(o.version === 'MATH0-SCOPE-1', 'scope: version');
  const budget = { left: 4096 }, rawFrames = array(o.frames, 256); ensure(rawFrames.length > 0, 'scope: nonempty frames');
  const frames = rawFrames.map(f => {
    const q = data(f, ['inputs', 'condition']);
    const inputs = array(q.inputs, 256).map(p => { const c = captureProgram(p); if (!c.ok) throw new ScopeRefusal(c.receipt.detail); return c.snapshot; });
    ensure(inputs.length > 0, 'scope: input bindings');
    return { inputs, condition: condition(q.condition, inputs.length, budget) };
  });
  const provenance = array(o.provenance, 256).map(p => { ensure(typeof p === 'string' && p.length > 0 && p.length <= 1024, 'scope: provenance string'); return p as string; });
  const captured: ApplicabilityScope = { version: 'MATH0-SCOPE-1', frames, provenance };
  // An admitted optional scope must inhabit its persistence domain too.
  // Validate the owned snapshot, including binding programs; never normalize
  // caller evidence or widen the unchanged native program admission domain.
  try { canonical(captured); }
  catch { throw new ScopeRefusal('scope: canonical persistence data required'); }
  return freeze(captured);
}
export function identityBinding(i: number): ProgEq { return { op: 'makeEq', l: { op: 'inLeft', i }, r: { op: 'inRight', i } }; }
export function directScope(c: ScopeCondition, arity: number, provenance: string[]): ApplicabilityScope {
  ensure(Number.isInteger(arity) && arity > 0 && arity <= 256, 'scope: arity');
  return { version: 'MATH0-SCOPE-1', frames: [{ inputs: Array.from({length: arity}, (_, i) => identityBinding(i)), condition: c }], provenance: [...provenance] };
}
function walk(e: ProgExpr, f: (e: ProgExpr) => void): void {
  f(e);
  if (e.op === 'arg0' || e.op === 'arg1') walk(e.of, f);
  else if (e.op === 'makeAdd' || e.op === 'makeSub' || e.op === 'extBinary') { walk(e.l, f); walk(e.r, f); }
  else if (e.op === 'iterate') { walk(e.base, f); walk(e.count, f); }
}
export function scopeArity(s: ApplicabilityScope | undefined): number {
  let n = 0;
  for (const f of s?.frames ?? []) for (const p of f.inputs) for (const e of [p.l, p.r]) walk(e, x => { if (x.op === 'inLeft' || x.op === 'inRight') n = Math.max(n, x.i + 1); });
  return n;
}
export function scopeAllows(s: ApplicabilityScope, tuple: readonly MathEquation[], debit?: () => void): boolean {
  function select(sel: ScopeSelector, inputs: MathEquation[]): MathExpr | undefined {
    debit?.(); let t: MathExpr | undefined = inputs[sel.input]?.[sel.side];
    for (const p of sel.path) { debit?.(); if (!t || (t.kind !== 'add' && t.kind !== 'sub')) return undefined; t = p === 0 ? t.left : t.right; }
    return t;
  }
  function test(c: ScopeCondition, inputs: MathEquation[]): boolean {
    debit?.();
    if (c.kind === 'and') return c.terms.every(t => test(t, inputs));
    if (c.kind === 'operator') return select(c.at, inputs)?.kind === c.is;
    const l = select(c.left, inputs), r = select(c.right, inputs);
    return !!l && !!r && printExpr(l) === printExpr(r);
  }
  return s.frames.every(f => {
    const inputs: MathEquation[] = [];
    for (const p of f.inputs) {
      // Existing interpreter only. Bookkeeping charges expression visits;
      // this is an instrument, not a physical/CPU-cost equivalence claim.
      if (debit) { walk(p.l, debit); walk(p.r, debit); }
      const eq = interpretEq(p, [...tuple]); if (!eq) return false; inputs.push(eq);
    }
    return test(f.condition, inputs);
  });
}
/** Same substitution as native macro inlining; no candidate generation. */
function remap(e: ProgExpr, tuple: readonly number[], inline?: ProgEq, mIndex?: number): ProgExpr {
  switch (e.op) {
    case 'inLeft': case 'inRight': {
      const i = tuple[e.i]; ensure(Number.isSafeInteger(i) && i >= 0, 'scope: missing composition input');
      return inline && i === mIndex ? (e.op === 'inLeft' ? inline.l : inline.r) : { op: e.op, i };
    }
    case 'arg0': case 'arg1': return { op: e.op, of: remap(e.of, tuple, inline, mIndex) };
    case 'makeAdd': case 'makeSub': return { op: e.op, l: remap(e.l, tuple, inline, mIndex), r: remap(e.r, tuple, inline, mIndex) };
    case 'iterate': return { op: e.op, combiner: e.combiner, base: remap(e.base, tuple, inline, mIndex), count: remap(e.count, tuple, inline, mIndex) };
    case 'extBinary': return { op: e.op, extId: e.extId, l: remap(e.l, tuple, inline, mIndex), r: remap(e.r, tuple, inline, mIndex) };
  }
}
export function composeScope(p1: ProgEq, tuple1: readonly number[], tuple2: readonly number[], mIndex: number,
  s1: ApplicabilityScope | undefined, s2: ApplicabilityScope | undefined): ApplicabilityScope | undefined {
  if (!s1 && !s2) return undefined;
  const inline: ProgEq = { op: 'makeEq', l: remap(p1.l, tuple1), r: remap(p1.r, tuple1) };
  const bind = (s: ApplicabilityScope | undefined, tuple: readonly number[], derived?: ProgEq): ScopeFrame[] => (s?.frames ?? []).map(f => ({
    condition: f.condition, inputs: f.inputs.map(p => ({ op: 'makeEq', l: remap(p.l, tuple, derived, mIndex), r: remap(p.r, tuple, derived, mIndex) })),
  }));
  return { version: 'MATH0-SCOPE-1', frames: [...bind(s1, tuple1), ...bind(s2, tuple2, inline)], provenance: [...(s1?.provenance ?? []), ...(s2?.provenance ?? [])] };
}
