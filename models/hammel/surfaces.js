// What the named materials of this model are (see engine/light/surfaces.js), and small corrections made against the photos
import { lawnColour, NEAR_BLADES } from '../../engine/light/surfaces.js';

const THROUGH = [
  [/^pl_cypress$/, '.20'],
  [/cedar|thuja|^pl_con|^pl_bark/, '.08'],
  [/^pl_treep/, '.22'],
  [/^pl_(spr|tree)/, '.38'],
  [/palm/, '.6'],
]; // how much sun leaves let through
const DEEP = 'lmE*=1.+max(uLift*1.7,1.25)*(1.-.75*smoothstep(.06,.75,dot(lmE,vec3(.3333))));'; // dense evergreens never go black
const NEUTRAL = (c, k) =>
  `lmE=mix(lmE,dot(lmE,vec3(.3333))*${c},${k}+.3*min(uLift,1.))*uDayK*(1.-smoothstep(.02,.30,dot(reflectedLight.directDiffuse,vec3(.3333))/max(dot(diffuseColor.rgb,vec3(.3333)),.05))));`; // boards in open shade are not blue
/** surfaces that lose some of the blue of the sky in open shade, on the parts that exist in both states */
const OPEN_SHADE = /^(siding|sash|soffit|deckb|tread|fitting|railwood|bluestone|fu_wicker|fu_white|gr_bezel|tubwood|tubcover)$/;
const cache = new Map();
export function surface(name, D, inst, cls) {
  const near = cls === 'near',
    key = name + (inst ? '|i' : '') + (near ? '|n' : '');
  if (cache.has(key)) return cache.get(key);
  const is = r => r.test(name),
    S = {},
    sod = is(/^(pl_(lawn|meadow|turf|sward)|su_(lawn|grass|field|flawn))/),
    far = name === 'su_flawn';
  if (is(/^(screen|meshdk)$/)) S.mesh = true;
  if (D.kind === 'cable' || name === 'cable') S.cable = true;
  if (is(/^fu_(canvas|sail)/)) S.cloth = true;
  if (is(/^pl_/) && !is(/core|rock/)) S.veg = true;
  if (is(/^pl_core/)) S.body = true;
  if (sod) S.sod = true;
  if (sod || is(/^pl_under/))
    S.vary = lawnColour({
      mown: is(/^pl_(lawn|turf)/),
      wild: is(/^pl_(meadow|sward)/),
      ...(far
        ? {
            tone: 'vec3(1.16,1.0,1.02)',
            more: '*(.80+.24*sn(q*6.3)+.16*sn(q*17.)*smoothstep(160.,50.,distance(cameraPosition,vWP)))*(1.+.05*smoothstep(-.4,.4,sin((q.x*.8-q.y*.6+sn(q*.2))*4.2)))',
          }
        : {}),
    });
  S.through = THROUGH.find(([r]) => is(r))?.[1] || '1.';
  if (far) S.even = '-.45';
  if (name === 'pl_lawn') {
    S.even = '.6';
    S.blades = NEAR_BLADES;
  }
  if (name === 'pl_turfx') S.sink = 'wp.y-=.10*smoothstep(.40*uFar,.96*uFar,length(wp.xyz-cameraPosition));';
  if (name === 'pl_turf') S.sink = 'wp.y-=.11*smoothstep(19.,31.,length(wp.xyz-cameraPosition));';
  if (name === 'fu_cover') S.lamp = 'e2=vec3(.098,.080,.053)*(1.-.45*wN.x)*mix(1.35,.38,smoothstep(2.9,5.4,vWP.y));';
  if (name === 'pl_cypress') {
    S.leafLight = '*mix(vec3(2.1),vec3(4.5,4.65,4.1),uDayK)';
    S.light = 'lmE/=1.+.8*uYard;';
  }
  if (name === 'pl_belt') S.light = 'lmE*=mix(vec3(1.7),vec3(1.9,1.8,1.65),uDayK);';
  if (is(/^ac_/)) S.lift = '';
  if (is(/^(pl_cypress|pl_rhodo|pl_belt|barkcy|barkdk)/)) S.lift = DEEP;
  if (near && OPEN_SHADE.test(name)) S.tint = NEUTRAL('vec3(1.05,1.,.94)', '(.3');
  if (is(/^(trimw|soffl|lattice|doorfr|steeldoor)/))
    S.tint =
      'lmE=mix(lmE,dot(lmE,vec3(.3333))*vec3(1.05,1.,.94),.75*min(uLift,1.)*uDayK); lmE*=1.+.55*uLift*uDayK*(1.-smoothstep(.05,.36,dot(lmE,vec3(.3333))));';
  if (name === 'su_canopy') S.fog = '{ float q=vFogDepth*fogDensity; gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,.62*(1.-exp(-q*q*45.))); }';
  cache.set(key, S);
  return S;
}
/** the shaded nook west of the house is brighter in the photos than in the bake */
export const lightFix =
  'lmE*=1.+1.5*smoothstep(-15.2,-16.2,vWP.x)*smoothstep(-21.,-19.6,vWP.x)*smoothstep(-20.5,-18.5,vWP.z)*smoothstep(-12.6,-13.2,vWP.z)*smoothstep(6.,5.2,vWP.y)*smoothstep(1.2,.3,dot(lmE,vec3(.333)));';
