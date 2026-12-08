/**
 * ECN Showcase Runner
 *
 * Public-facing capability tour for the current research branch. The output is
 * deliberately label-forward: non-specialists can recognize "Modus Ponens" or
 * "Peirce's Law", while the formula and status line keep the claim precise.
 *
 * For validation batteries, use the targeted npm test:* scripts. This runner is
 * a readable demo path, not a replacement for the regression suite.
 */

import { DiscoveryLoop, DiscoveryProblem, ReasoningEngine } from '../core/discoveryLoop';
import { verify } from '../core/verificationService';
import { PRIMING_RECIPES } from '../problems/phase2b';

import {
  Add,
  C,
  Eq,
  MathEquation,
  Mul,
  Pow,
  V,
  printEquation,
} from '../domains/math0/ast';
import { Math0Discovery, progEqToString } from '../domains/math0/discovery';
import { auditChapterTitleSmell } from '../domains/math0/primitives';
import { Math0Verifier } from '../domains/math0/verifier';
import {
  DefExpr,
  DefinitionSynthesizer,
  InstancePair,
  defToString,
} from '../domains/math0/definitionSynthesis';
import { EarnedVocabularyRegistry, VocabProvenance } from '../core/governance/earnedVocabulary';
import { eliminabilitySpotCheck, licensedBuilderLookup } from '../domains/math0/licensedConstruction';
import {
  MUL_DEFINITION_BODY,
  POW_DEFINITION_BODY,
} from '../domains/math0/promotedDefinitionBodies';
import {
  LawRegistry,
  abstractLaw,
  heldOutGate,
  lawToString,
  universalCapstone,
} from '../domains/math0/lawAbstraction';
import { discoverConstructiveDivision, DivInstance } from '../domains/math0/constructiveDivision';
import { printWhileFold, runWhileFold, WhileFoldProgram } from '../domains/math0/controlPrimitives';
import { FunctionProvenance, FunctionRegistry } from '../domains/math0/functionObjects';
import { DerivativeRegistry } from '../domains/math0/derivativeObjects';
import { SumLawRegistry, abstractSumLaw } from '../domains/math0/integralObjects';
import { RationalJudge } from '../domains/math0/rationalObjects';
import { NumberSystemJudge } from '../domains/math0/numberSystems';
import { LiveMathContext, LiveOutcome, solveLivePose } from '../domains/math0/liveLoop';
import { LivePose } from '../domains/math0/livePoses';
import { resolveOnSpine } from '../spine/reasoningSpineFacade';
import { NormalFormGame } from '../domains/gametheory/types';
import { handleG0Pose, G1_STRICTNESS_FIXTURE } from '../domains/gametheory/g0Poses';
import {
  discoverDominancePattern,
  handleG1Pose,
  DominancePatternRecord,
} from '../domains/gametheory/g1DominanceDiscovery';
import {
  discoverBestResponsePattern,
  BestResponsePatternRecord,
} from '../domains/gametheory/g2BestResponseDiscovery';
import {
  discoverProfileClassifier,
  handleG3BPose,
  ProfileClassifierRecord,
} from '../domains/gametheory/g3bPureProfiles';
import {
  discoverNoPureWallClassifier,
  handleG4Pose,
  WallClassifierRecord,
} from '../domains/gametheory/g4NoPureWall';
import {
  discoverMixedSupportRule,
  handleG5Pose,
  MixedCandidateRecord,
  MixedRuleRecord,
} from '../domains/gametheory/g5MixedSupport';
import {
  muted,
  paint,
  printBanner,
  printEcnHero,
  printSection,
  statusBadge,
  strong,
} from './terminalPresentation';
import { MATH_FOUNDATION_RUNGS, foundationProblem } from './mathFoundationDemo';

type Status =
  | 'SOLVED'
  | 'VERIFIED'
  | 'DISCOVERED'
  | 'CANDIDATE'
  | 'CAPTURED'
  | 'BOUNDARY'
  | 'QUARANTINE'
  | 'FAILED';

interface ShowcaseRow {
  label: string;
  level: string;
  formula: string;
  status: Status;
  note: string;
}

const WIDTH = 92;
let fatalFailures = 0;

const ADVANCED_CLASSICAL_PRIME: DiscoveryProblem[] = [
  { id: 'prime_L0_identity', premises: ['P'], conclusion: 'P', level: 0 },
  { id: 'prime_L1_detachment', premises: ['P', 'P→Q'], conclusion: 'Q', level: 1 },
  { id: 'prime_L2_inversion', premises: ['P→Q', '¬Q'], conclusion: '¬P', level: 2 },
  { id: 'prime_L3_composition', premises: ['P→Q', 'Q→R'], conclusion: 'P→R', level: 3 },
  { id: 'prime_L4_elim_left', premises: ['P∨Q', '¬P'], conclusion: 'Q', level: 4 },
  { id: 'prime_L4_elim_right', premises: ['P∨Q', '¬Q'], conclusion: 'P', level: 4 },
  { id: 'prime_L4_conj_intro', premises: ['P', 'Q'], conclusion: 'P∧Q', level: 4 },
  { id: 'prime_L4_conj_elim', premises: ['P∧Q'], conclusion: 'P', level: 4 },
  { id: 'prime_L5_resolution', premises: ['P', '¬P'], conclusion: '⊥', level: 5 },
];

const FOL_EXIST_PRIME: DiscoveryProblem[] = [
  ...ADVANCED_CLASSICAL_PRIME,
  { id: 'prime_FOL_univ', premises: ['∀x(P(x)→Q(x))', 'P(a)'], conclusion: 'Q(a)', level: 6 },
];

const MUL_BODY: DefExpr = MUL_DEFINITION_BODY;
const POW_BODY: DefExpr = POW_DEFINITION_BODY;

const MUL_PROVENANCE: VocabProvenance = {
  sourceBatch: 'Batch2-definition-synthesis',
  sourceCommit: 'spike/earned-vocab-pow-capture',
  sourceReport: 'DEFINITION_SYNTHESIS_SPIKE_RESULT.md',
  proofLabel: 'DEFINED-valid; construct-license candidate',
  dependencies: ['PROVISIONAL_CAPTURE_LICENSE', 'SPIKE-BRANCH-ONLY'],
};

// Compact public fixtures for the game-theory ladder. They are deliberately
// generic payoff tables, not named-game dispatch keys.
const GT_ROW: NormalFormGame = {
  players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']],
  table: [[{ p0: 4, p1: 1 }, { p0: 6, p1: 2 }], [{ p0: 1, p1: 3 }, { p0: 2, p1: 1 }]],
};
const GT_COL: NormalFormGame = {
  players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']],
  table: [[{ p0: 2, p1: 1 }, { p0: 1, p1: 4 }], [{ p0: 1, p1: 2 }, { p0: 2, p1: 5 }]],
};
const GT_PD: NormalFormGame = {
  players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']],
  table: [[{ p0: 3, p1: 3 }, { p0: 0, p1: 5 }], [{ p0: 5, p1: 0 }, { p0: 1, p1: 1 }]],
};
const GT_COORD: NormalFormGame = {
  players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']],
  table: [[{ p0: 2, p1: 2 }, { p0: 0, p1: 0 }], [{ p0: 0, p1: 0 }, { p0: 1, p1: 1 }]],
};
const GT_NO_PURE: NormalFormGame = {
  players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']],
  table: [[{ p0: 1, p1: 0 }, { p0: 0, p1: 1 }], [{ p0: 0, p1: 1 }, { p0: 1, p1: 0 }]],
};
const GT_ASYM_MIX: NormalFormGame = {
  players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']],
  table: [[{ p0: 5, p1: 1 }, { p0: 0, p1: 2 }], [{ p0: 1, p1: 3 }, { p0: 2, p1: 1 }]],
};
const GT_SKEW: NormalFormGame = {
  players: ['R', 'C'], actions: [['a', 'b'], ['x', 'y']],
  table: [[{ p0: 0, p1: 1 }, { p0: 3, p1: 2 }], [{ p0: 1, p1: 3 }, { p0: 2, p1: 4 }]],
};
const GT_TRI: NormalFormGame = {
  players: ['R', 'C'], actions: [['a', 'b', 'c'], ['x']],
  table: [[{ p0: 5, p1: 1 }], [{ p0: 3, p1: 1 }], [{ p0: 1, p1: 1 }]],
};
const GT_CYCLE_PLUS_EQ: NormalFormGame = {
  players: ['R', 'C'], actions: [['a', 'b', 'c'], ['x', 'y', 'z']],
  table: [
    [{ p0: 1, p1: 0 }, { p0: 0, p1: 1 }, { p0: -5, p1: -5 }],
    [{ p0: 0, p1: 1 }, { p0: 1, p1: 0 }, { p0: -5, p1: -5 }],
    [{ p0: -5, p1: -5 }, { p0: -5, p1: -5 }, { p0: 3, p1: 3 }],
  ],
};

function banner(title: string, subtitle?: string): void {
  printBanner(title, subtitle, WIDTH);
}

function section(title: string, subtitle?: string): void {
  printSection(title, subtitle, WIDTH);
}

