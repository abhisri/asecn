// run/gold_hunt_dryrun.ts — GOLD-HUNT DRY-RUN HARNESS — **DRY_RUN_NOT_HUNT**
// (pre-hunt mega build, 2026-07-09, Fable 5). SPIKE-BRANCH-ONLY · NO_HEADLINE.
// Design: src/spine/PRE_HUNT_EXECUTION_DESIGN.md §6 — read it first.
//
// WHAT THIS IS: a plumbing proof on a TINY sample (1 seed × 1 substrate
// condition, a handful of poses). It proves: run metadata is created; the
// passive capture layer attaches; the result header embeds the three freeze
// hashes; the wall catalog exports mechanically; result classes are assigned
// mechanically; no interactive steering exists (batch, no prompts, no
// intermediate-board inspection); no protocol file is mutated.
//
// WHAT THIS IS NOT: the hunt. `guardHuntExecution` refuses any config larger
// than 1×1 unless an explicit executeHunt flag is passed (defaults FALSE) —
// and even then throws HUNT-EXECUTION-NOT-IMPLEMENTED: this build CANNOT run
// the 48-run hunt, by construction. The dry-run result is labelled
// DRY_RUN_NOT_HUNT in every section and can never count toward
// GOLD_STANDARD_MET.
//
// Run: npm run dryrun:gold-hunt-harness

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { WallLedger } from '../core/audit/wallLedger';
import { classify, classifyWiderSort, NumberSystemJudge } from '../domains/math0/numberSystems';
import { parseEquation, Eq, Add, Mul, C, V, MathEquation } from '../domains/math0/ast';
import { attachHuntCapture, collectHuntRecords, exportWallCatalog, WallCatalog } from '../spike/passiveWallLedger';

// ── the execution guard (exported for the controls) ──────────────────────────

export interface HuntConfig {
  seeds: number[];
  substrateConditions: string[];
}

/** Refuses real hunt configs. The executeHunt flag DEFAULTS FALSE; passing it
 *  does not enable execution either — this build cannot run the hunt. */
export function guardHuntExecution(config: HuntConfig, flags: { executeHunt?: boolean } = {}): { ok: true; mode: 'DRY_RUN_NOT_HUNT' } {
  const cells = config.seeds.length * config.substrateConditions.length;
  if (cells > 1) {
    if (flags.executeHunt !== true) {
      throw new Error(`HUNT-CONFIG-REFUSED: config spans ${cells} run cells (>1). The real hunt is NOT authorized here; executeHunt defaults false. Use the frozen protocol + a director-authorized executor.`);
    }
    throw new Error('HUNT-EXECUTION-NOT-IMPLEMENTED: this harness is the DRY-RUN plumbing proof only — the 48-run hunt executor is deliberately not built here (preregistration §7 gates execution).');
  }
  return { ok: true, mode: 'DRY_RUN_NOT_HUNT' };
}

// ── mechanical result classification (§5.3, pre-named classes) ───────────────

export interface CandidateVerdict { candidateId: string; criteriaPassed: 0 | 1 | 2 | 3 | 4 }
export type HuntResultClass = 'GOLD_STANDARD_MET' | 'NEAR_MISS_CATALOG' | 'NEGATIVE_RESULT';

/** Pure. GOLD_STANDARD_MET additionally REQUIRES council validation before it
 *  may be claimed anywhere — the returned flag says so mechanically. */
export function assignResultClass(candidates: ReadonlyArray<CandidateVerdict>): { resultClass: HuntResultClass; councilValidationRequired: boolean; note: string } {
  const best = candidates.reduce((m, c) => Math.max(m, c.criteriaPassed), 0);
  if (best >= 4) return { resultClass: 'GOLD_STANDARD_MET', councilValidationRequired: true, note: '≥1 candidate passes all four §1 criteria MECHANICALLY — the class is claimable only after council validation' };
  if (best >= 2) return { resultClass: 'NEAR_MISS_CATALOG', councilValidationRequired: false, note: 'best candidate passes 2–3 criteria — catalogued with failed gates' };
  return { resultClass: 'NEGATIVE_RESULT', councilValidationRequired: false, note: 'no candidate passes ≥2 criteria — reported with full search-cost data, explicitly not spun' };
}

// ── freeze-hash reader (header embedding; warns, never fakes) ─────────────────

function readFreezeHash(artifactPath: string): { hash: string } | { warning: string } {
  try {
    const parsed = JSON.parse(fs.readFileSync(artifactPath, 'utf8')) as { contentHash?: unknown };
    if (typeof parsed.contentHash === 'string' && parsed.contentHash.length > 0) return { hash: parsed.contentHash };
    return { warning: `${path.basename(artifactPath)}: no contentHash field` };
  } catch {
    return { warning: `${path.basename(artifactPath)}: missing or unreadable — generate it before run 1 (freeze precedes execution)` };
  }
}

// ── the dry run ───────────────────────────────────────────────────────────────

