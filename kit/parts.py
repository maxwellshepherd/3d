"""Building parts made from the primitives: a house of rooms with openings, windows, doors, roofs, stairs, railings, planks."""
import numpy as np
import shapely
import shapely.affinity
from shapely.geometry import LineString, Point, Polygon, box as rectangle
from shapely.ops import unary_union
from . import scene as sc
from .geo import T, frame, polygons, unit
from .scene import obj

Z = np.array([0, 0, 1.])


# ---------------------------------------------------------------- a house from room outlines
class House:
    """One storey: rooms (inner outlines) inside a footprint (outer outline). Every room gets its own floor, ceiling and
    wall faces, so nothing is ever seen from behind and the viewer can leave out rooms that are out of sight.

        h = House('house', footprint, z=0, top=2.6)
        h.room('living', 'Living room', 'common', [(..),..], floor='oak', wall='plaster')
        h.door('hall', 'living', (x, y));  h.window('living', (x, y), 1.6, sill=.9, head=2.2)
        h.build()

    A place (x, y) of an opening is any point on or in the wall; direction and thickness of the wall are found there."""

    def __init__(s, name, footprint, z=0., top=2.6, base=-.3, eave=None, outside='white', trim='white', skirting=.07,
                 state='common', floor=0):
        s.name, s.z, s.top, s.base, s.eave = name, z, top, base, eave if eave is not None else top + .25
        s.foot = shapely.geometry.polygon.orient(Polygon(footprint))
        s.outside, s.trim, s.skirt, s.state, s.floor = outside, trim, skirting, state, floor
        s.R, s.op = {}, []
        sc.S.footprints.setdefault(floor, []).append([(x * sc.S.k, y * sc.S.k) for x, y in s.foot.exterior.coords[:-1]])

    def room(s, id, label, kind, polygon, floor='white', wall='white', ceiling='white', surface='boards', spawn=None,
             walls=None, floor_along=None, top=None):
        """walls: {number of the side: material} for walls that differ (side 0 runs from corner 0 to corner 1)"""
        sc.room(id, label, kind, polygon, s.floor, s.z, top or s.top, spawn)
        P = Polygon(polygon)
        flip = not P.exterior.is_ccw
        n = len(polygon)
        walls = {(n - 2 - i) % n if flip else i: m for i, m in (walls or {}).items()}
        s.R[id] = dict(P=shapely.geometry.polygon.orient(P), floor=floor, wall=wall, ceiling=ceiling, surface=surface,
                       walls=walls, along=floor_along, top=top or s.top)
        if not s.foot.buffer(1e-6).covers(P):
            raise ValueError(f'room {id} reaches out of the footprint of {s.name}')

    # ---- openings
    def _wall_at(s, room, at):
        """frame of the opening: x along the wall, y from `room` to the other side, origin in the middle of the wall"""
        P, best = s.R[room]['P'], None
        c = np.array(P.exterior.coords)
        for a, b in zip(c[:-1], c[1:]):
            d = LineString([a, b]).distance(Point(at))
            if best is None or d < best[0]:
                best = (d, a, unit(b - a))
        _, a, e = best
        n = np.array([e[1], -e[0]])                        # out of the room
        p = a + e * (np.array(at) - a).dot(e)              # on the wall face of the room
        far = None
        for g in [r['P'] for k, r in s.R.items() if k != room] + [s.foot]:
            hit = LineString([p + n * .004, p + n * 1.2]).intersection(g.exterior)
            if not hit.is_empty:
                t = Point(p).distance(hit)
                far = t if far is None else min(far, t)
        if far is None:
            raise ValueError(f'{s.name}: no wall at {at} beside room {room}')
        return p + n * far / 2, e, n, far

    def _open(s, kind, a, b, at, w, z0, z1, **k):
        c, e, n, t = s._wall_at(a, at)
        o = dict(kind=kind, a=a, b=b, c=c, e=-e, n=n, t=t, w=w, z0=z0, z1=z1, i=len(s.op), **k)      # -e: x = y cross z
        o['M'] = frame((*c, s.z), (*o['e'], 0), (*n, 0))
        for q in s.op:
            if np.linalg.norm(q['c'] - c) < (q['w'] + w) / 2 and abs(q['n'] @ n) > .9 and abs((q['c'] - c) @ n) < .3 \
                    and min(q['z1'], z1) > max(q['z0'], z0):
                raise ValueError(f'{s.name}: openings {q["i"]} ({q["kind"]}) and {o["i"]} ({kind}) at {at} overlap')
        s.op.append(o)
        o['number'] = len(sc.S.openings)
        sc.S.openings.append(dict(kind=kind, rooms=(a, b), c=c * sc.S.k, e=o['e'], n=n, t=t * sc.S.k, w=w * sc.S.k,
                                  z0=(s.z + z0) * sc.S.k, z1=(s.z + z1) * sc.S.k, state=s.state))
        return o

    def door(s, a, b, at, w=.86, h=2.06, hinge='left', into='b', style='panel', mat=None, angle=88, handle='metal', glass=None):
        """hinged door between room a and b ('EXT' = outdoors). hinge: side as seen from room a; into: room it opens to"""
        s._open('door', a, b, at, w, 0, h, hinge=hinge, into=into, style=style, mat=mat, angle=angle, handle=handle, glass=glass)

    def slider(s, a, b, at, w=2.8, h=2.2, panels=2, moving=0, mat='black', handle='metal'):
        """sliding glass door; panel number `moving` (from the left, seen from a) runs over its neighbour"""
        s._open('slider', a, b, at, w, 0, h, panels=panels, moving=moving, mat=mat, handle=handle)

    def passage(s, a, b, at, w=1., h=2.2):
        """opening without a door"""
        s._open('passage', a, b, at, w, 0, h)
        sc.link(a, b)

    def window(s, a, at, w=1.2, sill=.9, head=2.1, panes=1, mat='black', bar=.05, sill_mat=None, frost=None):
        """window with fixed panes; frost: material that replaces the clear glass"""
        s._open('window', a, 'EXT', at, w, sill, head, panes=panes, mat=mat, bar=bar, sill_mat=sill_mat, frost=frost)

    # ---- faces with holes
    def _holes(s, a, b, room):
        """openings that cut the face from a to b, as rectangles (distance from a, height)"""
        e = unit(b - a)
        n = np.array([e[1], -e[0]])
        out = []
        for o in s.op:
            if room not in (o['a'], o['b']) or abs(o['n'] @ n) < .999 or abs((o['c'] - a) @ n) > o['t'] / 2 + .01:
                continue
            m = (o['c'] - a) @ e
            if -.01 < m < np.linalg.norm(b - a) + .01:
                q = LINER
                low = o['z0'] - q if o['z0'] > 0 else 0 if room == 'EXT' else -.5      # below an outer door the wall goes on
                out.append(rectangle(m - o['w'] / 2 - q, low, m + o['w'] / 2 + q, o['z1'] + q))
        return out

    def _faces(s, o, ring, room, z0, z1, mat, inside, mats={}):
        c = np.array(ring.coords)
        for i, (a, b) in enumerate(zip(c[:-1], c[1:])):
            L = np.linalg.norm(b - a)
            if L < 1e-4:
                continue
            P = rectangle(0, z0, L, z1)
            for h in s._holes(a, b, room):
                P = P.difference(h)
            m = mats.get(i, mat)
            e = (b - a) / L
            if inside:       # seen from the room: x runs from b to a
                P = shapely.transform(P, lambda q: np.c_[L - q[:, 0], q[:, 1]])
                o.poly(m, P, (*b, s.z), (*-e, 0), Z)
            else:
                o.poly(m, P, (*a, s.z), (*e, 0), Z, along='b' if s._upright(m) else 'a')

    @staticmethod
    def _upright(m):
        from .geo import MATS
        return MATS[m].get('upright', False)

    def build(s):
        """make all objects; call it once, after the last opening"""
        n, st = s.name, s.state
        for id, r in s.R.items():
            P, top = r['P'], r['top']
            thresholds = [s._threshold(o) for o in s.op if o['a'] == id and o['z0'] == 0]
            f = obj(f'{n}_{id}_floor', id, 'floor', st, coll='mesh', surface=r['surface'])
            f.poly(r['floor'], unary_union([P, *thresholds]), (0, 0, s.z), along=r['along'] or 'a')
            c = obj(f'{n}_{id}_ceiling', id, 'ceiling', st, coll='mesh', lm=.6)
            c.poly(r['ceiling'], shapely.transform(P, lambda q: q * [1, -1]), (0, 0, s.z + top), (1, 0, 0), (0, -1, 0))
            w = obj(f'{n}_{id}_walls', id, 'structure', st, coll='mesh')
            s._faces(w, P.exterior, id, 0, top, r['wall'], True, r['walls'])
            if s.skirt:
                s._skirting(id, P)
        if s.outside:
            w = obj(f'{n}_outside', None, 'structure', st, coll='mesh')
            s._faces(w, s.foot.exterior, 'EXT', s.base - s.z, s.eave - s.z, s.outside, False)
        for o in s.op:
            {'window': s._window, 'door': s._door, 'slider': s._slider, 'passage': s._passage}[o['kind']](o)

    def _threshold(s, o):
        """floor of room a runs on through the wall"""
        x, y, t = o['e'] * o['w'] / 2, o['n'], o['t'] / 2
        return Polygon([o['c'] - x - y * (t + .01), o['c'] + x - y * (t + .01), o['c'] + x + y * t, o['c'] - x + y * t])

    def _skirting(s, id, P):
        """boards along the foot of the walls, with gaps at the doors"""
        o = obj(f'{n}_{id}_skirting' if (n := s.name) else id, id, 'decor', s.state, coll=None, lm=.6)
        t, h = .014, s.skirt
        gap = [s._threshold(q).buffer(CASING + LINER, join_style=2) for q in s.op if id in (q['a'], q['b']) and q['z0'] == 0]
        c = np.array(P.exterior.coords)[:-1]
        k = len(c)
        for i in range(k):
            a, b = c[i], c[(i + 1) % k]
            line = LineString([a, b]).difference(unary_union(gap)) if gap else LineString([a, b])
            e = unit(b - a)
            n2 = np.array([-e[1], e[0]])                       # into the room
            for g in getattr(line, 'geoms', [line]):
                if g.length < .02:
                    continue
                p, q = (np.array(v) for v in (g.coords[0], g.coords[-1]))
                if (q - p) @ e < 0:
                    p, q = q, p
                before = unit(a - c[i - 1])                  # one of two boards gives way at a corner
                if np.allclose(p, a):
                    p = p + e * (t if before[0] * e[1] - before[1] * e[0] > 0 else -t)
                with o.push(frame((*q, s.z), (*-e, 0), (*-n2, 0))):      # x along, y into the wall
                    o.box(s.trim, (0, -t, 0), (np.linalg.norm(q - p), .001, h), b=.004, skip='y+ z-')

    # ---- what stands in the openings (local frame: x along the wall, y from room a outwards, z up)
    def _liner(s, o, room_mat, sill=False):
        """boards that line the hole, casing on both sides"""
        w, t, z0, z1, q = o['w'] / 2, o['t'] / 2, o['z0'], o['z1'], LINER
        g = obj(f'{s.name}_{o["kind"]}{o["i"]}_frame', f'D|{o["a"]}|{o["b"]}', 'structure', s.state, coll='mesh')
        g.push(o['M'])
        e = .006
        for x0, x1, sk in ((-w - q, -w, 'x-'), (w, w + q, 'x+')):
            g.box(room_mat, (x0, -t - e, z0), (x1, t + e, z1), b=.002, skip=sk)
        g.box(room_mat, (-w - q, -t - e, z1), (w + q, t + e, z1 + q), b=.002, skip='z+')
        if sill:
            g.box(room_mat, (-w - q, -t - e, z0 - q), (w + q, t + e, z0), b=.002, skip='z-')
        k = CASING
        sides = [(-1, o['a'])] + ([(1, o['b'])] if o['b'] != 'EXT' else [])
        for sg, r in sides:
            y0, y1 = sorted((sg * t, sg * (t + .014)))
            sk = 'y+' if sg < 0 else 'y-'
            lo = z0 - q - (k if sill else 0)
            for x0, x1 in ((-w - q - k, -w - q), (w + q, w + q + k)):
                g.box(s.trim, (x0, y0, lo), (x1, y1, z1 + q + k), b=.003, skip=sk + ('' if sill else ' z-'))
            g.box(s.trim, (-w - q, y0, z1 + q), (w + q, y1, z1 + q + k), b=.003, skip=sk + ' x- x+')
            if sill:
                g.box(s.trim, (-w - q, y0, lo), (w + q, y1, z0 - q), b=.003, skip=sk + ' x- x+')
        return g

    def _pane(s, name, o, x0, x1, y, z0, z1, m, bar, depth, g, dyn=False, glass='glass'):
        """a sash: four bars in object g and the glass as an object of its own"""
        for a, b, c, d, sk in ((x0, x0 + bar, z0, z1, ''), (x1 - bar, x1, z0, z1, ''),
                               (x0 + bar, x1 - bar, z0, z0 + bar, 'x- x+'), (x0 + bar, x1 - bar, z1 - bar, z1, 'x- x+')):
            g.box(m, (a, y - depth / 2, c), (b, y + depth / 2, d), b=.004, skip=sk)
        if dyn:                                      # the pane of a leaf that moves belongs to the leaf
            p = g
        else:
            p = obj(name + '_glass', f'D|{o["a"]}|{o["b"]}', 'glass', s.state, coll=None, bake=False)
            p.push(o['M'])
        p.rect(glass, (x0 + bar - .004, y, z0 + bar - .004), (x1 - x0 - 2 * bar + .008, 0, 0), (0, 0, z1 - z0 - 2 * bar + .008))
        return p

    def _window(s, o):
        g = s._liner(o, s.trim, sill=True)
        w, t, m, bar = o['w'] / 2, o['t'] / 2, o['mat'], o['bar']
        y = t - .05
        n = o['panes']
        for i in range(n):
            x0, x1 = -w + 2 * w * i / n, -w + 2 * w * (i + 1) / n
            s._pane(f'{s.name}_window{o["i"]}_{i}', o, x0, x1, y, o['z0'], o['z1'], m, bar, .06, g, glass=o['frost'] or 'glass')
        g.box(o['sill_mat'] or s.trim, (-w - LINER - CASING - .02, -t - .05, o['z0'] - LINER - .002), (w + LINER + CASING + .02, -t + .02, o['z0'] + .012), b=.005)
        g.box(m, (-w - .03, t - .02, o['z0'] - .03), (w + .03, t + .045, o['z0'] + .004), b=.004)
        sc.block_box(f'{s.name}_window{o["i"]}', o['M'], (-w, -t, o['z0']), (w, t, o['z1']), s.state)

    def _passage(s, o):
        s._liner(o, s.trim)

    def _door(s, o):
        g = s._liner(o, s.trim)
        w, t, h = o['w'] / 2, o['t'] / 2, o['z1']
        inward = o['into'] == 'a'
        D, gap = .042, .003
        # the leaf lies flush with the face it opens to and turns round its outer edge there
        side = -1 if inward else 1
        y_hinge = side * (t - .004)
        # seen from room a (looking along +y) x runs to the right
        left = o['hinge'] == 'left'
        x_hinge = -w + gap if left else w - gap
        W = 2 * w - 2 * gap
        M = o['M'] @ T(x_hinge, y_hinge, 0)
        name = f'{s.name}_door{o["i"]}'
        sgn = 1 if left else -1
        # opening turns the free edge towards `side`
        angle = o['angle'] * sgn * side
        d = obj(name, f'D|{o["a"]}|{o["b"]}', 'door', s.state, at=M, coll=None, dyn=dict(type='hinge', angle=angle))
        m = o['mat'] or s.trim
        y0, y1 = sorted((0., -side * D))
        x = lambda v: sgn * v
        X = lambda a, b: tuple(sorted((x(a), x(b))))
        z0, z1 = .008, h - gap

        def bx(a, b, c, e, z_, zz, mm=m, b_=.003, skip=''):
            (p, q) = X(a, b)
            d.box(mm, (p, c, z_), (q, e, zz), b=b_, skip=skip)
        st = o['style']
        if st == 'glass':
            k = .1
            for a, b, c, e, sk in ((0, k, z0, z1, ''), (W - k, W, z0, z1, ''), (k, W - k, z0, z0 + .2, 'x- x+'), (k, W - k, z1 - k, z1, 'x- x+')):
                bx(a, b, y0, y1, c, e, skip=sk)
            p0, p1 = X(k - .004, W - k + .004)
            d.rect(o['glass'] or 'glass', (p0, (y0 + y1) / 2, z0 + .196), (p1 - p0, 0, 0), (0, 0, z1 - k - z0 - .192))
        elif st == 'flat':
            bx(0, W, y0, y1, z0, z1)
        else:                                       # frame with recessed panels
            k, mid = .1, z0 + .92
            rails = [(z0, z0 + .2), (mid, mid + .12), (z1 - .11, z1)]
            for a, b in ((0, k), (W - k, W)):
                bx(a, b, y0, y1, z0, z1)
            for a, b in rails:
                bx(k, W - k, y0, y1, a, b, skip='x- x+')
            for (_, a), (b, _) in zip(rails[:-1], rails[1:]):
                bx(k, W - k, y0 + .012, y1 - .012, a, b, skip='x- x+ z- z+')
                for f0, f1 in ((y0 + .006, y0 + .02), (y1 - .02, y1 - .006)):
                    bx(k + .045, W - k - .045, f0, f1, a + .045, b - .045, b_=.004)
        s._lever(d, x(W - .06), y0, y1, 1.0, -sgn, o['handle'])
        for z_ in (.22, h - .24):                   # hinge knuckles
            d.cyl(o['handle'], (0, side * .006, z_), (0, side * .006, z_ + .09), .007, seg=10)
        sc.S.doors.append(dict(object=name, type='hinge', rooms=(o['a'], o['b']), angle=angle, opening=o['number'],
                               followers=[], state=s.state))

    @staticmethod
    def _lever(d, x, y0, y1, z, dir, m):
        """round plate and lever on both sides"""
        for y, sg in ((y0, -1), (y1, 1)):
            d.cyl(m, (x, y, z), (x, y + sg * .008, z), .026, seg=20, b=.002)
            d.tube(m, smooth_lever(x, y, z, sg, dir), .008, seg=10)

    def _slider(s, o):
        g = s._liner(o, s.trim)
        w, t, m, h = o['w'] / 2, o['t'] / 2, o['mat'], o['z1']
        k = .055                                            # outer frame
        y0, y1 = t - .16, t - .01
        for a, b, c, e in ((-w, -w + k, 0, h), (w - k, w, 0, h)):
            g.box(m, (a, y0, c), (b, y1, e), b=.003)
        g.box(m, (-w + k, y0, h - k), (w - k, y1, h), b=.003, skip='x- x+')
        g.box(m, (-w + k, y0, -.005), (w - k, y1, .022), b=.003, skip='x- x+')
        n, bar, over = o['panels'], .06, .05
        cw = (2 * w - 2 * k) / n
        for i in range(n):
            mov = i == o['moving']
            x0, x1 = -w + k + cw * i - (over if i else 0), -w + k + cw * (i + 1) + (over if i < n - 1 else 0)
            y = (y0 + .042) if mov else (y1 - .042)
            name = f'{s.name}_slider{o["i"]}_{i}'
            z0, z1 = .024, h - k - .002
            if not mov:
                s._pane(name, o, x0, x1, y, z0, z1, m, bar, .05, g)
                sc.block_box(name, o['M'], (x0, y - .03, 0), (x1, y + .03, h), s.state)
                continue
            M = o['M'] @ T(x0, y, 0)
            to = 1 if i < n - 1 else -1
            move = o['M'][:3, 0] * to * (cw - .02)
            d = obj(name, f'D|{o["a"]}|{o["b"]}', 'door', s.state, at=M, coll=None, dyn=dict(type='slide', move=move * sc.S.k))
            s._pane(name, o, 0, x1 - x0, 0, z0, z1, m, bar, .05, d, dyn=True)
            hx = bar / 2 if to > 0 else x1 - x0 - bar / 2
            d.box(o['handle'], (hx - .011, -.062, .86), (hx + .011, -.048, 1.24), b=.004)
            for z_ in (.89, 1.21):
                d.cyl(o['handle'], (hx, -.05, z_), (hx, -.024, z_), .006, seg=10)
            sc.S.doors.append(dict(object=name, type='slide', rooms=(o['a'], o['b']), slide=move * sc.S.k, opening=o['number'],
                                   followers=[], state=s.state))


