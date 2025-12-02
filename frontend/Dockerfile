# ====== STAGE 1: build ======
FROM node:20-alpine AS build
WORKDIR /app

# Dependencias necesarias para compilar sharp en Alpine
RUN apk add --no-cache \
  python3 \
  make \
  g++ \
  vips-dev \
  vips-tools \
  pkgconfig

COPY package*.json ./
RUN npm ci

COPY . .

# Si quieres inyectar algo en build, opcional:
ARG API_BASE=""
ENV VITE_API_BASE=${API_BASE}
ENV REACT_APP_API_BASE=${API_BASE}

RUN npm run build

# Normaliza salida (Vite=dist, CRA=build) en /app/_out
RUN if [ -d dist ]; then cp -r dist _out; \
  elif [ -d build ]; then cp -r build _out; \
  else echo "No build dir (ni dist ni build)" && exit 1; fi


# ====== STAGE 2: runtime (nginx) ======
FROM nginx:alpine

# Copia los estáticos generados en el build
COPY --from=build /app/_out/ /usr/share/nginx/html/

# Archivo de salud para Traefik/healthcheck
RUN printf "ok\n" > /usr/share/nginx/html/health

# Config Nginx con fallback a index.html (evita 404 en rutas SPA)
COPY nginx.default.conf /etc/nginx/conf.d/default.conf

# Genera config.js en runtime con la URL del API del tenant
RUN cat > /docker-entrypoint.d/10-gen-config.sh <<'SH'
#!/bin/sh
set -e
API_BASE="${API_BASE:-}"
if [ -n "$API_BASE" ]; then
  printf 'window.__APP_CONFIG__ = { API_BASE: "%s" };\n' "$API_BASE" > /usr/share/nginx/html/config.js
else
  printf 'window.__APP_CONFIG__ = { API_BASE: "" };\n' > /usr/share/nginx/html/config.js
fi
SH
RUN chmod +x /docker-entrypoint.d/10-gen-config.sh

# Healthcheck
HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1/health || exit 1

EXPOSE 80
