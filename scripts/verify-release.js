#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file));
const json = file => JSON.parse(read(file).toString('utf8'));
const inventory = 'EXPORT_MANIFEST.sha256';
const ignored = new Set(['.git', 'node_modules', 'dist', 'runs', inventory]);

// Compare against files on disk so this also works in a source archive.
function list(folder = '') {
  return fs.readdirSync(path.join(root, folder), {withFileTypes:true}).flatMap(item => {
    const file = path.posix.join(folder, item.name);
    if (ignored.has(file) || item.name === '.DS_Store') return [];
    assert(!item.isSymbolicLink(), 'Unexpected symlink: ' + file);
    return item.isDirectory() ? list(file) : [file];
  });
}
function checkPng(buffer, file) {
  assert.equal(buffer.subarray(0,8).toString('hex'), '89504e470d0a1a0a', file);
  let i = 8;
  while (i + 12 <= buffer.length) {
    const type = buffer.toString('ascii', i+4, i+8);
    assert(!['eXIf','iTXt','tEXt','zTXt'].includes(type), 'Metadata in ' + file);
    i += 12 + buffer.readUInt32BE(i);
    if (type === 'IEND') {
      assert.equal(i, buffer.length, file);
      return;
    }
  }
  throw new Error('Incomplete PNG: ' + file);
}

const files = list().sort();
const expected = read(inventory).toString('utf8').trimEnd().split(/\r?\n/);
assert.equal(files.length, expected.length, 'Unexpected number of files in the release');
for (const [i,file] of files.entries()) {
  const data = read(file);
  const hash = crypto.createHash('sha256').update(data).digest('hex');
  assert.equal(expected[i],hash+'  '+file,'Check release contents at '+file);
  if (file.endsWith('.png')) checkPng(data,file);
}
const pkg = json('package.json');
const lock = json('package-lock.json');
assert.equal(pkg.name,'ecn-universal-core');
assert.equal(pkg.version,'0.1.0');
assert.equal(pkg.license,'Apache-2.0');
for (const item of [lock,lock.packages['']]) {
  assert.equal(item.version,pkg.version);
  assert.equal(item.name,pkg.name);
}
assert.equal(lock.packages[''].license,pkg.license);
// Check the official bytes independently of the package's generated inventory.
// https://www.apache.org/licenses/LICENSE-2.0.txt
assert.equal(crypto.createHash('sha256').update(read('LICENSE')).digest('hex'),
  'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  'LICENSE must match the official Apache License 2.0 text');
assert.match(read('NOTICE').toString(), /Abhishek Srivastava/);
const citation = read('CITATION.cff').toString();
for (const field of ['version','license']) assert(citation.includes('\n'+field+': "'+pkg[field]+'"'));
assert(citation.includes('\ntitle: "ASECN Universal Core"'));
assert(read('NOTICE').toString().startsWith('ASECN Universal Core\n'));
const trial = json('demo/active_evidence.json');
assert.equal(json('demo/vl6b_procedure_library_freeze.json').procedures.length,31);
assert.deepEqual(trial.arms.map(a=>a.counts.exact),[96,48,72,48,72,96]);
assert.equal(trial.withoutConflicts.counts.exact,48);
assert.equal(trial.earlier[0].cost.looks,0);
assert.equal(trial.earlier[0].counts.exact,192);
assert.deepEqual(json('demo/view_choice.json').arms.map(a=>a.counts.exact),[192,64,64,64]);
assert.deepEqual(json('demo/one-answer.json').map(r=>r.exact),[64,64]);
const goa = json('demo/pixel_reading_results.json').primaryEvaluations.find(r=>r.sceneId==='dev5_real_beach_can_pair');
assert.equal(goa.result.chosenAction,'refocus_other_frame');
assert.equal(goa.result.status,'UNRESOLVED-OCR-UNREADABLE');
assert.equal(goa.result.answeredText,null);
assert(json('demo/complementary_focus_results.json').allEvaluatorChecksMatched);
assert.equal(json('demo/vl6a/vl5/vl5_procedure_library_freeze.json').procedures.length,26);
const study = json('demo/forecast/study.json');
const report = json('demo/forecast/report.json');
const evaluation = json('demo/forecast/evaluation.json');
const replay = read('demo/forecast.html').toString();
function embedded(id) {
  const start = '<script id="' + id + '" type="application/json">';
  const i = replay.indexOf(start);
  assert(i >= 0, 'Missing embedded ' + id);
  return JSON.parse(replay.slice(i + start.length, replay.indexOf('</script>', i)));
}
assert.deepEqual(embedded('model'), study.full.model);
assert.deepEqual(json('demo/forecast/pair-model.json'), study.full.model);
const examples = embedded('examples');
for (const [key,name] of [['lists','sizes-1-0'],['columns','columns-1']]) {
  const row = report.find(r => r.name === name && r.mode === 'learned');
  assert.deepEqual(examples[key],row.questions[0].review);
}
assert.deepEqual(evaluation.counts,evaluation.lookup);
assert.equal(evaluation.counts.reduce((n,r) => n + r.possible + r.impossible,0),87380);
assert(evaluation.counts.every(r => r.misses === 0 && r.falseWarnings === 0));
assert.equal(report.length + json('demo/forecast/switch-report.json').length,155);
console.log(files.length + ' files verified. Package, attribution, PNGs and recorded results checked.');
