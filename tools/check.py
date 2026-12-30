#!/usr/bin/env python3
"""Before publishing:  python3 tools/check.py [more words that must not appear ...]

Sizes, files over 100 MB, links to files that do not exist, files nothing refers to, and private data: metadata in pictures, home folders, e-mail addresses,
and every word in the file .private-words beside the repository or in the arguments (names, addresses; that file stays out of git)."""
import gzip
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIMIT = 1000                                       # MB on GitHub Pages
WORDS = sys.argv[1:]
for f in (os.path.join(ROOT, '..', '.private-words'),):
    if os.path.exists(f):
        WORDS += [w.strip() for w in open(f, encoding='utf8') if w.strip()]
bad = 0


def fault(*a):
    global bad
    bad += 1
    print('  !', *a)


def files():
    r = subprocess.run(['git', '-C', ROOT, 'ls-files', '-co', '--exclude-standard', '-z'], capture_output=True)
    if r.returncode:
        sys.exit('not a git repository: ' + r.stderr.decode())
    return sorted(f for f in r.stdout.decode().split('\0') if f and os.path.isfile(os.path.join(ROOT, f)))


F = files()
size = {f: os.path.getsize(os.path.join(ROOT, f)) for f in F}
print(f'{len(F)} files, {sum(size.values()) / 1e6:.0f} of {LIMIT} MB')
groups = {}
for f, n in size.items():
    p = f.split('/')
    groups['/'.join(p[:2]) if p[0] == 'models' else p[0] if len(p) > 1 else '(root)'] = groups.get('/'.join(p[:2]) if p[0] == 'models' else p[0] if len(p) > 1 else '(root)', 0) + n
for g, n in sorted(groups.items(), key=lambda q: -q[1]):
    print(f'  {n / 1e6:8.1f} MB  {g}')
if sum(size.values()) > LIMIT * .95e6:
    fault('hardly any room left on GitHub Pages')
for f, n in size.items():
    if n > 95e6:
        fault(f, f'{n / 1e6:.0f} MB: GitHub refuses files over 100 MB')

print('private data')
MAIL = re.compile(rb'[\w.+-]{2,}@[\w-]+\.(?:com|org|net|de|edu|io)\b')
HOME = re.compile(rb'(?:/home/|/Users/|[A-Z]:\\Users\\|/mnt/c/Users/)[\w.-]+')
words = [(w, w.lower().encode()) for w in WORDS]
MARK = {'.jpg': (b'Exif\0', b'http://ns.adobe.com', b'GPS'), '.png': (b'eXIf', b'tEXt', b'iTXt'), '.webp': (b'EXIF', b'XMP ')}
for f in F:
    if '/vendor/' in '/' + f:
        continue
    b = open(os.path.join(ROOT, f), 'rb').read()
    e = os.path.splitext(f)[1].lower()
    if e == '.gz':
        b = gzip.decompress(b)
    for k in MARK.get(e, ()):
        if k in (b[:65536] if e == '.jpg' else b):
            fault(f, 'has metadata', k.decode('latin1').strip('\0'))
    small = b.lower()
    binary = e in ('.ktx2', '.pack', '.m4a', '.glb', '.gz', '.jpg', '.png', '.webp')
    short = not binary or (len(b) < 3e6 and e in ('.glb', '.gz', '.m4a'))      # in packed pictures short words turn up by chance
    hit = [w for w, r in words if (short or len(w) > 5) and r in small]
    if not binary:
        for r in (MAIL, HOME):
            for m in set(r.findall(b)):
                if m not in (b'noreply@anthropic.com', b'git@github.com'):
                    fault(f, m.decode())
    for w in hit:
        fault(f, 'contains a private word:', w[:2] + '…')

print('links')
have = set(F)
for f in F:
    if f.endswith(('.js', '.html', '.md', '.mjs')) and '/vendor/' not in '/' + f:
        t = open(os.path.join(ROOT, f), encoding='utf8').read()
        L = re.findall(r'''(?:from|import)\s*\(?\s*['"](\.{1,2}/[^'"?#]+)''', t) + re.findall(r'(?:href|src)="(?!https?:|data:|#|/)([^"?#$]+)"', t)
        if f.endswith('.md'):
            t = re.sub(r'```.*?```', '', t, flags=re.S)
            L = re.findall(r'\]\((?!https?:|#)([^)#\s]+)', t)
        for q in L:
            p = os.path.normpath(os.path.join(os.path.dirname(f), q))
            if p not in have and not any(h.startswith(p + '/') for h in have):
                fault(f, 'points to', q, 'which is not there')
for m in json.load(open(os.path.join(ROOT, 'models.json')))['models']:
    if not m.get('base'):
        for q in ('index.html', m['poster']):
            if f"models/{m['id']}/{q}" not in have:
                fault('models.json:', m['id'], 'has no', q)
print('files nothing asks for')
text = {f: open(os.path.join(ROOT, f), encoding='utf8').read() for f in F if f.endswith(('.js', '.html', '.json', '.webmanifest', '.css')) and '/vendor/' not in '/' + f}
shared = ' '.join(t for f, t in text.items() if f.startswith('engine/'))
for m in sorted({f.split('/')[1] for f in F if f.startswith('models/')}):
    top = f'models/{m}/'
    own = ' '.join(t for f, t in text.items() if f.startswith(top))
    packed = set(json.loads(text.get(top + 'assets/small.json', '{}')))
    idle = []
    for f in F:
        if not f.startswith(top + 'assets/'):
            continue
        name = f[len(top + 'assets/'):]
        stem = re.sub(r'(\.bin|\.json|\.glb)?\.\w+$', '', os.path.basename(name))
        base = re.sub(r'^(coll|small)_\w+$', r'\1_', re.sub(r'^\d+_(?=d[DN]$)', '', stem))       # one per state, numbered
        if name in packed or not (re.search(rf'(?<![\w-]){re.escape(base)}', own + shared)):
            idle.append(name)
    if idle:
        fault(m, len(idle), 'files,', f"{sum(size[top + 'assets/' + n] for n in idle) / 1e6:.1f} MB:", ', '.join(idle[:8]) + (' …' if len(idle) > 8 else ''))
print(f'{bad} findings' if bad else 'nothing found')
sys.exit(1 if bad else 0)
