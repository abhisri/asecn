// run/goldHuntFrozenBlobAst.ts — the shared TypeScript-AST evaluator for
// FROZEN-BLOB mechanical reconstruction (non-R2 authorities design §0).
//
// Frozen benchmark/curriculum blobs are TypeScript source. Regex extraction
// cannot honestly reconstruct nested payloads, prototype-carried fields or
// fixture literals — the TypeScript compiler API can, without executing a
// single line of blob code. `evalLiteral` is a BOUNDED STRUCTURAL evaluator
// over the KNOWN fixture grammar; anything outside it returns a typed
// `{ unsupported }` marker — never a guess, never eval().
//
// Canonical SEMANTIC SNAPSHOTS: both blob-evaluated values and live runtime
// values serialize to one canonical, key-sorted JSON form in which
// prototype-carried enumerable fields appear under `"[[proto]]"` (a non-magic key — assigning a literal "__proto__" property would trigger the prototype setter and silently drop the field) — so a
// blob `Object.assign(Object.create({a:1}), {b:2})` and the runtime object
// built the same way produce IDENTICAL snapshots.

import * as ts from 'typescript';

export type SnapshotValue =
  | string | number | boolean | null
  | SnapshotValue[]
  | { [k: string]: SnapshotValue };

export interface EvalFailure { unsupported: string }
export type EvalResult = { ok: true; value: unknown } | { ok: false; why: string };

export function parseFrozenBlob(text: string, name = 'frozen_blob.ts'): ts.SourceFile {
  return ts.createSourceFile(name, text, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TS);
}

const PROTO_KEY = '__proto__snapshot__';

/** Bounded structural evaluation of a fixture-grammar expression node. */
export function evalLiteral(node: ts.Expression, env: ReadonlyMap<string, ts.Expression>, depth = 0): EvalResult {
  if (depth > 32) return { ok: false, why: 'depth cap exceeded' };
  // unwrap casts/parens: `x as unknown as T`, `(x)`
  if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) return evalLiteral(node.expression, env, depth + 1);
  if (ts.isParenthesizedExpression(node)) return evalLiteral(node.expression, env, depth + 1);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return { ok: true, value: node.text };
  if (ts.isNumericLiteral(node)) return { ok: true, value: Number(node.text) };
  if (node.kind === ts.SyntaxKind.TrueKeyword) return { ok: true, value: true };
  if (node.kind === ts.SyntaxKind.FalseKeyword) return { ok: true, value: false };
  if (node.kind === ts.SyntaxKind.NullKeyword) return { ok: true, value: null };
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand)) {
    return { ok: true, value: -Number(node.operand.text) };
  }
  if (ts.isIdentifier(node)) {
    const bound = env.get(node.text);
    if (bound === undefined) return { ok: false, why: `unresolved identifier '${node.text}'` };
    return evalLiteral(bound, env, depth + 1);
  }
  if (ts.isArrayLiteralExpression(node)) {
    const out: unknown[] = [];
    for (const el of node.elements) {
      const r = evalLiteral(el, env, depth + 1);
      if (!r.ok) return r;
      out.push(r.value);
    }
    return { ok: true, value: out };
  }
  if (ts.isObjectLiteralExpression(node)) {
    const obj: Record<string, unknown> = {};
    for (const p of node.properties) {
      if (!ts.isPropertyAssignment(p)) return { ok: false, why: `unsupported object member kind ${ts.SyntaxKind[p.kind]}` };
      const name = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : null;
      if (name === null) return { ok: false, why: 'unsupported property name kind' };
      const r = evalLiteral(p.initializer, env, depth + 1);
      if (!r.ok) return r;
      obj[name] = r.value;
    }
    return { ok: true, value: obj };
  }
  if (ts.isCallExpression(node)) {
    const callee = node.expression;
    // math0 AST constructors (the fixture grammar's own vocabulary)
    if (ts.isIdentifier(callee)) {
      const args: unknown[] = [];
      for (const a of node.arguments) {
        const r = evalLiteral(a, env, depth + 1);
        if (!r.ok) return r;
        args.push(r.value);
      }
      switch (callee.text) {
        case 'V': return { ok: true, value: { kind: 'var', name: args[0] } };
        case 'C': return { ok: true, value: { kind: 'const', value: args[0] } };
        case 'Add': return { ok: true, value: { kind: 'add', left: args[0], right: args[1] } };
        case 'Sub': return { ok: true, value: { kind: 'sub', left: args[0], right: args[1] } };
        case 'Mul': return { ok: true, value: { kind: 'mul', left: args[0], right: args[1] } };
        case 'Pow': return { ok: true, value: { kind: 'pow', left: args[0], right: args[1] } };
        case 'Eq': return { ok: true, value: { kind: 'eq', left: args[0], right: args[1] } };
        default: return { ok: false, why: `unsupported call '${callee.text}'` };
      }
    }
    // Object.create(protoLiteral) / Object.assign(Object.create(p), props…)
    if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === 'Object') {
      if (callee.name.text === 'create') {
        const r = evalLiteral(node.arguments[0], env, depth + 1);
        if (!r.ok) return r;
        return { ok: true, value: { [PROTO_KEY]: r.value } };
      }
      if (callee.name.text === 'assign') {
        const target = evalLiteral(node.arguments[0], env, depth + 1);
        if (!target.ok) return target;
        const merged = { ...(target.value as Record<string, unknown>) };
        for (const src of node.arguments.slice(1)) {
          const r = evalLiteral(src, env, depth + 1);
          if (!r.ok) return r;
          Object.assign(merged, r.value as Record<string, unknown>);
        }
        return { ok: true, value: merged };
      }
      return { ok: false, why: `unsupported Object.${callee.name.text}` };
    }
    return { ok: false, why: `unsupported call shape ${ts.SyntaxKind[callee.kind]}` };
  }
  return { ok: false, why: `unsupported node kind ${ts.SyntaxKind[node.kind]}` };
}

