// Shared by all tests: starts the browser on the real graphics card, opens the old and the new version of a model, waits until everything has arrived, collects complaints of the page.
//   node <test>.mjs <model> [options]      always through the GPU lock:  gpu.sh node <test>.mjs hammel
//   old and new      new = this repository, old = another checkout of it, by default /ref/3d on the web server (test/reference.sh makes it); --old=/path names another one
//   --frozen         old = the version of Carolina Surf or Hammel from before this repository
//   --old-old        compare the old version with itself (noise floor)          --sides=new,new  any pair
//   --raw            with --frozen: count the wanted differences of known.mjs too
//   --inject='js'    run a script in the second page before the comparison; the test must then report it (selftest.mjs)
//   BASE=http://localhost:8130 is a web server whose root holds both 3d/ and ref/
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { KNOWN } from './known.mjs';
import { general } from './parts.js';
import { load } from './node.mjs';
if (!process.env.GPU_LOCK_HELD) {
  console.error('start this through the GPU lock (gpu.sh node ' + path.basename(process.argv[1]) + ' ...): one GPU job at a time');
  process.exit(2);
}
export const HERE = path.dirname(fileURLToPath(import.meta.url)),
  OUT = path.join(HERE, 'out'),
  BASE = process.env.BASE || 'http://localhost:8130';
fs.mkdirSync(OUT, { recursive: true });
/** the first versions of two models, from before this repository: --frozen compares with them (known.mjs lists what is meant to differ) */
const FROZEN = { 'carolina-surf': '/ref/house/', hammel: '/ref/hammel/' };
const ROOT = path.join(HERE, '..');
const raw = process.argv.slice(2);
export const flags = Object.fromEntries(
    raw
      .filter(a => a.startsWith('--'))
      .map(a => {
        const [k, ...v] = a.slice(2).split('=');
        return [k, v.length ? v.join('=') : true];
      })
  ),
  words = raw.filter(a => !a.startsWith('--'));
export const model = words[0],
  FOLDER = path.join(ROOT, 'models', model || '');
if (!model || !fs.existsSync(path.join(FOLDER, 'model.js'))) {
  console.error('which model? ' + fs.readdirSync(path.join(ROOT, 'models')).join(' | '));
  process.exit(2);
}
if (flags.frozen && !FROZEN[model]) {
  console.error('there is no frozen version of ' + model);
  process.exit(2);
}
/** what to look at: models/<id>/test.js, and the general plan for everything it leaves out */
const own = path.join(FOLDER, 'test.js'),
  scene = ['scene.json', 'house.json'].map(f => path.join(FOLDER, 'assets', f)).find(f => fs.existsSync(f));
export const plan = {
  ...general(JSON.parse(fs.readFileSync(scene)), (await load(`models/${model}/model.js`)).default),
  ...(fs.existsSync(own) ? (await import(pathToFileURL(own))).default : {}),
};
export const sides = flags['old-old'] ? ['old', 'old'] : flags.sides ? flags.sides.split(',') : ['old', 'new'],
  AT = { old: flags.frozen ? FROZEN[model] : `${flags.old || '/ref/3d'}/models/${model}/`, new: `/3d/models/${model}/` },
  url = (side, q = '') => BASE + AT[side] + (q ? '?' + q : ''),
  sleep = ms => new Promise(r => setTimeout(r, ms)),
  wants = w => words.slice(1).includes(w);
/** the wanted differences that apply: none when a version is compared with itself */
export const known = (!flags.raw && flags.frozen && sides[0] !== sides[1] && KNOWN[model]) || [];
const t0 = Date.now();
export const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0).padStart(4) + ' s ', ...a);
const INPAGE = fs.readFileSync(path.join(HERE, 'inpage.js'), 'utf8'),
  open_ = new Set();
/** the flags and the environment that make Chrome under WSL use the NVIDIA card; elsewhere set CHROME and leave them */
export async function launch({ width = 1280, height = 720 } = {}) {
  const b = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    headless: true,
    protocolTimeout: 1800000,
    defaultViewport: { width, height, deviceScaleFactor: 1 },
    args: [
      '--mute-audio',
      '--no-sandbox',
      '--ignore-gpu-blocklist',
      '--enable-gpu',
      '--use-angle=gl',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      `--window-size=${width},${height}`,
    ],
    env: { ...process.env, MESA_D3D12_DEFAULT_ADAPTER_NAME: 'NVIDIA', GALLIUM_DRIVER: 'd3d12' },
  });
  open_.add(b);
  return b;
}
export const closeAll = async () => {
  for (const b of open_) await b.close().catch(() => {});
  open_.clear();
};
for (const s of ['SIGINT', 'SIGTERM'])
  process.on(s, () => {
    closeAll().finally(() => process.exit(130));
  });
/**
 * a version of the model, ready and still: -> { page, side, errs, run(fn, ...args) }.
 * query: quality=... ; streamed: wait until every full-size file has arrived; hold: no picture is drawn before the test asks for one; memory: count what the graphics card is asked for
 */
