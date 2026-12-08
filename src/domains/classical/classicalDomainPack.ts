// classicalDomainPack.ts — the classical-logic DomainPack (Phase 1a, OI-ECN-083).
//
// Presents the EXISTING fused classical-logic machinery through the DomainPack
// seam, so DiscoveryLoop can run logic THROUGH the seam with byte-identical
// behavior. It constructs the same GapAnalyzer / TargetedMutator the loop used to
// build inline, and delegates verification to verifyOutcome() (whose `.ok` equals
// the old verify()) and shape-keying to the existing canonicalKey().
//
// This file moves no logic code; it only re-presents it. It is the instrument
// that makes the loop's seam load-bearing without changing what logic does.
//
// See: limo-populated/core/math-port/08a_PHASE1A_CHANGE_LIST.md

import { DomainPack } from '../../core/domainPack';
import { GapAnalyzer } from '../../core/gapAnalyzer';
import { TargetedMutator } from '../../core/targetedMutator';
import type { PrimitivePowerProfile } from '../../core/primitiveDSL';
import { verifyOutcome } from '../../core/verificationService';
import { canonicalKey } from '../../core/canonical';

export interface ClassicalDomainPackConfig {
  enumOnly?: boolean;
  verbose?: boolean;
  relationAgnosticSynthesis?: boolean;
  primitivePowerProfile?: PrimitivePowerProfile;
}

/** Build the classical-logic DomainPack. The GapAnalyzer/TargetedMutator are
 *  constructed exactly as DiscoveryLoop used to construct them inline, so the
 *  default (classical) path is unchanged. */
export function makeClassicalDomainPack(cfg: ClassicalDomainPackConfig = {}): DomainPack {
  const gapAnalyzer = new GapAnalyzer({
    recognitionMode: cfg.relationAgnosticSynthesis
      ? 'relation-agnostic'
      : 'guided-rule-recognition',
  });
  const mutator = new TargetedMutator({
    enumOnly: cfg.enumOnly,
    logSynthesisPath: cfg.verbose,
    primitivePowerProfile: cfg.primitivePowerProfile
      ?? (cfg.relationAgnosticSynthesis ? 'compositional-core' : 'legacy-full'),
  });
  return {
    id: 'classical-logic',
    gapAnalyzer,
    mutator,
    verifier: {
      // `.ok` is byte-identical to the old free verify() (same verifyDerivation().valid)
      verify: (premises, conclusion) => verifyOutcome(premises, conclusion),
    },
    canonicalizer: {
      shapeKey: (premises, conclusion) => canonicalKey(premises, conclusion),
    },
  };
}
