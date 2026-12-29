import * as THREE from 'three';
import { V3 } from '../core/util.js';

/** Reflections inside: every room gets a picture of its surroundings of its own (made when it is first seen, one side of a cube per frame), so that metal, glass and floors mirror the right room.
 * Hooks: _probeLight(room) sets the light for the picture and returns a function that puts it back, _probeStrength(material), *_afterOutside() */
export const RoomProbes = Base =>
  class extends Base {
    probePosition(room) {
      const r = this.rooms[room];
      let [x, z] = [0, 0];
      const s = r.spawn.position,
        p = r.polygon;
      for (const q of p) {
        x += q[0] / p.length;
        z += q[1] / p.length;
      }
      const inside = this._inside(p, x, z);
      if (!inside) {
        x = s[0];
        z = s[2];
      }
      const h = r.top - r.y;
      return V3(x, r.y + Math.min(h * 0.55, 1.9), z);
    }
    _requestProbes(all) {
      if (all) {
        this._job?.return();
        this._job = null;
        this._probesStale = new Set(['EXT', ...Object.keys(this.rooms)]);
      }
    }
    _captureProbe(room) {
      for (const _ of this._roomSlices(room));
    }
    /** one cube side per step, so that a new room costs a few short frames instead of one long one */
    *_roomSlices(room) {
      const X = room === 'EXT',
        P = this._roomPmrem || this.pmrem,
        out = V3(...this.set.probeOutside);
      P._setSize(this.q.roomProbe || this.q.probe);
      const rt = P._allocateTarget();
      let ok = false;
      try {
        const cube = new THREE.CubeCamera(0.1, X ? 5000 : 3000, P._getSourceTarget(true));
        cube.position.copy(X ? out : this.probePosition(room));
        for (let f = 0; f < 6; f++) {
          const vis = this._saveVis(),
            back = this._probeLight(room);
          if (X) {
            this._showOnly(new Set(['EXT', 'SITE']));
            this.root.visible = false;
            this.outdoor.visible = true;
          } else {
            this._showOnly(this._flood(room));
          }
          this._cubeSide(cube, f);
          if (X) this.root.visible = true;
          back?.();
          this._restoreVis(vis);
          yield;
        }
        P._applyPMREM(rt);
        ok = true;
      } finally {
        if (!ok) rt.dispose();
      }
      const old = this._roomPics.get(room);
      this._roomPics.delete(room);
      this._roomPics.set(room, rt);
      for (const m of this._surfaces())
        if (m.userData.room === room || (X && (m.userData.room === 'SITE' || !this.rooms[m.userData.room]))) {
          m.envMap = rt.texture;
          m.envMapIntensity = this._probeStrength(m);
        }
      if (X)
        this._farMats?.forEach(m => {
          m.envMap = rt.texture;
        });
      old?.dispose();
      // keep the reflections of the most recent rooms only
      if (this._envNone && this._roomPics.size > 28)
        for (const [k, t] of this._roomPics)
          if (k !== 'EXT' && k !== room && !this.visibleRooms.has(k)) {
            for (const m of this._surfaces()) if (m.envMap === t.texture) m.envMap = this._envNone.texture;
            t.dispose();
            this._roomPics.delete(k);
            this._probesStale?.add(k);
            break;
          }
      if (X) {
        yield;
        yield* this._afterOutside();
      }
    }
    _cubeSide(cube, f) {
      const r = this.renderer,
        T = cube.renderTarget.texture,
        bg = this.scene.background,
        old = r.getRenderTarget();
      if (cube.coordinateSystem !== r.coordinateSystem) {
        cube.coordinateSystem = r.coordinateSystem;
        cube.updateCoordinateSystem();
      }
      cube.updateMatrixWorld();
      const mip = T.mipmapsAutoUpdate;
      T.mipmapsAutoUpdate = f === 5;
      if (bg === null) this.scene.background = r.getClearColor((this._clearCol ||= new THREE.Color()));
      r.setRenderTarget(cube.renderTarget, f, 0);
      r.render(this.scene, cube.children[f]);
      r.setRenderTarget(old);
      T.mipmapsAutoUpdate = f === 5 ? mip : true;
      this.scene.background = bg;
    }
    _probeStep(n) {
      if (n === 1 && this._job) {
        if (this._job.next().done) this._job = null;
        return;
      }
      const s = this._probesStale;
      if (!s?.size && !this._job) return;
      const want = [];
      if (n > 1 && this._job) {
        for (const _ of this._job);
        this._job = null;
      }
      if (n > 1 && s.has('EXT')) want.push('EXT');
      if (this.room && s.has(this.room)) want.push(this.room);
      if (n === 1 && s.has('EXT')) want.push('EXT');
      for (const r of this.visibleRooms) if (r !== this.room && s.has(r) && this.rooms[r]) want.push(r);
      if (!want.length && (this._idle = (this._idle ?? 0) + 1) > 20) {
        this._idle = 0;
        const near = this.room && this.rooms[this.room].visible.find(r => s.has(r));
        if (near) want.push(near);
      }
      if (n > 1)
        for (const r of want.slice(0, n)) {
          this._captureProbe(r);
          s.delete(r);
        }
      else if (want.length) {
        s.delete(want[0]);
        this._job = this._roomSlices(want[0]);
        this._job.next();
      }
    }
    _surfaces() {
      return this.materialTable().values();
    }
    _probeLight() {}
    _probeStrength() {
      return 1;
    }
    *_afterOutside() {}
  };
