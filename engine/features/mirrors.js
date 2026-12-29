import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { V3 } from '../core/util.js';

/** True mirrors on walls: the nearest one in view is drawn, and dark TV screens show a faint image */
export const Mirrors = Base =>
  class extends Base {
    _addMirror(m, info) {
      const g = m.geometry,
        p = g.attributes.position;
      const c = info.box.getCenter(V3());
      const a = V3().fromBufferAttribute(p, 0),
        n = V3().fromBufferAttribute(g.attributes.normal, 0).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 0, 1), n);
      if (Math.abs(n.y) < 0.3) {
        const M = new THREE.Matrix4().lookAt(n, V3(), V3(0, 1, 0));
        q.setFromRotationMatrix(M);
      }
      g.computeBoundingBox();
      const ctr = g.boundingBox.getCenter(V3());
      const iq = q.clone().invert();
      const lg = g.clone();
      lg.deleteAttribute('uv1');
      lg.deleteAttribute('normal');
      const P = new Float32Array(p.count * 3),
        v = V3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).sub(ctr).applyQuaternion(iq);
        P.set([v.x, v.y, v.z], i * 3);
      }
      lg.setAttribute('position', new THREE.BufferAttribute(P, 3));
      lg.computeBoundingSphere();
      this.mirrors.push({ mesh: m, geo: lg, pos: ctr, quat: q, normal: n, room: info.room });
    }
    _updateMirror() {
      const cam = this.camera.position;
      let best = null,
        bd = 49;
      const f = V3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      for (const m of this.mirrors) {
        m.mesh.visible = true;
        if (!this.visibleRooms.has(m.room) || this.mode === 'orbit') continue;
        if (m.tv && (this.q.mirror < 512 || this.screens.get(m.tv)?.on)) continue;
        const d = m.pos.clone().sub(cam),
          l = d.lengthSq() * (m.tv ? 2 : 1);
        if (l < bd && d.dot(m.normal) < 0 && d.dot(f) > -0.6) {
          bd = l;
          best = m;
        }
      }
      if (!this.reflector) {
        this.reflector = new Reflector(new THREE.PlaneGeometry(1, 1), {
          textureWidth: this.q.mirror,
          textureHeight: this.q.mirror,
          multisample: this.q.msaa,
          color: 0xeef2f1,
          clipBias: 0.001,
          shader: {
            ...Reflector.ReflectorShader,
            fragmentShader: `uniform vec3 color; uniform sampler2D tDiffuse; varying vec4 vUv; void main(){ gl_FragColor=vec4(texture2DProj(tDiffuse,vUv).rgb*color,1.); }`,
          },
        });
        this.scene.add(this.reflector);
        // a dark TV screen shows a faint image: redraw it every third frame unless the view jumps (the old picture stays correctly placed on the glass meanwhile)
        const R = this.reflector,
          draw = R.onBeforeRender,
          lp = V3(1e9),
          lq = new THREE.Quaternion();
        let last = null,
          age = 0;
        // drawn ahead of the picture, not from inside it: a nested render makes three.js look up every shader again, each frame
        R.onBeforeRender = () => {};
        const see = new THREE.Frustum(),
          mx = new THREE.Matrix4(),
          ball = new THREE.Sphere();
        this._drawMirror = () => {
          const r = this.renderer,
            sc = this.scene,
            c = this.camera,
            b = this._mirrorNow;
          if (!R.visible) return;
          if (!R.geometry.boundingSphere) R.geometry.computeBoundingSphere();
          if (
            !see
              .setFromProjectionMatrix(mx.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse.copy(c.matrixWorld).invert()))
              .intersectsSphere(ball.copy(R.geometry.boundingSphere).applyMatrix4(R.matrixWorld))
          )
            return;
          if (b?.tv && b === last && ++age < (this._abForce ? 1 : 3) && c.position.distanceToSquared(lp) < 0.04 && c.quaternion.angleTo(lq) < 0.12)
            return;
          age = 0;
          last = b;
          lp.copy(c.position);
          lq.copy(c.quaternion);
          draw.call(R, r, sc, c);
        };
      }
      this._mirrorNow = best;
      this.reflector.visible = !!best;
      if (best) {
        best.mesh.visible = false;
        const r = this.reflector,
          cv = best.tv ? Math.abs(best.pos.clone().sub(cam).normalize().dot(best.normal)) : 0,
          tv = 0.025 + 0.5 * Math.pow(1 - cv, 2.4);
        best.tv ? r.material.uniforms.color.value.setRGB(tv, tv * 1.01, tv * 1.03) : r.material.uniforms.color.value.set(0xeef2f1); // a dark screen mirrors more the flatter you look at it
        r.geometry = best.geo;
        r.position.copy(best.pos);
        r.quaternion.copy(best.quat);
        r.updateMatrixWorld();
      }
    }
  };
