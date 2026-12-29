/**
 * HouseWorld: a house to walk through that is matched to photographs. Baked daylight and lamplight are balanced room by room like a listing photo, single surfaces and rooms can be
 * corrected by rules, floors mirror the windows, two suns cross-fade between indoors and outdoors. Everything about one house is in its model.js: `light`, `times`, `looks`, `scenery`,
 * `open`, `liftRoom`, `settings`. Guide and file format: docs/house-world.md
 *   const house = await model.World.create({ canvas, assets: model.assets }, model);      // model: what models/<id>/model.js exports
 */
import * as THREE from 'three';
import { World } from '../core/world.js';
import { fewerCalls } from '../core/render.js';
import { V3, D2R, merge, mix, nap } from '../core/util.js';
import { parseGLB, MeshoptDecoder } from '../core/glb.js';
import { Rooms } from '../features/rooms.js';
import { Doors } from '../features/doors.js';
import { Mirrors } from '../features/mirrors.js';
import { Screens } from '../features/screens.js';
import { FloorMirror } from '../features/floor_mirror.js';
import { RoomProbes } from '../features/room_probes.js';
import { Cutaway } from '../features/cutaway.js';
import { Picking } from '../features/picking.js';
import { SeenPass, SeenTable } from '../features/seen.js';
import { TwoSuns } from '../features/two_suns.js';
import { Pool } from '../features/pool.js';
import { PhotoLight } from '../light/photo.js';
import { MeshBVH } from 'three-mesh-bvh';

