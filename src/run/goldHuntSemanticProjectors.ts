// goldHuntSemanticProjectors.ts — OI-144 correction round (design §11.2):
// PATH-1 class-specific semantic projectors. "Complete content produced zero
// parseable equation-TEXT fragments" never again concludes anything — a row
// is FORM_BEARING through structural projection, MECHANICALLY_DISJOINT only
// through a non-vacuous typed proof receipt, and UNRESOLVED whenever its
// shape cannot be completely inspected.
//
// Path 1 projects TYPED RUNTIME OBJECTS (the frozen-blob-verified eqlevel
// registry) and CAPTURED COMMITTED SEGMENTS (TypeScript compiler AST). The
// independent path 2 lives in goldHuntCurriculumIdentityRegistries.
// deriveExpectedSemanticCoverage and shares ONLY the equation normalizer and
// the closed grammar (design §11.2 independence rule).

import * as ts from 'typescript';

export interface SemanticProof {
  kind: 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION' | 'CLOSED_ARTIFACT_KIND_OUTSIDE_MATH0_CANDIDATE_ONTOLOGY';
  projectorVersion: string;
  /** structural coverage: fields/nodes the projector completely inspected */
  coveredCount: number;
  /** why no candidate-comparable equation can occur in this artifact */
  reason: string;
}

export interface ProjectionResult {
  status: 'form-bearing' | 'mechanically-disjoint' | 'unresolved-semantic-capture';
  /** sorted normalized-form MULTISET (duplicates preserved — the agreement
   *  unit between the two derivation paths) */
  forms: string[];
  proof?: SemanticProof;
  witness: string;
  projectorVersion: string;
  coveredFields: string[];
  /** ROUND 3 (design §13.3 R3-D): the projector's OWN coverage measure with
   *  its explicit unit — consumed by the typed ProjectionProvenance. */
  covered: { count: number; unit: ProvenanceCoverageUnit };
}

type Normalizer = (raw: string) => string;

// ── R-A (design §12.2): CLOSED ruled-notation projection ─────────────────────
// Committed curriculum content writes relations in its own notation: `A → B`
// and `A ≡ B` relation lines, superscript squares/cubes (`x²`), implicit
// numeric coefficients (`5x`), and implicit parenthesized products
// (`(x+2)(x+3)`). Each rewrite below is a CLOSED rule; a relation enters the
// comparable universe ONLY when BOTH rewritten sides parse under the
// production grammar. This is projection of committed notation — never a
// manual matcher list.
// ROUND 3 (design §13.2): the FROZEN relation-occurrence enumeration rule.
// v1 handled only `→`/`≡` and split each piece at the FIRST glyph — a
// multi-relation literal projected only partially (the §13.1 named
// committed relations were absent from the matcher basis). v2 enumerates
// EVERY occurrence of `=`, `→`, and `≡` per piece; the maximal-trim rule
// runs per occurrence, and a side containing a neighboring glyph never
// parses, so occurrences stay disjoint. Non-relation uses of `=` (`===`,
// `<=`, `=>`, …) are parse-guarded: their sides refuse the grammar.
export const RULED_NOTATION_VERSION = 'ruled-notation-projection/v2';
export function projectRuledNotation(
  text: string,
  parseEquation: (s: string) => unknown,
  normalize: Normalizer,
): { forms: string[]; relationsSeen: number; relationsProjected: number } {
  const forms: string[] = [];
  let relationsSeen = 0;
  let relationsProjected = 0;
  // the CLOSED rewrite, in the §13.2 order: implicit digit-coefficient;
  // superscript squares/cubes/fourth powers; implicit parenthesized
  // products (`)(` and `5(`).
  const rewrite = (side: string): string => side
    .replace(/(\d)([A-Za-z])/g, '$1 * $2')
    .replace(/([A-Za-z0-9)])²/g, '($1 * $1)')
    .replace(/([A-Za-z0-9)])³/g, '(($1 * $1) * $1)')
    .replace(/([A-Za-z0-9)])⁴/g, '(($1 * $1) * ($1 * $1))')
    .replace(/\)\s*\(/g, ') * (')
    .replace(/(\d)\s*\(/g, '$1 * (');
  // a relation piece may carry leading prose (label headers) or trailing
  // prose — the CLOSED trim rule: lhs = the maximal parseable SUFFIX of the
  // pre-glyph text; rhs = the maximal parseable PREFIX of the post-glyph
  // text (token-boundary steps). Both sides must parse or the occurrence
  // stays unprojected (a counted refusal, never an error).
  const maximalSuffix = (x: string): string | null => {
    const toks = x.trim().split(/\s+/);
    for (let i = 0; i < toks.length; i++) {
      const cand = toks.slice(i).join(' ');
      try { parseEquation(`${cand} = 0`); return cand; } catch { /* shrink */ }
    }
    return null;
  };
  const maximalPrefix = (x: string): string | null => {
    const toks = x.trim().split(/\s+/);
    for (let i = toks.length; i >= 1; i--) {
      const cand = toks.slice(0, i).join(' ');
      try { parseEquation(`${cand} = 0`); return cand; } catch { /* shrink */ }
    }
    return null;
  };
  for (const piece of text.split(/[·\n]/)) {
    for (let k = 0; k < piece.length; k++) {
      const ch = piece[k];
      if (ch !== '=' && ch !== '→' && ch !== '≡') continue;
      relationsSeen++;
      const l0 = rewrite(piece.slice(0, k).trim());
      const r0 = rewrite(piece.slice(k + 1).trim());
      const l = l0.length === 0 ? null : maximalSuffix(l0);
      const r = r0.length === 0 ? null : maximalPrefix(r0);
      if (l === null || r === null) continue;
      const eq = `${l} = ${r}`;
      try { parseEquation(eq); forms.push(normalize(eq)); relationsProjected++; } catch { /* both sides must parse; refused occurrences stay unprojected */ }
    }
  }
  return { forms: forms.sort(), relationsSeen, relationsProjected };
}

