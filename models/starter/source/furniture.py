"""Furniture and lamps. Every piece is built with its back to +y and its front to -y, then turned into place."""
from kit import *

rng = np.random.default_rng(11)


def legs(o, m, w, d, h, r=.018, inset=.06, r1=None, z=0.):
    for x in (-w / 2 + inset, w / 2 - inset):
        for y in (-d / 2 + inset, d / 2 - inset):
            o.cyl(m, (x, y, z), (x, y, z + h), r1 or r, r, seg=14, b=.003)


# ---------------------------------------------------------------- living
def sofa(name, room, at, w=2.1, d=.92, m='sofa', state='common', seats=3, pillows=()):
    o = obj(name, room, at=at, state=state)
    legs(o, 'black', w, d, .13, .016)
    o.box(m, (-w / 2 + .015, -d / 2 + .02, .125), (w / 2 - .015, d / 2 - .01, .27), b=.02)
    a = .15
    for s in (-1, 1):
        o.cushion(m, (s * (w / 2 - a / 2), 0, .39), (a, d, .46), r=.045, crown=(.006, .006, .012), n=8)
    o.cushion(m, (0, d / 2 - .09, .50), (w - 2 * a + .01, .18, .58), r=.05, crown=(0, .01, .01), n=9)
    k = (w - 2 * a) / seats
    for i in range(seats):
        x = -w / 2 + a + k * (i + .5)
        o.cushion(m, (x, -.085, .355), (k - .008, d - .20, .17), r=.045, crown=(.004, .006, .022), sag=.008, wrinkle=.002)
        with o.push(T(x, d / 2 - .27, .635) @ Rx(-13)):
            o.cushion(m, (0, 0, 0), (k - .012, .17, .42), r=.07, crown=(.008, .035, .01), wrinkle=.002)
        seat(o, x, -.12, .44, 0)
    for x, mm, turn in pillows:
        with o.push(T(x, d / 2 - .40, .625, turn) @ Rx(-24)):
            o.cushion(mm, (0, 0, 0), (.44, .13, .44), r=.055, crown=(.0, .035, .0), wrinkle=.003)
    return o


def armchair(name, room, at):
    o = obj(name, room, at=at)
    w, d = .74, .76
    for s in (-1, 1):                                                   # frame of bent wood
        x = s * (w / 2 - .02)
        o.sweep('oak', rect_profile(.036, .028), smooth([(x, -d / 2 + .06, 0), (x, -d / 2 + .03, .30), (x, -d / 2 + .09, .53), (x, 0, .555), (x, d / 2 - .06, .53), (x, d / 2 - .02, 0)], 6), up=(s, 0, 0))
    for y, z in ((-d / 2 + .04, .30), (d / 2 - .03, .24)):
        o.beam('oak', (-w / 2 + .02, y, z), (w / 2 - .02, y, z), .05, .028, b=.005)
    with o.push(T(0, -.02, .345) @ Rx(-6)):
        o.cushion('leather', (0, 0, 0), (w - .12, .62, .13), r=.05, crown=(.0, .006, .025), sag=.010)
        o.box('oak', (-w / 2 + .05, -.33, -.084), (w / 2 - .05, .34, -.062), b=.004, along='x')
    for s in (-1, 1):
        o.beam('oak', (s * (w / 2 - .035), .315, .23), (s * (w / 2 - .035), .475, .92), .024, .034, b=.004)
    with o.push(T(0, .305, .66) @ Rx(-13)):
        o.cushion('leather', (0, 0, 0), (w - .12, .12, .60), r=.05, crown=(0, .025, .01))
    for z in (.42, .78):
        o.beam('oak', (-w / 2 + .035, .378 + (z - .5) * .23, z), (w / 2 - .035, .378 + (z - .5) * .23, z), .024, .05, b=.005)
    seat(o, 0, -.03, .42, 0)
    return o


def rect_profile(w, h):
    return [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2), (-w / 2, -h / 2)]


def round_table(name, room, at, r=.42, h=.38, m='walnut', state='common'):
    o = obj(name, room, at=at, state=state)
    o.lathe(m, [(0, h - .028), (r - .03, h - .028), (r, h - .010), (r, h - .004), (r - .004, h), (0, h)], seg=48, sharp=30)
    for i in range(3):
        a = i * 2 * np.pi / 3 + .5
        o.cyl('black', (np.cos(a) * r * .78, np.sin(a) * r * .78, 0), (np.cos(a) * r * .60, np.sin(a) * r * .60, h - .026), .012, .015, seg=12)
    return o


