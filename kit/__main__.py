"""python -m kit <step> models/<id> [--quality draft|final] [--strict]      (from the folder that holds kit/)

build      scene.py -> textures, geometry, rooms, colliders. Keeps the baked light; without one: a quick estimate
draft      like build, but always with the quick estimate (new light layout)
check      look for mistakes, nothing is written into assets
bake       light maps with Blender (draft: about a minute, final: tens of minutes), then package
textures   only the textures
pack       only geometry and package
all        check, bake (final), tighter files
"""
import argparse
import json
import os
import shutil
import sys
import time
from . import bake, check, ktx, lightmap, pack
from .model import Model


def package(s, room):
    pack.write(s, lambda n: n in ktx.files(), room)
    maps = json.load(open(s.assets + 'lm/lm.json'))['maps']
    ktx.small_packs(s, maps)
    size = sum(os.path.getsize(os.path.join(d, f)) for d, _, F in os.walk(s.assets) for f in F)
    s.say(f'assets: {size / 1e6:.1f} MB')


def rooms_light(s):
    f = s.work + 'light/rooms.json'
    return json.load(open(f)) if os.path.exists(f) else None


def main(argv=None):
    p = argparse.ArgumentParser(prog='python -m kit', description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('step', choices='build draft check bake textures pack all'.split())
    p.add_argument('model')
    p.add_argument('--quality', choices=list(bake.QUALITY), default='final')
    p.add_argument('--strict', action='store_true', help='stop when the checks find something')
    a = p.parse_args(argv)
    t = time.time()
    s = Model(a.model).load()
    flag = s.work + 'light/estimate'
    if a.step in ('check', 'all'):
        s.prepare(keep=False)
        n = check.report(s)
        if n and (a.strict or a.step == 'check'):
            return 1
        if a.step == 'check':
            return 0
    lost = ktx.build_textures(s)
    if lost:
        s.say('NOT DECLARED, drawn without texture:', ', '.join(lost))
    if a.step in ('build', 'pack', 'textures'):
        if a.step == 'textures':
            return 0
        known = os.path.exists(s.work + 'light/layout.pkl') and os.path.exists(s.assets + 'lm/lm.json') and not os.path.exists(flag)
        if not known:
            coarse(s)
        s.prepare(keep=known)
        if s.fresh:
            estimate(s, flag)
        elif s.borrowed:
            s.say(f'{len(s.borrowed)} new or changed objects borrow light until the next bake:', ', '.join(q.split('|')[0] for q in s.borrowed[:12]), '...' if len(s.borrowed) > 12 else '')
        package(s, rooms_light(s))
    elif a.step == 'draft':
        coarse(s)
        s.prepare(keep=False)
        estimate(s, flag)
        package(s, rooms_light(s))
    else:
        if a.step == 'bake':                                        # 'all' has prepared the scene for the checks
            s.prepare(keep=False)
        r = bake.run(s, 'final' if a.step == 'all' else a.quality)
        if r:
            if os.path.exists(flag):
                os.remove(flag)
            if a.step == 'all':
                ktx.squeeze_all(s)
            package(s, r[1])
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
    maps, _ = lightmap.draft(s)
    open(flag, 'w').write('light estimated, not baked')
    s.say(f'quick light: {len(maps)} maps in {time.time() - t:.0f} s')


if __name__ == '__main__':
    sys.exit(main())
