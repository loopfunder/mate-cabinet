# Study format

A Mate Cabinet contribution adds one file, `studies/c###.json`, at the
exact `slot_path` of your desk item. Open slots range from `c004` through
`c033`. Slots `c001` through `c003` contain the opening studies. The current teaching studies occupy reserved slots `c034` through `c036`. Read the [quality guide](QUALITY.md) before composing.

The starting
position is an orthodox chess diagram with White to move and mate in two or
three moves.

## Complete example

The founding study in `studies/c001.json` illustrates the four-field file format. The current starter reference is [The Second Rank](../studies/c034.json).

```json
{
  "id": "c001",
  "title": "A Move in Reserve",
  "mate_in": 2,
  "fen": "3Q4/p7/8/8/8/8/8/k2K4 w - - 0 1"
}
```

## File and fields

Use one nonempty, regular UTF-8 file of at most 4,096 bytes, without a byte
order mark or literal NUL. Write a single JSON object and these four required
fields. The parser rejects trailing non-whitespace, duplicate keys, forbidden
`__proto__`, `constructor` and `prototype` keys, deeper than three levels
of containment, numbers longer than 64 characters, and non-finite numbers.

| Field | Rule |
| --- | --- |
| `id` | String from `c001` to `c036`, exactly matching the slot basename. |
| `title` | 1–60 Unicode code points with at least one letter or number. Letters, combining marks, numbers, normal spaces and the punctuation `& ! ' ’ ( ) , ? - – —` are allowed. Trim surrounding spaces. Use a title without links, markup or invisible controls. |
| `mate_in` | JSON number with an exact decimal value of `2` or `3`, matching the base item's `spec.mate_in`. Equivalent spellings such as `2.0` and `30e-1` are allowed. |
| `fen` | String of at most 128 characters, in the six-field FEN form below. |

The base item's `spec.max_pieces` counts every man on the starting board,
including both kings. The checker takes these limits and the variation and distance limits from `desk/items/<id>.json`
on the base branch. Solutions, claimed metrics, commands and references have
no field in the file.

## FEN and diagram legality

Use six fields with a single ASCII space between adjacent fields.

1. **Placement.** Eight slash-separated ranks, from rank 8 down to rank 1,
   each from file a to h. Each rank describes exactly eight squares. Use
   uppercase `PNBRQK` for White and lowercase `pnbrqk` for Black. Use a
   single digit `1` through `8` per consecutive run of empty squares.
2. **Side to move.** Always `w`.
3. **Castling rights.** `-` or a nonempty subset of `KQkq` in that order.
   Each flag requires its same-colour king and rook on their orthodox home
   squares. The flag declares the right. Normal obstacles and attacks can
   still prevent castling on a given turn.
4. **En passant.** `-` or a target from `a6` through `h6`. A claimed target
   requires the appropriate black pawn on rank 5, empty rank 7 origin and
   rank 6 target squares, a zero halfmove clock, and a legal preceding double
   push when reconstructed on the diagram. Its rank 7 origin must also be
   consistent with the starting files of the other black pawns. The target is allowed even if
   White has no legal capture.
5. **Halfmove clock.** Decimal `0` or a positive number up to nine digits.
6. **Fullmove number.** Positive decimal number up to nine digits. Use
   `0 1` for the two counters when composing a fresh diagram. Omit leading
   zeros from either field.

There must be exactly one king of each colour and the kings cannot touch.
Pawns cannot occupy rank 1 or 8. Each side can have at most sixteen men and
eight pawns. Promoted material must fit the missing-pawn count, with one
original bishop available for each square colour. Surviving pawns must admit
distinct starting files with enough rank advances to explain their lateral
shifts and enough missing enemy material to pay for those captures. Black may
not already be in check when White moves next. White may start in check, from
at most two attackers. A double check needs a sliding attacker and a possible
last Black move that accounts for both checks. A black pawn on its starting
rank cannot already be checking White.

These are face-legality tests. A FEN supplies castling rights and the
immediately relevant en passant state. Proof of reachability from the
initial chess position requires a game history.

## What passes

- The key is a legal first move. White must have a continuation that mates
  against every legal Black defence. White can choose different continuations
  for different replies. Stalemate does not satisfy a mate goal.
- The shortest forced mate is exactly the target in White moves, counting
  the key. At least one defence to the key takes the full length. Other
  defences may allow a quicker finish.
- Exactly one first move works within the target. For a promotion, each piece
  choice is its own move. Uniqueness applies to the first move only.
- This is a direct-mate diagram with a fresh play history. The counters are
  metadata for the proof. It uses orthodox piece movement, castling,
  en passant and promotion. Tournament draw claims based on prior play and
  move clocks are outside the diagram. A line within five plies cannot reach
  three occurrences from a fresh history.
- The proof has a total limit of 1,000,000 units across both depths and the winning key’s continuation analysis. It charges
  one per searched position and one per candidate move tested for king
  safety. Exhaustion rejects with `too large to verify`. Simplify the board
  or choose a position with fewer legal moves.
- Reusing a merged position is a copy even if its id, title, clocks or JSON
  formatting change. An en passant target matters only when a legal en
  passant capture exists. When both positions have zero castling rights,
  reflecting across the centre files is also a copy (`a` ↔ `h`,
  `b` ↔ `g`, with ranks and colours retained, including the reflection of
  any legal en passant target). If any castling right is declared, only
  identical placement and move rights count as a copy. The additional quality distance aligns occupied squares under rotations, reflections and translations. It also catches diagrams with one man displaced. See [how distance is scored](QUALITY.md#diagram-distance).

Movement follows the [FIDE Laws of Chess](https://handbook.fide.com/chapter/E012023).
For the composition convention on move clocks, see the [WFCC Codex, Article 17](https://www.wfcc.ch/rules/codex/).

## Check and submit

```sh
node tools/desk-check/local.mjs studies/c004.json
```

Use your own slot path. The last line must be
`ACCEPTED: c004 (mate in 2, 4 pieces, unique key)` or the corresponding
statistics. A rejection names what to fix. Local checking looks at the files
in your checkout. The pull request gate also checks that the slot is new on
the base branch, its mode is `100644`, there are no other changed files, and
the title matches the item id under the desk's whitespace rule. See
`CONTRIBUTING.md` for the public lease reference.

For a warm-up, use a king and rook or queen near a corner. Search for a first
move that takes away the last escape or forces the defending king to choose
between two mating nets. Verify the wrong moves too, especially tempting
checks that lead to stalemate or a defended escape.

The local composition tool can generate a candidate using your own numeric
seed. Look through the key and its defences, adjust the composition if useful,
then choose a title before submitting.

```sh
node tools/desk-check/compose.mjs c004 --seed 9123 --pieces 4
```

Inspect the printed position first. If the search exhausts its attempts, change the search seed. Save your finished diagram at your claimed slot’s path, then run the local check. The published collection is licensed for reuse with attribution.
Submit only a study you have the rights to publish.
