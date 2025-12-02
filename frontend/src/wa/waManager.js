// src/wa/waManager.js
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { makeWASocket, useMultiFileAuthState } from "@whiskeysockets/baileys";

// --- resolver __dirname ---
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Carpeta raíz donde se guardan las credenciales por sesión
const authDir = path.join(process.cwd(), "auth_info_baileys");
if (!fs.existsSync(authDir)) fs.mkdirSync(authDir, { recursive: true });

// Memoria de sesiones: id -> { sock, status, label, lastQR }
const sessions = new Map();

// Helpers de respuesta “estándar”
function statusConnected() {
  return "CONNECTED";
}
function statusQR() {
  return "QR_READY";
}
function statusDisconnected() {
  return "DISCONNECTED";
}

// Vincula eventos de una sesión
function bindEvents(id, sock, saveCreds) {
  sock.ev.on("creds.update", saveCreds);

  // Estado de conexión y QR
  sock.ev.on("connection.update", async (update) => {
    const s = sessions.get(id);
    if (!s) return;

    const { connection, qr, lastDisconnect } = update;
    if (qr) {
      // Guardamos el QR (texto); el front puede renderizarlo como QR
      s.lastQR = qr;
      s.status = statusQR();
      sessions.set(id, s);
    }

    if (connection === "open") {
      s.status = statusConnected();
      s.lastQR = null;
      s.device = sock?.user || null; // info del número
      sessions.set(id, s);
    }

    if (connection === "close") {
      // Intento simple de reconexión
      s.status = statusDisconnected();
      sessions.set(id, s);
      // puedes decidir si recrear la sesión aquí
    }
  });

  // Recibir mensajes
  sock.ev.on("messages.upsert", async (m) => {
    // Aquí puedes enrutar al backend/DB. Incluye el sessionId “id”
    // console.log("Mensaje entrante@"+id, m?.messages?.[0]?.key?.remoteJid);
  });
}

// Crea una sesión y devuelve su id
export async function createSession(label = "") {
  const id = crypto.randomUUID();
  const sessionPath = path.join(authDir, id);
  const { state, saveCreds } = await useMultiFileAuthState(sessionPath);

  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: false, // no imprimir en terminal
    browser: ["WebApp", "Chrome", "1.0"],
    syncFullHistory: false,
  });

  sessions.set(id, {
    sock,
    status: statusQR(), // hasta que se conecte
    label,
    lastQR: null,
    device: null,
    created_at: new Date().toISOString(),
  });

  bindEvents(id, sock, saveCreds);
  return id;
}

// Devuelve el QR (texto) si está disponible
export function getQR(sessionId) {
  const s = sessions.get(sessionId);
  if (!s) throw new Error("Sesión no encontrada");
  return { qr: s.lastQR, status: s.status };
}

// Envía un texto desde una sesión
export async function sendText(sessionId, to, text) {
  const s = sessions.get(sessionId);
  if (!s || !s.sock) throw new Error("Sesión no encontrada o no inicializada");
  if (!to || !text) throw new Error("‘to’ y ‘text’ son requeridos");
  // Formato de JID: si solo número, añade @s.whatsapp.net
  const jid = to.includes("@") ? to : `${to}@s.whatsapp.net`;
  await s.sock.sendMessage(jid, { text });
  return true;
}

// Cierra y borra una sesión
export async function deleteSession(sessionId) {
  const s = sessions.get(sessionId);
  if (!s) return false;
  try {
    await s.sock?.logout?.();
  } catch (_) {}
  sessions.delete(sessionId);
  // Opcional: borra credenciales del disco
  const sessionPath = path.join(authDir, sessionId);
  if (fs.existsSync(sessionPath)) fs.rmSync(sessionPath, { recursive: true, force: true });
  return true;
}

// Lista sesiones resumidas
export function listSessions() {
  return Array.from(sessions.entries()).map(([id, s]) => ({
    id,
    label: s.label,
    status: s.status,
    device: s.device,
    created_at: s.created_at,
    hasQR: Boolean(s.lastQR),
  }));
}
