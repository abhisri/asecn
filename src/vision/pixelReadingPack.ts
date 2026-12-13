/**
 * DomainPacks for Pixel-Grounded OCR Observation Selection and Compositional
 * Visual/Spatial Reasoning over Shared `UniversalECN`.
 *
 * ZERO modifications to `src/core/` or `src/domains/spatialGeoPack.ts`.
 *
 * Supplies two domain-sliced `DomainPack` implementations:
 *   1. `createPixelObsPolicyPack` (`pixel-obs-policy`):
 *        Learns 1-step observation preferences (`inspect_native_crop` vs.
 *        `refocus_other_frame`) from pixel-measured overview features
 *        (`overview_edge_crisp` vs. `overview_edge_soft` + `ocr_unreadable`)
 *        with NO supplied `near`/`far` plane tags. Candidate rules are verified
 *        experimentally by running real local OCR on real rendered opaque
 *        calibration PNGs (overview vs. chosen action pixels).
 *   2. `createPixelSpatialPack` (`pixel-spatial`):
 *        Combines OCR-derived card text (`observed_ocr`), frame continuity and
 *        correspondence gates (`scene_continuity_confirmed`,
 *        `correspondence_confirmed`), and pixel-detected local containment
 *        (`covers_xy`) using 4 minimal 1-step foundation rules. Multi-level
 *        nested containment (`tray > box > sleeve > card`) exceeds shallow
 *        depth-2 cold search until `UniversalECN` climbs and retains a
 *        reusable composite rule during practice.
 */

import { App, K, Term, V, collectVars, substitute, termEquals } from '../core/term';
import { DomainPack, SchematicRule, VerificationOutcome } from '../core/domainPack';
import { DomainProblem } from '../core/universalEngine';
import {
  DEFAULT_OVERVIEW_SHARP_THRESHOLD,
  LocalOcrOptions,
  cropNormalizedBoxFromOpaquePng,
  measureBoxLaplacianEnergy,
  renderNestedTextScenePair,
  runLocalOcrOnOpaquePng,
} from './localOcrAdapter';

export type PixelObsActionName = 'inspect_native_crop' | 'refocus_other_frame';

export const SUPPLIED_PIXEL_OBS_ACTIONS: readonly PixelObsActionName[] = Object.freeze([
  'inspect_native_crop',
  'refocus_other_frame',
]);

const PIXEL_OBS_ACTION_SET = new Set<string>(SUPPLIED_PIXEL_OBS_ACTIONS);

function atomSym(t: Term): string {
  return t.kind === 'var' ? t.name : t.kind === 'const' ? t.value : '';
}

// ── Pack 1: Pixel-Measured Observation Policy Pack (`pixel-obs-policy`) ──────

const OBS_POLICY_PREDICATES = new Map<string, number>([
  ['ocr_unreadable', 1],
  ['overview_edge_crisp', 1],
  ['overview_edge_soft', 1],
  ['choose_obs', 2],
]);

export function parsePixelObsPolicyTerm(text: string): Term {
  const s = text.trim();
  const m = /^([a-z][a-z0-9_]*)\(([^()]*)\)$/.exec(s);
  if (!m) throw new Error(`Invalid pixel-obs-policy atom: ${text}`);
  const op = m[1];
  const arity = OBS_POLICY_PREDICATES.get(op);
  if (arity === undefined) throw new Error(`Unknown pixel-obs-policy predicate: ${op}`);
  const rawArgs = m[2].split(',').map((a) => a.trim()).filter((a) => a.length > 0);
  if (rawArgs.length !== arity) {
    throw new Error(`Predicate ${op} expects ${arity} args, got ${rawArgs.length}`);
  }
  const args: Term[] = rawArgs.map((arg, idx) => {
    if (op === 'choose_obs' && idx === 0) {
      if (!PIXEL_OBS_ACTION_SET.has(arg)) {
        throw new Error(`Unknown observation action: ${arg}`);
      }
      return K(arg);
    }
    return V(arg);
  });
  return App(op, args);
}

export function printPixelObsPolicyTerm(term: Term): string {
  if (term.kind === 'var') return term.name;
  if (term.kind === 'const') return term.value;
  return `${term.op}(${term.args.map(printPixelObsPolicyTerm).join(', ')})`;
}

