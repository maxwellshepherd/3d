"""python -m pytest kit/tests   or   python kit/tests/test_kit.py      (from the folder that holds kit/). No graphics card, no Blender, no ktx needed."""
import gzip
import json
import os
import sys
import tempfile
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
from kit import *                                       # noqa: E402,F403
from kit import check, faces, layout, lightfix, pack    # noqa: E402
from kit import scene as sc                             # noqa: E402
from kit.model import Model                             # noqa: E402


def needs_rays(f):
    """the ray checks are too slow without embreex (pip install embreex)"""
    from kit.rays import FAST
    return f if FAST else lambda: 'skipped (needs embreex)'


def prepared(tmp=None):
    s = Model(tmp or tempfile.mkdtemp(), quiet=True).take(sc.S)
    return s.prepare(keep=False)


def kinds(s, only):
    return {(f.kind, f.object) for f in check.run(s, only)}


def ground(size=8.):
    g = obj('ground', cat='ground', surface='grass')
    g.slab('white', rectangle(-size, -size, size, size), -.3, 0)


def hut(**k):
    """two rooms, a door between them, one to the garden, a window"""
    h = House('hut', [(-3, -2), (3, -2), (3, 2), (-3, 2)], z=0, top=2.4, base=0)
    h.room('a', 'Room A', 'common', [(-2.8, -1.8), (-.06, -1.8), (-.06, 1.8), (-2.8, 1.8)])
    h.room('b', 'Room B', 'bed', [(.06, -1.8), (2.8, -1.8), (2.8, 1.8), (.06, 1.8)])
    h.door('a', 'b', (0, 0), **k)
    h.door('a', 'EXT', (-1.5, -1.9), into='a', style='glass')
    h.window('b', (1.5, 1.9), 1.2)
    h.build()
    r = obj('lid', cat='structure', coll='mesh')
    r.slab('white', rectangle(-3.2, -2.2, 3.2, 2.2), h.eave, h.eave + .2)
    return h


# ---------------------------------------------------------------- shapes
def test_shapes_look_outward():
    new_scene()
    ground()
    o = obj('box')
    o.box('white', (0, 0, 0), (1, .5, .4), b=.02)
    o = obj('cyl')
    o.cyl('white', (2, 0, 0), (2, 0, 1), .3, b=.02)
    o = obj('tube')
    o.tube('white', [(3, 0, .049), (3, 1, .049), (3, 1, 1)], .05)
    o = obj('lathe')
    o.lathe('white', [(0, 0), (.3, 0), (.1, .5), (.2, .8), (0, .8)], (4, 0, 0))
    o = obj('prism')
    o.slab('white', Polygon([(-1, 0), (-3, 0), (-3, -2), (-1, -2)], [[(-1.5, -.5), (-2.5, -.5), (-2.5, -1.5), (-1.5, -1.5)]]), 0, .3, b=.02)
    o = obj('sweep')
    o.sweep('white', [(0, 0), (.1, 0), (.1, .2), (0, .2), (0, 0)], [(-4, 1, 0), (-4, 3, 0), (-2, 3, 0)])
    o = obj('cushion')
    o.cushion('white', (0, 3, .1), (.6, .6, .2))
    s = prepared()
    assert faces.inward(s.objects) == []
    for n in ('box', 'cyl', 'prism', 'sweep', 'tube', 'lathe', 'cushion'):          # volume from the winding is positive
        t = find(n).tris()
        assert (np.cross(t[:, 0], t[:, 1]) * t[:, 2]).sum() > 0, n
    assert kinds(s, ('numbers', 'inward', 'light_map', 'floating')) == set()


def test_roof_and_stairs():
    new_scene()
    ground()
    P = gable_planes(-2, -1, 2, 1, 2., .5)
    o = obj('roof', touch=True)
    roof(o, rectangle(-2.3, -1.3, 2.3, 1.3), P, 'white', 'white', 'white')
    lo, hi = o.bounds()
    assert abs(hi[2] - 2.5) < .001 and lo[2] < 1.7
    t = o.tris()
    assert (np.cross(t[:, 0], t[:, 1]) * t[:, 2]).sum() > 0
    o = obj('steps')
    stairs(o, 'white', (3, 0, 0), 0, 1., .17, .28, 4)
    assert abs(o.bounds()[1][2] - .68) < .002 and o.bounds()[1][1] > 1.1
    assert faces.inward(prepared().objects) == []


