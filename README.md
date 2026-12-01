# ASECN — Abhishek Srivastava's Evolutionary Contradiction Network

**Pronounced AY-sek-en. Created by Abhishek Srivastava.**

Watch a symbolic system build, check, and reuse reasoning procedures across logic, mathematics, and game theory. ASECN is the public project name; the underlying architecture and historical code retain the name **ECN**.

This **v0.1.2** release contains the guided reasoning showcase and the deleted-rung assay. It is an experimental research artifact, not a general-purpose reasoner.

> **Scoped claim:** *This repository packages two verified views of the `2ca315c` Evolutionary Contradiction Network (ECN) prototype: (1) a guided 3-domain live reasoning showcase across Classical Logic, Math-0, and Game Theory, and (2) the Z3-verified Deleted-Rung curriculum-extension assay (OI-117 Stages 1 & 2) with unforgeable scorer-token governance controls (OI-116).*

This repository is a self-contained TypeScript extraction from ECN commit `2ca315c3d44c934e93943a4a78772c0929d8be0d` (note: `src/domains/math0/definedSymbol.ts` retains the previously disclosed enumeration-cap metadata patch from the snapshot baseline).

> **Search-guidance gap vs. founding ECN design:** In this `2ca315c` canonical engine closure, contradiction comparison is default-off, RSG has no rewrite-constructing consumer, and EUCE operates as a post-search promotion gate rather than an in-search candidate orderer. This repo demonstrates the guided canonical showcase, governance, deleted-rung framing, and staging machinery — not live contradiction-directed search.

---

## Quickstart — Watch the Guided 3-Domain Showcase

Requires Node.js and npm (tested on Node 22.23.1 / npm 10.9.8; Node 20+ supported).

```bash
git clone https://github.com/abhisri/asecn.git
cd asecn
npm ci
npm run showcase
```

For the full technical board (showing Identity Axiom **VERIFIED**, Modus Ponens / Modus Tollens / Hypothetical Syllogism / Disjunctive Syllogisms **DISCOVERED**, plus Math-0 and Game Theory candidate/quarantine boundaries):

```bash
npm run showcase:technical
# or: npm run demo:unified -- --technical
```

### Showcase scope & baseline qualifications

- **“Normal solver” means this learning-disabled baseline:** The showcase compares ECN with learning/technique-search disabled against ECN with learning enabled — it is not a benchmark against Z3 or ordinary external solvers generally.
- **Supplied primitives and curriculum:** An empty technique library does not mean zero built-in machinery; each domain supplies its primitive vocabulary, candidate grammar, curriculum, and formal verifier.
- **Reuse is mechanism illustration, not blind evaluation:** Logic's new-symbol reuse is renamed-instance reuse; Game Theory's withheld three-action table is withheld from that discovery call, not blind to the developer. The Game Theory audience story demonstrates live discovery and checked reuse without a disabled-learning arm.
- **Presenter modifications:** `showcase_runner.ts` and its audience test were adapted from the pinned source for clearer wording and correct failure reporting. The three other added showcase dependencies are verbatim copies; existing engine files retain their reviewed bytes.
- **Failure-only test switch:** `ECN_SHOWCASE_TEST_FAIL_GT=1` deliberately makes the audience game-theory story fail. It is used by the negative controls, cannot force a success, and should be unset for the normal demo.

---

## Run the Deleted-Rung Assay & Verification Suites

```bash
npm run typecheck
npm run test:audience
npm run reproduce
npm run verify:release
```

Expected results:
* **Audience showcase contract (`npm run test:audience`)** — `14/14` (12 positive contract checks + 2 failure-propagation negative controls across audience & technical modes)
* **Stage 1 (`tests/concept_ladder_ablation_signed.ts`)** — `14 passed, 0 failed`
* **Stage 2 (`tests/r1r2_full_loop_poc.ts`)** — `39 passed, 0 failed`
* **OI-116 (`tests/oi116_scorer_token_controls.test.ts`)** — `7 passed, 0 failed`
* **Deleted-rung total (`npm run reproduce`):** `60 passed, 0 failed`

You can also run each deleted-rung suite individually:

```bash
npm run reproduce:stage1
npm run reproduce:stage2
npm run reproduce:scorer-token
```

---

## What this demonstrates (and what it does NOT claim)

This is a **formal-methods and auditable-governance prototype**, not an open-ended autonomous theorem prover. To keep the claim surface exact and inspectable, read both columns together:

### What IS demonstrated here
1. **Typed wall detection (`src/domains/math0/numberSystems.ts`, `src/spike/compoundSortClassifier.ts`):** When equations fail inside a restricted number sort (naturals / non-negative integers), Z3-backed certifiers record structured wall events (`evaluation-deficit`, `existential-certificate`, `compound-sort-certificate`) into an append-only passive wall ledger (`src/core/audit/wallLedger.ts`).
2. **Blind, counterfactual demand framing (`src/spike/wallForcedExtensionCase.ts`):** An offline consumer reads *only* `WallRecord[]` and emits normalized `CaseDemand` equations (`u + a = b`, `u * b = a`, `coeff * u + offset = target`) with explicit provenance IDs. Source-level blindness checks (`BLIND-1`, `BLIND-2`) verify that the producer, registry, and axis decomposer import no answer-key or judge modules, and ablation checks verify that removing the source wall records removes the corresponding framed properties.
3. **Dependency staging & order-dependent compounding (`src/spike/stagedRungRegistry.ts`, `src/spike/math0AxisDecomposer.ts`):** A compound demand (`2u + 5 = 0`, requiring both negative numbers and denominators) fails to route when the registry is empty or holds only one axis (`PREREQUISITE-MISSING`), and routes with explicit **consumption edges** once both prerequisite rungs (`sign`, `denominator`) reach graduation-eligibility and are staged.
4. **Cross-domain prerequisite reuse (`tests/r1r2_full_loop_poc.ts`):** A held-out 2×2 no-pure-strategy normal-form game (`H_ASYM`) emits a mixed-strategy boundary wall whose axis resolves to the `denominator` rung staged from `math0` events, recording a cross-domain consumption edge.
5. **Strict human-gated governance (`src/spike/caseHoldingZone.ts`, `tests/oi116_scorer_token_controls.test.ts`):**
   * Held-out scoring is gated by an unforgeable module-scoped `WeakMap` scorer token (`issueScorerToken()`), with a source-level check (`C7`) confirming zero responder-side callers of `recordHeldOutScore` anywhere in `src/`.
   * Neither `CaseHoldingZone` nor `StagedRungRegistry` exposes any `unlock`, `install`, `promote`, `graduate`, or `grant` lever. Every rung terminates at **graduation-eligibility** (`installed = false`); base classifiers remain untouched.

