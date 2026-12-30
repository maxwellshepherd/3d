/**
 * What the surfaces of a HouseWorld do with light. Three steps:
 *   rules     [what it matches, properties] in order, later rules win: SURFACES here, then `light.surfaces` of the model
 *   traits    traitsOf(rules, place) puts the matching ones together for one material in one room
 *   shader    surfaceShader(e) writes the GLSL. Surfaces with the same text share one program
 * A rule matches a name (RegExp or text) or { name, room, kind (of the room), normalMap, inside }. Every property is explained in docs/house-world.md.
 */
import * as THREE from 'three';
import * as SH from '../shaders/house.js';
import { swap } from '../core/shader.js';

const LUM = 'vec3(.2126,.7152,.0722)',
  UP = 'inverseTransformDirection(normalize(vNormal),viewMatrix)',
  /** sun on pale walls and woodwork keeps its strength and is a little warmer than the light meter says */ WARM =
    'mix(uSunIn,1.,.92)*vec3(1.14,1.,.82)';

/** groups of properties with a name: { is: 'floor' } */
export const KINDS = {
  cloth: { cloth: true, matte: true },
  wall: { wall: true, cloth: true, pale: true, keep: 0.16, sun: WARM },
  ceiling: { wall: true, ceiling: true, cloth: true, pale: true, keep: 0.32, sun: null, fade: true },
  white: { bright: true, pale: true, keep: 0.25, tint: 0.4, sun: WARM },
  floor: { floor: true, keep: 0.12, least: 0.035, leastMood: 1.5, tint: 0.4 },
  polished: { sheen: 1, gloss: 2 },
  blind: { blind: true, cloth: true, pale: true },
  plant: { leaf: true, soft: true, sun: 'uSunIn*.62', sunOutside: 'uSunIn*.62' },
  sand: { cloth: true, flat: 'vec3(.40,.43,.47)' },
};
export const SURFACES = [
  [/quilt|curt|drape|fab|linen|felt|rug|pil|shade|couch/, { is: 'cloth' }],
  [/door|plate|china|paint|shade/, { pale: true }],
  [/white|trim|^louv/, { is: 'white' }],
  [/wall|shiplap/, { is: 'wall' }],
  ['shiplap', { cloth: false }], // boards have a soft highlight, plaster has none
  ['ceil', { is: 'ceiling' }],
  [/^floor/, { is: 'floor' }],
  [/^blind/, { is: 'blind' }],
  [/^sand/, { is: 'sand' }],
  [/turf/, { cloth: true }],
  [/_net$|_patch$/, { leaf: false }],
  [/china|dish|porcelain/, { least: 0.36 }],
  [/nickel|chrome|steel|satin|brass|metal/, { worn: true }],
  [{ kind: /^(bath|closet)$/ }, { small: true }], // lit by lamps only: the warm cast is halved, or grey paint turns beige
  [{ normalMap: /^(peel_n|ceil_n)$/ }, { fade: true }],
];
/** everything a rule may say */
export const PROPERTIES =
  'is keep contrast dim least leastMood leastOutside tint curve pale bright sun sunOutside fill shine sheen gloss glint wideGlare mirrors cloth matte worn leaf soft fade sharp twoSided glowMap steady flat caustic lamps code wall ceiling floor blind small'.split(
    ' '
  );
const test = (r, s) => (r instanceof RegExp ? r.test(s ?? '') : r === s);
/** does the first part of a rule fit a place: { name, room, kind, normalMap, inside } */
export const matches = (m, c) =>
  m instanceof RegExp || typeof m === 'string' ? test(m, c.name) : Object.entries(m).every(([k, v]) => test(v, c[k]));
export function traitsOf(rules, place) {
  const t = { code: {} },
    add = v => {
      for (const k of [v.is || []].flat()) add(KINDS[k]);
      for (const k in v)
        if (k === 'code') Object.assign(t.code, v.code);
        else if (k !== 'is') t[k] = v[k];
    };
  for (const [m, v] of rules) if (matches(m, place)) add(v);
  return t;
}

