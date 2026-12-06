# Finishes a link-preview cover captured at 2x (2400×1260): the grain of the cut for X (σ 1.3 of 255, one field for
# all three channels), so the brand's glow doesn't band once it's a jpg, saved as a jpg for og.jpg.
#   python3 video/demo/cover.py in.png out.jpg
import sys
import numpy as np
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
img = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
grain = np.random.default_rng(7).normal(0, 1.3, img.shape[:2])[..., None]
Image.fromarray(np.clip(img + grain + 0.5, 0, 255).astype(np.uint8)).save(out, quality=92, optimize=True, progressive=True)
print(out)
