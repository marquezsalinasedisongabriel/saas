import { db } from '../db/index.js'


export function getOrCreateThreadByPhone(phone, name=null, createdBy=null) {
let th = db.prepare('SELECT * FROM chat_threads WHERE phone=?').get(phone)
if (!th) {
db.prepare(`
INSERT INTO chat_threads (phone, name, created_by, created_at, last_at, unread_count)
VALUES (?, ?, ?, datetime('now','localtime'), datetime('now','localtime'), 0)
`).run(phone, name, createdBy)
th = db.prepare('SELECT * FROM chat_threads WHERE phone=?').get(phone)
}
return th
}


export function appendInboundMessage(phone, text, waMessageId=null, name=null) {
const th = getOrCreateThreadByPhone(phone, name)
/*db.prepare(`
INSERT INTO chat_messages (thread_id, direction, text, wa_message_id, wa_status)
VALUES (?, 'in', ?, ?, NULL)
`).run(th.id, text || '', waMessageId || null)*/

 db.prepare(`
   INSERT OR IGNORE INTO chat_messages (thread_id, direction, text, wa_message_id, wa_status)
   VALUES (?, 'in', ?, ?, NULL)
 `).run(th.id, text || '', waMessageId || null);



db.prepare(`
UPDATE chat_threads
SET last_message=?, last_direction='in', last_at=datetime('now','localtime'),
unread_count = COALESCE(unread_count,0)+1,
name = COALESCE(?, name),
updated_at=datetime('now','localtime')
WHERE id=?
`).run(text || '', name || null, th.id)


return th.id
}


export function appendOutboundMessage(threadId, userId, text, waMessageId=null) {
/*db.prepare(`
INSERT INTO chat_messages (thread_id, user_id, direction, text, wa_message_id, wa_status)
VALUES (?, ?, 'out', ?, ?, 'sent')
`).run(threadId, userId, text || '', waMessageId || null)*/

 db.prepare(`
   INSERT OR IGNORE INTO chat_messages (thread_id, user_id, direction, text, wa_message_id, wa_status)
   VALUES (?, ?, 'out', ?, ?, 'sent')
 `).run(threadId, userId, text || '', waMessageId || null);


db.prepare(`
UPDATE chat_threads
SET last_message=?, last_direction='out', last_at=datetime('now','localtime'),
updated_at=datetime('now','localtime')
WHERE id=?
`).run(text || '', threadId)
}