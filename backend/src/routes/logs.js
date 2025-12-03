// routes/logs.js
import { Router } from "express";
import { spawn } from "child_process";
import path from "path";
import fs from "fs";
import os from "os";
import { authMiddleware } from "../middlewares/auth.js"; // tu middleware

const r = Router();
r.use(authMiddleware);

// ---- Solo admin ----
function ensureAdmin(req, res, next) {
  // Ajusta según cómo guardes el rol en el token/session
  if (req.user?.role !== "admin") {
    return res.status(403).json({ error: "No autorizado" });
  }
  next();
}

// ---- Config ----
const DEFAULT_LOG = path.resolve("logs/app.log");
const LOG_FILE = process.env.APP_LOG_FILE
  ? path.resolve(process.env.APP_LOG_FILE)
  : DEFAULT_LOG;

// ---- Helpers ----
function existsSafe(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

function statSafe(p) {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

function readLastNLinesNode(file, maxLines = 300, maxBytes = 2 * 1024 * 1024) {
  // Fallback simple: lee hasta maxBytes desde el final y separa por \n
  const st = statSafe(file);
  if (!st) return [];
  const fd = fs.openSync(file, "r");
  try {
    const len = st.size;
    const readSize = Math.min(len, maxBytes);
    const buf = Buffer.alloc(readSize);
    fs.readSync(fd, buf, 0, readSize, Math.max(0, len - readSize));
    const lines = buf.toString("utf8").split(/\r?\n/).filter(Boolean);
    return lines.slice(-maxLines);
  } finally {
    fs.closeSync(fd);
  }
}

function platformTailLatest(n, file, onData, onClose, onError) {
  // Intenta usar tail para /latest (rápido y eficiente en Unix)
  const isWin = os.platform().startsWith("win");
  if (!isWin) {
    const child = spawn("tail", ["-n", String(n), file]);
    let buf = "";
    child.stdout.on("data", (d) => (buf += d.toString("utf8")));
    child.on("close", () => onClose(buf));
    child.on("error", onError);
    return child;
  }
  // En Windows, usa el fallback de Node (sin spawn) para /latest
  onClose(readLastNLinesNode(file, n).join("\n"));
  return null;
}

function platformTailFollow(file) {
  // Devuelve { child, isProcess }, para SSE
  const isWin = os.platform().startsWith("win");
  if (!isWin) {
    // tail -F (sigue rotaciones)
    return {
      child: spawn("tail", ["-n", "0", "-F", file]),
      isProcess: true,
    };
  }
  // Windows: PowerShell Get-Content -Wait -Tail 0
  // Requiere PowerShell disponible en PATH.
  const psCmd = [
    "Get-Content",
    "-Path",
    `"${file.replace(/"/g, '\\"')}"`,
    "-Wait",
    "-Tail",
    "0",
  ].join(" ");

  return {
    child: spawn("powershell.exe", ["-NoProfile", "-Command", psCmd], {
      windowsHide: true,
    }),
    isProcess: true,
  };
}

// ---- Rutas ----

// Info del log (útil para UI)
r.get("/logs/info", ensureAdmin, (req, res) => {
  const st = statSafe(LOG_FILE);
  if (!st) return res.json({ ok: true, exists: false, path: LOG_FILE });
  return res.json({
    ok: true,
    exists: true,
    path: LOG_FILE,
    size: st.size,
    mtime: st.mtime,
  });
});

// Últimas N líneas
r.get("/logs/latest", ensureAdmin, (req, res) => {
  const n = Math.min(parseInt(req.query.n || "300", 10), 5000); // límite de seguridad
  if (!existsSafe(LOG_FILE)) return res.json({ ok: true, lines: [] });

  // Intentar tail; en Windows usamos fallback
  platformTailLatest(
    n,
    LOG_FILE,
    // onData (no usado, juntamos al close)
    () => {},
    // onClose
    (bufOrStr) => {
      const text =
        typeof bufOrStr === "string" ? bufOrStr : String(bufOrStr ?? "");
      const lines = text.length ? text.split(/\r?\n/) : [];
      res.json({ ok: true, lines: lines.filter(Boolean) });
    },
    // onError
    (_e) => {
      // Fallback Node si `tail` falla
      const lines = readLastNLinesNode(LOG_FILE, n);
      res.json({ ok: true, lines });
    }
  );
});

// Stream en tiempo real vía SSE
r.get("/logs/stream", ensureAdmin, (req, res) => {
  if (!existsSafe(LOG_FILE)) {
    // Si no existe aún, igual abrimos SSE y no enviamos nada hasta que aparezca
    // La UI puede reintentar o esperar
  }

  // Encabezados SSE
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  // Algunos proxies requieren flush inmediato
  res.flushHeaders?.();

  // Mantener viva la conexión (comentario SSE cada 15s)
  const keepAlive = setInterval(() => {
    res.write(":\n\n");
  }, 15000);

  const { child, isProcess } = platformTailFollow(LOG_FILE);

  const sendLine = (line) => {
    if (!line) return;
    res.write(`data: ${JSON.stringify({ line, ts: Date.now() })}\n\n`);
  };

  if (isProcess && child) {
    // Modo proceso (tail/pwsh)
    child.stdout.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      text.split(/\r?\n/).forEach(sendLine);
    });

    child.stderr.on("data", (err) => {
      res.write(
        `event: error\ndata: ${JSON.stringify({
          msg: err.toString("utf8"),
        })}\n\n`
      );
    });

    const cleanup = () => {
      clearInterval(keepAlive);
      try {
        child.kill("SIGTERM");
      } catch {}
    };

    req.on("close", cleanup);
    req.on("end", cleanup);
    return;
  }

  // Fallback extremo (si no hay tail ni powershell): usar fs.watch + lectura incremental
  let lastSize = 0;
  const st = statSafe(LOG_FILE);
  if (st) lastSize = st.size;

  const watcher = fs.watch(LOG_FILE, { persistent: true }, (eventType) => {
    if (eventType !== "change") return;
    const nowSt = statSafe(LOG_FILE);
    if (!nowSt) return;
    if (nowSt.size < lastSize) {
      // rotación o truncado
      lastSize = 0;
    }
    const readSize = nowSt.size - lastSize;
    if (readSize <= 0) return;
    const stream = fs.createReadStream(LOG_FILE, {
      start: lastSize,
      end: nowSt.size - 1,
      encoding: "utf8",
    });
    stream.on("data", (chunk) => {
      chunk.toString("utf8").split(/\r?\n/).forEach(sendLine);
    });
    stream.on("end", () => {
      lastSize = nowSt.size;
    });
  });

  const cleanup = () => {
    clearInterval(keepAlive);
    try {
      watcher.close();
    } catch {}
  };
  req.on("close", cleanup);
  req.on("end", cleanup);
});

// (Opcional) descarga del log completo
r.get("/logs/download", ensureAdmin, (req, res) => {
  if (!existsSafe(LOG_FILE))
    return res.status(404).json({ error: "Log no existe" });
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${path.basename(LOG_FILE)}"`
  );
  const rs = fs.createReadStream(LOG_FILE);
  rs.on("error", (e) => res.status(500).end(String(e?.message || e)));
  rs.pipe(res);
});

export default r;
