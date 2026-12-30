// Speed of both versions in the real Chrome of Windows (from WSL), a fresh browser with an empty profile for every run, old and new in turn.      gpu.sh node bench.mjs <model> [--pairs=3] [--quality=high] [--limit=5]
// First one run of each that only counts (memory, draw calls); then the timed runs. See bench.html for what a frame is. Counts as slower when the average of the tour or of the still views is more than --limit percent higher in the median of the pairs: one run that something else disturbed does not decide.
import http from 'node:http';
import { spawn, execSync } from 'node:child_process';
import { log, flags, finish, plan, sides, url } from './lib.mjs';
const pairs = +(flags.pairs || 3),
  quality = flags.quality || 'high',
  limit = +(flags.limit || 5),
  CHROME = process.env.WINDOWS_CHROME || '/mnt/c/Program Files/Google/Chrome/Application/chrome.exe',
  NAME = 'viewer_bench_' + process.pid,
  TMP = execSync('cmd.exe /c echo %TEMP%', { cwd: '/mnt/c', stdio: ['ignore', 'pipe', 'ignore'] })
    .toString()
    .trim();
let got = null;
const srv = http.createServer((q, r) => {
  let d = '';
  r.setHeader('Access-Control-Allow-Origin', '*');
  q.on('data', x => (d += x)).on('end', () => {
    r.end('ok');
    if (d) got?.(JSON.parse(d));
  });
});
await new Promise(r => srv.listen(0, r));
const to = `http://localhost:${srv.address().port}/`;
/** only browsers started here: found by the name of their profile folder, which is removed too */
const sweep = () =>
  new Promise(r =>
    spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Get-CimInstance Win32_Process -Filter "name='chrome.exe'" | Where-Object { $_.CommandLine -like '*${NAME}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep 1; Remove-Item -Recurse -Force "$env:TEMP\\${NAME}" -ErrorAction SilentlyContinue`,
      ],
      { cwd: '/mnt/c', stdio: 'ignore' }
    ).on('exit', r)
  );
async function one(side, info, i) {
  for (let t = 1; ; t++) {
    const page = new URL(url(side)).pathname,
      u = `${url(side).replace(page, '')}/3d/test/bench.html?page=${page}&plan=${encodeURIComponent(JSON.stringify(plan.bench))}&quality=${quality}${info ? '&info' : ''}${i && flags.inject ? '&inject=' + encodeURIComponent(flags.inject) : ''}&to=${encodeURIComponent(to)}`,
      ch = spawn(
        CHROME,
        [
          '--headless=new',
          `--user-data-dir=${TMP}\\${NAME}`,
          '--no-first-run',
          '--disable-gpu-vsync',
          '--mute-audio',
          '--window-size=1920,1080',
          '--force-device-scale-factor=1',
          '--disable-background-timer-throttling',
          '--disable-renderer-backgrounding',
          u,
        ],
        { stdio: 'ignore', cwd: '/mnt/c' }
      ),
      r = await new Promise(ok => {
        const k = setTimeout(() => ok({ error: 'no answer within 10 minutes' }), 600000);
        got = o => {
          clearTimeout(k);
          ok(o);
        };
        ch.on('error', e => {
          clearTimeout(k);
          ok({ error: e.message });
        });
      });
    got = null;
    ch.kill();
    await sweep();
    if (!r.error && !r.lost) return r;
    log(`${side}: ${r.error || 'graphics card lost'}${t < 2 ? ', once more' : ''}`);
    if (t === 2) {
      srv.close();
      process.exit(2);
    }
  }
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => sweep().then(() => process.exit(130)));
const I = [await one(sides[0], true, 0), await one(sides[1], true, 1)],
  tag = i => 'AB'[i] + ' ' + sides[i];
if (/swiftshader|basic render|llvmpipe/i.test(I[0].gpu)) {
  console.error('not on the graphics card: ' + I[0].gpu);
  process.exit(2);
}
for (const [i, r] of I.entries())
  log(
    `${tag(i)}: picture ${r.size.join('x')}, ${r.programsAtStart} programs at the start, ${r.programs} at the end; graphics memory ${r.memory.all} MB (textures ${r.memory.textures}, geometry ${r.memory.geometry}, targets ${r.memory.targets}); tour: ${r.tourCalls} draw calls and ${r.tourTris} million triangles a frame`
  );
