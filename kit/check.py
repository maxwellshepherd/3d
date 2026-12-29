"""Looks for mistakes. Every finding names the kind of mistake, the object and the place (metres, x east, y north, z up)."""
import time
from collections import namedtuple
import numpy as np
import shapely
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from shapely.geometry import Polygon
from . import faces, layout, rooms
from .faces import STATES, hidden_part
from .geo import MATS, see_through
from .rays import FAR, Tracer, sample, sphere

Finding = namedtuple('Finding', 'kind object place text')
at = lambda p: tuple(round(float(v), 2) for v in p)


class View:
    """all triangles of one state with their owners"""

    def __init__(s, model, state, solid=False, dyn=True):
        s.o = [o for o in model.objects if o.state in ('common', state) and not hidden_part(o) and (dyn or not o.dyn)]
        T, own, mat = [], [], []
        for i, o in enumerate(s.o):
            for c in o.ch:
                if len(c.F) and not (solid and see_through(c.m)):
                    T.append(c.tri)
                    own.append(np.full(len(c.F), i))
                    mat.append(np.full(len(c.F), MATS[c.m]['ds'] or MATS[c.m]['glass']))
        s.T = np.concatenate(T) if T else np.zeros((0, 3, 3))
        s.own = np.concatenate(own) if own else np.zeros(0, int)
        s.two = np.concatenate(mat).astype(bool) if mat else np.zeros(0, bool)
        s.tr = Tracer(s.T)


def numbers(s, state):
    """NaN, empty or gigantic"""
    for o in s.objects:
        if o.state in ('common', state):
            for c in o.ch:
                bad = ~np.isfinite(np.c_[c.V, c.N, c.U, c.L]).all(1)
                if bad.any():
                    p = np.nan_to_num(c.V[bad][0])
                    yield Finding('nan', o.name, at(p), f'{int(bad.sum())} corners of material {c.m} have no valid numbers')
                if np.abs(np.nan_to_num(c.V)).max(initial=0) > 2e4:
                    yield Finding('size', o.name, at(np.nan_to_num(c.V).max(0)), 'more than 20 km away')
        if not o.ch:
            yield Finding('empty', o.name, (0, 0, 0), 'has no surface')


def inward(s, state):
    """faces that look into their own body: invisible in the browser"""
    L = [o for o in s.objects if o.state in ('common', state) and not hidden_part(o)]
    for o, p in faces.inside_out(L):
        yield Finding('inward', o.name, at(p), 'a closed body is turned inside out')
    for o, c, t, p in faces.inward(L):
        yield Finding('inward', o.name, at(p), f'{int(t.sum())} faces ({c.m}) show their front to the inside')


def flicker(s, state):
    """two faces in one plane"""
    L = [o for o in s.objects if o.state in ('common', state) and not hidden_part(o)]
    T, R, keys = faces.pieces(L)
    seen = {}
    for (x, y), a in faces.overlaps(T, R).items():
        A, B = L[keys[R[x]][0]], L[keys[R[y]][0]]
        if A.dyn and B.dyn and A is not B:
            continue
        k = tuple(sorted((A.name, B.name)))
        q = seen.setdefault(k, [0, T[x].mean(0)])
        q[0] += a
    for (a, b), (area, p) in seen.items():
        yield Finding('coplanar', a, at(p), f'{area * 1e4:.0f} cm2 in one plane with {b}' if a != b else f'{area * 1e4:.0f} cm2 of its own faces overlap in one plane')


