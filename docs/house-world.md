# HouseWorld: a house matched to photographs

`HouseWorld` is the standard world for a house that should look like its photos. Carolina Surf (60 rooms) is made with it. Its folder holds only settings and data: `model.js`, `lighting.js` (times of day), `surfaces.js` (corrections), `coast.js` (surroundings), `sound.js`.

## Which world

| | `RoomsWorld` | `HouseWorld` |
|---|---|---|
| Strong at | many times of day, moving sun, garden, before / after | rooms that match given photos, large houses, one main daylight |
| Baked light | sky, bounced sun and lamps apart | one map for daylight, one for lamps, with direction |
| Brightness of a room | the eye adapts, a few numbers for all rooms | a target per room, solved from the light in it |
| Corrections | traits of materials | rules per material **and** room |
| Floors | mirror the room | mirror the room and the windows as soft panels |
| Sun | one | one place seen from indoors, another outdoors, cross-fading |
| Before / after, plants near and far | yes | no |

Start with `RoomsWorld` when there are no photos to match. Moving later costs a new `pack`, not new shapes: `python3 -m kit pack models/<id> --world house`.

## model.js

Everything from [model-settings.md](model-settings.md) that is about the page, the tour and movement is the same. These parts differ:

```js
import { HouseWorld } from '../../engine/worlds/house.js';
import { land, ground, treeline, far } from '../../engine/scenery/coast.js';

export default {
  id: 'cottage',
  World: HouseWorld,
  assets: new URL('./assets/', import.meta.url).href,
  times: {
    day: {
      label: 'Day', sky: [1, 0, 0], sun: [1, 0.94, 0.84], sunI: 4.2, sunAt: { in: [150, 48], out: [150, 48] }, pane: [2.6, 2.9, 3.2],
      room: { T: 0.7, lamp: 0.3, wb: 0.45, sunIn: 2.2, seen: 0.4, blind: 0.13 }, contrast: { '*': [0.2, 1, 0.3] },
      dOut: [1, 1, 1], nOut: 0.25, veg: 1.7, exp: [1, 1.05], haze: [0.4, 0.5, 0.66], fog: 6e-4, amb: [0.36, 0.42, 0.52],
    },
    night: {
      label: 'Night', sky: [0, 0, 1], sun: [0.55, 0.68, 1], sunI: 0.05, glow: 0.7,
      room: { T: 0.4, lamp: 0.97, wb: 0.5, sunIn: 1, seen: 1, blind: 0.002 },
      dOut: [0.02, 0.026, 0.04], nOut: 6, veg: 0.25, exp: [1, 1.7], haze: [0.014, 0.018, 0.028], fog: 1.2e-3, amb: [0.01, 0.013, 0.02],
    },
  },
  looks: { natural: { film: 0.85, mood: 0.6, contrast: 1.1 } },
  quality: {
    low: { shadow: 2048, ratio: 1.5, msaa: 4, bloom: false, mirror: 256, planar: 0, probe: 256, aniso: 4, fullLight: 'm', fullTex: false },
    medium: { shadow: 4096, ratio: 1.25, msaa: 4, bloom: true, mirror: 512, planar: 0.4, ao: 0.5, probe: 256, aniso: 8, fullLight: true, fullTex: false },
    high: { shadow: 8192, ratio: 2, msaa: 4, bloom: true, mirror: 1024, planar: 0.5, ao: 0.5, probe: 512, aniso: 16, fullLight: true, fullTex: true },
  },
  light: {
    surfaces: [
      ['plaster', { is: 'wall' }],                           // the engine knows names with "wall", others are told
      ['oak_floor', { is: 'floor' }],                        // mirrors windows and furniture
      ['worktop', { is: 'polished' }],
      [/^pl_(?!lawn|field|bark)/, { is: 'plant' }],          // leaves made by the kit
      [{ room: 'hall', name: 'plaster' }, { fill: 0.2 }],    // more daylight straight from the panes
    ],
    shadow: { box: [-12, 12, -1, 8, -10, 10], center: [0, 3, 0], distance: 120, back: 45 },
  },
  scenery(world) {
    land(world, [-900, 900, -900, 900], -1.2, far(world, ground(0x6d7a48)));
    for (let i = 0; i < 4; i++) treeline(world, [[-420, 16, 5, 0x3c4a34, i + 1]]).rotation.y = (i * Math.PI) / 2;
  },
  settings: { orbit: { yaw: 30, pitch: -30, dist: 26, target: [0, 1, 0] }, extent: 60 },
  page: { modes: [['walk', 'Walk'], ['fly', 'Fly'], ['orbit', 'Dollhouse']], autoDoors: true },
};
```

