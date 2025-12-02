import { FlowVersionRepo } from "../models/flow.repo.js";

/**
 * Abstracción de envío:
 * 1) Si ya tienes un servicio interno (recomendado), úsalo aquí.
 * 2) Si prefieres HTTP contra tu endpoint de envío, pon el fetch/axios.
 * 3) Como último recurso, puedes llamar a sock.sendMessage directamente.
 */
export async function sendOutbound({ accId, phone, payload, sendSvc, sock }) {
  if (sendSvc) return sendSvc.send(accId, phone, payload);
  if (sock) {
    const jid = `${phone}@s.whatsapp.net`;
    return sock.sendMessage(jid, payload);
  }
  throw new Error("No hay servicio de envío configurado");
}

// ───────────────────────────────────────────────────────────────
// HELPERS SEGUROS (NUEVO)
function get(obj, path, fallback = undefined) {
  try { return String(path).split(".").reduce((a, k) => (a == null ? a : a[k]), obj) ?? fallback; }
  catch { return fallback; }
}

function compileTextSafe(tpl = "", scope = {}) {
  if (!tpl || typeof tpl !== "string") return "";
  return tpl.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, p) => {
    const key = String(p || "").trim();
    const val = get(scope, key);
    return (val === undefined || val === null) ? "" : String(val);
  });
}

function coerceByType(value, type = "auto") {
  if (type === "text") return String(value ?? "");
  if (type === "number") return Number(value ?? 0);
  if (type === "bool") return String(value).toLowerCase() === "true";
  if (type === "list") {
    return String(value ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((x) => {
        if (/^(true|false)$/i.test(x)) return x.toLowerCase() === "true";
        const n = Number(x);
        return Number.isNaN(n) ? x : n;
      });
  }
  // auto
  const v = String(value ?? "");
  if (/^(true|false)$/i.test(v)) return v.toLowerCase() === "true";
  const n = Number(v);
  return Number.isNaN(n) ? v : n;
}

function evalConditionData(data = {}, context = {}) {
  // Front guarda: data.variable, data.operator, data.value, data.valueType
  const leftPath = data.variable || "";
  const op = data.operator || "==";
  const rightRaw = coerceByType(data.value ?? "", data.valueType || "auto");

  const left = get({ context, lead: context.lead || {}, contact: context.contact || {} }, leftPath, "");
  const l = left;
  const r = rightRaw;

  switch (op) {
    case "==": return l == r;
    case "!=": return l != r;
    case ">":  return Number(l) >  Number(r);
    case ">=": return Number(l) >= Number(r);
    case "<":  return Number(l) <  Number(r);
    case "<=": return Number(l) <= Number(r);
    case "contains":   return String(l || "").includes(String(r));
    case "startsWith": return String(l || "").startsWith(String(r));
    case "endsWith":   return String(l || "").endsWith(String(r));
    case "in":         return Array.isArray(r) ? r.includes(l) : String(r).split(",").map(s=>s.trim()).includes(String(l));
    default: return false;
  }
}
// Programación de reentrada (DEMO). Para producción usa una cola (Bull/Agenda).
async function scheduleDelayResume({ ms, accId, phone, session, db }) {
  // Opción simple: guarda un registro y que un worker lo procese.
  db.prepare(`
    INSERT INTO flow_delays (wa_account_id, phone, resume_node_id, run_at)
    VALUES (?,?,?, datetime('now', '+' || ? || ' milliseconds'))
  `).run(accId, phone, session.nodeId, Math.max(0, ms));

  // Si estás en dev, puedes además hacer un setTimeout local (no confiable en server restart)
  // setTimeout(async () => {
  //   // aquí podrías invocar un endpoint interno que llama a processInbound con un inbound "system_resume"
  // }, ms);
}

function compileText(tpl, ctx) {
  return tpl.replace(/\{\{([^}]+)\}\}/g, (_, expr) => {
    try {
      // soporte simple: {{vars.nombre}} o {{ctx.from}}
      return eval(expr);
    } catch {
      return "";
    }
  });
}

