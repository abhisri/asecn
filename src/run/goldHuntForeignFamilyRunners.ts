// run/goldHuntForeignFamilyRunners.ts — PAIRED FAMILY RUNNERS for the seven
// non-math0 benchmark families (non-math0 cost-authorities design §4 + the
// §11 layering/measurement amendments).
//
// THE MEASUREMENT UNIT (design §11.3, load-bearing):
//   - shared training / classifier construction / upstream-pattern
//     reconstruction is SETUP, executed independently and identically in each
//     arm, its counters recorded and then RESET;
//   - a reported §1.4 row is a SEPARATELY EXECUTED governed problem
//     invocation, measured around the real pose handler (gametheory) or the
//     exact classical problem path (DiscoveryLoop.runQueue), with counters
//     read as before/after deltas of the arm's own sink;
//   - setup totals are never divided among rows, never assigned to one row,
//     and no total is ever duplicated across rows;
//   - equal paired totals count only because both arms actually executed the
//     problem separately (the run log records every invocation per arm).
//
// THE DECLARATION-TO-PROBLEM MAPPING (design §11.2, mechanical):
//   A frozen fixture declaration is NOT automatically a benchmark problem.
//   Each family's frozen spike blob is parsed with the TypeScript AST and
//   every declaration's ROLE is reconstructed from its use sites:
//     - TRAINING MEMBER — appears in a training list passed to a discover*
//       call on the canonical record chain;
//     - PROBLEM FIXTURE — appears as the `game` of a CLEAN governed handler
//       invocation (pose object literal; `kind` a string literal naming a
//       solve kind; every other pose field literal-evaluable and inside the
//       kind's canonical field set; every record argument an untampered
//       discover*-derived binding of the spike itself);
//     - OTHER USE — spread-mutated gate probes, renamed/derived games,
//       judge-direct calls, tampered-record controls (all recorded, typed,
//       excluded from rows — never silently).
//   Rows are the deduplicated clean invocations in frozen first-occurrence
//   order. A family with NO mechanical mapping stays typed incomplete naming
//   exactly what is missing (§11.4). Fabricated/copied counters cannot occur:
//   counters exist only as deltas of a per-arm sink around real invocations.
//
// FOREIGN ROW SEMANTICS (Codex re-audit F2, 2026-07-12 — Option A, declared
// mechanically in FOREIGN_ROW_SEMANTICS and stamped on every adapter): these
// seven families have NO candidate-installation interface — the adapters
// accept the candidate parameter ONLY to satisfy the FamilyAdapter contract,
// and nothing candidate-derived reaches an engine (poses come from frozen
// fixture payloads, records from the arm's own setup chain). Their paired
// equality is therefore a DOMAIN-ISOLATION / NO-REGRESSION observation under
// Option-B domain isolation — it enforces §1.4's "no regression >5% on the
// rest" clause and is NOT evidence that the candidate was installed into a
// foreign library. Positive §1.4 reductions can come only from the
// candidate-installable families (math-poc, eqlevel-ladder). The run log plus
// the candidate-independence control (two different candidates → identical
// counters and outcome snapshots) prove the isolation boundary itself.

import { AccumulatingCostSink, CostCounterSink } from '../core/audit/costCounterSink';
import { withCostSink, withCostSinkAsync } from '../core/audit/ambientCostSink';
import * as tsAst from 'typescript';
import { evalLiteral, canonicalizeEvaluated, canonicalizeRuntime, parseFrozenBlob, snapshotString } from './goldHuntFrozenBlobAst';
import { FrozenFamilyBlob, extractClassicalProblems, extractGameFixtures, resolveFrozenFamilyBlob } from './goldHuntForeignFamilyFixtures';
import { DedupedCandidate } from './goldHuntCandidateAuthority';
import { discoverDominancePattern, handleG1Pose } from '../domains/gametheory/g1DominanceDiscovery';
import { discoverBestResponsePattern, handleG2Pose } from '../domains/gametheory/g2BestResponseDiscovery';
import { discoverChainPolicy, handleG3APose } from '../domains/gametheory/g3aIesds';
import { discoverProfileClassifier, handleG3BPose } from '../domains/gametheory/g3bPureProfiles';
import { discoverParetoRule, discoverTensionRule, handleG3CPose } from '../domains/gametheory/g3cParetoTension';
import { discoverNoPureWallClassifier, handleG4Pose } from '../domains/gametheory/g4NoPureWall';
import * as g0Poses from '../domains/gametheory/g0Poses';
import { DiscoveryLoop } from '../core/discoveryLoop';

// ── local structural types (kept import-cycle-free; the commissioning module
//    imports THIS module, never the reverse) ──────────────────────────────────

/** The mechanically explicit F2 interpretation (Option A), stamped on every
 *  foreign adapter as `rowSemantics` and quoted by the report. */
export const FOREIGN_ROW_SEMANTICS: string =
  'no-regression-only: this family has no candidate-installation interface; the candidate never enters its engines; '
  + 'paired row equality is a domain-isolation/no-regression observation under Option-B domain isolation '
  + "(it enforces §1.4's 'no regression >5% on the rest' clause) and is NOT candidate-installation evidence; "
  + 'positive §1.4 reductions can come only from candidate-installable families (math-poc, eqlevel-ladder)';

export type ForeignCostCounters = { enumerationSteps: number; z3Checks: number } | { missing: string };

export interface ForeignRunLogRow {
  candidate: string;
  problemId: string;
  seed: number;
  withCandidate: boolean;
  armInstanceId: number;
  invocationOrdinal: number;
}

export interface ForeignFamilyAdapter {
  familyId: string;
  /** Always FOREIGN_ROW_SEMANTICS — the declared F2 Option-A interpretation. */
  rowSemantics: string;
  /** The TYPED evaluator role (Codex final-pass F2): every foreign family is
   *  NO_REGRESSION_ONLY — the evaluator counts no positive reduction from its
   *  rows and types any paired counter difference COST-ISOLATION-MISMATCH. */
  comparisonRole: 'NO_REGRESSION_ONLY';
  problems: ReadonlyArray<{ problemId: string; seed: number }>;
  runProblem: ((request: {
    problemId: string;
    seed: number;
    candidate: DedupedCandidate;
    withCandidate: boolean;
  }) => Promise<ForeignCostCounters>) | null;
  missing?: string;
}

