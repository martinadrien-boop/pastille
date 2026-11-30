import { DurableObject } from "cloudflare:workers";

// Pastille : serveur des messages + app installable (web-app).
// Un groupe d'amis = un Durable Object avec sa petite base SQLite.

const MAX_GROUP = 30;
const MAX_NAME = 14;
const MAX_MSG = 80;
const ANIMS = ["ghost", "slide", "pop", "bounce", "shake", "confetti", "rain", "hearts"];
const MAX_IMG = 200 * 1024; // image du texte (PNG dessiné par le téléphone)
const MAX_SMALL = 120 * 1024; // petite image (repos, sondage)
const MAX_EMO = 30 * 1024; // emoji pour la pluie
const MAX_GIF = 1024 * 1024; // GIF animé, 1 Mo maximum (l'app le compresse avant)
const MAX_AV = 150 * 1024; // icône de profil (petit GIF de 72 × 72)
const STYLES = ["bubble", "pixel"];
const SOUNDS = ["off", "retro", "soft", "ghost"];
const COLORS = ["#2f7bf6", "#ff6a4d", "#8fd63a", "#ff6fb5", "#ffc928", "#3a3b3f"]; // couleur du boîtier
// Couleurs de bulle : une par personne et par groupe.
const BUBBLES = ["#0a84ff", "#5e5ce6", "#bf5af2", "#b4a7ff", "#ff2d92", "#ff6fb5", "#ff3b30", "#ff6a4d", "#ff9f0a", "#ffb38a",
  "#ffd60a", "#a8e10c", "#30d158", "#248a3d", "#63e6be", "#00c7be", "#64d2ff", "#a2845e", "#636366", "#f2f2f7"];
const WHO = ["both", "icon", "name"];
const IDLE_SHOW = ["all", "clock", "msgs"];
const IDLE_PER = [6, 10, 20];
const NEW_FOR = [30, 60, 180];
const REPEAT = ["once", "day", "week"];
const POLL_SHOW_MS = 60 * 60 * 1000; // un sondage fermé reste affiché 1 h
const POLL_MAX_MS = 24 * 60 * 60 * 1000; // un sondage se ferme tout seul après 24 h
const TZ = "Europe/Zurich";
// Une pastille peut afficher plusieurs groupes : couleur de l'étiquette de chaque groupe.
const TAGS = ["#ff6fb5", "#0a84ff", "#30d158", "#ff9f0a", "#bf5af2", "#00c7be", "#ffd60a", "#ff3b30"];
const MAX_PASTILLE_GROUPS = 9;
const SLOT = 100000000; // identifiants d'une pastille : numéro du groupe × 100 000 000 + identifiant dans le groupe
const TURN_MS = 12000; // « Chacun son tour » : un groupe toutes les 12 secondes

export class Group extends DurableObject {
  sql: any;

  constructor(ctx: any, env: any) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    const x = (q: string) => this.sql.exec(q);
    x("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)");
    x("CREATE TABLE IF NOT EXISTS msg (id INTEGER PRIMARY KEY AUTOINCREMENT, n TEXT, m TEXT, a TEXT, s TEXT, t INTEGER, img INTEGER, emo INTEGER, gif INTEGER, gw INTEGER, gh INTEGER)");
    x("CREATE TABLE IF NOT EXISTS media (id INTEGER PRIMARY KEY AUTOINCREMENT, mime TEXT, data BLOB)");
    x("CREATE TABLE IF NOT EXISTS people (n TEXT PRIMARY KEY, av INTEGER)");
    x("CREATE TABLE IF NOT EXISTS rem (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT, img INTEGER, rep TEXT, days TEXT, time TEXT, next INTEGER, active INTEGER, by TEXT, created INTEGER)");
    x("CREATE TABLE IF NOT EXISTS poll (id INTEGER PRIMARY KEY AUTOINCREMENT, q TEXT, opts TEXT, qimg INTEGER, oimg TEXT, by TEXT, created INTEGER, closed INTEGER)");
    x("CREATE TABLE IF NOT EXISTS vote (poll INTEGER, n TEXT, opt INTEGER, PRIMARY KEY (poll, n))");
    x("CREATE TABLE IF NOT EXISTS cd (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, date TEXT, img INTEGER, by TEXT, created INTEGER)");
    x("CREATE TABLE IF NOT EXISTS push (endpoint TEXT PRIMARY KEY, n TEXT, p256dh TEXT, auth TEXT, created INTEGER)");
    // Les groupes créés avec une ancienne version reçoivent les nouvelles colonnes.
    this.addColumn("msg", "av", "INTEGER");
    this.addColumn("msg", "lay", "TEXT");
    this.addColumn("msg", "imgs", "INTEGER");
    this.addColumn("people", "color", "TEXT");
    this.addColumn("people", "bday", "TEXT");
    this.addColumn("people", "bimg", "INTEGER");
  }

  addColumn(table: string, col: string, type: string) {
    try {
      this.sql.exec("SELECT " + col + " FROM " + table + " LIMIT 0");
    } catch {
      this.sql.exec("ALTER TABLE " + table + " ADD COLUMN " + col + " " + type);
    }
  }

  // ---------- Petites aides ----------
  read(k: string): string | null {
    const rows = this.sql.exec("SELECT v FROM meta WHERE k = ?", k).toArray();
    return rows.length ? String(rows[0].v) : null;
  }
  write(k: string, v: string) {
    this.sql.exec("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, v);
  }
  exists() { return !!this.read("name"); }

  addMedia(mime: string, data: ArrayBuffer | null): number | null {
    if (!data) return null;
    const row = this.sql.exec("INSERT INTO media (mime, data) VALUES (?, ?) RETURNING id", mime, data).one();
    return Number(row.id);
  }
  async media(id: number) {
    const rows = this.sql.exec("SELECT mime, data FROM media WHERE id = ?", id).toArray();
    return rows.length ? { mime: String(rows[0].mime), data: rows[0].data } : null;
  }
  cleanMedia() {
    // Une condition par colonne : Cloudflare refuse une seule requête avec trop de UNION
    // (« too many terms in compound SELECT »).
    const cols: [string, string][] = [["msg", "img"], ["msg", "emo"], ["msg", "gif"], ["msg", "av"], ["msg", "imgs"],
      ["people", "av"], ["people", "bimg"], ["rem", "img"], ["poll", "qimg"], ["cd", "img"]];
    const used = cols.map(([t, c]) => " AND id NOT IN (SELECT " + c + " FROM " + t + " WHERE " + c + " IS NOT NULL)").join("");
    const pollImgs = this.sql.exec("SELECT oimg FROM poll").toArray().flatMap((r: any) => parseIds(r.oimg));
    const keep = pollImgs.length ? " AND id NOT IN (" + pollImgs.map(Number).join(",") + ")" : "";
    this.sql.exec("DELETE FROM media WHERE 1 = 1" + used + keep);
  }

  // ---------- Groupe ----------
  async create(name: string): Promise<boolean> {
    if (this.exists()) return false;
    this.write("name", name);
    this.write("color", COLORS[0]);
    this.write("snd", "retro");
    this.write("night", "1");
    this.write("created", String(Date.now()));
    return true;
  }

  members() {
    return this.sql.exec("SELECT n, av, color, bday, bimg FROM people ORDER BY rowid").toArray()
      .map((r: any) => ({ n: String(r.n), av: num(r.av), color: r.color ? String(r.color) : null, bday: r.bday ? String(r.bday) : null, bimg: num(r.bimg) }));
  }

  idle() {
    return {
      show: this.read("idleShow") || "all",
      count: Number(this.read("idleCount") || 3),
      per: Number(this.read("idlePer") || 10),
      times: this.read("idleTimes") !== "0",
      newFor: Number(this.read("newFor") || 60),
    };
  }

  async info() {
    const name = this.read("name");
    if (!name) return null;
    return {
      name,
      color: this.read("color") || COLORS[0],
      snd: this.read("snd") || "retro",
      night: this.read("night") !== "0",
      who: this.read("who") || "both",
      city: this.read("city") || "",
      idle: this.idle(),
      members: this.members(),
    };
  }

  async settings(p: any) {
    if (!this.exists()) return null;
    if (COLORS.includes(p.color)) this.write("color", p.color);
    if (SOUNDS.includes(p.snd)) this.write("snd", p.snd);
    if (typeof p.night === "boolean") this.write("night", p.night ? "1" : "0");
    if (WHO.includes(p.who)) this.write("who", p.who);
    if (typeof p.city === "string") {
      const c = clean(p.city, 40);
      if (c !== (this.read("city") || "")) { this.write("city", c); this.write("geo", ""); this.write("wx", ""); }
    }
    const i = p.idle || {};
    if (IDLE_SHOW.includes(i.show)) this.write("idleShow", i.show);
    if (i.count === 1 || i.count === 3) this.write("idleCount", String(i.count));
    if (IDLE_PER.includes(i.per)) this.write("idlePer", String(i.per));
    if (typeof i.times === "boolean") this.write("idleTimes", i.times ? "1" : "0");
    if (NEW_FOR.includes(i.newFor)) this.write("newFor", String(i.newFor));
    return this.info();
  }

  // Ta couleur de bulle dans ce groupe : une couleur ne peut être prise que par une personne.
  // bday : « MM-JJ », "" pour l'effacer, undefined pour ne pas y toucher. bimg : la carte d'anniversaire dessinée par le téléphone.
  async member(n: string, color: string | null, bday?: string, bimg?: ArrayBuffer | null) {
    if (!this.exists()) return null;
    if (color) {
      const taken = this.sql.exec("SELECT n FROM people WHERE color = ? AND n != ?", color, n).toArray();
      if (taken.length) return { error: "Cette couleur est déjà prise par " + taken[0].n + ".", taken: String(taken[0].n) };
    }
    this.sql.exec("INSERT INTO people (n, color) VALUES (?, ?) ON CONFLICT(n) DO UPDATE SET color = COALESCE(excluded.color, people.color)", n, color);
    if (bday !== undefined) {
      const img = bday ? this.addMedia("image/png", bimg || null) : null;
      this.sql.exec("UPDATE people SET bday = ?, bimg = ? WHERE n = ?", bday || null, img, n);
      this.cleanMedia();
    }
    return { members: this.members() };
  }

  // ---------- Comptes à rebours ----------
  countdowns(now: number) {
    const today = zurichDay(now);
    const old = this.sql.exec("SELECT id, date FROM cd").toArray().filter((r: any) => dayNumber(String(r.date)) < today);
    for (const r of old) this.sql.exec("DELETE FROM cd WHERE id = ?", r.id);
    if (old.length) this.cleanMedia();
    return this.sql.exec("SELECT * FROM cd ORDER BY date, id").toArray().map((r: any) => ({
      id: Number(r.id), title: String(r.title), date: String(r.date), img: num(r.img), by: String(r.by || ""), days: dayNumber(String(r.date)) - today,
    }));
  }
  async listCountdowns() { return this.exists() ? this.countdowns(Date.now()) : null; }
  async addCountdown(c: { title: string; date: string; img: ArrayBuffer | null; by: string }) {
    if (!this.exists()) return null;
    if (dayNumber(c.date) < zurichDay(Date.now())) return { error: "Cette date est déjà passée." };
    if (this.sql.exec("SELECT COUNT(*) AS n FROM cd").one().n >= 10) return { error: "10 comptes à rebours maximum." };
    const img = this.addMedia("image/png", c.img);
    this.sql.exec("INSERT INTO cd (title, date, img, by, created) VALUES (?, ?, ?, ?, ?)", c.title, c.date, img, c.by, Date.now());
    return { countdowns: this.countdowns(Date.now()) };
  }
  async deleteCountdown(id: number) {
    if (!this.exists()) return null;
    this.sql.exec("DELETE FROM cd WHERE id = ?", id);
    this.cleanMedia();
    return { countdowns: this.countdowns(Date.now()) };
  }

  async setAvatar(n: string, data: ArrayBuffer | null) {
    if (!this.exists()) return null;
    const av = this.addMedia("image/gif", data);
    this.sql.exec("INSERT INTO people (n, av) VALUES (?, ?) ON CONFLICT(n) DO UPDATE SET av = excluded.av", n, av);
    this.cleanMedia();
    return { n, av };
  }

  // ---------- Messages ----------
  async post(p: Post) {
    if (!this.exists()) return null;
    const t = Date.now();
    const img = this.addMedia("image/png", p.img);
    const imgs = this.addMedia("image/png", p.imgs);
    const emo = this.addMedia("image/png", p.emo);
    const gif = this.addMedia("image/gif", p.gif);
    const who = this.sql.exec("SELECT av FROM people WHERE n = ?", p.n).toArray();
    const av = who.length && who[0].av !== null ? Number(who[0].av) : null;
    const lay = p.lay ? JSON.stringify(p.lay) : null;
    const row = this.sql
      .exec(
        "INSERT INTO msg (n, m, a, s, t, img, emo, gif, gw, gh, av, lay, imgs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
        p.n, p.m, p.a, p.s, t, img, emo, gif, p.gw, p.gh, av, lay, imgs
      )
      .one();
    // On garde les 200 derniers messages, et seulement les images encore utilisées.
    this.sql.exec("DELETE FROM msg WHERE id NOT IN (SELECT id FROM msg ORDER BY id DESC LIMIT 200)");
    this.cleanMedia();
    return shape({ id: row.id, n: p.n, m: p.m, a: p.a, s: p.s, t, img, emo, gif, gw: p.gw, gh: p.gh, av, lay, imgs });
  }

  async list(since: number) {
    if (!this.exists()) return null;
    return this.sql
      .exec("SELECT id, n, m, a, s, t, img, emo, gif, gw, gh, av, lay, imgs FROM msg WHERE id > ? ORDER BY id DESC LIMIT 30", since)
      .toArray()
      .map(shape);
  }

  // ---------- Rappels ----------
  tick(now: number) {
    const due = this.sql.exec("SELECT id, text, rep, days, time, next FROM rem WHERE next IS NOT NULL AND next <= ?", now).toArray();
    for (const r of due) {
      const next = r.rep === "once" ? null : nextTime(String(r.rep), parseDays(r.days), String(r.time), now);
      this.sql.exec("UPDATE rem SET active = ?, next = ? WHERE id = ?", Number(r.next), next, r.id);
    }
    // Les rappels qui viennent de s'allumer partent en notification (par l'alarme, juste après).
    if (due.length) {
      const pending = JSON.parse(this.read("pendingRem") || "[]").concat(due.map((r: any) => String(r.text))).slice(-5);
      this.write("pendingRem", JSON.stringify(pending));
      this.schedule(now);
    }
  }
  // Réveille l'objet à l'heure du prochain rappel, même si aucune pastille ne demande rien.
  schedule(asap?: number) {
    const st: any = (this as any).ctx && (this as any).ctx.storage;
    if (!st || !st.setAlarm) return;
    const row = this.sql.exec("SELECT MIN(next) AS t FROM rem WHERE next IS NOT NULL").toArray()[0];
    const t = asap !== undefined ? asap : row && row.t !== null ? Number(row.t) : null;
    if (t !== null) st.setAlarm(t);
  }
  async alarm() {
    const now = Date.now();
    this.tick(now);
    const pending: string[] = JSON.parse(this.read("pendingRem") || "[]");
    this.write("pendingRem", "[]");
    for (const text of pending) await this.notify({ title: "⏰ " + (this.read("name") || "Pastille"), body: text, tag: "rem" }, "");
    this.schedule();
  }

  // ---------- Notifications ----------
  async pushAdd(gid: string, n: string, sub: { endpoint: string; p256dh: string; auth: string }, vapid: any) {
    if (!this.exists()) return null;
    this.write("gid", gid);
    this.write("vapid", JSON.stringify(vapid));
    this.sql.exec("INSERT INTO push (endpoint, n, p256dh, auth, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET n = excluded.n, p256dh = excluded.p256dh, auth = excluded.auth",
      sub.endpoint, n, sub.p256dh, sub.auth, Date.now());
    return { ok: true };
  }
  async pushRemove(endpoint: string) {
    if (!this.exists()) return null;
    this.sql.exec("DELETE FROM push WHERE endpoint = ?", endpoint);
    return { ok: true };
  }
  // Envoie une notification à tout le groupe, sauf à « sauf » (celui qui vient d'écrire).
  async notify(p: { title: string; body: string; tag: string }, sauf: string) {
    const v = this.read("vapid");
    if (!v) return 0;
    const vapid = JSON.parse(v), gid = this.read("gid") || "";
    const subs = this.sql.exec("SELECT endpoint, n, p256dh, auth FROM push").toArray().filter((r: any) => String(r.n) !== sauf);
    const payload = JSON.stringify({ title: p.title || this.read("name") || "Pastille", body: p.body, tag: p.tag + "-" + gid, url: gid ? "/g/" + gid : "/" });
    let sent = 0;
    await Promise.all(subs.map(async (r: any) => {
      try {
        const st = await sendPush({ endpoint: String(r.endpoint), p256dh: String(r.p256dh), auth: String(r.auth) }, payload, vapid);
        if (st === 404 || st === 410) this.sql.exec("DELETE FROM push WHERE endpoint = ?", r.endpoint); else if (st < 300) sent++;
      } catch { /* téléphone injoignable : on réessaiera au prochain message */ }
    }));
    return sent;
  }
  // La clé du serveur pour les notifications (objet « config », créée une seule fois).
  async vapidKey() {
    let v = this.read("vapidMain");
    if (!v) { v = JSON.stringify(await makeVapid()); this.write("vapidMain", v); }
    return JSON.parse(v);
  }
  async reminders() {
    if (!this.exists()) return null;
    this.tick(Date.now());
    return this.sql.exec("SELECT * FROM rem ORDER BY COALESCE(active, 0) DESC, next").toArray().map(remShape);
  }
  async addReminder(r: { text: string; img: ArrayBuffer | null; rep: string; days: number[]; time: string; by: string }) {
    if (!this.exists()) return null;
    const now = Date.now();
    const next = nextTime(r.rep, r.days, r.time, now);
    const img = this.addMedia("image/png", r.img);
    const row = this.sql.exec(
      "INSERT INTO rem (text, img, rep, days, time, next, active, by, created) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?) RETURNING *",
      r.text, img, r.rep, r.days.join(","), r.time, next, r.by, now
    ).one();
    this.schedule();
    return remShape(row);
  }
  async reminderAction(id: number, action: "done" | "test" | "delete") {
    if (!this.exists()) return null;
    const rows = this.sql.exec("SELECT * FROM rem WHERE id = ?", id).toArray();
    if (!rows.length) return { error: "Rappel introuvable." };
    const r = rows[0];
    if (action === "delete" || (action === "done" && r.rep === "once" && r.next === null)) this.sql.exec("DELETE FROM rem WHERE id = ?", id);
    else if (action === "done") this.sql.exec("UPDATE rem SET active = NULL WHERE id = ?", id);
    else this.sql.exec("UPDATE rem SET active = ? WHERE id = ?", Date.now(), id);
    this.cleanMedia();
    return { ok: true, reminders: await this.reminders() };
  }

  // ---------- Sondages ----------
  colors() {
    const m: Record<string, string | null> = {};
    for (const p of this.members()) m[p.n] = p.color;
    return m;
  }
  pollShape(row: any) {
    const opts = JSON.parse(row.opts || "[]") as string[];
    const votes = this.sql.exec("SELECT n, opt FROM vote WHERE poll = ? ORDER BY rowid", row.id).toArray();
    const col = this.colors();
    const counts = opts.map((_, i) => votes.filter((v: any) => Number(v.opt) === i).length);
    return {
      id: Number(row.id), q: String(row.q), opts, by: String(row.by), byColor: col[String(row.by)] || null, created: Number(row.created),
      closed: row.closed === null ? null : Number(row.closed),
      qimg: num(row.qimg), oimg: parseIds(row.oimg),
      counts, voters: votes.map((v: any) => ({ n: String(v.n), opt: Number(v.opt), color: col[String(v.n)] || null })),
    };
  }
  currentPoll(now: number) {
    this.sql.exec("UPDATE poll SET closed = created + ? WHERE closed IS NULL AND created + ? < ?", POLL_MAX_MS, POLL_MAX_MS, now);
    const rows = this.sql.exec("SELECT * FROM poll ORDER BY id DESC LIMIT 1").toArray();
    if (!rows.length) return null;
    const r = rows[0];
    if (r.closed !== null && Number(r.closed) + POLL_SHOW_MS < now) return null;
    return this.pollShape(r);
  }
  async poll() {
    if (!this.exists()) return null;
    return { poll: this.currentPoll(Date.now()) };
  }
  async addPoll(p: { q: string; opts: string[]; by: string; qimg: ArrayBuffer | null; oimg: (ArrayBuffer | null)[] }) {
    if (!this.exists()) return null;
    const now = Date.now();
    this.sql.exec("UPDATE poll SET closed = ? WHERE closed IS NULL", now);
    const qimg = this.addMedia("image/png", p.qimg);
    const oimg = p.oimg.map((d) => this.addMedia("image/png", d));
    const row = this.sql.exec("INSERT INTO poll (q, opts, qimg, oimg, by, created, closed) VALUES (?, ?, ?, ?, ?, ?, NULL) RETURNING *",
      p.q, JSON.stringify(p.opts), qimg, JSON.stringify(oimg), p.by, now).one();
    // On garde les 20 derniers sondages.
    this.sql.exec("DELETE FROM vote WHERE poll NOT IN (SELECT id FROM poll ORDER BY id DESC LIMIT 20)");
    this.sql.exec("DELETE FROM poll WHERE id NOT IN (SELECT id FROM poll ORDER BY id DESC LIMIT 20)");
    this.cleanMedia();
    return { poll: this.pollShape(row) };
  }
  async pollAction(id: number, action: "vote" | "close", n: string, opt: number) {
    if (!this.exists()) return null;
    const rows = this.sql.exec("SELECT * FROM poll WHERE id = ?", id).toArray();
    if (!rows.length) return { error: "Sondage introuvable." };
    const r = rows[0];
    if (action === "close") { if (r.closed === null) this.sql.exec("UPDATE poll SET closed = ? WHERE id = ?", Date.now(), id); }
    else {
      if (r.closed !== null) return { error: "Ce sondage est terminé." };
      const opts = JSON.parse(r.opts || "[]");
      if (!(opt >= 0 && opt < opts.length)) return { error: "Réponse invalide." };
      this.sql.exec("INSERT INTO vote (poll, n, opt) VALUES (?, ?, ?) ON CONFLICT(poll, n) DO UPDATE SET opt = excluded.opt", id, n, opt);
    }
    return { poll: this.pollShape(this.sql.exec("SELECT * FROM poll WHERE id = ?", id).one()) };
  }

  // ---------- Météo (Open-Meteo, gratuit et sans clé) ----------
  async weather(now: number) {
    const city = this.read("city");
    if (!city) return null;
    const cached = this.read("wx");
    const at = Number(this.read("wxAt") || 0);
    if (cached && now - at < 30 * 60 * 1000) return JSON.parse(cached);
    try {
      let geo = this.read("geo");
      if (!geo) {
        const g: any = await (await fetch("https://geocoding-api.open-meteo.com/v1/search?count=1&language=fr&name=" + encodeURIComponent(city))).json();
        const r = g && g.results && g.results[0];
        if (!r) return null;
        geo = JSON.stringify({ lat: r.latitude, lon: r.longitude, name: r.name });
        this.write("geo", geo);
      }
      const p = JSON.parse(geo);
      const f: any = await (await fetch("https://api.open-meteo.com/v1/forecast?latitude=" + p.lat + "&longitude=" + p.lon +
        "&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1")).json();
      const wx = {
        city: p.name, temp: Math.round(f.current.temperature_2m), code: Number(f.current.weather_code),
        icon: wxIcon(Number(f.current.weather_code), f.current.is_day !== 0),
        min: Math.round(f.daily.temperature_2m_min[0]), max: Math.round(f.daily.temperature_2m_max[0]),
      };
      this.write("wx", JSON.stringify(wx));
      this.write("wxAt", String(now));
      return wx;
    } catch {
      return cached ? JSON.parse(cached) : null;
    }
  }

  // ---------- Une pastille à plusieurs groupes (objet à part, nommé « pastille:<code> ») ----------
  async pastilleCreate(owner: string) {
    if (this.read("pastille")) return false;
    this.write("pastille", JSON.stringify({ owner, groups: [], mode: "recent", tag: true, main: null, created: Date.now() }));
    return true;
  }
  async pastilleGet() {
    const v = this.read("pastille");
    return v ? JSON.parse(v) : null;
  }
  async pastilleSet(cfg: any) {
    if (!this.read("pastille")) return null;
    this.write("pastille", JSON.stringify(cfg));
    return cfg;
  }

  // ---------- Ce que la pastille doit afficher ----------
  // « moi » : le prénom du propriétaire de la pastille (il ne voit pas son propre anniversaire).
  async latest(moi = "") {
    const info = await this.info();
    if (!info) return null;
    const now = Date.now();
    this.tick(now);
    const rem = this.sql.exec("SELECT * FROM rem WHERE active IS NOT NULL ORDER BY active DESC LIMIT 1").toArray();
    const reminder = rem.length ? remShape(rem[0]) : null;
    const poll = this.currentPoll(now);
    const msgs = (await this.list(0)) || [];
    const idle = this.idle();
    const msg = msgs[0] || null;
    const md = zurichMonthDay(now);
    const bday = info.members.find((m: any) => m.bday === md && m.n !== moi) || null;
    let screen = "idle";
    if (reminder) screen = "reminder";
    else if (poll && (poll.closed === null || !msg || msg.t < poll.closed)) screen = "poll";
    else if (msg && now - msg.t < idle.newFor * 60 * 1000) screen = "message";
    else if (bday) screen = "birthday";
    const col = this.colors();
    return {
      screen, now,
      msg, reminder, poll,
      msgs: msgs.slice(0, idle.count).map((m: any) => ({ id: m.id, n: m.n, t: m.t, imgs: m.imgs, color: col[m.n] || null })),
      countdowns: this.countdowns(now).slice(0, 3),
      birthday: bday ? { n: bday.n, color: bday.color, img: bday.bimg } : null,
      weather: info.city && screen === "idle" && idle.show !== "msgs" ? await this.weather(now) : null,
      snd: info.snd, night: info.night, color: info.color, who: info.who, idle,
    };
  }
}

