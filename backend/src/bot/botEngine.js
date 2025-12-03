// src/bot/botEngine.js
// Orquestador de bots por canal (WhatsApp, Telegram, etc.)
import crypto from "crypto";
import { db } from "../db/index.js";

/* ============================== LOGGING ============================== */
const LOG_LEVEL = (process.env.BOT_LOG_LEVEL || "info").toLowerCase();
const LEVELS = { error: 0, warn: 1, info: 2, debug: 3, trace: 4 };

function mkLogger(base = console) {
  const enabled = (lvl) => LEVELS[lvl] <= (LEVELS[LOG_LEVEL] ?? 2);

  const redactPhone = (s = "") =>
    String(s).replace(/\d(?=\d{2,3}(?:\D|$))/g, "•"); // deja últimas 2-3
  const redactAuth = (h = {}) => {
    const out = { ...h };
    if (out.Authorization) out.Authorization = "[REDACTED]";
    if (out.authorization) out.authorization = "[REDACTED]";
    return out;
  };
  const safe = (obj) => {
    try {
      return JSON.parse(
        JSON.stringify(obj, (k, v) => {
          if (k.toLowerCase().includes("token")) return "[REDACTED]";
          if (k.toLowerCase().includes("secret")) return "[REDACTED]";
          if (k === "Authorization" || k === "authorization") return "[REDACTED]";
          if (k === "from" || k.includes("phone")) return redactPhone(v);
          return v;
        })
      );
    } catch {
      return obj;
    }
  };

  const stamp = (lvl) => `[bot:${lvl.toUpperCase()}]`;
  return {
    error: (...a) => enabled("error") && base.error(stamp("error"), ...a),
    warn: (...a) => enabled("warn") && base.warn(stamp("warn"), ...a),
    info: (...a) => enabled("info") && base.info(stamp("info"), ...a),
    debug: (...a) => enabled("debug") && base.debug(stamp("debug"), ...a),
    trace: (...a) => enabled("trace") && base.debug(stamp("trace"), ...a),
    redactPhone,
    redactAuth,
    safe
  };
}
const L = mkLogger(console);

/* ============================== HTTP ============================== */
// Llamada HTTP al bot (n8n/http) con auth opcional
async function httpRequest(url, { method = "POST", headers = {}, body } = {}) {
  const started = Date.now();
  const hdr = L.redactAuth(headers);
  const safeBody = body ? L.safe(body) : undefined;

  L.debug("HTTP →", method, url, "headers:", hdr);
  if (safeBody) L.trace("HTTP body →", safeBody);

  let res, text;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    text = await res.text();
  } catch (e) {
    L.error("HTTP error lanzando fetch", e?.message || e);
    throw e;
  }

  let json;
  try { json = JSON.parse(text); } catch { json = { text }; }

  const latency = Date.now() - started;
  L.debug("HTTP ←", res.status, `${latency}ms`);
  L.trace("HTTP data ←", L.safe(json));

  return { ok: res.ok, status: res.status, data: json, latency };
}

