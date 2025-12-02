import express from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { logger } from "../logger.js";

const router = express.Router();

// Carpeta donde se guardan las imágenes de email
const uploadDir = path.join(process.cwd(), "public", "media", "email");

// Crear carpeta si no existe
try {
  fs.mkdirSync(uploadDir, { recursive: true });
  logger?.info?.(`📂 Carpeta de media email lista en: ${uploadDir}`);
} catch (err) {
  console.error("❌ Error creando carpeta media/email:", err);
  logger?.error?.("Error creando carpeta media/email", err);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase() || ".png";
    const base = path
      .basename(file.originalname || "img", ext)
      .replace(/[^a-z0-9_-]/gi, "_")
      .toLowerCase();
    cb(null, `${Date.now()}_${base}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
});

// Helper para base pública
function getBaseUrl(req) {
  return (
    process.env.MEDIA_PUBLIC_URL ||
    `${req.protocol}://${req.get("host")}`
  );
}

/**
 * POST /media/email
 * Body: file (form-data)
 * Respuesta:
 *  {
 *    ok: true,
 *    url: "https://tudominio.com/media/email/123_img.png", // absoluta
 *    path: "/media/email/123_img.png",                     // relativa
 *    filename: "123_img.png"
 *  }
 */
router.post("/", (req, res) => {
  upload.single("file")(req, res, (err) => {
    if (err) {
      logger?.error?.("❌ Error en upload de email media:", err);
      return res.status(400).json({ ok: false, error: err.message });
    }

    if (!req.file) {
      return res.status(400).json({ ok: false, error: "No file" });
    }

    const filename = req.file.filename;
    const baseUrl = getBaseUrl(req);
    const publicPath = `/media/email/${filename}`;
    const fullUrl = `${baseUrl}${publicPath}`;

    logger?.info?.(`📁 Archivo de email subido: ${publicPath}`);

    return res.json({
      ok: true,
      url: fullUrl,
      path: publicPath,
      filename,
    });
  });
});

/**
 * GET /media/email/list
 * Devuelve listado simple para la “biblioteca”
 */
router.get("/list", (req, res) => {
  fs.readdir(uploadDir, (err, files) => {
    if (err) {
      logger?.error?.("❌ Error leyendo media/email:", err);
      return res.status(500).json({ ok: false, error: "No se pudo leer la carpeta" });
    }

    const baseUrl = getBaseUrl(req);

    const images = (files || [])
      .filter((name) => /\.(png|jpe?g|gif|webp|svg)$/i.test(name))
      .map((filename) => {
        const pathRel = `/media/email/${filename}`;
        return {
          filename,
          url: `${baseUrl}${pathRel}`,
          path: pathRel,
        };
      });

    return res.json({ ok: true, images });
  });
});

// Servir archivos estáticos (importante para que las URLs funcionen)
router.use("/", express.static(uploadDir, { maxAge: "7d", index: false }));

export default router;
