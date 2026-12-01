/**
 * Public-demo presentation contract.
 *
 * This does not re-test the domain engines. Their own suites do that. It pins
 * the causal story a non-specialist must be able to see in the default demo:
 * fixed rulebook stops, ECN grows a checked method, fresh task reuses it.
 */

import { execFileSync, spawnSync } from 'child_process';
import * as path from 'path';

const root = path.resolve(__dirname, '..');
const tsNodeBin = path.join(root, 'node_modules', 'ts-node', 'dist', 'bin.js');
const runnerFile = path.join(root, 'src', 'run', 'showcase_runner.ts');
const output = execFileSync(process.execPath, [
  tsNodeBin,
  '--compiler-options',
  '{"module":"CommonJS"}',
  runnerFile,
], {
  cwd: root,
  encoding: 'utf8',
  env: {
    ...process.env,
    NO_COLOR: '1',
    TS_NODE_PREFER_TS_EXTS: 'true',
  },
});

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean): void {
  if (condition) {
    passed++;
    console.log('PASS ' + name);
  } else {
    failed++;
    console.error('FAIL ' + name);
  }
}

check('opens with the solver-versus-ECN distinction',
  output.includes('FIRST: A NORMAL SOLVER VS ECN'));
check('states the decisive rulebook-growth distinction',
  output.includes('whether the rulebook can grow'));
check('shows the learning-disabled stop',
  output.includes('LEARNING SWITCHED OFF'));
check('explains that solvers act as examiners rather than method suppliers',
  output.includes('They act like the examiner checking a proposed method. They do not supply the method.'));
check('logic visibly grows its rulebook from zero to one',
  output.includes('Rulebook 0 → 1.'));
check('logic reuses the method without adding a second rule',
  output.includes('No second rule was added: rulebook remains 1.'));
check('math distinguishes learning a procedure from returning a value',
  output.includes('this run adds and reuses a symbolic procedure'));
check('game theory uses a genuinely different held-out table',
  output.includes('reused on a different three-action game'));
check('all three causal stories complete live',
  output.includes('[LIVE STORIES 3/3]'));
check('default output keeps the research appendix out of the student path',
  !output.includes("Peirce's Law") && !output.includes('Difference-Quotient Limit Witness'));
check('default output points advanced readers to the technical mode',
  output.includes('npm run demo:unified -- --technical'));
check('scope remains honest',
  output.includes('research proof of concept, not a general-purpose reasoner'));

// Negative controls: injected audience failure must fail exit status & suppress all-success summaries in BOTH modes
const failAud = spawnSync(
  process.execPath,
  [tsNodeBin, '--compiler-options', '{"module":"CommonJS"}', runnerFile],
  {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', TS_NODE_PREFER_TS_EXTS: 'true', ECN_SHOWCASE_TEST_FAIL_GT: '1' },
  },
);
const failAudOut = (failAud.stdout ?? '') + (failAud.stderr ?? '');
check(
  'negative control (audience mode): injected failure exits nonzero and suppresses all-success summaries',
  failAud.status !== 0 &&
    failAudOut.includes('[DEMO CHECK FAILED]') &&
    !failAudOut.includes('[LIVE STORIES 3/3]') &&
    !failAudOut.includes('one survivor from a rule search'),
);

const failTech = spawnSync(
  process.execPath,
  [tsNodeBin, '--compiler-options', '{"module":"CommonJS"}', runnerFile, '--technical'],
  {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', TS_NODE_PREFER_TS_EXTS: 'true', ECN_SHOWCASE_TEST_FAIL_GT: '1' },
  },
);
const failTechOut = (failTech.stdout ?? '') + (failTech.stderr ?? '');
check(
  'negative control (--technical mode): injected audience failure exits nonzero and suppresses LIVE PATHS 3/3',
  failTech.status !== 0 &&
    failTechOut.includes('[DEMO CHECK FAILED]') &&
    !failTechOut.includes('[LIVE PATHS 3/3]') &&
    !failTechOut.includes('one survivor from a rule search'),
);

console.log('');
console.log('Unified demo audience contract: ' + passed + '/' + (passed + failed));
if (failed > 0) process.exit(1);

