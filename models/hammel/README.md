# Deck roof

A house by the water with a deck, before and after a new deck roof. World: `LayeredWorld`.

`model.js` settings, views, tour · `surfaces.js` kinds of surfaces and small corrections of light · `dock.js` what stands in the water · `test.js` places the tests look at.

**Where the assets come from.** Shapes, plants and light were made with Blender scripts of this model's own, written before the kit, from drawings and photos that are private. Those scripts are not in this repository, and `kit` cannot rebuild the model. The files are in the format of [docs/format.md](../../docs/format.md), the same that the kit writes.

| To change | |
|---|---|
| light, times of day, views, page, surfaces | the files here; no new assets needed |
| add something | `world.addObject` in code (`examples/api.html`), lit by the place but without baked light |
| shapes, textures, baked light | the original scripts, which the owner keeps; then all files in `assets/` at once |
