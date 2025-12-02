// src/routes/users.routes.js
import { Router } from 'express'
import { db } from '../db/index.js'
import { authMiddleware, requireAdmin } from '../middlewares/auth.js'
import * as bcrypt from 'bcrypt';

const r = Router()



r.use(authMiddleware)

/* ────────────────────────────────────────────────────────────────────────────
   USERS (solo admin)
──────────────────────────────────────────────────────────────────────────── */

// Crear usuario (solo admin)
// Crear usuario (solo admin)
r.post('/users', requireAdmin, async (req, res) => {
  try {
    const { name = '', email = '', role = 'agent', password = '' } = req.body || {}

    if (!name.trim() || !email.trim()) {
      return res.status(400).json({ error: 'name y email son requeridos' })
    }
    if (!password || String(password).length < 8) {
      return res.status(400).json({ error: 'password requerido (mínimo 8 caracteres)' })
    }

    const allowed = new Set(['admin', 'agent', 'viewer'])
    const roleSafe = allowed.has(role) ? role : 'agent'

    const exists = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email.trim())
    if (exists) return res.status(409).json({ error: 'email ya existe' })

    const password_hash = await bcrypt.hash(String(password), 10)

    const info = db.prepare(`
      INSERT INTO users (name, email, role, password_hash, created_at)
      VALUES (?, ?, ?, ?, datetime('now','localtime'))
    `).run(name.trim(), email.trim(), roleSafe, password_hash)

    return res.json({ ok: true, id: info.lastInsertRowid })
  } catch (e) {
    console.error('[POST /users] error', e)
    return res.status(500).json({ error: e.message || 'Server error' })
  }
})

r.get('/users', requireAdmin, (_req, res) => {
  const rows = db.prepare(`
    SELECT id, name, email, role, created_at
    FROM users
    ORDER BY id ASC
  `).all()
  res.json({ ok: true, rows })
})

/* Listar Cuentas asignables a un usuario, marcando cuáles tiene */
r.get('/users/:id/accounts', requireAdmin, (req, res) => {
  const userId = Number(req.params.id)
  const rows = db.prepare(`
    SELECT
      a.id,
      a.label,
      a.provider,
      a.status,
      CASE WHEN u.user_id IS NULL THEN 0 ELSE 1 END AS assigned,
      u.role AS user_role
    FROM wa_accounts a
    LEFT JOIN wa_account_users u
      ON u.wa_account_id = a.id AND u.user_id = ?
    ORDER BY a.id DESC
  `).all(userId)
  res.json({ ok: true, accounts: rows })
})

/* Reemplazar TODAS las asignaciones de un usuario (bulk) */
r.post('/users/:id/accounts', requireAdmin, (req, res) => {
  const userId = Number(req.params.id)
  const { assignments = [] } = req.body || {} // [{ wa_account_id, role? }]
  const tx = db.transaction(() => {
    db.prepare(`DELETE FROM wa_account_users WHERE user_id=?`).run(userId)
    const ins = db.prepare(`
      INSERT OR REPLACE INTO wa_account_users (wa_account_id, user_id, role)
      VALUES (?,?,?)
    `)
    for (const a of assignments) {
      if (!a || !a.wa_account_id) continue
      ins.run(Number(a.wa_account_id), userId, a.role || 'agent')
    }
  })
  try { tx(); res.json({ ok: true }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

/* Añadir una sola cuenta a un usuario */
r.post('/users/:id/accounts/:accId', requireAdmin, (req, res) => {
  const userId = Number(req.params.id)
  const accId = Number(req.params.accId)
  const { role = 'agent' } = req.body || {}
  db.prepare(`
    INSERT OR REPLACE INTO wa_account_users (wa_account_id, user_id, role)
    VALUES (?,?,?)
  `).run(accId, userId, role)
  res.json({ ok: true })
})

/* Cambiar rol del usuario en una cuenta */
r.patch('/users/:id/accounts/:accId', requireAdmin, (req, res) => {
  const userId = Number(req.params.id)
  const accId = Number(req.params.accId)
  const { role } = req.body || {}
  if (!role) return res.status(400).json({ error: 'role requerido' })
  db.prepare(`
    UPDATE wa_account_users SET role=?
    WHERE wa_account_id=? AND user_id=?
  `).run(role, accId, userId)
  res.json({ ok: true })
})

/* Quitar una cuenta del usuario */
r.delete('/users/:id/accounts/:accId', requireAdmin, (req, res) => {
  const userId = Number(req.params.id)
  const accId = Number(req.params.accId)
  db.prepare(`
    DELETE FROM wa_account_users WHERE wa_account_id=? AND user_id=?
  `).run(accId, userId)
  res.json({ ok: true })
})

/* (Opcional) Qué cuentas tiene el usuario logueado */
r.get('/me/accounts', (_req, res) => {
  const uid = _req.user.id
  const rows = db.prepare(`
    SELECT a.id, a.label, a.provider, a.status, u.role
    FROM wa_accounts a
    JOIN wa_account_users u ON u.wa_account_id=a.id
    WHERE u.user_id=?
    ORDER BY a.id DESC
  `).all(uid)
  res.json({ ok: true, accounts: rows })
})

export default r
