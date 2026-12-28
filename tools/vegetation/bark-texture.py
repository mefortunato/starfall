# Packs a tiling bark scan (Poly Haven bark_brown_02, CC0): R = brightness (linear mean 0.25, sRGB coded), G and B = normal x and y.
#   python3 -I bark-texture.py <folder with Diffuse.jpg and nor_gl.jpg> <out.webp>
import sys, numpy as np
from PIL import Image
d,out=sys.argv[1:3]
g=np.asarray(Image.open(d+'/Diffuse.jpg').convert('RGB').resize((512,512),Image.LANCZOS)).astype(float)/255
lin=(g**2.2)@[.2126,.7152,.0722]; r=np.clip((lin/lin.mean()*0.25)**(1/2.2),0,1)
n=np.asarray(Image.open(d+'/nor_gl.jpg').convert('RGB').resize((512,512),Image.LANCZOS)).astype(float)/255
Image.fromarray((np.dstack([r,n[...,0],n[...,1]])*255+.5).astype('uint8')).save(out,quality=82,method=6)
