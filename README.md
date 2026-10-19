# My Tartarus Simulator

A self-updating copy of [CoffeeBns's Tartarus Simulator](https://github.com/blahdot3h/tartarus-simulator) with my own changes on top.

Every hour, GitHub Actions checks whether anything changed: upstream's commit, this repo's commit, or a day since the last build. Only then does it:
1. take the latest upstream version,
2. apply my patches from `patches/`, each only if it still fits exactly,
3. make a few small edits (`tools/local-edits.js`),
4. set the door odds from the live boards (`tools/local-odds.js`),
5. run a smoke test (`tools/smoke-test.js`),
6. publish the result on GitHub Pages.

If one of my changes no longer fits upstream, the site is still published without it, and the run fails so GitHub emails me. The run's summary says which. If the smoke test fails, nothing is published and the last good site stays up.

## My changes

| Change | Where | What it does |
| --- | --- | --- |
| Still picture | `patches/0001-…` (`js/capture.js`) | After a move, Auto Screenshot Mode takes the picture once the game window has changed and then holds still, instead of after a fixed 1.5–2.5 s wait. A window that never changes, or keeps flickering, still gets its picture at the old wait. |
| Its switch and timings | `patches/0002-…` (`follow.html`, `js/follow.js`) | A switch on the Auto Screenshot page to turn it off, and how long each picture waited: "screen still", "still moving" or "no change seen". |
| Advice at once | `patches/0003-…` (`js/analyze.js`) | The strategy's pick shows as soon as the board is read; the live check goes on behind it for up to 3 s, and changes the advice only for a clearly better move that holds for 0.8 s. |
| Log 4 times a second | `tools/local-edits.js` | The game log is read every 250 ms (was 1 s). |
| Agreement version | `tools/local-edits.js` | Upstream's version + 100, so the Auto Screenshot page asks again (it now compares tiny copies of the window). |
| Tagged boards | `tools/local-edits.js` | Boards shared from this site carry `-nk` after the version tag, so the odds study can tell them apart. |
| Faster live check | `tools/local-edits.js` | The strategy's settings are built once per profile instead of every move: 13–16% more playouts, same results. |
| Door odds | `tools/local-odds.js` | Normal to Legendary from the live boards, without doors that had a special event behind them; Supreme stays as upstream has it. Not applied when the newest board is more than 3 days old or there are under 2,000 doors. Replace odds stay as upstream has them. |
| Retuned strategy | `tools/local-edits.js` | The rewards profile's weights from a strategy-lab retune (2026-10-19): 4.6955 Rainbows a run on 1,000,000 fresh prisons, against 4.6735 for an earlier retune and about 4.62 for upstream's weights. Dropped automatically when upstream retunes. |

## Using it with Tartarus Overlay

The overlay loads upstream's site unless told otherwise. To use this one:
1. Quit the overlay from its tray icon (a second copy only brings the first to the front).
2. Add to the end of its shortcut's **Target**: ` --site=https://<username>.github.io/<repo>/`
3. Start it from that shortcut, and agree again on the Auto Screenshot page.

## Setup (once)

1. Create a new repository on GitHub (public, since Pages is free for public repos) and upload these files.
2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
3. **Actions** tab → enable workflows if asked → **Build my Tartarus site → Run workflow.**
4. The site is at `https://<username>.github.io/<repo>/`.

GitHub turns off scheduled workflows in a public repo after 60 days without a commit; the workflow makes an empty commit after 45 quiet days to keep them on.

## Adding a change

A change to code that moves around goes in a patch. Make it in a clone of the upstream repo, commit it, then:

```
git format-patch -1 HEAD -o <this repo>/patches
```

Patches apply in file-name order, without fuzz. Keep each patch to one feature, so a clash with upstream drops only that one. A one-line change (a number, a sentence) is safer as an entry in `tools/local-edits.js`.

## Testing a build locally

```
./build.sh                  # builds into site/, report in report.md
node site/tools/serve.js    # then open http://localhost:8080/
```

Needs git, Node 18+ and `patch`. Exit codes: 0 all applied, 2 some changes left out, 1 not publishable.
