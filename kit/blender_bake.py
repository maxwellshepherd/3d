"""Runs inside Blender: blender -b --python blender_bake.py -- <folder> <job,job,..> <seconds>
A job is <atlas number>_<state>_<layer> or probe_<state>_<layer>. Layers: sky (open sky), sun (light thrown back by sunlit
surfaces, the direct sun is drawn live), lamp, dday and dlamp (direction the light comes from). Stops taking new jobs when the
time is over, so that nobody waits long for the graphics card. Results: <folder>/<job>.npy"""
import json
import math
import os
import sys
import time
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lightfix                                                     # noqa: E402

OUT, todo, limit = sys.argv[sys.argv.index('--') + 1:]
OUT, todo, limit = os.path.join(OUT, ''), todo.split(','), float(limit)
start = time.time()
J = json.load(open(OUT + 'scene.json'))
Z = np.load(OUT + 'scene.npz')
SPP, W = J['spp'], 4096

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
# CUDA on purpose, not OptiX: under WSL (and with some drivers) OptiX shows up as a device and Blender then renders on the
# processor without a word, a hundred times slower. KIT_DEVICE overrides (OPTIX, HIP, METAL, CPU)
kind = os.environ.get('KIT_DEVICE', 'CUDA')
if kind != 'CPU':
    pref = bpy.context.preferences.addons['cycles'].preferences
    pref.compute_device_type = kind
    pref.get_devices()
    for d in pref.devices:
        d.use = d.type == kind
    if not any(d.use for d in pref.devices):
        raise SystemExit(f'BAKE FAILED: no {kind} graphics card found. Set KIT_DEVICE (OPTIX, HIP, METAL or CPU)')
    sc.cycles.device = 'GPU'
    print('BAKE DEVICE', kind, [d.name for d in pref.devices if d.use], flush=True)


# ---------------------------------------------------------------- scene
def material(n):
    M = J['mats'][n]
    m = bpy.data.materials.new(n)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = 1.
    b.inputs['Specular IOR Level'].default_value = 0.
    b.inputs['Base Color'].default_value = (*M['mean'], 1)
    if M['file']:
        uv = nt.nodes.new('ShaderNodeUVMap')
        uv.uv_map = 'uv'
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(M['file'], check_existing=True)
        nt.links.new(uv.outputs[0], t.inputs[0])
        if M['alpha'] != 'MASK':
            x = nt.nodes.new('ShaderNodeMix')
            x.data_type, x.blend_type = 'RGBA', 'MULTIPLY'
            x.inputs[0].default_value = 1
            nt.links.new(t.outputs[0], x.inputs[6])
            x.inputs[7].default_value = (*M['color'], 1)
            h = nt.nodes.new('ShaderNodeHueSaturation')           # a lawn or a red floor must not dye the whole room
            h.inputs['Saturation'].default_value = J['saturation']
            nt.links.new(x.outputs[2], h.inputs['Color'])
            nt.links.new(h.outputs[0], b.inputs['Base Color'])
        else:
            nt.links.new(t.outputs[1], b.inputs['Alpha'])
    if M['alpha'] == 'BLEND':
        b.inputs['Alpha'].default_value = M['opacity']
    return m


MAT = {n: material(n) for n in J['mats']}


def mesh(name, k, mats):
    V, F, U, N = (Z[f'{k}_{q}'] for q in 'vfun')
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(V))
    me.vertices.foreach_set('co', V.astype('f4').ravel())
    me.loops.add(F.size)
    me.loops.foreach_set('vertex_index', F.astype('i4').ravel())
    me.polygons.add(len(F))
    me.polygons.foreach_set('loop_start', np.arange(0, F.size, 3, dtype='i4'))
    me.polygons.foreach_set('material_index', Z[k + '_m'].astype('i4'))
    for n, q in (('uv', U), ('lm', Z[k + '_l'] if k + '_l' in Z else None)):
        if q is not None:
            me.uv_layers.new(name=n).data.foreach_set('uv', q[F.ravel()].astype('f4').ravel())
    for m in mats:
        me.materials.append(m)
    me.update()
    me.validate()
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    me.normals_split_custom_set_from_vertices(N.tolist())
    return me


def thing(name, data):
    o = bpy.data.objects.new(name, data)
    sc.collection.objects.link(o)
    return o


