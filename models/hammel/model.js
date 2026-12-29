// Hammel: a house by the water with a deck, before and after a new deck roof
import { smoothstep as S } from '../../engine/core/util.js';
import { LayeredWorld } from '../../engine/worlds/layered.js';
import { keyTrack } from '../../engine/ui/tour.js';
import { surface, lightFix } from './surfaces.js';
import { water } from './dock.js';

const FT = 0.3048,
  WATER_Y = -29 * FT;
/** feet on the drawing axes (x east, y north, z up from the patio) + compass direction (0 north, 90 east) + tilt */
const at = (x, y, z, az = 0, pitch = -4) => ({ position: [x * FT, z * FT, -y * FT], yaw: -az, pitch });
const VIEWS = {
  garden: { label: 'Garden', group: 'Outside', ...at(17, 52, -1.1, 222, 6) },
  lounge: { label: 'Deck: lounge', group: 'Deck', ...at(-12.5, 25.5, 8.95, 150, -9) },
  dining: { label: 'Deck: dining side', group: 'Deck', ...at(-2.6, 13.6, 8.95, 318, -7) },
  skylights: { label: 'Below the skylights', group: 'Deck', state: 'after', ...at(-12.5, 21.5, 8.95, 9, 24) },
  upper: { label: 'Upper deck', group: 'Deck', ...at(-22.4, 24.5, 19.45, 62, -14) },
  patio: { label: 'Patio', group: 'Garden', ...at(1.6, 44.5, 0, 312, -3) },
  firepit: { label: 'Fire pit', group: 'Garden', ...at(-10.5, 55.5, 0, 48, -6) },
  pavilion: { label: 'Pavilion', group: 'Garden', ...at(-1, 80, -0.6, 205, 1) },
  bay: { label: 'By the fence', group: 'Garden', ...at(19, 30, -1.7, 92, -4) },
  dock: { label: 'Dock', group: 'Shore', ...at(196, 7.3, -20.95, 268, 6) },
  entrance: { label: 'Motor court', group: 'Street side', ...at(-86, 74, 8.2, 158, 2) },
  frontdoor: { label: 'Front door', group: 'Street side', ...at(-70, 52, 7.1, 110, 4) },
};
/** light by time of day: docs/model-settings.md */
const TIMES = {
  sunrise: {
    label: 'Sunrise',
    sky: [0, 1, 0],
    rise: 1,
    sun: [72, 7],
    sunCol: [1, 0.66, 0.34],
    sunI: 4.0,
    skyL: [0.88, 0.85, 0.96],
    bounceL: [0.42, 0.27, 0.15],
    lamp: 0.55,
    lampGain: 1.6,
    glow: 0.5,
    exp: 1.12,
    haze: [0.6, 0.53, 0.52],
    fog: 1.5e-4,
    amb: [0.24, 0.24, 0.28],
    water: [0.42, 0.47, 0.54],
    veg: [0.36, 0.36, 0.38],
    vegK: [0.9, 0.6, -1.2, 0.8],
  },
  day: {
    label: 'Day',
    sky: [1, 0, 0],
    rise: 0,
    sun: [109, 53],
    sunCol: [1, 0.94, 0.84],
    sunI: 4.2,
    skyL: [1.69, 1.67, 1.64],
    bounceL: [1.8, 1.72, 1.58],
    lamp: 0,
    glow: 0.12,
    exp: 1.1,
    haze: [0.4, 0.5, 0.66],
    fog: 1.05e-4,
    amb: [0.36, 0.42, 0.52],
    water: [1, 1, 1],
    veg: [0.36, 0.37, 0.318],
    vegK: [0.66, 0.3, -1.2, 1],
  },
  sunset: {
    label: 'Sunset',
    sky: [0, 1, 0],
    rise: 0.55,
    sun: [284, 5.5],
    sunCol: [1, 0.54, 0.27],
    sunI: 1.8,
    skyL: [1.16, 1.02, 1.14],
    bounceL: [0.46, 0.28, 0.17],
    lamp: 0.75,
    lampGain: 1.8,
    glow: 0.7,
    exp: 2.0,
    haze: [0.58, 0.48, 0.47],
    fog: 1.6e-4,
    amb: [0.24, 0.21, 0.27],
    water: [0.46, 0.46, 0.52],
    veg: [0.34, 0.33, 0.36],
    vegK: [1.1, 0.6, -1.2, 0.8],
  },
  night: {
    label: 'Night',
    sky: [0, 0, 1],
    rise: 0,
    sun: [150, 38],
    sunCol: [0.8, 0.86, 1],
    sunI: 0.05,
    skyL: [0.06, 0.052, 0.046],
    bounceL: [0.03, 0.03, 0.034],
    lamp: 1,
    lampGain: 7,
    glow: 1,
    exp: 2.3,
    haze: [0.032, 0.035, 0.041],
    fog: 2.0e-4,
    amb: [0.021, 0.022, 0.026],
    water: [0.05, 0.06, 0.085],
    veg: [0.24, 0.23, 0.21],
    vegK: [1, 0, -1.2, 1],
  },
};
const LOOKS = { natural: { film: 0.85, contrast: 1.0, exp: 1, sat: 1.04 }, classic: { film: 0, contrast: 1, exp: 1.12, sat: 1.05 } };
const QUALITY = {
  low: { shadow: 2048, farShadow: 1024, ratio: 1.5, msaa: 4, bloom: false, probe: 256, aniso: 4, full: false, lod: 0.55 },
  medium: { shadow: 4096, farShadow: 2048, ratio: 1.25, msaa: 4, bloom: true, ao: 0.5, probe: 256, aniso: 8, full: false, lod: 0.8 },
  high: {
    shadow: 8192,
    farShadow: 4096,
    ratio: 2,
    min: 1,
    msaa: 4,
    bloom: true,
    ao: 0.5,
    probe: 1024,
    mirror: 0.46,
    aniso: 16,
    full: true,
    lod: 0.7,
  },
};
const TOUR = {
  length: 91,
  states: [
    [0, 'before'],
    [5, 'after'],
    [23.5, 'before'],
    [31, 'after'],
    [52, 'before'],
    [58, 'after'],
    [76, 'before'],
    [82, 'after'],
    [88.8, 'before'],
  ],
  path: [
    [0, 27.2, 48.5, 13, -9, 16, 11],
    [2.9, 37.3, 27.7, 14, -9, 16, 11],
    [5.7, 40.2, 6.1, 20, -9, 16, 11],
    [8.6, 37.5, -18.3, 34, -10, 16, 11],
    [11.4, 21, -38.7, 51, -11, 16, 11],
    [14.2, -10, -43, 62, -11, 17, 11],
    [16.4, -38.1, -29.9, 65, -12, 17, 11],
    [18.6, -55.3, -6.1, 66, -13, 17, 11],
    [20.8, -59.2, 23.7, 65, -13, 17, 11],
    [23, -49.4, 50.5, 56, -12, 17, 11],
    [25.2, -27, 67.3, 40, -11, 17, 11],
    [28.1, -0.8, 67.2, 26, -9, 17, 11],
    [30.9, 17, 52.2, 16.5, -8, 16.5, 12],
    [33.8, 24, 25, 14.8, -9, 16, 13],
    [36.4, 11, 17.4, 14.4, -15, 16, 13.8],
    [38.8, 1, 15.2, 14.1, -20, 17.5, 14.2],
    [41.4, -6, 13.2, 14, -19, 23, 15],
    [44.2, -10, 10.6, 14, -12, 27, 15.2],
    [47, -12, 13, 14, -1, 28, 14],
    [49.8, -12.6, 17.5, 14, 6, 21, 11.8],
    [52.6, -13.2, 21, 14, 2, 8, 12],
    [55.4, -12.6, 22.6, 14, -10, 4, 13],
    [58.2, -9.6, 19.5, 14, -21, 10, 13.6],
    [61, -4.8, 15.8, 14, -21, 15, 13.6],
    [63.6, 3.4, 15, 14, -19, 16.5, 13.4],
    [66, 13.5, 18, 15.2, -14, 17, 12.6],
    [68.6, 23, 26, 21, -10, 17, 12],
    [71.4, 24, 39, 31, -10, 17, 12],
    [74.2, 14, 50, 40, -10, 17, 12],
    [77, 0, 52, 45, -10, 17, 12],
    [79.8, -6, 44, 47, -10, 16, 13],
    [82.6, 4, 38, 43, -9, 16, 13],
    [85.4, 16, 40, 33, -9, 16, 12],
    [88.2, 25, 45, 21, -9, 16, 11],
  ],
};

