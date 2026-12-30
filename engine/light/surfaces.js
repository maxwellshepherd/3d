/**
 * What kind of surface a material is. A model may bring its own function `surface(name, record, instance, cls)`; this is the default.
 * Traits (all optional):
 *   cloth    sun shines through a little, lamps weaker     mesh   insect screen, denser at a slant       cable  thin wire that never breaks up into dots
 *   veg      leaves: light from behind, soft shade          through  how much light leaves let through, GLSL number, '1.'
 *   body     dark inside of a plant                         sod    grass seen as ground
 *   vary     GLSL that varies the colour (lawnColour)       even   strength of the grass picture's contrast   blades  GLSL factor, pattern of blades from afar
 *   sink     GLSL in the vertex shader (wp = place)         leafLight  GLSL factor on the light of leaves
 *   lamp, light, tint   GLSL that changes e2 / lmE          lift   GLSL for the eye in the shade        fog    GLSL instead of the usual haze
 */
export const lawnColour = ({ tone = 'vec3(1.20,1.05,1.0)', mown = false, wild = false, more = '' } = {}) =>
  'float a=sn(q*.16+3.)*.5+sn(q*.47)*.3+sn(q*1.9)*.2, d=smoothstep(.52,.80,sn(q*.11+31.)*.6+sn(q*.9+7.)*.4); diffuseColor.rgb*=vec3(1.0,.935,1.0)*mix(vec3(.80,.87,.78),vec3(1.18,1.10,1.18),a)*mix(vec3(1.),' +
  tone +
  ',d)*mix(vec3(.86,.92,.84),vec3(1.16,1.08,1.10),smoothstep(.25,.75,sn(q*.045+11.)*.7+sn(q*.13+5.)*.3))' +
  (mown
    ? '*(.93+.14*smoothstep(-.45,.45,sin((q.x*.42+q.y*.91+sn(q*.21)*.8)*3.6)))*mix(vec3(1.),vec3(1.24,1.20,1.34),smoothstep(.52,.86,sn(q*vec2(.9,1.7)+21.)*.55+sn(q*.33+13.)*.45))*mix(vec3(1.08),vec3(.62,.72,.70),smoothstep(.10,.42,normalize(cameraPosition-vWP).y)*smoothstep(6.,16.,distance(cameraPosition,vWP)))'
    : '') +
  more +
  (wild ? '*mix(vec3(.66,.74,.84),vec3(1.10,1.06,1.30),smoothstep(.30,.70,sn(q*.34+2.)*.6+sn(q*1.3+4.)*.4))' : '');
export const NEAR_BLADES = '*mix(.66,1.+.34*(sn(vWP.xz*4.6)-.5)+.30*(sn(vWP.xz*10.7+9.)-.5),smoothstep(7.,19.5,distance(cameraPosition,vWP)))';
/** kinds that the kit writes into scene.json (mats[].kind) */
const KIND = {
  cable: { cable: true },
  mesh: { mesh: true },
  cloth: { cloth: true },
  leaf: { veg: true, through: '.6' },
  core: { body: true },
  lawn: { veg: true, sod: true, vary: lawnColour({ mown: true }) },
  meadow: { veg: true, sod: true, vary: lawnColour({ wild: true }) },
  ground: { sod: true, vary: lawnColour() },
};
/** everything a surface function may return; the last three are for rooms (rooms.js) */
export const TRAITS = 'cloth veg body vary sink mesh cable through sod even blades leafLight lamp light tint lift fog floorMirror colour shine'.split(
  ' '
);
export const surfaceOf = (name, D) => KIND[D.kind] || {};
