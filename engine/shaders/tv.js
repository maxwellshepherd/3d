const NOISE = `uniform float uTime;
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); float a=h31(vec3(i,1.)),b=h31(vec3(i+vec2(1,0),1.)),c=h31(vec3(i+vec2(0,1),1.)),d=h31(vec3(i+vec2(1,1),1.)); return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
float fbm(vec2 p){ return .5*vn(p)+.25*vn(p*2.03+3.1)+.125*vn(p*4.1+7.7)+.0625*vn(p*8.3+1.9); }`;
/** the built-in channel: surf at sunset */
export const TV_FS =
  NOISE +
  `varying vec2 vU; uniform float uOn; void main(){ vec2 u=vU; vec3 c; float hz=.56; float t=uTime;
 if(u.y>hz){ float k=(u.y-hz)/(1.-hz); c=mix(vec3(1.,.62,.36),vec3(.20,.34,.62),pow(k,.6)); c=mix(c,vec3(1.,.8,.62),smoothstep(.5,.8,fbm(vec2(u.x*4.+t*.02,k*7.)))*.55); c+=vec3(1.,.75,.4)*smoothstep(.09,.055,distance(u*vec2(1.78,1.),vec2(1.15,hz+.07))); }
 else { float z=1./(hz-u.y+.02); float w=sin(z*2.2+t*1.4+vn(vec2(u.x*z*.7,z))*4.); c=mix(vec3(.03,.16,.24),vec3(.10,.42,.46),.5+.5*w); c+=vec3(1.,.7,.4)*smoothstep(.93,1.,vn(vec2(u.x*90.,z*9.-t*3.)))*smoothstep(.35,.0,abs(u.x-.65)); c=mix(c,vec3(1.),smoothstep(.72,.95,w)*smoothstep(8.,2.,z)*.85); }
 gl_FragColor=vec4(c*c*uOn*1.5,1.); }`;
