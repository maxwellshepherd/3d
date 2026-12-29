/** hue-preserving shoulder: white paint in the sun lands near sRGB 240, highlights roll off to white. uFilm: fuller shadows, a long soft shoulder, faintly cool shadows and warm lights */
export const TONEMAP = shadows => `uniform vec3 uGrade; uniform float uSat,uFilm; vec3 CustomToneMapping( vec3 color ) {
 color=max(color*toneMappingExposure*uGrade,0.); float m=max(color.r,max(color.g,color.b))+1e-5;
 float x=m*m*1.06/(m+.055); x=min(x,m); const float A=.60; float f=x<A?x:A+(1.-A)*(1.-exp(-(x-A)/(1.-A)*.92));
 color*=f/m; float g=1.-1./(.45*max(m-f,0.)+1.); color=mix(color,vec3(f),g); float l=dot(color,vec3(.2126,.7152,.0722)); color=max(l+uSat*(color-l),0.);
 if(uFilm>0.){ vec3 c=color; float n=max(c.r,max(c.g,c.b))+1e-5, y=n<.42?.42*pow(n/.42,${shadows}):n; y=y<.52?y:.52+.44*(1.-exp(-(y-.52)/.44))/(1.-exp(-1.09)); c*=y/n; l=dot(c,vec3(.2126,.7152,.0722));
  c*=mix(vec3(.970,.995,1.045),vec3(1.018,1.,.972),smoothstep(.04,.55,l)); color=mix(color,c,uFilm); }
 return clamp(color,0.,1.); }`;
