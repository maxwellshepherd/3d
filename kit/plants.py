"""Plants from cut-out leaf pictures: every function makes a proto (near and far version) for place()."""
import numpy as np
import shapely
from .geo import MATS, T, mat, smooth, unit
from .scene import obj, proto
from .textures import SPECS


def card(o, m, p, up, side, w, h, n, bend=.0, v0=0., v1=1., u0=0., u1=1.):
    """one leaf card standing on p; n: normal(s) that shade it like the round crown it belongs to"""
    up, side = unit(up), unit(side)
    front = np.cross(side, up)
    t = np.array([0, .5, 1.]) if bend else np.array([0, 1.])
    V, U, L = [], [], []
    for k in t:
        c = p + up * h * k + front * bend * h * k**2
        V += [c - side * w / 2, c + side * w / 2]
        U += [(u0, v0 + (v1 - v0) * k), (u1, v0 + (v1 - v0) * k)]
        L += [(0, h * k), (w, h * k)]
    F = np.concatenate([[(2 * i, 2 * i + 1, 2 * i + 3), (2 * i, 2 * i + 3, 2 * i + 2)] for i in range(len(t) - 1)])
    V = np.array(V)
    N = n(V) if callable(n) else np.tile(n, (len(V), 1))
    o.add(m, V, N, np.array(U), F, L, [(w, h)])


def leaf(m):
    """make sure the material is one for leaves"""
    M = MATS[m]
    M.update(alpha='MASK', ds=True, kind=M['kind'] or 'leaf', size=(1., 1.), rand=False, grain=False)
    return m


def tint(c, k):
    return '#%02x%02x%02x' % tuple(int(np.clip(q * k, 0, 255)) for q in c)


def shaded(m, kind=None, k=.5):
    """the material of leaves deep in a crown: same picture, half as bright (kind None), or a plain body in that colour (kind 'core')"""
    n = m + ('_core' if kind == 'core' else '_in')
    if n not in MATS:
        M = MATS[m]
        c = np.array([int(str(M['color'] or '#ffffff')[i:i + 2], 16) for i in (1, 3, 5)], float)
        if kind == 'core':
            t = SPECS.get(M['tex'], {}).get('color', '#56783a')
            mat(n, tint(c / 255 * [int(t[i:i + 2], 16) for i in (1, 3, 5)], k), rough=1., kind='core')
        else:
            mat(n, tint(c, k ** .45), tex=M['tex'], rough=M['rough'])          # colours are sRGB: this is half the light
            leaf(n)
    return n


def blob(o, m, c, r, seed=0, seg=9, rows=6, rough=.16):
    """uneven body inside a crown: hides that it is hollow"""
    rng = np.random.default_rng(seed)
    a, b = np.linspace(0, 2 * np.pi, seg + 1), np.linspace(-np.pi / 2, np.pi / 2, rows)
    k = 1 + rng.normal(0, rough, (rows, seg + 1))
    k[:, -1] = k[:, 0]
    k[0], k[-1] = k[0, 0], k[-1, 0]
    r = np.broadcast_to(r, 3)
    P = np.stack([np.cos(b)[:, None] * np.cos(a) * r[0] * k, np.cos(b)[:, None] * np.sin(a) * r[1] * k, np.sin(b)[:, None] * r[2] * k], -1)
    o.grid(m, P + c)


def crown(o, m, c, r, n, size, seed=0, lean=.55, low=-.35):
    """leaf cards spread over an ellipsoid, pointing outward and up"""
    rng = np.random.default_rng(seed)
    r = np.broadcast_to(r, 3).astype(float)
    k = np.arange(n) + .5
    z = low + (1 - low) * k / n
    a = k * np.pi * (1 + 5**.5) + rng.normal(0, .3, n)
    q = np.sqrt(np.maximum(1 - z**2, 0))
    D = np.c_[np.cos(a) * q, np.sin(a) * q, z]
    mid = np.asarray(c, float)
    shade = lambda V: unit((V - mid) / r + (0, 0, .25))
    for d in D[rng.permutation(n)]:
        s = size * rng.uniform(.75, 1.25)
        out = unit(d * (1, 1, .8) + rng.normal(0, .25, 3) + (0, 0, lean))
        p = mid + d * r * rng.uniform(.70, .90) - out * s * .45
        side = unit(np.cross(out, d + rng.normal(0, .35, 3)))
        card(o, m, p, out, side, s, s, shade, bend=rng.uniform(-.12, .12))


