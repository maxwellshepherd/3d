"""The studio itself: rooms, openings, cladding, roof, deck."""
from kit import *

X0, X1, Y0, Y1 = -5.2, 5.2, -3.2, 3.2
TOP, EAVE, GROUND = 2.6, 2.86, -.35


def build():
    h = House('house', [(X0, Y0), (X1, Y0), (X1, Y1), (X0, Y1)], z=0, top=TOP, base=GROUND - .1, eave=EAVE, outside='black', trim='white')
    h.room('living', 'Living room and kitchen', 'common', [(-4.95, -2.95), (.75, -2.95), (.75, 2.95), (-4.95, 2.95)],
           floor='oak_floor', wall='plaster', ceiling='ceiling')
    h.room('bedroom', 'Bedroom', 'bed', [(.87, -2.95), (4.95, -2.95), (4.95, .45), (.87, .45)], floor='oak_floor', wall='plaster', ceiling='ceiling',
           walls={2: 'wall_green'})
    h.room('hall', 'Hall', 'hall', [(.87, .57), (2.55, .57), (2.55, 2.95), (.87, 2.95)], floor='oak_floor', wall='plaster', ceiling='ceiling',
           walls={1: 'wall_clay'}, floor_along='b')
    h.room('bath', 'Bathroom', 'bath', [(2.67, .57), (4.95, .57), (4.95, 2.95), (2.67, 2.95)], floor='bath_floor', wall='bath_wall', ceiling='ceiling',
           surface='stone')
    h.door('hall', 'EXT', (1.72, 3.0), w=.96, h=2.1, hinge='right', into='a', style='glass', mat='cabinet', handle='metal')
    h.door('hall', 'living', (.8, 1.35), hinge='left', into='b', handle='black')
    h.door('hall', 'bedroom', (1.72, .5), hinge='left', into='b', handle='black', angle=86)
    h.door('hall', 'bath', (2.6, 1.55), hinge='right', into='b', handle='black', w=.8, angle=86)
    h.slider('living', 'EXT', (-2.55, -3.1), w=3.6, h=2.25, panels=2, moving=1)
    h.window('living', (-5.0, -.6), 1.7, sill=.95, head=2.2, panes=2)
    h.window('living', (-2.75, 3.0), 1.5, sill=1.12, head=2.2, panes=2)
    h.window('bedroom', (2.9, -3.0), 2.0, sill=.55, head=2.2, panes=2)
    h.window('bedroom', (5.0, -1.25), 1.0, sill=.95, head=2.2)
    h.window('bath', (3.75, 3.0), .8, sill=1.35, head=2.2)
    h.build()
    cladding(h)
    top()
    deck()
    entrance()


def cladding(h):
    """upright larch boards in front of the walls, cut out round the openings"""
    b = .115
    for n, a, c in (('south', (X0, Y0), (X1, Y0)), ('east', (X1, Y0), (X1, Y1)), ('north', (X1, Y1), (X0, Y1)), ('west', (X0, Y1), (X0, Y0))):
        o = obj(f'cladding_{n}', cat='structure', lm=.7, coll=None)
        a, c = np.array(a), np.array(c)
        e = unit(c - a)
        m = np.array([e[1], -e[0]])
        L = np.linalg.norm(c - a) + .06
        holes = [(float((q['c'] - a) @ e) + .03, q['w'] / 2 + .045, q['z0'] - (.06 if q['z0'] > 0 else 9), q['z1'] + .05)
                 for q in h.op if q['b'] == 'EXT' and abs(q['n'] @ m) > .9 and (q['c'] - (a + c) / 2) @ m > -.4]
        k = round(L / b)
        w = L / k
        with o.push(frame((*(a - e * .03 + m * .002), 0), (*e, 0), (*-m, 0))):
            for i in range(k):
                x0, x1 = i * w, (i + 1) * w - .005
                parts = [(GROUND + .1, EAVE)]
                for x, r, z0, z1 in holes:
                    if x1 > x - r and x0 < x + r:
                        parts = [q for u, v in parts for q in ((u, min(v, z0)), (max(u, z1), v)) if q[1] - q[0] > .02]
                for u, v in parts:
                    o.box('larch', (x0, -.024, u), (x1, 0, v), b=.003, skip='y+', along='z')
        g = obj(f'reveal_{n}', cat='structure', lm=.6, coll=None)         # dark metal frames hide the cut ends
        with g.push(frame((*(a - e * .03 + m * .002), 0), (*e, 0), (*-m, 0))):
            for x, r, z0, z1 in holes:
                r = min(r, 9)
                lo = z0 if z0 > -5 else 0.
                for u, v in ((x - r, x - r + .035), (x + r - .035, x + r)):
                    g.box('black', (u, -.045, lo), (v, .02, z1), b=.003)
                g.box('black', (x - r + .035, -.045, z1 - .035), (x + r - .035, .02, z1), b=.003, skip='x- x+')
                if z0 > 0:
                    g.box('black', (x - r + .035, -.060, z0), (x + r - .035, .02, z0 + .035), b=.003, skip='x- x+')


