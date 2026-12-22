"""The eight soldier bodies (4 races x 2 sexes) as MakeHuman phenotypes, and which CC0 skin, hair and brows each may wear."""


def t(name, value):
    return {"target": name, "value": value}


def both(name, value):   # a limb target exists per side
    return [t(f"l-{name}", value), t(f"r-{name}", value)]


BODIES = {
    "terran-m": dict(pheno=dict(gender=1.0, age=0.5, muscle=0.82, weight=0.46, height=0.6, proportions=0.92),
                     race=dict(caucasian=0.6, african=0.15, asian=0.25),
                     targets=[t("measure-shoulder-dist-incr", 0.35), t("torso-vshape-incr", 0.4), t("head-square", 0.25)]),
    "terran-f": dict(pheno=dict(gender=0.0, age=0.5, muscle=0.72, weight=0.42, height=0.55, proportions=0.92, cupsize=0.38, firmness=0.9),
                     race=dict(caucasian=0.5, african=0.2, asian=0.3),
                     targets=[t("measure-shoulder-dist-incr", 0.25)]),
    # gene-forged strength caste: slabs of muscle, no neck, heavy brow and jaw
    "graven-m": dict(pheno=dict(gender=1.0, age=0.6, muscle=1.0, weight=0.72, height=0.8, proportions=0.7),
                     race=dict(caucasian=0.35, african=0.5, asian=0.15),
                     targets=[t("measure-shoulder-dist-incr", 0.9), t("torso-scale-horiz-incr", 0.55), t("torso-scale-depth-incr", 0.4), t("torso-vshape-incr", 0.7),
                              t("measure-neck-circ-incr", 1.0), t("torso-muscle-dorsi-incr", 0.8), t("torso-muscle-pectoral-incr", 0.7), t("head-square", 0.8),
                              t("head-scale-horiz-incr", 0.25), t("forehead-nubian-incr", 0.6), *both("upperarm-scale-horiz-incr", 0.5), *both("lowerarm-scale-horiz-incr", 0.5),
                              *both("hand-scale-incr", 0.6)]),
    "graven-f": dict(pheno=dict(gender=0.15, age=0.55, muscle=1.0, weight=0.6, height=0.75, proportions=0.7, cupsize=0.4, firmness=1.0),
                     race=dict(caucasian=0.35, african=0.5, asian=0.15),
                     targets=[t("measure-shoulder-dist-incr", 0.8), t("torso-scale-horiz-incr", 0.4), t("torso-vshape-incr", 0.5), t("measure-neck-circ-incr", 0.7),
                              t("head-square", 0.5), *both("hand-scale-incr", 0.4)]),
    # research caste: tall and gaunt, a long neck and a large cranium
    "lumen-m": dict(pheno=dict(gender=0.85, age=0.52, muscle=0.5, weight=0.26, height=0.95, proportions=0.9),
                    race=dict(caucasian=0.65, african=0.0, asian=0.35),
                    targets=[t("head-scale-vert-incr", 0.35), t("head-back-scale-depth-incr", 0.6), t("forehead-scale-vert-incr", 0.6),
                             t("head-invertedtriangular", 0.5), t("measure-neck-height-incr", 0.55)]),
    "lumen-f": dict(pheno=dict(gender=0.05, age=0.48, muscle=0.5, weight=0.28, height=0.95, proportions=1.0, cupsize=0.25, firmness=0.9),
                    race=dict(caucasian=0.65, african=0.0, asian=0.35),
                    targets=[t("head-scale-vert-incr", 0.3), t("head-back-scale-depth-incr", 0.6), t("forehead-scale-vert-incr", 0.5),
                             t("head-invertedtriangular", 0.4), t("measure-neck-height-incr", 0.5)]),
    # scouts: lean, long-legged runners
    "kestrel-m": dict(pheno=dict(gender=0.95, age=0.42, muscle=0.78, weight=0.3, height=0.6, proportions=1.0),
                      race=dict(caucasian=0.25, african=0.35, asian=0.4),
                      targets=[t("upperlegs-height-incr", 0.45), t("lowerlegs-height-incr", 0.5), t("measure-waist-circ-decr", 0.3), t("torso-vshape-incr", 0.3)]),
    "kestrel-f": dict(pheno=dict(gender=0.0, age=0.42, muscle=0.76, weight=0.32, height=0.6, proportions=1.0, cupsize=0.3, firmness=1.0),
                      race=dict(caucasian=0.25, african=0.3, asian=0.45),
                      targets=[t("upperlegs-height-incr", 0.45), t("lowerlegs-height-incr", 0.5), t("measure-waist-circ-decr", 0.3)]),
}
REFERENCE = "terran-m"   # the body the armour is modelled on; the others are reached by displacement

SKINS = {   # id -> MakeHuman skin folder
    "m-light": "young_caucasian_male", "m-tan": "young_asian_male", "m-dark": "young_african_male", "m-old": "middleage_african_male",
    "f-light": "young_caucasian_female", "f-tan": "young_asian_female", "f-dark": "young_african_female",
}
HAIR = {   # id -> MakeHuman hair folder
    "short": "short02", "crop": "short04", "side": "short01", "tail": "ponytail01", "bob": "bob01", "braid": "braid01",
}
BROWS = {"m": "eyebrow001", "f": "eyebrow006"}
