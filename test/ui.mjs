// Is the page the same to use? Both versions get the same clicks, keys and touches; after each one every visible part of the page is compared: text, state, place and size.
//   gpu.sh node ui.mjs <model> [desktop|phone]      Also opens the examples of the new version and looks for complaints.
import { open, log, wants, differ, few, finish, model, complaints, sides, url, sleep, launch, brief, known } from './lib.mjs';
const surf = model === 'carolina-surf', kinds = ['desktop', 'phone'].filter(wants);
if (!kinds.length) kinds.push('desktop', 'phone');
const SEL = '#bar button,#state button,#place *,#hint,#tip,#cross,#rooms,#list button,#list h2,#filter,#help,#help dt,#help dd,#help label,#help input,#help select,#help option,#help .note:not(#qnow),#slice button,#lift button,#map,#touch button,.t-stick,#lost,#msg';
/** everything a visitor can see on top of the picture */
const snap = sel => [...document.querySelectorAll(sel)].filter(e => (e.offsetParent || getComputedStyle(e).position === 'fixed') && e.getClientRects().length).map(e => {
  const r = e.getBoundingClientRect(), s = getComputedStyle(e), t = e.children.length && !/BUTTON|LABEL|DT|DD/.test(e.tagName) ? '' : e.textContent.trim();
  return [e.id || e.className || e.tagName, t.slice(0, 200), [r.x, r.y, r.width, r.height].map(Math.round).join(' '), e.getAttribute('aria-pressed') || e.getAttribute('aria-expanded') || '', e.type === 'checkbox' ? e.checked : e.value || '', s.color + s.backgroundColor + s.fontSize + s.opacity].join(' | ');
});
const click = q => async p => { const e = await p.page.$(q); if (!e) return 'no ' + q; await p.run(q => document.querySelector(q).click(), q); };
const key = k => p => p.page.keyboard.press(k);
const js = (f, ...a) => p => p.run(f, ...a);
const place = n => js(n => { house.teleport(n); }, n);
/** the page has really drawn some pictures since: the first one after a big change can take seconds */
const drawn = p => p.run(() => new Promise(ok => { let n = 0; const f = () => (++n > 4 ? ok() : requestAnimationFrame(f)); f(); }));
const STEPS = {
  desktop: [
    ['start', null], ['controls open', click('#helpBtn')], ['controls closed', key('Escape')],
    ...['walk', 'fly', 'orbit', 'walk'].map(m => ['mode ' + m, click(`#modes [data-mode=${m}]`)]),
    ...['sunrise', 'sunset', 'night', 'day'].map(t => ['time ' + t, click(`#times [data-time=${t}]`)]),
    ['tour on', click('#tourBtn'), 2500], ['tour off', click('#tourBtn'), 800],
    ...(surf ? [
      ['rooms open', click('#roomsBtn')], ['rooms filtered', async p => { await p.page.type('#filter', 'king 3'); }], ['room chosen', click('#list button'), 600],
      ['plan off', key('KeyM')], ['plan on', key('KeyM')], ['dollhouse', click('#modes [data-mode=orbit]'), 800], ['cut open', async p => { const before = await p.run(() => house.cutaway ?? null); await click('#slice button:nth-child(2)')(p); await p.page.waitForFunction(b => (house.cutaway ?? null) !== b && document.querySelector('#tip').hidden, { timeout: 90000 }, before).catch(() => {}); }, 1500], ['walk again', click('#modes [data-mode=walk]'), 600],
      ['great room', place('GT'), 500], ['elevator', js(() => { const e = house.elevator; house.teleport({ position: [e.x, e.y, e.z], yaw: 0, pitch: 0 }); if (!house.inElevator()) throw new Error('not in the elevator'); }), 900], ['beach', place('beach'), 500],
    ] : [
      ['after', click('#state [data-state=after]'), 2500], ['before by key', key('KeyB'), 2500], ['lounge', place('lounge'), 400], ['dock', place('dock'), 400],
    ]),
    ['look classic', js(() => { const l = document.querySelector('#look'); l.value = 'classic'; l.dispatchEvent(new Event('change')); })], ['look natural', js(() => { const l = document.querySelector('#look'); l.value = 'natural'; l.dispatchEvent(new Event('change')); })],
    ['brighter', js(() => { const l = document.querySelector('#bright'); l.value = .5; l.dispatchEvent(new Event('input')); })], ['sound off', js(() => { document.querySelector('#sound').click(); })],
  ],
  phone: [
    ['start', null], ['menu', click('#menuBtn')], ['controls', click('#helpBtn')], ['controls closed', click('#helpBtn')],
    ['menu again', click('#menuBtn')], ['fly', click('#modes [data-mode=fly]')], ['menu 3', click('#menuBtn')], ["bird's-eye", click('#modes [data-mode=orbit]')], ['menu 4', click('#menuBtn')], ['walk', click('#modes [data-mode=walk]')],
    ['left thumb', async p => { const t = p.page.touchscreen; await t.touchStart(90, 280); await t.touchMove(90, 230); await sleep(400); }], ['thumb up', p => p.page.touchscreen.touchEnd()],
    ['tour on', click('#tourBtn'), 2500], ['tap stops it', p => p.page.touchscreen.tap(420, 180), 900],
    ...(surf ? [['rooms', click('#roomsBtn')], ['room chosen', click('#list button'), 600]] : [['after', click('#state [data-state=after]'), 2500]]),
  ],
};
const state = () => ({ mode: house.mode, time: house.time, look: house.lookName, state: house.state, room: house.room, bias: house.exposureBias, cut: house.cutaway ?? null, tour: !!window.tour?.active, sound: !!(window.audio?.muted ?? false) });
let bad = 0; const out = {};
for (const kind of kinds) {
  const R = [], P = [];
  for (const [i, side] of sides.entries()) { // one after the other: a hidden page is slowed down by the browser
    const phone = kind === 'phone', p = await open(side, { query: 'quality=low' + (phone ? '' : ''), width: phone ? 844 : 1280, height: phone ? 390 : 720, hold: false, prep: false, noui: false, label: 'AB'[i] + ' ' + side });
    if (phone) { await p.page.emulate({ viewport: { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: await p.browser.userAgent() }); await p.page.goto(url(side, 'nointro&mute&nostream&quality=low'), { timeout: 0 }); await p.page.waitForFunction('document.body?.dataset.ready==="1"&&!!window.house', { timeout: 400000 }); }
    const r = {}; await sleep(1500);
    for (const [n, f, ms = 350] of STEPS[kind]) { const e = await f?.(p); await drawn(p); await sleep(ms); await drawn(p); r[n] = { seen: await p.run(snap, SEL), state: await p.run(state), note: typeof e === 'string' ? e : '' }; }
    log(`${p.label} ${kind}: ${STEPS[kind].length} steps`); R.push(r); P.push(p); await p.browser.close();
  }
  const L = [];
  for (const n of Object.keys(R[0])) {
    const [a, b] = R.map(r => r[n]), A = new Set(a.seen), B = new Set(b.seen), s = differ(a.state, b.state, .02);
    const gone = a.seen.filter(x => !B.has(x)), more = b.seen.filter(x => !A.has(x));
    if (s) L.push(`${n}: state ${s.at}: ${brief(s.a)} -> ${brief(s.b)}`);
    if (a.note !== b.note) L.push(`${n}: ${a.note} -> ${b.note}`);
    for (const x of gone.slice(0, 4)) L.push(`${n}: only A: ${x}`); for (const x of more.slice(0, 4)) L.push(`${n}: only B: ${x}`);
  }
  for (const k of known) if (k.page) { const n = L.length; for (let i = L.length; i--;) if (k.page.test(L[i])) L.splice(i, 1); if (n > L.length) console.log(`wanted, not counted (${n - L.length}): ${k.why}`); }
  if (L.length) { console.log(`\n${kind}: ${L.length} differences`); few(L, x => x, 40); bad += L.length; }
  out[kind] = { steps: STEPS[kind].length, seen: Object.fromEntries(Object.entries(R[1]).map(([n, r]) => [n, r.seen.length])), differences: L }; bad += complaints(P);
}
if (sides[1] === 'new') for (const f of [surf ? 'shell-hunt' : 'api']) {
  const b = await launch(), page = await b.newPage(), errs = []; page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); }); page.on('response', r => { if (r.status() >= 400 && !/favicon\.ico$/.test(r.url())) errs.push(`${r.status()} ${r.url()}`); }); page.on('pageerror', e => errs.push(e.message));
  await page.goto(url('new') + `examples/${f}.html?quality=low`, { timeout: 0 }); const ok = await page.waitForFunction('document.body.dataset.ready==="1"||(window.house&&house.time)', { timeout: 200000 }).then(() => true, () => false); await sleep(2500);
  const t = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 200)); log(`example ${f}: ${ok ? t : 'did not start'}`); if (!ok || errs.length) { bad++; console.log('  ' + errs.join('\n  ')); } await b.close();
}
await finish('ui', bad, out);
