// src/middlewares/logging.js
import { httpLogger, logger } from "../logger.js";

export function applyLogging(app) {
  // Log de requests entrantes
  app.use(httpLogger);

  // Log al finalizar cada respuesta
  app.use((req, res, next) => {
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      const durMs = Number((process.hrtime.bigint() - start) / 1000000n);
      logger.debug(
        {
          method: req.method,
          url: req.originalUrl,
          status: res.statusCode,
          durMs,
        },
        "[HTTP] response"
      );
    });
    next();
  });
}
