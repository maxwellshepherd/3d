# model.js

Everything about one model that is not geometry. The file exports one object; `index.html` hands it to `open(model)`. Only `id`, `World`, `assets`, `times`, `looks` and `quality` are required. `models/starter/model.js` is the shortest example, `models/hammel/model.js` a full one. A name that nothing reads is reported in the browser's console.

```js
export default {
  id: 'cabin',
  World: RoomsWorld,                                   // or LayeredWorld: outdoors only, HouseWorld: matched to photos
  assets: new URL('./assets/', import.meta.url).href,
  times: TIMES, looks: LOOKS, quality: QUALITY,
  settings: { … }, page: { … }, tour: keyTrack({ … }),
};
```

## times

One entry per button. Take the ready set and change what differs; groups are merged, so one number is enough:

```js
import { TIMES, LOOKS, QUALITY } from '../../engine/light/presets.js';      // for a HouseWorld: PHOTO_TIMES, PHOTO_LOOKS, PHOTO_QUALITY
import { merge } from '../../engine/core/util.js';
times: merge(TIMES, { day: { sun: [152, 47] } }),
```

The baked layers are multiplied by these numbers.

| Key | Meaning |
|---|---|
| `label` | text of the button |
| `sky [day, dusk, night]`, `rise` | which sky is drawn; `rise` 1 = the glow is where the sun is (sunrise), 0 = opposite |
| `sun [azimuth, elevation]`, `sunCol`, `sunI` | the live sun, compass degrees |
| `skyL`, `bounceL` | colour and strength of the baked sky layer and of the baked bounced sun |
| `lamp`, `lampGain` | lamps 0..1, and how strong they are against the rest |
| `exp` | exposure |
| `haze`, `fog` | colour and density of distance |
| `amb`, `water` | light on water, colour of water |
| `veg`, `vegK [strength, sun glow, texture sharpness, light through leaves]` | plants |
| `cover` | how far the eye opens under a roof (default 1.5) |
| `room` | overrides for this time, see `settings.room` |

Change `exp` last.

## looks, quality

`looks`: `{ name: { film, exp, sat } }`. `film` 0..1 mixes in fuller shadows and a softer shoulder.

`quality`: `low`, `medium`, `high`. The page picks one by the device.

| Key | Meaning |
|---|---|
| `ratio`, `min` | highest and lowest pixels per screen pixel |
| `msaa` | edge samples |
| `shadow`, `farShadow` | size of the shadow maps |
| `ao`, `bloom` | contact shadows (share of the resolution), glow |
| `probe`, `roomProbe` | size of reflection pictures outside and in rooms |
| `pane` | resolution share of the true mirror image in a window pane (0 or left out = off) |
| `mirror` | size of wall mirrors in pixels |
| `planar` | resolution share of the floor mirror; 0 = off |
| `aniso`, `full`, `lod` | texture sharpness at a slant; load the full textures; distance at which plants get simpler |

## settings

| Key | Default | |
|---|---|---|
| `start` | first view | view or room to begin at |
| `roam` | `'walk'` | `'fly'`: begin in the air |
| `orbit` | | `{ yaw, pitch, dist, target, min, max, top }` of the bird's-eye view |
| `limits` | | `fly [x0,x1,y0,y1,z0,z1]`, `pan [x0,x1,z0,z1]`, `fall` (height below which the visitor starts again) |
| `speed` | 4.6 / 7.2 / 1.9 / 6 / 16 | `walk`, `run`, `crouch`, `fly`, `flyFast` in m/s |
| `picture` | | strength of contact shadows and glow, contrast of shadows |
| `pictures` | shared ones | `sky`, `waves`: own files in the assets folder |
| `cloud` | 1 | thin high clouds |
| `shadow` | | `near` box with fine shadows (keep it tight round the house), `far` box, `spots` other places that get the fine map while one stands there |
| `reflect` | | `near`, `far`, `side`: where the pictures for window reflections are taken. `near` belongs in front of the main windows, about 3 m away |
| `mirror` | | material and radius of panes that can show a true mirror image |
| `water` | no sea | `material` pattern, `shore` (default null: no shore, no surf to hear); `still: { color, clear 0..1, ripple }` for ponds and pools instead of a bay |
| `plants` | | `merge`: plants drawn in one call; `sod`: grass left out beyond 32 m |
| `extent` | 150 | half the width of the place, for getting ready |
| `softFlight` | false | flying eases height changes |
| `switches` | lamps by their usual names | RegExp: objects that switch the lamps of their room when clicked |
| `probeOutside` | `[0, 3, 20]` | where rooms take the picture of the outdoors from: in front of the house, free of plants |