def on_table(name, room, at, what, state='common'):
    """small things: books, bowl, vase, cup"""
    o = obj(name, room, 'decor', at=at, state=state, coll=None)
    if what == 'books':
        z = 0
        for i, (m, w, d, t) in enumerate((('book_b', .24, .17, .028), ('book_c', .21, .15, .022), ('book_a', .18, .13, .018))):
            with o.push(T(0, 0, z, 9 * i - 6)):
                o.box(m, (-w / 2, -d / 2, 0), (w / 2, d / 2, .003), b=.001)
                o.box('white', (-w / 2 + .004, -d / 2 + .004, .003), (w / 2, d / 2 - .004, t - .003), skip='z- z+')
                o.box(m, (-w / 2, -d / 2, t - .003), (w / 2, d / 2, t), b=.001)
                o.box(m, (-w / 2 - .002, -d / 2, 0), (-w / 2 + .002, d / 2, t))
            z += t
    elif what == 'bowl':
        o.lathe('clay', [(0, 0), (.05, 0), (.055, .006), (.13, .055), (.145, .075), (.138, .075), (.12, .052), (.05, .014), (0, .012)], seg=32)
        for x, y, z, m in ((-.04, .02, .05, 'cushion_rust'), (.045, .03, .05, 'cushion_green'), (.0, -.05, .05, 'cushion_rust'), (.01, .01, .088, 'cushion_green')):
            o.lathe('fruit_a' if m == 'cushion_rust' else 'fruit_b', [(0, -.034), (.022, -.028), (.036, -.004), (.032, .02), (.012, .031), (0, .027)], (x, y, z + .01), seg=14)
    elif what == 'vase':
        o.lathe('ceramic', [(0, 0), (.045, 0), (.062, .04), (.066, .09), (.045, .15), (.026, .19), (.030, .215), (.024, .215), (.020, .19), (.03, .16), (0, .15)], seg=28)
        for i in range(7):
            a, b = rng.uniform(0, 6.3), rng.uniform(.05, .17)
            p = smooth([(0, 0, .149), (np.cos(a) * b * .3, np.sin(a) * b * .3, .33), (np.cos(a) * b, np.sin(a) * b, .44 + .1 * rng.random())], 4)
            o.tube('book_c', p, .0018, seg=5, caps=False)
            o.lathe('book_c', [(0, -.01), (.012, 0), (.014, .02), (.007, .045), (0, .055)], p[-1], seg=8)
    elif what == 'cup':
        o.lathe('ceramic', [(0, 0), (.07, 0), (.075, .010), (.03, .008), (.03, .012), (.040, .065), (.036, .065), (.026, .018), (0, .016)], seg=24)
    return o


def sideboard_tv(room):
    o = obj('sideboard', room, at=T(.55, -1.2, 0, -90))
    w, d, h = 2.1, .38, .46
    o.box('oak', (-w / 2, -d / 2, .12), (w / 2, d / 2, h), b=.004, along='x')
    for i in range(3):
        x0, x1 = -w / 2 + .02 + i * (w - .04) / 3, -w / 2 + .02 + (i + 1) * (w - .04) / 3
        o.box('oak', (x0 + .003, -d / 2 - .018, .145), (x1 - .003, -d / 2 - .001, h - .03), b=.003, along='x')
        o.box('black', ((x0 + x1) / 2 - .06, -d / 2 - .026, h - .055), ((x0 + x1) / 2 + .06, -d / 2 - .017, h - .045), b=.002)
    legs(o, 'black', w, d, .12, .012, .07)
    t = obj('tv', room, 'fixture', at=T(.749, -1.2, 1.02, -90), coll=None)
    t.box('black', (-.635, -.035, -.37), (.635, .0, .37), b=.005)
    t = obj('tv_screen', room, 'electronics', at=T(.749, -1.2, 1.02, -90), coll=None)
    t.screen('tv_screen', (-.62, -.0365, -.35), (1.24, 0, 0), (0, 0, .70))
    on_table('vase', room, T(.55, -.42, .46), 'vase')
    on_table('books_sideboard', room, T(.55, -2.0, .46, 80), 'books')


def curtain(name, room, x0, x1, y, side, m='curtain', top=2.42, z=.02):
    """gathered cloth hanging along x at y"""
    o = obj(name, room, 'decor', coll=None, touch=True)
    n = max(12, int((x1 - x0) / .018))
    x = np.linspace(x0, x1, n)
    ph = rng.uniform(0, 6)
    w = np.sin((x - x0) / .115 * 2 * np.pi + ph) + .35 * np.sin((x - x0) / .043 * 2 * np.pi + 1)
    P = np.stack([np.stack([x, y + w * a, np.full(n, h)], 1) for h, a in ((z, .038), (.6, .034), (1.4, .030), (top - .05, .022), (top, .018))])
    o.grid(m, P, flip=side > 0)                                    # front into the room (side 1: the room lies north)
    return o


def rod(name, room, x0, x1, y, z=2.44, wall=.1):
    o = obj(name, room, 'decor', coll=None, lm=.6)
    o.cyl('black', (x0, y, z), (x1, y, z), .011, seg=12)
    for x in (x0, x1):
        o.lathe('black', [(0, -.02), (.018, -.008), (.018, .008), (0, .02)], (x, y, z), 14)
    for x in np.linspace(x0 + .12, x1 - .12, 3):
        o.beam('black', (x, y, z), (x, y - wall, z), .014, .010)