type Post = {
  n: string; m: string; a: string; s: string;
  img: ArrayBuffer | null; imgs: ArrayBuffer | null; emo: ArrayBuffer | null; gif: ArrayBuffer | null;
  gw: number | null; gh: number | null; lay: any;
};

const num = (x: any) => (x === null || x === undefined ? null : Number(x));
function shape(r: any) {
  let lay = null;
  try { lay = r.lay ? JSON.parse(r.lay) : null; } catch { lay = null; }
  return {
    id: Number(r.id), n: r.n, m: r.m, a: r.a, s: r.s, t: Number(r.t),
    img: num(r.img), emo: num(r.emo), gif: num(r.gif), gw: num(r.gw), gh: num(r.gh), av: num(r.av),
    imgs: num(r.imgs), lay,
  };
}
function remShape(r: any) {
  return {
    id: Number(r.id), text: String(r.text), img: num(r.img), rep: String(r.rep), days: parseDays(r.days), time: String(r.time),
    next: num(r.next), active: num(r.active), by: String(r.by || ""),
  };
}
function parseDays(s: any): number[] { return String(s || "").split(",").filter((x) => x !== "").map(Number).filter((d) => d >= 0 && d <= 6); }
function parseIds(s: any): number[] { try { return (JSON.parse(String(s || "[]")) as any[]).filter((x) => x !== null).map(Number); } catch { return []; } }

// Position du texte, de l'icône et du GIF sur l'écran 820 × 320, calculée par le téléphone.
function cleanLayout(x: any) {
  if (!x || typeof x !== "object") return null;
  const n = (v: any, lo: number, hi: number) => (typeof v === "number" && isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v))) : null);
  const out: any = {};
  for (const k of ["tx", "ty", "bx", "by", "bw", "bh", "ax", "ay", "gx", "gy"]) { const v = n(x[k], -820, 820); if (v !== null) out[k] = v; }
  return Object.keys(out).length ? out : null;
}

// ---------- Heures des rappels (heure suisse) ----------
function zoneOffset(utc: number): number {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p: any = {};
  for (const x of f.formatToParts(new Date(utc))) p[x.type] = x.value;
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUtc - Math.floor(utc / 1000) * 1000;
}
function localToUtc(y: number, mo: number, d: number, h: number, mi: number): number {
  const guess = Date.UTC(y, mo, d, h, mi);
  let utc = guess - zoneOffset(guess);
  const off2 = zoneOffset(utc);
  if (guess - off2 !== utc) utc = guess - off2;
  return utc;
}
// Prochaine fois où le rappel doit s'afficher, après « after ». Jours : 0 = lundi … 6 = dimanche.
function nextTime(rep: string, days: number[], time: string, after: number): number | null {
  const [h, mi] = time.split(":").map(Number);
  const local = new Date(after + zoneOffset(after));
  for (let i = 0; i <= 8; i++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + i));
    const wd = (day.getUTCDay() + 6) % 7;
    if (rep === "week" && !days.includes(wd)) continue;
    const t = localToUtc(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), h, mi);
    if (t > after) return t;
  }
  return null;
}

// Jour d'aujourd'hui en Suisse : numéro du jour, et « MM-JJ » pour les anniversaires.
function zurichDay(now: number): number {
  const l = new Date(now + zoneOffset(now));
  return Math.floor(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate()) / 86400000);
}
function zurichMonthDay(now: number): string {
  const l = new Date(now + zoneOffset(now));
  return String(l.getUTCMonth() + 1).padStart(2, "0") + "-" + String(l.getUTCDate()).padStart(2, "0");
}
function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

// Code météo (WMO) → petite icône dessinée sur la pastille.
function wxIcon(code: number, day: boolean): string {
  if (code === 0) return day ? "sun" : "moon";
  if (code <= 2) return day ? "partly" : "cloud";
  if (code === 3) return "cloud";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "rain";
}

// Décode une image envoyée en base64 et vérifie que c'est bien un PNG ou un GIF.
function media(x: unknown, kind: "png" | "gif", max: number): ArrayBuffer | null | "bad" {
  if (x === undefined || x === null || x === "") return null;
  if (typeof x !== "string" || x.length > Math.ceil((max * 4) / 3) + 8) return "bad";
  let bytes: Uint8Array;
  try {
    bytes = b64(x.replace(/^data:[^,]*,/, ""));
  } catch {
    return "bad";
  }
  if (bytes.length > max || bytes.length < 16) return "bad";
  const head = String.fromCharCode(...bytes.slice(0, 6));
  if (kind === "png" && !(bytes[0] === 0x89 && head.slice(1, 4) === "PNG")) return "bad";
  if (kind === "gif" && head !== "GIF87a" && head !== "GIF89a") return "bad";
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function clean(x: unknown, max: number): string {
  const s = String(x ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return Array.from(s).slice(0, max).join("");
}

function newId(): string {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const b = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(b, (x) => abc[x % abc.length]).join("");
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
    },
  });
}


