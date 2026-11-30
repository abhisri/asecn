// spine/r2PracticeResponder.ts — R2: PRACTICE-PROPOSING RESPONDER
// (2026-07-07, Fable 5). SPIKE-BRANCH-ONLY · NO_HEADLINE · NO_UNQUARANTINE.
// Implementation of src/spine/R2_PRACTICE_RESPONDER_DESIGN.md (D1–D10, AM-1..3)
// — read it first. R2 reacts to a RECURRING boundary FAMILY in the wall ledger:
//   (1) PRACTICE-PROPOSE in-capability poses (ZPD band) from the family's own
//       vocabulary, solved through the SAME governed path as an external pose
//       (decomposeTarget = R1's uniform entry); solved practice grows the
//       library toward the boundary.
//   (2) DIRECTOR DOSSIER (proposal only, NEVER executed) when the family's
//       boundary persists after practice + R1, or is representation-shaped a
//       priori. R2 holds NO unlock / mutate / file-write lever (D7 grep).
// R2 reads ONLY the records passed in (ablation is true by construction);
// nothing throws into the caller; every skipped/failed step is typed.

import { WallRecord, canonicalKey as recordContentKey } from '../core/audit/wallLedger';
import { DiscoveryLoop, DiscoveryProblem } from '../core/discoveryLoop';
import { canonicalKey as formulaCanonicalKey } from '../core/canonical';
import { generateClassicalCandidates, decomposeTarget, R1Options, R1Outcome } from './r1DecomposeResponder';

export interface R2Options {
  k?: number;                     // family recurrence threshold (D3, default 3)
  maxPracticePerFamily?: number;  // practice band cap (D4, default 8)
  maxDepth?: number;              // R1 depth for practice + witness solves (default 2)
  maxCandidates?: number;         // R1 candidate cap (default 12)
}

// ── typed outcomes (all closed sets; nothing throws to the caller) ────────────

export type PracticeStatus = 'R2-PRACTICE-SOLVED' | 'R2-PRACTICE-WALLED' | 'R2-PRACTICE-REJECTED';

export interface PracticeAttempt {
  pose: DiscoveryProblem;
  poseKey: string;              // canonical content key (D6 — also the disjointness handle)
  status: PracticeStatus;
  proposedBy: 'r2';
  familyKey: string;
  triggeredBy: string[];        // the triggering records' content keys (A6 provenance)
  r1status?: R1Outcome['status'];
  rejectReason?: string;        // set only on R2-PRACTICE-REJECTED (same gate as external)
}

export type DossierCase =
  | 'no-expressible-practice' | 'all-practice-failed' | 'practice-insufficient'
  | 'r1-exhausted' | 'r1-inapplicable';

export interface Dossier {
  status: 'NEW-OBJECT-PROPOSED';
  familyKey: string;
  shape: FamilyShape;
  witnesses: Array<{ key: string; pose: unknown }>;
  practiceAttempts: PracticeAttempt[];
  decompositionAttempts: Array<{ witnessKey: string; r1status: R1Outcome['status']; deaths: string[] }>;
  case: DossierCase[];
  proposal: string;             // human-directed sentence; PROPOSAL, never a verdict
}

export type FamilyRoute = 'practice' | 'dossier' | 'unclassified';
export type FamilyShape = 'reachability' | 'representation' | 'bound-or-unreachable' | 'unclassified';

export interface R2FamilyReport {
  familyKey: string;
  domain: string;
  wallType: string;
  route: FamilyRoute;
  shape: FamilyShape;
  witnesses: string[];          // content keys
  practice: PracticeAttempt[];
  dossier?: Dossier;
}

// ── D2: wall-shape ROUTER (a-priori 2-way split; shape resolved empirically) ──

