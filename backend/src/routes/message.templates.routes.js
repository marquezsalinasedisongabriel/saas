import { Router } from "express";
import { db } from "../db/index.js";
import { uploadTemplateImage } from "../utils/uploads.js";
import { authMiddleware, requireAdmin } from "../middlewares/auth.js";

const r = Router();

/* Helpers */
const now = () =>
  db.prepare("SELECT datetime('now','localtime') AS n").get().n;

/* ==================================================================
   1. LISTAR TODAS LAS PLANTILLAS
================================================================== */
r.get("/templates", (req, res) => {
  console.log("📥 GET /templates");
  const rows = db
    .prepare(`SELECT * FROM message_templates ORDER BY id DESC`)
    .all();

  console.log("➡️ Respuesta:", rows.length, "templates");
  res.json({ rows });
});

/* ==================================================================
   2. CREAR UNA PLANTILLA (con logs detallados)
================================================================== */
r.post("/templates", authMiddleware, requireAdmin, (req, res) => {
  console.log("\n===============================");
  console.log("📥 POST /templates");
  console.log("📝 RAW BODY:", req.body);

  try {
    const {
      command,
      title,
      content,
      platform = "both",
      type = "text",
      status = "draft",
      imageUrl = null,
    } = req.body || {};

    console.log("📌 Campos parsed:");
    console.log({
      command,
      title,
      content,
      platform,
      type,
      status,
      imageUrl,
    });

    if (!command || !content) {
      console.log("❌ Error: falta command o content");
      return res
        .status(400)
        .json({ error: "command y content son requeridos" });
    }

    const sql = `
      INSERT INTO message_templates 
      (command, title, content, platform, type, status, image_url, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;

    console.log("📌 SQL:", sql);
    console.log("📌 PARAMS:", [
      command,
      title,
      content,
      platform,
      type,
      status,
      imageUrl,
      now(),
    ]);

    const info = db.prepare(sql).run(
      command,
      title,
      content,
      platform,
      type,
      status,
      imageUrl,
      now()
    );

    console.log("✅ Insert OK → lastInsertRowid:", info.lastInsertRowid);

    return res.json({ ok: true, id: info.lastInsertRowid });
  } catch (err) {
    console.log("🔥 ERROR EN /templates");
    console.log("👉 MENSAJE:", err.message);
    console.log("👉 STACK:", err.stack);
    console.log("👉 OBJETO COMPLETO:", err);

    return res.status(500).json({
      error: "SERVER ERROR",
      message: err.message,
    });
  }
});

/* ==================================================================
   3. OBTENER UNA PLANTILLA
================================================================== */
r.get("/templates/:id", (req, res) => {
  const id = Number(req.params.id);
  console.log("📥 GET /templates/" + id);

  const row = db
    .prepare(`SELECT * FROM message_templates WHERE id=?`)
    .get(id);

  if (!row) {
    console.log("❌ No existe plantilla ID:", id);
    return res.status(404).json({ error: "template no encontrado" });
  }

  console.log("➡️ Respuesta:", row);
  res.json(row);
});

/* ==================================================================
   4. ACTUALIZAR UNA PLANTILLA (con logs detallados)
================================================================== */
r.patch("/templates/:id", authMiddleware, requireAdmin, (req, res) => {
  console.log("\n===============================");
  console.log("📥 PATCH /templates/" + req.params.id);
  console.log("📝 RAW BODY:", req.body);

  try {
    const id = Number(req.params.id);

    const {
      command,
      title,
      content,
      platform,
      type,
      status,
      imageUrl,
    } = req.body || {};

    console.log("📌 Campos parsed:");
    console.log({
      command,
      title,
      content,
      platform,
      type,
      status,
      imageUrl,
    });

    const exist = db
      .prepare(`SELECT * FROM message_templates WHERE id=?`)
      .get(id);

    console.log("🔍 EXISTE TEMPLATE?:", exist);

    if (!exist) {
      console.log("❌ No existe plantilla ID:", id);
      return res.status(404).json({ error: "template no encontrado" });
    }

    const sql = `
      UPDATE message_templates
         SET command     = COALESCE(?, command),
             title       = COALESCE(?, title),
             content     = COALESCE(?, content),
             platform    = COALESCE(?, platform),
             type        = COALESCE(?, type),
             status      = COALESCE(?, status),
             image_url   = COALESCE(?, image_url),
             updated_at  = ?
       WHERE id = ?
    `;

    const params = [
      command,
      title,
      content,
      platform,
      type,
      status,
      imageUrl,
      now(),
      id,
    ];

    console.log("📌 SQL:", sql);
    console.log("📌 PARAMS:", params);

    const result = db.prepare(sql).run(...params);

    console.log("📎 RESULT:", result);
    console.log("✅ Plantilla actualizada ID:", id);

    return res.json({ ok: true });
  } catch (err) {
    console.log("🔥 ERROR EN PATCH /templates/:id");
    console.log("👉 MENSAJE:", err.message);
    console.log("👉 STACK:", err.stack);
    console.log("👉 OBJETO COMPLETO:", err);

    return res.status(500).json({
      error: "SERVER ERROR",
      message: err.message,
    });
  }
});

/* ==================================================================
   5. ELIMINAR UNA PLANTILLA
================================================================== */
r.delete("/templates/:id", authMiddleware, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  console.log("📥 DELETE /templates/" + id);

  db.prepare(`DELETE FROM message_templates WHERE id=?`).run(id);
  db.prepare(
    `DELETE FROM channel_template WHERE template_id=?`
  ).run(id);

  console.log("🗑️ Plantilla eliminada:", id);
  res.json({ ok: true });
});

/* ==================================================================
   6. LISTAR PLANTILLAS ASIGNADAS A UN CANAL
================================================================== */
r.get("/channels/:channelId/templates", (req, res) => {
  const channelId = Number(req.params.channelId);

  console.log("📥 GET /channels/" + channelId + "/templates");

  const rows = db
    .prepare(
      `
    SELECT mt.*, ct.enabled
    FROM message_templates mt
    LEFT JOIN channel_template ct
      ON ct.template_id = mt.id
     AND ct.channel_id = ?
    ORDER BY mt.id DESC
  `
    )
    .all(channelId);

  console.log("➡️ Respuesta:", rows.length, "templates");
  res.json({ rows });
});

/* ==================================================================
   7. ACTIVAR/DESACTIVAR PLANTILLA EN UN CANAL
================================================================== */
r.post(
  "/channels/:channelId/templates/:templateId",
  authMiddleware,
  requireAdmin,
  (req, res) => {
    const channelId = Number(req.params.channelId);
    const templateId = Number(req.params.templateId);

    console.log("📥 POST activar/desactivar plantilla canal", {
      channelId,
      templateId,
      body: req.body,
    });

    const { enabled = 1 } = req.body || {};

    const existChannel = db
      .prepare(`SELECT id FROM channels WHERE id=?`)
      .get(channelId);

    if (!existChannel) {
      console.log("❌ Canal no existe:", channelId);
      return res.status(404).json({ error: "canal no encontrado" });
    }

    const existTpl = db
      .prepare(`SELECT id FROM message_templates WHERE id=?`)
      .get(templateId);

    if (!existTpl) {
      console.log("❌ Plantilla no existe:", templateId);
      return res.status(404).json({ error: "template no encontrado" });
    }

    const exist = db
      .prepare(
        `SELECT id FROM channel_template WHERE channel_id=? AND template_id=?`
      )
      .get(channelId, templateId);

    if (exist) {
      console.log("🔄 Actualizando relación existente");
      db.prepare(
        `UPDATE channel_template SET enabled=? WHERE id=?`
      ).run(enabled ? 1 : 0, exist.id);
    } else {
      console.log("➕ Insertando relación nueva");
      db.prepare(
        `
        INSERT INTO channel_template (channel_id, template_id, enabled)
        VALUES (?, ?, ?)
      `
      ).run(channelId, templateId, enabled ? 1 : 0);
    }

    res.json({ ok: true });
  }
);

/* ==================================================================
   10. SUBIR IMAGEN PARA PLANTILLA
================================================================== */
r.post(
  "/templates/upload-image",
  authMiddleware,
  requireAdmin,
  uploadTemplateImage.single("image"),
  (req, res) => {
    console.log("📥 POST /templates/upload-image FILE:", req.file);

    if (!req.file) {
      console.log("❌ No llegó archivo");
      return res.status(400).json({ error: "No se envió imagen" });
    }

    const imageUrl = "/uploads/templates/" + req.file.filename;

    console.log("📸 Imagen guardada en:", imageUrl);

    res.json({ ok: true, imageUrl });
  }
);

export default r;
