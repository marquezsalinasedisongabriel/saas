import { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { db } from '../db/index.js'
import { logger } from "../logger.js";
import { authMiddleware } from '../middlewares/auth.js'
import axios from "axios";

const r = Router()



// ===================================================================
// 1) LOGIN META
// ===================================================================
r.get("/api/meta/auth/login", (req, res) => {
  try {
    logger.info("Meta OAuth: inicio login", {
      user: req.user?.id || "no-auth",
      query: req.query
    });

    const { app_id } = req.query;

    // Validación inicial
    if (!app_id) {
      logger.warn("Falta el parámetro app_id");
      return res.status(400).json({ error: "Falta el parámetro app_id" });
    }

    // Buscar la app configurada
    const app = db.prepare(`SELECT * FROM meta_apps WHERE id=?`).get(app_id);

    if (!app) {
      logger.warn("Meta App no encontrada", { app_id });
      return res.status(404).json({ error: "App no encontrada" });
    }

    // ===== Generar redirect_uri dinámico =====
    const proto = req.headers["x-forwarded-proto"] || req.protocol;
    const host  = req.headers["x-forwarded-host"] || req.get("host");

    const redirectUri = `${proto}://${host}/api/meta/auth/callback`;

    logger.info("Redirect URI generado dinámicamente", {
      redirectUri,
      app_id: app.id
    });

    // ===== Construir URL hacia Meta/Facebook =====
    const url =
      `https://www.facebook.com/v24.0/dialog/oauth?` +
      `client_id=${app.app_id}&` +
      `redirect_uri=${encodeURIComponent(redirectUri)}&` +
      `state=${app.id}&` +
      `scope=pages_show_list,pages_manage_metadata,pages_read_engagement,leads_retrieval,business_management`;

    logger.info("Redirigiendo a Facebook OAuth", { url });

    // ===== Redirigir =====
    return res.redirect(url);
  } 
  catch (err) {
    logger.error("ERROR en /api/meta/auth/login", {
      message: err.message,
      stack: err.stack
    });

    return res.status(500).json({
      error: "Error interno iniciando OAuth con Meta",
      detail: err.message
    });
  }
});


// ===================================================================
// 2) CALLBACK META
// ===================================================================
r.get("/api/meta/auth/callback", async (req, res) => {
  logger.info("Meta OAuth: callback recibido", {
    query: req.query
  });

  try {
    const { code, state } = req.query;

    // --- Validar parámetros obligatorios ---
    if (!code || !state) {
      logger.warn("Meta OAuth: parámetros faltantes", { code, state });
      return res.status(400).send("Faltan parámetros en la autenticación");
    }

    // --- Buscar la app ---
    const app = db.prepare(`SELECT * FROM meta_apps WHERE id=?`).get(state);

    if (!app) {
      logger.error("Meta OAuth: App no encontrada en BD", { state });
      return res.status(400).send("App inválida o no registrada");
    }

    logger.info("Meta OAuth: App encontrada", {
      app_id: app.app_id,
      redirect_uri: app.redirect_uri
    });

    // --- Solicitar Access Token ---
    let token;
    try {
      token = await axios.get(
        "https://graph.facebook.com/v21.0/oauth/access_token",
        {
          params: {
            client_id: app.app_id,
            client_secret: app.app_secret,
            redirect_uri: app.redirect_uri,
            code
          }
        }
      );
    } catch (err) {
      logger.error("Meta OAuth: error obteniendo access token", {
        error: err.response?.data || err.message
      });
      return res.status(500).send("Error solicitando access token a Meta.");
    }

    const access_token = token.data.access_token;

    logger.info("Meta OAuth: access token recibido", {
      access_token_preview: access_token.substring(0,8) + "...",
    });

    // --- Obtener ID del usuario Meta ---
    let me;
    try {
      me = await axios.get(
        "https://graph.facebook.com/v21.0/me",
        { params: { access_token } }
      );
    } catch (err) {
      logger.error("Meta OAuth: error consultando /me", {
        error: err.response?.data || err.message
      });
      return res.status(500).send("Error obteniendo perfil Meta.");
    }

    logger.info("Meta OAuth: usuario Meta obtenido", {
      meta_user_id: me.data.id
    });

    // --- Guardar en BD ---
    try {
      const stmt = db.prepare(`
        INSERT INTO meta_connections (app_id, meta_user_id, access_token, connected_by_user_id)
        VALUES (?, ?, ?, ?)
      `);

      stmt.run(app.id, me.data.id, access_token, req.user.id);

      logger.info("Meta OAuth: conexión guardada en BD", {
        app_id: app.id,
        meta_user_id: me.data.id,
        user_id: req.user.id
      });
    } catch (err) {
      logger.error("Meta OAuth: error guardando en BD", {
        error: err.message
      });
      return res.status(500).send("Error guardando la conexión en la base de datos.");
    }

    res.send("Meta conectado correctamente! Puedes cerrar esta ventana.");

  } catch (err) {
    logger.fatal("Meta OAuth: error inesperado en callback", {
      error: err.stack || err
    });
    res.status(500).send("Error inesperado en la autenticación con Meta.");
  }
});


// POST /auth/login
r.post('/auth/login', async (req, res) => {
  try {
    const email = String(req.body?.email || '').toLowerCase().trim()
    const password = String(req.body?.password || '')

    if (!email || !password) {
      return res.status(400).json({ error: 'Email y password son requeridos' })
    }

    const user = db.prepare(
      'SELECT id, name, email, password_hash, role FROM users WHERE email=?'
    ).get(email)

    if (!user) return res.status(401).json({ error: 'Credenciales inválidas' })

    const ok = await bcrypt.compare(password, user.password_hash)
    if (!ok) return res.status(401).json({ error: 'Credenciales inválidas' })

    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET || 'dev-secret',
      { expiresIn: '7d' }
    )

    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role }
    })
  } catch (e) {
    res.status(500).json({ error: e.message || 'Auth error' })
  }
})

// GET /auth/me
r.get('/auth/me', authMiddleware, (req, res) => {
  const u = db.prepare('SELECT id, name, email, role FROM users WHERE id=?').get(req.user.id)
  res.json({ user: u || null })
})

export default r
