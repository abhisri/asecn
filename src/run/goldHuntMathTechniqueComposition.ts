// run/goldHuntMathTechniqueComposition.ts — the §1.3 MATHTECHNIQUE
// ARTIFACT-KIND composition evaluator (Run-1 final-authority-closure lane,
// 2026-07-13; OI-ECN-136 Path B implemented as a CANDIDATE evaluator).
//
// STATUS: PROPOSAL-BACKED CANDIDATE SURFACE, NOT A LIVE AMENDMENT. The
// governing text is limo core/
// GOLD_STANDARD_HUNT_MATHTECHNIQUE_COMPOSITION_AMENDMENT_PROPOSAL.md
// (PROPOSED_NOT_ADOPTED). Default Run-1 behavior is UNCHANGED: the candidate
// registries keep composition:null and the §1.3 criterion stays typed
// EVALUATION-INCOMPLETE. This evaluator binds ONLY where explicitly injected
// (the Phase-4 fixture world; a future adopted activation).
//
// WHAT THIS IS NOT (OI-136 fences): it is NOT earned-vocabulary gate 2.3 and
// is never described as an eliminability check — the Run-1 artifact type is
// a `MathTechnique` (equation/program pair), not a substrate word with a
// registered body. The legacy promote() path is NOT this authority either:
// `admitExternalTechnique` (which delegates to the unchanged promote gates)
// is only the ADMISSION mechanism; the AUTHORITY — identity snapshots,
// separate-benchmark consumption naming the technique, the no-technique
// comparison arm, incorrect-body and renamed-equivalent refusals,
// revocation/removal semantics, and the verdict — is owned HERE, by the
// evaluator. Provider claims are evidence only and are never consulted.
//
// The eleven required meanings (proposal §2) map to the numbered steps in
// `evaluate` below. No threshold, held-out set, grammar, or birth rule is
// touched — the evaluator only calls existing engine surfaces.

import { DedupedCandidate, CriterionOutcome, canonicalJson } from './goldHuntCandidateAuthority';
import { safeErrorText } from './goldHuntGateManifests';
import { deepFreeze } from './goldHuntGateManifests';
import { parseEquation, printEquation, MathEquation } from '../domains/math0/ast';
import { birthRegimeOf } from '../domains/math0/forwardDriver';
import { Math0Discovery, MathProblem, MathTechnique, progEqToString } from '../domains/math0/discovery';

export interface MathTechniqueAdmissionSnapshot {
  /** the RENAMING-INVARIANT MathTechnique identity (meaning 7): §1.1-
   *  normalized body form + register-based program print — renamed
   *  equivalents FOLD to this one id (see mathTechniqueCanonicalIdentity). */
  canonicalId: string;
  /** the executor's dedupe-level candidate id (literal out+prog identity),
   *  retained as provenance — it is deliberately NOT the composition
   *  identity, because the executor canonicalizer keeps variable names. */
  executorCandidateId: string;
  programPrint: string;
  bodyOut: string;
  normalizedOut: string;
  birthRegime: string;
  admittedTechniqueId: string;
  admissionGen: number;
  provenance: { sightingPoseIds: string[]; gatingPoseId: string };
}

/** meaning 7 — the renaming-invariant MathTechnique canonical identity: the
 *  §1.1-normalized equation form (variable renaming, add commutation/
 *  association, and equality side order all canonicalized by the frozen
 *  normalizer) joined with the register-based program print (variable-name-
 *  free by construction). A renamed equivalent folds to the SAME identity,
 *  so it can neither mint a second admission identity nor evade known-form
 *  classification. The executor's dedupe canonicalizer (literal out+prog)
 *  is deliberately untouched. */
export function mathTechniqueCanonicalIdentity(out: string, programPrint: string): string {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const comm = require('./goldHuntMath0EvaluatorCommissioning') as typeof import('./goldHuntMath0EvaluatorCommissioning');
  /* eslint-enable @typescript-eslint/no-var-requires */
  return `${comm.normalizeEquationString(out)} :: ${programPrint}`;
}

export interface ConsumptionReceipt {
  benchmarkRef: string;
  refused?: string;
  withRoute?: string;
  consumed?: boolean;
  counterfactualRoute?: string;
  counterfactualRouteAbsent?: boolean;
  removalRoute?: string;
  removalRouteAbsent?: boolean;
  restorationRoute?: string;
  restorationRouteReturned?: boolean;
}

export interface MathTechniqueCompositionValue {
  pass: boolean;
  evidenceRef: string;
  snapshot: MathTechniqueAdmissionSnapshot | null;
  receipts: ConsumptionReceipt[];
}

