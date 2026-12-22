"""Fits both hands of every body to a weapon's grip: solves the hand's place and every finger joint so that the skin touches the weapon and
nothing goes into it (or into the other hand). usage: python grips.py <arsenal.sfm> <body.sfm> <grips.json> [weapon,..|all] [body,..]; then run build.py again, which puts
grips.json into the weapon file. Needed after a change to a grip or to the bodies."""
import os
os.environ.setdefault("OMP_NUM_THREADS", "1"); os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")   # one process per body instead
import gzip, json, struct, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy.ndimage import map_coordinates
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as Ro

TY = {"u1": np.uint8, "i1": np.int8, "u2": np.uint16, "i2": np.int16, "u4": np.uint32}
FINGERS = ("index", "middle", "ring", "pinky")
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)
W = lambda f, y, x=0.0: np.array([x, y, -f], float)   # forge's (forward, up, right) in weapon axes


class Sfm:
    def __init__(self, path):
        b = gzip.open(path).read(); n = struct.unpack("<I", b[4:8])[0]
        self.meta, self.buf = json.loads(b[8:8 + n]), b[8 + n:]

    def get(self, k):
        t, s, c, off, sc, bi = self.meta["arrays"][k]; a = np.frombuffer(self.buf, TY[t], s * c, off)
        return (a if sc == 1 and bi == 0 else a * sc + bi).reshape(c, s)


class Grid:
    """signed distance to a mesh (negative inside), on a grid"""
    def __init__(self, v, tri, lo, hi, step=.0016):
        import igl
        self.lo, self.step = np.asarray(lo, float), step; n = np.ceil((np.asarray(hi) - lo) / step).astype(int) + 1
        P = np.stack(np.meshgrid(*[self.lo[i] + step * np.arange(n[i]) for i in range(3)], indexing="ij"), -1).reshape(-1, 3)
        self.d = igl.signed_distance(np.asfortranarray(P), np.asfortranarray(v.astype(float)), np.asfortranarray(tri.astype(np.int64)), sign_type=igl.SIGNED_DISTANCE_TYPE_FAST_WINDING_NUMBER)[0].reshape(n)

    def __call__(self, p):
        q = (p - self.lo) / self.step; c = np.clip(q, 0, np.array(self.d.shape) - 1.001)
        return map_coordinates(self.d, c.T, order=1) + np.linalg.norm(q - c, axis=-1) * self.step


