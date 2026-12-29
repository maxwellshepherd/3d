"""Writes the files of a HouseWorld (docs/house-world.md) from the same scene and the same bake as pack.py: house.json, shapes as
glTF, one light map for daylight and one for lamps, the mean light of every room."""
import gzip
import hashlib
import json
import os
import shutil
import struct
import tempfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import shapely
from PIL import Image
from shapely.geometry import Polygon
from . import bake, ktx, layout, lightfix, lightmap, pack, rooms, textures
from .faces import hidden_part
from .geo import MATS
from .pack import save, v3

VERSION = '1'                             # raise it when the light maps below are made in another way
LEAST = 2e-4                              # smallest brightness that white may mean
NAMED = dict(glass='glass', mirror='mirror', tv='screen', water='poolwater')


# ---------------------------------------------------------------- names
def material_names(used):
    """the viewer knows four materials by name: glass, mirror, screen, poolwater"""
    out = {}
    for m in used:
        M = MATS[m]
        k = 'glass' if M['glass'] else M['kind']
        n = NAMED.get(k, m)
        if k == 'glass' and m != 'glass':
            n = m if m.endswith('_glass') else m + '_glass'
        elif k not in NAMED and m in NAMED.values():
            n = m + '_'
        out[m] = n
    return out


class Names:
    """names of objects: unique; `door<n>` for the leaf and `door<n>_…` for what stands round it, and for nothing else"""

    def __init__(s, model, doors):
        s.used, s.of = set(), {}
        by = {}
        for i, d in enumerate(doors):
            for k, n in enumerate([d['object'], *d['followers']]):
                s.of[n] = s.one(f'door{i}' + (f'_leaf{k}' if k else ''))
            by[d['opening']] = i
        s.opening = by

    def one(s, n):
        k, m = 1, n
        while m in s.used:
            k += 1
            m = f'{n}~{k}'
        s.used.add(m)
        return m

    def get(s, o, door=None):
        if o.name in s.of:
            return s.of[o.name]
        n = o.name
        if door is not None:
            n = f'door{door}_{n}'
        elif n[:4] == 'door' and n[4:5].isdigit():
            n = 'a_' + n
        return s.of.setdefault(o.name, s.one(n))


# ---------------------------------------------------------------- where things belong
def choose_state(s, want=None):
    st = want or s.S.opt.get('state') or s.states[0]
    if st not in s.states:
        raise SystemExit(f'--state {st}: this scene has {", ".join(s.states)}')
    return st


def opening_of(s, o):
    """the hole in the wall that a frame, sash or leaf fills"""
    r = tuple(o.room.split('|')[1:])
    lo, hi = o.bounds()
    c = (lo + hi) / 2
    L = [(np.linalg.norm(np.r_[q['c'][:2], (q['z0'] + q['z1']) / 2] - c), i) for i, q in enumerate(s.S.openings) if tuple(q['rooms']) == r]
    d, i = min(L, default=(9e9, None))
    return i if i is not None and d < s.S.openings[i]['w'] / 2 + .6 else None


def chart_rooms(s, o, house, door):
    """room of every chart of an object: id, EXT (outside of the building) or SITE (around it). What stands in a wall to the
    outside, or in a passage, is divided: each face belongs to the side it looks to. Doors between rooms are not, the viewer
    lights both sides of them"""
    n = max(1, len(o.charts))
    if o.room is None:
        lo, hi = o.bounds()
        near = o.cat != 'ground' and house is not None and house.buffer(3).contains(shapely.box(*lo[:2], *hi[:2]).centroid) and (hi - lo)[:2].max() < 60
        return ['EXT' if near else 'SITE'] * n
    if o.room in s.S.rooms:
        return [o.room] * n
    a, b = o.room.split('|')[1:]
    home = a if a in s.S.rooms else b
    k = opening_of(s, o)
    if k is None or o.dyn or o.cat == 'glass' or door is not None and 'EXT' not in (a, b):
        return [home] * n
    q = s.S.openings[k]
    c, m, w = np.zeros((n, 3)), np.zeros((n, 3)), np.zeros(n)
    for h in o.ch:
        if len(h.F):
            t = h.V[h.F]
            g = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
            i, f = h.c[h.F[:, 0]], np.linalg.norm(g, axis=1) + 1e-12
            np.add.at(m, i, g)
            np.add.at(c, i, t.mean(1) * f[:, None])
            np.add.at(w, i, f)
    e = np.r_[q['n'], 0]
    far = (c / np.maximum(w, 1e-12)[:, None] - np.r_[q['c'][:2], 0]) @ e
    look = m @ e / np.maximum(np.linalg.norm(m, axis=1), 1e-12)
    edge = q['t'] / 2 - .05 if q['kind'] != 'passage' and b == 'EXT' else 0
    return [b if x else a for x in np.where(np.abs(look) > .5, look > 0, far > edge)]


