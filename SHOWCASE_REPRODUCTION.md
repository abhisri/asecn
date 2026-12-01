# Canonical Showcase Reproduction — 1 December 2026

Status: unpublished local packaging revision built on top of `v0.1.0` (`24350bb935b91986505b0f1bcaf7ac282afd0af9`). Previous `v0.1.0` commit, tag, and original `release-evidence/` receipts are preserved unchanged.

## Clean-Install Results (Node v22.23.1, npm 10.9.8, Darwin / arm64)

| Command | Exit | Result |
| --- | ---: | --- |
| `npm ci --no-audit --no-fund` | 0 | Clean install |
| `npm run typecheck` | 0 | Zero TypeScript errors |
| `npm run showcase` | 0 | `[LIVE STORIES 3/3]` (Logic, Math-0, Game Theory) |
| `npm run showcase:technical` | 0 | `[LIVE PATHS 3/3]` (Identity VERIFIED; MP/MT/HS/DS DISCOVERED; boundaries intact) |
| `npm run test:audience` | 0 | **14/14** (12 positive audience contract checks + 2 failure-propagation negative controls) |
| `npm run reproduce` | 0 | **60 passed, 0 failed** (Stage 1: 14, Stage 2: 39, OI-116: 7) |
| `npm run verify:release` | 0 | Full manifest verified |

## Included Evidence

- [Clean install log](release-evidence/showcase-2026-12-01/01-npm-ci.txt)
- [Typecheck log](release-evidence/showcase-2026-12-01/02-typecheck.txt)
- [Audience showcase log](release-evidence/showcase-2026-12-01/03-showcase-audience.txt)
- [Technical showcase log](release-evidence/showcase-2026-12-01/04-showcase-technical.txt)
- [Audience positive & negative contract test log](release-evidence/showcase-2026-12-01/05-test-audience.txt)
- [Deleted-rung reproduce log](release-evidence/showcase-2026-12-01/06-reproduce.txt)
- [Clean-install receipt](release-evidence/showcase-2026-12-01/RECEIPT.json)
