#!/usr/bin/env bash
set -euo pipefail

# ──────────────────────────────────────────────────────────────
# Rutas y archivos
# ──────────────────────────────────────────────────────────────
TENANTS_DIR="/opt/saas/tenants"
COMPOSE_FILE="/opt/saas/tenant-compose.yml"

# Directorios de build (para tus imágenes app)
BACKEND_DIR="/opt/saas/backend"
FRONTEND_DIR="/opt/saas/frontend"

# Dominio base (para WEB_HOST/API_HOST/FLOW_HOST)
BASE_DOMAIN="${BASE_DOMAIN:-platinumtics.com}"
API_SUBDOMAIN="${API_SUBDOMAIN:-api}"

# n8n (flow)
FLOW_SUBDOMAIN="${FLOW_SUBDOMAIN:-flow}"
N8N_IMAGE_REPO="${N8N_IMAGE_REPO:-n8nio/n8n}"
N8N_TAG="${N8N_TAG:-latest}"
GENERIC_TIMEZONE="${GENERIC_TIMEZONE:-America/Guayaquil}"
TZ="${TZ:-America/Guayaquil}"

# Repos por defecto (puedes sobreescribir en cada .env de tenant)
DEFAULT_API_IMAGE_REPO="${DEFAULT_API_IMAGE_REPO:-wa-api}"
DEFAULT_WEB_IMAGE_REPO="${DEFAULT_WEB_IMAGE_REPO:-wa-frontend}"

usage() {
  cat <<USAGE
Uso:
  # ➤ Crear y probar una release NUEVA sin tocar lo existente
  $0 build --api X --front Y [--no-cache]
  $0 create --tenant beta --api X --front Y [--register] [--no-recreate] [--dry-run]
  $0 up --tenant beta [--force-recreate]
  $0 down --tenant beta

  # ➤ Operaciones sobre tenants existentes
  $0 set --api X --front Y [--all | --tenants demo,acme] [--no-recreate] [--dry-run]
  $0 pin --tenant demo --api X --front Y [--no-recreate] [--dry-run]
  $0 rollback --prev [--all | --tenants demo,acme] [--no-recreate] [--dry-run]
  $0 rollback --to-api X --to-front Y [--all | --tenants demo,acme] [--no-recreate] [--dry-run]
  $0 status [--tenants demo,acme]

Notas:
  - create escribe .env con SLUG/DB/JWT/hosts/repos/tags + claves de n8n (flow) y levanta web/api/flow.
USAGE
}

# ──────────────────────────────────────────────────────────────
# Utilidades
# ──────────────────────────────────────────────────────────────
log_hist() {
  local slug="$1" old_api="$2" old_front="$3" new_api="$4" new_front="$5"
  mkdir -p "$TENANTS_DIR/.history"
  printf '%s\t%s\t%s\t%s\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$old_api" "$old_front" "$new_api" "$new_front" \
    >> "$TENANTS_DIR/.history/${slug}.log"
}

list_tenants() {
  if [[ ${TENANT_LIST:-} != "" ]]; then
    tr ',' '\n' <<<"$TENANT_LIST"
  else
    find "$TENANTS_DIR" -maxdepth 1 -type f -name '*.env' -printf '%f\n' | sed 's/\.env$//'
  fi
}

edit_env() {
  local envf="$1" key="$2" val="$3"
  if grep -q "^${key}=" "$envf"; then
    sed -i "s|^${key}=.*|${key}=${val}|" "$envf"
  else
    echo "${key}=${val}" >> "$envf"
  fi
}

compose_up() {
  local envf="$1" slug="$2" force="${3:-false}"
  if [[ "$force" == "true" ]]; then
    docker compose --env-file "$envf" -f "$COMPOSE_FILE" -p "$slug" \
      up -d --force-recreate web api flow
  else
    docker compose --env-file "$envf" -f "$COMPOSE_FILE" -p "$slug" \
      up -d web api flow
  fi
}

