// domains/math0/directProducerCertificate.ts — the DIRECT-PRODUCER CERTIFIER
// (review-5 gold experiment, 2026-07-24; promoted from the §1.4 reachability
// analysis at director direction).
//
// WHAT IT ANSWERS. For a math0 problem (premises ⊢ goal): what is the COMPLETE
// set of single programs that produce the goal directly from those premises,
// under the live application semantics? Two uses, one computation:
//
//   PRESENCE — the complete producer set bounds what any single admitted
//   technique can do by direct library reuse (this is how the §1.4
//   reachability analysis proved criterion 4 caps at one win per candidate).
//
//   ABSENCE — an empty set is BOUNDED CURRENT-GRAMMAR UNREACHABILITY.
//
// CORRECTION OF RECORD (2026-07-25, Sol review — the original framing was
// WRONG and is withdrawn, not quietly edited). This module first called
// absence "bounded compositional-necessity evidence", reading it as "any
// solution must therefore compose". That inference does not hold, because
// Math0 Composition is CLOSED UNDER composeMacro: every successful
// SOLVED-composed route inlines (producer p1 ∘ closer p2) into ONE ProgEq
// that directly produces the SAME goal from the ORIGINAL premises —
// `compress()` verifies exactly that before promoting. Hence
//
//     {goals reachable by depth-one composition} ⊆ {goals reachable by one program}
//
// and DIRECT-PRODUCER-ABSENT therefore implies that no same-grammar
// composition can solve the problem EITHER. Absence is a REPRESENTATION /
// GRAMMAR-REACH wall, not a signal that composition is required — it is
// strictly stronger than the original reading, and pointed the opposite way.
// Controls X1 (closure) and X2 (mutual exclusivity) pin this; X1 also
// cross-validates the inversion, since the engine's own macro must appear in
// the complete set.
//
// THE ASYMMETRY, ENFORCED IN CODE. Presence is existential — a producer is
// exhibited and self-verified by interpretation, so it is always safe.
// Absence is a UNIVERSAL NEGATIVE, and a universal negative is exactly where
// a silent gap becomes a false certificate that then shapes a benchmark.
// Absence is therefore REFUSABLE: if any completeness precondition fails
// (search truncation, an unmodelled expression kind), the certifier emits a
// TYPED REFUSAL instead of a clean bill. It never downgrades silently.
//
// WHY THE INVERSION IS COMPLETE (the argument the certificate binds):
//
//  1. CONSTRUCTOR/ACCESSOR FRAGMENT. To produce goal G, a program's two sides
//     must evaluate to G.left and G.right. For a target term T, the
//     interpreter offers exactly two routes: a projection path
//     (LEFT/RIGHT of an input, followed by an ARG0/ARG1 chain), or a
//     MAKE_ADD/MAKE_SUB whose children evaluate to T's children. Inverting T
//     enumerates both; the recursion strictly shrinks T, so it terminates and
//     is exhaustive. No enumeration cap is involved.
//  2. ITERATE ADDS NO REACH. `iterate(op, base, count)` sets acc = base then
//     folds `acc = op(acc, base)` count-1 times, with count required to
//     resolve to an integer const in [1, ITERATE_COUNT_CAP]. So its output is
//     either `base` itself (count = 1) or a left-nested chain of the SAME
//     operator over the SAME repeated leaf. Both shapes are constructible by
//     MAKE_ADD/MAKE_SUB over the same base program. Hence the ITERATE
//     fragment's reachable-term set is a SUBSET of the constructor
//     fragment's, and omitting ITERATE spellings cannot cause a false
//     ABSENT. (Pinned by control I1; `constFold` touches only the count, not
//     the output shape, so constant folding cannot widen reach either.)
//  3. OPAQUE FAMILIES. There is no MAKE_MUL/MAKE_POW, and ARG0/ARG1 return
//     undefined on mul/pow. So a mul/pow term is reachable ONLY as a whole
//     projected subterm of a premise — which the projection walk covers, and
//     which it correctly refuses to descend into.
//  4. APPLICATION SEMANTICS. The live path applies a program over ORDERED
//     TUPLES WITHOUT REPLACEMENT of the premises, so slots are filled by
//     DISTINCT premises. The certifier enumerates exactly those injective
//     assignments — and every emitted producer is re-verified by actually
//     interpreting it under them.
//
// WHAT A CERTIFICATE DOES NOT LICENSE. Absence is NOT a claim that the
// problem is hard, deep, or needs a new concept. It is bounded by the exact
// grammar, interpreter, semantics and limits recorded in its own bindings: a
// richer grammar may produce the goal trivially, and a deeper composition
// than the depth-one route the engine implements is outside what this
// certificate speaks to. It is called bounded current-grammar
// unreachability, never "depth" and never "compositional necessity".
//
// PRESENCE is likewise bounded: a producer EXISTING does not mean the engine
// FINDS it. The frozen bounded enumerator is incomplete — on R4.2 it finds
// zero producers at 60k programs while one exists (control P3). Existence,
// search-reachability, and library-composition-route availability are three
// DIFFERENT axes; this module answers only the first. See
// `scripts/emit_math0_headroom_diagnostic.ts` for the three-axis view.
//
// FENCES: read-only and analysis-only. Admits nothing, promotes nothing,
// installs nothing, changes no criterion, designs no benchmark.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  MATH0_PRIMITIVES, ITERATE_COUNT_CAP, interpretEq, progEqToString,
} from './primitives';
import type { ProgExpr, ProgEq } from './primitives';
import { parseEquation, printEquation, printExpr, constFold, MathExpr, MathEquation } from './ast';