LINER, CASING = .02, .06          # thickness of the lining of a hole, width of the boards round it


def smooth_lever(x, y, z, sg, dir):
    return np.array([(x, y + sg * .006, z), (x, y + sg * .034, z), (x + dir * .004, y + sg * .043, z), (x + dir * .016, y + sg * .047, z),
                     (x + dir * .07, y + sg * .047, z), (x + dir * .115, y + sg * .046, z)])


def wall(o, m, a, b, z0, z1, t, holes=(), ends=True, top=True, b_=0.):
    """free-standing wall from a to b (plan), t thick, both faces, with holes (x0, z0, x1, z1) measured from a"""
    a, b = np.asarray(a, float), np.asarray(b, float)
    e = unit(b - a)
    L = np.linalg.norm(b - a)
    P = rectangle(0, z0, L, z1)
    for h in holes:
        P = P.difference(rectangle(*h))
    n = np.array([e[1], -e[0]])
    o.prism(m, P, (*(a + n * t / 2), 0), (*e, 0), Z, t, b=b_)


# ---------------------------------------------------------------- roofs
def roof(o, outline, planes, top, soffit, edge, thick=.2, z=0.):
    """Roof over a plan outline. planes: list of (a, b, c): height = a*x + b*y + c; the lowest plane counts at every place.
    Gives the upper faces (material top, tiles run along the eave), soffit below and the edge boards."""
    P = outline if hasattr(outline, 'exterior') else Polygon(outline)
    faces = []
    for i, p in enumerate(planes):
        R = P
        for j, q in enumerate(planes):
            if i != j:
                R = R.intersection(_below(p, q))
        faces += [(p, g) for g in polygons(R)]
    for (a, b, c), g in faces:
        n = unit((-a, -b, 1.))
        u = unit(np.cross([a, b, 0] if abs(a) + abs(b) > 1e-9 else [0, 1, 0], Z))
        v = np.cross(n, u)
        for m, dz, sg in ((top, 0, 1), (soffit, -thick, -1)):
            o0 = np.array([0, 0, c + z + dz])
            flat = lambda q: (lambda X: np.c_[X @ u * sg, X @ v])(np.c_[q, q[:, 0] * a + q[:, 1] * b + c + z + dz] - o0)
            o.poly(m, shapely.transform(g, flat), o0, u * sg, v)
    height = lambda q: min(a * q[0] + b * q[1] + c for a, b, c in planes) + z
    for g in polygons(P):
        c = np.array(g.exterior.coords)
        for p, q in zip(c[:-1], c[1:]):
            cut = [0., 1.]
            for i, (a, b, d) in enumerate(planes):           # corners of the edge where two planes meet
                for a2, b2, d2 in planes[:i]:
                    f = lambda r: (a - a2) * r[0] + (b - b2) * r[1] + d - d2
                    if f(p) * f(q) < 0:
                        k = f(p) / (f(p) - f(q))
                        m_ = p + (q - p) * k
                        if abs(height(m_) - z - (a * m_[0] + b * m_[1] + d)) < 1e-6:
                            cut.append(k)
            cut = sorted(cut)
            for s0, s1 in zip(cut[:-1], cut[1:]):
                A, B = p + (q - p) * s0, p + (q - p) * s1
                za, zb = height(A + (B - A) * 1e-6), height(B - (B - A) * 1e-6)
                L = np.linalg.norm(B - A)
                o.add(edge, [(*A, za - thick), (*B, zb - thick), (*B, zb), (*A, za)], np.tile((*unit((B - A)[::-1] * [1, -1]), 0), (4, 1)),
                      o._uv(edge, np.array([0, L, L, 0]), np.array([0, 0, thick, thick]), None, 'a'), [(0, 1, 2), (0, 2, 3)],
                      [(0, 0), (L, 0), (L, thick), (0, thick)], [(L, thick)])


