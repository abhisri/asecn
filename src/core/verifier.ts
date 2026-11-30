// src/core/verifier.ts
// Pluggable verifier interface — the contract the oracle/validation layer
// (MENTAL_MODEL §2) implementations must satisfy. ECN is verifier-agnostic
// at the interface level; concrete strategies (truth-table, Z3 SMT, Coq
// export) live in ./verifiers/ and are created via VerifierFactory.
//
// Ported 2026-04-17 from ECN Code Old/core/verifier.ts (OI-ECN-028 anchor 4 — verifier cluster).
// Behavior preserved verbatim; grouped-anchor port with 6 sibling files.

export interface Verifier {
  name: string;
  isTautology(formula: string): Promise<boolean>;
  entails(premises: string[], conclusion: string): Promise<boolean>;
  equivalent(a: string, b: string): Promise<boolean>;
}

export interface VerifierResult {
  success: boolean;
  result: boolean;
  error?: string;
  verifier: string;
  timeMs: number;
}

export type VerifierType = 'tt' | 'z3' | 'sat' | 'coq-export';

export interface VerifierFactory {
  createVerifier(type: VerifierType): Promise<Verifier>;
  getAvailableVerifiers(): VerifierType[];
}
