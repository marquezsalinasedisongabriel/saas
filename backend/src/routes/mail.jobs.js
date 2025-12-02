import { Router } from "express";
import { db } from "../db/index.js";
import { authMiddleware } from "../middlewares/auth.js";
import { sendMailJob } from "../services/mail-sender.js";
import { logger } from "../logger.js";
import { runWorkerProcess } from "../services/email-worker.js";

const r = Router();
r.use(authMiddleware);

/**
 * Crear un batch y sus jobs asociados
*/
r.post("/batch", (req, res) => {
  logger.info("[EMAIL:BATCH] Nueva petición de batch");

  const { subject, body, rows, template_id } = req.body;



  const userId = req.user?.id || null;

  logger.info("[EMAIL:BATCH] Payload recibido", { subject, template_id, rowCount: rows?.length });

  if (!rows?.length) {
    logger.warn("[EMAIL:BATCH] No se recibieron filas");
    return res.status(400).json({ error: "No rows" });
  }

  try {
    const batchInsert = db.prepare(`
      INSERT INTO email_batches (user_id, template_id, subject, body, total, pending, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', datetime('now','localtime'))
    `);

    const jobInsert = db.prepare(`
      INSERT INTO email_jobs (batch_id, email_to, payload_json, status, created_at)
      VALUES (?, ?, ?, 'pending', datetime('now','localtime'))
    `);

    const tx = db.transaction(() => {
      logger.debug("[EMAIL:BATCH] Iniciando transacción");

      const batchId = batchInsert.run(
        userId,
        template_id ?? null,
        subject,
        body,
        rows.length,
        rows.length
      ).lastInsertRowid;

      logger.info("[EMAIL:BATCH] Batch creado", { batchId });

      let inserted = 0;

      for (const row of rows) {
        let email = row.email || row.Email || row.correo;
        if (!email) {
          logger.warn("[EMAIL:BATCH] Fila ignorada, no tiene email", row);
          continue;
        }

        jobInsert.run(batchId, email, JSON.stringify(row));
        inserted++;
      }

      logger.info("[EMAIL:BATCH] Jobs creados", { inserted });

      return batchId;
    });

    const batchId = tx();
    logger.info("[EMAIL:BATCH] Lote finalizado OK", { batchId });

    return res.json({ ok: true, batch_id: batchId, total: rows.length });

  } catch (err) {
    logger.error("[EMAIL:BATCH] Error al crear batch", { error: err.message, stack: err.stack });
    return res.status(500).json({ error: "Error creating batch" });
  }
});


/**
 * Listado de batches con resumen de progreso
 */
r.get("/batches", (req, res) => {
  const rows = db.prepare(`
    SELECT id, user_id, template_id, subject, total, sent, pending, failed, status, created_at, finished_at
    FROM email_batches
    ORDER BY id DESC
    LIMIT 100
  `).all();

  return res.json({ batches: rows });
});

/**
 * Detalle del progreso de UN batch
 */
r.get("/batch/:id", (req, res) => {
  const id = req.params.id;

  const batch = db.prepare(`
    SELECT * FROM email_batches WHERE id = ?
  `).get(id);
  if (!batch) return res.status(404).json({ error: "Batch not found" });

  const jobs = db.prepare(`
    SELECT id, email_to, status, error_msg
    FROM email_jobs
    WHERE batch_id = ?
    ORDER BY id DESC
    LIMIT 500
  `).all(id);

  return res.json({ batch, jobs });
});

/**
 * Worker para procesamiento
 */
r.post("/worker/run", async (req, res) => {
  const jobs = db.prepare(`
    SELECT j.*, b.subject, b.body
    FROM email_jobs j
    JOIN email_batches b ON b.id = j.batch_id
    WHERE j.status = 'pending'
    LIMIT 2
  `).all();

  for (const job of jobs) {
    try {
      

      const payload = JSON.parse(job.payload_json ?? "{}");

      

      // El HTML correcto viene desde payload.html, no de job.body
      let html =job.body ?? "";
    

      logger.info("[EMAIL:job] html", { html });

      if (payload) {

        logger.info("[EMAIL:job] payload.nombre", { nombre: payload.nombre });
        html = html
          .replace(/{nombre}/g, payload.nombre ?? "")
          .replace(/{fecha}/g, payload.fecha ?? "")
          .replace(/{hora}/g, payload.hora ?? "")
          .replace(/{medico}/g, payload.medico ?? "")
          .replace(/{especialidad}/g, payload.especialidad ?? "")
          .replace(/{{confirm_url}}/g, payload.confirm_url ?? "#");
      }

      await sendMailJob({
        email_to: payload.email ,
        subject: job.subject,
        html,
      });

      db.prepare(`
      UPDATE email_jobs
      SET status='sent', sent_at=datetime('now','localtime')
      WHERE id=?
    `).run(job.id);

    } catch (e) {
      db.prepare(`
      UPDATE email_jobs
      SET status='error', error_msg=?, updated_at=datetime('now','localtime')
      WHERE id=?
    `).run(e.message, job.id);
    }
  }

  // Recalcular estado de batch
  db.prepare(`
    UPDATE email_batches
    SET sent = (SELECT COUNT(*) FROM email_jobs WHERE batch_id=email_batches.id AND status='sent'),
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
    WHERE id IN (SELECT batch_id FROM email_jobs WHERE status='pending');
  `).run();

  return res.json({ ok: true, processed: jobs.length });
});

/**
 * Estadísticas globales
 */
r.get("/stats", (req, res) => {
  const stats = db.prepare(`
    SELECT
      COUNT(*) total,
      SUM(CASE WHEN status='sent' THEN 1 ELSE 0 END) sent,
      SUM(CASE WHEN status='error' THEN 1 ELSE 0 END) failed,
      SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) pending
    FROM email_jobs
  `).get();

  return res.json({ stats });
});


r.post("/worker/run/:batch_id", async (req, res) => {
  const { batch_id } = req.params;
  const processed = await runWorkerProcess(batch_id);
  return res.json({ ok: true, processed });
});


export default r;
