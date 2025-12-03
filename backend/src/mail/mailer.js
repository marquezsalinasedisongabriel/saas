// mail/mailer.js
import nodemailer from "nodemailer";
import { db } from "../db/index.js";
import { sleep } from "../utils/template.js";
import { logger } from "../logger.js"; // 👈 desde mail/ subimos un nivel

const SCOPE = "mail/mailer";

let mailSendingInProgress = false;
let mailAbort = false;

export function getMailState() {
  return { mailSendingInProgress };
}

/* Util: obtiene la fila única de settings.
   - Si no hay, crea una con defaults razonables.
   - Devuelve { id, smtp_host, smtp_port, smtp_user, smtp_pass, from_email, secure, updated_at }
*/
function getOrCreateMailSettings() {
  try {
    const row = db
      .prepare(
        `
        SELECT id, smtp_host, smtp_port, smtp_user, smtp_pass, from_email, secure, updated_at
        FROM mail_settings
        ORDER BY updated_at DESC, id ASC
        LIMIT 1
      `
      )
      .get();

    if (row) {
      logger.debug("Settings loaded from DB", { scope: SCOPE, id: row.id });
      return row;
    }

    logger.warn("No mail_settings row found. Creating default row…", {
      scope: SCOPE,
    });

    const nowRow = db
      .prepare(
        `
        INSERT INTO mail_settings
          (smtp_host, smtp_port, smtp_user, smtp_pass, from_email, secure, updated_at)
        VALUES ('', 587, '', '', '', 0, datetime('now','localtime'))
      `
      )
      .run();

    const created = db
      .prepare(
        `
        SELECT id, smtp_host, smtp_port, smtp_user, smtp_pass, from_email, secure, updated_at
        FROM mail_settings WHERE id = ?
      `
      )
      .get(nowRow.lastInsertRowid);

    logger.info("Default mail_settings created", {
      scope: SCOPE,
      id: created.id,
    });
    return created;
  } catch (e) {
    logger.error("Error getting/creating mail settings", {
      scope: SCOPE,
      err: String(e),
    });
    throw e;
  }
}

// ---- Helper: normaliza booleanos
function normalizeBool(v) {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim().toLowerCase();
  return s === "1" || s === "true" || s === "yes" || s === "on";
}

// ---- Helper: toma la config SOLO desde la tabla mail_settings
function getSmtpConfigFromDB() {
  const row = getOrCreateMailSettings();

  const port = Number(row.smtp_port) || 587;
  const secureFromDB = normalizeBool(row.secure);

  const cfg = {
    host: row.smtp_host,
    port,
    user: row.smtp_user,
    pass: row.smtp_pass,
    from: row.from_email || row.smtp_user, // fallback razonable
    secure: true, //secureFromDB ?? port === 465, // si no está definido, usa 465=>true
  };

  logger.debug("SMTP config resolved", {
    scope: SCOPE,
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    from: cfg.from,
    secure: cfg.secure,
  });

  return cfg;
}

// ---- Cache de transporter para no recrearlo en cada envío
let _dbTransporter = null;
let _dbTransporterKey = "";

function getTransporterFromDB() {
  const cfg = getSmtpConfigFromDB();
  const key = [cfg.host, cfg.port, cfg.user, cfg.secure ? 1 : 0].join("|");

  if (_dbTransporter && _dbTransporterKey === key) {
    logger.debug("Reusing cached transporter", { scope: SCOPE });
    return { transporter: _dbTransporter, cfg };
  }

  _dbTransporterKey = key;
  logger.info("Creating new nodemailer transporter", {
    scope: SCOPE,
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    user: cfg.user,
  });

  _dbTransporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure, // true=465; false=STARTTLS (587 típico)
    auth: { user: cfg.user, pass: cfg.pass },
    // pool: true, maxConnections: 5, maxMessages: 100,
    // tls: { rejectUnauthorized: false }, // si usas certs self-signed
  });

  return { transporter: _dbTransporter, cfg };
}

