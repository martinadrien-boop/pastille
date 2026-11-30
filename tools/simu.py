# Prépare des images avec render.js (comme le téléphone), lance la simulation de la pastille,
# et met côte à côte : l'aperçu de l'app (en haut) et ce que dessine la pastille (en bas).
import base64, io, json, os, struct, subprocess, sys
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
D = "/tmp/simu"; os.makedirs(D, exist_ok=True)
render = open(os.path.join(ROOT, "server/render.js")).read()
gifjs = open(os.path.join(ROOT, "server/gif.js")).read()
stickers = json.load(open(os.path.join(ROOT, "server/stickers/stickers.json")))
page = """<!DOCTYPE html><html><head><link href="https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700;800&family=Manrope:wght@400;500;700&display=swap" rel="stylesheet"></head>
<body><canvas id="c" width="1640" height="640"></canvas><script>%s</script><script>%s</script><script>
window.STK = %s;
window.make = async function () {
  await document.fonts.load("500 42px Manrope"); await document.fonts.load("700 22px Manrope"); for (const w of [500,600,700,800]) await document.fonts.load(w + " 40px Inter");
  const out = {}, png = (c) => c.toDataURL("image/png").split(",")[1];
  const fire = STK.find((s) => s.k === "feu"), b = atob(fire.b64), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  const st = { n: "Adrien", m: "Apéro ce soir ? 🍻", s: "bubble", color: "#ffd60a", who: "both", gif: { w: 160, h: 160 }, gm: null };
  const L = PR.layout(st); out.lay = [L.tx, L.ty, L.bx, L.by, L.bw, L.bh, L.ax, L.ay, L.gif.x, L.gif.y];
  out.msg_text = png(PR.textImage(st, L, 1));
  const g = await PGIF.toBox(PGIF.decode(u), L.gif.w, L.gif.h, 18, 900000, 120); out.msg_gif_first = PGIF.toBase64(g);
  const r = { rep: "week", days: [1], time: "19:00", text: "Sortir les poubelles 🗑️" };
  out.rem = png(PR.reminderImage(PR.remLabel(r), r.text, 1));
  out.poll_q = png(PR.pollQuestionImage("Raclette ce soir ? 🧀", 1));
  out.emo = png(PR.emojiPair("🦄")); out.bday = png(PR.birthdayImage("Inès", 1)); out.cd = png(PR.countdownImage("Vacances 🏖️", 1));
  ["Oui", "Non", "Peut-être"].forEach((o, i) => out["poll_o" + i] = png(PR.pollOptionImage(o, 3, 1)));
  [["Apéro chez moi ce soir 🍻", "#ff6fb5"], ["Qui a fini le chocolat ?", "#30d158"], ["Je rentre tard, gardez-moi des pâtes 🍝", "#ff9f0a"]].forEach((m, i) => out["idle" + i] = png(PR.idleBubble(m[0], m[1], 1)));
  // l'aperçu de l'app, aux mêmes instants
  const cv = document.getElementById("c"), X = cv.getContext("2d"); X.scale(2, 2); PR.use(X);
  const snap = () => cv.toDataURL("image/png").split(",")[1];
  const im = (d) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = "data:image/png;base64," + d; });
  const timg = await im(out.msg_text), gimg = await im(out.msg_gif_first.length ? out.msg_gif_first : "");
  const remImg = await im(out.rem), q = await im(out.poll_q), os = [await im(out.poll_o0), await im(out.poll_o1), await im(out.poll_o2)];
  const idl = [await im(out.idle0), await im(out.idle1), await im(out.idle2)];
  out.pv = [];
  for (const [a, t] of [["confetti", 0.5], ["ghost", 0.9], ["pop", 3.0]]) {
    PR.clear(); const m = { id: 7, a, L: Object.assign({}, L, { iw: timg.width, ih: timg.height }), img: timg, av: true }; PR.drawMessage(m, t);
    X.fillStyle = "#e0b000"; X.beginPath(); X.arc(L.ax + 36, m.avY + 36, 36, 0, 7); X.fill(); X.drawImage(gimg, L.gif.x, L.gif.y); out.pv.push(snap());
  }
  PR.clear(); PR.drawReminder({ img: remImg, ih: remImg.height }, 0.8); out.pv.push(snap());
  PR.clear(); PR.drawPoll({ by: "Max", byColor: "#30d158", closed: 1, counts: [3, 1, 0], opts: ["Oui", "Non", "Peut-être"], qimg: q, oimg: os, t0: 0,
    voters: [{ n: "Léa", color: "#ff6fb5", opt: 0 }, { n: "Max", color: "#30d158", opt: 0 }, { n: "Tom", color: "#ff9f0a", opt: 1 }, { n: "Inès", color: "#00c7be", opt: 0 }] }, 2); out.pv.push(snap());
  const now = 1796060460000, msgs = [["Léa", "#ff6fb5", 1200], ["Max", "#30d158", 7200], ["Tom", "#ff9f0a", 80000]].map((m, i) => ({ n: m[0], color: m[1], t: now - m[2] * 1000, img: idl[i], iw: idl[i].width, ih: idl[i].height }));
  for (const [show, t] of [["all", 2], ["clock", 2], ["msgs", 12]]) { PR.clear(); PR.drawIdle({ idle: { show, per: 10, times: true }, weather: { city: "Lausanne", temp: 6, min: 2, max: 9, icon: "partly" }, msgs }, t, now); out.pv.push(snap()); }
  { PR.clear(); const m = { id: 7, a: "rain", L: Object.assign({}, L, { iw: timg.width, ih: timg.height }), img: timg, emo: PR.emojiImage("🦄", 2), av: false }; PR.drawMessage(m, 2.4); out.pv.push(snap()); }
  { const bi = await im(out.bday); PR.clear(); PR.drawBirthday({ img: bi, iw: bi.width, ih: bi.height }, 1.3); out.pv.push(snap()); }
  { const ci = await im(out.cd); PR.clear(); PR.drawIdle({ idle: { show: "all", per: 10, times: true }, weather: { city: "Lausanne", temp: 6, min: 2, max: 9, icon: "partly" }, msgs: [{ kind: "cd", days: 12, img: ci, iw: ci.width, ih: ci.height }] }, 2, now); out.pv.push(snap()); }
  return out;
};
</script></body></html>""" % (gifjs, render, json.dumps(stickers))
open(D + "/page.html", "w").write(page)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome")
    pg = b.new_context(timezone_id="Europe/Zurich").new_page()
    pg.goto("file://" + D + "/page.html"); pg.wait_for_timeout(500)
    out = pg.evaluate("make()"); b.close()

