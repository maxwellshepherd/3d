// Hut: the smallest HouseWorld, made with kit/ (source/scene.py). Copy it to begin a house that is matched to photographs: docs/house-world.md
import { HouseWorld } from '../../engine/worlds/house.js';
import { PHOTO_TIMES, PHOTO_LOOKS, PHOTO_QUALITY } from '../../engine/light/presets.js';
import { merge } from '../../engine/core/util.js';
import { land, ground, treeline, far } from '../../engine/scenery/coast.js';

const SUN = [160, 45]; // the sun the light was baked with
export default {
  id: 'hut',
  World: HouseWorld,
  assets: new URL('./assets/', import.meta.url).href,
  times: merge(PHOTO_TIMES, { day: { sunAt: { in: SUN, out: SUN } } }),
  looks: PHOTO_LOOKS,
  quality: PHOTO_QUALITY,
  light: {
    surfaces: [
      ['plaster', { is: 'wall' }],
      ['oak_floor', { is: 'floor' }],
      ['oak', { is: 'polished' }],
      ['linen', { is: 'cloth' }],
    ],
    shadow: { box: [-6, 6, -0.5, 3.2, -5, 6], center: [0, 1, 0], distance: 60, back: 25 },
  },
  scenery(world) {
    land(world, [-900, 900, -900, 900], -0.6, far(world, ground(0x6d7a48)));
    for (let i = 0; i < 4; i++) treeline(world, [[-420, 16, 5, 0x3c4a34, i + 1]]).rotation.y = (i * Math.PI) / 2;
  },
  settings: {
    orbit: { yaw: 25, pitch: -30, dist: 14, target: [0, 1, 0], min: 4, max: 60 },
    limits: { fall: -4 },
    probeOutside: [0, 1.5, 6],
    extent: 40,
  },
  page: { autoDoors: true, floors: ['Ground floor'], plan: { x0: -2.9, z0: -2.4, scale: 100, width: 580, height: 480, top: 20 } },
};