function statusPrefix(status: Status): string {
  switch (status) {
    case 'SOLVED': return statusBadge('[SOLVED]', 'green');
    case 'VERIFIED': return statusBadge('[VERIFY]', 'cyan');
    case 'DISCOVERED': return statusBadge('[DISC ]', 'magenta');
    case 'CANDIDATE': return statusBadge('[CAND ]', 'yellow');
    case 'CAPTURED': return statusBadge('[CAPTUR]', 'magenta');
    case 'BOUNDARY': return statusBadge('[BOUND ]', 'yellow');
    case 'QUARANTINE': return statusBadge('[QUAR  ]', 'yellow');
    case 'FAILED': return statusBadge('[FAIL  ]', 'red');
  }
}

function printRow(row: ShowcaseRow): void {
  if (row.status === 'FAILED') fatalFailures++;
  const head = `${statusPrefix(row.status)} ${row.label} (${row.level})`;
  console.log(head);
  console.log(`         ${paint(row.formula, 'white')}`);
  console.log(`         ${muted(row.note)}`);
}

function printRows(rows: ShowcaseRow[]): void {
  for (const row of rows) printRow(row);
}

function audienceStep(
  number: number,
  label: string,
  text: string,
  tone: 'cyan' | 'green' | 'yellow' | 'magenta' = 'cyan',
): void {
  console.log('  ' + statusBadge('[' + number + ']', tone) + ' ' + strong(label, tone));
  console.log('      ' + text);
}

function printSolverContrast(): void {
  section(
    'FIRST: A NORMAL SOLVER VS ECN',
    'The distinction is not the final answer. It is whether the rulebook can grow.',
  );

  console.log('  Imagine two students facing a question that needs a method missing from their formula book.');
  console.log('');
  console.log('  ' + strong('NORMAL SOLVER (ECN WITH LEARNING DISABLED)', 'white'));
  console.log('    Uses only the fixed rules already written in this baseline\'s book.');
  console.log('    If the needed rule is absent, it stops. Its book is unchanged.');
  console.log('');
  console.log('  ' + strong('ECN', 'magenta'));
  console.log('    Starts with supplied primitive vocabulary, candidate grammar, curriculum, and a checker,');
  console.log('    but an incomplete rulebook. When it stops, it proposes possible methods, lets the checker');
  console.log('    reject bad ones, writes a surviving method into its rulebook, and tests reuse.');
  console.log('');
  console.log('  ' + strong('Important:', 'yellow') + ' ECN still uses ordinary solvers and verifiers.');
  console.log('  They act like the examiner checking a proposed method. They do not supply the method.');
  console.log('');
  console.log('  ' + strong('The evidence to watch:', 'cyan') + ' learning OFF → stop; learning ON → rulebook grows; fresh task → reuse.');
}

async function audienceClassicalStory(): Promise<boolean> {
  section(
    '1 OF 3 · LOGIC — LEARN A MISSING REASONING MOVE',
    'Plain-English task: “It rains” and “if it rains, the road gets wet.” Must the road get wet?',
  );

  const fixed = new ReasoningEngine().attempt(['P', 'P→Q'], 'Q', []);
  const loop = newLoop(42);
  const before = loop.getLibrary().getActiveTechniques().length;
  const learned = await runSilenced(() => loop.runRound(PRIMING_RECIPES.full[0]));
  const afterLearning = loop.getLibrary().getActiveTechniques().length;
  const heldOut = await runSilenced(() => loop.runRound({
    id: 'audience_logic_fresh_symbols',
    premises: ['A', 'A→B'],
    conclusion: 'B',
    level: 1,
  }));
  const afterReuse = loop.getLibrary().getActiveTechniques().length;
  const entry = loop.getLibrary().getAllEntries()[0];
  const variationCount = entry?.score.generalizationStats.testCount ?? 0;
  const ok = !fixed.success
    && learned.solved
    && learned.newTechniquePromoted
    && before === 0
    && afterLearning === 1
    && heldOut.solved
    && !heldOut.newTechniquePromoted
    && afterReuse === 1;

  audienceStep(1, 'LEARNING SWITCHED OFF', fixed.success
    ? 'Unexpectedly solved with an empty rulebook.'
    : 'The fixed-rule engine stops: its rulebook contains no applicable reasoning move.', 'yellow');
  audienceStep(2, 'ECN MEETS THE SAME GAP',
    'It proposes a general move: from P and “P implies Q”, derive Q. Rulebook ' + before + ' → ' + afterLearning + '.', 'magenta');
  audienceStep(3, 'THE EXAMINER CHECKS IT',
    'The candidate is checked for soundness and on ' + (variationCount || 'fresh') + ' symbolic variations before admission.', 'cyan');
  audienceStep(4, 'NEW QUESTION, SAME METHOD',
    'A and “A implies B” now gives B. No second rule was added: rulebook remains ' + afterReuse + '.', 'green');
  console.log('');
  console.log('  ' + statusBadge(ok ? '[CAUSAL DIFFERENCE SHOWN]' : '[DEMO CHECK FAILED]', ok ? 'green' : 'red')
    + ' The answer matters less than the rulebook growth and fresh-symbol reuse.');
  return ok;
}

async function audienceMathStory(): Promise<boolean> {
  section(
    '2 OF 3 · MATHEMATICS — LEARN A METHOD, NOT ONE ANSWER',
    'Task: isolate the unknown in x + c = d, then reuse the method on a harder equation.',
  );

  const oneStepRung = MATH_FOUNDATION_RUNGS.find(r => r.id === 'one-step-solve');
  const twoStepRung = MATH_FOUNDATION_RUNGS.find(r => r.id === 'two-step-solve');
  if (!oneStepRung || !twoStepRung) return false;
  const oneStep = foundationProblem(oneStepRung);
  const twoStep = foundationProblem(twoStepRung);
  const fixed = new Math0Discovery(0, false, 123);
  const fixedResult = await fixed.solve(oneStep);
  const ecn = new Math0Discovery(4000, true, 123);
  const before = ecn.library.length;
  const learned = await ecn.solve(oneStep);
  const afterLearning = ecn.library.length;
  const reused = await ecn.solve(twoStep);
  const afterReuse = ecn.library.length;
  const ok = fixedResult.status === 'UNSOLVED'
    && learned.status === 'SOLVED-discovered'
    && before === 0
    && afterLearning === 1
    && (reused.status === 'SOLVED-composed' || reused.status === 'SOLVED-reused')
    && afterReuse === 1;

  audienceStep(1, 'LEARNING SWITCHED OFF',
    'With no solve-for-x rule and no candidate search, the engine cannot move from x + c = d to x = d − c.', 'yellow');
  audienceStep(2, 'ECN SEARCHES FOR A METHOD',
    'Subtraction is available, but the method is not. ECN discovers how to use it; rulebook ' + before + ' → ' + afterLearning + '.', 'magenta');
  audienceStep(3, 'THE ARITHMETIC CHECKER TESTS EACH STEP',
    'A proposed equation move is admitted only when the checker confirms that it preserves truth.', 'cyan');
  audienceStep(4, 'HARDER QUESTION, NO NEW METHOD',
    'x + c + e = d is solved by applying the learned one-step method twice. Rulebook remains ' + afterReuse + '.', 'green');
  console.log('');
  console.log('  ' + statusBadge(ok ? '[CAUSAL DIFFERENCE SHOWN]' : '[DEMO CHECK FAILED]', ok ? 'green' : 'red')
    + ' A calculator returns a value; this run adds and reuses a symbolic procedure.');
  return ok;
}

function audienceGameTheoryStory(): boolean {
  section(
    '3 OF 3 · GAME THEORY — LEARN WHAT TO LOOK FOR IN A NEW TABLE',
    'Task: discover a reusable rule for identifying an action that is always worse than another.',
  );

  const discovered = process.env.ECN_SHOWCASE_TEST_FAIL_GT === '1'
    ? { status: 'NO-UNIQUE-SURVIVOR' as const }
    : runSyncSilenced(() => discoverDominancePattern([
      GT_ROW,
      GT_COL,
      GT_NO_PURE,
      G1_STRICTNESS_FIXTURE.game,
    ]));
  const isRecord = 'status' in discovered && discovered.status === 'DISCOVERED_PATTERN_CANDIDATE';
  const reused = isRecord
    ? runSyncSilenced(() => handleG1Pose(
      { kind: 'find-dominance', game: GT_TRI },
      discovered as DominancePatternRecord,
    ))
    : null;
  const reuseOk = reused !== null && reused.status.startsWith('SOLVED-valid');
  const candidateCount = isRecord ? (discovered as DominancePatternRecord).candidatesTried : 0;
  const survivorCount = isRecord ? (discovered as DominancePatternRecord).survivors : 0;
  const ok = isRecord && candidateCount > 1 && survivorCount === 1 && reuseOk;

  audienceStep(1, 'A TABLE CALCULATOR IS NOT ENOUGH',
    'It can compare numbers in one payoff table, but it does not automatically leave behind a reusable rule.', 'yellow');
  audienceStep(2, 'ECN COMPARES POSSIBLE RULES',
    candidateCount + ' candidate comparison rules are tried across several games; ' + survivorCount + ' survives every check.', 'magenta');
  audienceStep(3, 'THE GAME JUDGE CHECKS THE SURVIVOR',
    'Every claimed “always worse” action is checked against every opponent action in the finite table.', 'cyan');
  audienceStep(4, 'UNSEEN PAYOFF TABLE',
    reuseOk
      ? 'The surviving rule is reused on a different three-action game and returns checked dominance relations.'
      : 'The held-out reuse did not close; treat this as a real demo failure.', 'green');
  console.log('');
  console.log('  ' + statusBadge(ok ? '[LIVE DISCOVERY AND REUSE]' : '[DEMO CHECK FAILED]', ok ? 'green' : 'red')
    + (ok
      ? ' The output is a reusable comparison rule, not merely one game’s answer.'
      : ' Game-theory discovery or held-out reuse failed; treat this story as failed.'));
  return ok;
}

