import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
const mod = await import("../pastille-app/src/index.ts");
const { Group } = mod; const worker = mod.default;
function fakeSql() {
  const db = new DatabaseSync(":memory:");
  return { exec(q, ...p) {
    const st = db.prepare(q);
    p = p.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v));
    let rows;
    if (/^\s*(SELECT|INSERT[\s\S]*RETURNING)/i.test(q)) rows = st.all(...p); else { st.run(...p); rows = []; }
    return { toArray: () => rows, one: () => { if (rows.length !== 1) throw new Error("one() expects 1 row"); return rows[0]; } };
  } };
}
const inst = new Map();
const ns = { idFromName: (n) => n, get: (id) => { if (!inst.has(id)) inst.set(id, new Group({ storage: { sql: fakeSql() } }, {})); return inst.get(id); } };
const ctx = { exports: { Group: ns } };
const call = async (method, path, body) => {
  const r = await worker.fetch(new Request("https://pastille.test" + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }), {}, ctx);
  const ct = r.headers.get("content-type") || "";
  return { status: r.status, ct, data: ct.includes("json") ? await r.json() : await r.text() };
};
let r = await call("GET", "/");
assert.equal(r.status, 200); assert.ok(r.data.includes("<title>Pastille</title>")); assert.ok(r.data.includes("location.pathname.match(/^\\/g\\/([a-z0-9]{10})$/)"), "regex intact"); assert.ok(r.data.includes("PASTILLE_STICKERS = [{"), "stickers"); assert.ok(!r.data.includes("PASTILLE_MOCK = {"), "pas de démo");
r = await call("GET", "/manifest.webmanifest"); assert.equal(r.status, 200);
r = await call("GET", "/icon-192.png"); assert.equal(r.status, 200); assert.equal(r.ct, "image/png");
r = await call("GET", "/sw.js"); assert.equal(r.status, 200);
r = await call("POST", "/api/groups", { name: "" }); assert.equal(r.status, 400);
r = await call("POST", "/api/groups", { name: "  La coloc  " }); assert.equal(r.status, 201); const id = r.data.id; assert.match(id, /^[a-z0-9]{10}$/); assert.equal(r.data.name, "La coloc");
r = await call("GET", "/g/" + id); assert.equal(r.status, 200);
r = await call("GET", "/api/groups/" + id); assert.equal(r.data.name, "La coloc"); assert.equal(r.data.who, "both"); assert.deepEqual(r.data.members, []); assert.equal(r.data.idle.per, 10);
r = await call("GET", "/api/groups/abcdefghjk"); assert.equal(r.status, 404);
r = await call("POST", "/api/groups/" + id + "/messages", { n: "Max", m: "" }); assert.equal(r.status, 400);
r = await call("POST", "/api/groups/" + id + "/messages", { n: "Max", m: "Qui a fini le chocolat ? 🍫", a: "pop", s: "pixel" }); assert.equal(r.status, 201); assert.equal(r.data.id, 1);
r = await call("POST", "/api/groups/" + id + "/messages", { n: "Léa<script>", m: "x".repeat(120), a: "nope" }); assert.equal(r.data.a, "ghost"); assert.equal(Array.from(r.data.m).length, 80); assert.equal(r.data.n, "Léa<script>");
r = await call("GET", "/api/groups/" + id + "/messages?since=0"); assert.equal(r.data.length, 2); assert.equal(r.data[0].id, 2);
r = await call("GET", "/api/groups/" + id + "/messages?since=1"); assert.equal(r.data.length, 1);
r = await call("PUT", "/api/groups/" + id + "/settings", { color: "#ff6a4d", snd: "ghost", night: false }); assert.equal(r.data.color, "#ff6a4d"); assert.equal(r.data.snd, "ghost"); assert.equal(r.data.night, false);
r = await call("PUT", "/api/groups/" + id + "/settings", { color: "red" }); assert.equal(r.data.color, "#ff6a4d");
r = await call("GET", "/api/groups/" + id + "/latest"); assert.equal(r.data.msg.id, 2); assert.equal(r.data.snd, "ghost"); assert.equal(r.data.night, false); assert.equal(r.data.screen, "message");
// Images et GIF
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64").toString("base64");
const gifB = Buffer.alloc(40); gifB.write("GIF89a", 0); gifB.writeUInt16LE(160, 6); gifB.writeUInt16LE(120, 8); const gif = gifB.toString("base64");
r = await call("POST", "/api/groups/" + id + "/messages", { n: "Max", m: "Regarde 👻", a: "confetti", img: png, emo: png, gif });
assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(r.data.a, "confetti"); assert.equal(r.data.gw, 160); assert.equal(r.data.gh, 120);
assert.ok(r.data.img && r.data.emo && r.data.gif);
const mid = r.data.gif, pid = r.data.img;
let mr = await worker.fetch(new Request("https://pastille.test/api/groups/" + id + "/media/" + mid), {}, ctx);
assert.equal(mr.status, 200); assert.equal(mr.headers.get("content-type"), "image/gif"); assert.equal(Buffer.from(await mr.arrayBuffer()).toString("base64"), gif);
mr = await worker.fetch(new Request("https://pastille.test/api/groups/" + id + "/media/" + pid), {}, ctx);
assert.equal(mr.headers.get("content-type"), "image/png");
r = await call("GET", "/api/groups/" + id + "/latest"); assert.equal(r.data.msg.gif, mid); assert.equal(r.data.msg.img, pid);
r = await call("POST", "/api/groups/" + id + "/messages", { n: "Max", m: "", gif, a: "rain" }); assert.equal(r.status, 201); assert.equal(r.data.m, ""); assert.equal(r.data.img, null);
r = await call("POST", "/api/groups/" + id + "/messages", { n: "Max", m: "x", gif: png }); assert.equal(r.status, 400);
r = await call("POST", "/api/groups/" + id + "/messages", { n: "Max", m: "x", img: "pas une image" }); assert.equal(r.status, 400);
r = await call("POST", "/api/groups/" + id + "/messages", { n: "Max", m: "x", gif: "A".repeat(1500000) }); assert.equal(r.status, 400);
mr = await worker.fetch(new Request("https://pastille.test/api/groups/" + id + "/media/999"), {}, ctx); assert.equal(mr.status, 404);
// Icônes de profil
r = await call("PUT", "/api/groups/" + id + "/avatar", { n: "Max", av: gif }); assert.equal(r.status, 200); const avId = r.data.av; assert.ok(avId);
r = await call("POST", "/api/groups/" + id + "/messages", { n: "Max", m: "avec icône", img: png }); assert.equal(r.data.av, avId);
r = await call("POST", "/api/groups/" + id + "/messages", { n: "Léa", m: "sans icône" }); assert.equal(r.data.av, null);
r = await call("GET", "/api/groups/" + id + "/latest"); assert.equal(r.data.msg.av, null); assert.equal(r.data.msg.n, "Léa");
mr = await worker.fetch(new Request("https://pastille.test/api/groups/" + id + "/media/" + avId), {}, ctx); assert.equal(mr.headers.get("content-type"), "image/gif");
r = await call("PUT", "/api/groups/" + id + "/avatar", { n: "Max", av: png }); assert.equal(r.status, 400);
const bigAv = Buffer.alloc(40); bigAv.write("GIF89a", 0); bigAv.writeUInt16LE(900, 6); bigAv.writeUInt16LE(900, 8);
r = await call("PUT", "/api/groups/" + id + "/avatar", { n: "Max", av: bigAv.toString("base64") }); assert.equal(r.status, 400);
r = await call("PUT", "/api/groups/" + id + "/avatar", { n: "Max", av: "" }); assert.equal(r.data.av, null);
r = await call("POST", "/api/groups/" + id + "/messages", { n: "Max", m: "retour au fantôme" }); assert.equal(r.data.av, null);
mr = await worker.fetch(new Request("https://pastille.test/api/groups/" + id + "/media/" + avId), {}, ctx); assert.equal(mr.status, 200, "l'icône reste pour les anciens messages");
// Un groupe créé avec l'ancienne version (sans colonne av) est mis à jour tout seul
{
  const old = fakeSql();
  old.exec("CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT)"); old.exec("INSERT INTO meta (k, v) VALUES ('name', 'Vieux')");
  old.exec("CREATE TABLE msg (id INTEGER PRIMARY KEY AUTOINCREMENT, n TEXT, m TEXT, a TEXT, s TEXT, t INTEGER, img INTEGER, emo INTEGER, gif INTEGER, gw INTEGER, gh INTEGER)");
  old.exec("INSERT INTO msg (n, m, a, s, t) VALUES ('Tom', 'ancien', 'pop', 'bubble', 1)");
  inst.set("oldgroup01", new Group({ storage: { sql: old } }, {}));
  r = await call("GET", "/api/groups/oldgroup01/messages"); assert.equal(r.data[0].m, "ancien"); assert.equal(r.data[0].av, null);
  r = await call("POST", "/api/groups/oldgroup01/messages", { n: "Tom", m: "nouveau" }); assert.equal(r.status, 201);
}
for (let i = 0; i < 205; i++) await call("POST", "/api/groups/" + id + "/messages", { n: "Bot", m: "msg " + i });
r = await call("GET", "/api/groups/" + id + "/messages"); assert.equal(r.data.length, 30); assert.equal(r.data[0].m, "msg 204");
mr = await worker.fetch(new Request("https://pastille.test/api/groups/" + id + "/media/" + mid), {}, ctx); assert.equal(mr.status, 404, "media des vieux messages supprimés");

