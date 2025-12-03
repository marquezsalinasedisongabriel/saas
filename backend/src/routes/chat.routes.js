import { Router } from 'express'
import axios from 'axios'
import { db } from '../db/index.js'
import { authMiddleware, requireAdmin } from '../middlewares/auth.js'
import { renderTemplate, sleep } from '../utils/template.js'
import { extractPhone, toWaId } from '../utils/phone.js'
import { getBaileysState, getSock } from '../wa/baileys.js'
import { ensureLeadForThread, syncThreadStatusFromLead, ensureLeadForOutboundSend } from '../services/leads.js'
import { logger } from "../logger.js";
import { uploadChatMedia } from "../utils/uploadmedia.js";


const r = Router()
r.use(authMiddleware)

/* ────────────────────────────────────────────────────────────────────────────
   Permisos por cuenta
──────────────────────────────────────────────────────────────────────────── */
function userIsAdmin(req) {
  return req.user?.role === 'admin' || req.user?.is_admin === 1 || req.user?.is_admin === true
}
function getAllowedAccountIds(userId, isAdmin = false) {
  if (isAdmin) return db.prepare(`SELECT id FROM wa_accounts`).all().map(r => r.id)
  return db.prepare(`SELECT wa_account_id AS id FROM wa_account_users WHERE user_id=?`)
    .all(userId).map(r => r.id)
}
function attachAllowedAccounts(req, _res, next) {
  const isAdmin = userIsAdmin(req);
  req.isAdmin = isAdmin;
  req.allowedAccounts = getAllowedAccountIds(req.user.id, isAdmin);
  next();
}
function assertThreadAccess(threadId, allowed, isAdmin = false) {
  const t = db.prepare(`SELECT id, wa_account_id FROM chat_threads WHERE id=?`).get(threadId);
  if (!t) return { ok: false, code: 404, error: 'Hilo no existe' };
  if (isAdmin) return { ok: true, thread: t };

  // estricto: sin cuenta → NO acceso (o cámbialo a permitir si prefieres)
  if (t.wa_account_id == null) {
    return { ok: false, code: 403, error: 'Hilo sin canal asignado' };
  }

  if (Array.isArray(allowed) && allowed.length && !allowed.includes(t.wa_account_id)) {
    return { ok: false, code: 403, error: 'Sin acceso a la cuenta de este hilo' };
  }
  return { ok: true, thread: t };
}

/* ────────────────────────────────────────────────────────────────────────────
   THREADS y mensajes (filtrados por permisos)
──────────────────────────────────────────────────────────────────────────── */
r.get('/chat/threads', attachAllowedAccounts, (req, res) => {
  const { q = '', assignedTo = '', status = '', wa_account_id = '' } = req.query;

  const where = [];
  const params = [];

  // 🔒 Permisos
  if (!req.isAdmin) {
    if (req.allowedAccounts.length) {
      where.push(`wa_account_id IN (${req.allowedAccounts.map(() => '?').join(',')})`);
      params.push(...req.allowedAccounts);
    } else {
      // sin cuentas asignadas → nada
      where.push('1=0');
    }
  }

  // Filtros opcionales
  if (wa_account_id) { where.push('wa_account_id = ?'); params.push(Number(wa_account_id)); }

  if (q) {
    where.push(`(phone LIKE ? OR COALESCE(name,'') LIKE ? OR COALESCE(last_message,'') LIKE ?)`);
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }

  if (assignedTo === 'me') {
    where.push('assigned_to = ?');
    params.push(req.user.id);
  } else if (assignedTo) {
    where.push('assigned_to = ?');
    params.push(Number(assignedTo));
  }

  if (status) {
    where.push('status = ?');
    params.push(status);
  }

  const rows = db.prepare(`
    SELECT id, phone, name, last_message, last_direction, last_at,
           COALESCE(unread_count,0) AS unread_count, assigned_to,
           customer_type, budget, status, wa_account_id, lead_id,
           updated_at, created_at
    FROM chat_threads
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY COALESCE(last_at, updated_at, created_at) DESC
    LIMIT 200
  `).all(...params);

  res.json({ ok: true, rows });
});

r.get('/chat/threads/:id/messages', attachAllowedAccounts, (req, res) => {
  const id = Number(req.params.id)
  const chk = assertThreadAccess(id, req.allowedAccounts, req.isAdmin);
  if (!chk.ok) return res.status(chk.code).json({ error: chk.error })

  const rows = db.prepare(`
  SELECT id, thread_id, user_id, direction, text,
         wa_message_id, wa_status, wa_account_id, created_at,
         media_kind, media_path, media_mime, media_size, duration_ms
  FROM chat_messages
  WHERE thread_id=?
  ORDER BY id ASC
`).all(Number(req.params.id))

  const messages = rows.map(r => {
    // normaliza la ruta a /storage/… (soporta separadores de Windows)
    const rel = r.media_path
      ? '/storage/' + String(r.media_path)
        .replace(/^storage[\\/]/, '')
        .replace(/\\/g, '/')
      : null

    return {
      ...r,
      media_url: rel // ⬅️ el front usará esto directamente
    }
  })

  res.json({ messages })
})

