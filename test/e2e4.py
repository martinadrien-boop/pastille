import base64, json
from playwright.sync_api import sync_playwright
errs=[]; reqs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome")
    pg=b.new_page(viewport={"width":390,"height":844},device_scale_factor=2)
    pg.on("pageerror",lambda e: errs.append(str(e)))
    pg.on("console",lambda m: errs.append("console:"+m.text) if m.type=="error" and "fonts" not in m.text and "Failed to load resource" not in m.text else None)
    pg.on("request",lambda r: reqs.append((r.method, r.url, r.post_data)) if "/api/" in r.url and r.method in ("POST","PUT","DELETE") else None)
    shot=lambda name: (pg.wait_for_timeout(700), pg.locator(".door").screenshot(path=name+".png"))
    pg.goto("http://localhost:8787/")
    pg.fill("#gname","La coloc"); pg.fill("#cme","Adrien"); pg.click("#createForm button[type=submit]")
    pg.wait_for_url("**/g/*"); pg.wait_for_selector("#colorSheet:not([hidden])")
    pg.click("#cSw .sw[data-c='#ffd60a']"); pg.click("#colOk"); pg.wait_for_selector("#colorSheet", state="hidden")
    url=pg.url
    # Message + sticker + glisser le GIF
    pg.fill("#msg","Coucou 👋"); pg.click("#stickers .stk[data-i='3']"); pg.click("#anim button[data-v=pop]")
    shot("a_draft")
    bb=pg.locator("#gbox").bounding_box(); s=pg.locator("#screen").bounding_box()
    pg.mouse.move(bb["x"]+bb["width"]/2,bb["y"]+bb["height"]/2); pg.mouse.down(); pg.mouse.move(bb["x"]+bb["width"]/2+40,bb["y"]+bb["height"]/2-20,steps=6); pg.mouse.up()
    h=pg.locator("#hdl").bounding_box(); pg.mouse.move(h["x"]+10,h["y"]+10); pg.mouse.down(); pg.mouse.move(h["x"]+40,h["y"]+40,steps=5); pg.mouse.up()
    shot("b_moved")
    pg.click("#send"); pg.wait_for_timeout(2500)
    posts=[r for r in reqs if r[1].endswith("/messages")]; body=json.loads(posts[-1][2])
    print("lay", body["lay"]); g=base64.b64decode(body["gif"]); print("gif", len(g)//1024, "Ko", int.from_bytes(g[6:8],"little"), "x", int.from_bytes(g[8:10],"little"))
    open("sent_text.png","wb").write(base64.b64decode(body["img"])); open("sent_idle.png","wb").write(base64.b64decode(body["imgs"])); open("sent.gif","wb").write(g)
    assert "Sur ta pastille" in pg.inner_text("#pvLabel")
    shot("c_live_message")
    # Pluie avec emoji choisi
    pg.fill("#msg","Il neige !"); pg.click("#anim button[data-v=rain]"); pg.fill("#rainEmo","❄️"); pg.wait_for_timeout(1500); shot("d_rain")
    pg.click("#send"); pg.wait_for_timeout(1500)
    body=json.loads([r for r in reqs if r[1].endswith("/messages")][-1][2]); assert body["emo"]
    # Long message, GIF poussé
    pg.click("#anim button[data-v=ghost]")
    pg.fill("#msg","Pensez à sortir les poubelles demain matin, c'est le tour de Max cette semaine 🙏"); pg.click("#stickers .stk[data-i='1']"); shot("e_long")
    pg.click("#gifX")
    # Sondage
    pg.click("#t-poll"); pg.fill("#pq","Raclette ce soir ? 🧀"); pg.fill("#po2","Peut-être"); shot("f_poll_draft")
    pg.click("#pGo"); pg.wait_for_timeout(800)
    pg.click("#pollNow .mini >> nth=0"); pg.wait_for_timeout(800); shot("g_poll_live")
    # Rappel
    pg.click("#t-rem"); pg.fill("#rText","Sortir les poubelles 🗑️"); shot("h_rem_draft")
    pg.click("#rAdd"); pg.wait_for_timeout(800)
    pg.click("#rList li >> nth=0 >> text=Tester"); pg.wait_for_timeout(1200); shot("i_rem_live")
    assert "Sur la pastille" in pg.inner_text("#rList")
    pg.click("#rList li >> nth=0 >> text=C'est fait ✓"); pg.wait_for_timeout(800)
    # Repos : réglages
    pg.click("#settings summary"); pg.fill("#city","Lausanne"); pg.wait_for_timeout(1300)
    pg.click("#newFor button[data-v='30']"); pg.wait_for_timeout(400)
    # Fermer le sondage, puis forcer l'écran de repos via un faux temps
    pg.click("#t-poll"); pg.click("#pollNow .btn.ghost"); pg.wait_for_timeout(600)
    pg.evaluate("Date._real = Date.now; Date.now = () => Date._real() + 3*3600e3")
    pg.wait_for_timeout(200)
    pg.click("#settings summary")
    pg.screenshot(path="z_full.png", full_page=True)
    # 2e personne : couleur déjà prise
    pg2=b.new_page(viewport={"width":390,"height":844},device_scale_factor=2)
    pg2.on("pageerror",lambda e: errs.append("p2:"+str(e)))
    pg2.goto(url); pg2.wait_for_selector("#colorSheet:not([hidden])")
    assert pg2.locator("#cSw .sw[data-c='#ffd60a']").is_disabled()
    pg2.fill("#cName","Léa"); pg2.click("#cSw .sw[data-c='#ff6fb5']"); pg2.click("#colOk"); pg2.wait_for_selector("#colorSheet", state="hidden")
    pg2.wait_for_timeout(1500); pg2.locator(".door").screenshot(path="j_p2_live.png")
    b.close()
print("errors:",errs)
