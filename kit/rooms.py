"""Rooms: which can be seen from which, where a visitor stands on arrival, what the viewer is told about doors."""
import numpy as np
import shapely
from shapely.geometry import Polygon
from .geo import see_through
from .rays import Tracer, sphere


def around(S):
    """every pair of rooms that touch through a door, a passage or an open boundary"""
    return {tuple(sorted(q)) for q in [tuple(d['rooms']) for d in S.doors] + [tuple(l) for l in S.links]}


def visible(S, h=.05):
    """potentially visible rooms, all doors open: rays marched over a 5 cm plan of every storey"""
    names = list(S.rooms)
    pvs = {r: {r} for r in names}
    a = np.radians(np.arange(0, 360, .5))
    dx, dy = np.cos(a), np.sin(a)
    for f in {r['floor'] for r in S.rooms.values()}:
        L = [r for r in names if S.rooms[r]['floor'] == f]
        pts = np.vstack([S.rooms[r]['poly'] for r in L])
        x0, y0 = pts.min(0) - .5
        nx, ny = np.ceil((pts.max(0) + .5 - (x0, y0)) / h).astype(int)
        gx, gy = np.meshgrid(x0 + (np.arange(nx) + .5) * h, y0 + (np.arange(ny) + .5) * h)
        g = np.full((ny, nx), -1)
        for r in L:
            g[shapely.contains_xy(Polygon(S.rooms[r]['poly']), gx, gy)] = names.index(r)
        for o in S.openings:
            if 'EXT' in o['rooms'] or not any(r in L for r in o['rooms']) or o['kind'] == 'window':
                continue
            u, v = (gx - o['c'][0]) * o['e'][0] + (gy - o['c'][1]) * o['e'][1], (gx - o['c'][0]) * o['n'][0] + (gy - o['c'][1]) * o['n'][1]
            g[(np.abs(u) < o['w'] / 2) & (np.abs(v) < o['t'] / 2 + h) & (g < 0)] = -2
        for p, q in S.links:                              # boundaries without a wall: close the thin gap between two outlines
            if p in L and q in L:
                A, B = (Polygon(S.rooms[r]['poly']).buffer(.2, join_style=2) for r in (p, q))
                g[shapely.contains_xy(A.intersection(B), gx, gy) & (g < 0)] = -2
        for r in L:
            i = names.index(r)
            yy, xx = np.where(g == i)
            if not len(yy):
                continue
            s = np.random.default_rng(0).choice(len(yy), min(260, len(yy)), replace=False)
            x, y = np.repeat(xx[s] + .5, len(a)), np.repeat(yy[s] + .5, len(a))
            ax, ay = np.tile(dx, len(s)), np.tile(dy, len(s))
            while len(x):
                x, y = x + ax, y + ay
                ok = (x >= 0) & (y >= 0) & (x < nx) & (y < ny)
                x, y, ax, ay = x[ok], y[ok], ax[ok], ay[ok]
                c = g[y.astype(int), x.astype(int)]
                pvs[r] |= {names[k] for k in np.unique(c[c >= 0])}
                ok = c != -1
                x, y, ax, ay = x[ok], y[ok], ax[ok], ay[ok]
    for a_ in names:
        for b in list(pvs[a_]):
            pvs[b].add(a_)
    return pvs


def standing(tr, x, y, z, r=.25, heights=(.3, .8, 1.3, 1.7)):
    """can somebody stand here? floor below, nothing within r"""
    j, t = tr.hit([(x, y, z + 1.)], [(0, 0, -1.)])
    if j[0] < 0 or abs(t[0] - 1.) > .06:
        return False
    a = np.linspace(0, 2 * np.pi, 12, endpoint=False)
    D = np.tile(np.c_[np.cos(a), np.sin(a), 0 * a], (len(heights), 1))
    _, t = tr.hit(np.repeat([(x, y, z + q) for q in heights], 12, 0), D)
    return bool((t > r).all())


def swept(S, objects, floor=None):
    """floor area every hinged leaf passes over, with its place in the wall: [(polygon, centre of the opening, half width)]"""
    by, out = {o.name: o for o in objects}, []
    for d in S.doors:
        o = S.openings[d['opening']]
        f = {S.rooms[r]['floor'] for r in d['rooms'] if r in S.rooms}
        if floor is not None and floor not in f:
            continue
        P = Polygon()
        if d['type'] == 'hinge':
            M = by[d['object']].M[0]
            m = np.mean(by[d['object']].bounds(), 0) - M[:3, 3]              # from the hinge to the middle of the leaf
            a = np.arctan2(m[1], m[0]) + np.radians(d['angle']) * np.linspace(0, 1, 13)
            P = Polygon(np.vstack([M[:2, 3], M[:2, 3] + o['w'] * np.c_[np.cos(a), np.sin(a)]])).buffer(0)
        out.append((P, np.asarray(o['c'][:2], float), o['w'] / 2))
    return out


