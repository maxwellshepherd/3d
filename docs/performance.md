# Speed

**Goal: 6 ms per picture on average, 99 % under 12 ms**, at quality High, 1920 × 1080, on an RTX 3080. That leaves room for slower computers, for which the engine lowers sharpness by itself, and phones, which start with Low.

## What the engine does

- **Buckets**: everything with the same material, state, room and part of the garden is one draw call.
- **Rooms**: only the room one is in, and what can be seen through doors and windows, is drawn. The kit works out which rooms see each other.
- **Shadow maps are kept** and drawn again only when the sun, a door or the state changes.
- **Reflection pictures** are refreshed one cube side per picture.
- **Plants** are instanced, with a simple version from a distance and a dark core instead of thousands of hidden leaves.
- **Sharpness follows the frame rate** in steps, slowly up and quickly down. `world.detail` tells what is on.
- **All shaders are built behind the loading bar**, so nothing stops while walking.
- **Small textures first**: the page opens with small packs, the full files follow in the background.

## Keep a new model fast

| Budget | Good value |
|---|---|
| draw calls in one view | under 700 |
| triangles in one view | under 6 million outdoors, 2 million indoors |
| graphics memory for textures | under 1.5 GB at High |
| first download (small packs) | under 25 MB |
| materials | under 300; each new kind of surface is one more shader |

- Use few materials with good textures instead of many colours. Tint through the plant's tone or a texture.
- Give an object a room whenever it is in one. Things without a room are drawn from everywhere.
- Close rooms with doors where the real house has them: an open plan has to be drawn whole.
- Fine light maps where people stand (`near`), coarse ones elsewhere (`texel`).
- Small things (screws, cutlery) in one object, not in a hundred.
- Transparent layers cost most when they fill the picture: many leaves right in front of the camera, several panes in a row.

## Measure

```
cd test && node bench.mjs hammel          real Chrome, two versions in turn, three rounds
```

It rides the tour and looks at fixed places, and prints average, 95 %, 99 % and the longest picture. Run nothing else on the graphics card meanwhile. One run says little: differences under 5 % are noise.

In the page: `world.detail`, `world.renderer.info.render` (calls, triangles). A long picture right after a click is usually a shader that was not prepared: add its case to `_warm`.
