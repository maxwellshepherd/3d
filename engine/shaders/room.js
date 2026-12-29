// light effects of indoor surfaces (engine/light/rooms.js)

/** the floor one stands on mirrors the room: a cone of taps through the small mirrored picture, longer along the view as on real satin finishes. Changes vec3 rr */
export const FLOOR_MIRROR = `
if(uPl.x>.5 && abs(vWP.y-uPl.y)<.05){ vec4 pc=uPlM*vec4(vWP.x,uPl.y,vWP.z,1.); vec2 pu=pc.xy/pc.w+wN.xz*.035;
 float ro=clamp(material.roughness,.05,1.), lod=clamp(2.1+ro*6.4,0.,6.5); vec2 st=vec2(.004,.030)*ro; vec3 q=vec3(0.); float tw=0.; for(int i=-3;i<=3;i++){ float k=float(i)/3., w=exp(-k*k*1.6); vec2 c=pu+st*vec2((mod(float(i+4),2.)<.5?1.:-1.)*(1.-.5*abs(k))*3.2,k*3.); q+=w*textureLod(tPl,clamp(c,.002,.998),lod).rgb; tw+=w; } q/=tw;
 vec2 e=smoothstep(vec2(0.),vec2(.10,.03),pu)*smoothstep(vec2(0.),vec2(.10,.03),1.-pu); e.x*=uPl.x*2.-1.;
 rr=mix(rr,min(q,vec3(6.)),clamp(e.x*e.y,0.,1.)); }`;

/** where the light comes from: three factors per texel, along three directions round the surface (docs/format.md). Changes e0, e1, e2; keeps the main direction for a soft highlight in sL, sK */
export const DIRECTION = shine => `
{ vec3 gn=normalize(nonPerturbedNormal), d0=dFdx(-vViewPosition), d1=dFdy(-vViewPosition); vec2 s0=dFdx(vL), s1=dFdy(vL); vec3 p1=cross(d1,gn), p0=cross(gn,d0), T=p1*s0.x+p0*s1.x, B=-(p1*s0.y+p0*s1.y); float tl=dot(T,T), bl=dot(B,B);
 if(tl>0.&&bl>0.){ T*=inversesqrt(tl); B*=inversesqrt(bl); vec3 t=vec3(dot(normal,T),dot(normal,B),dot(normal,gn)), qD=texture2D(uDirD,vL).rgb*uDirK, qL=uLampL>0.?texture2D(uDirL,vL).rgb*uDirK:vec3(1.);
  vec3 w=max(vec3(.8164966*t.x+.5773503*t.z,-.4082483*t.x+.7071068*t.y+.5773503*t.z,-.4082483*t.x-.7071068*t.y+.5773503*t.z),0.); w*=w; w/=max(dot(w,vec3(1.)),1e-4);
  float a1=dot(e0*uSkyL+e1*uSunL,vec3(.33)), a2=dot(e2,vec3(.33))*uLampL; float kD=clamp(dot(w,qD),0.,3.); e0*=kD; e1*=kD; e2*=clamp(dot(w,qL),0.,3.);
  ${shine ? 'vec3 q=(qD*a1+qL*a2)/(a1+a2+1e-5); sL=normalize(T*(.8164966*q.x-.4082483*(q.y+q.z))*1.7+B*(.7071068*(q.y-q.z))*1.7+gn*.5773503); sK=.22;' : ''} } }`;