// ───────────────────────────────────────────────────────────────
// SESIÓN (tuyo, con tiny ajustes)
function ensureSession(db, { accId, phone, defaultFlowId }) {
  const row = db.prepare(`
    SELECT flow_id, version, node_id, vars_json, mode, last_incoming_id
    FROM flow_sessions WHERE wa_account_id=? AND phone=?
  `).get(accId, phone);

  if (row) {
    return {
      flowId: row.flow_id,
      version: row.version,
      nodeId: row.node_id,
      vars: JSON.parse(row.vars_json || "{}"),
      mode: row.mode,
      lastIncomingId: row.last_incoming_id,
    };
  }

  const lastVersion = FlowVersionRepo.getLastVersion(defaultFlowId);
  if (lastVersion < 0) return null;

  db.prepare(`
    INSERT INTO flow_sessions (wa_account_id, phone, flow_id, version, node_id, vars_json)
    VALUES (?,?,?,?,?,?)
  `).run(accId, phone, defaultFlowId, lastVersion, "start", "{}");

  return {
    flowId: defaultFlowId,
    version: lastVersion,
    nodeId: "start",
    vars: {},
    mode: "bot",
    lastIncomingId: null,
  };
}

function saveSession(db, { accId, phone, session }) {
  db.prepare(`
    UPDATE flow_sessions
       SET node_id=?, vars_json=?, mode=?, last_incoming_id=?, updated_at=datetime('now')
     WHERE wa_account_id=? AND phone=?
  `).run(
    session.nodeId,
    JSON.stringify(session.vars || {}),
    session.mode || "bot",
    session.lastIncomingId || null,
    accId,
    phone
  );
}