async function audienceDemo(): Promise<boolean> {
  printSolverContrast();
  const classical = await audienceClassicalStory();
  const math = await audienceMathStory();
  const game = audienceGameTheoryStory();

  banner(
    'WHAT ECN IS — IN ONE SENTENCE',
    'ECN is an experimental outer loop that turns a checked failure into a reusable symbolic method.',
  );
  console.log('  It is not “a solver that solves more questions.”');
  console.log('  It uses solvers as judges while it tries to grow the rulebook those solvers can apply.');
  console.log('');
  console.log('  ' + strong('What changed during this run:', 'cyan'));
  console.log(
    classical
      ? '    LOGIC       no rule → one checked inference move → reused with renamed symbols'
      : '    LOGIC       DEMO CHECK FAILED (story did not complete)',
  );
  console.log(
    math
      ? '    MATHEMATICS no method → one checked solve-for-x procedure → reused twice'
      : '    MATHEMATICS DEMO CHECK FAILED (story did not complete)',
  );
  console.log(
    game
      ? '    GAME THEORY no pattern record → one survivor from a rule search → reused on a withheld table'
      : '    GAME THEORY DEMO CHECK FAILED (story did not complete)',
  );
  console.log('');
  console.log('  ' + strong('Honest boundary:', 'yellow') + ' this is a research proof of concept, not a general-purpose reasoner.');
  console.log(muted('  For the complete research board, run: npm run demo:unified -- --technical'));
  return classical && math && game;
}

function printUnifiedMap(): void {
  console.log(`\n${strong('THE EXPERIMENT', 'cyan')}`);
  console.log('  Can useful failure become a checked reasoning tool that works again on a new task?');
  console.log(muted('  The three domains start with different primitives, so their evidence is labelled separately.'));

  console.log(`\n  ${strong('DOMAIN'.padEnd(20), 'white')}${strong('STARTING POINT'.padEnd(29), 'white')}${strong('WHAT THE RUN BUILDS', 'white')}`);
  console.log(`  ${paint('CLASSICAL LOGIC'.padEnd(20), 'cyan', true)}${'empty technique library'.padEnd(29)}reusable inference techniques`);
  console.log(`  ${paint('MATH-0'.padEnd(20), 'magenta', true)}${'small symbolic vocabulary'.padEnd(29)}bounded definitions and law records`);
  console.log(`  ${paint('GAME THEORY'.padEnd(20), 'yellow', true)}${'finite payoff tables'.padEnd(29)}response and stability candidates`);

  console.log(`\n${strong('ONE PATTERN ACROSS ALL THREE', 'cyan')}`);
  console.log(`  ${paint('ATTEMPT', 'white', true)}  →  ${paint('WALL', 'yellow', true)}  →  ${paint('CANDIDATE', 'magenta', true)}  →  ${paint('CHECK', 'cyan', true)}  →  ${paint('REUSE', 'green', true)}`);
  console.log(muted('  A checked wall is also a result: ECN must report where the available machinery stops.'));
}

function problemFormula(problem: DiscoveryProblem): string {
  const premises = problem.premises.length ? problem.premises.join(', ') : '∅';
  return `${premises}  |-  ${problem.conclusion}`;
}

function newLoop(seed = 42): DiscoveryLoop {
  return runSyncSilenced(() => new DiscoveryLoop('classical_logic', {
    verbose: false,
    seed,
    maxCandidatesPerGap: 8,
    generalizationTestCount: 20,
    minGeneralizationScore: 0.7,
  } as any));
}

function runSyncSilenced<T>(fn: () => T): T {
  const original = console.log;
  console.log = () => {};
  try {
    return fn();
  } finally {
    console.log = original;
  }
}

async function runSilenced<T>(fn: () => Promise<T>): Promise<T> {
  const original = console.log;
  console.log = () => {};
  try {
    return await fn();
  } finally {
    console.log = original;
  }
}

async function verifyQuiet(premises: string[], conclusion: string): Promise<boolean> {
  return runSilenced(() => verify(premises, conclusion));
}

async function prime(loop: DiscoveryLoop, problems: DiscoveryProblem[]): Promise<void> {
  await runSilenced(async () => {
    for (const p of problems) await loop.runRound(p);
  });
}

function countProgram(loop: DiscoveryLoop, op: string): number {
  return loop.getLibrary().getActiveTechniques()
    .filter((t: any) => t.program && t.program.op === op)
    .length;
}

async function discoveredRow(
  loop: DiscoveryLoop,
  label: string,
  level: string,
  problem: DiscoveryProblem,
): Promise<ShowcaseRow> {
  const before = loop.getLibrary().getActiveTechniques().length;
  const result = await runSilenced(() => loop.runRound(problem));
  const after = loop.getLibrary().getActiveTechniques().length;
  const latest = after > before ? loop.getLibrary().getActiveTechniques()[after - 1] as any : undefined;
  if (!result.solved) {
    return {
      label, level,
      formula: problemFormula(problem),
      status: 'FAILED',
      note: 'Discovery loop did not close this row. Treat as a real failure signal.',
    };
  }
  return {
    label, level,
    formula: problemFormula(problem),
    status: after > before ? 'DISCOVERED' : 'SOLVED',
    note: after > before && latest
      ? `promoted ${latest.transformationType && latest.transformationType !== 'UNKNOWN' ? latest.transformationType : latest.program?.op}; library ${before} -> ${after}`
      : 'closed by an already-promoted library technique',
  };
}

async function verifiedRow(
  label: string,
  level: string,
  premises: string[],
  conclusion: string,
): Promise<ShowcaseRow> {
  const ok = await verifyQuiet(premises, conclusion);
  return {
    label, level,
    formula: `${premises.length ? premises.join(', ') : '∅'}  |-  ${conclusion}`,
    status: ok ? 'VERIFIED' : 'FAILED',
    note: ok
      ? 'independent verifier accepts this named theorem/law'
      : 'verifier rejected this named theorem/law',
  };
}

async function classicalRediscovery(): Promise<void> {
  section(
    'CLASSICAL LOGIC · Reusable Inference',
    'Recognizable public labels; ECN rows show discovery/reuse, not just truth-table validity.',
  );

  const loop = newLoop(42);
  const rows: ShowcaseRow[] = [];

  rows.push(await verifiedRow('Identity Axiom', 'classical/L0', [], 'P→P'));
  rows.push(await verifiedRow('Contradiction Law', 'classical/L0', [], '¬(P∧¬P)'));

  rows.push(await discoveredRow(loop, 'Modus Ponens', 'classical/L1', PRIMING_RECIPES.full[0]));
  rows.push(await discoveredRow(loop, 'Modus Tollens / Contraposition', 'classical/L2', PRIMING_RECIPES.full[1]));
  rows.push(await discoveredRow(loop, 'Hypothetical Syllogism', 'classical/L2', PRIMING_RECIPES.full[2]));
  rows.push(await discoveredRow(loop, 'Disjunctive Syllogism (left)', 'classical/L3', PRIMING_RECIPES.full[3]));
  rows.push(await discoveredRow(loop, 'Disjunctive Syllogism (right)', 'classical/L3', PRIMING_RECIPES.full[4]));
  rows.push(await discoveredRow(loop, 'Resolution / contradiction closure', 'classical/L4', PRIMING_RECIPES.full[5]));

  printRows(rows);

  const techs = loop.getLibrary().getActiveTechniques();
  console.log(`\nLibrary after classical board: ${techs.length} techniques`);
  console.log(`Types: ${techs.map(t => t.transformationType).join(', ') || '(none)'}`);
}

