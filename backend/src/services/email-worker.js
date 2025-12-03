// src/services/email-worker.js
import { db } from "../db/index.js";
import { sendMailJob } from "./mail-sender.js";
import { logger } from "../logger.js";

/**
 * Escapa una string para usarla en RegExp
 */
function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Intenta extraer un email desde payload usando varios posibles nombres
 */
function extractEmail(payload = {}, fallback = null) {
  const candidates = [
    "email",
    "Email",
    "correo",
    "correo_electronico",
    "correoElectronico",
    "email_address",
    "emailAddress",
    "mail",
    "e-mail",
  ];

  for (const key of candidates) {
    if (payload[key]) {
      return String(payload[key]).trim();
    }
  }

  // fallback a job.email_to
  return fallback ? String(fallback).trim() : null;
}

/**
 * Validación simple de email
 */
function isValidEmail(email) {
  if (!email) return false;
  // RegExp simple y eficaz
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Reemplaza placeholders en el html por los valores del payload.
 * Soporta placeholders en formato {key} y {{key}} (global).
 */
function replacePlaceholders(html = "", payload = {}) {
  let out = String(html || "");
  // Primero, si payload.html existe, lo retornamos (ya contiene HTML completo),
  // pero aun así permitimos reemplazos si payload tiene claves que deben inyectarse.
  // Recorremos keys del payload y reemplazamos {key} y {{key}} (global)
  for (const [k, v] of Object.entries(payload || {})) {
    // evita reemplazar objetos/arrays directamente; conviértelos a string
    const val = v === null || v === undefined ? "" : String(v);
    if (k === "html") {
      // Si hay html dentro del payload, preferimos usarlo como base
      out = val;
      continue; // luego aplicaremos otros reemplazos sobre este html
    }
    const escaped = escapeRegex(k);
    // Reemplaza {key}
    const re1 = new RegExp(`\\{${escaped}\\}`, "g");
    out = out.replace(re1, val);
    // Reemplaza {{key}}
    const re2 = new RegExp(`\\{\\{${escaped}\\}\\}`, "g");
    out = out.replace(re2, val);
  }

  return out;
}

export async function runWorkerProcess(batch_id = null) {
  // -------------------------------
  // 1. Construir QUERY dinámica
  // -------------------------------
  let query = `
    SELECT j.*, b.subject, b.body
    FROM email_jobs j
    JOIN email_batches b ON b.id = j.batch_id
    WHERE j.status = 'pending'
  `;

  const params = [];

  if (batch_id) {
    query += " AND j.batch_id = ?";
    params.push(batch_id);
  }

  query += " LIMIT 2";

  const jobs = db.prepare(query).all(...params);

  if (!jobs.length) {
    //logger.info("[EMAIL:WORKER] No pending jobs");
    return { ok: true, processed: 0 };
  }

  // -------------------------------
  // 2. Enviar emails
  // -------------------------------
  for (const job of jobs) {
    try {
      const payload = JSON.parse(job.payload_json ?? "{}");

      // Preferir payload.html si viene, sino usar job.body
      let htmlBase = (payload.html && String(payload.html)) || (job.body ?? "");
      // Reemplazos dinámicos según claves de payload
      const finalHtml = replacePlaceholders(htmlBase, payload);

      // Extraer email del payload con sinónimos, si no usar job.email_to
      const candidateEmail = extractEmail(payload, job.email_to);
      if (!candidateEmail || !isValidEmail(candidateEmail)) {
        const msg = `No valid email found for job ${job.id} (candidate: ${candidateEmail})`;
        logger.warn("[EMAIL:job] " + msg, { jobId: job.id, payload });
        // Marcar job como error y continuar
        db.prepare(
          `
          UPDATE email_jobs
          SET status='error', error_msg=?, updated_at=datetime('now','localtime')
          WHERE id=?
        `
        ).run(msg, job.id);
        continue;
      }

      await sendMailJob({
        email_to: candidateEmail,
        subject: job.subject,
        html: finalHtml,
      });

      db.prepare(
        `
        UPDATE email_jobs
        SET status='sent', sent_at=datetime('now','localtime')
        WHERE id=?
      `
      ).run(job.id);
    } catch (e) {
      logger.error("[EMAIL:job] Error sending job", {
        error: e?.message || e,
        jobId: job.id,
      });
      db.prepare(
        `
        UPDATE email_jobs
        SET status='error', error_msg=?, updated_at=datetime('now','localtime')
        WHERE id=?
      `
      ).run(String(e?.message || e), job.id);
    }
  }

  // -------------------------------
  // 3. Actualizar estado del batch
  // -------------------------------
  if (batch_id) {
    // SOLO actualizar el batch indicado
    db.prepare(
      `
      UPDATE email_batches
      SET 
        sent = (SELECT COUNT(*) FROM email_jobs WHERE batch_id=? AND status='sent'),
        failed = (SELECT COUNT(*) FROM email_jobs WHERE batch_id=? AND status='error'),
        pending = (SELECT COUNT(*) FROM email_jobs WHERE batch_id=? AND status='pending'),
        status = CASE 
          WHEN pending > 0 THEN 'processing'
          ELSE 'finished'
        END,
        finished_at = CASE 
          WHEN pending = 0 THEN datetime('now','localtime')
          ELSE finished_at
        END
      WHERE id = ?
    `
    ).run(batch_id, batch_id, batch_id, batch_id);
  } else {
    // Actualizar TODOS los batches (modo cron/global)
    db.prepare(
      `
      UPDATE email_batches
      SET 
        sent = (SELECT COUNT(*) FROM email_jobs WHERE batch_id=email_batches.id AND status='sent'),
        failed = (SELECT COUNT(*) FROM email_jobs WHERE batch_id=email_batches.id AND status='error'),
        pending = (SELECT COUNT(*) FROM email_jobs WHERE batch_id=email_batches.id AND status='pending'),
        status = CASE 
          WHEN pending > 0 THEN 'processing'
          ELSE 'finished'
        END,
        finished_at = CASE 
          WHEN pending = 0 THEN datetime('now','localtime')
          ELSE finished_at
        END
    `
    ).run();
  }

  return { ok: true, processed: jobs.length };
}
