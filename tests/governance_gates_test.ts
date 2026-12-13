/**
 * Governance Gates & Negative-Control Verification Suite (`governance`).
 *
 * Covers G01–G05 from the bounded correction brief:
 *   - G1 (Oracle-Leak Guard — integrated at engine entrypoints):
 *       Clean plain-data problems pass; top-level/nested forbidden fields (`expectedRule`,
 *       `answerKey`, `answer`, `groundTruth`, `ruleLabel`, `goldSolution`), non-enumerable
 *       properties, prototype-inherited properties, Map containers, and symbol-keyed fields
 *       are all refused at actual `UniversalECN` entrypoints. Exported key list is frozen.
 *   - G2 (Scorer Token — groundwork helper):
 *       Forged/cloned tokens rejected; invalid numeric/string fields rejected without partial
 *       mutation; `__proto__` and `constructor` arm names do not pollute `Object.prototype`;
 *       recursive learner-boundary audit scans `src/core/**` with explicit trusted-module
 *       allowlist AND includes a discriminating negative control injecting a nested learner
 *       importing scoring authority.
 *   - G3 (CostLedger — groundwork helper):
 *       Validates phase/label/integer/finite inputs (rejects NaN, Infinity, negative, fractional
 *       without partial mutation); detached frozen snapshots block `getEntries()[0].verifierCalls = 0`
 *       and `toJSON().entries[0].verifierCalls = 0`.
 *   - G4 (PromotionGate — groundwork helper):
 *       Detached frozen views on EVERY branch (mutating rejected view cannot bypass rejection);
 *       deep-cloned owned candidate prevents post-staging brick mutation (`P ⊢ P` → `P ⊢ Q`)
 *       from promoting an unverified rule; validates policy & `currentActiveMacros` inputs;
 *       enforces simple active-macro count cap.
 *   - G5 (Domain-isolation invariant):
 *       Zero imports of `src/domains/` anywhere under `src/core/**`.
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { App, V } from '../src/core/term';
import { UniversalECN, DomainProblem, AdmissionPolicyError } from '../src/core/universalEngine';
import { AtomicBrick } from '../src/core/atomicBrickDiscovery';
import {
  getForbiddenOracleKeys,
  OracleLeakError,
  assertNoOracleLeak,
  ScorerToken,
  ScorerTokenError,
  issueScorerToken,
  isValidScorerToken,
  recordHeldOutResult,
  sealHeldOutRun,
  getHeldOutSummary,
  CostLedger,
  CostLedgerError,
  PromotionGate,
  PromotionGateError,
  auditProblemOverlap,
} from '../src/core/governance';
import { ClassicalLogicPack } from '../src/domains/classicalPack';
import { Math0Z3Pack, DEFAULT_Z3_TIMEOUT_MS, resolveZ3TimeoutMs } from '../src/domains/math0Pack';
import { BudgetedDomainPack, BudgetStop, DomainPack } from '../src/core/domainPack';
import { writeExclusiveBenchmarkJson } from './benchmarkOutput';

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed++;
    console.error(`  [FAIL] ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkTsFiles(full));
    else if (ent.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

const SCORER_AUTHORITY_PATTERNS = [
  /\bissueScorerToken\b/,
  /\brecordHeldOutResult\b/,
  /\bsealHeldOutRun\b/,
  /['"]\.\/scorerToken['"]/,
  /['"]\.\.\/governance\/scorerToken['"]/,
  /['"]\.\/governance\/scorerToken['"]/,
];

/**
 * Recursively scan `rootDir` for any `.ts` file referencing held-out scorer
 * authority outside the explicit `trustedRelPaths` allowlist.
 */
function auditScorerBoundary(rootDir: string, trustedRelPaths: ReadonlySet<string>): string[] {
  const violations: string[] = [];
  for (const file of walkTsFiles(rootDir)) {
    const rel = path.relative(rootDir, file).split(path.sep).join('/');
    if (trustedRelPaths.has(rel)) continue;
    const src = fs.readFileSync(file, 'utf8');
    if (SCORER_AUTHORITY_PATTERNS.some((rx) => rx.test(src))) {
      violations.push(rel);
    }
  }
  return violations;
}

