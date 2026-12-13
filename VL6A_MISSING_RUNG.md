# Can ASECN recover a comparison lesson from reading mistakes?

Which pictures can the reader leave alone? ASECN used its own reading results to make a smaller exercise, then found a rule that worked on 160 of 192 pictures. After seeing the misses, we designed a crop exercise that helped it reach 192. ASECN tried 1,153 programs in all, compared with 317 when we taught the comparison directly. Both versions still missed five of seven harder cases.

[Replay the five attempts](demo/missing-rung.html) · [Compare all ten experiments](REPRODUCING.md#learning-what-to-ask)

## What we took away

The original VL6a curriculum teaches a comparison using ten pairs of point sets. In this experiment we withhold that entire exercise. The learner starts with the 26 programs acquired through VL5. It receives the same 15 two-letter pictures and the correct strings. Each attempt to keep, crop or invert a picture earns credit only if the existing reader returns the exact string.

From this checkout with its npm dependencies installed, run

```sh
npm run demo:missing-rung
npm run test:missing-rung
```

Each command builds the VL5 reader unless given `-- --vl5 <path-to-vl5_procedure_library_freeze.json>`. The demo writes a new directory under `runs/`. You can choose a fresh destination with `-- --out-dir <directory>`. Read `training.json` for the successive exercises, `first.json` and `final.json` for the two saved libraries, and `evaluation.json` for scores after reloading.

## What happens after a failure

1. [The controller](src/learning/contrastLesson.ts) records each candidate's choices. It groups examples that received the same sequence of choices. It takes the largest group for which some choices worked on some rows, yet none worked on all rows. Ties follow encounter order.
2. It takes the most successful choice in that group and uses its actual successes and failures as yes/no labels. The original learner searches for a predicate over the original inputs. It then retries the task with that predicate available. A retry must solve the lesson and use the new predicate for either program to be saved. A timeout or budget stop cannot trigger the extra lesson.
3. [The visual exercise](src/vision/learning/vl6Contrast.ts) varies the proposed crop around the same pictures. This human-designed strategy was added after inspecting the first result. It enlarges the rectangle a pixel at a time, stopping before the exterior disappears. On the first mistake another action can correct, it adds the proposal to practice and repeats from VL5. Each round has a fresh search allowance. The loop can add up to six examples.
4. [The demo](scripts/vl6a_missing_rung.ts) saves both solutions before opening the familiar 192-picture evaluation and seven harder cases. It checks the new helper separately on pairs of lists after acquisition.

## Development result

The ordinary search stalled at 12/15. The first self-labelled exercise led to a fixed threshold that passed 15/15 but only 160/192. Four additional proposals from two of the original pictures displaced the threshold. The final program crops if the exterior contains no dark pixels. Otherwise it keeps the image when dark pixels are no more numerous than light pixels, and inverts it in the remaining cases.

That program passed 19/19 practice cases and 192/192 evaluation cases. The ordinary search alone reached 14/19 with the extra examples. The initial and final selectors have identical executable bodies. Only the helper body changed among the 28 programs. Both versions solved 2/7 harder cases, with different successes. The exercise does not determine what should happen on equal counts. A strict comparison also passed the last smaller lesson.

The new controller specifies how to pose a Boolean question. A human chose the exterior evidence, the three actions, the crop variations and the success test. The task designer knew the earlier solution. No new primitive, search template, point exercise or desired comparison was added to the learner. The lesson generation strategy itself remains supplied.

Counting all five rounds, this approach required 1,153 candidate programs and 333 reader calls during training, compared with 317 and 45 for the original guided run. It demonstrates a limited way to replace a teacher-written exercise in a familiar setting. It leaves open how to select an exercise type, vary the observations or save work on a new task.