def shrub(name, m, h=1., r=.6, n=70, leaf_size=.42, flat=1., seed=1):
    """round bush, h high, r radius"""
    leaf(m)
    k = shaded(m, 'core')
    for l, (q, f) in enumerate(((n, 1.), (max(8, n // 5), 1.75))):
        with proto(name, l):
            o = obj(name, cat='plant')
            c = np.array([0, 0, h * .50])
            blob(o, k, c * (1, 1, .92), (r * .40, r * .40, h * .27), seed, *((9, 6) if l == 0 else (7, 4)))
            crown(o, shaded(m), c * (1, 1, .95), (r * .62, r * .62, h * .36 * flat), q // 2, leaf_size * f, seed + 1, low=-.9)
            crown(o, m, c, (r * .84, r * .84, h * .47 * flat), q, leaf_size * f, seed, low=-.85)
    return name


def hedge(name, m, length=1., h=1.2, w=.6, n=60, leaf_size=.34, seed=2):
    """clipped hedge, one piece along x, centred; place the pieces `length` apart"""
    leaf(m)
    k = shaded(m, 'core')
    for l, (q, f) in enumerate(((n, 1.), (max(8, n // 4), 1.8))):
        with proto(name, l):
            o = obj(name, cat='plant')
            o.box(k, (-length / 2 - .02, -w * .36, 0), (length / 2 + .02, w * .36, h * .92), skip='z-', exact=True)
            rng = np.random.default_rng(seed)
            size = leaf_size * f
            A = np.array([h * length, h * length, w * length])
            for i in range(q * 3 // 2):                              # the last third hangs deeper and is darker
                deep = i >= q
                j = rng.choice(3, p=A / A.sum())
                x = rng.uniform(-.5, .5) * length
                d = np.array([(0, -1, 0), (0, 1, 0), (0, 0, 1)][j], float)
                p = np.array([x, 0, h * .95]) + (0, rng.uniform(-.42, .42) * w, 0) if j == 2 else np.array([x, d[1] * w * .42, rng.uniform(.06, .93) * h])
                out = unit(d + rng.normal(0, .35, 3) + (0, 0, .5))
                s = size * rng.uniform(.8, 1.2)
                card(o, shaded(m) if deep else m, p - out * s * .5 - d * .05 * deep, out, unit(np.cross(out, d + rng.normal(0, .3, 3))), s, s, unit(d + (0, 0, .35)))
    return name


def tree(name, m, bark, h=6., r=2.2, clear=1.8, n=900, leaf_size=.55, trunk=.11, seed=3, balls=11, dark=.4):
    """broad-leaved tree: limbs carry separate masses of leaves, nothing solid inside (a body shows as a black slab through
    an airy crown); instead a share `dark` of the twigs hangs deeper in the crown and is half as bright"""
    leaf(m)
    inner = shaded(m)
    rng = np.random.default_rng(seed)
    H = h - clear
    B = [(0, 0, h - H * .24, r * .50, r * .50, H * .24)]
    for j in range(balls):
        a, t = j * 2.4 + rng.uniform(-.3, .3), (j + .5) / balls
        q, s = r * np.interp(t, [0, .35, 1], [.60, .66, .34]) * rng.uniform(.82, 1.16), r * rng.uniform(.30, .46)
        B.append((q * np.cos(a), q * np.sin(a), clear + H * (.10 + .68 * t) + rng.uniform(-.05, .05) * H, s, s, s * rng.uniform(.62, .8)))
    B = np.array(B)
    middle = np.average(B[:, :3], axis=0, weights=B[:, 3]**2)
    foot = rng.uniform(.62, .98, len(B)) * clear
    for l in (0, 1):
        with proto(name, l):
            o = obj(name, cat='plant')
            o.tube(bark, [(0, 0, -.2), (0, 0, .25), (.02 * r, 0, clear * .6), (0, 0, clear)], trunk * np.array([1.6, 1.1, .95, .85]), seg=10 if l == 0 else 6, caps=False)
            for j, q in enumerate(B[:, :3]):
                if l and j > 5:
                    break
                p = np.array([0, 0, foot[j] if j else clear * .95])
                a = p * .55 + q * .45
                a[:2] *= .75
                a[2] = max(a[2], p[2] + .3 * (q[2] - p[2]))
                path = [p, a, (a + q) / 2 + (0, 0, .03 * h), q]
                o.tube(bark, smooth(path, 3) if l == 0 else path, np.linspace(trunk * (.8 if j == 0 else .55), trunk * .12, 10 if l == 0 else 4), seg=6 if l == 0 else 4, caps=False)
            g, k = np.random.default_rng(seed + 50 + l), n if l == 0 else int(n * .28)
            area = B[:, 3] * B[:, 5]
            size, left = leaf_size * (1 if l == 0 else 1.75), k
            while left:
                j = g.choice(len(B), p=area / area.sum())
                z = g.uniform(-.75, 1)
                a = g.uniform(0, 2 * np.pi)
                d = np.array([np.cos(a) * (1 - z * z)**.5, np.sin(a) * (1 - z * z)**.5, z])
                deep = g.random() < dark
                p = B[j, :3] + d * B[j, 3:] * (g.uniform(.45, .78) if deep else g.uniform(.82, 1.08))
                if (((p - B[:, :3]) / B[:, 3:])**2).sum(1)[np.arange(len(B)) != j].min() < .6:       # inside another mass
                    continue
                left -= 1
                s = size * g.uniform(.75, 1.25)
                up = unit(d * .8 + (0, 0, .3) + g.normal(0, .42, 3))
                N = unit(.55 * d + .45 * unit(p - middle) + (0, 0, .22))
                card(o, inner if deep else m, p - up * s * .5, up, unit(np.cross(up, d + g.normal(0, .45, 3))), s, s, N, bend=g.uniform(-.12, .12) if l == 0 else 0)
    return name


def grass_tuft(name, m, h=.8, r=.35, n=9, spread=.35, far=True, seed=4):
    """ornamental grass or (small, far=False) a tuft of lawn: upright cards crossing in the middle"""
    leaf(m)
    for l, q in enumerate((n, max(3, n // 3)) if far else (n,)):
        with proto(name, l):
            o = obj(name, cat='plant')
            rng = np.random.default_rng(seed)
            for i in range(q):
                a = np.pi * i / q + rng.normal(0, .15)
                side = np.array([np.cos(a), np.sin(a), 0])
                d = np.array([-side[1], side[0], 0]) * (1 if i % 2 else -1)
                up = unit((0, 0, 1) + d * rng.uniform(0, spread))
                card(o, m, d * rng.uniform(0, .25) * r + (0, 0, -.02), up, side, 2 * r, h * rng.uniform(.8, 1.), lambda V: unit(V * (1, 1, 0) / max(r, .01) * .7 + (0, 0, 1)), bend=.12)
    return name


def flowers(name, m, h=.5, r=.3, n=12, seed=5):
    """bed of upright flower stems (picture with blossoms)"""
    leaf(m)
    for l, q in enumerate((n, max(4, n // 3))):
        with proto(name, l):
            o = obj(name, cat='plant')
            rng = np.random.default_rng(seed)
            for i in range(q):
                a, d = rng.uniform(0, 2 * np.pi), r * np.sqrt(rng.random()) * .7
                p = np.array([np.cos(a) * d, np.sin(a) * d, -.02])
                b = rng.uniform(0, np.pi)
                s = h * rng.uniform(.8, 1.1)
                card(o, m, p, unit((np.cos(a) * d / r * .5, np.sin(a) * d / r * .5, 1)), (np.cos(b), np.sin(b), 0), s, s, (0, 0, 1.), bend=.08)
    return name


def rows_in(area, gap, z=0., width=(.85, 1.15), tone=(.85, 1.12), hue=.35, seed=1, height=None, turn=360., avoid=None, jitter=.8):
    """rows for place(): plants spread over an outline (shapely polygon or list of points), about `gap` apart.
    z: number or function (x, y); avoid: shapely shape that stays free"""
    P = area if hasattr(area, 'exterior') or hasattr(area, 'geoms') else shapely.Polygon(area)
    if avoid is not None:
        P = P.difference(avoid)
    rng = np.random.default_rng(seed)
    if P.is_empty:
        return []
    x0, y0, x1, y1 = P.bounds
    X, Y = np.meshgrid(np.arange(x0, x1 + gap, gap), np.arange(y0, y1 + gap, gap * .87))
    X = X + (np.arange(len(X)) % 2)[:, None] * gap / 2
    x, y = X.ravel() + rng.uniform(-.5, .5, X.size) * gap * jitter, Y.ravel() + rng.uniform(-.5, .5, X.size) * gap * jitter
    k = shapely.contains_xy(P, x, y)
    out = []
    for a, b in zip(x[k], y[k]):
        w = rng.uniform(*width)
        out.append((a, b, z(a, b) if callable(z) else z, rng.uniform(0, turn), w, w * rng.uniform(*(height or (.9, 1.1))), rng.uniform(*tone), rng.uniform(-hue, hue)))
    return out
