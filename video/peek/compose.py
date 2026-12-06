# A peek cut for X: a square, Screen Studio-style edit of a recording from record.mjs (either scene), as a seamless loop.
#
# Camera: a square crop whose edges follow two critically damped springs in a row toward shots (as in
# video/demo/compose.py), so moves start and land softly. A shot is clamped to the frame, so at the screen's edge
# (the windows cut) the frame's edge stays the screen's. Shots are timed from the scene's beats (its data-mark) and
# placed from what the scene logs (edges, mid): it eases in on the right edge as the cursor heads there, pulls
# back to the scene's middle shot as things slide, eases in on the left edge, and is back on the whole screen well before the
# loop ends, as it began. No text: the scene shows it.
#
# The recording is one loop and one frame more; that last frame is the scene back at its start, so it's
# compared with the first to check the seam, and left out.
#
# python3 video/peek/compose.py <recording> <out.mp4>
# python3 video/peek/compose.py <recording> <dir> 1.5,9.2     (those scene times as PNGs, to check)
import json, subprocess, sys
from PIL import Image, ImageChops, ImageStat
from cuts import find_cuts

rec, out = sys.argv[1:3]
only = [float(x) for x in sys.argv[3].split(',')] if len(sys.argv) > 3 else None
FPS, SIZE = 60, 1080
log = json.load(open(f'{rec}/log.json'))
LOOP = len(log) - 1

def frame(f):
    return Image.open(f'{rec}/frames/{f:05d}.jpg')

# The seam: the frame after the loop should be the first frame again.
seam = ImageStat.Stat(ImageChops.difference(frame(0).convert('L'), frame(LOOP).convert('L')))
print(f'seam: mean difference {seam.mean[0]:.3f} of 255, max {ImageChops.difference(frame(0), frame(LOOP)).getextrema()}')

# Cuts: a frame or two drawn wrong by headless Chrome (cuts.py). record.mjs captures any again; this makes sure.
cuts = find_cuts(rec)
if cuts:
    sys.exit(f'cuts in the recording at frames {cuts}: record it again')

def beat(name):
    """When a beat starts, in loop time (s)."""
    for k in range(1, LOOP):
        if log[k]['mark'] == name and log[k - 1]['mark'] != name:
            return log[k]['t']
    sys.exit(f'no {name} beat in the recording')

T = {name: beat(name) for name in ['right', 'hover-right', 'switch-right', 'select', 'left', 'hover-left', 'switch-left']}

def at(t):
    return log[min(LOOP, max(0, round(t * FPS) - 1))]

# Shots: (centre x, centre y, zoom) in page px of the 1080 frame. square() clamps them to the frame.
FULL = (540, 540, 1.0)
EDGE = 1.55
EL, ER = log[0]['edges']                     # the edges that peek, on screen: the screen's or the window's
shot = log[0].get('edgeShot')                # a scene can set the edge shots' top and zoom; else they follow the cursor
if shot:
    EDGE = shot[1]
HALF = SIZE / EDGE / 2
ry = shot[0] + HALF if shot else at(T['switch-right'])['cursor'][1] + 10
RIGHT = (ER + 40 - HALF, ry, EDGE)            # the right edge, the peek and its label, and a little beyond it
ly = shot[0] + HALF if shot else at(T['switch-left'])['cursor'][1] + 10
LEFT = (EL - 40 + HALF, ly, EDGE)
MID = tuple(log[0]['mid']) if log[0].get('mid') else None  # what slid in, and the small thing done there

if MID:
    SCHEDULE = [
        (0, FULL),
        (T['right'] + 0.15, RIGHT),
        (T['switch-right'] - 0.02, MID),
        (T['left'] + 0.1, LEFT),
        (T['switch-left'] - 0.02, FULL),
    ]
else:
    # A scene whose slides stay inside the edge shots (no middle shot) gets a camera that never moves while things
    # slide: a pull-back that starts with a slide pans against it, so what slid seems to come back (a jitter). It
    # holds the right edge through the slide and what's done there, crosses to the left edge with the pointer, and
    # pulls back only once the slide back has settled.
    SCHEDULE = [
        (0, FULL),
        (T['right'] + 0.15, RIGHT),
        (T['left'] + 0.1, LEFT),
        (T['switch-left'] + 0.7, FULL),
    ]

def square(cx, cy, z):
    w = SIZE / z
    x = min(max(cx - w / 2, 0), SIZE - w)
    y = min(max(cy - w / 2, 0), SIZE - w)
    return [x, y, x + w, y + w]

def target(t):
    shot = SCHEDULE[0][1]
    for start, s in SCHEDULE:
        if t >= start:
            shot = s
    return square(*shot)

ff = None if only else subprocess.Popen(
    ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{SIZE}x{SIZE}', '-r', str(FPS), '-i', '-',
     '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-movflags', '+faststart', out],
    stdin=subprocess.PIPE)

omega, dt = 7.0, 1 / FPS
lead, lead_v = square(*FULL), [0.0] * 4
p, v = square(*FULL), [0.0] * 4
end = []
for i in range(LOOP):
    t = log[i]['t']
    goal = target(t)
    for k in range(4):
        a = omega * omega * (goal[k] - lead[k]) - 2 * omega * lead_v[k]
        lead_v[k] += a * dt
        lead[k] += lead_v[k] * dt
        a = omega * omega * (lead[k] - p[k]) - 2 * omega * v[k]
        v[k] += a * dt
        p[k] += v[k] * dt
    w = min(SIZE, max(p[2] - p[0], p[3] - p[1]))
    x = min(max(p[0], 0), SIZE - w)
    y = min(max(p[1], 0), SIZE - w)
    if i == LOOP - 1:
        end = [x, y, w]
    if only is not None and not any(abs(o - t) < 0.5 / FPS for o in only):
        continue
    img = frame(i).resize((SIZE, SIZE), Image.LANCZOS, box=(x * 2, y * 2, (x + w) * 2, (y + w) * 2)).convert('RGB')
    if only is not None:
        img.save(f'{out}/t{t:06.2f}.png')
        continue
    ff.stdin.write(img.tobytes())
    if i % 120 == 0:
        print(f'{i}/{LOOP}', flush=True)

if ff:
    ff.stdin.close()
    ff.wait()
print('camera at the end', [round(c, 3) for c in end], '(should be 0, 0, 1080)')
print('wrote', out, LOOP, 'frames', f'{LOOP / FPS:.2f}s', 'beats', {k: round(v, 2) for k, v in T.items()})
