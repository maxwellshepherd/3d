import * as THREE from 'three';
import { World } from '../core/world.js';
import { fewerCalls, sortByShader } from '../core/render.js';
import { V3, D2R, mix, merge, nap, uni } from '../core/util.js';
import { Scene } from '../features/scene.js';
import { States } from '../features/states.js';
import { Plants } from '../features/plants.js';
import { Sun } from '../features/sun.js';
import { Reflections } from '../features/reflections.js';
import { Panes } from '../features/panes.js';
import { Water } from '../features/water.js';
import { Movers } from '../features/movers.js';
import { LayeredLight } from '../light/layers.js';

const { smoothstep } = THREE.MathUtils;
/** settings of this kind of world, on top of those in core/world.js */
export const LAYERED = {
  far: 16000,
  /** metres [x0,x1,y0,y1,z0,z1]. near: fine shadows round the house, far: coarse ones for everything. spots: { name: { box, when(place, active) } } other places that get the fine map while one stands there */
  shadow: { near: [-20, 20, -2, 10, -20, 20], far: [-80, 80, -10, 15, -80, 80], spots: {} },
  /** where the pictures for reflections are taken: near = by the main windows (one per state), far = from the garden, side = an optional third */
  reflect: { near: [0, 1.6, 8], far: [0, 3, 20], side: null },
  /** the true mirror image in windows: which material, and how far from reflect.near */
  mirror: { material: 'glass', radius: 17 },
  /** merge: far things of one kind in one draw call; sod: grass that is left out beyond 32 m */
  plants: { merge: null, sod: null },
  /** kind 'water' in the scene, or materials by name. shore: x of a straight shore line when the scene has none. still: a pond, see features/water.js */
  water: { material: null, shore: -1000, still: null },
  /** half the width of the area that is drawn once behind the loading bar, metres */
  extent: 150,
};
/**
 * The world outside: a house from all sides, garden, water. worlds/rooms.js adds rooms to it. Light is baked in three layers (open sky, bounced sun, lamps), so every time of day comes from one bake,
 * and a place can exist in two states (before / after). Files: docs/format.md. Settings: docs/model-settings.md.
 */
