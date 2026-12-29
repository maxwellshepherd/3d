"""Faces that look into their own body and faces that lie in one plane (they flicker)."""
import numpy as np
import shapely
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from .geo import MATS, Chunk
from .rays import Tracer, openness

ONE_SIDED = lambda m: not (MATS[m]['ds'] or MATS[m]['alpha'] or MATS[m]['glass'])


def hidden_part(o):
    """parts that are folded or put away at the start"""
    d = o.dyn or {}
    return d.get('type') == 'screen' or d.get('part') in ('folded', 'open' if d.get('type') == 'cover' else '-')


def fix_winding(o):
    """triangles and stored normals must agree; the normals win for single triangles, the winding for whole chunks"""
    n = 0
    for c in o.ch:
        if not len(c.F):
            continue
        g = np.cross(c.V[c.F[:, 1]] - c.V[c.F[:, 0]], c.V[c.F[:, 2]] - c.V[c.F[:, 0]])
        s = (g * c.N[c.F].mean(1)).sum(1)
        if s.sum() < 0:
            c.N = -c.N
            s = -s
            n += 1
        w = s < 0
        if w.any():
            c.F = c.F.copy()
            c.F[w] = c.F[w][:, ::-1]
            n += int(w.sum())
    return n


def patches(c):
    """connected patch number of every triangle of a chunk"""
    F = c.F
    k, lab = connected_components(coo_matrix((np.ones(2 * len(F)), (np.r_[F[:, 0], F[:, 1]], np.r_[F[:, 1], F[:, 2]])),
                                             shape=(len(c.V), len(c.V))), directed=False)
    return k, lab[F[:, 0]]


def bodies(o):
    """triangles of the one-sided chunks joined to bodies by their corners: number of the body per triangle, and per body:
    closed?, volume (negative = inside out), middle"""
    T = np.concatenate([c.tri for c in o.ch if len(c.F) and ONE_SIDED(c.m)] or [np.zeros((0, 3, 3))])
    if not len(T):
        return None
    key = np.unique(np.round(T.reshape(-1, 3), 5), axis=0, return_inverse=True)[1].reshape(-1, 3)
    k = key.max() + 1
    lab = connected_components(coo_matrix((np.ones(2 * len(key)), (np.r_[key[:, 0], key[:, 1]], np.r_[key[:, 1], key[:, 2]])), shape=(k, k)), directed=False)[1][key[:, 0]]
    n = lab.max() + 1
    e = np.concatenate([key[:, [0, 1]], key[:, [1, 2]], key[:, [2, 0]]])
    own = np.tile(lab, 3)
    way = np.where(e[:, 0] < e[:, 1], 1, -1)
    u, inv = np.unique(np.sort(e, 1), axis=0, return_inverse=True)
    inv = inv.ravel()
    first = np.zeros(len(u), int)
    first[inv] = own
    open_ = np.bincount(first, np.bincount(inv, way, len(u)) != 0, n) > 0                # an edge without its counterpart
    mid = np.stack([np.bincount(lab, T.mean(1)[:, a], n) for a in range(3)], 1) / np.maximum(np.bincount(lab, minlength=n), 1)[:, None]
    q = T - mid[lab][:, None]
    vol = np.bincount(lab, (np.cross(q[:, 0], q[:, 1]) * q[:, 2]).sum(1), n)
    return lab, ~open_, vol, mid


def inside_out(objects):
    """closed bodies whose volume comes out negative; finds thin ones that the rays of inward() cannot judge"""
    for o in objects:
        lab, closed, vol, mid = bodies(o) or (0, np.zeros(0, bool), np.zeros(0), 0)
        for i in np.flatnonzero(closed & (vol < -1e-9)):
            yield o, mid[i]


def inward(objects, most=14):
    """Patches whose free space lies behind them. Rays from both sides of up to 14 triangles of every patch.
    Returns a list of (object, chunk, triangles mask, place)"""
    solid = [o.tris(solid=True) for o in objects]
    if not sum(map(len, solid)):
        return []
    tr = Tracer(np.concatenate(solid))
    rng = np.random.default_rng(5)
    P, N, W, ref, k, A = [], [], [], [], 0, []
    whose = np.repeat(np.arange(len(objects)), [len(t) for t in solid])
    for number, o in enumerate(objects):
        if o.room and o.cat in ('floor', 'ceiling'):                # single sheets over a void: the room check looks at them
            continue
        B = bodies(o)
        fine = (B[1] & (B[2] > 0))[B[0]] if B else np.zeros(0, bool)      # closed and the right way out: nothing to look for
        at_ = 0
        for c in o.ch:
            if not len(c.F) or not ONE_SIDED(c.m):
                continue
            good = fine[at_:at_ + len(c.F)]
            at_ += len(c.F)
            n, lab = patches(c)
            T = c.tri
            cr = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
            a = np.linalg.norm(cr, axis=1)
            ok = np.flatnonzero((a > 1e-10) & ~good)
            q = ok[np.argsort(-a[ok] * rng.random(len(ok)))]
            q = q[np.argsort(lab[q], kind='stable')]
            first = np.r_[0, np.flatnonzero(np.diff(lab[q])) + 1] if len(q) else np.zeros(0, int)
            rank = np.arange(len(q)) - np.repeat(first, np.diff(np.r_[first, len(q)]))
            q = q[rank < most]
            P.append(T[q].mean(1))
            N.append(cr[q] / a[q][:, None])
            W.append(k + lab[q])
            A.append(np.full(len(q), number))
            ref.append((o, c, lab, k, n))
            k += n
    if not P:
        return []
    P, N, W = np.concatenate(P), np.concatenate(N), np.concatenate(W)
    n = np.maximum(np.bincount(W, minlength=k), 1)
    front = np.bincount(W, openness(tr, P, N, far=2.), k) / n
    j, t = tr.hit(P + N * .0005, N)
    covered = np.bincount(W, (t < .006) | (t < .05) & (whose[np.maximum(j, 0)] != np.concatenate(A)), k) / n      # flush on another thing
    free, backs = openness(tr, P, -N, far=2., backs=True)
    behind, backs = np.bincount(W, free, k) / n, np.bincount(W, backs, k) / n      # behind a proper face one sees the backs of its body
    bad = (front < .4 * behind) & (behind > .12) & (backs < .5) & (front > .015) & (covered < .5)      # nearly 0: buried in a neighbour
    out = []
    for o, c, lab, k0, m in ref:
        for i in np.flatnonzero(bad[k0:k0 + m]):
            t = lab == i
            out.append((o, c, t, c.tri[t].reshape(-1, 3).mean(0)))
    return out


