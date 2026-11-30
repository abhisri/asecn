// gametheory/certificates.ts — SHARED CERTIFICATE UTILITY for the cross-rung
// artifact-hardening retrofit (2026-07-05, Fable 5, Monday hardening directive).
//
// THE RULE (director-ruled day-one doctrine, retrofitted to G0–G3C): every
// ACCEPTED verify-* pose output returns a sanitized, frozen, branded
// CERTIFICATE ARTIFACT — a photograph of exactly what was judged — never the
// caller's live object. Photograph → validate → judge → certify:
//   1. photograph/canonicalize caller input (JSON round-trip: getters/toJSON
//      collapse to plain data; cycles/malformed getters throw → typed);
//   2. substrate-validate context ON the photograph;
//   3. judge ONLY the photograph;
//   4. on success, deep-freeze + brand the SAME photograph and return it;
//   5. typed rejection on malformed/getter-trap/toJSON/prototype records;
//   6. post-verdict caller mutation cannot touch the certificate;
//   7. JSON clone loses the brand; fabricated brands/prototype grafts never verify.
//
// G4 (`isCertifiedArtifact`) and G5 (`isG5CertifiedArtifact`) shipped this
// pattern day-one with rung-local brands and are NOT modified by this retrofit;
// this module is the shared home for the G0–G3C surfaces. Brands are
// per-process WeakSets by design (same bound as every rung's rule-record brand).
//
// NO semantic content lives here: no game logic, no judging, no selection —
// pure evidence-governance plumbing.

import { NormalFormGame } from './types';
import { validateFiniteGame } from './validate';

/** One-read photograph. Returns null on cycles / throwing getters /
 *  non-serializable malformed inputs — callers convert null into a TYPED rejection. */
export const photographRecord = <T>(o: T): T | null => {
  try { return JSON.parse(JSON.stringify(o)) as T; } catch { return null; }
};

/** Photograph + G0 substrate validation. A BOUND malformed game is still
 *  malformed (the G3C round-1 class, now enforced at every retrofitted judge):
 *  NaN/Infinity coerce to null in the photograph and DIE at isExactInt; the
 *  unsafe-integer magnitude belt (ledger #12) also fires inside
 *  validateFiniteGame. Returns the validated photograph or null. */
export const validateGamePhotograph = (input: unknown): NormalFormGame | null => {
  try {
    const snap = JSON.parse(JSON.stringify(input)) as unknown;
    const v = validateFiniteGame(snap);
    return v.ok ? v.game : null;
  } catch { return null; }
};

const HARDENED_BRAND = new WeakSet<object>();
const deepFreeze = (o: unknown): void => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o as Record<string, unknown>)) deepFreeze((o as Record<string, unknown>)[k]);
  }
};

/** Photograph → deep-freeze → brand. The certificate is plain immutable data;
 *  passing an ALREADY-judged photograph is the intended call pattern (photo is
 *  idempotent, so the certificate is byte-identical to what the judge saw). */
export const certifyHardenedArtifact = <T>(record: T): T | null => {
  const snap = photographRecord(record);
  if (snap === null) return null;
  deepFreeze(snap);
  HARDENED_BRAND.add(snap as unknown as object);
  return snap;
};

/** Consumer check: JSON clones, fabricated objects, and prototype grafts all lack
 *  the brand (WeakSet membership is unforgeable and non-serializable). */
export const isHardenedCertificate = (o: unknown): boolean => !!o && typeof o === 'object' && HARDENED_BRAND.has(o);

/** Order-insensitive canonical serialization for CROSS-OBJECT STRUCTURAL comparison
 *  (QA-GT-006): object keys are sorted at every nesting level, ARRAY ORDER IS
 *  PRESERVED (arrays are semantically ordered — a chain's steps, a profile
 *  enumeration, a cycle's edge sequence must not be sorted). Two structurally-equal
 *  values (e.g. a payoff cell `{p1,p0}` vs `{p0,p1}`) serialize identically, so game
 *  binding asks "is this the SAME GAME?" rather than "was it built in the same key
 *  order?". Inputs are photographs / plain built data, so no cycles, getters, or
 *  bigint reach here (throws on a cycle by design — callers photograph first).
 *
 *  BOUNDARY — do NOT route BIRTH-SNAPSHOT integrity checks through this. Those
 *  compare a record against ITS OWN serialization taken at birth, where key order is
 *  stable unless the record was materially manipulated; a delete-then-re-add mutation
 *  must stay visible, so their representation-sensitivity is load-bearing BY DESIGN. */
export const stableStringify = (value: unknown): string => {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as Record<string, unknown>).sort()) out[k] = walk((v as Record<string, unknown>)[k]);
      return out;
    }
    return v;
  };
  return JSON.stringify(walk(value));
};
