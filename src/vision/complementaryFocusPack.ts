/**
 * DomainPacks for the Complementary-Focus Prototype over Shared `UniversalECN`.
 *
 * ZERO modifications to `src/core/` or `src/domains/spatialGeoPack.ts`.
 *
 * Supplies two domain-sliced `DomainPack` implementations:
 *   1. `createComplementaryFocusPolicyPack` (`focus-policy`):
 *        Experimentally verifies candidate focus-selection preferences
 *        (`choose_focus(focus_near | focus_far, R)`) on real rendered
 *        two-plane multi-focus calibration PNGs by measuring Laplacian pixel
 *        sharpness before and after refocusing. Rejects mismatched planes and
 *        physically occluded surfaces.
 *   2. `createComplementaryEvidencePack` (`focus-evidence`):
 *        Formally verifies provenance-tagged single-frame and cross-frame
 *        evidence combination. Preserves sharp earlier observations when a
 *        later frame is blurred, and permits cross-frame combination ONLY when
 *        both `scene_continuity_confirmed` and `correspondence_confirmed` hold.
 */

import { App, K, Term, V, collectVars, substitute, termEquals } from '../core/term';
import { DomainPack, SchematicRule, VerificationOutcome } from '../core/domainPack';
import { DomainProblem } from '../core/universalEngine';
import {
  DEFAULT_SHARP_THRESHOLD,
  FocusActionName,
  FocusPlane,
  SUPPLIED_FOCUS_ACTIONS,
  measureRegionSharpnessFromPng,
  renderSyntheticFocusPair,
} from './complementaryFocusAdapter';

// ── Pack 1: Complementary-Focus Policy Pack (`focus-policy`) ─────────────────

const POLICY_PREDICATES = new Map<string, number>([
  ['need_detail', 1],
  ['region_blurred', 1],
  ['region_sharp', 1],
  ['plane_of', 2],
  ['occluded_surface', 1],
  ['choose_focus', 2],
]);

const FOCUS_ACTION_SET = new Set<string>(SUPPLIED_FOCUS_ACTIONS);
const FOCUS_PLANE_SET = new Set<string>(['near', 'far']);

export function parseFocusPolicyTerm(text: string): Term {
  const s = text.trim();
  const m = /^([a-z][a-z0-9_]*)\(([^()]*)\)$/.exec(s);
  if (!m) throw new Error(`Invalid focus-policy atom: ${text}`);
  const op = m[1];
  const arity = POLICY_PREDICATES.get(op);
  if (arity === undefined) throw new Error(`Unknown focus-policy predicate: ${op}`);
  const rawArgs = m[2].split(',').map((a) => a.trim()).filter((a) => a.length > 0);
  if (rawArgs.length !== arity) {
    throw new Error(`Predicate ${op} expects ${arity} args, got ${rawArgs.length}`);
  }
  const args: Term[] = rawArgs.map((arg, idx) => {
    if (op === 'choose_focus' && idx === 0) {
      if (!FOCUS_ACTION_SET.has(arg)) throw new Error(`Unknown focus action: ${arg}`);
      return K(arg);
    }
    if (op === 'plane_of' && idx === 1) {
      if (FOCUS_PLANE_SET.has(arg)) return K(arg);
      if (arg.startsWith('?')) return V(arg);
      throw new Error(`Unknown focus plane: ${arg}`);
    }
    return V(arg);
  });
  return App(op, args);
}

export function printFocusPolicyTerm(term: Term): string {
  if (term.kind === 'var') return term.name;
  if (term.kind === 'const') return term.value;
  return `${term.op}(${term.args.map(printFocusPolicyTerm).join(', ')})`;
}

function atomSym(t: Term): string {
  return t.kind === 'var' ? t.name : t.kind === 'const' ? t.value : '';
}