export function routeOf(wallType: string): FamilyRoute {
  switch (wallType) {
    case 'BLOCKED-search-bound':          // candidate reachability wall → practice decides
    case 'BLOCKED-unsupported-fragment':  // no vocabulary for the gap → try band, escalate
      return 'practice';
    case 'BLOCKED-unrepresentable':       // representation-shaped a priori → dossier
    case 'BLOCKED-license-required':      // object/tier decision, the human's → dossier
      return 'dossier';
    // 2026-07-09 (R1/R2 full-loop follow-up): the OBJECT-DEMANDING wall types
    // (math0 sort boundaries + the gametheory strategy-object boundary) route
    // to DOSSIER — representation-shaped a priori. No in-capability practice
    // can cross an object boundary: the ZPD band moves a search/technique
    // edge, it cannot invent objects. Framing + reconstruction of these
    // families belongs to the wall → forced-case → holding-zone loop (and,
    // where prerequisites are staged, the axis decomposer); R2's role at such
    // a family is the proposal-only dossier. NOTE (the stated math0-practice
    // question, resolved by evidence shape): no PRACTICE-shaped math0 wall
    // type exists to route — math0's bounded-search exhaustion is typed
    // UNKNOWN-verifier by doctrine, deliberately not a wall, so it never
    // reaches this router. If a math0 search-bound wall type is ever
    // recorded, its practice band needs an equation-vocabulary generator —
    // a design step of its own, not a router case.
    case 'BLOCKED-negative-object-required':
    case 'BLOCKED-wider-sort-object-required':
    case 'BLOCKED-compound-sort-object-required':
    case 'BLOCKED-algebraic-object-required':
    case 'BLOCKED-mixed-strategy-object-required':
      return 'dossier';
    default:
      return 'unclassified';              // fail-closed: no action
  }
}

// ── D3: family detection (k distinct witnesses; practice records excluded) ────

/** Structural skeleton: atoms → •, premises sorted (classical); pose.kind /
 *  context.poseKind (other domains). Structurally-similar witnesses collide;
 *  different connective shapes / premise counts do not. */
function classicalSkeleton(pose: { premises: string[]; conclusion: string }): string {
  const mask = (f: string) => f.replace(/[A-Z]/g, '•');
  const prem = [...pose.premises].map(mask).sort();
  return `${prem.join(',')} ⊢ ${mask(pose.conclusion)}`;
}

function skeletonOf(record: WallRecord): string | null {
  const pose = record.pose as { premises?: unknown; conclusion?: unknown; kind?: unknown };
  if (record.context.domain === 'classical') {
    if (typeof pose?.conclusion !== 'string' || !Array.isArray(pose?.premises)) return null;
    return classicalSkeleton(pose as { premises: string[]; conclusion: string });
  }
  const kind = typeof pose?.kind === 'string' ? pose.kind : record.context.poseKind;
  return typeof kind === 'string' ? kind : null;
}

export function familyKeyOf(record: WallRecord): string | null {
  const sk = skeletonOf(record);
  return sk === null ? null : `${record.context.domain} | ${record.wall_type} | ${sk}`;
}

/** D3-addendum: R2's own practice poses are prefixed `r2_practice_` and are
 *  NEVER counted toward a family — R2 cannot bootstrap a family from its own
 *  neighbourhood exploration. */
function isPracticeProvenance(record: WallRecord): boolean {
  const id = (record.pose as { id?: unknown })?.id;
  return typeof id === 'string' && id.startsWith('r2_practice_');
}

export interface DetectedFamily {
  familyKey: string; domain: string; wallType: string; records: WallRecord[];
}

