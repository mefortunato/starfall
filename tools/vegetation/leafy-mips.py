"""Mip levels for cut-out foliage.  leafy-mips.py <sheet.webp> <out.webp>
Averaging turns a spray of leaves into one smooth lump after a few levels. Here every texel of a smaller level takes most of its
cover and part of its colour from one of the four texels it stands for, so leaves and gaps stay as fine as the texels at any distance.
The levels from a quarter of the sheet's size down are stacked top to bottom in one image, `LEVELS` of them."""
import sys
import numpy as np
from PIL import Image
LEVELS, PICK, TONE = 5, 0.72, 0.45
a = np.asarray(Image.open(sys.argv[1]).convert('RGBA'), np.float32) / 255
rnd, out, w0 = np.random.default_rng(11), [], a.shape[1] // 4
for level in range(1, LEVELS + 2):
    h, w = a.shape[0] // 2, a.shape[1] // 2
    q = a[:h * 2, :w * 2].reshape(h, 2, w, 2, 4).transpose(0, 2, 1, 3, 4).reshape(h, w, 4, 4)
    one = np.take_along_axis(q, rnd.integers(0, 4, (h, w))[..., None, None], 2)[:, :, 0]
    al = q[..., 3:]; mean = np.where(al.sum(2) > 0.02, (q[..., :3] * al).sum(2) / np.maximum(al.sum(2), 1e-4), q[..., :3].mean(2))
    pick = PICK if level > 1 else 0.3
    a = np.concatenate([mean * (1 - TONE) + one[..., :3] * TONE, q[..., 3:].mean(2) * (1 - pick) + one[..., 3:] * pick], -1)
    if level > 1: out.append(np.pad(a, ((0, 0), (0, w0 - w), (0, 0))))
im = Image.fromarray((np.clip(np.concatenate(out), 0, 1) * 255 + .5).astype(np.uint8), 'RGBA')
im.save(sys.argv[2], quality=88, method=6, exact=True); print(sys.argv[2].split('/')[-1], im.size)
