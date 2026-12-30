// Is the scene the same, mesh for mesh, and everything that is not drawn but matters (collision, doors, movable parts, objects)?      gpu.sh node scene.mjs <model> [high|medium|low]
// The order of the meshes and how they are grouped do not count; shape, place, layers, order of drawing, shadows, visibility and material do.
import { openPair, log, wants, differ, pairUp, few, finish, brief, model, plan, known, complaints, sides, alive } from './lib.mjs';
const q = ['low', 'medium', 'high'].find(wants) || 'high',
  P = await openPair({ query: 'quality=' + q, width: 640, height: 360 }),
  out = { sides, quality: q };
let bad = 0;
const say = (n, what) => {
  if (n) {
    bad += n;
    console.log(`\n${n} ${what}`);
  }
};
for (const [name, v] of Object.entries(plan.scenes)) {
  const R = await Promise.all(
      P.map(p =>
        p.run(async v => {
          __T.noDraw(true);
          await __T.go(v);
          const r = __T.meshes();
          __T.noDraw(false);
          return r;
        }, v)
      )
    ),
    rows = (s, L) => P[s].run(L => __T.rowsAt(L), L);
  // first by name and everything, then by name, then by shape and place
  const J = pairUp(...R.map(r => r.map(([n, h]) => [n, h]))),
    k = pairUp(
      J.onlyA.map(i => [R[0][i][2], '']),
      J.onlyB.map(i => [R[1][i][2], '-'])
    ),
    extra = k.changed.map(([a, b]) => [J.onlyA[a], J.onlyB[b]]),
    A = k.onlyA.map(i => J.onlyA[i]),
    B = k.onlyB.map(i => J.onlyB[i]),
    diffs = [];
  let vis = 0;
  {
    // meshes of one name that changed: pair those of the same shape first
    const a = J.changed.map(c => c[0]),
      b = J.changed.map(c => c[1]),
      s = pairUp(
        a.map(i => [R[0][i][0], R[0][i][2]]),
        b.map(i => [R[1][i][0], R[1][i][2]])
      );
    const L = [...s.changed.map(([x, y]) => [a[x], b[y]]), ...s.renamed.map(([x, y]) => [a[x], b[y]])];
    const used = new Set(L.map(x => x[0])),
      usedB = new Set(L.map(x => x[1])),
      ra = a.filter(i => !used.has(i)),
      rb = b.filter(i => !usedB.has(i));
    const m = new Map();
    for (const i of rb) {
      const id = R[1][i][0] + R[1][i][2];
      (m.get(id) || m.set(id, []).get(id)).push(i);
    }
    for (const i of ra) {
      const j = m.get(R[0][i][0] + R[0][i][2])?.shift();
      if (j !== undefined) L.push([i, j]);
    }
    J.changed = L;
  }
  const C = [...J.changed, ...extra];
  for (let c = 0; c < C.length; c += 500) {
    const part = C.slice(c, c + 500),
      [X, Y] = await Promise.all([
        rows(
          0,
          part.map(q => q[0])
        ),
        rows(
          1,
          part.map(q => q[1])
        ),
      ]);
    for (const [i, x] of X.entries()) {
      const y = Y[i],
        w = [];
      for (const f of new Set([...Object.keys(x), ...Object.keys(y)])) {
        const d = differ(x[f], y[f], 1e-5, f);
        if (d) w.push(d);
      }
      if (w.length) diffs.push([x.name || y.name, w]);
      if (w.some(d => d.at === 'visible')) vis++;
    }
  }
  out[name] = { meshes: R.map(r => r.length), differ: diffs.length, only: [A.length, B.length] };
  log(`${name}: ${R.map(r => r.length).join(' / ')} meshes, ${J.same} equal at once, ${J.changed.length + extra.length} looked at closely`);
  say(diffs.length, `meshes that differ (${name}${vis ? `, ${vis} of them in being visible` : ''}):`);
  few(
    diffs,
    ([n, w]) =>
      `${n}: ` +
      w
        .slice(0, 5)
        .map(d => `${d.at}: ${brief(d.a, 60)} -> ${brief(d.b, 60)}`)
        .join('; ')
  );
  if (A.length) {
    say(A.length, `meshes only in A (${name}):`);
    few(A, i => R[0][i][0] || '(no name)');
  }
  if (B.length) {
    say(B.length, `meshes only in B (${name}):`);
    few(B, i => R[1][i][0] || '(no name)');
  }
}
{
  const [x, y] = await Promise.all(P.map(p => p.run(() => __T.model()))),
    L = [];
  for (const k of known)
    if (k.data) {
      k.data(x);
      console.log('wanted, not counted: ' + k.why);
    }
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    const d = differ(x[k], y[k], 1e-6, k);
    if (d) L.push(d);
  }
  out.things = [Object.keys(x).length, Object.keys(y).length];
  out.thingDiffs = L.length;
  log(`${out.things.join(' / ')} things compared: objects, collision, doors, rooms, movable parts`);
  say(L.length, 'things that differ:');
  few(L, d => `${d.at}: ${brief(d.a)} -> ${brief(d.b)}`);
}
await alive(P);
bad += complaints(P);
await finish('scene', bad, out);
