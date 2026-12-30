// Does the visitor move the same way? Both versions get the same keys, the same looks around and the same calls at the same steps of time; place, camera, room, doors, state, exposure and events are compared after every step.
//   gpu.sh node walk.mjs <model> [--only=text]      Nothing is drawn, so this is quick. Light quality: movement does not depend on it.
import { openPair, log, flags, differ, few, finish, brief, model, plan, complaints, sides, alive } from './lib.mjs';
const P = await openPair({ query: 'quality=low', width: 640, height: 360 }),
  out = { sides, scenarios: {} };
let bad = 0,
  steps = 0;
await Promise.all(
  P.map(p =>
    p.run(() => {
      const h = house;
      __T.noDraw(true);
      __T.listen();
      const KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'Space', 'ShiftLeft', 'ControlLeft', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
      __T.play = async (name, js) => {
        const R = ((__T.traces = {})[name] = []);
        let seed = 12345;
        const rec = note => {
          const s = __T.state();
          if (__T.events.length) {
            s.events = __T.events;
            __T.events = [];
          }
          if (note !== undefined) s.note = note;
          R.push(JSON.stringify(s));
        };
        const Y = [];
        const s = {
          points: 0,
          reached: 0,
          rec,
          rnd: (a = 0, b = 1) => {
            seed = (seed * 16807) % 2147483647;
            return a + ((b - a) * seed) / 2147483647;
          },
          step(n = 1, dt = 1 / 60, each) {
            for (let i = 0; i < n; i++) {
              each?.(i);
              __T.tick(dt);
              h.frame(dt);
              rec();
              Y.push(h.player.pos.y);
            }
          },
          down: (...k) => k.forEach(c => __T.key(c, true)),
          up: (...k) => (k.length ? k : KEYS).forEach(c => __T.key(c, false)),
          hold(k, n, each) {
            s.down(...k);
            s.step(n, undefined, each);
            s.up(...k);
          },
          press(c) {
            __T.key(c, true);
            s.step(1);
            __T.key(c, false);
            s.step(1);
          },
          /** walk towards a point with the W key; gives up when it no longer gets nearer */
          to(x, z, max = 12, near = 0.3) {
            const p = h.player;
            let best = 1e9,
              still = 0;
            s.down('KeyW');
            for (let t = 0; t < max; t += 1 / 30) {
              const dx = x - p.pos.x,
                dz = z - p.pos.z,
                d = Math.hypot(dx, dz);
              if (d < near) break;
              p.yaw = Math.atan2(-dx, -dz);
              s.step(1, 1 / 30);
              if (d < best - 0.02) {
                best = d;
                still = 0;
              } else if ((still += 1 / 30) > 1.5) break;
            }
            s.up('KeyW');
            const ok = Math.hypot(x - p.pos.x, z - p.pos.z) < near + 0.1;
            s.points++;
            s.reached += ok;
            rec(['arrived', ok]);
          },
          label: () => {
            const a = h.interaction();
            rec(a ? [a.action, a.label] : null);
            return a;
          },
          wait: (type, ms = 60000) =>
            new Promise((ok, no) => {
              const t = setTimeout(() => no(new Error('no event ' + type)), ms),
                f = () => {
                  h.removeEventListener(type, f);
                  clearTimeout(t);
                  ok();
                };
              h.addEventListener(type, f);
            }),
        };
        // everybody starts from the same place, whatever came before
        s.up();
        window.tour?.stop();
        h.stand?.();
        __T.clock(1e9);
        if ('autoDoors' in h) h.autoDoors = true;
        if (h.lookName !== 'natural') h.setLook('natural');
        if (h.time !== 'day') h.setTime('day');
        if ('_k' in h) h.setState('before', { instant: true });
        h.setMode('walk');
        h.teleport((s.home = h.rooms && Object.keys(h.rooms).length ? 'street' : 'garden'));
        __T.pin();
        h.settle(1);
        __T.pin();
        for (let i = 0; i < 150; i++) h.frame(1 / 30);
        h.teleport(s.home);
        __T.pin();
        __T.events.length = 0;
        const t = __T.realNow();
        try {
          await new Function('house', 's', 'T', 'controls', 'tour', `return (async()=>{${js}})()`)(h, s, __T, window.controls, window.tour);
        } catch (e) {
          rec(['the scenario stopped', e.message]);
        }
        s.up();
        return {
          points: s.points,
          reached: s.reached,
          low: Y.reduce((x, y) => Math.min(x, y), 1e9),
          high: Y.reduce((x, y) => Math.max(x, y), -1e9),
          n: R.length,
          ms: Math.round(__T.realNow() - t),
          hash: R.map(__T.hash),
          last: R[R.length - 1],
        };
      };
    })
  )
);
for (const [name, js] of Object.entries(plan.scenarios)) {
  if (flags.only && !name.includes(flags.only)) continue;
  const [a, b] = await Promise.all(P.map(p => p.run((n, js) => __T.play(n, js), name, js))),
    N = Math.max(a.n, b.n);
  let first = null,
    worst = null,
    count = 0;
  steps += a.n;
  const D = [];
  for (let i = 0; i < N; i++) if (a.hash[i] !== b.hash[i]) D.push(i);
  if (D.length) {
    const L = D.slice(0, 20000),
      [x, y] = await Promise.all(P.map(p => p.run((n, L) => L.map(i => __T.traces[n][i] ?? null), name, L)));
    for (const [k, i] of L.entries()) {
      const d = differ(x[k] && JSON.parse(x[k]), y[k] && JSON.parse(y[k]), 1e-6);
      if (!d) continue;
      count++;
      d.step = i;
      if (!first) {
        first = d;
        first.all = Object.keys({ ...JSON.parse(x[k] || '{}'), ...JSON.parse(y[k] || '{}') })
          .map(f => differ(JSON.parse(x[k] || '{}')[f], JSON.parse(y[k] || '{}')[f], 1e-6, f))
          .filter(Boolean);
      }
      if (!worst || d.size > worst.size) worst = d;
    }
  }
  out.scenarios[name] = { steps: a.n, ms: [a.ms, b.ms], differ: count };
  const stopped = /the scenario stopped/.exec(a.last || '')
    ? a.last.slice(a.last.indexOf('the scenario stopped'), a.last.indexOf('the scenario stopped') + 160)
    : '';
  console.log(
    `${count || stopped ? '*' : ' '} ${name}: ${a.n}${a.n !== b.n ? ' / ' + b.n : ''} steps, ${count ? count + ' of them differ' : D.length ? 'equal but for rounding' : 'equal'}${a.points ? `; ${a.reached} of ${a.points} points reached` : ''}; height ${a.low.toFixed(1)} to ${a.high.toFixed(1)} m`
  );
  if (stopped) {
    console.log('    ' + stopped);
    bad++;
  }
  if (first) {
    bad++;
    console.log(
      `    first at step ${first.step}: ` +
        first.all
          .slice(0, 6)
          .map(d => `${d.at}: ${brief(d.a, 200)} -> ${brief(d.b, 200)}${Number.isFinite(d.size) ? ` (${d.size.toPrecision(3)})` : ''}`)
          .join('\n        ')
    );
    console.log(`    largest at step ${worst.step}: ${worst.at}: ${brief(worst.a, 80)} -> ${brief(worst.b, 80)}`);
  }
}
log(`${steps} steps compared`);
out.steps = steps;
await alive(P);
bad += complaints(P);
await finish('walk', bad, out);
