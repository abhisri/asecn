# Reproducing ASECN Universal Core v0.1.0

## Inspect the recordings

Open [demo/index.html](demo/index.html) from an extracted copy. Begin with classical logic, arithmetic or game theory. Compare ordinary search before practice, after learning a rule and after removing it. No web server, API key or network connection is needed. Most controls switch between recorded states. The forecast demo executes an embedded copy of the learned expression on the votes and predictions you choose. To perform new searches, run the commands below.

| Experiment | Evidence | Rebuild |
| --- | --- | --- |
| Logic, arithmetic and games | [Live cases and checks](tests/universal_3domain_demo.ts) · [Recorded outcomes](demo/index.html#rules) | `npm run showcase` |
| Symbolic box relations | [Example problems and checks](tests/spatial_geo_slice2_witness.ts) | `npm run demo:spatial` |
| Arithmetic practice | [Arithmetic benchmark](tests/math0_inv2_bricks_benchmark.ts) | `npm run benchmark:bricks` |
| Focus and evidence across frames | [Focus results](demo/complementary_focus_results.json) | `npm run demo:focus` |
| Raw OCR and frame selection | [OCR tokens, choices and outcomes](demo/pixel_reading_results.json) | `npm run demo:ocr` |
| VL3, one teaching answer | [Two acquired expressions](demo/one-answer.json) | `npm run demo:answer` |
| VL3, set *above* aside | [Probe code](scripts/dormancy-probe.cjs) | `npm run demo:dormancy` |
| VL6a, choose a view | [Trials and removal control](demo/view_choice.json) | `npm run demo:view` |
| VL6b, request a measurement | [Trials and comparisons](demo/active_evidence.json) · [31 procedures](demo/vl6b_procedure_library_freeze.json) | `npm run demo:look` |

The release replays add navigation to the generated pages. The two Goa reports share the bundled picture files. The seventh-answer switch displays two recorded results. Its command independently trains both classifiers from the same 12 prerequisites.

## Fresh installation

The reference run used Node.js 22.23.1, npm 10.9.8 and Tesseract 5.5.2 on macOS. Use Node 22 and the checked-in lockfile. Installation needs the npm registry or a populated package cache.

```sh
npm ci --no-audit --no-fund
npm run typecheck
npm run verify:release
npm test
```

`verify:release` checks the SHA-256 inventory, version, photo metadata and key recorded results. It independently checks the exact bytes of the [Apache 2.0 licence](https://www.apache.org/licenses/LICENSE-2.0.txt) against a fixed SHA-256 digest. It does not retrain the programs. Do the integrity check on an unmodified checkout. Generated runs and installed dependencies are excluded from the inventory.

For the full suite, provide Tesseract with English data on the system path or set `ECN_TESSERACT` to the executable path. Then run

```sh
tesseract --version
npm run test:all
npm run demo:ocr
```

The full command includes 25 default suites plus the OCR suite. To run narrower selections, use `npm run test:vision` for the eight curriculum suites or `npm run test:ocr` for the OCR checks alone. The full run performs multiple fresh acquisitions and supervised child-process tests. Allow several minutes. Some tests simulate timeouts and crashes. Check the final suite summaries for their outcome.

## Symbolic demonstrations

After `npm ci`, run `npm run showcase` for a guided explanation or `npm run showcase:technical` for the full trace. Both execute the same three-domain test as `npm run demo`. The command `npm run demo:unified -- --technical` also selects the full trace.

The 29 checks include three independent training runs. The logic lesson starts with an example of modus ponens. The game lesson begins with dominance and best-response facts. The payoff checker operates separately. For each, look for the initial `UNSOLVED`, the rule added by deeper search and the effect of disabling and restoring it. Both follow-up problems solve with the rule and neither solves without it. Additional checks evaluate payoff tables directly and test what happens after counterexamples to a proposed generalisation. Run `npm run --silent showcase -- --json` to compare the three results with the `domain-runs` data embedded in [the offline page](demo/index.html#rules).

- `npm run demo:spatial` runs ten checks on symbolic boxes. Two probes rename examples. Two require a longer composition. The runner checks individual rule removal, reloading in another process and the conditions under which an occlusion rule applies.
- `npm run benchmark:bricks` practices on 18 arithmetic problems and evaluates on 18 others. Expect 0, 13 and 14 solves for the empty, practiced and vocabulary-only libraries. The static library builds rules without workbook practice. Z3 counts exclude enumeration work.

## Learning what to ask

We left out a lesson, then asked how much of the gap a learner could fill using its own mistakes. When several programs fit the examples, could it choose a question that tells them apart? Could it learn from the questions it wasted?

These are repeated trials on familiar, synthetic problems. Each letter lesson uses the same 11 pictures. We tested all 16 ways of keeping or removing four recognisers from one library. The column task asks which strip of pixels to inspect. A shifted score counts choices that agree with the original policy after both boxes move. The experiments use copies of the earlier lessons and leave the 31 saved programs intact.

| Experiment | What we supplied | What ASECN found or recorded | Comparison | Extra work or limit |
| --- | --- | --- | --- | --- |
| [1. Leave out a lesson](VL6A_MISSING_RUNG.md) | A way to turn mistakes into yes/no examples. We added crop variations after seeing the first result. | A fixed pixel count, then a comparison of dark and light counts. | 160/192 rose to 192/192, tying direct teaching. Both attempts got 2/7 harder cases. | 1,153 programs tried across five rounds, versus 317 with direct teaching. |
| [2. Try the same method elsewhere](demo/two-rules.html) | Letter and column tasks with earlier skills removed. | A shortcut that passed all four column examples. | After a shift, 48/96 with the shortcut versus 96/96 with *left of*. No extra letter lessons solved beyond the original 8/16. | One smaller exercise per stall. No extra answers. |
| [3. Ask where programs disagree](DISAGREEMENT.md#observed-development-results) | Ways to enlarge or move a picture without changing its answer. | Three rules missed a larger L. One got it right. | 12/16 letter lessons passed versus 8/16 taking the first available examples. Always doubling the first example would have given the same evidence here. | One extra answer in each of eight stalled letter lessons. |
| [4. Reconsider an earlier choice](RECONSIDERATION.md#development-result) | Try other passing rules inside the same failed program. | Two more letter lessons passed, but both repairs still missed three changed letters. | 14/16 lessons passed versus 12/16 before reconsidering. | 16 extra trials of alternative rules across the 16 settings. No new answers. |
| [5. Ask a second smaller question](RECONSIDERATION.md#one-further-exercise-after-a-partial-solution) | Reuse the same method once on remaining mistakes. | Separate a mirrored L from O. Both new readers got 17/17 changed letters. | 16/16 lessons passed versus 14/16 with one exercise. The two earlier brittle readers stayed unchanged. | Across 16 settings, 45,988 candidates versus 38,751. |
| [6. Check what is still open](DISAGREEMENT.md#checking-what-the-last-answer-left-open) | Count disagreements after the final answer. | Four rules still disagreed on 17 of 80 unused examples. | Shifted choices stayed at 48/96. The check added a warning. | 320 more votes. No fifth answer. |
| [7. Learn a first question](DISAGREEMENT.md#learning-the-first-question-from-a-previous-attempt) | A record of where earlier rules disagreed. | A rule for choosing an opening question. | On changed lessons, 256/512 shifted choices matched. Repeating the earlier question got 512/512. | Learning the opening rule took 1,847 candidates. |
| [8. Predict which votes will fail](DISAGREEMENT.md#learning-from-the-effect-of-an-answer) | Counts of votes and a score for exposing mistakes. | A comparison that made the same choices as a fixed majority rule. | On two orders of the list lesson it got 82/147 and 81/147. Asking where programs disagreed got 147/147 both times. | Four questions versus two for disagreement. |
| [9. Change course after a miss](DISAGREEMENT.md#changing-course-within-four-questions) | Either fit a replacement predictor or switch to disagreement. | Some replacements fit earlier votes. None changed the next choice relative to switching. | Both got 150/150 on lists in three questions. Disagreement alone took two. | Fitting replacements tried 4,556 extra candidates across 31 settings. |
| [10. Rediscover a simple consistency rule](DISAGREEMENT.md#checking-a-forecast-before-asking) | Compare pairs of votes. Fall back on disagreement after a warning. | The rule for when two votes and their predicted outcomes can coexist. | A full table tied every choice. With pairs withheld, the rule recovered 16/16 versus 8/16. Checking first produced 2/8 letter readers versus 4/8 for disagreement. | 378 candidate rules. On lists the check tied disagreement at two questions. |

A **question** spends one answer when the learner selects a changed example and takes the original example’s label. For instance, magnifying an L preserves the letter. In the four-question experiments the limit applies to one attempt, excluding earlier practice. Testing variations, running programs and learning a new rule also cost work. Candidate counts and question counts measure different things.

The list scores in the table exclude the size pairs used in teaching or asked about by any strategy in that comparison. Different strategies asked about different pairs, leaving 147 common tests in Experiment 8 and 150 in Experiments 9 and 10.

[Replay the missing lesson](demo/missing-rung.html) · [Watch the votes](demo/disagreement.html) · [Change a forecast](demo/forecast.html) · [Run Experiments 2 and 3](DISAGREEMENT.md#reproduce-both-experiments)

The [runner](scripts/asecn_disagreement.ts) includes the single-exercise comparison from Experiment 2 as `off`.

### Reproduce Experiment 10

After installation, use the bundled snapshots and run

```sh
npm run test:questions
npm run reproduce:forecast
```

The first command runs the eight additional test suites. The second starts three processes in sequence to train the predictor and checker, try five approaches on 31 configurations and grade the saved attempts. Allow several minutes. It prints a fresh output directory under `runs/`. The experiment does not require OCR.

To rebuild the visual lessons too, run `npm run demo:look -- --out-dir runs/visual-source` once using an unused directory. Then run `npm run reproduce:forecast -- runs/visual-source`. The scripts read the [VL5 library](demo/vl6a/vl5/vl5_procedure_library_freeze.json), [VL6b library](demo/vl6b_procedure_library_freeze.json) and the teaching groups in [active_evidence.json](demo/active_evidence.json). The two paths allow you to compare the released snapshots with fresh acquisitions.

- Compare [prior.json](demo/forecast/prior.json) and [pair-model.json](demo/forecast/pair-model.json) to see the two executable expressions. [study.json](demo/forecast/study.json) contains the four original groups, training examples, alternative expressions and fits with pairs omitted.
- In [report.json](demo/forecast/report.json), find `sizes-1-0` in mode `learned`. In its first question, `review` describes the proposal before asking. All four votes agree but the forecast predicts two errors. The controller replaces the proposal. In `columns-1`, all four votes agree and all four are predicted wrong. The check accepts it. Both outcomes are available in the browser demo.
- [switch-report.json](demo/forecast/switch-report.json) covers nine Boolean tasks. The other 22 configurations comprise two column conditions, sixteen sets of available letter recognisers and four point-list lessons. The run also saves the detailed attempts as `fits.json` and `switches.json`.
- The [grader](scripts/grade_forecast.ts) checks the 87,380 possible vote and prediction combinations of lengths one through eight. It counts 86,360 impossible and 1,020 possible combinations. These exhaust a small Boolean space. They are extensions of a single learned relation. The complete lookup table ties the program here. In ten separate fits with both orientations of one pair withheld, the program recovered 16/16 omitted ordered pairs and lookup recovered 8/16. See [evaluation.json](demo/forecast/evaluation.json).

The point-list comparison in the README uses the two orders of the lesson taught on nonempty lists. Each score covers 150 unequal size pairs after excluding the teaching pairs and those asked by any policy in this comparison. Earlier experiments can have different denominators. The shifted-column score measures agreement with the original policy when the input boxes move together. These development exercises do not test a blind sample of new tasks.

## Setting *above* aside

After `npm ci`, run `npm run demo:dormancy`. This command rebuilds the VL3 prerequisites and runs six new searches. It prints the scores and saves the programs, error counts and an example prediction in a new `runs/dormancy-*/results.json` file. It leaves the recorded library untouched.

The probe counts direct dependencies in the 31 saved visual programs. It then goes back to the first 12 prerequisites for the [seven-picture lesson](scripts/one_answer.ts). Each search starts from a fresh copy. In the middle condition the script marks `VL3_ABOVE_11` dormant before learning. In the last condition it marks that procedure dormant and immediately reactivates it before learning. The learner has the same seven pictures and search limits each time. Only the seventh teaching answer differs between the two questions.

| Availability of *above* | Teaching score on each question | *Left of* on further layouts | *Above* on further layouts |
| --- | --- | --- | --- |
| Available | 7/7 | 64/64 | 64/64 |
| Dormant | 7/7 | 64/64 | 40/64 |
| Restored | 7/7 | 64/64 | 64/64 |

For the vertical question, the search evaluated 71 candidates with the comparison available, 922 with it dormant and 71 after restoration. Each question has 24 yes and 40 no answers on the same 64 development layouts. The substitute for *above* missed 16 yes cases and gave 8 false positives. Always answering no would score the same total with different errors. This example shows why a count of direct dependencies can mislead. The script controls availability by hand. It tests neither automatic recall nor a general rule for forgetting.

## Reading the results

**Photographs.** Both demos use upright PNGs derived from the same two pre-captured frames. The focus demo uses 426 × 640 copies. The text demo uses 1066 × 1600 copies and constructs a smaller overview. The release contains the original image pixels at those working resolutions with EXIF and XMP removed. The demos check the bundled PNG hashes before measuring them. No JPEG conversion or access to a camera is required.

In the focus experiment the box coordinates, near and far assignments, scene continuity and descriptive labels are supplied. Sharpness controls access to those descriptions. The OCR experiment uses a different policy. Two calibration tasks teach rules for an unreadable overview. Crisp edges lead to a native crop, soft edges to the other frame. Tesseract receives pixels from a supplied region. The recorded Goa run accepted a single “4” at the confidence threshold of 80. The adapter requires at least two alphanumeric characters for a text symbol. The expected outcome for that scene was an unresolved read. A green match means the expected status occurred. OCR versions and language data can change raw tokens. In a separate Linux run with Tesseract 4.1.1, no token cleared the confidence filter. Both runs left the label unresolved. Inspect the actual output. On the four resolvable rendered scenes the fixed sharpness heuristic and learned observation policy each scored 4/4.

**Curriculum.** The supplied operation count grows from 23 at VL0 to 30 at VL2, 39 for grouping, 40 at VL3 and 43 at VL5. The view lessons keep those 43 operations and add action and column constants. The first lessons acquire foreground masks, bounds, occupancy, grouping and relations. Four block glyphs are used in later lessons. The string exercises teach isolation, ordering and insertion before the final reading task. The reloaded VL5 reader got 48/48 pair layouts and 12/12 triples. A supplied ordering reference tied it. Some precursor exercises included three marks. This is a deliberately small alphabet and a single rendering style.

VL6a compares all 64 length-three strings under three balanced transformations. The selector used 9,276,768 reader steps. Keeping or inverting every picture took 18,407,849 each. Always cropping used 8,531,472 but read only 64/192. These counts exclude selection and training. Each reader invocation has a 120,000-step cap.

A separate rebuild of this curriculum on Linux with Node 22.23.5 matched all 31 saved program bodies and candidate counts from the macOS run. Timings vary. Compare `body` and `acquisitionMeta.candidatesEvaluated` for matching procedure IDs in the JSON produced by `npm run demo:look` and in [the saved library](demo/vl6b_procedure_library_freeze.json).

VL6b uses one final read per case and at most one extra sampled column. The learned and fixed-column policies each sampled 544 extra pixels on the 96 new pictures. Forcing an inspection at the learned location also gave 96/96 on that set. The difference appears on the earlier 192 cases. Forcing the sample decoder there gave 64/192, while the learned request policy made zero requests and retained 192/192. On eight additional diagnostics the policy achieved three exact reads, two wrong strings, two step limits and one uncertain token. These are development sets.

**Symbolic controls.** The spatial preparation tests use synthetic controls. The governance test uses a two-row synthetic [overlap example](data/overlap-example.json) to check detection of renamed duplicates.

Results are written to fresh locations under `runs/` by default. Search limits, platform load and software versions can affect outcomes. Compare reported decisions and counts rather than expecting identical timestamps, durations or process IDs.
