// Ocean, dunes, distant cottages and treeline around the house, the two suns and the pool's reflections
import * as THREE from 'three';
import { V3, clamp } from '../../engine/core/util.js';
import { shadowMap } from '../../engine/core/render.js';
import * as SH from './shaders.js';

export const Scenery = Base =>
  class extends Base {
    // ------------------------------------------------------------------ environment
    _environment() {
      const S = this.scene,
        u = this.u;
      const sz = Math.min(this.q.shadow, this.renderer.capabilities.maxTextureSize);
      // two suns, of which one shines: when the sun's place changes (indoors / outdoors) the other one is set up there and they cross-fade, so shadows never jump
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
        S.add(l, l.target);
        this._aimSun(l);
        return l;
      });
      this._sunK = 1;
      this.sun = this._suns[0];
      this._suns[1].intensity = 0;
      this.dome = new THREE.Mesh(
        new THREE.SphereGeometry(1, 48, 32),
        new THREE.ShaderMaterial({
          uniforms: u,
          vertexShader: SH.DOME_VS,
          fragmentShader: SH.DOME_FS,
          side: THREE.BackSide,
          depthWrite: false,
          depthTest: true,
        })
      );
      this.dome.frustumCulled = false;
      this.dome.renderOrder = -10;
      S.add(this.dome);
      this.outdoor = new THREE.Group();
      this.outdoor.name = 'outdoor';
      S.add(this.outdoor);
      // ocean: grid that is dense at the beach
      const nx = 230,
        nz = 220,
        P = new Float32Array((nx + 1) * (nz + 1) * 3),
        I = [];
      for (let j = 0; j <= nz; j++)
        for (let i = 0; i <= nx; i++) {
          const t = i / nx,
            s = (j / nz) * 2 - 1,
            k = (j * (nx + 1) + i) * 3;
          P[k] = 105 + 170 * t + 3600 * Math.pow(Math.max(0, t - 0.55) / 0.45, 4);
          P[k + 1] = -2.62;
          P[k + 2] = Math.sign(s) * (170 * Math.abs(s) + 3400 * Math.pow(Math.abs(s), 5));
        }
      for (let j = 0; j < nz; j++)
        for (let i = 0; i < nx; i++) {
          const a = j * (nx + 1) + i;
          I.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
        }
      const og = new THREE.BufferGeometry();
      og.setAttribute('position', new THREE.BufferAttribute(P, 3));
      og.setIndex(I);
      this.ocean = new THREE.Mesh(
        og,
        new THREE.ShaderMaterial({ uniforms: u, vertexShader: SH.OCEAN_VS, fragmentShader: SH.OCEAN_FS, transparent: true, side: THREE.DoubleSide })
      );
      this.ocean.frustumCulled = false;
      this.ocean.renderOrder = 1;
      this.ocean.name = 'ocean';
      this.outdoor.add(this.ocean);
      // land beyond the modelled lot
      const far = new THREE.MeshStandardMaterial({ color: 0x8d8b62, roughness: 1 }),
        bch = new THREE.MeshStandardMaterial({ color: 0xc6b48f, roughness: 1 });
      const pl = (x0, x1, z0, z1, y, m) => {
        const q = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), m);
        q.rotation.x = -Math.PI / 2;
        q.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
        this.outdoor.add(q);
      };
      pl(-2600, -90.6, -3000, 3000, -2.645, new THREE.MeshStandardMaterial({ color: 0x6f7350, roughness: 1 }));
      this._treeline();
      for (const s of [-1, 1]) {
        pl(-91, 62, s > 0 ? 127.5 : -3000, s > 0 ? 3000 : -127.5, -1.2, far);
        pl(62, 114, s > 0 ? 127.5 : -3000, s > 0 ? 3000 : -127.5, -1.55, bch);
      }
      // dune ridge, beach and scattered cottages up and down the coast
      {
        const h = (x, z) => {
          const s = Math.sin,
            r = 3.1 + 1.3 * s(z * 0.031 + 1) + 0.9 * s(z * 0.083 + x * 0.05) + 0.45 * s(z * 0.21 + x * 0.17),
            a = Math.exp(-Math.pow((x - 66 - 5 * s(z * 0.017)) / 11, 2));
          return (
            -1.75 +
            (3.0 * a * r) / 3.1 +
            0.3 * a * (s(x * 0.9 + z * 0.7) + s(z * 1.3 - x * 0.6)) +
            0.4 * Math.exp(-Math.pow((x - 38) / 16, 2)) -
            clamp((x - 80) / 24, 0, 1) * 0.5
          );
        };
        const c0 = new THREE.Color(0xd2b88e),
          c1 = new THREE.Color(0x7d8250),
          c2 = new THREE.Color(0x9a8f63),
          t = new THREE.Color();
        for (const s of [-1, 1]) {
          const nx = 70,
            nz = 150,
            P = [],
            C = [],
            I = [];
          for (let j = 0; j <= nz; j++)
            for (let i = 0; i <= nx; i++) {
              const x = 20 + i * 1.2,
                z = s * (127 + 9 * j * (0.35 + (0.65 * j) / nz));
              P.push(x, h(x, z), z);
              const n = 0.5 + 0.5 * Math.sin(x * 0.7 + 3 * Math.sin(z * 0.13)) * Math.sin(z * 0.37 + 2 * Math.sin(x * 0.21)),
                g = clamp((1 - Math.abs(x - 62) / 17) * 1.5, 0, 1) * (0.35 + 0.65 * n);
              t.copy(c0).lerp(n > 0.5 ? c1 : c2, g);
              C.push(t.r, t.g, t.b);
            }
          for (let j = 0; j < nz; j++)
            for (let i = 0; i < nx; i++) {
              const a = j * (nx + 1) + i,
                b = a + nx + 1;
              s > 0 ? I.push(a, b, a + 1, a + 1, b, b + 1) : I.push(a, a + 1, b, a + 1, b + 1, b);
            }
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
          g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
          g.setIndex(I);
          g.computeVertexNormals();
          this.outdoor.add(new THREE.Mesh(g, (this._duneMat ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }))));
        }
        const N = 44,
          wall = new THREE.InstancedMesh(
            new THREE.BoxGeometry(1, 1, 1),
            (this._cotMat = new THREE.MeshStandardMaterial({ roughness: 0.8, map: this._cottageTexture() })),
            N
          ),
          rg = new THREE.CylinderGeometry(0, 0.7072, 1, 4, 1);
        rg.rotateY(Math.PI / 4);
        const roof = new THREE.InstancedMesh(rg, (this._cotRoof = new THREE.MeshStandardMaterial({ color: 0x5e5c5b, roughness: 0.95 })), N);
        const M = new THREE.Matrix4(),
          q = new THREE.Quaternion(),
          pal = [0xe9e6de, 0xd9d6cd, 0xb7a58c, 0xa39d94, 0xd9c7a8, 0xa9836a];
        let rs = 7;
        const R = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
        for (let i = 0; i < N; i++) {
          const s = i % 2 ? 1 : -1,
            z = s * (150 + (i >> 1) * 31 + R() * 10),
            w = 12 + R() * 7,
            d = 10 + R() * 5,
            hh = 8.5 + R() * 4.5,
            x = 26 + R() * 12;
          wall.setMatrixAt(i, M.compose(V3(x, hh / 2 - 1.6, z), q, V3(w, hh, d)));
          wall.setColorAt(i, t.setHex(pal[(R() * 6) | 0]));
          roof.setMatrixAt(i, M.compose(V3(x, hh + 0.1, z), q, V3(w + 1.6, 3.6, d + 1.6)));
        }
        wall.frustumCulled = roof.frustumCulled = false;
        this.outdoor.add(wall, roof);
      }
      this._farMats = [far, bch, this._duneMat, this._cotMat, this._cotRoof];
      this._cardMat = [0, 1].map(b => new THREE.MeshStandardMaterial({ color: b ? 0x55585a : 0x0b0d0f, roughness: 0.04, side: THREE.DoubleSide }));
      this._farMats.push(...this._cardMat);
      S.fog = new THREE.FogExp2(0xffffff, 0.001);
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
    }
    /** pines and houses of the town behind the street, as three hazy ridges */
    _treeline() {
      const P = [],
        C = [],
        I = [],
        c = new THREE.Color(),
        s = Math.sin;
      for (const [x, y, amp, col, k] of [
        [-175, 5.2, 2.6, 0x4c5840, 1.0],
        [-330, 9.5, 3.6, 0x66735f, 2.3],
        [-620, 17, 5, 0x86948a, 4.1],
      ]) {
        const n = 520,
          L = 700 - x * 2.4,
          b = P.length / 3;
        for (let i = 0; i <= n; i++) {
          const z = ((i / n) * 2 - 1) * L,
            q = z / (-x / 175),
            h =
              y +
              amp *
                (0.55 * s(q * 0.021 + k) +
                  0.35 * s(q * 0.067 + 2 * k) +
                  0.3 * s(q * 0.19 + 3 * k + s(q * 0.05)) +
                  0.22 * s(q * 0.53 + k) +
                  0.16 * s(q * 1.31 + 5 * k));
          P.push(x, -4, z, x, h - 2.6, z);
          c.setHex(col);
          C.push(c.r * 0.8, c.g * 0.8, c.b * 0.8, c.r, c.g, c.b);
          if (i < n) {
            const a = b + i * 2;
            I.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.setIndex(I);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
      m.name = 'treeline';
      this.outdoor.add(m);
    }
    // siding, corner boards and three storeys of trimmed windows for the distant cottages
    _cottageTexture() {
      const c = document.createElement('canvas');
      c.width = c.height = 512;
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, 512, 512);
      g.fillStyle = 'rgba(0,0,0,.13)';
      for (let y = 0; y < 512; y += 9) g.fillRect(0, y, 512, 2);
      g.fillStyle = '#fafafa';
      g.fillRect(0, 0, 14, 512);
      g.fillRect(498, 0, 14, 512);
      for (const y of [0, 168, 338]) g.fillRect(0, y, 512, 10);
      for (let r = 0; r < 3; r++)
        for (let i = 0; i < 4; i++) {
          const big = r < 2 && (i === 1 || i === 2),
            w = big ? 84 : 48,
            h = big ? 104 : 78,
            x = 64 + i * 128 - w / 2,
            y = 34 + r * 170;
          g.fillStyle = '#fbfbfa';
          g.fillRect(x - 8, y - 8, w + 16, h + 16);
          const l = g.createLinearGradient(0, y, 0, y + h);
          l.addColorStop(0, '#5f7482');
          l.addColorStop(1, '#1f292f');
          g.fillStyle = l;
          g.fillRect(x, y, w, h);
          g.fillStyle = '#f4f4f2';
          g.fillRect(x + w / 2 - 2, y, 4, h);
          g.fillRect(x, y + h / 2 - 2, w, 4);
          if (big) {
            g.fillRect(x - 14, y + h + 2, w + 28, 5);
            g.fillRect(x - 14, y + h - 30, w + 28, 4);
            for (let k = 0; k <= 12; k++) g.fillRect(x - 14 + (k * (w + 26)) / 12, y + h - 30, 2, 34);
          }
        }
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    }
    _flame(m) {
      m.visible = false;
      m.geometry.computeBoundingBox();
      const b = m.geometry.boundingBox,
        w = b.max.x - b.min.x;
      this.flame = new THREE.Mesh(
        new THREE.PlaneGeometry(w, 0.3),
        new THREE.ShaderMaterial({
          uniforms: { ...this.u, uOn: { value: 1 } },
          vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
          fragmentShader: SH.FLAME_FS,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );
      this.flame.position.set((b.min.x + b.max.x) / 2, b.min.y + 0.15, b.min.z - 0.02);
      this.flame.rotation.y = Math.PI;
      this.flame.name = 'flame';
      this.flame.visible = this.time !== 'day';
      m.parent.add(this.flame);
    }
    // static reflection of the house for the pool surface
    *_poolSlices() {
      if (this.q.probe < 256 || !this.groups.EXT) return;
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
    get _waters() {
      return (this._waterList ||= (() => {
        const a = [];
        this.root.traverse(o => o.material?.name === 'poolwater' && a.push(o));
        return a;
      })());
    }
  };
