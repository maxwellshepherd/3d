import * as THREE from 'three';
import { V3, clamp } from '../core/util.js';

/** The room mirrored in the floor one stands on, or the house in a pool: one more small picture per frame (u.tPl, u.uPlM, u.uPl), blurred by the materials that use it */
export const FloorMirror = Base =>
  class extends Base {
    /** mirrored view of the floor you stand on, or of the pool: sampled, blurred by roughness, by floors and water */
    _updatePlanar() {
      const u = this.u,
        q = this.q.planar;
      u.uPl.value.x = 0;
      if (!q || this.mode === 'orbit') return;
      const cam = this.camera,
        room = this.room && this.rooms[this.room];
      let y,
        water = false;
      if (room) y = room.y + 0.003;
      else {
        const P = (this._poolBox ||= (() => {
          const b = new THREE.Box3();
          for (const o of this._waters) {
            if (o.geometry.boundingBox === null) o.geometry.computeBoundingBox();
            const s = o.geometry.boundingBox.getSize(V3());
            if (s.x * s.z > 20) b.copy(o.geometry.boundingBox);
          }
          return b;
        })());
        if (
          P.isEmpty() ||
          (!this.outdoor.visible && !this.visibleRooms.has('EXT')) ||
          P.distanceToPoint(cam.position) > 30 ||
          cam.position.y < P.max.y + 0.1
        )
          return;
        y = P.max.y;
        water = true;
      }
      const f = V3(0, 0, -1).applyQuaternion(cam.quaternion);
      if (cam.position.y < y + 0.05 || Math.asin(clamp(f.y, -1, 1)) * 57.3 - cam.fov / 2 > 2) return;
      const sz = this.renderer.getDrawingBufferSize(new THREE.Vector2()),
        w = Math.max(64, Math.round((sz.x * q) / 4) * 4),
        h = Math.max(64, Math.round((sz.y * q) / 4) * 4);
      const rt = (this._plRT ||= new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        samples: this.climb
          ? this.q.msaa
          : 0 /* switched on in the middle of a walk: same kind of target as the picture itself, so the graphics driver has nothing to prepare */,
      }));
      if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
      const v = (this._plCam ||= new THREE.PerspectiveCamera());
      v.fov = cam.fov;
      v.aspect = cam.aspect;
      v.near = cam.near;
      v.far = cam.far;
      v.position.set(cam.position.x, 2 * y - cam.position.y, cam.position.z);
      const up = V3(0, 1, 0).applyQuaternion(cam.quaternion);
      v.up.set(up.x, -up.y, up.z);
      v.lookAt(v.position.x + f.x, v.position.y - f.y, v.position.z + f.z);
      v.updateMatrixWorld();
      v.updateProjectionMatrix();
      u.uPlM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
      const pl = new THREE.Plane(V3(0, 1, 0), -y - 0.004).applyMatrix4(v.matrixWorldInverse),
        c = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant),
        e = v.projectionMatrix.elements,
        k = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
      c.multiplyScalar(2 / c.dot(k));
      e[2] = c.x;
      e[6] = c.y;
      e[10] = c.z + 1;
      e[14] = c.w;
      v.projectionMatrixInverse.copy(v.projectionMatrix).invert();
      const hid = [];
      if (this.reflector?.visible) {
        this.reflector.visible = false;
        hid.push(this.reflector);
      }
      for (const m of this._waters)
        if (m.visible) {
          m.visible = false;
          hid.push(m);
        }
      // the reflection is blurred: parts with little surface (handles, plugs, screws, signs) never show in it, so they are not drawn
      for (const m of (this._plSmall ||= (() => {
        const a = [];
        for (const g of Object.values(this.groups))
          g.traverse(o => {
            if (o.isMesh && o.userData.area < (['EXT', 'SITE'].includes(o.userData.room) ? 12 : 1.5)) a.push(o);
          });
        return a;
      })()))
        if (m.visible) {
          m.visible = false;
          hid.push(m);
        }
      if (water)
        for (const m of (this._plRooms ||= (() => {
          const a = [];
          for (const g of Object.values(this.groups))
            g.traverse(o => {
              if (o.isMesh && o.userData.area < 12 && !o.material.transparent) a.push(o);
            });
          return a;
        })()))
          if (m.visible) {
            m.visible = false;
            hid.push(m);
          }
      const T = u.tPl.value;
      u.tPl.value = null;
      const r = this.renderer,
        old = r.getRenderTarget(),
        au = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      r.setRenderTarget(rt);
      r.clear();
      r.render(this.scene, v);
      r.setRenderTarget(old);
      r.shadowMap.autoUpdate = au;
      for (const o of hid) o.visible = true;
      u.tPl.value = rt.texture;
      u.uPl.value.set(this._fx.planar ? 0.5 + 0.5 * this._fx.planar.k : 1, y);
    }
    _extraEffects(F) {
      super._extraEffects(F);
      if (!this.q.planar)
        F.planar = {
          k: 0,
          to: 0,
          set: k => {
            this.q.planar = k > 0 ? this.levels.medium.planar : 0;
          },
        };
    }
  };
