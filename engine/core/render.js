import * as THREE from 'three';
import { TONEMAP } from '../shaders/tonemap.js';
import { swap } from './shader.js';

const plainToneMapping = THREE.ShaderChunk.tonemapping_pars_fragment;
/** the tone curve of this page. shadows: how much the film look deepens dark parts (1.17 light, 1.32 full) */
export function setToneMapping({ shadows = 1.17 } = {}) {
  THREE.ShaderChunk.tonemapping_pars_fragment = swap(plainToneMapping, /vec3 CustomToneMapping\([^}]*}/, TONEMAP(shadows));
}

/** Processor time: three.js sends uniform arrays again for every material; send them only when they changed. And draw objects of one shader together. */
export function fewerCalls(r) {
  const gl = r.getContext(),
    last = new WeakMap(),
    same = (l, v) => {
      const c = last.get(l);
      if (c && c.length === v.length) {
        let i = 0;
        const n = v.length;
        while (i < n && c[i] === v[i]) i++;
        if (i === n) return true;
        c.set(v);
      } else last.set(l, new Float32Array(v));
      return false;
    };
  const m4 = gl.uniformMatrix4fv,
    v4 = gl.uniform4fv,
    v1 = gl.uniform1fv;
  gl.uniformMatrix4fv = function (l, t, v) {
    if (l && v.length > 16 && same(l, v)) return;
    m4.call(gl, l, t, v);
  };
  gl.uniform4fv = function (l, v) {
    if (l && v.length > 4 && same(l, v)) return;
    v4.call(gl, l, v);
  };
  gl.uniform1fv = function (l, v) {
    if (l && same(l, v)) return;
    v1.call(gl, l, v);
  };
}
export function sortByShader(r) {
  const pid = m => {
    if (m._pid === undefined) {
      const p = r.properties.get(m).currentProgram;
      if (!p) return 0;
      Object.defineProperty(m, '_pid', { value: p.id, writable: true });
    }
    return m._pid;
  };
  r.setOpaqueSort(
    (a, b) =>
      a.groupOrder - b.groupOrder ||
      a.renderOrder - b.renderOrder ||
      pid(a.material) - pid(b.material) ||
      a.material.id - b.material.id ||
      a.z - b.z ||
      a.id - b.id
  );
}
// things that never move are culled by their box (userData.box): the sphere round a wide, flat bed of plants reaches far out of the picture
{
  const F = THREE.Frustum.prototype,
    was = F.intersectsObject;
  F.intersectsObject = function (o) {
    return was.call(this, o) && (!o.userData.box || this.intersectsBox(o.userData.box));
  };
}

/** shadow map with a 16 bit depth and a one byte colour layer: three.js would take 8 bytes a point, half of them for a colour nobody reads (two suns at 8192 : 1.07 GB instead of .4) */
export function shadowMap(renderer, sh, sz) {
  const m = (sh.map = new THREE.WebGLRenderTarget(sz, sz, {
      format: THREE.RedFormat,
      generateMipmaps: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    })),
    d = (m.depthTexture = new THREE.DepthTexture(sz, sz, THREE.UnsignedShortType));
  d.format = THREE.DepthFormat;
  d.compareFunction = THREE.LessEqualCompare;
  d.minFilter = d.magFilter = THREE.LinearFilter;
  renderer.initRenderTarget(m);
}
/** point a sun's shadow camera so that it just covers a box [x0,x1,y0,y1,z0,z1]. back: metres towards the sun in which things still cast into the box */
export function aimShadow(l, box, dir, { distance = 150, back = 70, center } = {}) {
  const [x0, x1, y0, y1, z0, z1] = box,
    c = center ? new THREE.Vector3(...center) : new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
    sh = l.shadow;
  l.position.copy(c).addScaledVector(dir, distance);
  l.target.position.copy(c);
  l.target.updateMatrixWorld();
  l.updateMatrixWorld(true);
  const inv = new THREE.Matrix4()
      .lookAt(l.position, c, new THREE.Vector3(0, 1, 0))
      .setPosition(l.position)
      .invert(),
    b = new THREE.Box3();
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) b.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(inv));
  const k = sh.camera;
  k.left = b.min.x;
  k.right = b.max.x;
  k.bottom = b.min.y;
  k.top = b.max.y;
  k.near = Math.max(1, -b.max.z - back);
  k.far = -b.min.z + 5;
  k.updateProjectionMatrix();
}
