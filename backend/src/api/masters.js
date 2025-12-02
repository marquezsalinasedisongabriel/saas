// src/api/masters.js
import express from "express";
import { db } from "../db/index.js";

const router = express.Router();

/**
 * Helpers
 */
const sendError = (res, code = 500, msg = "internal error") =>
  res.status(code).json({ ok: false, error: msg });

/* ==========================
   Locations
   GET /locations
   GET /locations/:id
   POST /locations
   PATCH /locations/:id
   DELETE /locations/:id
   ========================== */
router.get("/locations", (req, res) => {
  try {
    const rows = db.prepare(`SELECT * FROM locations ORDER BY name`).all();
    res.json({ ok: true, data: rows });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

router.get("/locations/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const row = db.prepare(`SELECT * FROM locations WHERE id=?`).get(id);
    if (!row) return sendError(res, 404, "not found");
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

router.post("/locations", (req, res) => {
  try {
    const b = req.body || {};
    if (!b.name) return sendError(res, 400, "name requerido");
    const insert = db
      .prepare(
        `INSERT INTO locations (tenant_id, code, name, address, timezone, geo_json, is_active)
         VALUES (?,?,?,?,?,?,?)`
      )
      .run(
        b.tenant_id ?? null,
        b.code ?? null,
        b.name,
        b.address ?? null,
        b.timezone ?? "America/Guayaquil",
        b.geo_json ? JSON.stringify(b.geo_json) : null,
        b.is_active == null ? 1 : b.is_active ? 1 : 0
      );
    const row = db
      .prepare(`SELECT * FROM locations WHERE id=?`)
      .get(insert.lastInsertRowid);
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 400, e.message);
  }
});

router.patch("/locations/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const fields = [];
    const params = [];
    if (b.tenant_id !== undefined) {
      fields.push("tenant_id=?");
      params.push(b.tenant_id);
    }
    if (b.code !== undefined) {
      fields.push("code=?");
      params.push(b.code);
    }
    if (b.name !== undefined) {
      fields.push("name=?");
      params.push(b.name);
    }
    if (b.address !== undefined) {
      fields.push("address=?");
      params.push(b.address);
    }
    if (b.timezone !== undefined) {
      fields.push("timezone=?");
      params.push(b.timezone);
    }
    if (b.geo_json !== undefined) {
      fields.push("geo_json=?");
      params.push(b.geo_json ? JSON.stringify(b.geo_json) : null);
    }
    if (b.is_active !== undefined) {
      fields.push("is_active=?");
      params.push(b.is_active ? 1 : 0);
    }

    if (!fields.length) {
      const row = db.prepare(`SELECT * FROM locations WHERE id=?`).get(id);
      return res.json({ ok: true, data: row });
    }

    db.prepare(
      `UPDATE locations SET ${fields.join(
        ", "
      )}, created_at = COALESCE(created_at, (datetime('now','localtime'))) WHERE id=?`
    ).run(...params, id);

    const row = db.prepare(`SELECT * FROM locations WHERE id=?`).get(id);
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 400, e.message);
  }
});