export interface ForeignFamilyHandle {
  adapter: ForeignFamilyAdapter & {
    lastRunLog: ForeignRunLogRow[];
    lastRunMeta: ForeignArmMeta[];
    analysis: SpikeAnalysis | null;
  };
  warnings: string[];
}

/** Per-arm setup receipt: setup ran INSIDE the arm, was measured, and the
 *  counters were reset before the first problem row (§11.3). */
export interface ForeignArmMeta {
  candidate: string;
  withCandidate: boolean;
  armInstanceId: number;
  setupCounters: { enumerationSteps: number; z3Checks: number };
  countersResetAfterSetup: boolean;
  rowOutcomes: Array<{ problemId: string; status: string; outcomeSnapshotSha?: string }>;
}

// ── rung specifications (typed constants; each justified from the engine) ─────

type ExtrasSpec = ReadonlyMap<string, ReadonlySet<string>>;

interface RungSpec {
  familyId: string;
  rung: string;
  handlerName: string;
  handler: (...args: unknown[]) => unknown;
  recordArity: number;
  /** solve pose kinds → canonical extra pose-field names (beyond kind/game).
   *  A clean invocation whose extras leave this set is a GATE PROBE, not a
   *  problem (oracle-field/wall-kind controls) — typed, listed, excluded. */
  solveKinds: ExtrasSpec;
  /** statuses that carry the rung's judged verdict — anything else on an
   *  executed row is a typed row failure (fail-closed guard). */
  rowOutcomes: ReadonlySet<string>;
}

const kindMap = (entries: Array<[string, string[]]>): ExtrasSpec =>
  new Map(entries.map(([k, fields]) => [k, new Set(fields)]));

export const FOREIGN_RUNG_SPECS: ReadonlyArray<RungSpec> = [
  {
    familyId: 'gametheory-g1-set', rung: 'G1', handlerName: 'handleG1Pose',
    handler: handleG1Pose as (...args: unknown[]) => unknown, recordArity: 1,
    solveKinds: kindMap([['find-dominance', []], ['find-dominance-reduced', []]]),
    rowOutcomes: new Set(['SOLVED-valid-dominated-action', 'SOLVED-valid-dominance-set', 'SOLVED-valid-no-dominance', 'SOLVED-valid-reduced-game-candidate']),
  },
  {
    familyId: 'gametheory-g2-set', rung: 'G2', handlerName: 'handleG2Pose',
    handler: handleG2Pose as (...args: unknown[]) => unknown, recordArity: 1,
    solveKinds: kindMap([
      ['find-best-response', ['player', 'opponentAction']],
      ['find-best-response-mapping', ['player']],
      ['verify-best-response', ['player', 'opponentAction', 'responses']],
    ]),
    rowOutcomes: new Set([
      'SOLVED-valid-singleton-best-response-set', 'SOLVED-valid-tied-best-response-set', 'SOLVED-valid-best-response-set',
      'REJECTED-invalid-best-response', 'REJECTED-incomplete-best-response-set',
    ]),
  },
  {
    familyId: 'gametheory-g3a-set', rung: 'G3A', handlerName: 'handleG3APose',
    handler: handleG3APose as (...args: unknown[]) => unknown, recordArity: 2,
    solveKinds: kindMap([['iterate-elimination', ['explore']]]),
    rowOutcomes: new Set([
      'SOLVED-valid-iesds-chain', 'SOLVED-valid-iesds-chain-set', 'SOLVED-valid-survivor-game',
      'SOLVED-valid-no-elimination-fixed-point', 'BLOCKED-branching-bound', 'BLOCKED-iteration-bound',
    ]),
  },
  {
    familyId: 'gametheory-g3b-set', rung: 'G3B', handlerName: 'handleG3BPose',
    handler: handleG3BPose as (...args: unknown[]) => unknown, recordArity: 2,
    solveKinds: kindMap([['find-pure-mutual-best-response-profiles', []]]),
    rowOutcomes: new Set([
      'SOLVED-valid-pure-mutual-best-response-set', 'SOLVED-valid-singleton-pure-mutual-best-response-set',
      'SOLVED-valid-multiple-pure-mutual-best-response-set', 'BLOCKED-no-pure-equilibrium-G4',
    ]),
  },
  {
    familyId: 'gametheory-g3c-set', rung: 'G3C', handlerName: 'handleG3CPose',
    handler: handleG3CPose as (...args: unknown[]) => unknown, recordArity: 4,
    solveKinds: kindMap([['find-pareto-frontier', []], ['find-pareto-stability-tension', []]]),
    rowOutcomes: new Set([
      'SOLVED-valid-pareto-frontier', 'SOLVED-valid-pareto-stability-tension', 'SOLVED-valid-no-pareto-stability-tension',
      // the G3B no-pure wall surfacing through the G3C tension kind is the
      // rung's honest judged verdict on a no-pure fixture (full record), the
      // same inclusion the G3B spec makes for its own wall outcome.
      'BLOCKED-no-pure-equilibrium-G4',
    ]),
  },
  {
    familyId: 'gametheory-g4-set', rung: 'G4', handlerName: 'handleG4Pose',
    handler: handleG4Pose as (...args: unknown[]) => unknown, recordArity: 3,
    solveKinds: kindMap([['find-no-pure-wall', []], ['find-pure-pressure-graph', []]]),
    rowOutcomes: new Set(['SOLVED-valid-no-pure-wall', 'SOLVED-valid-pure-profile-pressure-graph', 'REJECTED-false-no-pure-wall']),
  },
];

/** The live discover* registry: name → callable. Setup replays are exactly
 *  these calls with the blob's own argument shapes. */
