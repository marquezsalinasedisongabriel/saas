// src/bootstrap/db.js
import bcrypt from "bcryptjs";
import { db, migrate } from "../db/index.js";
import { env } from "../config/env.js";
import { logger } from "../logger.js";

export async function initDb() {
  // 1) Migraciones (todas las tablas, incluyendo channels)
  try {
    logger.info("1[DB] Running migrations...");
    migrate();
    logger.info("2[DB] Migrations OK");
  } catch (e) {
    logger.error({ err: e }, "[DB] Migration error");
    throw e; // no arranca el server si falla
  }

  // 2) Seed mínimo (admin, cuenta WA demo, thread demo)
  try {
    const ADMIN_EMAIL =
      env.ADMIN_EMAIL || process.env.ADMIN_EMAIL || "admin@demo.com";
    const ADMIN_PASSWORD =
      env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD || "admin123";

    const admin = db
      .prepare("SELECT id FROM users WHERE email=?")
      .get(ADMIN_EMAIL);

    if (!admin) {
      const hash = bcrypt.hashSync(ADMIN_PASSWORD, 10);
      db.prepare(
        "INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)"
      ).run("Admin", ADMIN_EMAIL, hash, "admin");
      logger.info({ email: ADMIN_EMAIL }, "[SEED] Admin created");
    } else {
      logger.debug({ email: ADMIN_EMAIL }, "[SEED] Admin exists");
    }

    const acc = db.prepare("SELECT id FROM wa_accounts LIMIT 1").get();
    let accId = acc?.id;

    if (!accId) {
      const info = db
        .prepare(
          `
          INSERT INTO wa_accounts (label, phone, provider, status, active)
          VALUES (?,?,?,?,1)
        `
        )
        .run("Demo (Baileys)", "0000000000", "baileys", "new");
      accId = info.lastInsertRowid;
      logger.info({ accId }, "[SEED] WA demo created");
    }

    const th = db.prepare("SELECT id FROM chat_threads LIMIT 1").get();
    if (!th) {
      const now = new Date().toISOString().slice(0, 19).replace("T", " ");
      const thread = db
        .prepare(
          `
          INSERT INTO chat_threads
          (wa_account_id, phone, name, last_message, last_direction, last_at,
           unread_count, created_at, updated_at)
          VALUES (?,?,?,?,?,?,?,?,?)
        `
        )
        .run(
          accId,
          "593999999999",
          "Cliente Demo",
          "¡Hola!",
          "in",
          now,
          1,
          now,
          now
        );
      const threadId = thread.lastInsertRowid;
      db.prepare(
        `
          INSERT INTO chat_messages
          (thread_id, user_id, direction, text, wa_status, created_at)
          VALUES (?,?,?,?,?, datetime('now','localtime'))
        `
      ).run(threadId, null, "in", "¡Hola! Este es un mensaje de prueba.", null);
      logger.info({ threadId }, "[SEED] Thread demo created");
    }
  } catch (e) {
    logger.error({ err: e }, "[SEED] Error");
    // no tiramos el server por seed, solo log
  }
}