def floating(s, state, gap=.008):
    """parts that touch nothing that stands on the ground"""
    V = View(s, state)
    if not len(V.T):
        return
    # bodies: triangles that share corners
    key = np.unique(np.round(V.T.reshape(-1, 3), 4), axis=0, return_inverse=True)[1].ravel()
    key = key.reshape(-1, 3)
    n = key.max() + 1
    lab = connected_components(coo_matrix((np.ones(len(key) * 2), (np.r_[key[:, 0], key[:, 1]], np.r_[key[:, 1], key[:, 2]])), shape=(n, n)), directed=False)[1][key[:, 0]]
    lab = np.unique(np.c_[lab, V.own], axis=0, return_inverse=True)[1].ravel()
    k = lab.max() + 1
    P, i = sample(V.T, .06, most=40)
    # short rays all round, and rays along the edges (parts that stick in each other)
    d = np.vstack([sphere(14), np.eye(3), -np.eye(3)])
    O, D, W, R = np.repeat(P, len(d), 0), np.tile(d, (len(P), 1)), np.full(len(P) * len(d), gap), np.repeat(lab[i], len(d))
    E = np.concatenate([V.T[:, [a, b]] for a, b in ((0, 1), (1, 2), (2, 0))])
    v = E[:, 1] - E[:, 0]
    l = np.linalg.norm(v, axis=1)
    ok = l > 1e-5
    O, D = np.vstack([O, E[ok, 0]]), np.vstack([D, v[ok] / l[ok, None]])
    W, R = np.r_[W, l[ok] + gap], np.r_[R, np.tile(lab, 3)[ok]]
    A, B = [], []
    for _ in range(6):                                              # go on behind every face: a rod may pierce several bodies
        j, t = V.tr.hit(O - D * 1e-5, D)
        m = (j >= 0) & (t <= W)
        o = m & (lab[np.maximum(j, 0)] != R)
        A.append(R[o])
        B.append(lab[j[o]])
        q = m
        O, D, W, R = O[q] + D[q] * (t[q, None] + 2e-5), D[q], W[q] - t[q], R[q]
        if not len(O):
            break
    A, B = np.concatenate(A), np.concatenate(B)
    comp = connected_components(coo_matrix((np.ones(len(A)), (A, B)), shape=(k, k)), directed=False)[1]
    own = np.zeros(k, int)
    own[lab] = V.own
    ground = {c for b, c in enumerate(comp) if V.o[own[b]].cat == 'ground'}
    if not ground:                                                  # a model without ground: the largest group counts
        ground = {np.bincount(comp[lab]).argmax()}
    for c in np.unique(comp):
        if c in ground:
            continue
        b = np.flatnonzero(comp == c)
        L = sorted({V.o[own[q]].name for q in b})
        if any(V.o[own[q]].touch or V.o[own[q]].cat in ('plant', 'water') for q in b):
            continue
        t = np.isin(lab, b)
        yield Finding('floating', L[0], at(V.T[t].reshape(-1, 3).mean(0)), f'{int(t.sum())} faces touch nothing' + (f' (together with {", ".join(L[1:4])})' if len(L) > 1 else ''))


def light_map(s, state):
    """texels used twice, and surfaces much finer or coarser than their class"""
    for a, A in enumerate(s.atlases):
        I, K = [], []
        for i, o in enumerate(s.lit):
            if o.state not in ('common', state) or not (o.at == a).any():
                continue
            for c in o.ch:
                if layout.UNLIT(c.m) or not len(c.F):
                    continue
                l, w = layout.luv(o, c)
                F = c.F[w[c.F[:, 0]] == a]
                if len(F):
                    _, x, y, _, _ = layout.raster(l[F], eps=-.03)
                    I.append(y * layout.SIZE + x)
                    K.append(np.full(len(x), i))
        if not I:
            continue
        I, K = np.concatenate(I), np.concatenate(K)
        o = np.argsort(I, kind='stable')
        I, K = I[o], K[o]
        d = np.flatnonzero(I[1:] == I[:-1])
        n = np.bincount(K[d], minlength=len(s.lit)) if len(d) else np.zeros(0, int)
        for i in np.flatnonzero(n > 6):
            o = s.lit[i]
            if o.key in s.borrowed:
                continue
            j = d[K[d] == i]
            others = {s.lit[q].name for q in K[j + 1]} - {o.name}
            yield Finding('light map', o.name, at(o.corners().mean(0)), f'{n[i]} texels of atlas {a} are used twice' + (f', also by {", ".join(sorted(others)[:3])}' if others else ''))
    for o in s.lit:
        if o.state not in ('common', state):
            continue
        for c in o.ch:
            if layout.UNLIT(c.m) or not len(c.F):
                continue
            T, l = c.tri, c.L[c.F]
            w = np.linalg.norm(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), axis=1) / 2
            e, f = l[:, 1] - l[:, 0], l[:, 2] - l[:, 0]
            q = np.abs(e[:, 0] * f[:, 1] - e[:, 1] * f[:, 0]) / 2
            r = np.sqrt(q / np.maximum(w, 1e-12))
            bad = (w > 1e-5) & ((r < .45) | (r > 2.2))
            if w[bad].sum() > max(.05, .1 * w.sum()):
                yield Finding('texel density', o.name, at(T[bad].reshape(-1, 3).mean(0)), f'{w[bad].sum():.2f} m2 of {c.m} have {np.median(r[bad]):.2f} times the usual light-map density')


