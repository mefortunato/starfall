"""Contact sheets from capture.mjs frames: one PNG per sequence (frames left to right, top to bottom)."""
import json
import os
from PIL import Image

here = os.path.dirname(os.path.abspath(__file__))
sheet = json.load(open(os.path.join(here, 'sheet.json')))
for s in sheet:
    ims = [Image.open(os.path.join(here, 'frames', f)) for f in s['files']]
    w, h = ims[0].size
    tw, th = w // 2, h // 2
    cols = 4
    rows = (len(ims) + cols - 1) // cols
    out = Image.new('RGB', (cols * tw, rows * th))
    for i, im in enumerate(ims):
        out.paste(im.resize((tw, th)), ((i % cols) * tw, (i // cols) * th))
    out.save(os.path.join(here, s['name'] + '.png'))
    print(s['name'], out.size)
