// src/logger.js
import fs from "fs";
import path from "path";
import morgan from "morgan";
import { fileURLToPath } from "url";
import { createStream } from "rotating-file-stream";

// __dirname en ESM
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// === Config básica ===
const LOG_DIR = process.env.LOG_DIR || path.resolve(__dirname, "../logs");

// El archivo que usará tu pantalla/routers de /logs
// (coincide con lo que lee routes/logs.js vía APP_LOG_FILE)
export const APP_LOG_FILE =
  process.env.APP_LOG_FILE || path.join(LOG_DIR, "app.log");

// Access log (HTTP) separado
const ACCESS_LOG_BASENAME = process.env.ACCESS_LOG_BASENAME || "access.log";

// Asegura directorio
fs.mkdirSync(LOG_DIR, { recursive: true });

// === Streams con rotación ===
// App log (aplicación)
const appLogStream = createStream(path.basename(APP_LOG_FILE), {
  interval: "1d", // rotación diaria
  size: "10M", // y/o cuando llegue a 10MB
  compress: "gzip",
  path: path.dirname(APP_LOG_FILE),
});

// Access log (HTTP)
const accessLogStream = createStream(ACCESS_LOG_BASENAME, {
  interval: "1d",
  size: "10M",
  compress: "gzip",
  path: LOG_DIR,
});

// === Middleware HTTP (morgan) ===
// Formato compacto + IP y UA
morgan.token("remote-addr", (req) =>
  (req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").toString()
);

export const httpLogger = morgan(
  ':method :url :status :res[content-length] - :response-time ms - ":user-agent" - :remote-addr',
  { stream: accessLogStream }
);

// === Logger de app ===
function ts() {
  return new Date().toISOString();
}
function serializeMeta(meta) {
  if (!meta) return "";
  try {
    return " " + JSON.stringify(meta);
  } catch {
    return " " + String(meta);
  }
}
function writeLine(level, msg, meta) {
  const line = `[${ts()}] [${level.toUpperCase()}] ${String(
    msg
  )}${serializeMeta(meta)}\n`;
  try {
    appLogStream.write(line);
  } catch (e) {
    // fallback para no perder log
    console.error("[logger] write error:", e);
  }
  // espejo a consola útil en docker/k8s
  const logFn =
    level === "error"
      ? console.error
      : level === "warn"
      ? console.warn
      : level === "info"
      ? console.info
      : console.log;
  logFn(line.trimEnd());
}

export const logger = {
  info: (msg, meta) => writeLine("info", msg, meta),
  warn: (msg, meta) => writeLine("warn", msg, meta),
  error: (msg, meta) => writeLine("error", msg, meta),
  debug: (msg, meta) => writeLine("debug", msg, meta),
  trace: (msg, meta) => writeLine("trace", msg, meta),
  log: (level, msg, meta) => writeLine(level, msg, meta),
};