def living(R='living'):
    a = obj('rug_living', R, 'floor', surface='carpet', coll=None, lm=.8)
    with a.push(T(-.62, -1.2, 0, 90)):
        a.slab('rug', rounded(-1.2, -.85, 1.2, .85, .01), 0, .011, b=.004, back=False)
    sofa('sofa', R, T(-2.12, -1.2, 0, 90), pillows=((-.68, 'cushion_rust', 8), (.66, 'cushion_green', -10)))
    armchair('armchair', R, T(-.85, .30, 0, -28))
    round_table('coffee_table', R, T(-.62, -1.12, .011))
    round_table('side_table', R, T(-2.35, -2.52, 0), .22, .52, 'oak')
    on_table('books_table', R, T(-.72, -1.22, .391, 20), 'books')
    on_table('cup_table', R, T(-.44, -.98, .391), 'cup')
    sideboard_tv(R)
    f = obj('floor_lamp', R, 'lamp', at=T(-2.32, .17, 0), coll=[((-.15, -.15, 0), (.15, .15, 1.6))])
    f.cyl('black', (0, 0, 0), (0, 0, .02), .14, seg=32, b=.004)
    f.cyl('black', (0, 0, .018), (0, 0, 1.40), .010, seg=12)
    shade(f, (0, 0, 1.32), .13, .19, .27)
    light(0, 0, 1.45, 26, .06, on=f)
    s = obj('bookshelf', R, lm=.55, at=T(.57, 2.42, 0, -90))
    w, d, h = .96, .32, 2.0
    for x in (-w / 2, w / 2 - .022):
        s.box('oak', (x, -d / 2, 0), (x + .022, d / 2, h), b=.002, along='z')
    s.box('oak', (-w / 2 + .02, d / 2 - .012, .06), (w / 2 - .02, d / 2 - .002, h - .01), along='z', skip='x- x+ y+ z-')
    for i, z in enumerate(np.linspace(.06, h - .025, 6)):
        s.box('oak', (-w / 2 + .022, -d / 2 + .004, z), (w / 2 - .022, d / 2 - .010, z + .022), b=.002, skip='x- x+', along='x')
        if i == 5:
            continue
        x = -w / 2 + .035
        stop = w / 2 - (.06 if i % 2 else .30)
        while x < stop:
            t, hh, dd = rng.uniform(.016, .045), rng.uniform(.19, .29), rng.uniform(.14, .21)
            s.box(rng.choice(['book_a', 'book_b', 'book_c', 'cabinet', 'white']), (x, d / 2 - .03 - dd, z + .0215), (x + t - .001, d / 2 - .03, z + .022 + hh), b=.003, along='z')
            x += t + .001
        if i % 2 == 0:
            s.lathe('clay' if i else 'ceramic', [(0, 0), (.05, 0), (.075, .05), (.06, .12), (.03, .15), (.035, .17), (.028, .17), (0, .15)], (w / 2 - .14, 0, z + .022), 24)
    rod('curtain_rod', R, -4.75, -.35, -2.86)
    curtain('curtain_left', R, -4.74, -4.36, -2.86, 1)
    curtain('curtain_right', R, -.74, -.36, -2.86, 1)
    pot_plant('ficus', R, .38, -2.6, 0, 1.45, .40)
    picture_('picture_living', R, T(.748, .52, 1.55, -90), 'art')
    k = obj('light_switches', R, 'fixture', coll=None, lm=.5)
    k.box('white', (.738, .775, 1.06), (.751, .855, 1.14), b=.003)
    k.box('white', (.734, .795, 1.075), (.739, .835, 1.125), b=.001)


def shade(o, c, r1, r0, h, m='shade'):
    """cloth lamp shade, open below and above, with a bulb"""
    x, y, z = c
    o.lathe(m, [(r0, z), (r1, z + h), (r1 - .004, z + h), (r0 - .004, z), (r0, z)], (x, y, 0), 40, sharp=20)
    o.lathe('bulb', [(0, z + .07), (.02, z + .075), (.032, z + .10), (.026, z + .135), (.013, z + .155), (.013, z + .17), (0, z + .17)], (x, y, 0), 16)
    o.cyl('black', (x, y, z + .165), (x, y, z + h), .008, seg=8)
    for i in range(3):
        a = i * 2 * np.pi / 3
        o.tube('black', [(x, y, z + h - .02), (x + np.cos(a) * (r1 - .003), y + np.sin(a) * (r1 - .003), z + h - .02)], .002, seg=5, caps=False)


def pendant(name, room, x, y, z, power=38, r=.24, m='black', ceiling=2.6):
    o = obj(name, room, 'lamp', at=T(x, y, 0), coll=None)
    o.lathe(m, [(r, z), (r - .015, z + .06), (r * .62, z + .16), (.05, z + .215), (.03, z + .25), (0, z + .25)], seg=44, sharp=60)
    o.lathe('white', [(0, z + .243), (.028, z + .243), (.045, z + .208), (r * .62 - .006, z + .152), (r - .021, z + .056), (r - .005, z), (r, z)], seg=44, sharp=60)
    o.lathe('bulb', [(0, z + .035), (.030, z + .045), (.045, z + .08), (.035, z + .12), (.018, z + .15), (.018, z + .24)], seg=18)
    o.cyl('black', (0, 0, z + .245), (0, 0, ceiling), .003, seg=8, caps=False)
    o.cyl(m, (0, 0, ceiling - .025), (0, 0, ceiling), .05, seg=28, b=.004)
    light(0, 0, z + .02, power, .07, on=o)
    return o


def spot(name, room, x, y, power=16, z=2.6):
    o = obj(name, room, 'lamp', at=T(x, y, z), coll=None, lm=.6)
    o.lathe('white', [(.034, 0), (.034, -.002), (.040, -.008), (.052, -.006), (.052, 0)], seg=28)
    o.disc('bulb', (0, 0, -.0025), (0, 0, -1), .034, 20)
    light(0, 0, -.02, power, .06, kind='disc', on=o)


def picture_(name, room, at, m, w=.6, h=.8):
    o = obj(name, room, 'decor', at=at, coll=None)
    for a, b, c, d, s in ((-w / 2 - .05, w / 2 + .05, h / 2 + .03, h / 2 + .05, ''), (-w / 2 - .05, w / 2 + .05, -h / 2 - .05, -h / 2 - .03, ''),
                          (-w / 2 - .05, -w / 2 - .03, -h / 2 - .03, h / 2 + .03, 'z- z+'), (w / 2 + .03, w / 2 + .05, -h / 2 - .03, h / 2 + .03, 'z- z+')):
        o.box('oak', (a, -.03, c), (b, 0, d), b=.002, skip=s)
    o.rect('white', (-w / 2 - .031, -.012, -h / 2 - .031), (w + .062, 0, 0), (0, 0, h + .062))
    o.rect(m, (-w / 2, -.014, -h / 2), (w, 0, 0), (0, 0, h))