// ---- Envío individual: SOLO lee config de mail_settings
export async function sendEmail({
  to,
  subject,
  html,
  text,
  cc,
  bcc,
  headers,
  attachments,
} = {}) {
  const t0 = Date.now();
  logger.info("sendEmail called", { scope: SCOPE, to, subject });

  const { transporter, cfg } = getTransporterFromDB();

  // Validaciones mínimas de config
  if (!cfg.host || !cfg.port || !cfg.user || !cfg.pass || !cfg.from) {
    const msg =
      "Config SMTP incompleta en mail_settings (host, puerto, usuario, contraseña o from_email).";
    logger.error(msg, { scope: SCOPE });
    throw new Error(msg);
  }
  if (!to) {
    logger.error("sendEmail without 'to'", { scope: SCOPE });
    throw new Error("Falta destinatario (to).");
  }

  try {
    const info = await transporter.sendMail({
      from: cfg.from,
      to,
      cc,
      bcc,
      subject: subject || "Mensaje",
      html: html || undefined,
      text: text || undefined,
      headers,
      attachments, // [{ filename, content|path|buffer, ... }]
    });

    logger.info("Email sent", {
      scope: SCOPE,
      to,
      subject,
      tookMs: Date.now() - t0,
      messageId: info?.messageId,
      accepted: info?.accepted,
      rejected: info?.rejected,
    });

    return {
      messageId: info?.messageId || null,
      accepted: info?.accepted || [],
      rejected: info?.rejected || [],
      response: info?.response || null,
    };
  } catch (e) {
    logger.error("sendEmail failed", {
      scope: SCOPE,
      to,
      subject,
      tookMs: Date.now() - t0,
      err: String(e),
    });
    throw e;
  }
}

export async function startMassMail({
  templateHTML,
  perEmailDelayMs = 0,
  batchSize = 50,
  batchPauseMs = 0,
}) {
  logger.info("startMassMail called", {
    scope: SCOPE,
    perEmailDelayMs,
    batchSize,
    batchPauseMs,
    templateProvided: !!templateHTML,
  });

  if (!templateHTML || typeof templateHTML !== "string") {
    const msg = "Falta plantilla HTML";
    logger.error(msg, { scope: SCOPE });
    throw new Error(msg);
  }

  const smtp = getOrCreateMailSettings();

  // Validación mínima antes de enviar
  if (
    !smtp.smtp_host ||
    !smtp.smtp_port ||
    !smtp.smtp_user ||
    !smtp.smtp_pass ||
    !smtp.from_email
  ) {
    const msg =
      "Config SMTP incompleta. Verifica host, puerto, usuario, contraseña y remitente.";
    logger.error(msg, { scope: SCOPE });
    throw new Error(msg);
  }

  // Normaliza tipos
  const port = Number(smtp.smtp_port) || 587;
  const secureFlag =
    smtp.secure === 1 || smtp.secure === true || String(smtp.secure) === "true";

  logger.info("Creating transporter for mass mail", {
    scope: SCOPE,
    host: smtp.smtp_host,
    port,
    secure: secureFlag,
    user: smtp.smtp_user,
    from: smtp.from_email,
  });


  let secure = cfg.secure;
  if (typeof secure !== 'boolean') {
    // autodetección por puerto si no está definido o llega mal
    secure = (port === 465);
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port,
    secure, // true en 465, false en 587
    auth: { user: cfg.user, pass: cfg.pass },
    // Opcionales pero útiles:
    requireTLS: (port === 587),           // fuerza STARTTLS en 587
    tls: { minVersion: 'TLSv1.2' },       // endurece TLS
    connectionTimeout: 15000,             // evita esperas largas
    greetingTimeout: 7000,                // el error te salió a los ~30s
    pool: true,                           // mejor desempeño en lotes
    maxConnections: 3,
    maxMessages: 100
  });
  mailSendingInProgress = true;
  mailAbort = false;

  const getNext = db.prepare(`
    SELECT id, email_to, subject, body_html
    FROM mail_jobs
    WHERE status='pending'
    ORDER BY id ASC
    LIMIT 1
  `);
  const markSent = db.prepare(`
    UPDATE mail_jobs
    SET status='sent', error_msg=NULL, sent_at=datetime('now','localtime')
    WHERE id=?
  `);
  const markErr = db.prepare(`
    UPDATE mail_jobs
    SET status='error', error_msg=?, sent_at=NULL
    WHERE id=?
  `);

  let processedInBatch = 0;
  let totalProcessed = 0;
  let totalSent = 0;
  let totalFailed = 0;

  try {
    logger.info("Mass mail loop starting…", { scope: SCOPE });

    while (!mailAbort) {
      const row = getNext.get();
      if (!row) {
        logger.info("No more pending jobs. Exiting mass mail loop.", {
          scope: SCOPE,
        });
        break;
      }

      const emailHTML = templateHTML || row.body_html || "";
      const subject = row.subject || "Mensaje Masivo";

      const t0 = Date.now();
      try {
        await transporter.sendMail({
          from: smtp.from_email,
          to: row.email_to,
          subject,
          html: emailHTML,
        });
        markSent.run(row.id);
        totalSent++;
        logger.info("Job sent", {
          scope: SCOPE,
          jobId: row.id,
          to: row.email_to,
          subject,
          tookMs: Date.now() - t0,
        });
      } catch (err) {
        const errMsg = err?.message || String(err);
        markErr.run(errMsg, row.id);
        totalFailed++;
        logger.error("Job failed", {
          scope: SCOPE,
          jobId: row.id,
          to: row.email_to,
          subject,
          err: errMsg,
          tookMs: Date.now() - t0,
        });
      }

      totalProcessed++;
      processedInBatch++;

      if (perEmailDelayMs > 0 && !mailAbort) {
        logger.debug("Inter-email delay", {
          scope: SCOPE,
          ms: perEmailDelayMs,
        });
        await sleep(perEmailDelayMs);
      }

      if (processedInBatch >= batchSize && !mailAbort) {
        logger.info("Batch complete. Pausing…", {
          scope: SCOPE,
          processedInBatch,
          batchPauseMs,
        });
        processedInBatch = 0;
        if (batchPauseMs > 0) await sleep(batchPauseMs);
      }
    }

    if (mailAbort) {
      logger.warn("Mass mail aborted by user signal", {
        scope: SCOPE,
        totalProcessed,
        totalSent,
        totalFailed,
      });
    } else {
      logger.info("Mass mail finished", {
        scope: SCOPE,
        totalProcessed,
        totalSent,
        totalFailed,
      });
    }
  } catch (e) {
    logger.error("Mass mail unrecoverable error", {
      scope: SCOPE,
      err: String(e),
    });
    throw e;
  } finally {
    mailSendingInProgress = false;
  }
}