def _below(p, q):
    """half plane of the plan where plane p lies under q"""
    a, b, c = q[0] - p[0], q[1] - p[1], q[2] - p[2]
    n = np.hypot(a, b)
    big = 1e3
    if n < 1e-9:
        return rectangle(-big, -big, big, big) if c >= 0 else Polygon()
    m = np.array([a, b]) / n
    o, t = -m * c / n, np.array([-m[1], m[0]])
    return Polygon([o + t * big, o - t * big, o - t * big + m * big, o + t * big + m * big])


def gable_planes(x0, y0, x1, y1, eave, pitch, ridge='x', over=0.):
    """planes for roof(): two slopes, ridge along x or y; pitch = rise per metre; eave = height above the wall line x0..x1, y0..y1"""
    if ridge == 'x':
        return [(0, pitch, eave - pitch * y0), (0, -pitch, eave + pitch * y1)]
    return [(pitch, 0, eave - pitch * x0), (-pitch, 0, eave + pitch * x1)]


def hip_planes(x0, y0, x1, y1, eave, pitch):
    """planes for roof(): four slopes"""
    return gable_planes(x0, y0, x1, y1, eave, pitch, 'x') + gable_planes(x0, y0, x1, y1, eave, pitch, 'y')


def gable_wall(o, m, a, b, z, planes, drop=.2, upright=True):
    """triangle of outer wall from a to b (seen from outside left to right) between height z and `drop` below the roof planes"""
    a, b = np.asarray(a, float), np.asarray(b, float)
    L = np.linalg.norm(b - a)
    e = (b - a) / L
    t = np.linspace(0, L, 201)
    h = np.array([min(p[0] * (a + e * k)[0] + p[1] * (a + e * k)[1] + p[2] for p in planes) for k in t]) - drop
    P = Polygon([(0, z), (L, z), *zip(t[::-1], np.maximum(h[::-1], z))]).buffer(0).simplify(1e-4)
    o.poly(m, P, (*a, 0), (*e, 0), Z, along='b' if upright else 'a')


