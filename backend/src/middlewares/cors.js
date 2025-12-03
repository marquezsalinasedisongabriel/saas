// src/middlewares/cors.js
import cors from "cors";
import { logger } from "../logger.js";

const ORIGINS = (
  process.env.CORS_ORIGINS ||
  process.env.CORS_ORIGIN ||
  [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ].join(",")
)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const corsOptions = {
  origin: (_origin, cb) => cb(null, true),
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "Cache-Control",
    "Pragma",
    "X-Requested-With",
    "If-None-Match",
    "If-Modified-Since",
  ],
  optionsSuccessStatus: 204,
};

export function applyCors(app) {
  // Manual base
  app.use((req, res, next) => {
    const origin =
      req.headers.origin ||
      process.env.CORS_FALLBACK_ORIGIN ||
      "http://localhost:3000";

    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET,POST,PUT,PATCH,DELETE,OPTIONS"
    );
    res.setHeader(
      "Access-Control-Allow-Headers",
      [
        "Content-Type",
        "Authorization",
        "Cache-Control",
        "Pragma",
        "X-Requested-With",
        "If-None-Match",
        "If-Modified-Since",
      ].join(", ")
    );

    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }

    next();
  });

  // Log origen
  app.use((req, _res, next) => {
    logger.debug({ origin: req.headers.origin }, "[CORS] incoming origin");
    next();
  });

  // cors lib
  app.use(cors(corsOptions));
  app.options(/.*/, cors(corsOptions));

  return { ORIGINS, corsOptions };
}
