'use strict';
// Repeat the two lessons from one_answer.ts with controlled access to one prerequisite.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('ts-node/register/transpile-only');
const { ProcedureLibrary, executeAcquiredProcedureById } = require('../src/learning/procedureInterpreter');
const { ProcedureLearner } = require('../src/learning/procedureLearner');
const { createVisualV3PrimitiveRegistry, evaluateBooleanOutput } = require('../src/vision/learning/visualPrimitives');
const { runVisualCurriculumVl3Demo } = require('./visual_curriculum_vl3_demo');
const current = require('../demo/vl6b_procedure_library_freeze.json');
const demo = require('../demo/one-answer.json');
const registry = createVisualV3PrimitiveRegistry();
const comparison = 'VL3_ABOVE_11';

// A solid 2x2 square and a hollow 3x3 square on an 11x11 canvas.
function row(s, r) {
  const pixels = new Uint8Array(121).fill(234);
  if (s) for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) pixels[(s[1]+y)*11+s[0]+x] = 24;
  if (r) for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) {
    if (x !== 1 || y !== 1) pixels[(r[1]+y)*11+r[0]+x] = 45;
  }
  return { observation: { width: 11, height: 11, pixels },
    x: !!(s && r && s[0]+1 < r[0]), y: !!(s && r && s[1]+1 < r[1]) };
}

const m = [4,4];
const train = [row(m,[0,0]), row(m,[4,0]), row(m,[0,4]), row(m,[8,8]),
  row([0,0],null), row(null,m), row(m,[8,0])];
assert.deepEqual(train.map(z => z.x === z.y), [true,true,true,true,true,true,false]);
const points = Array.from({length:9}, (_,i) => [4*(i%3),4*Math.floor(i/3)]);
const test = points.filter((_,i) => i !== 4).flatMap(s => points.filter(r => s !== r).map(r => row(s,r)));

function trial(baseline, setting, axis) {
  const lib = new ProcedureLibrary(registry.domainId, registry.floorVersion);
  lib.importFreeze(structuredClone(baseline), registry);
  if (setting !== 'active') assert(lib.setLifecycleState(comparison, 'dormant'));
  if (setting === 'restored') assert(lib.setLifecycleState(comparison, 'active'));
  const result = new ProcedureLearner(registry, lib).learnProcedure({
    lessonId: 'T', procedureName: 'q', idPrefix: 'TEST', params: [{name:'img', type:'image'}],
    targetReturnType: 'bool', evaluateOutput: evaluateBooleanOutput,
    trainingExamples: train.map((t,i) => ({id:'t'+i, observation:t.observation, query:null, expected:t[axis]})),
  });
  const p = result.procedure;
  assert(p, result.status);
  function predict(t) {
    const v = executeAcquiredProcedureById(p.id, {observation:t.observation, query:null}, lib, registry);
    assert(v.ok, v.errorCode);
    assert.equal(typeof v.value, 'boolean');
    return v.value;
  }
  const teaching = train.filter(t => predict(t) === t[axis]).length;
  const confusion = {yesCorrect:0, noCorrect:0, falseYes:0, falseNo:0};
  for (const t of test) {
    confusion[predict(t) ? (t[axis] ? 'yesCorrect' : 'falseYes') : (t[axis] ? 'falseNo' : 'noCorrect')]++;
  }
  const check = row([4,0],[4,8]);
  return {setting, axis, status:result.status, teaching, teachingTotal:train.length,
    exact:confusion.yesCorrect + confusion.noCorrect, evaluated:test.length, confusion,
    alignedSquareAboveRing:{expected:check[axis], predicted:predict(check)},
    candidates:result.candidatesEvaluated, body:p.prettyBody, diagnosis:result.diagnosis};
}

async function main() {
  fs.mkdirSync('runs', {recursive:true});
  const out = fs.mkdtempSync(path.resolve('runs','dormancy-'));
  const source = await runVisualCurriculumVl3Demo(path.join(out, 'vl3'));
  const saved = JSON.parse(fs.readFileSync(source.libraryFreezePath, 'utf8'));
  const baseline = {...saved, procedures:saved.procedures.slice(0,12), nextId:13};
  assert.equal(baseline.procedures.length, 12);
  for (const [i,p] of baseline.procedures.entries()) {
    assert.equal(p.id, current.procedures[i].id);
    assert.deepEqual(p.body, current.procedures[i].body);
  }
  const callers = id => current.procedures.filter(p => p.dependencyIds.includes(id)).map(p => p.id);
  const directUsers = callers(comparison);
  const leftUsers = callers('VL3_LEFT_OF_10');
  const runs = ['active','dormant','restored'].flatMap(setting =>
    ['x','y'].map(axis => trial(baseline, setting, axis)));
  const file = path.join(out, 'results.json');
  fs.writeFileSync(file, JSON.stringify({comparison, directUsers, leftUsers, runs}, null, 2)+'\n', {flag:'wx'});
  console.log('Direct callers in the saved library: left of = %d, above = %d', leftUsers.length, directUsers.length);
  console.table(runs.map(r => ({
    above:r.setting, question:r.axis === 'x' ? 'left of' : 'above',
    teaching:r.teaching+'/'+r.teachingTotal, layouts:r.exact+'/'+r.evaluated,
    candidates:r.candidates, falseYes:r.confusion.falseYes, falseNo:r.confusion.falseNo,
  })));
  console.log('Saved', file);
  // Check the measured results only after all six searches finish.
  assert.deepEqual([leftUsers.length, directUsers.length], [3,0]);
  assert(runs.every(r => r.teaching === 7 && r.evaluated === 64));
  assert.deepEqual(runs.map(r => r.exact), [64,64,64,40,64,64]);
  for (const r of runs.filter(r => r.setting !== 'dormant')) {
    assert.equal(r.body, demo.find(t => t.seventhAnswer === train[6][r.axis]).body);
  }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
