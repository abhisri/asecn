/** Compare existing helper bodies in one fixed, previously unsuccessful parent.
 * The caller owns the scratch library and publishes it only on complete success.
 */
import { buildOpMap, executeProcedure, ProcedureLibrary } from './procedureInterpreter';
import type { EvaluatedCandidate, LearningOutcome, LessonSynthesisRequest } from './procedureLearner';
import type { AcquiredProcedure, PrimitiveRegistry } from './procedureTypes';

interface Trial {
  index: number;
  passMask: string;
  repaired: number[];
  regressed: number[];
  errors: number[];
  callsOn: number[];
}

export interface Reconsideration {
  stop: 'complete' | 'TIMEOUT' | 'SEARCH_EXHAUSTED';
  candidates: number;
  executions: number;
  steps: number;
  trials: Trial[];
  /** All perfect bindings in the original order, including executable bodies. */
  survivors: { index: number; helper: AcquiredProcedure }[];
  procedure?: AcquiredProcedure;
}

export function reconsider<O, Q, T>(
  registry: PrimitiveRegistry,
  trial: ProcedureLibrary,
  task: LessonSynthesisRequest<O, Q, T>,
  helper: LearningOutcome,
  retry: LearningOutcome,
  parent: EvaluatedCandidate,
  left: number,
  deadline: number,
): Reconsideration {
  const original = helper.procedure;
  const before = parent.passMask;
  if (!original || !parent.dependencies.includes(original.id) || before?.length !== task.trainingExamples.length)
    throw new Error('Missing parent evidence for reconsideration');
  const start = Date.now();
  const opMap = buildOpMap(registry);
  const sweep: Reconsideration = {
    stop: 'complete', candidates: 0, executions: 0, steps: 0, trials: [], survivors: [],
  };
  for (const [index, alt] of helper.alternatives.entries()) {
    if (Date.now() >= deadline) return { ...sweep, stop: 'TIMEOUT' };
    if (sweep.candidates >= left) return { ...sweep, stop: 'SEARCH_EXHAUSTED' };
    if (!alt.body) throw new Error('Missing executable helper alternative');
    // These passed exactly the same helper lesson. The caller ID stays fixed.
    const binding = trial.addProcedure({
      ...original,
      body: alt.body,
      prettyBody: alt.prettyBody,
      astSize: alt.astSize,
      dependencyIds: alt.dependencies,
    }, registry);
    sweep.candidates++;
    const row: Trial = { index, passMask: '', repaired: [], regressed: [], errors: [], callsOn: [] };
    for (const [i, ex] of task.trainingExamples.entries()) {
      if (Date.now() >= deadline) return { ...sweep, stop: 'TIMEOUT' };
      const result = executeProcedure(
        parent.body, task.params, { observation: ex.observation, query: ex.query },
        trial, registry, task.limits?.executionBudget, opMap,
      );
      sweep.executions++;
      sweep.steps += result.stepsUsed;
      if (result.calledProcIds.includes(original.id)) row.callsOn.push(i);
      if (!result.ok) row.errors.push(i);
      const grade = task.evaluateOutput(result.value, ex.expected, result.ok, result.errorCode);
      const pass = result.ok && grade.exactMatch;
      row.passMask += pass ? '1' : '0';
      if (pass && before[i] === '0') row.repaired.push(i);
      if (!pass && before[i] === '1') row.regressed.push(i);
    }
    sweep.trials.push(row);
    if (!row.passMask.includes('0') && row.callsOn.length && row.repaired.length)
      sweep.survivors.push({ index, helper: binding });
  }
  if (Date.now() >= deadline) return { ...sweep, stop: 'TIMEOUT' };
  const first = sweep.survivors[0];
  if (!first) return sweep;

  // The first complete repair is the active representative. Keep ties in the trace.
  trial.addProcedure(first.helper, registry);
  const note = 'Rechecked a fixed parent with ' + sweep.candidates + ' helper bodies. ' +
    'Passing indices: ' + sweep.survivors.map(s => s.index).join(', ') +
    '. Active index: ' + first.index + '.';
  const procedure = trial.addProcedure({
    id: trial.allocateId(task.idPrefix),
    name: task.procedureName,
    domainId: registry.domainId,
    primitiveFloorVersion: registry.floorVersion,
    params: task.params,
    returnType: task.targetReturnType,
    body: parent.body,
    prettyBody: parent.prettyBody,
    astSize: parent.astSize,
    dependencyIds: parent.dependencies,
    status: 'empirical-pass',
    lifecycleState: 'active',
    validationScope: {
      kind: 'finite-empirical-examples', lessonId: task.lessonId,
      passedExamples: before.length, totalExamples: before.length,
      notes: [task.validationNotes, note].filter(Boolean).join(' '),
    },
    acquisitionMeta: {
      method: 'synthesized',
      candidatesEvaluated: retry.candidatesEvaluated + sweep.candidates,
      candidateExecutionsUsed: retry.candidateExecutionsUsed + sweep.executions,
      preprocessingExecutionsUsed: retry.preprocessingExecutionsUsed,
      executionsUsed: retry.executionsUsed + sweep.executions,
      elapsedMs: retry.elapsedMs + Date.now() - start,
      failureCluesUsed: retry.failureCluesUsed,
      // One parent body, potentially several valid helper bindings.
      alternativeValidCount: 1,
      alternativePrettyBodies: [parent.prettyBody],
    },
    observedFailures: [],
  }, registry);
  if (Date.now() >= deadline) return { ...sweep, stop: 'TIMEOUT' };
  return { ...sweep, procedure };
}
