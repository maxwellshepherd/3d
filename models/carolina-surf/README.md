# Carolina Surf

A house on the ocean with 22 bedrooms, elevator, pool and beach. World: `HouseWorld`.

`model.js` settings and page · `lighting.js` times of day · `surfaces.js` rules for surfaces · `coast.js` sea, dunes, neighbours · `sound.js` soundscape · `test.js` places the tests look at.

**Where the assets come from.** Shapes and light were made with Blender scripts of this model's own, written before the kit, from drawings and photos that are private. Those scripts are not in this repository, and `kit` cannot rebuild the model. The files are in the format of [docs/house-world.md](../../docs/house-world.md#files), the same that `kit pack --world house` writes.

| To change | |
|---|---|
| light, times of day, surfaces, surroundings, page, sound | the files here; no new assets needed |
| seats, arrivals, names of rooms | `assets/house.json` |
| shapes, textures, baked light | the original scripts, which the owner keeps. `assets/seen.bin.gz` (what can be seen from where) belongs to exactly these shapes: without a new one set `"seen": false` in `house.json` |