# ---------------------------------------------------------------- package
def test_round_trip():
    new_scene(near=(-5, -5, 5, 5))
    ground()
    o = obj('box', surface='boards')
    o.box('white', (.1, .2, 0), (1, .5, .4), b=.01)
    with proto('bush'):
        obj('bush', cat='plant').box('white', (-.2, -.2, 0), (.2, .2, .6))
    place('bush', [(2, 1, 0, 90, 1.5, 1.2, .9, -.2), (3, 1, 0)])
    s = prepared()
    J, blob = pack.write(s)
    assert json.load(open(s.assets + 'scene.json'))['states'] == ['before'] and gzip.open(s.assets + 'scene.bin.gz').read() == blob
    q = next(q for q in J['objects'] if q['n'] == 'box')
    V = []
    for b, start, count, v0, nv in q['p']:
        B = J['buckets'][b]
        p, i = pack.read(blob, B['p']) * B['ps'], pack.read(blob, B['i'])[:, 0]
        assert B['l'][2] == 2 and i.max() < B['nv'] and i[start:start + count].min() >= v0 and i[start:start + count].max() < v0 + nv
        V.append(p[i[start:start + count]])
    a, b = pack.v3(find('box').tris().reshape(-1, 3)), np.vstack(V)
    assert np.abs(np.sort(a, 0) - np.sort(b, 0)).max() < 2e-4
    t = np.concatenate([pack.read(blob, c['t']) for c in J['inst']])
    t = t[np.argsort(t[:, 0])][0]
    assert list(t[:3]) == [2000, 0, -1000] and abs(t[3] - 15708) <= 1 and list(t[4:]) == [1500, 1200, 900, -20]
    c = np.frombuffer(gzip.open(s.assets + 'coll_before.bin.gz').read(), '<i4')
    assert len(c) % 9 == 0 and c.max() <= 4000
    S = J['surf']
    assert S['d'][int((-.35 - S['z0']) / S['c']) * S['nx'] + int((.5 - S['x0']) / S['c'])] == '3'


def test_numbers_of_any_size():
    b = pack.Blob()
    a = np.random.default_rng(0).integers(-90000, 90000, (500, 3))
    r = b.put(a, 'i4')
    assert (pack.read(b''.join(b.parts), r) == a).all()


def test_layout_keeps_light():
    new_scene()
    ground()
    for i in range(30):
        obj(f'b{i}').box('white', (i * .3 - 4, 0, 0), (i * .3 - 3.8, .2, .1 + i * .02))
    s = prepared()
    s.save_layout()
    x = find('b5').spot.copy()
    new_scene()
    ground()
    for i in range(31):
        obj(f'b{i}').box('white', (i * .3 - 4, 0, 0), (i * .3 - 3.8, .2, .1 + i * .02 + (i == 7)))
    s = Model(s.dir, quiet=True).take(sc.S).prepare()
    assert (find('b5').spot == x).all() and not s.fresh and {q.split('|')[0] for q in s.borrowed} == {'b7', 'b30'}


def test_small_maps_do_not_bleed():
    lab = np.zeros((8, 16), int)
    lab[1:7, 1:6], lab[1:7, 8:15] = 1, 2
    v = np.where(lab[..., None] == 1, 1., np.where(lab[..., None] == 2, 5., 0.)).astype('f4') * np.ones(3)
    h, l = lightfix.halve(v, lab)
    assert set(np.unique(h).round(3)) == {1., 5.}


def test_layout_on_even_texels():
    new_scene()
    ground()
    hut()
    s = prepared()
    c = s.charts
    assert not (c[:, 1:5] % 2).any() and c[:, 3:5].min() >= 2
    lab = np.zeros((s.atlases[0]['h'], layout.SIZE), int)
    for i, (a, x, y, w, h, _) in enumerate(c):
        if a == 0:
            assert not lab[y - 2:y + h + 2, x - 2:x + w + 2].any(), 'guard bands overlap'
            lab[y:y + h, x:x + w] = i + 1


def test_strips_stay_calm():
    """noise on a strip goes away, the bright neighbour in the atlas leaves no trace, an even slope along the strip stays"""
    lab, kind = lightfix.labels(np.array([(0, 2, 2, 200, 4, 0), (0, 2, 10, 200, 60, 1)]), 0, 80, 256)
    x = np.arange(256) / 256
    v = np.where(lab == 1, .1 + .1 * x, np.where(lab == 2, 5., 0)) * np.random.default_rng(1).normal(1, .3, lab.shape)
    v = np.repeat(v[..., None], 3, -1).astype('f4')
    r, strip = lightfix.narrow(v, lab, kind)
    assert (strip == (lab == 1)).all() and np.abs(r[3, 20:180, 0] / (.1 + .1 * x[20:180]) - 1).max() < .25
    hidden = np.zeros(lab.shape, bool)
    hidden[:, 100:] = True
    v[hidden] = 0
    assert lightfix.repair(v, lab, hidden)[3, 190, 0] > .05, 'texels under another body stay black'


