# Génère le boîtier v2 (STL à imprimer), la découpe de la vitre (SVG) et un aperçu (PNG),
# avec les mêmes cotes que boitier/pastille_boitier.scad.
import os, struct
import numpy as np
from skimage import measure

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "boitier")
board_L, board_W, board_T, jeu = 77, 31, 9, 0.2
wall, back, arriere, R, E = 1.4, 1.4, 4.0, 4, 0.6
acr_t, lip = 2.0, 1.0
mag_d, mag_h, mag_x = 10.2, 1.1, [-26, 0, 26]
usb_w, usb_h = 10, 5
inner_L, inner_W = board_L + 2 * jeu, board_W + 2 * jeu
L, W = inner_L + 2 * wall, inner_W + 2 * wall
T = back + arriere + board_T + acr_t
acr_L, acr_W = L - 2 * lip, W - 2 * lip
board_z = back + arriere
usb_z = board_z + 1.0
print("Boîtier : %.1f × %.1f × %.1f mm, vitre %.1f × %.1f mm" % (L, W, T, acr_L, acr_W))

step = 0.2
xs = np.arange(-L / 2 - 1, L / 2 + 1, step)
ys = np.arange(-W / 2 - 1, W / 2 + 1, step)
zs = np.arange(-1, T + 1, step)
X, Y, Z = np.meshgrid(xs, ys, zs, indexing="ij")

def rrect2d(x, y, l, w, r):  # distance signée à un rectangle arrondi (plan)
    r = min(r, w / 2 - 0.01)
    qx, qy = np.abs(x) - (l / 2 - r), np.abs(y) - (w / 2 - r)
    return np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2) + np.minimum(np.maximum(qx, qy), 0) - r
def slab(z, z0, z1):
    return np.maximum(z0 - z, z - z1)
def box(x, y, z, x0, x1, y0, y1, z0, z1):
    return np.maximum.reduce([x0 - x, x - x1, y0 - y, y - y1, z0 - z, z - z1])

# extérieur avec arêtes adoucies
d2 = rrect2d(X, Y, L - 2 * E, W - 2 * E, R - E)
dz = np.abs(Z - T / 2) - (T / 2 - E)
outer = np.sqrt(np.maximum(d2, 0) ** 2 + np.maximum(dz, 0) ** 2) + np.minimum(np.maximum(d2, dz), 0) - E
cav = np.maximum(rrect2d(X, Y, inner_L, inner_W, R - wall), slab(Z, back, T + 2))
reb = np.maximum(rrect2d(X, Y, acr_L, acr_W, R - lip), slab(Z, T - acr_t, T + 2))
holes = [np.maximum(np.sqrt((X - mx) ** 2 + Y ** 2) - mag_d / 2, slab(Z, -2, mag_h)) for mx in mag_x]
holes.append(box(X, Y, Z, -L / 2 - 2, -L / 2 + wall + 1, -usb_w / 2, usb_w / 2, usb_z, usb_z + usb_h))
for dx in (-2, 0, 2): holes.append(np.maximum(np.sqrt((X - 30 - dx) ** 2 + (Y - 8) ** 2) - 0.6, slab(Z, -2, back + 2)))
body = outer
for h in [cav, reb] + holes: body = np.maximum(body, -h)
# rebords qui portent la carte
for sy in (-1, 1):
    y0 = inner_W / 2 - 1.2 if sy > 0 else -inner_W / 2
    body = np.minimum(body, box(X, Y, Z, -inner_L / 2 + 6, inner_L / 2 - 6, y0, y0 + 1.2, back - 0.1, back + arriere))

verts, faces, _, _ = measure.marching_cubes(body, 0, spacing=(step, step, step))
verts += np.array([xs[0], ys[0], zs[0]])
tri = verts[faces]
n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
tri = tri[:, ::-1]; n = -n  # orientation vers l'extérieur
with open(os.path.join(OUT, "pastille_boitier.stl"), "wb") as f:
    f.write(b"Pastille boitier v2".ljust(80, b" ")); f.write(struct.pack("<I", len(tri)))
    data = np.zeros(len(tri), dtype=[("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")])
    data["n"] = n; data["v"] = tri; f.write(data.tobytes())
vol = np.sum(np.einsum("ij,ij->i", tri[:, 0], np.cross(tri[:, 1], tri[:, 2]))) / 6
print("STL :", len(tri), "triangles, volume %.1f cm³ (≈ %.0f g de résine)" % (abs(vol) / 1000, abs(vol) / 1000 * 1.15))

# Vitre en acrylique fumé 2 mm, à découper au laser
r = R - lip
open(os.path.join(OUT, "facade_acrylique.svg"), "w").write(
    '<svg xmlns="http://www.w3.org/2000/svg" width="%.1fmm" height="%.1fmm" viewBox="0 0 %.1f %.1f">'
    '<rect x="0.5" y="0.5" width="%.1f" height="%.1f" rx="%.1f" fill="none" stroke="red" stroke-width="0.01"/></svg>'
    % (acr_L + 1, acr_W + 1, acr_L + 1, acr_W + 1, acr_L, acr_W, r))

# Aperçu : vue de dessus (intérieur) et coupe, ombrées selon la hauteur
from PIL import Image, ImageDraw
solid = body < 0
idx = np.where(solid.any(axis=2), solid.shape[2] - 1 - np.argmax(solid[:, :, ::-1], axis=2), -1)
hz = np.where(idx >= 0, zs[0] + idx * step, np.nan)
gy, gx = np.gradient(np.nan_to_num(hz, nan=0.0))
shade = np.clip(0.55 + (gx * -0.35 + gy * 0.35), 0.15, 1.0) * (0.55 + 0.45 * np.nan_to_num(hz, nan=0) / T)
rgb = np.stack([shade * 255, shade * 108, shade * 77], axis=-1)
rgb[np.isnan(hz)] = 255
top = Image.fromarray(np.transpose(rgb, (1, 0, 2))[::-1].astype(np.uint8)).resize((int(len(xs) * 2.2), int(len(ys) * 2.2)))
cut = solid[:, len(ys) // 2, :]  # coupe au milieu
cimg = np.where(np.transpose(cut)[::-1, :, None], np.array([230, 95, 70]), np.array([255, 255, 255])).astype(np.uint8)
cimg = Image.fromarray(cimg).resize((top.width, int(cut.shape[1] * 2.2)))
im = Image.new("RGB", (top.width + 40, top.height + cimg.height + 90), "white"); d = ImageDraw.Draw(im)
d.text((20, 8), "Vue de dessus (sans la vitre) : rebords pour la carte, aimants au fond", fill=(60, 60, 60))
im.paste(top, (20, 28))
d.text((20, top.height + 40), "Coupe : dos, place pour la batterie (4 mm), carte (9 mm), vitre (2 mm)", fill=(60, 60, 60))
im.paste(cimg, (20, top.height + 60))
im.save(os.path.join(OUT, "apercu_boitier.png")); print("aperçu ok")
