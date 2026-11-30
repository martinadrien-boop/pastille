from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome")
    pg=b.new_page(viewport={"width":390,"height":844},device_scale_factor=2)
    pg.on("pageerror",lambda e: errs.append(str(e)))
    pg.goto("http://localhost:8787/")
    pg.fill("#gname","La coloc"); pg.fill("#cme","Adrien"); pg.click("#createForm button[type=submit]")
    pg.wait_for_url("**/g/*"); pg.wait_for_selector("#colorSheet:not([hidden])")
    pg.click("#cSw .sw[data-c='#0a84ff']"); pg.click("#colOk"); pg.wait_for_selector("#colorSheet", state="hidden")
    pg.fill("#msg","Salut"); pg.click("#send"); pg.wait_for_timeout(1200)
    pg.click("#settings summary"); pg.fill("#cdTitle","Vacances 🏖️"); pg.fill("#cdDate","2026-12-11"); pg.click("#cdAdd"); pg.wait_for_timeout(800)
    assert "Vacances" in pg.inner_text("#cdList"), pg.inner_text("#cdList")
    pg.click("#idleShow button[data-v=msgs]"); pg.click("#idlePer button[data-v='6']"); pg.wait_for_timeout(600)
    pg.evaluate("Date._r = Date.now; Date.now = () => Date._r() + 2*3600e3"); 
    pg.click("#settings summary")
    pg.wait_for_timeout(7000); pg.locator(".door").screenshot(path="c1.png")
    pg.wait_for_timeout(6000); pg.locator(".door").screenshot(path="c2.png")
    pg.evaluate("Date.now = Date._r")
    pg.click("#t-rem"); pg.fill("#rText","Poubelles 🗑️"); pg.click("#rAdd"); pg.wait_for_timeout(600)
    pg.click("#rList li >> nth=0 >> text=Tester"); pg.wait_for_timeout(800)
    for i in range(4):
        pg.wait_for_timeout(400); pg.locator(".door").screenshot(path="c%d.png"%(3+i))
    b.close()
print("errors",errs)
