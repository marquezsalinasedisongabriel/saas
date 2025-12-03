// src/db/flows.js
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = path.join(__dirname, "../../flows.db");
const flowsDb = new Database(dbPath);
flowsDb.pragma("journal_mode = WAL");

// bootstrap schema (idempotente)
const schema = `
CREATE TABLE IF NOT EXISTS flows (
  id TEXT PRIMARY KEY,              -- flowId (ej: "flow_ventas")
  name TEXT NOT NULL,
  account_id TEXT NOT NULL,
  draft_json TEXT NOT NULL,         -- JSON string del draft
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS flow_versions (
  flow_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  published_by TEXT,
  PRIMARY KEY(flow_id, version)
);

CREATE TABLE IF NOT EXISTS flow_delays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wa_account_id INTEGER NOT NULL,
  phone TEXT NOT NULL,
  resume_node_id TEXT NOT NULL,
  run_at TEXT NOT NULL, -- datetime
  created_at TEXT DEFAULT (datetime('now')),
  processed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_flow_delays_run
  ON flow_delays (run_at, processed_at);

`;
flowsDb.exec(schema);

export { flowsDb };
