/**
 * Lightweight Candidate Quarantine & Retention-Aware Promotion Gate.
 *
 * ZERO domain imports. Preserves the distinction between:
 *   - Valid / sound (`verifiedSound === true`)
 *   - Retained-dormant (sound stepping-stone kept available for reactivation
 *     even with 0 probation wins or when active macro count hits `maxActiveMacros`)
 *   - Active / promoted (used during search)
 *   - Rejected (unsound, duplicate signature, oversized AST, or storage cap)
 *
 * Ownership & immutability guarantees:
 *   - `stageCandidate` deep-clones and deep-freezes the candidate brick so
 *     post-staging mutation of the caller's input cannot alter the verified rule.
 *   - Every returned candidate view and promotion result is detached and
 *     deep-frozen so mutating returned records cannot bypass rejection.
 */

import { termKey, termSize } from '../term';
import { AtomicBrick } from '../brickTypes';

export interface PromotionPolicy {
  /** Minimum probation trials before automatic promotion (default 1). */
  minProbationTrials?: number;
  /** Minimum verified proof wins for automatic promotion (default 1). Sound candidates below bar stay `retained-dormant` rather than being discarded. */
  minProbationWins?: number;
  /** Active macro count ceiling (default 16; excess sound candidates stay `retained-dormant`). */
  maxActiveMacros?: number;
  /** Maximum AST size of a macro's LHS/conclusion (default 11). */
  maxTermSize?: number;
  /** Maximum total retained/quarantined candidates (default 256). */
  maxRetainedCandidates?: number;
}

export interface QuarantinedCandidate {
  readonly brick: Readonly<AtomicBrick>;
  readonly signature: string;
  readonly verifiedSound: boolean;
  readonly probationTrials: number;
  readonly probationWins: number;
  readonly status: 'quarantined' | 'retained-dormant' | 'promoted' | 'rejected';
  readonly reason?: string;
}

interface InternalCandidate {
  readonly brick: AtomicBrick;
  readonly signature: string;
  readonly verifiedSound: boolean;
  probationTrials: number;
  probationWins: number;
  status: 'quarantined' | 'retained-dormant' | 'promoted' | 'rejected';
  reason?: string;
}

export class PromotionGateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PromotionGateError';
  }
}

function deepClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val));
}

function deepFreeze<T>(val: T): T {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (!Object.isFrozen(val)) {
    Object.freeze(val);
  }
  for (const key of Object.getOwnPropertyNames(val)) {
    const child = (val as Record<string, unknown>)[key];
    if (child !== null && typeof child === 'object' && !Object.isFrozen(child)) {
      deepFreeze(child);
    }
  }
  return val;
}

function assertNonNegInt(val: unknown, field: string, min = 0): number {
  if (typeof val !== 'number' || !Number.isSafeInteger(val) || val < min) {
    throw new PromotionGateError(`Invalid ${field}: expected integer >= ${min}, got ${String(val)}`);
  }
  return val;
}

function detachView(rec: InternalCandidate): QuarantinedCandidate {
  return deepFreeze({
    brick: deepClone(rec.brick),
    signature: rec.signature,
    verifiedSound: rec.verifiedSound,
    probationTrials: rec.probationTrials,
    probationWins: rec.probationWins,
    status: rec.status,
    ...(rec.reason !== undefined ? { reason: rec.reason } : {}),
  });
}

export function brickSignature(b: AtomicBrick): string {
  if (b.kind === 'subterm-rewrite' && b.lhs && b.rhs) {
    return `RW:${termKey(b.lhs)}->${termKey(b.rhs)}`;
  }
  if (b.premises && b.conclusion) {
    return `MV:${b.premises.map(termKey).join(';')}->${termKey(b.conclusion)}`;
  }
  return `RAW:${b.id}`;
}

export class PromotionGate {
  private readonly policy: Required<PromotionPolicy>;
  private readonly candidates = new Map<string, InternalCandidate>();
  private readonly knownSignatures = new Set<string>();