/** a number as GLSL */
const g = n => (typeof n === 'number' ? (/[.e]/.test(n) ? String(n) : n + '.') : n);
const memo = new Map(),
  texts = new Map();
/**
 * { id, vertexShader, fragmentShader } for a surface. e: the traits and lit (has light maps), ext (outdoors), box (in a room), pair (door between two rooms), metal, bumpy, spec, glint, worn, fill, sheen, foliage
 */
export function surfaceShader(e) {
  const k = JSON.stringify(e);
  let r = memo.get(k);
  if (!r) {
    r = write(e);
    const s = r.vertexShader + r.fragmentShader;
    if (!texts.has(s)) texts.set(s, texts.size);
    r.id = texts.get(s);
    memo.set(k, r);
  }
  return r;
}
/** light on a painted wall, on anything else, and how dark it may get: like the tone curve of a photographer who opens the shadows */
function roomLight(e) {
  const { code } = e,
    curve = e.curve || [0.8, 1.1, 0.3, 0.62, 0.88];
  if (e.blind) return `{ float L=max(dot(lmE,${LUM}),1e-4); lmE=mix(lmE,vec3(L),.6)*1.06*pow(L,.12)/L; }`;
  return (
    `{ ${e.dim ? `lmE*=${g(e.dim)};` : ''}float L=max(dot(lmE,${LUM}),1e-5); lmE=mix(vec3(L),lmE,mix(${g(e.keep ?? 0.75)},.85,uGlow)); ` +
    `float cg=pow(clamp(L/uCon.z,.30,6.),uCon.x${e.contrast ? (e.contrast > 0 ? '+' : '') + g(e.contrast) : ''}${e.ceiling ? '*1.5)*uCon.y' : ')'}; ` +
    `lmE*=cg*mix(vec3(1.),vec3(1.12,.985,.76),uGlow); L*=cg; lmE*=mix(vec3(1.),vec3(1.06,.99,.89),uCon.w${e.pale ? '*.35' : ''});` +
    (e.wall
      ? ` lmE*=1.30*pow(1.+pow(L*1.02,1.35),-1./1.35)*mix(1.,clamp(${g(curve[0])}*pow(max(L,.02)/${g(curve[1])},${g(curve[2])}),${g(curve[3])},${g(curve[4])}),uMood);${code.wall || ''}`
      : ` lmE*=pow(1.+pow(L*.86,3.6),-1./3.6)${e.bright ? '*mix(1.,clamp(.70*pow(max(L,.02)/1.1,.22),.56,.76),uMood)' : ''};`) +
    ` lmE=max(lmE,vec3(${g(e.least ?? '.13*uCon.y')})*mix(1.,${g(e.leastMood ?? 0.78)},uMood)); ` +
    `lmE*=mix(vec3(1.),mix(vec3(.965,1.,1.05),vec3(1.075,.99,.855),smoothstep(.20,.85,lmS)),uMood*(1.-uGlow)*${g(e.tint ?? (e.small ? 0.5 : 1))}); }`
  );
}
/** the eye opens the shade under decks and roofs */
const shadeLight = e =>
  `{ vec3 wn=${UP}; ${e.code.outside || ''} float Lx=max(dot(lmE,${LUM}),1e-4), lift=pow(clamp(Lx/.17,.03,1.),-.50);` +
  (e.soft ? ' lift=pow(lift,.6); lmE+=uSunCol*.055*smoothstep(-.1,.8,wn.y);' : '') +
  ` lmE*=mix(vec3(1.),vec3(1.04,1.03,.80),clamp((lift-1.)*.9,0.,1.))*lift; ${e.leastOutside ? `lmE=max(lmE,${e.leastOutside}); ` : ''}}`;

