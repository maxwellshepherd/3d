// The dock mirrored in the bay: piles, frame, boat lift, boat and roof as simple shapes, met by a ray from the water
import * as THREE from 'three';
const V4 = p => new THREE.Vector4(...p);
const decl = n => `#define NP ${n}
uniform vec4 uPile[NP],uDock;      // piles: x, z, radius, top. dock: foot of the pier (x, z) and its direction
float slab(vec3 o,vec3 d,vec3 a,vec3 b){ vec3 q=1./(d+vec3(1e-5)), u=(a-o)*q, v=(b-o)*q, l=min(u,v), h=max(u,v); float n=max(max(l.x,l.y),l.z), f=min(min(h.x,h.y),h.z); return f>max(n,0.)?max(n,0.):1e9; }
float oval(vec2 o,vec2 d,vec2 c,vec2 r){ vec2 p=(o-c)/r, q=d/r; float a=dot(q,q), b=dot(p,q), k=b*b-a*(dot(p,p)-1.); return k<0.||b>0.?1e9:max((-b-sqrt(k))/a,0.); }
/** what the ray from the water meets at the dock: colour, w = 1 when something is there */
vec4 dockHit(vec3 p,vec3 d,vec3 L){ float t=1e9; vec3 c=vec3(0.); float n=length(d.xz)+1e-5; vec2 h=d.xz/n; float sl=d.y/n;
  for(int i=0;i<NP;i++){ vec4 q=uPile[i]; vec2 e=q.xy-p.xz; float s=dot(e,h); if(s>0.&&s<t&&abs(e.x*h.y-e.y*h.x)<q.z){ float y=p.y+sl*s; if(y<q.w){ t=s; c=mix(vec3(.030,.030,.018),vec3(.27,.27,.17),smoothstep(-8.6,-7.6,y)); if(y>q.w-.02) c=vec3(.75); } } }
  mat2 m=mat2(uDock.z,uDock.w,-uDock.w,uDock.z); vec2 o2=(p.xz-uDock.xy)*m/.3048, d2=h*m; vec3 o=vec3(o2.x,p.y/.3048,-o2.y), r=vec3(d2.x,sl,-d2.y); float k;
  k=slab(o,r,vec3(49.,-21.9,-2.3),vec3(104.7,-21.,2.3))*.3048; if(k<t){ t=k; c=vec3(.040,.028,.018); }
  k=slab(o,r,vec3(119.,-29.5,-4.2),vec3(141.4,-26.,4.))*.3048; if(k<t){ t=k; c=mix(vec3(.02),vec3(.36),step(-26.5,o.y+r.y*k/.3048)); }
  k=slab(o,r,vec3(121.,-25.1,5.9),vec3(132.6,-24.6,21.))*.3048; if(k<t){ t=k; c=abs(r.y)>.01&&o.y+r.y*k/.3048<-25.05?vec3(.025):vec3(.40); }
  k=oval(o.xz,r.xz,vec2(116.,-11.6),vec2(18.8,4.75)); if(k<1e8){ float w=clamp((o.y+r.y*k+29.)/4.,0.,1.); k=oval(o.xz,r.xz,vec2(117.4-1.4*w,-11.6),vec2(mix(16.2,18.8,w),mix(3.7,4.75,w))); float y=o.y+r.y*k; if(k*.3048<t&&y<-24.7){ t=k*.3048; c=mix(vec3(.30),vec3(.012,.028,.085),smoothstep(-28.85,-28.75,y)); c=mix(c,vec3(.80),smoothstep(-25.4,-25.2,y)); } }
  k=oval(o.xz,r.xz,vec2(117.5,-11.6),vec2(8.5,4.)); { float y=o.y+r.y*k; if(k*.3048<t&&y<-20.6){ t=k*.3048; c=mix(vec3(.10,.14,.16),vec3(.8),smoothstep(-21.2,-21.,y)+1.-smoothstep(-23.6,-23.4,y)); } }
  return vec4(c*L,step(t,1e8)); }`;
const reflect = `  { vec3 q=reflect(-V,normalize(N*vec3(.6,1.,.6))); q.y=abs(q.y)+.01; float n=length(q.xz)+1e-4, hx=q.x/n; if(hx<-.12&&off<90.){ float t=(max(off,0.)+3.)/-hx, z=vP.z+q.z/n*t, y=q.y/n*t, top=5.6+4.2*vn(vec2(z*.10,3.))+1.6*vn(vec2(z*.45,7.)); vec3 b=mix(vec3(.17,.16,.135),vec3(.030,.044,.017)*(.6+.9*vn(vec2(z*.7,y*.9))),smoothstep(.7,1.6,y)); refl=mix(refl,b*(uSunCol*.22+uAmb),smoothstep(top+.8,top-.8,y)*smoothstep(90.,45.,off)*.92); } }      // the planted bank and its stones, seen in the water from the dock
  if(distance(vP.xz,uDock.xy+uDock.zw*26.)<48.){ vec3 q=reflect(-V,normalize(N*vec3(.55,1.,.55))); q.y=abs(q.y); vec4 h=dockHit(vP,q,uSunCol*.16+uAmb); refl=mix(refl,h.rgb,h.w*.94); }`;
/** for the engine's water: extra uniforms and GLSL */
export function water(world) {
  const D = world.M.dock,
    n = D?.piles?.length;
  return n ? { uniforms: { uPile: { value: D.piles.map(V4) }, uDock: { value: V4([...D.o, ...D.ax]) } }, decl: decl(n), reflect } : {};
}
