// Quick tests without browser or graphics card:  node --test "test/unit/*.mjs"      (a few seconds, nothing to install)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { load } from '../node.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'),
  read = f => fs.readFileSync(path.join(ROOT, f));
const MODELS = fs.readdirSync(path.join(ROOT, 'models')).filter(m => fs.existsSync(path.join(ROOT, 'models', m, 'model.js'))),
  THREE = await import('three'),
  sceneOf = m => JSON.parse(read(`models/${m}/assets/${fs.existsSync(path.join(ROOT, 'models', m, 'assets/scene.json')) ? 'scene' : 'house'}.json`)),
  /** run f and collect what it writes to the console */
  heard = async f => {
    const L = [],
      was = { warn: console.warn, error: console.error };
    console.warn = console.error = (...a) => L.push(a.join(' '));
    try {
      await f();
    } finally {
      Object.assign(console, was);
    }
    return L;
  };

test('settings: groups are merged, unknown names are reported, once', async () => {
  const { merge } = await load('engine/core/util.js'),
    { settingsOf } = await load('engine/core/settings.js'),
    { RoomsWorld } = await load('engine/worlds/rooms.js');
  assert.deepEqual(merge({ a: { x: 1, y: 2 }, b: [1, 2], c: null }, { a: { y: 3 }, b: [4], c: { z: 1 } }), {
    a: { x: 1, y: 3 },
    b: [4],
    c: { z: 1 },
  });
  const slip = { id: 'slip', times: { day: { sny: [1, 2] } }, looks: {}, quality: {}, settings: { orbit: { dist: 7, yow: 1 }, wather: 1 } };
  let set;
  const L = await heard(() => ((set = settingsOf(RoomsWorld, slip)), settingsOf(RoomsWorld, slip)));
  assert.equal(L.length, 3, L.join('\n'));
  for (const w of ['"sny"', '"yow"', '"wather"'])
    assert.ok(
      L.some(l => l.includes(w)),
      w
    );
  assert.equal(set.orbit.dist, 7);
  assert.equal(set.far, 16000); // of LayeredWorld
  assert.equal(set.cut.above, 2.1); // of RoomsWorld
});

for (const m of MODELS)
  test(`${m}: model.js says only what the engine reads, and names files that exist`, async () => {
    const { default: model } = await load(`models/${m}/model.js`),
      { settingsOf } = await load('engine/core/settings.js');
    assert.equal(model.id, m);
    assert.deepEqual(await heard(() => settingsOf(model.World, model)), []);
    const M = sceneOf(m),
      start = model.settings?.start;
    if (start) assert.ok(M.views?.[start] || model.views?.[start] || M.rooms?.[start] || M.exterior?.spawns[start], `no place "${start}"`);
    for (const l of ['low', 'medium', 'high']) assert.ok(model.quality[l], l);
    assert.ok(model.times.day && Object.keys(model.looks).length);
  });

for (const m of MODELS)
  test(`${m}: rooms, doors and links fit together`, () => {
    const M = sceneOf(m),
      rooms = M.rooms || {},
      known = new Set([...Object.keys(rooms), 'EXT', 'EL']);
    for (const [k, r] of Object.entries(rooms)) {
      assert.ok(r.polygon.length > 2 && r.top > r.y, k);
      if (r.spawn) assert.ok(r.spawn.position.every(Number.isFinite), k);
    }
    for (const d of M.doors || [])
      assert.ok(
        d.rooms.every(r => known.has(r)),
        d.object
      );
    for (const l of M.links || [])
      assert.ok(
        l.every(r => known.has(r)),
        String(l)
      );
  });