async function peirceLemNishimura(): Promise<void> {
  section(
    'CLASSICAL LOGIC · Peirce / LEM / Nishimura',
    'The audience-friendly headline: ECN can close named classical theorems and promote generic discharge techniques.',
  );

  const peirce = '((P→Q)→P)→P';
  const lem = 'P∨¬P';
  const nishimura = '((P→Q)→R)→((R→P)→(S→P))';
  const rows: ShowcaseRow[] = [];

  const reductioLoop = newLoop(77);
  await prime(reductioLoop, ADVANCED_CLASSICAL_PRIME);
  const peirceBefore = countProgram(reductioLoop, 'DISCHARGE_REDUCTIO');
  const peirceValid = await verifyQuiet([], peirce);
  const peirceResult = await runSilenced(() =>
    reductioLoop.runRound({ id: 'show_peirce', premises: [], conclusion: peirce, level: 8 }),
  );
  const peirceAfter = countProgram(reductioLoop, 'DISCHARGE_REDUCTIO');
  rows.push({
    label: "Peirce's Law",
    level: 'classical/L5+',
    formula: `∅  |-  ${peirce}`,
    status: peirceValid && peirceResult.solved ? (peirceAfter > peirceBefore ? 'DISCOVERED' : 'SOLVED') : 'FAILED',
    note: peirceAfter > peirceBefore
      ? 'promoted generic DISCHARGE_REDUCTIO(GOAL); not a Peirce-shaped patch'
      : `valid=${peirceValid}, solved=${peirceResult.solved}`,
  });

  const lemValid = await verifyQuiet([], lem);
  const lemResult = await runSilenced(() =>
    reductioLoop.runRound({ id: 'show_lem', premises: [], conclusion: lem, level: 8 }),
  );
  rows.push({
    label: 'Law of Excluded Middle',
    level: 'classical/L5+',
    formula: `∅  |-  ${lem}`,
    status: lemValid && lemResult.solved ? 'SOLVED' : 'FAILED',
    note: 'closed after the reductio technique is in the library; same generic family',
  });

  const implLoop = newLoop(88);
  await prime(implLoop, ADVANCED_CLASSICAL_PRIME);
  const implBefore = countProgram(implLoop, 'DISCHARGE_IMPLICATION');
  const nishValid = await verifyQuiet([], nishimura);
  const nishResult = await runSilenced(() =>
    implLoop.runRound({ id: 'show_nishimura', premises: [], conclusion: nishimura, level: 8 }),
  );
  const implAfter = countProgram(implLoop, 'DISCHARGE_IMPLICATION');
  rows.push({
    label: 'Nishimura Formula N6',
    level: 'classical/L5+',
    formula: `∅  |-  ${nishimura}`,
    status: nishValid && nishResult.solved ? (implAfter > implBefore ? 'DISCOVERED' : 'SOLVED') : 'FAILED',
    note: implAfter > implBefore
      ? 'promoted generic DISCHARGE_IMPLICATION(GOAL, GOAL)'
      : `valid=${nishValid}, solved=${nishResult.solved}`,
  });

  rows.push({
    label: 'Complex Inference',
    level: 'classical/composite',
    formula: 'Peirce + LEM + Nishimura are theorem-level, empty-premise targets',
    status: rows.every(r => r.status !== 'FAILED') ? 'SOLVED' : 'FAILED',
    note: 'friendly label for the public board; experts can inspect the formulas above',
  });

  printRows(rows);
}

async function folPivot(): Promise<void> {
  section(
    'CROSS-DOMAIN CODA · FOL Pivot',
    'First-order logic now has real reach, and equality marks the honest boundary/pivot into domain packs.',
  );

  const rows: ShowcaseRow[] = [];

  const folLoop = newLoop(101);
  await prime(folLoop, [
    { id: 'fol_prime_L0', premises: ['P'], conclusion: 'P', level: 0 },
    { id: 'fol_prime_L1', premises: ['P', 'P→Q'], conclusion: 'Q', level: 1 },
    { id: 'fol_prime_L4c', premises: ['P', 'Q'], conclusion: 'P∧Q', level: 4 },
    { id: 'fol_prime_L4d', premises: ['P∧Q'], conclusion: 'P', level: 4 },
  ]);

  const canonical = {
    id: 'show_fol_universal',
    premises: ['∀x(P(x)→Q(x))', 'P(a)'],
    conclusion: 'Q(a)',
    level: 6,
  };
  rows.push(await discoveredRow(folLoop, 'Universal Instantiation', 'FOL/Stage-1', canonical));

  const existsLoop = newLoop(102);
  await prime(existsLoop, FOL_EXIST_PRIME);
  const existsPremises = ['∀x(P(x)→Q(x))', '∃x(P(x))'];
  const existsConclusion = '∃x(Q(x))';
  const existsValid = await verifyQuiet(existsPremises, existsConclusion);
  const existsResult = await runSilenced(() =>
    existsLoop.runRound({
      id: 'show_fol_existential',
      premises: existsPremises,
      conclusion: existsConclusion,
      level: 8,
    }),
  );
  rows.push({
    label: 'Existential Generalization',
    level: 'FOL/Stage-4',
    formula: `${existsPremises.join(', ')}  |-  ${existsConclusion}`,
    status: existsValid && existsResult.solved ? 'SOLVED' : 'FAILED',
    note: 'uses existential witness handling plus verifier-gated discharge',
  });

  const fnLoop = newLoop(103);
  await prime(fnLoop, [
    { id: 'fn_prime_L0', premises: ['P'], conclusion: 'P', level: 0 },
    { id: 'fn_prime_L1', premises: ['P', 'P→Q'], conclusion: 'Q', level: 1 },
    { id: 'fn_prime_L4c', premises: ['P', 'Q'], conclusion: 'P∧Q', level: 4 },
    { id: 'fn_prime_L4d', premises: ['P∧Q'], conclusion: 'P', level: 4 },
    canonical,
  ]);
  const fnPremises = ['∀x(P(x)→P(f(x)))', 'P(a)'];
  const fnConclusion = 'P(f(f(a)))';
  const fnValid = await verifyQuiet(fnPremises, fnConclusion);
  const fnResult = await runSilenced(() =>
    fnLoop.runRound({ id: 'show_fol_function_symbols', premises: fnPremises, conclusion: fnConclusion, level: 7 }),
  );
  rows.push({
    label: 'Function Symbols',
    level: 'FOL/Stage-4',
    formula: `${fnPremises.join(', ')}  |-  ${fnConclusion}`,
    status: fnValid && fnResult.solved ? 'SOLVED' : 'FAILED',
    note: 'nested-term instantiation; no unbounded term generator',
  });

  const eqLoop = newLoop(104);
  await prime(eqLoop, [
    { id: 'eq_prime_L0', premises: ['P'], conclusion: 'P', level: 0 },
    { id: 'eq_prime_L1', premises: ['P', 'P→Q'], conclusion: 'Q', level: 1 },
    { id: 'eq_prime_L4d', premises: ['P∧Q'], conclusion: 'P', level: 4 },
    canonical,
  ]);
  const eqAxiomResult = await runSilenced(() =>
    eqLoop.runRound({
      id: 'show_eq_axiom_supplied',
      premises: ['∀x∀y(x=y→y=x)', 'a=b'],
      conclusion: 'b=a',
      level: 7,
    }),
  );
  rows.push({
    label: 'Equality With Supplied Axiom',
    level: 'FOL/pivot',
    formula: '∀x∀y(x=y→y=x), a=b  |-  b=a',
    status: eqAxiomResult.solved ? 'SOLVED' : 'FAILED',
    note: 'equality works when supplied as a domain axiom through FOL machinery',
  });

  const reflexValid = await verifyQuiet([], '∀x(x=x)');
  const reflexResult = await runSilenced(() =>
    eqLoop.runRound({ id: 'show_eq_reflexivity_axiom_free', premises: [], conclusion: '∀x(x=x)', level: 7 }),
  );
  rows.push({
    label: 'Equality Reflexivity',
    level: 'FOL/pivot',
    formula: '∅  |-  ∀x(x=x)',
    status: reflexValid && !reflexResult.solved ? 'BOUNDARY' : (reflexValid && reflexResult.solved ? 'SOLVED' : 'FAILED'),
    note: reflexValid && !reflexResult.solved
      ? 'Z3-verifiable, but not axiom-free discovered; this is the pivot signal to math/domain packs'
      : `verifier=${reflexValid}, engineSolved=${reflexResult.solved}`,
  });

  printRows(rows);
}