The first place is `settings.start`, otherwise the first of `exterior.spawns`. `looks` needs at least one entry. A room without rules is white where the kit's material is white; begin with the rules for walls, ceilings and floors.

### light

| Key | |
|---|---|
| `surfaces` | rules, see below |
| `look` | name of the look to start with |
| `softEdges` | `true` only for Carolina Surf, which keeps its exact look: thin door edges between a dim and a bright room may show faint dots |
| `main` | the room whose balance is shared by all rooms that open into it without a door. A small house needs none |
| `open`, `like` | rooms that always belong to these; `{ void: 'hall' }`: takes the balance of the other one |
| `shadow` | `box` around everything that throws shadows, `center`, `distance`, `back`. A tight box gives sharp shadows |
| `shadeSide(place)` | 0..1: how far one stands on the shaded side of the building. Blends in `shade`, `street` and the third `exp` of a time |
| `windows` | `power { room: n }`: how strongly its panes show in floors; `legs { room: m }`: air under the furniture |
| `lamps`, `spots` | names of lamps that polished surfaces mirror; of recessed lights that throw a ring on the ceiling. RegExp on object names, default `/_can_/` |
| `halos` | `not` rooms without rings, `power { room: n }`, `sloped { room: { ridge, top, slope, below } }` for sloping ceilings |

`scenery(world)` builds what lies around the plot, for instance with `engine/scenery/coast.js` (`ocean`, `dunes`, `cottages`, `treeline`, `land`). `treeline` stands in the west; turn what it returns for the other sides. Things go into `world.outdoor`; wrap materials that should reflect the sky in `far(world, material)`. `open(rooms, start)` adds rooms seen through openings that are not in the plan, such as a double-height hall. `liftRoom(floor)` names the room in front of the elevator. `oldNames` keeps old links with other names for times working.

`settings` has four more: `pool { at, wall, tint }`, `flame { height, turn }`, `neighbours` (names left out of the dollhouse view), `extent` (half the size of the site).

### times

| Key | |
|---|---|
| `sky`, `rise`, `haze`, `fog`, `amb` | as in `RoomsWorld` |
| `sun`, `sunI`, `sunIndoors` | colour and strength of the live sun, its colour seen from indoors |
| `sunAt` | `{ in: [azimuth, elevation], out: […], <room>: […] }` |
| `room` | `T` how bright rooms look, `lamp` share of lamp light 0..1, `wb` how far casts are removed 0..1, `sunIn` sun patches, `seen` rooms seen from outdoors, `blind` glow of blinds, `maxD` limit for dim rooms |
| `level`, `contrast` | per room, `'*'` for the rest: factor on `T`; `[contrast, ceiling, warmth]` |
| `sunRoom`, `overcast` | per room: strength of sun patches, haze in the sky |
| `dOut`, `nOut`, `shade` | daylight and lamps outdoors, daylight on the shaded side |
| `exp` | exposure `[indoors, outdoors, outdoors on the shaded side]` |
| `view`, `cover`, `street` | brightness of the view through windows; how far the eye opens under a roof and on the shaded side |
| `pane` | colour of the bright windows in floors and polished surfaces |
| `glow`, `veg`, `card` | how golden lamp light looks; light on leaves, indoors too, because plants have no baked light; windows of rooms too far away to be drawn |

`looks`: `film`, `mood`, `contrast`, `view`, and `room(r)`, which returns changed `room` numbers.

