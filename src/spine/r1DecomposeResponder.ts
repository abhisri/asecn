// spine/r1DecomposeResponder.ts — R1: CROSS-DOMAIN RECURSIVE-SUBGOAL
// DECOMPOSITION (2026-07-07, Fable 5). SPIKE-BRANCH-ONLY · NO_HEADLINE.
// Implementation of src/spine/R1_DECOMPOSE_DESIGN.md (D1–D8) — read it first.
// Every solve goes through resolveOnSpine (the SAME governed path as an
// external pose); acceptance is a re-verified END-TO-END recomposition of the
// original target; anti-smuggling gates are judge-decided; failures are
// recorded deaths; exhaustion is typed. Classical generator implemented;
// math0 generator designed-not-built (D6, labelled PARTIAL).

import { WallRecord, canonicalKey as recordContentKey } from '../core/audit/wallLedger';
import { DiscoveryLoop, DiscoveryProblem } from '../core/discoveryLoop';
import { canonicalKey as formulaCanonicalKey } from '../core/canonical';
import { resolveOnSpine } from './reasoningSpineFacade';

export interface R1Options {
  /** Recursion depth cap (D5). Default 2: a depth-3-nested target needs two
   *  intermediates along a path and still closes. */
  maxDepth?: number;
  /** Candidate-M cap per decomposition node (D2). Default 12. */
  maxCandidates?: number;
}

export type DeathCause =
  | 'equivalent-to-target' | 'equivalent-to-premise'
  | 'left-child-failed' | 'right-child-failed'
  | 'recomposition-failed' | 'depth-capped';

export interface DecomposeDeath { candidate: string; cause: DeathCause; depth: number }

export type R1Outcome =
  | { status: 'R1-SOLVED-DIRECT'; target: string; provenance: string[] }
  | {
      status: 'R1-DECOMPOSED';
      target: string;
      intermediate: string;
      left: R1Outcome;                 // ⟨facts ⊢ M⟩
      right: R1Outcome;                // ⟨M ⊢ target⟩
      recompositionSolved: true;       // D4 — re-verified, never assumed
      deaths: DecomposeDeath[];
      tried: number;
      provenance: string[];
    }
  | { status: 'RESPONSE-EXHAUSTED'; target: string; deaths: DecomposeDeath[]; tried: number; provenance: string[] };

// ── D2: the classical value-space generator (subformula closure) ──────────────

/** Split a formula at its top-level binary connectives (paren depth 0). */
function topLevelParts(formula: string): string[] {
  const s = stripOuter(formula.trim());
  const parts: string[] = [];
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && (ch === '∧' || ch === '∨' || ch === '→')) {
      parts.push(s.slice(0, i), s.slice(i + 1));
      return parts.map((p) => stripOuter(p.trim()));
    }
  }
  return [];
}