async function math0FoundationLadder(): Promise<void> {
  section(
    'MATHEMATICS · Foundation — Equality to Two-Step Solving',
    'An empty technique library grows from equality moves to solve-for-x, then closes a harder equation by reuse alone.',
  );

  console.log(`${strong('Given:', 'cyan')} variables, numbers, add/subtract, equality, equation access, and a step checker.`);
  console.log(`${strong('Not given:', 'magenta')} symmetry, transitivity, an algebra method, or a solve-for-x rule.`);
  console.log(muted('The mathematical meaning is shown first; ECN\'s internal program remains visible as supporting evidence.'));
  console.log('');

  const ecn = new Math0Discovery();
  const smell = auditChapterTitleSmell();

  const rows: ShowcaseRow[] = [];
  for (const rung of MATH_FOUNDATION_RUNGS) {
    const problem = foundationProblem(rung);
    const out = await ecn.solve(problem);
    const formula = `${problem.premises.map(printEquation).join(', ') || '∅'}  |-  ${printEquation(problem.goal)}`;
    if (rung.role === 'control') {
      rows.push({
        label: rung.publicLabel,
        level: problem.rung,
        formula,
        status: out.status === 'UNSOLVED' ? 'VERIFIED' : 'FAILED',
        note: out.status === 'UNSOLVED'
          ? `${rung.explanation} Searched ${out.enumerationSteps} candidates and admitted none.`
          : `unexpected status=${out.status}`,
      });
      continue;
    }

    rows.push({
      label: rung.publicLabel,
      level: problem.rung,
      formula,
      status: out.status === 'PLUMBING-valid'
        ? 'VERIFIED'
        : out.status === 'SOLVED-discovered'
          ? 'DISCOVERED'
          : out.status === 'SOLVED-reused'
            ? 'SOLVED'
            : out.status === 'SOLVED-composed'
              ? 'SOLVED'
              : 'FAILED',
      note: `${rung.explanation}${rung.example ? ` Example: ${rung.example}` : ''}${out.technique ? ` [engine: ${progEqToString(out.technique.program)}]` : ''}`,
    });
  }

  rows.push({
    label: 'Answer-Leakage Prevention Check',
    level: 'math0/governance',
    formula: 'primitive vocabulary audit',
    status: smell.length === 0 ? 'VERIFIED' : 'FAILED',
    note: smell.length === 0
      ? 'no algebra-chapter answer is hidden in a primitive name'
      : `vocabulary findings: ${smell.join(', ')}`,
  });

  printRows(rows);
  console.log(`\n${strong('What accumulated:', 'cyan')} reverse equality → chain equality → payoff composition → isolate x → reuse twice for a two-step equation.`);
  console.log(muted(`Math-0 library: ${ecn.library.map(t => `${t.id}=${progEqToString(t.program)}`).join(' | ')}`));
}

function mulInstances(): InstancePair[] {
  return [
    { arg0: V('a'), arg1: C(2) },
    { arg0: V('a'), arg1: C(3) },
    { arg0: V('a'), arg1: C(5) },
    { arg0: V('a'), arg1: C(10) },
    { arg0: V('b'), arg1: C(3) },
    { arg0: C(7), arg1: C(3) },
  ];
}

function powInstances(): InstancePair[] {
  return [
    { arg0: V('a'), arg1: C(2) },
    { arg0: V('a'), arg1: C(3) },
    { arg0: V('a'), arg1: C(4) },
    { arg0: V('b'), arg1: C(3) },
    { arg0: V('x'), arg1: C(2) },
    { arg0: C(7), arg1: C(3) },
  ];
}

function distributivityTraces(): MathEquation[] {
  return [
    Eq(Mul(V('a'), Add(C(2), C(3))), Add(Mul(V('a'), C(2)), Mul(V('a'), C(3)))),
    Eq(Mul(V('b'), Add(C(3), C(4))), Add(Mul(V('b'), C(3)), Mul(V('b'), C(4)))),
    Eq(Mul(V('c'), Add(C(2), C(5))), Add(Mul(V('c'), C(2)), Mul(V('c'), C(5)))),
  ];
}

async function mulLawPowDivisionCapture(): Promise<void> {
  section(
    'MATHEMATICS · Constructive Arithmetic — Multiplication to Division',
    'Strength labels distinguish search discoveries from compositions over previously earned tools.',
  );

  console.log(`${statusBadge('[DISCOVERED]', 'magenta')} search selected a reusable construction without being given its textbook definition`);
  console.log(`${statusBadge('[COMPOSED  ]', 'cyan')} later structure was assembled from an earlier earned construction`);
  console.log(`${statusBadge('[CANDIDATE ]', 'yellow')} bounded evidence; not a promoted universal theorem`);
  console.log('');

  const rows: ShowcaseRow[] = [];
  const synth = new DefinitionSynthesizer();
  const verifier = new Math0Verifier();

  const mul = await synth.synthesize(p => Mul(p.arg0, p.arg1), mulInstances());
  const mulWinner = mul.definition ? defToString(mul.definition) : '(none)';
  const mulOk = mul.label === 'DEFINED-valid' && mulWinner === 'ITERATE(ADD, P0, P1)';
  rows.push({
    label: 'DISCOVERED · Multiplication as Repeated Addition',
    level: 'math0/definition',
    formula: 'MUL(P0,P1) := ?',
    status: mulOk ? 'CAPTURED' : 'FAILED',
    note: mulOk
      ? `${mulWinner}; selected from ${mul.candidates.length} candidates with ${mul.z3Checks} Z3 checks`
      : `label=${mul.label}, winner=${mulWinner}`,
  });

  const registry = new EarnedVocabularyRegistry<DefExpr>();
  registry.registerDefinition({
    opName: 'mul',
    arity: 2,
    body: MUL_BODY,
    provenance: MUL_PROVENANCE,
    status: 'provisional',
  });
  const licensed = licensedBuilderLookup(registry);
  const eliminability = await eliminabilitySpotCheck(registry, 'mul', verifier, [
    { t: V('a'), n: 3 },
    { t: C(7), n: 2 },
  ]);

  const law = abstractLaw(distributivityTraces());
  const heldOut = law
    ? await heldOutGate(law, [[V('h'), C(4), C(6)], [V('k'), C(5), C(2)]], licensed, verifier)
    : { ok: false, note: 'no law candidate' };
  const universal = law
    ? await universalCapstone(law, licensed, verifier)
    : { ok: false, claim: 'no law candidate' };
  const lawRegistry = new LawRegistry();
  const lawRecord = law
    ? lawRegistry.register('showcase-distributivity', law, MUL_PROVENANCE, heldOut.ok, universal.ok, ['candidate record only'])
    : null;
  const lawOk = !!law && heldOut.ok && universal.ok && lawRecord?.flags.canRewrite === false;
  rows.push({
    label: 'CANDIDATE · Distributivity Law Record',
    level: 'math0/law',
    formula: law ? lawToString(law) : '(none)',
    status: lawOk ? 'CAPTURED' : 'FAILED',
    note: lawOk
      ? `held-out ok; universal capstone ok; registry canRewrite=${lawRecord!.flags.canRewrite}`
      : `heldOut=${heldOut.ok}, universal=${universal.ok}, eliminability=${eliminability.ok}`,
  });

  const pow = await synth.synthesize(p => Pow(p.arg0, p.arg1), powInstances(), {
    licensedOps: registry.listLicensedOps(),
    licensed,
  });
  const powWinner = pow.definition ? defToString(pow.definition) : '(none)';
  const powOk = pow.label === 'DEFINED-valid' && powWinner === 'ITERATE(MUL, P0, P1)';
  rows.push({
    label: 'COMPOSED · Exponentiation via Earned Multiplication',
    level: 'math0/tower',
    formula: 'POW(P0,P1) := ?',
    status: powOk && eliminability.ok ? 'CAPTURED' : 'FAILED',
    note: powOk
      ? `${powWinner}; consumes a live MUL construct-license`
      : `label=${pow.label}, winner=${powWinner}`,
  });

  const train: DivInstance[] = [
    { d: 13, a: 3 },
    { d: 17, a: 5 },
    { d: 20, a: 4 },
    { d: 7, a: 10 },
  ];
  const held: DivInstance[] = [
    { d: 23, a: 4 },
    { d: 9, a: 3 },
    { d: 5, a: 7 },
    { d: 1, a: 1 },
  ];
  const division = await discoverConstructiveDivision(train, held);
  const divRun = division.winner ? runWhileFold(division.winner, 23, 4) : null;
  rows.push({
    label: 'DISCOVERED · Constructive Division',
    level: 'math0/mu-operator',
    formula: 'given (d,a), discover q=count and r=accumulator',
    status: division.label === 'DISCOVERED-valid' && division.remainderFellOut ? 'CAPTURED' : 'FAILED',
    note: division.winner && divRun
      ? `${printWhileFold(division.winner)}; 23/4 -> q=${divRun.count}, r=${divRun.acc}; the remainder emerged as residual state`
      : division.note,
  });

  printRows(rows);
}

function liveMathNote(outcome: LiveOutcome): string {
  if (outcome.status === 'SOLVED-valid') {
    const value = outcome.value !== undefined ? `value=${outcome.value}; ` : '';
    const caveats = outcome.record.caveats.length
      ? ` Caveats: ${outcome.record.caveats.join(' · ')}`
      : '';
    return `${value}${outcome.record.evidence}; ${outcome.record.verifierResult}.${caveats}`;
  }
  if (outcome.status === 'BLOCKED-induction-wall') return outcome.note;
  if (outcome.status === 'BLOCKED-oracle-leak') return outcome.rejected;
  if (outcome.status === 'BLOCKED-license-required') return `missing license=${outcome.missing}; where=${outcome.where}`;
  if ('where' in outcome) return `typed outcome=${outcome.status}; where=${outcome.where}`;
  return `typed outcome=${outcome.status}`;
}

/** OI167-CG-1: the showcase's live registration path, exported so a control
 * can pin the exact bodies this site registers. */