With rooms:

| Key | Default | |
|---|---|---|
| `room.level` | 2.6 | brightness rooms are brought to. 2.6 like a listing photo by day; for lamp light give the time of day its own: about 1.2 at sunset, .85 at night |
| `room.pull` | .82 | 1 all rooms equally bright, 0 as dark as they are |
| `room.lamp`, `room.on` | time's `lampGain`, `lamp` | strength of lamps, and whether they are on |
| `room.warmth` | .6 | yellow that lamp light keeps |
| `room.seen` | .32 | brightness of rooms seen from outside |
| `room.sun` | 1 | sun patches on the floor |
| `cut` | `{ above: 2.1, steps: {} }` | height of the dollhouse cut over the floor; `steps: { 3: { above, floor } }` for a storey that covers only part of the one below |

## views, surface, shade, underfoot, glass, water, lightFix, soundscape

| Key | |
|---|---|
| `views` | `{ id: { label, group, position, yaw, pitch, state } }`, added to those in the scene file |
| `surface(name, record, instance, class)` | kinds of surfaces, see [engine.md](engine.md#surfaces-and-traits) |
| `shade(world)` | extra opening of the eye in dark parts of a garden: set `world.u.uLift`, return 0..1.5 |
| `underfoot(x, y, z)` | name of the floor for the sound of steps, or null |
| `glass.side` | GLSL condition for panes that show the third reflection picture |
| `water(world)` | `{ decl, reflect, uniforms }`: what stands in the water and is mirrored in it |
| `lightFix` | GLSL that corrects baked light at one spot. Last resort |
| `soundscape` | `soundscape({ tune, water, birds })` from `engine/ui/soundscape.js`, or an own function (`models/carolina-surf/sound.js`) |

## tour

`keyTrack({ length, path, states, unit, fov })`: a flight through a few points, `[second, x, y, z, looked-at x, y, z]`, x east, y north, z up. `fileTrack({ url })`: a recorded walk with doors that open on the way.

## page

| Key | Default | |
|---|---|---|
| `store` | `id` | name under which the browser keeps volume, look and quality |
| `modes` | walk, fly, bird's-eye | `[[mode, label], …]` in the order of the buttons |
| `states` | Before / After | `{ label, before, after }`; the switch appears when the scene has two states |
| `looks` | | `{ name: label }` for the menu |
| `tip` | | line shown at the start |
| `help` | general text | `{ touch: [[term, text], …], keys: [...] }` |
| `notes` | | paragraphs under the help |
| `app`, `walkWord` | | words used in hints |
| `autoQuality`, `autoDoors` | true, false | show these choices |
| `turn` | | mouse speed `[x, y]` in radians per pixel |
| `floors` | Ground floor… | names of the storeys |
| `plan` | none | floor plan: `{ x0, z0, scale, width, height, top }`, `scale` = pixels per metre |
| `slices`, `lift` | none | buttons of the dollhouse cut and of the elevator, `[[number, label], …]` |

Room list, room name, plan, elevator and slices appear only in models with rooms.

## Address options

`?view=` or `?room=`, `?pos=x,y,z,yaw,pitch`, `?mode=`, `?time=`, `?look=`, `?quality=`, `?state=after`, `?tour` or `?tour=30`, `?mute`, `?sources` (colours by origin of the data), `?inspect` (a click prints what is there), and for tests and stills `?nointro`, `?noui`, `?nostream`.
