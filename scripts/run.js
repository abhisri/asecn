#!/usr/bin/env node
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TS_NODE_BIN = path.join(ROOT, 'node_modules', 'ts-node', 'dist', 'bin.js');
const target = process.argv[2];
if (!target) {
  console.error('Usage: node scripts/run.js <file.ts>');
  process.exit(2);
}
const proc = spawnSync(
  process.execPath,
  [TS_NODE_BIN, '--compiler-options', '{"module":"CommonJS"}', target, ...process.argv.slice(3)],
  { cwd: ROOT, env: { ...process.env, TS_NODE_PREFER_TS_EXTS: 'true' }, stdio: 'inherit' },
);
process.exit(proc.status ?? 1);