// ── ROUND 3 (design §13.3 R3-D): the CLOSED typed projection provenance ──────
export const PROVENANCE_COVERAGE_UNITS = ['ast-nodes', 'characters', 'pose-fields', 'object-graph-fields', 'records'] as const;
export type ProvenanceCoverageUnit = (typeof PROVENANCE_COVERAGE_UNITS)[number];

export interface ProjectionProvenance {
  projectorVersion: string;
  projectionClass: string;
  projectedFormCount: number;
  /** the projector's OWN measure, in `coverageUnit` — never a serialized-
   *  content length standing in for a node count */
  coveredCount: number;
  coverageUnit: ProvenanceCoverageUnit;
  sourcePath: string;
  sourceCommit: string;
  sourceSha256: string;
  disposition: 'form-bearing' | 'mechanically-disjoint' | 'unresolved-semantic-capture';
}

export const PROJECTION_PROVENANCE_FIELDS = [
  'projectorVersion', 'projectionClass', 'projectedFormCount', 'coveredCount',
  'coverageUnit', 'sourcePath', 'sourceCommit', 'sourceSha256', 'disposition',
] as const;

/** Totality validator for the closed schema. Returns a defect description
 *  (for a typed manifest row) or null when the provenance validates.
 *  Extra fields — including the legacy `formCount`, whose semantics
 *  `projectedFormCount` carries — are defects (duplicated/extra). */
export function validateProjectionProvenance(v: unknown): string | null {
  if (v === null || typeof v !== 'object') return 'provenance is absent or not an object';
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
  for (const f of PROJECTION_PROVENANCE_FIELDS) if (!keys.includes(f)) return `provenance is missing the '${f}' field`;
  for (const k of keys) if (!(PROJECTION_PROVENANCE_FIELDS as readonly string[]).includes(k)) return `provenance carries an extra field '${k}' outside the closed schema${k === 'formCount' ? ' (duplicated count semantics — projectedFormCount is the schema field)' : ''}`;
  if (typeof o.projectorVersion !== 'string' || o.projectorVersion.length === 0) return `provenance field 'projectorVersion' is not a non-empty string`;
  if (typeof o.projectionClass !== 'string' || o.projectionClass.length === 0) return `provenance field 'projectionClass' is not a non-empty string`;
  if (typeof o.projectedFormCount !== 'number' || !Number.isSafeInteger(o.projectedFormCount) || o.projectedFormCount < 0) return `provenance field 'projectedFormCount' is not a non-negative integer`;
  if (typeof o.coveredCount !== 'number' || !Number.isSafeInteger(o.coveredCount) || o.coveredCount < 0) return `provenance field 'coveredCount' is not a non-negative integer`;
  if (!(PROVENANCE_COVERAGE_UNITS as readonly string[]).includes(String(o.coverageUnit))) return `provenance field 'coverageUnit' is not one of the closed units (${PROVENANCE_COVERAGE_UNITS.join(', ')})`;
  if (typeof o.sourcePath !== 'string' || o.sourcePath.length === 0) return `provenance field 'sourcePath' is not a non-empty string`;
  if (typeof o.sourceCommit !== 'string' || o.sourceCommit.length === 0) return `provenance field 'sourceCommit' is not a non-empty string`;
  if (typeof o.sourceSha256 !== 'string' || o.sourceSha256.length === 0) return `provenance field 'sourceSha256' is not a non-empty string`;
  if (!['form-bearing', 'mechanically-disjoint', 'unresolved-semantic-capture'].includes(String(o.disposition))) return `provenance field 'disposition' is not a semantic status`;
  return null;
}

// ── R-C (design §12.2): the governed UNBOUNDED-first extraction cap ──────────
export const EXTRACTION_GOVERNED_CAP = 4096;

// ── closed typed walkers (own-data-property, plain-prototype discipline) ─────