# ---------------------------------------------------------------- stairs, railings, planks
def stairs(o, m, p, direction, width, rise, run, n, thick=.04, riser=None, open=False, nose=.02):
    """n steps going up from point p (middle of the foot of the first riser). direction: compass degrees one walks up.
    riser: material of the upright boards (None with open=True leaves them out). The last tread is step n"""
    a = np.radians(direction)
    d = np.array([np.sin(a), np.cos(a), 0])
    with o.push(frame(p, d, np.cross(Z, d))):
        for i in range(n):
            z = rise * (i + 1)
            o.box(m, (run * i - nose, -width / 2, z - thick), (run * (i + 1), width / 2, z), b=.006, along='y')
            if not open:
                o.box(riser or m, (run * i, -width / 2 + .004, z - rise - (.0 if i else 0)), (run * i + .02, width / 2 - .004, z - thick), skip='z- z+', along='y')


def railing(o, path, h=1., post='white', rail='white', fill='bars', gap=.11, size=.07, bar=.018, every=1.8, fill_mat=None):
    """railing along 3-D points on the floor. fill: bars | cables | none"""
    p = np.asarray(path, float)
    for a, b in zip(p[:-1], p[1:]):
        d = b - a
        L = np.linalg.norm(d[:2])
        k = max(1, round(L / every))
        for i in range(k + 1):
            if i == 0 and a is not p[0] and not np.allclose(a, p[0]):
                continue
            q = a + d * i / k
            o.box(post, q - (size / 2, size / 2, 0), q + (size / 2, size / 2, h - .02), b=.004, skip='z-', along='z')
        o.beam(rail, a + Z * (h - .02) - unit(d) * size / 2, b + Z * (h - .02) + unit(d) * size / 2, size + .03, .035, b=.006)
        f = fill_mat or rail
        if fill == 'bars':
            o.beam(f, a + Z * .09, b + Z * .09, .035, .035, b=.004)
            m = max(2, round(L / gap))
            for i in range(1, m):
                q = a + d * i / m
                o.box(f, q + (-bar / 2, -bar / 2, .1), q + (bar / 2, bar / 2, h - .03), skip='z- z+', along='z')
        elif fill == 'cables':
            for i in range(1, int((h - .1) / gap) + 1):
                o.tube(f, [a + Z * gap * i, b + Z * gap * i], .002, seg=6, caps=False)


