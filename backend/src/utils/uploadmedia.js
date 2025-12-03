// utils/uploader.js
import multer from "multer";
import path from "path";
import fs from "fs";

const uploadDir = "./uploads/media"; // 👈 cambiamos a media general

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// ✔ Soportar PDFs, imágenes, videos, audios, etc.
const allowedMime = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "audio/mpeg",
  "audio/ogg",
  "video/mp4",
  "video/quicktime",
];

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const name = Date.now() + "_" + Math.random().toString(36).slice(2) + ext;
    cb(null, name);
  },
});

const fileFilter = (req, file, cb) => {
  if (allowedMime.includes(file.mimetype)) {
    return cb(null, true);
  }
  cb(new Error("Tipo de archivo no permitido: " + file.mimetype));
};

export const uploadChatMedia = multer({
  storage,
  fileFilter,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB
});
