#!/usr/bin/env sh
set -eu

# Genera config.js con la URL del API que viene del entorno (API_URL)
: "${API_URL:=}"

if [ -n "$API_URL" ]; then
  echo "📡 Generando config.js con API_BASE=$API_URL"
  printf 'window.__APP_CONFIG__ = { API_BASE: "%s" };\n' "$API_URL" > /usr/share/nginx/html/config.js
else
  echo "⚠️  No se definió API_URL, dejando config.js vacío"
  printf 'window.__APP_CONFIG__ = { API_BASE: "" };\n' > /usr/share/nginx/html/config.js
fi

# Archivo de salud (por si falta)
echo "ok" > /usr/share/nginx/html/health

exec nginx -g 'daemon off;'
