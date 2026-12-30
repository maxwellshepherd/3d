import { THREE } from '../core/world.js';
import { attachControls } from './controls.js';
import { attachTouch } from './touch.js';
import { attachTour } from './tour.js';
import { attachAudio } from './audio.js';
import { garden } from './soundscape.js';
import { attachRooms } from './rooms.js';
import { unknown } from '../core/settings.js';

const $ = q => document.querySelector(q),
  $$ = q => [...document.querySelectorAll(q)];
/** the bar, the panels and everything else on top of the picture; which parts exist depends on model.page (docs/model-settings.md) */
function build(P, { rooms, floors, states }) {
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
    seg = (list, key) => list.map(([k, l]) => `<button data-${key}="${esc(k)}">${esc(l)}</button>`).join(''),
    dl = (c, L) => `<dl class="${c}">${L.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`,
    opts = o =>
      Object.entries(o)
        .map(([k, l]) => `<option value="${k}">${esc(l)}</option>`)
        .join('');
  $('#view').insertAdjacentHTML(
    'afterend',
    `<div id="cross" hidden></div>
<div id="hint" role="status" hidden></div>
${
  states
    ? `<div id="state" class="seg" hidden role="group" aria-label="${esc(P.states.label)}">${seg(
        [
          ['before', P.states.before],
          ['after', P.states.after],
        ],
        'state'
      )}</div>`
    : ''
}
${rooms ? '<header id="place" hidden><strong id="roomName"></strong><span id="floorName"></span></header>' : ''}
<nav id="bar" hidden aria-label="View controls">
  <div class="seg" id="modes">${seg(P.modes, 'mode')}</div>
  <div class="seg" id="times"></div>
  ${P.tour ? '<button id="tourBtn" aria-pressed="false">Tour</button>' : ''}
  ${P.plan ? '<button id="planBtn" aria-pressed="false" aria-controls="map">Plan</button>' : ''}
  ${rooms ? '<button id="roomsBtn" aria-expanded="false" aria-controls="rooms">Rooms</button>' : ''}
  <button id="fullBtn" aria-pressed="false" hidden>Full screen</button>
  <button id="helpBtn" aria-expanded="false" aria-controls="help">Controls</button>
  <button id="fsBtn" aria-label="Full screen" aria-pressed="false" hidden><svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path class="grow" d="M2 7V2h5M13 2h5v5M18 13v5h-5M7 18H2v-5"/><path class="shrink" d="M7 2v5H2M18 7h-5V2M13 18v-5h5M2 13h5v5"/></svg></button>
  <button id="menuBtn" aria-expanded="false">Menu</button>
</nav>
${rooms ? '<aside id="rooms" hidden aria-label="Go to a room"><input id="filter" type="search" placeholder="Find a room" aria-label="Find a room"><div id="list"></div></aside>' : ''}
<aside id="help" hidden>
  ${dl('for-touch', P.help.touch)}
  ${dl('for-keys', P.help.keys)}
  ${P.autoDoors ? '<label><input type="checkbox" id="autoDoors" checked> Doors open as you approach</label>' : ''}
  <label>Brightness <input type="range" id="bright" min="-1" max="1" step=".05" value="-.5"></label>
  <label><input type="checkbox" id="sound" checked> Sound</label>
  <label>Volume <input type="range" id="volume" min="0" max="1" step=".02" value=".5"></label>
  <label>Look <select id="look">${opts(P.looks)}</select></label>
  <label>Quality <select id="quality">${P.autoQuality ? '<option value="auto">Automatic</option>' : ''}<option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
  <p class="note" id="qnow"></p>
  ${(P.notes || []).map(n => `<p class="note">${esc(n)}</p>`).join('')}
</aside>
${P.slices ? `<div id="slice" class="seg" hidden aria-label="Cut the house open">${seg(P.slices, 'cut')}</div>` : ''}
${P.lift ? `<div id="lift" class="seg" hidden aria-label="Elevator">${seg(P.lift, 'lift')}</div>` : ''}
${P.plan ? `<canvas id="map" hidden width="${P.plan.width}" height="${P.plan.height}" aria-label="Floor plan. Click to jump to a spot"></canvas>` : ''}
<div id="touch" hidden></div>
<div id="tip" hidden></div>`
  );
  $('#tip').textContent = P.tip;
}
const HELP = {
  touch: [
    ['Left thumb', 'Touch and drag to walk. Push further out to run'],
    ['Right thumb', 'Drag to look around'],
    ['Down button', 'Crouch, tap again to stand'],
    ['Tap', 'Use what you look at'],
    ['Full screen', 'The corner arrows at the top. On an iPhone: Share, Add to Home Screen, and open it from there'],
    ["Bird's-eye", 'Drag to turn, pinch to zoom'],
  ],
  keys: [
    ['Click the view', 'Look around with the mouse (T or Esc releases it)'],
    ['W A S D / arrows', 'Move. Ctrl sprints: tap it while walking and keep going (double-tapping W works too)'],
    ['E or click', 'Use what you look at'],
    ['Shift', 'Crouch'],
    ['Space', 'Jump'],
    ['F', 'Fly: Space goes up, Shift goes down, Ctrl for speed'],
    ['L', 'Lights on or off'],
    ["Bird's-eye", 'Drag to turn, right-drag to pan, wheel to zoom'],
  ],
};
/** what a page has unless model.page says otherwise */
const PAGE = {
  /** name under which settings are kept in the browser */ store: null,
  modes: [
    ['walk', 'Walk'],
    ['fly', 'Fly'],
    ['orbit', "Bird's-eye"],
  ],
  states: { label: 'Version', before: 'Before', after: 'After' },
  looks: { natural: 'Natural (fuller shadows)', classic: 'Classic (brighter)' },
  autoQuality: true,
  autoDoors: false,
  slices: null,
  lift: null,
  plan: null,
  tip: 'Click to look around, W A S D to walk',
  app: 'the page',
  walkWord: 'movement',
  tour: false,
  /** mouse speed [x, y], radians per pixel */ turn: undefined,
  /** names of the storeys */ floors: ['Ground floor', 'First floor', 'Second floor', 'Third floor'],
  notes: [],
  help: HELP,
};
function guessQuality(touch) {
  // phones and data-saver get the light version; integrated graphics the middle one
  if (touch || navigator.connection?.saveData) return 'low';
  const g = document.createElement('canvas').getContext('webgl2');
  if (!g) return 'low';
  const e = g.getExtension('WEBGL_debug_renderer_info'),
    n = String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER));
  g.getExtension('WEBGL_lose_context')?.loseContext();
  return /Intel|UHD|Iris|SwiftShader|llvmpipe|Mali|Adreno|Radeon\(TM\) Graphics/i.test(n) ? 'medium' : 'high';
}
/**
 * Opens a model as a full page: open(model). The page needs <canvas id="view"> and the loading screen <section id="intro"> (models/starter/index.html).
 * Address options: quality time look state view|room pos=x,y,z,yaw,pitch mode tour nointro noui nostream mute sources
 */
