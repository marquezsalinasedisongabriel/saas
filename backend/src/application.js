import express from "express";
import path from "path";
import { fileURLToPath } from "url";

import { applyLogging } from "./middlewares/logging.js";
import { applyCors } from "./middlewares/cors.js";

import mediaEmailRouter from "./routes/media-email.js";
import secureStorageRouter from "./routes/secure-storage.js";
import routes from "./routes/index.js";

import { logger } from "./logger.js";
import { getStatesSnapshot } from "./wa/baileys.js";

// Crear instancia de Express
const app = express();

// __dirname correcto para ESM (por si lo necesitas)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/* -------------------------------------------------------
   Middlewares globales
-------------------------------------------------------- */

applyLogging(app);
applyCors(app);

app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true }));

/* -------------------------------------------------------
   /media/email — Público (static + upload)
-------------------------------------------------------- */

app.use(
  "/media/email",
  express.static(path.join(process.cwd(), "public", "media", "email"))
);

app.use("/media/email", mediaEmailRouter);

/* -------------------------------------------------------
   secure-storage — Protegido con token
-------------------------------------------------------- */

app.use(secureStorageRouter);

/* -------------------------------------------------------
   Healthcheck
-------------------------------------------------------- */

app.get("/health", (_req, res) => {
  logger.debug("[HEALTH] ok");
  res.json({ ok: true });
});

/* -------------------------------------------------------
   Rutas principales (agrupadas en routes/index.js)
-------------------------------------------------------- */

app.use(routes);

/* -------------------------------------------------------
   Debug helpers
-------------------------------------------------------- */

app.get("/__debug/baileys", (_req, res) => {
  try {
    const states = getStatesSnapshot();
    logger.debug(
      { statesCount: Object.keys(states || {}).length },
      "[DEBUG] baileys"
    );
    res.json({ states });
  } catch (e) {
    logger.error({ err: e }, "[DEBUG] baileys failed");
    res.status(500).json({ error: "debug baileys failed" });
  }
});

/* -------------------------------------------------------
   404 handler
-------------------------------------------------------- */

app.use((req, res) => {
  logger.warn({ method: req.method, url: req.originalUrl }, "[404] Not found");
  res.status(404).json({ error: "Not found" });
});

/* -------------------------------------------------------
   Error handler
-------------------------------------------------------- */

app.use((err, req, res, _next) => {
  if (String(err?.message || "").includes("not allowed by CORS")) {
    logger.warn({ err, origin: req.headers.origin }, "[CORS] blocked");
    return res
      .status(403)
      .json({ error: "CORS blocked", detail: err.message });
  }
  logger.error({ err, url: req.originalUrl }, "[SERVER ERROR]");
  res.status(500).json({ error: "Internal Server Error" });
});

export default app;
