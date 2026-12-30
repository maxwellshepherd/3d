# The engine

Plain ES modules on three.js, no build step. Units are metres and degrees; +Y is up, +X east, −Z north. Yaw 0 looks north, 90 looks west (counter-clockwise from above), as in three.js.

## Use a model from your own page

```html
<canvas id="c" style="width:100vw;height:100vh"></canvas>
<script type="importmap">
  {
    "imports": {
      "three": "../engine/vendor/three/three.module.js",
      "three/addons/": "../engine/vendor/addons/",
      "three-mesh-bvh": "../engine/vendor/three-mesh-bvh.js"
    }
  }
</script>
<script type="module">
  import model from '../models/hammel/model.js';
  import { attachControls } from '../engine/ui/controls.js';
  const world = await model.World.create({ canvas: document.querySelector('#c'), assets: model.assets }, model);
  addEventListener('resize', () => world.resize());
  attachControls(world);
  world.start();
</script>
```

Working examples: `models/hammel/examples/api.html` (states, own objects, time of day) and `models/carolina-surf/examples/shell-hunt.html` (a small game that uses rooms and events).

The full page with bar, panels, tour and sound is one call: `open(model)` from `engine/ui/page.js`.

### Options of `create(options, model)`

| Option | Default | |
|---|---|---|
| `canvas` or `renderer` | | where to draw |
| `assets` | `'assets/'` | folder with the model's files |
| `quality` | `'high'` | a key of the model's `quality` |
| `time`, `look`, `state` | first ones | `'day'`, `'natural'`, `'before'` |
| `adaptive` | `true` | trade sharpness for a steady frame rate |
| `climb`, `climbMax` | `false`, no limit | also go above the chosen quality while there is time to spare |
| `autoDoors` | `true` | doors open as one walks up to them (worlds with rooms) |
| `onProgress(share, label)` | | loading |

## What a world can do

### Every world

| Call | Does |
|---|---|
| `start()`, `stop()`, `frame(seconds)` | the loop; `frame(1/60)` advances by a fixed step, for films and tests |
| `teleport(place)` | go to a view, a room, or `{ position: [x,y,z], yaw, pitch }` |
| `setCamera({ position, yaw, pitch, roll, fov, shift })` | put the camera anywhere. `shift` moves the lens up (share of the picture height) and keeps walls upright |
| `setMode('walk' / 'fly' / 'orbit')` | way of moving |
| `look(dx,dy)`, `zoom(k)`, `pan(dx,dy)`, `jump()`, `stand()` | what the controls call |
| `input` `{x,y,z,run,crouch}`, `speed`, `player` | move the visitor yourself |
| `setTime(name)`, `setSun(azimuth, elevation)`, `setLook(name)` | light. `setTime` also takes a set of numbers like those in `model.times` |
| `exposureBias` | brightness factor; the page's slider sets `2 ** value` |
| `find({ name: /fan/ })`, `list()`, `object(name)` | objects with name, state, category, room, box |
| `interaction(x, y)` | what a click there would do: `{ action, label, run }` or null (0, 0 = middle of the picture) |
| `onUpdate(fn(dt, t))` | runs every frame; returns a function that removes it |
| `settle()` | finish everything that is still pending, before taking a still |
| `detail`, `resize()`, `streamFull()` | what is drawn now; after a change of size; load the full textures in the background |
| `dispose()` | end it and give the memory back |

Also there: `scene`, `camera`, `renderer`, `composer`, `collider` (a mesh with a bounding-volume tree, good for physics), `u` (uniforms shared by all shaders).

Events: `teleport`, `modechange`, `timechange`, `detail`, `lights`, `streaming`, `streamed`, `lightened`, `contextlost`; with states `statechange`, `statesettled`; in the garden `move`, `umbrella`, `fire`; with rooms `roomchange`, `door`, `elevator`, `elevatorpanel`, `screen`, `sit`, `stand`, `cutwait`, `cutchange`.

### Outdoors: `LayeredWorld`

`setState('before' / 'after', { instant })`, `getState()`, `toggleState()`; `setMover(name, on)` for umbrellas, covers, gates, screens; `setFire(i, on)`; `setLamps(0..1)`; `setCloud(0..1.6)`; `surface(x,y,z)`, the floor underfoot; `addObject(mesh)` puts your own mesh into the scene in the light of the place and returns a function that removes it.

### Indoors: `RoomsWorld` (has everything above too) and `HouseWorld` (has all of this table, but not the outdoor list)

| Call | Does |
|---|---|
| `rooms[id]`, `room`, `roomAt(vector)` | the plan, the room one is in, the room at a point |
| `setDoor(name, open)`, `doors` | open, close, or toggle a door |
| `callElevator(floor)`, `inElevator()` | elevator |
| `setRoomLights(id, 0..1)`, `toggleRoomLights(id)` | lamps of one room, with the light they throw |
| `setScreen(name, on, texture)` | show a film, canvas or picture on a TV |
| `pick(x, y)` | object under a point of the picture |
| `sit(seat)` | seats are in `rooms[id].seats` and `seats` |
| `setCutaway(floor / null)` | dollhouse view of one storey, in orbit mode |
| `extract(name)` | make a thing its own object, to move or hide it. Baked light and the shadow of its old place stay; for things that should move, use `dyn` in the kit |

Add lights, shadows and new kinds of material before `start()`. three.js builds every shader again when the number of lights changes, and the picture stands still for seconds. Switch a light off with `intensity = 0`, not with `visible`.

## How a world is put together

A world is a class made of parts. Each part is a file with one function that adds methods to a class:

```js
export const Doors = Base => class extends Base { _updateDoors(dt) { … } };
class RoomsWorld extends mix(LayeredWorld, Rooms, Doors, Mirrors, …) { … }
```

Later parts can call earlier ones with `super`. Methods with `_` in front are for parts, not for pages.

| Part | Gives | Hooks for others |
|---|---|---|
| `core/world.js` | renderer, camera, visitor, loop, building all shaders in advance | `_load()`, `_tick(dt)` |
| `core/settings.js` | adds up the `settings` of the classes and of the model; names what nothing reads | `static settings`, `static keys` |
| `core/shader.js` | `swap(text, find, put, …)`: replaces parts of three.js shaders and stops when one is missing. `sameText(key, shader)`: reports two texts under one program key | |
| `core/shapes.js` | `colliderMesh`, `joinShapes` | |
| `core/files.js` | `_fetch`, `_gz`, `_ktx`, sky pictures; each download is tried five times | |
| `core/move.js` | walking, flying, orbiting, collision | `_blockers(segment, radius)`, `_floor(player, height)`, `_jumped()` |
| `core/picture.js` | effects, sharpness steps | `_scenePass()`, `_extraEffects(list)`, `_busy()` |
| `features/scene.js` | reads `scene.json` | `_home(room)`: where a thing hangs in the scene |
| `features/states.js` | before / after | |
| `features/plants.js` | instanced plants with baked light, near and far versions | |
| `features/sun.js` | sun, sky dome, clouds, shadow maps, times of day | |
| `features/reflections.js`, `panes.js` | pictures of the garden for windows; a true mirror image in the largest pane | |
| `features/water.js`, `movers.js` | water; fans, gates, umbrellas, fires, lamps | |
| `features/rooms.js` | which room, what is visible from it | `_alsoOpen(set, start)`, `_cabRoom(place)` |
| `features/doors.js` | doors, elevator | `_castAgain()` |
| `features/room_probes.js`, `mirrors.js`, `floor_mirror.js` | reflections inside | `_probeLight(room)`, `_probeStrength(material)`, `_afterOutside()` |
| `features/cutaway.js`, `picking.js`, `screens.js` | dollhouse, clicking, TVs | `_cutAt(material)` |
| `features/seen.js` | leaves out what a precomputed table says cannot be seen (`HouseWorld`) | |
| `features/two_suns.js`, `pool.js`, `light/photo.js`, `photo_surface.js` | sun, pool, balance and surface rules of `HouseWorld` | `light` of the model |
| `scenery/coast.js` | sea, dunes, cottages, tree lines, land for the `scenery` function of a model | |
| `light/layers.js`, `rooms.js`, `surfaces.js` | how surfaces are lit | traits, see below |

### One frame of `LayeredWorld` / `RoomsWorld`

state dissolve → move → doors → `onUpdate` functions → camera → movers → plants near/far → shadows (only when something changed) → exposure → rooms: visibility, balance, one side of a probe, mirrors, floor mirror → one side of a garden probe → picture and effects.

### Add a part

1. Put it into `engine/features/<name>.js` when more than one model could use it, or into the model's folder when not.
2. Nothing about one place belongs into `engine/`: names, coordinates and special cases go into `models/<id>/`.
3. Compose it: `class MyWorld extends mix(RoomsWorld, Aquarium) {}` and name it as `World` in `model.js`. Try settings and rules first: both big models do without a class of their own.
4. Defaults go into `static settings = { … }` of the class; `this.set` then holds them together with those of the model. A top-level key of `model.js` that only this class reads is listed in `static keys`.
5. Everything a surface shader depends on must be in its traits or its `customProgramCacheKey`. Two different texts under one key end up sharing one program; the console says so. Change shader texts with `swap`, never with `replace`, which does nothing when three.js has changed.
6. Run the tests ([testing.md](testing.md)): a change to the engine is a change to every model.

### Surfaces and traits

`model.surface(name, record, instance, class)` returns what kind of thing a material is. Without it, `mats[].kind` from the scene file decides (`engine/light/surfaces.js` lists all traits). The traits become shader text, and the program key is a hash of them.

```js
surface(name, D, inst) {
  if (name === 'awning') return { cloth: true };                       // sun shines through
  if (/^leaf/.test(name)) return { veg: true, through: '.5' };
  if (name === 'parquet') return { floorMirror: true, colour: .8 };     // indoors: mirrors the room, keeps 80 % of the tint
  return surfaceOf(name, D);
}
```

## Finding out what something is

In the browser's console `world` is the running model. With `?inspect` in the address, a click on a surface prints object, room, material, its traits or rules, light map, shader and place; `inspect()` does the same for the middle of the picture. From code: `inspect(world, x, y)` in `engine/ui/inspect.js`. `world.set` shows the settings in force.

Misspelt or outdated names in `model.js` are reported in the console when the model opens.

## The two ways light is baked

| | Layers (`LayeredWorld`, `RoomsWorld`) | Two maps (`HouseWorld`) |
|---|---|---|
| Light maps per surface | open sky, bounced sun, lamps | daylight, lamps |
| Time of day | every time comes from one bake, by mixing the layers | the day map recoloured |
| Sun | live, one place | live, cross-fades between a place for indoors and one for outdoors |
| States before / after | yes | no |
| Rooms | balanced by a rule with few numbers | a target per room, and rules per material and room |
| For | most models, gardens, anything with a changing sun | houses that have to match photographs |
| Smallest example | `models/starter` | `models/hut` |

Both share rooms, doors, elevator, mirrors, dollhouse, page, sound core, tour and touch. More on the second: [house-world.md](house-world.md).