export async function open(model) {
  const P = { ...PAGE, store: model.id, tour: !!model.tour, ...model.page },
    Q = new URLSearchParams(location.search),
    touch = matchMedia('(pointer:coarse)').matches,
    canvas = $('#view'),
    K = k => P.store + '-' + k,
    get = k => {
      try {
        return localStorage.getItem(K(k));
      } catch {
        return null;
      }
    },
    put = (k, v) => {
      try {
        v == null ? localStorage.removeItem(K(k)) : localStorage.setItem(K(k), v);
      } catch {
        /* private mode */
      }
    },
    num = k => {
      try {
        return JSON.parse(get(k));
      } catch {
        return null;
      }
    };
  unknown(`model "${model.id}": page`, model.page, Object.keys(PAGE));
  if (Q.has('noui')) document.head.insertAdjacentHTML('beforeend', '<style>body>*:not(#view){display:none!important}</style>');
  const chosen = Q.get('quality') || get('quality'),
    auto = !model.quality[chosen],
    quality = auto ? guessQuality(touch) : chosen,
    // automatic starts light where the light version was guessed, and adds sharpness and effects while the frame rate holds
    climb = auto && quality === 'low';
  // a level at which the browser died last time (out of memory) is not tried again for a week
  const died = num('level');
  if (died > 0) put('top', JSON.stringify([died - 1, Date.now() + 6048e5]));
  put('level', null);
  const top = num('top'),
    climbMax = top?.[1] > Date.now() ? top[0] : Infinity,
    look = [Q.get('look'), get('look')].find(l => Object.hasOwn(model.looks, l || '')) || Object.keys(model.looks)[0];
  let house,
    far = 0; // the bar never moves back
  try {
    house = await model.World.create(
      {
        canvas,
        assets: model.assets,
        quality,
        time: Object.hasOwn(model.times, Q.get('time') || '') ? Q.get('time') : model.time || 'day',
        state: Q.get('state') === 'after' ? 'after' : 'before',
        look,
        sources: Q.has('sources'),
        adaptive: !Q.has('noui'),
        climb,
        climbMax,
        onProgress: (p, l) => {
          p = far = Math.max(far, p);
          $('#prog i').style.width = (p * 100).toFixed(1) + '%';
          $('#msg').textContent = p < 1 ? l : '';
        },
      },
      model
    );
  } catch (e) {
    console.error(e);
    const gl2 = document.createElement('canvas').getContext('webgl2');
    $('#prog').hidden = true;
    $('#msg').textContent =
      location.protocol === 'file:'
        ? 'Open this page through a small web server: run serve.py, then use the address it prints.'
        : gl2
          ? `The files of the model did not load (${e.message || 'network'}). Check your connection and reload.`
          : 'This browser has 3D graphics (WebGL 2) turned off or does not support it. Try a current version of Chrome, Edge, Firefox or Safari.';
    throw e;
  }
  /** for the console, and for tests */ window.world = window.house = house;
  if (Q.has('inspect')) (await import('./inspect.js')).attachInspector(house);
  window.THREE = THREE;
  const rooms = !!house.rooms && Object.keys(house.rooms).length > 0,
    states = !!P.states && (house.states?.length || 0) > 1;
  build(P, { rooms, states });
  $('#times').innerHTML = Object.entries(model.times)
    .map(([k, t]) => `<button data-time="${k}">${t.label}</button>`)
    .join('');
  $('#quality').value = auto && P.autoQuality ? 'auto' : quality;
  $('#look').value = house.lookName;
  const place = Q.get('view') || Q.get('room');
  if (place) house.teleport(place);
  if (Q.get('pos')) {
    const [x, y, z, yaw = 0, pitch = 0] = Q.get('pos').split(',').map(Number);
    if ([x, y, z, yaw, pitch].every(Number.isFinite)) house.teleport({ position: [x, y, z], yaw, pitch });
  }
  if (Q.get('mode')) house.setMode(Q.get('mode'));
  house.resize();
  addEventListener('resize', () => house.resize());
  const lost = () => {
    if ($('#lost')) return;
    house.stop();
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="lost" role="alertdialog" aria-label="3D view stopped"><p>The graphics driver stopped the 3D view.</p><button>Reload</button></div>'
    );
    const b = $('#lost button');
    b.onclick = () => location.reload();
    b.focus();
  };
  house.addEventListener('contextlost', lost);
  if (house.renderer.getContext().isContextLost()) setTimeout(lost);

  // ---------------------------------------------------------------- start
  let started = false,
    tipT = 0,
    room = null;
  const tip = $('#tip'),
    hint = $('#hint'),
    small = () => document.body.classList.contains('touch') || Math.min(innerWidth, innerHeight) < 560,
    say = (t, ms = 6000, long) => {
      tip.textContent = t;
      tip.classList.toggle('long', !!long);
      tip.hidden = false;
      clearTimeout(tipT);
      tipT = setTimeout(hush, ms);
    },
    hush = () => {
      clearTimeout(tipT);
      tip.hidden = true;
      tip.classList.remove('long');
    };
  function begin() {
    if (started) return;
    started = true;
    const i = $('#intro');
    if (i) {
      i.classList.add('out');
      setTimeout(() => i.remove(), 1100);
    }
    for (const q of ['#bar', '#state', '#place']) if ($(q)) $(q).hidden = false;
    if ($('#map')) $('#map').hidden = small();
    $('#touch').classList.add('go');
    canvas.focus();
    sync();
    if (!['nointro', 'room', 'view', 'pos', 'mode'].some(k => Q.has(k)) && !document.body.classList.contains('touch')) {
      say(P.tip, 9000);
      addEventListener('pointerdown', hush, { once: true });
    }
  }
  queueMicrotask(begin);
  house.start();
  if (!Q.has('nostream')) house.streamFull(navigator.connection?.saveData ? { lighting: false, textures: false } : {});

  // ---------------------------------------------------------------- controls and hints
  let hintT = 0;
  const controls = (window.controls = attachControls(house, {
    turn: P.turn,
    onAction: () => {
      hintT = 0;
    },
    onLock: l => {
      $('#cross').hidden = !l;
      if (l) tip.hidden = true;
      else hint.hidden = true;
    },
  }));
  const touchUI = (window.touchUI = attachTouch(house, controls, {
    root: $('#touch'),
    start: touch,
    onChange: v => {
      document.body.classList.toggle('touch', v);
      $('#cross').hidden = !v && !controls.locked;
      if (v) hint.hidden = true;
    },
  }));
  controls.touch = touchUI;
  let tour = null;
  if (P.tour) {
    tour = window.tour = attachTour(house, controls, model.tour, {
      onChange: v => {
        const b = $('#tourBtn');
        b.textContent = v ? 'Stop tour' : 'Tour';
        b.setAttribute('aria-pressed', v);
        document.body.classList.toggle('touring', v);
        panel(null);
        menu(false);
        sync();
        if (v) say(small() ? 'Tap the picture to stop and look around' : `Click or press a ${P.walkWord} key to stop and look around`);
        else {
          hush();
          canvas.focus();
        }
      },
    });
    $('#tourBtn').onclick = () => {
      $('#tourBtn').blur();
      tour.toggle()?.catch?.(e => {
        console.error(e);
        say('The tour did not load. Check your connection and try again.');
      });
    };
  }
  addEventListener('keydown', e => {
    if (!started || e.repeat || e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.code === 'KeyB' && states) house.toggleState();
    if (e.code === 'KeyM') room?.plan();
    if (e.code === 'KeyR' && rooms) {
      e.preventDefault();
      panel('#rooms');
    }
    if (e.code === 'Escape') panel(null);
  });
  house.onUpdate(dt => {
    if ((hintT -= dt) < 0) {
      hintT = 0.16;
      const a = controls.locked ? house.interaction() : null;
      hint.hidden = !a;
      if (a) hint.textContent = a.label;
      room?.tick();
    }
  });

  // ---------------------------------------------------------------- buttons
  function sync() {
    const press = (q, f) => $$(q).forEach(b => b.setAttribute('aria-pressed', f(b))),
      orbit = house.mode === 'orbit';
    press('#modes button', b => b.dataset.mode === house.mode && !tour?.active);
    press('#times button', b => b.dataset.time === house.time);
    press('#state button', b => b.dataset.state === house.state);
    $('#cross').hidden = orbit || !(touchUI.visible || controls.locked);
    if (orbit) {
      hint.hidden = true;
      controls.unlock();
    }
    room?.sync();
  }
  for (const t of ['modechange', 'timechange', 'statechange']) house.addEventListener(t, sync);
  $$('#state button').forEach(
    b =>
      (b.onclick = () => {
        house.setState(b.dataset.state);
        b.blur();
      })
  );
  $$('#modes button').forEach(
    b =>
      (b.onclick = () => {
        tour?.stop();
        house.setMode(b.dataset.mode);
        if (b.dataset.mode !== 'orbit') canvas.focus();
      })
  );
  $$('#times button').forEach(
    b =>
      (b.onclick = () => {
        house.setTime(b.dataset.time);
        b.blur();
      })
  );
  const menu = open => {
    $('#bar').classList.toggle('open', open);
    $('#menuBtn').setAttribute('aria-expanded', open);
  };
  $('#menuBtn').onclick = () => {
    const o = !$('#bar').classList.contains('open');
    menu(o);
    if (o && innerWidth < 700) room?.plan(false);
  };
  $('#bar').addEventListener('click', e => {
    if (e.target.closest('#modes,#times,#helpBtn,#roomsBtn')) menu(false);
  });
  function panel(id) {
    for (const [p, b] of [
      ['#rooms', '#roomsBtn'],
      ['#help', '#helpBtn'],
    ]) {
      if (!$(p)) continue;
      const show = p === id && $(p).hidden;
      $(p).hidden = !show;
      $(b).setAttribute('aria-expanded', show);
      if (show) controls.unlock();
      if (show && p === '#rooms') $('#filter').focus();
    }
  }
  $('#helpBtn').onclick = () => panel('#help');
  if (rooms) room = attachRooms(house, P, { controls, canvas, panel, menu, say, hush, sync });
  {
    const note = () => {
        const l = document.hidden || $('#lost') || house.level < 1 ? 0 : house.level;
        put('level', climb && l ? l : null);
      },
      show = () => {
        const d = house.detail,
          n = v => +v.toFixed(2),
          fx = [d.shadows && 'contact shadows', d.glow && 'glow', d.reflections && 'floor reflections'].filter(Boolean);
        $('#qnow').textContent =
          `Drawing now at ${n(d.ratio)}x (screen ${n(d.screen)}x)${fx.length ? ', with ' + fx.join(', ').replace(/, ([^,]*)$/, ' and $1') : ''}`;
        note();
      };
    house.addEventListener('detail', show);
    show();
    document.addEventListener('visibilitychange', note);
    addEventListener('pagehide', () => {
      if (!$('#lost')) put('level', null);
    });
  }
  house.addEventListener('lightened', () => say('The graphics card is short of memory: switched to lighter textures', 7000));
  $('#look').onchange = e => {
    put('look', e.target.value);
    house.setLook(e.target.value);
  };
  $('#bright').oninput = e => {
    house.exposureBias = 2 ** +e.target.value;
  };
  $('#quality').onchange = e => {
    put('quality', e.target.value === 'auto' ? null : e.target.value);
    const u = new URL(location);
    u.searchParams.delete('quality');
    location.href = u;
  };
  {
    // full screen: a text button for mouse users, an icon that is always in reach on phones. iPhones allow it for videos only: there the page can be put on the Home Screen
    const b = $('#fullBtn'),
      f = $('#fsBtn'),
      iphone = /iPhone|iPod/.test(navigator.userAgent),
      alone = navigator.standalone || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches,
      tell = () => say(`iPhones keep full screen for videos. Instead, tap Share, then Add to Home Screen, and open ${P.app} from there.`, 9000, true),
      go = () => {
        if (controls.canFullscreen)
          controls.fullscreen().catch(() => {
            if (iphone) tell();
          });
        else tell();
        canvas.focus();
      };
    b.hidden = !controls.canFullscreen;
    f.hidden = alone || !(controls.canFullscreen || iphone);
    b.onclick = f.onclick = go;
    document.addEventListener('fullscreenchange', () => {
      const on = !!document.fullscreenElement;
      for (const q of [b, f]) q.setAttribute('aria-pressed', on);
      f.setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen');
    }); // in full screen Ctrl + W no longer closes the tab (Chrome, Edge)
  }
  if (!Q.has('noui')) {
    const audio = (window.audio = attachAudio(house, {
      volume: +(get('volume') ?? 0.5),
      muted: get('muted') === '1' || Q.has('mute'),
      soundscape: model.soundscape || garden,
    }));
    $('#volume').value = audio.volume;
    $('#sound').checked = !audio.muted;
    $('#volume').oninput = e => {
      audio.volume = +e.target.value;
      put('volume', e.target.value);
    };
    $('#sound').onchange = e => {
      audio.muted = !e.target.checked;
      put('muted', e.target.checked ? '0' : '1');
    };
  }
  document.body.dataset.ready = '1';
  if (Q.has('tour')) tour?.start(+Q.get('tour') || 0).catch(console.error);
  return house;
}