export function createComplementaryFocusPolicyPack(
  sharpThreshold = DEFAULT_SHARP_THRESHOLD,
): DomainPack {
  return {
    id: 'focus-policy',
    symmetricOps: [],
    rewriteRelationOps: [],
    parse: parseFocusPolicyTerm,
    print: printFocusPolicyTerm,

    async verify(premises: readonly Term[], conclusion: Term): Promise<VerificationOutcome> {
      if (
        conclusion.kind !== 'app' ||
        conclusion.op !== 'choose_focus' ||
        conclusion.args.length !== 2 ||
        conclusion.args[0].kind !== 'const'
      ) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'focus-policy-pixel-verifier',
          detail: 'Conclusion must be choose_focus(focus_near | focus_far, region)',
        };
      }

      const action = conclusion.args[0].value as FocusActionName;
      if (!FOCUS_ACTION_SET.has(action)) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'focus-policy-pixel-verifier',
          detail: `Unsupported focus action: ${action}`,
        };
      }

      const targetRegion = atomSym(conclusion.args[1]);
      if (!targetRegion) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'focus-policy-pixel-verifier',
          detail: 'Target region must be an atomic region symbol',
        };
      }

      let hasNeed = false;
      let hasBlurred = false;
      let hasOccluded = false;
      let plane: FocusPlane | null = null;

      for (const p of premises) {
        if (p.kind !== 'app') continue;
        if (p.op === 'need_detail' && p.args.length === 1 && atomSym(p.args[0]) === targetRegion) {
          hasNeed = true;
        } else if (p.op === 'region_blurred' && p.args.length === 1 && atomSym(p.args[0]) === targetRegion) {
          hasBlurred = true;
        } else if (p.op === 'occluded_surface' && p.args.length === 1 && atomSym(p.args[0]) === targetRegion) {
          hasOccluded = true;
        } else if (
          p.op === 'plane_of' &&
          p.args.length === 2 &&
          atomSym(p.args[0]) === targetRegion &&
          p.args[1].kind === 'const' &&
          FOCUS_PLANE_SET.has(p.args[1].value)
        ) {
          plane = p.args[1].value as FocusPlane;
        }
      }

      if (hasOccluded) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'focus-policy-pixel-verifier',
          countermodel: { reason: 'Refocusing cannot reveal a physically occluded surface' },
          detail: 'Physically occluded surface cannot be resolved by changing focus plane',
        };
      }

      if (!hasNeed || !hasBlurred || !plane) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'focus-policy-pixel-verifier',
          countermodel: { reason: 'Premises lack need_detail, region_blurred, or known depth plane' },
          detail: 'Incomplete focus-selection premises',
        };
      }

      // Experimentally render a real synthetic two-plane multi-focus PNG pair
      const pair = renderSyntheticFocusPair(
        plane === 'far' ? targetRegion : 'other_far',
        plane === 'near' ? targetRegion : 'other_near',
        0,
      );
      const regSpec = pair.regions.find((r) => r.regionId === targetRegion)!;

      // Initial frame has target plane out of focus; chosen action selects the candidate frame
      const initialPng = plane === 'near' ? pair.farSharpPng : pair.nearSharpPng;
      const afterPng = action === 'focus_near' ? pair.nearSharpPng : pair.farSharpPng;

      const beforeReading = measureRegionSharpnessFromPng(initialPng, regSpec, 'cal_before', sharpThreshold);
      const afterReading = measureRegionSharpnessFromPng(afterPng, regSpec, 'cal_after', sharpThreshold);

      if (beforeReading.status === 'blurred' && afterReading.status === 'sharp') {
        return {
          ok: true,
          label: 'SOLVED-valid',
          decider: 'focus-policy-pixel-verifier',
          detail: `${action} sharpened ${targetRegion} (${plane}) from ${beforeReading.laplacianEnergy} -> ${afterReading.laplacianEnergy}`,
        };
      }

      return {
        ok: false,
        label: 'REJECTED-invalid',
        decider: 'focus-policy-pixel-verifier',
        countermodel: {
          action,
          plane,
          beforeSharpness: String(beforeReading.laplacianEnergy),
          afterSharpness: String(afterReading.laplacianEnergy),
        },
        detail: `${action} failed to sharpen ${targetRegion} (${plane}): ${beforeReading.laplacianEnergy} -> ${afterReading.laplacianEnergy}`,
      };
    },

    async alphaGeneralize(
      rule: SchematicRule,
      verifyFn: (premises: readonly Term[], conclusion: Term) => Promise<VerificationOutcome>,
    ): Promise<{ ok: boolean; undecided?: boolean }> {
      const vars = new Set<string>();
      for (const p of rule.premises) collectVars(p, vars);
      collectVars(rule.conclusion, vars);
      const varList = [...vars].sort();

      const freshRegions = ['cal_region_alpha', 'cal_region_beta'];
      for (const fresh of freshRegions) {
        const env = new Map<string, Term>();
        for (let i = 0; i < varList.length; i++) {
          env.set(varList[i], V(`${fresh}_${i}`));
        }
        const instPremises = rule.premises.map((p) => substitute(p, env));
        const instConclusion = substitute(rule.conclusion, env);
        if (instPremises.some((p) => termEquals(p, instConclusion))) return { ok: false };
        const out = await verifyFn(instPremises, instConclusion);
        if (out.label === 'UNKNOWN-verifier') return { ok: false, undecided: true };
        if (!out.ok) return { ok: false };
      }
      return { ok: true };
    },
  };
}

