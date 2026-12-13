/**
 * Minimal DomainPack contract for ECN Universal Core.
 *
 * A domain supplies ONLY:
 *   - `parse` / `print` (syntax <-> generic Term)
 *   - `verify(premises, conclusion)` (formal soundness decider)
 *   - `alphaGeneralize(rule)` (instantiates schematic rule with fresh domain
 *     variables/values to test generalization and reject coincidental overfits)
 *   - optional `symmetricOps` (binary ops that commute structurally)
 *   - optional `rewriteRelationOps` (binary ops like `eq` / `iff` that support
 *     subterm rewriting when a unary rule derives `op(L, R)`)
 */

import { Term } from './term';

export type VerificationLabel = 'SOLVED-valid' | 'REJECTED-invalid' | 'UNKNOWN-verifier';

export interface VerificationOutcome {
  ok: boolean;
  label: VerificationLabel;
  decider: string;
  countermodel?: Record<string, string>;
  detail?: string;
}

export interface SchematicRule {
  premises: Term[];
  conclusion: Term;
}

export interface DomainPack {
  readonly id: string;
  readonly symmetricOps?: readonly string[];
  readonly rewriteRelationOps?: readonly string[];
  parse(text: string): Term;
  print(term: Term): string;
  verify(premises: readonly Term[], conclusion: Term): Promise<VerificationOutcome>;
  /**
   * Generalization check: instantiate schematic pattern variables (`?0`, `?1`, ...)
   * with fresh domain symbols/instances (distinct from birth) and verify soundness
   * via `verify`. Returns `true` only if the rule genuinely generalizes.
   */
  alphaGeneralize(
    rule: SchematicRule,
    verifyFn: (premises: readonly Term[], conclusion: Term) => Promise<VerificationOutcome>,
  ): Promise<{ ok: boolean; undecided?: boolean }>;
}

export class BudgetStop extends Error {
  constructor(readonly calls: number, readonly limit: number, readonly site: string) {
    super(`BUDGET-BLOCKED at ${site}: ${calls}/${limit} verifier calls`);
    this.name = 'BudgetStop';
  }
}

export interface VerifierCounts {
  calls: number;
  valid: number;
  invalid: number;
  unknown: number;
}

/** Enforced verifier budget & exact call counter wrapping any DomainPack. */
export class BudgetedDomainPack {
  calls = 0;
  valid = 0;
  invalid = 0;
  unknown = 0;
  private limit: number;

  constructor(readonly pack: DomainPack, maxCalls = 10000) {
    this.limit = maxCalls;
  }

  setLimit(maxCalls: number): void {
    this.limit = maxCalls;
  }

  snapshot(): VerifierCounts {
    return { calls: this.calls, valid: this.valid, invalid: this.invalid, unknown: this.unknown };
  }

  delta(since: VerifierCounts): VerifierCounts {
    return {
      calls: this.calls - since.calls,
      valid: this.valid - since.valid,
      invalid: this.invalid - since.invalid,
      unknown: this.unknown - since.unknown,
    };
  }

  async verify(premises: readonly Term[], conclusion: Term, site = 'verify'): Promise<VerificationOutcome> {
    if (this.calls >= this.limit) {
      throw new BudgetStop(this.calls, this.limit, site);
    }
    this.calls++;
    let out: VerificationOutcome;
    try {
      out = await this.pack.verify(premises, conclusion);
    } catch (err) {
      if (err instanceof BudgetStop) {
        throw err;
      }
      this.unknown++;
      const detail = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        label: 'UNKNOWN-verifier',
        decider: this.pack.id,
        detail: `verifier-exception@${site}: ${detail}`,
      };
    }
    if (out.ok && out.label === 'SOLVED-valid') this.valid++;
    else if (!out.ok && out.label === 'REJECTED-invalid') this.invalid++;
    else this.unknown++;
    return out;
  }
}
