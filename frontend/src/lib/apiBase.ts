// src/lib/apiBase.js
export const API_BASE =
  window.__APP_CONFIG__?.API_BASE ||
  process.env.REACT_APP_API_BASE || // fallback de build
  '';
