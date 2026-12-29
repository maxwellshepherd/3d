"""Light of a model: a quick estimate on the processor (draft), and the way from raw baked maps to the files of the viewer."""
import gzip
import json
import os
import shutil
import tempfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
from . import ktx, layout, lightfix
from .geo import MATS, see_through
from .pack import linear, save
from .rays import Tracer, hemisphere, sphere, tangents

RANGE = dict(sky=2.4, sun=1.6, lamp=3.0)          # brightness (W/m2) that white means, outdoors
LAYERS = ('sky', 'sun', 'lamp')
DIR_SCALE = 2.

encode = lambda x: np.where(x <= .0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-9), 1 / 2.4) - .055)
decode = lambda x: np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055)**2.4)


def passes(s):
    """(atlas number, state) of every light map"""
    out = []
    for i, a in enumerate(s.atlases):
        out += [(i, st) for st in (s.states if a['cls'] == 'near' else ('before',) if a['cls'] == 'far' else (a['cls'],))]
    return out


def sun_direction(opt):
    a, e = np.radians(opt['sun'])
    return np.array([np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)])


# ---------------------------------------------------------------- quick estimate
def surroundings(s, state):
    """triangles and mean colours for the rays: objects that are seen at the start, plants as a thin cloud is left out"""
    from .faces import hidden_part
    T, C = [], []
    for o in s.objects:
        if o.state in ('common', state) and not hidden_part(o):
            for c in o.ch:
                if len(c.F) and not see_through(c.m):
                    T.append(c.tri)
                    C.append(np.tile(albedo(s, c.m), (len(c.F), 1)))
    return (np.concatenate(T), np.concatenate(C)) if T else (np.zeros((0, 3, 3)), np.zeros((0, 3)))


def albedo(s, m, memo={}):
    M = MATS[m]
    c = np.array(linear(M['color']))
    f = s.work + f"tex/{M['tex']}.png"
    if M['tex'] and os.path.exists(f):
        k = (f, os.path.getmtime(f))
        if k not in memo:
            a = np.asarray(Image.open(f).convert('RGB').resize((32, 32)), 'f4') / 255
            memo[k] = decode(a).mean((0, 1))
        c = c * memo[k]
    g, k = c.mean(), s.S.opt['bounce_saturation']
    return (g + (c - g) * k) * (.75 if M['metal'] > .5 else 1)


def estimate(s, state, P, N, n=24):
    """irradiance (sky, sun, lamp) at points: one bounce by rays, the rest as an even glow of the room"""
    T, C = surroundings(s, state)
    tr = Tracer(T)
    opt = s.S.opt
    sun, sky_c, sun_c = sun_direction(opt), np.array([.50, .62, .86]), np.array(opt['sun_color']) * opt['sun_power']
    L = [l for l in s.S.lights if l['state'] in ('common', state)]
    d = hemisphere(n)
    out = np.zeros((3, len(P), 3))

    def lamps(p, q):
        e = np.zeros((len(p), 3))
        for l in L:
            v = l['pos'] - p
            r = np.linalg.norm(v, axis=1)
            near = np.flatnonzero(r < 9)
            u = v[near] / np.maximum(r[near], 1e-6)[:, None]
            cos = (u * q[near]).sum(1)
            near, u, cos = near[cos > 0], u[cos > 0], cos[cos > 0]
            if not len(near):
                continue
            _, t = tr.hit(p[near] + q[near] * .004, u)
            w = l['power'] / (4 * np.pi**2 * np.maximum(r[near], .15)**2) * cos * (t > r[near] - l['size'] - .12)
            if l['kind'] != 'point':
                w = w * 4 * np.clip(-(u @ l['dir']), 0, 1)
            e[near] += w[:, None] * np.array(l['color'])
        return e
    for i in range(0, len(P), 60000):
        p, q = P[i:i + 60000], N[i:i + 60000]
        u, v = tangents(q)
        D = (u[:, None] * d[None, :, :1] + v[:, None] * d[None, :, 1:2] + q[:, None] * d[None, :, 2:]).reshape(-1, 3)
        O = np.repeat(p + q * .004, n, 0)
        j, t = tr.hit(O, D)
        hit = j >= 0
        E = np.zeros((3, len(O), 3))
        E[0][~hit] = sky_c * np.where(D[~hit, 2:] > 0, 1, .25)
        E[1][~hit] = np.where(D[~hit, 2:] > 0, 0, .25) * sun_c * sun[2]
        h, dh = O[hit] + D[hit] * t[hit, None], D[hit]
        m = tr.n[j[hit]]
        m = m * np.where((m * dh).sum(1) > 0, -1, 1)[:, None]
        a = C[j[hit]]
        cos = np.clip(m @ sun, 0, 1)
        ls, _ = tr.hit(h + m * .004, np.tile(sun, (len(h), 1)))
        lit = np.where(ls < 0, cos, 0)[:, None]
        up, _ = tr.hit(h + m * .004, np.tile((0, 0, 1.), (len(h), 1)))
        E[0][hit] = a * sky_c * np.where(up < 0, .55, .09)[:, None]
        E[1][hit] = a * (lit * sun_c + .05 * sun_c * sun[2])
        k = np.arange(len(h))[::3]
        g = lamps(h[k], m[k])
        E[2][hit] = a * np.repeat(g, 3, 0)[:len(h)] * 1.4 if L else 0
        for z in range(3):
            out[z, i:i + 60000] = E[z].reshape(len(p), n, 3).mean(1)
        if L:
            out[2, i:i + 60000] += lamps(p, q)
    return out


