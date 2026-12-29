"""Pictures -> KTX2 (UASTC, zstd), small versions in packs. Needs the program `ktx` of KTX-Software 4.3 or later: on the
PATH, or its place in KIT_KTX."""
import glob
import json
import os
import shutil
import struct
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
from . import textures
from .geo import MATS

PART = 9_000_000
CODEC = '4'                              # raise it when the encoding below changes: all textures are written again


def program(name, env):
    """path of a helper program: environment variable first, then PATH"""
    p = os.path.expanduser(os.environ.get(env, '')) or shutil.which(name)
    if not p or not os.path.exists(p):
        raise SystemExit(f'"{name}" was not found: put it on the PATH or set {env}=/path/to/{name}')
    return p


def ktx(png, out, *how):
    exe = program('ktx', 'KIT_KTX')
    env = {**os.environ, 'LD_LIBRARY_PATH': os.path.join(os.path.dirname(exe), '..', 'lib') + ':' + os.environ.get('LD_LIBRARY_PATH', '')}
    r = subprocess.run([exe, 'create', *how, png, out], env=env, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f'ktx failed for {out}: {r.stderr[-800:]}')


def picture(png, out, kind, alpha):
    """kind: map (colour) | nrm | rtex"""
    srgb = kind == 'map'
    ktx(png, out, '--format', ('R8G8B8A8' if alpha else 'R8G8B8') + ('_SRGB' if srgb else '_UNORM'),
        *([] if srgb else ['--assign-tf', 'linear', '--assign-primaries', 'none']),
        '--encode', 'uastc', '--uastc-quality', '1', '--uastc-rdo', '--uastc-rdo-l', '1.8' if srgb else '1.2', '--zstd', '15', '--generate-mipmap')


def light(png, out, lamp=False, quick=False, linear=False):
    how = ['--encode', 'uastc', '--uastc-quality', '0' if quick else '2' if lamp else '1', '--zstd', '3' if quick else '15']
    if not quick:
        how += ['--uastc-rdo', '--uastc-rdo-l', '.5' if lamp else '1']
    ktx(png, out, '--format', 'R8G8B8_UNORM' if linear else 'R8G8B8_SRGB', *(['--assign-tf', 'linear', '--assign-primaries', 'none'] if linear else []), *how)


# ---------------------------------------------------------------- textures
def used(materials):
    """texture files that the materials name: {file: map|nrm|rtex}"""
    have = files()
    out = {}
    for M in materials:
        t = M['tex']
        for k, e in (('map', ''), ('nrm', '_n'), ('rtex', '_r')):
            n = t if k == 'map' else M[k] if M[k] is not None else t + e if t and t + e in have else None
            if n:
                out[n] = k
    return out


def files():
    """all texture files the declared textures give"""
    return {n + e for n in textures.SPECS for e in textures.parts_of(n)}


