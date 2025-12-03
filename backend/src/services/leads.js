// src/services/leads.js
import { db } from "../db/index.js";
import { upsertContactByPhone } from "./contacts.js";

const ACTIVE = new Set(["open", "working"]);
const TERMINAL = new Set(["won", "lost", "closed"]);

function normStatus(s) {
  const t = String(s || "")
    .trim()
    .toLowerCase();
  // sinónimos/español
  const map = {
    abierto: "open",
    "en proceso": "working",
    proceso: "working",
    trabajando: "working",
    ganado: "won",
    win: "won",
    perdido: "lost",
    perdida: "lost",
    cerrada: "closed",
    cerrado: "closed",
  };
  const m = map[t] || t;
  if (ACTIVE.has(m) || TERMINAL.has(m)) return m;
  // fallback seguro
  return "open";
}

/** Sincroniza estado del hilo con el del lead */
export function syncThreadStatusFromLead(leadId) {
  const lead = db
    .prepare(`SELECT id, wa_account_id, phone, status FROM leads WHERE id=?`)
    .get(leadId);
  if (!lead) return null;
  const nst = normStatus(lead.status);

  // adopta hilos huérfanos del mismo phone
  db.prepare(
    `
    UPDATE chat_threads
    SET wa_account_id = COALESCE(wa_account_id, ?)
    WHERE phone = ? AND wa_account_id IS NULL
  `
  ).run(lead.wa_account_id, lead.phone);

  const th = db
    .prepare(
      `
    SELECT id FROM chat_threads
    WHERE phone=? AND wa_account_id=?
    ORDER BY COALESCE(last_at, updated_at, created_at) DESC
    LIMIT 1
  `
    )
    .get(lead.phone, lead.wa_account_id);

  if (th?.id) {
    db.prepare(
      `
      UPDATE chat_threads
      SET lead_id=?, status=?, updated_at=datetime('now','localtime')
      WHERE id=?
    `
    ).run(lead.id, nst, th.id);
    return { thread_id: th.id, lead: { ...lead, status: nst } };
  }
  return { thread_id: null, lead: { ...lead, status: nst } };
}

/** Asegura lead para el hilo (reutiliza activo o crea nuevo) */
export function ensureLeadForThread(threadId, { ownerUserId } = {}) {
  const th = db.prepare(`SELECT * FROM chat_threads WHERE id=?`).get(threadId);
  if (!th) throw new Error("thread no existe");
  if (!th.wa_account_id) throw new Error("thread sin wa_account_id");

  // 0) Asegura contacto
  const contact = upsertContactByPhone({ phone: th.phone, name: th.name });
  if (!th.contact_id || th.contact_id !== contact.id) {
    db.prepare(
      `
      UPDATE chat_threads
      SET contact_id=?, updated_at=datetime('now','localtime')
      WHERE id=?
    `
    ).run(contact.id, th.id);
  }

  // 1) busca lead activo
  let lead = db
    .prepare(
      `
    SELECT * FROM leads
    WHERE wa_account_id=? AND phone=? AND LOWER(TRIM(status)) IN ('open','working')
    ORDER BY opened_at DESC
    LIMIT 1
  `
    )
    .get(th.wa_account_id, th.phone);

  // 2) si no hay, crea
  if (!lead) {
    const info = db
      .prepare(
        `
      INSERT INTO leads (wa_account_id, phone, name, owner_user_id, status, opened_at, notes, contact_id)
      VALUES (?, ?, ?, ?, 'open', datetime('now','localtime'), NULL, ?)
    `
      )
      .run(
        th.wa_account_id,
        th.phone,
        th.name ?? null,
        ownerUserId ?? th.assigned_to ?? null,
        contact.id
      );
    lead = db
      .prepare(`SELECT * FROM leads WHERE id=?`)
      .get(info.lastInsertRowid);
  } else if (!lead.contact_id) {
    db.prepare(`UPDATE leads SET contact_id=? WHERE id=?`).run(
      contact.id,
      lead.id
    );
  }

  // 3) si el lead está “open” y el hilo recibió o envió, sube a working
  if (String(lead.status).toLowerCase().trim() === "open") {
    db.prepare(
      `
      UPDATE leads
      SET status='working', owner_user_id=COALESCE(?, owner_user_id)
      WHERE id=?
    `
    ).run(ownerUserId ?? th.assigned_to ?? null, lead.id);
    lead = db.prepare(`SELECT * FROM leads WHERE id=?`).get(lead.id);
  }

  // 4) vincula hilo -> lead
  db.prepare(
    `
    UPDATE chat_threads
    SET lead_id=?, status='working', updated_at=datetime('now','localtime')
    WHERE id=?
  `
  ).run(lead.id, th.id);

  return lead;
}
/**
 * ⬅️ Se llama en inbound:
 * - Si hay ACTIVO (open/working) => reutiliza.
 * - Si el último es TERMINAL (won/lost/closed) o no hay => crea nuevo.
 */
