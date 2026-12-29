/** thin high clouds, drawn once into a texture (stereographic view of the upper half of the sky) */
export const CLOUD_FS = `precision highp float; uniform float uCloud; varying vec2 v;
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h31(vec3(i,1.)),h31(vec3(i+vec2(1,0),1.)),f.x),mix(h31(vec3(i+vec2(0,1),1.)),h31(vec3(i+vec2(1,1),1.)),f.x),f.y); }
float fbm(vec2 p){ return .5*vn(p)+.25*vn(p*2.03+3.1)+.125*vn(p*4.1+7.7)+.0625*vn(p*8.3+1.9); }
float fb6(vec2 p){ float a=.5,r=0.; for(int i=0;i<7;i++){ r+=a*vn(p); p=mat2(1.62,1.18,-1.18,1.62)*p+3.7; a*=.56; } return r*.9; }
float cirrus0(vec3 d,float el){ if(uCloud<=0.) return 0.; vec2 q=d.xz/(d.y+.20)*1.5, k0=vec2(dot(q,vec2(.82,.57)),dot(q,vec2(-.57,.82))); float up=smoothstep(.62,.86,el), w=0.; for(int i=0;i<2;i++){ vec2 k=k0*(i==0?vec2(1.,1.55):vec2(1.15,1.2)); k+=.35*vec2(vn(k*1.3+2.),vn(k*1.4+9.)); float big=fb6(k*.9+4.3); w+=(i==0?1.-up:up)*(big+(i==0?.16:.24)*(fb6(vec2(k.x*(i==0?3.2:9.),k.y*(i==0?6.5:15.))+big*(i==0?1.3:3.5))-.5)); }      // broken fair-weather wisps: patches that dissolve into small tufts
  return pow(smoothstep(.50,.80,w),.85)*smoothstep(.62-.22*uCloud,1.02-.22*uCloud,vn(q*.42+5.)*.7+vn(q*1.1+1.)*.3)*smoothstep(.03,.20,el)*min(uCloud,1.)*1.25; }
void main(){ vec2 p=v*2.-1.; float r=dot(p,p); vec3 d=vec3(2.*p.x,max(1.-r,0.),2.*p.y)/(1.+r); gl_FragColor=vec4(cirrus0(d,d.y)); }`;
