import * as THREE from 'three';
import { V3, clamp, D2R, ease } from './util.js';

/**
 * Walking (a capsule against the collider), flying and circling, and where the camera ends up.
 * Other parts hook in: _blockers(seg, R) pushes the visitor out of things that move (doors), _floor(p, g) lets something carry the visitor (elevator).
 */
export const Movement = Base =>
  class extends Base {
    look(dx, dy) {
      if (this.mode === 'orbit') {
        const o = this.orbit;
        this._orbitTo = null;
        o.yaw -= dx;
        o.pitch = clamp(o.pitch - dy, -1.52, this.set.orbit.top);
        return;
      }
      const p = this.player;
      p.yaw -= dx;
      p.pitch = clamp(p.pitch - dy, -1.5, 1.5);
    }
    zoom(k) {
      this._orbitTo = null;
      const O = this.set.orbit;
      if (this.orbit) this.orbit.dist = clamp(this.orbit.dist * k, O.min, O.max);
    }
    pan(dx, dy) {
      this._orbitTo = null;
      const o = this.orbit,
        s = o.dist * 0.0012,
        t = o.target,
        L = this.set.limits.pan;
      t.x += (-Math.cos(o.yaw) * dx - Math.sin(o.yaw) * dy) * s;
      t.z += (Math.sin(o.yaw) * dx - Math.cos(o.yaw) * dy) * s;
      if (L) {
        t.x = clamp(t.x, L[0], L[1]);
        t.z = clamp(t.z, L[2], L[3]);
      }
    }
    /** vertical lens shift (fraction of the image height), as used for architectural photos: keeps walls upright */
    _lens(s) {
      const c = this.camera;
      if (!s && !c.view) return;
      c.view = s ? { enabled: true, fullWidth: 1, fullHeight: 1, offsetX: 0, offsetY: -s, width: 1, height: 1 } : null;
      c.updateProjectionMatrix();
    }
    /** put the camera anywhere (metres, degrees); it stays free of walls and gravity until setMode('walk') or teleport() */
    setCamera({ position, yaw = 0, pitch = 0, roll = 0, fov = 68, shift = 0 }) {
      if (this.mode !== 'fly') this.setMode('fly');
      this._slide = null;
      const p = this.player;
      p.pos.fromArray(position);
      p.vel.set(0, 0, 0);
      p.yaw = yaw * D2R;
      p.pitch = pitch * D2R;
      p.eyeY = null;
      this._roll = roll * D2R;
      this.fov = fov;
      this._lens(shift);
      this._place(0);
      this._jumped();
    }
    /** the view has changed at once: what adapts slowly should follow at once too */
    _jumped() {}
    _place(dt) {
      const p = this.player,
        c = this.camera;
      if (this.mode === 'orbit') {
        const o = this.orbit,
          g = this._orbitTo;
        if (g) {
          const k = 1 - Math.exp(-dt * 4.5),
            q = Math.atan2(Math.sin(g.yaw - o.yaw), Math.cos(g.yaw - o.yaw));
          o.yaw += q * k;
          o.pitch += (g.pitch - o.pitch) * k;
          o.dist += (g.dist - o.dist) * k;
          o.target.lerp(g.target, k);
          if (Math.abs(q) + Math.abs(g.pitch - o.pitch) < 0.002 && Math.abs(g.dist - o.dist) < 0.02) this._orbitTo = null;
        }
        c.position
          .set(Math.sin(o.yaw) * Math.cos(o.pitch), -Math.sin(o.pitch), Math.cos(o.yaw) * Math.cos(o.pitch))
          .multiplyScalar(o.dist)
          .add(o.target);
        c.lookAt(o.target);
        if (c.fov !== 42) {
          c.fov = 42;
          c.updateProjectionMatrix();
        }
        return;
      }
      if (c.fov !== this.fov) {
        c.fov = this.fov;
        c.updateProjectionMatrix();
      }
      const fly = this.mode === 'fly',
        ty = p.pos.y + (fly ? 0 : p.eye - (p.crouching && !this.seated ? p.crouchBy : 0));
      p.eyeY =
        p.eyeY === null || (fly && !this.set.softFlight) ? ty : Math.abs(ty - p.eyeY) > 0.7 ? ty : p.eyeY + (ty - p.eyeY) * (1 - Math.exp(-dt * 16));
      c.position.set(p.pos.x, p.eyeY, p.pos.z);
      c.rotation.set(p.pitch, p.yaw, fly ? this._roll || 0 : 0);
    }
    _move(dt) {
      const p = this.player,
        i = this.input,
        L = this.set.limits;
      if (this._slide) {
        const s = this._slide;
        s.t = Math.min(1, s.t + dt / 0.5);
        p.pos.lerpVectors(s.from, s.to, ease(s.t));
        p.vel.set(0, 0, 0);
        if (s.t === 1) this._slide = null;
        return;
      }
      const f = V3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw)),
        r = V3(-f.z, 0, f.x),
        w = V3().addScaledVector(f, -i.z).addScaledVector(r, i.x);
      if (w.lengthSq() > 1) w.normalize();
      if (this.mode === 'fly') {
        if (this.onRails) return;
        if (i.x || i.y || i.z) this._roll = 0;
        const v = V3(0, 0, i.z)
          .applyEuler(new THREE.Euler(p.pitch, p.yaw, 0, 'YXZ'))
          .addScaledVector(r, i.x);
        v.y += i.y;
        p.vel.lerp(v.multiplyScalar(i.run ? this.speed.flyFast : this.speed.fly), 1 - Math.exp(-dt * 9));
        p.pos.addScaledVector(p.vel, dt);
        if (L.fly) p.pos.set(clamp(p.pos.x, L.fly[0], L.fly[1]), clamp(p.pos.y, L.fly[2], L.fly[3]), clamp(p.pos.z, L.fly[4], L.fly[5]));
        return;
      }
      if (i.crouch) p.crouching = true;
      else if (p.crouching && this._canStand()) p.crouching = false;
      const sp = p.crouching ? this.speed.crouch : i.run ? this.speed.run : this.speed.walk,
        k = 1 - Math.exp(-dt * 12);
      p.vel.x += (w.x * sp - p.vel.x) * k;
      p.vel.z += (w.z * sp - p.vel.z) * k;
      const N = Math.ceil(dt / 0.012);
      for (let n = 0; n < N; n++) this._step(dt / N);
      if (p.pos.y < L.fall) this.teleport(this.set.start);
    }
    _canStand() {
      const p = this.player,
        T = this.collider.geometry.boundsTree,
        ray = (this._upRay ||= new THREE.Ray(V3(), V3(0, 1, 0))),
        y = p.pos.y + 0.75;
      for (const [x, z] of [
        [0, 0],
        [0.16, 0],
        [-0.16, 0],
        [0, 0.16],
        [0, -0.16],
      ]) {
        ray.origin.set(p.pos.x + x, y, p.pos.z + z);
        if (T.raycastFirst(ray, THREE.DoubleSide, 0, p.height - 0.75)) return false;
      }
      return true;
    }
    /** a small hop, only when standing on something in walk mode */
    jump() {
      const p = this.player;
      if (this.mode !== 'walk' || !p.grounded || this.seated) return false;
      p.vel.y = 3;
      p.grounded = false;
      return true;
    }
    /** height of whatever lies below a point */
    _ground(x, y, z) {
      const T = this.collider.geometry.boundsTree,
        ray = (this._ray ||= new THREE.Ray(V3(), V3(0, -1, 0)));
      ray.origin.set(x, y, z);
      const q = T.raycastFirst(ray, THREE.DoubleSide, 0, 30);
      return q ? q.point.y : -1e9;
    }
    _blockers() {}
    _floor(p, g) {
      return g;
    }
    _step(dt) {
      const p = this.player,
        R = p.radius,
        T = this.collider.geometry.boundsTree;
      p.vel.y = p.grounded ? -1.2 : p.vel.y - 9.8 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const lift = 0.32,
        seg = (this._seg ||= new THREE.Line3()),
        box = (this._box ||= new THREE.Box3()),
        a = V3(),
        b = V3();
      seg.start.set(p.pos.x, p.pos.y + R + lift, p.pos.z);
      seg.end.set(p.pos.x, p.pos.y + p.height - (p.crouching ? p.crouchBy : 0) - R, p.pos.z);
      box.makeEmpty().expandByPoint(seg.start).expandByPoint(seg.end).expandByScalar(R);
      // walls: capsule raised by the step height
      T.shapecast({
        intersectsBounds: q => q.intersectsBox(box),
        intersectsTriangle: t => {
          const d = t.closestPointToSegment(seg, a, b);
          if (d < R) {
            const n = b.sub(a);
            if (d < 1e-6) return;
            n.normalize();
            if (Math.abs(n.y) < 0.75) {
              n.y = 0;
              n.normalize();
            }
            seg.start.addScaledVector(n, R - d);
            seg.end.addScaledVector(n, R - d);
          }
        },
      });
      this._blockers(seg, R);
      p.pos.x = seg.start.x;
      p.pos.z = seg.start.z;
      if (seg.start.y < p.pos.y + R + lift - 0.02 && p.vel.y > 0) p.vel.y = 0;
      // ground: five short rays, highest walkable hit within step height
      const ray = (this._ray ||= new THREE.Ray(V3(), V3(0, -1, 0)));
      let g = -1e9;
      const top = p.pos.y + 0.62;
      for (const [ox, oz] of [
        [0, 0],
        [0.13, 0],
        [-0.13, 0],
        [0, 0.13],
        [0, -0.13],
      ]) {
        ray.origin.set(p.pos.x + ox, top, p.pos.z + oz);
        const h = T.raycastFirst(ray, THREE.DoubleSide, 0, 30);
        if (h && Math.abs(h.face.normal.y) > 0.55) g = Math.max(g, h.point.y);
      }
      g = this._floor(p, g);
      const dy = p.pos.y - g;
      if (dy <= (p.grounded ? 0.34 : 0.02) && p.vel.y <= 0) {
        p.pos.y = g;
        p.grounded = true;
        p.vel.y = 0;
      } else p.grounded = false;
    }
    /** something new stands where the visitor is: ease to the nearest free spot */
    _unstick() {
      if (this.mode !== 'walk' || this.onRails) return;
      this._slide = null;
      const p = this.player.pos,
        free = q => {
          const s = new THREE.Line3(V3(q.x, q.y + 0.55, q.z), V3(q.x, q.y + 1.5, q.z)),
            b = new THREE.Box3().setFromPoints([s.start, s.end]).expandByScalar(0.24),
            a = V3(),
            c = V3();
          let hit = false;
          this.collider.geometry.boundsTree.shapecast({
            intersectsBounds: x => x.intersectsBox(b),
            intersectsTriangle: t => {
              if (t.closestPointToSegment(s, a, c) < 0.23) return (hit = true);
            },
          });
          return !hit && Math.abs(this._ground(q.x, q.y + 0.7, q.z) - q.y) < 0.4;
        };
      if (free(p)) return;
      for (let r = 0.15; r < 4; r += 0.15)
        for (let i = 0; i < 16; i++) {
          const q = V3(p.x + r * Math.cos(i * 0.3927), p.y, p.z + r * Math.sin(i * 0.3927));
          if (free(q)) {
            this._slide = { to: q, t: 0, from: p.clone() };
            return;
          }
        }
    }
    /** get up from a seat */
    stand() {
      if (!this.seated) return;
      this.player.pos.copy(this.seated.back);
      this.seated = null;
      this.player.eyeY = null;
      this.dispatchEvent({ type: 'stand' });
    }
  };
