# Make a new model

From measurements and photos to a page one can walk through. Indoors, outdoors or both: the steps are the same.

You need Linux or WSL, Python 3.10 or newer, Node (tests only) and, for the final light, an NVIDIA card. `kit/README.md` lists the packages, where Blender and the texture tool go, and every shape, texture and plant.

## 1. Copy an example

```
cp -r models/starter models/cabin        a flat, a house with a garden, before and after
cp -r models/hut models/cabin            a house that has to look like its photos (HouseWorld), one room to begin with
```

Change `id` in `models/cabin/model.js`, the title in `index.html`, `new_scene('…')` in `source/scene.py`, the names in `manifest.webmanifest` if there is one, and add an entry to `models.json` (`"listed": false` keeps a model off the home page). Which world the model gets:

| The model is | `World` in model.js | In scene.py |
|---|---|---|
| a flat, a house one can enter, a garden with a house in it | `RoomsWorld` | rooms, doors, windows |
| a house that has to look like its photos | `HouseWorld`, see [house-world.md](house-world.md) | rooms, doors, windows; `new_scene(world='house')` |
| only outdoors | `LayeredWorld` | no rooms; windows get dark or painted rooms behind them |
| a before and an after | either | `states=('before', 'after')`, and `state='before'` or `'after'` on what differs |

## 2. Collect facts

Keep photos and drawings **outside the repository**. It is public.

1. Write down every measured length in one table, with its source: drawing, photo, guess.
2. Sort photos by date. The newest photo of a spot wins.
3. Find something of known size in the photos (a door is about 2.03 m high, a brick course 7.5 cm) and take the rest from it.
4. Put the source on each object: `obj('bench', src='photo')`. `?sources` in the address then colours the model by how well each thing is known.

## 3. Shapes

Edit `models/cabin/source/`. Lengths are metres (or feet with `new_scene(units='ft')`), x east, y north, z up.

```python
from kit import *
new_scene('cabin', sun=(150, 48), near=(-12, -12, 12, 12))
tex('oak', 'wood_boards', (2.4, 1.2), 1024, color='#c39a6b', boards=8, length=1.2)
mat('oak', tex='oak')
tex('plaster', 'plaster', 1.2, 512, color='#f1ede4')
mat('plaster', tex='plaster')
h = House('house', [(-4, -3), (4, -3), (4, 3), (-4, 3)], top=2.6)
h.room('living', 'Living room', 'common', [(-3.8, -2.8), (3.8, -2.8), (3.8, 2.8), (-3.8, 2.8)], floor='oak', wall='plaster')
h.door('living', 'EXT', (0, -2.9))
h.window('living', (-3.9, 0), 1.6)
h.build()
with obj('table', room='living', at=T(1, .5)) as o:
    o.box('oak', (-.8, -.4, .72), (.8, .4, .75), b=.004)
    o.cyl('oak', (0, 0, 0), (0, 0, .721), .05, b=.004)
```

Look at it after every change:

```
python3 -m kit build models/cabin      textures, shapes, rooms, a quick estimate of the light
python3 serve.py                       http://localhost:8123/models/cabin/
python3 -m kit check models/cabin      finds mistakes and says where they are
```

**Finish the shapes before baking.** A change of shape takes seconds here; a final bake takes tens of minutes and has to be repeated after every change.

## 4. Compare with the photos

For every photo find the place it was taken from: `world.setCamera({ position, yaw, pitch, fov, shift })` in the browser's console, or `?pos=x,y,z,yaw,pitch`. Put render and photo side by side and list what differs: first positions and sizes, then missing things, then colours. Repeat until the list holds only trifles. What to look at is in [realism.md](realism.md).

## 5. Light

```
python3 -m kit bake models/cabin --quality draft
python3 -m kit bake models/cabin
```

Then set the times of day and the brightness of rooms in `model.js` ([model-settings.md](model-settings.md)). These are numbers, not a new bake.

## 6. Page

In `model.js`: `views` or views in the scene, `page` (buttons, plan, help), `tour`, `soundscape`. Then the loading picture `assets/poster.jpg` (1600 × 1000; an optional second one, `poster_in.jpg`, fades in) and icons of 180, 192 and 512 pixels:

```
cd test && flock /tmp/gpu1 env GPU_LOCK_HELD=1 node poster.mjs cabin '{"place":"garden","mode":"fly","time":"sunset"}'
```

## 7. Before it goes online

- [ ] `python3 -m kit check models/<id> --strict` is clean
- [ ] no message in the browser's console: the engine names settings it does not know
- [ ] walked through every room and round every corner, in walking mode, with doors
- [ ] all times of day, both states, all three qualities
- [ ] on a phone, or in the browser's phone view: thumbs, menu, tour
- [ ] speed measured ([performance.md](performance.md))
- [ ] `node --test "test/unit/*.mjs"`, which covers the new model by itself
- [ ] other models unchanged, if the engine was touched ([testing.md](testing.md))
- [ ] `python3 tools/check.py`: size, private data ([publishing.md](publishing.md))