def pot_plant(name, room, x, y, z, h, r, leaves='pl_dark', state='common', pot='ceramic'):
    a = obj(name + '_pot', room, 'decor', at=T(x, y, z), state=state, coll='box')
    q = min(.17, r * .42)
    a.lathe(pot, [(0, 0), (q * .72, 0), (q * .78, .01), (q, q * 1.7), (q * .93, q * 1.7), (q * .90, q * 1.55), (0, q * 1.55)], seg=32)
    a.disc('soil', (0, 0, q * 1.57), (0, 0, 1), q * .905, 24)
    from kit.plants import crown, leaf
    o = obj(name, room, 'plant', at=T(x, y, z), state=state, coll=None, touch=True)
    leaf(leaves)
    b = q * 1.55
    c = np.array([0, 0, b + (h - b) * .62])
    for i in range(4):
        s = 2 * np.pi * i / 4 + .4
        o.tube('pl_bark', smooth([(np.cos(s) * .02, np.sin(s) * .02, b - .02), (np.cos(s) * .05, np.sin(s) * .05, b + (h - b) * .3), (np.cos(s) * r * .4, np.sin(s) * r * .4, c[2])], 4), .010, seg=7, caps=False)
    crown(o, leaves, c, (r, r, (h - b) * .42), 46, .36 if h > 1 else .22, 4, lean=.4, low=-.7)


# ---------------------------------------------------------------- kitchen
def fronts(o, x0, x1, z0, z1, y, n, m='cabinet', grip=True, rows=1):
    """n doors or drawers side by side on a front at y (looking to -y)"""
    w = (x1 - x0) / n
    for i in range(n):
        for j in range(rows):
            a, b = x0 + w * i + .0015, x0 + w * (i + 1) - .0015
            c, d = z0 + (z1 - z0) * j / rows + .0015, z0 + (z1 - z0) * (j + 1) / rows - .0015
            o.box(m, (a, y - .020, c), (b, y - .001, d), b=.002, along='x' if rows > 1 else 'z')
            if grip:
                k = .5 * min(.32, (b - a) * .5)
                if rows > 1:
                    o.tube('metal', [((a + b) / 2 - k, y - .042, d - .045), ((a + b) / 2 + k, y - .042, d - .045)], .005, seg=8)
                    for q in (-.8, .8):
                        o.cyl('metal', ((a + b) / 2 + k * q, y - .042, d - .045), ((a + b) / 2 + k * q, y - .019, d - .045), .004, seg=6, caps=False)
                else:
                    x = b - .035 if i % 2 == 0 else a + .035
                    p, q = (d - .22, d - .05) if z0 < 1 else (c + .05, c + .22)
                    o.tube('metal', [(x, y - .042, p), (x, y - .042, q)], .005, seg=8)
                    for zz in (p + .02, q - .02):
                        o.cyl('metal', (x, y - .042, zz), (x, y - .019, zz), .004, seg=6, caps=False)


