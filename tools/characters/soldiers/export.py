"""Writes the game files. usage: python export.py <work dir> <system assets dir> <client/public/models/soldier> body|<family>... [--size 1024]

.sfm: 'SFM1', uint32 header length, JSON header { ...meta, arrays: { name: [type, itemSize, count, byteOffset, scale, bias] } }, then the arrays (4-byte aligned), gzipped as a whole."""
import json, os, sys
import numpy as np
from PIL import Image
import kit, design, families, suit
from sfm import File
from races import BODIES, REFERENCE, SKINS, HAIR, BROWS

def lods(pos, idx, ratios=(.38, .12), err=.02):
    import meshoptimizer as mo
    p = np.ascontiguousarray(pos.astype(np.float32)); out = []
    for r in ratios:
        d = np.zeros(idx.size, np.uint32); n = mo.simplify(d, np.ascontiguousarray(idx.astype(np.uint32)).ravel(), p, target_index_count=int(idx.size * r) // 3 * 3, target_error=err / r * .4); out.append(d[:n].reshape(-1, 3))
    return out


def tex(path, a, q=88):
    im = a if isinstance(a, Image.Image) else Image.fromarray((np.clip(a[::-1], 0, 1) * 255 + .5).astype(np.uint8)); im.save(path, "WEBP", quality=q, method=6); print(os.path.basename(path), im.size, os.path.getsize(path) // 1024, "KB")


def corner(topo, faces):
    """triangles as (vertex, uv) corners"""
    uv = np.array(topo["uv"]); v, u = [], []
    for i in faces:
        f, l = topo["faces"][i], topo["loops"][i]
        for k in range(1, len(f) - 1):
            v.append((f[0], f[k], f[k + 1])); u.append((uv[l[0]], uv[l[k]], uv[l[k + 1]]))
    return np.array(v), np.array(u)


def split(cv, uv):
    key = np.concatenate([cv.reshape(-1, 1), np.round(uv.reshape(-1, 2) * 16384)], 1).astype(np.int64); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return first, inv.reshape(-1, 3)


def export_body(b, assets, out, size):
    m = b.meta; cv, uv = corner(m["topo"]["body"], b.faces); cv = b.remap[cv]; bones = b.bones
    skin = suit.bare(b)
    nrm, mask = suit.bake_suit(b, uv, b.tris, cv, size); tex(f"{out}/suit-n.webp", np.concatenate([nrm, np.ones_like(nrm[..., :1])], -1), 90); tex(f"{out}/suit-m.webp", mask, 82)
    first, idx = split(cv, uv); weld = cv.reshape(-1)[first]; isk = skin[cv].sum(1) >= 2; ji, jw = kit.top4(b.W)
    F = File(height=kit.HEIGHT, ref=REFERENCE, bones=[{"name": n, "parent": m["parent"][n] if m["parent"][n] != "Root" else None} for n in bones], joints={}, attach={}, weldCount=len(b.ref))
    F.add("weld", weld, "u2"); F.add("uv", uv.reshape(-1, 2)[first], "u2", 0, 1); F.add("ji", ji, "u1"); F.add("jw", jw, "u1", 0, 1)
    tri = b.tris; F.add("wtri", tri, "u2")
    mirror = b.tree.query(b.ref * [-1, 1, 1])[1]; F.add("mirror", mirror, "u2")
    P = {}
    for bid in BODIES:
        P[bid] = suit.shape(b, bid, skin); F.add(f"pos/{bid}", P[bid], "i2", -2, 2); F.meta["joints"][bid] = [[round(float(x), 4) for x in b.joint(n, "head", bid)] for n in bones]
        F.meta.setdefault("tips", {})[bid] = [[round(float(x), 4) for x in b.joint(n, "tail", bid)] for n in bones]
    pr = P[REFERENCE][weld]
    for nm, sel in (("skin", isk), ("suit", ~isk)):
        i0 = idx[sel]; F.add(f"idx/{nm}/0", i0.reshape(-1), "u2")
        for k, l in enumerate(lods(pr, i0)):
            F.add(f"idx/{nm}/{k + 1}", l.reshape(-1), "u2")
        print(nm, len(i0), [F.arrays[f"idx/{nm}/{k}"][2] // 3 for k in (1, 2)])
    for pid, t in m["topo"].items():   # hair, brows, lashes, eyes: bound to the skin under them, so they fit all bodies
        if pid in ("body", "teeth"):
            continue
        c, u = corner(t, range(len(t["faces"]))); f, ix = split(c, u); v = b.norm(REFERENCE, b.raw[f"{REFERENCE}/{pid}"])[c.reshape(-1)[f]]
        if pid.startswith("brow-f"):
            v = b.norm(REFERENCE, b.raw[f"{REFERENCE}/{pid}"])[c.reshape(-1)[f]]
        if pid.startswith("hair"):
            ix = lods(v, ix, (min(1, 2600 / len(ix)),), .01)[0]
        d, bi = b.tree.query(v, k=4); w = 1 / (d + .003) ** 2; w /= w.sum(1, keepdims=True); F.meta["attach"][pid] = len(ix)
        F.add(f"{pid}/pos", v, "i2", -2, 2); F.add(f"{pid}/uv", u.reshape(-1, 2)[f] % 1.0001, "u2", 0, 1); F.add(f"{pid}/bi", bi, "u2"); F.add(f"{pid}/bw", w, "u1", 0, 1); F.add(f"{pid}/idx", ix.reshape(-1), "u2")
    F.write(f"{out}/body.sfm")
    g = lambda *p: next(os.path.join(assets, *p, x) for x in sorted(os.listdir(os.path.join(assets, *p))) if x.endswith(".png") and "normal" not in x and "thumb" not in x)
    for k, d in SKINS.items():
        tex(f"{out}/skin-{k}.webp", Image.open(g("skins", d)).convert("RGB").resize((1024, 1024), Image.LANCZOS), 84)
    for k, d in HAIR.items():
        tex(f"{out}/hair-{k}.webp", Image.open(g("hair", d)).convert("RGBA").resize((512, 512), Image.LANCZOS), 84)
    for k, d in BROWS.items():
        tex(f"{out}/brow-{k}.webp", Image.open(g("eyebrows", d)).convert("RGBA").resize((256, 256), Image.LANCZOS), 84)
    tex(f"{out}/lash.webp", Image.open(g("eyelashes", "eyelashes01")).convert("RGBA").resize((256, 256), Image.LANCZOS), 84)
    for k in ("brown", "ice", "green"):
        tex(f"{out}/eye-{k}.webp", Image.open(os.path.join(assets, "eyes/materials", f"{k}_eye.png")).convert("RGB").resize((256, 256), Image.LANCZOS), 88)


def export_family(b, fam, out, size):
    q = design.Bench(b); families.FAMILIES[fam](q); r = kit.build(q.parts, b, size); F = File(family=fam, pieces={})
    tex(f"{out}/{fam}-n.webp", np.concatenate([r["normal"], np.ones_like(r["normal"][..., :1])], -1), 90); tex(f"{out}/{fam}-m.webp", r["mask"], 84)
    pieces = sorted({p.piece for p in q.parts}); pp = np.array([pieces.index(p.piece) for p in q.parts]); cls = np.array([kit.CLASSES.index(p.cls) for p in q.parts]); side = np.array([{None: 0, "L": 1, "R": 2}[p.side] for p in q.parts]) if hasattr(q.parts[0], "side") else np.zeros(len(q.parts), int)
    for k, name in enumerate(pieces):
        t = pp[r["tri_part"]] == k; used, inv = np.unique(r["idx"][t], return_inverse=True); ix = inv.reshape(-1, 3); g = lambda n: r[n][used]
        F.meta["pieces"][name] = dict(tris=int(len(ix))); part = g("part")
        F.add(f"{name}/pos", g("pos"), "i2", -2, 2); F.add(f"{name}/nrm", g("nrm"), "i1", -1, 1); F.add(f"{name}/uv", g("uv"), "u2", 0, 1); F.add(f"{name}/ji", g("ji"), "u1"); F.add(f"{name}/jw", g("jw"), "u1", 0, 1)
        F.add(f"{name}/bi", g("bi"), "u2"); F.add(f"{name}/bw", g("bw"), "u1", 0, 1); F.add(f"{name}/cls", cls[part], "u1"); F.add(f"{name}/side", side[part], "u1"); F.add(f"{name}/idx/0", ix.reshape(-1), "u2")
        far = np.array([p.far for p in q.parts])[part[ix[:, 0]]]   # loose cloth keeps more far away, or the body shows through it
        sets = [lods(g("pos"), ix[far == x], (max(.38, x), x)) for x in np.unique(far)]
        for i, l in enumerate(zip(*sets)):
            F.add(f"{name}/idx/{i + 1}", np.concatenate(l).reshape(-1), "u2")
    print(fam, "triangles", 2 * len(r["idx"]), "verts", 2 * len(r["pos"])); F.write(f"{out}/{fam}.sfm")


if __name__ == "__main__":
    a = sys.argv[1:]; size = int(a[a.index("--size") + 1]) if "--size" in a else 1024; a = a[:a.index("--size")] if "--size" in a else a
    b = kit.Body(a[0]); os.makedirs(a[2], exist_ok=True)
    for x in a[3:]:
        export_body(b, a[1], a[2], size) if x == "body" else export_family(b, x, a[2], size)
