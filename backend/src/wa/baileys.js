// src/wa/baileys.js
import { isBoom } from "@hapi/boom";
import {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  downloadContentFromMessage,
  WAMessageStatus,
} from "@whiskeysockets/baileys";
import pino from "pino";

import { db } from "../db/index.js";
import {
  ensureLeadOnInboundMessage,
  ensureLeadForOutboundSend,
  syncThreadStatusFromLead,
} from "../services/leads.js";

import { resolveBotForIncoming } from "../lib/botResolver.js";
import { findOrCreateContactByPhone } from "../services/contactos.js";
//import { logger } from "../logger.js";

import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const logger = pino({ level: "silent" });

// ───────────────────────────────────────────────────────────
// Estado en memoria por cuenta
// ───────────────────────────────────────────────────────────
/** @type {Map<string, {isConnected:boolean, currentQR:string|null, state:string, lastCode?:number|null, lastError?:string|null}>} */
const _states = new Map();
/** @type {Map<string, any>} */
const _socks = new Map();
/** evita arranques concurrentes */
const _starting = new Set();

const asKey = (id) => String(id);

const isStatusJid = (jid) => jid === "status@broadcast";

function ensureState(id) {
  const k = asKey(id);
  if (!_states.has(k)) {
    _states.set(k, {
      isConnected: false,
      currentQR: null,
      state: "idle",
      lastCode: null,
      lastError: null,
    });
  }
  return _states.get(k);
}

function setState(id, patch) {
  const k = asKey(id);
  const s = ensureState(k);
  _states.set(k, { ...s, ...patch });
  return _states.get(k);
}

function authDirFor(id) {
  try {
    const row = db
      .prepare(
        'SELECT config_json FROM wa_accounts WHERE id=? AND provider="baileys"'
      )
      .get(Number(id));
    if (row?.config_json) {
      const cfg = JSON.parse(row.config_json || "{}");
      if (cfg.authDir) return path.resolve(cfg.authDir);
    }
  } catch { }
  return path.join(process.cwd(), "auth", `baileys_${String(id)}`);
}

// ───────────────────────────────────────────────────────────
// Utils media
// ───────────────────────────────────────────────────────────
function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function guessExt(mime) {
  const m = String(mime || "").toLowerCase();
  if (m.includes("jpeg")) return "jpg";
  if (m.includes("jpg")) return "jpg";
  if (m.includes("png")) return "png";
  if (m.includes("webp")) return "webp";
  if (m.includes("ogg")) return "ogg";
  if (m.includes("opus")) return "ogg";
  if (m.includes("mp4")) return "mp4";
  if (m.includes("amr")) return "amr";
  if (m.includes("mpeg")) return "mp3";
  if (m.includes("mp3")) return "mp3";
  return "bin";
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}

/**
 * Guarda el binario en /storage/media/baileys/<acc>/<yyyy>/<mm>/<thread>/
 * Devuelve { relPath, absPath, size }
 */
function saveMediaBuffer(buf, { accId, threadId, waMessageId, ext }) {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const baseDir = path.join(
    process.cwd(),
    "storage",
    "media",
    "baileys",
    String(accId),
    String(yyyy),
    mm,
    String(threadId)
  );
  ensureDir(baseDir);
  const fname = `${Date.now()}_${waMessageId || "msg"}.${ext || "bin"}`;
  const absPath = path.join(baseDir, fname);
  fs.writeFileSync(absPath, buf);
  const relPath = absPath
    .replace(process.cwd() + path.sep, "")
    .replace(/\\/g, "/");
  return { relPath, absPath, size: buf.length };
}

/* ──────────────────────────────────────────────────────────
   Receipts de entrega/lectura → actualizar jobs y chat_messages
   (columnas: wa_status, delivered_at, read_at)
   ────────────────────────────────────────────────────────── */
