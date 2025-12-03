// src/routes/wa.routes.js
import { Router } from "express";
import { db } from "../db/index.js";
import { callBotWebhook } from "./bots.js";
import { authMiddleware } from "../middlewares/auth.js";
import {
  startWhatsAppFor,
  resetSession,
  getBaileysState,
  requestPairingCodeFor,
  getSock, // opcional para el sender
} from "../wa/baileys.js";
import {
  cloudWebhookHandler,
  sendCloudText,
  sendCloudTemplate,
} from "../wa/cloud.js";
import { sendEmail as mailSendEmail } from "../mail/mailer.js";
import { logger } from "../logger.js";

const r = Router();

/* ────────────────────────────────────────────────────────────────────────────
   HELPERS
   ──────────────────────────────────────────────────────────────────────────── */
function safeJson(s) { try { return JSON.parse(s || '{}'); } catch { return {}; } }
function toJSON(o) { try { return JSON.stringify(o ?? {}); } catch { return '{}'; } }
function isInt(n) { return Number.isFinite(n) && Math.floor(n) === n; }

function hasTable(name) {
  return !!db
    .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`)
    .get(name);
}
function tableColumns(name) {
  try {
    return db.prepare(`PRAGMA table_info(${name})`).all().map(c => c.name);
  } catch { return []; }
}
function ensureColumn(table, name, ddl) {
  const cols = tableColumns(table);
  if (!cols.includes(name)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
    console.log(`[MIGRATION] ${table}.${name} added`);
  }
}
function noStore(res) {
  res.set({
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    Pragma: "no-cache",
  });
}
function safeState(id) {
  try {
    const st = getBaileysState(id);
    console.log("[WA][safeState] id=", id, " state=", st);
    if (st && typeof st === "object") return st;
  } catch { }
  return { isConnected: false, currentQR: "", state: "unknown" };
}
function extractPhone(row) {
  const candidates = ["telefono", "celular", "numero", "phone", "mobile", "tel"];
  const keys = Object.keys(row || {}).map(k => k.toLowerCase());
  for (let i = 0; i < keys.length; i++) {
    if (candidates.includes(keys[i])) {
      const orig = Object.keys(row)[i];
      return String(row[orig] || "").replace(/[^\d]/g, "");
    }
  }
  return "";
}
function extractEmail(row) {
  const candidates = ["email", "correo", "mail", "e-mail"];
  for (const k of Object.keys(row || {})) {
    if (candidates.includes(String(k).toLowerCase())) {
      const val = String(row[k] || "").trim();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) return val;
    }
  }
  return "";
}
function renderTemplate(tpl, row) {
  let out = String(tpl || "");
  for (const k of Object.keys(row || {})) {
    const re = new RegExp(`{${k}}`, "gi");
    out = out.replace(re, row[k] ?? "");
  }
  return out;
}
function defaultBaileysAccountId() {
  const acc = db.prepare(`
    SELECT id FROM wa_accounts
    WHERE provider='baileys' AND status='active'
    ORDER BY id LIMIT 1
  `).get();
  return acc?.id || null;
}
function hasColumn(table, col) {
  return tableColumns(table).includes(col);
}

/* ────────────────────────────────────────────────────────────────────────────
   CHANNEL CONNECTIONS (helpers)
   ──────────────────────────────────────────────────────────────────────────── */
function providerIdByCode(code) {
  const row = db.prepare(`SELECT id FROM providers WHERE code=?`).get(code);
  return row?.id || null;
}
function getConnectionByChannelAndPA(channelId, providerAccountId) {
  return db.prepare(`
    SELECT cc.*, c.label, p.code AS provider_code, p.id AS provider_id
    FROM channel_connections cc
    JOIN providers p ON p.id=cc.provider_id
    JOIN channels  c ON c.id=cc.channel_id
    WHERE cc.channel_id=? AND cc.provider_account_id=?
  `).get(channelId, providerAccountId);
}
function upsertConnection({ channelId, providerCode, credentials = {}, meta = {}, status = 'disconnected', is_primary = 1 }) {
  const pid = providerIdByCode(providerCode);
  if (!pid) throw new Error(`Provider not found: ${providerCode}`);
  const exist = db.prepare(`SELECT id FROM channel_connections WHERE channel_id=? AND provider_id=?`).get(channelId, pid);
  const credStr = toJSON(credentials);
  const metaStr = toJSON(meta);

  if (exist) {
    db.prepare(`
      UPDATE channel_connections
      SET credentials=?, meta=?, status=?, is_primary=?, updated_at=datetime('now','localtime')
      WHERE id=?
    `).run(credStr, metaStr, status, is_primary ? 1 : 0, exist.id);
    return { id: exist.id, updated: true };
  } else {
    const info = db.prepare(`
      INSERT INTO channel_connections (channel_id, provider_id, credentials, meta, status, is_primary)
      VALUES (?,?,?,?,?,?)
    `).run(channelId, pid, credStr, metaStr, status, is_primary ? 1 : 0);
    return { id: info.lastInsertRowid, created: true };
  }
}
function patchConnection(connId, { credentials, meta, status, is_primary }) {
  db.prepare(`
    UPDATE channel_connections
    SET credentials = COALESCE(?, credentials),
        meta        = COALESCE(?, meta),
        status      = COALESCE(?, status),
        is_primary  = COALESCE(?, is_primary),
        updated_at  = datetime('now','localtime')
    WHERE id=?
  `).run(
    credentials ? toJSON(credentials) : null,
    meta ? toJSON(meta) : null,
    status ?? null,
    (typeof is_primary === 'number' ? is_primary : null),
    connId
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   PREPARED STATEMENTS
   ──────────────────────────────────────────────────────────────────────────── */
const stmts = {
  listChannels: db.prepare(`
    SELECT c.*,
      (SELECT COUNT(1) FROM channel_connections cc WHERE cc.channel_id = c.id) AS connections_count
    FROM channels c
    ORDER BY COALESCE(c.updated_at, c.created_at) DESC
  `),
  listConnsByChannel: db.prepare(`
    SELECT cc.*, p.code AS provider_code, p.name AS provider_name
    FROM channel_connections cc
    JOIN providers p ON p.id = cc.provider_id
    WHERE cc.channel_id = ?
    ORDER BY cc.is_primary DESC, cc.id ASC
  `),
  getConnByChannel: db.prepare(`
    SELECT cc.*, p.code AS provider_code, p.name AS provider_name
    FROM channel_connections cc
    JOIN providers p ON p.id = cc.provider_id
    WHERE cc.channel_id = ?
    ORDER BY cc.is_primary DESC, cc.id ASC
    LIMIT 1
  `),
  getProviderByCode: db.prepare(`SELECT id FROM providers WHERE code = ?`),
  upsertConn: db.transaction((
    channel_id,
    provider_id,
    provider_account_id,
    status,
    isPrimary,
    credentials,
    meta
  ) => {
    const changes = db.prepare(`
    UPDATE channel_connections
    SET
      status      = COALESCE(?, 'disconnected'),
      is_primary  = COALESCE(?, 1),
      credentials = COALESCE(?, '{}'),
      meta        = COALESCE(?, '{}'),
      updated_at  = datetime('now','localtime')
    WHERE channel_id = ?
      AND provider_account_id = COALESCE(?, '')
  `).run(
      status,
      isPrimary,
      JSON.stringify(credentials || {}),
      JSON.stringify(meta || {}),
      channel_id,
      provider_account_id
    ).changes;

    if (!changes) {
      db.prepare(`
      INSERT INTO channel_connections (
        channel_id,
        provider_id,
        provider_account_id,
        status,
        is_primary,
        credentials,
        meta,
        created_at
      )
      VALUES (
        ?, ?, COALESCE(?, ''),
        COALESCE(?, 'disconnected'),
        COALESCE(?, 1),
        COALESCE(?, '{}'),
        COALESCE(?, '{}'),
        datetime('now','localtime')
      )
    `).run(
        channel_id,
        provider_id,
        provider_account_id,
        status,
        isPrimary,
        JSON.stringify(credentials || {}),
        JSON.stringify(meta || {})
      );
    }
  }),
  setStatusById: db.prepare(`
    UPDATE channel_connections
    SET status = ?, updated_at = (datetime('now','localtime'))
    WHERE id = ?
  `),
};

/* ────────────────────────────────────────────────────────────────────────────
   RUTAS: Channels / Connections
   ──────────────────────────────────────────────────────────────────────────── */
r.get('/wa/channels', (req, res) => {
  const rows = stmts.listChannels.all();
  res.json({ rows });
});

r.post('/wa/channels/:id/connections', (req, res) => {
  const channelId = Number(req.params.id);
  if (!isInt(channelId)) return res.status(400).json({ error: 'invalid channel id' });

  //const { provider_id, provider_code, status, is_primary, credentials, meta } = req.body ?? {};
  const { provider_id, provider_code, provider_account_id, status, is_primary, credentials, meta } = req.body ?? {};

  let pid = Number(provider_id);
  if (!pid && provider_code) {
    const prov = stmts.getProviderByCode.get(String(provider_code));
    if (!prov) return res.status(400).json({ error: 'provider not found' });
    pid = prov.id;
  }
  if (!isInt(pid)) return res.status(400).json({ error: 'provider_id or provider_code required' });

  const paid = Number(provider_account_id) || null;
  const info = stmts.upsertConn.run(
    channelId, pid, paid,
    status ?? null,
    is_primary ? 1 : 0,
    toJSON(credentials),
    toJSON(meta)
  );
  res.json({ ok: true, changes: info.changes });
});

r.patch('/wa/connections/:id/status', (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body ?? {};
  if (!isInt(id)) return res.status(400).json({ error: 'invalid id' });
  if (!status) return res.status(400).json({ error: 'status required' });

  const info = stmts.setStatusById.run(String(status), id);
  res.json({ ok: true, changes: info.changes });
});

/* ────────────────────────────────────────────────────────────────────────────
   CHANNELS: resumen y conexiones
   ──────────────────────────────────────────────────────────────────────────── */
r.get("/channels/:id/summary", authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  const rows = db.prepare(`
    SELECT cc.status, p.code AS provider_code
    FROM channel_connections cc
    JOIN providers p ON p.id=cc.provider_id
    WHERE cc.channel_id=?
    ORDER BY cc.id ASC
  `).all(id);

  const rank = (s) => s === 'connected' ? 3 : s === 'connecting' ? 2 : s === 'error' ? 1 : 0;
  const statusRank = rows.reduce((m, r) => Math.max(m, rank(r.status)), 0);
  const status = ['disconnected', 'error', 'connecting', 'connected'][statusRank];

  res.json({
    channel_id: id,
    status,
    status_by_provider: rows.reduce((a, r) => (a[r.provider_code] = r.status, a), {}),
  });
});

r.get("/channels/:id/connections", authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  const rows = db.prepare(`
    SELECT cc.*, p.code AS provider_code, p.name AS provider_name
    FROM channel_connections cc
    JOIN providers p ON p.id=cc.provider_id
    WHERE cc.channel_id=?
    ORDER BY cc.id ASC
  `).all(id).map(r => ({
    ...r,
    credentials: safeJson(r.credentials),
    meta: safeJson(r.meta),
  }));
  res.json({ rows });
});

r.post("/channels/:id/connections", authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  const { provider_code, credentials = {}, meta = {}, status = 'disconnected', is_primary = 1 } = req.body || {};
  if (!provider_code) return res.status(400).json({ error: "provider_code requerido" });

  try {
    const result = upsertConnection({ channelId: id, providerCode: provider_code, credentials, meta, status, is_primary });
    return res.json({ ok: true, ...result });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

r.patch("/channels/:id/connections/:connId", authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  const connId = Number(req.params.connId);
  const exist = db.prepare(`SELECT id FROM channel_connections WHERE id=? AND channel_id=?`).get(connId, id);
  if (!exist) return res.status(404).json({ error: "connection not found" });
  try {
    patchConnection(connId, req.body || {});
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

r.delete("/channels/:id/connections/:connId", authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  const connId = Number(req.params.connId);
  db.prepare(`DELETE FROM channel_connections WHERE id=? AND channel_id=?`).run(connId, id);
  res.json({ ok: true });
});

/* ────────────────────────────────────────────────────────────────────────────
   WHATSAPP BAILEYS por Canal (lectura credenciales / conectar)
   ──────────────────────────────────────────────────────────────────────────── */
r.get("/channels/:id/wa/baileys/credentials", authMiddleware, (req, res) => {
  const channelId = Number(req.params.id);
  const row = getConnectionByChannel(channelId, 'whatsapp_baileys');
  if (!row) return res.status(404).json({ error: "no connection for whatsapp_baileys" });

  const credentials = safeJson(row.credentials);
  const meta = safeJson(row.meta);
  res.json({ ok: true, connection_id: row.id, status: row.status, credentials, meta });
});

r.post("/channels/:id/wa/baileys/connect", authMiddleware, async (req, res) => {
  const channelId = Number(req.params.id);
  const row = getConnectionByChannel(channelId, 'whatsapp_baileys');
  if (!row) return res.status(404).json({ error: "no connection for whatsapp_baileys" });

  const creds = safeJson(row.credentials);
  if (!creds || (!creds.session_path && !creds.device_id)) {
    return res.status(400).json({ error: "faltan credenciales (session_path/device_id) en channel_connections" });
  }

  // Aquí solo confirmamos credenciales presentes para no romper /wa/accounts/*
  return res.json({
    ok: true,
    hint: "Credenciales OK en channel_connections. Mantuvimos /wa/accounts/* intacto.",
    connection_id: row.id,
    provider_code: row.provider_code,
    credentials_present: Object.keys(creds).length > 0
  });
});

/* ────────────────────────────────────────────────────────────────────────────
   WEBHOOK CLOUD
   ──────────────────────────────────────────────────────────────────────────── */
r.post("/webhook", cloudWebhookHandler);
r.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && token === process.env.VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  res.sendStatus(403);
});


// 🔽 agrega esta función en src/routes/wa.routes.js (debajo de helpers)
export async function dispatchIncomingToBot(ctx) {
  // ctx: { channelId, connectionId, waAccountId, from, text, raw, threadId }
  const { channelId, connectionId, waAccountId, from, text, raw, threadId } = ctx;

  try {
    const botId = resolveBotForIncoming({ connectionId, channelId });
    if (!botId) {
      logger?.info?.(`[BOT] No hay bot activo (conn:${connectionId} ch:${channelId})`);
      return { ok: false, reason: "no-bot" };
    }

    // Payload estándar hacia el bot
    const payload = {
      channel: "whatsapp",
      channel_id: channelId,
      connection_id: connectionId,
      wa_account_id: waAccountId,
      thread_id: threadId ?? null,
      from,           // número E164 o local; el bot decide si necesita más
      text,           // texto del mensaje
      raw,            // objeto crudo del provider si lo tienes
      // Aquí puedes sumar tenant, metadata, user profile, etc.
    };

    const res = await callBotWebhook(botId, payload);
    if (!res.ok) {
      logger?.error?.(`[BOT] webhook status=${res.status} botId=${botId}`);
      return { ok: false, reason: "bot-http", status: res.status, data: res.data };
    }

    // Normaliza la respuesta del bot
    // Soportamos dos formatos:
    //  A) { replies: [ { text: "..." }, { text: "..." } ] }
    //  B) { text: "..." }
    const replies = [];
    if (Array.isArray(res.data?.replies)) {
      for (const r of res.data.replies) {
        if (r?.text) replies.push({ kind: "text", text: String(r.text) });
        // aquí podrías soportar {template:...}, {media:...}, etc.
      }
    } else if (res.data?.text) {
      replies.push({ kind: "text", text: String(res.data.text) });
    }

    if (!replies.length) {
      logger?.info?.(`[BOT] Sin replies (botId=${botId})`);
      return { ok: true, delivered: 0 };
    }

    // Enviar las respuestas por Baileys
    const sock = getSock(waAccountId);
    if (!sock) {
      logger?.error?.(`[BOT] No hay sock para waAccountId=${waAccountId}`);
      return { ok: false, reason: "no-sock" };
    }

    let delivered = 0;
    for (const r of replies) {
      if (r.kind === "text" && r.text) {
        await sock.sendMessage(toWaId(from), { text: r.text });
        delivered++;
      }
      // TODO: soportar más tipos: template, media, botones, etc.
    }

    return { ok: true, delivered };
  } catch (e) {
    logger?.error?.(`[BOT] dispatch error: ${e?.message || e}`);
    return { ok: false, reason: "exception", error: e?.message || String(e) };
  }
}

// 🔽 endpoint de prueba para simular un entrante y ver el roundtrip
r.post("/wa/incoming/test", authMiddleware, async (req, res) => {
  const {
    channel_id, connection_id, wa_account_id,
    from = "593999999999",
    text = "hola",
    raw = {},
    thread_id = null
  } = req.body || {};

  if (!channel_id || !connection_id || !wa_account_id) {
    return res.status(400).json({ error: "Faltan channel_id, connection_id, wa_account_id" });
  }

  const out = await dispatchIncomingToBot({
    channelId: Number(channel_id),
    connectionId: Number(connection_id),
    waAccountId: Number(wa_account_id),
    from, text, raw, threadId: thread_id
  });

  res.json(out);
});

/* ────────────────────────────────────────────────────────────────────────────
   BATCHES
   ──────────────────────────────────────────────────────────────────────────── */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const randBetween = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

const CONFIG = {
  minIntervalMs: 70_000,
  maxIntervalMs: 140_000,
  perContactCooldownMs: 5 * 60 * 1000,
  typingSpeedCharsPerSec: 25,
  maxConcurrentSends: 1,
  maxRetries: 4,
  baseBackoffMs: 60 * 1000,
  maxConsecutiveRateLimitsBeforePause: 3,
  extraJitterBetweenJobsMinMs: 3_000,
  extraJitterBetweenJobsMaxMs: 7_000,
};
const RATE_RE = /429|retry|rate[ -]?limit|request_limit_exceeded|Too Many Requests|blocked|temporarily unavailable/i;
const lastSentAt = new Map(); // jid => ts
let concurrentSends = 0;

async function sendWithHumanSimulation(sock, jid, text) {
  const now = Date.now();
  const last = lastSentAt.get(jid) || 0;
  if (now - last < CONFIG.perContactCooldownMs) {
    console.log(`SKIP send to ${jid} (cooldown)`);
    return { skipped: true, reason: "cooldown" };
  }
  while (concurrentSends >= CONFIG.maxConcurrentSends) await sleep(500);
  concurrentSends++;
  try {
    const chars = text.length || 20;
    const baseTypingSec = chars / CONFIG.typingSpeedCharsPerSec;
    const jitter = (Math.random() * 0.2 - 0.1) * baseTypingSec;
    const typingMs = Math.max(700, Math.round((baseTypingSec + jitter) * 1000));
    try { if (sock.sendPresenceUpdate) await sock.sendPresenceUpdate("composing", jid); } catch { }
    await sleep(typingMs);
    try { if (sock.sendPresenceUpdate) await sock.sendPresenceUpdate("paused", jid); } catch { }

    let attempt = 0;
    let sawRateLimit = false;
    while (attempt <= CONFIG.maxRetries) {
      attempt++;
      try {
        const res = await sock.sendMessage(jid, { text });
        lastSentAt.set(jid, Date.now());
        await sleep(randBetween(CONFIG.minIntervalMs, CONFIG.maxIntervalMs));
        return { ok: true, res, sawRateLimit };
      } catch (err) {
        const msg = err?.message || String(err);
        const isRate = RATE_RE.test(msg);
        console.warn(`send failed attempt ${attempt} to ${jid}:`, msg);
        if (isRate) {
          sawRateLimit = true;
          await sleep(CONFIG.baseBackoffMs * Math.pow(2, attempt - 1));
        } else {
          await sleep(1000 * attempt + randBetween(300, 1200));
        }
        if (attempt > CONFIG.maxRetries) return { ok: false, err: msg, ratelimited: isRate };
      }
    }
  } finally {
    concurrentSends = Math.max(0, concurrentSends - 1);
  }
}

const sendState = new Map(); // id -> {inProgress, abort}
const sendStateByBatch = new Map(); // `${waAccountId}:${batchId}` -> state
const batchKey = (waAccountId, batchId) => `${waAccountId}:${batchId}`;

// GET /wa/accounts/:id/resolve
// Devuelve channel_id y connection_id principal
r.get("/wa/accounts/:id/resolve", authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  const acc = db.prepare(`SELECT label, phone, provider FROM wa_accounts WHERE id=?`).get(id);
  if (!acc) return res.status(404).json({ error: "wa_account no existe" });

  const ch = db.prepare(`SELECT id FROM channels WHERE type='whatsapp' AND phone=?`).get(acc.phone);
  if (!ch) return res.status(404).json({ error: "channel no encontrado para esa cuenta" });

  const conn = db.prepare(`
    SELECT cc.id, cc.provider_account_id
    FROM channel_connections cc
    WHERE cc.channel_id = ?
    ORDER BY cc.is_primary DESC, cc.id ASC
    LIMIT 1
  `).get(ch.id);

  res.json({ channel_id: ch.id, connection_id: conn?.id || null, provider_account_id: conn?.provider_account_id || null });
});


r.post("/wa/accounts/:id/batches", authMiddleware, (req, res) => {
  const waAccountId = Number(req.params.id);
  const { template = "", templateId = null, params = {} } = req.body || {};

  const coerceBool = (v) => {
    if (typeof v === "boolean") return v;
    if (v === 1 || v === "1") return true;
    if (typeof v === "string") return ["true", "yes", "on"].includes(v.trim().toLowerCase());
    return !!v;
  };

  const paramsNorm = {
    ...params,
    ...(params.sendEmail !== undefined ? { sendEmail: coerceBool(params.sendEmail) } : {}),
  };

  const info = db.prepare(`
    INSERT INTO job_batches (wa_account_id, user_id, template, template_id, params_json, status)
    VALUES (?,?,?,?,?, 'pending')
  `).run(
    waAccountId,
    req.user?.id ?? null,
    template,
    templateId ?? null,
    JSON.stringify(paramsNorm || {})
  );
  res.json({ ok: true, batchId: info.lastInsertRowid });
});

function importRows({ columns, rows, wa_account_id, batch_id = null }) {
  if (!Array.isArray(columns) || !Array.isArray(rows))
    throw new Error("Formato inválido");
  const normCols = columns.map((c) => String(c ?? "").trim());

  const insert = db.prepare(`
    INSERT INTO jobs (phone, email, data_json, status, wa_account_id, batch_id)
    VALUES (@phone, @email, @data_json, 'pending', @wa_account_id, @batch_id)
  `);
  let imported = 0, noObj = 0, noPhone = 0, jsonErr = 0;
  const errors = [];

  const tx = db.transaction((items) => {
    for (let i = 0; i < items.length; i++) {
      const row = items[i];
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        noObj++; errors.push(`Fila ${i + 2}: no es objeto.`); continue;
      }
      const normalized = {};
      for (const c of normCols) normalized[c] = row[c] ?? row[c?.toLowerCase?.()] ?? "";

      const phone = extractPhone(normalized);
      if (!phone) { noPhone++; errors.push(`Fila ${i + 2}: sin teléfono.`); continue; }

      const email = extractEmail(normalized);
      let data_json = "";
      try { data_json = JSON.stringify(normalized); }
      catch { jsonErr++; errors.push(`Fila ${i + 2}: JSON inválido`); continue; }

      insert.run({ phone, email, data_json, wa_account_id, batch_id });
      imported++;

    }
  });

  tx(rows);
  return { imported, skippedNoObject: noObj, skippedNoPhone: noPhone, skippedSerialize: jsonErr, errors };
}

r.post("/wa/accounts/:id/batches/:batchId/import-rows", authMiddleware, (req, res) => {
  const waAccountId = Number(req.params.id);
  const batchId = Number(req.params.batchId);
  const { columns, rows } = req.body || {};
  try {
    const result = importRows({ columns, rows, wa_account_id: waAccountId, batch_id: batchId });
    db.prepare(`UPDATE job_batches SET total = total + ? WHERE id=?`).run(result.imported, batchId);
    res.json(result);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

r.get("/wa/accounts/:id/batches/:batchId/progress", authMiddleware, (req, res) => {
  const waAccountId = Number(req.params.id);
  const batchId = Number(req.params.batchId);
  const st = sendStateByBatch.get(batchKey(waAccountId, batchId)) || { inProgress: false };

  const total = db.prepare(`SELECT COUNT(*) c FROM jobs WHERE wa_account_id=? AND batch_id=?`).get(waAccountId, batchId).c;
  const sent = db.prepare(`SELECT COUNT(*) c FROM jobs WHERE wa_account_id=? AND batch_id=? AND status='sent'`).get(waAccountId, batchId).c;
  const pending = db.prepare(`SELECT COUNT(*) c FROM jobs WHERE wa_account_id=? AND batch_id=? AND status='pending'`).get(waAccountId, batchId).c;
  const error = db.prepare(`SELECT COUNT(*) c FROM jobs WHERE wa_account_id=? AND batch_id=? AND status='error'`).get(waAccountId, batchId).c;
  const aborted = db.prepare(`
    SELECT COUNT(*) c FROM jobs WHERE wa_account_id=? AND batch_id=? AND status='pending' AND aborted_at IS NOT NULL
  `).get(waAccountId, batchId).c;

  const batch = db.prepare(`
    SELECT status, created_at, started_at, finished_at, template,
           user_id AS created_by, started_by
    FROM job_batches WHERE id=?
  `).get(batchId) || {};

  res.json({ ok: true, total, sent, pending, error, aborted, inProgress: !!st.inProgress, batch });
});

r.post("/wa/accounts/:id/batches/:batchId/send/start", authMiddleware, async (req, res) => {
  const waAccountId = Number(req.params.id);
  const batchId = Number(req.params.batchId);
  let { perMessageDelayMs = 0, batchSize = 20, batchPauseMs = 0, sendEmail: sendEmailFromBody } = req.body || {};

  const batch = db.prepare(`
    SELECT 
      b.id, b.template, b.status, b.params_json, b.template_id,
      t.id AS tpl_id, t.name AS tpl_name, t.is_email AS tpl_is_email,
      t.content_email AS tpl_email_body, t.email_subject AS tpl_email_subject
    FROM job_batches b
    LEFT JOIN templates t ON (t.id = b.template_id OR t.name = b.template)
    WHERE b.id=? AND b.wa_account_id=?
  `).get(batchId, waAccountId);

  if (!batch) return res.status(404).json({ error: "Batch no encontrado" });
  if (batch.status === "running") return res.status(400).json({ error: "Batch ya está en ejecución" });

  db.prepare(`UPDATE job_batches SET status='running', started_at=CURRENT_TIMESTAMP, started_by=? WHERE id=?`)
    .run(req.user?.id ?? null, batchId);

  let paramsFromDb = {};
  try { paramsFromDb = JSON.parse(batch.params_json || "{}") || {}; } catch { }

  const coerceBool = (v) => {
    if (typeof v === "boolean") return v;
    if (v === 1 || v === "1") return true;
    if (typeof v === "string") return ["true", "yes", "on"].includes(v.trim().toLowerCase());
    return !!v;
  };
  const toInt = (v, def = 0) => {
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) ? n : def;
  };

  if (paramsFromDb.perMessageDelaySec != null && !req.body?.perMessageDelayMs) perMessageDelayMs = toInt(paramsFromDb.perMessageDelaySec, 0) * 1000;
  if (paramsFromDb.batchPauseMin != null && !req.body?.batchPauseMs) batchPauseMs = toInt(paramsFromDb.batchPauseMin, 0) * 60 * 1000;
  if (paramsFromDb.batchSize != null && !req.body?.batchSize) batchSize = toInt(paramsFromDb.batchSize, 20);

  const sendEmailEnabled =
    (sendEmailFromBody !== undefined ? coerceBool(sendEmailFromBody)
      : paramsFromDb.sendEmail !== undefined ? coerceBool(paramsFromDb.sendEmail)
        : coerceBool(batch.tpl_is_email)) || false;

  const emailSubjectTemplate =
    (paramsFromDb.emailSubjectTemplate ?? "").toString().trim() ||
    (batch.tpl_email_subject ?? "") || "";

  const emailBodyTemplate =
    (paramsFromDb.emailBodyTemplate ?? "").toString().trim() ||
    (batch.tpl_email_body ?? "") || "";

  logger.info("Starting batch send", {
    batchId, waAccountId, startedBy: req.user?.id ?? null, sendEmail: sendEmailEnabled,
    hasTemplateId: !!batch.template_id, perMessageDelayMs, batchSize, batchPauseMs,
    emailSubjectTemplateLen: (emailSubjectTemplate || "").length,
    emailBodyTemplateLen: (emailBodyTemplate || "").length,
  });

  if (sendEmailEnabled && !(emailSubjectTemplate || emailBodyTemplate)) {
    logger.warn("sendEmail=true pero no hay subject/body definidos", {
      batchId,
      hint: "Define emailSubjectTemplate/emailBodyTemplate en params_json o completa el template en DB",
    });
  }

  res.json({ ok: true });

  runSenderForAccountBatch(
    waAccountId,
    batchId,
    { template: batch.template, perMessageDelayMs, batchSize, batchPauseMs, sendEmailEnabled, emailSubjectTemplate, emailBodyTemplate },
    req.user?.id
  ).catch((e) => {
    logger.error("[BATCH SEND] worker error", { err: e?.message });
    db.prepare(`UPDATE job_batches SET status='stopped' WHERE id=?`).run(batchId);
  });
});

r.post("/wa/accounts/:id/batches/:batchId/send/stop", authMiddleware, (req, res) => {
  const waAccountId = Number(req.params.id);
  const batchId = Number(req.params.batchId);
  const abandon = String(req.query.abandon || "").toLowerCase() === "true";

  const key = batchKey(waAccountId, batchId);
  const st = sendStateByBatch.get(key) || { inProgress: false, abort: false };
  st.abort = true;
  sendStateByBatch.set(key, st);

  if (abandon) {
    db.prepare(`
      UPDATE jobs
      SET aborted_at=CURRENT_TIMESTAMP, aborted_reason='abandon by user'
      WHERE wa_account_id=? AND batch_id=? AND status='pending'
    `).run(waAccountId, batchId);
    db.prepare(`UPDATE job_batches SET status='aborted', finished_at=CURRENT_TIMESTAMP WHERE id=?`).run(batchId);
  } else {
    db.prepare(`UPDATE job_batches SET status='stopped', finished_at=CURRENT_TIMESTAMP WHERE id=?`).run(batchId);
  }
  res.json({ ok: true });
});

r.get("/wa/accounts/:id/batches", authMiddleware, (req, res) => {
  try {
    const waAccountId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(waAccountId)) return res.status(400).json({ error: "id de cuenta inválido" });

    const mine = String(req.query.mine || "") === "1";
    const rawQ = (req.query.q ?? "").toString().trim();
    const rawSt = (req.query.status ?? "").toString().trim();
    let limit = Number.parseInt(req.query.limit ?? "30", 10);
    let cursor = Number.parseInt(req.query.cursor ?? "0", 10);
    if (!Number.isFinite(limit)) limit = 30;
    if (!Number.isFinite(cursor)) cursor = 0;
    limit = Math.min(Math.max(limit, 10), 200);

    const where = ["b.wa_account_id = ?"];
    const params = [waAccountId];

    if (mine) {
      const userId = Number.parseInt(String(req.user?.id ?? -1), 10);
      where.push("b.user_id = ?");
      params.push(Number.isFinite(userId) ? userId : -1);
    }
    if (rawSt) { where.push("b.status = ?"); params.push(rawSt); }
    if (rawQ) {
      const qIsNum = /^\d+$/.test(rawQ);
      if (qIsNum) { where.push("b.id = ?"); params.push(Number.parseInt(rawQ, 10)); }
      else { where.push("b.status LIKE ?"); params.push(`%${rawQ}%`); }
    }
    if (cursor > 0) { where.push("b.id < ?"); params.push(cursor); }
    const w = "WHERE " + where.join(" AND ");

    const sql = `
      SELECT
        b.*,
        (SELECT COUNT(*) FROM jobs j WHERE j.batch_id=b.id AND j.status='sent')  AS sent,
        (SELECT COUNT(*) FROM jobs j WHERE j.batch_id=b.id AND j.status='error') AS errors
      FROM job_batches b
      ${w}
      ORDER BY b.id DESC
      LIMIT ?
    `;
    const items = db.prepare(sql).all(...params, limit);
    const nextCursor = items.length === limit ? items[items.length - 1].id : null;

    res.json({ items, nextCursor, rows: items });
  } catch (e) {
    console.error("[BATCHES endpoint] error", e);
    res.status(500).json({ error: e.message });
  }
});

r.get("/wa/accounts/:id/batches/:batchId/jobs", authMiddleware, (req, res) => {
  const waAccountId = Number(req.params.id);
  const batchId = Number(req.params.batchId);
  const { status = "", q = "", limit = 500, offset = 0 } = req.query;

  const batch = db.prepare(`
    SELECT template, params_json FROM job_batches WHERE id=? AND wa_account_id=?
  `).get(batchId, waAccountId);

  const where = [`wa_account_id = ?`, `batch_id = ?`];
  const params = [waAccountId, batchId];

  if (status && ["pending", "sent", "error"].includes(String(status))) {
    where.push(`status = ?`);
    params.push(String(status));
  }
  if (q) {
    where.push(`(phone LIKE ? OR data_json LIKE ?)`);
    params.push(`%${q}%`, `%${q}%`);
  }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const rows = db.prepare(`
    SELECT
      id, phone, email, status, error_msg, sent_at, wa_status,
      delivered_at, read_at, message_id, data_json,
      email_status, email_error_msg, email_sent_at, email_message_id, sent_by
    FROM jobs
    ${w}
    ORDER BY id ASC
    LIMIT ? OFFSET ?
  `).all(...params, Number(limit), Number(offset) || 0);

  const counts = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status='sent' THEN 1 ELSE 0 END) AS sent,
      SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status='error' THEN 1 ELSE 0 END) AS error
    FROM jobs
    ${w}
  `).get(...params);

  let emailSubjectTpl = "", emailBodyTpl = "";
  try {
    const pj = JSON.parse(batch?.params_json || "{}") || {};
    emailSubjectTpl = pj.emailSubjectTemplate || "";
    emailBodyTpl = pj.emailBodyTemplate || "";
  } catch { }

  const out = rows.map((r) => {
    let data = {};
    try { data = JSON.parse(r.data_json || "{}"); } catch { }
    const message_preview = renderTemplate(batch?.template || "", data);
    const email_subject_preview = emailSubjectTpl ? renderTemplate(emailSubjectTpl, data) : "";
    const email_body_preview = emailBodyTpl ? renderTemplate(emailBodyTpl, data) : "";
    return { ...r, data, message_preview, email_subject_preview, email_body_preview };
  });

  res.json({ ok: true, rows: out, counts });
});