# ---------------------------------------------------------------- checks find planted mistakes
@needs_rays
def test_clean_hut_has_no_findings():
    new_scene()
    ground()
    hut()
    L = check.run(prepared())
    assert not L, L


@needs_rays
def test_planted_mistakes():
    new_scene()
    ground()
    o = obj('turned')
    o.box('white', (0, 0, 0), (1, 1, 1))
    for c in o.ch:
        c.F, c.N = c.F[:, ::-1], -c.N
    o = obj('hovering')
    o.box('white', (3, 0, .5), (3.5, .5, .8))
    obj('pot').box('white', (-3, 0, 0), (-2, 1, .5))
    obj('in the pot').box('white', (-2.7, .3, 0), (-2.3, .7, .3))
    obj('pane a', touch=True).rect('white', (0, -3, 0), (1, 0, 0), (0, 0, 1))
    obj('pane b', touch=True).rect('white', (.5, -3, 0), (1, 0, 0), (0, 0, 1))
    mat('ghost', tex='nowhere')
    obj('plain').box('ghost', (5, 5, 0), (6, 6, 1))
    o = obj('twice')
    o.add('white', [(5, 0, .0), (6, 0, 0), (6, 1, .2), (5, 1, .2)], [(0, 0, 1)] * 4, [(0, 0)] * 4, [(0, 1, 2), (0, 2, 3)], [(0, 0), (1, 0), (1, 1), (.9, 0)], [(1, 1)])
    sc.S.opt['separate'] = False
    s = prepared()
    k = kinds(s, None)
    for want in (('inward', 'turned'), ('floating', 'hovering'), ('inside', 'in the pot'), ('coplanar', 'pane a'), ('no texture', 'plain'), ('light map', 'twice')):
        assert want in k, (want, k)
    sc.S.opt['separate'] = True
    assert ('coplanar', 'pane a') not in kinds(prepared(), ('flicker',))
    find('pot').ch[0].V[0, 0] = np.nan
    assert ('nan', 'pot') in {(f.kind, f.object) for f in check.numbers(s, 'before')}


@needs_rays
def test_arrival_and_holes():
    new_scene(near=(-6, -6, 6, 6))
    g = obj('ground', cat='ground')
    g.slab('white', rectangle(-8, -8, 8, 8).difference(rectangle(3.5, 3.5, 4, 5)).difference(rectangle(-2.9, -1.9, 2.9, 1.9)), -.3, 0)
    hut()
    view('in the way', 'x', .5, .1, 0, 90)
    s = prepared()
    k = kinds(s, ('arrival', 'holes'))
    assert k == {('arrival', 'view in the way'), ('hole', 'ground')}, k
    from kit import rooms
    for area, _, _ in rooms.swept(s.S, s.objects):
        for r in rooms.describe(s).values():
            x, _, y = r['spawn']['position']
            assert area.is_empty or area.distance(Point(x, -y)) > .34, r


@needs_rays
def test_doors_and_rooms():
    new_scene()
    ground()
    hut()
    d = find('hut_door0')
    for c in d.ch:                                                   # leaf made too wide
        c.V[:, 1] += np.where(np.abs(c.V[:, 1]) > .2, np.sign(c.V[:, 1]) * .05, 0)
    obj('chest', 'b').box('white', (.5, -.4, 0), (1.3, .6, .5))      # stands in the way of the door
    w = find('hut_b_walls')
    w.ch = w.ch[1:]                                                  # one wall is missing
    k = kinds(prepared(), ('doors', 'closed'))
    assert ('door', 'hut_door0') in k and ('open room', 'room b') in k, k
    new_scene()
    ground()
    hut()
    block((.0, -2, 0), (.4, 2, 2))
    k = kinds(prepared(), ('reachable',))
    assert ('not reachable', 'room b') in k, k