function wireDeliveryReceipts(sock) {
  // Índices para acelerar UPDATEs por ids
  try {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_jobs_message_id ON jobs(message_id);
      CREATE INDEX IF NOT EXISTS idx_chatmsg_wa_id ON chat_messages(wa_message_id);
    `);
  } catch (_) { }

  const markDeliveredJobs = db.prepare(`
    UPDATE jobs
       SET wa_status    = CASE WHEN wa_status='read' THEN 'read' ELSE 'delivered' END,
           delivered_at = COALESCE(delivered_at, datetime('now','localtime'))
     WHERE message_id   = ?
       AND (wa_status IS NULL OR wa_status IN ('sent','delivered'))
  `);

  const markReadJobs = db.prepare(`
    UPDATE jobs
       SET wa_status = 'read',
           read_at   = COALESCE(read_at, datetime('now','localtime'))
     WHERE message_id = ?
       AND wa_status  != 'read'
  `);

  const markDeliveredMsg = db.prepare(`
    UPDATE chat_messages
       SET wa_status    = CASE WHEN wa_status='read' THEN 'read' ELSE 'delivered' END
     WHERE wa_message_id = ?
       AND (wa_status IS NULL OR wa_status IN ('sent','delivered'))
  `);

  const markReadMsg = db.prepare(`
    UPDATE chat_messages
    SET wa_status = 'read'
    WHERE wa_message_id = ?
    AND wa_status     != 'read'
  `);

  const onDelivered = (id) => {
    try {
      markDeliveredJobs.run(id);
    } catch { }
    try {
      markDeliveredMsg.run(id);
    } catch { }
  };
  const onRead = (id) => {
    try {
      markReadJobs.run(id);
    } catch { }
    try {
      markReadMsg.run(id);
    } catch { }
  };

  function markDelivered(mid, jid) {
    db.prepare(
      `
      UPDATE chat_messages
      SET delivered_at = COALESCE(delivered_at, CURRENT_TIMESTAMP),
          wa_status    = CASE WHEN read_at IS NOT NULL THEN 'read' ELSE 'delivered' END
      WHERE wa_message_id = ?
    `
    ).run(mid);
  }

  function markRead(mid, jid, ts) {
    db.prepare(
      `
    UPDATE chat_messages
    SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP),
        wa_status = 'read'
    WHERE wa_message_id = ?
  `
    ).run(mid);
  }

  // 1) Cambios generales de ack/status (enviado→entregado→leído)
  sock.ev.on("messages.update", (updates = []) => {
    try {
      for (const u of updates) {
        // 1) Definir todo ANTES de usar
        const fromMe = !!u?.key?.fromMe;
        const jid = u?.key?.remoteJid || "";
        const mid = u?.key?.id || null;
        const raw = u?.update?.status ?? u?.update?.ack;
        const st = Number(raw); // 1=server, 2=delivered, 3=read, 4=played

        // 2) Filtros
        if (!fromMe) continue;
        if (!mid) continue;
        if (Number.isNaN(st)) continue;
        if (isStatusJid(jid)) continue;

        console.log("[BAILEYS messages.update]", { mid, jid, st, raw });

        // 3) --- LOTES: tabla jobs ---
        if (st >= 2) {
          db.prepare(
            `
          UPDATE jobs
          SET delivered_at = COALESCE(delivered_at, CURRENT_TIMESTAMP),
              wa_status    = CASE WHEN read_at IS NOT NULL THEN 'read' ELSE 'delivered' END,
              status       = CASE WHEN read_at IS NOT NULL THEN 'read' ELSE 'delivered' END
          WHERE message_id = ?
        `
          ).run(mid);
        }
        if (st >= 3) {
          db.prepare(
            `
          UPDATE jobs
          SET read_at  = COALESCE(read_at, CURRENT_TIMESTAMP),
              wa_status = 'read',
              status    = 'read'
          WHERE message_id = ?
        `
          ).run(mid);
        }

        // 4) --- LEADS: tabla chat_messages ---
        // OJO: tu columna es 'wa_message_id' (NO 'wa_id') y NO existe 'remote_jid'
        if (st >= 2) {
          db.prepare(
            `
          UPDATE chat_messages
          SET delivered_at = COALESCE(delivered_at, CURRENT_TIMESTAMP),
              wa_status    = CASE WHEN read_at IS NOT NULL THEN 'read' ELSE 'delivered' END
          WHERE wa_message_id = ?
        `
          ).run(mid);
        }
        if (st >= 3) {
          db.prepare(
            `
          UPDATE chat_messages
          SET read_at  = COALESCE(read_at, CURRENT_TIMESTAMP),
              wa_status = 'read'
          WHERE wa_message_id = ?
        `
          ).run(mid);
        }

        // 5) (Opcional) reproducido (audios/PTT)
        if (st >= 4) {
          db.prepare(
            `UPDATE jobs SET wa_status='played' WHERE message_id=?`
          ).run(mid);
          db.prepare(
            `UPDATE chat_messages SET wa_status='played' WHERE wa_message_id=?`
          ).run(mid);
        }
      }
    } catch (e) {
      console.error("[BAILEYS messages.update] err", e?.message || e);
    }
  });

  function applyAck(mid, level /*2,3,4*/) {
    if (level >= 2) {
      db.prepare(
        `
      UPDATE jobs
      SET delivered_at = COALESCE(delivered_at, CURRENT_TIMESTAMP),
          wa_status    = CASE WHEN read_at IS NOT NULL THEN 'read' ELSE 'delivered' END,
          status       = CASE WHEN read_at IS NOT NULL THEN 'read' ELSE 'delivered' END
      WHERE message_id = ?
    `
      ).run(mid);

      db.prepare(
        `
      UPDATE chat_messages
      SET delivered_at = COALESCE(delivered_at, CURRENT_TIMESTAMP),
          wa_status    = CASE WHEN read_at IS NOT NULL THEN 'read' ELSE 'delivered' END
      WHERE wa_message_id = ?
    `
      ).run(mid);
    }
    if (level >= 3) {
      db.prepare(
        `
      UPDATE jobs
      SET read_at  = COALESCE(read_at, CURRENT_TIMESTAMP),
          wa_status = 'read',
          status    = 'read'
      WHERE message_id = ?
    `
      ).run(mid);

      db.prepare(
        `
      UPDATE chat_messages
      SET read_at  = COALESCE(read_at, CURRENT_TIMESTAMP),
          wa_status = 'read'
      WHERE wa_message_id = ?
    `
      ).run(mid);
    }
    if (level >= 4) {
      db.prepare(`UPDATE jobs SET wa_status='played' WHERE message_id=?`).run(
        mid
      );
      db.prepare(
        `UPDATE chat_messages SET wa_status='played' WHERE wa_message_id=?`
      ).run(mid);
    }
  }

  // 2) Recibos por usuario (grupos / confirmaciones finas)
  sock.ev.on("message-receipt.update", (arr = []) => {
    try {
      for (const item of arr) {
        const key = item?.key;
        const mid = key?.id || null;
        const jid = key?.remoteJid || "";
        const fromMe = !!key?.fromMe;

        if (!mid) continue;
        if (!fromMe) continue; // normal: recibos de mensajes que TÚ enviaste
        if (isStatusJid(jid)) continue; // ignora estados broadcast

        // Normaliza señales de delivered/read/played
        let hasDelivery = false;
        let hasRead = false;
        let hasPlayed = false;

        // Variante A: arreglo userReceipt [{ userJid, type: 'delivered'|'read'|'played', timestamp }]
        const ur = item?.userReceipt;
        if (Array.isArray(ur)) {
          for (const u of ur) {
            if (u?.type === "delivered") hasDelivery = true;
            else if (u?.type === "read") hasRead = true;
            else if (u?.type === "played") hasPlayed = true;
          }
        }

        // Variante B: arreglo receipt [{ deliveryTimestamp, readTimestamp, playedTimestamp }]
        const recs = item?.receipt;
        if (Array.isArray(recs)) {
          for (const rec of recs) {
            if (rec?.deliveryTimestamp != null) hasDelivery = true;
            if (rec?.readTimestamp != null) hasRead = true;
            if (rec?.playedTimestamp != null) hasPlayed = true;
          }
        }

        // Variante C: timestamps a nivel del item
        const deliveredTs =
          item?.receipt?.receiptTimestamp ?? item?.receiptTimestamp ?? item?.ts;
        const readTs =
          item?.receipt?.readTimestamp ?? item?.readTimestamp ?? item?.readTs;
        if (deliveredTs != null) hasDelivery = true;
        if (readTs != null) hasRead = true;

        // Determina nivel máximo alcanzado
        const level = hasPlayed ? 4 : hasRead ? 3 : hasDelivery ? 2 : 0;
        if (!level) continue;

        // Si quieres mantener tus helpers
        // if (hasDelivery) onDelivered(mid);
        // if (hasRead) onRead(mid);

        // O aplica actualizaciones centralizadas:
        applyAck(mid, level);
      }
    } catch (e) {
      console.error(
        "[BAILEYS receipts/message-receipt.update] err",
        e?.message || e
      );
    }
  });

  // 3) Algunas versiones emiten 'read' explícito
  sock.ev.on("read", (payload) => {
    try {
      // puede venir { key:{id,...}, ... } o array
      const items = Array.isArray(payload) ? payload : [payload];
      for (const it of items) {
        const msgId = it?.key?.id;
        if (!msgId) continue;
        onRead(msgId);
      }
    } catch (e) {
      console.error("[BAILEYS receipts/read] err", e?.message || e);
    }
  });
}
// Intenta mapear wa_account_id -> { connectionId, channelId }
function mapWaAccountToConnection(waAccountId) {
  // Caso A: intentar mapear desde wa_accounts.config_json
  try {
    const row = db
      .prepare(`SELECT config_json FROM wa_accounts WHERE id=?`)
      .get(waAccountId);
    const cfg = row?.config_json ? JSON.parse(row.config_json) : null;
    if (cfg?.connection_id && cfg?.channel_id) {
      return {
        connectionId: Number(cfg.connection_id),
        channelId: Number(cfg.channel_id),
      };
    }
    if (cfg?.connection_id) {
      const ch = db
        .prepare(`SELECT channel_id FROM channel_connections WHERE id=?`)
        .get(cfg.connection_id);
      if (ch?.channel_id)
        return {
          connectionId: Number(cfg.connection_id),
          channelId: Number(ch.channel_id),
        };
    }
  } catch (_) { }

  // Caso B: por metadato en channel_connections.meta->$.wa_id
  try {
    const row = db
      .prepare(
        `
      SELECT cc.id AS connection_id, cc.channel_id
      FROM channel_connections cc
      JOIN providers p ON p.id = cc.provider_id
      WHERE p.code = 'whatsapp_baileys'
        AND json_extract(COALESCE(cc.meta,'{}'), '$.wa_id') = ?
      LIMIT 1
    `
      )
      .get(String(waAccountId));
    if (row?.connection_id)
      return { connectionId: row.connection_id, channelId: row.channel_id };
  } catch (_) { }

  // Caso C: último recurso
  try {
    const row = db
      .prepare(
        `
      SELECT cc.id AS connection_id, cc.channel_id
      FROM channel_connections cc
      JOIN providers p ON p.id = cc.provider_id
      WHERE p.code = 'whatsapp_baileys'
      ORDER BY cc.updated_at DESC NULLS LAST, cc.id DESC
      LIMIT 1
    `
      )
      .get();
    if (row?.connection_id)
      return { connectionId: row.connection_id, channelId: row.channel_id };
  } catch (_) { }

  return { connectionId: null, channelId: null };
}

function normalizePhoneE164(raw) {
  // Deja de devolver null: siempre devuelve dígitos.
  const d = String(raw || "").replace(/\D/g, "");
  if (!d) return ""; // nunca null

  // Si ya parece E.164 (>=11), la dejamos tal cual
  if (d.length >= 11) return d;

  // EC (opcional): móviles comunes → intenta “593”
  if (d.length === 10 && d.startsWith("0")) return "593" + d.slice(1);
  if (d.length === 9) return "593" + d;

  // Fallback: devuelve lo que haya (7–10 dígitos locales, etc.)
  return d;
}

// ───────────────────────────────────────────────────────────
// Arrancar / Reconectar una cuenta Baileys
// ───────────────────────────────────────────────────────────
export async function startWhatsAppFor(id) {
  const k = asKey(id);

  if (_starting.has(k)) return;
  _starting.add(k);

  try {
    const current = _socks.get(k);
    if (current?.ws?.readyState === 1) {
      setState(k, { state: "open", isConnected: true, currentQR: null });
      return;
    }

    console.log("[BAILEYS] starting for id=", k);
    const dir = authDirFor(k);
    fs.mkdirSync(dir, { recursive: true });

    if (current) {
      try {
        current.ev.removeAllListeners();
      } catch { }
      try {
        current.end?.();
      } catch { }
      _socks.delete(k);
    }

    const { state, saveCreds } = await useMultiFileAuthState(dir);
    const { version } = await fetchLatestBaileysVersion();
    const printQr =
      String(process.env.PRINT_QR_IN_TERMINAL || "false").toLowerCase() ===
      "true";

    const sock = makeWASocket({
      version,
      auth: state,
      logger: logger, // usa el logger importado
      printQRInTerminal: printQr,
      browser: ["WhatsPlatinum", "Chrome", "121.0.0"],
      markOnlineOnConnect: true,
    });

    _socks.set(k, sock);
    setState(k, {
      state: "connecting",
      isConnected: false,
      currentQR: null,
      lastCode: null,
      lastError: null,
    });

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", ({ connection, lastDisconnect, qr }) => {
      try {
        if (qr) {
          console.log("[BAILEYS] QR ready for id=", k);
          setState(k, { currentQR: qr, isConnected: false, state: "qr" });
        }

        if (connection) {
          console.log("[BAILEYS] connection=", connection, "id=", k);

          if (connection === "open") {
            setState(k, { state: "open", isConnected: true, currentQR: null });
          }

          if (connection === "close") {
            // Logueo extendido de lastDisconnect
            console.log("[BAILEYS] >>> CONNECTION CLOSED for id=", k);
            if (lastDisconnect) {
              console.log("[BAILEYS] lastDisconnect (raw):");
              console.dir(lastDisconnect, { depth: null });
              // Guardar en disco para revisión
              try {
                const logDir = path.resolve(process.cwd(), "logs");
                if (!fs.existsSync(logDir)) fs.mkdirSync(logDir);
                fs.writeFileSync(
                  path.join(logDir, `lastDisconnect_${k}_${Date.now()}.json`),
                  JSON.stringify(lastDisconnect, null, 2)
                );
                console.log("[BAILEYS] lastDisconnect saved to logs/");
              } catch (errSave) {
                console.error(
                  "[BAILEYS] error saving lastDisconnect:",
                  errSave
                );
              }
            } else {
              console.log("[BAILEYS] lastDisconnect is null/undefined");
            }

            // extraer info amigable
            let code = null;
            let msg = null;
            const err = lastDisconnect?.error;
            if (err) {
              try {
                // si es Boom
                if (err?.isBoom || err?.output) {
                  code = err.output?.statusCode ?? null;
                  msg =
                    err.output?.payload?.message ??
                    err.message ??
                    JSON.stringify(err);
                } else {
                  code =
                    err?.statusCode ??
                    err?.output?.statusCode ??
                    lastDisconnect?.status ??
                    null;
                  msg = err?.message ?? String(err);
                }
              } catch (e) {
                msg = String(err);
              }
            }

            console.log("[BAILEYS] interpreted code=", code, "message=", msg);

            setState(k, {
              state: "close",
              isConnected: false,
              lastCode: code,
              lastError: msg,
            });

            const loggedOut =
              code === DisconnectReason.loggedOut ||
              msg?.toLowerCase()?.includes("logged out");
            if (loggedOut) {
              try {
                fs.rmSync(dir, { recursive: true, force: true });
              } catch (e) {
                console.error("error removing auth dir", e);
              }
              setState(k, { currentQR: null });
            }

            const disabled =
              String(
                process.env.WA_DISABLE_AUTO_RECONNECT || "false"
              ).toLowerCase() === "true";
            if (!disabled) {
              const delay = loggedOut ? 1000 : 4000;
              setTimeout(() => startWhatsAppFor(k).catch(console.error), delay);
            }
          }
        }
      } catch (err) {
        console.error("[BAILEYS] error in connection.update handler:", err);
      }
    });

    // 🔔 Enganchar listeners para entrega/lectura (jobs & chat_messages)
    wireDeliveryReceipts(sock);

    // ─────────────────────────────────────────────
    // Persistencia de mensajes + manejo de leads
    // ─────────────────────────────────────────────
    sock.ev.on("messages.upsert", async ({ messages }) => {
      try {
        for (const m of messages || []) {
          const jid = m.key?.remoteJid || "";
          if (jid === "status@broadcast") {
            continue;
          }
          if (
            m?.message?.statusMessage ||
            m?.message?.protocolMessage?.key?.remoteJid === "status@broadcast"
          ) {
            continue;
          }
          if (!jid || jid.includes("@g.us")) continue; // ignorar grupos (ajústalo si los necesitas)

          const phoneRaw = (jid || "").replace(/@.*$/, "");
          const phone = normalizePhoneE164(phoneRaw); // siempre string (quizá corto)
          let displayName = null;

// Si el mensaje NO es mío → (cliente me escribe)
if (!m.key?.fromMe) {
  // WhatsApp casi nunca pasa el nombre real del cliente.
  // Para evitar errores, NO usar m.pushName aquí.
  displayName = null;
} else {
  // Mensajes salientes: aquí sí sirve pushName
  displayName = m.pushName || null;
}
          const contact = findOrCreateContactByPhone(phone, displayName);
          const contactId = contact?.id || null;


          // ----- FOTO DE PERFIL -----
          try {
            // Baileys: obtiene URL remota del avatar
            const avatarUrl = await sock.profilePictureUrl(jid, "image");

            if (avatarUrl) {
              // Descargar la imagen
              const avatarRes = await fetch(avatarUrl);
              const avatarBuf = Buffer.from(await avatarRes.arrayBuffer());

              // Asegurar carpeta
              const avatarDir = path.join(process.cwd(), "storage", "avatars");
              fs.mkdirSync(avatarDir, { recursive: true });

              // Guardar como <phone>.jpg
              const avatarPath = path.join(avatarDir, `${phone}.jpg`);
              fs.writeFileSync(avatarPath, avatarBuf);

              // Guardar ruta relativa en BD
              const relPath = avatarPath.replace(process.cwd() + path.sep, "").replace(/\\/g, "/");

              db.prepare(`
      UPDATE contacts
      SET avatar_path = ?
      WHERE id = ?
    `).run(relPath, contactId);
            }
          } catch (err) {
            console.error("[BAILEYS] avatar fetch failed", err.message);
          }


          const fromMe = !!m.key?.fromMe;
          const waId = m.key?.id || null;
          const now = new Date().toISOString().slice(0, 19).replace("T", " ");
          const accId = Number(id);
          if (!phone) continue;

          // Evita duplicados de OUT ya insertados por el endpoint de envío
          if (fromMe && waId) {
            const dup = db
              .prepare(
                `SELECT 1 FROM chat_messages WHERE wa_account_id=? AND wa_message_id=? LIMIT 1`
              )
              .get(accId, waId);
            if (dup) continue;
          }

          // Desempaquetar efímeros
          const msg = m.message?.ephemeralMessage?.message || m.message || {};

          // Detecta tipos
          const imageMsg = msg.imageMessage;
          const audioMsg = msg.audioMessage;

          // Texto/Caption (fallback)
          let text =
            msg.conversation ??
            msg.extendedTextMessage?.text ??
            imageMsg?.caption ??
            msg.buttonsResponseMessage?.selectedDisplayText ??
            "";

          // 1) Localiza/crea/adopta thread
          const existing = db
            .prepare(
              `
            SELECT id, wa_account_id FROM chat_threads
            WHERE phone=? AND (wa_account_id=? OR wa_account_id IS NULL)
            ORDER BY CASE WHEN wa_account_id=? THEN 0 ELSE 1 END, id DESC
            LIMIT 1
          `
            )
            .get(phone, accId, accId);

          let threadId;
          const textForThread =
            text || (imageMsg ? "[Imagen]" : audioMsg ? "[Audio]" : "");

          if (!existing) {
            const ins = db
              .prepare(
                `
              INSERT INTO chat_threads
                (wa_account_id, phone, name, last_message, last_direction, last_at,
                unread_count, created_at, updated_at, contact_id)
              VALUES (?,?,?,?,?,?,?,?,?,?)
            `
              )
              .run(
                accId,
                phone,
                null,
                textForThread,
                fromMe ? "out" : "in",
                now,
                fromMe ? 0 : 1,
                now,
                now,
                contactId
              );
            threadId = ins.lastInsertRowid;
          } else {
            if (existing.wa_account_id == null) {
              db.prepare(
                `UPDATE chat_threads SET wa_account_id=? WHERE id=?`
              ).run(accId, existing.id);



            }

            db.prepare(
              `UPDATE chat_threads SET contact_id = COALESCE(contact_id, ?) WHERE id=?`
            ).run(contactId, existing.id);

            db.prepare(
              `
              UPDATE chat_threads
              SET last_message=?, last_direction=?, last_at=?,
                  unread_count = CASE WHEN ?=1 THEN unread_count ELSE COALESCE(unread_count,0)+1 END,
                  updated_at=?
              WHERE id=?
            `
            ).run(
              textForThread,
              fromMe ? "out" : "in",
              now,
              fromMe ? 1 : 0,
              now,
              existing.id
            );
            threadId = existing.id;
          }

          db.prepare(
            `UPDATE chat_threads SET name = COALESCE(name, ?) WHERE id=?`
          ).run(contact.name, threadId);

          // 2) Descarga media si aplica
          let media_kind = null,
            media_mime = null,
            media_size = null,
            media_path = null,
            duration_ms = null;
          try {
            if (imageMsg) {
              const mime = imageMsg.mimetype || "image/jpeg";
              const stream = await downloadContentFromMessage(
                imageMsg,
                "image"
              );
              const buf = await streamToBuffer(stream);
              const ext = guessExt(mime);
              const saved = saveMediaBuffer(buf, {
                accId,
                threadId,
                waMessageId: waId,
                ext,
              });
              media_kind = "image";
              media_mime = mime;
              media_size = saved.size;
              media_path = saved.relPath;
              if (!text) text = imageMsg.caption || "[Imagen]";
            }
            if (audioMsg) {
              const mime = audioMsg.mimetype || "audio/ogg";
              const stream = await downloadContentFromMessage(
                audioMsg,
                "audio"
              );
              const buf = await streamToBuffer(stream);
              const ext = guessExt(mime);
              const saved = saveMediaBuffer(buf, {
                accId,
                threadId,
                waMessageId: waId,
                ext,
              });
              media_kind = "audio";
              media_mime = mime;
              media_size = saved.size;
              media_path = saved.relPath;
              duration_ms = audioMsg.seconds
                ? Number(audioMsg.seconds) * 1000
                : null;
              if (!text) text = audioMsg?.ptt ? "[Nota de voz]" : "[Audio]";
            }
          } catch (e) {
            console.error("[BAILEYS] descarga media falló:", e?.message || e);
          }

          // 3) Inserta el mensaje (guardar waId para dedupe y tracking)
          db.prepare(
            `
            INSERT INTO chat_messages
              (thread_id, user_id, direction, text, wa_message_id, wa_status, wa_account_id, created_at,
               media_kind, media_path, media_mime, media_size, duration_ms)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
          `
          ).run(
            threadId,
            null,
            fromMe ? "out" : "in",
            text || "",
            waId,
            m.status || null, // puede venir vacío; se actualizará por receipts
            accId,
            now,
            media_kind,
            media_path,
            media_mime,
            media_size,
            duration_ms
          );

          // 4) Leads (nuevo si el último terminó)
          try {
            const th = db
              .prepare(`SELECT assigned_to FROM chat_threads WHERE id=?`)
              .get(threadId);
            if (!fromMe) {
              const lead = ensureLeadOnInboundMessage(threadId, th?.assigned_to ?? null);

              // Asociar contacto al lead
              if (lead?.id && contactId) {
                db.prepare(`
      UPDATE leads SET contact_id = COALESCE(contact_id, ?) WHERE id=?
    `).run(contactId, lead.id);
              }

              if (lead?.id) syncThreadStatusFromLead(lead.id);
            } else {
              const lead = ensureLeadForOutboundSend(threadId, th?.assigned_to ?? null);

              if (lead?.id && contactId) {
                db.prepare(`
      UPDATE leads SET contact_id = COALESCE(contact_id, ?) WHERE id=?
    `).run(contactId, lead.id);
              }

              if (lead?.id) syncThreadStatusFromLead(lead.id);
            }
          } catch (e) {
            console.error("[BAILEYS] lead ensure failed", e?.message || e);
          }

          if (!fromMe && text) {
            // 1) Mapea wa_account -> connection/channel
            const { connectionId, channelId } = mapWaAccountToConnection(accId);

            // 2) Resuelve bot (conexión > canal)
            let botId = null;
            try {
              if (connectionId && channelId) {
                botId = resolveBotForIncoming({ connectionId, channelId });
              }
            } catch (e) {
              logger?.warn?.("resolveBotForIncoming failed", { e: e?.message });
            }

            // 3) Despacha al bot (si no hay botId, tu router puede decidir fallback)
            import("../bot/botEngine.js")
              .then(({ routeBot }) =>
                routeBot({
                  accId, // <- lo usamos como channelKey lógico
                  connectionId, // <- permite resolver channelId si faltara
                  channelId, // <- si ya lo tienes, mejor
                  phone,
                  text,
                  threadId,
                  waMessageId: waId,
                  sock,
                  jid,
                  raw: m,
                })
              )
              .catch((err) => console.error("[BOT load]", err));
          }
        }
      } catch (e) {
        console.error("[BAILEYS messages.upsert] error", e);
      }
    });

    return sock;
  } finally {
    _starting.delete(k);
  }
}

// ───────────────────────────────────────────────────────────
// Resetear sesión (borra auth y cierra socket)
// ───────────────────────────────────────────
export async function resetSession(id) {
  const k = asKey(id);
  const dir = authDirFor(k);

  const sock = _socks.get(k);
  if (sock) {
    try {
      await sock.logout?.();
    } catch { }
    try {
      sock.end?.();
    } catch { }
    _socks.delete(k);
  }

  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch { }

  setState(k, {
    isConnected: false,
    currentQR: null,
    state: "reset",
    lastCode: null,
    lastError: null,
  });
}

// ───────────────────────────────────────────────────────────
// Getters usados por tus rutas
// ───────────────────────────────────────────────────────────
export function getBaileysState(id) {
  return ensureState(asKey(id));
}

export function getSock(id) {
  return _socks.get(asKey(id)) || null;
}

// ───────────────────────────────────────────────────────────
// Pairing Code (en lugar de QR)
// ───────────────────────────────────────────────────────────
export async function requestPairingCodeFor(id, phoneE164) {
  const k = String(id);
  const num = String(phoneE164 || "").replace(/[^\d]/g, "");
  if (!num)
    throw new Error("phone requerido en formato E.164, p.ej. 5939XXXXXXXX");

  let sock = _socks.get(k);
  if (!sock) {
    await startWhatsAppFor(k);
    sock = _socks.get(k);
  }
  if (!sock?.requestPairingCode) {
    throw new Error("Tu versión de Baileys no soporta pairing code");
  }
  const code = await sock.requestPairingCode(num);
  setState(k, { state: "pairing_code", isConnected: false, currentQR: code });
  return code;
}

export function getStatesSnapshot() {
  const snap = [];
  for (const [k, v] of _states.entries()) {
    snap.push({ id: k, ...v });
  }
  return snap;
}

// Alias (por compatibilidad con importaciones antiguas)
export { resetSession as resetWhatsAppFor };
