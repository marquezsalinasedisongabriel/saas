import { Router } from 'express'
import axios from "axios";
import { db } from "../db/index.js";
import { logger } from "../logger.js";
import { authMiddleware, requireAdmin } from '../middlewares/auth.js'

const router = Router();



router.use(authMiddleware)

const FB_APP_ID = process.env.FB_APP_ID;
const FB_APP_SECRET = process.env.FB_APP_SECRET;
const FB_REDIRECT_URI = process.env.FB_REDIRECT_URI;


router.post("/apps", (req, res) => {
  const { app_id, app_secret, redirect_uri, name, is_global } = req.body;

  try {
    const stmt = db.prepare(`
      INSERT INTO meta_apps (created_by_user_id, app_id, app_secret, redirect_uri, name, is_global)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      req.user.id,        // usuario autenticado
      app_id,
      app_secret,
      redirect_uri,
      name || null,
      is_global ? 1 : 0
    );

    res.json({ success: true, id: result.lastInsertRowid });

  } catch (err) {
    logger.error("Error creando Meta App", err);
    res.status(500).json({ error: err.message });
  }
});
router.get("/apps", (req, res) => {
  try {
    const apps = db.prepare(`
      SELECT *
      FROM meta_apps
      WHERE created_by_user_id = ?
         OR is_global = 1
    `).all(req.user.id);

    res.json(apps);

  } catch (err) {
    logger.error("Error listando Meta Apps", err);
    res.status(500).json({ error: err.message });
  }
});

router.delete("/apps/:id", (req, res) => {
  const appId = req.params.id;

  try {
    const stmt = db.prepare(`
      DELETE FROM meta_apps
      WHERE id = ? AND (created_by_user_id = ? OR is_global = 1)
    `);

    const result = stmt.run(appId, req.user.id);

    if (result.changes === 0) {
      return res.status(404).json({
        error: "App no encontrada o no tiene permiso para eliminarla"
      });
    }

    res.json({ success: true });

  } catch (err) {
    logger.error("Error eliminando Meta App", err);
    res.status(500).json({ error: err.message });
  }
});

router.put("/apps/:id", (req, res) => {
  const appId = req.params.id;
  const { app_id, app_secret, redirect_uri, name, is_global } = req.body;

  try {
    const stmt = db.prepare(`
      UPDATE meta_apps
      SET 
        app_id = ?, 
        app_secret = ?, 
        redirect_uri = ?, 
        name = ?, 
        is_global = ?
      WHERE id = ?
        AND created_by_user_id = ?
    `);

    const result = stmt.run(
      app_id,
      app_secret,
      redirect_uri,
      name || null,
      is_global ? 1 : 0,
      appId,
      req.user.id
    );

    if (result.changes === 0) {
      return res.status(404).json({
        error: "No se pudo actualizar. No existe o no tiene permisos."
      });
    }

    res.json({ success: true });

  } catch (err) {
    logger.error("Error actualizando Meta App", err);
    res.status(500).json({ error: err.message });
  }
});


// ===================================================================
// Helper: obtener conexión por canal + providerAccount
// ===================================================================
function getConnectionByChannelAndPA(channelId, providerAccountId) {
  try {
    logger.debug("Buscando conexión por canal + providerAccount", {
      channelId,
      providerAccountId
    });

    const row = db.prepare(`
      SELECT cc.*, c.label, p.code AS provider_code, p.id AS provider_id
      FROM channel_connections cc
      JOIN providers p ON p.id = cc.provider_id
      JOIN channels c ON c.id = cc.channel_id
      WHERE cc.channel_id = ? AND cc.provider_account_id = ?
    `).get(channelId, providerAccountId);

    logger.info("Conexión encontrada", row || { found: false });

    return row;
  } catch (err) {
    logger.error("Error en getConnectionByChannelAndPA", {
      message: err.message,
      stack: err.stack
    });
    return null;
  }
}



// ===================================================================
// 3) LISTAR CONEXIONES (versión corregida con prepare().all())
// ===================================================================
router.get("/connections", (req, res) => {
  logger.info("Listando conexiones Meta");

  try {
    const stmt = db.prepare("SELECT * FROM meta_connections");
    const rows = stmt.all();

    logger.info("Conexiones Meta listadas OK", { total_rows: rows.length });

    res.json(rows);
  } catch (err) {
    logger.error("Error listando conexiones Meta", {
      message: err.message,
      code: err.code,
      stack: err.stack
    });

    res.status(500).json({
      error: "Error fetching connections",
      detail: err.message
    });
  }
});

// ===================================================================
// 4) ELIMINAR CONEXIÓN
// ===================================================================
router.delete("/connections/:id", (req, res) => {
  logger.warn("Eliminando conexión Meta", { id: req.params.id });

  db.run(`DELETE FROM meta_connections WHERE id=?`, [req.params.id]);
  res.json({ success: true });
});

// ===================================================================
// 5) SYNC PÁGINAS
// ===================================================================
router.get("/pages/sync/:connectionId", async (req, res) => {
  logger.info("Sync páginas Facebook", { connectionId: req.params.connectionId });

  try {
    const connId = req.params.connectionId;

    const conn = db.prepare(
      `SELECT * FROM meta_connections WHERE id=?`
    ).get(connId);

    if (!conn) {
      logger.warn("Sync falló, conexión no encontrada", { connectionId: connId });
      return res.status(404).json({ error: "Connection not found" });
    }

    const response = await axios.get(
      `https://graph.facebook.com/v21.0/me/accounts`,
      { params: { access_token: conn.access_token } }
    );

    const pages = response.data.data;

    const insertStmt = db.prepare(`
      INSERT OR REPLACE INTO meta_pages (page_id, page_name, access_token, meta_connection_id)
      VALUES (?, ?, ?, ?)
    `);

    const transaction = db.transaction((pages) => {
      pages.forEach(p =>
        insertStmt.run(p.id, p.name, p.access_token, connId)
      );
    });

    transaction(pages);

    logger.info("Sync páginas completado", { pages_count: pages.length });

    res.json({ synced: pages.length, pages });
  } catch (error) {
    logger.error("Error en sync de páginas", {
      message: error.message,
      response: error.response?.data,
      stack: error.stack
    });
    res.status(500).json({ error: "Error syncing pages" });
  }
});

