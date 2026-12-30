import * as THREE from 'three';
import { matches } from '../light/photo_surface.js';

const round = v => (typeof v === 'number' ? +v.toPrecision(4) : v?.isColor || v?.isVector3 ? v.toArray().map(round) : v);
/** the object a triangle of a mesh belongs to */
const owner = (world, mesh, index) =>
  world.list().find(o => o.parts?.some(p => p.mesh === mesh && index >= p.start && index < p.start + p.count)) || null;
/**
 * Why does this surface look the way it does? inspect(world, x, y), -1..1, (0, 0) = middle of the picture. Returns what stands there, its material, what the engine takes it for, and the
 * balance of light in its room. Works in every world, for the address option ?inspect and for the console.
 */
export function inspect(world, x = 0, y = 0) {
  const ray = new THREE.Raycaster();
  world.camera.updateMatrixWorld();
  ray.setFromCamera(new THREE.Vector2(x, y), world.camera);
  ray.layers.enableAll();
  const things = [];
  world.scene.traverseVisible(o => o.isMesh && !/^(sky|shadow|collider)/.test(o.name) && !o.isBatchedMesh && things.push(o));
  const hit = ray.intersectObjects(things, false).find(h => h.object.material?.colorWrite !== false);
  if (!hit) return null;
  const { object: mesh, point, distance, faceIndex } = hit,
    m = mesh.material,
    d = m.userData || {},
    o = mesh.geometry.index ? owner(world, mesh, faceIndex * 3) : null,
    room = o?.room ?? d.room ?? null,
    out = {
      object: o?.name ?? mesh.name,
      category: o?.category,
      source: o?.source,
      state: o?.state,
      room,
      at: round(point),
      distance: round(distance),
      material: m.name,
      record: d.D || world.manifest?.materials?.[m.name] || null,
      lightMap: d.atlas >= 0 ? d.atlas : 'none',
      traits: d.traits && Object.fromEntries(Object.entries(d.traits).filter(([k, v]) => v !== false && (k !== 'code' || Object.keys(v).length))),
    };
  if (d.place) out.rules = world.photo.rules.filter(([what]) => matches(what, d.place)).map(([what, v]) => ({ what, ...v }));
  if (world._want?.[room])
    out.roomLight = { ...world.set.room, ...world.preset.room, gain: round(world._RU[room]?.now), lamps: round(world._want[room].lamp) };
  if (world.gains?.[room]) {
    const g = world.gains[room];
    out.roomLight = { day: round(g.D.value), lamps: round(g.N.value), contrast: g.C.value.toArray().map(round), target: world.preset.room };
  }
  out.exposure = round(world.renderer.toneMappingExposure);
  out.shader = world.renderer.properties.get(m).currentProgram?.id;
  out.mesh = mesh;
  return out;
}
/** ?inspect: a click tells about the surface under the pointer, in a corner and in the console. Also window.inspect(x, y) */
export function attachInspector(world) {
  const box = document.createElement('pre');
  box.style.cssText =
    'position:fixed;left:12px;bottom:12px;max-width:min(620px,90vw);max-height:60vh;overflow:auto;margin:0;padding:12px;background:#111d;color:#eee;font:12px/1.4 monospace;white-space:pre-wrap;z-index:50;border-radius:6px';
  box.textContent = 'Click a surface';
  document.body.append(box);
  window.inspect = (x, y) => inspect(world, x, y);
  world.renderer.domElement.addEventListener('click', e => {
    const locked = document.pointerLockElement,
      r = e.target.getBoundingClientRect(),
      got = locked ? inspect(world) : inspect(world, ((e.clientX - r.x) / r.width) * 2 - 1, 1 - ((e.clientY - r.y) / r.height) * 2);
    if (!got) return;
    console.log(got);
    const { mesh, ...text } = got;
    box.textContent = JSON.stringify(text, (k, v) => (v instanceof RegExp ? String(v) : v), 1).replace(/\n\s*([\d.-]+,?)(?=\n)/g, ' $1');
  });
}