class Hand:
    def __init__(self, B, body, side):
        self.side, m = side, B.meta; self.names = [b["name"] for b in m["bones"]]; J = np.array(m["joints"][body]); T = np.array(m["tips"][body])
        at = lambda n: J[self.names.index(f"{n}_{side}")]
        self.bones = [f"hand_{side}"] + [f"{f}_0{k}_{side}" for f in ("thumb",) + FINGERS for k in (1, 2, 3)]; self.ids = [self.names.index(n) for n in self.bones]
        self.parent = [-1] + [0 if k % 3 == 0 else k for k in range(15)]
        self.J = J[self.ids]; self.tip = {f: T[self.names.index(f"{f}_03_{side}")] for f in ("thumb",) + FINGERS}; self.w = at("hand")
        # the same axes as handRest and closeHand in client/src/hands.js
        self.along = unit(at("middle_01") - self.w); p = unit(np.cross(at("pinky_01") - at("index_01"), self.along))
        c = np.cross(p, self.along) if side == "l" else np.cross(self.along, p); self.palm = -p if c @ (at("thumb_02") - self.w) < 0 else p
        self.flex = unit(np.cross(self.along, self.palm)); s = 1 if side == "l" else -1; self.thumbflex = unit(self.along * s * .55 + self.flex * .45)
        pos, ji, jw, tri = B.get(f"pos/{body}"), B.get("ji").astype(int), B.get("jw"), B.get("wtri").astype(int)
        lut = np.full(len(self.names), -1); lut[self.ids] = range(16); lut[self.names.index(f"lowerarm_{side}")] = 0
        on = (np.where(lut[ji] >= 0, jw, 0).sum(1) > .5) & (np.linalg.norm(pos - self.w, axis=1) < .26); keep = np.flatnonzero(on); re = np.full(len(pos), -1); re[keep] = range(len(keep))
        t = re[tri]; self.tri = t[(t >= 0).all(1)]; self.v = pos[keep]; self.ji = np.maximum(lut[ji[keep]], 0); w = np.where(lut[ji[keep]] >= 0, jw[keep], 0); self.jw = w / w.sum(1, keepdims=True)
        n = np.zeros_like(self.v); fn = np.cross(self.v[self.tri[:, 1]] - self.v[self.tri[:, 0]], self.v[self.tri[:, 2]] - self.v[self.tri[:, 0]])
        for k in range(3): np.add.at(n, self.tri[:, k], fn)
        self.n = n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)
        main = self.ji[np.arange(len(self.v)), self.jw.argmax(1)]; self.main = main
        hand = np.linalg.norm(self.v - self.w, axis=1) < .20; self.solid = np.flatnonzero(hand & ((self.v - self.w) @ self.along > -.005))
        self.pads = {b: np.flatnonzero((main == k) & (self.n @ self.palm > .35)) for k, b in enumerate(self.bones) if k > 3}
        a = unit(np.cross(self.tip["thumb"] - at("thumb_01"), self.palm)); self.across = np.array([a @ self.along, a @ self.palm, a @ self.flex])   # turns the thumb over to the palm's side
        td = unit(np.cross(self.thumbflex, self.tip["thumb"] - at("thumb_02"))); self.thumbpad = np.flatnonzero((main == 3) & (self.n @ td > .3))
        web = (at("thumb_02") + at("index_01")) / 2; fork = unit((self.tip["thumb"] + self.tip["index"]) / 2 - web); self.web = np.argsort(np.linalg.norm(self.v - web, axis=1) + 1.0 * (self.n @ fork < .6))[:6]
        self.palmv = np.flatnonzero((main == 0) & (self.n @ self.palm > .5) & ((self.v - self.w) @ self.along > .02))

    N = 6 + 16 + 5   # place, turn; per finger flex 1-3 and spread; thumb root turn (3), flex 2-3

    def local(self, x):
        """rotation vector of every finger joint in the rest axes"""
        r = np.zeros((16, 3)); r[1] = x[22] * self.along + x[23] * self.palm + x[24] * self.flex; r[2], r[3] = x[25] * self.thumbflex, x[26] * self.thumbflex
        for i in range(4):
            a, b, c, s = x[6 + 4 * i:10 + 4 * i]; r[4 + 3 * i] = (Ro.from_rotvec(self.palm * s) * Ro.from_rotvec(self.flex * a)).as_rotvec(); r[5 + 3 * i], r[6 + 3 * i] = self.flex * b, self.flex * c
        return r

    def pose(self, x, idx=None):
        """skin points and joints in weapon axes"""
        L = Ro.from_rotvec(self.local(x)).as_matrix(); R = np.zeros((16, 3, 3)); T = np.zeros((16, 3)); R[0] = self.R0 @ Ro.from_rotvec(x[3:6]).as_matrix(); T[0] = x[:3]
        for k in range(1, 16):
            p = self.parent[k]; R[k] = R[p] @ L[k]; T[k] = T[p] + R[p] @ (self.J[k] - self.J[p])
        v, ji, jw = (self.v, self.ji, self.jw) if idx is None else (self.v[idx], self.ji[idx], self.jw[idx])
        q = np.einsum("nkij,nkj->nki", R[ji], v[:, None] - self.J[ji]) + T[ji]; out = (q * jw[..., None]).sum(1)
        lines = {f: np.stack([T[1 + 3 * i], T[2 + 3 * i], T[3 + 3 * i], R[3 + 3 * i] @ (self.tip[f] - self.J[3 + 3 * i]) + T[3 + 3 * i]]) for i, f in enumerate(("thumb",) + FINGERS)}
        return out, lines

    def start(self, along, palm):
        basis = lambda d, s: np.stack([d, np.cross(s, d), s], 1); d = unit(along); s = unit(np.asarray(palm) - d * np.dot(palm, d)); self.R0 = basis(d, s) @ basis(self.along, unit(self.palm - self.along * (self.palm @ self.along))).T


