// src/routes/bots.js
import { Router } from "express";
import { db } from "../db/index.js";
import { authMiddleware, requireAdmin } from '../middlewares/auth.js'

const r = Router();

// Listar bots
r.get("/bots", (req, res) => {
  const rows = db.prepare(`SELECT * FROM bots ORDER BY id DESC`).all();
  res.json({ rows });
});

// Crear bot
r.post("/bots", (req, res) => {
  const {
    name, kind = "n8n",
    base_url, webhook_path,
    auth_type = "basic", basic_user, basic_pass, bearer_token,
    is_active = 1,
  } = req.body || {};

  if (!name) return res.status(400).json({ error: "name requerido" });

  const stmt = db.prepare(`
    INSERT INTO bots (name, kind, base_url, webhook_path, auth_type, basic_user, basic_pass, bearer_token, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))
  `);
  const info = stmt.run(name, kind, base_url, webhook_path, auth_type, basic_user, basic_pass, bearer_token, is_active ? 1 : 0);
  res.json({ id: info.lastInsertRowid });
});

// Actualizar bot
r.put("/bots/:id", (req, res) => {
  const id = Number(req.params.id);
  const bot = db.prepare(`SELECT * FROM bots WHERE id=?`).get(id);
  if (!bot) return res.status(404).json({ error: "bot no encontrado" });

  const fields = ["name","kind","base_url","webhook_path","auth_type","basic_user","basic_pass","bearer_token","is_active"];
  const payload = {};
  for (const f of fields) if (f in req.body) payload[f] = req.body[f];

  const sets = Object.keys(payload).map(k => `${k}=@${k}`).join(", ");
  db.prepare(`UPDATE bots SET ${sets} WHERE id=@id`).run({ ...payload, id });
  res.json({ ok: true });
});

// Eliminar bot
r.delete("/bots/:id", (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`DELETE FROM bots WHERE id=?`).run(id);
  db.prepare(`DELETE FROM channel_bots WHERE bot_id=?`).run(id);
  res.json({ ok: true });
});

// Probar webhook del bot
r.post("/bots/:id/test", async (req, res) => {
  const id = Number(req.params.id);
  const bot = db.prepare(`SELECT * FROM bots WHERE id=?`).get(id);
  if (!bot) return res.status(404).json({ error: "bot no encontrado" });

  const sample = req.body?.sample || { from:"999999999", text:"hola", channel:"test" };

  try {
    const url = new URL(bot.base_url || "");
    if (bot.webhook_path) url.pathname = bot.webhook_path.startsWith("/") ? bot.webhook_path : ("/"+bot.webhook_path);

    const headers = { "Content-Type": "application/json" };
    if (bot.auth_type === "basic" && bot.basic_user) {
      headers.Authorization = "Basic " + Buffer.from(`${bot.basic_user}:${bot.basic_pass||""}`).toString("base64");
    } else if (bot.auth_type === "bearer" && bot.bearer_token) {
      headers.Authorization = `Bearer ${bot.bearer_token}`;
    }

    const fetchRes = await fetch(url.toString(), { method:"POST", headers, body: JSON.stringify(sample) });
    const txt = await fetchRes.text();
    let data; try { data = JSON.parse(txt); } catch { data = { text: txt } }
    res.json({ ok: fetchRes.ok, status: fetchRes.status, data });
  } catch (e) {
    res.status(500).json({ ok:false, error: e.message });
  }
});

function getActiveBotForChannel(channelId) {
  // 1) tabla channel_bots (si la usas)
  const byTable = db.prepare(`
    SELECT b.id
    FROM channel_bots cb
    JOIN bots b ON b.id = cb.bot_id
    WHERE cb.channel_id=? AND cb.is_active=1
    ORDER BY cb.priority ASC LIMIT 1
  `).get(channelId);
  if (byTable?.id) return byTable.id;

  // 2) columnas directas en channels (si las tienes)
  const byCols = db.prepare(`
    SELECT bot_id FROM channels WHERE id=? AND bot_enabled=1
  `).get(channelId);
  if (byCols?.bot_id) return byCols.bot_id;

  return null;
}

export function resolveBotForIncoming({ connectionId, channelId }) {
  // Bot por conexión (si está activo)
  const byConn = db.prepare(`
    SELECT bot_id FROM connection_bots WHERE connection_id=? AND is_active=1
  `).get(connectionId);
  if (byConn?.bot_id) return byConn.bot_id;

  // Fallback: bot del canal
  return getActiveBotForChannel(channelId);
}


export async function callBotWebhook(botId, sample) {
  const bot = db.prepare(`SELECT * FROM bots WHERE id=?`).get(botId);
  if (!bot) throw new Error("bot no encontrado");

  const url = new URL(bot.base_url || "");
  if (bot.webhook_path)
    url.pathname = bot.webhook_path.startsWith("/")
      ? bot.webhook_path
      : "/" + bot.webhook_path;

  const headers = { "Content-Type": "application/json" };
  if (bot.auth_type === "basic" && bot.basic_user) {
    headers.Authorization =
      "Basic " +
      Buffer.from(`${bot.basic_user}:${bot.basic_pass || ""}`).toString("base64");
  } else if (bot.auth_type === "bearer" && bot.bearer_token) {
    headers.Authorization = `Bearer ${bot.bearer_token}`;
  }

  const resp = await fetch(url.toString(), {
    method: "POST",
    headers,
    body: JSON.stringify(sample),
  });

  const text = await resp.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { text }; }

  return { ok: resp.ok, status: resp.status, data };
}

export default r;
