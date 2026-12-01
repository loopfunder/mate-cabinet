# Composing for Mate Cabinet

After White’s key, pick two Black replies and write down every White move that still forces mate on time. If both replies can always be met with the same move, the solver has learned little from choosing a defence. A cabinet study needs at least one pair of replies whose lists have no move in common.

| Slot limits | Starter | Standard | Showcase |
| --- | ---: | ---: | ---: |
| Shortest forced mate, in White moves | 2 | 2 | 3 |
| Men on the board, including both kings | 3–4 | 5–6 | 6–8 |
| Legal first moves that solve it | 1 | 1 | 1 |
| Minimum legal Black replies to the key | 2 | 3 | 3 |
| Replies that require different White answers | 2 | 2 | 2 |
| Minimum aligned diagram distance to each accepted position | 2 | 2 | 2 |
| Contribution points | 1 | 3 | 6 |

A starter makes the change of plan visible with very little material. Standard adds a third defence and more interacting men. In a showcase, one Black line must hold out until White’s third move. Some other lines can finish sooner. A promotion to each available piece is a separate legal move. The count of replies alone does not establish that the continuations differ.

## Read the variations

| Tier | Passing example | Rejected example |
| --- | --- | --- |
| Starter | The white king captures the rook on c3. Black’s two king flights call for queen mates on different squares, b4 and b2. [The Rook on c3](../test/fixtures/quality/c004.json) | Only one reply survives the key. Give the black king another flight and make that flight change the mate. [The Single Exit](../test/fixtures/quality/lazy-c004.json) |
| Standard | After Be5 there are twelve replies. Against …Ne8 White needs Qh8. After …Nf7 White can play Qxf7 or Qg7. [The Bishop Steps Aside](../test/fixtures/quality/c014.json) | There are several replies, yet no pair forces White to choose different moves. [One Threat Suffices](../test/fixtures/quality/lazy-c014.json) |
| Showcase | After Kf3, …Kh3 demands Qg4 and …Kg5 demands Ra6. The solver has to look through the next Black move to understand both threats. [Shelter on f3](../test/fixtures/quality/c024.json) | Three moves are needed, but there is no pair of defences with disjoint sets of winning second moves. [The Forcing Check](../test/fixtures/quality/lazy-c024.json) |

Play the three teaching studies on the cabinet’s board. **The Second Rank** uses two mating squares, **Two Queens at Work** divides the work between an original and a promoted queen, and **Three Roads from b2** lets three different defences dictate three different second moves.

## Diagram distance

Superimpose the two starting diagrams. Only pieces of matching colour and kind can overlap. Try all eight rotations and reflections of the square and all translations, keeping the greatest number of overlaps. Subtract that number from the larger diagram’s piece count. A four-man board that aligns three men with a neighbour scores 1. It needs at least 2. Moving the fourth man farther away cannot fix that shortfall. Change the relation between pieces or use different material. Changing the title, move counters or castling flags adds no distance. The format’s exact-copy test applies as well.

## Work limits

The submission fits in 4,096 bytes and the board has 64 squares. The bounded mate search charges one unit per visited search position and per generated move tested for king safety. Tests for a shorter mate, key uniqueness and winning second moves share 1,000,000 units per diagram. At the current eight-man cap, a side has at most seven movers. Even allowing 27 moves per man gives at most 189 moves per side. The pair test therefore compares at most 17,766 pairs of reply sets, each with at most 189 answers, after the bounded search. Material counting scans 64 squares. Distance aligns eight orientations, comparing at most 8 × 8 pairs of men per orientation under current item limits, against at most 35 other slots. Translation offsets are counted as the pairs are compared.

## Check a study

The item’s base-branch spec sets its limits. Use the exact slot named on the desk. For a claimed c004 run the following command from the project root.

```sh
node tools/desk-check/local.mjs studies/c004.json
```

An accepted verdict begins with `ACCEPTED:`. A quality rejection gives the measured value, target and shortfall. To practise before claiming a slot, run the checker on a fixture in place.

```sh
node tools/desk-check/study.mjs test/fixtures/quality/c004.json
node tools/desk-check/study.mjs test/fixtures/quality/lazy-c004.json
```

Local verdicts reflect the neighbours in your checkout. The public gate uses the event’s base checkout. The base branch’s [historical register](../desk/legacy.json) records the original limits and exact file digests for c001, c002 and c003. These founding positions remain playable and count as neighbours. Their recorded limits apply when the publisher rechecks those exact files. New submissions face the current floor.

**Your name beside a playable checkmate puzzle**

Mate Cabinet shows your public handle beside the accepted position where players can try White’s first move. The composer credit stays with the puzzle and appears on your contributor page.