FLEX = np.array([.75, .95, .55])


def solve(H, grids, spec, begin=None, press=1):
    """spec: along, palm (starting turn), at (palm centre), flex, and pulls `points` [(finger or 'web', target, weight)], `touch` weights"""
    H.start(spec["along"], spec["palm"]); size = np.linalg.norm(H.J[7] - H.w); x0 = np.zeros(H.N)
    x0[:3] = np.asarray(spec["at"]) - H.R0 @ (H.along * size * .8 + H.palm * size * .27); fl = spec.get("flex", {})
    for i, f in enumerate(FINGERS): x0[6 + 4 * i:9 + 4 * i] = fl.get(f, FLEX)
    x0[22:27] = spec.get("thumb", np.zeros(5))
    keep = set(H.solid[::3]) | set(H.solid) & set(np.concatenate([H.web, H.palmv[::2], H.thumbpad, *H.pads.values()])); solid = np.array(sorted(keep)) if begin is None else H.solid   # a third of the skin finds the pose, all of it finishes
    sd = lambda p: np.min([g(p) for g in grids], 0); pads = [(H.pads[b], w) for f, w in spec["touch"].items() if f in FINGERS for b in (f"{f}_02_{H.side}", f"{f}_03_{H.side}")]
    where = np.full(len(H.v), -1); where[solid] = range(len(solid)); pads = [(where[i][where[i] >= 0], w) for i, w in pads]; web, palmv, tp = where[H.web], where[H.palmv], where[H.thumbpad]; palmv, tp = palmv[palmv >= 0], tp[tp >= 0]
    lo, hi = np.full(H.N, -np.inf), np.full(H.N, np.inf); lo[:3], hi[:3] = x0[:3] - .08, x0[:3] + .08; lo[3:6], hi[3:6] = -spec.get("swing", .55), spec.get("swing", .55)
    for i in range(4): lo[6 + 4 * i:10 + 4 * i], hi[6 + 4 * i:10 + 4 * i] = (-.15, .0, .0, -.22), (1.5, 1.75, 1.15, .22)
    lo[22:27], hi[22:27] = (-1.1, -1.1, -1.1, -.25, -.25), (1.1, 1.1, 1.1, .9, 1.1); x0 = np.clip(x0, lo + 1e-3, hi - 1e-3)

    firm = [press]

    def res(x):
        p, L = H.pose(x, solid); d = sd(p); r = [np.maximum(0, .0004 - d) * 260 * firm[0]]
        r.append([np.sort(d[i])[:6].mean() * 60 * w for i, w in pads]); r.append([d[web].mean() * 60 * spec["touch"].get("web", 0)]); r.append([np.clip(np.sort(d[tp])[:5].mean(), -1, .02) * 40 * spec["touch"].get("thumb", 0), np.sort(d[palmv])[:25].mean() * 70 * spec["touch"].get("palm", 1)])
        for name, target, w in spec["points"]:
            q = p[web].mean(0) if name == "web" else x[:3] + H.R0 @ Ro.from_rotvec(x[3:6]).apply(H.along * size * .8 + H.palm * size * .27) if name == "palm" else L[name][3]; r.append((q - target) * w)
        S = {f: np.concatenate([a + (b - a) * np.linspace(0, 1, 4)[:, None] for a, b in zip(l[:-1], l[1:])]) for f, l in L.items()}
        for a, b, gap in (("thumb", "index", .0165), ("thumb", "middle", .0165), ("index", "middle", .0150), ("middle", "ring", .0145), ("ring", "pinky", .0135)):
            D = np.linalg.norm(S[a][4:, None] - S[b][None, 4:], axis=-1).min(1); r.append(np.maximum(0, gap * size / .095 - D) * 60)
        r.append(x[3:6] * spec.get("steady", .1)); k = x[6:22].reshape(4, 4); r.append((k[:, :3] - x0[6:22].reshape(4, 4)[:, :3]).ravel() * .045); r.append(k[:, 3] * .12); r.append((k[1:, :3] - k[:-1, :3])[1:].ravel() * .07); r.append((x[22:27]) * .02)
        return np.concatenate([np.ravel(a) for a in r])
    run = lambda x, n: least_squares(res, np.clip(x, lo + 1e-3, hi - 1e-3), bounds=(lo, hi), x_scale=np.r_[np.full(3, .01), np.full(24, .2)], max_nfev=n, diff_step=1e-4)
    if begin is not None:
        x = run(begin, 40).x; d = sd(H.pose(x, solid)[0]); near = lambda i: float(d[i].min() * 1000)
        return x, dict(worst=H.bones[H.main[solid[d.argmin()]]], deepest_mm=round(-near(slice(None)), 2), palm=round(float(np.sort(d[palmv])[:25].mean() * 1000), 1), touch=[round(near(i), 1) for i, _ in pads])
    tries = []
    for back, th in spec["starts"]:   # the open hand comes from behind and closes, first loosely; the best way in is finished
        x = x0.copy(); x[:3] += np.asarray(spec["from"]) * back; x[6:22] *= .15; x[22:25] = H.across * th
        for firm[0] in (.03, .25): x = run(x, 12).x
        firm[0] = press; tries.append(run(x, 8))
    return solve(H, grids, spec, press=press, begin=run(min(tries, key=lambda t: t.cost).x, 50).x)


