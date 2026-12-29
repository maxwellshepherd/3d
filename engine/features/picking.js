import * as THREE from 'three';
import { V3, D2R } from '../core/util.js';

/** What one points at: the object under the cursor, what a click does with it (doors, elevator, TVs, lights, fire, seats), and taking an object out of the scene so that it can be moved */
export const Picking = Base =>
  class extends Base {
    /** pick the object under normalised device coords (default: screen centre) */
    pick(x = 0, y = 0, far = 60) {
      const rc = (this._rc ||= new THREE.Raycaster());
      this.camera.updateMatrixWorld();
      rc.setFromCamera(new THREE.Vector2(x, y), this.camera);
      const ray = rc.ray,
        L = [],
        at = V3(),
        bx = new THREE.Box3();
      for (const o of this.list()) {
        // boxes first, then only the triangles of plausible objects
        if (o.category === 'glass' || !this.groups[o.group]?.visible) continue;
        if (o.node) {
          const e = o.node.matrixWorld.elements,
            c = o._bxAt;
          if (!c || c[0] !== e[12] || c[1] !== e[13] || c[2] !== e[14] || c[3] !== e[0]) {
            (o._bx ||= new THREE.Box3()).setFromObject(o.node);
            o._bxAt = [e[12], e[13], e[14], e[0]];
          }
          bx.copy(o._bx);
        } else bx.copy(o.box);
        if (bx.containsPoint(ray.origin)) L.push([0, o]);
        else if (ray.intersectBox(bx, at)) {
          const d = at.distanceTo(ray.origin);
          if (d < far) L.push([d, o]);
        }
      }
      L.sort((a, b) => a[0] - b[0]);
      let best = far,
        hit = null;
      const A = V3(),
        B = V3(),
        C = V3(),
        lr = new THREE.Ray(),
        im = new THREE.Matrix4();
      for (const [d, o] of L) {
        if (d > best) break;
        for (const part of o.parts) {
          const { mesh, start, count } = part;
          if (!mesh || !mesh.geometry.index) continue;
          mesh.updateWorldMatrix(true, false);
          lr.copy(ray).applyMatrix4(im.copy(mesh.matrixWorld).invert());
          const P = mesh.geometry.attributes.position.array,
            I = mesh.geometry.index.array,
            { x: ox, y: oy, z: oz } = lr.origin,
            { x: dx, y: dy, z: dz } = lr.direction;
          let near = best,
            at3 = -1;
          const BX = count > 600 ? this._blocks(part) : null,
            ix = 1 / dx,
            iy = 1 / dy,
            iz = 1 / dz;
          for (let k = start, n = start + count; k < n; k += 3) {
            if (BX && (k - start) % 384 === 0) {
              const j = (k - start) / 64,
                x1 = (BX[j] - ox) * ix,
                x2 = (BX[j + 3] - ox) * ix,
                y1 = (BX[j + 1] - oy) * iy,
                y2 = (BX[j + 4] - oy) * iy,
                z1 = (BX[j + 2] - oz) * iz,
                z2 = (BX[j + 5] - oz) * iz,
                t0 = Math.max(Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2)),
                t1 = Math.min(Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2));
              if (t1 < 0 || t0 > t1 || t0 > near) {
                k += 381;
                continue;
              }
            } // Moeller-Trumbore on the raw arrays (nodes only move and turn, so distances are the same in local space)
            const a = I[k] * 3,
              b = I[k + 1] * 3,
              c = I[k + 2] * 3,
              ax = P[a],
              ay = P[a + 1],
              az = P[a + 2],
              e1x = P[b] - ax,
              e1y = P[b + 1] - ay,
              e1z = P[b + 2] - az,
              e2x = P[c] - ax,
              e2y = P[c + 1] - ay,
              e2z = P[c + 2] - az,
              px = dy * e2z - dz * e2y,
              py = dz * e2x - dx * e2z,
              pz = dx * e2y - dy * e2x,
              det = e1x * px + e1y * py + e1z * pz;
            if (det > -1e-12 && det < 1e-12) continue;
            const q = 1 / det,
              tx = ox - ax,
              ty = oy - ay,
              tz = oz - az,
              u = (tx * px + ty * py + tz * pz) * q;
            if (u < 0 || u > 1) continue;
            const qx = ty * e1z - tz * e1y,
              qy = tz * e1x - tx * e1z,
              qz = tx * e1y - ty * e1x,
              v = (dx * qx + dy * qy + dz * qz) * q;
            if (v < 0 || u + v > 1) continue;
            const t = (e2x * qx + e2y * qy + e2z * qz) * q;
            if (t > 0 && t < near) {
              near = t;
              at3 = k;
            }
          }
          if (at3 >= 0) {
            best = near;
            const Q = mesh.geometry.attributes.position;
            A.fromBufferAttribute(Q, I[at3]);
            B.fromBufferAttribute(Q, I[at3 + 1]);
            C.fromBufferAttribute(Q, I[at3 + 2]);
            hit = {
              object: o,
              name: o.name,
              room: o.room,
              distance: near,
              point: lr.at(near, V3()).applyMatrix4(mesh.matrixWorld),
              normal: new THREE.Triangle(A, B, C).getNormal(V3()).transformDirection(mesh.matrixWorld),
            };
          }
        }
      }
      return hit;
    }
    // boxes round every 128 triangles of a part, made on first use, so that pointing at something tests a few hundred triangles and not all of them
    _blocks(p) {
      if (p.bx?.mesh === p.mesh) return p.bx.B;
      const P = p.mesh.geometry.attributes.position.array,
        I = p.mesh.geometry.index.array,
        B = new Float32Array(Math.ceil(p.count / 384) * 6);
      for (let j = 0, k = p.start, end = p.start + p.count; k < end; j += 6, k += 384) {
        let a = 1e9,
          b = 1e9,
          c = 1e9,
          d = -1e9,
          e = -1e9,
          f = -1e9;
        for (let i = k, n = Math.min(end, k + 384); i < n; i++) {
          const q = I[i] * 3,
            x = P[q],
            y = P[q + 1],
            z = P[q + 2];
          if (x < a) a = x;
          if (x > d) d = x;
          if (y < b) b = y;
          if (y > e) e = y;
          if (z < c) c = z;
          if (z > f) f = z;
        }
        B[j] = a - 1e-3;
        B[j + 1] = b - 1e-3;
        B[j + 2] = c - 1e-3;
        B[j + 3] = d + 1e-3;
        B[j + 4] = e + 1e-3;
        B[j + 5] = f + 1e-3;
      }
      p.bx = { mesh: p.mesh, B };
      return B;
    }
    /** what a click at (x,y) would do: {action, label, run} or null */
    interaction(x = 0, y = 0) {
      return this._use(x, y) || super.interaction?.(x, y) || null;
    }
    _use(x, y) {
      const far = this.mode === 'orbit' ? 0 : 3.4;
      if (!far) return null;
      const h = this.pick(x, y, far);
      if (!h?.object) return null;
      const o = h.object,
        d = this.doors.get(o.name) || (o.dyn?.type === 'follow' && this.doors.get(o.dyn.target));
      if (d) {
        if (d.elevator !== undefined)
          return {
            action: 'elevator',
            label: this.elevator.floor === d.elevator && !this.elevator.moving ? (d.target ? 'Close elevator' : 'Open elevator') : 'Call elevator',
            run: () => this.setDoor(d.name),
          };
        return { action: 'door', label: d.target ? 'Close door' : 'Open door', run: () => this.setDoor(d.name) };
      }
      {
        const f = /^elev_frame(\d)$/.exec(o.name);
        if (f) {
          const e = this.elevator,
            n = +f[1];
          if (e.moving && (e.dest === n || e.next === n)) return { action: 'elevator', label: 'Elevator is coming', run: () => {} };
          const here = !e.moving && e.floor === n,
            dd = [...this.doors.values()].find(q => q.elevator === n);
          return {
            action: 'elevator',
            label: here ? (dd?.target ? 'Close elevator' : 'Open elevator') : 'Call elevator',
            run: () => (here ? this.setDoor(dd.name) : this.callElevator(n)),
          };
        }
      }
      if (o.category === 'elevator')
        return { action: 'elevator-panel', label: 'Choose floor', run: () => this.dispatchEvent({ type: 'elevatorpanel' }) };
      if (o.category === 'electronics') {
        const s = this.screens.get(o.name);
        if (s) return { action: 'tv', label: s.on ? 'Turn TV off' : 'Turn TV on', run: () => this.setScreen(o.name, !s.on) };
      }
      if (/switches|sconce|lamp|_can_|fan|sputnik/.test(o.name) && this.rooms[o.room])
        return {
          action: 'lights',
          label: (this.lampLevels[o.room]?.value ?? 1) > 0.5 ? 'Lights off' : 'Lights on',
          run: () => this.toggleRoomLights(o.room),
        };
      if (/fireplace|flame/.test(o.name) && this.flame)
        return {
          action: 'fire',
          label: this.flame.visible ? 'Fire off' : 'Light fire',
          run: () => {
            this.flame.visible = !this.flame.visible;
            this._fireSet = true;
          },
        };
      const seat = this._seatFor(o.name, h.point);
      if (seat) return { action: 'sit', label: 'Sit', run: () => this.sit(seat) };
      return null;
    }
    _seatFor(n, p) {
      let b = null,
        bd = 9;
      const all = (this._seats ||= [...Object.values(this.rooms).flatMap(r => r.seats || []), ...(this.seats || [])]);
      for (const s of all)
        if (s.object === n) {
          const d = p.distanceTo(V3(...s.position));
          if (d < bd) {
            bd = d;
            b = s;
          }
        }
      return b;
    }
    sit(s) {
      const p = this.player;
      this.seated = { back: p.pos.clone() };
      p.pos.set(s.position[0], s.position[1] - 0.95, s.position[2]);
      p.yaw = (s.yaw + 180) * D2R;
      p.pitch = -0.04;
      p.eyeY = null;
      p.vel.set(0, 0, 0);
      this.dispatchEvent({ type: 'sit', seat: s });
    }
    /** detach a merged object into its own Object3D so it can be moved, animated or hidden */
    extract(name) {
      const o = this.object(name);
      if (!o) return null;
      if (o.node) return o.node;
      const G = new THREE.Group();
      G.name = name;
      G.userData.object = name;
      const c = o.box.getCenter(V3());
      c.y = o.box.min.y;
      G.position.copy(c);
      for (const p of o.parts) {
        const s = p.mesh.geometry,
          idx = s.index.array,
          map = new Map(),
          I = [];
        for (let k = p.start; k < p.start + p.count; k++) {
          const v = idx[k];
          let n = map.get(v);
          if (n === undefined) map.set(v, (n = map.size));
          I.push(n);
          idx[k] = 0;
        }
        s.index.needsUpdate = true;
        const sc = this._casters?.get(p.mesh);
        if (sc) {
          sc.g.index.array.fill(0, sc.at + p.start, sc.at + p.start + p.count);
          sc.g.index.needsUpdate = true;
        }
        const g = new THREE.BufferGeometry();
        const A = { position: 3, normal: 3, uv: 2, uv1: 2, aL: 2 };
        for (const [k, z] of Object.entries(A)) {
          const a = s.attributes[k];
          if (!a) continue;
          const out = new Float32Array(map.size * z);
          for (const [v, n] of map) for (let j = 0; j < z; j++) out[n * z + j] = a.getComponent(v, j) - (k === 'position' ? c.getComponent(j) : 0);
          g.setAttribute(k, new THREE.BufferAttribute(out, z));
        }
        g.setIndex(I);
        const m = new THREE.Mesh(g, p.mesh.material);
        m.castShadow = m.receiveShadow = true;
        m.userData = { room: o.room, items: [{ info: o, part: { start: 0, count: I.length } }] };
        G.add(m);
      }
      this._group(o.room || 'EXT').add(G);
      this._castAgain();
      if (this.seen) this.seen.on = false;
      /* the table knows only the furnished house */ G.updateMatrixWorld(true);
      o.parts = G.children.map(m => ({ mesh: m, start: 0, count: m.geometry.index.count }));
      o.node = G;
      return G;
    }
  };
