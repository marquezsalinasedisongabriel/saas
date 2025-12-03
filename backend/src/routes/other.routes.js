import { Router } from "express";
import express from "express";
import path from "path";
import { initSocket, startWppSession, resetWppSession, sendWppMessage } 
  from "../wa/wppconnect-manager.js";

import mediaEmailRouter from "./media-email.js";
import secureStorageRouter from "./secure-storage.js";
import routes from "./index.js";

const router = Router();

// ===============================
// STATIC MEDIA
// ===============================
router.use(
  "/media/email",
  express.static(path.join(process.cwd(), "public", "media", "email"))
);

router.use("/media/email", mediaEmailRouter);

// ===============================
// SECURE STORAGE
// ===============================
router.use(secureStorageRouter);

// ===============================
// HEALTH CHECK
// ===============================
router.get("/health", (req, res) => res.json({ ok: true }));

// ===============================
// RUTAS NORMALES
// ===============================
router.use(routes);

// ===============================
// RUTAS WPP
// ===============================
router.get("/wa/:id/start", async (req, res) => {
  await startWppSession(req.params.id, req.io);
  res.json({ ok: true });
});

router.get("/wa/:id/reset", async (req, res) => {
  await resetWppSession(req.params.id, req.io);
  res.json({ ok: true });
});

router.get("/wa/:id/send", async (req, res) => {
  const { phone, text } = req.query;
  const r = await sendWppMessage(req.params.id, phone, text);
  res.json(r);
});

export default router;