def stretched(s, state):
    """pictures pulled out of shape"""
    for o in s.objects:
        if o.state not in ('common', state):
            continue
        for c in o.ch:
            M = MATS[c.m]
            if not M['tex'] or M['alpha'] == 'MASK' or M['kind'] == 'tv' or M.get('fit') or not len(c.F):
                continue
            from .geo import texture_size
            z = M['size'] or texture_size(M['tex'])
            T, u = c.tri, c.U[c.F] * z
            e, f = T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]
            a, b = u[:, 1] - u[:, 0], u[:, 2] - u[:, 0]
            w = np.linalg.norm(np.cross(e, f), axis=1) / 2
            d = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]
            k = w * 2 / np.maximum(np.abs(d), 1e-12)
            bad = (w > 1e-4) & ((k > 4) | (k < .25))
            if w[bad].sum() > max(.02, .1 * w.sum()):
                yield Finding('texture', o.name, at(T[bad].reshape(-1, 3).mean(0)), f'{w[bad].sum():.2f} m2 of {c.m}: picture {np.median(np.sqrt(k[bad])):.1f} times its true size')


def inside(s, state, depth=.02):
    """things that stand in each other, and plants in walls"""
    V = View(s, state, solid=True)
    if not len(V.T):
        return
    P, i = sample(V.T, .05, most=60)
    P, own = P + V.tr.n[i] * .001, V.own[i]
    d = np.vstack([np.eye(3), -np.eye(3)]) + .013
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    who = np.full((len(P), 6), -1)
    dist = np.zeros((len(P), 6))
    for k in range(6):
        D = np.tile(d[k], (len(P), 1))
        j, t = V.tr.hit(P, D)
        b = V.tr.back(D, j) & ~V.two[np.maximum(j, 0)]
        who[b, k], dist[b, k] = V.own[j[b]], t[b]
        me = (j >= 0) & (V.own[np.maximum(j, 0)] == own)            # a look through the thing itself tells nothing
        who[me, k], dist[me, k] = -2, 9
    first_ = np.where(who == -2, -9, who).max(1)
    in_ = ((who == first_[:, None]) | (who == -2)).all(1) & ((who >= 0).sum(1) >= 3) & (first_ != own) & (dist.min(1) > depth)
    total = np.bincount(own, minlength=len(V.o))
    pairs, first, n = np.unique(np.c_[own[in_], first_[in_]], axis=0, return_index=True, return_counts=True) if in_.any() else ([], [], [])
    for (a, b), f, m in zip(pairs, first, n):
        A, B = V.o[a], V.o[b]
        if A.touch or B.touch or A.cat == 'ground' or B.cat == 'ground' or m < 4 or m / total[a] < .03:
            continue
        yield Finding('inside', A.name, at(P[in_][f]), f'{100 * m / total[a]:.0f} % of its surface lies in {B.name}')
    hard = np.array([o.cat != 'ground' for o in V.o])
    for c in s.cells:
        if c['state'] not in ('common', state) or c['h'] < .3 or c['touch']:
            continue
        h, r = s.height[c['proto']]
        M = c['M']
        a = np.arange(8) * np.pi / 4
        D = np.c_[np.cos(a), np.sin(a), 0 * a]
        for z in (.35, .7):
            O = np.repeat(M[:, :3] + np.c_[0 * M[:, :2], z * h * M[:, 5]], 8, 0)
            j, t = V.tr.hit(O, np.tile(D, (len(M), 1)))
            bad = ((t < .45 * r * np.repeat(M[:, 4], 8)) & (j >= 0) & hard[V.own[np.maximum(j, 0)]]).reshape(-1, 8)
            for q in np.flatnonzero(bad.sum(1) >= 2)[:3]:
                g = V.o[V.own[j.reshape(-1, 8)[q][bad[q]][0]]].name
                yield Finding('inside', 'plant ' + c['proto'], at(M[q, :3]), f'grows into {g}')


