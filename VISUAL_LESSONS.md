# ASECN applications in visual learning and observation

[ASECN Universal Core](README.md) · [Offline replays](demo/index.html) · [Run the experiments](REPRODUCING.md)

The [three symbolic subjects](README.md#take-a-learned-rule-away) show how a saved rule can help solve a later problem. Here we ask how much of a procedure a student can acquire from a sequence of examples.

The label on a can and a line of block letters pose two different questions. When should a system ask for a clearer picture? How could it learn a procedure for reading in the first place?

## When should a machine look again?

<p>
  <img width="36%" src="data/goa/photo1_bg_sharp_upright.png" alt="Goa beach with the sea in focus and a blurred can in the foreground">
  <img width="36%" src="data/goa/photo2_can_sharp_upright.png" alt="Same beach with the can in focus and distant boats blurred">
</p>

*Two photographs from Goa by Abhishek Srivastava.*

The first frame shows boats on the horizon. In the second, you can read the lettering on the can. Could a machine work out when to ask for that second photograph?

In the text experiment, we marked the region to inspect. Tesseract couldn’t read the overview. ASECN measured soft edges there and applied a rule learned from a calibration example to request the other frame. The label still failed the reading check, so the system returned **unresolved**. On four rendered scenes with readable answers, a fixed sharpness rule and the learned policy both scored 4/4.

**Try the [offline demo](demo/index.html#goa).** Download or clone this repository, keep its folders together and open `demo/index.html` in a modern browser. Switch focus between the two frames, change one teaching answer, or follow a reader that gets one extra look. The replays work offline without installing software. A repository file preview may show the HTML source.

A separate **focus experiment** supplies the near or far label for each region. ASECN generalised one practice example per plane into a rule for choosing that focus setting. Sharpness determines when a supplied description becomes available. This experiment never decodes the lettering.

The **visual curriculum** below learns programs on small synthetic pictures. The Goa demonstrations and the visual curriculum use different learners. The 31 programs have yet to read a photographed label.

## What can a sequence of lessons teach?

Try changing a single answer in the first replay. Then see what happens when the reader gets to choose which pixels it sees.

| Open a replay locally | Change one thing | Recorded result |
| --- | --- | --- |
| [One answer](demo/one-answer.html) | Change the seventh teaching answer for the same seven pictures. | The program switches between *left of* and *above*. Each answers its own question on 64/64 further layouts. |
| [Choose a view](demo/view_choice.html) | Use one fixed action or let ASECN choose whether to keep, crop or invert. | The learned selector reads 192/192. Each fixed action reads 64/192 on this balanced set. |
| [One more look](demo/active_evidence.html) | Let the selector inspect one extra column before committing. | It reads 96/96 across 48 pairs. The best fixed column with the same decoder gets 72/96. The exterior alone gives 48/96. Always sampling at the learned location also gets 96/96. On the 192 earlier pictures, the learned policy skips every extra look and reads 192 correctly. Forced sampling reads 64. |
| [Focus measurements](demo/complementary_focus_report.html) | Compare sharpness across the two Goa frames. | The engine can combine evidence when correspondence is confirmed. A supplied annotation provides the label in this experiment. |
| [OCR report](demo/pixel_reading_report.html) | Examine actual OCR output after the frame change. | With Tesseract 5.5.2, one fragment passed the confidence test. It was too short to justify a label. |

### The missing step

In lesson VL6a, the best initial selector passed 12 of 15 practice cases. The teacher added an exercise comparing two groups of points. ASECN learned the comparison and reused it in a view selector. The search code and the 43 available operations stayed fixed for that transition.

Two further pictures exposed a limit. In both, the selector saw **the same 18 dark pixels**. In one picture they were the first letter. In the other they were the background. A deterministic program that sees only those pixels must give the same answer twice.

In VL6b the teacher grouped examples that looked identical but required different actions. For each of four conflicting groups, the teacher tried three columns and recorded which separated the cases. The order of these decisions is written in code. ASECN learned when to ask for another look, which offered column to sample and how to interpret the sample. Its location rule reused *left of*.

Six more pixels per picture resolved the original pair. Withholding the conflicting second experiences when teaching the request rule brought new reads back to 48/96.

**Where it still fails.** Move the light I one pixel left. Its edge now looks like the gap in the other picture. The reader returns I O instead of I L. All eight diagnostic outcomes, including two step limits and an uncertain reading, appear in [the recorded trials](demo/active_evidence.json).

### What is supplied?

The developer designs the syllabus, representations, available operations, search strategies, candidate limits and scoring. Search depends on the kind of answer requested. For instance, the numeric search tries particular combinations of differences, products and ratios. It can miss simple expressions outside those patterns. In the view lessons the crop rectangle and possible measurements are supplied. The learner retains **31 executable procedures** through VL6b. Its question about evidence is a specific learned cue, triggered when it sees no light pixels outside the crop. The exercises demonstrate cumulative acquisition within a designed family. They do not measure blind photographic generalization, autonomous curriculum design or overall efficiency.

## Would you have kept *above*?

Three of the 31 saved programs call *left of* directly. None calls *above*. If you had to make room for a new technique, would you put *above* away?

In a [separate follow-up experiment](WHY_ASECN.md#would-you-have-kept-above), we manually set *above* aside and repeated the seven-picture lesson. The learner still got **7/7** teaching answers right. On 64 further layouts, its score on the vertical question fell from **64 to 40**. Restoring *above* brought it back to **64**. The horizontal score stayed at 64/64 throughout. With *above*, the learner evaluated 71 candidates for the vertical question. Without it, it evaluated 922 and chose the less accurate program. This count covers one search, excluding the cost of learning the earlier procedures.

After installing the dependencies, run `npm run demo:dormancy` to [repeat the experiment](REPRODUCING.md#setting-above-aside).

Next, try [leaving out a lesson](README.md#what-happens-when-the-teacher-leaves-out-a-lesson).
