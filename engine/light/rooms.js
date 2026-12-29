import * as THREE from 'three';
import { V3, clamp, uni, merge } from '../core/util.js';
import { FLOOR_MIRROR, DIRECTION } from '../shaders/room.js';

const lum = c => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
/**
 * How the eye adapts to rooms. A camera or an eye opens up indoors: every room is brought most of the way to a comfortable brightness, rooms that lie open to each other together.
 * Any time of day may override these numbers with `room: {...}` in the model's times.
 */
export const ROOM_LIGHT = {
  /** mean light on walls and floor that rooms are brought to (2.6: white walls like a photo by day; about 1 is cosy by lamp light) */ level: 2.6,
  /** 1: all rooms equally bright, 0: as dark as they are */ pull: 0.82,
  /** strength of the lamps against daylight. null: lampGain of the time of day */ lamp: null,
  /** the most that is added to a dark room */ max: 60,
  /** share of colour left in lamp light: eyes and cameras take part of the yellow out */ warmth: 0.6,
  /** brightness of rooms seen through a window from outside, 1 = as if one stood in them */ seen: 0.32,
  /** strength of real sun patches on the floor */ sun: 1,
};
export const ROOM_VERTEX = ' uniform vec3 uAx; varying float vSd;';

/** the part of a surface's shader that is different indoors; traits used: S.floorMirror, S.colour (0..1), S.shine === false */
export function roomLight(w, { room, atlas, S, state, lit, metal, D, inst }) {
  const pair = w._pairOf(room),
    own = pair ? pair.from : w.rooms[room] ? room : null;
  if (!own) return null;
  const R = w._roomU(own),
    light = { uSkyL: R.sky, uSunL: R.sun, uLampL: R.lamp };
  if (inst)
    return {
      uniforms: {},
      light,
      head: ' uniform float uSunIn;',
      baked: '',
      after: '',
      sum: 'e0*uSkyL+e1*uSunL+e2*uLampL',
      reflect: PROBE(false, false),
      key: 'plant',
      extra: true,
      ...boxOf(R, w),
    };
  const dirs = lit && w.lmU[`${atlas}_${state}_dday`] && w.lmU[`${atlas}_${state}_dlamp`],
    shine = S.shine !== false && !S.cloth && D.rough < 1,
    floor = !!(S.floorMirror ?? (D.kind === 'floor' && D.rough < 0.75)),
    // painted walls and ceilings lose most of the tint that bounced light gives them, as in a white-balanced photo
    colour = S.colour ?? 0.72,
    b = boxOf(R, w);
  return {
    pair: !!pair,
    light,
    key: ['room', !!pair, !!dirs, shine, floor, colour].join(),
    uniforms: {
      ...b.uniforms,
      uWarm: w.u.uWarm,
      ...(dirs ? { uDirD: dirs, uDirL: w.lmU[`${atlas}_${state}_dlamp`], uDirK: uni(w.L.dirScale || 2) } : {}),
      ...(floor ? { tPl: w.u.tPl, uPlM: w.u.uPlM, uPl: w.u.uPl } : {}),
      ...(pair ? { uAx: uni(pair.axis), uG2: w._pairGain(own, pair.to) } : {}),
    },
    head: ` uniform float uSunIn,uWarm; uniform vec3 uBMin,uBMax,uBPos; vec3 sL=vec3(0.); float sK=0.;${dirs ? ' uniform sampler2D uDirD,uDirL; uniform float uDirK;' : ''}${floor ? ' uniform sampler2D tPl; uniform mat4 uPlM; uniform vec2 uPl;' : ''}${pair ? ' uniform float uG2; varying float vSd;' : ''}`,
    baked: dirs ? DIRECTION(shine) : '',
    sum: 'e0*uSkyL+e1*uSunL+mix(vec3(dot(e2,vec3(.2126,.7152,.0722))),e2,uWarm)*uLampL',
    // 1. the balance of the other room on the far side of a door; 2. less tint; 3. a soft shoulder, so that walls beside windows keep their structure
    after: `${pair ? 'lmE*=mix(1.,uG2,clamp(vSd,0.,1.));' : ''} { float L=max(dot(lmE,vec3(.2126,.7152,.0722)),1e-5); lmE=mix(vec3(L),lmE,${colour.toFixed(2)}); lmE*=pow(1.+pow(L*.27,3.),-.33333); lmO=clamp(L*.42,.05,1.); }${
      shine
        ? `
#if defined( RE_Direct )
 if(sK>0.){ PhysicalMaterial sm=material; sm.roughness=max(material.roughness,.26); reflectedLight.directSpecular+=lmE*sK*saturate(dot(normal,sL))*BRDF_GGX(sL,geometryViewDir,normal,sm); }
#endif
`
        : ''
    }`,
    reflect: PROBE(floor, metal),
  };
}
const boxOf = (R, w) => ({
  uniforms: { uSunIn: w.u.uSunIn, uBMin: R.min, uBMax: R.max, uBPos: R.pos },
  head: ' uniform float uSunIn; uniform vec3 uBMin,uBMax,uBPos;',
});
/** the picture of the room, taken as painted on the walls of its box: reflections sit where they belong */
const PROBE = (
  floor,
  metal
) => `{ vec3 r0=inverseTransformDirection(reflect(-geometryViewDir,geometryNormal),viewMatrix), iv=1./(r0+vec3(1.3e-5)), t0=max((uBMin-vWP)*iv,(uBMax-vWP)*iv); float t=max(min(t0.x,min(t0.y,t0.z)),0.); vec3 bx=normalize(vWP+r0*t-uBPos);
  bx=normalize(mix(bx,wN,pow4(material.roughness))); vec3 rr=textureLod(envMap,envMapRotation*bx,roughnessToMip(material.roughness)).rgb;${floor ? FLOOR_MIRROR : ''}
  radiance+=rr*${metal ? 'mix(lmO,1.,.6)' : 'mix(lmO,1.,.25)'}; }`;