// ── Pack 2: Provenance-Tagged Cross-Frame Evidence Pack (`focus-evidence`) ───

const EVIDENCE_PREDICATES = new Map<string, number>([
  ['observed_sharp', 3],
  ['region_blurred_in', 2],
  ['scene_continuity_confirmed', 2],
  ['correspondence_confirmed', 2],
  ['known_detail_from', 3],
  ['known_detail_at', 3],
  ['known_detail', 2],
  ['joint_known', 4],
]);

export function parseFocusEvidenceTerm(text: string): Term {
  const s = text.trim();
  const m = /^([a-z][a-z0-9_]*)\(([^()]*)\)$/.exec(s);
  if (!m) throw new Error(`Invalid focus-evidence atom: ${text}`);
  const op = m[1];
  const arity = EVIDENCE_PREDICATES.get(op);
  if (arity === undefined) throw new Error(`Unknown focus-evidence predicate: ${op}`);
  const rawArgs = m[2].split(',').map((a) => a.trim()).filter((a) => a.length > 0);
  if (rawArgs.length !== arity) {
    throw new Error(`Predicate ${op} expects ${arity} args, got ${rawArgs.length}`);
  }
  return App(op, rawArgs.map((a) => V(a)));
}

export function printFocusEvidenceTerm(term: Term): string {
  if (term.kind === 'var') return term.name;
  if (term.kind === 'const') return term.value;
  return `${term.op}(${term.args.map(printFocusEvidenceTerm).join(', ')})`;
}

/**
 * Explicitly disclosed supplied foundation rules for provenance-preserving,
 * continuity/correspondence-gated evidence reasoning.
 */
export const COMPLEMENTARY_EVIDENCE_FOUNDATION: readonly {
  readonly name: string;
  readonly premises: readonly string[];
  readonly goal: string;
  readonly note: string;
}[] = Object.freeze([
  {
    name: 'ef01_retain_sharp',
    premises: ['observed_sharp(F, R, D)'],
    goal: 'known_detail_from(F, R, D)',
    note: 'A sharp observation in frame F establishes region R detail D with explicit frame-local provenance F.',
  },
  {
    name: 'ef02_initial_frame_detail',
    premises: ['known_detail_from(F, R, D)'],
    goal: 'known_detail_at(F, R, D)',
    note: 'A sharp observation in the queried frame F resolves region R at F without needing a cross-frame link.',
  },
  {
    name: 'ef03_cross_frame_single_transfer',
    premises: [
      'known_detail_from(F2, R, D)',
      'scene_continuity_confirmed(F1, F2)',
      'correspondence_confirmed(F1, F2)',
    ],
    goal: 'known_detail_at(F1, R, D)',
    note: 'Transfers a sharp observation from later frame F2 to target region R queried in F1 ONLY when both scene continuity and cross-frame correspondence are confirmed.',
  },
  {
    name: 'ef04_cross_frame_combine',
    premises: [
      'known_detail_from(F1, R1, D1)',
      'known_detail_from(F2, R2, D2)',
      'scene_continuity_confirmed(F1, F2)',
      'correspondence_confirmed(F1, F2)',
    ],
    goal: 'joint_known(R1, D1, R2, D2)',
    note: 'Combines sharp observations distributed across frames F1 and F2 ONLY when both scene continuity and cross-frame correspondence are confirmed.',
  },
]);

