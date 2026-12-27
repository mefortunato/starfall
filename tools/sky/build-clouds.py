#!/usr/bin/env python3
"""Builds the cloud layer of the sky dome (client/src/sky.js) from a photographed sky.

  python3 tools/sky/build-clouds.py [--preview DIR]

Source: Poly Haven HDRI "Kloofendal 48d Partly Cloudy (Pure Sky)" (CC0, https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky),
8k, downloaded once into assets-src/polyhaven/ (git-ignored). Needs numpy and Pillow.

The photo's blue is thrown away: only the clouds are kept, as light and coverage, so the game's own sky gradient, sun, haze and
planet stay in charge. Output (upper half of the sky, u = azimuth with the photo's sun at SUN_U, v = (elevation / 90 deg) ^ POW,
v 0 at the bottom row):
  client/public/textures/sky_clouds.webp     4096 x 1024     R = light 0..1 (shaded base .. sunlit), G = coverage, B = their mean
  client/public/textures/sky_clouds_hd.webp  8192 x 2048     the same for the High preset
"""
import json, pathlib, sys, urllib.request
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / 'assets-src/polyhaven/kloofendal_48d_8k.hdr'
OUT = ROOT / 'client/public/textures'
POW = 0.75            # matches LOOK.sky.clouds.pow
UA = {'User-Agent': 'asset-fetch/1.0'}

def fetch():
    if SRC.exists(): return
    SRC.parent.mkdir(parents=True, exist_ok=True)
    files = json.load(urllib.request.urlopen(urllib.request.Request('https://api.polyhaven.com/files/kloofendal_48d_partly_cloudy_puresky', headers=UA)))
    SRC.write_bytes(urllib.request.urlopen(urllib.request.Request(files['hdri']['8k']['hdr']['url'], headers=UA)).read())

def read_hdr(path, rows):
    """Radiance RGBE with run-length scanlines; only the first `rows` rows (the sky)."""
    b = path.read_bytes()
    p = b.index(b'\n\n') + 2; e = b.index(b'\n', p)
    _, h, _, w = b[p:e].split(); h, w = int(h), int(w); p = e + 1
    out = np.empty((rows, w, 3), np.float32)
    line = np.empty((4, w), np.uint8)
    for y in range(rows):
        assert b[p] == 2 and b[p + 1] == 2, 'old-style scanline'
        p += 4
        for c in range(4):
            x = 0
            while x < w:
                n = b[p]
                if n > 128: line[c, x:x + n - 128] = b[p + 1]; x += n - 128; p += 2
                else: line[c, x:x + n] = np.frombuffer(b, np.uint8, n, p + 1); x += n; p += n + 1
        out[y] = (line[:3].astype(np.float32) * np.ldexp(1.0, line[3].astype(np.int32) - 136)).T
    return out

def blur(a, ry, rx):
    """Gaussian blur, wrapping in x and reflecting in y."""
    pad = np.concatenate([a[::-1], a, a[::-1]], 0)
    fy, fx = np.fft.fftfreq(pad.shape[0])[:, None], np.fft.rfftfreq(pad.shape[1])[None]
    k = np.exp(-2 * np.pi ** 2 * ((fy * ry) ** 2 + (fx * rx) ** 2))
    return np.fft.irfft2(np.fft.rfft2(pad) * k, s=pad.shape)[a.shape[0]:2 * a.shape[0]].astype(np.float32)

smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

def main():
    fetch()
    sky = read_hdr(SRC, 2048)
    h, w = sky.shape[:2]
    sun = np.unravel_index(np.argmax(sky.sum(-1)), (h, w))
    print('sun at u %.4f, elevation %.1f deg' % (sun[1] / w, 90 - sun[0] / h * 90))
    r, g, b = sky[..., 0], sky[..., 1], sky[..., 2]
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    # Clear sky is blue (red well under blue), cloud is neutral: the ratio is the coverage. The clear-sky ratio rises towards the
    # horizon and the sun, so it is estimated locally from the bluest pixels around.
    ratio = r / np.maximum(b, 1e-5)
    small = np.asarray(Image.fromarray(ratio).resize((512, 128), Image.BOX))
    low = small.copy()
    for _ in range(26):                       # a wide running minimum ...
        low = np.minimum.reduce([low, np.roll(low, 1, 1), np.roll(low, -1, 1), np.vstack([low[:1], low[:-1]]), np.vstack([low[1:], low[-1:]])])
    low = blur(low, 9, 16)                    # ... smoothed into a clear-sky map
    clear = np.asarray(Image.fromarray(low).resize((w, h), Image.BICUBIC))
    a = np.clip((ratio - clear * 1.12) / np.maximum(0.86 - clear * 1.12, 0.12), 0, 1)
    a = smooth(0.06, 0.88, a)
    elev = (90 - (np.arange(h) + 0.5) / h * 90)[:, None]
    a = a * smooth(1.0, 6.5, elev)            # the photo's own horizon haze goes; the game draws its haze
    # The photo's own sun is burned out: clear the sky around it.
    du = (np.arange(w) + 0.5) / w * 360 - sun[1] / w * 360
    sep = np.hypot(du[None] * np.cos(np.radians(elev)), elev - (90 - sun[0] / h * 90))
    a = a * smooth(7, 15, sep)
    # Light: luminance against the brightest cloud around, so the glare near the photo's sun does not burn out.
    cl = lum * a
    env = blur(cl, 60, 90) / np.maximum(blur(a, 60, 90), 1e-3)
    x = lum / np.maximum(env, 1e-4)
    light = np.clip((np.log2(np.maximum(x, 1e-3)) + 1.15) / 2.1, 0, 1)
    # Thin edges are mixed with blue in the photo and would read as a dark rim: they take the light of the cloud behind them.
    k = a ** 3
    fill = blur(light * k, 5, 5) / np.maximum(blur(k, 5, 5), 1e-4)
    light = fill + (light - fill) * smooth(0.55, 0.95, a)
    light = np.where(blur(k, 5, 5) > 1e-3, light, 0.7)
    layer = np.stack([light, a, (light + a) / 2], -1)
    for name, ow, oh, q in (('sky_clouds', 4096, 1024, 82), ('sky_clouds_hd', 8192, 2048, 80)):
        v = 1 - (np.arange(oh) + 0.5) / oh                         # 1 at the top row (zenith)
        y = np.clip((1 - v ** (1 / POW)) * h - 0.5, 0, h - 1)
        src = layer if ow == w else np.stack([np.asarray(Image.fromarray(layer[..., c]).resize((ow, h), Image.BOX)) for c in range(3)], -1)
        y0 = np.floor(y).astype(int); t = (y - y0)[:, None, None]
        im = src[y0] * (1 - t) + src[np.minimum(y0 + 1, h - 1)] * t
        path = OUT / f'{name}.webp'
        Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, quality=q, method=6)
        print(path.name, path.stat().st_size // 1024, 'KB  coverage', round(float(im[..., 1].mean()), 3))
        if '--preview' in sys.argv and ow == 4096:
            blue = np.array([0.32, 0.5, 0.78])[None, None]
            col = (0.45 + 0.5 * im[..., :1]) * np.array([1, 0.96, 0.9])
            pv = blue * (1 - im[..., 1:2]) + col * im[..., 1:2]
            Image.fromarray((np.clip(pv, 0, 1) * 255).astype(np.uint8)).resize((2048, 512)).save(pathlib.Path(sys.argv[sys.argv.index('--preview') + 1]) / 'clouds.png')

main()