function isPlain(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function ownData(o: object, k: string): { present: boolean; value?: unknown } {
  const d = Object.getOwnPropertyDescriptor(o, k);
  if (d === undefined || d.get !== undefined || d.set !== undefined) return { present: false };
  return { present: true, value: d.value };
}

/** exact own-key set (Reflect.ownKeys — symbols refuse) */
function exactKeys(o: object, keys: readonly string[]): boolean {
  const own = Reflect.ownKeys(o);
  return own.length === keys.length && own.every((k) => typeof k === 'string' && (keys as readonly string[]).includes(k));
}

/** Closed MathExpr walker: var/const/add/sub/mul/pow trees, counting nodes.
 *  Returns null on ANY shape violation (the caller types UNRESOLVED). */
export function walkMathExpr(v: unknown, counter: { n: number }): { kind: string; [k: string]: unknown } | null {
  if (counter.n > 5_000) return null;
  counter.n++;
  if (!isPlain(v)) return null;
  const kind = ownData(v, 'kind');
  if (!kind.present || typeof kind.value !== 'string') return null;
  if (kind.value === 'var') {
    if (!exactKeys(v, ['kind', 'name'])) return null;
    const name = ownData(v, 'name');
    return name.present && typeof name.value === 'string' && name.value.length > 0 ? { kind: 'var', name: name.value } : null;
  }
  if (kind.value === 'const') {
    if (!exactKeys(v, ['kind', 'value'])) return null;
    const val = ownData(v, 'value');
    return val.present && typeof val.value === 'number' && Number.isFinite(val.value) ? { kind: 'const', value: val.value } : null;
  }
  if (kind.value === 'add' || kind.value === 'sub' || kind.value === 'mul' || kind.value === 'pow') {
    if (!exactKeys(v, ['kind', 'left', 'right'])) return null;
    const l = walkMathExpr(ownData(v, 'left').value, counter);
    const r = walkMathExpr(ownData(v, 'right').value, counter);
    return l !== null && r !== null ? { kind: kind.value, left: l, right: r } : null;
  }
  return null;
}

export function walkMathEquation(v: unknown, counter: { n: number }): { kind: 'eq'; left: unknown; right: unknown } | null {
  if (!isPlain(v)) return null;
  const kind = ownData(v, 'kind');
  if (!kind.present || kind.value !== 'eq') return null;
  if (!exactKeys(v, ['kind', 'left', 'right'])) return null;
  const l = walkMathExpr(ownData(v, 'left').value, counter);
  const r = walkMathExpr(ownData(v, 'right').value, counter);
  return l !== null && r !== null ? { kind: 'eq', left: l, right: r } : null;
}

// ── EQLEVEL pose projector (design §11.2, projector eqlevel-typed-projection/v2)

const EQLEVEL_PROJECTOR_VERSION = 'eqlevel-typed-projection/v3';

/** ROUND 3 (design §13.3 R3-E): the CLOSED complete-graph projection —
 *  descriptors-only own-data walk at every level INCLUDING plain prototype
 *  levels; every complete MathEquation subtree found anywhere in the graph
 *  is RECOVERED as a form. Accessors, symbol keys, reflective raises, and
 *  depth/size overflow are genuinely-incomplete coverage (the caller keeps
 *  UNRESOLVED). An ABSENT property or array hole under a trusted terminal
 *  prototype (Object.prototype / Array.prototype / null) is a CLOSED
 *  absence — inspected-empty, not incomplete. */
export function projectCompleteObjectGraph(
  pose: unknown,
  printEquation: (eq: unknown) => string,
  normalize: Normalizer,
): { complete: true; fieldsInspected: number; forms: string[] } | { complete: false; why: string; fieldsInspected: number } {
  let fields = 0;
  const forms: string[] = [];
  const stack = new Set<object>();
  const walk = (v: unknown, depth: number): string | null => {
    if (depth > 32) return 'graph depth exceeds the closed bound (32)';
    if (v === null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' || typeof v === 'undefined') { fields++; return null; }
    if (typeof v !== 'object') return `a '${typeof v}' value is not inspectable data`;
    const o = v as object;
    if (stack.has(o)) return 'the graph is cyclic — not a closed data shape';
    if (fields > 5_000) return 'graph size exceeds the closed bound (5000 fields)';
    stack.add(o);
    const why = ((): string | null => {
      // a complete MathEquation subtree anywhere is RECOVERED as a form; a
      // grammar-refused recovered tree contributes no form but the subtree
      // is still completely-inspected data.
      const counter = { n: 0 };
      const eq = walkMathEquation(v, counter);
      if (eq !== null) {
        fields += counter.n + 1;
        try { forms.push(normalize(printEquation(eq))); } catch { /* refused by the grammar */ }
        return null;
      }
      if (Array.isArray(v)) {
        const len = v.length;
        if (!Number.isSafeInteger(len) || len < 0) return 'array length is not a safe integer';
        for (let i = 0; i < len; i++) {
          const d = Object.getOwnPropertyDescriptor(v, String(i));
          if (d === undefined) { fields++; continue; }   // hole: closed absence
          if (d.get !== undefined || d.set !== undefined) return `array index ${i} is accessor-backed (uninspectable without invocation)`;
          const w = walk(d.value, depth + 1);
          if (w !== null) return w;
        }
        const proto = Object.getPrototypeOf(v);
        return proto === Array.prototype || proto === null ? null : 'array has a non-standard prototype';
      }
      let cur: object | null = o;
      while (cur !== null && cur !== Object.prototype) {
        const keys = Reflect.ownKeys(cur);
        for (const k of keys) {
          if (typeof k !== 'string') return 'a symbol-keyed property is outside the closed shape';
          const d = Object.getOwnPropertyDescriptor(cur, k);
          if (d === undefined || d.get !== undefined || d.set !== undefined) return `property '${k}' is accessor-backed (uninspectable without invocation)`;
          fields++;
          const w = walk(d.value, depth + 1);
          if (w !== null) return w;
        }
        cur = Object.getPrototypeOf(cur);
      }
      return null;
    })();
    stack.delete(o);
    return why;
  };
  try {
    const why = walk(pose, 0);
    if (why !== null) return { complete: false, why, fieldsInspected: fields };
    return { complete: true, fieldsInspected: fields, forms: forms.sort() };
  } catch (e) {
    return { complete: false, why: `a reflective operation raised during the graph walk (${e instanceof Error ? e.message.slice(0, 60) : 'non-Error raise'})`, fieldsInspected: fields };
  }
}

/** the closed non-equation pose-kind field schemas: every field of every
 *  relevant kind is enumerated; a complete match earns the artifact-kind
 *  disjointness receipt. `n`=finite number, `s`=non-empty string,
 *  `point`=plain {x,y[,answer]} numbers, `nums`=dense finite-number array. */
const CONSTRUCT_SCHEMAS: Record<string, Record<string, 'n' | 's' | 'point' | 'nums' | 'n?' | 's?'>> = {
  'construct-function-evaluation': { fnId: 's', args: 'nums', expectedAnswer: 'n?' },
  'construct-slope': { p1: 'point', p2: 'point', hint: 's?' },
  'construct-limit-candidate': { fnId: 's' },
  'construct-derivative-candidate': { fnId: 's' },
  'construct-antiderivative-candidate': { fnId: 's' },
  'construct-definite-integral-candidate': { fnId: 's', a: 'n', b: 'n' },
  'construct-ftc-evidence-candidate': { fnId: 's', a: 'n', b: 'n' },
  'prove-forall-n-sum': { base: 's' },
};

function checkPoint(v: unknown): number {
  if (!isPlain(v)) return -1;
  const keys = Reflect.ownKeys(v);
  if (!keys.every((k) => typeof k === 'string' && ['x', 'y', 'answer', 'hint'].includes(k))) return -1;
  // R-F (design §12.2): x and y are MANDATORY data fields of a point.
  if (!(keys as string[]).includes('x') || !(keys as string[]).includes('y')) return -1;
  let covered = 0;
  for (const k of keys as string[]) {
    const d = ownData(v, k);
    if (!d.present) return -1;
    if (k === 'hint') { if (typeof d.value !== 'string') return -1; }
    else if (typeof d.value !== 'number' || !Number.isFinite(d.value)) return -1;
    covered++;
  }
  return covered;
}

/** R-F: dense finite-number array — every index 0..len-1 an own data
 *  property holding a finite number; sparse or accessor-backed → false. */
function denseFiniteNums(v: unknown): number {
  if (!Array.isArray(v)) return -1;
  const len = v.length;
  if (!Number.isSafeInteger(len) || len < 0) return -1;
  for (let i = 0; i < len; i++) {
    const d = Object.getOwnPropertyDescriptor(v, String(i));
    if (d === undefined || d.get !== undefined || d.set !== undefined) return -1;
    if (typeof d.value !== 'number' || !Number.isFinite(d.value)) return -1;
  }
  return len;
}

export function projectEqlevelPose(
  kind: string,
  role: string,
  pose: unknown,
  printEquation: (eq: unknown) => string,
  normalize: Normalizer,
): ProjectionResult {
  const V = EQLEVEL_PROJECTOR_VERSION;
  const unresolved = (why: string, covered: string[] = []): ProjectionResult =>
    ({ status: 'unresolved-semantic-capture', forms: [], witness: `typed projection incomplete: ${why} — the pose shape was not completely inspected; UNRESOLVED (fail-closed)`, projectorVersion: V, coveredFields: covered, covered: { count: covered.length, unit: 'pose-fields' } });
  // R-F (design §12.2): the projector is EXCEPTION-TOTAL — any reflective
  // raise (Proxy trap, hostile accessor reached through a reflective op)
  // is caught and typed UNRESOLVED; nothing escapes.
  try {
    const first = projectEqlevelPoseInner(kind, role, pose, printEquation, normalize, V, unresolved);
    if (first.status !== 'unresolved-semantic-capture') return first;
    // ROUND 3 (design §13.3 R3-E): the schema path refused an irregular
    // shape — the CLOSED complete-graph projection now decides whether the
    // coverage is GENUINELY incomplete. Complete graph + recovered
    // equation subtrees ⇒ form-bearing (a valid sibling equation never
    // disappears because another field is irregular); complete graph +
    // zero equations ⇒ mechanically disjoint with an object-graph receipt;
    // incomplete graph (accessor, symbol, raise, overflow) ⇒ UNRESOLVED.
    const g = projectCompleteObjectGraph(pose, printEquation, normalize);
    if (!g.complete) {
      return { ...first, witness: `${first.witness}; the complete-graph projection is also incomplete: ${g.why} (${g.fieldsInspected} graph fields inspected before the stop)`, covered: { count: g.fieldsInspected, unit: 'object-graph-fields' } };
    }
    if (g.forms.length > 0) {
      return {
        status: 'form-bearing', forms: g.forms,
        witness: `complete-graph projection over the irregular-shape pose: every field of the frozen object graph was inspected (${g.fieldsInspected} graph fields; descriptors-only, plain prototype levels included) and ${g.forms.length} complete committed equation subtree(s) RECOVERED — the irregular sibling (${first.witness.slice(26, 110)}) is inspectable data, not lost evidence (design §13.3 R3-E)`,
        projectorVersion: V, coveredFields: ['(complete-object-graph)'], covered: { count: g.fieldsInspected, unit: 'object-graph-fields' },
      };
    }
    return {
      status: 'mechanically-disjoint', forms: [],
      proof: { kind: 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION', projectorVersion: V, coveredCount: g.fieldsInspected, reason: `the complete frozen object graph was inspected (${g.fieldsInspected} graph fields; descriptors-only own data at every plain prototype level; absences under trusted terminal prototypes are closed) and contains NO complete MathEquation subtree — no candidate-comparable equation can occur; the irregular shape (${first.witness.slice(26, 100)}) is inspectable data, not incomplete coverage` },
      witness: `complete-graph projection: ${g.fieldsInspected} graph fields inspected, zero equation subtrees — mechanically disjoint on an object-graph receipt (design §13.3 R3-E)`,
      projectorVersion: V, coveredFields: ['(complete-object-graph)'], covered: { count: g.fieldsInspected, unit: 'object-graph-fields' },
    };
  } catch (e) {
    return unresolved(`a reflective operation raised during inspection (${e instanceof Error ? e.message.slice(0, 60) : 'non-Error raise'})`);
  }
}

function projectEqlevelPoseInner(
  kind: string,
  role: string,
  pose: unknown,
  printEquation: (eq: unknown) => string,
  normalize: Normalizer,
  V: string,
  unresolved: (why: string, covered?: string[]) => ProjectionResult,
): ProjectionResult {
  if (!isPlain(pose)) return unresolved('the pose object has a non-plain prototype or is not an object (own-data plain-prototype discipline)');
  const kindProp = ownData(pose, 'kind');
  if (!kindProp.present || kindProp.value !== kind) return unresolved(`pose.kind is not the registry kind '${kind}' as an own data property`);

  if (kind === 'prove-expression-equivalence') {
    if (!exactKeys(pose, ['kind', 'left', 'right'])) return unresolved('prove-expression-equivalence requires exactly {kind,left,right}', ['kind']);
    const counter = { n: 0 };
    const l = walkMathExpr(ownData(pose, 'left').value, counter);
    const r = walkMathExpr(ownData(pose, 'right').value, counter);
    if (l === null || r === null) return unresolved('left/right is not a complete closed MathExpr tree', ['kind', 'left', 'right']);
    const form = normalize(printEquation({ kind: 'eq', left: l, right: r }));
    return {
      status: 'form-bearing', forms: [form],
      witness: `typed projection: Eq(left, right) built from the frozen-blob-verified pose and printed through the production printer (${counter.n} expression nodes walked; role '${role}' never suppresses projection)`,
      projectorVersion: V, coveredFields: ['kind', 'left', 'right'], covered: { count: 3 + counter.n, unit: 'pose-fields' },
    };
  }
  if (kind === 'solve-equation') {
    if (!exactKeys(pose, ['kind', 'premises', 'goal'])) return unresolved('solve-equation requires exactly {kind,premises,goal}', ['kind']);
    const premises = ownData(pose, 'premises').value;
    if (!Array.isArray(premises)) return unresolved('premises is not an array', ['kind', 'premises']);
    const counter = { n: 0 };
    const forms: string[] = [];
    for (let i = 0; i < premises.length; i++) {
      const eq = walkMathEquation(premises[i], counter);
      if (eq === null) return unresolved(`premises[${i}] is not a complete closed MathEquation`, ['kind', 'premises']);
      forms.push(normalize(printEquation(eq)));
    }
    const goal = walkMathEquation(ownData(pose, 'goal').value, counter);
    if (goal === null) return unresolved('goal is not a complete closed MathEquation', ['kind', 'premises', 'goal']);
    forms.push(normalize(printEquation(goal)));
    forms.sort();
    return {
      status: 'form-bearing', forms,
      witness: `typed projection: every premise plus the goal printed through the production printer (${premises.length} premise(s) + goal; ${counter.n} nodes walked)`,
      projectorVersion: V, coveredFields: ['kind', 'premises', 'goal'], covered: { count: 3 + counter.n, unit: 'pose-fields' },
    };
  }
  if (kind === 'evaluate-expression') {
    if (!exactKeys(pose, ['kind', 'body', 'param', 'at'])) return unresolved('evaluate-expression requires exactly {kind,body,param,at}', ['kind']);
    const counter = { n: 0 };
    const body = walkMathExpr(ownData(pose, 'body').value, counter);
    const param = ownData(pose, 'param').value;
    const at = ownData(pose, 'at').value;
    if (body === null) return unresolved('body is not a complete closed MathExpr tree', ['kind', 'body']);
    if (typeof param !== 'string' || typeof at !== 'number' || !Number.isFinite(at)) return unresolved('param/at are not string/finite-number', ['kind', 'body', 'param', 'at']);
    return {
      status: 'mechanically-disjoint', forms: [],
      proof: { kind: 'CLOSED_ARTIFACT_KIND_OUTSIDE_MATH0_CANDIDATE_ONTOLOGY', projectorVersion: V, coveredCount: 4 + counter.n, reason: 'an expression-evaluation pose carries ONE MathExpr body plus a binding point — no equation exists in the artifact, and the frozen candidate ontology is equation/program pairs; the complete typed field set {kind,body,param,at} was enumerated' },
      witness: `typed artifact-kind proof: complete field enumeration {kind,body,param,at}; the body is a single expression (${counter.n} nodes), not an equation`,
      projectorVersion: V, coveredFields: ['kind', 'body', 'param', 'at'], covered: { count: 4 + counter.n, unit: 'pose-fields' },
    };
  }
  const schema = CONSTRUCT_SCHEMAS[kind];
  if (schema === undefined) return unresolved(`pose kind '${kind}' has no closed schema — unknown kinds stay UNRESOLVED`);
  const required = Object.keys(schema).filter((k) => !schema[k].endsWith('?'));
  const allowed = ['kind', ...Object.keys(schema)];
  const own = Reflect.ownKeys(pose);
  if (!own.every((k) => typeof k === 'string' && allowed.includes(k))) return unresolved(`pose carries fields outside the closed '${kind}' schema [${own.map(String).join(',')}]`, ['kind']);
  const covered: string[] = ['kind'];
  let coveredCount = 1;
  for (const f of required) {
    const d = ownData(pose, f);
    if (!d.present) return unresolved(`required field '${f}' is missing or non-data`, covered);
    const t = schema[f].replace('?', '');
    if (t === 'n' && (typeof d.value !== 'number' || !Number.isFinite(d.value))) return unresolved(`field '${f}' is not a finite number`, covered);
    if (t === 's' && (typeof d.value !== 'string' || d.value.length === 0)) return unresolved(`field '${f}' is not a non-empty string`, covered);
    if (t === 'point') { const c = checkPoint(d.value); if (c < 0) return unresolved(`field '${f}' is not a plain numeric point`, covered); coveredCount += c; }
    if (t === 'nums') {
      const n2 = denseFiniteNums(d.value);
      if (n2 < 0) return unresolved(`field '${f}' is not a DENSE finite-number array`, covered);
      coveredCount += n2;
    }
    covered.push(f); coveredCount++;
  }
  for (const f of Object.keys(schema).filter((k) => schema[k].endsWith('?'))) {
    // R-F: DESCRIPTOR-ONLY inspection — a direct property read would fire a
    // hostile getter; presence is Reflect.ownKeys, the value is the
    // descriptor's, and an accessor-backed optional is typed UNRESOLVED.
    if (!Reflect.ownKeys(pose).includes(f)) continue;
    const d = ownData(pose, f);
    if (!d.present) return unresolved(`optional field '${f}' is an accessor (descriptor-only inspection; a raising getter never fires)`, covered);
    const t = schema[f].replace('?', '');
    if (t === 'n' && (typeof d.value !== 'number' || !Number.isFinite(d.value))) return unresolved(`optional field '${f}' is not a finite number`, covered);
    if (t === 's' && typeof d.value !== 'string') return unresolved(`optional field '${f}' is not a string`, covered);
    covered.push(f); coveredCount++;
  }
  return {
    status: 'mechanically-disjoint', forms: [],
    proof: { kind: 'CLOSED_ARTIFACT_KIND_OUTSIDE_MATH0_CANDIDATE_ONTOLOGY', projectorVersion: V, coveredCount, reason: `the '${kind}' pose kind is a construction/observation artifact whose CLOSED field schema (${allowed.join(', ')}) contains no MathExpr- or MathEquation-typed value — no candidate-comparable equation can occur; every field was enumerated and type-checked (Option-B artifact-kind rule: the frozen candidate ontology is math0 equation/program pairs)` },
    witness: `typed artifact-kind proof: complete closed-schema enumeration of '${kind}' (${coveredCount} field/element checks)`,
    projectorVersion: V, coveredFields: covered, covered: { count: coveredCount, unit: 'pose-fields' },
  };
}

// ── committed-segment TypeScript-AST projector (chunk/law/def/game classes) ──

export const SEGMENT_PROJECTOR_VERSION = 'chunk-ts-ast-projection/v2';
const CONSTRUCTORS = new Set(['Eq', 'Add', 'Sub', 'Mul', 'Pow', 'V', 'C']);

export interface SegmentProjection {
  /** sorted normalized-form multiset (constructor equations + literal-content extraction) */
  forms: string[];
  nodesVisited: number;
  literalCandidates: number;
  literalRefusals: number;
  /** non-null ⇒ an equation-bearing value is indirect/unresolvable → UNRESOLVED */
  indirect: string | null;
  /** R-C: non-null ⇒ an '='-bearing region exceeded the governed extraction
   *  cap without a complete parse — the row is UNRESOLVED, never disjoint */
  unbounded: string | null;
}

export function projectTsSegment(
  segment: string,
  parseEquation: (s: string) => unknown,
  printEquation: (eq: unknown) => string,
  normalize: Normalizer,
  extractFromText: (text: string) => { forms: string[]; candidates: number; refused: number },
  opts?: { fileContractSource?: string },
): SegmentProjection {
  const sf = ts.createSourceFile('segment_fragment.ts', segment, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TS);
  const forms: string[] = [];
  let nodesVisited = 0;
  let literalCandidates = 0;
  let literalRefusals = 0;
  let indirect: string | null = null;
  let unbounded: string | null = null;

  const bindings = new Map<string, unknown>();   // bounded local const → evaluated tree
  // R-B (design §12.2): CLOSED HELPER CONTRACTS — a file-local binding whose
  // complete definition establishes an expression-constructor kind is
  // followed as that constructor: `const mk = builders.get('mul')!` (also
  // base.builders.get) binds mk ≡ the 'mul' constructor; a single-call arrow
  // `const h = (a, b) => Ctor(a, b)` binds h ≡ Ctor.
  const helperContracts = new Map<string, string>();   // name → tree kind ('mul'|'pow'|…|'eq')
  const contractFromInitializer = (init: ts.Expression): string | null => {
    let x: ts.Expression = init;
    while (ts.isNonNullExpression(x) || ts.isParenthesizedExpression(x) || ts.isAsExpression(x)) x = x.expression;
    if (ts.isCallExpression(x) && ts.isPropertyAccessExpression(x.expression) && x.expression.name.text === 'get') {
      const a = x.arguments[0];
      if (x.arguments.length === 1 && a !== undefined && ts.isStringLiteralLike(a) && ['mul', 'pow', 'add', 'sub', 'div'].includes(a.text)) return a.text;
    }
    if (ts.isArrowFunction(x) && x.parameters.length === 2 && ts.isCallExpression(x.body)
      && ts.isIdentifier(x.body.expression) && CONSTRUCTORS.has(x.body.expression.text)
      && x.body.arguments.length === 2
      && x.body.arguments.every((arg, k) => ts.isIdentifier(arg) && ts.isIdentifier(x.parameters[k].name as ts.Node as ts.Identifier) && (arg as ts.Identifier).text === ((x.parameters[k].name as unknown) as ts.Identifier).text)) {
      const c = x.body.expression.text;
      return c === 'Eq' ? 'eq' : c.toLowerCase();
    }
    return null;
  };

  if (opts?.fileContractSource !== undefined) {
    try {
      const pre = ts.createSourceFile('contract_preamble.ts', opts.fileContractSource, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TS);
      const scan = (n: ts.Node): void => {
        if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer !== undefined) {
          const c = contractFromInitializer(n.initializer);
          if (c !== null) helperContracts.set(n.name.text, c);
        }
        ts.forEachChild(n, scan);
      };
      scan(pre);
    } catch { /* an unparseable preamble contributes no contracts */ }
  }

  const evalTree = (n: ts.Node): unknown | null => {
    if (ts.isParenthesizedExpression(n)) return evalTree(n.expression);
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && helperContracts.has(n.expression.text)) {
      // a contract-bound helper call evaluates as its proven constructor.
      const kindOf = helperContracts.get(n.expression.text) as string;
      if (n.arguments.length !== 2) return null;
      const l = evalTree(n.arguments[0]); const r = evalTree(n.arguments[1]);
      if (l === null || r === null) return null;
      return kindOf === 'eq' ? { kind: 'eq', left: l, right: r } : { kind: kindOf, left: l, right: r };
    }
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const name = n.expression.text;
      if (name === 'V') {
        const a = n.arguments[0];
        return n.arguments.length === 1 && a !== undefined && ts.isStringLiteralLike(a) ? { kind: 'var', name: a.text } : null;
      }
      if (name === 'C') {
        const a = n.arguments[0];
        if (n.arguments.length !== 1 || a === undefined) return null;
        if (ts.isNumericLiteral(a)) return { kind: 'const', value: Number(a.text) };
        if (ts.isPrefixUnaryExpression(a) && a.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(a.operand)) return { kind: 'const', value: -Number(a.operand.text) };
        return null;
      }
      if (name === 'Add' || name === 'Sub' || name === 'Mul' || name === 'Pow') {
        if (n.arguments.length !== 2) return null;
        const l = evalTree(n.arguments[0]); const r = evalTree(n.arguments[1]);
        return l !== null && r !== null ? { kind: name.toLowerCase(), left: l, right: r } : null;
      }
      if (name === 'Eq') {
        if (n.arguments.length !== 2) return null;
        const l = evalTree(n.arguments[0]); const r = evalTree(n.arguments[1]);
        return l !== null && r !== null ? { kind: 'eq', left: l, right: r } : null;
      }
    }
    if (ts.isIdentifier(n) && bindings.has(n.text)) return bindings.get(n.text) as unknown;
    return null;
  };

  /** is this argument, at its ROOT (unwrapping parens), a constructor-call
   *  tree? Used by the narrowed indirect rule: an unknown callee consuming
   *  TWO OR MORE root-level constructor trees is the arity-2 equation-alias
   *  pattern (mk(l, r)) and stays UNRESOLVED; a single expression tree
   *  passed to a helper (judge(expr)) is expression material, not an
   *  equation-bearing value, and never blocks the projection. */
  const isCtorTreeRoot = (n: ts.Node): boolean => {
    let x = n;
    while (ts.isParenthesizedExpression(x)) x = x.expression;
    if (ts.isIdentifier(x) && bindings.has(x.text)) return true;   // R-B: a bound identifier IS an expression value
    return ts.isCallExpression(x) && ts.isIdentifier(x.expression)
      && (CONSTRUCTORS.has(x.expression.text) || helperContracts.has(x.expression.text));
  };

  const visit = (n: ts.Node): void => {
    nodesVisited++;
    // bounded local const bindings (fully contained, mechanically evaluable)
    // + R-B closed helper contracts, registered BEFORE argument classification.
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer !== undefined) {
      const contract = contractFromInitializer(n.initializer);
      if (contract !== null) helperContracts.set(n.name.text, contract);
      const t = evalTree(n.initializer);
      if (t !== null) bindings.set(n.name.text, t);
    }
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const callee = n.expression.text;
      if (callee === 'Eq') {
        const tree = evalTree(n);
        if (tree !== null) {
          // a RECOVERED tree the production grammar refuses to round-trip
          // (e.g. negative constants) is OUTSIDE the candidate-comparable
          // ontology — it contributes no form and is counted as a refusal;
          // it is NOT indirect evidence (the tree was fully resolved).
          try { forms.push(normalize(printEquation(tree))); } catch { literalRefusals++; }
        } else if (indirect === null) {
          indirect = `an Eq(...) call at offset ${n.getStart(sf)} has arguments that are not exhaustively resolvable in-segment`;
        }
      } else if (!CONSTRUCTORS.has(callee) && !helperContracts.has(callee) && indirect === null) {
        // R-B: a contract-bound helper is a KNOWN callee — its calls evaluate
        // through the contract and are never the unknown-alias pattern.
        // NARROWED indirect rule: only the arity-2 alias pattern (an unknown
        // callee whose arguments include ≥2 root-level constructor trees —
        // mk(l, r)) is indirect equation evidence. Single expression trees
        // consumed by helpers are expression material; the enclosing label
        // literal still supplies the row's known forms.
        const ctorArgs = n.arguments.filter((a) => isCtorTreeRoot(a)).length;
        if (ctorArgs >= 2) indirect = `call to unknown '${callee}(…)' consumes ${ctorArgs} root-level constructor trees — the arity-2 equation-alias pattern; equation-bearing value not exhaustively resolvable`;
      }
    }
    if (ts.isStringLiteralLike(n)) {
      const text = n.text;
      // PER-LITERAL discipline (round-2 reconciliation, identical in both
      // paths): gate on '='/relation notation; whole-parse first under the
      // governed cap; on refusal, ONE per-literal deduped set combining the
      // ruled-notation projection and the text extraction.
      if (text.includes('=') || /[→≡]/.test(text)) {
        literalCandidates++;
        if (text.length <= EXTRACTION_GOVERNED_CAP) {
          try { parseEquation(text); forms.push(normalize(text)); }
          catch {
            literalRefusals++;
            const merged = new Set<string>();
            for (const f of projectRuledNotation(text, parseEquation, normalize).forms) merged.add(f);
            const sub = extractFromText(text);
            literalCandidates += sub.candidates;
            literalRefusals += sub.refused;
            for (const f of sub.forms) merged.add(f);
            forms.push(...[...merged].sort());
            if ((sub as { unbounded?: string | null }).unbounded != null && unbounded === null) unbounded = (sub as { unbounded?: string | null }).unbounded as string;
          }
        } else if (unbounded === null) {
          unbounded = `an '='-bearing literal of ${text.length} characters exceeds the governed ${EXTRACTION_GOVERNED_CAP}-character extraction cap — completeness cannot be claimed`;
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  forms.sort();
  return { forms, nodesVisited, literalCandidates, literalRefusals, indirect, unbounded };
}