/** SOL PHASE A: ITERATE can only fire when its COUNT resolves to an integer
 *  const in [1, ITERATE_COUNT_CAP]. If no premise carries a sub-expression
 *  that constFolds into that range, the ITERATE fragment can produce NOTHING
 *  on this problem, and the constructor enumeration is therefore also
 *  SYNTACTICALLY complete. This is the mechanical replacement for the earlier
 *  goal-shape argument. */
export function legalIterateCountAvailable(premises: readonly MathEquation[]):
{ available: boolean; witnesses: number[] } {
  const found = new Set<number>();
  const walk = (e: MathExpr): void => {
    const f = constFold(e);
    if (f.kind === 'const' && Number.isInteger(f.value) && f.value >= 1 && f.value <= ITERATE_COUNT_CAP) found.add(f.value);
    if (e.kind === 'add' || e.kind === 'sub') { walk(e.left); walk(e.right); }
  };
  for (const p of premises) { walk(p.left); walk(p.right); }
  return { available: found.size > 0, witnesses: [...found].sort((a, b) => a - b) };
}

export class DirectProducerCertificateError extends Error {
  constructor(public readonly code:
    | 'CERT-MALFORMED'              // the problem is not a well-formed premises/goal pair
    | 'CERT-UNSUPPORTED-FRAGMENT'   // an expression kind outside the modelled fragment
    | 'CERT-SEARCH-BOUND'           // completeness not guaranteed — ABSENCE refused
    | 'CERT-SELF-CHECK-FAILED'      // an emitted producer does not interpret to the goal
    | 'CERT-GRAMMAR-STATE-UNBOUND'  // live extensions make the baseline-only grammar claim false
    | 'CERT-STALE-SOURCE',          // a consumed certificate no longer matches its Level-1 substrate
  detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'DirectProducerCertificateError';
  }
}
function refuse(code: ConstructorParameters<typeof DirectProducerCertificateError>[0], detail: string): never {
  throw new DirectProducerCertificateError(code, detail);
}

/** Generous ceiling on ways-per-subterm. Hitting it does NOT silently
 *  truncate a verdict: it sets `truncated`, and an otherwise-ABSENT verdict
 *  is refused CERT-SEARCH-BOUND instead of being reported as absence. */
export const WAYS_PER_SUBTERM_CEILING = 20000;

export const APPLICATION_SEMANTICS =
  'ordered tuples WITHOUT replacement of the problem premises into program input slots (Math0Discovery.produce / libraryProduces / depth-one stage); program arity = max referenced input index + 1';

