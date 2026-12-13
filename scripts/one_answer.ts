/** Reproduce the two VL3 lessons shown in demo/one-answer.html. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ProcedureLibrary, executeAcquiredProcedureById } from '../src/learning/procedureInterpreter';
import { ProcedureLearner } from '../src/learning/procedureLearner';
import { ProcedureLibraryFreeze } from '../src/learning/procedureTypes';
import { createVisualV3PrimitiveRegistry, evaluateBooleanOutput } from '../src/vision/learning/visualPrimitives';
import { runVisualCurriculumVl3Demo } from './visual_curriculum_vl3_demo';

type Point = [number,number];
function example(square: Point | null, ring: Point | null) {
  const pixels = new Uint8Array(121).fill(234);
  if (square) for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    pixels[(square[1] + j) * 11 + square[0] + i] = 24;
  }
  if (ring) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    if (i !== 1 || j !== 1) pixels[(ring[1] + j) * 11 + ring[0] + i] = 45;
  }
  return {
    observation: {width:11, height:11, pixels},
    x: !!(square && ring && square[0]+1 < ring[0]),
    y: !!(square && ring && square[1]+1 < ring[1]),
  };
}

async function main() {
  fs.mkdirSync('runs', {recursive:true});
  const out = fs.mkdtempSync(path.resolve('runs','lesson-'));
  const source = await runVisualCurriculumVl3Demo(path.join(out,'vl3'));
  const freeze: ProcedureLibraryFreeze = JSON.parse(fs.readFileSync(source.libraryFreezePath,'utf8'));
  const reg = createVisualV3PrimitiveRegistry();
  const center: Point = [4,4];
  const common = [
    example(center,[0,0]),example(center,[4,0]),example(center,[0,4]),
    example(center,[8,8]),example([0,0],null),example(null,center),
  ];
  const teaching = [...common,example(center,[8,0])];
  assert(common.every(row => row.x === row.y) && teaching[6].x !== teaching[6].y);
  const positions = Array.from({length:9}, (_,i): Point => [4*(i%3), 4*Math.floor(i/3)]);
  const layouts = positions.filter((_,i) => i !== 4)
    .flatMap(a => positions.filter(b => a !== b).map(b => example(a,b)));
  const results = (['x','y'] as const).map(axis => {
    // Restore identical prerequisites. Hold back the original relation classifier.
    const lib = new ProcedureLibrary(reg.domainId, reg.floorVersion);
    lib.importFreeze({...freeze, procedures:freeze.procedures.slice(0,12), nextId:13}, reg);
    const learning = new ProcedureLearner(reg,lib).learnProcedure({
      lessonId:'T',procedureName:'q',idPrefix:'TEST',params:[{name:'img',type:'image'}],
      targetReturnType:'bool',evaluateOutput:evaluateBooleanOutput,
      trainingExamples:teaching.map((row,i) => ({
        id:'t'+i,observation:row.observation,query:null,expected:row[axis],
      })),
    });
    const proc = learning.procedure;
    if (!proc) throw new Error(learning.status);
    const predict = (row: ReturnType<typeof example>) => {
      const r = executeAcquiredProcedureById(proc.id, {observation:row.observation,query:null},lib,reg);
      if (!r.ok) throw new Error(r.errorCode);
      return r.value;
    };
    const exact = layouts.filter(row => predict(row) === row[axis]).length;
    assert.equal(exact,64);
    return { seventhAnswer:teaching[6][axis], body:proc.prettyBody, exact, total:layouts.length,
      examplePrediction:predict(example([8,0],[0,8])) };
  });
  console.log(results);
  fs.writeFileSync(path.join(out,'one-answer.json'),JSON.stringify(results,null,2)+'\n',{flag:'wx'});
  console.log('Saved in',out);
}
main().catch(err => {console.error(err);process.exitCode=1;});
