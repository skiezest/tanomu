# The demo cut for X: a square, Screen Studio-style edit of a recording from record.mjs, as a seamless loop.
# It opens on the window as the cursor sets off; at the end the window shrinks into the app icon, which
# settles, holds, is pressed like a Dock icon and opens back into the window on the loop's first frame.
#
# Camera: a square crop whose edges follow two critically damped springs in a row toward shots that sit
# inside the frame, so moves start and land softly and never snag on an edge. Shots are fixed framings
# timed from the recorded beats (the stage's data-mark), each landing before the thing it frames happens.
# No text: the app shows it. The demo plays at its quick pace (studio.html), and the camera moves only when
# something new happens: the question, the graph lighting up as the Delegate reads, its reply, the branch it
# proposes, the graph growing, a new note's links, then the columns taking turns: the Delegate docking, the sidebar
# coming in, the Delegate's peek at the right edge leaning in under the pointer and sliding back on a click. The
# camera goes close on the graph, where most of it happens. The Delegate opens from its pill at the start and folds
# back into it at the end, so the loop meets itself. Every frame gets a little grain, so the backdrop's glow doesn't
# band.
# Uses the demo's second run, which starts in the state the first ends in.
#
# python3 video/demo/compose.py <recording> <cards> <out.mp4>       (cards from cards.mjs)
# python3 video/demo/compose.py <recording> <cards> <dir> 1.5,9.2   (those run times as PNGs, to check)
import json, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

rec, cards, out = sys.argv[1:4]
only = [float(x) for x in sys.argv[4].split(',')] if len(sys.argv) > 4 else None
FPS, SIZE = 60, 1080
log = json.load(open(f'{rec}/log.json'))

SPEED = (log[1]['t'] - log[0]['t']) * FPS / 1000   # how much faster than real time it was recorded (record.mjs)

# The runs: the demo marks 'open' a moment into each, as the cursor heads for the Delegate's pill. The cut uses the second.
opens = [e['f'] for k, e in enumerate(log) if e['mark'] == 'open' and (k == 0 or log[k - 1]['mark'] != 'open')]
if len(opens) < 2:
    sys.exit('record at least two full runs')
RUN = opens[1] - opens[0]
RUN0 = opens[1] - round(0.6 * FPS / SPEED)  # the second run's frame 0: the demo waits 600 ms before opening
if RUN0 + RUN > len(log):
    sys.exit('record the second run to its end')
LEAD = 20                                 # the cut starts this many frames into the run, as the cursor sets off
START = RUN0 + LEAD

def beat(name):
    """When a beat starts, in run time (s)."""
    for k in range(RUN0, RUN0 + RUN):     # where the mark starts
        if log[k]['mark'] == name and log[k - 1]['mark'] != name:  # the last run's 'close' is still on at frame 0
            return (log[k]['f'] - RUN0) / FPS
    sys.exit(f'no {name} beat in the second run')

def at(t):
    """The log entry at a run time."""
    return log[RUN0 + int(round(t * FPS))]

T = {name: beat(name) for name in ['open', 'ask', 'read', 'check', 'propose', 'add', 'hover', 'dock', 'sidebar', 'peek', 'switch', 'undo', 'new', 'close']}

REGION = (40, 40, 1000, 1000)   # where shots put what they frame: the square, less a margin

def fit(rect, zmax, pad=16):
    """The shot (centre x, centre y, zoom) that shows a page rect as large as it fits in REGION, up to zmax."""
    x, y, w, h = rect[0] - pad, rect[1] - pad, rect[2] + 2 * pad, rect[3] + 2 * pad
    rx, ry, rw, rh = REGION
    z = max(1.0, min(zmax, rw / w, rh / h))
    return (x + w / 2 - (rx + rw / 2 - SIZE / 2) / z, y + h / 2 - (ry + rh / 2 - SIZE / 2) / z, z)

def union(a, b):
    x, y = min(a[0], b[0]), min(a[1], b[1])
    return (x, y, max(a[0] + a[2], b[0] + b[2]) - x, max(a[1] + a[3], b[1] + b[3]) - y)

