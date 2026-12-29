// Open sea with rollers that break on a beach. The land lies at smaller x; shore = x of the waterline
import { SKY, NOISE } from './house.js';
const SURF = shore => `
const float SHORE=${shore.toFixed(2)};
float roller(vec2 p,out float br){ float x=p.x-SHORE; float w=vn(p*vec2(.012,.018)+uTime*.02)*3.+vn(p*vec2(.03,.05))*1.1; float ph=x*.235*(1.+6./(x+22.))+uTime*.72+w; float c=.5+.5*sin(ph); float amp=.10+1.0*smoothstep(150.,55.,x)*smoothstep(-6.,30.,x)*(.55+.6*vn(vec2(p.y*.02,floor((ph-1.57)/6.2831)))); float s=pow(c,mix(2.,5.,smoothstep(120.,40.,x))); br=s*smoothstep(75.,30.,x)*smoothstep(-8.,4.,x); return s*amp; }`;
export const OCEAN_VS = shore =>
  SKY +
  NOISE +
  SURF(shore) +
  `varying vec3 vP; varying float vB; void main(){ vec4 w=modelMatrix*vec4(position,1.); float b; w.y+=roller(w.xz,b); vB=b; float x=w.x-SHORE; w.y+=.16*sin(uTime*.45+vn(w.xz*.02)*4.)*smoothstep(30.,-2.,x); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
export const OCEAN_FS = shore =>
  SKY +
  NOISE +
  SURF(shore) +
  `
float edgeB(float x){ return smoothstep(14.,3.,x); }      // the last metres before the sand stay white
varying vec3 vP; varying float vB; uniform vec3 uHaze,uSunCol,uAmb;
void main(){
  vec3 V=normalize(cameraPosition-vP); float dist=length(cameraPosition-vP); float x=vP.x-SHORE;
  vec3 T=normalize(cross(dFdy(vP),dFdx(vP))); if(T.y<0.)T=-T; vec3 n=waveN(vP.xz,.55); float fl=1./(1.+dist*.006); vec3 N=normalize(T*vec3(1.6,1.,1.6)+vec3(n.x,0.,n.z)*(.18+.65*fl));
  float ndv=max(dot(N,V),.02); float F=.02+.98*pow(1.-ndv,5.); F=min(F,mix(.38,.15,smoothstep(60.,900.,dist)));
  vec3 R=reflect(-V,N); R.y=abs(R.y)+.02; vec3 refl=skyColor(normalize(R),0.);
  float depth=smoothstep(-2.,70.,x); vec3 body=mix(vec3(.25,.31,.29),vec3(.030,.128,.155),depth); body=mix(body,vec3(.010,.076,.140),smoothstep(45.,300.,x));
  body+=vec3(.10,.30,.24)*vB*.55; vec3 light=uSunCol*.30+uAmb; vec3 c=mix(body*light*1.12,refl,F);
  vec3 H=normalize(V+uSunDir); c+=uSunCol*pow(max(dot(N,H),0.),420.)*2.2;
  float f=fbm(vP.xz*vec2(1.1,.8)+vec2(uTime*.35,0.)), f2=fbm(vP.xz*vec2(3.1,2.3)-uTime*.1);
  float foam=smoothstep(.42,.95,vB*1.15+f*.35-.12)*smoothstep(.18,.5,f2+.12);
  float trail=smoothstep(62.,4.,x)*smoothstep(.31,.53,f+.12*sin(x*.33+uTime*.6+2.5*vn(vP.xz*vec2(.02,.035))))*.92; float bar=smoothstep(20.,34.,x)*smoothstep(125.,80.,x); trail=max(trail,bar*smoothstep(.33,.53,f+.16*vn(vP.xz*vec2(.05,.012)+uTime*.05))*.85); trail*=mix(.22,1.,smoothstep(.30,.62,vn(vec2(x*.17-uTime*.05+2.*vn(vP.xz*vec2(.03,.05)),vP.z*.016+4.))+.16*edgeB(x)));
  float sw=x+2.6*sin(uTime*.45+vn(vP.xz*.02)*4.)+3.2*vn(vec2(vP.z*.12,uTime*.05)); float edge=smoothstep(4.2,2.2,sw)*smoothstep(.2,.55,f2+.15);
  foam=clamp(foam+trail+edge,0.,1.); foam*=smoothstep(900.,200.,dist)*.92+.08;
  c=mix(c,vec3(.92,.95,.96)*light*(.74+.42*smoothstep(.15,.6,f2)),foam);
  float al=smoothstep(-.2,1.6,sw)*mix(.55,1.,smoothstep(0.,16.,x)); al=max(al,foam*smoothstep(-.6,.6,sw));
  c=mix(c,uHaze,1.-exp(-pow(dist*.00016,1.5)));
  gl_FragColor=vec4(c,al);
}`;
