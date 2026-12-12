#!/usr/bin/env python3
"""Soften the Lumen coat's leg skinning so the skirt does not stretch into a sheet between the legs.

The monk robe from MPFB gives every skirt vertex to ONE leg (the nearest). Vertices at the centre line, a few
centimetres apart, therefore belong to different legs, and when the legs swing apart the triangles between them
stretch into a flat sheet. This script blends the left and right leg weights across a central band: at the middle of
the front and back panels each leg has half the weight (the panel follows the average of the two legs, like a real
coat hanging between them); beyond `BAND` metres to the side the weights are untouched.

Needs only numpy (no Blender). It edits the skinning of the glTF in place and is safe to re-run (it
keeps each vertex's own side bias). Re-run it after rebuilding lumen.glb with build_races.py:

    python3 tools/characters/fix_coat_weights.py [client/public/models/lumen.glb]
"""
import json
import struct
import sys

import numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
BAND = 0.22          # m from the centre line over which the legs are blended
Y_TOP, Y_FADE = 0.98, 0.12   # the blend is full below Y_TOP - Y_FADE and fades out at Y_TOP (the hips)
MESH = 'Monks_Robe'


def load(path):
    d = open(path, 'rb').read()
    n = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + n])
    off = 20 + n
    bl = struct.unpack('<I', d[off:off + 4])[0]
    return j, bytearray(d[off + 8:off + 8 + bl])


def save(path, j, b):
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    b = bytes(b) + b'\0' * ((4 - len(b) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(b)
    open(path, 'wb').write(struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<II', len(js), 0x4E4F534A) + js
                           + struct.pack('<II', len(b), 0x004E4942) + b)


def layout(j, i):
    a = j['accessors'][i]
    bv = j['bufferViews'][a['bufferView']]
    dt, nc = np.dtype(CT[a['componentType']]), NC[a['type']]
    return a['count'], nc, dt, bv.get('byteStride') or nc * dt.itemsize, bv.get('byteOffset', 0) + a.get('byteOffset', 0)


def read(j, b, i):
    n, nc, dt, st, o = layout(j, i)
    return np.array([np.frombuffer(b, dtype=dt, count=nc, offset=o + k * st) for k in range(n)])


def write(j, b, i, arr):
    n, nc, dt, st, o = layout(j, i)
    arr = arr.astype(dt)
    for k in range(n):
        b[o + k * st:o + k * st + nc * dt.itemsize] = arr[k].tobytes()


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def main(path):
    j, b = load(path)
    mesh = next(m for m in j['meshes'] if m.get('name') == MESH)
    at = mesh['primitives'][0]['attributes']
    P = read(j, b, at['POSITION']).astype(float)
    J = read(j, b, at['JOINTS_0']).astype(int)
    W = read(j, b, at['WEIGHTS_0']).astype(float)
    names = [j['nodes'][n]['name'].split(':')[-1] for n in j['skins'][0]['joints']]
    index = {n: i for i, n in enumerate(names)}
    # leg chain per level; the model's left leg is on +x (checked below)
    levels = ['UpLeg', 'Leg', 'Foot', 'ToeBase']
    lev, side = {}, {}
    for s in ('Left', 'Right'):
        for k, l in enumerate(levels):
            lev[index[s + l]] = k
            side[index[s + l]] = s
    left_x = j['nodes'][j['skins'][0]['joints'][index['LeftUpLeg']]]['translation'][0]
    sign = 1.0 if left_x > 0 else -1.0
    out_J, out_W = J.copy(), W.copy()
    changed = 0
    for v in range(len(P)):
        legw = [(J[v, k], W[v, k]) for k in range(4) if W[v, k] > 1e-4 and J[v, k] in lev]
        tot = sum(w for _, w in legw)
        if tot < 0.5:
            continue                                   # not a leg vertex (torso, sleeves)
        amount = smooth((Y_TOP - P[v, 1]) / Y_FADE) * (1 - smooth(abs(P[v, 0]) / BAND))
        if amount <= 0:
            continue
        left = sum(w for jt, w in legw if side[jt] == 'Left') / tot
        # blend toward half/half; a vertex on the left of the centre keeps a bias to its own leg
        target = 0.5 + 0.5 * np.clip(sign * P[v, 0] / BAND, -1, 1)
        new_left = left + (target - left) * amount
        per_level = {}
        for jt, w in legw:
            per_level[lev[jt]] = per_level.get(lev[jt], 0) + w
        rest = [(J[v, k], W[v, k]) for k in range(4) if W[v, k] > 1e-4 and J[v, k] not in lev]
        infl = []
        for l, w in per_level.items():
            infl.append((index['Left' + levels[l]], w * new_left))
            infl.append((index['Right' + levels[l]], w * (1 - new_left)))
        infl += rest
        infl = sorted(infl, key=lambda t: -t[1])[:4]
        s = sum(w for _, w in infl)
        for k in range(4):
            out_J[v, k], out_W[v, k] = (infl[k][0], infl[k][1] / s) if k < len(infl) else (0, 0.0)
        changed += 1
    write(j, b, at['JOINTS_0'], out_J)
    write(j, b, at['WEIGHTS_0'], out_W)
    save(path, j, b)
    print(f'{path}: {changed} of {len(P)} coat vertices re-weighted')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'client/public/models/lumen.glb')