### What is NOT claimed here (explicit scope boundaries)
* **Not open-ended symbolic discovery of mathematics from scratch.** `produceExtensionCase` (`src/spike/wallForcedExtensionCase.ts`) is a deterministic, rule-based offline parser over typed Z3 certificates — not an unconstrained neural or evolutionary proposer.
* **Bounded brute-force scorer inside the trusted harness.** In Stage 2, `scoreComposed` (`tests/r1r2_full_loop_poc.ts`) searches `p, q ∈ [-64, 64]` with Z3 as the sole ground-truth acceptor (`judgeGroundRational`). Held-out scoring is explicitly a **director/harness-trusted path**, not an autonomous learner.
* **No automatic capability installation.** Passing the assay proves that the framing, transfer-check, staging, and audit-trail machinery composes cleanly; actual installation of a new representation into a live solver remains human-gated by design.
* **Third-axis algebraic boundary is detection-only.** The `u*u ∈ {2, 3, 5}` probe (`T1`/`T2`) verifies honest miss behavior (`NEW-RUNG-REQUIRED` → proposal-only dossier); no algebraic ground-truth rung is built.

---

## Repository layout

* `scripts/reproduce.js` — single-command runner for all three suites
* `tests/concept_ladder_ablation_signed.ts` — Stage 1 signed-rung ablation + S2c isolation reference (`14/14`)
* `tests/r1r2_full_loop_poc.ts` — Stage 2 compounding (`sign` + `denominator` → compound linear), cross-domain gametheory reuse, algebraic detection boundary, R2 dossiers, lifecycle traces, and blindness greps (`39/39`)
* `tests/oi116_scorer_token_controls.test.ts` — scorer-token anti-forgery & zero-responder-caller controls (`7/7`)
* `src/spike/` — wall-forced case producer, holding zone, compound-sort classifier, staged rung registry, axis decomposer, lifecycle assembler, and object-family responder
* `src/spine/` — shared reasoning spine facade and R1/R2 responders
* `src/domains/math0/` & `src/domains/gametheory/` — Z3-backed domain substrates
* `src/core/` — passive wall ledger, exact rationals, Z3 verifier bridge, and core ECN support modules
* `VERIFICATION_LOG_2026-11-28.txt` — raw pass/fail output captured on `2ca315c` and on this standalone extraction

---

## Related Research Prototypes

Historical artifact names are retained in the evidence. The other prototypes listed here are separate projects and are not included in this publication.

* **`asecn`** (this repo; previously packaged as `ecn-deleted-rung-standalone`) — Canonical `2ca315c` reasoning showcase, Deleted-Rung Assay (OI-117 / OI-116, `60/60` passing), and human-gated governance reference.
* **`ecn-unified-self-curriculum`** — Canonical `2ca315c` `math0` self-curriculum wall climber + interleaved contradiction-guard wrapper (`23/23` demo).
* **`ecn-universal-core`** — Experimental domain-agnostic `Term`-unification core prototype across Classical Logic, Math0 (Z3), and Game Theory (`29/29` demo).

### Proposed Next Direction (Unscheduled)
A candidate future direction for `ecn-universal-core` is a minimal **interval-geometry & occlusion spatial reasoning domain pack** (Z3 over bounded 2D/3D intervals) wrapping a frozen perception front-end or 3D depth sensor. This is a proposal, not a committed release milestone.

---

## Provenance & License

* **Source pin:** ECN commit `2ca315c3d44c934e93943a4a78772c0929d8be0d`, with the disclosed `definedSymbol.ts` snapshot patch and presenter/test adaptations described above. Branding does not change the reviewed engine.
* **License:** Apache License 2.0 (`LICENSE`, `NOTICE`).
* **Attribution:** cite Abhishek Srivastava and ASECN using [CITATION.cff](CITATION.cff).

## Release evidence

See the [v0.1.2 release notes](RELEASE_NOTES_v0.1.2.md), [ASECN packaging reproduction](ASECN_REPRODUCTION.md), [earlier clean-install evidence](RELEASE_REPRODUCTION.md), [showcase evidence](SHOWCASE_REPRODUCTION.md), [historical-evidence boundaries](HISTORICAL_EVIDENCE.md), and [export provenance](RELEASE_PROVENANCE.json). Verify bundled bytes with `npm run verify:release`. Historical development results are not a new scientific evaluation. The preserved `v0.1.0` tag predates the showcase; use **v0.1.2** for this public package. The patch corrects inherited alterations in the license file to the official Apache 2.0 text; reasoning code and verification evidence are unchanged.