/* ────────────────────────────────────────────────────────────────────────────
   Envíos Cloud API puntuales
   ──────────────────────────────────────────────────────────────────────────── */
r.post("/wa/send-text", authMiddleware, async (req, res) => {
  const { to, text } = req.body || {};
  if (!to || !text) return res.status(400).json({ error: "to y text requeridos" });
  try {
    const id = await sendCloudText({ to, text });
    res.json({ ok: true, id });
  } catch (e) { res.status(500).json({ error: e?.response?.data || e.message }); }
});

r.post("/wa/send-template", authMiddleware, async (req, res) => {
  const { to, templateName, lang = "es", components = [] } = req.body || {};
  if (!to || !templateName) return res.status(400).json({ error: "to y templateName requeridos" });
  try {
    const id = await sendCloudTemplate({ to, templateName, lang, components });
    res.json({ ok: true, id });
  } catch (e) { res.status(500).json({ error: e?.response?.data || e.message }); }
});

/* ────────────────────────────────────────────────────────────────────────────
   CUENTAS (CRUD mínimo) + BAILEYS POR CUENTA
   ──────────────────────────────────────────────────────────────────────────── */
r.get("/wa/accounts", authMiddleware, (req, res) => {
  try {
    const userId = req.user.id;
    const role = req.user.role;

    if (role === "admin") {
      const rows = db.prepare(`SELECT a.*,
       c.id AS channel_id
FROM wa_accounts a
LEFT JOIN channels c
  ON c.type='whatsapp' AND c.phone = a.phone ORDER BY id DESC`).all();
      return res.json({ rows });
    }
    const rows = db.prepare(`
      SELECT a.*,
       c.id AS channel_id
        FROM wa_accounts a
        LEFT JOIN channels c
          ON c.type='whatsapp' AND c.phone = a.phone
      JOIN wa_account_users au ON au.wa_account_id = a.id
      WHERE au.user_id = ?
      ORDER BY a.id DESC
    `).all(userId);
    return res.json({ rows });
  } catch (e) {
    console.error("[GET /wa/accounts] error", e);
    return res.status(500).json({ error: e.message || "Server error" });
  }
});

