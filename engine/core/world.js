import * as THREE from 'three';
import { V3, mix, merge, uni } from './util.js';
import { Files } from './files.js';
import { Movement } from './move.js';
import { Picture } from './picture.js';
import { setToneMapping } from './render.js';

/** settings every model can override in its model.js */
export const DEFAULTS = {
  start: null,
  roam: 'walk',
  /** the bird's-eye view: degrees, metres; top = how flat it may look (radians) */
  orbit: { yaw: 215, pitch: -30, dist: 40, target: [0, 0, 0], min: 6, max: 220, top: -0.03 },
  /** fly: [x0,x1,y0,y1,z0,z1], pan: [x0,x1,z0,z1], fall: below this height the visitor starts again */
  limits: { fly: null, pan: null, fall: -12 },
  /** own pictures (in the model's assets) instead of the shared ones: sky = 360 degree day sky, waves = ripples */
  pictures: { sky: null, waves: null },
  picture: { ao: 0.85, aoRadius: 0.26, glow: 0.05, glowRadius: 0.45, glowFrom: 1.8, glowHalf: false, shadows: 1.17 },
  speed: { walk: 4.6, run: 7.2, crouch: 1.9, fly: 6, flyFast: 16 },
  far: 6000,
  softFlight: false,
};
/** A place one can walk through: renderer, camera, visitor, frame loop. LayeredWorld and RoomsWorld build on it. */
class Base extends THREE.EventDispatcher {
  /** make a world and load it. model: the settings from models/<id>/model.js */
  static async create(options, model) {
    const w = new this(options, model);
    await w._load();
    return w;
  }
  constructor(
    {
      canvas,
      renderer,
      assets = 'assets/',
      quality = 'high',
      time = 'day',
      adaptive = true,
      climb = false,
      climbMax = Infinity,
      onProgress = () => {},
    } = {},
    model = {}
  ) {
    super();
    this.model = model;
    this.set = merge(DEFAULTS, model.settings);
    this.assets = assets;
    this.levels = model.quality;
    this.quality = this.levels[quality] ? quality : 'high';
    this.q = { ...this.levels[this.quality] };
    this.onProgress = onProgress;
    this.adaptive = adaptive;
    /** climb: go above the chosen quality while the frame rate holds */ this.climb = climb && adaptive;
    this.climbMax = climbMax;
    this.level = 0;
    this.scaleRes = 1;
    this._fx = {};
    setToneMapping(this.set.picture);
    const r = (this.renderer = renderer || new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.toneMapping = THREE.CustomToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;
    r.info.autoReset = false;
    r.domElement.addEventListener('webglcontextlost', () => this.dispatchEvent({ type: 'contextlost' }));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, 1, 0.06, this.set.far);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.root = new THREE.Group();
    this.root.name = 'model';
    this.scene.add(this.root);
    this.timer = new THREE.Timer();
    this.updates = new Set();
    this.mode = 'walk';
    this.time = time;
    this.exposureBias = 2 ** -0.5;
    this.fov = 68;
    this.onRails = false;
    this.seated = null;
    this.player = {
      pos: V3(0, 0, 0),
      vel: V3(0, 0, 0),
      yaw: 0,
      pitch: 0,
      radius: 0.2,
      height: 1.76,
      eye: 1.5,
      grounded: false,
      eyeY: null,
      /** set by input.crouch; stays on while there is no room to stand up */ crouching: false,
      crouchBy: 0.55,
    };
    this.input = { x: 0, y: 0, z: 0, run: false, crouch: false };
    /** metres per second */ this.speed = { ...this.set.speed };
    /** uniforms shared by all shaders */
    this.u = {
      uTime: uni(0),
      tSky: uni(null),
      tWaves: uni(null),
      uSunDir: uni(V3(0, 1, 0)),
      uDay: uni(1),
      uDusk: uni(0),
      uNight: uni(0),
      uRise: uni(0),
      uHaze: uni(V3(1, 1, 1)),
      uSunCol: uni(V3(4, 4, 4)),
      uAmb: uni(V3(0.4, 0.4, 0.4)),
      uGrade: uni(V3(1, 1, 1)),
      uSat: uni(1.05),
      uFilm: uni(0),
    };
  }
  /** every object as a list */
  list() {
    return Array.isArray(this.objects) ? this.objects : [...this.objects.values()];
  }
  find(q) {
    const f = typeof q === 'function' ? q : o => Object.entries(q).every(([k, v]) => (v instanceof RegExp ? v.test(o[k]) : o[k] === v));
    return this.list().filter(f);
  }
  /** register fn(dt, t) to run each frame; returns an unregister function */
  onUpdate(fn) {
    this.updates.add(fn);
    return () => this.updates.delete(fn);
  }
  _runUpdates(dt) {
    for (const f of this.updates)
      try {
        f(dt, this.u.uTime.value);
      } catch (e) {
        const n = (f.fails = (f.fails || 0) + 1);
        if (n === 1) console.error('an onUpdate function failed', e);
        if (n > 20) this.updates.delete(f);
      }
  }
  start() {
    this.renderer.setAnimationLoop(() => this.frame());
  }
  stop() {
    this.renderer.setAnimationLoop(null);
  }
  /** one picture. fixed: seconds to advance instead of the real time (tests, films) */
  frame(fixed) {
    this.timer.update();
    const raw = this.timer.getDelta(),
      dt = fixed ?? Math.min(raw, 0.1);
    if (this.adaptive && fixed === undefined) this._adapt(raw * 1000);
    this._fadeFx(dt);
    this.u.uTime.value += dt;
    this.renderer.info.reset();
    this._tick(dt, fixed);
  }
}
export const World = mix(Base, Files, Movement, Picture);
export { THREE };