## Rules for surfaces

`[what, properties]`, read in order; later rules win. *What* is a name, a RegExp on the name, or an object whose entries must all match: `name`, `room`, `kind` (of the room), `normalMap`, `inside`. The engine's own rules come first and know common words: wall, ceil, trim, white, louv, floor, blind, curtain and other cloth, sand, metals (`SURFACES` in `engine/light/photo_surface.js`).

| Property | |
|---|---|
| `is` | a ready group: `wall`, `ceiling`, `white` (painted woodwork), `floor`, `polished`, `cloth`, `blind`, `plant`, `sand` |
| `keep` | how much of the light's colour stays, 0..1 |
| `contrast` | added to the contrast of the room |
| `dim`, `least`, `leastMood` | factor on the light; darkest it may get; the same factor for looks with `mood` |
| `tint` | cool daylight and warm lamps in looks with `mood`, 0..1 |
| `curve` | how bright walls settle in looks with `mood`: `[factor, reference, power, min, max]` |
| `pale`, `bright` | takes less of a warm room colour; toned like white paint |
| `sun`, `sunOutside` | GLSL factor on the live sun indoors, outdoors |
| `fill` | daylight straight from the panes |
| `shine` | highlight of the baked light (default .22) |
| `sheen`, `gloss`, `glint` | mirrors the windows; strength of reflections; mirrors small lamps |
| `wideGlare` | a floor before a wall of glass |
| `mirrors` | factor on reflections of one glass |
| `cloth`, `matte` | no highlight; no gloss at a flat angle |
| `worn` | fine unevenness in the gloss of metal and stone |
| `leaf`, `soft` | cut-out picture that moves in the wind (`leaf: false` for nets); hedge light |
| `fade`, `sharp`, `twoSided`, `glowMap`, `steady`, `flat`, `caustic`, `lamps`, `leastOutside` | relief that melts away with distance; sharper texture at a slant; both sides; picture that glows; lamp that no switch changes; plain light in the dollhouse view; light ripples under water; gives the code `uLP`; darkest outdoors |
| `code` | GLSL of your own: `wall`, `light` (change `lmE`, the light on the spot), `outside`, `color`, `normal`, `emissive`, `radiance`, `sheen`, `reflect`, `common` (declarations) |

Useful in code: `vWP` place in metres, `uMood`, `uGlow` (0 day .. 1 lamps), `uCon`, `uWA`/`uWB` panes, `uLP` lamps.

### Matching a photo

1. Take the same view (`world.setCamera`, step 4 of [new-model.md](new-model.md)) and compare the brightness of wall, ceiling and floor in five spots each.
2. All of them off by the same factor: `level` of the room. Far wall too bright, near wall right: `contrast`.
3. One material off in every room: a rule for the name. Off in one room only: a rule with `room`.
4. Only then `code`. Every piece of code is one more thing to look after.

Rules change no baked light and need only a reload. Two surfaces whose rules give the same shader text share one program by themselves.

## Files

