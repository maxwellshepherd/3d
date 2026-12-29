import * as THREE from 'three';
import { TV_FS } from '../shaders/tv.js';

/** TVs that can be switched on and can show any picture or film */
export const Screens = Base =>
  class extends Base {
    _screen(m, info) {
      m.geometry.computeBoundingBox();
      const p = m.geometry.attributes.position,
        uv = new Float32Array(p.count * 2); // 4 corners: right-bottom, left-bottom, left-top, right-top as seen from the front
      [
        [1, 0],
        [0, 0],
        [0, 1],
        [1, 1],
      ].forEach((q, i) => {
        if (i < p.count) uv.set(q, i * 2);
      });
      m.geometry.setAttribute('uvs', new THREE.BufferAttribute(uv, 2));
      this.screens.set(info.name, { mesh: m, off: m.material, on: false, name: info.name, room: info.room });
    }
    /** Put a THREE.Texture (video, canvas, image) or null (built-in surf channel) on a TV. on=false turns it off. */
    setScreen(name, on = true, texture = null) {
      const s = this.screens.get(name);
      if (!s) return false;
      s.on = on;
      if (!on) s.mesh.material = s.off;
      else if (texture) {
        const g = s.mesh.geometry;
        g.setAttribute('uv', new THREE.BufferAttribute(g.attributes.uvs.array.slice(), 2));
        texture.colorSpace = THREE.SRGBColorSpace;
        s.mesh.material = new THREE.MeshBasicMaterial({ map: texture });
      } else s.mesh.material = this._tvMaterial();
      this.dispatchEvent({ type: 'screen', name, on });
      return true;
    }
    _tvMaterial() {
      return (this._tvMat ||= new THREE.ShaderMaterial({
        uniforms: { ...this.u, uOn: { value: 1 } },
        vertexShader: 'attribute vec2 uvs; varying vec2 vU; void main(){ vU=uvs; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: TV_FS,
      }));
    }
  };