/** Balance of brightness between rooms, lamps per room */
export const RoomLight = Base =>
  class extends Base {
    _startRoomLight() {
      Object.assign(this.u, {
        uSunIn: uni(1),
        uWarm: uni(0.6),
        uInside: uni(0),
        uInCol: uni(V3(0.1, 0.1, 0.1)),
        tPl: uni(null),
        uPlM: uni(new THREE.Matrix4()),
        uPl: uni(new THREE.Vector2(0, -99)),
      });
      this.lampLevels = {};
      this._RU = {};
      this._pairG = {};
      // rooms that lie open to each other adapt together
      const up = Object.fromEntries(Object.keys(this.rooms).map(r => [r, r])),
        root = r => (up[r] === r ? r : (up[r] = root(up[r])));
      for (const [a, b] of this.links) if (up[a] && up[b]) up[root(a)] = root(b);
      this._openTo = Object.fromEntries(Object.keys(up).map(r => [r, root(r)]));
    }
    /** 'D|a|b' → the room whose light the baked map is seen in, and the one on the other side */
    _pairOf(room) {
      if (!room.startsWith('D|')) return null;
      const [a, b] = room.slice(2).split('|'),
        from = this.rooms[a] ? a : this.rooms[b] ? b : null;
      if (!from) return null;
      const p = this._doorPair(room, from);
      return p ? { from, ...p } : { from, to: from, axis: V3(1, 0, 0) };
    }
    _pairGain(a, b) {
      return (this._pairG[a + '|' + b] ||= { value: 1, a, b });
    }
    _roomU(r) {
      return (this._RU[r] ||= (() => {
        const R = this.rooms[r],
          x = R.polygon.map(p => p[0]),
          z = R.polygon.map(p => p[1]);
        return {
          sky: uni(V3(1, 1, 1)),
          sun: uni(V3(1, 1, 1)),
          lamp: uni(0),
          g: 1,
          min: uni(V3(Math.min(...x), R.y, Math.min(...z))),
          max: uni(V3(Math.max(...x), R.top, Math.max(...z))),
          pos: uni(this.probePosition(r)),
        };
      })());
    }
    /** how bright every room has to be shown, given the time of day and its lamps */
    _solveRooms() {
      const p = this.preset,
        K = (this._K = merge(ROOM_LIGHT, { ...this.set.room, ...p.room })),
        M = this.M.roomLight || {},
        lamp = K.lamp ?? p.lampGain ?? 3,
        on = r => (this.lampLevels[r]?.value ?? this.lamps ?? p.room?.on ?? Math.max(p.lamp || 0, 0)) * lamp,
        L = {},
        A = {};
      for (const [r, R] of Object.entries(this.rooms)) {
        const m = M[r] || { sky: [0.3, 0.3, 0.3], sun: [0.1, 0.1, 0.1], lamp: [0.2, 0.2, 0.2] },
          l = lum(m.sky.map((v, i) => v * p.skyL[i] + m.sun[i] * p.bounceL[i])) + lum(m.lamp) * on(r),
          k = this._openTo[r],
          a = R.area || 10;
        L[k] = (L[k] || 0) + l * a;
        A[k] = (A[k] || 0) + a;
      }
      this._want = {};
      const eye = p.exp || 1;
      for (const r in this.rooms) {
        const k = this._openTo[r],
          l = Math.max(L[k] / A[k], 1e-4);
        this._want[r] = { g: Math.min(K.max, (K.level / eye / l) ** K.pull), lamp: on(r) };
      }
      this.u.uWarm.value = K.warmth;
      this.u.uSunIn.value = K.sun;
      const w = p.skyL;
      this.u.uInCol.value.set(w[0], w[1], w[2]).multiplyScalar(0.12 / Math.max(lum(w), 0.01));
    }
    /** ease every room towards its balance; k = 1: at once */
    _balanceRooms(k) {
      const u = this.u,
        K = this._K,
        inside = !!this.room && this.mode !== 'orbit',
        seen = inside || (this.mode === 'orbit' && this.cutaway != null) ? 1 : K.seen;
      this._seen = (this._seen ?? seen) + (seen - (this._seen ?? seen)) * k;
      for (const r in this._RU) {
        const R = this._RU[r],
          W = this._want[r];
        R.g += (W.g - R.g) * k;
        const g = 1 + (R.g - 1) * this._seen;
        R.now = g;
        R.sky.value.copy(u.uSkyL.value).multiplyScalar(g);
        R.sun.value.copy(u.uSunL.value).multiplyScalar(g);
        R.lamp.value = W.lamp * g;
      }
      for (const q of Object.values(this._pairG)) q.value = (this._RU[q.b]?.now ?? this._roomU(q.b).g) / Math.max(this._RU[q.a].now ?? 1, 1e-3);
      u.uInside.value += (+inside - u.uInside.value) * k;
    }
    /** dim or switch the lamps of one room, 0..1 */
    setRoomLights(room, level) {
      (this.lampLevels[room] ||= { value: 1 }).value = clamp(level, 0, 1);
      this._solveRooms();
      this._bulbs();
      this._probesStale?.add(room);
      this.dispatchEvent({ type: 'lights', room, level });
    }
    toggleRoomLights(room = this.room) {
      if (!this.rooms[room]) return super.toggleRoomLights();
      this.setRoomLights(room, this._lampsOf(room) > 0.5 ? 0 : 1);
    }
    _lampsOf(room) {
      return this.lampLevels[room]?.value ?? this.lamps ?? this.preset.room?.on ?? this.preset.lamp ?? 0;
    }
    _applyLamps() {
      super._applyLamps();
      if (!this.rooms || !this._RU) return;
      this._solveRooms();
      this._bulbs();
      this._requestProbes(true);
    }
    /** glowing parts of lamps belong to their room */
    _bulbs() {
      for (const m of this.mats.values()) {
        const D = m.userData.D,
          r = m.userData.room;
        if (D?.emis && r && !/heat/.test(m.name)) m.emissiveIntensity = D.estr * (0.01 + 0.99 * this._lampsOf(this._pairOf(r)?.from || r)) * 0.5;
      }
    }
  };
