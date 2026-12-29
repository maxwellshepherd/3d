"""Light maps: which object goes into which atlas, where every chart lies, and which texel belongs to which place."""
import hashlib
import numpy as np
from .geo import MATS

SIZE = 4096                # width of an atlas; height as needed
UNLIT = lambda m: MATS[m]['glass'] or MATS[m]['kind'] in ('water', 'mirror', 'tv')


def signature(o):
    """changes when the light layout of an object no longer fits it"""
    h = hashlib.md5()
    h.update(np.round(np.array(o.charts) * o.lm, 4).tobytes())
    for c in o.ch:
        h.update(c.m.encode())
        for a in (c.V, c.L):
            h.update(np.round(a, 3).astype('f4').tobytes())
    return h.hexdigest()


def shelves(wh, size):
    """places boxes (w, h) on pages of size x size, tallest first; returns page, x, y"""
    order = np.lexsort((-wh[:, 0], -wh[:, 1]))
    X = np.zeros((len(wh), 3), int)
    page = x = y = h = 0
    free = []
    for i in order:
        w, k = wh[i]
        spot = next((q for q in free[-40:] if q[3] >= w and q[4] >= k), None)
        if spot:
            X[i] = spot[:3]
            spot[1] += w
            spot[3] -= w
            continue
        if x + w > size:
            if size - x > 5:
                free.append([page, x, y, size - x, h])
            x, y, h = 0, y + h, 0
        h = h or k
        if y + k > size:
            page, x, y, h, free = page + 1, 0, 0, k, []
        X[i] = page, x, y
        x += w
    return X


def arrange(objects, texel):
    """New layout. Every lit object gets o.at (atlas of each chart) and o.spot (x, y, w, h, turned). Returns the atlas list.
    Objects need o.cls (near far before after), o.indoor and o.fine."""
    atlases = []
    for indoor in (True, False):
        for cls in ('near', 'far', 'before', 'after'):
            L = [o for o in objects if o.cls == cls and o.indoor == indoor]
            if not L:
                continue
            wh = np.vstack([np.array(o.charts) * o.lm / texel['indoor' if indoor else 'near' if o.fine else 'far'] for o in L])
            s = np.clip(np.ceil(wh).astype(int) + 1, 2, SIZE - 8)
            turned = s[:, 1] > s[:, 0]
            s = np.where(turned[:, None], s[:, ::-1], s)
            # everything on even numbers, so that the half-size maps have whole texels too: 4 (small: 2) for the narrowest
            # strip, 2 (1) for bevels, whose light does not change across; guard band 2 (1) on every side
            s = np.where(s <= 2, 2, np.maximum(4, s + s % 2))
            X = shelves(s + 4, SIZE)
            base, n = len(atlases), 0
            for p in range(X[:, 0].max() + 1):
                q = X[:, 0] == p
                h = int(np.ceil((X[q, 2] + s[q, 1] + 4).max() / 64) * 64)
                atlases.append(dict(cls=cls, h=h, **({'in': True} if indoor else {}), fill=round(float((s[q] + 4).prod(1).sum()) / SIZE / h, 2), charts=int(q.sum())))
            for o in L:
                k = slice(n, n + len(o.charts))
                o.at, o.spot = X[k, 0] + base, np.c_[X[k, 1:] + 2, s[k], turned[k]]
                n += len(o.charts)
    return atlases


