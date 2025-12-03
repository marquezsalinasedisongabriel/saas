import React, { useEffect, useMemo, useRef, useState } from "react";
import { QRCodeCanvas as QRCode } from "qrcode.react";
import * as XLSX from "xlsx";
import api from "../auth/api";
import TemplateEditor from "../components/TemplateEditor";
import { useAuth } from "../auth/AuthContext";

// ──────────────────────────────────────────────────────────────
// Helpers UI para reducir parpadeo / renders innecesarios
// ──────────────────────────────────────────────────────────────
function setIfChanged(setter, next, prevRef) {
  const prev = prevRef.current;
  const same = JSON.stringify(prev) === JSON.stringify(next);
  if (!same) {
    prevRef.current = next;
    setter(next);
  }
}

function usePageVisible() {
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    const onVis = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  return visible;
}

// Derivar progreso desde las filas (misma fuente que la grilla)
function deriveProgressFromRows(rows = []) {
  const total = rows.length;
  let sent = 0, pending = 0, error = 0;
  for (const r of rows) {
    if (r?.status === "sent") sent++;
    else if (r?.status === "error") error++;
    else if (r?.status === "pending") pending++;
  }
  return { total, sent, pending, error, inProgress: pending > 0 };
}

export default function Dashboard() {
  const { user } = useAuth();
  const isVisible = usePageVisible();

  // --- cuentas / selección
  const [accounts, setAccounts] = useState([]);     // [{id,label,phone,provider,status}]
  const [selectedId, setSelectedId] = useState(""); // id de la cuenta en uso

  // --- estado de conexión/qr de la cuenta seleccionada
  const [connected, setConnected] = useState(false);
  const [qr, setQr] = useState("");

  // --- envío / datos
  const [columns, setColumns] = useState([]);
  const [excelRows, setExcelRows] = useState([]);
  const [serverRows, setServerRows] = useState([]);
  const [template, setTemplate] = useState("Hola {nombre}, tu código es {codigo}");
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState({ total: 0, sent: 0, pending: 0, error: 0, inProgress: false });
  const [progressScope, setProgressScope] = useState("—"); // lote | cuenta | derivado

  const [perMessageDelaySec, setPerMessageDelaySec] = useState(60);
  const [batchSize, setBatchSize] = useState(20);
  const [batchPauseMin, setBatchPauseMin] = useState(10);

  const [templates, setTemplates] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");

  const [analytics, setAnalytics] = useState({ total: 0, sent: 0, delivered: 0, read: 0, errors: 0, delivery_rate: 0, read_rate: 0 });
  const [series, setSeries] = useState([]);

  // ── Historial / trazabilidad (por día/usuario)
  const [history, setHistory] = useState([]);
  const [historyDay, setHistoryDay] = useState("");
  const [historyUser, setHistoryUser] = useState("");
  const [historyRows, setHistoryRows] = useState([]);

  // ── NUEVO: lotes
  const [batches, setBatches] = useState([]);
  const [batchesMine, setBatchesMine] = useState(false); // ver solo mis lotes

  // ── NUEVO: batch actual (por usuario+canal) persistido en localStorage
  const STORAGE_KEY = (uid, acc) => `wa-batch:${uid || 'anon'}:${acc || 'na'}`;
  const [currentBatchId, setCurrentBatchId] = useState("");
  const [currentBatchMeta, setCurrentBatchMeta] = useState(null); // {status, created_at, created_by, started_by, ...}

  // Evitar 404s repetidos: cacheamos qué endpoints existen por cuenta
  const [capsMap, setCapsMap] = useState({}); // { [id]: { progress, rows, aSum, aSeries } }
  const pathCacheRef = useRef({
    status: {},  // { [id]: "/wa/accounts/:id/status" | "/status" }
    qr: {},      // { [id]: "/wa/:id/get-qr" | "/get-qr" | "/wa/accounts/:id/status" }
    progress: {},
    rows: {},
    aSum: {},
    aSeries: {},
  });

  const pollRef = useRef({ timer: null });
  const firstTickDoneRef = useRef(false);

  // refs para anti-flicker
  const prevProgressRef = useRef(null);
  const prevServerRowsRef = useRef(null);
  const prevStatusRef = useRef(null);
  const prevBatchesRef = useRef(null);

  // --- helpers de endpoints
  const ep = useMemo(() => {
    const noCache = { headers: { "Cache-Control": "no-cache", "Pragma": "no-cache" } };
    const bust = () => `?_=${Date.now()}`;
    const ok = (r) => r && typeof r.status === "number" && r.status >= 200 && r.status < 300;
    const normConn = (d) => (d?.connected === true) || (d?.isConnected === true);
    const normQR = (d) => d?.qr ?? d?.qrcode ?? d?.qrCode ?? d?.currentQR ?? d?.pairing?.qr ?? "";

    const tryGet = async (path) => { try { return await api.get(`${path}${bust()}`, noCache); } catch { return null; } };

    // Detecta y cachea el mejor path para STATUS por cuenta
    const getStatus = async (id) => {
      const cache = pathCacheRef.current.status[id];
      if (cache) {
        const res = await tryGet(cache);
        if (ok(res)) return res.data;
      }
      const candidates = [`/wa/accounts/${id}/status`, `/wa/${id}/status`, `/status`];
      for (const p of candidates) {
        const res = await tryGet(p);
        if (ok(res)) { pathCacheRef.current.status[id] = p; return res.data; }
      }
      return null;
    };

    // Detecta y cachea el mejor path para QR por cuenta
    const getQR = async (id) => {
      const cache = pathCacheRef.current.qr[id];
      if (cache) {
        const res = await tryGet(cache);
        if (ok(res)) {
          const d = res.data;
          return typeof d === "string" ? d : (normQR(d) || "");
        }
      }
      const candidates = [
        `/wa/accounts/${id}/status`,
        `/wa/${id}/get-qr`,
        `/get-qr`,
        `/status`,
      ];
      for (const p of candidates) {
        const res = await tryGet(p);
        if (ok(res)) {
          pathCacheRef.current.qr[id] = p;
          const d = res.data;
          return typeof d === "string" ? d : (normQR(d) || "");
        }
      }
      return "";
    };

    // Descubre capacidades (solo 1 vez por cuenta)
    const probeCaps = async (id) => {
      const current = capsMap[id] || {};
      if (["progress", "rows", "aSum", "aSeries"].every(k => k in current)) return current;

      const check = async (paths) => {
        for (const p of paths) {
          const res = await tryGet(p);
          if (ok(res)) return p;
        }
        return null;
      };

      const pProg = await check([`/wa/accounts/${id}/send/progress`, `/send/progress`]);
      const pRows = await check([`/wa/accounts/${id}/rows`, `/rows`]);
      const pASum = await check([`/wa/accounts/${id}/analytics/summary`, `/analytics/summary`]);
      const pASer = await check([`/wa/accounts/${id}/analytics/timeseries`, `/analytics/timeseries`]);

      if (pProg) pathCacheRef.current.progress[id] = pProg;
      if (pRows) pathCacheRef.current.rows[id] = pRows;
      if (pASum) pathCacheRef.current.aSum[id] = pASum;
      if (pASer) pathCacheRef.current.aSeries[id] = pASer;

      const caps = { progress: !!pProg, rows: !!pRows, aSum: !!pASum, aSeries: !!pASer };
      setCapsMap((m) => ({ ...m, [id]: caps }));
      return caps;
    };

    // wrappers que usan path cacheado
    const getProgress = async (id) => {
      const path = pathCacheRef.current.progress[id];
      if (!path) return null;
      const res = await tryGet(path);
      return ok(res) ? res.data : null;
    };
    const getRows = async (id) => {
      const path = pathCacheRef.current.rows[id];
      if (!path) return [];
      const res = await tryGet(path);
      return ok(res) ? (res.data?.rows || []) : [];
    };
    const getASum = async (id) => {
      const path = pathCacheRef.current.aSum[id];
      if (!path) return null;
      const res = await tryGet(path);
      return ok(res) ? res.data : null;
    };
    const getASer = async (id) => {
      const path = pathCacheRef.current.aSeries[id];
      if (!path) return [];
      const res = await tryGet(path);
      return ok(res) ? (res.data?.rows || []) : [];
    };

    // ── Historial / trazabilidad
    const historySummary = async (id, days = 30) => {
      const res = await tryGet(`/wa/accounts/${id}/history?days=${days}`);
      return res?.data?.rows || [];
    };
    const historyDetail = async (id, { day, sent_by }) => {
      const q = new URLSearchParams({ day });
      if (sent_by) q.set("sent_by", sent_by);
      const res = await tryGet(`/wa/accounts/${id}/history/detail?${q.toString()}`);
      return res?.data?.rows || [];
    };

    // ── API de Batches
    const createBatch = async (id, { template, params }) => {
      const r = await api.post(`/wa/accounts/${id}/batches`, { template, params });
      return r?.data?.batchId;
    };
    const importRowsToBatch = async (id, batchId, payload) => {
      const r = await api.post(`/wa/accounts/${id}/batches/${batchId}/import-rows`, payload);
      return r?.data;
    };
    const batchProgress = async (id, batchId) => {
      const r = await api.get(`/wa/accounts/${id}/batches/${batchId}/progress${bust()}`, noCache);
      return r?.data;
    };
    const batchStart = async (id, batchId, body) => {
      const r = await api.post(`/wa/accounts/${id}/batches/${batchId}/send/start`, body);
      return r?.data;
    };
    const batchStop = async (id, batchId, { abandon = false } = {}) => {
      const r = await api.post(`/wa/accounts/${id}/batches/${batchId}/send/stop?abandon=${abandon}`);
      return r?.data;
    };
    const listBatches = async (id, { mine = false } = {}) => {
      const qs = mine ? "?mine=1" : "";
      const r = await api.get(`/wa/accounts/${id}/batches${qs}${bust()}`, noCache);
      return r?.data?.rows || [];
    };

    return {
      // cuentas / estado
      listAccounts: async () => {
        const r = await tryGet(`/wa/accounts`);
        return r?.data?.rows || [];
      },
      status: async (id) => {
        const d = await getStatus(id);
        return d ? { connected: normConn(d), qr: normQR(d) || "", raw: d } : { connected: false, qr: "" };
      },
      qr: async (id) => getQR(id),
      connect: async (id) => {
        try { await api.post(`/wa/accounts/${id}/connect`); }
        catch { await api.post(`/connect`).catch(() => { }); }
      },

      // legacy (por cuenta)
      importRows: async (id, payload) => {
        try { return (await api.post(`/wa/accounts/${id}/import-rows`, payload)).data; }
        catch { return (await api.post(`/import-rows`, payload)).data; }
      },
      clearRows: async (id) => {
        try { await api.post(`/wa/accounts/${id}/clear-rows`); }
        catch { await api.post(`/clear-rows`); }
      },
      sendStart: async (id, body) => {
        try { await api.post(`/wa/accounts/${id}/send/start`, { ...body, accountId: id }); }
        catch { await api.post(`/send/start`, { ...body, accountId: id }); }
      },
      sendStop: async (id) => {
        try { await api.post(`/wa/accounts/${id}/send/stop`); }
        catch { await api.post(`/send/stop`); }
      },
      progress: getProgress,
      rows: getRows,
      analyticsSummary: getASum,
      analyticsSeries: getASer,
      historySummary,
      historyDetail,
      probeCaps,
      loadTemplates: async () => {
        const r = await tryGet(`/templates`);
        return r?.data?.templates || [];
      },

      // batches
      createBatch,
      importRowsToBatch,
      batchProgress,
      batchStart,
      batchStop,
      listBatches,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capsMap]);

  // Cargar cuentas al montar
  useEffect(() => {
    (async () => {
      const rows = await ep.listAccounts();
      setAccounts(rows);
      if (rows.length) setSelectedId(String(rows[0].id));
    })();
  }, [ep]);

  // Plantillas (llamamos una vez; si 404, queda vacío y no molesta)
  useEffect(() => {
    (async () => setTemplates(await ep.loadTemplates()))();
  }, [ep]);

  // Restaurar batch guardado cuando cambia el canal
  useEffect(() => {
    if (!selectedId) return;
    const saved = localStorage.getItem(STORAGE_KEY(user?.id, selectedId)) || "";
    setCurrentBatchId(saved);
    setCurrentBatchMeta(null);
  }, [selectedId, user?.id]);

  // Poll por cuenta seleccionada (evitar 404s tras detectar capacidades) + anti-parpadeo
  useEffect(() => {
    if (!selectedId) return;
    if (!isVisible) return; // pausa si la pestaña está oculta
    if (pollRef.current.timer) clearInterval(pollRef.current.timer);
    firstTickDoneRef.current = false;

    const TICK_MS = 2800; // un poco más largo para evitar reflows

    const tick = async () => {
      // Estado/QR
      try {
        const s = await ep.status(selectedId);
        setIfChanged(setConnected, !!s.connected, prevStatusRef);
        if (!s.connected) {
          const newQr = s.qr || "";
          setQr((old) => (old === newQr ? old : newQr));
        }
      } catch { }

      // Descubre capacidades (una sola vez)
      const caps = await ep.probeCaps(selectedId);

      // 0) Lotes (refrescamos siempre)
      try {
        const list = await ep.listBatches(selectedId, { mine: batchesMine });
        setIfChanged(setBatches, list, prevBatchesRef);
      } catch { }

      // 1) Traemos filas primero (para poder reconciliar el progreso)
      let rowsForScope = [];
      if (caps.rows) {
        const r = await ep.rows(selectedId);
        rowsForScope = Array.isArray(r) ? r : [];
        setIfChanged(setServerRows, rowsForScope, prevServerRowsRef);
      }

      // 2) Ahora resolvemos el PROGRESO según el scope real
      let p = { total: 0, sent: 0, pending: 0, error: 0, inProgress: false };
      let scope = "derivado";

      if (currentBatchId) {
        // Preferimos progreso de LOTE si existe
        try {
          const bp = await ep.batchProgress(selectedId, currentBatchId);
          if (bp) {
            p = {
              total: bp.total || 0,
              sent: bp.sent || 0,
              pending: bp.pending || 0,
              error: bp.error || 0,
              inProgress: !!bp.inProgress || (bp?.batch?.status === "running"),
            };
            setCurrentBatchMeta(bp?.batch || null);
            scope = "lote";
          }
        } catch {
          // Si falla, derivamos del listado (misma fuente visual)
          p = deriveProgressFromRows(rowsForScope);
          scope = "derivado";
        }
      } else if (caps.progress) {
        // Progreso por CUENTA (pero si no cuadra con filas, lo derivamos)
        const srv = await ep.progress(selectedId);
        if (srv && typeof srv === "object") {
          p = {
            total: srv.total || 0,
            sent: srv.sent || 0,
            pending: srv.pending || 0,
            error: srv.error || 0,
            inProgress: !!srv.inProgress,
          };
          scope = "cuenta";
        } else {
          p = deriveProgressFromRows(rowsForScope);
          scope = "derivado";
        }
      } else {
        // Sin endpoint de progreso -> derivado de filas
        p = deriveProgressFromRows(rowsForScope);
        scope = "derivado";
      }

      // 3) Reconciliación final: si NO es progreso de lote y las filas están vacías,
      // forzamos 0s para no mostrar números "mágicos" con la grilla vacía.
      if (scope !== "lote" && rowsForScope.length === 0) {
        p = { total: 0, sent: 0, pending: 0, error: 0, inProgress: false };
        scope = "derivado";
      }

      setIfChanged(setProgress, p, prevProgressRef);
      setProgressScope(scope);

      // 4) Si terminó y no hay pendientes -> limpiar grilla e historial (coherente)
      if (!p.inProgress && p.pending === 0) {
        setServerRows([]);
        const h = await ep.historySummary(selectedId, 30);
        setHistory(h);

        // y si el lote actual terminó, limpiamos su persistencia
        if (currentBatchId) {
          localStorage.removeItem(STORAGE_KEY(user?.id, selectedId));
          setCurrentBatchId("");
          setCurrentBatchMeta(null);
        }
      }

      // Historial sólo la primera vez con el canal
      if (!firstTickDoneRef.current) {
        const h = await ep.historySummary(selectedId, 30);
        setHistory(h);
        firstTickDoneRef.current = true;
      }
    };

    tick(); // primera vez
    pollRef.current.timer = setInterval(tick, TICK_MS);
    return () => {
      if (pollRef.current.timer) clearInterval(pollRef.current.timer);
      pollRef.current.timer = null;
    };
  }, [selectedId, ep, isVisible, currentBatchId, user?.id, batchesMine]);

  // Acciones
  const connect = async () => {
    if (!selectedId) return;
    await ep.connect(selectedId);
    setQr(await ep.qr(selectedId));
  };

  const handleFile = (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      const data = new Uint8Array(evt.target.result);
      const wb = XLSX.read(data, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
      const header = (rows[0] || []).map(h => String(h || '').trim());
      const body = rows.slice(1).filter(r => r.some(x => x !== undefined && x !== null && String(x).trim() !== ""));
      const items = body.map(r => header.reduce((acc, col, i) => ({ ...acc, [col]: r[i] }), {}));
      setColumns(header);
      setExcelRows(items);
    };
    reader.readAsArrayBuffer(file);
  };

  // Subir filas creando un BATCH y persistiendo su id
  const uploadRows = async () => {
    if (!selectedId) return alert("Selecciona un canal primero.");
    if (excelRows.length === 0) return;

    // Si hay batch en curso, confirmación para abandonarlo
    if (currentBatchId && progress.inProgress) {
      const ok = window.confirm("Tienes un envío en curso. ¿Deseas abandonar el lote actual y subir uno nuevo?");
      if (!ok) return;
      try { await ep.batchStop(selectedId, currentBatchId, { abandon: true }); } catch { }
    }

    setUploading(true);
    try {
      // crea un batch con el template actual y parámetros
      const batchId = await ep.createBatch(selectedId, {
        template,
        params: { perMessageDelaySec, batchSize, batchPauseMin }
      });

      // guarda batch id para persistir
      localStorage.setItem(STORAGE_KEY(user?.id, selectedId), String(batchId));
      setCurrentBatchId(String(batchId));

      // sube filas al batch
      const d = await ep.importRowsToBatch(selectedId, batchId, { columns, rows: excelRows });

      // limpia selección local de Excel
      setExcelRows([]); setColumns([]);
      alert(`Importados: ${d.imported}\nSin objeto: ${d.skippedNoObject}\nSin teléfono: ${d.skippedNoPhone}\nJSON error: ${d.skippedSerialize}\nErrores: ${(d.errors || []).join('\n') || '—'}`);
    } catch (e) {
      const msg = e?.response?.data?.error || e?.message || "Error importando datos.";
      alert("Error importando datos: " + msg);
    } finally { setUploading(false); }
  };

  // (opcional legacy) limpia pendientes por cuenta
  const clearRows = async () => {
    if (!selectedId) return alert("Selecciona un canal primero.");
    await ep.clearRows(selectedId);
  };

  // Iniciar envío del batch actual
  const startSending = async () => {
    if (!selectedId) return alert("Selecciona un canal primero.");
    if (!currentBatchId) return alert("Primero sube un Excel para crear un lote.");
    if (!connected) return alert("Conecta el canal antes de enviar.");

    setSending(true);
    try {
      const perMessageDelayMs = Math.max(0, Math.round(perMessageDelaySec * 1000));
      const batchPauseMs = Math.max(0, Math.round(batchPauseMin * 60 * 1000));

      await ep.batchStart(selectedId, currentBatchId, {
        perMessageDelayMs, batchSize, batchPauseMs, userId: user?.id
      });
    } catch (e) {
      alert(e?.response?.data?.error || "No se pudo iniciar el envío");
    } finally { setSending(false); }
  };

  // Detener/abandonar batch actual
  const stopSending = async () => {
    if (!selectedId || !currentBatchId) return;
    const abandon = window.confirm("¿Deseas abandonar el lote actual? Los pendientes quedarán como 'aborted'.");
    await ep.batchStop(selectedId, currentBatchId, { abandon });
  };

  const reloadHistory = async () => {
    if (!selectedId) return;
    const h = await ep.historySummary(selectedId, 30);
    setHistory(h);
  };

  const openHistoryDetail = async (day, sentBy) => {
    setHistoryDay(day);
    setHistoryUser(sentBy || "");
    const rows = await ep.historyDetail(selectedId, { day, sent_by: sentBy });
    setHistoryRows(rows);
  };

  const selectedAcc = accounts.find(a => String(a.id) === String(selectedId));
  const isBaileys = selectedAcc?.provider !== "cloud";

  // Helpers UI
  const activateBatch = (b) => {
    localStorage.setItem(STORAGE_KEY(user?.id, selectedId), String(b.id));
    setCurrentBatchId(String(b.id));
    // limpiamos meta; tick lo refresca con /progress
    setCurrentBatchMeta(null);
  };

  const formatUser = (id) => (id == null ? "—" : `#${id}`);

  return (
    <>
      <div className="page-title">Dashboard</div>

      {/* Selector de canal */}
      <section className="card section" style={{ marginBottom: 14 }}>
        {accounts.length === 0 ? (
          <div className="muted">No hay canales. Ve a <b>Ajustes</b> &gt; <b>Nuevo canal</b> para crear uno.</div>
        ) : (
          <div className="row row-3" style={{ alignItems: "end" }}>
            <label>Canal
              <select
                className="input"
                value={selectedId}
                onChange={e => {
                  setSelectedId(e.target.value);
                  // reset de vistas ligadas a canal
                  setServerRows([]);
                  setProgress({ total: 0, sent: 0, pending: 0, error: 0, inProgress: false });
                  setProgressScope("—");
                  setHistory([]); setHistoryRows([]); setHistoryDay(""); setHistoryUser("");
                  setBatches([]); setCurrentBatchId("");
                  setCurrentBatchMeta(null);
                }}>
                {(accounts || []).map(a => (
                  <option key={a.id} value={a.id}>
                    {a.label} · {a.provider === "cloud" ? "Cloud" : "Baileys"} · {a.phone}
                  </option>
                ))}
              </select>
            </label>

            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{
                display: "inline-block", width: 12, height: 12, borderRadius: "50%",
                background: connected ? "#22c55e" : "#ef4444", border: "2px solid #0f172a"
              }} />
              <div style={{ opacity: .85 }}>{connected ? "Conectado" : "Desconectado"}</div>
              {isBaileys && (
                <button className="btn btn-primary" onClick={connect}>Conectar WhatsApp</button>
              )}
            </div>
          </div>
        )}

        {/* QR solo si Baileys y desconectado */}
        {!connected && isBaileys && qr && (
          <div style={{ marginTop: 10, textAlign: "center" }}>
            <div style={{ marginBottom: 6, color: "var(--muted)" }}>Escanea este QR</div>
            {(qr.startsWith("data:image") || qr.startsWith("http"))
              ? <img src={qr} alt="QR" width={200} height={200} />
              : <QRCode value={qr} size={200} />}
            <div style={{ marginTop: 6, fontSize: 12, color: "var(--muted)" }}>
              WhatsApp &gt; Dispositivos vinculados &gt; Vincular dispositivo
            </div>
          </div>
        )}
        {!isBaileys && selectedId && (
          <div style={{ marginTop: 6, fontSize: 12, color: "var(--muted)" }}>
            Este canal es WhatsApp Cloud API (no usa QR). Para plantillas, usa también la pantalla <b>Dashboard API</b>.
          </div>
        )}
      </section>

      {/* KPIs */}
      <div className="row row-3" style={{ marginBottom: 18 }}>
        <div className="kpi card">
          <span className="dot" style={{ background: connected ? "#22c55e" : "#ef4444" }} />
          <div><div style={{ fontSize: 12, color: "var(--muted)" }}>Estado</div><div style={{ fontWeight: 800 }}>{connected ? "Conectado" : "Desconectado"}</div></div>
        </div>
        <div className="kpi card">
          <div className="dot" style={{ background: "#60a5fa" }} /><div><div style={{ fontSize: 12, color: "var(--muted)" }}>Pendientes</div><div style={{ fontWeight: 800 }}>{progress.pending}</div></div>
        </div>
        <div className="kpi card">
          <div className="dot" style={{ background: "#fbbf24" }} /><div><div style={{ fontSize: 12, color: "var(--muted)" }}>Enviados</div><div style={{ fontWeight: 800 }}>{progress.sent}</div></div>
        </div>
      </div>

      {/* Parámetros de envío */}
      <div className="row row-2">
        <section className="card section">
          <h3 style={{ marginTop: 0 }}>Parámetros de envío</h3>
          <div className="row row-3">
            <label>Delay por mensaje (seg)
              <input className="input" type="number" min={0} max={300}
                value={perMessageDelaySec} onChange={e => setPerMessageDelaySec(Number(e.target.value))} />
            </label>
            <label>Tamaño de lote
              <input className="input" type="number" min={1} max={500}
                value={batchSize} onChange={e => setBatchSize(Number(e.target.value))} />
            </label>
            <label>Pausa entre lotes (min)
              <input className="input" type="number" min={0} max={60}
                value={batchPauseMin} onChange={e => setBatchPauseMin(Number(e.target.value))} />
            </label>
          </div>
        </section>
      </div>

      {/* Importar + Plantilla */}
      <section className="card section">
        <h3 style={{ marginTop: 0 }}>1. Importar Excel</h3>
        <input className="input" type="file" accept=".xlsx,.xls" onChange={handleFile} />
        {columns.length > 0 && excelRows.length > 0 && (
          <>
            <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-primary" onClick={uploadRows} disabled={uploading}>
                {uploading ? "Subiendo..." : "Guardar como nuevo lote"}
              </button>
              <button className="btn btn-muted" onClick={() => { setExcelRows([]); setColumns([]); }}>
                Limpiar selección
              </button>
            </div>
            <div style={{ overflowX: "auto", marginTop: 12 }}>
              <table>
                <thead><tr>{columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
                <tbody>{excelRows.slice(0, 50).map((row, i) => (
                  <tr key={i}>{columns.map(c => <td key={c}>{row[c]}</td>)}</tr>
                ))}</tbody>
              </table>
              <small style={{ color: "var(--muted)" }}>Mostrando primeras 50 filas.</small>
            </div>
          </>
        )}
      </section>

      {/* LOTES */}
      <section className="card section">
        <div className="row row-3" style={{ marginBottom: 10, alignItems: "center" }}>
          <h3 style={{ marginTop: 0, marginBottom: 0 }}>2. Lotes</h3>
          <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input
              type="checkbox"
              checked={batchesMine}
              onChange={(e) => setBatchesMine(e.target.checked)}
            />
            Ver solo mis lotes
          </label>
          <div className="muted">Selecciona un lote para ver su progreso y enviar.</div>
        </div>

        {batches.length === 0 ? (
          <div className="muted">No hay lotes aún en este canal.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Estado</th>
                  <th>Total</th>
                  <th>Enviados</th>
                  <th>Errores</th>
                  <th>Creado</th>
                  <th>Creado por</th>
                  <th>Iniciado por</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {batches.map(b => (
                  <tr key={b.id} style={{ background: String(currentBatchId) === String(b.id) ? "rgba(99,102,241,.08)" : "transparent" }}>
                    <td>#{b.id}</td>
                    <td>{b.status}</td>
                    <td>{b.total ?? 0}</td>
                    <td>{b.sent ?? 0}</td>
                    <td>{b.errors ?? 0}</td>
                    <td>{b.created_at || "—"}{b.finished_at ? ` · fin: ${b.finished_at}` : ""}</td>
                    <td>{formatUser(b.user_id)}</td>
                    <td>{formatUser(b.started_by)}</td>
                    <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button className="btn btn-xs" onClick={() => activateBatch(b)}>
                        {String(currentBatchId) === String(b.id) ? "Usando" : "Usar lote"}
                      </button>
                      {String(currentBatchId) === String(b.id) && (
                        <>
                          <button className="btn btn-xs btn-primary" onClick={startSending} disabled={sending || !connected || progress.inProgress}>
                            {progress.inProgress ? "Envío en curso..." : "Iniciar envío"}
                          </button>
                          <button className="btn btn-xs btn-danger" onClick={stopSending} disabled={!progress.inProgress}>
                            Detener
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Selector de plantilla guardada + editor */}
      <section className="card section">
        <div className="row row-3" style={{ marginBottom: 10 }}>
          <label>Plantillas
            <select
              className="input"
              value={selectedTemplateId}
              onChange={e => {
                const id = e.target.value; setSelectedTemplateId(id);
                const found = (templates || []).find(t => String(t.id) === String(id));
                if (found) setTemplate(found.content);
              }}
            >
              <option value="">— Selecciona —</option>
              {(templates || []).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
        </div>

        <TemplateEditor template={template} setTemplate={setTemplate} columns={columns} />
      </section>

      {/* Envío 
      <section className="card section">
        <h3 style={{ marginTop: 0 }}>3. Enviar Mensajes</h3>

        {/* Estado del lote actual */}
        {currentBatchId && (
          <div style={{ marginBottom: 10, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="muted">Lote activo:</span>
            <b>#{currentBatchId}</b>
            <span className="muted">Estado:</span>
            <b>{currentBatchMeta?.status || (progress.inProgress ? "running" : "idle")}</b>
            {currentBatchMeta?.created_at && (
              <span className="muted">Creado: {currentBatchMeta.created_at}</span>
            )}
            {"created_by" in (currentBatchMeta || {}) && (
              <span className="muted">Creado por: <b>{formatUser(currentBatchMeta.created_by)}</b></span>
            )}
            {"started_by" in (currentBatchMeta || {}) && (
              <span className="muted">Iniciado por: <b>{formatUser(currentBatchMeta.started_by)}</b></span>
            )}
          </div>
        )}

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn btn-primary"
            onClick={startSending}
            disabled={!selectedId || !connected || (!currentBatchId) || (progress.inProgress)}>
            {progress.inProgress ? "Envío en curso..." : "Iniciar Envío del Lote"}
          </button>
          <button className="btn btn-danger" onClick={stopSending} disabled={!selectedId || !currentBatchId || !progress.inProgress}>
            Detener / Abandonar
          </button>
          {/* Opción legacy si quieres limpiar pendientes globales por cuenta */}
          <button className="btn btn-muted" onClick={clearRows} disabled={!selectedId}>Eliminar pendientes (cuenta)</button>
        </div>
        <div style={{ marginTop: 12 }}>
          <b>Progreso</b> <span className="muted">({progressScope})</span>:&nbsp;
          Total: {progress.total} | Pendientes: {progress.pending} | Enviados: {progress.sent} | Error: {progress.error}
        </div>
        {progressScope === "cuenta" && currentBatchId && (
          <div className="muted" style={{ marginTop: 6 }}>
            Nota: el progreso mostrado es por <b>cuenta</b>. Activa/usa un lote para ver progreso por <b>lote</b>.
          </div>
        )}
      </section>*/}

      {/* Registros (sesión actual / visibles) 
      <section className="card section">
        <h3 style={{ marginTop: 0 }}>4. Registros</h3>
        <div className="muted" style={{ marginBottom: 8 }}>
          La tabla muestra registros del <b>canal</b>. El detalle por día/usuario está en la sección de <b>Historial</b>.
        </div>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr><th>ID</th><th>Teléfono</th><th>Status</th><th>Error</th><th>Fecha Envío</th><th>Datos</th></tr>
            </thead>
            <tbody>
              {serverRows.map(r => (
                <tr key={r.id}>
                  <td>{r.id}</td><td>{r.phone}</td>
                  <td style={{ color: r.status === 'sent' ? '#22c55e' : r.status === 'error' ? '#ef4444' : '#e5e7eb' }}>{r.status}</td>
                  <td>{r.error_msg || ''}</td><td>{r.sent_at || ''}</td>
                  <td><pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>{JSON.stringify(r.data, null, 0)}</pre></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>*/}

      {/* Historial / Trazabilidad */}
      <section className="card section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ marginTop: 0 }}>5. Historial (últimos 30 días)</h3>
          <button className="btn btn-muted" onClick={reloadHistory}>Actualizar</button>
        </div>

        {history.length === 0 ? (
          <div className="muted">Sin historial aún.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Día</th><th>Canal</th><th>Usuario</th>
                  <th>Total</th><th>Enviados</th><th>Entregados</th><th>Leídos</th><th>Errores</th>
                  <th>Ver</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h, i) => (
                  <tr key={i}>
                    <td>{h.day}</td>
                    <td>{h.wa_account_id}</td>
                    <td>{h.sent_by ?? '—'}</td>
                    <td>{h.total}</td>
                    <td>{h.sent}</td>
                    <td>{h.delivered}</td>
                    <td>{h.read}</td>
                    <td>{h.errors}</td>
                    <td>
                      <button className="btn btn-xs" onClick={() => openHistoryDetail(h.day, h.sent_by)}>Detalle</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {historyRows.length > 0 && (
          <>
            <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
              <b>Detalle</b>
              <span className="muted">Día: {historyDay} · Usuario: {historyUser || '—'}</span>
              <button className="btn btn-muted" onClick={() => { setHistoryRows([]); setHistoryDay(''); setHistoryUser(''); }}>Cerrar</button>
            </div>
            <div style={{ overflowX: 'auto', marginTop: 8 }}>
              <table>
                <thead>
                  <tr>
                    <th>ID</th><th>Teléfono</th><th>Status</th><th>WA</th>
                    <th>Error</th><th>Enviado</th><th>Entregado</th><th>Leído</th><th>Datos</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.map(r => (
                    <tr key={r.id}>
                      <td>{r.id}</td>
                      <td>{r.phone}</td>
                      <td style={{ color: r.status === 'sent' ? '#22c55e' : r.status === 'error' ? '#ef4444' : '#e5e7eb' }}>{r.status}</td>
                      <td>{r.wa_status || ''}</td>
                      <td>{r.error_msg || ''}</td>
                      <td>{r.sent_at || ''}</td>
                      <td>{r.delivered_at || ''}</td>
                      <td>{r.read_at || ''}</td>
                      <td><pre style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{JSON.stringify(r.data, null, 0)}</pre></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* KPIs extra */}
      <div className="row row-3" style={{ marginBottom: 18 }}>
        <div className="kpi card">
          <div className="dot" style={{ background: "#f87171" }} />
          <div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>Errores</div>
            <div style={{ fontWeight: 800 }}>{analytics.errors}</div>
          </div>
        </div>
      </div>
    </>
  );
}
