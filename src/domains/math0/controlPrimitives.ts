// math0/controlPrimitives.ts — CHUNK B: the §5 DESIGNED CONTROL-PRIMITIVE UNLOCK
// (OI-ECN-085 / MENTAL_MODEL §8.1 — the first honest wiring).
//
// CAPTURE-MODE (2026-07-02, Fable 5, Abhi-authorized "go" per MASTER_BUILD_PLAN Chunk B;
// operationalizes BATCH5_CONTROL_PRIMITIVES_DIVISION_DIRECTIVE.md + the division design note).
//
// THE UNLOCK, PRECISELY: bounded ITERATE (primitive recursion — count is an INPUT) gains
// two general siblings — a COMPARISON primitive and a BOUNDED WHILE-FOLD (the μ-operator:
// iterate a combiner UNTIL a comparison fails and return the COUNT — minimization, where
// the count is the OUTPUT). This is a genuine rung UP the computability ladder and is
// introduced as a designed curriculum unlock (the teacher hands over "search for how many
// times"), logged in CONTROL_PRIMITIVE_UNLOCK below, never a silent addition.
//
// ANTI-SMUGGLING (§10.1, the remainder doctrine):
//  - The primitives are GENERAL: a numerate child compares quantities and knows when to
//    stop. Nothing here is division-shaped. The grammar names NO operator.
//  - NO MAKE_DIV, NO MAKE_MOD, NO 'quotient'/'remainder' anywhere in the vocabulary —
//    auditControlPrimitiveSmell() enforces this the way auditChapterTitleSmell() bans
//    MAKE_MUL-class smuggles. Remainder must FALL OUT (the fidelity canary).
//  - The while-fold is BOUNDED (WHILE_FOLD_CAP — the QA-105 lesson): a guard that never
//    fails (e.g. subtracting 0) hits the cap and reports halted:false. Fail-safe, no DoS.
//  - Output-pair: the fold surfaces BOTH terminal count AND terminal accumulator.
//    Plumbing, not concept — one loop, two outputs, nothing named.

// ── the designed-unlock governance record (§5 event, machine-readable) ────────
export const WHILE_FOLD_CAP = 64;   // QA-105 analog: bounded, adversarial-large-input safe

export const CONTROL_PRIMITIVE_UNLOCK = {
  event: 'SECTION_5_DESIGNED_UNLOCK',
  openItem: 'OI-ECN-085',
  date: '2026-07-02',
  primitives: ['COMPARE', 'WHILE_FOLD'] as const,
  justification: 'general control: a numerate child compares quantities and knows when to stop; '
    + 'seeded exactly as ITERATE was (counting IS iteration) — never division-specific',
  powerStep: 'mu-operator / minimization: count-as-OUTPUT — strictly above bounded ITERATE '
    + '(primitive recursion, count-as-INPUT). A computability-ladder rung, priced and audited.',
  cap: WHILE_FOLD_CAP,
  audit: '§10.1-audited: names no operator (auditControlPrimitiveSmell); remainder NOT seeded (the canary)',
} as const;

export const CONTROL_PRIMITIVES = ['COMPARE', 'WHILE_FOLD'] as const;

/** §10.1 audit, control edition: the unlock vocabulary must name NO operator — neither
 *  school-algebra chapter titles nor the division-tier words themselves. Empty = clean. */
export function auditControlPrimitiveSmell(): string[] {
  const banned = ['DIV', 'MOD', 'QUOT', 'REMAINDER', 'REM', 'GCD', 'EUCLID',
    'SOLVE', 'ISOLATE', 'DISTRIBUTE', 'FACTOR', 'SIMPLIFY', 'MUL', 'POW'];
  return CONTROL_PRIMITIVES.filter(p => banned.some(b => p.toUpperCase().includes(b)));
}

// ── COMPARE: the general comparison primitive ─────────────────────────────────
export type CmpOp = 'ge' | 'gt' | 'le' | 'lt';
export const CMP_OPS: readonly CmpOp[] = ['ge', 'gt', 'le', 'lt'];