# ---------------------------------------------------------------- shapes
class Glb:
    """binary glTF, one view for every list of numbers"""

    def __init__(s):
        s.bin, s.pos = [], 0
        s.J = dict(asset=dict(version='2.0', generator='kit'), scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], materials=[], accessors=[], bufferViews=[])
        s.mat, s.rooms = {}, {}

    def put(s, a, type_, comp, bounds=False, **k):
        a = np.ascontiguousarray(a)
        b = a.tobytes()
        s.J['bufferViews'].append(dict(buffer=0, byteOffset=s.pos, byteLength=len(b)))
        b += bytes(-len(b) % 4)
        s.bin.append(b)
        s.pos += len(b)
        s.J['accessors'].append(dict(bufferView=len(s.J['bufferViews']) - 1, componentType=comp, count=len(a), type=type_, **k,
                                     **(dict(min=[float(x) for x in a.min(0)], max=[float(x) for x in a.max(0)]) if bounds else {})))
        return len(s.J['accessors']) - 1

    def node(s, room, name, prims, extras, at=None):
        """prims: [(material, V, N, U, F, light place 0..1 or None)] in the axes of the kit"""
        P = []
        for m, V, N, U, F, L in prims:
            q = lambda a, k: (np.rint(np.asarray(a) * k) / k).astype('<f4')                       # round numbers pack better
            n = np.c_[np.rint(v3(N) * 127), np.zeros(len(N))].astype('i1')
            U = U * [1, -1] + [0, 1]
            U = U - np.floor(U.min(0) + 1e-6)
            A = dict(POSITION=s.put(q(v3(V), 4096), 'VEC3', 5126, bounds=True), NORMAL=s.put(n, 'VEC4', 5120, normalized=True), TEXCOORD_0=s.put(q(U, 4096), 'VEC2', 5126))
            if L is not None:
                A['TEXCOORD_1'] = s.put(np.rint(np.clip(L, 0, 1) * 65535).astype('<u2'), 'VEC2', 5123, normalized=True)
            if m not in s.mat:
                s.mat[m] = len(s.mat)
                s.J['materials'].append(dict(name=m))
            small = len(V) < 65536
            P.append(dict(attributes=A, indices=s.put(F.reshape(-1).astype('<u2' if small else '<u4'), 'SCALAR', 5123 if small else 5125), material=s.mat[m]))
        s.J['meshes'].append(dict(primitives=P))
        s.J['nodes'].append(dict(name=name, mesh=len(s.J['meshes']) - 1, extras=extras, **(dict(translation=[round(float(x), 4) for x in at]) if at is not None else {})))
        if room not in s.rooms:
            s.J['nodes'].append(dict(name='room_' + room, extras=dict(room=room), children=[]))
            s.rooms[room] = s.J['nodes'][-1]
            s.J['scenes'][0]['nodes'].append(len(s.J['nodes']) - 1)
            s.rooms[room]['children'].append(len(s.J['nodes']) - 2)
        else:
            s.rooms[room]['children'].append(len(s.J['nodes']) - 1)

    def bytes(s):
        s.J['buffers'] = [dict(byteLength=s.pos)]
        j = json.dumps(s.J, separators=(',', ':'), allow_nan=False).encode()
        j += b' ' * (-len(j) % 4)
        return b''.join([struct.pack('<4sII', b'glTF', 2, 28 + len(j) + s.pos), struct.pack('<I4s', len(j), b'JSON'), j, struct.pack('<I4s', s.pos, b'BIN\0'), *s.bin])


