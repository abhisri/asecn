// math0/gapAnalyzer.ts — structural gap analysis for ECN-Math-0 (Phase 1b, OI-ECN-083).
//
// The math counterpart of the classical gapAnalyzer. Its job: characterize WHY a
// forward attempt stalled, STRUCTURALLY, and produce information the synthesizer
// can use to PRIORITIZE its search — without ever naming a technique.
//
// §10.3 DISCIPLINE (non-negotiable): gap output describes the SHAPE of the gap
// (which subterms are shared, which side the goal isolates), NEVER the technique
// that closes it ("use distributivity", "apply transposition" are forbidden —
// that is gap-detector over-guidance / fake emergence). `auditPedagogicalLeak()`
// enforces that the gap-type vocabulary contains no algebra-technique names.
//
// HOW IT IS USED (honest): the analyzer yields `relevantTerms` (subterms drawn
// from the goal + premise/goal overlap). The synthesizer REORDERS its candidate
// list so programs built from relevant terms are tried first. It never EXCLUDES a
// candidate and never injects a rule — it is prioritization over the SAME complete
// search, which is legitimate gap-direction, not smuggling.

import { MathEquation, MathExpr, printExpr } from './ast';

export type MathGapType =
  | 'SIDE_IMBALANCE'              // goal isolates a term more than the premises do
  | 'SUBSTITUTION_BRIDGE'        // premises share a bridge term linking goal's sides
  | 'EXPRESSION_NORMALIZATION'   // sides differ syntactically, may be equiv after rewrite
  | 'COMPOSITION_REQUIRED';      // no single structural shortcut evident

export interface MathGap {
  type: MathGapType;
  /** Printed subterms that are structurally relevant to closing the gap
   *  (goal subterms + terms shared between premises and goal). Used to PRIORITIZE
   *  synthesis, never to name a technique. */
  relevantTerms: string[];
  note: string;
}

function subterms(e: MathExpr, acc: Set<string>): void {
  acc.add(printExpr(e));
  // QA-093: do NOT recurse into `mul` — exposing the factor/count of `a*n` as relevant
  // subterms would hand the synthesizer the multiplication's internals (gap over-guidance).
  if (e.kind === 'add' || e.kind === 'sub') { subterms(e.left, acc); subterms(e.right, acc); }
}
function eqSubterms(eq: MathEquation): Set<string> {
  const s = new Set<string>();
  subterms(eq.left, s); subterms(eq.right, s);
  return s;
}

/** Structural gap characterization. No technique names, ever. */
export function analyzeGap(premises: MathEquation[], goal: MathEquation): MathGap {
  const goalTerms = eqSubterms(goal);
  const premTermSets = premises.map(eqSubterms);
  const allPremTerms = new Set<string>();
  premTermSets.forEach(s => s.forEach(t => allPremTerms.add(t)));

  // relevant = goal's subterms + anything the goal shares with the premises.
  const relevant = new Set<string>(goalTerms);
  for (const t of goalTerms) if (allPremTerms.has(t)) relevant.add(t);

  // structural classification (shape only):
  const gL = printExpr(goal.left), gR = printExpr(goal.right);
  // bridge: some term appears in TWO different premises (a chainable middle).
  let bridge = false;
  for (const t of allPremTerms) {
    const inHowMany = premTermSets.filter(s => s.has(t)).length;
    if (inHowMany >= 2) { bridge = true; break; }
  }
  // side-imbalance: a goal side is a bare atom present in a premise (isolation move).
  const isolating = (goal.left.kind === 'var' || goal.right.kind === 'var') &&
    (allPremTerms.has(gL) || allPremTerms.has(gR));

  let type: MathGapType = 'COMPOSITION_REQUIRED';
  if (bridge) type = 'SUBSTITUTION_BRIDGE';
  else if (isolating) type = 'SIDE_IMBALANCE';
  else if (gL !== gR) type = 'EXPRESSION_NORMALIZATION';

  return {
    type,
    relevantTerms: [...relevant].sort(),
    note: `structural: ${type}; relevant terms = {${[...relevant].sort().join(', ')}}`,
  };
}

/** A program-output relevance score: how many of an output equation's printed
 *  subterms are in the gap's relevant set. Higher = try first. */
export function relevanceScore(out: MathEquation, gap: MathGap): number {
  const rel = new Set(gap.relevantTerms);
  let score = 0;
  for (const t of eqSubterms(out)) if (rel.has(t)) score++;
  return score;
}

/** Anti-smuggling: the gap-type vocabulary must name SHAPES, not techniques. */
export function auditPedagogicalLeak(): string[] {
  const types = ['SIDE_IMBALANCE', 'SUBSTITUTION_BRIDGE', 'EXPRESSION_NORMALIZATION', 'COMPOSITION_REQUIRED'];
  const techniqueNames = ['DISTRIBUT', 'FACTOR', 'TRANSPOS', 'CANCEL', 'COMMUT', 'ASSOC', 'CONGRU', 'SYMMETR', 'TRANSITIV', 'SOLVE', 'ISOLATE'];
  return types.filter(t => techniqueNames.some(n => t.toUpperCase().includes(n)));
}
