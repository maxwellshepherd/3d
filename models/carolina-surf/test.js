// What the tests look at in this model, see test/parts.js. Places by the names the model uses, cameras in metres (+Y up, -Z north)
import { FT, orbit, TIMES, cross, pick, withLook, gait, quickTap, wild, birdsEye, lamps, looks, tourRide, tourStops } from '../../test/parts.js';

const cRooms = [
    'GS',
    'GB',
    'GBb',
    'H0',
    'GR',
    'G1',
    'G5b',
    'G2c',
    'GW',
    'G8',
    'ST0',
    'H1',
    'F2',
    'F3b',
    'TH',
    'FR',
    'FW',
    'OT',
    'S1',
    'S2',
    'S2b',
    'S3',
    'S3b',
    'PW',
    'PA',
    'SR',
    'GT',
    'H2',
    'T1',
    'T2b',
    'T3',
    'H3',
    'ST3',
  ],
  cOut = ['street', 'porch', 'pool', 'hottub', 'deck1', 'deck2', 'sundeck', 'walkway', 'beach'],
  cPlaces = Object.fromEntries([...cRooms, ...cOut].map(n => [n, { place: n }]));
const cCams = {
  'great room, wide': { at: [31, 7.6, -4.6], yaw: 80, pitch: 4, fov: 84 },
  'kitchen side': { at: [22, 7.6, -3], yaw: -60, pitch: -6, fov: 60 },
  'house from the beach': { at: [75, 6, -4], yaw: 90, pitch: 0, fov: 50 },
  'from the air': { at: [-25, 22, 25], yaw: -55, pitch: -20, fov: 60 },
};
const cOrbit = { orbit: { ...orbit(215, -32, 62, [20, 4, -4.6]), cut: null } },
  cCut = Object.fromEntries([0, 1, 2, 3].map(f => [`cut floor ${f}`, { cut: f }])),
  cSome = pick({ ...cPlaces, ...cOrbit }, ['GT', 'GS', 'S2b', 'TH', 'FR', 'G8', 'H1', 'pool', 'street', 'orbit']);
const cSpecial = [
  ['special television', { place: 'GT', time: 'day', do: 'for(const [n,s] of house.screens)if(s.room===house.room)house.setScreen(n,true);' }],
  ['special lamps off', { place: 'S3', time: 'night', do: "house.setRoomLights('S3',0);" }],
  [
    'special open doors',
    { place: 'H1', time: 'day', do: 'for(const [n,d] of house.doors)if(d.elevator===undefined)house.setDoor(n,true);T.frames(90);' },
  ],
  ['special seat', { place: 'GT', time: 'day', do: 'house.sit(house.rooms.GT.seats[0]);' }],
].map(([n, v]) => [n, { look: 'natural', ...v }]);
const each = (list, js) => `for(const a of ${list}){house.teleport(a);${js}}`;
const flight = [
  [27, 18.6],
  [22.2, 20.5],
  [22.2, 24],
  [23, 26.4],
  [25.5, 27.4],
  [29, 27.4],
  [31.5, 26],
  [32, 23.5],
  [32, 21],
  [27, 18.4],
].map(p => [+(p[0] * FT).toFixed(4), +(-p[1] * FT).toFixed(4)]);

