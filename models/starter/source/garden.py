"""Garden: lawn, pond, fire place, path, hedge with gate, planting. The state 'after' adds pergola, seats and borders."""
from kit import *
from furniture import chair, on_table, pot_plant, round_table, sofa

G = -.35                                                            # height of the garden
rng = np.random.default_rng(5)
HOUSE = rectangle(-5.23, -3.23, 5.23, 3.23)
DECK = rectangle(-5.2, -6.6, 2.2, -3.2).union(rectangle(-1.08, -6.96, 1.48, -6.5))
FIRE = (4.7, -8.3)
POND = rounded(-6.4, -12.3, -1.4, -9.6, .9, 8)
RIM = POND.buffer(.34)
EDGE = rectangle(-9.6, -14.6, 9.6, 9.4)                              # middle of the hedge
CIRCLE = Point(FIRE).buffer(2.15, 24)
PATH_N = rectangle(1.0, 4.18, 2.45, 9.2)
STONES = [(.25 + .55 * np.sin(i * .55), -7.45 - i * .68, 10 * np.sin(i * 1.7)) for i in range(3)]
STONES += [(1.50 + i * .72, -8.90 - .06 * i, -6 + 9 * np.sin(i * 2)) for i in range(2)]
STONES += [(-.1, -9.35, 90)]
BED_S = unary_union([LineString([(-7.6, -2.2), (-7.4, -6.2), (-6.2, -8.0), (-3.4, -8.3)]).buffer(.75, 8), LineString([(3.2, -5.2), (5.6, -4.6), (7.0, -5.6)]).buffer(.75, 8)])
BED_E = rectangle(-5.0, 3.25, .8, 4.15).union(rectangle(2.7, 3.25, 5.2, 4.15)).union(rectangle(5.25, -3.0, 6.1, 3.0))


def lawn(o, m, P, z=G):
    o.poly(m, P, (0, 0, z))


def build():
    ground()
    pond()
    fireplace()
    hedges()
    planting()
    pergola()
    parasol()
    surroundings()


def ground():
    hard = unary_union([HOUSE.buffer(-.05), DECK.buffer(-.08), RIM.buffer(-.02), CIRCLE.buffer(-.01), PATH_N.buffer(-.02), rectangle(1.02, 3.2, 2.43, 4.2)])
    beds = BED_S.difference(hard)
    near = EDGE.difference(unary_union([hard, beds, BED_E]))
    o = obj('lawn', cat='ground', surface='grass', lm=.6)
    lawn(o, 'pl_lawn', near)
    b = obj('lawn_before', cat='ground', surface='grass', state='before')
    lawn(b, 'pl_lawn', beds)
    a = obj('border_soil', cat='ground', surface='grass', state='after')
    lawn(a, 'soil', beds, G + .012)
    for g in getattr(beds, 'geoms', [beds]):
        a.sweep('corten', [(-.003, -.05), (.003, -.05), (.003, .045), (-.003, .045), (-.003, -.05)], [(*p, G) for p in list(g.exterior.coords)[::-1][:-1]], closed=True)
    e = obj('house_border', cat='ground', surface='gravel')
    lawn(e, 'gravel', BED_E.difference(HOUSE), G + .004)
    f = obj('field', cat='ground', surface='grass', lm=.12)
    lawn(f, 'pl_field', Point(0, 0).buffer(150, 24).difference(EDGE), G - .01)
    p = obj('path_north', cat='ground', surface='stone')
    p.slab('paving', PATH_N, G - .05, G + .012, b=.006, back=False)
    s = obj('stepping_stones', cat='ground', surface='stone', coll=None)
    for x, y, t in STONES:
        with s.push(T(x, y, 0, t)):
            s.slab('stone', rounded(-.36, -.25, .36, .25, .03, 3), G - .04, G + .022, b=.008, back=False)


