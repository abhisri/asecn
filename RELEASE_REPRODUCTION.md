# Release reproduction — 30 November 2026

Status: unpublished `v0.1.0` local release candidate. These are clean-install engineering reproduction checks, not a new scientific evaluation.

## Result

- Clean `npm ci --no-audit --no-fund`: exit 0
- `npm run typecheck`: exit 0
- `npm run reproduce`: **60 passed, 0 failed**
- `npm run verify:release`: exit 0
- Environment: Node v22.23.1, npm 10.9.8, Darwin / arm64.

Checks ran in fresh disposable copies with independently installed dependencies. Optional benchmark/trial scripts write exclusively into ignored `runs/` subdirectories (or `ECN_BENCHMARK_OUT_DIR` with `wx` collision refusal) so tracked historical result files remain intact and `npm run verify:release` continues to pass.

## Reproduce

```bash
npm ci
npm run typecheck
npm run reproduce
npm run verify:release
```

## Included evidence

- [Dependency installation log](release-evidence/01-npm-ci.txt)
- [Typecheck log](release-evidence/02-typecheck.txt)
- [Main suite log](release-evidence/03-reproduce.txt)
- [Clean-install receipt and tested-input hashes](release-evidence/RECEIPT.json)
- [Release manifest](EXPORT_MANIFEST.sha256)
- [Source and transformation provenance](RELEASE_PROVENANCE.json)
- [Historical-evidence boundaries](HISTORICAL_EVIDENCE.md)