export async function runDryRun(): Promise<{ catalog: WallCatalog; resultDoc: string }> {
  const config: HuntConfig = { seeds: [1], substrateConditions: ['math0'] };
  const guard = guardHuntExecution(config);                       // 1×1 → allowed, DRY mode

  WallLedger.reset(); WallLedger.setEnabled(true);
  const attach = attachHuntCapture({ runId: 'gold_hunt_dryrun_s1_math0', seed: 1, substrateCondition: 'math0' });
  if (!attach.ok) throw new Error(`dry-run: capture attach refused — ${attach.refusal}`);
  const session = attach.session;

  // Tiny sample through the EXISTING observed surfaces (no new wraps): two
  // wall-bound poses, one solvable (must NOT be captured as a wall), one
  // invalid (recorded as an honest boundary-REJECTED; UNKNOWN shape), one
  // wider-sort boundary (REPRESENTATION shape variety).
  const judge = new NumberSystemJudge();
  const sample: MathEquation[] = [
    parseEquation('x + 8 = 3'),                                    // wall (sign)
    parseEquation('5 + x = 0'),                                    // wall (sign, target 0)
    parseEquation('9 - 4 = x'),                                    // SOLVED — not a wall
    Eq(V('x'), Add(V('x'), C(1))) as MathEquation,                 // REJECTED-invalid — recorded, foreign
  ];
  const outcomes: string[] = [];
  for (const eq of sample) {
    const out = await classify(eq, 'nonnegative', judge);
    WallLedger.observe('math0', 'chunkC-classify', eq, out);       // the same one-line observe used across harnesses
    outcomes.push(out.status);
  }
  const wider = await classifyWiderSort(Eq(Add(Mul(C(2), V('u')), C(5)), C(0)) as MathEquation, 'nonnegative', judge);
  outcomes.push((wider as { status: string }).status);             // records via its own C6-E2 wrap

  const collected = collectHuntRecords(session);
  const catalog = exportWallCatalog(collected);

  // Header hashes (freeze artifacts must exist before run 1; the dry run
  // demonstrates the embedding and warns honestly when absent).
  const art = (f: string) => path.join(__dirname, '..', '..', 'artifacts', f);
  const freezes = {
    noveltyInventory: readFreezeHash(art('gold_standard_novelty_inventory_freeze.json')),
    benchmarkFreeze: readFreezeHash(art('gold_standard_benchmark_freeze.json')),
    budgetFreeze: readFreezeHash(art('gold_standard_budget_freeze.json')),
  };
  const freezeLine = (k: string, v: { hash: string } | { warning: string }): string =>
    'hash' in v ? `- ${k}: \`${v.hash}\`` : `- ${k}: **WARNING — ${v.warning}**`;

  // Mechanical class assignment over the (empty) candidate set — the dry run
  // poses no discovery candidates; the demonstration is that the CLASS comes
  // from a pure function, not a narrative.
  const classification = assignResultClass([]);

  const resultDoc = `# GOLD-STANDARD HUNT — **DRY_RUN_NOT_HUNT** — plumbing-proof result

**Label:** DRY_RUN_NOT_HUNT (every section). This document is the dry-run
plumbing proof required by the pre-hunt build. It is NOT the hunt, involves
NO discovery candidates, and CANNOT count toward GOLD_STANDARD_MET or any
other evidence class. Result file name deliberately distinct from
\`GOLD_STANDARD_HUNT_RESULT.md\`.

## Run metadata (DRY_RUN_NOT_HUNT)
- mode: ${guard.mode}
- runId: ${session.runId} · seed: ${session.seed} · substrateCondition: ${session.substrateCondition}
- config: ${config.seeds.length} seed × ${config.substrateConditions.length} substrate condition (the guard refuses anything larger)
- branch/commit: recorded by the executor at commit time (see report)

## Freeze-header embedding (DRY_RUN_NOT_HUNT)
${freezeLine('novelty-inventory freeze', freezes.noveltyInventory)}
${freezeLine('benchmark freeze', freezes.benchmarkFreeze)}
${freezeLine('budget freeze', freezes.budgetFreeze)}

## Sample outcomes (DRY_RUN_NOT_HUNT — 5 poses, no steering, batch)
${outcomes.map((s, i) => `- pose ${i + 1}: ${s}`).join('\n')}

## Mechanical wall catalog (DRY_RUN_NOT_HUNT)
- entries: ${catalog.entries.length} (duplicate policy: collapse by canonical key, sightings kept)
- total wall events: ${catalog.totalWallEvents}
- shape histogram (E3, over the FULL catalog per E4): ${JSON.stringify(catalog.shapeHistogram)}
${catalog.entries.map((e) => `  - [${e.shape}] ${e.wallType} ×${e.occurrences} (${e.domain}/${e.rung})`).join('\n')}

## Mechanical result classification (DRY_RUN_NOT_HUNT)
- candidates evaluated: 0 (a dry run poses none)
- resultClass: ${classification.resultClass}
- councilValidationRequired: ${classification.councilValidationRequired}
- note: ${classification.note}

## Constraints held (DRY_RUN_NOT_HUNT)
- no interactive steering (batch; no prompts; no intermediate-board inspection)
- no protocol file written or mutated
- capture layer read-only over the core passive ledger (behavior-parity control in tests)
- no install / activation / promotion / merge side effects
`;

  const limoOut = path.join(__dirname, '..', '..', '..', 'limo-populated', 'core', 'GOLD_STANDARD_HUNT_DRY_RUN_RESULT.md');
  const artOut = art('gold_standard_hunt_dry_run_result.md');
  fs.mkdirSync(path.dirname(artOut), { recursive: true });
  fs.writeFileSync(artOut, resultDoc, 'utf8');
  try { fs.writeFileSync(limoOut, resultDoc, 'utf8'); } catch { /* limo copy best-effort; artifact copy is canonical */ }

  return { catalog, resultDoc };
}

// ── CLI ───────────────────────────────────────────────────────────────────────
if (require.main === module) {
  runDryRun()
    .then(({ catalog }) => {
      console.log('DRY_RUN_NOT_HUNT complete.');
      console.log(`  wall-catalog entries: ${catalog.entries.length}; events: ${catalog.totalWallEvents}`);
      console.log(`  shape histogram: ${JSON.stringify(catalog.shapeHistogram)}`);
      console.log('  result: GOLD_STANDARD_HUNT_DRY_RUN_RESULT.md (limo core + artifacts copy)');
    })
    .catch((e) => { console.error('DRY RUN FAILED:', e); process.exit(1); });
}
