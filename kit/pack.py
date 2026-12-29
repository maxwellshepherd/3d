"""Writes the package the viewer loads: scene.json, scene.bin.gz (integers, differences, byte planes), colliders."""
import gzip
import json
import os
import numpy as np
import shapely
from . import layout, rooms
from .faces import hidden_part
from .geo import MATS, see_through
from .rays import Tracer

v3 = lambda V: np.c_[V[:, 0], V[:, 2], -V[:, 1]]          # x east, y north, z up -> x east, y up, z south


class Blob:
    """columns of integers: difference to the row above, zigzag, low bytes first. Compresses three times better than floats"""

    def __init__(s):
        s.parts, s.pos = [], 0

    def put(s, a, kind):
        a = np.asarray(a).reshape(len(a), -1).astype('i8')
        d = np.diff(a, axis=0, prepend=np.zeros((1, a.shape[1]), 'i8')).T.ravel()
        u = ((d << 1) ^ (d >> 63)).astype('u8')
        if u.max(initial=0) >= 2**32:
            raise ValueError('number too large for the package')
        nb = 2 if u.max(initial=0) < 65536 else 4
        b = u.astype(f'<u{nb}').view('u1').reshape(-1, nb).T.tobytes()
        s.parts.append(b)
        r = [s.pos, len(a), a.shape[1], nb, kind]
        s.pos += len(b)
        return r

    def geometry(s, L):
        """L: list of (V, N, U, F, light place or None)"""
        n = np.cumsum([0] + [len(q[0]) for q in L])
        V, N, U = (np.vstack([q[k] for q in L]) for k in range(3))
        F = np.vstack([q[3] + b for q, b in zip(L, n)])
        P = v3(V)
        step = 2.5e-4 if np.abs(P).max(initial=0) < 400 else 4e-3
        U = U * [1, -1] + [0, 1]
        U = U - np.floor(U.min(0) + 1e-6)
        g = dict(p=s.put(np.rint(P / step), 'f4'), ps=step, n=s.put(np.rint(v3(N) * 127), 'i1'), u=s.put(np.rint(U * 4096), 'f4'),
                 i=s.put(F.reshape(-1, 1), 'u4'))
        if L[0][4] is not None:
            g['l'] = s.put(np.rint(np.vstack([q[4] for q in L]) / layout.SIZE * 65535), 'u2')
        return g


def read(blob, r):
    """the opposite of Blob.put, as the viewer does it"""
    pos, n, k, nb, _ = r
    b = np.frombuffer(blob, 'u1', n * k * nb, pos).reshape(nb, -1).T
    u = np.ascontiguousarray(b).view(f'<u{nb}').ravel().astype('i8')
    return np.cumsum(((u >> 1) ^ -(u & 1)).reshape(k, n), axis=1).T


def linear(h):
    h = h.lstrip('#')
    return [round(c / 12.92 if c <= .04045 else ((c + .055) / 1.055)**2.4, 4) for c in (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))]


def material(M, have):
    """have(name) tells whether a texture exists"""
    t = M['tex']
    pick = lambda k, e: M[k] or None if M[k] is not None else t + e if t and have(t + e) else None
    from .geo import texture_size
    size = M['size'] or texture_size(t)
    from . import textures
    rtex = pick('rtex', '_r')
    own = rtex and t in textures.SPECS and rtex == t + '_r'
    rough = M['rough'] if M['rough'] is not None else textures.mean_rough(t) if t in textures.SPECS else .6
    r = dict(color=linear(M['color']), map=t, nrm=pick('nrm', '_n'), rtex=rtex, rough=round(min(1., 1.3 * rough) if own else rough, 3), metal=M['metal'],
             ns=M['ns'], emis=linear(M['emis']) if M['emis'] else None, estr=M['estr'], alpha=M['alpha'], op=M['opacity'],
             ds=bool(M['ds']), size=list(size))
    for k in ('glass', 'kind', 'lamp', 'group'):
        if M.get(k):
            r[k] = M[k]
    return r


def zone(o):
    """rough place, so that things far apart are not one draw call"""
    if o.dyn:
        return 'dyn:' + o.key
    if any(MATS[c.m]['kind'] in ('mirror', 'tv') for c in o.ch):      # each one is switched or drawn by itself
        return 'own:' + o.key
    if o.room:
        return 'I'
    if o.fine:
        return 'N'
    lo, hi = o.bounds()
    if (hi - lo)[:2].max() > 60:
        return 'F'
    x, y = (lo + hi)[:2] / 2
    return ('E' if x > 0 else 'W') if abs(x) > abs(y) else 'N2' if y > 0 else 'S'


