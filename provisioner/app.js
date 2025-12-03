import "dotenv/config";
import express from "express";
import mysql from "mysql2/promise";
import fs from "fs/promises";
import fssync from "fs";
import path from "path";
import crypto from "node:crypto";
import slugify from "slugify";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execa = promisify(execFile);

const {
  // === Provisioner ===
  PORT = 8080,                       // Puedes poner 8787 en tu .env
  HOST = "127.0.0.1",

  // === DB root (para crear DB por tenant) ===
  DB_HOST = "127.0.0.1",
  DB_ROOT_PASS,

  // === Rutas/archivos ===
  TENANTS_DIR = "/opt/saas/tenants",
  COMPOSE_FILE = "/opt/saas/tenant-compose.yml",

  // === Seguridad ===
  PROVISION_TOKEN,

  // === Dominios base ===
  BASE_DOMAIN = "platinumtics.com",
  API_SUBDOMAIN = "api",

  // === Imágenes por defecto (tu stack wa) ===
  DEFAULT_API_IMAGE_REPO = "wa-api",
  DEFAULT_WEB_IMAGE_REPO = "wa-frontend",
  DEFAULT_API_TAG = "rt1",
  DEFAULT_FRONT_TAG = "rt2",

  // === BOTPRESS (reemplaza Flowise) ===
  // si quieres reutilizar el subdominio "flow", pon BP_SUBDOMAIN=flow en tu .env
  BP_SUBDOMAIN = "bot",
  DEFAULT_BP_IMAGE_REPO = "botpress/server",
  DEFAULT_BP_TAG = "v12_31_5",
  // (opcional) si congelas por digest global para todos los tenants:
  BP_IMAGE_REF,

  // === Base de datos (bind-mount) para Botpress por tenant ===
  BP_DATA_BASE = "/opt/saas/data/botpress"
} = process.env;

const app = express();
app.use(express.json());

// --- utils ---
const okSlug = (s) =>
  typeof s === "string" &&
  /^[a-z0-9-]{3,30}$/.test(s) &&
  ![
    "www",
    "api",
    "admin",
    "mail",
    "cdn",
    "static",
    "coolify",
    "traefik",
  ].includes(s);

const envPathFor = (slug) => path.join(TENANTS_DIR, `${slug}.env`);
const lockPathFor = (slug) => path.join(TENANTS_DIR, `${slug}.lock`);

async function withLock(slug, fn) {
  const lock = lockPathFor(slug);
  const fd = fssync.openSync(lock, "wx"); // falla si ya existe
  try {
    return await fn();
  } finally {
    try {
      fssync.closeSync(fd);
    } catch {}
    try {
      await fs.unlink(lock);
    } catch {}
  }
}

async function tenantExists(slug) {
  try {
    await fs.access(envPathFor(slug));
    return true;
  } catch {
    return false;
  }
}

async function ensureDb(dbName, dbUser, dbPass) {
  const conn = await mysql.createConnection({
    host: DB_HOST,
    user: "root",
    password: DB_ROOT_PASS,
  });
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\``);
  await conn.query(
    `CREATE USER IF NOT EXISTS \`${dbUser}\`@'%' IDENTIFIED BY ?`,
    [dbPass]
  );
  await conn.query(
    `GRANT ALL PRIVILEGES ON \`${dbName}\`.* TO \`${dbUser}\`@'%'`
  );
  await conn.end();
}

async function dockerUp(slug, envPath) {
  await execa("docker", [
    "compose",
    "--env-file",
    envPath,
    "-f",
    COMPOSE_FILE,
    "-p",
    slug,
    "up",
    "-d",
  ]);
}

async function dockerDown(slug, volumes = false) {
  const args = ["compose", "-p", slug, "down"];
  if (volumes) args.push("-v");
  await execa("docker", args);
}

async function dockerPs(slug) {
  const { stdout } = await execa("docker", [
    "ps",
    "--filter",
    `name=${slug}`,
    "--format",
    "{{.Names}}|{{.Image}}|{{.Status}}",
  ]);
  return stdout.split("\n").filter(Boolean);
}

function bearerAuth(req, res, next) {
  if (!PROVISION_TOKEN)
    return res.status(500).json({ error: "Missing PROVISION_TOKEN" });
  const auth = req.headers.authorization || "";
  if (auth !== `Bearer ${PROVISION_TOKEN}`)
    return res.status(401).json({ error: "unauthorized" });
  next();
}

// === Helpers Botpress: detectar UID/GID de la imagen y preparar volumen ===
async function getBotpressUidGid({ imageRef, imageRepo, imageTag }) {
  const image =
    imageRef && imageRef.trim()
      ? imageRef.trim()
      : `${(imageRepo || "botpress/server").trim()}:${(imageTag || "v12_31_5").trim()}`;

  try {
    // Ejecuta id -u ; id -g dentro del contenedor efímero
    const { stdout } = await execa("docker", ["run", "--rm", image, "sh", "-lc", "id -u; id -g"]);
    const [uRaw, gRaw] = stdout.trim().split(/\r?\n/);
    const uid = String(parseInt(uRaw, 10) || 1000);
    const gid = String(parseInt(gRaw, 10) || 1000);
    return { uid, gid, imageUsed: image };
  } catch (err) {
    // Fallback seguro
    return { uid: "1000", gid: "1000", imageUsed: image };
  }
}

