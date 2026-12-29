import { SKY } from './sky.js';
/** window panes: sharp reflection of the surroundings (one picture taken near the main windows, per state; one or two from farther away), a dim room behind */
export const GLASS_VS = `varying vec3 vP,vN; varying vec2 vU; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); vU=uv; gl_Position=projectionMatrix*viewMatrix*w; }`;
/** rooms: from inside a pane is clear and mirrors the room faintly.
 * side: GLSL condition (vP = place, Nf = direction the pane faces) for panes that show the third picture instead of the second */
export const GLASS_FS = ({ side = 'false', rooms = false } = {}) =>
  SKY +
  `
varying vec3 vP,vN; varying vec2 vU; uniform samplerCube tDeckB,tDeckA,tOut,tSouth; uniform vec3 uSunCol,uDeckPos,uHaze; uniform float uState,uTintG,uFog,uShow,uMirK; uniform sampler2D tMir; uniform mat4 uMirM; uniform vec4 uMirP; ${rooms ? 'uniform float uInside; uniform vec3 uInCol;' : ''}
void main(){ 
  vec3 V=normalize(cameraPosition-vP), N=normalize(vN); if(dot(N,V)<0.) N=-N; vec3 Nf=N; float id=dot(floor(N*8.+.5),vec3(.37,.11,.53));      // one value per wall direction; the tilt below changes smoothly, a grid in space broke reflections inside a pane
  vec2 q=abs(N.x)>.7?vP.zy:abs(N.y)>.7?vP.xz:vP.xy; vec3 w=vec3(vn(q*1.7+id*9.)-.5,vn(q*1.3+id*5.+4.)-.5,vn(q*1.5+7.)-.5); N=normalize(N+w*.012+(vec3(vn(q*.45+id*7.+2.),vn(q*.40+id*5.+13.),vn(q*.43+id*3.+29.))-.5)*.014);
  float F=.045+.955*pow(1.-clamp(dot(N,V),0.,1.),5.); F=min(F*1.7+.085,.9);      // two panes, coated
  vec3 R=reflect(-V,N);
  bool sth=${side}; float dk=sth?0.:smoothstep(13.,8.,length((vP-uDeckPos)*vec3(1.,.9,.8))); vec3 rd=vec3(0.),ro; vec3 bx=vP+R*7.-uDeckPos; vec3 Rd=normalize(mix(R,bx,.55)); vec3 f=vec3(-1.,1.,1.);
  ro=sth?textureLod(tSouth,R*f,0.).rgb:textureLod(tOut,R*f,0.).rgb;      // windows of the south side: picture taken on the south lawn
  if(dk>0.){ vec3 A=vec3(0.),B=vec3(0.); if(uState<1.) B=textureLod(tDeckB,Rd*f,0.).rgb; if(uState>0.) A=textureLod(tDeckA,Rd*f,0.).rgb; rd=mix(B,A,uState); }
  vec3 r=mix(ro,rd,dk); if(uMirK>0.&&dot(Nf,uMirP.xyz)>.995&&abs(dot(vP,uMirP.xyz)-uMirP.w)<.075){ vec4 m=uMirM*vec4(vP,1.); vec2 s=m.xy/m.w+w.xy*.012; r=mix(r,texture2D(tMir,clamp(s,.002,.998)).rgb,uMirK); }      // true mirror image for the pane group that fills most of the view
  r=min(r,vec3(6.)); if(N.y<-.7) F*=.35;      // skylight from below: the bright sky drowns the reflection
  if(N.y>.7){ F*=1.25; r=skyColor(normalize(vec3(R.x,max(R.y,.03),R.z)),0.); float g=dot(r,vec3(.3,.6,.1)); r=mix(vec3(g),r,.8); r=mix(r*.55,vec3(1.35,1.38,1.42)*max(g,.02),smoothstep(.36,.66,fbm(R.xz/(R.y+.25)*1.5+vP.xz*.10+5.))*(1.-uNight)); } if(R.y>.02){ vec2 k=R.xz/(R.y+.35)*1.7+vP.xz*.03; r*=mix(1.,.74+.62*smoothstep(.30,.78,fbm(k+3.)),smoothstep(.02,.30,R.y)*(1.-uNight)); } float sp=pow(max(dot(N,normalize(V+uSunDir)),0.),2600.);
  ${rooms ? 'if(uInside>.5){ r=uInCol; F*=.45; }' : ''}
  float a=clamp(F+uTintG${rooms ? '*(1.-.85*uInside)' : ''},0.,1.); vec3 c=r*F+uSunCol*sp*3.*step(.0,dot(N,uSunDir)); float fg=1.-exp(-pow(length(cameraPosition-vP)*uFog,2.)); c=mix(c,uHaze*a,fg); gl_FragColor=vec4(c,a); }`;
