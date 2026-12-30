# Testing

A change to the engine is a change to every model. The tests compare a version that is known to be good with the new one, on the real graphics card.

## Quick tests

```
node --test "test/unit/*.mjs"          the engine: settings, reading scenes, shader texts, private parts of three.js (under a second)
python3 kit/tests/test_kit.py          the kit
```

They need no browser, no graphics card and nothing to install (Node 22.15 or newer). They check every model in `models/` too: unknown settings, places that do not exist, doors that lead nowhere. Run them after every change.

## Comparisons: setup

```
cd test && npm install        puppeteer-core
test/reference.sh             the version to compare with, in ../ref/3d: the last release, or any commit: reference.sh 1a2b3c4
```

They need Chrome for Linux (or WSL), Chrome for Windows for `bench.mjs`, and a web server whose root is the folder **above** the repository, so that it holds `3d/` and `ref/`. `BASE` gives its address, by default `http://localhost:8130`. `--old=/path` names another checkout on it.

**One job at a time on the graphics card.** Two at once make pictures late, lose the graphics context and ruin measurements. The tests refuse to start without `GPU_LOCK_HELD`. `all.sh` takes the lock for each test, gives each a time limit and runs them in order:

```
test/all.sh hammel                       shaders, scene, walk, ui and pixels, old against new
test/all.sh hammel --old-old walk        one test, the old version with itself
test/all.sh hammel shaders:low bench     a word for a test follows after a colon
```

One test by hand: `flock /tmp/gpu1 env GPU_LOCK_HELD=1 node scene.mjs hammel`. `LOCK` names another command that waits for the card and then runs the rest.

A model that is new has no older version: `--sides=new,new` compares it with itself, which still walks through every room, opens every door and reports every error.

`--frozen` compares Carolina Surf or Hammel with the pages they were before this repository existed (`ref/house`, `ref/hammel`). `known.mjs` lists what is meant to differ from those.

## What is looked at

Any folder in `models/` can be tested. A general plan goes to every view and room at every time of day, walks, flies, opens every door and sits on every seat. A model with special places adds `models/<id>/test.js` with its own lists; `test/parts.js` describes them and holds the building blocks.

## The tests

| Test | Question | Rough duration |
|---|---|---|
| `shaders.mjs <model> [high\|medium\|low\|all] [streamed]` | Is every shader text, material setting, uniform and light the same? | half a minute per quality |
| `scene.mjs <model>` | Are all meshes, colliders, doors and objects the same? | half a minute |
| `walk.mjs <model> [--only=text]` | Do the same keys lead to the same places, through doors, up stairs, on the tour? | half a minute |
| `ui.mjs <model> [desktop\|phone]` | Does the page look and react the same to clicks, keys and thumbs? Do the examples run? | three to five minutes |
| `pixels.mjs <model> [quick]` | Are the pictures the same? The worst ones are kept in `test/out/` as A, B, difference × 16 | seven to twelve minutes, `quick` two |
| `bench.mjs <model>` | Is it as fast? | ten to twenty minutes |

Each test ends with a line that starts with `SAME` (exit code 0) or `DIFFERENT` (1). Code 2 means that the test itself failed, 3 that the graphics driver dropped the page: run it again.

`--old-old` compares the old version with itself. Except for `bench.mjs` it must report nothing at all: time, chance, wind and water are held still, so two pictures of the same version are equal. Anything it finds is a fault of the test. One exception: Carolina Surf has a few single pixels far away in the open that change from one start of the page to the next (up to 0.004 % of a picture); `pixels.mjs` lets 0.01 % pass for this model. `bench.mjs` varies by one or two percent by itself.

`selftest.mjs [model] [test ...]` (default: the starter) makes small changes on purpose and checks that the tests find them. Run it after changing a test.

`bench.mjs` alternates old and new, each run in a fresh browser. A frame is the processor and the graphics card together, without waiting for the screen. Look at the median of the pairs: a run that something else on the computer disturbed does not decide then. Nothing else may run meanwhile. The time until the page is ready varies by a second or two by itself.

Wanted differences are listed with their reason in `known.mjs`. They are printed and not counted; everything else about the same surfaces is still compared. They hold for `--frozen` only. `--raw` counts them too.

Read them in this order. `shaders.mjs` is the strictest: when it finds nothing, pictures cannot differ for reasons of light or material, and a difference in `pixels.mjs` is a matter of timing or visibility.

## After changing

| What changed | Run |
|---|---|
| shape or light of one model | `kit check`, a look at the page, `bench.mjs` for this model |
| anything | the quick tests |
| `engine/ui` | `ui.mjs` and `walk.mjs`, then the page by hand: desktop and phone view, keyboard, tour, sound |
| `engine/core`, `features`, `light`, `shaders` | everything, for all models |
| three.js version | the steps in [engine/vendor/README.md](../engine/vendor/README.md) |

A wanted change shows up as a difference too. Look at the pictures and decide. Once it is committed, `reference.sh <commit>` makes it the version to compare with.
