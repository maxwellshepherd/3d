"""Light bake: hands the scene to Blender, job by job, and turns the results into light maps."""
import hashlib
import json
import os
import shlex
import shutil
import subprocess
import time
import numpy as np
from . import layout, lightfix, lightmap, rooms, textures
from .faces import hidden_part
from .geo import MATS
from .ktx import program
from .pack import linear
from .rays import Tracer, tangents

QUALITY = dict(draft=dict(sky=48, sun=48, lamp=96, out=32, probe=64, dir=24),
               final=dict(sky=2048, sun=1536, lamp=1536, out=512, probe=512, dir=256))
VERSION = '3'                            # raise it when the cleaning in lightfix.py changes: raw bakes are kept, only that is done again
SLICE = 240                              # seconds after which Blender hands the graphics card back


def hidden_texels(s, atlas, state, n=7, fine=1):
    """texels that lie inside another body or flush on something: nobody sees them, and their black must not bleed"""
    h = s.atlases[atlas]['h']
    L = [o for o in s.lit if o.state in ('common', state)]
    I, P, N, _ = layout.texels(L, atlas, h // fine, fine)
    T = [o.tris(solid=True) for o in s.objects if o.state in ('common', state) and not hidden_part(o)]
    tr = Tracer(np.concatenate(T))
    a = np.arange(n - 1) * 2 * np.pi / (n - 1)
    d = np.vstack([(0, 0, 1.), np.c_[np.cos(a) * .8, np.sin(a) * .8, np.full(n - 1, .6)]])
    out = np.zeros((h // fine) * (layout.SIZE // fine), bool)
    for i in range(0, len(P), 300000):
        p, q = P[i:i + 300000], N[i:i + 300000]
        u, v = tangents(q)
        D = (u[:, None] * d[None, :, :1] + v[:, None] * d[None, :, 1:2] + q[:, None] * d[None, :, 2:]).reshape(-1, 3)
        j, t = tr.hit(np.repeat(p + q * .0015, n, 0), D)
        out[I[i:i + 300000]] = ((tr.back(D, j) | (t < .006)).reshape(-1, n).mean(1) > .6)
    out = out.reshape(h // fine, -1).repeat(fine, 0).repeat(fine, 1)
    lab, kind = lightfix.labels(s.charts, atlas, h)                  # a texel beside a hidden one is half covered: take it out as well
    more = out.copy()
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        more |= lightfix.shift(out, dy, dx) & (lightfix.shift(lab, dy, dx) == lab) & (kind == 0)
    return more


def export(s, folder, spp):
    """scene.json + scene.npz for blender_bake.py; returns {job: stamp}"""
    Z, J = {}, dict(spp=spp, atlases=s.atlases, meshes=[], protos={}, inst=[], probes=len(s.probes))
    opt = s.S.opt
    groups = {}
    lit = {id(o) for o in s.lit}
    for o in s.objects:
        if hidden_part(o):
            continue
        for c in o.ch:
            M = MATS[c.m]
            if not len(c.F) or M['glass'] or M['kind'] == 'water' or o.cat == 'water':
                continue
            if id(o) in lit and not layout.UNLIT(c.m):
                l, at = layout.luv(o, c)
            else:
                l, at = None, np.full(len(c.V), -1)
            for a in np.unique(at[c.F[:, 0]]):
                u, inv = np.unique(c.F[at[c.F[:, 0]] == a], return_inverse=True)
                groups.setdefault((int(a), o.state), []).append((c.m, c.V[u], c.N[u], c.U[u], inv.reshape(-1, 3), None if l is None else l[u]))
    names = set()

    def put(k, L, h=None):
        mats = sorted({q[0] for q in L})
        names.update(mats)
        n = np.cumsum([0] + [len(q[1]) for q in L])
        for i, q in ((1, 'v'), (2, 'n'), (3, 'u')):
            Z[f'{k}_{q}'] = np.concatenate([g[i] for g in L]).astype('f4')
        Z[k + '_f'] = np.concatenate([g[4] + b for g, b in zip(L, n)]).astype('i4')
        Z[k + '_m'] = np.concatenate([np.full(len(g[4]), mats.index(g[0])) for g in L]).astype('i4')
        if h:
            Z[k + '_l'] = (np.concatenate([g[5] for g in L]) / (layout.SIZE, h)).astype('f4')
        return mats
    for (a, st), L in sorted(groups.items()):
        k = f'm{a}{st}'
        J['meshes'].append(dict(k=k, atlas=a, state=st, mats=put(k, L, s.atlases[a]['h'] if a >= 0 else None)))
    for i, q in enumerate(s.cells):                                 # only plants large enough to matter for the light
        M = q['M'][q['h'] * q['M'][:, 5] > .45]
        if len(M):
            Z[f'i{len(J["inst"])}'] = M[:, :6]
            J['inst'].append(dict(proto=q['proto'], state=q['state']))
            if q['proto'] not in J['protos']:
                p = s.S.protos[q['proto']]
                k = 'p' + str(len(J['protos']))
                J['protos'][q['proto']] = [(k, put(k, [(c.m, c.V, c.N, c.U, c.F, None) for o in p[max(p)] for c in o.ch if len(c.F)]))]
    Z['probe'], Z['charts'] = s.probes, s.charts
    for a, st in lightmap.passes(s):
        Z[f'hid{a}_{st}'] = np.packbits(hidden_texels(s, a, st, fine=1 if s.atlases[a].get('in') else 2))
    J['mats'] = {}
    for m in sorted(names):
        M = MATS[m]
        f = s.work + f"tex/{M['tex']}.png" if M['tex'] else None
        J['mats'][m] = dict(color=[v * (.75 if M['metal'] > .5 else 1) for v in linear(M['color'])], mean=[float(v) for v in lightmap.albedo(s, m)], file=f, alpha=M['alpha'], opacity=M['opacity'])
    J.update(sun=opt['sun'], sun_power=opt['sun_power'], sun_color=opt['sun_color'], sky_power=opt['sky_power'], saturation=opt['bounce_saturation'])
    J['portals'] = [portal(q) for q in s.S.openings if 'EXT' in q['rooms'] and q['kind'] != 'door']
    lamps = [{k: v.tolist() if hasattr(v, 'tolist') else v for k, v in l.items()} for l in s.S.lights]
    # a texture counts by its declaration: another number of pixels changes its mean in the last digits, not the light
    mats = {m: {**v, 'mean': 0, 'file': textures.digest(MATS[m]['tex'], look=True) if MATS[m]['tex'] in textures.SPECS else v['file']} for m, v in J['mats'].items()}
    base = hashlib.md5((json.dumps({**J, 'mats': mats, 'atlases': [(a['cls'], a['h']) for a in s.atlases]}, sort_keys=True)).encode())
    for k in sorted(Z):
        base.update(np.ascontiguousarray(Z[k]).tobytes())
    base = base.hexdigest()
    J['lights'] = lamps
    own = hashlib.md5((base + json.dumps(lamps, sort_keys=True)).encode()).hexdigest()
    J['raw'] = [base[:10], own[:10]]
    base, own = base + VERSION, own + VERSION
    json.dump(J, open(folder + 'scene.json', 'w'))
    np.savez(folder + 'scene.npz', **Z)
    jobs = {}
    for a, st in lightmap.passes(s):
        for l in lightmap.LAYERS + (('dday', 'dlamp') if opt['direction'] and s.atlases[a].get('in') else ()):
            jobs[f'{a}_{st}_{l}'] = own if 'lamp' in l else base
    if len(s.probes):
        for st in s.states:
            for l in lightmap.LAYERS:
                jobs[f'probe_{st}_{l}'] = own if l == 'lamp' else base
    return jobs


def portal(q):
    """rectangle in a window whose back (-z of the lamp) looks into the room"""
    n = np.array([*q['n'], 0.])                                      # out of the room
    x, y = np.array([*q['e'], 0.]), np.array([0, 0, 1.])
    if np.cross(x, y) @ n < 0:
        x = -x
    c = np.array([*q['c'], (q['z0'] + q['z1']) / 2])
    return dict(pos=c.tolist(), x=x.tolist(), y=y.tolist(), z=n.tolist(), w=q['w'], h=q['z1'] - q['z0'], state=q['state'])


def run(s, quality='final', only=None):
    """bake what is new; every finished job is kept, so an interrupted bake goes on where it stopped"""
    folder = s.work + f'bake_{quality}/'
    os.makedirs(folder, exist_ok=True)
    t = time.time()
    jobs = export(s, folder, QUALITY[quality])
    s.say(f'{len(jobs)} bakes ({quality}), scene handed over in {time.time() - t:.0f} s')
    fresh = lambda j: os.path.exists(folder + j + '.npy') and os.path.exists(folder + j + '.stamp') and open(folder + j + '.stamp').read() == jobs[j]
    todo = [j for j in jobs if not fresh(j) and (only is None or j.rsplit('_', 1)[1] in only)]
    lock = shlex.split(os.path.expanduser(os.environ.get('KIT_GPU_LOCK', '')))
    exe = program('blender', 'KIT_BLENDER')
    here = os.path.dirname(os.path.abspath(__file__))
    while todo:
        r = subprocess.run([*lock, exe, '-b', '--python-exit-code', '3', '--python', here + '/blender_bake.py', '--', folder, ','.join(todo), str(SLICE)], capture_output=True, text=True)
        open(folder + 'log.txt', 'a').write(r.stdout + r.stderr)
        done = [l.split()[1] for l in r.stdout.splitlines() if l.startswith('BAKED')]
        for l in r.stdout.splitlines():
            if l.startswith(('BAKED', 'BAKE')):
                s.say(' ', l)
        for j in done:
            open(folder + j + '.stamp', 'w').write(jobs[j])
        todo = [j for j in todo if j not in done]
        if not done or r.returncode:
            raise SystemExit(f'the bake stopped: {(r.stdout + r.stderr)[-1500:]}\n(everything: {folder}log.txt)')
    if not all(fresh(j) for j in jobs):
        return None
    for f in os.listdir(folder):                                     # old results go only when all new ones are there
        j = f.rsplit('.', 1)[0]
        if f.endswith('.npy') and (j[-10:] not in {h[:10] for h in jobs.values()} if f.startswith('raw_') else j not in jobs):
            os.remove(folder + f)
    s.save_layout()
    open(s.work + 'light/from', 'w').write(quality)
    s.say(f'baked in {time.time() - t:.0f} s')
    return stored(s)


def last(s):
    """files of the last bake, or of the last quick estimate: {name: path}, or None when they do not fit the light layout"""
    f = s.work + 'light/from'
    have = [q for q in (*QUALITY, 'estimate') if os.path.exists(s.work + f'bake_{q}/0_{lightmap.passes(s)[0][1]}_lamp.npy')] if s.atlases else []
    q = open(f).read() if os.path.exists(f) else 'final' if 'final' in have else next(iter(have), None)
    if q not in have:
        return None
    path = lambda j: s.work + f'bake_{q}/{j}.npy'
    names = [f'{a}_{st}' for a, st in lightmap.passes(s)]
    want = [f'{n}_{l}' for n in names for l in lightmap.LAYERS] + [f'probe_{st}_{l}' for st in s.states for l in lightmap.LAYERS if len(s.probes)]
    want += [j for n in names for j in (n + '_dday', n + '_dlamp') if os.path.exists(path(j))]
    if not all(os.path.exists(path(j)) for j in want):
        return None
    if any(np.load(path(j), mmap_mode='r').shape[0] != s.atlases[int(j.split('_')[0])]['h'] for j in want if j.endswith(('sky', 'sun', '_lamp')) and j[0] != 'p'):
        return None
    return {j: path(j) for j in want}


def stored(s):
    """the light itself: (raw, direction, probes), or None"""
    F = last(s)
    if not F:
        return None
    get = lambda j: np.load(F[j]).astype('f4')
    raw = {j: get(j) for j in F if j[0] != 'p' and j.split('_')[2] in lightmap.LAYERS}
    direction = {j: np.nan_to_num(get(j), nan=1.) for j in F if j.split('_')[2] in ('dday', 'dlamp')}      # where no lamp shines there is no direction
    probes = {st: np.stack([get(f'probe_{st}_{l}') for l in lightmap.LAYERS]) if len(s.probes) else np.zeros((3, 0, 3)) for st in s.states}
    if 'bake_estimate' not in next(iter(F.values())):
        for k in raw:                                               # wide surfaces: take out the faint clouds the denoiser leaves
            raw[k] = calm(raw[k], s, int(k.split('_')[0]))
    return raw, direction, probes


def calm(v, s, a):
    """blur of 2 to 5 texels inside each chart that stops at every real edge (difference above about 6 percent)"""
    from . import lightfix
    lab, kind = lightfix.labels(s.charts, a, v.shape[0])
    ok = lab > 0
    for r in (2., 5.):
        for ax in (0, 1):
            g = np.log(v.sum(-1) + .004)
            v = np.where((ok & (kind == 0))[..., None], lightfix.along(v, lab, ok, ax, r, (g, .06)), v)
    return lightfix.gutter(v, lab)
