<script>
// Démo : un faux serveur dans le navigateur, avec des potes simulés.
(function () {
  const get = (k, d) => { try { const v = localStorage.getItem("pastille-" + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
  const set = (k, v) => { try { localStorage.setItem("pastille-" + k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const STICKERS = window.PASTILLE_STICKERS || [];
  const KEY = "demo-db5";
  const DB = get(KEY, null) || { seq: 1, mseq: 1, groups: {}, avs: {} };
  const MEDIA = {}; // images envoyées pendant la visite (gardées en mémoire)
  const save = () => set(KEY, DB);
  const rid = () => { const a = "abcdefghjkmnpqrstuvwxyz23456789"; let s = ""; for (let i = 0; i < 10; i++) s += a[Math.floor(Math.random() * a.length)]; return s; };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const FRIENDS = { "Léa": "#ff6fb5", Max: "#30d158", Tom: "#ff9f0a", "Inès": "#00c7be" };
  const FRIEND_AV = { Max: "pouce", "Léa": "coeur", Tom: "feu", "Inès": "etoiles" };
  const REPLIES = ["Pas moi, je jure 😇", "J'arrive dans 10 min", "Haha 😂", "Qui ramène les chips ?", "Grave, je suis chaud 🎉", "Ok chef 🙏", "On mange quoi ce soir ? 🍕", "Je rentre tard 👀", "Trop bien ❤️", ""];
  const ANIMS = ["ghost", "slide", "pop", "bounce", "shake", "confetti", "hearts"];
  const sticker = (k) => STICKERS.findIndex((s) => s.k === k);
  const keep = (data) => { if (!data) return null; const id = "m" + DB.mseq++; MEDIA[id] = data; return id; };
  const idle0 = () => ({ show: "all", count: 3, per: 10, times: true, newFor: 60 });

  function people(g) { return Object.keys(g.people).map((n) => ({ n, color: g.people[n].color || null, av: g.people[n].av || null, bday: g.people[n].bday || null, bimg: g.people[n].bimg || null })); }
  const md = (d) => String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const dayNum = (s) => { const [y, m, d] = s.split("-").map(Number); return Math.floor(Date.UTC(y, m - 1, d) / 864e5); };
  const today = () => { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  function cds(g) { g.cds = (g.cds || []).filter((c) => dayNum(c.date) >= today()); return g.cds.slice().sort((a, b) => a.date < b.date ? -1 : 1).map((c) => Object.assign({}, c, { days: dayNum(c.date) - today() })); }
  function add(g, it) {
    const p = g.people[it.n] || {};
    const full = Object.assign({ id: DB.seq++, t: Date.now(), img: null, imgs: null, emo: null, gif: null, gw: null, gh: null, lay: null, av: p.av || null, a: "ghost", s: "bubble", m: "" }, it);
    g.msgs.push(full); if (g.msgs.length > 200) g.msgs.shift(); return full;
  }
  function stickerMsg(n, m, k, a, t) { const i = sticker(k); const it = { n, m, a, s: "bubble", gif: i >= 0 ? "s" + i : null, gw: i >= 0 ? STICKERS[i].w : null, gh: i >= 0 ? STICKERS[i].h : null }; if (t) it.t = t; return it; }
  function nextTime(r, after) {
    const [h, mi] = r.time.split(":").map(Number);
    for (let i = 0; i <= 8; i++) {
      const d = new Date(after); d.setDate(d.getDate() + i); d.setHours(h, mi, 0, 0);
      const wd = (d.getDay() + 6) % 7;
      if (r.rep === "week" && !r.days.includes(wd)) continue;
      if (d.getTime() > after) return d.getTime();
    }
    return null;
  }
  function tick(g, now) { g.rems.forEach((r) => { if (r.next !== null && r.next <= now) { r.active = r.next; r.next = r.rep === "once" ? null : nextTime(r, now); } }); }
  function pollOut(g, p) {
    const counts = p.opts.map((_, i) => Object.values(p.votes).filter((v) => v === i).length);
    return { id: p.id, q: p.q, opts: p.opts, by: p.by, byColor: (g.people[p.by] || {}).color || null, created: p.created, closed: p.closed, qimg: p.qimg, oimg: p.oimg, counts,
      voters: Object.keys(p.votes).map((n) => ({ n, opt: p.votes[n], color: (g.people[n] || {}).color || null })) };
  }
  function currentPoll(g, now) {
    const p = g.polls[g.polls.length - 1]; if (!p) return null;
    if (p.closed === null && p.created + 864e5 < now) p.closed = p.created + 864e5;
    if (p.closed !== null && p.closed + 36e5 < now) return null;
    return pollOut(g, p);
  }
  function info(g) { return { name: g.name, color: g.color, snd: g.snd, night: g.night, who: g.who, city: g.city, idle: g.idle, members: people(g) }; }

  if (!Object.keys(DB.groups).length) {
    const id = rid(), g = { name: "La coloc", color: "#ff6a4d", snd: "retro", night: false, who: "both", city: "Lausanne", idle: idle0(), people: {}, msgs: [], rems: [], polls: [] };
    DB.groups[id] = g;
    Object.keys(FRIENDS).forEach((n) => { const i = sticker(FRIEND_AV[n]); g.people[n] = { color: FRIENDS[n], av: i >= 0 ? "s" + i : null }; });
    add(g, { n: "Tom", m: "Sors les poubelles stp 🙏", a: "shake", s: "pixel", t: Date.now() - 26 * 3600e3 });
    add(g, { n: "Léa", m: "Apéro chez moi ce soir 🍻", a: "confetti", t: Date.now() - 5 * 3600e3 });
    add(g, stickerMsg("Inès", "Bonne nuit la coloc", "dodo", "slide", Date.now() - 3 * 3600e3));
    add(g, stickerMsg("Max", "Qui a fini le chocolat ?", "fantome", "ghost", Date.now() - 20 * 60e3));
    g.people["Inès"].bday = md(new Date()); // c'est l'anniversaire d'Inès dans la démo
    g.cds = [{ id: 900, title: "Vacances 🏖️", date: iso(new Date(Date.now() + 12 * 864e5)), img: null, by: "Léa" }];
    const r = { id: 1, text: "Sortir les poubelles 🗑️", img: null, rep: "week", days: [1], time: "19:00", next: null, active: null, by: "Tom" };
    r.next = nextTime(r, Date.now()); g.rems.push(r);
    save(); set("groups", [{ id, name: g.name }]); set("last", id);
  }

  function reply(gid, author) {
    const g = DB.groups[gid]; if (!g) return;
    const n = pick(Object.keys(FRIENDS).filter((f) => f !== author)), m = pick(REPLIES), a = pick(ANIMS);
    setTimeout(() => {
      if (!m || Math.random() < 0.3) add(g, stickerMsg(n, m, pick(STICKERS).k, a));
      else add(g, { n, m, a, s: Math.random() < 0.25 ? "pixel" : "bubble" });
      save();
    }, 4000 + Math.random() * 4000);
  }
  function friendsVote(gid, pid) {
    Object.keys(FRIENDS).forEach((n, k) => setTimeout(() => {
      const g = DB.groups[gid]; if (!g) return; const p = g.polls.find((x) => x.id === pid); if (!p || p.closed !== null) return;
      p.votes[n] = Math.floor(Math.random() * p.opts.length); save();
    }, 2500 + k * 2200 + Math.random() * 1500));
  }

  window.PASTILLE_MOCK = {
    mediaUrl(gid, id) {
      const s = String(id);
      if (s[0] === "s") { const k = STICKERS[Number(s.slice(1))]; return k ? "data:image/gif;base64," + k.b64 : null; }
      if (s[0] === "a") return DB.avs[s] ? "data:image/gif;base64," + DB.avs[s] : null;
      const d = MEDIA[s]; if (!d) return null;
      return "data:" + (d.slice(0, 4) === "R0lG" ? "image/gif" : "image/png") + ";base64," + d;
    },
    api(method, path, data) {
      return new Promise((resolve, reject) => setTimeout(() => {
        const fail = (st, msg) => { const e = new Error(msg); e.status = st; throw e; };
        try {
          data = data || {};
          if (path === "/api/groups" && method === "POST") {
            const name = String(data.name || "").trim().slice(0, 30); if (!name) fail(400, "Donne un nom au groupe.");
            const id = rid(); DB.groups[id] = { name, color: "#2f7bf6", snd: "retro", night: true, who: "both", city: "", idle: idle0(), people: {}, msgs: [], rems: [], polls: [] }; save();
            return resolve({ id, name });
          }
          // Pastille à plusieurs groupes (démo : réglages gardés sur cet appareil)
          if (path === "/api/pastilles" && method === "POST") { const id = rid(); DB.pastilles = DB.pastilles || {}; DB.pastilles[id] = { owner: data.owner || "", groups: [], mode: "recent", tag: true, main: null }; save(); return resolve({ id }); }
          const pm = path.match(/^\/api\/pastilles\/([a-z0-9]{10})$/);
          if (pm) {
            const P = (DB.pastilles || {})[pm[1]]; if (!P) fail(404, "Pastille introuvable.");
            if (method === "PUT") {
              const TAGC = ["#ff6fb5", "#0a84ff", "#30d158", "#ff9f0a", "#bf5af2", "#00c7be", "#ffd60a", "#ff3b30"];
              if (Array.isArray(data.groups)) {
                const used = new Set(P.groups.map((g) => g.slot));
                P.groups = data.groups.filter((g) => DB.groups[g.id]).slice(0, 9).map((g, i) => {
                  const prev = P.groups.find((x) => x.id === g.id); let slot = prev ? prev.slot : 0;
                  if (!slot) { slot = 1; while (used.has(slot)) slot++; used.add(slot); }
                  return { id: g.id, n: g.n || "", on: g.on !== false, slot, color: TAGC.includes(g.color) ? g.color : (prev && prev.color) || null };
                });
                P.groups.forEach((g, i) => { if (!g.color) g.color = TAGC.find((c) => !P.groups.some((x) => x.color === c)) || TAGC[i % 8]; });
              }
              if (data.mode === "recent" || data.mode === "turn") P.mode = data.mode;
              if (data.tag !== undefined) P.tag = !!data.tag;
              if (data.main !== undefined) P.main = P.groups.some((g) => g.id === data.main) ? data.main : null;
              save();
            }
            return resolve(Object.assign({}, P, { groups: P.groups.map((g) => Object.assign({}, g, { name: DB.groups[g.id] ? DB.groups[g.id].name : null })) }));
          }
          const qs = path.indexOf("?moi=") >= 0 ? decodeURIComponent(path.split("?moi=")[1]) : "";
          path = path.replace(/\?moi=.*$/, "");
          const m = path.match(/^\/api\/groups\/([a-z0-9]{10})(\/[a-z]+)?(?:\/(\d+))?(?:\/([a-z]+))?(?:\?since=(\d+))?$/);
          if (!m) fail(404, "Introuvable");
          const g = DB.groups[m[1]]; if (!g) fail(404, "Groupe introuvable.");
          const sub = m[2] || "", id = m[3] ? Number(m[3]) : null, act = m[4] || "", now = Date.now();
          if (sub === "" && method === "GET") return resolve(info(g));
          if (sub === "/messages" && method === "GET") { const since = Number(m[5] || 0); return resolve(g.msgs.filter((x) => x.id > since).slice(-30).reverse()); }
          if (sub === "/messages" && method === "POST") {
            const n = String(data.n || "").trim().slice(0, 14), t = Array.from(String(data.m || "").trim()).slice(0, 80).join("");
            if (!n || (!t && !data.gif)) fail(400, "Il manque ton prénom, un message ou un GIF.");
            let gif = null, gw = null, gh = null;
            if (data.gif) { gif = keep(data.gif); const bin = atob(data.gif.slice(0, 16)); gw = bin.charCodeAt(6) | (bin.charCodeAt(7) << 8); gh = bin.charCodeAt(8) | (bin.charCodeAt(9) << 8); }
            const it = add(g, { n, m: t, a: data.a, s: data.s, img: keep(data.img), imgs: keep(data.imgs), emo: keep(data.emo), gif, gw, gh, lay: data.lay || null });
            save(); reply(m[1], n); return resolve(it);
          }
          if (sub === "/member" && method === "PUT") {
            const n = String(data.n || "").trim().slice(0, 14); if (!n) fail(400, "Ajoute ton prénom.");
            const other = Object.keys(g.people).find((k) => k !== n && g.people[k].color === data.color);
            if (data.color && other) { const e = new Error("Cette couleur est déjà prise par " + other + "."); e.status = 409; throw e; }
            g.people[n] = Object.assign(g.people[n] || {}, data.color ? { color: data.color } : {});
            if (typeof data.bday === "string") { g.people[n].bday = data.bday || null; g.people[n].bimg = data.bday ? keep(data.bimg) : null; }
            save();
            return resolve({ members: people(g) });
          }
          if (sub === "/avatar" && method === "PUT") {
            const n = String(data.n || "").trim().slice(0, 14); if (!n) fail(400, "Ajoute ton prénom.");
            let av = null; if (data.av) { av = "a" + DB.mseq++; DB.avs[av] = data.av; }
            g.people[n] = Object.assign(g.people[n] || {}, { av }); save();
            return resolve({ n, av });
          }
          if (sub === "/settings" && method === "PUT") {
            ["color", "snd", "who", "city"].forEach((k) => { if (typeof data[k] === "string") g[k] = data[k]; });
            if (typeof data.night === "boolean") g.night = data.night;
            if (data.idle) Object.assign(g.idle, data.idle);
            save(); return resolve(info(g));
          }
          if (sub === "/reminders") {
            tick(g, now);
            const out = () => g.rems.slice().sort((a, b) => (b.active || 0) - (a.active || 0) || (a.next || 0) - (b.next || 0));
            if (method === "GET") return resolve(out());
            if (method === "POST" && id === null) {
              const r = { id: DB.seq++, text: String(data.text || "").slice(0, 60), img: keep(data.img), rep: data.rep, days: data.days || [], time: data.time, next: null, active: null, by: data.n || "" };
              if (!r.text || !r.time) fail(400, "Il manque le texte ou l'heure du rappel.");
              r.next = nextTime(r, now); g.rems.push(r); save(); return resolve(r);
            }
            const r = g.rems.find((x) => x.id === id); if (!r) fail(404, "Rappel introuvable.");
            if (method === "DELETE" || (act === "done" && r.rep === "once" && r.next === null)) g.rems = g.rems.filter((x) => x !== r);
            else if (act === "done") r.active = null;
            else if (act === "test") r.active = now;
            save(); return resolve({ ok: true, reminders: out() });
          }
          if (sub === "/poll") {
            if (method === "GET") return resolve({ poll: currentPoll(g, now) });
            if (method === "POST" && id === null) {
              const opts = (data.opts || []).map((o) => String(o).trim()).filter(Boolean).slice(0, 3);
              if (!data.q || opts.length < 2) fail(400, "Il faut une question et au moins 2 réponses.");
              g.polls.forEach((p) => { if (p.closed === null) p.closed = now; });
              const p = { id: DB.seq++, q: data.q, opts, by: data.n, created: now, closed: null, qimg: keep(data.qimg), oimg: (data.oimg || []).map(keep), votes: {} };
              g.polls.push(p); save(); friendsVote(m[1], p.id); return resolve({ poll: pollOut(g, p) });
            }
            const p = g.polls.find((x) => x.id === id); if (!p) fail(404, "Sondage introuvable.");
            if (act === "close") { if (p.closed === null) p.closed = now; }
            else { if (p.closed !== null) fail(400, "Ce sondage est terminé."); p.votes[data.n] = Number(data.opt); }
            save(); return resolve({ poll: pollOut(g, p) });
          }
          if (sub === "/countdowns") {
            if (method === "GET") return resolve(cds(g));
            if (method === "POST") { if (!data.title || !data.date) fail(400, "Il manque le titre ou la date."); if (dayNum(data.date) < today()) fail(400, "Cette date est déjà passée."); g.cds = (g.cds || []).concat({ id: DB.seq++, title: data.title, date: data.date, img: keep(data.img), by: data.n || "" }); save(); return resolve({ countdowns: cds(g) }); }
            if (method === "DELETE") { g.cds = (g.cds || []).filter((c) => c.id !== id); save(); return resolve({ countdowns: cds(g) }); }
          }
          if (sub === "/latest" && method === "GET") {
            tick(g, now);
            const reminder = g.rems.filter((r) => r.active).sort((a, b) => b.active - a.active)[0] || null;
            const poll = currentPoll(g, now), msgs = g.msgs.slice().reverse(), msg = msgs[0] || null;
            let screen = "idle";
            if (reminder) screen = "reminder";
            else if (poll && (poll.closed === null || !msg || msg.t < poll.closed)) screen = "poll";
            else if (msg && now - msg.t < g.idle.newFor * 60000) screen = "message";
            const bp = people(g).find((p) => p.bday === md(new Date(now)) && p.n !== qs) || null;
            if (screen === "idle" && bp) screen = "birthday";
            return resolve({
              screen, now, msg, reminder, poll,
              msgs: msgs.slice(0, g.idle.count).map((x) => ({ id: x.id, n: x.n, t: x.t, imgs: x.imgs, color: (g.people[x.n] || {}).color || null })),
              weather: g.city ? { city: g.city, temp: 6, icon: "partly", code: 2, min: 2, max: 9 } : null,
              countdowns: cds(g).slice(0, 3), birthday: bp ? { n: bp.n, color: bp.color, img: bp.bimg } : null,
              snd: g.snd, night: g.night, color: g.color, who: g.who, idle: g.idle
            });
          }
          fail(404, "Introuvable");
        } catch (e) { reject(e); }
      }, 120));
    }
  };
})();
</script>
