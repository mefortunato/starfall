"""Legibility numbers for V.3: python3 artifacts/stepV3/analyze.py before after > table.
Alien pixels = |with - without| over the same camera; ground = the ring of pixels around them in the 'without' shot."""
import sys, os, colorsys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
HERE = os.path.dirname(os.path.abspath(__file__))
TYPES = ['skitter', 'spitter', 'carapace', 'broodmother', 'tyrant']

def lab(rgb):
    c = rgb / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = c @ M.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)

def measure(tag, t, d):
    a = np.asarray(Image.open(f'{HERE}/{tag}/{t}-{d}m.png').convert('RGB')).astype(float)
    b = np.asarray(Image.open(f'{HERE}/{tag}/_bg-{t}-{d}m.png').convert('RGB')).astype(float)
    diff = np.abs(a - b).sum(-1)
    mask = diff > 30
    mask = ndi.binary_opening(mask, iterations=1) if mask.sum() > 60 else mask
    lbl, n = ndi.label(ndi.binary_dilation(mask, iterations=3))
    if n == 0: return None
    big = np.argmax(ndi.sum(mask, lbl, range(1, n + 1))) + 1
    mask &= lbl == big
    if mask.sum() < 3: return None
    ys, xs = np.nonzero(mask)
    pad = max(8, int(0.8 * max(np.ptp(xs), np.ptp(ys))))
    ring = ndi.binary_dilation(mask, iterations=pad) & ~ndi.binary_dilation(mask, iterations=3)
    A, G = lab(a[mask]).mean(0), lab(b[ring]).mean(0)
    dE = float(np.linalg.norm(A - G))
    hsv = lambda arr: colorsys.rgb_to_hsv(*(arr.mean(0) / 255))
    ha, hg = hsv(a[mask]), hsv(b[ring])
    dh = abs(ha[0] - hg[0]); dh = min(dh, 1 - dh) * 360
    # fraction of alien pixels whose own dE vs the ground mean is above 15 (clearly visible)
    per = np.linalg.norm(lab(a[mask]) - G, axis=1)
    med = float(np.median(per))
    cen = (int(xs.mean()), int(ys.mean()))
    return dict(med=med, cen=cen, px=int(mask.sum()), dE=dE, dL=float(A[0] - G[0]), dh=dh, vis=float((per > 15).mean()),
                rgb=tuple(int(v) for v in a[mask].mean(0)), g=tuple(int(v) for v in b[ring].mean(0)))

if __name__ == '__main__':
    tags = sys.argv[1:] or ['before', 'after']
    for tag in tags:
        print(f'\n### {tag}\n')
        print('| type | dist | alien px | alien rgb | ground rgb | dE(Lab) | dL | dHue deg | median px dE | px with dE>15 |')
        print('|---|---|---|---|---|---|---|---|---|---|')
        for t in TYPES:
            for d in (8, 30, 80):
                try: r = measure(tag, t, d)
                except FileNotFoundError: continue
                if not r: print(f'| {t} | {d} m | - | not found | | | | | | |'); continue
                print(f"| {t} | {d} m | {r['px']} | {r['rgb']} | {r['g']} | {r['dE']:.1f} | {r['dL']:+.1f} | {r['dh']:.0f} | {r['med']:.0f} | {r['vis']*100:.0f}% |")

    # contact sheet: 80 m and 30 m crops (8x / 4x nearest-neighbour) of every type, one row per tag
    for d, z in ((80, 8), (30, 4)):
        W, H = 160, 100
        sheet = Image.new('RGB', (W * z // 2 * len(TYPES) // 1, 0)) if False else None
        rows = []
        for tag in tags:
            row = Image.new('RGB', (W * len(TYPES) // 1, H), (0, 0, 0))
            for i, t in enumerate(TYPES):
                try: r = measure(tag, t, d)
                except FileNotFoundError: r = None
                cx, cy = (r['cen'] if r else (640, 360))
                im = Image.open(f'{HERE}/{tag}/{t}-{d}m.png').convert('RGB')
                cx = min(max(cx, W // 2), 1280 - W // 2); cy = min(max(cy, H // 2), 720 - H // 2)
                crop = im.crop((cx - W // 2, cy - H // 2, cx + W // 2, cy + H // 2))
                row.paste(crop, (i * W, 0))
            rows.append(row)
        sheet = Image.new('RGB', (W * len(TYPES), H * len(rows)))
        for i, r in enumerate(rows): sheet.paste(r, (0, i * H))
        sheet = sheet.resize((sheet.width * 2, sheet.height * 2), Image.NEAREST)
        sheet.save(f'{HERE}/sheet-{d}m.png')