compose_down() {
  local envf="$1" slug="$2"
  docker compose --env-file "$envf" -f "$COMPOSE_FILE" -p "$slug" down
}

show_status() {
  local slug="$1"
  docker compose --env-file "$TENANTS_DIR/$slug.env" -f "$COMPOSE_FILE" -p "$slug" ps --format 'table {{.Name}}\t{{.Image}}\t{{.State}}'
}

# ──────────────────────────────────────────────────────────────
# Helpers de CREATE / REGISTER / BUILD
# ──────────────────────────────────────────────────────────────
rand_b64url() { openssl rand 12 | base64 | tr '+/' '-_' | tr -d '=' | cut -c1-16; }
rand_hex32()  { openssl rand -hex 32; }

create_tenant_env() {
  local slug="$1" api_tag="$2" front_tag="$3"

  local flow_host="${slug}.${FLOW_SUBDOMAIN}.${BASE_DOMAIN}"
  local envf="$TENANTS_DIR/$slug.env"
  local web_host="${slug}.${BASE_DOMAIN}"
  local api_host="${slug}.${API_SUBDOMAIN}.${BASE_DOMAIN}"

  [[ -f "$envf" ]] && { echo "Ya existe $envf"; return 1; }
  mkdir -p "$TENANTS_DIR"

  # DB por defecto
  local db_user="$slug"
  local db_name="tenant_${slug}"
  local db_pass
  db_pass="$(rand_b64url)"

  # Variables para labels/compose
  local base_domain="${BASE_DOMAIN}"
  local api_subdomain="${API_SUBDOMAIN}"

  # Escribir .env del tenant (n8n/flow)
cat > "$envf" <<EOF
SLUG=${slug}
ENV_FILE=${TENANTS_DIR}/${slug}.env

# Imágenes app (puedes cambiarlas por tenant)
API_IMAGE_REPO=${DEFAULT_API_IMAGE_REPO}
WEB_IMAGE_REPO=${DEFAULT_WEB_IMAGE_REPO}
API_TAG=${api_tag}
FRONT_TAG=${front_tag}

# n8n (servicio "flow")
FLOW_SUBDOMAIN=${FLOW_SUBDOMAIN}
N8N_IMAGE_REPO=${N8N_IMAGE_REPO}
N8N_TAG=${N8N_TAG}
N8N_DIAGNOSTICS_ENABLED=false
N8N_HEALTHCHECK_ACTIVE=true
N8N_SECURE_COOKIE=true

# Hosts/URLs
WEB_HOST=${web_host}
API_HOST=${api_host}
FLOW_HOST=${flow_host}
APP_URL=https://${web_host}
API_URL=https://${api_host}
# URL pública para webhooks de n8n
WEBHOOK_URL=https://${flow_host}

# Dominios base (para labels de Traefik, etc.)
BASE_DOMAIN=${base_domain}
API_SUBDOMAIN=${api_subdomain}

# Timezone
GENERIC_TIMEZONE=${GENERIC_TIMEZONE}
TZ=${TZ}

# DB
DB_HOST=${DB_HOST:-127.0.0.1}
DB_USER=${db_user}
DB_PASS=${db_pass}
DB_NAME=${db_name}

# Seguridad/otros
JWT_SECRET=$(rand_hex32)
APP_ENV=production
EOF

  # Preparar volumen de datos de n8n (evita EACCES)
  local data_dir="/opt/saas/data/n8n/${slug}"
  mkdir -p "$data_dir"
  # n8n suele correr como uid/gid 1000
  chown -R 1000:1000 "$data_dir" || true
  chmod -R u+rwX,g+rwX "$data_dir"

  # Devolver SOLO la ruta del .env (a STDOUT)
  printf '%s\n' "$envf"
}

