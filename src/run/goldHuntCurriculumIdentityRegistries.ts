// run/goldHuntCurriculumIdentityRegistries.ts — R1: the AUTHORITATIVE
// machine-readable curriculum identity registry PROPOSAL (final-authorities
// design §1; EXTENDED by the Run-1 final-authority-closure lane, 2026-07-13,
// design §5.A). Exact identities are retained where they can be derived from
// committed sources; aggregate and design-only rows are explicitly typed as
// non-exhaustive. The manifest must remain incomplete until every
// preregistered rung/law/technique/definition has an exact record — after
// this lane, the ONLY intentionally non-exact rows are the two G6/G7
// CONSERVATIVE DESIGN IDENTITIES (curriculum exclusions, not built rungs),
// whose adoption is the dated closed-basis decision proposal's subject.
//
// Closure rules added by the 2026-07-13 lane (each mechanical + documented):
//   1. classical L0–L6 — every markdown TABLE BODY ROW of the committed
//      curriculum authority `limo core/ECN_CAPABILITY_CURRICULUM.md` becomes
//      one exact identity (headers/separators excluded mechanically). This
//      is deliberately OVER-inclusive: over-inclusion makes §1.1 novelty
//      classification MORE conservative, never less.
//   2. math0 chunks B–H — per-chunk uniform label rules over committed
//      sources (the chunk-A `record('…')` precedent): B `'V<n> …'` literals;
//      C `t('C<n> …')` on the committed chunk-C spike; D–H `t('<X><n> …')`
//      on the freeze-pinned spikes.
//   3. laws + licensed definitions — the PROMOTED STATE is enumerated from
//      the spine runner's literal registration sites (registerDefinition
//      opNames + abstractSumLaw bases), with a cross-site consistency check
//      proving no other committed src/run registration site registers
//      anything outside that set (dynamic evaluator-local registrations are
//      out of scope by construction — they are not the promoted state).
//   4. gametheory G6/G7 — CONSERVATIVE DESIGN IDENTITIES pinned to the
//      committed preregistration: any candidate in mixed-strategy /
//      equilibrium territory at or beyond the built G5 boundary classifies
//      as curriculum-variant (conservative exclusion). NOT built rungs.

import * as fs from 'fs';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import { projectEqlevelPose, projectTsSegment, projectRuledNotation, SEGMENT_PROJECTOR_VERSION, RULED_NOTATION_VERSION, EXTRACTION_GOVERNED_CAP, SemanticProof, ProjectionProvenance, ProvenanceCoverageUnit } from './goldHuntSemanticProjectors';

const REPO = path.join(__dirname, '..', '..');
const LIMO = path.join(REPO, '..', 'limo-populated');
const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

export interface CurriculumIdentity {
  domain: 'classical' | 'math0' | 'gametheory';
  canonicalId: string;
  kind: 'rung' | 'pose' | 'law' | 'technique' | 'licensed-definition' | 'prereg-named-rung';
  sourcePath: string;
  sourceCommit: string;          // FULL 40-hex commit whose blob carries the identity
  sourceSha256: string;          // byte hash of that blob
  formalForms: string[];         // mechanically extracted/generated formal forms (may be empty)
  machineryClass?: string;       // typed classification when the item is machinery, not a comparable proposition
  content?: string;              // audit-facing raw content (premises ⊢ conclusion, body shape, …)
  blobVerified: boolean;         // the (commit, path) blob hashes to sourceSha256
  notes?: string[];
  coverageStatus?: 'exact-identity' | 'aggregate-only' | 'design-identity' | 'design-only-no-built-identity';
  /** Codex delta A (2026-07-13): whether this record's `content`/formalForms
   *  ARE the complete curriculum item ('full-content') or merely NAME it
   *  ('label-pointer'). Only full-content records can earn a mechanical
   *  disjointness verdict; a label pointer with no derived forms is an
   *  UNRESOLVED semantic capture and must keep completeness false. */
  semanticBasis?: 'full-content' | 'label-pointer';
  /** Codex delta A: the record's SEMANTIC coverage — identity-NAME agreement
   *  is never comparable-form closure. Computed mechanically by
   *  deriveSemanticCoverage (path 1) and independently re-derived by
   *  deriveExpectedSemanticCoverage (path 2). */
  semantic?: SemanticCoverage;
  /** OI-144 (design §2): sha256 of the captured `content` bytes — persisted
   *  so a reviewer can verify the capture without re-deriving it. */
  capturedContentSha256?: string;
  /** OI-144 (design §2): the frozen extraction rule that produced `content`. */
  extractionRule?: string;
}

export interface SemanticCoverage {
  status: 'form-bearing' | 'mechanically-disjoint' | 'unresolved-semantic-capture';
  /** normalized math0-grammar comparable forms derived from the record
   *  (OI-144 §11: a sorted MULTISET — duplicates preserved as the two-path
   *  agreement unit; the matcher dedupes downstream) */
  forms: string[];
  /** the MECHANICAL witness: extraction counts + parser refusals for
   *  disjointness; the pointer-gap statement for unresolved rows */
  witness: string;
  /** OI-144 §11.2 (design): the NON-VACUOUS disjointness receipt — required
   *  on every mechanically-disjoint row; "0 fragments parsed" is diagnostic
   *  only and never appears as a proof. */
  proof?: SemanticProof;
  /** ROUND 3 (design §13.3 R3-D): the projector's OWN coverage measure with
   *  its explicit unit — the source of the typed provenance's coveredCount. */
  covered?: { count: number; unit: ProvenanceCoverageUnit };
  /** ROUND 3 (design §13.3 R3-D): the CLOSED typed projection provenance,
   *  attached by the registry post-pass and validated by the manifest. */
  provenance?: ProjectionProvenance;
}

/** Codex delta A3 — the PATH-1 semantic extractor: candidate substrings are
 *  produced by splitting on characters OUTSIDE the math0 equation alphabet,
 *  then each fragment containing '=' is offered to the REAL candidate
 *  grammar (parseEquation). Disjointness is therefore checked BY THE
 *  GRAMMAR ITSELF, never asserted by a prose class. Returns the normalized
 *  parse successes plus the mechanical counts. */
export function extractSemanticForms(text: string): { forms: string[]; candidates: number; refused: number; unbounded: string | null } {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { parseEquation } = require('../domains/math0/ast') as typeof import('../domains/math0/ast');
  const { normalizeEquationString } = require('./goldHuntMath0EvaluatorCommissioning') as typeof import('./goldHuntMath0EvaluatorCommissioning');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const forms = new Set<string>();
  let candidates = 0;
  let refused = 0;
  let unbounded: string | null = null;
  // R-A SCOPING (round-2 reconciliation, recorded): the ruled-notation rule
  // applies ONLY inside math0 curriculum SEGMENT literals (projectTsSegment
  // handles it) — running it over generic string content fabricated math0
  // equations from PROPOSITIONAL arrows in classical rows (p → q is an
  // inference, not an equation).
  // R-C: UNBOUNDED-first fragment pass under the governed cap — the 120-char
  // window is an extraction AID below, never a completeness bound.
  for (const fragRaw of text.split(/[^A-Za-z0-9^*/+\-=() .]+/)) {
    const frag = fragRaw.trim().replace(/^[.\s]+|[.\s]+$/g, '');
    if (!frag.includes('=') || frag.length < 3) continue;
    if (frag.length > EXTRACTION_GOVERNED_CAP) {
      if (unbounded === null) unbounded = `an '='-bearing fragment of ${frag.length} characters exceeds the governed ${EXTRACTION_GOVERNED_CAP}-character cap — completeness cannot be claimed`;
      continue;
    }
    candidates++;
    try { forms.add(normalizeEquationString(frag)); } catch { refused++; }
  }
  // OI-144 (design §5 — extractor reconciliation): the fragment pass above
  // BREAKS forms whose surrounding label text shares the equation alphabet
  // (the 7 historical verdict disagreements and both form-set differences
  // were exactly such rows: extractor 2's window recovered `3 = (5 + v0)`
  // and `2 = (5 - 3)` from label text this splitter fragmented). A windowed
  // right-trim pass — extractor 1's OWN scan, independently coded from
  // extractor 2's — joins the fragment pass; both extractors share the
  // 120-character bound so neither can out-range the other.
  for (const line of text.split('\n')) {
    for (const m of line.matchAll(/[A-Za-z0-9()][A-Za-z0-9^*/+\-() .]{0,118}=[A-Za-z0-9^*/+\-() .]{1,118}/g)) {
      let win = m[0];
      while (win.includes('=')) {
        candidates++;
        try { forms.add(normalizeEquationString(win.trim())); break; }
        catch {
          refused++;
          const cut = Math.max(win.lastIndexOf(' '), win.length - 8);
          if (cut <= win.indexOf('=') + 1) break;
          win = win.slice(0, cut).trimEnd();
        }
      }
    }
  }
  return { forms: [...forms].sort(), candidates, refused, unbounded };
}

/** R-I (design §12.2): THE chunk-segment slicing authority — the final
 *  rung's segment ends at the first column-0 '}' line after its label; a
 *  MISSING delimiter is a TYPED failure, never an EOF fallback. Exported so
 *  the missing-delimiter control probes the rule directly. */
export function sliceChunkSegments(blob: string, labelRe: RegExp): { segments: Array<{ label: string; index: number; segment: string }> } | { failure: string } {
  const sites: Array<{ label: string; index: number }> = [];
  for (const m of blob.matchAll(labelRe)) sites.push({ label: m[1], index: m.index as number });
  const out: Array<{ label: string; index: number; segment: string }> = [];
  for (let i = 0; i < sites.length; i++) {
    if (i + 1 < sites.length) {
      out.push({ ...sites[i], segment: blob.slice(sites[i].index, sites[i + 1].index) });
    } else {
      const after = blob.slice(sites[i].index);
      const closer = /\n\}[^\n]*/.exec(after);
      if (closer === null) {
        return { failure: `the final rung's enclosing top-level delimiter (a column-0 '}' line) is ABSENT after the last label — segment capture fails typed (never an EOF fallback)` };
      }
      out.push({ ...sites[i], segment: after.slice(0, (closer.index as number) + closer[0].length + 1) });
    }
  }
  return { segments: out };
}

/** Codex delta A1/A3/A7 — compute one record's semantic coverage from its
 *  pinned content + formalForms under the documented basis:
 *  form-bearing (≥1 grammar-parsed form) → covered;
 *  full-content + zero parses → MECHANICALLY disjoint (grammar witness);
 *  label-pointer + zero parses → UNRESOLVED semantic capture (typed; keeps
 *  completeness false — the smallest unresolved basis is exactly these). */
export function deriveSemanticCoverage(id: Pick<CurriculumIdentity, 'content' | 'formalForms' | 'semanticBasis'>): SemanticCoverage {
  const pool = [id.content ?? '', ...id.formalForms].join('\n');
  const ex = extractSemanticForms(pool);
  // ROUND 3 (design §13.3 R3-B): an unprocessed over-cap relation region
  // keeps the row UNRESOLVED even when other forms were recovered first —
  // the recovered forms are PRESERVED (the conservative matcher still
  // receives them) but completeness is never claimed past the governed cap.
  if (ex.unbounded !== null) {
    return { status: 'unresolved-semantic-capture', forms: ex.forms, witness: `bounded-extraction incompleteness: ${ex.unbounded} — UNRESOLVED (fail-closed) even though ${ex.forms.length} recovered form(s) are preserved for the conservative matcher (${pool.length} characters scanned, ${ex.candidates} fragment(s) offered)`, covered: { count: pool.length, unit: 'characters' } };
  }
  if (ex.forms.length > 0) {
    return { status: 'form-bearing', forms: ex.forms, witness: `${ex.forms.length} normalized math0-grammar form(s) derived mechanically from the pinned record content (${ex.candidates} candidate fragment(s), ${ex.refused} parser refusal(s))`, covered: { count: pool.length, unit: 'characters' } };
  }
  if ((id.semanticBasis ?? 'label-pointer') === 'full-content') {
    // ROUND 2 (design §12.2 R-C/R-D): receipts bind REAL units — the scanned
    // character count plus either the refused-fragment tally or the closed
    // no-equality-character fact; synthetic counts are gone. (The over-cap
    // guard now runs FIRST, above — round 3.)
    const scanned = pool.length;
    const hasEq = pool.includes('=');
    return {
      status: 'mechanically-disjoint', forms: [],
      witness: hasEq
        ? `the COMPLETE record content (${scanned} characters) offered ${ex.candidates} candidate fragment(s) to the math0 grammar parser and every one was refused — no candidate-representable form exists in this record (grammar-checked disjointness, not a prose class)`
        : `the COMPLETE record content (${scanned} characters) contains NO equality character — no equation-shaped fragment can occur (closed structural fact)`,
      proof: {
        kind: 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION',
        projectorVersion: 'string-artifact-grammar-projection/v3',
        coveredCount: scanned,
        reason: hasEq
          ? `the artifact is a STRING of ${scanned} characters, completely scanned; every one of its ${ex.candidates} '='-bearing fragment(s) was offered to the production grammar and refused (${ex.refused} refusal(s)) — no candidate-comparable equation can occur in content the grammar refuses in full`
          : `the artifact is a STRING of ${scanned} characters, completely scanned; it contains no '=' character, so no equation-shaped fragment exists to offer — a closed structural fact, not a zero-observation`,
      },
      covered: { count: scanned, unit: 'characters' },
    };
  }
  return { status: 'unresolved-semantic-capture', forms: [], witness: `label/pointer record: the pinned content NAMES the curriculum item but does not carry its teachable forms; zero math0-grammar forms derivable (${ex.candidates} candidate fragment(s)) — semantic capture UNESTABLISHED; identity-name agreement is not comparable-form closure`, covered: { count: pool.length, unit: 'characters' } };
}

/** OI-144 §11.2: PATH-1 segment classification through the TypeScript-AST
 *  projector — constructor trees + literal-content extraction; INDIRECT
 *  equation evidence → UNRESOLVED; structural zero → the non-vacuous
 *  receipt. Text-zero alone never concludes anything.
 *  ROUND 3 (design §13.3 R3-B): an over-cap region keeps the row UNRESOLVED
 *  even when forms were recovered (they are PRESERVED); EXPORTED so the
 *  over-cap masking control probes the classification order directly. */
