// The strongest check: are all shaders, material settings, uniform values and lights the same in both versions?
//   gpu.sh node shaders.mjs <model> [high|medium|low] [all] [streamed]      all = the three qualities one after the other (default high); streamed = after all full size files have arrived. Some programs are
//   compiled again then, and where two materials share a program key without sharing their source, the first one decides for both: that can be another one than at the start
// 1 every material (table of the engine, scene, picture effects): GLSL after onBeforeCompile with all chunks filled in, settings, textures by content, uniform values
// 2 every compiled program: its finished source as the driver has it   3 materials that share a program key but not their source   4 lights, exposure and the numbers of every material in many situations
import {
  openPair,
  log,
  flags,
  wants,
  differ,
  sourceDiff,
  pairUp,
  few,
  finish,
  brief,
  model,
  plan,
  complaints,
  sides,
  alive,
  closeAll,
  known,
} from './lib.mjs';
import { words, wanted } from './known.mjs';
const reasons = new Set();
const levels = wants('all') ? ['high', 'medium', 'low'] : [['low', 'medium', 'high'].find(wants) || 'high'],
  out = { sides };
let bad = 0;
const say = (n, what) => {
  if (n) {
    bad += n;
    console.log(`\n${n} ${what}`);
  }
};
for (const q of levels) {
  const P = await openPair({ query: 'quality=' + q, width: 640, height: 360, streamed: wants('streamed') }, { together: !wants('streamed') });
  const N = (out[q] = {});
  // things that are only built when first used
  await Promise.all(
    P.map(p =>
      p.run(async js => {
        await new Function('house', 'T', `return (async()=>{${js}})()`)(house, __T);
        __T.pin();
        house.settle(1);
        __T.pin();
      }, plan.stir)
    )
  );
  // ---------------------------------------------------------------- 1 materials
  const D = await Promise.all(P.map(p => p.run(() => __T.dump()))),
    L = D.map(d => Object.entries(d.mats));
  N.materials = L.map(l => l.length);
  N.sources = D.map(d => new Set(Object.values(d.mats).map(m => m.src)).size);
  log(`${q}: ${N.materials.join(' / ')} materials with ${N.sources.join(' / ')} different shaders`);
  const print = m => [m.src, m.props, m.uni].join(),
    all = L.map(l => l.map(([k, m]) => [k, print(m)])),
    J = pairUp(...all);
  {
    // keys that are written differently: the same kind of material by name, room, atlas
    const left = pairUp(
      J.onlyA.map(i => [L[0][i][1].canon, all[0][i][1]]),
      J.onlyB.map(i => [L[1][i][1].canon, all[1][i][1]])
    );
    J.changed.push(...[...left.changed, ...left.renamed].map(([a, b]) => [J.onlyA[a], J.onlyB[b]]));
    J.onlyA = left.onlyA.map(i => J.onlyA[i]);
    J.onlyB = left.onlyB.map(i => J.onlyB[i]);
  }
  if (J.renamed.length)
    console.log(
      `${J.renamed.length} materials are the same under another key (not counted), such as ${L[0][J.renamed[0][0]][0]} = ${L[1][J.renamed[0][1]][0]}`
    );
  const src = [new Map(), new Map()],
    fetchSrc = async (s, h) => {
      if (!src[s].has(h)) src[s].set(h, await P[s].run(h => __T.source(h), h));
      return src[s].get(h);
    },
    shaders = new Map(),
    other = [];
  let shaderMats = 0;
  for (const [a, b] of J.changed) {
    const [ka, ma] = L[0][a],
      [kb, mb] = L[1][b],
      [ra, rb] = await Promise.all([P[0].run(k => __T.record(k), ka), P[1].run(k => __T.record(k), kb)]);
    if (ma.src !== mb.src && ma.drawn && ma.drawn === mb.drawn) N.asDrawn = (N.asDrawn || 0) + 1;
    else if (ma.src !== mb.src) {
      let real = false;
      for (const s of ['v', 'f'])
        if (ra[s] !== rb[s]) {
          const y = wanted(known, ka, await fetchSrc(0, ra[s]), await fetchSrc(1, rb[s]));
          if (y) {
            reasons.add(y);
            continue;
          }
          real = true;
          const id = s + ra[s] + rb[s];
          (shaders.get(id) || shaders.set(id, { s, a: ra[s], b: rb[s], keys: [] }).get(id)).keys.push(ka);
        }
      shaderMats += real;
    }
    const strip = o => JSON.parse(JSON.stringify(o, (k, v) => (v && typeof v === 'object' && 'tex' in v ? { tex: v.tex } : v))),
      what = [];
    {
      const d = differ(strip(ra.props), strip(rb.props));
      if (d)
        what.push(
          d.at.endsWith('.tex') ? { ...d, at: d.at + ` (${ra.props[d.at.split('.')[0]]?.name} / ${rb.props[d.at.split('.')[0]]?.name})` } : d
        );
    }
    const sa = (await fetchSrc(0, ra.v)) + (await fetchSrc(0, ra.f)),
      sb = (await fetchSrc(1, rb.v)) + (await fetchSrc(1, rb.f)),
      used = (s, k) => new RegExp(`\\b${k}\\b`).test(s);
    for (const k of new Set([...Object.keys(ra.uniforms), ...Object.keys(rb.uniforms)])) {
      if (!used(sa, k) && !used(sb, k)) continue;
      const d = differ(strip({ [k]: ra.uniforms[k] }), strip({ [k]: rb.uniforms[k] }));
      if (d) what.push({ ...d, at: 'uniform ' + d.at });
    }
    if (what.length) other.push([ka, what]);
  }
  if (N.asDrawn)
    console.log(
      `${N.asDrawn} materials have another text of their own but are drawn with the same program text in both (A draws them with the program of another material; not counted)`
    );
  N.shaderDiffs = shaderMats;
  N.valueDiffs = other.length;
  N.unmatched = [J.onlyA.length, J.onlyB.length];
  if (shaders.size) {
    say(shaderMats, `materials with another shader, ${shaders.size} different places:`);
    for (const d of [...shaders.values()].sort((x, y) => y.keys.length - x.keys.length).slice(0, +(flags.show || 8))) {
      const r = sourceDiff(await fetchSrc(0, d.a), await fetchSrc(1, d.b));
      {
        const w = words(await fetchSrc(0, d.a), await fetchSrc(1, d.b));
        console.log(`  words only in A: ${brief(w[0] || 'none')}; only in B: ${brief(w[1] || 'none')}`);
      }
      console.log(
        `  ${d.s === 'v' ? 'vertex' : 'fragment'} shader of ${d.keys.length} materials (${d.keys.slice(0, 4).join(', ')}): word ${r.token} of ${r.tokens.join(' / ')}, ${r.changed.join(' / ')} words changed\n    A ${r.a}\n    B ${r.b}`
      );
    }
  }
  if (other.length) {
    say(other.length, 'materials with other settings or uniform values:');
    few(
      other,
      ([k, w]) =>
        `${k}: ` +
        w
          .slice(0, 4)
          .map(d => `${d.at}: ${brief(d.a, 90)} -> ${brief(d.b, 90)}`)
          .join('; ')
    );
  }
  if (J.onlyA.length) {
    say(J.onlyA.length, 'materials only in A:');
    few(J.onlyA, i => L[0][i][0]);
  }
  if (J.onlyB.length) {
    say(J.onlyB.length, 'materials only in B:');
    few(J.onlyB, i => L[1][i][0]);
  }
  // ---------------------------------------------------------------- 3 key clashes
  const sig = c => c.how + [...c.src].sort().join();
  N.clashes = D.map(d => d.clashes.length);
  {
    const old = new Set(D[0].clashes.map(sig)),
      fresh = D[1].clashes.filter(c => !old.has(sig(c)));
    if (D[0].clashes.length) {
      console.log(`\nA itself has ${D[0].clashes.length} cases of one program key for different shaders (not counted):`);
      few(D[0].clashes, c => `${c.how}: ${c.sets.map(s => s.join(', ')).join('  <>  ')}`, 4);
    }
    if (fresh.length) {
      say(fresh.length, 'cases in B of one program key for different shaders:');
      few(fresh, c => `${c.how}: ${c.sets.map(s => s.join(', ')).join('  <>  ')}`);
    }
  }
  // ---------------------------------------------------------------- 2 programs
  const G = await Promise.all(P.map(p => p.run(() => __T.programs())));
  if (known.some(k => k.old)) {
    // the wanted change was made after loading: programs that nothing uses any more, left over from the loading, cannot match
    N.leftover = G.map(g => g.filter(p => !p.now).length);
    G.forEach((g, i) => (G[i] = g.filter(p => p.now)));
    console.log(`programs from the time of loading that nothing uses any more, not compared: ${N.leftover.join(' / ')}`);
  }
  N.programs = G.map(g => g.length);
  {
    const one = l => [...new Map(l.map(p => [p.v + p.f, p])).values()];
    G.forEach((l, i) => (G[i] = one(l)));
    N.texts = G.map(l => l.length);
    const g = G.map(l => l.map(p => [p.name, p.v + p.f])),
      j = pairUp(...g);
    log(`${q}: ${N.programs.join(' / ')} compiled programs with ${N.texts.join(' / ')} different texts, ${j.same + j.renamed.length} the same`);
    if (N.programs[1] > N.programs[0]) say(1, `more compiled programs: ${N.programs.join(' -> ')}`);
    {
      const k = [];
      for (const [a, b] of j.changed) {
        let y = true;
        for (const s of ['v', 'f'])
          if (G[0][a][s] !== G[1][b][s]) y &&= wanted(known, G[0][a].name, await fetchSrc(0, G[0][a][s]), await fetchSrc(1, G[1][b][s]));
        y ? reasons.add(y) : k.push([a, b]);
      }
      j.changed = k;
    }
    N.programDiffs = j.changed.length + j.onlyA.length + j.onlyB.length;
    if (N.programDiffs) {
      say(N.programDiffs, 'compiled programs that differ:');
      for (const [a, b] of j.changed.slice(0, +(flags.show || 4))) {
        const s = G[0][a].f !== G[1][b].f ? 'f' : 'v',
          r = sourceDiff(await fetchSrc(0, G[0][a][s]), await fetchSrc(1, G[1][b][s]));
        console.log(`  ${G[0][a].name} ${s === 'f' ? 'fragment' : 'vertex'}\n    A ${r.a}\n    B ${r.b}`);
      }
      few(j.onlyA, i => 'only in A: ' + G[0][i].name, 6);
      few(j.onlyB, i => 'only in B: ' + G[1][i].name, 6);
    }
  }
  // ---------------------------------------------------------------- 4 light in every situation; nothing needs to be drawn for that
  await Promise.all(P.map(p => p.run(() => __T.noDraw(true))));
  const lightDiffs = [],
    valueDiffs = [];
  let n = 0;
  N.light = {};
  for (const [name, v] of Object.entries(plan.lights)) {
    const R = await Promise.all(
      P.map(p =>
        p.run(
          async (name, v) => {
            await __T.go(v);
            return { light: __T.light(), mats: await __T.keep(name) };
          },
          name,
          v
        )
      )
    );
    n++;
    N.light[name] = R[0].light.exposure;
    for (const k of ['exposure', 'bias', 'clear', 'fog', 'lights', 'uniforms']) {
      const x = R[0].light[k],
        y = R[1].light[k];
      for (const q of k === 'uniforms' ? new Set([...Object.keys(x), ...Object.keys(y)]) : [null]) {
        const d = q ? differ(x[q], y[q], 1e-6, q) : differ(x, y, 1e-6, k);
        if (d) lightDiffs.push([name, d]);
      }
    }
    const m = pairUp(...R.map(r => Object.entries(r.mats)));
    for (const [a, b] of m.changed.slice(0, 200)) {
      const k = Object.keys(R[0].mats)[a],
        [x, y] = await Promise.all(P.map(p => p.run((n, k) => __T.values(n, k), name, k))),
        d = differ(x, y);
      if (d) valueDiffs.push([name, k, d]);
    }
    if (m.changed.length > 200) valueDiffs.push([name, `${m.changed.length - 200} more materials`, { at: '', a: '', b: '', size: 0 }]);
  }
  await Promise.all(P.map(p => p.run(() => __T.noDraw(false))));
  log(`${q}: light compared in ${n} situations`);
  N.lightDiffs = lightDiffs.length;
  N.situationDiffs = valueDiffs.length;
  if (lightDiffs.length) {
    say(lightDiffs.length, 'differences of light and picture settings:');
    few(lightDiffs, ([n, d]) => `${n}: ${d.at}: ${brief(d.a)} -> ${brief(d.b)}`);
  }
  if (valueDiffs.length) {
    say(valueDiffs.length, 'material values that differ in some situation:');
    few(valueDiffs, ([n, k, d]) => `${n}: ${k}: ${d.at}: ${brief(d.a, 80)} -> ${brief(d.b, 80)}`);
  }
  await alive(P);
  bad += complaints(P);
  await closeAll();
}
for (const y of reasons) console.log('wanted, not counted: ' + y);
await finish('shaders', bad, out);