register_tenant_api() {
  local slug="$1"
  local token="${TOKEN:-pon_un_token_largo_aleatorio}"
  local base="${TENANTS_API_URL:-http://127.0.0.1:8787}"

  local tmp http_code body
  tmp="$(mktemp)"
  http_code=$(curl -sS -o "$tmp" -w '%{http_code}' \
    -X POST "${base}/tenants" \
    -H "Authorization: Bearer $token" \
    -H "Content-Type: application/json" \
    -d "{\"subdomain\":\"${slug}\"}" || true)
  body="$(cat "$tmp")"; rm -f "$tmp"

  if [[ "$http_code" =~ ^20(0|1)$ ]]; then
    echo "[register] OK ($http_code): $body"
    return 0
  fi
  if grep -qi "Subdominio ya existe" <<<"$body" || [[ "$http_code" == "409" ]]; then
    echo "[register] Ya existía, continúo."
    return 0
  fi
  echo "[register] Error ($http_code): $body"
  return 1
}

build_images() {
  local api_tag="$1" front_tag="$2" no_cache="$3"
  local api_repo="${DEFAULT_API_IMAGE_REPO}"
  local web_repo="${DEFAULT_WEB_IMAGE_REPO}"

  echo "[build] Backend -> ${api_repo}:${api_tag}"
  if [[ "$no_cache" == "true" ]]; then
    docker build --no-cache -t "${api_repo}:${api_tag}" "$BACKEND_DIR"
  else
    docker build -t "${api_repo}:${api_tag}" "$BACKEND_DIR"
  fi

  echo "[build] Frontend -> ${web_repo}:${front_tag}"
  if [[ "$no_cache" == "true" ]]; then
    docker build --no-cache -t "${web_repo}:${front_tag}" "$FRONTEND_DIR"
  else
    docker build -t "${web_repo}:${front_tag}" "$FRONTEND_DIR"
  fi
}

# ──────────────────────────────────────────────────────────────
# Parseo de args
# ──────────────────────────────────────────────────────────────
cmd="${1:-}"
shift || true
[[ -z "$cmd" ]] && { usage; exit 1; }

ALL=false
TENANT_LIST=""
NO_RECREATE=false
DRY=false
API_TAG_TO=""
FRONT_TAG_TO=""
ROLLBACK_PREV=false
ONE_TENANT=""
REGISTER=false
FORCE_RECREATE=false
NO_CACHE=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --all) ALL=true ;;
    --tenants) TENANT_LIST="${2:-}"; shift ;;
    --tenant) ONE_TENANT="${2:-}"; shift ;;
    --api|--to-api) API_TAG_TO="${2:-}"; shift ;;
    --front|--to-front) FRONT_TAG_TO="${2:-}"; shift ;;
    --prev) ROLLBACK_PREV=true ;;
    --register) REGISTER=true ;;
    --no-recreate) NO_RECREATE=true ;;
    --force-recreate) FORCE_RECREATE=true ;;
    --no-cache) NO_CACHE=true ;;
    --dry-run) DRY=true ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Arg desconocido: $1"; usage; exit 1 ;;
  esac
  shift
done

# Tenants target (para comandos que lo requieran)
if [[ -n "$ONE_TENANT" ]]; then
  TENANT_LIST="$ONE_TENANT"
elif [[ "$ALL" == "true" && -z "$TENANT_LIST" ]]; then
  TENANT_LIST="" # se resolverá con list_tenants (todos)
elif [[ -z "$ALL" && -z "$TENANT_LIST" && "$cmd" =~ ^(set|pin|rollback|status)$ ]]; then
  echo "Debe usar --all o --tenants o --tenant"; exit 1
fi

