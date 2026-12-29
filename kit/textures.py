"""Procedural textures (numpy): colour, normal and roughness pictures of true size that repeat without a seam.

    tex('oak_floor', 'wood_boards', color='#b98f62', size=(2.4, 1.2), boards=8)
    mat('floor', tex='oak_floor', size=None)          # size None = the true size of the texture

Everything is computed here, so a model ships without outside licences. Own pictures: tex('photo', 'file', path='x.jpg').
Rows run downwards; heights are in metres; normal maps are of the OpenGL kind (green = up)."""
import hashlib
import inspect
import json
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import distance_transform_edt, gaussian_filter
from scipy.spatial import cKDTree

SPECS = {}


def tex(name, kind, size=1., px=1024, without='', **k):
    """declare a texture: kind = one of KINDS, size = true size in metres (number or (along u, along v)), px = pixels along u,
    without = pictures to leave out: 'n' (normal), 'r' (roughness), 'nr'. Matt things get no roughness picture anyway"""
    if kind not in KINDS and kind != 'file':
        raise KeyError(f'texture {name}: unknown kind "{kind}", there are: {", ".join(KINDS)}, file')
    size = (size, size) if np.isscalar(size) else tuple(size)
    SPECS[name] = dict(kind=kind, size=size, px=px, without=without, **k)
    return name


def size_of(name):
    return SPECS[name]['size'] if name in SPECS else (1., 1.)


def digest(name, look=False):
    """changes with the settings and with the code that draws the texture; look: not with its number of pixels"""
    s = {k: v for k, v in SPECS[name].items() if k not in ('px', 'without') or not look}
    h = hashlib.md5(json.dumps(s, sort_keys=True, default=str).encode())
    if s['kind'] == 'file':
        h.update(open(s['path'], 'rb').read())
    else:
        h.update(inspect.getsource(KINDS[s['kind']]).encode())
    return h.hexdigest()


def mean_rough(name):
    """roughness the texture was declared with"""
    s = SPECS.get(name, {})
    p = inspect.signature(KINDS[s['kind']]).parameters if s.get('kind') in KINDS else {}
    return s.get('rough', p['rough'].default if 'rough' in p else .6)


def rough_top(name):
    """roughness that white means in <name>_r (the picture uses its whole range, the material multiplies by this)"""
    return min(1., 1.3 * mean_rough(name))


def parts_of(name):
    """endings of the pictures a texture has: '' colour, '_n' normal, '_r' roughness"""
    s = SPECS[name]
    if s['kind'] in ('file', 'leaves', 'picture'):
        return ['']
    return [''] + ['_n'] * ('n' not in s['without']) + ['_r'] * ('r' not in s['without'] and mean_rough(name) < .8)


def draw(name, folder):
    """write <name>.png, <name>_n.png, <name>_r.png (those that the kind has)"""
    s = dict(SPECS[name])
    kind, size, px, _ = (s.pop(k) for k in ('kind', 'size', 'px', 'without'))
    if kind == 'file':
        Image.open(s['path']).save(folder + name + '.png')
        return
    w = px
    h = int(round(px * size[1] / size[0] / 4)) * 4
    out = KINDS[kind]((h, w), size, **s)
    for e, a in out.items():
        if e != 'color' and '_' + e not in parts_of(name):
            continue
        a = np.clip(a / rough_top(name) if e == 'r' else a, 0, 1)
        if a.ndim == 2:
            a = np.repeat(a[..., None], 3, 2)
        Image.fromarray((a * 255 + .5).astype('u1')).save(folder + name + ('' if e == 'color' else '_' + e) + '.png', compress_level=1)


# ---------------------------------------------------------------- helpers
def rgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], 'f4') / 255