def kitchen(R='living'):
    # north wall: x -4.95 .. -1.95 counter, then a tall fridge; west wall: short arm towards the room
    N, W = 2.95, -4.95
    o = obj('kitchen_north', R, coll=[((W, N - .62, 0), (-1.90, N, .91))])
    o.box('black', (W + .60, N - .54, 0), (-1.91, N - .01, .10), skip='z-')
    o.box('white', (W + .01, N - .58, .10), (-1.905, N - .002, .87), skip='y+ z+')
    fronts(o, W + .62, -3.30, .105, .865, N - .58, 1, rows=3)
    fronts(o, -3.30, -2.15 - .0, .105, .865, N - .58, 2)
    fronts(o, -2.15, -1.905, .105, .865, N - .58, 1)
    a = obj('kitchen_west', R, coll=[((W, 1.05, 0), (W + .62, N - .5, .91))], at=T(W, 0, 0, 90))
    # in its own frame: x = north, front towards the room (-y = east)
    a.box('black', (1.07, -.54, 0), (2.36, -.01, .10), skip='z-')
    a.box('white', (1.055, -.58, .10), (2.355, -.002, .87), skip='y+ z+')
    fronts(a, 1.06, 1.66, .105, .72, -.58, 1, m='steel_door', grip=False)
    a.box('steel', (1.063, -.60, .725), (1.657, -.581, .865), b=.003, along='x')
    a.tube('metal', [(1.12, -.645, .675), (1.60, -.645, .675)], .008, seg=10)
    for q in (1.15, 1.57):
        a.cyl('metal', (q, -.645, .675), (q, -.599, .675), .006, seg=8, caps=False)
    for q in (1.13, 1.21, 1.51, 1.59):
        a.cyl('metal', (q, -.60, .795), (q, -.622, .795), .017, .015, seg=18, b=.002)
    a.box('black', (1.29, -.6025, .765), (1.43, -.599, .825))
    fronts(a, 1.66, 2.345, .105, .865, -.58, 1, rows=3)
    # worktop in one piece with cut-out for the sink
    t = obj('worktop', R, coll=None, surface=None)
    L = Polygon([(W + .001, 1.04), (W + .625, 1.04), (W + .625, N - .625), (-1.90, N - .625), (-1.90, N - .001), (W + .001, N - .001)])
    sink = rounded(-3.06, N - .50, -2.50, N - .13, .04, 5)
    t.slab('worktop', L.difference(sink), .87, .91, b=.003)
    s = obj('sink', R, 'fixture', coll=None, touch=True)
    r = np.array(sink.exterior.coords)
    c = r.mean(0)
    ring = lambda k, z: np.c_[c + (r - c) * k, np.full(len(r), z)]
    s.grid('steel', np.stack([ring(1.0, .875), ring(.995, .74), ring(.96, .715)]), flip=True)
    s.poly('steel', Polygon(ring(.962, 0)[:, :2]), (0, 0, .7155))
    s.cyl('metal', (*c, .714), (*c, .719), .035, seg=20)
    f = obj('tap', R, 'fixture', coll=None)
    x, y = c[0], N - .075
    f.cyl('metal', (x, y, .909), (x, y, .935), .024, seg=20, b=.003)
    f.tube('metal', np.vstack([[(x, y, .93), (x, y, 1.12)], [(x, y - .075 + .075 * np.cos(q), 1.14 + .075 * np.sin(q)) for q in np.linspace(.2, np.pi, 10)], [(x, y - .15, 1.10)]]), .010, seg=12)
    f.tube('metal', [(x + .008, y, .955), (x + .085, y, .975)], .006, seg=8)
    h = obj('hob', R, 'fixture', coll=None)
    h.box('black', (W + .07, 1.10, .9095), (W + .56, 1.62, .916), b=.002)
    for x, y, r_ in ((W + .20, 1.23, .075), (W + .42, 1.24, .09), (W + .21, 1.49, .09), (W + .43, 1.48, .075)):
        h.lathe('metal', [(r_ + .004, .9158), (r_ + .002, .9166), (r_, .9158)], (x, y, 0), 32)
    p = obj('pot', R, 'decor', coll=None)
    p.lathe('steel', [(0, .917), (.085, .917), (.09, .925), (.09, 1.03), (.094, 1.033), (.086, 1.033), (.086, .93), (0, .925)], (W + .21, 1.49, 0), 32)
    p.lathe('steel', [(.092, 1.034), (.05, 1.047), (0, 1.05)], (W + .21, 1.49, 0), 32)
    p.lathe('black', [(0, 1.048), (.012, 1.05), (.018, 1.065), (.012, 1.075), (0, 1.076)], (W + .21, 1.49, 0), 16)
    # tiles behind the counter
    b = obj('backsplash', R, 'structure', coll=None)
    z0, z1 = .9105, 1.48
    win = rectangle(-2.75 - .75 - .078, 1.12 - .078, -2.75 + .75 + .078, 3)
    b.poly('zellige', rectangle(W, z0, -1.90, z1).difference(win), (0, N - .008, 0), (1, 0, 0), (0, 0, 1))
    b.rect('zellige', (W + .008, 1.04, z0), (0, N - 1.048, 0), (0, 0, z1 - z0))
    b.box('white', (W, 1.030, z0), (W + .010, 1.0405, z1), exact=True)
    # shelf on the west wall with dishes, hood
    d = obj('kitchen_shelf', R, 'decor', coll=None)
    d.box('oak', (W + .001, 1.80, 1.52), (W + .26, 2.90, 1.555), b=.003, along='y')
    for y in (1.95, 2.75):
        d.box('black', (W + .008, y - .01, 1.40), (W + .014, y + .01, 1.52))
        d.box('black', (W + .008, y - .01, 1.512), (W + .24, y + .01, 1.5205))
    for i, y in enumerate((1.93, 2.06, 2.19)):
        d.lathe('ceramic', [(0, 0), (.03, 0), (.045, .02), (.05, .075), (.046, .075), (.04, .022), (0, .012)], (W + .13, y, 1.555), 22)
    for i in range(6):
        d.lathe('ceramic', [(0, 0), (.06, 0), (.11, .010), (.112, .013), (.06, .006), (0, .006)], (W + .13, 2.42, 1.555 + i * .0075), 28)
    d.lathe('clay', [(0, 0), (.05, 0), (.065, .06), (.05, .15), (.035, .17), (.038, .19), (.03, .19), (0, .16)], (W + .13, 2.70, 1.555), 24)
    e = obj('hood', R, 'fixture', coll=None)
    e.box('steel', (W + .008, 1.06, 1.62), (W + .50, 1.66, 1.68), b=.003, along='y')
    e.box('steel', (W + .008, 1.20, 1.68), (W + .28, 1.52, 2.60), b=.003, skip='z- z+', along='z')
    e.box('bulb', (W + .2, 1.25, 1.6165), (W + .3, 1.47, 1.6205), exact=True)
    light(W + .25, 1.36, 1.60, 7, .08, kind='disc', room=R)
    g = obj('fridge', R, at=T(-1.56, N - .33, 0))
    g.box('white', (-.32, -.29, .02), (.32, .325, 2.05), b=.004, along='z')
    fronts(g, -.32, .32, .05, .72, -.29, 1)
    fronts(g, -.32, .32, .725, 2.045, -.29, 1, grip=False)
    g.tube('metal', [(-.285, -.332, .82), (-.285, -.332, 1.25)], .006, seg=8)
    for q in (.85, 1.22):
        g.cyl('metal', (-.285, -.332, q), (-.285, -.309, q), .004, seg=6, caps=False)
    on_table('fruit_bowl', R, T(-3.72, N - .32, .91), 'bowl')
    c = obj('chopping_board', R, 'decor', coll=None)
    c.box('walnut', (-2.32, N - .45, .9105), (-1.98, N - .22, .932), b=.004)
    with c.push(T(-2.11, N - .036, .912) @ Rx(-6)):
        c.box('oak', (-.12, -.018, 0), (.12, .0, .36), b=.004, along='z')
    for i, y in enumerate((1.36, 2.25)):
        spot(f'spot_kitchen{i}', R, -3.95 + 1.5 * i, 1.95, 15)
    spot('spot_kitchen2', R, -1.0, 1.95, 15)


def chair(name, room, at, state='common'):
    o = obj(name, room, at=at, state=state)
    w, d = .44, .46
    for s in (-1, 1):
        o.cyl('oak', (s * .185, -.19, 0), (s * .165, -.165, .44), .011, .016, seg=12)
        o.tube('oak', smooth([(s * .19, .21, 0), (s * .175, .185, .44), (s * .175, .215, .66), (s * .165, .25, .78)], 4), [*np.linspace(.011, .016, 5), *np.linspace(.016, .012, 8)], seg=10)
        o.beam('oak', (s * .172, -.17, .40), (s * .172, .19, .40), .018, .035, b=.004)
    o.beam('oak', (-.17, -.168, .40), (.17, -.168, .40), .018, .035, b=.004)
    o.beam('oak', (-.17, .186, .40), (.17, .186, .40), .018, .035, b=.004)
    seat_ = [(-.215, -.21), (.215, -.21), (.20, .19), (-.20, .19)]
    o.slab('oak', Polygon(seat_).buffer(.012), .418, .440, b=.004)
    o.cushion('linen', (0, -.012, .452), (.38, .37, .035), r=.016, crown=(0, 0, .008))
    a = np.linspace(-1, 1, 11)
    bow = np.c_[a * .185, .235 + .035 * (1 - a**2), np.zeros(11)]
    P = np.stack([bow + (0, k * .055, z) for k, z in ((0, .66), (.2, .665), (.9, .785), (1, .79))])
    o.cloth('oak', P - (0, .009, 0), .018)
    seat(o, 0, 0, .46, 0)
    return o


