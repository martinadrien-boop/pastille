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
  "/apple-touch-icon.png": "__ICON_180__",
  "/icon-192.png": "__ICON_192__",
  "/icon-512.png": "__ICON_512__",
  "/favicon.ico": "__ICON_192__",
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

const APP_HTML = String.raw`__APP_HTML__`;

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
