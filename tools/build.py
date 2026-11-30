# Assemble l'app (HTML + JS + stickers) dans le serveur, et fabrique la démo.
import base64, json, os, re
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
rd = lambda p: open(os.path.join(R, p), encoding="utf-8").read()

stickers = json.load(open(os.path.join(R, "server/stickers/stickers.json")))
js = rd("server/app.js")
html = rd("server/app.html").replace("__STICKERS__", json.dumps(stickers, separators=(",", ":"))).replace("__GIF_JS__", rd("server/gif.js")).replace("__RENDER_JS__", rd("server/render.js")).replace("__APP_JS__", js)
for bad in ("`", "${"):
    assert bad not in html, "caractère interdit dans l'app : " + bad

app = html.replace("<!--DEMO_MOCK-->\n", "")
worker = rd("server/worker.ts").replace("__APP_HTML__", app)
for size in (180, 192, 512):
    b = base64.b64encode(open(os.path.join(R, "server/icon-%d.png" % size), "rb").read()).decode()
    worker = worker.replace("__ICON_%d__" % size, b)
os.makedirs(os.path.join(R, "pastille-app/src"), exist_ok=True)
open(os.path.join(R, "pastille-app/src/index.ts"), "w", encoding="utf-8").write(worker)

demo = html.replace("<!--DEMO_MOCK-->", rd("server/demo-mock.js"))
demo = demo.replace("<title>Pastille</title>", "<title>Pastille, démo</title>")
demo = re.sub(r'<link rel="(manifest|apple-touch-icon)"[^>]*>\n', "", demo)
open(os.path.join(R, "demo/index.html"), "w", encoding="utf-8").write(demo)
print("app", len(app) // 1024, "Ko · serveur", len(worker) // 1024, "Ko · démo", len(demo) // 1024, "Ko")