SHOWN, TARGET = [], {}
for q in J['meshes']:
    o = thing(q['k'], mesh(q['k'], q['k'], [MAT[m].copy() for m in q['mats']]))
    SHOWN.append((o, q['state']))
    if q['atlas'] >= 0:
        TARGET[q['atlas'], q['state']] = o
PLANT = {n: [mesh(k, k, [MAT[m] for m in mats]) for k, mats in L] for n, L in J['protos'].items()}
for i, q in enumerate(J['inst']):
    for r in Z[f'i{i}']:
        for me in PLANT[q['proto']]:
            o = thing('plant', me)
            o.matrix_world = Matrix.Translation(r[:3]) @ Matrix.Rotation(r[3], 4, 'Z') @ Matrix.Diagonal((r[4], r[4], r[5], 1))
            SHOWN.append((o, q['state']))
n = J['probes']
per = W // 4
if n:                                                              # small squares facing up that nothing else sees
    P, h, i = Z['probe'], .10, np.arange(n)
    H = (n // per + 1) * 4
    V = (P[:, None] + np.array([(-h, -h, 0), (h, -h, 0), (h, h, 0), (-h, h, 0)])).reshape(-1, 3)
    L = (np.stack([(i % per) * 4, (i // per) * 4], 1)[:, None] + np.array([(0, 0), (4, 0), (4, 4), (0, 4)])).reshape(-1, 2) / (W, H)
    F = (np.array([(0, 1, 2), (0, 2, 3)])[None] + 4 * i[:, None, None]).reshape(-1, 3)
    Z = {**{k: Z[k] for k in Z}, 'pr_v': V, 'pr_f': F, 'pr_u': L, 'pr_l': L, 'pr_n': np.tile((0, 0, 1.), (len(V), 1)), 'pr_m': np.zeros(len(F))}
    pm = bpy.data.materials.new('probe')
    pm.use_nodes = True
    PROBE = thing('probe', mesh('probe', 'pr', [pm]))
    for a in ('diffuse', 'glossy', 'transmission', 'shadow', 'volume_scatter'):
        setattr(PROBE, 'visible_' + a, False)

c = sc.cycles
c.use_adaptive_sampling = c.use_auto_tile = False                   # adaptive sampling does not work in bakes: it stops too early
c.max_bounces, c.diffuse_bounces, c.transparent_max_bounces = 12, 8, 24
c.caustics_reflective = c.caustics_refractive = False
c.sample_clamp_indirect = 6
c.bake_type = 'DIFFUSE'
bk = sc.render.bake
bk.margin, bk.margin_type, bk.use_pass_color, bk.use_pass_indirect = 2, 'EXTEND', False, True

w = bpy.data.worlds.new('w')
sc.world = w
w.use_nodes = True
nt = w.node_tree
bg = nt.nodes['Background']
sky = nt.nodes.new('ShaderNodeTexSky')
sky.sky_type, sky.sun_disc = 'NISHITA', False
az, el = map(math.radians, J['sun'])
sky.sun_elevation, sky.sun_rotation = el, az
sky.air_density, sky.dust_density, sky.ozone_density = 1., .6, 1.

LIT = []


def lamp(name, kind_, power, color, pos=(0, 0, 0), to=(0, 0, -1), **k):
    d = bpy.data.lights.new(name, kind_)
    d.energy, d.color = power, color
    for a, v in k.items():
        setattr(d, a, v)
    o = thing(name, d)
    o.location, o.rotation_euler = pos, Vector(to).to_track_quat('-Z', 'Y').to_euler()
    LIT.append(o)
    return o


def illuminate(layer, state, indoors):
    """sources of light for a layer"""
    for o in LIT:
        bpy.data.objects.remove(o)
    LIT.clear()
    nt.links.clear()
    nt.links.new(bg.outputs[0], nt.nodes['World Output'].inputs[0])
    bg.inputs[0].default_value, bg.inputs[1].default_value = (0, 0, 0, 1), 0
    if layer == 'sky':
        nt.links.new(sky.outputs[0], bg.inputs[0])
        bg.inputs[1].default_value = J['sky_power']
        for q in J['portals'] if indoors else []:                  # windows as portals: rays look for the sky where it can be seen
            if q['state'] in ('common', state):
                o = lamp('portal', 'AREA', 0, (1, 1, 1), shape='RECTANGLE', size=q['w'], size_y=q['h'])
                M = Matrix([[*q['x'], 0], [*q['y'], 0], [*q['z'], 0], [0, 0, 0, 1]]).transposed()
                M.translation = q['pos']
                o.matrix_world = M
                o.data.cycles.is_portal = True
    elif layer == 'sun':
        lamp('sun', 'SUN', J['sun_power'], J['sun_color'], to=(-math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), -math.sin(el)), angle=.0093)
    else:
        for q in J['lights']:
            if q['state'] not in ('common', state):
                continue
            k = dict(shape='DISK', size=max(q['size'], .03)) if q['kind'] == 'disc' else dict(shadow_soft_size=max(q['size'], .02))
            if q['kind'] == 'spot':
                k.update(spot_size=math.radians(q['angle']), spot_blend=.6)
            lamp('lamp', dict(disc='AREA', spot='SPOT', point='POINT')[q['kind']], q['power'], q['color'], q['pos'], q['dir'], **k)


# ---------------------------------------------------------------- baking
def bend(i):
    """tilt all normals to direction i of the three that the viewer knows (tangent space of the light map); None = straight"""
    r2, r3, r6 = math.sqrt(2 / 3), math.sqrt(1 / 3), math.sqrt(1 / 6)
    b = None if i is None else [(r2, 0, r3), (-r6, math.sqrt(.5), r3), (-r6, -math.sqrt(.5), r3)][i]
    for o, _ in SHOWN:
        for s in o.material_slots if o in TARGET.values() else []:
            t = s.material.node_tree
            q = t.nodes.get('BN')
            if b is None:
                if q:
                    t.nodes.remove(q)
                continue
            if not q:
                q = t.nodes.new('ShaderNodeNormalMap')
                q.name, q.uv_map = 'BN', 'lm'
                t.links.new(q.outputs[0], t.nodes['Principled BSDF'].inputs['Normal'])
            q.inputs[1].default_value = (*(v * .5 + .5 for v in b), 1)


def shoot(o, w, h, spp, direct):
    img = bpy.data.images.new('bk', w, h, float_buffer=True, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    for s in o.material_slots:
        t = s.material.node_tree
        q = t.nodes.get('BK') or t.nodes.new('ShaderNodeTexImage')
        q.name, q.image = 'BK', img
        t.nodes.active = q
        for z in t.nodes:
            z.select = z == q
    bpy.ops.object.select_all(action='DESELECT')
    o.hide_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    o.data.uv_layers.active = o.data.uv_layers['lm']
    c.samples = spp
    bk.use_pass_direct = direct
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'INDIRECT'} | ({'DIRECT'} if direct else set()), uv_layer='lm', use_clear=True)
    px = np.empty(w * h * 4, 'f4')
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return np.nan_to_num(px.reshape(h, w, 4)[..., :3]) * math.pi


def denoise(px):
    h, w = px.shape[:2]
    tmp = OUT + f'tmp{os.getpid()}'
    im = bpy.data.images.new('t', w, h, float_buffer=True)
    im.colorspace_settings.name = 'Non-Color'
    r = np.ones((h, w, 4), 'f4')
    r[..., :3] = px
    im.pixels.foreach_set(r.ravel())
    im.filepath_raw, im.file_format = tmp + 'a.exr', 'OPEN_EXR'
    im.save()
    bpy.data.images.remove(im)
    im = bpy.data.images.load(tmp + 'a.exr', check_existing=False)
    im.colorspace_settings.name = 'Non-Color'
    s2 = bpy.data.scenes.get('dn') or bpy.data.scenes.new('dn')
    s2.use_nodes = True
    t = s2.node_tree
    t.nodes.clear()
    i, d, o = t.nodes.new('CompositorNodeImage'), t.nodes.new('CompositorNodeDenoise'), t.nodes.new('CompositorNodeComposite')
    i.image, d.use_hdr, d.prefilter = im, True, 'NONE'
    t.links.new(i.outputs[0], d.inputs[0])
    t.links.new(d.outputs[0], o.inputs[0])
    e = s2.render
    e.resolution_x, e.resolution_y, e.resolution_percentage = w, h, 100
    e.image_settings.file_format, e.image_settings.color_mode, e.image_settings.color_depth = 'OPEN_EXR', 'RGB', '32'
    e.filepath = tmp + 'b.exr'
    s2.view_settings.view_transform = 'Raw'
    if not s2.camera:
        cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
        s2.collection.objects.link(cam)
        s2.camera = cam
    bpy.ops.render.render(write_still=True, scene='dn')
    bpy.data.images.remove(im)
    im = bpy.data.images.load(tmp + 'b.exr', check_existing=False)
    im.colorspace_settings.name = 'Non-Color'
    q = np.empty(w * h * im.channels, 'f4')
    im.pixels.foreach_get(q)
    bpy.data.images.remove(im)
    for f in 'ab':
        os.remove(tmp + f + '.exr')
    return np.maximum(q.reshape(h, w, -1)[..., :3], 0)


def clean(px, lab, kind, hid, owner, s=5.):
    """raw bake -> finished map: hidden texels filled, wide charts denoised, narrow ones smoothed along their length"""
    raw = lightfix.gutter(lightfix.repair(px, lab, hid, owner), lab)
    v, strip = lightfix.narrow(raw, lab, kind, s)
    return lightfix.gutter(np.where(strip[..., None], v, denoise(raw)), lab)


def kept(name, make):
    """what Cycles gave, untouched, stays on disk: a better cleaning later needs no new bake"""
    f = f"{OUT}raw_{name}_{J['raw'][name.split('_')[2] in ('lamp', 'dlamp')]}.npy"
    if not os.path.exists(f):
        np.save(f + '.new.npy', make().astype('f2'))
        os.replace(f + '.new.npy', f)
    return np.load(f).astype('f4')


def run(job):
    t = time.time()
    a, state, layer = job.split('_')
    for o, s in SHOWN:
        o.hide_render = o.hide_viewport = s not in ('common', state)
    if a == 'probe':
        illuminate(layer, state, False)
        px = shoot(PROBE, W, H, SPP['probe'], layer != 'sun')
        i = np.arange(n)
        x, y = (i % per) * 4 + 1, (i // per) * 4 + 1
        res = (px[y, x] + px[y + 1, x] + px[y, x + 1] + px[y + 1, x + 1]) / 4
    else:
        A = J['atlases'][int(a)]
        o = next(o for (k, s), o in TARGET.items() if k == int(a) and s in ('common', state))
        lab, narrow = lightfix.labels(Z['charts'], int(a), A['h'])
        owner = Z['charts'][:, 5]
        hid = np.unpackbits(Z[f'hid{a}_{state}'])[:lab.size].reshape(lab.shape).astype(bool)
        inside = bool(A.get('in'))
        if layer in ('sky', 'sun', 'lamp'):
            px = kept(job, lambda: (illuminate(layer, state, inside), shoot(o, W, A['h'], SPP[layer] if inside else SPP['out'], layer != 'sun'))[1])
            res = clean(px, lab, narrow, hid, owner).astype('f2')
        else:                                                      # three tilted bakes at half size; only their ratio counts
            w2, h2 = W // 2, A['h'] // 2
            lab2, narrow2 = lab[::2, ::2], narrow[::2, ::2]
            res = np.zeros((h2, w2, 3), 'f4')

            def tilted(i, l):
                illuminate(l, state, inside)
                return shoot(o, w2, h2, SPP['dir'], l != 'sun')
            for i in range(3):
                bend(i)
                for l in ('sky', 'sun') if layer == 'dday' else ('lamp',):
                    px = kept(f'{job}_{i}{l}', lambda: tilted(i, l))
                    res[..., i] += clean(px, lab2, narrow2, hid[::2, ::2], owner, 10.).mean(-1)
            bend(None)
            # calm it: light that is nearly absent has no direction worth showing
            m = res.mean(-1, keepdims=True)
            top = np.percentile(m[lab2 > 0], 95) if (lab2 > 0).any() else 1
            res = (res + .02 * top) / (m + .02 * top)
            res = res / np.maximum(res.mean(-1, keepdims=True), 1e-6)
            for ax in (0, 1):
                res = lightfix.along(res, lab2, lab2 > 0, ax, 1.2)
            res = lightfix.gutter(np.where(lab2[..., None] > 0, res, 1), lab2).astype('f2')
    np.save(OUT + job + '.new.npy', res)
    os.replace(OUT + job + '.new.npy', OUT + job + '.npy')
    print('BAKED', job, f'{time.time() - t:.1f} s', flush=True)


for job in todo:
    if time.time() - start > limit:
        break
    run(job)
