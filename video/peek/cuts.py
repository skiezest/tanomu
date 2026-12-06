# Finds cuts in a recording from record.mjs: a frame or a few that jump away from the frames around them and back.
#
# Headless Chrome now and then hands back a frame drawn wrong (every tile showing the same piece of the page): in
# the video, a cut of a frame or two. Nothing in a scene leaves and comes back that fast, so any such run is a fault.
# record.mjs runs this after recording and captures those frames again; compose.py runs it as a last check.
#
# python3 video/peek/cuts.py <recording>     prints the frames to capture again, as JSON: [232, 233]
import json, sys
from PIL import Image, ImageChops, ImageStat

def find_cuts(rec):
    """The frames that are part of a cut, in order."""
    frames = len(json.load(open(f'{rec}/log.json')))
    def thumb(f):
        im = Image.open(f'{rec}/frames/{f:05d}.jpg')
        im.draft('L', (im.width // 8, im.height // 8))
        return im.convert('L').resize((270, 270))
    thumbs = [thumb(f) for f in range(frames)]
    def apart(a, b):
        return ImageStat.Stat(ImageChops.difference(thumbs[a], thumbs[b])).mean[0]
    bad = set()
    for i in range(1, frames - 1):
        jump = apart(i - 1, i)
        if jump <= 4:
            continue
        # The shortest run after which the scene is back where it was before the jump.
        for k in (1, 2, 3):
            if i + k < frames and apart(i - 1, i + k) < 0.15 * jump:
                bad.update(range(i, i + k))
                break
    return sorted(bad)

if __name__ == '__main__':
    print(json.dumps(find_cuts(sys.argv[1])))
