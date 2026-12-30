// Building blocks for the tests of a model, and a general plan that fits every model.
// A model with special places adds models/<id>/test.js; what it leaves out is taken from the general plan:
//   views { full, quick, light }   pixels.mjs: [name, view]. view: { place | at, look3 | orbit | cut, mode, fov, time, look, state, do } (T.go in inpage.js)
//   lights, stir, scenes           shaders.mjs, scene.mjs: situations to compare; stir: script that makes both versions build what is only built on first use
//   scenarios                      walk.mjs: { name: script }. house, controls, tour: the page; s: step(n), hold([keys], n), press(key), to(x, z), label(), rnd(a, b), wait(event)
//   ui(tools)                      ui.mjs: more steps { desktop, phone }
//   bench                          bench.html: { tourStep: seconds of the tour per picture, views }
const D = Math.PI / 180;
export const FT = 0.3048,
  /** camera and what it looks at, feet on drawing axes */ ft = (p, t, fov, more) => ({
    at: [p[0] * FT, p[2] * FT, -p[1] * FT],
    look3: [t[0] * FT, t[2] * FT, -t[1] * FT],
    fov,
    ...more,
  }),
  orbit = (yaw, pitch, dist, target) => ({ orbit: { yaw: yaw * D, pitch: pitch * D, dist, target } });
export const TIMES = ['day', 'sunrise', 'sunset', 'night'],
  cross = (V, T, f) => T.flatMap(t => Object.entries(V).map(([n, v]) => [`${t} ${n}`, f(v, t)]));
/** a part of a list of views */
export const pick = (o, L) => Object.fromEntries(L.map(k => [k, o[k]]));
export const withLook = (V, look = 'natural') => V.map(([n, v]) => [n, { look, ...v }]);

// ---------------------------------------------------------------- scripts for walk.mjs
const KEYS = "const K=['KeyW','KeyA','KeyS','KeyD','Space','ShiftLeft','ControlLeft'];";
export const gait =
    "s.hold(['KeyW'],50);s.hold(['KeyW','ControlLeft'],50);s.hold(['KeyA'],25);s.hold(['KeyD','KeyW'],30);s.hold(['KeyS'],25);s.hold(['ShiftLeft','KeyW'],50);s.step(20);s.press('Space');s.hold(['KeyW'],40);",
  quickTap =
    "s.down('KeyW');s.step(5);s.up('KeyW');s.step(5);s.down('KeyW');s.step(50);s.up('KeyW');s.step(20);s.down('ControlLeft');s.step(2);s.up('ControlLeft');s.step(5);s.down('KeyW');s.step(40);s.up();s.step(10);";
/** wild but repeatable: random keys and turns, seconds at each place */
export const wild = (places, seconds) =>
  `${KEYS}for(const a of ${places}){house.teleport(a);for(let t=0;t<${seconds}*2;t++){s.up();const k=K.filter(()=>s.rnd()<.35);if(s.rnd()<.75)k.push('KeyW');s.down(...k);const w=s.rnd(-.06,.06),q=s.rnd(-.01,.01);s.step(15,1/30,()=>house.look(w,q));}s.up();}`;
export const birdsEye =
  "house.setMode('orbit');s.step(10);s.step(40,undefined,()=>house.look(.03,.004));for(const k of [.8,.7,.6,1.3,1.7,3])house.zoom(k),s.step(3);s.step(20,undefined,()=>house.pan(12,-7));s.step(10,undefined,()=>house.look(-.05,-.1));s.step(10,undefined,()=>house.look(0,.4));";
export const lamps =
  "for(const t of ['sunrise','sunset','night','day']){house.setTime(t);s.step(60);}house.setLook('classic');s.step(40);house.setLook('natural');s.step(40);house.exposureBias=1.2;s.step(30);house.exposureBias=2**-.5;s.press('KeyL');s.step(30);s.press('KeyL');s.step(30);";
export const looks =
  'for(let a=0;a<24;a++)for(const q of [-.7,-.25,.1,.5]){house.player.yaw=a*Math.PI/12;house.player.pitch=q;house._place(0);house.camera.updateMatrixWorld();s.label();}';
export const tourRide = "await tour.start(0);s.rec(['length',tour.length]);s.step(Math.ceil(tour.length*30)+60,1/30);tour.stop();s.step(30);",
  tourStops = at =>
    `for(const t of ${JSON.stringify(at)}){await tour.start(t);s.step(40,1/30);s.press('KeyW');s.step(60);await tour.start(t);s.step(5);house.setMode('orbit');s.step(10);house.setMode('walk');s.step(10);await tour.start(t);s.step(5);house.teleport(s.home);s.step(20);}`;