def read(b):
    """the opposite of Glb, as the viewer does it: [(name, extras, translation, [(material, {attribute: numbers}, corners)])]"""
    n = struct.unpack('<I', b[12:16])[0]
    J, base = json.loads(b[20:20 + n]), 28 + n
    T = {5120: 'i1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}

    def acc(i):
        a = J['accessors'][i]
        k = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4)[a['type']]
        return np.frombuffer(b, T[a['componentType']], a['count'] * k, base + J['bufferViews'][a['bufferView']]['byteOffset']).reshape(-1, k)
    return [(q['name'], q['extras'], q.get('translation'),
             [(J['materials'][p['material']]['name'], {k: acc(i) for k, i in p['attributes'].items()}, acc(p['indices']).reshape(-1, 3)) for p in J['meshes'][q['mesh']]['primitives']])
            for q in J['nodes'] if 'mesh' in q]


class Shapes:
    """all objects of one state as nodes, and which chart of the light maps lies in which room"""

    def __init__(s, model, state, budget):
        s.s, s.state, S = model, state, model.S
        s.notes, s.nodes, s.parts = [], [], {}
        s.doors = [(i, d) for i, d in enumerate(rooms.doors(model)) if S.doors[i]['state'] in ('common', state)]
        s.names = Names(model, [{**d, 'opening': S.doors[i]['opening']} for i, d in s.doors])
        F = [P for f in S.footprints.values() for P in f] or [r['poly'] for r in S.rooms.values()]
        s.house = shapely.unary_union([Polygon(P).buffer(0) for P in F]) if F else None
        s.atlas = {}                                       # number in the bake -> number here
        for a, st in lightmap.passes(model):
            c = model.atlases[a]['cls']
            if st == state or c == 'far':
                s.atlas[a] = (len(s.atlas), f'{a}_{st}')
        s.where = np.full(len(model.charts), '', object)     # of every chart: room, or D|a|b for doors between rooms
        s.home = np.full(len(model.charts), '', object)      # room whose balance it follows
        first = dict(zip(map(id, model.lit), np.cumsum([0] + [len(o.charts) for o in model.lit])))
        still, gone = {}, []
        for o in model.objects:
            if o.state not in ('common', state):
                continue
            if hidden_part(o):
                gone.append(o.name)
                continue
            s.add(o, first.get(id(o)), still)
        for t, L in still.items():
            s.notes.append(f'stand still, HouseWorld does not move them ({t}): ' + ', '.join(L))
        if gone:
            s.notes.append('left out, the other version of a part that is shown: ' + ', '.join(gone))
        s.plants(budget)
        s.flames()

    def add(s, o, first, still):
        m = s.s
        k = opening_of(m, o) if o.room and o.room not in m.S.rooms else None
        door = s.names.opening.get(k)
        name = s.names.get(o, door)
        leaf = next((d for _, d in s.doors if o.name in (d['object'], *d['followers'])), None)
        kind = (o.dyn or {}).get('type')
        dyn = None
        if leaf:
            dyn = dict(type=leaf['type'] if o.name == leaf['object'] else 'follow', rooms=leaf['rooms'])
            if o.name != leaf['object']:
                dyn['target'] = s.names.of[leaf['object']]
        elif kind == 'spin':
            dyn = dict(type='spin', speed=o.dyn.get('speed', 2))
        elif kind:
            still.setdefault(kind, []).append(o.name)
        room = np.array(chart_rooms(m, o, s.house, door), object)
        if first is not None:
            c = slice(first, first + len(o.charts))
            s.home[c] = room
            inner = door is not None and all(r in m.S.rooms for r in o.room.split('|')[1:])
            s.where[c] = o.room if inner else room
        pivot = o.M[0][:3, 3] if dyn else np.zeros(3)
        groups, extra, borrowed = {}, {}, None
        main = int(np.bincount(o.at).argmax()) if o.at is not None else -1
        for c in o.ch:
            if not len(c.F):
                continue
            unlit = layout.UNLIT(c.m) or o.at is None
            t = c.c[c.F[:, 0]]
            if unlit:
                L, at = None, np.full(len(c.F), -1)
            else:
                L, corner = layout.luv(o, c)
                at = corner[c.F[:, 0]]
            for r in dict.fromkeys(room[t]):
                for a in np.unique(at[room[t] == r]):
                    f = c.F[(room[t] == r) & (at == a)]
                    u, inv = np.unique(f, return_inverse=True)
                    p = [c.m, c.V[u] - pivot, c.N[u], c.U[u], inv.reshape(-1, 3), None]
                    if L is not None and a in s.atlas:
                        p[5] = L[u] / (layout.SIZE, m.atlases[a]['h'])
                    see = MATS[c.m]['glass'] or MATS[c.m]['kind'] == 'mirror'
                    if see and (not dyn or leaf):          # panes count as windows only when they are things of their own
                        extra.setdefault((r, 'mirror' if MATS[c.m]['kind'] == 'mirror' else 'glass'), []).append(p)
                    elif dyn:                          # one piece: what has no light of its own takes the lightest place of the rest
                        if p[5] is None and main in s.atlas:
                            q = o.spot[o.at == main]
                            x, y, w, h = q[np.argmax(q[:, 2] * q[:, 3]), :4]
                            p[5] = np.tile([(x + w / 2) / layout.SIZE, (y + h / 2) / m.atlases[main]['h']], (len(u), 1))
                        groups.setdefault((r, main), []).append(p)
                    else:
                        groups.setdefault((r, int(a)), []).append(p)
        cat = {'ground': 'terrain'}.get(o.cat, o.cat)
        if MATS[o.ch[0].m]['kind'] == 'tv':
            cat = 'electronics'
        alone = not groups and len(extra) == 1
        out = lambda r: r in ('EXT', 'SITE')
        for i, ((r, a), P) in enumerate(sorted(groups.items(), key=lambda q: out(q[0][0]))):          # the outside of a door frame is no part of the door
            n = name if not i else s.names.one(('a_' if door is not None and out(r) else '') + name + ('_out' if out(r) else '_part'))
            s.node(r, n, P, cat, a, dyn, pivot if dyn else None)
        for (r, k_), P in extra.items():
            n = name if alone else s.names.one(f'{name}_{k_}')
            d = None
            if dyn and not alone:
                d = dict(type='follow', target=name if dyn['type'] != 'follow' else dyn['target'], rooms=dyn['rooms'])
                leaf['followers'] = [*leaf['followers'], '=' + n]
            s.node(r, n, P, k_, -1, d or (dyn if alone else None), pivot if dyn else None)

    def node(s, room, name, prims, cat, atlas=-1, dyn=None, at=None):
        by = {}
        for m, V, N, U, F, L in prims:                       # one piece per material
            by.setdefault((m, L is None), []).append((V, N, U, F, L))
        P = []
        for (m, dark), G in by.items():
            n = np.cumsum([0] + [len(g[0]) for g in G])
            P.append((m, *(np.concatenate([g[i] for g in G]) for i in range(3)), np.concatenate([g[3] + b for g, b in zip(G, n)]), None if dark else np.concatenate([g[4] for g in G])))
        e = dict(category=cat, room=room)
        if atlas in s.atlas:
            e['atlas'] = s.atlas[atlas][0]
        if dyn:
            e['dyn'] = dyn
        s.nodes.append(dict(room=room, name=name, prims=P, extras=e, at=None if at is None else v3(at[None])[0]))

    # ---- plants: ordinary shapes
    def plants(s, budget):
        m, S = s.s, s.s.S
        cells = [q for q in m.cells if q['state'] in ('common', s.state)]
        if not cells:
            return
        near = shapely.box(*S.opt['near']) if S.opt['near'] else s.house
        size = lambda n, l: sum(len(c.F) for o in S.protos[n][l] for c in o.ch)
        T = []                                               # size as seen from the nearest place a visitor is likely to stand
        for q in cells:
            M = q['M']
            d = shapely.distance(near, shapely.points(M[:, :2])) if near is not None and not q['room'] else np.zeros(len(M))
            T.append(np.full(len(M), 9.) if q['room'] else q['h'] * M[:, 5] / (d + 3))
        t0 = np.concatenate([np.full(len(q['M']), size(q['proto'], 0)) for q in cells])
        t1 = np.concatenate([np.full(len(q['M']), size(q['proto'], max(S.protos[q['proto']]))) for q in cells])
        w = np.concatenate(T)
        cost = lambda a: int((t0 * (w > a) + t1 * ((w <= a) & (w > a / 6))).sum())
        lo, hi = 1e-6, 10.
        if cost(lo) <= budget:
            hi = lo
        for _ in range(40):
            mid = np.sqrt(lo * hi)
            lo, hi = (lo, mid) if cost(mid) <= budget else (mid, hi)
        n, left = [0, 0], {}
        few = {}                                             # of tufts that nearly all go, the last ones would look like weeds
        for q, t in zip(cells, T):
            k = few.setdefault(q['proto'], [0, 0])
            k[0] += int((t > hi / 6).sum())
            k[1] += len(t)
        T = [t if few[q['proto']][0] > .3 * few[q['proto']][1] else np.zeros(len(t)) for q, t in zip(cells, T)]
        for i, (q, t) in enumerate(zip(cells, T)):
            P = S.protos[q['proto']]
            full, simple = t > hi, (t <= hi) & (t > hi / 6)
            if (~full & ~simple).any():
                left[q['proto']] = left.get(q['proto'], 0) + int((~full & ~simple).sum())
            prims = []
            for l, pick in ((0, full), (max(P), simple)):
                M = q['M'][pick]
                n[bool(l)] += len(M)
                if not len(M):
                    continue
                co, si = np.cos(M[:, 3])[:, None], np.sin(M[:, 3])[:, None]
                for o in P[l]:
                    for c in o.ch:
                        if not len(c.F):
                            continue
                        V, N = c.V[None] * M[:, None, [4, 4, 5]], c.N[None] / M[:, None, [4, 4, 5]]
                        turn = lambda a: np.stack([a[..., 0] * co - a[..., 1] * si, a[..., 0] * si + a[..., 1] * co, a[..., 2]], -1).reshape(-1, 3)
                        N = turn(N)
                        prims.append((c.m, turn(V) + np.repeat(M[:, :3], len(c.V), 0), N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9), np.tile(c.U, (len(M), 1)),
                                      (c.F[None] + (np.arange(len(M)) * len(c.V))[:, None, None]).reshape(-1, 3), None))
            if prims:
                s.node(q['room'] or 'SITE', s.names.one(f'plant_{q["proto"]}_{i}'), prims, 'plant')
        total = sum(len(p[4]) for q in s.nodes if q['extras']['category'] == 'plant' for p in q['prims'])
        s.notes.append(f'plants: {n[0]} in full, {n[1]} in the simple form, {total} triangles (limit {budget}, --plants)')
        if left:
            s.notes.append('plants left out, too small for their distance: ' + ', '.join(f'{v} {k}' for k, v in left.items()))

    def flames(s):
        """HouseWorld has one flat row of flames"""
        L = [f for f in s.s.S.fires if f['state'] in ('common', s.state)]
        if not L:
            return
        x, y, z = L[0]['pos']
        r = L[0]['r']
        V = np.array([(x - r, y, z), (x + r, y, z), (x + r, y, z + .01), (x - r, y, z + .01)])
        m = next((n for n, M in MATS.items() if M['emis'] and not M['glass'] and M['kind'] not in NAMED), 'white')
        at = [k for k, q in s.s.S.rooms.items() if shapely.contains_xy(Polygon(q['poly']), x, y) and q['z'] - .1 < z < q['top']]
        s.node(at[0] if at else 'EXT', s.names.one('flame'), [(m, V, np.tile((0, -1., 0), (4, 1)), np.zeros((4, 2)), np.array([(0, 1, 2), (0, 2, 3)]), None)], 'flame')
        if len(L) > 1:
            s.notes.append(f'{len(L) - 1} more fires left out, HouseWorld has one')

    # ---- files
    def files(s):
        """{part: bytes}, and the materials that are used"""
        S, G, used = s.s.S, {}, dict.fromkeys(p[0] for q in s.nodes for p in q['prims'])
        name = material_names(used)
        for q in s.nodes:
            r = q['room']
            k = f'floor{S.rooms[r]["floor"]}' if r in S.rooms else 'plants' if q['extras']['category'] == 'plant' else 'exterior' if r == 'EXT' else 'site'
            G.setdefault(k, Glb()).node(r, q['name'], [(name[p[0]], *p[1:]) for p in q['prims']], q['extras'], q['at'])
        return {k: G[k].bytes() for k in sorted(G)}, name