export default {
  views: {
    full: [
      ...withLook(cross({ ...cPlaces, ...cCams, ...cOrbit, ...cCut }, ['day'], (v, t) => ({ ...v, time: t }))),
      ...withLook(cross(cSome, TIMES.slice(1), (v, t) => ({ ...v, time: t }))),
      ...withLook(
        cross(cSome, ['day'], (v, t) => ({ ...v, time: t })).map(([n, v]) => ['classic ' + n, v]),
        'classic'
      ),
      ...cSpecial,
    ],
    quick: withLook(
      cross(pick({ ...cPlaces, ...cOrbit }, ['GT', 'G1', 'S2b', 'pool', 'street', 'orbit']), ['day', 'night'], (v, t) => ({ ...v, time: t }))
    ),
    light: withLook([
      ['day GT', { place: 'GT', time: 'day' }],
      ['day G1', { place: 'G1', time: 'day' }],
      ['day pool', { place: 'pool', time: 'day' }],
      ['day orbit', { ...cOrbit.orbit, time: 'day' }],
      ['night FR', { place: 'FR', time: 'night' }],
      ['sunset street', { place: 'street', time: 'sunset' }],
    ]),
  },
  lights: Object.fromEntries([
    ...TIMES.flatMap(t => ['GT', 'GS', 'TH', 'S2b', 'FR', 'pool', 'street'].map(p => [`${t}, ${p}`, { place: p, time: t, look: 'natural' }])),
    ...TIMES.flatMap(t => ['GT', 'pool'].map(p => [`${t}, ${p}, classic`, { place: p, time: t, look: 'classic' }])),
    ['dollhouse', { ...cOrbit.orbit, time: 'day', look: 'natural' }],
  ]),
  stir: "for(const p of ['GT','S2b','pool','street']){house.teleport(p);house.settle(1);}",
  scenes: {
    street: { place: 'street', time: 'day' },
    'great room, night': { place: 'GT', time: 'night' },
    dollhouse: { ...cOrbit.orbit, time: 'day' },
  },
  bench: {
    tourStep: 0.1,
    views: Object.fromEntries([
      ...['street', 'pool', 'GS', 'GT', 'SR', 'TH', 'FR', 'S2', 'S2b', 'H1'].map(p => [p, { place: p, time: 'day' }]),
      ['GT at night', { place: 'GT', time: 'night' }],
      ['pool at night', { place: 'pool', time: 'night' }],
    ]),
  },
  ui: ({ click, key, place, js }) => ({
    desktop: [
      ['rooms open', click('#roomsBtn')],
      [
        'rooms filtered',
        async p => {
          await p.page.type('#filter', 'king 3');
        },
      ],
      ['room chosen', click('#list button'), 600],
      ['plan off', key('KeyM')],
      ['plan on', key('KeyM')],
      ['dollhouse', click('#modes [data-mode=orbit]'), 800],
      [
        'cut open',
        async p => {
          const before = await p.run(() => house.cutaway ?? null);
          await click('#slice button:nth-child(2)')(p);
          await p.page
            .waitForFunction(b => (house.cutaway ?? null) !== b && document.querySelector('#tip').hidden, { timeout: 90000 }, before)
            .catch(() => {});
        },
        1500,
      ],
      ['walk again', click('#modes [data-mode=walk]'), 600],
      ['great room', place('GT'), 500],
      [
        'elevator',
        js(() => {
          const e = house.elevator;
          house.teleport({ position: [e.x, e.y, e.z], yaw: 0, pitch: 0 });
          if (!house.inElevator()) throw new Error('not in the elevator');
        }),
        900,
      ],
      ['beach', place('beach'), 500],
    ],
    phone: [
      ['rooms', click('#roomsBtn')],
      ['room chosen', click('#list button'), 600],
    ],
  }),
  scenarios: {
    'every place': 'for(const a of [...Object.keys(house.rooms),...Object.keys(house.manifest.exterior.spawns)]){house.teleport(a);s.step(25);}',
    'walk, run, crouch, jump': each("['street','GT','H0','pool','beach','TH']", gait),
    'tapping to run': quickTap,
    'in through the front door': "house.teleport('porch');s.step(60);const q=house.rooms.GS.spawn.position;s.to(q[0],q[2]);s.step(60);",
    stairs: `for(let f=0;f<3;f++){house.teleport('ST'+f);s.step(10);for(const p of ${JSON.stringify(flight)})s.to(...p);}house.teleport('ST3');for(const p of ${JSON.stringify([...flight].reverse())})s.to(...p);`,
    'wild walk': wild(
      "['street','porch','pool','hottub','deck1','deck2','walkway','beach','GS','H0','GR','H1','FR','TH','GT','H2','SR','S2','H3','ST1','T3','G8','F2b','GBb']",
      8
    ),
    'every door':
      'for(const d of [...house.doors.values()]){if(d.elevator!==undefined)continue;const w=d.max[0]-d.min[0]>d.max[2]-d.min[2],n=w?[0,1]:[1,0];for(const g of [1,-1]){house.teleport({position:[d.c.x+n[0]*.9*g,d.min[1]+.1,d.c.z+n[1]*.9*g]});s.step(12,1/30);house.setDoor(d.name,true);s.step(24,1/30);s.to(d.c.x-n[0]*.6*g,d.c.z-n[1]*.6*g,2.5);house.setDoor(d.name,false);s.step(12,1/30);}}',
    'doors that stay shut':
      "house.autoDoors=false;for(const a of ['H0','H1','ST3','H2'])for(let i=0;i<8;i++){house.teleport(a);house.player.yaw=i*.785;s.hold(['KeyW'],50);}",
    elevator:
      "house.teleport('ST0');const e=house.elevator;house.callElevator(0);s.step(120,1/30);house.teleport({position:[e.x,e.y,e.z]});s.step(10);s.rec(['in the elevator',house.inElevator()]);for(const f of [2,1,3]){house.callElevator(f);s.step(60,1/30);house.callElevator(f===1?0:f);s.step(330,1/30);}house.teleport('ST1');house.callElevator(1);s.step(300,1/30);const d=[...house.doors.values()].find(d=>d.elevator===1);house.setDoor(d.name);s.step(60,1/30);",
    flying:
      "house.setMode('fly');" +
      each(
        "['GT','street','pool','H1']",
        "s.hold(['KeyW'],40,()=>house.look(.02,.004));s.hold(['KeyW','ControlLeft'],40,()=>house.look(-.03,-.006));s.hold(['Space','KeyD'],40);s.hold(['ShiftLeft','KeyA'],60);s.hold(['KeyS'],30);s.step(20);"
      ),
    'free camera':
      "for(const c of [{position:[30,8,-4],yaw:40,pitch:-20,fov:40,shift:.1},{position:[-20,30,10],yaw:200,pitch:-60},{position:[14,4.6,-5],yaw:0,pitch:0}]){house.setCamera(c);s.step(5);s.hold(['KeyD'],10);}house.setMode('walk');s.step(60);",
    'from the cut house into a room':
      "for(const f of [3,1]){house.setMode('orbit');s.step(10);const w=s.wait('cutchange');house.setCutaway(f);await w;s.step(60,1/30);house.setMode('walk');s.step(36);house.teleport('GT');s.step(30);house.teleport('ST0');s.step(30);house.teleport('beach');s.step(30);}",
    dollhouse:
      birdsEye +
      "for(const f of [0,1,2,3,null]){const w=s.wait('cutchange');house.setCutaway(f);await w;s.step(90,1/30);house.look(.1,.05);s.step(5);}house.setMode('walk');s.step(30);",
    'changing modes':
      "for(const a of ['GT','street','H1','pool']){house.teleport(a);for(const m of ['fly','walk','orbit','fly','orbit','walk','fly']){house.setMode(m);s.step(12);if(m==='fly')s.hold(['Space'],10);}house.setMode('walk');s.step(30);s.press('KeyF');s.step(30);s.press('KeyF');s.step(30);}",
    'what a click would do':
      "for(const a of ['GS','GT','TH','SR','S2','FR','ST1','H1','pool','porch','G5b','T3']){house.teleport(a);s.step(2);" + looks + '}',
    'using things':
      "const seen=new Set();for(const a of ['GT','GS','TH','SR','S2','FR','ST1','H1','G1']){house.teleport(a);s.step(2);for(let i=0;i<24;i++)for(const q of [-.6,-.2,.1,.5]){house.player.yaw=i*Math.PI/12;house.player.pitch=q;house._place(0);house.camera.updateMatrixWorld();const x=house.interaction();if(!x||seen.has(x.action+x.label))continue;seen.add(x.action+x.label);s.rec([x.action,x.label]);s.press('KeyE');s.step(80);s.hold(['KeyS'],20);house.teleport(a);s.step(2);}}",
    seats:
      "for(const r of ['GS','GT','TH'])for(const q of house.rooms[r].seats.slice(0,6)){house.teleport(r);house.sit(q);s.step(10);house.look(.2,.05);s.step(5);s.hold(['KeyW'],12);}for(const q of house.manifest.exterior.seats.slice(0,6)){house.teleport('pool');house.sit(q);s.step(10);s.hold(['KeyW'],12);}",
    'screens and lamps':
      "for(const n of house.screens.keys()){house.setScreen(n,true);s.step(2);house.setScreen(n,false);}s.rec(house.setScreen('no such screen'));for(const r of ['GT','TH','S3']){house.teleport(r);house.setRoomLights(r,.4);s.step(20);house.toggleRoomLights();s.step(20);house.toggleRoomLights();s.step(20);}",
    'time, look, lamps': "house.teleport('GT');" + lamps + "house.teleport('pool');" + lamps,
    'sun by hand': 'house.setSun(150,40);s.step(30);house.setSun();s.step(60);',
    'guided tour, all of it': tourRide,
    'leaving the tour': tourStops([2, 12, 45, 90, 160, 230, 245]),
  },
};