async function ensureDir(p) {
  await fs.mkdir(p, { recursive: true });
}

async function ensureBotpressDataDirWithPerms(baseDir, slug, uid, gid) {
  const dir = path.join(baseDir, slug);
  await ensureDir(dir);
  await execa("chown", ["-R", `${uid}:${gid}`, dir]);
  await execa("chmod", ["-R", "u+rwX,g+rwX", dir]);
  return dir;
}

// --- endpoints ---
// Crear/Desplegar tenant (con tags opcionales)
app.post("/tenants", bearerAuth, async (req, res) => {
  try {
    const raw = (req.body.subdomain || "").toString();
    const wanted = slugify(raw, { lower: true, strict: true }).slice(0, 30);
    if (!okSlug(wanted))
      throw new Error("Subdominio inválido. Use [a-z0-9-], 3-30 chars.");

    // tags/repos opcionales desde body o DEFAULTs del proceso
    const reqApiTag = (req.body.apiTag || "").toString().trim();
    const reqFrontTag = (req.body.frontTag || "").toString().trim();
    const reqApiRepo = (req.body.apiRepo || "").toString().trim();
    const reqWebRepo = (req.body.webRepo || "").toString().trim();

    const reqBpTag = (req.body.bpTag || "").toString().trim();
    const reqBpRepo = (req.body.bpRepo || "").toString().trim();

    const API_TAG = reqApiTag || DEFAULT_API_TAG;
    const FRONT_TAG = reqFrontTag || DEFAULT_FRONT_TAG;
    const API_IMAGE_REPO = reqApiRepo || DEFAULT_API_IMAGE_REPO;
    const WEB_IMAGE_REPO = reqWebRepo || DEFAULT_WEB_IMAGE_REPO;

    const BP_TAG = reqBpTag || DEFAULT_BP_TAG;
    const BP_IMAGE_REPO = reqBpRepo || DEFAULT_BP_IMAGE_REPO;

    const SLUG = wanted;

    await withLock(SLUG, async () => {
      if (await tenantExists(SLUG)) throw new Error("Subdominio ya existe.");

      const DB_NAME = `tenant_${SLUG}`;
      const DB_USER = SLUG;
      const DB_PASS = crypto.randomBytes(12).toString("base64url");
      const JWT_SECRET = crypto.randomBytes(32).toString("hex");

      await ensureDb(DB_NAME, DB_USER, DB_PASS);

      const envPath = envPathFor(SLUG);
      const WEB_HOST = `${SLUG}.${BASE_DOMAIN}`;
      const API_HOST = `${SLUG}.${API_SUBDOMAIN}.${BASE_DOMAIN}`;
      const BP_PUBLIC = `${SLUG}.${BP_SUBDOMAIN}.${BASE_DOMAIN}`;

      // Detectar UID/GID reales de la imagen Botpress configurada para este tenant
      const { uid: DET_UID, gid: DET_GID } = await getBotpressUidGid({
        imageRef: BP_IMAGE_REF,        // si defines un digest global en el .env del provisioner
        imageRepo: BP_IMAGE_REPO,
        imageTag: BP_TAG
      });

       const lines = [
        // Identidad / paths
        `SLUG=${SLUG}`,
        `ENV_FILE=${envPath}`,

        // DB (para tu wa-api por tenant)
        `DB_HOST=${DB_HOST}`,
        `DB_USER=${DB_USER}`,
        `DB_PASS=${DB_PASS}`,
        `DB_NAME=${DB_NAME}`,

        // JWT/CORS
        `JWT_SECRET=${JWT_SECRET}`,
        `CORS_ORIGINS=https://${WEB_HOST},https://${API_HOST}`,

        // Imágenes (tu stack wa)
        `API_IMAGE_REPO=${API_IMAGE_REPO}`,
        `WEB_IMAGE_REPO=${WEB_IMAGE_REPO}`,
        `API_TAG=${API_TAG}`,
        `FRONT_TAG=${FRONT_TAG}`,

        // Hosts/URLs de tus apps
        `WEB_HOST=${WEB_HOST}`,
        `API_HOST=${API_HOST}`,
        `APP_URL=https://${WEB_HOST}`,
        `API_URL=https://${API_HOST}`,

        // ===== Botpress por tenant =====
        `BP_IMAGE_REPO=${BP_IMAGE_REPO}`,
        `BP_TAG=${BP_TAG}`,
        // Si tienes BP_IMAGE_REF global, propágalo al .env del tenant
        ...(BP_IMAGE_REF ? [`BP_IMAGE_REF=${BP_IMAGE_REF}`] : []),

        // Config Botpress HTTP interno
        `BP_CONFIG_HTTPSERVER_HOST=0.0.0.0`,
        `BP_CONFIG_HTTPSERVER_PORT=8000`,
        `EXTERNAL_URL=https://${SLUG}.${BP_SUBDOMAIN}.${BASE_DOMAIN}`,

        // UID/GID detectados para Botpress (usados por docker-compose con 'user:')
        `BOTPRESS_UID=${DET_UID}`,
        `BOTPRESS_GID=${DET_GID}`,

        // Variables para labels Traefik
        `BASE_DOMAIN=${BASE_DOMAIN}`,
        `API_SUBDOMAIN=${API_SUBDOMAIN}`,
        `BP_SUBDOMAIN=${BP_SUBDOMAIN}`,

        // IDs/tokens para que tu wa-api llame al Converse API
        `BOTPRESS_BOT_ID=hotel-menu`,
        `BOTPRESS_TOKEN=${crypto.randomBytes(24).toString("base64url")}`,
      ];

      const envContent = lines.join("\n") + "\n";
      await fs.writeFile(envPath, envContent, { mode: 0o600 });

      // Preparar volumen del tenant con los UID/GID detectados (evita EACCES)
      await ensureBotpressDataDirWithPerms(BP_DATA_BASE, SLUG, DET_UID, DET_GID);

      await dockerUp(SLUG, envPath);
    });

    return res.status(201).json({
      ok: true,
      slug: wanted,
      apiTag: API_TAG,
      frontTag: FRONT_TAG,
      bpTag: BP_TAG,
      web: `https://${wanted}.${BASE_DOMAIN}`,
      api: `https://${wanted}.${API_SUBDOMAIN}.${BASE_DOMAIN}`,
      bp: `https://${wanted}.${BP_SUBDOMAIN}.${BASE_DOMAIN}`,
    });
  } catch (e) {
    return res.status(400).json({ ok: false, error: e.message });
  }
});