def seat(q, names):
    r = rooms.seat(q)
    r.pop('state', None)
    r['yaw'] = round((r['yaw'] + 360) % 360 - 180, 1)     # HouseWorld counts it from the back of the seat
    return {**r, 'object': names.of.get(r['object'], r['object'])}


def describe(s, x, name, have, parts):
    """house.json"""
    S, st = s.S, x.state
    R = {}
    here = lambda q: q['state'] in ('common', st)
    for id, r in s.rooms.items():
        R[id] = {**r, 'seats': [seat(q, x.names) for q in S.seats if q['room'] == id and here(q)]}
    doors = []
    for _, d in x.doors:
        doors.append({**d, 'object': x.names.of[d['object']], 'followers': [f[1:] if f[0] == '=' else x.names.of[f] for f in d['followers']]})
    inside = lambda p: any(shapely.contains_xy(Polygon(r['poly']), *p[:2]) and r['z'] - .5 < p[2] < r['top'] for r in S.rooms.values())
    V = {k: v for k, v in S.views.items() if v['state'] in (None, st) and not inside(v['pos'])}
    V = dict(sorted(V.items(), key=lambda q: q[0] != S.start))
    spawns = {k: dict(label=v['label'], position=v3(np.array([v['pos']]))[0].round(3).tolist(), yaw=-v['compass'], pitch=v['pitch']) for k, v in V.items()}
    M = {}
    for m, n in name.items():
        if n in M:
            continue
        q = pack.material(MATS[m], have)
        if MATS[m]['glass'] and q['op'] < .35:           # a clear pane is a plain surface here: pale it would lie like milk over the view
            q['color'] = [round(.3 * v, 4) for v in q['color']]
        M[n] = dict(color=q['color'], map=q['map'], normalMap=q['nrm'], roughnessMap=q['rtex'], roughness=q['rough'], metalness=q['metal'], normalScale=q['ns'], emissive=q['emis'],
                    emissiveStrength=q['estr'] if q['emis'] else 0, alpha=q['alpha'] or ('BLEND' if MATS[m]['glass'] else None), opacity=q['op'], doubleSided=q['ds'])
    J = dict(name=S.name, state=st, units='m', up='y', rooms=R, links=[list(l) for l in S.links], doors=doors, **pack.storeys(s),
             exterior=dict(spawns=spawns, visibleRooms=[k for k, r in R.items() if r['windows']], seats=[seat(q, x.names) for q in S.seats if not q['room'] and here(q)]),
             files={k: k + '.glb' for k in parts}, atlases=len(x.atlas), seen=False,
             sun=dict(direction=v3(lightmap.sun_direction(S.opt)[None])[0].round(5).tolist()),
             lights=[dict(room=l['room'], position=v3(l['pos'][None])[0].round(3).tolist(), power=l['power'], color=list(l['color'])) for l in S.lights if here(l)],
             materials=M)
    return J