/** Canonicalize a BLOB-EVALUATED value (from evalLiteral). The "[[proto]]"
 *  entry is appended LAST — insertion order is serialization order, and the
 *  runtime canonicalizer appends its prototype block last too, so both
 *  sides produce byte-identical snapshots. */
export function canonicalizeEvaluated(v: unknown): SnapshotValue {
  if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v as SnapshotValue;
  if (Array.isArray(v)) return v.map(canonicalizeEvaluated);
  if (typeof v === 'object') {
    const rec = v as Record<string, unknown>;
    const out: Record<string, SnapshotValue> = {};
    for (const k of Object.keys(rec).sort()) {
      if (k === PROTO_KEY) continue;
      out[k] = canonicalizeEvaluated(rec[k]);
    }
    if (Object.prototype.hasOwnProperty.call(rec, PROTO_KEY)) out['[[proto]]'] = canonicalizeEvaluated(rec[PROTO_KEY]);
    return out;
  }
  return `<<unsnapshotable:${typeof v}>>`;
}

/** Canonicalize a LIVE RUNTIME value (e.g. a registry-built pose): own
 *  enumerable properties sorted; a non-default prototype's enumerable fields
 *  appear under "[[proto]]" (matching the blob-side Object.create shape). */
export function canonicalizeRuntime(v: unknown, depth = 0): SnapshotValue {
  if (depth > 32) return '<<depth-cap>>';
  if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v as SnapshotValue;
  if (v === undefined) return '<<undefined>>';
  if (Array.isArray(v)) return v.map((x) => canonicalizeRuntime(x, depth + 1));
  if (typeof v === 'object') {
    const out: Record<string, SnapshotValue> = {};
    for (const k of Object.keys(v as object).sort()) out[k] = canonicalizeRuntime((v as Record<string, unknown>)[k], depth + 1);
    const proto = Object.getPrototypeOf(v);
    if (proto !== null && proto !== Object.prototype) {
      const pkeys = Object.keys(proto as object);
      if (pkeys.length > 0) {
        const p: Record<string, SnapshotValue> = {};
        for (const k of pkeys.sort()) p[k] = canonicalizeRuntime((proto as Record<string, unknown>)[k], depth + 1);
        out['[[proto]]'] = p;
      }
    }
    return out;
  }
  return `<<unsnapshotable:${typeof v}>>`;
}

export const snapshotString = (v: SnapshotValue): string => JSON.stringify(v);
