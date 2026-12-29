"""Geometry kernel: materials, objects and primitives. Metres, x east, y north, z up.

Every primitive writes vertices, normals, texture coordinates (in tiles of the material, true size) and light-map
charts (in metres). A surface shows its front where its corners run counter-clockwise; for a plane spanned by u and v
the front looks along u x v. A browser draws only fronts, so build every body closed or turn its face to the visitor.
"""
import zlib
import numpy as np
import shapely
from shapely.geometry import MultiPolygon, Polygon, box as rectangle
from shapely.geometry.polygon import orient

class _Materials(dict):
    def __missing__(s, k):
        raise KeyError(f'material "{k}" is not defined: mat({k!r}, ...) has to come first')


MATS = _Materials()


def mat(name, color='#ffffff', tex=None, nrm=None, rtex=None, rough=None, metal=0., size=None, ns=1., grain=False,
        rand=None, emis=None, estr=0., alpha=None, opacity=1., ds=False, glass=False, kind=None, **more):
    """Define a material and return its name.

    color     '#rrggbb', multiplied with the texture
    tex       name of a texture; its normal map `<tex>_n` and roughness map `<tex>_r` are used when they exist
    nrm, rtex other normal / roughness texture ('' = none)
    rough     0 mirror .. 1 matt; default: what the texture was drawn with, else .6
    size      true size of one tile in metres: number or (along u, along v); default: as the texture says
    grain     the picture has a direction along u: it follows the long side of every part
    rand      shift the picture on every part (default: same as grain), so that no two boards look alike
    ns        strength of the normal map
    emis,estr colour and strength of its own light (seen, but does not light the room: add a light() for that)
    alpha     None | 'MASK' (cut out, leaves) | 'BLEND' (with opacity)
    ds        drawn from both sides
    glass     window pane
    kind      hint for the viewer: tv, mirror, floor (mirrors the room when rough < .75), water, lamp, cloth, cable, leaf, core, lawn, meadow
    """
    size = size if size is None or not np.isscalar(size) else (size, size)
    MATS[name] = dict(name=name, color=color, tex=tex, nrm=nrm, rtex=rtex, rough=rough, metal=metal, size=size, ns=ns,
                      grain=grain, rand=grain if rand is None else rand, emis=emis, estr=estr, alpha=alpha,
                      opacity=opacity, ds=ds, glass=glass, kind=kind, **more)
    return name


# ---------------------------------------------------------------- matrices
def T(x=0., y=0., z=0., rot=0., s=1., mirror=False):
    """move to x,y,z, turned by rot degrees round z (counter-clockwise from above), scaled by s"""
    a = np.radians(rot)
    c, d = np.cos(a), np.sin(a)
    m = np.eye(4)
    m[:3, :3] = np.array([[c, -d, 0], [d, c, 0], [0, 0, 1]]) * s
    m[:3, 3] = x, y, z
    if mirror:
        m[:3, :3] = m[:3, :3] @ np.diag([-1, 1, 1])
    return m


def Rx(a):
    """turn by a degrees round the x axis"""
    a = np.radians(a)
    m = np.eye(4)
    m[1:3, 1:3] = [[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]]
    return m


def Ry(a):
    """turn by a degrees round the y axis"""
    a = np.radians(a)
    m = np.eye(4)
    m[0, 0], m[0, 2], m[2, 0], m[2, 2] = np.cos(a), np.sin(a), -np.sin(a), np.cos(a)
    return m


def frame(o, x, y):
    """matrix of a local frame at o with the given x and y directions (z = x cross y)"""
    m = np.eye(4)
    m[:3, 0], m[:3, 1] = unit(x), unit(y)
    m[:3, 2] = np.cross(m[:3, 0], m[:3, 1])
    m[:3, 3] = o
    return m


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


# ---------------------------------------------------------------- curves and outlines
def arc(cx, cy, r, a0, a1, n=12):
    """points on a circle from angle a0 to a1 (degrees)"""
    t = np.radians(np.linspace(a0, a1, n))
    return np.c_[cx + r * np.cos(t), cy + r * np.sin(t)]


def smooth(pts, n=8):
    """smooth curve through the points (Catmull-Rom), n steps per piece"""
    p = np.asarray(pts, float)
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    t = np.linspace(0, 1, n, endpoint=False)[:, None]
    out = []
    for a, b, c, d in zip(q[:-3], q[1:-2], q[2:-1], q[3:]):
        out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    return np.vstack(out + [p[-1:]])