def collider(s, state):
    """triangles a visitor stands on or bumps into"""
    T = []
    for o in s.objects:
        if o.state not in ('common', state) or o.dyn:
            continue
        c = o.coll
        if c == 'auto':
            c = 'mesh' if o.cat in ('structure', 'floor', 'ground', 'ceiling') else 'box' if o.cat == 'furniture' else None
        if c == 'mesh':
            T.append(o.tris(solid=True))
        elif c == 'box' or c:
            A = o.M[0]
            if c == 'box':
                q = (o.corners() - A[:3, 3]) @ np.linalg.inv(A[:3, :3]).T
                c = [(q.min(0), q.max(0))]
            T += [box_triangles(lo, hi, A) for lo, hi in c]
    for b in s.S.blocks:
        if b['state'] in ('common', state):
            T.append(box_triangles(b['lo'], b['hi'], b.get('M', np.eye(4))))
    return np.concatenate(T) if T else np.zeros((0, 3, 3))


def box_triangles(lo, hi, M):
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    c = np.array([[(lo, hi)[i][0], (lo, hi)[j][1], (lo, hi)[k][2]] for k in (0, 1) for j, i in ((0, 0), (0, 1), (1, 1), (1, 0))])
    c = c @ M[:3, :3].T + M[:3, 3]
    return c[[(0, 2, 1), (0, 3, 2), (4, 5, 6), (4, 6, 7), (0, 1, 5), (0, 5, 4), (1, 2, 6), (1, 6, 5), (2, 3, 7), (2, 7, 6), (3, 0, 4), (3, 4, 7)]]


SURFACES = dict(grass=0, stone=1, gravel=2, boards=3, carpet=4)


def surfaces(s, cell=.25):
    """what a foot meets, on a grid over the near area (seen from 1.9 m above ground)"""
    near = s.S.opt['surf'] or s.S.opt['near']
    L = [o for o in s.objects if o.surface and not o.dyn]
    if not near or not L:
        return None
    T, own = [], []
    for o in L:
        t = o.tris()
        T.append(t)
        own.append(np.full(len(t), SURFACES[o.surface]))
    tr, own = Tracer(np.concatenate(T)), np.concatenate(own)
    x0, y0, x1, y1 = near
    nx, nz = int((x1 - x0) / cell), int((y1 - y0) / cell)
    X, Z = np.meshgrid(x0 + (np.arange(nx) + .5) * cell, -y1 + (np.arange(nz) + .5) * cell)
    O = np.c_[X.ravel(), -Z.ravel(), np.full(X.size, 1.9)]
    j, _ = tr.hit(O, np.tile((0, 0, -1.), (len(O), 1)))
    return dict(x0=x0, z0=-y1, nx=nx, nz=nz, c=cell, d=''.join(map(str, np.where(j < 0, 0, own[np.maximum(j, 0)]))))


def storeys(s):
    """height of every storey, and its outer outlines"""
    R = s.S.rooms.values()
    on = lambda f: [r for r in R if r['floor'] == f]
    n = max(r['floor'] for r in R) + 1
    return dict(floors=[round(min([r['z'] for r in on(f)] or [0]), 4) for f in range(n)],
                footprints=[[[[round(x, 4), round(-y, 4)] for x, y in P] for P in s.S.footprints.get(f) or [r['poly'] for r in on(f)]] for f in range(n)])


