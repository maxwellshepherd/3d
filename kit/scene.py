"""The scene: everything a scene.py declares. All functions work on the one scene of this process (see new_scene)."""
import numpy as np
from shapely.geometry import Polygon
from .geo import MATS, Obj, T, mat

S = None                 # the current scene
FT = .3048


class Scene:
    def __init__(s, name, **k):
        s.name = name
        s.objects = []           # Obj
        s.protos = {}            # name -> {0: [Obj], 1: [Obj]}
        s.inst = []              # planting: dict(proto, state, area, src, wind, far, room, M)
        s.rooms, s.links, s.doors, s.seats = {}, [], [], []
        s.openings = []          # holes in walls: doors, windows, passages
        s.lights, s.fires, s.blocks, s.views = [], [], [], {}
        s.start = None
        s.footprints = {}        # storey -> outer outlines of the building, for the cut-open view
        s.opt = dict(states=('common',),       # or ('common','before','after')
                     near=None,                # (x0,y0,x1,y1): fine light map here, and light baked once per state
                     texel=dict(indoor=.016, near=.02, far=.07),       # size of one light-map texel in metres
                     sun=(150., 48.), sun_color=(1, .94, .84), sun_power=4.2, sky_power=.16,
                     indoor_states=False,      # with two states: rooms baked for each of them (when the change matters indoors)
                     direction=True,           # direction maps for indoor surfaces
                     bounce_saturation=.6,     # colour that bounced light keeps in the bake
                     separate=True, turn=False, surf=None,
                     world='rooms',            # or 'house': files for a HouseWorld, which has one state and one daylight
                     state=None,               # house: which state (default: the first)
                     daylight=dict(sky=(1.69, 1.67, 1.64), bounce=(1.8, 1.72, 1.58)),      # house: strength of the sky and of the bounced sun
                     plants=250_000)           # house: most triangles for all plants
        s.opt.update(k)


def new_scene(name='scene', units='m', **options):
    """start a new, empty scene. units 'ft' : all lengths in scene.py are feet. Options: see Scene.opt"""
    global S
    MATS.clear()
    from . import textures
    textures.SPECS.clear()
    S = Scene(name, **options)
    S.k = FT if units == 'ft' else 1.
    if S.opt['near']:
        S.opt['near'] = tuple(v * S.k for v in S.opt['near'])
    _basics()
    return S


def current():
    return S


def _basics():
    """materials the building parts use when nothing else is named; override them freely"""
    mat('white', '#f1efea', rough=.45)
    mat('glass', '#dfe9e8', rough=.02, opacity=.14, alpha='BLEND', glass=True)
    mat('metal', '#b9babb', rough=.3, metal=1.)
    mat('black', '#1b1b1c', rough=.45)
    mat('bulb', '#fff4e2', emis='#ffe3b8', estr=9.)


# ---------------------------------------------------------------- objects
def obj(name, room=None, cat='furniture', state='common', at=None, lm=1., coll='auto', dyn=None, area='', src='design',
        surface=None, bake=True, touch=False):
    """Start an object; returns it, so that primitives can be added.

    name     unique and telling: findings of the checks quote it
    room     id of the room it is seen from; None = outdoors; 'D|a|b' = seen from both (doors do this by themselves)
    cat      structure floor ceiling furniture decor fixture lamp plant ground water glass electronics
    state    common | before | after
    at       matrix T(x,y,z,rot): local frame of the object
    lm       fineness of its light map (1 = normal, .5 = half as fine)
    coll     auto | None | 'box' (its bounding box) | 'mesh' (its triangles) | list of boxes ((lo),(hi)) in its own frame
    dyn      moving part, see mover() and the README
    surface  what a foot hears: grass stone gravel boards carpet
    bake     False: no light map (glass, water do this by themselves)
    touch    True: it is meant to reach into other things or to hang free (no check)
    """
    if any(o.name == name and o.state == state for o in S.objects):
        raise ValueError(f'two objects are called "{name}"')
    base = np.eye(4) if at is None else np.asarray(at, float)
    if S.k != 1.:
        base = np.diag([S.k, S.k, S.k, 1.]) @ base
    o = Obj(name, at=base, room=room, cat=cat, state=state, lm=lm, coll=coll, dyn=dyn, area=area or (room or 'garden'),
            src=src, surface=surface, bake=bake, touch=touch)
    S.objects.append(o)
    return o


def find(name):
    """the object with this name"""
    return next(o for o in S.objects if o.name == name)


# ---------------------------------------------------------------- repeated things
class proto:
    """with proto('fern'): o = obj(...); ...   builds a pattern instead of an object: origin at the foot, z up.
    level=1 : simple version for the distance (also used for shadows and in the light bake)"""

    def __init__(s, name, level=0):
        s.name, s.level = name, level

    def __enter__(s):
        s.n = len(S.objects)
        return s

    def __exit__(s, *a):
        S.protos.setdefault(s.name, {})[s.level] = S.objects[s.n:]
        del S.objects[s.n:]