export function buildShowcaseMath0Vocabularies(): {
  vocab: EarnedVocabularyRegistry<DefExpr>;
  divVocab: EarnedVocabularyRegistry<WhileFoldProgram>;
} {
  const vocab = new EarnedVocabularyRegistry<DefExpr>();
  vocab.registerDefinition({ opName: 'mul', arity: 2, body: MUL_BODY, provenance: MUL_PROVENANCE });
  vocab.registerDefinition({ opName: 'pow', arity: 2, body: POW_BODY, provenance: {
    ...MUL_PROVENANCE, dependencies: [...MUL_PROVENANCE.dependencies, 'mul'],
  } });
  const divVocab = new EarnedVocabularyRegistry<WhileFoldProgram>();
  const divBody: WhileFoldProgram = {
    init: 'in0', step: 'in1', combiner: 'sub', guardLhs: 'acc', guardOp: 'ge', guardRhs: 'in1',
  };
  divVocab.registerDefinition({ opName: 'div', arity: 2, body: divBody, provenance: MUL_PROVENANCE });
  return { vocab, divVocab };
}

async function math0GovernedTower(): Promise<void> {
  section(
    'MATHEMATICS · Governed Tower — Quadratic Structure to Calculus Evidence',
    'One live path now shows what was composed, what the curriculum introduced, and what remains instance evidence rather than theorem.',
  );

  console.log(`${statusBadge('[COMPOSED]', 'cyan')} assembled from previously earned, licensed structures`);
  console.log(`${statusBadge('[UNLOCK  ]', 'magenta')} a new representation or concept was introduced by the curriculum`);
  console.log(`${statusBadge('[DERIVED ]', 'green')} a checked result was built after that unlock`);
  console.log(`${statusBadge('[EVIDENCE]', 'yellow')} bounded instances support a candidate; no universal theorem is claimed`);
  console.log('');

  const { vocab, divVocab } = buildShowcaseMath0Vocabularies();

  const builders = licensedBuilderLookup(vocab);
  const makeMul = builders.get('mul');
  if (!makeMul) {
    printRow({
      label: 'Tower Setup', level: 'math0/live', formula: 'licensed MUL builder',
      status: 'FAILED', note: 'live construct license was unavailable',
    });
    return;
  }

  const functionProvenance = (sourceExpression: string, dependencies: string[] = []): FunctionProvenance => ({
    sourceExpression,
    sourceChunk: 'UnifiedDemo',
    sourceReport: 'MATH0_EQUATION_LEVEL_INTEGRATION_RESULT.md',
    dependencies,
  });
  const fnReg = new FunctionRegistry();
  fnReg.register({
    id: 'showcase-add-two', params: ['x'],
    body: { kind: 'add', left: V('x'), right: C(2) },
    provenance: functionProvenance('x+2'),
  });
  fnReg.register({
    id: 'showcase-square', params: ['x'],
    body: makeMul(V('x'), V('x')),
    provenance: functionProvenance('x^2', ['mul']),
  });

  const sumLaws = new SumLawRegistry();
  for (const base of ['one', 'i', 'i2'] as const) {
    const law = abstractSumLaw(base, [2, 3, 4], [5, 6, 8, 10]);
    if (law.status !== 'LAW-CANDIDATE') {
      printRow({
        label: 'Tower Setup', level: 'math0/live', formula: `finite sum law ${base}`,
        status: 'FAILED', note: `setup returned ${law.status}`,
      });
      return;
    }
    sumLaws.add(law.law);
  }

  const ctx: LiveMathContext = {
    fnReg,
    vocab,
    divVocab,
    sumLaws,
    dReg: new DerivativeRegistry(),
    builders,
    verifier: new Math0Verifier(),
    numJudge: new NumberSystemJudge(),
    ratJudge: new RationalJudge(),
    equationDriver: new Math0Discovery(),
  };

  const quadraticPose: LivePose = {
    kind: 'prove-expression-equivalence',
    left: makeMul(
      { kind: 'add', left: V('x'), right: C(1) },
      { kind: 'add', left: V('x'), right: C(1) },
    ),
    right: {
      kind: 'add',
      left: { kind: 'add', left: makeMul(V('x'), V('x')), right: makeMul(C(2), V('x')) },
      right: C(1),
    },
  };
  const functionPose: LivePose = { kind: 'construct-function-evaluation', fnId: 'showcase-add-two', args: [3] };
  const slopePose: LivePose = { kind: 'construct-slope', p1: { x: 1, y: 3 }, p2: { x: 2, y: 5 } };
  const limitPose: LivePose = { kind: 'construct-limit-candidate', fnId: 'showcase-square' };
  const derivativePose: LivePose = { kind: 'construct-derivative-candidate', fnId: 'showcase-square' };
  const antiderivativePose: LivePose = { kind: 'construct-antiderivative-candidate', fnId: 'showcase-square' };
  const integralPose: LivePose = { kind: 'construct-definite-integral-candidate', fnId: 'showcase-square', a: 0, b: 1 };
  const ftcPose: LivePose = { kind: 'construct-ftc-evidence-candidate', fnId: 'showcase-square', a: 0, b: 1 };
  const inductionPose: LivePose = { kind: 'prove-forall-n-sum', base: 'i' };

  // Execute in dependency order: later evidence may consult records born by an
  // earlier rung, and the public story should mirror that causal order.
  const quadratic = await runSilenced(() => solveLivePose(quadraticPose, ctx));
  const functionValue = await runSilenced(() => solveLivePose(functionPose, ctx));
  const slope = await runSilenced(() => solveLivePose(slopePose, ctx));
  const limit = await runSilenced(() => solveLivePose(limitPose, ctx));
  const derivative = await runSilenced(() => solveLivePose(derivativePose, ctx));
  const antiderivative = await runSilenced(() => solveLivePose(antiderivativePose, ctx));
  const integral = await runSilenced(() => solveLivePose(integralPose, ctx));
  const ftc = await runSilenced(() => solveLivePose(ftcPose, ctx));
  const induction = await runSilenced(() => solveLivePose(inductionPose, ctx));

  const solved = (outcome: LiveOutcome): boolean => outcome.status === 'SOLVED-valid';
  printRows([
    {
      label: 'COMPOSED · Quadratic Expression Equivalence', level: 'math0/D',
      formula: '(x+1)^2  ≡  x^2+2x+1', status: solved(quadratic) ? 'CAPTURED' : 'FAILED',
      note: `${liveMathNote(quadratic)} This is quadratic algebra, not a general quadratic-equation solver.`,
    },
    {
      label: 'UNLOCK + DERIVED · Function Evaluation', level: 'math0/E',
      formula: 'f(x)=x+2; f(3)=5', status: solved(functionValue) ? 'SOLVED' : 'FAILED',
      note: `${liveMathNote(functionValue)} Function-as-object was a curriculum unlock.`,
    },
    {
      label: 'COMPOSED · Exact Rational Slope', level: 'math0/E',
      formula: '(1,3),(2,5)  →  slope=2/1', status: solved(slope) ? 'CAPTURED' : 'FAILED',
      note: `${liveMathNote(slope)} Uses the licensed division/rational layer.`,
    },
    {
      label: 'UNLOCK + DERIVED · Difference-Quotient Limit Witness', level: 'math0/F',
      formula: 'f(x)=x^2  →  q(x,h)=2x+h  →  h:=0', status: solved(limit) ? 'CANDIDATE' : 'FAILED',
      note: `${liveMathNote(limit)} The limit concept was introduced; the division-free q-witness was synthesized and checked.`,
    },
    {
      label: 'DERIVED · Derivative of x^2', level: 'math0/G',
      formula: 'D[x^2]  →  2x', status: solved(derivative) ? 'CANDIDATE' : 'FAILED',
      note: `${liveMathNote(derivative)} Bounded derivative-as-limit candidate, not a general differentiator.`,
    },
    {
      label: 'DERIVED · Antiderivative Candidate', level: 'math0/H',
      formula: 'x^2  →  x^3/3', status: solved(antiderivative) ? 'CANDIDATE' : 'FAILED',
      note: `${liveMathNote(antiderivative)} Found by bounded inverse search with a certificate.`,
    },
    {
      label: 'EVIDENCE · Definite Integral by Two Independent Routes', level: 'math0/H',
      formula: 'integral[0,1] x^2 dx  →  1/3', status: solved(integral) ? 'CANDIDATE' : 'FAILED',
      note: `${liveMathNote(integral)} Antiderivative-side and Riemann-side evidence must agree.`,
    },
    {
      label: 'EVIDENCE · FTC Instance', level: 'math0/H',
      formula: 'one checked function/interval row toward an FTC record', status: solved(ftc) ? 'CANDIDATE' : 'FAILED',
      note: `${liveMathNote(ftc)} This is deliberately not an FTC theorem.`,
    },
    {
      label: 'BOUNDARY · Universal Sum Theorem', level: 'math0/wall',
      formula: 'for all n: sum(i)=n(n+1)/2',
      status: induction.status === 'BLOCKED-induction-wall' ? 'BOUNDARY' : 'FAILED',
      note: `${liveMathNote(induction)} A proof-system/induction bridge remains open.`,
    },
    {
      label: 'BOUNDARY · General Quadratic Equation Solving', level: 'math0/scope',
      formula: 'ax^2+bx+c=0  →  general solution', status: 'BOUNDARY',
      note: 'Not demonstrated by the current live tower: it has quadratic composites/equivalence, not a general quadratic formula or arbitrary quadratic solver.',
    },
  ]);
}