/** the eye opens up on the shaded south and west sides: returns how much, sets uLift (light in dark corners) */
function shade(world) {
  const c = world.camera.position,
    e = world.camera.matrixWorld.elements;
  world.u.uLift.value = 0;
  if (world.mode === 'orbit') return 0;
  const r =
    Math.max(S(c.z, -0.3, 1.2), S(-c.x, 15.4, 16.6) * S(c.z, -6.2, -4.6)) *
    S(-c.z, -8.4, -7.2) *
    S(-c.x, -4, -1) *
    S(c.x, -31, -28) *
    (1 - S(c.y, 4.6, 6.5));
  if (!r || !world.preset.sky[0]) {
    world.u.uLift.value = 0.9 * r * world.u.uDusk.value;
    return 0;
  }
  world.u.uLift.value = 2.1 * Math.sqrt(Math.max(0, r));
  const w = S(-c.x, 8, 13),
    a = S(world._towardSun(), -0.25 * w, 0.32),
    t = S(-e[10], 0.3, 0.62) * S(c.z, 1.8, 2.9);
  return r * (0.07 + 0.15 * w + a * (0.85 + 0.4 * S(-c.x, 15.4, 17)) + t * (1.05 - 0.55 * a));
}

export default {
  id: 'hammel',
  World: LayeredWorld,
  assets: new URL('./assets/', import.meta.url).href,
  views: VIEWS,
  times: TIMES,
  looks: LOOKS,
  quality: QUALITY,
  surface,
  lightFix,
  water,
  shade,
  /** the deck boards sound of wood */
  underfoot: (x, y) => (y > 1.7 && x > -13 ? 'deck' : null),
  /** panes on the south side show the picture taken on the south lawn */
  glass: { side: 'vP.x<-4.6&&vP.z>-5.8&&vP.x>-32.&&(Nf.z>.5||Nf.x<-.5||vP.z>-.2)' },
  settings: {
    start: 'garden',
    roam: 'fly',
    orbit: { yaw: 62, pitch: -27, dist: 48, target: [-11 * FT, 11 * FT, -17 * FT], min: 7, max: 260, top: -0.04 }, // the middle of the deck
    limits: { fly: [-95, 150, WATER_Y + 0.4, 90, -90, 80], pan: [-70, 75, -70, 60], fall: WATER_Y - 3 },
    speed: { flyFast: 18 },
    picture: { ao: 0.8, aoRadius: 0.3, glow: 0.06, glowRadius: 0.5, glowFrom: 1.7, glowHalf: true, shadows: 1.17 },
    shadow: {
      near: [-31, 12.5, -2, 11, -34, 10],
      far: [-105, 76, -10, 14, -92, 88],
      spots: {
        dock: {
          box: [35, 84, -9.5, 2.5, -13, 9],
          when: (c, on) => c.x > (on ? 35.5 : 38) && c.y < (on ? 2 : 1.5) && Math.abs(c.z) < (on ? 15 : 14),
        },
      },
    },
    reflect: { near: [-3.4, 4.3, -5.2], far: [6.2, 3.4, -9], side: [-12.5, 3.6, 4.3] },
    mirror: { material: 'winglass' },
    water: { material: /^su_water/ },
    plants: { merge: /^su_(fh|ston|pale|wets|clump)/, sod: /^turf_/ },
  },
  tour: keyTrack({ ...TOUR, unit: FT }),
  page: {
    store: 'dk',
    modes: [
      ['fly', 'Fly'],
      ['walk', 'Walk'],
      ['orbit', "Bird's-eye"],
    ],
    states: { label: 'Deck roof', before: 'Before', after: 'After' },
    looks: { natural: 'Natural (fuller shadows)', classic: 'Classic (brighter)' },
    tip: 'Click to look around, W A S D to fly, Space up, Shift down, B for Before / After',
    app: 'the page',
    aria: '3D view of the house and garden',
    help: {
      touch: [
        ['Left thumb', 'Touch and drag to fly where you look, or to walk. Push further out to go faster'],
        ['Right thumb', 'Drag to look around'],
        ['Before / After', 'Shows the house without and with the planned deck roof'],
        ['Up and down buttons', 'Higher and lower when flying. When walking: jump, and crouch (tap again to stand)'],
        ['Tap', 'Fans, lamps, fire, umbrellas, screens'],
        ['Full screen', 'The corner arrows at the top. On an iPhone: Share, Add to Home Screen, and open it from there'],
        ["Bird's-eye", 'Drag to circle the deck, pinch to zoom'],
      ],
      keys: [
        ['B', 'Switch between Before and After'],
        ['Click the view', 'Look around with the mouse (T or Esc releases it)'],
        ['W A S D / arrows', 'Fly where you look, or walk. Ctrl goes faster: tap it and keep going (double-tapping W works too)'],
        ['Space / Shift', 'Up and down. When walking: jump and crouch'],
        ['F', 'Switch between flying and walking'],
        ['E or click', 'Fans, lamps, fire, umbrellas, screens'],
        ['L', 'Lamps on or off'],
        ["Bird's-eye", 'Drag to circle the deck, right-drag to pan, wheel to zoom'],
      ],
    },
    notes: ['The After view is a visualisation made from the permit drawings. It is not a construction document.'],
  },
};
