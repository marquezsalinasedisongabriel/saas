FROM node:20-bookworm-slim

# ------------------------------------------------------------
# Dependencias necesarias para módulos nativos (better-sqlite3)
# ------------------------------------------------------------
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends \
        python3 \
        make \
        g++ \
        git \
        ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# --------------------------
# Crear carpeta de la app
# --------------------------
WORKDIR /app

# --------------------------
# Copia solo package.json primero para aprovechar cache
# --------------------------
COPY package*.json ./

# Asegura compilación nativa
ENV npm_config_build_from_source=true

# --------------------------
# Instalación de dependencias
# --------------------------
RUN npm ci --omit=dev

# --------------------------
# Copiar resto del código
# --------------------------
COPY . .

ENV NODE_ENV=production

# Reconstrucción de better-sqlite3 (evita errores en runtime)
RUN npm rebuild better-sqlite3 || true

# --------------------------
# Crear directorios persistentes
# --------------------------
RUN mkdir -p /app/auth /app/storage /app/logs \
  && chmod -R 777 /app/auth /app/storage /app/logs

# --------------------------
# Exponer puerto de la API
# --------------------------
EXPOSE 3001

# --------------------------
# Comando de arranque
# --------------------------
CMD ["node", "src/server.js"]
