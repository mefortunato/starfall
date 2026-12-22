#!/usr/bin/env python3
"""Builds the surface textures in client/public/textures/ (visual overhaul, Track V).

  python3 tools/textures/build-scan-textures.py

Scans come from Poly Haven (CC0, https://polyhaven.com/license), downloaded once into assets-src/polyhaven/ (git-ignored).
The Aurex hull panel sheet is generated here from a fixed seed (own work). Needs numpy and Pillow.

Packing (one sample gives several channels, so the terrain shader stays inside 16 samplers):
  <layer>_albedo.webp   colour with its average divided out (mean = GREY), so the game's palettes still decide the hue
  <layer>_normal.webp   RG = tangent normal (OpenGL), B = height for layer blending
  terrain_roughness.webp  R grass, G dirt, B rock
  struct_*_normal.webp  RG = normal, B = height; struct_*_rough.webp  R roughness, G tone (albedo multiplier), B metal wear
"""
import json, pathlib, urllib.request
import numpy as np
from PIL import Image, ImageFilter

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC, OUT = ROOT / 'assets-src/polyhaven', ROOT / 'client/public/textures'
GREY = 0.5            # mean of every albedo after normalising; the shaders multiply by 1 / GREY
SIZE = 1024
UA = {'User-Agent': 'asset-fetch/1.0'}

def fetch(asset, kind):
    """kind: Diffuse | nor_gl | Rough | AO | Displacement, 1k jpg."""
    path = SRC / f'{asset}_{kind}.jpg'
    if not path.exists():
        SRC.mkdir(parents=True, exist_ok=True)
        files = json.load(urllib.request.urlopen(urllib.request.Request(f'https://api.polyhaven.com/files/{asset}', headers=UA)))
        url = files[kind]['1k']['jpg']['url']
        path.write_bytes(urllib.request.urlopen(urllib.request.Request(url, headers=UA)).read())
    im = Image.open(path)
    return np.asarray(im.convert('RGB') if kind in ('Diffuse', 'nor_gl') else im.convert('L').resize((SIZE, SIZE)), dtype=np.float32) / 255

def save(name, arr, quality):
    im = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8))
    im.save(OUT / name, quality=quality, method=6)
    print(f'{name:32s} {(OUT / name).stat().st_size // 1024} KB  mean {arr.reshape(-1, 3).mean(0).round(2)}')

def blur_wrap(a, r):
    """Gaussian blur that wraps, so the result still tiles."""
    n = a.shape[0]
    f = np.fft.fftfreq(n)[:, None] ** 2 + np.fft.fftfreq(n)[None, :] ** 2
    k = np.exp(-2 * (np.pi * r) ** 2 * f)
    if a.ndim == 2: return np.fft.ifft2(np.fft.fft2(a) * k).real.astype(np.float32)
    return np.stack([blur_wrap(a[..., c], r) for c in range(a.shape[2])], -1)

def norm01(h):
    lo, hi = np.percentile(h, [1, 99]); return np.clip((h - lo) / (hi - lo + 1e-6), 0, 1)

def albedo(asset, chroma, flatten, contrast=1.0):
    """Linear albedo x AO, low frequencies partly removed (they are what makes tiling visible), mean divided out."""
    lin = fetch(asset, 'Diffuse') ** 2.2 * (0.35 + 0.65 * fetch(asset, 'AO')[..., None])
    low = blur_wrap(lin, 90)
    lin = lin / (low * flatten + lin.mean((0, 1)) * (1 - flatten))
    lum = lin @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    lin = lum[..., None] * (1 - chroma) + lin * chroma
    lin = np.maximum(lin, 0) ** contrast
    lin = lin / lin.mean() * (GREY ** 2.2)
    return np.clip(lin, 0, 1) ** (1 / 2.2)

def normal_height(asset):
    n = fetch(asset, 'nor_gl')
    return np.stack([n[..., 0], n[..., 1], norm01(fetch(asset, 'Displacement'))], -1)