export interface DirectProducerCertificateV1 {
  kind: 'MATH0-DIRECT-PRODUCER-CERTIFICATE';
  schemaVersion: 1;
  /** Sol correction (2026-07-25): incompleteness is carried in the VERDICT
   *  TOKEN, not only in a boolean, because a consumer switching on the
   *  verdict alone would otherwise treat a truncated witness set as
   *  exhaustive. That is not hypothetical — the headroom diagnostic in this
   *  repo did exactly that, and adding this token is what surfaced it. */
  verdict: 'PRODUCERS-PRESENT' | 'PRODUCERS-PRESENT-INCOMPLETE' | 'DIRECT-PRODUCER-ABSENT';
  claim: string;
  /** SOL PHASE A — TWO DIFFERENT COMPLETENESS CLAIMS, never conflated:
   *  reachability adjudication (is the goal reachable by ANY single program?)
   *  is complete whenever the inversion did not truncate — ITERATE is
   *  irrelevant to it, because ITERATE adds no REACH (control I1). Syntactic
   *  enumeration (are these ALL the programs that produce it?) additionally
   *  requires that the ITERATE fragment can contribute nothing here, i.e. no
   *  premise carries an expression folding to a legal ITERATE count. */
  reachabilityAdjudicationComplete: boolean;
  syntacticEnumerationComplete: boolean;
  iterateCountAvailable: { available: boolean; witnesses: number[] };
  /** Retained for consumers; equals reachabilityAdjudicationComplete. */
  producerSetComplete: boolean;
  /** What absence implies about composition, stated on the certificate so it
   *  cannot be re-misread downstream. */
  compositionImplication: string;
  problem: { premises: readonly string[]; goal: string };
  /** SOL PHASE A naming: these are NORMALIZED CONSTRUCTOR WITNESSES — the
   *  constructor/accessor spellings. Equivalent ITERATE spellings are NOT
   *  enumerated (they add no reach, so adjudication is unaffected, but the
   *  syntactic set is not exhaustive when ITERATE can fire here). */
  normalizedConstructorWitnesses: readonly string[];
  witnessCount: number;
  /** Deprecated aliases retained so existing consumers keep working. */
  producers: readonly string[];
  producerCount: number;
  bindings: {
    grammarPrimitives: readonly string[];
    iterateCountCap: number;
    applicationSemantics: string;
    grammarAndInterpreterSource: { path: string; sha256: string };
    astSource: { path: string; sha256: string };
    certifierSource: { path: string; sha256: string };
    completenessArgument: readonly string[];
    limits: readonly string[];
  };
}

function sha256OfSource(rel: string): { path: string; sha256: string } {
  const abs = path.join(__dirname, rel);
  try {
    return { path: `src/domains/math0/${rel}`, sha256: crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex') };
  } catch (e) {
    refuse('CERT-MALFORMED', `bound source '${rel}' is unreadable (${String((e as Error)?.message ?? e).slice(0, 80)})`);
  }
}

const LEVEL1_SOURCE_BINDINGS = [
  ['grammarAndInterpreterSource', 'primitives.ts'],
  ['astSource', 'ast.ts'],
  ['certifierSource', 'directProducerCertificate.ts'],
] as const;

/**
 * Enforce the Level-1 freeze at the certificate-consumption boundary.
 *
 * Certificates are durable negative evidence, so a consumer must not trust a
 * previously minted verdict merely because its recorded fingerprints look
 * like hashes. The exact bound files, runtime grammar vocabulary, iterate cap,
 * and application semantics must still match. Legitimate substrate edits make
 * old certificates stale and require regeneration.
 */
export function validateDirectProducerCertificateCurrent(
  value: unknown,
): DirectProducerCertificateV1 {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse('CERT-MALFORMED', 'certificate must be a non-null object');
  }
  const cert = value as Partial<DirectProducerCertificateV1>;
  if (cert.kind !== 'MATH0-DIRECT-PRODUCER-CERTIFICATE' || cert.schemaVersion !== 1
      || typeof cert.bindings !== 'object' || cert.bindings === null) {
    refuse('CERT-MALFORMED', 'certificate kind, schemaVersion, or bindings are invalid');
  }
  const bindings = cert.bindings as DirectProducerCertificateV1['bindings'];
  for (const [field, rel] of LEVEL1_SOURCE_BINDINGS) {
    const recorded = bindings[field];
    const expectedPath = `src/domains/math0/${rel}`;
    if (typeof recorded !== 'object' || recorded === null
        || recorded.path !== expectedPath
        || typeof recorded.sha256 !== 'string'
        || !/^[0-9a-f]{64}$/.test(recorded.sha256)) {
      refuse('CERT-MALFORMED', `Level-1 binding '${field}' must name ${expectedPath} with a sha256 digest`);
    }
    const current = sha256OfSource(rel);
    if (recorded.sha256 !== current.sha256) {
      refuse('CERT-STALE-SOURCE',
        `${expectedPath} drifted: certificate=${recorded.sha256.slice(0, 12)} current=${current.sha256.slice(0, 12)}; regenerate the certificate`);
    }
  }
  if (!Array.isArray(bindings.grammarPrimitives)
      || JSON.stringify(bindings.grammarPrimitives) !== JSON.stringify(MATH0_PRIMITIVES)) {
    refuse('CERT-STALE-SOURCE', 'the recorded grammar primitive vocabulary no longer matches the runtime authority');
  }
  if (bindings.iterateCountCap !== ITERATE_COUNT_CAP) {
    refuse('CERT-STALE-SOURCE',
      `the recorded iterate cap ${String(bindings.iterateCountCap)} no longer matches runtime ${ITERATE_COUNT_CAP}`);
  }
  if (bindings.applicationSemantics !== APPLICATION_SEMANTICS) {
    refuse('CERT-STALE-SOURCE', 'the recorded application semantics no longer match the runtime authority');
  }
  return cert as DirectProducerCertificateV1;
}

