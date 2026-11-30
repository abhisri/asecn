# Release Snapshot Notes (`v0.1.0`)

> **Public-export note:** This is an adapted historical report. Original bytes remain in the private archive. Private verification packets are not bundled; see [HISTORICAL_EVIDENCE.md](HISTORICAL_EVIDENCE.md) and [RELEASE_REPRODUCTION.md](RELEASE_REPRODUCTION.md).

This repository packages the standalone Deleted-Rung Assay (OI-117 Stages 1 & 2) and Scorer-Token Governance Controls (OI-116) extracted from the ECN source baseline at commit `2ca315c3d44c934e93943a4a78772c0929d8be0d`.

## Verified Reproduction
- `npm run typecheck`: exit 0
- `npm run reproduce`: **60 passed, 0 failed** (Stage 1: `14/14`, Stage 2: `39/39`, OI-116 scorer-token controls: `7/7`)
- Terminates at human-gated graduation eligibility (`NO_INSTALL`); does not autonomously install new number systems.

## Source Provenance Exception
Of the copied files under `src/` and `tests/`, 141 match source commit `2ca315c3d44c934e93943a4a78772c0929d8be0d` byte-for-byte; `src/domains/math0/definedSymbol.ts` includes an enumeration-cap metadata patch preserved from the snapshot baseline (SHA-256 `d0a43213a2be91588314658cf5fa3a68a19d57f90160d3e6cbe7bea65897bcbd`).