router.delete("/locations/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM locations WHERE id=?`).run(id);
    res.json({ ok: true, data: { id } });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

/* ==========================
   Resources
   /resources
   ========================== */
router.get("/resources", (req, res) => {
  try {
    const rows = db.prepare(`SELECT * FROM resources ORDER BY name`).all();
    res.json({ ok: true, data: rows });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

router.get("/resources/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const row = db.prepare(`SELECT * FROM resources WHERE id=?`).get(id);
    if (!row) return sendError(res, 404, "not found");
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

router.post("/resources", (req, res) => {
  try {
    const b = req.body || {};
    if (!b.resource_type) return sendError(res, 400, "resource_type requerido");
    if (!b.name) return sendError(res, 400, "name requerido");
    const insert = db
      .prepare(
        `INSERT INTO resources (tenant_id, location_id, resource_type, name, user_id, capacity, meta_json, is_active)
         VALUES (?,?,?,?,?,?,?,?)`
      )
      .run(
        b.tenant_id ?? null,
        b.location_id ?? null,
        b.resource_type,
        b.name,
        b.user_id ?? null,
        b.capacity ?? null,
        b.meta_json ? JSON.stringify(b.meta_json) : null,
        b.is_active == null ? 1 : b.is_active ? 1 : 0
      );
    const row = db
      .prepare(`SELECT * FROM resources WHERE id=?`)
      .get(insert.lastInsertRowid);
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 400, e.message);
  }
});

router.patch("/resources/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const fields = [];
    const params = [];
    if (b.tenant_id !== undefined) {
      fields.push("tenant_id=?");
      params.push(b.tenant_id);
    }
    if (b.location_id !== undefined) {
      fields.push("location_id=?");
      params.push(b.location_id);
    }
    if (b.resource_type !== undefined) {
      fields.push("resource_type=?");
      params.push(b.resource_type);
    }
    if (b.name !== undefined) {
      fields.push("name=?");
      params.push(b.name);
    }
    if (b.user_id !== undefined) {
      fields.push("user_id=?");
      params.push(b.user_id);
    }
    if (b.capacity !== undefined) {
      fields.push("capacity=?");
      params.push(b.capacity);
    }
    if (b.meta_json !== undefined) {
      fields.push("meta_json=?");
      params.push(b.meta_json ? JSON.stringify(b.meta_json) : null);
    }
    if (b.is_active !== undefined) {
      fields.push("is_active=?");
      params.push(b.is_active ? 1 : 0);
    }

    if (!fields.length) {
      const row = db.prepare(`SELECT * FROM resources WHERE id=?`).get(id);
      return res.json({ ok: true, data: row });
    }

    db.prepare(
      `UPDATE resources SET ${fields.join(
        ", "
      )}, updated_at=(datetime('now','localtime')) WHERE id=?`
    ).run(...params, id);

    const row = db.prepare(`SELECT * FROM resources WHERE id=?`).get(id);
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 400, e.message);
  }
});

router.delete("/resources/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM resources WHERE id=?`).run(id);
    res.json({ ok: true, data: { id } });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

/* ==========================
   Services
   /services
   ========================== */
router.get("/services", (req, res) => {
  try {
    const rows = db.prepare(`SELECT * FROM services ORDER BY name`).all();
    res.json({ ok: true, data: rows });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

router.get("/services/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const row = db.prepare(`SELECT * FROM services WHERE id=?`).get(id);
    if (!row) return sendError(res, 404, "not found");
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

router.post("/services", (req, res) => {
  try {
    const b = req.body || {};
    if (!b.name) return sendError(res, 400, "name requerido");
    const insert = db
      .prepare(
        `INSERT INTO services (tenant_id, category_id, code, name, default_duration_min, base_price, requires_approval, requires_room, meta_json, is_active)
         VALUES (?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        b.tenant_id ?? null,
        b.category_id ?? null,
        b.code ?? null,
        b.name,
        b.default_duration_min ?? 30,
        b.base_price ?? 0,
        b.requires_approval ? 1 : 0,
        b.requires_room ? 1 : 0,
        b.meta_json ? JSON.stringify(b.meta_json) : null,
        b.is_active == null ? 1 : b.is_active ? 1 : 0
      );
    const row = db
      .prepare(`SELECT * FROM services WHERE id=?`)
      .get(insert.lastInsertRowid);
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 400, e.message);
  }
});

router.patch("/services/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const fields = [];
    const params = [];
    if (b.tenant_id !== undefined) {
      fields.push("tenant_id=?");
      params.push(b.tenant_id);
    }
    if (b.category_id !== undefined) {
      fields.push("category_id=?");
      params.push(b.category_id);
    }
    if (b.code !== undefined) {
      fields.push("code=?");
      params.push(b.code);
    }
    if (b.name !== undefined) {
      fields.push("name=?");
      params.push(b.name);
    }
    if (b.default_duration_min !== undefined) {
      fields.push("default_duration_min=?");
      params.push(b.default_duration_min);
    }
    if (b.base_price !== undefined) {
      fields.push("base_price=?");
      params.push(b.base_price);
    }
    if (b.requires_approval !== undefined) {
      fields.push("requires_approval=?");
      params.push(b.requires_approval ? 1 : 0);
    }
    if (b.requires_room !== undefined) {
      fields.push("requires_room=?");
      params.push(b.requires_room ? 1 : 0);
    }
    if (b.meta_json !== undefined) {
      fields.push("meta_json=?");
      params.push(b.meta_json ? JSON.stringify(b.meta_json) : null);
    }
    if (b.is_active !== undefined) {
      fields.push("is_active=?");
      params.push(b.is_active ? 1 : 0);
    }

    if (!fields.length) {
      const row = db.prepare(`SELECT * FROM services WHERE id=?`).get(id);
      return res.json({ ok: true, data: row });
    }

    db.prepare(
      `UPDATE services SET ${fields.join(
        ", "
      )}, updated_at=(datetime('now','localtime')) WHERE id=?`
    ).run(...params, id);

    const row = db.prepare(`SELECT * FROM services WHERE id=?`).get(id);
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 400, e.message);
  }
});

router.delete("/services/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM services WHERE id=?`).run(id);
    res.json({ ok: true, data: { id } });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

/* ==========================
   Appointment reasons
   /appointment-reasons
   ========================== */
router.get("/appointment-reasons", (req, res) => {
  try {
    const rows = db
      .prepare(`SELECT * FROM appointment_reasons ORDER BY name`)
      .all();
    res.json({ ok: true, data: rows });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

router.get("/appointment-reasons/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const row = db
      .prepare(`SELECT * FROM appointment_reasons WHERE id=?`)
      .get(id);
    if (!row) return sendError(res, 404, "not found");
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

router.post("/appointment-reasons", (req, res) => {
  try {
    const b = req.body || {};
    if (!b.name) return sendError(res, 400, "name requerido");
    const insert = db
      .prepare(
        `INSERT INTO appointment_reasons (tenant_id, code, name) VALUES (?,?,?)`
      )
      .run(b.tenant_id ?? null, b.code ?? null, b.name);
    const row = db
      .prepare(`SELECT * FROM appointment_reasons WHERE id=?`)
      .get(insert.lastInsertRowid);
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 400, e.message);
  }
});

router.patch("/appointment-reasons/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const fields = [];
    const params = [];
    if (b.tenant_id !== undefined) {
      fields.push("tenant_id=?");
      params.push(b.tenant_id);
    }
    if (b.code !== undefined) {
      fields.push("code=?");
      params.push(b.code);
    }
    if (b.name !== undefined) {
      fields.push("name=?");
      params.push(b.name);
    }

    if (!fields.length) {
      const row = db
        .prepare(`SELECT * FROM appointment_reasons WHERE id=?`)
        .get(id);
      return res.json({ ok: true, data: row });
    }

    db.prepare(
      `UPDATE appointment_reasons SET ${fields.join(
        ", "
      )}, updated_at=(datetime('now','localtime')) WHERE id=?`
    ).run(...params, id);
    const row = db
      .prepare(`SELECT * FROM appointment_reasons WHERE id=?`)
      .get(id);
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 400, e.message);
  }
});

router.delete("/appointment-reasons/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM appointment_reasons WHERE id=?`).run(id);
    res.json({ ok: true, data: { id } });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

/* ==========================
   Schedule rules
   /schedule-rules
   ========================== */
router.get("/schedule-rules", (req, res) => {
  try {
    const rows = db
      .prepare(
        `SELECT * FROM schedule_rules ORDER BY resource_id, weekday, start_time`
      )
      .all();
    res.json({ ok: true, data: rows });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

router.get("/schedule-rules/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const row = db.prepare(`SELECT * FROM schedule_rules WHERE id=?`).get(id);
    if (!row) return sendError(res, 404, "not found");
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

router.post("/schedule-rules", (req, res) => {
  try {
    const b = req.body || {};
    if (b.weekday == null)
      return sendError(res, 400, "weekday requerido (0-6)");
    if (!b.start_time || !b.end_time)
      return sendError(res, 400, "start_time y end_time requeridos");
    const insert = db
      .prepare(
        `INSERT INTO schedule_rules (tenant_id, location_id, resource_id, weekday, start_time, end_time, effective_from, effective_to, is_active)
       VALUES (?,?,?,?,?,?,?,?,?)`
      )
      .run(
        b.tenant_id ?? null,
        b.location_id ?? null,
        b.resource_id ?? null,
        b.weekday,
        b.start_time,
        b.end_time,
        b.effective_from ?? null,
        b.effective_to ?? null,
        b.is_active == null ? 1 : b.is_active ? 1 : 0
      );
    const row = db
      .prepare(`SELECT * FROM schedule_rules WHERE id=?`)
      .get(insert.lastInsertRowid);
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 400, e.message);
  }
});

router.patch("/schedule-rules/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const fields = [];
    const params = [];
    if (b.tenant_id !== undefined) {
      fields.push("tenant_id=?");
      params.push(b.tenant_id);
    }
    if (b.location_id !== undefined) {
      fields.push("location_id=?");
      params.push(b.location_id);
    }
    if (b.resource_id !== undefined) {
      fields.push("resource_id=?");
      params.push(b.resource_id);
    }
    if (b.weekday !== undefined) {
      fields.push("weekday=?");
      params.push(b.weekday);
    }
    if (b.start_time !== undefined) {
      fields.push("start_time=?");
      params.push(b.start_time);
    }
    if (b.end_time !== undefined) {
      fields.push("end_time=?");
      params.push(b.end_time);
    }
    if (b.effective_from !== undefined) {
      fields.push("effective_from=?");
      params.push(b.effective_from);
    }
    if (b.effective_to !== undefined) {
      fields.push("effective_to=?");
      params.push(b.effective_to);
    }
    if (b.is_active !== undefined) {
      fields.push("is_active=?");
      params.push(b.is_active ? 1 : 0);
    }

    if (!fields.length) {
      const row = db.prepare(`SELECT * FROM schedule_rules WHERE id=?`).get(id);
      return res.json({ ok: true, data: row });
    }

    db.prepare(
      `UPDATE schedule_rules SET ${fields.join(
        ", "
      )}, updated_at=(datetime('now','localtime')) WHERE id=?`
    ).run(...params, id);
    const row = db.prepare(`SELECT * FROM schedule_rules WHERE id=?`).get(id);
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 400, e.message);
  }
});

router.delete("/schedule-rules/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM schedule_rules WHERE id=?`).run(id);
    res.json({ ok: true, data: { id } });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

/* ==========================
   Schedule blackouts
   /schedule-blackouts
   ========================== */
router.get("/schedule-blackouts", (req, res) => {
  try {
    const rows = db
      .prepare(`SELECT * FROM schedule_blackouts ORDER BY starts_at`)
      .all();
    res.json({ ok: true, data: rows });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

router.get("/schedule-blackouts/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const row = db
      .prepare(`SELECT * FROM schedule_blackouts WHERE id=?`)
      .get(id);
    if (!row) return sendError(res, 404, "not found");
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

router.post("/schedule-blackouts", (req, res) => {
  try {
    const b = req.body || {};
    if (!b.starts_at || !b.ends_at)
      return sendError(res, 400, "starts_at y ends_at requeridos");
    const insert = db
      .prepare(
        `INSERT INTO schedule_blackouts (tenant_id, location_id, resource_id, starts_at, ends_at, reason)
       VALUES (?,?,?,?,?,?)`
      )
      .run(
        b.tenant_id ?? null,
        b.location_id ?? null,
        b.resource_id ?? null,
        b.starts_at,
        b.ends_at,
        b.reason ?? null
      );
    const row = db
      .prepare(`SELECT * FROM schedule_blackouts WHERE id=?`)
      .get(insert.lastInsertRowid);
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 400, e.message);
  }
});

router.patch("/schedule-blackouts/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const fields = [];
    const params = [];
    if (b.tenant_id !== undefined) {
      fields.push("tenant_id=?");
      params.push(b.tenant_id);
    }
    if (b.location_id !== undefined) {
      fields.push("location_id=?");
      params.push(b.location_id);
    }
    if (b.resource_id !== undefined) {
      fields.push("resource_id=?");
      params.push(b.resource_id);
    }
    if (b.starts_at !== undefined) {
      fields.push("starts_at=?");
      params.push(b.starts_at);
    }
    if (b.ends_at !== undefined) {
      fields.push("ends_at=?");
      params.push(b.ends_at);
    }
    if (b.reason !== undefined) {
      fields.push("reason=?");
      params.push(b.reason);
    }

    if (!fields.length) {
      const row = db
        .prepare(`SELECT * FROM schedule_blackouts WHERE id=?`)
        .get(id);
      return res.json({ ok: true, data: row });
    }

    db.prepare(
      `UPDATE schedule_blackouts SET ${fields.join(
        ", "
      )}, updated_at=(datetime('now','localtime')) WHERE id=?`
    ).run(...params, id);
    const row = db
      .prepare(`SELECT * FROM schedule_blackouts WHERE id=?`)
      .get(id);
    res.json({ ok: true, data: row });
  } catch (e) {
    sendError(res, 400, e.message);
  }
});

router.delete("/schedule-blackouts/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM schedule_blackouts WHERE id=?`).run(id);
    res.json({ ok: true, data: { id } });
  } catch (e) {
    sendError(res, 500, e.message);
  }
});

export default router;
