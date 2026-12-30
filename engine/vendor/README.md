# Libraries

Unchanged copies, so that a page loads nothing from other servers and needs no build step.

| Files | Version | From |
|---|---|---|
| `three/`, `addons/` | three.js r188 | npm `three@0.188.0`: `build/three.module.js`, `build/three.core.js`, `examples/jsm/…` (only what is used) |
| `three-mesh-bvh.js` | 0.10.1 | npm `three-mesh-bvh@0.10.1`: `build/index.module.js` |
| `addons/libs/meshopt_decoder.module.js`, `ktx-parse`, `zstddec`, `basis/` | those that three.js r188 ships | same package, `examples/jsm/libs/` |

`three/LICENSE`, `three-mesh-bvh.LICENSE` and `addons/libs/meshoptimizer.LICENSE` go with them; `basis/README.md` names the licence of the transcoder.

## What the engine uses besides the public interface

An update of three.js can take these away without notice. `node --test "test/unit/*.mjs"` checks every line of this table in a second.

| Where | What |
|---|---|
| `engine/light/layers.js`, `photo_surface.js`, `rooms.js`, `engine/core/render.js` | pieces of the shader texts, replaced by name. `swap()` in `engine/core/shader.js` stops with "not found in the shader" when one is missing |
| `engine/features/room_probes.js` | `PMREMGenerator`: `_setSize`, `_allocateTarget`, `_getSourceTarget`, `_applyPMREM` |
| `engine/core/render.js` | `renderer.properties.get(material).currentProgram` for sorting; `Frustum.prototype.intersectsObject` is extended |
| `engine/core/render.js` (`fewerCalls`) | `gl.uniform…` calls of the renderer are filtered when nothing has changed |
| `engine/core/world.js`, `engine/features/cutaway.js` | `renderer.info.programs`, `isReady()` of a program |

## Update

1. Copy the files of the new version over the old ones, all from the same release. Change the versions above.
2. `node --test "test/unit/*.mjs"`: what is missing is named. Compare the shader pieces in question with the new ones and adapt `engine/light`.
3. The comparison tests for every model, old version against new: [docs/testing.md](../../docs/testing.md). Shader texts will differ everywhere, so here the pictures decide: `pixels.mjs`, then `bench.mjs`.
