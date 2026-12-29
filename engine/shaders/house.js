// GLSL of HouseWorld: sky, pool, a line of flames, and how windows and lamps show in floors and polished surfaces
// day picture, sunrise and sunset, night with stars and moon
export const SKY = /* glsl */ `
uniform sampler2D tSky; uniform vec3 uSunDir; uniform float uDay, uDusk, uNight, uTime, uRise;
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float kn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h31(vec3(i,1.)),h31(vec3(i+vec2(1,0),1.)),f.x),mix(h31(vec3(i+vec2(0,1),1.)),h31(vec3(i+vec2(1,1),1.)),f.x),f.y); }
vec3 skyColor(vec3 d, float disc){
  vec3 c=vec3(0.);
  float el=max(d.y,0.);
  if(uDay>0.){
    float a=atan(d.z,d.x), s=atan(uSunDir.z,uSunDir.x);
    vec2 uv=vec2(fract(.5+(a-s)/6.2831853), .5+asin(clamp(max(d.y,.004),-1.,1.))/3.14159265);
    vec3 t=textureLod(tSky,uv,0.).rgb*3.;
    float gl=dot(t,vec3(.2126,.7152,.0722)); t=max(gl+(t-gl)*1.58,0.)*mix(.95,.66,smoothstep(.08,.65,el)); c+=uDay*t;
    float m=max(dot(d,uSunDir),0.);
    c+=uDay*disc*(vec3(1.,.9,.72)*40.*smoothstep(.99988,.99996,m)+vec3(1.,.85,.6)*.5*pow(m,900.));
  }
  if(uDusk>0.){
    vec2 hd=normalize(d.xz+1e-5); float w=mix(.5-.5*hd.x,.5+.5*dot(hd,normalize(uSunDir.xz+1e-5)),uRise);      // afterglow in the west, or sunrise where the sun comes up
    vec3 hor=mix(vec3(.52,.30,.36),vec3(1.25,.50,.16),w*w), mid=mix(vec3(.21,.20,.36),vec3(.42,.27,.33),w), zen=vec3(.045,.07,.17);
    vec3 g=mix(hor,mid,smoothstep(.0,.22,el)); g=mix(g,zen,smoothstep(.12,.75,el));
    if(uRise>0.){ float m=max(dot(d,uSunDir),0.), b=smoothstep(.16,.0,abs(el-.13+.05*sin(d.z*5.+d.x*2.)))*smoothstep(.40,.70,kn(vec2(atan(d.z,d.x)*5.,el*46.)))*.5; vec3 r=mix(mix(vec3(1.05,.66,.46),vec3(1.75,.88,.38),w*w),vec3(.46,.50,.62),smoothstep(.0,.30,el)); r=mix(r,vec3(.16,.25,.46),smoothstep(.15,.85,el)); r+=vec3(1.3,.62,.22)*pow(m,14.)*.55+vec3(1.4,.85,.45)*pow(m,160.)*.9; r=mix(r,vec3(1.35,.72,.50)*(.55+.6*w),b); g=mix(g,r*1.25,uRise); g+=uRise*disc*vec3(1.,.80,.50)*30.*smoothstep(.99985,.99995,m); }
    c+=uDusk*g*.62;
  }
  if(uNight>0.){
    vec3 g=mix(vec3(.014,.020,.036),vec3(.0035,.006,.015),smoothstep(0.,.5,el));
    vec3 q=floor(d*150.), fq=d*150.-q-.5; float r=h31(q); vec3 off=(vec3(h31(q+7.),h31(q+13.),h31(q+29.))-.5)*.6; float st=smoothstep(.9965,1.,r)*smoothstep(.20,.05,length(fq-off))*step(.02,d.y)*1.6;
    g+=disc*st*vec3(.8,.9,1.)*.8*(.7+.3*sin(uTime*2.+r*900.));
    float m=max(dot(d,uSunDir),0.); g+=disc*(vec3(1.,.97,.9)*3.*smoothstep(.99990,.99994,m)+vec3(.25,.3,.4)*.10*pow(m,350.));
    c+=uNight*g;
  }
  return c;
}`;
export const DOME_VS = `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`;
export const DOME_FS =
  SKY +
  `uniform float uOver; float sn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); float a=h31(vec3(i,1.)),b=h31(vec3(i+vec2(1,0),1.)),c=h31(vec3(i+vec2(0,1),1.)),d=h31(vec3(i+vec2(1,1),1.)); return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
varying vec3 vD; uniform vec3 uHaze; void main(){ vec3 d=normalize(vD); vec3 c=skyColor(d,1.); if(uDay>0.&&d.y>0.){ vec2 q=vec2(atan(d.z,d.x)*4.,pow(d.y,.55)*22.); float f=.5*sn(q)+.25*sn(q*2.1+3.)+.125*sn(q*4.3+7.)+.0625*sn(q*9.1); c=mix(c,uHaze*mix(vec3(.80,.82,.87),vec3(1.14,1.12,1.10),smoothstep(.35,.75,f+.25*sn(q*3.+11.)-.12)),uOver*uDay*.80*smoothstep(.36,.62,f)*smoothstep(.0,.03,d.y)*smoothstep(.30,.10,d.y)); }      // low bands of thin cloud over the horizon
 c=mix(c,uHaze,smoothstep(.055,-.01,d.y)*.75); gl_FragColor=vec4(c,1.); }`;
