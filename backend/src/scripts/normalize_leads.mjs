// scripts/normalize_leads.mjs
import Database from 'better-sqlite3';
import path from 'path';

const dbPath = path.join(process.cwd(), 'whatsapp.db');
const db = new Database(dbPath);

const q = (sql) => db.prepare(sql).all();

console.log('Antes:');
console.table(q(`SELECT status, COUNT(*) c FROM leads GROUP BY status ORDER BY status`));

db.exec('BEGIN');
db.exec(`
  UPDATE leads SET status = LOWER(TRIM(status)) WHERE status IS NOT NULL;
  UPDATE leads SET status = 'won'     WHERE status IN ('ganado','win');
  UPDATE leads SET status = 'lost'    WHERE status IN ('perdido','perdida');
  UPDATE leads SET status = 'closed'  WHERE status IN ('cerrado','cerrada');
  UPDATE leads SET status = 'working' WHERE status IN ('proceso','en proceso','trabajando');
  UPDATE leads SET status = 'open'    WHERE status IN ('abierto');
`);
db.exec('COMMIT');

console.log('Después:');
console.table(q(`SELECT status, COUNT(*) c FROM leads GROUP BY status ORDER BY status`));

db.close();
