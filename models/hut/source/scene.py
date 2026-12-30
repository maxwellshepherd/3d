"""Hut: one room, a glass door, a window. The smallest HouseWorld, to copy from and to test with. Metres, x east, y north, z up."""
from kit import *

new_scene('hut', world='house', near=(-6, -7, 6, 6), sun=(160, 45), texel=dict(indoor=.02, near=.04, far=.12))
tex('plaster', 'plaster', 1.2, 512, color='#efeae0')
mat('plaster', tex='plaster')
tex('oak_floor', 'wood_boards', (2.4, 1.2), 1024, color='#c39a6b', boards=8, length=1.2)
mat('oak_floor', tex='oak_floor', kind='floor')
tex('oak', 'wood', (1.2, .6), 512, color='#c49c6e')
mat('oak', tex='oak', grain=True)
tex('linen', 'fabric', .4, 512, color='#7d8a86')
mat('linen', tex='linen', kind='cloth')
tex('grass', 'grass', 3, 1024)
mat('grass', tex='grass', kind='lawn')
mat('glassy', '#ffffff', kind='mirror')
mat('steel', '#3a3d40', rough=.45, metal=.8)

garden = obj('garden', cat='ground', surface='grass')
garden.poly('grass', rectangle(-40, -40, 40, 40), (0, 0, -.12), (1, 0, 0), (0, 1, 0))
base = obj('base', cat='structure', surface='stone')
base.box('white', (-2.9, -2.4, -.3), (2.9, 2.4, -.004), b=.004)
step = obj('step', cat='structure', surface='stone')
step.box('white', (-1.6, -3.1, -.3), (.0, -2.402, -.06), b=.006)

hut = House('hut', [(-2.75, -2.25), (2.75, -2.25), (2.75, 2.25), (-2.75, 2.25)], top=2.5, outside='white')
hut.room('room', 'Room', 'common', [(-2.6, -2.1), (2.6, -2.1), (2.6, 2.1), (-2.6, 2.1)], floor='oak_floor', wall='plaster')
hut.door('room', 'EXT', (-.8, -2.175), into='room', style='glass')
hut.window('room', (2.675, .2), 1.6)
hut.build()
lid = obj('roof', cat='structure', coll='mesh')
lid.slab('white', rectangle(-3.05, -2.55, 3.05, 2.55), hut.eave + .002, hut.eave + .2, b=.006)

table = obj('table', 'room', at=T(1.3, .9))
table.box('oak', (-.7, -.4, .72), (.7, .4, .75), b=.004)
for x in (-.62, .62):
    for y in (-.32, .32):
        table.cyl('oak', (x, y, 0), (x, y, .721), .025, .03)
for i, (x, y, turn) in enumerate([(1.0, .2, 180), (1.7, .2, 172), (1.35, 1.72, 0)]):
    c = obj(f'chair{i}', 'room', at=T(x, y, 0, turn))
    c.box('oak', (-.21, -.2, .43), (.21, .2, .455), b=.004)
    for a in (-.18, .18):
        c.cyl('oak', (a, -.17, 0), (a, -.17, .431), .016)
        c.cyl('oak', (a, .18, 0), (a, .18, .86), .016)
    c.box('oak', (-.21, .172, .66), (.21, .188, .84), b=.004)
    seat(c, 0, 0, .455, 180)
bed = obj('daybed', 'room', at=T(-2.1, .95))
bed.box('oak', (-.45, -1.0, .12), (.45, 1.0, .27), b=.006)
for x in (-.38, .38):
    for y in (-.92, .92):
        bed.cyl('oak', (x, y, 0), (x, y, .121), .03)
bed.cushion('linen', (0, 0, .36), (.86, 1.94, .18), .05)
glass = obj('looking_glass', 'room', 'fixture', at=T(.4, 2.098, 1.5))
glass.box('oak', (-.34, -.022, -.44), (.34, 0, .44), b=.003)
face = obj('looking_glass_face', 'room', 'fixture', at=T(.4, 2.074, 1.5))
face.rect('glassy', (-.31, 0, -.41), (.62, 0, 0), (0, 0, .82))
lamp = obj('pendant_lamp', 'room', 'lamp', at=T(1.3, .9, 2.5), touch=True)
lamp.cyl('steel', (0, 0, -.7), (0, 0, 0), .006)
lamp.lathe('steel', [(.16, -.86), (.155, -.80), (.05, -.70), (0, -.70)], (0, 0, 0), 32)
lamp.lathe('bulb', [(0, -.85), (.03, -.84), (.04, -.81), (.02, -.77), (0, -.77)], (0, 0, 0), 16)
light(0, 0, -.88, 30, .06, on=lamp)

view('garden', 'Garden', -2.6, -6.2, -.12, 24, 0, start=True)