# Shots: (centre x, centre y, zoom) in page px of the 1080 frame.
FULL = (540, 540, 1.0)
dg = at(T['propose'])['delegate']
ASK = fit((dg[0], dg[1] + dg[3] - 330, dg[2], 330), 1.75)       # the examples and the message box
g = at(T['read'])['graph']
canvas = (g[0], g[1], dg[0] - 8 - g[0], g[3])                    # the graph's canvas, beside the Delegate's window
GRAPH = fit((canvas[0] + 18, canvas[1] + 150, canvas[2] - 36, 330), 1.8)  # the notes: lighting up, proposed, growing in
REPLY = fit(dg, 1.6)                                              # the Delegate's answer
WORK = fit(union(canvas, dg), 1.4)                                # the branch it proposes, beside its outlines on the graph
node = at(T['dock'] - 0.05)['cursor']                             # where the hover ended: the new note
HOVER = fit((node[0] - 170, node[1] - 110, 340, 220), 1.9)
# The columns: the Delegate's peek at the right edge as the row leans toward it, then the Delegate docked and in view
win = at(T['peek'])['window']
PEEK = fit((win[0] + win[2] - 340, win[1] + 190, 340, 420), 1.8)
docked = at(T['undo'])['delegate']
DOCKED = fit((docked[0] - 200, docked[1], docked[2] + 200, docked[3]), 1.5)

# The end, in run time: the window closes once the demo is back at rest, just before the next run starts
CLOSE_AT = RUN / FPS - 0.5
OPEN_AT = CLOSE_AT + 1.7
PRESS, OPEN = 0.12, 0.62
END = OPEN_AT + PRESS + OPEN
LOOP = round(END * FPS) - LEAD + 1        # its last frame is the window at full size, as the first
ICON = 0.3                                # the window's scale when it has become the icon (icon width = 0.8 × window width)
HELD = START + round(CLOSE_AT * FPS) - LEAD   # the frame the window keeps while it closes: the demo at rest
if HELD >= len(log):
    sys.exit('the recording ends before the cut does: record a few more frames')

def square(cx, cy, z):
    w = SIZE / z
    x = min(max(cx - w / 2, 0), SIZE - w)
    y = min(max(cy - w / 2, 0), SIZE - w)
    return [x, y, x + w, y + w]

# Each move starts about a second before what it frames, so it has landed when that happens.
SCHEDULE = [
    (0, FULL),
    (T['ask'] - 0.1, ASK),
    (T['read'] + 0.05, GRAPH),
    (T['check'] - 0.15, REPLY),
    (T['propose'] + 1.3, WORK),
    (T['add'] + 0.1, GRAPH),
    (T['hover'] - 0.1, HOVER),
    (T['dock'] - 0.1, FULL),
    (T['peek'] - 0.25, PEEK),
    (T['switch'] + 0.55, DOCKED),
    (T['new'] - 0.2, FULL),
]

def target(t):
    shot = SCHEDULE[0][1]
    for start, s in SCHEDULE:
        if t >= start:
            shot = s
    return square(*shot)

plate = Image.open(f'{cards}/plate.png').convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)
icon = Image.open(f'{cards}/icon.png').convert('RGBA')   # 960px: a 480px box at 2x, the icon half its width

# What lifts off the backdrop: the window and its shadow, feathered out into the background
win = log[START]['window']
mask = Image.new('L', (SIZE, SIZE), 0)
ImageDraw.Draw(mask).rounded_rectangle((win[0] - 70, win[1] - 50, win[0] + win[2] + 70, win[1] + win[3] + 150), radius=110, fill=255)
mask = mask.filter(ImageFilter.GaussianBlur(40))

clamp = lambda x: max(0.0, min(1.0, x))

def ease_in_out(x):
    x = clamp(x)
    return 4 * x ** 3 if x < 0.5 else 1 - (-2 * x + 2) ** 3 / 2

def with_alpha(img, a):
    if a >= 0.999:
        return img
    r, g, b, al = img.split()
    return Image.merge('RGBA', (r, g, b, al.point(lambda v: int(v * a))))

# The closing size, simulated: a soft spring leads, a slightly bouncy one follows, so the shrink starts
# gently and lands with a small give (the icon dips to about 0.95 and settles).
close_size = {}
lead_s, lead_v, size, size_v = 1.0, 0.0, 1.0, 0.0
for n in range(int((OPEN_AT - CLOSE_AT) * FPS) + 2):
    w1, w2, zeta = 7.5, 12.0, 0.6
    a = w1 * w1 * (ICON - lead_s) - 2 * w1 * lead_v
    lead_v += a / FPS
    lead_s += lead_v / FPS
    a = w2 * w2 * (lead_s - size) - 2 * zeta * w2 * size_v
    size_v += a / FPS
    size += size_v / FPS
    close_size[n] = size

