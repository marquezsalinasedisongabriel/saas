// src/api/reports.js
import express from 'express'
import { db } from '../db/index.js'

const router = express.Router()

function range(req) {
  const to = req.query.to || new Date().toISOString().slice(0,19).replace('T',' ')
  const d = new Date()
  d.setDate(d.getDate() - 30)
  const from = req.query.from || d.toISOString().slice(0,19).replace('T',' ')
  return { from, to }
}

/** ===================== OVERVIEW ===================== */
router.get('/overview', (req, res) => {
  try {
    const { from, to } = range(req)

    // messages.created_at SÍ existe
    const sent = db.prepare(`
      SELECT COUNT(*) AS c FROM messages
      WHERE created_at BETWEEN ? AND ?;
    `).get(from, to).c

    // jobs.created_at NO existe → usamos delivered_at / read_at
    const delivered = db.prepare(`
      SELECT COUNT(*) AS c FROM jobs
      WHERE delivered_at IS NOT NULL
        AND delivered_at BETWEEN ? AND ?;
    `).get(from, to).c

    const read = db.prepare(`
      SELECT COUNT(*) AS c FROM jobs
      WHERE read_at IS NOT NULL
        AND read_at BETWEEN ? AND ?;
    `).get(from, to).c

    const failed = db.prepare(`
      SELECT COUNT(*) AS c FROM messages
      WHERE status='failed' AND created_at BETWEEN ? AND ?;
    `).get(from, to).c

    const avgSendSecs = db.prepare(`
      SELECT COALESCE(AVG(strftime('%s', sent_at) - strftime('%s', created_at)), 0) AS v
      FROM messages
      WHERE sent_at IS NOT NULL AND created_at BETWEEN ? AND ?;
    `).get(from, to).v

    const avgFirstReplyMin = db.prepare(`
      WITH first_out AS (
        SELECT thread_id, MIN(created_at) AS first_out_at
        FROM chat_messages
        WHERE direction='out' AND created_at BETWEEN ? AND ?
        GROUP BY thread_id
      ),
      first_in AS (
        SELECT cm.thread_id, MIN(cm.created_at) AS first_in_after
        FROM chat_messages cm
        JOIN first_out fo ON fo.thread_id = cm.thread_id
        WHERE cm.direction='in' AND cm.created_at > fo.first_out_at
        GROUP BY cm.thread_id
      )
      SELECT COALESCE(AVG(
        strftime('%s', first_in_after) - strftime('%s', first_out_at)
      )/60.0, 0) AS v
      FROM first_out fo
      LEFT JOIN first_in fi ON fi.thread_id = fo.thread_id;
    `).get(from, to).v

    const deliveryRate = sent ? delivered / sent : 0
    const readRate     = delivered ? read / delivered : 0
    const failRate     = sent ? failed / sent : 0

    res.json({
      range: { from, to },
      kpis: {
        sent, delivered, read, failed,
        deliveryRate, readRate, failRate,
        avgSendSecs, avgFirstReplyMin
      }
    })
  } catch (e) {
    console.error('[reports/overview]', e)
    res.status(500).json({ error: e.message })
  }
})

/** ===================== TIMESERIES ===================== */
router.get('/timeseries', (req, res) => {
  try {
    const { from, to } = range(req)
    const q = (sql) => db.prepare(sql).all(from, to)

    const sent = q(`
      SELECT date(created_at) AS d, COUNT(*) AS v
      FROM messages
      WHERE created_at BETWEEN ? AND ?
      GROUP BY date(created_at) ORDER BY d;
    `)
    const delivered = q(`
      SELECT date(delivered_at) AS d, COUNT(*) AS v
      FROM jobs
      WHERE delivered_at IS NOT NULL AND delivered_at BETWEEN ? AND ?
      GROUP BY date(delivered_at) ORDER BY d;
    `)
    const read = q(`
      SELECT date(read_at) AS d, COUNT(*) AS v
      FROM jobs
      WHERE read_at IS NOT NULL AND read_at BETWEEN ? AND ?
      GROUP BY date(read_at) ORDER BY d;
    `)
    const failed = q(`
      SELECT date(created_at) AS d, COUNT(*) AS v
      FROM messages
      WHERE status='failed' AND created_at BETWEEN ? AND ?
      GROUP BY date(created_at) ORDER BY d;
    `)
    const inbound = q(`
      SELECT date(created_at) AS d, COUNT(*) AS v
      FROM chat_messages
      WHERE direction='in' AND created_at BETWEEN ? AND ?
      GROUP BY date(created_at) ORDER BY d;
    `)

    res.json({ range: { from, to }, series: { sent, delivered, read, failed, inbound } })
  } catch (e) {
    console.error('[reports/timeseries]', e)
    res.status(500).json({ error: e.message })
  }
})

