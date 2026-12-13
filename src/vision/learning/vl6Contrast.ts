/** Train on the original reading task alone, starting from the VL5 library. */
import { ProcedureLibrary } from '../../learning/procedureInterpreter';
import { ProcedureLibraryFreeze } from '../../learning/procedureTypes';
import { acceptedParent, contrastWork, ContrastOptions, learnWithContrast } from '../../learning/contrastLesson';
import {
  ACTIONS,
  Action,
  loadViewLibrary,
  projectExterior,
  readOnce,
  viewRegistry,
} from './vl6ViewChoice';
import { Exercise, practicePairs, scoreReading } from './vl6ViewCurriculum';

export function trainViewFromReadings(library: ProcedureLibrary, rows: Exercise[] = practicePairs(), options: ContrastOptions | boolean = {}) {
  if (library.getAllProcedures().length !== 26) throw new Error('Start from the VL5 reader');
  const trials = rows.map(() => new Map<Action, boolean>());
  let readerSteps = 0,
    readerCalls = 0,
    projectionSteps = 0,
    projectionPixels = 0;
  const outcome = learnWithContrast(viewRegistry, library, {
    lessonId: 'exterior',
    procedureName: 'select',
    idPrefix: 'SELECT',
    params: [
      { name: 'a', type: 'list<coord>' },
      { name: 'b', type: 'list<coord>' },
    ],
    targetReturnType: 'view',
    trainingExamples: rows.map(({ input }, i) => {
      const e = projectExterior(input, library);
      if (!e.ok) throw new Error(e.error);
      projectionSteps += e.steps;
      projectionPixels += e.scanned;
      return { id: String(i), observation: e.dark, query: e.light, expected: i };
    }),
    evaluateOutput(actual, index, ok) {
      // No list of correct actions. Grade an attempted action against the
      // original string, caching the frozen reader's answer for this row.
      const action = actual as Action;
      if (ok && ACTIONS.includes(action) && !trials[index].has(action)) {
        const { input, expected } = rows[index];
        const read = readOnce(input, library, action);
        readerCalls += read.readerCalls;
        readerSteps += read.readerSteps;
        trials[index].set(action, scoreReading(read, expected) === 'exact');
      }
      const exactMatch = ok && trials[index].get(action) === true;
      return {
        exactMatch,
        score: Number(exactMatch),
        failureTags: exactMatch ? [] : ['view_miss'],
        summary: exactMatch ? 'Exact read' : 'No exact read',
      };
    },
  }, undefined, typeof options === 'boolean' ? { reconsider: options } : options);
  const { candidates, executions } = contrastWork(outcome);
  const cost = {
    candidates,
    executions,
    readerSteps,
    readerCalls,
    projectionSteps,
    projectionPixels,
  };
  return { outcome, cost };
}

// Only change the proposal. The observed picture and the teacher's original
// target string stay fixed. Stop before the exterior becomes empty.
export function* expandProposals(rows: Exercise[], indices: number[]) {
  for (let step = 1; ; step++) {
    let any = false;
    for (const index of indices) {
      const {
        input: { image, proposal: b },
        expected,
        id,
      } = rows[index];
      const proposal = {
        minX: Math.max(0, b.minX - step),
        maxX: Math.min(image.width - 1, b.maxX + step),
        minY: Math.max(0, b.minY - step),
        maxY: Math.min(image.height - 1, b.maxY + step),
      };
      if (
        !proposal.minX &&
        !proposal.minY &&
        proposal.maxX === image.width - 1 &&
        proposal.maxY === image.height - 1
      )
        continue;
      any = true;
      yield { source: index, step, row: { id: id + '+' + step, expected, input: { image, proposal } } };
    }
    if (!any) return;
  }
}

function challenge(rows: Exercise[], indices: number[], lib: ProcedureLibrary, selector: string) {
  const cost = {
    probes: 0,
    readerCalls: 0,
    readerSteps: 0,
    maskSteps: 0,
    policySteps: 0,
    projectionPixels: 0,
  };
  for (const { source, step, row } of expandProposals(rows, indices)) {
    const prediction = readOnce(row.input, lib, 'learned', selector);
    cost.probes++;
    cost.maskSteps += prediction.maskSteps;
    cost.policySteps += prediction.policySteps;
    cost.projectionPixels += prediction.projectionPixels;
    cost.readerCalls += prediction.readerCalls;
    cost.readerSteps += prediction.readerSteps;
    if (!prediction.action) throw new Error('No decision: ' + prediction.error);
    const result = scoreReading(prediction, row.expected);
    if (result === 'exact') continue;
    for (const action of ACTIONS) {
      if (prediction.action === action) continue;
      const other = readOnce(row.input, lib, action);
      cost.readerCalls += other.readerCalls;
      cost.readerSteps += other.readerSteps;
      if (scoreReading(other, row.expected) === 'exact') {
        return {
          cost,
          row,
          failure: {
            source,
            step,
            proposal: row.input.proposal,
            exterior: prediction.exterior,
            predicted: prediction.action,
            result,
            alternative: action,
          },
        };
      }
    }
  }
  return { cost };
}

/** Retrain on the original task plus one counterexample at a time.
 * No snapshots from later lessons and no evaluation scenes are needed. */
export function learnFromViewErrors(seed: ProcedureLibraryFreeze, maxAdditions = 6, options: ContrastOptions | boolean = {}) {
  if (!Number.isSafeInteger(maxAdditions) || maxAdditions < 0) throw new Error('Invalid retry limit');
  const original = practicePairs();
  const practice = original.slice();
  const rounds = [];
  let firstSnapshot: ProcedureLibraryFreeze | undefined;
  for (let iteration = 0; ; iteration++) {
    const library = loadViewLibrary(seed);
    const trained = trainViewFromReadings(library, practice, options);
    const { outcome } = trained;
    const selector = acceptedParent(outcome);
    if (iteration === 0 && outcome.accepted) firstSnapshot = library.exportFreeze();
    const indices = (outcome.exercise?.rows ?? []).map((r) => r.index).filter((i) => i < original.length);
    const probe =
      outcome.accepted && selector && indices.length
        ? challenge(original, indices, library, selector.id)
        : undefined;
    rounds.push({
      iteration,
      teaching: practice.length,
      ...trained,
      probes: probe?.cost,
      counterexample: probe?.failure,
    });
    if (!outcome.accepted || !selector) return { rounds, status: 'unsolved' as const };
    if (!probe?.row)
      return {
        rounds,
        status: 'solved' as const,
        firstSnapshot: firstSnapshot!,
        snapshot: library.exportFreeze(),
      };
    if (iteration === maxAdditions) return { rounds, status: 'limit' as const };
    practice.push(probe.row);
  }
}
