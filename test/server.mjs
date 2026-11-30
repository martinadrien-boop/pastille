import http from "node:http";
import { DatabaseSync } from "node:sqlite";
const mod = await import("../pastille-app/src/index.ts");
const { Group } = mod; const worker = mod.default;
function fakeSql() { const db = new DatabaseSync(":memory:"); return { exec(q, ...p) { const st = db.prepare(q); p = p.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v)); let rows; if (/^\s*(SELECT|INSERT[\s\S]*RETURNING)/i.test(q)) rows = st.all(...p); else { st.run(...p); rows = []; } return { toArray: () => rows, one: () => rows[0] }; } }; }
const inst = new Map();
const ctx = { exports: { Group: { idFromName: (n) => n, get: (id) => { if (!inst.has(id)) inst.set(id, new Group({ storage: { sql: fakeSql() } }, {})); return inst.get(id); } } } };
http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const r = await worker.fetch(new Request("http://localhost:8787" + req.url, { method: req.method, headers: req.headers, body: ["GET","HEAD"].includes(req.method) ? undefined : body }), {}, ctx);
  res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
}).listen(8787, () => console.log("ready"));
