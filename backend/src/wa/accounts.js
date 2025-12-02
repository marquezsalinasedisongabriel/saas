import { db, authDir } from '../db/index.js'
import { env } from '../config/env.js'


export function seedAccounts() {
try {
if (env.META_TOKEN && env.PHONE_NUMBER_ID) {
const found = db.prepare(`SELECT id FROM wa_accounts WHERE phone=? AND provider='cloud'`).get(String(env.PHONE_NUMBER_ID))
if (!found) {
const cfg = JSON.stringify({ META_TOKEN: env.META_TOKEN, PHONE_NUMBER_ID: env.PHONE_NUMBER_ID, API_VERSION: env.API_VERSION })
db.prepare(`
INSERT INTO wa_accounts (label, phone, provider, config_json, status)
VALUES (?, ?, 'cloud', ?, 'active')
`).run('Canal Cloud Principal', String(env.PHONE_NUMBER_ID), cfg)
}
}
} catch (e) { console.error('Seed wa_accounts (cloud) error:', e) }


try {
const key = 'baileys:default'
const foundB = db.prepare(`SELECT id FROM wa_accounts WHERE phone=? AND provider='baileys'`).get(key)
if (!foundB) {
const cfg = JSON.stringify({ authDir })
db.prepare(`
INSERT INTO wa_accounts (label, phone, provider, config_json, status)
VALUES (?, ?, 'baileys', ?, 'active')
`).run('Baileys Web Default', key, cfg)
}
} catch (e) { console.error('Seed wa_accounts (baileys) error:', e) }
}


export function resolveWaAccountIdFromPhoneNumberId(phoneNumberId) {
if (!phoneNumberId) return null
const rows = db.prepare(`SELECT id, config_json FROM wa_accounts WHERE provider='cloud' AND status='active'`).all()
for (const r of rows) {
try {
const cfg = JSON.parse(r.config_json || '{}')
if (String(cfg.PHONE_NUMBER_ID) === String(phoneNumberId)) return r.id
} catch {}
}
return null
}