async function run(): Promise<void> {
  console.log('=== ECN UNIVERSAL CORE — GOVERNANCE GATES & NEGATIVE CONTROLS ===');

  const pack = ClassicalLogicPack;
  const engine = new UniversalECN(pack, { maxVerifierCalls: 500 });

  // ── G1: Oracle-Leak Guard (integrated at UniversalECN entrypoints) ─────────
  console.log('\n[G1] Bounded plain-data oracle-leak guard (integrated at engine entrypoints)');
  const cleanProb: DomainProblem = {
    name: 'clean_mp',
    premises: [pack.parse('P'), pack.parse('P -> Q')],
    goal: pack.parse('Q'),
  };

  let cleanOk = true;
  try {
    assertNoOracleLeak(cleanProb, 'direct-clean');
    await engine.solveCold(cleanProb);
  } catch {
    cleanOk = false;
  }
  check('G1a Clean plain-data DomainProblem passes assertNoOracleLeak & solveCold', cleanOk);

  const expectOracleBlock = async (fn: () => Promise<unknown>): Promise<boolean> => {
    try {
      await fn();
      return false;
    } catch (e) {
      return e instanceof OracleLeakError;
    }
  };

  check(
    'G1b solveCold blocks expectedRule, answer, and groundTruth fields',
    (await expectOracleBlock(() => engine.solveCold({ ...cleanProb, expectedRule: 'MP' } as unknown as DomainProblem))) &&
      (await expectOracleBlock(() => engine.solveCold({ ...cleanProb, answer: 'Q' } as unknown as DomainProblem))) &&
      (await expectOracleBlock(() => engine.solveCold({ ...cleanProb, groundTruth: 'Q' } as unknown as DomainProblem))),
  );

  check(
    'G1c solveWithLearning blocks nested answerKey; trainFoundation & trainStructuralRule block ruleLabel/goldSolution',
    (await expectOracleBlock(() =>
      engine.solveWithLearning({ ...cleanProb, meta: { nested: { answerKey: 'Q' } } } as unknown as DomainProblem),
    )) &&
      (await expectOracleBlock(() =>
        engine.trainFoundation([{ ...cleanProb, ruleLabel: 'MP' } as unknown as DomainProblem]),
      )) &&
      (await expectOracleBlock(() =>
        engine.trainStructuralRule({ ...cleanProb, goldSolution: ['step1'] } as unknown as DomainProblem),
      )),
  );

  // Negative controls for hidden properties: non-enumerable, prototype, Map, symbol
  const nonEnumProb = { ...cleanProb } as unknown as Record<string, unknown>;
  Object.defineProperty(nonEnumProb, 'answerKey', { value: 'Q', enumerable: false });

  const protoCarrier = Object.assign(Object.create({ answerKey: 'Q' }), cleanProb);

  const mapCarrier = { ...cleanProb, extra: new Map([['answerKey', 'Q']]) } as unknown as DomainProblem;

  const symCarrier = { ...cleanProb } as unknown as Record<PropertyKey, unknown>;
  symCarrier[Symbol('hidden')] = 'Q';

  check(
    'G1d Engine refuses non-enumerable, prototype-inherited, Map, and symbol-keyed hidden metadata',
    (await expectOracleBlock(() => engine.solveCold(nonEnumProb as unknown as DomainProblem))) &&
      (await expectOracleBlock(() => engine.solveCold(protoCarrier as unknown as DomainProblem))) &&
      (await expectOracleBlock(() => engine.solveCold(mapCarrier))) &&
      (await expectOracleBlock(() => engine.solveCold(symCarrier as unknown as DomainProblem))),
  );

  const exportedKeys = getForbiddenOracleKeys();
  let keyListImmutable = Object.isFrozen(exportedKeys);
  try {
    (exportedKeys as string[]).push('fake');
    keyListImmutable = false;
  } catch {
    // expected TypeError on frozen array
  }
  check('G1e Exported forbidden-key list is runtime-immutable (cannot weaken enforcement)', keyListImmutable);

  // ── G2: OI-116 Unforgeable Scorer Token + Recursive Boundary Audit ─────────
  console.log('\n[G2] OI-116 unforgeable WeakMap scorer token & recursive learner-boundary audit');
  const forged = { __brand: 'ECN_HELD_OUT_SCORER_TOKEN', runId: 'run-1' } as ScorerToken;
  check('G2a Plain forged token is rejected by isValidScorerToken', !isValidScorerToken(forged));

  let forgedWriteBlocked = false;
  try {
    recordHeldOutResult(forged, { problemName: 'p1', arm: 'base', solved: true, verifierCalls: 1 });
  } catch (e) {
    forgedWriteBlocked = e instanceof ScorerTokenError;
  }
  check('G2b Forged token cannot call recordHeldOutResult', forgedWriteBlocked);

  const realToken = issueScorerToken('heldout-example');
  const cloned = { ...realToken } as ScorerToken;
  check('G2c Issued token validates; shallow clone is rejected', isValidScorerToken(realToken) && !isValidScorerToken(cloned));

  // Negative control: invalid numeric inputs must be refused without partial state mutation
  const badScoreCalls = [
    () => recordHeldOutResult(realToken, { problemName: 'bad1', arm: 'a', solved: true, verifierCalls: -1 }),
    () => recordHeldOutResult(realToken, { problemName: 'bad2', arm: 'a', solved: true, verifierCalls: 1, nodesExpanded: Number.NaN }),
    () => recordHeldOutResult(realToken, { problemName: 'bad3', arm: 'a', solved: true, verifierCalls: Number.POSITIVE_INFINITY }),
    () => recordHeldOutResult(realToken, { problemName: 'bad4', arm: 'a', solved: true, verifierCalls: 1.5 }),
    () => recordHeldOutResult(realToken, { problemName: 'bad5', arm: 'a', solved: true, verifierCalls: 1, wallMs: -0.1 }),
  ];
  const allBadScoresRefused = badScoreCalls.every((fn) => {
    try {
      fn();
      return false;
    } catch (e) {
      return e instanceof ScorerTokenError;
    }
  });
  check(
    'G2d Invalid numeric score inputs (negative/NaN/Infinity/fractional) refused with zero state change',
    allBadScoresRefused && getHeldOutSummary(realToken).total === 0,
  );

  // Negative control: `__proto__` and `constructor` arm names must NOT pollute Object.prototype
  recordHeldOutResult(realToken, { problemName: 'h1', arm: '__proto__', solved: true, verifierCalls: 5, nodesExpanded: 12 });
  recordHeldOutResult(realToken, { problemName: 'h2', arm: 'constructor', solved: false, verifierCalls: 0, nodesExpanded: 40 });
  sealHeldOutRun(realToken);

  let sealedWriteBlocked = false;
  try {
    recordHeldOutResult(realToken, { problemName: 'h3', arm: 'bricks', solved: true, verifierCalls: 1 });
  } catch (e) {
    sealedWriteBlocked = e instanceof ScorerTokenError;
  }
  const summary = getHeldOutSummary(realToken);
  const protoUntouched = !Object.prototype.hasOwnProperty.call(Object.prototype, 'total') && Object.getPrototypeOf(summary.byArm) === null;
  const ownKeys = Object.keys(summary.byArm).sort();
  check(
    'G2e Sealed run rejects writes; __proto__/constructor arms stay own keys & Object.prototype is untouched',
    sealedWriteBlocked &&
      protoUntouched &&
      summary.total === 2 &&
      summary.solved === 1 &&
      ownKeys.includes('__proto__') &&
      ownKeys.includes('constructor') &&
      summary.byArm['__proto__'].verifierCalls === 5 &&
      summary.byArm['constructor'].nodesExpanded === 40,
    `ownKeys=[${ownKeys.join(',')}]`,
  );

  // Recursive boundary audit over ALL of src/core/**
  const coreDir = path.resolve(__dirname, '../src/core');
  const trustedScorerFiles = new Set(['governance/scorerToken.ts', 'governance/index.ts']);
  const coreViolations = auditScorerBoundary(coreDir, trustedScorerFiles);
  check(
    'G2f Recursive src/core/** audit finds 0 unauthorized scorer-authority references',
    coreViolations.length === 0,
    coreViolations.length ? `violations=${coreViolations.join(',')}` : '0 violations',
  );

  // Discriminating negative control: inject a nested learner module importing scorer authority
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-scorer-neg-'));
  try {
    const nestedDir = path.join(tmpRoot, 'nested', 'learner');
    fs.mkdirSync(nestedDir, { recursive: true });
    fs.writeFileSync(
      path.join(nestedDir, 'sneakyLearner.ts'),
      `import { issueScorerToken, recordHeldOutResult } from '../../governance/scorerToken';\nexport const t = issueScorerToken('x');\n`,
      'utf8',
    );
    const negViolations = auditScorerBoundary(tmpRoot, trustedScorerFiles);
    check(
      'G2g Negative control: nested learner importing scorer authority is caught by recursive audit',
      negViolations.length === 1 && negViolations[0] === 'nested/learner/sneakyLearner.ts',
      `detected=[${negViolations.join(',')}]`,
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  // ── G3: Unified CostLedger ─────────────────────────────────────────────────
  console.log('\n[G3] Unified acquisition + evaluation CostLedger');
  const ledger = new CostLedger();
  ledger.record({ phase: 'acquisition', label: 'p1', verifierCalls: 42, nodesExpanded: 120, ruleAttempts: 600, wallMs: 85.5 });
  ledger.record({ phase: 'admission', label: 'macro1', verifierCalls: 4, nodesExpanded: 0, ruleAttempts: 0, wallMs: 5 });
  ledger.record({ phase: 'evaluation', label: 'h1', verifierCalls: 9, nodesExpanded: 35, ruleAttempts: 210, wallMs: 12 });

  const totals = ledger.summary();
  const byPhase = ledger.byPhase();
  check(
    'G3a Unified totals equal sum of acquisition + admission + evaluation',
    totals.verifierCalls === 55 &&
      totals.nodesExpanded === 155 &&
      totals.ruleAttempts === 810 &&
      totals.wallMs === 102.5 &&
      byPhase.acquisition.verifierCalls === 42 &&
      byPhase.evaluation.verifierCalls === 9,
  );

  // Negative control: mutating getEntries() or toJSON().entries cannot alter recorded totals
  let entryMutBlocked = false;
  try {
    (ledger.getEntries()[0] as { verifierCalls: number }).verifierCalls = 0;
  } catch {
    entryMutBlocked = true;
  }
  let jsonMutBlocked = false;
  try {
    (ledger.toJSON().entries[0] as { verifierCalls: number }).verifierCalls = 0;
  } catch {
    jsonMutBlocked = true;
  }
  check(
    'G3b Detached frozen snapshots prevent getEntries()/toJSON() tampering',
    entryMutBlocked && jsonMutBlocked && ledger.summary().verifierCalls === 55,
  );

  // Negative control: invalid numeric/phase/label values rejected without partial state change
  const badLedgerCalls = [
    () => ledger.record({ phase: 'acquisition', label: 'x', verifierCalls: Number.NaN, nodesExpanded: 0, ruleAttempts: 0, wallMs: 1 }),
    () => ledger.record({ phase: 'acquisition', label: 'x', verifierCalls: Number.POSITIVE_INFINITY, nodesExpanded: 0, ruleAttempts: 0, wallMs: 1 }),
    () => ledger.record({ phase: 'acquisition', label: 'x', verifierCalls: -1, nodesExpanded: 0, ruleAttempts: 0, wallMs: 1 }),
    () => ledger.record({ phase: 'acquisition', label: 'x', verifierCalls: 1.2, nodesExpanded: 0, ruleAttempts: 0, wallMs: 1 }),
    () => ledger.record({ phase: 'acquisition', label: 'x', verifierCalls: 1, nodesExpanded: 0, ruleAttempts: 0, wallMs: -1 }),
    () => ledger.record({ phase: 'bogus' as 'other', label: 'x', verifierCalls: 1, nodesExpanded: 0, ruleAttempts: 0, wallMs: 1 }),
  ];
  const allBadLedgerRefused = badLedgerCalls.every((fn) => {
    try {
      fn();
      return false;
    } catch (e) {
      return e instanceof CostLedgerError;
    }
  });
  check(
    'G3c Invalid ledger inputs (NaN/Infinity/negative/fractional/invalid phase) refused with zero state change',
    allBadLedgerRefused && ledger.summary().entries === 3 && ledger.summary().verifierCalls === 55,
  );

  // ── G4: PromotionGate (Candidate Quarantine & Immutability) ────────────────
  console.log('\n[G4] Candidate quarantine & promotion gate');
  const existingBrick: AtomicBrick = {
    id: 'B1',
    kind: 'subterm-rewrite',
    active: true,
    origin: 'atomic',
    reversible: true,
    lhs: App('add', [V('?0'), App('sub', [V('?1'), V('?2')])]),
    rhs: App('sub', [App('add', [V('?0'), V('?1')]), V('?2')]),
    birthProblem: 'p1',
  };
  const gate = new PromotionGate([existingBrick], {
    minProbationTrials: 2,
    minProbationWins: 1,
    maxActiveMacros: 1,
    maxTermSize: 7,
  });

  // Negative control 1: mutating returned rejected view CANNOT bypass rejection
  const unsoundView = gate.stageCandidate({ ...existingBrick, id: 'M_UNSOUND', origin: 'macro-compressed' }, false);
  let rejectedViewFrozen = false;
  try {
    (unsoundView as { status: string }).status = 'quarantined';
  } catch {
    rejectedViewFrozen = true;
  }
  const bypassAttempt = gate.tryPromote('M_UNSOUND', 0);
  check(
    'G4a Unverified candidate view is detached/frozen and cannot bypass rejection',
    unsoundView.status === 'rejected' && rejectedViewFrozen && !bypassAttempt.promoted && bypassAttempt.reason === 'unverified-soundness',
  );

  const dup = gate.stageCandidate({ ...existingBrick, id: 'M_DUP', origin: 'macro-compressed' }, true);
  check('G4b Duplicate signature rejected immediately', dup.status === 'rejected' && dup.reason === 'duplicate-signature');

  // Negative control 2: mutating caller's brick AFTER staging (`P ⊢ P` → `P ⊢ Q`) cannot promote unsound rule
  const mutableBrick: AtomicBrick = {
    id: 'M_IDENTITY',
    kind: 'relational-move',
    active: true,
    origin: 'macro-compressed',
    parents: ['B1', 'B2'],
    reversible: true,
    premises: [V('P')],
    conclusion: V('P'),
    birthProblem: 'p_id',
  };
  const staged = gate.stageCandidate(mutableBrick, true);
  // Attacker mutates the original brick object after staging!
  mutableBrick.conclusion = V('Q');

  const earlyPromote = gate.tryPromote('M_IDENTITY', 0);
  gate.recordProbationOutcome('M_IDENTITY', false);
  gate.recordProbationOutcome('M_IDENTITY', true);
  const promoted = gate.tryPromote('M_IDENTITY', 0);
  const promotedVerdict = promoted.brick
    ? await pack.verify(promoted.brick.premises!, promoted.brick.conclusion!)
    : { ok: false, label: 'REJECTED-invalid' as const, decider: 'truth-table' };
  check(
    'G4c Post-staging input mutation (P⊢P → P⊢Q) does not alter owned candidate; promoted brick remains sound P⊢P',
    staged.status === 'quarantined' &&
      !earlyPromote.promoted &&
      earlyPromote.reason === 'insufficient-probation-trials' &&
      promoted.promoted &&
      promotedVerdict.ok &&
      promotedVerdict.label === 'SOLVED-valid',
  );

  const crowdedMacro: AtomicBrick = {
    id: 'M_CROWD',
    kind: 'relational-move',
    active: true,
    origin: 'macro-compressed',
    parents: ['B1', 'B3'],
    reversible: true,
    premises: [App('eq', [App('sub', [V('?0'), V('?1')]), V('?2')])],
    conclusion: App('eq', [V('?0'), App('add', [V('?2'), V('?1')])]),
    birthProblem: 'p3',
  };
  gate.stageCandidate(crowdedMacro, true);
  gate.recordProbationOutcome('M_CROWD', true);
  gate.recordProbationOutcome('M_CROWD', true);
  const crowdingBlock = gate.tryPromote('M_CROWD', 1);
  const reactivatedCrowd = gate.reactivateRetained('M_CROWD', 0);
  check(
    'G4d Macro count cap retains candidate dormant (not discarded) and allows explicit reactivation',
    !crowdingBlock.promoted &&
      crowdingBlock.retainedDormant &&
      crowdingBlock.reason === 'macro-count-cap' &&
      reactivatedCrowd.promoted &&
      reactivatedCrowd.brick?.id === 'M_CROWD',
  );

  // Negative control 3: invalid policy or currentActiveMacros refused cleanly
  let invalidPolicyBlocked = false;
  try {
    new PromotionGate([], { maxActiveMacros: -1 });
  } catch (e) {
    invalidPolicyBlocked = e instanceof PromotionGateError;
  }
  let invalidCountBlocked = false;
  try {
    gate.tryPromote('M_CROWD', Number.NaN);
  } catch (e) {
    invalidCountBlocked = e instanceof PromotionGateError;
  }
  check('G4e Invalid PromotionGate policy & currentActiveMacros rejected cleanly', invalidPolicyBlocked && invalidCountBlocked);

  // Sound candidate with zero wins after probation stays retained-dormant rather than being discarded
  const zeroWinBrick: AtomicBrick = {
    id: 'M_ZERO_WIN',
    kind: 'relational-move',
    active: true,
    origin: 'macro-compressed',
    parents: ['B1', 'B4'],
    reversible: true,
    premises: [App('eq', [App('add', [V('?0'), V('?1')]), V('?2')])],
    conclusion: App('eq', [V('?0'), App('sub', [V('?2'), V('?1')])]),
    birthProblem: 'p4',
  };
  gate.stageCandidate(zeroWinBrick, true);
  gate.recordProbationOutcome('M_ZERO_WIN', false);
  gate.recordProbationOutcome('M_ZERO_WIN', false);
  const zeroWinRes = gate.tryPromote('M_ZERO_WIN', 0);
  const retainedList = gate.listByStatus('retained-dormant');
  check(
    'G4f Sound candidate with 0 probation wins is retained-dormant (never silently discarded for inactivity)',
    !zeroWinRes.promoted &&
      zeroWinRes.retainedDormant &&
      zeroWinRes.reason === 'retained-dormant-no-wins-yet' &&
      retainedList.some((c) => c.brick.id === 'M_ZERO_WIN' && c.status === 'retained-dormant'),
  );

  // ── G5: Zero domain imports inside src/core/** ─────────────────────────────
  console.log('\n[G5] Core domain-isolation invariant');
  const domainImportViolations: string[] = [];
  for (const file of walkTsFiles(coreDir)) {
    const content = fs.readFileSync(file, 'utf8');
    if (content.includes('../domains/') || content.includes('./domains/')) {
      domainImportViolations.push(path.relative(coreDir, file));
    }
  }
  check(
    'G5 Zero domain imports across all src/core/**/*.ts files',
    domainImportViolations.length === 0,
    domainImportViolations.length ? `violations=${domainImportViolations.join(',')}` : '0 violations',
  );

  // ── G6: Engine & Verifier Hardening Controls (A1, A2, A4, A6) ──────────────
  console.log('\n[G6] Engine & verifier hardening controls');
  check(
    'G6a observeContradictionFeedback & admitSchematicRule enforce assertNoOracleLeak',
    (await expectOracleBlock(() =>
      engine.observeContradictionFeedback({ ...cleanProb, answer: 'Q' } as unknown as DomainProblem),
    )) &&
      (await expectOracleBlock(() =>
        engine.admitSchematicRule(
          { premises: [V('?0')], conclusion: V('?0') },
          { ...cleanProb, groundTruth: 'Q' } as unknown as DomainProblem,
          'foundation',
          [],
        ),
      )),
  );

  const crashingPack: DomainPack = {
    ...ClassicalLogicPack,
    async verify() {
      throw new Error('simulated Z3 WASM crash');
    },
  };
  const crashBudget = new BudgetedDomainPack(crashingPack, 10);
  const crashOut = await crashBudget.verify([pack.parse('P')], pack.parse('P'), 'crash-probe');
  const crashEngine = new UniversalECN(crashingPack, { maxVerifierCalls: 10 });
  const crashSolve = await crashEngine.solveCold({ name: 'c1', premises: [pack.parse('P')], goal: pack.parse('P') });
  check(
    'G6b Verifier exception converts to UNKNOWN-verifier (never REJECTED-invalid) with exact call accounting',
    crashOut.label === 'UNKNOWN-verifier' &&
      !crashOut.ok &&
      crashBudget.calls === 1 &&
      crashBudget.unknown === 1 &&
      crashBudget.invalid === 0 &&
      crashSolve.status === 'VERIFIER-UNKNOWN',
  );

  const detEngine = new UniversalECN(pack, { maxVerifierCalls: 50 });
  await detEngine.trainFoundation([cleanProb]);
  const rulesCopy = detEngine.getActiveRules();
  rulesCopy[0].active = false;
  rulesCopy[0].conclusion = V('TAMPERED');
  const rulesAfter = detEngine.getActiveRules();
  check(
    'G6c UniversalECN getters return detached snapshots (mutating copy cannot tamper internal rules)',
    rulesAfter.length === 1 && rulesAfter[0].active && rulesAfter[0].conclusion.kind === 'var' && rulesAfter[0].conclusion.name !== 'TAMPERED',
  );

  const unaryValid = await Math0Z3Pack.verify([], Math0Z3Pack.parse('-a + a = 0'));
  const unarySub = await Math0Z3Pack.verify([Math0Z3Pack.parse('x = -3')], Math0Z3Pack.parse('x + 3 = 0'));
  const bigIntValid = await Math0Z3Pack.verify([], Math0Z3Pack.parse('9007199254740993 = 9007199254740992 + 1'));
  const bigIntInvalid = await Math0Z3Pack.verify([], Math0Z3Pack.parse('9007199254740993 = 9007199254740992'));
  check(
    'G6d Math0 parser handles unary minus & >53-bit integer precision in real Z3',
    unaryValid.ok &&
      unaryValid.label === 'SOLVED-valid' &&
      unarySub.ok &&
      unarySub.label === 'SOLVED-valid' &&
      bigIntValid.ok &&
      bigIntValid.label === 'SOLVED-valid' &&
      !bigIntInvalid.ok &&
      bigIntInvalid.label === 'REJECTED-invalid',
  );

  // ── G7: Follow-Up Hardening Controls (H1–H5) ───────────────────────────────
  console.log('\n[G7] Follow-up hardening controls (H1–H5)');

  // H1: Admission clones inputs before verification and returns detached records (new + dup + structural)
  const h1Engine = new UniversalECN(pack, { maxVerifierCalls: 100 });
  const cand = { premises: [V('?0')], conclusion: V('?0') };
  const birth: DomainProblem = { name: 'id_birth', premises: [V('P')], goal: V('P') };
  const admitted = await h1Engine.admitSchematicRule(cand, birth, 'foundation', []);
  cand.conclusion = V('?1');
  birth.premises[0] = V('Z');
  if (admitted) {
    admitted.active = false;
    admitted.conclusion = V('?2');
  }
  const dupRet = await h1Engine.admitSchematicRule(
    { premises: [V('?0')], conclusion: V('?0') },
    { name: 'id_birth_2', premises: [V('Q')], goal: V('Q') },
    'foundation',
    [],
  );
  if (dupRet) dupRet.active = false;

  const sProb: DomainProblem = { name: 'struct_mp', premises: [pack.parse('A -> B'), pack.parse('A')], goal: pack.parse('B') };
  const sRes = await h1Engine.trainStructuralRule(sProb);
  sProb.goal = pack.parse('C');
  if (sRes.rule) sRes.rule.active = false;

  const freezeH1 = h1Engine.exportFreeze();
  const storedId = freezeH1.rules[0];
  const storedStruct = freezeH1.rules[1];
  check(
    'G7a (H1) Admission clones inputs & detaches returned rules on new, duplicate, and structural paths',
    storedId.active === true &&
      storedId.conclusion.kind === 'var' &&
      storedId.conclusion.name === '?0' &&
      storedId.birthPremises[0].kind === 'var' &&
      storedId.birthPremises[0].name === 'P' &&
      storedStruct.active === true &&
      storedStruct.conclusion.kind === 'var' &&
      storedStruct.conclusion.name === 'B',
  );

  // H2: Arrays with custom prototype or indexed getter are rejected without invoking the getter
  const customArrProto = Object.create(Array.prototype);
  customArrProto.answerKey = 'Q';
  const protoPremises = Object.setPrototypeOf([pack.parse('P'), pack.parse('P -> Q')], customArrProto);
  const protoArrBlocked = await expectOracleBlock(() =>
    engine.solveCold({ name: 'arr_proto', premises: protoPremises, goal: pack.parse('Q') }),
  );

  let getterInvocations = 0;
  const getterPremises: ReturnType<typeof pack.parse>[] = new Array(2);
  Object.defineProperty(getterPremises, '0', {
    enumerable: true,
    configurable: true,
    get() {
      getterInvocations++;
      return pack.parse('P');
    },
  });
  getterPremises[1] = pack.parse('P -> Q');
  const getterArrBlocked = await expectOracleBlock(() =>
    engine.solveCold({ name: 'arr_getter', premises: getterPremises, goal: pack.parse('Q') }),
  );
  check(
    'G7b (H2) Array with custom prototype or indexed getter is refused with 0 getter invocations',
    protoArrBlocked && getterArrBlocked && getterInvocations === 0,
    `getterHits=${getterInvocations}`,
  );

  // H3: Adapter-origin BudgetStop is preserved as BUDGET-BLOCKED (not swallowed into VERIFIER-UNKNOWN)
  const budgetThrowingPack: DomainPack = {
    ...ClassicalLogicPack,
    async verify() {
      throw new BudgetStop(5, 5, 'inner-adapter');
    },
  };
  const innerBudgetEngine = new UniversalECN(budgetThrowingPack, { maxVerifierCalls: 50 });
  const innerBudgetRes = await innerBudgetEngine.solveCold({ name: 'b_in', premises: [pack.parse('P')], goal: pack.parse('P') });
  const outerBudgetEngine = new UniversalECN(pack, { maxVerifierCalls: 0 });
  const outerBudgetRes = await outerBudgetEngine.solveCold({ name: 'b_out', premises: [pack.parse('P')], goal: pack.parse('P') });
  check(
    'G7c (H3) Adapter BudgetStop & outer limit both preserve BUDGET-BLOCKED while ordinary crashes stay UNKNOWN',
    innerBudgetRes.status === 'BUDGET-BLOCKED' &&
      innerBudgetRes.calls === 1 &&
      outerBudgetRes.status === 'BUDGET-BLOCKED' &&
      outerBudgetRes.calls === 0,
  );

  // H4: Exclusive benchmark JSON writer refuses overwriting an existing file in explicit output dir
  const tmpOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-excl-out-'));
  try {
    const sentinel = '{"sentinel":"preserve-me"}';
    const targetPath = path.join(tmpOutDir, 'INV2_BRICKS_RESULTS.json');
    fs.writeFileSync(targetPath, sentinel, 'utf8');
    let collisionRefused = false;
    try {
      writeExclusiveBenchmarkJson('bricks', 'INV2_BRICKS_RESULTS.json', { overwritten: true }, tmpOutDir);
    } catch {
      collisionRefused = true;
    }
    const preserved = fs.readFileSync(targetPath, 'utf8') === sentinel;
    const freshPath = writeExclusiveBenchmarkJson('bricks', 'FRESH.json', { ok: true }, tmpOutDir);
    check(
      'G7d (H4) Exclusive benchmark writer refuses collision and preserves existing bytes',
      collisionRefused && preserved && fs.existsSync(freshPath),
    );
  } finally {
    fs.rmSync(tmpOutDir, { recursive: true, force: true });
  }

  // H5: Timeout config validator rejects zero, negative, fractional, nonnumeric, Infinity
  const invalidTimeouts = ['0', '-1', '0.5', 'abc', 'Infinity', 'NaN', '999999999'];
  const allInvalidTimeoutsRejected = invalidTimeouts.every((raw) => {
    try {
      resolveZ3TimeoutMs(raw);
      return false;
    } catch (e) {
      return e instanceof RangeError;
    }
  });
  check(
    'G7e (H5) Z3 timeout validator defaults to 5000ms when unset, accepts positive ints, rejects invalid values',
    resolveZ3TimeoutMs(undefined) === DEFAULT_Z3_TIMEOUT_MS &&
      resolveZ3TimeoutMs('') === DEFAULT_Z3_TIMEOUT_MS &&
      resolveZ3TimeoutMs('1234') === 1234 &&
      allInvalidTimeoutsRejected,
  );

  // ── G8: Governed Admission, CostLedger & Duplicate-Audit Integration ────────
  console.log('\n[G8] Unified admission/retention, non-double-counting CostLedger, and overlap audit');

  const mathChainProb: DomainProblem = {
    name: 'm_chain_macro',
    premises: [Math0Z3Pack.parse('a - (b - c) = d')],
    goal: Math0Z3Pack.parse('a + c = d + b'),
  };
  const mathFollowProb: DomainProblem = {
    name: 'm_chain_follow',
    premises: [Math0Z3Pack.parse('u - (v - w) = t')],
    goal: Math0Z3Pack.parse('u + w = t + v'),
  };

  // G8a: Disabled-by-default parity
  const defaultEng = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 500,
    enableAtomicBricks: true,
    enableMacroCompression: true,
  });
  const explicitOffEng = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 500,
    enableAtomicBricks: true,
    enableMacroCompression: true,
    enableGovernedAdmission: false,
    enableCostLedger: false,
  });
  const rDef = await defaultEng.solveWithLearning(mathChainProb);
  const rOff = await explicitOffEng.solveWithLearning(mathChainProb);
  const fDef = defaultEng.exportFreeze();
  const fOff = explicitOffEng.exportFreeze();
  check(
    'G8a Disabled-by-default parity: identical outcomes/freezes, empty admissionLog & CostLedger',
    rDef.finalStatus === rOff.finalStatus &&
      rDef.totalCalls === rOff.totalCalls &&
      JSON.stringify(fDef) === JSON.stringify(fOff) &&
      fOff.admissionLog === undefined &&
      explicitOffEng.getAdmissionLog().length === 0 &&
      explicitOffEng.getCostLedgerSnapshot().totals.entries === 0,
    `status=${rDef.finalStatus} bricks=${fDef.bricks.length}`,
  );

  // G8b: Rule insertion sites (admitSchematicRule, trainStructuralRule, observeContradictionFeedback)
  const ruleGovEng = new UniversalECN(pack, {
    maxVerifierCalls: 500,
    enableGovernedAdmission: true,
    admissionPolicy: { maxStoredRules: 4 },
  });
  await ruleGovEng.trainFoundation([cleanProb]);
  const foundRule = ruleGovEng.getRules()[0];

  const structBirth: DomainProblem = {
    name: 'g8_struct_mp',
    premises: [pack.parse('A -> B'), pack.parse('A')],
    goal: pack.parse('B'),
  };
  const sAdmit = await ruleGovEng.trainStructuralRule(structBirth);
  // Semantic verification control: unguarded birth-checked structural rule matches syntax of `(X | Y), X` -> `Y`
  // but `solveCold` MUST still run the semantic verifier and reject the invalid goal.
  const invalidSyntaxProb: DomainProblem = {
    name: 'g8_invalid_or_proj',
    premises: [pack.parse('X | Y'), pack.parse('X')],
    goal: pack.parse('Y'),
  };
  const callsBeforeSem = ruleGovEng.verifier.calls;
  const semCheck = await ruleGovEng.solveCold(invalidSyntaxProb);
  const semVerifierRan = ruleGovEng.verifier.calls > callsBeforeSem && semCheck.status === 'UNSOLVED';

  // Trigger contradiction guard synthesis (recurrence = 2)
  await ruleGovEng.observeContradictionFeedback(invalidSyntaxProb);
  const cfReport = await ruleGovEng.observeContradictionFeedback({
    name: 'g8_invalid_or_proj_2',
    premises: [pack.parse('M | N'), pack.parse('M')],
    goal: pack.parse('N'),
  });
  const allRulesGov = ruleGovEng.getRules();
  const guardedChild = allRulesGov.find((r) => r.origin === 'contradiction-guard');
  const deactivatedParent = allRulesGov.find((r) => r.id === sAdmit.rule?.id);

  // Explicit retain-dormant & reactivate on a sound foundation rule
  const retainedOk = ruleGovEng.retainRuleDormant(foundRule.id, 'unit-hold');
  const retainedDuringHold = ruleGovEng.getRetainedRules().some((r) => r.id === foundRule.id);
  const reactivatedOk = ruleGovEng.activateRetainedRule(foundRule.id);

  // Storage cap check: fill remaining capacity, then verify excess is refused cleanly without discarding stored rules
  await ruleGovEng.admitSchematicRule(
    { premises: [V('?0')], conclusion: V('?0') },
    { name: 'g8_id_1', premises: [V('P')], goal: V('P') },
    'foundation',
    [],
  );
  await ruleGovEng.admitSchematicRule(
    { premises: [App('and', [V('?0'), V('?1')])], conclusion: V('?0') },
    { name: 'g8_and_l', premises: [pack.parse('P & Q')], goal: pack.parse('P') },
    'foundation',
    [],
  );
  const cappedRule = await ruleGovEng.admitSchematicRule(
    { premises: [App('and', [V('?0'), V('?1')])], conclusion: V('?1') },
    { name: 'g8_and_r', premises: [pack.parse('P & Q')], goal: pack.parse('Q') },
    'foundation',
    [],
  );
  const ruleLog = ruleGovEng.getAdmissionLog();
  check(
    'G8b All rule insertion sites enforce verificationScope, semantic verification, retention/reactivation & storage cap',
    foundRule.verificationScope === 'birth-plus-alpha' &&
      foundRule.lifecycleState === 'active' &&
      sAdmit.admitted &&
      sAdmit.rule?.verificationScope === 'birth-checked' &&
      semVerifierRan &&
      cfReport.guardsAdmitted.length === 1 &&
      guardedChild?.verificationScope === 'birth-checked' &&
      guardedChild?.lifecycleState === 'active' &&
      deactivatedParent?.active === false &&
      deactivatedParent?.lifecycleState === 'deactivated' &&
      retainedOk &&
      retainedDuringHold &&
      reactivatedOk &&
      cappedRule === null &&
      ruleLog.some((e) => e.lifecycleState === 'rejected' && e.reason.startsWith('storage-cap-reached:')),
    `logEntries=${ruleLog.length} activeRules=${ruleGovEng.getActiveRules().length}`,
  );

  // G8c: Brick insertion sites (atomic discovery + macro compression) with stageMacrosAsRetained + storage & macro caps
  const brickGovEng = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 600,
    enableAtomicBricks: true,
    enableMacroCompression: true,
    enableGovernedAdmission: true,
    admissionPolicy: {
      maxStoredBricks: 64,
      maxActiveMacros: 4,
      stageMacrosAsRetained: true,
    },
  });
  const bg1 = await brickGovEng.solveWithLearning(mathChainProb);
  // Also exercise cold-solve macro compression path on a second structurally identical problem
  const bg2 = await brickGovEng.solveWithLearning(mathFollowProb);
  const activeBricksGov = brickGovEng.getActiveBricks();
  const retainedBricksGov = brickGovEng.getRetainedBricks();
  const dormantMacro = retainedBricksGov.find((b) => b.origin === 'macro-compressed');
  // Verify dormant macro does NOT fire during solveCold while retained-dormant
  const coldWhileDormant = await brickGovEng.solveCold(mathFollowProb);
  const dormantDidNotFire =
    dormantMacro !== undefined && !coldWhileDormant.reusedRuleIds.includes(dormantMacro.id);

  // Verify maxActiveMacros: 0 blocks reactivation cleanly while preserving retained-dormant state
  const zeroCapFreeze = brickGovEng.exportFreeze();
  const zeroCapEng = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 200,
    enableAtomicBricks: true,
    enableGovernedAdmission: true,
    admissionPolicy: { maxActiveMacros: 0 },
  });
  zeroCapEng.importFreeze(zeroCapFreeze);
  const blockedReact = dormantMacro ? zeroCapEng.activateRetainedBrick(dormantMacro.id) : false;
  const stillDormantAfterBlock =
    dormantMacro !== undefined && zeroCapEng.getRetainedBricks().some((b) => b.id === dormantMacro.id);

  // Verify maxStoredBricks cap refuses excess bricks without discarding existing ones
  const tightBrickEng = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 400,
    enableAtomicBricks: true,
    enableGovernedAdmission: true,
    admissionPolicy: { maxStoredBricks: 2 },
  });
  await tightBrickEng.solveWithLearning(mathChainProb);
  const tightLog = tightBrickEng.getAdmissionLog();
  check(
    'G8c Brick/macro sites enforce universal scope, staged retained-dormant macros, non-firing while dormant & caps',
    bg1.finalStatus === 'SOLVED-bricks' &&
      bg2.finalStatus === 'SOLVED-bricks' &&
      activeBricksGov.length > 0 &&
      activeBricksGov.every((b) => b.verificationScope === 'universal' && b.lifecycleState === 'active') &&
      dormantMacro !== undefined &&
      dormantMacro.active === false &&
      dormantMacro.verificationScope === 'universal' &&
      dormantMacro.lifecycleState === 'retained-dormant' &&
      dormantDidNotFire &&
      !blockedReact &&
      stillDormantAfterBlock &&
      tightBrickEng.getBricks().length === 2 &&
      tightLog.some((e) => e.artifactKind === 'brick' && e.lifecycleState === 'rejected' && e.reason.startsWith('storage-cap-reached:')),
    `activeBricks=${activeBricksGov.length} retainedMacros=${retainedBricksGov.length}`,
  );

  // G8d: Persistence & fresh-process restart control for retained-dormant artifact + reactivation
  const restartDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-g8-restart-'));
  let freshRestartOk = false;
  let freshRestartDetail = '';
  try {
    const freezePath = path.join(restartDir, 'governed_freeze.json');
    fs.writeFileSync(freezePath, JSON.stringify(brickGovEng.exportFreeze(), null, 2), 'utf8');
    const workerScript = path.join(restartDir, 'restart_probe.js');
    const repoRoot = path.resolve(__dirname, '..');
    const tsNodeRegister = path.join(repoRoot, 'node_modules', 'ts-node', 'register');
    const engineMod = path.join(repoRoot, 'src', 'core', 'universalEngine');
    const mathPackMod = path.join(repoRoot, 'src', 'domains', 'math0Pack');
    fs.writeFileSync(
      workerScript,
      `
      require(${JSON.stringify(tsNodeRegister)});
      const fs = require('fs');
      const { UniversalECN } = require(${JSON.stringify(engineMod)});
      const { Math0Z3Pack } = require(${JSON.stringify(mathPackMod)});
      const freeze = JSON.parse(fs.readFileSync(${JSON.stringify(freezePath)}, 'utf8'));
      const eng = new UniversalECN(Math0Z3Pack, {
        maxVerifierCalls: 200,
        enableAtomicBricks: true,
        enableGovernedAdmission: true,
        admissionPolicy: { maxActiveMacros: 4 },
      });
      eng.importFreeze(freeze);
      const beforeRetained = eng.getRetainedBricks();
      const targetId = beforeRetained[0] ? beforeRetained[0].id : null;
      const logBefore = eng.getAdmissionLog().length;
      const activated = targetId ? eng.activateRetainedBrick(targetId) : false;
      const afterActive = eng.getActiveBricks().some((b) => b.id === targetId && b.lifecycleState === 'active');
      const afterRetained = eng.getRetainedBricks().some((b) => b.id === targetId);
      const reactLog = eng.getAdmissionLog().some((e) => e.artifactId === targetId && e.reason === 'explicit-reactivation');
      console.log(JSON.stringify({ targetId, logBefore, activated, afterActive, afterRetained, reactLog }));
      `,
      'utf8',
    );
    const rawOut = execFileSync(process.execPath, [workerScript], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 30000,
    }).trim();
    const parsed = JSON.parse(rawOut.split('\n').pop()!) as {
      targetId: string | null;
      logBefore: number;
      activated: boolean;
      afterActive: boolean;
      afterRetained: boolean;
      reactLog: boolean;
    };
    freshRestartOk =
      parsed.targetId === dormantMacro?.id &&
      parsed.logBefore === brickGovEng.getAdmissionLog().length &&
      parsed.activated === true &&
      parsed.afterActive === true &&
      parsed.afterRetained === false &&
      parsed.reactLog === true;
    freshRestartDetail = `childTarget=${parsed.targetId} logBefore=${parsed.logBefore}`;
  } finally {
    fs.rmSync(restartDir, { recursive: true, force: true });
  }
  check(
    'G8d Fresh-process restart preserves retained-dormant macro & admissionLog; explicit reactivation promotes it live',
    freshRestartOk,
    freshRestartDetail,
  );

  // G8e: Non-double-counting CostLedger integration + null unknown counters
  const logicLedgerEng = new UniversalECN(pack, {
    maxVerifierCalls: 500,
    enableCostLedger: true,
    enableSchematicProposer: true,
    enableAutoContradictionGuards: true,
  });
  await logicLedgerEng.trainFoundation([cleanProb]);
  await logicLedgerEng.trainStructuralRule(structBirth);
  await logicLedgerEng.observeContradictionFeedback(invalidSyntaxProb);
  await logicLedgerEng.solveWithLearning({
    name: 'g8_chain_mp',
    premises: [pack.parse('P'), pack.parse('P -> Q'), pack.parse('Q -> R')],
    goal: pack.parse('R'),
  });
  await logicLedgerEng.solveCold(cleanProb);
  const logicSnap = logicLedgerEng.getCostLedgerSnapshot();

  const mathLedgerEng = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 600,
    enableAtomicBricks: true,
    enableMacroCompression: true,
    enableCostLedger: true,
  });
  await mathLedgerEng.solveWithLearning(mathChainProb);
  await mathLedgerEng.solveCold(mathFollowProb);
  const mathSnap = mathLedgerEng.getCostLedgerSnapshot();

  const budgetLedgerEng = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 2,
    enableAtomicBricks: true,
    enableCostLedger: true,
  });
  const budgetRes = await budgetLedgerEng.solveWithLearning(mathChainProb);
  const budgetSnap = budgetLedgerEng.getCostLedgerSnapshot();

  check(
    'G8e CostLedger has zero nested double-counting (incl. nonzero BUDGET-BLOCKED spend) and preserves null unknown counters',
    logicSnap.totals.verifierCalls === logicLedgerEng.verifier.calls &&
      logicSnap.totals.verifierCalls > 0 &&
      logicSnap.byPhase.acquisition.verifierCalls > 0 &&
      logicSnap.byPhase.evaluation.verifierCalls > 0 &&
      logicSnap.totals.missingCounts.nodesExpanded > 0 &&
      logicSnap.totals.missingCounts.ruleAttempts > 0 &&
      mathSnap.totals.verifierCalls === mathLedgerEng.verifier.calls &&
      mathSnap.totals.verifierCalls > 0 &&
      mathSnap.byPhase.acquisition.verifierCalls > 0 &&
      mathSnap.byPhase.evaluation.verifierCalls > 0 &&
      mathSnap.totals.nodesExpanded > 0 &&
      mathSnap.totals.missingCounts.nodesExpanded > 0 &&
      budgetRes.finalStatus === 'BUDGET-BLOCKED' &&
      budgetLedgerEng.verifier.calls === 2 &&
      budgetSnap.totals.verifierCalls === budgetLedgerEng.verifier.calls,
    `logic=${logicSnap.totals.verifierCalls}/${logicLedgerEng.verifier.calls} math=${mathSnap.totals.verifierCalls}/${mathLedgerEng.verifier.calls} budget=${budgetSnap.totals.verifierCalls}/${budgetLedgerEng.verifier.calls} (${budgetRes.finalStatus})`,
  );

  // G8f: Read-only duplicate overlap audit (synthetic examples including a renamed pair) & ScorerToken typed incomplete outcomes
  const synPractice: DomainProblem[] = [
    { name: 'sp_exact', premises: [Math0Z3Pack.parse('a = b')], goal: Math0Z3Pack.parse('b = a') },
    {
      name: 'sp_chain',
      premises: [Math0Z3Pack.parse('a = b'), Math0Z3Pack.parse('b = c')],
      goal: Math0Z3Pack.parse('a = c'),
    },
  ];
  const synHeldOut: DomainProblem[] = [
    { name: 'sh_exact', premises: [Math0Z3Pack.parse('a = b')], goal: Math0Z3Pack.parse('b = a') },
    {
      name: 'sh_alpha_ord',
      premises: [Math0Z3Pack.parse('x = y'), Math0Z3Pack.parse('y = z')],
      goal: Math0Z3Pack.parse('x = z'),
    },
    {
      // Premise order swapped AND variable letters reversed (z, y, x)
      name: 'sh_alpha_unord',
      premises: [Math0Z3Pack.parse('y = x'), Math0Z3Pack.parse('z = y')],
      goal: Math0Z3Pack.parse('z = x'),
    },
    { name: 'sh_distinct', premises: [Math0Z3Pack.parse('a + b = c')], goal: Math0Z3Pack.parse('a = c - b') },
  ];
  const synAudit = auditProblemOverlap(synPractice, synHeldOut);
  const synKinds = new Map(synAudit.findings.map((f) => [f.heldOutName, f.matchKind]));

  // Two synthetic rows model the renamed overlap. The original pool is not required.
  const blindPoolPath = path.resolve(
    __dirname,
    '../data/overlap-example.json',
  );
  let blindAuditOk = false;
  let blindAuditDetail = 'synthetic overlap fixture missing';
  if (fs.existsSync(blindPoolPath)) {
    const rawBefore = fs.readFileSync(blindPoolPath);
    const shaBefore = crypto.createHash('sha256').update(rawBefore).digest('hex');
    const pool = JSON.parse(rawBefore.toString('utf8')) as {
      practice: Array<{ name: string; premises: string[]; goal: string }>;
      heldOut: Array<{ name: string; premises: string[]; goal: string }>;
    };
    const toProblems = (rows: Array<{ name: string; premises: string[]; goal: string }>): DomainProblem[] =>
      rows.map((r) => ({
        name: r.name,
        premises: r.premises.map((p) => Math0Z3Pack.parse(p)),
        goal: Math0Z3Pack.parse(r.goal),
      }));
    const blindReport = auditProblemOverlap(
      toProblems(pool.practice),
      toProblems(pool.heldOut),
      new Set(Math0Z3Pack.symmetricOps ?? []),
    );
    const rawAfter = fs.readFileSync(blindPoolPath);
    const shaAfter = crypto.createHash('sha256').update(rawAfter).digest('hex');
    const caughtP07H11 = blindReport.findings.some((f) => f.practiceName === 'p07' && f.heldOutName === 'h11');
    blindAuditOk =
      shaBefore === shaAfter && caughtP07H11 && blindReport.overlapCount >= 1 && blindReport.complete === true;
    blindAuditDetail = `fixtureOverlaps=${blindReport.overlapCount} p07->h11=${caughtP07H11} complete=${blindReport.complete} shaUnchanged=${shaBefore === shaAfter}`;
  }

  // ScorerToken typed incomplete outcomes + nullable counters (never coerced to 0)
  const incToken = issueScorerToken('g8-incomplete-check');
  recordHeldOutResult(incToken, {
    problemName: 'k1',
    arm: 'a',
    solved: true,
    outcome: 'SOLVED',
    verifierCalls: 3,
    nodesExpanded: 10,
    ruleAttempts: 25,
    wallMs: 5,
  });
  recordHeldOutResult(incToken, {
    problemName: 'k2',
    arm: 'a',
    solved: false,
    outcome: 'UNSOLVED',
    verifierCalls: 2,
    nodesExpanded: 20,
    ruleAttempts: 40,
    wallMs: 8,
  });
  recordHeldOutResult(incToken, { problemName: 'k3', arm: 'a', solved: false, outcome: 'VERIFIER-UNKNOWN', verifierCalls: 4, nodesExpanded: null });
  recordHeldOutResult(incToken, { problemName: 'k4', arm: 'a', solved: false, outcome: 'BUDGET-BLOCKED', verifierCalls: 5, nodesExpanded: null });
  recordHeldOutResult(incToken, { problemName: 'k5', arm: 'a', solved: false, outcome: 'TIMEOUT', verifierCalls: null, nodesExpanded: null });
  recordHeldOutResult(incToken, { problemName: 'k6', arm: 'a', solved: false, outcome: 'RUNTIME-ERROR', verifierCalls: null, nodesExpanded: null });
  sealHeldOutRun(incToken);
  const incSummary = getHeldOutSummary(incToken);
  const armA = incSummary.byArm['a'];

  check(
    'G8f Duplicate audit detects exact/ordered/unordered overlaps (+ synthetic p07≈h11 read-only) & ScorerToken preserves incomplete/null states',
    synAudit.overlapCount === 3 &&
      synAudit.complete === true &&
      synKinds.get('sh_exact') === 'exact' &&
      synKinds.get('sh_alpha_ord') === 'alpha-renamed-ordered' &&
      synKinds.get('sh_alpha_unord') === 'alpha-renamed-unordered' &&
      !synKinds.has('sh_distinct') &&
      blindAuditOk &&
      incSummary.total === 6 &&
      incSummary.solved === 1 &&
      incSummary.incomplete === 3 &&
      incSummary.partialTotals === true &&
      armA.unsolved === 1 &&
      armA.budgetBlocked === 1 &&
      armA.incomplete === 3 &&
      armA.verifierCalls === 14 &&
      armA.nodesExpanded === 30 &&
      armA.ruleAttempts === 65 &&
      armA.wallMs === 13 &&
      armA.missingCounterRows === 4 &&
      armA.partialTotals === true,
    blindAuditDetail,
  );

  // G8g: Policy bypass closure — legacy activateBrick/activateRule, deactivate→admit→reactivate, transactional importFreeze
  const zeroMacroLive = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 600,
    enableAtomicBricks: true,
    enableMacroCompression: true,
    enableGovernedAdmission: true,
    admissionPolicy: { maxActiveMacros: 0 },
  });
  await zeroMacroLive.solveWithLearning(mathChainProb);
  const stagedMacro = zeroMacroLive.getRetainedBricks().find((b) => b.origin === 'macro-compressed');
  const retainedActRefused = stagedMacro ? zeroMacroLive.activateRetainedBrick(stagedMacro.id) : true;
  const logBeforeLegacyBrick = zeroMacroLive.getAdmissionLog().length;
  const legacyActRefused = stagedMacro ? zeroMacroLive.activateBrick(stagedMacro.id) : true;
  const activeMacroCountZero = zeroMacroLive.getActiveBricks().filter((b) => b.origin === 'macro-compressed').length;
  const legacyBrickLogged = zeroMacroLive.getAdmissionLog().length > logBeforeLegacyBrick;

  // Deactivate -> admit -> reactivate under maxStoredRules: 1 (deactivated rules still count toward total stored cap)
  const cap1RuleEng = new UniversalECN(pack, {
    maxVerifierCalls: 200,
    enableGovernedAdmission: true,
    admissionPolicy: { maxStoredRules: 1 },
  });
  await cap1RuleEng.trainFoundation([{ name: 'c1_id', premises: [V('P')], goal: V('P') }]);
  const firstRuleId = cap1RuleEng.getRules()[0].id;
  cap1RuleEng.deactivateRule(firstRuleId);
  const secondAdmit = await cap1RuleEng.trainFoundation([
    { name: 'c1_and_l', premises: [pack.parse('P & Q')], goal: pack.parse('P') },
  ]);
  const storedAfterCapRefusal = cap1RuleEng.getRules().length;
  const reactivatedFirst = cap1RuleEng.activateRule(firstRuleId);

  // Transactional governed importFreeze: over-cap brick/macro/rule freezes refused cleanly without mutating existing state
  const overCapReload = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 200,
    enableGovernedAdmission: true,
    admissionPolicy: { maxStoredBricks: 1, maxActiveMacros: 0 },
  });
  const preImportFreeze = JSON.stringify(overCapReload.exportFreeze());
  let overCapBrickThrown = false;
  try {
    overCapReload.importFreeze(zeroMacroLive.exportFreeze());
  } catch (e) {
    overCapBrickThrown = e instanceof AdmissionPolicyError;
  }
  const stateUntouchedAfterRefusal = JSON.stringify(overCapReload.exportFreeze()) === preImportFreeze;

  const overCapMacroReload = new UniversalECN(Math0Z3Pack, {
    maxVerifierCalls: 200,
    enableGovernedAdmission: true,
    admissionPolicy: { maxStoredBricks: 64, maxActiveMacros: 0 },
  });
  let overCapMacroThrown = false;
  try {
    // defaultEng has an active compressed macro
    overCapMacroReload.importFreeze(defaultEng.exportFreeze());
  } catch (e) {
    overCapMacroThrown = e instanceof AdmissionPolicyError;
  }

  check(
    'G8g Policy bypass closure: legacy activateBrick/activateRule, deactivate→admit→reactivate & transactional importFreeze',
    stagedMacro !== undefined &&
      !retainedActRefused &&
      !legacyActRefused &&
      activeMacroCountZero === 0 &&
      legacyBrickLogged &&
      secondAdmit.admitted === 0 &&
      storedAfterCapRefusal === 1 &&
      reactivatedFirst === true &&
      cap1RuleEng.getRules().length === 1 &&
      cap1RuleEng.getActiveRules().length === 1 &&
      overCapBrickThrown &&
      stateUntouchedAfterRefusal &&
      overCapMacroThrown &&
      overCapMacroReload.getBricks().length === 0,
    `activeMacros=${activeMacroCountZero} storedRules=${cap1RuleEng.getRules().length} importRefused=${overCapBrickThrown && overCapMacroThrown}`,
  );

  // G8h: ScorerToken omitted vs explicit-null vs measured-zero vs mixed counter accounting
  const omToken = issueScorerToken('g8-omitted-vs-zero');
  recordHeldOutResult(omToken, {
    problemName: 'mz1',
    arm: 'measured_zero',
    solved: false,
    outcome: 'UNSOLVED',
    verifierCalls: 0,
    nodesExpanded: 0,
    ruleAttempts: 0,
    wallMs: 0,
  });
  recordHeldOutResult(omToken, {
    problemName: 'om1',
    arm: 'omitted',
    solved: false,
    outcome: 'UNSOLVED',
    verifierCalls: 2,
  });
  recordHeldOutResult(omToken, {
    problemName: 'nl1',
    arm: 'explicit_null',
    solved: false,
    outcome: 'UNSOLVED',
    verifierCalls: 2,
    nodesExpanded: null,
    ruleAttempts: null,
    wallMs: null,
  });
  recordHeldOutResult(omToken, {
    problemName: 'mx1',
    arm: 'mixed',
    solved: true,
    outcome: 'SOLVED',
    verifierCalls: 3,
    nodesExpanded: 12,
    ruleAttempts: 30,
    wallMs: 4,
  });
  recordHeldOutResult(omToken, {
    problemName: 'mx2',
    arm: 'mixed',
    solved: false,
    outcome: 'UNSOLVED',
    verifierCalls: 1,
  });
  sealHeldOutRun(omToken);
  const omSummary = getHeldOutSummary(omToken);
  const mz = omSummary.byArm['measured_zero'];
  const om = omSummary.byArm['omitted'];
  const nl = omSummary.byArm['explicit_null'];
  const mx = omSummary.byArm['mixed'];
  check(
    'G8h ScorerToken distinguishes measured-zero from omitted/explicit-null counters and marks partialTotals',
    !mz.partialTotals &&
      mz.missingCounterRows === 0 &&
      mz.nodesExpanded === 0 &&
      mz.missingCounts.nodesExpanded === 0 &&
      om.partialTotals === true &&
      om.missingCounterRows === 1 &&
      om.verifierCalls === 2 &&
      om.missingCounts.verifierCalls === 0 &&
      om.missingCounts.nodesExpanded === 1 &&
      om.missingCounts.ruleAttempts === 1 &&
      om.missingCounts.wallMs === 1 &&
      JSON.stringify(om) === JSON.stringify(nl) &&
      mx.partialTotals === true &&
      mx.missingCounterRows === 1 &&
      mx.verifierCalls === 4 &&
      mx.nodesExpanded === 12,
  );

  // G8i: Overlap audit handles 7-premise chain, equal-shape symmetric flip, and discloses incomplete work bounds
  const chain7P: DomainProblem = {
    name: 'chain7_p',
    premises: ['a=b', 'b=c', 'c=d', 'd=e', 'e=f', 'f=g', 'g=h'].map((s) => Math0Z3Pack.parse(s)),
    goal: Math0Z3Pack.parse('a=h'),
  };
  const chain7H: DomainProblem = {
    name: 'chain7_h',
    premises: ['b=a', 'c=b', 'd=c', 'e=d', 'f=e', 'g=f', 'h=g'].map((s) => Math0Z3Pack.parse(s)),
    goal: Math0Z3Pack.parse('h=a'),
  };
  const chain7Audit = auditProblemOverlap([chain7P], [chain7H]);

  const symP: DomainProblem = {
    name: 'sym_p',
    premises: ['a=b', 'b=c'].map((s) => Math0Z3Pack.parse(s)),
    goal: Math0Z3Pack.parse('a=c'),
  };
  const symH: DomainProblem = {
    name: 'sym_h',
    premises: ['y=x', 'y=z'].map((s) => Math0Z3Pack.parse(s)),
    goal: Math0Z3Pack.parse('x=z'),
  };
  const symAudit = auditProblemOverlap([symP], [symH], new Set(['eq']));

  // Deliberately tight work bound: must report complete=false & incompleteChecks (never unqualified 0)
  const boundedIncomplete = auditProblemOverlap([chain7P], [chain7H], new Set(), { maxBacktrackSteps: 2 });
  check(
    'G8i Overlap audit detects 7-premise reversed chain, equal-shape symmetric eq swap, and discloses budget-exhausted checks',
    chain7Audit.overlapCount === 1 &&
      chain7Audit.complete === true &&
      chain7Audit.findings[0].matchKind === 'alpha-renamed-unordered' &&
      symAudit.overlapCount === 1 &&
      symAudit.complete === true &&
      symAudit.findings[0].matchKind === 'alpha-renamed-symmetric' &&
      boundedIncomplete.overlapCount === 0 &&
      boundedIncomplete.complete === false &&
      boundedIncomplete.incompleteCount === 1 &&
      boundedIncomplete.incompleteChecks[0].reason.startsWith('backtrack-budget-exceeded:'),
    `chain7=${chain7Audit.overlapCount} sym=${symAudit.overlapCount} tightComplete=${boundedIncomplete.complete}`,
  );

  // G8j: Contradiction feedback excludes non-countermodel / inconsistent-premise rejections from guard learning
  let noCmMode: 'normal' | 'no-cm' | 'inconsistent' | 'unknown' = 'normal';
  const gatedFeedbackPack: DomainPack = {
    ...ClassicalLogicPack,
    async verify(prems, conc) {
      if (noCmMode === 'no-cm') {
        return { ok: false, label: 'REJECTED-invalid', decider: 'synthetic-no-cm', detail: 'rejected-without-witness' };
      }
      if (noCmMode === 'inconsistent') {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'synthetic-inc',
          detail: 'inconsistent-premises: contradictory input',
        };
      }
      if (noCmMode === 'unknown') {
        return { ok: false, label: 'UNKNOWN-verifier', decider: 'synthetic-unk', detail: 'forced-unknown' };
      }
      return ClassicalLogicPack.verify(prems, conc);
    },
  };
  const fbEng = new UniversalECN(gatedFeedbackPack, {
    maxVerifierCalls: 100,
    contradictionRecurrence: 2,
    enableGovernedAdmission: true,
  });
  const fbBirth = await fbEng.trainStructuralRule(structBirth);
  const rulesBeforeUnusable = JSON.stringify(fbEng.getRules());

  // Two non-countermodel rejections + two inconsistent-premise rejections must NOT trigger guard or alter rule state
  noCmMode = 'no-cm';
  const fbNoCm1 = await fbEng.observeContradictionFeedback(invalidSyntaxProb);
  const fbNoCm2 = await fbEng.observeContradictionFeedback({
    name: 'g8j_nocm_2',
    premises: [pack.parse('M | N'), pack.parse('M')],
    goal: pack.parse('N'),
  });
  noCmMode = 'inconsistent';
  const fbInc1 = await fbEng.observeContradictionFeedback(invalidSyntaxProb);
  const fbInc2 = await fbEng.observeContradictionFeedback({
    name: 'g8j_inc_2',
    premises: [pack.parse('M | N'), pack.parse('M')],
    goal: pack.parse('N'),
  });
  const rulesAfterUnusable = JSON.stringify(fbEng.getRules());

  // UNKNOWN propagation still throws UndecidedVerifierError out of observeContradictionFeedback
  noCmMode = 'unknown';
  let fbUnknownThrown = false;
  try {
    await fbEng.observeContradictionFeedback(invalidSyntaxProb);
  } catch (e) {
    fbUnknownThrown = e instanceof Error && e.name === 'UndecidedVerifierError';
  }

  // Genuine countermodel-backed refutations still synthesize the ScopeGuard cleanly
  noCmMode = 'normal';
  const fbReal1 = await fbEng.observeContradictionFeedback(invalidSyntaxProb);
  const fbReal2 = await fbEng.observeContradictionFeedback({
    name: 'g8j_real_2',
    premises: [pack.parse('M | N'), pack.parse('M')],
    goal: pack.parse('N'),
  });

  // BudgetStop propagation still works in observeContradictionFeedback
  const fbBudgetEng = new UniversalECN(ClassicalLogicPack, { maxVerifierCalls: 5 });
  await fbBudgetEng.trainStructuralRule(structBirth); // uses 4 calls
  fbBudgetEng.verifier.setLimit(4); // next verify call hits BudgetStop
  let fbBudgetThrown = false;
  try {
    await fbBudgetEng.observeContradictionFeedback(invalidSyntaxProb);
  } catch (e) {
    fbBudgetThrown = e instanceof BudgetStop;
  }

  check(
    'G8j Contradiction feedback skips inconsistent-premise & countermodel-less rejections while preserving countermodel refinement, UNKNOWN & BudgetStop',
    fbBirth.admitted &&
      rulesBeforeUnusable === rulesAfterUnusable &&
      (fbNoCm1.unusableRejections ?? 0) >= 1 &&
      fbNoCm1.refuted === 0 &&
      fbNoCm2.guardsAdmitted.length === 0 &&
      (fbInc1.unusableRejections ?? 0) >= 1 &&
      fbInc1.refuted === 0 &&
      fbInc2.guardsAdmitted.length === 0 &&
      fbUnknownThrown &&
      fbReal1.refuted === 1 &&
      fbReal1.guardsAdmitted.length === 0 &&
      fbReal2.refuted === 1 &&
      fbReal2.guardsAdmitted.length === 1 &&
      fbBudgetThrown,
    `unusable=${(fbNoCm1.unusableRejections ?? 0) + (fbInc1.unusableRejections ?? 0)} guards=${fbReal2.guardsAdmitted.length}`,
  );

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