// ---------- Pastille à plusieurs groupes ----------
// Chaque groupe garde une « place » fixe (1 à 9) : les identifiants des images et des messages
// deviennent place × 100 000 000 + identifiant, pour que la pastille ne mélange jamais deux groupes.
const MEDIA_KEYS = new Set(["img", "emo", "gif", "av", "imgs", "qimg", "bimg"]);
function renumber(x: any, k: number): any {
  if (Array.isArray(x)) return x.map((v) => renumber(v, k));
  if (!x || typeof x !== "object") return x;
  const out: any = {};
  for (const key of Object.keys(x)) {
    const v = x[key];
    if ((MEDIA_KEYS.has(key) || key === "id") && typeof v === "number") out[key] = k * SLOT + v;
    else if (key === "oimg" && Array.isArray(v)) out[key] = v.map((o: any) => (typeof o === "number" ? k * SLOT + o : o));
    else if (key === "lay" || key === "weather" || key === "idle") out[key] = v;
    else out[key] = renumber(v, k);
  }
  return out;
}

// Nettoie les réglages envoyés par l'app, en gardant la place de chaque groupe déjà présent.
function cleanPastille(old: any, b: any) {
  const list = Array.isArray(b.groups) ? b.groups.slice(0, MAX_PASTILLE_GROUPS) : (old.groups || []);
  const groups: any[] = [];
  const used = new Set<number>();
  for (const g of list) {
    const id = String(g && g.id || "");
    if (!/^[a-z0-9]{10}$/.test(id) || groups.some((x) => x.id === id)) continue;
    const prev = (old.groups || []).find((x: any) => x.id === id);
    groups.push({
      id, slot: prev ? prev.slot : 0,
      n: clean(g.n, MAX_NAME),
      on: g.on !== false,
      color: TAGS.includes(g.color) ? g.color : (prev ? prev.color : null),
    });
    if (prev) used.add(prev.slot);
  }
  for (const g of groups) {
    if (g.slot) continue;
    let k = 1; while (used.has(k)) k++;
    g.slot = k; used.add(k);
  }
  groups.forEach((g, i) => { if (!g.color) g.color = TAGS.find((c) => !groups.some((x) => x.color === c)) || TAGS[i % TAGS.length]; });
  const wanted = b.main === undefined ? old.main : b.main;
  const main = groups.some((g) => g.id === wanted) ? wanted : null;
  return {
    owner: b.owner === undefined ? old.owner : clean(b.owner, MAX_NAME),
    groups,
    mode: b.mode === "turn" ? "turn" : b.mode === "recent" ? "recent" : old.mode || "recent",
    tag: b.tag === undefined ? old.tag !== false : !!b.tag,
    main, created: old.created,
  };
}

// Mélange ce que chaque groupe veut afficher, avec les mêmes priorités qu'un seul groupe :
// rappel, puis sondage, puis nouveau message, puis anniversaire, puis écran de repos.
function mergeLatest(cfg: any, results: any[], now: number) {
  const live = results.filter((r) => r.data);
  if (!live.length) return null;
  const main = live.find((r) => r.g.id === cfg.main) || live[0];
  const tags = cfg.tag !== false && live.length > 1;
  const tagOf = (r: any) => (tags ? { name: r.name, color: r.g.color } : null);
  let src: any = null, screen = "idle";
  const rems = live.filter((r) => r.data.reminder);
  const polls = live.filter((r) => r.data.screen === "poll");
  const news = live.filter((r) => r.data.screen === "message").sort((a, b) => b.data.msg.t - a.data.msg.t);
  if (rems.length) { src = rems.sort((a, b) => (b.data.reminder.active || 0) - (a.data.reminder.active || 0))[0]; screen = "reminder"; }
  else if (polls.length) { src = polls.sort((a, b) => b.data.poll.created - a.data.poll.created)[0]; screen = "poll"; }
  else if (news.length) { src = cfg.mode === "turn" ? news[Math.floor(now / TURN_MS) % news.length] : news[0]; screen = "message"; }
  else { const b = live.find((r) => r.data.screen === "birthday"); if (b) { src = b; screen = "birthday"; } }
  const newest = live.filter((r) => r.data.msg).sort((a, b) => b.data.msg.t - a.data.msg.t)[0] || null;
  const msgFrom = screen === "message" ? src : newest;
  const idle = main.data.idle;
  const msgs = live.flatMap((r) => (r.data.msgs || []).map((m: any) => Object.assign({}, m, { tag: tagOf(r) })))
    .sort((a: any, b: any) => b.t - a.t).slice(0, idle.count);
  const countdowns = live.flatMap((r) => r.data.countdowns || []).sort((a: any, b: any) => a.days - b.days).slice(0, 3);
  const weather = live.map((r) => r.data.weather).find((w) => w) || null;
  return {
    screen, now,
    msg: msgFrom ? msgFrom.data.msg : null,
    reminder: screen === "reminder" ? src.data.reminder : null,
    poll: screen === "poll" ? src.data.poll : null,
    birthday: screen === "birthday" ? src.data.birthday : null,
    tag: src && screen !== "idle" ? tagOf(src) : null,
    msgs, countdowns,
    weather: screen === "idle" && idle.show !== "msgs" ? weather : null,
    snd: main.data.snd, night: main.data.night, color: main.data.color,
    who: (src || main).data.who, idle,
    groups: live.length,
  };
}


// ---------- Notifications (Web Push, sans service extérieur) ----------
// Chaque message est chiffré pour le téléphone (RFC 8291) et signé avec la clé du serveur (VAPID, RFC 8292).
const PUSH_HOSTS = ["push.apple.com", "googleapis.com", "mozilla.com", "notify.windows.com"];
const enc = new TextEncoder();
function b64u(bytes: Uint8Array): string {
  let s = ""; for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64u(s: string): Uint8Array {
  const t = s.replace(/-/g, "+").replace(/_/g, "/"); const pad = t + "===".slice((t.length + 3) % 4);
  const bin = atob(pad); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out;
}
function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}
async function makeVapid() {
  const kp: any = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey) as ArrayBuffer);
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  return { pub: b64u(pub), jwk };
}
function pushHostOk(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && endpoint.length < 1200 && PUSH_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith("." + h));
  } catch { return false; }
}
// Chiffre « payload » pour un abonnement, et l'envoie. Renvoie le code HTTP du service de notifications.
async function sendPush(sub: { endpoint: string; p256dh: string; auth: string }, payload: string, vapid: { pub: string; jwk: any }): Promise<number> {
  const uaPub = unb64u(sub.p256dh), auth = unb64u(sub.auth);
  const eph: any = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey } as any, eph.privateKey, 256));
  const prkKey = await hmac(auth, shared);
  const ikm = await hmac(prkKey, concat(enc.encode("WebPush: info\0"), uaPub, asPub, new Uint8Array([1])));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat(enc.encode(payload), new Uint8Array([2]))));
  const head = new Uint8Array(21); head.set(salt, 0); new DataView(head.buffer).setUint32(16, 4096); head[20] = 65;
  const body = concat(head, asPub, ct);
  // Signature VAPID (JWT ES256)
  const aud = new URL(sub.endpoint).origin;
  const jwtHead = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const jwtBody = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "mailto:pastille@example.com" })));
  const key = await crypto.subtle.importKey("jwk", vapid.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(jwtHead + "." + jwtBody)));
  const r = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: "86400", urgency: "high",
      authorization: "vapid t=" + jwtHead + "." + jwtBody + "." + b64u(sig) + ", k=" + vapid.pub,
    },
    body,
  });
  return r.status;
}