function floorSheen(e) {
  const w = e.wideGlare; // a floor before a wall of glass: the glare is broad and furniture only softens it
  return swap(
    SH.WINDOW_SHEEN,
    's+=B.z*(q.x-q.y)*(q.z-q.w); }',
    's+=B.z*(q.x-q.y)*(q.z-q.w); su=.30+t*.60; sv=.4+t*1.35; q=1./(1.+exp(-clamp(1.7*vec4((u+B.x)/su,(u-B.x)/su,(v+B.y)/sv,(v-B.y)/sv),-30.,30.))); sW+=B.z*(q.x-q.y)*(q.z-q.w); }',
    ' s=0.;',
    ' s=0., sW=0.;',
    'min(s,1.2)*occW;',
    w ? '(min(s,1.2)*FURN*mix(1.,2.9*GA,uMood)+min(sW,1.2)*mix(.45,1.,FURN)*7.*GA*uMood);' : 'min(s,1.2)*FURN*mix(1.,1.9*GA,uMood);',
    'float FURN=1.;',
    `float FURN=1., GA=${w ? 'mix(.30,1.,smoothstep(.06,.38,' : '(smoothstep(.10,.55,'}abs(dot(normalize(vNormal),normalize(vViewPosition)))));`, // glare never washes the boards out when they are seen at a low angle
    '/*FURN*/',
    w ? swap(SH.FURN, '.94*smoothstep(-.42,.55,h)', '.72*smoothstep(-1.5,1.7,h)') : SH.FURN
  );
}
/** where the light of the maps comes from, for the relief of the surface (dw) and for a soft highlight (sL, sK) */
const direction = e =>
  !e.bumpy && !e.spec
    ? ''
    : `{ vec3 gn=normalize(nonPerturbedNormal), e0=dFdx(-vViewPosition), e1=dFdy(-vViewPosition); vec2 s0=dFdx(vLightMapUv), s1=dFdy(vLightMapUv); vec3 p1=cross(e1,gn), p0=cross(gn,e0); vec3 T=p1*s0.x+p0*s1.x, B=-(p1*s0.y+p0*s1.y); float tl=dot(T,T), bl=dot(B,B);
if(tl>0.&&bl>0.){ T*=inversesqrt(tl); B*=inversesqrt(bl); vec3 t=vec3(dot(normal,T),dot(normal,B),dot(normal,gn)); vec3 qD=texture2D(uDirD,vLightMapUv).rgb,qN=texture2D(uDirN,vLightMapUv).rgb; vec3 w=max(vec3(.8164966*t.x+.5773503*t.z,-.4082483*t.x+.7071068*t.y+.5773503*t.z,-.4082483*t.x-.7071068*t.y+.5773503*t.z),0.); w*=w; w*=3./max(dot(w,vec3(1.)),1e-4); dw=clamp(vec2(dot(w,qD),dot(w,qN)),0.,3.); ${
        e.spec
          ? `float a1=dot(lightMapTexel.rgb*uR.x*uD,vec3(.33)),a2=dot(texture2D(uN,vLightMapUv).rgb*uR.y*uNS*uLamp,vec3(.33)); vec3 q=(qD*a1+qN*a2)/(a1+a2+1e-5); sL=normalize(T*(.8164966*q.x-.4082483*(q.y+q.z))*1.7+B*(.7071068*(q.y-q.z))*1.7+gn*.5773503); sK=${g(e.shine ?? 0.22)};`
          : ''
      } } }`;