export const NOISE = `
uniform sampler2D tWaves;
vec3 waveN(vec2 p,float s){ vec3 a=texture2D(tWaves,p*.061*s+vec2(uTime*.013,uTime*.009)).xyz+texture2D(tWaves,p*.137*s-vec2(uTime*.017,-uTime*.011)).xyz+texture2D(tWaves,p*.021*s+vec2(-uTime*.004,uTime*.006)).xyz; a=a*2./3.-1.; return normalize(vec3(a.x,a.z*1.0,a.y)); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); float a=h31(vec3(i,1.)),b=h31(vec3(i+vec2(1,0),1.)),c=h31(vec3(i+vec2(0,1),1.)),d=h31(vec3(i+vec2(1,1),1.)); return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
float fbm(vec2 p){ return .5*vn(p)+.25*vn(p*2.03+3.1)+.125*vn(p*4.1+7.7)+.0625*vn(p*8.3+1.9); }`;
// pool: mirrors the house from a cube picture, or from the planar view when one stands close
export const POOL_VS = `varying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
export const POOL_FS =
  SKY +
  NOISE +
  `
varying vec3 vP; uniform vec3 uSunCol,uAmb,uTint,uCubePos; uniform float uJets,uCubeOn,uWall; uniform samplerCube tCube; uniform sampler2D tPl; uniform mat4 uPlM; uniform vec2 uPl;
void main(){ vec3 V=normalize(cameraPosition-vP); vec3 n=waveN(vP.xz,mix(1.5,14.,uJets)); float k=mix(.020,.45,uJets); vec3 N=normalize(vec3(n.x*k,1.,n.z*k)); float ndv=max(dot(N,V),.02); float F=.02+.98*pow(1.-ndv,5.);
 vec3 R=reflect(-V,N); R.y=abs(R.y); vec3 r=skyColor(R,0.);
 if(uPl.x>.5&&abs(vP.y-uPl.y)<.05){ vec4 pc=uPlM*vec4(vP,1.); vec2 pu=clamp(pc.xy/pc.w+N.xz*vec2(.55,.9),.002,.998); r=textureLod(tPl,pu,uJets*3.).rgb; }
 else if(uCubeOn>.5){ vec3 d=R; if(R.x<-.001) d=vP+R*((uWall-vP.x)/R.x)-uCubePos; r=textureCube(tCube,vec3(-d.x,d.yz)).rgb; }
 float sp=pow(max(dot(N,normalize(V+uSunDir)),0.),1400.)*6.; float Fk=mix(1.25,.72,uJets); float a=clamp(F*Fk+mix(.010,.35,uJets),0.,1.); vec3 body=uTint*(uSunCol*.22+uAmb);
 vec3 c=(r*F*Fk+body*mix(.010,.35,uJets))/max(a,1e-3)+uSunCol*sp; gl_FragColor=vec4(c,clamp(a+sp,0.,1.)); }`;
export const FLAME_FS =
  SKY +
  NOISE +
  `varying vec2 vU; uniform float uOn; void main(){ vec2 u=vU; float n=fbm(vec2(u.x*26.,u.y*3.-uTime*2.6)); float n2=vn(vec2(u.x*12.,uTime*1.7)); float h=u.y/(.45+.55*n2); float f=smoothstep(1.,.0,h+n*.9-.15)*smoothstep(0.,.02,u.x)*smoothstep(1.,.98,u.x); vec3 c=mix(vec3(1.4,.30,.03),vec3(1.9,1.2,.45),f*f); gl_FragColor=vec4(c*f*2.4*uOn,f*uOn); }`;
/** windows as bright panels: analytic blurred reflection of up to 8 rectangles (uWA: plane, axis, centre along, centre height; uWB: half sizes, strength) */
export const WINDOW_SHEEN = `
{ vec3 wu=inverseTransformDirection(normalize(vNormal),viewMatrix), wn=normalize(mix(wu,inverseTransformDirection(normal,viewMatrix),.45)), R=reflect(normalize(vWP-cameraPosition),wn); float a2=material.roughness*material.roughness, s=0.;
 for(int i=0;i<8;i++){ vec4 A=uWA[i], B=uWB[i]; if(B.z<=0.) break; bool z=A.y>.5; float rp=z?R.z:R.x, t=(A.x-(z?vWP.z:vWP.x))/(abs(rp)<.015?(rp<0.?-.015:.015):rp); if(t<=.02) continue;
  float su=.03+t*(.24+.40*a2), sv=.02+t*(.12+1.25*a2), u=(z?vWP.x+t*R.x:vWP.z+t*R.z)-A.z, v=vWP.y+t*R.y-A.w; vec4 q=1./(1.+exp(-clamp(1.7*vec4((u+B.x)/su,(u-B.x)/su,(v+B.y)/sv,(v-B.y)/sv),-30.,30.))); s+=B.z*(q.x-q.y)*(q.z-q.w); }
 float FURN=1.; /*FURN*/
 radiance+=uWC*min(s,1.2)*occW; }      // nothing mirrors a window that a table hides : seen from the floor through the planar view, and by how little light reaches the spot

