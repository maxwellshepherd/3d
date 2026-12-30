// Starter: a garden studio made with kit/ (source/scene.py). Copy this folder to begin a model of your own. All settings: docs/model-settings.md
import { RoomsWorld } from '../../engine/worlds/rooms.js';
import { TIMES, LOOKS, QUALITY } from '../../engine/light/presets.js';
import { merge } from '../../engine/core/util.js';
import { keyTrack } from '../../engine/ui/tour.js';

export default {
  id: 'starter',
  World: RoomsWorld,
  assets: new URL('./assets/', import.meta.url).href,
  times: merge(TIMES, { day: { sun: [152, 47] } }), // the sun the light was baked with
  looks: LOOKS,
  quality: QUALITY,
  settings: {
    orbit: { yaw: 28, pitch: -30, dist: 26, target: [-0.8, 0.4, 3], min: 5, max: 90, top: -0.06 },
    limits: { fly: [-60, 60, -0.1, 40, -60, 60], pan: [-14, 14, -14, 18], fall: -4 },
    shadow: { near: [-10, 10, -1.2, 7.5, -10, 15], far: [-70, 70, -4, 14, -70, 70] },
    reflect: { near: [-2.5, 1.45, 5.2], far: [0.5, 1.4, 10.5] },
    mirror: { material: 'glass', radius: 12 },
    water: { still: { color: [0.05, 0.075, 0.06], clear: 0.55 } },
    plants: { sod: /^turf$/ },
    probeOutside: [0.5, 1.4, 9],
  },
  /** a flight round the garden: [second, camera x, y, z, looked-at x, y, z] in the axes of scene.py, first today, then the planned garden */
  tour: keyTrack({
    length: 64,
    states: [
      [0, 'before'],
      [30, 'after'],
    ],
    path: [
      [0, 5.8, -13.0, 1.7, -1.5, -2.5, 0.9],
      [8, -0.4, -13.6, 2.2, -0.8, -3.0, 0.8],
      [15, -7.4, -9.4, 1.5, -2.6, -3.6, 0.7],
      [22, -1.9, -7.2, 1.5, -2.9, -1.5, 1.0],
      [29, 1.6, -5.6, 1.7, -3.6, -4.2, 0.9],
      [36, 2.6, -7.6, 2.3, -3.6, -4.6, 1.2],
      [44, -5.6, -9.2, 3.4, -1.6, -4.0, 0.9],
      [52, -4.4, -14.2, 4.6, 0.6, -3.0, 0.6],
      [59, 3.8, -14.4, 3.2, 0.8, -3.0, 0.6],
    ],
    unit: 1,
  }),
  page: {
    states: { label: 'Garden', before: 'Today', after: 'Planned' },
    autoDoors: true,
    slices: null,
    floors: ['Ground floor'],
    plan: { x0: -5.6, z0: -3.6, scale: 60, width: 672, height: 432, top: 20 },
    notes: ['The studio does not exist. It shows what the kit can build; everything in it is computed, no photo or bought model is used.'],
  },
};
