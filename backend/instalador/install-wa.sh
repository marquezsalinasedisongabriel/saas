#!/usr/bin/env bash
set -euo pipefail

# ====== PARAMS ======
DOMAIN="midominio.com"
API_DOMAIN="api.midominio.com"
REPO_BACK="git@github.com:TUORG/wa-backend.git"
REPO_FRONT="git@github.com:TUORG/wa-frontend.git"
INSTALL_ROOT="/opt/wa"
NODE_VER="20"
# ====================

echo "==> Prepara SSH para GitHub"
mkdir -p ~/.ssh && chmod 700 ~/.ssh
# Añade host key de GitHub si no existe (evita prompt interactivo)
if ! grep -q "github.com" ~/.ssh/known_hosts 2>/dev/null; then
  ssh-keyscan -t ed25519 github.com >> ~/.ssh/known_hosts
  chmod 600 ~/.ssh/known_hosts
fi
# (Opcional) Iniciar agente y cargar llave
eval "$(ssh-agent -s)"
ssh-add ~/.ssh/id_ed25519

echo "==> Paquetes base"
apt update -y
apt install -y git ufw nginx sqlite3 unzip
apt install -y certbot python3-certbot-nginx || true

echo "==> Node.js LTS $NODE_VER"
curl -fsSL "https://deb.nodesource.com/setup_${NODE_VER}.x" | bash -
apt install -y nodejs

echo "==> Firewall"
ufw allow OpenSSH || true
ufw allow 'Nginx Full' || true
ufw --force enable || true

echo "==> Estructura"
mkdir -p "$INSTALL_ROOT/backend/storage/wa-sessions" "$INSTALL_ROOT/backend/storage/uploads" "$INSTALL_ROOT/backend/logs"
mkdir -p "$INSTALL_ROOT/frontend"
touch "$INSTALL_ROOT/backend/storage/database.db" || true

echo "==> Clonar repos privados (SSH Deploy Key)"
if [ ! -d "$INSTALL_ROOT/backend/.git" ]; then
  git clone "$REPO_BACK" "$INSTALL_ROOT/backend"
fi
if [ ! -d "$INSTALL_ROOT/frontend/.git" ]; then
  git clone "$REPO_FRONT" "$INSTALL_ROOT/frontend"
fi

echo "==> Instalar dependencias"
cd "$INSTALL_ROOT/backend" && npm ci
cd "$INSTALL_ROOT/frontend" && npm ci

echo "==> .env backend"
JWT_SECRET="$(openssl rand -hex 48)"
cat > "$INSTALL_ROOT/backend/.env" <<EOF
PORT=3001
NODE_ENV=production
CORS_ORIGIN=https://$DOMAIN
JWT_SECRET=$JWT_SECRET
FILE_STORAGE_DIR=$INSTALL_ROOT/backend/storage
BAILEYS_STATE_DIR=$INSTALL_ROOT/backend/storage/wa-sessions
UPLOAD_LIMIT=15mb
DB_CLIENT=sqlite
DB_FILE=$INSTALL_ROOT/backend/storage/database.db
EOF

echo "==> Build frontend"
echo "VITE_API_BASE=https://$API_DOMAIN" > "$INSTALL_ROOT/frontend/.env.production"
cd "$INSTALL_ROOT/frontend" && npm run build

echo "==> Permisos"
chown -R www-data:www-data "$INSTALL_ROOT"

echo "==> systemd servicio backend"
tee /etc/systemd/system/wa-back.service >/dev/null <<'EOF'
[Unit]
Description=WA Backend (Node.js)
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/wa/backend
ExecStart=/usr/bin/npm run start
Restart=always
RestartSec=5
Environment=NODE_ENV=production
User=www-data
Group=www-data
StandardOutput=append:/opt/wa/backend/logs/out.log
StandardError=append:/opt/wa/backend/logs/err.log
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now wa-back

echo "==> Nginx (frontend + api)"
tee /etc/nginx/conf.d/websocket.conf >/dev/null <<'EOF'
map $http_upgrade $connection_upgrade { default upgrade; '' close; }
EOF

tee /etc/nginx/sites-available/wa-frontend >/dev/null <<EOF
server {
    listen 80;
    server_name $DOMAIN www.$DOMAIN;
    root $INSTALL_ROOT/frontend/dist;
    index index.html;

    gzip on;
    gzip_types text/plain text/css application/javascript application/json image/svg+xml;
    gzip_min_length 1024;

    location ~* \.(?:ico|css|js|gif|jpe?g|png|svg|woff2?)$ {
        expires 30d;
        access_log off;
    }

    location / { try_files \$uri \$uri/ /index.html; }
}
EOF

tee /etc/nginx/sites-available/wa-api >/dev/null <<EOF
server {
    listen 80;
    server_name $API_DOMAIN;

    client_max_body_size 50m;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_connect_timeout 60s;
        proxy_send_timeout 300s;
        proxy_read_timeout 300s;
        send_timeout 300s;
    }
}
EOF

ln -sf /etc/nginx/sites-available/wa-frontend /etc/nginx/sites-enabled/wa-frontend
ln -sf /etc/nginx/sites-available/wa-api /etc/nginx/sites-enabled/wa-api
nginx -t && systemctl reload nginx

echo "==> Certbot TLS"
certbot --nginx -d "$DOMAIN" -d "www.$DOMAIN" --non-interactive --agree-tos -m "admin@$DOMAIN" || true
certbot --nginx -d "$API_DOMAIN" --non-interactive --agree-tos -m "admin@$DOMAIN" || true

echo "✅ Listo: https://$DOMAIN  |  https://$API_DOMAIN"
