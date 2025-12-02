// src/routes/index.js
import express from "express";
import reportsRouter from "../api/reports.js";

const router = express.Router();

const { default: authRoutes } = await import("./auth.routes.js");
const { default: templates } = await import("./templates.js");
const { default: waRoutes } = await import("./wa.routes.js");
const { default: usersRoutes } = await import("./users.routes.js");
const { default: chatRoutes } = await import("./chat.routes.js");
const { default: MailRoutes } = await import("./mail.routes.js");
const { default: MailJobs } = await import("./mail.jobs.js");

const { default: botsRouter } = await import("./bots.js");
const { default: channelsRouter } = await import("./channels.js");
const { default: appointmentsRouter } = await import("../api/appointments.js");
const { default: logsRouter } = await import("./logs.js");
const { default: adminSqlite } = await import("./adminSqlite.js");
const { default: mastersRouter } = await import("../api/masters.js");
const { default: metaRoutes } = await import("./meta.routes.js");
const { default: messageTemplatesRoutes } = await import("./message.templates.routes.js");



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


export default router;