def dining(R='living'):
    x, y = -3.98, -.35
    o = obj('dining_table', R, at=T(x, y, 0, 90))
    o.slab('oak', rounded(-.85, -.42, .85, .42, .03), .715, .745, b=.005)
    for s in (-1, 1):
        for t in (-1, 1):
            o.cyl('oak', (s * .76, t * .34, 0), (s * .70, t * .30, .714), .018, .028, seg=16)
        o.beam('oak', (s * .70, -.30, .68), (s * .70, .30, .68), .025, .06, b=.004)
    for t in (-1, 1):
        o.beam('oak', (-.70, t * .30, .68), (.70, t * .30, .68), .025, .06, b=.004)
    for i, (dx, dy, a) in enumerate(((-.60, -.38, -87), (-.62, .40, -93), (.60, -.36, 86), (.63, .42, 95))):
        chair(f'dining_chair{i}', R, T(x + dx, y + dy, 0, 90 if dx < 0 else -90) @ T(rot=(i * 7) % 5 - 2))
    on_table('table_vase', R, T(x, y + .1, .745), 'vase')
    pendant('dining_lamp', R, x, y, 1.52, 34)


# ---------------------------------------------------------------- bedroom
def bedroom(R='bedroom'):
    X, N = 3.55, .45
    o = obj('bed', R, at=T(X, N - 1.06, 0), coll=[((-.84, -1.04, 0), (.84, 1.05, .52))])
    legs(o, 'oak', 1.68, 2.04, .16, .022, .09)
    o.box('oak', (-.84, -1.02, .15), (.84, 1.0, .29), b=.008, along='y')
    o.box('oak', (-.90, 1.0, .10), (.90, 1.045, 1.02), b=.010, along='x')
    o.cushion('sheet', (0, -.01, .39), (1.60, 1.98, .22), r=.06, crown=(0, 0, .015))
    # duvet: hangs over the sides
    a, b = np.linspace(-.97, .97, 43), np.linspace(-1.09, .42, 33)
    A, B = np.meshgrid(a, b)
    edge = np.maximum(np.abs(A) - .80, 0)
    foot = np.maximum(-(B + .98), 0)
    z = .535 - 2.0 * edge * (edge > 0) - 1.9 * foot + .010 * np.sin(A * 9 + 1) * np.sin(B * 7) + .006 * np.sin(A * 23 + B * 11)
    z = z + .018 * np.exp(-((B - .42) / .06)**2)
    xx = np.sign(A) * (np.minimum(np.abs(A), .80) + np.minimum(edge * .8, .064) + .009 * np.sin(B * 14) * (edge > 0))
    yy = np.maximum(B, -1.0) - np.minimum(foot * .35, .03)
    P = np.stack([xx, yy, z], -1)
    o.cloth('blanket', P, .012)
    o.box('sheet', (-.795, .40, .505), (.795, .62, .528), b=.008)
    for s in (-1, 1):
        with o.push(T(s * .40, .80, .605, s * 2) @ Rx(18)):
            o.cushion('sheet', (0, 0, 0), (.68, .44, .15), r=.07, crown=(0, 0, .03), wrinkle=.004)
    with o.push(T(.05, .56, .645) @ Rx(48)):
        o.cushion('cushion_rust', (0, 0, 0), (.50, .32, .12), r=.055, crown=(0, 0, .025), wrinkle=.003)
    seat(o, 0, -.80, .54, 0)
    for i, x in enumerate((X - 1.13, X + 1.13)):
        n = obj(f'nightstand{i}', R, at=T(x, N - .22, 0))
        n.box('oak', (-.20, -.19, .20), (.20, .20, .50), b=.004, along='x')
        n.box('oak', (-.192, -.208, .215), (.192, -.189, .485), b=.003, along='x')
        n.cyl('black', (0, -.226, .35), (0, -.206, .35), .010, seg=14, b=.002)
        legs(n, 'oak', .40, .38, .20, .013, .04)
        l = obj(f'bed_lamp{i}', R, 'lamp', at=T(x, N - .20, .50), coll=None)
        l.lathe('clay', [(0, 0), (.05, 0), (.062, .03), (.052, .09), (.018, .13), (.012, .15), (0, .15)], seg=28)
        shade(l, (0, 0, .15), .075, .11, .16)
        l.cyl('black', (0, 0, .148), (0, 0, .225), .006, seg=8, caps=False)
        light(0, 0, .24, 9, .05, on=l)
    w = obj('wardrobe', R, at=T(1.17, -1.95, 0, 90))
    w.box('white', (-.95, -.27, .06), (.95, .295, 2.30), b=.004, along='z')
    w.box('black', (-.93, -.25, 0), (.93, .28, .062), skip='z- z+')
    fronts(w, -.95, .95, .065, 2.295, -.27, 4, m='white')
    r = obj('rug_bed', R, 'floor', surface='carpet', coll=None, lm=.8)
    r.slab('rug', rounded(2.25, -2.45, 4.85, -.85, .01), 0, .010, b=.004, back=False)
    rod('bedroom_rod', R, 1.62, 4.18, -2.86)
    curtain('bedroom_curtain0', R, 1.66, 1.92, -2.86, 1)
    curtain('bedroom_curtain1', R, 3.88, 4.14, -2.86, 1)
    f = obj('fan_rose', R, 'fixture', at=T(3.05, -1.35, 0), coll=None, lm=.6)
    f.cyl('black', (0, 0, 2.56), (0, 0, 2.60), .06, seg=28, b=.004)
    f.cyl('black', (0, 0, 2.36), (0, 0, 2.565), .010, seg=12)
    f.cyl('black', (0, 0, 2.31), (0, 0, 2.37), .075, seg=32, b=.010)
    b = obj('fan_blades', R, 'fixture', at=T(3.05, -1.35, 2.335), coll=None, dyn=mover('spin', 'fan', speed=1.6), touch=True)
    for i in range(3):
        with b.push(T(rot=120 * i) @ Rx(9)):
            b.slab('walnut', Polygon([(.10, -.035), (.60, -.065), (.63, -.03), (.63, .03), (.60, .065), (.10, .035)]).buffer(.008), -.004, .004, b=.002)
            b.box('black', (.06, -.02, -.007), (.16, .02, -.004))
    pot_plant('snake_plant', R, 4.62, -2.62, 0, .8, .24, 'pl_grass', pot='clay')
    picture_('picture_bed', R, T(4.948, -.35, 1.50, -90), 'art2')


