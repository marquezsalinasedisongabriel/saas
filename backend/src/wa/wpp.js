// src/wa/wpp.js
import {
  startWppSession,
  resetWppSession,
  sendWppMessage,
  getState,
  getSock
} from "./wppconnect-manager.js";

// Para mantener compatibilidad con tu backend
export async function startWhatsAppFor(id) {
  return await startWppSession(id);
}

export async function resetWhatsAppFor(id) {
  return await resetWppSession(id);
}

export async function sendWhatsAppMessage(id, phone, message) {
  return await sendWppMessage(id, phone, message);
}

export function getSockFor(id) {
  return getSock(id);
}

export function getStatesSnapshot() {
  return {};
}

export function getStateFor(id) {
  return getState(id);
}