/* ────────────────────────────────────────────────────────────────────────────
   ENVIAR mensaje (multi-cuenta + permisos)
──────────────────────────────────────────────────────────────────────────── */
r.post('/chat/threads/:id/send', attachAllowedAccounts, async (req, res) => {
  const id = Number(req.params.id)
  const { text, mediaUrl, mediaType, mediaMime, mediaSize } = req.body || {};

  logger?.info?.(`[CHAT][SEND] data: text="${text || ''}" mediaUrl="${mediaUrl}" mediaType="${mediaType}"`);

  if (!text && !mediaUrl) {
    logger?.info?.(`[CHAT][SEND] ❌ Falta text o mediaUrl`);
    return res.status(400).json({ error: 'Debes enviar texto o un archivo' });
  }

  // Log seguro
  if (text) {
    logger?.info?.(`[CHAT][SEND][${id}] texto="${String(text).substring(0, 80)}"`);
  }

  // ACL
  const chk = assertThreadAccess(id, req.allowedAccounts, req.isAdmin);
  if (!chk.ok) {
    logger?.info?.(`[CHAT][SEND][${id}] ❌ Acceso denegado: ${chk.error}`)
    return res.status(chk.code).json({ error: chk.error })
  }

  const th = db.prepare('SELECT * FROM chat_threads WHERE id=?').get(id)
  const waAccountId = th.wa_account_id || th.origin_wa_account_id || null

  if (!waAccountId) {
    logger?.info?.(`[CHAT][SEND][${id}] ❌ Hilo sin wa_account_id`)
    return res.status(400).json({ error: 'Hilo sin wa_account_id' })
  }

  // Lead
  let leadId = null
  try {
    const lead = ensureLeadForOutboundSend(id, req.user.id)
    leadId = lead?.id || null
  } catch (e) {
    logger?.error?.(`[CHAT][SEND][${id}] ❌ Error ensureLead`, e)
  }

  // Provider
  let provider = 'baileys', cfg = {}
  const acc = db.prepare('SELECT provider, config_json FROM wa_accounts WHERE id=?').get(waAccountId)

  if (acc) {
    provider = acc.provider
    try {
      cfg = JSON.parse(acc.config_json || '{}')
    } catch (e) {}
  }

  try {
    let waMessageId = null

    // -----------------------------
    // CLOUD API
    // -----------------------------
    if (provider === 'cloud') {
      const { META_TOKEN, PHONE_NUMBER_ID, API_VERSION = 'v20.0' } = cfg
      const url = `https://graph.facebook.com/${API_VERSION}/${PHONE_NUMBER_ID}/messages`

      if (mediaUrl) {
        const payload = {
          messaging_product: "whatsapp",
          to: toWaId(th.phone),
          type: mediaType === "pdf" ? "document" : "image"
        }

        if (mediaType === "pdf") {
          payload.document = {
            link: mediaUrl,
            filename: "archivo.pdf"
          }
        } else {
          payload.image = { link: mediaUrl }
        }

        await axios.post(url, payload, {
          headers: { Authorization: `Bearer ${META_TOKEN}` }
        })
      } else {
        await axios.post(url, {
          messaging_product: 'whatsapp',
          to: toWaId(th.phone),
          type: 'text',
          text: { body: text }
        }, {
          headers: { Authorization: `Bearer ${META_TOKEN}` }
        })
      }

    } else {

      // -----------------------------
      // BAILEYS
      // -----------------------------
      const state = getBaileysState(waAccountId)
      const sock = getSock(waAccountId)

      if (!state?.isConnected || !sock) {
        return res.status(500).json({ error: 'Baileys no está conectado' })
      }

      const jid = `${th.phone}@s.whatsapp.net`

      if (mediaUrl) {
        let m
        if (mediaType === "pdf") {
          m = {
            document: { url: mediaUrl },
            mimetype: 'application/pdf',
            fileName: 'archivo.pdf'
          }
        } else {
          m = {
            image: { url: mediaUrl },
            mimetype: mediaMime || 'image/jpeg'
          }
        }

        const rsend = await sock.sendMessage(jid, m)
        waMessageId = rsend?.key?.id || null

      } else {
        const rsend = await sock.sendMessage(jid, { text })
        waMessageId = rsend?.key?.id || null
      }
    }

    // -------------------------------------
    // GUARDAR EN BASE DE DATOS
    // -------------------------------------
    db.prepare(`
      INSERT INTO chat_messages (
        thread_id,
        user_id,
        direction,
        text,
        wa_message_id,
        wa_status,
        wa_account_id,
        media_kind,
        media_path,
        media_mime,
        media_size
      ) VALUES (?, ?, 'out', ?, ?, 'sent', ?, ?, ?, ?, ?)
    `).run(
      id,
      req.user.id,
      text || null,
      waMessageId || null,
      waAccountId,
      mediaType || null,
      mediaUrl || null,
      mediaMime || null,
      mediaSize || null
    )

    // -----------------------------
    // UPDATE THREAD (mejorado)
    // -----------------------------
    const lastMsgPreview =
      text ? text.substring(0, 200) :
      mediaType === 'pdf' ? '[📄 PDF]' :
      mediaType === 'image' ? '[🖼 Imagen]' :
      '[Archivo]'

    db.prepare(`
      UPDATE chat_threads
      SET last_message=?, last_direction='out', last_at=datetime('now','localtime'),
          wa_account_id=COALESCE(wa_account_id, ?)
      WHERE id=?
    `).run(lastMsgPreview, waAccountId, id)

    res.json({ ok: true, lead_id: leadId || null })

  } catch (e) {
    logger?.error?.(`[CHAT][SEND][${id}] ❌ Error enviando mensaje`, e)
    res.status(500).json({ error: e?.response?.data || e?.message || 'No se pudo enviar' })
  }
})