THUMBS = [(b, t) for b in (.05, .02) for t in (.5, .9)]
def pistol_grip(size):
    """the right hand on a pistol grip (arsenal.grip): finger on the trigger, the thumb over the back and forward along the left side"""
    g = max(0, size - .117); back = W(-.8 * g, -.6 * g, .3 * g)   # a bigger hand sits further back and lower
    return {"along": W(.80, -.20, -.50), "palm": W(.52, 0, -.85), "at": W(-.014, -.036, .006) + back, "from": W(-1, 0, 0), "flex": {"index": (.35, .85, .45)}, "starts": THUMBS, "steady": .45,
            "points": [("palm", W(-.014, -.034, .006) + back, 8), ("web", W(-.036, .000, .000) + back, 6), ("index", W(.055, .012, -.006), 9), ("thumb", W(.040, .018, -.025), 12), ("middle", W(.014, -.022, -.021), 5), ("ring", W(.006, -.042, -.021), 5), ("pinky", W(-.004, -.060, -.021), 5)],
            "touch": dict(middle=1, ring=1, pinky=1, thumb=1, palm=1, web=1)}
def wrapped():
    """the left hand over the right one's fingers, its thumb below and ahead of the other"""
    return {"along": W(.80, -.32, .50), "palm": W(-.42, .05, .90), "at": W(.020, -.036, -.030), "from": W(-1, 0, 0), "flex": {f: (.70, .95, .5) for f in FINGERS}, "starts": [(b, t) for b in (.0, .03) for t in (.0, .4)],
            "points": [("palm", W(.020, -.038, -.028), 4), ("thumb", W(.084, .016, -.024), 6), ("index", W(.050, -.016, .034), 3)], "touch": dict(index=1, middle=1, ring=1, pinky=.7, thumb=1, palm=.8)}