# ---------------------------------------------------------------- light
def mix(raw, key, day):
    """(daylight, lamps) of one atlas, as brightness of a white surface"""
    q = lambda l: raw[f'{key}_{l}']
    return (q('sky') * np.array(day['sky'], 'f4') + q('sun') * np.array(day['bounce'], 'f4')) / np.pi, q('lamp') / np.pi


def coded(s, x, raw, day):
    """light maps as numbers 0..1 before the sRGB curve: yields (name, picture, chart numbers), and fills ranges {key: number}"""
    ranges, out = {}, []
    for a, (n, key) in x.atlas.items():
        D, N = mix(raw, key, day)
        lab, _ = lightfix.labels(s.charts, a, D.shape[0])
        wide = lightfix.gutter(lab[..., None].astype('f4'), lab)[..., 0].astype(int)
        for L, v in (('D', D), ('N', N)):
            names = sorted({*x.where[s.charts[:, 0] == a], *x.home[s.charts[:, 0] == a]} - {''})
            no = {r: i for i, r in enumerate(names)}
            top = v.max(-1)

            def peak(owner):
                """what white has to mean in every room"""
                q = np.r_[-1, [no.get(r, -1) for r in owner]][lab]
                return [float(np.percentile(top[q == i], 99.7)) if (q == i).any() else 0. for i in range(len(names))]
            own, home = peak(x.where), peak(x.home)
            scale = {r: max(1.15 * home[i], LEAST) for r, i in no.items() if '|' not in r}
            if L == 'D':                                    # a door between a dim and a bright room: a scale of its own, or the dim side has no detail
                for r, i in no.items():
                    if '|' in r:
                        dim = max(1.15 * max([own[no[q]] for q in set(x.home[x.where == r]) if q in no] or [0]), LEAST)
                        if 1.15 * own[i] > 1.5 * dim:
                            scale[r] = 1.15 * own[i]
                            for q in set(x.home[x.where == r]):
                                if q in no:
                                    scale[q] = dim
            base = round(max(scale.values(), default=1.), 6)
            ranges[f'{n}_{L}'] = base
            part = {r: round(q / base, 7) for r, q in scale.items()}
            ranges.update({f'{n}_{L}|{r}': q for r, q in part.items()})
            k = np.array([1.] + [base * part.get(w if w in part else h, 1.) for w, h in zip(x.where, x.home)], 'f4')
            out.append((f'{n}_{L}', np.clip(v / k[wide][..., None], 0, 1), lab))
    return ranges, out