def pond():
    r = obj('pond_rim', cat='ground', surface='stone')
    line = np.array(POND.buffer(.16).exterior.coords)[:-1]
    L = LineString(np.vstack([line, line[:1]]))
    n = round(L.length / .62)
    for i in range(n):                                               # single coping stones
        a, b = i / n, (i + 1) / n
        t = [q * L.length for q in np.linspace(a, b, 4)]
        p = np.array([L.interpolate(q % L.length).coords[0] for q in t])
        d = unit(np.gradient(p, axis=0))
        m = np.c_[d[:, 1], -d[:, 0]]
        shrink = np.array([.004, 0, 0, -.004])[:, None] * d
        P = Polygon(np.vstack([p + m * .20 + shrink, (p - m * .20 + shrink)[::-1]])).buffer(0)
        r.slab('stone', P, G - .06, G + .035 + .003 * rng.random(), b=.008)
    j = obj('pond_mortar', cat='ground', surface='stone', coll=None)         # seen in the joints between the coping stones
    j.slab('pond_bed', RIM.buffer(.01).difference(POND.buffer(-.03)), G - .08, G + .018, back=False)
    b = obj('pond_basin', cat='ground', coll='mesh')
    c = np.array(POND.buffer(.02).exterior.coords)
    m = c.mean(0)
    rows = [np.c_[m + (c - m) * k, np.full(len(c), z)] for k, z in ((1., G - .03), (.985, G - .25), (.93, G - .5), (.80, G - .62))]
    b.grid('pond_bed', np.array(rows), flip=True)
    b.poly('pond_bed', Polygon(rows[-1][:, :2]), (0, 0, G - .62))
    w = obj('pond_water', cat='water', coll=None, bake=False, touch=True)
    w.poly('water', POND.buffer(.018), (0, 0, G - .065))
    block((-6.0, -11.9, G - .7), (-1.8, -10.0, G - .02))
    for i, (x, y, s) in enumerate(((-6.95, -9.5, .42), (-6.75, -9.05, .26), (-1.2, -12.75, .38), (-.82, -12.4, .22))):
        k = obj(f'boulder{i}', cat='decor', coll='box', lm=.7, touch=True)
        a, b_ = np.linspace(0, 2 * np.pi, 15), np.linspace(-.5, np.pi / 2, 8)
        q = 1 + .10 * np.sin(3 * a + i)[None] * np.cos(b_)[:, None] + .07 * np.sin(5 * a + 2 * i)[None] * np.cos(b_)[:, None]
        P = np.stack([np.cos(b_)[:, None] * np.cos(a) * s * q, np.cos(b_)[:, None] * np.sin(a) * s * .8 * q, np.sin(b_)[:, None] * s * .62 * np.ones((1, 15))], -1)
        k.grid('stone', P + (x, y, G))
    rush = [(-5.9, -10.2, G - .3), (-5.55, -9.95, G - .3), (-5.95, -10.6, G - .35), (-1.95, -11.7, G - .3), (-2.2, -11.95, G - .3), (-1.85, -11.3, G - .35)]
    grass_tuft('rushes', 'pl_grass', 1.15, .30, 7, spread=.2)
    place('rushes', [(*p, rng.uniform(0, 360), 1, rng.uniform(.8, 1.15), .8, .4) for p in rush], wind=.35)


