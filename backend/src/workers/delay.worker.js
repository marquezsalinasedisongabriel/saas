// server/workers/delay.worker.js
import { db } from "../db/index.js";
import { processInbound } from "../flow/processInbound.js";

async function tick() {
  const now = new Date().toISOString().slice(0,19).replace('T',' ');
  const rows = db.prepare(`
    SELECT id, wa_account_id AS accId, phone, resume_node_id AS nodeId
    FROM flow_delays
    WHERE processed_at IS NULL AND run_at <= ?
    ORDER BY run_at ASC LIMIT 50
  `).all(now);

  for (const r of rows) {
    try {
      // Reanudar llamando a processInbound con inbound sintético
      await processInbound({
        db,
        accId: r.accId,
        phone: r.phone,
        incoming: { waMessageId: `resume_${r.id}_${Date.now()}`, type: "system_resume", text: "" },
        // defaultFlowId: opcional si manejas múltiples,
      });
      db.prepare(`UPDATE flow_delays SET processed_at = datetime('now') WHERE id=?`).run(r.id);
    } catch (e) {
      console.error("[delay.worker] error", e);
    }
  }
}

// corre cada 5s
setInterval(tick, 5000);
console.log("[delay.worker] running…");
