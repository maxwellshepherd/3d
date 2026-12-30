/**
 * Light of a HouseWorld: baked daylight and lamplight, balanced room by room like a bracketed listing photo.
 * The scene has two light maps per surface: D (day) and N (lamps). `light.level`, `contrast` and `room` in the times of day say how bright each room should look; the gains that reach this
 * are solved from the average light of the room (lm/rooms.json). What single surfaces do is in photo_surface.js. Settings: docs/house-world.md
 */
import * as THREE from 'three';
import { V3, clamp, merge } from '../core/util.js';
import { SURFACES, PROPERTIES, traitsOf, surfaceShader } from './photo_surface.js';
import { unknown } from '../core/settings.js';

/** settings of `light` in a model.js */
export const PHOTO_LIGHT = {
  /** rules for surfaces, after those of the engine */ surfaces: [],
  /** older models: doors between a dim and a bright room may show faint dots along their edges */ softEdges: false,
  /** the look to start with; the first of `looks` when empty */ look: null,
  /** the room whose balance all rooms share that open into it without a door */ main: null,
  /** rooms that always belong to these, linked or not */ open: [],
  /** { room: other }: this room takes the balance of the other one (a void over a hall) */ like: {},
  /** box around everything that throws shadows [x0,x1,y0,y1,z0,z1]; centre, distance and depth of the sun's camera */
  shadow: { box: [-20, 20, -2, 12, -20, 20], center: [0, 3, 0], distance: 120, back: 45 },
  /** place -> 0..1, how far one stands on the shaded side of the building (`street`, `shade` and the third `exp` of a time) */ shadeSide: () => 0,
  /** power: how strongly the panes of a room show in floors; legs: metres of air under the furniture of a room */ windows: { power: {}, legs: {} },
  /** names of lamps that polished surfaces mirror */ lamps: /_can_/,
  /** names of recessed lights that throw a soft ring on the ceiling */ spots: /_can_/,
  /** rooms without rings, their strength per room, and sloping ceilings { room: { ridge: z, top: height, slope, below } } */ halos: {
    not: null,
    power: {},
    sloped: {},
  },
};
const NO_CONTRAST = { value: new THREE.Vector4() },
  ONE = { value: 1 };