# ---------------------------------------------------------------- hall and bath
def hall(R='hall'):
    b = obj('hall_bench', R, at=T(1.05, 2.40, 0, 90))
    b.box('oak', (-.46, -.165, .40), (.46, .17, .435), b=.004, along='x')
    for x in (-.42, .385):
        b.box('oak', (x, -.15, 0), (x + .035, .165, .401), b=.003, along='z', skip='z+')
    b.box('oak', (-.386, -.14, .15), (.386, .16, .172), b=.003, along='x', skip='x- x+')
    for i, (x, m) in enumerate(((-.22, 'leather'), (.12, 'black'))):         # shoes
        for s in (-.05, .05):
            b.cushion(m, (x + s, -.0, .205), (.085, .26, .066), r=.03, crown=(0, 0, .01), n=6)
            b.cushion(m, (x + s, .07, .25), (.08, .10, .09), r=.028, n=6)
    seat(b, 0, 0, .44, 0)
    c = obj('coat_rack', R, 'fixture', at=T(.87, 2.40, 0, 90), coll=None)
    c.box('oak', (-.46, -.022, 1.62), (.46, -.001, 1.72), b=.004, along='x')
    for x in np.linspace(-.38, .38, 5):
        c.tube('black', smooth([(x, -.02, 1.69), (x, -.055, 1.675), (x, -.07, 1.695), (x, -.072, 1.715)], 3), .006, seg=8)
    a = np.linspace(-1, 1, 15)
    for x, m, h, w in ((-.19, 'cushion_green', .92, .20), (.19, 'linen', .80, .18)):
        rows = []
        for t in np.linspace(0, 1, 9):
            z = 1.66 - h * t
            k = w * (.38 + .62 * min(1, t * 3.2)**.6)
            rows.append(np.c_[x + a * k, -.012 - .100 * np.sqrt(1 - a**2) * (1 + t * .4) - .010 * np.sin(a * 9 + x * 20) * t * (1 - a**2), np.full(15, z)])
        P = np.array(rows)
        c.grid(m, P, flip=True)
        Q = P.copy()
        Q[..., 1] = -.012 - .02 * (1 - a**2)
        c.grid(m, Q)
    m = obj('door_mat', R, 'floor', surface='carpet', coll=None, lm=.7)
    m.slab('bath_mat', rounded(1.38, 2.15, 2.06, 2.62, .01), 0, .006, b=.002, back=False)
    pendant('hall_lamp', R, 1.72, 1.45, 2.12, 24, .17, 'clay')