// routes/chat-media.routes.js
r.post(
  "/chat/upload",
  authMiddleware,
  uploadChatMedia.single("file"),
  (req, res) => {
    const tag = "[CHAT][UPLOAD]";

    console.log(`${tag} → Ingreso a /chat/upload (user:${req.user?.id})`);
    logger?.info?.(`${tag} → Ingreso a /chat/upload (user:${req.user?.id})`);

    try {
      console.log(`${tag} FILE recibido:`, req.file);
      logger?.info?.(`${tag} FILE recibido: ${req.file ? req.file.originalname : "null"}`);

      if (!req.file) {
        console.log(`${tag} ❌ No llegó archivo`);
        logger?.info?.(`${tag} ❌ No llegó archivo`);
        return res.status(400).json({ error: "No se envió archivo" });
      }

      const mediaUrl = "/uploads/media/" + req.file.filename;

      console.log(`${tag} ✔ Archivo guardado en: ${mediaUrl}`);
      logger?.info?.(`${tag} ✔ Archivo guardado en: ${mediaUrl}`);

      res.json({
        ok: true,
        mediaUrl,
        mediaMime: req.file.mimetype,
        mediaSize: req.file.size,
      });

    } catch (e) {
      console.error(`${tag} ❌ Error subiendo archivo:`, e);
      logger?.error?.(`${tag} ❌ Error subiendo archivo`, e);

      res.status(500).json({
        error: e?.message || "Error inesperado al subir archivo",
      });
    }
  }
);


/* Cambiar canal del hilo (valida permisos) */
r.patch('/chat/threads/:id/channel', attachAllowedAccounts, (req, res) => {
  const id = Number(req.params.id)
  const { wa_account_id, reason } = req.body || {}
  if (!wa_account_id) return res.status(400).json({ error: 'Falta wa_account_id' })

  const chk = assertThreadAccess(id, req.allowedAccounts, req.isAdmin);
  if (!chk.ok) return res.status(chk.code).json({ error: chk.error })
  if (req.allowedAccounts.length && !req.allowedAccounts.includes(Number(wa_account_id))) {
    return res.status(403).json({ error: 'Sin permiso para esa cuenta' })
  }

  db.prepare(`UPDATE chat_threads SET wa_account_id=?, updated_at=datetime('now','localtime') WHERE id=?`)
    .run(Number(wa_account_id), id)
  db.prepare(`
    INSERT INTO chat_messages (thread_id, user_id, direction, text, wa_status, wa_account_id)
    VALUES (?, ?, 'out', ?, 'sent', ?)
  `).run(id, req.user.id, `🛈 Canal cambiado a #${wa_account_id}${reason ? ` · Motivo: ${reason}` : ''}`, Number(wa_account_id))

  const out = db.prepare('SELECT * FROM chat_threads WHERE id=?').get(id)
  res.json({ ok: true, thread: out })
})

/* Metadatos del hilo */
r.patch('/chat/threads/:id', attachAllowedAccounts, (req, res) => {
  const id = Number(req.params.id)
  const chk = assertThreadAccess(id, req.allowedAccounts, req.isAdmin);
  if (!chk.ok) return res.status(chk.code).json({ error: chk.error })

  const { name, customer_type, budget, status, notes, assigned_to } = req.body || {}
  db.prepare(`
    UPDATE chat_threads SET
      name=COALESCE(?,name),
      customer_type=COALESCE(?,customer_type),
      budget=COALESCE(?,budget),
      status=COALESCE(?,status),
      notes=COALESCE(?,notes),
      assigned_to=COALESCE(?,assigned_to),
      updated_at=datetime('now','localtime')
    WHERE id=?`).run(
    name ?? null, customer_type ?? null, budget ?? null, status ?? null, notes ?? null,
    (assigned_to !== undefined ? Number(assigned_to) : null), id
  )
  const th = db.prepare('SELECT * FROM chat_threads WHERE id=?').get(id)
  res.json({ ok: true, thread: th })
})

/* Marcar leído */
r.post('/chat/threads/:id/read', attachAllowedAccounts, (req, res) => {
  const id = Number(req.params.id)
  const chk = assertThreadAccess(id, req.allowedAccounts, req.isAdmin);
  if (!chk.ok) return res.status(chk.code).json({ error: chk.error })

  db.prepare(`UPDATE chat_threads SET unread_count=0, updated_at=datetime('now','localtime') WHERE id=?`).run(id)
  res.json({ ok: true })
})

/* ────────────────────────────────────────────────────────────────────────────
   Leads: iniciar / cerrar / listar
──────────────────────────────────────────────────────────────────────────── */
r.post('/chat/threads/:id/lead/start', attachAllowedAccounts, (req, res) => {
  const id = Number(req.params.id)
  const chk = assertThreadAccess(id, req.allowedAccounts, req.isAdmin);
  if (!chk.ok) return res.status(chk.code).json({ error: chk.error })

  const leadId = ensureLeadForThread(id, true, req.user.id)
  const lead = db.prepare(`SELECT * FROM leads WHERE id=?`).get(leadId)
  res.json({ ok: true, lead })
})

