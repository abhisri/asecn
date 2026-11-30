// Release packaging verification; no solver or network calls.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.resolve(__dirname, '..');
let count = 0;
for (const line of fs.readFileSync(path.join(root, 'EXPORT_MANIFEST.sha256'), 'utf8').trim().split(/\r?\n/)) {
  const m = /^([0-9a-f]{64})  (.+)$/.exec(line);
  if (!m || m[2].split('/').includes('..') || path.isAbsolute(m[2])) throw Error('Invalid manifest entry');
  const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, m[2]))).digest('hex');
  if (actual !== m[1]) throw Error('Hash mismatch: ' + m[2]);
  count++;
}
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
for (const field of ['name', 'version']) {
  if (lock[field] !== pkg[field] || lock.packages[''][field] !== pkg[field]) throw Error('Lockfile identity mismatch: ' + field);
}
if (lock.packages[''].license !== pkg.license) throw Error('Lockfile license mismatch');
console.log('Release manifest: ' + count + ' files verified; package identity and license consistent.');