export function projectSegmentSemantic(segment: string, what: string, extraForms: string[] = [], fileContractSource?: string): SemanticCoverage {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const astP = require('../domains/math0/ast') as typeof import('../domains/math0/ast');
  const commishP = require('./goldHuntMath0EvaluatorCommissioning') as typeof import('./goldHuntMath0EvaluatorCommissioning');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const proj = projectTsSegment(
    segment,
    (t) => astP.parseEquation(t),
    (e2) => astP.printEquation(e2 as never),
    (raw) => commishP.normalizeEquationString(raw),
    (text) => extractSemanticForms(text),
    { fileContractSource },
  );
  const extras: string[] = [];
  for (const f of extraForms) { try { astP.parseEquation(f); extras.push(commishP.normalizeEquationString(f)); } catch { /* not an equation form */ } }
  const allForms = [...proj.forms, ...extras].sort();
  if (proj.indirect !== null) {
    return { status: 'unresolved-semantic-capture', forms: [], witness: `structural projection over ${what} found INDIRECT equation evidence that is not exhaustively resolvable in-segment (${proj.indirect}) — UNRESOLVED (fail-closed; ${proj.nodesVisited} AST nodes visited)`, covered: { count: proj.nodesVisited, unit: 'ast-nodes' } };
  }
  if (proj.unbounded !== null) {
    // R3-B: completeness cannot be claimed past the governed cap — even
    // when shorter forms were recovered first. The recovered forms are
    // PRESERVED for the conservative matcher.
    return { status: 'unresolved-semantic-capture', forms: allForms, witness: `bounded-extraction incompleteness over ${what}: ${proj.unbounded} — UNRESOLVED, never disjoint, even though ${allForms.length} recovered form(s) are preserved for the conservative matcher (${proj.nodesVisited} AST nodes visited)`, covered: { count: proj.nodesVisited, unit: 'ast-nodes' } };
  }
  if (allForms.length > 0) {
    return { status: 'form-bearing', forms: allForms, witness: `structural projection over ${what}: ${allForms.length} normalized form(s) recovered (constructor trees + literal content${extras.length > 0 ? ` + ${extras.length} generated formal instance(s)` : ''}; ${proj.nodesVisited} AST nodes visited, ${proj.literalCandidates} literal candidate(s), ${proj.literalRefusals} refusal(s))`, covered: { count: proj.nodesVisited, unit: 'ast-nodes' } };
  }
  return {
    status: 'mechanically-disjoint', forms: [],
    witness: `structural projection over ${what} completed with zero equations (${proj.nodesVisited} AST nodes visited, ${proj.literalCandidates} literal candidate(s) all refused)`,
    proof: { kind: 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION', projectorVersion: SEGMENT_PROJECTOR_VERSION, coveredCount: proj.nodesVisited, reason: `the complete committed segment was structurally covered by the TypeScript compiler AST (${proj.nodesVisited} nodes): no Eq-constructor tree, no parseable equation literal, and no indirect equation evidence exists — no candidate-comparable equation can occur (Option-B rule: the frozen candidate ontology is math0 equation/program pairs)` },
    covered: { count: proj.nodesVisited, unit: 'ast-nodes' },
  };
}

/** ROUND 3 (design §13.3 R3-E ii) — PATH-1 derivation of a registered law
 *  whose body is bound to `abstractLaw(<traceFn>())`: recover the CLOSED
 *  trace constructor trees from the trace function's committed body (this
 *  path's own bounded AST evaluation), feed PRODUCTION `abstractLaw` (a
 *  shared production authority, like the parser), render the parameter
 *  template through the closed renderer, and normalize. Any unavailable
 *  step keeps the row UNRESOLVED naming exactly that step. */
export function deriveRegisteredLawSemanticFromChain(committedBlob: string, siteName: string, traceFnName: string, bindText: string): SemanticCoverage {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const tsL = require('typescript') as typeof import('typescript');
  const astL = require('../domains/math0/ast') as typeof import('../domains/math0/ast');
  const commishL = require('./goldHuntMath0EvaluatorCommissioning') as typeof import('./goldHuntMath0EvaluatorCommissioning');
  const lawMod = require('../domains/math0/lawAbstraction') as typeof import('../domains/math0/lawAbstraction');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const unresolvedStep = (step: string, inspected: number): SemanticCoverage => ({
    status: 'unresolved-semantic-capture', forms: [],
    witness: `the registered body '${bindText.slice(0, 60)}' was followed through the committed chain ${traceFnName}() → abstractLaw(...) → register('${siteName}', …) but the step '${step}' is not mechanically available — UNRESOLVED with the unavailable step named (design §13.3 R3-E; no policy waiver, no asserted count)`,
    covered: { count: inspected, unit: 'ast-nodes' },
  });
  const start = committedBlob.indexOf(`function ${traceFnName}(`);
  if (start === -1) return unresolvedStep(`locating the committed 'function ${traceFnName}(' body`, 0);
  const endRel = committedBlob.indexOf('\n}', start);
  if (endRel === -1) return unresolvedStep(`bounding the committed '${traceFnName}' body (no closing delimiter)`, 0);
  const segment = committedBlob.slice(start, endRel + 2);
  const sf = tsL.createSourceFile('p1_trace_chain.ts', segment, tsL.ScriptTarget.ES2020, true, tsL.ScriptKind.TS);
  let nodes = 0;
  // closed constructor-tree evaluation (V/C/Add/Sub/Mul/Pow/Eq only — the
  // traces are CLOSED by contract; identifiers/bindings are not followed).
  const evalClosed = (n: import('typescript').Node): unknown | null => {
    let x = n;
    while (tsL.isParenthesizedExpression(x)) x = x.expression;
    if (!tsL.isCallExpression(x) || !tsL.isIdentifier(x.expression)) return null;
    const name = x.expression.text;
    if (name === 'V') { const a = x.arguments[0]; return x.arguments.length === 1 && a !== undefined && tsL.isStringLiteralLike(a) ? { kind: 'var', name: a.text } : null; }
    if (name === 'C') {
      const a = x.arguments[0];
      if (x.arguments.length !== 1 || a === undefined) return null;
      if (tsL.isNumericLiteral(a)) return { kind: 'const', value: Number(a.text) };
      if (tsL.isPrefixUnaryExpression(a) && a.operator === tsL.SyntaxKind.MinusToken && tsL.isNumericLiteral(a.operand)) return { kind: 'const', value: -Number(a.operand.text) };
      return null;
    }
    if (name === 'Add' || name === 'Sub' || name === 'Mul' || name === 'Pow' || name === 'Eq') {
      if (x.arguments.length !== 2) return null;
      const l = evalClosed(x.arguments[0]); const r = evalClosed(x.arguments[1]);
      if (l === null || r === null) return null;
      return name === 'Eq' ? { kind: 'eq', left: l, right: r } : { kind: name.toLowerCase(), left: l, right: r };
    }
    return null;
  };
  const traces: unknown[] = [];
  let sawUnclosedEq = false;
  const visit = (n: import('typescript').Node): void => {
    nodes++;
    if (tsL.isCallExpression(n) && tsL.isIdentifier(n.expression) && n.expression.text === 'Eq') {
      const t = evalClosed(n);
      if (t !== null) traces.push(t);
      else sawUnclosedEq = true;
      return;   // an Eq tree is atomic here — no nested Eq in the grammar
    }
    tsL.forEachChild(n, visit);
  };
  visit(sf);
  if (sawUnclosedEq) return unresolvedStep('recovering the trace constructor trees (a trace is not a closed V/C/Add/Sub/Mul/Pow/Eq tree)', nodes);
  if (traces.length < 3) return unresolvedStep(`recovering the trace constructor trees (${traces.length} closed trace(s) found; the doctrine minimum is 3)`, nodes);
  let law: import('../domains/math0/lawAbstraction').LawCandidate | null = null;
  try { law = lawMod.abstractLaw(traces as never); } catch (e) { return unresolvedStep(`production abstractLaw raised an exception (${e instanceof Error ? e.message.slice(0, 60) : 'non-Error raise'})`, nodes); }
  if (law === null) return unresolvedStep('production abstractLaw returned no candidate (fewer than 3 distinct traces)', nodes);
  let templateNodes = 0;
  let unrenderable: string | null = null;
  const render = (d: { op: string; [k: string]: unknown }): unknown | null => {
    templateNodes++;
    if (d.op === 'param') return { kind: 'var', name: `p${d.i as number}` };
    if (d.op === 'dconst') return { kind: 'const', value: d.v as number };
    if (d.op === 'dadd' || d.op === 'dsub') {
      const l = render(d.l as never); const r = render(d.r as never);
      return l === null || r === null ? null : { kind: d.op === 'dadd' ? 'add' : 'sub', left: l, right: r };
    }
    if (d.op === 'dapplyOp' && (d.opName === 'mul' || d.opName === 'pow')) {
      const l = render(d.l as never); const r = render(d.r as never);
      return l === null || r === null ? null : { kind: d.opName, left: l, right: r };
    }
    if (unrenderable === null) unrenderable = `op '${d.op}${d.op === 'dapplyOp' ? `:${String(d.opName)}` : ''}'`;
    return null;
  };
  const lhs = render(law.lhs as never);
  const rhs = render(law.rhs as never);
  if (lhs === null || rhs === null) return unresolvedStep(`rendering the law template (${unrenderable ?? 'unrenderable node'} has no closed grammar image)`, nodes + templateNodes);
  let form: string;
  try { form = commishL.normalizeEquationString(astL.printEquation({ kind: 'eq', left: lhs, right: rhs } as never)); }
  catch (e) { return unresolvedStep(`normalizing the rendered law template (${e instanceof Error ? e.message.slice(0, 50) : 'refused'})`, nodes + templateNodes); }
  return {
    status: 'form-bearing', forms: [form],
    witness: `registered-law chain derivation: ${traces.length} closed committed trace tree(s) recovered from 'function ${traceFnName}()' (${nodes} AST nodes), fed to PRODUCTION abstractLaw, and the arity-${law.arity} parameter template rendered through the closed renderer (${templateNodes} template nodes) — the law form is mechanically derived from the committed chain, never asserted (design §13.3 R3-E)`,
    covered: { count: nodes + templateNodes, unit: 'ast-nodes' },
  };
}

function gitShow(commit: string, rel: string, cwd: string = REPO): string | null {
  try { return execFileSync('git', ['show', `${commit}:${rel}`], { cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }); } catch { return null; }
}
function lastCommitOf(rel: string, cwd: string = REPO): string | null {
  try { return execFileSync('git', ['log', '-1', '--format=%H', '--', rel], { cwd, encoding: 'utf8' }).trim() || null; } catch { return null; }
}
function resolveBlobBySha(rel: string, wantSha: string, cwd: string = REPO): { commit: string; text: string } | null {
  let commits: string[] = [];
  try { commits = execFileSync('git', ['log', '--format=%H', '--', rel], { cwd, encoding: 'utf8' }).trim().split('\n').filter(Boolean); } catch { return null; }
  for (const c of commits) {
    const t = gitShow(c, rel, cwd);
    if (t !== null && sha256(t) === wantSha) return { commit: c, text: t };
  }
  return null;
}

// ── mechanical fold expansion (the licensed-mul definition's formal instances) ─
export function foldExpansion(varName: string, n: number): string {
  let acc = varName;
  for (let i = 1; i < n; i++) acc = `(${acc} + ${varName})`;
  return acc;
}

interface FreezeFamilies { body?: { families?: Array<{ familyId: string; sourceFile: string; sha256: string | null; frozenCommit?: string }> } }
interface NoveltyFreeze { body?: { entries?: Array<{ id: string; provenance: { sourceFiles: Array<{ path: string; sha256: string | null }> } }> } }

// ── 2026-07-13 closure rule 1: the classical curriculum authority ────────────

export const CLASSICAL_CURRICULUM_DOC = 'core/ECN_CAPABILITY_CURRICULUM.md';

const slugify = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);

export interface ClassicalCurriculumRow { canonicalId: string; section: string; cells: string[]; raw: string }

/** Mechanical rule 1: every markdown TABLE BODY ROW of the committed
 *  curriculum document is one identity. Header rows (first `|`-row of each
 *  block) and separator rows (dashes/colons only) are excluded mechanically.
 *  Over-inclusive by design — a conservative EXCLUSION universe. */
export function extractClassicalCurriculumRows(docText: string): ClassicalCurriculumRow[] {
  const rows: ClassicalCurriculumRow[] = [];
  const lines = docText.split('\n');
  let section = 'preamble';
  let inBlock = false;
  let blockRowIndex = 0;
  const idCounts = new Map<string, number>();
  for (const line of lines) {
    const h = /^#{2,3}\s+(.*)$/.exec(line);
    if (h !== null) { section = h[1].trim(); inBlock = false; continue; }
    if (!line.startsWith('|')) { inBlock = false; continue; }
    if (!inBlock) { inBlock = true; blockRowIndex = 0; }
    blockRowIndex++;
    if (blockRowIndex === 1) continue;                        // header row
    if (/^\|[\s:|-]+\|?\s*$/.test(line)) continue;            // separator row
    const cells = line.split('|').map((c) => c.trim()).filter((c, i, a) => !(c === '' && (i === 0 || i === a.length - 1)));
    if (cells.length === 0 || cells.every((c) => c === '')) continue;
    const base = `classical-curriculum:${slugify(section)}:${slugify(cells[0] || 'row')}`;
    const n = (idCounts.get(base) ?? 0) + 1;
    idCounts.set(base, n);
    rows.push({ canonicalId: n === 1 ? base : `${base}-${n}`, section, cells, raw: line.trim() });
  }
  return rows;
}

// ── 2026-07-13 closure rule 2: per-chunk uniform label rules (B–H) ───────────

/** The documented per-chunk mechanical label rule. Chunk A keeps its
 *  original `record('…')` rule (below, unchanged). */
/** ROUND 2 (R-G narrowing, recorded): the G6/G7 conservative-exclusion
 *  texts are REGISTRY-AUTHORED design identities — there is no committed
 *  source to re-derive them from. They are exported as frozen shared DATA
 *  so path 2 consumes the constants without consuming path-1 DERIVATION;
 *  the narrowed independence claim is recorded in design §12.2 R-G. */
export const GT_DESIGN_EXCLUSION_TEXTS: Record<'G6' | 'G7', string> = {
  G6: 'CONSERVATIVE CURRICULUM EXCLUSION (design identity, NOT a built rung): the preregistration names the game-theory ladder through G7; the built ladder ends at G5 (mixed support objects). Any candidate whose content lies in mixed-strategy equilibrium construction/verification territory at or beyond the built G5 boundary is classified curriculum-variant under §5.1\'s conservative rule — it can never be claimed novel against an unbuilt preregistered rung.',
  G7: 'CONSERVATIVE CURRICULUM EXCLUSION (design identity, NOT a built rung): the preregistration names the game-theory ladder through G7. Any candidate whose content lies in post-equilibrium game-theory territory (refinements, dynamics, or ladder extensions beyond G6) is classified curriculum-variant under §5.1\'s conservative rule — it can never be claimed novel against an unbuilt preregistered rung.',
};

export const CHUNK_RUNG_RULES: ReadonlyArray<{ chunk: string; src: string; pattern: string; freezePinned: boolean }> = [
  { chunk: 'math0-chunk-B', src: 'tests/math0_chunkB_codex_validation.test.ts', pattern: "'(V\\d+ [^']{3,400})'", freezePinned: true },
  { chunk: 'math0-chunk-C', src: 'tests/math0_chunkC_number_systems_spike.ts', pattern: "\\bt\\(\\s*'(C\\d+ [^']{3,400})'", freezePinned: false },
  { chunk: 'math0-chunk-D', src: 'tests/math0_chunkD_polynomial_depth_spike.ts', pattern: "\\bt\\(\\s*'(D\\d+ [^']{3,400})'", freezePinned: true },
  { chunk: 'math0-chunk-E', src: 'tests/math0_chunkE_functions_graphs_spike.ts', pattern: "\\bt\\(\\s*'(E\\d+ [^']{3,400})'", freezePinned: true },
  { chunk: 'math0-chunk-F', src: 'tests/math0_chunkF_limit_spike.ts', pattern: "\\bt\\(\\s*'(F\\d+ [^']{3,400})'", freezePinned: true },
  { chunk: 'math0-chunk-G', src: 'tests/math0_chunkG_differential_spike.ts', pattern: "\\bt\\(\\s*'(G\\d+ [^']{3,400})'", freezePinned: true },
  { chunk: 'math0-chunk-H', src: 'tests/math0_chunkH_integral_ftc_spike.ts', pattern: "\\bt\\(\\s*'(H\\d+ [^']{3,400})'", freezePinned: true },
];

/** Extract a chunk's ordered rung labels under its documented rule. */
export function extractChunkRungLabels(chunk: string, sourceText: string): string[] {
  const rule = CHUNK_RUNG_RULES.find((r) => r.chunk === chunk);
  if (rule === undefined) return [];
  const out: string[] = [];
  for (const m of sourceText.matchAll(new RegExp(rule.pattern, 'g'))) out.push(m[1]);
  return out;
}

// ── 2026-07-13 closure rule 3: the promoted law/definition enumeration ───────

export interface PromotedRegistrations {
  ops: string[];                 // literal registerDefinition opNames (spine)
  sumLawBases: string[];         // abstractSumLaw bases (spine)
  /** Codex delta A4 (2026-07-13): EVERY live registration API/site across
   *  ALL committed src/run sources — including LawRegistry.register calls
   *  (e.g. the showcase distributivity registration). Each site becomes an
   *  enumerated identity, never a silent omission. */
  lawRegistrySites: Array<{ name: string; src: string }>;
  crossSiteConsistent: boolean;  // no committed src/run literal site registers ops/bases outside the spine set
  crossSiteNotes: string[];
  scannedSources: string[];
}

