import * as THREE from 'three';
import { V3, D2R } from '../core/util.js';

/** Dollhouse view of one storey: roof, ceilings and storeys above are cut off. Settings: cut { above: metres over the floor, steps: { storey: { above, floor } } }; needs this.floors (heights) and this.footprints */
export const Cutaway = Base =>
  class extends Base {
    /** open floor plan of one storey (0-3) in orbit mode: roof, ceilings and all storeys above are taken off and the camera looks down on the rooms. null: the whole house again */
    setCutaway(f) {
      f ??= null;
      this._cutWant = f;
      if (f !== null && !this._clipReady) {
        this.dispatchEvent({ type: 'cutwait', floor: f });
        this._warmCut().then(() => {
          if (this._cutWant === f && this.mode === 'orbit') this.setCutaway(f);
        });
        return;
      } // first the shaders, then roof and camera together
      const o = this.orbit,
        was = this.cutaway ?? null;
      this.cutaway = f;
      this._visDirty = true;
      if (this.cap) this.cap.visible = false;
      if (f === null) {
        this._clip([]);
        if (was !== null && this._whole) this._orbitTo = this._whole;
        this.dispatchEvent({ type: 'cutchange', floor: null });
        return;
      }
      // a storey may cover only a part of the one below: there the cut can step down so that the rooms below lie open too
      const E = this.floors,
        K = this.set.cut,
        S = K.steps[f],
        y = E[f] + (S?.above ?? K.above),
        y2 = S ? E[S.floor] + K.above : y,
        X = S ? Math.max(...this.footprints[f].flat().map(p => p[0])) + 0.01 : 1e4;
      this._clip([new THREE.Plane(V3(0, -1, 0), y), new THREE.Plane(V3(0, -1, 0), y2), new THREE.Plane(V3(-1, 0, 0), X)]);
      // solid top on the cut walls: building outline minus the rooms
      const caps = (this._caps ||= {});
      if (!caps[f]) {
        const path = (P, T) => {
            const s = new T();
            P.forEach(([x, z], i) => s[i ? 'lineTo' : 'moveTo'](x, -z));
            return s;
          },
          east = P => {
            const R = [];
            P.forEach((a, i) => {
              const b = P[(i + 1) % P.length],
                q = [X, a[1] + ((b[1] - a[1]) * (X - a[0])) / (b[0] - a[0] || 1)];
              if (a[0] >= X) {
                R.push(a);
                if (b[0] < X) R.push(q);
              } else if (b[0] >= X) R.push(q);
            });
            return R;
          };
        const G = new THREE.Group(),
          top = (h, F, clip) => {
            const holes = Object.values(this.rooms)
              .filter(r => r.floor === F || (r.top > h && r.y < h))
              .map(r => clip(r.polygon))
              .filter(P => P.length > 2);
            const g = new THREE.ShapeGeometry(
              this.footprints[F].map(P => {
                const S = path(clip(P), THREE.Shape);
                S.holes = holes.map(P => path(P, THREE.Path));
                return S;
              })
            );
            const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x20262a, side: THREE.DoubleSide }));
            m.rotation.x = -Math.PI / 2;
            m.position.y = h - 0.004;
            G.add(m);
          };
        top(y, f, P => P);
        if (S) top(y2, S.floor, east);
        caps[f] = G;
        this.scene.add(G);
        G.updateMatrixWorld(true);
      }
      this.cap = caps[f];
      this.cap.visible = true;
      if (was === null) this._whole = { yaw: o.yaw, pitch: o.pitch, dist: o.dist, target: o.target.clone() };
      const F = this.footprints[S ? S.floor : f].flat(),
        x0 = Math.min(...F.map(p => p[0])),
        x1 = Math.max(...F.map(p => p[0])),
        z0 = Math.min(...F.map(p => p[1])),
        z1 = Math.max(...F.map(p => p[1])),
        a = this.camera.aspect,
        t = Math.tan(21 * D2R),
        tall = a < 0.9,
        L = (x1 - x0) / 2,
        W = (z1 - z0) / 2; // street on the left and ocean on the right; on an upright phone the street is at the bottom
      this._orbitTo = {
        yaw: tall ? -Math.PI / 2 : 0,
        pitch: (tall ? -80 : -72) * D2R,
        dist: 1.14 * Math.max((tall ? W : L) / (t * a), (tall ? L : W) / t) + 1.5,
        target: V3((x0 + x1) / 2, E[f], (z0 + z1) / 2),
      };
      this.dispatchEvent({ type: 'cutchange', floor: f });
    }
    /** is this material cut open? (plants and the garden stay whole) */
    _cutAt(m) {
      return m.userData.room !== 'SITE';
    }
    _clip(P) {
      this.renderer.localClippingEnabled = P.length > 0;
      for (const m of this.materialTable().values()) if (this._cutAt(m)) m.clippingPlanes = P;
    }
    // the sliced view needs its own version of every shader: built in the background, a few rooms at a time, before the cut is shown
    _warmCut() {
      return (this._clipJob ||= this._clipWarm([0, 1, 2].map(() => new THREE.Plane(V3(0, -1, 0), 99))).then(() => {
        this._clipReady = true;
      }));
    }
    async _clipWarm(P) {
      const r = this.renderer,
        n0 = new Set(r.info.programs),
        nap = ms => new Promise(f => setTimeout(f, ms));
      for (const g of Object.values(this.groups)) {
        const M = new Set();
        g.traverse(o => {
          if (o.material && o.material.userData.room && this._cutAt(o.material)) M.add(o.material);
        });
        if (!M.size) continue;
        const old = r.getRenderTarget();
        r.localClippingEnabled = true;
        for (const m of M) m.clippingPlanes = P;
        r.setRenderTarget(this.composer.renderTarget1);
        r.compile(g, this.camera, this.scene);
        r.setRenderTarget(old);
        r.localClippingEnabled = false;
        for (const m of M) m.clippingPlanes = null;
        await nap(8);
      }
      while (r.info.programs.some(p => !p.isReady())) await nap(30);
      for (const p of r.info.programs)
        if (!n0.has(p)) {
          p.getUniforms();
          await nap(0);
        }
    }
  };
