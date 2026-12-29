# Testing

A change to the engine is a change to every model. The tests compare a version that is known to be good with the new one, on the real graphics card.

## Setup

```
cd test && npm install        puppeteer-core
```

The tests need Chrome for Linux (or WSL) for the comparisons, Chrome for Windows for `bench.mjs`, and a web server whose root holds both versions: `3d/` (this repository) and `ref/` (the version to compare with). `BASE` gives its address, by default `http://localhost:8130`. To compare with the last release: `git worktree add ../ref/3d <commit>` and set the paths at the top of `test/lib.mjs`.

**One job at a time on the graphics card.** Start every test through a lock, for example `flock /tmp/gpu1 env GPU_LOCK_HELD=1 node scene.mjs hammel`. Two at once make pictures late, lose the graphics context and ruin measurements.

## The tests

| Test | Question | Rough duration |
|---|---|---|
| `scene.mjs <model>` | Are all meshes, colliders, doors and objects the same? | a minute |
| `shaders.mjs <model> [all]` | Is every shader text, material setting, uniform and light the same? | one to three minutes per quality |
| `walk.mjs <model>` | Do the same keys lead to the same places, through doors, up stairs, on the tour? | a minute or two |
| `ui.mjs <model> [desktop\|phone]` | Does the page look and react the same to clicks, keys and thumbs? Do the examples run? | a few minutes |
| `pixels.mjs <model> [quick]` | Are the pictures the same? The worst ones are kept in `test/out/` as A, B, difference × 16 | some minutes |
| `bench.mjs <model>` | Is it as fast? | about ten minutes |

`--old-old` compares the old version with itself. Run it first: whatever it reports is noise (sensor-like grain, wind, water) and not a change.

Read them in this order. `shaders.mjs` is the strictest: when it finds nothing, pictures cannot differ for reasons of light or material, and a difference in `pixels.mjs` is a matter of timing or visibility.

## After changing

| What changed | Run |
|---|---|
| shape or light of one model | `kit check`, a look at the page, `bench.mjs` for this model |
| `engine/ui` | page by hand: desktop and phone view, keyboard, tour, sound |
| `engine/core`, `features`, `light`, `shaders` | everything, for all models |
| three.js version | everything; the shader texts in `engine/light` replace parts of three.js by name |

A wanted change shows up as a difference too. Look at the pictures, decide, and take the new version as the reference.
