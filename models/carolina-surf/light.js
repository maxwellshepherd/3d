// How this house is lit: baked daylight and lamplight per room, balanced like a bracketed listing photo, and small corrections for single rooms and materials measured against the photos.
// New models use the engine's LayeredLight (engine/light/layers.js) instead
import * as THREE from 'three';
import { V3, clamp, D2R } from '../../engine/core/util.js';
import { shadowMap, aimShadow } from '../../engine/core/render.js';
import * as SH from './shaders.js';
import { TIMES, LOOKS } from './lighting.js';

const EXTERIOR = new Set(['EXT', 'SITE']),
  SUN_FADE = 2.2, // seconds
  SHADOW_BOX = [-14, 78, -2, 12.6, -14, 5.5],
  SHADOW = { center: [24, 3, -4.5], distance: 120, back: 45 };
const WHITE = /white|trim|^doorw|^st_door|^louv/; // painted woodwork: trim, doors, louvres
// rooms whose walls fall off more strongly away from the windows than the smoothed light maps show (measured against the photos with tools/tone.py); day only
const WALLK = {
  TH: ' { vec3 wn=inverseTransformDirection(normalize(vNormal),viewMatrix); float far=max(smoothstep(.5,.9,wn.x),.75*smoothstep(24.9,24.3,vWP.x)), E=0.; for(int i=0;i<6;i++){ vec4 P=uLP[i]; if(P.w<.5) break; vec3 l=P.xyz-vWP; float d2=dot(l,l)+.03; l/=sqrt(d2); E+=l.y*l.y*max(l.y,0.)*max(dot(wn,l),0.)/d2; } lmE=mix(lmE*mix(vec3(.93),vec3(.64,.605,.58),far)*mix(.90,1.04,smoothstep(23.8,28.5,vWP.x))+vec3(1.,.90,.77)*min(E,.8)*.62,lmE,uGlow); }',
  GT: ' { float Lo=dot(lmE,vec3(.2126,.7152,.0722)); float up=smoothstep(-.12,-.3,inverseTransformDirection(normalize(vNormal),viewMatrix).y)*(1.-uGlow); float g=mix(1.,pow(clamp(1.12/max(Lo,.03),1.,9.),mix(.74,.42,uMood)),up); lmE*=g; Lo*=g; lmE*=mix(.90*pow(clamp(Lo/1.17,.80,1.05),1.1)*vec3(1.,.995,1.),vec3(1.),uGlow); }',
  GS: ' { float Lo=dot(lmE,vec3(.2126,.7152,.0722)); lmE*=mix(.88*pow(clamp(Lo/1.05,.62,1.1),.8)*vec3(1.,1.,1.02),vec3(1.),uGlow); }',
};
const WFILL = { S3: 0.2, G8: 0.22, GS: 0.3 };
// matte woven or painted surfaces: no lamp highlights
const CLOTH =
  /quilt|curt|drape|fab|chen|linen|felt|rug|wall|ceil|pil|acc_|cl_|ruffle|shade|couch|paisley|turf|sand|blind|^ba_c_|^bd_(q|cush|streak)|^cg_sh_|^fx_t(rellis|oile)|^co_(navy|tweed|twine)|^gt_(seat|yel)/;
