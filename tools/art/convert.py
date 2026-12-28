"""Concept images to a raw textured GLB, with TRELLIS (MIT) on its public Hugging Face Space.

Usage: python3 tools/art/convert.py <art folder> <main view> <out.glb> [view ...] [--seed 7]
  python3 tools/art/convert.py art/broodmother front art/broodmother/raw.glb front back

Needs `pip install gradio_client` and a Hugging Face sign-in for trellis-community-trellis.hf.space. A run reserves 120 s of the account's
daily ZeroGPU allowance: a free account manages about one a day, and a refused run costs nothing. Do not send a run just to test.
"""
import argparse
import os
import shutil

from gradio_client import Client, handle_file

ap = argparse.ArgumentParser()
ap.add_argument("folder"), ap.add_argument("main"), ap.add_argument("out"), ap.add_argument("views", nargs="*")
ap.add_argument("--seed", type=int, default=7)
a = ap.parse_args()
image = lambda name: handle_file(os.path.join(a.folder, name + ".jpg"))
where = lambda x: x if isinstance(x, str) else x["path"]

c = Client("https://trellis-community-trellis.hf.space", verbose=False)
c.predict(api_name="/start_session")
main = where(c.predict(image(a.main), api_name="/preprocess_image"))
views = c.predict([{"image": image(v), "caption": None} for v in (a.views or [a.main])], api_name="/preprocess_images")
c.predict(api_name="/lambda_1")   # turns the several-views mode on
result = c.predict(
    image=handle_file(main), multiimages=[{"image": handle_file(where(v["image"])), "caption": None} for v in views], seed=a.seed,
    ss_guidance_strength=7.5, ss_sampling_steps=25, slat_guidance_strength=3, slat_sampling_steps=25, multiimage_algo="stochastic",
    mesh_simplify=0.9, texture_size=2048, api_name="/generate_and_extract_glb")
glb = [x for x in result if isinstance(x, str) and x.endswith(".glb")]
if not glb:
    raise SystemExit(f"no model came back: {result}")
shutil.copy(glb[0], a.out)
print("wrote", a.out)