def find_spawn(tr, room, doors=(), eye=1.6):
    """standing place and direction with the widest view of the room: never where a door swings (+ .35 m), 1.2 m from
    doors where the room allows it, and rather not facing a door. doors: from swept()"""
    keep = shapely.unary_union([d[0].buffer(.35) for d in doors if not d[0].is_empty])
    for free in (True, False):
        r = _spawn(tr, room, doors, keep if free else Polygon(), eye)
        if r:
            return r
    c = Polygon(room['poly']).representative_point()
    return c.x, c.y, 0.


def _spawn(tr, room, doors, keep, eye):
    P = Polygon(room['poly'])
    x0, y0, x1, y1 = P.bounds
    st = max(.2, min(.5, max(x1 - x0, y1 - y0) / 12))
    best = None
    for rad in (.34, .24, .16):
        for x in np.arange(x0 + rad, x1, st):
            for y in np.arange(y0 + rad, y1, st):
                if not shapely.contains_xy(P, x, y) or shapely.contains_xy(keep, x, y) or not standing(tr, x, y, room['z'], rad):
                    continue
                az = np.radians(np.arange(0, 360, 7.5))
                D = np.concatenate([np.c_[np.sin(az), np.cos(az), 0 * az + k] for k in (-.45, -.15, .1)])
                _, t = tr.hit(np.tile((x, y, room['z'] + eye), (len(D), 1)), D / np.linalg.norm(D, axis=1, keepdims=True))
                t = np.minimum(t, 7.).reshape(3, -1).mean(0) - 2.5 * (t.reshape(3, -1).min(0) < .7)
                s = np.convolve(np.r_[t[-5:], t, t[:5]], np.ones(11) / 11, 'valid')          # mean over 80 degrees
                for _, c, w in doors:
                    dx, dy = c[0] - x, c[1] - y
                    far = np.hypot(dx, dy)
                    s = s - 4 * max(0, 1.2 - far)
                    turn = np.abs((np.degrees(az - np.arctan2(dx, dy)) + 180) % 360 - 180)
                    s = s - 1.5 * (far < 4) * np.clip(1 - turn / 45, 0, 1)
                k = int(np.argmax(s))
                if best is None or s[k] > best[0]:
                    best = (s[k], x, y, float(np.degrees(az[k])))
        if best:
            return best[1:]
    return None


def still(s, glass=False):
    """all solid triangles that never move, both states; glass: panes and closed doors too"""
    shut = {d['object'] for d in s.S.doors} if glass else ()
    T = [o.tris(solid=not glass) for o in s.objects if not o.dyn or o.name in shut]
    return np.concatenate(T) if T else np.zeros((0, 3, 3))


def describe(s):
    """the rooms part of scene.json"""
    S = s.S
    if not S.rooms:
        return {}
    pvs, out = visible(S), {}
    outside = {r for q in S.openings if 'EXT' in q['rooms'] for r in q['rooms'] if r != 'EXT'}
    tr = Tracer(still(s, glass=True))                                 # a pane ends the view: the room counts, not the garden
    for id, r in S.rooms.items():
        x, y, c = r['spawn'] or find_spawn(tr, r, swept(S, s.objects, r['floor']))
        r['stand'] = (x, y, c)
        out[id] = dict(label=r['label'], kind=r['kind'], floor=r['floor'], y=round(r['z'], 4), top=round(r['top'], 4),
                       area=round(Polygon(r['poly']).area, 2), polygon=[[round(a, 4), round(-b, 4)] for a, b in r['poly']],
                       spawn=dict(position=[round(x, 3), round(r['z'], 3), round(-y, 3)], yaw=round(-c, 1)),
                       visible=sorted(pvs[id]), windows=id in outside,
                       seats=[seat(q) for q in S.seats if q['room'] == id])
    return out


def seat(q):
    x, y, z = q['pos']
    return dict(object=q['object'], position=[round(x, 3), round(z, 3), round(-y, 3)], yaw=round(-q['compass'], 1),
                **({'state': q['state']} if q['state'] != 'common' else {}))


def doors(s):
    """the doors part of scene.json"""
    v3 = lambda p: [round(float(p[0]), 4), round(float(p[2]), 4), round(-float(p[1]), 4)]
    by = {o.name: o for o in s.objects}
    out = []
    for d in s.S.doors:
        o = by[d['object']]
        lo, hi = o.bounds()
        a, b = v3((lo[0], hi[1], lo[2])), v3((hi[0], lo[1], hi[2]))
        out.append(dict(object=d['object'], type=d['type'], rooms=list(d['rooms']), pivot=v3(o.M[0][:3, 3]), center=v3((lo + hi) / 2),
                        min=a, max=b, followers=d['followers'],
                        **(dict(angle=d['angle']) if d['type'] == 'hinge' else dict(slide=v3(d['slide'])))))
    return out