def closed(hold, flex=(.85, 1.05, .65)):
    """a hand closed round whatever is at the hold given in arsenal.py"""
    return {"along": hold["along"], "palm": hold["palm"], "at": hold["p"], "from": -unit(hold["palm"]), "flex": {f: flex for f in FINGERS}, "starts": [(b, t) for b in (.0, .03) for t in (.3, .8)], "steady": .35,
            "points": [("palm", np.array(hold["p"]), 10)], "touch": dict(index=1, middle=1, ring=1, pinky=1, thumb=1, palm=1)}


def score(r):
    """how bad a grip is: skin inside the weapon counts most, then fingers and palm in the air (mm)"""
    return 8 * max(0, r["deepest_mm"] - .5) + sum(max(0, t - .5) for t in r["touch"]) + r["palm"]


def fit_body(job):
    """one body's hands on one weapon"""
    weapon, body, arsenal, path = job; A, B = Sfm(arsenal), Sfm(path); M = A.meta["weapons"][weapon]; gun, tri = A.get(f"{weapon}/pos"), A.get(f"{weapon}/idx/0").astype(int).reshape(-1, 3)
    out, rep, grids = {}, {}, []; boxed = lambda v, t, at: Grid(v, t, np.asarray(at) - .15, np.asarray(at) + .15, .0025)
    for k, side in (("right", "r"), ("left", "l")):
        if not M.get(k):
            continue
        two = M["kind"] == "pistol"; gripped = k == "right" and M["kind"] in ("pistol", "rifle", "heavy"); at = [0, -.02, 0] if gripped or two else M[k]["p"]
        H = Hand(B, body, side); spec = pistol_grip(np.linalg.norm(H.J[7] - H.w)) if gripped else wrapped() if two else closed(M[k], (.60, .85, .55) if M["kind"] == "rifle" else (.85, 1.05, .65))
        G = [boxed(gun, tri, at)] + [boxed(v, t, at) for v, t in grids]; x, rep[k] = solve(H, G, spec)
        for press, back, th in ((2, .015, .6), (4, .04, .2), (3, .06, 1.0)):   # something goes in or hangs loose: other ways in, pressing harder
            if score(rep[k]) > 12:
                x2, r2 = solve(H, G, {**spec, "starts": [(back, th), (back * .5, th * .5)]}, press=press)
                if score(r2) < score(rep[k]): x, rep[k] = x2, r2
        grids.append((H.pose(x)[0], H.tri))
        q = Ro.from_matrix(H.R0 @ Ro.from_rotvec(x[3:6]).as_matrix()).as_quat(); out[k] = dict(at=np.round(x[:3], 5).tolist(), q=np.round(q, 5).tolist(), joints=np.round(H.local(x)[1:], 3).tolist(), overlap=max(0, rep[k]["deepest_mm"]))
    print(weapon, body, " ".join(f"{k}: {r['deepest_mm']} mm in ({r['worst']}), palm {r['palm']}, fingers {r['touch']}" for k, r in rep.items()), flush=True)
    return weapon, body, out


if __name__ == "__main__":
    arsenal, bodyfile, dst = sys.argv[1:4]; ws = sys.argv[4].split(",") if len(sys.argv) > 4 and sys.argv[4] != "all" else list(Sfm(arsenal).meta["weapons"]); bodies = sys.argv[5].split(",") if len(sys.argv) > 5 else list(Sfm(bodyfile).meta["joints"])
    out = json.load(open(dst)) if os.path.exists(dst) else {}   # { weapon: { right | left: { body: { at: wrist, q: hand turn, joints: 15 rotation vectors, overlap: mm of skin inside the weapon } } } } in weapon axes at size 1
    with ProcessPoolExecutor(4) as ex:
        for w, b, hands in ex.map(fit_body, [(w, b, arsenal, bodyfile) for w in ws for b in bodies]):
            for k, h in hands.items():
                out.setdefault(w, {}).setdefault(k, {})[b] = h
            json.dump(out, open(dst, "w"), separators=(",", ":"))   # after every one: a run takes a while
