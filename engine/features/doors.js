import * as THREE from 'three';
import { V3, clamp, D2R } from '../core/util.js';

/** Doors that open as one walks up to them, and an elevator. Hook: _castAgain() after an outside door has moved (sunlight falls in) */
export const Doors = Base =>
  class extends Base {
    _doors() {
      for (const d of this.doorList) {
        const o = this.object(d.object);
        if (!o?.node) continue;
        const box = new THREE.Box3(V3(...d.min), V3(...d.max));
        this.doors.set(d.object, {
          ...d,
          name: d.object,
          node: o.node,
          home: o.node.position.clone(),
          followers: (d.followers || [])
            .map(f => {
              const n = this.object(f)?.node;
              return n && { n, home: n.position.clone() };
            })
            .filter(Boolean),
          open: 0,
          target: 0,
          box,
          pinned: false,
          c: V3(...d.center),
          closet: d.rooms.some(r => this.rooms[r]?.kind === 'closet'),
        });
      }
      const E = this.elevatorPlan;
      this.elevator = null;
      if (!E) return;
      const cab = this.object(E.object);
      this.elevator = { ...E, node: cab.node, y: 0, target: 0, floor: 0, moving: false, homeY: cab.node.position.y };
      for (const o of this.list()) if (o.dyn?.type === 'follow' && o.dyn.target === E.object) o.node && this.elevator.node.attach(o.node);
    }
    /** open / close / toggle a door by object name */
    setDoor(name, open) {
      const d = this.doors.get(name);
      if (!d) return false;
      if (d.elevator !== undefined && this.elevator && open && (this.elevator.moving || this.elevator.floor !== d.elevator)) {
        this.callElevator(d.elevator);
        d.pending = true;
        return true;
      }
      d.target = open === undefined ? +(d.target < 0.5) : +!!open;
      d.pinned = true;
      this.dispatchEvent({ type: 'door', name, open: !!d.target, rooms: d.rooms });
      return true;
    }
    callElevator(floor) {
      const e = this.elevator;
      if (e.moving) {
        if (floor !== e.dest) {
          e.next = floor;
          e.hold = 3.5;
        }
        return;
      }
      e.next = undefined;
      for (const d of this.doors.values()) if (d.elevator !== undefined) d.target = 0;
      e.dest = floor;
      e.wait = 0.9;
      e.moving = floor !== e.floor;
      if (!e.moving) this._elevDoor(floor, 1);
      this.dispatchEvent({ type: 'elevator', floor, moving: e.moving });
    }
    _elevDoor(f, open) {
      for (const d of this.doors.values())
        if (d.elevator === f) {
          d.target = open;
          d.pinned = true;
        }
    }
    inElevator(p = this.player.pos) {
      const e = this.elevator;
      return !!e && Math.abs(p.x - e.x) < e.half[0] && Math.abs(p.z - e.z) < e.half[1] && p.y > e.floors[0] - 1.3 && p.y < e.floors.at(-1) + 2.6;
    }
    _updateDoors(dt) {
      const p = this.player.pos,
        e = this.elevator;
      let moved = false;
      if (e && !e.moving && e.next !== undefined && (e.hold -= dt) < 0) this.callElevator(e.next); // called while it was on its way elsewhere
      if (e?.moving) {
        if (e.wait > 0) e.wait -= dt;
        else {
          const ty = e.floors[e.dest],
            dy = ty - e.y,
            st = Math.sign(dy) * Math.min(Math.abs(dy), dt * Math.min(1.6, 0.25 + Math.abs(dy) * 1.2));
          e.y += st;
          if (this.inElevator()) {
            p.y += st;
            this.player.eyeY = null;
          }
          if (Math.abs(ty - e.y) < 0.004) {
            e.y = ty;
            e.floor = e.dest;
            e.moving = false;
            this._elevDoor(e.floor, 1);
            for (const d of this.doors.values()) d.pending = false;
            this.dispatchEvent({ type: 'elevator', floor: e.floor, moving: false });
          }
        }
        e.node.position.y = e.homeY + e.y;
      }
      for (const d of this.doors.values()) {
        const dist = Math.hypot(d.c.x - p.x, d.c.z - p.z),
          near = Math.abs(d.min[1] - p.y) < 1.4 && this.mode !== 'orbit';
        if (this.autoDoors && !this.onRails && d.elevator === undefined && !d.closet) {
          const w = d.type === 'slide' ? 0.5 : 0;
          if (!d.pinned) d.target = near && dist < 1.55 + w ? 1 : d.target && near && dist < 2.6 + w ? 1 : 0;
        }
        if (d.pinned && (dist > 5 || !near) && d.elevator === undefined) {
          d.pinned = false;
        }
        if (d.open !== d.target) {
          const s = dt * (d.type === 'slide' ? 1.5 : 1.9);
          d.open = d.target > d.open ? Math.min(d.target, d.open + s) : Math.max(d.target, d.open - s);
          const k = d.open * d.open * (3 - 2 * d.open);
          if (d.type === 'hinge') {
            d.node.rotation.y = d.angle * D2R * k;
            for (const f of d.followers) f.n.rotation.y = d.node.rotation.y; // the pane of a glass door
          } else {
            const v = (d.sv ||= V3(...d.slide));
            d.node.position.copy(d.home).addScaledVector(v, k);
            for (const f of d.followers) f.n.position.copy(f.home).addScaledVector(v, k);
          }
          if (d.rooms.includes('EXT')) moved = true;
          this._visDirty = true;
        }
      }
      if (moved ? (this._doorSun = !this._doorSun) : this._doorSunLate) this._castAgain();
      this._doorSunLate = moved; // every other frame while an outside door swings, and once when it stops
    }
    /** doors and their frames stand between two rooms: each face is lit with the balance of the room it looks into. Returns the other room and the direction towards it */
    _doorPair(grp, room) {
      if (!grp.startsWith('D|')) return null;
      const P = (this._dpairs ||= {}),
        k = grp + '>' + room;
      if (k in P) return P[k];
      const R = grp.slice(2).split('|'),
        to = R.find(r => r !== room),
        d = this.doorList.find(d => d.rooms.join('|') === R.join('|') && d.min);
      if (!R.includes(room) || !to || !this.rooms[to] || !d || !this.rooms[room]) return (P[k] = null); // outside doors: their stored light is cut off at indoor levels, so they keep the balance of the room
      const x = d.max[0] - d.min[0] < d.max[2] - d.min[2],
        c = [(d.min[0] + d.max[0]) / 2, (d.min[2] + d.max[2]) / 2],
        at = (r, s) => this.rooms[r] && this._inside(this.rooms[r].polygon, c[0] + (x ? s : 0), c[1] + (x ? 0 : s));
      let s = 0;
      for (const q of [0.35, 0.6, 0.9]) if (!s) s = at(to, q) || at(room, -q) ? 1 : at(to, -q) || at(room, q) ? -1 : 0;
      return (P[k] = s ? { to, axis: V3(x ? s : 0, 0, x ? 0 : s) } : null);
    }
    _castAgain() {}
    _blockers(seg, R) {
      const p = this.player;
      for (const d of this.doors.values())
        if (d.open < 0.45 && Math.abs(d.c.x - p.pos.x) < 3 && Math.abs(d.c.z - p.pos.z) < 3 && p.pos.y + 1.2 > d.min[1] && p.pos.y + 0.3 < d.max[1]) {
          const x = clamp(seg.start.x, d.min[0], d.max[0]),
            z = clamp(seg.start.z, d.min[2], d.max[2]);
          let nx = seg.start.x - x,
            nz = seg.start.z - z,
            l = Math.hypot(nx, nz);
          if (l < R && l > 1e-5) {
            seg.start.x += (nx / l) * (R - l);
            seg.start.z += (nz / l) * (R - l);
          }
        }
    }
    _floor(p, g) {
      if (this.inElevator()) {
        const y = this.elevator.y;
        if (Math.abs(p.pos.y - y) < 1.2 || p.pos.y < y) return y;
      }
      return g;
    }
  };