// ===================================================================
// 6) LISTAR PÁGINAS
// ===================================================================
router.get("/pages", (req, res) => {
  logger.info("Listando páginas Meta");

  try {
    const rows = db.prepare(`SELECT * FROM meta_pages`).all();
    res.json(rows);
  } catch (err) {
    logger.error("Error listando páginas Meta", {
      message: err.message,
      stack: err.stack
    });
    res.status(500).json({ error: err.message });
  }
});

// ===================================================================
// 7) ASIGNAR PERMISOS
// ===================================================================
router.post("/pages/:pageId/users", (req, res) => {
  const { user_id, role } = req.body;

  logger.info("Asignando permisos", {
    pageId: req.params.pageId,
    user_id,
    role
  });

  try {
    db.prepare(`
      INSERT OR IGNORE INTO meta_page_users (page_id, user_id, role)
      VALUES (?, ?, ?)
    `).run(req.params.pageId, user_id, role);

    res.json({ success: true });
  } catch (err) {
    logger.error("Error asignando permisos", {
      message: err.message,
      stack: err.stack
    });
    res.status(500).json({ error: err.message });
  }
});

// ===================================================================
// 8) QUITAR PERMISOS
// ===================================================================
router.delete("/pages/:pageId/users/:userId", (req, res) => {
  logger.warn("Quitando permisos", {
    pageId: req.params.pageId,
    userId: req.params.userId
  });

  db.prepare(
    `DELETE FROM meta_page_users WHERE page_id=? AND user_id=?`
  ).run(req.params.pageId, req.params.userId);

  res.json({ success: true });
});

// ===================================================================
// 9) WEBHOOK LEADS
// ===================================================================
router.post("/webhook", (req, res) => {
  logger.info("Webhook Meta recibido");

  const change = req.body.entry?.[0]?.changes?.[0];

  if (change && change.field === "leadgen") {
    const lead = change.value;

    logger.info("Lead entrante", lead);

    db.prepare(`
      INSERT INTO meta_leads (page_id, leadgen_id, raw_payload)
      VALUES (?, ?, ?)
    `).run(lead.page_id, lead.leadgen_id, JSON.stringify(lead));
  }

  res.sendStatus(200);
});

// ===================================================================
// 10) REFRESH TOKEN
// ===================================================================
router.get("/connections/:id/refresh", (req, res) => {
  logger.info("Refreshing Meta token", { id: req.params.id });

  const conn = db.prepare(
    `SELECT * FROM meta_connections WHERE id=?`
  ).get(req.params.id);

  if (!conn) {
    logger.warn("Refresh falló, conexión no encontrada", {
      id: req.params.id
    });
    return res.status(404).json({ error: "Connection not found" });
  }

  axios
    .get("https://graph.facebook.com/v21.0/oauth/access_token", {
      params: {
        grant_type: "fb_exchange_token",
        client_id: FB_APP_ID,
        client_secret: FB_APP_SECRET,
        fb_exchange_token: conn.access_token
      }
    })
    .then((refresh) => {
      db.prepare(
        `UPDATE meta_connections SET access_token=?, connected_at=datetime('now','localtime') WHERE id=?`
      ).run(refresh.data.access_token, req.params.id);

      logger.info("Token refrescado correctamente");

      res.json({ success: true });
    })
    .catch((err) => {
      logger.error("Error refrescando token", {
        message: err.message,
        response: err.response?.data,
        stack: err.stack
      });

      res.status(500).json({ error: "Error refreshing token" });
    });
});

export default router;
