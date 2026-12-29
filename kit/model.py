"""Runs a scene.py and prepares it for baking and packing: closed bookkeeping of objects, atlases, plants and rooms."""
import json
import os
import pickle
import runpy
import sys
import time
import numpy as np
from . import layout, rooms, scene as sc, textures
from .faces import fix_winding, hidden_part, separate, turn
from .geo import MATS, Obj

STATES = ('before', 'after')


class Model:
    """folders of one model: <dir>/source/scene.py (input), <dir>/assets (what the viewer loads), <dir>/.build (work files)"""

    def __init__(s, folder, quiet=False):
        s.dir = os.path.abspath(folder)
        s.source, s.assets, s.work = (os.path.join(s.dir, q, '') for q in ('source', 'assets', '.build'))
        s.quiet = quiet
        for d in (s.assets, s.work, s.work + 'tex', s.work + 'light'):
            os.makedirs(d, exist_ok=True)

    def say(s, *a):
        if not s.quiet:
            print(*a, flush=True)

    # ---- scene
    def load(s):
        """run source/scene.py"""
        sc.S = None
        sys.path.insert(0, s.source)
        old = set(sys.modules)
        try:
            runpy.run_path(s.source + 'scene.py')
        finally:
            sys.path.remove(s.source)
            for m in set(sys.modules) - old:               # helper modules of the scene: read again next time
                f = getattr(sys.modules[m], '__file__', None)
                if f and os.path.abspath(f).startswith(s.source):
                    del sys.modules[m]
        for t in textures.SPECS.values():
            if t['kind'] == 'file':
                t['path'] = os.path.join(s.source, os.path.expanduser(t['path']))
        if sc.S is None:
            raise SystemExit(f'{s.source}scene.py did not call new_scene()')
        return s.take(sc.S)

    def take(s, S):
        """use a scene that is already in memory"""
        s.S = S
        s.objects = [o for o in S.objects if o.ch]
        for o in s.objects:
            if not hasattr(o, 'shadow'):
                o.shadow = True
        s.states = tuple(q for q in STATES if q in S.opt['states']) or ('before',)
        if len(s.states) == 1 and any(o.state == 'after' for o in S.objects):
            raise SystemExit("objects in state 'after', but new_scene(states=...) does not name it")
        return s

    def prepare(s, keep=True):
        """everything between the scene as written and the packer. keep: stay with the light layout of the last bake"""
        t = time.time()
        S, opt = s.S, s.S.opt
        for o in s.objects + [o for p in S.protos.values() for l in p.values() for o in l]:
            fix_winding(o)
        s._leafy()
        if opt['turn']:
            for st in s.states:
                n = turn([o for o in s.objects if o.state in ('common', st) and not hidden_part(o)])
                s.say('turned outward:', *sorted(set(n))[:20]) if n else None
        if opt['separate']:
            n = separate(s.objects)
            s.say(f'faces in one plane: {n} pieces moved by 1.5 mm') if n else None
        two = len(s.states) == 2
        near = opt['near']
        seen = {}
        s.lit = []
        for o in s.objects:
            k = (o.name, o.state)
            seen[k] = seen.get(k, 0) + 1
            o.key = f'{o.name}|{o.state}|{seen[k]}'
            lo, hi = o.bounds()
            o.indoor = o.room is not None
            o.fine = near is None or bool(lo[0] < near[2] and hi[0] > near[0] and lo[1] < near[3] and hi[1] > near[1] and (hi - lo)[:2].max() < 60)
            o.cls = o.state if o.state != 'common' else 'near' if two and (s.S.opt['indoor_states'] if o.indoor else o.fine) else 'far'
            if o.bake and not hidden_part(o) and not all(layout.UNLIT(c.m) for c in o.ch):
                s.lit.append(o)
            else:
                o.at = None
        old = s._old_layout() if keep else None
        s.borrowed = layout.reuse(s.lit, old['spots']) if old else None
        if s.borrowed is None:
            s.atlases = layout.arrange(s.lit, opt['texel'])
            s.borrowed, s.fresh = [], True
        else:
            s.atlases, s.fresh = old['atlases'], False
        s.charts = layout.chart_table(s.lit)
        s._cells()
        s.rooms = rooms.describe(s)
        s.say(f'{len(s.objects)} objects, {len(s.atlases)} atlases ' + ' '.join(f"{a['cls']}{'(in)' if a.get('in') else ''} 4096x{a['h']} {a['fill']}" for a in s.atlases)
              + f', {sum(len(q["M"]) for q in s.cells)} plants in {len(s.cells)} cells, {time.time() - t:.1f} s')
        return s

    def _old_layout(s):
        f = s.work + 'light/layout.pkl'
        return pickle.load(open(f, 'rb')) if os.path.exists(f) else None

    def save_layout(s):
        """remember the layout that is about to be baked"""
        spots = {o.key: dict(at=o.at, spot=o.spot, sig=layout.signature(o), cls=o.cls, indoor=o.indoor) for o in s.lit}
        pickle.dump(dict(atlases=s.atlases, spots=spots), open(s.work + 'light/layout.pkl', 'wb'))

    def _leafy(s):
        """single things made of cut-outs only (pot plants) become a proto with one copy: they are lit by probes"""
        rest = []
        for o in s.objects:
            if not (o.cat == 'plant' and any(MATS[c.m]['alpha'] == 'MASK' for c in o.ch)) or o.dyn:
                rest.append(o)
                continue
            lo, hi = o.bounds()
            foot = np.r_[(lo[:2] + hi[:2]) / 2, lo[2]]
            for c in o.ch:
                c.V = c.V - foot
            n = f'one_{o.name}_{o.state}'
            s.S.protos[n] = {0: [o]}
            s.S.inst.append(dict(proto=n, state=o.state, area=o.area, src=o.src, wind=0. if o.room else .25, far=60., room=o.room, touch=True,
                                 M=np.array([[*foot, 0, 1, 1, 1, 0.]])))
        s.objects = rest

    def _cells(s):
        """plants in square groups for culling; probes measure their light at the foot and at the top"""
        S = s.S
        c0 = np.array(S.opt['near'] or (-10, -10, 10, 10)).reshape(2, 2).mean(0)
        s.height = {}
        for n, p in S.protos.items():
            v = np.vstack([o.corners() for o in p[0]])
            s.height[n] = float(v[:, 2].max()), float(np.abs(v[:, :2]).max())
        groups = {}
        for q in S.inst:
            if q['proto'] not in S.protos:
                raise SystemExit(f'place("{q["proto"]}"): no such proto')
            groups.setdefault((q['proto'], q['state'], q['area'], q['room'] or '', q['src'], round(q['wind'], 2), q['far'], q['touch']), []).append(q['M'])
        s.cells, P, st = [], [], []
        for (n, state, area, room, src, wind, far, touch), Ms in groups.items():
            M, h = np.vstack(Ms), s.height[n][0]
            band = np.digitize(np.hypot(*(M[:, :2] - c0).T), [40, 150])
            for b in range(3):
                A = M[band == b]
                if not len(A):
                    continue
                size = [8. if h < .5 else 20., 60., 1000.][b]
                ij = np.floor(A[:, :2] / size).astype(int)
                for c in np.unique(ij, axis=0):
                    s.cells.append(dict(proto=n, state=state, area=area, room=room or None, src=src, wind=wind, far=far, h=h, touch=touch,
                                        M=A[(ij == c).all(1)], two=h > .5))
        s.probe_cell = []
        for q in s.cells:
            M, h = q['M'], q['h']
            q['first'] = sum(map(len, P))
            low = M[:, 2] + np.minimum(h * M[:, 5] * .25, .75) + .08
            top = M[:, 2] + np.maximum(h * M[:, 5] * .9, .08) + .04
            for z in ((low, top) if q['two'] else (top,)):
                P.append(np.c_[M[:, :2], z])
        s.probes = np.vstack(P) if P else np.zeros((0, 3))
