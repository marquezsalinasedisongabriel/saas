export function renderTemplate(template, row) {
let text = template || ''
for (const key of Object.keys(row)) {
const re = new RegExp(`{${key}}`, 'gi')
text = text.replace(re, row[key] ?? '')
}
return text
}


export const sleep = (ms) => new Promise(r => setTimeout(r, ms))