// Suspender (detener contenedores, conservar datos)
app.post("/tenants/:slug/suspend", bearerAuth, async (req, res) => {
  const slug = req.params.slug;
  if (!okSlug(slug) || !(await tenantExists(slug)))
    return res.status(404).json({ error: "no encontrado" });
  await dockerDown(slug, false);
  res.json({ ok: true });
});

// Reanudar
app.post("/tenants/:slug/resume", bearerAuth, async (req, res) => {
  const slug = req.params.slug;
  if (!okSlug(slug) || !(await tenantExists(slug)))
    return res.status(404).json({ error: "no encontrado" });
  await dockerUp(slug, envPathFor(slug));
  res.json({ ok: true });
});

// Eliminar definitivo (baja + drop DB + borrar env)
app.delete("/tenants/:slug", bearerAuth, async (req, res) => {
  const slug = req.params.slug;

  if (!okSlug(slug)) {
    return res.status(400).json({ ok: false, error: "slug inválido" });
  }

  const existed = await tenantExists(slug);
  if (!existed) {
    return res.status(404).json({ ok: false, error: "no encontrado" });
  }

  const DB_NAME = `tenant_${slug}`;
  const envFile = envPathFor(slug);

  const result = {
    ok: true,
    slug,
    docker: { tried: false, success: false, error: null },
    db: { name: DB_NAME, dropped: false, error: null },
    user: { name: slug, dropped: false, error: null },
    envFile: { path: envFile, deleted: false, error: null },
  };

  // 1) docker compose down -v
  try {
    result.docker.tried = true;
    await dockerDown(slug, true);
    result.docker.success = true;
  } catch (err) {
    result.docker.error = err.message || String(err);
  }

  // 2) Drop DB + USER
  try {
    const conn = await mysql.createConnection({
      host: DB_HOST,
      user: "root",
      password: DB_ROOT_PASS,
    });

    await conn.query(`DROP DATABASE IF EXISTS \`${DB_NAME}\``);
    result.db.dropped = true;

    await conn.query(`DROP USER IF EXISTS \`${slug}\`@'%'`);
    result.user.dropped = true;

    await conn.query(`FLUSH PRIVILEGES`);
    await conn.end();
  } catch (err) {
    const msg = err.message || String(err);
    if (!result.db.dropped) result.db.error = msg;
    if (!result.user.dropped) result.user.error = msg;
  }

  // 3) Borrar .env
  try {
    await fs.unlink(envFile);
    result.envFile.deleted = true;
  } catch (err) {
    // Si falla porque no existe, lo ignoramos; cualquier otro error se reporta
    if (err && err.code !== "ENOENT") {
      result.envFile.error = err.message || String(err);
    }
  }

  return res.json(result);
});

// Estado
app.get("/tenants/:slug/status", bearerAuth, async (req, res) => {
  const slug = req.params.slug;
  if (!okSlug(slug) || !(await tenantExists(slug)))
    return res.status(404).json({ error: "no encontrado" });
  const ps = await dockerPs(slug);
  res.json({ ok: true, processes: ps });
});

// Listar simple
app.get("/tenants", bearerAuth, async (_req, res) => {
  const files = await fs.readdir(TENANTS_DIR);
  const list = files
    .filter((f) => f.endsWith(".env"))
    .map((f) => f.replace(".env", ""));
  res.json({ ok: true, tenants: list });
});

app.listen(PORT, HOST, () =>
  console.log(`Provisioner listening on ${HOST}:${PORT}`)
);