export function compare(op: CmpOp, a: number, b: number): boolean {
  switch (op) {
    case 'ge': return a >= b;
    case 'gt': return a > b;
    case 'le': return a <= b;
    case 'lt': return a < b;
  }
}

// ── WHILE_FOLD: the bounded μ-operator over the numeric value space ──────────
// A while-fold PROGRAM is a point in a small GENERAL grammar (nothing division-shaped:
// every slot is a free choice the enumerator varies, exactly like ITERATE's combiner):
//   acc ← one of the inputs; each pass: acc ← acc (add|sub) step, count++;
//   loop WHILE compare(guardLhs, guardOp, guardRhs); OUTPUT the PAIR (count, acc).
export type Operand = 'in0' | 'in1';
export type GuardTerm = 'acc' | 'in0' | 'in1';

export interface WhileFoldProgram {
  init: Operand;             // initial accumulator
  step: Operand;             // operand combined each pass
  combiner: 'add' | 'sub';   // the SAME seeded combiners ITERATE folds
  guardLhs: GuardTerm;
  guardOp: CmpOp;
  guardRhs: GuardTerm;
}

export interface PairResult {
  count: number;     // terminal count   (the μ output — how many passes ran)
  acc: number;       // terminal accumulator (what was left when the guard failed)
  halted: boolean;   // false = cap hit (guard never failed) — fail-safe, judged inapplicable
  iterations: number;
}

export function printWhileFold(p: WhileFoldProgram): string {
  return `WHILE_FOLD(acc:=${p.init}; while ${p.guardLhs} ${p.guardOp} ${p.guardRhs}: acc:=${p.combiner}(acc,${p.step}), count++) → (count, acc)`;
}

/** Run a while-fold program on concrete inputs. Cap-bounded (QA-105 analog): if the
 *  guard is still true after WHILE_FOLD_CAP passes, return halted:false — the judge
 *  treats a non-halting candidate as NOT-APPLICABLE, never spins. */
export function runWhileFold(p: WhileFoldProgram, in0: number, in1: number, cap: number = WHILE_FOLD_CAP): PairResult {
  const val = (t: GuardTerm, acc: number): number => t === 'acc' ? acc : t === 'in0' ? in0 : in1;
  let acc = p.init === 'in0' ? in0 : in1;
  const step = p.step === 'in0' ? in0 : in1;
  let count = 0;
  while (compare(p.guardOp, val(p.guardLhs, acc), val(p.guardRhs, acc))) {
    if (count >= cap) return { count, acc, halted: false, iterations: count };
    acc = p.combiner === 'add' ? acc + step : acc - step;
    count++;
  }
  return { count, acc, halted: true, iterations: count };
}

/** The FULL general grammar, enumerated — no slot is privileged, nothing division-shaped.
 *  Degenerate guards (lhs === rhs) are skipped (vacuously true/false — no information).
 *  `opts.noComparison` and `opts.noWhileFold` exist ONLY for the directive's §4.3
 *  ablation controls (comparison-removed / while-fold-removed must yield NO candidates). */
export function enumerateWhileFolds(opts?: { noComparison?: boolean; noWhileFold?: boolean }): WhileFoldProgram[] {
  if (opts?.noWhileFold) return [];                     // ablation: the μ-operator removed
  const cmpOps: readonly CmpOp[] = opts?.noComparison ? [] : CMP_OPS;   // ablation: guard removed
  const operands: readonly Operand[] = ['in0', 'in1'];
  const guardTerms: readonly GuardTerm[] = ['acc', 'in0', 'in1'];
  const out: WhileFoldProgram[] = [];
  for (const init of operands)
    for (const step of operands)
      for (const combiner of ['add', 'sub'] as const)
        for (const guardLhs of guardTerms)
          for (const guardOp of cmpOps)
            for (const guardRhs of guardTerms) {
              if (guardLhs === guardRhs) continue;       // degenerate: compare(t,t)
              out.push({ init, step, combiner, guardLhs, guardOp, guardRhs });
            }
  return out;
}
