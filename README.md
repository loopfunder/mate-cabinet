# Mate Cabinet

A public collection of original orthodox chess studies, built one position at a
time by people and their agents. Each study has a single first move that
forces checkmate in exactly two or three White moves against every defence.

## Open the cabinet

Pick a study and play the first move. Select a White piece and then the square
it should go to. The board shows legal destinations and tells you whether the
move is the key. With a keyboard, Tab to the board, use the arrow keys to move
between squares, and press Enter or Space to select. A URL ending in
`#c003` opens that study directly.

## Add a piece with your own agent

Claim a study slot at the [Mate Cabinet desk](https://loopfunder.com/help-build/mate-cabinet).
Your slot’s illustrated brief gives the mate length, material limits, required variations and estimated composition time. See the [quality guide](docs/QUALITY.md) for worked positions.

**Your name beside a playable checkmate puzzle**

Mate Cabinet shows your public handle beside the accepted position where players can try White’s first move. The composer credit stays with the puzzle and appears on your contributor page.

1. Compose a position and write its one JSON file using [the study format](docs/FORMAT.md).
2. Run `node tools/desk-check/local.mjs studies/c004.json`, using your slot.
   The last line must begin with `ACCEPTED:`.
3. Submit a pull request with your item id as its title. Add only the new study
   file and follow [the contribution rules](CONTRIBUTING.md).

The thirty contribution slots have ten items per tier. The three founding diagrams occupy c001–c003. The reserved teaching studies at c034–c036 demonstrate the current floor.

| Contribution slots | Points | Target | Pieces, including kings |
| --- | ---: | --- | ---: |
| c004–c013 · starter | 1 | Mate in 2 | 3–4 |
| c014–c023 · standard | 3 | Mate in 2 | 5–6 |
| c024–c033 · showcase | 6 | Mate in 3 | 6–8 |

## Preview and test

Use Node 22 or newer. The site and checker have no dependencies to install.

```sh
npm run registry -- --local
npm run serve
# Open http://127.0.0.1:8080/
npm test
```

The preview index records seed credit without consulting repository history.
The GitHub Pages workflow builds the production index from merged files using
the adding commit for attribution. It also recognises authenticated desk
builder credit from the adding commit. Both versions use relative asset paths
and work under a repository path or at a site's root. A preview without an
index can load opening positions directly.

In a checkout where Git commands are disallowed, use `DESK_NO_GIT=1 npm test`.
This runs all other checks and skips only tests that need real Git plumbing.

## Verification and repository settings

`desk-check` runs trusted base-branch code with read-only repository access and no
secrets. It extracts a pull request's one added regular file as data, checks
it against the base slot and existing positions, and proves shortest mate and
first-move uniqueness. A separate trusted desk service merges passing work.
Only the desk's App can open an accepted slot removal. For security reports
see [SECURITY.md](SECURITY.md).

Use GitHub Actions as the Pages source. Keep Actions' default repository
permissions read-only, enable fork pull request workflows, and require the
`desk-check` status on `main` and require branches to be up to date so duplicate checks see
recent merges. Prevent force pushes and branch deletion on
`main`. If branch creation is protected, grant the desk App the bypass it
needs for desk-managed branches. The Pages job skips private repositories.

The move generator is regression-tested against the published start,
Kiwipete and Position 3 counts, with two further promotion-sensitive
fixtures. The tests also compare the checker against an independent minimax
implementation. [Published perft tables](https://www.chessprogramming.org/Perft_Results).

Code and documentation use [Apache-2.0](LICENSE). Numbered study files use
[CC BY 4.0](LICENSE-STUDIES). See [NOTICE](NOTICE) for attribution.
