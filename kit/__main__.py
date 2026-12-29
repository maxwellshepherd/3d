"""python -m kit <step> models/<id> [--quality draft|final] [--strict]      (from the folder that holds kit/)

build      scene.py -> textures, geometry, rooms, colliders. Keeps the baked light; without one: a quick estimate
draft      like build, but always with the quick estimate (new light layout)
check      look for mistakes, nothing is written into assets
bake       light maps with Blender (draft: about a minute, final: tens of minutes), then package
textures   only the textures
pack       only geometry and package
all        check, bake (final), tighter files

--world house writes files for a HouseWorld (docs/house-world.md) instead: `pack --world house` makes them from a finished bake
"""
import argparse
import json
import os
import sys
import time
from . import bake, check, ktx, lightmap, pack, pack_house
from .model import Model


HOUSE_FILES = 'house.json collider.bin.gz seen.bin.gz lm/ranges.json lm/rooms.json'
ROOMS_FILES = 'scene.json scene.bin.gz coll_before.bin.gz coll_after.bin.gz ilight.bin.gz lm/lm.json'


def forget(s, names):
    """files of the other world: a model has one"""
    f = s.assets + 'house.json'
    if 'house.json' in names and os.path.exists(f):
        names += ''.join(f' {q}.gz' for q in json.load(open(f))['files'].values())
    for n in names.split():
        if os.path.exists(s.assets + n):
            os.remove(s.assets + n)


def package(s, a, light=None, quick=False, tight=False):
    """write everything the viewer loads. light: (raw, direction, probes) when it is new. tight: repack the pictures"""
    have = lambda n: n in ktx.files()
    if a.world == 'house':
        pack_house.write(s, have, light, state=a.state, day=dict(sky=a.sky, bounce=a.bounce), plants=a.plants, quick=quick, tight=tight)
        forget(s, ROOMS_FILES)
    else:
        if light or not os.path.exists(s.assets + 'lm/lm.json'):
            maps, _ = lightmap.write(s, *(light or bake.stored(s)), quick=quick)
            s.say(f'light: {len(maps)} maps, {sum(os.path.getsize(s.assets + "lm/" + m + ".ktx2") for m in maps) / 1e6:.1f} MB')
        if tight:
            ktx.squeeze_all(s)
        pack.write(s, have, rooms_light(s))
        ktx.small_packs(s, json.load(open(s.assets + 'lm/lm.json'))['maps'])
        forget(s, HOUSE_FILES)
    size = sum(os.path.getsize(os.path.join(d, f)) for d, _, F in os.walk(s.assets) for f in F)
    s.say(f'assets: {size / 1e6:.1f} MB')


def rooms_light(s):
    f = s.work + 'light/rooms.json'
    return json.load(open(f)) if os.path.exists(f) else None


def three(t):
    """r,g,b"""
    v = [float(q) for q in t.split(',')]
    if len(v) != 3:
        raise argparse.ArgumentTypeError('three numbers with commas between them')
    return v


def main(argv=None):
    p = argparse.ArgumentParser(prog='python -m kit', description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('step', choices='build draft check bake textures pack all'.split())
    p.add_argument('model')
    p.add_argument('--quality', choices=list(bake.QUALITY), default='final')
    p.add_argument('--strict', action='store_true', help='stop when the checks find something')
    p.add_argument('--world', choices=('rooms', 'house'), help='which world the files are for (default: `world` of new_scene, or rooms)')
    g = p.add_argument_group('only for --world house')
    g.add_argument('--state', help='the one state to show')
    g.add_argument('--sky', type=three, metavar='R,G,B', help='strength of the light of the sky')
    g.add_argument('--bounce', type=three, metavar='R,G,B', help='strength of the bounced sun')
    g.add_argument('--plants', type=int, metavar='N', help='most triangles for all plants')
    a = p.parse_args(argv)
    t = time.time()
    s = Model(a.model).load()
    a.world = a.world or s.S.opt['world']
    flag = s.work + 'light/estimate'
    if a.step in ('check', 'all'):
        s.prepare(keep=False)
        n = check.report(s)
        if n and (a.strict or a.step == 'check'):
            return 1
        if a.step == 'check':
            return 0
    lost = ktx.build_textures(s, down=a.world == 'house')
    if lost:
        s.say('NOT DECLARED, drawn without texture:', ', '.join(lost))
    if a.step == 'textures':
        return 0
    if a.step in ('build', 'pack'):
        known = os.path.exists(s.work + 'light/layout.pkl') and not os.path.exists(flag)
        if not known:
            coarse(s)
        s.prepare(keep=known)
        light = None
        if s.fresh or not (os.path.exists(s.assets + 'lm/lm.json') or bake.last(s)):
            light = estimate(s, flag)
        elif s.borrowed:
            s.say(f'{len(s.borrowed)} new or changed objects borrow light until the next bake:', ', '.join(q.split('|')[0] for q in s.borrowed[:12]), '...' if len(s.borrowed) > 12 else '')
        package(s, a, light, quick=bool(light))
    elif a.step == 'draft':
        coarse(s)
        s.prepare(keep=False)
        package(s, a, estimate(s, flag), quick=True)
    else:
        if a.step == 'bake':                                        # 'all' has prepared the scene for the checks
            s.prepare(keep=False)
        quality = 'final' if a.step == 'all' else a.quality
        light = bake.run(s, quality)
        if light:
            if os.path.exists(flag):
                os.remove(flag)
            package(s, a, light, quick=quality == 'draft', tight=a.step == 'all')
            check.after_bake(s)
    s.say(f'{time.time() - t:.0f} s')
    return 0


def coarse(s):
    """light map five times coarser: enough for the quick estimate"""
    s.S.opt['texel'] = {k: v * 5 for k, v in s.S.opt['texel'].items()}


def estimate(s, flag):
    if os.path.exists(s.work + 'light/layout.pkl'):
        os.remove(s.work + 'light/layout.pkl')
    t = time.time()
    light = lightmap.draft(s)
    open(flag, 'w').write('light estimated, not baked')
    s.say(f'quick light: {len(light[0])} maps in {time.time() - t:.0f} s')
    return light


if __name__ == '__main__':
    sys.exit(main())
