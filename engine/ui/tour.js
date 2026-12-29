import { D2R } from '../core/util.js';
/**
 * Guided tour: the camera rides along a path and starts over at the end.
 *   const tour = attachTour(world, controls, track, { onChange: active => {} });
 *   await tour.start();  tour.stop();  tour.toggle();  tour.active;  tour.time = 57;  tour.length;  tour.chapters   // [[seconds, label], …]
 * It ends by itself when the visitor presses a movement key or Esc, clicks or touches the picture, picks a place or another mode, and leaves the visitor at that spot.
 * track is one of the two below: keyTrack({ length, path, states }) for a path given by a few points, or fileTrack({ url }) for a recorded one with doors.
 */
const KEYS = /^(Key[WASDQFET]|Arrow(Up|Down|Left|Right)|Space|Escape|Shift(Left|Right)|Control(Left|Right))$/;
export function attachTour(world, controls, track, { onChange = () => {} } = {}) {
  const canvas = world.renderer.domElement,
    ac = new AbortController(),
    on = (t, e, f, o = {}) => t.addEventListener(e, f, { signal: ac.signal, ...o }),
    R = track(world);
  let awake = null,
    busy = false,
    wanted = false,
    ready = !R.load;
  const lock = () =>
    navigator.wakeLock
      ?.request('screen')
      .then(l => {
        if (T.active) awake = l;
        else l.release();
      })
      .catch(() => {});
  const T = {
    active: false,
    time: 0,
    length: R.length || 0,
    chapters: R.chapters || [],
    track: R,
    async start(time = 0) {
      if (T.active) return;
      wanted = true;
      if (!ready) {
        await R.load();
        ready = true;
        T.length = R.length;
        T.chapters = R.chapters || [];
      }
      if (!wanted || T.active) return;
      world.stand();
      controls.unlock();
      controls.enabled = false;
      T.time = time;
      T.active = world.onRails = busy = true;
      R.begin(time);
      busy = false;
      onChange(true);
      lock();
    },
    stop() {
      wanted = false;
      if (!T.active) return;
      const leave = R.leave(T.time);
      end();
      leave?.();
    },
    toggle() {
      return T.active || wanted ? T.stop() : T.start();
    },
    dispose() {
      T.stop();
      ac.abort();
      off();
    },
  };
  function end() {
    T.active = world.onRails = wanted = false;
    R.end?.();
    controls.enabled = true;
    awake?.release().catch(() => {});
    awake = null;
    onChange(false);
  }
  const off = world.onUpdate(dt => {
    if (!T.active) return;
    T.time = (T.time + dt) % T.length;
    R.at(T.time);
  });
  on(world, 'teleport', () => {
    if (T.active && !busy) {
      end();
      R.teleported?.();
    }
  });
  on(world, 'modechange', () => {
    if (T.active && !busy && world.mode !== 'fly') end();
  });
  on(
    window,
    'keydown',
    e => {
      if (
        T.active &&
        KEYS.test(e.code) &&
        !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) &&
        !(e.target.tagName === 'BUTTON' && e.code === 'Space')
      ) {
        T.stop();
        if (e.code === 'KeyF') e.stopImmediatePropagation();
      }
    },
    { capture: true }
  ); // the same key press already walks
  on(
    window,
    'pointerdown',
    e => {
      if (T.active && e.target === canvas) {
        e.preventDefault();
        e.stopImmediatePropagation();
        T.stop();
      }
    },
    { capture: true }
  ); // this touch only ends the tour
  on(document, 'visibilitychange', () => {
    if (T.active && !document.hidden) lock();
  });
  return T;
}

/**
 * A flight through a few points. path: [[second, camera x, y, z, looked-at x, y, z], …], drawing axes (x east, y north, z up); unit: metres per number (feet: .3048).
 * states: [[second, 'before' | 'after'], …] switches the state on the way. The last point leads back to the first.
 */