def rounded(x0, y0, x1, y1, r, n=6):
    """rectangle with round corners as a polygon"""
    return Polygon(np.vstack([arc(x1 - r, y0 + r, r, -90, 0, n), arc(x1 - r, y1 - r, r, 0, 90, n),
                              arc(x0 + r, y1 - r, r, 90, 180, n), arc(x0 + r, y0 + r, r, 180, 270, n)]))


def polygons(P):
    """the single polygons of whatever shapely returned"""
    if P.is_empty:
        return []
    return [orient(g) for g in (P.geoms if hasattr(P, 'geoms') else [P]) if g.geom_type == 'Polygon' and g.area > 1e-6]


def vertex_normals(V, F, weld=False):
    """area weighted normals; weld: corners at the same place share one"""
    if weld:
        inv = np.unique(np.round(V, 5), axis=0, return_inverse=True)[1].ravel()
    else:
        inv = np.arange(len(V))
    n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    N = np.zeros((inv.max() + 1, 3))
    for k in range(3):
        np.add.at(N, inv[F[:, k]], n)
    N = N[inv]
    N[np.linalg.norm(N, axis=1) < 1e-14] = 0, 0, 1
    return unit(N)


def grid_faces(h, w):
    i = np.arange(h * w).reshape(h, w)
    q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
    return np.vstack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])


class Chunk:
    """triangles of one material: V corners, N normals, U texture, F faces, L light-map place (m), c chart of a corner"""
    __slots__ = 'm V N U F L c'.split()

    def __init__(s, m, V, N, U, F, L, c):
        s.m, s.V, s.N, s.U, s.F, s.L, s.c = m, V, N, U, F, L, c

    @property
    def tri(s):
        return s.V[s.F]


