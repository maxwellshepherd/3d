// Corrections for single surfaces and rooms, measured against the listing photos. Rules: docs/house-world.md
// The materials' names say where they are used: gt_ great room, ba_ bathrooms, co_ common rooms, r7_ r8_ r14_ furniture seen in the photo of that number, st_ street side, oc_ ocean side

const WHITE = /white|trim|^doorw|^st_door|^louv/;
// rooms whose walls fall off more strongly away from the windows than the smoothed light maps show; day only
const FAR_WALLS = {
  TH: ' { vec3 wn=inverseTransformDirection(normalize(vNormal),viewMatrix); float far=max(smoothstep(.5,.9,wn.x),.75*smoothstep(24.9,24.3,vWP.x)), E=0.; for(int i=0;i<6;i++){ vec4 P=uLP[i]; if(P.w<.5) break; vec3 l=P.xyz-vWP; float d2=dot(l,l)+.03; l/=sqrt(d2); E+=l.y*l.y*max(l.y,0.)*max(dot(wn,l),0.)/d2; } lmE=mix(lmE*mix(vec3(.93),vec3(.64,.605,.58),far)*mix(.90,1.04,smoothstep(23.8,28.5,vWP.x))+vec3(1.,.90,.77)*min(E,.8)*.62,lmE,uGlow); }',
  GT: ' { float Lo=dot(lmE,vec3(.2126,.7152,.0722)); float up=smoothstep(-.12,-.3,inverseTransformDirection(normalize(vNormal),viewMatrix).y)*(1.-uGlow); float g=mix(1.,pow(clamp(1.12/max(Lo,.03),1.,9.),mix(.74,.42,uMood)),up); lmE*=g; Lo*=g; lmE*=mix(.90*pow(clamp(Lo/1.17,.80,1.05),1.1)*vec3(1.,.995,1.),vec3(1.),uGlow); }',
  GS: ' { float Lo=dot(lmE,vec3(.2126,.7152,.0722)); lmE*=mix(.88*pow(clamp(Lo/1.05,.62,1.1),.8)*vec3(1.,1.,1.02),vec3(1.),uGlow); }',
};
// soft reflections of the two chair rows and of the sofa in the lacquered dining table (positions of GT_dining_chair*, metres)
const TABLE = `
if(inverseTransformDirection(normalize(vNormal),viewMatrix).y>.7){ vec3 I=normalize(vWP-cameraPosition), R=vec3(I.x,-I.y,I.z); float zc=R.z<0.?-2.98:-1.42, t=(zc-vWP.z)/(abs(R.z)<.02?(R.z<0.?-.02:.02):R.z), u=vWP.x+t*R.x, v=vWP.y+t*R.y, su=.025+t*.07, sv=.03+t*.10, c=0.;
 float xs[14]; xs[0]=R.z<0.?32.08:32.17; xs[1]=R.z<0.?31.42:31.43; xs[2]=R.z<0.?30.78:30.72; xs[3]=R.z<0.?29.91:29.95; xs[4]=R.z<0.?29.33:29.25; xs[5]=R.z<0.?28.46:28.54; xs[6]=R.z<0.?27.85:27.83; xs[7]=R.z<0.?27.16:27.12; xs[8]=R.z<0.?26.50:26.42; xs[9]=R.z<0.?25.80:25.74; xs[10]=R.z<0.?25.20:25.03; xs[11]=R.z<0.?24.26:24.26; xs[12]=R.z<0.?23.48:23.52; xs[13]=R.z<0.?22.69:22.72;
 for(int i=0;i<14;i++){ float d=u-xs[i]; c+=1./(1.+exp(clamp((abs(d)-.225)*3./su,-20.,20.))); }
 c*=1./(1.+exp(clamp((v-7.05)*3./sv,-20.,20.)));
 float t2=(-4.5-vWP.z)/min(R.z,-.02), u2=vWP.x+t2*R.x, v2=vWP.y+t2*R.y, so=R.z<0.?1./(1.+exp(clamp((v2-7.0)*3./(.03+t2*.10),-20.,20.)))*smoothstep(25.2,25.8,u2)*smoothstep(31.8,31.2,u2):0.;
 radiance=mix(mix(radiance,vec3(.50,.46,.41)*(2.7*clamp(lmO*1.3,.05,1.2)),so*.7),vec3(.95,.93,.88)*(2.7*clamp(lmO*1.3,.05,1.2)),clamp(c,0.,1.)*.85); }
`;
// the bare bulbs of the card room chandelier, mirrored softly in the black boards
const BULBS = `{ vec3 wn=inverseTransformDirection(normal,viewMatrix), R=reflect(normalize(vWP-cameraPosition),wn), L=vec3(12.40,8.22,-7.29)-vWP; float d=length(L); L/=d; vec2 q=vec2(length(cross(R,L).xz),abs(cross(R,L).y)); float hz=acos(clamp(dot(normalize(R.xz),normalize(L.xz)),-1.,1.)), vt=asin(clamp(R.y,-1.,1.))-asin(clamp(L.y,-1.,1.)); radiance+=vec3(1.,.93,.82)*7.*exp(-hz*hz/.10-vt*vt/.30)*(.35+1.3*smoothstep(.004,.03,dot(diffuseColor.rgb,vec3(.33)))); }`;
// outdoors: the street side and the wall behind the pool get more light back from the ground than was baked
const SIDES =
    'lmE*=mix(vec3(1.),vec3(1.32,1.24,1.10),smoothstep(.6,.95,-wn.x)); float bn=smoothstep(.6,.95,-wn.z)*smoothstep(-1.,1.,vWP.x)*smoothstep(37.,35.,vWP.x)*smoothstep(-10.5,-9.,vWP.z)*step(vWP.z,-8.5); lmE*=mix(vec3(1.),vec3(1.42,1.20,.94),bn);',
  SHINGLE = 'lmE=mix(vec3(dot(lmE,vec3(.2126,.7152,.0722)))*vec3(1.10,1.,.86),lmE,.32);';