export const keyTrack =
  ({ path: K, length: L, states = [], unit = 1, fov = 64 }) =>
  world => {
    const n = K.length,
      at = new Float64Array(6);
    let last = 0;
    /** closed cubic Hermite spline through the points at their times */
    const T0 = i => K[((i % n) + n) % n][0] + Math.floor(i / n) * L,
      P = (i, k) => K[((i % n) + n) % n][k + 1],
      slope = (i, k) => {
        const a = (P(i, k) - P(i - 1, k)) / (T0(i) - T0(i - 1)),
          b = (P(i + 1, k) - P(i, k)) / (T0(i + 1) - T0(i)),
          ha = T0(i) - T0(i - 1),
          hb = T0(i + 1) - T0(i);
        return (a * hb + b * ha) / (ha + hb);
      };
    function sample(t, o = at) {
      let i = 0;
      while (i < n - 1 && K[i + 1][0] <= t) i++;
      const h = T0(i + 1) - T0(i),
        u = (t - T0(i)) / h,
        u2 = u * u,
        u3 = u2 * u;
      for (let k = 0; k < 6; k++)
        o[k] =
          (2 * u3 - 3 * u2 + 1) * P(i, k) + (u3 - 2 * u2 + u) * h * slope(i, k) + (3 * u2 - 2 * u3) * P(i + 1, k) + (u3 - u2) * h * slope(i + 1, k);
      return o;
    }
    const stateAt = t => {
      let s = states.at(-1)?.[1];
      for (const [a, v] of states) if (t >= a) s = v;
      return s;
    };
    function put(t) {
      const [x, y, z, a, b, c] = sample(t),
        p = world.player,
        dx = a - x,
        dy = b - y,
        dz = c - z;
      p.pos.set(x * unit, z * unit, -y * unit);
      p.vel.set(0, 0, 0);
      p.yaw = Math.atan2(-dx, dy);
      p.pitch = Math.atan2(dz, Math.hypot(dx, dy));
    }
    return {
      length: L,
      sample,
      stateAt,
      begin(t) {
        last = t;
        world.setMode('fly');
        world.fov = fov;
        world._roll = 0;
        world._slide = null;
        put(t);
        if (states.length) world.setState(stateAt(t));
      },
      at(t) {
        put(t);
        const s = stateAt(t);
        if (s !== stateAt(last)) world.setState(s);
        last = t;
      },
      end() {
        world.fov = 68;
      },
      /** the visitor flies on from here, or stands on the ground below if walking was chosen before */
      leave() {
        const p = world.player,
          z = p.pos.y;
        return () => {
          if (world.roam === 'fly') return;
          const g = world._ground(p.pos.x, z + 0.3, p.pos.z);
          if (z - g < 3.2) {
            world.setMode('walk');
            p.pos.y = g;
            p.eyeY = z;
            world._unstick();
          }
        };
      },
    };
  };

/** A recorded walk (tour.json: samples at a fixed rate, stretches in the air, doors to open, chapters). hover(player): true where a visitor who stops in the air should still come down */
export const fileTrack =
  ({ url, down = () => false }) =>
  world => {
    const at = [0, 0, 0, 0, 0];
    let K = null,
      want = [];
    /** uniform cubic B-spline through the samples: position, turning and tilting all start and stop softly. The last sample is the first one again, whole turns apart */
    function put(t) {
      const u = t * K.hz,
        i = Math.floor(u),
        f = u - i,
        m = K.n - 1,
        w = [(1 - f) ** 3 / 6, (3 * f ** 3 - 6 * f * f + 4) / 6, (-3 * f ** 3 + 3 * f * f + 3 * f + 1) / 6, f ** 3 / 6];
      for (let k = 0; k < 5; k++) {
        let s = 0;
        for (let j = 0; j < 4; j++) {
          const q = i + j - 1,
            r = ((q % m) + m) % m;
          s += w[j] * (K.a[k][r] + (k === 3 ? Math.floor(q / m) * K.turn : 0));
        }
        at[k] = s / (k < 3 ? 1000 : 20);
      }
      at[1] += world.player.eye;
    }
    const R = {
      async load() {
        const r = await fetch(new URL(url, document.baseURI));
        if (!r.ok) throw new Error('tour ' + r.status);
        const j = await r.json(),
          n = j.d[0].length + 1,
          a = j.first.map((v, k) => {
            const o = new Float64Array(n);
            o[0] = v;
            for (let i = 1; i < n; i++) o[i] = o[i - 1] + j.d[k][i - 1];
            return o;
          });
        R.length = (n - 1) / j.hz;
        R.chapters = j.chapters;
        K = { ...j, n, a, turn: Math.round((a[3][n - 1] - a[3][0]) / 7200) * 7200 };
      },
      begin(t) {
        for (const d of world.doors.values())
          if (d.elevator === undefined && !d.closet) {
            d.target = 0;
            d.pinned = false;
          }
        want = K.doors.map(() => false);
        put(t);
        world.setCamera({ position: at.slice(0, 3), yaw: at[3], pitch: at[4] });
      },
      at(t) {
        put(t);
        const p = world.player;
        p.pos.set(at[0], at[1], at[2]);
        p.vel.set(0, 0, 0);
        p.yaw = at[3] * D2R;
        p.pitch = at[4] * D2R;
        const open = new Map();
        K.doors.forEach(([name, a, b]) => open.set(name, open.get(name) || (t >= a && t < b)));
        K.doors.forEach(([name], i) => {
          const o = open.get(name);
          if (want[i] !== o) {
            want[i] = o;
            if (world.doors.get(name).target !== +o) world.setDoor(name, o);
          }
        });
      },
      end() {
        for (const d of world.doors.values()) if (d.elevator === undefined) d.pinned = false;
      },
      leave(t) {
        const low = !K.air.some(([a, b]) => t >= a && t <= b) || down(world.player.pos);
        return () => low && world.setMode('walk');
      },
      teleported() {
        world.setMode('walk');
      },
    };
    return R;
  };