def raw(name, im):
    im = im.convert("RGB"); w, h = im.size; data = bytearray(struct.pack("<ii", w, h))
    for r, g, bb in im.getdata(): data += (((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (bb >> 3)).to_bytes(2, "little")
    open(D + "/" + name + ".raw", "wb").write(data)
dec = lambda s: Image.open(io.BytesIO(base64.b64decode(s)))
for k in ["msg_text", "rem", "poll_q", "poll_o0", "poll_o1", "poll_o2", "idle0", "idle1", "idle2", "emo", "bday", "cd"]: raw(k, dec(out[k]))
raw("msg_gif", dec(out["msg_gif_first"]))
raw("avatar", Image.new("RGB", (72, 72), (224, 176, 0)))
cl = Image.open("/tmp/bell/cloche.gif") if os.path.exists("/tmp/bell/cloche.gif") else None
if cl: cl.seek(8); raw("cloche", cl.convert("RGB"))
open(D + "/msg_lay.txt", "w").write(" ".join(str(v) for v in out["lay"]))

subprocess.run(["g++", "-std=c++17", "-O2", "-Wno-unused-function", "-Wno-unused-result", "-I", os.path.join(ROOT, "firmware/simu"),
                os.path.join(ROOT, "firmware/simu/simu.cpp"), "-o", D + "/simu"], check=True)
subprocess.run([D + "/simu", D], check=True, env=dict(os.environ, TZ="Europe/Zurich"))
rows = []
for i in range(11):
    a = dec(out["pv"][i]).convert("RGB").resize((820, 320)); s = Image.open(D + "/s%d.ppm" % (i + 1))
    row = Image.new("RGB", (820, 652), (90, 90, 90)); row.paste(a, (0, 0)); row.paste(s, (0, 332)); rows.append(row)
sheet = Image.new("RGB", (1640 + 12, 6 * 664), (40, 40, 40))
for i, r in enumerate(rows): sheet.paste(r, ((i % 2) * 832, (i // 2) * 664))
sheet.save(D + "/compare.png"); print("ok", D + "/compare.png")