const BRUSHED = k => `{ float nv=clamp(dot(normal,normalize(vViewPosition)),0.,1.); diffuseColor.rgb*=${k}; }`; // pile: pale when looked into, dark at grazing angles

export const surfaces = [
  // what the names mean
  [/^(lvp|ba_tile|marbletile|ba_hex)$/, { is: 'floor' }],
  [/^doorw|^st_door/, { is: 'white' }],
  ['st_door', { sun: null }],
  ['louv_sh', { pale: false }],
  [/quartz/, { bright: true, tint: 0.4 }],
  [/^r14_blindw?$/, { is: 'blind' }],
  [/_sh_/, { pale: true }],
  [/chen|cl_|ruffle|paisley|^ba_c_|^bd_(q|cush|streak)|^cg_sh_|^fx_t(rellis|oile)|^co_(navy|tweed|twine)|^gt_(seat|yel)/, { is: 'cloth' }],
  [/^acc_/, { cloth: true, matte: false }],
  [/nk$|_ss|_hood|pewt|stool|_lea$|granite/, { worn: true }],
  [/^st_(hedge|plant|yel)/, { is: 'plant' }],
  [/^oc_(sand|dune)$/, { is: 'sand' }],
  [/^(plaster|oc_(deep|mid|shelf))$/, { caustic: true }],
  [/^(co_honey|co_oakv|gt_table|gt_granite|gt_bargranite|r7_quartz)/, { is: 'polished' }],
  [/^(r14_acr|r7_acrp|r8_tan|gt_lea|gt_(bar)?granite|r7_quartz|co_(slat|barn))/, { glint: true }],
  [/_pokertv$|_oatlit$/, { glowMap: true }],
  [/_pokertv$/, { steady: 0.55 }],
  // how strongly light from one side shines on them
  [/_sh_|cream/, { shine: 0 }],
  [/^r8_tan/, { shine: 0.18, sun: '0.', sunOutside: '0.' }],
  [/^cab|panel|frame|w_champ/, { shine: 0.12 }],
  // outdoors
  [{ inside: false }, { code: { outside: SIDES } }],
  [/shingle/, { code: { outside: SHINGLE + SIDES } }],
  ['extwhite', { twoSided: true, leastOutside: 'uD*.30' }], // outer window stiles are hollow boxes: from indoors one looks into their open back
  ['plaster', { code: { color: '{ float wd=max(-1.28-vWP.y,0.)*4.1+max(-1.04-vWP.y,0.)*.25; diffuseColor.rgb*=exp(-wd*vec3(.80,.150,.105)); }' } }],
  [
    /^(sand|oc_sand|oc_dune)$/,
    {
      code: {
        color:
          '{ float yd=smoothstep(39.,33.,vWP.x)*smoothstep(-31.,-27.,vWP.x); float n1=.5+.25*sin(vWP.x*1.7+2.*sin(vWP.z*1.1))+.25*sin(vWP.z*2.3+1.6*sin(vWP.x*.8)); diffuseColor.rgb*=mix(vec3(1.),mix(vec3(.74,.71,.68),vec3(.94,.92,.90),n1),yd); }',
      },
    },
  ],
  // light falls off quickly inside and down the sides of the hedge
  [
    /^st_hedge14/,
    {
      code: {
        color:
          '{ float zc=vWP.z>-17.5?-13.3:-22.1; vec3 hn=normalize(vec3(0.,clamp((vWP.y-.7)/1.3,-.1,1.),(vWP.z-zc)/2.4)), sd=inverseTransformDirection(normalize(directionalLights[0].direction*(directionalLights[0].color.g+1e-5)+directionalLights[1].direction*directionalLights[1].color.g),viewMatrix); float hl=smoothstep(-.15,.75,dot(hn,sd))*smoothstep(-.2,1.6,vWP.y); diffuseColor.rgb*=mix(vec3(.50,.55,.58),vec3(1.75,1.68,1.50),hl); }',
      },
    },
  ],
  // single things in the rooms
  ['ba_navy', { least: 0.42 }],
  [/plate_w/, { least: 0.36 }],
  [/porcelain/, { tint: 0.4 }],
  [/^porcelain/, { keep: 0.25 }],
  [/^r7_chen/, { code: { normal: BRUSHED('mix(vec3(.50,.46,.42),vec3(1.75,1.80,1.90),nv*nv)') } }],
  [
    /^r7_chen14/,
    { code: { normal: BRUSHED('mix(vec3(.66,.655,.65),vec3(1.60,1.62,1.68),pow(nv,1.35))*mix(1.16,.56,smoothstep(1.6,5.,length(vViewPosition)))') } },
  ],
  [{ room: 'SR', name: /^co_(slat|barn)$/ }, { code: { reflect: BULBS } }],
  // great room
  [/gt_cab|gt_slat|gt_reveal|gt_pine/, { tint: 0.4 }],
  [/^gt_(cab|slat|reveal|pine)$/, { keep: 0.25 }],
  ['gt_cab', { least: '(.70+.34*clamp(inverseTransformDirection(normalize(vNormal),viewMatrix).y,-.8,1.))', leastMood: 1.05 }],
  ['gt_reveal', { least: 0.62, leastMood: 1.05 }],
  ['gt_beam', { least: 0.62 }],
  ['gt_rug', { least: 0.18 }],
  ['gt_cabin', { least: 0.4 }],
  ['gt_oak', { least: 'mix(.13*uCon.y,mix(.26,.42,smoothstep(.35,.7,abs(inverseTransformDirection(normalize(vNormal),viewMatrix).x))),uMood)' }],
  [/^gt_(lea|seam)$/, { least: 'mix(.05,.085,uMood)', leastMood: 4 }],
  ['gt_lea', { dim: 0.5, keep: 0.22, contrast: -0.3, gloss: '2.5*clamp(lmO*1.6,.12,1.)' }],
  [/^gt_chair/, { keep: 0.1, contrast: 0.4, tint: 0.2 }],
  ['gt_yel', { contrast: 0.45 }],
  ['gt_tile', { contrast: 0.35 }],
  ['gt_table', { contrast: 0.9, gloss: 0.45, code: { sheen: TABLE } }],
  [/granite/, { gloss: 0.9, sheen: 0.42, sharp: 0.6 }], // thin veins stay visible at low angles
  [
    /^gt_(hood|ss|ssdk)$/,
    {
      code: {
        radiance:
          '{ vec3 bR=reflect(normalize(vWP-cameraPosition),inverseTransformDirection(normalize(vNormal),viewMatrix)); radiance*=mix(1.,mix(.55,1.9,pow(.5+.5*sin(atan(bR.z,bR.x+1e-4)*3.+.6),2.)),uMood); }',
      },
    },
  ],
  ['gt_cglass', { mirrors: 0.22 }],
  [{ room: 'GT', name: /^(lvp|ba_tile|marbletile|ba_hex)$/ }, { wideGlare: true }],
  [
    { room: 'GT', name: /^ceil|wall|shiplap/ },
    { tint: 0.3, code: { wall: FAR_WALLS.GT } },
  ],
  [
    { room: 'GT', name: 'ceil' },
    { least: 0.24, curve: [0.72, 1.6, 0.24, 0.62, 0.77] },
  ],
  [
    { room: 'GT', name: /wall|shiplap/ },
    { curve: [0.8, 1.6, 0.28, 0.61, 0.83], sun: 'mix(uSunIn,1.,.92)*vec3(.72,.64,.54)' },
  ],
  // bright haze of daylight in the panes
  [
    { room: 'GT', name: 'glass' },
    {
      code: {
        common: 'uniform vec3 uWC;',
        color: 'diffuseColor.rgb=vec3(0.);',
        emissive:
          'totalEmissiveRadiance+=(vec3(1.,.99,.97)*.55+vec3(1.7,1.95,2.2)*smoothstep(8.25,8.40,vWP.y)*step(.8,uBMax.x-vWP.x))*min(uWC.x*.25,1.)*smoothstep(.5,1.,uSeen)*smoothstep(1.1,.8,min(min(vWP.z-uBMin.z,uBMax.z-vWP.z),uBMax.x-vWP.x));',
      },
    },
  ],
  // other rooms
  [{ room: 'TH', name: /^ceil|wall|shiplap/ }, { tint: 0.2 }],
  [{ room: 'TH', name: WHITE }, { tint: 0.2 }],
  [
    { room: 'TH', name: /wall|shiplap/ },
    { lamps: true, code: { wall: FAR_WALLS.TH } },
  ],
  [{ room: 'GS', name: /wall|shiplap/ }, { code: { wall: FAR_WALLS.GS } }],
  [{ room: 'GS', name: 'trim' }, { sun: null }],
  [{ room: 'S3' }, { fill: 0.2 }],
  [{ room: 'G8' }, { fill: 0.22 }],
  [{ room: 'GS' }, { fill: 0.3 }],
  [{ room: 'S3', name: WHITE }, { code: { light: ' lmE*=mix(vec3(1.),vec3(.78,.785,.79),(1.-uGlow)*smoothstep(.25,.6,vWP.y-uBMin.y));' } }],
];
