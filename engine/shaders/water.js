import { SKY } from './sky.js';
/** calm bay: wind ripples in patches, colour by depth and view angle, no surf. tShore: x of the shore line by z */
export const WATER_VS = `varying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
/** decl, reflect: GLSL of a model for what stands in or beside the water and is mirrored in it (changes vec3 refl) */
export const WATER_FS = ({ decl = '', reflect = '' } = {}) =>
  SKY +
  `
uniform sampler2D tWaves,tShore; uniform vec3 uHaze,uSunCol,uAmb,uWater; uniform float uFog; varying vec3 vP;
vec3 tx(vec2 p){ return texture2D(tWaves,p).xyz*2.-1.; }
${decl}
void main(){
  vec3 V=cameraPosition-vP; float dist=length(V); V/=dist; float sx=texture2D(tShore,vec2((vP.z+120.)/240.,.5)).r, off=vP.x-sx;
  vec2 p=vP.xz; vec3 a=tx(p*.085+vec2(-uTime*.020,uTime*.013))+tx(p*.21+vec2(-uTime*.031,-uTime*.017))+tx(p*.017+vec2(-uTime*.004,uTime*.003))*.8; if(dist<32.) a+=tx(p*1.7+vec2(uTime*.07,-uTime*.05))*.55*smoothstep(32.,8.,dist); if(dist<70.) a+=tx(p*.62+vec2(-uTime*.05,uTime*.04))*.7*smoothstep(70.,20.,dist);
  float gust=.45+.75*smoothstep(.32,.68,fbm(p*vec2(.0052,.0021)+uTime*.006)); float k=.115*gust*mix(1.,.55,smoothstep(150.,2500.,dist))*mix(.55,1.,smoothstep(-1.,18.,off+4.));
  vec3 N=normalize(vec3(a.x*k,1.,a.y*k)); float ndv=max(dot(N,V),.0);
  // rough water seen at a flat angle shows its facing slopes: reflects higher sky, weaker
  float F=.02+.98*pow(1.-max(ndv,.02),5.)/(1.+22.*k*smoothstep(0.,.35,1.-V.y)*.55); F=min(F,.62);
  vec3 R=reflect(-V,N); R.y=abs(R.y)+.05+.16*k*8.*smoothstep(40.,900.,dist); vec3 refl=skyColor(normalize(R),0.);
${reflect}
  // close by one sees each ripple: the side turned to the viewer shows the dark water, the far side the bright sky
  float rp=dot(vec2(a.x,a.y),normalize(V.xz+1e-4))*smoothstep(60.,6.,dist); refl*=1.-clamp(rp*.55,-.7,.45); F*=1.-clamp(rp*.60,-1.1,.55);
  float dep=max(off,0.); vec3 body=mix(vec3(.105,.120,.085),vec3(.014,.042,.060),smoothstep(0.,5.,dep)); body=mix(body,vec3(.006,.025,.056),smoothstep(3.,22.,dep)); body*=1.+.55*(fbm(p*.33+a.xy*.25)-.5)*smoothstep(80.,10.,dist)-.30*clamp(rp,-1.,1.); vec3 light=uSunCol*.30+uAmb; vec3 c=mix(body*light,refl,F);
  vec3 Hv=normalize(V+uSunDir); float s=pow(max(dot(N,Hv),0.),mix(900.,260.,smoothstep(20.,600.,dist))); c+=uSunCol*s*mix(2.4,1.3,smoothstep(20.,600.,dist));
  // boats' and lamps' lights are far too weak to matter by day. thin line of foam and wet edge at the stones
  float e=off+.25*sin(uTime*.6+vP.z*.4)+.8*vn(vP.xz*.8); float foam=smoothstep(.9,.2,abs(e-.6))*smoothstep(.42,.7,fbm(vP.xz*2.2-uTime*.07)); c=mix(c,vec3(.7,.74,.75)*light,foam*.55);
  float al=smoothstep(-.6,2.2,off+.25*sin(uTime*.6+vP.z*.4)); c=mix(c,uHaze,1.-exp(-pow(dist*uFog,2.)));
  gl_FragColor=vec4(c,al);
}`;

/** pond, pool or basin: small ripples, mirrors the garden, looks clear from above and like a mirror at a flat angle. A bottom built in the model shows through */
export const STILL_FS =
  SKY +
  `
uniform sampler2D tWaves; uniform samplerCube tOut; uniform vec3 uHaze,uSunCol,uAmb,uDeep; uniform float uFog,uClear,uRipple; varying vec3 vP;
vec3 tx(vec2 p){ return texture2D(tWaves,p).xyz*2.-1.; }
void main(){
  vec3 V=cameraPosition-vP; float dist=length(V); V/=dist; vec2 p=vP.xz; vec3 a=tx(p*.16+vec2(-uTime*.010,uTime*.007))+tx(p*.43+vec2(uTime*.013,-uTime*.011))*.6+tx(p*1.3+vec2(-uTime*.02,uTime*.017))*.35*smoothstep(24.,5.,dist);
  float k=uRipple*(.35+.65*smoothstep(.3,.7,vn(p*.5+uTime*.05))); vec3 N=normalize(vec3(a.x*k,1.,a.y*k)); float ndv=max(dot(N,V),.02), F=.02+.98*pow(1.-ndv,5.);
  vec3 R=reflect(-V,N); R.y=max(abs(R.y),.02); vec3 refl=mix(textureLod(tOut,R*vec3(-1.,1.,1.),0.).rgb,skyColor(R,0.),smoothstep(.55,.9,R.y));
  vec3 body=uDeep*(uSunCol*.30+uAmb)*(1.+.25*a.x*k*8.), c=mix(body,min(refl,vec3(6.)),F); float s=pow(max(dot(N,normalize(V+uSunDir)),0.),900.); c+=uSunCol*s*2.;
  float al=mix(1.-uClear*ndv,1.,F); c=mix(c,uHaze,1.-exp(-pow(dist*uFog,2.))); gl_FragColor=vec4(c,al);
}`;