def planks(o, m, P, z, w=.14, gap=.005, t=.026, along='x', b=.003, length=None, sides=True):
    """Deck or board floor over outline P (plan): single boards with gaps, laid along x or y (or an angle in degrees).
    length: longest board; joints are staggered"""
    P = P if hasattr(P, 'exterior') else Polygon(P)
    a = {'x': 0., 'y': 90.}.get(along, along if not isinstance(along, str) else 0.)
    Q = shapely.affinity.rotate(P, -a, origin=(0, 0))
    x0, y0, x1, y1 = Q.bounds
    n = max(1, round((y1 - y0 + gap) / (w + gap)))
    w = (y1 - y0 + gap) / n - gap
    with o.push(T(rot=a)):
        for i in range(n):
            y = y0 + i * (w + gap)
            strip = Q.intersection(rectangle(x0 - 1, y, x1 + 1, y + w))
            for g in polygons(strip):
                u0, _, u1, _ = g.bounds
                cut = [u0]
                if length:
                    c = u0 + length * (.35 + .65 * o.rng.random())
                    while c < u1 - .3:
                        cut.append(c)
                        c += length
                cut.append(u1)
                for c0, c1 in zip(cut[:-1], cut[1:]):
                    c0, c1 = c0 + (gap / 2 if c0 > u0 else 0), c1 - (gap / 2 if c1 < u1 else 0)
                    part = polygons(g.intersection(rectangle(c0, y - 1, c1, y + w + 1)))
                    for q in part:
                        if abs(q.area - (c1 - c0) * w) < 1e-6:
                            o.box(m, (c0, y, z - t), (c1, y + w, z), b=b, along='x', skip='z-')
                        else:
                            o.slab(m, q, z - t, z, b=b, back=False)