def noise(shape, s, seed=0):
    """soft random field that repeats, mean 0, deviation 1. s: size of the spots in pixels (one number or (rows, columns))"""
    rng = np.random.default_rng(seed)
    s = np.broadcast_to(s, 2).astype(float)
    k = np.maximum(1, (s / 4).astype(int))                 # coarse fields are drawn small
    k = [q if shape[i] % q == 0 else 1 << int(np.log2(q)) for i, q in enumerate(k)]
    k = [q if shape[i] % q == 0 else 1 for i, q in enumerate(k)]
    a = gaussian_filter(rng.standard_normal((shape[0] // k[0], shape[1] // k[1])).astype('f4'), s / k, mode='wrap')
    if k != [1, 1]:
        from scipy.ndimage import zoom
        p = 4
        a = np.pad(a, p, mode='wrap')
        a = zoom(a, k, order=1)[p * k[0]:p * k[0] + shape[0], p * k[1]:p * k[1] + shape[1]]
        a = gaussian_filter(a, np.array(k) / 2, mode='wrap')
    return (a - a.mean()) / max(a.std(), 1e-6)


def fbm(shape, s, seed=0, n=5, gain=.55):
    """noise of several sizes, coarse to fine"""
    s = np.broadcast_to(s, 2).astype(float)
    a = sum(gain**i * noise(shape, np.maximum(s / 2**i, .6), seed + i) for i in range(n))
    return a / a.std()


def normal(h, size, k=1.):
    """height in metres -> normal map"""
    px, py = h.shape[1] / size[0], h.shape[0] / size[1]
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2 * px * k
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 2 * py * k
    N = np.dstack([-gx, gy, np.ones_like(h)])
    return N / np.linalg.norm(N, axis=-1, keepdims=True) * .5 + .5


def shade(c, l):
    """colour times brightness field"""
    return rgb(c) * l[..., None] if isinstance(c, str) else c * l[..., None]


def bilinear(a, y, x):
    h, w = a.shape[:2]
    i, j = np.floor(y).astype(int), np.floor(x).astype(int)
    u, v = (y - i), (x - j)
    if a.ndim == 3:
        u, v = u[..., None], v[..., None]
    p = lambda di, dj: a[(i + di) % h, (j + dj) % w]
    return (p(0, 0) * (1 - v) + p(0, 1) * v) * (1 - u) + (p(1, 0) * (1 - v) + p(1, 1) * v) * u


def grain(shape, size, seed, rings=9., knots=0):
    """wood seen along the board: 0..1 darkness of late wood, fine pores. The fibre runs along x"""
    h, w = shape
    my, mx = size[1] / h, size[0] / w
    y = np.arange(h)[:, None] * my
    wander = noise(shape, (.10 / my, .9 / mx), seed) * .012 + noise(shape, (.03 / my, .35 / mx), seed + 1) * .003
    v = y + wander
    if knots:
        rng = np.random.default_rng(seed + 9)
        X = np.arange(w)[None] * mx
        for _ in range(knots):
            cx, cy, r = rng.uniform(0, size[0]), rng.uniform(0, size[1]), rng.uniform(.008, .016)
            dx = (X - cx + size[0] / 2) % size[0] - size[0] / 2
            dy = (y - cy + size[1] / 2) % size[1] - size[1] / 2
            d = np.sqrt((dx / 3)**2 + dy**2)
            v = v + np.sign(dy) * r * 1.6 * np.exp(-(d / (2.2 * r))**2)
    t = v * rings / .1 + 1.2 * noise(shape, (.2 / my, 2. / mx), seed + 2)
    f = t % 1
    late = np.clip(f * 1.25, 0, 1)**3 * np.clip((1 - f) * 12, 0, 1)          # slow rise, sharp end: the year ring
    fibre = noise(shape, (.7, .035 / mx), seed + 3) * .5 + noise(shape, (1.4, .10 / mx), seed + 4) * .5
    pores = np.clip(noise(shape, (.6, .008 / mx), seed + 5) - 1.5, 0, 1.5)
    return late, fibre, pores


# ---------------------------------------------------------------- the kinds
def wood(shape, size, color='#b98f62', contrast=1., rings=9., rough=.5, seed=1, knots=0, depth=1.):
    """one endless piece of planed wood, fibre along u: furniture, beams, single boards"""
    late, fibre, pores = grain(shape, size, seed, rings, knots)
    tone = noise(shape, (shape[0] / 5, shape[1] / 3), seed + 7) * .035
    l = 1.06 - contrast * (.20 * late + .10 * pores) + contrast * .045 * fibre + tone
    c = shade(color, l)
    c[..., 0] *= 1 + .02 * contrast * late
    c[..., 2] *= 1 - .10 * contrast * late
    return dict(color=c, n=normal(depth * (.00006 * fibre - .00012 * pores - .00005 * late), size), r=np.clip(rough + .05 * fibre + .10 * pores, .05, 1))


def wood_boards(shape, size, color='#b98f62', boards=6, contrast=1., vary=.10, gap=.0012, bevel=.0025, rings=9., rough=.42,
                length=None, seed=1, knots=0, groove=.0015, dark=.25):
    """floor or cladding of boards along u. vary: difference between boards; length: metres between staggered joints"""
    h, w = shape
    my, mx = size[1] / h, size[0] / w
    c, H, R = np.zeros((h, w, 3), 'f4'), np.zeros(shape, 'f4'), np.zeros(shape, 'f4')
    rng = np.random.default_rng(seed)
    bh = h / boards
    late, fibre, pores = grain(shape, size, seed, rings, knots)
    n = max(1, int(round(size[0] / length))) if length else 1
    for i in range(boards):
        y0, y1 = int(round(i * bh)), int(round((i + 1) * bh))
        start = rng.uniform(0, w)
        for j in range(n):
            x = (np.arange(int(round(w / n))) + int(start + j * w / n)) % w
            sy, sx = int(rng.integers(h)), int(rng.integers(w))
            iy, ix = np.ix_((np.arange(y0, y1) + sy) % h, (x + sx) % w)
            a, f, p = late[iy, ix], fibre[iy, ix], pores[iy, ix]
            t = 1 + rng.normal(0, vary)
            hue = rng.normal(0, vary * .22)
            l = t * (1.05 - contrast * (.20 * a + .10 * p) + contrast * .045 * f)
            q = shade(color, l) * np.array([1 + hue, 1, 1 - hue * 1.6])
            q[..., 2] *= 1 - .10 * contrast * a
            v = (np.arange(y1 - y0) + .5) * my
            d = np.minimum(v, v[::-1])[:, None] * np.ones((1, len(x)))
            if length:
                u = (np.arange(len(x)) + .5) * mx
                d = np.minimum(d, np.minimum(u, u[::-1])[None])
            e = np.clip((d - gap / 2) / bevel, 0, 1)
            open_ = np.clip(1.5 - d / max(gap / 2, my * .5), 0, 1)
            oy, ox = np.ix_(np.arange(y0, y1), x)
            c[oy, ox] = q * (1 - (1 - dark) * open_)[..., None] * (.86 + .14 * e)[..., None]
            H[oy, ox] = .00005 * f - .0001 * p - groove * (1 - e)**2
            R[oy, ox] = rough + .05 * f + .10 * p + .3 * open_
    return dict(color=c, n=normal(H, size), r=np.clip(R, .05, 1))


def painted_wood(shape, size, color='#f2f1ec', rough=.4, seed=2, brush=1.):
    """brush strokes along u in smooth paint"""
    mx = size[0] / shape[1]
    b = noise(shape, (1.1, .05 / mx), seed) + .6 * noise(shape, (2.6, .12 / mx), seed + 1)
    return dict(color=shade(color, 1 + .008 * b), n=normal(brush * .000022 * b, size), r=np.clip(rough + .03 * b, .05, 1))


def plaster(shape, size, color='#efece5', rough=.88, seed=3, depth=1., cloud=.012):
    """rolled or trowelled wall"""
    a, b = noise(shape, .0045 / (size[0] / shape[1]), seed), fbm(shape, .05 / (size[0] / shape[1]), seed + 3, 4)
    c = noise(shape, .35 / (size[0] / shape[1]), seed + 8)
    return dict(color=shade(color, 1 + cloud * b + cloud * c), n=normal(depth * (.00012 * a + .00020 * b), size), r=np.clip(rough + .02 * a, 0, 1))


def tile_grid(shape, nx, ny, offset=0.):
    h, w = shape
    y, x = np.mgrid[0:h, 0:w]
    v = (y + .5) / h * ny
    j = np.floor(v).astype(int)
    u = (x + .5) / w * nx + offset * (j % 2)
    i = np.floor(u).astype(int) % nx
    return i, j, u % 1, v % 1


def tiles(shape, size, color='#e9e7e1', grid=(4, 4), joint=.003, grout='#b9b4aa', vary=.03, rough=.2, offset=0., edge=.004, seed=4, relief=.0012,
          cloud=.02, wave=0.):
    """glazed or stone tiles, grid = number along u and v; offset .5 = brick bond (even number of rows)"""
    i, j, u, v = tile_grid(shape, *grid, offset)
    tw, th = size[0] / grid[0], size[1] / grid[1]
    d = np.minimum(np.minimum(u, 1 - u) * tw, np.minimum(v, 1 - v) * th)
    e, g = np.clip((d - joint / 2) / edge, 0, 1), np.clip((d - joint / 2) / (size[0] / shape[1]) + .5, 0, 1)
    rng = np.random.default_rng(seed)
    t = 1 + rng.normal(0, vary, (grid[1], grid[0]))[j, i]
    hue = rng.normal(0, vary * .3, (grid[1], grid[0]))[j, i]
    f = fbm(shape, .06 / (size[0] / shape[1]), seed, 5)
    a = shade(color, t * (1 + cloud * f)) * np.dstack([1 + hue, np.ones(shape), 1 - hue])
    s = noise(shape, 1.2, seed + 6)
    c = a * g[..., None] + shade(grout, 1 + .06 * s) * (1 - g)[..., None]
    H = relief * np.sqrt(1 - (1 - e)**2) + .00006 * s * (1 - g) + wave * noise(shape, .05 / (size[0] / shape[1]), seed + 2) * g
    return dict(color=c, n=normal(H, size), r=np.clip((rough + .05 * f * cloud / .02 * .5) * g + .85 * (1 - g), .04, 1))


def paving(shape, size, color='#a39d92', grid=(8, 8), joint=.010, sand='#7d7263', vary=.09, rough=.85, seed=5, pieces=((2, 2, 2.), (3, 2, 2.), (2, 3, 2.), (1, 2, .7), (2, 1, .7), (3, 3, .8)),
           colors=None):
    """natural stone slabs of several sizes on a common grid (random ashlar)"""
    h, w = shape
    nx, ny = grid
    rng = np.random.default_rng(seed)
    G, L = -np.ones((ny, nx), int), []
    for y in range(ny):
        for x in range(nx):
            if G[y, x] >= 0:
                continue
            fit = [p for p in pieces if p[0] <= nx and p[1] <= ny and all(G[(y + b) % ny, (x + a) % nx] < 0 for a in range(p[0]) for b in range(p[1]))] or [(1, 1, 1.)]
            q = np.array([p[2] for p in fit])
            p = fit[rng.choice(len(fit), p=q / q.sum())]
            for a in range(p[0]):
                for b in range(p[1]):
                    G[(y + b) % ny, (x + a) % nx] = len(L)
            L.append((x, y, p[0], p[1]))
    px = shape[1] / size[0]
    wx, wy = noise(shape, .03 * px, seed) * .0022 * px, noise(shape, .03 * px, seed + 1) * .0022 * px
    Y, X = np.mgrid[0:h, 0:w].astype('f4')
    u, v = ((X + wx) % w) / w * nx, ((Y + wy) % h) / h * ny
    k = G[v.astype(int) % ny, u.astype(int) % nx]
    q = np.array(L, float)[k]
    fu, fv = (u - q[..., 0]) % nx, (v - q[..., 1]) % ny
    d = np.minimum.reduce([fu, q[..., 2] - fu]) * size[0] / nx
    d = np.minimum(d, np.minimum(fv, q[..., 3] - fv) * size[1] / ny)
    e, g = np.clip((d - joint / 2) / .012, 0, 1), np.clip((d - joint / 2) / .003, 0, 1)
    base = np.array([rgb(c) for c in colors]) if colors else rgb(color)[None]
    col = base[rng.integers(len(base), size=len(L))] * (1 + rng.normal(0, vary, (len(L), 1))) * (1 + rng.normal(0, vary * .15, (len(L), 3)))
    f, s = fbm(shape, .10 * px, seed + 2, 6), noise(shape, 1.1, seed + 3)
    spots = np.clip(noise(shape, .006 * px, seed + 4) - 1.3, 0, 1)
    a = col[k] * (1 + .055 * f + .035 * s - .12 * spots)[..., None] * (.84 + .16 * e)[..., None]
    b = shade(sand, .8 + .10 * s + .08 * f)
    cleft = .0010 * f + .0016 * fbm(shape, (.05 * px, .12 * px), seed + 9, 3)
    H = .006 * np.sqrt(1 - (1 - e)**2) + (cleft + .00025 * s) * e + .0004 * s * (1 - g)
    return dict(color=a * g[..., None] + b * (1 - g)[..., None], n=normal(H, size, .8), r=np.clip(rough + .04 * s, 0, 1))


def cells(shape, n, seed, warp=1.5):
    """n random stones: number, distance to the edge (pixels), offset from the middle"""
    h, w = shape
    rng = np.random.default_rng(seed)
    P = rng.uniform(0, 1, (n, 2)) * (h, w)
    Q = np.vstack([P + (a * h, b * w) for a in (-1, 0, 1) for b in (-1, 0, 1)])
    Y, X = np.mgrid[0:h, 0:w]
    y, x = Y + noise(shape, 4, seed + 1) * warp, X + noise(shape, 4, seed + 2) * warp
    d, k = cKDTree(Q).query(np.stack([y, x], -1).reshape(-1, 2), k=2, workers=8)
    d, near = d.reshape(h, w, 2), Q[k[:, 0]].reshape(h, w, 2)
    return (k[:, 0] % n).reshape(h, w), (d[..., 1] - d[..., 0]) / 2, np.dstack([y, x]) - near


def gravel(shape, size, color='#b3aa9b', stone=.018, vary=.16, rough=.95, seed=6, colors=('#c9c2b4', '#a89d8c', '#8d877d', '#dcd7cb', '#b39f86')):
    """loose pebbles"""
    n = int(size[0] * size[1] / stone**2)
    k, d, o = cells(shape, n, seed)
    r = stone / size[0] * shape[1]
    e = np.clip(d / (.32 * r), 0, 1)
    rng = np.random.default_rng(seed + 3)
    pal = np.array([rgb(c) for c in colors]) if colors else rgb(color)[None]
    pal = pal / pal.mean() * rgb(color).mean()
    high = rng.uniform(0, 1, n)
    c = pal[rng.integers(len(pal), size=n)] * rng.normal(1, vary, (n, 1))
    s = noise(shape, 1.1, seed + 4)
    a = c[k] * (.38 + .62 * np.clip(e * 1.6, 0, 1)**.8)[..., None] * (.80 + .25 * high[k])[..., None] * (1 + .05 * s)[..., None]
    tilt = (o * rng.normal(0, 1, (n, 2))[k]).sum(-1) / r
    return dict(color=a, n=normal(stone * (.33 * np.sqrt(1 - (1 - e)**2) + .22 * high[k] * (e > .03) + .10 * tilt * (e > .1)), size, .8), r=np.full(shape, rough, 'f4'))


def grass(shape, size, color='#5e7a35', dry='#a59a5c', vary=.22, rough=1., seed=7, blades=26000):
    """mown lawn from above: thousands of drawn blades"""
    h, w = shape
    rng = np.random.default_rng(seed)
    S = 2
    im = Image.new('RGB', (w * S, h * S), tuple((rgb(color) * 255 * .34).astype(int)))
    D = ImageDraw.Draw(im)
    H = Image.new('F', (w * S, h * S), 0.)
    E = ImageDraw.Draw(H)
    px = w * S / size[0]
    n = int(blades * size[0] * size[1])
    P, A, L = rng.uniform(0, 1, (n, 2)) * (w * S, h * S), rng.uniform(0, 2 * np.pi, n), rng.uniform(.012, .034, n) * px
    big = fbm((h // 4, w // 4), w / 24, seed + 1, 4)
    C, dr = rgb(color), rgb(dry)
    for i in range(n):
        t = i / n
        x, y = P[i]
        m = np.clip(rng.normal(.06, .12) + .05 * big[int(y / S / 4) % (h // 4), int(x / S / 4) % (w // 4)], 0, .8)
        c = (C * (1 - m) + dr * m) * (.48 + .62 * t) * rng.normal(1, vary * .7) * (1, 1, rng.uniform(.75, 1.15))
        c = tuple(np.clip(c * 255, 0, 255).astype(int))
        b = A[i] + rng.normal(0, .5)
        q = [(x, y), (x + L[i] * .55 * np.cos(A[i]), y + L[i] * .55 * np.sin(A[i])), (x + L[i] * .55 * np.cos(A[i]) + L[i] * .45 * np.cos(b), y + L[i] * .55 * np.sin(A[i]) + L[i] * .45 * np.sin(b))]
        for ox in (0, -w * S if x > w * S - 80 else w * S if x < 80 else 0):
            for oy in (0, -h * S if y > h * S - 80 else h * S if y < 80 else 0):
                r = [(a + ox, d + oy) for a, d in q]
                D.line(r, fill=c, width=3)
                E.line(r, fill=.3 + .7 * t, width=3)
                if not oy:
                    continue
            if not ox:
                continue
    a = np.asarray(im.resize((w, h), Image.LANCZOS), 'f4') / 255
    z = np.asarray(H.resize((w, h), Image.BILINEAR), 'f4')
    soft = gaussian_filter(a.mean(-1), w / 14, mode='wrap')               # no patches: repeated every few metres they look like mowing stripes
    a = a * (soft.mean() / soft)[..., None]
    return dict(color=a, n=normal(.006 * gaussian_filter(z, .6, mode='wrap'), size, .5), r=np.full(shape, rough, 'f4'))


def fabric(shape, size, color='#8f9294', thread=.0022, vary=.10, rough=.95, seed=8, melange=.10, second=None):
    """plain weave; second: colour of the weft"""
    h, w = shape
    nx, ny = int(size[0] / thread / 2) * 2, int(size[1] / thread / 2) * 2
    y, x = np.mgrid[0:h, 0:w]
    u, v = (x + .5) / w * nx, (y + .5) / h * ny
    over = (np.floor(u) + np.floor(v)) % 2 == 0
    fu, fv = u % 1, v % 1
    bump = lambda t: np.sqrt(np.clip(1 - (2 * t - 1)**2, 0, 1))
    z = np.where(over, bump(fv) * (.5 + .5 * np.sin(np.pi * fu)), bump(fu) * (.5 + .5 * np.sin(np.pi * fv)))
    rng = np.random.default_rng(seed)
    weft, warp = 1 + rng.normal(0, vary, ny)[v.astype(int) % ny], 1 + rng.normal(0, vary, nx)[u.astype(int) % nx]
    slub = 1 + melange * noise(shape, (1., 14.), seed + 1) * over + melange * noise(shape, (14., 1.), seed + 2) * ~over
    c0, c1 = rgb(color), rgb(second or color)
    c = np.where(over[..., None], c1, c0) * (np.where(over, weft, warp) * slub * (.62 + .46 * z))[..., None]
    return dict(color=c, n=normal(thread * .30 * z, size), r=np.full(shape, rough, 'f4'))


def leather(shape, size, color='#8a5a36', grain_size=.0035, rough=.42, seed=9, vary=.06):
    """fine creased hide"""
    n = int(size[0] * size[1] / grain_size**2)
    k, d, _ = cells(shape, n, seed, 2.)
    r = grain_size / size[0] * shape[1]
    e = np.clip(d / (.22 * r), 0, 1)
    big = fbm(shape, .10 * shape[1] / size[0], seed + 5, 4)
    crease = np.clip(1 - np.abs(noise(shape, .02 * shape[1] / size[0], seed + 6)) * 9, 0, 1)
    c = shade(color, (1 + vary * big) * (.80 + .20 * e) * (1 - .14 * crease))
    return dict(color=c, n=normal(.00022 * np.sqrt(e) - .00018 * crease + .0003 * big * .2, size), r=np.clip(rough + .06 * big + .12 * (1 - e), .1, 1))


def brushed_metal(shape, size, color='#c4c5c6', rough=.32, seed=10, strength=1.):
    """steel brushed along u"""
    b = noise(shape, (.6, shape[1] / 10), seed) + .5 * noise(shape, (1.6, shape[1] / 5), seed + 1)
    return dict(color=shade(color, 1 + .025 * strength * b), n=normal(.0000040 * strength * b, size), r=np.clip(rough + .045 * strength * b, .05, 1))


def concrete(shape, size, color='#a9a7a2', rough=.8, seed=11, pores=1., cloud=.05):
    """cast concrete with clouds and air holes"""
    px = shape[1] / size[0]
    f, g = fbm(shape, .25 * px, seed, 6), noise(shape, 1.1, seed + 8)
    n = noise(shape, max(.0018 * px, .8), seed + 9)
    hole = np.clip((n - 2.35) * 3, 0, 1) * pores
    c = shade(color, (1 + cloud * f + .018 * g) * (1 - .45 * hole))
    return dict(color=c, n=normal(.00005 * g + .0003 * f - .0012 * hole, size), r=np.clip(rough + .05 * f + .02 * g, .1, 1))


def shingles(shape, size, color='#54565a', rows=8, width=(.12, .24), vary=.14, rough=.92, seed=12, lift=.004):
    """asphalt or slate shingles in courses, laid along u, overlapping downwards"""
    h, w = shape
    rng = np.random.default_rng(seed)
    c, H = np.zeros((h, w, 3), 'f4'), np.zeros(shape, 'f4')
    px = w / size[0]
    s, m, big = noise(shape, .7, seed), noise(shape, 2., seed + 1), noise(shape, .5 * px, seed + 2)
    for i in range(rows):
        y0, y1 = int(round(i * h / rows)), int(round((i + 1) * h / rows))
        v = ((np.arange(y1 - y0) + .5) / (y1 - y0))[:, None]          # 0 at the top, 1 at the free lower edge
        cut = [0.]
        while cut[-1] < size[0] - width[0]:
            cut.append(cut[-1] + rng.uniform(*width))
        cut = (np.array(cut[:-1] + [size[0]]) * px).astype(int) if size[0] - cut[-1] < width[0] else np.r_[(np.array(cut) * px).astype(int), w]
        o = int(rng.integers(w))
        for a, b in zip(cut[:-1], cut[1:]):
            x = (np.arange(a, b) + o) % w
            up, t, hue = rng.random(), rng.normal(1, vary), rng.normal(0, vary * .12)
            e = np.minimum(np.arange(b - a) + .5, b - a - np.arange(b - a) - .5)[None]
            slit = np.clip(1.6 - e / 1.2, 0, 1)
            oy, ox = np.ix_(np.arange(y0, y1), x)
            shadow = np.clip((.10 - v) / .10, 0, 1) * (.7 + .3 * up)
            l = t * (1 + .13 * s[oy, ox] + .05 * m[oy, ox] + .035 * big[oy, ox]) * (1 - .45 * shadow) * (1 - .55 * slit)
            c[oy, ox] = shade(color, l) * (1 + hue, 1, 1 - hue)
            H[oy, ox] = lift * (.35 + .65 * v) * (.75 + .5 * up) - .003 * slit + .0004 * s[oy, ox]
    return dict(color=c, n=normal(H, size, .8), r=np.full(shape, rough, 'f4'))


def rug(shape, size, color='#d9d2c4', line='#6d6a66', pattern='diamonds', n=4, rough=1., seed=13, pile=.0045, width=.12):
    """woven or knotted rug with a line pattern: diamonds, stripes, grid, plain"""
    h, w = shape
    y, x = np.mgrid[0:h, 0:w]
    u, v = (x + .5) / w * n, (y + .5) / h * n * round(size[1] / size[0] * 4) / 4
    wob = noise(shape, w / 60, seed) * .03
    if pattern == 'diamonds':
        a = np.minimum(np.abs((u + v + wob) % 1 - .5), np.abs((u - v + wob) % 1 - .5)) * 2
    elif pattern == 'grid':
        a = np.minimum(np.abs((u + wob) % 1 - .5), np.abs((v + wob) % 1 - .5)) * 2
    elif pattern == 'stripes':
        a = np.abs((v * 2 + wob) % 1 - .5) * 2
    else:
        a = np.ones(shape)
    m = np.clip((width - a) / .05 + .5, 0, 1) * (1 - .25 * np.clip(noise(shape, 3, seed + 1), 0, 1))
    k, d, _ = cells(shape, int(size[0] * size[1] / pile**2), seed + 2, 1.)
    e = np.clip(d / (.25 * pile / size[0] * w), 0, 1)
    t = 1 + np.random.default_rng(seed).normal(0, .07, k.max() + 1)[k]
    c = (rgb(color) * (1 - m[..., None]) + rgb(line) * m[..., None]) * (t * (.70 + .30 * e) * (1 + .03 * noise(shape, w / 8, seed + 4)))[..., None]
    return dict(color=c, n=normal(.0011 * np.sqrt(e), size), r=np.full(shape, rough, 'f4'))


def bark(shape, size, color='#6d5c4c', rough=.95, seed=14):
    """furrowed bark, stem along v"""
    px = shape[1] / size[0]
    n = noise(shape, (.09 * px, .012 * px), seed) + .6 * noise(shape, (.04 * px, .006 * px), seed + 1)
    f = np.clip(np.abs(n) * 1.6, 0, 1)
    s = noise(shape, 1.2, seed + 2)
    c = shade(color, (.45 + .62 * f) * (1 + .07 * s + .06 * noise(shape, .1 * px, seed + 3)))
    return dict(color=c, n=normal(.006 * np.sqrt(f) + .0003 * s, size, .8), r=np.full(shape, rough, 'f4'))


def leaves(shape, size, color='#5b7a3a', count=46, length=.16, width=.42, vary=.16, seed=15, stem='#6a5a3e', style='twig', tip='#8fa65a', bloom=None, blooms=0):
    """cut-out sheet (with alpha) of a twig with leaves, a fan of grass ('grass') or flowers (bloom colour, number).
    length, width: leaf length as share of the picture, width as share of the length. The foot is at the bottom middle"""
    h, w = shape
    S = 2
    W, H = w * S, h * S
    rng = np.random.default_rng(seed)
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    D = ImageDraw.Draw(im)
    col = lambda c, l: tuple(int(v) for v in np.clip(c * l * 255, 0, 255)) + (255,)
    C, Tp = rgb(color), rgb(tip)

    def leaf(x, y, a, L, wd, l, m):
        t = np.linspace(0, 1, 13)
        half = wd * L / 2 * np.sin(np.pi * t**.8)**.85 * (1 - .25 * t)
        bend = rng.normal(0, .25)
        ax = a + bend * t
        cx, cy = x + np.r_[0, np.cumsum(np.cos(ax[1:]))] * L / 12, y - np.r_[0, np.cumsum(np.sin(ax[1:]))] * L / 12
        nx, ny = np.sin(ax), np.cos(ax)
        c = C * (1 - m) + Tp * m
        c = c * (1 + rng.normal(0, .06, 3))
        up = [*zip(cx + nx * half, cy + ny * half)]
        dn = [*zip(cx - nx * half, cy - ny * half)]
        mid = [*zip(cx, cy)]
        D.polygon(up + mid[::-1], fill=col(c, l * 1.08))
        D.polygon(dn + mid[::-1], fill=col(c, l * .88))
        if L > 40:
            D.line(mid, fill=col(c, l * 1.35), width=max(1, int(L / 45)))
            for q in range(3, 11, 2):
                for up_ in (up, dn):
                    D.line([mid[q - 1], (np.array(up_[q]) * .85 + np.array(mid[q]) * .15).tolist() and tuple(np.array(up_[min(q + 1, 12)]) * .8 + np.array(mid[min(q + 1, 12)]) * .2)], fill=col(c, l * .80), width=max(1, int(L / 90)))
    if style == 'grass':
        order = rng.permutation(count)
        for i in range(count):
            a = np.pi / 2 + rng.normal(0, .30)
            x0, L, bend = W / 2 + rng.normal(0, W * .035), H * rng.uniform(.55, 1.0), rng.normal(0, .55) + (a - np.pi / 2) * 1.2
            t = np.linspace(0, 1, 16)
            ax = a + bend * t**1.7
            cx, cy = x0 + np.r_[0, np.cumsum(np.cos(ax[1:]))] * L / 15, H - np.r_[0, np.cumsum(np.sin(ax[1:]))] * L / 15
            half = width * W * .02 * (1 - t)**.6
            l, m = rng.uniform(.62, 1.12), np.clip(rng.normal(.25, .25), 0, 1)
            c = C * (1 - m) + Tp * m
            for q in range(15):
                k = l * (.72 + .38 * t[q])
                D.polygon([(cx[q] - half[q], cy[q]), (cx[q] + half[q], cy[q]), (cx[q + 1] + half[q + 1], cy[q + 1]), (cx[q + 1] - half[q + 1], cy[q + 1])], fill=col(c, k))
    else:
        lines = [((W / 2, H), (W / 2 + rng.normal(0, .04) * W, H * .10))]
        for i in range(7):
            y = .9 - .105 * i
            s = -1 if i % 2 else 1
            a = (W / 2, H * y)
            lines.append((a, (W / 2 + s * W * rng.uniform(.26, .42) * (1 - .35 * i / 7), H * (y - rng.uniform(.14, .30)))))
        for k, (a, b) in enumerate(lines):
            D.line([a, b], fill=col(rgb(stem), .9), width=int(W / (130 if k else 80)))
        for i in range(count):
            (ax, ay), (bx, by) = lines[0 if i < count // 6 else rng.integers(len(lines))]
            t = rng.uniform(.12, 1.)
            d = np.arctan2(-(by - ay), bx - ax)
            leaf(ax + (bx - ax) * t, ay + (by - ay) * t, d + (-1)**i * rng.uniform(.35, 1.25) * (t < .93), H * length * rng.uniform(.7, 1.15), width,
                 (.62 + .46 * i / count) * rng.normal(1, vary * .5), np.clip(t - .55 + rng.normal(0, .12), 0, .7))
        for i in range(blooms):
            (ax, ay), (bx, by) = lines[rng.integers(1, len(lines))] if i else lines[0]
            t, r = rng.uniform(.8, 1.02), W * rng.uniform(.030, .046)
            x, y = ax + (bx - ax) * t, ay + (by - ay) * t
            B = rgb(bloom)
            for ring, rr, l in ((8, 1., .78), (7, .72, .95), (5, .42, 1.1)):
                for q in range(ring):
                    a = 2 * np.pi * (q + .5 * (ring % 2)) / ring + rng.normal(0, .1)
                    cx, cy, s = x + r * rr * .62 * np.cos(a), y + r * rr * .62 * np.sin(a), r * rr * .52
                    D.ellipse([cx - s, cy - s, cx + s, cy + s], fill=col(B, l * rng.normal(1, .06)))
    a = np.asarray(im.resize((w, h), Image.LANCZOS), 'f4') / 255
    al = a[..., 3]
    i = distance_transform_edt(al < .6, return_distances=False, return_indices=True)      # colour runs on behind the outline
    c = a[..., :3] / np.maximum(al, .05)[..., None]
    return dict(color=np.dstack([np.clip(c, 0, 1)[i[0], i[1]], al]))


def picture(shape, size, colors=('#e8dccb', '#c98f5f', '#5d7a78', '#2f3b46', '#efe8dc'), seed=16, style='shapes'):
    """a picture for the wall or a screen. style: shapes (cut paper) | hills (landscape)"""
    h, w = shape
    P = [rgb(c) for c in colors]
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w].astype('f4')
    v, u = y / h, x / w
    if style == 'hills':
        c = P[0] * (1 - v[..., None]) + P[-1] * v[..., None]
        s = np.clip(1.5 - np.hypot((u - .68) * w / h, v - .30) / .075, 0, 1)
        c = c * (1 - s[..., None]) + np.array([1, .93, .75]) * s[..., None]
        n = 7
        for i in range(n):
            t = i / (n - 1)
            f = rng.uniform(.6, 1.5, 4) * (1 + t)
            q = rng.uniform(0, 6.28, 4)
            ridge = .42 + .50 * t + (.07 - .02 * t) * (np.sin(u * 6.28 * f[0] + q[0]) + .5 * np.sin(u * 14 * f[1] + q[1]) + .25 * np.sin(u * 33 * f[2] + q[2]) + .1 * np.sin(u * 80 * f[3] + q[3]))
            m = np.clip((v - ridge) * h / 1.5, 0, 1)[..., None]
            j = P[1] * (1 - t)**1.4 * .55 + P[2] * (1 - abs(2 * t - 1)) * .9 + P[3] * t
            j = j * .65 + P[0] * .35 * (1 - t)
            mist = np.clip((v - ridge) / .22, 0, 1)[..., None]
            c = c * (1 - m) + (j * (1 - .22 * mist) + P[0] * .22 * mist * (1 - t)) * m
    else:
        c = np.ones((h, w, 3), 'f4') * P[0]
        for i in range(7):
            cx, cy, r, a = rng.uniform(.2, .8), rng.uniform(.2, .8), rng.uniform(.12, .30), rng.uniform(0, 3.14)
            dx, dy = (u - cx) * w / h, v - cy
            p, q = dx * np.cos(a) + dy * np.sin(a), -dx * np.sin(a) + dy * np.cos(a)
            d = [np.hypot(p, q * rng.uniform(1, 1.8)) - r, np.maximum(np.hypot(p, q) - r, -q), np.maximum(np.abs(p) - r * .35, np.abs(q) - r * 1.2)][i % 3]
            m = np.clip(.5 - d * h / 1.5, 0, 1)[..., None]
            c = c * (1 - m) + P[1 + i % (len(P) - 1)] * m
    return dict(color=c * (1 + .012 * noise(shape, 1.2, seed))[..., None])


KINDS = dict(wood=wood, wood_boards=wood_boards, painted_wood=painted_wood, plaster=plaster, tiles=tiles, paving=paving, gravel=gravel, grass=grass,
             fabric=fabric, leather=leather, brushed_metal=brushed_metal, concrete=concrete, shingles=shingles, rug=rug, bark=bark, leaves=leaves, picture=picture)
