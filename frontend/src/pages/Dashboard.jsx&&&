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

  // KPIs extra (si quieres mostrarlos luego)
  const [analytics] = useState({ total: 0, sent: 0, delivered: 0, read: 0, errors: 0, delivery_rate: 0, read_rate: 0 });
  const [series] = useState([]);

  // ── Historial / trazabilidad (por día/usuario)
  const [history, setHistory] = useState([]);
  const [historyDay, setHistoryDay] = useState("");
  const [historyUser, setHistoryUser] = useState("");
  const [historyRows, setHistoryRows] = useState([]);

  // ── LOTES
  const [batches, setBatches] = useState([]);
  const [batchesMine, setBatchesMine] = useState(false); // ver solo mis lotes

  // ── BATCH actual
  const STORAGE_KEY = (uid, acc) => `wa-batch:${uid || 'anon'}:${acc || 'na'}`;
  const [currentBatchId, setCurrentBatchId] = useState("");
  const [currentBatchMeta, setCurrentBatchMeta] = useState(null); // {status, ...}

  // ── Detalle del lote (teléfono x teléfono)
  const [batchJobs, setBatchJobs] = useState([]);
  const [batchJobsCounts, setBatchJobsCounts] = useState({ total: 0, sent: 0, pending: 0, error: 0 });
  const [batchJobsStatus, setBatchJobsStatus] = useState("all"); // all|pending|sent|error
  const [batchJobsQuery, setBatchJobsQuery] = useState("");       // búsqueda
  const [batchJobsOpen, setBatchJobsOpen] = useState(false);
  const [batchJobsLoading, setBatchJobsLoading] = useState(false);

  // Nombre del archivo (Excel) cargado
  const [lastSelectedFileName, setLastSelectedFileName] = useState("");

  // Evitar 404s repetidos
  const [capsMap, setCapsMap] = useState({});
  const pathCacheRef = useRef({
    status: {},
    qr: {},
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

  const safeParseJSON = (s) => { try { return JSON.parse(s || "{}"); } catch { return {}; } };

  // --- helpers de endpoints
  const ep = useMemo(() => {
    const noCache = { headers: { "Cache-Control": "no-cache", "Pragma": "no-cache" } };
    const bust = () => `?_=${Date.now()}`;
    const ok = (r) => r && typeof r.status === "number" && r.status >= 200 && r.status < 300;
    const normConn = (d) => (d?.connected === true) || (d?.isConnected === true);
    const normQR = (d) => d?.qr ?? d?.qrcode ?? d?.qrCode ?? d?.currentQR ?? d?.pairing?.qr ?? "";

    const tryGet = async (path) => { try { return await api.get(`${path}${bust()}`, noCache); } catch { return null; } };

    // STATUS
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

    // QR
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

    // Descubrir capacidades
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

    // wrappers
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

    // Historial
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

    // Batches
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

    // Teléfonos (jobs) del lote
    const listBatchJobs = async (id, batchId, { status = "", q = "", limit = 500, offset = 0 } = {}) => {
      const qs = new URLSearchParams();
      if (status) qs.set("status", status);
      if (q) qs.set("q", q);
      if (limit) qs.set("limit", String(limit));
      if (offset) qs.set("offset", String(offset));
      const url = `/wa/accounts/${id}/batches/${batchId}/jobs?${qs.toString()}${qs.toString() ? "&" : ""}_=${Date.now()}`;
      const r = await api.get(url, noCache);
      return r?.data || { rows: [], counts: { total: 0, sent: 0, pending: 0, error: 0 } };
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
      listBatchJobs,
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

  // Plantillas
  useEffect(() => {
    (async () => setTemplates(await ep.loadTemplates()))();
  }, [ep]);

  // Restaurar batch guardado cuando cambia el canal
  useEffect(() => {
    if (!selectedId) return;
    const saved = localStorage.getItem(STORAGE_KEY(user?.id, selectedId)) || "";
    setCurrentBatchId(saved);
    setCurrentBatchMeta(null);
    setBatchJobs([]); setBatchJobsCounts({ total: 0, sent: 0, pending: 0, error: 0 });
    setBatchJobsOpen(false);
  }, [selectedId, user?.id]);

  // Poll por cuenta seleccionada
  useEffect(() => {
    if (!selectedId) return;
    if (!isVisible) return;
    if (pollRef.current.timer) clearInterval(pollRef.current.timer);
    firstTickDoneRef.current = false;

    const TICK_MS = 2800;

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

      // Caps
      const caps = await ep.probeCaps(selectedId);

      // Lotes
      try {
        const listRaw = await ep.listBatches(selectedId, { mine: batchesMine });
        const list = (listRaw || []).map((b) => ({ ...b, params: safeParseJSON(b.params_json) }));
        setIfChanged(setBatches, list, prevBatchesRef);
      } catch { }

      // Filas (para derivar progreso si no hay endpoint)
      let rowsForScope = [];
      if (caps.rows) {
        const r = await ep.rows(selectedId);
        rowsForScope = Array.isArray(r) ? r : [];
        setIfChanged(setServerRows, rowsForScope, prevServerRowsRef);
      }

      // Progreso
      let p = { total: 0, sent: 0, pending: 0, error: 0, inProgress: false };
      let scope = "derivado";

      if (currentBatchId) {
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
          p = deriveProgressFromRows(rowsForScope);
          scope = "derivado";
        }
      } else {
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
      }

      if (scope !== "lote" && rowsForScope.length === 0) {
        p = { total: 0, sent: 0, pending: 0, error: 0, inProgress: false };
        scope = "derivado";
      }

      setIfChanged(setProgress, p, prevProgressRef);
      setProgressScope(scope);

      // Si terminó y no hay pendientes -> limpiar
      if (!p.inProgress && p.pending === 0) {
        setServerRows([]);
        const h = await ep.historySummary(selectedId, 30);
        setHistory(h);
        // NO limpiamos currentBatchId ni cerramos el detalle aquí.
      }

      // Historial solo la primera vez
      if (!firstTickDoneRef.current) {
        const h = await ep.historySummary(selectedId, 30);
        setHistory(h);
        firstTickDoneRef.current = true;
      }
    };

    tick();
    pollRef.current.timer = setInterval(tick, TICK_MS);
    return () => {
      if (pollRef.current.timer) clearInterval(pollRef.current.timer);
      pollRef.current.timer = null;
    };
  }, [selectedId, ep, isVisible, currentBatchId, user?.id, batchesMine]);

  // Recarga periódica del detalle mientras haya envío en curso
  useEffect(() => {
    if (!selectedId || !currentBatchId || !batchJobsOpen) return;
    if (!progress.inProgress) return;
    const t = setInterval(async () => {
      await loadBatchJobs(currentBatchId); // ⬅️ usa el batchId explícito
    }, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, currentBatchId, batchJobsOpen, progress.inProgress, batchJobsStatus, batchJobsQuery]);

  // Acciones
  const connect = async () => {
    if (!selectedId) return;
    await ep.connect(selectedId);
    setQr(await ep.qr(selectedId));
  };

  const handleFile = (e) => {
    const file = e.target.files[0]; if (!file) return;
    setLastSelectedFileName(file.name || "");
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

    // Si hay batch en curso, confirmación
    if (currentBatchId && progress.inProgress) {
      const ok = window.confirm("Tienes un envío en curso. ¿Deseas abandonar el lote actual y subir uno nuevo?");
      if (!ok) return;
      try { await ep.batchStop(selectedId, currentBatchId, { abandon: true }); } catch { }
    }

    setUploading(true);
    try {
      // crea un batch con el template actual y parámetros (incluye nombre del archivo)
      const batchId = await ep.createBatch(selectedId, {
        template,
        params: {
          perMessageDelaySec,
          batchSize,
          batchPauseMin,
          source_file_name: lastSelectedFileName || "",
        },
      });

      // guarda batch id
      localStorage.setItem(STORAGE_KEY(user?.id, selectedId), String(batchId));
      setCurrentBatchId(String(batchId));

      // sube filas al batch
      const d = await ep.importRowsToBatch(selectedId, batchId, { columns, rows: excelRows });

      // limpia selección local de Excel
      setExcelRows([]); setColumns([]);

      // abre automáticamente el detalle del lote nuevo y carga teléfonos
      setBatchJobsOpen(true);
      await loadBatchJobs(batchId);

      alert(`Importados: ${d.imported}\nSin objeto: ${d.skippedNoObject}\nSin teléfono: ${d.skippedNoPhone}\nJSON error: ${d.skippedSerialize}\nErrores: ${(d.errors || []).join('\n') || '—'}`);
    } catch (e) {
      const msg = e?.response?.data?.error || e?.message || "Error importando datos.";
      alert("Error importando datos: " + msg);
    } finally { setUploading(false); }
  };

  // (legacy) limpia pendientes por cuenta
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
    setCurrentBatchMeta(null);
  };

  const formatUser = (id) => (id == null ? "—" : String(id) === String(user?.id) ? "Tú" : `#${id}`);

  // cargar teléfonos del lote (acepta id explícito para evitar carrera con setState)
  const loadBatchJobs = async (batchIdArg) => {
    const batchId = String(batchIdArg || currentBatchId || "");
    if (!selectedId || !batchId) return;
    setBatchJobsLoading(true);
    try {
      const status = batchJobsStatus === "all" ? "" : batchJobsStatus;
      const data = await ep.listBatchJobs(selectedId, batchId, {
        status, q: batchJobsQuery, limit: 1000, offset: 0,
      });
      setBatchJobs(Array.isArray(data.rows) ? data.rows : []);
      setBatchJobsCounts(data.counts || { total: 0, sent: 0, pending: 0, error: 0 });
    } catch {
      setBatchJobs([]); setBatchJobsCounts({ total: 0, sent: 0, pending: 0, error: 0 });
    } finally {
      setBatchJobsLoading(false);
    }
  };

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
                  setServerRows([]);
                  setProgress({ total: 0, sent: 0, pending: 0, error: 0, inProgress: false });
                  setProgressScope("—");
                  setHistory([]); setHistoryRows([]); setHistoryDay(""); setHistoryUser("");
                  setBatches([]); setCurrentBatchId("");
                  setCurrentBatchMeta(null);
                  setBatchJobsOpen(false); setBatchJobs([]); setBatchJobsCounts({ total: 0, sent: 0, pending: 0, error: 0 });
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
          <div className="muted">Selecciona un lote para ver su progreso, enviar y ver teléfonos.</div>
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
                  <th>Archivo</th>
                  <th>Mensaje (plantilla)</th>
                  <th>Creado</th>
                  <th>Inicio envío</th>
                  <th>Creado por</th>
                  <th>Iniciado por</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {(batchesMine ? batches.filter(b => String(b.user_id) === String(user?.id)) : batches).map(b => {
                  const fileName = b.params?.source_file_name || "—";
                  const tpl = (b.template || "").trim();
                  const tplShort = tpl.length > 50 ? `${tpl.slice(0, 50)}…` : (tpl || "—");
                  const isActive = String(currentBatchId) === String(b.id);
                  return (
                    <tr key={b.id} style={{ background: isActive ? "rgba(99,102,241,.08)" : "transparent" }}>
                      <td>#{b.id}</td>
                      <td>{b.status}</td>
                      <td>{b.total ?? 0}</td>
                      <td>{b.sent ?? 0}</td>
                      <td>{b.errors ?? 0}</td>
                      <td title={fileName}>{fileName}</td>
                      <td title={tpl}><code style={{ whiteSpace: "pre-wrap" }}>{tplShort}</code></td>
                      <td>{b.created_at || "—"}{b.finished_at ? ` · fin: ${b.finished_at}` : ""}</td>
                      <td>{b.started_at || "—"}</td>
                      <td>{formatUser(b.user_id)}</td>
                      <td>{formatUser(b.started_by)}</td>
                      <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button
                          className="btn btn-xs"
                          onClick={() => { activateBatch(b); }}
                        >
                          {isActive ? "Usando" : "Usar"}
                        </button>

                        {!(batchJobsOpen && isActive) ? (
                          <button
                            className="btn btn-xs"
                            onClick={async () => {
                              // Siempre abre y carga explícitamente este lote
                              activateBatch(b);
                              setBatchJobsOpen(true);
                              await loadBatchJobs(b.id);
                            }}
                          >
                            Ver teléfonos
                          </button>
                        ) : (
                          <button
                            className="btn btn-xs"
                            onClick={() => setBatchJobsOpen(false)}
                          >
                            Ocultar teléfonos
                          </button>
                        )}

                        {isActive && (
                          <>
                            <button
                              className="btn btn-xs btn-primary"
                              onClick={startSending}
                              disabled={sending || !connected || progress.inProgress}
                            >
                              {progress.inProgress ? "Envío en curso..." : "Iniciar envío"}
                            </button>
                            <button
                              className="btn btn-xs btn-danger"
                              onClick={stopSending}
                              disabled={!progress.inProgress}
                            >
                              Detener
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* DETALLE DEL LOTE: teléfonos */}
      {batchJobsOpen && currentBatchId && (
        <section className="card section">
          <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
            <h3 style={{ margin: 0 }}>3. Detalle del lote #{currentBatchId}</h3>
            <div className="muted">
              Total: <b>{batchJobsCounts.total}</b> · Enviados: <b>{batchJobsCounts.sent}</b> · Pendientes: <b>{batchJobsCounts.pending}</b> · Errores: <b>{batchJobsCounts.error}</b>
            </div>
          </div>

          <div className="row row-3" style={{ marginTop: 10 }}>
            <label>Estado
              <select
                className="input"
                value={batchJobsStatus}
                onChange={async (e) => { setBatchJobsStatus(e.target.value); await loadBatchJobs(currentBatchId); }}
              >
                <option value="all">Todos</option>
                <option value="pending">Pendientes</option>
                <option value="sent">Enviados</option>
                <option value="error">Errores</option>
              </select>
            </label>
            <label>Buscar (teléfono o datos)
              <input
                className="input"
                value={batchJobsQuery}
                onChange={(e) => setBatchJobsQuery(e.target.value)}
                onKeyDown={async (e) => { if (e.key === 'Enter') { await loadBatchJobs(currentBatchId); } }}
                placeholder="Ej: +57 ó 'Juan'"
              />
            </label>
            <div style={{ display: "flex", alignItems: "end", gap: 8 }}>
              <button className="btn" onClick={() => loadBatchJobs(currentBatchId)} disabled={batchJobsLoading}>
                {batchJobsLoading ? "Cargando..." : "Actualizar"}
              </button>
              <button className="btn btn-muted" onClick={async () => { setBatchJobsStatus("all"); setBatchJobsQuery(""); await loadBatchJobs(currentBatchId); }}>
                Limpiar filtros
              </button>
            </div>
          </div>

          <div style={{ overflowX: "auto", marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Teléfono</th>
                  <th>Status</th>
                  <th>WA</th>
                  <th>Error</th>
                  <th>Enviado</th>
                  
                  <th>Mensaje (preview)</th>
                </tr>
              </thead>
              <tbody>
                {batchJobs.length === 0 ? (
                  <tr><td colSpan={9}><div className="muted">Sin resultados para el filtro actual.</div></td></tr>
                ) : batchJobs.map(r => (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    <td>{r.phone}</td>
                    <td style={{ color: r.status === 'sent' ? '#22c55e' : r.status === 'error' ? '#ef4444' : '#e5e7eb' }}>{r.status}</td>
                    <td>{r.wa_status || ''}</td>
                    <td>{r.error_msg || ''}</td>
                    <td>{r.sent_at || ''}</td>
                    
                    <td><code style={{ whiteSpace: "pre-wrap" }}>{r.message_preview || ""}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Historial / Trazabilidad (opcional, lo dejamos intacto) */}
      {false && (
        <section className="card section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ marginTop: 0 }}>Historial (últimos 30 días)</h3>
            <button className="btn btn-muted" onClick={reloadHistory}>Actualizar</button>
          </div>
          {/* ...puedes reactivar si te interesa */}
        </section>
      )}
    </>
  );
}
