// The surroundings of the house: ocean in the east, dunes and cottages up and down the coast, trees behind the street
import { clamp } from '../../engine/core/util.js';
import { ocean, land, ground, far, treeline, dunes, cottages } from '../../engine/scenery/coast.js';

/** two rows of dunes, the high one near x = 66, flat towards the water */
const h = (x, z) => {
  const s = Math.sin,
    r = 3.1 + 1.3 * s(z * 0.031 + 1) + 0.9 * s(z * 0.083 + x * 0.05) + 0.45 * s(z * 0.21 + x * 0.17),
    a = Math.exp(-Math.pow((x - 66 - 5 * s(z * 0.017)) / 11, 2));
  return (
    -1.75 +
    (3.0 * a * r) / 3.1 +
    0.3 * a * (s(x * 0.9 + z * 0.7) + s(z * 1.3 - x * 0.6)) +
    0.4 * Math.exp(-Math.pow((x - 38) / 16, 2)) -
    clamp((x - 80) / 24, 0, 1) * 0.5
  );
};
export function coast(world) {
  ocean(world, { shore: 113.5 });
  const meadow = far(world, ground(0x8d8b62)),
    beach = far(world, ground(0xc6b48f));
  land(world, [-2600, -90.6, -3000, 3000], -2.645, ground(0x6f7350));
  treeline(world, [
    [-175, 5.2, 2.6, 0x4c5840, 1.0],
    [-330, 9.5, 3.6, 0x66735f, 2.3],
    [-620, 17, 5, 0x86948a, 4.1],
  ]);
  for (const s of [-1, 1]) {
    const z = s > 0 ? [127.5, 3000] : [-3000, -127.5];
    land(world, [-91, 62, ...z], -1.2, meadow);
    land(world, [62, 114, ...z], -1.55, beach);
  }
  dunes(world, { height: h, grass: [62, 17], gap: 127 });
  cottages(world, { count: 44, gap: 150 });
}