export const mailSettings = {
  // Lee siempre la fila única (crea si no existe)
  get: () => {
    const row = getOrCreateMailSettings();
    logger.debug("mailSettings.get", { scope: SCOPE, id: row.id });
    return row;
  },

  // Actualiza la única fila; si no existe, la crea.
  update: ({
    smtp_host,
    smtp_port,
    smtp_user,
    smtp_pass,
    from_email,
    secure,
  }) => {
    try {
      const current = getOrCreateMailSettings();
      const port = Number(smtp_port) || 587;
      const secureInt = secure ? 1 : 0;

      const info = db
        .prepare(
          `
          UPDATE mail_settings
          SET smtp_host=?, smtp_port=?, smtp_user=?, smtp_pass=?, from_email=?, secure=?, updated_at=datetime('now','localtime')
          WHERE id=?
        `
        )
        .run(
          smtp_host,
          port,
          smtp_user,
          smtp_pass,
          from_email,
          secureInt,
          current.id
        );

      logger.info("mailSettings.update OK", {
        scope: SCOPE,
        id: current.id,
        host: smtp_host,
        port,
        user: smtp_user,
        from: from_email,
        secure: secureInt,
        changes: info.changes,
      });

      return info;
    } catch (e) {
      logger.error("mailSettings.update failed", {
        scope: SCOPE,
        err: String(e),
        payload: { smtp_host, smtp_port, smtp_user, from_email, secure },
      });
      throw e;
    }
  },

  abort: () => {
    logger.warn("mailSettings.abort called — stopping mass mail loop", {
      scope: SCOPE,
    });
    mailAbort = true;
  },
};
