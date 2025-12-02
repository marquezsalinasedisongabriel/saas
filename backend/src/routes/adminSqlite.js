// src/routes/adminSqlite.js
import { Router } from "express";
import { getDb, validateQuery, ensureLimit } from "../sql/sqliteAdmin.js";
import { authMiddleware } from "../middlewares/auth.js";

const r = Router();

// Autenticación para todo el router
r.use(authMiddleware);

// Autorización: solo admin. Soporta user.role (string) o user.roles (array)
r.use((req, res, next) => {
  const roleStr = String(req.user?.role || "").toLowerCase();
  const rolesArr = Array.isArray(req.user?.roles)
    ? req.user.roles.map((x) => String(x).toLowerCase())
    : [];

  const isAdmin = roleStr === "admin" || rolesArr.includes("admin");
  if (!isAdmin) {
    return res.status(403).json({ error: "Acceso restringido (admin)." });
  }
  next();
});

// Ejecuta SELECT (con WITH opcional), solo lectura
r.post("/admin/sqlite/query", async (req, res) => {
  try {
    const { sql, params = {} } = req.body || {};
    if (!sql) return res.status(400).json({ error: "Falta 'sql'." });

    const safeSql = ensureLimit(validateQuery(sql)); // valida y agrega LIMIT si falta
    const db = getDb();

    const stmt = db.prepare(safeSql);
    const rows = stmt.all(params);
    const columns = rows.length ? Object.keys(rows[0]) : [];

    res.json({ ok: true, columns, rows, appliedSql: safeSql });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// (Opcional) endpoint de diagnóstico
r.get("/admin/sqlite/info", (_req, res) => {
  try {
    const db = getDb();
    // si llegó aquí, la conexión RO existe
    res.json({ ok: true, readonly: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

export default r;
