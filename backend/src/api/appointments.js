// src/api/appointments.js
import express from "express";
import { db } from "../db/index.js";

const router = express.Router();

/* =============== Helpers =============== */
const toSqlDateTime = (d) =>
  (d instanceof Date ? d : new Date(d))
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");

function addAudit(
  apptId,
  { actorUserId = null, actorContactId = null, action, changes = {} }
) {
  db.prepare(
    `
    INSERT INTO appointment_audit (appointment_id, actor_user_id, actor_contact_id, action, changes_json)
    VALUES (?,?,?,?,json(?))
  `
  ).run(
    apptId,
    actorUserId,
    actorContactId,
    action,
    JSON.stringify(changes || {})
  );
}

function ensureDuration({ start_at, end_at, service_id }) {
  if (end_at) return { start_at, end_at };
  if (!service_id) throw new Error("service_id requerido si no envías end_at");
  const svc = db
    .prepare(`SELECT default_duration_min FROM services WHERE id=?`)
    .get(service_id);
  const start = new Date(start_at);
  if (!svc) throw new Error("service no encontrado");
  const end = new Date(
    start.getTime() + (svc.default_duration_min || 30) * 60000
  );
  return { start_at: toSqlDateTime(start), end_at: toSqlDateTime(end) };
}

function fetchAppt(id) {
  const appt = db.prepare(`SELECT * FROM appointments WHERE id=?`).get(id);
  if (!appt) throw new Error("appointment not found");
  const resources = db
    .prepare(
      `
    SELECT ar.*, r.name, r.resource_type, r.user_id
    FROM appointment_resources ar JOIN resources r ON r.id=ar.resource_id
    WHERE ar.appointment_id=?
  `
    )
    .all(id);
  const payments = db
    .prepare(`SELECT * FROM appointment_payments WHERE appointment_id=?`)
    .all(id);
  return { ...appt, resources, payments };
}

/* =============== Listado =============== */
/**
 * GET /api/appointments
 * Filtros: from, to, status, resource_id, subject_contact_id, location_id
 */