r.post('/chat/threads/:id/lead/close', attachAllowedAccounts, (req, res) => {
  const id = Number(req.params.id)
  const { outcome = 'closed', notes = '' } = req.body || {}

  const chk = assertThreadAccess(id, req.allowedAccounts, req.isAdmin);
  if (!chk.ok) return res.status(chk.code).json({ error: chk.error })

  const normalized = ['won', 'lost', 'closed'].includes(String(outcome)) ? String(outcome) : 'closed'

  // Garantiza que haya lead
  let th = db.prepare(`SELECT lead_id FROM chat_threads WHERE id=?`).get(id)
  let leadId = th?.lead_id || null
  if (!leadId) leadId = ensureLeadForThread(id, false, req.user.id)
  if (!leadId) return res.status(400).json({ error: 'No fue posible asociar un lead' })

  // Cierra lead
  db.prepare(`
    UPDATE leads
    SET status=?, closed_at=datetime('now','localtime'),
        outcome=COALESCE(?, outcome), notes=COALESCE(?, notes)
    WHERE id=?`).run(normalized, outcome, notes, leadId)

  // Sincroniza estado del hilo
  syncThreadStatusFromLead(leadId)

  const lead = db.prepare(`SELECT * FROM leads WHERE id=?`).get(leadId)
  res.json({ ok: true, lead })
})


r.get('/leads/counters', attachAllowedAccounts, (req, res) => {
  const where = [];
  const params = [];

  if (!req.isAdmin) {
    if (req.allowedAccounts.length) {
      where.push(`wa_account_id IN (${req.allowedAccounts.map(() => '?').join(',')})`);
      params.push(...req.allowedAccounts);
    } else {
      // sin acceso a ninguna cuenta → cero resultados
      where.push('1=0');
    }
  }

  const base = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const row = db.prepare(`
    SELECT
      SUM(CASE WHEN status='open' THEN 1 ELSE 0 END)  as open,
      SUM(CASE WHEN status='working' THEN 1 ELSE 0 END) as working,
      SUM(CASE WHEN status='won' THEN 1 ELSE 0 END)   as won,
      SUM(CASE WHEN status='lost' THEN 1 ELSE 0 END)  as lost,
      SUM(CASE WHEN status='closed' THEN 1 ELSE 0 END) as closed,
      SUM(CASE WHEN datetime(opened_at) >= datetime('now','-1 day') THEN 1 ELSE 0 END) as new_24h
    FROM leads
    ${base}
  `).get(...params) || {};
  res.json({ ok: true, counts: row });
});

// Mover lead por id (p.ej. a 'open')
r.patch('/leads/:id', attachAllowedAccounts, (req, res) => {
  const id = Number(req.params.id);
  const { status = null, owner_user_id = null, notes = null, name = null } = req.body || {};
  const lead = db.prepare(`SELECT * FROM leads WHERE id=?`).get(id);
  if (!lead) return res.status(404).json({ error: 'Lead no existe' });

  if (req.allowedAccounts.length && !req.allowedAccounts.includes(lead.wa_account_id)) {
    return res.status(403).json({ error: 'Sin permiso para la cuenta del lead' });
  }

  // Solo permitimos ciertos estados
  const allowed = new Set(['open', 'working', 'won', 'lost', 'closed']);
  const nextStatus = status && allowed.has(String(status)) ? String(status) : null;

  db.prepare(`
    UPDATE leads SET
      status = COALESCE(?, status),
      owner_user_id = COALESCE(?, owner_user_id),
      notes = COALESCE(?, notes),
      name = COALESCE(?, name),
      updated_at = datetime('now','localtime')
    WHERE id=?`).run(nextStatus, owner_user_id, notes, name, id);

  const out = db.prepare(`SELECT * FROM leads WHERE id=?`).get(id);
  res.json({ ok: true, lead: out });
});

r.get('/leads', attachAllowedAccounts, (req, res) => {
  const { q = '', status = '', wa_account_id = '' } = req.query;
  const where = [], params = [];

  if (!req.isAdmin) {
    if (req.allowedAccounts.length) {
      where.push(`wa_account_id IN (${req.allowedAccounts.map(() => '?').join(',')})`);
      params.push(...req.allowedAccounts);
    } else {
      where.push('1=0');
    }
  }

  if (wa_account_id) { where.push('wa_account_id=?'); params.push(Number(wa_account_id)); }
  if (status) { where.push('status=?'); params.push(status); }
  if (q) {
    where.push(`(phone LIKE ? OR COALESCE(name,'') LIKE ? OR COALESCE(notes,'') LIKE ?)`);
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }

  const rows = db.prepare(`
    SELECT * FROM leads
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY COALESCE(closed_at, opened_at) DESC
    LIMIT 200
  `).all(...params);
  res.json({ ok: true, rows });
});

/* ────────────────────────────────────────────────────────────────────────────
   Masivo (respeta permisos y cuenta forzada)
──────────────────────────────────────────────────────────────────────────── */
let sendingInProgress = false
let sendingAbort = false

