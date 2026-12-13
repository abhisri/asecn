#!/usr/bin/env node
'use strict';
// Run grading in a separate process after the attempts are on disk.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.dirname(__dirname);
const source = process.argv[2] || 'demo';
const runs = path.join(root, 'runs');
fs.mkdirSync(runs, { recursive: true });
const out = path.join(runs, 'forecast-' + Date.now() + '-' + process.pid);
console.log('Saving models, attempts and grades in', out);
for (const args of [
  ['scripts/asecn_forecast.ts', 'train'],
  ['scripts/asecn_forecast.ts', 'fit'],
  ['scripts/grade_forecast.ts'],
]) {
  const run = spawnSync(process.execPath, ['scripts/run.js', ...args, source, out],
    { cwd: root, stdio: 'inherit' });
  if (run.error) throw run.error;
  if (run.status !== 0) process.exit(run.status ?? 1);
}
console.log('Finished. Open', path.join(out, 'report.json'));