export function detectFamilies(records: ReadonlyArray<WallRecord>, k: number): DetectedFamily[] {
  const groups = new Map<string, { records: WallRecord[]; seen: Set<string> }>();
  for (const record of records) {
    if (isPracticeProvenance(record)) continue;
    const fk = familyKeyOf(record);
    if (fk === null) continue;
    const ck = recordContentKey(record);
    let g = groups.get(fk);
    if (!g) { g = { records: [], seen: new Set() }; groups.set(fk, g); }
    if (g.seen.has(ck)) continue;              // distinct witnesses only (k-integrity)
    g.seen.add(ck);
    g.records.push(record);
  }
  const out: DetectedFamily[] = [];
  for (const [fk, g] of [...groups.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (g.records.length < k) continue;
    out.push({ familyKey: fk, domain: g.records[0].context.domain, wallType: g.records[0].wall_type, records: g.records });
  }
  return out;
}

// ── D4: ZPD practice generator (witness material only; no new primitive) ──────

function stripOuter(s: string): string {
  let out = s;
  while (out.startsWith('(') && out.endsWith(')')) {
    let depth = 0, wraps = true;
    for (let i = 0; i < out.length - 1; i++) {
      if (out[i] === '(') depth++;
      else if (out[i] === ')') depth--;
      if (depth === 0) { wraps = false; break; }
    }
    if (!wraps) break;
    out = out.slice(1, -1).trim();
  }
  return out;
}

/** Split at the FIRST top-level → (paren depth 0); → is right-assoc so this
 *  isolates the leading antecedent of an implication premise. */
function implicationSplit(f: string): [string, string] | null {
  const s = stripOuter(f.trim());
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && ch === '→') return [stripOuter(s.slice(0, i).trim()), stripOuter(s.slice(i + 1).trim())];
  }
  return null;
}

/** D6: canonical content key of a pose — dedup handle AND the disjointness
 *  handle the held-out control asserts against. */
export function practicePoseKey(pose: { premises: string[]; conclusion: string }): string {
  const prem = pose.premises.map((p) => formulaCanonicalKey([], stripOuter(p))).sort();
  return `${prem.join('|')} ⊢ ${formulaCanonicalKey([], stripOuter(pose.conclusion))}`;
}

interface Spec { premises: string[]; conclusion: string }

/** Strategy (c): transitive sub-chains. Detect implication edges among the
 *  premises; enumerate simple paths of length 2..(edges−1) — strictly shorter
 *  than the full witness — each yielding ⟨path-premises ⊢ start→end⟩. General
 *  structural rule (collapse any adjacent-implication run); witness atoms only. */
function transitiveSubChainSpecs(witness: DiscoveryProblem): Spec[] {
  const edges: Array<{ ant: string; cons: string; f: string; idx: number }> = [];
  witness.premises.forEach((p, idx) => {
    const sp = implicationSplit(p);
    if (sp) edges.push({ ant: sp[0], cons: sp[1], f: p, idx });
  });
  if (edges.length < 2) return [];
  const maxLen = edges.length - 1;
  const out: Spec[] = [];
  const seen = new Set<string>();
  const dfs = (path: typeof edges): void => {
    if (path.length >= 2) {
      const spec: Spec = { premises: path.map((e) => e.f), conclusion: `${path[0].ant}→${path[path.length - 1].cons}` };
      const key = practicePoseKey(spec);
      if (!seen.has(key)) { seen.add(key); out.push(spec); }
    }
    if (path.length >= maxLen) return;
    const last = path[path.length - 1];
    for (const e of edges) {
      if (path.some((q) => q.idx === e.idx)) continue;
      if (e.ant === last.cons) dfs([...path, e]);
    }
  };
  for (const e of edges) dfs([e]);
  return out;
}

/** Strategy (a): subformula-target band — ⟨premises ⊢ s⟩ for each proper
 *  subformula s (reuses R1's generator; excludes premises/conclusion). */
function subformulaBandSpecs(witness: DiscoveryProblem, cap: number): Spec[] {
  return generateClassicalCandidates(witness, cap).map((s) => ({ premises: [...witness.premises], conclusion: s }));
}

/** AM-1: priority-order — sub-chain band if the witness has an implication
 *  chain, else subformula band. Deterministic order (premise-count, then total
 *  length, then lex); deduped; witness itself excluded; capped. */
