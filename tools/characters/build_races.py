"""
Builds the four race models as GLB files with Blender + MPFB (MakeHuman for Blender).

Run headless:
    blender -b --python tools/characters/build_races.py -- [race ...]

Requires the MPFB extension and the CC0 MakeHuman asset packs (makehuman_system_assets,
suits02) loaded into MPFB. See tools/characters/README.md.

Each race is described below as a MakeHuman phenotype (macro sliders + extra shape targets),
a skin, hair and clothing. The script builds the human, rigs it with MPFB's Mixamo-compatible
skeleton (so Mixamo animation clips can be added later without retargeting), bakes the shape,
drops hidden/helper geometry, shrinks textures and exports client/public/models/<race>.glb.
"""

import os
import sys

import bpy

from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "client", "public", "models")
TEXTURE_SIZE = 1024
# Assets that need alpha cut-outs (strands, lashes). Everything else is exported opaque.
CUTOUT_HINTS = ("hair", "short0", "ponytail", "bob0", "long0", "braid", "afro", "eyebrow", "eyelash")


def t(name, value):
    return {"target": name, "value": value}


RACES = {
    # Balanced baseline human.
    "terran": {
        "phenotype": {"gender": 1.0, "age": 0.45, "muscle": 0.6, "weight": 0.5, "height": 0.55, "proportions": 0.6},
        "race": {"caucasian": 0.5, "african": 0.2, "asian": 0.3},
        "skin": "young_caucasian_male/young_caucasian_male.mhmat",
        "proxy": "male_generic/male_generic.proxy",
        "hair": "short02/short02.mhclo",
        "eyebrows": "eyebrow001/eyebrow001.mhclo",
        "clothes": ["thegreatengineer_galactic_warrior_uniform/thegreatengineer_galactic_warrior_uniform.mhclo", "shoes02/shoes02.mhclo"],
        "targets": [],
    },
    # Gene-forged strength caste: huge, heavily muscled, thick-necked.
    "graven": {
        "phenotype": {"gender": 1.0, "age": 0.6, "muscle": 1.0, "weight": 0.85, "height": 1.0, "proportions": 0.4},
        "race": {"caucasian": 0.3, "african": 0.5, "asian": 0.2},
        "skin": "middleage_african_male/middleage_african_male.mhmat",
        "proxy": "male_muscle_13290/male_muscle_13290.proxy",
        "hair": "",
        "eyebrows": "eyebrow010/eyebrow010.mhclo",
        # Plate armour layered over a full bodysuit, recoloured to gunmetal over dark olive.
        "clothes": ["matcreator_mc-bodysuit-2021/matcreator_mc-bodysuit-2021.mhclo",
                    "matcreator_mc-scifi-armor_jupiter7/matcreator_mc-scifi-armor_jupiter7.mhclo"],
        "tint": [("bodysuit-2021_diffuse", (0.42, 0.45, 0.36), True), ("jupiter7", (0.5, 0.53, 0.58), True)],
        "inflate": {"jupiter7": 0.008},
        "targets": [
            t("torso-scale-horiz-incr", 0.5), t("measure-shoulder-dist-incr", 0.8),
            t("measure-neck-circ-incr", 1.0), t("head-scale-horiz-incr", 0.2),
            t("head-square", 0.6), t("forehead-nubian-incr", 0.5),
        ],
    },
    # Research caste: tall, gaunt, with an enlarged cranium.
    "lumen": {
        "phenotype": {"gender": 0.35, "age": 0.5, "muscle": 0.2, "weight": 0.15, "height": 1.0, "proportions": 0.8},
        "race": {"caucasian": 0.6, "african": 0.0, "asian": 0.4},
        "skin": "young_caucasian_female2/young_caucasian_female2.mhmat",
        "proxy": "female_generic/female_generic.proxy",
        "hair": "",
        "eyebrows": "eyebrow006/eyebrow006.mhclo",
        "clothes": ["donitz_monk_robe/donitz_monk_robe.mhclo", "shoes04/shoes04.mhclo"],
        # Recolour the brown monk robe into a slate research coat: (texture name hint, rgb multiplier).
        "tint": [("robe", (0.55, 0.62, 0.76), True)],
        "targets": [
            t("head-scale-vert-incr", 0.6), t("head-back-scale-depth-incr", 1.0),
            t("head-scale-depth-incr", 0.4), t("forehead-scale-vert-incr", 1.0),
            t("head-invertedtriangular", 0.5), t("measure-neck-height-incr", 0.6),
        ],
    },
    # Agility caste: lean, long-legged scouts.
    "kestrel": {
        "phenotype": {"gender": 0.0, "age": 0.4, "muscle": 0.7, "weight": 0.25, "height": 0.6, "proportions": 0.9},
        "race": {"caucasian": 0.2, "african": 0.3, "asian": 0.5},
        "skin": "young_asian_female/young_asian_female.mhmat",
        "proxy": "female_muscle_13442/female_muscle_13442.proxy",
        "hair": "ponytail01/ponytail01.mhclo",
        "eyebrows": "eyebrow003/eyebrow003.mhclo",
        "clothes": ["matcreator_mc-skinsuit_2022/matcreator_mc-skinsuit_2022.mhclo", "shoes06/shoes06.mhclo"],
        "targets": [
            t("upperlegs-height-incr", 0.6), t("lowerlegs-height-incr", 0.6),
            t("measure-waist-circ-decr", 0.4),
        ],
    },
}