def reuse(objects, old):
    """Layout of the last bake. Unchanged objects keep their light, new or changed ones borrow one lit texel of the nearest
    object of the same atlas class. Returns the names of the borrowers."""
    lost = []
    for o in objects:
        q = old.get(o.key)
        o.at, o.spot = (q['at'], q['spot']) if q and q['sig'] == signature(o) and q['cls'] == o.cls and q['indoor'] == o.indoor else (None, None)
    for o in objects:
        if o.at is not None:
            continue
        good = [q for q in objects if q.at is not None and q.cls == o.cls and q.indoor == o.indoor and q.key not in lost] \
            or [q for q in objects if q.at is not None and q.key not in lost]
        if not good:
            return None
        same = [q for q in good if q.room == o.room] or good
        c = o.corners().mean(0)
        g = min(same, key=lambda q: np.linalg.norm(q.corners().mean(0) - c))
        b = int(np.argmax(g.spot[:, 2] * g.spot[:, 3]))
        x, y, w, h = g.spot[b][:4]
        o.at = np.full(len(o.charts), g.at[b])
        o.spot = np.tile([x + w // 2, y + h // 2, 1, 1, 0], (len(o.charts), 1))
        lost.append(o.key)
    return lost


def luv(o, c):
    """light-map coordinates in texels and the atlas of every corner of chunk c. A chart fills its texels to
    the border: their centres lie half a texel inside it, where nothing touches it, and not on the edge in the corner of two
    things, where it is black"""
    b = o.spot[c.c]
    f = np.clip(c.L / np.array(o.charts)[c.c], 0, 1)
    f = np.where(b[:, 4:5] == 1, f[:, ::-1], f)
    e = .02
    return b[:, :2] + e + f * (b[:, 2:4] - 2 * e), o.at[c.c]


def raster(L, eps=.02, width=SIZE):
    """texels whose centre lies in a triangle: L (n,3,2) in texels -> triangle number, x, y, weights b, c"""
    lo, hi = np.floor(L.min(1) - .5).astype(int), np.ceil(L.max(1) - .5).astype(int)
    w = hi - lo + 1
    n = w[:, 0] * w[:, 1]
    t = np.repeat(np.arange(len(L)), n)
    k = np.arange(len(t)) - np.repeat(np.cumsum(n) - n, n)
    x, y = lo[t, 0] + k % w[t, 0], lo[t, 1] + k // w[t, 0]
    A, B, C = L[t, 0], L[t, 1], L[t, 2]
    u, v, p = B - A, C - A, np.c_[x + .5, y + .5] - A
    d = u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]
    d = np.where(np.abs(d) < 1e-12, 1e-12, d)
    b, c = (p[:, 0] * v[:, 1] - p[:, 1] * v[:, 0]) / d, (u[:, 0] * p[:, 1] - u[:, 1] * p[:, 0]) / d
    ok = (b >= -eps) & (c >= -eps) & (b + c <= 1 + eps) & (x >= 0) & (y >= 0) & (x < width)
    return t[ok], x[ok], y[ok], b[ok], c[ok]


def texels(objects, atlas, h, scale=1):
    """place and normal of every texel of one atlas: number (y*width+x), P, N, object number. scale 8 = one of 8x8"""
    I, P, N, K = [], [], [], []
    W = SIZE // scale
    for i, o in enumerate(objects):
        for c in o.ch:
            if UNLIT(c.m) or not len(c.F):
                continue
            l, at = luv(o, c)
            F = c.F[at[c.F[:, 0]] == atlas]
            if not len(F):
                continue
            V = c.V[F]
            n = np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0])
            a = np.linalg.norm(n, axis=1)
            g = a > 1e-10
            V, n, L = V[g], n[g] / a[g, None], l[F[g]] / scale
            t, x, y, b, w = raster(L, width=W)
            b, w = np.clip(b, 0, 1)[:, None], np.clip(w, 0, 1)[:, None]
            I.append(y * W + x)
            P.append(V[t, 0] * (1 - b - w) + V[t, 1] * b + V[t, 2] * w)
            N.append(n[t])
            K.append(np.full(len(t), i))
    if not I:
        return np.zeros(0, int), np.zeros((0, 3)), np.zeros((0, 3)), np.zeros(0, int)
    I = np.concatenate(I)
    _, u = np.unique(I, return_index=True)
    return I[u], np.concatenate(P)[u], np.concatenate(N)[u], np.concatenate(K)[u]


def chart_table(objects):
    """rows (atlas, x, y, w, h, object number) of all charts"""
    return np.vstack([np.c_[o.at, o.spot[:, :4], np.full(len(o.at), i)] for i, o in enumerate(objects)]).astype('i4')
