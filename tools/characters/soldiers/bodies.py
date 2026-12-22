"""Step 1: the bodies. Drives MPFB (MakeHuman for Blender) headless and writes plain arrays to <work>/bodies.npz + .json.
usage: python bodies.py <mpfb.zip> <system assets dir> <work dir>"""
import json, os, sys
import numpy as np
zip_, assets, work = map(os.path.abspath, sys.argv[1:4])
os.environ["BLENDER_USER_RESOURCES"] = os.path.join(work, "blender")
os.makedirs(os.environ["BLENDER_USER_RESOURCES"], exist_ok=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, addon_utils
from races import BODIES, REFERENCE, HAIR, BROWS
if not any(m.__name__.endswith(".mpfb") for m in addon_utils.modules()):
    bpy.ops.extensions.package_install_files(filepath=zip_, repo="user_default", enable_on_install=True)
addon_utils.enable("bl_ext.user_default.mpfb", default_set=True)
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

RIG = json.load(open(os.path.join(os.path.dirname(sys.modules["bl_ext.user_default.mpfb"].__file__), "data/rigs/standard/rig.game_engine.json")))
WEI = json.load(open(os.path.join(os.path.dirname(sys.modules["bl_ext.user_default.mpfb"].__file__), "data/rigs/standard/weights.game_engine.json")))


def yup(a):   # Blender (x, y back, z up) -> glTF (x, y up, z front)
    a = np.asarray(a, np.float64)
    return np.stack([a[..., 0], a[..., 2], -a[..., 1]], -1)


def coords(o):
    dg = bpy.context.evaluated_depsgraph_get()
    mods = [(m, m.show_viewport) for m in o.modifiers]
    for m, _ in mods:
        m.show_viewport = False
    dg.update()
    e = o.evaluated_get(dg); me = e.to_mesh()
    a = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", a); e.to_mesh_clear()
    for m, v in mods:
        m.show_viewport = v
    return yup(a.reshape(-1, 3))


def topo(o):
    me = o.data
    uv = np.empty(len(me.loops) * 2); me.uv_layers[0].data.foreach_get("uv", uv)
    return dict(faces=[list(p.vertices) for p in me.polygons], loops=[list(p.loop_indices) for p in me.polygons], uv=uv.reshape(-1, 2).tolist())


out, meta = {}, {"topo": {}, "joints": {}, "parent": {k: v["parent"] for k, v in RIG.items()}}
parts = {**{f"hair-{k}": ("hair", v) for k, v in HAIR.items()}, **{f"brow-{k}": ("eyebrows", v) for k, v in BROWS.items()},
         "lashes": ("eyelashes", "eyelashes01"), "eyes": ("eyes", "low-poly"), "teeth": ("teeth", "teeth_base")}
for bid, cfg in BODIES.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    macro = TargetService.get_default_macro_info_dict(); macro.update(cfg["pheno"]); macro["race"] = cfg["race"]
    b = HumanService.create_human(mask_helpers=False, detailed_helpers=True, extra_vertex_groups=True, feet_on_ground=True, scale=0.1, macro_detail_dict=macro)
    for tg in cfg["targets"]:
        TargetService.load_target(b, TargetService.target_full_path(tg["target"]), weight=tg["value"], name=tg["target"])
    TargetService.bake_targets(b)
    v = coords(b); out[bid] = v
    if "body" not in meta["topo"]:
        meta["topo"]["body"] = topo(b)
        groups = {g.name: [] for g in b.vertex_groups}
        for vert in b.data.vertices:
            for g in vert.groups:
                groups[b.vertex_groups[g.group].name].append(vert.index)
        meta["groups"] = groups
        meta["weights"] = WEI["weights"]
    J = {}
    for name, bone in RIG.items():
        for end in ("head", "tail"):
            s = bone[end]
            if s["strategy"] == "CUBE":
                p = v[meta["groups"][s["cube_name"]]].mean(0)
            elif s["strategy"] in ("MEAN",):
                p = v[s["vertex_indices"]].mean(0)
            elif s["strategy"] == "VERTEX":
                p = v[s["vertex_index"]]
            else:
                raise SystemExit(f"rig strategy {s['strategy']}")
            J.setdefault(name, {})[end] = p.tolist()
    meta["joints"][bid] = J
    for pid, (kind, folder) in parts.items():
        d = os.path.join(assets, kind, folder)
        f = next(os.path.join(d, x) for x in os.listdir(d) if x.endswith(".mhclo"))
        o = HumanService.add_mhclo_asset(f, b, asset_type=kind.capitalize(), subdiv_levels=0, material_type="NONE", set_up_rigging=False, interpolate_weights=False)
        out[f"{bid}/{pid}"] = coords(o)
        if pid not in meta["topo"]:
            meta["topo"][pid] = topo(o)
    print(bid, v.shape, "height", np.ptp(v[meta["groups"]["body"]][:, 1]).round(3), flush=True)
np.savez_compressed(os.path.join(work, "bodies.npz"), **{k: np.asarray(v, np.float32) for k, v in out.items()})
json.dump(meta, open(os.path.join(work, "bodies.json"), "w"))
print("groups", [g for g in meta["groups"]][:40], len(meta["groups"]))