# ──────────────────────────────────────────────────────────────
# Comandos
# ──────────────────────────────────────────────────────────────
case "$cmd" in
  # ===================== BUILD (solo compilar imágenes app) =====================
  build)
    [[ -z "$API_TAG_TO" || -z "$FRONT_TAG_TO" ]] && { echo "build requiere --api y --front"; exit 1; }
    echo "[*] Compilando imágenes API:${API_TAG_TO}  FRONT:${FRONT_TAG_TO}"
    if [[ "$DRY" == "true" ]]; then
      echo "(dry-run) docker build ${DEFAULT_API_IMAGE_REPO}:${API_TAG_TO} y ${DEFAULT_WEB_IMAGE_REPO}:${FRONT_TAG_TO} (no-cache=${NO_CACHE})"
      exit 0
    fi
    build_images "$API_TAG_TO" "$FRONT_TAG_TO" "$NO_CACHE"
    ;;

  # ===================== CREATE (nuevo tenant) =====================
  create)
    [[ -z "$ONE_TENANT" ]] && { echo "Debe indicar --tenant"; exit 1; }
    [[ -z "$API_TAG_TO" || -z "$FRONT_TAG_TO" ]] && { echo "create requiere --api y --front"; exit 1; }

    echo "[*] Creando tenant $ONE_TENANT con API:${API_TAG_TO} FRONT:${FRONT_TAG_TO}"
    if [[ "$DRY" == "true" ]]; then
      echo "(dry-run) crear .env con SLUG/DB/hosts/repos/tags/JWT + n8n (flow); registrar (si --register); levantar (a menos que --no-recreate)"
      exit 0
    fi

    envf="$(create_tenant_env "$ONE_TENANT" "$API_TAG_TO" "$FRONT_TAG_TO")" || exit 1

    if [[ "$REGISTER" == "true" ]]; then
      echo "[*] Registrando tenant en API…"
      register_tenant_api "$ONE_TENANT" || echo "Aviso: registro falló (continúo)"
    fi

    if [[ "$NO_RECREATE" != "true" ]]; then
      echo "[*] Levantando servicios…"
      compose_up "$envf" "$ONE_TENANT" "true"
    else
      echo "[*] .env creado. Ejecuta manualmente:"
      echo "    docker compose --env-file $envf -f $COMPOSE_FILE -p $ONE_TENANT up -d web api flow"
    fi
    ;;

  # ===================== UP/DOWN SOLO ESE TENANT =====================
  up)
    [[ -z "$ONE_TENANT" ]] && { echo "up requiere --tenant"; exit 1; }
    envf="$TENANTS_DIR/$ONE_TENANT.env"
    [[ ! -f "$envf" ]] && { echo "No existe $envf"; exit 1; }
    echo "[*] Levantando $ONE_TENANT (force=${FORCE_RECREATE})…"
    compose_up "$envf" "$ONE_TENANT" "$FORCE_RECREATE"
    ;;

  down)
    [[ -z "$ONE_TENANT" ]] && { echo "down requiere --tenant"; exit 1; }
    envf="$TENANTS_DIR/$ONE_TENANT.env"
    [[ ! -f "$envf" ]] && { echo "No existe $envf"; exit 1; }
    echo "[*] Apagando $ONE_TENANT…"
    compose_down "$envf" "$ONE_TENANT"
    ;;

  # ===================== SET / PIN (actualizar versiones) =====================
  set|pin)
    if [[ -z "$API_TAG_TO" || -z "$FRONT_TAG_TO" ]]; then
      echo "Falta --api y/o --front"; exit 1
    fi
    for slug in $(list_tenants); do
      envf="$TENANTS_DIR/$slug.env"
      [[ ! -f "$envf" ]] && { echo "No existe $envf, salto"; continue; }
      old_api="$(grep -E '^API_TAG=' "$envf" | cut -d= -f2- || true)"
      old_front="$(grep -E '^FRONT_TAG=' "$envf" | cut -d= -f2- || true)"

      echo "[*] $slug: API ${old_api}->${API_TAG_TO} | FRONT ${old_front}->${FRONT_TAG_TO}"

      if [[ "$DRY" == "true" ]]; then
        continue
      fi

      cp "$envf" "${envf}.bak.$(date +%Y%m%d%H%M%S)"
      edit_env "$envf" "API_TAG" "$API_TAG_TO"
      edit_env "$envf" "FRONT_TAG" "$FRONT_TAG_TO"
      log_hist "$slug" "$old_api" "$old_front" "$API_TAG_TO" "$FRONT_TAG_TO"

      if [[ "$NO_RECREATE" != "true" ]]; then
        compose_up "$envf" "$slug" "true"
      fi
    done
    ;;

  # ===================== ROLLBACK (solo API/FRONT) =====================
  rollback)
    if [[ "$ROLLBACK_PREV" == "true" ]]; then
      for slug in $(list_tenants); do
        logf="$TENANTS_DIR/.history/${slug}.log"
        [[ ! -f "$logf" ]] && { echo "[$slug] Sin historial"; continue; }
        if [[ $(wc -l < "$logf") -lt 2 ]]; then
          echo "[$slug] No hay versión previa suficiente"; continue
        fi
        prev_line="$(tail -n 2 "$logf" | head -n 1)"
        to_api="$(awk '{print $4}' <<<"$prev_line")"
        to_front="$(awk '{print $5}' <<<"$prev_line")"
        echo "[*] $slug: rollback --prev -> ${to_api}/${to_front}"

        if [[ "$DRY" == "true" ]]; then
          continue
        fi
        envf="$TENANTS_DIR/$slug.env"
        old_api="$(grep -E '^API_TAG=' "$envf" | cut -d= -f2- || true)"
        old_front="$(grep -E '^FRONT_TAG=' "$envf" | cut -d= -f2- || true)"

        cp "$envf" "${envf}.bak.$(date +%Y%m%d%H%M%S)"
        edit_env "$envf" "API_TAG" "$to_api"
        edit_env "$envf" "FRONT_TAG" "$to_front"
        log_hist "$slug" "$old_api" "$old_front" "$to_api" "$to_front"

        if [[ "$NO_RECREATE" != "true" ]]; then
          compose_up "$envf" "$slug" "true"
        fi
      done
    else
      if [[ -z "$API_TAG_TO" || -z "$FRONT_TAG_TO" ]]; then
        echo "Rollback requiere --prev o ambos --to-api y --to-front"; exit 1
      fi
      for slug in $(list_tenants); do
        echo "[*] $slug: rollback -> ${API_TAG_TO}/${FRONT_TAG_TO}"
        if [[ "$DRY" == "true" ]]; then
          continue
        fi
        envf="$TENANTS_DIR/$slug.env"
        old_api="$(grep -E '^API_TAG=' "$envf" | cut -d= -f2- || true)"
        old_front="$(grep -E '^FRONT_TAG=' "$envf" | cut -d= -f2- || true)"
        cp "$envf" "${envf}.bak.$(date +%Y%m%d%H%M%S)"
        edit_env "$envf" "API_TAG" "$API_TAG_TO"
        edit_env "$envf" "FRONT_TAG" "$FRONT_TAG_TO"
        log_hist "$slug" "$old_api" "$old_front" "$API_TAG_TO" "$FRONT_TAG_TO"
        if [[ "$NO_RECREATE" != "true" ]]; then
          compose_up "$envf" "$slug" "true"
        fi
      done
    fi
    ;;

  # ===================== STATUS =====================
  status)
    for slug in $(list_tenants); do
      echo "=== $slug ==="
      show_status "$slug" || true
      grep -E '^(API_TAG|FRONT_TAG|API_IMAGE_REPO|WEB_IMAGE_REPO|WEB_HOST|API_HOST|FLOW_HOST|WEBHOOK_URL|N8N_IMAGE_REPO|N8N_TAG|FLOW_SUBDOMAIN|BASE_DOMAIN|API_SUBDOMAIN|GENERIC_TIMEZONE|TZ)=' "$TENANTS_DIR/$slug.env" || true
      echo
    done
    ;;

  *)
    usage; exit 1 ;;
esac
