"""Make limbs solid that an image generator painted half transparent: c = a*limb + (1-a)*background, solved for the limb.

Usage: python3 tools/art/solid.py <in> <out> <alpha> "<x,y x,y x,y ...>" [more polygons]
  alpha: how opaque the limb was painted (0.8 to 0.9 is usual; lower makes it darker). Only what differs from the plain background changes.
"""
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
src,dst,alpha,*polys=sys.argv[1:]
im=Image.open(src).convert('RGB'); a=np.asarray(im).astype(float); bg=np.median(a[:40,:40].reshape(-1,3),0)
m=Image.new('L',im.size,0); d=ImageDraw.Draw(m)
for p in polys: d.polygon([tuple(map(int,q.split(','))) for q in p.split()],fill=255)
poly=np.asarray(m.filter(ImageFilter.GaussianBlur(1.5)))/255.
diff=np.abs(a-bg).max(2); fg=np.clip((diff-10)/25,0,1)
al=float(alpha); un=np.clip((a-(1-al)*bg)/al,0,255); w=(poly*fg)[...,None]
Image.fromarray((a*(1-w)+un*w).astype('uint8')).save(dst,quality=95)