class Obj:
    """One thing of the scene. Made by scene.obj(); the methods below add surfaces to it in its local frame."""

    def __init__(s, name, at=None, **k):
        s.name = name
        s.M = [np.eye(4) if at is None else np.asarray(at, float)]
        s.ch, s.charts = [], []
        s.rng = np.random.default_rng(zlib.crc32(name.encode()))
        for a, v in k.items():
            setattr(s, a, v)

    # ---- placing
    def push(s, m):
        """work in a frame inside the current one, until pop() or the end of a `with` block"""
        s.M.append(s.M[-1] @ m)
        return s

    def pop(s):
        if len(s.M) > 1:                             # the object's own frame stays: `with obj(...) as o:` ends with this too
            s.M.pop()

    def __enter__(s):
        return s

    def __exit__(s, *a):
        s.pop()

    # ---- raw triangles
    def add(s, m, V, N, U, F, L, wh, c=None):
        """L: place in the chart in metres, wh: list of chart sizes, c: chart number per corner"""
        if m not in MATS:
            raise KeyError(f'{s.name}: material "{m}" is not defined')
        V, N, U, L = (np.asarray(q, float) for q in (V, N, U, L))
        F = np.asarray(F, int).reshape(-1, 3)
        A = s.M[-1]
        k = np.linalg.norm(A[:3, 0])
        V = V @ A[:3, :3].T + A[:3, 3]
        N = unit(N @ np.linalg.inv(A[:3, :3]))
        if np.linalg.det(A[:3, :3]) < 0:
            F = F[:, ::-1]
        c = np.zeros(len(V), int) if c is None else np.asarray(c)
        b = len(s.charts)
        s.charts += [(max(w, .003) * k, max(h, .003) * k) for w, h in wh]
        s.ch.append(Chunk(m, V, N, U, F, L * k, c + b))

    def _uv(s, m, a, b, shift=None, along=None):
        """place in metres -> texture coordinates. along: 'a' or 'b' = direction of the grain (default: the longer one)"""
        M = MATS[m]
        w, h = M['size'] or texture_size(M['tex'])
        k = np.linalg.norm(s.M[-1][:3, 0])
        a, b = np.asarray(a, float) * k, np.asarray(b, float) * k
        if M['grain'] and (np.ptp(b) > np.ptp(a) if along is None else along == 'b'):
            a, b = b, a
        o = shift if shift is not None else s.rng.random(2) if M['rand'] else (0, 0)
        return np.c_[a / w + o[0], b / h + o[1]]

    # ---- flat things
    def rect(s, m, o, u, v, shift=None, along=None, world=False):
        """parallelogram with corner o and sides u, v; front along u x v. world: texture runs on from one to the next"""
        o, u, v = (np.asarray(q, float) for q in (o, u, v))
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        L = np.array([(0, 0), (lu, 0), (lu, lv), (0, lv)])
        q = L + ((o @ u / lu, o @ v / lv) if world else (0, 0))
        s.add(m, [o, o + u, o + u + v, o + v], np.tile(np.cross(u, v), (4, 1)), s._uv(m, q[:, 0], q[:, 1], shift, along),
              [(0, 1, 2), (0, 2, 3)], L, [(lu, lv)])

    def poly(s, m, P, o=(0, 0, 0), u=(1, 0, 0), v=(0, 1, 0), shift=(0, 0), along='a'):
        """flat polygon (shapely, holes allowed) in the plane o + a*u + b*v; front along u x v"""
        o, u, v = (np.asarray(q, float) for q in (o, u, v))
        n = np.cross(u, v)
        for g in polygons(P):
            pts, F, ix = [], [], {}
            for t in shapely.constrained_delaunay_triangles(g).geoms:
                c = np.array(t.exterior.coords)[:3]
                (ax, ay), (bx, by) = c[1] - c[0], c[2] - c[0]
                if ax * by - ay * bx < 0:
                    c = c[::-1]
                f = []
                for p in c:
                    k = (round(p[0], 6), round(p[1], 6))
                    if k not in ix:
                        ix[k] = len(pts)
                        pts.append(k)
                    f.append(ix[k])
                if len(set(f)) == 3:
                    F.append(f)
            p = np.array(pts)
            lo, hi = p.min(0), p.max(0)
            s.add(m, o + p[:, :1] * u + p[:, 1:] * v, np.tile(n, (len(p), 1)), s._uv(m, p[:, 0], p[:, 1], shift, along),
                  F, p - lo, [tuple(hi - lo)])

    def screen(s, m, o, u, v):
        """picture area of a TV (material of kind 'tv'): o = lower left corner as one looks at it, u to the right, v up.
        Give it an object of its own, category 'electronics': then a click switches it on"""
        o, u, v = (np.asarray(q, float) for q in (o, u, v))
        a, b = np.linalg.norm(u), np.linalg.norm(v)
        s.add(m, [o + u, o, o + v, o + u + v], np.tile(np.cross(u, v), (4, 1)), [(1, 0), (0, 0), (0, 1), (1, 1)], [(0, 2, 1), (0, 3, 2)],
              [(a, 0), (0, 0), (0, b), (a, b)], [(a, b)])

    def disc(s, m, c, n, r, seg=24, r2=None):
        """flat round (or oval) plate looking along n"""
        n = unit(n)
        x = unit(np.cross([0, 0, 1.] if abs(n[2]) < .9 else [1., 0, 0], n))
        y = np.cross(n, x)
        t = np.linspace(0, 2 * np.pi, seg, endpoint=False)
        r2 = r2 or r
        L = np.c_[r * np.cos(t), r2 * np.sin(t)]
        s.add(m, np.asarray(c) + L[:, :1] * x + L[:, 1:] * y, np.tile(n, (seg, 1)), s._uv(m, L[:, 0], L[:, 1], None, 'a'),
              [(0, i, i + 1) for i in range(1, seg - 1)], L + (r, r2), [(2 * r, 2 * r2)])

    # ---- bodies
    def box(s, m, lo, hi, b=0., skip='', along=None, exact=False):
        """box between two corners. b: rounded edge. skip: sides left out, e.g. 'z- y+'. along: axis of the grain ('x')

        Sides shrink by a hair (under 1.5 mm, different on every box), so that boxes standing in one line never share a
        plane (that flickers). A side left out is hidden in its neighbour and reaches 2 mm into it: no light through."""
        lo, hi = np.minimum(lo, hi).astype(float), np.maximum(lo, hi).astype(float)
        d, out = hi - lo, skip.split()
        if d.min() > .004 and not exact:
            j = .0004 + .001 * s.rng.random(3)
            lo, hi = lo + j * (d > .008), hi - j[::-1] * (d > .008)
        for a in range(3):
            lo[a] -= .002 * ('xyz'[a] + '-' in out)
            hi[a] += .002 * ('xyz'[a] + '+' in out)
        d = hi - lo
        b = min(b, .45 * d.min())
        for a in range(3):
            for sg in (0, 1):
                if 'xyz'[a] + '-+'[sg] in out:
                    continue
                ua, va = [(1, 2), (2, 0), (0, 1)][a][::1 if sg else -1]
                n = np.zeros(3)
                n[a] = 1 if sg else -1
                U, W = d[ua], d[va]
                al = along if along in ('a', 'b', None) else 'a' if 'xyz'[ua] == along else 'b' if 'xyz'[va] == along else None

                def P(L, depth=0.):
                    q = np.zeros((len(L), 3))
                    q[:, a] = hi[a] - depth if sg else lo[a] + depth
                    q[:, ua], q[:, va] = lo[ua] + L[:, 0], lo[va] + L[:, 1]
                    return q
                if b <= 0:
                    L = np.array([(0, 0), (U, 0), (U, W), (0, W)])
                    s.add(m, P(L), np.tile(n, (4, 1)), s._uv(m, L[:, 0], L[:, 1], None, al), [(0, 1, 2), (0, 2, 3)], L, [(U, W)])
                    continue
                # an outer ring that leans over the edge and shares its slanted normal with the next side: looks round
                e = .293 * b
                u0, u1, v0, v1 = [0 if 'xyz'[q] + c in out else e for q, c in ((ua, '-'), (ua, '+'), (va, '-'), (va, '+'))]
                ring = np.array([(u0, v0), (U - u1, v0), (U - u1, W - v1), (u0, W - v1)])
                flat = np.array([(b, b), (U - b, b), (U - b, W - b), (b, W - b)])
                L = np.vstack([ring, flat])
                N = np.tile(n, (8, 1))
                for k, (su, sv) in enumerate([(-1, -1), (1, -1), (1, 1), (-1, 1)]):
                    N[k, ua] = su * ((u0, u1)[su > 0] > 0)
                    N[k, va] = sv * ((v0, v1)[sv > 0] > 0)
                F = [(4, 5, 6), (4, 6, 7)]
                for k in range(4):
                    j = (k + 1) % 4
                    F += [(k, j, 4 + j), (k, 4 + j, 4 + k)]
                s.add(m, np.vstack([P(ring, e), P(flat)]), N, s._uv(m, L[:, 0], L[:, 1], None, al), F, L, [(U, W)])

    def cbox(s, m, c, size, b=0., skip='', along=None):
        """box by centre and size"""
        c, h = np.asarray(c, float), np.asarray(size, float) / 2
        s.box(m, c - h, c + h, b, skip, along)

    def beam(s, m, p0, p1, w, h, up=(0, 0, 1), b=0., skip=''):
        """straight timber from p0 to p1, w wide and h high"""
        p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
        x = unit(p1 - p0)
        if abs(x @ unit(up)) > .999:
            up = (0, 1, 0) if abs(x[1]) < .9 else (1, 0, 0)
        with s.push(frame(p0, x, np.cross(up, x))):
            s.box(m, (0, -w / 2, -h / 2), (np.linalg.norm(p1 - p0), w / 2, h / 2), b, skip, 'x')

    def prism(s, m, P, o=(0, 0, 0), u=(1, 0, 0), v=(0, 1, 0), d=1., sides=None, back=True, b=0., along='a'):
        """polygon P in the plane o,u,v pushed back by d (away from its front). b: rounded front edge"""
        o, u, v = (np.asarray(q, float) for q in (o, u, v))
        n = np.cross(u, v)
        sh = s.rng.random(2) if MATS[m]['rand'] else (0, 0)
        for g in polygons(P):
            top = polygons(g.buffer(-b, join_style=2)) if b else [g]
            for t in top:
                s.poly(m, t, o, u, v, sh, along)
            if back:
                s.poly(m, shapely.transform(g, lambda a: a * [-1, 1]), o - n * d, -u, v, sh, along)
            for r in [g.exterior, *g.interiors]:
                c = np.array(r.coords)
                c = c[np.r_[True, np.linalg.norm(np.diff(c, axis=0), axis=1) > 1e-5]]
                hole = r is not g.exterior
                s._skirt(sides or m, c, o, u, v, n, d, b, hole)

    def _skirt(s, m, c, o, u, v, n, d, b, hole):
        """side faces along a closed line; corners flatter than 40 degrees are shaded round and share one chart"""
        c = c[:-1]
        e = unit(np.roll(c, -1, 0) - c)
        turn = np.degrees(np.arccos(np.clip((e * np.roll(e, 1, 0)).sum(1), -1, 1)))
        hard = np.flatnonzero(turn > 40)
        k = len(c)
        runs = [(0, k)] if not len(hard) else [(hard[i], hard[(i + 1) % len(hard)] + (k if i + 1 == len(hard) else 0)) for i in range(len(hard))]
        out = np.c_[e[:, 1], -e[:, 0]]                        # outward normal of every side (outline runs left round)
        prev = np.roll(out, 1, 0)
        mitre = (out + prev) / np.maximum(1 + (out * prev).sum(1, keepdims=True), .2)
        for a, z in runs:
            i = np.arange(a, z + 1)
            p = c[i % k]
            en = out[i[:-1] % k]
            vn = np.vstack([en[:1], unit(en[:-1] + en[1:]), en[-1:]]) if len(en) > 1 else np.vstack([en, en])
            if a + k == z:
                vn[0] = vn[-1] = unit(en[0] + en[-1])
            l = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
            rows = [(p, vn * 1., np.zeros(1), -d)]
            if b:
                rows.append((p, vn, np.zeros(1), -b * .7))
                rows.append((p - mitre[i % k] * b, vn, np.ones(1), 0.))
            else:
                rows.append((p, vn, np.zeros(1), 0.))
            V, N, L = [], [], []
            for q, w, up, z_ in rows:
                V.append(o + q[:, :1] * u + q[:, 1:] * v + n * z_)
                N.append(w[:, :1] * u + w[:, 1:] * v + n * float(up[0]) * 1.)
                L.append(np.c_[l, np.full(len(l), d + z_)])
            V, N, L = map(np.vstack, (V, N, L))
            w = len(p)
            s.add(m, V, N, s._uv(m, L[:, 0], L[:, 1]), grid_faces(len(rows), w), L, [(l[-1], d)])

    def slab(s, m, P, z0, z1, b=0., sides=None, back=True):
        """plate with outline P (plan, holes allowed) from height z0 to z1, upper edge rounded by b"""
        s.prism(m, P, (0, 0, z1), (1, 0, 0), (0, 1, 0), z1 - z0, sides, back, b)

    # ---- curved things
    def grid(s, m, P, uv=None, flip=False, weld=True, scale=1.):
        """surface from a table of points P[row, column]; front where columns x rows look"""
        P = np.asarray(P, float)
        h, w = P.shape[:2]
        a = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=1), axis=2).mean(0))]
        b = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=2).mean(1))]
        A, B = np.meshgrid(a, b)
        F = grid_faces(h, w)
        F = F[:, ::-1] if flip else F
        V = P.reshape(-1, 3)
        U = s._uv(m, A.ravel(), B.ravel()) if uv is None else np.asarray(uv).reshape(-1, 2)
        s.add(m, V, vertex_normals(V, F, weld), U, F, np.c_[A.ravel(), B.ravel()] * scale, [(a[-1] * scale, b[-1] * scale)])

    def cloth(s, m, P, t=.006, back=None):
        """thin sheet with two sides and closed edges from a table of points P[row, column] (blanket, towel, seat of plywood);
        front where columns x rows look, t thick, the other side may have its own material"""
        P = np.asarray(P, float)
        h, w = P.shape[:2]
        n = vertex_normals(P.reshape(-1, 3), grid_faces(h, w), True).reshape(P.shape)
        Q = P - n * t
        s.grid(m, P)
        s.grid(back or m, Q, flip=True)
        for a, b in ((P[0], Q[0]), (Q[-1], P[-1]), (Q[:, 0], P[:, 0]), (P[:, -1], Q[:, -1])):
            s.grid(m, np.stack([b, a]))

    def tube(s, m, pts, r, seg=10, caps=True):
        """round rod along a line of points; r may change from point to point"""
        p = np.asarray(pts, float)
        r = np.broadcast_to(r, (len(p),)).astype(float)
        t = unit(np.gradient(p, axis=0))
        x = np.zeros((len(p), 3))
        x[0] = unit(np.cross(t[0], [0, 0, 1.] if abs(t[0, 2]) < .9 else [1., 0, 0]))
        for i in range(1, len(p)):
            x[i] = unit(x[i - 1] - t[i] * (x[i - 1] @ t[i]))
        y = np.cross(t, x)
        a = np.linspace(0, 2 * np.pi, seg + 1)[None, :, None]
        s.grid(m, p[:, None] + r[:, None, None] * (np.cos(a) * x[:, None] + np.sin(a) * y[:, None]))
        if caps:
            for e, sg in ((0, -1), (-1, 1)):
                if r[e] > 1e-4:
                    s.disc(m, p[e], t[e] * sg, r[e], seg)

    def cyl(s, m, p0, p1, r0, r1=None, seg=20, caps=True, b=0.):
        """cylinder or cone from p0 to p1; b: rounded rims"""
        p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
        r1 = r0 if r1 is None else r1
        if not b:
            s.tube(m, [p0, p1], [r0, r1], seg, caps)
            return
        h = np.linalg.norm(p1 - p0)
        z = unit(p1 - p0)
        x = unit(np.cross([0, 1., 0] if abs(z[1]) < .9 else [1., 0, 0], z))
        with s.push(frame(p0, x, np.cross(z, x))):
            e = .3 * b
            s.lathe(m, [(0, 0), (r0 - b, 0), (r0 - e, e), (r0, b), (r1, h - b), (r1 - e, h - e), (r1 - b, h), (0, h)], seg=seg, sharp=60)

    def lathe(s, m, prof, c=(0, 0, 0), seg=28, sharp=38., sx=1., sy=1.):
        """turned body: profile [(radius, height), ..] from bottom to top along the outside. Corners above `sharp` degrees stay sharp"""
        q = np.asarray(prof, float)
        a = np.linspace(0, 2 * np.pi, seg + 1)
        d = unit(np.diff(q, axis=0))
        turn = np.degrees(np.arccos(np.clip((d[1:] * d[:-1]).sum(1), -1, 1)))
        cut = [0, *(np.flatnonzero(turn > sharp) + 1), len(q) - 1]
        for i, j in zip(cut[:-1], cut[1:]):
            g = q[i:j + 1]
            if len(g) == 2 and abs(g[0, 1] - g[1, 1]) < 1e-6 and g.min(0)[0] < 1e-6:      # flat end: one plain disc, no fan
                r, up = g.max(0)[0], 1 if g[1, 0] < 1e-6 else -1
                L = np.c_[np.cos(a[:-1]) * r * sx, np.sin(a[:-1]) * r * sy]
                s.add(m, np.c_[L + c[:2], np.full(seg, g[0, 1] + c[2])], np.tile((0, 0, up), (seg, 1)), s._uv(m, L[:, 0], L[:, 1], None, 'a'),
                      [(0, k, k + 1)[::up] for k in range(1, seg - 1)], L + (r * sx, r * sy), [(2 * r * sx, 2 * r * sy)])
                continue
            P = np.stack([g[:, :1] * np.cos(a) * sx + c[0], g[:, :1] * np.sin(a) * sy + c[1], np.repeat(g[:, 1:] + c[2], seg + 1, 1)], -1)
            s.grid(m, P)

    def sweep(s, m, prof, path, closed=False, up=(0, 0, 1), caps=True, sharp=38.):
        """push a profile along a line with mitred corners (skirting, handrail, gutter, coping).
        prof: points (out, height) running counter-clockwise; `out` points to the right of the path, seen from above.
        An open profile gives only those faces; for a closed body repeat the first point at the end."""
        q, p, up = np.asarray(prof, float), np.asarray(path, float), unit(up)
        if closed and np.linalg.norm(p[0] - p[-1]) > 1e-6:
            p = np.vstack([p, p[:1]])
        d = unit(np.diff(p, axis=0))
        side = unit(np.cross(d, up))
        ends = np.zeros((len(p), 3))
        for i in range(len(p)):
            a, b = side[max(i - 1, 0)], side[min(i, len(d) - 1)]
            if closed and i in (0, len(p) - 1):
                a, b = side[-1], side[0]
            k = unit(a + b)
            ends[i] = k / max(k @ b, .2)
        # one strip per straight piece and per face of the profile keeps all corners sharp
        e = unit(np.diff(q, axis=0))
        turn = np.degrees(np.arccos(np.clip((e[1:] * e[:-1]).sum(1), -1, 1)))
        cut = [0, *(np.flatnonzero(turn > sharp) + 1), len(q) - 1]
        pt = lambda i, g: p[i] + g[:, :1] * ends[i] + g[:, 1:] * up
        for i in range(len(p) - 1):
            for a, b in zip(cut[:-1], cut[1:]):
                g = q[a:b + 1]
                s.grid(m, np.stack([pt(i, g), pt(i + 1, g)], 1))
        if caps and not closed:
            P = Polygon(q)
            for i, sg in ((0, -1), (len(p) - 1, 1)):
                if sg < 0:
                    s.poly(m, P, p[i], ends[i], up)
                else:
                    s.poly(m, shapely.transform(P, lambda a: a * [-1, 1]), p[i], -ends[i], up)

    def cushion(s, m, c, size, r=.05, crown=(0, 0, .02), n=9, sag=0., wrinkle=0., skip=()):
        """soft pillow or mattress: box with round edges and curved faces. crown: bulge along x, y, z; sag: dent on top"""
        c, h = np.asarray(c, float), np.asarray(size, float) / 2
        r = min(r, h.min() * .98)
        t = np.linspace(-1, 1, n)
        t = np.sign(t) * np.abs(t)**.8
        a, b = np.meshgrid(t, t)
        f = grid_faces(n, n)
        V, F, L, wh, cid, U = [], [], [], [], [], []
        ph = s.rng.random(6) * 6
        for ax in range(3):
            for sg in (-1, 1):
                if (ax, sg) in skip:
                    continue
                ua, va = [(1, 2), (2, 0), (0, 1)][ax][::1 if sg > 0 else -1]
                q = np.zeros((n, n, 3))
                q[..., ax], q[..., ua], q[..., va] = sg * h[ax], a * h[ua], b * h[va]
                i = np.clip(q, -(h - r), h - r)
                q = i + r * unit(q - i)
                w = q / h
                flat = np.clip(1 - np.abs(w)**2.4, 0, 1)
                bulge = np.zeros((n, n, 3))
                for j in range(3):
                    o = [l for l in range(3) if l != j]
                    bulge[..., j] = w[..., j] * crown[j] * flat[..., o[0]] * flat[..., o[1]]
                q = q + bulge
                top = np.clip(w[..., 2], 0, 1)
                q[..., 2] -= sag * np.exp(-3 * (w[..., 0]**2 + w[..., 1]**2)) * top
                if wrinkle:
                    q[..., 2] += wrinkle * top * (np.sin(q[..., 0] * 10 + ph[0]) * np.sin(q[..., 1] * 9 + ph[1])
                                                  + .5 * np.sin(q[..., 0] * 21 + ph[2] + q[..., 1] * 7))
                k = len(V)
                V.append((q + c).reshape(-1, 3))
                F.append(f + k * n * n)
                l = np.c_[(a.ravel() + 1) * h[ua], (b.ravel() + 1) * h[va]]
                L.append(l)
                wh.append((2 * h[ua], 2 * h[va]))
                cid += [k] * (n * n)
                U.append(s._uv(m, l[:, 0], l[:, 1], None, 'a'))
        V, F = np.vstack(V), np.vstack(F)
        s.add(m, V, vertex_normals(V, F, True), np.vstack(U), F, np.vstack(L), wh, cid)

    # ---- facts
    def corners(s):
        return np.vstack([c.V for c in s.ch])

    def bounds(s):
        p = s.corners()
        return p.min(0), p.max(0)

    def tris(s, solid=False):
        """all triangles as (n,3,3); solid: without glass, water and cut-outs"""
        t = [c.tri for c in s.ch if len(c.F) and not (solid and see_through(c.m))]
        return np.concatenate(t) if t else np.zeros((0, 3, 3))


def see_through(m):
    M = MATS[m]
    return bool(M['glass'] or M['alpha'] or M['kind'] == 'water')


def texture_size(name):
    from . import textures
    return textures.size_of(name)