const OP_SITE_RE = /registerDefinition\(\{\s*opName:\s*'(\w+)'/g;
const BASE_LIST_RE = /for \(const base of \[([^\]]+)\][^)]*\)[\s\S]{0,200}?abstractSumLaw\(base/;
// ROUND 2 (design §12.2 R-H): registration-site discovery is a REAL
// TypeScript-AST call-site enumeration — a `.register('name', …)` CALL
// EXPRESSION with a string-literal first argument. Text occurrences inside
// template literals / documentation strings are NOT registrations (the
// former regex matched this module's own doc string — the `site-name`
// scanner self-match — a row removed under the governed universe
// correction).
function enumerateRegisterCallSites(sourceText: string): string[] {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const ts3 = require('typescript') as typeof import('typescript');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const out: string[] = [];
  try {
    const sf = ts3.createSourceFile('lawscan.ts', sourceText, ts3.ScriptTarget.ES2020, true, ts3.ScriptKind.TS);
    const visit = (n: import('typescript').Node): void => {
      if (ts3.isCallExpression(n) && ts3.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'register') {
        const a = n.arguments[0];
        if (a !== undefined && ts3.isStringLiteralLike(a)) out.push(a.text);
      }
      ts3.forEachChild(n, visit);
    };
    visit(sf);
  } catch { /* unparseable source contributes no sites */ }
  return out;
}

/** Mechanical rule 3 (Codex-extended A4): the PROMOTED law/definition state
 *  is what the spine runner registers (literal sites). The cross-site sweep
 *  now covers EVERY committed src/run source and EVERY known registration
 *  API: registerDefinition opNames and abstractSumLaw bases must be subsets
 *  of the spine set, and every LawRegistry.register site is ENUMERATED as
 *  its own identity. */
export function enumeratePromotedRegistrations(
  readSrc: (rel: string) => string | null,
  listRunSources?: () => string[],
): PromotedRegistrations {
  const notes: string[] = [];
  const spine = readSrc('src/run/math0_spine_runner.ts');
  const ops: string[] = [];
  const bases: string[] = [];
  const lawRegistrySites: Array<{ name: string; src: string }> = [];
  if (spine === null) {
    notes.push('spine runner unreadable — promoted registration state cannot be enumerated');
    return { ops, sumLawBases: bases, lawRegistrySites, crossSiteConsistent: false, crossSiteNotes: notes, scannedSources: [] };
  }
  for (const m of spine.matchAll(OP_SITE_RE)) if (!ops.includes(m[1])) ops.push(m[1]);
  const baseList = BASE_LIST_RE.exec(spine);
  if (baseList !== null) for (const b of baseList[1].matchAll(/'(\w+)'/g)) if (!bases.includes(b[1])) bases.push(b[1]);
  if (ops.length === 0) notes.push('spine runner exposes ZERO literal registerDefinition opNames — rule 3 found nothing');
  if (bases.length === 0) notes.push('spine runner exposes ZERO abstractSumLaw bases — rule 3 found nothing');
  for (const name of enumerateRegisterCallSites(spine)) lawRegistrySites.push({ name, src: 'src/run/math0_spine_runner.ts' });
  let consistent = true;
  const sources = (listRunSources ?? (() => {
    try { return fs.readdirSync(path.join(REPO, 'src', 'run')).filter((f) => f.endsWith('.ts')).map((f) => `src/run/${f}`); } catch { return []; }
  }))().filter((rel) => rel !== 'src/run/math0_spine_runner.ts');
  for (const rel of sources) {
    const t = readSrc(rel);
    if (t === null) { notes.push(`cross-site source '${rel}' unreadable`); consistent = false; continue; }
    for (const m of t.matchAll(OP_SITE_RE)) {
      if (!ops.includes(m[1])) { notes.push(`cross-site '${rel}' registers literal op '${m[1]}' OUTSIDE the spine promoted set`); consistent = false; }
    }
    const bl = BASE_LIST_RE.exec(t);
    if (bl !== null) for (const b of bl[1].matchAll(/'(\w+)'/g)) {
      if (!bases.includes(b[1])) { notes.push(`cross-site '${rel}' abstracts sum-law base '${b[1]}' OUTSIDE the spine promoted set`); consistent = false; }
    }
    for (const name of enumerateRegisterCallSites(t)) lawRegistrySites.push({ name, src: rel });
  }
  return { ops, sumLawBases: bases, lawRegistrySites, crossSiteConsistent: consistent, crossSiteNotes: notes, scannedSources: ['src/run/math0_spine_runner.ts', ...sources] };
}

/** Build ALL curriculum identities. Every failure surfaces as a typed note +
 *  blobVerified:false — the manifest generator turns those into
 *  complete:false rows (never silent). */
/** OI-144 (design §2/§6 S4-S5): the injectable committed-blob seam. Every
 *  CAPTURE read of a committed blob inside the builder goes through this
 *  reader, so deletion (null) and changed bytes (hash mismatch) are typed by
 *  fixture, never by dirtying the tree. Default = the real `git show`. */
export interface IdentityBuildOptions {
  readCommittedBlob?: (commit: string, rel: string, cwd?: string) => string | null;
}

const sortedStringify = (v: unknown): string => JSON.stringify(v, (_k, val) =>
  val !== null && typeof val === 'object' && !Array.isArray(val)
    ? Object.fromEntries(Object.keys(val).sort().map((k) => [k, (val as Record<string, unknown>)[k]]))
    : val);

export function buildAllCurriculumIdentities(opts?: IdentityBuildOptions): { identities: CurriculumIdentity[]; buildNotes: string[] } {
  const readBlob = opts?.readCommittedBlob ?? ((commit: string, rel: string, cwd?: string) => gitShow(commit, rel, cwd ?? REPO));
  // ROUND 2 (design §12.2 R-E): EVERY committed-blob read in this build goes
  // through the ONE authority. Frozen-sha resolution walks history with
  // metadata queries but reads CONTENT only through the reader.
  const seamResolveBlobBySha = (rel: string, wantSha: string, cwd: string = REPO): { commit: string; text: string } | null => {
    let commits: string[] = [];
    try { commits = execFileSync('git', ['log', '--format=%H', '--', rel], { cwd, encoding: 'utf8' }).trim().split('\n').filter(Boolean); } catch { return null; }
    for (const c of commits) {
      const t = readBlob(c, rel, cwd);
      if (t !== null && sha256(t) === wantSha) return { commit: c, text: t };
    }
    return null;
  };
  const identities: CurriculumIdentity[] = [];
  const buildNotes: string[] = [];
  /** stamp a completed capture on a row (content already assigned). */
  const stampCapture = (id: CurriculumIdentity, rule: string): void => {
    id.extractionRule = rule;
    id.capturedContentSha256 = sha256(id.content ?? '');
    id.semanticBasis = 'full-content';
  };
  /** stamp a FAILED capture: the row stays enumerable but types UNRESOLVED
   *  with the failure witness (fail-closed; design §4). */
  const stampCaptureFailure = (id: CurriculumIdentity, rule: string, why: string): void => {
    id.extractionRule = `${rule}:CAPTURE-FAILED`;
    id.semanticBasis = 'label-pointer';
    id.semantic = { status: 'unresolved-semantic-capture', forms: [], witness: `capture-failure: ${why} — the complete committed content could not be recovered; the row stays UNRESOLVED (fail-closed)`, covered: { count: 0, unit: 'records' } };
  };
  // OI-144 §11.2: path-1 segment classification lives in the module-level
  // exported projectSegmentSemantic (round 3: exported + over-cap-first).
  /** independent change-detection for rows with no external freeze pin: the
   *  reader's bytes must reproduce the COMMIT's recorded blob OID (a
   *  metadata query — the content itself still flows only through the
   *  seam). A mismatch is a typed integrity failure, never silent capture
   *  of changed bytes (C7). */
  const gitBlobOidOf = (text: string): string =>
    createHash('sha1').update(`blob ${Buffer.byteLength(text, 'utf8')}\u0000`).update(text, 'utf8').digest('hex');
  const expectedBlobOid = (commit: string, rel: string, cwd: string = REPO): string | null => {
    try { return execFileSync('git', ['rev-parse', `${commit}:${rel}`], { cwd, encoding: 'utf8' }).trim() || null; } catch { return null; }
  };
  const committedBytesVerified = (commit: string, rel: string, text: string, cwd: string = REPO): boolean => {
    const want = expectedBlobOid(commit, rel, cwd);
    return want !== null && gitBlobOidOf(text) === want;
  };

  let benchFreeze: FreezeFamilies = {};
  try { benchFreeze = JSON.parse(fs.readFileSync(path.join(REPO, 'artifacts', 'gold_standard_benchmark_freeze.json'), 'utf8')); } catch (e) { buildNotes.push(`benchmark freeze unreadable (${e instanceof Error ? e.message : String(e)})`); }
  let noveltyFreeze: NoveltyFreeze = {};
  try { noveltyFreeze = JSON.parse(fs.readFileSync(path.join(REPO, 'artifacts', 'gold_standard_novelty_inventory_freeze.json'), 'utf8')); } catch (e) { buildNotes.push(`novelty freeze unreadable (${e instanceof Error ? e.message : String(e)})`); }
  const noveltyByPath = new Map<string, string | null>();
  for (const e of noveltyFreeze.body?.entries ?? []) for (const sf of e.provenance.sourceFiles) noveltyByPath.set(sf.path, sf.sha256);

  // ── classical L0–L6: identities from the classical-poc FROZEN blob ─────────
  const classical = (benchFreeze.body?.families ?? []).find((f) => f.familyId === 'classical-poc');
  if (classical?.sha256) {
    const frozen = seamResolveBlobBySha(classical.sourceFile, classical.sha256);
    if (frozen === null) buildNotes.push(`classical-poc frozen blob unresolvable (sha ${classical.sha256.slice(0, 12)}…)`);
    else {
      let n = 0;
      for (const m of frozen.text.matchAll(/id:\s*'([^']+)',\s*[\r\n]+\s*premises:\s*\[([^\]]*)\],\s*[\r\n]+\s*conclusion:\s*'([^']+)'/g)) {
        n++;
        const premises = m[2].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
        identities.push({
          domain: 'classical', canonicalId: `classical:${m[1]}`, kind: 'rung',
          sourcePath: classical.sourceFile, sourceCommit: frozen.commit, sourceSha256: classical.sha256,
          formalForms: [], machineryClass: 'propositional-not-core-comparable',
          content: `${premises.join(', ')} ⊢ ${m[3]}`, blobVerified: true,
          notes: ['propositional inference material — parseEquation refuses these forms (mechanical grammar witness)'],
        });
      }
      if (n === 0) buildNotes.push('classical-poc frozen blob yielded ZERO problem identities — extraction regex found nothing');
    }
  } else buildNotes.push('classical-poc family absent/sha-less in the benchmark freeze');

  // 2026-07-13 closure rule 1: the classical L0–L6 curriculum universe is
  // enumerated from the COMMITTED curriculum authority document — every
  // markdown table body row becomes one exact identity, and the former
  // aggregate sentinel becomes the exact BASIS row naming that enumeration.
  // (The frozen classical-poc family's 17 executable examples remain their
  // own exact rows above; they are benchmark coverage, not the universe.)
  {
    // AUTHORITY = the COMMITTED blob. The on-disk limo copy may carry the
    // unrelated (unadopted) reorganization edits — informational only.
    const docCommit = lastCommitOf(CLASSICAL_CURRICULUM_DOC, LIMO);
    const docBlob = docCommit === null ? null : readBlob(docCommit, CLASSICAL_CURRICULUM_DOC, LIMO);
    const docSha = docBlob === null ? 'UNREADABLE' : sha256(docBlob);
    const docVerified = docBlob !== null && docCommit !== null;
    if (!docVerified) {
      buildNotes.push(`classical curriculum authority '${CLASSICAL_CURRICULUM_DOC}' has no resolvable committed blob — the L0–L6 universe cannot be enumerated`);
    }
    const rows = docBlob === null ? [] : extractClassicalCurriculumRows(docBlob);
    if (docBlob !== null && rows.length === 0) buildNotes.push('classical curriculum authority yielded ZERO table body rows — extraction rule found nothing');
    for (const row of rows) {
      identities.push({
        domain: 'classical', canonicalId: row.canonicalId, kind: 'rung',
        sourcePath: `limo-populated/${CLASSICAL_CURRICULUM_DOC}`, sourceCommit: docCommit ?? 'UNRESOLVED', sourceSha256: docSha,
        formalForms: [], machineryClass: 'propositional-not-core-comparable',
        content: row.raw, blobVerified: docVerified,
        coverageStatus: 'exact-identity',
        notes: [`mechanically extracted table body row (section '${row.section}') of the committed classical curriculum authority — over-inclusive by design (conservative exclusion universe)`],
      });
    }
    identities.push({
      domain: 'classical', canonicalId: 'classical:L0-L6-universe', kind: 'rung',
      sourcePath: `limo-populated/${CLASSICAL_CURRICULUM_DOC}`, sourceCommit: docCommit ?? 'UNRESOLVED', sourceSha256: docSha,
      formalForms: [], machineryClass: 'classical-curriculum-universe-basis',
      content: `the classical L0–L6 curriculum universe is CLOSED by mechanical enumeration of the committed curriculum authority: ${rows.length} table-body-row identities under the documented rule (headers/separators excluded)`,
      blobVerified: docVerified && rows.length > 0,
      coverageStatus: 'exact-identity',
      notes: ['Formerly an aggregate sentinel (final-authorities R1). Closed 2026-07-13 by closure rule 1; the enumerated rows carry the universe, this row is its basis record.'],
    });
  }

  // ── math0 Tiers 0–6: the corrected frozen math-poc rung identities ─────────
  {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { buildMathPocProblems } = require('./goldHuntMath0EvaluatorCommissioning') as typeof import('./goldHuntMath0EvaluatorCommissioning');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { printEquation } = require('../domains/math0/ast') as typeof import('../domains/math0/ast');
    const bench = buildMathPocProblems();
    if (bench.ok) {
      // ROUND 2 (R-E): the family's own git resolution is re-verified
      // through THE reader — absence/mismatch types the rows, never a
      // silently-inherited blobVerified:true.
      const seamText = readBlob(bench.provenance.frozenCommit, bench.provenance.sourceFile, REPO);
      const seamOk = seamText !== null && sha256(seamText) === bench.provenance.sha256;
      if (!seamOk) buildNotes.push(`math-poc: the frozen family blob does not verify through the committed-content authority ('${bench.provenance.sourceFile}' @ ${bench.provenance.frozenCommit.slice(0, 12)}) — rows typed`);
      for (const { problemId, problem } of bench.problems) {
        const row: CurriculumIdentity = {
          domain: 'math0', canonicalId: `math0-foundation:${problemId}`, kind: 'rung',
          sourcePath: bench.provenance.sourceFile, sourceCommit: bench.provenance.frozenCommit, sourceSha256: bench.provenance.sha256,
          formalForms: [printEquation(problem.goal), ...problem.premises.map(printEquation)],
          content: `${problem.premises.map(printEquation).join(', ') || '(none)'} ⊢ ${printEquation(problem.goal)}`,
          blobVerified: seamOk,
        };
        if (!seamOk) stampCaptureFailure(row, 'math-poc-frozen-family/v1', `the frozen family blob is unreadable or hash-mismatched through the committed-content authority ('${bench.provenance.sourceFile}')`);
        identities.push(row);
      }
    } else buildNotes.push(`math-poc identities unavailable: ${bench.missing}`);
  }

  // ── math0 Tiers 0–6 (live ladder): the eqlevel typed pose registry ─────────
  {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const eq = require('./goldHuntEqlevelPoseRegistry') as typeof import('./goldHuntEqlevelPoseRegistry');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const astm = require('../domains/math0/ast') as typeof import('../domains/math0/ast');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const commish = require('./goldHuntMath0EvaluatorCommissioning') as typeof import('./goldHuntMath0EvaluatorCommissioning');
    const v = eq.verifyEqlevelRegistryAgainstFrozenBlob();
    if (v.ok && v.frozenCommit && v.frozenSha256) {
      // OI-144 §11.2 (C7): the committed-content seam is THE authority for
      // this class too — the frozen blob is re-read through the injectable
      // reader and byte-verified; absence → every row UNRESOLVED
      // (capture-failure); changed bytes → typed integrity, no projection.
      const eqRel = 'tests/math0_equation_level_integration_spike.ts';
      const seamBlob = readBlob(v.frozenCommit, eqRel, REPO);
      const seamOk = seamBlob !== null && sha256(seamBlob) === v.frozenSha256;
      if (seamBlob === null) buildNotes.push(`eqlevel: committed frozen blob unreadable through the content authority ('${eqRel}' @ ${v.frozenCommit.slice(0, 12)}) — every pose row stays typed UNRESOLVED`);
      else if (!seamOk) buildNotes.push(`eqlevel: INTEGRITY mismatch — the committed-read frozen-blob bytes do not reproduce sha ${v.frozenSha256.slice(0, 12)}… (rows flag blobVerified=false; no projection over changed bytes)`);
      for (const s of eq.EQLEVEL_POSE_REGISTRY) {
        const row: CurriculumIdentity = {
          domain: 'math0', canonicalId: `math0-eqlevel:${s.problemId}`, kind: 'pose',
          sourcePath: eqRel, sourceCommit: v.frozenCommit, sourceSha256: v.frozenSha256,
          formalForms: [], machineryClass: `live-ladder-pose:${s.role}`,
          content: '', blobVerified: seamOk,
          notes: ['pose payload and ordered pre-actions are typed in EQLEVEL_POSE_REGISTRY; full canonical payload/action comparison agrees with the frozen blob'],
        };
        if (seamBlob === null) {
          stampCaptureFailure(row, 'eqlevel-typed-payload/v1', `committed frozen blob unreadable through the content authority ('${eqRel}')`);
        } else if (!seamOk) {
          stampCaptureFailure(row, 'eqlevel-typed-payload/v1', `committed-read frozen-blob bytes do not reproduce the pinned sha ('${eqRel}')`);
        } else {
          try {
            const pose = s.buildPose();
            row.content = sortedStringify({ kind: s.kind, role: s.role, preActions: s.preActions ?? [], pose });
            stampCapture(row, 'eqlevel-typed-payload/v1');
            // OI-144 §11.2 (projector eqlevel-typed-projection/v2): the TYPED
            // runtime pose is projected per-kind — equations print through
            // the production printer; closed non-equation kinds earn the
            // artifact-kind receipt; malformed/unknown shapes stay UNRESOLVED.
            const proj = projectEqlevelPose(s.kind, s.role, pose, (e2) => astm.printEquation(e2 as never), (raw) => commish.normalizeEquationString(raw));
            row.semantic = { status: proj.status, forms: proj.forms, witness: proj.witness, covered: proj.covered, ...(proj.proof !== undefined ? { proof: proj.proof } : {}) };
          } catch (e) {
            stampCaptureFailure(row, 'eqlevel-typed-payload/v1', `pose reconstruction raised (${e instanceof Error ? e.message : String(e)})`);
          }
        }
        identities.push(row);
      }
    } else buildNotes.push(`eqlevel identities unavailable: ${v.why ?? 'verification failed'}`);
  }

  // ── math0 Chunks A–H: one identity per chunk, mined formal forms ───────────
  const CHUNKS: Array<{ id: string; src: string }> = [
    { id: 'math0-chunk-A', src: 'tests/math0_chunkA_codex_validation.test.ts' },
    { id: 'math0-chunk-B', src: 'tests/math0_chunkB_codex_validation.test.ts' },
    { id: 'math0-chunk-C', src: 'src/domains/math0/numberSystems.ts' },
    { id: 'math0-chunk-D', src: 'tests/math0_chunkD_polynomial_depth_spike.ts' },
    { id: 'math0-chunk-E', src: 'tests/math0_chunkE_functions_graphs_spike.ts' },
    { id: 'math0-chunk-F', src: 'tests/math0_chunkF_limit_spike.ts' },
    { id: 'math0-chunk-G', src: 'tests/math0_chunkG_differential_spike.ts' },
    { id: 'math0-chunk-H', src: 'tests/math0_chunkH_integral_ftc_spike.ts' },
  ];
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { parseEquation } = require('../domains/math0/ast') as typeof import('../domains/math0/ast');
  let labelSourceForContracts: string | undefined;
  for (const c of CHUNKS) {
    labelSourceForContracts = undefined;
    const pinned = noveltyByPath.get(c.src);
    if (pinned === undefined || pinned === null) { buildNotes.push(`${c.id}: source '${c.src}' not pinned by the novelty freeze`); continue; }
    const commit = lastCommitOf(c.src);
    const onDisk = (() => { try { return fs.readFileSync(path.join(REPO, c.src), 'utf8'); } catch { return null; } })();
    // ROUND 2 (R-E): the committed leg of carrier verification reads through
    // THE authority — a null reader must fail this class too.
    const seamCarrier = commit === null ? null : readBlob(commit, c.src, REPO);
    const verified = onDisk !== null && sha256(onDisk) === pinned && seamCarrier !== null && sha256(seamCarrier) === pinned;
    const forms: string[] = [];
    if (onDisk !== null) {
      for (const m of onDisk.matchAll(/'([^'\n]{3,80})'|"([^"\n]{3,80})"/g)) {
        const lit = (m[1] ?? m[2]).trim();
        if (!lit.includes('=')) continue;
        try { parseEquation(lit); forms.push(lit); } catch { /* not an equation literal */ }
      }
    }
    // NON-R2 §A + 2026-07-13 closure rule 2: chunk-A keeps its original
    // `record('…')` milestone rule; chunks B and D–H are enumerated under
    // their own documented uniform label rules over the SAME pinned source;
    // chunk C is enumerated from its committed spike donor (a separate
    // identity family below — this row remains the freeze-pinned chunk
    // source carrier and flips to exact when its rung family is non-empty.
    // OI-144 (design §2 R-CHUNK): rung labels AND their complete label-to-
    // next-label SEGMENTS are captured from the COMMITTED donor blob read
    // through the injectable seam — never the working tree. A missing blob
    // types every rung of the chunk UNRESOLVED (capture failure, S4); a blob
    // whose bytes do not reproduce the expected donor sha is an INTEGRITY
    // mismatch — rows flag blobVerified=false and stay UNRESOLVED rather
    // than silently capturing changed bytes (S5).
    const chunkRungs: Array<{ label: string; segment: string | null; failure: string | null; donorSrc: string; donorCommit: string | null; donorSha: string; donorVerified: boolean }> = [];
    {
      const donorSrc = c.id === 'math0-chunk-A' ? c.src : (CHUNK_RUNG_RULES.find((r) => r.chunk === c.id)?.src ?? c.src);
      const donorCommit = donorSrc === c.src ? commit : lastCommitOf(donorSrc);
      const committedText = donorCommit === null ? null : readBlob(donorCommit, donorSrc, REPO);
      // the expected donor sha: freeze-pinned sources → the novelty-freeze
      // pin; the chunk-C spike donor (not freeze-pinned) → its own committed
      // bytes, cross-checked against the on-disk copy as before.
      const onDiskDonor = donorSrc === c.src ? onDisk : (() => { try { return fs.readFileSync(path.join(REPO, donorSrc), 'utf8'); } catch { return null; } })();
      const expectedSha = donorSrc === c.src ? pinned : (onDiskDonor === null ? 'UNREADABLE' : sha256(onDiskDonor));
      const committedSha = committedText === null ? null : sha256(committedText);
      const integrityOk = committedText !== null && committedSha === expectedSha;
      const labelSource = committedText ?? onDiskDonor;   // enumeration fallback keeps rows typed, not absent
      labelSourceForContracts = committedText ?? undefined;   // R-B: file-level closed contracts come from the COMMITTED donor only
      if (committedText === null) buildNotes.push(`${c.id}: committed donor blob unreadable ('${donorSrc}' @ ${donorCommit?.slice(0, 12) ?? 'UNRESOLVED'}) — per-rung capture unavailable (rows stay typed UNRESOLVED)`);
      else if (!integrityOk) buildNotes.push(`${c.id}: INTEGRITY mismatch — the committed-read donor bytes hash ${String(committedSha).slice(0, 12)}… but the expected donor sha is ${String(expectedSha).slice(0, 12)}… (rows flag blobVerified=false; changed bytes are never captured)`);
      if (labelSource !== null) {
        const labelRe = c.id === 'math0-chunk-A' ? /record\('([^']{3,90})'/g : new RegExp((CHUNK_RUNG_RULES.find((r) => r.chunk === c.id) as { pattern: string }).pattern, 'g');
        // ROUND 2 (R-I): slicing goes through THE exported authority — a
        // missing final delimiter is a TYPED failure for every rung of the
        // chunk, never an EOF fallback.
        const sliced = sliceChunkSegments(labelSource, labelRe);
        const sliceFailure = 'failure' in sliced ? sliced.failure : null;
        const segs = 'segments' in sliced ? sliced.segments : [];
        const siteList = sliceFailure === null ? segs : (() => {
          const sites: Array<{ label: string; index: number; segment: null }> = [];
          for (const m of labelSource.matchAll(labelRe)) sites.push({ label: m[1], index: m.index as number, segment: null });
          return sites as unknown as typeof segs;
        })();
        for (const site of siteList) {
          const captureOk = committedText !== null && integrityOk && sliceFailure === null;
          chunkRungs.push({
            label: site.label,
            segment: captureOk ? (site as { segment: string }).segment : null,
            failure: committedText === null
              ? `committed donor blob unreadable ('${donorSrc}')`
              : (!integrityOk ? `committed-read donor bytes do not reproduce the expected sha ('${donorSrc}')`
                : (sliceFailure !== null ? sliceFailure : null)),
            donorSrc, donorCommit,
            donorSha: expectedSha,
            donorVerified: integrityOk,
          });
        }
        if (chunkRungs.length === 0) buildNotes.push(`${c.id}: documented label rule matched ZERO rungs on '${donorSrc}'`);
        if (sliceFailure !== null) buildNotes.push(`${c.id}: ${sliceFailure}`);
      }
    }
    const exactChunk = chunkRungs.length > 0;
    // ROUND 2 (design §12.2 R-D, option 1): the CARRIER row gets COMPLETE
    // captured content — the whole pinned source blob — plus an exhaustive
    // structural projection; an empty-content full-content claim is gone.
    const carrierRow: CurriculumIdentity = {
      domain: 'math0', canonicalId: c.id, kind: 'rung',
      sourcePath: c.src, sourceCommit: commit ?? 'UNRESOLVED', sourceSha256: pinned,
      formalForms: [...new Set(forms)],
      machineryClass: forms.length === 0 ? 'chunk-machinery-no-formal-equation-literals' : undefined,
      blobVerified: verified,
      coverageStatus: exactChunk ? 'exact-identity' : 'aggregate-only',
      notes: [
        exactChunk
          ? `fully enumerated: ${chunkRungs.length} rung identities extracted mechanically under the documented ${c.id === 'math0-chunk-A' ? "record('…') milestone" : 'closure-rule-2 label'} rule; this row carries the chunk's mined comparable forms`
          : `Aggregate record: no documented mechanical rung rule matched '${c.src}' — a typed per-chunk rung registry remains unformalized (typed).`,
        ...(verified ? [] : [`${c.id}: blob verification failed (on-disk/commit vs novelty-freeze sha)`]),
      ],
    };
    {
      const carrierBlob = commit === null ? null : readBlob(commit, c.src, REPO);
      const carrierOk = carrierBlob !== null && sha256(carrierBlob) === pinned;
      if (carrierBlob === null) stampCaptureFailure(carrierRow, 'chunk-carrier-whole-blob/v1', `committed carrier blob unreadable ('${c.src}')`);
      else if (!carrierOk) stampCaptureFailure(carrierRow, 'chunk-carrier-whole-blob/v1', `committed-read carrier bytes do not reproduce the novelty-freeze pin ('${c.src}')`);
      else {
        carrierRow.content = carrierBlob;
        stampCapture(carrierRow, 'chunk-carrier-whole-blob/v1');
        carrierRow.semantic = projectSegmentSemantic(carrierBlob, `the complete pinned '${c.id}' carrier source`, [], carrierBlob);
      }
    }
    identities.push(carrierRow);
    let rn = 0;
    for (const rung of chunkRungs) {
      rn++;
      const slug = rung.label.split(' ')[0].toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const row: CurriculumIdentity = {
        domain: 'math0', canonicalId: `${c.id}:r${String(rn).padStart(2, '0')}-${slug}`, kind: 'rung',
        sourcePath: rung.donorSrc, sourceCommit: rung.donorCommit ?? 'UNRESOLVED', sourceSha256: rung.donorSha,
        formalForms: [], machineryClass: 'chunk-validation-milestone-not-core-comparable',
        content: rung.label, blobVerified: rung.donorVerified,
        coverageStatus: 'exact-identity',
        notes: [c.id === 'math0-chunk-A'
          ? 'mechanically extracted from the ordered record(…) milestone labels of the pinned chunk source'
          : `mechanically extracted under the documented closure-rule-2 label rule from '${rung.donorSrc}'`],
      };
      if (rung.segment !== null) {
        row.content = rung.segment;
        stampCapture(row, 'chunk-label-segment/v1');
        row.semantic = projectSegmentSemantic(rung.segment, `the committed '${c.id}' rung segment`, [], labelSourceForContracts);
      } else {
        stampCaptureFailure(row, 'chunk-label-segment/v1', rung.failure ?? 'segment capture unavailable');
      }
      identities.push(row);
    }
    if (!verified) buildNotes.push(`${c.id}: blob verification failed`);
  }

  // ── law records + licensed definitions: 2026-07-13 closure rule 3 ─────────
  // The PROMOTED state is enumerated mechanically from the spine runner's
  // literal registration sites, with a cross-site consistency check proving
  // no other committed src/run literal site registers outside that set. The
  // identity rows below are exact iff the enumeration reproduces them AND
  // consistency holds; any disagreement keeps them aggregate with the typed
  // reason (fail-closed).
  const promoted = enumeratePromotedRegistrations((rel) => { try { return fs.readFileSync(path.join(REPO, rel), 'utf8'); } catch { return null; } });
  for (const n of promoted.crossSiteNotes) buildNotes.push(`promoted-registration enumeration: ${n}`);
  const lawDefClosed = promoted.crossSiteConsistent
    && ['mul', 'pow', 'div'].every((o) => promoted.ops.includes(o)) && promoted.ops.length === 3
    && ['one', 'i', 'i2'].every((b) => promoted.sumLawBases.includes(b)) && promoted.sumLawBases.length === 3;
  if (!lawDefClosed) buildNotes.push(`promoted-registration enumeration does NOT close the law/definition universe (ops=[${promoted.ops.join(',')}], bases=[${promoted.sumLawBases.join(',')}], consistent=${promoted.crossSiteConsistent}) — law/def rows stay aggregate`);
  const lawDefStatus: CurriculumIdentity['coverageStatus'] = lawDefClosed ? 'exact-identity' : 'aggregate-only';
  const lawDefNote = lawDefClosed
    ? `closure rule 3 (2026-07-13): the promoted state is exactly ops {${promoted.ops.join(', ')}} + sum-law bases {${promoted.sumLawBases.join(', ')}} + the mul-definition family, enumerated from the spine runner's literal registration sites with cross-site consistency verified (no other committed src/run literal site registers outside this set; dynamic evaluator-local registrations are out of scope by construction)`
    : 'promoted-registration enumeration incomplete — see build notes (typed)';
  for (const base of promoted.sumLawBases.length > 0 ? promoted.sumLawBases : ['one', 'i', 'i2']) {
    const src = 'src/domains/math0/integralObjects.ts';
    const pinned = noveltyByPath.get(src) ?? null;
    const commit = lastCommitOf(src);
    const row: CurriculumIdentity = {
      domain: 'math0', canonicalId: `math0-law:sum-${base}`, kind: 'law',
      sourcePath: src, sourceCommit: commit ?? 'UNRESOLVED', sourceSha256: pinned ?? 'UNPINNED',
      formalForms: [], machineryClass: 'sum-law-closed-form-requires-mul-div (non-core witness)',
      content: `abstractSumLaw('${base}') — earned through instances, never seeded`,
      blobVerified: false,
      coverageStatus: lawDefStatus,
      notes: [lawDefNote],
    };
    // OI-144 (design §2 R-LAW-SUM): capture the committed abstractSumLaw
    // construction segment (the top-level function region) plus the base
    // tag, from the seam-read committed blob verified against the pin.
    const committed = pinned !== null && commit !== null ? readBlob(commit, src, REPO) : null;
    row.blobVerified = committed !== null && sha256(committed) === pinned;
    if (committed === null) stampCaptureFailure(row, 'sum-law-source-segment/v1', `committed blob unreadable ('${src}')`);
    else if (!row.blobVerified) stampCaptureFailure(row, 'sum-law-source-segment/v1', `committed-read bytes do not reproduce the novelty-freeze pin ('${src}')`);
    else {
      const start = committed.indexOf('export function abstractSumLaw');
      const endRel = start === -1 ? -1 : committed.indexOf('\n}', start);
      if (start === -1 || endRel === -1) stampCaptureFailure(row, 'sum-law-source-segment/v1', 'abstractSumLaw construction segment not found in the committed blob');
      else {
        row.content = `${committed.slice(start, endRel + 2)}\n// captured for base: '${base}'`;
        stampCapture(row, 'sum-law-source-segment/v1');
        row.semantic = projectSegmentSemantic(row.content, `the committed abstractSumLaw construction segment (base '${base}')`);
      }
    }
    identities.push(row);
  }
  {
    const src = 'src/domains/math0/lawAbstraction.ts';
    const pinned = noveltyByPath.get(src) ?? null;
    const commit = lastCommitOf(src);
    identities.push({
      domain: 'math0', canonicalId: 'math0-law:mul-definition-family', kind: 'law',
      sourcePath: src, sourceCommit: commit ?? 'UNRESOLVED', sourceSha256: pinned ?? 'UNPINNED',
      formalForms: [2, 3, 4, 5].map((n) => `x * ${n} = ${foldExpansion('x', n)}`),
      content: 'abstracted iterated-add definition law (LawCandidate lhs=rhs over DefExpr)',
      blobVerified: pinned !== null && commit !== null && (() => { const t = readBlob(commit, src, REPO); return t !== null && sha256(t) === pinned; })(),
      coverageStatus: lawDefStatus,
      notes: ['formal instances generated mechanically by foldExpansion (n=2..5); mul-sided → non-core witnesses', lawDefNote],
    });
  }
  {
    const src = 'src/run/math0_spine_runner.ts';
    const commit = lastCommitOf(src);
    const committedSpine = commit === null ? null : readBlob(commit, src, REPO);
    // OI-144: committed-blob pin (see the law-site rows above).
    const hash = committedSpine === null ? 'UNRESOLVED' : sha256(committedSpine);
    const DEF_META: Record<string, { forms: string[]; cls?: string; note: string }> = {
      mul: { forms: [2, 3, 4, 5].map((n) => `x * ${n} = ${foldExpansion('x', n)}`), note: 'MUL_BODY = diterate(add, P0, P1) — fold cash-outs generated mechanically' },
      pow: { forms: [], cls: 'dependency-bearing-definition-body', note: 'POW_BODY delegates to the canonical ITERATE(MUL,P0,P1) authority; MUL must be a live dependency' },
      div: { forms: [], cls: 'while-fold-program-not-expression-definition', note: 'DIV_BODY is a WhileFoldProgram (guarded repeated subtraction) — machinery, not an expression definition' },
    };
    for (const op of promoted.ops.length > 0 ? promoted.ops : ['mul', 'pow', 'div']) {
      const meta = DEF_META[op] ?? { forms: [], cls: 'unrecognized-promoted-op', note: `literal registration site found for '${op}' with no typed metadata — investigate` };
      const row: CurriculumIdentity = {
        domain: 'math0', canonicalId: `math0-licensed-def:${op}`, kind: 'licensed-definition',
        sourcePath: src, sourceCommit: commit ?? 'UNRESOLVED', sourceSha256: hash,
        formalForms: meta.forms, machineryClass: meta.cls,
        content: meta.note, blobVerified: committedSpine !== null,
        coverageStatus: lawDefStatus,
        notes: [lawDefNote],
      };
      // OI-144 (design §2 R-DEF): capture the committed registration-site
      // statement PLUS the referenced body constant's complete literal
      // definition from the seam-read committed blob (the pin).
      const committed = committedSpine;
      if (committed === null) stampCaptureFailure(row, 'licensed-def-body-segment/v1', `committed spine blob unreadable ('${src}')`);
      else if (commit !== null && !committedBytesVerified(commit, src, committed)) {
        row.blobVerified = false;
        stampCaptureFailure(row, 'licensed-def-body-segment/v1', `committed-read spine bytes do not reproduce the commit's recorded blob OID ('${src}') — integrity mismatch; changed bytes are never captured`);
      } else {
        const siteRe = new RegExp(`^.*registerDefinition\\(\\{\\s*opName:\\s*'${op}'.*$`, 'm');
        const bodyName = op === 'div' ? 'DIV_BODY' : op === 'pow' ? 'POW_BODY' : 'MUL_BODY';
        const bodyRe = new RegExp(`^.*const ${bodyName}[^\\n]*$`, 'm');
        const site = siteRe.exec(committed)?.[0] ?? null;
        const body = bodyRe.exec(committed)?.[0] ?? null;
        if (site === null || body === null) stampCaptureFailure(row, 'licensed-def-body-segment/v1', `registration site or body constant not found for '${op}' in the committed blob`);
        else {
          row.content = `${body}\n${site}`;
          stampCapture(row, 'licensed-def-body-segment/v1');
          if (meta.note.length > 0) (row.notes as string[]).push(meta.note);
          row.semantic = projectSegmentSemantic(row.content, `the committed '${op}' registration-site + body-constant segment`, row.formalForms);
        }
      }
      identities.push(row);
    }
  }

  // ── game-theory G0–G7 ──────────────────────────────────────────────────────
  const GT: Array<{ id: string; src: string }> = [
    { id: 'gametheory:G0', src: 'src/domains/gametheory/g0Poses.ts' },
    { id: 'gametheory:G1', src: 'src/domains/gametheory/g1DominanceDiscovery.ts' },
    { id: 'gametheory:G2', src: 'src/domains/gametheory/g2BestResponseDiscovery.ts' },
    { id: 'gametheory:G3A', src: 'src/domains/gametheory/g3aIesds.ts' },
    { id: 'gametheory:G3B', src: 'src/domains/gametheory/g3bPureProfiles.ts' },
    { id: 'gametheory:G3C', src: 'src/domains/gametheory/g3cParetoTension.ts' },
    { id: 'gametheory:G4', src: 'src/domains/gametheory/g4NoPureWall.ts' },
    { id: 'gametheory:G5', src: 'src/domains/gametheory/g5MixedSupport.ts' },
  ];
  for (const g of GT) {
    const pinned = noveltyByPath.get(g.src);
    // The identity pins the FROZEN blob (the novelty-freeze sha) — resolved
    // in history like classical-poc/math-poc. On-disk sources legitimately
    // drifted post-freeze (additive §1.4 observation sites, committed) — the
    // curriculum identity is the frozen state, never the working file.
    // OI-144 §11.2 (C7): the frozen-blob resolution routes through the ONE
    // committed-content authority — a fixture absence/changed-content result
    // is never bypassed by a direct git helper.
    const frozen = (() => {
      if (pinned === undefined || pinned === null) return null;
      let commits: string[] = [];
      try { commits = execFileSync('git', ['log', '--format=%H', '--', g.src], { cwd: REPO, encoding: 'utf8' }).trim().split('\n').filter(Boolean); } catch { return null; }
      for (const c of commits) {
        const t = readBlob(c, g.src, REPO);
        if (t !== null && sha256(t) === pinned) return { commit: c, text: t };
      }
      return null;
    })();
    const verified = frozen !== null;
    const row: CurriculumIdentity = {
      domain: 'gametheory', canonicalId: g.id, kind: 'rung',
      sourcePath: g.src, sourceCommit: frozen?.commit ?? 'UNRESOLVED', sourceSha256: pinned ?? 'UNPINNED',
      formalForms: [], machineryClass: 'game-fixture-machinery-not-core-comparable',
      blobVerified: verified,
      notes: verified
        ? ['identity pinned to the FROZEN blob resolved by the novelty-freeze sha; the on-disk source may carry committed post-freeze observation-site edits (informational)']
        : [`${g.id}: the novelty-freeze sha resolves to NO committed blob of '${g.src}'`],
    };
    // OI-144 (design §2 R-GT + §4): the captured content is the COMPLETE
    // frozen blob text (its sha256 IS the identity's pin). Classification
    // then follows the Option-B artifact-kind proof — the grammar decides
    // over the complete content; the words "observation-only" never do.
    if (frozen === null) stampCaptureFailure(row, 'gametheory-frozen-blob/v1', `the novelty-freeze sha resolves to NO committed blob of '${g.src}' through the content authority`);
    else {
      row.content = frozen.text;
      stampCapture(row, 'gametheory-frozen-blob/v1');
      row.semantic = projectSegmentSemantic(frozen.text, `the complete frozen '${g.id}' blob`);
    }
    identities.push(row);
    if (!verified) buildNotes.push(`${g.id}: frozen blob unresolvable`);
  }
  // 2026-07-13 closure rule 4: G6/G7 become CONSERVATIVE DESIGN IDENTITIES —
  // curriculum EXCLUSIONS pinned to the committed preregistration, never
  // claims that the rungs are built. Their adoption is the subject of the
  // dated closed-basis decision proposal; until adoption they intentionally
  // keep the manifest's completeness false (fail-closed).
  {
    const preregRel = 'core/GOLD_STANDARD_HUNT_PREREGISTRATION.md';
    const preregText = (() => { try { return fs.readFileSync(path.join(LIMO, preregRel), 'utf8'); } catch { return null; } })();
    const preregCommit = lastCommitOf(preregRel, LIMO);
    const preregBlob = preregCommit === null ? null : readBlob(preregCommit, preregRel, LIMO);
    const preregSha = preregBlob === null ? 'UNREADABLE' : sha256(preregBlob);
    // S11/S13/S14 ADOPTIONS LANE (2026-07-20, local-inconsistency
    // resolution under the codified principle below at the law-site rows):
    // the G6/G7 identity pins the COMMITTED preregistration blob — never
    // the working tree. The row's CONTENT is the in-code exclusion
    // constant; the preregistration is its PIN, and working-tree drift of
    // a pin source (e.g. the ruled §8 amendment insertions awaiting their
    // commit) is the tree's truthful pre-commit state, not an identity
    // change. On-disk divergence is surfaced as an informational note.
    const preregVerified = preregBlob !== null && preregCommit !== null;
    const preregDrifted = preregText !== null && preregBlob !== null && sha256(preregText) !== preregSha;
    const EXCLUSION = GT_DESIGN_EXCLUSION_TEXTS;
    void ({} as Record<'G6' | 'G7', string>);
    const _unusedExclusionShape: Record<'G6' | 'G7', string> = {
      G6: 'CONSERVATIVE CURRICULUM EXCLUSION (design identity, NOT a built rung): the preregistration names the game-theory ladder through G7; the built ladder ends at G5 (mixed support objects). Any candidate whose content lies in mixed-strategy equilibrium construction/verification territory at or beyond the built G5 boundary is classified curriculum-variant under §5.1\'s conservative rule — it can never be claimed novel against an unbuilt preregistered rung.',
      G7: 'CONSERVATIVE CURRICULUM EXCLUSION (design identity, NOT a built rung): the preregistration names the game-theory ladder through G7. Any candidate whose content lies in post-equilibrium game-theory territory (refinements, dynamics, or ladder extensions beyond G6) is classified curriculum-variant under §5.1\'s conservative rule — it can never be claimed novel against an unbuilt preregistered rung.',
    };
    void _unusedExclusionShape;
    for (const g of ['G6', 'G7'] as const) {
      identities.push({
        domain: 'gametheory', canonicalId: `gametheory:${g}`, kind: 'prereg-named-rung',
        sourcePath: `limo-populated/${preregRel}`, sourceCommit: preregCommit ?? 'UNRESOLVED', sourceSha256: preregSha,
        formalForms: [], machineryClass: 'conservative-curriculum-exclusion-not-built',
        content: EXCLUSION[g],
        blobVerified: preregVerified,
        coverageStatus: 'design-identity',
        notes: ['A name in the preregistration is not a built rung. This row is a conservative EXCLUSION identity: it widens what counts as curriculum (never novelty) without claiming capability. Universe closure over this row pends the dated closed-basis decision (GOLD_STANDARD_HUNT_NOVELTY_CLOSED_BASIS_DECISION_PROPOSAL.md).', ...(preregDrifted ? ['informational: the ON-DISK preregistration differs from the pinned committed blob (a pre-commit working-tree state, e.g. ruled §8 amendment insertions awaiting their commit) — the identity pin is the COMMITTED blob'] : [])],
      });
    }
  }

  buildNotes.push('game-theory G6/G7 are CONSERVATIVE DESIGN IDENTITIES (curriculum exclusions) pinned to the committed preregistration — intentionally non-exact until the dated closed-basis decision is adopted');

  // ── Codex delta A4: LawRegistry.register sites become enumerated identities ─
  for (const site of promoted.lawRegistrySites) {
    const commit = lastCommitOf(site.src);
    const committedBlob = commit === null ? null : readBlob(commit, site.src, REPO);
    // OI-144: the identity pins the COMMITTED blob like every other row —
    // never the working tree (the working-tree drift of a donor is the
    // donor-integrity audit's truthful business, not an identity change;
    // the previous on-disk pin made the scanner-self-match row unstable
    // under any edit of this very module).
    const committedSha = committedBlob === null ? 'UNRESOLVED' : sha256(committedBlob);
    const row: CurriculumIdentity = {
      domain: 'math0', canonicalId: `math0-law:registered:${slugify(site.name)}`, kind: 'law',
      sourcePath: site.src, sourceCommit: commit ?? 'UNRESOLVED', sourceSha256: committedSha,
      formalForms: [], machineryClass: 'law-registration-site',
      content: `lawRegistry.register('${site.name}') call site in ${site.src}`,
      blobVerified: committedBlob !== null,
      coverageStatus: 'exact-identity',
      notes: ['Codex delta A4 (2026-07-13): every live registration API/site is enumerated — this row exists so the LawRegistry surface can never be a silent omission.', 'OI-144: the registered law BODY is runtime-abstracted (mul-family, non-core); the SITE is the enumerated identity and its complete committed statement segment is the captured content. The `site-name` row is the scanner matching this module\'s own documentation template literal — recorded honestly and classified mechanically like every other row (conservative over-inclusion).'],
    };
    // OI-144 (design §2 R-LAW-SITE): the captured content is the complete
    // committed statement segment around the register call (the matched line
    // plus continuation lines through the statement end, bounded).
    if (committedBlob === null) stampCaptureFailure(row, 'law-registration-site-segment/v1', `committed blob unreadable ('${site.src}')`);
    else if (commit !== null && !committedBytesVerified(commit, site.src, committedBlob)) {
      row.blobVerified = false;
      stampCaptureFailure(row, 'law-registration-site-segment/v1', `committed-read bytes do not reproduce the commit's recorded blob OID ('${site.src}') — integrity mismatch; changed bytes are never captured`);
    } else {
      const lines = committedBlob.split('\n');
      const idx = lines.findIndex((l) => l.includes(`register(`) && l.includes(`'${site.name}'`));
      if (idx === -1) stampCaptureFailure(row, 'law-registration-site-segment/v1', `registration statement for '${site.name}' not found in the committed blob`);
      else {
        const seg: string[] = [];
        for (let i = idx; i < Math.min(lines.length, idx + 12); i++) {
          seg.push(lines[i]);
          if (/;\s*$/.test(lines[i])) break;
        }
        row.content = seg.join('\n');
        stampCapture(row, 'law-registration-site-segment/v1');
        // OI-144 §11.2 (C5): the registered BODY argument must be followed to
        // complete recoverable content. `register('name', law, …)` with an
        // identifier-bound body whose binding is not a bounded mechanically
        // evaluable constructor tree keeps the row UNRESOLVED — a
        // registration name or call statement is NOT the law content. (The
        // round-1 disjoint verdict over the statement text is WITHDRAWN.)
        const argMatch = new RegExp(`register\\(\\s*'${site.name}'\\s*,\\s*([A-Za-z_$][A-Za-z0-9_$]*)`).exec(committedBlob);
        if (argMatch === null) {
          row.semantic = { status: 'unresolved-semantic-capture', forms: [], witness: `the registration site for '${site.name}' carries no followable body argument (the matched site is a template/documentation string, not a callable registration expression) — the law content is unrecovered; UNRESOLVED (fail-closed)` };
        } else {
          const bodyId = argMatch[1];
          const bindRe = new RegExp(`const\\s+${bodyId}\\s*=\\s*([^;\\n]{1,200})`);
          const bind = bindRe.exec(committedBlob);
          const bindText = bind?.[1] ?? null;
          const evaluable = bindText !== null && /^(Eq|Add|Sub|Mul|Pow|V|C)\(/.test(bindText.trim());
          const chainMatch = bindText === null ? null : /^abstractLaw\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\(\)\s*\)/.exec(bindText.trim());
          if (!evaluable && chainMatch !== null) {
            // ROUND 3 (design §13.3 R3-E ii): the committed chain
            // traceFn() → abstractLaw(...) → register(...) is followed
            // through bounded, independently checkable projection.
            row.semantic = deriveRegisteredLawSemanticFromChain(committedBlob, site.name, chainMatch[1], bindText as string);
          } else if (!evaluable) {
            row.semantic = { status: 'unresolved-semantic-capture', forms: [], witness: `the registered body '${bodyId}' is identifier-bound to ${bindText === null ? 'no in-blob const binding' : `'${bindText.trim().slice(0, 60)}…'`} — a runtime-abstracted value, not a bounded mechanically evaluable constructor tree; the law content cannot be recovered mechanically and the row stays UNRESOLVED (banked-design rule: a registration name or call statement is not the law content)`, covered: { count: 0, unit: 'ast-nodes' } };
          } else {
            row.semantic = projectSegmentSemantic(`const ${bodyId} = ${bindText};\n${row.content}`, `the committed '${site.name}' registration + followed body binding`);
          }
        }
      }
    }
    identities.push(row);
  }

  // ── Codex delta A5 (+ round-2 C6: extracted as an INJECTABLE seam so the
  //    changed-donor behavior is testable by fixture, never by depending on
  //    the current tree being dirty): DONOR INTEGRITY — verify every
  //    repo-side donor against the committed blob bytes.
  {
    const repoDonors = new Set<string>();
    for (const id of identities) if (!id.sourcePath.startsWith('limo-populated/')) repoDonors.add(id.sourcePath);
    const rows = auditDonorIntegrity(
      [...repoDonors].sort(),
      (rel) => { try { return fs.readFileSync(path.join(REPO, rel), 'utf8'); } catch { return null; } },
      (rel) => { const c = lastCommitOf(rel); return c === null ? null : gitShow(c, rel); },
      noveltyByPath,
    );
    buildNotes.push(...rows);
  }

  // ── Codex delta A1/A3/A7: the SEMANTIC post-pass — identity-NAME agreement
  //    is never comparable-form closure. Every record gets a semantic basis
  //    (documented mapping) and a mechanically derived semantic coverage;
  //    unresolved rows are EXACTLY the smallest unresolved basis and keep
  //    the manifest incomplete.
  const FULL_CONTENT_RULES: ReadonlyArray<RegExp> = [
    /^classical:/,                    // frozen problems (premises ⊢ conclusion complete) + curriculum table rows + basis record
    /^classical-curriculum:/,         // committed curriculum authority rows (the row IS the item)
    /^math0-foundation:/,             // premises ⊢ goal complete
    /^math0-chunk-[A-H]$/,            // chunk carrier rows: forms mined over the WHOLE pinned source
    /^math0-law:mul-definition-family$/,
    /^math0-licensed-def:mul$/,       // definitional expansions generated mechanically
    /^gametheory:G[67]$/,             // the exclusion TEXT is the whole design identity
  ];
  for (const id of identities) {
    if (id.semanticBasis === undefined) {
      id.semanticBasis = FULL_CONTENT_RULES.some((r) => r.test(id.canonicalId)) ? 'full-content' : 'label-pointer';
    }
    // OI-144: a FORCED semantic (capture failure / integrity mismatch) is
    // the authority for its row — the derivation never overwrites it.
    if (id.semantic === undefined) id.semantic = deriveSemanticCoverage(id);
    // ROUND 2 (design §12.2 R-G) + ROUND 3 (design §13.3 R3-D): the CLOSED
    // TYPED ProjectionProvenance on EVERY row — coveredCount is the
    // projector's OWN measure in its stated unit (each derivation carries
    // `covered`; the characters fallback is honest for string content and
    // declared as such), and the manifest validates the schema totally.
    const coveredMeasure = id.semantic.covered ?? { count: (id.content ?? '').length, unit: 'characters' as const };
    const provenance: ProjectionProvenance = {
      projectorVersion: id.semantic.proof?.projectorVersion
        ?? (id.extractionRule === 'eqlevel-typed-payload/v1' ? 'eqlevel-typed-projection/v3'
          : /chunk-label-segment|chunk-carrier-whole-blob|gametheory-frozen-blob|sum-law-source-segment|law-registration-site-segment|licensed-def-body-segment/.test(String(id.extractionRule ?? '')) ? SEGMENT_PROJECTOR_VERSION
          : 'string-artifact-grammar-projection/v3'),
      projectionClass: String(id.extractionRule ?? 'string-content'),
      projectedFormCount: id.semantic.forms.length,
      coveredCount: coveredMeasure.count,
      coverageUnit: coveredMeasure.unit,
      sourcePath: id.sourcePath,
      sourceCommit: id.sourceCommit,
      sourceSha256: id.sourceSha256,
      disposition: id.semantic.status,
    };
    id.semantic.provenance = Object.freeze(provenance) as ProjectionProvenance;
    // ROUND 2 (design §12.2 R-D): the former Option-B wording APPENDED to a
    // TypeScript-scan receipt was an over-claim and is REMOVED — a game
    // row's disjointness rests on the structural projection receipt itself.
  }
  const unresolved = identities.filter((i) => i.semantic?.status === 'unresolved-semantic-capture');
  if (unresolved.length > 0) {
    buildNotes.push(`semantic-capture: ${unresolved.length} identity record(s) are label/pointer rows with NO mechanically derived comparable representation — the SMALLEST UNRESOLVED SEMANTIC BASIS; completeness stays false until each earns a derived form or a full-content disjointness witness (Codex delta A, 2026-07-13)`);
  }

  return { identities, buildNotes };
}

