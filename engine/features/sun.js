import * as THREE from 'three';
import { V3, clamp, D2R, sunVector } from '../core/util.js';
import { shadowMap, aimShadow } from '../core/render.js';
import { DOME_VS, DOME_FS } from '../shaders/sky.js';
import { CLOUD_FS } from '../shaders/clouds.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** Sun and shadows (fine map per state, coarse map for the surroundings), sky, clouds, time of day, look */
export const Sun = Base =>
  class extends Base {
    _lights() {
      const cap = this.renderer.capabilities.maxTextureSize;
      this.suns = [0, 1, 2].map(i => {
        const l = new THREE.DirectionalLight(0xffffff, 4),
          sh = l.shadow,
          sz = i === 1 && !this.states.includes('after') ? 16 : Math.min(i === 2 ? this.q.farShadow : this.q.shadow, cap);
        l.layers.enableAll();
        l.castShadow = true;
        sh.mapSize.set(sz, sz);
        shadowMap(this.renderer, sh, sz);
        sh.bias = i === 2 ? -0.0012 : -0.00025;
        sh.normalBias = i === 2 ? 0.1 : 0.016;
        sh.radius = i === 2 ? 1.6 : 1.7;
        sh.autoUpdate = false;
        sh.needsUpdate = false;
        this.scene.add(l, l.target);
        return l;
      });
      this.dome = new THREE.Mesh(
        new THREE.SphereGeometry(1, 48, 32),
        new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: DOME_VS, fragmentShader: DOME_FS, side: THREE.BackSide, depthWrite: false })
      );
      this.dome.frustumCulled = false;
      this.dome.renderOrder = 4;
      this.dome.name = 'sky';
      this.scene.add(this.dome);
      const cube = () => {
        const c = new THREE.CubeCamera(
          0.1,
          14000,
          new THREE.WebGLCubeRenderTarget(this.q.probe, {
            type: THREE.HalfFloatType,
            generateMipmaps: true,
            minFilter: THREE.LinearMipmapLinearFilter,
          })
        );
        return c;
      };
      this._cubes = [cube(), cube(), cube(), cube()];
      const at = this.set.reflect;
      this.u.uDeckPos.value.set(...at.near);
      [at.near, at.near, at.far, at.side || at.far].forEach((p, i) => this._cubes[i].position.set(...p));
      ['tDeckB', 'tDeckA', 'tOut', 'tSouth'].forEach((k, i) => {
        this.u[k].value = this._cubes[i].renderTarget.texture;
      });
      this._pmT = [null, null];
    }
    /** the fine shadow maps cover the house and garden, or the dock while the viewer stands there */
    _aimFine() {
      for (const i of [0, 1]) this._aim(this.suns[i], this._spot ? this.set.shadow.spots[this._spot].box : this.set.shadow.near);
    }
    _aim(l, box) {
      aimShadow(l, box, this.u.uSunDir.value);
    }
    /** draw the shadow maps again (after a change of sun or of something that moves) : all three, or only the ones of a state */
    _shadows(which = [0, 1, 2]) {
      const r = this.renderer,
        rt = (this._srt ||= new THREE.WebGLRenderTarget(4, 4)),
        cam = (this._scam ||= new THREE.PerspectiveCamera(10, 1, 0.01, 0.02)),
        old = r.getRenderTarget();
      cam.position.set(0, 900, 0);
      cam.updateMatrixWorld();
      const rock = (this.boats || []).map(b => [b.node, b.node.rotation.clone(), b.node.position.clone()]);
      for (const [n] of rock) {
        n.rotation.set(0, 0, 0);
        n.position.copy(n.userData.home).addScaledVector(this.u.uSunDir.value, -0.12);
      } // boats rock, the map stands still: a little away from the sun, so that no hull falls into its own shadow
      this.scene.updateMatrixWorld();
      for (const i of which) {
        cam.layers.mask = ((1 << 29) | (1 << (i === 1 || (i === 2 && this._farAfter) ? 31 : 30))) >>> 0;
        this.suns.forEach((l, j) => {
          l.shadow.needsUpdate = i === j;
        });
        r.shadowMap.needsUpdate = true;
        r.setRenderTarget(rt);
        r.render(this.scene, cam);
      }
      r.setRenderTarget(old);
      for (const [n, q, v] of rock) {
        n.rotation.copy(q);
        n.position.copy(v);
      }
      if (rock.length) this.scene.updateMatrixWorld();
    }
    /** 'sunrise' | 'day' | 'sunset' | 'night' */
    setTime(t) {
      const p = typeof t === 'string' ? Object.hasOwn(this.model.times, t) && this.model.times[t] : t;
      if (!p) throw new Error('unknown time ' + t);
      this.time = typeof t === 'string' ? t : 'custom';
      this.preset = p;
      const u = this.u;
      [u.uDay.value, u.uDusk.value, u.uNight.value] = p.sky;
      u.uRise.value = p.rise;
      u.uSkyL.value.set(...p.skyL);
      u.uVeg.value.set(...(p.veg || [0, 0, 0]));
      u.uVegK.value.set(...(p.vegK || [1, 1, -1, 1]));
      u.uSunL.value.set(...p.bounceL);
      u.uHaze.value.set(...p.haze);
      u.uFog.value = p.fog;
      u.uAmb.value.set(...p.amb);
      u.uWater.value.set(...p.water);
      u.uSunCol.value.set(...p.sunCol).multiplyScalar(p.sunI);
      this.scene.fog.color.setRGB(...p.haze);
      this.scene.fog.density = p.fog;
      this.suns.forEach((l, j) => {
        l.color.setRGB(...p.sunCol);
        l.intensity = p.sunI;
        l.shadow.radius = j === 2 ? 1.6 : p.sun[1] < 15 ? 2.3 : 1.7;
      });
      /* shadows thrown far by the low sun are softer */ this.lamps = null;
      this._fireOn ??= {};
      this._applyLamps();
      if (typeof t === 'string' && this.movers) this._umbrellas(t === 'day');
      this.setSun(...p.sun);
      this.dispatchEvent({ type: 'timechange', time: this.time });
    }
    /** compass direction and height of the live sun in degrees; bounced light stays as baked */
    setSun(az, el) {
      const p = this.preset;
      if (p.sky[0]) {
        const w = THREE.MathUtils.clamp((46 - el) / 26, 0, 1),
          c = p.sunCol.map((v, i) => v * (1 + ([1.08, 0.88, 0.58][i] - 1) * w));
        for (const l of this.suns) l.color.setRGB(...c);
        this.u.uSunCol.value.set(...c).multiplyScalar(p.sunI);
      } // a low day sun is golden
      this.u.uSunDir.value.set(...sunVector(az, el));
      this._aimFine();
      this._aim(this.suns[2], this.set.shadow.far);
      this._shadowDirty = 3;
      this._probes();
    }
    setLook(n) {
      const L = this.model.looks[n];
      if (!L) throw new Error('unknown look ' + n);
      this.lookName = n;
      this.u.uFilm.value = L.film;
      this.u.uSat.value = L.sat;
      this.dispatchEvent({ type: 'look', look: n });
    }
    /** amount of thin high cloud (0 none, 1 normal, up to about 1.6): drawn once into a texture, not per frame */
    setCloud(k = 1) {
      const u = this.u,
        q = (this._cloud ||= {
          rt: new THREE.WebGLRenderTarget(4096, 4096, {
            format: THREE.RedFormat,
            type: THREE.UnsignedByteType,
            depthBuffer: false,
            generateMipmaps: false,
          }),
          quad: new FullScreenQuad(
            new THREE.ShaderMaterial({
              uniforms: { uCloud: u.uCloud },
              vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }',
              fragmentShader: CLOUD_FS,
              depthTest: false,
              depthWrite: false,
              toneMapped: false,
            })
          ),
        }),
        r = this.renderer,
        was = r.getRenderTarget();
      u.uCloud.value = k;
      r.setRenderTarget(q.rt);
      q.quad.render(r);
      r.setRenderTarget(was);
      u.tCloud.value = q.rt.texture;
    }

    _towardSun() {
      const c = this.camera,
        s = this.u.uSunDir.value;
      if (this.mode === 'orbit') return 0;
      const e = c.matrixWorld.elements;
      return -(e[8] * s.x + e[9] * s.y + e[10] * s.z);
    }
  };
