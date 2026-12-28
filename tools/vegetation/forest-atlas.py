#!/usr/bin/env python3
"""Packs the baked foliage tiles of build-forest.mjs into the shipped atlases.  python3 forest-atlas.py <workDir> <recipe.json> <outDir>
  forest_leaf.webp    4096 x 2048  colour + coverage, forest_leaf_md.webp the same at half size
  forest_leaf_n.webp  2048 x 1024  R,G normal in the card's frame, B light let through"""
import json, pathlib, sys
import numpy as np
from PIL import Image
work, rec, out = pathlib.Path(sys.argv[1]), json.load(open(sys.argv[2])), pathlib.Path(sys.argv[3])
COLS, ROWS, T, W, H = 12, 6, 341, 4096, 2048
lin = lambda a: a ** 2.2
def shrink(a, n):  # premultiplied box downsample of an RGBA float tile
    k = 1023 // n; m = k * n; a = a[:m, :m].reshape(n, k, n, k, -1).mean((1, 3)); return a
def bleed(rgb, a):  # fills the empty surround with the nearest leaf colours so mip levels never go dark at the edge
    rgb, w = rgb * a, a.copy()
    acc, aw = rgb.copy(), w.copy()
    for r in (1, 2, 4, 8, 16, 32, 64, 128):
        s = sum(np.roll(rgb, d, (0, 1)) for d in ((r, 0), (-r, 0), (0, r), (0, -r))) + rgb; q = sum(np.roll(w, d, (0, 1)) for d in ((r, 0), (-r, 0), (0, r), (0, -r))) + w
        rgb, w = s / 5, q / 5
        acc += rgb * 0.02 * 0.5 ** np.log2(r); aw += w * 0.02 * 0.5 ** np.log2(r)
    return acc / np.maximum(aw, 1e-7)
col, nrm = np.zeros((H, W, 4), np.float32), np.zeros((H, W, 3), np.float32); nrm[...] = (.5, .5, .5)
for si, s in enumerate(rec['sets']):
    tiles = []
    for e in range(rec['exemplars']):
        for view in ('top', 'side'):
            a, b = [np.asarray(Image.open(work / f'{s}_{e}_{view}_{p}.png').convert('RGBA').resize((1023, 1023), Image.BOX), np.float32) / 255 for p in (0, 1)]
            al = a[..., 3:]; c = shrink(np.concatenate([lin(a[..., :3]) * al, b[..., :3] * al, al], -1), T); tiles.append(c)
    al = np.stack([t[..., 6] for t in tiles]); mean = np.stack([t[..., :3] for t in tiles]).sum((0, 1, 2)) / al.sum()
    gain = (lin(np.array(rec['tint'][s]) / 255.) / mean) ** np.array([.9, .9, .9]); print(s, 'cover %.2f' % al.mean(), 'gain', gain.round(2))
    for ti, t in enumerate(tiles):
        k = si * len(tiles) + ti; y, x = (k // COLS) * T, (k % COLS) * T; a = t[..., 6:]
        flat = bleed(t[..., :6] / np.maximum(a, 1e-5), a)
        col[y:y + T, x:x + T, :3] = np.clip(flat[..., :3] * gain, 0, 1) ** (1 / 2.2)
        edge = np.minimum.outer(*(np.minimum(np.arange(T), np.arange(T)[::-1]),) * 2)[..., None]
        col[y:y + T, x:x + T, 3:] = np.clip(a * 1.25, 0, 1) * np.clip((edge - 3) / 6, 0, 1)
        nrm[y:y + T, x:x + T] = flat[..., 3:6]
im = Image.fromarray((np.clip(col, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA')
im.save(out / 'forest_leaf.webp', quality=82, method=6, exact=True)
im.resize((W // 2, H // 2), Image.BOX).save(out / 'forest_leaf_md.webp', quality=82, method=6, exact=True)
Image.fromarray((np.clip(nrm, 0, 1) * 255 + .5).astype(np.uint8)).resize((W // 2, H // 2), Image.BOX).save(out / 'forest_leaf_n.webp', quality=85, method=6)
for f in ('forest_leaf', 'forest_leaf_md', 'forest_leaf_n'): print(f, (out / f'{f}.webp').stat().st_size // 1024, 'KB')
