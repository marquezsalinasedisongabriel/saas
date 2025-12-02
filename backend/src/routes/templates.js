// src/routes/users.routes.js
import { Router } from 'express'
import { db } from '../db/index.js'
import { authMiddleware, requireAdmin } from '../middlewares/auth.js'
import * as bcrypt from 'bcrypt';

const r = Router()

// Usamos authMiddleware para todas las rutas en este archivo
r.use(authMiddleware)

/* ────────────────────────────────────────────────────────────────────────────
   TEMPLATES - CRUD básico (mejorado con status y metadatos)
   ──────────────────────────────────────────────────────────────────────────── */
r.get("/templates", (_req, res) => {
  const rows = db.prepare(`
    SELECT id, name, content, content_email, email_subject, is_whatsapp, is_email,
           whatsapp_templates, status, approved_by, approved_at, created_at, updated_at
    FROM templates
    ORDER BY id DESC
  `).all();
  res.json({ templates: rows });
});
// 1) Solo plantillas para WhatsApp (is_whatsapp = 1)
r.get("/templates/whatsapp", (_req, res) => {
  const rows = db.prepare(`
    SELECT id, name, content, content_email, email_subject, is_whatsapp, is_email,
           whatsapp_templates, status, approved_by, approved_at, created_at, updated_at
    FROM templates
    WHERE is_whatsapp = 1
    ORDER BY id DESC
  `).all();
  res.json({ templates: rows });
});

r.get("/templates/email", (_req, res) => {
  const rows = db.prepare(`
    SELECT id, name, content, content_email, email_subject, is_whatsapp, is_email,
           whatsapp_templates, status, approved_by, approved_at, created_at, updated_at
    FROM templates
    WHERE is_email = 1
    ORDER BY id DESC
  `).all();
  res.json({ templates: rows });
});

// 3) Solo plantillas aprobadas y que sean WhatsApp
//    (asumo status = 'approved'; si tu DB usa otra representación, ajústalo)
r.get("/templates/whatsapp/approved", (_req, res) => {
  const rows = db.prepare(`
    SELECT id, name, content, content_email, email_subject, is_whatsapp, is_email,
           whatsapp_templates, status, approved_by, approved_at, created_at, updated_at
    FROM templates
    WHERE is_whatsapp = 1
      AND status = 'approved'
    ORDER BY id DESC
  `).all();
  res.json({ templates: rows });
});


r.get("/templates/:id", (req, res) => {
  const id = Number(req.params.id);
  const tpl = db.prepare(`
    SELECT id, name, content, content_email, email_subject, is_whatsapp, is_email,
           whatsapp_templates, status, approved_by, approved_at, created_at, updated_at
    FROM templates WHERE id = ?
  `).get(id);
  if (!tpl) return res.status(404).json({ error: "Template no encontrado" });
  res.json({ template: tpl });
});

r.post("/templates", (req, res) => {
  const {
    name,
    content = null,
    whatsapp_templates = null,
    content_email = null,
    email_subject = null,
    is_whatsapp = 1,
    is_email = 0,
    is_whatsapp_business = 0
  } = req.body || {};

  if (!name) return res.status(400).json({ error: "name es requerido" });

  // Si viene is_whatsapp_business, arrancar en pending_approval; si no, draft
  const initialStatus = Number(!!is_whatsapp_business) ? 'pending_approval' : 'draft';

  const info = db.prepare(`
    INSERT INTO templates
      (name, content, whatsapp_templates, content_email, email_subject, is_whatsapp, is_email,
       is_whatsapp_business, status, created_at)
    VALUES (?,?,?,?,?,?,?,?,?, datetime('now','localtime'))
  `).run(
    name,
    content,
    whatsapp_templates,
    content_email,
    email_subject,
    Number(!!is_whatsapp),
    Number(!!is_email),
    Number(!!is_whatsapp_business),
    initialStatus
  );

  const newId = info.lastInsertRowid;

  // Crear versión inicial (versión 1) si se proporcionó contenido
  const createdBy = req.user?.id ?? null;
  if (content || whatsapp_templates || content_email || email_subject) {
    db.prepare(`
      INSERT INTO template_versions
        (template_id, version, content, whatsapp_templates, created_by, created_at, notes)
      VALUES (?,?,?,?,?, datetime('now','localtime'), ?)
    `).run(newId, 1, content, whatsapp_templates, createdBy, "Initial version");
  }

  res.json({ ok: true, id: newId });
});