const DISCOVER_FNS: ReadonlyMap<string, (...args: unknown[]) => unknown> = new Map<string, (...args: unknown[]) => unknown>([
  ['discoverDominancePattern', discoverDominancePattern as (...args: unknown[]) => unknown],
  ['discoverBestResponsePattern', discoverBestResponsePattern as (...args: unknown[]) => unknown],
  ['discoverChainPolicy', discoverChainPolicy as (...args: unknown[]) => unknown],
  ['discoverProfileClassifier', discoverProfileClassifier as (...args: unknown[]) => unknown],
  ['discoverParetoRule', discoverParetoRule as (...args: unknown[]) => unknown],
  ['discoverTensionRule', discoverTensionRule as (...args: unknown[]) => unknown],
  ['discoverNoPureWallClassifier', discoverNoPureWallClassifier as (...args: unknown[]) => unknown],
]);

/** Imported engine fixtures the frozen spikes reference by name. Only these
 *  module specifiers resolve; anything else is a typed blocker. */
const IMPORTED_MODULE_WHITELIST: ReadonlyMap<string, Record<string, unknown>> = new Map([
  ['../src/domains/gametheory/g0Poses', g0Poses as unknown as Record<string, unknown>],
]);

// ── the mechanical spike analysis (§11.2) ─────────────────────────────────────

export type TrainingItem =
  | { kind: 'fixture'; name: string }
  | { kind: 'inline'; value: unknown; snapshot: string }
  | { kind: 'imported'; module: string; exportName: string; path: string[]; liveSnapshot: string };

export interface SetupStep {
  bindingName: string;
  fnName: string;
  args: Array<{ kind: 'training'; items: TrainingItem[] } | { kind: 'record'; name: string }>;
}

export interface ProblemRow {
  problemId: string;
  poseKind: string;
  fixtureName: string;
  extras: Record<string, unknown>;
  recordArgs: string[];
}

export interface ExcludedInvocation { at: number; reason: string }

export interface DeclarationRole {
  name: string;
  trainingMember: boolean;
  problemFixture: boolean;
  otherUses: number;
}

export interface SpikeAnalysis {
  familyId: string;
  frozenCommit: string;
  sha256: string;
  declaredCount: number;
  setup: SetupStep[];
  rows: ProblemRow[];
  excluded: ExcludedInvocation[];
  roles: DeclarationRole[];
}

export type SpikeAnalysisOutcome = { ok: true; analysis: SpikeAnalysis } | { ok: false; missing: string };

const unwrapExpr = (e: tsAst.Expression): tsAst.Expression => {
  let cur = e;
  for (;;) {
    if (tsAst.isAsExpression(cur) || tsAst.isTypeAssertionExpression(cur)) { cur = cur.expression; continue; }
    if (tsAst.isParenthesizedExpression(cur)) { cur = cur.expression; continue; }
    if (tsAst.isNonNullExpression(cur)) { cur = cur.expression; continue; }
    return cur;
  }
};

/** Root identifier of an assignment/delete target chain (unwraps property and
 *  element accesses, parens, casts). Null when the root is not an identifier. */
const rootIdentifierOf = (e: tsAst.Expression): string | null => {
  let cur: tsAst.Expression = e;
  for (;;) {
    cur = unwrapExpr(cur);
    if (tsAst.isPropertyAccessExpression(cur) || tsAst.isElementAccessExpression(cur)) { cur = cur.expression; continue; }
    if (tsAst.isIdentifier(cur)) return cur.text;
    return null;
  }
};

const stableJson = (v: unknown): string => {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  const keys = Object.keys(v as object).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`).join(',')}}`;
};

/** Mechanically reconstruct a gametheory family's setup chain, problem rows
 *  and declaration roles from its FROZEN blob (never the working file). */