r.get('/send/progress', (req, res) => {
  const total = db.prepare('SELECT COUNT(*) as c FROM jobs').get().c
  const sent = db.prepare("SELECT COUNT(*) as c FROM jobs WHERE status='sent'").get().c
  const pending = db.prepare("SELECT COUNT(*) as c FROM jobs WHERE status='pending'").get().c
  const error = db.prepare("SELECT COUNT(*) as c FROM jobs WHERE status='error'").get().c
  res.json({ total, sent, pending, error, inProgress: sendingInProgress })
})

r.post('/import-rows', (req, res) => {
  const { columns, rows } = req.body
  if (!Array.isArray(columns) || !Array.isArray(rows)) {
    return res.status(400).json({ error: 'Formato inválido. columns y rows requeridos.' })
  }
  const normCols = columns.map(c => String(c ?? '').trim())
  const insert = db.prepare("INSERT INTO jobs (phone, data_json, status) VALUES (@phone, @data_json, 'pending')")
  let imported = 0
  const tx = db.transaction((items) => {
    for (const row of items) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) continue
      const normalized = {}; for (const c of normCols) normalized[c] = row[c] ?? row[c?.toLowerCase?.()] ?? ''
      const phone = extractPhone(normalized); if (!phone) continue
      insert.run({ phone, data_json: JSON.stringify(normalized) }); imported++
    }
  })
  try { tx(rows) } catch (e) { return res.status(500).json({ error: e.message }) }
  res.json({ ok: true, imported })
})

r.post('/send/start', attachAllowedAccounts, async (req, res) => {
  const { template, perMessageDelayMs = 0, batchSize = 20, batchPauseMs = 0, wa_account_id = null } = req.body
  if (!template || typeof template !== 'string') return res.status(400).json({ error: 'Falta template (string)' })
  if (sendingInProgress) return res.status(400).json({ error: 'Ya hay un envío en curso.' })

  if (wa_account_id && req.allowedAccounts.length && !req.allowedAccounts.includes(Number(wa_account_id))) {
    return res.status(403).json({ error: 'Sin permiso para la cuenta indicada' })
  }

  const perMsgDelay = Math.max(0, Math.min(Number(perMessageDelayMs), 5 * 60 * 1000))
  const lotSize = Math.max(1, Math.min(Number(batchSize), 500))
  const lotPause = Math.max(0, Math.min(Number(batchPauseMs), 60 * 60 * 1000))

  const batchInfo = db.prepare(`
    INSERT INTO batches (user_id, name, template, total, status, per_delay_sec, wa_account_id)
    VALUES (?, ?, ?, (SELECT COUNT(*) FROM jobs WHERE status='pending'), 'sending', ?, ?)
  `).run(req.user.id, `Lote ${new Date().toLocaleString()}`, template, Math.round(perMsgDelay / 1000), wa_account_id)
  const batchId = batchInfo.lastInsertRowid

  sendingInProgress = true
  sendingAbort = false
  res.json({ ok: true, started: true, batchId })

  const getNext = db.prepare("SELECT id, phone, data_json FROM jobs WHERE status='pending' ORDER BY id ASC LIMIT 1")
  const markSent = db.prepare("UPDATE jobs SET status='sent', wa_status='sent', sent_at=datetime('now','localtime'), message_id=COALESCE(?, message_id) WHERE id=?")
  const markErr = db.prepare("UPDATE jobs SET status='error', error_msg=?, sent_at=NULL WHERE id=?")

  const sendViaCloud = async (accCfg, to, text) => {
    const { META_TOKEN, PHONE_NUMBER_ID, API_VERSION = 'v20.0' } = accCfg || {}
    if (!META_TOKEN || !PHONE_NUMBER_ID) throw new Error('Canal Cloud sin configuración')
    const url = `https://graph.facebook.com/${API_VERSION}/${PHONE_NUMBER_ID}/messages`
    const r = await axios.post(url, { messaging_product: 'whatsapp', to: toWaId(to), type: 'text', text: { body: text } }, { headers: { Authorization: `Bearer ${META_TOKEN}` } })
    return r?.data?.messages?.[0]?.id || null
  }

  const sendViaBaileys = async (accId, to, text) => {
    const { isConnected } = getBaileysState(accId); const sock = getSock(accId)
    if (!isConnected || !sock) throw new Error(`Baileys no está conectado (cuenta ${accId})`)
    const r = await sock.sendMessage(`${to}@s.whatsapp.net`, { text })
    return r?.key?.id || null
  }

  try {
    let processedInBatch = 0, sentCount = 0, failCount = 0
    while (!sendingAbort) {
      const row = getNext.get(); if (!row) break
      const data = JSON.parse(row.data_json); const phone = row.phone
      const messageText = renderTemplate(template, data)

      try {
        let msgId = null
        if (wa_account_id) {
          const acc = db.prepare('SELECT provider, config_json FROM wa_accounts WHERE id=?').get(wa_account_id)
          if (!acc) throw new Error('wa_account_id inválido')
          const cfg = JSON.parse(acc.config_json || '{}')
          msgId = acc.provider === 'cloud'
            ? await sendViaCloud(cfg, phone, messageText)
            : await sendViaBaileys(wa_account_id, phone, messageText)
        } else {
          const acc = db.prepare(`SELECT id FROM wa_accounts WHERE provider='baileys' AND status='active' ORDER BY id LIMIT 1`).get()
          if (!acc?.id) throw new Error('No hay cuenta Baileys activa')
          msgId = await sendViaBaileys(acc.id, phone, messageText)
        }

        markSent.run(msgId, row.id)
        db.prepare(`INSERT INTO messages (batch_id, user_id, to_number, payload_json, body_rendered, status, sent_at) VALUES (?,?,?,?,?,'sent', datetime('now','localtime'))`)
          .run(batchId, req.user.id, phone, JSON.stringify(data), messageText)
        sentCount++
      } catch (err) {
        const msg = err?.message || String(err)
        markErr.run(msg, row.id)
        db.prepare(`INSERT INTO messages (batch_id, user_id, to_number, payload_json, body_rendered, status, error, created_at) VALUES (?,?,?,?,?,'failed', ?, datetime('now','localtime'))`)
          .run(batchId, req.user.id, phone, JSON.stringify(data), messageText, msg)
        failCount++
      }

      processedInBatch++
      if (perMsgDelay > 0 && !sendingAbort) await sleep(perMsgDelay)
      if (processedInBatch >= lotSize && !sendingAbort) { processedInBatch = 0; if (lotPause > 0) await sleep(lotPause) }
    }

    db.prepare(`UPDATE batches SET status='done', sent=?, failed=? WHERE id=?`).run(sentCount, failCount, batchId)
  } catch (e) {
    console.error('Error masivo:', e)
    db.prepare(`UPDATE batches SET status='error' WHERE id=?`).run(batchId)
  } finally { sendingInProgress = false }
})

