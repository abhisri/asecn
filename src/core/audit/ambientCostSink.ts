// core/audit/ambientCostSink.ts — the PROCESS-AMBIENT observation seam for
// §1.4 cost counting (non-math0 cost-authorities design §2 + §11.3; Codex
// re-audit F1 correction, 2026-07-12).
//
// WHY AMBIENT: §11.3 pins the measurement unit to a separately executed
// governed problem invocation through the rung's pose handler, with counters
// read AROUND that invocation — while design §2 pins the pose handlers'
// signatures as UNTOUCHED. The wallLedger (§C6-E2) already established the
// house pattern for that combination: a process-wide observe-only seam that
// the observed path never reads a decision from. This module is that seam for
// cost counters: engine operation sites call `ambientCostSink()?.…` — a
// one-line, operation-adjacent observation that is a no-op unless a runner
// (or a discover* trailing sink parameter) has bound a sink.
//
// ISOLATION (Codex F1): the binding lives in an AsyncLocalStorage context,
// NOT a mutable module global. A previous global-variable implementation
// leaked across `await` — two interleaved async scopes observed each other's
// operations and the final binding could survive both scopes. With ALS each
// synchronous OR asynchronous execution flow carries its own binding:
// interleaved `withCostSinkAsync` scopes are mechanically isolated, nothing
// is ever globally mutated, and exceptions/rejections need no restore step
// (there is nothing to restore). Synchronous nesting semantics are unchanged:
// an inner binding shadows the outer one for exactly its call, including a
// `null` binding used to mask an outer sink.
//
// Contract (mirrors wallLedger):
//   - OBSERVATIONAL ONLY. No engine path reads the sink or branches on it.
//   - Default unbound: with no sink bound, every site is `null?.…` — behavior
//     and public outcomes byte-identical (proven by the existing batteries).

import { AsyncLocalStorage } from 'async_hooks';
import { CostCounterSink } from './costCounterSink';

const STORE = new AsyncLocalStorage<CostCounterSink | null>();

/** The sink bound to the CURRENT execution flow, or null (observe nothing). */
export function ambientCostSink(): CostCounterSink | null {
  return STORE.getStore() ?? null;
}

/** Run `fn` with the sink bound for exactly that call (and everything it
 *  synchronously calls). Nested bindings shadow; binding `null` masks an
 *  outer sink. Nothing global is mutated, so exceptions unwind cleanly. */
export function withCostSink<T>(sink: CostCounterSink | null, fn: () => T): T {
  return STORE.run(sink, fn);
}

/** The discover* trailing-parameter shim (design §2: "each discover* gains an
 *  OPTIONAL trailing parameter sink … threaded to its internal loops"): a
 *  supplied sink is bound for the call so every internal operation site
 *  reports to it; an omitted sink leaves the current binding untouched. */
export function runWithOptionalSink<T>(sink: CostCounterSink | undefined, fn: () => T): T {
  return sink === undefined ? fn() : STORE.run(sink, fn);
}

/** Async variant for the classical arm: the binding rides the async context
 *  of `fn`'s whole execution flow (every await inside it) and NOWHERE else —
 *  concurrently interleaved scopes each observe ONLY their own sink, and no
 *  binding survives the scope (Codex F1 controls pin this). */
export async function withCostSinkAsync<T>(sink: CostCounterSink | null, fn: () => Promise<T>): Promise<T> {
  return STORE.run(sink, fn);
}
