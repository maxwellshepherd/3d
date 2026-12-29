import * as THREE from 'three';
import { V3, ease } from '../core/util.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// layers: drawn 0 common, 1 before, 2 after; panes 3 4 5; shadow casters 29 common, 30 before, 31 after
export const SI = { common: 0, before: 1, after: 2 };
/** ?sources paints every object by how well it is known */
export const SOURCES = { photo: [0.1, 0.55, 0.18], drawing: [0.12, 0.3, 0.85], aerial: [0.85, 0.62, 0.1], guess: [0.85, 0.12, 0.12] };
/** Two versions of a place (before / after) that dissolve into each other. Models with one version simply never switch */
export const States = Base =>
  class extends Base {
    getState() {
      return this.state;
    }
    /** 'before' | 'after'; the camera stays where it is, everything dissolves within a second */
    setState(s, { instant = false } = {}) {
      if (s !== 'before' && s !== 'after') throw new Error('unknown state ' + s);
      if (s === this.state && !instant) return;
      this.state = s;
      if (instant) {
        this._k = +(s === 'after');
        this._applyState();
        this._unstick();
      }
      this.dispatchEvent({ type: 'statechange', state: s });
    }
    toggleState() {
      this.setState(this.state === 'after' ? 'before' : 'after');
    }
    /** everything on the graphics card for one state */
    _useState(a) {
      const u = this.u,
        L = this.camera.layers;
      u.uState.value = a;
      u.uSunW.value = [1 - a, a, 1];
      L.set(0);
      L.enable(3);
      L.enable(a ? 2 : 1);
      L.enable(a ? 5 : 4);
    }
    _applyState() {
      this._useState(+(this._k > 0.5));
    }
    /** the picture. During a switch both states are drawn in full and one fades over the other: shapes, light and shadows change together */
    _draw(dt) {
      const k = this._k,
        r = this.renderer;
      this._mirrorPick(dt);
      if (k === 0 || k === 1) {
        this._useState(k);
        this._mirror();
        this.composer.render(dt);
        return;
      }
      const c = r.domElement,
        W = c.width,
        H = c.height,
        F = (this._fade ||= this._fader());
      if (F.tex.image.width !== W || F.tex.image.height !== H) {
        F.tex.dispose();
        F.tex.image = { width: W, height: H };
        F.tex.needsUpdate = true;
      }
      this._useState(0);
      this._mirror();
      this.composer.render(dt);
      r.copyFramebufferToTexture(F.tex, F.at);
      this._useState(1);
      this._mirror();
      this.composer.render(dt);
      F.quad.material.uniforms.k.value = 1 - ease(k);
      const ac = r.autoClear;
      r.autoClear = false;
      F.quad.render(r);
      r.autoClear = ac;
    }
    _fader() {
      const tex = new THREE.FramebufferTexture(4, 4);
      tex.minFilter = tex.magFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      return {
        tex,
        at: new THREE.Vector2(),
        quad: new FullScreenQuad(
          new THREE.ShaderMaterial({
            uniforms: { t: { value: tex }, k: { value: 1 } },
            vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }',
            fragmentShader: 'varying vec2 v; uniform sampler2D t; uniform float k; void main(){ gl_FragColor=vec4(texture2D(t,v).rgb,k); }',
            transparent: true,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
          })
        ),
      };
    }
    _stateStep(dt) {
      const t = +(this.state === 'after');
      if (this._k === t) return;
      const was = this._k;
      this._k = t > was ? Math.min(t, was + dt / 1.05) : Math.max(t, was - dt / 1.05);
      this._applyState();
      if (was > 0.5 !== this._k > 0.5) this._unstick();
      if (this._k === t) this.dispatchEvent({ type: 'statesettled', state: this.state });
    }
  };
