// src/models/flow.repo.js
import { flowsDb } from "../db/flows.js";

export const FlowRepo = {
  upsertDraft(draft) {
    const stmt = flowsDb.prepare(`
      INSERT INTO flows (id, name, account_id, draft_json, updated_at)
      VALUES (@id, @name, @accountId, @draftJson, datetime('now'))
      ON CONFLICT(id) DO UPDATE SET
        name=excluded.name,
        account_id=excluded.account_id,
        draft_json=excluded.draft_json,
        updated_at=datetime('now')
    `);
    stmt.run({
      id: draft.id,
      name: draft.name,
      accountId: draft.accountId,
      draftJson: JSON.stringify(draft),
    });
    return draft.id;
  },

  getDraft(id) {
    const row = flowsDb.prepare(`SELECT * FROM flows WHERE id=?`).get(id);
    if (!row) return null;
    return JSON.parse(row.draft_json);
  },

  createDraft(draft) {
    // falla si ya existe
    const exist = flowsDb
      .prepare(`SELECT 1 FROM flows WHERE id=?`)
      .get(draft.id);
    if (exist) throw new Error("flowId ya existe");
    const ins = flowsDb.prepare(`
      INSERT INTO flows (id, name, account_id, draft_json)
      VALUES (@id, @name, @accountId, @draftJson)
    `);
    ins.run({
      id: draft.id,
      name: draft.name,
      accountId: draft.accountId,
      draftJson: JSON.stringify(draft),
    });
    return draft.id;
  },
};

export const FlowVersionRepo = {
  getLastVersion(flowId) {
    return (
      flowsDb
        .prepare(
          `
      SELECT version FROM flow_versions WHERE flow_id=? ORDER BY version DESC LIMIT 1
    `
        )
        .get(flowId)?.version ?? -1
    );
  },

  publish(flow) {
    const next = this.getLastVersion(flow.id) + 1;
    const stmt = flowsDb.prepare(`
      INSERT INTO flow_versions (flow_id, version, json, published_by)
      VALUES (@flowId, @version, @json, @publishedBy)
    `);
    stmt.run({
      flowId: flow.id,
      version: next,
      json: JSON.stringify(flow),
      publishedBy: "system",
    });
    return next;
  },

  getVersion(flowId, version) {
    const row = flowsDb
      .prepare(
        `
      SELECT json FROM flow_versions WHERE flow_id=? AND version=?
    `
      )
      .get(flowId, version);
    if (!row) return null;
    return JSON.parse(row.json);
  },
};
