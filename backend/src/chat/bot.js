import { getOrCreateThreadByPhone } from './chat.store.js'
import { phoneFromJid } from '../utils/phone.js'
import { db } from '../db/index.js'


const normalizeText = (s='') => String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g,' ').trim()


function ruleBasedReply(userText) {
const t = normalizeText(userText)
if (/(hola|buen dia|buenas|saludos)/.test(t)) return '¡Hola! 👋 Soy el asistente de Médicos en Casa. ¿Te ayudo a **agendar una consulta** a domicilio o por **videollamada**?'
if (/(precio|costo|valor|cuanto|tarifa)/.test(t)) return 'Nuestros **precios** varían según la ciudad y el tipo de consulta. ¿En qué **ciudad** te encuentras? También puedes **agendar** en https://medicosencasa.net ✅'
if (/(agendar|cita|turno|reservar|agenda)/.test(t)) return 'Perfecto. Puedes **agendar** aquí: https://medicosencasa.net 📅. O dime tu **sector** y **franja horaria**.'
if (/(direccion|donde estan|ubicacion|sucursal)/.test(t)) return 'Somos **a domicilio** y por **videollamada**. Agenda en https://medicosencasa.net 🚑💻'
if (/(emergencia|urgencia|grave|auxilio)/.test(t)) return 'Si es **emergencia**, llama al **911** o acude a urgencias. Para consultas no urgentes, te ayudamos por aquí.'
return null
}


export async function maybeAutoReply(sock, phone, userText) {
const th = getOrCreateThreadByPhone(phone)
const thread = db.prepare('SELECT * FROM chat_threads WHERE id=?').get(th.id)
if (!thread?.bot_enabled) return


const last = db.prepare(`SELECT direction, created_at FROM chat_messages WHERE thread_id=? ORDER BY id DESC LIMIT 1`).get(th.id)
if (last && last.direction === 'out') {
const diff = Date.now() - new Date((last.created_at||'').replace(' ','T')).getTime()
if (!isNaN(diff) && diff < 120000) return
}


const reply = ruleBasedReply(userText)
if (!reply) return


const jid = `${phone}@s.whatsapp.net`
const r = await sock.sendMessage(jid, { text: reply })
const waId = r?.key?.id || null


db.prepare(`
INSERT INTO chat_messages (thread_id, user_id, direction, text, wa_message_id, wa_status, from_bot)
VALUES (?, NULL, 'out', ?, ?, 'sent', 1)
`).run(th.id, reply, waId)


db.prepare(`UPDATE chat_threads SET last_message=?, last_direction='out', last_at=datetime('now','localtime'), updated_at=datetime('now','localtime') WHERE id=?`).run(reply, th.id)
}