def fireplace():
    x, y = FIRE
    o = obj('gravel_circle', cat='ground', surface='gravel')
    lawn(o, 'gravel', CIRCLE, G + .006)
    e = obj('gravel_edge', cat='ground', surface='gravel', coll=None)
    e.sweep('corten', [(0, -.06), (.006, -.06), (.006, .030), (0, .030), (0, -.06)], [(*p, G) for p in list(CIRCLE.exterior.coords)[:-1]][::-1], closed=True)
    b = obj('fire_bowl', cat='fixture', at=T(x, y, G + .006), coll='box')
    b.lathe('corten', [(0, .20), (.10, .20), (.26, .26), (.38, .38), (.415, .46), (.405, .46), (.37, .385), (.25, .275), (.09, .215), (0, .215)], seg=44)
    b.lathe('corten', [(.24, 0), (.245, .0), (.16, .235), (.155, .235), (.24, 0)], seg=36, sharp=20)
    b.lathe('embers', [(.29, .30), (.20, .335), (.10, .35), (0, .352)], seg=24)
    for i in range(5):
        a = i * 1.26 + .3
        c, s = np.cos(a), np.sin(a)
        b.cyl('log', (c * .27, s * .27, .345), (-c * .02 - s * .05, -s * .02 + c * .05, .43), .034, .030, seg=10)
    fire(x, y, G + .37, .22, .5, 9)
    for i, a in enumerate((200, 95, 330)):
        c, s = np.cos(np.radians(a)), np.sin(np.radians(a))
        garden_chair(f'fire_chair{i}', T(x + c * 1.45, y + s * 1.45, G + .006, a - 90))
    for i, (px, py) in enumerate(((1.0, -7.75), (-1.0, -9.0), (2.35, -9.45), (.62, 6.4), (2.85, 4.9))):        # low lights along the paths
        l = obj(f'path_lamp{i}', cat='lamp', at=T(px, py, G), coll='box')
        l.cyl('black', (0, 0, -.05), (0, 0, .36), .030, seg=20)
        l.cyl('bulb', (0, 0, .3595), (0, 0, .41), .024, seg=20, caps=False)
        l.cyl('black', (0, 0, .4095), (0, 0, .43), .040, seg=20, b=.004)
        light(0, 0, .385, 5, .03, on=l)
    w = obj('log_store', cat='furniture', at=T(6.55, -7.0, G, -35), touch=True, lm=.5)
    w.box('corten', (-.55, -.17, 0), (-.538, .17, 1.05), b=.002)
    w.box('corten', (.538, -.17, 0), (.55, .17, 1.05), b=.002)
    w.box('corten', (-.538, -.17, .05), (.538, .17, .062), b=.002, skip='x- x+')
    w.box('corten', (-.57, -.19, 1.05), (.57, .19, 1.062), b=.002)
    z, k = .062, 0
    while z < .92:
        x0 = -.53
        while x0 < .47:
            r = rng.uniform(.036, .054)
            r = min(r, (.535 - x0) / 2)
            w.cyl('log', (x0 + r, -.15 - .01 * rng.random(), z + .050), (x0 + r, .15, z + .050), r, r * .97, seg=9)
            x0 += 2 * r + .002
        z += .090


def garden_chair(name, at, state='common'):
    """low chair of boards, seat leaning back"""
    o = obj(name, at=at, state=state)
    for s in (-1, 1):
        x = s * .30
        o.box('timber', (x - .012, -.36, 0), (x + .012, -.27, .50), b=.004, along='z')
        o.prism('timber', Polygon([(-.40, .27), (-.40, .36), (.10, .26), (.52, .06), (.52, -.0), (.44, 0)]), (x + s * .012 + .012, 0, 0), (0, 1, 0), (0, 0, 1), .024, b=.003)
        o.box('timber', (x - .07 + s * .02, -.42, .50), (x + .07 + s * .02, .36, .522), b=.004, along='y')
        o.box('timber', (x - .012 + s * .026, .22, .18), (x + .012 + s * .026, .30, .501), b=.003, along='z', skip='z+')
    n = 5
    for i in range(n):                                              # seat boards
        t = (i + .5) / n
        y, z = -.38 + .46 * t, .365 - .155 * t
        with o.push(T(0, y, z) @ Rx(-13 - 3 * t)):
            o.box('timber', (-.295, -.044, 0), (.295, .044, .020), b=.004, along='x')
    for i in range(5):                                              # fan of the back
        a = (i - 2) * 3.2
        h = .80 - .05 * abs(i - 2)
        with o.push(T((i - 2) * .098, .13, .195) @ Rx(-24) @ Ry(a)):
            o.box('timber', (-.045, -.010, 0), (.045, .010, h), b=.004, along='z')
    with o.push(T(0, .13, .195) @ Rx(-24)):
        for z in (.10, .52):
            o.box('timber', (-.27, .009, z), (.27, .030, z + .07), b=.004, along='x')
    seat(o, 0, -.08, .31, 0)
    return o