export const HOUSE = {
  probeOutside: [0, 5, 20],
  cut: { above: 2.1, steps: {} },
  /** at: where the pool sees the building from, wall: x of the wall it mirrors (towards -x), tint: colour of the water */ pool: { at: [0, 0, 0], wall: -1e5, tint: [0.3, 0.62, 0.66] },
  /** line of flames: height in metres, turned by degrees */ flame: { height: 0.3, turn: 180 },
  /** names of objects of the site that the dollhouse view leaves out */ neighbours: null,
  /** half the size of the site in metres */ extent: 150,
};
export class HouseWorld extends mix(
  World,
  Rooms,
  Doors,
  Mirrors,
  Screens,
  FloorMirror,
  RoomProbes,
  Cutaway,
  Picking,
  SeenPass,
  TwoSuns,
  Pool,
  PhotoLight
) {
  constructor({ autoDoors = true, look, ...o } = {}, model = {}) {
    super(o, { ...model, looks: model.looks || { plain: { film: 0, mood: 0 } }, settings: merge(HOUSE, model.settings) });
    fewerCalls(this.renderer);
    this.autoDoors = autoDoors;
    this.lookName = this.photo.look || Object.keys(this.model.looks)[0];
    this._wantLook = look;
    this.room = null;
    this.exposure = 1;
    this.objects = new Map();
    this.doors = new Map();
    this.rooms = {};
    this.groups = {};
    this.mirrors = [];
    this.fans = [];
    this.neighbours = [];
    this.screens = new Map();
    this.visibleRooms = new Set();
    this.lampLevels = {};
    Object.assign(this.u, {
      uDOut: { value: V3(1, 1, 1) },
      uNOut: { value: V3(1, 1, 1) },
      uOver: { value: 0.15 },
      uSunIn: { value: 1 },
      uOutK: { value: 1 },
      uSeen: { value: 1 },
      uBlind: { value: 0 },
      uMood: { value: 0 },
      tPl: { value: null },
      uPlM: { value: new THREE.Matrix4() },
      uPl: { value: new THREE.Vector2(0, -99) },
      tCube: { value: null },
      uCubeOn: { value: 0 },
      uCubePos: { value: V3(...this.set.pool.at) },
      uWall: { value: this.set.pool.wall },
      uHaze: { value: V3(0.6, 0.7, 0.8) },
      uSunCol: { value: V3(4, 4, 4) },
      uAmb: { value: V3(0.4, 0.4, 0.4) },
      uFlat: { value: 0 },
      uGlow: { value: 0 },
      uHalo: { value: 0.22 },
      uWC: { value: V3(0, 0, 0) },
    });
    this.winU = {};
    this._shadowDirty = 2;
    this._roomPics = new Map();
  }
  object(name) {
    return this.objects.get(name);
  }
  materialTable() {
    return this._matCache;
  }
  // ------------------------------------------------------------------ loading
  async _load() {
    const M = (this.manifest = await this._fetch('house.json', 'json'));
    this._plan(M);
    this.places = M.exterior.spawns;
    this.seats = M.exterior.seats;
    this.u.uSunDir.value.fromArray(M.sun.direction);
    const [ranges, light] = await Promise.all([this._fetch('lm/ranges.json', 'json'), this._fetch('lm/rooms.json', 'json')]);
    this._ranges = ranges;
    this._balance(light);
    const files = Object.entries(M.files);
    let done = 0;
    const mats = M.materials,
      total =
        files.length +
        2 +
        M.atlases * 2 +
        new Set([
          'imperfection_r',
          ...Object.values(mats)
            .flatMap(m => [m.map, m.normalMap, m.roughnessMap])
            .filter(Boolean),
        ]).size;
    const tick = l => this.onProgress(0.93 * Math.min(1, ++done / total), l);
    await this._openTextures();
    await this._skyPictures();
    tick('Sky');
    // textures
    const names = new Set();
    for (const m of Object.values(M.materials)) for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k]) names.add(m[k]);
    names.add('imperfection_r');
    this.tex = {};
    const late = (this._late = []),
      blank = (n, lm) => {
        const t = new THREE.DataTexture(new Uint8Array(/_n$/.test(n) && !lm ? [128, 128, 255, 255] : [128, 128, 128, 255]), 1, 1);
        if (lm) t.channel = 1;
        else t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.needsUpdate = true;
        return t;
      };
    for (const n of names) this.tex[n] = blank(n);
    const load = async (n, path) => {
      const x = await this._matTex(n, path).catch(e => {
        console.warn('texture missing, plain stand-in used:', n);
        const t = new THREE.DataTexture(new Uint8Array(/_n$/.test(n) ? [128, 128, 255, 255] : [200, 200, 200, 255]), 1, 1);
        t.needsUpdate = true;
        return t;
      });
      late.push(['tex:' + n, x]);
      tick('Materials');
    };
    await MeshoptDecoder.ready;
    const glbs = files.map(async ([k, f]) => [
        k,
        parseGLB(
          await this._gz(f).then(b => {
            tick('Geometry');
            return b;
          })
        ),
      ]),
      coll = this._gz('collider.bin');
    const seen = M.seen === false ? null : this._gz('seen.bin').catch(e => {
      console.warn('no visibility table, everything is drawn', e.message);
      return null;
    });
    const jobs = [],
      start = Promise.all([...glbs, coll]).then(() => {
        for (const n of names) jobs.push(load(n, `tex/s/${n}.ktx2`));
        for (const j of lmJobs) jobs.push(j());
        this._lateAll = jobs.length;
        return Promise.all(jobs);
      }),
      lmJobs = [];
    this._texReady = start;
    start.catch(() => {}); /* the error is reported where it is awaited */
    this.lm = [];
    for (let i = 0; i < M.atlases; i++)
      for (const L of ['D', 'N']) {
        (this.lm[i] ||= {})[L] = blank(L, true);
        lmJobs.push(() =>
          this._lmTex(`lm/s/${i}_${L}.ktx2`).then(t => {
            late.push([`lm:${i}_${L}`, t]);
            tick('Baked lighting');
          })
        );
        this.lm[i]['r' + L] = r => ranges[`${i}_${L}`] * (ranges[`${i}_${L}|${r}`] ?? 1);
      }
    const parsed = await Promise.all(glbs);
    this._collider(new Float32Array(await coll));
    tick('Collision');
    this._matCache = new Map();
    for (const [, p] of parsed) {
      this._ingest(p);
      await new Promise(r => setTimeout(r));
    }
    this._halos();
    this._windows();
    {
      const b = await seen;
      this.seen = null;
      try {
        if (b) this.seen = new SeenTable(this, b);
      } catch (e) {
        console.warn('visibility table unreadable, everything is drawn', e.message);
      }
    }
    this._environment();
    this._doors();
    this._post();
    this.setTime(this.time, true);
    this.resize();
    this.teleport(this.set.start || Object.keys(this.places)[0] || Object.keys(this.rooms)[0]);
    await this._warm();
    if (this._wantLook && this._wantLook !== this.lookName) this.setLook(this._wantLook);
    this.onProgress(1, 'Ready');
  }
  /**
   * Build every shader and upload every mesh behind the loading bar, so that nothing has to be compiled while walking.
   * All materials already have their final set-up here (reflections, sun, shadows): changing any of that later would make the browser rebuild them, which freezes the page for seconds.
   */
  async _warm() {
    const r = this.renderer,
      rt = this.composer.renderTarget1,
      gl = r.getContext(),
      vis = this._saveVis();
    const grey = new THREE.Scene();
    grey.background = new THREE.Color(0.35, 0.36, 0.38);
    this._envNone = this.pmrem.fromScene(grey, 0, 0.1, 10, { size: this.q.probe });
    const all = [...this._matCache.values(), ...this._farMats];
    for (const m of all)
      if (!m.envMap) {
        m.envMap = this._envNone.texture;
        m.userData.hadEnv = true;
        m.needsUpdate = true;
      }
    this._showOnly(new Set(Object.keys(this.groups)));
    this.outdoor.visible = true;
    const flame = this.flame?.visible;
    if (this.flame) this.flame.visible = true;
    if (this.screens.size) {
      const s = this.screens.values().next().value,
        tv = new THREE.Mesh(s.mesh.geometry, this._tvMaterial());
      tv.visible = false;
      tv.name = 'tv shader';
      this.scene.add(tv);
    }
    this._updateMirror();
    this.reflector.visible = false;
    this._mergeCasters();
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.updateMatrixWorld(true);
    r.setRenderTarget(rt);
    const mats = r.compile(this.scene, this.camera);
    if (this.climb) {
      const S = new THREE.Scene(),
        g = new THREE.PlaneGeometry(2, 2).deleteAttribute(
          'normal'
        ) /* like the full-screen triangle they are drawn with, or they would be built again */,
        B = this.bloom;
      for (const m of [
        this.ao.gen,
        this.ao.blur,
        this.ao.mix,
        B.materialHighPassFilter,
        ...B.separableBlurMaterials,
        B.compositeMaterial,
        B.blendMaterial,
      ])
        S.add(new THREE.Mesh(g, m));
      r.compile(S, this.camera);
    }
    r.setRenderTarget(null);
    const P = r.info.programs,
      n = P.length;
    gl.flush();
    for (let left = n; left > 0;) {
      left = P.filter(p => !p.isReady()).length;
      if (!this._late || this._late.length >= this._lateAll) this.onProgress(0.93 + 0.05 * (1 - left / n), 'Preparing materials');
      if (left) await nap(30);
    }
    for (let i = 0, t = performance.now(); i < P.length; i++) {
      P[i].getUniforms();
      P[i].getAttributes();
      if (performance.now() - t > 40) {
        await nap(0);
        t = performance.now();
      }
    }
    await this._texReady;
    this._packs = {};
    {
      const mats = [...this._matCache.values(), ...this._farMats];
      for (const [k, x] of this._late) this._swapTex(k, x, mats);
      this._late = null;
    }
    // one tiny frame per group with everything in view: meshes, light maps and textures reach the graphics card now
    const [cx, , cz] = this.photo.shadow.center,
      R = this.set.extent,
      cam = new THREE.OrthographicCamera(-R, R, R, -R, 0.1, 2000),
      small = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: this.q.msaa });
    if (this.q.ao) small.depthTexture = new THREE.DepthTexture(16, 16, THREE.UnsignedIntType);
    cam.position.set(cx, 500, cz);
    cam.lookAt(cx, 0, cz);
    cam.updateMatrixWorld();
    const K = Object.keys(this.groups);
    this._shadowDirty = 1;
    for (let i = 0; i < K.length; i += 12) {
      const set = new Set(K.slice(i, i + 12));
      for (const k in this.groups) this.groups[k].visible = set.has(k);
      this.outdoor.visible = !i;
      this.reflector.visible = !i;
      this.reflector.frustumCulled = !!i;
      r.setRenderTarget(small);
      r.render(this.scene, cam);
      this.onProgress(0.98 + (0.02 * i) / K.length, 'Preparing rooms');
      await nap(0);
    }
    r.setRenderTarget(null);
    small.dispose();
    this.reflector.visible = false;
    this.reflector.frustumCulled = true;
    if (this.flame) this.flame.visible = flame;
    this._restoreVis(vis);
    this._visDirty = true;
    this.settle(1);
  }
  _ingest({ g, acc }) {
    const buckets = new Map();
    const matName = i => g.materials[i].name;
    const pair = (this._pairs ||= new Map((this.manifest.doors || []).map(d => [d.object.match(/^door\d+/)?.[0] ?? d.object, 'D|' + d.rooms.join('|')])));
    const visit = (ni, room) => {
      const n = g.nodes[ni];
      if (n.extras?.room && n.children) room = n.extras.room;
      if (n.mesh !== undefined) {
        const e = n.extras,
          grp = pair.get(n.name.match(/^door\d+/)?.[0] ?? n.name) || room,
          info = {
            name: n.name,
            room,
            group: grp,
            category: e.category,
            meta: e.meta || {},
            dyn: e.dyn || null,
            box: new THREE.Box3(),
            parts: [],
            node: null,
          };
        this.objects.set(n.name, info);
        const own = !!e.dyn || e.category === 'mirror';
        if (own) {
          info.node = new THREE.Group();
          info.node.name = n.name;
          if (n.translation) info.node.position.fromArray(n.translation);
          info.node.userData.object = n.name;
          this._group(grp).add(info.node);
        }
        for (const p of g.meshes[n.mesh].primitives) {
          const mat = matName(p.material);
          if (e.category === 'ocean') continue;
          const A = {};
          for (const [k, i] of Object.entries(p.attributes)) A[k] = acc(i);
          const I = acc(p.indices);
          const P = A.POSITION;
          info.box.union(new THREE.Box3(V3(...P.min), V3(...P.max)));
          const solo = own || mat === 'screen' || mat === 'poolwater' || e.category === 'flame';
          const nb = room === 'SITE' && this.set.neighbours?.test(n.name);
          const key = solo ? `${n.name}|${mat}` : `${mat}|${room}|${e.atlas ?? -1}|${grp}${nb ? '|nb' : ''}`;
          let b = buckets.get(key);
          if (!b)
            buckets.set(
              key,
              (b = { mat, room, grp, atlas: e.atlas ?? -1, solo: solo ? info : null, own, nb, items: [], nv: 0, ni: 0, cat: e.category })
            );
          b.items.push({ A, I, info });
          b.nv += P.count;
          b.ni += I.count;
        }
        if (n.translation) info.box.translate(V3(...n.translation));
      }
      for (const c of n.children || []) visit(c, room);
    };
    for (const s of g.scenes[0].nodes) visit(s, null);
    for (const b of buckets.values()) {
      const pos = new Float32Array(b.nv * 3),
        nor = new Int8Array(b.nv * 4),
        uv = new Float32Array(b.nv * 2),
        uv1 = b.atlas >= 0 ? new Uint16Array(b.nv * 2) : null,
        idx = new Uint32Array(b.ni);
      let v = 0,
        i = 0;
      for (const { A, I, info } of b.items) {
        pos.set(A.POSITION.array, v * 3);
        nor.set(A.NORMAL.array, v * 4);
        uv.set(A.TEXCOORD_0.array, v * 2);
        if (uv1 && A.TEXCOORD_1) uv1.set(A.TEXCOORD_1.array, v * 2);
        for (let k = 0; k < I.count; k++) idx[i + k] = I.array[k] + v;
        info.parts.push({ mesh: null, start: i, count: I.count, bucket: b });
        v += A.POSITION.count;
        i += I.count;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const ib = new THREE.InterleavedBuffer(nor, 4);
      geo.setAttribute('normal', new THREE.InterleavedBufferAttribute(ib, 3, 0, true));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      if (uv1) geo.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2, true));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      const mat = this._material(b.mat, b.room, b.atlas, this._doorPair(b.grp, b.room), b.grp);
      const m = new THREE.Mesh(geo, mat);
      m.name = b.solo ? b.solo.name : `${b.room}:${b.mat}`;
      const tr = mat.transparent;
      m.castShadow = !tr && b.mat !== 'mirror' && b.cat !== 'terrain';
      m.receiveShadow = !tr;
      if (tr) m.renderOrder = 5;
      m.userData = {
        room: b.room,
        items: b.items.map((q, k) => ({ info: q.info, part: q.info.parts.find(p => p.bucket === b && p.mesh === null) })),
      };
      for (const q of m.userData.items) q.part.mesh = m;
      (b.own ? b.solo.node : this._group(b.grp)).add(m);
      m.matrixAutoUpdate = b.own;
      if (b.nb) this.neighbours.push(m);
      if (!b.own) {
        let a = 0,
          E = 0;
        for (let k = 0; k < b.ni; k += 3) {
          const p = idx[k] * 3,
            q = idx[k + 1] * 3,
            r = idx[k + 2] * 3,
            x1 = pos[q] - pos[p],
            y1 = pos[q + 1] - pos[p + 1],
            z1 = pos[q + 2] - pos[p + 2],
            x2 = pos[r] - pos[p],
            y2 = pos[r + 1] - pos[p + 1],
            z2 = pos[r + 2] - pos[p + 2];
          E = Math.hypot(y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2) / 2;
          a += E;
        }
        m.userData.area = a;
      }
      if (b.mat === 'mirror' && b.solo) this._addMirror(m, b.solo);
      if (b.mat === 'screen') {
        this._screen(m, b.solo);
        this._addMirror(m, b.solo);
        this.mirrors[this.mirrors.length - 1].tv = b.solo.name;
      }
      if (b.cat === 'flame') this._flame(m);
      if (b.solo?.dyn?.type === 'spin') this.fans.includes(b.solo) || this.fans.push(b.solo);
    }
  }
  async _matTex(n, path) {
    const t = await this._ktx(path);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = this.q.aniso;
    if (!/_(n|r)$/.test(n)) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  async _lmTex(path) {
    const t = await this._ktx(path);
    t.channel = 1;
    t.anisotropy = 4;
    return t;
  }
  _swapTex(k, x, mats) {
    const [t, n] = k.split(':');
    this.renderer.initTexture(x);
    if (t === 'lm') {
      const [i, L] = n.split('_'),
        old = this.lm[i][L];
      this.lm[i][L] = x;
      for (const m of mats)
        if (m.userData.atlas === +i) {
          if (L === 'D') m.lightMap = x;
          else m.userData.own[{ N: 'uN', dD: 'uDirD', dN: 'uDirN' }[L]].value = x;
        }
      old?.dispose();
    } else {
      const old = this.tex[n];
      this.tex[n] = x;
      for (const m of mats) for (const s of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) if (m[s] === old) m[s] = x;
      if (n === 'imperfection_r') for (const m of mats) if (m.userData.own?.tImp) m.userData.own.tImp.value = x;
      old.dispose();
    }
  }
  /** a graphics card that has run out of memory freezes for a moment at every doorway, while our own work per frame stays short. Seen often enough, the textures and light maps go back to their light versions. Fires 'lightened' */
  _watchMemory(ms, work) {
    const w = (this._mem ||= { hits: [], n: 0 });
    if (this._lean || !this._full?.size || document.hidden || ++w.n < 200 || ms < 170 || ms > 5000 || work > 90) return;
    const now = performance.now();
    w.hits.push(now);
    while (now - w.hits[0] > 15000) w.hits.shift();
    if (w.hits.length >= 8) this.lighten();
  }
  async lighten() {
    if (this._lean) return;
    this._lean = true;
    const mats = [...this._matCache.values()].filter(m => m.userData.room),
      jobs = [...(this._full || [])].filter(k => !/_d[DN]$/.test(k)).sort((a, b) => /^lm/.test(b) - /^lm/.test(a));
    this.dispatchEvent({ type: 'lightened' });
    for (const k of jobs) {
      const [t, n] = k.split(':');
      try {
        this._swapTex(k, t === 'lm' ? await this._lmTex(`lm/m/${n}.ktx2`) : await this._matTex(n, `tex/s/${n}.ktx2`), mats);
        this._full.delete(k);
      } catch (e) {
        console.warn('kept', k, e.message);
      }
    }
    this._packs = {};
  }
  /** Stream full-resolution lighting and textures in the background, nearest rooms first. Fires 'streamed' when done. */
  async streamFull({ lighting = this.q.fullLight, textures = this.q.fullTex, parallel = 3 } = {}) {
    const mats = [...this._matCache.values()].filter(m => m.userData.room),
      done = (this._full ||= new Set()),
      todo = new Set();
    if (lighting)
      for (let i = 0; i < this.manifest.atlases; i++)
        for (const L of lighting === 'm' ? ['N', 'D'] : ['N', 'D', 'dD', 'dN']) todo.add(`lm:${i}_${L}`);
    if (textures) for (const n in this.tex) todo.add('tex:' + n);
    for (const d of done) todo.delete(d);
    const total = todo.size;
    const pick = () => {
      const vis = mats.filter(m => this.visibleRooms.has(m.userData.room));
      let best = null,
        bs = -1;
      for (const k of todo) {
        const [t, n] = k.split(':');
        const u = vis.filter(m => (t === 'lm' ? m.userData.atlas === parseInt(n) : m.userData.tex.includes(n))).length;
        const s = u * (t === 'lm' ? 3 : 1) + (t === 'lm' ? 2 : 0);
        if (s > bs) {
          bs = s;
          best = k;
        }
      }
      return best;
    };
    const worker = async () => {
      while (todo.size && !this.disposed && !this._lean) {
        const k = pick();
        todo.delete(k);
        const [t, n] = k.split(':');
        try {
          const x = t === 'lm' ? await this._lmTex(`lm/${lighting === 'm' ? 'm/' : ''}${n}.ktx2`) : await this._matTex(n, `tex/${n}.ktx2`);
          if (this._lean) {
            x.dispose();
            break;
          }
          this._swapTex(k, x, mats);
          done.add(k);
          this.dispatchEvent({ type: 'streaming', done: total - todo.size, total });
        } catch (e) {
          console.warn('Kept the light version of', n, e.message);
        }
        await nap(30);
      }
    };
    await Promise.all(Array.from({ length: parallel }, worker));
    this.dispatchEvent({ type: 'streamed' });
  }
  _collider(a) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(a, 3));
    g.boundsTree = new MeshBVH(g);
    this.collider = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ wireframe: true, color: 0x33ff88 }));
    this.collider.name = 'collider';
  }
  /** everything that never moves casts its shadow from two merged meshes (layer 31, seen by the shadow pass only): two draw calls instead of some 1800 */
  _mergeCasters() {
    const sets = [[], []];
    this.root.updateMatrixWorld(true);
    this.root.traverse(m => {
      if (
        m.isMesh &&
        m.castShadow &&
        !m.matrixAutoUpdate &&
        m.geometry.index &&
        !m.material.alphaTest &&
        !m.material.shadowSide &&
        !this.neighbours.includes(m) &&
        m.matrixWorld.equals(this.root.matrixWorld)
      )
        sets[+(m.material.side === THREE.DoubleSide)].push(m);
    });
    this._casters = new Map();
    for (const [d, L] of sets.entries()) {
      if (!L.length) continue;
      let nv = 0,
        ni = 0;
      for (const m of L) {
        nv += m.geometry.attributes.position.count;
        ni += m.geometry.index.count;
      }
      const pos = new Float32Array(nv * 3),
        idx = new Uint32Array(ni);
      let v = 0,
        i = 0;
      const g = new THREE.BufferGeometry();
      for (const m of L) {
        const I = m.geometry.index.array;
        pos.set(m.geometry.attributes.position.array, v * 3);
        for (let k = 0; k < I.length; k++) idx[i + k] = I[k] + v;
        this._casters.set(m, { g, at: i });
        v += m.geometry.attributes.position.count;
        i += I.length;
        m.castShadow = false;
      }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.computeBoundingSphere();
      g.computeBoundingBox();
      const M = new THREE.Mesh(
        g,
        new THREE.MeshBasicMaterial({ side: d ? THREE.DoubleSide : THREE.FrontSide, colorWrite: false, depthWrite: false })
      );
      M.name = 'shadow casters';
      M.layers.set(31);
      M.castShadow = true;
      M.matrixAutoUpdate = false;
      M.raycast = () => {};
      this.scene.add(M);
    }
  }
  // ------------------------------------------------------------------ surroundings
  _environment() {
    this._makeSuns();
    this.outdoor = new THREE.Group();
    this.outdoor.name = 'outdoor';
    this.scene.add(this.outdoor);
    this._farMats = [];
    this.model.scenery?.(this);
    /** behind the windows of rooms that are too far away to be drawn: plain, and with a blind */
    this._cardMat = [0x0b0d0f, 0x55585a].map(color => new THREE.MeshStandardMaterial({ color, roughness: 0.04, side: THREE.DoubleSide }));
    this._farMats.push(...this._cardMat);
    this.scene.fog = new THREE.FogExp2(0xffffff, 0.001);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
  }
  // ------------------------------------------------------------------ movement
  /** teleport to a room id, a place outdoors (house.json: exterior.spawns), or {position:[x,y,z], yaw, pitch} */
  teleport(t) {
    const E = this.places;
    const s = typeof t === 'string' ? this.rooms[t]?.spawn || E[t] : t;
    if (!s) return false;
    if (this.mode === 'orbit') this.setMode('walk');
    this._lens(0);
    const p = this.player;
    p.pos.fromArray(s.position);
    p.vel.set(0, 0, 0);
    p.yaw = (s.yaw || 0) * D2R;
    p.pitch = (s.pitch ?? -4) * D2R;
    p.eyeY = null;
    if (this.mode === 'fly') p.pos.y += p.eye;
    this.fov = 68;
    this._place(0);
    this._visDirty = true;
    this._snapExp = true;
    this.dispatchEvent({ type: 'teleport', target: t });
    return true;
  }
  /** 'walk' | 'fly' | 'orbit' (dollhouse view) */
  setMode(m) {
    this._lens(0);
    const p = this.player,
      O = this.set.orbit;
    if (m === this.mode) return;
    if (m === 'orbit') {
      this.orbit ||= { yaw: O.yaw * D2R, pitch: O.pitch * D2R, dist: O.dist, target: V3(...O.target) };
      this.orbitTime = this.preset;
      this._warmCut();
    }
    if (this.mode === 'orbit') {
      this.setCutaway(null);
      this.fov = 68;
    }
    if (m === 'fly' && this.mode === 'walk') p.pos.y += p.eye;
    if (m === 'walk' && this.mode === 'fly') p.pos.y -= p.eye;
    this.mode = m;
    for (const n of this.neighbours) n.visible = m !== 'orbit';
    this.u.uFlat.value = +(m === 'orbit');
    this._shadowDirty = 1;
    p.vel.set(0, 0, 0);
    p.eyeY = null;
    this._visDirty = true;
    this._snapExp = true;
    this.dispatchEvent({ type: 'modechange', mode: m });
  }
  /** the view has changed at once: visible rooms, brightness and balance follow at once */
  _jumped() {
    this._visDirty = true;
    this._snapExp = true;
  }
  /** rooms seen through openings that are not in the plan: `open(rooms, start)` of the model */
  _alsoOpen(out, start) {
    this.model.open?.(out, start);
  }
  /** the room in front of the cab: `liftRoom(floor)` of the model */
  _cabRoom(v) {
    if (!this.elevatorPlan || !this.inElevator(v)) return null;
    const d = this.floors.map(y => Math.abs(v.y - 0.5 - y));
    return this.model.liftRoom?.(d.indexOf(Math.min(...d))) ?? null;
  }
  _castAgain() {
    this._shadowDirty = 1;
  }
  _probeLight(room) {
    if (room === 'EXT') return null;
    const seen = this.u.uSeen.value,
      G = this._saveGains();
    this.u.uSeen.value = 1;
    this._applyGains(room);
    return () => {
      this.u.uSeen.value = seen;
      this._restoreGains(G);
    };
  }
  _probeStrength(m) {
    return m.alphaTest ? (this.preset.veg ?? 1) : 1;
  }
  frame(fixed) {
    const t0 = performance.now();
    super.frame(fixed);
    if (this.adaptive && fixed === undefined) {
      const e = performance.now();
      this._watchMemory(t0 - (this._t0 ?? t0), this._w0 ?? 0);
      this._t0 = t0;
      this._w0 = e - t0;
    }
  }
  _tick(dt) {
    if (this.mode !== 'orbit' && !this.seated) this._move(dt);
    if (this.seated && (this.input.x || this.input.z)) this.stand();
    this._updateDoors(dt);
    this._place(dt);
    this.camera.updateMatrixWorld();
    for (const f of this.fans) if (this.visibleRooms.has(f.room)) f.node.rotation.y += dt * f.dyn.speed;
    this._runUpdates(dt);
    this.scene.updateMatrixWorld();
    this._visibility();
    this._light(dt);
    if (this._shadowDirty) {
      this._shadowDirty--;
      const v = this._saveVis();
      this._showOnly(new Set(Object.keys(this.groups)));
      this.renderer.shadowMap.needsUpdate = true;
      this.sun.shadow.needsUpdate = true;
      const rt = (this._srt ||= new THREE.WebGLRenderTarget(4, 4));
      const l = this.camera.clone();
      l.layers.enable(31);
      l.far = 0.07;
      l.updateProjectionMatrix();
      this.renderer.setRenderTarget(rt);
      this.renderer.render(this.scene, l);
      this.renderer.setRenderTarget(null);
      this._restoreVis(v);
    }
    this._probeStep(1);
    this._updateMirror();
    this._updatePlanar();
    if (this.reflector.visible) this._drawMirror();
    this.composer.render(dt);
  }
  /** finish all pending work for the current view (used for screenshots) */
  settle(k = 4) {
    for (let i = 0; i < k; i++) {
      this.frame(0.016);
      this._probeStep(99);
    }
    this._snapExp = true;
    this.frame(0.016);
  }
}
