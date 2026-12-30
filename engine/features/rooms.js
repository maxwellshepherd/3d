import * as THREE from 'three';
import { V3, clamp } from '../core/util.js';

/** settings of every world with rooms */
export const INDOORS = {
  /** see features/cutaway.js */ cut: { above: 2.1, steps: {} },
  /** where the picture of the garden for the outside of the building is taken */ probeOutside: [0, 3, 20],
  /** things that switch the lamps of their room when clicked: names */ switches: /switch|sconce|lamp|_can_|fan/,
};
/** Rooms: which one the visitor is in, and which ones can be seen from there. Only those are drawn.
 * Groups: one per room id, "D|a|b" for a door or window between two rooms, EXT = the outside of the building, SITE = everything around it, EL = the elevator cab.
 * this.rooms, this.links and this.doors come from the scene file (docs/format.md). Hooks: _alsoOpen(set, start) adds rooms seen through openings that are not in the plan (double-height halls), _cabRoom(place) */
export const Rooms = Base =>
  class extends Base {
    /** floors of rooms: `underfoot` of the room, tiles in baths, otherwise hard */
    surface(x, y, z) {
      const R = this.rooms[this.room];
      return (R && (this.model.underfoot?.(x, y, z) || R.underfoot || (R.kind === 'bath' ? 'tile' : 'hard'))) || super.surface(x, y, z);
    }
    /** rooms, openings, doors and storeys from the scene file */
    _plan(M) {
      this.rooms = M.rooms || {};
      this.links = M.links || [];
      this.doorList = M.doors || [];
      this.elevatorPlan = M.elevator || null;
      const n = Math.max(0, ...Object.values(this.rooms).map(r => r.floor)) + 1,
        on = f => Object.values(this.rooms).filter(r => r.floor === f);
      /** height of every storey, and its outline for the dollhouse view */
      this.floors = M.floors || M.elevator?.floors || Array.from({ length: n }, (_, f) => Math.min(...on(f).map(r => r.y)));
      this.footprints = M.footprints || Array.from({ length: n }, (_, f) => on(f).map(r => r.polygon));
    }
    _group(room) {
      let g = this.groups[room];
      if (!g) {
        g = this.groups[room] = new THREE.Group();
        g.name = 'room_' + room;
        this.root.add(g);
      }
      return g;
    }

    _inside(p, x, z) {
      let c = false;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++)
        if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
      return c;
    }
    /** room id at a world position, or null when outdoors */
    roomAt(v) {
      let best = null,
        by = -1e9;
      for (const [k, r] of Object.entries(this.rooms))
        if (v.y >= r.y - 0.35 && v.y < Math.max(r.top, r.y + 2.4) + 0.3 && r.y > by && this._inside(r.polygon, v.x, v.z)) {
          best = k;
          by = r.y;
        }
      return best || this._cabRoom(v);
    }
    _adjacency() {
      return (this._adj ||= (() => {
        const a = {};
        for (const [x, y] of this.links) {
          (a[x] ||= []).push([y]);
          (a[y] ||= []).push([x]);
        }
        for (const d of this.doors.values()) {
          const [x, y] = d.rooms;
          (a[x] ||= []).push([y, d]);
          (a[y] ||= []).push([x, d]);
        }
        return a;
      })());
    }
    _findPanes() {
      const L = [],
        B = new Set([...this.list()].filter(o => o.category === 'blind').map(o => o.room));
      for (const o of this.list())
        if (o.category === 'glass' && this.rooms[o.room]) {
          const s = o.box.getSize(V3()),
            c = o.box.getCenter(V3()),
            n = s.x < s.z ? V3(1, 0, 0) : V3(0, 0, 1);
          const a = this.roomAt(c.clone().addScaledVector(n, 0.5)),
            b = this.roomAt(c.clone().addScaledVector(n, -0.5));
          if (a && b) continue;
          L.push({ room: o.room, c, s, n: a ? n.negate() : n, blind: B.has(o.room) });
        }
      this._makeCards(L);
      return L;
    }
    // stand-ins for windows of rooms that are too far away or too oblique to be worth drawing
    _makeCards(L) {
      this._cards = {};
      const back = this.set.cardsBehind || 0; // metres behind the pane
      const by = {};
      for (const w of L) (by[w.room] ||= []).push(w);
      for (const r in by) {
        const P = [],
          N = [],
          I = [];
        for (const { c, s, n } of by[r]) {
          const t = V3(-n.z, 0, n.x),
            hw = Math.max(s.x, s.z) / 2,
            hh = s.y / 2,
            k = P.length / 3;
          for (const [a, b] of [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ]) {
            P.push(c.x + t.x * hw * a - n.x * back, c.y + hh * b, c.z + t.z * hw * a - n.z * back);
            N.push(n.x, 0, n.z);
          }
          I.push(k, k + 1, k + 2, k, k + 2, k + 3);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
        g.setIndex(I);
        const b = by[r][0].blind,
          m = this._cardMat[+b];
        const q = new THREE.Mesh(g, m);
        q.visible = false;
        q.name = 'windows_' + r;
        this._cards[r] = q;
        this.scene.add(q);
      }
    }
    _flood(start) {
      const out = new Set();
      if (!start) {
        // outdoors: rooms whose glass faces the camera (or whose outside door is open), plus what is openly connected to them
        const c = this.camera.position,
          W = (this._windowList ||= this._findPanes()),
          st = new Set();
        for (const w of W) {
          const dx = c.x - w.c.x,
            dz = c.z - w.c.z,
            f = dx * w.n.x + dz * w.n.z,
            l = Math.hypot(dx, dz, c.y - w.c.y);
          if (f > (l > 14 ? 0.2 * l : 0) && l < (w.blind ? 32 : 60)) st.add(w.room);
        }
        for (const d of this.doors.values())
          if (d.open > 0.001 && d.rooms.includes('EXT')) {
            const r = d.rooms.find(r => r !== 'EXT');
            if (r) st.add(r);
          }
        const q = [...st];
        while (q.length) {
          const r = q.pop();
          out.add(r);
          for (const [n, d] of this._adjacency()[r] || [])
            if (!out.has(n) && n !== 'EXT' && (!d || d.open > 0.001)) {
              out.add(n);
              q.push(n);
            }
        }
        out.add('EXT').add('SITE');
        this._alsoOpen(out, null);
        return out;
      }
      const pv = new Set(this.rooms[start].visible),
        adj = this._adjacency();
      const st = [start];
      out.add(start);
      let ext = false;
      while (st.length) {
        const r = st.pop();
        if (this.rooms[r]?.windows) ext = true;
        for (const [n, d] of adj[r] || []) {
          if (d && d.open <= 0.001) continue;
          if (n === 'EXT') {
            ext = true;
            continue;
          }
          if (n === 'EL') {
            out.add('EL');
            continue;
          }
          if (!out.has(n) && pv.has(n)) {
            out.add(n);
            st.push(n);
          }
        }
      }
      this._alsoOpen(out, start);
      if (ext) out.add('EXT').add('SITE');
      return out;
    }
    /** rooms whose outline is closer than d at this height: [[id, distance]], nearest first */
    _roomsNear(v, d) {
      const L = [];
      for (const [k, r] of Object.entries(this.rooms)) {
        if (v.y < r.y - 0.35 || v.y >= Math.max(r.top, r.y + 2.4) + 0.3) continue;
        const P = r.polygon,
          b = (r._bb ||= P.reduce(
            (b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])],
            [1e9, 1e9, -1e9, -1e9]
          ));
        if (v.x < b[0] - d || v.x > b[2] + d || v.z < b[1] - d || v.z > b[3] + d) continue;
        let m = this._inside(P, v.x, v.z) ? 0 : 1e9;
        if (m)
          for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
            const [ax, az] = P[j],
              ex = P[i][0] - ax,
              ez = P[i][1] - az,
              t = clamp(((v.x - ax) * ex + (v.z - az) * ez) / (ex * ex + ez * ez + 1e-9), 0, 1);
            m = Math.min(m, Math.hypot(v.x - ax - ex * t, v.z - az - ez * t));
          }
        if (m < d) L.push([k, m]);
      }
      return L.sort((a, b) => a[1] - b[1]);
    }
    _visibility() {
      const cam = this.camera.position,
        walk = this.mode !== 'orbit';
      let room = this.roomAt(cam);
      // room outlines end at the wall faces. Inside the thickness of a wall, in a doorway, one still belongs to the nearest room (not to the outdoors), and close to an opening the rooms on both sides are drawn
      const near = walk ? this._roomsNear(cam, 0.45) : [];
      if (!room && near.length && near[0][1] < 0.2) room = near.some(n => n[0] === this.room && n[1] < near[0][1] + 0.03) ? this.room : near[0][0];
      const adj = room ? this._adjacency()[room] || [] : [],
        also = near
          .filter(
            ([n, q]) =>
              n !== room && adj.some(([m, d]) => m === n && (!d || d.open > 0.001 || (q < 0.25 && Math.hypot(d.c.x - cam.x, d.c.z - cam.z) < 0.8)))
          )
          .map(n => n[0]),
        ak = also.sort().join();
      if (ak !== this._alsoKey) {
        this._alsoKey = ak;
        this._visDirty = true;
      }
      this._also = also;
      if (room !== this.room) {
        const from = this.room;
        this.room = room;
        this._visDirty = true;
        this.dispatchEvent({ type: 'roomchange', room, from, info: room ? this.rooms[room] : null });
      }
      if (!room && this.mode !== 'orbit' && cam.distanceToSquared((this._vp ||= V3())) > 0.5) {
        this._vp.copy(cam);
        this._visDirty = true;
      }
      if (this.mode === 'orbit' && this.cutaway == null) this._visDirty = true;
      if (this._visDirty || !this.visibleRooms.size) {
        this._visDirty = false;
        this.visibleRooms =
          this.mode === 'orbit' && this.cutaway != null
            ? new Set(
                Object.keys(this.groups).filter(
                  k =>
                    !(
                      this.rooms[
                        k.startsWith('D|')
                          ? k
                              .slice(2)
                              .split('|')
                              .find(r => this.rooms[r])
                          : k
                      ]?.floor > this.cutaway
                    )
                )
              )
            : this._flood(this.mode === 'orbit' ? null : room);
        for (const a of also) for (const k of this._flood(a)) this.visibleRooms.add(k);
        this._apply(this.visibleRooms);
      }
    }
    _apply(set) {
      this.dome.visible = set.has('EXT') || this.mode === 'orbit'; /* no strip of sky in the crack of a door between dark rooms */
      for (const k in this.groups) this.groups[k].visible = this._shows(set, k);
      this.outdoor.visible = set.has('SITE');
      const c = this._cards;
      if (c) for (const r in c) c[r].visible = set.has('EXT') && !set.has(r) && this.mode !== 'orbit';
    }
    _saveVis() {
      return {
        r: Object.fromEntries(Object.entries(this.groups).map(([k, g]) => [k, g.visible])),
        o: this.outdoor.visible,
        m: this.reflector?.visible,
      };
    }
    _restoreVis(v) {
      this.dome.visible = this.visibleRooms.has('EXT') || this.mode === 'orbit' || !this.visibleRooms.size;
      for (const k in v.r) this.groups[k].visible = v.r[k];
      this.outdoor.visible = v.o;
      if (this.reflector) this.reflector.visible = v.m;
    }
    _shows(set, k) {
      return k.startsWith('D|')
        ? k
            .slice(2)
            .split('|')
            .some(r => set.has(r))
        : set.has(k);
    }
    _showOnly(set) {
      this.dome.visible = true;
      for (const k in this.groups) this.groups[k].visible = this._shows(set, k);
      this.outdoor.visible = set.has('SITE');
      if (this.reflector) this.reflector.visible = false;
    }
    /** everything visible, for shadows and for getting ready */
    _showAll() {
      this._showOnly(new Set([...Object.keys(this.groups), 'EXT', 'SITE']));
    }
    _alsoOpen() {}
    _cabRoom() {
      return null;
    }
  };
