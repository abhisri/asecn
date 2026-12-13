# Choosing an example when several programs fit

If four rules fit every practice picture, which picture would tell them apart? We let ASECN choose a change to a picture, such as doubling its size, then keep the original answer. It solved 12 of 16 letter lessons, compared with eight when it took the first available changes. In every stalled letter lesson it picked the same change, so a fixed instruction to double the first example would have supplied exactly the same evidence.

[Try the larger L](demo/disagreement.html) · [Compare the ten experiments](REPRODUCING.md#learning-what-to-ask)

## Reading the traces

A **parent** is the program trying to solve the original problem, such as naming a letter. A **helper** answers a smaller question it can use, such as “Could this be L?” A **finalist** is a program that fits all the current examples for that smaller question. A **split** occurs when finalists give different answers to the same proposed example.

The optional fourth argument to `learnWithContrast` lets a learner test several answers to its own yes/no subproblem. A domain supplies a stream of changes under which the answer should stay the same. The learner decides which source example to change, how to change it and when to stop asking.

For example, with the L and O detectors removed, four tests fit the examples for the question “Would answering L work?” Three tests rejected a magnified L. One compared the horizontal ink distances to both edges and accepted it. The original L supplied the answer. A majority vote would have taught the wrong lesson.

## Reproduce both experiments

From the repository root, use the bundled `demo` directory in place of `runs/question-source` or generate a fresh one with the second command. For the commands that write to `runs/`, create that parent directory first if you skip generation. The demo needs both the VL5 and VL6b snapshots, so generate the full directory without a prebuilt reader.

```sh
npm run test:disagreement
node scripts/run.js scripts/visual_curriculum_vl6b_demo.ts --out-dir runs/question-source
npm run --silent demo:disagreement -- runs/question-source > runs/questions.json
```

The report covers all 16 subsets of the four glyph detectors and two versions of column choice, with and without the earlier left-of procedure. Removing a procedure also removes its dependents. For direct successes, the report prints the shared result once. For stalled lessons it compares the original retry, the first available variants and disagreement selection. The first-available control takes the same number of extra labels as the selected run. Voting takes extra work.

## What the learner sees

- Ordinary search and the existing contrast exercise run first. Direct solutions bypass questioning. Without a policy the original behavior and result shape are preserved.
- Only observations and queries enter the variation generator. The supplied grid generator tries blank padding and integer zoom on both rasters and inclusive rectangles. A task must opt into that label-preservation assumption. For instance, it would be wrong for a question about absolute pixel count.
- Up to four fitting predicates vote on each proposal. With m valid votes and k positive answers, k × (m − k) pairs disagree. Pick the largest positive split, breaking ties in stream order. Skip repeats and incomplete votes. Stop scanning at a maximal split or after 96 proposals.
- Copy the source's yes/no answer only after selection. Refit from the same pre-helper library. At most four extra examples enter the exercise. Final acceptance still requires a full retry that calls the new helper. On failure, the caller keeps its original library.
- The original search cap and deadline span all fits and the retry. The trace reports the work of each fit, plus separate proposal, vote and interpreter-step counts. A stop at the question limit can leave competing explanations unresolved. The existing ranking still picks one.

## Observed development results

| Test | Original | First available | Disagreement |
| --- | ---: | ---: | ---: |
| Glyph libraries solving all 11 examples | 8/16 | 8/16 | 12/16 |
| Best retry when all four detectors are absent | 7/11 | 7/11 | 9/11 |
| Column agreement without left-of, original inputs | 96/96 | 96/96 | 96/96 |
| Same boxes shifted right by 23 cells | 48/96 | 48/96 | 48/96 |

Every newly successful classifier passed the same 17 changed glyphs. All eight stalled glyph cases chose one twofold zoom of their first contrast example. A fixed policy making that choice would supply identical evidence here. Column selection instead asked for four translations and finished with a tie. The chosen program compared the strip's left coordinate with its bottom coordinate. It failed half the shifted cases.

These are two familiar, synthetic exercises. The teacher supplies the syllabus, original answers, operators and permitted transformations. Column agreement compares predictions against the original policy on the same underlying scenes. Shifting the input bounds checks the column selector in isolation. The runs establish neither blind generalization nor a compute advantage.

## Checking what the last answer left open

Set `assessFinalists: true` on the question policy to record an assessment alongside the stop reason. The [paired comparison](RECONSIDERATION.md) uses the same two-exercise controller in both runs. Use a fresh output directory.

```sh
npm run test:disagreement
npm run demo:reconsideration -- runs/question-source runs/question-limit --question-limit
```

The default controller stops immediately after the last permitted refit. With assessment enabled the final predicates vote on distinct unused inputs from the same stream. The controller records the first split and counts all splits it sees within the existing per-round allowance. It copies no further answer, makes no new fit and keeps the original ranking. A normal stop before the cap reuses the votes already cast. A direct solution bypasses questioning.

Read `questioning.stop` for why the controller stopped and `questioning.assessment` for what it observed. The final round records inputs considered, exclusions, executed votes and steps. In the second exercise these records live under `second.questioning`.

| Assessment | Interpretation |
| --- | --- |
| `UNRESOLVED_CAP_REACHED` | At least one complete vote split after the allowance ran out. The witness gives a source index in the exercise, a transformation and votes in program order. An interrupted count is a lower bound. |
| `AGREEMENT_ON_TESTED` | At least two finalists gave complete, unanimous votes on a nonempty unused pool and the stream ended. This holds only for those finalists and inputs. |
| `INCOMPLETE` | No split was established and the scan could not establish agreement. See `incomplete` for the reason. Hitting the proposal bound exactly leaves the end of the stream unconfirmed. |

The terminal check shares the search deadline and interpreter limits. A hard stop prevents the retry. A completed parent can pass the teaching examples while depending on a provisional choice. Check `result.provisional` and the saved procedure’s `validationScope.provisional`. This warning leaves the procedure executable. A different helper vote might have no effect in a particular caller. The warning identifies an unsettled dependency without deciding which alternative is right.

### Development example

With the earlier left-of procedure removed, the fourth answer left four fitting predicates. They disagreed on 17 of 80 unused variants. The scan added 320 predicate executions and 1,600 interpreter steps. The original program still matched 96/96 original choices and 48/96 shifted choices. In a deliberately selected control, moving all four teaching rows down 11 cells gave 12 splits after three answers and zero after four. Both four-answer runs stopped at the same limit.

## Learning the first question from a previous attempt

Can a question separate techniques that the current four finalists do not yet include? The following experiment gives each new attempt at most four answers. An earlier attempt used four of its own. All attempts start with the original solver library.

```sh
npm run test:question-memory -- runs/question-source
npm run demo:question-memory -- train runs/question-source runs/question-memory
npm run demo:question-memory -- compare runs/question-source runs/question-memory
```

The training command needs a fresh output path. The comparison reads the stored preferences in a new process and creates its own files there. Use a new directory to repeat both commands.

1. Enable `recordSplits` with `assessFinalists` to record the unused inputs, the top predicate's prediction and whether the final votes split. The preference learner receives no column answers.
2. [Fit a Boolean preference](src/learning/questionMemory.ts) to the split indicators. If a completed search finds no exact program, try one supplied decomposition. Reconstruct the top predicate's predictions, learn separate split tests on the two groups and check the composed conditional on every row. The fits share a candidate ceiling and deadline. Each uses an empty procedure library.
3. Pass the standalone preference as `opener` on a later question policy. Only the first exercise can use it. The first unused proposal it identifies with complete current votes takes one answer, even when those votes are unanimous. If nothing is nominated, use the ordinary best split. No preference enters the solver's library.

The [comparison](scripts/asecn_question_memory.ts) includes ordinary disagreement, the first available proposal, replaying a witness by row and transformation, directly comparing two old rivals, and the synthesized preference. Replay must obtain the answer for the **current** row. After the first question every arm uses ordinary disagreement. The experimenter supplies the opening policy for each arm. No arm learns which policy to deploy.

On the original retry the learned preference picked a question all four current predicates answered incorrectly. Three answers sufficed for 96/96 shifted choices, compared with 48/96 after four ordinary questions. Replaying the earlier witness did equally well. In 16 changed teaching configurations (eight geometries in two orders), replay reached 512/512 translated choices. The learned preference and ordinary disagreement each reached 256/512. Learning where earlier techniques differed can fail to identify a useful question in a new lesson.

See `training.json` for the cost of fitting and verifying the preference. In `report.json`, `work.votes` counts solver votes and `opening` records separate preference executions and steps. These familiar synthetic tasks test a specific choice mechanism. The additional practice and search costs preclude an efficiency claim from the question counts alone.

## Learning from the effect of an answer

Can earlier questions teach a rule for a different problem? In this experiment the learner predicts whether an answer will contradict each current program. That is a supplied, immediate measure of usefulness. The stronger test is whether the final task improves.

```sh
npm run test:question-value -- runs/question-source
npm run demo:question-value -- train runs/question-source runs/question-value
npm run demo:question-value -- transfer runs/question-source runs/question-value
npm run demo:question-value -- score runs/question-source runs/question-value
```

Use a fresh output directory name for training. Run each stage in a new process. The [runner](scripts/asecn_question_value.ts) saves the procedures before transfer and all fits before scoring.

- Training repeats the earlier failed column lesson with four additional answers. Recording scans the full bounded batch to recover vote counts. The selected questions and programs are unchanged. For each vote the [learner](src/learning/questionValue.ts) can compare counts of matching and opposing predictions among peers, across variations of the same input, and across the batch. Only answered questions supply outcomes.
- Transfer ranks each question by predicted refutations, then by pairwise disagreement, then by stream order. One shared allowance of four answers covers both exercises in a retry. The learned predictor sees six counts. It runs in its own library and receives no task inputs, correct answers, transformations or case identifiers.
- Controls use ordinary disagreement, replay, a fixed majority rule across variations, and a predictor taught the opposite outcome. On collections the replay control adds the earlier displacement to both counts. The task supplies the transformations and the assumption that each preserves the answer. The cost of the extra scans and predictor executions is reported separately.

The learner acquired `variantFor <= variantAgainst`. A strict comparison also fit the four questions. The two tied on teaching, and the saved procedure counts a tie as a predicted refutation. On the column retry it reached 96/96 shifted choices with three answers. On two orders of the nonempty collection lesson it wasted all four answers in each order and achieved 82/147 and 81/147 on the common reserved size pairs. Ordinary disagreement and replay both achieved 147/147 in two questions.

In the glyph study the rule correctly predicted all 24 vote outcomes it encountered. Only two of the eight configurations requiring help produced accepted classifiers. Two failed after refitting and four stopped at an execution limit before selecting anything. The full scan halts on an over-budget vote. The original ordinary selector can skip that proposal during selection. Keep these stops separate from errors on questions actually asked. When `accepted` is false there is no parent to evaluate. The fixed majority rule made the same choices as the learned rule throughout. These are synthetic development results.

## Changing course within four questions

Can the learner use a mistaken forecast during the current attempt? Start with the full VL6b directory described above and a fresh output path. Run each stage in a separate process.

```sh
npm run test:change-course -- runs/question-source
npm run demo:change-course -- train runs/question-source runs/change-course
npm run demo:change-course -- fit runs/question-source runs/change-course
npm run demo:change-course -- score runs/question-source runs/change-course
```

The [runner](scripts/asecn_change_course.ts) reconstructs the earlier column predictor and 16 vote outcomes in `prior.json`. Each policy sees the same full scans, including the same execution limits. The ordinary policy ranks by disagreement. The frozen policy keeps the original predictor. The switch policy returns to ordinary ranking after its first mistaken vote forecast. The refit policy uses the same trigger to try to learn a replacement.

[Recovery](src/learning/questionValue.ts) sees six counts per vote. Only after selecting one question does it receive the inherited answer. The controller checks which individual predictions were wrong even if the predicted total was right. With answers left, it asks the existing procedure learner for a comparison fitting the old votes and every paid vote in this attempt. If that fails, it separates the rows by the original predictor's output and tries a comparison on each side. The combined program must reproduce every outcome before use. A failed fit returns to ordinary disagreement. A budget stop ends the attempt. None of the revisions enter the task library.

The trigger, decomposition, objective and fallback are supplied. The learner selects the comparisons. The two exercises share one buffer, deadline, candidate ceiling and up to four additional answers. A new attempt starts with the earlier prior. In `report.json`, inspect each question's `forecast`, `feedback`, and `ordinaryChoice`. A zero winning score with an ordinary choice means disagreement decided the question. Search costs include refits. Predictor execution and checking are counted separately from solver votes.

| Development case | Ordinary | Frozen | Switch | Refit |
|---|---|---|---|---|
| Shifted columns after removing left-of | 48/96 in 4 | 96/96 in 3 | 96/96 in 3 | 96/96 in 3 |
| Nonempty point lists, each ordering | 150/150 in 2 | 83/150 in 4 | 150/150 in 3 | 150/150 in 3 |
| Glyph classifiers built among eight needing help | 4/8 | 2/8 | 2/8 | 2/8 |
| Six switches, common unused settings across nine tasks | 481/481 | 481/481 | 481/481 | 481/481 |

The list set excludes the two additional size pairs asked by any of these four policies. The earlier five-policy comparison excluded five. On lists, the first answer contradicted two forecasts. Two successive replacement programs fit all the observations then available, but each assigned a winning score of zero on the next round. Ordinary ranking picked both useful questions. The third update failed. The policy that switched immediately made the same choices for less work. On glyphs the forecasts were accurate where questions were asked. Two parent fits still failed and four scans stopped at an execution limit.

The separate `switches.json` and `switch-report.json` test the same selector on a Boolean exercise. Four settings admit nine pairwise equality rules. The generator knows which pair must change together. The learner sees a stream of allowable inputs and considers up to four rivals at once. This is supplied structure. All nine first corrections failed to fit, so the refit policy used its fallback. Across all 31 configurations it matched the switch policy's questions and saved task programs. These development comparisons show recovery without demonstrating a benefit from refitting over a simple switch.

## Checking a forecast before asking

Run `npm run reproduce:forecast` for the complete experiment from the bundled snapshots. [Try the saved program offline](demo/forecast.html) or [inspect the results](REPRODUCING.md#reproduce-experiment-10). The individual commands below use the earlier `runs/question-source` directory.

Four programs gave the same answer to a yes/no question. Could exactly two be wrong? ASECN rediscovered a simple consistency rule. Two identical votes must both be right or both wrong, and opposite votes must have opposite outcomes. You could write the test in one line. The experiment asks whether the learner can recover it from examples and apply it before spending a question.

A complete table of observed pairs made the same choices as the learned rule. With some pairs left out, the rule recovered 16 of 16 missing cases across ten trials. The table recovered eight. The check can reject an impossible forecast even when it has no way to tell which of two possible forecasts will come true.

```sh
npm run test:forecast -- runs/question-source
npm run demo:forecast -- train runs/question-source runs/forecast
npm run demo:forecast -- fit runs/question-source runs/forecast
npm run grade:forecast -- runs/question-source runs/forecast
```

Use a fresh output path for training. The [runner](scripts/asecn_forecast.ts) saves the learned programs and then the attempts. Only the separate [grader](scripts/grade_forecast.ts) enumerates hypothetical answers.

- Every contender in each of the four earlier column questions supplies a record of its vote and whether it was wrong. The [pair lesson](src/learning/cooccurrence.ts) treats two records as compatible if they appeared together at distinct positions in a group. Absence is treated as negative evidence. Sparse observations can therefore mislead the learner.
- The existing procedure learner sees four anonymous numeric fields, numeric comparisons and Boolean conjunction, disjunction and equality. It found `eq_bool(eq(field0(p), field1(p)), eq(field2(p), field3(p)))`. The first and second records must imply the same answer. Reassigning records to different groups while preserving their frequencies changed the program.
- Before asking, the selector applies the learned program to pairs of votes and predicted outcomes. A warning withdraws the forecast for this round. Ordinary disagreement can select another question, the same question or none. The pair representation, all-pairs check and fallback are supplied. No forecast receives an answer during this check.

With the full history, both the program and a lookup table matched answer enumeration on all 87,380 combinations of one through eight Boolean votes and forecasts. The 1,020 feasible combinations include forecasts that would be wrong under the opposite answer. The ten trials each withheld a pair in both orders, counting identical records just once. This checks a tiny set of possible inputs. One or two earlier questions did not produce an exact program. The first three sufficed here.

Across 31 development configurations, the learned program and complete table made identical choices. On both orders of nonempty lists they reached 150/150 in two questions, matching ordinary disagreement. Switching after a miss used three and the frozen predictor achieved 83/150 in four. On the column retry both preserved the useful challenge to a unanimous answer and reached 96/96 shifted in three, where ordinary disagreement got 48/96 in four. The two glyph failures after correct predictions remain. All policies passed all 472 common unused switch cases. Equal answer limits do not imply equal compute.

See `study.json` for the alternative fits, `evaluation.json` for the offline checks and `report.json` for the paid choices. The full `fits.json` and `switches.json` include the original proposal's votes and forecast in `value.review`. Only `selected` carries the inherited answer.
