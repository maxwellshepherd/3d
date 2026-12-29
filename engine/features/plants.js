import * as THREE from 'three';
import { V3, clamp } from '../core/util.js';
import { SI } from './states.js';

/** Plants, grass, stones and far houses: thousands of copies of a few shapes, light baked per plant, simpler shapes from afar */
export const Plants = Base =>
  class extends Base {
    _cells() {
      const M = this.M,
        base = {},
        il = this.il,
        X = new THREE.Matrix4(),
        Q = new THREE.Quaternion(),
        UP = V3(0, 1, 0),
        P = V3(),
        S = V3();
      this._shMats = [];
      for (const [n, p] of Object.entries(M.protos)) base[n] = p.lv.map(l => l.map(g => ({ m: g.m, g: this._geo(g) })));
      // far houses and shore stones never change their detail: one group per kind instead of one per patch saves draw calls
      const sets = new Map();
      M.inst.forEach((c, i) => {
        const k = this.set.plants.merge?.test(c.p) && M.protos[c.p].lv.length === 1 ? [c.p, c.s, c.f, c.w, c.two].join() : i;
        sets.has(k) ? sets.get(k).push(c) : sets.set(k, [c]);
      });
      for (const cs of sets.values()) {
        const c = cs[0],
          p = M.protos[c.p],
          n = cs.reduce((a, q) => a + q.n, 0),
          lo = new Int32Array(n),
          hi = new Int32Array(n),
          t = new (this._dec(c.t, 1).constructor)(n * 8);
        {
          let o = 0;
          for (const q of cs) {
            t.set(this._dec(q.t, 1), o * 8);
            for (let i = 0; i < q.n; i++) {
              lo[o + i] = q.at + i;
              hi[o + i] = q.two ? q.at + q.n + i : q.at + i;
            }
            o += q.n;
          }
        }
        const mt = new Float32Array(n * 16),
          iX = new Uint8Array(n * 3),
          box = new THREE.Box3(),
          tuft = p.h < 0.5 && p.lv.length === 1,
          arr = s => {
            const a = new Uint8Array(n * 4);
            for (let i = 0; i < n; i++) {
              a[i * 4] = il[s + 'sky'][lo[i]];
              a[i * 4 + 1] = il[s + 'sky'][hi[i]];
              a[i * 4 + 2] = il[s + 'sun'][lo[i]];
              a[i * 4 + 3] = il[s + 'sun'][hi[i]];
            }
            return a;
          },
          iN = new Uint8Array(n * 4);
        let sm = 1;
        for (let i = 0; i < n; i++) {
          const k = i * 8;
          P.set(t[k] / 1e3, t[k + 1] / 1e3, t[k + 2] / 1e3);
          S.set(t[k + 4] / 1e3, t[k + 5] / 1e3, t[k + 4] / 1e3);
          Q.setFromAxisAngle(UP, t[k + 3] / 1e4);
          X.compose(P, Q, S).toArray(mt, i * 16);
          iX[i * 3] = clamp((t[k + 6] / 1e3 / 2) * 255, 0, 255);
          iX[i * 3 + 1] = clamp(((t[k + 7] / 100) * 0.5 + 0.5) * 255, 0, 255);
          iX[i * 3 + 2] = c.w * 255;
          iN.set([il.beforelamp[lo[i]], il.beforelamp[hi[i]], il.afterlamp[lo[i]], il.afterlamp[hi[i]]], i * 4);
          const r = p.r * S.x;
          box.expandByPoint(V3(P.x - r, P.y - 0.1, P.z - r));
          box.expandByPoint(V3(P.x + r, P.y + p.h * S.y, P.z + r));
          sm = Math.max(sm, S.y);
        }
        const im = new THREE.InstancedBufferAttribute(mt, 16),
          at = {
            iX: new THREE.InstancedBufferAttribute(iX, 3, true),
            iB: new THREE.InstancedBufferAttribute(arr('before'), 4, true),
            iA: new THREE.InstancedBufferAttribute(arr('after'), 4, true),
            iN: new THREE.InstancedBufferAttribute(iN, 4, true),
          },
          sph = box.getBoundingSphere(new THREE.Sphere()),
          cell = { c, box, sph, lv: [], far: c.f * this.q.lod, tuft, gone: false, sod: !!this.set.plants.sod?.test(c.p) };
        const make = (g0, mat) => {
          const g = new THREE.BufferGeometry();
          g.index = g0.index;
          for (const k in g0.attributes) g.setAttribute(k, g0.attributes[k]);
          for (const k in at) g.setAttribute(k, at[k]);
          const q = new THREE.InstancedMesh(g, mat, 0);
          q.count = n;
          q.instanceMatrix = im;
          q.boundingSphere = sph;
          g.boundingSphere = sph;
          q.matrixAutoUpdate = false;
          q.name = `${c.s}:plant:${c.p}`;
          q.userData = { cell, box };
          return q;
        };
        base[c.p].forEach((L, l) => {
          cell.lv.push(
            L.map(({ m, g }) => {
              const mat = this._material(m, c.s, -1, { h: p.h, tuft, far: cell.far }, c.r || null),
                q = make(g, mat);
              q.layers.set(SI[c.s]);
              q.receiveShadow = true;
              q.visible = l === 0;
              this._home(c.r).add(q);
              return q;
            })
          );
        });
        if (p.h > 0.3)
          for (const { m, g } of base[c.p][base[c.p].length - 1]) {
            const D = M.mats[m],
              k = 'sh' + m;
            let mat = this._shMats[k];
            if (!mat) {
              mat = this._shMats[k] = new THREE.MeshBasicMaterial({
                side: THREE.DoubleSide,
                colorWrite: false,
                depthWrite: false,
                ...(D.alpha === 'MASK' ? { map: this.tex[D.map], alphaTest: 0.4 } : {}),
              });
              this._shMats.push(mat);
            }
            const q = make(g, mat);
            q.castShadow = true;
            q.layers.set(29 + SI[c.s]);
            this.root.add(q);
          }
        this.cells.push(cell);
      }
    }
    /** which plants are near enough for their full version; returns a function that puts the old choice back */
    _lodFor(p) {
      const was = this.cells.map(c => [c.near, c.gone]);
      this._lod(p, true);
      return () => {
        this.cells.forEach((c, i) => {
          [c.near, c.gone] = was[i];
          this._show(c);
        });
      };
    }
    _show(c) {
      if (c.tuft) {
        c.lv[0].forEach(m => {
          m.visible = !!c.near;
        });
        return;
      }
      const n = c.near || c.lv.length < 2;
      c.lv[0].forEach(m => {
        m.visible = n;
      });
      c.lv[1]?.forEach(m => {
        m.visible = !n && !c.gone;
      });
    }
    _lod(p, force) {
      const at = (this._lodAt ||= V3(1e9, 0, 0));
      if (!force && at.distanceToSquared(p) < 0.36) return;
      if (!force) at.copy(p);
      for (const c of this.cells) {
        const d = c.box.distanceToPoint(p),
          n = d < c.far * (c.near && !force ? 1.06 : 1),
          g = c.sod && d > 32;
        if (n !== c.near || g !== c.gone) {
          c.near = n;
          c.gone = g;
          this._show(c);
        }
      }
    }
  };