def materials(s, state):
    """textures that nobody declared"""
    from . import ktx
    have = ktx.files()
    done = set()
    for o in s.objects + [o for p in s.S.protos.values() for l in p.values() for o in l]:
        for c in o.ch:
            if c.m in done:
                continue
            done.add(c.m)
            M = MATS[c.m]
            for k in ('tex', 'nrm', 'rtex'):
                if M[k] and M[k] not in have:
                    yield Finding('no texture', o.name, at(c.V.mean(0)), f'material {c.m} wants the texture "{M[k]}", which is not declared with tex()')


def doors(s, state):
    """leaf and opening, room to swing, free doorway"""
    from .pack import collider
    V = View(s, state, solid=True)
    C = Tracer(collider(s, state))
    by = {o.name: o for o in s.objects if o.state in ('common', state)}
    for d in s.S.doors:
        if d['object'] not in by:
            continue
        o, q = by[d['object']], s.S.openings[d['opening']]
        p = np.concatenate([o.tris().reshape(-1, 3)] + [by[f].tris().reshape(-1, 3) for f in d['followers'] if f in by])
        c, e = np.array(q['c']), np.array(q['e'])
        x = (p[:, :2] - c) @ e
        w = q['w']
        here = at((*c, q['z0'] + 1))
        if d['type'] == 'hinge':
            z = p[:, 2].reshape(-1, 3)                              # the leaf at knee height, without handles
            body = np.repeat((z.min(1) < q['z0'] + .5) & (z.max(1) > q['z0'] + .5), 3)
            lo, hi = (x[body].min(), x[body].max()) if body.any() else (x.min(), x.max())
            if max(-w / 2 - lo, hi - w / 2) > .004:
                yield Finding('door', o.name, here, f'the leaf is {max(-w / 2 - lo, hi - w / 2) * 100:.1f} cm too wide for its opening')
            if max(lo + w / 2, w / 2 - hi) > .02:
                yield Finding('door', o.name, here, f'gap of {max(lo + w / 2, w / 2 - hi) * 100:.1f} cm beside the leaf')
        if p[:, 2].max() > q['z1'] + .004 or p[:, 2].min() < q['z0'] - .004:
            yield Finding('door', o.name, here, f'the leaf reaches from {p[:, 2].min():.3f} to {p[:, 2].max():.3f}, the opening from {q["z0"]:.3f} to {q["z1"]:.3f}')
        # move it and see whether it hits something
        pts, i = sample(o.tris(solid=True) if len(o.tris(solid=True)) else o.tris(), .12, most=80)
        piv = o.M[0][:3, 3]
        last = pts
        skip = {o.name, *d['followers']}
        hit = {}
        for k in np.linspace(0, 1, 13)[1:]:
            if d['type'] == 'hinge':
                a = np.radians(d['angle'] * k)
                R = np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])
                now = (pts - piv) @ R.T + piv
            else:
                now = pts + np.array(d['slide']) * k
            v = now - last
            l = np.linalg.norm(v, axis=1)
            g = l > 1e-6
            j, t = V.tr.hit(last[g], v[g] / l[g, None])
            for a_, b_, t_, l_ in zip(j, last[g], t, l[g]):
                if a_ >= 0 and t_ < l_ and np.linalg.norm((b_ - piv)[:2]) > .12:
                    m = V.o[V.own[a_]]
                    if m.name not in skip and not (m.name.endswith('_frame') and d['type'] == 'slide'):
                        hit.setdefault(m.name, (b_, k))
            last = now
        for m, (b_, k) in hit.items():
            yield Finding('door', o.name, at(b_), f'hits {m} when it is {100 * k:.0f} % open')
        # doorway free of colliders
        u = np.linspace(-.5, .5, 9) * (w - .3) if d['type'] == 'hinge' else (np.linspace(-.5, .5, 21) * (w - .3))
        n = np.array([*q['n'], 0])
        O = np.array([[*(c + e * a), q['z0'] + z] for a in u for z in (.35, 1., 1.7)]) - n * (q['t'] / 2 + .15)
        _, t = C.hit(O, np.tile(n, (len(O), 1)))
        free = (t > q['t'] + .3).reshape(-1, 3).all(1).mean()
        if free < (.9 if d['type'] == 'hinge' else .2):
            yield Finding('door', o.name, here, f'the doorway stays blocked for visitors ({100 * free:.0f} % free)')