def hedges():
    hedge('hedge', 'pl_dark', 1.0, 1.35, .7, 170, .25)
    x0, y0, x1, y1 = EDGE.bounds
    R = []
    for x in np.arange(x0 + .5, x1, 1.):
        if not .3 < x + .0 < 3.2:
            R.append((x, y1, G, 180 * (rng.random() < .5), 1.02, rng.uniform(.96, 1.05), rng.uniform(.92, 1.06), rng.uniform(-.2, .2)))
        R.append((x, y0, G, 180 * (rng.random() < .5), 1.02, rng.uniform(.96, 1.05), rng.uniform(.92, 1.06), rng.uniform(-.2, .2)))
    for y in np.arange(y0 + .5, y1, 1.):
        for x in (x0, x1):
            R.append((x, y, G, 90 + 180 * (rng.random() < .5), 1.02, rng.uniform(.96, 1.05), rng.uniform(.92, 1.06), rng.uniform(-.2, .2)))
    place('hedge', R, wind=.03, far=16)
    for a, b in (((x0 - .3, y0 - .3, G), (x1 + .3, y0 + .3, G + 1.3)), ((x0 - .3, y0, G), (x0 + .3, y1, G + 1.3)), ((x1 - .3, y0, G), (x1 + .3, y1, G + 1.3)), ((x0, y1 - .3, G), (.4, y1 + .3, G + 1.3)), ((3.1, y1 - .3, G), (x1, y1 + .3, G + 1.3))):
        block(a, b)
    p = obj('gate_posts', cat='structure')
    for x in (.94, 2.51):
        p.box('timber', (x - .05, y1 - .05, G - .05), (x + .05, y1 + .05, G + 1.25), b=.006, along='z', skip='z-')
        p.box('black', (x - .056, y1 - .056, G + 1.25), (x + .056, y1 + .056, G + 1.262), b=.003)
        s = -1 if x < 2 else 1
        for z in (.35, .95):
            p.box('timber', (min(x + s * .05, x + s * .62), y1 - .015, G + z), (max(x + s * .05, x + s * .62), y1 + .015, G + z + .09), b=.004, along='x', skip='x+' if s < 0 else 'x-')
        for k in np.arange(.10, .60, .115):
            p.box('timber', (x + s * k - .04, y1 - .036, G + .08), (x + s * k + .04, y1 - .0155, G + 1.15), b=.004, along='z')
    g = obj('garden_gate', cat='door', at=T(1.0, y1, G), coll=None, dyn=mover('gate', 'garden_gate', angle=-95))
    for z in (.18, .95):
        g.box('timber', (.012, -.016, z), (1.44, .016, z + .09), b=.004, along='x')
    for k in np.linspace(.06, 1.39, 12):
        g.box('timber', (k - .045, -.036, .08), (k + .045, -.0165, 1.12), b=.004, along='z')
    g.beam('timber', (.05, .0055, .26), (1.38, .0055, .96), .016, .07, b=.003)
    for z in (.225, .995):
        g.box('black', (-.014, .0155, z - .02), (.30, .021, z + .02), b=.001)


