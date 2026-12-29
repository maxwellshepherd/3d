import { SKY } from './sky.js';
export const FLAME_VS = `varying vec2 vU; varying float vS; void main(){ vU=uv; vec3 c=(modelMatrix*vec4(0.,0.,0.,1.)).xyz; vS=c.x*7.3+c.z*3.1; vec3 r=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0])); vec3 s=vec3(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz),1.); vec3 w=c+r*position.x*s.x+vec3(0.,position.y*s.y,0.); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`;
export const FLAME_FS =
  SKY +
  `varying vec2 vU; varying float vS; uniform float uOn; void main(){ vec2 u=vU; float x=u.x*2.-1.; float t=uTime*1.35+vS; float n=fbm(vec2(x*1.6+vS,u.y*2.2-t*1.9)), n2=vn(vec2(vS,t*1.1)); float sh=x+(.35*(vn(vec2(u.y*2.6-t*1.6,vS))-.5))*u.y*2.; float w=mix(.62,.05,pow(u.y,.8))*(.75+.5*n2); float f=smoothstep(w,w*.25,abs(sh))*smoothstep(1.02,.25,u.y+n*.75-.18)*smoothstep(0.,.05,u.y); vec3 c=mix(vec3(1.5,.30,.04),vec3(2.4,1.5,.55),f*f); gl_FragColor=vec4(c*f*1.9*uOn,0.); }`;