  constructor(existingBricks: readonly AtomicBrick[] = [], policy: PromotionPolicy = {}) {
    const minProbationTrials = assertNonNegInt(policy.minProbationTrials ?? 1, 'minProbationTrials', 0);
    const minProbationWins = assertNonNegInt(policy.minProbationWins ?? 1, 'minProbationWins', 0);
    const maxActiveMacros = assertNonNegInt(policy.maxActiveMacros ?? 16, 'maxActiveMacros', 0);
    const maxTermSize = assertNonNegInt(policy.maxTermSize ?? 11, 'maxTermSize', 1);
    const maxRetainedCandidates = assertNonNegInt(policy.maxRetainedCandidates ?? 256, 'maxRetainedCandidates', 1);

    this.policy = Object.freeze({
      minProbationTrials,
      minProbationWins,
      maxActiveMacros,
      maxTermSize,
      maxRetainedCandidates,
    });
    for (const b of existingBricks) {
      this.knownSignatures.add(brickSignature(deepClone(b)));
    }
  }

  stageCandidate(brick: AtomicBrick, verifiedSound: boolean): QuarantinedCandidate {
    if (!brick || typeof brick !== 'object' || typeof brick.id !== 'string' || brick.id.trim().length === 0) {
      throw new PromotionGateError('Invalid candidate brick: non-empty string id required');
    }
    if (typeof verifiedSound !== 'boolean') {
      throw new PromotionGateError('Invalid verifiedSound: expected boolean');
    }
    if (this.candidates.has(brick.id)) {
      throw new PromotionGateError(`Candidate id "${brick.id}" is already registered in PromotionGate`);
    }

    const ownedBrick = deepFreeze(deepClone(brick));
    const sig = brickSignature(ownedBrick);
    const maxSize =
      ownedBrick.kind === 'subterm-rewrite' && ownedBrick.lhs && ownedBrick.rhs
        ? Math.max(termSize(ownedBrick.lhs), termSize(ownedBrick.rhs))
        : ownedBrick.conclusion
          ? Math.max(termSize(ownedBrick.conclusion), ...(ownedBrick.premises ?? []).map(termSize))
          : 0;

    if (!verifiedSound) {
      const rec: InternalCandidate = {
        brick: ownedBrick,
        signature: sig,
        verifiedSound: false,
        probationTrials: 0,
        probationWins: 0,
        status: 'rejected',
        reason: 'unverified-soundness',
      };
      this.candidates.set(ownedBrick.id, rec);
      return detachView(rec);
    }

    if (this.knownSignatures.has(sig)) {
      const rec: InternalCandidate = {
        brick: ownedBrick,
        signature: sig,
        verifiedSound: true,
        probationTrials: 0,
        probationWins: 0,
        status: 'rejected',
        reason: 'duplicate-signature',
      };
      this.candidates.set(ownedBrick.id, rec);
      return detachView(rec);
    }

    if (maxSize > this.policy.maxTermSize) {
      const rec: InternalCandidate = {
        brick: ownedBrick,
        signature: sig,
        verifiedSound: true,
        probationTrials: 0,
        probationWins: 0,
        status: 'rejected',
        reason: `oversized-ast:${maxSize}>${this.policy.maxTermSize}`,
      };
      this.candidates.set(ownedBrick.id, rec);
      return detachView(rec);
    }

    const storedLive = [...this.candidates.values()].filter(
      (c) => c.status === 'quarantined' || c.status === 'retained-dormant',
    ).length;
    if (storedLive >= this.policy.maxRetainedCandidates) {
      const rec: InternalCandidate = {
        brick: ownedBrick,
        signature: sig,
        verifiedSound: true,
        probationTrials: 0,
        probationWins: 0,
        status: 'rejected',
        reason: `retained-storage-cap:${storedLive}>=${this.policy.maxRetainedCandidates}`,
      };
      this.candidates.set(ownedBrick.id, rec);
      return detachView(rec);
    }

    this.knownSignatures.add(sig);
    const rec: InternalCandidate = {
      brick: ownedBrick,
      signature: sig,
      verifiedSound: true,
      probationTrials: 0,
      probationWins: 0,
      status: 'quarantined',
    };
    this.candidates.set(ownedBrick.id, rec);
    return detachView(rec);
  }