// ───────────────────────────────────────────────────────────────
// PROCESADOR PRINCIPAL (ACTUALIZADO)
export async function processInbound({
  db,            // better-sqlite3
  accId,
  phone,
  incoming,      // { waMessageId, type:'text'|'button'|'media'|'system_resume', text?, buttonId? }
  defaultFlowId = "flow_ventas",
  sendSvc,
  sock,
}) {
  // 0) Sesión
  let session = ensureSession(db, { accId, phone, defaultFlowId });
  if (!session) return { ok: false, error: "No hay versión publicada del flujo por defecto" };

  // 1) Idempotencia
  if (session.lastIncomingId && session.lastIncomingId === incoming.waMessageId) {
    return { ok: true, deduped: true };
  }

  // 2) Modo humano
  if (session.mode === "human" && incoming.type !== "system_resume") {
    session.lastIncomingId = incoming.waMessageId;
    saveSession(db, { accId, phone, session });
    return { ok: true, human: true };
  }

  // 3) Cargar flujo
  const flow = FlowVersionRepo.getVersion(session.flowId, session.version);
  if (!flow) return { ok: false, error: "Versión publicada no encontrada" };

  const nodes = flow.nodes || {};
  let node = nodes[session.nodeId];
  const ctx = {
    from: phone,
    accId,
    input: { text: (incoming.text || "").trim() },
    lead: session.vars.lead || {},       // puedes poblar desde DB si ya lo usas
    contact: session.vars.contact || {}, // idem
    vars: session.vars,                  // acceso general a vars
  };

  // 4) Si nodo actual espera input, manejar validación antes de loop
  if (node?.type === "Input" && incoming.type === "text") {
    const validate = node.payload?.validate;
    const text = incoming.text || "";
    const isOk =
      !validate ||
      (validate.mode === "regex"     && new RegExp(validate.value).test(text)) ||
      (validate.mode === "contains"  && text.includes(validate.value)) ||
      (validate.mode === "minLength" && String(text).length >= Number(validate.value || 0));

    if (!isOk) {
      const ask = node.payload?.ask || "Entrada inválida. Intenta nuevamente.";
      await sendOutbound({ accId, phone, payload: { text: ask }, sendSvc, sock });
      session.lastIncomingId = incoming.waMessageId;
      saveSession(db, { accId, phone, session });
      return { ok: true, asked: true };
    }
    if (node.saveAs) session.vars[node.saveAs] = text;
    session.nodeId = node.next || "end";
    node = nodes[session.nodeId];
  }

  // 5) Ejecutar nodos
  let keepRunning = true;
  while (keepRunning && node) {
    switch (node.type) {
      // ── Core
      case "Start": {
        session.nodeId = node.next || "end";
        node = nodes[session.nodeId];
        break;
      }

      case "End": {
        keepRunning = false;
        break;
      }

      case "Message": {
        const raw = node.payload?.text || "…";
        const text = compileTextSafe(raw, { context: ctx, lead: ctx.lead, contact: ctx.contact, vars: session.vars });
        await sendOutbound({ accId, phone, payload: { text }, sendSvc, sock });
        session.nodeId = node.next || "end";
        node = nodes[session.nodeId];
        break;
      }

      case "Buttons": {
        // Si el inbound fue botón → enrutar
        if (incoming.type === "button" && incoming.buttonId) {
          const nextId = node.routes?.[incoming.buttonId] || node.next || "end";
          session.nodeId = nextId;
          node = nodes[session.nodeId];
        } else {
          const buttons = (node.payload?.buttons || []).map((b) => ({
            buttonId: b.id,
            buttonText: { displayText: b.title },
            type: 1,
          }));
          const raw = node.payload?.text || "Elige una opción:";
          const text = compileTextSafe(raw, { context: ctx, lead: ctx.lead, contact: ctx.contact, vars: session.vars });
          await sendOutbound({ accId, phone, payload: { text, buttons, headerType: 1 }, sendSvc, sock });
          keepRunning = false; // esperar respuesta
        }
        break;
      }

      case "Input": {
        const raw = node.payload?.ask || "Escribe tu respuesta:";
        const text = compileTextSafe(raw, { context: ctx, lead: ctx.lead, contact: ctx.contact, vars: session.vars });
        await sendOutbound({ accId, phone, payload: { text }, sendSvc, sock });
        keepRunning = false;
        break;
      }

      // ── NUEVOS
      case "Menu": {
        const { title = "¿En qué puedo ayudarte?", options = [], sendAs = "text" } = node.payload || {};
        if (incoming.type === "text") {
          const t = (incoming.text || "").trim().toLowerCase();
          // mapear número, label o value
          let nextId = null;
          const idx = Number(t) - 1;
          if (!Number.isNaN(idx) && options[idx]) nextId = options[idx].next || options[idx].value || null;
          if (!nextId) {
            const hit = options.find((o) =>
              (o.value && String(o.value).toLowerCase() === t) ||
              (o.label && String(o.label).toLowerCase() === t) ||
              (o.synonyms && String(o.synonyms).toLowerCase().split("|").includes(t))
            );
            nextId = hit?.next || hit?.value || null;
          }
          if (nextId) {
            session.nodeId = nextId;
            node = nodes[session.nodeId];
            break;
          }
        }

        if (sendAs === "whatsappButtons") {
          const buttons = options.slice(0, 3).map((o, i) => ({
            buttonId: o.value || o.next || String(i + 1),
            buttonText: { displayText: o.label?.slice(0, 20) || `Opción ${i + 1}` },
            type: 1,
          }));
          await sendOutbound({
            accId, phone,
            payload: { text: title, buttons, headerType: 1 },
            sendSvc, sock
          });
        } else {
          const list = options.map((o, i) => `${i + 1}. ${o.label}`).join("\n");
          await sendOutbound({ accId, phone, payload: { text: `${title}\n${list}` }, sendSvc, sock });
        }
        keepRunning = false; // espera respuesta
        break;
      }

      case "KeywordRouter": {
        const data = node.payload || {};
        const source = data.source || "context.input.text";
        const caseSensitive = !!data.caseSensitive;
        const fallback = data.fallback || node.next || "end";

        const src = get({ context: ctx }, source) || "";
        const txt = caseSensitive ? String(src) : String(src).toLowerCase();

        let nextId = null;
        for (const r of data.routes || []) {
          const patt = caseSensitive ? String(r.pattern) : String(r.pattern).toLowerCase();
          switch (r.matchType) {
            case "equals":      if (txt === patt) nextId = r.nextNodeId; break;
            case "startsWith":  if (txt.startsWith(patt)) nextId = r.nextNodeId; break;
            case "endsWith":    if (txt.endsWith(patt)) nextId = r.nextNodeId; break;
            case "regex":       if ((new RegExp(r.pattern, caseSensitive ? "" : "i")).test(src)) nextId = r.nextNodeId; break;
            default:            if (txt.includes(patt)) nextId = r.nextNodeId; break;
          }
          if (nextId) break;
        }
        session.nodeId = nextId || fallback;
        node = nodes[session.nodeId];
        break;
      }

      case "Condition": {
        const ok = evalConditionData(node.payload || {}, ctx);
        const nextId = ok ? (node.trueNext || node.nextTrue || node.next) : (node.falseNext || node.nextFalse || node.next);
        session.nodeId = nextId || "end";
        node = nodes[session.nodeId];
        break;
      }

      case "APICall":
      case "ExternalProcessor": {
        const { endpoint, url, method = "POST", payload } = node.payload || {};
        const target = endpoint || url;
        if (target) {
          const bodyRaw = typeof payload === "string" ? payload : JSON.stringify(payload || { context: ctx });
          const body = compileTextSafe(bodyRaw, { context: ctx, vars: session.vars, lead: ctx.lead, contact: ctx.contact });
          try {
            // usa fetch nativo de Node18+ o node-fetch
            const res = await fetch(target, {
              method,
              headers: { "Content-Type": "application/json" },
              body,
            });
            // opcional: guardar respuesta en vars
            const text = await res.text().catch(() => "");
            session.vars.lastExternal = { status: res.status, body: text?.slice(0, 5000) };
          } catch (e) {
            session.vars.lastExternal = { error: String(e?.message || e) };
          }
        }
        session.nodeId = node.next || "end";
        node = nodes[session.nodeId];
        break;
      }

      case "Delay":
      case "Wait":
      case "DelayWait": {
        const { mode = "seconds", amount = 10, until = "", jitter = 0 } = node.payload || {};
        let ms;
        if (mode === "until") {
          const target = new Date(until).getTime();
          ms = Math.max(0, target - Date.now());
        } else {
          const factor = mode === "seconds" ? 1000 : mode === "minutes" ? 60000 : 3600000;
          ms = Math.max(0, Number(amount) * factor);
        }
        if (jitter > 0) {
          const delta = ms * (jitter / 100);
          const sign = Math.random() < 0.5 ? -1 : 1;
          ms += sign * Math.random() * delta;
        }

        // Guardamos nodo a reanudar
        session.nodeId = node.next || "end";
        saveSession(db, { accId, phone, session });
        await scheduleDelayResume({ ms, accId, phone, session, db });

        keepRunning = false; // corta aquí; reanudarás con inbound "system_resume"
        break;
      }

      case "AssignLead": {
        // Solo guardamos en vars; la UI ya validó contra /users
        const { assignee, assignee_name, assignee_email, assignee_role, message } = node.payload || {};
        session.vars.assignee = { id: assignee, name: assignee_name, email: assignee_email, role: assignee_role, note: message || "" };
        session.nodeId = node.next || "end";
        node = nodes[session.nodeId];
        break;
      }

      default: {
        await sendOutbound({ accId, phone, payload: { text: `Nodo ${node.type} no implementado aún.` }, sendSvc, sock });
        session.nodeId = node.next || "end";
        node = nodes[session.nodeId];
      }
    }
  }

  // 6) Persistir e idempotencia
  session.lastIncomingId = incoming.waMessageId;
  saveSession(db, { accId, phone, session });

  return { ok: true };
}