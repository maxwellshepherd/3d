// Wanted differences between the old and the new version: the tests print them with the reason and do not count them. Everything else about the same surfaces is still compared in full.
//   old      runs in the page of the old version first and gives it the wanted change, so that the rest can be compared exactly (--raw leaves it out and shows the full difference)
//   words    shader texts that may differ in the order of their words and in exactly these: [material name, only in the old one, only in the new one]
//   less     shader texts that may have lost something before main(), as long as nothing is new and main() is the same
//   data     gives the old version's list of things (T.model in inpage.js) the wanted change, so that the rest can be compared exactly
//   page     what a visitor sees: a difference of ui.mjs that matches
const TINT =
  'lmE=mix(lmE,dot(lmE,vec3(.3333))*vec3(1.05,1.,.94),(.3+.3*min(uLift,1.))*uDayK*(1.-smoothstep(.02,.30,dot(reflectedLight.directDiffuse,vec3(.3333))/max(dot(diffuseColor.rgb,vec3(.3333)),.05))));';
export const KNOWN = {
  hammel: [
    {
      why: 'Open shade: siding, deck boards and 15 more materials all get the tint of the deck boards at every quality. In the old version they shared one compiled program by accident, and whichever was compiled first decided for all of them',
      old: `const N=/^(siding|sash|soffit|deckb|tread|fitting|railwood|bluestone|fu_wicker|fu_white|gr_bezel|tubwood|tubcover)$/,tint=${JSON.stringify(TINT)};let n=0;for(const [k,m] of house.mats){const [a,b,c]=k.split('|');if(!N.test(a)||b!=='common'||!/^[01]$/.test(c)||m.userData.known)continue;n++;m.userData.known=true;const f=m.onBeforeCompile,p=m.customProgramCacheKey();m.onBeforeCompile=(s,r)=>{f.call(m,s,r);let t=s.fragmentShader;const i=t.search(/#ifdef USE_NORMALMAP_TANGENTSPACE\\s+lmE\\*=/);if(i<0)return;t=t.replace('vec3(1.09,1.,.88),(.6+','vec3(1.05,1.,.94),(.3+');if(!t.includes('vec3(1.05,1.,.94),(.3+'))t=t.slice(0,i).trimEnd()+tint+'\\n'+t.slice(i);s.fragmentShader=t;};m.customProgramCacheKey=()=>p+'known';m.dispose();}return n+' materials';`,
    },
    {
      why: 'The shader text of the dock in the water moved from the engine to the model, which leaves it out by itself where there are no piles',
      words: [[/water/, '#endif x2 #if x2 0 x2 > x2 NP x2', '']],
    },
    { why: 'The new page offers "Automatic" as a quality', page: /Quality |^controls( open)?: only [AB]: quality \|/ },
  ],
  'carolina-surf': [
    {
      why: 'The yaw of a seat is where the visitor looks, as in every other model; it used to point at the back',
      data: M => Object.entries(M).forEach(([k, r]) => k.startsWith('room ') && r.seats?.forEach(s => (s.yaw += 180))),
    },
    { why: 'The television does without the functions for the sky and the waves, which it never called', less: /tv shader|^$/ },
    {
      why: 'The smoothing of edges is the one of Hammel for both: it writes full opacity, which the page does not use',
      words: [[/composer\.passes\.\d+\.m|^$/, 'a c', '( ) , 1_f x2 rgb vec4']],
    },
  ],
};
const count = s => {
  const m = new Map();
  for (const w of s.split(/\s+/)) if (w) m.set(w, (m.get(w) || 0) + 1);
  return m;
};
/** the words that only one of two texts has, wherever they stand */
export function words(a, b) {
  const A = count(a),
    B = count(b),
    one = (X, Y) =>
      [...X]
        .map(([w, n]) => [w, n - (Y.get(w) || 0)])
        .filter(x => x[1] > 0)
        .map(([w, n]) => w + (n > 1 ? ' x' + n : ''))
        .sort()
        .join(' ');
  return [one(A, B), one(B, A)];
}
/** the reason why two shader texts may differ, if there is one */
export function wanted(known, name, a, b) {
  const [x, y] = words(a, b),
    main = s => s.slice(s.indexOf('void main '));
  return known.find(k => k.words?.some(([r, ...w]) => r.test(name) && w[0] === x && w[1] === y) || (k.less?.test(name) && !y && main(a) === main(b)))
    ?.why;
}
