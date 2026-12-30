import * as THREE from 'three';
import { V3 } from '../core/util.js';
import { GLASS_VS, GLASS_FS } from '../shaders/glass.js';
import { surfaceOf, TRAITS } from './surfaces.js';
import { roomLight, ROOM_VERTEX } from './rooms.js';
import { swap, sameText } from '../core/shader.js';
import { unknown } from '../core/settings.js';

/** GLSL of the uneven colour of lawns and undergrowth. tone: second colour, more: further factors */
const NOISE =
  'float sh2(vec2 p){ vec3 k=fract(vec3(p.xyx)*.1031); k+=dot(k,k.yzx+33.33); return fract((k.x+k.y)*k.z); } float sn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(sh2(i),sh2(i+vec2(1,0)),f.x),mix(sh2(i+vec2(0,1)),sh2(i+1.),f.x),f.y); }';
const hash = s => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

/**
 * Surfaces lit by three baked layers (open sky, bounced sun, lamps), per state, plus the live sun with shadows, reflections and fires.
 * What kind of surface a material is comes from the model: model.surface(name, record, instance, class of the light map) returns traits, see surfaces.js.
 */
export const LayeredLight = Base =>
  class extends Base {
    _material(name, state, atlas, inst = null, room = null) {
      const D = this.M.mats[name],
        A = atlas >= 0 ? this.M.atlases[atlas] : null,
        S = (this.model.surface || surfaceOf)(name, D, inst, A?.cls),
        key = [
          name,
          state,
          atlas,
          inst ? (inst.tuft ? 'T' : 'I') + inst.h.toFixed(2) + (inst.tuft || S.sink?.includes('uFar') ? inst.far : '') : '',
          room || '',
        ].join('|');
      let m = this.mats.get(key);
      if (m) return m;
      unknown(`surface("${name}")`, S, TRAITS);
      const u = this.u;
      if (D.glass) {
        m = new THREE.ShaderMaterial({
          name,
          uniforms: u,
          vertexShader: GLASS_VS,
          fragmentShader: GLASS_FS({ ...this.model.glass, rooms: !!this.rooms }),
          transparent: true,
          depthWrite: false,
          premultipliedAlpha: true,
          side: THREE.DoubleSide,
          forceSinglePass: true,
        });
        this.mats.set(key, m);
        return m;
      }
      const P = {
          name,
          color: new THREE.Color().setRGB(...D.color, THREE.LinearSRGBColorSpace),
          roughness: D.rough,
          metalness: D.metal,
          side: D.ds ? THREE.DoubleSide : THREE.FrontSide,
        },
        T = this.tex;
      if (D.map) P.map = T[D.map];
      if (D.nrm) {
        P.normalMap = T[D.nrm];
        P.normalScale = new THREE.Vector2(D.ns, -D.ns);
      }
      if (D.rtex) P.roughnessMap = T[D.rtex];
      if (D.emis) P.emissive = new THREE.Color().setRGB(...D.emis, THREE.LinearSRGBColorSpace);
      if (D.kind === 'screen' && D.map) P.emissiveMap = P.map;
      if (D.alpha === 'BLEND') {
        P.transparent = true;
        P.opacity = D.op;
        P.depthWrite = false;
        P.forceSinglePass = true;
      }
      if (D.alpha === 'MASK') {
        P.alphaTest = 0.4;
        P.alphaToCoverage = true;
      }
      const cable = !!S.cable,
        mesh = !!S.mesh;
      if (cable) {
        P.transparent = true;
        P.depthWrite = true;
      }
      m = new THREE.MeshStandardMaterial(P);
      m.shadowSide = THREE.DoubleSide;
      m.userData = { D, state, atlas, room, inst: !!inst, traits: S };
      m.envMap = this._env0;
      const { cloth, veg, sod, body } = S,
        vary = S.vary || '',
        tr = S.through || '1.',
        foliage = !!inst && D.alpha === 'MASK',
        matte = D.rough >= 0.84 && D.metal < 0.3,
        metal = D.metal > 0.5,
        two = A?.cls === 'near',
        lit = atlas >= 0,
        R = (room && this.L.rangeBy?.[room]) || this.L.range,
        lm = (s, l) => this.lmU[`${atlas}_${s}_${l}`] || { value: this._none },
        s0 = A?.cls === 'after' ? 'after' : 'before',
        open = () => (this.lmU[`${atlas}_before_skyf`] ? (this.skyU[atlas] ||= { value: this.lmU[`${atlas}_before_sky`].value }) : lm(s0, 'sky')),
        in_ = room && this.rooms ? roomLight(this, { name, room, atlas, S, D, state: s0, lit, metal, inst }) : null;
      const own = lit
        ? {
            tB0: open(),
            tB1: lm(s0, 'sun'),
            tB2: lm(s0, 'lamp'),
            ...(two ? { tA0: lm('after', 'sky'), tA1: lm('after', 'sun'), tA2: lm('after', 'lamp') } : {}),
          }
        : {};
      own.uR = { value: V3(R.sky, R.sun, R.lamp) };
      own.uH = { value: inst ? inst.h : 1 };
      own.uVS = { value: lit ? 4096 / A.h : 1 };
      own.uFar = { value: inst?.far || 1 };
      if (inst) {
        own.uC0 = { value: V3(...this.ilCol.sky) };
        own.uC1 = { value: V3(...this.ilCol.sun) };
        own.uC2 = { value: V3(...this.ilCol.lamp) };
      }
      if (in_) {
        Object.assign(own, in_.uniforms);
        m.envMap = this._envRoom || m.envMap;
        m.userData.indoor = true;
      }
      m.userData.own = own;
      const onBlades = vary && inst, // uneven colour of lawn and undergrowth; blades take it per corner, ground per pixel
        ground = sod && !inst,
        spec = inst ? '.12' : '.35',
        backlit = `{ float bt=max(dot(normalize(vWP-cameraPosition),uSunDir),0.); lmE+=uSunCol*vec3(.150,.150,.045)*(bt*bt+1.8*bt*bt*bt*bt)*uVegK.w*${tr}*min(dot(e0,vec3(.6))+.15,1.)*uDayK; float dn=saturate(normalize(cameraPosition-vWP).y*1.6-.35); lmE+=uSunCol*vec3(.046,.054,.033)*dn*min(dot(e0,vec3(.6)),1.)*uDayK; lmE+=uSunCol*vec3(.110,.122,.100)*uDayK; }`;
      m.onBeforeCompile = s => {
        Object.assign(s.uniforms, own, {
          uTime: u.uTime,
          uLift: u.uLift,
          uYard: u.uYard,
          uState: u.uState,
          uSunW: u.uSunW,
          uSkyL: u.uSkyL,
          uSunL: u.uSunL,
          uLampL: u.uLampL,
          uFire: u.uFire,
          uSunDir: u.uSunDir,
          uSunCol: u.uSunCol,
          uVeg: u.uVeg,
          uVegK: u.uVegK,
          uDayK: u.uDay,
          tEnvA: u.tEnvA,
          uPxK: (this._pxK ||= { value: 1e-3 }),
          ...in_?.light,
        });
        s.vertexShader = swap(
          s.vertexShader,
          '#include <common>',
          `#include <common>
varying vec3 vWP; ${onBlades ? 'varying vec3 vVr; ' + NOISE : ''} uniform float uTime,uState,uH,uFar,uPxK,uVS; uniform vec3 uSunDir; ${lit ? 'attribute vec2 aL; varying vec2 vL;' : ''} ${inst ? 'attribute vec4 iB,iA,iN; attribute vec3 iX; varying vec3 vI,vT;' : ''} ${cable ? 'varying float vCov;' : ''}${in_?.pair ? ROOM_VERTEX : ''}`,
          '#include <beginnormal_vertex>',
          inst?.tuft ? 'vec3 objectNormal=vec3(0.,1.,0.);' : '#include <beginnormal_vertex>',
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\n' + (inst ? 'worldPosition.xyz+=uSunDir*min(uH*.17,1.15);' : ''), // grass takes the light of the ground; crowns look a little way out of their own shadow
          '#include <project_vertex>',
          `${inst?.tuft ? '{ float k=uFar*(.50+.48*fract(sin(dot(floor(instanceMatrix[3].xz*50.),vec2(12.9898,78.233)))*43758.5453)); transformed*=1.-smoothstep(k*.80,k,length(instanceMatrix[3].xyz-cameraPosition)); }' : ''} vec4 wp=vec4(transformed,1.);
#ifdef USE_INSTANCING
wp=instanceMatrix*wp;
#endif
wp=modelMatrix*wp; ${S.sink || ''} ${lit ? 'vL=vec2(aL.x,aL.y*uVS);' : ''}
${
  inst
    ? `float hT=clamp(position.y/uH,0.,1.); vec4 iL=mix(iB,iA,uState); iL*=iL; iL.x=max(iL.x,iL.y*.6); iL.z=max(iL.z,iL.w*.6); iL=max(iL,vec4(.08,.12,.08,.12)); float lp=mix(iN.x,iN.y,hT), la=mix(iN.z,iN.w,hT); vI=vec3(mix(iL.x,iL.y,hT),mix(iL.z,iL.w,hT),mix(lp*lp,la*la,uState)); float tn=iX.x*2., hu=iX.y*2.-1.; vT=tn*vec3(1.+.10*hu,1.,1.-.10*hu);
 { float a=iX.z*hT*hT*(uH>2.?.10+.012*uH:.16*uH), ph=instanceMatrix[3].x*.31+instanceMatrix[3].z*.27, g=.55+.45*sin(uTime*.37+ph*.35); wp.xz+=a*g*vec2(.6+sin(uTime*1.25+ph)+.35*sin(uTime*3.1+ph*3.+position.y*2.),.55*sin(uTime*1.05+ph*1.3+1.)+.25*sin(uTime*3.7+position.x*3.+ph*2.)); }`
    : ''
}
${cable ? 'float dC=length(cameraPosition-wp.xyz), pxw=dC*uPxK, rC=.0024, g=max(pxw*.62-rC,0.); wp.xyz+=normalize(mat3(modelMatrix)*normal)*g; vCov=min(1.,rC/(rC+g));' : ''}
vWP=wp.xyz; ${onBlades ? `{ vec3 diffuseC=vec3(1.); vec2 q=vWP.xz; ${vary.replace('diffuseColor.rgb', 'diffuseC')}; vVr=diffuseC; }` : ''} ${in_?.pair ? 'vSd=smoothstep(-.35,.35,dot(normal,uAx));' : ''} vec4 mvPosition=viewMatrix*wp; gl_Position=projectionMatrix*mvPosition;`
        );
        let f = swap(
          s.fragmentShader,
          '#include <common>',
          `#include <common>
varying vec3 vWP; uniform float uTime,uState,uLampL,uLift,uYard; uniform vec3 uSkyL,uSunL,uR; uniform vec4 uFire[2]; uniform vec3 uSunDir,uSunCol,uVeg; uniform vec4 uVegK; uniform float uDayK; uniform float uSunW[3]; uniform samplerCube tEnvA; ${lit ? 'varying vec2 vL; uniform sampler2D tB0,tB1,tB2' + (two ? ',tA0,tA1,tA2' : '') + ';' : ''} ${inst ? 'varying vec3 vI,vT; uniform vec3 uC0,uC1,uC2;' : ''} ${cable ? 'varying float vCov;' : ''}${in_ ? in_.head : ''} float lmO=1.;`
        );
        if (inst) f = swap(f, '#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=vT;');
        if (mesh)
          f = swap(
            f,
            '#include <map_fragment>',
            '#include <map_fragment>\n{ float c=abs(dot(normalize(vWP-cameraPosition),normalize(cross(dFdx(vWP),dFdy(vWP))))); diffuseColor.a=1.-pow(1.-diffuseColor.a,1./max(c,.30)); }'
          ); // insect screen: the more slanted the view, the denser the threads
        if (onBlades)
          f = swap(f, '#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb*=vVr;', 'varying vec3 vWP;', 'varying vec3 vWP,vVr;');
        else if (vary)
          f = swap(
            f,
            '#include <map_fragment>',
            '#include <map_fragment>\n{ ' +
              (ground
                ? `diffuseColor.rgb*=1.14*pow(clamp(dot(diffuseColor.rgb/max(diffuse,vec3(.05)),vec3(.3333))/.132,.30,2.5),${S.even || '.95'})${S.blades || ''}; `
                : '') +
              'vec2 q=vWP.xz; ' +
              vary +
              '; }',
            'float lmO=1.;',
            'float lmO=1.; ' + NOISE
          ); // uneven colour of a real lawn, the same on blades and ground
        // last of the three: it takes the place of the include that the others add to
        if (foliage)
          f = swap(
            f,
            '#include <map_fragment>',
            swap(THREE.ShaderChunk.map_fragment, 'texture2D( map, vMapUv )', 'texture2D( map, vMapUv, uVegK.z )')
          );
        if (cable) f = swap(f, '#include <opaque_fragment>', 'diffuseColor.a=vCov;\n#include <opaque_fragment>');
        if (foliage || (veg && inst))
          f = swap(f, '#include <normal_fragment_begin>', swap(THREE.ShaderChunk.normal_fragment_begin, 'gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
        if (matte || inst)
          f = swap(
            f,
            '#include <lights_physical_fragment>',
            `#include <lights_physical_fragment>\nmaterial.specularColor*=${spec}; material.specularColorBlended*=${spec}; material.specularF90=${inst ? '.05' : '.35'};`
          );
        f = swap(
          f,
          '#include <lights_fragment_begin>',
          swap(
            THREE.ShaderChunk.lights_fragment_begin,
            'DirectionalLight directionalLight;',
            'DirectionalLight directionalLight; float inN; { vec3 sc=abs(vDirectionalShadowCoord[0].xyz/vDirectionalShadowCoord[0].w*2.-1.); inN=1.-smoothstep(.94,.985,max(sc.x,max(sc.y,sc.z))); }',
            'getDirectionalLightInfo( directionalLight, directLight );',
            `getDirectionalLightInfo( directionalLight, directLight ); { float sw=uSunW[UNROLLED_LOOP_INDEX]*(UNROLLED_LOOP_INDEX==2?1.-inN:inN)${in_ ? '*uSunIn' : ''}; directLight.color*=sw; directLight.visible=sw>.001; }`,
            /(vDirectionalShadowCoord\[ i \] \) : 1\.0;\s*#endif\s*)(RE_Direct\([^;]*;)/,
            `$1 if(directLight.visible){ ${foliage && veg ? 'directLight.color*=1.3; ' : ''}${foliage ? 'reflectedLight.directDiffuse+=directLight.color*BRDF_Lambert(material.diffuseColor)*vec3(.86,.86,.44)*saturate(.30-.8*dot(geometryNormal,directLight.direction))*.9*uVegK.w*' + tr + ';' : ''} ${veg ? `{ float bk=saturate(dot(-geometryViewDir,directLight.direction)); reflectedLight.directDiffuse+=directLight.color*BRDF_Lambert(material.diffuseColor)*vec3(1.25,1.12,.42)*(bk*bk*${foliage ? '1.25' : '1.0'}+bk*bk*bk*bk*${foliage ? '1.7' : '1.8'})*uVegK.w*${tr}; }` : ''} $2 }`
          )
        );
        // 1. the baked layers e0 (sky), e1 (sun), e2 (lamps)
        const baked = lit
            ? (two
                ? 'if(uState<1.){ e0=texture2D(tB0,vL).rgb; e1=texture2D(tB1,vL).rgb; if(uLampL>0.) e2=texture2D(tB2,vL).rgb; } if(uState>0.){ e0=mix(e0,texture2D(tA0,vL).rgb,uState); e1=mix(e1,texture2D(tA1,vL).rgb,uState); if(uLampL>0.) e2=mix(e2,texture2D(tA2,vL).rgb,uState); }'
                : 'e0=texture2D(tB0,vL).rgb; e1=texture2D(tB1,vL).rgb; if(uLampL>0.) e2=texture2D(tB2,vL).rgb;') + ' e0*=uR.x; e1*=uR.y; e2*=e2*uR.z;'
            : inst
              ? 'e0=uC0*vI.x; e1=uC1*vI.y; e2=uC2*vI.z;'
              : 'e0=vec3(.62,.70,.85); e1=vec3(.12);',
          leafy = veg && !sod,
          // 2. how dark places are opened up when the eye stands in shade (uLift)
          lift =
            S.lift ??
            (veg
              ? 'lmE*=1.+uLift*1.7*(1.-.7*smoothstep(.06,.75,dot(lmE,vec3(.3333))));'
              : 'lmE*=1.+uLift*(1.-smoothstep(.06,.75,dot(lmE,vec3(.3333))))*(1.-smoothstep(.10,.38,dot(diffuseColor.rgb,vec3(.3333))));');
        const light = `vec3 e0=vec3(0.),e1=vec3(0.),e2=vec3(0.);
${baked}${in_ ? in_.baked : ''}
 vec3 wN=inverseTransformDirection(normal,viewMatrix); ${lit ? '' : foliage ? 'e0*=.74+.26*wN.y; e1*=.95-.2*wN.y;' : 'e0*=.62+.38*wN.y;'}${S.lamp || ''}
 lmO=clamp(dot(e0,vec3(.33))*1.9,.06,1.); vec3 lmE=${in_ ? in_.sum : `e0*uSkyL+e1*uSunL+e2*uLampL${leafy ? '*2.4' : cloth ? '*.42' : ''}`}; ${
   leafy
     ? 'lmE+=uVeg*(.45+.55*saturate(wN.y+.4))+uSunCol*vec3(.055,.062,.030)*uVegK.y*min(dot(e0,vec3(.5)),1.)*uDayK; lmE*=uVegK.x' +
       (S.leafLight || '*mix(1.,1.25,uDayK)') +
       '; ' +
       backlit
     : body
       ? backlit + ' lmE+=uVeg*(.5+.4*saturate(wN.y+.4))+uSunCol*vec3(.050,.058,.026)*uVegK.y*min(dot(e0,vec3(.5))+.25,1.)*uDayK;'
       : ''
 } ${S.light || ''} ${in_ ? in_.after : lift}${S.tint || ''}
#ifdef USE_NORMALMAP_TANGENTSPACE
 lmE*=clamp(1.+.9*dot(normal-nonPerturbedNormal,normalize((viewMatrix*vec4(.35,1.,-.2,0.)).xyz)),.55,1.45);
#endif
 for(int i=0;i<2;i++){ if(uFire[i].w>0.){ vec3 l=uFire[i].xyz-vWP; float d2=dot(l,l); lmE+=vec3(1.,.47,.16)*uFire[i].w*max(dot(wN,l/sqrt(d2)),0.)/(d2+.12)*(.9+.1*sin(uTime*11.+float(i)*2.)*sin(uTime*7.3)); } }
${cloth && !in_ ? 'lmE+=uSunCol*vec3(.90,.97,1.08)*.30*max(-dot(wN,uSunDir),0.);' : ''}${lit && !in_ ? this.model.lightFix || '' : ''}
#if defined( RE_IndirectDiffuse )
 irradiance+=lmE;
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
 ${
   in_
     ? in_.reflect
     : `{ vec3 rv=reflect(-geometryViewDir,geometryNormal); rv=normalize(mix(rv,geometryNormal,pow4(material.roughness))); rv=inverseTransformDirection(rv,viewMatrix); float lo=roughnessToMip(material.roughness); vec3 a=vec3(0.),b=vec3(0.); if(uState<1.) b=textureLod(envMap,envMapRotation*rv,lo).rgb; if(uState>0.) a=textureLod(tEnvA,envMapRotation*rv,lo).rgb; radiance+=mix(b,a,uState)*${inst ? '.22*' : ''}${metal ? 'mix(lmO,1.,.45)' : 'lmO'}; }`
 }
#endif`;
        f = swap(
          f,
          '#include <lights_fragment_maps>',
          light,
          '#include <opaque_fragment>',
          'if(!(dot(outgoingLight,vec3(1.))<1e4)) outgoingLight=vec3(0.);\n#include <opaque_fragment>',
          '#include <fog_fragment>',
          S.fog || '#include <fog_fragment>'
        );
        s.fragmentShader = f;
        sameText(pk, s);
      };
      // everything the shader text depends on, so that two different texts never share a program
      const pk = 'L' + hash(JSON.stringify([S, lit, two, inst ? (inst.tuft ? 't' : 'i') : 0, foliage, matte, metal, in_?.key || 0]));
      m.customProgramCacheKey = () => pk;
      this.mats.set(key, m);
      return m;
    }
    /** put a mesh of your own into the scene so that it takes the light of the place (standard materials); returns a function that removes it */
    addObject(o) {
      o.traverse(m => {
        if (!m.isMesh) return;
        m.receiveShadow = true;
        for (const t of [m.material].flat())
          if (t.isMeshStandardMaterial && !t.userData.lit) {
            t.userData.lit = true;
            const u = this.u;
            t.customProgramCacheKey = () => 'guest';
            t.onBeforeCompile = s => {
              Object.assign(s.uniforms, { uSunW: u.uSunW, uSkyL: u.uSkyL, uSunL: u.uSunL });
              s.fragmentShader =
                'uniform float uSunW[3]; uniform vec3 uSkyL,uSunL;\n' +
                swap(
                  s.fragmentShader,
                  '#include <lights_fragment_begin>',
                  swap(
                    THREE.ShaderChunk.lights_fragment_begin,
                    'getDirectionalLightInfo( directionalLight, directLight );',
                    'getDirectionalLightInfo( directionalLight, directLight ); directLight.color*=UNROLLED_LOOP_INDEX==2?0.:uSunW[UNROLLED_LOOP_INDEX];'
                  ),
                  '#include <lights_fragment_end>',
                  '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse+=diffuseColor.rgb*(uSkyL*.32+uSunL*.10);'
                );
            };
            t.needsUpdate = true;
          }
      });
      this.scene.add(o);
      return () => {
        this.scene.remove(o);
      };
    }
  };