def human_info(cfg):
    info = HumanService._create_default_human_info_dict()
    pheno = TargetService.get_default_macro_info_dict()
    pheno.update(cfg["phenotype"])
    pheno["race"] = cfg["race"]
    info.update({
        "phenotype": pheno,
        "rig": "mixamo",
        "eyes": "low-poly/low-poly.mhclo",
        "eyebrows": cfg["eyebrows"],
        "eyelashes": "eyelashes01/eyelashes01.mhclo",
        "hair": cfg["hair"],
        "proxy": cfg["proxy"],
        "clothes": cfg["clothes"],
        "targets": cfg["targets"],
        "skin_mhmat": cfg["skin"],
        "skin_material_type": "GAMEENGINE",
        "eyes_material_type": "GAMEENGINE",
        "clothes_material_type": "GAMEENGINE",
        "alternative_materials": {},
    })
    return info


def fix_alpha():
    """MPFB materials are alpha-hashed. For real-time use, make skin and cloth opaque and turn
    strands and lashes into alpha cut-outs (glTF alphaMode MASK) by thresholding their alpha."""
    for m in bpy.data.materials:
        if not m.use_nodes:
            continue
        nodes, links = m.node_tree.nodes, m.node_tree.links
        bsdf = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        alpha_in = bsdf.inputs["Alpha"]
        src = alpha_in.links[0].from_socket if alpha_in.is_linked else None
        for l in list(alpha_in.links):
            links.remove(l)
        cutout = any(h in m.name.lower() for h in CUTOUT_HINTS)
        if cutout and src is not None:
            gt = nodes.new("ShaderNodeMath")
            gt.operation = "GREATER_THAN"
            gt.inputs[1].default_value = 0.5
            links.new(src, gt.inputs[0])
            links.new(gt.outputs[0], alpha_in)
            m.blend_method = "CLIP" if hasattr(m, "blend_method") else m.blend_method
        else:
            alpha_in.default_value = 1.0
            m.blend_method = "OPAQUE"
        print(f"  material {m.name}: {'cutout' if cutout else 'opaque'}")


def inflate(hint, amount):
    """Push a garment out along its normals so it sits cleanly over the layer beneath."""
    for obj in bpy.data.objects:
        if obj.type == "MESH" and hint in obj.name.lower():
            for v in obj.data.vertices:
                v.co += v.normal * amount
            print(f"  inflated {obj.name} by {amount}")


def tint_images(hint, rgb, desaturate):
    """Recolour diffuse textures whose name contains `hint`: optional greyscale, then multiply."""
    import numpy as np
    for img in bpy.data.images:
        name = img.name.lower()
        if hint not in name or "normal" in name or img.size[0] == 0:
            continue
        px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
        if desaturate:
            grey = px[:, :3] @ np.array([0.3, 0.59, 0.11], dtype=np.float32)
            px[:, :3] = np.repeat(grey[:, None], 3, axis=1) * 1.6
        px[:, :3] = np.clip(px[:, :3] * np.array(rgb, dtype=np.float32), 0, 1)
        img.pixels[:] = px.ravel()
        img.update()
        print(f"  tinted {img.name}")


def build(race):
    cfg = RACES[race]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    settings = HumanService.get_default_deserialization_settings()
    settings["subdiv_levels"] = 0
    settings["override_skin_model"] = "GAMEENGINE"
    basemesh = HumanService.deserialize_from_dict(human_info(cfg), settings)
    # Clothes are fitted while loading; refit so they follow the final body shape.
    HumanService.refit(basemesh)

    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    rig.name = race

    # Shapes are final: bake every mesh's shape keys so modifiers can be applied on export.
    for obj in bpy.data.objects:
        if obj.type == "MESH" and obj.data.shape_keys:
            TargetService.bake_targets(obj)
        if obj.type == "MESH":
            for mod in list(obj.modifiers):
                if mod.type == "SUBSURF":
                    obj.modifiers.remove(mod)

    # With a proxy body in place, the full-resolution basemesh (with its helper geometry) goes.
    bpy.data.objects.remove(basemesh, do_unlink=True)

    for hint, amount in cfg.get("inflate", {}).items():
        inflate(hint, amount)
    fix_alpha()
    for hint, rgb, desaturate in cfg.get("tint", []):
        tint_images(hint, rgb, desaturate)

    for img in bpy.data.images:
        if img.size[0] > TEXTURE_SIZE or img.size[1] > TEXTURE_SIZE:
            img.scale(min(img.size[0], TEXTURE_SIZE), min(img.size[1], TEXTURE_SIZE))

    tris = 0
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            tris += sum(len(p.vertices) - 2 for p in obj.data.polygons)
    print(f"[{race}] objects: {[o.name for o in bpy.data.objects]}  triangles~{tris}")

    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, f"{race}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out, export_format="GLB", export_apply=True, export_yup=True,
        export_animations=False, export_skins=True, export_morph=False,
        export_image_format="JPEG", export_jpeg_quality=85,
    )
    print(f"[{race}] wrote {out} ({os.path.getsize(out) // 1024} KB)")


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    for race in argv or list(RACES):
        build(race)