/** All injective assignments of `k` distinct premise indices to input slots. */
export function injections(n: number, k: number): number[][] {
  if (k === 0) return [[]];
  const out: number[][] = [];
  for (let i = 0; i < n; i++) {
    for (const rest of injections(n, k - 1)) if (!rest.includes(i)) out.push([i, ...rest]);
  }
  return out;
}

interface BuildResult { ways: ProgExpr[]; truncated: boolean }

/** COMPLETE inversion of one target term against the slot-assigned inputs.
 *  Mirrors the interpreter exactly: projection paths descend only through
 *  add/sub (as ARG0/ARG1 do), and constructors mirror only add/sub targets
 *  (there is no MAKE_MUL/MAKE_POW). */
function waysToBuild(T: MathExpr, inputs: readonly MathEquation[]): BuildResult {
  let truncated = false;
  const out: ProgExpr[] = [];
  const tp = printExpr(T);

  for (let i = 0; i < inputs.length; i++) {
    for (const [side, root] of [['inLeft', inputs[i].left], ['inRight', inputs[i].right]] as const) {
      const stack: Array<{ e: MathExpr; p: ProgExpr }> = [{ e: root, p: { op: side, i } as ProgExpr }];
      while (stack.length > 0) {
        const { e, p } = stack.pop()!;
        if (printExpr(e) === tp) out.push(p);
        if (e.kind === 'add' || e.kind === 'sub') {
          stack.push({ e: e.left, p: { op: 'arg0', of: p } });
          stack.push({ e: e.right, p: { op: 'arg1', of: p } });
        } else if (e.kind !== 'var' && e.kind !== 'const' && e.kind !== 'mul' && e.kind !== 'pow') {
          refuse('CERT-UNSUPPORTED-FRAGMENT', `premise subterm of kind '${(e as { kind: string }).kind}' is outside the modelled fragment`);
        }
      }
    }
  }

  if (T.kind === 'add' || T.kind === 'sub') {
    const l = waysToBuild(T.left, inputs);
    const r = waysToBuild(T.right, inputs);
    truncated = truncated || l.truncated || r.truncated;
    for (const a of l.ways) {
      for (const b of r.ways) {
        out.push({ op: T.kind === 'add' ? 'makeAdd' : 'makeSub', l: a, r: b });
        if (out.length > WAYS_PER_SUBTERM_CEILING) return { ways: out, truncated: true };
      }
    }
  } else if (T.kind !== 'var' && T.kind !== 'const' && T.kind !== 'mul' && T.kind !== 'pow') {
    refuse('CERT-UNSUPPORTED-FRAGMENT', `goal subterm of kind '${(T as { kind: string }).kind}' is outside the modelled fragment`);
  }
  return { ways: out, truncated };
}

/** The COMPLETE set of programs producing `goal` from `premises` directly,
 *  every one re-verified by interpretation under the live semantics. */