// Reemplaza COMPLETO el endpoint POST /wa/accounts por este:
r.post("/wa/accounts", authMiddleware, (req, res) => {
  const {
    label,
    provider = "baileys",           // 'baileys' | 'cloud'
    phone_number_id,                // para cloud
    meta_token,                     // para cloud
    api_version = "v20.0",          // para cloud
  } = req.body || {};

  if (!label) return res.status(400).json({ error: "label requerido" });

  // helpers
  const slugify = (s) =>
    String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .slice(0, 80);

  const ensureUniqueSlug = (base) => {
    let s = base || "wa";
    let n = 0;
    while (db.prepare(`SELECT 1 FROM channels WHERE slug=?`).get(s)) {
      n += 1;
      s = `${base}-${n}`;
    }
    return s;
  };

  const getProviderId = (code) => {
    const row = db.prepare(`SELECT id FROM providers WHERE code=?`).get(code);
    if (!row) throw new Error(`Provider not found: ${code}`);
    return row.id;
  };

  const jsonSafe = (v) => (v ?? {}); // evita null/undefined

  // TX para consistencia
  const tx = db.transaction(() => {
    // 1) Crea wa_account
    let phoneForAccount = `baileys:${Date.now()}`;
    let providerCode = "whatsapp_baileys";
    let configJson = null;

    if (String(provider).toLowerCase() === "cloud") {
      providerCode = "whatsapp_cloud";
      phoneForAccount = String(phone_number_id || "");
      configJson = JSON.stringify({
        PHONE_NUMBER_ID: phone_number_id || "",
        META_TOKEN: meta_token || "",
        API_VERSION: api_version || "v20.0",
      });
    }

    const waInfo = db.prepare(`
      INSERT INTO wa_accounts (label, phone, provider, config_json, status, created_at)
      VALUES (?, ?, ?, ?, 'active', datetime('now','localtime'))
    `).run(label, phoneForAccount, String(provider).toLowerCase(), configJson);

    const wa_account_id = Number(waInfo.lastInsertRowid);

    // 2) Crea canal asociado
    const baseSlug = slugify(label) || `wa-${wa_account_id}`;
    const slug = ensureUniqueSlug(baseSlug);
    const chInfo = db.prepare(`
      INSERT INTO channels (slug, label, phone, is_active, bot_enabled, type, created_at)
      VALUES (?, ?, ?, 1, 0, 'whatsapp', datetime('now','localtime'))
    `).run(slug, label, phoneForAccount);
    const channel_id = Number(chInfo.lastInsertRowid);

    // 3) Conexión del canal
    const provider_id = getProviderId(providerCode);

    // Definir provider_account_id (¡aquí estaba el error!)
    const providerAccountId = (providerCode === "whatsapp_cloud")
      ? (phone_number_id || "")
      : ""; // para baileys usamos '' como clave estable

    const initialStatus =
      providerCode === "whatsapp_cloud" && phone_number_id && meta_token
        ? "connected"
        : "disconnected";

    const credentials =
      providerCode === "whatsapp_cloud"
        ? { phone_number_id: phone_number_id || "", api_version, has_token: !!meta_token }
        : {};

    // UPDATE -> INSERT (upsert manual)
    const updateConn = db.prepare(`
      UPDATE channel_connections
         SET status      = COALESCE(@status, 'disconnected'),
             is_primary  = COALESCE(@is_primary, 1),
             credentials = json(COALESCE(@credentials, '{}')),
             meta        = json(COALESCE(@meta, '{}')),
             updated_at  = datetime('now','localtime')
       WHERE channel_id = @channel_id
         AND provider_id = @provider_id
         AND provider_account_id = COALESCE(@provider_account_id, '')
    `);

    const insertConn = db.prepare(`
      INSERT INTO channel_connections (
        channel_id, provider_id, provider_account_id,
        status, is_primary, credentials, meta, created_at, updated_at
      ) VALUES (
        @channel_id, @provider_id, COALESCE(@provider_account_id, ''),
        COALESCE(@status, 'disconnected'),
        COALESCE(@is_primary, 1),
        json(COALESCE(@credentials, '{}')),
        json(COALESCE(@meta, '{}')),
        datetime('now','localtime'),
        datetime('now','localtime')
      )
    `);

    // helper para serializar seguro
    const toJsonText = (v) => {
      try { return JSON.stringify(v ?? {}); } catch { return '{}'; }
    };

    const saveConnection = db.transaction((payload) => {
      const p = {
        channel_id: Number(payload.channel_id),
        provider_id: Number(payload.provider_id),
        provider_account_id: String(payload.provider_account_id ?? ''),
        status: payload.status ?? payload.initialStatus ?? 'disconnected',
        is_primary: payload.is_primary ?? 1,
        // <-- serializa aquí:
        credentials: toJsonText(payload.credentials),
        meta: toJsonText(payload.meta),
      };

      const res = updateConn.run(p);
      if (res.changes === 0) insertConn.run(p);
    });

    // Guardar conexión usando el providerAccountId definido
    saveConnection({
      channel_id,
      provider_id,
      provider_account_id: providerAccountId,
      status: initialStatus,
      is_primary: 1,
      credentials,        // puede ser objeto; se serializa en saveConnection
      meta: {}
    });

    // Leer id de la conexión recién afectada
    const conn = db.prepare(`
      SELECT id
        FROM channel_connections
       WHERE channel_id = ? AND provider_id = ? AND provider_account_id = ?
       ORDER BY id DESC
       LIMIT 1
    `).get(channel_id, provider_id, providerAccountId);

    return {
      id: wa_account_id,
      wa_account_id,
      channel_id,
      connection_id: conn?.id || null,
      slug
    };
  });

  try {
    const out = tx();
    return res.json({ ok: true, ...out });
  } catch (e) {
    console.error("[POST /wa/accounts] TX error:", e);
    return res.status(500).json({ error: e.message || "Server error" });
  }
});