r.put("/templates/:id", (req, res) => {
  const id = Number(req.params.id);
  const {
    name, content, whatsapp_templates,
    content_email, email_subject,
    is_whatsapp, is_email, status, is_whatsapp_business
  } = req.body || {};

  // Si actualizan status a 'approved' por PUT, marcar approved_by/approved_at
  let approved_by = null;
  let approved_at = null;
  if (status === 'approved') {
    approved_by = req.user?.id ?? null;
    approved_at = db.prepare("SELECT datetime('now','localtime') as now").get().now;
  }

  // Si el nuevo status NO es 'approved' forzamos approved_by/approved_at a NULL
  const approved_by_param = status === 'approved' ? approved_by : null;
  const approved_at_param = status === 'approved' ? approved_at : null;

  db.prepare(`
    UPDATE templates SET
      name = COALESCE(?, name),
      content = COALESCE(?, content),
      whatsapp_templates = COALESCE(?, whatsapp_templates),
      content_email = COALESCE(?, content_email),
      email_subject = COALESCE(?, email_subject),
      is_whatsapp = COALESCE(?, is_whatsapp),
      is_email = COALESCE(?, is_email),
      is_whatsapp_business = COALESCE(?, is_whatsapp_business),
      status = COALESCE(?, status),
      approved_by = ?,
      approved_at = ?,
      updated_at = datetime('now','localtime')
    WHERE id = ?
  `).run(
    name ?? null,
    content ?? null,
    whatsapp_templates ?? null,
    content_email ?? null,
    email_subject ?? null,
    is_whatsapp === undefined ? null : Number(!!is_whatsapp),
    is_email === undefined ? null : Number(!!is_email),
    is_whatsapp_business === undefined ? null : Number(!!is_whatsapp_business),
    status ?? null,
    approved_by_param,
    approved_at_param,
    id
  );

  res.json({ ok: true });
});

r.delete("/templates/:id", (req, res) => {
  db.prepare("DELETE FROM templates WHERE id = ?").run(Number(req.params.id));
  res.json({ ok: true });
});

/* ────────────────────────────────────────────────────────────────────────────
   VERSIONS: crear / listar / obtener
   ──────────────────────────────────────────────────────────────────────────── */
r.get("/templates/:id/versions", (req, res) => {
  const template_id = Number(req.params.id);
  const rows = db.prepare(`
    SELECT id, template_id, version, content, whatsapp_templates, created_by, created_at, notes
    FROM template_versions
    WHERE template_id = ?
    ORDER BY version DESC
  `).all(template_id);
  res.json({ versions: rows });
});

r.get("/templates/:id/versions/:versionId", (req, res) => {
  const versionId = Number(req.params.versionId);
  const v = db.prepare(`
    SELECT id, template_id, version, content, whatsapp_templates, created_by, created_at, notes
    FROM template_versions WHERE id = ?
  `).get(versionId);
  if (!v) return res.status(404).json({ error: "version no encontrada" });
  res.json({ version: v });
});

r.post("/templates/:id/versions", (req, res) => {
  const template_id = Number(req.params.id);
  const { content = null, whatsapp_templates = null, notes = null, content_email = null, email_subject = null } = req.body || {};
  // calcular siguiente número de versión
  const last = db.prepare(`SELECT MAX(version) as v FROM template_versions WHERE template_id = ?`).get(template_id);
  const nextVersion = (last?.v || 0) + 1;
  const createdBy = req.user?.id ?? null;

  const info = db.prepare(`
    INSERT INTO template_versions
      (template_id, version, content, whatsapp_templates, created_by, created_at, notes)
    VALUES (?,?,?,?,?, datetime('now','localtime'), ?)
  `).run(template_id, nextVersion, content, whatsapp_templates, createdBy, notes);

  const versionId = info.lastInsertRowid;

  // Opcional: si también quieres actualizar campos de templates (no obligatorio)
  // no lo hacemos automáticamente para no sobreescribir la plantilla principal sin aprobación.

  // Si se incluye contenido_email/email_subject agregarlos a la plantilla actual (opcional)
  if (content_email !== null || email_subject !== null) {
    db.prepare(`
      UPDATE templates SET
        content_email = COALESCE(?, content_email),
        email_subject = COALESCE(?, email_subject),
        updated_at = datetime('now','localtime')
      WHERE id = ?
    `).run(content_email, email_subject, template_id);
  }

  res.json({ ok: true, version_id: versionId, version: nextVersion });
});

