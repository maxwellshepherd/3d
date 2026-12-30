// What the tests look at in this model, see test/parts.js. Places by the names the model uses, cameras in metres (+Y up, -Z north)
import { FT, ft, orbit, TIMES, cross, pick, withLook, gait, quickTap, wild, birdsEye, lamps, looks, tourRide, tourStops } from '../../test/parts.js';

const hPlaces = Object.fromEntries(
  ['garden', 'lounge', 'dining', 'skylights', 'upper', 'patio', 'firepit', 'pavilion', 'bay', 'dock', 'entrance', 'frontdoor'].map(n => [
    n,
    { place: n, mode: 'fly' },
  ])
);
const hCams = {
  'roof from the air': ft([60, -40, 50], [-15, 16, 17], 60),
  'roof from far': ft([190, 40, 10], [-15, 16, 17], 24),
  'roof seam': ft([-20, 27, 25], [-8, 14, 17], 60),
  gable: ft([14, 4, 12], [-6, 14, 19], 75, { roll: 3 }),
  ceiling: ft([-4, 6, 14], [-20, 26, 19], 90),
  'street side': ft([-88, 62, 15], [-60, 38, 14], 60),
  neighbours: ft([-20, 34, 26], [20, 190, 6], 45),
  'garden wall': ft([20, 70, 6], [-10, 62, 1], 60),
};
const hOrbit = { orbit: orbit(62, -27, 48, [-11 * FT, 11 * FT, -17 * FT]) },
  both = L => ['before', 'after'].flatMap(s => L.map(([n, v]) => [`${s} ${n}`, { ...v, state: s }])),
  hAll = { ...hPlaces, ...hCams, ...hOrbit },
  hSome = pick(hAll, ['garden', 'lounge', 'skylights', 'upper', 'pavilion', 'dock', 'entrance', 'roof from the air', 'ceiling', 'orbit']);
const FIRES = 'house.flames.forEach((f,i)=>house.setFire(i,true));',
  NOFIRES = 'house.flames.forEach((f,i)=>house.setFire(i,false));';
const hSpecial = [
  [
    'special halfway between the states',
    {
      place: 'lounge',
      mode: 'fly',
      state: 'before',
      time: 'day',
      do: "house.settle(2);house.setState('after');T.frames(32);",
      settle: 0,
      half: true,
    },
  ],
  [
    'special fires and heaters at night',
    { place: 'firepit', mode: 'fly', state: 'after', time: 'night', do: FIRES + 'house._heat=true;house._applyLamps();' },
  ],
  [
    'special screens down',
    {
      ...hCams.ceiling,
      state: 'after',
      time: 'day',
      do:
        NOFIRES +
        "house._heat=false;house._applyLamps();for(const [n,g] of house.movers)if(g.type==='screen'||g.type==='cover')house.setMover(n,true);T.frames(240);",
    },
  ],
  ['special classic look', { place: 'lounge', mode: 'fly', state: 'after', time: 'day', look: 'classic' }],
  ['special classic look in the evening', { place: 'garden', mode: 'fly', state: 'before', time: 'sunset', look: 'classic' }],
].map(([n, v]) => [n, { look: 'natural', ...v }]);
const each = (list, js) => `for(const a of ${list}){house.teleport(a);${js}}`;
const ways = L => L.map(([a, ...q]) => [[a[0] * FT, a[2] * FT, -a[1] * FT], ...q.map(p => [+(p[0] * FT).toFixed(4), +(-p[1] * FT).toFixed(4)])]);
// the ways over the deck model, feet: start with height, then the points
const HAMMEL = ways([
  [
    [7.6, 28, 0],
    [7.6, 24.5],
    [7.6, 16],
    [3, 14.8],
    [-1.5, 14.8],
    [-6, 16],
    [-3, 14.8],
    [7.6, 14.8],
    [7.6, -0.5],
  ],
  [
    [-6, 15, 8.95],
    [-9, 18.5],
    [-17, 19.5],
    [-18.5, 27],
    [-9, 18.5],
    [-6, 13.6],
    [-2, 13.8],
  ],
  [
    [6, 32, 0],
    [-2, 42],
    [-3, 50],
    [-12, 56],
    [-24, 54],
    [-30, 60],
    [-12, 56],
    [-4, 49],
    [-2, 38],
    [-3.5, 31.8],
  ],
  [
    [10, 40, 0],
    [12, 60],
    [12, 78],
    [-3, 80],
    [-8, 88],
    [-30, 90],
    [-46, 90],
  ],
  [
    [17, 28.4, -1],
    [26, 28.2],
    [33, 27],
    [45, 21],
    [59, 16.5],
    [72, 12.5],
    [84, 8],
    [100, 3.5],
    [116, 1.8],
    [150, 4],
    [157, 4.5],
    [174, 5.7],
    [205, 7.9],
    [222, 9.1],
    [245, 10.6],
  ],
  [
    [-150, 97, 16],
    [-125, 95],
    [-100, 85],
    [-75, 70],
    [-68, 52],
    [-61.5, 48.5],
    [-58.5, 47.2],
    [-66, 48],
    [-80, 47],
    [-90, 41.5],
  ],
  [
    [9, -2, 0],
    [9, -8],
    [-20, -13],
    [-40, -15],
    [-53.5, -13],
    [-60, 3.5],
    [-66.6, 14.5],
  ],
  [
    [146, 3.7, -17.6],
    [150.5, 3.6],
    [150.5, 0.8],
    [150.5, -12.4],
  ],
  [
    [-17, 19.5, 8.95],
    [-30, 19.5],
  ],
  [
    [-3, 20, 8.95],
    [5, 24],
  ],
  [
    [-95, 60, 8.5],
    [-112, 60],
  ],
]);
const LIST = "['garden','lounge','dining','skylights','upper','patio','firepit','pavilion','bay','dock','entrance','frontdoor']";