function jsonSafe(v) {
  // Puedes validar aquí si quieres garantizar que es objeto
  return v ?? {};
}


// Reemplaza COMPLETO el endpoint DELETE /wa/accounts/:id por este:
r.delete("/wa/accounts/:id", authMiddleware, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: "id inválido" });

  try {
    // Cierra sesión Baileys si aplica (no falla si no existe)
    try { await resetSession(id); } catch (_) { }

    const tx = db.transaction(() => {
      // 1) Trae la cuenta
      const acc = db.prepare(`
        SELECT id, label, phone, provider, COALESCE(config_json,'') AS config_json
        FROM wa_accounts WHERE id=?
      `).get(id);
      if (!acc) throw new Error("Cuenta no existe");

      // 2) Determina providers de WhatsApp válidos y su id
      const waProviderCodes = ["whatsapp_baileys", "whatsapp_cloud"];
      const provRows = db.prepare(`
        SELECT id, code FROM providers WHERE code IN ('whatsapp_baileys','whatsapp_cloud')
      `).all();
      const provIdByCode = Object.fromEntries(provRows.map(r => [r.code, r.id]));

      // 3) Ubica canales asociados
      //    Estrategia: por diseño, al crear la cuenta guardamos el mismo 'phone' en channels.phone.
      //    Si no hay phone (raro), caemos a canales que tengan conexiones WA (baileys/cloud) y el mismo label (fallback).
      const channelIdsByPhone = db.prepare(`
        SELECT c.id
        FROM channels c
        WHERE c.type='whatsapp' AND c.phone = ?
      `).all(acc.phone).map(r => r.id);

      let channelIds = channelIdsByPhone;

      if (channelIds.length === 0) {
        // Fallback: canales con conexiones WA y mismo label (por si alguien cambió phone)
        channelIds = db.prepare(`
          SELECT DISTINCT c.id
          FROM channels c
          JOIN channel_connections cc ON cc.channel_id = c.id
          JOIN providers p ON p.id = cc.provider_id
          WHERE c.type='whatsapp' AND c.label = ? AND p.code IN ('whatsapp_baileys','whatsapp_cloud')
        `).all(acc.label).map(r => r.id);
      }

      // 4) Para cada canal, borrar conexiones, bots y el canal
      let deletedChannels = 0;
      let deletedConnections = 0;
      let deletedConnBots = 0;
      let deletedChannelBots = 0;

      for (const channelId of channelIds) {
        // Conexiones del canal
        const conns = db.prepare(`SELECT id FROM channel_connections WHERE channel_id=?`).all(channelId);

        // connection_bots ligados a esas conexiones
        if (conns.length) {
          const connIds = conns.map(c => c.id);
          deletedConnBots += db.prepare(`
            DELETE FROM connection_bots WHERE connection_id IN (${connIds.map(() => '?').join(',')})
          `).run(...connIds).changes;

          // Eliminar conexiones
          deletedConnections += db.prepare(`
            DELETE FROM channel_connections WHERE id IN (${connIds.map(() => '?').join(',')})
          `).run(...connIds).changes;
        }

        // channel_bots del canal
        deletedChannelBots += db.prepare(`DELETE FROM channel_bots WHERE channel_id=?`).run(channelId).changes;

        // Finalmente el canal
        deletedChannels += db.prepare(`DELETE FROM channels WHERE id=?`).run(channelId).changes;
      }

      // 5) Limpieza de datos operativos asociados a la cuenta
      //    (si no quieres borrar histórico, comenta estas líneas)
      const delBatches = db.prepare(`DELETE FROM job_batches WHERE wa_account_id=?`).run(id).changes;
      const delJobs = db.prepare(`DELETE FROM jobs        WHERE wa_account_id=?`).run(id).changes;
      const delAccUsers = db.prepare(`DELETE FROM wa_account_users WHERE wa_account_id=?`).run(id).changes;

      // 6) Por último, la cuenta
      const delAcc = db.prepare(`DELETE FROM wa_accounts WHERE id=?`).run(id).changes;

      return {
        ok: true,
        wa_account_deleted: delAcc,
        channels_deleted: deletedChannels,
        connections_deleted: deletedConnections,
        connection_bots_deleted: deletedConnBots,
        channel_bots_deleted: deletedChannelBots,
        batches_deleted: delBatches,
        jobs_deleted: delJobs,
        wa_account_users_deleted: delAccUsers,
      };
    });

    const out = tx();
    return res.json(out);
  } catch (e) {
    console.error("[DELETE /wa/accounts/:id] error:", e);
    return res.status(500).json({ error: e.message || "Server error" });
  }
});

