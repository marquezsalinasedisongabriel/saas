// src/middlewares/cors.js
import cors from "cors";
import { logger } from "../logger.js";

export function applyCors(app) {
  // Log de origen para debug
  app.use((req, _res, next) => {
    logger.debug({ origin: req.headers.origin }, "[CORS] incoming origin");
    next();
  });

  // CORS permisivo para desarrollo
  app.use(
    cors({
      origin: (origin, callback) => {
        // Permitir peticiones sin origin (Postman, curl)
        if (!origin) return callback(null, true);

        // Whitelist de desarrollo
        const whitelist = [
          "http://localhost:3000",
          "http://localhost:3001",
          "http://127.0.0.1:3000",
          "http://127.0.0.1:3001",
          "http://localhost:5173",
          "http://127.0.0.1:5173",
        ];

        if (whitelist.includes(origin)) {
          return callback(null, true);
        } else {
          logger.warn({ origin }, "[CORS] BLOCKED ORIGIN");
          return callback(new Error("not allowed by CORS"), false);
        }
      },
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
    })
  );

  // OPTIONS preflight
  app.options("*", cors());
}
