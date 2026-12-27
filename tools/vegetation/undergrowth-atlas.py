# Packs the textures of the undergrowth kit (build-undergrowth.mjs):  undergrowth-atlas.py <assets-src/polyhaven> <json> <out dir>
import json, os, sys, numpy as np
from PIL import Image
src, spec, out = sys.argv[1], json.loads(sys.argv[2]), sys.argv[3]
S = spec['SHEET']; t = S['tile']; sheet = np.zeros((S['height'], S['width'], 4))
def grow(rgb, a, steps=24):   # spread leaf colour under the cut-out so the small mip levels do not darken
    lum = rgb.mean(-1); known = (a > 0.3) & (lum > lum[a > 0.6].mean() * 0.35);   # the scan's black backdrop shows at some edges
    c = np.where(known[..., None], rgb, 0); w = known.astype(float)
    for _ in range(steps):
        s = np.zeros_like(c); n = np.zeros_like(w)
        for d in ((0, 1), (0, -1), (1, 0), (-1, 0)): s += np.roll(c * w[..., None], d, (0, 1)); n += np.roll(w, d, (0, 1))
        new = (w == 0) & (n > 0); c[new] = (s / np.maximum(n, 1)[..., None])[new]; w[new] = 1
    mean = rgb[known].mean(0); c[w == 0] = mean
    return c
for i, name in enumerate(S['order']):
    x, y = (i % (S['width'] // t)) * t, (i // (S['width'] // t)) * t
    if name == 'reed':   # painted: fibres along the blade, green with a dry tip; a brown seed head at the right
        r = np.random.default_rng(5); fibre = np.convolve(r.random(t), np.ones(3) / 3, 'same'); v = np.linspace(1, 0, t)[:, None]; blot = np.asarray(Image.fromarray((r.random((12, 6)) * 255).astype('uint8')).resize((t, t), Image.BICUBIC)) / 255.
        dry = np.clip((v - 0.72) * 3 + (blot - 0.55) * 1.1, 0, 1)[..., None]; c = np.array([92, 112, 50.]) * (1 - dry) + np.array([164, 146, 92.]) * dry
        c = c * (0.78 + 0.44 * fibre[None, :, None]) * (0.62 + 0.38 * np.clip(v * 3, 0, 1))[..., None]; k = int(t * 0.74)
        c[:, k:] = np.array([104, 74, 46.]) * (0.7 + 0.6 * r.random((t, t - k, 1))); sheet[y:y + t, x:x + t] = np.dstack([c, np.full((t, t), 255.)]); continue
    d = os.path.join(src, name, 'textures')
    rgb = np.asarray(Image.open(f'{d}/{name}_diff_1k.jpg').convert('RGB').resize((t, t), Image.LANCZOS)).astype(float)
    a = np.asarray(Image.open(f'{d}/{name}_alpha_1k.png').convert('L').resize((t, t), Image.LANCZOS)).astype(float) / 255
    rgb = grow(rgb, a); m = rgb[a > 0.3].mean(0); rgb = np.clip(rgb * (0.35 + 0.65 * np.array(S['mean'][name]) / m), 0, 255)
    sheet[y:y + t, x:x + t] = np.dstack([rgb, a * 255])
Image.fromarray(np.clip(sheet + .5, 0, 255).astype('uint8'), 'RGBA').save(f'{out}/undergrowth.webp', quality=84, method=6, exact=True)
for kind, f, q in (('', 'diff', 84), ('_n', 'nor_gl', 82)):
    im = Image.new('RGB', (2048, 1024))
    for i, name in enumerate(spec['ROCK_SETS']): im.paste(Image.open(f'{src}/{name}/textures/{name}_{f}_1k.jpg').convert('RGB'), (i * 1024, 0))
    im.save(f'{out}/rocks{kind}.webp', quality=q, method=6)
print([(f, os.path.getsize(f'{out}/{f}') // 1024) for f in ('undergrowth.webp', 'rocks.webp', 'rocks_n.webp')], 'KB')
