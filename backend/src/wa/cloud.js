import axios from 'axios'
import { db } from '../db/index.js'
import { env, WURL } from '../config/env.js'
import { toWaId } from '../utils/phone.js'
import { appendInboundMessage } from '../chat/chat.store.js'
import { resolveWaAccountIdFromPhoneNumberId } from './accounts.js'

export async function sendCloudText({ to, text }) {
if (!env.META_TOKEN || !env.PHONE_NUMBER_ID) throw new Error('Cloud API no configurada')
const payload = { messaging_product: 'whatsapp', to: toWaId(to), type: 'text', text: { body: text } }
const r = await axios.post(WURL, payload, { headers: { Authorization: `Bearer ${env.META_TOKEN}` } })
return r.data.messages?.[0]?.id
}


export async function sendCloudTemplate({ to, templateName, lang='es', components=[] }) {
if (!env.META_TOKEN || !env.PHONE_NUMBER_ID) throw new Error('Cloud API no configurada')
const payload = { messaging_product:'whatsapp', to: toWaId(to), type:'template', template:{ name: templateName, language:{ code: lang }, components } }
const r = await axios.post(WURL, payload, { headers: { Authorization: `Bearer ${env.META_TOKEN}` } })
return r.data.messages?.[0]?.id
}

export function cloudWebhookHandler(req, res) {
try {
const entry = req.body?.entry?.[0]
const change = entry?.changes?.[0]
const data = change?.value


const phoneNumberId = data?.metadata?.phone_number_id
const wa_account_id = resolveWaAccountIdFromPhoneNumberId(phoneNumberId)


for (const m of (data?.messages || [])) {
const from = String(m.from || '')
const body = m.text?.body || ''
const waId = m.id || null
const name = data?.contacts?.[0]?.profile?.name || null


const threadId = appendInboundMessage(from, body, waId, name)
if (wa_account_id && threadId) {
db.prepare(`UPDATE chat_threads SET wa_account_id = COALESCE(wa_account_id, ?), origin_wa_account_id = COALESCE(origin_wa_account_id, ?), updated_at = datetime('now','localtime') WHERE id=?`).run(wa_account_id, wa_account_id, threadId)
if (waId) db.prepare(`UPDATE chat_messages SET wa_account_id=? WHERE wa_message_id=?`).run(wa_account_id, waId)
}
}


for (const s of (data?.statuses || [])) {
const id = s.id
const st = s.status
const ts = Number(s.timestamp || 0) * 1000
const when = isNaN(ts) ? "datetime('now','localtime')" : `datetime(${Math.floor(ts/1000)}, 'unixepoch', 'localtime')`
if (!id) continue
if (st === 'sent') db.prepare(`UPDATE jobs SET wa_status='sent' WHERE message_id=?`).run(id)
else if (st === 'delivered') db.prepare(`UPDATE jobs SET wa_status='delivered', delivered_at=${when} WHERE message_id=?`).run(id)
else if (st === 'read') db.prepare(`UPDATE jobs SET wa_status='read', read_at=${when} WHERE message_id=?`).run(id)
else if (st === 'failed') {
const errMsg = s.errors?.[0]?.title || 'Failed'
db.prepare(`UPDATE jobs SET status='error', error_msg=? WHERE message_id=?`).run(errMsg, id)
}
if (wa_account_id && id) db.prepare(`UPDATE chat_messages SET wa_account_id=? WHERE wa_message_id=?`).run(wa_account_id, id)
}


res.sendStatus(200)
} catch (e) {
console.error('[WEBHOOK][ERROR]', e)
res.sendStatus(200)
}
}

