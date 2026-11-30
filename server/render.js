// PR : tout ce qui se dessine sur l'écran de la pastille (820 × 320).
// L'aperçu de l'app utilise ces fonctions ; le programme de la pastille suit exactement les mêmes règles.
// Pas de backtick ni de « dollar-accolade » ici : ce fichier est collé tel quel dans le serveur.
window.PR = (function () {
  const W = 820, H = 320, AV = 72, GAP = 20, PAD = 24, GMIN = 56, NAME_H = 30;
  const R_SCREEN = 20; // coins arrondis du cadre, au bord de l'écran allumé
  const FS_MAX = 42, FS_MIN = 32; // 42 px ≈ 2,7 mm de hauteur de majuscule sur l'écran ; 32 px ≈ 2,1 mm
  const BUBBLE_FONT = { bubble: "Manrope, -apple-system, sans-serif", pixel: "Silkscreen, monospace" };
  const INTER = "Inter, -apple-system, sans-serif";
  // Textes que la pastille écrit elle-même (police Inter intégrée au programme).
  const DEV = { f16: "600 16px ", f22: "600 22px ", f26: "500 26px ", f36: "700 36px ", f48: "800 48px ", f64: "700 64px ", f88: "800 88px ", f120: "800 120px " };
  const EMOJI_FONT = "'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
  const GH = ["..XXXX..", ".XXXXXX.", "XXXXXXXX", "XWBXXWBX", "XWWXXWWX", "XXXXXXXX", "XXXXXXXX"];
  const HEART = [".XX.XX.", "XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX..", "...X..."];
  const TROPHY = ["XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX..", "...X...", "..XXX..", ".XXXXX."];
  const BALLOON = [".XXX.", "XXXXX", "XXXXX", "XXXXX", ".XXX.", "..X..", "..S..", "...S.", "..S.."];
  // Icônes météo en pixels (9 × 9) : Y jaune, W blanc, G gris, B bleu, L éclair
  const WX = {
    sun: ["....Y....", ".Y.....Y.", "...YYY...", "..YYYYY..", "YYYYYYYYY", "..YYYYY..", "...YYY...", ".Y.....Y.", "....Y...."],
    moon: ["...YYY...", "..YY.....", ".YY......", ".YY......", ".YY......", ".YY......", "..YY.....", "...YYYY..", "........."],
    partly: [".Y..Y....", "..YYY....", "YYYYY....", "..YYWWW..", ".YYWWWWW.", "..WWWWWWW", ".WWWWWWWW", "..WWWWWW.", "........."],
    cloud: [".........", "...WWW...", "..WWWWW..", ".WWWWWWW.", "WWWWWWWWW", "WWWWWWWWW", ".WWWWWWW.", ".........", "........."],
    fog: [".........", "GGGGGGG..", ".........", "..GGGGGGG", ".........", "GGGGGGG..", ".........", "..GGGGGGG", "........."],
    rain: ["...WWW...", "..WWWWW..", ".WWWWWWW.", "WWWWWWWWW", ".WWWWWWW.", ".B..B..B.", "B..B..B..", ".B..B..B.", "........."],
    snow: ["...WWW...", "..WWWWW..", ".WWWWWWW.", "WWWWWWWWW", ".WWWWWWW.", ".W..W..W.", "..W..W..W", ".W..W..W.", "........."],
    storm: ["...GGG...", "..GGGGG..", ".GGGGGGG.", "GGGGGGGGG", ".GGGLGGG.", "....LL...", "...LL....", "....L....", "........."]
  };
  const WXC = { Y: "#ffd60a", W: "#f2f2f7", G: "#8e8e93", B: "#64d2ff", L: "#ffd60a" };
  const CONF = ["#ff3b5c", "#ffd60a", "#30d158", "#0a84ff", "#bf5af2", "#ff9f0a"];
  const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
  const MONTHS_LONG = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

  let X = null; // contexte de l'aperçu
  const scratch = document.createElement("canvas").getContext("2d");
  const clamp = (v, a, b) => Math.min(Math.max(v, a), Math.max(a, b));
  const ease = (p) => 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), 3);
  function bounceOut(x) { const n = 7.5625, d = 2.75; if (x < 1 / d) return n * x * x; if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75; if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375; return n * (x -= 2.625 / d) * x + 0.984375; }
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function lightText(hex) { const n = parseInt(String(hex || "#0a84ff").slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.72; }
  function canvas(w, h, sc) { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc)); const x = c.getContext("2d"); x.scale(sc, sc); x.fillStyle = "#000"; x.fillRect(0, 0, w, h); return { c, x }; }
  function rr(x, a, y, w, h, r) { x.beginPath(); x.moveTo(a + r, y); x.arcTo(a + w, y, a + w, y + h, r); x.arcTo(a + w, y + h, a, y + h, r); x.arcTo(a, y + h, a, y, r); x.arcTo(a, y, a + w, y, r); x.closePath(); }
  function pixrect(x, a, y, w, h, p) { x.beginPath(); x.moveTo(a + p, y); x.lineTo(a + w - p, y); x.lineTo(a + w - p, y + p); x.lineTo(a + w, y + p); x.lineTo(a + w, y + h - p); x.lineTo(a + w - p, y + h - p); x.lineTo(a + w - p, y + h); x.lineTo(a + p, y + h); x.lineTo(a + p, y + h - p); x.lineTo(a, y + h - p); x.lineTo(a, y + p); x.lineTo(a + p, y + p); x.closePath(); }
  function grid(x, rows, px, py, s, colors) { rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const c = colors[row[i]]; if (!c) continue; x.fillStyle = c; x.fillRect(Math.round(px + i * s), Math.round(py + j * s), s, s); } }); }
  function ghost(x, px, py, s, f) { grid(x, GH.concat([f ? "XX.XX.XX" : "X.XX.XX."]), px, py, s, { X: "#b69cff", W: "#ffffff", B: "#1b1340" }); }

  // ---------- Couper le texte en lignes ----------
  function wrap(x, words, w) {
    const lines = []; let cur = "";
    for (const wd of words) { const t = cur ? cur + " " + wd : wd; if (!cur || x.measureText(t).width <= w) cur = t; else { lines.push(cur); cur = wd; } }
    if (cur) lines.push(cur);
    return lines;
  }
  // Le plus grand texte possible (max → min), sur 1 à « maxLines » lignes équilibrées, dans « avail » (bulle comprise).
  function fitText(text, avail, opt) {
    const o = Object.assign({ max: FS_MAX, min: FS_MIN, lines: 3, weight: "500", family: BUBBLE_FONT.bubble, pad: 60 }, opt || {});
    const x = scratch, words = text.split(/\s+/).filter(Boolean), inner = avail - o.pad;
    const F = (fs) => o.weight + " " + fs + "px " + o.family;
    for (let fs = o.max; fs >= o.min; fs -= 2) {
      x.font = F(fs);
      const longest = Math.max(...words.map((w) => x.measureText(w).width));
      if (longest > inner) continue;
      for (let n = 1; n <= o.lines; n++) {
        const all = wrap(x, words, inner); if (all.length > n) continue;
        let lo = longest, hi = inner, best = all;
        for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2, l = wrap(x, words, mid); if (l.length <= n) { hi = mid; best = l; } else lo = mid; }
        const w = Math.max(...best.map((l) => x.measureText(l).width)), lh = Math.round(fs * 1.22);
        return { l: best, fs, w: Math.ceil(w) + o.pad, h: best.length === 1 ? Math.round(fs * 2.2) : best.length * lh + 30, lh, font: F(fs) };
      }
    }
    x.font = F(o.min);
    let lines = wrap(x, words, inner);
    if (lines.length > o.lines) lines = lines.slice(0, o.lines);
    lines = lines.map((l) => { let t = l; if (x.measureText(t).width <= inner) return t; while (t.length > 1 && x.measureText(t + "…").width > inner) t = t.slice(0, -1); return t + "…"; });
    const last = lines.length - 1, rest = words.join(" ").length > lines.join(" ").length;
    if (rest && !lines[last].endsWith("…")) { let t = lines[last]; while (t.length > 1 && x.measureText(t + "…").width > inner) t = t.slice(0, -1); lines[last] = t + "…"; }
    const lh = Math.round(o.min * 1.22);
    return { l: lines, fs: o.min, w: Math.min(avail, Math.ceil(Math.max(...lines.map((l) => x.measureText(l).width))) + o.pad), h: lines.length === 1 ? Math.round(o.min * 2.2) : lines.length * lh + 30, lh, font: F(o.min) };
  }

  // ---------- Mise en page d'un message ----------
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const inside = (r) => r.x >= 8 && r.y >= 8 && r.x + r.w <= W - 8 && r.y + r.h <= H - 8;
  function settleGif(G, T, ratio) {
    const zone = T ? { x: T.x - 14, y: T.y - 14, w: T.w + 28, h: T.h + 28 } : null;
    const cx = G.x + G.w / 2, cy = G.y + G.h / 2;
    for (const pass of [0, 1]) {
      for (let h = Math.round(G.h); h >= GMIN; h = Math.floor(h * 0.92)) {
        const w = Math.round(h * ratio);
        const r = { x: clamp(Math.round(cx - w / 2), 8, W - 8 - w), y: clamp(Math.round(cy - h / 2), 8, H - 8 - h), w, h };
        if (inside(r) && (!zone || !hit(r, zone))) return r;
        if (!zone) continue;
        const pts = pass === 0 ? [{ x: zone.x + zone.w, y: r.y }, { x: zone.x - w, y: r.y }] : [{ x: r.x, y: zone.y + zone.h }, { x: r.x, y: zone.y - h }];
        const c = pts.map((p) => ({ x: p.x, y: clamp(p.y, 8, H - 8 - h), w, h })).filter((q) => inside(q) && !hit(q, zone));
        if (c.length) { c.sort((a, b) => Math.abs(a.x - r.x) - Math.abs(b.x - r.x)); return c[0]; }
      }
    }
    return null;
  }
  // st : { n, m, s, color, who, gif: {w,h} | null, gm: GIF placé à la main {x, y, h, tx} | null }
  function layout(st) {
    const showIcon = st.who !== "name", showName = st.who !== "icon";
    const g = st.gif && st.gif.w && st.gif.h ? st.gif : null, ratio = g ? g.w / g.h : 1;
    const left = showIcon ? AV + 16 : 0, nameH = showName ? NAME_H : 0;
    const fam = BUBBLE_FONT[st.s === "pixel" ? "pixel" : "bubble"];
    const L = { showIcon, showName, b: null, gif: null, nameH, pixel: st.s === "pixel" };
    if (st.m) {
      const want = g ? Math.round(150 * ratio) : 0;
      let b = g ? fitText(st.m, W - 2 * PAD - left - GAP - want, { family: fam }) : null;
      if (!b || b.fs < 36 || b.l.length > 2) b = fitText(st.m, W - 2 * PAD - left, { family: fam });
      if (showName) { scratch.font = "700 22px " + fam; b.nameW = Math.ceil(scratch.measureText(st.n || "").width) + 24; }
      L.b = b;
    }
    const textW = L.b ? Math.max(L.b.w, L.b.nameW || 0) : 0;
    const blockW = left + textW, blockH = L.b ? nameH + L.b.h : AV;
    let gw0 = 0;
    if (g && !st.gm) { const room = W - 2 * PAD - blockW - (L.b ? GAP : 0); gw0 = Math.max(0, Math.min(room, Math.round(160 * ratio))); }
    const groupW = blockW + (gw0 >= GMIN * ratio && L.b ? GAP + gw0 : 0);
    let bx = st.gm && st.gm.tx !== undefined ? st.gm.tx : Math.round((W - groupW) / 2);
    bx = clamp(bx, PAD, W - PAD - blockW);
    const by = Math.round((H - blockH) / 2);
    L.block = L.b || showIcon ? { x: bx, y: by, w: blockW, h: blockH } : null;
    if (g) {
      let G;
      if (st.gm) { const h = st.gm.h; G = { x: st.gm.x, y: st.gm.y, w: Math.round(h * ratio), h }; }
      else {
        const h = L.b ? Math.min(160, Math.round(Math.max(gw0, 1) / ratio)) : 200, w = Math.round(h * ratio);
        G = { x: bx + blockW + GAP, y: Math.round((H - h) / 2), w, h };
        if (!L.b) { const tot = blockW + GAP + w; bx = Math.round((W - tot) / 2); if (L.block) L.block.x = bx; G.x = bx + blockW + GAP; }
      }
      L.gif = settleGif(G, L.block, ratio);
    }
    // positions finales
    L.tx = bx + left; L.ty = by;                                    // image du texte (prénom + bulle)
    if (L.b) { L.bx = 0; L.by = nameH; L.bw = L.b.w; L.bh = L.b.h; L.iw = textW; L.ih = nameH + L.b.h; }
    if (showIcon) { L.ax = bx; L.ay = L.b ? Math.round(by + nameH + L.b.h / 2 - AV / 2) : (L.gif ? Math.round(L.gif.y + L.gif.h / 2 - AV / 2) : Math.round(H / 2 - AV / 2)); }
    return L;
  }
  // Image « prénom + bulle » : c'est elle que la pastille reçoit (emojis et polices compris).
  function textImage(st, L, sc) {
    const b = L.b, { c, x } = canvas(L.iw, L.ih, sc), fam = BUBBLE_FONT[L.pixel ? "pixel" : "bubble"];
    if (L.showName) { x.font = "700 22px " + fam; x.fillStyle = "#8e8e93"; x.textBaseline = "alphabetic"; x.fillText(st.n || "", 20, NAME_H - 10); }
    const col = st.color || "#0a84ff";
    if (L.pixel) pixrect(x, 0, L.nameH, b.w, b.h, 8); else rr(x, 0, L.nameH, b.w, b.h, b.l.length > 1 ? 30 : Math.min(46, b.h / 2));
    x.fillStyle = col; x.fill();
    x.font = b.font; x.fillStyle = lightText(col) ? "#ffffff" : "#1c1c1e"; x.textBaseline = "middle";
    const top = L.nameH + b.h / 2 - (b.l.length - 1) * b.lh / 2;
    b.l.forEach((s, i) => x.fillText(s, 30, top + i * b.lh + 2));
    return c;
  }
  // Petite bulle pour l'écran de repos (colonne de droite).
  function idleBubble(text, color, sc) {
    const b = fitText(text, 440, { max: 36, min: 32, lines: 2, pad: 52 });
    const h = b.l.length === 1 ? 76 : b.h, { c, x } = canvas(b.w, h, sc);
    rr(x, 0, 0, b.w, h, b.l.length === 1 ? 38 : 26); x.fillStyle = color || "#0a84ff"; x.fill();
    x.font = b.font; x.fillStyle = lightText(color) ? "#ffffff" : "#1c1c1e"; x.textBaseline = "middle";
    const top = h / 2 - (b.l.length - 1) * b.lh / 2; b.l.forEach((s, i) => x.fillText(s, 26, top + i * b.lh + 1));
    return c;
  }
  // Emoji sans fond (pour l'aperçu).
  function emojiImage(ch, sc) {
    const c = document.createElement("canvas"); c.width = c.height = Math.round(48 * sc);
    const x = c.getContext("2d"); x.scale(sc, sc);
    x.font = "38px " + EMOJI_FONT; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(ch, 24, 27);
    return c;
  }
  // Pour la pastille : à gauche l'emoji sur noir, à droite sa transparence en gris (blanc = opaque).
  function emojiPair(ch) {
    const e = emojiImage(ch, 1), d = e.getContext("2d").getImageData(0, 0, 48, 48).data;
    const c = document.createElement("canvas"); c.width = 96; c.height = 48;
    const x = c.getContext("2d"), out = x.createImageData(96, 48);
    for (let y = 0; y < 48; y++) for (let i = 0; i < 48; i++) {
      const s = (y * 48 + i) * 4, a = d[s + 3], l = (y * 96 + i) * 4, r = (y * 96 + 48 + i) * 4;
      out.data[l] = d[s] * a / 255; out.data[l + 1] = d[s + 1] * a / 255; out.data[l + 2] = d[s + 2] * a / 255; out.data[l + 3] = 255;
      out.data[r] = out.data[r + 1] = out.data[r + 2] = a; out.data[r + 3] = 255;
    }
    x.putImageData(out, 0, 0);
    return c;
  }
  // Rappel : « RAPPEL · CHAQUE MARDI À 19:00 » + le texte, en grand.
  const REM_X = 196, REM_W = W - REM_X - 40;
  function reminderImage(label, text, sc) {
    let lfs = 24; scratch.font = "800 " + lfs + "px " + INTER;
    while (scratch.measureText(label).width > REM_W && lfs > 18) { lfs--; scratch.font = "800 " + lfs + "px " + INTER; }
    let f = fitText(text, REM_W, { max: 54, min: 40, lines: 1, weight: "700", family: INTER, pad: 0 });
    scratch.font = f.font;
    if (scratch.measureText(text).width > REM_W) f = fitText(text, REM_W, { max: 50, min: 34, lines: 2, weight: "700", family: INTER, pad: 0 });
    const lh = Math.round(f.fs * 1.18), h = lfs + 14 + f.l.length * lh + 6;
    const { c, x } = canvas(REM_W, h, sc);
    x.font = "800 " + lfs + "px " + INTER; x.fillStyle = "#ffd60a"; x.textBaseline = "top"; x.fillText(label, 0, 0);
    x.font = f.font; x.fillStyle = "#ffffff"; f.l.forEach((s, i) => x.fillText(s, 0, lfs + 14 + i * lh));
    return c;
  }
  // Sondage
  const POLL = { x0: 32, by: 128, bh: 156, gap: 14 };
  function pollBoxW(n) { return (W - 2 * POLL.x0 - POLL.gap * (n - 1)) / n; }
  function pollQuestionImage(q, sc) {
    const f = fitText(q, W - 104 - 32, { max: 40, min: 32, lines: 1, weight: "700", family: INTER, pad: 0 });
    const { c, x } = canvas(W - 104 - 32, 52, sc);
    x.font = f.font; x.fillStyle = "#fff"; x.textBaseline = "middle"; x.fillText(f.l[0], 0, 26);
    return c;
  }
  function pollOptionImage(o, n, sc) {
    const bw = Math.floor(pollBoxW(n)) - 40;
    let fs = 34; scratch.font = "700 " + fs + "px " + INTER; while (scratch.measureText(o).width > bw && fs > 24) { fs -= 2; scratch.font = "700 " + fs + "px " + INTER; }
    const { c, x } = canvas(bw, 44, sc);
    x.font = "700 " + fs + "px " + INTER; x.fillStyle = "#fff"; x.textBaseline = "middle"; x.fillText(o, 0, 22);
    return c;
  }

  // ---------- Petits outils de dessin « comme la pastille » ----------
  function dev(f, text, px, py, col, align) { X.font = DEV[f] + INTER; X.fillStyle = col; X.textBaseline = "alphabetic"; X.textAlign = align || "left"; X.fillText(text, px, py); X.textAlign = "left"; }
  function devW(f, text) { X.font = DEV[f] + INTER; return X.measureText(text).width; }
  function person(n, color, px, py, size) {
    X.beginPath(); X.arc(px + size / 2, py + size / 2, size / 2, 0, Math.PI * 2); X.fillStyle = color || "#636366"; X.fill();
    dev(size >= 40 ? "f22" : "f16", (n || "?")[0].toUpperCase(), px + size / 2, py + size / 2 + (size >= 40 ? 8 : 6), lightText(color) ? "#fff" : "#1c1c1e", "center");
  }
  function ago(t, now) {
    const s = Math.max(0, (now - t) / 1000);
    if (s < 60) return "à l'instant";
    if (s < 3600) return "il y a " + Math.floor(s / 60) + " min";
    const d = new Date(t), n = new Date(now), hm = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    if (s < 6 * 3600) return "il y a " + Math.floor(s / 3600) + " h";
    if (d.toDateString() === n.toDateString()) return "à " + hm;
    const y = new Date(now - 86400000);
    if (d.toDateString() === y.toDateString()) return "hier à " + hm;
    return d.getDate() + " " + MONTHS[d.getMonth()];
  }
  function dateLine(now) { const d = new Date(now); return DAYS[d.getDay()] + " " + d.getDate() + " " + MONTHS_LONG[d.getMonth()]; }

  // ---------- Écran « message » ----------
  function confetti(p, cx, cy, seed) {
    const r = rng(seed * 7 + 1);
    for (let i = 0; i < 70; i++) {
      const ang = -Math.PI / 2 + (r() - 0.5) * Math.PI * 1.3, sp = 380 + r() * 520, col = CONF[Math.floor(r() * 6)], ph = r() * 6.28;
      const x = cx + Math.cos(ang) * sp * p * 0.9, y = cy + Math.sin(ang) * sp * p + 450 * p * p;
      if (y > H + 20) continue;
      X.fillStyle = col; X.fillRect(Math.round(x), Math.round(y), 8, Math.max(2, Math.round(10 * Math.abs(Math.sin(p * 10 + ph)))));
    }
  }
  function rain(p, seed, img) {
    const r = rng(seed * 13 + 5);
    for (let i = 0; i < 12; i++) { const x = r() * (W - 48), sp = 160 + r() * 140, d = r() * 7; X.drawImage(img, Math.round(x), Math.round(((p + d) * sp) % (H + 60) - 56), 48, 48); }
  }
  function hearts(p, seed) {
    const r = rng(seed * 31 + 3);
    for (let i = 0; i < 10; i++) {
      const x0 = 40 + r() * (W - 80), sp = 70 + r() * 60, d = r() * 7, col = r() < 0.5 ? "#ff3b5c" : "#ff7aa2", age = (p + d) % 7;
      grid(X, HEART, x0 + Math.sin(age * 2.4 + i) * 14, H + 10 - age * sp, 4, { X: col });
    }
  }
  // m : { id, a, L, img (canvas ×2), emo (canvas), av (true si l'icône est affichée par-dessus) } ; t en secondes
  function drawMessage(m, t) {
    const p = t % 7, a = m.a, L = m.L, seed = m.id || 1;
    let dx = 0, dy = 0, sc = 1, reveal = W;
    const bx = L.tx + (L.bx || 0), bw = L.bw || 0;
    if (a === "ghost") reveal = bx + (bw + 40) * ease(p / 1.6);
    if (a === "slide") dx = (W - bx) * (1 - ease(p / 0.8));
    if (a === "pop" || a === "confetti") sc = 0.6 + 0.4 * ease(p / 0.45) + Math.sin(Math.min(1, p / 0.6) * Math.PI) * 0.06;
    if (a === "bounce") dy = -(L.ty + 180) * (1 - bounceOut(Math.min(1, p / 1.2)));
    if (a === "shake") dx = Math.sin(p * 42) * 12 * Math.max(0, 1 - p / 0.9) + (p > 3.5 && p < 4.1 ? Math.sin(p * 42) * 6 * (1 - (p - 3.5) / 0.6) : 0);
    const cx = L.b ? bx + bw / 2 : L.gif ? L.gif.x + L.gif.w / 2 : W / 2, cy = L.b ? L.ty + L.by + L.bh / 2 : H / 2;
    if (L.b && m.img) {
      X.save(); X.beginPath(); X.rect(0, 0, reveal, H); X.clip();
      X.translate(cx + dx, cy + dy); X.scale(sc, sc); X.translate(-cx, -cy);
      X.drawImage(m.img, L.tx, L.ty, L.iw, L.ih);
      X.restore();
    }
    const hop = p < 0.5 ? -Math.sin(p / 0.5 * Math.PI) * 14 : 0;
    m.avY = L.showIcon ? Math.round(L.ay + hop) : null;
    if (L.showIcon && !m.av) ghost(X, L.ax, m.avY, 9, Math.floor(t * 6) % 2);
    if (a === "confetti") confetti(p, cx, cy, seed);
    if (a === "rain" && m.emo) rain(p, seed, m.emo);
    if (a === "hearts") hearts(p, seed);
  }

  // ---------- Écran « rappel » ----------
  function bell(cx, cy, t, s) {
    X.save(); X.translate(cx, cy); X.scale(s, s); X.translate(-cx, -cy);
    const ring = Math.max(0, 1 - (t % 3) / 1.4), ang = Math.sin(t * 11) * 0.38 * ring;
    const halo = X.createRadialGradient(cx, cy + 10, 10, cx, cy + 10, 110);
    halo.addColorStop(0, "rgba(255,214,10," + (0.22 + 0.18 * ring) + ")"); halo.addColorStop(1, "rgba(255,214,10,0)");
    X.fillStyle = halo; X.fillRect(cx - 120, cy - 110, 240, 240);
    for (let k = 0; k < 2; k++) {
      const ph = (t * 1.4 + k * 0.5) % 1, al = ring * (1 - ph); if (al <= 0.02) continue;
      X.strokeStyle = "rgba(255,224,102," + al + ")"; X.lineWidth = 5; X.lineCap = "round";
      [-1, 1].forEach((sd) => { X.beginPath(); X.arc(cx, cy, 78 + ph * 30, sd < 0 ? Math.PI * 0.82 : -Math.PI * 0.18, sd < 0 ? Math.PI * 1.18 : Math.PI * 0.18); X.stroke(); });
    }
    X.translate(cx, cy - 62); X.rotate(ang); X.translate(0, 62);
    X.save(); X.translate(0, 30); X.rotate(-ang * 0.9);
    const cg = X.createRadialGradient(-4, 34, 2, 0, 36, 14); cg.addColorStop(0, "#ffe9a0"); cg.addColorStop(1, "#9a6a00");
    X.fillStyle = "#7a5200"; X.fillRect(-3, 0, 6, 30); X.beginPath(); X.arc(0, 38, 12, 0, Math.PI * 2); X.fillStyle = cg; X.fill(); X.restore();
    X.beginPath(); X.moveTo(-40, -30); X.bezierCurveTo(-40, -70, 40, -70, 40, -30); X.bezierCurveTo(42, 0, 46, 22, 68, 40); X.quadraticCurveTo(0, 56, -68, 40); X.bezierCurveTo(-46, 22, -42, 0, -40, -30); X.closePath();
    const g = X.createLinearGradient(-68, 0, 68, 0);
    g.addColorStop(0, "#8a5a00"); g.addColorStop(0.22, "#e0a800"); g.addColorStop(0.38, "#fff0a8"); g.addColorStop(0.55, "#ffcc1a"); g.addColorStop(0.85, "#b27b00"); g.addColorStop(1, "#6e4600");
    X.fillStyle = g; X.fill();
    const sh = X.createLinearGradient(0, -60, 0, 46); sh.addColorStop(0.55, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(80,40,0,.35)"); X.fillStyle = sh; X.fill();
    X.beginPath(); X.ellipse(-16, -22, 7, 26, -0.25, 0, Math.PI * 2); X.fillStyle = "rgba(255,255,255,.55)"; X.fill();
    X.beginPath(); X.ellipse(0, 44, 70, 11, 0, 0, Math.PI * 2);
    const lg = X.createLinearGradient(-70, 0, 70, 0); lg.addColorStop(0, "#7a4e00"); lg.addColorStop(0.4, "#ffd84a"); lg.addColorStop(1, "#6e4600"); X.fillStyle = lg; X.fill();
    X.beginPath(); X.arc(0, -66, 10, Math.PI, 0); X.lineWidth = 7; X.strokeStyle = "#c99200"; X.stroke();
    X.restore();
  }
  // Le cadre jaune apparaît puis disparaît complètement (toutes les 1,6 s).
  function frameAlpha(t) { const s = Math.sin(t * Math.PI / 1.6); return s * s; }
  function drawReminder(r, t) {
    const a = frameAlpha(t);
    X.lineWidth = 6; X.strokeStyle = "rgba(255,214,10," + a + ")"; rr(X, 3, 3, W - 6, H - 6, R_SCREEN - 3); X.stroke();
    bell(104, 168, t, 0.7);
    if (r.img) X.drawImage(r.img, REM_X, Math.round((H - r.ih) / 2), REM_W, r.ih);
  }
  function remLabel(r) {
    const days = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
    if (r.rep === "once") return "RAPPEL · " + r.time;
    if (r.rep === "day") return "RAPPEL · CHAQUE JOUR À " + r.time;
    return ("RAPPEL · CHAQUE " + (r.days || []).map((d) => days[d]).join(", ") + " À " + r.time).toUpperCase();
  }

  // ---------- Écran « sondage » ----------
  function drawPoll(pl, t) {
    const n = pl.opts.length;
    person(pl.by, pl.byColor, 32, 34, 56);
    dev("f22", pl.by + (pl.closed ? " · sondage terminé" : " · sondage"), 104, 52, "#8e8e93");
    if (pl.qimg) X.drawImage(pl.qimg, 104, 64, W - 136, 52);
    const counts = pl.counts, total = counts.reduce((a, b) => a + b, 0), top = Math.max(...counts), bw = pollBoxW(n);
    for (let i = 0; i < n; i++) {
      const x = POLL.x0 + i * (bw + POLL.gap), share = total ? counts[i] / total : 0, win = pl.closed && counts[i] === top && top > 0;
      rr(X, x, POLL.by, bw, POLL.bh, 22); X.fillStyle = "#1c1c1f"; X.fill();
      X.save(); rr(X, x, POLL.by, bw, POLL.bh, 22); X.clip();
      X.fillStyle = win ? "#30d158" : "#3a3a3f"; const fh = POLL.bh * share * ease((t - (pl.t0 || 0)) / 0.6 + 0.0001); X.fillRect(x, POLL.by + POLL.bh - fh, bw, fh); X.restore();
      // texte blanc sur noir, mélangé en « écran » : le noir devient transparent (la pastille fait pareil)
      if (pl.oimg && pl.oimg[i]) { X.globalCompositeOperation = "screen"; X.drawImage(pl.oimg[i], x + 20, POLL.by + 16, Math.floor(bw) - 40, 44); X.globalCompositeOperation = "source-over"; }
      dev("f48", String(counts[i]), x + 20, POLL.by + 124, "#fff");
      const voters = pl.voters.filter((v) => v.opt === i);
      voters.slice(0, Math.floor((bw - 100) / 30)).forEach((v, k) => person(v.n, v.color, x + bw - 42 - k * 30, POLL.by + 98, 24));
      if (win) grid(X, TROPHY, x + bw - 44, POLL.by + 18, 4, { X: "#ffd60a" });
    }
  }

  // ---------- Anniversaire ----------
  function birthdayImage(name, sc) {
    let fs = 72; scratch.font = "800 " + fs + "px " + INTER;
    const line = name + " 🎂";
    while (scratch.measureText(line).width > 700 && fs > 40) { fs -= 2; scratch.font = "800 " + fs + "px " + INTER; }
    const w = Math.min(720, Math.ceil(Math.max(scratch.measureText(line).width, 420))), h = 34 + 12 + Math.round(fs * 1.1);
    const { c, x } = canvas(w, h, sc);
    x.textAlign = "center"; x.textBaseline = "top";
    x.font = "800 26px " + INTER; x.fillStyle = "#ffd60a"; x.fillText("C'EST L'ANNIVERSAIRE DE", w / 2, 0);
    x.font = "800 " + fs + "px " + INTER; x.fillStyle = "#ffffff"; x.fillText(line, w / 2, 46);
    return c;
  }
  function balloons(p, seed) {
    const r = rng(seed * 17 + 9);
    for (let i = 0; i < 9; i++) {
      const x0 = 30 + r() * (W - 60), sp = 50 + r() * 40, d = r() * 7, col = CONF[Math.floor(r() * 6)], age = (p + d) % 7;
      grid(X, BALLOON, x0 + Math.sin(age * 1.6 + i) * 10, H + 20 - age * sp, 6, { X: col, S: "#d0d0d8" });
    }
  }
  function drawBirthday(b, t) {
    const p = t % 7;
    balloons(p, 3);
    if (b.img) { X.globalCompositeOperation = "screen"; X.drawImage(b.img, Math.round((W - b.iw) / 2), Math.round((H - b.ih) / 2), b.iw, b.ih); X.globalCompositeOperation = "source-over"; }
    confetti(p, W / 2, H / 2, 5);
  }
  // Compte à rebours : le titre (image du téléphone) puis « 12 jours ».
  function countdownImage(title, sc) {
    const f = fitText(title, 440, { max: 34, min: 26, lines: 1, weight: "700", family: INTER, pad: 0 });
    scratch.font = f.font; const w = Math.min(440, Math.ceil(scratch.measureText(f.l[0]).width) + 2);
    const { c, x } = canvas(w, 48, sc);
    x.font = f.font; x.fillStyle = "#fff"; x.textBaseline = "middle"; x.fillText(f.l[0], 0, 25);
    return c;
  }
  function daysLabel(days) { return days <= 0 ? "C'est aujourd'hui !" : days === 1 ? "jour" : "jours"; }

  // ---------- Écran de repos ----------
  function wxIcon(icon, px, py, s) { grid(X, WX[icon] || WX.cloud, px, py, s, WXC); }
  function drawIdle(d, t, now) {
    const show = d.idle.show, w = d.weather, d0 = new Date(now);
    const hh = String(d0.getHours()).padStart(2, "0"), mm = String(d0.getMinutes()).padStart(2, "0"), colon = Math.floor(now / 1000) % 2 === 0;
    let x0 = 40;
    if (show !== "msgs") {
      if (show === "clock") {
        const cx = 60, cy = 196;
        dev("f120", hh, cx, cy, "#fff"); const w1 = devW("f120", hh);
        dev("f120", ":", cx + w1, cy, colon ? "#fff" : "#444"); dev("f120", mm, cx + w1 + devW("f120", ":"), cy, "#fff");
        const tw = w1 + devW("f120", ":") + devW("f120", mm);
        dev("f26", dateLine(now), cx + 4, cy + 46, "#8e8e93");
        const wx = cx + tw + 60;
        if (w) {
          wxIcon(w.icon, wx, 92, 7);
          dev("f64", w.temp + "°", wx + 80, 150, "#fff");
          dev("f26", w.city, wx, 200, "#8e8e93"); dev("f26", "min " + w.min + "° · max " + w.max + "°", wx, 238, "#8e8e93");
        } else dev("f26", "Choisis une ville dans les réglages", wx, 160, "#8e8e93");
        return;
      }
      const cx = 36;
      dev("f88", hh, cx, 128, "#fff"); const w1 = devW("f88", hh);
      dev("f88", ":", cx + w1, 128, colon ? "#fff" : "#444"); dev("f88", mm, cx + w1 + devW("f88", ":"), 128, "#fff");
      const dl = dateLine(now); dev(devW("f26", dl) <= 250 ? "f26" : "f22", dl, cx + 2, 170, "#8e8e93");
      if (w) {
        wxIcon(w.icon, cx, 200, 4);
        dev("f36", w.temp + "°", cx + 48, 236, "#fff");
        let city = w.city; while (city.length > 1 && devW("f22", city) > 250 - 112) city = city.slice(0, -1);
        dev("f22", city, cx + 112, 234, "#8e8e93");
      }
      x0 = 330;
      X.fillStyle = "#2a2a2e"; X.fillRect(x0 - 26, 48, 2, H - 96);
    }
    const list = d.msgs || [];
    if (!list.length) { dev("f22", "Pas encore de message", x0, H / 2 + 8, "#8e8e93"); return; }
    const per = d.idle.per, k = Math.floor(t / per) % list.length, p = (t % per) / per, fade = 0.6 / per, single = list.length === 1;
    const m = list[k];
    const slide0 = single ? 0 : (p < fade ? (1 - ease(p / fade)) * 50 : p > 1 - fade ? -ease((p - 1 + fade) / fade) * 50 : 0);
    const slide = slide0;
    X.globalAlpha = single ? 1 : (p < fade ? ease(p / fade) : p > 1 - fade ? 1 - ease((p - 1 + fade) / fade) : 1);
    if (m.kind === "cd") {
      const cx = x0 + slide;
      if (m.img) X.drawImage(m.img, cx, 92, m.iw, m.ih);
      if (m.days <= 0) dev("f26", daysLabel(0), cx, 196, "#ffd60a");
      else { dev("f64", String(m.days), cx, 214, "#fff"); dev("f26", daysLabel(m.days), cx + devW("f64", String(m.days)) + 12, 214, "#8e8e93"); }
      X.globalAlpha = 1;
      if (!single) list.forEach((_, i) => { X.beginPath(); X.arc(x0 + (W - x0) / 2 - 20 + i * 20, H - 36, 5, 0, Math.PI * 2); X.fillStyle = i === k ? "#fff" : "#3a3a3f"; X.fill(); });
      return;
    }
    const img = m.img, bh = img ? m.ih : 76, bw = img ? m.iw : 200;
    const bx = x0 + 76 + slide, by = Math.round(H / 2 - bh / 2) + 14;
    person(m.n, m.color, x0 + slide, by + bh / 2 - 28, 56);
    dev("f22", m.n + (d.idle.times ? " · " + ago(m.t, now) : ""), bx + 16, by - 12, "#8e8e93");
    if (img) X.drawImage(img, bx, by, bw, bh);
    X.globalAlpha = 1;
    if (!single) list.forEach((_, i) => { X.beginPath(); X.arc(x0 + (W - x0) / 2 - 20 + i * 20, H - 36, 5, 0, Math.PI * 2); X.fillStyle = i === k ? "#fff" : "#3a3a3f"; X.fill(); });
  }

  return {
    W, H, AV, GMIN, BUBBLE_FONT, EMOJI_FONT,
    use(ctx) { X = ctx; },
    clear() { X.globalAlpha = 1; X.fillStyle = "#000"; X.fillRect(0, 0, W, H); },
    R_SCREEN, fitText, layout, textImage, idleBubble, emojiImage, emojiPair, reminderImage, remLabel, pollQuestionImage, pollOptionImage,
    birthdayImage, countdownImage, drawMessage, drawReminder, drawPoll, drawIdle, drawBirthday, bell, frameAlpha, ghost: (px, py, s, f) => ghost(X, px, py, s, f), ago, lightText
  };
})();