def closed(s, state):
    """looking round in every room: nothing but inner faces may be seen, panes and doors count as closed"""
    if not s.rooms:
        return
    V = View(s, state)
    d = sphere(2600)
    for id, r in s.S.rooms.items():
        P = Polygon(r['poly'])
        c = P.representative_point()
        x, y, _ = r['stand']
        bad = {}
        for px, py in {(x, y), (c.x, c.y)}:
            p = np.array([px, py, r['z'] + 1.45])
            O = np.tile(p, (len(d), 1))
            j, t = V.tr.hit(O, d)
            b = (j < 0) | V.tr.back(d, j) & ~V.two[np.maximum(j, 0)]
            for q in np.flatnonzero(b):
                n = V.o[V.own[j[q]]].name if j[q] >= 0 else 'nothing at all'
                bad.setdefault(n, []).append(p + d[q] * min(t[q], 9.))
        for n, L in bad.items():
            if len(L) >= 2:
                yield Finding('open room', f'room {id}', at(L[0]), f'{len(L)} of {2 * len(d)} looks end at ' + (f'the back of {n}' if n[:7] != 'nothing' else n))


def reachable(s, state, cell=.1, step=.32):
    """can a visitor walk from the first room into all others, doors open?"""
    if not s.rooms:
        return
    from .pack import collider
    C = Tracer(collider(s, state))
    R = s.S.rooms
    pts = np.vstack([r['poly'] for r in R.values()])
    x0, y0 = pts.min(0) - 1.5
    nx, ny = np.ceil((pts.max(0) + 1.5 - (x0, y0)) / cell).astype(int)
    X, Y = np.meshgrid(x0 + (np.arange(nx) + .5) * cell, y0 + (np.arange(ny) + .5) * cell)
    a = np.arange(8) * np.pi / 4
    D = np.c_[np.cos(a), np.sin(a), 0 * a]
    floor = {}
    first = next(iter(R.values()))
    x, y, _ = first['stand']
    start = (int((y - y0) / cell), int((x - x0) / cell))
    level = np.full((ny, nx), np.nan)
    level[start] = first['z']
    front = [start]
    while front:
        new = {}
        for i, j in front:
            for di, dj in ((0, 1), (1, 0), (0, -1), (-1, 0)):
                k = (i + di, j + dj)
                if 0 <= k[0] < ny and 0 <= k[1] < nx and np.isnan(level[k]) and k not in floor:
                    new.setdefault(k, level[i, j])
        if not new:
            break
        K, z = np.array(list(new)), np.array(list(new.values()))
        O = np.c_[X[K[:, 0], K[:, 1]], Y[K[:, 0], K[:, 1]], z + step + .02]
        j, t = C.hit(O, np.tile((0, 0, -1.), (len(O), 1)))
        g = O[:, 2] - t
        ok = (j >= 0) & (g > z - .8)
        for h in (.4, .95, 1.5):
            _, t = C.hit(np.repeat(np.c_[O[:, :2], g + h], 8, 0), np.tile(D, (len(O), 1)))
            ok &= (t.reshape(-1, 8) > .2).all(1)
        front = []
        for k, m, h in zip(map(tuple, K), ok, g):
            floor[k] = m
            if m:
                level[k] = h
                front.append(k)
    been = ~np.isnan(level)
    for id, r in R.items():
        if r['kind'] in ('void', 'closet'):
            continue
        m = shapely.contains_xy(Polygon(r['poly']), X, Y)
        if (been & m & (np.abs(np.nan_to_num(level, nan=1e9) - r['z']) < .3)).sum() * cell**2 < .15:
            yield Finding('not reachable', f'room {id}', at((*r['stand'][:2], r['z'])), 'no way for a visitor from the first room')
    for id, v in s.S.views.items():
        if v['state'] in (None, state):
            j, t = C.hit([np.add(v['pos'], (0, 0, 1.4))], [(0, 0, -1.)])
            if j[0] < 0 or abs(t[0] - 1.4) > .35:
                yield Finding('view', id, at(v['pos']), f'no floor at the height of this viewpoint (it lies {t[0] - 1.4:.2f} m lower)' if t[0] < FAR else 'nothing below this viewpoint')
    for id, r in R.items():
        if r['spawn'] and not rooms.standing(C, *r['spawn'][:2], r['z'], .2):
            yield Finding('spawn', f'room {id}', at((*r['spawn'][:2], r['z'])), 'something stands where the visitor arrives')