export const PhotoLight = Base =>
  class extends Base {
    get photo() {
      return (this._photoSet ||= (() => {
        const o = this.model.light || {},
          L = merge(PHOTO_LIGHT, o);
        L.halos = { ...PHOTO_LIGHT.halos, ...o.halos };
        unknown('light', o, Object.keys(PHOTO_LIGHT));
        for (const [what, v] of L.surfaces) unknown(`light.surfaces: the rule for ${what.name || what}`, v, PROPERTIES);
        L.rules = [...SURFACES, ...L.surfaces];
        return L;
      })());
    }
    // every room is lit like a bracketed listing photo: daylight and lamps are balanced per room; rooms that open into each other share the balance of the one you stand in
    _balance(light) {
      const L = this.photo;
      this._light0 = light;
      this.gains = {};
      this._target = {};
      const N = {};
      for (const [a, b] of this.manifest.links) {
        (N[a] ||= new Set()).add(b);
        (N[b] ||= new Set()).add(a);
      }
      this._linked = N;
      this._open = new Set();
      const q = L.main ? [L.main] : [];
      while (q.length) {
        const r = q.pop();
        if (this._open.has(r)) continue;
        this._open.add(r);
        q.push(...(N[r] || []));
      }
      for (const r of L.open) this._open.add(r);
      this._neutral = new THREE.DataTexture(new Uint8Array([85, 85, 85, 255]), 1, 1);
      this._neutral.needsUpdate = true;
    }
    gain(room) {
      return (this.gains[room] ||= {
        D: { value: V3(1, 1, 1) },
        N: { value: V3(1, 1, 1) },
        E: { value: 1 },
        C: { value: new THREE.Vector4(0, 0, 0.5, 0) },
      });
    }
    _solveGains() {
      const K = this.model.looks[this.lookName],
        p0 = K.room ? { ...this.preset.room, ...K.room(this.preset.room) } : this.preset.room,
        RL = this.preset.level || this.model.times.day?.level || {},
        L = c => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722,
        solve = (l, k = 1) => {
          const p = { ...p0, T: p0.T * k },
            d = L(l.d) + 1e-6,
            n = L(l.n) + 1e-6,
            gd = Math.min((p.T * (1 - p.lamp)) / d, (p.maxD ?? 150) * Math.min(1, d / 6e-4)),
            gn = Math.min(Math.max(p.T - gd * d, 0) / n, 40),
            wb = (c, m, g, W = p.wb) => {
              if (m < 1e-4) return V3(g, g, g);
              const q = c.map(v => Math.pow(m / (v + 1e-6), W)),
                k = m / L(c.map((v, i) => v * q[i]));
              return V3(...q.map(v => v * k * g));
            };
          return { D: wb(l.d, d, gd), N: wb(l.n, n, gn, p.wbN), ref: p.T };
        };
      for (const r in this._light0) this._target[r] = solve(this._light0[r], RL[r] ?? RL['*'] ?? 1);
      const O = [...this._open].filter(r => this._light0[r] && this.rooms[r]),
        A = O.reduce((s, r) => s + this.rooms[r].area, 0),
        m = { d: [0, 0, 0], n: [0, 0, 0] };
      for (const r of O) for (const k of 'dn') for (let i = 0; i < 3; i++) m[k][i] += (this._light0[r][k][i] * this.rooms[r].area) / A;
      this._target.open = solve(m, RL[this.photo.main] ?? 1);
      for (const [r, as] of Object.entries(this.photo.like)) if (this._target[as]) this._target[r] = this._target[as];
      this._gainFrom = null;
    }
    _applyGains(from, k = 1) {
      const { main } = this.photo;
      if (this.u.uOver) this.u.uOver.value += ((this.preset.overcast?.[from] ?? 0.15) - this.u.uOver.value) * k;
      this.u.uSunIn.value += (this.preset.room.sunIn * (this.preset.sunRoom?.[from] ?? 1) - this.u.uSunIn.value) * k;
      for (const r in this._light0) {
        const own = this._target[r],
          t = this._open.has(r) ? this._target[this._open.has(from) && this._target[from] ? from : 'open'] : own,
          g = this.gain(r);
        g.D.value.lerp(t.D, k);
        g.N.value.lerp(t.N, k);
        g.E.value = (g.D.value.y + 1e-6) / (own.D.y + 1e-6);
        if (!isFinite(g.E.value)) g.E.value = 1;
        g.E.value = clamp(g.E.value, 0.25, 4);
        const K = this.preset.contrast || this.model.times.day?.contrast || {},
          c = K[r !== main && from !== main && this._linked[from]?.has(r) ? from : r] ?? K['*'] ?? [0.25, 0.8];
        g.C.value.lerp(new THREE.Vector4(c[0] * (this.model.looks[this.lookName].contrast ?? 1), c[1], t.ref, c[2] || 0), k);
      }
    }
    _material(name, room, atlas, pair = null, grp = '') {
      if (atlas < 0 || /^(glass|mirror|screen|poolwater)$/.test(name)) pair = null;
      const own_ = atlas >= 0 && this._ranges[`${atlas}_D|${grp}`] ? grp : '', // door groups between a dim and a bright room have a light range of their own
        key = `${name}|${room}|${atlas}${pair ? '|' + pair.to + pair.axis.toArray() : ''}${own_}`;
      let m = this._matCache.get(key);
      if (m) return m;
      if (name === 'poolwater') return this._poolMaterial();
      const d = this.manifest.materials[name],
        box = this.rooms[room],
        ext = room === 'EXT' || room === 'SITE',
        lit = atlas >= 0,
        T = this.tex,
        place = { name, room, inside: !ext, kind: box?.kind, normalMap: d.normalMap },
        t = traitsOf(this.photo.rules, place);
      t.pale ||= !d.map && Math.min(...d.color) > 0.42;
      t.worn = !!t.worn && !ext && !d.roughnessMap && !d.alpha && d.roughness < 0.56;
      const P = {
        name,
        color: new THREE.Color().setRGB(...d.color, THREE.LinearSRGBColorSpace),
        roughness: d.roughness,
        metalness: d.metalness,
        side: d.doubleSided || t.twoSided ? THREE.DoubleSide : THREE.FrontSide,
      };
      if (d.map) P.map = T[d.map];
      if (d.normalMap) {
        P.normalMap = T[d.normalMap];
        P.normalScale = new THREE.Vector2(d.normalScale, d.normalScale);
      }
      if (d.roughnessMap) P.roughnessMap = T[d.roughnessMap];
      if (d.emissive) {
        P.emissive = new THREE.Color().setRGB(...d.emissive, THREE.LinearSRGBColorSpace);
        P.emissiveIntensity = d.emissiveStrength;
        if (t.glowMap) P.emissiveMap = P.map;
      }
      if (d.alpha === 'BLEND') Object.assign(P, { transparent: true, opacity: d.opacity, depthWrite: false, forceSinglePass: true });
      if (d.alpha === 'MASK') Object.assign(P, { alphaTest: 0.42, alphaToCoverage: this.q.msaa > 0 });
      m = new THREE.MeshStandardMaterial(P);
      m.shadowSide = THREE.DoubleSide;
      if (name === 'mirror') m.color.multiplyScalar(0.62);
      const maps = lit && this.lm[atlas],
        own = {
          uN: { value: lit ? maps.N : null },
          uDirD: { value: maps.dD || this._neutral },
          uDirN: { value: maps.dN || this._neutral },
          uR: { value: new THREE.Vector2(lit ? maps.rD(own_ || room) : 1, lit ? maps.rN(room) : 1) },
          uLamp: (this.lampLevels[room] ||= { value: 1 }),
          uBMin: { value: V3() },
          uBMax: { value: V3() },
          uBPos: { value: V3() },
          tImp: { value: T.imperfection_r },
        };
      if (lit) m.lightMap = maps.D;
      m.userData = {
        room,
        atlas,
        place,
        traits: t,
        base: d.emissiveStrength || 0,
        steady: t.steady,
        tex: [d.map, d.normalMap, d.roughnessMap].filter(Boolean),
        own,
      };
      if (t.worn) m.userData.tex.push('imperfection_r');
      if (box) {
        const xs = box.polygon.map(q => q[0]),
          zs = box.polygon.map(q => q[1]);
        own.uBMin.value.set(Math.min(...xs), box.y, Math.min(...zs));
        own.uBMax.value.set(Math.max(...xs), box.top, Math.max(...zs));
        own.uBPos.value.copy(this.probePosition(room));
      }
      const inRoom = !!box && lit,
        to = pair && pair.to !== 'EXT' && this.rooms[pair.to] ? this.gain(pair.to) : null,
        G = ext ? { D: this.u.uDOut, N: this.u.uNOut, E: ONE, C: NO_CONTRAST } : this.gain(room),
        S = surfaceShader({
          ...t,
          lit,
          ext,
          box: !!box,
          pair: !!pair,
          softEdges: !!pair && this.photo.softEdges,
          mirror: name === 'mirror',
          metal: d.metalness > 0.5,
          bumpy: !!d.normalMap,
          floor: !!t.floor && !ext,
          blind: !!t.blind && !ext,
          spec: !ext && !t.cloth && name !== 'mirror' && d.roughness < 1.01,
          glint: inRoom && (!!t.glint || t.worn),
          fill: inRoom && !t.floor && !t.blind && name !== 'mirror' ? t.fill || 0 : 0,
          sheen: t.floor && !ext ? 1 : inRoom ? t.sheen || 0 : 0,
          foliage: d.alpha === 'MASK' && t.leaf !== false,
        }),
        W = (this.winU[room] ||= Object.fromEntries(
          [
            ['A', 8, 4],
            ['B', 8, 4],
            ['O', 6, 3],
            ['Q', 6, 3],
            ['L', 6, 4],
          ].map(([k, length, n]) => [k, { value: Array.from({ length }, () => (n === 4 ? new THREE.Vector4() : new THREE.Vector3())) }])
        )),
        U = {
          ...own,
          uWA: W.A,
          uWB: W.B,
          uWO: W.O,
          uWQ: W.Q,
          uLP: W.L,
          uD: G.D,
          uNS: G.N,
          uER: G.E,
          uCon: G.C,
          uSeen: ext ? ONE : this.u.uSeen,
          uSunIn: ext ? this.u.uOutK : this.u.uSunIn,
        };
      for (const k of ['uWC', 'uFlat', 'uMood', 'uGlow', 'uBlind', 'uTime', 'tWaves', 'uSunCol', 'tPl', 'uPlM', 'uPl']) U[k] = this.u[k];
      if (pair)
        Object.assign(U, {
          uAx: { value: pair.axis },
          uD2: to ? to.D : this.u.uDOut,
          uNS2: to ? to.N : this.u.uNOut,
          uER2: to ? to.E : ONE,
          uCon2: to ? to.C : NO_CONTRAST,
          uLamp2: (this.lampLevels[pair.to] ||= { value: 1 }),
        });
      m.onBeforeCompile = s => {
        // own first: uN and the direction maps are swapped for the full ones later
        Object.assign(s.uniforms, U);
        s.vertexShader = S.vertexShader;
        s.fragmentShader = S.fragmentShader;
      };
      m.customProgramCacheKey = () => 'house' + S.id;
      this._matCache.set(key, m);
      return m;
    }
    /** glass panes of each room, joined into at most 8 bright panels, for the sheen on floors and polished tops */
    _windows() {
      const W = this.photo.windows;
      const by = {},
        blinds = [];
      for (const i of this.list()) if (i.category === 'blind') blinds.push(i.box);
      for (const i of this.list())
        if (i.category === 'glass' && this.rooms[i.room] && !i.box.isEmpty()) {
          const s = i.box.getSize(V3()),
            c = i.box.getCenter(V3()),
            z = s.x > s.z;
          if (Math.min(s.x, s.z) > 0.06 || s.y < 0.2) continue;
          const b = i.box.clone().expandByScalar(0.2),
            dim = blinds.some(q => q.intersectsBox(b)) ? 0.4 : 1;
          const R = this.rooms[i.room],
            list = (by[this._open.has(i.room) ? 'open' + R.floor : i.room] ||= []),
            p = z ? c.z : c.x,
            u = z ? c.x : c.z,
            h = Math.max(s.x, s.z) / 2,
            o = list.find(
              o =>
                o.z === z &&
                Math.abs(o.p - p) < 0.12 &&
                Math.abs(o.y0 - i.box.min.y) < 0.2 &&
                Math.abs(o.y1 - i.box.max.y) < 0.2 &&
                u - h < o.b + 0.5 &&
                u + h > o.a - 0.5
            );
          if (o) {
            o.a = Math.min(o.a, u - h);
            o.b = Math.max(o.b, u + h);
            o.w += 2 * h * dim;
          } else list.push({ z, p, room: i.room, a: u - h, b: u + h, y0: i.box.min.y, y1: i.box.max.y, w: 2 * h * dim });
        }
      for (const r in this.winU) {
        const L = (by[this._open.has(r) && this.rooms[r] ? 'open' + this.rooms[r].floor : r] || [])
            .sort((p, q) => q.w * (q.y1 - q.y0) - p.w * (p.y1 - p.y0))
            .slice(0, 8),
          U = this.winU[r],
          big = [...this.list()]
            .filter(i => i.room === r && i.category === 'furniture' && !i.box.isEmpty())
            .map(i => ({ b: i.box, s: i.box.getSize(V3()) }))
            .filter(q => q.s.x * q.s.z > 0.45 && q.s.y > 0.3)
            .filter(q => !(q.s.x < 0.8 && q.s.z < 0.8 && q.s.y > 1.2))
            .sort((p, q) => q.s.x * q.s.z * q.s.y - p.s.x * p.s.z * p.s.y)
            .slice(0, 6);
        big.forEach((q, k) => {
          U.O.value[k].copy(q.b.min);
          U.Q.value[k].copy(q.b.max);
          if (W.legs[r]) U.O.value[k].y += W.legs[r];
        });
        [...this.list()]
          .filter(i => i.room === r && this.photo.lamps.test(i.name) && !i.box.isEmpty())
          .slice(0, 6)
          .forEach((i, k) => {
            const c = i.box.getCenter(V3());
            U.L.value[k].set(c.x, c.y - 0.02, c.z, 1);
          });
        L.forEach((o, k) => {
          U.A.value[k].set(o.p, o.z ? 1 : 0, (o.a + o.b) / 2, (o.y0 + o.y1) / 2);
          U.B.value[k].set((o.b - o.a) / 2, (o.y1 - o.y0) / 2, (o.w / (o.b - o.a)) * (W.power[o.room] || 1), 0);
        });
      }
    }
    /** soft warm pools on the flat ceilings round the recessed lights */
    _halos() {
      const by = {},
        { spots, halos: H } = this.photo;
      for (const i of this.list()) {
        if (!spots.test(i.name) || i.halo || !this.rooms[i.room] || H.not?.test(i.room) || i.box.isEmpty()) continue;
        i.halo = 1;
        (by[i.room] ||= []).push(i.box);
      }
      for (const [room, { ridge: zr, top, slope: t, below }] of Object.entries(H.sloped)) {
        const L = [];
        for (const l of this.manifest.lights)
          if (l.room === room && l.position[1] < below) {
            const [x, , z] = l.position;
            L.push({ p: V3(x, top - t * Math.abs(z - zr), z), n: V3(0, -1, z > zr ? -t : t).normalize() });
          }
        if (L.length) by[room] = L;
      }
      for (const [room, L] of Object.entries(by)) {
        const R = 0.62,
          P = [],
          U = [],
          I = [];
        if (!H.sloped[room])
          for (const b of L) {
            const x = (b.min.x + b.max.x) / 2,
              z = (b.min.z + b.max.z) / 2,
              y = b.max.y - 0.006,
              k = P.length / 3;
            P.push(x - R, y, z - R, x + R, y, z - R, x + R, y, z + R, x - R, y, z + R);
            U.push(-1, -1, 1, -1, 1, 1, -1, 1);
            I.push(k, k + 1, k + 2, k, k + 2, k + 3);
          }
        if (H.sloped[room])
          for (const b of L) {
            const n = b.n,
              u = V3(1, 0, 0).addScaledVector(n, -n.x).normalize(),
              v = u.clone().cross(n),
              q = 0.85,
              k = P.length / 3;
            for (const [a, c] of [
              [-1, -1],
              [1, -1],
              [1, 1],
              [-1, 1],
            ]) {
              const p = b.p
                .clone()
                .addScaledVector(n, 0.008)
                .addScaledVector(u, a * q)
                .addScaledVector(v, c * q);
              P.push(p.x, p.y, p.z);
              U.push(a, c);
            }
            I.push(k, k + 1, k + 2, k, k + 2, k + 3);
          }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
        g.setIndex(I);
        const m = new THREE.Mesh(
          g,
          new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            uniforms: { uL: (this.lampLevels[room] ||= { value: 1 }), uK: this.u.uHalo, uSeen: this.u.uSeen },
            vertexShader: 'varying vec2 p; void main(){ p=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
            fragmentShader:
              'varying vec2 p; uniform float uL,uK,uSeen; void main(){ float r=length(p), a=max(exp(-r*r*7.)-exp(-7.),0.)*.55+max(exp(-r*r*48.)-exp(-48.),0.)*.8; gl_FragColor=vec4(vec3(1.,.80,.55)*a*uL*uK*uSeen' +
              (H.power[room] ? '*' + H.power[room] : '') +
              ',1.); }',
          })
        );
        m.name = room + ':halo';
        m.renderOrder = 4;
        m.castShadow = m.receiveShadow = false;
        m.raycast = () => {};
        this._group(room).add(m);
      }
    }
    _applyLamps() {
      for (const m of this._matCache.values())
        if (m.userData.base) {
          const l = this.lampLevels[m.userData.room]?.value ?? 1;
          m.emissiveIntensity = m.userData.steady ?? m.userData.base * 0.5 * (0.02 + 0.98 * l);
        }
    }
    /** dim or switch the lamps of one room (0..1); affects baked light and visible bulbs */
    setRoomLights(room, level) {
      (this.lampLevels[room] ||= { value: 1 }).value = level;
      this._applyLamps();
      this._probesStale?.add(room);
      this.dispatchEvent({ type: 'lights', room, level });
    }
    toggleRoomLights(room = this.room) {
      if (room) this.setRoomLights(room, this.lampLevels[room]?.value > 0.5 ? 0 : 1);
    }
    /** by day a window seen from outside is a dark mirror, from inside it is clear */
    _tintGlass(k) {
      this._paneK = k;
      for (const m of this._matCache.values())
        if (/(^|[^a-z])glass$/.test(m.name)) {
          const o = (m.userData.clear ||= { o: m.opacity, c: m.color.clone() });
          m.opacity = o.o + (0.66 - o.o) * k;
          m.color.copy(o.c).lerp(new THREE.Color(0.045, 0.06, 0.066), k);
        }
    }
    _light(dt) {
      const p = this.preset,
        room = this.room,
        inside = !!room && this.mode !== 'orbit';
      const pk = inside || !p.pane ? 0 : Math.min(1, p.pane[1] / 4);
      if (this._paneK !== pk) {
        const o = this._paneK,
          n = o === undefined || this._snapExp ? pk : o + (pk - o) * (1 - Math.exp(-dt * 2.2));
        this._tintGlass(Math.abs(n - pk) < 0.01 ? pk : n);
      }
      if (p.sunAt && !this._sunFixed && this._sunIn !== (inside ? (p.sunAt[room] ? room : 'in') : 'out')) {
        const to = inside ? (p.sunAt[room] ? room : 'in') : 'out';
        if (this._sunTo(...p.sunAt[to], (inside && p.sunIndoors) || p.sun, !this._snapExp && this._sunIn !== undefined && this.mode !== 'orbit'))
          this._sunIn = to;
      }
      this._sunStep(dt);
      let e = inside ? p.exp[0] : p.exp[1] + ((p.exp[2] ?? p.exp[1]) - p.exp[1]) * this._shadeSide();
      if (this.mode === 'orbit' && this.cutaway != null) e = p.exp[1] * 0.6 + p.exp[0] * 0.4;
      if (!inside && this.mode !== 'orbit') e *= 1 + (p.cover ?? 0) * this._cover();
      e *= this.exposureBias;
      this.exposure = this._snapExp ? e : this.exposure + (e - this.exposure) * (1 - Math.exp(-dt * 2.2));
      const k = this._snapExp ? 1 : 1 - Math.exp(-dt * 2.2),
        seen = inside ? 1 : this.mode === 'orbit' && this.cutaway != null ? 1 : p.room.seen;
      this.u.uSeen.value += (seen - this.u.uSeen.value) * k;
      this._gainRoom = room;
      {
        const D = this.u.uDOut.value,
          S = p.shade || p.dOut,
          f = inside ? 0 : this._shadeSide();
        D.set(
          ...[0, 1, 2].map(i => {
            const t = (p.dOut[i] + (S[i] - p.dOut[i]) * f) * (inside ? (p.view ?? 1) * (this.model.looks[this.lookName].view ?? 1) : 1),
              a = D.getComponent(i);
            return a + (t - a) * k;
          })
        );
      }
      this.u.uOutK.value +=
        ((inside ? (p.view ?? 1) * (this.model.looks[this.lookName].view ?? 1) : 1 + (p.street ?? 0) * this._shadeSide()) - this.u.uOutK.value) * k;
      this.u.uSat.value += ((inside ? 1.05 : 1.08) - this.u.uSat.value) * k;
      this._applyGains(room, k);
      this._snapExp = false;
      this.renderer.toneMappingExposure = this.exposure;
    }
    /** how far the camera is on the shaded side of the building, 0..1 */
    _shadeSide() {
      return this.photo.shadeSide(this.camera.position);
    }
    /** how far the camera stands under a low deck or porch roof, 0..1 (the eye adapts to the shade there) */
    _cover() {
      const c = this.camera.position,
        at = (this._coverAt ||= V3(1e9, 0, 0));
      if (!this.collider) return 0;
      if (c.distanceToSquared(at) < 0.04) return this._coverN;
      at.copy(c);
      const T = this.collider.geometry.boundsTree,
        R = (this._coverRay ||= new THREE.Ray(V3(), V3(0, 1, 0)));
      let n = 0;
      for (const [x, z] of [
        [0, 0],
        [0.9, 0],
        [-0.9, 0],
        [0, 0.9],
        [0, -0.9],
      ]) {
        R.origin.set(c.x + x, c.y, c.z + z);
        if (T.raycastFirst(R, THREE.DoubleSide, 0, 2.1)) n++;
      }
      return (this._coverN = n / 5);
    }
    // the light balance eases from room to room; a reflection capture must not make it jump
    _saveGains() {
      return {
        o: this.u.uOver.value,
        s: this.u.uSunIn.value,
        g: Object.values(this.gains).map(g => [g, g.D.value.clone(), g.N.value.clone(), g.E.value, g.C.value.clone()]),
      };
    }
    _restoreGains(G) {
      this.u.uOver.value = G.o;
      this.u.uSunIn.value = G.s;
      for (const [g, D, N, E, C] of G.g) {
        g.D.value.copy(D);
        g.N.value.copy(N);
        g.E.value = E;
        g.C.value.copy(C);
      }
    }
    /** how the same light is presented: a name from `looks` of the model */
    setLook(name) {
      const L = this.model.looks[name];
      if (!L) throw new Error('unknown look ' + name);
      this.lookName = name;
      this.u.uFilm.value = L.film;
      this.u.uMood.value = L.mood;
      this._solveGains();
      this._snapExp = true;
      this._requestProbes(true);
      this.dispatchEvent({ type: 'look', look: name });
    }
    setTime(t, instant) {
      if (this.flame && !this._fireSet) this.flame.visible = t !== 'day';
      t = this.model.oldNames?.[t] || t;
      const p = typeof t === 'string' ? Object.hasOwn(this.model.times, t) && this.model.times[t] : t;
      if (!p) throw new Error('unknown time ' + t);
      this.time = typeof t === 'string' ? t : 'custom';
      this.preset = p;
      const u = this.u;
      [u.uDay.value, u.uDusk.value, u.uNight.value] = p.sky;
      u.uRise.value = p.rise ?? 0;
      this._sunIn = undefined;
      u.uWC.value.set(...(p.pane || [0, 0, 0]));
      u.uDOut.value.fromArray(p.dOut);
      u.uNOut.value.setScalar(p.nOut);
      u.uSunIn.value = p.room.sunIn;
      u.uBlind.value = p.room.blind;
      u.uGlow.value = p.glow ?? 0;
      this._solveGains();
      this._applyGains(this.room);
      u.uHaze.value.fromArray(p.haze);
      u.uSunCol.value.fromArray(p.sun).multiplyScalar(p.sunI);
      u.uAmb.value.fromArray(p.amb);
      for (const l of this._suns) l.color.setRGB(...p.sun);
      this._sunK = 1;
      this._sunMix();
      this.scene.fog.color.setRGB(...p.haze);
      this.scene.fog.density = p.fog;
      this._cardMat.forEach(m => m.emissive.setRGB(...(p.card || [0, 0, 0])));
      this._applyLamps();
      this._shadowDirty = 1;
      this._requestProbes(true);
      this.dispatchEvent({ type: 'timechange', time: this.time });
    }
  };