/** NON-R2 §A.3 — a SECOND-PATH known-id derivation. It detects internal
 *  asymmetries without consulting the registry above, but it does NOT prove
 *  that the underlying sources exhaust every preregistered curriculum item.
 *  Aggregate/design-only sentinels keep that larger claim fail-closed. */
export function deriveExpectedUniverse(): { expectedIds: string[]; notes: string[] } {
  const ids: string[] = [];
  const notes: string[] = [];
  try {
    const bench = JSON.parse(fs.readFileSync(path.join(REPO, 'artifacts', 'gold_standard_benchmark_freeze.json'), 'utf8')) as { body?: { families?: Array<{ familyId: string; sourceFile: string; sha256: string | null }> } };
    const fam = (id: string) => (bench.body?.families ?? []).find((f) => f.familyId === id);
    // classical: id-only extraction (a narrower rule than the registry's full row extraction)
    const cls = fam('classical-poc');
    if (cls?.sha256) {
      const frozen = resolveBlobBySha(cls.sourceFile, cls.sha256);
      if (frozen) for (const m of frozen.text.matchAll(/id:\s*'(L\d[^']*)'/g)) ids.push(`classical:${m[1]}`);
      else notes.push('expected-universe: classical frozen blob unresolvable');
    }
    const prereg = (() => { try { return fs.readFileSync(path.join(LIMO, 'core/GOLD_STANDARD_HUNT_PREREGISTRATION.md'), 'utf8'); } catch { return null; } })();
    if (prereg?.includes('classical L0–L6 curriculum')) ids.push('classical:L0-L6-universe');
    else notes.push('expected-universe: committed preregistration does not expose the classical L0–L6 universe marker');
    // 2026-07-13 second path for closure rule 1: an INDEPENDENTLY CODED
    // table-row walk of the committed curriculum authority (state machine
    // over pipe-lines rather than the registry's block/index rule).
    const docCommit2 = lastCommitOf(CLASSICAL_CURRICULUM_DOC, LIMO);
    const doc = docCommit2 === null ? null : gitShow(docCommit2, CLASSICAL_CURRICULUM_DOC, LIMO);
    if (doc === null) notes.push(`expected-universe: classical curriculum authority '${CLASSICAL_CURRICULUM_DOC}' has no resolvable committed blob`);
    else {
      let heading = 'preamble';
      let prevWasPipe = false;
      let sawSeparator = false;
      const counts = new Map<string, number>();
      for (const rawLine of doc.split('\n')) {
        const hm = /^#{2,3}\s+(.+)$/.exec(rawLine);
        if (hm !== null) { heading = hm[1].trim(); prevWasPipe = false; sawSeparator = false; continue; }
        const isPipe = rawLine.startsWith('|');
        if (!isPipe) { prevWasPipe = false; sawSeparator = false; continue; }
        const isSeparator = /^\|[\s:|-]+\|?\s*$/.test(rawLine);
        if (!prevWasPipe) { prevWasPipe = true; sawSeparator = false; continue; }   // header row of a new block
        prevWasPipe = true;
        if (isSeparator) { sawSeparator = true; continue; }
        void sawSeparator;
        const firstCell = rawLine.split('|').map((c) => c.trim()).filter((c) => c.length > 0)[0] ?? 'row';
        const base = `classical-curriculum:${slugify(heading)}:${slugify(firstCell)}`;
        const n = (counts.get(base) ?? 0) + 1;
        counts.set(base, n);
        ids.push(n === 1 ? base : `${base}-${n}`);
      }
    }
    // math0 foundation: P('name' …) name-only extraction
    const mp = fam('math-poc');
    if (mp?.sha256) {
      const frozen = resolveBlobBySha(mp.sourceFile, mp.sha256);
      if (frozen) for (const m of frozen.text.matchAll(/P\('([^']+)',/g)) ids.push(`math0-foundation:${m[1]}`);
      else notes.push('expected-universe: math-poc frozen blob unresolvable');
    }
    // eqlevel: the AST ladder extraction (kind+ordinal ids)
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const eq = require('./goldHuntEqlevelPoseRegistry') as typeof import('./goldHuntEqlevelPoseRegistry');
    const el = fam('eqlevel-ladder');
    if (el?.sha256) {
      const frozen = resolveBlobBySha(el.sourceFile, el.sha256);
      if (frozen) {
        const ext = eq.extractFrozenLadder(frozen.text);
        if (ext.ok) for (const s of ext.steps) ids.push(`math0-eqlevel:eq-${String(s.ordinal).padStart(2, '0')}-${s.kind}`);
        else notes.push(`expected-universe: eqlevel extraction failed (${ext.why})`);
      } else notes.push('expected-universe: eqlevel frozen blob unresolvable');
    }
  } catch (e) { notes.push(`expected-universe: benchmark freeze unreadable (${e instanceof Error ? e.message : String(e)})`); }
  // chunks: the novelty freeze's chunk entries; per-chunk rungs via
  // INDEPENDENTLY CODED variants of the documented label rules (chunk-A
  // record-label rule + the 2026-07-13 closure-rule-2 vocabularies).
  try {
    const nov = JSON.parse(fs.readFileSync(path.join(REPO, 'artifacts', 'gold_standard_novelty_inventory_freeze.json'), 'utf8')) as { body?: { entries?: Array<{ id: string }> } };
    for (const e of nov.body?.entries ?? []) if (/^math0-chunk-[A-H]$/.test(e.id)) ids.push(e.id);
    const chunkA = (() => { try { return fs.readFileSync(path.join(REPO, 'tests/math0_chunkA_codex_validation.test.ts'), 'utf8'); } catch { return null; } })();
    if (chunkA !== null) {
      let rn = 0;
      for (const m of chunkA.matchAll(/record\('([^']{3,90})'/g)) {
        rn++;
        const slug = m[1].split(' ')[0].toLowerCase().replace(/[^a-z0-9]+/g, '-');
        ids.push(`math0-chunk-A:r${String(rn).padStart(2, '0')}-${slug}`);
      }
    }
    // second-path chunk rung rules: scan line-by-line (not matchAll over the
    // whole blob) for the leading label token of each chunk's vocabulary.
    const SECOND_PATH: Array<{ chunk: string; src: string; head: RegExp }> = [
      { chunk: 'math0-chunk-B', src: 'tests/math0_chunkB_codex_validation.test.ts', head: /'(V\d+) / },
      { chunk: 'math0-chunk-C', src: 'tests/math0_chunkC_number_systems_spike.ts', head: /\bt\(\s*'(C\d+) / },
      { chunk: 'math0-chunk-D', src: 'tests/math0_chunkD_polynomial_depth_spike.ts', head: /\bt\(\s*'(D\d+) / },
      { chunk: 'math0-chunk-E', src: 'tests/math0_chunkE_functions_graphs_spike.ts', head: /\bt\(\s*'(E\d+) / },
      { chunk: 'math0-chunk-F', src: 'tests/math0_chunkF_limit_spike.ts', head: /\bt\(\s*'(F\d+) / },
      { chunk: 'math0-chunk-G', src: 'tests/math0_chunkG_differential_spike.ts', head: /\bt\(\s*'(G\d+) / },
      { chunk: 'math0-chunk-H', src: 'tests/math0_chunkH_integral_ftc_spike.ts', head: /\bt\(\s*'(H\d+) / },
    ];
    for (const rule of SECOND_PATH) {
      const text = (() => { try { return fs.readFileSync(path.join(REPO, rule.src), 'utf8'); } catch { return null; } })();
      if (text === null) { notes.push(`expected-universe: chunk rung source '${rule.src}' unreadable`); continue; }
      let rn = 0;
      for (const line of text.split('\n')) {
        const m = rule.head.exec(line);
        if (m === null) continue;
        rn++;
        ids.push(`${rule.chunk}:r${String(rn).padStart(2, '0')}-${m[1].toLowerCase()}`);
      }
    }
  } catch (e) { notes.push(`expected-universe: novelty freeze unreadable (${e instanceof Error ? e.message : String(e)})`); }
  // laws + licensed defs: INDEPENDENT second-path extraction directly from
  // the spine runner (different regex forms from closure rule 3's).
  try {
    const spine = (() => { try { return fs.readFileSync(path.join(REPO, 'src/run/math0_spine_runner.ts'), 'utf8'); } catch { return null; } })();
    if (spine !== null) {
      for (const m of spine.matchAll(/opName:\s*'(\w+)',\s*arity/g)) ids.push(`math0-licensed-def:${m[1]}`);
      const baseLoop = /const base of \[((?:'[^']+',?\s*)+)\]/.exec(spine);
      if (baseLoop !== null && spine.includes('abstractSumLaw(base')) {
        for (const b of baseLoop[1].matchAll(/'(\w+)'/g)) ids.push(`math0-law:sum-${b[1]}`);
      }
    } else notes.push('expected-universe: spine runner unreadable for law/def second path');
    ids.push('math0-law:mul-definition-family');
    // Codex delta A4 second path: LawRegistry.register sites re-derived with
    // an INDEPENDENT line-scan (different regex flavor from rule 3's).
    try {
      for (const f of fs.readdirSync(path.join(REPO, 'src', 'run')).filter((x) => x.endsWith('.ts'))) {
        const text = (() => { try { return fs.readFileSync(path.join(REPO, 'src', 'run', f), 'utf8'); } catch { return null; } })();
        if (text === null) continue;
        for (const line of text.split('\n')) {
          if (!/awRegistry/.test(line)) continue;
          const m = /\.register\(\s*'([^']+)'/.exec(line);
          if (m === null) continue;
          // R-H (governed universe correction, this path's OWN idiom): a
          // `.register(` occurrence INSIDE a template literal is documentation,
          // not a call site — odd backtick parity before the match excludes it
          // (the former behavior minted the 'site-name' scanner artifact).
          const ticksBefore = (line.slice(0, m.index as number).match(/`/g) ?? []).length;
          if (ticksBefore % 2 === 1) { notes.push(`expected-universe: R-H excluded an in-literal .register match in ${f} (documentation, not a call site)`); continue; }
          ids.push(`math0-law:registered:${m[1].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)}`);
        }
      }
    } catch (e) { notes.push(`expected-universe: law-registration-site scan failed (${e instanceof Error ? e.message : String(e)})`); }
  } catch (e) { notes.push(`expected-universe: law/def extraction failed (${e instanceof Error ? e.message : String(e)})`); }
  // gametheory: built rung module files + the committed preregistration names
  try {
    const dir = path.join(REPO, 'src/domains/gametheory');
    const files = fs.readdirSync(dir).filter((f) => /^g\d.*\.ts$/.test(f));
    const nameOf: Record<string, string> = { g0Poses: 'G0', g1DominanceDiscovery: 'G1', g2BestResponseDiscovery: 'G2', g3aIesds: 'G3A', g3bPureProfiles: 'G3B', g3cParetoTension: 'G3C', g4NoPureWall: 'G4', g5MixedSupport: 'G5' };
    for (const f of files) { const base = f.replace(/\.ts$/, ''); if (nameOf[base]) ids.push(`gametheory:${nameOf[base]}`); }
    const prereg = (() => { try { return fs.readFileSync(path.join(LIMO, 'core/GOLD_STANDARD_HUNT_PREREGISTRATION.md'), 'utf8'); } catch { return null; } })();
    if (prereg?.includes('game-theory G0–G7 ladder')) for (const g of ['G6', 'G7']) ids.push(`gametheory:${g}`);
    else notes.push('expected-universe: committed preregistration does not expose the game-theory G0–G7 marker');
  } catch (e) { notes.push(`expected-universe: gametheory derivation failed (${e instanceof Error ? e.message : String(e)})`); }
  return { expectedIds: [...new Set(ids)].sort(), notes };
}

/** Codex round-2 delta C6 — DONOR INTEGRITY as an injectable pure seam: a
 *  changed-donor fixture (injected readers) demonstrates the
 *  locally-modified row without any dependence on the current tree's dirt;
 *  the live build injects the real fs/git readers. */
export function auditDonorIntegrity(
  donors: ReadonlyArray<string>,
  readDisk: (rel: string) => string | null,
  readHead: (rel: string) => string | null,
  freezePins: ReadonlyMap<string, string | null>,
): string[] {
  const rows: string[] = [];
  for (const rel of donors) {
    const onDisk = readDisk(rel);
    if (onDisk === null) { rows.push(`donor-integrity: '${rel}' unreadable on disk`); continue; }
    const headBlob = readHead(rel);
    if (headBlob === null) { rows.push(`donor-integrity: '${rel}' has no committed blob — coverage cannot bind an uncommitted donor`); continue; }
    if (sha256(onDisk) !== sha256(headBlob)) {
      rows.push(`locally-modified-donor: '${rel}' on-disk bytes differ from its committed HEAD blob — coverage derived from this donor is UNTRUSTED until the donor is committed or reverted (typed incompleteness)`);
    }
    const frozenPin = freezePins.get(rel);
    if (typeof frozenPin === 'string' && sha256(onDisk) !== frozenPin) {
      rows.push(`stale-freeze-pin-donor: '${rel}' on-disk bytes differ from the novelty-inventory freeze pin (committed post-freeze drift) — regenerate the freeze pins at activation before any §1.1 no-match verdict can complete`);
    }
  }
  return rows;
}

/** OI-144 PATH 2 — CORRECTION ROUND 2 (design §12.2 R-G): the second,
 *  GENUINELY INDEPENDENT derivation route with ITS OWN source facts. Path 2
 *  reads the freeze artifacts itself, resolves commits by its own history
 *  walks, re-derives content from committed blobs with its own extractors
 *  (window+fragment text scan, ruled-notation rewrite, worklist AST walker,
 *  closed helper contracts, governed unbounded-first cap), and classifies
 *  independently. It shares with path 1 ONLY: the production printer +
 *  equation normalizer, the closed grammar, frozen RULE DATA (chunk label
 *  rules), and the registry-AUTHORED design texts (G6/G7 — data, not
 *  derivation; narrowing recorded). The canonical id is the JOIN KEY; every
 *  compared fact is independently established. `degradeTypedProjection`
 *  removes the typed-AST equation recovery AND helper contracts from THIS
 *  path (C9/T-series independence probes). */
export function deriveExpectedSemanticCoverage(
  identities?: ReadonlyArray<CurriculumIdentity>,
  opts?: { degradeTypedProjection?: boolean; readCommittedBlob?: (commit: string, rel: string, cwd?: string) => string | null },
): { formsById: Map<string, string[]>; statusById: Map<string, SemanticCoverage['status']>; proofKindById: Map<string, string | null>; sourceShaById: Map<string, string>; sourceIdentityById: Map<string, { sourcePath: string; sourceCommit: string; sourceSha256: string }>; notes: string[] } {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const ts2 = require('typescript') as typeof import('typescript');
  const { parseEquation, printEquation } = require('../domains/math0/ast') as typeof import('../domains/math0/ast');
  const { normalizeEquationString } = require('./goldHuntMath0EvaluatorCommissioning') as typeof import('./goldHuntMath0EvaluatorCommissioning');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const degrade = opts?.degradeTypedProjection === true;
  const reader = opts?.readCommittedBlob ?? ((commit: string, rel: string, cwd?: string) => gitShow(commit, rel, cwd ?? REPO));
  const notes: string[] = [];
  const formsById = new Map<string, string[]>();
  const statusById = new Map<string, SemanticCoverage['status']>();
  const proofKindById = new Map<string, string | null>();
  const sourceShaById = new Map<string, string>();
  // ROUND 3 (design §13.3 R3-C): the CLOSED per-row source identity — path,
  // commit, and byte hash, each established by THIS path's own reads.
  const sourceIdentityById = new Map<string, { sourcePath: string; sourceCommit: string; sourceSha256: string }>();
  const ids = identities ?? ALL_CURRICULUM_IDENTITIES;
  const CAP = 4096;

  // ── path-2's OWN ruled-notation rewrite (same closed rules, own code) ──
  const notation2 = (text: string): string[] => {
    const out: string[] = [];
    // ROUND 3 (design §13.2): the same WRITTEN rewrite rules, this path's
    // own coding — digit-coefficient first, then superscripts ²/³/⁴, then
    // the implicit products `)(` and `5(`.
    const rw = (x: string): string => {
      let y = x.replace(/(\d)([A-Za-z])/g, '$1 * $2');
      y = y.replace(/([A-Za-z0-9)])²/g, '($1 * $1)');
      y = y.replace(/([A-Za-z0-9)])³/g, '(($1 * $1) * $1)');
      y = y.replace(/([A-Za-z0-9)])⁴/g, '(($1 * $1) * ($1 * $1))');
      y = y.replace(/\)\s*\(/g, ') * (');
      y = y.replace(/(\d)\s*\(/g, '$1 * (');
      return y;
    };
    // CLOSED trim rule (design §12.2 R-A): lhs = maximal parseable SUFFIX of
    // the pre-relation text, rhs = maximal parseable PREFIX of the
    // post-relation text, token-boundary steps; both sides or nothing.
    const sufTrim = (x: string): string | null => {
      const tk = x.trim().split(/\s+/);
      let i = 0;
      while (i < tk.length) {
        const cand = tk.slice(i).join(' ');
        try { parseEquation(`${cand} = 0`); return cand; } catch { i++; }
      }
      return null;
    };
    const preTrim = (x: string): string | null => {
      const tk = x.trim().split(/\s+/);
      let i = tk.length;
      while (i >= 1) {
        const cand = tk.slice(0, i).join(' ');
        try { parseEquation(`${cand} = 0`); return cand; } catch { i--; }
      }
      return null;
    };
    for (const piece of text.split(/[·\n]/)) {
      // ROUND 3 (design §13.2): EVERY occurrence of a relation glyph
      // (= · → · ≡) is one relation candidate — this path's own regex walk
      // (path 1 walks characters). Sides containing a neighboring glyph
      // never parse, so occurrences stay disjoint; non-relation `=` uses
      // (===, <=, =>) are parse-guarded.
      const glyphRe = /[=→≡]/g;
      let gm: RegExpExecArray | null;
      while ((gm = glyphRe.exec(piece)) !== null) {
        const k = gm.index;
        const l0 = rw(piece.slice(0, k).trim());
        const r0 = rw(piece.slice(k + 1).trim());
        const l = l0.length === 0 ? null : sufTrim(l0);
        const r = r0.length === 0 ? null : preTrim(r0);
        if (l === null || r === null) continue;
        try { out.push(normalizeEquationString(`${l} = ${r}`)); } catch { /* both sides must parse */ }
      }
    }
    return out;
  };

  // ── path-2's OWN text extractor (window + fragment + notation + cap) ──
  const extract2 = (text: string, withNotation = false): { forms: string[]; unbounded: boolean } => {
    const out = new Set<string>();
    let unbounded = false;
    if (withNotation) for (const f of notation2(text)) out.add(f);
    for (const line of text.split('\n')) {
      for (const m of line.matchAll(/[A-Za-z0-9()][A-Za-z0-9^*\/+\-() .]{0,118}=[A-Za-z0-9^*\/+\-() .]{1,118}/g)) {
        let win = m[0];
        while (win.includes('=')) {
          try { out.add(normalizeEquationString(win.trim())); break; }
          catch {
            const cut = Math.max(win.lastIndexOf(' '), win.length - 8);
            if (cut <= win.indexOf('=') + 1) break;
            win = win.slice(0, cut).trimEnd();
          }
        }
      }
    }
    for (const frag of text.split(/[^A-Za-z0-9^*\/+\-=() .]+/)) {
      const t = frag.trim().replace(/^[.\s]+|[.\s]+$/g, '');
      if (!t.includes('=') || t.length < 3) continue;
      if (t.length > CAP) { unbounded = true; continue; }
      try { out.add(normalizeEquationString(t)); } catch { /* refused */ }
    }
    return { forms: [...out].sort(), unbounded };
  };

  // ── path-2's OWN constructor evaluator + closed helper contracts ──
  const CTORS = new Set(['Eq', 'Add', 'Sub', 'Mul', 'Pow', 'V', 'C']);
  const evalCtor = (n: import('typescript').Node, bindings: Map<string, unknown>, contracts: Map<string, string>): unknown | null => {
    let node = n;
    while (ts2.isParenthesizedExpression(node)) node = node.expression;
    if (ts2.isIdentifier(node)) return bindings.get(node.text) ?? null;
    if (!ts2.isCallExpression(node) || !ts2.isIdentifier(node.expression)) return null;
    const name = node.expression.text;
    if (!degrade && contracts.has(name)) {
      if (node.arguments.length !== 2) return null;
      const l = evalCtor(node.arguments[0], bindings, contracts);
      const r = evalCtor(node.arguments[1], bindings, contracts);
      if (l === null || r === null) return null;
      const k = contracts.get(name) as string;
      return k === 'eq' ? { kind: 'eq', left: l, right: r } : { kind: k, left: l, right: r };
    }
    switch (name) {
      case 'V': { const a = node.arguments[0]; return node.arguments.length === 1 && a !== undefined && ts2.isStringLiteralLike(a) ? { kind: 'var', name: a.text } : null; }
      case 'C': {
        const a = node.arguments[0];
        if (node.arguments.length !== 1 || a === undefined) return null;
        if (ts2.isNumericLiteral(a)) return { kind: 'const', value: Number(a.text) };
        if (ts2.isPrefixUnaryExpression(a) && a.operator === ts2.SyntaxKind.MinusToken && ts2.isNumericLiteral(a.operand)) return { kind: 'const', value: -Number(a.operand.text) };
        return null;
      }
      case 'Add': case 'Sub': case 'Mul': case 'Pow': case 'Eq': {
        if (node.arguments.length !== 2) return null;
        const l = evalCtor(node.arguments[0], bindings, contracts);
        const r = evalCtor(node.arguments[1], bindings, contracts);
        if (l === null || r === null) return null;
        return name === 'Eq' ? { kind: 'eq', left: l, right: r } : { kind: name.toLowerCase(), left: l, right: r };
      }
      default: return null;
    }
  };
  const contract2 = (init: import('typescript').Expression): string | null => {
    let x: import('typescript').Expression = init;
    while (ts2.isNonNullExpression(x) || ts2.isParenthesizedExpression(x) || ts2.isAsExpression(x)) x = x.expression;
    if (ts2.isCallExpression(x) && ts2.isPropertyAccessExpression(x.expression) && x.expression.name.text === 'get') {
      const a = x.arguments[0];
      if (x.arguments.length === 1 && a !== undefined && ts2.isStringLiteralLike(a) && ['mul', 'pow', 'add', 'sub', 'div'].includes(a.text)) return a.text;
    }
    if (ts2.isArrowFunction(x) && x.parameters.length === 2 && ts2.isCallExpression(x.body)
      && ts2.isIdentifier(x.body.expression) && CTORS.has(x.body.expression.text) && x.body.arguments.length === 2) {
      const c = x.body.expression.text;
      return c === 'Eq' ? 'eq' : c.toLowerCase();
    }
    return null;
  };
  const isExprValue = (n: import('typescript').Node, bindings: Map<string, unknown>, contracts: Map<string, string>): boolean => {
    let x = n;
    while (ts2.isParenthesizedExpression(x)) x = x.expression;
    if (ts2.isIdentifier(x) && bindings.has(x.text)) return true;
    return ts2.isCallExpression(x) && ts2.isIdentifier(x.expression) && (CTORS.has(x.expression.text) || contracts.has(x.expression.text));
  };
  const recoverSegment = (segment: string, fileContractSource?: string): { forms: string[]; nodes: number; indirect: string | null; unbounded: boolean } => {
    const sf = ts2.createSourceFile('p2_fragment.ts', segment, ts2.ScriptTarget.ES2020, true, ts2.ScriptKind.TS);
    const forms: string[] = [];
    const bindings = new Map<string, unknown>();
    const contracts = new Map<string, string>();
    // R-B mirror: file-level closed helper contracts (declared OUTSIDE the
    // segment, e.g. `const mk = builders.get('mul')!`) come from the donor
    // file's own committed text.
    if (fileContractSource !== undefined && !degrade) {
      try {
        const pf = ts2.createSourceFile('p2_preamble.ts', fileContractSource, ts2.ScriptTarget.ES2020, true, ts2.ScriptKind.TS);
        const scanPre = (n: import('typescript').Node): void => {
          if (ts2.isVariableDeclaration(n) && ts2.isIdentifier(n.name) && n.initializer !== undefined) {
            const c = contract2(n.initializer);
            if (c !== null) contracts.set(n.name.text, c);
          }
          ts2.forEachChild(n, scanPre);
        };
        scanPre(pf);
      } catch { /* unparseable preamble contributes no contracts */ }
    }
    let nodes = 0;
    let indirect: string | null = null;
    let unbounded = false;
    const orderly: import('typescript').Node[] = [];
    const stack: import('typescript').Node[] = [sf];
    while (stack.length > 0) {
      const n = stack.pop() as import('typescript').Node;
      orderly.push(n);
      const kids: import('typescript').Node[] = [];
      ts2.forEachChild(n, (k) => { kids.push(k); });
      for (let k = kids.length - 1; k >= 0; k--) stack.push(kids[k]);
    }
    for (const n of orderly) {
      nodes++;
      if (ts2.isVariableDeclaration(n) && ts2.isIdentifier(n.name) && n.initializer !== undefined) {
        const c = contract2(n.initializer);
        if (c !== null && !degrade) contracts.set(n.name.text, c);
        const t = evalCtor(n.initializer, bindings, contracts);
        if (t !== null) bindings.set(n.name.text, t);
      }
      if (ts2.isCallExpression(n) && ts2.isIdentifier(n.expression)) {
        const callee = n.expression.text;
        if (callee === 'Eq' && !degrade) {
          const tree = evalCtor(n, bindings, contracts);
          if (tree !== null) { try { forms.push(normalizeEquationString(printEquation(tree as never))); } catch { /* grammar-refused: no form, not indirect */ } }
          else indirect = indirect ?? 'an Eq(...) call has arguments not exhaustively resolvable in-segment';
        } else if (!CTORS.has(callee) && !contracts.has(callee) && indirect === null) {
          const exprArgs = n.arguments.filter((a) => isExprValue(a, bindings, contracts)).length;
          if (exprArgs >= 2) indirect = `call to unknown '${callee}(…)' consumes ${exprArgs} expression values (bound identifiers count) — the alias pattern`;
        }
      }
      if (ts2.isStringLiteralLike(n) && (n.text.includes('=') || /[→≡]/.test(n.text))) {
        if (n.text.length > CAP) { unbounded = true; }
        else {
          try { parseEquation(n.text); forms.push(normalizeEquationString(n.text)); }
          catch { const sub = extract2(n.text, true); forms.push(...sub.forms); if (sub.unbounded) unbounded = true; }
        }
      }
    }
    forms.sort();
    return { forms, nodes, indirect, unbounded };
  };

  // ── path-2's OWN source facts (freeze reads + history walks) ──
  const p2LastCommit = (rel: string, cwd: string = REPO): string | null => {
    try { return execFileSync('git', ['log', '-1', '--format=%H', '--', rel], { cwd, encoding: 'utf8' }).trim() || null; } catch { return null; }
  };
  const p2ShaWalk = (rel: string, wantSha: string, cwd: string = REPO): { commit: string; text: string } | null => {
    let commits: string[] = [];
    try { commits = execFileSync('git', ['log', '--format=%H', '--', rel], { cwd, encoding: 'utf8' }).trim().split('\n').filter(Boolean); } catch { return null; }
    for (const c of commits) { const t = reader(c, rel, cwd); if (t !== null && sha256(t) === wantSha) return { commit: c, text: t }; }
    return null;
  };
  let benchFams: Array<{ familyId: string; sourceFile: string; sha256: string | null }> = [];
  try { benchFams = (JSON.parse(fs.readFileSync(path.join(REPO, 'artifacts', 'gold_standard_benchmark_freeze.json'), 'utf8')) as FreezeFamilies).body?.families ?? []; } catch { notes.push('semantic path 2: benchmark freeze unreadable'); }
  const noveltyPins = new Map<string, string | null>();
  try {
    const nf = JSON.parse(fs.readFileSync(path.join(REPO, 'artifacts', 'gold_standard_novelty_inventory_freeze.json'), 'utf8')) as NoveltyFreeze;
    for (const e of nf.body?.entries ?? []) for (const sf2 of e.provenance.sourceFiles) noveltyPins.set(sf2.path, sf2.sha256);
  } catch { notes.push('semantic path 2: novelty freeze unreadable'); }
  const famOf = (id2: string): { sourceFile: string; sha256: string | null } | null => {
    const f = benchFams.find((x) => x.familyId === id2);
    return f === undefined ? null : { sourceFile: f.sourceFile, sha256: f.sha256 };
  };

  const eqPoseCache = new Map<string, { seq: Array<{ kind: string; node: import('typescript').Expression } | null>; sha: string; rel: string; commit: string } | null>();
  const eqPoses = (): { seq: Array<{ kind: string; node: import('typescript').Expression } | null>; sha: string; rel: string; commit: string } | null => {
    const key = 'eqlevel';
    if (eqPoseCache.has(key)) return eqPoseCache.get(key) as never;
    const fam = famOf('eqlevel-ladder');
    const rel = fam?.sourceFile ?? 'tests/math0_equation_level_integration_spike.ts';
    const want = fam?.sha256 ?? null;
    const got = want === null ? null : p2ShaWalk(rel, want, REPO);
    const fallbackCommit = got === null ? p2LastCommit(rel) : null;
    const blob = got?.text ?? (fallbackCommit === null ? null : reader(fallbackCommit, rel, REPO));
    const commit = got?.commit ?? fallbackCommit ?? 'UNREADABLE';
    if (blob === null) { eqPoseCache.set(key, null); return null; }
    const sf = ts2.createSourceFile('p2_eqlevel.ts', blob, ts2.ScriptTarget.ES2020, true, ts2.ScriptKind.TS);
    // ROUND 3 (R3-E): a pose bound through ANY initializer expression is
    // resolvable — the irregular constructions (Object.assign/Object.create)
    // are exactly the shapes the complete-graph projection must see, so the
    // binding pass stores every unwrapped initializer, not only literals.
    const objBindings = new Map<string, import('typescript').Expression>();
    const unwrap = (e: import('typescript').Expression): import('typescript').Expression => {
      let x = e;
      while (ts2.isParenthesizedExpression(x) || ts2.isAsExpression(x)) x = x.expression;
      return x;
    };
    const pre = (n: import('typescript').Node): void => {
      if (ts2.isVariableDeclaration(n) && ts2.isIdentifier(n.name) && n.initializer !== undefined) {
        objBindings.set(n.name.text, unwrap(n.initializer));
      }
      ts2.forEachChild(n, pre);
    };
    pre(sf);
    const seq: Array<{ kind: string; node: import('typescript').Expression } | null> = [];
    // ROUND 3 (R3-E): an irregular top-level pose expression (e.g. an
    // Object.assign/Object.create construction) still yields a sequence
    // entry when a 'kind' string can be located anywhere inside it — the
    // complete-graph projection decides its classification.
    const findKind = (e: import('typescript').Node): string | null => {
      if (ts2.isPropertyAssignment(e) && ts2.isIdentifier(e.name) && e.name.text === 'kind' && ts2.isStringLiteralLike(e.initializer)) return e.initializer.text;
      let found: string | null = null;
      ts2.forEachChild(e, (k) => { if (found === null) found = findKind(k); });
      return found;
    };
    const visit = (n: import('typescript').Node): void => {
      if (ts2.isCallExpression(n) && ts2.isIdentifier(n.expression) && n.expression.text === 'solveLivePose' && n.arguments.length >= 1) {
        let a: import('typescript').Expression = unwrap(n.arguments[0]);
        if (ts2.isIdentifier(a) && objBindings.has(a.text)) a = objBindings.get(a.text) as import('typescript').Expression;
        const kv = findKind(a);
        seq.push(kv === null ? null : { kind: kv, node: a });
      }
      ts2.forEachChild(n, visit);
    };
    visit(sf);
    const out = { seq, sha: sha256(blob), rel, commit };
    eqPoseCache.set(key, out);
    return out;
  };
  const prop = (o: import('typescript').ObjectLiteralExpression, name: string): import('typescript').Expression | null => {
    for (const pp of o.properties) { if (ts2.isPropertyAssignment(pp) && ts2.isIdentifier(pp.name) && pp.name.text === name) return pp.initializer; }
    return null;
  };
  const P2_SCHEMAS: Record<string, string[]> = {
    'construct-function-evaluation': ['kind', 'fnId', 'args', 'expectedAnswer'],
    'construct-slope': ['kind', 'p1', 'p2', 'hint'],
    'construct-limit-candidate': ['kind', 'fnId'],
    'construct-derivative-candidate': ['kind', 'fnId'],
    'construct-antiderivative-candidate': ['kind', 'fnId'],
    'construct-definite-integral-candidate': ['kind', 'fnId', 'a', 'b'],
    'construct-ftc-evidence-candidate': ['kind', 'fnId', 'a', 'b'],
    'prove-forall-n-sum': ['kind', 'base'],
  };
  const literalIsPlainData = (e: import('typescript').Expression): boolean => {
    if (ts2.isStringLiteralLike(e) || ts2.isNumericLiteral(e)) return true;
    if (ts2.isPrefixUnaryExpression(e) && e.operator === ts2.SyntaxKind.MinusToken && ts2.isNumericLiteral(e.operand)) return true;
    if (ts2.isArrayLiteralExpression(e)) return e.elements.every((x) => literalIsPlainData(x));
    if (ts2.isObjectLiteralExpression(e)) return e.properties.every((pp) => ts2.isPropertyAssignment(pp) && ts2.isIdentifier(pp.name) && literalIsPlainData(pp.initializer));
    return false;
  };
  const emptyBind = new Map<string, unknown>();
  const emptyContracts = new Map<string, string>();
  // ROUND 3 (design §13.3 R3-E i, this path's own coding): the CLOSED
  // AST data-graph projection over a frozen pose expression — plain object
  // literals, dense literal arrays, literal scalars, Object.create(lit),
  // Object.assign(lit…), and constructor equation trees (recovered as
  // forms). Anything else is genuinely-incomplete coverage.
  const astGraphProjection = (root: import('typescript').Expression): { complete: boolean; forms: string[] } => {
    const forms: string[] = [];
    let complete = true;
    const unwrap2 = (e: import('typescript').Expression): import('typescript').Expression => {
      let x = e;
      while (ts2.isParenthesizedExpression(x) || ts2.isAsExpression(x)) x = x.expression;
      return x;
    };
    const dataWalk = (e: import('typescript').Expression, depth: number): void => {
      if (!complete) return;
      if (depth > 32) { complete = false; return; }
      const x = unwrap2(e);
      if (ts2.isCallExpression(x) && ts2.isIdentifier(x.expression) && x.expression.text === 'Eq') {
        const t = evalCtor(x, emptyBind, emptyContracts);
        if (t !== null && (t as { kind?: string }).kind === 'eq') { try { forms.push(normalizeEquationString(printEquation(t as never))); } catch { /* grammar-refused */ } return; }
        complete = false; return;
      }
      if (ts2.isStringLiteralLike(x) || ts2.isNumericLiteral(x) || x.kind === ts2.SyntaxKind.TrueKeyword || x.kind === ts2.SyntaxKind.FalseKeyword || x.kind === ts2.SyntaxKind.NullKeyword) return;
      if (ts2.isPrefixUnaryExpression(x) && x.operator === ts2.SyntaxKind.MinusToken && ts2.isNumericLiteral(x.operand)) return;
      if (ts2.isArrayLiteralExpression(x)) {
        for (const el of x.elements) { if (ts2.isOmittedExpression(el)) continue; dataWalk(el, depth + 1); }
        return;
      }
      if (ts2.isObjectLiteralExpression(x)) {
        for (const pp of x.properties) {
          if (!ts2.isPropertyAssignment(pp) || !(ts2.isIdentifier(pp.name) || ts2.isStringLiteralLike(pp.name))) { complete = false; return; }
          dataWalk(pp.initializer, depth + 1);
        }
        return;
      }
      if (ts2.isCallExpression(x) && ts2.isPropertyAccessExpression(x.expression) && ts2.isIdentifier(x.expression.expression) && x.expression.expression.text === 'Object') {
        const m = x.expression.name.text;
        if (m === 'create' && x.arguments.length === 1) { dataWalk(x.arguments[0], depth + 1); return; }
        if (m === 'assign' && x.arguments.length >= 1) { for (const a of x.arguments) dataWalk(a, depth + 1); return; }
      }
      complete = false;
    };
    dataWalk(root, 0);
    return { complete, forms: forms.sort() };
  };
  const projectPose2 = (kind: string, node: import('typescript').Expression): { status: SemanticCoverage['status']; forms: string[]; proofKind: string | null } => {
    const first = projectPose2Schema(kind, node);
    if (first.status !== 'unresolved-semantic-capture' || degrade) return first;
    // ROUND 3 (R3-E i): the schema path refused — the complete AST
    // data-graph projection decides (mirrors path 1's written rule in this
    // path's own coding).
    const g = astGraphProjection(node);
    if (!g.complete) return first;
    if (g.forms.length > 0) return { status: 'form-bearing', forms: g.forms, proofKind: null };
    return { status: 'mechanically-disjoint', forms: [], proofKind: 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION' };
  };
  const projectPose2Schema = (kind: string, nodeIn: import('typescript').Expression): { status: SemanticCoverage['status']; forms: string[]; proofKind: string | null } => {
    if (!ts2.isObjectLiteralExpression(nodeIn)) return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
    const node = nodeIn;
    if (!node.properties.every((pp) => ts2.isPropertyAssignment(pp) && ts2.isIdentifier(pp.name))) return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
    const names = node.properties.map((pp) => ((pp as import('typescript').PropertyAssignment).name as import('typescript').Identifier).text);
    if (kind === 'prove-expression-equivalence') {
      if (degrade) return { status: 'mechanically-disjoint', forms: [], proofKind: 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION' };
      if ([...names].sort().join(',') !== 'kind,left,right') return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
      const l = prop(node, 'left'); const r = prop(node, 'right');
      if (l === null || r === null) return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
      const lt = evalCtor(l, emptyBind, emptyContracts); const rt = evalCtor(r, emptyBind, emptyContracts);
      if (lt === null || rt === null) return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
      try { return { status: 'form-bearing', forms: [normalizeEquationString(printEquation({ kind: 'eq', left: lt, right: rt } as never))], proofKind: null }; } catch { return { status: 'unresolved-semantic-capture', forms: [], proofKind: null }; }
    }
    if (kind === 'solve-equation') {
      if (degrade) return { status: 'mechanically-disjoint', forms: [], proofKind: 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION' };
      if ([...names].sort().join(',') !== 'goal,kind,premises') return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
      const prem = prop(node, 'premises'); const goal = prop(node, 'goal');
      if (prem === null || goal === null || !ts2.isArrayLiteralExpression(prem)) return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
      const forms: string[] = [];
      for (const el of prem.elements) {
        const t = evalCtor(el, emptyBind, emptyContracts);
        if (t === null || (t as { kind?: string }).kind !== 'eq') return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
        try { forms.push(normalizeEquationString(printEquation(t as never))); } catch { return { status: 'unresolved-semantic-capture', forms: [], proofKind: null }; }
      }
      const g = evalCtor(goal, emptyBind, emptyContracts);
      if (g === null || (g as { kind?: string }).kind !== 'eq') return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
      try { forms.push(normalizeEquationString(printEquation(g as never))); } catch { return { status: 'unresolved-semantic-capture', forms: [], proofKind: null }; }
      forms.sort();
      return { status: 'form-bearing', forms, proofKind: null };
    }
    if (kind === 'evaluate-expression') {
      if ([...names].sort().join(',') !== 'at,body,kind,param') return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
      const body = prop(node, 'body');
      const bodyTree = body === null || degrade ? null : evalCtor(body, emptyBind, emptyContracts);
      if (bodyTree === null) return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
      return { status: 'mechanically-disjoint', forms: [], proofKind: 'CLOSED_ARTIFACT_KIND_OUTSIDE_MATH0_CANDIDATE_ONTOLOGY' };
    }
    const schema = P2_SCHEMAS[kind];
    if (schema === undefined) return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
    if (!names.every((x) => schema.includes(x))) return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
    for (const pp of node.properties) {
      const nm = ((pp as import('typescript').PropertyAssignment).name as import('typescript').Identifier).text;
      if (nm === 'kind') continue;
      if (!literalIsPlainData((pp as import('typescript').PropertyAssignment).initializer)) return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
    }
    const required = schema.filter((f) => f !== 'kind' && f !== 'expectedAnswer' && f !== 'hint');
    if (!required.every((f) => names.includes(f))) return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
    // R-F mirror: mandatory x/y on point-typed fields.
    for (const f of ['p1', 'p2']) {
      if (!names.includes(f)) continue;
      const v = prop(node, f);
      if (v === null || !ts2.isObjectLiteralExpression(v)) return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
      const pk = v.properties.map((pp) => (ts2.isPropertyAssignment(pp) && ts2.isIdentifier(pp.name) ? pp.name.text : '?'));
      if (!pk.includes('x') || !pk.includes('y')) return { status: 'unresolved-semantic-capture', forms: [], proofKind: null };
    }
    return { status: 'mechanically-disjoint', forms: [], proofKind: 'CLOSED_ARTIFACT_KIND_OUTSIDE_MATH0_CANDIDATE_ONTOLOGY' };
  };

  const labelRegexFor = (chunkId: string): RegExp | null => {
    if (chunkId === 'math0-chunk-A') return /record\('([^']{3,90})'/g;
    const rule = CHUNK_RUNG_RULES.find((r) => r.chunk === chunkId);
    return rule === undefined ? null : new RegExp(rule.pattern, 'g');
  };
  const P2_CHUNK_DONORS: Record<string, string> = {
    'math0-chunk-A': 'tests/math0_chunkA_codex_validation.test.ts',
    'math0-chunk-B': 'tests/math0_chunkB_codex_validation.test.ts',
    'math0-chunk-C': 'tests/math0_chunkC_number_systems_spike.ts',
    'math0-chunk-D': 'tests/math0_chunkD_polynomial_depth_spike.ts',
    'math0-chunk-E': 'tests/math0_chunkE_functions_graphs_spike.ts',
    'math0-chunk-F': 'tests/math0_chunkF_limit_spike.ts',
    'math0-chunk-G': 'tests/math0_chunkG_differential_spike.ts',
    'math0-chunk-H': 'tests/math0_chunkH_integral_ftc_spike.ts',
  };
  const P2_CARRIER_SRC: Record<string, string> = {
    'math0-chunk-A': 'tests/math0_chunkA_codex_validation.test.ts',
    'math0-chunk-B': 'tests/math0_chunkB_codex_validation.test.ts',
    'math0-chunk-C': 'src/domains/math0/numberSystems.ts',
    'math0-chunk-D': 'tests/math0_chunkD_polynomial_depth_spike.ts',
    'math0-chunk-E': 'tests/math0_chunkE_functions_graphs_spike.ts',
    'math0-chunk-F': 'tests/math0_chunkF_limit_spike.ts',
    'math0-chunk-G': 'tests/math0_chunkG_differential_spike.ts',
    'math0-chunk-H': 'tests/math0_chunkH_integral_ftc_spike.ts',
  };
  const segCache = new Map<string, { segments: string[]; sha: string; blob: string; rel: string; commit: string } | { failure: string } | null>();
  const chunkSegments = (chunkId: string): { segments: string[]; sha: string; blob: string; rel: string; commit: string } | { failure: string } | null => {
    if (segCache.has(chunkId)) return segCache.get(chunkId) as never;
    const rel = P2_CHUNK_DONORS[chunkId];
    let out: { segments: string[]; sha: string; blob: string; rel: string; commit: string } | { failure: string } | null = null;
    const pinnedRel = P2_CARRIER_SRC[chunkId];
    const pin = noveltyPins.get(pinnedRel) ?? null;
    const src = (() => {
      if (rel === pinnedRel && pin !== null) { const got = p2ShaWalk(rel, pin, REPO); if (got !== null) return { text: got.text, commit: got.commit }; }
      const c = p2LastCommit(rel);
      const t = c === null ? null : reader(c, rel, REPO);
      return t === null ? null : { text: t, commit: c as string };
    })();
    const blob = src?.text ?? null;
    if (blob !== null) {
      const re = labelRegexFor(chunkId);
      if (re !== null) {
        const sites: number[] = [];
        for (const m of blob.matchAll(re)) sites.push(m.index as number);
        const segs: string[] = [];
        let failure: string | null = null;
        for (let i = 0; i < sites.length; i++) {
          if (i + 1 < sites.length) segs.push(blob.slice(sites[i], sites[i + 1]));
          else {
            const after = blob.slice(sites[i]);
            const closer = /\n\}[^\n]*/.exec(after);
            if (closer === null) { failure = 'the final rung has no enclosing top-level delimiter — typed capture failure (path 2)'; break; }
            segs.push(after.slice(0, (closer.index as number) + closer[0].length + 1));
          }
        }
        out = failure !== null ? { failure } : { segments: segs, sha: sha256(blob), blob, rel, commit: src?.commit ?? 'UNREADABLE' };
      }
    }
    segCache.set(chunkId, out);
    return out;
  };

  try {
    for (const id of ids) {
      const cid = id.canonicalId;
      const put = (st: SemanticCoverage['status'], forms: string[], proofKind: string | null, obsSha: string, srcPath: string, srcCommit: string): void => {
        statusById.set(cid, st);
        // ROUND 3 (R3-B): recovered forms persist for EVERY status — an
        // unresolved row's preserved forms still reach the comparison.
        if (forms.length > 0) formsById.set(cid, forms);
        proofKindById.set(cid, proofKind);
        sourceShaById.set(cid, obsSha);
        sourceIdentityById.set(cid, { sourcePath: srcPath, sourceCommit: srcCommit, sourceSha256: obsSha });
      };
      const em = /^math0-eqlevel:eq-(\d\d)-/.exec(cid);
      if (em !== null) {
        const rec = eqPoses();
        if (rec === null) { put('unresolved-semantic-capture', [], null, 'UNREADABLE', 'tests/math0_equation_level_integration_spike.ts', 'UNREADABLE'); continue; }
        const entry = rec.seq[Number(em[1]) - 1] ?? null;
        if (entry === null) { put('unresolved-semantic-capture', [], null, rec.sha, rec.rel, rec.commit); continue; }
        const r2 = projectPose2(entry.kind, entry.node);
        put(r2.status, r2.forms, r2.proofKind, rec.sha, rec.rel, rec.commit);
        continue;
      }
      const cm = /^(math0-chunk-[A-H]):r(\d\d)-/.exec(cid);
      if (cm !== null) {
        const relC = P2_CHUNK_DONORS[cm[1]];
        const got = chunkSegments(cm[1]);
        if (got === null) { put('unresolved-semantic-capture', [], null, 'UNREADABLE', relC, 'UNREADABLE'); continue; }
        if ('failure' in got) { put('unresolved-semantic-capture', [], null, 'UNREADABLE', relC, 'UNREADABLE'); continue; }
        const seg = got.segments[Number(cm[2]) - 1] ?? null;
        if (seg === null) { put('unresolved-semantic-capture', [], null, got.sha, got.rel, got.commit); continue; }
        const r2 = recoverSegment(seg, got.blob);
        // ROUND 3 (R3-B): over-cap incompleteness governs BEFORE recovered
        // forms — the forms are preserved on the unresolved row.
        if (r2.indirect !== null) put('unresolved-semantic-capture', [], null, got.sha, got.rel, got.commit);
        else if (r2.unbounded) put('unresolved-semantic-capture', r2.forms, null, got.sha, got.rel, got.commit);
        else if (r2.forms.length > 0) put('form-bearing', r2.forms, null, got.sha, got.rel, got.commit);
        else put('mechanically-disjoint', [], 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION', got.sha, got.rel, got.commit);
        continue;
      }
      if (/^math0-chunk-[A-H]$/.test(cid)) {
        const rel = P2_CARRIER_SRC[cid];
        const pin = noveltyPins.get(rel) ?? null;
        const got = pin === null ? null : p2ShaWalk(rel, pin, REPO);
        if (got === null) { put('unresolved-semantic-capture', [], null, 'UNREADABLE', rel, 'UNREADABLE'); continue; }
        const r2 = recoverSegment(got.text);
        if (r2.indirect !== null) put('unresolved-semantic-capture', [], null, sha256(got.text), rel, got.commit);
        else if (r2.unbounded) put('unresolved-semantic-capture', r2.forms, null, sha256(got.text), rel, got.commit);
        else if (r2.forms.length > 0) put('form-bearing', r2.forms, null, sha256(got.text), rel, got.commit);
        else put('mechanically-disjoint', [], 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION', sha256(got.text), rel, got.commit);
        continue;
      }
      if (/^math0-law:sum-/.test(cid)) {
        const rel = 'src/domains/math0/integralObjects.ts';
        const pin = noveltyPins.get(rel) ?? null;
        const got = pin === null ? null : p2ShaWalk(rel, pin, REPO);
        if (got === null) { put('unresolved-semantic-capture', [], null, 'UNREADABLE', rel, 'UNREADABLE'); continue; }
        const start = got.text.indexOf('export function abstractSumLaw');
        const endRel = start === -1 ? -1 : got.text.indexOf('\n}', start);
        if (start === -1 || endRel === -1) { put('unresolved-semantic-capture', [], null, sha256(got.text), rel, got.commit); continue; }
        const r2 = recoverSegment(got.text.slice(start, endRel + 2));
        if (r2.indirect !== null) put('unresolved-semantic-capture', [], null, sha256(got.text), rel, got.commit);
        else if (r2.unbounded) put('unresolved-semantic-capture', r2.forms, null, sha256(got.text), rel, got.commit);
        else if (r2.forms.length > 0) put('form-bearing', r2.forms, null, sha256(got.text), rel, got.commit);
        else put('mechanically-disjoint', [], 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION', sha256(got.text), rel, got.commit);
        continue;
      }
      if (/^math0-law:registered:/.test(cid)) {
        const rel = 'src/run/showcase_runner.ts';
        const c = p2LastCommit(rel);
        const obs = c === null ? null : reader(c, rel, REPO);
        if (obs === null) { put('unresolved-semantic-capture', [], null, 'UNREADABLE', rel, 'UNREADABLE'); continue; }
        // ROUND 3 (design §13.3 R3-E ii, this path's own coding): follow the
        // committed chain register('<name>', <id>) → const <id> =
        // abstractLaw(<fn>()) → function <fn>() { closed traces }; recover
        // the traces with THIS path's evaluator, feed PRODUCTION abstractLaw
        // (a shared production authority, like the parser), render, and
        // normalize. Any unavailable step keeps UNRESOLVED.
        const nameM = /^math0-law:registered:(.+)$/.exec(cid);
        const derive2 = (): { st: SemanticCoverage['status']; forms: string[] } => {
          const un = { st: 'unresolved-semantic-capture' as const, forms: [] as string[] };
          const siteRe = /register\(\s*'([^']+)'\s*,\s*([A-Za-z_$][A-Za-z0-9_$]*)/g;
          let site: RegExpExecArray | null = null;
          for (let m2: RegExpExecArray | null; (m2 = siteRe.exec(obs)) !== null;) {
            const slug = m2[1].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
            if (slug === (nameM?.[1] ?? '')) { site = m2; break; }
          }
          if (site === null) return un;
          const bind = new RegExp(`const\\s+${site[2]}\\s*=\\s*(?:[A-Za-z_$][A-Za-z0-9_$]*\\s*\\?\\s*)?abstractLaw\\(\\s*([A-Za-z_$][A-Za-z0-9_$]*)\\(\\)\\s*\\)`).exec(obs);
          if (bind === null) return un;
          const fnStart = obs.indexOf(`function ${bind[1]}(`);
          const fnEnd = fnStart === -1 ? -1 : obs.indexOf('\n}', fnStart);
          if (fnStart === -1 || fnEnd === -1) return un;
          const sfb = ts2.createSourceFile('p2_traces.ts', obs.slice(fnStart, fnEnd + 2), ts2.ScriptTarget.ES2020, true, ts2.ScriptKind.TS);
          const traces: unknown[] = [];
          let open = false;
          const vis = (n: import('typescript').Node): void => {
            if (ts2.isCallExpression(n) && ts2.isIdentifier(n.expression) && n.expression.text === 'Eq') {
              const t = evalCtor(n, emptyBind, emptyContracts);
              if (t !== null && (t as { kind?: string }).kind === 'eq') traces.push(t); else open = true;
              return;
            }
            ts2.forEachChild(n, vis);
          };
          vis(sfb);
          if (open || traces.length < 3) return un;
          let law: import('../domains/math0/lawAbstraction').LawCandidate | null = null;
          /* eslint-disable-next-line @typescript-eslint/no-var-requires */
          try { law = (require('../domains/math0/lawAbstraction') as typeof import('../domains/math0/lawAbstraction')).abstractLaw(traces as never); } catch { return un; }
          if (law === null) return un;
          let bad = false;
          const rend = (d: { op: string; [k: string]: unknown }): unknown => {
            if (d.op === 'param') return { kind: 'var', name: `p${d.i as number}` };
            if (d.op === 'dconst') return { kind: 'const', value: d.v as number };
            if (d.op === 'dadd' || d.op === 'dsub') return { kind: d.op === 'dadd' ? 'add' : 'sub', left: rend(d.l as never), right: rend(d.r as never) };
            if (d.op === 'dapplyOp' && (d.opName === 'mul' || d.opName === 'pow')) return { kind: d.opName, left: rend(d.l as never), right: rend(d.r as never) };
            bad = true; return { kind: 'const', value: 0 };
          };
          const lhs = rend(law.lhs as never); const rhs = rend(law.rhs as never);
          if (bad) return un;
          try { return { st: 'form-bearing', forms: [normalizeEquationString(printEquation({ kind: 'eq', left: lhs, right: rhs } as never))] }; } catch { return un; }
        };
        const d2 = derive2();
        put(d2.st, d2.forms, null, sha256(obs), rel, c as string);
        continue;
      }
      if (cid === 'math0-licensed-def:pow' || cid === 'math0-licensed-def:div') {
        const rel = 'src/run/math0_spine_runner.ts';
        const c = p2LastCommit(rel);
        const obs = c === null ? null : reader(c, rel, REPO);
        if (obs === null) { put('unresolved-semantic-capture', [], null, 'UNREADABLE', rel, 'UNREADABLE'); continue; }
        const op = cid.endsWith('pow') ? 'pow' : 'div';
        const bodyName = op === 'div' ? 'DIV_BODY' : 'POW_BODY';
        const site = new RegExp(`^.*registerDefinition\\(\\{\\s*opName:\\s*'${op}'.*$`, 'm').exec(obs)?.[0] ?? null;
        const body = new RegExp(`^.*const ${bodyName}[^\\n]*$`, 'm').exec(obs)?.[0] ?? null;
        if (site === null || body === null) { put('unresolved-semantic-capture', [], null, sha256(obs), rel, c as string); continue; }
        const r2 = recoverSegment(`${body}\n${site}`);
        if (r2.indirect !== null) put('unresolved-semantic-capture', [], null, sha256(obs), rel, c as string);
        else if (r2.unbounded) put('unresolved-semantic-capture', r2.forms, null, sha256(obs), rel, c as string);
        else if (r2.forms.length > 0) put('form-bearing', r2.forms, null, sha256(obs), rel, c as string);
        else put('mechanically-disjoint', [], 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION', sha256(obs), rel, c as string);
        continue;
      }
      if (/^gametheory:G[0-5]/.test(cid)) {
        const relMap: Record<string, string> = {
          'gametheory:G0': 'src/domains/gametheory/g0Poses.ts', 'gametheory:G1': 'src/domains/gametheory/g1DominanceDiscovery.ts',
          'gametheory:G2': 'src/domains/gametheory/g2BestResponseDiscovery.ts', 'gametheory:G3A': 'src/domains/gametheory/g3aIesds.ts',
          'gametheory:G3B': 'src/domains/gametheory/g3bPureProfiles.ts', 'gametheory:G3C': 'src/domains/gametheory/g3cParetoTension.ts',
          'gametheory:G4': 'src/domains/gametheory/g4NoPureWall.ts', 'gametheory:G5': 'src/domains/gametheory/g5MixedSupport.ts',
        };
        const rel = relMap[cid];
        const pin = noveltyPins.get(rel) ?? null;
        const got = pin === null ? null : p2ShaWalk(rel, pin, REPO);
        if (got === null) { put('unresolved-semantic-capture', [], null, 'UNREADABLE', rel, 'UNREADABLE'); continue; }
        const r2 = recoverSegment(got.text);
        if (r2.indirect !== null) put('unresolved-semantic-capture', [], null, sha256(got.text), rel, got.commit);
        else if (r2.unbounded) put('unresolved-semantic-capture', r2.forms, null, sha256(got.text), rel, got.commit);
        else if (r2.forms.length > 0) put('form-bearing', r2.forms, null, sha256(got.text), rel, got.commit);
        else put('mechanically-disjoint', [], 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION', sha256(got.text), rel, got.commit);
        continue;
      }
      if (cid === 'gametheory:G6' || cid === 'gametheory:G7') {
        const rel = 'core/GOLD_STANDARD_HUNT_PREREGISTRATION.md';
        const c = p2LastCommit(rel, LIMO);
        const obs = c === null ? null : reader(c, rel, LIMO);
        const srcPath = `limo-populated/${rel}`;
        const text = GT_DESIGN_EXCLUSION_TEXTS[cid === 'gametheory:G6' ? 'G6' : 'G7'];
        const ex = extract2(text);
        if (ex.unbounded) put('unresolved-semantic-capture', ex.forms, null, obs === null ? 'UNREADABLE' : sha256(obs), srcPath, c ?? 'UNREADABLE');
        else if (ex.forms.length > 0) put('form-bearing', ex.forms, null, obs === null ? 'UNREADABLE' : sha256(obs), srcPath, c ?? 'UNREADABLE');
        else put('mechanically-disjoint', [], 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION', obs === null ? 'UNREADABLE' : sha256(obs), srcPath, c ?? 'UNREADABLE');
        continue;
      }
      if (cid === 'math0-law:mul-definition-family' || cid === 'math0-licensed-def:mul') {
        const expand2b = (v: string, n: number): string => Array.from({ length: n }, () => v).join(' + ');
        const forms = [2, 3, 4, 5].map((n) => normalizeEquationString(`x * ${n} = ${expand2b('x', n)}`)).sort();
        const rel = cid === 'math0-licensed-def:mul' ? 'src/run/math0_spine_runner.ts' : 'src/domains/math0/lawAbstraction.ts';
        const c = p2LastCommit(rel);
        const obs = c === null ? null : reader(c, rel, REPO);
        if (cid === 'math0-licensed-def:mul' && obs !== null) {
          const site = /^.*registerDefinition\(\{\s*opName:\s*'mul'.*$/m.exec(obs)?.[0] ?? null;
          const body = /^.*const MUL_BODY[^\n]*$/m.exec(obs)?.[0] ?? null;
          if (site !== null && body !== null) {
            const r2 = recoverSegment(`${body}\n${site}`);
            if (r2.indirect === null) forms.push(...r2.forms);
          }
        }
        put('form-bearing', forms.sort(), null, obs === null ? 'UNREADABLE' : sha256(obs), rel, c ?? 'UNREADABLE');
        continue;
      }
      // classical-poc frozen problems — own freeze read + own extraction
      if (/^classical:/.test(cid) && cid !== 'classical:L0-L6-universe') {
        const fam = famOf('classical-poc');
        const relX = fam?.sourceFile ?? 'UNKNOWN';
        const got = fam?.sha256 == null ? null : p2ShaWalk(fam.sourceFile, fam.sha256, REPO);
        if (got === null) { put('unresolved-semantic-capture', [], null, 'UNREADABLE', relX, 'UNREADABLE'); continue; }
        const pid = cid.slice('classical:'.length).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const m2 = new RegExp(`id:\\s*'${pid}',\\s*[\\r\\n]+\\s*premises:\\s*\\[([^\\]]*)\\],\\s*[\\r\\n]+\\s*conclusion:\\s*'([^']+)'`).exec(got.text);
        if (m2 === null) { put('unresolved-semantic-capture', [], null, sha256(got.text), relX, got.commit); continue; }
        const pool = `${m2[1]} ${m2[2]}`;
        const ex = extract2(pool);
        if (ex.unbounded) put('unresolved-semantic-capture', ex.forms, null, sha256(got.text), relX, got.commit);
        else if (ex.forms.length > 0) put('form-bearing', ex.forms, null, sha256(got.text), relX, got.commit);
        else put('mechanically-disjoint', [], 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION', sha256(got.text), relX, got.commit);
        continue;
      }
      // math0-foundation rows — own freeze P(...) extraction
      if (/^math0-foundation:/.test(cid)) {
        const fam = famOf('math-poc');
        const relX = fam?.sourceFile ?? 'UNKNOWN';
        const got = fam?.sha256 == null ? null : p2ShaWalk(fam.sourceFile, fam.sha256, REPO);
        if (got === null) { put('unresolved-semantic-capture', [], null, 'UNREADABLE', relX, 'UNREADABLE'); continue; }
        const pid = cid.slice('math0-foundation:'.length).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const m2 = new RegExp(`P\\('${pid}',\\s*'[^']*',\\s*\\[([^\\]]*)\\],\\s*'([^']*)'\\)`).exec(got.text);
        if (m2 === null) { put('unresolved-semantic-capture', [], null, sha256(got.text), relX, got.commit); continue; }
        const ex = extract2(`${m2[1]} ${m2[2]}`);
        if (ex.unbounded) put('unresolved-semantic-capture', ex.forms, null, sha256(got.text), relX, got.commit);
        else if (ex.forms.length > 0) put('form-bearing', ex.forms, null, sha256(got.text), relX, got.commit);
        else put('unresolved-semantic-capture', [], null, sha256(got.text), relX, got.commit);
        continue;
      }
      // classical-curriculum rows + basis — own committed-doc walk
      if (/^classical-curriculum:/.test(cid) || cid === 'classical:L0-L6-universe') {
        const c = p2LastCommit(CLASSICAL_CURRICULUM_DOC, LIMO);
        const doc = c === null ? null : reader(c, CLASSICAL_CURRICULUM_DOC, LIMO);
        const srcPath = `limo-populated/${CLASSICAL_CURRICULUM_DOC}`;
        if (doc === null) { put('unresolved-semantic-capture', [], null, 'UNREADABLE', srcPath, 'UNREADABLE'); continue; }
        if (cid === 'classical:L0-L6-universe') { put('mechanically-disjoint', [], 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION', sha256(doc), srcPath, c as string); continue; }
        // own row walk (mirrors the documented rule with its own code)
        let heading = 'preamble'; let prevPipe = false; const counts = new Map<string, number>();
        let found: string | null = null;
        for (const line of doc.split('\n')) {
          const hm = /^#{2,3}\s+(.+)$/.exec(line);
          if (hm !== null) { heading = hm[1].trim(); prevPipe = false; continue; }
          if (!line.startsWith('|')) { prevPipe = false; continue; }
          if (!prevPipe) { prevPipe = true; continue; }
          if (/^\|[\s:|-]+\|?\s*$/.test(line)) continue;
          const firstCell = line.split('|').map((x) => x.trim()).filter((x) => x.length > 0)[0] ?? 'row';
          const slug = (x: string): string => x.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
          const base = `classical-curriculum:${slug(heading)}:${slug(firstCell)}`;
          const n2 = (counts.get(base) ?? 0) + 1;
          counts.set(base, n2);
          const rid = n2 === 1 ? base : `${base}-${n2}`;
          if (rid === cid) { found = line; break; }
        }
        if (found === null) { put('unresolved-semantic-capture', [], null, sha256(doc), srcPath, c as string); continue; }
        const ex = extract2(found);
        if (ex.unbounded) put('unresolved-semantic-capture', ex.forms, null, sha256(doc), srcPath, c as string);
        else if (ex.forms.length > 0) put('form-bearing', ex.forms, null, sha256(doc), srcPath, c as string);
        else put('mechanically-disjoint', [], 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION', sha256(doc), srcPath, c as string);
        continue;
      }
      // fixture rows (TEST-ONLY seam, documented): controls probe path-2
      // extraction semantics directly through `fixture:`-prefixed ids whose
      // content IS the artifact under test.
      if (/^fixture:/.test(cid)) {
        // ROUND 3 (R3-A): the fixture route IS the segment-literal probe
        // seam — it applies the full per-literal discipline including the
        // relation-occurrence enumeration (withNotation). Its source
        // identity is the content itself, so path/commit mirror the
        // fixture's own claims (no external read exists to bind).
        const ex = extract2(id.content ?? '', true);
        if (ex.unbounded) put('unresolved-semantic-capture', ex.forms, null, sha256(id.content ?? ''), id.sourcePath, id.sourceCommit);
        else if (ex.forms.length > 0) put('form-bearing', ex.forms, null, sha256(id.content ?? ''), id.sourcePath, id.sourceCommit);
        else put('mechanically-disjoint', [], 'STRUCTURAL_PROJECTION_COMPLETE_NO_EQUATION', sha256(id.content ?? ''), id.sourcePath, id.sourceCommit);
        continue;
      }
      // anything else: unknown to path 2 → typed
      put('unresolved-semantic-capture', [], null, 'UNREADABLE', '(no-derivation-rule)', 'UNREADABLE');
      notes.push(`semantic path 2: no independent derivation rule for '${cid}'`);
    }
  } catch (e) { notes.push(`semantic path 2: derivation failed (${e instanceof Error ? e.message : String(e)})`); }
  return { formsById, statusById, proofKindById, sourceShaById, sourceIdentityById, notes };
}

const BUILT = buildAllCurriculumIdentities();
export const ALL_CURRICULUM_IDENTITIES: ReadonlyArray<CurriculumIdentity> = BUILT.identities;
export const IDENTITY_BUILD_NOTES: ReadonlyArray<string> = BUILT.buildNotes;
