{
// Pastille : l'app du groupe. Pas de backtick ni de « dollar-accolade » ici :
// ce fichier est collé tel quel dans le serveur.
const MOCK = window.PASTILLE_MOCK || null;
const DEMO = !!MOCK;
const PR = window.PR, PGIF = window.PGIF;
const STICKERS = window.PASTILLE_STICKERS || [];
const BODY = [["Bleu", "#2f7bf6"], ["Corail", "#ff6a4d"], ["Citron", "#8fd63a"], ["Rose", "#ff6fb5"], ["Soleil", "#ffc928"], ["Graphite", "#3a3b3f"]];
const BUBBLES = [["Bleu", "#0a84ff"], ["Indigo", "#5e5ce6"], ["Violet", "#bf5af2"], ["Lavande", "#b4a7ff"], ["Fuchsia", "#ff2d92"], ["Rose", "#ff6fb5"], ["Rouge", "#ff3b30"], ["Corail", "#ff6a4d"], ["Orange", "#ff9f0a"], ["Pêche", "#ffb38a"], ["Soleil", "#ffd60a"], ["Citron", "#a8e10c"], ["Vert", "#30d158"], ["Forêt", "#248a3d"], ["Menthe", "#63e6be"], ["Turquoise", "#00c7be"], ["Ciel", "#64d2ff"], ["Chocolat", "#a2845e"], ["Graphite", "#636366"], ["Blanc", "#f2f2f7"]];
const EMOJIS = ["🍕", "🍻", "😂", "❤️", "🙏", "🎉", "🧀", "👀"];
const ANIMS = [["ghost", "👀", "Dévoilé"], ["slide", "➡️", "Glissé"], ["pop", "💥", "Pop"], ["bounce", "🏀", "Rebond"], ["shake", "📳", "Secousse"], ["confetti", "🎊", "Confettis"], ["rain", "🌧️", "Pluie d'emoji"], ["hearts", "💕", "Cœurs"]];
const DAYS = ["Lu", "Ma", "Me", "Je", "Ve", "Sa", "Di"], DAYN = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const AV = ["#2f7bf6", "#ff6a4d", "#8fd63a", "#ff6fb5", "#ffc928"];
const MAX_GIF = 1024 * 1024, MAX_SOURCE = 40 * 1024 * 1024, AV_SIZE = 72, W = PR.W, H = PR.H;
const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem("pastille-" + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("pastille-" + k, JSON.stringify(v)); } catch (e) {} }
};
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let groups = store.get("groups", []);
let cur = null, info = null, feed = [], lastId = 0, pollTimer = null, ac = null, live = null, liveKey = "", reminders = [];
let draft = { a: "ghost", s: "bubble", gif: null, gm: null, emoji: "" };
let mode = "live"; // ce que montre l'aperçu : « live » = la pastille en ce moment, sinon ce que tu prépares
let tab = "msg", t0 = performance.now(), lastL = null;

function toast(t) { const el = $("toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast.k); toast.k = setTimeout(() => el.classList.remove("on"), 2600); }
function api(method, path, data) {
  if (DEMO) return MOCK.api(method, path, data);
  return fetch(path, { method, headers: data ? { "content-type": "application/json" } : {}, body: data ? JSON.stringify(data) : undefined })
    .then((r) => r.json().catch(() => ({})).then((j) => { if (!r.ok) { const e = new Error(j.error || "Erreur"); e.status = r.status; throw e; } return j; }));
}
function mediaUrl(id) {
  if (id === null || id === undefined) return null;
  return DEMO ? MOCK.mediaUrl(cur, id) : "/api/groups/" + cur + "/media/" + id;
}
const imgs = {};
function image(url) { // image chargée, ou null tant qu'elle arrive
  if (!url) return null;
  let im = imgs[url];
  if (!im) { im = new Image(); im.decoding = "async"; im.src = url; imgs[url] = im; }
  return im.complete && im.naturalWidth ? im : null;
}
function accent() { return getComputedStyle(document.documentElement).getPropertyValue("--c").trim() || "#2f7bf6"; }
function setAccent(c) { document.documentElement.style.setProperty("--c", c); const m = document.querySelector("meta[name=theme-color]"); if (m) m.setAttribute("content", c); }
function setSeg(id, v) { document.querySelectorAll("#" + id + " button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === String(v) ? "true" : "false")); }
function ago(t) { return PR.ago(t, Date.now()); }
function firstEmoji(m) {
  const r = (m || "").match(/\p{Extended_Pictographic}️?(‍\p{Extended_Pictographic}️?)*|\p{Regional_Indicator}{2}/u);
  return r ? r[0] : "";
}
function me() { return $("me").value.trim() || store.get("me", ""); }
function member(n) { return info && info.members ? info.members.find((x) => x.n === n) : null; }
function colorOf(n) { const m = member(n); return m && m.color ? m.color : null; }
function freeColor() { const used = (info && info.members || []).map((x) => x.color); const c = BUBBLES.find((b) => !used.includes(b[1])); return c ? c[1] : BUBBLES[0][1]; }
function myColor() { return colorOf(me()) || freeColor(); }

// ---------- Groupes ----------
function remember(id, name) {
  groups = groups.filter((g) => g.id !== id);
  groups.unshift({ id, name });
  store.set("groups", groups.slice(0, 12));
  store.set("last", id);
}
function renderMine() {
  const box = $("mine"); box.textContent = "";
  if (!groups.length) return;
  const h = document.createElement("h2"); h.textContent = "Mes groupes"; box.appendChild(h);
  const ul = document.createElement("ul"); ul.className = "list";
  groups.forEach((g) => {
    const li = document.createElement("li"); li.tabIndex = 0;
    const av = document.createElement("div"); av.className = "av"; av.style.background = AV[(g.name.charCodeAt(0) || 0) % AV.length]; av.textContent = (g.name[0] || "?").toUpperCase();
    const mid = document.createElement("div"); mid.className = "who"; mid.textContent = g.name;
    const go = document.createElement("div"); go.className = "when"; go.textContent = "Ouvrir ›";
    li.append(av, mid, go);
    const open = () => navigate("/g/" + g.id);
    li.addEventListener("click", open);
    li.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    ul.appendChild(li);
  });
  box.appendChild(ul);
}

// ---------- Ma pastille : plusieurs groupes sur la même pastille ----------
const TAGS = [["Rose", "#ff6fb5"], ["Bleu", "#0a84ff"], ["Vert", "#30d158"], ["Orange", "#ff9f0a"], ["Violet", "#bf5af2"], ["Turquoise", "#00c7be"], ["Soleil", "#ffd60a"], ["Rouge", "#ff3b30"]];
let past = null;
function pastName(id) { const p = past && past.groups.find((g) => g.id === id); const l = groups.find((g) => g.id === id); return (p && p.name) || (l && l.name) || "Groupe"; }
function pastList() { // les groupes de la pastille, puis ceux de l'app pas encore ajoutés (décochés)
  const list = (past ? past.groups : []).map((g) => Object.assign({}, g));
  groups.forEach((g) => { if (!list.some((x) => x.id === g.id)) list.push({ id: g.id, n: me(), on: false, color: null }); });
  return list.slice(0, 9);
}
async function loadPastille() {
  const id = store.get("pastille", null);
  $("pastNew").hidden = !!id; $("pastBox").hidden = !id;
  if (!id) return;
  try { past = await api("GET", "/api/pastilles/" + id); }
  catch (e) { if (e.status === 404) { store.set("pastille", null); past = null; $("pastNew").hidden = false; $("pastBox").hidden = true; } return; }
  renderPastille();
}
function renderPastille() {
  if (!past) return;
  $("pastCode").textContent = store.get("pastille", "");
  const ul = $("pastGroups"); ul.textContent = "";
  const list = pastList();
  if (!list.length) { const li = document.createElement("li"); li.style.display = "block"; li.className = "st"; li.textContent = "Crée ou rejoins un groupe : il apparaîtra ici."; ul.appendChild(li); }
  list.forEach((g) => {
    const name = pastName(g.id), li = document.createElement("li");
    const dot = document.createElement("button"); dot.type = "button"; dot.className = "dot"; dot.style.background = g.color || "#c7c7cc";
    dot.setAttribute("aria-label", "Couleur de " + name);
    dot.addEventListener("click", () => {
      const used = list.filter((x) => x.id !== g.id).map((x) => x.color);
      const k = TAGS.findIndex((t) => t[1] === g.color);
      let next = TAGS[(k + 1) % TAGS.length][1];
      for (let i = 1; i <= TAGS.length; i++) { const c = TAGS[(k + i) % TAGS.length][1]; if (!used.includes(c)) { next = c; break; } }
      g.color = next; savePastille(list);
    });
    const mid = document.createElement("div");
    const nm = document.createElement("div"); nm.className = "nm"; nm.textContent = name;
    const st = document.createElement("div"); st.className = "st"; st.textContent = g.on ? "Affiché sur ta pastille" : "Pas affiché";
    mid.append(nm, st);
    const tog = document.createElement("button"); tog.type = "button"; tog.className = "tog"; tog.setAttribute("role", "switch");
    tog.setAttribute("aria-checked", g.on ? "true" : "false"); tog.setAttribute("aria-label", "Afficher " + name);
    tog.addEventListener("click", () => { g.on = !g.on; savePastille(list); });
    li.append(dot, mid, tog); ul.appendChild(li);
  });
  setSeg("pastMode", past.mode || "recent");
  $("pastModeNote").textContent = past.mode === "turn" ? "Les groupes qui ont du neuf s'affichent à tour de rôle, toutes les 12 secondes." : "Le dernier message arrivé passe devant, quel que soit le groupe.";
  $("pastTag").checked = past.tag !== false;
  const sel = $("pastMain"); sel.textContent = "";
  const on = list.filter((g) => g.on);
  (on.length ? on : list).forEach((g) => { const o = document.createElement("option"); o.value = g.id; o.textContent = pastName(g.id); sel.appendChild(o); });
  sel.value = past.main && on.some((g) => g.id === past.main) ? past.main : (on[0] ? on[0].id : "");
}
async function savePastille(list, patch) {
  const id = store.get("pastille", null); if (!id || !past) return;
  const names = {}; (past.groups || []).forEach((g) => { if (g.name) names[g.id] = g.name; });
  const body = Object.assign({ owner: me(), groups: (list || pastList()).map((g) => ({ id: g.id, n: g.n || me(), on: !!g.on, color: g.color })) }, patch || {});
  try {
    const r = await api("PUT", "/api/pastilles/" + id, body);
    past = Object.assign({}, r, { groups: r.groups.map((g) => Object.assign({}, g, { name: names[g.id] || null })) });
    renderPastille();
  } catch (e) { toast("Pas de connexion pour l'instant."); }
}
$("pastCreate").addEventListener("click", async () => {
  try {
    const r = await api("POST", "/api/pastilles", { owner: me() });
    store.set("pastille", r.id);
    past = { owner: me(), groups: [], mode: "recent", tag: true, main: null };
    $("pastNew").hidden = true; $("pastBox").hidden = false;
    await savePastille(groups.slice(0, 9).map((g) => ({ id: g.id, n: me(), on: true, color: null })));
  } catch (e) { toast("Pas de connexion pour l'instant."); }
});
document.querySelectorAll("#pastMode button").forEach((b) => b.addEventListener("click", () => savePastille(null, { mode: b.dataset.v })));
$("pastTag").addEventListener("change", () => savePastille(null, { tag: $("pastTag").checked }));
$("pastMain").addEventListener("change", () => savePastille(null, { main: $("pastMain").value }));


// ---------- Notifications sur ce téléphone ----------
function b64uBytes(s) { const t = s.replace(/-/g, "+").replace(/_/g, "/"); return b64bytes(t + "===".slice((t.length + 3) % 4)); }
function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
function standaloneApp() { return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; }
function notifOn() { return !!store.get("notif", {})[cur] && "Notification" in window && Notification.permission === "granted"; }
function renderNotif() {
  const btn = $("notifBtn"), txt = $("notifText");
  btn.hidden = false; btn.disabled = false;
  if (DEMO) { txt.textContent = "Les notifications marchent dans la vraie app, pas dans la démo."; btn.hidden = true; return; }
  if (isIOS() && !standaloneApp()) { txt.textContent = "Sur iPhone, installe d'abord l'app : bouton Partager de Safari, puis « Sur l'écran d'accueil ». Ouvre-la ensuite depuis son icône pour activer les notifications."; btn.hidden = true; return; }
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) { txt.textContent = "Ce navigateur ne sait pas recevoir de notifications. Sur iPhone, il faut iOS 16.4 ou plus."; btn.hidden = true; return; }
  if (Notification.permission === "denied") { txt.textContent = "Les notifications sont bloquées pour Pastille. Réactive-les dans les réglages du téléphone (Réglages > Notifications > Pastille)."; btn.hidden = true; return; }
  if (notifOn()) { txt.textContent = "Activées sur ce téléphone : tu reçois les messages, les sondages et les rappels du groupe (pas tes propres messages)."; btn.textContent = "Couper les notifications"; btn.classList.add("ghost"); }
  else { txt.textContent = "Reçois les messages, sondages et rappels du groupe sur ce téléphone."; btn.textContent = "Activer les notifications"; btn.classList.remove("ghost"); }
}
async function enableNotif() {
  if (!me()) { toast("Ajoute d'abord ton prénom."); return; }
  const perm = await Notification.requestPermission();
  if (perm !== "granted") { renderNotif(); toast("Notifications refusées."); return; }
  const reg = await navigator.serviceWorker.ready;
  const key = await api("GET", "/api/push/key");
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uBytes(key.key) });
  await api("PUT", "/api/groups/" + cur + "/push", { n: me(), sub: sub.toJSON() });
  const on = store.get("notif", {}); on[cur] = true; store.set("notif", on);
  toast("Notifications activées.");
}
async function disableNotif() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) await api("DELETE", "/api/groups/" + cur + "/push", { endpoint: sub.endpoint });
  const on = store.get("notif", {}); delete on[cur]; store.set("notif", on);
  toast("Notifications coupées pour ce groupe.");
}
$("notifBtn").addEventListener("click", async () => {
  const btn = $("notifBtn"); btn.disabled = true;
  try { if (notifOn()) await disableNotif(); else await enableNotif(); }
  catch (e) { toast("Impossible d'activer les notifications pour l'instant."); }
  btn.disabled = false; renderNotif();
});

