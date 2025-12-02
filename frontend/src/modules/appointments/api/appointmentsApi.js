// src/modules/appointments/api/appointmentsApi.js

const BASE_URL = "/api";

async function http(method, url, body) {
  const opts = {
    method,
    headers: { "Content-Type": "application/json" },
  };
  if (body) opts.body = JSON.stringify(body);

  const res = await fetch(`${BASE_URL}${url}`, opts);
  const data = await res.json().catch(() => ({}));

  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Error ${res.status}`);
  }
  return data.data ?? data;
}

/* =============== Listado =============== */
export function getAppointments(params = {}) {
  const q = new URLSearchParams();
  if (params.from) q.append("from", params.from);
  if (params.to) q.append("to", params.to);
  if (params.status) q.append("status", params.status);
  if (params.resource_id) q.append("resource_id", params.resource_id);
  if (params.subject_contact_id)
    q.append("subject_contact_id", params.subject_contact_id);
  if (params.location_id) q.append("location_id", params.location_id);

  return http("GET", `/appointment?${q.toString()}`);
}

/* =============== Crear / Actualizar =============== */
export function createAppointment(payload) {
  return http("POST", "/appointment", payload);
}

export function updateAppointment(id, payload) {
  return http("PATCH", `/appointment/${id}`, payload);
}

export function getAppointment(id) {
  // reutilizamos fetchAppt del backend llamando PATCH/GET si tuvieras endpoint;
  // como no hay GET /appointment/:id, hacemos workaround con listado o creas el endpoint.
  // Ideal: implementar GET /appointment/:id en backend.
  // Por ahora asumimos que lo agregas en backend y aquí lo consumimos:
  return http("GET", `/appointment/${id}`);
}

/* =============== Recursos =============== */
export function addAppointmentResource(id, { resource_id, role }) {
  return http("POST", `/appointment/${id}/resources`, { resource_id, role });
}

export function removeAppointmentResource(id, rid) {
  return http("DELETE", `/appointment/${id}/resources/${rid}`);
}

/* =============== Pagos =============== */
export function addAppointmentPayment(id, payload) {
  return http("POST", `/appointment/${id}/payments`, payload);
}

/* =============== Disponibilidad =============== */
export function getAvailability({ resource_id, date }) {
  const q = new URLSearchParams({ resource_id, date });
  return http("GET", `/appointment/availability?${q.toString()}`);
}