export const flying =
  "s.hold(['KeyW'],40,()=>house.look(.02,.004));s.hold(['KeyW','ControlLeft'],40,()=>house.look(-.03,-.006));s.hold(['Space','KeyD'],40);s.hold(['ShiftLeft','KeyA'],60);s.hold(['KeyS'],30);s.step(20);";
export const changing =
  "for(const m of ['fly','walk','orbit','fly','orbit','walk','fly']){house.setMode(m);s.step(12);if(m==='fly')s.hold(['Space'],10);}house.setMode('walk');s.step(30);";
/** through every door, from both sides */
export const doors =
  'for(const d of [...house.doors.values()]){if(d.elevator!==undefined)continue;const w=d.max[0]-d.min[0]>d.max[2]-d.min[2],n=w?[0,1]:[1,0];for(const g of [1,-1]){house.teleport({position:[d.c.x+n[0]*.9*g,d.min[1]+.1,d.c.z+n[1]*.9*g]});s.step(12,1/30);house.setDoor(d.name,true);s.step(24,1/30);s.to(d.c.x-n[0]*.6*g,d.c.z-n[1]*.6*g,2.5);house.setDoor(d.name,false);s.step(12,1/30);}}';

/** the general plan. M: scene.json or house.json, model: model.js */
export function general(M, model) {
  const rooms = Object.keys(M.rooms || {}),
    out = Object.keys(M.views || M.exterior?.spawns || {}),
    places = [...out, ...rooms],
    states = M.states || [null], // HouseWorld has no states
    times = Object.keys(model.times),
    [look, other] = Object.keys(model.looks),
    first = times.includes('day') ? 'day' : times[0],
    rest = times.filter(t => t !== first),
    ends = [first, ...rest.slice(-1)],
    all = V => states.flatMap(state => V.map(([n, v]) => [states.length > 1 ? `${state} ${n}` : n, state ? { ...v, state } : v])),
    at = (L, T) => withLook(all(T.flatMap(time => L.map(place => [`${time} ${place}`, { place, time }]))), look),
    some = [...new Set([...out.slice(0, 3), ...rooms.slice(0, 3)])],
    each = js => `for(const a of ${JSON.stringify(places)}){house.teleport(a);${js}}`,
    light = `for(const t of ${JSON.stringify([...rest, first])}){house.setTime(t);s.step(60);}for(const l of ${JSON.stringify([other, look].filter(Boolean))}){house.setLook(l);s.step(40);}house.exposureBias=1.2;s.step(30);s.press('KeyL');s.step(30);s.press('KeyL');s.step(30);`,
    after = states.length > 1 ? "house.setState('after',{instant:true});" : '';
  return {
    views: {
      full: [...at(places, [first]), ...at(some, rest), ...(other ? [[other, { place: places[0], time: first, look: other }]] : [])],
      quick: at(some, ends),
      light: at(some.slice(0, 3), ends),
    },
    lights: Object.fromEntries([
      ...at(some, times),
      ...(other ? at(some.slice(0, 2), [first]).map(([n, v]) => [`${n}, ${other}`, { ...v, look: other }]) : []),
    ]),
    stir: each('house.settle(1);') + after + `house.settle(1);house.teleport(${JSON.stringify(places[0])});house.settle(1);`,
    scenes: Object.fromEntries(at(some.slice(0, 2).concat(rooms[0] || []), ends)),
    scenarios: {
      'every place': each('s.step(25);'),
      'every place flying': "house.setMode('fly');" + each(flying),
      'walk, run, crouch, jump': each(gait),
      'tapping to run': quickTap,
      'wild walk': wild(JSON.stringify(places), 8),
      ...(after ? { 'wild walk, after': after + wild(JSON.stringify(places), 8) } : {}),
      "bird's-eye": birdsEye,
      'changing modes': each(changing),
      'what a click would do': each('s.step(2);' + looks),
      'time, look, lamps': each(`if(a===${JSON.stringify(rooms[0] || places[0])}){${light}}`),
      ...(rooms.length
        ? {
            'every door': doors,
            seats:
              'for(const q of [...Object.values(house.rooms).flatMap(r=>r.seats||[]),...(house.seats||[])]){house.sit(q);s.step(10);s.hold(["KeyW"],12);}',
          }
        : {}),
      'guided tour, all of it': "if(typeof tour==='undefined'||!tour)return;" + tourRide,
    },
    ui: () => ({ desktop: [], phone: [] }),
    bench: { tourStep: 0.05, views: Object.fromEntries(at(some, [first])) },
  };
}
