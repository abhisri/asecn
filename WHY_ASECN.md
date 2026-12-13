# Why I’m building ASECN

*Abhishek Srivastava*

I can teach a child addition. I can set a paper, mark the answers and see where the child is getting stuck. What I can’t do is write a syllabus for everything that child might one day discover.

How much of that gap could a machine learn to cross?

That question is why I started ASECN, short for Abhishek Srivastava’s Evolutionary Contradiction Network.

I want to see how far a machine can get by learning one useful technique at a time. Can it keep what it learns, recognise when an old idea applies in unfamiliar surroundings and build something new out of it? Eventually, could it work out which lesson it needs next?

## Why try the same idea in different subjects?

In logic I can give the student a chain of implications. In arithmetic I can put an unknown inside a sum, and that sum inside another. In a game I can ask which choice survives once a player rules out an inferior option.

Each subject needs its own way to check an answer. What I wanted to find out was how much of the work of learning could stay the same. So I keep asking a simple question when I move to another subject. Which part did I have to write specifically for this subject, and which part could I use again?

You can [run that comparison](REPRODUCING.md#symbolic-demonstrations). The subjects share an engine. Each starts with its own examples and builds its own rules. Whether a student can recognise a technique it learned in one subject hiding inside a problem in another is a question I still want to answer.

## What counts as learning a method?

In the logic demonstration I give the student an example of how to take one step. If P is true and P implies Q, it can conclude Q. Then I give it a problem that takes three steps, with only two steps available in ordinary search.

I let it search further during practice. What interests me is what happens when I take that extra allowance away. The student now has a rule that lets it cover the entire chain in one step. Remove that rule and the old difficulty returns. In arithmetic I can do the same thing with substitutions. In game theory I can do it with eliminating a choice and following a best response.

I also want to know when a method breaks. Cancelling a common term works beautifully with addition. Try it on multiplication when the common factor is zero and you can end up proving that two is equal to three. That is a useful mistake if the student can learn where its shortcut stops working.

## A technique can outlive the exercise

To try the same idea with a different kind of problem, I used simple pictures. One early exercise asks whether one shape is entirely to the left of another. The program ASECN learned compares the rightmost point of the first shape with the leftmost point of the second.

That sounds like a lot of trouble to go to for a very small idea. Here is what happened to it.

| A later question | What the new program does with *left of* |
| --- | --- |
| Is the filled shape to the left of the partly filled one? | Finds the two groups and compares their edges. |
| In what order should I read these letters? | Uses the comparison to decide where each letter belongs as it builds an ordered list. |
| Which of three columns should I inspect? | Compares the visible dark region with a proposed crop and selects the left or right edge. |

All three programs call the same saved procedure, `VL3_LEFT_OF_10`. You can trace those calls in the [saved library](demo/vl6b_procedure_library_freeze.json). The last program uses a relation learned to *describe* a picture to help decide what to *do* next.

That change of use interests me more than how many questions the first program got right.

## Why teach with problems I can already solve?

If I want to know whether the student can work something out, it helps to know the answer myself. It also helps to leave room for the student to find a different method.

In one lesson the student already knows how to test *left of* and *above*. It sees pictures of a solid square and a hollow one, with a yes or no answer for each picture. For the first six pictures, both tests agree with every answer. In the seventh, the solid square is to the left of the hollow one and below it.

Change just the teacher’s seventh answer. With a yes, ASECN builds a program that finds the shapes and tests horizontal separation. With a no, it builds one that tests vertical separation. Each program gets its own question right on 64 further layouts.

There is a second reason for a syllabus. When a difficult problem defeats the learner, an easier problem can teach a missing technique. In one exercise ASECN had to decide whether to keep a picture, crop it or reverse its colours. Its best initial attempt got 12 out of 15 practice cases right. After a separate lesson on comparing the sizes of two groups of dots, it used the comparison in a new solution.

In the original run a person chose that intermediate lesson. So we [left it out](VL6A_MISSING_RUNG.md). We gave ASECN a way to turn its mistakes into a smaller exercise. Its first solution passed the lesson and missed 32 of the next 192 pictures.

After seeing those mistakes, we designed an exercise that varied the crop. ASECN picked four more examples from it. What caught my attention was how little had to change. The reader stayed the same. So did the program choosing the view. ASECN changed one comparison they depended on, and all 32 mistakes disappeared. On seven harder pictures, both versions still got only two right.

That leaves a harder question. If the new exercise is too easy, how would the student know? One possibility is to keep several answers that fit and [look for a case where they disagree](DISAGREEMENT.md). The learner can now do that within a family of changes we supply. I still want to find out how much of the choice of exercise itself it can learn.

## What a contradiction can tell us

Imagine two pictures that both say **I L**. The reader has to decide how to prepare each picture. At first it can see only the strip outside a proposed crop.

The strip contains the same 18 dark pixels in both pictures. In one they belong to the letter I. In the other they are background. The first picture needs to be kept as it is. The second needs its colours reversed.

Give a deterministic selector those same observations a million times and it must still make the same choice on both. The useful question has changed. **What could I look at that would tell the two cases apart?**

For this lesson I supplied the sequence of decisions. The teaching code tried three columns for each of four conflicts and recorded which ones told the cases apart. From those examples ASECN learned how to choose among the offered columns. It also learned when to ask and how to use the extra evidence. In the original pair, six more pixels in each picture were enough. Move one letter a single pixel, though, and the new rule can fail again.

This is one way I want contradiction to drive learning. A failed prediction can tell us to reconsider the evidence we are using. The current learner can acquire a useful response within the choices we give it. Recognising the underlying problem and inventing a better observation on its own remain open questions.

## How should ASECN remember what it learns?

Suppose ASECN discovers 137 ways to sort a list. How many should it remember? Even if it could afford to keep all 137, why should it have to consider every one of them each time?

If you give me one new name to add to an alphabetical list, I’ll probably insert it in the right place. Give me two alphabetical lists to turn into one and I might merge them. In both cases you could ask me to “sort these names”. The work somebody has already done changes which technique I want.

This is the part of ASECN I keep coming back to. **A technique has a history, and it has a use.** Its history tells me how it was built and which earlier ideas it depends on. To understand its use, I’d keep a record of the kinds of problems it helped solve, the conditions under which it worked, what it cost and where it broke down.

Borrowing an analogy from biology, I call this **phenotypic taxonomy**. I want ASECN to classify techniques by the behaviour it observes when it tries them. If I’d filed *left of* only under the geometry lesson where it was learned, why would I ever think to look for it when deciding where to point a sensor?

The idea is to start with the new problem. What does it have in common with situations where an old technique helped? The resemblance gives ASECN a reason to try that technique. It still has to work here.

There is already a small example of why context matters. Two saved programs both accept lists of dark and light pixels. Give both the same six light pixels and no dark ones.

| What do those pixels represent? | What the learned program says |
| --- | --- |
| Everything visible outside a proposed crop | Crop the picture. |
| The column just inspected inside the crop | Keep the picture as it is. |

The caller currently knows which program belongs at each stage. A future retrieval system would have to preserve that distinction. Merely knowing the type of data leaves out how it was obtained and what question it was supposed to answer.

I originally pictured keeping perhaps ten alternatives for each kind of problem. Ten was a guess. On its own, that rule would still allow ten thousand techniques across a thousand categories. An earlier logic engine tried a version of this idea with categories we defined in code and a separate limit on the whole library.

I’d like to keep a specialist if it succeeds where the favourites fail. I’d also like to know when I can afford to set it aside, what would prompt me to bring it back, and when I can safely forget it altogether.

## Would you have kept *above*?

Look at the 31 programs in the visual library. Three of them call *left of* directly. How many call *above*?

**None.**

It would be easy to conclude that one comparison had earned its place and the other could go. So we went back to the seven-picture lesson and tried making *above* unavailable while the learner built its new program.

It still got all seven teaching examples right.

| Comparison available during learning | Teaching pictures | 64 further layouts asking “Is the solid square above the hollow one?” |
| --- | --- | --- |
| Both comparisons | 7/7 | 64/64 |
| *Above* set aside | 7/7 | 40/64 |
| *Above* restored | 7/7 | 64/64 |

Without *above*, the learner found a way to fit the examples using *left of*. Put the solid square directly above the hollow one and that substitute answered **no**. On the separate horizontal question the score stayed at 64/64 throughout.

[Repeat this experiment](REPRODUCING.md#setting-above-aside) with `npm run demo:dormancy`.

This was a small experiment on familiar pictures. We changed which procedure was available by hand. It illustrates a problem with deciding what to forget. Even a perfect score on the lessons I chose can hide the cost of losing an idea.

I want ASECN to keep separate records of what supports a technique, when to try it and whether to keep it ready for immediate use. A sound mathematical result can sit unused for years and remain true under the same assumptions. A visual rule that passed seven examples still has only those examples to vouch for it until we test it further.

And memory should work in both directions. **When I see a new problem, which old technique might help? When I learn a new technique, which old problem is worth trying again?**

An earlier logic prototype could retry a blocked problem after its library grew. The visual learner can save programs, reload them and reuse them in later lessons. Learning how to organise a large collection, select useful alternatives and bring a forgotten technique back at the right moment is still ahead.

## Who decides what belongs together?

My first instinct was to ask ASECN to look at the shape of a problem, work out which subject it belonged to, and look there for a technique it already knew.

But which subject does reading a line of letters belong to?

Finding the letters is a visual problem. Once I’ve found them, I have a collection of things to put in order. Suppose ASECN had already learned to order a list of dates. Could it borrow the method and replace “earlier than” with “to the left of”? It would still have to check that the comparison worked for this line of text. Two rows of letters would immediately complicate matters.

In the current experiment ASECN learned to order letters within the visual syllabus. The dates are a thought experiment. They illustrate why I’d want the learner to recognise a familiar step inside an unfamiliar problem before it spends time discovering a method all over again.

The first version of a classification can come from me. With experience, ASECN might learn which technique to try first within each category. A more interesting step would be to discover that I’d drawn the categories badly. Perhaps two exercises I put in different subjects share a method. Perhaps two I called “sorting” need different treatment because of how much order is already there.

**Could ASECN learn to revise the classification itself?**

I’d judge an improvement by what happens on the next set of problems. At the same level of accuracy, does ASECN save enough search to pay for acquiring, storing and finding its techniques, trying the wrong ones and checking the answers? A better organised memory ought to earn its keep.

## What I mean by evolution

I borrow different ideas from individual learning, the way knowledge accumulates across generations, and biological evolution. A syllabus passes on experience. Variation gives us alternatives to try. Selection asks which of those alternatives are worth carrying forward. I use these as design ideas. I make no claim to have reproduced the way a human brain works.

I think about change on three timescales.

1. **During a problem**, find a method, try it and use the result to decide what to do next.
2. **Across problems**, keep useful methods, combine them, learn their limits and improve how we find them. The current experiments demonstrate parts of this, especially keeping and combining programs.
3. **Across generations of the system**, improve how the learner represents problems, invents exercises and searches for solutions. Today people change that machinery. Whether ASECN can eventually improve it for itself is a research question.

Working across logic, arithmetic, games and vision matters to me because each new domain can expose assumptions that looked perfectly reasonable in the last one. I don’t want to assume that the first common core we build will be the last one we need. Even if the learner eventually proposes changes to its own machinery, I’d still want an independent way to check whether those changes helped.

## Where the experiment stands

I can show three subjects in which a saved rule changes what the student can solve. The arithmetic workbook also gives me a reason to stay cautious. A library built by combining the available operations in advance solved one more problem than the library the student acquired through practice. I want to understand when choosing what to keep through experience is worth the effort.

The visual curriculum has produced 31 small programs on deliberately simple pictures. They can be saved, reloaded, inspected and run. Their tests tell us where they worked. The examples are far too limited to establish general visual reasoning.

I also took two photographs on a beach in Goa. In one you can see the boats clearly. In the other you can read the lettering on the can. A separate experiment uses marked regions and an external text recogniser. After the first read failed, a rule learned from a calibration example used the soft edges in the marked region to request the other photograph. The system still couldn’t read the label reliably. I’d like to know how much of that task a learner could eventually build up from simpler visual lessons.

There is a great deal between those little block letters and that photograph. So far we have given the learner a particular way to turn failure into a lesson. I’d like it to come back from a problem I couldn’t teach it and ask a question of its own.

**What smaller problem could I learn to solve that would put this one within reach?**