def neutral(path):
    """no direction known: all three parts alike"""
    Image.fromarray(np.full((8, 8, 3), 85, 'u1')).save(path)


def light(s, x, day, new=None, quick=False):
    """lm/, and small versions for the packs. new: (raw, direction, probes) of a bake that has just ended"""
    F = bake.last(s)
    if not F:
        raise SystemExit('no light to pack: run draft or bake first')
    A, S_ = s.assets + 'lm/', s.work + 'small/lm/'
    quick = quick or 'bake_final' not in next(iter(F.values()))
    files = [(k, os.path.getmtime(p), os.path.getsize(p)) for k, p in F.items()]
    stamp = hashlib.md5(json.dumps([VERSION, quick, day, files, s.charts.tolist(), list(x.atlas.values()), list(x.where), list(x.home)]).encode()).hexdigest()
    f = s.work + 'light/house'
    if os.path.exists(f) and open(f).read() == stamp and os.path.exists(A + 'ranges.json') and os.path.exists(S_ + '0_D.ktx2'):
        return
    raw, direction = (new or bake.stored(s))[:2]
    for d in (A, S_):
        shutil.rmtree(d, ignore_errors=True)
        os.makedirs(d)
    os.makedirs(A + 'm')
    ranges, maps = coded(s, x, raw, day)

    def one(q):
        n, v, lab = q
        v = lightmap.encode(v) * 255
        v = v + (np.random.default_rng(1).random(v.shape[:2])[..., None] - .5) * .9              # noise of half a step hides bands
        with tempfile.TemporaryDirectory() as t:
            for out in (A + n, A + 'm/' + n, S_ + n):
                Image.fromarray(np.clip(v + .5, 0, 255).astype('u1')).save(t + '/a.png', compress_level=1)
                ktx.light(t + '/a.png', out + '.ktx2', lamp=n[-1] == 'N' and out[len(A):] == n, quick=quick)
                v, lab = lightfix.halve(v, lab)

    def two(q):
        n, v = q
        with tempfile.TemporaryDirectory() as t:
            if v is None:
                neutral(t + '/a.png')
            else:                                          # shares of three directions; the viewer counts B against v, which swaps two of them
                Image.fromarray(np.clip(v[..., [0, 2, 1]] / 3 * 255 + .5, 0, 255).astype('u1')).save(t + '/a.png', compress_level=1)
            ktx.light(t + '/a.png', A + n + '.ktx2', quick=quick, linear=True)
    with ThreadPoolExecutor(4) as ex:
        list(ex.map(one, maps))
        list(ex.map(two, [(f'{n}_{L}', direction.get(f'{key}_{l}')) for n, key in x.atlas.values() for L, l in (('dD', 'dday'), ('dN', 'dlamp'))]))
    save(A + 'ranges.json', json.dumps(ranges, separators=(',', ':')).encode())
    mean = lightmap.room_means(s, {k: v for k, v in raw.items() if k.rsplit('_', 1)[0] in {key for _, key in x.atlas.values()}})
    save(A + 'rooms.json', json.dumps(room_light(s, mean, day), separators=(',', ':')).encode())
    open(f, 'w').write(stamp)
    s.say(f'light: {len(x.atlas)} atlases, {sum(os.path.getsize(os.path.join(d, q)) for d, _, F in os.walk(A) for q in F) / 1e6:.1f} MB')