def hull():
    """Aurex hull: nested rectangular panels with bevelled seams, bolts, vents and recessed service strips. Tiles."""
    rng = np.random.default_rng(77)
    n = SIZE; h = np.ones((n, n), np.float32) * 0.6
    tone = np.ones((n, n), np.float32); rough = np.full((n, n), 0.42, np.float32); wear = np.zeros((n, n), np.float32)
    yy, xx = np.mgrid[0:n, 0:n]
    def panel(x, y, w, hh, depth):
        if depth > 0 and (w > 150 or hh > 150) and rng.random() < 0.93 or max(w, hh) > 420:
            if w >= hh:
                c = int(w * rng.choice([0.34, 0.5, 0.62])); panel(x, y, c, hh, depth - 1); panel(x + c, y, w - c, hh, depth - 1)
            else:
                c = int(hh * rng.choice([0.34, 0.5, 0.62])); panel(x, y, w, c, depth - 1); panel(x, y + c, w, hh - c, depth - 1)
            return
        s = np.s_[y:y + hh, x:x + w]
        ex = np.minimum(xx[s] - x, x + w - 1 - xx[s]); ey = np.minimum(yy[s] - y, y + hh - 1 - yy[s])
        cut = 14 * rng.integers(0, 2)
        e = np.minimum(np.minimum(ex, ey), np.maximum((ex + ey - cut) * 0.707, 0) if cut else 1e9)
        lift = rng.choice([0.0, 0.0, 0.05, -0.05])
        seam = np.clip((e - 2.0) / 4.0, 0, 1)
        h[s] = 0.32 + (0.28 + lift) * seam
        tone[s] *= (0.93 + 0.1 * rng.random()) * (0.45 + 0.55 * np.clip((e - 1) / 3.5, 0, 1))
        rough[s] += (rng.random() - 0.5) * 0.16
        wear[s] = np.maximum(wear[s], np.clip(1 - np.abs(e - 7) / 3.5, 0, 1))
        kind = rng.random()
        if w > 90 and hh > 90 and kind < 0.55:           # corner bolts
            for bx, by in ((x + 20, y + 20), (x + w - 21, y + 20), (x + 20, y + hh - 21), (x + w - 21, y + hh - 21)):
                d = np.hypot(xx[s] - bx, yy[s] - by)
                h[s] = np.where(d < 7, 0.6 + lift - 0.14 * (d > 4.6), h[s]); tone[s] = np.where((d < 7) & (d > 4.6), tone[s] * 0.7, tone[s])
        if w > 110 and hh > 70 and kind > 0.72:          # vent slats
            vx0, vx1 = x + int(w * 0.2), x + int(w * 0.8); vy0, vy1 = y + int(hh * 0.28), y + int(hh * 0.72)
            m = (xx[s] > vx0) & (xx[s] < vx1) & (yy[s] > vy0) & (yy[s] < vy1); f = ((yy[s] - vy0) % 14) / 14
            h[s] = np.where(m, 0.25 + 0.3 * f, h[s]); tone[s] = np.where(m, tone[s] * (0.35 + 0.65 * f), tone[s]); rough[s] = np.where(m, 0.55, rough[s])
        elif w > 120 and kind > 0.55:                    # recessed service strip
            sy = y + int(hh * rng.choice([0.25, 0.7])); m = (np.abs(yy[s] - sy) < 5) & (ex > 24)
            h[s] = np.where(m, h[s] - 0.16, h[s]); tone[s] = np.where(m, tone[s] * 0.6, tone[s])
    for gy in range(2):
        for gx in range(2): panel(gx * n // 2, gy * n // 2, n // 2, n // 2, 4)
    noise = blur_wrap(rng.standard_normal((n, n)).astype(np.float32), 26); noise /= noise.std()
    fine = blur_wrap(rng.standard_normal((n, n)).astype(np.float32), 1.6); fine /= fine.std()
    streak = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * np.exp(-2 * (np.pi * 2) ** 2 * np.fft.fftfreq(n)[None, :] ** 2 - 2 * (np.pi * 60) ** 2 * np.fft.fftfreq(n)[:, None] ** 2)).real.astype(np.float32); streak /= streak.std()
    tone *= np.clip(1 - 0.035 * np.maximum(noise, 0) - 0.03 * np.maximum(streak, 0) + 0.008 * fine, 0, 1.1)
    rough = rough + 0.07 * noise + 0.05 * streak + 0.015 * fine
    h = blur_wrap(h, 0.9) + 0.0015 * fine
    return h, tone, rough, wear * np.clip(0.55 + 0.4 * noise, 0, 1)

def slope_normal(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    l = np.sqrt(dx * dx + dy * dy + 1)
    return np.stack([-dx / l * 0.5 + 0.5, dy / l * 0.5 + 0.5, norm01(h)], -1)

if __name__ == '__main__':
    grass, dirt, rock = 'forrest_ground_01', 'rocky_trail', 'cliff_side'
    save('grass_albedo.webp', albedo(grass, 0.55, 0.8), 82)
    save('dirt_albedo.webp', albedo(dirt, 0.5, 0.7), 82)
    save('rock_albedo.webp', albedo(rock, 0.4, 0.75), 84)
    save('grass_normal.webp', normal_height(grass), 88)
    save('dirt_normal.webp', normal_height(dirt), 90)
    save('rock_normal.webp', normal_height(rock), 90)
    save('terrain_roughness.webp', np.stack([fetch(a, 'Rough') for a in (grass, dirt, rock)], -1), 80)
    pave = 'concrete_floor_worn_001'
    save('pave_albedo.webp', albedo(pave, 0.4, 0.6, 1.25), 84)
    save('pave_normal.webp', normal_height(pave), 88)
    h, tone, rough, wear = hull()
    save('struct_aurex_normal.webp', slope_normal(h, 5.5), 92)
    save('struct_aurex_rough.webp', np.stack([rough, tone, wear], -1), 88)
    plate, rust = 'metal_plate_02', 'rusty_metal_sheet'
    save('struct_unbound_normal.webp', normal_height(plate), 90)
    lum = albedo(plate, 0, 0.6) [..., 0] ** 2.2 / GREY ** 2.2 * 0.62
    rl = albedo(rust, 0, 0.5)[..., 0] ** 2.2 / GREY ** 2.2
    save('struct_unbound_rough.webp', np.stack([fetch(plate, 'Rough') * 0.6 + 0.35, np.clip(lum, 0, 1), norm01(rl)], -1), 88)