export interface PixelObsPolicyPackOptions {
  readonly overviewSharpThreshold?: number;
  readonly ocrOptions?: LocalOcrOptions;
  /** Optional counter hook incremented on each real experimental OCR check. */
  readonly onCalibrationOcrCall?: () => void;
}

export function createPixelObsPolicyPack(
  options: PixelObsPolicyPackOptions = {},
): DomainPack {
  const overviewSharpThreshold =
    options.overviewSharpThreshold ?? DEFAULT_OVERVIEW_SHARP_THRESHOLD;
  const ocrOptions = options.ocrOptions ?? {};

  // Cache rendered calibration scene pairs so repeated verification calls do
  // not re-rasterize identical calibration pixels, while still executing real
  // OCR on every experimental verification check.
  const crispCalibration = renderNestedTextScenePair({
    stacks: [
      {
        tray: { id: 'cal_tray_1', rgb: [48, 98, 178] },
        box: { id: 'cal_box_1', rgb: [46, 148, 88] },
        sleeve: { id: 'cal_sleeve_1', rgb: [192, 62, 62] },
        cardId: 'cal_card_crisp',
        printedText: 'CODE B2',
        offsetX: 0.5,
        offsetY: 0.5,
      },
    ],
    targetStackIndex: 0,
    focusMode: 'frame1_sharp_frame2_blurred',
  });

  const softCalibration = renderNestedTextScenePair({
    stacks: [
      {
        tray: { id: 'cal_tray_2', rgb: [48, 98, 178] },
        box: { id: 'cal_box_2', rgb: [46, 148, 88] },
        sleeve: { id: 'cal_sleeve_2', rgb: [192, 62, 62] },
        cardId: 'cal_card_soft',
        printedText: 'CODE D4',
        offsetX: 0.5,
        offsetY: 0.5,
      },
    ],
    targetStackIndex: 0,
    focusMode: 'frame1_blurred_frame2_sharp',
  });

  return {
    id: 'pixel-obs-policy',
    symmetricOps: [],
    rewriteRelationOps: [],
    parse: parsePixelObsPolicyTerm,
    print: printPixelObsPolicyTerm,

    async verify(premises: readonly Term[], conclusion: Term): Promise<VerificationOutcome> {
      if (
        conclusion.kind !== 'app' ||
        conclusion.op !== 'choose_obs' ||
        conclusion.args.length !== 2 ||
        conclusion.args[0].kind !== 'const'
      ) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'pixel-obs-policy-ocr-verifier',
          detail: 'Conclusion must be choose_obs(inspect_native_crop | refocus_other_frame, region)',
        };
      }

      const action = conclusion.args[0].value as PixelObsActionName;
      if (!PIXEL_OBS_ACTION_SET.has(action)) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'pixel-obs-policy-ocr-verifier',
          detail: `Unsupported observation action: ${action}`,
        };
      }

      const targetRegion = atomSym(conclusion.args[1]);
      if (!targetRegion) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'pixel-obs-policy-ocr-verifier',
          detail: 'Target region must be an atomic symbol',
        };
      }

      // Check premise consistency across all regions first
      const crispRegions = new Set<string>();
      const softRegions = new Set<string>();
      let hasUnreadable = false;
      let hasCrisp = false;
      let hasSoft = false;

      for (const p of premises) {
        if (p.kind !== 'app' || p.args.length !== 1) continue;
        const reg = atomSym(p.args[0]);
        if (p.op === 'overview_edge_crisp') crispRegions.add(reg);
        if (p.op === 'overview_edge_soft') softRegions.add(reg);
        if (reg === targetRegion) {
          if (p.op === 'ocr_unreadable') hasUnreadable = true;
          if (p.op === 'overview_edge_crisp') hasCrisp = true;
          if (p.op === 'overview_edge_soft') hasSoft = true;
        }
      }

      for (const reg of crispRegions) {
        if (softRegions.has(reg)) {
          return {
            ok: false,
            label: 'REJECTED-invalid',
            decider: 'pixel-obs-policy-ocr-verifier',
            detail: `INCONSISTENT-PREMISES: Contradictory overview sharpness premises for region ${reg}`,
          };
        }
      }

      if (!hasUnreadable || (!hasCrisp && !hasSoft)) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'pixel-obs-policy-ocr-verifier',
          countermodel: {
            reason: 'Premises lack ocr_unreadable or pixel-measured overview sharpness feature',
          },
          detail: 'Incomplete observation-selection premises',
        };
      }

      const calScene = hasCrisp ? crispCalibration : softCalibration;
      const ovLap = measureBoxLaplacianEnergy(calScene.frame1OverviewPng, calScene.targetCardBox);
      const ovCrop = cropNormalizedBoxFromOpaquePng(
        calScene.frame1OverviewPng,
        calScene.targetCardBox,
      );
      options.onCalibrationOcrCall?.();
      const ovOcr = runLocalOcrOnOpaquePng(
        ovCrop.pngBuffer,
        'cal_f1_overview',
        'overview',
        ovCrop.cropRectPx,
        ocrOptions,
      );
      if (ovOcr.status === 'OCR-ERROR') {
        return {
          ok: false,
          label: 'UNKNOWN-verifier',
          decider: 'pixel-obs-policy-ocr-verifier',
          detail: `Calibration overview OCR error: ${ovOcr.error ?? 'unknown'}`,
        };
      }

      const expectedCrisp = ovLap.laplacianEnergy >= overviewSharpThreshold;
      if (hasCrisp !== expectedCrisp) {
        return {
          ok: false,
          label: 'UNKNOWN-verifier',
          decider: 'pixel-obs-policy-ocr-verifier',
          detail: `Calibration overview Laplacian (${ovLap.laplacianEnergy}) did not match premise class`,
        };
      }

      const candidateNativePng =
        action === 'inspect_native_crop' ? calScene.frame1NativePng : calScene.frame2NativePng;
      const candidateSourceKind =
        action === 'inspect_native_crop' ? 'native_crop' : 'refocus_crop';
      const candidateCrop = cropNormalizedBoxFromOpaquePng(
        candidateNativePng,
        calScene.targetCardBox,
      );
      options.onCalibrationOcrCall?.();
      const afterOcr = runLocalOcrOnOpaquePng(
        candidateCrop.pngBuffer,
        action === 'inspect_native_crop' ? 'cal_f1_native' : 'cal_f2_refocus',
        candidateSourceKind,
        candidateCrop.cropRectPx,
        ocrOptions,
      );
      if (afterOcr.status === 'OCR-ERROR') {
        return {
          ok: false,
          label: 'UNKNOWN-verifier',
          decider: 'pixel-obs-policy-ocr-verifier',
          detail: `Calibration post-action OCR error: ${afterOcr.error ?? 'unknown'}`,
        };
      }

      if (ovOcr.status === 'UNREADABLE' && afterOcr.status === 'READABLE') {
        return {
          ok: true,
          label: 'SOLVED-valid',
          decider: 'pixel-obs-policy-ocr-verifier',
          detail: `${action} resolved unreadable calibration region (ovLap=${ovLap.laplacianEnergy}) -> OCR "${afterOcr.normalizedText}" (${afterOcr.meanConfidence}%)`,
        };
      }

      return {
        ok: false,
        label: 'REJECTED-invalid',
        decider: 'pixel-obs-policy-ocr-verifier',
        countermodel: {
          action,
          overviewLaplacian: String(ovLap.laplacianEnergy),
          overviewStatus: ovOcr.status,
          afterStatus: afterOcr.status,
          afterRawText: afterOcr.combinedRawText,
        },
        detail: `${action} did not produce readable OCR text on calibration pixels (afterStatus=${afterOcr.status})`,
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

      for (const fresh of ['cal_reg_alpha', 'cal_reg_beta']) {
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

// ── Pack 2: Compositional OCR + Spatial Containment Pack (`pixel-spatial`) ───

const SPATIAL_OCR_PREDICATES = new Map<string, number>([
  ['observed_ocr', 3],
  ['scene_continuity_confirmed', 2],
  ['correspondence_confirmed', 2],
  ['covers_xy', 2],
  ['card_text_at', 3],
  ['holds_text_at', 3],
]);

export function parsePixelSpatialTerm(text: string): Term {
  const s = text.trim();
  const m = /^([a-z][a-z0-9_]*)\(([^()]*)\)$/.exec(s);
  if (!m) throw new Error(`Invalid pixel-spatial atom: ${text}`);
  const op = m[1];
  const arity = SPATIAL_OCR_PREDICATES.get(op);
  if (arity === undefined) throw new Error(`Unknown pixel-spatial predicate: ${op}`);
  const rawArgs = m[2].split(',').map((a) => a.trim()).filter((a) => a.length > 0);
  if (rawArgs.length !== arity) {
    throw new Error(`Predicate ${op} expects ${arity} args, got ${rawArgs.length}`);
  }
  return App(op, rawArgs.map((a) => V(a)));
}

export function printPixelSpatialTerm(term: Term): string {
  if (term.kind === 'var') return term.name;
  if (term.kind === 'const') return term.value;
  return `${term.op}(${term.args.map(printPixelSpatialTerm).join(', ')})`;
}

/**
 * Explicitly disclosed minimal 1-step foundation rules for OCR + planar
 * containment reasoning. Multi-level container chains (`tray > box > sleeve >
 * card`) require 4 chained steps from `observed_ocr` (or 3 steps from
 * `card_text_at`), exceeding shallow depth-2 cold search until `UniversalECN`
 * climbs and retains a reusable composite rule during practice.
 */
export const PIXEL_SPATIAL_FOUNDATION: readonly {
  readonly name: string;
  readonly premises: readonly string[];
  readonly goal: string;
  readonly note: string;
}[] = Object.freeze([
  {
    name: 'ps01_same_frame_ocr',
    premises: ['observed_ocr(F, C, T)'],
    goal: 'card_text_at(F, C, T)',
    note: 'A readable OCR observation of card C in frame F establishes card text T at anchor frame F.',
  },
  {
    name: 'ps02_cross_frame_ocr',
    premises: [
      'observed_ocr(F2, C, T)',
      'scene_continuity_confirmed(F1, F2)',
      'correspondence_confirmed(F1, F2)',
    ],
    goal: 'card_text_at(F1, C, T)',
    note: 'Transfers an OCR observation from refocused frame F2 to anchor frame F1 ONLY when both scene continuity and cross-frame correspondence are confirmed.',
  },
  {
    name: 'ps03_holder_covers_card',
    premises: ['card_text_at(F, C, T)', 'covers_xy(H, C)'],
    goal: 'holds_text_at(F, H, T)',
    note: 'If holder H directly covers card C with text T at frame F, then H holds text T at frame F.',
  },
  {
    name: 'ps04_lift_containment',
    premises: ['holds_text_at(F, Inner, T)', 'covers_xy(Outer, Inner)'],
    goal: 'holds_text_at(F, Outer, T)',
    note: 'Lifts held text T one containment level from Inner to an immediately covering Outer container.',
  },
]);

export function hydratePixelSpatialFoundation(): DomainProblem[] {
  return PIXEL_SPATIAL_FOUNDATION.map((r) => ({
    name: r.name,
    premises: r.premises.map(parsePixelSpatialTerm),
    goal: parsePixelSpatialTerm(r.goal),
  }));
}

/**
 * Exact finite Horn-closure + consistency decider for `pixel-spatial`:
 *   - Rejects contradictory OCR readings for the same `(frame, card)` or across
 *     frames whose continuity + correspondence are both confirmed.
 *   - Rejects reflexive or cyclic `covers_xy` containment graphs.
 *   - Computes exact deductive closure under the 4 minimal foundation laws and
 *     checks entailment of the conclusion.
 */
export function createPixelSpatialPack(): DomainPack {
  const verifyInternal = (premises: readonly Term[], conclusion: Term): VerificationOutcome => {
    const obsMap = new Map<string, string>(); // "F|C" -> T
    const cardTextAt = new Set<string>(); // "F|C|T"
    const cardTextAtMap = new Map<string, string>(); // "F|C" -> T
    const holdsTextAt = new Set<string>(); // "F|H|T"
    const continuity = new Set<string>(); // "F1|F2" (symmetric)
    const correspondence = new Set<string>(); // "F1|F2" (symmetric)
    const coversEdges = new Map<string, Set<string>>(); // outer -> Set<inner>

    for (const p of premises) {
      if (p.kind !== 'app') {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'pixel-spatial-horn-verifier',
          detail: 'Premise must be a predicate atom',
        };
      }
      const a = p.args.map(atomSym);
      if (p.op === 'observed_ocr' && a.length === 3) {
        const key = `${a[0]}|${a[1]}`;
        const prev = obsMap.get(key);
        if (prev !== undefined && prev !== a[2]) {
          return {
            ok: false,
            label: 'REJECTED-invalid',
            decider: 'pixel-spatial-horn-verifier',
            detail: `INCONSISTENT-PREMISES: Contradictory OCR readings for (${a[0]}, ${a[1]}): ${prev} vs ${a[2]}`,
          };
        }
        obsMap.set(key, a[2]);
      } else if (p.op === 'card_text_at' && a.length === 3) {
        const key = `${a[0]}|${a[1]}`;
        const prev = cardTextAtMap.get(key);
        if (prev !== undefined && prev !== a[2]) {
          return {
            ok: false,
            label: 'REJECTED-invalid',
            decider: 'pixel-spatial-horn-verifier',
            detail: `INCONSISTENT-PREMISES: Contradictory card_text_at for (${a[0]}, ${a[1]}): ${prev} vs ${a[2]}`,
          };
        }
        cardTextAtMap.set(key, a[2]);
        cardTextAt.add(`${a[0]}|${a[1]}|${a[2]}`);
      } else if (p.op === 'holds_text_at' && a.length === 3) {
        holdsTextAt.add(`${a[0]}|${a[1]}|${a[2]}`);
      } else if (p.op === 'scene_continuity_confirmed' && a.length === 2) {
        continuity.add(`${a[0]}|${a[1]}`);
        continuity.add(`${a[1]}|${a[0]}`);
      } else if (p.op === 'correspondence_confirmed' && a.length === 2) {
        correspondence.add(`${a[0]}|${a[1]}`);
        correspondence.add(`${a[1]}|${a[0]}`);
      } else if (p.op === 'covers_xy' && a.length === 2) {
        if (a[0] === a[1]) {
          return {
            ok: false,
            label: 'REJECTED-invalid',
            decider: 'pixel-spatial-horn-verifier',
            detail: `INCONSISTENT-PREMISES: Reflexive containment covers_xy(${a[0]}, ${a[1]}) is inconsistent`,
          };
        }
        let s = coversEdges.get(a[0]);
        if (!s) {
          s = new Set<string>();
          coversEdges.set(a[0], s);
        }
        s.add(a[1]);
      } else {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'pixel-spatial-horn-verifier',
          detail: `Unsupported premise atom: ${printPixelSpatialTerm(p)}`,
        };
      }
    }

    // Check acyclicity of covers_xy
    const visitState = new Map<string, number>(); // 1=visiting, 2=done
    const hasCycle = (node: string): boolean => {
      const st = visitState.get(node) ?? 0;
      if (st === 1) return true;
      if (st === 2) return false;
      visitState.set(node, 1);
      for (const next of coversEdges.get(node) ?? []) {
        if (hasCycle(next)) return true;
      }
      visitState.set(node, 2);
      return false;
    };
    for (const node of coversEdges.keys()) {
      if (hasCycle(node)) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'pixel-spatial-horn-verifier',
          detail: `INCONSISTENT-PREMISES: Cyclic covers_xy containment detected involving ${node}`,
        };
      }
    }

    // Check cross-frame OCR consistency when continuity + correspondence are confirmed
    const obsEntries = [...obsMap.entries()].map(([k, t]) => {
      const [f, c] = k.split('|');
      return { f, c, t };
    });
    for (let i = 0; i < obsEntries.length; i++) {
      for (let j = i + 1; j < obsEntries.length; j++) {
        const e1 = obsEntries[i];
        const e2 = obsEntries[j];
        if (
          e1.c === e2.c &&
          e1.t !== e2.t &&
          continuity.has(`${e1.f}|${e2.f}`) &&
          correspondence.has(`${e1.f}|${e2.f}`)
        ) {
          return {
            ok: false,
            label: 'REJECTED-invalid',
            decider: 'pixel-spatial-horn-verifier',
            detail: `INCONSISTENT-PREMISES: Contradictory OCR texts across linked frames (${e1.f}, ${e2.f}) for ${e1.c}: ${e1.t} vs ${e2.t}`,
          };
        }
      }
    }

    // Seed card_text_at from same-frame and confirmed cross-frame observed_ocr
    for (const e of obsEntries) {
      const sameKey = `${e.f}|${e.c}`;
      const existing = cardTextAtMap.get(sameKey);
      if (existing !== undefined && existing !== e.t) {
        return {
          ok: false,
          label: 'REJECTED-invalid',
          decider: 'pixel-spatial-horn-verifier',
          detail: `INCONSISTENT-PREMISES: Contradictory card text at (${e.f}, ${e.c}): ${existing} vs ${e.t}`,
        };
      }
      cardTextAtMap.set(sameKey, e.t);
      cardTextAt.add(`${e.f}|${e.c}|${e.t}`);

      for (const pair of continuity) {
        if (!correspondence.has(pair)) continue;
        const [f1, f2] = pair.split('|');
        if (f2 === e.f) {
          const anchorKey = `${f1}|${e.c}`;
          const prevAnchor = cardTextAtMap.get(anchorKey);
          if (prevAnchor !== undefined && prevAnchor !== e.t) {
            return {
              ok: false,
              label: 'REJECTED-invalid',
              decider: 'pixel-spatial-horn-verifier',
              detail: `INCONSISTENT-PREMISES: Contradictory cross-frame card text at (${f1}, ${e.c}): ${prevAnchor} vs ${e.t}`,
            };
          }
          cardTextAtMap.set(anchorKey, e.t);
          cardTextAt.add(`${f1}|${e.c}|${e.t}`);
        }
      }
    }

    // Build reverse lookup inner -> outers[]
    const reverseCovers = new Map<string, string[]>();
    for (const [outer, inners] of coversEdges.entries()) {
      for (const inner of inners) {
        let arr = reverseCovers.get(inner);
        if (!arr) {
          arr = [];
          reverseCovers.set(inner, arr);
        }
        arr.push(outer);
      }
    }

    // Close holds_text_at under ps03 and ps04 to fixed point
    for (const entry of cardTextAt) {
      const [f, c, t] = entry.split('|');
      for (const h of reverseCovers.get(c) ?? []) {
        holdsTextAt.add(`${f}|${h}|${t}`);
      }
    }

    let changed = true;
    while (changed) {
      changed = false;
      for (const entry of [...holdsTextAt]) {
        const [f, inner, t] = entry.split('|');
        for (const outer of reverseCovers.get(inner) ?? []) {
          const next = `${f}|${outer}|${t}`;
          if (!holdsTextAt.has(next)) {
            holdsTextAt.add(next);
            changed = true;
          }
        }
      }
    }

    // Check entailment of conclusion
    if (conclusion.kind !== 'app') {
      return {
        ok: false,
        label: 'REJECTED-invalid',
        decider: 'pixel-spatial-horn-verifier',
        detail: 'Conclusion must be a predicate atom',
      };
    }

    const ca = conclusion.args.map(atomSym);
    let entailed = false;
    if (conclusion.op === 'observed_ocr' && ca.length === 3) {
      entailed = obsMap.get(`${ca[0]}|${ca[1]}`) === ca[2];
    } else if (conclusion.op === 'card_text_at' && ca.length === 3) {
      entailed = cardTextAt.has(`${ca[0]}|${ca[1]}|${ca[2]}`);
    } else if (conclusion.op === 'holds_text_at' && ca.length === 3) {
      entailed = holdsTextAt.has(`${ca[0]}|${ca[1]}|${ca[2]}`);
    } else if (conclusion.op === 'covers_xy' && ca.length === 2) {
      entailed = coversEdges.get(ca[0])?.has(ca[1]) ?? false;
    } else if (conclusion.op === 'scene_continuity_confirmed' && ca.length === 2) {
      entailed = continuity.has(`${ca[0]}|${ca[1]}`);
    } else if (conclusion.op === 'correspondence_confirmed' && ca.length === 2) {
      entailed = correspondence.has(`${ca[0]}|${ca[1]}`);
    }

    if (entailed) {
      return {
        ok: true,
        label: 'SOLVED-valid',
        decider: 'pixel-spatial-horn-verifier',
        detail: `Entailed under pixel-spatial Horn closure: ${printPixelSpatialTerm(conclusion)}`,
      };
    }

    return {
      ok: false,
      label: 'REJECTED-invalid',
      decider: 'pixel-spatial-horn-verifier',
      countermodel: {
        unentailedConclusion: printPixelSpatialTerm(conclusion),
      },
      detail: `Not entailed under pixel-spatial Horn closure: ${printPixelSpatialTerm(conclusion)}`,
    };
  };

  return {
    id: 'pixel-spatial',
    symmetricOps: [],
    rewriteRelationOps: [],
    parse: parsePixelSpatialTerm,
    print: printPixelSpatialTerm,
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

      for (const tag of ['alpha', 'beta']) {
        const env = new Map<string, Term>();
        for (let i = 0; i < varList.length; i++) {
          env.set(varList[i], V(`${tag}_v${i}`));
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
