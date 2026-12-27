# Packs the textures of the undergrowth kit (build-undergrowth.mjs):  undergrowth-atlas.py <assets-src/polyhaven> <json> <out dir>
import json, os, sys, numpy as np
from PIL import Image
src, spec, out = sys.argv[1], json.loads(sys.argv[2]), sys.argv[3]
S = spec['SHEET']; t = S['tile']; sheet = np.zeros((S['height'], S['width'], 4))
def grow(rgb, a, steps=24):   # spread leaf colour under the cut-out so the small mip levels do not darken
    known = a > 0.3; c = np.where(known[..., None], rgb, 0); w = known.astype(float)
    for _ in range(steps):
        s = np.zeros_like(c); n = np.zeros_like(w)
        for d in ((0, 1), (0, -1), (1, 0), (-1, 0)): s += np.roll(c * w[..., None], d, (0, 1)); n += np.roll(w, d, (0, 1))
        new = (w == 0) & (n > 0); c[new] = (s / np.maximum(n, 1)[..., None])[new]; w[new] = 1
    mean = rgb[known].mean(0); c[w == 0] = mean
    return c
for i, name in enumerate(S['order']):
    d = os.path.join(src, name, 'textures')
    rgb = np.asarray(Image.open(f'{d}/{name}_diff_1k.jpg').convert('RGB').resize((t, t), Image.LANCZOS)).astype(float)
    a = np.asarray(Image.open(f'{d}/{name}_alpha_1k.png').convert('L').resize((t, t), Image.LANCZOS)).astype(float) / 255
    rgb = grow(rgb, a); m = rgb[a > 0.3].mean(0); rgb = np.clip(rgb * (0.35 + 0.65 * np.array(S['mean'][name]) / m), 0, 255)
    x, y = (i % (S['width'] // t)) * t, (i // (S['width'] // t)) * t
    sheet[y:y + t, x:x + t] = np.dstack([rgb, a * 255])
Image.fromarray(np.clip(sheet + .5, 0, 255).astype('uint8'), 'RGBA').save(f'{out}/undergrowth.webp', quality=84, method=6, exact=True)
for kind, f, q in (('', 'diff', 84), ('_n', 'nor_gl', 82)):
    im = Image.new('RGB', (2048, 1024))
    for i, name in enumerate(spec['ROCK_SETS']): im.paste(Image.open(f'{src}/{name}/textures/{name}_{f}_1k.jpg').convert('RGB'), (i * 1024, 0))
    im.save(f'{out}/rocks{kind}.webp', quality=q, method=6)
print([(f, os.path.getsize(f'{out}/{f}') // 1024) for f in ('undergrowth.webp', 'rocks.webp', 'rocks_n.webp')], 'KB')