def test_rooms_see_each_other():
    new_scene()
    ground()
    hut()
    s = prepared()
    assert s.rooms['a']['visible'] == ['a', 'b'] and s.rooms['b']['windows'] and s.rooms['a']['area'] > 9
    J, _ = pack.write(s)
    d = J['doors'][0]
    assert d['type'] == 'hinge' and d['rooms'] == ['a', 'b'] and abs(d['angle']) == 88


def test_pixels_of_a_texture_do_not_change_the_light():
    from kit import textures
    old = dict(textures.SPECS)
    d = []
    for px, color in ((512, '#c39a6b'), (256, '#c39a6b'), (256, '#77543a')):
        tex('t_wood', 'wood', (1., .5), px, color=color)
        d.append((textures.digest('t_wood', look=True), textures.digest('t_wood')))
    textures.SPECS.clear()
    textures.SPECS.update(old)
    assert d[0][0] == d[1][0] != d[2][0] and d[0][1] != d[1][1]


def furnished():
    """the hut with what a HouseWorld treats in its own way"""
    new_scene('hut', states=('before', 'after'), near=(-6, -6, 6, 6))
    ground()
    mat('look', '#eeeeee', kind='mirror')
    mat('show', '#101010', kind='tv')
    mat('leafy', '#446633', alpha='MASK', kind='leaf')
    hut()
    o = obj('looking_glass', 'a', 'fixture', at=T(-2.79, 0, 1.4, 90))
    o.box('white', (-.4, .001, -.4), (.4, .02, .4))
    o.rect('look', (-.35, -.001, -.35), (.7, 0, 0), (0, 0, .7))
    obj('tv', 'b', 'electronics', at=T(1, -1.7, 1, 180)).screen('show', (-.5, 0, 0), (1, 0, 0), (0, 0, .6))
    f = obj('fan', 'b', 'fixture', at=T(1.5, 0, 2.2), dyn=mover('spin', 'fan', speed=2))
    f.box('white', (-.5, -.05, 0), (.5, .05, .01))
    obj('door9_sign', 'a', 'decor').box('white', (-1, -1.79, 1), (-.8, -1.78, 1.2))
    obj('later', state='after').box('white', (4, 4, 0), (5, 5, 1))
    c = obj('chair', 'a', 'furniture', at=T(-1, 1, 0))
    c.box('white', (-.2, -.2, 0), (.2, .2, .45))
    seat(c, 0, 0, .45, 0)
    for l in (0, 1):
        with proto('bush', l):
            o = obj('bush', cat='plant')
            for k in range(9 if l == 0 else 2):
                o.rect('leafy', (-.3, k * .01, 0), (.6, 0, 0), (0, 0, .8))
    place('bush', [(4, -3, 0), (5, -3, 0, 90), (-60, 0, 0), (0, 5000, 0)])
    fire(4, 0, 0)
    view('out', 'Outside', 0, -5, 0, 0)
    view('in', 'Inside', -2, 0, 0, 0)
    return prepared()