export const HouseLight = Base =>
  class extends Base {
    // every room is lit like a bracketed listing photo: daylight and lamps are balanced per room; rooms that open into each other share the balance of the one you stand in
    _balance(light) {
      this._light0 = light;
      this.gains = {};
      this._target = {};
      const N = {};
      for (const [a, b] of this.manifest.links) {
        (N[a] ||= new Set()).add(b);
        (N[b] ||= new Set()).add(a);
      }
      this._linked = N;
      this._open = new Set();
      const q = ['GT'];
      while (q.length) {
        const r = q.pop();
        if (this._open.has(r)) continue;
        this._open.add(r);
        q.push(...(N[r] || []));
      }
      this._open.add('STAIR').add('EL');
      this._neutral = new THREE.DataTexture(new Uint8Array([85, 85, 85, 255]), 1, 1);
      this._neutral.needsUpdate = true;
    }
    gain(room) {
      return (this.gains[room] ||= {
        D: { value: V3(1, 1, 1) },
        N: { value: V3(1, 1, 1) },
        E: { value: 1 },
        C: { value: new THREE.Vector4(0, 0, 0.5, 0) },
      });
    }
    _solveGains() {
      const K = LOOKS[this.lookName],
        p0 = K.room ? { ...this.preset.room, ...K.room(this.preset.room) } : this.preset.room,
        RL = this.preset.level || TIMES.day.level,
        L = c => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722,
        solve = (l, k = 1) => {
          const p = { ...p0, T: p0.T * k },
            d = L(l.d) + 1e-6,
            n = L(l.n) + 1e-6,
            gd = Math.min((p.T * (1 - p.lamp)) / d, (p.maxD ?? 150) * Math.min(1, d / 6e-4)),
            gn = Math.min(Math.max(p.T - gd * d, 0) / n, 40),
            wb = (c, m, g, W = p.wb) => {
              if (m < 1e-4) return V3(g, g, g);
              const q = c.map(v => Math.pow(m / (v + 1e-6), W)),
                k = m / L(c.map((v, i) => v * q[i]));
              return V3(...q.map(v => v * k * g));
            };
          return { D: wb(l.d, d, gd), N: wb(l.n, n, gn, p.wbN), ref: p.T };
        };
      for (const r in this._light0) this._target[r] = solve(this._light0[r], RL[r] ?? RL['*'] ?? 1);
      const O = [...this._open].filter(r => this._light0[r] && this.rooms[r]),
        A = O.reduce((s, r) => s + this.rooms[r].area, 0),
        m = { d: [0, 0, 0], n: [0, 0, 0] };
      for (const r of O) for (const k of 'dn') for (let i = 0; i < 3; i++) m[k][i] += (this._light0[r][k][i] * this.rooms[r].area) / A;
      this._target.open = solve(m, RL.GT ?? 1);
      if (this._target.GS) this._target.OT = this._target.GS;
      this._gainFrom = null;
    }
    _applyGains(from, k = 1) {
      if (this.u.uOver) this.u.uOver.value += ((this.preset.overcast?.[from] ?? 0.15) - this.u.uOver.value) * k;
      this.u.uSunIn.value += (this.preset.room.sunIn * (this.preset.sunRoom?.[from] ?? 1) - this.u.uSunIn.value) * k;
      for (const r in this._light0) {
        const own = this._target[r],
          t = this._open.has(r) ? this._target[this._open.has(from) && this._target[from] ? from : 'open'] : own,
          g = this.gain(r);
        g.D.value.lerp(t.D, k);
        g.N.value.lerp(t.N, k);
        g.E.value = (g.D.value.y + 1e-6) / (own.D.y + 1e-6);
        if (!isFinite(g.E.value)) g.E.value = 1;
        g.E.value = clamp(g.E.value, 0.25, 4);
        const K = this.preset.contrast || TIMES.day.contrast,
          c = K[r !== 'GT' && from !== 'GT' && this._linked[from]?.has(r) ? from : r] ?? K['*'] ?? [0.25, 0.8];
        g.C.value.lerp(new THREE.Vector4(c[0] * (LOOKS[this.lookName].contrast ?? 1), c[1], t.ref, c[2] || 0), k);
      }
    }
    _material(name, room, atlas, pair = null, grp = '') {
      if (atlas < 0 || /^(glass|mirror|screen|poolwater)$/.test(name)) pair = null;
      const own_ = atlas >= 0 && this._ranges[`${atlas}_D|${grp}`] ? grp : ''; // door groups between a dim and a bright room have a light range of their own (src/doorfix.py)
      const key = `${name}|${room}|${atlas}${pair ? '|' + pair.to + pair.axis.toArray() : ''}${own_}`;
      let m = this._matCache.get(key);
      if (m) return m;
      const d = this.manifest.materials[name],
        ext = EXTERIOR.has(room),
        T = this.tex;
      if (name === 'poolwater') return this._water(room);
      const P = {
        name,
        color: new THREE.Color().setRGB(...d.color, THREE.LinearSRGBColorSpace),
        roughness: d.roughness,
        metalness: d.metalness,
        side: d.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      };
      if (d.map) P.map = T[d.map];
      if (d.normalMap) {
        P.normalMap = T[d.normalMap];
        P.normalScale = new THREE.Vector2(d.normalScale, d.normalScale);
      }
      if (d.roughnessMap) P.roughnessMap = T[d.roughnessMap];
      if (d.emissive) {
        P.emissive = new THREE.Color().setRGB(...d.emissive, THREE.LinearSRGBColorSpace);
        P.emissiveIntensity = d.emissiveStrength;
        if (/_pokertv$|_oatlit$/.test(name)) P.emissiveMap = P.map;
      }
      if (d.alpha === 'BLEND') {
        P.transparent = true;
        P.opacity = d.opacity;
        P.depthWrite = false;
        P.forceSinglePass = true;
      }
      if (d.alpha === 'MASK') {
        P.alphaTest = 0.42;
        P.alphaToCoverage = this.q.msaa > 0;
      }
      if (name === 'extwhite') P.side = THREE.DoubleSide; // outer window stiles are hollow boxes: from indoors one looks into their open back
      m = new THREE.MeshStandardMaterial(P);
      m.shadowSide = THREE.DoubleSide;
      m.userData = { room, atlas, base: d.emissiveStrength || 0, tex: [d.map, d.normalMap, d.roughnessMap].filter(Boolean) };
      const lit = atlas >= 0,
        pale = /wall|ceil|white|trim|door|plate|shiplap|china|paint|blind|shade|_sh_/.test(name) || (!d.map && Math.min(...d.color) > 0.42);
      if (lit) m.lightMap = this.lm[atlas].D;
      const box = !ext && this.rooms[room],
        caustic = /^(plaster|oc_(deep|mid|shelf))$/.test(name),
        sand = /^(sand|oc_sand|oc_dune)$/.test(name),
        foliage = d.alpha === 'MASK' && !/_net$|_patch$/.test(name),
        glass = name === 'glass',
        soft = /^st_(hedge|plant|yel)/.test(name);
      const small = !!box && /^(bath|closet)$/.test(box.kind); // lit by lamps only: the warm cast is halved, or grey paint turns beige
      const lamp = (this.lampLevels[room] ||= { value: 1 });
      const own = {
        uN: { value: lit ? this.lm[atlas].N : null },
        uDirD: { value: (lit && this.lm[atlas].dD) || this._neutral },
        uDirN: { value: (lit && this.lm[atlas].dN) || this._neutral },
        uR: { value: new THREE.Vector2(lit ? this.lm[atlas].rD(own_ || room) : 1, lit ? this.lm[atlas].rN(room) : 1) },
        uLamp: lamp,
        uBMin: { value: V3() },
        uBMax: { value: V3() },
        uBPos: { value: V3() },
      };
      if (name === 'mirror') m.color.multiplyScalar(0.62);
      m.userData.own = own;
      const G = ext ? null : this.gain(room),
        blind = /^(blind|r14_blindw?)$/.test(name) && !ext,
        floorish = !ext && /^(lvp|ba_tile|marbletile|ba_hex)$/.test(name),
        imp =
          !ext &&
          !d.roughnessMap &&
          !d.alpha &&
          d.roughness < 0.56 &&
          /nickel|nk$|chrome|steel|_ss|_hood|satin|pewt|brass|metal|stool|_lea$|granite/.test(name);
      if (imp) m.userData.tex.push('imperfection_r');
      own.tImp = { value: T.imperfection_r };
      if (box) {
        const p = box.polygon,
          xs = p.map(q => q[0]),
          zs = p.map(q => q[1]);
        own.uBMin.value.set(Math.min(...xs), box.y, Math.min(...zs));
        own.uBMax.value.set(Math.max(...xs), box.top, Math.max(...zs));
        own.uBPos.value.copy(this.probePosition(room));
      }
      const glint = !!box && lit && (/^(r14_acr|r7_acrp|r8_tan|gt_lea|gt_(bar)?granite|r7_quartz|co_(slat|barn))/.test(name) || imp),
        wfill = !!box && lit && !floorish && !blind && name !== 'mirror' ? WFILL[room] || 0 : 0,
        lampw = glint || (room === 'TH' && /^wall/.test(name));
      const sheen = floorish || (box && lit && /^(co_honey|co_oakv|gt_table|gt_granite|gt_bargranite|r7_quartz)/.test(name)),
        W = (this.winU[room] ||= {
          A: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
          B: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
          O: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
          Q: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
          L: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
        });
      m.onBeforeCompile = s => {
        Object.assign(s.uniforms, own, {
          uWA: W.A,
          uWB: W.B,
          uWO: W.O,
          uWQ: W.Q,
          uLP: W.L,
          uWC: this.u.uWC,
          uFlat: this.u.uFlat,
          uMood: this.u.uMood,
          uGlow: this.u.uGlow,
          uD: ext ? this.u.uDOut : G.D,
          uNS: ext ? this.u.uNOut : G.N,
          uER: ext ? { value: 1 } : G.E,
          uCon: ext ? { value: new THREE.Vector4() } : G.C,
          uSeen: ext ? { value: 1 } : this.u.uSeen,
          uSunIn: ext ? this.u.uOutK : this.u.uSunIn,
          uBlind: this.u.uBlind,
          uTime: this.u.uTime,
          tWaves: this.u.tWaves,
          uSunCol: this.u.uSunCol,
          tPl: this.u.tPl,
          uPlM: this.u.uPlM,
          uPl: this.u.uPl,
        });
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWP;' + (foliage ? 'uniform float uTime;' : ''))
          .replace(
            '#include <project_vertex>',
            (foliage
              ? 'transformed.xz+=vec2(sin(uTime*1.7+transformed.x*.9+transformed.z*.7),cos(uTime*1.3+transformed.z*1.1))*.035*(1.-uv.y);\n'
              : '') + '#include <project_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz;'
          );
        let f = s.fragmentShader.replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vWP; uniform sampler2D uN; uniform vec2 uR; uniform vec3 uD,uBMin,uBMax,uBPos,uSunCol; uniform vec3 uNS; uniform sampler2D uDirD,uDirN; uniform vec4 uCon; uniform float uMood,uGlow,uLamp,uTime,uFlat,uER,uSeen,uSunIn,uBlind; uniform sampler2D tWaves;' +
            (floorish ? 'uniform sampler2D tPl; uniform mat4 uPlM; uniform vec2 uPl;' : '') +
            (sheen || wfill ? 'uniform vec4 uWA[8],uWB[8]; uniform vec3 uWO[6],uWQ[6]; uniform vec3 uWC;' : '') +
            (lampw ? 'uniform vec4 uLP[6];' : '')
        );
        if (lit) {
          let c = THREE.ShaderChunk.lights_fragment_maps;
          const cloth = CLOTH.test(name),
            spec = !ext && !cloth && name !== 'mirror' && d.roughness < 1.01;
          const dir =
            d.normalMap || spec
              ? `{ vec3 gn=normalize(nonPerturbedNormal), e0=dFdx(-vViewPosition), e1=dFdy(-vViewPosition); vec2 s0=dFdx(vLightMapUv), s1=dFdy(vLightMapUv); vec3 p1=cross(e1,gn), p0=cross(gn,e0); vec3 T=p1*s0.x+p0*s1.x, B=-(p1*s0.y+p0*s1.y); float tl=dot(T,T), bl=dot(B,B);
          if(tl>0.&&bl>0.){ T*=inversesqrt(tl); B*=inversesqrt(bl); vec3 t=vec3(dot(normal,T),dot(normal,B),dot(normal,gn)); vec3 qD=texture2D(uDirD,vLightMapUv).rgb,qN=texture2D(uDirN,vLightMapUv).rgb; vec3 w=max(vec3(.8164966*t.x+.5773503*t.z,-.4082483*t.x+.7071068*t.y+.5773503*t.z,-.4082483*t.x-.7071068*t.y+.5773503*t.z),0.); w*=w; w*=3./max(dot(w,vec3(1.)),1e-4); dw=vec2(dot(w,qD),dot(w,qN)); ${spec ? 'float a1=dot(lightMapTexel.rgb*uR.x*uD,vec3(.33)),a2=dot(texture2D(uN,vLightMapUv).rgb*uR.y*uNS*uLamp,vec3(.33)); vec3 q=(qD*a1+qN*a2)/(a1+a2+1e-5); sL=normalize(T*(.8164966*q.x-.4082483*(q.y+q.z))*1.7+B*(.7071068*(q.y-q.z))*1.7+gn*.5773503); sK=' + (/^cab|panel|frame|w_champ/.test(name) ? '.12' : /^r8_tan/.test(name) ? '.18' : /_sh_|cream/.test(name) ? '.0' : '.22') + ';' : ''} } }`
              : '';
          c = c
            .replace(
              'vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;',
              (sand ? 'lightMapTexel.rgb=mix(lightMapTexel.rgb,vec3(.40,.43,.47)/uR.x,uFlat);' : '') +
                'vec2 dw=vec2(1.);' +
                dir.replace('dw=vec2(dot(w,qD),dot(w,qN));', 'dw=clamp(vec2(dot(w,qD),dot(w,qN)),0.,3.);') +
                'vec3 lmA=lightMapTexel.rgb*uR.x*uD*dw.x, lmB=texture2D(uN,vLightMapUv).rgb*uR.y*uNS*uLamp*dw.y, lmE=lmA+lmB; float lmS=dot(lmB,vec3(.2126,.7152,.0722))/max(dot(lmE,vec3(.2126,.7152,.0722)),1e-5); ' +
                (ext
                  ? ''
                  : blind
                    ? '{ float L=max(dot(lmE,vec3(.2126,.7152,.0722)),1e-4); lmE=mix(lmE,vec3(L),.6)*1.06*pow(L,.12)/L; }'
                    : '{ ' +
                      (name === 'gt_lea' ? 'lmE*=.50;' : '') +
                      'float L=max(dot(lmE,vec3(.2126,.7152,.0722)),1e-5); lmE=mix(vec3(L),lmE,mix(' +
                      (name === 'ceil'
                        ? '.32'
                        : /wall|shiplap/.test(name)
                          ? '.16'
                          : WHITE.test(name)
                            ? '.25'
                            : floorish
                              ? '.12'
                              : name === 'gt_lea'
                                ? '.22'
                                : /^gt_chair/.test(name)
                                  ? '.10'
                                  : /^gt_(cab|slat|reveal|pine)$|^porcelain/.test(name)
                                    ? '.25'
                                    : '.75') +
                      ',.85,uGlow)); float cg=pow(clamp(L/uCon.z,.30,6.),uCon.x' +
                      (name === 'gt_table'
                        ? '+.9'
                        : name === 'gt_yel'
                          ? '+.45'
                          : name === 'gt_tile'
                            ? '+.35'
                            : /^gt_chair/.test(name)
                              ? '+.40'
                              : name === 'gt_lea'
                                ? '-.30'
                                : '') +
                      (name === 'ceil' ? '*1.5)*uCon.y' : ')') +
                      '; lmE*=cg*mix(vec3(1.),vec3(1.12,.985,.76),uGlow); L*=cg;' +
                      ' lmE*=mix(vec3(1.),vec3(1.06,.99,.89),uCon.w' +
                      (pale ? '*.35' : '') +
                      ');' +
                      (/^ceil|wall|shiplap/.test(name)
                        ? ' lmE*=1.30*pow(1.+pow(L*1.02,1.35),-1./1.35)*mix(1.,' +
                          (room === 'GT'
                            ? name === 'ceil'
                              ? 'clamp(.72*pow(max(L,.02)/1.6,.24),.62,.77)'
                              : 'clamp(.80*pow(max(L,.02)/1.6,.28),.61,.83)'
                            : 'clamp(.80*pow(max(L,.02)/1.1,.30),.62,.88)') +
                          ',uMood);' +
                          (name === 'ceil' && room !== 'GT' ? '' : WALLK[room] || '')
                        : ' lmE*=pow(1.+pow(L*.86,3.6),-1./3.6)' +
                          (/white|trim|quartz|^doorw|^st_door|^louv/.test(name) ? '*mix(1.,clamp(.70*pow(max(L,.02)/1.1,.22),.56,.76),uMood)' : '') +
                          ';') +
                      ' lmE=max(lmE,vec3(' +
                      (floorish
                        ? '.035'
                        : name === 'ceil' && room === 'GT'
                          ? '.24'
                          : name === 'gt_beam'
                            ? '.62'
                            : name === 'gt_rug'
                              ? '.18'
                              : /^gt_cab$/.test(name)
                                ? '(.70+.34*clamp(inverseTransformDirection(normalize(vNormal),viewMatrix).y,-.8,1.))'
                                : /^gt_(lea|seam)$/.test(name)
                                  ? 'mix(.05,.085,uMood)'
                                  : name === 'gt_oak'
                                    ? 'mix(.13*uCon.y,mix(.26,.42,smoothstep(.35,.7,abs(inverseTransformDirection(normalize(vNormal),viewMatrix).x))),uMood)'
                                    : name === 'gt_reveal'
                                      ? '.62'
                                      : name === 'ba_navy'
                                        ? '.42'
                                        : name === 'gt_cabin'
                                          ? '.40'
                                          : /china|dish|plate_w|porcelain/.test(name)
                                            ? '.36'
                                            : '.13*uCon.y') +
                      ')*mix(1.,' +
                      (/^gt_(cab|reveal)$/.test(name) ? '1.05' : /^gt_(lea|seam)$/.test(name) ? '4.0' : floorish ? '1.5' : '.78') +
                      ',uMood)); lmE*=mix(vec3(1.),mix(vec3(.965,1.,1.05),vec3(1.075,.99,.855),smoothstep(.20,.85,lmS)),uMood*(1.-uGlow)*' +
                      (/^gt_chair/.test(name) || (room === 'TH' && WHITE.test(name))
                        ? '.2'
                        : /white|trim|quartz|^doorw|^st_door|^louv|gt_cab|gt_slat|gt_reveal|gt_pine|porcelain/.test(name) || floorish
                          ? '.4'
                          : room === 'GT' && /^ceil|wall/.test(name)
                            ? '.3'
                            : room === 'TH' && (/^ceil|wall|shiplap/.test(name) || WHITE.test(name))
                              ? '.2'
                              : small
                                ? '.5'
                                : '1.') +
                      ');' +
                      ' }') +
                (ext
                  ? '{ vec3 wn=inverseTransformDirection(normalize(vNormal),viewMatrix); ' +
                    (/shingle/.test(name) ? 'lmE=mix(vec3(dot(lmE,vec3(.2126,.7152,.0722)))*vec3(1.10,1.,.86),lmE,.32);' : '') +
                    ' lmE*=mix(vec3(1.),vec3(1.32,1.24,1.10),smoothstep(.6,.95,-wn.x)); float bn=smoothstep(.6,.95,-wn.z)*smoothstep(-1.,1.,vWP.x)*smoothstep(37.,35.,vWP.x)*smoothstep(-10.5,-9.,vWP.z)*step(vWP.z,-8.5); lmE*=mix(vec3(1.),vec3(1.42,1.20,.94),bn); float Lx=max(dot(lmE,vec3(.2126,.7152,.0722)),1e-4), lift=pow(clamp(Lx/.17,.03,1.),-.50);' +
                    (soft ? ' lift=pow(lift,.6); lmE+=uSunCol*.055*smoothstep(-.1,.8,wn.y);' : '') +
                    ' lmE*=mix(vec3(1.),vec3(1.04,1.03,.80),clamp((lift-1.)*.9,0.,1.))*lift; ' +
                    (name === 'extwhite' ? 'lmE=max(lmE,uD*.30); ' : '') +
                    '}'
                  : '') +
                (wfill ? SH.WINDOW_FILL.replace('KW', (wfill * (name === 'ceil' ? 1.5 : 1)).toFixed(3)) : '') +
                (room === 'S3' && WHITE.test(name) ? ' lmE*=mix(vec3(1.),vec3(.78,.785,.79),(1.-uGlow)*smoothstep(.25,.6,vWP.y-uBMin.y));' : '') +
                'vec3 lightMapIrradiance = PI*uSeen*lmE; lmO=dot(lmE,vec3(.3,.6,.1));' +
                (spec
                  ? 'if(sK>0.){ PhysicalMaterial sm=material; sm.roughness=max(material.roughness,.26); reflectedLight.directSpecular+=lightMapIrradiance*sK*BRDF_GGX(sL,geometryViewDir,normal,sm); }'
                  : '') +
                (caustic
                  ? 'vec2 cq=vWP.xz+vWP.y*vec2(.83,1.13); vec3 kA=texture2D(tWaves,cq*.21+uTime*.021).xyz,kB=texture2D(tWaves,cq*.17-uTime*.017).xyz; float kk=pow(clamp(1.-abs(kA.x+kB.y-1.)*3.2,0.,1.),5.); lightMapIrradiance+=uSunCol*kk*.24;'
                  : '')
            )
            .replace('irradiance += getIBLIrradiance( geometryNormal );', '');
          c =
            'float lmO=1., occW=1.; vec3 sL=vec3(0.); float sK=0.;\n' +
            c +
            (box
              ? '\nradiance*=uER*uSeen*' +
                (d.metalness > 0.5 ? 'clamp(lmO*1.5,.45,1.)' : 'clamp(lmO*1.5,.04,1.)') +
                '*mix(' +
                (name === 'gt_table'
                  ? '.45'
                  : name === 'gt_lea'
                    ? '2.5*clamp(lmO*1.6,.12,1.)'
                    : /granite/.test(name)
                      ? '.9'
                      : sheen && !floorish
                        ? '2.'
                        : '1.') +
                ',.6,smoothstep(.35,.8,material.roughness));' +
                (/^gt_(hood|ss|ssdk)$/.test(name)
                  ? '{ vec3 bR=reflect(normalize(vWP-cameraPosition),inverseTransformDirection(normalize(vNormal),viewMatrix)); radiance*=mix(1.,mix(.55,1.9,pow(.5+.5*sin(atan(bR.z,bR.x+1e-4)*3.+.6),2.)),uMood); }'
                  : '')
              : '\nradiance*=clamp(lmO*2.2,.1,1.);') +
            (floorish ? SH.PLANAR_LOOKUP : '') +
            (sheen
              ? name === 'gt_table'
                ? SH.TABLE_SHEEN.replaceAll('TK', '(2.7*clamp(lmO*1.3,.05,1.2))')
                : floorish
                  ? SH.WINDOW_SHEEN.replace(
                      's+=B.z*(q.x-q.y)*(q.z-q.w); }',
                      's+=B.z*(q.x-q.y)*(q.z-q.w); su=.30+t*.60; sv=.4+t*1.35; q=1./(1.+exp(-clamp(1.7*vec4((u+B.x)/su,(u-B.x)/su,(v+B.y)/sv,(v-B.y)/sv),-30.,30.))); sW+=B.z*(q.x-q.y)*(q.z-q.w); }'
                    )
                      .replace(' s=0.;', ' s=0., sW=0.;')
                      .replace(
                        'min(s,1.2)*occW;',
                        room === 'GT'
                          ? '(min(s,1.2)*FURN*mix(1.,2.9*GA,uMood)+min(sW,1.2)*mix(.45,1.,FURN)*7.*GA*uMood);'
                          : 'min(s,1.2)*FURN*mix(1.,1.9*GA,uMood);'
                      )
                      .replace(
                        'float FURN=1.;',
                        'float FURN=1., GA=' +
                          (room === 'GT' ? 'mix(.30,1.,smoothstep(.06,.38,' : '(smoothstep(.10,.55,') +
                          'abs(dot(normalize(vNormal),normalize(vViewPosition)))));'
                      ) // glare never washes the boards out when they are seen at a low angle
                      .replace('/*FURN*/', room === 'GT' ? SH.FURN.replace('.94*smoothstep(-.42,.55,h)', '.72*smoothstep(-1.5,1.7,h)') : SH.FURN)
                  : /granite/.test(name)
                    ? SH.WINDOW_SHEEN.replace('uWC*min', 'uWC*.42*min')
                    : SH.WINDOW_SHEEN
              : '') +
            (room === 'SR' && /^co_(slat|barn)$/.test(name) ? SH.BULB_SHEEN : '') +
            (glint ? SH.LAMP_GLINT : '') +
            (name === 'mirror' ? '\nradiance=min(radiance,vec3(.75));' : name === 'gt_cglass' ? '\nradiance*=.22;' : '');
          f = f.replace('#include <lights_fragment_maps>', c);
        }
        f = f.replace(
          '#include <opaque_fragment>',
          'if(!(dot(outgoingLight,vec3(1.))<1e4)) outgoingLight=vec3(0.);' +
            (floorish
              ? ' { vec3 fD=reflectedLight.directDiffuse+reflectedLight.indirectDiffuse, fS=max(outgoingLight-fD-totalEmissiveRadiance,vec3(0.)); float gl=dot(fS,vec3(.2126,.7152,.0722)), al=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722)); fS*=mix(1.,clamp(al/.13,.6,1.4),.30*smoothstep(.05,.3,gl)); outgoingLight=fD+totalEmissiveRadiance+fS/(1.+gl/' +
                (room === 'GT' ? '.42' : '.55') +
                '); }      // the shine of the windows never hides the boards\n { float fl=dot(outgoingLight,vec3(.2126,.7152,.0722)); outgoingLight=mix(outgoingLight,fl*vec3(1.,.99,.975),smoothstep(.4,1.3,fl)*.75*uMood); outgoingLight/=1.+.40*max(fl-.6,0.)*uMood; }'
              : '') +
            ' { float pk=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b)), le=dot(totalEmissiveRadiance,vec3(.33)), cap=2.2+min(le*40.,58.); if(pk>cap) outgoingLight=mix(outgoingLight*cap/pk,vec3(cap),.35); }\n#include <opaque_fragment>'
        );
        if (/^(peel_n|ceil_n)$/.test(d.normalMap) || (name === 'ceil' && d.normalMap))
          f = f.replace(
            '#include <normal_fragment_maps>',
            '#include <normal_fragment_maps>\nnormal=normalize(mix(normal,nonPerturbedNormal,smoothstep(2.5,7.,length(vViewPosition))));'
          ); // plaster texture melts away with distance instead of showing its repeat
        if (name === 'glass' && room === 'GT')
          f = f
            .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb=vec3(0.);')
            .replace(
              '#include <emissivemap_fragment>',
              '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=(vec3(1.,.99,.97)*.55+vec3(1.7,1.95,2.2)*smoothstep(8.25,8.40,vWP.y)*step(.8,uBMax.x-vWP.x))*min(uWC.x*.25,1.)*smoothstep(.5,1.,uSeen)*smoothstep(1.1,.8,min(min(vWP.z-uBMin.z,uBMax.z-vWP.z),uBMax.x-vWP.x));'
            )
            .replace('uniform vec4 uCon;', 'uniform vec4 uCon; uniform vec3 uWC;'); // bright haze of daylight in the panes
        if (/granite/.test(name))
          f = f.replace(
            '#include <map_fragment>',
            THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'texture2D( map, vMapUv, -.6 )')
          ); // thin veins stay visible at low angles
        if (floorish)
          f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor*.8,.05,1.);');
        if (imp)
          f = f
            .replace(
              '#include <roughnessmap_fragment>',
              '#include <roughnessmap_fragment>\n{ vec3 wn=abs(inverseTransformDirection(normalize(vNormal),viewMatrix)); vec2 iu=(wn.y>.7?vWP.xz:wn.x>wn.z?vWP.zy:vWP.xy)*.83; vec3 im=texture2D(tImp,iu).rgb; roughnessFactor=clamp(roughnessFactor*(.88+.38*im.r)+im.b*.02+im.g*.02,.03,1.); }'
            )
            .replace('#include <common>', '#include <common>\nuniform sampler2D tImp;');
        if (name === 'plaster')
          f = f.replace(
            '#include <color_fragment>',
            '#include <color_fragment>\n{ float wd=max(-1.28-vWP.y,0.)*4.1+max(-1.04-vWP.y,0.)*.25; diffuseColor.rgb*=exp(-wd*vec3(.80,.150,.105)); }'
          );
        f = f.replace(
          '#include <lights_fragment_begin>',
          THREE.ShaderChunk.lights_fragment_begin
            .replace(
              'getDirectionalLightInfo( directionalLight, directLight );',
              'getDirectionalLightInfo( directionalLight, directLight ); directLight.color*=' +
                (soft
                  ? 'uSunIn*.62'
                  : /^r8_tan/.test(name)
                    ? '0.'
                    : !ext && /wall|shiplap|white|trim|^doorw|^louv/.test(name)
                      ? room === 'GT'
                        ? 'mix(uSunIn,1.,.92)*vec3(.72,.64,.54)'
                        : 'mix(uSunIn,1.,.92)*vec3(1.14,1.,.82)'
                      : 'uSunIn') +
                ';'
            )
            .replace(
              '( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap',
              '( directLight.visible && receiveShadow && directLight.color.g > 0. ) ? getShadow( directionalShadowMap'
            )
            .replace(/(getShadow\( directionalShadowMap[^#]*#endif\s*)RE_Direct\(/, '$1if ( directLight.color.g > 0. ) RE_Direct(')
            .replace(/\? (getShadow\( directionalShadowMap[^;]*?) : 1\.0;/, caustic ? '? mix(1.,$1,.24) : 1.0;' : '? $1 : 1.0;')
        );
        if (CLOTH.test(name) && !/wall|ceil|^acc_|sand|turf|blind/.test(name))
          f = f.replace(
            '#include <lights_physical_fragment>',
            '#include <lights_physical_fragment>\nmaterial.specularColor*=.35; material.specularColorBlended*=.35; material.specularF90=.35;'
          ); // woven surfaces have almost no gloss at grazing angles
        if (/^r7_chen/.test(name))
          f = f.replace(
            '#include <normal_fragment_maps>',
            '#include <normal_fragment_maps>\n{ float nv=clamp(dot(normal,normalize(vViewPosition)),0.,1.); diffuseColor.rgb*=' +
              (/14/.test(name)
                ? 'mix(vec3(.66,.655,.65),vec3(1.60,1.62,1.68),pow(nv,1.35))*mix(1.16,.56,smoothstep(1.6,5.,length(vViewPosition)))'
                : 'mix(vec3(.50,.46,.42),vec3(1.75,1.80,1.90),nv*nv)') +
              '; }'
          ); // brushed pile: pale when looked into, dark at grazing angles
        if (/^st_hedge14/.test(name))
          f = f.replace(
            '#include <color_fragment>',
            '#include <color_fragment>\n { float zc=vWP.z>-17.5?-13.3:-22.1; vec3 hn=normalize(vec3(0.,clamp((vWP.y-.7)/1.3,-.1,1.),(vWP.z-zc)/2.4)), sd=inverseTransformDirection(normalize(directionalLights[0].direction*(directionalLights[0].color.g+1e-5)+directionalLights[1].direction*directionalLights[1].color.g),viewMatrix); float hl=smoothstep(-.15,.75,dot(hn,sd))*smoothstep(-.2,1.6,vWP.y); diffuseColor.rgb*=mix(vec3(.50,.55,.58),vec3(1.75,1.68,1.50),hl); }'
          ); // light falls off quickly inside and down the sides of the hedge
        if (sand)
          f = f.replace(
            '#include <color_fragment>',
            '#include <color_fragment>\n{ float yd=smoothstep(39.,33.,vWP.x)*smoothstep(-31.,-27.,vWP.x); float n1=.5+.25*sin(vWP.x*1.7+2.*sin(vWP.z*1.1))+.25*sin(vWP.z*2.3+1.6*sin(vWP.x*.8)); diffuseColor.rgb*=mix(vec3(1.),mix(vec3(.74,.71,.68),vec3(.94,.92,.90),n1),yd); }'
          );
        if (blind)
          f = f
            .replace(
              '#include <color_fragment>',
              '#include <color_fragment>\ndiffuseColor.rgb*=mix(.80,1.,smoothstep(0.,.50,vBU.y))*mix(1.,.9,smoothstep(.75,1.,vBU.y))*(gl_FrontFacing?1.:.86);'
            )
            .replace('#include <common>', '#include <common>\nvarying vec2 vBU;');
        if (blind)
          s.vertexShader = s.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec2 vBU;')
            .replace('#include <project_vertex>', 'vBU=uv;\n#include <project_vertex>');
        if (blind)
          f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*uBlind*uSeen;');
        if (box)
          f = f.replace(
            '#include <envmap_physical_pars_fragment>',
            THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
              'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',
              'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix ); { vec3 iv=1./(reflectVec+vec3(1e-5)); vec3 fa=(uBMax-vWP)*iv, fb=(uBMin-vWP)*iv; vec3 ff=max(fa,fb); float fd=max(min(min(ff.x,ff.y),ff.z),.05); reflectVec=normalize(vWP+reflectVec*fd-uBPos); }'
            )
          );
        if (foliage)
          f = f.replace(
            '#include <map_fragment>',
            '#include <map_fragment>\n{ vec3 p=vWP; float q=.5+.5*sin(p.x*2.3+2.*sin(p.z*1.9+p.y*1.3))*sin(p.y*2.9+1.7*sin(p.x*1.1)); float r=.5+.5*sin(p.x*9.1+p.y*7.3)*sin(p.z*8.7-p.y*5.1); diffuseColor.rgb*=mix(' +
              (soft ? '.62,1.25' : '.36,1.32') +
              ',.65*q+.35*r); float L=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722)); diffuseColor.rgb*=clamp(pow(L/' +
              (soft ? '.15,.55),.22,1.9' : '.13,.75),.12,2.4') +
              '); }'
          );
        f = f.replace(
          '#include <clipping_planes_fragment>',
          '#if NUM_CLIPPING_PLANES > 2\nif(dot(vClipPosition,clippingPlanes[0].xyz)>clippingPlanes[0].w||(dot(vClipPosition,clippingPlanes[1].xyz)>clippingPlanes[1].w&&dot(vClipPosition,clippingPlanes[2].xyz)>clippingPlanes[2].w)) discard;\n#endif'
        ); // see setCutaway
        if (pair) {
          const o =
            pair.to === 'EXT' || !this.rooms[pair.to]
              ? { D: this.u.uDOut, N: this.u.uNOut, E: { value: 1 }, C: { value: new THREE.Vector4() } }
              : this.gain(pair.to);
          Object.assign(s.uniforms, {
            uAx: { value: pair.axis },
            uD2: o.D,
            uNS2: o.N,
            uER2: o.E,
            uCon2: o.C,
            uLamp2: (this.lampLevels[pair.to] ||= { value: 1 }),
          });
          s.vertexShader = s.vertexShader
            .replace('#include <common>', '#include <common>\nuniform vec3 uAx; varying float vSd;')
            .replace('#include <project_vertex>', 'vSd=smoothstep(-.35,.35,dot(normal,uAx));\n#include <project_vertex>');
          const i = f.indexOf('void main()');
          f =
            f.slice(0, i) +
            'uniform vec3 uD2,uNS2; uniform float uER2,uLamp2; uniform vec4 uCon2; varying float vSd;\n' +
            f.slice(i).replace(/\b(uD|uNS|uER|uLamp|uCon)\b/g, 'mix($1,$12,vSd)');
        }
        s.fragmentShader = f;
      };
      m.customProgramCacheKey = () =>
        `cs${room === 'TH' && WHITE.test(name) ? 'T' : ''}${small ? 'b' : ''}${name === 'ba_navy' ? 'n' : ''}${pair ? 'P' : ''}${+/^gt_(hood|ss|ssdk)$/.test(name)}${/^gt_chair/.test(name) ? 1 : name === 'gt_yel' ? 2 : name === 'gt_tile' ? 4 : name === 'gt_oak' ? 5 : /quartz/.test(name) ? 3 : 0}${+floorish}${+sheen}${+lit}${+!!box}${+caustic}${+foliage}${+soft}${+sand}${+ext}${+blind}${+imp}${+(lit && !ext && !CLOTH.test(name))}${+!!d.normalMap}${+(name === 'ceil')}${+(CLOTH.test(name) && !/wall|ceil|^acc_|sand|turf|blind/.test(name))}${+(name === 'mirror')}${+/wall|shiplap/.test(name)}${+pale}${+WHITE.test(name)}${+/^r7_chen/.test(name)}${+/^r7_chen14/.test(name)}${+(name === 'gt_table')}${+/^st_hedge14/.test(name)}${+(room === 'SR' && /^co_(slat|barn)$/.test(name))}${/^ceil|wall|shiplap/.test(name) && WALLK[room] ? room : ''}${+(d.metalness > 0.5)}${+/^cab|panel|frame|w_champ/.test(name)}${+/^r8_tan/.test(name)}${+/_sh_|cream/.test(name)}${+/shingle/.test(name)}${+/^ceil|wall|shiplap/.test(name)}${+glint}${+lampw}w${wfill}${+(/^(peel_n|ceil_n)$/.test(d.normalMap) || (name === 'ceil' && !!d.normalMap))}${+(name === 'glass' && room === 'GT')}${+/^gt_cab$/.test(name)}${+/china|dish|plate_w|porcelain/.test(name)}${name === 'gt_lea' ? 1 : name === 'gt_seam' ? 2 : 0}${name === 'extwhite' ? 9 : name === 'gt_cabin' ? 7 : name === 'gt_cglass' ? 8 : name === 'gt_reveal' ? 1 : name === 'gt_beam' ? 2 : name === 'gt_rug' ? 3 : /^gt_(slat|pine)$/.test(name) ? 4 : name === 'ceil' && room === 'GT' ? 5 : 0}${+/granite/.test(name)}${+(room === 'GT' && floorish)}${+(room === 'S3' && WHITE.test(name))}`;
      this._matCache.set(key, m);
      return m;
    }
    _water(room) {
      return new THREE.ShaderMaterial({
        name: 'poolwater',
        uniforms: { ...this.u, uTint: { value: V3(0.3, 0.62, 0.66) }, uJets: { value: 0 } },
        vertexShader: SH.POOL_VS,
        fragmentShader: SH.POOL_FS,
        transparent: true,
        depthWrite: false,
      });
    }
    /** glass panes of each room, joined into at most 8 bright panels, for the sheen on floors and polished tops */
    _windows() {
      const by = {},
        blinds = [];
      for (const i of this.list()) if (i.category === 'blind') blinds.push(i.box);
      for (const i of this.list())
        if (i.category === 'glass' && this.rooms[i.room] && !i.box.isEmpty()) {
          const s = i.box.getSize(V3()),
            c = i.box.getCenter(V3()),
            z = s.x > s.z;
          if (Math.min(s.x, s.z) > 0.06 || s.y < 0.2) continue;
          const b = i.box.clone().expandByScalar(0.2),
            dim = blinds.some(q => q.intersectsBox(b)) ? 0.4 : 1;
          const R = this.rooms[i.room],
            list = (by[this._open.has(i.room) ? 'open' + R.floor : i.room] ||= []),
            p = z ? c.z : c.x,
            u = z ? c.x : c.z,
            h = Math.max(s.x, s.z) / 2,
            o = list.find(
              o =>
                o.z === z &&
                Math.abs(o.p - p) < 0.12 &&
                Math.abs(o.y0 - i.box.min.y) < 0.2 &&
                Math.abs(o.y1 - i.box.max.y) < 0.2 &&
                u - h < o.b + 0.5 &&
                u + h > o.a - 0.5
            );
          if (o) {
            o.a = Math.min(o.a, u - h);
            o.b = Math.max(o.b, u + h);
            o.w += 2 * h * dim;
          } else list.push({ z, p, room: i.room, a: u - h, b: u + h, y0: i.box.min.y, y1: i.box.max.y, w: 2 * h * dim });
        }
      for (const r in this.winU) {
        const L = (by[this._open.has(r) && this.rooms[r] ? 'open' + this.rooms[r].floor : r] || [])
            .sort((p, q) => q.w * (q.y1 - q.y0) - p.w * (p.y1 - p.y0))
            .slice(0, 8),
          U = this.winU[r],
          big = [...this.list()]
            .filter(i => i.room === r && i.category === 'furniture' && !i.box.isEmpty())
            .map(i => ({ b: i.box, s: i.box.getSize(V3()) }))
            .filter(q => q.s.x * q.s.z > 0.45 && q.s.y > 0.3)
            .filter(q => !(q.s.x < 0.8 && q.s.z < 0.8 && q.s.y > 1.2))
            .sort((p, q) => q.s.x * q.s.z * q.s.y - p.s.x * p.s.z * p.s.y)
            .slice(0, 6);
        big.forEach((q, k) => {
          U.O.value[k].copy(q.b.min);
          U.Q.value[k].copy(q.b.max);
          if (r === 'FR') U.O.value[k].y += 0.12;
        });
        [...this.list()]
          .filter(i => i.room === r && /_can_|sputnik/.test(i.name) && !i.box.isEmpty())
          .slice(0, 6)
          .forEach((i, k) => {
            const c = i.box.getCenter(V3());
            U.L.value[k].set(c.x, c.y - 0.02, c.z, 1);
          });
        L.forEach((o, k) => {
          U.A.value[k].set(o.p, o.z ? 1 : 0, (o.a + o.b) / 2, (o.y0 + o.y1) / 2);
          U.B.value[k].set((o.b - o.a) / 2, (o.y1 - o.y0) / 2, (o.w / (o.b - o.a)) * ({ FR: 3.7, GS: 2.6, GT: 1.5, G8: 1.5 }[o.room] || 1), 0);
        });
      }
    }
    /** soft warm pools on the flat ceilings round the recessed lights */
    _halos() {
      const by = {};
      for (const i of this.list()) {
        if (!/_can_/.test(i.name) || i.halo || !this.rooms[i.room] || /^(GT|T\d)/.test(i.room) || i.box.isEmpty()) continue;
        i.halo = 1;
        (by[i.room] ||= []).push(i.box);
      }
      if (!this._gtHalo && this.rooms.GT) {
        this._gtHalo = 1;
        const zr = -4.572,
          t = 2 / 3,
          L = [];
        for (const l of this.manifest.lights)
          if (l.room === 'GT' && l.position[1] < 10) {
            const [x, , z] = l.position;
            L.push({ p: V3(x, 11.866 - t * Math.abs(z - zr), z), n: V3(0, -1, z > zr ? -t : t).normalize() });
          }
        if (L.length) by.GT = L;
      } // the great room ceiling slopes 2 in 3 from a ridge along the middle
      for (const [room, L] of Object.entries(by)) {
        const R = 0.62,
          P = [],
          U = [],
          I = [];
        if (room !== 'GT')
          for (const b of L) {
            const x = (b.min.x + b.max.x) / 2,
              z = (b.min.z + b.max.z) / 2,
              y = b.max.y - 0.006,
              k = P.length / 3;
            P.push(x - R, y, z - R, x + R, y, z - R, x + R, y, z + R, x - R, y, z + R);
            U.push(-1, -1, 1, -1, 1, 1, -1, 1);
            I.push(k, k + 1, k + 2, k, k + 2, k + 3);
          }
        if (room === 'GT')
          for (const b of L) {
            const n = b.n,
              u = V3(1, 0, 0).addScaledVector(n, -n.x).normalize(),
              v = u.clone().cross(n),
              q = 0.85,
              k = P.length / 3;
            for (const [a, c] of [
              [-1, -1],
              [1, -1],
              [1, 1],
              [-1, 1],
            ]) {
              const p = b.p
                .clone()
                .addScaledVector(n, 0.008)
                .addScaledVector(u, a * q)
                .addScaledVector(v, c * q);
              P.push(p.x, p.y, p.z);
              U.push(a, c);
            }
            I.push(k, k + 1, k + 2, k, k + 2, k + 3);
          }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
        g.setIndex(I);
        const m = new THREE.Mesh(
          g,
          new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            uniforms: { uL: (this.lampLevels[room] ||= { value: 1 }), uK: this.u.uHalo, uSeen: this.u.uSeen },
            vertexShader: 'varying vec2 p; void main(){ p=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
            fragmentShader:
              'varying vec2 p; uniform float uL,uK,uSeen; void main(){ float r=length(p), a=max(exp(-r*r*7.)-exp(-7.),0.)*.55+max(exp(-r*r*48.)-exp(-48.),0.)*.8; gl_FragColor=vec4(vec3(1.,.80,.55)*a*uL*uK*uSeen' +
              (room === 'TH' ? '*2.4' : '') +
              ',1.); }',
          })
        );
        m.name = room + ':halo';
        m.renderOrder = 4;
        m.castShadow = m.receiveShadow = false;
        m.raycast = () => {};
        this._group(room).add(m);
      }
    }
    _applyLamps() {
      for (const m of this._matCache.values())
        if (m.userData.base) {
          const l = this.lampLevels[m.userData.room]?.value ?? 1;
          m.emissiveIntensity = /_pokertv$/.test(m.name) ? 0.55 : m.userData.base * 0.5 * (0.02 + 0.98 * l);
        }
    }
    /** dim or switch the lamps of one room (0..1); affects baked light and visible bulbs */
    setRoomLights(room, level) {
      (this.lampLevels[room] ||= { value: 1 }).value = level;
      this._applyLamps();
      this._probesStale?.add(room);
      this.dispatchEvent({ type: 'lights', room, level });
    }
    toggleRoomLights(room = this.room) {
      if (room) this.setRoomLights(room, this.lampLevels[room]?.value > 0.5 ? 0 : 1);
    }
    /** by day a window seen from outside is a dark mirror, from inside it is clear */
    _tintGlass(k) {
      this._paneK = k;
      for (const m of this._matCache.values())
        if (/(^|[^a-z])glass$/.test(m.name)) {
          const o = (m.userData.clear ||= { o: m.opacity, c: m.color.clone() });
          m.opacity = o.o + (0.66 - o.o) * k;
          m.color.copy(o.c).lerp(new THREE.Color(0.045, 0.06, 0.066), k);
        }
    }
    _light(dt) {
      const p = this.preset,
        room = this.room,
        inside = !!room && this.mode !== 'orbit';
      const pk = inside || !p.pane ? 0 : Math.min(1, p.pane[1] / 4);
      if (this._paneK !== pk) {
        const o = this._paneK,
          n = o === undefined || this._snapExp ? pk : o + (pk - o) * (1 - Math.exp(-dt * 2.2));
        this._tintGlass(Math.abs(n - pk) < 0.01 ? pk : n);
      }
      if (p.sunAt && !this._sunFixed && this._sunIn !== (inside ? (p.sunAt[room] ? room : 'in') : 'out')) {
        const to = inside ? (p.sunAt[room] ? room : 'in') : 'out';
        if (this._sunTo(...p.sunAt[to], (inside && p.sunIndoors) || p.sun, !this._snapExp && this._sunIn !== undefined && this.mode !== 'orbit'))
          this._sunIn = to;
      }
      if (this._sunK < 1) {
        this._sunK = this._snapExp ? 1 : Math.min(1, this._sunK + dt / SUN_FADE);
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
      let e = inside ? p.exp[0] : p.exp[1] + ((p.exp[2] ?? p.exp[1]) - p.exp[1]) * clamp((8 - this.camera.position.x) / 14, 0, 1);
      if (this.mode === 'orbit' && this.cutaway != null) e = p.exp[1] * 0.6 + p.exp[0] * 0.4;
      if (!inside && this.mode !== 'orbit') e *= 1 + (p.cover ?? 0) * this._cover();
      e *= this.exposureBias;
      this.exposure = this._snapExp ? e : this.exposure + (e - this.exposure) * (1 - Math.exp(-dt * 2.2));
      const k = this._snapExp ? 1 : 1 - Math.exp(-dt * 2.2),
        seen = inside ? 1 : this.mode === 'orbit' && this.cutaway != null ? 1 : p.room.seen;
      this.u.uSeen.value += (seen - this.u.uSeen.value) * k;
      this._gainRoom = room;
      {
        const D = this.u.uDOut.value,
          S = p.shade || p.dOut,
          f = inside ? 0 : clamp((8 - this.camera.position.x) / 14, 0, 1);
        D.set(
          ...[0, 1, 2].map(i => {
            const t = (p.dOut[i] + (S[i] - p.dOut[i]) * f) * (inside ? (p.view ?? 1) * (LOOKS[this.lookName].view ?? 1) : 1),
              a = D.getComponent(i);
            return a + (t - a) * k;
          })
        );
      }
      this.u.uOutK.value +=
        ((inside ? (p.view ?? 1) * (LOOKS[this.lookName].view ?? 1) : 1 + (p.street ?? 0) * clamp((8 - this.camera.position.x) / 14, 0, 1)) -
          this.u.uOutK.value) *
        k;
      this.u.uSat.value += ((inside ? 1.05 : 1.08) - this.u.uSat.value) * k;
      this._applyGains(room, k);
      this._snapExp = false;
      this.renderer.toneMappingExposure = this.exposure;
    }
    /** how far the camera stands under a low deck or porch roof, 0..1 (the eye adapts to the shade there) */
    _cover() {
      const c = this.camera.position,
        at = (this._coverAt ||= V3(1e9, 0, 0));
      if (!this.collider) return 0;
      if (c.distanceToSquared(at) < 0.04) return this._coverN;
      at.copy(c);
      const T = this.collider.geometry.boundsTree,
        R = (this._coverRay ||= new THREE.Ray(V3(), V3(0, 1, 0)));
      let n = 0;
      for (const [x, z] of [
        [0, 0],
        [0.9, 0],
        [-0.9, 0],
        [0, 0.9],
        [0, -0.9],
      ]) {
        R.origin.set(c.x + x, c.y, c.z + z);
        if (T.raycastFirst(R, THREE.DoubleSide, 0, 2.1)) n++;
      }
      return (this._coverN = n / 5);
    }
    // the light balance eases from room to room; a reflection capture must not make it jump
    _saveGains() {
      return {
        o: this.u.uOver.value,
        s: this.u.uSunIn.value,
        g: Object.values(this.gains).map(g => [g, g.D.value.clone(), g.N.value.clone(), g.E.value, g.C.value.clone()]),
      };
    }
    _restoreGains(G) {
      this.u.uOver.value = G.o;
      this.u.uSunIn.value = G.s;
      for (const [g, D, N, E, C] of G.g) {
        g.D.value.copy(D);
        g.N.value.copy(N);
        g.E.value = E;
        g.C.value.copy(C);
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
    /** move the live sun: compass-style azimuth in house axes (0 = north side, 90 = ocean) and elevation, in degrees. Bounced light stays as baked. Pass nothing to return to the preset's own sun. */
    setSun(azimuth, elevation) {
      this._sunFixed = azimuth !== undefined;
      if (this._sunFixed) this._sunTo(azimuth, elevation);
      else this._sunIn = undefined;
    }
    /** 'sunrise' | 'day' | 'sunset' | 'night' (or a custom object shaped like TIMES.day) */
    /** 'classic': evenly lit like the listing photos. 'natural': as the eye sees it, with fuller shadows, warm lamps against cool daylight and film-like colour. Everything else stays the same. */
    setLook(name) {
      const L = LOOKS[name];
      if (!L) throw new Error('unknown look ' + name);
      this.lookName = name;
      this.u.uFilm.value = L.film;
      this.u.uMood.value = L.mood;
      this._solveGains();
      this._snapExp = true;
      this._requestProbes(true);
      this.dispatchEvent({ type: 'look', look: name });
    }
    setTime(t, instant) {
      if (this.flame && !this._fireSet) this.flame.visible = t !== 'day';
      if (t === 'dusk') t = 'sunset';
      /* its old name */ const p = typeof t === 'string' ? TIMES[t] : t;
      if (!p) throw new Error('unknown time ' + t);
      this.time = typeof t === 'string' ? t : 'custom';
      this.preset = p;
      const u = this.u;
      [u.uDay.value, u.uDusk.value, u.uNight.value] = p.sky;
      u.uRise.value = p.rise ?? 0;
      this._sunIn = undefined;
      u.uWC.value.set(...(p.pane || [0, 0, 0]));
      u.uDOut.value.fromArray(p.dOut);
      u.uNOut.value.setScalar(p.nOut);
      u.uSunIn.value = p.room.sunIn;
      u.uBlind.value = p.room.blind;
      u.uGlow.value = p.glow ?? 0;
      this._solveGains();
      this._applyGains(this.room);
      u.uHaze.value.fromArray(p.haze);
      u.uSunCol.value.fromArray(p.sun).multiplyScalar(p.sunI);
      u.uAmb.value.fromArray(p.amb);
      for (const l of this._suns) l.color.setRGB(...p.sun);
      this._sunK = 1;
      this._sunMix();
      this.scene.fog.color.setRGB(...p.haze);
      this.scene.fog.density = p.fog;
      this._cardMat.forEach(m => m.emissive.setRGB(...(p.card || [0, 0, 0])));
      this._applyLamps();
      this._shadowDirty = 1;
      this._requestProbes(true);
      this.dispatchEvent({ type: 'timechange', time: this.time });
    }
    _aimSun(l) {
      aimShadow(l, SHADOW_BOX, l.userData.dir, SHADOW);
    }
  };
