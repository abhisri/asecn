import { createHash } from 'crypto';

/** Data validation, not authentication of an external authority. */
export class EvidenceRefusal extends Error {
  constructor(readonly guard: string, readonly detail: string) { super(`${guard}: ${detail}`); }
}
export function requireThat(ok: unknown, guard: string, detail: string): asserts ok {
  if (!ok) throw new EvidenceRefusal(guard, detail);
}
export function integer(x: unknown, min = 0): number {
  requireThat(typeof x === 'number' && Number.isSafeInteger(x) && !Object.is(x, -0) && x >= min, 'DOMAIN', 'safe integer required');
  return x;
}
export function add(a: number, b: number): number { return integer(integer(a) + integer(b)); }
export function object(x: unknown, keys: readonly string[]): Record<string, unknown> {
  requireThat(x !== null && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype, 'SCHEMA', 'plain object required');
  const actual = Reflect.ownKeys(x);
  requireThat(actual.length === keys.length && actual.every(k => typeof k === 'string' && keys.includes(k)), 'SCHEMA', 'closed fields');
  for (const k of keys) requireThat('value' in Object.getOwnPropertyDescriptor(x, k)!, 'SCHEMA', 'accessor refused');
  return x as Record<string, unknown>;
}
export function text(x: unknown): string {
  requireThat(typeof x === 'string' && x.length > 0 && x.normalize('NFC') === x && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(x), 'DOMAIN', 'nonempty NFC string required');
  return x;
}
export function hash(x: unknown): string { const s = text(x); requireThat(/^[a-f0-9]{64}$/.test(s), 'DOMAIN', 'sha256 required'); return s; }
/** Sorted-key compact UTF-8 JSON domain. Reject hooks, cycles, sparse arrays,
 * exotic prototypes, undefined, nonfinite numbers and negative zero. */
export function canonical(value: unknown): string {
  const path = new Set<object>();
  function encode(v: unknown): string {
    if (v === null || typeof v === 'boolean') return JSON.stringify(v);
    if (typeof v === 'string') { if (v !== '') text(v); return JSON.stringify(v); }
    if (typeof v === 'number') { requireThat(Number.isFinite(v) && !Object.is(v, -0), 'DOMAIN', 'finite JSON number'); return JSON.stringify(v); }
    requireThat(v !== null && typeof v === 'object' && !path.has(v), 'SCHEMA', 'JSON data without cycles');
    path.add(v);
    let out: string;
    if (Array.isArray(v)) {
      requireThat(Reflect.ownKeys(v).length === v.length + 1, 'SCHEMA', 'dense array without extra properties');
      out = '[' + Array.from({length:v.length}, (_, i) => { const d = Object.getOwnPropertyDescriptor(v, String(i)); requireThat(d && 'value' in d, 'SCHEMA', 'dense data array'); return encode(d.value); }).join(',') + ']';
    } else {
      requireThat(Object.getPrototypeOf(v) === Object.prototype, 'SCHEMA', 'plain JSON object');
      const ks = Reflect.ownKeys(v); requireThat(ks.every(k => typeof k === 'string'), 'SCHEMA', 'string keys');
      out = '{' + (ks as string[]).sort().map(k => { text(k); const d = Object.getOwnPropertyDescriptor(v,k)!; requireThat('value' in d, 'SCHEMA', 'data properties only'); return JSON.stringify(k)+':'+encode(d.value); }).join(',') + '}';
    }
    path.delete(v); return out;
  }
  return encode(value);
}
export const sha256 = (bytes: string | Buffer): string => createHash('sha256').update(bytes).digest('hex');
export const digest = (value: unknown): string => sha256(canonical(value));
export function frozen<T>(value: T): T {
  const copy = JSON.parse(canonical(value));
  function freeze(v: any): any { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; }
  return freeze(copy);
}
export function same(a: unknown, b: unknown, guard: string): void { requireThat(canonical(a) === canonical(b), guard, 'bound values differ'); }
export function unique(xs: readonly string[], guard: string): void { requireThat(new Set(xs).size === xs.length, guard, 'duplicate member'); }

/** Caller reads the complete frozen payload; this compares bytes, not origin.
 * The inventory must be outside its own declared member universe. */
export function verifyExternalInventory(inventoryPath:string,expected:readonly {path:string;sha256:string}[],observed:readonly {path:string;sha256:string}[]):void{
  text(inventoryPath);
  for(const rows of [expected,observed]){
    unique(rows.map(r=>r.path),'INVENTORY-DUPLICATE');
    for(const r of rows){object(r,['path','sha256']);text(r.path);hash(r.sha256);requireThat(r.path!==inventoryPath,'INVENTORY-SCOPE','no self entry');}
  }
  same(expected.map(r=>r.path).sort(),observed.map(r=>r.path).sort(),'INVENTORY-MEMBERS');
  for(const r of expected)requireThat(observed.find(o=>o.path===r.path)!.sha256===r.sha256,'INVENTORY-BYTES',r.path);
}

export interface CaptureUse {
  root:string;problemDigest:string;libraryDigest:string;capturedPosition:number;consumedPosition:number;
  producerProgram:string;tuple:number[];premises:string[];goal:string;output:string;
}
/** Exact captured facts, not a proposer-input or independent validity oracle. */
export function verifyCaptureUse(captured:CaptureUse,consumed:CaptureUse):void{
  for(const x of [captured,consumed]){
    object(x,['root','problemDigest','libraryDigest','capturedPosition','consumedPosition','producerProgram','tuple','premises','goal','output']);
    text(x.root);hash(x.problemDigest);hash(x.libraryDigest);integer(x.capturedPosition);integer(x.consumedPosition);
    requireThat(Array.isArray(x.tuple)&&Array.isArray(x.premises),'CAPTURE-SCHEMA','arrays');x.tuple.forEach(i=>integer(i));x.premises.forEach(text);text(x.goal);text(x.output);text(x.producerProgram);
    requireThat(x.capturedPosition===x.consumedPosition,'CAPTURE-POSITION','wrong consumed stream position');
  }
  same(captured,consumed,'CAPTURE-BINDING');
}