def place(name, rows, state='common', wind=0., far=20., room=None, area='', src='design', touch=False):
    """put copies of a proto. rows: (x, y, z, turn in degrees, width, height, brightness, hue -1..1), short rows are filled up.
    wind: sway 0..1. far: metres from which the simple version is drawn.
    touch: they may grow into things (climbers)"""
    d = (0, 0, 0, 0, 1, 1, 1, 0)
    M = np.array([[*r, *d[len(r):]] for r in rows], float).reshape(-1, 8)
    M[:, 3] = np.radians(M[:, 3])
    M[:, :3] *= S.k
    S.inst.append(dict(proto=name, state=state, area=area or (room or 'garden'), src=src, wind=wind, far=far * S.k, room=room, M=M, touch=touch))


# ---------------------------------------------------------------- rooms, light, places
def room(id, label, kind, polygon, floor=0, z=0., top=2.6, spawn=None):
    """A room by its inner outline (plan). kind: common bed bath hall closet void. z floor height, top ceiling height.
    spawn: (x, y, compass direction in degrees: 0 north, 90 east); default: found by itself"""
    p = [(x * S.k, y * S.k) for x, y in polygon]
    P = Polygon(p)
    if not P.is_valid or P.area <= 0:
        raise ValueError(f'room {id}: outline crosses itself')
    if not P.exterior.is_ccw:
        p = p[::-1]
    S.rooms[id] = dict(label=label, kind=kind, poly=p, floor=floor, z=z * S.k, top=top * S.k,
                       spawn=None if spawn is None else (spawn[0] * S.k, spawn[1] * S.k, spawn[2]))
    return id


def footprint(floor, polygon):
    """outer outline of a building at one storey, walls included (House does this by itself): solid wall tops when it is cut open"""
    S.footprints.setdefault(floor, []).append([(x * S.k, y * S.k) for x, y in polygon])


def link(a, b):
    """two rooms that lie open to each other without a door (doorways made with passage() link by themselves)"""
    S.links.append((a, b))


def seat(o, x, y, z, face, room='auto'):
    """a place to sit on object o, in the object's frame: x,y,z of the seat, face = direction one looks (degrees, 0 = its -y side)"""
    A = o.M[0]
    p = A[:3, :3] @ np.array([x, y, z]) + A[:3, 3]
    a = np.radians(face)
    d = A[:3, :3] @ np.array([np.sin(a), -np.cos(a), 0])
    S.seats.append(dict(object=o.name, state=o.state, room=o.room if room == 'auto' else room, pos=p,
                        compass=float(np.degrees(np.arctan2(d[0], d[1])))))


def light(x, y, z, power, size=.1, kind='point', color=(1, .86, .68), to=(0, 0, -1), room=None, state='common', angle=120.,
          on=None):
    """a lamp for the bake. kind: point (bulb of this size) | disc (flat, shines along `to`) | spot (with angle).
    power in watts of radiated light (a cosy ceiling lamp 25 to 60). on: object whose frame x,y,z belong to"""
    p, d = np.array([x, y, z], float), np.array(to, float)
    if on is not None:
        A = on.M[0]
        p, d = A[:3, :3] @ p + A[:3, 3], A[:3, :3] @ d
        room, state = on.room if room is None else room, on.state
    else:
        p = p * S.k
    S.lights.append(dict(kind=kind, pos=p, power=power, size=size * S.k, color=color, dir=d / np.linalg.norm(d), room=room,
                         state=state, angle=angle))


def fire(x, y, z, r=.3, h=.45, n=9, power=2.4, state='common'):
    """flames that a visitor can light: radius of the bed, height, number of flames"""
    S.fires.append(dict(pos=(x * S.k, y * S.k, z * S.k), r=r * S.k, h=h * S.k, n=n, power=power, state=state))


def view(id, label, x, y, z, compass, pitch=-4., group='', state=None, start=False):
    """a named viewpoint: standing place, compass direction one looks at (0 north, 90 east), pitch"""
    S.views[id] = dict(label=label, group=group, pos=(x * S.k, y * S.k, z * S.k), compass=compass, pitch=pitch, state=state)
    if start or S.start is None:
        S.start = id


def block(lo, hi, state='common'):
    """an invisible obstacle (box) for the visitor"""
    S.blocks.append(dict(state=state, lo=np.minimum(lo, hi) * S.k, hi=np.maximum(lo, hi) * S.k))


def mover(type, name, **k):
    """description of a moving part for obj(dyn=...). name: what moves together and what the page switches.

    spin      turns for ever (fan): axis z of the object's frame
    hinge     opens by angle degrees round the object's origin: hinge='y' (upright axis) or 'x', 'z', angle=80
    slide     moves by move=(x, y, z) metres
    gate      like hinge, opens by itself when somebody comes near
    umbrella  part='open' | 'folded'
    cover     part='open' | 'closed' : one of two versions is shown
    screen    rolls down from the object's origin
    """
    if type in ('hinge', 'gate'):
        k.setdefault('hinge', 'y')
        k.setdefault('angle', 80)
    return dict(type=type, name=name, **k)


def block_box(name, M, lo, hi, state='common'):
    """an obstacle in the frame M (used by windows and fixed panes)"""
    S.blocks.append(dict(state=state, lo=np.asarray(lo, float), hi=np.asarray(hi, float), M=np.diag([S.k, S.k, S.k, 1.]) @ M, name=name))
