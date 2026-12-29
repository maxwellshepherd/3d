import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { nap } from './util.js';

/** Fetching: every download is tried again a few times; geometry ships gzipped; small textures come bundled in packs */
export const Files = Base =>
  class extends Base {
    async _retry(f) {
      for (let i = 0; ; i++)
        try {
          return await f();
        } catch (e) {
          if (i > 3) throw e;
          await nap(300 * 2 ** i);
        }
    }
    async _fetch(u, t) {
      return this._retry(async () => {
        const r = await fetch(this.assets + u);
        if (!r.ok) throw new Error(`${r.status} ${u}`);
        return r[t]();
      });
    }
    /** a .gz file, unpacked. Some hosts already unpack it on the way, so look at the first two bytes */
    async _gz(u) {
      const b = await this._fetch(u + '.gz', 'arrayBuffer'),
        h = new Uint8Array(b, 0, 2);
      return h[0] === 0x1f && h[1] === 0x8b ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b;
    }
    async _openTextures() {
      this.ktx = new KTX2Loader()
        .setTranscoderPath(new URL('../vendor/addons/libs/basis/', import.meta.url).href)
        .detectSupport(this.renderer)
        .setWorkerLimit(Math.min(8, navigator.hardwareConcurrency || 4));
      this._packIdx = await this._fetch('small.json', 'json').catch(() => null);
      this._packs = {};
    }
    /** one KTX2 texture. 'tex/s/x.ktx2' and 'lm/s/x.ktx2' are the small versions out of the packs; without a pack the full file is used */
    async _ktx(path) {
      const one = () => this._retry(() => this.ktx.loadAsync(this.assets + path.replace('/s/', '/'))),
        at = this._packIdx?.[path];
      if (!at) return one();
      try {
        const b = await (this._packs[at[0]] ||= this._fetch(`small_${at[0]}.pack`, 'arrayBuffer'));
        return await new Promise((ok, no) => this.ktx.parse(b.slice(at[1], at[1] + at[2]), ok, no));
      } catch {
        return one();
      }
    }
    async _skyPictures() {
      const tl = new THREE.TextureLoader(),
        plain = (...c) => {
          const t = new THREE.DataTexture(new Uint8Array([...c, 255]), 1, 1);
          t.needsUpdate = true;
          return t;
        },
        P = this.set.pictures,
        pic = (own, shared, ...c) =>
          this._retry(() => tl.loadAsync(own ? this.assets + own : new URL('../assets/' + shared, import.meta.url).href)).catch(() => {
            console.warn('picture missing, plain stand-in used:', own || shared);
            return plain(...c);
          }),
        [sky, waves] = await Promise.all([pic(P.sky, 'sky/day.jpg', 150, 180, 215), pic(P.waves, 'sky/waves.jpg', 128, 128, 255)]);
      sky.colorSpace = THREE.SRGBColorSpace;
      sky.wrapS = THREE.RepeatWrapping;
      sky.generateMipmaps = false;
      sky.minFilter = THREE.LinearFilter;
      waves.wrapS = waves.wrapT = THREE.RepeatWrapping;
      waves.anisotropy = 8;
      this.u.tSky.value = sky;
      this.u.tWaves.value = waves;
    }
  };