`;
// large furniture between a floor point and the window it would mirror (up to 6 boxes per room), softened with the length the ray runs inside the box
export const FURN = `vec3 iv=1./(R+vec3(1.3e-4)); for(int i=0;i<6;i++){ vec3 a=uWO[i],b=uWQ[i]; if(b.x<=a.x) break; vec3 t0=(a-vWP)*iv,t1=(b-vWP)*iv,lo=min(t0,t1),hi=max(t0,t1); float h=min(hi.x,min(hi.y,hi.z))-max(max(lo.x,max(lo.y,lo.z)),0.); FURN*=1.-.94*smoothstep(-.42,.55,h); }`;
// daylight arriving straight from the panes: each window treated as a small bright rectangle
export const WINDOW_FILL = ` { vec3 fn=inverseTransformDirection(normalize(vNormal),viewMatrix); float e=0.; for(int i=0;i<4;i++){ vec4 A=uWA[i],B=uWB[i]; if(B.z<=0.) break; bool z=A.y>.5; vec2 p=vec2(z?vWP.x:vWP.z,vWP.y), q=mix(clamp(p,A.zw-B.xy,A.zw+B.xy),A.zw,.45); vec3 l=(z?vec3(q.x,q.y,A.x):vec3(A.x,q.y,q.x))-vWP; float d2=dot(l,l)+.02; l/=sqrt(d2); float ar=4.*B.x*B.y; e+=ar*max(dot(fn,l),0.)*(.12+abs(z?l.z:l.x))/(3.14*d2+ar)*min(B.z,1.); } lmE+=uWC*.25*e*KW; } `;
// small bright discs of the downlights in glossy surfaces
export const LAMP_GLINT = ` for(int i=0;i<6;i++){ vec4 P=uLP[i]; if(P.w<.5) break; vec3 w=P.xyz-vWP; float d2=dot(w,w), dn=w.y/sqrt(d2); vec3 l=normalize((viewMatrix*vec4(w,0.)).xyz); float nl=dot(normal,l); if(nl>0.&&dn>0.){ PhysicalMaterial gm=material; gm.roughness=clamp(material.roughness,.10,1.); reflectedLight.directSpecular+=vec3(1.,.95,.87)*uLamp*uSeen*2.6*sqrt(dn)*nl/max(d2,.4)*BRDF_GGX(l,geometryViewDir,normal,gm)*smoothstep(.02,.25,lmO); } }`;
// replaces the room probe on floors: a cone of taps through the mip chain of the mirrored view, longer along the view as on real satin finishes
export const PLANAR_LOOKUP = `
if(uPl.x>.5 && abs(vWP.y-uPl.y)<.05){ vec4 pc=uPlM*vec4(vWP.x,uPl.y,vWP.z,1.); vec2 pu=pc.xy/pc.w; vec3 nw=inverseTransformDirection(normal,viewMatrix); pu+=nw.xz*.035;
 float ro=clamp(material.roughness,.05,1.), lod=clamp(2.1+ro*6.4,0.,6.5); vec2 st=vec2(.004,.030)*ro; vec3 q=vec3(0.); float tw=0.; for(int i=-3;i<=3;i++){ float k=float(i)/3., w=exp(-k*k*1.6); vec2 c=pu+st*vec2((mod(float(i+4),2.)<.5?1.:-1.)*(1.-.5*abs(k))*3.2,k*3.); q+=w*textureLod(tPl,clamp(c,.002,.998),lod).rgb; tw+=w; } q/=tw;
 vec2 e=smoothstep(vec2(0.),vec2(.10,.03),pu)*smoothstep(vec2(0.),vec2(.10,.03),1.-pu); e.x*=uPl.x*2.-1.; occW=mix(1.,mix(.16,1.,smoothstep(.04,.34,dot(textureLod(tPl,clamp(pu,.002,.998),5.6).rgb,vec3(.33)))),clamp(e.x*e.y,0.,1.));
 radiance=mix(radiance,min(q,vec3(6.)),clamp(e.x*e.y,0.,1.)); }
`;
