// The same pictures of both versions, compared pixel by pixel.      gpu.sh node pixels.mjs <model> [quick] [--only=text] [--quality=high|medium|low]
// Full size files, high quality, 1280x720; what is compared is the picture in the canvas itself (which may be larger), so nothing is scaled. medium and low: 6 views each.
// Both versions go through the same views in the same order, one after the other (two pages at full size would not fit on every graphics card). The worst views are kept in out/: A | B | difference x 16
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { open, inject, lost, log, flags, wants, finish, model, plan, complaints, sides, closeAll, png, OUT } from './lib.mjs';
const V = plan.views,
  jobs = [
    ['high', wants('quick') ? V.quick : V.full],
    ...(wants('quick')
      ? []
      : [
          ['medium', V.light],
          ['low', V.light],
        ]),
  ]
    .filter(([q]) => !flags.quality || flags.quality === q)
    .map(([q, L]) => [q, L.filter(([n]) => !flags.only || n.includes(flags.only))])
    .filter(j => j[1].length);
if (flags.quality && !jobs.length) jobs.push([flags.quality, V.light]);
/** share of pixels more than 2/255 apart that the old version of a model shows against itself: single pixels far away in the open (sand, surf, dune grass) that change from one start of the page to the next */
const NOISE = { 'carolina-surf': 1e-4 };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pixels-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const srv = http.createServer((q, r) => {
  r.setHeader('Access-Control-Allow-Origin', '*');
  const f = path.join(TMP, path.basename(q.url)),
    w = fs.createWriteStream(f);
  q.pipe(w);
  w.on('finish', () => r.end('ok'));
});
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const sink = `http://127.0.0.1:${srv.address().port}/`;
async function take(side, i, q, L) {
  // a page that loses the graphics card starts again from the first view, so that the order stays the same
  for (let t = 1; ; t++) {
    const p = await open(side, { query: 'quality=' + q, streamed: true, label: 'AB'[i] + ' ' + side }),
      info = [];
    if (i) await inject(p);
    log(`${p.label} ${q}: everything has arrived after ${(p.streamedMs / 1000).toFixed(0)} s`);
    let ok = true;
    // reflections are taken from pictures that show reflections: some rounds until nothing from the time of loading is left in them
    if (!flags.cold) for (const time of ['night', 'sunset', 'sunrise', 'night', 'day']) await p.run(v => __T.go(v), { ...L[0][1], time });
    for (const [k, [n, v]] of L.entries()) {
      const r = await p.run((v, to) => __T.shot(v, to), v, `${sink}${i}_${k}.raw`).catch(e => ({ error: e.message }));
      if (r.error && !/lost|closed|detached/i.test(r.error)) throw new Error(`${p.label}, view "${n}": ${r.error}`);
      if (r.error || r.lost || !r.w) {
        ok = false;
        break;
      }
      info.push(r);
    }
    ok &&= !(await lost(p).catch(() => true));
    const errs = p.errs;
    await p.browser.close().catch(() => {});
    if (ok) {
      log(`${p.label} ${q}: ${L.length} pictures taken`);
      return { info, errs };
    }
    if (t === 3) {
      console.error('the graphics driver dropped the page three times');
      await closeAll();
      process.exit(3);
    }
    log(`${p.label}: the graphics driver dropped the page, starting this side again`);
  }
}
const rows = [];
let bad = 0;
const errs = [[], []];
for (const [q, L] of jobs) {
  const R = [await take(sides[0], 0, q, L), await take(sides[1], 1, q, L)];
  R.forEach((r, i) => errs[i].push(...r.errs));
  for (const [k, [n]] of L.entries()) {
    const [a, b] = [0, 1].map(i => fs.readFileSync(path.join(TMP, `${i}_${k}.raw`))),
      { w, h } = R[0].info[k],
      row = { name: `${q} ${n}`, k };
    if (R[1].info[k].w !== w || R[1].info[k].h !== h) {
      row.max = 255;
      row.mean = 255;
      row.over2 = row.over8 = 1;
      row.note = `other size: ${w}x${h} / ${R[1].info[k].w}x${R[1].info[k].h}`;
      rows.push(row);
      continue;
    }
    let max = 0,
      sum = 0,
      o2 = 0,
      o8 = 0,
      light = 0;
    const N = w * h;
    for (let i = 0; i < N * 4; i += 4) {
      const x = Math.abs(a[i] - b[i]),
        y = Math.abs(a[i + 1] - b[i + 1]),
        z = Math.abs(a[i + 2] - b[i + 2]),
        m = x > y ? (x > z ? x : z) : y > z ? y : z;
      light += a[i + 1];
      if (m) {
        sum += x + y + z;
        if (m > max) max = m;
        if (m > 2) {
          o2++;
          if (m > 8) o8++;
        }
      }
    }
    Object.assign(row, {
      max,
      mean: sum / N / 3,
      over2: o2 / N,
      over8: o8 / N,
      calls: [R[0].info[k].calls, R[1].info[k].calls],
      tris: [R[0].info[k].tris, R[1].info[k].tris],
      exposure: [R[0].info[k].exposure, R[1].info[k].exposure],
    });
    if (light / N < 1 && !/night/.test(n)) row.note = 'the picture of A is black';
    rows.push(row);
    if (max > 0) {
      const o = new Uint8Array(w * 3 * h * 3);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = ((h - 1 - y) * w + x) * 4,
            j = (y * w * 3 + x) * 3;
          for (let c = 0; c < 3; c++) {
            o[j + c] = a[i + c];
            o[j + w * 3 + c] = b[i + c];
            o[j + w * 6 + c] = Math.min(255, Math.abs(a[i + c] - b[i + c]) * 16);
          }
        }
      row.pic = { w: w * 3, h, o };
      {
        const P = rows.filter(r => r.pic).sort((x, y) => y.over2 - x.over2 || y.mean - x.mean);
        for (const r of P.slice(+(flags.keep || 8))) delete r.pic;
      }
    }
  }
}
for (const f of fs.readdirSync(OUT)) if (f.startsWith(`px_${model}_`)) fs.unlinkSync(path.join(OUT, f));
console.log('\n   max    mean   >2/255   >8/255   view');
for (const r of rows) {
  const d = r.max > 0 || r.note;
  console.log(
    `${d ? '*' : ' '} ${String(r.max).padStart(3)} ${r.mean.toFixed(4).padStart(8)} ${(r.over2 * 100).toFixed(3).padStart(7)}% ${(r.over8 * 100).toFixed(3).padStart(7)}%   ${r.name}${r.calls && r.calls[0] !== r.calls[1] ? `   draw calls ${r.calls.join(' -> ')}` : ''}${r.exposure && Math.abs(r.exposure[0] - r.exposure[1]) > 1e-9 ? `   exposure ${r.exposure.map(x => x.toFixed(5)).join(' -> ')}` : ''}${r.note ? '   ' + r.note : ''}`
  );
}
const limit = { max: +(flags.max ?? 2), over2: +(flags.over2 ?? NOISE[model] ?? 0) };
for (const r of rows) if (r.note?.startsWith('other') || (r.max > limit.max && r.over2 > limit.over2)) bad++;
for (const [i, r] of rows
  .filter(r => r.pic)
  .sort((x, y) => y.over2 - x.over2 || y.mean - x.mean)
  .entries()) {
  const f = path.join(OUT, `px_${model}_${String(i).padStart(2, '0')}_${r.name.replace(/[^\w]+/g, '-')}.png`);
  png(f, r.pic.w, r.pic.h, r.pic.o);
  console.log('kept', f);
}
for (const r of rows) delete r.pic;
const top = k => rows.reduce((m, r) => Math.max(m, r[k]), 0);
console.log(
  `\n${rows.length} views, ${rows.filter(r => r.max === 0).length} of them equal in every bit; largest difference ${top('max')}, largest mean ${top('mean').toFixed(4)}, largest share above 2/255 ${(top('over2') * 100).toFixed(3)} %`
);
bad += complaints([{ errs: errs[0] }, { errs: errs[1] }]);
srv.close();
await finish('pixels', bad, {
  views: rows.length,
  equal: rows.filter(r => r.max === 0).length,
  max: top('max'),
  mean: top('mean'),
  over2: top('over2'),
  over8: top('over8'),
  rows,
});