r.post("/wa/accounts/:id/connect", authMiddleware, async (req, res) => {
  const id = Number(req.params.id);
  console.log("[WA][CONNECT] startWhatsAppFor id=", id);
  try {
    await startWhatsAppFor(id);
    res.json({ ok: true });
  } catch (e) {
    console.error("[WA][CONNECT][ERR]", e);
    res.status(500).json({ error: e.message });
  }
});

r.get("/wa/accounts/:id/qr", authMiddleware, async (req, res) => {
  const id = String(req.params.id);
  try {
    // Opcional: asegúrate que la cuenta esté arrancada
    // await startWhatsAppFor(id);

    const st = getBaileysState(id);
    const qr = st?.currentQR || null;
    if (!qr) return res.json({ ok: false, msg: "no_qr" });

    // convierte a PNG y devuelve base64 (sin prefix) para que el frontend lo use
    const buf = await qrcode.toBuffer(qr, { width: 400 });
    const base64 = buf.toString("base64");
    return res.json({ ok: true, qrBase64: base64 });
  } catch (err) {
    console.error("GET /wa/accounts/:id/qr error", err);
    return res.status(500).json({ ok: false, error: err?.message || String(err) });
  }
});


r.post("/wa/accounts/:id/reset", authMiddleware, async (req, res) => {
  const id = Number(req.params.id);
  try {
    await resetSession(id);
    await startWhatsAppFor(id);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

r.get("/wa/accounts/:id/status", authMiddleware, (req, res) => {
  const idNum = Number(req.params.id);
  const st = getBaileysState(idNum) || {};
  const connected =
    st.isConnected === true ||
    String(st.connection || st.state || "").toLowerCase() === "open" ||
    st.sock?.ws?.readyState === 1 ||
    !!(st.user || st.me || st.jid);
  res.json({
    connected,
    isConnected: connected,
    currentQR: st.currentQR || null,
    state: st.state || st.connection || (connected ? "open" : "close"),
  });
});

r.get("/wa/:id/get-qr", (req, res) => {
  const id = Number(req.params.id);
  const st = getBaileysState(id);
  res.json({ qr: st?.currentQR || "" });
});

/* Compat UI antigua */
r.post("/connect", async (_req, res) => {
  try {
    const id = defaultBaileysAccountId();
    if (!id) return res.status(404).json({ error: "No hay cuentas Baileys activas" });
    await startWhatsAppFor(id);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message || "No se pudo iniciar la conexión" });
  }
});
r.get("/get-qr", (_req, res) => {
  noStore(res);
  const id = defaultBaileysAccountId();
  res.json({ qr: id ? getBaileysState(id).currentQR || null : null });
});
r.get("/status", (_req, res) => {
  const ids = db.prepare(`
    SELECT id FROM wa_accounts
    WHERE provider='baileys' AND status='active'
  `).all().map((r) => r.id);
  const any = ids.some((id) => getBaileysState(id)?.isConnected);
  res.json({ connected: any, isConnected: any });
});

r.post("/wa/accounts/:id/pairing-code", authMiddleware, async (req, res) => {
  const { id } = req.params;
  const phone = String(req.body.phone || "").replace(/[^\d]/g, "");
  if (!phone) return res.status(400).json({ error: "phone requerido en formato E.164" });
  try {
    const code = await requestPairingCodeFor(id, phone);
    res.json({ ok: true, code });
  } catch (e) {
    res.status(500).json({ error: e?.message || "No se pudo generar el código" });
  }
});


/* ────────────────────────────────────────────────────────────────────────────
   IMPORT / ROWS / CLEAR
   ──────────────────────────────────────────────────────────────────────────── */
r.post("/import-rows", authMiddleware, (req, res) => {
  const id = defaultBaileysAccountId();
  if (!id) return res.status(400).json({ error: "No hay cuenta Baileys activa" });
  try { res.json(importRows({ ...req.body, wa_account_id: id })); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
r.get("/rows", authMiddleware, (_req, res) => {
  const rows = db.prepare(`
    SELECT id, phone, data_json, status, error_msg, sent_at, wa_account_id
    FROM jobs ORDER BY id ASC
  `).all();
  res.json({ rows: rows.map(r => ({ ...r, data: safeJson(r.data_json) })) });
});
r.post("/clear-rows", authMiddleware, (_req, res) => {
  db.prepare(`DELETE FROM jobs WHERE status='pending'`).run();
  res.json({ ok: true });
});
r.post("/wa/accounts/:id/import-rows", authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  try { res.json(importRows({ ...req.body, wa_account_id: id })); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
r.get("/wa/accounts/:id/rows", authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  const rows = db.prepare(`
    SELECT id, phone, data_json, status, error_msg, sent_at
    FROM jobs WHERE wa_account_id=? ORDER BY id ASC
  `).all(id);
  res.json({ rows: rows.map(r => ({ ...r, data: safeJson(r.data_json) })) });
});
r.post("/wa/accounts/:id/clear-rows", authMiddleware, (req, res) => {
  db.prepare(`DELETE FROM jobs WHERE wa_account_id=? AND status='pending'`).run(Number(req.params.id));
  res.json({ ok: true });
});

/* ────────────────────────────────────────────────────────────────────────────
   SEND: start/stop/progress – global y por cuenta
   ──────────────────────────────────────────────────────────────────────────── */
async function runSenderForAccountBatch(
  waAccountId, batchId,
  {
    template,
    perMessageDelayMs = 0,
    batchSize = 20,
    batchPauseMs = 0,
    sendEmailEnabled = false,
    emailSubjectTemplate = "",
    emailBodyTemplate = ""
  },
  userId = null
) {
  const key = batchKey(waAccountId, batchId);
  const state = sendStateByBatch.get(key) || { inProgress: false, abort: false };
  if (state.inProgress) throw new Error("Ya hay un envío en curso para este lote");

  // Detectamos qué canales realmente están configurados
  const hasWhatsAppTemplate = !!(template && String(template).trim());
  const hasEmailTemplate =
    !!sendEmailEnabled &&
    !!(emailBodyTemplate && String(emailBodyTemplate).trim());

  if (!hasWhatsAppTemplate && !hasEmailTemplate) {
    throw new Error("No hay plantilla configurada ni para WhatsApp ni para Email.");
  }

  // Solo exigimos conexión WA si realmente vamos a enviar WhatsApp
  const sock = hasWhatsAppTemplate ? getSock?.(waAccountId) : null;
  if (hasWhatsAppTemplate && !sock) {
    throw new Error("WhatsApp Web no está conectado para este canal");
  }

  state.inProgress = true;
  state.abort = false;
  sendStateByBatch.set(key, state);

  const getNext = db.prepare(`
    SELECT id, phone, email, data_json FROM jobs
    WHERE status='pending' AND wa_account_id=? AND batch_id=?
    ORDER BY id ASC LIMIT 1`);

  // WhatsApp: mantiene tu lógica actual
  const markSentWA = db.prepare(`
    UPDATE jobs SET
      status='sent',
      error_msg=NULL,
      sent_at=datetime('now','localtime'),
      wa_status='sent',
      message_id=COALESCE(?, message_id),
      sent_by=COALESCE(?, sent_by)
    WHERE id=?`);

  const markErrWA = db.prepare(`
    UPDATE jobs SET
      status='error',
      error_msg=?,
      sent_by=COALESCE(?, sent_by)
    WHERE id=?`);

  // Email cuando además hay WhatsApp (solo marca columnas de email)
  const markEmailSent = db.prepare(`
    UPDATE jobs SET
      email_status='sent',
      email_error_msg=NULL,
      email_sent_at=datetime('now','localtime'),
      email_message_id=COALESCE(?, email_message_id)
    WHERE id=?`);

  const markEmailErr = db.prepare(`
    UPDATE jobs SET
      email_status='error',
      email_error_msg=?
    WHERE id=?`);

  // Email-only: si NO hay plantilla WA, necesitamos que el job salga de pending
  const markEmailSentOnly = db.prepare(`
    UPDATE jobs SET
      status='sent',
      error_msg=NULL,
      sent_at=datetime('now','localtime'),
      email_status='sent',
      email_error_msg=NULL,
      email_sent_at=datetime('now','localtime'),
      email_message_id=COALESCE(?, email_message_id),
      sent_by=COALESCE(?, sent_by)
    WHERE id=?`);

  const markEmailErrOnly = db.prepare(`
    UPDATE jobs SET
      status='error',
      email_status='error',
      email_error_msg=?,
      sent_by=COALESCE(?, sent_by)
    WHERE id=?`);

  let processedInBatch = 0;
  let consecutiveRateLimits = 0;

  try {
    while (!state.abort) {
      const row = getNext.get(waAccountId, batchId);
      if (!row) break;

      const data = safeJson(row.data_json);

      // =======================
      // 1) Envío por WhatsApp (si hay plantilla)
      // =======================
      if (hasWhatsAppTemplate) {
        const textWA = renderTemplate(template, data);
        const jid = `${row.phone}@s.whatsapp.net`;

        try {
          const result = await sendWithHumanSimulation(sock, jid, textWA);

          if (result.ok) {
            const msgId = result.res?.key?.id ?? null;
            consecutiveRateLimits = result.sawRateLimit ? consecutiveRateLimits + 1 : 0;
            markSentWA.run(msgId, userId ?? null, row.id);
          } else if (result.skipped) {
            markErrWA.run("skipped: " + result.reason, userId ?? null, row.id);
          } else {
            markErrWA.run(result.err || "unknown error", userId ?? null, row.id);
            consecutiveRateLimits = RATE_RE.test(result.err || "") ? consecutiveRateLimits + 1 : 0;
          }
        } catch (e) {
          const msg = String(e?.message || e);
          markErrWA.run(msg, userId ?? null, row.id);
          consecutiveRateLimits = RATE_RE.test(msg) ? consecutiveRateLimits + 1 : 0;
        }

        if (consecutiveRateLimits >= CONFIG.maxConsecutiveRateLimitsBeforePause) {
          logger.warn(`[BATCH ${batchId}] Rate limit consecutivo x${consecutiveRateLimits}. Pausando lote.`);
          state.abort = true;
          db.prepare(`
            UPDATE job_batches
            SET status='stopped', finished_at=CURRENT_TIMESTAMP
            WHERE id=?`).run(batchId);
          break;
        }
      }

      // =======================
      // 2) Envío por Email (opcional)
      // =======================
      if (hasEmailTemplate && row.email) {
        try {
          const subj = renderTemplate(emailSubjectTemplate || "", data).trim() || "Mensaje";
          const body = renderTemplate(emailBodyTemplate || "", data);

          const info = await mailSendEmail({
            to: row.email,
            subject: subj,
            html: body
          });

          const messageId =
            typeof info === "object" && info?.messageId
              ? info.messageId
              : info || null;

          if (hasWhatsAppTemplate) {
            // Caso: también hay WhatsApp → solo marcamos columnas de email
            markEmailSent.run(messageId || null, row.id);
          } else {
            // Caso: SOLO Email → también movemos status desde 'pending'
            markEmailSentOnly.run(messageId || null, userId ?? null, row.id);
          }
        } catch (e) {
          const msg = e?.message || String(e);
          if (hasWhatsAppTemplate) {
            markEmailErr.run(msg, row.id);
          } else {
            markEmailErrOnly.run(msg, userId ?? null, row.id);
          }
        }
      }

      // =======================
      // 3) Delays / batch control
      // =======================
      processedInBatch++;

      if (CONFIG.extraJitterBetweenJobsMaxMs > 0 && !state.abort) {
        await sleep(
          randBetween(
            CONFIG.extraJitterBetweenJobsMinMs,
            CONFIG.extraJitterBetweenJobsMaxMs
          )
        );
      }

      if (perMessageDelayMs > 0 && !state.abort) {
        await sleep(perMessageDelayMs);
      }

      if (processedInBatch >= batchSize && !state.abort) {
        processedInBatch = 0;
        if (batchPauseMs > 0) {
          await sleep(batchPauseMs);
        }
      }
    }
  } finally {
    state.inProgress = false;
    sendStateByBatch.set(key, state);

    const pendingLeft = db.prepare(`
      SELECT COUNT(*) c FROM jobs
      WHERE wa_account_id=? AND batch_id=? AND status='pending'
    `).get(waAccountId, batchId).c;

    if (pendingLeft === 0) {
      db.prepare(`
        UPDATE job_batches
        SET status='finished', finished_at=CURRENT_TIMESTAMP
        WHERE id=?`).run(batchId);
    } else {
      const st = db.prepare(`
        SELECT status FROM job_batches WHERE id=?`).get(batchId)?.status;
      if (st === "running") {
        db.prepare(`
          UPDATE job_batches
          SET status='stopped'
          WHERE id=?`).run(batchId);
      }
    }
  }
}

async function runSenderForAccount(
  waAccountId,
  { template, perMessageDelayMs = 0, batchSize = 20, batchPauseMs = 0 },
  userId = null
) {
  const state = sendState.get(waAccountId) || { inProgress: false, abort: false };
  if (state.inProgress) throw new Error("Ya hay un envío en curso para este canal");
  const sock = getSock?.(waAccountId);
  if (!sock) throw new Error("WhatsApp Web no está conectado para este canal");

  state.inProgress = true; state.abort = false;
  sendState.set(waAccountId, state);

  try {
    const getNext = db.prepare(`
      SELECT id, phone, data_json FROM jobs
      WHERE status='pending' AND wa_account_id=?
      ORDER BY id ASC LIMIT 1`);
    const markSent = db.prepare(`
      UPDATE jobs SET
        status='sent', error_msg=NULL, sent_at=datetime('now','localtime'),
        wa_status='sent', message_id=COALESCE(?, message_id),
        sent_by=COALESCE(?, sent_by), wa_account_id=COALESCE(?, wa_account_id)
      WHERE id=?`);
    const markErr = db.prepare(`UPDATE jobs SET status='error', error_msg=? WHERE id=?`);

    let processedInBatch = 0;
    let consecutiveRateLimits = 0;

    while (!state.abort) {
      const row = getNext.get(waAccountId);
      if (!row) break;

      const data = safeJson(row.data_json);
      const text = renderTemplate(template, data);
      const jid = `${row.phone}@s.whatsapp.net`;

      try {
        const result = await sendWithHumanSimulation(sock, jid, text);
        if (result.ok) {
          const msgId = result.res?.key?.id || null;
          consecutiveRateLimits = result.sawRateLimit ? consecutiveRateLimits + 1 : 0;
          markSent.run(msgId, userId ?? null, waAccountId ?? null, row.id);
        } else if (result.skipped) {
          markErr.run("skipped: " + result.reason, row.id);
        } else {
          markErr.run(result.err || "unknown error", row.id);
          consecutiveRateLimits = RATE_RE.test(result.err) ? consecutiveRateLimits + 1 : 0;
        }
      } catch (e) {
        const msg = String(e?.message || e);
        markErr.run(msg, row.id);
        consecutiveRateLimits = RATE_RE.test(msg) ? consecutiveRateLimits + 1 : 0;
      }

      if (consecutiveRateLimits >= CONFIG.maxConsecutiveRateLimitsBeforePause) {
        console.warn(`[ACCOUNT ${waAccountId}] Rate limit consecutivo x${consecutiveRateLimits}. Pausando envío.`);
        state.abort = true;
        break;
      }

      processedInBatch++;
      if (CONFIG.extraJitterBetweenJobsMaxMs > 0 && !state.abort) {
        await sleep(randBetween(CONFIG.extraJitterBetweenJobsMinMs, CONFIG.extraJitterBetweenJobsMaxMs));
      }
      if (perMessageDelayMs > 0 && !state.abort) await sleep(perMessageDelayMs);
      if (processedInBatch >= batchSize && !state.abort) {
        processedInBatch = 0;
        if (batchPauseMs > 0) await sleep(batchPauseMs);
      }
    }
  } finally {
    state.inProgress = false;
    sendState.set(waAccountId, state);
  }
}

r.post("/send/start", authMiddleware, async (req, res) => {
  const id = defaultBaileysAccountId();
  if (!id) return res.status(400).json({ error: "No hay cuenta Baileys activa" });
  if (!req.body?.template) return res.status(400).json({ error: "Falta template" });
  res.json({ ok: true });
  runSenderForAccount(id, req.body, req.user?.id).catch((e) => console.error("[SEND global]", e));
});
r.post("/send/stop", authMiddleware, (_req, res) => {
  const id = defaultBaileysAccountId();
  const st = sendState.get(id) || { inProgress: false, abort: false };
  st.abort = true;
  sendState.set(id, st);
  res.json({ ok: true });
});
r.get("/send/progress", authMiddleware, (_req, res) => {
  const id = defaultBaileysAccountId();
  const st = sendState.get(id) || { inProgress: false };
  const total = db.prepare(`SELECT COUNT(*) c FROM jobs`).get().c;
  const sent = db.prepare(`SELECT COUNT(*) c FROM jobs WHERE status='sent'`).get().c;
  const pending = db.prepare(`SELECT COUNT(*) c FROM jobs WHERE status='pending'`).get().c;
  const error = db.prepare(`SELECT COUNT(*) c FROM jobs WHERE status='error'`).get().c;
  res.json({ total, sent, pending, error, inProgress: !!st.inProgress });
});

r.post("/wa/accounts/:id/send/start", authMiddleware, async (req, res) => {
  const id = Number(req.params.id);
  if (!req.body?.template) return res.status(400).json({ error: "Falta template" });
  res.json({ ok: true });
  runSenderForAccount(id, req.body, req.user?.id).catch((e) => console.error(`[SEND #${id}]`, e));
});
r.post("/wa/accounts/:id/send/stop", authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  const st = sendState.get(id) || { inProgress: false, abort: false };
  st.abort = true;
  sendState.set(id, st);
  res.json({ ok: true });
});
r.get("/wa/accounts/:id/send/progress", authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  const st = sendState.get(id) || { inProgress: false };
  const total = db.prepare(`SELECT COUNT(*) c FROM jobs WHERE wa_account_id=?`).get(id).c;
  const sent = db.prepare(`SELECT COUNT(*) c FROM jobs WHERE wa_account_id=? AND status='sent'`).get(id).c;
  const pending = db.prepare(`SELECT COUNT(*) c FROM jobs WHERE wa_account_id=? AND status='pending'`).get(id).c;
  const error = db.prepare(`SELECT COUNT(*) c FROM jobs WHERE wa_account_id=? AND status='error'`).get(id).c;
  res.json({ total, sent, pending, error, inProgress: !!st.inProgress });
});

/* ────────────────────────────────────────────────────────────────────────────
   ANALYTICS / HISTORIAL
   ──────────────────────────────────────────────────────────────────────────── */
r.get("/analytics/summary", authMiddleware, (_req, res) => {
  const row = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status='sent' THEN 1 ELSE 0 END)             AS sent,
      SUM(CASE WHEN wa_status='delivered' THEN 1 ELSE 0 END)     AS delivered,
      SUM(CASE WHEN wa_status='read' THEN 1 ELSE 0 END)          AS read,
      SUM(CASE WHEN status='error' THEN 1 ELSE 0 END)            AS errors
    FROM jobs
  `).get();
  const delivery_rate = row.total ? row.delivered / row.total : 0;
  const read_rate = row.total ? row.read / row.total : 0;
  res.json({ ok: true, ...row, delivery_rate, read_rate });
});

r.get("/analytics/timeseries", authMiddleware, (_req, res) => {
  const rows = db.prepare(`
    SELECT 
      DATE(COALESCE(read_at, delivered_at, sent_at)) AS day,
      SUM(CASE WHEN status='sent' THEN 1 ELSE 0 END)         AS sent,
      SUM(CASE WHEN wa_status='delivered' THEN 1 ELSE 0 END) AS delivered,
      SUM(CASE WHEN wa_status='read' THEN 1 ELSE 0 END)      AS read,
      SUM(CASE WHEN status='error' THEN 1 ELSE 0 END)        AS errors
    FROM jobs
    WHERE sent_at IS NOT NULL OR status IN ('sent','error')
    GROUP BY day
    ORDER BY day
  `).all();
  res.json({ ok: true, rows });
});

r.get("/wa/accounts/:id/analytics/summary", authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status='sent' THEN 1 ELSE 0 END)             AS sent,
      SUM(CASE WHEN wa_status='delivered' THEN 1 ELSE 0 END)     AS delivered,
      SUM(CASE WHEN wa_status='read' THEN 1 ELSE 0 END)          AS read,
      SUM(CASE WHEN status='error' THEN 1 ELSE 0 END)            AS errors
    FROM jobs WHERE wa_account_id=?
  `).get(id);
  const delivery_rate = row.total ? row.delivered / row.total : 0;
  const read_rate = row.total ? row.read / row.total : 0;
  res.json({ ok: true, ...row, delivery_rate, read_rate });
});

r.get("/wa/accounts/:id/history", authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  const days = Number(req.query.days ?? 30);

  const useCreatedAt = hasColumn("jobs", "created_at");
  const coalesceExpr = useCreatedAt
    ? "COALESCE(read_at, delivered_at, sent_at, created_at)"
    : "COALESCE(read_at, delivered_at, sent_at)";

  const rows = db.prepare(`
    SELECT
      DATE(${coalesceExpr}) AS day,
      wa_account_id, sent_by,
      COUNT(*) AS total,
      SUM(CASE WHEN status='sent' THEN 1 ELSE 0 END) AS sent,
      SUM(CASE WHEN status='error' THEN 1 ELSE 0 END) AS errors,
      SUM(CASE WHEN wa_status='delivered' THEN 1 ELSE 0 END) AS delivered,
      SUM(CASE WHEN wa_status='read' THEN 1 ELSE 0 END) AS read
    FROM jobs
    WHERE wa_account_id = ?
      AND (sent_at IS NOT NULL OR status IN ('sent','error'))
      AND DATE(${coalesceExpr}) >= DATE('now','localtime', ?)
    GROUP BY day, wa_account_id, sent_by
    ORDER BY day DESC, sent_by ASC
  `).all(id, `-${days} days`);
  res.json({ rows });
});

r.get("/wa/accounts/:id/history/detail", authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  const { day, sent_by } = req.query;
  if (!day) return res.status(400).json({ error: "Falta day" });
  const rows = db.prepare(`
    SELECT id, phone, data_json, status, error_msg, sent_at, wa_status,
           delivered_at, read_at, message_id, sent_by
    FROM jobs
    WHERE wa_account_id=? AND DATE(COALESCE(read_at, delivered_at, sent_at)) = ?
      AND (? IS NULL OR sent_by = ?)
    ORDER BY id ASC
  `).all(id, day, sent_by ?? null, sent_by ? Number(sent_by) : null);
  res.json({ rows: rows.map(r => ({ ...r, data: safeJson(r.data_json) })) });
});

export default r;
