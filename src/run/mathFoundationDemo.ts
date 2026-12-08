/**
 * Shared reader-facing metadata for ECN's original math-foundation proof.
 *
 * This is presentation data, not engine configuration. The formulas and
 * historical problem names are unchanged; the extra fields explain each rung
 * without requiring the reader to understand ECN's internal program notation.
 */

import { parseEquation } from '../domains/math0/ast';
import { MathProblem } from '../domains/math0/discovery';

export type MathFoundationRole = 'plumbing' | 'discovery' | 'reuse' | 'control';

export interface MathFoundationRung {
  id:
    | 'identity'
    | 'add-zero'
    | 'add-zero-commuted'
    | 'symmetry'
    | 'transitivity'
    | 'al-jabr-payoff'
    | 'symmetry-reuse'
    | 'one-step-solve'
    | 'two-step-solve'
    | 'unsound-control';
  engineName: string;
  rung: string;
  publicLabel: string;
  premises: string[];
  goal: string;
  role: MathFoundationRole;
  explanation: string;
  example?: string;
  precisionNote?: string;
}

/** Dependency-ordered foundation curriculum from MATH_CURRICULUM.md. */
export const MATH_FOUNDATION_RUNGS: readonly MathFoundationRung[] = [
  {
    id: 'identity', engineName: 'M0 identity', rung: 'M0', publicLabel: 'Identity check',
    premises: [], goal: 'x = x', role: 'plumbing',
    explanation: 'A quantity equals itself. This checks the verifier; it is not counted as a discovery.',
    example: 'If x is 4, this simply checks 4 = 4.',
  },
  {
    id: 'add-zero', engineName: 'M1 add-zero', rung: 'M1', publicLabel: 'Adding zero',
    premises: [], goal: 'x + 0 = x', role: 'plumbing',
    explanation: 'Adding nothing changes nothing. This is another verifier check, not a learned technique.',
    example: '4 + 0 = 4.',
  },
  {
    id: 'add-zero-commuted', engineName: 'M1 add-zero (comm)', rung: 'M1', publicLabel: 'Zero on the other side',
    premises: [], goal: '0 + x = x', role: 'plumbing',
    explanation: 'The same basic check with zero written first.',
    example: '0 + 4 = 4.',
  },
  {
    id: 'symmetry', engineName: 'M2 symmetry', rung: 'M2', publicLabel: 'Reverse an equality',
    premises: ['x = y'], goal: 'y = x', role: 'discovery',
    explanation: 'If two expressions are equal, the equality can be read in the opposite direction.',
    example: 'From 2 + 3 = 5, conclude 5 = 2 + 3.',
  },
  {
    id: 'transitivity', engineName: 'M2 transitivity', rung: 'M2', publicLabel: 'Chain equalities',
    premises: ['x = y', 'y = z'], goal: 'x = z', role: 'discovery',
    explanation: 'If the first thing equals the second and the second equals the third, the endpoints are equal.',
    example: 'If a = b and b = 10, then a = 10.',
  },
  {
    id: 'al-jabr-payoff', engineName: 'R1.3 congruence (payoff)', rung: 'M2',
    publicLabel: 'Carry equality through an addition',
    premises: ['x = y', 'y + c = z'], goal: 'x + c = z', role: 'discovery',
    explanation: 'It builds a useful intermediate and combines it with an earlier equality technique.',
    example: 'From x = y and y + 3 = 8, conclude x + 3 = 8.',
    precisionNote: 'An al-jabr-style payoff composition, not a general-purpose congruence theorem.',
  },
  {
    id: 'symmetry-reuse', engineName: 'M2 symmetry (reuse)', rung: 'M2', publicLabel: 'Reuse equality reversal',
    premises: ['p = q'], goal: 'q = p', role: 'reuse',
    explanation: 'The earlier symmetry technique works on unfamiliar symbols, so no new technique is added.',
    example: 'The same rule works with p and q instead of x and y.',
  },
  {
    id: 'one-step-solve', engineName: 'R3.1 one-step solve', rung: 'M3',
    publicLabel: 'Isolate an unknown in one step',
    premises: ['x + c = d'], goal: 'x = d - c', role: 'discovery',
    explanation: 'Subtraction was available, but the system had to discover how to use it to isolate the unknown.',
    example: 'x + 3 = 7, therefore x = 7 - 3 = 4.',
    precisionNote: 'SUB is given; the solve-for-x program is discovered.',
  },
  {
    id: 'two-step-solve', engineName: 'R4.2 two-step solve', rung: 'M3',
    publicLabel: 'Solve a two-step equation by reuse',
    premises: ['x + c + e = d'], goal: 'x = d - e - c', role: 'reuse',
    explanation: 'The one-step technique is applied twice, closing a harder problem without a new rule.',
    example: 'x + 3 + 2 = 10, therefore x = 10 - 2 - 3 = 5.',
    precisionNote: 'The curriculum calls this the additive two-step rung; the runner retains its historical R4.2 label.',
  },
  {
    id: 'unsound-control', engineName: 'NEG unsound target', rung: 'M2', publicLabel: 'False leap',
    premises: ['x = y', 'z = w'], goal: 'x = w', role: 'control',
    explanation: 'The equalities are unrelated, so the conclusion does not follow. ECN must refuse it.',
    example: 'Knowing a = b and 2 = 2 tells us nothing about whether a = 2.',
  },
];

export function foundationProblem(rung: MathFoundationRung): MathProblem {
  return {
    name: rung.engineName,
    rung: rung.rung,
    premises: rung.premises.map(parseEquation),
    goal: parseEquation(rung.goal),
  };
}
