// Collects the numbers of the old versions into baseline.json from the last runs of the old version against itself (out/*_old-old.json).      node baseline.mjs
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; const HERE = path.dirname(fileURLToPath(import.meta.url)), out = {}, get = (t, m) => { const f = path.join(HERE, 'out', `${t}_${m}_old-old.json`); if (!fs.existsSync(f)) { console.log('missing: ' + path.basename(f)); return null; } return JSON.parse(fs.readFileSync(f)); };
for (const m of ['hammel', 'carolina-surf']) {
  const o = out[m] = {}, s = get('shaders', m), c = get('scene', m), w = get('walk', m), p = get('pixels', m), b = get('bench', m);
  if (s) o.shaders = Object.fromEntries(['high', 'medium', 'low'].filter(q => s[q]).map(q => [q, { materials: s[q].materials[0], sources: s[q].sources[0], programs: s[q].programs[0], sharedKeyDifferentSource: s[q].clashes[0], exposure: s[q].light }]));
  if (c) o.scene = c; if (w) o.walk = { steps: w.steps, scenarios: Object.fromEntries(Object.entries(w.scenarios).map(([k, v]) => [k, v.steps])) };
  if (p) o.pixels = { views: p.views, noise: { equal: p.equal, max: p.max, mean: p.mean, over2: p.over2, over8: p.over8 }, high: Object.fromEntries(p.rows.filter(r => r.calls && r.name.startsWith('high')).map(r => [r.name.slice(5), { calls: r.calls[0], tris: r.tris[0] }])) };
  if (b) o.bench = { picture: b.counts[0].size, quality: b.quality, counts: b.counts[0], milliseconds: Object.fromEntries(Object.entries(b.times).map(([k, v]) => [k, { value: v.A, again: v.B, eachPair: v.pairs }])) };
}
fs.writeFileSync(path.join(HERE, 'baseline.json'), JSON.stringify(out, null, 1)); console.log('baseline.json written');