test('sitting: yaw of a seat is where the visitor looks', async () => {
  const { Picking } = await load('engine/features/picking.js');
  class W extends Picking(class {}) {
    player = { pos: new THREE.Vector3(), vel: new THREE.Vector3() };
    dispatchEvent() {}
  }
  const w = new W();
  w.sit({ position: [1, 0.5, 2], yaw: -90 });
  assert.equal(w.player.yaw, -Math.PI / 2);
  // half a step ahead leads out of a piece of furniture at least as well as half a step back
  const M = sceneOf('starter');
  for (const s of [...(M.outdoorSeats || []), ...Object.values(M.rooms).flatMap(r => r.seats || [])]) {
    const o = M.objects.find(o => o.n === s.object);
    assert.ok(o, s.object);
    const far = 0.35,
      ahead = [s.position[0] - Math.sin((s.yaw * Math.PI) / 180) * far, s.position[2] - Math.cos((s.yaw * Math.PI) / 180) * far],
      behind = [2 * s.position[0] - ahead[0], 2 * s.position[2] - ahead[1]],
      off = p => Math.max(o.b[0] - p[0], p[0] - o.b[3], o.b[2] - p[1], p[1] - o.b[5]);
    assert.ok(off(ahead) >= off(behind) - 0.12, `${s.object}: looks into its own back (${off(ahead).toFixed(2)} / ${off(behind).toFixed(2)}`);
  }
});

test('scene.bin: numbers, shapes and buckets come out as the kit put them in', async () => {
  const { Scene } = await load('engine/features/scene.js');
  class W extends Scene(class {}) {}
  const w = new W(),
    M = sceneOf('starter');
  w.bin = new Uint8Array(zlib.gunzipSync(read('models/starter/assets/scene.bin.gz')));
  let triangles = 0;
  for (const b of M.buckets) {
    const g = w._geo(b),
      n = g.attributes.position.count,
      I = g.index.array;
    triangles += I.length / 3;
    assert.ok(
      I.every(i => i < n),
      b.m
    );
    assert.ok(g.attributes.position.array.every(Number.isFinite), b.m);
  }
  for (const o of M.objects) for (const [bucket, , , first, count] of o.p) assert.ok(first + count <= M.buckets[bucket].nv, o.n);
  assert.ok(triangles > 1e5);
});

test('shapes: joining and the collider', async () => {
  const { joinShapes, colliderMesh } = await load('engine/core/shapes.js'),
    a = new THREE.BoxGeometry(1, 1, 1),
    b = new THREE.BoxGeometry(2, 2, 2),
    { geometry, starts } = joinShapes([a, b]);
  assert.deepEqual(starts, [0, a.index.count]);
  assert.equal(geometry.index.array[starts[1]], b.index.array[0] + a.attributes.position.count);
  const box = colliderMesh(b.toNonIndexed().attributes.position.array),
    hit = box.geometry.boundsTree.raycastFirst(new THREE.Ray(new THREE.Vector3(0, 5, 0), new THREE.Vector3(0, -1, 0)), THREE.DoubleSide);
  assert.equal(hit.distance, 4);
});

test('sound: every world gets a soundscape that runs, with surf only where there is a sea', async () => {
  const { garden, STEPS } = await load('engine/ui/soundscape.js'),
    { World } = await load('engine/core/world.js'),
    { Water } = await load('engine/features/water.js');
  const run = world => {
    const set = {},
      K = {
        swell: { sea1: 1, sea3: 1, wind: 1 },
        loops: new Proxy({}, { get: (_, n) => ({ g: 1, p: 1, n }) }),
        drift() {},
        loop() {},
        shot() {},
        pan() {},
        level: (l, v) => (set[l.n] = v),
      },
      S = garden(Object.assign(world, { find: () => [], time: 'day' }));
    S.ambience(K, { dt: 0.1, x: 0, y: 1, z: 0, cos: 1, sin: 0, orbit: false, room: null, open: 0 });
    assert.ok(STEPS[S.surface(0, 0, 0)], 'a floor without a sound');
    return { set, first: S.first };
  };
  const bare = Object.create(World.prototype, { model: { value: {} } }), // HouseWorld has no shore at all
    inland = Object.create(Water(World).prototype, { model: { value: {} }, _sh: { value: null } }),
    coast = Object.create(Water(World).prototype, { model: { value: {} }, _sh: { value: new Float32Array(256).fill(30) } });
  for (const w of [bare, inland]) {
    const { set, first } = run(w);
    assert.ok(!('sea1' in set) && !('sea3' in set) && !first.includes('sea3'));
    assert.ok(set.wind > 0);
  }
  assert.ok(run(coast).set.sea1 > 0);
});