export function analyzeFrozenGametheorySpike(familyId: string, opts?: { freezePath?: string; repoRoot?: string }): SpikeAnalysisOutcome {
  const spec = FOREIGN_RUNG_SPECS.find((s) => s.familyId === familyId);
  if (!spec) return { ok: false, missing: `family '${familyId}' has no rung specification` };
  const blobRes = resolveFrozenFamilyBlob(familyId, opts);
  if (!blobRes.ok) return { ok: false, missing: blobRes.missing };
  const blob = blobRes.blob;
  const fx = extractGameFixtures(blob);
  if (!fx.ok) return { ok: false, missing: fx.missing };
  const fixtureNames = new Set(fx.fixtures.map((f) => f.name));

  let sf: tsAst.SourceFile;
  try { sf = parseFrozenBlob(blob.text, `${familyId}.ts`); } catch (e) {
    return { ok: false, missing: `frozen blob does not parse (${e instanceof Error ? e.message : String(e)})` };
  }

  // pass 1 — environment, imports, record bindings, aliases, helper wrappers,
  // tamper marks, identifier reference counts.
  const env = new Map<string, tsAst.Expression>();
  const imports = new Map<string, string>();                        // local name → module specifier
  const recordCalls = new Map<string, { fnName: string; call: tsAst.CallExpression; pos: number }>();
  const recordAliases = new Map<string, string>();                  // alias → base binding
  const helperAliases = new Map<string, { recordArgs: string[] }>();// wrapper name → captured records
  const tampered = new Set<string>();
  const refCounts = new Map<string, number>();

  const noteRef = (name: string): void => { refCounts.set(name, (refCounts.get(name) ?? 0) + 1); };

  const visit1 = (n: tsAst.Node): void => {
    if (tsAst.isImportDeclaration(n) && tsAst.isStringLiteral(n.moduleSpecifier) && n.importClause?.namedBindings && tsAst.isNamedImports(n.importClause.namedBindings)) {
      for (const el of n.importClause.namedBindings.elements) imports.set(el.name.text, n.moduleSpecifier.text);
    }
    if (tsAst.isVariableDeclaration(n) && tsAst.isIdentifier(n.name) && n.initializer !== undefined) {
      env.set(n.name.text, n.initializer);
      const init = unwrapExpr(n.initializer);
      if (tsAst.isCallExpression(init) && tsAst.isIdentifier(init.expression) && DISCOVER_FNS.has(init.expression.text)) {
        recordCalls.set(n.name.text, { fnName: init.expression.text, call: init, pos: n.getStart(sf) });
      } else if (tsAst.isIdentifier(init)) {
        recordAliases.set(n.name.text, init.text);
      } else if (tsAst.isArrowFunction(init) && init.parameters.length === 1 && tsAst.isIdentifier(init.parameters[0].name)) {
        const param = init.parameters[0].name.text;
        const body = init.body;
        const bodyExpr = tsAst.isBlock(body) ? null : unwrapExpr(body);
        if (bodyExpr !== null && tsAst.isCallExpression(bodyExpr) && tsAst.isIdentifier(bodyExpr.expression) && bodyExpr.expression.text === spec.handlerName) {
          const a0 = bodyExpr.arguments[0];
          const rest = bodyExpr.arguments.slice(1);
          if (a0 !== undefined && tsAst.isIdentifier(a0) && a0.text === param && rest.every((r) => tsAst.isIdentifier(r))) {
            helperAliases.set(n.name.text, { recordArgs: rest.map((r) => (r as tsAst.Identifier).text) });
          }
        }
      }
    }
    if (tsAst.isBinaryExpression(n) && n.operatorToken.kind === tsAst.SyntaxKind.EqualsToken) {
      const root = rootIdentifierOf(n.left);
      if (root !== null) tampered.add(root);
    }
    if (tsAst.isDeleteExpression(n)) {
      const root = rootIdentifierOf(n.expression);
      if (root !== null) tampered.add(root);
    }
    if (tsAst.isIdentifier(n)) noteRef(n.text);
    tsAst.forEachChild(n, visit1);
  };
  visit1(sf);

  const resolveRecordBase = (name: string): string | null => {
    const seen = new Set<string>();
    let cur = name;
    while (!recordCalls.has(cur)) {
      if (seen.has(cur)) return null;
      seen.add(cur);
      const next = recordAliases.get(cur);
      if (next === undefined) return null;
      cur = next;
    }
    return cur;
  };
  // tampering through an alias mutates the base object: propagate.
  for (const t of [...tampered]) {
    const base = resolveRecordBase(t);
    if (base !== null) tampered.add(base);
  }

  const fixtureValue = new Map(fx.fixtures.map((f) => [f.name, f.game]));

  const resolveTrainingItems = (arr: tsAst.ArrayLiteralExpression): TrainingItem[] | { blocker: string } => {
    const items: TrainingItem[] = [];
    for (const el of arr.elements) {
      const e = unwrapExpr(el);
      if (tsAst.isIdentifier(e)) {
        if (fixtureNames.has(e.text)) { items.push({ kind: 'fixture', name: e.text }); continue; }
        const bound = env.get(e.text);
        if (bound !== undefined) {
          const b = unwrapExpr(bound);
          if (tsAst.isPropertyAccessExpression(b)) {
            const imp = resolveImportedRef(b);
            if ('blocker' in imp) return imp;
            items.push(imp);
            continue;
          }
          const r = evalLiteral(b, env);
          if (r.ok) { items.push({ kind: 'inline', value: r.value, snapshot: snapshotString(canonicalizeEvaluated(r.value)) }); continue; }
        }
        return { blocker: `training element '${e.text}' is neither a family fixture, an imported engine fixture, nor a literal` };
      }
      if (tsAst.isPropertyAccessExpression(e)) {
        const imp = resolveImportedRef(e);
        if ('blocker' in imp) return imp;
        items.push(imp);
        continue;
      }
      const r = evalLiteral(e, env);
      if (r.ok) { items.push({ kind: 'inline', value: r.value, snapshot: snapshotString(canonicalizeEvaluated(r.value)) }); continue; }
      return { blocker: `unsupported training element (${tsAst.SyntaxKind[e.kind]}) — ${r.why}` };
    }
    return items;
  };

  function resolveImportedRef(p: tsAst.PropertyAccessExpression): TrainingItem & { kind: 'imported' } | { blocker: string } {
    const path: string[] = [];
    let cur: tsAst.Expression = p;
    while (tsAst.isPropertyAccessExpression(cur)) { path.unshift(cur.name.text); cur = unwrapExpr(cur.expression); }
    if (!tsAst.isIdentifier(cur)) return { blocker: 'imported-ref base is not an identifier' };
    const mod = imports.get(cur.text);
    if (mod === undefined) return { blocker: `'${cur.text}' is not an import — cannot resolve as an engine fixture` };
    const live = IMPORTED_MODULE_WHITELIST.get(mod);
    if (live === undefined) return { blocker: `import module '${mod}' is not in the engine-fixture whitelist` };
    let v: unknown = live[cur.text];
    for (const k of path) {
      if (v === null || typeof v !== 'object' || !(k in (v as Record<string, unknown>))) return { blocker: `imported ref ${cur.text}.${path.join('.')} does not resolve on the live module` };
      v = (v as Record<string, unknown>)[k];
    }
    return { kind: 'imported', module: mod, exportName: cur.text, path, liveSnapshot: snapshotString(canonicalizeRuntime(v)) };
  }

  /** Validate one record binding's discover call + argument plan (recursive
   *  over upstream record refs). Returns the setup steps it contributes. */
  const setupCache = new Map<string, SetupStep | { blocker: string }>();
  const buildSetupStep = (bindingName: string): SetupStep | { blocker: string } => {
    const hit = setupCache.get(bindingName);
    if (hit !== undefined) return hit;
    const rc = recordCalls.get(bindingName);
    if (rc === undefined) { const b = { blocker: `'${bindingName}' is not a discover*-derived binding` }; setupCache.set(bindingName, b); return b; }
    if (tampered.has(bindingName)) { const b = { blocker: `record binding '${bindingName}' is MUTATED after birth in the frozen spike (a control, not a canonical record)` }; setupCache.set(bindingName, b); return b; }
    const args: SetupStep['args'] = [];
    for (const raw of rc.call.arguments) {
      const a = unwrapExpr(raw);
      if (tsAst.isArrayLiteralExpression(a)) {
        const items = resolveTrainingItems(a);
        if ('blocker' in items) { setupCache.set(bindingName, items); return items; }
        args.push({ kind: 'training', items });
        continue;
      }
      if (tsAst.isIdentifier(a)) {
        // identifier: an upstream record ref, or a named training array
        const base = resolveRecordBase(a.text);
        if (base !== null) {
          if (tampered.has(base) || tampered.has(a.text)) { const b = { blocker: `upstream record '${a.text}' is tampered` }; setupCache.set(bindingName, b); return b; }
          const up = buildSetupStep(base);
          if ('blocker' in up) { setupCache.set(bindingName, up); return up; }
          args.push({ kind: 'record', name: base });
          continue;
        }
        const bound = env.get(a.text);
        if (bound !== undefined) {
          const b = unwrapExpr(bound);
          if (tsAst.isArrayLiteralExpression(b)) {
            const items = resolveTrainingItems(b);
            if ('blocker' in items) { setupCache.set(bindingName, items); return items; }
            args.push({ kind: 'training', items });
            continue;
          }
        }
        const blocker = { blocker: `discover argument '${a.text}' resolves to neither a record binding nor a training array` };
        setupCache.set(bindingName, blocker); return blocker;
      }
      const blocker = { blocker: `unsupported discover argument shape (${tsAst.SyntaxKind[a.kind]}) on '${bindingName}'` };
      setupCache.set(bindingName, blocker); return blocker;
    }
    const step: SetupStep = { bindingName, fnName: rc.fnName, args };
    setupCache.set(bindingName, step);
    return step;
  };

  // pass 2 — governed handler invocations.
  const rows: ProblemRow[] = [];
  const rowKeys = new Set<string>();
  const excluded: ExcludedInvocation[] = [];
  const neededRecords = new Set<string>();

  const classifyInvocation = (call: tsAst.CallExpression, recordArgNames: string[] | null): void => {
    const at = call.getStart(sf);
    const pose = call.arguments[0];
    if (pose === undefined || !tsAst.isObjectLiteralExpression(unwrapExpr(pose))) {
      excluded.push({ at, reason: 'pose is not an object literal' }); return;
    }
    const poseObj = unwrapExpr(pose) as tsAst.ObjectLiteralExpression;
    let kind: string | null = null;
    let fixtureName: string | null = null;
    let gameReason: string | null = null;
    const extras: Record<string, unknown> = {};
    for (const p of poseObj.properties) {
      if (!tsAst.isPropertyAssignment(p) || !(tsAst.isIdentifier(p.name) || tsAst.isStringLiteral(p.name))) {
        excluded.push({ at, reason: 'pose has a non-plain property (spread/computed/shorthand)' }); return;
      }
      const key = p.name.text;
      const init = unwrapExpr(p.initializer);
      if (key === 'kind') {
        if (tsAst.isStringLiteral(init)) kind = init.text;
        else { excluded.push({ at, reason: 'pose.kind is not a string literal' }); return; }
        continue;
      }
      if (key === 'game') {
        if (tsAst.isIdentifier(init)) {
          if (fixtureNames.has(init.text)) fixtureName = init.text;
          else gameReason = `game identifier '${init.text}' is not a counted family fixture (imported/derived fixture)`;
        } else gameReason = `game is a derived/inline expression (${tsAst.SyntaxKind[init.kind]})`;
        continue;
      }
      const r = evalLiteral(init, env);
      if (!r.ok) { excluded.push({ at, reason: `pose field '${key}' is not literal-evaluable (${r.why}) — a runtime-record probe, not a frozen problem` }); return; }
      extras[key] = r.value;
    }
    if (kind === null) { excluded.push({ at, reason: 'pose has no kind' }); return; }
    if (gameReason !== null) { excluded.push({ at, reason: gameReason }); return; }
    if (fixtureName === null) { excluded.push({ at, reason: 'pose has no game field' }); return; }
    const allowedExtras = spec.solveKinds.get(kind);
    if (allowedExtras === undefined) { excluded.push({ at, reason: `pose kind '${kind}' is not a ${spec.rung} solve kind (wall/blocked-kind probe)` }); return; }
    for (const k of Object.keys(extras)) {
      if (!allowedExtras.has(k)) { excluded.push({ at, reason: `pose field '${k}' is outside the canonical '${kind}' fields (gate probe)` }); return; }
    }
    // record arguments
    let records: string[];
    if (recordArgNames !== null) records = recordArgNames;
    else {
      const rest = call.arguments.slice(1);
      if (rest.length !== spec.recordArity) { excluded.push({ at, reason: `handler called with ${rest.length} record argument(s); the rung takes ${spec.recordArity}` }); return; }
      const names: string[] = [];
      for (const raw of rest) {
        const a = unwrapExpr(raw);
        if (!tsAst.isIdentifier(a)) { excluded.push({ at, reason: 'a record argument is not an identifier (inline/forged record control)' }); return; }
        names.push(a.text);
      }
      records = names;
    }
    const baseRecords: string[] = [];
    for (const rn of records) {
      const base = resolveRecordBase(rn);
      if (base === null) { excluded.push({ at, reason: `record argument '${rn}' is not discover*-derived (forged/cloned control)` }); return; }
      if (tampered.has(base) || tampered.has(rn)) { excluded.push({ at, reason: `record argument '${rn}' is mutated after birth (tamper control)` }); return; }
      const step = buildSetupStep(base);
      if ('blocker' in step) { excluded.push({ at, reason: `record argument '${rn}': ${step.blocker}` }); return; }
      baseRecords.push(base);
    }
    const key = stableJson({ kind, game: fixtureName, extras, records: baseRecords });
    if (rowKeys.has(key)) return;   // deduplicated re-probe of the same problem
    rowKeys.add(key);
    for (const b of baseRecords) neededRecords.add(b);
    const extrasSuffix = Object.keys(extras).length > 0 ? `:${stableJson(extras)}` : '';
    rows.push({ problemId: `${kind}@${fixtureName}${extrasSuffix}`, poseKind: kind, fixtureName, extras, recordArgs: baseRecords });
  };

  /** Same (kind, fixture, extras) probed with DIFFERENT record tuples yields
   *  distinct frozen problems that must never share a row id — a shared id
   *  would report one measured total for several rows, which the measurement
   *  rule forbids. Colliding ids get their record tuple appended. */
  const uniquifyRowIds = (): void => {
    const byId = new Map<string, number>();
    for (const r of rows) byId.set(r.problemId, (byId.get(r.problemId) ?? 0) + 1);
    for (const r of rows) {
      if ((byId.get(r.problemId) ?? 0) > 1) r.problemId = `${r.problemId}#${r.recordArgs.join('+')}`;
    }
  };

  const visit2 = (n: tsAst.Node): void => {
    if (tsAst.isCallExpression(n) && tsAst.isIdentifier(n.expression)) {
      const callee = n.expression.text;
      if (callee === spec.handlerName) classifyInvocation(n, null);
      else if (helperAliases.has(callee)) {
        const alias = helperAliases.get(callee)!;
        classifyInvocation(n, alias.recordArgs);
      }
    }
    tsAst.forEachChild(n, visit2);
  };
  visit2(sf);
  uniquifyRowIds();

  if (rows.length === 0) {
    return {
      ok: false,
      missing: `family '${familyId}': the frozen spike exposes NO mechanical declaration-to-problem mapping — zero clean governed ${spec.handlerName} invocations survive the §11.2 use-site rules (${excluded.length} invocation(s) excluded with typed reasons)`,
    };
  }

  // ordered setup plan: every record binding needed by rows (transitively),
  // in blob source order — the spike's own upstream reconstruction sequence.
  const closure = new Set<string>();
  const grow = (name: string): void => {
    if (closure.has(name)) return;
    closure.add(name);
    const step = setupCache.get(name);
    if (step !== undefined && !('blocker' in step)) for (const a of step.args) if (a.kind === 'record') grow(a.name);
  };
  for (const r of neededRecords) grow(r);
  const setup = [...closure]
    .map((name) => ({ name, pos: recordCalls.get(name)!.pos }))
    .sort((a, b) => a.pos - b.pos)
    .map(({ name }) => setupCache.get(name) as SetupStep);

  // declaration roles
  const trainingMembers = new Set<string>();
  for (const s of setup) for (const a of s.args) if (a.kind === 'training') for (const it of a.items) if (it.kind === 'fixture') trainingMembers.add(it.name);
  const problemFixtures = new Set(rows.map((r) => r.fixtureName));
  const roles: DeclarationRole[] = fx.fixtures.map((f) => ({
    name: f.name,
    trainingMember: trainingMembers.has(f.name),
    problemFixture: problemFixtures.has(f.name),
    otherUses: Math.max(0, (refCounts.get(f.name) ?? 0) - 1),   // minus the declaration itself
  }));

  return {
    ok: true,
    analysis: {
      familyId, frozenCommit: blob.frozenCommit, sha256: blob.sha256, declaredCount: blob.declaredCount ?? -1,
      setup, rows, excluded, roles,
    },
  };
}

