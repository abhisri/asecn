# ASECN Universal Core

**Abhishek Srivastava’s Evolutionary Contradiction Network** · v0.1.0 · Apache-2.0

**Can a machine learn a method on one problem and use it to solve the next?**

ASECN is an experiment in cumulative reasoning. A human supplies a syllabus, basic operations, ways to search and a way to check an answer. ASECN can keep a solution as a rule or a small executable program. You can read it, remove it and see what the student can still do.

Start with **classical logic, arithmetic and game theory**. The same symbolic engine tackles all three. Each subject has its own lessons, checker and library of learned rules. The experiments run locally without an LLM or neural network training.

[Download the offline demos](https://github.com/abhisri/asecn/releases/download/v0.1.0/asecn-0.1.0.zip) · [Why I’m building ASECN](WHY_ASECN.md) · [Reproduce the results](REPRODUCING.md) · [Ten experiments and their baselines](REPRODUCING.md#learning-what-to-ask)

## Take a learned rule away

**In a browser**, extract the ZIP and open `demo/index.html`. Choose a subject, replay the first attempt, then remove and restore the saved rule. The page uses recorded runs.

**To run it live**, use Node.js 22 and npm in the project directory.

```sh
npm ci
npm run showcase
```

The terminal shows `ecn-universal-core@0.1.0`, the package name in the source.

### One lesson, step by step

Suppose **P** is true and you know that **P implies Q**, **Q implies R** and **R implies S**. Can you conclude **S**?

1. **Before practice**, ASECN can follow an implication. Its ordinary search can reach Q and then R. It runs out of steps before S.
2. **During practice**, a deeper search reaches S. The checker verifies the combined rule, and ASECN saves it with variables in place of the particular statements.
3. **After practice**, the ordinary search can follow the whole chain in one move. It can also use the rule when the starting statement is a conjunction and an intermediate statement is a disjunction.

Each of the three lessons starts with three supplied examples and a fresh [symbolic engine](src/core/universalEngine.ts). Here’s what happens on **two related problems per subject** under the same ordinary search limit.

| Subject | What ASECN combines into one rule | Rule available | Rule removed |
| --- | --- | ---: | ---: |
| Classical logic | Follow three implications in succession. | 2/2 | 0/2 |
| Arithmetic | Replace an unknown in a sum, then replace the next two unknowns that appear. | 2/2 | 0/2 |
| Game theory | Eliminate an inferior choice, keep its alternative and follow a best response to that alternative. | 2/2 | 0/2 |

Restore the rule and the original problem is solvable again in every subject. Some follow-up problems simply rename the inputs. These small demonstrations show the effect of retaining a rule under a particular search limit. Whether a technique learned in one subject helps in another, or practice beats equally funded deeper search, remains open.

### What did the teacher supply?

In logic, the teacher supplies an example of *modus ponens*. ASECN learns to combine several applications. In arithmetic, it starts with examples of equality, substitution and cancellation. In the game, the teacher tells it which action dominates and which response is best. ASECN learns what follows from those facts.

The [live demonstration](tests/universal_3domain_demo.ts) also runs a separate check on a real payoff table. In the Prisoner’s Dilemma, why isn’t mutual cooperation a Nash equilibrium? A player can switch alone and raise their payoff from 3 to 5. The game checker finds that counterexample directly. Run `npm run showcase:technical` for the full trace and all 29 checks.

### When should a rule stop applying?

If `a + c = b + c`, you can cancel the common addend. Can you do the same in `a × c = b × c`? Multiply 2 and 3 by zero. The products are equal, but 2 and 3 still differ.

After repeated counterexamples, ASECN adds a condition to the rule. The next time it sees multiplication it skips that shortcut before calling the solver. Addition still works.

### What does practice buy?

Out of 18 arithmetic problems, the empty library solved **0**, the practiced library solved **13**, and a fixed library solved **14**. The fixed library contained 29 rules generated from addition and subtraction alone. Run `npm run benchmark:bricks` to compare them.

[Symbolic box problems](REPRODUCING.md#symbolic-demonstrations) test the same engine after a restart. With two learned rules it solves four problems, including two longer chains. Take away the relevant rule each time and it solves none. Restore the rules and it solves all four again.

<a id="can-it-catch-an-impossible-prediction"></a>

## Can four identical votes be half right?

Suppose four programs all answer **yes** to the same question. A fifth predicts that exactly two of them will be wrong. Whatever the answer turns out to be, that prediction is impossible.

In [Experiment 10](DISAGREEMENT.md#checking-a-forecast-before-asking), ASECN rediscovered a simple rule from the votes and outcomes of four earlier questions. **If two programs give the same yes or no answer, they must both be right or both be wrong. If they disagree, exactly one is right.** We told ASECN to compare pairs and what to do when a prediction failed the check. The one line it learned decides which pairs are possible. It cannot tell us whether the answer is yes or no.

A lookup table built from the same examples made the same choices in all 31 development settings. The difference appeared when we left combinations out of training. Across ten small trials, ASECN got **16/16** missing cases right. The table, which treated unseen pairs as incompatible, got **8/16**. Two votes and two predictions give just 16 possible arrangements, so this is a small test.

### Did that help it ask better questions?

Each strategy could ask for up to four more answers. One strategy picked examples where the programs disagreed most. Another predicted which answers would expose mistakes. We tried switching to disagreement after a bad prediction, or checking for an impossible prediction before spending a question.

| Task | Predict throughout | Switch after a mistake | Check before asking | Ask where programs disagree |
| --- | --- | --- | --- | --- |
| Compare two lists of points, in either teaching order | 83/150 · 4 questions | 150/150 · 3 questions | 150/150 · 2 questions | 150/150 · 2 questions |
| Match the original choice after both boxes move | 96/96 · 3 questions | 96/96 · 3 questions | 96/96 · 3 questions | 48/96 · 4 questions |

Checking first matched the better of the two simple strategies on each task. On eight letter lessons that needed help, it produced **two** working letter recognisers. Asking where programs disagreed produced **four**. Both approaches hit an execution limit in four of the eight lessons. These are familiar synthetic exercises. Asking fewer questions can still take more computation.

[Change the votes](demo/forecast.html) · [Inspect the forecasts](demo/forecast/report.json) · [Inspect the learned rule](demo/forecast/pair-model.json) · [Check the scores](REPRODUCING.md#reproduce-experiment-10)

<a id="how-does-left-of-help-a-machine-read"></a>

## An application to visual learning

A separate [program learner](src/learning/procedureLearner.ts) builds executable procedures on small synthetic pictures. We expanded its basic operations from 23 to 43 over the course of the lessons. A [bridge](src/vision/learning/vl3SymbolicBridge.ts) passes selected relations to the symbolic engine.

Follow `VL3_LEFT_OF_10` through the [31 saved programs](demo/vl6b_procedure_library_freeze.json). A comparison first learned on two shapes later helps put letters in order and choose where to look. [Change one teaching answer](demo/one-answer.html) to see how the same seven pictures can teach a different comparison.

The [Goa photographs](VISUAL_LESSONS.md#when-should-a-machine-look-again) illustrate a separate observation experiment. A learned rule requested a sharper frame for a marked region. Tesseract still couldn’t read the label reliably. The synthetic reader has yet to read a photographed label.

## What happens when the teacher leaves out a lesson?

ASECN had to decide whether to keep a picture, crop it or reverse its colours before reading it. We left out a lesson on comparing two groups of dots. The best attempt read **12 of 15** practice pictures.

We designed a way to make a smaller exercise from reading mistakes. ASECN found six pictures that none of its 53 proposed programs could tell apart. Leaving the picture unchanged worked on three and failed on three. That gave ASECN six labelled examples for a simpler question. **When should I leave the picture alone?**

Its first rule passed all 15 practice cases, then missed 32 of the next 192 pictures. After seeing those mistakes, we designed an exercise that varied the crop. ASECN found four useful examples and changed one comparison. It now read **192/192**. Both versions still read **2/7** harder pictures. With the original lesson ASECN tried 317 programs. Without it, ASECN tried 1,153 across five rounds.

[Replay the missing lesson](demo/missing-rung.html) · [See the ten experiments, including ties and losses](REPRODUCING.md#learning-what-to-ask)

## Run more experiments

| Command after `npm ci` | What it runs |
| --- | --- |
| `npm run showcase` | Guided demonstration of logic, arithmetic, games and counterexamples. |
| `npm run demo` or `npm run showcase:technical` | The same demonstration with every check and rule identifier. |
| `npm run demo:spatial` | Compose spatial rules, reload them and test when they apply. |
| `npm run benchmark:bricks` | Compare practiced and fixed arithmetic libraries. |
| `npm run demo:look` | Rebuild the synthetic visual lessons and the reader that can request another observation. |
| `npm run demo:dormancy` | [Set aside a rarely used procedure](VISUAL_LESSONS.md#would-you-have-kept-above) and measure the effect on later learning. |
| `npm run reproduce:forecast` | Train, run and grade five ways to spend up to four questions. |
| `npm run verify:release` | Check the file inventory and recorded results. |
| `npm test` or `npm run test:all` | Run 25 suites or include live OCR for all 26. The latter requires Tesseract with English data. |

See [Reproducing the experiments](REPRODUCING.md) for the full command list, expected results and limitations.

## How this fits into program learning

[DreamCoder](https://arxiv.org/abs/2006.08381) learns reusable abstractions and uses neural networks to guide program search. [Voyager](https://arxiv.org/abs/2305.16291) uses an LLM to build an executable skill library without fine-tuning that model. The current ASECN learner keeps individual programs. Humans design the curriculum and search patterns. Automatic library refactoring and compression remain open questions. The research question across these subjects is how often the work of solving one problem can reduce the work of learning the next technique.

## Long-term vision and open questions

**Can ASECN learn more and have to try less?**

Today a human designs the syllabus and decides what the learner can observe. ASECN can derive some smaller exercises within that framework. As its library grows, I’d like ASECN to learn how to organise that library too.

- **What should it keep?** A rarely used technique may be the step that makes a harder problem possible. Which methods should stay ready, which can wait in reserve, and which can safely go?
- **What should it try first?** Reading a line of letters involves putting things in order. Could ASECN recognise that part of a visual problem and find a useful method it learned in another subject?
- **Who decides what belongs together?** I call the idea of grouping techniques by how they behave in practice [phenotypic taxonomy](WHY_ASECN.md#how-should-asecn-remember-what-it-learns). Could experience teach ASECN when to split a category, combine two, or invent a more useful one?

The test is whether the work saved on new problems pays for learning, storing, finding and checking those techniques while preserving the quality of the answers. [Why I’m building ASECN](WHY_ASECN.md#what-i-mean-by-evolution) explores how far that ambition might go.

## Attribution

Created by **Abhishek Srivastava**. See [CITATION.cff](CITATION.cff), [NOTICE](NOTICE) and the [Apache License 2.0](LICENSE).