export function completeDirectProducers(premises: readonly MathEquation[], goal: MathEquation):
{ producers: Map<string, ProgEq>; truncated: boolean } {
  const producers = new Map<string, ProgEq>();
  let truncated = false;
  for (let k = 1; k <= premises.length; k++) {
    for (const asg of injections(premises.length, k)) {
      const inputs = asg.map((i) => premises[i]);
      const ls = waysToBuild(goal.left, inputs);
      const rs = waysToBuild(goal.right, inputs);
      truncated = truncated || ls.truncated || rs.truncated;
      for (const l of ls.ways) {
        for (const r of rs.ways) {
          const prog: ProgEq = { op: 'makeEq', l, r };
          const printed = progEqToString(prog);
          if (producers.has(printed)) continue;
          // SELF-CHECK: it must really produce the goal under SOME ordered
          // tuple without replacement of the problem's own premises.
          let verified = false;
          for (const t of injections(premises.length, k)) {
            const e = interpretEq(prog, t.map((i) => premises[i]));
            if (e && printEquation(e) === printEquation(goal)) { verified = true; break; }
          }
          if (verified) producers.set(printed, prog);
        }
      }
    }
  }
  return { producers, truncated };
}

/** Mint a certificate for a problem given as strings. ABSENCE is refused
 *  typed whenever completeness is not guaranteed. */
