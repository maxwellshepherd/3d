/**
 * Surroundings on a coast, made from a few numbers: open sea, dunes, scattered cottages, tree lines, flat land. For the `scenery(world)` function of a model.
 * x grows towards the sea, z runs along the beach, metres. "gap" is the distance along the beach at which the modelled plot ends and these begin.
 */
import * as THREE from 'three';
import { V3, clamp } from '../core/util.js';
import { OCEAN_VS, OCEAN_FS } from '../shaders/ocean.js';

/** a material of the surroundings: it reflects the sky picture taken outdoors */
export const far = (world, m) => {
  (world._farMats ||= []).push(m);
  return m;
};
/** a flat piece of land [x0, x1, z0, z1] at height y */
export function land(world, [x0, x1, z0, z1], y, material) {
  const q = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), material);
  q.rotation.x = -Math.PI / 2;
  q.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  world.outdoor.add(q);
  return q;
}
export const ground = color => new THREE.MeshStandardMaterial({ color, roughness: 1 });
/** open sea with rollers; shore = x of the waterline, level = height of the still water */
export function ocean(world, { shore, level = -2.62 }) {
  // grid that is dense at the beach
  const nx = 230,
    nz = 220,
    P = new Float32Array((nx + 1) * (nz + 1) * 3),
    I = [];
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const t = i / nx,
        s = (j / nz) * 2 - 1,
        k = (j * (nx + 1) + i) * 3;
      P[k] = shore - 8.5 + 170 * t + 3600 * Math.pow(Math.max(0, t - 0.55) / 0.45, 4);
      P[k + 1] = level;
      P[k + 2] = Math.sign(s) * (170 * Math.abs(s) + 3400 * Math.pow(Math.abs(s), 5));
    }
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      I.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
    }
  const og = new THREE.BufferGeometry();
  og.setAttribute('position', new THREE.BufferAttribute(P, 3));
  og.setIndex(I);
  world.ocean = new THREE.Mesh(
    og,
    new THREE.ShaderMaterial({
      uniforms: world.u,
      vertexShader: OCEAN_VS(shore),
      fragmentShader: OCEAN_FS(shore),
      transparent: true,
      side: THREE.DoubleSide,
    })
  );
  world.ocean.frustumCulled = false;
  world.ocean.renderOrder = 1;
  world.ocean.name = 'ocean';
  world.outdoor.add(world.ocean);
  return world.ocean;
}
/** hazy ridges of trees behind the land: [x, height, how uneven, colour, seed] */
export function treeline(world, ridges, { foot = -4 } = {}) {
  const P = [],
    C = [],
    I = [],
    c = new THREE.Color(),
    s = Math.sin;
  for (const [x, y, amp, col, k] of ridges) {
    const n = 520,
      L = 700 - x * 2.4,
      b = P.length / 3;
    for (let i = 0; i <= n; i++) {
      const z = ((i / n) * 2 - 1) * L,
        q = z / (-x / 175),
        h =
          y +
          amp *
            (0.55 * s(q * 0.021 + k) +
              0.35 * s(q * 0.067 + 2 * k) +
              0.3 * s(q * 0.19 + 3 * k + s(q * 0.05)) +
              0.22 * s(q * 0.53 + k) +
              0.16 * s(q * 1.31 + 5 * k));
      P.push(x, foot, z, x, h - 2.6, z);
      c.setHex(col);
      C.push(c.r * 0.8, c.g * 0.8, c.b * 0.8, c.r, c.g, c.b);
      if (i < n) {
        const a = b + i * 2;
        I.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
  m.name = 'treeline';
  world.outdoor.add(m);
  return m;
}
/** a strip of dunes on both sides of the plot. height(x, z) gives their shape; grass: [middle, half width] of the planted ridge */
export function dunes(world, { from = 20, gap = 127, height, grass = [62, 17], colors = [0xd2b88e, 0x7d8250, 0x9a8f63] }) {
  const [c0, c1, c2] = colors.map(c => new THREE.Color(c)),
    t = new THREE.Color(),
    mat = far(world, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  for (const s of [-1, 1]) {
    const nx = 70,
      nz = 150,
      P = [],
      C = [],
      I = [];
    for (let j = 0; j <= nz; j++)
      for (let i = 0; i <= nx; i++) {
        const x = from + i * 1.2,
          z = s * (gap + 9 * j * (0.35 + (0.65 * j) / nz));
        P.push(x, height(x, z), z);
        const n = 0.5 + 0.5 * Math.sin(x * 0.7 + 3 * Math.sin(z * 0.13)) * Math.sin(z * 0.37 + 2 * Math.sin(x * 0.21)),
          g = clamp((1 - Math.abs(x - grass[0]) / grass[1]) * 1.5, 0, 1) * (0.35 + 0.65 * n);
        t.copy(c0).lerp(n > 0.5 ? c1 : c2, g);
        C.push(t.r, t.g, t.b);
      }
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i,
          b = a + nx + 1;
        s > 0 ? I.push(a, b, a + 1, a + 1, b, b + 1) : I.push(a, a + 1, b, a + 1, b + 1, b);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    world.outdoor.add(new THREE.Mesh(g, mat));
  }
}
/** plain houses with trimmed windows, up and down the coast */
export function cottages(
  world,
  {
    count = 44,
    at = 26,
    gap = 150,
    ground = -1.6,
    seed = 7,
    roofColor = 0x5e5c5b,
    colors = [0xe9e6de, 0xd9d6cd, 0xb7a58c, 0xa39d94, 0xd9c7a8, 0xa9836a],
  } = {}
) {
  const N = count,
    wall = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      far(world, new THREE.MeshStandardMaterial({ roughness: 0.8, map: cottageTexture() })),
      N
    ),
    rg = new THREE.CylinderGeometry(0, 0.7072, 1, 4, 1);
  rg.rotateY(Math.PI / 4);
  const roof = new THREE.InstancedMesh(rg, far(world, new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.95 })), N);
  const M = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    pal = colors,
    t = new THREE.Color();
  let rs = seed;
  const R = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < N; i++) {
    const s = i % 2 ? 1 : -1,
      z = s * (gap + (i >> 1) * 31 + R() * 10),
      w = 12 + R() * 7,
      d = 10 + R() * 5,
      hh = 8.5 + R() * 4.5,
      x = at + R() * 12;
    wall.setMatrixAt(i, M.compose(V3(x, hh / 2 + ground, z), q, V3(w, hh, d)));
    wall.setColorAt(i, t.setHex(pal[(R() * pal.length) | 0]));
    roof.setMatrixAt(i, M.compose(V3(x, hh + ground + 1.7, z), q, V3(w + 1.6, 3.6, d + 1.6)));
  }
  wall.frustumCulled = roof.frustumCulled = false;
  world.outdoor.add(wall, roof);
  return [wall, roof];
}
/** siding, corner boards and three storeys of trimmed windows */
function cottageTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = 'rgba(0,0,0,.13)';
  for (let y = 0; y < 512; y += 9) g.fillRect(0, y, 512, 2);
  g.fillStyle = '#fafafa';
  g.fillRect(0, 0, 14, 512);
  g.fillRect(498, 0, 14, 512);
  for (const y of [0, 168, 338]) g.fillRect(0, y, 512, 10);
  for (let r = 0; r < 3; r++)
    for (let i = 0; i < 4; i++) {
      const big = r < 2 && (i === 1 || i === 2),
        w = big ? 84 : 48,
        h = big ? 104 : 78,
        x = 64 + i * 128 - w / 2,
        y = 34 + r * 170;
      g.fillStyle = '#fbfbfa';
      g.fillRect(x - 8, y - 8, w + 16, h + 16);
      const l = g.createLinearGradient(0, y, 0, y + h);
      l.addColorStop(0, '#5f7482');
      l.addColorStop(1, '#1f292f');
      g.fillStyle = l;
      g.fillRect(x, y, w, h);
      g.fillStyle = '#f4f4f2';
      g.fillRect(x + w / 2 - 2, y, 4, h);
      g.fillRect(x, y + h / 2 - 2, w, 4);
      if (big) {
        g.fillRect(x - 14, y + h + 2, w + 28, 5);
        g.fillRect(x - 14, y + h - 30, w + 28, 4);
        for (let k = 0; k <= 12; k++) g.fillRect(x - 14 + (k * (w + 26)) / 12, y + h - 30, 2, 34);
      }
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
