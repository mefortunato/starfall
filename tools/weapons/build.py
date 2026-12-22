"""python build.py <client/public/models/arsenal.sfm> [weapon ...]: builds the weapons and writes one file (the soldiers' .sfm format), with the
hand poses of grips.json (solved by grips.py) in it."""
import json, os, sys
sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "characters", "soldiers")]
import numpy as np
import forge
from arsenal import ALL
from sfm import File

out, only = sys.argv[1], sys.argv[2:]
here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "grips.json"); GRIPS = json.load(open(here)) if os.path.exists(here) else {}
F = File(classes=forge.CLASSES, weapons={})
for fn in ALL:
    forge.reset(); w = fn()
    if only and w.name not in only:
        continue
    b = w.build(); n = w.name; F.meta["weapons"][n] = w.meta
    F.add(f"{n}/pos", b["pos"], "i2", -1, 1); F.add(f"{n}/nrm", b["nrm"], "i1", -1, 1); F.add(f"{n}/cls", b["cls"], "u1"); F.add(f"{n}/ew", np.stack([b["ao"], b["edge"]], 1), "u1", 0, 1)
    for k, fit in GRIPS.get(n, {}).items():
        w.meta[k] = {**w.meta[k], "fit": fit}
    for t in sorted(set(b["triTier"].tolist())):
        F.add(f"{n}/idx/{t}", b["idx"][b["triTier"] == t].reshape(-1), "u2")
    print(n, len(b["idx"]), "triangles", len(b["pos"]), "verts", flush=True)
F.write(out); print(out, os.path.getsize(out) // 1024, "KB")
