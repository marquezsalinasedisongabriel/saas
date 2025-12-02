// src/routes/channels.js
import { Router } from "express";
import { authMiddleware, requireAdmin } from '../middlewares/auth.js'
import { db } from "../db/index.js";

const r = Router();

// Helpers mínimos
function getProviderId(code) {
  const row = db.prepare(`SELECT id FROM providers WHERE code=?`).get(code);
  if (!row) throw new Error(`Provider not found: ${code}`);
  return row.id;
}
function jsonParseSafe(s) { try { return JSON.parse(s || '{}'); } catch { return {}; } }
function jsonStringifySafe(o) { try { return JSON.stringify(o || {}); } catch { return '{}'; } }


// Lista canales + bot activo (si existe)
// --------- Estado agregado en list ----------
r.get("/channels", (req, res) => {
  const rows = db.prepare(`
    SELECT c.*,
      -- bot "activo" (ya lo tenías)
      (SELECT b.name FROM channel_bots cb JOIN bots b ON b.id=cb.bot_id
        WHERE cb.channel_id=c.id AND cb.is_active=1
        ORDER BY cb.priority ASC LIMIT 1) AS bot_name,
      (SELECT b.id FROM channel_bots cb JOIN bots b ON b.id=cb.bot_id
        WHERE cb.channel_id=c.id AND cb.is_active=1
        ORDER BY cb.priority ASC LIMIT 1) AS bot_id,

      -- status calculado: 3 connected, 2 connecting, 1 error, 0 disconnected
      COALESCE((
        SELECT MAX(CASE cc.status
          WHEN 'connected' THEN 3
          WHEN 'connecting' THEN 2
          WHEN 'error' THEN 1
          ELSE 0 END)
        FROM channel_connections cc
        WHERE cc.channel_id = c.id
      ), 0) AS status_rank
    FROM channels c
    ORDER BY c.id DESC
  `).all();
  const mapped = rows.map(r => ({
    ...r,
    status: ['disconnected','error','connecting','connected'][r.status_rank] // 0..3
  }));
  res.json({ rows: mapped });
});

// --------- Conexiones por canal ----------
r.get("/channels/:id/connections", (req, res) => {
  const id = Number(req.params.id);
  const rows = db.prepare(`
    SELECT cc.*, p.code as provider_code, p.name as provider_name
    FROM channel_connections cc
    JOIN providers p ON p.id=cc.provider_id
    WHERE cc.channel_id = ?
    ORDER BY cc.id ASC
  `).all(id).map(r => ({
    ...r,
    credentials: jsonParseSafe(r.credentials),
    meta: jsonParseSafe(r.meta),
  }));
  res.json({ rows });
});

// GET: devuelve bot_id + is_active
r.get("/channels/:id/connections/:connId/bot", authMiddleware, (req, res) => {
  const channelId = Number(req.params.id);
  const connId = Number(req.params.connId);
  const row = db.prepare(`
    SELECT cb.bot_id, cb.is_active
    FROM connection_bots cb
    JOIN channel_connections cc ON cc.id = cb.connection_id
    WHERE cb.connection_id=? AND cc.channel_id=?
    LIMIT 1
  `).get(connId, channelId);
  res.json({ bot_id: row?.bot_id ?? null, is_active: !!row?.is_active });
});


// SET/UPSERT bot para la conexión
// POST: upsert bot por conexión
r.post("/channels/:id/connections/:connId/bot", authMiddleware, (req, res) => {
  try {
    const channelId = Number(req.params.id);
    const connId = Number(req.params.connId);
    const { bot_id, is_active = 1 } = req.body || {};

    // 1) validar conexión y que pertenezca al canal
    const conn = db.prepare(
      `SELECT id, channel_id FROM channel_connections WHERE id=? AND channel_id=?`
    ).get(connId, channelId);
    if (!conn) {
      return res.status(404).json({ error: "connection not found for channel" });
    }

    // 2) si piden limpiar, borrar el mapeo
    if (bot_id == null) {
      db.prepare(`DELETE FROM connection_bots WHERE connection_id=?`).run(connId);
      return res.json({ ok: true, cleared: true });
    }

    // 3) validar bot existente y (opcional) activo
    const bot = db.prepare(
      `SELECT id, is_active FROM bots WHERE id=?`
    ).get(Number(bot_id));
    if (!bot) {
      return res.status(400).json({ error: "bot not found" });
    }
    // si quieres forzar que solo se asigne un bot activo:
    if (bot.is_active !== 1) {
      return res.status(400).json({ error: "bot is not active" });
    }

    // 4) upsert (único por conexión)
    const existing = db.prepare(
      `SELECT id FROM connection_bots WHERE connection_id=?`
    ).get(connId);

    const activeFlag = is_active ? 1 : 0;

    if (existing) {
      db.prepare(
        `UPDATE connection_bots
           SET bot_id=?, is_active=?
         WHERE id=?`
      ).run(Number(bot_id), activeFlag, existing.id);
    } else {
      db.prepare(
        `INSERT INTO connection_bots (connection_id, bot_id, is_active)
         VALUES (?,?,?)`
      ).run(connId, Number(bot_id), activeFlag);
    }

    // (opcional) si manejas prioridad única, asegúrate de tener DEFAULT 0 o null
    // y un UNIQUE(connection_id)

    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ error: e.message || "Internal Server Error" });
  }
});