def test_house_files():
    """what a HouseWorld reads: names, rooms, doors, one state"""
    from kit import pack_house as ph
    s = furnished()
    x = ph.Shapes(s, 'before', 40)
    parts, name = x.files()
    assert set(parts) == {'floor0', 'exterior', 'site', 'plants'}
    J = ph.describe(s, x, name, lambda n: True, parts)
    json.dumps(J, allow_nan=False)
    G = {q[0]: q for b in parts.values() for q in ph.read(b)}
    assert sum(len(ph.read(b)) for b in parts.values()) == len(G) and 'later' not in G
    # doors: the leaf turns round its pivot, nothing else is called door<n>
    D = {d['object']: d for d in J['doors']}
    assert set(D) == {'door0', 'door1'}
    assert np.allclose(G['door0'][2], D['door0']['pivot']) and G['door0'][1]['dyn']['type'] == 'hinge'
    assert all(n.split('_')[0] in D for n in G if n[:4] == 'door' and n[4].isdigit()) and 'a_door9_sign' in G
    assert D['door1']['followers'] == ['door1_glass'] and G['door1_glass'][2] == G['door1'][2] and G['door1_glass'][1]['dyn'] == dict(type='follow', target='door1', rooms=['a', 'EXT'])
    lo = np.min([A['POSITION'].min(0) for _, A, _ in G['door0'][3]], 0) + D['door0']['pivot']
    assert np.allclose(lo, D['door0']['min'], atol=2e-3)
    # frames of outside openings are divided, those between rooms are not
    room = lambda n: {q[1]['room'] for k, q in G.items() if n in k}
    assert room('window') == {'b', 'EXT'} and room('door1_frame') == {'a', 'EXT'} and room('door0_frame') == {'a'}
    assert G['lid'][1]['room'] == 'EXT' and G['ground'][1] == {**G['ground'][1], 'room': 'SITE', 'category': 'terrain'}
    # the four names, each on a node the viewer can handle
    use = {m: q for q in G.values() for m, _, _ in q[3]}
    assert use['mirror'][1]['category'] == 'mirror' and use['mirror'][2] is None and use['screen'][1]['category'] == 'electronics' and use['glass'][1]['category'] == 'glass'
    P = use['screen'][3][0][1]['POSITION']
    assert P[0, 1] == P[1, 1] < P[2, 1] == P[3, 1] and np.allclose(P[0], P[3], atol=1e-6) is False and np.allclose(P[0, ::2], P[3, ::2])
    assert G['fan'][1]['dyn'] == dict(type='spin', speed=2) and 'flame' in G
    for n, e, _, prims in G.values():
        for m, A, F in prims:
            assert m in J['materials'] and F.max() < len(A['POSITION']) == len(A['NORMAL']) == len(A['TEXCOORD_0'])
            assert ('atlas' in e) == ('TEXCOORD_1' in A), n
    # plants: the near ones, in the form the limit allows, turned and moved
    n = sum(len(F) for q in G.values() if q[1]['category'] == 'plant' for _, _, F in q[3])
    assert 0 < n <= 40 and any('left out' in q for q in x.notes)
    assert list(J['exterior']['spawns']) == ['out'] and J['rooms']['a']['seats'][0]['object'] == 'chair' and abs(J['rooms']['a']['seats'][0]['yaw']) == 180 and J['files']['site'] == 'site.glb' and J['atlases'] == len(x.atlas)
    assert np.isclose(np.linalg.norm(J['sun']['direction']), 1, atol=1e-4) and J['sun']['direction'][1] > 0


def test_house_light():
    """light maps: brightness comes back out, dim rooms keep their detail"""
    from kit import lightmap, pack_house as ph
    s = furnished()
    x = ph.Shapes(s, 'before', 40)
    assert [k for _, k in x.atlas.values()] == [f'{a}_{st}' for a, st in lightmap.passes(s) if st == 'before']
    day = dict(sky=[2, 2, 2], bounce=[1, 1, 1])
    raw = {}
    for a, (n, key) in x.atlas.items():
        lab, _ = lightfix.labels(s.charts, a, s.atlases[a]['h'])
        level = np.r_[0, [dict(a=.01, b=1.).get(r, 3.) for r in x.home]][lab]
        for l, k in (('sky', 1.), ('sun', .5), ('lamp', .2)):
            raw[f'{key}_{l}'] = np.repeat((k * level)[..., None], 3, 2).astype('f4')
    R, maps = ph.coded(s, x, raw, day)
    for n, v, lab in maps:
        a = next(a for a, q in x.atlas.items() if q[0] == int(n[0]))
        for r in ('a', 'b', 'EXT'):
            m = np.isin(lab, np.flatnonzero((x.where == r) & (s.charts[:, 0] == a)) + 1)
            if m.any():
                got = lightmap.decode(np.rint(lightmap.encode(v[m]) * 255) / 255) * R[n] * R.get(f'{n}|{r}', 1)
                want = dict(a=.01, b=1.).get(r, 3.) * (2.5 if n[-1] == 'D' else .2) / np.pi
                assert np.abs(got / want - 1).max() < .02, (n, r)
    m = ph.room_light(s, dict(a=dict(sky=[1, 1, 1], sun=[2, 2, 2], lamp=[3, 3, 3])), day)
    assert np.allclose(m['a']['d'], 4 / np.pi, atol=1e-4) and np.allclose(m['a']['n'], 3 / np.pi, atol=1e-4) and m['b']['d'] == [0, 0, 0]


def test_house_wants_a_known_state():
    from kit import pack_house as ph
    new_scene()
    ground()
    s = prepared()
    assert ph.choose_state(s) == 'before'
    try:
        ph.choose_state(s, 'after')
    except SystemExit:
        return
    raise AssertionError('no message')


if __name__ == '__main__':
    bad = 0
    for n, f in list(globals().items()):
        if n.startswith('test_'):
            try:
                print('ok  ', n, f() or '')
            except Exception as e:
                import traceback
                bad += 1
                print('FAIL', n, type(e).__name__, str(e)[:1500])
                traceback.print_exc(limit=-3)
    sys.exit(bad)