export class LayeredWorld extends mix(World, Scene, States, Plants, Sun, Reflections, Panes, Water, Movers, LayeredLight) {
  constructor({ state = 'before', look, sources = false, ...o } = {}, model = {}) {
    super(o, { ...model, settings: merge(LAYERED, model.settings) });
    this.sources = sources;
    fewerCalls(this.renderer);
    sortByShader(this.renderer);
    this.scene.fog = new THREE.FogExp2(0xffffff, 1e-4);
    /** 'fly' or 'walk': how places are entered; follows the visitor's last choice */ this.roam = this.set.roam;
    this.state = state;
    this.states = ['before', 'after'];
    this._k = +(state === 'after');
    this.lookName = look || Object.keys(model.looks)[0];
    this.lamps = null;
    this.objects = [];
    this.mats = new Map();
    this.cells = [];
    Object.assign(this.u, {
      uCloud: uni(1),
      uYard: uni(0),
      uLift: uni(0),
      tCloud: uni(null),
      uMirK: uni(0),
      uMirM: uni(new THREE.Matrix4()),
      uMirP: uni(new THREE.Vector4()),
      tMir: uni(null),
      uState: uni(this._k),
      uSunW: uni([1, 0, 1]),
      tShore: uni(null),
      uFog: uni(1e-4),
      uWater: uni(V3(1, 1, 1)),
      uSkyL: uni(V3(1, 1, 1)),
      uVeg: uni(V3(0, 0, 0)),
      uVegK: uni(new THREE.Vector4(1, 1, 0, 1)),
      uSunL: uni(V3(1, 1, 1)),
      uLampL: uni(0),
      uFire: uni([new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)]),
      tDeckB: uni(null),
      tDeckA: uni(null),
      tOut: uni(null),
      tSouth: uni(null),
      tEnvA: uni(null),
      uDeckPos: uni(V3(...this.set.reflect.near)),
      uTintG: uni(0.2),
    });
    this.u.uSat.value = 1.04;
    this.u.uFilm.value = 0.85;
  }
  /** every surface material, for tools and tests */
  materialTable() {
    return this.mats;
  }
  _isWater(name) {
    return this.set.water.material?.test(name) || this.M.mats[name]?.kind === 'water';
  }
  async _load() {
    let done = 0,
      total = 12,
      top = 0;
    const tick = l => {
        top = Math.max(top, 0.9 * Math.min(1, ++done / total));
        this.onProgress(top, l);
      },
      then = l => b => {
        tick(l);
        return b;
      };
    const bin = this._gz('scene.bin').then(then('Geometry')),
      il = this._gz('ilight.bin').catch(() => null),
      json = this._fetch('scene.json', 'json');
    bin.catch(() => {}); /* reported where it is awaited */
    const [M, L] = await Promise.all([json, this._fetch('lm/lm.json', 'json').catch(() => ({ range: { sky: 1, sun: 1, lamp: 1 }, maps: [] }))]);
    this.M = M;
    this.L = L;
    this.views = { ...M.views, ...this.model.views };
    if (M.states) this.states = M.states;
    if (!this.states.includes(this.state)) {
      this.state = 'before';
      this._k = 0;
    }
    const coll = this.states.map(s => this._gz(`coll_${s}.bin`).then(then('Geometry')));
    coll.forEach(c => c.catch(() => {}));
    await this._openTextures();
    const names = new Map();
    for (const m of Object.values(M.mats)) for (const k of ['map', 'nrm', 'rtex']) if (m[k]) names.set(m[k], k);
    total = names.size + L.maps.length + 4 + this.states.length;
    this.texKind = names;
    const dot = (...c) => {
      const t = new THREE.DataTexture(new Uint8Array(c), 1, 1);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.needsUpdate = true;
      return t;
    };
    this.tex = {};
    for (const [n, k] of names) this.tex[n] = k === 'nrm' ? dot(128, 128, 255, 255) : dot(150, 150, 150, 255);
    this.skyU = {};
    this.lmU = {};
    for (const n of L.maps) this.lmU[n] = uni(dot(120, 120, 120, 255));
    this._none = dot(0, 0, 0, 255);
    await this._skyPictures();
    tick('Sky');
    const late = [],
      job = (kind, n, path, set, l) =>
        this._ktx(path)
          .then(t => late.push([kind, n, set(t)]))
          .catch(e => console.warn(kind === 'lm' ? 'light map missing' : 'texture missing, plain stand-in used:', n, e.message))
          .then(() => tick(l)),
      jobs = [
        ...[...names.keys()].map(n => job('tex', n, `tex/s/${n}.ktx2`, t => this._setTex(t, n), 'Materials')),
        ...L.maps.map(n => job('lm', n, `lm/s/${n}.ktx2`, t => this._setLm(t, n), 'Light')),
      ];
    this.bin = new Uint8Array(await bin);
    this._ilight(await il);
    this._shore();
    await this._ingest();
    this._cells();
    this.colliders = {};
    for (const [i, s] of this.states.entries()) {
      this.colliders[s] = this._collider(await coll[i]);
      await nap(0);
    }
    this.bin = null;
    this.setCloud(this.set.cloud ?? 1);
    this._lights();
    this._water();
    this._dynamics();
    this._fires();
    this._post();
    this.setLook(this.lookName);
    this.setTime(this.time);
    this._umbrellas(this.time === 'day', true);
    this._applyState();
    this.resize();
    this.teleport(this.set.start || M.start || Object.keys(this.views)[0]);
    await this._warm(jobs, late);
    this.onProgress(1, 'Ready');
  }
  /** go to a place of model.views by name, or to {position:[x,y,z], yaw, pitch, fov, mode, state} */
  teleport(t) {
    const s = typeof t === 'string' ? this._placeOf(t) : t;
    if (!s || !s.position?.every(Number.isFinite) || s.position.length !== 3) return false;
    if (s.state && s.state !== this.state) this.setState(s.state);
    const by = s.mode || this.roam;
    if (this.mode !== by) this.setMode(by);
    this.seated = null;
    const p = this.player;
    p.pos.fromArray(s.position);
    p.vel.set(0, 0, 0);
    p.yaw = (s.yaw || 0) * D2R;
    p.pitch = (s.pitch ?? -4) * D2R;
    p.eyeY = null;
    this._slide = null;
    const g = this._ground(p.pos.x, p.pos.y + 1.2, p.pos.z);
    if (Math.abs(g - p.pos.y) < 2.5) p.pos.y = g;
    if (by === 'fly') {
      p.pos.y += p.eye;
      p.atEye = true;
    } else p.atEye = false;
    this._roll = 0;
    this.fov = s.fov || 68;
    this._place(0);
    this._jumped();
    this.dispatchEvent({ type: 'teleport', target: t });
    return true;
  }
  _placeOf(name) {
    return Object.hasOwn(this.views, name) && this.views[name];
  }
  /** 'walk' | 'fly' | 'orbit' (bird's-eye view) */
  setMode(m) {
    const p = this.player,
      O = this.set.orbit;
    if (m === this.mode) return true;
    if (!['walk', 'fly', 'orbit'].includes(m)) return false;
    this._slide = null;
    if (m === 'orbit') {
      this.orbit ||= { yaw: O.yaw * D2R, pitch: O.pitch * D2R, dist: O.dist, target: V3() };
      this.orbit.target.set(...O.target);
    }
    // atEye: pos is the eye (flying), otherwise the feet; bird's-eye view leaves it alone
    let eye = null;
    if (m === 'fly' && !p.atEye) {
      p.pos.y += p.eye;
      p.atEye = true;
    }
    if (m === 'walk' && p.atEye) {
      eye = p.pos.y;
      const g = this._ground(p.pos.x, eye + 0.1, p.pos.z);
      p.pos.y = eye - g < 3.2 ? g : eye - p.eye;
      p.atEye = false;
    }
    this.mode = m;
    if (m !== 'orbit' && !this.onRails) this.roam = m;
    p.vel.set(0, 0, 0);
    p.eyeY = eye;
    if (m === 'walk') this._unstick();
    this.dispatchEvent({ type: 'modechange', mode: m });
    return true;
  }
  /** what lies underfoot, for the sound of steps: 'deck' | 'stone' | 'gravel' | 'carpet' | 'grass' */
  surface(x, y, z) {
    const own = this.model.underfoot?.(x, y, z);
    if (own) return own;
    const s = this.M.surf;
    if (!s) return 'grass';
    const i = Math.floor((x - s.x0) / s.c),
      j = Math.floor((z - s.z0) / s.c);
    return i < 0 || j < 0 || i >= s.nx || j >= s.nz ? 'grass' : ['grass', 'stone', 'gravel', 'deck', 'carpet'][+s.d[j * s.nx + i]];
  }
  _busy() {
    return (this._k !== 0 && this._k !== 1) || !!this._probeJob || !!this._streaming;
  }
  /** share of roof above the visitor, 0..1: the eye opens a little in the shade. Counts also what one looks into from just outside */
  _cover() {
    const c = this.camera.position,
      at = (this._covAt ||= V3(1e9, 0, 0)),
      y = this.player.yaw,
      key = Math.round(y * 6) + (this._k > 0.5 ? 1e4 : 0);
    if (c.distanceToSquared(at) < 0.04 && this._covS === key) return this._covN;
    at.copy(c);
    this._covS = key;
    const T = this.collider.geometry.boundsTree,
      R = new THREE.Ray(V3(), V3(0, 1, 0)),
      share = (a, b) => {
        let n = 0;
        for (const [x, z] of [
          [0, 0],
          [1.1, 0],
          [-1.1, 0],
          [0, 1.1],
          [0, -1.1],
        ]) {
          R.origin.set(a + x, c.y, b + z);
          if (T.raycastFirst(R, THREE.DoubleSide, 0, 6)) n++;
        }
        return n / 5;
      };
    return (this._covN = Math.max(share(c.x, c.z), 0.8 * share(c.x - 3.4 * Math.sin(y), c.z - 3.4 * Math.cos(y))));
  }
  _exposure(dt, fixed) {
    const p = this.preset,
      u = this.u;
    // a model can open the eye further in shaded parts of its garden: shade(world) sets u.uLift and returns how much brighter
    u.uYard.value = this.model.shade?.(this) || 0;
    const want =
      p.exp *
      this.model.looks[this.lookName].exp *
      (1 + (p.cover ?? 1.5) * (this.mode === 'orbit' ? 0 : this._cover()) * (1 - (p.lamp || 0) * 1.15)) *
      (1 + u.uYard.value) *
      (1 - 0.38 * (p.sky[0] ? 1 : 0) * smoothstep(this._towardSun(), 0.45, 0.93)); // the eye closes down when it looks into the sun
    this._exp =
      (fixed !== undefined && fixed >= 1) || !this._exp || this._expT !== this.time
        ? want
        : this._exp + (want - this._exp) * (1 - Math.exp(-dt * 1.6));
    this._expT = this.time;
    this.renderer.toneMappingExposure = this._exp * this.exposureBias * 1.414;
    const y = Math.min(u.uYard.value, 1),
      l = p.skyL;
    u.uSkyL.value.set(l[0] * (1 + 0.07 * y), l[1], l[2] * (1 - 0.15 * y)); // open shade: white balance of the eye
  }
  /** which place has the fine shadow maps */
  _shadowSpot() {
    const c = this.camera.position,
      S = this.set.shadow.spots;
    let spot = null;
    if (!this._probeJob && this.mode !== 'orbit') for (const n in S) if (!spot && S[n].when(c, this._spot === n)) spot = n; // reflections are always made with the maps at the house
    const after = !!spot && this._k > 0.5;
    if (spot === (this._spot || null) && after === !!this._farAfter) return;
    this._spot = spot;
    this._farAfter = after;
    this._aimFine();
    this._shadowSet = [0, 1, 2];
  }
  /** for RoomsWorld: doors before the camera is placed; rooms, their light and their mirrors before the picture is drawn */
  _before() {}
  _indoors() {}
  _tick(dt, fixed) {
    this._stateStep(dt);
    if (this.mode !== 'orbit' && !this.seated) this._move(dt);
    this._before(dt);
    this._runUpdates(dt);
    this._place(dt);
    this.camera.updateMatrixWorld();
    this._movers(dt);
    this._lod(this.camera.position);
    if (this._pxK) this._pxK.value = (2 * Math.tan((this.camera.fov * D2R) / 2)) / (this._h || 1080);
    this.scene.updateMatrixWorld();
    this._shadowSpot();
    if (this._shadowDirty) {
      this._shadowDirty = 0;
      this._shadowSet = null;
      this._shadows();
    } else if (this._shadowSet) {
      this._shadows(this._shadowSet);
      this._shadowSet = null;
    }
    this._exposure(dt, fixed);
    this._indoors(dt);
    if (this._probeJob && --this._probeWait < 0 && this._probeJob.next().done) this._probeJob = null;
    this._draw(dt);
  }
  /** finish all pending work for the current view (pictures, tests) */
  settle(n = 2) {
    for (const g of this.movers.values())
      if (g.type === 'umbrella' && g.k !== g.to) {
        g.k = g.to;
        this._pose(g);
        this._shadowSet = [0];
        this._shadowDirty = 3;
        this._probes();
      }
    this._k = +(this.state === 'after');
    this._applyState();
    this.frame(0.016);
    while (this._probeJob) if (this._probeJob.next().done) this._probeJob = null;
    this._exp = 0;
    this._snap = true;
    for (let i = 0; i < n; i++) this.frame(0.016);
    this._snap = false;
  }
  async _warm(jobs, late) {
    const r = this.renderer,
      gl = r.getContext(),
      rt = this.composer.renderTarget1,
      X = this.set.extent;
    this.scene.updateMatrixWorld(true);
    this.camera.layers.enableAll();
    r.setRenderTarget(rt);
    this.flames.forEach(f => {
      f.g.visible = true;
    });
    r.compile(this.scene, this.camera);
    r.setRenderTarget(null);
    const P = r.info.programs,
      n = P.length;
    gl.flush();
    for (let left = n; left > 0;) {
      left = P.filter(p => !p.isReady()).length;
      this.onProgress(0.9 + 0.05 * (1 - left / n), 'Preparing materials');
      if (left) await nap(30);
    }
    await Promise.all(jobs);
    this._packs = {};
    for (const [k, name, t] of late) this._swap(k, name, t);
    this.onProgress(0.96, 'Preparing light');
    this._shadows();
    this._shadowDirty = 0;
    await nap(0);
    // both states and every plant once in a tiny picture: everything reaches the graphics card now
    const cam = new THREE.OrthographicCamera(-X, X, X, -X, 0.1, 2000),
      small = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: this.q.msaa });
    small.depthTexture = new THREE.DepthTexture(16, 16, THREE.UnsignedIntType);
    cam.position.set(0, 500, 0);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    cam.layers.mask = 63;
    for (const l of [0, 1]) {
      for (const c of this.cells) {
        c.near = !l;
        this._show(c);
      }
      this.u.uState.value = 0.5;
      r.setRenderTarget(small);
      r.render(this.scene, cam);
      await nap(0);
    }
    r.setRenderTarget(null);
    small.dispose();
    for (const c of this.cells) c.near = undefined;
    this._lodAt = null;
    this.flames.forEach(f => {
      f.g.visible = f.on;
    });
    this._applyState();
    {
      const F = Object.values(this._fx);
      if (F.length) {
        for (const f of F) f.set(1);
        this.composer.render(0.016);
        for (const f of F) f.set(f.k);
        await nap(0);
      }
    } // effects that may come later are built now, not in the middle of a walk
    let i = 0;
    for (const _ of this._probeSlices()) {
      if (++i % 4 === 0) {
        this.onProgress(0.97 + (0.03 * i) / 24, 'Preparing reflections');
        await nap(0);
      }
    }
    this._probeJob = null;
    {
      const mask = this.camera.layers.mask;
      this.camera.layers.enableAll();
      r.setRenderTarget(rt);
      r.compile(this.scene, this.camera);
      r.setRenderTarget(null);
      this.camera.layers.mask =
        mask; /* the real reflections are larger than the grey stand-in: things out of view would get their shader for that only when first seen */
    }
    const k0 = this._k;
    this._k = 0.5;
    this.frame(0.016);
    this._k = k0;
    this._applyState();
    this.frame(0.016);
  }
  /** full-resolution light and textures in the background. Fires 'streamed' */
  async streamFull({ textures = true } = {}) {
    if (!this.q.full || !textures) {
      this.ktx.dispose();
      return this.dispatchEvent({ type: 'streamed' });
    }
    this._streaming = true;
    const todo = [...this.L.maps.map(n => ['lm', n]), ...[...this.texKind.keys()].map(n => ['tex', n])];
    const work = async () => {
      while (todo.length && !this.disposed) {
        const [k, n] = todo.shift();
        try {
          const t = await this._ktx(k === 'lm' ? `lm/${n}.ktx2` : `tex/${n}.ktx2`);
          this._swap(k, n, k === 'lm' ? this._setLm(t, n) : this._setTex(t, n));
        } catch (e) {
          console.warn('kept the light version of', n, e.message);
        }
        await nap(25);
      }
    };
    await Promise.all([work(), work(), work()]);
    this.ktx.dispose();
    this._streaming = false;
    this._streamed = true;
    this.dispatchEvent({ type: 'streamed' });
  }
  /** give everything back: stops drawing and frees the graphics memory */
  dispose() {
    this.disposed = true;
    this.stop();
    this.updates.clear();
    const T = new Set(),
      mats = new Set(this.mats.values());
    this.scene.traverse(o => {
      o.geometry?.dispose();
      o.shadow?.dispose?.();
      for (const m of [o.material].flat()) if (m) mats.add(m);
    });
    for (const m of mats) {
      for (const v of Object.values(m)) if (v?.isTexture) T.add(v);
      m.dispose();
    }
    for (const v of [
      ...Object.values(this.tex || {}),
      ...Object.values(this.lmU || {}).map(q => q.value),
      ...Object.values(this.u).map(q => q.value),
    ])
      if (v?.isTexture) T.add(v);
    T.forEach(t => t.dispose());
    this._cubes?.forEach(c => c.renderTarget.dispose());
    this._mir?.rt?.dispose();
    this._srt?.dispose();
    this._fade?.tex.dispose();
    this.composer?.dispose?.();
    this.ktx?.dispose();
    this.renderer.dispose();
  }
}
export { THREE };
