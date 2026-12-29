import * as THREE from 'three';
import { V3, D2R } from '../core/util.js';
import { POOL_VS, POOL_FS, FLAME_FS } from '../shaders/house.js';

/** Pool water that mirrors the building beside it, and a gas fire with a line of flames. Settings: `pool` and `flame` */
export const Pool = Base =>
  class extends Base {
    _poolMaterial() {
      return new THREE.ShaderMaterial({
        name: 'poolwater',
        uniforms: { ...this.u, uTint: { value: V3(...this.set.pool.tint) }, uJets: { value: 0 } },
        vertexShader: POOL_VS,
        fragmentShader: POOL_FS,
        transparent: true,
        depthWrite: false,
      });
    }
    get _waters() {
      return (this._waterList ||= (() => {
        const a = [];
        this.root.traverse(o => o.material?.name === 'poolwater' && a.push(o));
        return a;
      })());
    }
    /** a picture of the building from the pool, in six slices */
    *_poolSlices() {
      if (this.q.probe < 256 || !this.groups.EXT || !this._waters.length) return;
      const mk = () =>
        new THREE.CubeCamera(
          0.05,
          3000,
          new THREE.WebGLCubeRenderTarget(this.q.pool || 512, {
            type: THREE.HalfFloatType,
            generateMipmaps: true,
            minFilter: THREE.LinearMipmapLinearFilter,
          })
        );
      const [show, c] = (this._cubes ||= [mk(), mk()]);
      c.position.copy(this.u.uCubePos.value);
      for (let f = 0; f < 6; f++) {
        const vis = this._saveVis(),
          W = this._waters.filter(o => o.visible),
          s = this.u.uSeen.value,
          on = this.u.uCubeOn.value;
        this._showOnly(new Set(['EXT', 'SITE']));
        for (const o of W) o.visible = false;
        this.u.uSeen.value = this.preset.room.seen;
        this._cubeSide(c, f);
        this.u.uSeen.value = s;
        this.u.uCubeOn.value = on;
        for (const o of W) o.visible = true;
        this._restoreVis(vis);
        if (f < 5) yield;
      }
      this.u.tCube.value = c.renderTarget.texture;
      this.u.uCubeOn.value = 1;
      this._cubes = [c, show];
    }
    *_afterOutside() {
      yield* this._poolSlices();
    }
    _flame(m) {
      const { height, turn } = this.set.flame;
      m.visible = false;
      m.geometry.computeBoundingBox();
      const b = m.geometry.boundingBox,
        w = b.max.x - b.min.x;
      this.flame = new THREE.Mesh(
        new THREE.PlaneGeometry(w, height),
        new THREE.ShaderMaterial({
          uniforms: { ...this.u, uOn: { value: 1 } },
          vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
          fragmentShader: FLAME_FS,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );
      this.flame.position.set((b.min.x + b.max.x) / 2, b.min.y + height / 2, b.min.z - 0.02);
      this.flame.rotation.y = turn * D2R;
      this.flame.name = 'flame';
      this.flame.visible = this.time !== 'day';
      m.parent.add(this.flame);
    }
  };