def planting():
    shrub('shrub_round', 'pl_shrub', 1.0, .62, 84, .36)
    shrub('shrub_bloom', 'pl_blossom', 1.25, .75, 96, .42, seed=6)
    shrub('box_ball', 'pl_dark', .62, .36, 170, .17, seed=9)
    grass_tuft('tall_grass', 'pl_grass', 1.05, .48, 13)
    flowers('lavender', 'pl_lavender', .52, .30, 16)
    tree('tree', 'pl_tree', 'pl_bark', 6.4, 2.5, 1.9, 1000, .52)
    tree('tree_tall', 'pl_birch', 'pl_bark', 8.4, 1.9, 2.3, 900, .50, .09, seed=12, balls=13)
    tree('tree_wide', 'pl_dark', 'pl_bark', 6.0, 3.3, 1.7, 1200, .56, .15, seed=23, balls=14)
    tree('small_tree', 'pl_blossom', 'pl_bark', 3.6, 1.3, 1.2, 420, .36, .055, seed=8, balls=7)
    grass_tuft('turf', 'pl_turf', .10, .10, 3, spread=.8, far=False)
    # along the house, both states
    place('box_ball', [(5.68, y, G, y * 70, 1, 1, 1, .1) for y in (-2.4, -1.2, 0, 1.2, 2.4)], wind=.03, far=14)
    place('lavender', [(x, 3.72 + .08 * np.sin(x * 9), G, x * 130, 1, 1, 1, 0) for x in np.arange(-4.7, .7, .52)], wind=.2, far=14)
    place('shrub_round', [(3.3, 3.72, G, 20, .62, .75, 1, .1), (4.3, 3.76, G, 170, .66, .82, .95, -.1)], wind=.08, far=14)
    place('tree', [(-7.6, 6.0, G, 40, 1, 1, 1, 0), (-8.0, -13.0, G, 110, .74, .72, 1, -.1)], wind=.12, far=20)
    place('tree_tall', [(7.9, -12.6, G, 200, .85, .84, 1, .1), (8.2, 6.6, G, 70, .75, .7, 1, 0)], wind=.15, far=20)
    place('shrub_bloom', [(-8.6, -9.0, G, 0, 1.05, 1.1, 1, 0), (8.6, -3.2, G, 90, 1, 1, 1, .1), (8.5, 1.6, G, 210, 1.1, 1.15, .96, -.1), (-8.6, 2.2, G, 33, 1.1, 1.1, 1, 0), (6.4, 8.3, G, 140, 1, 1, 1, 0), (-3.0, 8.4, G, 300, 1, 1.1, 1, 0)], wind=.08, far=16)
    place('shrub_round', [(-8.5, -7.5, G, 60, 1.1, 1.05, 1, 0), (8.6, -1.4, G, 10, 1, 1, .98, .1), (8.7, 3.4, G, 100, 1.1, 1.0, 1, 0), (-8.7, 3.9, G, 80, 1, .9, 1, 0), (8.6, -8.9, G, 80, 1.1, 1.0, 1, 0), (-4.7, 8.5, G, 80, 1.1, 1.1, 1, 0)], wind=.08, far=16)
    # new borders
    hard = unary_union([DECK, RIM, CIRCLE, HOUSE]).buffer(.35)
    inner = BED_S.buffer(-.30)
    place('tall_grass', rows_in(inner, 1.45, G, (.85, 1.15), seed=3, avoid=hard), 'after', wind=.4, far=14)
    a = rows_in(inner, 1.45, G, (.9, 1.15), seed=8, avoid=hard)
    place('lavender', [(x + .6, y + .45, *r) for x, y, *r in a if inner.contains(Point(x + .6, y + .45)) and not hard.contains(Point(x + .6, y + .45))], 'after', wind=.25, far=14)
    place('box_ball', [(-7.5, -4.0, G, 10, 1.2, 1.2, 1, 0), (-6.9, -7.4, G, 90, 1.0, 1.0, 1, 0), (4.2, -5.0, G, 50, 1.15, 1.15, 1, 0), (6.8, -5.3, G, 200, .95, .95, 1, 0)], 'after', wind=.03, far=14)
    place('small_tree', [(-7.7, -5.6, G, 10, 1, 1, 1, 0), (6.0, -4.75, G, 130, .92, .95, 1, .1)], 'after', wind=.15, far=18)
    # blades on the lawn close to where people walk
    hard = unary_union([HOUSE.buffer(.95), DECK, RIM, CIRCLE.buffer(.12), PATH_N.buffer(.07), *[Point(x, y).buffer(.42) for x, y, _ in STONES]])
    area = EDGE.buffer(-.35).intersection(rectangle(-9.2, -14.2, 9.2, 9.0))
    place('turf', rows_in(area.difference(BED_S.buffer(.03)), .16, G, (.8, 1.35), (.85, 1.1), .3, 5, avoid=hard), wind=.1, far=11)
    place('turf', rows_in(BED_S.buffer(.03), .16, G, (.8, 1.35), (.85, 1.1), .3, 6, avoid=hard), 'before', wind=.1, far=11)


