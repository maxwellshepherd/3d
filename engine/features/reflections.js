import * as THREE from 'three';

/** Pictures of the surroundings for windows and shiny things: taken from up to four places, one side of a cube per frame */
export const Reflections = Base =>
  class extends Base {
    _probes() {
      this._probeJob?.return();
      this._probeJob = this._probeSlices();
      this._probeWait = 2;
    }
    *_probeSlices() {
      for (let i = 0; i < 4; i++) {
        if (!this._cubes) return;
        const c = this._cubes[i],
          cam = c.layers,
          r = this.renderer;
        for (let f = 0; f < 6; f++) {
          const u = this.u,
            S = [u.uState.value, u.uSunW.value],
            a = i === 1 ? 1 : 0;
          u.uState.value = a;
          u.uSunW.value = [1 - a, a, 1];
          for (const k of c.children) k.layers.mask = 1 | (a ? 4 : 2);
          if (c.coordinateSystem !== r.coordinateSystem) {
            c.coordinateSystem = r.coordinateSystem;
            c.updateCoordinateSystem();
          }
          c.updateMatrixWorld(true);
          const T = c.renderTarget.texture,
            lv = this._lodFor(c.position);
          T.generateMipmaps = f === 5;
          const old = r.getRenderTarget();
          r.setRenderTarget(c.renderTarget, f, 0);
          r.clear();
          r.render(this.scene, c.children[f]);
          r.setRenderTarget(old);
          T.generateMipmaps = true;
          lv();
          [u.uState.value, u.uSunW.value] = S;
          yield;
        }
        if (i < 2) {
          const rt = this.pmrem.fromCubemap(c.renderTarget.texture, this._pmT[i]);
          this._pmT[i] = rt;
          if (i) this.u.tEnvA.value = rt.texture;
          else for (const m of this.mats.values()) if (m.envMap && !m.userData.indoor) m.envMap = rt.texture;
        }
        yield;
      }
    }
  };