export function certifyDirectProducers(premises: readonly string[], goal: string): DirectProducerCertificateV1 {
  // This inverter models the baseline constructor grammar. Once a
  // representation extension is active, a baseline-only absence verdict can
  // contradict the live solver. Refuse rather than minting a certificate for
  // an authority state the certificate does not bind.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { activeExtensionIds } = require('./representationExtension') as typeof import('./representationExtension');
  const activeExtensions = activeExtensionIds();
  if (activeExtensions.length > 0) {
    refuse('CERT-GRAMMAR-STATE-UNBOUND',
      `active representation extensions are outside this certifier's baseline grammar (${activeExtensions.join(', ')})`);
  }
  if (!Array.isArray(premises) || premises.some((p) => typeof p !== 'string' || p.length === 0)) {
    refuse('CERT-MALFORMED', 'premises must be an array of non-empty equation strings');
  }
  if (typeof goal !== 'string' || goal.length === 0) refuse('CERT-MALFORMED', 'goal must be a non-empty equation string');
  let parsedPremises: MathEquation[]; let parsedGoal: MathEquation;
  try {
    parsedPremises = premises.map((s) => parseEquation(s));
    parsedGoal = parseEquation(goal);
  } catch (e) {
    refuse('CERT-MALFORMED', `problem does not parse (${String((e as Error)?.message ?? e).slice(0, 80)})`);
  }
  if (parsedPremises.length === 0) refuse('CERT-MALFORMED', 'a direct-producer question needs at least one premise');

  const { producers, truncated } = completeDirectProducers(parsedPremises, parsedGoal);
  const iterAvail = legalIterateCountAvailable(parsedPremises);
  const printedProducers = [...producers.keys()].sort();

  // The asymmetry, enforced: presence survives truncation; absence does not.
  if (printedProducers.length === 0 && truncated) {
    refuse('CERT-SEARCH-BOUND',
      `the inversion hit the ${WAYS_PER_SUBTERM_CEILING}-ways ceiling, so completeness is not guaranteed — ABSENCE is refused rather than reported (presence would still have been reportable)`);
  }
  for (const [printed, prog] of producers) {
    let ok = false;
    for (let k = 1; k <= parsedPremises.length && !ok; k++) {
      for (const t of injections(parsedPremises.length, k)) {
        const e = interpretEq(prog, t.map((i) => parsedPremises[i]));
        if (e && printEquation(e) === printEquation(parsedGoal)) { ok = true; break; }
      }
    }
    if (!ok) refuse('CERT-SELF-CHECK-FAILED', `emitted producer ${printed.slice(0, 80)} does not interpret to the goal`);
  }

  const certificate: DirectProducerCertificateV1 = {
    kind: 'MATH0-DIRECT-PRODUCER-CERTIFICATE',
    schemaVersion: 1,
    verdict: printedProducers.length === 0
      ? 'DIRECT-PRODUCER-ABSENT'
      : (truncated || iterAvail.available) ? 'PRODUCERS-PRESENT-INCOMPLETE' : 'PRODUCERS-PRESENT',
    claim: printedProducers.length === 0
      ? 'BOUNDED CURRENT-GRAMMAR UNREACHABILITY: no single program in the bound grammar produces this goal from these premises under the bound application semantics. Because Math0 Composition is closed under composeMacro, this ALSO excludes every same-grammar depth-one composition route. It is a representation/grammar-reach wall — NOT a claim of universal depth or difficulty, and NOT evidence that composition is required.'
      : (truncated || iterAvail.available)
        ? `NORMALIZED CONSTRUCTOR WITNESSES PRESENT (WITNESS SET, NOT COMPLETE): reachability is adjudicated${truncated ? ' NO — the inversion truncated at the ways ceiling' : ' completely'}, but the SYNTACTIC enumeration is not exhaustive because ${truncated ? 'of truncation' : `the premises carry a legal ITERATE count (${iterAvail.witnesses.join(', ')}), so equivalent ITERATE spellings exist and are not enumerated`}. Do not use this set as a completeness bound.`
        : 'COMPLETE under the bound grammar, interpreter and application semantics — BOTH senses: reachability is adjudicated completely, and the syntactic enumeration is exhaustive because no premise carries a legal ITERATE count, so the ITERATE fragment can produce nothing here.',
    reachabilityAdjudicationComplete: !truncated,
    syntacticEnumerationComplete: !truncated && !iterAvail.available,
    iterateCountAvailable: iterAvail,
    producerSetComplete: !truncated,
    normalizedConstructorWitnesses: printedProducers,
    witnessCount: printedProducers.length,
    compositionImplication: printedProducers.length === 0
      ? 'ABSENT ⇒ no same-grammar depth-one composition can solve this problem either (composeMacro inlines any producer∘closer route into one ProgEq over the original premises, verified by compress(); controls X1/X2). DIRECT-PRODUCER-ABSENT and SOLVED-composed are mutually exclusive.'
      : 'PRESENT ⇒ a single-program route exists in the grammar; whether the frozen bounded enumerator can FIND it, and whether the current library affords a composition route, are separate axes this certificate does not answer.',
    problem: { premises: [...premises], goal },
    producers: printedProducers,
    producerCount: printedProducers.length,
    bindings: {
      grammarPrimitives: MATH0_PRIMITIVES,
      iterateCountCap: ITERATE_COUNT_CAP,
      applicationSemantics: APPLICATION_SEMANTICS,
      grammarAndInterpreterSource: sha256OfSource('primitives.ts'),
      astSource: sha256OfSource('ast.ts'),
      certifierSource: sha256OfSource('directProducerCertificate.ts'),
      completenessArgument: [
        'constructor/accessor fragment: inverting the goal enumerates both interpreter routes (projection path, or MAKE_ADD/MAKE_SUB mirroring the target shape); the recursion strictly shrinks the target, so it terminates and is exhaustive — no enumeration cap is involved',
        'ITERATE adds no reach: its output is either `base` (count=1) or a left-nested chain of one operator over one repeated leaf, both constructible by MAKE_ADD/MAKE_SUB over the same base program, so its reachable-term set is a SUBSET of the constructor fragment (control I1); constFold touches only the count, never the output shape',
        'opaque families: no MAKE_MUL/MAKE_POW exists and ARG0/ARG1 refuse mul/pow, so such terms are reachable only as whole projected premise subterms — which the projection walk covers and correctly does not descend into',
        'application semantics: injective (without-replacement) slot assignments only, matching the live path; every emitted producer is re-verified by interpretation',
      ],
      limits: [
        'verdict is relative to the bound grammar, interpreter, AST and application semantics recorded above — a change to any of them invalidates it',
        'ABSENCE is refused typed (CERT-SEARCH-BOUND) rather than reported when the ways-ceiling is hit; PRESENCE remains reportable but carries producerSetComplete=false and must NOT be used as a completeness bound',
        'WITHDRAWN READING (2026-07-25, Sol): absence was originally called compositional-necessity evidence. That was wrong — composeMacro closure makes absence exclude same-grammar depth-one composition too, so it is a representation/grammar-reach wall, not a demand for composition',
        'absence speaks only to the DEPTH-ONE composition the engine implements; a deeper composition regime, or a richer grammar, is outside this certificate',
        'existence is not findability: the frozen bounded enumerator may fail to find a producer that exists (R4.2, control P3). Search-reachability and library-composition availability are separate axes — see the headroom diagnostic',
        'soundness is not considered: producers are structural, and a produced goal may be unsound on its premises (the live path checks soundness separately)',
      ],
    },
  };
  // Minting and consumption share the same Level-1 validation path. This is
  // intentionally redundant for a fresh certificate and ensures no caller can
  // receive a certificate that the durable reader would reject.
  return validateDirectProducerCertificateCurrent(certificate);
}
