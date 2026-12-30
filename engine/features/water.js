import * as THREE from 'three';
import { V3, clamp, uni } from '../core/util.js';
import { WATER_VS, WATER_FS, STILL_FS } from '../shaders/water.js';

/** A pond, pool, lake or calm bay up to the horizon */
export const Water = Base =>
  class extends Base {
    _water() {
      const W = this.model.water?.(this) || {},
        S = this.set.water.still,
        mat = new THREE.ShaderMaterial({
          name: 'water',
          uniforms: S
            ? { ...this.u, uDeep: uni(V3(...(S.color || [0.05, 0.075, 0.06]))), uClear: uni(S.clear ?? 0.45), uRipple: uni(S.ripple ?? 0.03) }
            : W.uniforms
              ? { ...this.u, ...W.uniforms }
              : this.u,
          vertexShader: WATER_VS,
          fragmentShader: S ? STILL_FS : WATER_FS(W),
          transparent: true,
        });
      for (const m of this.waterMeshes || []) {
        m.material = mat;
        m.renderOrder = 3;
        m.receiveShadow = false;
        if (S) m.layers.mask <<= 3; // drawn with the glass: it shows the garden's picture and so cannot be in it
      }
    }
    /** x of the shore line at a z; null where there is no sea */
    shoreAt(z) {
      return this._sh && this._sh[Math.round(clamp((z + 120) / 240, 0, 1) * 255)];
    }
  };
