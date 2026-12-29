# kit: from a Python file to a walkable model

One file, `models/<id>/source/scene.py`, says what stands where. The kit makes the shapes, the textures and the light out of it and writes the files the browser reads ([docs/format.md](../docs/format.md)). The whole way from photos to a page is in [docs/new-model.md](../docs/new-model.md), what makes a picture look real in [docs/realism.md](../docs/realism.md). This page is the reference.

## Install

| | |
|---|---|
| Python 3.10+ | `pip install numpy scipy shapely pillow embreex`. Without `embreex` everything works, but rays are slow: a check takes minutes |
| `ktx` | from [KTX-Software](https://github.com/KhronosGroup/KTX-Software/releases) 4.3+, on the PATH or `KIT_KTX=/path/to/ktx` |
| Blender 4.2 to 4.5 | only for baking, on the PATH or `KIT_BLENDER=/path/to/blender` |

Optional: `KIT_DEVICE` (default `CUDA`; `OPTIX`, `HIP`, `METAL`, `CPU`), `KIT_GPU_LOCK="flock /tmp/gpu"` in front of every Blender call when several programs share the graphics card, `KIT_PYLIB` extra folder for Python packages.

## Steps

Run from the folder that holds `kit/`:

| `python3 -m kit …` | | starter |
|---|---|---|
| `build models/x` | shapes, textures, package. Keeps baked light of surfaces that did not change place; without a bake: an estimate | 15 to 60 s |
| `draft models/x` | the same, always with fresh estimated light | 45 s |
| `check models/x` | mistakes, with object and place. `--strict` on other steps stops at a finding | 45 s |
| `bake models/x --quality draft` | real light, grainy | minutes |
| `bake models/x` | real light, final | tens of minutes |
| `textures`, `pack` | only that part | |
| `all models/x` | check, final bake, smallest files | |

Every step does only what is new. Textures are drawn again when their settings or their code change. A bake consists of short jobs (one atlas, one state, one layer); each result is kept, so an interrupted bake goes on where it stopped, and Blender gives the graphics card back every four minutes. The untouched results of Cycles stay beside the cleaned ones (`raw_*.npy`): after a change of the cleaning (raise `VERSION` in `bake.py`) only that is done again. The size of a texture in pixels does not count for the light. Old results are removed when all new ones are there. Work files lie in `models/x/.build` and can be deleted; the next bake then starts from nothing.

### For a HouseWorld

`python3 -m kit pack models/x --world house` writes the files of [docs/house-world.md](../docs/house-world.md) from the same scene and the same finished bake; the other steps take the option too. `world='house'` in `new_scene` makes it the default. A model has the files of one world at a time; `pack --world rooms` goes back without a new bake.

| Option | in `new_scene` | |
|---|---|---|
| `--state after` | `state` | the one state that is shown, default the first |
| `--sky r,g,b`, `--bounce r,g,b` | `daylight=dict(sky=…, bounce=…)` | strength of the sky and of the bounced sun in the daylight map. Default: 1.69,1.67,1.64 and 1.8,1.72,1.58, a clear day (`skyL`, `bounceL` of a time in `RoomsWorld`) |
| `--plants n` | `plants` | most triangles for all plants, default 250000 |

What is different there: doors are renamed `door<n>`; frames in outer walls are divided into an inner and an outer part; plants are ordinary shapes, the ones that look large in full, others in the simple form, tufts of grass mostly left out; gates, parasols and covers stand still in their first position; there is one fire; views inside rooms are not used, every room has its arrival. The kit says what it left out.

**Order that saves time:** shapes with `draft` until they are right, `check` clean, one draft bake, then the final one.

## A scene

Metres, x east, y north, **z up** (the viewer turns this into y up). Compass directions: 0 north, 90 east. Rotations `T(…, rot)`: counter-clockwise from above.

```python
from kit import *
new_scene('cabin', near=(-8, -8, 8, 8), sun=(150, 48))

tex('oak', 'wood', (1.2, .6), 768, color='#c49c6e')
mat('oak', tex='oak', grain=True)
tex('oak_floor', 'wood_boards', (2.4, 1.2), 1024, color='#c39a6b', boards=8, length=1.2)
mat('oak_floor', tex='oak_floor', kind='floor')
tex('plaster', 'plaster', 1.2, 512, color='#f1ede4')
mat('plaster', tex='plaster')

table = obj('table', room='living', at=T(-2.4, 1.2, 0, 90))
table.box('oak', (-.8, -.4, .72), (.8, .4, .75), b=.004)
for x in (-.72, .72):
    for y in (-.32, .32):
        table.cyl('oak', (x, y, 0), (x, y, .72), .022, .03)
```

`new_scene(name, units='m', **options)`; `units='ft'`: all lengths in scene.py are feet.

| Option | |
|---|---|
| `states` | `('common',)`, or `('before', 'after')` for two versions |
| `near` | `(x0, y0, x1, y1)`: outdoors, fine light here, coarse beyond |
| `texel` | size of a light-map texel in metres, `dict(indoor=.016, near=.02, far=.07)` |
| `sun`, `sun_color`, `sun_power`, `sky_power` | light of the bake: compass direction and height of the sun, colour, strength |
| `indoor_states` | bake the rooms for both states; off: once, which halves the largest files |
| `direction` | direction maps for indoor surfaces, on |
| `bounce_saturation` | how much colour bounced light keeps, .6 |
| `world`, `state`, `daylight`, `plants` | for a `HouseWorld`, see above |

### Things

| Function | |
|---|---|
| `obj(name, room, cat, state, at, …)` | starts an object and returns it. `room=None` outdoors. `state` common, before, after. `lm` fineness of its light map. `coll` what one bumps into: `'auto'`, `None`, `'box'`, `'mesh'`, or a list of boxes. `touch=True` it may hang free or reach into others. `surface` sound of steps |
| `with o.push(M): …` | work in a frame inside the object |
| `proto(name, level)`, `place(name, rows, …)` | a pattern, and many copies `(x, y, z, turn, width, height, brightness, hue)`. Level 1 is the simple version for afar |
| `rows_in(area, gap, …)` | such rows spread over an outline |
| `light(x, y, z, power, size, kind, …, on=o)` | lamp of the bake: `point`, `disc`, `spot`. 25 to 60 W for a ceiling lamp. The visible bulb is a surface with material `bulb` |
| `fire(x, y, z, r, h, n)` | flames a visitor can light |
| `seat(o, x, y, z, face)` | place to sit, in the object's frame |
| `view(id, label, x, y, z, compass, pitch, group)` | named viewpoint, `start=True` the first one |
| `block(lo, hi)` | invisible obstacle |
| `mover(type, name, …)` | for `obj(dyn=…)`: `spin` fan, `hinge`, `slide`, `gate`, `umbrella`, `cover`, `screen`. Its origin is the pivot. Doors of a house do this by themselves |

`cat`: structure, floor, ceiling, furniture, decor, fixture, lamp, plant, ground, water, glass, electronics. Lamps with `lamp`, `sconce` or `switch` in their name switch the light of their room with a click.

### Shapes

Methods of an object. `m` material, `b` radius of the rounded edges: use it everywhere, 1 to 5 mm.

| | |
|---|---|
| `box(m, lo, hi, b, skip, along)` | two corners. `skip='z- y+'` leaves hidden sides out, `along='x'` direction of the grain |
| `cbox(m, c, size, b)` | centre and size |
| `beam(m, p0, p1, w, h)` | timber between two points |
| `prism(m, P, o, u, v, d, b)` | polygon pushed back by `d` |
| `slab(m, P, z0, z1, b)` | plate with an outline in plan, holes allowed |
| `poly(m, P, o, u, v)`, `rect(m, o, u, v)`, `disc(m, c, n, r)` | flat faces, one side; front along u × v or n |
| `cyl(m, p0, p1, r0, r1, seg, b)`, `tube(m, pts, r)` | rods, cones, bent pipes |
| `lathe(m, profile, c)` | turned body, profile `(radius, height)` from bottom to top |
| `sweep(m, profile, path, closed)` | profile along a line, mitred: skirting, gutter, handrail |
| `cushion(m, c, size, r, crown, sag, wrinkle)` | pillow, mattress, upholstery |
| `grid(m, P)`, `cloth(m, P, t)` | surface through a table of points; the same with two sides |
| `screen(m, o, u, v)` | picture of a TV |

Helpers: `T(x, y, z, rot, s)`, `Rx`, `Ry`, `Rz`, `frame(o, x, y)`, `arc`, `smooth`, `rounded`, `unit`, and from shapely `Polygon`, `LineString`, `Point`, `rectangle`, `unary_union`.

Texture coordinates and light-map charts are made by the shapes themselves, in real size. You never unwrap anything.

### A house and its rooms

```python
h = House('house', [(-4, -3), (4, -3), (4, 3), (-4, 3)], z=0, top=2.6, outside='white', trim='white')
h.room('living', 'Living room', 'common', [(-3.75, -2.75), (.75, -2.75), (.75, 2.75), (-3.75, 2.75)], floor='oak_floor', wall='plaster')
h.room('bed', 'Bedroom', 'bed', [(.87, -2.75), (3.75, -2.75), (3.75, 2.75), (.87, 2.75)], floor='oak_floor', wall='plaster')
h.door('living', 'bed', (.81, 1), hinge='left', into='b')
h.slider('living', 'EXT', (-1.5, -2.9), w=2.8)
h.window('bed', (3.9, 0), 1.4, sill=.6, head=2.1)
h.build()
```

Recipe for a room:

1. `h.room` with the **inner** outline. The gap between two rooms is the wall, the gap to the outline of the house the outer wall. Rooms must not touch. `walls={2: 'green'}` paints single sides (side 0 runs from corner 0 to 1).
2. Openings: `at` is a point inside the wall. `door` (`style` panel, flat, glass), `slider`, `passage`, `window`. Frames, linings, leaves, handles, sills, hinges, obstacles and the way through are made by `build()`.
3. A door of .8 to .9 m needs the same free floor on the side it opens `into`; the check says what is in the way.
4. Furniture, built with its back to +y and turned into place with `at=T(x, y, 0, rot)`. Leave 2 mm between faces, not zero.
5. One lamp with a visible bulb and `light(…, on=o)`, power by size: 25 W for 10 m², 60 W for 30 m².
6. A visitor's arrival is found by itself: widest view, clear of doors. `spawn=(x, y, compass)` overrides it.

Rooms on several storeys: one `House` per storey, with `floor=` 0, 1, … and `z=`. Two rooms without a wall between them: `link(a, b)`.

| Parts | |
|---|---|
| `roof(o, outline, planes, top, soffit, edge)` | with `gable_planes(…)` or `hip_planes(…)`; `gable_wall(…)` closes the ends |
| `wall(o, m, a, b, z0, z1, t, holes)` | free-standing wall |
| `stairs(o, m, p, direction, width, rise, run, n)` | |
| `railing(o, path, h, fill)` | bars, cables or none |
| `planks(o, m, P, z, w, gap)`, `tiles(o, m, P, z, size)`, `boards(o, m, a, b, z0, z1, w)` | single boards or slabs over an outline or a wall |

### Materials

`mat(name, color, tex, rough, metal, size, ns, grain, rand, emis, estr, alpha, opacity, ds, glass, kind)`. `color` multiplies the texture, `size` overrides its true size, `ns` strength of bumps, `grain=True` lets the picture follow the long side of each part, `rand=True` shifts it on every part, `ds` both sides.

| `kind` | |
|---|---|
| `floor` | mirrors the room when `rough` is under .75 |
| `mirror` | true mirror. The surface must be an object of its own |
| `tv` | screen to switch on. Object of its own, made with `screen()`, category electronics |
| `water` | ponds and pools; build a bottom under it, it shows through |
| `cloth` | light shines through a little: curtains, parasols |
| `lamp` | glows with the lamps of its room |
| `lawn`, `meadow`, `leaf`, `core` | ground with grass, leaves, inside of plants. The plant functions set the last two |
| `cable` | thin lines that must not flicker from afar |

### Textures

`tex(name, kind, size, px, without='', **settings)`: computed pictures without anybody's licence. `size` is the true size of the repeat in metres. Colour, bumps `_n` and roughness `_r` come out together; `without='n'` saves space.

| Kind | Main settings |
|---|---|
| `wood`, `wood_boards` | color, contrast, rings (per 10 cm), knots, rough; boards, length, vary, gap |
| `painted_wood`, `plaster`, `concrete` | color, brush; depth, cloud; pores, cloud |
| `tiles` | grid, joint, grout, vary, rough, offset, wave |
| `paving`, `gravel`, `shingles` | colors, joint; stone; rows, width |
| `grass`, `bark` | color, dry, blades |
| `fabric`, `leather`, `rug` | thread, melange, second; grain_size; pattern, line, n |
| `brushed_metal` | color, rough |
| `leaves` | `style='twig'` or `'grass'`, count, length, width, tip, bloom, blooms |
| `picture` | colors, `style='shapes'` or `'hills'` |
| `file` | `path=` of a picture of your own: relative to `source/`, public licence please |

Look at new ones: `.build/tex/*.png`. A picture of 768 to 1024 pixels per 1 to 2 m is enough; bumps of fine, irregular things (paving, gravel) are the largest files.

### Plants

`shrub`, `hedge` (pieces along x), `tree`, `grass_tuft`, `flowers` make a near and a far version each; then `place()`. Three trees with different `seed`, `r` and `balls`, sizes from .7 to 1.3, groups with gaps: a single tree repeated in a row is seen at once. Crowns have no solid body; a share of the twigs (`dark`) hangs deeper and is half as bright.

## Checks

| Finding | Usual cause |
|---|---|
| inward | a face looks into its own body: order of points in `poly`, `grid`, `sweep` |
| flicker | two faces in one plane: 2 mm apart, or `skip` one |
| floating | nothing holds it: move it, or `touch=True` when it hangs on purpose |
| inside | things stand in each other, plants in walls |
| light map, stretched | texels used twice or of odd size, pictures pulled out of shape |
| texture, nan | not declared; broken numbers |
| door | leaf and opening differ, no room to swing, doorway blocked |
| not closed, not reachable | a gap in the walls; no way in for a visitor |
| view, spawn, arrival | no floor there, furniture there, a door swings there |
| hole | a gap in the ground near the house: the sky shows through |
| lamp | shut in a solid body |
| black, smears (after a bake) | came out black although it can be seen; at least two strips and 15 percent of the strips of an object jump between light and dark in the sky layer: more samples, or something touches them |

There is no list of exceptions. What is meant to be that way says so itself: `touch=True` on the object.

## Baking

| | draft | final |
|---|---|---|
| samples sky / sun / lamp indoors | 48 / 48 / 96 | 2048 / 1536 / 1536 |
| outdoors, plants, directions | 32, 64, 24 | 512, 512, 256 |

Diffuse light only, 8 bounces, denoised. Windows are light portals for the sky layer. The numbers stand at the top of `bake.py`.

## Tests

`python3 kit/tests/test_kit.py`: round trip of the package, planted mistakes that the checks must find. About a minute, no graphics card.

## Learned the hard way

- **OptiX under WSL is offered as a device and then renders on the processor without a word**, a hundred times slower. That is why the default is CUDA. Look at the load of the card in the first minute of a bake.
- Adaptive sampling stops too early in bakes and leaves stains. It is off.
- Texels inside other bodies or flush on a neighbour come out black and bleed into what is visible. The kit finds and refills them; still, build things that stand *on* each other, not *in* each other.
- A guard band of 2 texels round every chart, filled from its edge, or seams show as dark lines.
- The denoiser takes narrow strips (trim, frames, door panels) that lie side by side in the atlas for one picture and smears light and dark along them. Strips under 16 texels are smoothed along their length instead.
- A chart fills its texels up to their border. With its edge on the texel centres, the outer row samples exactly the corner where two things meet, and every skirting gets a black line on top.
- Everything in the light map lies on even texels, so that the half-size maps for the first seconds are whole too.
- Denoised walls keep faint clouds. They are smoothed inside each chart, up to edges in the light.
- Bounced light takes the full colour of lawn and wood and turns white rooms green or orange. `bounce_saturation` tames it.
- Light of a whole texel grid in one range wastes most of it on the garden. Every room has a range of its own.
- Roughness pictures use their whole range and are multiplied back, or a glossy floor bands.
- Overlapping boxes hide mistakes in the light, gaps of 0 mm flicker. Two millimetres solve both.
- The light map is laid out once and kept while the surfaces stay the same, so a small change does not need a new bake of everything. After changing shapes near a wall, bake again: old shadows stay on it as smears.
- One wrong normal per thousand is invisible in a list and plain in a picture. Look at the model from inside every room before the final bake.