def write(s, have=lambda n: True, light=None):
    """scene.json, scene.bin.gz and the colliders. light: dict with roomLight from the bake"""
    S, blob, B, objs = s.S, Blob(), {}, []
    for o in s.objects:
        lo, hi = o.bounds()
        lo, hi = v3(np.array([lo, hi])).min(0), v3(np.array([lo, hi])).max(0)
        q = dict(n=o.name, s=o.state, a=o.area, c=o.cat, src=o.src, p=[], b=[round(float(x), 3) for x in (*lo, *hi)])
        pivot = np.zeros(3)
        if o.room:
            q['r'] = o.room
        if o.dyn:
            pivot = o.M[0][:3, 3]
            d = dict(o.dyn)
            if 'move' in d and 'name' in d:
                d['move'] = [round(float(x), 4) for x in np.asarray(d['move'], float) / .3048]
            else:
                d.pop('move', None)                      # doors: see `doors`
            q['dyn'], q['at'] = d, np.round(v3(pivot[None])[0], 4).tolist()
        for c in o.ch:
            if not len(c.F):
                continue
            l, at = (None, np.full(len(c.V), -1)) if layout.UNLIT(c.m) or o.at is None else layout.luv(o, c)
            for a in np.unique(at[c.F[:, 0]]):
                u, inv = np.unique(c.F[at[c.F[:, 0]] == a], return_inverse=True)
                f = inv.reshape(-1, 3)
                hint = o.cat if o.cat in ('water', 'glass') else '' if o.shadow else 'noshadow'
                k = (c.m, o.state, int(a), zone(o), hint, o.room or '')
                b = B.setdefault(k, dict(L=[], nv=0, nf=0))
                q['p'].append([k, b['nf'] * 3, len(f) * 3, b['nv'], len(u)])
                b['L'].append((c.V[u] - pivot, c.N[u], c.U[u], f, None if l is None else l[u]))
                b['nv'] += len(u)
                b['nf'] += len(f)
        objs.append(q)
    number = {k: i for i, k in enumerate(B)}
    buckets = [dict(m=k[0], s=k[1], a=k[2], z=k[3], c=k[4], **({'r': k[5]} if k[5] else {}), nv=b['nv'], ni=b['nf'] * 3, **blob.geometry(b['L']))
               for k, b in B.items()]
    for q in objs:
        q['p'] = [[number[p[0]], *p[1:]] for p in q['p']]
    protos = {}
    for n in sorted({c['proto'] for c in s.cells}):
        p = protos[n] = dict(h=s.height[n][0], r=s.height[n][1], lv=[])
        for l in sorted(S.protos[n]):
            by = {}
            for o in S.protos[n][l]:
                for c in o.ch:
                    by.setdefault(c.m, []).append((c.V, c.N, c.U, c.F, None))
            p['lv'].append([dict(m=m, **blob.geometry(g)) for m, g in by.items()])
    inst = []
    for c in s.cells:
        M = c['M']
        t = blob.put(np.rint(np.c_[v3(M[:, :3]) * 1000, (M[:, 3] % (2 * np.pi)) * 1e4, M[:, 4:7] * 1000, M[:, 7] * 100]), 'f4')
        inst.append(dict(p=c['proto'], s=c['state'], w=c['wind'], f=c['far'], src=c['src'], a=c['area'], n=len(M), two=int(c['two']), at=c['first'],
                         t=t, **({'r': c['room']} if c['room'] else {})))
    used = {b['m'] for b in buckets} | {g['m'] for p in protos.values() for l in p['lv'] for g in l}
    J = dict(name=S.name, states=list(s.states), buckets=buckets, objects=objs, protos=protos, inst=inst,
             mats={m: material(M, have) for m, M in MATS.items() if m in used},
             atlases=[{k: v for k, v in a.items() if k in ('cls', 'h', 'in')} for a in s.atlases], probes=len(s.probes),
             lights=[dict(kind='point' if l['kind'] == 'point' else 'disc', pos=v3(l['pos'][None])[0].round(3).tolist(), power=l['power'], size=l['size'],
                          color=list(l['color']), dir=v3(l['dir'][None])[0].round(3).tolist(), room=l['room'], group='lamp',
                          **({'s': l['state']} if l['state'] != 'common' else {})) for l in S.lights],
             fires=[dict(pos=v3(np.array([f['pos']]))[0].round(3).tolist(), r=f['r'], h=f['h'], n=f['n'], power=f['power'],
                         **({'s': f['state']} if f['state'] != 'common' else {})) for f in S.fires],
             views={k: dict(label=v['label'], group=v['group'], position=v3(np.array([v['pos']]))[0].round(3).tolist(), yaw=-v['compass'], pitch=v['pitch'],
                            **({'state': v['state']} if v['state'] else {})) for k, v in S.views.items()},
             start=S.start, sun=list(S.opt['sun']))
    if s.rooms:
        J.update(storeys(s), rooms=s.rooms, links=[list(l) for l in S.links], doors=rooms.doors(s),
                 outdoorSeats=[rooms.seat(q) for q in S.seats if not q['room']])
    elif S.seats:
        J['outdoorSeats'] = [rooms.seat(q) for q in S.seats]
    f = surfaces(s)
    if f:
        J['surf'] = f
    if light and s.rooms:
        J['roomLight'] = light
    data = b''.join(blob.parts)
    save(s.assets + 'scene.bin.gz', gzip.compress(data, 9, mtime=0))
    save(s.assets + 'scene.json', json.dumps(J, separators=(',', ':'), allow_nan=False).encode())
    for st in s.states:
        c = np.rint(v3(collider(s, st).reshape(-1, 3)) * 500).astype('<i4')
        save(s.assets + f'coll_{st}.bin.gz', gzip.compress(c.tobytes(), 9, mtime=0))
    tri = sum(b['ni'] for b in buckets) // 3
    far = sum(c['n'] * sum(g['i'][1] for g in protos[c['p']]['lv'][0]) for c in inst) // 3
    s.say(f'package: {len(buckets)} buckets, {tri} triangles, plants {far} (near versions), scene.bin {len(data) / 1e6:.1f} MB, packed '
          f'{os.path.getsize(s.assets + "scene.bin.gz") / 1e6:.2f} MB')
    return J, data


def save(path, b):
    """write only when something changed, so that dates of files stay meaningful"""
    if os.path.exists(path) and open(path, 'rb').read() == b:
        return
    with open(path + '.new', 'wb') as f:
        f.write(b)
    os.replace(path + '.new', path)