export function ensureLeadOnInboundMessage(threadId, ownerUserId = null) {
  const th = db
    .prepare(
      `
    SELECT id, phone, name, wa_account_id, assigned_to
    FROM chat_threads WHERE id=?
  `
    )
    .get(threadId);
  if (!th) throw new Error("thread no existe");
  if (!th.wa_account_id) throw new Error("thread sin wa_account_id");

  // ⬇️ justo después de validar thread y wa_account_id
  // 0) Asegura contacto y enlaza al hilo
  const contact_in = upsertContactByPhone({ phone: th.phone, name: th.name });
  if (!th.contact_id || th.contact_id !== contact_in.id) {
    db.prepare(
      `
    UPDATE chat_threads
    SET contact_id=?, updated_at=datetime('now','localtime')
    WHERE id=?
  `
    ).run(contact_in.id, th.id);
  }

  // 1) activo robusto
  let lead = db
    .prepare(
      `
    SELECT * FROM leads
    WHERE wa_account_id=? AND phone=? AND LOWER(TRIM(status)) IN ('open','working')
    ORDER BY opened_at DESC
    LIMIT 1
  `
    )
    .get(th.wa_account_id, th.phone);

  // 2) si no hay activo, mira el último y decide
  if (!lead) {
    const last = db
      .prepare(
        `
      SELECT * FROM leads
      WHERE wa_account_id=? AND phone=?
      ORDER BY COALESCE(closed_at, opened_at) DESC
      LIMIT 1
    `
      )
      .get(th.wa_account_id, th.phone);

    if (!last || TERMINAL.has(normStatus(last.status))) {
      const ins = db
        .prepare(
          `
        INSERT INTO leads (wa_account_id, phone, name, owner_user_id, status, opened_at, notes, contact_id)
        VALUES (?,?,?,?, 'open', datetime('now','localtime'), ?, ?)
      `
        )
        .run(
          th.wa_account_id,
          th.phone,
          th.name || null,
          ownerUserId ?? th.assigned_to ?? null,
          "Auto: nuevo lead por mensaje entrante",
          contact_in.id
        );
      lead = db
        .prepare(`SELECT * FROM leads WHERE id=?`)
        .get(ins.lastInsertRowid);
    } else {
      lead = last; // no terminal → reutiliza
      if (lead && !lead.contact_id) {
        db.prepare(`UPDATE leads SET contact_id=? WHERE id=?`).run(
          contact_in.id,
          lead.id
        );
      }
    }
  }

  const nst = normStatus(lead.status);
  db.prepare(
    `
    UPDATE chat_threads
    SET lead_id=?, status=?, updated_at=datetime('now','localtime')
    WHERE id=?
  `
  ).run(lead.id, nst, th.id);

  return { ...lead, status: nst };
}

// Crea o reutiliza (open/working) para ENVÍOS salientes.
// Si el último lead es terminal (won/lost/closed) crea uno nuevo
// y lo promueve a 'working' asignando el owner si aplica.
export function ensureLeadForOutboundSend(threadId, ownerUserId = null) {
  const th = db
    .prepare(
      `
    SELECT id, phone, name, wa_account_id, assigned_to
    FROM chat_threads WHERE id=?
  `
    )
    .get(threadId);
  if (!th) throw new Error("thread no existe");
  if (!th.wa_account_id) throw new Error("thread sin wa_account_id");

  // ⬇️ justo después de validar thread y wa_account_id
  // 0) Asegura contacto y enlaza al hilo
  const contact_out = upsertContactByPhone({ phone: th.phone, name: th.name });
  if (!th.contact_id || th.contact_id !== contact_out.id) {
    db.prepare(
      `
    UPDATE chat_threads
    SET contact_id=?, updated_at=datetime('now','localtime')
    WHERE id=?
  `
    ).run(contact_out.id, th.id);
  }

  // 1) ¿hay activo (open/working)?
  let lead = db
    .prepare(
      `
    SELECT * FROM leads
    WHERE wa_account_id=? AND phone=? AND LOWER(TRIM(status)) IN ('open','working')
    ORDER BY opened_at DESC
    LIMIT 1
  `
    )
    .get(th.wa_account_id, th.phone);

  // 2) si no hay, mira el último; si es terminal => crea nuevo
  if (!lead) {
    const last = db
      .prepare(
        `
      SELECT * FROM leads
      WHERE wa_account_id=? AND phone=?
      ORDER BY COALESCE(closed_at, opened_at) DESC
      LIMIT 1
    `
      )
      .get(th.wa_account_id, th.phone);

    const norm = (s) =>
      String(s || "")
        .trim()
        .toLowerCase();
    const terminal = new Set(["won", "lost", "closed"]);

    if (!last || terminal.has(norm(last.status))) {
      const ins = db
        .prepare(
          `
        INSERT INTO leads (wa_account_id, phone, name, owner_user_id, status, opened_at, notes, contact_id)
        VALUES (?,?,?,?, 'open', datetime('now','localtime'), 'Auto: lead por mensaje saliente', ?)
      `
        )
        .run(
          th.wa_account_id,
          th.phone,
          th.name || null,
          ownerUserId ?? th.assigned_to ?? null,
          contact_out.id
        );
      lead = db
        .prepare(`SELECT * FROM leads WHERE id=?`)
        .get(ins.lastInsertRowid);
    } else {
      db.prepare(`UPDATE leads SET contact_id=? WHERE id=?`).run(
        contact_out.id,
        lead.id
      );
    }
  }

  // 3) Promueve a 'working' si estaba 'open'
  if (
    String(lead.status || "")
      .trim()
      .toLowerCase() === "open"
  ) {
    db.prepare(
      `
      UPDATE leads
      SET status='working', owner_user_id=COALESCE(?, owner_user_id)
      WHERE id=?
    `
    ).run(ownerUserId ?? th.assigned_to ?? null, lead.id);
    lead = db.prepare(`SELECT * FROM leads WHERE id=?`).get(lead.id);
  }

  // 4) enlaza el hilo
  db.prepare(
    `
    UPDATE chat_threads
    SET lead_id=?, status='working', updated_at=datetime('now','localtime')
    WHERE id=?
  `
  ).run(lead.id, th.id);

  return lead;
}
