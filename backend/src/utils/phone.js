export const toWaId = (n) => String(n || '').replace(/[^\d]/g, '')
export const phoneFromJid = (jid) => String(jid || '').replace(/@.*$/, '')


export function extractPhone(row) {
const candidates = ['telefono','celular','numero','phone','mobile','tel']
const keys = Object.keys(row).map(k => k.toLowerCase())
for (let i=0;i<keys.length;i++) {
if (candidates.includes(keys[i])) {
const origKey = Object.keys(row)[i]
return String(row[origKey] || '').replace(/[^\d]/g, '')
}
}
return ''
}