function stripOuter(s: string): string {
  let out = s;
  while (out.startsWith('(') && out.endsWith(')')) {
    let depth = 0;
    let wraps = true;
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

function subformulasOf(formula: string, depth = 0, acc: Set<string> = new Set()): Set<string> {
  if (depth > 4) return acc;
  const norm = stripOuter(formula.trim());
  if (norm.length === 0) return acc;
  acc.add(norm);
  for (const part of topLevelParts(norm)) subformulasOf(part, depth + 1, acc);
  return acc;
}

/** D2: every candidate M is a value the pose itself carries. Deterministic
 *  order (length, then lexicographic); syntactic dedup via the existing
 *  classical canonical key; the pose's own premises/conclusion excluded
 *  syntactically here (judge-level equivalence gates follow in D3). */
export function generateClassicalCandidates(problem: DiscoveryProblem, cap: number): string[] {
  const pool = new Set<string>();
  for (const p of [...problem.premises, problem.conclusion]) {
    for (const sub of subformulasOf(p)) pool.add(sub);
  }
  const exclude = new Set([...problem.premises, problem.conclusion].map((f) => formulaCanonicalKey([], stripOuter(f))));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of [...pool].sort((a, b) => a.length - b.length || (a < b ? -1 : 1))) {
    const key = formulaCanonicalKey([], candidate);
    if (exclude.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
    if (out.length >= cap) break;
  }
  return out;
}

// ── D3: judge-decided equivalence (anti-smuggling) ────────────────────────────

export async function judgeEquivalent(loop: DiscoveryLoop, a: string, b: string): Promise<boolean> {
  const vs = loop.getLibrary().getVerificationService();
  const fwd = await vs.verifyDerivation({ premises: [a], conclusion: b });
  if (!fwd.valid) return false;
  const bwd = await vs.verifyDerivation({ premises: [b], conclusion: a });
  return bwd.valid;
}

// ── the recursive engine (D1, D4, D5) ─────────────────────────────────────────

let poseCounter = 0;
const subPose = (premises: string[], conclusion: string, tag: string): DiscoveryProblem =>
  ({ id: `r1_${tag}_${++poseCounter}`, premises, conclusion, level: 1 });

export async function decomposeTarget(
  problem: DiscoveryProblem,
  contexts: { classical: DiscoveryLoop },
  opts: R1Options = {},
  depth = 0,
): Promise<R1Outcome> {
  const maxDepth = opts.maxDepth ?? 2;
  const maxCandidates = opts.maxCandidates ?? 12;
  const loop = contexts.classical;
  const deaths: DecomposeDeath[] = [];

  // Baseline through the UNIFORM path. A1 wires any wall it hits into the
  // ledger — the provenance of everything below (D7).
  const baseline = await resolveOnSpine({ domain: 'classical', pose: problem, ctx: loop });
  const provenance: string[] = [];
  if (baseline.verdict === 'wall') {
    const last = WallLedgerLastKey();
    if (last !== null) provenance.push(last);
  }
  if (baseline.verdict === 'solved') {
    return { status: 'R1-SOLVED-DIRECT', target: problem.conclusion, provenance };
  }
  if (depth >= maxDepth) {
    deaths.push({ candidate: '(none)', cause: 'depth-capped', depth });
    return { status: 'RESPONSE-EXHAUSTED', target: problem.conclusion, deaths, tried: 0, provenance };
  }

  const candidates = generateClassicalCandidates(problem, maxCandidates);
  let tried = 0;
  for (const M of candidates) {
    tried++;
    // D3/AM-2: the gap must strictly narrow. With premises present the
    // narrowing is SEMANTIC and judge-decided (M restating target/facts is
    // the smuggling risk). For THEOREM poses (no premises) any two valid
    // intermediates are mutually entailing (≡ ⊤), so the honest narrowing
    // metric is STRUCTURAL — guaranteed by construction: every generated M
    // is a proper subformula, strictly smaller than the target.
    if (problem.premises.length > 0) {
      if (await judgeEquivalent(loop, M, problem.conclusion)) {
        deaths.push({ candidate: M, cause: 'equivalent-to-target', depth });
        continue;
      }
      let equivPremise = false;
      for (const premise of problem.premises) {
        if (await judgeEquivalent(loop, M, premise)) { equivPremise = true; break; }
      }
      if (equivPremise) {
        deaths.push({ candidate: M, cause: 'equivalent-to-premise', depth });
        continue;
      }
    }

    // ⟨facts ⊢ M⟩ — recursion allowed (D5).
    const left = await decomposeTarget(subPose(problem.premises, M, 'left'), contexts, opts, depth + 1);
    if (left.status === 'RESPONSE-EXHAUSTED') {
      deaths.push({ candidate: M, cause: 'left-child-failed', depth });
      continue;
    }
    // ⟨facts ∪ {M} ⊢ target⟩ — design amendment (recorded in
    // R1_DECOMPOSE_DESIGN.md): the narrowed gap keeps the original facts.
    // Sound by cut: facts ⊢ M and facts ∪ {M} ⊢ target give facts ⊢ target,
    // and the recomposition re-verifies exactly that end to end.
    const right = await decomposeTarget(subPose([...problem.premises, M], problem.conclusion, 'right'), contexts, opts, depth + 1);
    if (right.status === 'RESPONSE-EXHAUSTED') {
      deaths.push({ candidate: M, cause: 'right-child-failed', depth });
      continue;
    }
    // D4: recomposition — the ORIGINAL pose must now actually solve with the
    // techniques the children promoted into the live engine.
    const recheck = await resolveOnSpine({ domain: 'classical', pose: subPose(problem.premises, problem.conclusion, 'recompose'), ctx: loop });
    if (recheck.verdict !== 'solved') {
      deaths.push({ candidate: M, cause: 'recomposition-failed', depth });
      continue;
    }
    return {
      status: 'R1-DECOMPOSED', target: problem.conclusion, intermediate: M,
      left, right, recompositionSolved: true, deaths, tried, provenance,
    };
  }
  return { status: 'RESPONSE-EXHAUSTED', target: problem.conclusion, deaths, tried, provenance };
}

/** D7 helper: the content key of the most recent ledger record (the wall the
 *  baseline attempt just produced). Import-cycle-free local accessor. */
import { WallLedger } from '../core/audit/wallLedger';
function WallLedgerLastKey(): string | null {
  const records = WallLedger.getRecords();
  return records.length > 0 ? recordContentKey(records[records.length - 1]) : null;
}

/** Records-driven entry (D1): respond to CLASSICAL wall records — the A1
 *  evidence — decomposing each recorded pose; provenance = the records' own
 *  content keys. Non-classical records are out of this build's scope (D6). */
export async function respondToRecords(
  records: ReadonlyArray<WallRecord>,
  contexts: { classical: DiscoveryLoop },
  opts: R1Options = {},
): Promise<Array<{ triggeredBy: string; outcome: R1Outcome }>> {
  const out: Array<{ triggeredBy: string; outcome: R1Outcome }> = [];
  for (const record of records) {
    if (record.context.domain !== 'classical') continue;
    const pose = record.pose as DiscoveryProblem;
    if (typeof pose?.conclusion !== 'string' || !Array.isArray(pose?.premises)) continue;
    const key = recordContentKey(record);
    const outcome = await decomposeTarget({ ...pose, id: `r1_from_record_${out.length + 1}` }, contexts, opts);
    outcome.provenance.unshift(key);
    out.push({ triggeredBy: key, outcome });
  }
  return out;
}
