import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { OccupiedOutputDirError } from '../scripts/visual_curriculum_demo';
import { runEvidenceDemo } from '../scripts/visual_curriculum_vl6b_demo';
import { readOnce, viewRegistry } from '../src/vision/learning/vl6ViewChoice';
import { diagnosticViews, scoreReading } from '../src/vision/learning/vl6ViewCurriculum';
import {
  Observer, POLICY, columnX, decide, evidenceRegistry, loadEvidenceLibrary, readWithEvidence, sourceFor,
} from '../src/vision/learning/vl6ActiveEvidence';
import { shiftedProbe, transferScenes } from '../src/vision/learning/vl6EvidenceCurriculum';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ecn-vl6b-'));
let passed = 0;
function check(title: string, fn: () => void) {
  fn();
  console.log('PASS', title);
  passed++;
}

try {
  const i = process.argv.indexOf('--reader');
  const {report, html, freeze} = runEvidenceDemo(tmp, i < 0 ? undefined : process.argv[i+1]);
  const {lesson, arms, diagnostics, earlier, locationAblation} = report;
  const snapshot = JSON.parse(fs.readFileSync(freeze, 'utf8'));
  const library = loadEvidenceLibrary(snapshot);
  const [letter, background] = diagnosticViews().slice(-2);
  const grid = transferScenes();

  check('Reload 28 prior bodies and three new procedures with the same operations', () => {
    assert.equal(library.getActiveProcedures().length, 31);
    assert.equal(evidenceRegistry.operations, viewRegistry.operations);
    assert.equal(evidenceRegistry.operations.length, 43);
    assert.equal(evidenceRegistry.constants.length, viewRegistry.constants.length + 3);
    assert.deepEqual(lesson.where.procedure!.dependencyIds, ['VL3_LEFT_OF_10']);
    const edited = JSON.parse(fs.readFileSync(freeze, 'utf8'));
    edited.procedures[27].body = edited.procedures[0].body;
    assert.throws(() => loadEvidenceLibrary(edited), /28 active VL6a/);
  });

  check('No exterior solution and four genuine conflicts with one separating column each', () => {
    assert.equal(lesson.initial.status,'NO_VALID_CANDIDATE');
    assert.equal(lesson.practice.length,17);
    assert(lesson.practice.every(p => p.trials.length === 3 && p.allowed.length > 0));
    assert(lesson.practice.some(p => p.allowed.length > 1));
    const conflicts = lesson.groups.filter(g => g.conflict);
    assert.equal(conflicts.length,4);
    for (const g of conflicts) {
      const [a,b] = g.inputs.map(id => lesson.practice.find(p => p.id === id)!);
      assert(!a.allowed.some(x => b.allowed.includes(x)));
      assert.equal(g.probes.filter(p => p.separates).length,1);
      for (const p of g.probes.filter(p => !p.separates)) {
        assert.deepEqual(p.results[0].evidence, p.results[1].evidence);
      }
    }
    assert(!lesson.practice.some(p => [letter.id,background.id].includes(p.id)));
  });

  check('A different experience changes requests, keeping the same distinct gate inputs', () => {
    assert.equal(lesson.ask.procedure!.validationScope.totalExamples,lesson.groups.length);
    assert.equal(lesson.withoutConflicts.procedure!.validationScope.totalExamples,lesson.groups.length);
    assert.equal(report.withoutConflicts.cost.looks,0);
    assert.equal(report.withoutConflicts.counts.exact,48);
    assert.equal(arms[0].cost.looks,96);
  });

  check('Identical initial I L observations, opposite actions after six extra pixels each', () => {
    const [a,b] = [letter,background].map(x => new Observer(library,sourceFor(x.input)));
    assert.deepEqual(a.initial,b.initial);
    const pair = diagnostics.map(d => d.results.filter(r => [letter.id,background.id].includes(r.id)));
    assert.equal(pair[1].filter(r => r.outcome==='exact').length,1);
    assert.deepEqual(pair[0].map(r => r.decision.action),['keep','invert']);
    for (const {decision,reading,outcome} of pair[0]) {
      assert.equal(decision.column,'left');
      assert.equal(decision.exteriorPixels,18);
      assert.equal(decision.extraPixels,6);
      assert.equal(reading?.readerCalls,1);
      assert.equal(outcome,'exact');
    }
    assert.throws(() => { a.look('left'); a.look('right'); }, /Only one/);
  });

  check('Before committing, physical source reads stay outside the crop except one selected column', () => {
    for (const row of [...grid,letter,background]) {
      const source = sourceFor(row.input), b = source.proposal;
      const reads: number[] = [];
      const t = decide({...source, at(x,y) {
        reads.push(y*source.width+x);
        return source.at(x,y);
      }},library,'adaptive');
      assert(t.column);
      const seen: number[] = [];
      for(let y=0;y<source.height;y++) for(let x=0;x<source.width;x++) {
        if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) seen.push(y*source.width+x);
      }
      for(let y=b.minY;y<=b.maxY;y++) seen.push(y*source.width+columnX(b,t.column));
      assert.deepEqual(reads,seen);
      assert.equal(seen.length,t.exteriorPixels+t.extraPixels);
    }
  });

  check('Equal pixel cost for selective and fixed locations on mirrored development pairs', () => {
    assert.deepEqual(arms.map(a => a.counts.exact),[96,48,72,48,72,96]);
    assert.deepEqual(arms.map(a => a.cost.extraPixels),[544,0,544,544,544,544]);
    for(const arm of arms) {
      assert.equal(arm.cost.readerCalls,grid.length);
      assert.equal(arm.counts.error,0);
    }
    assert.equal(arms[0].results.filter(r => r.decision.column==='right').length,48);
    assert.equal(arms[0].results.filter(r => r.decision.column==='left').length,48);
  });

  check('Earlier 192 decisions survive with zero extra looks', () => {
    assert.equal(earlier[0].cost.looks,0);
    assert.equal(earlier[0].counts.exact,192);
    assert.equal(earlier[2].cost.looks,192);
    assert.deepEqual(earlier[0].results.map(r=>r.reading),earlier[1].results.map(r=>r.reading));
    const src = sourceFor(letter.input);
    const skip = decide({...src, at(x,y) {
      assert(x < src.proposal.minX);
      return 255;
    }},library,'adaptive');
    assert.equal(skip.column,null);
    assert.equal(skip.extraPixels,0);
    assert.equal(skip.action,'crop');
  });

  check('Disable and restore location, stop at the failed step with no compensating reader', () => {
    for (const [j, r] of locationAblation.disabled.results.entries()) {
      if (diagnostics[0].results[j].decision.column === null) {
        assert.deepEqual(r, diagnostics[0].results[j]);
      } else {
        assert.equal(r.decision.error,'MISSING_OR_INACTIVE_DEPENDENCY');
        assert.equal(r.decision.extraPixels,0);
        assert.equal(r.reading,null);
      }
    }
    assert.deepEqual(locationAblation.restored, arms[0]);
    for (const id of ['VL1_MASK_1',POLICY.ask,'VL3_LEFT_OF_10',POLICY.decide]) {
      const copy = loadEvidenceLibrary(snapshot);
      copy.setLifecycleState(id,'disabled');
      const r = readWithEvidence(letter.input,copy,'adaptive');
      assert.equal(r.decision.error,'MISSING_OR_INACTIVE_DEPENDENCY');
      assert.equal(r.decision.extraPixels,id===POLICY.decide ? 6 : 0);
      assert.equal(r.decision.exteriorPixels,18);
      assert.equal(r.reading,null);
    }
  });

  check('Moving the light I one pixel defeats the learned policy while inversion still works', () => {
    const shifted = shiftedProbe();
    const first = readWithEvidence(letter.input,library,'adaptive');
    const other = readWithEvidence(shifted.input,library,'adaptive');
    assert.deepEqual(first.decision,other.decision);
    assert.equal(scoreReading(other.reading!,shifted.expected),'wrong');
    assert.equal(scoreReading(readOnce(shifted.input,library,'invert'),shifted.expected),'exact');
    assert.deepEqual(diagnostics[0].counts,{exact:3,wrong:2,stopped:2,error:0,uncertain:1});
  });

  check('Replay is offline and output directories cannot be overwritten', () => {
    const source = fs.readFileSync(html,'utf8');
    assert(source.includes('One more look'));
    assert(!/https?:\/\/|<script/i.test(source));
    assert.throws(() => runEvidenceDemo(tmp),OccupiedOutputDirError);
  });
  console.log(`VL6b: ${passed}/${passed} checks passed`);
} finally {
  fs.rmSync(tmp,{recursive:true,force:true});
}