export function hydrateEvidenceFoundation(): DomainProblem[] {
  return COMPLEMENTARY_EVIDENCE_FOUNDATION.map((r) => ({
    name: r.name,
    premises: r.premises.map(parseFocusEvidenceTerm),
    goal: parseFocusEvidenceTerm(r.goal),
  }));
}

/**
 * Exact finite Horn-closure + consistency decider for `focus-evidence`:
 *   - Detects contradictory sharp observations for the same `(frame, region)`
 *     or across two frames whose continuity + correspondence are confirmed.
 *   - Computes the exact deductive closure under the 3 disclosed evidence laws.
 *   - Note: `region_blurred_in(F2, R)` NEVER erases or contradicts
 *     `observed_sharp(F1, R, D)` (defocus is not disappearance).
 */
export function createComplementaryEvidencePack(): DomainPack {
  const verifyInternal = (premises: readonly Term[], conclusion: Term): VerificationOutcome => {
    const sharpMap = new Map<string, string>(); // "F|R" -> D
    const knownFrom = new Set<string>(); // "F|R|D"
    const knownAt = new Set<string>(); // "F_anchor|R|D"
    const knownDetail = new Set<string>(); // "R|D"
    const continuity = new Set<string>(); // "F1|F2" (symmetric)
    const correspondence = new Set<string>(); // "F1|F2" (symmetric)
    const jointKnown = new Set<string>(); // "R1|D1|R2|D2"

    for (const p of premises) {
      if (p.kind !== 'app') continue;
      if (p.op === 'observed_sharp' && p.args.length === 3) {
        const [f, r, d] = p.args.map(atomSym);
        const key = `${f}|${r}`;
        const prev = sharpMap.get(key);
        if (prev !== undefined && prev !== d) {
          return {
            ok: false,
            label: 'REJECTED-invalid',
            decider: 'focus-evidence-horn',
            detail: `inconsistent-premises: contradictory sharp details (${prev} vs ${d}) for (${f}, ${r})`,
          };
        }
        sharpMap.set(key, d);
        knownFrom.add(`${f}|${r}|${d}`);
        knownAt.add(`${f}|${r}|${d}`);
        knownDetail.add(`${r}|${d}`);
      } else if (p.op === 'known_detail_from' && p.args.length === 3) {
        const [f, r, d] = p.args.map(atomSym);
        knownFrom.add(`${f}|${r}|${d}`);
        knownAt.add(`${f}|${r}|${d}`);
        knownDetail.add(`${r}|${d}`);
      } else if (p.op === 'known_detail_at' && p.args.length === 3) {
        knownAt.add(p.args.map(atomSym).join('|'));
      } else if (p.op === 'known_detail' && p.args.length === 2) {
        const [r, d] = p.args.map(atomSym);
        knownDetail.add(`${r}|${d}`);
      } else if (p.op === 'scene_continuity_confirmed' && p.args.length === 2) {
        const [f1, f2] = p.args.map(atomSym);
        continuity.add(`${f1}|${f2}`);
        continuity.add(`${f2}|${f1}`);
      } else if (p.op === 'correspondence_confirmed' && p.args.length === 2) {
        const [f1, f2] = p.args.map(atomSym);
        correspondence.add(`${f1}|${f2}`);
        correspondence.add(`${f2}|${f1}`);
      } else if (p.op === 'joint_known' && p.args.length === 4) {
        jointKnown.add(p.args.map(atomSym).join('|'));
      }
    }

    // Check cross-frame contradiction on same region when continuity & correspondence are confirmed,
    // and derive cross-frame single-region transfers + joint combinations ONLY under both links.
    const knownList = [...knownFrom].map((s) => s.split('|') as [string, string, string]);
    for (const [f2, r, d] of knownList) {
      for (const pair of continuity) {
        if (!correspondence.has(pair)) continue;
        const [fa, fb] = pair.split('|');
        if (fb === f2) {
          knownAt.add(`${fa}|${r}|${d}`);
        }
      }
    }
    for (let i = 0; i < knownList.length; i++) {
      for (let j = i + 1; j < knownList.length; j++) {
        const [f1, r1, d1] = knownList[i];
        const [f2, r2, d2] = knownList[j];
        const linked =
          f1 === f2 || (continuity.has(`${f1}|${f2}`) && correspondence.has(`${f1}|${f2}`));
        if (linked && r1 === r2 && d1 !== d2) {
          return {
            ok: false,
            label: 'REJECTED-invalid',
            decider: 'focus-evidence-horn',
            detail: `inconsistent-premises: incompatible details (${d1} vs ${d2}) for ${r1} across linked frames (${f1}, ${f2})`,
          };
        }
        if (linked) {
          jointKnown.add(`${r1}|${d1}|${r2}|${d2}`);
          jointKnown.add(`${r2}|${d2}|${r1}|${d1}`);
        }
      }
    }

    if (conclusion.kind !== 'app') {
      return { ok: false, label: 'REJECTED-invalid', decider: 'focus-evidence-horn', detail: 'Non-app conclusion' };
    }

    const args = conclusion.args.map(atomSym);
    let entailed = false;
    if (conclusion.op === 'known_detail_from' && args.length === 3) {
      entailed = knownFrom.has(args.join('|'));
    } else if (conclusion.op === 'known_detail_at' && args.length === 3) {
      entailed = knownAt.has(args.join('|'));
    } else if (conclusion.op === 'known_detail' && args.length === 2) {
      entailed = knownDetail.has(args.join('|'));
    } else if (conclusion.op === 'joint_known' && args.length === 4) {
      entailed = jointKnown.has(args.join('|'));
    } else if (premises.some((p) => termEquals(p, conclusion))) {
      entailed = true;
    }

    if (entailed) {
      return { ok: true, label: 'SOLVED-valid', decider: 'focus-evidence-horn' };
    }
    return {
      ok: false,
      label: 'REJECTED-invalid',
      decider: 'focus-evidence-horn',
      countermodel: {
        goal: printFocusEvidenceTerm(conclusion),
        reason: 'Goal not entailed by confirmed sharp observations and continuity/correspondence links',
      },
    };
  };

  return {
    id: 'focus-evidence',
    symmetricOps: ['scene_continuity_confirmed', 'correspondence_confirmed'],
    rewriteRelationOps: [],
    parse: parseFocusEvidenceTerm,
    print: printFocusEvidenceTerm,

    async verify(premises: readonly Term[], conclusion: Term): Promise<VerificationOutcome> {
      return verifyInternal(premises, conclusion);
    },

    async alphaGeneralize(
      rule: SchematicRule,
      verifyFn: (premises: readonly Term[], conclusion: Term) => Promise<VerificationOutcome>,
    ): Promise<{ ok: boolean; undecided?: boolean }> {
      const vars = new Set<string>();
      for (const p of rule.premises) collectVars(p, vars);
      collectVars(rule.conclusion, vars);
      const varList = [...vars].sort();

      const env = new Map<string, Term>();
      for (let i = 0; i < varList.length; i++) {
        env.set(varList[i], V(`fresh_ev_${i}`));
      }
      const instPremises = rule.premises.map((p) => substitute(p, env));
      const instConclusion = substitute(rule.conclusion, env);
      if (instPremises.some((p) => termEquals(p, instConclusion))) return { ok: false };
      const out = await verifyFn(instPremises, instConclusion);
      if (out.label === 'UNKNOWN-verifier') return { ok: false, undecided: true };
      return { ok: out.ok };
    },
  };
}