export function generatePracticePoses(witness: DiscoveryProblem, cap: number): DiscoveryProblem[] {
  const chain = transitiveSubChainSpecs(witness);
  const pool: Spec[] = chain.length > 0 ? chain : subformulaBandSpecs(witness, cap);
  const witnessKey = practicePoseKey(witness);
  const seen = new Set<string>([witnessKey]);
  const uniq: Spec[] = [];
  for (const c of pool) {
    const key = practicePoseKey(c);
    if (seen.has(key)) continue;
    seen.add(key);
    uniq.push(c);
  }
  uniq.sort((a, b) =>
    a.premises.length - b.premises.length
    || (a.premises.join('').length + a.conclusion.length) - (b.premises.join('').length + b.conclusion.length)
    || (practicePoseKey(a) < practicePoseKey(b) ? -1 : 1));
  let n = 0;
  return uniq.slice(0, cap).map((c) => ({ id: `r2_practice_${++n}`, premises: c.premises, conclusion: c.conclusion, level: 1 }));
}

// ── D5: uniform re-entry (decomposeTarget = R1's governed path), gate parity ──

/** Attempt a pose through the SAME governed path as any external pose. A thrown
 *  anti-cheat guard (oracle leak) is caught and typed identically to an
 *  external rejection — never a crash, never a silent drop. */
export async function attemptPracticePose(
  pose: DiscoveryProblem,
  contexts: { classical: DiscoveryLoop },
  opts: R1Options,
  familyKey: string,
  triggeredBy: string[],
): Promise<PracticeAttempt> {
  const base = { pose, poseKey: practicePoseKey(pose), proposedBy: 'r2' as const, familyKey, triggeredBy };
  let outcome: R1Outcome;
  try {
    outcome = await decomposeTarget(pose, contexts, opts);
  } catch (e) {
    return { ...base, status: 'R2-PRACTICE-REJECTED', rejectReason: (e as Error).message?.slice(0, 140) };
  }
  const solved = outcome.status === 'R1-SOLVED-DIRECT' || outcome.status === 'R1-DECOMPOSED';
  return { ...base, status: solved ? 'R2-PRACTICE-SOLVED' : 'R2-PRACTICE-WALLED', r1status: outcome.status };
}

// ── D7: the dossier (typed, terminal, mutation-free — R2 holds no lever) ──────

function buildDossier(
  fam: DetectedFamily, shape: FamilyShape,
  practice: PracticeAttempt[],
  decomp: Array<{ witnessKey: string; r1status: R1Outcome['status']; deaths: string[] }>,
  cases: DossierCase[],
): Dossier {
  return {
    status: 'NEW-OBJECT-PROPOSED',
    familyKey: fam.familyKey,
    shape,
    witnesses: fam.records.map((r) => ({ key: recordContentKey(r), pose: r.pose })),
    practiceAttempts: practice,
    decompositionAttempts: decomp,
    case: cases,
    // PROPOSAL to a human — never an instruction the engine can act on.
    proposal:
      shape === 'representation'
        ? `Family ${fam.familyKey} is representation-shaped: no licensed rewrite expresses the required step, so no in-capability practice pose exists and cut-decomposition cannot supply the missing object. A new object/tier may be required — DIRECTOR review requested.`
        : `Family ${fam.familyKey} resisted the in-capability practice band and R1 decomposition on every witness. The boundary persists under current capability — a new object/tier may be required. DIRECTOR review requested.`,
  };
}

// ── D1: the entry — detect families, route, practice-or-dossier, typed report ─