r.post('/send/stop', (_req, res) => { sendingAbort = true; res.json({ ok: true }) })

/* ────────────────────────────────────────────────────────────────────────────
   ADMIN: asignación de permisos por cuenta
──────────────────────────────────────────────────────────────────────────── */
r.get('/wa/accounts/:id/users', requireAdmin, (req, res) => {
  const id = Number(req.params.id)
  const rows = db.prepare(`
    SELECT u.id, u.name, COALESCE(w.role,'agent') as role
    FROM users u
    LEFT JOIN wa_account_users w ON w.user_id=u.id AND w.wa_account_id=?
  `).all(id)
  res.json({ ok: true, rows })
})

r.post('/wa/accounts/:id/users', requireAdmin, (req, res) => {
  const id = Number(req.params.id)
  const { user_id, role = 'agent' } = req.body || {}
  if (!user_id) return res.status(400).json({ error: 'user_id requerido' })
  db.prepare(`INSERT OR REPLACE INTO wa_account_users (wa_account_id, user_id, role) VALUES (?,?,?)`)
    .run(id, Number(user_id), role)
  res.json({ ok: true })
})

r.delete('/wa/accounts/:id/users/:userId', requireAdmin, (req, res) => {
  const id = Number(req.params.id)
  const userId = Number(req.params.userId)
  db.prepare(`DELETE FROM wa_account_users WHERE wa_account_id=? AND user_id=?`).run(id, userId)
  res.json({ ok: true })
})



/* ------------------- Webhook unificado para Meta (WhatsApp Cloud / FB Leads / IG) ------------------- */
/**
 * Añade estas variables de entorno:
 *   META_WEBHOOK_VERIFY_TOKEN  -> token de verificación que uses en Meta Developers
 *   FALLBACK_PAGE_ACCESS_TOKEN -> token por defecto para leer leadgen (opcional, si no mapeas por página)
 *
 * Recomendado: guardar tokens por page_id en la tabla wa_accounts.config_json o en un mapeo env JSON.
 */

import qs from 'querystring' // si no lo usas en otros lados, es solo para descifrar query (opcional)

// GET para verificación de webhook (Meta)
r.get('/webhook/meta', (req, res) => {
  const verifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN || ''
  const mode = req.query['hub.mode']
  const token = req.query['hub.verify_token']
  const challenge = req.query['hub.challenge']
  if (mode && token) {
    if (mode === 'subscribe' && token === verifyToken) {
      console.log('Webhook verificado por Meta')
      return res.status(200).send(challenge)
    } else {
      return res.status(403).send('Forbidden')
    }
  }
  res.sendStatus(400)
})

// POST que recibe todos los eventos
r.post('/webhook/meta', async (req, res) => {
  // Devuelve 200 rápido (Meta requiere respuesta rápida). Procesamos en background (sin promesas no esperadas)
  res.sendStatus(200)
  try {
    const body = req.body
    if (!body || !Array.isArray(body.entry)) return

    for (const entry of body.entry) {
      // cambios (leadgen, messaging, whatsapp_business)
      const changes = entry.changes || []
      for (const change of changes) {
        const value = change.value || {}

        // 1) WhatsApp Cloud messages
        // Estructura típica: value.messages = [ { from, id, text: { body }, ... } ] y value.metadata.phone_number_id
        if (Array.isArray(value.messages) && value.metadata && value.metadata.phone_number_id) {
          try {
            await processWhatsAppCloud(value, entry)
          } catch (err) {
            console.error('[webhook.meta] error procesando WhatsApp Cloud:', err)
          }
          continue
        }

        // 2) Lead Ads (formularios de Facebook / Instagram)
        // Estructura típica: change.field === 'leadgen' y value.leadgen_id (o value.leadgen_id directo)
        if (value.leadgen_id || (change.field && change.field === 'leadgen')) {
          try {
            await processFacebookLead(value, entry)
          } catch (err) {
            console.error('[webhook.meta] error procesando Facebook Lead:', err)
          }
          continue
        }

        // 3) Facebook / Instagram Messaging (p.ej. IG DMs)
        // value.messaging puede venir con sender, recipient y message
        if (Array.isArray(value.messaging) || value.messaging) {
          try {
            await processPageOrInstagramMessaging(value, entry)
          } catch (err) {
            console.error('[webhook.meta] error procesando Messaging:', err)
          }
          continue
        }

        // si no es ninguno de los anteriores, lo mostramos solo en logs
        console.log('Webhook Meta evento no procesado (no reconocido):', Object.keys(value))
      }
    }
  } catch (e) {
    console.error('Error general procesando webhook/meta:', e)
  }
})