Written by `python3 -m kit pack models/<id> --world house` ([options](../kit/README.md#for-a-houseworld)); for other tools:

```
assets/
  house.json                 everything but shapes
  <part>.glb.gz              shapes, as many parts as you like (floor0, exterior, site …)
  collider.bin.gz            float32, nine per triangle: what one bumps into. Doors are not in it
  seen.bin.gz                optional: what can be seen from where. Without it everything in the visible rooms is drawn; then say `"seen": false` in house.json
  lm/<atlas>_D|N|dD|dN.ktx2  daylight, lamps, and where each comes from
  lm/m/<atlas>_D|N.ktx2      half size, for the quality Low and for cards that run out of memory
  lm/ranges.json, lm/rooms.json
  tex/<name>.ktx2            colour <name>, bumps <name>_n (green counts downwards), roughness <name>_r
  tex/imperfection_r.ktx2    always needed: fine wear for metals. Red roughness, green and blue scratches
  small.json, small_<n>.pack { "lm/s/0_D.ktx2": [pack, start, length], "tex/s/<name>.ktx2": … }, small versions, loaded first
```

**house.json**

| Key | |
|---|---|
| `rooms`, `links`, `doors`, `floors`, `footprints` | as in [format.md](format.md). Room kinds also: bedroom, bunk, laundry, pantry, stair, void. `yaw` of a **seat** is counted from its back: 180 more than there |
| `seen` | `false`: there is no `seen.bin.gz` |
| `elevator` | `{ object, x, z, half [x, z], floors [y] }`, or left out |
| `exterior` | `{ spawns { name: { label, position, yaw, pitch } }, seats }`: places outdoors with the height of the ground |
| `files` | `{ part: 'part.glb' }` |
| `atlases` | number of light map atlases |
| `sun` | `{ direction }` towards the sun of the baked daylight; `sunAt` of a time overrides it |
| `lights` | `{ room, position, … }`; only read for rings on sloping ceilings |
| `materials` | `{ name: { color [linear], map, normalMap, roughnessMap, roughness, metalness, normalScale, emissive, emissiveStrength, alpha null, MASK or BLEND, opacity, doubleSided } }` |

Four names have a meaning: `glass`, `mirror`, `screen` (TV, 4 corners: right bottom, left bottom, left top, right top), `poolwater`. Other panes are called `<word>_glass`: by day every such name is a dark mirror from outside. Clear glass needs a dark colour, a pale one lies over the view like milk.

**Shapes.** Plain or meshopt-compressed glTF, a small part of it: each list of numbers has a `bufferView` of its own (`byteOffset` of accessors is not read), every primitive has indices, `POSITION` has `min` and `max`, the JSON is padded to a multiple of four bytes. Attributes: `POSITION` float, `NORMAL` int8 ×4, `TEXCOORD_0` float, v downwards, `TEXCOORD_1` uint16 (light map, first row of the picture is v = 0).

The scene holds one node per room, `extras.room`, and in it the things of the room. The outside of the building is `EXT`, everything around it `SITE`. A thing has `extras { room, category, atlas, meta, dyn }`:

| | |
|---|---|
| `category` | `furniture` hides windows in the floor's reflection. `glass` in a room, up to 6 cm thick: a window, needed for reflections, for `fill` and to see the room from outside. `mirror`, `electronics` (the TV), `blind`, `flame` (one strip, its width counts), `terrain` (throws no shadow). Others are free |
| `atlas` | number of the light map; left out or −1 without baked light. It holds for all materials of the node |
| `dyn` | a thing of its own that can move: `{ type: 'spin', speed }` turns round y, `hinge`, `slide`, `follow` with `target` for the pane of a door. Only these may have a `translation`; rotation and scale are not read |

Names must be unique. All nodes of a door are called `door<n>…` and are then drawn from both rooms; nothing else may begin like that. The leaf is `object` in `doors`, its node lies in the pivot. `followers` go with it and have the same pivot. Parts of a frame that look outdoors belong to `EXT`, or they get the light of the room. A mirror is one flat object with plain coordinates.

**Light maps.** sRGB of `value / range`; `value` is the brightness that a white surface has in this light (irradiance / π), without the colour of the surface. `ranges.json`: `{ "0_D": range, "0_D|room": factor }`, so that dark rooms keep their detail. A door between a dim and a bright room can have a range of its own for D, `"0_D|D|a|b"`; for N it always has that of the room of its node. D holds sky and bounced sun for one time of day, but not the direct sun, which is live; the other times scale it (`room.T`, `dOut`). `dD`, `dN`: linear, the share of the light from three directions, `share` = 0..1, together 1, in the frame described in [format.md](format.md) (the same as `dday` there, only scaled differently); 85 of 255 in all three means no direction. Every atlas needs them; 8 × 8 grey pixels will do outdoors.

`rooms.json`: `{ room: { d [r,g,b], n [r,g,b] } }`, the mean light of the two maps on walls, floor and ceiling, in the same unit, for every room. The balance is solved from it.