router.get("/appointment", (req, res) => {
  try {
    const from = req.query.from
      ? toSqlDateTime(req.query.from)
      : "1900-01-01 00:00";
    const to = req.query.to ? toSqlDateTime(req.query.to) : "2999-12-31 23:59";
    const status = req.query.status;
    const resourceId = req.query.resource_id;
    const subjectId = req.query.subject_contact_id;
    const locationId = req.query.location_id;

    const where = [`a.start_at BETWEEN ? AND ?`];
    const params = [from, to];

    if (status) {
      where.push(`a.status = ?`);
      params.push(status);
    }
    if (subjectId) {
      where.push(`a.subject_contact_id = ?`);
      params.push(subjectId);
    }
    if (locationId) {
      where.push(`a.location_id = ?`);
      params.push(locationId);
    }
    if (resourceId) {
      where.push(
        `EXISTS (SELECT 1 FROM appointment_resources ar WHERE ar.appointment_id=a.id AND ar.resource_id=?)`
      );
      params.push(resourceId);
    }

    const rows = db
      .prepare(
        `
      SELECT a.*
      FROM appointments a
      WHERE ${where.join(" AND ")}
      ORDER BY a.start_at ASC
      LIMIT 500
    `
      )
      .all(...params);

    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

/* =============== Crear cita =============== */
/**
 * POST /api/appointments
 * body: { start_at, end_at?, timezone?, location_id?, address_override?,
 *         requested_by_contact_id?, subject_contact_id?,
 *         service_id?, reason_id?, notes?,
 *         total_amount?, discount_amount?, discount_reason?,
 *         payment_status?, payment_method?,
 *         channel_id?, bot_id?, external_ref?, meta_json?,
 *         resources: [{resource_id, role}], created_by_user_id? }
 */
router.post("/appointment", (req, res) => {
  const b = req.body || {};
  try {
    if (!b.start_at && !b.end_at) throw new Error("start_at requerido");
    const { start_at, end_at } = ensureDuration(b);

    const code =
      (b.code && String(b.code)) ||
      `CIT-${new Date()
        .toISOString()
        .slice(0, 10)
        .replace(/-/g, "")}-${Math.random()
        .toString(16)
        .slice(2, 6)
        .toUpperCase()}`;
    const insert = db
      .prepare(
        `
      INSERT INTO appointments (
        tenant_id, code, status, source, requires_approval,
        start_at, end_at, timezone, location_id, address_override,
        requested_by_contact_id, subject_contact_id, created_by_user_id,
        service_id, reason_id, notes,
        total_amount, discount_amount, discount_reason,
        payment_status, payment_method, invoice_id, billing_info_json,
        channel_id, bot_id, external_ref, meta_json
      ) VALUES (?,?,?,?,?,
                ?,?,?,?,?,
                ?,?,?,?,
                ?,?,
                ?,?,?,?,
                ?,?,?,?)
    `
      )
      .run(
        b.tenant_id ?? null,
        code,
        b.status || "pending_approval",
        b.source || "other",
        b.requires_approval ? 1 : 0,
        start_at,
        end_at,
        b.timezone || "America/Guayaquil",
        b.location_id ?? null,
        b.address_override ?? null,
        b.requested_by_contact_id ?? null,
        b.subject_contact_id ?? null,
        b.created_by_user_id ?? null,
        b.service_id ?? null,
        b.reason_id ?? null,
        b.notes ?? null,
        b.total_amount ?? 0,
        b.discount_amount ?? 0,
        b.discount_reason ?? null,
        b.payment_status || "unpaid",
        b.payment_method ?? null,
        b.invoice_id ?? null,
        b.billing_info_json ? JSON.stringify(b.billing_info_json) : null,
        b.channel_id ?? null,
        b.bot_id ?? null,
        b.external_ref ?? null,
        b.meta_json ? JSON.stringify(b.meta_json) : null
      );
    const apptId = insert.lastInsertRowid;

    // resources
    const resources = Array.isArray(b.resources) ? b.resources : [];
    const stmtRes = db.prepare(
      `INSERT INTO appointment_resources (appointment_id, resource_id, role) VALUES (?,?,?)`
    );
    for (const r of resources) {
      if (!r?.resource_id) continue;
      stmtRes.run(apptId, r.resource_id, r.role || null); // triggers preven solapamiento
    }

    addAudit(apptId, {
      actorUserId: b.created_by_user_id ?? null,
      action: "create",
      changes: b,
    });
    res.json({ ok: true, data: fetchAppt(apptId) });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

/* =============== Actualizar cita =============== */
router.patch("/appointment/:id", (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  try {
    const appt = db.prepare(`SELECT * FROM appointments WHERE id=?`).get(id);
    if (!appt) throw new Error("appointment not found");

    // si cambian tiempos o servicio, recalcular end_at si no viene
    let start_at = b.start_at || appt.start_at;
    let end_at = b.end_at || appt.end_at;
    if (b.start_at && !b.end_at && (b.service_id || appt.service_id)) {
      const calc = ensureDuration({
        start_at: b.start_at,
        end_at: null,
        service_id: b.service_id || appt.service_id,
      });
      start_at = calc.start_at;
      end_at = calc.end_at;
    }

    const fields = [
      ["status", b.status],
      [
        "requires_approval",
        b.requires_approval == null ? undefined : b.requires_approval ? 1 : 0,
      ],
      ["start_at", start_at],
      ["end_at", end_at],
      ["timezone", b.timezone],
      ["location_id", b.location_id],
      ["address_override", b.address_override],
      ["requested_by_contact_id", b.requested_by_contact_id],
      ["subject_contact_id", b.subject_contact_id],
      ["service_id", b.service_id],
      ["reason_id", b.reason_id],
      ["notes", b.notes],
      ["total_amount", b.total_amount],
      ["discount_amount", b.discount_amount],
      ["discount_reason", b.discount_reason],
      ["payment_status", b.payment_status],
      ["payment_method", b.payment_method],
      ["invoice_id", b.invoice_id],
      [
        "billing_info_json",
        b.billing_info_json
          ? JSON.stringify(b.billing_info_json)
          : b.billing_info_json === null
          ? null
          : undefined,
      ],
      ["approved_at", b.approved_at],
      ["approved_by_user_id", b.approved_by_user_id],
      ["canceled_at", b.canceled_at],
      ["canceled_by_user_id", b.canceled_by_user_id],
      ["cancel_reason", b.cancel_reason],
      ["rescheduled_from_id", b.rescheduled_from_id],
      ["channel_id", b.channel_id],
      ["bot_id", b.bot_id],
      ["external_ref", b.external_ref],
      [
        "meta_json",
        b.meta_json
          ? JSON.stringify(b.meta_json)
          : b.meta_json === null
          ? null
          : undefined,
      ],
    ].filter(([_, v]) => v !== undefined);

    if (!fields.length) return res.json({ ok: true, data: fetchAppt(id) });

    const setSql = fields.map(([k]) => `${k}=?`).join(", ");
    const params = fields.map(([_, v]) => v);
    db.prepare(
      `UPDATE appointments SET ${setSql}, updated_at=(datetime('now','localtime')) WHERE id=?`
    ).run(...params, id);

    addAudit(id, {
      actorUserId: b.actor_user_id ?? null,
      action: "update",
      changes: b,
    });
    res.json({ ok: true, data: fetchAppt(id) });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

/* =============== Recursos asignados =============== */
router.post("/appointment/:id/resources", (req, res) => {
  const id = Number(req.params.id);
  const { resource_id, role } = req.body || {};
  try {
    if (!resource_id) throw new Error("resource_id requerido");
    db.prepare(
      `INSERT INTO appointment_resources (appointment_id, resource_id, role) VALUES (?,?,?)`
    ).run(id, resource_id, role || null); // trigger evita solapamiento
    addAudit(id, { action: "add_resource", changes: { resource_id, role } });
    res.json({ ok: true, data: fetchAppt(id) });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.delete("/appointment/:id/resources/:rid", (req, res) => {
  const id = Number(req.params.id);
  const rid = Number(req.params.rid);
  try {
    db.prepare(
      `DELETE FROM appointment_resources WHERE appointment_id=? AND resource_id=?`
    ).run(id, rid);
    addAudit(id, { action: "remove_resource", changes: { resource_id: rid } });
    res.json({ ok: true, data: fetchAppt(id) });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

/* =============== Pagos =============== */
router.post("/appointment/:id/payments", (req, res) => {
  const id = Number(req.params.id);
  const {
    amount,
    method,
    reference,
    currency,
    captured_by_user_id,
    meta_json,
  } = req.body || {};
  try {
    if (!amount || !method) throw new Error("amount y method requeridos");
    db.prepare(
      `
      INSERT INTO appointment_payments (appointment_id, amount, method, reference, currency, captured_by_user_id, meta_json)
      VALUES (?,?,?,?,?,?,?)
    `
    ).run(
      id,
      amount,
      method,
      reference || null,
      currency || "USD",
      captured_by_user_id || null,
      meta_json ? JSON.stringify(meta_json) : null
    );

    // actualizar estado de pago si corresponde
    const sum =
      db
        .prepare(
          `SELECT SUM(amount) s FROM appointment_payments WHERE appointment_id=?`
        )
        .get(id).s || 0;
    const total =
      db.prepare(`SELECT total_amount t FROM appointments WHERE id=?`).get(id)
        .t || 0;
    const status = sum === 0 ? "unpaid" : sum < total ? "partial" : "paid";
    db.prepare(`UPDATE appointments SET payment_status=? WHERE id=?`).run(
      status,
      id
    );

    addAudit(id, {
      action: "add_payment",
      changes: { amount, method, reference },
    });
    res.json({ ok: true, data: fetchAppt(id) });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

/* =============== Disponibilidad por recurso =============== */
/**
 * GET /api/appointments/availability?resource_id=1&date=YYYY-MM-DD
 * Retorna “slots” [ { start, end, available: true/false } ]
 */
router.get("/appointment/availability", (req, res) => {
  try {
    const resourceId = Number(req.query.resource_id);
    const day = req.query.date; // YYYY-MM-DD
    if (!resourceId || !day) throw new Error("resource_id y date requeridos");

    // horarios base del día
    const weekday = new Date(`${day}T00:00:00`).getDay(); // 0..6
    const rules = db
      .prepare(
        `
      SELECT start_time, end_time FROM schedule_rules
      WHERE resource_id=? AND weekday=? AND is_active=1
        AND (effective_from IS NULL OR date(?) >= date(effective_from))
        AND (effective_to   IS NULL OR date(?) <= date(effective_to))
    `
      )
      .all(resourceId, weekday, day, day);

    // bloqueos
    const blk = db
      .prepare(
        `
      SELECT starts_at, ends_at FROM schedule_blackouts
      WHERE resource_id=? AND date(starts_at)<=date(?) AND date(ends_at)>=date(?)
    `
      )
      .all(resourceId, day, day);

    // citas ocupadas
    const busy = db
      .prepare(
        `
      SELECT a.start_at, a.end_at
      FROM appointments a
      JOIN appointment_resources ar ON ar.appointment_id=a.id
      WHERE ar.resource_id=?
        AND a.status IN ('pending_approval','confirmed')
        AND date(a.start_at)=date(?)
    `
      )
      .all(resourceId, day);

    // construir slots cada 15 min (ajusta si quieres)
    const stepMin = 15;
    const toDate = (s) => new Date(s.replace(" ", "T"));
    const slots = [];
    for (const r of rules) {
      const s = new Date(`${day}T${r.start_time}:00`);
      const e = new Date(`${day}T${r.end_time}:00`);
      for (
        let t = new Date(s);
        t < e;
        t = new Date(t.getTime() + stepMin * 60000)
      ) {
        const te = new Date(t.getTime() + stepMin * 60000);
        // choca con blackout?
        const inBlk = blk.some(
          (b) => !(te <= toDate(b.starts_at) || t >= toDate(b.ends_at))
        );
        // choca con citas?
        const inBusy = busy.some(
          (b) => !(te <= toDate(b.start_at) || t >= toDate(b.end_at))
        );
        slots.push({
          start: toSqlDateTime(t),
          end: toSqlDateTime(te),
          available: !inBlk && !inBusy,
        });
      }
    }
    res.json({ ok: true, data: slots });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.get("/config", (req, res) => {
  try {
    const services = db
      .prepare(
        `SELECT id, name, default_duration_min, price FROM services ORDER BY name`
      )
      .all();
    const resources = db
      .prepare(
        `SELECT id, name, resource_type, user_id FROM resources ORDER BY name`
      )
      .all();
    const locations = db
      .prepare(`SELECT id, name, address FROM locations ORDER BY name`)
      .all();
    const reasons = db
      .prepare(`SELECT id, name FROM appointment_reasons ORDER BY name`)
      .all();
    const channels = db
      .prepare(`SELECT id, name, code FROM channels ORDER BY id`)
      .all();
    const settings = db.prepare(`SELECT key, value FROM system_settings`).all();

    res.json({
      ok: true,
      data: {
        services,
        resources,
        locations,
        reasons,
        channels,
        settings: settings.reduce(
          (acc, s) => ({ ...acc, [s.key]: s.value }),
          {}
        ),
      },
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Listar
router.get("/services", (req, res) => {
  try {
    const rows = db.prepare(`SELECT * FROM services ORDER BY name`).all();
    res.json({ ok: true, data: rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Obtener uno
router.get("/services/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const svc = db.prepare(`SELECT * FROM services WHERE id=?`).get(id);
    if (!svc) return res.status(404).json({ ok: false, error: "not found" });
    res.json({ ok: true, data: svc });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Crear
router.post("/services", (req, res) => {
  try {
    const b = req.body || {};
    const insert = db
      .prepare(
        `
      INSERT INTO services (name, default_duration_min, price, meta_json)
      VALUES (?,?,?,?)
    `
      )
      .run(
        b.name,
        b.default_duration_min ?? 30,
        b.price ?? 0,
        b.meta_json ? JSON.stringify(b.meta_json) : null
      );
    const newId = insert.lastInsertRowid;
    const created = db.prepare(`SELECT * FROM services WHERE id=?`).get(newId);
    res.json({ ok: true, data: created });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// Actualizar
router.patch("/services/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const fields = [];
    const params = [];
    if (b.name !== undefined) {
      fields.push("name=?");
      params.push(b.name);
    }
    if (b.default_duration_min !== undefined) {
      fields.push("default_duration_min=?");
      params.push(b.default_duration_min);
    }
    if (b.price !== undefined) {
      fields.push("price=?");
      params.push(b.price);
    }
    if (b.meta_json !== undefined) {
      fields.push("meta_json=?");
      params.push(b.meta_json ? JSON.stringify(b.meta_json) : null);
    }

    if (!fields.length)
      return res.json({
        ok: true,
        data: db.prepare(`SELECT * FROM services WHERE id=?`).get(id),
      });

    db.prepare(
      `UPDATE services SET ${fields.join(
        ", "
      )}, updated_at=(datetime('now','localtime')) WHERE id=?`
    ).run(...params, id);
    const updated = db.prepare(`SELECT * FROM services WHERE id=?`).get(id);
    res.json({ ok: true, data: updated });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// Borrar
router.delete("/services/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM services WHERE id=?`).run(id);
    res.json({ ok: true, data: { id } });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

export default router;
