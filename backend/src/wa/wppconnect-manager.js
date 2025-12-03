//wppconnect-manager.js
import { create, Whatsapp } from '@wppconnect-team/wppconnect';
import { Server } from 'socket.io';
import fs from 'fs';
import path from 'path';

const SESSIONS_DIR = path.resolve('sessions');
if (!fs.existsSync(SESSIONS_DIR)) fs.mkdirSync(SESSIONS_DIR);

const sessions = new Map();      // id → client
const sessionState = new Map();  // id → info.estado
let io = null;

// Inicializar Socket.IO
export function initSocket(server) {
  io = new Server(server, {
    cors: { origin: '*' }
  });

  console.log("[SOCKET.IO] Ready");
}

export async function startWppSession(id) {
  const key = String(id);

  if (sessions.has(key)) {
    console.log(`[WPP] Session ${key} ya está corriendo`);
    return sessions.get(key);
  }

  const sessionFolder = path.join(SESSIONS_DIR, key);

  console.log(`[WPP] Creando sesión ${key}`);

  const client = await create({
    session: key,
    headless: true,
    deviceName: "WhatsPlatinum",
    browserArgs: ['--no-sandbox'],

    // 🚀 FIX COMPLETO DEL QR
    catchQR: (qrCode, asciiQR, attempts, urlCode) => {
      console.log("[WPP QR ASCII]\n", asciiQR);
      console.log("[WPP QR BASE64]", qrCode.substring(0, 50) + "...");

      // Guardamos SOLO el QR de la imagen base64
      saveState(key, { state: "qr", qr: qrCode });

      // Mandamos al frontend por socket
      emitTo(key, "qr", qrCode);
    },

    statusFind: (status) => {
      console.log(`[WPP STATUS] ${key}`, status);
      emitTo(key, "status", status);
      saveState(key, { state: status });
    },

    autoClose: false,
    puppeteerOptions: {
      userDataDir: sessionFolder,
    },
  });

  sessions.set(key, client);
  saveState(key, { state: "connected", qr: null });

  console.log(`[WPP] Sesión ${key} lista`);

  // Emitir evento a clientes
  emitTo(key, "ready", { id });

  // Listener mensajes entrantes
  client.onMessage(async (msg) => {
    console.log("[WPP MESSAGE]", key, msg.from, msg.body);
    emitTo(key, "message", msg);
  });

  return client;
}

export function getState(id) {
  const key = String(id);
  return sessionState.get(key) || { state: "unknown", qr: null };
}

export function getSock(id) {
  const key = String(id);
  return sessions.get(key) || null;
}

function emitTo(id, event, payload) {
  if (!io) return;
  const ns = `/wa/${id}`;
  io.of(ns).emit(event, payload);
}

function saveState(id, patch) {
  const prev = sessionState.get(id) || {};
  const next = { ...prev, ...patch };
  sessionState.set(id, next);
}

export async function resetWppSession(id) {
  const key = String(id);

  const client = sessions.get(key);
  if (client) {
    try { await client.close(); } catch {}
  }

  sessions.delete(key);

  const folder = path.join(SESSIONS_DIR, key);
  try { fs.rmSync(folder, { recursive: true, force: true }); } catch {}

  saveState(key, {
    state: "reset",
    qr: null
  });

  emitTo(key, "status", "reset");

  // Reconectar automático
  setTimeout(() => startWppSession(key), 2000);
}

export async function sendWppMessage(id, phone, text) {
  const client = sessions.get(String(id));
  if (!client) throw new Error("No existe la sesión");

  return client.sendText(`${phone}@c.us`, text);
}