// ── the paired gametheory arm executor ────────────────────────────────────────

const deepClone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

interface ArmRun {
  rows: Map<string, ForeignCostCounters>;
  meta: ForeignArmMeta;
}

let ARM_INSTANCE_COUNTER = 0;

/** Execute ONE ARM: identical setup (measured, then reset), then every problem
 *  row as a separately executed governed handler invocation with counters read
 *  around it. The candidate parameter is used ONLY for bookkeeping keys. */
function runGametheoryArm(spec: RungSpec, analysis: SpikeAnalysis, candidateId: string, withCandidate: boolean): ArmRun {
  const sink = new AccumulatingCostSink();
  const armInstanceId = ++ARM_INSTANCE_COUNTER;
  const rows = new Map<string, ForeignCostCounters>();
  const rowOutcomes: ForeignArmMeta['rowOutcomes'] = [];

  // fresh frozen-payload fixture instances for THIS arm (no cross-arm aliasing)
  const armBlob = (() => {
    const blobRes = resolveFrozenFamilyBlob(spec.familyId);
    if (!blobRes.ok) return null;
    const fxr = extractGameFixtures(blobRes.blob);
    return fxr.ok ? new Map(fxr.fixtures.map((f) => [f.name, f.game])) : null;
  })();
  if (armBlob === null) {
    for (const r of analysis.rows) rows.set(r.problemId, { missing: 'frozen fixture re-resolution failed at arm start' });
    return { rows, meta: { candidate: candidateId, withCandidate, armInstanceId, setupCounters: { enumerationSteps: 0, z3Checks: 0 }, countersResetAfterSetup: false, rowOutcomes } };
  }

  const records = new Map<string, unknown>();
  let setupFailure: string | null = null;

  withCostSink(sink, () => {
    for (const step of analysis.setup) {
      if (setupFailure !== null) return;
      const fn = DISCOVER_FNS.get(step.fnName);
      if (fn === undefined) { setupFailure = `live discover fn '${step.fnName}' unavailable`; return; }
      const args: unknown[] = [];
      for (const a of step.args) {
        if (a.kind === 'record') {
          const r = records.get(a.name);
          if (r === undefined) { setupFailure = `upstream record '${a.name}' missing at setup step '${step.bindingName}'`; return; }
          args.push(r);
        } else {
          const list: unknown[] = [];
          for (const it of a.items) {
            if (it.kind === 'fixture') {
              const v = armBlob.get(it.name);
              if (v === undefined) { setupFailure = `training fixture '${it.name}' missing from the frozen extraction`; return; }
              list.push(deepClone(v));
            } else if (it.kind === 'inline') {
              list.push(deepClone(it.value));
            } else {
              const mod = IMPORTED_MODULE_WHITELIST.get(it.module);
              let v: unknown = mod === undefined ? undefined : mod[it.exportName];
              for (const k of it.path) v = v === null || typeof v !== 'object' ? undefined : (v as Record<string, unknown>)[k];
              if (v === undefined) { setupFailure = `imported engine fixture ${it.exportName}.${it.path.join('.')} did not resolve live`; return; }
              list.push(v);   // the spike passed the live engine object; so do we
            }
          }
          args.push(list);
        }
      }
      const result = fn(...args);
      const status = result !== null && typeof result === 'object' ? (result as { status?: unknown }).status : undefined;
      if (typeof status !== 'string' || !status.startsWith('DISCOVERED_')) {
        setupFailure = `setup discover '${step.fnName}' → '${String(status)}' (no unique survivor) — upstream reconstruction failed`;
        return;
      }
      records.set(step.bindingName, result);
    }
  });

  const setupCounters = { enumerationSteps: sink.enumerationSteps, z3Checks: sink.judgeCalls };
  sink.reset();   // §11.3: setup is priced separately and EXCLUDED from rows

  for (const row of analysis.rows) {
    if (setupFailure !== null) { rows.set(row.problemId, { missing: `setup failed before rows: ${setupFailure}` }); continue; }
    const game = armBlob.get(row.fixtureName);
    if (game === undefined) { rows.set(row.problemId, { missing: `fixture '${row.fixtureName}' missing` }); continue; }
    const recordArgs: unknown[] = [];
    let recordFailure: string | null = null;
    for (const rn of row.recordArgs) {
      const r = records.get(rn);
      if (r === undefined) { recordFailure = `record '${rn}' was not produced by setup`; break; }
      recordArgs.push(r);
    }
    if (recordFailure !== null) { rows.set(row.problemId, { missing: recordFailure }); continue; }
    const pose = { kind: row.poseKind, game: deepClone(game), ...deepClone(row.extras) };
    const before = { e: sink.enumerationSteps, j: sink.judgeCalls };
    let outcome: unknown;
    try {
      outcome = withCostSink(sink, () => spec.handler(pose, ...recordArgs));
    } catch (e) {
      rows.set(row.problemId, { missing: `governed invocation threw (${e instanceof Error ? e.message : String(e)})` });
      continue;
    }
    const delta = { enumerationSteps: sink.enumerationSteps - before.e, z3Checks: sink.judgeCalls - before.j };
    const status = outcome !== null && typeof outcome === 'object' ? String((outcome as { status?: unknown }).status ?? '(none)') : '(non-object)';
    let snapshotSha: string | undefined;
    try { snapshotSha = snapshotString(canonicalizeRuntime(outcome)); } catch { snapshotSha = undefined; }
    rowOutcomes.push({ problemId: row.problemId, status, outcomeSnapshotSha: snapshotSha });
    if (!spec.rowOutcomes.has(status)) {
      rows.set(row.problemId, { missing: `UNEXPECTED-ROW-OUTCOME: governed invocation returned '${status}', outside the rung's judged-verdict statuses — fail closed` });
      continue;
    }
    rows.set(row.problemId, delta);
  }

  return {
    rows,
    meta: { candidate: candidateId, withCandidate, armInstanceId, setupCounters, countersResetAfterSetup: true, rowOutcomes },
  };
}