def draft(s):
    """light within seconds: own coarse layout, one bounce"""
    raw = {}
    for a, st in passes(s):
        h = s.atlases[a]['h']
        L = [o if o.state in ('common', st) else None for o in s.lit]
        I, P, N, _ = layout.texels([o for o in L if o], a, h)
        E = estimate(s, st, P, N)
        lab, _ = lightfix.labels(s.charts, a, h)
        for z, l in enumerate(LAYERS):
            v = np.zeros((h * layout.SIZE, 3), 'f4')
            v[I] = E[z]
            v = v.reshape(h, layout.SIZE, 3)
            ok = np.zeros(h * layout.SIZE, bool)
            ok[I] = True
            v = lightfix.repair(v, lab, ~ok.reshape(h, -1))
            m, _ = lightfix.boxmean(v, lab, lab > 0)
            raw[f'{a}_{st}_{l}'] = lightfix.gutter(np.where(lab[..., None] > 0, m, v), lab)
    probes = {st: estimate(s, st, s.probes, np.tile((0, 0, 1.), (len(s.probes), 1)), 16) for st in s.states}
    f = s.work + 'bake_estimate/'
    shutil.rmtree(f, ignore_errors=True)
    os.makedirs(f)
    for k, v in raw.items():
        np.save(f + k + '.npy', v.astype('f2'))
    for st, v in probes.items():
        for z, l in enumerate(LAYERS):
            np.save(f + f'probe_{st}_{l}.npy', v[z].astype('f4'))
    open(s.work + 'light/from', 'w').write('estimate')
    return raw, {}, probes


# ---------------------------------------------------------------- files
def ranges(s, raw):
    """rooms are far darker than the garden: every room gets its own scale"""
    top = {}
    for n, v in raw.items():
        a, st, l = n.split('_')
        lab, _ = lightfix.labels(s.charts, int(a), v.shape[0])
        own = np.r_[-1, s.charts[:, 5]][lab]
        x = v.max(-1)
        for r in {o.room for o in s.lit if o.room}:
            ids = [i for i, o in enumerate(s.lit) if o.room == r and (o.at == int(a)).any()]
            if ids:
                q = x[np.isin(own, ids)]
                if len(q):
                    top.setdefault(r, {}).setdefault(l, []).append(float(np.percentile(q, 99.7)))
    return {r: {l: round(float(np.clip(1.15 * max(t.get(l, [0])), .02, 3 * RANGE[l])), 4) for l in LAYERS} for r, t in top.items()}