/* ============================== ENGINE ============================== */
export function createBotEngine({ db, clock = () => new Date(), log = console }) {
  // helpers DB (assumo SQLite/Better-Sqlite3; ajusta si usas otro driver)
  const q = (sql, ...p) => db.prepare(sql).all(...p);
  const r = (sql, ...p) => db.prepare(sql).run(...p);
  const g = (sql, ...p) => db.prepare(sql).get(...p);

  function getChannelByKey(k) {
    return db.prepare(`
      SELECT * FROM channels
      WHERE id = ? OR slug = ? OR name = ?
      LIMIT 1
    `).get(Number(k) || -1, String(k), String(k));
  }

  function getConnectionContext(connectionId) {
    const row = db.prepare(`
      SELECT
        cc.id         AS connection_id,
        cc.channel_id AS channel_id,
        p.code        AS provider_code,
        (SELECT value FROM (
          SELECT c.slug AS value FROM channels c WHERE c.id = cc.channel_id
          UNION ALL
          SELECT c.label AS value FROM channels c WHERE c.id = cc.channel_id
        ) WHERE value IS NOT NULL LIMIT 1) AS channel_identifier
      FROM channel_connections cc
      JOIN providers p ON p.id = cc.provider_id
      WHERE cc.id = ?
      LIMIT 1
    `).get(connectionId);

    if (!row) return null;
    return {
      connectionId: row.connection_id,
      channelId: row.channel_id,
      providerCode: row.provider_code,
      channelKey: row.channel_identifier || String(row.channel_id),
    };
  }

  function getActiveBotForChannel(channelId) {
    return g(
      `
      SELECT b.*
      FROM channel_bots cb
      JOIN bots b ON b.id = cb.bot_id
      WHERE cb.channel_id = ? AND cb.is_active = 1 AND b.is_active = 1
      ORDER BY cb.priority ASC
      LIMIT 1
    `,
      channelId
    );
  }

  function recordMessage({
    channel_id,
    thread_id,
    direction,
    author_type,
    author_id = null,
    text,
    payload = null,
    wa_message_id = null,
  }) {
    const res = r(
      `
      INSERT INTO messages (channel_id, thread_id, direction, author_type, author_id, text, payload, wa_message_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, json(?), ?, ?)
    `,
      channel_id,
      thread_id,
      direction,
      author_type,
      author_id,
      text || "",
      payload ? JSON.stringify(payload) : null,
      wa_message_id,
      clock().toISOString()
    );
    L.trace("DB insert messages id:", res.lastInsertRowid);
    return res;
  }

  function recordExecution({
    channel_id,
    bot_id,
    message_in_id,
    message_out_id = null,
    status = "pending",
    http_status = null,
    latency_ms = null,
    error = null,
  }) {
    const res = r(
      `
      INSERT INTO bot_executions (channel_id, bot_id, message_id_in, message_id_out, status, http_status, latency_ms, error, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      channel_id,
      bot_id,
      message_in_id,
      message_out_id,
      status,
      http_status,
      latency_ms,
      error,
      clock().toISOString()
    );
    L.trace("DB insert bot_executions id:", res.lastInsertRowid);
    return res;
  }

  async function callBot(bot, { from, text, raw, channelKey }) {
    const started = Date.now();
    L.info("→ callBot", bot?.kind, "channel:", channelKey, "from:", L.redactPhone(from));
    L.debug("payload:", L.safe({ text }));

    if (bot.kind === "n8n") {
      const url = new URL(bot.base_url);
      if (bot.webhook_path)
        url.pathname = bot.webhook_path.startsWith("/")
          ? bot.webhook_path
          : `/${bot.webhook_path}`;
      const headers = { "Content-Type": "application/json" };
      if (bot.auth_type === "basic" && bot.basic_user && bot.basic_pass) {
        headers.Authorization =
          "Basic " + Buffer.from(`${bot.basic_user}:${bot.basic_pass}`).toString("base64");
      }
      if (bot.auth_type === "bearer" && bot.bearer_token) {
        headers.Authorization = `Bearer ${bot.bearer_token}`;
      }
      const payload = { from, text, channel: channelKey, raw };
      const res = await httpRequest(url.toString(), { headers, body: payload });

      const out = {
        ok: res.ok,
        httpStatus: res.status,
        reply:
          res.data?.message ??
          res.data?.reply ??
          res.data?.text ??
          res.data?.data?.message ??
          null,
        raw: res.data,
        latency: res.latency ?? Date.now() - started,
      };
      L.info("← callBot n8n", out.ok ? "OK" : "ERROR", `status=${out.httpStatus}`, `${out.latency}ms`);
      if (out.reply) L.debug("bot.reply:", out.reply);
      return out;
    }

    if (bot.kind === "http") {
      const headers = { "Content-Type": "application/json" };
      if (bot.auth_type === "basic" && bot.basic_user && bot.basic_pass) {
        headers.Authorization =
          "Basic " + Buffer.from(`${bot.basic_user}:${bot.basic_pass}`).toString("base64");
      }
      if (bot.auth_type === "bearer" && bot.bearer_token) {
        headers.Authorization = `Bearer ${bot.bearer_token}`;
      }
      const res = await httpRequest(bot.base_url, {
        headers,
        body: { from, text, channel: channelKey, raw },
      });
      const out = {
        ok: res.ok,
        httpStatus: res.status,
        reply: res.data?.message ?? res.data?.reply ?? res.data?.text ?? null,
        raw: res.data,
        latency: res.latency ?? Date.now() - started,
      };
      L.info("← callBot http", out.ok ? "OK" : "ERROR", `status=${out.httpStatus}`, `${out.latency}ms`);
      if (out.reply) L.debug("bot.reply:", out.reply);
      return out;
    }

    const out = {
      ok: false,
      httpStatus: 501,
      reply: null,
      raw: { error: "bot.kind not implemented" },
      latency: Date.now() - started,
    };
    L.warn("callBot kind no implementado:", bot?.kind);
    return out;
  }

  /**
   * entrypoint: enruta un mensaje entrante del canal al bot (si aplica)
   */
  async function routeIncoming(ctx) {
    const { channelKey, provider, from, text, raw, send, threadId = null, waMessageId = null } = ctx;
    L.info("IN <", provider, ">", "channel:", channelKey, "from:", L.redactPhone(from));
    L.debug("texto:", text);

    if (!channelKey) {
      L.warn("routeIncoming sin channelKey; se omite");
      return;
    }

    const ch = getChannelByKey(channelKey);
    if (!ch) {
      L.warn("canal no encontrado:", channelKey);
      return;
    }

    if (!ch.is_active || ch.bot_enabled !== 1) {
      L.info(`canal ${ch.id} inactivo o bot deshabilitado; registro IN pero no respondo`);
      recordMessage({
        channel_id: ch.id,
        thread_id: threadId,
        direction: "in",
        author_type: "user",
        text,
        payload: raw,
        wa_message_id: waMessageId,
      });
      return;
    }

    const bot = getActiveBotForChannel(ch.id);
    const ins = recordMessage({
      channel_id: ch.id,
      thread_id: threadId,
      direction: "in",
      author_type: "user",
      text,
      payload: raw,
      wa_message_id: waMessageId,
    });
    const messageInId = ins.lastInsertRowid || ins.lastInsertROWID || ins.lastInsertId;

    if (!bot) {
      L.warn(`no hay bot activo mapeado para canal ${ch.id}`);
      recordExecution({
        channel_id: ch.id,
        bot_id: null,
        message_in_id: messageInId,
        status: "skipped",
        error: "no bot mapping",
      });
      return;
    }

    L.info("canal", ch.id, "→ bot", bot.id, `[${bot.kind}]`);
    try {
      const res = await callBot(bot, { from, text, raw, channelKey });
      let messageOutId = null;

      if (res.reply) {
        try {
          await send(res.reply);
          const outs = recordMessage({
            channel_id: ch.id,
            thread_id: threadId,
            direction: "out",
            author_type: "bot",
            text: res.reply,
            payload: res.raw,
            wa_message_id: null,
          });
          messageOutId = outs.lastInsertRowid || outs.lastInsertROWID || outs.lastInsertId;
          L.info("OUT enviado OK (messageOutId:", messageOutId, ")");
        } catch (e) {
          L.error("falló envío por canal:", e?.message || e);
        }
      } else {
        L.debug("sin reply del bot (no se envía OUT)");
      }

      recordExecution({
        channel_id: ch.id,
        bot_id: bot.id,
        message_in_id: messageInId,
        message_out_id: messageOutId,
        status: res.ok ? "ok" : "error",
        http_status: res.httpStatus,
        latency_ms: res.latency,
        error: res.ok ? null : res.raw?.error || JSON.stringify(res.raw)?.slice(0, 500),
      });
    } catch (e) {
      recordExecution({
        channel_id: ch.id,
        bot_id: bot.id,
        message_in_id: messageInId,
        status: "error",
        error: e?.message?.slice(0, 500) || "bot call failed",
      });
      L.error("callBot lanzó excepción:", e?.message || e);
    }
  }

  return { routeIncoming };
}

/* ============================== ORQUESTADOR SIMPLE ============================== */
// Orquestador simple (IN -> Bot -> OUT)
export async function routeBot({
  accId,              // wa_account_id (opcional)
  connectionId,       // id en channel_connections (recomendado)
  channelId,          // id en channels (opcional si ya tienes connectionId)
  phone, text, threadId, waMessageId, sock, jid, raw
}) {
  L.info("routeBot()", { accId, connectionId, channelId, from: L.redactPhone(phone) });

  function getConnectionContext(_connectionId) {
    const row = db.prepare(`
      SELECT
        cc.id         AS connection_id,
        cc.channel_id AS channel_id,
        p.code        AS provider_code,
        (SELECT value FROM (
          SELECT c.slug AS value FROM channels c WHERE c.id = cc.channel_id
          UNION ALL
          SELECT c.label AS value FROM channels c WHERE c.id = cc.channel_id
        ) WHERE value IS NOT NULL LIMIT 1) AS channel_identifier
      FROM channel_connections cc
      JOIN providers p ON p.id = cc.provider_id
      WHERE cc.id = ?
      LIMIT 1
    `).get(_connectionId);
    if (!row) return null;
    return {
      connectionId: row.connection_id,
      channelId: row.channel_id,
      providerCode: row.provider_code,
      channelKey: row.channel_identifier || String(row.channel_id),
    };
  }

  try {
    let chId = channelId;
    let connId = connectionId;
    let channelKeyHuman = null;

    // 1) Resolver por connectionId si no vino
    if (!connId) {
      if (accId) {
        // buscar conexión por wa_id (si así la guardas en cc.meta.wa_id)
        const found = db.prepare(`
          SELECT cc.id AS connection_id, cc.channel_id
          FROM channel_connections cc
          JOIN providers p ON p.id = cc.provider_id
          WHERE p.code = 'whatsapp_baileys'
            AND json_extract(COALESCE(cc.meta,'{}'), '$.wa_id') = ?
          LIMIT 1
        `).get(String(accId));
        connId = found?.connection_id || null;
        chId = chId || found?.channel_id || null;
      }
      // como último recurso, si solo vino channelId, seguimos (habrá fallback a channel_bots)
    }

    // 2) Conexión → contexto de canal + channelKey legible
    if (connId) {
      const ctx = getConnectionContext(connId);
      if (!ctx) {
        L.warn("connection not found:", connId);
        return;
      }
      chId = chId || ctx.channelId;
      channelKeyHuman = ctx.channelKey;
    }

    if (!chId) {
      L.warn("no se pudo resolver channelId");
      return;
    }

    // 3) Buscar primero bot por conexión (connection_bots)
    let chBot = null;
    if (connId) {
      chBot = db.prepare(`
        SELECT b.*
        FROM connection_bots cb
        JOIN bots b ON b.id = cb.bot_id
        WHERE cb.connection_id = ? AND cb.is_active = 1 AND b.is_active = 1        
        LIMIT 1
      `).get(connId);
    }

    // 4) Fallback a bot por canal (channel_bots) si no hay por conexión
    if (!chBot) {
      chBot = db.prepare(`
        SELECT b.*
        FROM channel_bots cb
        JOIN bots b ON b.id = cb.bot_id
        WHERE cb.channel_id = ? AND cb.is_active = 1 AND b.is_active = 1
        ORDER BY COALESCE(cb.priority, 0) ASC
        LIMIT 1
      `).get(chId);
    }

    if (!chBot) {
      L.info("sin bot asignado a la conexión/canal", { connId, chId });
      return;
    }

    // 5) Headers de auth opcional
    const headers = { "Content-Type": "application/json" };
    if (chBot.auth_type === "basic" && chBot.basic_user) {
      headers.Authorization =
        "Basic " + Buffer.from(`${chBot.basic_user}:${chBot.basic_pass || ""}`).toString("base64");
    } else if (chBot.auth_type === "bearer" && chBot.bearer_token) {
      headers.Authorization = `Bearer ${chBot.bearer_token}`;
    }

    // 6) URL final (base + webhook_path)
    const url = new URL(chBot.base_url || "");
    if (chBot.webhook_path) {
      url.pathname = chBot.webhook_path.startsWith("/")
        ? chBot.webhook_path
        : `/${chBot.webhook_path}`;
    }

    const channelKey = String(channelKeyHuman ?? accId ?? connId ?? chId);

    L.info("→ routeBot HTTP", `[channel ${chId}]`, `[conn ${connId ?? '-'}]`, `[bot ${chBot.id}]`, "channelKey:", channelKey);

    const res = await httpRequest(url.toString(), {
      headers,
      body: { from: phone, text, channel: channelKey, raw },
    });

    const reply =
      res.data?.message ??
      res.data?.reply ??
      res.data?.text ??
      res.data?.data?.message ??
      null;

    // 7) Log de ejecución (sin message_id_in aquí)
    try {
      db.prepare(`
    INSERT INTO bot_executions (channel_id, bot_id, message_id_in, status, http_status, latency_ms, error, created_at)
    VALUES (?, ?, NULL, ?, ?, ?, ?, datetime('now','localtime'))
  `).run(
        chId,
        chBot.id,
        res.ok ? "ok" : "error",
        res.status,
        res.latency,
        res.ok ? null : JSON.stringify(res.data).slice(0, 250)
      );
    } catch (e) {
      L.warn("no se pudo registrar bot_executions:", e.message);
    }

    // 8) Responder por WhatsApp si corresponde
    if (reply && res.ok && sock && jid) {
      try {
        await sock.sendMessage(jid, { text: reply });
        db.prepare(
          `
          INSERT INTO chat_messages (thread_id, direction, text, wa_account_id, created_at)
          VALUES (?, 'out', ?, ?, datetime('now','localtime'))
        `
        ).run(threadId, reply, accId ?? null);
        L.info("OUT (WhatsApp) enviado OK");
      } catch (e) {
        L.error("falló envío WA:", e?.message || e);
      }
    } else {
      L.debug("sin reply o no hay sock/jid para responder");
    }
  } catch (e) {
    console.error("[BOT ENGINE]", e);
  }
}