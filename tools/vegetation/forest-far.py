"""Packs the impostor sheets of forest-impostor.mjs: colours bled into the empty surround so far mip levels keep their tone."""
import json, pathlib, sys
import numpy as np
from PIL import Image, ImageFilter
work, out, I, names = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), json.loads(sys.argv[3]), sys.argv[4].split(',')
sw, sh = I['az'] * I['tile'], len(I['el']) * I['tile']
col, nrm = Image.new('RGBA', (I['width'], I['height'])), Image.new('RGB', (I['width'], I['height']), (128, 200, 128))
for k, n in enumerate(names):
    for ps, sheet in ((0, col), (1, nrm)):
        a = np.asarray(Image.open(work / f'imp_{n}_{ps}.png').convert('RGBA'), np.float32) / 255
        al = a[..., 3:]; rgb = a[..., :3] * al; w = al.copy()
        mean = rgb.sum((0, 1)) / al.sum()
        fill, fw = rgb.copy(), w.copy()
        for r in (2, 5, 12):
            pr = np.asarray(Image.fromarray((rgb * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), np.float32) / 255
            pw = np.asarray(Image.fromarray((w[..., 0] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), np.float32)[..., None] / 255
            fill += pr * 0.05 / r; fw += pw * 0.05 / r
        full = (fill + mean * 1e-4) / (fw + 1e-4)
        im = np.concatenate([full, np.clip(al * 1.15, 0, 1)], -1) if ps == 0 else full
        sheet.paste(Image.fromarray((np.clip(im, 0, 1) * 255 + .5).astype(np.uint8)), ((k % I['cols']) * sw, (k // I['cols']) * sh))
col.save(out / 'forest_far.webp', quality=84, method=6, exact=True); nrm.save(out / 'forest_far_n.webp', quality=82, method=6)
for im, f in ((col, 'forest_far_md.webp'), (nrm, 'forest_far_n_md.webp')):   # Low
    im.resize((im.width // 2, im.height // 2), Image.BOX).save(out / f, quality=84, method=6, **({'exact': True} if im.mode == 'RGBA' else {}))
print('impostors', names, [(out / f).stat().st_size // 1024 for f in ('forest_far.webp', 'forest_far_n.webp')], 'KB')