def pergola():
    """new shade over the deck"""
    o = obj('pergola', cat='structure', state='after', coll=[((x - .06, y - .06, -.05), (x + .06, y + .06, 2.4)) for x in (-4.85, -.75) for y in (-6.35, )])
    z = 2.30
    for x in (-4.85, -2.80, -.75):
        o.box('timber', (x - .06, -6.41, -.05), (x + .06, -6.29, z), b=.006, along='z', skip='z-')
        o.box('black', (x - .075, -6.425, -.05), (x + .075, -6.275, -.035), b=.003, skip='z-')
    for y in (-6.35, -3.33):
        o.box('timber', (-5.10, y - .035, z), (-.50, y + .035, z + .18), b=.006, along='x')
    for i, x in enumerate(np.arange(-4.95, -.6, .43)):
        o.box('timber', (x - .025, -6.75, z + .1805), (x + .025, -3.32, z + .31), b=.004, along='y')
    for y in np.arange(-6.55, -3.45, .155):
        o.box('timber', (-5.05, y - .018, z + .311), (-.55, y + .018, z + .345), b=.003, along='x')
    for x, s in ((-4.85, 1), (-.75, -1)):
        o.beam('timber', (x + s * .03, -6.35, z - .52), (x + s * .52, -6.35, z + .02), .055, .055, b=.004)
    from kit.plants import card, leaf
    leaf('pl_shrub')
    with proto('climber'):
        v = obj('climber', cat='plant')
        for i in range(30):
            a = rng.uniform(0, 6.3)
            d = np.array([np.cos(a), np.sin(a), rng.uniform(.0, .8)])
            p = np.array([np.cos(a) * .07, np.sin(a) * .07, rng.uniform(.05, 1.0)])
            card(v, 'pl_shrub', p, unit(d), unit(np.cross(d, (0, 0, 1))), .30, .30, unit(d + (0, 0, .5)), bend=.1)
        v.tube('pl_bark', smooth([(.05, 0, 0), (.0, .055, .33), (-.055, 0, .66), (0, -.055, 1.02)], 5), .010, seg=6, caps=False)
    with proto('climber_top'):                                       # shoots that lie on the beams
        v = obj('climber_top', cat='plant')
        for i in range(26):
            a = rng.uniform(0, 6.3)
            d = np.array([np.cos(a), np.sin(a), rng.uniform(-.25, .45)])
            p = np.array([rng.uniform(-.32, .32), rng.normal(0, .12), rng.uniform(.03, .13)])
            card(v, 'pl_shrub', p, unit(d), unit(np.cross(d, (0, 0, 1))), .30, .30, unit(d + (0, 0, 1.)), bend=.1)
        v.tube('pl_bark', smooth([(-.36, -.04, .02), (-.12, .05, .035), (.12, -.05, .03), (.36, .04, .02)], 5), .010, seg=6, caps=False)
    P = [(-4.85, -6.35, -.05 + .85 * k, 77 * k, 1, .9, 1, 0) for k in range(3)] + [(-.75, -6.35, -.05 + .85 * k, 50 + 77 * k, 1, .9, 1, 0) for k in range(3)]
    place('climber', P, 'after', wind=.12, far=16, touch=True)
    P = [(x, y + .1 * np.sin(x * 7), 2.60, 25 * np.sin(x * 5), 1.15, 1., 1, 0) for y, d in ((-6.35, .42), (-5.75, .75)) for x in np.arange(-4.9, -.6, d)]
    place('climber_top', P, 'after', wind=.12, far=16, touch=True)
    sofa('deck_sofa', None, T(-4.55, -4.85, -.05, 90), 1.9, .86, 'linen', 'after', 2, ((-.55, 'cushion_green', 9),))
    round_table('deck_table', None, T(-3.35, -4.85, -.05), .40, .36, 'oak', 'after')
    on_table('deck_bowl', None, T(-3.30, -4.80, .31), 'bowl', 'after')
    garden_chair('deck_chair0', T(-2.15, -5.35, -.05, -75), 'after')
    garden_chair('deck_chair1', T(-2.10, -4.25, -.05, -105), 'after')
    l = obj('pergola_lights', cat='lamp', state='after', coll=None, touch=True, lm=.5)
    for y in (-5.75, -4.35):
        x = np.linspace(-4.85, -.75, 41)
        z = 2.46 - .22 * np.sin(np.linspace(0, 3, 41) * np.pi)**2
        l.tube('black', np.c_[x, np.full(41, y), z], .0035, seg=6, caps=False)
        for i in range(3, 41, 5):
            l.lathe('bulb', [(0, -.075), (.016, -.068), (.024, -.048), (.018, -.026), (.010, -.015), (0, -.012)], (x[i], y, z[i]), 12)
            if i % 10 == 3:
                light(x[i], y, z[i] - .10, 3.2, .03, state='after')