function lightMaps(e) {
  const { code } = e,
    c = swap(
      THREE.ShaderChunk.lights_fragment_maps,
      'vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;',
      (e.flat ? `lightMapTexel.rgb=mix(lightMapTexel.rgb,${e.flat}/uR.x,uFlat);` : '') +
        `vec2 dw=vec2(1.);${direction(e)}vec3 lmA=lightMapTexel.rgb*uR.x*uD*dw.x, lmB=texture2D(uN,vLightMapUv).rgb*uR.y*uNS*uLamp*dw.y, lmE=lmA+lmB; float lmS=dot(lmB,${LUM})/max(dot(lmE,${LUM}),1e-5); ` +
        (e.ext ? shadeLight(e) : roomLight(e)) +
        (e.fill ? SH.WINDOW_FILL.replace('KW', (e.fill * (e.ceiling ? 1.5 : 1)).toFixed(3)) : '') +
        (code.light || '') +
        'vec3 lightMapIrradiance = PI*uSeen*lmE; lmO=dot(lmE,vec3(.3,.6,.1));' +
        (e.spec
          ? 'if(sK>0.){ PhysicalMaterial sm=material; sm.roughness=max(material.roughness,.26); reflectedLight.directSpecular+=lightMapIrradiance*sK*BRDF_GGX(sL,geometryViewDir,normal,sm); }'
          : '') +
        (e.caustic
          ? 'vec2 cq=vWP.xz+vWP.y*vec2(.83,1.13); vec3 kA=texture2D(tWaves,cq*.21+uTime*.021).xyz,kB=texture2D(tWaves,cq*.17-uTime*.017).xyz; float kk=pow(clamp(1.-abs(kA.x+kB.y-1.)*3.2,0.,1.),5.); lightMapIrradiance+=uSunCol*kk*.24;'
          : ''),
      'irradiance += getIBLIrradiance( geometryNormal );',
      ''
    );
  return (
    'float lmO=1., occW=1.; vec3 sL=vec3(0.); float sK=0.;\n' +
    c +
    (e.box
      ? `\nradiance*=uER*uSeen*${e.metal ? 'clamp(lmO*1.5,.45,1.)' : 'clamp(lmO*1.5,.04,1.)'}*mix(${g(e.gloss ?? 1)},.6,smoothstep(.35,.8,material.roughness));${code.radiance || ''}`
      : '\nradiance*=clamp(lmO*2.2,.1,1.);') +
    (e.floor ? SH.PLANAR_LOOKUP : '') +
    (e.sheen
      ? code.sheen || (e.floor ? floorSheen(e) : e.sheen === 1 ? SH.WINDOW_SHEEN : swap(SH.WINDOW_SHEEN, 'uWC*min', `uWC*${g(e.sheen)}*min`))
      : '') +
    (code.reflect || '') +
    (e.glint ? SH.LAMP_GLINT : '') +
    (e.mirror ? '\nradiance=min(radiance,vec3(.75));' : e.mirrors ? `\nradiance*=${g(e.mirrors)};` : '')
  );
}
function write(e) {
  const { code } = e,
    { vertexShader: V, fragmentShader: F } = THREE.ShaderLib.physical,
    after = (s, at, more) => swap(s, at, at + '\n' + more);
  let v = swap(
    V,
    '#include <common>',
    '#include <common>\nvarying vec3 vWP;' + (e.foliage ? 'uniform float uTime;' : ''),
    '#include <project_vertex>',
    (e.foliage ? 'transformed.xz+=vec2(sin(uTime*1.7+transformed.x*.9+transformed.z*.7),cos(uTime*1.3+transformed.z*1.1))*.035*(1.-uv.y);\n' : '') +
      '#include <project_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz;'
  );
  let f = after(
    F,
    '#include <common>',
    `varying vec3 vWP; uniform sampler2D uN; uniform vec2 uR; uniform vec3 uD,uBMin,uBMax,uBPos,uSunCol; uniform vec3 uNS; uniform sampler2D uDirD,uDirN; uniform vec4 uCon; ${code.common || ''} uniform float uMood,uGlow,uLamp,uTime,uFlat,uER,uSeen,uSunIn,uBlind; uniform sampler2D tWaves;` +
      (e.floor ? 'uniform sampler2D tPl; uniform mat4 uPlM; uniform vec2 uPl;' : '') +
      (e.sheen || e.fill ? 'uniform vec4 uWA[8],uWB[8]; uniform vec3 uWO[6],uWQ[6]; uniform vec3 uWC;' : '') +
      (e.glint || e.lamps ? 'uniform vec4 uLP[6];' : '')
  );
  if (e.lit) f = swap(f, '#include <lights_fragment_maps>', () => lightMaps(e));
  f = swap(
    f,
    '#include <opaque_fragment>',
    'if(!(dot(outgoingLight,vec3(1.))<1e4)) outgoingLight=vec3(0.);' +
      (e.floor
        ? ` { vec3 fD=reflectedLight.directDiffuse+reflectedLight.indirectDiffuse, fS=max(outgoingLight-fD-totalEmissiveRadiance,vec3(0.)); float gl=dot(fS,${LUM}), al=dot(diffuseColor.rgb,${LUM}); fS*=mix(1.,clamp(al/.13,.6,1.4),.30*smoothstep(.05,.3,gl)); outgoingLight=fD+totalEmissiveRadiance+fS/(1.+gl/${e.wideGlare ? '.42' : '.55'}); }      // the shine of the windows never hides the boards\n { float fl=dot(outgoingLight,${LUM}); outgoingLight=mix(outgoingLight,fl*vec3(1.,.99,.975),smoothstep(.4,1.3,fl)*.75*uMood); outgoingLight/=1.+.40*max(fl-.6,0.)*uMood; }`
        : '') +
      ' { float pk=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b)), le=dot(totalEmissiveRadiance,vec3(.33)), cap=2.2+min(le*40.,58.); if(pk>cap) outgoingLight=mix(outgoingLight*cap/pk,vec3(cap),.35); }\n#include <opaque_fragment>'
  );
  // plaster texture melts away with distance instead of showing its repeat
  if (e.fade && e.bumpy)
    f = after(f, '#include <normal_fragment_maps>', 'normal=normalize(mix(normal,nonPerturbedNormal,smoothstep(2.5,7.,length(vViewPosition))));');
  if (e.sharp)
    f = swap(
      f,
      '#include <map_fragment>',
      swap(THREE.ShaderChunk.map_fragment, 'texture2D( map, vMapUv )', `texture2D( map, vMapUv, ${g(-e.sharp)} )`)
    );
  if (e.floor) f = after(f, '#include <roughnessmap_fragment>', 'roughnessFactor=clamp(roughnessFactor*.8,.05,1.);');
  if (e.worn)
    f = after(
      after(
        f,
        '#include <roughnessmap_fragment>',
        `{ vec3 wn=abs(${UP}); vec2 iu=(wn.y>.7?vWP.xz:wn.x>wn.z?vWP.zy:vWP.xy)*.83; vec3 im=texture2D(tImp,iu).rgb; roughnessFactor=clamp(roughnessFactor*(.88+.38*im.r)+im.b*.02+im.g*.02,.03,1.); }`
      ),
      '#include <common>',
      'uniform sampler2D tImp;'
    );
  f = swap(
    f,
    '#include <lights_fragment_begin>',
    swap(
      THREE.ShaderChunk.lights_fragment_begin,
      'getDirectionalLightInfo( directionalLight, directLight );',
      `getDirectionalLightInfo( directionalLight, directLight ); directLight.color*=${(e.ext ? e.sunOutside : e.sun) || 'uSunIn'};`,
      '( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap',
      '( directLight.visible && receiveShadow && directLight.color.g > 0. ) ? getShadow( directionalShadowMap',
      /(getShadow\( directionalShadowMap[^#]*#endif\s*)RE_Direct\(/,
      '$1if ( directLight.color.g > 0. ) RE_Direct(',
      /\? (getShadow\( directionalShadowMap[^;]*?) : 1\.0;/,
      e.caustic ? '? mix(1.,$1,.24) : 1.0;' : '? $1 : 1.0;'
    )
  );
  // woven surfaces have almost no gloss at grazing angles
  if (e.matte)
    f = after(f, '#include <lights_physical_fragment>', 'material.specularColor*=.35; material.specularColorBlended*=.35; material.specularF90=.35;');
  if (code.normal) f = after(f, '#include <normal_fragment_maps>', code.normal);
  if (code.color) f = after(f, '#include <color_fragment>', code.color);
  if (code.emissive) f = after(f, '#include <emissivemap_fragment>', code.emissive);
  if (e.blind) {
    f = after(
      after(
        after(
          f,
          '#include <color_fragment>',
          'diffuseColor.rgb*=mix(.80,1.,smoothstep(0.,.50,vBU.y))*mix(1.,.9,smoothstep(.75,1.,vBU.y))*(gl_FrontFacing?1.:.86);'
        ),
        '#include <common>',
        'varying vec2 vBU;'
      ),
      '#include <emissivemap_fragment>',
      'totalEmissiveRadiance+=diffuseColor.rgb*uBlind*uSeen;'
    );
    v = swap(after(v, '#include <common>', 'varying vec2 vBU;'), '#include <project_vertex>', 'vBU=uv;\n#include <project_vertex>');
  }
  // reflections stand still on the walls of the room instead of floating at infinity
  if (e.box)
    f = swap(
      f,
      '#include <envmap_physical_pars_fragment>',
      swap(
        THREE.ShaderChunk.envmap_physical_pars_fragment,
        'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',
        'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix ); { vec3 iv=1./(reflectVec+vec3(1e-5)); vec3 fa=(uBMax-vWP)*iv, fb=(uBMin-vWP)*iv; vec3 ff=max(fa,fb); float fd=max(min(min(ff.x,ff.y),ff.z),.05); reflectVec=normalize(vWP+reflectVec*fd-uBPos); }'
      )
    );
  if (e.foliage)
    f = after(
      f,
      '#include <map_fragment>',
      `{ vec3 p=vWP; float q=.5+.5*sin(p.x*2.3+2.*sin(p.z*1.9+p.y*1.3))*sin(p.y*2.9+1.7*sin(p.x*1.1)); float r=.5+.5*sin(p.x*9.1+p.y*7.3)*sin(p.z*8.7-p.y*5.1); diffuseColor.rgb*=mix(${e.soft ? '.62,1.25' : '.36,1.32'},.65*q+.35*r); float L=dot(diffuseColor.rgb,${LUM}); diffuseColor.rgb*=clamp(pow(L/${e.soft ? '.15,.55),.22,1.9' : '.13,.75),.12,2.4'}); }`
    );
  f = swap(
    f,
    '#include <clipping_planes_fragment>',
    '#if NUM_CLIPPING_PLANES > 2\nif(dot(vClipPosition,clippingPlanes[0].xyz)>clippingPlanes[0].w||(dot(vClipPosition,clippingPlanes[1].xyz)>clippingPlanes[1].w&&dot(vClipPosition,clippingPlanes[2].xyz)>clippingPlanes[2].w)) discard;\n#endif'
  ); // see setCutaway
  if (e.pair) {
    v = swap(
      after(v, '#include <common>', 'uniform vec3 uAx; varying float vSd;'),
      '#include <project_vertex>',
      'vSd=smoothstep(-.35,.35,dot(normal,uAx));\n#include <project_vertex>'
    );
    const i = f.indexOf('void main()');
    f =
      f.slice(0, i) +
      'uniform vec3 uD2,uNS2; uniform float uER2,uLamp2; uniform vec4 uCon2; varying float vSd;\n' +
      f.slice(i).replace(/\b(uD|uNS|uER|uLamp|uCon)\b/g, e.softEdges ? 'mix($1,$12,vSd)' : 'mix($1,$12,clamp(vSd,0.,1.))');
  }
  return { vertexShader: v, fragmentShader: f };
}