// ---------- Couleurs des membres ----------
r = await call("PUT", "/api/groups/" + id + "/member", { n: "Léa", color: "#ff6fb5" }); assert.equal(r.status, 200);
r = await call("PUT", "/api/groups/" + id + "/member", { n: "Max", color: "#ff6fb5" }); assert.equal(r.status, 409); assert.match(r.data.error, /Léa/);
r = await call("PUT", "/api/groups/" + id + "/member", { n: "Max", color: "#123456" }); assert.equal(r.status, 400);
r = await call("PUT", "/api/groups/" + id + "/member", { n: "Max", color: "#30d158" }); assert.equal(r.status, 200);
r = await call("PUT", "/api/groups/" + id + "/member", { n: "Léa", color: "#0a84ff" }); assert.equal(r.status, 200);
r = await call("PUT", "/api/groups/" + id + "/member", { n: "Max", color: "#ff6fb5" }); assert.equal(r.status, 200, "la couleur libérée par Léa");
r = await call("GET", "/api/groups/" + id); const lea = r.data.members.find((x) => x.n === "Léa"); assert.equal(lea.color, "#0a84ff");
// ---------- Réglages du groupe ----------
r = await call("PUT", "/api/groups/" + id + "/settings", { who: "icon", city: "Lausanne", idle: { show: "clock", count: 1, per: 20, times: false, newFor: 30 } });
assert.equal(r.data.who, "icon"); assert.equal(r.data.city, "Lausanne"); assert.deepEqual(r.data.idle, { show: "clock", count: 1, per: 20, times: false, newFor: 30 });
r = await call("PUT", "/api/groups/" + id + "/settings", { who: "nope", idle: { per: 7 } }); assert.equal(r.data.who, "icon"); assert.equal(r.data.idle.per, 20);
// ---------- Message avec mise en page ----------
r = await call("POST", "/api/groups/" + id + "/messages", { n: "Max", m: "Mise en page", img: png, imgs: png, lay: { tx: 100, ty: 90, bx: 0, by: 30, bw: 300, bh: 92, ax: 20, ay: 120, gx: 500, gy: 80, evil: "x", big: 99999 } });
assert.equal(r.status, 201); assert.deepEqual(r.data.lay, { tx: 100, ty: 90, bx: 0, by: 30, bw: 300, bh: 92, ax: 20, ay: 120, gx: 500, gy: 80 }); assert.ok(r.data.imgs);
// ---------- Écran de repos et météo (réseau simulé) ----------
let calls = [];
globalThis.fetch = async (u) => { calls.push(String(u)); if (String(u).includes("geocoding")) return new Response(JSON.stringify({ results: [{ latitude: 46.5, longitude: 6.6, name: "Lausanne" }] })); return new Response(JSON.stringify({ current: { temperature_2m: 5.6, weather_code: 61, is_day: 1 }, daily: { temperature_2m_max: [8.9], temperature_2m_min: [1.2] } })); };
{
  const realNow = Date.now; Date.now = () => realNow() + 40 * 60 * 1000; // 40 min plus tard : plus de message « nouveau » (30 min)
  r = await call("GET", "/api/groups/" + id + "/latest"); assert.equal(r.data.screen, "idle"); assert.deepEqual(r.data.weather, { city: "Lausanne", temp: 6, code: 61, icon: "rain", min: 1, max: 9 });
  assert.equal(r.data.msgs.length, 1); assert.equal(r.data.msgs[0].n, "Max"); assert.equal(r.data.msgs[0].color, "#ff6fb5");
  r = await call("GET", "/api/groups/" + id + "/latest"); assert.equal(calls.length, 2, "météo gardée 30 min");
  Date.now = realNow;
}
globalThis.fetch = async () => { throw new Error("hors ligne"); };
// ---------- Sondage ----------
r = await call("POST", "/api/groups/" + id + "/poll", { n: "Max", q: "Raclette ?", opts: ["Oui", "Non", ""], qimg: png, oimg: [png, png] }); assert.equal(r.status, 201);
const pollId = r.data.poll.id; assert.deepEqual(r.data.poll.opts, ["Oui", "Non"]); assert.equal(r.data.poll.oimg.length, 2);
r = await call("GET", "/api/groups/" + id + "/latest"); assert.equal(r.data.screen, "poll");
r = await call("POST", "/api/groups/" + id + "/poll/" + pollId + "/vote", { n: "Léa", opt: 0 }); assert.deepEqual(r.data.poll.counts, [1, 0]);
r = await call("POST", "/api/groups/" + id + "/poll/" + pollId + "/vote", { n: "Léa", opt: 1 }); assert.deepEqual(r.data.poll.counts, [0, 1], "on peut changer d'avis");
r = await call("POST", "/api/groups/" + id + "/poll/" + pollId + "/vote", { n: "Max", opt: 1 }); assert.deepEqual(r.data.poll.counts, [0, 2]); assert.equal(r.data.poll.voters[1].color, "#ff6fb5");
r = await call("POST", "/api/groups/" + id + "/poll/" + pollId + "/vote", { n: "Max", opt: 5 }); assert.equal(r.status, 400);
r = await call("POST", "/api/groups/" + id + "/poll/" + pollId + "/close", {}); assert.ok(r.data.poll.closed);
r = await call("POST", "/api/groups/" + id + "/poll/" + pollId + "/vote", { n: "Tom", opt: 0 }); assert.equal(r.status, 400);
r = await call("GET", "/api/groups/" + id + "/latest"); assert.equal(r.data.screen, "poll", "résultat affiché après la fermeture");
await new Promise((ok) => setTimeout(ok, 5));
r = await call("POST", "/api/groups/" + id + "/messages", { n: "Tom", m: "Après le sondage" });
r = await call("GET", "/api/groups/" + id + "/latest"); assert.equal(r.data.screen, "message", "un message plus récent passe devant un sondage fermé");
r = await call("POST", "/api/groups/" + id + "/poll", { n: "Max", q: "x", opts: ["Oui"] }); assert.equal(r.status, 400);
// ---------- Rappels ----------
r = await call("POST", "/api/groups/" + id + "/reminders", { n: "Tom", text: "Poubelles 🗑️", rep: "week", days: [1], time: "19:00", img: png }); assert.equal(r.status, 201);
const rid = r.data.id; assert.ok(r.data.next > Date.now()); assert.equal(r.data.active, null);
assert.equal(new Intl.DateTimeFormat("fr-CH", { timeZone: "Europe/Zurich", weekday: "long", hour: "2-digit", minute: "2-digit" }).format(r.data.next), "mardi 19:00");
r = await call("POST", "/api/groups/" + id + "/reminders", { n: "Tom", text: "x", rep: "week", days: [], time: "19:00" }); assert.equal(r.status, 400);
r = await call("POST", "/api/groups/" + id + "/reminders", { n: "Tom", text: "x", rep: "day", time: "25:00" }); assert.equal(r.status, 400);
r = await call("POST", "/api/groups/" + id + "/reminders/" + rid + "/test", {}); assert.ok(r.data.reminders[0].active);
r = await call("GET", "/api/groups/" + id + "/latest"); assert.equal(r.data.screen, "reminder"); assert.equal(r.data.reminder.text, "Poubelles 🗑️");
r = await call("POST", "/api/groups/" + id + "/reminders/" + rid + "/done", {}); assert.equal(r.data.reminders[0].active, null);
r = await call("GET", "/api/groups/" + id + "/latest"); assert.notEqual(r.data.screen, "reminder");
{
  // Le rappel s'allume tout seul à son heure, puis se reprogramme pour la semaine suivante.
  const list = (await call("GET", "/api/groups/" + id + "/reminders")).data; const next = list[0].next;
  const realNow = Date.now; Date.now = () => next + 1000;
  r = await call("GET", "/api/groups/" + id + "/latest"); assert.equal(r.data.screen, "reminder");
  const after = (await call("GET", "/api/groups/" + id + "/reminders")).data[0]; assert.equal(after.next - next, 7 * 24 * 3600e3, "semaine suivante (" + (after.next - next) / 3600e3 + " h)");
  Date.now = realNow;
}
r = await call("POST", "/api/groups/" + id + "/reminders", { n: "Tom", text: "Une fois", rep: "once", time: "08:30" }); const once = r.data.id;
r = await call("DELETE", "/api/groups/" + id + "/reminders/" + once); assert.ok(!r.data.reminders.some((x) => x.id === once));
// ---------- Anniversaires ----------
for (const rm of (await call("GET", "/api/groups/" + id + "/reminders")).data) if (rm.active) await call("POST", "/api/groups/" + id + "/reminders/" + rm.id + "/done", {});
{
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  const md = parts.month + "-" + parts.day;
  r = await call("PUT", "/api/groups/" + id + "/member", { n: "Max", bday: "13-40" }); assert.equal(r.status, 400);
  r = await call("PUT", "/api/groups/" + id + "/member", { n: "Max", bday: md, bimg: png }); assert.equal(r.status, 200);
  const maxM = r.data.members.find((x) => x.n === "Max"); assert.equal(maxM.bday, md); assert.ok(maxM.bimg); assert.equal(maxM.color, "#ff6fb5", "la couleur ne bouge pas");
  const realNow = Date.now; Date.now = () => realNow() + 4 * 3600e3; // plus de message « nouveau »
  // (on reste le même jour : le test tourne avant 20 h en Suisse, sinon on ne vérifie que la mise en forme)
  r = await call("GET", "/api/groups/" + id + "/latest");
  const sameDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", month: "2-digit", day: "2-digit" }).format(new Date(Date.now())).replace("/", "-") === md;
  if (sameDay) { assert.equal(r.data.screen, "birthday"); assert.equal(r.data.birthday.n, "Max"); assert.ok(r.data.birthday.img); }
  r = await call("GET", "/api/groups/" + id + "/latest?moi=Max");
  if (sameDay) assert.notEqual(r.data.screen, "birthday", "Max ne voit pas son propre anniversaire");
  Date.now = realNow;
  r = await call("PUT", "/api/groups/" + id + "/member", { n: "Max", bday: "" }); assert.equal(r.data.members.find((x) => x.n === "Max").bday, null);
}
// ---------- Comptes à rebours ----------
{
  const d = new Date(Date.now() + 12 * 864e5), iso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich" }).format(d);
  r = await call("POST", "/api/groups/" + id + "/countdowns", { n: "Léa", title: "Vacances 🏖️", date: iso, img: png }); assert.equal(r.status, 201);
  assert.equal(r.data.countdowns[0].days, 12); const cid = r.data.countdowns[0].id;
  r = await call("POST", "/api/groups/" + id + "/countdowns", { n: "Léa", title: "Passé", date: "2020-01-01" }); assert.equal(r.status, 400);
  r = await call("POST", "/api/groups/" + id + "/countdowns", { n: "Léa", title: "", date: iso }); assert.equal(r.status, 400);
  r = await call("GET", "/api/groups/" + id + "/latest"); assert.equal(r.data.countdowns.length, 1); assert.equal(r.data.countdowns[0].title, "Vacances 🏖️");
  { const realNow = Date.now; Date.now = () => realNow() + 13 * 864e5; r = await call("GET", "/api/groups/" + id + "/countdowns"); assert.equal(r.data.length, 0, "supprimé une fois passé"); Date.now = realNow; }
  r = await call("POST", "/api/groups/" + id + "/countdowns", { n: "Léa", title: "Concert", date: iso }); const c2 = r.data.countdowns[0].id;
  r = await call("DELETE", "/api/groups/" + id + "/countdowns/" + c2); assert.equal(r.data.countdowns.length, 0);
}
// ---------- Pastille à plusieurs groupes ----------
{
  r = await call("POST", "/api/groups", { name: "Nous deux" }); const duo = r.data.id;
  r = await call("POST", "/api/groups", { name: "Les potes" }); const potes = r.data.id;
  r = await call("POST", "/api/pastilles", { owner: "Adrien" }); assert.equal(r.status, 201); const pa = r.data.id; assert.match(pa, /^[a-z0-9]{10}$/);
  r = await call("GET", "/api/pastilles/abcdefghjk"); assert.equal(r.status, 404);
  r = await call("GET", "/api/pastilles/" + pa + "/latest"); assert.equal(r.data.screen, "idle"); assert.equal(r.data.groups, 0);
  r = await call("PUT", "/api/pastilles/" + pa, { groups: [{ id: duo, n: "Adrien" }, { id: potes, n: "Adri" }, { id: "pasbon" }, { id: duo }], mode: "recent", tag: true });
  assert.equal(r.data.groups.length, 2); assert.deepEqual(r.data.groups.map((g) => g.slot), [1, 2]); assert.notEqual(r.data.groups[0].color, r.data.groups[1].color);
  r = await call("GET", "/api/pastilles/" + pa); assert.equal(r.data.groups[0].name, "Nous deux"); assert.equal(r.data.owner, "Adrien");
  // Un message dans chaque groupe : le plus récent passe devant, avec l'étiquette de son groupe.
  await call("POST", "/api/groups/" + duo + "/messages", { n: "Lou", m: "Tu rentres à quelle heure ?", img: png });
  const realNow = Date.now; let fake = realNow() + 1000; Date.now = () => fake;
  r = await call("POST", "/api/groups/" + potes + "/messages", { n: "Max", m: "Foot ce soir ?", img: png, gif }); const potesMsg = r.data;
  r = await call("GET", "/api/pastilles/" + pa + "/latest");
  assert.equal(r.data.screen, "message"); assert.equal(r.data.tag.name, "Les potes"); assert.equal(r.data.msg.id, 2 * 100000000 + potesMsg.id);
  assert.equal(r.data.msg.gif, 2 * 100000000 + potesMsg.gif); assert.equal(r.data.msgs.length, 2); assert.equal(r.data.msgs[1].tag.name, "Nous deux");
  // Les images passent par la pastille, avec le bon groupe.
  let mr = await worker.fetch(new Request("https://pastille.test/api/pastilles/" + pa + "/media/" + r.data.msg.gif), {}, ctx);
  assert.equal(mr.status, 200); assert.equal(mr.headers.get("content-type"), "image/gif");
  mr = await worker.fetch(new Request("https://pastille.test/api/pastilles/" + pa + "/media/" + (5 * 100000000 + 1)), {}, ctx); assert.equal(mr.status, 404);
  // « Chacun son tour » : les deux groupes se relaient toutes les 12 s.
  r = await call("PUT", "/api/pastilles/" + pa, { groups: [{ id: duo, n: "Adrien" }, { id: potes, n: "Adri" }], mode: "turn" });
  assert.equal(r.data.mode, "turn"); assert.deepEqual(r.data.groups.map((g) => g.slot), [1, 2], "les places ne bougent pas");
  const seen = new Set();
  for (let i = 0; i < 4; i++) { fake = Math.floor(realNow() / 12000) * 12000 + i * 12000 + 2000; seen.add((await call("GET", "/api/pastilles/" + pa + "/latest")).data.tag.name); }
  assert.deepEqual([...seen].sort(), ["Les potes", "Nous deux"]);
  // Groupe décoché : plus rien de lui, et plus d'étiquette quand il ne reste qu'un groupe.
  r = await call("PUT", "/api/pastilles/" + pa, { groups: [{ id: duo, n: "Adrien", on: false }, { id: potes, n: "Adri" }], mode: "recent" });
  r = await call("GET", "/api/pastilles/" + pa + "/latest"); assert.equal(r.data.tag, null); assert.equal(r.data.msgs.length, 1); assert.equal(r.data.groups, 1);
  // Étiquettes coupées
  r = await call("PUT", "/api/pastilles/" + pa, { groups: [{ id: duo, n: "Adrien" }, { id: potes, n: "Adri" }], tag: false });
  r = await call("GET", "/api/pastilles/" + pa + "/latest"); assert.equal(r.data.tag, null); assert.equal(r.data.msgs[0].tag, null);
  // Un rappel d'un groupe passe devant les messages de l'autre.
  r = await call("POST", "/api/groups/" + duo + "/reminders", { n: "Lou", text: "Arroser les plantes", rep: "once", time: "08:00" }); const rid2 = r.data.id;
  await call("POST", "/api/groups/" + duo + "/reminders/" + rid2 + "/test", {});
  r = await call("PUT", "/api/pastilles/" + pa, { tag: true });
  r = await call("GET", "/api/pastilles/" + pa + "/latest"); assert.equal(r.data.screen, "reminder"); assert.equal(r.data.tag.name, "Nous deux"); assert.equal(r.data.reminder.id, 100000000 + rid2);
  // Le groupe principal donne les réglages (son, repos…).
  await call("PUT", "/api/groups/" + potes + "/settings", { snd: "soft" });
  r = await call("PUT", "/api/pastilles/" + pa, { main: potes }); assert.equal(r.data.main, potes);
  r = await call("GET", "/api/pastilles/" + pa + "/latest"); assert.equal(r.data.snd, "soft");
  Date.now = realNow;
}
// ---------- Notifications ----------
{
  const sub = crypto.subtle, te = new TextEncoder();
  const u64 = (b) => Buffer.from(b).toString("base64url"), d64 = (s) => new Uint8Array(Buffer.from(s, "base64url"));
  const hm = async (k, d) => new Uint8Array(await sub.sign("HMAC", await sub.importKey("raw", k, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), d));
  const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
  // Un « téléphone » : sa clé et son secret, comme le donne pushManager.subscribe()
  const ua = await sub.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const uaPub = new Uint8Array(await sub.exportKey("raw", ua.publicKey)), auth = crypto.getRandomValues(new Uint8Array(16));
  const endpoint = "https://web.push.apple.com/QGuvx8ZK-abc";
  const sent = []; const realFetch = globalThis.fetch; let answer = 201;
  globalThis.fetch = async (url, init) => { if (String(url).startsWith("https://web.push.apple.com/")) { sent.push({ url, init }); return new Response(null, { status: answer }); } return realFetch(url, init); };
  async function open(init) {
    const b = new Uint8Array(init.body), salt = b.slice(0, 16), asPub = b.slice(21, 86), ct = b.slice(86);
    assert.equal(b[20], 65); assert.equal(new DataView(b.buffer, b.byteOffset).getUint32(16), 4096);
    const shared = new Uint8Array(await sub.deriveBits({ name: "ECDH", public: await sub.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []) }, ua.privateKey, 256));
    const ikm = await hm(await hm(auth, shared), cat(te.encode("WebPush: info\0"), uaPub, asPub, new Uint8Array([1])));
    const prk = await hm(salt, ikm);
    const cek = (await hm(prk, cat(te.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
    const nonce = (await hm(prk, cat(te.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);
    const pt = new Uint8Array(await sub.decrypt({ name: "AES-GCM", iv: nonce }, await sub.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), ct));
    assert.equal(pt[pt.length - 1], 2);
    // Signature VAPID vérifiée avec la clé publique du serveur
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(init.headers.authorization); assert.ok(m, "en-tête VAPID");
    const vk = await sub.importKey("raw", d64(m[4]), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    assert.ok(await sub.verify({ name: "ECDSA", hash: "SHA-256" }, vk, d64(m[3]), te.encode(m[1] + "." + m[2])), "signature valide");
    assert.equal(JSON.parse(Buffer.from(m[2], "base64url").toString()).aud, "https://web.push.apple.com");
    return JSON.parse(new TextDecoder().decode(pt.slice(0, -1)));
  }
  r = await call("POST", "/api/groups", { name: "Nous deux" }); const g = r.data.id;
  r = await call("GET", "/api/push/key"); assert.equal(d64(r.data.key).length, 65); const key1 = r.data.key;
  r = await call("GET", "/api/push/key"); assert.equal(r.data.key, key1, "toujours la même clé");
  r = await call("PUT", "/api/groups/" + g + "/push", { n: "Adrien", sub: { endpoint: "https://evil.example/x", keys: { p256dh: u64(uaPub), auth: u64(auth) } } }); assert.equal(r.status, 400, "seulement les vrais services de notification");
  r = await call("PUT", "/api/groups/" + g + "/push", { n: "Adrien", sub: { endpoint, keys: { p256dh: u64(uaPub), auth: u64(auth) } } }); assert.equal(r.status, 200);
  // Adrien écrit : pas de notification pour lui-même
  await call("POST", "/api/groups/" + g + "/messages", { n: "Adrien", m: "Coucou", img: png }); await new Promise((ok) => setTimeout(ok, 50));
  assert.equal(sent.length, 0);
  // Lou écrit : Adrien reçoit la notification, chiffrée et signée
  await call("POST", "/api/groups/" + g + "/messages", { n: "Lou", m: "Tu rentres à quelle heure ?", img: png }); await new Promise((ok) => setTimeout(ok, 50));
  assert.equal(sent.length, 1); let note = await open(sent[0].init);
  assert.deepEqual(note, { title: "Nous deux", body: "Lou : Tu rentres à quelle heure ?", tag: "msg-" + g, url: "/g/" + g });
  assert.equal(sent[0].init.headers["content-encoding"], "aes128gcm");
  // Sondage
  await call("POST", "/api/groups/" + g + "/poll", { n: "Lou", q: "Pizza ou sushi ?", opts: ["Pizza", "Sushi"] }); await new Promise((ok) => setTimeout(ok, 50));
  note = await open(sent[1].init); assert.equal(note.body, "Lou lance un sondage : Pizza ou sushi ?");
  // Rappel : l'alarme se règle sur l'heure du rappel, puis envoie la notification
  const obj = ns.get(g); let alarmAt = null; obj.ctx.storage.setAlarm = (t) => { alarmAt = t; };
  r = await call("POST", "/api/groups/" + g + "/reminders", { n: "Lou", text: "Arroser les plantes", rep: "day", time: "08:00" });
  assert.equal(alarmAt, r.data.next, "alarme à l'heure du rappel");
  { const realNow = Date.now; Date.now = () => r.data.next + 1000; await obj.alarm(); Date.now = realNow; }
  note = await open(sent[2].init); assert.equal(note.body, "Arroser les plantes"); assert.equal(note.title, "⏰ Nous deux");
  assert.ok(alarmAt > r.data.next, "alarme suivante : le lendemain");
  // Téléphone désinstallé (410) : l'abonnement est supprimé
  answer = 410; await call("POST", "/api/groups/" + g + "/messages", { n: "Lou", m: "Encore là ?", img: png }); await new Promise((ok) => setTimeout(ok, 50));
  answer = 201; const before = sent.length; await call("POST", "/api/groups/" + g + "/messages", { n: "Lou", m: "Allô ?", img: png }); await new Promise((ok) => setTimeout(ok, 50));
  assert.equal(sent.length, before, "plus d'envoi après un 410");
  r = await call("PUT", "/api/groups/" + g + "/push", { n: "Adrien", sub: { endpoint, keys: { p256dh: u64(uaPub), auth: u64(auth) } } });
  r = await call("DELETE", "/api/groups/" + g + "/push", { endpoint }); assert.equal(r.status, 200);
  await call("POST", "/api/groups/" + g + "/messages", { n: "Lou", m: "Toujours là ?", img: png }); await new Promise((ok) => setTimeout(ok, 50));
  assert.equal(sent.length, before, "désabonné");
  globalThis.fetch = realFetch;
}
r = await call("GET", "/nope"); assert.equal(r.status, 404);
console.log("API tests passed");