export async function open(side, o = {}) {
  for (let i = 1; ; i++) {
    const p = await open1(side, o);
    if (!(await lost(p))) return p;
    log(`${p.label}: the graphics driver dropped the page while loading; once more`);
    await p.browser.close().catch(() => {});
    if (i === 3) {
      console.error('three times in a row, giving up');
      await closeAll();
      process.exit(2);
    }
  }
}
/** true when the driver took the WebGL context away: under WSL this happens now and then and has nothing to do with the version tested */
export const lost = p => p.run(() => house.renderer.getContext().isContextLost());
async function open1(
  side,
  { query = '', streamed = false, hold = true, memory = false, width, height, prep = true, label = side, noui = true } = {}
) {
  const at = url(side);
  {
    const r = await fetch(at + 'index.html').catch(e => ({ ok: false, status: e.message }));
    if (!r.ok) {
      console.error(`${label}: ${at}index.html does not answer (${r.status}). Is the web server running, and is this version there?`);
      await closeAll();
      process.exit(2);
    }
  }
  const b = await launch({ width, height }),
    page = await b.newPage(),
    errs = [];
  page.on('console', m => {
    if (['error', 'warn', 'warning'].includes(m.type())) errs.push(`${m.type()}: ${m.text().slice(0, 600)}`);
  });
  page.on('pageerror', e => errs.push('page error: ' + (e.stack || e.message || e)));
  page.on('requestfailed', r => errs.push('request failed: ' + new URL(r.url()).pathname));
  page.on('response', r => {
    if (r.status() >= 400) errs.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  await page.evaluateOnNewDocument(`window.__T_OPT=${JSON.stringify({ hold, memory })};` + INPAGE);
  const q = ['nointro', 'mute', noui && 'noui', !streamed && 'nostream', query].filter(Boolean).join('&'),
    T = Date.now();
  page.goto(url(side, q), { timeout: 0 }).catch(e => errs.push('page error: ' + e.message));
  const wait = (js, ms, what) =>
    page.waitForFunction(js, { timeout: ms, polling: 100 }).catch(async e => {
      console.error(`${label}: ${what} did not happen within ${ms / 1000} s (${e.message})\n` + [...new Set(errs)].slice(0, 10).join('\n'));
      await closeAll();
      process.exit(2);
    });
  await wait('document.body?.dataset.ready==="1"&&!!window.house', 400000, 'ready');
  const ready = Date.now() - T;
  if (streamed) await wait('window.__T.streamed', 900000, "'streamed'");
  const gpu = await page.evaluate(() => {
    const g = house.renderer.getContext(),
      e = g.getExtension('WEBGL_debug_renderer_info');
    return g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER);
  });
  if (gpu && /llvmpipe|swiftshader|software/i.test(gpu) && !flags.software) {
    console.error('this browser draws on the processor, not on the graphics card: ' + gpu);
    await closeAll();
    process.exit(2);
  }
  if (prep)
    await page
      .evaluate(() => __T.prep())
      .catch(e => {
        throw new Error(`${label}: ${e.message}`);
      });
  const run = (f, ...a) => page.evaluate(f, ...a);
  if (side === 'old' && prep)
    for (const k of known)
      if (k.old) {
        const n = await run(js => new Function('house', 'T', js)(house, __T), k.old);
        log(`${label}: wanted change made in the old version (${n}): ${k.why}`);
      }
  return { page, browser: b, side, label, errs, run, ready, gpu, streamedMs: Date.now() - T };
}
/** both versions; the second one gets the injected change, if any */
export async function openPair(o = {}, { together = true } = {}) {
  const one = (s, i) => open(s, { ...o, label: i ? 'B ' + s : 'A ' + s });
  const P = together ? await Promise.all(sides.map(one)) : [await one(sides[0], 0), await one(sides[1], 1)];
  await inject(P[1]);
  log(`${model}: ${P.map(p => `${p.label} ready after ${(p.ready / 1000).toFixed(1)} s`).join(', ')}`);
  return P;
}
export async function inject(p) {
  if (flags.inject) {
    log('injected into the second page:', flags.inject);
    await p.run(js => new Function('house', 'T', `return (async()=>{${js}})()`)(house, __T), flags.inject);
  }
}
/** complaints of the page, the same ones on both sides set aside */
export function complaints([a, b]) {
  const A = [...new Set(a.errs)],
    B = [...new Set(b.errs)],
    tidy = s => s.replace(/https?:\/\/[^\s)]*\//g, '').replace(/:\d+:\d+/g, ''),
    K = new Set(A.map(tidy)),
    N = B.filter(s => !K.has(tidy(s)));
  if (A.length) console.log(`console of A (${A.length}):\n  ` + A.slice(0, 6).join('\n  '));
  if (N.length) console.log(`console of B, not in A (${N.length}):\n  ` + N.slice(0, 12).join('\n  '));
  return N.length;
}
// ------------------------------------------------------------------ comparing
/** first and largest difference between two values: null when equal within tol (relative above 1, absolute below) */
export function differ(a, b, tol = 1e-6, at = '') {
  if (a === b) return null;
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isNaN(a) && Number.isNaN(b)) return null;
    const d = Math.abs(a - b);
    return d <= tol * Math.max(1, Math.abs(a), Math.abs(b)) ? null : { at, a, b, size: d };
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    let worst = null;
    if (Array.isArray(a) && a.length !== b.length) return { at: at + '.length', a: a.length, b: b.length, size: Infinity };
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = differ(a[k], b[k], tol, at ? `${at}.${k}` : k);
      if (d && (!worst || d.size > worst.size)) worst = d;
    }
    return worst;
  }
  return { at, a, b, size: Infinity };
}
export const brief = (v, n = 160) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v, (k, x) => (typeof x === 'number' && !Number.isInteger(x) ? +x.toPrecision(6) : x));
  return s === undefined ? 'missing' : s.length > n ? s.slice(0, n) + '...' : s;
};
/** where two normalised GLSL sources part, with some words before and after */
export function sourceDiff(a, b, n = 14) {
  const A = a.split(' '),
    B = b.split(' ');
  let i = 0;
  while (i < A.length && i < B.length && A[i] === B[i]) i++;
  let j = 0;
  while (j < A.length - i && j < B.length - i && A[A.length - 1 - j] === B[B.length - 1 - j]) j++;
  const cut = L =>
    `... ${L.slice(Math.max(0, i - n), i).join(' ')} >>> ${L.slice(i, Math.min(i + n, Math.max(i + 1, L.length - j + 3))).join(' ')} ...`.replace(
      /\s*\n\s*/g,
      ' | '
    );
  return { token: i, tokens: [A.length, B.length], changed: [A.length - i - j, B.length - i - j], a: cut(A), b: cut(B) };
}
/** pairs up two lists of [key, print]: equal prints first, whatever the key, then equal keys */
export function pairUp(A, B) {
  const left = new Set(B.keys()),
    index = f => {
      const m = new Map();
      for (const i of left) {
        const k = f(B[i]);
        m.has(k) ? m.get(k).push(i) : m.set(k, [i]);
      }
      return m;
    },
    out = { same: 0, renamed: [], changed: [], onlyA: [], onlyB: [] };
  let rest = [...A.keys()];
  for (const [f, hit] of [
    [x => x[0] + '\0' + x[1], () => out.same++],
    [x => x[1], (i, j) => out.renamed.push([i, j])],
    [x => x[0], (i, j) => out.changed.push([i, j])],
  ]) {
    const m = index(f);
    rest = rest.filter(i => {
      const L = m.get(f(A[i]));
      if (!L?.length) return true;
      const j = L.shift();
      left.delete(j);
      hit(i, j);
      return false;
    });
  }
  out.onlyA = rest;
  out.onlyB = [...left];
  return out;
}
/** prints at most n lines of a kind, then how many more there are */
export function few(L, f, n = +(flags.show || 12)) {
  for (const x of L.slice(0, n)) console.log('  ' + f(x));
  if (L.length > n) console.log(`  ... and ${L.length - n} more (--show=${L.length} prints all)`);
}
/** a test whose page lost the graphics card proves nothing */
export async function alive(P) {
  for (const p of P)
    if (await lost(p)) {
      console.error(
        `${p.label}: the graphics driver dropped the page in the middle of the test. This says nothing about the version; run the test again`
      );
      await closeAll();
      process.exit(3);
    }
}
/** says how it went and ends the program: 0 the same, 1 differences */
export async function finish(name, bad, numbers) {
  await closeAll();
  fs.writeFileSync(
    path.join(OUT, `${flags.inject ? 'selftest_' : ''}${name}_${model}_${sides.join('-')}.json`),
    JSON.stringify(numbers ?? {}, null, 1)
  );
  console.log(
    `${bad ? 'DIFFERENT' : 'SAME'}  ${name} ${model} ${sides.join(' / ')}${flags.inject ? ' (with an injected change)' : ''}${bad ? `: ${bad} difference${bad > 1 ? 's' : ''}` : ''}, ${((Date.now() - t0) / 1000).toFixed(0)} s`
  );
  process.exit(bad ? 1 : 0);
}
for (const w of ['unhandledRejection', 'uncaughtException'])
  process.on(w, async e => {
    console.error('the test itself failed:', e?.stack || e);
    await closeAll();
    process.exit(2);
  });
// ------------------------------------------------------------------ pictures
/** PNG without any library. rgb: w*h*3 bytes, top row first */
export function png(file, w, h, rgb) {
  const R = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(R, y * (w * 3 + 1) + 1);
  const chunk = (t, d) => {
      const b = Buffer.alloc(d.length + 12);
      b.writeUInt32BE(d.length, 0);
      b.write(t, 4, 'latin1');
      d.copy(b, 8);
      b.writeUInt32BE(zlib.crc32(b.subarray(4, d.length + 8)) >>> 0, d.length + 8);
      return b;
    },
    H = Buffer.alloc(13);
  H.writeUInt32BE(w, 0);
  H.writeUInt32BE(h, 4);
  H[8] = 8;
  H[9] = 2;
  fs.writeFileSync(
    file,
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', H),
      chunk('IDAT', zlib.deflateSync(R, { level: 3 })),
      chunk('IEND', Buffer.alloc(0)),
    ])
  );
}
