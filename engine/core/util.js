import * as THREE from 'three';
export const D2R = Math.PI / 180;
export const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const { smoothstep } = THREE.MathUtils;
/** soft start and end, 0..1 */
export const ease = k => k * k * (3 - 2 * k);
export const nap = ms => new Promise(f => setTimeout(f, ms));
/** a uniform */
export const uni = value => ({ value });
/** unit vector towards the sun from compass azimuth (0 north, 90 east) and height in degrees */
export const sunVector = (az, el) => V3(Math.sin(az * D2R) * Math.cos(el * D2R), Math.sin(el * D2R), -Math.cos(az * D2R) * Math.cos(el * D2R));
/** class mix(World, Walls, Doors): each part is a function (Base) => class extends Base, so that parts can call super */
export const mix = (Base, ...parts) => parts.reduce((B, part) => part(B), Base);
/** settings of a model laid over the engine's defaults, group by group */
export const merge = (base, over = {}) => {
  const o = { ...base };
  for (const k in over)
    o[k] =
      over[k] && base[k] && Object.getPrototypeOf(over[k]) === Object.prototype && Object.getPrototypeOf(base[k]) === Object.prototype
        ? { ...base[k], ...over[k] }
        : over[k];
  return o;
};
