# Génère les stickers GIF pixel art de Pastille (fond noir, comme la vitre).
import base64, io, json, math, os
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), "..", "server", "stickers")
os.makedirs(OUT, exist_ok=True)
S = 10          # taille d'un pixel
N = 16          # grille 16 x 16
BG = (0, 0, 0)

def frame(cells):
    """cells: dict (x, y) -> couleur, sur une grille N x N."""
    im = Image.new("RGB", (N * S, N * S), BG)
    px = im.load()
    for (x, y), c in cells.items():
        if 0 <= x < N and 0 <= y < N:
            for i in range(S):
                for j in range(S):
                    px[x * S + i, y * S + j] = c
    return im

def grid(rows, pal, dx=0, dy=0):
    d = {}
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch in pal:
                d[(x + dx, y + dy)] = pal[ch]
    return d

def save(name, frames, ms):
    pal_frames = [f.convert("P", palette=Image.ADAPTIVE, colors=32) for f in frames]
    p = os.path.join(OUT, name + ".gif")
    pal_frames[0].save(p, save_all=True, append_images=pal_frames[1:], duration=ms, loop=0, optimize=False, disposal=1)
    return p

LILAC, WHITE, NAVY = (182, 156, 255), (255, 255, 255), (27, 19, 64)
RED, PINK = (255, 59, 92), (255, 150, 170)
YEL, ORA, DRED = (255, 214, 10), (255, 140, 0), (230, 50, 20)
SKY = (120, 200, 255)

made = {}

# 1. Le fantôme qui danse
G = ["...XXXXXX...", "..XXXXXXXX..", ".XXXXXXXXXX.", ".XWWBXXWWBX.", ".XWWBXXWWBX.", ".XXXXXXXXXX.", ".XXXXXXXXXX.", ".XXXXXXXXXX.", ".XXXXXXXXXX."]
G_BLINK = ["...XXXXXX...", "..XXXXXXXX..", ".XXXXXXXXXX.", ".XXXXXXXXXX.", ".XBBBXXBBBX.", ".XXXXXXXXXX.", ".XXXXXXXXXX.", ".XXXXXXXXXX.", ".XXXXXXXXXX."]
feet = ["X.XX.XX.XX.X"[:12].replace("X", "X"), ".XX.XX.XX.XX"]
frames = []
for i in range(8):
    body = (G_BLINK if i == 5 else G) + [".XX.XX.XX.X." if i % 2 else ".X.XX.XX.XX."]
    dy = 3 + round(math.sin(i / 8 * 2 * math.pi) * 1.4)
    dx = 2 + (1 if i in (2, 3) else -1 if i in (6, 7) else 0)
    frames.append(frame(grid(body, {"X": LILAC, "W": WHITE, "B": NAVY}, dx, dy)))
made["fantome"] = ("Fantôme", save("fantome", frames, 110))

# 2. Le cœur qui bat
H = ["..XX...XX..", ".XXXX.XXXX.", "XXWXXXXXXXX", "XWXXXXXXXXX", "XXXXXXXXXXX", ".XXXXXXXXX.", "..XXXXXXX..", "...XXXXX...", "....XXX....", ".....X....."]
H_BIG = [".XXX...XXX.", "XXXXX.XXXXX", "XXWXXXXXXXX", "XWXXXXXXXXX", "XXXXXXXXXXX", "XXXXXXXXXXX", ".XXXXXXXXX.", "..XXXXXXX..", "...XXXXX...", "....XXX....", ".....X....."]
frames = []
for i, (shape, dy) in enumerate([(H, 3), (H_BIG, 2), (H_BIG, 2), (H, 3), (H, 3), (H, 3)]):
    frames.append(frame(grid(shape, {"X": RED, "W": PINK}, 2 if shape is H else 2, dy)))
made["coeur"] = ("Cœur", save("coeur", frames, 120))

# 3. Les étoiles qui scintillent
STAR_S = [".X.", "XXX", ".X."]
STAR_L = ["..X..", "..X..", "XXXXX", "..X..", "..X.."]
spots = [(3, 3), (11, 2), (7, 8), (2, 11), (12, 11)]
frames = []
for i in range(6):
    d = {}
    for k, (x, y) in enumerate(spots):
        ph = (i + k * 2) % 6
        if ph in (0, 1):
            d.update(grid(STAR_L, {"X": YEL}, x - 2, y - 2))
        elif ph in (2, 5):
            d.update(grid(STAR_S, {"X": YEL}, x - 1, y - 1))
        else:
            d[(x, y)] = (140, 120, 40)
    frames.append(frame(d))
made["etoiles"] = ("Étoiles", save("etoiles", frames, 140))

# 4. Le feu
FLAMES = [
    ["......X.......", ".....XX.......", "....XXX..X....", "....XOXX.XX...", "...XXOOXXXX...", "...XOOYOOXX...", "..XXOYYYOOXX..", "..XOOYYYYOOX..", "..XOYYYYYYOX..", "..XOOYYYYOOX..", "...XOOOOOOX...", "....XXXXXX...."],
    [".......X......", ".......XX.....", "....X..XXX....", "...XX.XXOX....", "...XXXXOOXX...", "...XXOOYOOX...", "..XXOOYYYOXX..", "..XOOYYYYOOX..", "..XOYYYYYYOX..", "..XOOYYYYOOX..", "...XOOOOOOX...", "....XXXXXX...."],
]
frames = []
for i in range(6):
    f = FLAMES[i % 2]
    frames.append(frame(grid(f, {"X": DRED, "O": ORA, "Y": YEL}, 1, 2 + (i % 3 == 2))))
made["feu"] = ("Feu", save("feu", frames, 120))

# 5. Dodo (Zzz)
Z = ["XXXX", "..X.", ".X..", "XXXX"]
Z_S = ["XXX", "..X", ".X.", "XXX"]
frames = []
for i in range(8):
    d = {}
    for k, (x0, y0, big) in enumerate([(2, 12, False), (6, 8, True), (10, 3, True)]):
        if i >= k * 2:
            up = (i - k * 2) // 3
            d.update(grid(Z if big else Z_S, {"X": SKY}, x0, y0 - up))
    frames.append(frame(d))
frames = frames[6:] + frames[:6]  # la vignette montre les trois Z
made["dodo"] = ("Dodo", save("dodo", frames, 180))

# 6. Le pouce
T = ["....XX......", "...XXX......", "...XXX......", "..XXXX......", "XXXXXXXXXX..", "XXXXXXXXXXX.", "XXXXXXXXXX..", "XXXXXXXXXXX.", "XXXXXXXXXX..", "XXXXXXXXXX..", ".XXXXXXXX..."]
frames = []
for i, dy in enumerate([4, 3, 2, 3, 4, 4]):
    frames.append(frame(grid(T, {"X": YEL}, 2, dy)))
made["pouce"] = ("Pouce", save("pouce", frames, 110))

out = []
for key, (label, path) in made.items():
    data = open(path, "rb").read()
    out.append({"k": key, "label": label, "w": N * S, "h": N * S, "b64": base64.b64encode(data).decode()})
    print(key, len(data), "octets")
json.dump(out, open(os.path.join(OUT, "stickers.json"), "w"))
