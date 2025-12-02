// src/routes/secure-storage.js
import express from "express";
import fs from "fs";
import path from "path";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { logger } from "../logger.js";

const router = express.Router();
const storageDir = path.join(process.cwd(), "storage");
const JWT_SECRET =
  env.JWT_SECRET || process.env.JWT_SECRET || "change-me-in-env";

function getBearer(req) {
  const h = String(req.headers.authorization || "");
  const [, token] = h.match(/^Bearer\s+(.+)/i) || [];
  return token || null;
}

function verifyToken(req, res, next) {
  try {
    const token = req.query.t || getBearer(req);
    if (!token) {
      logger.warn({ path: req.path }, "[AUTH] missing token");
      return res.status(401).json({ error: "No token" });
    }
    const payload = jwt.verify(String(token), JWT_SECRET);
    req.user = payload;
    logger.debug(
      { user: payload?.sub || payload?.id || payload },
      "[AUTH] token ok"
    );
    return next();
  } catch (e) {
    const msg =
      e?.name === "TokenExpiredError" ? "Token expired" : "Invalid token";
    logger.warn({ err: e, path: req.path }, "[AUTH] token invalid");
    return res.status(401).json({ error: msg });
  }
}

function sanitizeRel(p) {
  const out = path
    .normalize(decodeURIComponent(p || ""))
    .replace(/^(\.\.(\/|\\|$))+/g, "")
    .replace(/^storage[\\/]/i, "")
    .replace(/\\/g, "/");
  logger.debug({ input: p, out }, "[STORAGE] sanitizeRel");
  return out;
}

function isInside(base, abs) {
  const rel = path.relative(base, abs);
  const inside = rel && !rel.startsWith("..") && !path.isAbsolute(rel);
  logger.debug({ base, abs, rel, inside }, "[STORAGE] isInside");
  return inside;
}

function sendWithRange(req, res, absPath, mime) {
  const stat = fs.statSync(absPath);
  const size = stat.size;
  const range = req.headers.range;

  res.setHeader("Accept-Ranges", "bytes");
  if (mime) res.type(mime);

  if (!range) {
    res.setHeader("Content-Length", size);
    logger.info({ file: absPath, size }, "[STORAGE] send full");
    return fs.createReadStream(absPath).pipe(res);
  }

  const match = range.match(/bytes=(\d*)-(\d*)/);
  const start = match && match[1] ? parseInt(match[1], 10) : 0;
  const end = match && match[2] ? parseInt(match[2], 10) : size - 1;

  if (start >= size || end >= size) {
    logger.warn({ file: absPath, range, size }, "[STORAGE] 416 invalid range");
    res.status(416).setHeader("Content-Range", `bytes */${size}`).end();
    return;
  }

  logger.info(
    { file: absPath, range: { start, end }, size },
    "[STORAGE] send partial"
  );
  res.status(206);
  res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
  res.setHeader("Content-Length", end - start + 1);
  fs.createReadStream(absPath, { start, end }).pipe(res);
}

// /secure-storage/... y /api/secure-storage/...
router.get(/^\/(?:api\/)?secure-storage\/(.*)$/, verifyToken, (req, res) => {
  try {
    const wildcard = req.params[0] ?? "";
    logger.debug({ wildcard }, "[STORAGE] request");
    const rel = sanitizeRel(wildcard);
    const abs = path.join(storageDir, rel);

    if (!isInside(storageDir, abs)) {
      logger.warn({ abs }, "[STORAGE] outside base - forbidden");
      return res.status(403).json({ error: "Forbidden" });
    }
    if (!fs.existsSync(abs)) {
      logger.warn({ abs }, "[STORAGE] not found");
      return res.status(404).json({ error: "File not found" });
    }

    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      logger.warn({ abs }, "[STORAGE] is directory - forbidden");
      return res.status(403).json({ error: "Directory listing forbidden" });
    }

    const ext = path.extname(abs).toLowerCase();
    const mime =
      ext === ".webp"
        ? "image/webp"
        : ext === ".png"
        ? "image/png"
        : ext === ".jpg" || ext === ".jpeg"
        ? "image/jpeg"
        : ext === ".gif"
        ? "image/gif"
        : ext === ".svg"
        ? "image/svg+xml"
        : ext === ".ogg" || ext === ".opus"
        ? "audio/ogg"
        : ext === ".amr"
        ? "audio/amr"
        : ext === ".mp3"
        ? "audio/mpeg"
        : ext === ".mp4"
        ? "video/mp4"
        : ext === ".webm"
        ? "video/webm"
        : ext === ".pdf"
        ? "application/pdf"
        : undefined;

    res.setHeader("Cache-Control", "private, max-age=0, must-revalidate");
    return sendWithRange(req, res, abs, mime);
  } catch (e) {
    logger.error({ err: e }, "[secure-storage] error");
    return res.status(500).json({ error: "secure storage failed" });
  }
});

export default router;