def tiles(o, m, P, z, size=(.6, .6), gap=.004, t=.02, b=.002, offset=0.):
    """single slabs laid over outline P with open joints; offset: shift of every second row (0 .. 1)"""
    P = P if hasattr(P, 'exterior') else Polygon(P)
    x0, y0, x1, y1 = P.bounds
    w, h = size
    j, y = 0, y0
    while y < y1 - .01:
        x = x0 - (w * offset if j % 2 else 0)
        while x < x1 - .01:
            for q in polygons(P.intersection(rectangle(x, y, x + w - gap, y + h - gap))):
                if q.area > .03 * w * h:
                    o.slab(m, q.simplify(.002), z - t, z + .0015 * (o.rng.random() - .5), b=b, back=False)
            x += w
        y += h
        j += 1


def boards(o, m, a, b, z0, z1, w=.12, gap=.004, t=.02, out=0., upright=True, b_=.002):
    """cladding of single boards on a wall face from a to b (seen from outside left to right)"""
    a, b = np.asarray(a, float), np.asarray(b, float)
    L = np.linalg.norm(b - a)
    e = (b - a) / L
    n = np.array([e[1], -e[0]])
    with o.push(frame((*(a + n * out), 0), (*e, 0), (*-n, 0))):
        if upright:
            k = max(1, round((L + gap) / (w + gap)))
            w = (L + gap) / k - gap
            for i in range(k):
                x = i * (w + gap)
                o.box(m, (x, -t, z0), (x + w, 0, z1), b=b_, skip='y+', along='z')
        else:
            k = max(1, round((z1 - z0 + gap) / (w + gap)))
            w = (z1 - z0 + gap) / k - gap
            for i in range(k):
                z = z0 + i * (w + gap)
                o.box(m, (0, -t, z), (L, 0, z + w), b=b_, skip='y+', along='x')
