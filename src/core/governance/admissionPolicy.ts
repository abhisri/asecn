/**
 * Unified Admission, Retention, and Activation Contract.
 *
 * ZERO domain imports. Preserves three explicit distinctions across every
 * library insertion path in `UniversalECN`:
 *   1. Verification scope: `universal` / `birth-plus-alpha` vs `birth-checked`
 *      (a procedure checked only on concrete birth examples is not globally sound
 *      and retains semantic verification on permitted applications).
 *   2. Retention vs activation: sound intermediate artifacts can be stored as
 *      `retained-dormant` (`active: false`) without being discarded for inactivity,
 *      subject to explicit bounded storage caps and explicit reactivation.
 *   3. Auditability: every insertion, retention, reactivation, and cap refusal
 *      is logged as a detached `AdmissionRecord`.
 */

export type VerificationScope = 'universal' | 'birth-plus-alpha' | 'birth-checked';

export type ArtifactLifecycleState = 'active' | 'retained-dormant' | 'deactivated' | 'rejected';

export type ArtifactKind = 'rule' | 'brick';

export interface AdmissionRecord {
  readonly artifactId: string;
  readonly artifactKind: ArtifactKind;
  readonly origin: string;
  readonly verificationScope: VerificationScope;
  readonly lifecycleState: ArtifactLifecycleState;
  readonly reason: string;
  readonly recordedAt: string;
}

export interface GovernedAdmissionOptions {
  /** Maximum total stored rules (active + retained-dormant + deactivated). Default 256. */
  maxStoredRules?: number;
  /** Maximum total stored bricks (active + retained-dormant + deactivated). Default 256. */
  maxStoredBricks?: number;
  /** Maximum concurrently active compressed macros before staging new ones as retained-dormant. Default 16. */
  maxActiveMacros?: number;
  /** When true, newly compressed macros enter as `retained-dormant` until explicitly reactivated. Default false. */
  stageMacrosAsRetained?: boolean;
}

export class AdmissionPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdmissionPolicyError';
  }
}

function assertPosInt(val: unknown, field: string, min = 0): number {
  if (typeof val !== 'number' || !Number.isSafeInteger(val) || val < min) {
    throw new AdmissionPolicyError(`Invalid ${field}: expected integer >= ${min}, got ${String(val)}`);
  }
  return val;
}

export function normalizeAdmissionOptions(opts: GovernedAdmissionOptions = {}): Required<GovernedAdmissionOptions> {
  return Object.freeze({
    maxStoredRules: assertPosInt(opts.maxStoredRules ?? 256, 'maxStoredRules', 1),
    maxStoredBricks: assertPosInt(opts.maxStoredBricks ?? 256, 'maxStoredBricks', 1),
    maxActiveMacros: assertPosInt(opts.maxActiveMacros ?? 16, 'maxActiveMacros', 0),
    stageMacrosAsRetained: Boolean(opts.stageMacrosAsRetained ?? false),
  });
}

export function decideArtifactPlacement(params: {
  kind: ArtifactKind;
  origin: string;
  currentStoredCount: number;
  currentActiveMacroCount: number;
  policy: Required<GovernedAdmissionOptions>;
}): { accepted: boolean; active: boolean; lifecycleState: ArtifactLifecycleState; reason: string } {
  const cap = params.kind === 'rule' ? params.policy.maxStoredRules : params.policy.maxStoredBricks;
  if (params.currentStoredCount >= cap) {
    return {
      accepted: false,
      active: false,
      lifecycleState: 'rejected',
      reason: `storage-cap-reached:${params.currentStoredCount}>=${cap}`,
    };
  }
  const isMacro = params.kind === 'brick' && params.origin === 'macro-compressed';
  if (isMacro && params.policy.stageMacrosAsRetained) {
    return {
      accepted: true,
      active: false,
      lifecycleState: 'retained-dormant',
      reason: 'staged-retained-dormant-by-policy',
    };
  }
  if (isMacro && params.currentActiveMacroCount >= params.policy.maxActiveMacros) {
    return {
      accepted: true,
      active: false,
      lifecycleState: 'retained-dormant',
      reason: `retained-dormant-active-macro-cap:${params.currentActiveMacroCount}>=${params.policy.maxActiveMacros}`,
    };
  }
  return {
    accepted: true,
    active: true,
    lifecycleState: 'active',
    reason: 'admitted-active',
  };
}