def bath(R='bath'):
    N, E, S = 2.95, 4.95, .57
    v = obj('vanity', R, at=T(4.02, S + .24, 0, 180))
    v.box('oak', (-.45, -.22, .42), (.45, .238, .80), b=.004, along='x')
    fronts(v, -.45, .45, .425, .795, -.22, 1, m='oak', rows=2, grip=False)
    v.box('worktop', (-.46, -.245, .80), (.46, .239, .825), b=.003)
    v.lathe('ceramic', [(0, .825), (.13, .825), (.185, .87), (.20, .925), (.192, .925), (.165, .875), (.10, .845), (0, .842)], (0, -.02, 0), 44)
    v.cyl('metal', (0, -.02, .8405), (0, -.02, .846), .020, seg=18)
    v.tube('metal', smooth([(0, .205, .82), (0, .205, 1.00), (0, .17, 1.04), (0, .10, 1.035), (0, .085, 1.015)], 5), .009, seg=12)
    v.tube('metal', [(.014, .205, .98), (.06, .205, .99)], .005, seg=8)
    m = obj('bath_mirror', R, 'fixture', at=T(4.02, S, 1.52, 180), coll=None)
    with m.push(Rx(90)):                                                   # round mirror, its axis into the room
        m.lathe('oak', [(0, .001), (.40, .001), (.40, .028), (.385, .028), (.385, .018), (.375, .018)], seg=64)
    g = obj('bath_mirror_glass', R, 'fixture', at=T(4.02, S, 1.52, 180), coll=None)
    g.disc('mirror', (0, -.018, 0), (0, -1, 0), .377, 64)
    l = obj('bath_lamp', R, 'lamp', at=T(4.02, S, 2.08, 180), coll=None)
    l.box('black', (-.22, -.05, -.012), (.22, -.001, .012), b=.003)
    for x in (-.15, 0, .15):
        l.lathe('shade', [(0, -.058), (.03, -.048), (.045, -.02), (.045, .015), (.03, .043), (0, .055)], (x, -.09, 0), 24)
    light(0, -.17, 0, 20, .08, on=l)
    t = obj('toilet', R, 'fixture', at=T(3.10, N, 0), coll=[((-.19, -.56, 0), (.19, 0, .42))])
    out = np.vstack([arc(0, -.36, .18, 180, 360, 17), [(.18, -.06), (.17, -.002), (-.17, -.002), (-.18, -.06)]])
    P = Polygon(out)
    t.grid('ceramic', np.stack([np.c_[out * k + (0, d), np.full(len(out), z)] for k, d, z in ((.62, -.001, .12), (.80, -.001, .18), (.95, -.001, .28), (1.0, 0, .37), (1.0, 0, .395))]))
    t.slab('ceramic', P.buffer(.006).intersection(rectangle(-1, -1, 1, -.055)), .395, .425, b=.008)
    t.slab('ceramic', P.buffer(-.02), .119, .125)
    t.box('white', (-.13, -.012, .92), (.13, -.001, 1.08), b=.003)
    for x in (-.055, .055):
        t.box('ceramic', (x - .045, -.017, .945), (x + .045, -.011, 1.055), b=.002)
    r = obj('paper_holder', R, 'fixture', at=T(2.67, 2.62, .72, 90), coll=None)
    r.cyl('white', (-.05, -.06, 0), (.05, -.06, 0), .052, seg=26, b=.003)
    r.tube('black', [(-.08, -.0, 0), (-.08, -.06, 0), (.06, -.06, 0)], .005, seg=8)
    # shower: tray, glass, rail and head
    x0, y0 = 4.02, 1.93
    s = obj('shower_tray', R, 'fixture', coll=None, surface='stone')
    s.slab('worktop', rectangle(x0, y0, E, N).difference(Point(4.5, 2.45).buffer(.055)), 0, .030, b=.004, back=False)
    s.cyl('metal', (4.5, 2.45, .012), (4.5, 2.45, .024), .0545, seg=28)
    g = obj('shower_frame', R, 'fixture', coll=[((x0, y0 + .32, 0), (x0 + .02, N, 2.0)), ((x0, y0, 0), (E, y0 + .02, 2.0))])
    for a, b in (((x0 + .008, y0 + .008), (E, y0 + .008)), ((x0 + .008, y0 + .34), (x0 + .008, N))):
        for z in (.036, 1.995):
            g.beam('black', (*a, z), (*b, z), .018, .018, b=.002)
    for p in ((x0 + .008, y0 + .34), (x0 + .008, N - .010), (E - .010, y0 + .008), (x0 + .008, y0 + .008)):
        g.box('black', (p[0] - .008, p[1] - .008, .028), (p[0] + .008, p[1] + .008, 2.004), b=.002, skip='z-')
    q = obj('shower_glass', R, 'glass', coll=None, bake=False)
    q.rect('glass', (x0 + .01, y0 + .008, .04), (E - x0 - .012, 0, 0), (0, 0, 1.95))
    q.rect('glass', (x0 + .008, N - .002, .04), (0, -(N - y0 - .345), 0), (0, 0, 1.95))
    h = obj('shower_head', R, 'fixture', coll=None)
    h.tube('black', np.vstack([[(4.62, N - .05, 1.0), (4.62, N - .05, 2.02)], arc_z(4.62, N - .13, 2.02, .08), [(4.62, N - .36, 2.10)]]), .010, seg=12)
    h.cyl('black', (4.62, N - .36, 2.055), (4.62, N - .36, 2.068), .11, seg=36, b=.003)
    h.cyl('black', (4.62, N - .36, 2.066), (4.62, N - .36, 2.10), .014, seg=12)
    for z in (1.05, 1.95):
        h.cyl('black', (4.62, N - .05, z), (4.62, N, z), .009, seg=10)
    h.cyl('black', (4.52, N - .05, 1.10), (4.72, N - .05, 1.10), .020, seg=18, b=.003)
    w = obj('towel_rail', R, 'fixture', at=T(E, 1.48, 0, -90), coll=None)
    for z in np.r_[np.arange(.75, 1.5, .12)]:
        w.cyl('black', (-.25, -.06, z), (.25, -.06, z), .009, seg=10)
    for x in (-.25, .25):
        w.cyl('black', (x, -.06, .70), (x, -.06, 1.52), .012, seg=12)
        for z in (.8, 1.42):
            w.cyl('black', (x, -.06, z), (x, 0, z), .007, seg=8)
    a = np.linspace(-.19, .19, 13)
    c = .004 * np.sin(a * 40)
    P = np.stack([np.c_[a, np.full(13, y) + c, np.full(13, z)] for y, z in ((-.078, .86), (-.078, 1.1), (-.078, 1.34), (-.072, 1.362), (-.060, 1.370), (-.048, 1.362), (-.042, 1.34), (-.042, 1.05))])
    w.cloth('cushion_rust', P, .004)
    k = obj('bath_rug', R, 'floor', surface='carpet', coll=None, lm=.7)
    k.slab('bath_mat', rounded(3.62, 1.20, 4.42, 1.72, .02), 0, .012, b=.004, back=False)
    spot('spot_bath', R, 3.55, 2.2, 14)


def arc_z(x, y, z, r):
    a = np.radians(np.linspace(0, 90, 7))[1:]
    return np.c_[np.full(6, x), y + r * np.cos(a), z + r * np.sin(a)]


def build():
    mat('fruit_a', '#c9762e', rough=.45)
    mat('fruit_b', '#8a9c3a', rough=.4)
    mat('steel_door', '#3a3c3e', rough=.2)
    living()
    kitchen()
    dining()
    bedroom()
    hall()
    bath()
