import { db } from "../db/index.js";

export function findOrCreateContactByPhone(phone, name = null) {
  const row = db.prepare(`SELECT * FROM contacts WHERE phone = ?`).get(phone);

  if (row) {
    // actualizar solo si name es válido, no vacío y no viene de m.pushName incorrecto
    if (name && name.trim() !== "" && (!row.name || row.name.trim() === "")) {
      db.prepare(`
        UPDATE contacts SET name=?, updated_at=CURRENT_TIMESTAMP WHERE id=?
      `).run(name, row.id);
      row.name = name;
    }
    return row;
  }

  const res = db.prepare(`
    INSERT INTO contacts (phone, name, created_at, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  `).run(phone, name);

  return { id: res.lastInsertRowid, phone, name: name || null };
}