/** ===================== LEADS FUNNEL ===================== */
router.get('/leads-funnel', (req, res) => {
  try {
    const { from, to } = range(req)
    const rows = db.prepare(`
      SELECT status, COUNT(*) AS total
      FROM leads
      WHERE opened_at BETWEEN ? AND ?
      GROUP BY status;
    `).all(from, to)
    res.json({ range: { from, to }, funnel: rows })
  } catch (e) {
    console.error('[reports/leads-funnel]', e)
    res.status(500).json({ error: e.message })
  }
})

/** ===================== TEMPLATES ===================== */
router.get('/templates', (req, res) => {
  try {
    const { from, to } = range(req)
    const basic = db.prepare(`
      SELECT b.template,
             COUNT(m.id) AS sent,
             SUM(CASE WHEN m.status='failed' THEN 1 ELSE 0 END) AS failed
      FROM messages m
      JOIN batches b ON b.id = m.batch_id
      WHERE m.created_at BETWEEN ? AND ?
      GROUP BY b.template
      ORDER BY sent DESC;
    `).all(from, to)

    const replied = db.prepare(`
      WITH msg AS (
        SELECT m.id, m.to_number, m.created_at AS sent_at, b.template
        FROM messages m
        JOIN batches b ON b.id = m.batch_id
        WHERE m.created_at BETWEEN ? AND ?
      ),
      t AS (SELECT id AS thread_id, phone FROM chat_threads),
      mw AS (SELECT msg.*, t.thread_id FROM msg LEFT JOIN t ON t.phone = msg.to_number),
      rep AS (
        SELECT m.template, m.id AS message_id,
               EXISTS (
                 SELECT 1 FROM chat_messages cm
                 WHERE cm.thread_id = m.thread_id
                   AND cm.direction='in'
                   AND cm.created_at > m.sent_at
               ) AS has_reply
        FROM mw m
      )
      SELECT template,
             COUNT(*) AS sent,
             SUM(CASE WHEN has_reply THEN 1 ELSE 0 END) AS replied
      FROM rep
      GROUP BY template;
    `).all(from, to)

    const map = Object.fromEntries(basic.map(r => [r.template, { ...r }]))
    for (const r of replied) {
      if (!map[r.template]) map[r.template] = { template: r.template, sent: 0, failed: 0 }
      map[r.template].replied = r.replied
      map[r.template].reply_rate = map[r.template].sent
        ? Math.round(10000 * (r.replied / map[r.template].sent)) / 100
        : 0
    }
    res.json({ range: { from, to }, templates: Object.values(map) })
  } catch (e) {
    console.error('[reports/templates]', e)
    res.status(500).json({ error: e.message })
  }
})

/** ===================== AGENTS ===================== */
router.get('/agents', (req, res) => {
  try {
    const { from, to } = range(req)
    const rows = db.prepare(`
      SELECT u.name AS agent, COUNT(m.id) AS messages_sent
      FROM messages m
      JOIN users u ON u.id = m.user_id
      WHERE m.created_at BETWEEN ? AND ?
      GROUP BY u.name
      ORDER BY messages_sent DESC;
    `).all(from, to)
    res.json({ range: { from, to }, agents: rows })
  } catch (e) {
    console.error('[reports/agents]', e)
    res.status(500).json({ error: e.message })
  }
})

/** ======= DEBUG opcional: ver columnas de tablas ======= */
router.get('/_debug/columns', (_req, res) => {
  const tables = ['jobs','messages','chat_messages','leads','batches','users']
  const out = {}
  for (const t of tables) {
    try {
      out[t] = db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name)
    } catch (e) {
      out[t] = `Error: ${e.message}`
    }
  }
  res.json(out)
})

export default router