export function buildGametheoryFamilyAdapter(familyId: string, deps: { seed: number; freezePath?: string; repoRoot?: string }): ForeignFamilyHandle {
  const warnings: string[] = [];
  const lastRunLog: ForeignRunLogRow[] = [];
  const lastRunMeta: ForeignArmMeta[] = [];
  const spec = FOREIGN_RUNG_SPECS.find((s) => s.familyId === familyId);
  const analysisOut = spec !== undefined
    ? analyzeFrozenGametheorySpike(familyId, deps)
    : { ok: false as const, missing: `family '${familyId}' has no rung specification` };
  if (!analysisOut.ok || spec === undefined) {
    const missing = analysisOut.ok ? `family '${familyId}' has no rung specification` : analysisOut.missing;
    warnings.push(missing);
    const adapter = {
      familyId, rowSemantics: FOREIGN_ROW_SEMANTICS, comparisonRole: 'NO_REGRESSION_ONLY' as const, problems: [] as Array<{ problemId: string; seed: number }>, runProblem: null,
      missing: `family '${familyId}': ${missing}`,
      get lastRunLog() { return lastRunLog; },
      get lastRunMeta() { return lastRunMeta; },
      analysis: null,
    };
    return { adapter: adapter as ForeignFamilyHandle['adapter'], warnings };
  }
  const analysis = analysisOut.analysis;
  const memo = new Map<string, ArmRun>();
  let invocationOrdinal = 0;
  const armRows = (candidate: DedupedCandidate, withCandidate: boolean): ArmRun => {
    const key = `${candidate.canonicalId}::${withCandidate}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const run = runGametheoryArm(spec, analysis, candidate.canonicalId, withCandidate);
    memo.set(key, run);
    lastRunMeta.push(run.meta);
    return run;
  };
  const adapter = {
    familyId,
    rowSemantics: FOREIGN_ROW_SEMANTICS,
    comparisonRole: 'NO_REGRESSION_ONLY' as const,
    problems: analysis.rows.map((r) => ({ problemId: r.problemId, seed: deps.seed })),
    runProblem: async (request: { problemId: string; seed: number; candidate: DedupedCandidate; withCandidate: boolean }): Promise<ForeignCostCounters> => {
      if (request.seed !== deps.seed) return { missing: `SEED-MISMATCH: family '${familyId}' declared seed ${deps.seed} but the request carries ${request.seed}` };
      const run = armRows(request.candidate, request.withCandidate);
      lastRunLog.push({ candidate: request.candidate.canonicalId, problemId: request.problemId, seed: request.seed, withCandidate: request.withCandidate, armInstanceId: run.meta.armInstanceId, invocationOrdinal: ++invocationOrdinal });
      return run.rows.get(request.problemId) ?? { missing: `problem '${request.problemId}' is not in the family's reconstructed row set` };
    },
    get lastRunLog() { return lastRunLog; },
    get lastRunMeta() { return lastRunMeta; },
    analysis,
  };
  return { adapter: adapter as ForeignFamilyHandle['adapter'], warnings };
}