def build_textures(s, down=False):
    """draw and encode what is new or changed; returns the names that belong to no declared texture. down: bump maps count green
    downwards, as HouseWorld reads them"""
    P, A, S_ = s.work + 'tex/', s.assets + 'tex/', s.work + 'small/tex/'
    for d in (P, A, S_):
        os.makedirs(d, exist_ok=True)
    mats = {c.m for o in s.objects for c in o.ch} | {c.m for p in s.S.protos.values() for l in p.values() for o in l for c in o.ch}
    want = used([MATS[m] for m in mats])
    stamps = json.load(open(P + 'stamps.json')) if os.path.exists(P + 'stamps.json') else {}
    lost = sorted(n for n in want if n not in files())
    src = sorted({n if n in textures.SPECS else n[:-2] for n in want if n not in lost})
    stamp = lambda n: textures.digest(n) + CODEC + ('d' if down and n + '_n' in want else '')
    todo = [n for n in src if stamps.get(n) != stamp(n) or not all(os.path.exists(A + n + e + '.ktx2') and os.path.exists(P + n + e + '.png')
                                                                         and os.path.exists(S_ + n + e + '.ktx2') for e in textures.parts_of(n) if n + e in want)]

    def one(n):
        textures.draw(n, P)
        for e in textures.parts_of(n):
            f, k = n + e, want.get(n + e)
            if not k:
                continue
            im = Image.open(P + f + '.png')
            al = im.mode == 'RGBA'
            w, h = im.size
            # roughness needs no fine detail, and bumps of matt things (gravel, stone, rugs) are the largest files of all
            half = 2 if max(im.size) >= 512 and (k == 'rtex' or k == 'nrm' and textures.mean_rough(n) >= .8) else 1
            size = tuple(max(4, q // half // 4 * 4) for q in im.size)
            if im.size != size:
                im = im.resize(size, Image.LANCZOS)
                im.save(P + f + '.png')
                w, h = size
            q = max(1, min(8, max(w, h) // (256 if k == 'map' else 128)))
            with tempfile.TemporaryDirectory() as t:
                if down and k == 'nrm':
                    v = np.array(im.convert('RGB'))
                    v[..., 1] = 255 - v[..., 1]
                    im = Image.fromarray(v)
                im.save(t + '/a.png', compress_level=1)
                picture(t + '/a.png', A + f + '.ktx2', k, al)
                im.resize(tuple(max(4, v // q // 4 * 4) for v in (w, h)), Image.LANCZOS).save(t + '/s.png')
                picture(t + '/s.png', S_ + f + '.ktx2', k, al)
        return n, stamp(n)
    with ThreadPoolExecutor(8) as ex:
        for n, d in ex.map(one, todo):
            stamps[n] = d
            s.say('texture', n)
    json.dump(stamps, open(P + 'stamps.json', 'w'))
    for f in glob.glob(A + '*.ktx2'):
        if os.path.basename(f)[:-5] not in want:
            os.remove(f)
    return lost


def small_packs(s, maps):
    """everything the first picture needs, small, in one or two downloads"""
    names = sorted(os.path.basename(f)[:-5] for f in glob.glob(s.assets + 'tex/*.ktx2'))
    F = [(f'lm/s/{n}.ktx2', s.work + f'small/lm/{n}.ktx2') for n in maps] + [(f'tex/s/{n}.ktx2', s.work + f'small/tex/{n}.ktx2') for n in names]
    parts, ix = [b''], {}
    for k, f in F:
        b = open(f, 'rb').read()
        if len(parts[-1]) + len(b) > PART:
            parts.append(b'')
        ix[k] = [len(parts) - 1, len(parts[-1]), len(b)]
        parts[-1] += b + bytes(-len(b) % 8)
    for f in glob.glob(s.assets + 'small_*.pack'):
        if int(f.rsplit('_', 1)[1][:-5]) >= len(parts):
            os.remove(f)
    from .pack import save
    for i, b in enumerate(parts):
        save(f'{s.assets}small_{i}.pack', b)
    save(s.assets + 'small.json', json.dumps(ix, separators=(',', ':')).encode())
    s.say(f'small versions: {len(F)} files, {sum(map(len, parts)) / 1e6:.1f} MB')


# ---------------------------------------------------------------- tighter zstd, without any loss
def squeeze(path):
    """repack the zstd layer of a .ktx2 at the highest level; the picture stays the same byte for byte"""
    Z = lambda a, b: subprocess.run([program('zstd', 'KIT_ZSTD'), '-q', '--no-check', *a], input=b, stdout=subprocess.PIPE, check=True).stdout
    b = open(path, 'rb').read()
    if b[:12] != b'\xabKTX 20\xbb\r\n\x1a\n' or struct.unpack('<I', b[44:48])[0] != 2:
        return 0
    n = max(1, struct.unpack('<I', b[40:44])[0])
    L = [struct.unpack('<3Q', b[80 + 24 * i:104 + 24 * i]) for i in range(n)]
    raw = [Z(['-d', '--long=31', '-c'], b[o:o + c]) for o, c, _ in L]
    new = []
    for r, (o, c, u) in zip(raw, L):
        with tempfile.NamedTemporaryFile() as t:             # a file, so that zstd knows the size
            t.write(r)
            t.flush()
            z = Z(['--ultra', '-22', '-c', t.name], None)
        new.append(z if len(z) < c else b[o:o + c])
    out = bytearray(b[:min(o for o, _, _ in L)])
    pos = {}
    for i in sorted(range(n), key=lambda i: L[i][0]):
        pos[i] = len(out)
        out += new[i]
    for i in range(n):
        out[80 + 24 * i:104 + 24 * i] = struct.pack('<3Q', pos[i], len(new[i]), L[i][2])
    if [Z(['-d', '--long=31', '-c'], bytes(out[pos[i]:pos[i] + len(new[i])])) for i in range(n)] != raw:
        raise SystemExit(f'{path}: repacking changed the picture')
    if len(out) >= len(b):
        return 0
    with open(path + '.new', 'wb') as f:
        f.write(out)
    os.replace(path + '.new', path)
    return len(b) - len(out)


def squeeze_all(s):
    F = glob.glob(s.assets + '*/*.ktx2') + glob.glob(s.assets + 'lm/m/*.ktx2') + glob.glob(s.work + 'small/*/*.ktx2')
    with ThreadPoolExecutor(8) as ex:
        n = sum(ex.map(squeeze, F))
    s.say(f'repacked {len(F)} files without loss, {n / 1e6:.2f} MB saved')
