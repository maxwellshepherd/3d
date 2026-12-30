import * as THREE from 'three';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FrameSteps } from './steps.js';
import { AOPass } from './ao.js';
import { EdgePass } from './fxaa.js';
import { Pace } from './pace.js';

/** What happens to the picture after drawing (contact shadows, glow, tone curve, edges), and how sharp it is: detail rises and falls with the frame rate */
export const Picture = Base =>
  class extends Base {
    /** the pass that draws the scene; HouseWorld leaves out what its table says cannot be seen (features/seen.js) */
    _scenePass() {
      return new RenderPass(this.scene, this.camera);
    }
    /** effects that are switched on above the chosen quality: { name: {k, to, set(k)} } */
    _extraEffects() {}
    _post() {
      const r = this.renderer,
        P = this.set.picture,
        up = this.climb,
        F = (this._fx = {}),
        rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.q.msaa });
      this.composer = new FrameSteps(r, rt);
      this.composer.addPass(this._scenePass());
      if (this.q.ao || up) {
        if (this.q.ao) rt.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
        this.composer.addPass((this.ao = new AOPass(this.camera, { scale: this.q.ao || this.levels.medium.ao, radius: P.aoRadius, strength: P.ao })));
        if (!this.q.ao)
          F.ao = {
            k: 0,
            to: 0,
            set: k => {
              if (k > 0 !== !!rt.depthTexture) {
                rt.depthTexture?.dispose();
                rt.dispose();
                rt.depthTexture = k > 0 ? new THREE.DepthTexture(rt.width, rt.height, THREE.UnsignedIntType) : null;
              }
              this.ao.enabled = k > 0;
              this.ao.u.uStr.value = P.ao * k;
            },
          };
      }
      if (this.q.bloom || up) {
        const b = (this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), P.glow, P.glowRadius, P.glowFrom));
        if (P.glowHalf) {
          const set = b.setSize.bind(b);
          b.setSize = (w, h) => set(w >> 1, h >> 1);
        } // the glow is faint and wide: blurred from a quarter of the picture size
        this.composer.addPass(b);
        if (!this.q.bloom)
          F.bloom = {
            k: 0,
            to: 0,
            set: k => {
              b.enabled = k > 0;
              b.strength = P.glow * k;
            },
          };
      }
      if (up) this._extraEffects(F);
      for (const f of Object.values(F)) f.set(0);
      const op = new OutputPass();
      for (const k of ['uGrade', 'uSat', 'uFilm']) op.uniforms[k] = op.material.uniforms[k] = this.u[k];
      this.composer.addPass(op);
      if (this.q.msaa) this.composer.addPass(new EdgePass());
    }
    /** the steps of detail on this screen: [picture resolution, effects switched on], level 0 = the chosen quality */
    _steps() {
      const d = devicePixelRatio,
        q = this.q,
        base = Math.max(Math.min(d, q.ratio), q.min || 0),
        floor = d >= 1.5 ? Math.min(1, base) : base * 0.5,
        top = Math.min(d, 2),
        low = [],
        up = [];
      for (let r = base; r > floor * 1.01;) {
        r = Math.max(floor, r * 0.84);
        low.unshift([r, 0]);
      }
      let r = base;
      if (this.climb) {
        while (r < top * 0.97) {
          r = Math.min(top, r * 1.16);
          up.push([r, 0]);
        }
        for (let i = 1; i <= Object.keys(this._fx).length; i++) up.push([r, i]);
      }
      up.length = Math.min(up.length, this.climbMax);
      return { min: -low.length, max: up.length, at: l => (l < 0 ? low[low.length + l] : l ? up[l - 1] : [base, 0]) };
    }
    resize() {
      const c = this.renderer.domElement,
        w = c.clientWidth || innerWidth,
        h = c.clientHeight || innerHeight,
        S = this._steps(),
        P = (this._pace ||= new Pace(S.min, S.max));
      if (P.min !== S.min || P.max !== S.max) P.range(S.min, S.max);
      this.level = P.level;
      const [ratio, fx] = S.at(P.level),
        pr = ratio * this.scaleRes;
      Object.values(this._fx).forEach((f, i) => {
        f.to = +(i < fx);
      });
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(w, h, false);
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this._h = h * pr;
      this.dispatchEvent({ type: 'detail', ...this.detail });
    }
    /** what is being drawn now: level (0 = the chosen quality), picture resolution, screen resolution, effects */
    get detail() {
      const on = (k, own) => (this._fx[k] ? !!this._fx[k].to : !!own);
      return {
        level: this.level,
        ratio: this.renderer.getPixelRatio(),
        screen: devicePixelRatio,
        shadows: on('ao', this.q.ao),
        glow: on('bloom', this.q.bloom),
        reflections: on('planar', this.q.planar),
      };
    }
    /** true while a slow frame says nothing about the device: files arrive, reflections are made */
    _busy() {
      return false;
    }
    /** keep motion smooth by trading detail, and use what the device has to spare (pace.js) */
    _adapt(ms) {
      const P = this._pace;
      if (document.hidden || this._busy()) {
        P.reset();
        return;
      }
      if (P.tick(ms)) this.resize();
    }
    /** effects that come and go with the level fade, so that nothing pops */
    _fadeFx(dt) {
      for (const f of Object.values(this._fx))
        if (f.k !== f.to) {
          f.k = f.to > f.k ? Math.min(1, f.k + dt / 0.9) : Math.max(0, f.k - dt / 0.4);
          f.set(f.k);
        }
    }
  };