// upsert por provider_code
r.post("/channels/:id/connections", (req, res) => {
  const id = Number(req.params.id);
  const { provider_code, credentials = {}, meta = {}, is_primary = 1, status } = req.body || {};
  if (!provider_code) return res.status(400).json({ error: "provider_code requerido" });

  const provider_id = getProviderId(provider_code);

  const exist = db.prepare(`
    SELECT id FROM channel_connections WHERE channel_id=? AND provider_id=?
  `).get(id, provider_id);

  const credStr = jsonStringifySafe(credentials);
  const metaStr  = jsonStringifySafe(meta);

  if (exist) {
    db.prepare(`
      UPDATE channel_connections
      SET credentials=?, meta=?, is_primary=COALESCE(?, is_primary),
          status=COALESCE(?, status), updated_at=datetime('now','localtime')
      WHERE id=?
    `).run(credStr, metaStr, is_primary, status, exist.id);
    return res.json({ ok:true, id: exist.id, updated: true });
  } else {
    const info = db.prepare(`
      INSERT INTO channel_connections (channel_id, provider_id, credentials, meta, is_primary, status)
      VALUES (?,?,?,?,?, COALESCE(?, 'disconnected'))
    `).run(id, provider_id, credStr, metaStr, is_primary, status);
    return res.json({ ok:true, id: info.lastInsertRowid, created: true });
  }
});

r.patch("/channels/:id/connections/:connId", (req, res) => {
  const id = Number(req.params.id);
  const connId = Number(req.params.connId);
  const { credentials, meta, is_primary, status } = req.body || {};
  const exist = db.prepare(`SELECT id FROM channel_connections WHERE id=? AND channel_id=?`).get(connId, id);
  if (!exist) return res.status(404).json({ error: "connection not found" });

  db.prepare(`
    UPDATE channel_connections
    SET credentials = COALESCE(?, credentials),
        meta        = COALESCE(?, meta),
        is_primary  = COALESCE(?, is_primary),
        status      = COALESCE(?, status),
        updated_at  = datetime('now','localtime')
    WHERE id=?
  `).run(
    credentials ? jsonStringifySafe(credentials) : null,
    meta ? jsonStringifySafe(meta) : null,
    typeof is_primary === 'number' ? is_primary : null,
    status ?? null,
    connId
  );

  db.prepare(`DELETE FROM connection_bots WHERE connection_id=?`).run(connId);


  res.json({ ok:true });
});

r.delete("/channels/:id/connections/:connId", (req, res) => {
  const id = Number(req.params.id);
  const connId = Number(req.params.connId);
  db.prepare(`DELETE FROM channel_connections WHERE id=? AND channel_id=?`).run(connId, id);
  res.json({ ok:true });
});

// Toggle bot del canal (activar/desactivar)
r.patch("/channels/:id/bot-toggle", (req, res) => {
  const id = Number(req.params.id);
  const { enabled } = req.body || {};
  const ch = db.prepare(`SELECT * FROM channels WHERE id=?`).get(id);
  if (!ch) return res.status(404).json({ error:"canal no encontrado" });
  db.prepare(`UPDATE channels SET bot_enabled=? WHERE id=?`).run(enabled?1:0, id);
  res.json({ ok:true });
});

// Asignar bot activo al canal (dejamos 1 activo)
r.put("/channels/:id/bot", (req, res) => {
  const id = Number(req.params.id);
  const { bot_id } = req.body || {};
  const ch = db.prepare(`SELECT * FROM channels WHERE id=?`).get(id);
  if (!ch) return res.status(404).json({ error:"canal no encontrado" });
  const bot = db.prepare(`SELECT * FROM bots WHERE id=? AND is_active=1`).get(bot_id);
  if (!bot) return res.status(404).json({ error:"bot no encontrado o inactivo" });

  // desactivar todos
  db.prepare(`UPDATE channel_bots SET is_active=0 WHERE channel_id=?`).run(id);
  // upsert del mapping seleccionado
  const exist = db.prepare(`SELECT id FROM channel_bots WHERE channel_id=? AND bot_id=?`).get(id, bot_id);
  if (exist) {
    db.prepare(`UPDATE channel_bots SET is_active=1, priority=1 WHERE id=?`).run(exist.id);
  } else {
    db.prepare(`INSERT INTO channel_bots (channel_id, bot_id, is_active, priority) VALUES (?,?,1,1)`).run(id, bot_id);
  }
  // forzar flag de canal
  db.prepare(`UPDATE channels SET bot_enabled=1 WHERE id=?`).run(id);
  res.json({ ok:true });
});

export default r;
