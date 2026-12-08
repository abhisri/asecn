#!/usr/bin/env node
'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TS_NODE_BIN = path.join(ROOT, 'node_modules', 'ts-node', 'dist', 'bin.js');

const SUITES = [
  {
    id: 'stage1',
    name: 'OI-117 Stage 1 — Signed-Rung Ablation (expect 14 passed, 0 failed)',
    file: 'tests/concept_ladder_ablation_signed.ts',
  },
  {
    id: 'stage2',
    name: 'OI-117 Stage 2 — Full-Loop Composition + Cross-Domain Reuse (expect 39 passed, 0 failed)',
    file: 'tests/r1r2_full_loop_poc.ts',
  },
  {
    id: 'scorer-token',
    name: 'OI-116 — Scorer-Token Governance Controls (expect 7 passed, 0 failed)',
    file: 'tests/oi116_scorer_token_controls.test.ts',
  },
];

const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const selectedId = onlyArg ? onlyArg.slice('--only='.length) : null;
const toRun = selectedId ? SUITES.filter((s) => s.id === selectedId) : SUITES;

if (toRun.length === 0) {
  console.error(`Unknown suite "${selectedId}". Valid values: ${SUITES.map((s) => s.id).join(', ')}`);
  process.exit(1);
}

const results = [];
const t0 = Date.now();

for (const suite of toRun) {
  console.log(`\n========================================================================`);
  console.log(`RUN: ${suite.name}`);
  console.log(`FILE: ${suite.file}`);
  console.log(`========================================================================\n`);

  const start = Date.now();
  const proc = spawnSync(
    process.execPath,
    [TS_NODE_BIN, '--compiler-options', '{"module":"CommonJS"}', suite.file],
    {
      cwd: ROOT,
      env: { ...process.env, TS_NODE_PREFER_TS_EXTS: 'true' },
      stdio: 'inherit',
    },
  );
  const elapsedMs = Date.now() - start;
  const ok = proc.status === 0;
  results.push({ suite, ok, status: proc.status, elapsedMs });
  if (!ok) {
    console.error(`\nFAILED: ${suite.id} exited with code ${proc.status}`);
    process.exit(proc.status || 1);
  }
}

const totalSec = ((Date.now() - t0) / 1000).toFixed(2);
console.log(`\n========================================================================`);
console.log(`REPRODUCE SUMMARY — ALL ${results.length}/${results.length} SUITES PASSED (${totalSec}s)`);
for (const r of results) {
  console.log(`  PASS  ${r.suite.id} (${(r.elapsedMs / 1000).toFixed(2)}s) — ${r.suite.file}`);
}
console.log(`========================================================================`);