function navigate(path) {
  if (DEMO) {
    const m = path.match(/\/g\/([a-z0-9]{10})$/); const h = m ? "#g-" + m[1] : "#accueil";
    if (location.hash === h) route(); else location.hash = h;
    return;
  }
  history.pushState(null, "", path); route();
}
function groupInUrl() {
  const m = DEMO ? location.hash.match(/^#g-([a-z0-9]{10})$/) : location.pathname.match(/^\/g\/([a-z0-9]{10})$/);
  return m ? m[1] : null;
}
function route() { const id = groupInUrl(); if (id) openGroup(id); else showHome(); }
function showHome() {
  stopPoll(); cur = null; setAccent("#2f7bf6");
  $("group").hidden = true; $("home").hidden = false;
  renderMine(); loadPastille(); document.title = DEMO ? "Pastille, démo" : "Pastille";
  const n = store.get("me", ""); if (n && !$("cme").value) $("cme").value = n;
}
let opening = null;
async function openGroup(id) {
  if (cur === id && (info || opening === id)) return;
  opening = id;
  $("home").hidden = true; $("group").hidden = false;
  cur = id; feed = []; lastId = 0; live = null; liveKey = ""; $("feed").textContent = "";
  $("gtitle").textContent = "…"; $("gcode").textContent = id;
  $("me").value = store.get("me", "");
  try { info = await api("GET", "/api/groups/" + id); }
  catch (e) {
    opening = null;
    if (e.status === 404) { groups = groups.filter((g) => g.id !== id); store.set("groups", groups); toast("Ce groupe n'existe pas."); navigate("/"); }
    else toast("Pas de connexion pour l'instant.");
    return;
  }
  opening = null;
  if (cur !== id) return;
  remember(id, info.name);
  $("gtitle").textContent = info.name; document.title = info.name + " · Pastille";
  applySettings();
  renderNotif();
  setMode("live");
  await refresh(true);
  await fetchLive();
  startPoll();
  // Première visite dans ce groupe : on choisit sa couleur.
  if (!colorOf(me())) openColors(true);
}
function applySettings() {
  setAccent(info.color);
  document.querySelectorAll("#swatches .sw").forEach((b) => b.setAttribute("aria-pressed", b.dataset.c === info.color ? "true" : "false"));
  setSeg("snd", info.snd); $("night").checked = !!info.night;
  setSeg("who", info.who || "both");
  if (document.activeElement !== $("city")) $("city").value = info.city || "";
  const i = info.idle || {};
  setSeg("idleShow", i.show || "all"); setSeg("idleCount", i.count || 3); setSeg("idlePer", i.per || 10); setSeg("idleTimes", i.times === false ? "0" : "1"); setSeg("newFor", i.newFor || 60);
  $("myDot").style.background = myColor();
  showBirthday();
}
async function saveSettings(patch) {
  if (!cur) return;
  try { info = Object.assign(info, await api("PUT", "/api/groups/" + cur + "/settings", patch)); applySettings(); fetchLive(); }
  catch (e) { toast("Réglage non enregistré, réessaie."); }
}

// ---------- Ce qui est sur la pastille ----------
async function fetchLive() {
  if (!cur) return;
  const id = cur;
  try { const l = await api("GET", "/api/groups/" + id + "/latest?moi=" + encodeURIComponent(me())); if (cur !== id) return; live = l; } catch (e) { return; }
  showBirthday();
  const key = live.screen + ":" + (live.screen === "message" && live.msg ? live.msg.id : live.screen === "reminder" ? live.reminder.id + ":" + live.reminder.active : live.screen === "poll" ? live.poll.id : live.screen === "birthday" ? live.birthday.n : "");
  if (key !== liveKey) {
    const was = liveKey; liveKey = key;
    if (mode === "live") t0 = performance.now();
    if (live.screen === "reminder" && was) reminderChime();
  }
  if (tab === "poll") renderPollNow();
  if (tab === "rem") loadReminders();
}
async function refresh(first) {
  if (!cur) return;
  const id = cur;
  let items;
  try { items = await api("GET", "/api/groups/" + id + "/messages?since=" + lastId); } catch (e) { return; }
  if (cur !== id || !items.length) { if (first) renderFeed(); return; }
  const fresh = items.filter((x) => x.id > lastId);
  lastId = Math.max(lastId, ...items.map((x) => x.id));
  feed = fresh.concat(feed).slice(0, 40);
  renderFeed();
  if (!first && feed[0].n !== me()) chimeIfAllowed();
}
function startPoll() { stopPoll(); pollTimer = setInterval(() => { if (!document.hidden) { refresh(false); fetchLive(); } }, DEMO ? 2500 : 6000); }
function stopPoll() { if (pollTimer) clearInterval(pollTimer); pollTimer = null; }
document.addEventListener("visibilitychange", () => { if (!document.hidden && cur) { refresh(false); fetchLive(); } });

function renderFeed() {
  const ul = $("feed"); ul.textContent = "";
  if (!feed.length) { const li = document.createElement("li"); li.className = "empty"; li.style.display = "block"; li.textContent = "Aucun message pour l'instant. Écris le premier !"; ul.appendChild(li); return; }
  feed.forEach((it) => {
    const li = document.createElement("li"); li.tabIndex = 0;
    const av = document.createElement("div"); av.className = "av"; av.style.background = colorOf(it.n) || AV[(it.n.charCodeAt(0) || 0) % AV.length]; av.textContent = (it.n[0] || "?").toUpperCase();
    const avu = it.av != null ? mediaUrl(it.av) : null;
    if (avu) { av.textContent = ""; av.classList.add("pic"); const im = document.createElement("img"); im.alt = ""; im.src = avu; av.append(im); }
    const mid = document.createElement("div");
    const w = document.createElement("div"); w.className = "who"; w.textContent = it.n;
    mid.append(w);
    if (it.m) { const m = document.createElement("div"); m.className = "msg"; m.textContent = it.m; mid.append(m); }
    if (it.gif != null && mediaUrl(it.gif)) { const g = document.createElement("img"); g.className = "thumb"; g.alt = "GIF"; g.loading = "lazy"; g.src = mediaUrl(it.gif); mid.append(g); }
    const when = document.createElement("div"); when.className = "when"; when.textContent = ago(it.t);
    li.append(av, mid, when);
    const go = () => { live = Object.assign({}, live || {}, { screen: "message", msg: it }); liveKey = "message:" + it.id; setMode("live"); t0 = performance.now(); window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" }); };
    li.addEventListener("click", go);
    li.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    ul.appendChild(li);
  });
}

// ---------- Sons ----------
function tones(list, wave, vol) {
  try {
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    ac = ac || new A(); if (ac.state === "suspended") ac.resume();
    const t = ac.currentTime;
    list.forEach(([f, o, d]) => {
      const os = ac.createOscillator(), g = ac.createGain();
      os.type = wave; os.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + o); g.gain.exponentialRampToValueAtTime(vol, t + o + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + o + d);
      os.connect(g); g.connect(ac.destination); os.start(t + o); os.stop(t + o + d + 0.05);
    });
  } catch (e) {}
}
function chime(kind) {
  if (kind === "retro") tones([[988, 0, 0.08], [1319, 0.09, 0.08]], "square", 0.06);
  if (kind === "soft") tones([[880, 0, 0.45], [1175, 0.13, 0.45]], "sine", 0.22);
  if (kind === "ghost") tones([[659, 0, 0.07], [784, 0.08, 0.07], [1047, 0.16, 0.07], [784, 0.26, 0.07], [1319, 0.34, 0.07]], "square", 0.05);
}
// Petite mélodie du rappel, jouée une seule fois quand il apparaît.
function reminderChime() { if (!quiet()) tones([[1319, 0, 0.35], [1047, 0.18, 0.35], [1568, 0.36, 0.6]], "sine", 0.2); }
function quiet() { const h = new Date().getHours(); return info && info.night && (h >= 22 || h < 7); }
function chimeIfAllowed() { if (info && info.snd !== "off" && !quiet()) chime(info.snd); }

// ---------- L'aperçu (même dessin que la pastille) ----------
const cv = $("scr"), X = cv.getContext("2d"); X.scale(2, 2); PR.use(X);
const cache = new Map();
function cached(key, make) { if (cache.has(key)) return cache.get(key); const v = make(); cache.set(key, v); if (cache.size > 60) cache.delete(cache.keys().next().value); return v; }
if (document.fonts) document.fonts.addEventListener("loadingdone", () => cache.clear());

function setMode(m) {
  mode = m;
  const labels = { live: "<b>Sur ta pastille</b> en ce moment", msg: "<b>Aperçu</b> de ton message", poll: "<b>Aperçu</b> de ton sondage", rem: "<b>Aperçu</b> de ton rappel" };
  $("pvLabel").innerHTML = labels[m];
  $("pvLive").hidden = m === "live";
  t0 = performance.now();
}
$("pvLive").addEventListener("click", () => setMode("live"));

function myAvatar() { const v = store.get("avatar", null); return v && v.b64 ? v : null; }
function myAvatarUrl() { const v = myAvatar(); return v ? "data:image/gif;base64," + v.b64 : null; }
function draftState() {
  const g = draft.gif;
  return { n: me() || "Toi", m: $("msg").value.trim(), s: draft.s, color: myColor(), who: info ? info.who : "both", gif: g ? { w: g.w, h: g.h } : null, gm: draft.gm };
}
function rainEmoji(m) { return firstEmoji($("rainEmo").value) || firstEmoji(m) || "🎉"; }

let gifShown = "", avShown = "";
function overlay(gifUrl, rect, editable, avUrl, ax, ay) {
  const box = $("gbox"), gi = $("scrGif"), av = $("scrAv");
  if (gifUrl && rect) {
    if (gifShown !== gifUrl) { gi.src = gifUrl; gifShown = gifUrl; }
    box.style.left = rect.x / W * 100 + "%"; box.style.top = rect.y / H * 100 + "%";
    box.style.width = rect.w / W * 100 + "%"; box.style.height = rect.h / H * 100 + "%";
    gi.style.borderRadius = Math.round(18 * $("screen").clientWidth / W) + "px";
    box.classList.toggle("edit", !!editable); box.hidden = false;
  } else box.hidden = true;
  if (avUrl && ax !== null && ax !== undefined) {
    if (avShown !== avUrl) { av.src = avUrl; avShown = avUrl; }
    av.style.left = ax / W * 100 + "%"; av.style.top = ay / H * 100 + "%"; av.style.width = AV_SIZE / W * 100 + "%"; av.style.height = AV_SIZE / H * 100 + "%";
    av.hidden = false;
  } else av.hidden = true;
}

// L'emoji reçu (couleur + transparence côte à côte) redevient un emoji sans fond.
function emojiFromPair(url) {
  const c = document.createElement("canvas"); c.width = c.height = 48;
  const im = new Image();
  im.onload = () => {
    const t = document.createElement("canvas"); t.width = 96; t.height = 48; const tx = t.getContext("2d"); tx.drawImage(im, 0, 0);
    const d = tx.getImageData(0, 0, 96, 48).data, x = c.getContext("2d"), out = x.createImageData(48, 48);
    for (let y = 0; y < 48; y++) for (let i = 0; i < 48; i++) {
      const l = (y * 96 + i) * 4, a = d[(y * 96 + 48 + i) * 4], o = (y * 48 + i) * 4;
      out.data[o] = a ? Math.min(255, d[l] * 255 / a) : 0; out.data[o + 1] = a ? Math.min(255, d[l + 1] * 255 / a) : 0; out.data[o + 2] = a ? Math.min(255, d[l + 2] * 255 / a) : 0; out.data[o + 3] = a;
    }
    x.putImageData(out, 0, 0);
  };
  im.src = url;
  return c;
}

// Un message déjà envoyé : on utilise l'image et la mise en page reçues, sinon on le redessine ici.
function messageScene(it) {
  const lay = it.lay, im = it.img != null ? image(mediaUrl(it.img)) : null;
  if (lay && im) {
    const L = { tx: lay.tx, ty: lay.ty, bx: lay.bx || 0, by: lay.by || 0, bw: lay.bw || im.naturalWidth, bh: lay.bh || im.naturalHeight, iw: im.naturalWidth, ih: im.naturalHeight, b: !!it.m, showIcon: lay.ax !== undefined, ax: lay.ax, ay: lay.ay };
    if (lay.gx !== undefined && it.gw) L.gif = { x: lay.gx, y: lay.gy, w: it.gw, h: it.gh };
    return { L, img: im };
  }
  const st = { n: it.n, m: it.m || "", s: it.s, color: colorOf(it.n) || "#0a84ff", who: info ? info.who : "both", gif: it.gif != null && it.gw ? { w: it.gw, h: it.gh } : null, gm: null };
  const L = PR.layout(st);
  const img = L.b ? cached("t|" + JSON.stringify(st), () => PR.textImage(st, L, 2)) : null;
  return { L, img };
}

function draw(now) {
  let t = (now - t0) / 1000; if (reduce) t = 2.5;
  PR.clear();
  let gifUrl = null, rect = null, edit = false, avUrl = null, ax = null, ay = null;
  if (mode === "msg") {
    const st = draftState(), L = PR.layout(st);
    lastL = L;
    const img = L.b ? cached("t|" + JSON.stringify(st), () => PR.textImage(st, L, 2)) : null;
    const emo = draft.a === "rain" ? cached("e|" + rainEmoji(st.m), () => PR.emojiImage(rainEmoji(st.m), 2)) : null;
    const m = { id: 1, a: draft.a, L, img, emo, av: !!myAvatar() };
    PR.drawMessage(m, t);
    if (draft.gif && L.gif) { gifUrl = draft.gif.url; rect = L.gif; edit = true; }
    if (L.showIcon) { avUrl = myAvatarUrl(); ax = L.ax; ay = m.avY; }
    const hint = draft.gif && !L.gif ? "Plus de place pour le GIF : le texte passe en premier. Raccourcis le message pour le voir revenir." :
      draft.gif ? "Fais glisser le GIF pour le déplacer, tire le rond pour changer sa taille." : L.b ? "Texte : " + L.b.fs + " px sur " + L.b.l.length + " ligne" + (L.b.l.length > 1 ? "s" : "") : "";
    if ($("pvHint").textContent !== hint) $("pvHint").textContent = hint;
  } else {
    lastL = null;
    if ($("pvHint").textContent) $("pvHint").textContent = "";
    if (mode === "poll") PR.drawPoll(pollDraft(), t);
    else if (mode === "rem") { const r = remDraft(); PR.drawReminder({ img: r.img, ih: r.img.height / 2 }, t); }
    else if (live) {
      const s = live.screen;
      if (s === "message" && live.msg) {
        const it = live.msg, sc = messageScene(it);
        const emo = it.a === "rain" ? cached("e|" + (it.emo != null ? "m" + it.emo : firstEmoji(it.m) || "🎉"), () => it.emo != null ? emojiFromPair(mediaUrl(it.emo)) : PR.emojiImage(firstEmoji(it.m) || "🎉", 2)) : null;
        const avu = it.av != null ? mediaUrl(it.av) : null;
        const m = { id: it.id, a: it.a, L: sc.L, img: sc.img, emo, av: !!avu };
        PR.drawMessage(m, t);
        if (it.gif != null && sc.L.gif) { gifUrl = mediaUrl(it.gif); rect = sc.L.gif; }
        if (sc.L.showIcon) { avUrl = avu; ax = sc.L.ax; ay = m.avY; }
      } else if (s === "reminder" && live.reminder) {
        const r = live.reminder, im = r.img != null ? image(mediaUrl(r.img)) : null;
        const img = im || cached("r|" + r.text + r.time + r.rep, () => PR.reminderImage(PR.remLabel(r), r.text, 2));
        PR.drawReminder({ img, ih: im ? im.naturalHeight : img.height / 2 }, t);
      } else if (s === "poll" && live.poll) PR.drawPoll(pollLive(live.poll), t);
      else if (s === "birthday" && live.birthday) {
        const b = live.birthday, im = b.img != null ? image(mediaUrl(b.img)) : null;
        const img = im || cached("b|" + b.n, () => PR.birthdayImage(b.n, 2));
        PR.drawBirthday({ img, iw: im ? im.naturalWidth : img.width / 2, ih: im ? im.naturalHeight : img.height / 2 }, t);
      } else drawIdleLive(t);
    }
  }
  overlay(gifUrl, rect, edit, avUrl, ax, ay);
  if (!reduce) requestAnimationFrame(draw);
}
function pollLive(p) {
  const qimg = p.qimg != null ? image(mediaUrl(p.qimg)) : null;
  return {
    by: p.by, byColor: colorOf(p.by), closed: p.closed, counts: p.counts, voters: p.voters, opts: p.opts,
    qimg: qimg || cached("q|" + p.q, () => PR.pollQuestionImage(p.q, 2)),
    oimg: p.opts.map((o, i) => (p.oimg && p.oimg[i] != null ? image(mediaUrl(p.oimg[i])) : null) || cached("o|" + o + p.opts.length, () => PR.pollOptionImage(o, p.opts.length, 2)))
  };
}
function drawIdleLive(t) {
  const list = (live.msgs || []).map((m) => {
    const im = m.imgs != null ? image(mediaUrl(m.imgs)) : null;
    if (im) return { n: m.n, t: m.t, color: m.color, img: im, iw: im.naturalWidth, ih: im.naturalHeight };
    const f = feed.find((x) => x.id === m.id), text = f ? f.m || "GIF" : "…";
    const c = cached("i|" + text + (m.color || ""), () => PR.idleBubble(text, m.color || "#0a84ff", 2));
    return { n: m.n, t: m.t, color: m.color, img: c, iw: c.width / 2, ih: c.height / 2 };
  });
  (live.countdowns || []).forEach((c) => {
    const im = c.img != null ? image(mediaUrl(c.img)) : null, cv2 = im || cached("c|" + c.title, () => PR.countdownImage(c.title, 2));
    list.push({ kind: "cd", days: c.days, img: cv2, iw: im ? im.naturalWidth : cv2.width / 2, ih: im ? im.naturalHeight : cv2.height / 2 });
  });
  PR.drawIdle({ idle: live.idle || info.idle, weather: live.weather, msgs: list }, t, Date.now());
}
requestAnimationFrame(draw);
if (reduce && document.fonts) { document.fonts.ready.then(() => draw(performance.now())); setInterval(() => draw(performance.now()), 1000); }

// Déplacer et redimensionner le GIF dans l'aperçu.
(function () {
  let drag = null;
  const pos = (e) => { const r = $("screen").getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; };
  const clamp = (v, a, b) => Math.min(Math.max(v, a), Math.max(a, b));
  $("gbox").addEventListener("pointerdown", (e) => {
    if (mode !== "msg" || !lastL || !lastL.gif) return;
    e.preventDefault();
    drag = { kind: e.target.id === "hdl" ? "size" : "move", p: pos(e), g: Object.assign({}, lastL.gif), tx: lastL.block ? lastL.block.x : undefined };
    $("gbox").setPointerCapture(e.pointerId);
  });
  $("gbox").addEventListener("pointermove", (e) => {
    if (!drag) return;
    const p = pos(e), dx = p.x - drag.p.x, dy = p.y - drag.p.y, g = drag.g;
    if (drag.kind === "move") draft.gm = { x: g.x + dx, y: g.y + dy, h: g.h, tx: drag.tx };
    else { const h = clamp(Math.round(g.h + Math.max(dx / (g.w / g.h), dy)), PR.GMIN, 290); draft.gm = { x: g.x + g.w / 2 - h * g.w / g.h / 2, y: g.y + g.h / 2 - h / 2, h, tx: drag.tx }; }
    $("gifAutoRow").hidden = false;
  });
  const up = () => { drag = null; };
  $("gbox").addEventListener("pointerup", up); $("gbox").addEventListener("pointercancel", up);
})();
$("gifAuto").addEventListener("click", () => { draft.gm = null; $("gifAutoRow").hidden = true; });

// ---------- Onglets ----------
function showTab(name) {
  tab = name;
  ["msg", "poll", "rem"].forEach((k) => { $("t-" + k).setAttribute("aria-selected", k === name ? "true" : "false"); $("p-" + k).hidden = k !== name; });
  if (name === "poll") renderPollNow();
  if (name === "rem") loadReminders();
}
["msg", "poll", "rem"].forEach((k) => $("t-" + k).addEventListener("click", () => showTab(k)));
// Toucher un formulaire montre son aperçu.
$("p-msg").addEventListener("input", () => setMode("msg"));
$("p-msg").addEventListener("click", (e) => { if (e.target.closest("button,input") && mode !== "msg") setMode("msg"); });
["pq", "po0", "po1", "po2"].forEach((id) => $(id).addEventListener("input", () => setMode("poll")));
$("rText").addEventListener("input", () => setMode("rem"));

// ---------- Couleur de chacun ----------
let colorPick = null;
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
$("bdD").innerHTML = '<option value="">Jour</option>' + Array.from({ length: 31 }, (_, i) => '<option value="' + String(i + 1).padStart(2, "0") + '">' + (i + 1) + "</option>").join("");
$("bdM").innerHTML = '<option value="">Mois</option>' + MONTHS.map((m, i) => '<option value="' + String(i + 1).padStart(2, "0") + '">' + m + "</option>").join("");
function openColors(first) {
  $("cName").value = me();
  const mine = member(me()), bd = mine && mine.bday ? mine.bday.split("-") : ["", ""];
  $("bdM").value = bd[0]; $("bdD").value = bd[1];
  const taken = {}; (info.members || []).forEach((m) => { if (m.color && m.n !== me()) taken[m.color] = m.n; });
  colorPick = colorOf(me()) || freeColor();
  $("cSw").innerHTML = BUBBLES.map((c) => {
    const who = taken[c[1]];
    return '<button type="button" class="sw" data-c="' + c[1] + '" style="background:' + c[1] + ';color:' + (PR.lightText(c[1]) ? "#fff" : "#1c1c1e") + '" aria-label="' + c[0] + (who ? ", prise par " + who.replace(/"/g, "") : "") + '" aria-pressed="' + (c[1] === colorPick) + '"' + (who ? " disabled" : "") + ">" + (who ? who[0].toUpperCase() : "") + "</button>";
  }).join("");
  document.querySelectorAll("#cSw .sw:not(:disabled)").forEach((b) => b.addEventListener("click", () => { colorPick = b.dataset.c; document.querySelectorAll("#cSw .sw").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false")); }));
  $("colErr").textContent = "";
  $("colCancel").textContent = first ? "Plus tard" : "Annuler";
  $("colorSheet").hidden = false;
  ($("cName").value ? $("colOk") : $("cName")).focus();
}
function closeColors() { $("colorSheet").hidden = true; }
$("myColor").addEventListener("click", () => openColors(false));
$("colCancel").addEventListener("click", closeColors);
$("colorSheet").addEventListener("keydown", (e) => { if (e.key === "Escape") closeColors(); });
$("colOk").addEventListener("click", async () => {
  const n = $("cName").value.trim();
  if (!n) { $("colErr").textContent = "Ajoute ton prénom."; $("cName").focus(); return; }
  const d = $("bdD").value, mo = $("bdM").value;
  if ((d && !mo) || (!d && mo)) { $("colErr").textContent = "Choisis le jour et le mois de ton anniversaire, ou aucun des deux."; return; }
  const body = { n, color: colorPick, bday: d && mo ? mo + "-" + d : "" };
  if (body.bday) {
    if (document.fonts) { try { await document.fonts.load("800 72px Inter"); await document.fonts.load("800 26px Inter"); } catch (e) {} }
    body.bimg = PR.birthdayImage(n, 1).toDataURL("image/png").split(",")[1];
  }
  try {
    const r = await api("PUT", "/api/groups/" + cur + "/member", body);
    info.members = r.members; store.set("me", n); $("me").value = n;
    applySettings(); renderFeed(); closeColors(); cache.clear();
  } catch (e) { $("colErr").textContent = e.message; if (e.status === 409) { info = await api("GET", "/api/groups/" + cur); openColors(false); $("colErr").textContent = e.message; } }
});

// ---------- Anniversaires ----------
function todayMD() { const d = new Date(); return String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
function showBirthday() {
  const who = (info && info.members || []).filter((m) => m.bday === todayMD() && m.n !== me());
  $("bdayBox").hidden = !who.length;
  if (who.length) { $("bdayTitle").textContent = "C'est l'anniversaire de " + who.map((m) => m.n).join(" et ") + " aujourd'hui !"; $("bdayGo").dataset.n = who[0].n; }
}
$("bdayGo").addEventListener("click", () => {
  const n = $("bdayGo").dataset.n || "";
  showTab("msg"); $("msg").value = "Joyeux anniversaire " + n + " ! 🎂🎉"; $("msg").dispatchEvent(new Event("input", { bubbles: true }));
  setSeg("anim", "confetti"); draft.a = "confetti"; $("rainBox").hidden = true;
  setMode("msg"); $("msg").focus();
});

// ---------- Comptes à rebours ----------
async function loadCountdowns() {
  if (!cur) return;
  try { renderCountdowns(await api("GET", "/api/groups/" + cur + "/countdowns")); } catch (e) {}
}
function renderCountdowns(list) {
  const ul = $("cdList"); ul.textContent = "";
  if (!list.length) { const li = document.createElement("li"); li.className = "note"; li.textContent = "Aucun compte à rebours."; ul.append(li); return; }
  list.forEach((c) => {
    const li = document.createElement("li");
    const tx = document.createElement("div"); tx.className = "t";
    const b = document.createElement("b"); b.textContent = c.title;
    const s = document.createElement("span"); s.textContent = (c.days <= 0 ? "aujourd'hui" : "dans " + c.days + " jour" + (c.days > 1 ? "s" : "")) + " · " + new Date(c.date + "T12:00:00").toLocaleDateString("fr-CH", { day: "numeric", month: "long", year: "numeric" });
    tx.append(b, s);
    const del = document.createElement("button"); del.type = "button"; del.className = "mini"; del.textContent = "Supprimer"; del.setAttribute("aria-label", "Supprimer " + c.title);
    del.addEventListener("click", async () => { try { const r = await api("DELETE", "/api/groups/" + cur + "/countdowns/" + c.id); renderCountdowns(r.countdowns); fetchLive(); } catch (e) { toast(e.message); } });
    li.append(tx, del); ul.append(li);
  });
}
$("cdAdd").addEventListener("click", async () => {
  const title = $("cdTitle").value.trim(), date = $("cdDate").value;
  $("cdErr").textContent = "";
  if (!title) { $("cdErr").textContent = "Donne un titre."; $("cdTitle").focus(); return; }
  if (!date) { $("cdErr").textContent = "Choisis une date."; return; }
  if (document.fonts) { try { await document.fonts.load("700 34px Inter"); } catch (e) {} }
  try {
    const r = await api("POST", "/api/groups/" + cur + "/countdowns", { n: me(), title, date, img: PR.countdownImage(title, 1).toDataURL("image/png").split(",")[1] });
    $("cdTitle").value = ""; renderCountdowns(r.countdowns); toast("Compte à rebours ajouté"); fetchLive();
  } catch (e) { $("cdErr").textContent = e.message; }
});
$("settings").addEventListener("toggle", () => { if ($("settings").open) loadCountdowns(); });

// ---------- Composer un message ----------
const kb = (n) => Math.max(1, Math.round(n / 1024)) + " Ko";
function setGif(g) {
  draft.gif = g; draft.gm = null; $("gifAutoRow").hidden = true;
  document.querySelectorAll("#stickers .stk[data-i]").forEach((b) => b.setAttribute("aria-pressed", g && String(g.sticker) === b.dataset.i ? "true" : "false"));
  $("gifSel").hidden = !g;
  if (g) { $("gifImg").src = g.url; $("gifInfo").textContent = g.label; }
  $("merr").textContent = "";
  setMode("msg");
}
$("stickers").innerHTML = STICKERS.map((k, i) => '<button type="button" class="stk" data-i="' + i + '" aria-pressed="false" aria-label="GIF ' + k.label + '"><img alt="" src="data:image/gif;base64,' + k.b64 + '"></button>').join("") +
  '<button type="button" class="stk add" id="gifPick">📱<br>Ton GIF</button>';
document.querySelectorAll("#stickers .stk[data-i]").forEach((b) => b.addEventListener("click", () => {
  const i = Number(b.dataset.i), k = STICKERS[i];
  if (draft.gif && draft.gif.sticker === i) { setGif(null); return; }
  setGif({ url: "data:image/gif;base64," + k.b64, b64: k.b64, w: k.w, h: k.h, label: k.label, sticker: i });
}));
$("gifPick").addEventListener("click", () => $("gifFile").click());
$("gifFile").addEventListener("change", () => { const f = $("gifFile").files[0]; $("gifFile").value = ""; if (f) openCropper(f, "gif"); });
$("gifX").addEventListener("click", () => setGif(null));

// ---------- Rogner + compresser ----------
let crop = null;
function b64bytes(b64) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
async function readSource(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const isGif = buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46;
  if (!isGif) return await PGIF.fromImageFile(file);
  const src = PGIF.decode(buf); src.raw = buf; return src;
}
async function openCropper(file, kind) {
  $("merr").textContent = "";
  if (file.size > MAX_SOURCE) { $("merr").textContent = "Ce fichier est trop lourd (40 Mo maximum)."; return; }
  let src;
  try { src = await readSource(file); }
  catch (e) { $("merr").textContent = "Impossible de lire ce fichier. Essaie un autre GIF ou une autre image."; return; }
  crop = { src, kind, ratio: kind === "avatar" ? 1 : 0, r: { x: 0, y: 0, w: src.w, h: src.h }, back: document.activeElement, size: file.size };
  const c = $("cropCv"); c.width = src.w; c.height = src.h;
  c.getContext("2d").putImageData(new ImageData(src.frames[0].rgba, src.w, src.h), 0, 0);
  $("cropTitle").textContent = kind === "avatar" ? "Cadre ton icône" : "Rogne ton GIF";
  $("cropRatio").hidden = kind === "avatar";
  $("cropInfo").textContent = (src.count > 1 ? src.count + " images · " : "Image fixe · ") + src.w + " × " + src.h + " · " + kb(file.size) + ". La compression se fait à la validation.";
  $("cropOk").disabled = false; $("cropper").hidden = false;
  setRatio(crop.ratio); $("cropOk").focus();
}
function closeCropper() { $("cropper").hidden = true; const back = crop && crop.back; crop = null; if (back && back.focus) back.focus(); }
function setRatio(v) {
  if (!crop) return;
  crop.ratio = v;
  document.querySelectorAll("#cropRatio button").forEach((b) => b.setAttribute("aria-pressed", Number(b.dataset.v) === v ? "true" : "false"));
  const S = crop.src;
  if (v > 0) { let w = S.w, h = w / v; if (h > S.h) { h = S.h; w = h * v; } crop.r = { x: (S.w - w) / 2, y: (S.h - h) / 2, w, h }; }
  else crop.r = { x: 0, y: 0, w: S.w, h: S.h };
  showRect();
}
function showRect() {
  if (!crop) return;
  const k = $("cropCv").clientWidth / crop.src.w || 1, r = crop.r, el = $("cropRect");
  el.style.left = r.x * k + "px"; el.style.top = r.y * k + "px"; el.style.width = r.w * k + "px"; el.style.height = r.h * k + "px";
}
window.addEventListener("resize", showRect);
document.querySelectorAll("#cropRatio button").forEach((b) => b.addEventListener("click", () => setRatio(Number(b.dataset.v))));
(function () {
  let drag = null;
  $("cropRect").addEventListener("pointerdown", (e) => {
    if (!crop) return;
    e.preventDefault(); e.stopPropagation();
    drag = { kind: e.target.id === "cropHdl" ? "size" : "move", x: e.clientX, y: e.clientY, r: Object.assign({}, crop.r), k: $("cropCv").clientWidth / crop.src.w };
    e.target.setPointerCapture(e.pointerId);
  });
  $("cropRect").addEventListener("pointermove", (e) => {
    if (!drag || !crop) return;
    const S = crop.src, r0 = drag.r, dx = (e.clientX - drag.x) / drag.k, dy = (e.clientY - drag.y) / drag.k, min = Math.max(8, S.w / 12);
    if (drag.kind === "move") { crop.r.x = Math.min(Math.max(0, r0.x + dx), S.w - r0.w); crop.r.y = Math.min(Math.max(0, r0.y + dy), S.h - r0.h); }
    else {
      let w = Math.min(Math.max(min, r0.w + dx), S.w - r0.x), h;
      if (crop.ratio > 0) { h = w / crop.ratio; if (r0.y + h > S.h) { h = S.h - r0.y; w = h * crop.ratio; } }
      else h = Math.min(Math.max(min, r0.h + dy), S.h - r0.y);
      crop.r.w = w; crop.r.h = h;
    }
    showRect();
  });
  const up = () => { drag = null; };
  $("cropRect").addEventListener("pointerup", up); $("cropRect").addEventListener("pointercancel", up);
})();
$("cropCancel").addEventListener("click", closeCropper);
$("cropper").addEventListener("keydown", (e) => { if (e.key === "Escape") closeCropper(); });
$("cropOk").addEventListener("click", async () => {
  if (!crop) return;
  const c = crop, r = { x: Math.round(c.r.x), y: Math.round(c.r.y), w: Math.max(1, Math.round(c.r.w)), h: Math.max(1, Math.round(c.r.h)) };
  $("cropOk").disabled = true; $("cropInfo").textContent = "Compression en cours…";
  try {
    if (c.kind === "avatar") {
      const res = await PGIF.process(c.src, r, AV_SIZE, AV_SIZE, 120 * 1024, 40);
      const b64 = PGIF.toBase64(res.bytes);
      store.set("avatar-mine", { b64, w: res.w, h: res.h });
      setAvatar({ key: "mine", b64, w: res.w, h: res.h });
    } else {
      const whole = r.x === 0 && r.y === 0 && r.w === c.src.w && r.h === c.src.h;
      if (c.src.raw && whole && c.src.w <= 400 && c.src.h <= 290 && c.src.raw.length <= MAX_GIF) {
        const b64 = PGIF.toBase64(c.src.raw);
        setGif({ url: "data:image/gif;base64," + b64, b64, w: c.src.w, h: c.src.h, label: "Ton GIF · " + kb(c.src.raw.length), sticker: -1 });
      } else {
        // On garde de la marge pour pouvoir l'agrandir sur l'aperçu.
        const res = await PGIF.process(c.src, r, 560, 290, Math.floor(MAX_GIF * 0.95), 120);
        if (res.bytes.length > MAX_GIF) throw new Error("trop lourd");
        const b64 = PGIF.toBase64(res.bytes);
        setGif({ url: "data:image/gif;base64," + b64, b64, w: res.w, h: res.h, label: "Ton GIF · " + kb(res.bytes.length) + (res.frames > 1 ? " · " + res.frames + " images" : ""), sticker: -1 });
        toast("GIF compressé : " + kb(c.size) + " → " + kb(res.bytes.length));
      }
    }
    closeCropper();
  } catch (e) {
    $("cropInfo").textContent = "Impossible de le réduire assez. Essaie un GIF plus court ou rogne plus serré.";
    $("cropOk").disabled = false;
  }
});

// ---------- Icône de profil ----------
function renderAvatars() {
  const a = myAvatar(), mine = store.get("avatar-mine", null);
  let h = STICKERS.map((k, i) => '<button type="button" class="stk avmine" data-av="s' + i + '" aria-pressed="' + !!(a && a.key === "s" + i) + '" aria-label="Icône ' + k.label + '"><img alt="" src="data:image/gif;base64,' + k.b64 + '"></button>').join("");
  if (mine) h = '<button type="button" class="stk avmine" data-av="mine" aria-pressed="' + !!(a && a.key === "mine") + '" aria-label="Ton icône perso"><img alt="" src="data:image/gif;base64,' + mine.b64 + '"></button>' + h;
  h += '<button type="button" class="stk add" id="avPick">📱<br>Ta photo</button>';
  $("avatars").innerHTML = h;
  document.querySelectorAll("#avatars [data-av]").forEach((b) => b.addEventListener("click", () => pickAvatar(b.dataset.av)));
  $("avPick").addEventListener("click", () => $("avFile").click());
}
function setAvatar(v) { store.set("avatar", v); renderAvatars(); setMode("msg"); }
async function pickAvatar(key) {
  const a = myAvatar();
  if (a && a.key === key) { setAvatar(null); toast("Icône retirée : le fantôme revient"); return; }
  if (key === "mine") { const m = store.get("avatar-mine", null); if (m) setAvatar({ key, b64: m.b64, w: m.w, h: m.h }); return; }
  const k = STICKERS[Number(key.slice(1))]; if (!k) return;
  const src = PGIF.decode(b64bytes(k.b64));
  const res = await PGIF.process(src, { x: 0, y: 0, w: src.w, h: src.h }, AV_SIZE, AV_SIZE, 120 * 1024, 40);
  setAvatar({ key, b64: PGIF.toBase64(res.bytes), w: res.w, h: res.h });
}
$("avFile").addEventListener("change", () => { const f = $("avFile").files[0]; $("avFile").value = ""; if (f) openCropper(f, "avatar"); });
renderAvatars();
async function syncAvatar(n) {
  const v = myAvatar();
  const sig = n + "|" + (v ? v.key + ":" + v.b64.length + ":" + v.b64.slice(-24) : "aucune");
  if (store.get("avsync-" + cur, "") === sig) return;
  await api("PUT", "/api/groups/" + cur + "/avatar", { n, av: v ? v.b64 : "" });
  store.set("avsync-" + cur, sig);
}

$("anim").innerHTML = ANIMS.map((x) => '<button type="button" data-v="' + x[0] + '" aria-pressed="' + (x[0] === "ghost") + '"><b aria-hidden="true">' + x[1] + "</b>" + x[2] + "</button>").join("");
document.querySelectorAll("#anim button").forEach((b) => b.addEventListener("click", () => { setSeg("anim", b.dataset.v); draft.a = b.dataset.v; $("rainBox").hidden = draft.a !== "rain"; setMode("msg"); }));
document.querySelectorAll("#style button").forEach((b) => b.addEventListener("click", () => { setSeg("style", b.dataset.v); draft.s = b.dataset.v; setMode("msg"); }));
$("rainEmo").addEventListener("input", () => { $("rainBig").textContent = rainEmoji($("msg").value); });
$("emos").innerHTML = EMOJIS.map((e) => '<button type="button" class="emo" aria-label="Ajouter ' + e + '">' + e + "</button>").join("");
document.querySelectorAll(".emo").forEach((b, i) => b.addEventListener("click", () => { const f = $("msg"); if (f.value.length + EMOJIS[i].length > 80) return; f.value += EMOJIS[i]; f.dispatchEvent(new Event("input", { bubbles: true })); f.focus(); }));
$("msg").addEventListener("input", () => { $("count").textContent = $("msg").value.length + " / 80"; $("merr").textContent = ""; $("rainBig").textContent = rainEmoji($("msg").value); });
$("me").addEventListener("input", () => { $("merr").textContent = ""; $("myDot").style.background = myColor(); });

// Ce que reçoit le serveur : le texte, les images prêtes pour la pastille et la mise en page.
async function payload(n, m) {
  if (document.fonts) { try { await Promise.all([document.fonts.load("500 42px Manrope"), document.fonts.load("700 22px Manrope"), document.fonts.load("32px Silkscreen"), document.fonts.load("700 40px Inter")]); } catch (e) {} cache.clear(); }
  const st = Object.assign(draftState(), { n, m });
  const L = PR.layout(st);
  const out = { n, m, a: draft.a, s: draft.s };
  const lay = {};
  if (L.b) { out.img = PR.textImage(st, L, 1).toDataURL("image/png").split(",")[1]; out.imgs = PR.idleBubble(m, st.color, 1).toDataURL("image/png").split(",")[1]; Object.assign(lay, { tx: L.tx, ty: L.ty, bx: L.bx, by: L.by, bw: L.bw, bh: L.bh }); }
  if (L.showIcon) Object.assign(lay, { ax: L.ax, ay: L.ay });
  if (draft.a === "rain") out.emo = PR.emojiPair(rainEmoji(m)).toDataURL("image/png").split(",")[1];
  if (draft.gif && L.gif) {
    // Le GIF à sa taille exacte sur l'écran, coins arrondis compris.
    const src = PGIF.decode(b64bytes(draft.gif.b64));
    const bytes = await PGIF.toBox(src, L.gif.w, L.gif.h, 18, Math.floor(MAX_GIF * 0.95), 120);
    out.gif = PGIF.toBase64(bytes);
    Object.assign(lay, { gx: L.gif.x, gy: L.gif.y });
  }
  if (!L.b && !out.gif) return null;
  out.lay = lay;
  return out;
}
$("msgForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const n = $("me").value.trim(), m = $("msg").value.trim();
  if (!n) { $("merr").textContent = "Ajoute ton prénom."; $("me").focus(); return; }
  if (!m && !draft.gif) { $("merr").textContent = "Écris un message ou choisis un GIF."; $("msg").focus(); return; }
  store.set("me", n);
  if (!colorOf(n)) { openColors(false); return; }
  $("send").disabled = true; $("send").textContent = "Envoi…";
  try {
    try { await syncAvatar(n); } catch (er) {}
    const body = await payload(n, m);
    if (!body) { $("merr").textContent = "Le GIF n'a plus de place : raccourcis le message ou retire le GIF."; return; }
    const it = await api("POST", "/api/groups/" + cur + "/messages", body);
    if (it.id > lastId) { lastId = it.id; feed.unshift(it); renderFeed(); }
    live = Object.assign({}, live || {}, { screen: "message", msg: it }); liveKey = "message:" + it.id;
    $("msg").value = ""; $("count").textContent = "0 / 80"; draft.gif = null; draft.gm = null;
    document.querySelectorAll("#stickers .stk[data-i]").forEach((b) => b.setAttribute("aria-pressed", "false")); $("gifSel").hidden = true; $("gifAutoRow").hidden = true;
    setMode("live"); chimeIfAllowed(); toast("Envoyé sur la pastille");
  } catch (err) { $("merr").textContent = err.message || "Pas de connexion, réessaie."; }
  finally { $("send").disabled = false; $("send").textContent = "Envoyer sur la pastille"; }
});

// ---------- Sondages ----------
function pollOpts() { return ["po0", "po1", "po2"].map((id) => $(id).value.trim()).filter(Boolean).slice(0, 3); }
function pollDraft() {
  const q = $("pq").value.trim() || "Ta question ?", opts = pollOpts().length >= 2 ? pollOpts() : ["Oui", "Non"];
  return { by: me() || "Toi", byColor: myColor(), closed: null, counts: opts.map(() => 0), voters: [], opts,
    qimg: cached("q|" + q, () => PR.pollQuestionImage(q, 2)), oimg: opts.map((o) => cached("o|" + o + opts.length, () => PR.pollOptionImage(o, opts.length, 2))) };
}
function renderPollNow() {
  const box = $("pollNow"); box.textContent = "";
  const p = live && live.poll;
  if (!p) { const n = document.createElement("p"); n.className = "note"; n.textContent = "Pas de sondage en cours."; box.append(n); return; }
  const h = document.createElement("h3"); h.textContent = p.q + (p.closed ? " · terminé" : ""); box.append(h);
  const mine = p.voters.find((v) => v.n === me());
  p.opts.forEach((o, i) => {
    const row = document.createElement("div"); row.className = "popt";
    const lab = document.createElement("span"); lab.className = "lab"; lab.textContent = o;
    const n = document.createElement("span"); n.className = "n"; const who = p.voters.filter((v) => v.opt === i).map((v) => v.n);
    n.textContent = p.counts[i] + " vote" + (p.counts[i] > 1 ? "s" : "") + (who.length ? " · " + who.join(", ") : "");
    row.append(lab, n);
    if (!p.closed) {
      const b = document.createElement("button"); b.type = "button"; b.className = "mini"; b.textContent = mine && mine.opt === i ? "Ton vote ✓" : "Voter";
      b.setAttribute("aria-pressed", mine && mine.opt === i ? "true" : "false");
      b.addEventListener("click", () => vote(p.id, i)); row.append(b);
    }
    box.append(row);
  });
  if (!p.closed) {
    const a = document.createElement("div"); a.className = "actions";
    const c = document.createElement("button"); c.type = "button"; c.className = "btn ghost small"; c.textContent = "Fermer le sondage";
    c.addEventListener("click", async () => { try { const r = await api("POST", "/api/groups/" + cur + "/poll/" + p.id + "/close", {}); live.poll = r.poll; renderPollNow(); fetchLive(); } catch (e) { toast(e.message); } });
    a.append(c); box.append(a);
  }
}
async function vote(id, opt) {
  const n = me(); if (!n) { openColors(false); return; }
  if (!colorOf(n)) { openColors(false); return; }
  try { const r = await api("POST", "/api/groups/" + cur + "/poll/" + id + "/vote", { n, opt }); live.poll = r.poll; renderPollNow(); setMode("live"); fetchLive(); }
  catch (e) { toast(e.message); }
}
$("pGo").addEventListener("click", async () => {
  const q = $("pq").value.trim(), opts = pollOpts(), n = me();
  $("perr").textContent = "";
  if (!n) { openColors(false); return; }
  if (!q) { $("perr").textContent = "Écris une question."; $("pq").focus(); return; }
  if (opts.length < 2) { $("perr").textContent = "Il faut au moins 2 réponses."; return; }
  if (document.fonts) { try { await document.fonts.load("700 40px Inter"); } catch (e) {} }
  const body = { n, q, opts, qimg: PR.pollQuestionImage(q, 1).toDataURL("image/png").split(",")[1], oimg: opts.map((o) => PR.pollOptionImage(o, opts.length, 1).toDataURL("image/png").split(",")[1]) };
  $("pGo").disabled = true;
  try { const r = await api("POST", "/api/groups/" + cur + "/poll", body); live = Object.assign({}, live || {}, { screen: "poll", poll: r.poll }); liveKey = "poll:" + r.poll.id; $("pq").value = ""; setMode("live"); renderPollNow(); toast("Sondage lancé sur la pastille"); fetchLive(); }
  catch (e) { $("perr").textContent = e.message; }
  finally { $("pGo").disabled = false; }
});

// ---------- Rappels ----------
let rem = { rep: "week", days: [1] };
$("rDays").innerHTML = DAYS.map((d, i) => '<button type="button" class="day" data-d="' + i + '" aria-pressed="' + (i === 1) + '" aria-label="' + DAYN[i] + '">' + d + "</button>").join("");
document.querySelectorAll(".day").forEach((b) => b.addEventListener("click", () => {
  const d = Number(b.dataset.d); rem.days = rem.days.includes(d) ? rem.days.filter((x) => x !== d) : rem.days.concat(d).sort();
  b.setAttribute("aria-pressed", rem.days.includes(d) ? "true" : "false"); setMode("rem");
}));
document.querySelectorAll("#rRep button").forEach((b) => b.addEventListener("click", () => { setSeg("rRep", b.dataset.v); rem.rep = b.dataset.v; $("rDays").hidden = rem.rep !== "week"; setMode("rem"); }));
$("rTime").addEventListener("input", () => setMode("rem"));
function remDraft() {
  const r = { rep: rem.rep, days: rem.days, time: $("rTime").value || "19:00", text: $("rText").value.trim() || "Ton rappel" };
  r.img = cached("r|" + JSON.stringify(r), () => PR.reminderImage(PR.remLabel(r), r.text, 2));
  return r;
}
function when(r) {
  if (r.rep === "once") return "une fois, à " + r.time;
  if (r.rep === "day") return "chaque jour à " + r.time;
  return "chaque " + r.days.map((d) => DAYN[d]).join(", ") + " à " + r.time;
}
async function loadReminders() {
  if (!cur) return;
  try { reminders = await api("GET", "/api/groups/" + cur + "/reminders"); renderReminders(); } catch (e) {}
}
function renderReminders() {
  const ul = $("rList"); ul.textContent = "";
  if (!reminders.length) { const li = document.createElement("li"); li.className = "note"; li.textContent = "Aucun rappel pour l'instant."; ul.append(li); return; }
  reminders.forEach((r) => {
    const li = document.createElement("li");
    const tx = document.createElement("div"); tx.className = "t";
    const b = document.createElement("b"); b.textContent = r.text; const s = document.createElement("span"); s.textContent = when(r) + (r.by ? " · par " + r.by : "");
    tx.append(b, s); li.append(tx);
    const act = (label, fn, aria) => { const x = document.createElement("button"); x.type = "button"; x.className = "mini"; x.textContent = label; if (aria) x.setAttribute("aria-label", aria); x.addEventListener("click", fn); li.append(x); };
    if (r.active) {
      const tag = document.createElement("span"); tag.className = "tag"; tag.textContent = "Sur la pastille"; li.append(tag);
      act("C'est fait ✓", () => remAction(r.id, "done"));
    } else act("Tester", () => remAction(r.id, "test"), "Tester " + r.text + " sur la pastille");
    act("Supprimer", () => remAction(r.id, "delete"), "Supprimer " + r.text);
    ul.append(li);
  });
}
async function remAction(id, what) {
  try {
    const r = what === "delete" ? await api("DELETE", "/api/groups/" + cur + "/reminders/" + id) : await api("POST", "/api/groups/" + cur + "/reminders/" + id + "/" + what, {});
    reminders = r.reminders; renderReminders(); setMode("live"); fetchLive();
    if (what === "done") toast("Rappel enlevé de la pastille");
  } catch (e) { toast(e.message); }
}
$("rAdd").addEventListener("click", async () => {
  const text = $("rText").value.trim(), time = $("rTime").value;
  $("rerr").textContent = "";
  if (!text) { $("rerr").textContent = "Écris le texte du rappel."; $("rText").focus(); return; }
  if (!time) { $("rerr").textContent = "Choisis une heure."; return; }
  if (rem.rep === "week" && !rem.days.length) { $("rerr").textContent = "Choisis au moins un jour."; return; }
  if (document.fonts) { try { await document.fonts.load("700 54px Inter"); await document.fonts.load("800 24px Inter"); } catch (e) {} }
  const r = { rep: rem.rep, days: rem.days, time, text };
  const body = { n: me(), text, rep: rem.rep, days: rem.days, time, img: PR.reminderImage(PR.remLabel(r), text, 1).toDataURL("image/png").split(",")[1] };
  try { await api("POST", "/api/groups/" + cur + "/reminders", body); $("rText").value = ""; toast("Rappel programmé"); setMode("live"); loadReminders(); }
  catch (e) { $("rerr").textContent = e.message; }
});

// ---------- Réglages ----------
$("swatches").innerHTML = BODY.map((c) => '<button type="button" class="sw" data-c="' + c[1] + '" style="background:' + c[1] + '" aria-label="' + c[0] + '" aria-pressed="false"></button>').join("");
document.querySelectorAll("#swatches .sw").forEach((b) => b.addEventListener("click", () => { setAccent(b.dataset.c); saveSettings({ color: b.dataset.c }); }));
document.querySelectorAll("#snd button").forEach((b) => b.addEventListener("click", () => { setSeg("snd", b.dataset.v); if (b.dataset.v !== "off") chime(b.dataset.v); saveSettings({ snd: b.dataset.v }); }));
$("night").addEventListener("change", () => saveSettings({ night: $("night").checked }));
document.querySelectorAll("#who button").forEach((b) => b.addEventListener("click", () => { setSeg("who", b.dataset.v); saveSettings({ who: b.dataset.v }); cache.clear(); }));
let cityT = null;
$("city").addEventListener("input", () => { clearTimeout(cityT); cityT = setTimeout(() => saveSettings({ city: $("city").value.trim() }), 900); });
[["idleShow", "show", String], ["idleCount", "count", Number], ["idlePer", "per", Number], ["idleTimes", "times", (v) => v === "1"], ["newFor", "newFor", Number]].forEach(([id, k, conv]) =>
  document.querySelectorAll("#" + id + " button").forEach((b) => b.addEventListener("click", () => { setSeg(id, b.dataset.v); const i = {}; i[k] = conv(b.dataset.v); saveSettings({ idle: i }); })));

// ---------- Accueil ----------
$("createForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("gname").value.trim(), n = $("cme").value.trim();
  if (!name) { $("cerr").textContent = "Donne un nom au groupe."; $("gname").focus(); return; }
  if (!n) { $("cerr").textContent = "Ajoute ton prénom."; $("cme").focus(); return; }
  $("cerr").textContent = "";
  try { const g = await api("POST", "/api/groups", { name }); store.set("me", n); remember(g.id, g.name); $("gname").value = ""; navigate("/g/" + g.id); toast("Groupe créé, invite tes potes !"); }
  catch (err) { $("cerr").textContent = err.message || "Pas de connexion, réessaie."; }
});
$("joinForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const m = $("jlink").value.trim().match(/([a-z0-9]{10})\/?$/);
  if (!m) { $("jerr").textContent = "Colle le lien complet ou le code à 10 caractères."; return; }
  $("jerr").textContent = ""; $("jlink").value = ""; navigate("/g/" + m[1]);
});
["gname", "cme"].forEach((id) => $(id).addEventListener("input", () => { $("cerr").textContent = ""; }));
$("jlink").addEventListener("input", () => { $("jerr").textContent = ""; });
$("back").addEventListener("click", () => { try { sessionStorage.setItem("pastille-home", "1"); } catch (e) {} info = null; navigate("/"); });
$("invite").addEventListener("click", async () => {
  if (!info) return;
  if (DEMO) { toast("Dans la vraie app, ce bouton envoie le lien du groupe à tes potes"); return; }
  const link = location.origin + "/g/" + cur;
  if (navigator.share) { try { await navigator.share({ title: info.name, text: "Rejoins " + info.name + " sur Pastille", url: link }); return; } catch (e) { if (e.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(link); toast("Lien copié, envoie-le à tes potes"); }
  catch (e) { $("jlink").value = link; toast("Lien : " + link); }
});

if (DEMO) {
  document.querySelectorAll(".demo").forEach((el) => { el.hidden = false; });
  window.addEventListener("hashchange", () => { info = null; route(); });
} else {
  let deferred = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; $("installBtn").hidden = false; });
  $("installBtn").addEventListener("click", async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice.catch(() => null); deferred = null; $("installBtn").hidden = true; });
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (/iphone|ipad|ipod/i.test(navigator.userAgent) && !standalone) $("iosHint").hidden = false;
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  window.addEventListener("popstate", () => { info = null; route(); });
}
let home = false; try { home = sessionStorage.getItem("pastille-home") === "1"; } catch (e) {}
groups = store.get("groups", []);
const last = store.get("last", null);
if (!groupInUrl() && last && !home && groups.some((g) => g.id === last)) {
  if (DEMO) location.hash = "#g-" + last; else history.replaceState(null, "", "/g/" + last);
}
route();
}
