// src/db/index.js
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.join(__dirname, "../../whatsapp.db");

// Init DB
export const db = new Database(dbPath);
db.pragma("journal_mode = WAL");

// Baileys auth dir
export const authDir = path.join(path.dirname(dbPath), "auth_info_baileys");
if (!fs.existsSync(authDir)) {
  fs.mkdirSync(authDir, { recursive: true });
}

// Helpers columnas
const tableCols = (t) =>
  db
    .prepare(`PRAGMA table_info(${t})`)
    .all()
    .map((c) => c.name);

// addCol helper crudo (no log)
const addCol = (t, name, ddl) => {
  const cols = tableCols(t);
  if (!cols.includes(name)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${ddl}`);
};

export function migrate() {
  const debugSQL = (process.env.DEBUG_SQL || "").toLowerCase() === "true";

  const log = (...args) => console.log("[DB:MIG]", ...args);
  const warn = (...args) => console.warn("[DB:MIG]", ...args);
  const err = (...args) => console.error("[DB:MIG]", ...args);

  const execBlock = (tag, sql) => {
    log(`→ ${tag}: start`);
    const stmts = sql
      .split(/;\s*(?:\r?\n|$)/g)
      .map((s) => s.trim())
      .filter(Boolean);

    for (let i = 0; i < stmts.length; i++) {
      const stmt = stmts[i] + ";";
      if (debugSQL) log(`   • ${tag} [${i + 1}/${stmts.length}]`, stmt);
      try {
        db.exec(stmt);
      } catch (e) {
        err(`✗ ${tag} FAILED at statement #${i + 1}`);
        err(`   SQL: ${stmt}`);
        err(`   Error: ${e?.message}`);
        throw e;
      }
    }
    log(`✓ ${tag}: ok (${stmts.length} stmts)`);
  };

  const execRaw = (tag, sql) => {
    log(`→ ${tag}: raw start`);
    try {
      if (debugSQL) log(`   • ${tag} RAW`, sql);
      db.exec(sql);
      log(`✓ ${tag}: raw ok`);
    } catch (e) {
      err(`✗ ${tag} RAW FAILED`);
      err(`   Error: ${e?.message}`);
      throw e;
    }
  };

  const runStmt = (tag, sql, params = []) => {
    try {
      if (debugSQL) log(`   • ${tag} RUN`, sql, params);
      return db.prepare(sql).run(...params);
    } catch (e) {
      err(`✗ ${tag} RUN failed`);
      err(`   SQL: ${sql}`);
      err(`   Params: ${JSON.stringify(params)}`);
      err(`   Error: ${e?.message}`);
      throw e;
    }
  };

  const addColLogged = (table, name, ddl) => {
    try {
      const cols = tableCols(table);
      if (!cols.includes(name)) {
        log(`→ addCol ${table}.${name}`);
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
        log(`✓ addCol ${table}.${name} ok`);
      } else if (debugSQL) {
        log(`• addCol ${table}.${name} (exists)`);
      }
    } catch (e) {
      err(`✗ addCol ${table}.${name} failed`);
      err(`   DDL: ALTER TABLE ${table} ADD COLUMN ${ddl}`);
      err(`   Error: ${e?.message}`);
      throw e;
    }
  };

  log("PRAGMA foreign_keys = ON");
  db.exec(`PRAGMA foreign_keys = ON;`);

  try {
    // ========= START MIGRATION TRANSACTION =========
    const tx = db.transaction(() => {
      // ========== 1) Tablas base (definiciones mejoradas) ==========
      // He incluido columnas que antes intentabas añadir con ALTER para evitar
      // que el mismo change se ejecute en crudo después.
      execBlock(
        "base-tables",
        `
        CREATE TABLE IF NOT EXISTS contacts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          phone TEXT NOT NULL UNIQUE,
          name TEXT,
          email TEXT,
          notes TEXT,
          tags TEXT,
          last_seen DATETIME,
          created_at DATETIME DEFAULT (datetime('now','localtime')),
          updated_at DATETIME,
          avatar_path TEXT
        );

        CREATE TABLE IF NOT EXISTS  email_batches (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id BIGINT UNSIGNED NULL,
          template_id BIGINT UNSIGNED NULL,
          subject TEXT NOT NULL,
          body LONGTEXT NOT NULL,
          total INT DEFAULT 0,
          sent INT DEFAULT 0,
          pending INT DEFAULT 0,
          failed INT DEFAULT 0,
          status DEFAULT 'pending',
          created_at TIMESTAMP NULL DEFAULT NULL,
          updated_at TIMESTAMP NULL DEFAULT NULL,
          finished_at TIMESTAMP NULL DEFAULT NULL
        );
        CREATE TABLE IF NOT EXISTS  email_jobs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          batch_id BIGINT UNSIGNED NOT NULL,
          email_to VARCHAR(190) NOT NULL,
          payload_json JSON NULL,
          status DEFAULT 'pending',
          error_msg TEXT NULL,
          sent_at TIMESTAMP NULL DEFAULT NULL,
          created_at TIMESTAMP NULL DEFAULT NULL,
          updated_at TIMESTAMP NULL DEFAULT NULL,         
          CONSTRAINT fk_batch FOREIGN KEY (batch_id) REFERENCES email_batches(id)
            ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS mail_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          smtp_host TEXT NOT NULL,
          smtp_port INTEGER NOT NULL,
          smtp_user TEXT NOT NULL,
          smtp_pass TEXT NOT NULL,
          from_email TEXT NOT NULL,
          secure INTEGER NOT NULL DEFAULT 0,
          updated_at DATETIME DEFAULT (datetime('now','localtime'))
        );

        CREATE TABLE IF NOT EXISTS templates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          content TEXT,
          whatsapp_templates TEXT,
          content_email TEXT,
          email_subject TEXT,
          is_whatsapp INTEGER DEFAULT 1,
          is_email INTEGER DEFAULT 0,
          is_whatsapp_business INTEGER DEFAULT 0,
          status TEXT DEFAULT 'draft', -- draft | pending_approval | approved | rejected
          approved_by INTEGER,
          approved_at DATETIME,
          created_at DATETIME DEFAULT (datetime('now','localtime')),
          updated_at DATETIME
        );

        CREATE TABLE IF NOT EXISTS jobs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          phone TEXT,
          data_json TEXT,
          provider_account_id INTEGER,
          channel_connection_id INTEGER,
          batch_id INTEGER,
          attempt_count INTEGER DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'pending',
          error_msg TEXT,
          sent_at DATETIME,
          wa_status TEXT,
          delivered_at DATETIME,
          read_at DATETIME,
          message_id TEXT,
          wa_account_id INTEGER,
          sent_by INTEGER,
          email TEXT,
          email_status TEXT,
          email_error_msg TEXT,
          email_sent_at DATETIME,
          email_message_id TEXT,
          created_at DATETIME DEFAULT (datetime('now','localtime'))
        );

        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'operativo',
          created_at DATETIME DEFAULT (datetime('now','localtime'))
        );

        CREATE TABLE IF NOT EXISTS batches (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          name TEXT,
          template TEXT NOT NULL,
          template_id INTEGER,
          source_file TEXT,
          total INTEGER DEFAULT 0,
          sent INTEGER DEFAULT 0,
          failed INTEGER DEFAULT 0,
          status TEXT DEFAULT 'pending',
          per_delay_sec INTEGER DEFAULT 60,
          wa_account_id INTEGER,
          created_at DATETIME DEFAULT (datetime('now','localtime'))
        );

        CREATE TABLE IF NOT EXISTS messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          batch_id INTEGER,
          user_id INTEGER,
          to_number TEXT,
          payload_json TEXT,
          body_rendered TEXT,
          status TEXT DEFAULT 'queued',
          error TEXT,
          created_at DATETIME DEFAULT (datetime('now','localtime')),
          sent_at DATETIME
        );

        CREATE TABLE IF NOT EXISTS chat_threads (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          phone TEXT NOT NULL,
          name TEXT,
          last_message TEXT,
          last_direction TEXT,
          last_at DATETIME,
          unread_count INTEGER DEFAULT 0,
          assigned_to INTEGER,
          customer_type TEXT,
          budget TEXT,
          status TEXT,
          notes TEXT,
          created_by INTEGER,
          updated_at DATETIME,
          created_at DATETIME DEFAULT (datetime('now','localtime')),
          bot_enabled INTEGER DEFAULT 0,
          bot_mode TEXT DEFAULT 'faq',
          wa_account_id INTEGER,
          origin_wa_account_id INTEGER,
          contact_id INTEGER,
          lead_id INTEGER
        );

        CREATE TABLE IF NOT EXISTS chat_messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          thread_id INTEGER NOT NULL,
          user_id INTEGER,
          direction TEXT NOT NULL,
          text TEXT,
          wa_message_id TEXT,
          wa_status TEXT,
          wa_account_id INTEGER,
          from_bot INTEGER DEFAULT 0,
          media_kind TEXT,
          media_path TEXT,
          media_mime TEXT,
          media_size INTEGER,
          duration_ms INTEGER,
          created_at DATETIME DEFAULT (datetime('now','localtime'))
        );

        CREATE TABLE IF NOT EXISTS wa_accounts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          label TEXT NOT NULL,
          phone TEXT NOT NULL UNIQUE,
          provider TEXT NOT NULL DEFAULT 'baileys',
          config_json TEXT,
          status TEXT DEFAULT 'inactive',
          rate_limit_per_min INTEGER DEFAULT 20,
          active INTEGER DEFAULT 0,
          created_at DATETIME DEFAULT (datetime('now','localtime'))
        );

        CREATE TABLE IF NOT EXISTS wa_account_users (
          wa_account_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          role TEXT DEFAULT 'agent',
          PRIMARY KEY (wa_account_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS departments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE
        );

        CREATE TABLE IF NOT EXISTS wa_account_departments (
          wa_account_id INTEGER NOT NULL,
          department_id INTEGER NOT NULL,
          PRIMARY KEY (wa_account_id, department_id)
        );

        CREATE TABLE IF NOT EXISTS leads (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          wa_account_id INTEGER NOT NULL,
          phone TEXT NOT NULL,
          name TEXT,
          owner_user_id INTEGER,
          status TEXT DEFAULT 'open',
          opened_at DATETIME DEFAULT (datetime('now','localtime')),
          closed_at DATETIME,
          outcome TEXT,
          notes TEXT,
          contact_id INTEGER
        );

        CREATE TABLE IF NOT EXISTS job_batches (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          wa_account_id INTEGER NOT NULL,
          user_id INTEGER,
          template TEXT,
          params_json TEXT,
          status TEXT DEFAULT 'pending',
          total INT DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          started_at DATETIME,
          finished_at DATETIME,
          started_by INTEGER,
          template_id INTEGER
        );

        CREATE TABLE IF NOT EXISTS meta_apps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_by_user_id INTEGER NOT NULL,   -- usuario interno que creó la app
  app_id TEXT NOT NULL,
  app_secret TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  name TEXT,
  is_global INTEGER DEFAULT 0,           -- 1 = todos pueden usarla
  created_at TEXT DEFAULT (datetime('now','localtime'))
);


        -- guarda cada conexión OAuth con Meta/Facebook
CREATE TABLE IF NOT EXISTS meta_connections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id INTEGER NOT NULL,                -- referencia a meta_apps.id
  meta_user_id TEXT NOT NULL,
  access_token TEXT NOT NULL,
  connected_by_user_id INTEGER NOT NULL,  -- usuario interno que hizo el login
  connected_at TEXT DEFAULT (datetime('now','localtime'))
);

-- páginas conectadas por cada token/usuario meta
CREATE TABLE IF NOT EXISTS meta_pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meta_connection_id INTEGER NOT NULL,
  page_id TEXT NOT NULL UNIQUE,
  page_name TEXT,
  access_token TEXT,
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);

-- permisos: qué usuario interno puede manejar cada página
CREATE TABLE IF NOT EXISTS meta_page_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  role TEXT DEFAULT 'manager',
  created_at TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE(page_id, user_id)
);

-- leads recibidos de Facebook Lead Ads
CREATE TABLE IF NOT EXISTS meta_leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id TEXT,
  leadgen_id TEXT,
  name TEXT,
  phone TEXT,
  email TEXT,
  raw_payload TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

      `
      );

      // ========== 2) Locations/Resources/Services ==========
      execBlock(
        "locations-resources",
        `
        CREATE TABLE IF NOT EXISTS locations (
          id                INTEGER PRIMARY KEY AUTOINCREMENT,
          tenant_id         INTEGER,
          code              TEXT UNIQUE,
          name              TEXT NOT NULL,
          address           TEXT,
          timezone          TEXT DEFAULT 'America/Guayaquil',
          geo_json          TEXT,
          is_active         INTEGER NOT NULL DEFAULT 1,
          created_at        DATETIME NOT NULL DEFAULT (datetime('now','localtime'))
        );

        CREATE TABLE IF NOT EXISTS resources (
          id                INTEGER PRIMARY KEY AUTOINCREMENT,
          tenant_id         INTEGER,
          location_id       INTEGER,
          resource_type     TEXT NOT NULL,
          name              TEXT NOT NULL,
          user_id           INTEGER,
          capacity          INTEGER,
          meta_json         TEXT,
          is_active         INTEGER NOT NULL DEFAULT 1,
          created_at        DATETIME NOT NULL DEFAULT (datetime('now','localtime')),
          FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_resources_location ON resources(location_id);
        CREATE INDEX IF NOT EXISTS idx_resources_user ON resources(user_id);

        CREATE TABLE IF NOT EXISTS service_categories (
          id                INTEGER PRIMARY KEY AUTOINCREMENT,
          tenant_id         INTEGER,
          code              TEXT,
          name              TEXT NOT NULL,
          UNIQUE(tenant_id, code)
        );

        CREATE TABLE IF NOT EXISTS services (
          id                    INTEGER PRIMARY KEY AUTOINCREMENT,
          tenant_id             INTEGER,
          category_id           INTEGER,
          code                  TEXT,
          name                  TEXT NOT NULL,
          default_duration_min  INTEGER NOT NULL DEFAULT 30,
          base_price            REAL DEFAULT 0,
          requires_approval     INTEGER NOT NULL DEFAULT 0,
          requires_room         INTEGER NOT NULL DEFAULT 0,
          meta_json             TEXT,
          is_active             INTEGER NOT NULL DEFAULT 1,
          price                 REAL DEFAULT 0,
          UNIQUE(tenant_id, code),
          FOREIGN KEY (category_id) REFERENCES service_categories(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS appointment_reasons (
          id                INTEGER PRIMARY KEY AUTOINCREMENT,
          tenant_id         INTEGER,
          code              TEXT,
          name              TEXT NOT NULL,
          UNIQUE(tenant_id, code)
        );

        CREATE TABLE IF NOT EXISTS schedule_rules (
          id                INTEGER PRIMARY KEY AUTOINCREMENT,
          tenant_id         INTEGER,
          location_id       INTEGER,
          resource_id       INTEGER,
          weekday           INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
          start_time        TEXT NOT NULL,
          end_time          TEXT NOT NULL,
          effective_from    DATE,
          effective_to      DATE,
          is_active         INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE,
          FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS schedule_blackouts (
          id                INTEGER PRIMARY KEY AUTOINCREMENT,
          tenant_id         INTEGER,
          location_id       INTEGER,
          resource_id       INTEGER,
          starts_at         DATETIME NOT NULL,
          ends_at           DATETIME NOT NULL,
          reason            TEXT,
          FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE,
          FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_blackouts_range ON schedule_blackouts(starts_at, ends_at);


      `
      );

      // ========== 3) Channels / Providers ==========
      execBlock(
        "catalogs",
        `
        CREATE TABLE IF NOT EXISTS channels (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          slug TEXT UNIQUE NOT NULL,
          label TEXT NOT NULL,
          phone TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          bot_id INTEGER,
          bot_enabled INTEGER NOT NULL DEFAULT 0,
          type TEXT DEFAULT 'whatsapp',
          created_at DATETIME NOT NULL DEFAULT (datetime('now','localtime')),
          updated_at DATETIME
        );

        CREATE TABLE IF NOT EXISTS providers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS message_templates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            command TEXT NOT NULL,              -- ej: /saludo
            title TEXT,                         -- título opcional
            content TEXT NOT NULL,              -- la plantilla
            platform TEXT NOT NULL,             -- whatsapp, telegram o both
            type TEXT DEFAULT 'text',           -- text, buttons, list, media
            status TEXT DEFAULT 'draft',        -- draft, published, archived
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            image_url TEXT                         -- URL de imagen asociada (opcional
        );

        CREATE TABLE IF NOT EXISTS channel_template (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            channel_id INTEGER NOT NULL,
            template_id INTEGER NOT NULL,
            enabled INTEGER DEFAULT 1,          -- 1: puede usar, 0: bloqueado
            FOREIGN KEY (channel_id) REFERENCES channels(id),
            FOREIGN KEY (template_id) REFERENCES message_templates(id)
        );


      `
      );

      [
        ["whatsapp_baileys", "WhatsApp (Baileys)"],
        ["whatsapp_cloud", "WhatsApp Cloud API"],
        ["telegram_bot", "Telegram Bot API"],
        ["instagram_graph", "Instagram Graph"],
        ["facebook_messenger", "Facebook Messenger"],
      ].forEach(([code, name]) => {
        runStmt(
          "seed-provider",
          `INSERT OR IGNORE INTO providers(code,name) VALUES(?,?)`,
          [code, name]
        );
      });

      // ========== 4) Conexiones y bots ==========
      execBlock(
        "connections-bots",
        `
        CREATE TABLE IF NOT EXISTS channel_connections (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          channel_id INTEGER NOT NULL,
          provider_id INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'disconnected',
          is_primary INTEGER NOT NULL DEFAULT 1,
          credentials TEXT,
          meta TEXT,
          created_at DATETIME NOT NULL DEFAULT (datetime('now','localtime')),
          updated_at DATETIME,
          provider_account_id INTEGER
        );

        CREATE INDEX IF NOT EXISTS idx_cc_provider_account
          ON channel_connections(provider_account_id);

        CREATE INDEX IF NOT EXISTS idx_cc_channel
          ON channel_connections(channel_id);

        CREATE TABLE IF NOT EXISTS bots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          kind TEXT NOT NULL,
          base_url TEXT,
          webhook_path TEXT,
          auth_type TEXT,
          basic_user TEXT,
          basic_pass TEXT,
          bearer_token TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at DATETIME NOT NULL DEFAULT (datetime('now','localtime'))
        );

        CREATE TABLE IF NOT EXISTS channel_bots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          channel_id INTEGER NOT NULL,
          bot_id INTEGER NOT NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          priority INTEGER NOT NULL DEFAULT 1,
          UNIQUE(channel_id, bot_id)
        );

        CREATE INDEX IF NOT EXISTS idx_channel_bots_channel ON channel_bots(channel_id);
        CREATE INDEX IF NOT EXISTS idx_channel_bots_bot ON channel_bots(bot_id);

        CREATE TABLE IF NOT EXISTS connection_bots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          connection_id INTEGER NOT NULL,
          bot_id INTEGER NOT NULL,
          is_active INTEGER NOT NULL DEFAULT 1
        );

        CREATE INDEX IF NOT EXISTS idx_conn_bots_conn ON connection_bots(connection_id);

        CREATE TABLE IF NOT EXISTS provider_accounts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          provider_id INTEGER NOT NULL,
          provider_code TEXT NOT NULL,
          label TEXT NOT NULL,
          external_id TEXT,
          phone TEXT,
          config_json TEXT,
          status TEXT DEFAULT 'inactive',
          created_at DATETIME DEFAULT (datetime('now','localtime')),
          updated_at DATETIME
        );

        CREATE INDEX IF NOT EXISTS idx_pa_provider ON provider_accounts(provider_id);

        CREATE UNIQUE INDEX IF NOT EXISTS uq_pa_code_ext
          ON provider_accounts(provider_code, COALESCE(external_id,''));

        CREATE TABLE IF NOT EXISTS bot_executions (
          id             INTEGER PRIMARY KEY AUTOINCREMENT,
          channel_id     INTEGER,
          bot_id         INTEGER,
          message_id_in  INTEGER,
          message_id_out INTEGER,
          status         TEXT NOT NULL,
          http_status    INTEGER,
          latency_ms     INTEGER,
          error          TEXT,
          created_at     DATETIME NOT NULL DEFAULT (datetime('now','localtime'))
        );

        CREATE INDEX IF NOT EXISTS ix_bot_exec_channel ON bot_executions(channel_id);
        CREATE INDEX IF NOT EXISTS ix_bot_exec_bot     ON bot_executions(bot_id);
        CREATE INDEX IF NOT EXISTS ix_bot_exec_status  ON bot_executions(status);

         CREATE TABLE IF NOT EXISTS wa_incidents (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          wa_account_id INTEGER NOT NULL,
          type TEXT NOT NULL,
          payload TEXT,
          created_at TEXT NOT NULL
        )
      `
      );

      execBlock(
        "cc-extra-unique",
        `
        CREATE UNIQUE INDEX IF NOT EXISTS uq_channel_provider_account
          ON channel_connections(channel_id, provider_account_id)
          WHERE provider_account_id IS NOT NULL;
      `
      );

      // ========== 4.1) Safe add columns that historically were added by ALTERs ==========
      // Usa addColLogged para añadir solo si no existe (evita errores).
      addColLogged("messages", "to_number", "to_number TEXT");
      addColLogged("messages", "status", "status TEXT DEFAULT 'queued'");
      addColLogged("messages", "sent_at", "sent_at DATETIME");
      addColLogged("messages", "created_at", "created_at DATETIME DEFAULT (datetime('now','localtime'))");

      addColLogged("jobs", "message_id", "message_id TEXT");
      addColLogged("jobs", "wa_status", "wa_status TEXT");
      addColLogged("jobs", "delivered_at", "delivered_at DATETIME");
      addColLogged("jobs", "read_at", "read_at DATETIME");
      addColLogged("jobs", "wa_account_id", "wa_account_id INTEGER");
      addColLogged("jobs", "batch_id", "batch_id INTEGER");
      addColLogged("jobs", "aborted_at", "aborted_at DATETIME");
      addColLogged("jobs", "aborted_reason", "aborted_reason TEXT");
      addColLogged("jobs", "sent_by", "sent_by INTEGER");
      addColLogged("jobs", "error_msg", "error_msg TEXT");
      addColLogged("jobs", "provider_account_id", "provider_account_id INTEGER");
      addColLogged("jobs", "channel_connection_id", "channel_connection_id INTEGER");
      addColLogged("jobs", "attempt_count", "attempt_count INTEGER DEFAULT 0");
      addColLogged("jobs", "email", "email TEXT");
      addColLogged("jobs", "email_status", "email_status TEXT");
      addColLogged("jobs", "email_error_msg", "email_error_msg TEXT");
      addColLogged("jobs", "email_sent_at", "email_sent_at DATETIME");
      addColLogged("jobs", "email_message_id", "email_message_id TEXT");

      addColLogged("templates", "updated_at", "updated_at DATETIME");
      addColLogged("templates", "is_whatsapp", "is_whatsapp INTEGER DEFAULT 1");
      addColLogged("templates", "is_email", "is_email INTEGER DEFAULT 0");
      addColLogged("templates", "content_email", "content_email TEXT");
      addColLogged("templates", "email_subject", "email_subject TEXT");
      addColLogged("templates", "is_whatsapp_business", "is_whatsapp_business INTEGER DEFAULT 0");
      addColLogged("templates", "status", "status TEXT DEFAULT 'draft'");
      addColLogged("templates", "approved_by", "approved_by INTEGER");
      addColLogged("templates", "approved_at", "approved_at DATETIME");
      addColLogged("batches", "template_id", "template_id INTEGER");

      // ========== 5) Appointments (como antes) ==========
      execBlock(
        "appointments",
        `
        CREATE TABLE IF NOT EXISTS appointments (
          id                    INTEGER PRIMARY KEY AUTOINCREMENT,
          tenant_id             INTEGER,
          code                  TEXT UNIQUE,
          status                TEXT NOT NULL DEFAULT 'draft',
          source                TEXT NOT NULL DEFAULT 'other',
          requires_approval     INTEGER NOT NULL DEFAULT 0,
          start_at              DATETIME NOT NULL,
          end_at                DATETIME NOT NULL,
          timezone              TEXT DEFAULT 'America/Guayaquil',
          location_id           INTEGER,
          address_override      TEXT,
          requested_by_contact_id INTEGER,
          subject_contact_id    INTEGER,
          created_by_user_id    INTEGER,
          service_id            INTEGER,
          reason_id             INTEGER,
          notes                 TEXT,
          total_amount          REAL DEFAULT 0,
          discount_amount       REAL DEFAULT 0,
          discount_reason       TEXT,
          payment_status        TEXT DEFAULT 'unpaid',
          payment_method        TEXT,
          invoice_id            TEXT,
          billing_info_json     TEXT,
          approved_at           DATETIME,
          approved_by_user_id   INTEGER,
          canceled_at           DATETIME,
          canceled_by_user_id   INTEGER,
          cancel_reason         TEXT,
          rescheduled_from_id   INTEGER,
          channel_id            INTEGER,
          bot_id                INTEGER,
          external_ref          TEXT,
          meta_json             TEXT,
          created_at            DATETIME NOT NULL DEFAULT (datetime('now','localtime')),
          updated_at            DATETIME NOT NULL DEFAULT (datetime('now','localtime')),
          FOREIGN KEY (location_id)           REFERENCES locations(id) ON DELETE SET NULL,
          FOREIGN KEY (service_id)            REFERENCES services(id) ON DELETE SET NULL,
          FOREIGN KEY (reason_id)             REFERENCES appointment_reasons(id) ON DELETE SET NULL,
          FOREIGN KEY (requested_by_contact_id) REFERENCES contacts(id) ON DELETE SET NULL,
          FOREIGN KEY (subject_contact_id)    REFERENCES contacts(id) ON DELETE SET NULL,
          FOREIGN KEY (created_by_user_id)    REFERENCES users(id) ON DELETE SET NULL,
          FOREIGN KEY (approved_by_user_id)   REFERENCES users(id) ON DELETE SET NULL,
          FOREIGN KEY (canceled_by_user_id)   REFERENCES users(id) ON DELETE SET NULL,
          FOREIGN KEY (bot_id)                REFERENCES bots(id) ON DELETE SET NULL,
          FOREIGN KEY (channel_id)            REFERENCES channels(id) ON DELETE SET NULL,
          FOREIGN KEY (rescheduled_from_id)   REFERENCES appointments(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_appts_tenant_start ON appointments(tenant_id, start_at);
        CREATE INDEX IF NOT EXISTS idx_appts_subject ON appointments(subject_contact_id);
        CREATE INDEX IF NOT EXISTS idx_appts_status ON appointments(status);

        CREATE TABLE IF NOT EXISTS appointment_resources (
          id              INTEGER PRIMARY KEY AUTOINCREMENT,
          appointment_id  INTEGER NOT NULL,
          resource_id     INTEGER NOT NULL,
          role            TEXT,
          created_at      DATETIME NOT NULL DEFAULT (datetime('now','localtime')),
          UNIQUE(appointment_id, resource_id),
          FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE CASCADE,
          FOREIGN KEY (resource_id)    REFERENCES resources(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_ar_resource ON appointment_resources(resource_id);

        CREATE TABLE IF NOT EXISTS appointment_payments (
          id                  INTEGER PRIMARY KEY AUTOINCREMENT,
          appointment_id      INTEGER NOT NULL,
          amount              REAL NOT NULL,
          method              TEXT NOT NULL,
          reference           TEXT,
          currency            TEXT DEFAULT 'USD',
          paid_at             DATETIME NOT NULL DEFAULT (datetime('now','localtime')),
          captured_by_user_id INTEGER,
          meta_json           TEXT,
          FOREIGN KEY (appointment_id)      REFERENCES appointments(id) ON DELETE CASCADE,
          FOREIGN KEY (captured_by_user_id) REFERENCES users(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_ap_payments_appt ON appointment_payments(appointment_id);

        CREATE TABLE IF NOT EXISTS appointment_audit (
          id               INTEGER PRIMARY KEY AUTOINCREMENT,
          appointment_id   INTEGER NOT NULL,
          actor_user_id    INTEGER,
          actor_contact_id INTEGER,
          action           TEXT NOT NULL,
          changes_json     TEXT,
          created_at       DATETIME NOT NULL DEFAULT (datetime('now','localtime')),
          FOREIGN KEY (appointment_id)    REFERENCES appointments(id) ON DELETE CASCADE,
          FOREIGN KEY (actor_user_id)    REFERENCES users(id) ON DELETE SET NULL,
          FOREIGN KEY (actor_contact_id) REFERENCES contacts(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_ap_audit_appt ON appointment_audit(appointment_id);
      `
      );

      // ========== 6) Triggers / views ==========
      execRaw(
        "appointments-view-triggers",
        `
        CREATE VIEW IF NOT EXISTS v_busy_intervals AS
        SELECT
          ar.resource_id,
          a.id AS appointment_id,
          a.start_at,
          a.end_at,
          a.status
        FROM appointment_resources ar
        JOIN appointments a ON a.id = ar.appointment_id
        WHERE a.status IN ('pending_approval','confirmed');

        CREATE TRIGGER IF NOT EXISTS trg_no_overlap_insert
        BEFORE INSERT ON appointment_resources
        BEGIN
          SELECT
            CASE
              WHEN EXISTS (
                SELECT 1
                FROM appointments a_new
                JOIN appointments a_old
                  ON a_old.id IN (
                    SELECT appointment_id FROM appointment_resources
                    WHERE resource_id = NEW.resource_id
                  )
                WHERE a_new.id = NEW.appointment_id
                  AND a_old.status IN ('pending_approval','confirmed')
                  AND a_new.status IN ('pending_approval','confirmed')
                  AND a_new.start_at < a_old.end_at
                  AND a_new.end_at   > a_old.start_at
              )
              THEN RAISE(ABORT, 'Overlap detected for resource')
            END;
        END;

        CREATE TRIGGER IF NOT EXISTS trg_no_overlap_update
        BEFORE UPDATE OF start_at, end_at, status ON appointments
        BEGIN
          SELECT
            CASE
              WHEN EXISTS (
                SELECT 1
                FROM appointment_resources ar
                JOIN appointments a_old
                  ON a_old.id IN (
                    SELECT appointment_id FROM appointment_resources
                    WHERE resource_id = ar.resource_id AND appointment_id <> NEW.id
                  )
                WHERE ar.appointment_id = NEW.id
                  AND NEW.status IN ('pending_approval','confirmed')
                  AND a_old.status IN ('pending_approval','confirmed')
                  AND NEW.start_at < a_old.end_at
                  AND NEW.end_at   > a_old.start_at
              )
              THEN RAISE(ABORT, 'Overlap detected for resource')
            END;
        END;
      `
      );

      // ========== 7) Leads normalization triggers ==========
      execRaw(
        "lead-trigger-insert",
        `
        CREATE TRIGGER IF NOT EXISTS trg_leads_status_norm_ins
        AFTER INSERT ON leads
        BEGIN
          UPDATE leads
          SET status = CASE LOWER(TRIM(NEW.status))
            WHEN 'ganado' THEN 'won'
            WHEN 'win' THEN 'won'
            WHEN 'perdido' THEN 'lost'
            WHEN 'perdida' THEN 'lost'
            WHEN 'cerrado' THEN 'closed'
            WHEN 'cerrada' THEN 'closed'
            WHEN 'proceso' THEN 'working'
            WHEN 'en proceso' THEN 'working'
            WHEN 'trabajando' THEN 'working'
            WHEN 'abierto' THEN 'open'
            ELSE LOWER(TRIM(NEW.status))
          END
          WHERE id = NEW.id;
        END;
      `
      );

      execRaw(
        "lead-trigger-update",
        `
        CREATE TRIGGER IF NOT EXISTS trg_leads_status_norm_upd
        AFTER UPDATE OF status ON leads
        BEGIN
          UPDATE leads
          SET status = CASE LOWER(TRIM(NEW.status))
            WHEN 'ganado' THEN 'won'
            WHEN 'win' THEN 'won'
            WHEN 'perdido' THEN 'lost'
            WHEN 'perdida' THEN 'lost'
            WHEN 'cerrado' THEN 'closed'
            WHEN 'cerrada' THEN 'closed'
            WHEN 'proceso' THEN 'working'
            WHEN 'en proceso' THEN 'working'
            WHEN 'trabajando' THEN 'working'
            WHEN 'abierto' THEN 'open'
            ELSE LOWER(TRIM(NEW.status))
          END
          WHERE id = NEW.id;
        END;
      `
      );

      // ========== 8) Índices varios ==========
      execBlock(
        "safe-indexes",
        `
        CREATE INDEX IF NOT EXISTS idx_chat_threads_account ON chat_threads(wa_account_id);
        CREATE INDEX IF NOT EXISTS idx_chat_messages_thread ON chat_messages(thread_id);
        CREATE INDEX IF NOT EXISTS idx_leads_account ON leads(wa_account_id);
        CREATE INDEX IF NOT EXISTS idx_leads_phone ON leads(phone);
        CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages(created_at);
        CREATE INDEX IF NOT EXISTS idx_jobs_delivered_at ON jobs(delivered_at);
        CREATE INDEX IF NOT EXISTS idx_jobs_read_at ON jobs(read_at);
      `
      );

      // ========== 9.1) nuevas tablas relacionadas con templates / jobs ==========
      execBlock(
        "cc-extra-tablas",
        `
        CREATE TABLE IF NOT EXISTS template_versions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          template_id INTEGER NOT NULL,
          version INTEGER NOT NULL DEFAULT 1,
          content TEXT,
          whatsapp_templates TEXT,
          created_by INTEGER,
          created_at DATETIME DEFAULT (datetime('now','localtime')),
          notes TEXT,
          FOREIGN KEY (template_id) REFERENCES templates(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_template_versions_template ON template_versions(template_id);

        CREATE TABLE IF NOT EXISTS template_approvals (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          template_id INTEGER NOT NULL,
          version_id INTEGER,
          requested_by INTEGER,
          requested_at DATETIME DEFAULT (datetime('now','localtime')),
          status TEXT NOT NULL DEFAULT 'pending',
          reviewed_by INTEGER,
          reviewed_at DATETIME,
          review_notes TEXT,
          external_request_id TEXT,
          FOREIGN KEY (template_id) REFERENCES templates(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_template_approvals_template ON template_approvals(template_id);

        CREATE TABLE IF NOT EXISTS job_attempts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          job_id INTEGER NOT NULL,
          attempt INTEGER NOT NULL DEFAULT 1,
          provider_account_id INTEGER,
          channel_connection_id INTEGER,
          provider TEXT,
          request_payload TEXT,
          response_code INTEGER,
          response_body TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          error TEXT,
          created_at DATETIME DEFAULT (datetime('now','localtime')),
          finished_at DATETIME
        );
        CREATE INDEX IF NOT EXISTS idx_job_attempts_job ON job_attempts(job_id);
        CREATE INDEX IF NOT EXISTS idx_job_attempts_status ON job_attempts(status);

        CREATE TABLE IF NOT EXISTS job_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          job_id INTEGER NOT NULL,
          attempt_id INTEGER,
          event TEXT NOT NULL,
          event_payload TEXT,
          event_time DATETIME DEFAULT (datetime('now','localtime')),
          received_from TEXT,
          FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_job_events_job ON job_events(job_id);
        CREATE INDEX IF NOT EXISTS idx_job_events_event_time ON job_events(event_time);

        CREATE TABLE IF NOT EXISTS channel_template_map (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          template_id INTEGER NOT NULL,
          channel_id INTEGER,
          provider_id INTEGER,
          provider_account_id INTEGER,
          region TEXT,
          allowed INTEGER DEFAULT 1,
          notes TEXT,
          FOREIGN KEY (template_id) REFERENCES templates(id) ON DELETE CASCADE
        );
      `
      );

      // ========== 9) mail_settings fila única ==========
      const existRow = db
        .prepare("SELECT COUNT(*) as c FROM mail_settings WHERE id=1")
        .get();
      if (existRow.c === 0) {
        runStmt(
          "seed-mail-settings",
          `
          INSERT INTO mail_settings (id, smtp_host, smtp_port, smtp_user, smtp_pass, from_email, secure)
          VALUES (1, '', 587, '', '', '', 0)
        `
        );
      }
    }); // end transaction

    tx(); // ejecutar transaction

    log("Migration OK");
  } catch (e) {
    err("Migration FAILED:", e?.message);
    throw e;
  }
}