def top():
    """gable roof, ridge from west to east"""
    P = gable_planes(X0, Y0, X1, Y1, EAVE + .20, .42)
    over_s, over_g = .55, .40
    r = obj('roof', cat='structure', lm=.6, coll='mesh')
    roof(r, rectangle(X0 - over_g, Y0 - over_s, X1 + over_g, Y1 + over_s), P, 'shingles', 'white', 'black', thick=.18)
    ridge = EAVE + .20 + .42 * 3.2
    r.sweep('black', [(-.14, -.052), (-.14, -.040), (0, .018), (.14, -.040), (.14, -.052), (0, .006), (-.14, -.052)][::-1], [(X0 - over_g - .02, 0, ridge), (X1 + over_g + .02, 0, ridge)])
    for n, a, b in (('east', (X1, Y0), (X1, Y1)), ('west', (X0, Y1), (X0, Y0))):
        g = obj(f'gable_{n}', cat='structure', coll='mesh')
        m = 1 if n == 'east' else -1
        gable_wall(g, 'timber', np.add(a, (m * .026, 0)), np.add(b, (m * .026, 0)), EAVE - .01, P, drop=.17)
    e = obj('eaves', cat='structure', lm=.5, coll=None, touch=True)                    # closes the gap between wall and soffit
    for y, s in ((Y0, -1), (Y1, 1)):
        e.box('white', (X0, y - .01 if s > 0 else y - .024, EAVE - .02), (X1, y + .024 if s > 0 else y + .01, EAVE + .13), skip='z+')
    g = obj('gutters', cat='fixture', lm=.5)
    for y, s in ((Y0 - over_s, -1), (Y1 + over_s, 1)):
        z = EAVE + .20 - .42 * over_s - .035
        t = np.radians(np.linspace(180, 360, 9))
        out = np.c_[.062 + .06 * np.cos(t), .06 * np.sin(t)]
        inn = np.c_[.062 + .055 * np.cos(t), .055 * np.sin(t)][::-1]
        path = [(X0 - over_g, y, z), (X1 + over_g, y, z)]
        g.sweep('black', np.vstack([out, inn, out[:1]]), path if s < 0 else path[::-1])
        x = X1 + .12 if s < 0 else X0 - .12
        w = Y0 - .09 if s < 0 else Y1 + .09
        g.tube('black', smooth([(x, y + s * .062, z - .05), (x, y + s * .055, z - .14), (x, w - s * .01, z - .42), (x, w, z - .56), (x, w, 1.4), (x, w, GROUND - .02)], 5), .036, seg=12)
        for q in (.4, 1.9):
            g.box('black', (x - .045 if s < 0 else x, w - .02, q), (x if s < 0 else x + .045, w + .02, q + .03))
            g.box('black', (min(x, X1 if s < 0 else X0), min(w, Y0 if s < 0 else Y1) , q + .005), (max(x, X1 if s < 0 else X0), max(w, Y0 if s < 0 else Y1), q + .025))
    c = obj('flue', cat='fixture', lm=.6, touch=True)
    c.cyl('black', (-3.6, 2.5, 3.2), (-3.6, 2.5, 4.0), .08, seg=20, caps=False)
    c.lathe('black', [(0, 3.99), (.09, 3.99), (.09, 4.04), (.15, 4.04), (.05, 4.14), (0, 4.15)], (-3.6, 2.5, 0), 20)


DECK = [(X0, Y0 - .03), (X0, -6.6), (2.2, -6.6), (2.2, Y0 - .03)]


def deck():
    o = obj('deck', cat='floor', surface='boards', coll=[((X0, -6.6, -.4), (2.2, Y0, -.05))])
    planks(o, 'decking', DECK, -.05, w=.14, gap=.006, along='x', length=3.6)
    f = obj('deck_frame', cat='structure', lm=.6, touch=True)
    f.box('black', (X0 + .02, -6.57, GROUND - .1), (2.17, Y0 - .03, -.072), skip='z-')
    s = obj('deck_steps', cat='floor', surface='boards', coll='box')
    planks(s, 'decking', rectangle(-1.1, -6.98, 1.5, -6.62), -.20, w=.17, gap=.006)
    q = obj('deck_steps_frame', cat='structure', lm=.6, coll=None, touch=True)
    q.box('black', (-1.06, -6.95, GROUND - .05), (1.46, -6.62, -.2275), skip='z-')
    m = obj('threshold', cat='floor', surface='stone', lm=.6)
    m.box('stone', (-4.4, Y0 - .1, -.09), (-.7, Y0 + .1, -.005), b=.004, skip='z-')


def entrance():
    o = obj('porch_step', cat='floor', surface='stone', coll='box')
    o.box('stone', (1.0, Y1 - .1, GROUND - .05), (2.45, Y1 + 1.0, -.17), b=.012, skip='z-')
    t = obj('porch_sill', cat='floor', surface='stone', coll='box', lm=.6)
    t.box('stone', (1.2, Y1 - .13, -.17), (2.24, Y1 + .25, -.006), b=.006, skip='z-')
    r = obj('porch_roof', cat='structure', lm=.8)
    r.box('black', (1.0, Y1 - .02, 2.42), (2.45, Y1 + .95, 2.50), b=.006)
    for x in (1.06, 2.39):
        r.tube('black', [(x, Y1 + .85, 2.5), (x, Y1 + .02, 2.80)], .008, seg=8)
    l = obj('porch_lamp', cat='lamp', lm=.6, coll=None)
    l.cyl('black', (2.62, Y1 + .02, 1.72), (2.62, Y1 + .10, 1.72), .055, b=.004)
    l.lathe('shade', [(0, 1.70), (.05, 1.70), (.05, 1.86), (0, 1.86)], (2.62, Y1 + .13, 0), 20)
    light(2.62, Y1 + .24, 1.78, 5, .05)
    d = obj('deck_lamp', cat='lamp', lm=.6, coll=None)
    for x in (-4.72, -.38):
        d.box('black', (x - .04, Y0 - .10, 1.70), (x + .04, Y0 - .02, 1.95), b=.004)
        d.box('bulb', (x - .025, Y0 - .09, 1.690), (x + .025, Y0 - .035, 1.702), exact=True)
        light(x, Y0 - .13, 1.66, 7, .05)