/* -------------------- Helpers de procesamiento -------------------- */

async function processWhatsAppCloud(value, entry) {
  // value.metadata.phone_number_id  -> sirve para mapear la cuenta (si la guardaste)
  // value.messages -> array de mensajes entrantes
  const phoneNumberId = value.metadata?.phone_number_id
  // intento encontrar wa_account por PHONE_NUMBER_ID si lo guardaste en wa_accounts.config_json
  let waAccount = null
  try {
    waAccount = db.prepare(`SELECT id, provider, config_json FROM wa_accounts`).all()
      .map(r => ({ ...r, cfg: (() => { try { return JSON.parse(r.config_json || '{}') } catch { return {} } })() }))
      .find(a => a.cfg?.PHONE_NUMBER_ID == phoneNumberId || a.cfg?.PHONE_NUMBER_ID == String(phoneNumberId))
  } catch (e) { /* ignore */ }

  for (const msg of value.messages) {
    const from = msg.from // e.g. "54911xxxxxxx"
    const text = (msg.text && msg.text.body) ? msg.text.body : (msg.type === 'interactive' && msg.interactive?.type === 'button' ? (msg.interactive?.button_reply?.title || msg.interactive?.button_reply?.id) : null)
    const waAccountId = waAccount?.id || null

    // Normaliza teléfono usando tu util extractPhone (si espera raw text, lo dejamos pasar)
    const phone = extractPhone(from) || from

    // Busca o crea hilo
    let thread = db.prepare(`SELECT * FROM chat_threads WHERE phone = ?`).get(phone)
    if (!thread) {
      const insert = db.prepare(`INSERT INTO chat_threads (phone, name, last_message, last_direction, last_at, wa_account_id, created_at, updated_at) VALUES (?, ?, ?, 'in', datetime('now','localtime'), ?, datetime('now','localtime'), datetime('now','localtime'))`)
      const info = insert.run(phone, null, text || '', waAccountId)
      thread = db.prepare(`SELECT * FROM chat_threads WHERE id=?`).get(info.lastInsertRowid)
    } else {
      db.prepare(`UPDATE chat_threads SET last_message=?, last_direction='in', last_at=datetime('now','localtime'), wa_account_id=COALESCE(wa_account_id,?) WHERE id=?`).run(text || '', waAccountId, thread.id)
    }

    // Inserta mensaje
    db.prepare(`
      INSERT INTO chat_messages (thread_id, direction, text, wa_message_id, wa_status, wa_account_id, created_at)
      VALUES (?, 'in', ?, ?, 'received', ?, datetime('now','localtime'))
    `).run(thread.id, text || null, msg.id || null, waAccountId)

    // Asegura lead para el hilo (usa tu helper existente)
    try { ensureLeadForThread(thread.id, true, null) } catch (e) { console.error('[ensureLeadForThread] ', e) }
  }
}