// ── the classical-poc paired adapter ──────────────────────────────────────────

/** Frozen-runner-equivalent configuration (the frozen poc_runner's own env-free
 *  defaults), with the lane's declared seed and the observation sink. `verbose`
 *  is false — a presentation-only deviation (console printing), recorded here. */
const CLASSICAL_FROZEN_CONFIG = {
  maxCandidatesPerGap: 5,
  generalizationTestCount: 20,
  minGeneralizationScore: 0.7,
  maxAttemptsPerProblem: 1000,
  verbose: false,
  enumOnly: false,
} as const;

export function buildClassicalFamilyAdapter(deps: { seed: number; freezePath?: string; repoRoot?: string }): ForeignFamilyHandle {
  const warnings: string[] = [];
  const lastRunLog: ForeignRunLogRow[] = [];
  const lastRunMeta: ForeignArmMeta[] = [];
  const blobRes = resolveFrozenFamilyBlob('classical-poc', deps);
  const extraction = blobRes.ok ? extractClassicalProblems(blobRes.blob) : null;
  if (!blobRes.ok || extraction === null || !extraction.ok) {
    const missing = !blobRes.ok ? blobRes.missing : extraction !== null && !extraction.ok ? extraction.missing : 'extraction unavailable';
    warnings.push(missing);
    const adapter = {
      familyId: 'classical-poc', rowSemantics: FOREIGN_ROW_SEMANTICS, comparisonRole: 'NO_REGRESSION_ONLY' as const, problems: [] as Array<{ problemId: string; seed: number }>, runProblem: null,
      missing: `family 'classical-poc': ${missing}`,
      get lastRunLog() { return lastRunLog; },
      get lastRunMeta() { return lastRunMeta; },
      analysis: null,
    };
    return { adapter: adapter as ForeignFamilyHandle['adapter'], warnings };
  }
  const problems = extraction.problems;
  const memo = new Map<string, Promise<ArmRun>>();
  let invocationOrdinal = 0;

  const runArm = async (candidateId: string, withCandidate: boolean): Promise<ArmRun> => {
    const sink = new AccumulatingCostSink();
    const armInstanceId = ++ARM_INSTANCE_COUNTER;
    const rows = new Map<string, ForeignCostCounters>();
    const rowOutcomes: ForeignArmMeta['rowOutcomes'] = [];
    // classical has NO shared pre-training: the loop starts empty and its
    // library evolves ACROSS the frozen problems — that evolution is the
    // family's own semantics, priced inside the per-problem rows it causes.
    // The sink is threaded twice, without overlap: the config option feeds the
    // loop's candidate-ENUMERATION sites; the AMBIENT binding (held for the
    // whole arm) feeds the VerificationService.verifyDerivation chokepoint —
    // every governed JUDGE invocation (Z3/truth-table) of this arm's work.
    const loop = new DiscoveryLoop('classical_logic', { ...CLASSICAL_FROZEN_CONFIG, seed: deps.seed, costCounterSink: sink });
    const setupCounters = { enumerationSteps: sink.enumerationSteps, z3Checks: sink.judgeCalls };   // 0/0 — no setup phase
    sink.reset();
    await withCostSinkAsync(sink, async () => {
      for (const p of problems) {
        const before = { e: sink.enumerationSteps, j: sink.judgeCalls };
        try {
          // per-problem queues of one, in frozen order — the same engine path as
          // a batch queue (design §4 records this protocol choice explicitly).
          const out = await loop.runQueue([{ id: p.id, premises: [...p.premises], conclusion: p.conclusion, level: p.level }]);
          const solved = out.results.length === 1 ? out.results[0].solved === true : false;
          rowOutcomes.push({ problemId: p.id, status: solved ? 'SOLVED' : 'UNSOLVED' });
          rows.set(p.id, { enumerationSteps: sink.enumerationSteps - before.e, z3Checks: sink.judgeCalls - before.j });
        } catch (e) {
          rows.set(p.id, { missing: `classical problem '${p.id}' faulted (${e instanceof Error ? e.message : String(e)})` });
        }
      }
    });
    const meta: ForeignArmMeta = { candidate: candidateId, withCandidate, armInstanceId, setupCounters, countersResetAfterSetup: true, rowOutcomes };
    lastRunMeta.push(meta);
    return { rows, meta };
  };

  const armRows = (candidate: DedupedCandidate, withCandidate: boolean): Promise<ArmRun> => {
    const key = `${candidate.canonicalId}::${withCandidate}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const run = runArm(candidate.canonicalId, withCandidate);
    memo.set(key, run);
    return run;
  };

  const adapter = {
    familyId: 'classical-poc',
    rowSemantics: FOREIGN_ROW_SEMANTICS,
    comparisonRole: 'NO_REGRESSION_ONLY' as const,
    problems: problems.map((p) => ({ problemId: p.id, seed: deps.seed })),
    runProblem: async (request: { problemId: string; seed: number; candidate: DedupedCandidate; withCandidate: boolean }): Promise<ForeignCostCounters> => {
      if (request.seed !== deps.seed) return { missing: `SEED-MISMATCH: family 'classical-poc' declared seed ${deps.seed} but the request carries ${request.seed}` };
      const run = await armRows(request.candidate, request.withCandidate);
      lastRunLog.push({ candidate: request.candidate.canonicalId, problemId: request.problemId, seed: request.seed, withCandidate: request.withCandidate, armInstanceId: run.meta.armInstanceId, invocationOrdinal: ++invocationOrdinal });
      return run.rows.get(request.problemId) ?? { missing: `problem '${request.problemId}' is not in the frozen classical list` };
    },
    get lastRunLog() { return lastRunLog; },
    get lastRunMeta() { return lastRunMeta; },
    analysis: null,
  };
  return { adapter: adapter as ForeignFamilyHandle['adapter'], warnings };
}
