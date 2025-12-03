#!/usr/bin/env bash
set -euo pipefail
cd /opt/saas
echo "▶ Build frontend..."
docker build -t wa-frontend:rt2 ./frontend
echo "▶ Rolling update (web) en todos los tenants..."
for f in /opt/saas/tenants/*.env; do
  slug="$(basename "$f" .env)"
  echo "  − $slug"
  docker compose --env-file "$f" -f /opt/saas/tenant-compose.yml -p "$slug" up -d --force-recreate web
done
echo "✅ Listo"