function gameTheoryLadder(): void {
  section(
    'GAME THEORY · From Profiles to an Earned Probability Object',
    'A compact G0→G5 story: inspect finite games, select reusable rules, surface a real wall, then close the bounded case.',
  );

  const setup = runSyncSilenced(() => {
    const dominance = discoverDominancePattern([GT_ROW, GT_COL, GT_NO_PURE, G1_STRICTNESS_FIXTURE.game]);
    if (!('status' in dominance) || dominance.status !== 'DISCOVERED_PATTERN_CANDIDATE') {
      return { error: `G1 setup: ${JSON.stringify(dominance)}` } as const;
    }
    const g1Pattern = dominance as DominancePatternRecord;

    const bestResponse = discoverBestResponsePattern([GT_ROW, G1_STRICTNESS_FIXTURE.game, GT_SKEW, GT_TRI]);
    if (!('status' in bestResponse) || bestResponse.status !== 'DISCOVERED_BR_PATTERN_CANDIDATE') {
      return { error: `G2 setup: ${JSON.stringify(bestResponse)}` } as const;
    }
    const g2Pattern = bestResponse as BestResponsePatternRecord;

    const profiles = discoverProfileClassifier(
      [GT_ROW, GT_PD, GT_COORD, G1_STRICTNESS_FIXTURE.game, GT_NO_PURE],
      g2Pattern,
    );
    if (!('status' in profiles) || profiles.status !== 'DISCOVERED_PROFILE_CLASSIFIER_CANDIDATE') {
      return { error: `G3B setup: ${JSON.stringify(profiles)}` } as const;
    }
    const g3bClassifier = profiles as ProfileClassifierRecord;

    const wall = discoverNoPureWallClassifier(
      [GT_PD, GT_COORD, GT_NO_PURE, GT_CYCLE_PLUS_EQ],
      g2Pattern,
      g3bClassifier,
    );
    if (!('status' in wall) || wall.status !== 'DISCOVERED_WALL_CLASSIFIER_CANDIDATE') {
      return { error: `G4 setup: ${JSON.stringify(wall)}` } as const;
    }
    const g4Wall = wall as WallClassifierRecord;

    const mixed = discoverMixedSupportRule(
      [GT_ASYM_MIX, GT_NO_PURE, GT_COORD, GT_PD],
      new Set([0, 1]),
    );
    if (!('status' in mixed) || mixed.status !== 'DISCOVERED_MIXED_SUPPORT_RULE_CANDIDATE') {
      return { error: `G5 setup: ${JSON.stringify(mixed)}` } as const;
    }

    return {
      g1Pattern,
      g2Pattern,
      g3bClassifier,
      g4Wall,
      mixedRule: mixed as MixedRuleRecord,
    } as const;
  });

  if ('error' in setup) {
    printRow({
      label: 'Game-Theory Ladder Setup', level: 'gametheory/G1-G5', formula: 'discover reusable records',
      status: 'FAILED', note: setup.error ?? 'unknown game-theory setup failure',
    });
    return;
  }

  const g0 = runSyncSilenced(() => handleG0Pose({ kind: 'enumerate-profiles', game: GT_COORD }));
  const g1 = runSyncSilenced(() => handleG1Pose(
    { kind: 'find-dominance', game: GT_ROW },
    setup.g1Pattern,
  ));
  const g3b = runSyncSilenced(() => handleG3BPose(
    { kind: 'find-pure-mutual-best-response-profiles', game: GT_COORD },
    setup.g2Pattern,
    setup.g3bClassifier,
  ));
  const g4 = runSyncSilenced(() => handleG4Pose(
    { kind: 'find-no-pure-wall', game: GT_NO_PURE },
    setup.g2Pattern,
    setup.g3bClassifier,
    setup.g4Wall,
  ));
  const g5 = runSyncSilenced(() => handleG5Pose(
    { kind: 'close-g4-wall-with-mixed', game: GT_ASYM_MIX },
    setup.g2Pattern,
    setup.g3bClassifier,
    setup.g4Wall,
    setup.mixedRule,
  ));

  const profileCount = g0.status === 'SOLVED-valid-profile-enumeration'
    ? (g0 as { profiles: unknown[] }).profiles.length
    : 0;
  const acceptedProfiles = g3b.status.startsWith('SOLVED')
    ? (g3b as { record: { acceptedProfiles: unknown[] } }).record.acceptedProfiles.length
    : 0;
  const wallProfiles = g4.status === 'SOLVED-valid-no-pure-wall'
    ? (g4 as { record: { profileFailures: unknown[] } }).record.profileFailures.length
    : 0;
  const mixedRecord = g5.status === 'SOLVED-valid-g4-wall-closed-by-bounded-mixed-candidate'
    ? (g5 as { record: MixedCandidateRecord }).record
    : null;

  printRows([
    {
      label: 'Finite-Game Substrate', level: 'gametheory/G0', formula: '2 players × 2 actions → enumerate every pure profile',
      status: profileCount === 4 ? 'SOLVED' : 'FAILED',
      note: profileCount === 4 ? '4/4 profiles enumerated with payoff evidence' : `status=${g0.status}`,
    },
    {
      label: 'Strict-Dominance Rule', level: 'gametheory/G1', formula: 'select the fold that survives verifier pressure',
      status: g1.status.startsWith('SOLVED') ? 'CANDIDATE' : 'FAILED',
      note: g1.status.startsWith('SOLVED')
        ? `${setup.g1Pattern.candidatesTried} rule candidates → 1 survivor; reused on a fresh payoff table`
        : `status=${g1.status}`,
    },
    {
      label: 'Best-Response Rule', level: 'gametheory/G2', formula: 'opponent action → complete maximal-response set',
      status: 'CANDIDATE',
      note: `${setup.g2Pattern.candidatesTried} selectors → 1 survivor across ${setup.g2Pattern.trainingContexts} judged contexts`,
    },
    {
      label: 'Pure Mutual Best Responses', level: 'gametheory/G3B', formula: 'coordination table → all mutually stable pure profiles',
      status: acceptedProfiles === 2 ? 'CAPTURED' : 'FAILED',
      note: acceptedProfiles === 2 ? 'found both pure profiles; did not collapse the set to one answer' : `status=${g3b.status}`,
    },
    {
      label: 'No-Pure Boundary', level: 'gametheory/G4', formula: 'all pure profiles checked → accepted set is empty',
      status: wallProfiles === 4 ? 'BOUNDARY' : 'FAILED',
      note: wallProfiles === 4
        ? '4/4 profile failures evidenced; pure-profile reasoning stops and requests the G5 object'
        : `status=${g4.status}`,
    },
    {
      label: 'Exact Mixed-Support Closure', level: 'gametheory/G5', formula: 'asymmetric 2×2 wall → exact support-indifference candidate',
      status: mixedRecord ? 'CAPTURED' : 'FAILED',
      note: mixedRecord
        ? `row p(a)=${mixedRecord.rowP0.num}/${mixedRecord.rowP0.den}; column q(x)=${mixedRecord.colQ0.num}/${mixedRecord.colQ0.den}; exact integer identities`
        : `status=${g5.status}`,
    },
    {
      label: 'Game-Theory Claim Boundary', level: 'gametheory/status', formula: 'G0–G5 finite-game candidate ladder',
      status: 'QUARANTINE',
      note: 'SELF_TESTED_UNVALIDATED; bounded 2×2 full-support lane; not a general game solver or theorem claim',
    },
  ]);
}

function makeShowcaseMathContext(): LiveMathContext {
  const vocab = new EarnedVocabularyRegistry<DefExpr>();
  return {
    fnReg: new FunctionRegistry(),
    vocab,
    divVocab: new EarnedVocabularyRegistry<WhileFoldProgram>(),
    sumLaws: new SumLawRegistry(),
    dReg: new DerivativeRegistry(),
    builders: licensedBuilderLookup(vocab),
    verifier: new Math0Verifier(),
    numJudge: new NumberSystemJudge(),
    ratJudge: new RationalJudge(),
    equationDriver: new Math0Discovery(),
  };
}

function nativeStatus(outcome: unknown): string {
  if (outcome && typeof outcome === 'object' && 'status' in outcome
    && typeof (outcome as { status?: unknown }).status === 'string') {
    return (outcome as { status: string }).status;
  }
  if (outcome && typeof outcome === 'object' && 'solved' in outcome) {
    return (outcome as { solved: boolean }).solved ? 'solved with technique evidence' : 'not solved';
  }
  return 'native outcome';
}

