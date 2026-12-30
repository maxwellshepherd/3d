// Opens every model of a site once, as a visitor would, and reports what goes wrong.      flock /tmp/gpu1 node online.mjs https://mshep.com/3d
import puppeteer from 'puppeteer-core';
const base = (process.argv[2] || 'http://localhost:8123').replace(/\/$/, '') + '/';
const J = await (await fetch(base + 'models.json')).json();
let bad = 0;
const b = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  headless: true,
  protocolTimeout: 600000,
  args: ['--mute-audio', '--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=gl'],
  env: { ...process.env, MESA_D3D12_DEFAULT_ADAPTER_NAME: 'NVIDIA', GALLIUM_DRIVER: 'd3d12' },
});
for (const [name, at, ready] of [
  [
    'home page',
    base,
    'document.querySelectorAll("#list a img").length>0&&[...document.querySelectorAll("#list a img")].every(i=>i.complete&&i.naturalWidth)',
  ],
  ...J.models.map(m => [
    m.name,
    new URL(m.base || `models/${m.id}/`, base).href + '?nointro&mute',
    'document.body.dataset.ready==="1"&&!!window.__all',
  ]),
]) {
  const p = await b.newPage(),
    errs = [];
  await p.setViewport({ width: 1280, height: 720 });
  await p.evaluateOnNewDocument(
    'addEventListener("DOMContentLoaded",()=>{const t=setInterval(()=>{if(window.house){clearInterval(t);house.addEventListener("streamed",()=>{window.__all=true})}},50)})'
  );
  p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  p.on('pageerror', e => errs.push(String(e)));
  p.on('response', r => r.status() >= 400 && errs.push(r.status() + ' ' + r.url()));
  const t = Date.now();
  await p.goto(at, { timeout: 0 });
  const ok = await p.waitForFunction(ready, { timeout: 400000 }).then(
    () => true,
    () => false
  );
  console.log(`${ok && !errs.length ? 'good' : 'BAD '}  ${name}  ${((Date.now() - t) / 1000).toFixed(0)} s`);
  if (!ok || errs.length) {
    bad++;
    console.log(
      [...new Set(errs)]
        .slice(0, 10)
        .map(e => '      ' + e)
        .join('\n')
    );
  }
  await p.close();
}
await b.close();
process.exit(bad ? 1 : 0);
