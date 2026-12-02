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

## Watch the cabinet

The study index shows who has claimed a composition and which positions are being checked. The viewer checks the public desk board at most once per minute. Open board tickets have a **Claim this spot** link, an illustrated brief and a tier and effort estimate. A source commission becomes available here after the desk lists its ticket. New playable positions come from the published study index. The activity strip describes changes in text and includes publication times when available.

Open [the replay](https://loopfunder.github.io/mate-cabinet/?replay=1#cabinet) to watch the cabinet fill. Pause, choose a speed or use the arrow keys on the position slider. Withdrawn studies appear as historical outlines when their positions are unavailable. **Return to live** restores the playing table. Reduced motion starts replay paused and visitor sharing off. **Show visitors** enables anonymous markers for this visit.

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

The original thirty contribution slots have ten items per tier. The three founding diagrams occupy c001–c003. The reserved teaching studies at c034–c036 demonstrate the current floor.

| Contribution slots | Points | Target | Pieces, including kings |
| --- | ---: | --- | ---: |
| c004–c013 · starter | 1 | Mate in 2 | 3–4 |
| c014–c023 · standard | 3 | Mate in 2 | 5–6 |
| c024–c033 · showcase | 6 | Mate in 3 | 6–8 |

Expanded commissions run from c100 through c299. Each brief specifies the material, the piece that plays the key and the exact number of defences. Reproduce the first N commissions and their previews with `node tools/make-items.mjs --count N --out TEMPORARY_DIRECTORY`. The desk lists availability.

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

### Headless viewer checks and replay media

With a generated `studies/index.json`, an existing Playwright installation and a headless Chromium executable, run the two development commands below. The recorder also uses an existing `ffmpeg` with the VP9 encoder.

```sh
node tools/verify-viewer.mjs --playwright /path/to/playwright --chromium /path/to/chromium
node tools/make-replay.mjs --playwright /path/to/playwright --chromium /path/to/chromium --replace
```

Omit the two path options if Playwright and its browser are already available through the usual lookup. Add `--single-process` on macOS when the sandbox prevents Chromium from starting a separate renderer. The interaction checks use the published directory layout under `/mate-cabinet/`, virtual time, fixture activity and a fake presence module at 375 and 1440 pixels.

The recorder reads the public timeline once and renders the real shelf to `shots/replay.webm` and `shots/replay.jpg`. Use `--timeline path/to/timeline.json` to render a saved timeline response. Omit `--replace` to protect existing exports. The static viewer and repository test suite have no dependency on these development tools.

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

The [cabinet history film](shots/cabinet-history.webm) shows the shelf filling in timeline order. The [project recap](shots/replay.webm) demonstrates a playable study.
