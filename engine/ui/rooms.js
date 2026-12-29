const $ = q => document.querySelector(q),
  $$ = q => [...document.querySelectorAll(q)];
/** Room list, name of the room, floor plan, elevator and slice buttons: for models with rooms. floors: P.floors, plan: P.plan {x0, z0, scale, width, height, top} */
export function attachRooms(house, P, { controls, canvas, panel, menu, say, hush, sync }) {
  const floors = P.floors || ['Ground floor', 'First floor', 'Second floor', 'Third floor'],
    orbitName = (P.modes.find(m => m[0] === 'orbit') || [])[1] + ' view',
    list = $('#list'),
    places = Object.entries(house.places || {}).map(([k, s]) => [k, s.label]),
    groups = [
      ...(places.length ? [['Outside', places]] : []),
      ...floors.map((f, i) => [
        f,
        Object.entries(house.rooms)
          .filter(([, r]) => r.floor === i && !['closet', 'void', 'stair'].includes(r.kind))
          .map(([k, r]) => [k, r.label]),
      ]),
    ].filter(g => g[1].length);
  function place(r) {
    const R = house.rooms[r];
    $('#roomName').textContent = R ? R.label : 'Outside';
    $('#floorName').textContent = R && floors.length > 1 ? floors[R.floor] : '';
    $$('#list button').forEach(b => b.setAttribute('aria-current', b.dataset.go === r));
  }
  for (const [h, items] of groups) {
    const s = document.createElement('section'),
      t = document.createElement('h2');
    t.textContent = h;
    s.append(t);
    for (const [k, l] of items) {
      const b = document.createElement('button');
      b.textContent = l;
      b.dataset.go = k;
      b.onclick = () => {
        house.teleport(k);
        panel(null);
        canvas.focus();
      };
      s.append(b);
    }
    list.append(s);
  }
  $('#filter').oninput = e => {
    const q = e.target.value.toLowerCase();
    for (const s of list.children) {
      let any = false;
      for (const b of s.querySelectorAll('button')) {
        const m = b.textContent.toLowerCase().includes(q);
        b.hidden = !m;
        any ||= m;
      }
      s.hidden = !any;
    }
  };
  $('#roomsBtn').onclick = () => panel('#rooms');
  house.addEventListener('roomchange', e => house.mode !== 'orbit' && place(e.room));
  if ($('#autoDoors'))
    $('#autoDoors').onchange = e => {
      house.autoDoors = e.target.checked;
    };
  $$('#slice button').forEach(
    b =>
      (b.onclick = () => {
        house.setCutaway(b.dataset.cut === '' ? null : +b.dataset.cut);
      })
  );
  house.addEventListener('cutwait', () => say('Opening the house', 6e5));
  house.addEventListener('cutchange', () => {
    hush();
    sync();
  });
  $$('#lift button').forEach(b => (b.onclick = () => house.callElevator(+b.dataset.lift)));
  house.addEventListener('elevatorpanel', () => controls.unlock());

  // ---------------------------------------------------------------- plan
  const map = $('#map'),
    M = P.plan,
    mc = map?.getContext('2d'),
    pad = M?.top ?? 20,
    mx = x => (x - M.x0) * M.scale,
    mz = z => (z - M.z0) * M.scale + pad;
  let floor = 0;
  const plan = (show = map?.hidden) => {
    if (!map || map.hidden === !show) return;
    map.hidden = !show;
    if (show) menu(false);
    $('#planBtn').setAttribute('aria-pressed', show);
  };
  function draw() {
    const p = house.player.pos,
      R = house.rooms[house.room],
      top = floors.length - 1;
    floor = R ? R.floor : house.floorAt ? house.floorAt(p.y) : Math.max(0, Math.min(top, Math.round((p.y - 0.3) / 3.048)));
    mc.clearRect(0, 0, map.width, map.height);
    mc.lineWidth = 2;
    mc.strokeStyle = '#17232b';
    for (const [k, r] of Object.entries(house.rooms)) {
      if (r.floor !== floor || r.kind === 'void') continue;
      mc.beginPath();
      r.polygon.forEach(([x, z], i) => mc[i ? 'lineTo' : 'moveTo'](mx(x), mz(z)));
      mc.closePath();
      mc.fillStyle = k === house.room ? '#8fd0d2' : r.kind === 'bath' ? '#dfe9ea' : r.kind === 'closet' ? '#e6e1d5' : '#fff';
      mc.fill();
      mc.stroke();
    }
    mc.save();
    mc.translate(mx(p.x), mz(p.z));
    mc.rotate(-house.player.yaw);
    mc.fillStyle = '#d2452b';
    mc.beginPath();
    mc.moveTo(0, -15);
    mc.lineTo(9, 10);
    mc.lineTo(0, 5);
    mc.lineTo(-9, 10);
    mc.fill();
    mc.restore();
  }
  if (map) {
    $('#planBtn').onclick = () => plan();
    map.onclick = e => {
      const r = map.getBoundingClientRect(),
        x = (((e.clientX - r.x) / r.width) * map.width) / M.scale + M.x0,
        z = (((e.clientY - r.y) / r.height) * map.height - pad) / M.scale + M.z0;
      for (const q of Object.values(house.rooms))
        if (q.floor === floor && house._inside(q.polygon, x, z)) {
          house.teleport({ position: [x, q.y, z], yaw: (house.player.yaw * 180) / Math.PI, pitch: -4 });
          canvas.focus();
          return;
        }
    };
  }
  const L = $('#lift');
  return {
    plan,
    /** a few times a second */
    tick() {
      if (L) {
        L.hidden = !(house.mode !== 'orbit' && house.inElevator());
        if (!L.hidden)
          $$('#lift button').forEach(b =>
            b.setAttribute('aria-pressed', +b.dataset.lift === (house.elevator.moving ? house.elevator.dest : house.elevator.floor))
          );
      }
      if (map && !map.hidden) draw();
    },
    sync() {
      const orbit = house.mode === 'orbit';
      if ($('#slice')) $('#slice').hidden = !orbit;
      map?.classList.toggle('off', orbit);
      $$('#slice button').forEach(b => b.setAttribute('aria-pressed', b.dataset.cut === (house.cutaway ?? '') + ''));
      if (orbit) {
        $('#roomName').textContent = orbitName;
        $('#floorName').textContent = '';
      } else place(house.room);
    },
  };
}
