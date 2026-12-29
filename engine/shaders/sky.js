// the sky (day picture, sunrise and sunset, night with stars and moon, thin clouds) and noise functions that other shaders use
export const SKY = /* glsl */ `
uniform sampler2D tSky; uniform vec3 uSunDir; uniform float uDay, uDusk, uNight, uTime, uRise;
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h31(vec3(i,1.)),h31(vec3(i+vec2(1,0),1.)),f.x),mix(h31(vec3(i+vec2(0,1),1.)),h31(vec3(i+vec2(1,1),1.)),f.x),f.y); }
float fbm(vec2 p){ return .5*vn(p)+.25*vn(p*2.03+3.1)+.125*vn(p*4.1+7.7)+.0625*vn(p*8.3+1.9); }
uniform float uCloud; uniform sampler2D tCloud;
float cirrus(vec3 d,float el){ if(uCloud<=0.) return 0.; return textureLod(tCloud,.5+.5*d.xz/(1.+max(d.y,0.)),0.).r; }      // drawn once by CLOUD_FS (stereographic view of the upper half of the sky)
vec3 skyColor(vec3 d, float disc){
  vec3 c=vec3(0.); float el=max(d.y,0.);
  if(uDay>0.){
    float a=atan(d.z,d.x), s=atan(uSunDir.z,uSunDir.x); vec2 uv=vec2(fract(.5+(a-s)/6.2831853), .5+asin(clamp(max(d.y,.004),-1.,1.))/3.14159265);
    vec3 t=textureLod(tSky,uv,0.).rgb*3.; float gl=dot(t,vec3(.2126,.7152,.0722)); t=max(gl+(t-gl)*1.50,0.)*mix(.95,.66,smoothstep(.08,.65,el)); float mg=max(dot(d,uSunDir),0.); t*=mix(mix(vec3(.50,.565,.70),vec3(.42,.51,.80),smoothstep(.02,.45,el)),vec3(.47,.56,.68),pow(mg,5.)*.85); c+=uDay*t;      // clear north-east summer sky: deeper blue than the scan
    c=mix(c,uDay*vec3(.80,.86,.94)*(.75+.5*mg),cirrus(d,el)*.62); c=mix(c,uDay*vec3(.80,.83,.87)*(.62+.30*smoothstep(.0,.6,el)),clamp(uCloud-1.6,0.,1.)*.96);      // thin high cloud; above 1.6 a closed grey sky
    float m=max(dot(d,uSunDir),0.); c+=uDay*disc*(vec3(1.,.9,.72)*40.*smoothstep(.99988,.99996,m)+vec3(1.,.85,.6)*.5*pow(m,900.));
  }
  if(uDusk>0.){
    vec2 hd=normalize(d.xz+1e-5); float w=clamp(.5+.5*dot(hd,normalize(uSunDir.xz+1e-5)),0.,1.);      // rounding below 0 gave one invalid pixel opposite the sun, which blackened every reflection
    float pw=mix(4.,11.,uRise), m=max(dot(d,uSunDir),0.), b=smoothstep(.16,.0,abs(el-.13+.05*sin(d.z*5.+d.x*2.)))*smoothstep(.40,.70,vn(vec2(atan(d.z,d.x)*5.,el*46.)))*.5;
    vec3 r=mix(mix(vec3(.50,.47,.52),vec3(1.70,.92,.42),pow(w,pw)),mix(vec3(.30,.38,.52),vec3(.62,.58,.54),pow(w,pw)),smoothstep(.0,.24,el)); r=mix(r,vec3(.105,.175,.34),smoothstep(.10,.75,el)); r+=vec3(1.3,.62,.22)*pow(m,14.)*.55+vec3(1.4,.85,.45)*pow(m,160.)*.9; r=mix(r,mix(vec3(1.35,.72,.50),vec3(.95,.74,.62),uRise)*(.45+.7*w),b*mix(1.,.55,uRise));
    r=mix(r,mix(vec3(.98,.70,.66),vec3(.36,.52,.82),smoothstep(.03,.40,el))*mix(1.,.72,smoothstep(.4,.95,el)),uRise*(1.-w)*.92); r=mix(r,mix(vec3(.92,.66,.66),vec3(1.5,.90,.60),w),cirrus(d,el)*.60);      // pink and blue opposite the rising sun, lit cloud
    c+=uDusk*(r*mix(.92,1.25,uRise)*.62+disc*vec3(1.,.72,.40)*26.*smoothstep(.99985,.99995,m));
  }
  if(uNight>0.){
    vec3 g=mix(vec3(.049,.046,.043),vec3(.013,.015,.020),smoothstep(0.,.5,el)); vec2 cp=d.xz/(d.y+.14)*1.1+uTime*.0012; vec2 cq=mat2(.8,.6,-.6,.8)*cp+.22*vec2(sin(cp.y*1.9+1.),sin(cp.x*1.6+2.))+7.; float cl=smoothstep(.12,.98,fbm(cq)+.055*(vn(mat2(.6,.8,-.8,.6)*cq*17.)-.5)+.035*(vn(cq*36.)-.5)), mo=pow(max(dot(d,uSunDir),0.),6.); g+=mix(vec3(.043,.041,.039),vec3(.140,.138,.134),mo)*cl*min(uCloud,1.)*(.74+.26*fbm(cq*2.6+3.))*smoothstep(-.02,.2,el); g+=vec3(.060,.046,.024)*exp(-max(el,0.)*9.)*smoothstep(-.3,.9,d.x)*min(uCloud,1.);      // glow of the town across the bay under the clouds
    vec3 q=floor(d*150.), fq=d*150.-q-.5; float r=h31(q); vec3 off=(vec3(h31(q+7.),h31(q+13.),h31(q+29.))-.5)*.6; float st=smoothstep(.9965,1.,r)*step(cl,.02)*smoothstep(.20,.05,length(fq-off))*step(.02,d.y)*1.6*pow(1.-smoothstep(.0,.16,cl),3.); g+=disc*st*vec3(.8,.9,1.)*.8*(.7+.3*sin(uTime*2.+r*900.));
    float m=max(dot(d,uSunDir),0.); g+=disc*(vec3(1.,.97,.9)*3.*smoothstep(.99990,.99994,m)+vec3(.25,.3,.4)*.10*pow(m,350.)); c+=uNight*g*mix(.22,1.,min(uCloud,1.));
  }
  return dot(c,vec3(1.))<1e4?max(c,0.):vec3(0.);
}`;
export const DOME_VS = `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`;
export const DOME_FS =
  SKY +
  `varying vec3 vD; uniform vec3 uHaze; uniform float uYard; void main(){ vec3 d=normalize(vD); vec3 c=skyColor(d,1.); c=mix(c,uHaze,smoothstep(.075,-.01,d.y)*.72); c*=mix(vec3(1.),vec3(.96,1.03,.98),min(uYard*2.,1.))/(1.+.85*uYard); gl_FragColor=vec4(c,1.); }`;