def turn(objects):
    """turn the patches found by inward(); returns object names"""
    names = []
    for o, c, t, _ in inward(objects):
        c.F = c.F.copy()
        c.F[t] = c.F[t][:, ::-1]
        v = np.unique(c.F[t])
        c.N = c.N.copy()
        c.N[v] *= -1
        names.append(o.name)
    return names


# ---------------------------------------------------------------- faces in one plane
def pieces(objects):
    """every chart is a piece: triangles, piece number, and [(object, chunk, chart)]"""
    T, R, keys = [], [], []
    for i, o in enumerate(objects):
        for j, c in enumerate(o.ch):
            if not len(c.F):
                continue
            u, inv = np.unique(c.c[c.F[:, 0]], return_inverse=True)
            T.append(c.tri)
            R.append(inv.ravel() + len(keys))
            keys += [(i, j, k) for k in u]
    return (np.concatenate(T), np.concatenate(R), keys) if T else (np.zeros((0, 3, 3)), np.zeros(0, int), [])


def overlaps(T, part, tol=.0005, least=2e-4):
    """pairs of triangles of different pieces that lie in one plane, look the same way and overlap: {(i, j): area}"""
    n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    a = np.linalg.norm(n, axis=1)
    ok = np.flatnonzero(a > 2 * least)
    n = n[ok] / a[ok, None]
    T, part = T[ok], part[ok]
    d = (n * T[:, 0]).sum(1)
    out = {}
    key = np.round(n * 50)
    for s in (0., .5):                                    # two shifted grids: nothing falls between two cells
        g = np.unique(np.c_[key, np.floor(d / .0015 + s)].astype('i8'), axis=0, return_inverse=True)[1].ravel()
        o = np.argsort(g, kind='stable')
        for ix in np.split(o, np.flatnonzero(np.diff(g[o])) + 1):
            if len(ix) < 2 or (part[ix] == part[ix[0]]).all():
                continue
            m = n[ix[0]]
            u = np.cross(m, [0, 0, 1.] if abs(m[2]) < .9 else [1., 0, 0])
            u /= np.linalg.norm(u)
            v = np.cross(m, u)
            P = shapely.polygons(np.stack([T[ix] @ u, T[ix] @ v], -1))
            i, j = shapely.STRtree(P).query(P, predicate='intersects')
            w = (i < j) & (part[ix[i]] != part[ix[j]])
            i, j = i[w], j[w]
            w = ((n[ix[i]] * n[ix[j]]).sum(1) > .9995) & (np.abs(d[ix[i]] - d[ix[j]]) < tol)
            i, j = i[w], j[w]
            area = shapely.area(shapely.intersection(P[i], P[j]))
            for p, q, z in zip(ix[i], ix[j], area):
                if z > least:
                    out[tuple(sorted((int(ok[p]), int(ok[q]))))] = float(z)
    return out


STATES = {'common': 3, 'before': 1, 'after': 2}


def separate(objects, step=.0015, rounds=5):
    """Moves one of two overlapping pieces by 1.5 mm along its normal: the smaller one comes out. Returns how many were moved"""
    moved = 0
    for r in range(rounds):
        T, R, keys = pieces(objects)
        if not keys:
            return moved
        n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
        a = np.linalg.norm(n, axis=1)
        size = np.bincount(R, a, len(keys))
        go = {}
        for (x, y) in overlaps(T, R):
            p, q = R[x], R[y]
            A, B = objects[keys[p][0]], objects[keys[q][0]]
            if not STATES[A.state] & STATES[B.state] or A.dyn or B.dyn:
                continue
            b, t = (p, x) if (size[p], -p) < (size[q], -q) else (q, y)
            go.setdefault(b, n[t] / a[t])
        if not go:
            break
        moved += len(go)
        for b, m in go.items():
            i, j, k = keys[b]
            c = objects[i].ch[j]
            c.V = c.V.copy()
            c.V[c.c == k] += m * step * (1 + .35 * r)
    return moved
