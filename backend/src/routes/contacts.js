import express from "express";
import { db } from "../db/index.js";

import { findOrCreateContactByPhone } from "../services/contactos.js";
import {
  getOrCreateThreadByPhone,
  appendOutboundMessage
} from "../services/chatThreads.js";

import {
  ensureLeadForOutboundSend,
  syncThreadStatusFromLead
} from "../services/leads.js";

import { getSock } from "../wa/baileys.js";

const router = express.Router();

// Crear contacto manualmente
router.post("/contacts", (req, res) => {
  try {
    const { phone, name } = req.body;

    if (!phone) {
      return res.status(400).json({ error: "phone requerido" });
    }

    const contact = findOrCreateContactByPhone(phone, name || null);

    return res.json({ ok: true, contact });
  } catch (err) {
    console.error("Error creando contacto:", err);
    return res.status(500).json({ error: "error interno" });
  }
});

router.post("/contacts/:phone/thread", (req, res) => {
  try {
    const phone = req.params.phone;
    const { name, created_by } = req.body;

    // asegura contacto
    const contact = findOrCreateContactByPhone(phone, name || null);

    // crea thread
    const thread = getOrCreateThreadByPhone(phone, name || null, created_by || null);

    // vincular contacto
    db.prepare(`UPDATE chat_threads SET contact_id=? WHERE id=?`)
      .run(contact.id, thread.id);

    return res.json({ ok: true, thread });
  } catch (err) {
    console.error("Error creando thread:", err);
    return res.status(500).json({ error: "error interno" });
  }
});

router.post("/contacts/:phone/send", async (req, res) => {
  try {
    const phone = req.params.phone;
    const { text, wa_account_id, user_id } = req.body;

    if (!text) return res.status(400).json({ error: "texto requerido" });

    // 1. Asegurar contacto
    const contact = findOrCreateContactByPhone(phone);

    // 2. Asegurar thread
    const thread = getOrCreateThreadByPhone(phone, contact.name, user_id);

    // 3. Asegurar lead
    const lead = ensureLeadForOutboundSend(thread.id, user_id);
    if (lead?.id) {
      syncThreadStatusFromLead(lead.id);
      db.prepare(`UPDATE leads SET contact_id=? WHERE id=?`)
        .run(contact.id, lead.id);
    }

    // 4. Registrar outbound internamente
    appendOutboundMessage(thread.id, user_id, text, null);

    // 5. Enviar por WhatsApp
    const sock = getSock(wa_account_id);
    let messageId = null;

    if (sock) {
      const jid = phone + "@s.whatsapp.net";
      const sent = await sock.sendMessage(jid, { text });
      messageId = sent?.key?.id || null;

      // actualizar waMessageId si lo devolvió WA
      if (messageId) {
        db.prepare(`
          UPDATE chat_messages
          SET wa_message_id=?, wa_status='sent'
          WHERE thread_id=? AND text=? AND direction='out'
          ORDER BY id DESC LIMIT 1
        `).run(messageId, thread.id, text);
      }
    }

    return res.json({
      ok: true,
      contact,
      thread,
      lead,
      waMessageId: messageId
    });

  } catch (err) {
    console.error("Error enviando mensaje:", err);
    return res.status(500).json({ error: "error interno" });
  }
});

router.get("/contacts/:phone/full", (req, res) => {
  try {
    const phone = req.params.phone;

    // 1) CONTACTO
    const contact = db.prepare(`
      SELECT *
      FROM contacts
      WHERE phone = ?
    `).get(phone);

    if (!contact) {
      return res.json({
        ok: true,
        contact: null,
        threads: [],
        leads: []
      });
    }

    // 2) THREADS del contacto
    const threads = db.prepare(`
      SELECT *
      FROM chat_threads
      WHERE contact_id = ?
      ORDER BY updated_at DESC
    `).all(contact.id);

    // 3) LEADS asociados
    const leads = db.prepare(`
      SELECT *
      FROM leads
      WHERE contact_id = ?
      ORDER BY opened_at DESC
    `).all(contact.id);

    // 4) Mensajes por cada thread (últimos 50 mensajes)
    const threadsWithMessages = threads.map(th => {
      const messages = db.prepare(`
        SELECT *
        FROM chat_messages
        WHERE thread_id = ?
        ORDER BY id DESC
        LIMIT 50
      `).all(th.id);

      return { ...th, messages };
    });

    return res.json({
      ok: true,
      contact,
      threads: threadsWithMessages,
      leads
    });

  } catch (err) {
    console.error("Error en /contacts/:phone/full:", err);
    return res.status(500).json({ error: "error interno" });
  }
});


export default router;