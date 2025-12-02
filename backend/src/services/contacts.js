// src/services/contacts.js
import { db } from "../db/index.js";
import { extractPhone } from "../utils/phone.js";
import crypto from "crypto";

export function upsertContactByPhone({ phone, name, email, notes } = {}) {
  
  // 1) Intenta normalizar
  const normalizedTry = extractPhone(String(phone || ""));
  // 2) Si no se pudo, genera un respaldo único (evita romper flujo y UNIQUE)
  const normalized =
    normalizedTry && String(normalizedTry).trim()
      ? String(normalizedTry).trim()
      : (() => {
          const digits = String(phone || "").replace(/\D/g, "");
          if (digits) return digits;
          // respaldo único y estable por contenido+tiempo (evita colisiones)
          const hash = crypto
            .createHash("sha1")
            .update(String(phone || "") + ":" + Date.now())
            .digest("hex")
            .slice(0, 10);
          return `unknown:${hash}`;
        })();
  const found = db
    .prepare(`SELECT * FROM contacts WHERE phone=?`)
    .get(normalized);
  const now = db.prepare(`SELECT datetime('now','localtime') as now`).get().now;

  if (!found) {
    const info = db
      .prepare(
        `
      INSERT INTO contacts (phone, name, email, notes, last_seen, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `
      )
      .run(normalized, name ?? null, email ?? null, notes ?? null, now, now);
    return db
      .prepare(`SELECT * FROM contacts WHERE id=?`)
      .get(info.lastInsertRowid);
  }

  // merge “no destructivo”: solo actualiza si llega un dato nuevo
  const newName = name && name.trim() ? name.trim() : found.name;
  const newEmail = email && email.trim() ? email.trim() : found.email;
  const newNotes =
    notes && notes.trim()
      ? found.notes
        ? `${found.notes}\n${notes}`
        : notes
      : found.notes;

  db.prepare(
    `
    UPDATE contacts
    SET name=?, email=?, notes=?, last_seen=?, updated_at=?
    WHERE id=?
  `
  ).run(
    newName ?? null,
    newEmail ?? null,
    newNotes ?? null,
    now,
    now,
    found.id
  );

  return db.prepare(`SELECT * FROM contacts WHERE id=?`).get(found.id);
}
