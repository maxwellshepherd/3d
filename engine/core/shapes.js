import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

/** the shape one walks on and bumps into, from corner positions (three per triangle) */
export function colliderMesh(positions) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.boundsTree = new MeshBVH(g);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ wireframe: true, color: 0x33ff88 }));
  m.name = 'collider';
  return m;
}
/** many shapes as one, positions only: everything that never moves throws its shadow in one draw call. starts[i]: where the index of shape i begins */
export function joinShapes(list) {
  let nv = 0,
    ni = 0;
  for (const g of list) {
    nv += g.attributes.position.count;
    ni += g.index.count;
  }
  const P = new Float32Array(nv * 3),
    I = new Uint32Array(ni),
    starts = [];
  let v = 0,
    i = 0;
  for (const g of list) {
    const a = g.index.array;
    P.set(g.attributes.position.array, v * 3);
    for (let k = 0; k < a.length; k++) I[i + k] = a[k] + v;
    starts.push(i);
    v += g.attributes.position.count;
    i += a.length;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geometry.setIndex(new THREE.BufferAttribute(I, 1));
  geometry.computeBoundingSphere();
  return { geometry, starts };
}
