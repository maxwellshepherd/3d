import * as THREE from 'three';
import { LayeredWorld, LAYERED } from './layered.js';
import { mix, merge, D2R, V3 } from '../core/util.js';
import { Rooms } from '../features/rooms.js';
import { Doors } from '../features/doors.js';
import { Mirrors } from '../features/mirrors.js';
import { Screens } from '../features/screens.js';
import { FloorMirror } from '../features/floor_mirror.js';
import { RoomProbes } from '../features/room_probes.js';
import { Cutaway } from '../features/cutaway.js';
import { Picking } from '../features/picking.js';
import { RoomLight } from '../light/rooms.js';

export const ROOMS = {
  /** see engine/light/rooms.js */ room: {},
  /** see engine/features/cutaway.js */ cut: { above: 2.1, steps: {} },
  probeOutside: [0, 3, 20],
  cardsBehind: 0.06,
};
/**
 * LayeredWorld with rooms: for flats, houses one can enter, and gardens with a house in them. Only rooms in sight are drawn; doors open by themselves, every room has its own lamps, reflections and
 * balance of brightness. The rooms come from scene.json (docs/format.md).
 */
export class RoomsWorld extends mix(LayeredWorld, Rooms, Doors, Mirrors, Screens, FloorMirror, RoomProbes, Cutaway, Picking, RoomLight) {
  constructor({ autoDoors = true, ...o } = {}, model = {}) {
    super(o, { ...model, settings: merge(ROOMS, model.settings) });
    this.autoDoors = autoDoors;
    this.room = null;
    this.rooms = null;
    this.groups = {};
    this.doors = new Map();
    this.mirrors = [];
    this.screens = new Map();
    this.visibleRooms = new Set();
    this._roomPics = new Map();
    this._visDirty = true;
  }
  object(name) {
    return (this._byName ||= new Map(this.objects.map(o => [o.name, o]))).get(name);
  }
  get _waters() {
    return this.waterMeshes || [];
  }
  _home(r) {
    return r ? this._group(r) : this.outdoor;
  }
  async _ingest() {
    const M = this.M;
    this.rooms = M.rooms || {};
    this.links = M.links || [];
    this.doorList = M.doors || [];
    this.elevatorPlan = M.elevator || null;
    const n = Math.max(0, ...Object.values(this.rooms).map(r => r.floor)) + 1,
      on = f => Object.values(this.rooms).filter(r => r.floor === f);
    /** height of every storey, and its outline for the dollhouse view */
    this.floors = M.floors || Array.from({ length: n }, (_, f) => Math.min(...on(f).map(r => r.y)));
    this.footprints = M.footprints || Array.from({ length: n }, (_, f) => on(f).map(r => r.polygon));
    this.places = this.views;
    this.seats = M.outdoorSeats || [];
    this.outdoor = this._group('SITE');
    this._group('EXT');
    this._startRoomLight();
    const grey = new THREE.Scene();
    grey.background = new THREE.Color(0.35, 0.36, 0.38);
    this._roomPmrem = new THREE.PMREMGenerator(this.renderer);
    this._envNone = this._roomPmrem.fromScene(grey, 0, 0.1, 10, { size: this.q.roomProbe || this.q.probe });
    this._envRoom = this._envNone.texture;
    await super._ingest();
    for (const o of this.objects) {
      const r = o.r,
        in_ = r?.startsWith('D|')
          ? r
              .slice(2)
              .split('|')
              .find(k => this.rooms[k])
          : r;
      o.group = r || 'SITE';
      o.room = in_ || null;
      for (const p of o.parts) p.mesh.userData.room ??= r || 'SITE';
      const D = o.parts[0] && this.M.mats[p0(o).m];
      if (!o.node && D?.kind === 'mirror') this._addMirror(o.parts[0].mesh, o);
      if (D?.kind === 'tv') {
        this._screen(o.parts[0].mesh, o);
        this._addMirror(o.parts[0].mesh, o);
        this.mirrors.at(-1).tv = o.name;
      }
    }
    const dim = new THREE.MeshBasicMaterial({ color: 0x0d1114 });
    this._cardMat = [dim, new THREE.MeshBasicMaterial({ color: 0x8d8a83 })];
    this._doors();
    // doors move by hand, not as movers of the garden
    for (const o of this.objects) if (o.node) o.node.matrixAutoUpdate = true;
  }
  async _warm(jobs, late) {
    this._showAll();
    await super._warm(jobs, late);
    this._visDirty = true;
    this.settle(1);
  }
  _placeOf(name) {
    return super._placeOf(name) || this.rooms[name]?.spawn || null;
  }
  setMode(m) {
    if (this.mode === 'orbit' && m !== 'orbit') this.setCutaway(null);
    const ok = super.setMode(m);
    if (ok && m === 'orbit') this._warmCut();
    this._jumped();
    return ok;
  }
  _jumped() {
    this._visDirty = this._snapRooms = true;
  }
  _cutAt(m) {
    return !m.userData.inst;
  }
  surface(x, y, z) {
    const R = this.rooms[this.room];
    return R ? this.model.underfoot?.(x, y, z) || R.underfoot || (R.kind === 'bath' ? 'tile' : 'hard') : super.surface(x, y, z);
  }
  /** a roof overhead means nothing inside: there the rooms' own balance does the work of the eye */
  _cover() {
    return this.room ? 0 : super._cover();
  }
  _busy() {
    return super._busy() || !!this._job;
  }
  _castAgain() {
    this._shadowSet = this.states.includes('after') ? [0, 1] : [0];
  }
  _allShown(f) {
    const v = this._saveVis();
    this._showAll();
    try {
      return f();
    } finally {
      this._restoreVis(v);
    }
  }
  /** rooms out of sight still throw shadows */
  _shadows(which) {
    this._allShown(() => super._shadows(which));
  }
  _requestProbes(all) {
    super._requestProbes(all);
    this._probesStale?.delete('EXT'); // the garden's pictures are made by Reflections
  }
  *_probeSlices() {
    const g = super._probeSlices();
    while (!this._allShown(() => g.next().done)) yield;
  }
  _before(dt) {
    if (this.seated && (this.input.x || this.input.z)) this.stand();
    this._updateDoors(dt);
  }
  _indoors(dt) {
    this._visibility();
    this._balanceRooms(this._snapRooms || this._snap ? 1 : 1 - Math.exp(-dt * 2.2));
    this._snapRooms = false;
    this._probeStep(1);
    this._updateMirror();
    this._updatePlanar();
    if (this.reflector.visible) this._drawMirror();
  }
  settle(n = 2) {
    this._jumped();
    super.settle(n);
    for (let i = 0; i < 4 && this._probesStale?.size; i++) this._probeStep(99);
    this.frame(0.016);
  }
}
const p0 = o => o.parts[0].mesh.userData.b;
