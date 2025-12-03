import express from "express";

// IMPORTS ESTÁTICOS — SIN await
import authRoutes from "./auth.routes.js";
import templates from "./templates.js";
import waRoutes from "./wa.routes.js";
import usersRoutes from "./users.routes.js";
import chatRoutes from "./chat.routes.js";
import MailRoutes from "./mail.routes.js";
import MailJobs from "./mail.jobs.js";

import botsRouter from "./bots.js";
import channelsRouter from "./channels.js";
import appointmentsRouter from "../api/appointments.js";
import logsRouter from "./logs.js";
import adminSqlite from "./adminSqlite.js";
import mastersRouter from "../api/masters.js";
import metaRoutes from "./meta.routes.js";
import messageTemplatesRoutes from "./message.templates.routes.js";

import reportsRouter from "../api/reports.js";

import { logger } from "../logger.js";

const router = express.Router();

// RUTAS
router.use(authRoutes);
router.use("/", templates);
router.use("/", waRoutes);
router.use("/", usersRoutes);
router.use("/", chatRoutes);
router.use("/", MailRoutes);
router.use("/email", MailJobs);

router.use("/", botsRouter);
router.use("/", channelsRouter);
router.use("/", appointmentsRouter);
router.use("/", mastersRouter);
router.use("/", logsRouter);
router.use("/", adminSqlite);

router.use("/api/reports", reportsRouter);
router.use("/api/meta", metaRoutes);
router.use("/api/messages", messageTemplatesRoutes);

// Fallback 404 dentro del router
router.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});
/* -------------------------------------------------------
   Error handler
-------------------------------------------------------- */

/*
router.use((err, req, res, _next) => {
  if (String(err?.message || "").includes("not allowed by CORS")) {
    logger.warn({ err, origin: req.headers.origin }, "[CORS] blocked");
    return res
      .status(403)
      .json({ error: "CORS blocked", detail: err.message });
  }
  logger.error({ err, url: req.originalUrl }, "[SERVER ERROR]");
  res.status(500).json({ error: "Internal Server Error" });
});
*/

export default router;
