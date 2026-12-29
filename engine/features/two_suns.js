import * as THREE from 'three';
import { V3, D2R } from '../core/util.js';
import { shadowMap, aimShadow } from '../core/render.js';
import { DOME_VS, DOME_FS } from '../shaders/house.js';

const FADE = 2.2; // seconds
/** Two suns, of which one shines: when the sun's place changes (indoors / outdoors) the other one is set up there and they cross-fade, so shadows never jump. With the sky */
export const TwoSuns = Base =>
  class extends Base {
    _makeSuns() {
      const sz = Math.min(this.q.shadow, this.renderer.capabilities.maxTextureSize);
      this._suns = [0, 1].map(() => {
        const l = new THREE.DirectionalLight(0xffffff, 4.2),
          sh = l.shadow;
        l.castShadow = true;
        sh.mapSize.set(sz, sz);
        shadowMap(this.renderer, sh, sz);
        sh.bias = -0.00025;
        sh.normalBias = 0.018;
        sh.radius = 1.6;
        sh.autoUpdate = false;
        sh.needsUpdate = true;
        l.userData.dir = this.u.uSunDir.value.clone();
        this.scene.add(l, l.target);
        this._aimSun(l);
        return l;
      });
      this._sunK = 1;
      this.sun = this._suns[0];
      this._suns[1].intensity = 0;
      this.dome = new THREE.Mesh(
        new THREE.SphereGeometry(1, 48, 32),
        new THREE.ShaderMaterial({
          uniforms: this.u,
          vertexShader: DOME_VS,
          fragmentShader: DOME_FS,
          side: THREE.BackSide,
          depthWrite: false,
          depthTest: true,
        })
      );
      this.dome.frustumCulled = false;
      this.dome.renderOrder = -10;
      this.scene.add(this.dome);
    }
    /** the fade goes on; the map of the sun that is out is given back after ten quiet seconds */
    _sunStep(dt) {
      if (this._sunK < 1) {
        this._sunK = this._snapExp ? 1 : Math.min(1, this._sunK + dt / FADE);
        this._sunMix();
      }
      if (this._sunK < 1 || this._shadowDirty) this._sunRest = 0;
      else if ((this._sunRest += dt) > 10) {
        const o = this._suns[+(this.sun === this._suns[0])];
        if (o.shadow.map.width > 1) {
          o.shadow.map.dispose();
          shadowMap(this.renderer, o.shadow, 1);
          o.shadow.needsUpdate = false;
        }
      }
    }
    /** the sun goes to a new place: at once, or by cross-fading to the second sun. False while an earlier fade is still running (ask again) */
    _sunTo(az, el, color, fade) {
      const a = az * D2R,
        e = el * D2R,
        d = V3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)),
        other = this._suns[+(this.sun === this._suns[0])];
      if (fade && this._sunK < 1) {
        if (other.userData.dir.distanceToSquared(d) > 1e-8) return false;
        this.sun = other;
        this._sunK = 1 - this._sunK;
      } // turned round in the doorway: fade back
      else {
        if (fade) {
          this.sun = other;
          this._sunK = 0;
          if (other.shadow.map.width < 2) {
            other.shadow.map.dispose();
            shadowMap(this.renderer, other.shadow, other.shadow.mapSize.x);
          }
        } else this._sunK = 1;
        this.sun.userData.dir.copy(d);
        this._aimSun(this.sun);
        this._shadowDirty = 1;
      }
      if (color) this.sun.color.setRGB(...color);
      this._sunMix();
      if (this.room) this._probesStale?.add(this.room);
      return true;
    }
    _sunMix() {
      const k = this._sunK,
        w = k * k * (3 - 2 * k),
        I = this.preset?.sunI ?? 4.2;
      for (const l of this._suns) l.intensity = I * (l === this.sun ? w : 1 - w);
      const o = this._suns[+(this.sun === this._suns[0])];
      this.u.uSunDir.value.copy(o.userData.dir).lerp(this.sun.userData.dir, w).normalize();
    }
    /** move the live sun: compass-style azimuth (0 = -z, 90 = +x) and elevation, in degrees. Bounced light stays as baked. Pass nothing to return to the preset's own sun. */
    setSun(azimuth, elevation) {
      this._sunFixed = azimuth !== undefined;
      if (this._sunFixed) this._sunTo(azimuth, elevation);
      else this._sunIn = undefined;
    }
    _aimSun(l) {
      const { box, ...o } = this.photo.shadow;
      aimShadow(l, box, l.userData.dir, o);
    }
  };