const R = [[], []];
console.log('\n run          ready  all files | tour  avg    p95    p99    max   cpu | still  avg    p95    p99    max   cpu   (milliseconds)');
const n = (v, w = 6) => (+v).toFixed(2).padStart(w + 1);
for (let k = 0; k < pairs; k++)
  for (const i of [0, 1]) {
    const r = await one(sides[i], false, i);
    R[i].push(r);
    console.log(
      ` ${k + 1} ${tag(i).padEnd(8)} ${String(r.load).padStart(7)} ${String(r.streamed).padStart(9)}  |     ${n(r.tour.avg)}${n(r.tour.p95)}${n(r.tour.p99)}${n(r.tour.max)}${n(r.tourCpu.avg)} |      ${n(r.still.avg)}${n(r.still.p95)}${n(r.still.p99)}${n(r.still.max)}${n(r.stillCpu.avg)}`
    );
  }
const M = {
    ready: r => r.load,
    'all files': r => r.streamed,
    'tour avg': r => r.tour.avg,
    'tour p95': r => r.tour.p95,
    'tour p99': r => r.tour.p99,
    'tour max': r => r.tour.max,
    'tour cpu': r => r.tourCpu.avg,
    'still avg': r => r.still.avg,
    'still p95': r => r.still.p95,
    'still p99': r => r.still.p99,
    'still cpu': r => r.stillCpu.avg,
    ...Object.fromEntries(Object.keys(I[0].views).map(v => ['  ' + v, r => r.views[v].avg])),
  },
  avg = a => a.reduce((x, y) => x + y, 0) / a.length,
  med = a => {
    const s = [...a].sort((x, y) => x - y),
      i = s.length >> 1;
    return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
  },
  res = {};
let bad = 0;
console.log(
  `\n${''.padEnd(20)}   mean of all runs             median of     B-A in each pair\n${''.padEnd(20)}        A        B     B-A     the pairs`
);
for (const [m, f] of Object.entries(M)) {
  const a = R[0].map(f),
    b = R[1].map(f),
    d = a.map((x, i) => b[i] - x),
    p = (avg(b) / avg(a) - 1) * 100,
    q = (med(d) / med(a)) * 100,
    slow = /^(tour|still) avg$/.test(m) && q > limit;
  bad += slow;
  res[m.trim()] = {
    A: +avg(a).toFixed(3),
    B: +avg(b).toFixed(3),
    percent: +p.toFixed(1),
    median: +med(d).toFixed(3),
    medianPercent: +q.toFixed(1),
    pairs: d.map(x => +x.toFixed(3)),
  };
  console.log(
    `${m.padEnd(20)} ${avg(a).toFixed(2).padStart(8)} ${avg(b).toFixed(2).padStart(8)}   ${((p >= 0 ? '+' : '') + p.toFixed(1)).padStart(6)} %  ${((q >= 0 ? '+' : '') + q.toFixed(1)).padStart(6)} %     ${d.map(x => (x >= 0 ? '+' : '') + x.toFixed(2)).join('  ')}${slow ? '   SLOWER' : ''}`
  );
}
const fixed = r => ({
    size: r.size,
    programsAtStart: r.programsAtStart,
    programs: r.programs,
    memory: r.memory,
    objects: r.objects,
    tourCalls: r.tourCalls,
    tourTris: r.tourTris,
    views: Object.fromEntries(Object.entries(r.views).map(([k, v]) => [k, [v.calls, v.tris]])),
  }),
  F = I.map(fixed);
for (const k of Object.keys(F[0].views))
  if (F[0].views[k].join() !== F[1].views[k].join())
    console.log(`${k}: draw calls and million triangles ${F[0].views[k].join(', ')} -> ${F[1].views[k].join(', ')}`);
srv.close();
await finish('bench', bad, { sides, quality, pairs, counts: F, times: res, slowest: R.map(L => L[0].slowest) });