export type MathTechniqueCompositionOutcome =
  | { ok: true; value: MathTechniqueCompositionValue }
  | { ok: false; incomplete: string };

export interface MathTechniqueCompositionDeps {
  resolvePosePremises: (poseId: string) => string[] | null;
  seed: number;
  freezePath?: string;
  repoRoot?: string;
  /** meaning 3 — the FROZEN cross-N gate remains mandatory: the composition
   *  evaluator refuses to run for a candidate that has not passed the
   *  generalizable criterion (same thresholds; nothing re-implemented or
   *  weakened here — the criterion's own adapter is consulted). */
  generalizable: (c: DedupedCandidate) => Promise<CriterionOutcome>;
}

/** evaluator-local removal: the admitted technique is removed from THIS
 *  arm's own instance library (never a shared/production store). This is the
 *  proposal's revocation semantics — an evaluation-arm operation, not an
 *  engine change. */
function removeTechnique(disc: Math0Discovery, techniqueId: string): boolean {
  const lib = disc.library as MathTechnique[];
  const i = lib.findIndex((t) => t.id === techniqueId);
  if (i < 0) return false;
  lib.splice(i, 1);
  return true;
}

export function buildMathTechniqueCompositionEvaluator(deps: MathTechniqueCompositionDeps): {
  run: (c: DedupedCandidate) => Promise<MathTechniqueCompositionOutcome>;
} {
  return {
    run: async (candidate: DedupedCandidate): Promise<MathTechniqueCompositionOutcome> => {
      try {
        /* eslint-disable @typescript-eslint/no-var-requires */
        const comm = require('./goldHuntMath0EvaluatorCommissioning') as typeof import('./goldHuntMath0EvaluatorCommissioning');
        /* eslint-enable @typescript-eslint/no-var-requires */

        // 0. artifact-kind scope: math0 MathTechnique candidates only.
        if (candidate.domain !== 'math0') return { ok: false, incomplete: `mathtechnique-composition: candidate domain '${candidate.domain}' is not math0` };
        const b = candidate.body as { out?: unknown; prog?: unknown } | null;
        if (b === null || typeof b !== 'object' || typeof b.out !== 'string' || typeof b.prog !== 'string') {
          return { ok: false, incomplete: 'mathtechnique-composition: candidate body is not the MathTechnique {out, prog} pair' };
        }
        const parsed = comm.parseProgEq(b.prog);
        if (!parsed.ok) return { ok: false, incomplete: `mathtechnique-composition: ${parsed.error}` };
        let outEq: MathEquation;
        try { outEq = parseEquation(b.out); } catch (e) { return { ok: false, incomplete: `mathtechnique-composition: candidate out does not parse (${safeErrorText(e)})` }; }

        // meaning 3 — frozen cross-N precondition (the criterion's own gate).
        const gen = await deps.generalizable(candidate);
        if (!gen.ok) return { ok: false, incomplete: `mathtechnique-composition: cross-N precondition incomplete — ${gen.incomplete}` };
        if (gen.value.pass !== true) {
          return { ok: true, value: { pass: false, evidenceRef: `CROSS-N-PRECONDITION-FAILED: the frozen generalizable gate did not pass (${gen.value.evidenceRef.slice(0, 200)}) — composition is not evaluated for a non-generalizing candidate`, snapshot: null, receipts: [] } };
        }

        // sightings → gating problem + birth-pose premise keys.
        if (candidate.sightings.length === 0) return { ok: false, incomplete: 'mathtechnique-composition: no executor-owned sightings — the admission-gating context is undefined' };
        const sightingKeys = new Set<string>();
        let gating: MathProblem | null = null;
        let gatingPoseId = '';
        for (const s of candidate.sightings) {
          const prem = deps.resolvePosePremises(s.poseId);
          if (prem === null) return { ok: false, incomplete: `mathtechnique-composition: sighting pose '${s.poseId}' does not resolve to premises` };
          try { sightingKeys.add(comm.normalizePremiseSet(prem).join(' | ')); } catch (e) { return { ok: false, incomplete: `mathtechnique-composition: sighting '${s.poseId}' premises do not normalize (${safeErrorText(e)})` }; }
          if (gating === null) {
            gating = { name: `mathtechnique-admission:${candidate.canonicalId}`, rung: 'mathtechnique-admission', premises: prem.map((p) => parseEquation(p)), goal: outEq };
            gatingPoseId = s.poseId;
          }
        }

        // meaning 6 — INCORRECT CANDIDATE BODY refused: the program must
        // actually produce the declared body equation on the gating premises
        // (recomputed here; the provider's claim is never trusted).
        {
          /* eslint-disable @typescript-eslint/no-var-requires */
          const { interpretEq } = require('../domains/math0/primitives') as typeof import('../domains/math0/primitives');
          /* eslint-enable @typescript-eslint/no-var-requires */
          const produced = interpretEq(parsed.prog, (gating as MathProblem).premises);
          const agree = produced !== undefined && printEquation(produced) === printEquation(outEq);
          if (!agree) {
            return { ok: true, value: { pass: false, evidenceRef: `INCORRECT-CANDIDATE-BODY: the program does not produce the declared body on the gating premises (program → ${produced === undefined ? '(no interpretation)' : printEquation(produced)}; declared → ${printEquation(outEq)}) — refused`, snapshot: null, receipts: [] } };
          }
        }

        // meanings 1–2 — admission by the NATIVE math0 judges (the unchanged
        // promote gates behind admitExternalTechnique) + IMMUTABLE SNAPSHOT.
        const probe = new Math0Discovery(4000, true, deps.seed);
        // ROUND 3 (design §10.1, P2.6): consume the CLOSED ATOMIC outcome —
        // the refusal species is typed, never inferred from null.
        const probeOutcome = await probe.admitExternalTechnique(parsed.prog, gating as MathProblem);
        if (probeOutcome.kind !== 'ADMITTED') {
          return { ok: true, value: { pass: false, evidenceRef: `ADMISSION-REFUSED (typed ${probeOutcome.kind}): the native math0 promotion gates refused admission — composition cannot be satisfied without admission; this evaluator performs no direct installation (the public-library design question is OI-ECN-152)`, snapshot: null, receipts: [] } };
        }
        const receipt = probeOutcome.technique;
        // meaning 7 — renamed-equivalent identity: the snapshot BINDS the
        // renaming-invariant canonical identity (normalized body form +
        // register-program print); controls prove a renamed candidate folds
        // to the SAME canonical id and the same normalized form (so it can
        // neither mint a second identity nor evade known-form matching).
        // The executor's dedupe-level id is retained as provenance only.
        const programPrint = progEqToString(parsed.prog);
        const snapshot: MathTechniqueAdmissionSnapshot = deepFreeze({
          canonicalId: mathTechniqueCanonicalIdentity(b.out, programPrint),
          executorCandidateId: candidate.canonicalId,
          programPrint,
          bodyOut: b.out,
          normalizedOut: comm.normalizeEquationString(b.out),
          birthRegime: String(birthRegimeOf(parsed.prog)),
          admittedTechniqueId: receipt.id,
          admissionGen: receipt.gen,
          provenance: { sightingPoseIds: candidate.sightings.map((s) => s.poseId), gatingPoseId },
        });

        // meanings 4/5/8/9 — SEPARATE frozen-benchmark consumption with the
        // no-technique, removal, and restoration arms. The benchmark family
        // is the frozen math-poc blob (never the birth pose — normalized
        // premise-set collisions are typed refused rows).
        const bench = comm.buildMathPocProblems({ freezePath: deps.freezePath, repoRoot: deps.repoRoot });
        if (!bench.ok) return { ok: false, incomplete: `mathtechnique-composition: ${bench.missing}` };
        const receipts: ConsumptionReceipt[] = [];
        let loadBearingEdges = 0;
        for (const { problemId, problem } of bench.problems) {
          const benchmarkRef = `math-poc:${problemId}`;
          let benchKey: string | null = null;
          try { benchKey = comm.normalizePremiseSet(problem.premises.map(printEquation)).join(' | '); } catch { benchKey = null; }
          if (benchKey !== null && benchKey !== '' && sightingKeys.has(benchKey)) {
            receipts.push({ benchmarkRef, refused: 'BENCHMARK-EQUALS-BIRTH-POSE: a candidate sighting pose is never a subsequent benchmark (meaning 4)' });
            continue;
          }
          // WITH arm.
          const discW = new Math0Discovery(4000, true, deps.seed);
          const admittedOutcome = await discW.admitExternalTechnique(parsed.prog, gating as MathProblem);
          if (admittedOutcome.kind !== 'ADMITTED') { receipts.push({ benchmarkRef, refused: `ADMISSION-REFUSED on the per-benchmark arm (typed ${admittedOutcome.kind}; gate determinism violated — investigate)` }); continue; }
          const admitted = admittedOutcome.technique;
          const w = await discW.solve(problem);
          const consumed = (w.status === 'SOLVED-reused' || w.status === 'SOLVED-composed') && w.reusedId === admitted.id;
          // Codex delta B1/B2 (2026-07-13): ROUTE PRESENCE is CANONICAL-
          // PROGRAM presence, not status flavor. If an arm SOLVES via a
          // technique whose renaming-invariant canonical identity equals the
          // admitted snapshot's, the capability was RECONSTRUCTED — a
          // rediscovered same program (e.g. SOLVED-discovered) is route
          // RETENTION, and the causal edge fails. Only a solved arm with a
          // genuinely different canonical route (or no solve at all) counts
          // as route loss.
          // The mechanical equivalence oracle is register-canonical program
          // print equality (register programs carry no variable names, so
          // print equality IS renaming-invariant program identity; no deeper
          // program-equivalence oracle exists in the frozen engine).
          const routeRetained = (arm: { status: string; technique?: { program: unknown } | null }): boolean => {
            if (!String(arm.status).startsWith('SOLVED')) return false;
            const prog = arm.technique ? progEqToString(arm.technique.program as never) : null;
            return prog !== null && prog === snapshot.programPrint;
          };
          const routeStr = (arm: { status: string; reusedId?: string; technique?: { program: unknown } | null }): string =>
            `${arm.status}${arm.reusedId ? `/${arm.reusedId}` : ''}${arm.technique ? `|prog:${progEqToString(arm.technique.program as never).slice(0, 60)}` : ''}`;
          // meaning 5 — counterfactual arm: identical benchmark, same seed, NO technique.
          const discC = new Math0Discovery(4000, true, deps.seed);
          const cOut = await discC.solve(problem);
          const counterfactualRouteAbsent = !routeRetained(cOut);
          const row: ConsumptionReceipt = {
            benchmarkRef,
            withRoute: routeStr(w),
            consumed,
            counterfactualRoute: routeStr(cOut),
            counterfactualRouteAbsent,
          };
          if (consumed && counterfactualRouteAbsent) {
            // meaning 9 — removal kills the route; restoration may return it.
            // Same canonical-route rule: a post-removal re-DISCOVERY of the
            // same program is route retention (Codex delta B2).
            const discR = new Math0Discovery(4000, true, deps.seed);
            const admittedROutcome = await discR.admitExternalTechnique(parsed.prog, gating as MathProblem);
            const admittedR = admittedROutcome.kind === 'ADMITTED' ? admittedROutcome.technique : null;
            let removalRouteAbsent = false;
            let removalRoute = '(removal arm unavailable)';
            if (admittedR !== null && removeTechnique(discR, admittedR.id)) {
              const r = await discR.solve(problem);
              removalRoute = routeStr(r);
              removalRouteAbsent = !routeRetained(r) && !((r.status === 'SOLVED-reused' || r.status === 'SOLVED-composed') && r.reusedId === admittedR.id);
            }
            row.removalRoute = removalRoute;
            row.removalRouteAbsent = removalRouteAbsent;
            const discRest = new Math0Discovery(4000, true, deps.seed);
            const admittedRestOutcome = await discRest.admitExternalTechnique(parsed.prog, gating as MathProblem);
            const admittedRest = admittedRestOutcome.kind === 'ADMITTED' ? admittedRestOutcome.technique : null;
            if (admittedRest !== null) {
              const rr = await discRest.solve(problem);
              row.restorationRoute = routeStr(rr);
              row.restorationRouteReturned = (rr.status === 'SOLVED-reused' || rr.status === 'SOLVED-composed') && rr.reusedId === admittedRest.id;
            }
            if (removalRouteAbsent) loadBearingEdges++;
          }
          receipts.push(row);
        }

        // meanings 8/10 — the verdict is the EVALUATOR's: load-bearing means
        // a separate benchmark consumed the named technique, the no-technique
        // arm lost the route, AND removal killed it. Admitted-but-unused is a
        // museum piece and FAILS.
        const pass = loadBearingEdges >= 1;
        return {
          ok: true,
          value: {
            pass,
            evidenceRef: `MATHTECHNIQUE artifact-kind composition (proposal-backed candidate surface, seed ${deps.seed}): admission id ${snapshot.admittedTechniqueId} (gen=${snapshot.admissionGen.toFixed(2)}); ${loadBearingEdges} load-bearing consumption edge(s) across ${receipts.length} retained receipt(s) — each edge = separate frozen benchmark naming the technique + counterfactual route loss + removal route loss; ${pass ? 'LOAD-BEARING (§1.3 meaning satisfied under the proposal)' : 'NOT LOAD-BEARING (museum piece or missing counterfactual/removal delta)'}; receipts: ${canonicalJson(receipts).slice(0, 1100)}`,
            snapshot,
            receipts,
          },
        };
      } catch (e) {
        return { ok: false, incomplete: `mathtechnique-composition: evaluator fault (${safeErrorText(e)}) — typed, never an escaped exception` };
      }
    },
  };
}
