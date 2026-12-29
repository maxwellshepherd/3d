"""Ray casting on the processor. Uses embreex (pip install embreex; or put its folder into KIT_PYLIB); without it a plain
numpy fallback serves small scenes such as the unit tests."""
import os
import sys
import numpy as np

if os.environ.get('KIT_PYLIB'):
    sys.path.insert(0, os.path.expanduser(os.environ['KIT_PYLIB']))
try:
    from embreex import rtcore_scene
    from embreex.mesh_construction import TriangleMesh
    FAST = True
except ImportError:
    FAST = False
FAR = 1e9


class Tracer:
    def __init__(s, T):
        s.T = np.asarray(T, 'f4').reshape(-1, 3, 3)
        n = np.cross(s.T[:, 1] - s.T[:, 0], s.T[:, 2] - s.T[:, 0]).astype('f8')
        s.n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
        if FAST and len(s.T):
            s.scene = rtcore_scene.EmbreeScene()
            TriangleMesh(s.scene, s.T)
        elif not FAST and len(s.T) > 60000:
            raise RuntimeError('this scene needs embreex for the ray checks: pip install embreex (or set KIT_PYLIB)')

    def hit(s, O, D):
        """first hit of every ray: (triangle number or -1, distance)"""
        O, D = np.asarray(O, 'f4').reshape(-1, 3), np.asarray(D, 'f4').reshape(-1, 3)
        if not len(s.T) or not len(O):
            return np.full(len(O), -1), np.full(len(O), FAR)
        if FAST:
            r = s.scene.run(O, D, query='INTERSECT', output=True)
            j = r['primID'].astype(int)
            return j, np.where(j >= 0, r['tfar'], FAR)
        J, B = np.full(len(O), -1), np.full(len(O), FAR)
        a, e1, e2 = (q.astype('f8') for q in (s.T[:, 0], s.T[:, 1] - s.T[:, 0], s.T[:, 2] - s.T[:, 0]))
        step = max(1, 4_000_000 // len(s.T))
        for i in range(0, len(O), step):
            o, d = O[i:i + step, None].astype('f8'), D[i:i + step, None].astype('f8')
            p = np.cross(d, e2)
            det = (e1 * p).sum(-1)
            with np.errstate(all="ignore"):
                v = o - a
                u = (v * p).sum(-1) / det
                q = np.cross(v, e1)
                w = (d * q).sum(-1) / det
                t = (e2 * q).sum(-1) / det
            t = np.where((np.abs(det) > 1e-14) & (u >= 0) & (w >= 0) & (u + w <= 1) & (t > 1e-6), t, FAR)
            k = t.argmin(1)
            b = t[np.arange(len(k)), k]
            J[i:i + step], B[i:i + step] = np.where(b < FAR, k, -1), b
        return J, B

    def back(s, D, j):
        """True where the ray met the back of the surface"""
        return (j >= 0) & ((s.n[np.maximum(j, 0)] * D).sum(1) > .02)


def hemisphere(n, seed=5):
    """n directions round +z, denser towards the middle (cosine)"""
    z = np.random.default_rng(seed).random((n, 2))
    r = np.sqrt(z[:, 0])
    return np.c_[r * np.cos(2 * np.pi * z[:, 1]), r * np.sin(2 * np.pi * z[:, 1]), np.sqrt(1 - z[:, 0])]


def sphere(n):
    """n even directions"""
    k = np.arange(n) + .5
    p, t = np.arccos(1 - 2 * k / n), np.pi * (1 + 5**.5) * k
    return np.c_[np.cos(t) * np.sin(p), np.sin(t) * np.sin(p), np.cos(p)]


def tangents(N):
    a = np.where(np.abs(N[:, 2:]) < .9, [[0, 0, 1.]], [[1., 0, 0]])
    u = np.cross(a, N)
    u /= np.maximum(np.linalg.norm(u, axis=1, keepdims=True), 1e-12)
    return u, np.cross(N, u)


def openness(tr, P, N, n=16, far=6., seed=5, backs=False):
    """share of free space over every point (0 covered .. 1 open); backs: also the share of rays that meet the back of a face"""
    d = hemisphere(n, seed)
    u, v = tangents(N)
    D = (u[:, None] * d[None, :, :1] + v[:, None] * d[None, :, 1:2] + N[:, None] * d[None, :, 2:]).reshape(-1, 3)
    j, t = tr.hit(np.repeat(P + N * .001, n, 0), D)
    free = np.minimum(t, far).reshape(-1, n).mean(1) / far
    return (free, tr.back(D, j).reshape(-1, n).mean(1)) if backs else free


def sample(T, step, seed=0, most=400):
    """points spread over triangles, about one per step x step; returns points and triangle numbers"""
    a = np.linalg.norm(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), axis=1) / 2
    n = np.clip((a / step**2).astype(int), 1, most)
    i = np.repeat(np.arange(len(T)), n)
    r = np.random.default_rng(seed).random((len(i), 2))
    f = r.sum(1) > 1
    r[f] = 1 - r[f]
    return T[i, 0] + (T[i, 1] - T[i, 0]) * r[:, :1] + (T[i, 2] - T[i, 0]) * r[:, 1:], i
