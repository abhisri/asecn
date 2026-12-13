# Reconsidering a helper after a failed retry

What if we already tried a useful rule and put it aside? We kept the program that names the letter fixed and tried each rule that had passed the smaller exercise. Two more lessons passed, bringing the total from 12 to 14 out of 16, without asking for another answer. Both repairs still missed three of 17 changed letters.

The **parent** names the letter. Its **helper** answers one smaller question. To see why more than one helper can fit, [enlarge the L](demo/two-rules.html). [Compare all ten experiments](REPRODUCING.md#learning-what-to-ask).

## Trying a different rule

A small exercise can hide a distinction that the larger task already tests. Set the fifth argument to `learnWithContrast` to `{ reconsider: true }` to try the surviving helper programs in one fixed parent. The default path is unchanged.

## Run the comparison

Supply a VL6b directory with the nested VL5 snapshot. The bundled `demo` directory also works in place of `runs/source` when the output parent `runs/` already exists. Use fresh output directories. Omit the first command if the full demo already exists.

```sh
node scripts/run.js scripts/visual_curriculum_vl6b_demo.ts --out-dir runs/source
npm run test:reconsideration -- runs/source
npm run demo:reconsideration -- runs/source runs/reconsideration
```

The runner compares all 16 glyph libraries, both column conditions and the original VL6a view exercise with its supplied crop challenges. It saves each arm before its development scores are computed. The two JSON files at the root contain training records and snapshots. The view runs have their own subdirectories. See `report.json` for scores and execution counts.

## What changes

The original controller tries a direct solution, derives a yes/no lesson after a stall, then retries the original task with the winning helper. [Question selection](DISAGREEMENT.md) can expose disagreements inside the smaller lesson.

Reconsideration runs only after a completed retry returns `NO_VALID_CANDIDATE`. Keep the highest-scoring failed parent using the helper, preferring fewer syntax nodes on a tie. Try each fitted helper body, including the original, in that parent. Keep the decision order fixed. The candidates receive the original inputs and queries. Only the scorer sees the teaching answers.

Each binding consumes one remaining candidate and one execution per teaching row. The original deadline and per-execution limits still apply. The comparison records repaired and lost rows, execution errors, calls and steps. If the sweep stops early, the caller keeps its prior library even when a repair has already passed.

- `result.retry` retains the original retry and `result.helper` retains the initial choice.
- `result.reconsideration.survivors` keeps every complete repair with its executable helper. These are alternative bindings of the **same** helper ID. Load them individually.
- On a complete successful sweep, the caller receives the fixed parent and the first surviving helper in the original order. The returned parent is `result.reconsideration.procedure`. The library snapshot contains one active binding. Save the result alongside the snapshot to keep the full comparison.

## Development result

Complete glyph lessons rose from 12/16 to 14/16 library configurations. The two repaired configurations differ in whether an earlier I detector was available. In each, the two passing helpers tested whether a distance, or its absolute value, exceeded one pixel. Both passed 11/11 teaching examples and 14/17 changed examples. Both missed the same wider I and two mirrored Ls. The two configurations still missing O as well as both L detectors stayed at 9/11.

View choice stayed at 192/192 after the existing crop challenges. Column selection without the earlier left-of comparison still passed its teaching examples, exhausted four questions and matched only 48/96 shifted choices. Passing retries bypass reconsideration.

The controller is a supplied recovery strategy. These familiar tasks test reuse of previously discovered alternatives. They leave open how to choose a recovery strategy or establish broader applicability.

## One further exercise after a partial solution

Pass `{ residual: true }` to `learnWithContrast` to enable both reconsideration and one additional exercise. For a paired comparison against reconsideration alone, use an unused output path and the same source as above.

```sh
npm run test:residual -- runs/source
npm run demo:reconsideration -- runs/source runs/residual --residual
```

A first helper can improve a failed program while leaving several cases indistinguishable. The controller records the predictions of each candidate in the retry. If a program using the helper improved on the original best candidate and no substitution repaired it, the controller restores the helper used in that retry. It applies the original grouping rule to the retry’s prediction traces. Within a group that always received identical predictions, an attempted answer can be correct on some examples and wrong on others. These pass/fail results provide the next Boolean exercise.

Both exercises share a deadline, a candidate allowance and, where enabled, a question allowance. The existing proposal limit applies to each scan. A second exercise can call the first helper. A failed trial leaves the original library untouched. A successful second retry retains the parent and just its reachable new dependencies. The training record preserves both attempts. Use `acceptedParent(result)` for the final executable and `contrastWork(result)` for costs including repeated fits and separate vote counts.

### Development results

On the 16 configurations, two more libraries passed the complete teaching lesson, bringing the total to 16. In both the best score was 7/11 initially and 9/11 after the first exercise. Four examples still received identical predictions. The existing scoring rule supplied a distinction between mirrored L and O on that group. The final classifier combined two relative ink comparisons, passed all 11 examples and recognised 17/17 changed glyphs. Holding either helper false reduced the result to 9/11 and 13/17. Restoring it recovered both scores.

The two earlier 14/17 solutions already passed the teaching lesson and stayed unchanged. The same applies to the shifted column result of 48/96 without the earlier relation and to the 192/192 view result after supplied crop challenges.

The test suite also starts from an empty library and predicts one of three anonymous tokens for two point lists. It checks all six assignments of those tokens to shorter, equal and longer. In each case the second helper calls the first with reversed inputs. The existing search grammar already considers ordered argument pairs.

These are finite, exposed development comparisons. The controller supplies the retry policy, the Boolean question format and the bound of two exercises. Only the content of each exercise and the programs that fit it are derived during training.
