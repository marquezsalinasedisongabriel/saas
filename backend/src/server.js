import "./config/env.js"; // <- carga dotenv y define `env`
import { logger } from "./logger.js";
import { db } from "./db/index.js";
import { initDb } from "./bootstrap/db.js";
import cron from "node-cron";
import { runWorkerProcess } from "./services/email-worker.js";

// 1) Ejecutar migraciones ANTES de cargar la app y las rutas
await initDb();

// 2) Importar la app y Baileys DESPUÉS de initDb (para respetar el orden)
const { default: app } = await import("./application.js");
const { startWhatsAppFor } = await import("./wa/baileys.js");

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || "0.0.0.0";

// Ejecutar worker cada 5 segundos
//cron.schedule("*/5 * * * * *", async () => {
//  await runWorkerProcess();
//});

app.listen(PORT, HOST, async () => {
  logger.info({ url: `http://${HOST}:${PORT}` }, "API listening");

  const autoStart =
    String(process.env.AUTO_START_BAILEYS || "false").toLowerCase() === "true";

  if (!autoStart) {
    logger.info("[BOOT] AUTO_START_BAILEYS disabled");
    return;
  }

  try {
    const acc = db
      .prepare(
        `
        SELECT id
        FROM wa_accounts
        WHERE provider='baileys' AND status='active'
        ORDER BY id
        LIMIT 1
        `
      )
      .get();

    if (acc?.id) {
      logger.info({ accId: acc.id }, "[BOOT] Iniciando Baileys...");
      await startWhatsAppFor(acc.id);
      logger.info({ accId: acc.id }, "[BOOT] Baileys iniciado");
    } else {
      logger.info("[BOOT] No hay cuentas Baileys activas para iniciar");
    }
  } catch (err) {
    logger.error({ err }, "[BOOT] Error iniciando Baileys");
  }
});
