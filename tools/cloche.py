# Fabrique firmware/pastille/cloche.h : la cloche du rappel, dessinée par render.js (comme dans l'app)
# puis enregistrée en GIF de 30 images (3 secondes). Il faut Playwright et Chrome.
import base64, io, os
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
js = open(os.path.join(ROOT, "server/render.js")).read()
html = ('<!DOCTYPE html><html><body><canvas id="c" width="180" height="180"></canvas><script>' + js + '</script><script>'
        'const c=document.getElementById("c"),x=c.getContext("2d");PR.use(x);window.frames=[];'
        'for(let i=0;i<30;i++){x.setTransform(1,0,0,1,0,0);x.fillStyle="#000";x.fillRect(0,0,180,180);x.translate(-14,-76);PR.bell(104,168,i*0.1,0.7);frames.push(c.toDataURL("image/png"));}'
        '</script></body></html>')
tmp = "/tmp/cloche.html"; open(tmp, "w").write(html)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome"); pg = b.new_page()
    pg.goto("file://" + tmp); pg.wait_for_timeout(300); fr = pg.evaluate("window.frames"); b.close()
ims = [Image.open(io.BytesIO(base64.b64decode(f.split(",")[1]))).convert("RGB").convert("P", palette=Image.ADAPTIVE, colors=64) for f in fr]
buf = io.BytesIO(); ims[0].save(buf, "GIF", save_all=True, append_images=ims[1:], duration=100, loop=0, disposal=1); data = buf.getvalue()
out = ["#pragma once", "// Généré par tools/cloche.py : la cloche du rappel (GIF 180 × 180, 30 images).", "#include <stdint.h>", "static const uint8_t CLOCHE_GIF[] = {"]
out += ["  " + ",".join(str(x) for x in data[i:i + 24]) + "," for i in range(0, len(data), 24)]
out += ["};", "static const uint32_t CLOCHE_TAILLE = %d;" % len(data), ""]
open(os.path.join(ROOT, "firmware/pastille/cloche.h"), "w").write("\n".join(out))
print("cloche.h :", len(data) // 1024, "Ko")