/* ────────────────────────────────────────────────────────────────────────────
   APROBACIONES: solicitar / listar / aprobar / rechazar
   ──────────────────────────────────────────────────────────────────────────── */
r.get("/templates/:id/approvals", (req, res) => {
  const template_id = Number(req.params.id);
  const rows = db.prepare(`
    SELECT id, template_id, version_id, requested_by, requested_at, status, reviewed_by, reviewed_at, review_notes, external_request_id
    FROM template_approvals
    WHERE template_id = ?
    ORDER BY requested_at DESC
  `).all(template_id);
  res.json({ approvals: rows });
});

r.post("/templates/:id/approvals", (req, res) => {
  const template_id = Number(req.params.id);
  const { version_id = null, external_request_id = null } = req.body || {};
  const requested_by = req.user?.id ?? null;

  // Crear registro de solicitud de aprobación
  const info = db.prepare(`
    INSERT INTO template_approvals
      (template_id, version_id, requested_by, requested_at, status, external_request_id)
    VALUES (?,?,?,?, 'pending', ?)
  `).run(template_id, version_id, requested_by, db.prepare("SELECT datetime('now','localtime') as now").get().now, external_request_id);

  const approvalId = info.lastInsertRowid;

  // Actualizar estado del template a pending_approval
  db.prepare(`
    UPDATE templates SET status = 'pending_approval', updated_at = datetime('now','localtime') WHERE id = ?
  `).run(template_id);

  res.json({ ok: true, approval_id: approvalId });
});

// Aprobar (solo admin/revisor)
r.post("/templates/approvals/:approvalId/approve", requireAdmin, (req, res) => {
  const approvalId = Number(req.params.approvalId);
  const { review_notes = null } = req.body || {};
  const reviewerId = req.user?.id ?? null;

  // obtener approval
  const approval = db.prepare(`SELECT * FROM template_approvals WHERE id = ?`).get(approvalId);
  if (!approval) return res.status(404).json({ error: "Approval no encontrado" });
  if (approval.status === 'approved') return res.status(400).json({ error: "Ya aprobado" });

  // marcar approval como approved
  db.prepare(`
    UPDATE template_approvals SET
      status = 'approved',
      reviewed_by = ?,
      reviewed_at = datetime('now','localtime'),
      review_notes = ?
    WHERE id = ?
  `).run(reviewerId, review_notes, approvalId);

  // Si la solicitud referencia una version, aplicar esa versión a la plantilla principal
  const templateId = approval.template_id;
  if (approval.version_id) {
    const version = db.prepare(`SELECT * FROM template_versions WHERE id = ?`).get(approval.version_id);
    if (version) {
      db.prepare(`
        UPDATE templates SET
          content = COALESCE(?, content),
          whatsapp_templates = COALESCE(?, whatsapp_templates),
          updated_at = datetime('now','localtime')
        WHERE id = ?
      `).run(version.content, version.whatsapp_templates, templateId);
    }
  }

  // marcar template como approved y setear metadatos approved_by/approved_at
  db.prepare(`
    UPDATE templates SET
      status = 'approved',
      approved_by = ?,
      approved_at = datetime('now','localtime'),
      updated_at = datetime('now','localtime')
    WHERE id = ?
  `).run(reviewerId, templateId);

  res.json({ ok: true });
});

// Rechazar (solo admin/revisor)
r.post("/templates/approvals/:approvalId/reject", requireAdmin, (req, res) => {
  const approvalId = Number(req.params.approvalId);
  const { review_notes = null } = req.body || {};
  const reviewerId = req.user?.id ?? null;

  const approval = db.prepare(`SELECT * FROM template_approvals WHERE id = ?`).get(approvalId);
  if (!approval) return res.status(404).json({ error: "Approval no encontrado" });
  if (approval.status === 'rejected') return res.status(400).json({ error: "Ya rechazado" });

  db.prepare(`
    UPDATE template_approvals SET
      status = 'rejected',
      reviewed_by = ?,
      reviewed_at = datetime('now','localtime'),
      review_notes = ?
    WHERE id = ?
  `).run(reviewerId, review_notes, approvalId);

  // establecer plantilla como 'rejected' (podrías querer mantener 'draft' o 'needs_changes' según flujo)
  db.prepare(`
    UPDATE templates SET
      status = 'rejected',
      updated_at = datetime('now','localtime')
    WHERE id = ?
  `).run(approval.template_id);

  res.json({ ok: true });
});

export default r;