def end_state(t):
    """(window scale, window alpha, icon width in px, icon alpha)"""
    if t < OPEN_AT:
        s = close_size[round((t - CLOSE_AT) * FPS)]
        x = (0.52 - s) / (0.52 - 0.34)      # the window hands over to the icon as both pass about half size
        return s, 1 - ease_in_out(x), 800 * s, ease_in_out(x * 1.15)
    if t < OPEN_AT + PRESS:
        q = ease_in_out((t - OPEN_AT) / PRESS)
        return ICON, 0, 800 * ICON * (1 - 0.07 * q), 1
    r = ease_in_out((t - OPEN_AT - PRESS) / OPEN)
    s = ICON * 0.93 + (1 - ICON * 0.93) * r
    x = (s - 0.3) / (0.46 - 0.3)
    return s, ease_in_out(x * 1.15), 800 * s, 1 - ease_in_out(x)

def end_frame(t, footage):
    """The window shrinking into the icon and opening back out of it, over the clean backdrop. Both scale
    about the frame's centre, where the window sits."""
    canvas = plate.convert('RGBA')
    s_w, a_w, icon_w, a_i = end_state(t)
    if a_w > 0.002:
        layer = footage.convert('RGBA')
        layer.putalpha(mask)
        n = max(1, round(SIZE * s_w))
        canvas.alpha_composite(with_alpha(layer.resize((n, n), Image.LANCZOS), a_w), ((SIZE - n) // 2, (SIZE - n) // 2))
    if a_i > 0.002:
        n = max(1, round(icon_w * 2))
        canvas.alpha_composite(with_alpha(icon.resize((n, n), Image.LANCZOS), a_i), ((SIZE - n) // 2, (SIZE - n) // 2))
    return canvas

# Grain: a fresh field of faint noise on every frame (σ 1.3 of 255), so the glow's 8-bit steps dither away instead of
# showing as rings. The encoder is told to keep it.
GRAIN = 1.3

def grained(frame, n):
    a = np.asarray(frame, dtype=np.float32)
    noise = np.random.default_rng(n).normal(0, GRAIN, a.shape[:2])[..., None]
    return Image.fromarray(np.clip(a + noise + 0.5, 0, 255).astype(np.uint8))

ff = None if only else subprocess.Popen(
    ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{SIZE}x{SIZE}', '-r', str(FPS), '-i', '-',
     '-c:v', 'libx264', '-preset', 'slow', '-tune', 'grain', '-crf', '17', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-movflags', '+faststart', out],
    stdin=subprocess.PIPE)

omega, dt = 8.0, 1 / FPS
lead, lead_v = square(*FULL), [0.0] * 4
p, v = square(*FULL), [0.0] * 4
for i in range(LOOP):
    t = (LEAD + i) / FPS                  # run time, which shots are timed in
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
    if only is not None and not any(abs(o * FPS - (LEAD + i)) < 0.5 for o in only):
        continue

    if t >= CLOSE_AT:
        # The camera rests on the whole frame by now. Closing, the window holds still; opening back out,
        # it's the frame just before the first one, where the demo is at rest too.
        f = START - 1 if t >= OPEN_AT else HELD
        frame = end_frame(t, Image.open(f'{rec}/frames/{f:05d}.jpg').resize((SIZE, SIZE), Image.LANCZOS))
    else:
        src = Image.open(f'{rec}/frames/{START + i:05d}.jpg')
        frame = src.resize((SIZE, SIZE), Image.LANCZOS, box=(x * 2, y * 2, (x + w) * 2, (y + w) * 2)).convert('RGBA')
    frame = grained(frame.convert('RGB'), i)

    if only is not None:
        frame.save(f'{out}/t{t:06.2f}.png')
        continue
    ff.stdin.write(frame.tobytes())
    if i % 240 == 0:
        print(f'{i}/{LOOP}', flush=True)

if ff:
    ff.stdin.close()
    ff.wait()
print('wrote', out, LOOP, 'frames', f'{LOOP / FPS:.2f}s', 'beats', {k: round(v, 2) for k, v in T.items()})