  recordProbationOutcome(brickId: string, won: boolean): void {
    if (typeof won !== 'boolean') {
      throw new PromotionGateError('Invalid probation outcome: won must be boolean');
    }
    const rec = this.candidates.get(brickId);
    if (!rec || (rec.status !== 'quarantined' && rec.status !== 'retained-dormant')) return;
    rec.probationTrials += 1;
    if (won) rec.probationWins += 1;
  }

  /**
   * Attempt to activate/promote a quarantined or retained-dormant candidate.
   * Sound candidates with insufficient wins or blocked by `maxActiveMacros` transition
   * to `retained-dormant` (never silently discarded) so they can be reactivated later.
   */
  tryPromote(
    brickId: string,
    currentActiveMacros: number,
  ): Readonly<{ promoted: boolean; retainedDormant: boolean; reason: string; brick?: Readonly<AtomicBrick> }> {
    assertNonNegInt(currentActiveMacros, 'currentActiveMacros', 0);
    const rec = this.candidates.get(brickId);
    if (!rec) return Object.freeze({ promoted: false, retainedDormant: false, reason: 'not-found' });
    if (rec.status === 'rejected' || rec.status === 'promoted') {
      return Object.freeze({ promoted: false, retainedDormant: false, reason: rec.reason ?? rec.status });
    }
    if (!rec.verifiedSound || brickSignature(rec.brick) !== rec.signature) {
      rec.status = 'rejected';
      rec.reason = 'unverified-soundness';
      return Object.freeze({ promoted: false, retainedDormant: false, reason: rec.reason });
    }
    if (rec.probationTrials < this.policy.minProbationTrials) {
      return Object.freeze({ promoted: false, retainedDormant: false, reason: 'insufficient-probation-trials' });
    }
    if (rec.probationWins < this.policy.minProbationWins) {
      rec.status = 'retained-dormant';
      rec.reason = 'retained-dormant-no-wins-yet';
      return Object.freeze({ promoted: false, retainedDormant: true, reason: rec.reason });
    }
    if (currentActiveMacros >= this.policy.maxActiveMacros) {
      rec.status = 'retained-dormant';
      rec.reason = 'macro-count-cap';
      return Object.freeze({ promoted: false, retainedDormant: true, reason: rec.reason });
    }
    rec.status = 'promoted';
    rec.reason = 'promoted';
    return deepFreeze({ promoted: true, retainedDormant: false, reason: 'promoted', brick: deepClone(rec.brick) });
  }

  /** Explicitly reactivate a sound `retained-dormant` candidate when capacity is available. */
  reactivateRetained(
    brickId: string,
    currentActiveMacros: number,
  ): Readonly<{ promoted: boolean; reason: string; brick?: Readonly<AtomicBrick> }> {
    assertNonNegInt(currentActiveMacros, 'currentActiveMacros', 0);
    const rec = this.candidates.get(brickId);
    if (!rec) return Object.freeze({ promoted: false, reason: 'not-found' });
    if (rec.status !== 'retained-dormant') return Object.freeze({ promoted: false, reason: `not-retained-dormant:${rec.status}` });
    if (!rec.verifiedSound || brickSignature(rec.brick) !== rec.signature) {
      rec.status = 'rejected';
      rec.reason = 'unverified-soundness';
      return Object.freeze({ promoted: false, reason: rec.reason });
    }
    if (currentActiveMacros >= this.policy.maxActiveMacros) {
      return Object.freeze({ promoted: false, reason: 'macro-count-cap' });
    }
    rec.status = 'promoted';
    rec.reason = 'reactivated-from-retained';
    return deepFreeze({ promoted: true, reason: rec.reason, brick: deepClone(rec.brick) });
  }

  listByStatus(status: QuarantinedCandidate['status']): readonly QuarantinedCandidate[] {
    return Object.freeze(
      [...this.candidates.values()].filter((c) => c.status === status).map((c) => detachView(c)),
    );
  }
}
