import * as THREE from 'three';
import { V3, clamp, D2R, ease } from '../core/util.js';
import { FLAME_VS, FLAME_FS } from '../shaders/flame.js';

/** Things that move or can be used: fans, gates, covers, screens, umbrellas, boats, fires, lamps, heaters */
export const Movers = Base =>
  class extends Base {
    _fires() {
      this.flames = (this.M.fires || []).map((f, i) => {
        const g = new THREE.Group();
        g.position.set(...f.pos);
        const mat = new THREE.ShaderMaterial({
            uniforms: { ...this.u, uOn: { value: 1 } },
            vertexShader: FLAME_VS,
            fragmentShader: FLAME_FS,
            transparent: true,
            depthWrite: false,
            premultipliedAlpha: true,
          }),
          n = f.n || 9;
        for (let k = 0; k < n; k++) {
          const q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), mat),
            a = k * 2.4,
            r = f.r * Math.sqrt((k + 0.3) / n);
          q.position.set(r * Math.cos(a), 0, r * Math.sin(a));
          q.scale.set(f.h * 0.55, f.h * (0.75 + 0.5 * ((k * 0.37) % 1)), 1);
          q.renderOrder = 7;
          q.frustumCulled = false;
          g.add(q);
        }
        g.visible = false;
        this.scene.add(g);
        return { ...f, g, on: false };
      });
    }
    setFire(i, on = true) {
      const f = this.flames[i];
      if (!f) return false;
      f.on = on;
      f.g.visible = on;
      this.u.uFire.value[i]?.set(f.pos[0], f.pos[1] + f.h * 0.8, f.pos[2], on ? f.power : 0);
      this.dispatchEvent({ type: 'fire', index: i, on });
      return true;
    }
    _dynamics() {
      // fans turn, screens roll, umbrellas open and fold, boats rock
      this.fans = [];
      this.boats = [];
      this.movers = new Map();
      for (const o of this.objects) {
        const d = o.dyn;
        if (!d) continue;
        if (d.type === 'spin') this.fans.push(o);
        else if (d.type === 'boat') this.boats.push(o);
        else if (d.type === 'screen')
          (
            this.movers.get('screens') ||
            this.movers.set('screens', { parts: [], k: 0, to: 0, speed: 0.45, state: o.state, type: 'screen' }).get('screens')
          ).parts.push(o);
        else if (d.type === 'umbrella') {
          const n = d.name || 'umbrella';
          const g = this.movers.get(n) || this.movers.set(n, { parts: [], k: 1, to: 1, speed: 0.8, state: o.state, type: 'umbrella' }).get(n);
          g.parts.push(o);
        } else if (d.name) {
          const g =
            this.movers.get(d.name) ||
            this.movers.set(d.name, { parts: [], k: 0, to: 0, speed: d.speed || 0.7, state: o.state, type: d.type }).get(d.name);
          g.parts.push(o);
        }
      }
      for (const g of this.movers.values()) this._pose(g);
    }
    _pose(g) {
      const e = ease(g.k);
      for (const o of g.parts) {
        const n = o.node,
          d = o.dyn;
        if (g.type === 'screen') {
          n.scale.y = Math.max(e, 0.012);
          n.visible = e > 0.004;
        } else if (g.type === 'umbrella') {
          const op = d.part !== 'folded';
          n.visible = op ? g.k > 0.5 : g.k <= 0.5;
          if (op) {
            const s = clamp((g.k - 0.5) * 2, 0, 1);
            n.scale.set(0.15 + 0.85 * ease(s), 1, 0.15 + 0.85 * ease(s));
          }
          this._foldLight();
        } else if (g.type === 'cover') n.visible = d.part === 'open' ? g.k > 0.5 : g.k <= 0.5;
        else if (d.hinge) n.rotation[d.hinge] = (d.angle || 80) * D2R * e;
        else if (d.move) n.position.copy(n.userData.home).addScaledVector(V3(d.move[0], d.move[2], -d.move[1]), 0.3048 * e);
        else n.visible = e < 0.5;
      }
    }
    /** open sky light under open or folded umbrellas */
    _foldLight() {
      let f = false;
      for (const g of this.movers?.values() || []) if (g.type === 'umbrella') f ||= g.k <= 0.5;
      for (const a in this.skyU) {
        const F = this.lmU[`${a}_before_skyf`];
        this.skyU[a].value = (f && F.ok ? F : this.lmU[`${a}_before_sky`]).value;
      }
    }
    /** umbrellas stand open by day and are folded at sunrise, sunset and night; now = without the movement */
    _umbrellas(open, now) {
      for (const [n, g] of this.movers)
        if (g.type === 'umbrella') {
          if (now) {
            g.k = g.to = +open;
            this._pose(g);
          } else if (g.to !== +open) this.setMover(n, open);
        }
    }
    setMover(name, on) {
      const g = this.movers.get(name);
      if (!g) return false;
      g.to = +(on ?? g.to < 0.5);
      this.dispatchEvent({ type: 'move', name, on: !!g.to });
      return true;
    }
    _movers(dt) {
      let hit = null;
      for (const g of this.movers.values()) {
        if (g.type === 'gate') {
          const a = g.parts[0].node.position,
            p = this.player.pos,
            was = g.to;
          g.to = +(
            this.mode !== 'orbit' &&
            !this.onRails &&
            Math.hypot(p.x - a.x, p.z - a.z + ((g.parts[0].dyn.angle || 0) < 0 ? -1.05 : 1.05)) < (was ? 3.2 : 2.4) &&
            Math.abs(p.y - (this.player.atEye ? this.player.eye : 0) - a.y) < 2
          );
          if (g.k === g.to) continue;
          g.k = g.to > g.k ? Math.min(1, g.k + dt * g.speed) : Math.max(0, g.k - dt * g.speed);
          this._pose(g);
          continue;
        }
        if (g.k === g.to) {
          if (g.dirty) {
            g.dirty = false;
            hit = g;
            if (g.type === 'umbrella') this._probes();
          }
          continue;
        }
        g.k = g.to > g.k ? Math.min(g.to, g.k + dt * g.speed) : Math.max(g.to, g.k - dt * g.speed);
        this._pose(g);
        g.dirty = true;
        if ((this._mv = (this._mv || 0) + 1) % 3 === 0) hit = g;
      }
      if (hit) this._shadowSet = hit.state === 'after' ? [1] : hit.state === 'before' ? [0] : [0, 1];
      this._turn(dt);
    }

    /** fans run up and down, boats rock on the water */
    _turn(dt) {
      for (const f of this.fans) {
        const t = f.off ? 0 : f.dyn.speed;
        f.v = (f.v ?? t) + (t - (f.v ?? t)) * (1 - Math.exp(-dt * 0.9));
        f.node.rotation.y += dt * f.v;
      }
      for (const [i, b] of this.boats.entries()) {
        const t = this.u.uTime.value,
          k = b.dyn?.amp ?? 1;
        b.node.rotation.z = k * 0.018 * Math.sin(t * 0.9 + i * 2.1);
        b.node.rotation.x = k * 0.014 * Math.sin(t * 0.7 + i);
        b.node.position.y = b.node.userData.home.y + k * 0.03 * Math.sin(t * 0.8 + i * 1.3);
      }
    }

    /** what a click at (x,y) would do: {action, label, run} or null */
    interaction(x = 0, y = 0) {
      if (this.mode === 'orbit') return null;
      const rc = (this._rc ||= new THREE.Raycaster());
      this.camera.updateMatrixWorld();
      rc.setFromCamera(new THREE.Vector2(x, y), this.camera);
      const ray = rc.ray;
      let best = null,
        bd = this.mode === 'fly' ? 9 : 5;
      const h = V3();
      for (const a of (this._acts ||= this._actions())) {
        if (a.state && a.state !== this.state) continue;
        const p = ray.intersectBox(a.box, h);
        if (!p) continue;
        const d = a.box.containsPoint(ray.origin) ? 1 : p.distanceTo(ray.origin);
        if (d < bd) {
          bd = d;
          best = a;
        }
      }
      if (!best) return null;
      const w = this.collider.geometry.boundsTree.raycastFirst(ray, THREE.DoubleSide, 0, bd - 0.7);
      return w ? null : { action: best.action, label: best.label(), run: best.run };
    }
    _actions() {
      const A = [],
        add = (box, action, label, run, state) => A.push({ box, action, label, run, state }),
        B = L => L.reduce((b, o) => b.union(o.box), new THREE.Box3()).expandByScalar(0.04),
        st = s => (s === 'common' ? null : s);
      for (const [n, g] of this.movers) {
        if (g.type === 'gate') continue;
        const words = {
            screen: ['Lower screens', 'Raise screens'],
            umbrella: ['Open umbrella', 'Fold umbrella'],
            cover: ['Open cover', 'Close cover'],
          }[g.type] || ['Open', 'Close'],
          by = g.type === 'screen' ? g.parts.map(o => [o]) : [g.parts];
        for (const L of by) {
          const b = B(L);
          if (g.type === 'umbrella') {
            const c = b.getCenter(V3()),
              s = b.getSize(V3());
            b.min.y = Math.max(b.min.y, b.max.y - s.y * 0.75);
          }
          add(
            b,
            g.type,
            () => words[+(g.to > 0.5)],
            () => this.setMover(n),
            st(g.state)
          );
        }
      }
      for (const o of this.fans)
        add(
          o.box.clone().expandByScalar(0.15),
          'fan',
          () => (o.off ? 'Fan on' : 'Fan off'),
          () => {
            o.off = !o.off;
          },
          st(o.state)
        );
      this.flames.forEach((f, i) => {
        const p = V3(...f.pos);
        add(
          new THREE.Box3(p.clone().add(V3(-f.r - 0.3, -0.5, -f.r - 0.3)), p.clone().add(V3(f.r + 0.3, 0.45, f.r + 0.3))),
          'fire',
          () => (f.on ? 'Fire off' : 'Light fire'),
          () => this.setFire(i, !f.on)
        );
      });
      for (const o of this.objects)
        if (/lamp|sconce|ledcap|light/i.test(o.name) && o.box.getSize(V3()).length() < 1.5)
          add(
            o.box.clone().expandByScalar(0.12),
            'lights',
            () => (this.u.uLampL.value > 0.3 ? 'Lights off' : 'Lights on'),
            () => this.toggleRoomLights(),
            st(o.state)
          );
      if (this.objects.some(o => /heat/.test(o.name)))
        add(
          B(this.objects.filter(o => /heat/.test(o.name))),
          'heater',
          () => (this._heat ? 'Heaters off' : 'Heaters on'),
          () => {
            this._heat = !this._heat;
            this._applyLamps();
          },
          st(this.objects.find(o => /heat/.test(o.name)).state)
        );
      return A;
    }
    /** all lamps together, 0..1; null returns to what the time of day asks for */
    setLamps(v) {
      this.lamps = v;
      this._applyLamps();
      this._probes();
      this.dispatchEvent({ type: 'lights', level: this.u.uLampL.value });
    }
    toggleRoomLights() {
      this.setLamps(this.u.uLampL.value > 0.3 ? 0 : 1);
    }
    _applyLamps() {
      const l = this.lamps ?? this.preset?.lamp ?? 0;
      this.u.uLampL.value = l * (this.preset?.lampGain ?? 1);
      for (const m of this.mats.values()) {
        const D = m.userData.D;
        if (D?.emis) m.emissiveIntensity = /heat/.test(m.name) ? (this._heat ? D.estr : 0) : D.estr * (0.01 + 0.99 * l) * 0.5;
      }
    }
  };
