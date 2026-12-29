"""Cleaning of raw light maps, chart by chart. Plain numpy, because Blender runs parts of it too."""
import numpy as np


def labels(charts, atlas, h, size=4096):
    """number of the chart (row + 1) of every texel; and its kind: 0 wide, 1 narrow along x, 2 narrow along y"""
    lab, kind = np.zeros((h, size), 'i4'), np.zeros((h, size), 'u1')
    for n, (a, x, y, w, k) in enumerate(charts[:, :5]):
        if a == atlas:
            lab[y:y + k, x:x + w] = n + 1
            kind[y:y + k, x:x + w] = 0 if min(w, k) >= 16 else 1 if w >= k else 2
    return lab, kind


def shift(a, dy, dx):
    return np.roll(a, (dy, dx), (0, 1))


def boxmean(v, lab, ok, r=1, own=True):
    """mean of the good neighbours inside the same chart, and their number"""
    s, w = np.zeros_like(v), np.zeros(v.shape[:2], 'f4')
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if own or dy or dx:
                m = (shift(lab, dy, dx) == lab) & shift(ok, dy, dx)
                s += shift(v, dy, dx) * m[..., None]
                w += m
    return s / np.maximum(w, 1)[..., None], w


def repair(px, lab, hidden, owner=None, reach=6.):
    """before the denoiser: single bright dots are limited, texels hidden in other bodies take the softened light of open
    ones near them (repeating the nearest texel would draw its noise out into streaks), then the mean of their chart, and
    charts hidden altogether (edge of a closed door) the mean of their object. owner: object number of every chart"""
    ok = (lab > 0) & ~hidden
    mean, w = boxmean(px, lab, ok, 2, False)
    l, top = px.sum(-1), mean.sum(-1) * 4 + 1e-6
    v = px * np.where(ok & (w > 5) & (l > top), top / np.maximum(l, 1e-9), 1)[..., None]
    rest = (lab > 0) & ~ok
    if rest.any():
        mean, n = means(v, lab, ok)
        if owner is not None:
            own = np.r_[0, owner + 1][:len(n)]
            whole = np.stack([np.bincount(own, mean[:, i] * n, own.max() + 1) for i in range(3)], 1) / np.maximum(np.bincount(own, n, own.max() + 1), 1)[:, None]
            mean = np.where(n[:, None] > 0, mean, .7 * whole[own])
        # soft fill: weighted blur of the open texels inside the chart, far away it runs into the mean
        q = np.concatenate([v * ok[..., None], ok[..., None]], -1).astype('f4')
        for ax in (0, 1):
            q = blur(q, lab, ax, reach)
        v[rest] = ((q[..., :3] + .01 * mean[lab]) / (q[..., 3:] + .01))[rest]
    return v


def blur(q, lab, axis, s):
    """plain sum of neighbours in the same chart, weighted by a bell of width s"""
    o = np.zeros_like(q)
    for k in range(-int(s * 2.3), int(s * 2.3) + 1):
        o += np.roll(q, k, axis) * ((np.roll(lab, k, axis) == lab) * np.float32(np.exp(-.5 * (k / s)**2)))[..., None]
    return o / (s * 2.507)


def means(v, lab, ok):
    """mean of the good texels of every chart, and their number"""
    n = np.bincount(lab[ok], minlength=lab.max() + 1).astype(float)
    return np.stack([np.bincount(lab[ok], v[..., i][ok], len(n)) for i in range(3)], 1) / np.maximum(n, 1)[:, None], n


def narrow(raw, lab, kind, s=5.):
    """Strips under 16 texels (trim, frames, edges) without the denoiser: it takes what lies beside them in the atlas for a
    part of the same picture and smears light and dark along them. A long soft blur inside the strip does better"""
    ok = kind > 0
    v = raw
    for k in (1, 2):
        m = kind == k
        if m.any():
            g = along(along(raw, lab, m, 2 - k, s * .6), lab, m, k - 1, 1.)
            g = np.log(np.maximum(g.sum(-1), 0) + 1e-4)
            q = along(along(raw, lab, m, 2 - k, s, (g, .35)), lab, m, k - 1, 1., (g, .5))
            v = np.where(m[..., None], q, v)
    return v, ok


def gutter(v, lab, n=2):
    """repeat the edge of every chart in the guard band round it"""
    ok = lab > 0
    for _ in range(n):
        s, done = np.zeros_like(v), np.zeros(ok.shape, bool)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            m = shift(ok, dy, dx) & ~ok & ~done
            s[m] = shift(v, dy, dx)[m]
            done |= m
        v[done] = s[done]
        ok = ok | done
    return v


def along(v, lab, ok, axis, s, edge=None):
    """gaussian blur along one axis that never leaves its chart; edge = (brightness, tolerance) keeps shadow edges"""
    o, w = np.zeros_like(v), np.zeros(v.shape[:2], 'f4')
    for k in range(-int(np.ceil(s * 2.3)), int(np.ceil(s * 2.3)) + 1):
        g = np.where((np.roll(lab, k, axis) == lab) & np.roll(ok, k, axis), np.float32(np.exp(-.5 * (k / s)**2)), 0)
        if edge is not None:
            g = g * np.exp(-((np.roll(edge[0], k, axis) - edge[0]) / edge[1])**2)
        o += np.roll(v, k, axis) * g[..., None]
        w += g
    return np.where(w[..., None] > 1e-6, o / np.maximum(w, 1e-6)[..., None], v)


def halve(v, lab):
    """half the size, chart by chart: a new texel averages only texels of ONE chart, so neither black gaps nor the light of
    a neighbour bleed in. Returns the picture and its chart numbers"""
    from scipy.ndimage import distance_transform_edt
    i = distance_transform_edt(lab == 0, return_distances=False, return_indices=True)
    e, f = lab[i[0], i[1]], v[i[0], i[1]]
    H, W = lab.shape
    q = lambda a: np.stack([a[0:H:2, 0:W:2], a[0:H:2, 1:W:2], a[1:H:2, 0:W:2], a[1:H:2, 1:W:2]])
    L, F, own = q(e), q(f), q((lab > 0).astype('f4'))
    c = np.stack([((L == L[k]) * (.01 + own)).sum(0) for k in range(4)])
    T = np.take_along_axis(L, c.argmax(0)[None], 0)
    w = (L == T) * (.001 + own)
    return (F * w[..., None]).sum(0) / w.sum(0)[..., None], T[0]
