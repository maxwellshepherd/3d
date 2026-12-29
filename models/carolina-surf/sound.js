// What one hears around this house: breakers in the east, wind, insects at night, a gull or a car now and then, the pool and the hot tubs, and inside the quiet air conditioning and the refrigerators
import { clamp, mix, rnd } from '../../engine/ui/audio.js';

/** plain gains at the default volume; the loops are all recorded at -26 LUFS */
const TUNE = {
    sea: 0.4,
    wind: 0.13,
    crickets: 0.11,
    gull: 0.1,
    car: 0.13,
    air: 0.062,
    fridge: 0.12,
    lift: 0.16,
    pool: 0.13,
    tub: 0.22,
    step: 0.115,
    door: 0.1,
    slide: 0.085,
    ding: 0.05,
    /** x of the breaking waves, x of the road (metres) */ shore: 113,
    road: -26,
    shutHz: 340,
    shutGain: 0.3,
    windowHz: 480,
    windowGain: 0.42,
    ease: 0.38,
  },
  NIGHT = { day: 0, sunrise: 0.7, sunset: 0.3, night: 1 },
  RANGE = { sea1: [0.5, 1.15, 5, 11], sea2: [0.15, 1.1, 6, 15], sea3: [0.6, 1.05, 7, 13], wind: [0.35, 1.2, 4, 10] };
export const sound = house => {
  const T = TUNE,
    place = (name, x, y, z) => {
      const b = house.object(name)?.box;
      return b && b.max.x > b.min.x
        ? {
            x: (b.min.x + b.max.x) / 2,
            y: (b.min.y + b.max.y) / 2,
            z: (b.min.z + b.max.z) / 2,
            rx: (b.max.x - b.min.x) / 2,
            rz: (b.max.z - b.min.z) / 2,
          }
        : { x, y, z, rx: 0.5, rz: 0.5 };
    };
  let gullT = rnd(12, 40),
    carT = rnd(20, 70),
    airT = rnd(150, 400),
    airOn = 1;
  return {
    tune: T,
    codes: [null, 'hard', 'carpet', 'tile', 'deck', 'stone', 'sand'],
    floors: house.assets + 'surfaces.json',
    surface: (x, y) => (house.room ? 'hard' : x > 57 ? (y > 2 && x < 75 ? 'deck' : 'sand') : y > -0.45 && x > -5 ? 'deck' : 'stone'),
    steps: {
      hard: ['hard', 1, 5500, 12000],
      carpet: ['carpet', 0.75, 5500, 12000],
      tile: ['tile', 0.7, 5500, 12000],
      deck: ['deck', 1.05, 5500, 12000],
      stone: ['stone', 0.9, 5500, 12000],
      sand: ['sand', 0.8, 5500, 12000],
    },
    loops: {
      sea1: { to: 'sea', pan: false },
      sea2: { to: 'sea', pan: false },
      sea3: { to: 'sea', pan: false },
      wind: { pan: false },
      air: { to: 'out', pan: false },
      fridge: { to: 'out' },
      lift: { to: 'out' },
    },
    first: ['sea3', 'air', 'sea1', 'wind', 'sea2'],
    spots: {
      fridge: [place('GT_refrigerators', 14.8, 7, -2.6), place('FR_fridge', 27.3, 3.9, -3.2)],
      tub: [place('hottub1_water', 43.6, 0.4, -8), place('hottub2', 52.3, 0, -6.4)],
      pool: [place('pool_water', 44.4, -0.8, -2.2)],
    },
    orbitFrom: [40, 12, -4],
    orbitGain: 0.5,
    ambience(K, { dt, x, y, cos, orbit, room, open }) {
      K.drift(dt, RANGE);
      const { swell } = K,
        out = !room;
      const d = Math.max(4, T.shore - x),
        lee = clamp((32 - x) / 34),
        dune = x > 34 && x < 62 ? clamp((2.6 - y) / 2.2) : 0,
        far = clamp((d - 15) / 90);
      K.ease(
        K.graph.sea.gain,
        T.sea * Math.min(1.45, (1.825 / (1 + Math.hypot(d, y * 0.5) / 40)) ** 1.2) * mix(1, 0.42, lee) * mix(1, 0.75, dune),
        0.2
      );
      K.ease(K.graph.seaLow.frequency, (1300 + 9000 * Math.exp(-d / 55)) * mix(1, 0.6, lee) * mix(1, 0.7, dune), 0.2);
      K.pan(K.graph.seaPan, cos * 0.55 * clamp(d / 40), 0.1);
      K.level(K.loop('sea1'), swell.sea1 * mix(0.62, 0.4, far), 2.6);
      K.level(K.loop('sea2'), swell.sea2 * mix(0.62, 0.3, far), 2.2);
      K.level(K.loop('sea3'), swell.sea3 * mix(0.4, 0.62, far), 3);
      K.level(K.loop('wind'), T.wind * swell.wind * (x > 60 ? 1.25 : x > 33 ? 1 : 0.7) * (y > 5 ? 1.25 : 1), 1.8);
      const night = NIGHT[house.time] ?? 0,
        land = clamp((62 - x) / 80, 0, 1);
      if (night) {
        const l = K.loop('crickets');
        K.level(l, T.crickets * night * (0.08 + 0.92 * land ** 1.6), 1.2);
        if (l.p) K.pan(l.p, -cos * 0.4, 0.1);
      } else if (K.loops.crickets) K.level(K.loops.crickets, 0, 1.5);
      if ((gullT -= dt) < 0) {
        gullT = rnd(28, 95);
        if (house.time !== 'night')
          K.shot('gull', T.gull * rnd(0.25, 0.8) * (orbit ? 0.5 : 1), rnd(-0.8, 0.8), rnd(0.95, 1.04), rnd(2200, 4200), false);
      }
      if ((carT -= dt) < 0) {
        carT = rnd(50, 170);
        if (!orbit && x < 34) {
          const s = Math.random() < 0.5 ? -1 : 1,
            v = K.shot('car', ((T.car * 14) / (14 + Math.abs(x - T.road))) * rnd(0.6, 1), s * 0.7, rnd(0.92, 1.1), 1100, false);
          v?.pan?.setTargetAtTime(-s * 0.7, K.ctx.currentTime + 4, 2.2);
        }
      }
      // indoors
      if ((airT -= dt) < 0) {
        airOn = airOn === 1 ? 0.35 : 1;
        airT = airOn === 1 ? rnd(200, 420) : rnd(70, 160);
      }
      const shut = out ? 0 : 1 - 0.5 * open;
      K.level(K.loop('air'), T.air * airOn * shut * (room?.kind === 'closet' ? 0.5 : 1), out ? 0.4 : airOn === 1 ? 0.7 : 1.4);
      K.spot('fridge', out || orbit ? 0 : T.fridge * (house.room === 'GT' || house.room === 'FR' ? 1 : 0.3), 1.1, 9, 2);
      K.spot('tub', orbit ? 0 : T.tub, 1.6, 16);
      K.spot('pool', orbit ? 0 : T.pool, 2.5, 18);
    },
  };
};