def write(s, raw, direction, probes, quick=False):
    """raw: {atlas_state_layer: brightness}, direction: {atlas_state_dday|dlamp: three factors}, probes: {state: (3 layers, n, 3)}"""
    A, S_ = s.assets + 'lm/', s.work + 'small/lm/'
    for d in (A, S_):
        shutil.rmtree(d, ignore_errors=True)
        os.makedirs(d)
    by = ranges(s, raw)
    rooms = np.array([o.room or '' for o in s.lit] or [''])
    rng = np.random.default_rng(1)

    def one(k):
        n, v = k
        a, st, l = n.split('_')
        h = v.shape[0]
        lab, _ = lightfix.labels(s.charts, int(a), h)
        wide = lightfix.gutter(lab[..., None].astype('f4'), lab)[..., 0].astype(int)      # the guard band is coded like its chart
        R = np.array([by.get(r, RANGE)[l] for r in rooms])
        scale = np.r_[RANGE[l], R[s.charts[:, 5]]][wide][..., None]
        q = np.clip(v / scale, 0, 1)
        q = encode(np.sqrt(q) if l == 'lamp' else q) * 255
        q = q + (np.random.default_rng(1).random(q.shape[:2])[..., None] - .5) * .9       # noise of half a step hides bands
        put = lambda q, f, **k_: (Image.fromarray(np.clip(q + .5, 0, 255).astype('u1')).save(f + '.png', compress_level=1), ktx.light(f + '.png', k_.pop('out'), **k_))
        with tempfile.TemporaryDirectory() as t:
            put(q, t + '/a', out=A + n + '.ktx2', lamp=l == 'lamp', quick=quick)
            put(lightfix.halve(q, lab)[0], t + '/b', out=S_ + n + '.ktx2', quick=quick)
        return n

    def two(k):
        n, v = k
        with tempfile.TemporaryDirectory() as t:
            q = np.clip(v[..., [0, 2, 1]] / DIR_SCALE, 0, 1) * 255          # the viewer counts B against v: swaps the two mirrored directions
            Image.fromarray(np.clip(q + .5, 0, 255).astype('u1')).save(t + '/a.png', compress_level=1)       # half size already: the same file for both
            ktx.light(t + '/a.png', A + n + '.ktx2', quick=quick, linear=True)
            shutil.copy(A + n + '.ktx2', S_ + n + '.ktx2')
        return n
    with ThreadPoolExecutor(4) as ex:
        maps = list(ex.map(one, raw.items())) + list(ex.map(two, direction.items()))
    save(A + 'lm.json', json.dumps(dict(range=RANGE, rangeBy=by, **({'dirScale': DIR_SCALE} if direction else {}), maps=maps), separators=(',', ':')).encode())
    if len(s.probes):
        o = [encode(np.clip(probes[st][z] / RANGE[l], 0, 1)) for st in s.states for z, l in enumerate(LAYERS)]
        save(s.assets + 'ilight.bin.gz', gzip.compress((np.concatenate([q.T.ravel() for q in o]) * 255 + .5).astype('u1').tobytes(), 9, mtime=0))
    room = room_means(s, raw)
    json.dump(room, open(s.work + 'light/rooms.json', 'w'))
    return maps, room


def room_means(s, raw):
    """mean light on floor, walls and ceiling of every room"""
    out = {}
    names = {n.rsplit('_', 1)[0] for n in raw}
    for r in s.rooms:
        ids = [i for i, o in enumerate(s.lit) if o.room == r and o.cat in ('floor', 'structure', 'ceiling')]
        if not ids:
            continue
        got = {l: [np.zeros(3), 0] for l in LAYERS}
        for k in sorted(names):
            a, st = k.split('_')
            if st == 'after' and k.replace('after', 'before') in names:
                continue
            lab, _ = lightfix.labels(s.charts, int(a), raw[k + '_sky'].shape[0])
            m = np.isin(np.r_[-1, s.charts[:, 5]][lab], ids)
            for l in LAYERS:
                got[l][0] += raw[f'{k}_{l}'][m].sum(0)
                got[l][1] += int(m.sum())
        out[r] = {l: [round(float(q), 5) for q in v / max(n, 1)] for l, (v, n) in got.items()}
    return out
