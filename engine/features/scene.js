import * as THREE from 'three';
import { V3, clamp, nap } from '../core/util.js';
import { MeshBVH } from 'three-mesh-bvh';
import { SI, SOURCES } from './states.js';

/** Reads scene.json + scene.bin (docs/format.md): geometry in buckets of one material, objects, colliders, light of the plants */
export const Scene = Base =>
  class extends Base {
    _setTex(t, n) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = this.q.aniso;
      t.colorSpace = this.texKind.get(n) === 'map' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return t;
    }
    _setLm(t, n) {
      t.colorSpace = /_d(day|lamp)$/.test(n) ? THREE.NoColorSpace : THREE.SRGBColorSpace; // where light comes from is stored as plain numbers
      t.anisotropy = 4;
      return t;
    }
    _swap(kind, n, t) {
      this.renderer.initTexture(t);
      if (kind === 'lm') {
        const o = this.lmU[n].value;
        this.lmU[n].value = t;
        this.lmU[n].ok = true;
        this._foldLight();
        o.dispose();
        return;
      }
      const o = this.tex[n];
      this.tex[n] = t;
      for (const m of this.mats.values()) for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k] === o) m[k] = t;
      for (const m of this._shMats || []) if (m.map === o) m.map = t;
      o.dispose();
    }
    /** integers stored as differences in byte planes */
    _dec([p, n, k, nb], s = 1, T = Float32Array) {
      const N = n * k,
        B = this.bin,
        o = new T(N);
      for (let c = 0, i = p; c < k; c++) {
        let a = 0;
        for (let j = 0, q = c; j < n; j++, i++, q += k) {
          const u = nb === 2 ? B[i] | (B[i + N] << 8) : (B[i] | (B[i + N] << 8) | (B[i + 2 * N] << 16) | (B[i + 3 * N] << 24)) >>> 0;
          a += (u >>> 1) ^ -(u & 1);
          o[q] = a * s;
        }
      }
      return o;
    }
    _geo(g) {
      const q = new THREE.BufferGeometry();
      q.setAttribute('position', new THREE.BufferAttribute(this._dec(g.p, g.ps), 3));
      const n = this._dec(g.n, 1, Int8Array),
        N = new Int8Array((n.length / 3) * 4);
      for (let i = 0, j = 0; i < n.length; i += 3, j += 4) {
        N[j] = n[i];
        N[j + 1] = n[i + 1];
        N[j + 2] = n[i + 2];
      }
      q.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(N, 4), 3, 0, true));
      q.setAttribute('uv', new THREE.BufferAttribute(this._dec(g.u, 1 / 4096), 2));
      if (g.l) q.setAttribute('aL', new THREE.BufferAttribute(this._dec(g.l, 1, Uint16Array), 2, true));
      q.setIndex(new THREE.BufferAttribute(this._dec(g.i, 1, Uint32Array), 1));
      return q;
    }
    _ilight(b) {
      // one byte per probe and layer: square root of brightness over range
      const n = this.M.probes,
        R = this.L.range,
        lin = new Float32Array(256).map((_, i) => {
          const x = i / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        }),
        P = (this.il = {});
      if (!this.states.includes('after'))
        for (const l of ['sky', 'sun', 'lamp']) Object.defineProperty(P, 'after' + l, { get: () => P['before' + l] });
      let o = 0;
      const a = b && new Uint8Array(b);
      this.ilCol = {};
      for (const s of this.states)
        for (const l of ['sky', 'sun', 'lamp']) {
          const q = (P[s + l] = new Uint8Array(n).fill(l === 'lamp' ? 0 : 150)),
            c = [0, 0, 0];
          if (a?.length === n * 9 * this.states.length) {
            for (let i = 0; i < n; i++) {
              const r = lin[a[o + i]],
                g = lin[a[o + n + i]],
                e = lin[a[o + 2 * n + i]];
              c[0] += r;
              c[1] += g;
              c[2] += e;
              q[i] = Math.round(255 * Math.sqrt(Math.min(1, r * 0.2126 + g * 0.7152 + e * 0.0722)));
            }
            o += 3 * n;
          }
          if (s === 'before') {
            const L = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
            this.ilCol[l] = L > 0 ? c.map(v => (v / L) * R[l]) : l === 'lamp' ? [1.4 * R[l], 0.92 * R[l], 0.5 * R[l]] : [R[l], R[l], R[l]];
          }
        }
    }
    _shore() {
      const S = this.M.shore,
        d = new Float32Array(256);
      if (S)
        for (let i = 0; i < 256; i++) {
          const z = (i / 255) * 240 - 120;
          let j = 0;
          while (j < S.length - 2 && S[j + 1][1] < z) j++;
          const [a, b] = [S[j], S[j + 1]];
          d[i] = a[0] + (b[0] - a[0]) * clamp((z - a[1]) / (b[1] - a[1]), 0, 1);
        }
      else d.fill(this.set.water.shore);
      this._sh = d;
      const t = new THREE.DataTexture(d, 256, 1, THREE.RedFormat, THREE.FloatType);
      t.needsUpdate = true;
      this.renderer.getContext().getExtension('OES_texture_float_linear');
      t.minFilter = t.magFilter = THREE.LinearFilter;
      this.u.tShore.value = t;
    }

    /** where a thing of this room hangs in the scene */
    _home() {
      return this.root;
    }
    async _ingest() {
      const M = this.M,
        grey = new THREE.Scene();
      grey.background = new THREE.Color(0.35, 0.38, 0.42);
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this._env0 = this.pmrem.fromScene(grey, 0, 0.1, 10, { size: Math.min(512, this.q.probe) }).texture;
      this.u.tEnvA.value = this._env0;
      this.meshes = [];
      const cast = {};
      let t = performance.now();
      for (const b of M.buckets) {
        const g = this._geo(b),
          D = M.mats[b.m],
          dyn = b.z.startsWith('dyn:');
        g.computeBoundingSphere();
        g.computeBoundingBox();
        const mat = this._isWater(b.m) ? null : this._material(b.m, b.s, b.a, null, b.r || null);
        const m = new THREE.Mesh(g, mat || undefined);
        m.name = `${b.s}:${b.m}:${b.z}`;
        m.userData = { b, box: dyn ? null : g.boundingBox };
        const pane = !!D.glass;
        m.layers.set(SI[b.s] + (pane ? 3 : 0));
        if (D.alpha === 'BLEND' || pane) m.renderOrder = pane ? 6 : 5;
        m.receiveShadow = !pane;
        m.matrixAutoUpdate = dyn;
        this.meshes.push(m);
        if (this._isWater(b.m)) (this.waterMeshes ||= []).push(m);
        if (!dyn) this._home(b.r).add(m);
        if (!pane && !this._isWater(b.m) && !dyn && (D.alpha !== 'BLEND' || D.op > 0.5) && b.c !== 'noshadow') (cast[b.s] ||= []).push(g);
        if (dyn && !pane && D.alpha !== 'BLEND') {
          m.castShadow = true;
          m.layers.enable(29 + SI[b.s]);
        }
        if (performance.now() - t > 60) {
          await nap(0);
          t = performance.now();
        }
      }
      for (const s in cast) {
        // everything that never moves casts its shadow from one merged mesh per state
        let nv = 0,
          ni = 0;
        for (const g of cast[s]) {
          nv += g.attributes.position.count;
          ni += g.index.count;
        }
        const P = new Float32Array(nv * 3),
          I = new Uint32Array(ni);
        let v = 0,
          i = 0;
        for (const g of cast[s]) {
          P.set(g.attributes.position.array, v * 3);
          const a = g.index.array;
          for (let k = 0; k < a.length; k++) I[i + k] = a[k] + v;
          v += g.attributes.position.count;
          i += a.length;
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(P, 3));
        g.setIndex(new THREE.BufferAttribute(I, 1));
        g.computeBoundingSphere();
        const m = new THREE.Mesh(
          g,
          (this._castMat ||= new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false, depthWrite: false }))
        );
        m.name = 'shadow ' + s;
        m.castShadow = true;
        m.layers.set(29 + SI[s]);
        m.matrixAutoUpdate = false;
        m.frustumCulled = false;
        this.root.add(m);
      }
      for (const o of M.objects) {
        const q = {
          name: o.n,
          state: o.s,
          area: o.a,
          category: o.c,
          r: o.r || null,
          source: o.src,
          box: new THREE.Box3(V3(...o.b.slice(0, 3)), V3(...o.b.slice(3))),
          parts: o.p.map(p => ({ mesh: this.meshes[p[0]], start: p[1], count: p[2], v0: p[3], nv: p[4] })),
          dyn: o.dyn || null,
          node: null,
        };
        this.objects.push(q);
        if (o.dyn) {
          const G_ = (q.node = new THREE.Group());
          G_.name = o.n;
          G_.position.set(...o.at);
          G_.userData.home = G_.position.clone();
          for (const p of q.parts) G_.add(p.mesh);
          this._home(o.r).add(G_);
        }
      }
      if (this.sources) this._paintSources();
    }
    _paintSources() {
      const mk = c => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
        M = mk();
      for (const o of this.objects)
        for (const p of o.parts) {
          const g = p.mesh.geometry,
            n = g.attributes.position.count;
          if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
          const C = g.attributes.color.array,
            N = g.attributes.normal,
            c =
              SOURCES[
                Object.keys(SOURCES)
                  .filter(k => (o.source || 'guess').includes(k))
                  .pop()
              ] || SOURCES.guess;
          for (let i = p.v0; i < p.v0 + p.nv; i++) {
            const l = 0.55 + 0.3 * N.getY(i) + 0.15 * N.getX(i);
            C[i * 3] = c[0] * l;
            C[i * 3 + 1] = c[1] * l;
            C[i * 3 + 2] = c[2] * l;
          }
          if (!p.mesh.material?.uniforms && !this.waterMeshes?.includes(p.mesh)) p.mesh.material = M;
        }
    }
    _collider(b) {
      const a = new Int32Array(b),
        p = new Float32Array(a.length);
      for (let i = 0; i < a.length; i++) p[i] = a[i] / 500;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.boundsTree = new MeshBVH(g);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ wireframe: true, color: 0x33ff88 }));
      m.name = 'collider';
      return m;
    }
    get collider() {
      return (this._k > 0.5 && this.colliders.after) || this.colliders.before;
    }
  };