def parasol():
    """today: table, two chairs and a parasol"""
    X, Y = -3.6, -5.1
    t = round_table('deck_table_now', None, T(X, Y, -.05), .42, .72, 'oak', 'before')
    for i, (dx, dy, a) in enumerate(((-.72, .1, 86), (.74, -.05, -92))):
        chair(f'deck_chair_now{i}', None, T(X + dx, Y + dy, -.05, a), 'before')
    px, py = X, Y - .95
    f = obj('parasol_foot', cat='furniture', at=T(px, py, -.05), state='before', coll='box')
    f.cyl('basalt', (0, 0, 0), (0, 0, .07), .26, seg=36, b=.008)
    f.cyl('oak', (0, 0, .069), (0, 0, 2.42), .021, seg=16, b=.003)
    c = obj('parasol_open', cat='furniture', at=T(px, py, 2.36), state='before', coll=None, dyn=mover('umbrella', 'parasol', part='open'), touch=True)
    n = 8
    R, H = 1.45, .42
    a = np.linspace(0, 2 * np.pi, n * 4 + 1)
    for up in (0, 1):
        rows = []
        for k in np.linspace(0.015, 1, 7):
            rib = 1 - .035 * (1 - np.abs(((a / (2 * np.pi) * n) % 1) * 2 - 1)) * k
            rows.append(np.c_[np.cos(a) * R * k * rib, np.sin(a) * R * k * rib, np.full(len(a), -H * k**1.25) + (.0 if up else -.004)])
        c.grid('sheet', np.array(rows)[::-1] if up else np.array(rows))
    for i in range(n):
        b = 2 * np.pi * i / n
        c.tube('oak', [(np.cos(b) * R * k, np.sin(b) * R * k, -H * k**1.25 - .012) for k in np.linspace(.02, .98, 6)], .006, seg=6)
    g = obj('parasol_folded', cat='furniture', at=T(px, py, 2.36), state='before', coll=None, dyn=mover('umbrella', 'parasol', part='folded'), touch=True)
    a = np.linspace(0, 2 * np.pi, 33)
    g.grid('sheet', np.array([np.c_[np.cos(a) * r * (1 + .18 * np.sin(8 * a)), np.sin(a) * r * (1 + .18 * np.sin(8 * a)), np.full(33, z)] for r, z in ((.105, -1.35), (.10, -1.1), (.075, -.6), (.045, -.1), (.01, .02))]))


def surroundings():
    """groups of trees with gaps, shrubs between them and low hills, so that the horizon is soft and never a row"""
    kinds, trees, bushes = ('tree', 'tree_tall', 'tree_wide'), {}, []
    for _ in range(30):
        a, d = rng.uniform(0, 2 * np.pi), rng.uniform(30, 125)
        south = abs(np.degrees(a) % 360 - 283)
        if south < 16 or d < 45 and south < 40:                         # leave a view to the south
            continue
        main = kinds[rng.integers(3)]
        for _ in range(rng.integers(2, 8)):
            x, y = np.cos(a) * d + rng.normal(0, 7), np.sin(a) * d + rng.normal(0, 7)
            if np.hypot(x, y) < 24 or 9 < y < 15.5:
                continue
            s = rng.uniform(.8, 1.5)
            trees.setdefault(main if rng.random() < .6 else kinds[rng.integers(3)], []).append(
                (x, y, G - .1, rng.uniform(0, 360), s, s * rng.uniform(.88, 1.15), rng.uniform(.72, 1.02), rng.uniform(-.35, .35)))
        for _ in range(rng.integers(1, 5)):
            x, y, s = np.cos(a) * d + rng.normal(0, 9), np.sin(a) * d + rng.normal(0, 9), rng.uniform(1.2, 2.6)
            if np.hypot(x, y) > 22 and not 9 < y < 15.5:
                bushes.append((x, y, G - .1, rng.uniform(0, 360), s, s * rng.uniform(.7, 1.1), rng.uniform(.72, .95), rng.uniform(-.3, .3)))
    for k, R in trees.items():
        place(k, R, wind=.1, far=20)
    place('shrub_round', bushes, wind=.05, far=16)
    # hills: a ring that rises behind the field, wooded on top
    a = np.linspace(0, 2 * np.pi, 145)
    top = 11 + 5 * np.sin(a * 3 + 1) + 3.5 * np.sin(a * 7 + .4) + 1.5 * np.sin(a * 17)
    wood = .5 + .5 * np.sin(a * 72) * np.sin(a * 31 + 1)
    ring = lambda r, z: np.c_[np.cos(a) * r, np.sin(a) * r, np.broadcast_to(z, len(a))]
    h = obj('hills', cat='ground', lm=.12, coll=None)
    h.grid('hill_meadow', np.array([ring(145, G - .6), ring(210, top * .22), ring(290, top * .62)]), flip=True)
    h.grid('hill_wood', np.array([ring(289, top * .60), ring(292, top * .62 + 5 + 2 * wood), ring(380, top + 7 + 3 * wood), ring(420, top)]), flip=True)
    r = obj('lane', cat='ground', surface='gravel', lm=.4)
    r.poly('gravel', rectangle(-60, 10.6, 60, 13.6), (0, 0, G + .004))
    r.poly('gravel', rectangle(1.0, 9.2, 2.45, 10.6), (0, 0, G + .004))