def arrival(s, state):
    """places where a visitor arrives (rooms and viewpoints): not where a door swings"""
    S = s.S
    P = [(f'room {k}', r['spawn'], r['floor']) for k, r in S.rooms.items() if r['spawn']]
    for k, v in S.views.items():
        r = next((r for r in S.rooms.values() if abs(r['z'] - v['pos'][2]) < .3 and shapely.contains_xy(Polygon(r['poly']), *v['pos'][:2])), None)
        if r and v['state'] in (None, state):
            P.append((f'view {k}', v['pos'], r['floor']))
    for name, p, f in P:
        for d, (area, _, _) in zip([d for d in S.doors], rooms.swept(S, s.objects)):
            if f in [S.rooms[r]['floor'] for r in d['rooms'] if r in S.rooms] and not area.is_empty and area.distance(shapely.Point(p[:2])) < .35:
                yield Finding('arrival', name, at((*p[:2], 0)), f"the door {d['object']} opens into the visitor's face")


def holes(s, state):
    """gaps in the ground near the house: looking straight down one sees through the world"""
    if not s.S.opt['near']:
        return
    x0, y0, x1, y1 = s.S.opt['near']
    x, y = np.meshgrid(np.arange(x0, x1, .05) + .0123, np.arange(y0, y1, .05) + .0177)
    O = np.c_[x.ravel(), y.ravel(), np.full(x.size, 60.)]
    j, _ = View(s, state).tr.hit(O, np.tile((0, 0, -1.), (len(O), 1)))
    m = (j < 0).reshape(x.shape)
    if m.mean() > .3:                                                 # a model without ground
        return
    from scipy.ndimage import label
    lab, n = label(m, np.ones((3, 3)))
    size = np.bincount(lab.ravel())
    for i in np.argsort(-size[1:])[:12] + 1 if n else []:
        if size[i] > 2:
            k = np.argwhere(lab == i)
            r, c = k[len(k) // 2]
            yield Finding('hole', 'ground', at((x[r, c], y[r, c], 0)), f'nothing below here ({size[i] * .0025:.2f} m2): the sky shows through')


def lamps(s, state):
    """lights buried in a solid body"""
    V = View(s, state, solid=True)
    d = sphere(80)
    for l in s.S.lights:
        if l['state'] in ('common', state):
            _, t = V.tr.hit(np.tile(l['pos'], (80, 1)) + d * l['size'], d)
            if (t < .35).mean() > .9:
                yield Finding('lamp', f"light {l['room'] or 'outdoors'}", at(l['pos']), 'is shut in, its light goes nowhere')


CHECKS = [numbers, materials, inward, flicker, floating, light_map, stretched, inside, doors, closed, reachable, arrival, holes, lamps]


def run(s, only=None):
    """all findings of a prepared model"""
    out, seen = [], set()
    for c in CHECKS:
        if only and c.__name__ not in only:
            continue
        t = time.time()
        for st in s.states:
            for f in c(s, st):
                k = f.kind, f.object, f.text[-30:]
                if k not in seen:
                    seen.add(k)
                    out.append(f)
        s.say(f'  {c.__name__} {time.time() - t:.1f} s')
        if c is numbers and any(f.kind == 'nan' for f in out):
            break                                                   # nothing else can work
    return out


def report(s):
    L = run(s)
    for f in L:
        print(f'{f.kind:14} {f.object:28} {str(f.place):26} {f.text}')
    print(f'{len(L)} findings' if L else 'checks: nothing found', flush=True)
    return len(L)


def after_bake(s):
    """objects that came out black although they can be seen; strips (trim, frames) with dark and light smears along them"""
    import os
    from . import lightfix, lightmap
    n = 0
    for a, st in lightmap.passes(s):
        f = next((s.work + f'bake_{q}/{a}_{st}_' for q in ('final', 'draft') if os.path.exists(s.work + f'bake_{q}/{a}_{st}_sky.npy')), None)
        if not f:
            continue
        v = sum(np.load(f + l + '.npy').astype('f4').mean(-1) for l in lightmap.LAYERS)
        lab, kind = lightfix.labels(s.charts, a, v.shape[0])
        z = np.load(os.path.dirname(f) + '/scene.npz')
        hid = np.unpackbits(z[f'hid{a}_{st}'])[:lab.size].reshape(lab.shape).astype(bool)
        ok = (lab > 0) & ~hid
        own = np.r_[0, s.charts[:, 5]][lab]
        m = np.bincount(own[ok], v[ok], len(s.lit)) / np.maximum(np.bincount(own[ok], minlength=len(s.lit)), 1)
        for i in np.flatnonzero((m < 2e-4) & (np.bincount(own[ok], minlength=len(s.lit)) > 40)):
            print(f'black          {s.lit[i].name:28} {at(s.lit[i].corners().mean(0))} got no light in state {st}')
            n += 1
        # smears: how much the light of the sky jumps from texel to texel along a strip, against its own soft course
        # (sun patches and lamp cones have real edges; what is nearly black, in a crease, cannot be seen: 15 percent of the median is added)
        v = np.load(f + 'sky.npy').astype('f4').mean(-1)
        size = np.bincount(lab[ok], minlength=len(s.charts) + 1)
        g = np.log(v + .15 * np.median(v[ok]) + 1e-6)[..., None]
        jump = np.zeros(lab.shape)
        for k in (1, 2):
            t = ok & (kind == k)
            if t.any():
                jump = np.where(t, np.abs(g - lightfix.along(g, lab, t, 2 - k, 6.))[..., 0], jump)
        q = np.bincount(lab[ok], jump[ok], len(size)) / np.maximum(size, 1)
        bad = np.flatnonzero((q > (.22 if s.atlases[a].get('in') else .45)) & (size > 60))          # outdoors real shadows are sharper
        names, count = np.unique([s.lit[s.charts[i - 1, 5]].name for i in bad], return_counts=True) if len(bad) else ([], [])
        every = np.unique([s.lit[k].name for k in s.charts[np.flatnonzero(size[1:] > 60), 5]], return_counts=True)
        every = dict(zip(*every))                                    # one strip of many is a thing that stands before it; smears are all over an object
        keep = [k for k in range(len(names)) if count[k] > max(1, .15 * every[names[k]])]
        names, count = [names[k] for k in keep], np.array([count[k] for k in keep], int)
        s.say(f'atlas {a} {st}: unrest along strips {np.average(q[size > 60], weights=size[size > 60]):.3f} (above .1: too few samples)' if (size > 60).any() else f'atlas {a} {st}')
        for i in np.argsort(-count)[:8]:
            print(f'smears         {names[i]:28} {count[i]} strips with dark and light spots in state {st}')
            n += 1
    return n