def room_light(s, mean, day):
    """{room: {d, n}}: mean light of the two maps"""
    out = {}
    for r in s.rooms:
        m = mean.get(r, dict(sky=[0] * 3, sun=[0] * 3, lamp=[0] * 3))
        out[r] = dict(d=[round((a * k + b * j) / np.pi, 6) for a, k, b, j in zip(m['sky'], day['sky'], m['sun'], day['bounce'])], n=[round(q / np.pi, 6) for q in m['lamp']])
    return out


# ---------------------------------------------------------------- everything
def wear(px=512):
    """fine unevenness in the gloss of metal and stone: red roughness, green and blue scratches and spots"""
    from .textures import fbm, noise
    r = .36 + .13 * fbm((px, px), 60, 41, 5, .6)
    g = np.clip(noise((px, px), (1.2, 40), 42) - 1.2, 0, 1) + np.clip(noise((px, px), (40, 1.2), 43) - 1.4, 0, 1)
    b = np.clip(noise((px, px), 5, 44) - 1.5, 0, 1)
    return (np.clip(np.stack([r, g, b], -1), 0, 1) * 255 + .5).astype('u1')


def imperfection(s):
    """tex/imperfection_r, when the model has none of its own"""
    n = 'imperfection_r'
    A, S_, W = s.assets + f'tex/{n}.ktx2', s.work + f'small/tex/{n}.ktx2', s.work + 'tex/' + n
    if os.path.exists(A) and os.path.exists(S_):
        return
    if not os.path.exists(W + '.ktx2'):
        im = Image.fromarray(wear())
        im.save(W + '.png')
        ktx.picture(W + '.png', W + '.ktx2', 'rtex', False)
        im.resize((128, 128), Image.LANCZOS).save(W + '_s.png')
        ktx.picture(W + '_s.png', W + '_s.ktx2', 'rtex', False)
    shutil.copy(W + '.ktx2', A)
    shutil.copy(W + '_s.ktx2', S_)