async function sharedSpineProof(): Promise<void> {
  section(
    'CROSS-DOMAIN CODA · One Reasoning Spine',
    'The same resolveOnSpine request surface routes into each domain without rewriting its native outcome or evidence.',
  );

  const classicalLoop = newLoop(606);
  const mathCtx = makeShowcaseMathContext();
  const gameSolved = await resolveOnSpine({
    domain: 'gametheory',
    pose: { kind: 'enumerate-profiles', game: GT_COORD },
    ctx: { rung: 'G0' },
  });
  const mathSolved = await runSilenced(() => resolveOnSpine({
    domain: 'math0',
    pose: { kind: 'evaluate-expression', body: { kind: 'add', left: C(2), right: C(3) }, param: 'x', at: 0 },
    ctx: mathCtx,
  }));
  const classicalSolved = await runSilenced(() => resolveOnSpine({
    domain: 'classical',
    pose: { id: 'showcase_spine_classical', premises: ['A∧B'], conclusion: 'A', level: 1 },
    ctx: classicalLoop,
  }));

  const gameWall = await resolveOnSpine({
    domain: 'gametheory',
    pose: { kind: 'find-equilibrium', game: GT_COORD },
    ctx: { rung: 'G0' },
  });
  const mathWall = await runSilenced(() => resolveOnSpine({
    domain: 'math0',
    pose: { kind: 'prove-forall-n-sum', base: 'one' },
    ctx: mathCtx,
  }));
  const classicalWall = await runSilenced(() => resolveOnSpine({
    domain: 'classical',
    pose: { id: 'showcase_spine_boundary', premises: ['A'], conclusion: 'B', level: 1 },
    ctx: classicalLoop,
  }));

  const solved = [classicalSolved, mathSolved, gameSolved];
  const walls = [classicalWall, mathWall, gameWall];
  printRows([
    {
      label: 'Classical through the Spine', level: 'shared/classical', formula: 'A∧B  |-  A',
      status: classicalSolved.verdict === 'solved' ? 'SOLVED' : 'FAILED',
      note: `verdict=${classicalSolved.verdict}; ${nativeStatus(classicalSolved.outcome)}`,
    },
    {
      label: 'Math-0 through the Spine', level: 'shared/math0', formula: 'evaluate 2 + 3',
      status: mathSolved.verdict === 'solved' ? 'SOLVED' : 'FAILED',
      note: `verdict=${mathSolved.verdict}; ${nativeStatus(mathSolved.outcome)}; value=${(mathSolved.outcome as { value?: string }).value}`,
    },
    {
      label: 'Game Theory through the Spine', level: 'shared/gametheory', formula: 'enumerate a 2×2 game',
      status: gameSolved.verdict === 'solved' ? 'SOLVED' : 'FAILED',
      note: `verdict=${gameSolved.verdict}; ${nativeStatus(gameSolved.outcome)}`,
    },
    {
      label: 'Typed Failure Is a First-Class Result', level: 'shared/walls',
      formula: walls.map(r => `${r.domainId}:${r.wallTag}`).join(' | '),
      status: walls.every(r => r.verdict === 'wall' && r.wallTag !== null) ? 'BOUNDARY' : 'FAILED',
      note: 'the common surface reports what ran out of road; it does not manufacture a success',
    },
    {
      label: 'Cross-Domain Contract', level: 'shared/proof', formula: 'one request shape → native outcome + solved/wall/undecided verdict',
      status: new Set(solved.map(r => r.domainId)).size === 3 && solved.every(r => r.verdict === 'solved') ? 'VERIFIED' : 'FAILED',
      note: 'the façade preserves each domain result; npm run test:spike-spine-facade runs the full conformance proof',
    },
  ]);
}

async function quarantineLabels(): Promise<void> {
  section(
    'Claim Discipline — What the Labels Mean',
    'These labels are part of the demo on purpose: they prevent a strong spike from being oversold.',
  );

  const rows: ShowcaseRow[] = [
    {
      label: 'R-MUL Forward Rediscovery',
      level: 'math0/quarantine',
      formula: 'carrier-assisted / Tier-0.5 multiplication lane',
      status: 'QUARANTINE',
      note: 'EMERGENCE_CANDIDATE; SELF_TESTED_UNVALIDATED; SPIKE-BRANCH-ONLY; not unquarantined',
    },
    {
      label: 'MUL Definition',
      level: 'math0/candidate',
      formula: 'MUL(P0,P1) := ITERATE(ADD, P0, P1)',
      status: 'QUARANTINE',
      note: 'DEFINITION_CANDIDATE; construct-license only; no rewrite/unfold grant',
    },
    {
      label: 'Law Records',
      level: 'math0/candidate',
      formula: 'example: distributivity-shaped law record',
      status: 'QUARANTINE',
      note: 'LAW_CANDIDATE; record/recognition only; canRewrite=false, canGenerateCandidates=false',
    },
    {
      label: 'POW Definition',
      level: 'math0/candidate',
      formula: 'POW(P0,P1) := ITERATE(MUL, P0, P1)',
      status: 'QUARANTINE',
      note: 'POW_DEFINITION_CANDIDATE; depends on provisional MUL license; tower-ablation required',
    },
    {
      label: 'Division Capture',
      level: 'math0/candidate',
      formula: 'WHILE_FOLD subtraction -> quotient + remainder',
      status: 'QUARANTINE',
      note: 'CONSTRUCTIVE_DIVISION_CANDIDATE; REMAINDER_FELL_OUT; MU_OPERATOR_UNLOCKED; no headline change',
    },
    {
      label: 'Public Claim Boundary',
      level: 'governance',
      formula: 'showcase != unquarantine',
      status: 'BOUNDARY',
      note: 'use as a demo board; cite tests/reports for validation claims',
    },
  ];

  printRows(rows);
}

async function main(): Promise<number> {
  printEcnHero('UNIFIED DEMO: CLASSICAL LOGIC · MATH-0 · GAME THEORY', WIDTH);

  const audienceOk = await audienceDemo();
  const technicalMode = process.argv.includes('--technical') || process.argv.includes('--full');
  if (!technicalMode) {
    banner('UNIFIED DEMO COMPLETE', audienceOk ? 'Three domains. Three live learn-then-reuse demonstrations.' : 'Audience demo encountered a failure.');
    console.log(
      statusBadge(audienceOk ? '[LIVE STORIES 3/3]' : '[DEMO CHECK FAILED]', audienceOk ? 'green' : 'red') +
        (audienceOk
          ? ' Logic, mathematics, and game theory all completed their live demonstrations.'
          : ' One or more audience stories failed. Treat the output above as diagnostic.'),
    );
    return audienceOk ? 0 : 1;
  }

  banner('TECHNICAL APPENDIX', 'Detailed capability rows, evidence labels, and current research boundaries.');

  printUnifiedMap();

  console.log(`\n${strong('WHAT RUNS LIVE', 'cyan')}`);
  console.log('  DOMAIN 1 — Classical logic: rediscovery, reuse, and named theorem closure.');
  console.log('  DOMAIN 2 — Mathematics: equality → algebra → quadratic structure → bounded calculus evidence.');
  console.log('  DOMAIN 3 — Game theory: profiles → reusable rules → exact probability candidate.');
  console.log('  CODA     — One façade routes all three into solved / wall / undecided outcomes.');
  console.log(`\n${strong('HOW TO READ THE BOARD', 'cyan')}`);
  console.log('  DISCOVERED/SOLVED/VERIFIED are live results. CANDIDATE/CAPTURED are bounded spike evidence.');
  console.log(muted('  BOUNDARY/QUARANTINE are successes of honesty: ECN reports where its current tools stop.'));

  banner('DOMAIN 1 OF 3 · CLASSICAL LOGIC', 'From an empty technique library to reusable inference and named theorem closure.');
  await classicalRediscovery();
  await peirceLemNishimura();

  banner('DOMAIN 2 OF 3 · MATHEMATICS', 'One continuous climb; every rung states its evidence strength and boundary.');
  await math0FoundationLadder();
  await mulLawPowDivisionCapture();
  await math0GovernedTower();

  banner('DOMAIN 3 OF 3 · GAME THEORY', 'Finite payoff tables become response, stability, wall, and mixed-support records.');
  gameTheoryLadder();

  banner('CROSS-DOMAIN CODA', 'The same public contract preserves each domain\'s native evidence and typed walls.');
  await sharedSpineProof();
  await folPivot();
  await quarantineLabels();

  banner('UNIFIED DEMO COMPLETE', audienceOk && fatalFailures === 0 ? 'Three domains. One failure-to-reuse pattern. Claim boundaries preserved.' : 'Showcase run encountered a failure.');
  if (audienceOk && fatalFailures === 0) {
    console.log(`${statusBadge('[LIVE PATHS 3/3]', 'green')} Classical logic, math-0, and game theory all produced live evidence.`);
    console.log(`${statusBadge('[SHARED SPINE]', 'cyan')} All three domains were routed through the same solved / wall / undecided contract.`);
    console.log(`${statusBadge('[CLAIMS INTACT]', 'yellow')} Candidate and quarantine evidence remains visibly bounded, not promoted.`);
    console.log('\nFor the deleted-rung assay suites: npm run reproduce');
    return 0;
  }
  console.log(
    `${statusBadge('[DEMO CHECK FAILED]', 'red')} audienceOk=${audienceOk}, technicalFatalFailures=${fatalFailures}. Treat the output above as diagnostic.`,
  );
  return 1;
}

if (require.main === module) {
  main()
    .then(code => process.exit(code))
    .catch(err => {
      console.error(err);
      process.exit(1);
    });
}