// ------------------------------------------------------------------ three.js: what an update could take away
test('three.js: every text the shaders replace is still there', async () => {
  const { swap } = await load('engine/core/shader.js'),
    { setToneMapping } = await load('engine/core/render.js'),
    { surfaceShader, KINDS } = await load('engine/light/photo_surface.js'),
    { LayeredLight } = await load('engine/light/layers.js'),
    { surfaceOf } = await load('engine/light/surfaces.js');
  assert.throws(() => swap('abc', 'x', 'y'), /not found/);
  setToneMapping({});
  // HouseWorld: every group of properties in every situation
  for (const kind of [{}, ...Object.values(KINDS)])
    for (const where of [
      { lit: true, box: true },
      { lit: true, box: true, pair: true },
      { ext: true, lit: true },
      { ext: true },
      { foliage: true },
      { metal: true, bumpy: true, spec: true, glint: true, worn: true, box: true, lit: true },
    ])
      surfaceShader({ code: {}, ...kind, ...where });
  // LayeredWorld: every kind of material, on the ground and as a plant
  const u = new Proxy({}, { get: () => ({ value: null }) });
  class W extends LayeredLight(class {}) {
    u = u;
    model = {};
    tex = {};
    mats = new Map();
    lmU = {};
    skyU = {};
    ilCol = { sky: [1, 1, 1], sun: [1, 1, 1], lamp: [1, 1, 1] };
    L = { range: { sky: 1, sun: 1, lamp: 1 } };
    M = {
      mats: {},
      atlases: [
        { cls: 'near', h: 4096 },
        { cls: 'far', h: 4096 },
      ],
    };
  }
  const w = new W(),
    base = { color: [1, 1, 1], rough: 0.9, metal: 0, ns: 1, op: 1 };
  assert.ok(surfaceOf('x', { kind: 'lawn' }).sod);
  let n = 0;
  for (const kind of ['', 'cable', 'mesh', 'cloth', 'leaf', 'core', 'lawn', 'meadow', 'ground'])
    for (const alpha of [null, 'MASK', 'BLEND'])
      for (const atlas of [-1, 0, 1])
        for (const inst of [null, { h: 1, far: 20 }, { h: 0.3, far: 20, tuft: true }]) {
          const name = `m${n++}`;
          w.M.mats[name] = { ...base, kind, alpha };
          const m = w._material(name, 'common', inst ? -1 : atlas, inst),
            { vertexShader, fragmentShader } = THREE.ShaderLib.physical,
            s = { uniforms: {}, vertexShader, fragmentShader };
          const said = await heard(() => m.onBeforeCompile(s));
          assert.deepEqual(said, [], `${kind} ${alpha} ${atlas}`);
          assert.ok(s.fragmentShader.includes('lmE'));
        }
});

test('three.js: the private parts the engine uses still exist (list: engine/vendor/README.md)', async () => {
  const P = THREE.PMREMGenerator.prototype;
  for (const k of ['_setSize', '_allocateTarget', '_getSourceTarget', '_applyPMREM']) assert.equal(typeof P[k], 'function', k);
  const text = read('engine/vendor/three/three.module.js').toString();
  for (const s of ['materialProperties.currentProgram', 'info.programs = ', '.isReady = function', '.setTexture2D = '])
    assert.ok(text.includes(s), s);
  const notes = read('engine/vendor/README.md').toString();
  assert.ok(notes.includes(`r${THREE.REVISION}`), 'engine/vendor/README.md names another version of three.js');
});
