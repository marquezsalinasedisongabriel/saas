// src/sql/sqliteAdmin.js
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

// ──────────────────────────────────────────────────────────────
// Resolución de ruta a la BD (igual filosofía que src/db/index.js)
// ──────────────────────────────────────────────────────────────
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Por defecto, usa whatsapp.db en la raíz del proyecto (dos niveles arriba)
const DEFAULT_DB_PATH = path.join(__dirname, "../../whatsapp.db");

// Permite override por env
const DB_PATH = (process.env.SQLITE_DB_PATH || "").trim() || DEFAULT_DB_PATH;

// Verificación temprana de existencia (porque abrimos en readonly + fileMustExist)
if (!fs.existsSync(DB_PATH)) {
  // Lanza un error claro (better-sqlite3 también lanzaría, pero damos contexto).
  throw new Error(
    `[sqliteAdmin] No se encontró la BD en "${DB_PATH}". ` +
      `Configura SQLITE_DB_PATH o coloca whatsapp.db en la ruta por defecto.`
  );
}

// ──────────────────────────────────────────────────────────────
// Conexión RO
// ──────────────────────────────────────────────────────────────
let db;
/** Devuelve un handle de mejor-sqlite3 en readonly. */
export function getDb() {
  if (!db) {
    db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
    // No ejecutar pragmas que modifiquen estado porque estamos en RO.
  }
  return db;
}

// ──────────────────────────────────────────────────────────────
// Seguridad básica de consultas
//  - Permite SELECT puros y CTE con WITH.
//  - Una sola consulta (sin ';' intermedio).
//  - Bloquea DML/DDL/PRAGMA/ATTACH/DETACH/VACUUM/etc.
//  - Bloquea comentarios tipo '; --' encubiertos.
// ──────────────────────────────────────────────────────────────
export function validateQuery(sql = "") {
  const s0 = String(sql || "");
  const s = s0.trim();

  // No permitimos cadenas vacías
  if (!s) throw new Error("Consulta vacía.");

  // Solo una consulta: permitimos un ';' final opcional, pero no múltiples
  const hasSemicolonInside = /;.+\S/.test(s); // ';' seguido de más texto no-blanco
  if (hasSemicolonInside) throw new Error("Una sola consulta por petición.");

  // Quitamos ';' final si lo hay (lo reponemos después si hace falta)
  const sNoSemi = s.replace(/;+\s*$/, "");

  // Permitimos SELECT directos o con CTE (WITH)
  if (!/^(select|with)\b/i.test(sNoSemi)) {
    throw new Error("Solo se permiten consultas SELECT (o CTE con WITH).");
  }

  // Palabras peligrosas (DML/DDL/etc.)
  const forbidden =
    /\b(update|insert|delete|create|drop|alter|attach|detach|pragma|vacuum|reindex|replace|truncate|analyze|explain)\b/i;
  if (forbidden.test(sNoSemi)) {
    throw new Error("La consulta contiene palabras clave no permitidas.");
  }

  // Bloquear intentos de comentarios estilo SQL que oculten comandos
  // (no es a prueba de balas, pero reduce vectores comunes)
  if (/--|\/\*/.test(sNoSemi)) {
    throw new Error("Comentarios en la consulta no están permitidos.");
  }

  return sNoSemi;
}

// ──────────────────────────────────────────────────────────────
// Asegurar LIMIT si no existe (sin romper OFFSET / ORDER BY).
// Si ya hay LIMIT, no toca.
// ──────────────────────────────────────────────────────────────
export function ensureLimit(sql, defaultLimit = 200) {
  const hasLimit = /\blimit\s+\d+/i.test(sql);
  if (hasLimit) return sql;
  return `${sql} LIMIT ${Number.isFinite(defaultLimit) ? defaultLimit : 200}`;
}

// ──────────────────────────────────────────────────────────────
/** Helper: valida, limita y ejecuta un SELECT seguro. */
export function runSelect(rawSql, params = {}, defaultLimit = 200) {
  const safe = validateQuery(rawSql);
  const finalSql = ensureLimit(safe, defaultLimit);
  const rows = getDb().prepare(finalSql).all(params);
  return rows;
}

// ──────────────────────────────────────────────────────────────
// Export utilitario (por si querés inspeccionar la ruta real)
// ──────────────────────────────────────────────────────────────
export const sqliteAdminInfo = {
  dbPath: DB_PATH,
  readonly: true,
};
