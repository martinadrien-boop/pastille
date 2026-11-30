# Fabrique firmware/pastille/police.h : la police Inter (libre, licence OFL) en petites images 8 bits,
# pour que la pastille écrive l'heure, la date, les prénoms… avec les accents.
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
INTER = "/usr/share/fonts/opentype/inter/"
LATIN = "".join(chr(c) for c in range(32, 127)) + "".join(chr(c) for c in range(160, 256)) + "œŒ’…·—–«»€"
DIGITS = "0123456789-°"
POLICES = [
    ("P16", "Inter-SemiBold.otf", 16, LATIN),
    ("P22", "Inter-SemiBold.otf", 22, LATIN),
    ("P26", "Inter-Medium.otf", 26, LATIN),
    ("P36", "Inter-Bold.otf", 36, DIGITS),
    ("P48", "Inter-ExtraBold.otf", 48, DIGITS),
    ("P64", "Inter-Bold.otf", 64, DIGITS),
    ("P88", "Inter-ExtraBold.otf", 88, DIGITS + ":"),
    ("P120", "Inter-ExtraBold.otf", 120, DIGITS + ":"),
]

out = ["#pragma once", "// Généré par tools/police.py à partir de la police Inter (SIL Open Font License).", "#include <stdint.h>", "",
       "struct Glyphe { uint32_t code; int16_t x, y; uint16_t w, h; int16_t avance; uint32_t debut; };",
       "struct Police { const Glyphe* glyphes; uint16_t n; const uint8_t* pixels; int16_t taille; };", ""]
total = 0
for nom, fichier, taille, chars in POLICES:
    f = ImageFont.truetype(INTER + fichier, taille)
    glyphes, data = [], bytearray()
    for ch in sorted(set(chars), key=ord):
        if ch == " " or ch == " ":
            glyphes.append((ord(ch), 0, 0, 0, 0, round(f.getlength(" ")), len(data))); continue
        l, t, r, b = f.getbbox(ch, anchor="ls")  # repère : point de base à gauche
        w, h = max(0, r - l), max(0, b - t)
        im = Image.new("L", (max(1, w), max(1, h)), 0)
        ImageDraw.Draw(im).text((-l, -t), ch, font=f, fill=255, anchor="ls")
        glyphes.append((ord(ch), l, t, w, h, round(f.getlength(ch)), len(data)))
        if w and h: data += im.tobytes()
    total += len(data)
    out.append("static const uint8_t %s_pixels[] = {" % nom)
    for i in range(0, len(data), 24):
        out.append("  " + ",".join(str(x) for x in data[i:i + 24]) + ",")
    out.append("};")
    out.append("static const Glyphe %s_glyphes[] = {" % nom)
    for g in glyphes:
        out.append("  {%d, %d, %d, %d, %d, %d, %d}," % g)
    out.append("};")
    out.append("static const Police %s = { %s_glyphes, %d, %s_pixels, %d };" % (nom, nom, len(glyphes), nom, taille))
    out.append("")
open(os.path.join(ROOT, "firmware/pastille/police.h"), "w").write("\n".join(out))
print("police.h :", total // 1024, "Ko de pixels")
