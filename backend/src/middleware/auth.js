// src/middleware/auth.js
import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'

const JWT_SECRET = env.JWT_SECRET || process.env.JWT_SECRET || 'change-me-in-env'

// Rutas públicas que NO requieren token
// Usa req.originalUrl sin querystring para evitar falsos positivos
const PUBLIC_REGEX = new RegExp(
  [
    '^/auth/login$',           // login
    '^/auth/register$',        // si usas register
    '^/health$',               // health
    '^/__debug(?:/.*)?$',      // debug endpoints
    '^/logs(?:/.*)?$',         // si muestras logs en login
    // añade aquí otras rutas públicas si las necesitas:
    // '^/public(?:/.*)?$',
  ].join('|'),
  'i'
)

function isPublic(req) {
  if (req.method === 'OPTIONS') return true // CORS preflight
  const url = String(req.originalUrl || '').split('?')[0]
  return PUBLIC_REGEX.test(url)
}

function getBearer(req) {
  const h = String(req.headers.authorization || '')
  const [, token] = h.match(/^Bearer\s+(.+)/i) || []
  return token || null
}

export function authMiddleware(req, res, next) {
  try {
    if (isPublic(req)) return next();

    const token = req.query.t || getBearer(req);
    if (!token) {
      return res.status(401).json({ error: "No token" });
    }

    const payload = jwt.verify(String(token), JWT_SECRET);

    // Normalizar usuario
    req.user = {
      id: payload.id || payload.userId || null,
      role: payload.role || payload.type || "user",
      ...payload,
    };

    if (!req.user.id) {
      console.error("TOKEN SIN ID:", payload);
      return res.status(401).json({ error: "Token sin ID" });
    }

    next();
  } catch (e) {
    const msg = e?.name === "TokenExpiredError" ? "Token expired" : "Invalid token";
    return res.status(401).json({ error: msg });
  }
}

export function requireAdmin(req, res, next) {
  if (req?.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Solo admin' })
  }
  return next()
}