async function body(req: Request): Promise<any> {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

function b64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const ICONS: Record<string, string> = {
  "/apple-touch-icon.png": "iVBORw0KGgoAAAANSUhEUgAAALQAAAC0CAIAAACyr5FlAAAQEUlEQVR4Xu2de5BW5X3Hf8/lnPPe95V3lyQsyK6IqIsoYRuDiRE70+llcIYyTlpLiaNJrLZj/aMJkzaTTqNDpyopTW2Vmth2YgJJpkkg2rT1MioNUKqOSFwLQWQFVyLLZXffd9/LOc+l85yzwC6wdZ/zXthtfp/Zvw6X97zP+Z7Pc3+WXPvlMiDIhaBYLMhkYDgQDAdiD5oDQXMg9qA5EDQHYg+aA0FzIPagORA0B2IPmgNBcyD2oDkQNAdiD5oDQXMg9qA5EDQHYg+aA0FzIPagORA0B2IPmgNBcyD2oDkQNAdiD5oDQXMg9qA5EDQHYg+aA0FzIPagORA0B2IPmgNBcyD2oDkQNAdiD5oDQXMg9qA5EDQHYg+aA0FzIPagORA0B2IPmgNBcyD2oDkQNAdiD5oDQXMg9qA5EDQHYg+aA0FzIPagORA0B2IPmgNBcyD2oDmQSeFNKhsCQEj406QPQAA0gNbhT3NKo/HhoGEmAgk1H4TSUjXnxhEARoFT4jngMBMR1eiMNDIchJhkjNYgkLo9Q66aQxd9hM7JEw3ojwYTFel7Q3r/UdU/qI6XtMNI2jP50I2LSMPCwSj4AkZresk8uvYTzg0L2UfyWKW0gqNDeucB+eQOsfeISnvE5dAoW5Nrv1yu/xtwBiMV6MjCF37LXXkdc9jYfymkVsrYjoQVJNIQosIkAJRSzsbewEDC03vkhp/4g0XIJUHIBnxUA8LBGZwahd5u+vDvupcWzL1KBVpL0MD56ZggzUEICaaRx1jY7zx8Qn/xu/4rh9Ql6Qbko95wcApDFVjWRb/5WTebIEICo8YWjJlYVCqVvr6+YrFEKUV3NA6ilMpmMz09Pclk0ryNUlJKpSKcQbGqP/eE/2q/yidB1NcbqCscjEKxCj2d9Ft3udkkUQoI0YQYebzwwgtPPvnt7dv/s7+/X8qgceWCjMGY09XV9alP3bh27e/ffPPNpmdrIJRCsaI/87jfN6CyibraH/HDQYj5YI/Dlj9MXP4hIhVQogihxWLxK1/580ceeUQpSSn3PC+KC9JYtNa1Wk0pQSm79957H3jg/mw2q7VSmjIKb72vb3u0WhPmBY7df4kfDk7heEn/2S3uXTdzoYCZHisMDQ2tXHnLzp07UqmMEZ2UOvatIR8EMW0NppQql0s33PCJp59+Kp/Pm1pGE07h8RfEXz7lt2dI7Mol5vA5IVAVML+dfvp6pjSYdGotpVi1avXOnTtyubxSSgiByWgqWmshhFIql8vv3Llj1arVUpoyp6CVhk9fz+a306owDyseMcPBCIxW9eplLJ8i4cCLopQ++ODD27e/mM22+b4f726QePi+n822bd/+4oMPPkwpDSsXyKfI6mVstKpP93atiRkOpcFzyCevYKYuCfsmBw8eXL9+fSKREkJY3wVSN0KIRCK1fv36gwcPmq5iOLz0ySuY55i3Nx5xwhFNnczKkAWzjbG0Nh2mrVu3VSplzjlWJRcFrTXnvFIpb926Ley5KAKwYLZ5TIGMWbPEDIcvoLuDmO6rBsao1vqZZ54lhGAyLiKmI0vIM888q7VmjCoN2QTMz5V9GbPVESccpibRkPGibpKmlI6MjPT19THmKFXfsAtSB+HYo9PX1zcyMhK2PExEWGVAiiDeaEL8ibfxNVnUbLb7XoQa2cWtDluLmQ6w/cQLPw+z9sL6v7LibCfR3DOplYdqw78guW6Qvm3tEj8c5zDlbBKgpqsFotKA0f8WQAC4C8wzH6WnOp0Vdewn3F04XUYIobS5803nPAhCiF86Bro7xrKJhoVjShBqyrc8CpxDYQGZtSBK95T+7cVCST3YB8MD5oVPZMwTnoJFOHeTXnqCIkwyQEpRqZVa2TgjhInqsFJBDE+3MByUgT8KLEmuv4ssuwNmL4FUamzueXpyeqkBKZ3UR3bC7kf1/n8D7gFzjPkmgRBaqZSuu/pX77/vB5WqomSsVae0TCXZq2/89C/+9paEl7Q1fHwIUaIm/TJ1s2aq3IZWhcMkowKzFpFbnyCXL4cAQADUZkjrNTmL9KyExSth9z/pf/0TUyEyPlk+OHczqXwu096WyTuOWRoXoRSkk5DLtGfSeddJlKsjrfIH0UrqoAZu7vQ6kKnSknAQCrUyFC6n9+yAzCVQFKbZYRYfx+wrtRqpo8lvcsMdpL1HPXFTmIxzFzBFzrjyso/ff98P/ICOVky/fnz8S2VYMO+6LRsPXRR/xCi0FjweYoqSe/TWb5tklIV57Uws4tzuxcEsjmXmZySAhR8jv74BqmWT73GYMSjmjDkjm08lczpsZJBxABDO3Vwmn80UMul8KtnW7J5LnTQ/HJRBtUyWfgYu74VKmIyZC+NQlmT53WTuUlNLnjYfpcz3qwu7ejdvPHTv2m8US2bQmHNCz1QqIWFDhVarcMX83i1/fei+27/p16pnGiXTkOaHQ0vTN/no50CEr9LMhoSzSgyuuwOEGF8tRuZoy+Qz6ZyXIJTLYqlYqVbPfF1CwE2AuT5aDESQz6E5CAVRM73WD11lGqEtyGKzMd8IoOtGcD1QE0YyNOhqVacv8W/6Hch2vfnZL/za45sf8FzQoEQAuXZ15vo/fOerlGohp/vcdbPNQUAIM56RTJl3bsabw7RKQQLJd0Gq3YRj4jcybWxKHNdIwvXAcc6OiRAKZ6+7YxsCm53kOmlNC6DZEWw50dj/hYhWVi/tvfqtI8+ODDqvPw/codLsTjOFEF0fep++tctsLGj5fdvR7HBooEyXjhLfB+LY3do0RQMlevQYVIeBhLsQJ6IVBD5ozbKZrF88++fjr1eHZ8bsdbPDoYxMj/2PPnmYzF4AgZoxYxuToRU4BN7dDZUipHITmh3aTMKcGoSXvhfOrZmVk8C4WZTPnQnXpZQJl09hFP4i02SzaQDqmBGwN74PbjjgMdMxEyQE9m4Opw8vML+qFfhVCKrg10CMa3EqCbWq9qs6qBERTPfWRkSTwxHNZLqe3v33cPyY2Q2u7Ib3pxcygCTT+57XB/4dvORkk7SEmsEdxyGMnw0BpeYK52Ty5sq0owXhCG078p7+4Z1GyJyBmctu7pqGxqO1SUbKgaHj+kd3AOUXHOENtxWZUzOECIaLQ+VKaax2Oe9K+PemeyE0Pxxm0klCIqMP/EQ/uQZqpyDLjZyVNBX2jPjRZlsO5BwY2KP++Tdh5D0zN3teFUmIEQOlNJMiB4/sufNL3V//1ufTSXN+zTlXKGOcE2YSNq1p1f1pBV5Gv75Z/+J1smIdueq3IZ1tTTIbgAQ4NaBf+kf907+ByklIZM+vHAkhQhpbjFYCpZyR0vFSeWikdHy4NOmVcmV4mh981KpwRP5I5eDEPv2923X7V8m8j8HsxaFZp23rLNS+EjDw33rgZRgZBC9xwWQoJV03sf/t3Xf+aU803yal2ShwoP/l/+OKkML1EmoaN9JbGI6ooJ2k6bYMH9bH327AO90aCIDjhR1XOVmD+rQ5jo9fDhgIv2bm584uEDz/Smu+QTxaG45oalKDqbOd5DR2xkRM21GdM5NyPmGb4/RAX7iQeCpX4j221hA/HOMrg9Ot9Cljinsm92kn4fyBz6lcaSznPIt6prNi9lYImLVRYf1qNjJls9nu7m4pxZTXoCONhxAipeju7g7PYjDe0tqcvBW7TRcnHFqb+cZDg7pc05SAFJJzvmLFimg7deO/NDI1oi3UK1as4JxLISklpap4692i6zAVa6w+zrPUGlwKg0V9+GQ4hxCaa/XqVeEy2pk/QD5jiQo/ehDRQ+k/Ovr+qZrj0FjZiBWO6HjU0ap+5VC47JYypWRv77I1a9aWyyXH+f8x+zrDcBynXC6tWbO2t3eZUtKM0gP815snixXB4xjAEPPfRUcw/PBVGYho9b1ZvbJx49c6O+eWSsWzjXakJXDulErFzs65Gzd+LXoWlIAfqC3PH0665nSdeMQPR9qDPf3yP95Q1Ox4Ndt2Ozo6tm3bWigUSqVhx3Gw/dECKKWO45RKw4VCYdu2rR0dHVprZY6NI0/tOvryvlPpJA+P6ohD/K6s0pD06N89W7lxoZdNcQLmBLBly5Y999xz99xz965duwBoMpmMVkYhzUBKWS6XAdTy5csfe2zTtdcuCc+cNIcfDI8GG767P+UxrRRhDnOS4TEqdh2X+AfGAQBn5MSw/xuXDTz2x1dJpSkhSknGmBDyoYce2rJl8759+4XAcyabBefOlVcuuu2231u3bh3nLEqGUpoxcteGV7c8f6S9zQuCgCey+e6PxzhFuq5wgNaO5/W/+crtNzob/uij4a93MBPWUYUipXzttdd27do1NDSMVUxjUUrl823Lly9funRp5OawqxLtoIJ1m/Zu+vHbhZxrxqKEn5h1abZziRYtPoLBrC1Xc+Ze+ui2HYQ6f/UHixklUprzqJRWnLHekMaWC3IOQkpKqNaEMSKV/tKmnz269eDsSzwhw53ghHq5D4fjldYlF7/NEUK0CmiqMHdu56at+/e/W3z47msWzcuGf8CEVOZU/HhdbGQKhKd9UEZZNEa+/0jxi4/tfXHP4JlkaBW4mQ43065VYNvgMA+x7t+aoAnl/uiJ0pFXSlWd8titN839/C3dV8/PTeHbIY3hzXdGvvHUoX956d1yTWZTXBpnRK+uyHf9ipMuaLP/ylod9YfDtDwId8vHfl45tl8zb7jk59PONZe1LV2YX7Ig39mRjM4tQRpIdObNwGBl78Gh1w4M/ezt4aHRIJd2ODU1SxgMooJa5sOLUrOviNHaGKsX6jbH6f+IsuJ7fdWT7ziuJ6Qq16QfKEoJn7iZGGkgQpnTaF2HpjxmGhxjwjDJ0MJPzpqfmdOj61jRXWeb4yxayeycxQSgfKKfcjeTdGhqJiyinclEmyqVNj2AsWSYM/i0CmqpQldmzuKwNolPw8IRruMRmTk9zEuPvv9zGfjKnMMRVifh9Fz8e0Q+gPBXLkbbqERAKMvO6UkWuupMhhnH+qAPtkMrmSx0O+lC5eQ7teGjY7WdGenHRkezMMcHKbO4hjAnMWtectZ8nsjVn4zGhyPcxBRwL5PtvCZZmB+UTgSVIVkbVWYEplml80uN2XHpMi/tJPNOpsATubCOCc8OrJsGm8NgFiBJEJK7Gd7eljQTQYGW4WkFWLc0lvDkebOxjjrRViAtgrGWSCNoQjjCgJiTwMKIRHEh3G3E3SIXwpyIG05gRQ3UxtGkcESMa2ngOGlTaWgmzhBzPQfyywCGA5kUDAeC4UDsQXMgaA7EHjQHguZA7EFzIGgOxB40B4LmQOxBcyBoDsQeNAeC5kDsQXMgaA7EHjQHguZA7EFzIGgOxB40B4LmQOxBcyBoDsQeNAeC5kDsQXMgaA7EHjQHguZA7EFzIGgOxB40B4LmQOxBcyBoDsQeNAeC5kDsQXMgaA7EHjQHguZA7EFzIGgOxB40B4LmQOxBcyBoDsQeNAeC5kDsQXMgaA7EHjQHguZA7EFzIJPyvwDhW+IwIdlsAAAAAElFTkSuQmCC",
  "/icon-192.png": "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",
  "/icon-512.png": "iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAIAAAB7GkOtAAAwX0lEQVR4Xu3deZScVZ3/8Xufpbauqk46C1mABGJMWMK+iPmJzIz8GIVhdUE9c2Rm1J+yjEeUOaOIjgvjHB1n5jhjojI647ggIosMAXXGcQgiEBCCiIksISGEENKddHqtqud57v2d+zydGEK6qrq7Quqp+36d/iOc0JXuWu7nrt8rj792RAAA7OPY9ysDAAwCAAAsRQAAgKUIAACwFAEAAJYiAADAUgQAAFiKAAAASxEAAGApAgAALEUAAIClCAAAsBQBAACWIgAAwFIEAABYigAAAEsRAABgKQIAACxFAACApQgAALAUAQAAliIAAMBSBAAAWIoAAABLEQAAYCkCAAAsRQAAgKUIAACwFAEAAJYiAADAUgQAAFiKAAAASxEAAGApAgAALEUAAIClCAAAsBQBAACWIgAAwFIEAABYigAAAEsRAABgKQIAACxFAACApQgAALAUAQAAliIAAMBSBAAAWIoAAABLEQAAYCkCAAAsRQAAgKUIAACwFAEAAJYiAADAUgQAAFiKAAAASxEAAGApAgAALEUAAIClCAAAsBQBAACWIgAAwFIEAABYigAAAEsRAABgKQIAACxFAACApQgAALAUAQAAliIAAMBSBAAAWIoAAABLEQAAYCkCAAAsRQAAgKUIAACwFAEAAJYiAADAUgQAAFiKAAAASxEAAGApAgAALEUAAIClCAAAsBQBAACWIgAAwFIEAABYigAAAEsRAABgKQIAACxFAACApQgAALAUAQAAliIAAMBSBAAAWIoAAABLEQAAYCkCAAAsRQAAgKUIAACwFAEAAJYiAADAUgQAAFiKAAAASxEAAGApAgAALEUAAIClCAAAsBQBAACWIgAAwFIEAABYigAAAEsRAABgKQIAACxFAACApQgAALAUAQAAliIAAMBSBAAAWIoAAABLEQAAYCkCAAAsRQAAgKUIAACwFAEAAJYiAADAUgQAAFiKAAAASxEAAGApAgAALEUAAIClCAAAsBQBAACWIgAAwFIEAABYigAAAEsRAABgKQIAACxFAACApQgAALAUAQAAliIAAMBSBAAAWIoAAABLEQAAYCkCAAAsRQAAgKUIAACwFAEAAJYiAADAUgQAAFiKAAAASxEAAGApAgAALEUAAIClCAAAsBQBAACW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igAAAEsRAABgKQIAACxFAACApQgAALAUAQAAliIAAMBSBAAAWIoAAABLEQAAYCkCAAAsRQAAgKUIAACwFAEAAJYiAADAUgQAAFiKAAAASxEAAGApAgAALEUAAIClCAAAsBQBAACWIgAAwFIEAABYigAAAEsRAABgKQIAACxFAACApQgAALAUAQAAliIAAMBSBAAAWIoAAABLEQAAYCkCAAAsRQAAgKUIAACwFAEAAJYiAADAUgQAAFiKAAAASxEAAGApAgAALEUAAIClCAAAsBQBAACWIgAAwFIEAABYigAAAEsRAABgKQIAACxFAACApQgAALAUAQAAliIAAMBSBAAAWIoAAABLEQAAYCkCAAAsRQAAgKUIAACwFAEAAJYiAADAUgQAAFiKAAAASxEAAGApAgAALEUAAIClCAAAsBQBAACWIgAAwFIEAABYigAAAEsRAABgKQIAACxFAACApQgAALAUAQAAliIAAMBSBAAAWIoAAABLEQAAYCkCAAAsRQAAgKUIAACwFAEAAJYiAADAUgQAAFiKAAAASxEAAGApAgAALEUAAIClCAAAsBQBAACWIgAAwFIEAABYigAAAEsRAABgKQIAACxFAACApQgAALAUAQAAliIAAMBSBAAAWIoAAABLEQAAYCkCAAAsRQAAgKUIAACwFAEAAJYiAADAUgQAAFiKAAAASxEAAGApAgAALEUAAIClCAAAsBQBAACWIgAAwFIEAABYigAAAEsRAABgKQIAACxFAACApQgAALAUAQAAliIAAMBSBAAAWIoAAABLEQAAYCkCAAAsRQAAgKUIAACwFAEAAJYiAADAUgQAAFiKAAAASxEAAGApAgAALEUAAIClCAAAsBQBAACWIgAAwFIEAABYigAAAEsRAABgKQIAACxFAACApQgAALAUAQAAliIAAMBSBAAAWIoAAABLEQAAYCkCAAAs9f8B3AkCPD6EEWsAAAAASUVORK5CYII=",
  "/favicon.ico": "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",
};

const MANIFEST = {
  name: "Pastille",
  short_name: "Pastille",
  description: "Les messages de ton groupe, sur la pastille du frigo.",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: "#ffffff",
  theme_color: "#2f7bf6",
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};

const SW = `
const C = "pastille-v2";
self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(C).then((c) => c.addAll(["/", "/manifest.webmanifest", "/icon-192.png"])));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Pastille", {
    body: d.body || "", tag: d.tag || "pastille", renotify: true, icon: "/icon-192.png", badge: "/icon-192.png", data: { url: d.url || "/" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ("focus" in c) { c.navigate(url).catch(() => null); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.pathname.startsWith("/api/")) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => { const cp = r.clone(); caches.open(C).then((c) => c.put(e.request, cp)); return r; })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("/")))
  );
});
`;

const APP_HTML = String.raw`<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Pastille</title>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#2f7bf6">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="Pastille">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700;800&family=Manrope:wght@400;500;700&family=Silkscreen&display=swap" rel="stylesheet">
<style>
:root{color-scheme:light dark;--bg:light-dark(#ffffff,#121214);--ink:light-dark(#151517,#f3f3f5);--muted:light-dark(#6b6c72,#a2a3aa);--line:light-dark(#e4e5e8,#2c2d31);--door:light-dark(#eef0f2,#1c1d20);--field:light-dark(#f6f7f8,#1a1b1e);--c:#2f7bf6}
*{box-sizing:border-box;min-width:0}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Manrope,system-ui,-apple-system,sans-serif;overflow-x:clip;padding-bottom:env(safe-area-inset-bottom)}
.wrap{max-width:640px;margin:0 auto;padding:calc(16px + env(safe-area-inset-top)) max(4vw,16px) 40px}
.top{display:flex;align-items:center;gap:10px;margin-bottom:12px}
.top h1{font-size:24px;line-height:1.15;margin:0;font-weight:700;flex:1;text-wrap:balance}
.brand{font-size:34px;line-height:1.05;margin:8px 0 4px;font-weight:700}
.sub{color:var(--muted);margin:0 0 22px}
h2{font-size:19px;margin:28px 0 10px;font-weight:700}
h3{font-size:16px;margin:18px 0 8px}
.door{background:var(--door);border-radius:24px;padding:clamp(18px,6vw,40px) clamp(12px,4vw,30px);display:grid;place-items:center;position:sticky;top:0;z-index:5}
.past{position:relative;width:100%;aspect-ratio:80.2/34.2;background:var(--c);border-radius:clamp(10px,3.2vw,20px);box-shadow:inset 0 2px 0 rgba(255,255,255,.38),inset 0 -3px 0 rgba(0,0,0,.14),0 20px 30px -16px rgba(0,0,0,.45);transition:background .35s}
/* Boîtier ajusté à l'écran : la vitre (78,2 × 32,2 mm) couvre presque toute la face, liseré de couleur de 1 mm. */
.glass{position:absolute;left:1.25%;right:1.25%;top:2.92%;bottom:2.92%;background:#000;border-radius:3.8%/9.3%;overflow:hidden;box-shadow:inset 0 1px 2px rgba(0,0,0,.6)}
/* L'écran allumé (74,8 × 29,2 mm) est centré sous la vitre. */
.screen{position:absolute;left:2.17%;right:2.17%;top:4.66%;bottom:4.66%;touch-action:none}
.screen canvas{width:100%;height:100%;display:block}
.sav{position:absolute;display:block;border-radius:50%;object-fit:cover;image-rendering:pixelated;pointer-events:none}
.gbox{position:absolute;touch-action:none}
.gbox img{width:100%;height:100%;display:block;image-rendering:pixelated;object-fit:cover;pointer-events:none}
.gbox.edit{cursor:grab}
.gbox .hdl{position:absolute;right:-10px;bottom:-10px;width:22px;height:22px;border-radius:50%;background:#fff;border:3px solid var(--c);cursor:nwse-resize;touch-action:none;display:none}
.gbox.edit .hdl{display:block}
.pvbar{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:0 0 8px;font-size:14px;color:var(--muted);min-height:32px}
.pvbar b{color:var(--ink)}
.link{border:0;background:none;color:var(--c);font:inherit;font-weight:700;cursor:pointer;padding:6px 0;min-height:32px}
.hint{font-size:13px;color:var(--muted);margin:10px 0 0;text-align:center;min-height:1.5em}
.tabs{display:flex;gap:6px;background:var(--field);border:1px solid var(--line);border-radius:14px;padding:4px;margin-top:18px}
.tabs button{flex:1;min-height:44px;border:0;border-radius:10px;background:transparent;color:var(--ink);font:inherit;font-size:15px;cursor:pointer}
.tabs button[aria-selected=true]{background:var(--bg);font-weight:700;box-shadow:0 1px 3px rgba(0,0,0,.12)}
label.l{display:block;font-weight:500;margin:16px 0 6px}
input[type=text],input[type=time]{width:100%;font:inherit;font-size:16px;padding:12px 14px;border-radius:14px;border:1px solid var(--line);background:var(--field);color:var(--ink);min-height:48px}
.row{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.me{display:flex;gap:10px;align-items:center}
.me input{flex:1}
.mycol{display:flex;align-items:center;gap:8px;min-height:48px;padding:0 14px;border-radius:14px;border:1px solid var(--line);background:var(--field);color:var(--ink);font:inherit;font-size:14px;cursor:pointer;white-space:nowrap}
.dot{width:20px;height:20px;border-radius:50%;display:inline-block;box-shadow:inset 0 0 0 1px rgba(0,0,0,.15)}
.count{font-size:13px;color:var(--muted);white-space:nowrap}
.emos{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.emo{width:44px;height:44px;border-radius:12px;border:1px solid var(--line);background:var(--field);font-size:20px;cursor:pointer}
.stick{display:flex;flex-wrap:wrap;gap:8px}
.stk{width:60px;height:60px;border-radius:14px;border:1px solid var(--line);background:#000;padding:6px;cursor:pointer;display:grid;place-items:center}
.stk img{width:100%;height:100%;image-rendering:pixelated;display:block}
.stk[aria-pressed=true]{box-shadow:0 0 0 3px var(--bg),0 0 0 5px var(--c)}
.stk.add{background:var(--field);color:var(--ink);font:inherit;font-size:12px;line-height:1.2;text-align:center}
.avmine{border-radius:50%!important;padding:0!important;overflow:hidden}
.avmine img{object-fit:cover}
.gifsel{display:flex;align-items:center;gap:12px;margin-top:10px;font-size:14px;color:var(--muted)}
.gifsel img{width:56px;height:56px;object-fit:contain;border-radius:10px;background:#000;image-rendering:pixelated}
.gifsel span{flex:1}
.seg{display:flex;flex-wrap:wrap;gap:6px;background:var(--field);border:1px solid var(--line);border-radius:14px;padding:4px}
.seg button{flex:1 1 80px;min-height:44px;border:0;border-radius:10px;background:transparent;color:var(--ink);font:inherit;font-size:14px;cursor:pointer;line-height:1.2;padding:4px}
.seg button[aria-pressed=true]{background:var(--bg);font-weight:700;box-shadow:0 1px 3px rgba(0,0,0,.12)}
.seg.anims{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}
.anims button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;font-size:12px;padding:6px 2px;min-height:58px}
.anims button b{font-size:20px;font-weight:400;line-height:1}
.rainemo{display:flex;gap:10px;align-items:center;margin-top:10px}
.rainemo input{flex:1}
.rainemo .big{width:56px;height:56px;border-radius:14px;background:#000;display:grid;place-items:center;font-size:32px;flex:none}
.btn{min-height:48px;padding:0 22px;border-radius:999px;border:0;font:inherit;font-weight:700;cursor:pointer;background:var(--c);color:#fff;transition:background .35s}
.btn.ghost{background:transparent;color:var(--ink);border:1px solid var(--line);font-weight:500}
.btn.small{min-height:44px;padding:0 16px}
.btn:disabled{opacity:.55;cursor:default}
.icon{width:44px;height:44px;border-radius:50%;border:1px solid var(--line);background:var(--field);color:var(--ink);font:inherit;font-size:20px;cursor:pointer;display:grid;place-items:center}
.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px;align-items:center}
.err{color:#d93025;font-size:14px;margin-top:8px;min-height:1em}
.card{border:1px solid var(--line);border-radius:20px;padding:18px;margin-top:14px}
.card h2{margin-top:0}
.list{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.list li{display:grid;grid-template-columns:44px minmax(0,1fr) auto;gap:12px;align-items:center;padding:12px 0;border-bottom:1px solid var(--line);cursor:pointer}
.av{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;font-weight:700;color:#fff;overflow:hidden}
.av img{width:100%;height:100%;object-fit:cover;image-rendering:pixelated}
.av.pic{background:#000!important}
.who{font-weight:700}.msg{overflow-wrap:anywhere}
.when{font-size:13px;color:var(--muted);white-space:nowrap}
.empty{color:var(--muted);padding:14px 0}
.thumb{display:block;height:56px;max-width:120px;margin-top:6px;border-radius:8px;background:#000;image-rendering:pixelated}
.swatches{display:grid;grid-template-columns:repeat(auto-fill,minmax(44px,1fr));gap:10px}
.sw{position:relative;aspect-ratio:1;width:100%;max-width:52px;border-radius:50%;border:0;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(0,0,0,.12);font:inherit;font-size:13px;font-weight:700;color:#fff}
.sw[aria-pressed=true]{box-shadow:0 0 0 3px var(--bg),0 0 0 5px var(--ink)}
.sw:disabled{cursor:not-allowed;opacity:.35}
.body-sw{display:flex;flex-wrap:wrap;gap:10px}
.body-sw .sw{width:44px;max-width:44px}
details{border:1px solid var(--line);border-radius:20px;padding:4px 18px 14px;margin-top:24px}
summary{cursor:pointer;font-weight:700;min-height:48px;display:flex;align-items:center}
.plist{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.plist li{display:grid;grid-template-columns:44px minmax(0,1fr) auto;gap:12px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line)}
.plist .dot{width:44px;height:44px;border-radius:50%;border:0;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(0,0,0,.12)}
.plist .nm{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.plist .st{font-size:13px;color:var(--muted)}
.tog{width:52px;height:32px;border-radius:999px;border:0;padding:3px;cursor:pointer;background:#c7c7cc;display:flex;justify-content:flex-start;transition:background .2s}
.tog[aria-checked=true]{background:#30d158;justify-content:flex-end}
.tog::after{content:"";width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25)}
.psel{width:100%;font:inherit;font-size:16px;padding:12px 14px;border-radius:14px;border:1px solid var(--line);background:var(--field);color:var(--ink);min-height:48px}
.code{font-family:ui-monospace,Menlo,monospace;background:var(--field);border:1px solid var(--line);border-radius:10px;padding:8px 12px;display:inline-block;user-select:all}
.hintbox{background:var(--field);border:1px solid var(--line);border-radius:16px;padding:12px 14px;font-size:14px;color:var(--muted);margin-top:16px}
.toast{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom));z-index:30;width:fit-content;max-width:90%;background:var(--ink);color:var(--bg);padding:10px 16px;border-radius:999px;font-size:14px;opacity:0;transition:opacity .25s;pointer-events:none}
.toast.on{opacity:1}
.note{font-size:13px;color:var(--muted);margin:8px 0 0}
.days{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
.day{width:44px;height:44px;border-radius:50%;border:1px solid var(--line);background:var(--field);color:var(--ink);font:inherit;font-size:13px;font-weight:700;cursor:pointer}
.day[aria-pressed=true]{background:var(--ink);color:var(--bg)}
.rlist{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.rlist li{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:12px 0;border-bottom:1px solid var(--line)}
.rlist .t{flex:1 1 180px}.rlist .t b{display:block}.rlist .t span{font-size:13px;color:var(--muted)}
.tag{font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px;background:#ffd60a;color:#1c1c1e;white-space:nowrap}
.mini{min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--line);background:var(--field);color:var(--ink);font:inherit;font-size:14px;cursor:pointer;white-space:nowrap}
.mini[aria-pressed=true]{background:var(--c);color:#fff;border-color:var(--c)}
.popt{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line)}
.popt .lab{flex:1;font-weight:700}
.popt .n{font-size:13px;color:var(--muted);white-space:nowrap}
.opts{display:grid;gap:8px}
.sheet{position:fixed;inset:0;z-index:20;background:rgba(0,0,0,.55);display:grid;align-items:end;justify-items:center}
.sheet-in{width:100%;max-width:640px;max-height:92vh;overflow:auto;background:var(--bg);border-radius:24px 24px 0 0;padding:18px max(4vw,16px) calc(18px + env(safe-area-inset-bottom))}
.sheet-in h2{margin:0 0 12px}
#cropRatio button{flex:1 1 70px}
.cropbox{position:relative;width:100%;background:#000;border-radius:12px;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none}
.cropbox canvas{display:block;width:100%;height:auto}
.crect{position:absolute;border:2px solid #fff;box-shadow:0 0 0 9999px rgba(0,0,0,.55);cursor:move;touch-action:none}
.crect .hdl{position:absolute;right:-14px;bottom:-14px;width:28px;height:28px;border-radius:50%;background:#fff;border:3px solid var(--c);cursor:nwse-resize;touch-action:none}
.bday{display:flex;align-items:center;gap:12px;border-radius:18px;padding:12px 14px;margin-top:14px;background:light-dark(#fff6d6,#2a2410);border:1px solid light-dark(#f3dc8a,#4a3f1a)}
.bday b{display:block}.bday span{font-size:13px;color:var(--muted)}
.bday .big{font-size:30px}
.bday .grow{flex:1}
.dm{display:flex;gap:10px}
.dm select{flex:1;font:inherit;font-size:16px;padding:12px 14px;border-radius:14px;border:1px solid var(--line);background:var(--field);color:var(--ink);min-height:48px}
input[type=date]{width:100%;font:inherit;font-size:16px;padding:12px 14px;border-radius:14px;border:1px solid var(--line);background:var(--field);color:var(--ink);min-height:48px}
.demo{font-size:13px;color:var(--muted);background:var(--field);border:1px solid var(--line);border-radius:12px;padding:8px 12px;margin:0 0 14px}
[hidden]{display:none!important}
button:focus-visible,input:focus-visible,summary:focus-visible,.list li:focus-visible{outline:3px solid var(--c);outline-offset:2px}
@media(prefers-reduced-motion:reduce){.past,.btn,.toast{transition:none}}
</style>
</head>
<body>
<div class="wrap">

<section id="home">
  <p class="brand">Pastille</p>
  <p class="sub">Les messages de ton groupe, sur la pastille du frigo.</p>
  <p class="demo" hidden>Démo : les messages restent sur cet appareil et tes potes sont simulés.</p>
  <div id="mine"></div>
  <div class="card" id="pastCard">
    <h2>Ma pastille</h2>
    <p class="note" style="margin-top:0">Ta pastille peut afficher plusieurs groupes, par exemple ta copine et tes potes. Chaque groupe reste séparé : seule ta pastille les mélange.</p>
    <div id="pastNew"><div class="actions" style="margin-top:6px"><button class="btn small" type="button" id="pastCreate">Configurer ma pastille</button></div></div>
    <div id="pastBox" hidden>
      <label class="l" id="pgL">Groupes affichés</label>
      <ul class="plist" id="pastGroups" aria-labelledby="pgL"></ul>
      <p class="note" style="margin:6px 0 0">Touche la pastille de couleur pour changer la couleur du groupe.</p>
      <label class="l" id="pmL">Quand plusieurs groupes écrivent</label>
      <div class="seg" id="pastMode" role="group" aria-labelledby="pmL">
        <button type="button" data-v="recent" aria-pressed="true">Le plus récent</button>
        <button type="button" data-v="turn" aria-pressed="false">Chacun son tour</button>
      </div>
      <p class="note" id="pastModeNote" style="margin:6px 0 0"></p>
      <label style="display:flex;align-items:center;gap:10px;min-height:48px;margin-top:6px;cursor:pointer"><input type="checkbox" id="pastTag" checked style="width:20px;height:20px;accent-color:var(--c)"> Étiquette et liseré de la couleur du groupe</label>
      <label class="l" for="pastMain">Prendre le son, la couleur du boîtier et l'écran de repos du groupe</label>
      <select class="psel" id="pastMain"></select>
      <label class="l">Code de ta pastille</label>
      <p style="margin:0 0 4px"><span class="code" id="pastCode">…</span></p>
      <p class="note" style="margin:0">Dans le programme de la pastille, mets ce code dans « CODE_PASTILLE ». Une petite tape sur la pastille passe au message suivant.</p>
    </div>
  </div>
  <div class="card">
    <h2>Créer un groupe</h2>
    <form id="createForm" novalidate>
      <label class="l" for="gname">Nom du groupe</label>
      <input type="text" id="gname" maxlength="30" placeholder="La coloc">
      <label class="l" for="cme">Ton prénom</label>
      <input type="text" id="cme" maxlength="14" placeholder="Adrien" autocomplete="given-name">
      <div class="err" id="cerr" role="alert"></div>
      <div class="actions" style="margin-top:6px"><button class="btn" type="submit">Créer le groupe</button></div>
    </form>
  </div>
  <div class="card">
    <h2>Rejoindre un groupe</h2>
    <form id="joinForm" novalidate>
      <label class="l" for="jlink">Lien ou code reçu d'un ami</label>
      <input type="text" id="jlink" placeholder="https://…/g/abcd2345ef">
      <div class="err" id="jerr" role="alert"></div>
      <div class="actions" style="margin-top:6px"><button class="btn ghost" type="submit">Rejoindre</button></div>
    </form>
  </div>
  <div class="hintbox" id="iosHint" hidden>Pour installer l'app sur ton iPhone : touche le bouton Partager de Safari, puis « Sur l'écran d'accueil ».</div>
  <div class="actions"><button class="btn ghost" id="installBtn" hidden>Installer l'app</button></div>
</section>

<section id="group" hidden>
  <div class="top">
    <button class="icon" id="back" aria-label="Mes groupes">‹</button>
    <h1 id="gtitle">Groupe</h1>
    <button class="btn small" id="invite">Inviter</button>
  </div>
  <p class="demo" hidden>Démo : tes potes simulés te répondent quelques secondes après ton message.</p>
  <div class="pvbar"><span id="pvLabel"><b>Sur ta pastille</b> en ce moment</span><button type="button" class="link" id="pvLive" hidden>Voir la pastille</button></div>
  <div class="door"><div class="past"><div class="glass"><div class="screen" id="screen"><canvas id="scr" width="1640" height="640" aria-label="Aperçu de la pastille"></canvas><img class="sav" id="scrAv" alt="" hidden><div class="gbox" id="gbox" hidden><img id="scrGif" alt=""><span class="hdl" id="hdl" aria-hidden="true"></span></div></div></div></div></div>
  <p class="hint" id="pvHint"></p>

  <div class="bday" id="bdayBox" hidden><span class="big" aria-hidden="true">🎂</span><div class="grow"><b id="bdayTitle"></b><span>Écris-lui un petit mot sur la pastille.</span></div><button type="button" class="btn small" id="bdayGo">Lui souhaiter</button></div>

  <div class="tabs" role="tablist" aria-label="Envoyer">
    <button role="tab" id="t-msg" aria-selected="true" aria-controls="p-msg">Message</button>
    <button role="tab" id="t-poll" aria-selected="false" aria-controls="p-poll">Sondage</button>
    <button role="tab" id="t-rem" aria-selected="false" aria-controls="p-rem">Rappel</button>
  </div>

  <section id="p-msg" role="tabpanel" aria-labelledby="t-msg">
    <form id="msgForm" novalidate>
      <label class="l" for="me">Ton prénom</label>
      <div class="me"><input type="text" id="me" maxlength="14" placeholder="Adrien" autocomplete="given-name"><button type="button" class="mycol" id="myColor"><span class="dot" id="myDot"></span>Ta couleur</button></div>
      <label class="l" id="avl">Ton icône <span class="note">(devant tes messages)</span></label>
      <div class="stick" id="avatars" role="group" aria-labelledby="avl"></div>
      <input type="file" id="avFile" accept="image/*" hidden>
      <div class="row"><label class="l" for="msg">Message</label><span class="count" id="count">0 / 80</span></div>
      <input type="text" id="msg" maxlength="80" placeholder="Qui a fini le chocolat ?" enterkeyhint="send">
      <div class="emos" id="emos"></div>
      <label class="l" id="gifl">GIF <span class="note">(optionnel)</span></label>
      <div class="stick" id="stickers" role="group" aria-labelledby="gifl"></div>
      <input type="file" id="gifFile" accept="image/gif,image/*" hidden>
      <div class="gifsel" id="gifSel" hidden><img id="gifImg" alt=""><span id="gifInfo"></span><button type="button" class="icon" id="gifX" aria-label="Retirer le GIF">×</button></div>
      <div class="actions" id="gifAutoRow" hidden style="margin-top:10px"><button type="button" class="btn ghost small" id="gifAuto">Replacer le GIF automatiquement</button></div>
      <label class="l" id="animl">Animation</label>
      <div class="seg anims" id="anim" role="group" aria-labelledby="animl"></div>
      <div id="rainBox" hidden>
        <label class="l" for="rainEmo">Emoji de la pluie</label>
        <div class="rainemo"><span class="big" id="rainBig" aria-hidden="true">🎉</span><input type="text" id="rainEmo" maxlength="8" placeholder="Tape un emoji"></div>
        <p class="note">Ouvre le clavier emoji de ton téléphone : tous les emojis marchent.</p>
      </div>
      <label class="l" id="stylel">Style</label>
      <div class="seg" id="style" role="group" aria-labelledby="stylel">
        <button type="button" data-v="bubble" aria-pressed="true">Bulle</button>
        <button type="button" data-v="pixel" aria-pressed="false">Rétro pixel</button>
      </div>
      <div class="err" id="merr" role="alert"></div>
      <div class="actions" style="margin-top:6px"><button class="btn" type="submit" id="send">Envoyer sur la pastille</button></div>
    </form>
  </section>

  <section id="p-poll" role="tabpanel" aria-labelledby="t-poll" hidden>
    <div id="pollNow"></div>
    <h3>Nouveau sondage</h3>
    <label class="l" for="pq">Question</label>
    <input type="text" id="pq" maxlength="60" placeholder="Raclette ce soir ? 🧀">
    <label class="l">Réponses</label>
    <div class="opts">
      <input type="text" id="po0" maxlength="14" value="Oui" aria-label="Réponse 1">
      <input type="text" id="po1" maxlength="14" value="Non" aria-label="Réponse 2">
      <input type="text" id="po2" maxlength="14" placeholder="Réponse 3 (optionnelle)" aria-label="Réponse 3">
    </div>
    <div class="err" id="perr" role="alert"></div>
    <div class="actions"><button class="btn" type="button" id="pGo">Lancer le sondage</button></div>
    <p class="note">Un nouveau sondage ferme le précédent. Il se ferme tout seul après 24 h.</p>
  </section>

  <section id="p-rem" role="tabpanel" aria-labelledby="t-rem" hidden>
    <label class="l" for="rText">Texte du rappel</label>
    <input type="text" id="rText" maxlength="60" placeholder="Sortir les poubelles 🗑️">
    <label class="l" id="rRepL">Quand</label>
    <div class="seg" id="rRep" role="group" aria-labelledby="rRepL">
      <button type="button" data-v="once" aria-pressed="false">Une fois</button>
      <button type="button" data-v="day" aria-pressed="false">Chaque jour</button>
      <button type="button" data-v="week" aria-pressed="true">Chaque semaine</button>
    </div>
    <div class="days" id="rDays" role="group" aria-label="Jours"></div>
    <label class="l" for="rTime">Heure</label>
    <input type="time" id="rTime" value="19:00">
    <div class="err" id="rerr" role="alert"></div>
    <div class="actions"><button class="btn" type="button" id="rAdd">Programmer</button></div>
    <h3>Rappels du groupe</h3>
    <ul class="rlist" id="rList"></ul>
    <p class="note">À son heure, le rappel passe devant tout sur la pastille, avec une petite mélodie, jusqu'à ce que quelqu'un touche « C'est fait ».</p>
  </section>

  <h2>Derniers messages</h2>
  <ul class="list" id="feed"></ul>

  <div class="card" id="notifBox">
    <h2 style="font-size:18px">Notifications</h2>
    <p class="note" id="notifText" style="margin-top:0">Reçois les messages, sondages et rappels du groupe sur ce téléphone.</p>
    <div class="actions" style="margin-top:6px"><button class="btn small" type="button" id="notifBtn">Activer les notifications</button></div>
  </div>
  <details id="settings">
    <summary>Réglages de la pastille</summary>
    <label class="l">Couleur du boîtier</label>
    <div class="body-sw" id="swatches" role="group" aria-label="Couleur du boîtier"></div>
    <label class="l" id="sndl">Son à l'arrivée d'un message</label>
    <div class="seg" id="snd" role="group" aria-labelledby="sndl">
      <button type="button" data-v="off" aria-pressed="false">Coupé</button>
      <button type="button" data-v="retro" aria-pressed="true">Bip rétro</button>
      <button type="button" data-v="soft" aria-pressed="false">Doux</button>
      <button type="button" data-v="ghost" aria-pressed="false">Fantôme</button>
    </div>
    <label style="display:flex;align-items:center;gap:10px;min-height:48px;margin-top:10px;cursor:pointer"><input type="checkbox" id="night" style="width:20px;height:20px;accent-color:var(--c)"> Mode nuit : silence de 22 h à 7 h</label>
    <label class="l" id="whoL">Qui a écrit ?</label>
    <div class="seg" id="who" role="group" aria-labelledby="whoL">
      <button type="button" data-v="both" aria-pressed="true">Icône + prénom</button>
      <button type="button" data-v="icon" aria-pressed="false">Icône seule</button>
      <button type="button" data-v="name" aria-pressed="false">Prénom seul</button>
    </div>
    <h3>Écran de repos</h3>
    <p class="note" style="margin-top:0">Quand il n'y a rien de neuf : l'heure, la météo et les derniers messages.</p>
    <label class="l" for="city">Ville pour la météo</label>
    <input type="text" id="city" maxlength="40" placeholder="Lausanne">
    <label class="l" id="idleL">Afficher</label>
    <div class="seg" id="idleShow" role="group" aria-labelledby="idleL">
      <button type="button" data-v="all" aria-pressed="true">Tout</button>
      <button type="button" data-v="clock" aria-pressed="false">Heure + météo</button>
      <button type="button" data-v="msgs" aria-pressed="false">Messages</button>
    </div>
    <label class="l" id="cntL">Messages affichés</label>
    <div class="seg" id="idleCount" role="group" aria-labelledby="cntL">
      <button type="button" data-v="1" aria-pressed="false">Le dernier</button>
      <button type="button" data-v="3" aria-pressed="true">Les 3 derniers</button>
    </div>
    <label class="l" id="perL">Changement de message</label>
    <div class="seg" id="idlePer" role="group" aria-labelledby="perL">
      <button type="button" data-v="6" aria-pressed="false">6 s</button>
      <button type="button" data-v="10" aria-pressed="true">10 s</button>
      <button type="button" data-v="20" aria-pressed="false">20 s</button>
    </div>
    <label class="l" id="timL">Heure des messages</label>
    <div class="seg" id="idleTimes" role="group" aria-labelledby="timL">
      <button type="button" data-v="1" aria-pressed="true">Afficher</button>
      <button type="button" data-v="0" aria-pressed="false">Masquer</button>
    </div>
    <label class="l" id="newL">Un message reste « nouveau » pendant</label>
    <div class="seg" id="newFor" role="group" aria-labelledby="newL">
      <button type="button" data-v="30" aria-pressed="false">30 min</button>
      <button type="button" data-v="60" aria-pressed="true">1 h</button>
      <button type="button" data-v="180" aria-pressed="false">3 h</button>
    </div>
    <h3>Comptes à rebours</h3>
    <p class="note" style="margin-top:0">Ils s'affichent sur l'écran de repos, entre les messages : « Vacances 🏖️ · 12 jours ».</p>
    <ul class="rlist" id="cdList" style="margin-top:8px"></ul>
    <label class="l" for="cdTitle">Titre</label>
    <input type="text" id="cdTitle" maxlength="40" placeholder="Vacances 🏖️">
    <label class="l" for="cdDate">Date</label>
    <input type="date" id="cdDate">
    <div class="err" id="cdErr" role="alert"></div>
    <div class="actions" style="margin-top:6px"><button class="btn small" type="button" id="cdAdd">Ajouter le compte à rebours</button></div>
    <label class="l">Code de ta pastille</label>
    <p style="margin:0 0 4px"><span class="code" id="gcode">…</span></p>
    <p class="note" style="margin:0 0 14px">Le programme de la pastille utilise ce code pour afficher ce groupe. Pour en afficher plusieurs, va dans « Ma pastille », sur la page d'accueil. Mets aussi ton prénom dans son réglage « MON_PRENOM » : ta pastille ne te fêtera pas ton propre anniversaire.</p>
  </details>
</section>

<div class="sheet" id="colorSheet" hidden role="dialog" aria-modal="true" aria-labelledby="colorTitle">
  <div class="sheet-in">
    <h2 id="colorTitle">Choisis ta couleur</h2>
    <p class="note" style="margin:0 0 12px">Ta bulle aura cette couleur dans ce groupe. Les couleurs grisées sont déjà prises.</p>
    <label class="l" for="cName" style="margin-top:0">Ton prénom</label>
    <input type="text" id="cName" maxlength="14" autocomplete="given-name">
    <label class="l">Couleur</label>
    <div class="swatches" id="cSw" role="group" aria-label="Ta couleur"></div>
    <label class="l" id="bdL">Ton anniversaire <span class="note">(optionnel)</span></label>
    <div class="dm" role="group" aria-labelledby="bdL"><select id="bdD" aria-label="Jour"></select><select id="bdM" aria-label="Mois"></select></div>
    <p class="note">Ce jour-là, les pastilles des autres te le fêtent, et ils reçoivent un rappel pour t'écrire.</p>
    <div class="err" id="colErr" role="alert"></div>
    <div class="actions"><button class="btn" type="button" id="colOk">C'est ma couleur</button><button class="btn ghost" type="button" id="colCancel">Plus tard</button></div>
  </div>
</div>

<div class="sheet" id="cropper" hidden role="dialog" aria-modal="true" aria-labelledby="cropTitle">
  <div class="sheet-in">
    <h2 id="cropTitle">Rogner</h2>
    <div class="cropbox" id="cropBox"><canvas id="cropCv"></canvas><div class="crect" id="cropRect"><span class="hdl" id="cropHdl" aria-hidden="true"></span></div></div>
    <p class="note" style="margin:8px 0 0">Déplace le cadre, tire le rond pour changer sa taille.</p>
    <div class="seg" id="cropRatio" role="group" aria-label="Format" style="margin-top:12px">
      <button type="button" data-v="0" aria-pressed="true">Libre</button>
      <button type="button" data-v="1" aria-pressed="false">Carré</button>
      <button type="button" data-v="1.7778" aria-pressed="false">Large</button>
      <button type="button" data-v="2.7" aria-pressed="false">Plein écran</button>
    </div>
    <p class="note" id="cropInfo" role="status" style="margin:10px 0 0"></p>
    <div class="actions"><button class="btn" type="button" id="cropOk">Valider</button><button class="btn ghost" type="button" id="cropCancel">Annuler</button></div>
  </div>
</div>

<div class="toast" id="toast" role="status" aria-live="polite"></div>
</div>

<script>window.PASTILLE_STICKERS = [{"k":"fantome","label":"Fant\u00f4me","w":160,"h":160,"b64":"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"},{"k":"coeur","label":"C\u0153ur","w":160,"h":160,"b64":"R0lGODlhoACgAIEAAP+Wqv87XAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQEDAAAACwAAAAAoACgAAAI/wAFCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatzIsaPHjyBDihxJsqTJkyhTqlzJsqXLlzBjypxJs6bNmzhz6tzJs6fPn0CDCh1KtKjRo0iTKl3KtKnTp1CjSp1KtarVq1izat3KtavXr2DDXg1AtqzZs2c9ol27Vivbt2XVwn3rdi5buXbR1s2btiNfvVn/9uUo2OzewngRBy5MNrHgw4/9Mg4A+a9jy4sZX+YLdbJnygk/TzYqWnPo0pGJok59cDVm1a7zKowtuyhtu7NvwyWtm+7p3m1tAw+OcDjxocYBF09uWDjzxr+f834Oejl1np4BaN/Onbr3uDGzc/8f//27TPHjt5f3fn5y+u7rpYd3/157fPkw0b+/z7w94/r28Wecf4UBCICAA873H4AIDkegYAY2CNyDZ0UooXkKrmXhhddliNaGHPbnYYUMhojfS3CBaKKDI5ql4oq9UehiiTCymN9bL9ZIm4xl5aijazyS5eOPqAVJ5HpGHonhjUoimGSTJ7oEpZMtTslelVZG2VKW9z3JZYxYfmljTmJ+Nl2ZisGGZprIrcmmUG6+GVScrMFJJ2fO3TnXmXr6pmaffjZVZmVTEgqloU0iqqSiRzJKpKM/QqqjpDWKJdCFli6EaabRCchpp/x9ah2Voha0aakEnYrqpRKummqrrrJ52mCsDOlGa0W23jpRrrpGxGuvD/0KbEPCDqvpbcYGi2yyxC7L7LE7PotroNJutFu1kt2FLWHUbnvRtd5mBG6433ZL7q7mnutruuoqq2278MYr77z01mvvvfjmq+++/Pbr778AByzwwAQXbPDBCCes8MIMN+zww+cGBAAh+QQEGAAAACwUABQAbgAyAIH/lqr/O1wAAAAAAAAI+AAFCBxIMIDBgwgTKlxokKDDhxAjMpxI8WDEiwMralyIsePFjSAteoQYMuTIkxlLbkTpUOVKliNdaoSZUuZEmh5tUsQpQOdNnh99csQpdChQkkUT8kyq9ChSpg2JQo3qtOXUAEuvVn14FWvQri4xgh1LFqHYsmi7nk3LNunatnBtvo1L1+TXunhn3s3L1+jTvoDN7g0MeC7hkgASK158+PDixwAaE4bMWDJgyootX8YcWTNfzp094wUtOi/p0nVPo46revXU1q7Two5ddjbtsbZvd82t+zXn3mh5A08qfLjQ4sZ1Ik/OvLnz59CjS59Ovbr169iztw0IACH5BAQkAAAALBQAFABuADIAgf+Wqv87XAAAAAAAAAj/AAUIHEiwoMGDCBMqXMiwocOHECNKnEixosWLGDNq3Mixo8ePIEOKHEmypMmTKFOqXMmypcuTAWLKnEmTpseaOHGizMlT5s2ePHcCzflzaE2hRm12THoUJtOZRZ8GQCo16lOqV5dKjYmVqVWvTrd+TdqVrFaxZ7eqVai27dSJbtcmjItWIt2qc++CtavXLMK+fiMCNsp2MFCKhg/nTUwULuPGfx/rdCxZaeTKUClj5rp481u+nj8fDM35slQAqFOrJs3arerXAFrLPg079ezbRmvbxs07p27UvYPT/B1buHHixo//Ti4cOfPezp9jji59NvXqra9jJ619u+fu3qcvEg/PGjz5x+bPJ06vfjD79k8DAgA7"},{"k":"etoiles","label":"\u00c9toiles","w":160,"h":160,"b64":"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"},{"k":"feu","label":"Feu","w":160,"h":160,"b64":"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"},{"k":"dodo","label":"Dodo","w":160,"h":160,"b64":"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"},{"k":"pouce","label":"Pouce","w":160,"h":160,"b64":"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OPny6NOrX8++vfv38OPLn0+/vv37+Oufz492P3+w/v23XEIC8hVggWERiCBcBy6YGnYOktVghNMRROGFGGao4YYcdujhhyCGKKJ9E25YooYnZpgihite2CKFL0YYo4MzLlgjgjcWmKOAO/7XI38/5hckfkPeVySJCo543V00diSjk01y9KSUUW40pZVVanSllllmtOVDAQEAIfkEBBYAAAAsFAAeAG4AeACB/9YKAAAAAAAAAAAACP8AAwgcSLCgwYMIEypcyLChw4cQI0qcSLGixYsYM2rcyLGjx48gQ4ocSbKkyZMoU6pcybKly5cMAcicSbNmTZgqberUiTPlzp8ze6IEClToSaI/jZpEulNpSaY8nY6EalPqVKo0rYrEmlWrRa5MvX4FS1RsRbJlzU5EW1StRLZJ3UaE21QuRLpR7TrEW1XvXr5d/cYEHFTwYMIADB8mrHghYpmNFT5OHBnh5MqWH2M+eHlzwc6eB4IOHWC038ltDaOOq3p1XsGuX5+OfVMx7dqtb0O2rXt3bt2Ne/t+Kbw4W8nGk2NFrrx52szOo8v+LL16YM7WszPPLn07d+fevyubDy/eOPny6NOrX8++vfv38OPLn0+/vv37+Oufz492P3+w/v23XEIC8hVggWERiCBcBy6YGnYOktVghNMRROGFGGao4YYcdujhhyCGKKJ9E25YooYnZpgihite2CKFL0YYo4MzLlgjgjcWmKOAO/7XI38/5hckfkPeVySJCo543V00diSjk01y9KSUUW40pZVVanSllllmtOVDAQEAOw=="}];</script>
<script>
// PGIF : lire, rogner, réduire et réécrire un GIF animé directement dans le téléphone.
// Pas de backtick ni de « dollar-accolade » ici : ce fichier est collé tel quel dans le serveur.
window.PGIF = (function () {
  // ---------- Lecture ----------
  function lzwDecode(minSize, data, n) {
    const out = new Uint8Array(n);
    const clear = 1 << minSize, eoi = clear + 1;
    const prefix = new Int16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
    for (let i = 0; i < clear; i++) suffix[i] = i;
    let size = minSize + 1, mask = (1 << size) - 1, avail = clear + 2, old = -1, first = 0;
    let bits = 0, datum = 0, op = 0, ip = 0, top = 0;
    while (op < n) {
      if (top === 0) {
        while (bits < size) { if (ip >= data.length) return out; datum |= data[ip++] << bits; bits += 8; }
        let code = datum & mask; datum >>= size; bits -= size;
        if (code === clear) { size = minSize + 1; mask = (1 << size) - 1; avail = clear + 2; old = -1; continue; }
        if (code === eoi) break;
        if (old === -1) { out[op++] = suffix[code]; old = code; first = code; continue; }
        const inCode = code;
        if (code >= avail) { stack[top++] = first; code = old; }
        while (code > clear) { stack[top++] = suffix[code]; code = prefix[code]; }
        first = suffix[code];
        stack[top++] = first;
        if (avail < 4096) {
          prefix[avail] = old; suffix[avail] = first; avail++;
          if ((avail & mask) === 0 && avail < 4096) { size++; mask += avail; }
        }
        old = inCode;
      }
      top--; out[op++] = stack[top];
    }
    return out;
  }

  // Parcourt les blocs du GIF ; onImage reçoit chaque image (si wantData, avec ses pixels).
  function walk(u8, onImage, wantData) {
    let p = 6;
    const rd16 = () => { const v = u8[p] | (u8[p + 1] << 8); p += 2; return v; };
    const W = rd16(), H = rd16(), f = u8[p++]; p += 2;
    let gct = null;
    if (f & 0x80) { const n = 1 << ((f & 7) + 1); gct = u8.subarray(p, p + n * 3); p += n * 3; }
    let gce = { disp: 0, trans: -1, delay: 10 };
    while (p < u8.length) {
      const b = u8[p++];
      if (b === 0x3B) break;
      if (b === 0x21) {
        const lab = u8[p++];
        if (lab === 0xF9 && u8[p] === 4) {
          const pf = u8[p + 1], d = u8[p + 2] | (u8[p + 3] << 8), ti = u8[p + 4];
          gce = { disp: (pf >> 2) & 7, trans: (pf & 1) ? ti : -1, delay: d };
          p += 5;
        }
        let s; while (p < u8.length && (s = u8[p++])) p += s;
        continue;
      }
      if (b === 0x2C) {
        const x = rd16(), y = rd16(), w = rd16(), h = rd16(), lf = u8[p++];
        let ct = gct;
        if (lf & 0x80) { const n = 1 << ((lf & 7) + 1); ct = u8.subarray(p, p + n * 3); p += n * 3; }
        const mcs = u8[p++];
        const start = p; let tot = 0, s;
        while (p < u8.length && (s = u8[p++])) { tot += s; p += s; }
        let data = null;
        if (wantData) {
          data = new Uint8Array(tot); let q = start, o = 0;
          while ((s = u8[q++])) { data.set(u8.subarray(q, q + s), o); o += s; q += s; }
        }
        if (onImage({ x, y, w, h, ct, inter: !!(lf & 0x40), mcs, data, gce }) === false) break;
        gce = { disp: 0, trans: -1, delay: 10 };
        continue;
      }
      break;
    }
    return { W, H };
  }

  // Décode en images complètes RGBA. Si le GIF est très long, on garde une image sur « pas ».
  function decode(u8, maxPixels) {
    const head = String.fromCharCode.apply(null, Array.from(u8.subarray(0, 6)));
    if (head !== "GIF87a" && head !== "GIF89a") throw new Error("pas un GIF");
    let count = 0;
    const dims = walk(u8, () => { count++; }, false);
    const W = dims.W, H = dims.H;
    if (!W || !H || !count) throw new Error("GIF vide");
    const step = Math.max(1, Math.ceil(count * W * H / (maxPixels || 24e6)));
    const canvas = new Uint8ClampedArray(W * H * 4);
    const frames = [];
    let i = 0, pending = 0;
    walk(u8, (im) => {
      const g = im.gce;
      const prev = g.disp === 3 ? canvas.slice(0) : null;
      const idx = lzwDecode(im.mcs, im.data, im.w * im.h);
      const rows = [];
      if (im.inter) { [[0, 8], [4, 8], [2, 4], [1, 2]].forEach((ps) => { for (let r = ps[0]; r < im.h; r += ps[1]) rows.push(r); }); }
      for (let r = 0; r < im.h; r++) {
        const dy = im.inter ? rows[r] : r, yy = im.y + dy;
        if (yy >= H) continue;
        for (let c = 0; c < im.w; c++) {
          const k = idx[r * im.w + c], xx = im.x + c;
          if (k === g.trans || xx >= W || !im.ct || k * 3 + 2 >= im.ct.length) continue;
          const o = (yy * W + xx) * 4;
          canvas[o] = im.ct[k * 3]; canvas[o + 1] = im.ct[k * 3 + 1]; canvas[o + 2] = im.ct[k * 3 + 2]; canvas[o + 3] = 255;
        }
      }
      pending += (g.delay < 2 ? 10 : g.delay) * 10;
      if (i % step === 0) { frames.push({ rgba: canvas.slice(0), delay: pending }); pending = 0; }
      else if (frames.length) { frames[frames.length - 1].delay += pending; pending = 0; }
      i++;
      if (g.disp === 2) {
        for (let r = im.y; r < Math.min(H, im.y + im.h); r++) canvas.fill(0, (r * W + im.x) * 4, (r * W + Math.min(W, im.x + im.w)) * 4);
      } else if (g.disp === 3 && prev) canvas.set(prev);
    }, true);
    return { w: W, h: H, frames, count };
  }

  // Une image fixe (photo, PNG...) devient un GIF d'une seule image.
  async function fromImageFile(file) {
    const bmp = await createImageBitmap(file);
    const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
    const x = c.getContext("2d"); x.drawImage(bmp, 0, 0);
    return { w: c.width, h: c.height, frames: [{ rgba: x.getImageData(0, 0, c.width, c.height).data, delay: 1000 }], count: 1 };
  }

  // ---------- Écriture ----------
  function medianCut(samples, n) {
    let boxes = [Array.from({ length: samples.length / 3 }, (_, i) => i)];
    const range = (b, ch) => { let lo = 255, hi = 0; for (const i of b) { const v = samples[i * 3 + ch]; if (v < lo) lo = v; if (v > hi) hi = v; } return [hi - lo, lo, hi]; };
    while (boxes.length < n) {
      let best = -1, bestScore = -1, bestCh = 0;
      boxes.forEach((b, bi) => {
        if (b.length < 2) return;
        for (let ch = 0; ch < 3; ch++) { const r = range(b, ch)[0] * Math.sqrt(b.length); if (r > bestScore) { bestScore = r; best = bi; bestCh = ch; } }
      });
      if (best < 0 || bestScore <= 0) break;
      const b = boxes[best].sort((a, c) => samples[a * 3 + bestCh] - samples[c * 3 + bestCh]);
      const mid = b.length >> 1;
      boxes.splice(best, 1, b.slice(0, mid), b.slice(mid));
    }
    return boxes.map((b) => { let r = 0, g = 0, bl = 0; for (const i of b) { r += samples[i * 3]; g += samples[i * 3 + 1]; bl += samples[i * 3 + 2]; } const n2 = b.length || 1; return [Math.round(r / n2), Math.round(g / n2), Math.round(bl / n2)]; });
  }

  function writer() {
    let buf = new Uint8Array(1 << 16), len = 0;
    const grow = (n) => { if (len + n > buf.length) { let s = buf.length * 2; while (s < len + n) s *= 2; const nb = new Uint8Array(s); nb.set(buf.subarray(0, len)); buf = nb; } };
    return {
      byte(b) { grow(1); buf[len++] = b; },
      word(w) { grow(2); buf[len++] = w & 255; buf[len++] = (w >> 8) & 255; },
      bytes(a, n) { grow(n); buf.set(a.subarray(0, n), len); len += n; },
      str(s) { for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i)); },
      out() { return buf.slice(0, len); }
    };
  }

  function lzwEncode(idx, minSize, wr) {
    wr.byte(minSize);
    const clear = 1 << minSize, eoi = clear + 1;
    let size = minSize + 1, next = eoi + 1, dict = new Map();
    let cur = 0, nbits = 0, bl = 0;
    const blk = new Uint8Array(255);
    const emit = (code) => {
      cur |= code << nbits; nbits += size;
      while (nbits >= 8) { blk[bl++] = cur & 255; cur >>>= 8; nbits -= 8; if (bl === 255) { wr.byte(255); wr.bytes(blk, 255); bl = 0; } }
    };
    emit(clear);
    let prefix = idx[0];
    for (let i = 1; i < idx.length; i++) {
      const k = idx[i], key = prefix * 256 + k, v = dict.get(key);
      if (v !== undefined) { prefix = v; continue; }
      emit(prefix);
      if (next === 4096) { emit(clear); dict = new Map(); size = minSize + 1; next = eoi + 1; }
      else { if (next >= (1 << size)) size++; dict.set(key, next++); }
      prefix = k;
    }
    emit(prefix); emit(eoi);
    if (nbits > 0) { blk[bl++] = cur & 255; if (bl === 255) { wr.byte(255); wr.bytes(blk, 255); bl = 0; } }
    if (bl) { wr.byte(bl); wr.bytes(blk, bl); }
    wr.byte(0);
  }

  // frames : [{ rgba, delay }] déjà à la taille w × h. Le transparent devient noir (comme la vitre).
  // Chaque image a sa propre palette : les couleurs restent fidèles même si la scène change.
  function encode(frames, w, h, colors) {
    let bits = 1; while ((1 << bits) < colors) bits++;
    const size = 1 << bits;
    const wr = writer();
    wr.str("GIF89a"); wr.word(w); wr.word(h); wr.byte(0x70); wr.byte(0); wr.byte(0);
    if (frames.length > 1) { wr.byte(0x21); wr.byte(0xFF); wr.byte(11); wr.str("NETSCAPE2.0"); wr.byte(3); wr.byte(1); wr.word(0); wr.byte(0); }
    const idx = new Uint8Array(w * h), cache = new Int16Array(32768);
    const every = Math.max(1, Math.floor(w * h / 12000));
    frames.forEach((f) => {
      const px = f.rgba, samples = [];
      for (let i = 0; i < w * h; i += every) { const a = px[i * 4 + 3] / 255; samples.push(px[i * 4] * a, px[i * 4 + 1] * a, px[i * 4 + 2] * a); }
      const pal = medianCut(Uint8Array.from(samples), colors);
      cache.fill(-1);
      for (let i = 0; i < w * h; i++) {
        const a = px[i * 4 + 3] / 255, r = px[i * 4] * a, g = px[i * 4 + 1] * a, b = px[i * 4 + 2] * a;
        const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        let v = cache[key];
        if (v < 0) {
          let bd = 1e9; v = 0;
          for (let j = 0; j < pal.length; j++) { const dr = pal[j][0] - r, dg = pal[j][1] - g, db = pal[j][2] - b, d = dr * dr * 2 + dg * dg * 4 + db * db * 3; if (d < bd) { bd = d; v = j; } }
          cache[key] = v;
        }
        idx[i] = v;
      }
      wr.byte(0x21); wr.byte(0xF9); wr.byte(4); wr.byte(0x04); wr.word(Math.max(2, Math.round(f.delay / 10))); wr.byte(0); wr.byte(0);
      wr.byte(0x2C); wr.word(0); wr.word(0); wr.word(w); wr.word(h); wr.byte(0x80 | (bits - 1));
      for (let j = 0; j < size; j++) { const c = pal[j] || [0, 0, 0]; wr.byte(c[0]); wr.byte(c[1]); wr.byte(c[2]); }
      lzwEncode(idx, Math.max(2, bits), wr);
    });
    wr.byte(0x3B);
    return wr.out();
  }

  // Rogne puis réduit à la taille voulue, sur fond noir.
  function resample(src, crop, ow, oh) {
    const sc = document.createElement("canvas"); sc.width = src.w; sc.height = src.h;
    const sx = sc.getContext("2d");
    const dc = document.createElement("canvas"); dc.width = ow; dc.height = oh;
    const dx = dc.getContext("2d", { willReadFrequently: true }); dx.imageSmoothingQuality = "high";
    return src.frames.map((f) => {
      sx.putImageData(new ImageData(f.rgba, src.w, src.h), 0, 0);
      dx.fillStyle = "#000"; dx.fillRect(0, 0, ow, oh);
      dx.drawImage(sc, crop.x, crop.y, crop.w, crop.h, 0, 0, ow, oh);
      return { rgba: dx.getImageData(0, 0, ow, oh).data, delay: f.delay };
    });
  }
  function keepEvery(frames, k) {
    if (k <= 1) return frames;
    const out = [];
    frames.forEach((f, i) => { if (i % k === 0) out.push({ rgba: f.rgba, delay: f.delay }); else out[out.length - 1].delay += f.delay; });
    return out;
  }

  // Rogne, réduit et compresse jusqu'à passer sous « limit » octets.
  async function process(src, crop, maxW, maxH, limit, maxFrames) {
    const pause = () => new Promise((r) => setTimeout(r, 0));
    let frames0 = src.frames;
    if (maxFrames && frames0.length > maxFrames) frames0 = keepEvery(frames0, Math.ceil(frames0.length / maxFrames));
    const base = { w: src.w, h: src.h, frames: frames0 };
    const fit = Math.min(1, maxW / crop.w, maxH / crop.h);
    const tries = [[1, 128, 1], [1, 64, 1], [1, 64, 2], [0.8, 48, 2], [0.65, 32, 2], [0.5, 32, 3], [0.4, 16, 4]];
    let last = null, cache = {};
    for (const t of tries) {
      const ow = Math.max(8, Math.round(crop.w * fit * t[0])), oh = Math.max(8, Math.round(crop.h * fit * t[0]));
      const key = ow + "x" + oh;
      if (!cache[key]) { await pause(); cache = {}; cache[key] = resample(base, crop, ow, oh); }
      await pause();
      const fr = keepEvery(cache[key], t[2]);
      const bytes = encode(fr, ow, oh, t[1]);
      last = { bytes, w: ow, h: oh, frames: fr.length };
      if (bytes.length <= limit) return last;
    }
    return last;
  }

  // Le GIF à sa taille finale sur la pastille, avec les coins arrondis (en noir, comme l'écran).
  async function toBox(src, w, h, radius, limit, maxFrames) {
    const pause = () => new Promise((r) => setTimeout(r, 0));
    let fr = src.frames;
    if (maxFrames && fr.length > maxFrames) fr = keepEvery(fr, Math.ceil(fr.length / maxFrames));
    await pause();
    const frames = resample({ w: src.w, h: src.h, frames: fr }, { x: 0, y: 0, w: src.w, h: src.h }, w, h);
    const r = Math.min(radius, w / 2, h / 2);
    if (r > 0) {
      for (let y = 0; y < h; y++) {
        const dy = y < r ? r - y - 0.5 : y > h - r - 1 ? y - (h - r) + 0.5 : -1;
        if (dy < 0) continue;
        const cut = Math.ceil(r - Math.sqrt(Math.max(0, r * r - dy * dy)));
        for (const f of frames) for (let x = 0; x < cut; x++) for (const xx of [x, w - 1 - x]) { const o = (y * w + xx) * 4; f.rgba[o] = f.rgba[o + 1] = f.rgba[o + 2] = 0; f.rgba[o + 3] = 255; }
      }
    }
    let last = null;
    for (const t of [[128, 1], [64, 1], [64, 2], [32, 2], [32, 3], [16, 4]]) {
      await pause();
      const f2 = keepEvery(frames, t[1]);
      const bytes = encode(f2, w, h, t[0]);
      last = bytes;
      if (bytes.length <= limit) return bytes;
    }
    return last;
  }

  function toBase64(u8) {
    let bin = "";
    for (let i = 0; i < u8.length; i += 32768) bin += String.fromCharCode.apply(null, Array.from(u8.subarray(i, i + 32768)));
    return btoa(bin);
  }

  return { decode, fromImageFile, encode, process, toBox, toBase64 };
})();

</script>
<script>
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

</script>
<script>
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

</script>
</body>
</html>
`;

export default {
  async fetch(req: Request, env: any, ctx: any): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    const ns = ctx.exports.Group;
    const group = (id: string) => ns.get(ns.idFromName(id));
    const missing = () => json({ error: "Groupe introuvable." }, 404);
    const answer = (r: any, ok = 200) => (r === null ? missing() : r.error ? json(r, r.taken ? 409 : 400) : json(r, ok));

    try {
      if (req.method === "OPTIONS") {
        return new Response(null, {
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "GET, POST, PUT, DELETE",
            "access-control-allow-headers": "content-type",
          },
        });
      }

      if (req.method === "GET" && (p === "/" || /^\/g\/[a-z0-9]{10}$/.test(p))) {
        return new Response(APP_HTML, {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
        });
      }
      if (p === "/manifest.webmanifest") {
        return new Response(JSON.stringify(MANIFEST), { headers: { "content-type": "application/manifest+json" } });
      }
      if (p === "/sw.js") {
        return new Response(SW, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" } });
      }
      if (ICONS[p]) {
        return new Response(b64(ICONS[p]), { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
      }

      if (p === "/api/groups" && req.method === "POST") {
        const b = await body(req);
        const name = clean(b.name, MAX_GROUP);
        if (!name) return json({ error: "Donne un nom au groupe." }, 400);
        for (let i = 0; i < 3; i++) {
          const id = newId();
          if (await group(id).create(name)) return json({ id, name }, 201);
        }
        return json({ error: "Réessaie dans un instant." }, 500);
      }


      const later = (pr: Promise<any>) => { if (ctx && ctx.waitUntil) ctx.waitUntil(pr.catch(() => null)); else pr.catch(() => null); };
      const config = () => ns.get(ns.idFromName("config"));
      if (p === "/api/push/key" && req.method === "GET") return json({ key: (await config().vapidKey()).pub });

      // ---------- Pastille à plusieurs groupes ----------
      const pid = (code: string) => ns.get(ns.idFromName("pastille:" + code));
      if (p === "/api/pastilles" && req.method === "POST") {
        const b = await body(req);
        const owner = clean(b.owner, MAX_NAME);
        for (let i = 0; i < 3; i++) {
          const id = newId();
          if (await pid(id).pastilleCreate(owner)) return json({ id }, 201);
        }
        return json({ error: "Réessaie dans un instant." }, 500);
      }
      const pm = p.match(/^\/api\/pastilles\/([a-z0-9]{10})(\/[a-z]+)?(?:\/(\d{1,10}))?$/);
      if (pm) {
        const P = pid(pm[1]);
        const cfg = await P.pastilleGet();
        if (!cfg) return json({ error: "Pastille introuvable." }, 404);
        const sub = pm[2] || "";
        if (sub === "" && req.method === "GET") {
          const names = await Promise.all(cfg.groups.map((g: any) => group(g.id).info().then((i: any) => (i ? i.name : null)).catch(() => null)));
          return json(Object.assign({}, cfg, { groups: cfg.groups.map((g: any, i: number) => Object.assign({}, g, { name: names[i] })) }));
        }
        if (sub === "" && req.method === "PUT") return json(await P.pastilleSet(cleanPastille(cfg, await body(req))));
        if (sub === "/latest" && req.method === "GET") {
          const now = Date.now();
          const on = cfg.groups.filter((g: any) => g.on);
          const results = await Promise.all(on.map(async (g: any) => {
            const st = group(g.id);
            const [data, inf] = await Promise.all([st.latest(g.n || cfg.owner || "").catch(() => null), st.info().catch(() => null)]);
            return { g, name: inf ? inf.name : "", data: data ? renumber(data, g.slot) : null };
          }));
          const out = mergeLatest(cfg, results, now);
          return out ? json(out) : json({ screen: "idle", now, msg: null, reminder: null, poll: null, birthday: null, tag: null, msgs: [], countdowns: [], weather: null,
            snd: "retro", night: true, color: COLORS[0], who: "both", idle: { show: "all", count: 3, per: 10, times: true, newFor: 60 }, groups: 0 });
        }
        if (sub === "/media" && pm[3] && req.method === "GET") {
          const k = Number(pm[3]), slot = Math.floor(k / SLOT), mid = k % SLOT;
          const g = cfg.groups.find((x: any) => x.slot === slot);
          const f = g ? await group(g.id).media(mid) : null;
          if (!f) return new Response("Introuvable", { status: 404 });
          return new Response(f.data, {
            headers: { "content-type": f.mime, "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*" },
          });
        }
        return new Response("Introuvable", { status: 404 });
      }

      const m = p.match(/^\/api\/groups\/([a-z0-9]{10})(\/[a-z]+)?(?:\/(\d{1,9}))?(?:\/([a-z]+))?$/);
      if (m) {
        const g = group(m[1]);
        const sub = m[2] || "", id = m[3] ? Number(m[3]) : null, act = m[4] || "";

        if (sub === "" && req.method === "GET") return answer(await g.info());

        if (sub === "/messages" && req.method === "GET") {
          const since = Math.max(0, Number(url.searchParams.get("since")) || 0);
          return answer(await g.list(since));
        }

        if (sub === "/messages" && req.method === "POST") {
          const b = await body(req);
          const n = clean(b.n, MAX_NAME);
          const msg = clean(b.m, MAX_MSG);
          const img = media(b.img, "png", MAX_IMG);
          const imgs = media(b.imgs, "png", MAX_SMALL);
          const emo = media(b.emo, "png", MAX_EMO);
          const gif = media(b.gif, "gif", MAX_GIF);
          if (gif === "bad") return json({ error: "Ce GIF est trop lourd ou abîmé (1 Mo maximum)." }, 400);
          if (img === "bad" || imgs === "bad" || emo === "bad") return json({ error: "Image du message invalide." }, 400);
          if (!n || (!msg && !gif)) return json({ error: "Il manque ton prénom, un message ou un GIF." }, 400);
          let gw: number | null = null, gh: number | null = null;
          if (gif) {
            const d = new DataView(gif);
            gw = d.getUint16(6, true);
            gh = d.getUint16(8, true);
            if (!gw || !gh || gw > 2000 || gh > 2000) return json({ error: "Ce GIF est trop grand." }, 400);
          }
          const r = await g.post({
            n, m: msg,
            a: ANIMS.includes(b.a) ? b.a : "ghost",
            s: STYLES.includes(b.s) ? b.s : "bubble",
            img: msg ? img : null, imgs: msg ? imgs : null, emo, gif, gw, gh,
            lay: cleanLayout(b.lay),
          });
          if (r && !r.error) later(g.notify({ title: "", body: msg ? n + " : " + msg : n + " a envoyé un GIF", tag: "msg" }, n));
          return answer(r, 201);
        }

        // Notifications : ce téléphone s'abonne (ou se désabonne) aux nouvelles du groupe.
        if (sub === "/push" && req.method === "PUT") {
          const b = await body(req);
          const n = clean(b.n, MAX_NAME), su = b.sub || {}, keys = su.keys || {};
          const endpoint = String(su.endpoint || ""), p256dh = String(keys.p256dh || ""), auth = String(keys.auth || "");
          if (!n) return json({ error: "Ajoute ton prénom." }, 400);
          if (!pushHostOk(endpoint) || !/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) return json({ error: "Abonnement invalide." }, 400);
          return answer(await g.pushAdd(m[1], n, { endpoint, p256dh, auth }, await config().vapidKey()));
        }
        if (sub === "/push" && req.method === "DELETE") {
          const b = await body(req);
          return answer(await g.pushRemove(String(b.endpoint || "")));
        }

        if (sub === "/settings" && req.method === "PUT") return answer(await g.settings(await body(req)));

        if (sub === "/member" && req.method === "PUT") {
          const b = await body(req);
          const n = clean(b.n, MAX_NAME);
          if (!n) return json({ error: "Ajoute ton prénom." }, 400);
          const color = b.color === undefined || b.color === null ? null : String(b.color);
          if (color !== null && !BUBBLES.includes(color)) return json({ error: "Couleur inconnue." }, 400);
          let bday: string | undefined = undefined;
          if (typeof b.bday === "string") {
            bday = b.bday;
            const ok = bday === "" || (/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(bday));
            if (!ok) return json({ error: "Date d'anniversaire invalide." }, 400);
          }
          const bimg = media(b.bimg, "png", MAX_SMALL);
          if (bimg === "bad") return json({ error: "Image d'anniversaire invalide." }, 400);
          return answer(await g.member(n, color, bday, bimg));
        }

        // L'icône de profil d'une personne du groupe (vide = retour au fantôme).
        if (sub === "/avatar" && req.method === "PUT") {
          const b = await body(req);
          const n = clean(b.n, MAX_NAME);
          if (!n) return json({ error: "Ajoute ton prénom." }, 400);
          const av = media(b.av, "gif", MAX_AV);
          if (av === "bad") return json({ error: "Icône invalide." }, 400);
          if (av) {
            const d = new DataView(av);
            if (d.getUint16(6, true) > 256 || d.getUint16(8, true) > 256) return json({ error: "Icône trop grande." }, 400);
          }
          return answer(await g.setAvatar(n, av));
        }

        if (sub === "/reminders" && id === null && req.method === "GET") return answer(await g.reminders());
        if (sub === "/reminders" && id === null && req.method === "POST") {
          const b = await body(req);
          const text = clean(b.text, 60), by = clean(b.n, MAX_NAME);
          const rep = REPEAT.includes(b.rep) ? b.rep : "once";
          const days = Array.isArray(b.days) ? Array.from(new Set(b.days.map(Number).filter((d: number) => d >= 0 && d <= 6))).sort() as number[] : [];
          const time = typeof b.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time) ? b.time : null;
          const img = media(b.img, "png", MAX_SMALL);
          if (!text || !time) return json({ error: "Il manque le texte ou l'heure du rappel." }, 400);
          if (rep === "week" && !days.length) return json({ error: "Choisis au moins un jour." }, 400);
          if (img === "bad") return json({ error: "Image du rappel invalide." }, 400);
          return answer(await g.addReminder({ text, img, rep, days, time, by }), 201);
        }
        if (sub === "/reminders" && id !== null && req.method === "POST" && (act === "done" || act === "test")) return answer(await g.reminderAction(id, act));
        if (sub === "/reminders" && id !== null && req.method === "DELETE") return answer(await g.reminderAction(id, "delete"));

        if (sub === "/countdowns" && id === null && req.method === "GET") return answer(await g.listCountdowns());
        if (sub === "/countdowns" && id === null && req.method === "POST") {
          const b = await body(req);
          const title = clean(b.title, 40), by = clean(b.n, MAX_NAME);
          const date = typeof b.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : null;
          const img = media(b.img, "png", MAX_SMALL);
          if (!title || !date) return json({ error: "Il manque le titre ou la date." }, 400);
          if (img === "bad") return json({ error: "Image invalide." }, 400);
          return answer(await g.addCountdown({ title, date, img, by }), 201);
        }
        if (sub === "/countdowns" && id !== null && req.method === "DELETE") return answer(await g.deleteCountdown(id));

        if (sub === "/poll" && id === null && req.method === "GET") return answer(await g.poll());
        if (sub === "/poll" && id === null && req.method === "POST") {
          const b = await body(req);
          const q = clean(b.q, 60), by = clean(b.n, MAX_NAME);
          const opts = (Array.isArray(b.opts) ? b.opts : []).map((o: any) => clean(o, 14)).filter(Boolean).slice(0, 3);
          if (!q || !by || opts.length < 2) return json({ error: "Il faut une question et au moins 2 réponses." }, 400);
          const qimg = media(b.qimg, "png", MAX_SMALL);
          const oimg = opts.map((_: any, i: number) => media(Array.isArray(b.oimg) ? b.oimg[i] : null, "png", MAX_SMALL));
          if (qimg === "bad" || oimg.includes("bad")) return json({ error: "Image du sondage invalide." }, 400);
          const pr = await g.addPoll({ q, opts, by, qimg, oimg });
          if (pr && !pr.error) later(g.notify({ title: "", body: by + " lance un sondage : " + q, tag: "poll" }, by));
          return answer(pr, 201);
        }
        if (sub === "/poll" && id !== null && req.method === "POST" && (act === "vote" || act === "close")) {
          const b = await body(req);
          const n = clean(b.n, MAX_NAME);
          if (act === "vote" && !n) return json({ error: "Ajoute ton prénom." }, 400);
          return answer(await g.pollAction(id, act, n, Number(b.opt)));
        }

        if (sub === "/media" && id !== null && req.method === "GET") {
          const f = await g.media(id);
          if (!f) return new Response("Introuvable", { status: 404 });
          return new Response(f.data, {
            headers: { "content-type": f.mime, "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*" },
          });
        }

        // Ce que la pastille vient chercher : quoi afficher, et tout ce qu'il faut pour le dessiner.
        if (sub === "/latest" && req.method === "GET") return answer(await g.latest(clean(url.searchParams.get("moi"), MAX_NAME)));
      }

      return new Response("Introuvable", { status: 404 });
    } catch (e) {
      return json({ error: "Erreur du serveur." }, 500);
    }
  },
};
