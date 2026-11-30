// math0/livePoses.ts — EQUATION-LEVEL INTEGRATION Stage 2: the live problem-pose
// interface. CAPTURE-MODE (2026-07-03, Fable 5, Monday drivetrain directive).
//
// THE DRIVETRAIN DOCTRINE: a pose describes the mathematical TASK — AST/body/input
// data plus fragment info — and NOTHING about the answer. The kernel's classical
// DiscoveryProblem has a BANNED-FIELDS oracle-leak doctrine (discoveryLoop.ts);
// this interface mirrors it for math0 live poses:
//
//   pose → structural pressure classification → capability selection →
//   validated machinery → evidence record → verifier result → semantic outcome
//
// FORBIDDEN, enforced by validatePose (fail-loud): expected answers, validity
// labels, oracle hints, problem-id routing fields, theorem-shortcut names.
// A pose that carries any banned field is REJECTED before any solver sees it.

import { MathExpr, MathEquation } from './ast';
import { reachableScan } from '../../core/reachableScan';

// ── pose kinds (intent vocabulary — allowed by the directive; never answers) ──
export type LivePose =
  | { kind: 'evaluate-expression'; body: MathExpr; param: string; at: number }
  | { kind: 'prove-expression-equivalence'; left: MathExpr; right: MathExpr }
  | { kind: 'construct-function-evaluation'; fnId: string; args: number[] }
  | { kind: 'construct-slope'; p1: { x: number; y: number }; p2: { x: number; y: number } }
  | { kind: 'construct-limit-candidate'; fnId: string }                         // lim h→0 of the difference quotient
  | { kind: 'construct-derivative-candidate'; fnId: string }
  | { kind: 'construct-antiderivative-candidate'; fnId: string }
  | { kind: 'construct-definite-integral-candidate'; fnId: string; a: number; b: number }
  | { kind: 'construct-ftc-evidence-candidate'; fnId: string; a: number; b: number }
  | { kind: 'prove-forall-n-sum'; base: 'one' | 'i' | 'i2' }                   // exists so the INDUCTION WALL is a classified outcome, not a crash
  | { kind: 'solve-equation'; premises: MathEquation[]; goal: MathEquation };  // routes to the EXISTING Math0Discovery driver (untouched)

// ── the oracle-leak gate (mirrors the kernel's BANNED_ORACLE_FIELDS doctrine) ──
const BANNED_POSE_FIELDS = [
  'id', 'problemId', 'meta', 'oracle', 'rule', 'expectedRule', 'groundTruth', 'label',
  'solution', 'proof', 'hint', 'answer', 'expected', 'expectedValid', 'expectedAnswer',
  'target', 'annotation', 'shortcut', 'caseName', 'demo',
];
const BANNED_POSE_SET: ReadonlySet<PropertyKey> = new Set(BANNED_POSE_FIELDS);

/** Fail-loud pose validation: any banned field ANYWHERE reachable on the pose —
 *  nested objects, array elements, symbol-keyed, NON-ENUMERABLE, prototype-inherited,
 *  or carried as a Map/Set entry — is an oracle-leak attempt and the pose is
 *  REJECTED before classification. Traversal is delegated to the shared
 *  `reachableScan` walker, which closes this gate's prior gaps: the old `for..in`
 *  recursion missed non-enumerable / symbol-keyed containers, and read `o[key]`
 *  unguarded so a trap getter CRASHED the gate. Now such inputs fail closed to a
 *  typed rejection, and a churning prototype chain is bounded instead of hanging.
 *  Only the banned-name policy lives here — the walker is traversal only. */
export function validatePose(pose: LivePose): { ok: true } | { ok: false; rejected: string } {
  const stop = reachableScan<string>(pose, {
    onKeys: (keys, path) => {
      for (const k of keys) if (BANNED_POSE_SET.has(k)) return `${path}.${String(k)}`;
      return null;
    },
  }, 'pose');
  if (stop === null) return { ok: true };
  if (stop.kind === 'unscannable') return { ok: false, rejected: `pose is unscannable (${stop.reason}) at ${stop.path} — fail closed` };
  return { ok: false, rejected: `banned solver-visible field at ${stop.detail} — poses carry tasks, never answers` };
}