def write(s, have, new=None, state=None, day=None, plants=None, quick=False, tight=False):
    """all files. day: {sky, bounce}: colour and strength of the sky and of the bounced sun at the baked time of day"""
    if not s.rooms:
        raise SystemExit('HouseWorld needs rooms (House, room). For a garden alone use the other worlds')
    st = choose_state(s, state)
    if len(s.states) > 1:
        s.say(f'HouseWorld shows one state: {st} (--state)')
    opt = s.S.opt
    day = {k: list((day or {}).get(k) or opt['daylight'][k]) for k in ('sky', 'bounce')}
    x = Shapes(s, st, plants or opt['plants'])
    parts, name = x.files()
    light(s, x, day, new, quick)
    imperfection(s)
    if tight:
        ktx.squeeze_all(s)
    for k, b in parts.items():
        save(s.assets + k + '.glb.gz', gzip.compress(b, 9, mtime=0))
    save(s.assets + 'collider.bin.gz', gzip.compress((np.rint(v3(pack.collider(s, st).reshape(-1, 3)) * 4096) / 4096).astype('<f4').tobytes(), 9, mtime=0))
    J = describe(s, x, name, have, parts)
    save(s.assets + 'house.json', json.dumps(J, separators=(',', ':'), allow_nan=False).encode())
    ktx.small_packs(s, [f'{n}_{L}' for n, _ in x.atlas.values() for L in 'DN'])
    for q in x.notes:
        s.say(q)
    size = {k: os.path.getsize(s.assets + k + '.glb.gz') / 1e6 for k in parts}
    s.say('shapes: ' + ', '.join(f'{k} {v:.2f} MB' for k, v in size.items()) + f'; {sum(len(p[4]) for q in x.nodes for p in q["prims"])} triangles')
    return J