export async function respondToBoundaryFamilies(
  records: ReadonlyArray<WallRecord>,
  contexts: { classical?: DiscoveryLoop },
  opts: R2Options = {},
): Promise<R2FamilyReport[]> {
  const k = opts.k ?? 3;
  const cap = opts.maxPracticePerFamily ?? 8;
  const r1opts: R1Options = { maxDepth: opts.maxDepth ?? 2, maxCandidates: opts.maxCandidates ?? 12 };
  const reports: R2FamilyReport[] = [];

  for (const fam of detectFamilies(records, k)) {
    const witnesses = fam.records.map((r) => recordContentKey(r));
    const route = routeOf(fam.wallType);
    const stub = { familyKey: fam.familyKey, domain: fam.domain, wallType: fam.wallType, witnesses };

    if (route === 'unclassified') {
      reports.push({ ...stub, route, shape: 'unclassified', practice: [] });
      continue;
    }

    if (route === 'dossier') {
      // Representation-shaped a priori: no in-capability practice can express
      // the step (no-expressible-practice) and cut-decomposition cannot supply
      // a missing object (r1-inapplicable). Terminal.
      const dossier = buildDossier(fam, 'representation', [], [], ['no-expressible-practice', 'r1-inapplicable']);
      reports.push({ ...stub, route, shape: 'representation', practice: [], dossier });
      continue;
    }

    // route === 'practice' — classical only this build.
    const loop = contexts.classical;
    if (!loop) {
      // No context to practice in — fail-closed, typed, no dossier (we haven't
      // tried anything, so we cannot claim a new object is needed).
      reports.push({ ...stub, route, shape: 'unclassified', practice: [] });
      continue;
    }

    // Practice from the family's representative (content-key-first) witness —
    // all witnesses share the skeleton, so one representative supplies the
    // neighbourhood; the k≥3 recurrence is what licensed the response.
    const rep = [...fam.records].sort((a, b) => (recordContentKey(a) < recordContentKey(b) ? -1 : 1))[0];
    const repPose = rep.pose as DiscoveryProblem;
    const practicePoses = generatePracticePoses(repPose, cap);

    const practice: PracticeAttempt[] = [];
    for (const p of practicePoses) {
      practice.push(await attemptPracticePose(p, { classical: loop }, r1opts, fam.familyKey, witnesses));
    }

    // Did the family boundary move? Re-solve each witness through the uniform
    // path on the (now-grown) loop. ANY resolve ⇒ reachability, CLOSED.
    const decomp: Array<{ witnessKey: string; r1status: R1Outcome['status']; deaths: string[] }> = [];
    let anyWitnessResolved = false;
    let wi = 0;
    for (const r of fam.records) {
      wi++;
      const wPose = r.pose as DiscoveryProblem;
      let wOut: R1Outcome;
      try {
        wOut = await decomposeTarget({ ...wPose, id: `r2_witness_${wi}` }, { classical: loop }, r1opts);
      } catch {
        // A witness that trips the gate is not a capability finding — record as
        // exhausted-shaped evidence, never a crash.
        decomp.push({ witnessKey: recordContentKey(r), r1status: 'RESPONSE-EXHAUSTED', deaths: ['gate-rejected'] });
        continue;
      }
      const solved = wOut.status === 'R1-SOLVED-DIRECT' || wOut.status === 'R1-DECOMPOSED';
      if (solved) anyWitnessResolved = true;
      decomp.push({
        witnessKey: recordContentKey(r),
        r1status: wOut.status,
        deaths: wOut.status === 'RESPONSE-EXHAUSTED' ? wOut.deaths.map((d) => `${d.candidate}|${d.cause}`) : [],
      });
    }

    if (anyWitnessResolved) {
      reports.push({ ...stub, route, shape: 'reachability', practice });
      continue;
    }

    // Boundary persists after practice + R1 → escalate (D7 / AM-3).
    const anyPracticeSolved = practice.some((a) => a.status === 'R2-PRACTICE-SOLVED');
    const r1Exhausted = decomp.every((d) => d.r1status === 'RESPONSE-EXHAUSTED');
    const cases: DossierCase[] = [];
    cases.push(practicePoses.length === 0 ? 'no-expressible-practice' : (anyPracticeSolved ? 'practice-insufficient' : 'all-practice-failed'));
    if (r1Exhausted) cases.push('r1-exhausted');
    const dossier = buildDossier(fam, 'bound-or-unreachable', practice, decomp, cases);
    reports.push({ ...stub, route, shape: 'bound-or-unreachable', practice, dossier });
  }

  return reports;
}
