// src/lib/botResolver.js
import { db } from "../db/index.js";

/** Bot activo a nivel canal (fallback) */
export function getActiveBotForChannel(channelId) {
  const byTable = db.prepare(`
    SELECT b.id
    FROM channel_bots cb
    JOIN bots b ON b.id = cb.bot_id
    WHERE cb.channel_id = ? AND cb.is_active = 1
    ORDER BY cb.priority ASC
    LIMIT 1
  `).get(channelId);
  if (byTable?.id) return byTable.id;

  const byCols = db.prepare(`
    SELECT bot_id FROM channels
    WHERE id = ? AND bot_enabled = 1
  `).get(channelId);
  if (byCols?.bot_id) return byCols.bot_id;

  return null;
}

/** Bot por conexión (si existe y está activo) -> si no, bot de canal */
export function resolveBotForIncoming({ connectionId, channelId }) {
  const byConn = db.prepare(`
    SELECT bot_id FROM connection_bots
    WHERE connection_id = ? AND is_active = 1
  `).get(connectionId);
  if (byConn?.bot_id) return byConn.bot_id;

  return getActiveBotForChannel(channelId);
}
