# Files of a model (scene package, version 1)

The kit writes these files. This page is for other tools that want to write or read them. The reader is `engine/features/scene.js`, the writer `kit/pack.py`. Carolina Surf uses an older format of its own (`house.glb`, `house.json`), read by `models/carolina-surf/world.js`.

Coordinates in all files: metres, x east, **y up, z south**. (Only `scene.py` has z up and y north.)

```
assets/
  scene.json            materials, buckets, objects, rooms
  scene.bin.gz          all numbers of the shapes
  coll_before.bin.gz    what one stands on and bumps into, triangles; coll_after when there is a second state
  ilight.bin.gz         light of plants, one byte per plant, layer and colour
  lm/lm.json            list and ranges of the light maps
  lm/<atlas>_<state>_<layer>.ktx2
  tex/<name>.ktx2       colour <name>, bumps <name>_n, roughness <name>_r
  small.json, small_<n>.pack   small versions of all textures and light maps, loaded first
  poster.jpg, icon180.png, icon192.png, icon512.png
```

## Numbers in scene.bin

A column block is `[start, rows, columns, bytes, kind]`. Values are integers. Each column holds the difference to the row above, zigzag coded (`(d << 1) ^ (d >> 63)`), columns one after the other, and the whole block is split into byte planes: first all low bytes, then all second bytes. `bytes` is 2 or 4.

A shape `{ p, ps, n, u, i, l }`:

| | Columns | Unit |
|---|---|---|
| `p` | position, 3 | `ps` metres |
| `n` | normal, 3 | 1/127 |
| `u` | texture coordinates, 2 | 1/4096, one unit = one repeat, v downwards |
| `l` | place in the light map, 2 | 1/65535; missing on surfaces without baked light |
| `i` | corners of triangles, 1 | |

## scene.json

| Key | |
|---|---|
| `name`, `states` | `["before"]` for one version, `["before","after"]` for two |
| `mats` | `{ name: { color [linear], map, nrm, rtex, rough, metal, ns (strength of bumps), emis, estr, alpha, op, ds (both sides), size, glass, kind, lamp, group } }` |
| `buckets` | shapes plus `m` material, `s` state, `a` atlas (−1 none), `z` zone (`dyn:…` moves), `c` hint (`water`, `glass`, `noshadow`), `r` room, `nv`, `ni` |
| `objects` | `n` name, `s`, `a` area, `c` category, `src` source, `b` box, `r`, `dyn`, `at` (pivot), `p`: parts `[bucket, first index, count, first vertex, count]` |
| `protos` | `{ name: { h, r, lv: [near, far] } }`, each level a list of shapes with `m` |
| `inst` | plants of one kind in one place: `p` proto, `s`, `w` wind, `f` distance for the far version, `n` count, `at` first light value, `two` separate light for top and foot, `r`, `t`: columns x y z (mm), turn (1/10000 rad), width, height, tone (1/1000), hue (1/100) |
| `atlases`, `probes` | list of atlases `{ cls, h }`; number of plant light values |
| `lights`, `fires` | lamps of the bake (for reference); flames `{ pos, r, h, n, power }` |
| `views`, `start`, `sun` | `{ id: { label, group, position, yaw, pitch, state } }`; first view; sun of the bake |
| `surf` | what feet meet: grid `{ x0, z0, nx, nz, c, d }`, digits 0 grass, 1 stone, 2 gravel, 3 boards, 4 carpet |

### With rooms

`r` is a room id, or `D|a|b` for the parts of a door or window between two rooms (`EXT` = outside), so that they show from both sides.

| Key | |
|---|---|
| `rooms` | `{ id: { label, kind, floor, y, top, area, polygon [[x,z]…], spawn { position, yaw }, visible [ids], windows, seats } }`. `kind`: common, bed, bath, hall, closet, void |
| `links` | `[[a, b], …]` rooms that are open to each other |
| `doors` | `{ object, type hinge or slide, rooms, pivot, center, min, max, followers, angle or slide }` |
| `floors`, `footprints` | height of every storey; its outer outlines, for the dollhouse view |
| `outdoorSeats` | seats without a room |
| `roomLight` | `{ id: { sky, sun, lamp } }`: mean light on floor, walls and ceiling, linear colours. The rooms' brightness is computed from this |

## Light maps

Three layers per atlas and state, all without the colour of the surface:

| Layer | Holds |
|---|---|
| `sky` | light of a uniform white sky, with all bounces |
| `sun` | sunlight after at least one bounce. Direct sun is left out: it is live |
| `lamp` | all lamps, stored as the square root |

Stored as sRGB of `value / range`. `lm.json`: `{ range: { sky, sun, lamp }, rangeBy: { room: {…} }, dirScale, maps: [names] }`; rooms can have ranges of their own because they are much darker than the garden.

`dday` (sky and sun together) and `dlamp` hold where the light comes from, for indoor surfaces: linear, `value × dirScale` = how much brighter than average the surface would be if it faced direction 1, 2 or 3. The directions are the three usual ones round the normal, `(√⅔, 0, √⅓)`, `(−√⅙, ±√½, √⅓)`, in the frame of the light map: x where u grows, y where v **falls**, z the normal.

Charts of the light map need a guard band of at least 2 texels filled from their edge, or dark lines appear at seams.

## Collision

`coll_*.bin.gz`: little-endian 32-bit integers, nine per triangle, 2 mm units. Use simple closed shapes. Doors are not in it: the engine adds and removes them.