async function processFacebookLead(value, entry) {
  // value.leadgen_id y value.page_id / entry.id
  const leadgenId = value.leadgen_id || (value.leadgen_id === undefined ? null : value.leadgen_id)
  const pageId = value.page_id || entry?.id || null

  // Intenta obtener token: 1) buscar en wa_accounts.config_json por page_id 2) fallback a env var
  let pageToken = process.env.FALLBACK_PAGE_ACCESS_TOKEN || process.env.FB_PAGE_ACCESS_TOKEN || null
  try {
    const rows = db.prepare(`SELECT id, config_json FROM wa_accounts`).all()
    for (const r of rows) {
      try {
        const cfg = JSON.parse(r.config_json || '{}')
        if (cfg?.PAGE_ID && String(cfg.PAGE_ID) === String(pageId) && cfg.PAGE_ACCESS_TOKEN) {
          pageToken = cfg.PAGE_ACCESS_TOKEN
          break
        }
      } catch (e) { }
    }
  } catch (e) { }

  let fields = null
  if (pageToken && leadgenId) {
    try {
      // Llama Graph API para obtener field_data
      const url = `https://graph.facebook.com/v16.0/${leadgenId}?access_token=${pageToken}&fields=created_time,field_data,form_id,ad_id,ad_name,form_name`
      const resp = await axios.get(url)
      fields = resp.data
    } catch (err) {
      console.error('[processFacebookLead] no se pudo obtener lead details:', err?.response?.data || err.message)
    }
  } else {
    console.warn('[processFacebookLead] page token no disponible. Se guardará información mínima.')
  }

  // Extrae teléfono/email/nombre desde field_data si existe
  let phone = null, email = null, name = null, other = {}
  try {
    const fd = fields?.field_data || value?.field_data || []
    const arrFields = Array.isArray(fd) ? fd : []
    for (const f of arrFields) {
      const key = String(f.name || '').toLowerCase()
      const val = (f.values && f.values[0]) ? f.values[0] : (f.value || null)
      if (!val) continue
      if (key.includes('phone')) phone = phone || extractPhone(String(val))
      else if (key.includes('email')) email = email || String(val)
      else if (key.includes('name')) name = name || String(val)
      else other[key] = val
    }
  } catch (e) {
    console.error('Error extrayendo field_data:', e)
  }

  // Si no hay teléfono, pero hay email, usamos email como identificador de hilo (prefijo)
  const threadKey = phone || (email ? `email:${email}` : `leadgen:${leadgenId}`)

  // Busca o crea hilo
  let thread = db.prepare(`SELECT * FROM chat_threads WHERE phone = ?`).get(threadKey)
  if (!thread) {
    const insert = db.prepare(`INSERT INTO chat_threads (phone, name, last_message, last_direction, last_at, wa_account_id, created_at, updated_at) VALUES (?, ?, ?, 'in', datetime('now','localtime'), ?, datetime('now','localtime'), datetime('now','localtime'))`)
    const preview = name ? `Lead: ${name}` : `Lead de Facebook/Instagram`
    const info = insert.run(threadKey, name || null, preview, null)
    thread = db.prepare(`SELECT * FROM chat_threads WHERE id=?`).get(info.lastInsertRowid)
  } else {
    db.prepare(`UPDATE chat_threads SET last_message=?, last_direction='in', last_at=datetime('now','localtime') WHERE id=?`).run(name ? `Lead: ${name}` : 'Lead recibido', thread.id)
  }

  // Inserta mensaje resumen del lead
  const body = email ? `Lead ADS: ${name || ''} · ${email}${phone ? ' · ' + phone : ''}` : `Lead ADS: ${name || ''}${phone ? ' · ' + phone : ''}`
  db.prepare(`INSERT INTO chat_messages (thread_id, direction, text, wa_status, created_at) VALUES (?, 'in', ?, 'received', datetime('now','localtime'))`).run(thread.id, body)

  // Crea/asegura lead con tu helper
  try {
    const leadId = ensureLeadForThread(thread.id, true, null);
    // actualiza fields adicionales en leads si quieres
    if (leadId) {
      db.prepare(`UPDATE leads SET phone = COALESCE(?, phone), email = COALESCE(?, email), name = COALESCE(?, name), updated_at=datetime('now','localtime') WHERE id=?`)
        .run(phone, email, name, leadId)
    }
  } catch (e) { console.error('[ensureLeadForThread leadgen] ', e) }
}

async function processPageOrInstagramMessaging(value, entry) {
  // value.messaging es un array de eventos con sender.id y message.text
  const msgs = Array.isArray(value.messaging) ? value.messaging : [value.messaging]
  for (const ev of msgs) {
    // sender puede ser { id: 'IG_USER_ID' } o usuario de FB
    const sender = ev.sender || ev.from || {}
    const senderId = sender.id || sender.user_id || null
    // message puede estar anidado
    const message = ev.message || ev.messages || ev
    const text = (message && (message.text || (message.message && message.message.text))) ? (message.text || message.message.text) : null

    // Usamos un key para hilo: ig:{senderId}
    const threadKey = senderId ? `ig:${senderId}` : `ig:unknown`

    let thread = db.prepare(`SELECT * FROM chat_threads WHERE phone = ?`).get(threadKey)
    if (!thread) {
      const insert = db.prepare(`INSERT INTO chat_threads (phone, name, last_message, last_direction, last_at, created_at, updated_at) VALUES (?, ?, ?, 'in', datetime('now','localtime'), datetime('now','localtime'), datetime('now','localtime'))`)
      const info = insert.run(threadKey, null, text || 'Mensaje IG')
      thread = db.prepare(`SELECT * FROM chat_threads WHERE id=?`).get(info.lastInsertRowid)
    } else {
      db.prepare(`UPDATE chat_threads SET last_message=?, last_direction='in', last_at=datetime('now','localtime') WHERE id=?`).run(text || 'Mensaje IG', thread.id)
    }

    db.prepare(`INSERT INTO chat_messages (thread_id, direction, text, wa_status, created_at) VALUES (?, 'in', ?, 'received', datetime('now','localtime'))`)
      .run(thread.id, text || null)

    try { ensureLeadForThread(thread.id, true, null) } catch (e) { console.error('[ensureLeadForThread IG]', e) }
  }
}

// POST /chat/threads/new
r.post("/chat/threads/new", authMiddleware, (req, res) => {
  const { wa_account_id, phone, name } = req.body;
  if (!wa_account_id || !phone) {
    return res.status(400).json({ error: "wa_account_id y phone son obligatorios" });
  }

  // Buscar si ya existe
  let thread = db.prepare(`
    SELECT * FROM chat_threads 
    WHERE phone=? AND wa_account_id=? 
    LIMIT 1
  `).get(phone, wa_account_id);

  if (!thread) {
    const r = db.prepare(`
      INSERT INTO chat_threads (wa_account_id, phone, name, created_at)
      VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    `).run(wa_account_id, phone, name || null);

    thread = db.prepare("SELECT * FROM chat_threads WHERE id=?")
      .get(r.lastInsertRowid);
  }

  res.json({ ok: true, thread });
});


export default r
