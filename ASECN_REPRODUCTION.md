# ASECN v0.1.1 packaging reproduction

Verified on 1 December 2026 using Node v22.23.1 / npm 10.9.8 on macOS arm64. A clean candidate directory received only the public file allowlist; `npm ci` created its own dependencies. No canonical `node_modules` symlink was used.

The reasoning source, tests and scripts are unchanged from accepted showcase commit `0ee91632eac96b8fa89421d299dd3cd592c0e203`. This revision changes ASECN branding, repository/citation metadata, and documentation. Dependency versions and resolutions are unchanged.

| Command | Result |
|---|---|
| `npm ci --no-audit --no-fund` | Exit 0 |
| `npm run typecheck` | Exit 0 |
| `npm run showcase` | Exit 0; LIVE STORIES 3/3 |
| `npm run showcase:technical` | Exit 0; LIVE PATHS 3/3 |
| `npm run test:audience` | Exit 0; 14/14, including failure controls in both modes |
| `npm run reproduce` | Exit 0; 60/60 (14 + 39 + 7) |
| `npm run verify:release` | Exit 0 on the tested candidate; final inventory regenerated and checked after appending evidence |

## Raw evidence

- [Install](release-evidence/asecn-v0.1.1/CHECK_01_ci.txt)
- [Typecheck](release-evidence/asecn-v0.1.1/CHECK_02_typecheck.txt)
- [Guided showcase](release-evidence/asecn-v0.1.1/CHECK_03_showcase.txt)
- [Technical showcase](release-evidence/asecn-v0.1.1/CHECK_04_showcase_technical.txt)
- [Audience controls](release-evidence/asecn-v0.1.1/CHECK_05_audience.txt)
- [Deleted-rung assay](release-evidence/asecn-v0.1.1/CHECK_06_reproduce.txt)
- [Candidate manifest check](release-evidence/asecn-v0.1.1/CHECK_07_verify_release.txt)
- [Receipt with commands, log digests and exact tested input hashes](release-evidence/asecn-v0.1.1/RECEIPT.json)

The candidate manifest log predates the addition of these evidence files. The final `EXPORT_MANIFEST.sha256` inventories the full release, including this document and the receipt; `npm run verify:release` checks its current contents. Source/test/script/package input hashes in the receipt are identical to the final package.

These are packaging and mechanism controls, not a fresh independent evaluation of learning or generalization. Previous receipts remain unchanged in their original locations. Apache-2.0 licensing and creator attribution are retained.