const plan = {
  views: {
    full: [
      ...withLook(both(cross(hAll, ['day'], (v, t) => ({ ...v, time: t })))),
      ...withLook(both(cross(hSome, TIMES.slice(1), (v, t) => ({ ...v, time: t })))),
      ...hSpecial,
    ],
    quick: [...withLook(both(cross(pick(hAll, ['garden', 'lounge', 'dock', 'ceiling', 'orbit']), ['day', 'night'], (v, t) => ({ ...v, time: t }))))],
    light: withLook([
      ['day garden', { place: 'garden', mode: 'fly', state: 'before', time: 'day' }],
      ['day lounge after', { place: 'lounge', mode: 'fly', state: 'after', time: 'day' }],
      ['day pavilion', { place: 'pavilion', mode: 'fly', state: 'before', time: 'day' }],
      ['day ceiling after', { ...hCams.ceiling, state: 'after', time: 'day' }],
      ['night dining after', { place: 'dining', mode: 'fly', state: 'after', time: 'night' }],
      ['sunset orbit', { ...hOrbit.orbit, state: 'after', time: 'sunset' }],
    ]),
  },
  lights: Object.fromEntries([
    ...TIMES.flatMap(t =>
      ['before', 'after'].flatMap(s =>
        ['garden', 'lounge', 'dock'].map(p => [`${t}, ${s}, ${p}`, { place: p, mode: 'fly', time: t, state: s, look: 'natural' }])
      )
    ),
    ...TIMES.map(t => [`${t}, classic`, { place: 'lounge', mode: 'fly', time: t, state: 'after', look: 'classic' }]),
    ['shaded yard', { ...ft([-40, -14, 7], [-10, -12, 8], 68), time: 'day', state: 'before', look: 'natural' }],
    ["bird's-eye", { ...hOrbit.orbit, time: 'day', state: 'before', look: 'natural' }],
  ]),
  stir: "house.teleport('dining');house.settle(1);house.setState('after');for(let i=0;i<80;i++)house.frame(1/60);house.setState('before',{instant:true});house.teleport('garden');house.settle(1);",
  scenes: {
    'garden, before': { place: 'garden', mode: 'fly', time: 'day', state: 'before' },
    'lounge, after, night': { place: 'lounge', mode: 'fly', time: 'night', state: 'after' },
  },
  bench: {
    tourStep: 0.05,
    views: Object.fromEntries(
      ['before', 'after'].flatMap(s =>
        ['garden', 'lounge', 'upper', 'pavilion', 'dock', 'entrance'].map(p => [`${s} ${p}`, { place: p, state: s, mode: 'fly', time: 'day' }])
      )
    ),
  },
  ui: ({ click, key, place, js }) => ({
    desktop: [
      ['after', click('#state [data-state=after]'), 2500],
      ['before by key', key('KeyB'), 2500],
      ['lounge', place('lounge'), 400],
      ['dock', place('dock'), 400],
    ],
    phone: [['after', click('#state [data-state=after]'), 2500]],
  }),
  scenarios: {
    'every place on foot': each(LIST, 's.step(25);'),
    'every place flying': "house.setMode('fly');" + each(LIST, "s.step(5);s.hold(['KeyW'],20);"),
    'no such place':
      "for(const a of ['nowhere',{position:[1,2]},{position:[1,NaN,2]},{position:[-3,2.7,-5],yaw:30,pitch:-20,fov:50}])s.rec(house.teleport(a)),s.step(3);",
    'walk, run, crouch, jump': each("['garden','lounge','patio','entrance','upper']", gait),
    'tapping to run': quickTap,
    'stairs and ways, before': `for(const [a,...q] of ${JSON.stringify(HAMMEL)}){house.teleport({position:a});s.step(10);for(const p of q)s.to(...p);}`,
    'stairs and ways, after': `house.setState('after',{instant:true});for(const [a,...q] of ${JSON.stringify(HAMMEL)}){house.teleport({position:a});s.step(10);for(const p of q)s.to(...p);}`,
    'wild walk, before': wild(LIST, 10),
    'wild walk, after': "house.setState('after',{instant:true});" + wild(LIST, 10),
    flying:
      "house.setMode('fly');" +
      each(
        "['garden','lounge','dock','entrance']",
        "s.hold(['KeyW'],40,()=>house.look(.02,.004));s.hold(['KeyW','ControlLeft'],40,()=>house.look(-.03,-.006));s.hold(['Space','KeyD'],40);s.hold(['ShiftLeft','KeyA'],60);s.hold(['KeyS'],30);s.step(20);"
      ) +
      "for(const y of [0,1.57,3.14,4.71]){house.player.yaw=y;house.player.pitch=0;s.hold(['KeyW','ControlLeft','Space'],420);}s.hold(['ShiftLeft'],900);",
    'free camera':
      "for(const c of [{position:[5,8,5],yaw:40,pitch:-20,roll:5,fov:40},{position:[-20,30,10],yaw:200,pitch:-60}]){house.setCamera(c);s.step(5);s.hold(['KeyD'],10);}house.setMode('walk');s.step(60);",
    "bird's-eye": birdsEye,
    'changing modes':
      "for(const a of ['garden','lounge','upper','dock']){house.teleport(a);for(const m of ['fly','walk','orbit','fly','orbit','walk','fly']){house.setMode(m);s.step(12);if(m==='fly')s.hold(['Space'],25);}s.press('KeyF');s.step(30);s.press('KeyF');s.step(30);}s.rec(house.setMode('no such mode'));",
    'before and after':
      "for(const a of ['lounge','dining','skylights','garden','upper']){house.teleport(a);house.setMode('walk');s.press('KeyB');s.step(80);s.hold(['KeyW'],20);s.press('KeyB');s.step(30);s.press('KeyB');s.step(90);}for(let x=-7;x<2.6;x+=.8)for(let z=-9;z<-2;z+=.8){house.setState('before',{instant:true});house.teleport({position:[x,2.73,z]});s.step(4);house.setState('after',{instant:true});s.step(35);}",
    'what a click would do': each(LIST, looks) + "house.setState('after',{instant:true});" + each(LIST, looks),
    'using things':
      "const seen=new Set();for(const st of ['before','after']){house.setState(st,{instant:true});for(const a of " +
      LIST +
      "){house.teleport(a);for(let i=0;i<24;i++)for(const q of [-.7,-.25,.1,.5]){house.player.yaw=i*Math.PI/12;house.player.pitch=q;house._place(0);const x=house.interaction();if(!x||seen.has(st+x.action+x.label))continue;seen.add(st+x.action+x.label);s.rec([x.action,x.label]);s.press('KeyE');s.step(100);s.press('KeyE');s.step(100);}}}",
    'movable parts':
      "for(const st of ['before','after']){house.setState(st,{instant:true});for(const n of house.movers.keys()){house.setMover(n);s.step(100);house.setMover(n);s.step(100);}}for(const i of [0,1,2])s.rec(house.setFire(i,true));s.step(20);s.rec([house.setMover('no such thing')]);",
    underfoot:
      'for(let x=-40;x<80;x+=2)for(let z=-30;z<30;z+=2)s.rec([house.surface(x,0,z),house.surface(x,2.7,z)]);for(let z=-60;z<60;z+=5)s.rec(house.shoreAt(z));',
    'time, look, lamps': "house.teleport('lounge');" + lamps,
    'light while walking':
      "for(const t of ['day','sunset','night']){house.setTime(t);house.teleport('garden');for(const p of [[2.3,-7.5],[2.3,-4.9],[.9,-4.5],[-1.8,-4.9],[-5,-6],[-8,-9]])s.to(...p);}house.setTime('day');house.teleport({position:[2.7,0,.6]});for(const p of [[2.7,2.4],[-6,4],[-12,4.6],[-16,4]])s.to(...p);",
    'guided tour, all of it': tourRide,
    'leaving the tour': tourStops([3, 20, 47, 60, 85]),
    'leaving the tour, flying': "house.setMode('fly');" + tourStops([10, 55]),
  },
};
// time and state change as seldom as possible
plan.views.full.sort((a, b) => TIMES.indexOf(a[1].time) - TIMES.indexOf(b[1].time) || +a[0].startsWith('special') - +b[0].startsWith('special'));
export default plan;
