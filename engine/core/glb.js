import { MeshoptDecoder } from '../vendor/addons/libs/meshopt_decoder.module.js';

export { MeshoptDecoder };
/** a small reader for binary glTF with meshopt compression: { g: the JSON, acc(i): { array, count, stride, min, max } } */
const CT = { 5120: Int8Array, 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array },
  NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
export function parseGLB(buf) {
  const dv = new DataView(buf);
  const jl = dv.getUint32(12, true);
  const g = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl)));
  const base = 20 + jl + 8;
  const un = g.bufferViews.map(v => {
    const e = v.extensions?.EXT_meshopt_compression;
    if (!e) return null;
    const d = new Uint8Array((e.count * e.byteStride + 3) & ~3);
    MeshoptDecoder.decodeGltfBuffer(
      d.subarray(0, e.count * e.byteStride),
      e.count,
      e.byteStride,
      new Uint8Array(buf, base + (e.byteOffset || 0), e.byteLength),
      e.mode,
      e.filter
    );
    return d.buffer;
  });
  const acc = i => {
    const a = g.accessors[i],
      v = g.bufferViews[a.bufferView],
      T = CT[a.componentType];
    const n = NC[a.type],
      st = v.byteStride || n * T.BYTES_PER_ELEMENT;
    const o = un[a.bufferView];
    return {
      array: new T(o || buf, o ? 0 : base + (v.byteOffset || 0), (a.count * st) / T.BYTES_PER_ELEMENT),
      count: a.count,
      stride: st / T.BYTES_PER_ELEMENT,
      min: a.min,
      max: a.max,
    };
  };
  return { g, acc };
}
