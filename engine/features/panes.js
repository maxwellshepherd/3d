import * as THREE from 'three';
import { V3, ease } from '../core/util.js';
import { SI } from './states.js';

/** True mirror image in the group of window panes that fills most of the view; the other panes show the cube pictures */
export const Panes = Base =>
  class extends Base {
    /** resolution of the mirror image, share of the picture's. quality.pane; or quality.mirror where that is not the size of wall mirrors in pixels */
    get _paneShare() {
      const { pane, mirror } = this.q;
      return pane ?? (mirror > 1 ? 0.46 : mirror);
    }
    /** window panes lying in one plane, for the true mirror image; only near the deck and the garden rooms */
    _panes() {
      const G = [],
        a = V3(),
        b = V3(),
        c = V3(),
        n = V3(),
        P = V3(...this.set.reflect.near);
      for (const m of this.meshes) {
        const u = m.userData.b;
        if (u.m !== this.set.mirror.material || u.z.startsWith('dyn:')) continue;
        const g = m.geometry,
          p = g.attributes.position,
          I = g.index,
          N = I ? I.count : p.count,
          at = (i, v) => v.fromBufferAttribute(p, I ? I.getX(i) : i).applyMatrix4(m.matrixWorld);
        for (let i = 0; i + 5 < N; i += 6) {
          at(i, a);
          at(i + 1, b);
          at(i + 2, c);
          n.subVectors(b, a).cross(c.sub(a));
          const A = n.length();
          n.normalize();
          at(i + 2, c);
          const o = a.clone().add(c).multiplyScalar(0.5),
            e = [0, 1, 2, 3, 4, 5].map(k => at(i + k, V3()).clone());
          if (A < 0.12 || Math.abs(n.y) > 0.05 || o.distanceTo(P) > this.set.mirror.radius) continue;
          const nn = n.clone();
          let q = G.find(q => Math.abs(q.n.dot(nn)) > 0.999 && Math.abs(q.d - o.dot(q.n)) < 0.07 && q.s === SI[u.s]);
          if (!q) G.push((q = { n: nn, d: o.dot(nn), s: SI[u.s], L: [] }));
          q.L.push({ o, A, e, r: Math.max(...e.map(v => v.distanceTo(o))) });
        }
      }
      return G;
    }
    _mirrorPick(dt) {
      if (!this._paneShare || !this._cubes) return;
      const G = (this._paneSets ||= this._panes()),
        cam = this.camera,
        M = (this._mir ||= {
          now: null,
          k: 0,
          rt: null,
          cam: new THREE.PerspectiveCamera(),
          f: new THREE.Frustum(),
          m: new THREE.Matrix4(),
          s: new THREE.Sphere(),
        });
      cam.updateMatrixWorld();
      const p = cam.position;
      M.f.setFromProjectionMatrix(M.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      let best = null,
        top = 0.026;
      for (const g of G) {
        if ((g.s === 1 && this._k === 1) || (g.s === 2 && this._k === 0)) continue;
        const h = g.n.dot(p) - g.d,
          H = Math.abs(h);
        if (H < 0.12 || H > 14) continue;
        let v = 0;
        g.vis = [];
        for (const q of g.L) {
          M.s.set(q.o, q.r);
          if (!M.f.intersectsSphere(M.s)) continue;
          v += (q.A * H) / Math.pow(Math.max(q.o.distanceTo(p), 0.6), 3);
          g.vis.push(q);
        }
        if (g === M.now) v *= 1.35;
        if (v > top) {
          top = v;
          best = g;
        }
      }
      if (best === M.now) M.k = Math.min(1, M.k + dt / 0.22);
      else if (M.k > 0 && M.now?.vis?.length) M.k = Math.max(0, M.k - dt / 0.15);
      else {
        M.now = best;
        M.k = 0;
      }
      if (this._snap) {
        M.now = best;
        M.k = 1;
      }
    }
    _mirror() {
      const M = this._mir,
        u = this.u;
      if (!M || !M.now || !M.now.vis?.length || M.k <= 0) {
        u.uMirK.value = 0;
        return;
      }
      // every fourth frame is enough while one moves slowly: the picture is laid on the glass by projection, so it stays in place while one turns
      {
        const c = this.camera,
          e = c.matrixWorld.elements,
          L = (M.last ||= { f: V3(), p: V3() }),
          whole = this._k === 0 || this._k === 1;
        if (
          whole &&
          !this._snap &&
          L.g === M.now &&
          L.k === this._k &&
          L.fresh > 0 &&
          L.p.distanceToSquared(c.position) < 0.09 &&
          L.f.x * -e[8] + L.f.y * -e[9] + L.f.z * -e[10] > 0.997 &&
          L.fov === c.fov
        ) {
          L.fresh--;
          u.uMirK.value = ease(M.k);
          return;
        }
        L.g = M.now;
        L.k = this._k;
        L.fresh = whole ? 7 : 0;
        L.p.copy(c.position);
        L.f.set(-e[8], -e[9], -e[10]);
        L.fov = c.fov;
      }
      const r = this.renderer,
        cam = this.camera,
        v = M.cam,
        g = M.now,
        s = Math.sign(g.n.dot(cam.position) - g.d),
        n = (M.n ||= V3()),
        c = r.domElement,
        W = Math.max(64, Math.round(c.width * this._paneShare)),
        H = Math.max(64, Math.round(c.height * this._paneShare));
      n.copy(g.n).multiplyScalar(s);
      const d = g.d * s;
      if (!M.rt) {
        M.rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, generateMipmaps: false, samples: 4 });
        u.tMir.value = M.rt.texture;
      } else if (M.rt.width !== W || M.rt.height !== H) M.rt.setSize(W, H);
      // the camera seen in the glass; the picture is cropped to the panes in view
      const e = cam.matrixWorld.elements,
        flip = q => q.addScaledVector(n, -2 * q.dot(n)),
        pos = V3().copy(cam.position);
      pos.addScaledVector(n, -2 * (pos.dot(n) - d));
      const up = flip(V3(e[4], e[5], e[6])),
        fw = flip(V3(-e[8], -e[9], -e[10]));
      v.position.copy(pos);
      v.up.copy(up);
      v.lookAt(pos.clone().add(fw));
      v.updateMatrixWorld();
      v.matrixWorldInverse.copy(v.matrixWorld).invert();
      v.projectionMatrix.copy(cam.projectionMatrix);
      let x0 = 1,
        x1 = -1,
        y0 = 1,
        y1 = -1,
        full = false;
      const t = new THREE.Vector4(),
        VP = new THREE.Matrix4().multiplyMatrices(v.projectionMatrix, v.matrixWorldInverse);
      for (const q of g.vis)
        for (const w of q.e) {
          t.set(w.x, w.y, w.z, 1).applyMatrix4(VP);
          if (t.w < 0.05) {
            full = true;
            break;
          }
          x0 = Math.min(x0, t.x / t.w);
          x1 = Math.max(x1, t.x / t.w);
          y0 = Math.min(y0, t.y / t.w);
          y1 = Math.max(y1, t.y / t.w);
        }
      if (full) {
        x0 = y0 = -1.08;
        x1 = y1 = 1.08;
      }
      x0 = Math.max(-1.08, x0 - 0.08);
      y0 = Math.max(-1.08, y0 - 0.08);
      x1 = Math.min(1.08, x1 + 0.08);
      y1 = Math.min(1.08, y1 + 0.08);
      if (x1 - x0 < 0.01 || y1 - y0 < 0.01) {
        u.uMirK.value = 0;
        return;
      }
      const sx = 2 / (x1 - x0),
        sy = 2 / (y1 - y0);
      v.projectionMatrix.premultiply(
        new THREE.Matrix4().set(sx, 0, 0, -(x1 + x0) / (x1 - x0), 0, sy, 0, -(y1 + y0) / (y1 - y0), 0, 0, 1, 0, 0, 0, 0, 1)
      );
      u.uMirM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
      u.uMirP.value.set(n.x, n.y, n.z, d);
      u.uMirK.value = ease(M.k);
      // near plane = the glass
      {
        const pl = new THREE.Plane(n.clone(), -d + -0.0).applyMatrix4(v.matrixWorldInverse),
          P = v.projectionMatrix.elements,
          iv = new THREE.Matrix4().copy(v.projectionMatrix).invert(),
          C = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant - 0.01),
          Q = new THREE.Vector4(Math.sign(C.x), Math.sign(C.y), 1, 1).applyMatrix4(iv);
        C.multiplyScalar(2 / C.dot(Q));
        P[2] = C.x - P[3];
        P[6] = C.y - P[7];
        P[10] = C.z - P[11];
        P[14] = C.w - P[15];
      }
      v.projectionMatrixInverse.copy(v.projectionMatrix).invert();
      v.layers.mask = 1 | (u.uState.value > 0.5 ? 4 : 2);
      const lv = this._lodFor((M.far ||= V3(0, 4000, 0))),
        old = r.getRenderTarget(),
        auto = v.matrixWorldAutoUpdate;
      v.matrixWorldAutoUpdate = false;
      r.setRenderTarget(M.rt);
      r.clear();
      const gl = (M.glass ||= this.meshes.filter(m => m.userData.b?.m === this.set.mirror.material)),
        vis = gl.map(m => m.visible);
      for (const m of gl) m.visible = false;
      /* other panes would show their coarse picture in the mirror */ r.render(this.scene, v);
      gl.forEach((m, i) => {
        m.visible = vis[i];
      });
      r.setRenderTarget(old);
      v.matrixWorldAutoUpdate = auto;
      lv();
    }
  };
