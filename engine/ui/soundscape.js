import { clamp } from './audio.js';
const rnd = (a, b) => a + Math.random() * (b - a);

/** crackling fire, made from short bursts of noise */
export function fireNoise(ctx) {
  const r = ctx.sampleRate,
    b = ctx.createBuffer(1, r * 7, r),
    d = b.getChannelData(0);
  let y = 0;
  for (let i = 0; i < d.length; i++) {
    y += (Math.random() * 2 - 1 - y) * 0.05;
    d[i] = y * 0.5;
  }
  for (let k = 0; k < 60; k++) {
    const at = (Math.random() * (d.length - r * 0.03)) | 0,
      a = rnd(0.05, 0.6) ** 2,
      t = rnd(0.0008, 0.005) * r;
    for (let i = 0; i < t * 6; i++) d[at + i] += (Math.random() * 2 - 1) * a * Math.exp(-i / t);
  }
  for (let i = 0; i < 2000; i++) {
    const k = i / 2000;
    d[i] = d[i] * k + d[d.length - 2000 + i] * (1 - k);
  }
  return { buffer: b, length: 7 - 2000 / r };
}
/** set of recordings, loudness, low-pass in Hz (and when running) for each kind of floor */
export const STEPS = {
  hard: ['hard', 1, 5500, 12000],
  carpet: ['carpet', 0.75, 5500, 12000],
  tile: ['tile', 0.7, 5500, 12000],
  deck: ['deck', 1, 5500],
  stone: ['stone', 0.85, 5500],
  gravel: ['sand', 0.8, 7000],
  sand: ['sand', 0.8, 5500, 12000],
  grass: ['sand', 0.42, 2300],
};
/** plain gains at the default volume */
export const TUNE = {
  sea: 0.17,
  wind: 0.075,
  crickets: 0.085,
  gull: 0.05,
  tub: 0.16,
  fire: 0.05,
  air: 0.04,
  step: 0.085,
  door: 0.1,
  slide: 0.085,
  ding: 0.05,
  lift: 0.16,
  /** outdoor sounds as heard inside with everything shut: low-pass in Hz and gain, without and with windows in the room */ shutHz: 340,
  shutGain: 0.3,
  windowHz: 480,
  windowGain: 0.42,
  /** seconds to ease between inside and outside */ ease: 0.38,
};
/**
 * The usual soundscape: wind, insects at night, water at the shore when there is one, a gull now and then by day, hot tub, fires, quiet air in rooms.
 * soundscape({ tune: {...}, water: false, birds: false }) for other levels; a model can also bring its own function (models/carolina-surf/sound.js).
 */
export const soundscape =
  ({ tune = {}, water = true, birds = true } = {}) =>
  world => {
    const T = { ...TUNE, ...tune },
      NIGHT = { day: 0, sunrise: 0.25, sunset: 0.6, night: 1 },
      RANGE = { sea1: [0.3, 0.9, 6, 12], sea3: [0.5, 1.05, 7, 14], wind: [0.3, 1.2, 4, 10] },
      size = o => o.box.min.distanceTo(o.box.max),
      big = world.find({ name: /tub/i }).sort((a, b) => size(b) - size(a))[0],
      tub = big && { x: (big.box.min.x + big.box.max.x) / 2, y: big.box.max.y, z: (big.box.min.z + big.box.max.z) / 2 };
    const sea = water && world.shoreAt?.(0) != null;
    let gull = rnd(20, 50);
    return {
      tune: T,
      steps: STEPS,
      surface: (x, y, z) => world.surface(x, y, z),
      loops: {
        sea3: { hz: 5200 },
        wind: { hz: 5000 },
        sea1: { hz: 4200 },
        tub: { hz: 9000 },
        crickets: { hz: 9000 },
        fire: { hz: 5200, make: fireNoise },
        air: { to: 'out', pan: false },
      },
      first: ['fire', ...(sea ? ['sea3'] : []), 'wind', ...(sea ? ['sea1'] : []), ...(tub ? ['tub'] : []), ...(world.rooms ? ['air'] : [])],
      orbitGain: 0.6,
      ambience(K, { dt, x, y, z, cos, sin, orbit, room, open }) {
        K.drift(dt, RANGE);
        const { swell } = K,
          night = NIGHT[world.time] ?? 0,
          set = (n, v, side, tc = 1.5) => {
            const l = K.loops[n];
            if (!l?.g) return;
            K.level(l, v, tc);
            K.pan(l.p, clamp(side, -1, 1), 0.12);
          },
          spot = (n, s, g, far) => {
            const dx = s.x - x,
              dz = s.z - z,
              l = Math.hypot(dx, dz, s.y - y);
            set(n, l > far ? 0 : ((g * 1.5) / (1.5 + l)) * (1 - (l / far) ** 2), l < 0.3 ? 0 : ((dx * cos - dz * sin) / l) * 0.7, 0.25);
          };
        if (sea) {
          const near = 14 / (14 + Math.max(2, world.shoreAt(z) - (orbit ? 0 : x)));
          set('sea3', T.sea * swell.sea3 * (0.35 + near), 0.5 * cos);
          set('sea1', T.sea * swell.sea1 * 1.3 * near, 0.4 * cos);
        }
        set('wind', T.wind * swell.wind * (y > 4 ? 1.25 : 1), 0);
        if (night > 0) {
          K.loop('crickets');
          set('crickets', T.crickets * night, -0.35 * cos);
        } else set('crickets', 0, 0);
        if (tub) spot('tub', tub, T.tub, 12);
        const f = (world.flames || [])
          .filter(f => f.on)
          .map(f => ({ x: f.pos[0], y: f.pos[1], z: f.pos[2] }))
          .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
        if (f) spot('fire', f, T.fire * 3, 10);
        else set('fire', 0, 0, 0.3);
        if (world.rooms) set('air', room ? T.air * (1 - 0.5 * open) : 0, 0, 0.6);
        if (birds && (gull -= dt) < 0) {
          gull = rnd(35, 110);
          if (night < 0.5) K.shot('gull', T.gull * rnd(0.3, 0.9) * (orbit ? 0.6 : 1), rnd(-0.8, 0.8), rnd(0.95, 1.04), rnd(2200, 4000), false);
        }
      },
    };
  };
export const garden = soundscape();
