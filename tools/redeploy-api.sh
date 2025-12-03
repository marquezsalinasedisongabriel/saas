#!/usr/bin/env bash
set -euo pipefail
cd /opt/saas
echo "▶ Build API..."
docker build -t wa-api:rt1 ./backend
echo "▶ Rolling update (api) en todos los tenants..."
for f in /opt/saas/tenants/*.env; do
  slug="$(basename "$f" .env)"
  echo "  − $slug"
  docker compose --env-file "$f" -f /opt/saas/tenant-compose.yml -p "$slug" up -d --force-recreate api
done
echo "✅ Listo"
