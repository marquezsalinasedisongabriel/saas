FROM node:20-bookworm-slim

# Herramientas de build + libvips (sharp lo necesita)
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends \
  python3 \
  make \
  g++ \
  libvips-dev \
  pkg-config \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copiar manifests primero
COPY package*.json ./

# Forzar build desde fuente (si lo necesitas)
ENV npm_config_build_from_source=true

# Instalar dependencias
RUN npm ci

# Copiar el resto del código
COPY . .

ENV NODE_ENV=production

# Rebuild explícito de better-sqlite3
RUN npm rebuild better-sqlite3 || true

EXPOSE 3001

CMD ["node", "src/server.js"]
