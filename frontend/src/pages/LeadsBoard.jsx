// src/pages/LeadsBoard.jsx
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../auth/api";

export default function LeadsBoard() {
  const navigate = useNavigate();

  // filtros
  const [accounts, setAccounts] = useState([]);
  const [waAccountId, setWaAccountId] = useState("");
  const [q, setQ] = useState("");

  // filtro fecha (opened_at)
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // visibilidad de columnas (por defecto solo open/working)
  const [visibleStatuses, setVisibleStatuses] = useState({
    open: true,
    working: true,
    won: false,
    lost: false,
    closed: false,
  });
  const [showColsMenu, setShowColsMenu] = useState(false);

  // refs para cerrar popover al hacer click fuera
  const colsBtnRef = useRef(null);
  const colsMenuRef = useRef(null);

  // datos
  const [allLeads, setAllLeads] = useState([]);
  const [loading, setLoading] = useState(false);

  // DnD
  const [draggingId, setDraggingId] = useState(null);

  // contadores
  const [counts, setCounts] = useState({ open:0, working:0, won:0, lost:0, closed:0, new_24h:0 });

  // cache de snippets
  const [snippets, setSnippets] = useState({});

  const statuses = [
    { key:"open",     title:"Open"     },
    { key:"working",  title:"Working"  },
    { key:"won",      title:"Won"      },
    { key:"lost",     title:"Lost"     },
    { key:"closed",   title:"Closed"   },
  ];

  const colorFor = (st) => {
    const s = String(st||"").toLowerCase();
    if (s==="open") return "#60a5fa";
    if (s==="working") return "#f59e0b";
    if (s==="won") return "#22c55e";
    if (s==="lost") return "#ef4444";
    return "#94a3b8";
  };

  // helpers fecha
  const parseDate = (s)=> s ? new Date(String(s).replace(' ', 'T')) : null;
  const atStart = (s)=> new Date(`${s}T00:00:00`);
  const atEnd   = (s)=> new Date(`${s}T23:59:59`);

  // aplica filtro de fecha (opened_at)
  const filteredLeads = useMemo(() => {
    let arr = allLeads;
    if (dateFrom || dateTo) {
      arr = arr.filter(L => {
        const opened = parseDate(L.opened_at);
        if (!opened) return false;
        const okFrom = !dateFrom || opened >= atStart(dateFrom);
        const okTo   = !dateTo   || opened <= atEnd(dateTo);
        return okFrom && okTo;
      });
    }
    return arr;
  }, [allLeads, dateFrom, dateTo]);

  // group por status
  const grouped = useMemo(() => {
    const g = { open:[], working:[], won:[], lost:[], closed:[] };
    for (const L of filteredLeads) {
      const k = (L.status||"").toLowerCase();
      if (g[k]) g[k].push(L);
    }
    return g;
  }, [filteredLeads]);

  // llaves visibles y cantidad (para grid dinámico)
  const visibleKeys = useMemo(
    () => statuses.filter(s => !!visibleStatuses[s.key]).map(s => s.key),
    [visibleStatuses]
  );
  const visibleCount = Math.max(1, visibleKeys.length);

  // fetchers
  async function fetchAccounts() {
    try {
      const { data } = await api.get("/wa/accounts");
      setAccounts(data.rows || []);
    } catch (e) { console.error(e); }
  }
  async function fetchLeads() {
    setLoading(true);
    try {
      const { data } = await api.get("/leads", {
        params: { q, wa_account_id: waAccountId || "", status: "" }
      });
      setAllLeads(data?.rows || []);
    } catch (e) {
      console.error("fetchLeads", e?.response?.data || e?.message || e);
    } finally { setLoading(false); }
  }
  async function fetchCounters() {
    try {
      const { data } = await api.get("/leads/counters");
      if (data?.counts) setCounts(data.counts);
    } catch {}
  }

  useEffect(() => {
    fetchAccounts();
    fetchLeads();
    fetchCounters();
  }, []);
  useEffect(() => {
    fetchLeads();
    fetchCounters();
  }, [q, waAccountId]);

  // cerrar popover al hacer click fuera
  useEffect(() => {
    function onDocClick(e) {
      if (!showColsMenu) return;
      const btnOk = colsBtnRef.current && colsBtnRef.current.contains(e.target);
      const menuOk = colsMenuRef.current && colsMenuRef.current.contains(e.target);
      if (!btnOk && !menuOk) setShowColsMenu(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [showColsMenu]);

  // ---- helpers para el chat
  function chatSearch(lead) {
    const phone = encodeURIComponent(lead.phone || "");
    return `?phone=${phone}${lead.wa_account_id ? `&wa=${lead.wa_account_id}` : ""}`;
  }
  function getChatUrl(lead) {
    return `/chat${chatSearch(lead)}`;
  }
  function gotoChat(lead) {
    const url = getChatUrl(lead);
    try { navigate(url); } catch {}
    setTimeout(() => {
      const here = window.location.pathname + window.location.search;
      if (here !== url) window.location.href = url;
    }, 0);
  }

  // ---- buscar thread por lead (para snippet)
  async function getThreadForLead(lead) {
    try {
      const { data } = await api.get("/chat/threads", {
        params: { q: lead.phone, wa_account_id: lead.wa_account_id || "" }
      });
      const rows = data?.rows || [];
      if (!rows.length) return null;
      const exact = rows.find(r => String(r.phone) === String(lead.phone));
      return (exact || rows[0]);
    } catch { return null; }
  }

  // carga snippet para leads visibles en Open/Working (con límite)
  useEffect(() => {
    const targets = [...(grouped.open || []), ...(grouped.working || [])];
    const toFetch = targets.filter(L => !snippets[L.id]);
    if (!toFetch.length) return;

    (async () => {
      for (const lead of toFetch.slice(0, 40)) {
        const t = await getThreadForLead(lead);
        setSnippets(prev => ({
          ...prev,
          [lead.id]: {
            text: t?.last_message || "",
            at: t?.last_at || t?.updated_at || t?.created_at || null
          }
        }));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grouped.open, grouped.working]);

  // ---- mover lead entre columnas
  async function getThreadIdForLead(lead) {
    const t = await getThreadForLead(lead);
    return t?.id || null;
  }

  async function moveLead(lead, destStatus) {
    const to = String(destStatus).toLowerCase();
    try {
      if (to === "working") {
        const threadId = await getThreadIdForLead(lead);
        if (!threadId) return alert("No se encontró el hilo asociado para este lead.");
        await api.post(`/chat/threads/${threadId}/lead/start`);
      } else if (to === "won" || to === "lost" || to === "closed") {
        const threadId = await getThreadIdForLead(lead);
        if (!threadId) return alert("No se encontró el hilo asociado para este lead.");
        await api.post(`/chat/threads/${threadId}/lead/close`, { outcome: to });
      } else if (to === "open") {
        await api.patch(`/leads/${lead.id}`, { status: "open" });
      } else {
        return;
      }
      await fetchLeads();
      await fetchCounters();
    } catch (e) {
      alert(e?.response?.data?.error || "No se pudo mover el lead");
    }
  }

  // DnD
  function onDragStart(e, lead) {
    e.dataTransfer.setData("text/plain", String(lead.id));
    setDraggingId(lead.id);
  }
  function onDragOver(e) { e.preventDefault(); }
  function onDrop(e, destKey) {
    e.preventDefault();
    const id = Number(e.dataTransfer.getData("text/plain"));
    const lead = filteredLeads.find((L) => Number(L.id) === id);
    setDraggingId(null);
    if (!lead) return;
    if (String(lead.status).toLowerCase() === String(destKey)) return;
    moveLead(lead, destKey);
  }
  function onDragEnd() { setDraggingId(null); }

  // toggles columnas
  function toggleStatusVisible(key) {
    setVisibleStatuses(v => ({ ...v, [key]: !v[key] }));
  }

  return (
    <div className="leads-root">
      <style>{css}</style>

      <div className="topbar">
        <div className="search">
          <svg viewBox="0 0 24 24" className="icon">
            <path d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15z"
                  stroke="currentColor" strokeWidth="1.7" fill="none" strokeLinecap="round"/>
          </svg>
          <input
            className="input"
            placeholder="Buscar por nombre, notas o teléfono…"
            value={q}
            onChange={(e)=>setQ(e.target.value)}
          />
        </div>

        <div className="dates">
          <input className="input" type="date" value={dateFrom} onChange={(e)=>setDateFrom(e.target.value)} />
          <span className="arrow">→</span>
          <input className="input" type="date" value={dateTo} onChange={(e)=>setDateTo(e.target.value)} />
        </div>

        <div className="select-wrap">
          <select className="input select" value={waAccountId} onChange={(e)=>setWaAccountId(e.target.value)}>
            <option value="">Todas las cuentas</option>
            {accounts.map(a=>(
              <option key={a.id} value={a.id}>{a.label} ({a.provider})</option>
            ))}
          </select>
          <svg className="caret" viewBox="0 0 24 24"><path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
        </div>

        <div className="cols-menu-wrap">
          <button
            ref={colsBtnRef}
            className="input toggle"
            onClick={()=>setShowColsMenu(v=>!v)}
          >
            Columnas
          </button>
          {showColsMenu && (
            <div ref={colsMenuRef} className="cols-menu">
              {statuses.map(s => {
                const on = !!visibleStatuses[s.key];
                return (
                  <button
                    key={s.key}
                    type="button"
                    className={`cols-item ${on ? "on" : ""}`}
                    onClick={()=>toggleStatusVisible(s.key)}
                  >
                    <span className={`checkbox ${on ? "on" : ""}`}>{on ? "✓" : ""}</span>
                    <span className="dot" style={{background: colorFor(s.key)}}/>
                    <span className="title">{s.title}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="counters">
          <span className="pill open">Open <b>{counts.open||0}</b></span>
          <span className="pill working">Working <b>{counts.working||0}</b></span>
          <span className="pill won">Won <b>{counts.won||0}</b></span>
          <span className="pill lost">Lost <b>{counts.lost||0}</b></span>
          <span className="pill closed">Closed <b>{counts.closed||0}</b></span>
         {/* <span className={`new24 ${counts.new_24h>0?"pulse":""}`} title="Nuevos en 24h">
            <svg viewBox="0 0 24 24"><path d="M10 21h4m7-4c-1.1 0-2-.9-2-2V9a7 7 0 10-14 0v6c0 1.1-.9 2-2 2h18z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
            {counts.new_24h||0}
          </span>*/}
        </div>
      </div>

      <div
        className="board"
        style={{ gridTemplateColumns: `repeat(${Math.max(1, visibleKeys.length)}, minmax(260px, 1fr))` }}
      >
        {statuses
          .filter(col => visibleStatuses[col.key])
          .map((col)=>(
          <div key={col.key} className="column"
               onDragOver={onDragOver}
               onDrop={(e)=>onDrop(e, col.key)}>
            <div className="col-header">
              <span className="dot" style={{background: colorFor(col.key)}}/>
              {col.title}
              <span className="qty">{grouped[col.key]?.length || 0}</span>
            </div>

            {loading && !filteredLeads.length ? (
              <div className="empty">Cargando…</div>
            ) : grouped[col.key]?.length ? (
              grouped[col.key].map((L)=>(
                <div
                  key={L.id}
                  className="card"
                  onClick={()=>gotoChat(L)}
                  title={`Lead #${L.id} · ${L.status || ""}`}
                  role="button"
                  tabIndex={0}
                >
                  <div className="card-top">
                    <button
                      className="grab"
                      title="Arrastrar"
                      draggable
                      onDragStart={(e)=>onDragStart(e, L)}
                      onDragEnd={onDragEnd}
                      onMouseDown={(e)=>e.stopPropagation()}
                    >
                      <svg viewBox="0 0 24 24">
                        <path d="M7 10h2M7 14h2M11 10h2M11 14h2M15 10h2M15 14h2"
                              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
                      </svg>
                    </button>

                    <div className="card-title">
                      <span className="name">{L.name || L.phone}</span>
                      <span className="status" style={{background: colorFor(L.status)}}>{L.status}</span>
                    </div>
                  </div>

                  <div className="muted small">{L.phone}</div>

                  {(["open","working"].includes(String(L.status||"").toLowerCase())) && (
                    <div className="snippet">
                      <span className="label">Último:</span>
                      <span className="clip">
                        {(snippets[L.id]?.text || "—").slice(0, 80)}
                        {snippets[L.id]?.text && snippets[L.id].text.length > 80 ? "…" : ""}
                      </span>
                    </div>
                  )}

                  {L.notes ? <div className="notes">{L.notes}</div> : null}

                  <div className="actions">
                    <button
                      className="mini"
                      title="Abrir chat"
                      onClick={(e)=>{ e.stopPropagation(); gotoChat(L); }}
                      onMouseDown={(e)=>e.stopPropagation()}
                      draggable={false}
                    >
                      <svg viewBox="0 0 24 24"><path d="M21 15a4 4 0 0 1-4 4H8l-5 4V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
                    </button>
                    <button
                      className="mini ok"
                      title="Marcar Won"
                      onClick={(e)=>{ e.stopPropagation(); moveLead(L,"won"); }}
                      onMouseDown={(e)=>e.stopPropagation()}
                      draggable={false}
                    >
                      <svg viewBox="0 0 24 24"><path d="M5 13l4 4L19 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
                    </button>
                    <button
                      className="mini warn"
                      title="Marcar Lost"
                      onClick={(e)=>{ e.stopPropagation(); moveLead(L,"lost"); }}
                      onMouseDown={(e)=>e.stopPropagation()}
                      draggable={false}
                    >
                      <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6l-12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="empty">Sin leads aquí</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* -------------------- CSS in-file -------------------- */
const css = `
.leads-root{ height: calc(100vh - 80px); padding: 10px; display:grid; grid-template-rows:auto 1fr; gap:10px; color:#e5e7eb; background:#0b1220; }
.input{ background: rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.08); border-radius:10px; padding:8px 12px; color:#e5e7eb; }
.input:focus{ outline:none; border-color: rgba(59,130,246,.45); box-shadow:0 0 0 3px rgba(59,130,246,.18); }

.topbar{ display:flex; gap:10px; align-items:center; }
.search{ position:relative; flex:1; }
.search .icon{ position:absolute; left:10px; top:50%; transform:translateY(-50%); width:16px; height:16px; color:#94a3b8; }
.search .input{ padding-left:32px; }

.dates{ display:flex; gap:6px; align-items:center; }
.dates .arrow{ color:#94a3b8; font-size:12px; }

.select-wrap{ position:relative; }
.select{ appearance:none; padding-right:28px; }
.caret{ position:absolute; right:8px; top:50%; transform:translateY(-50%); width:16px; height:16px; color:#94a3b8; }

.cols-menu-wrap{ position:relative; }
.toggle{ cursor:pointer; }
.cols-menu{
  position:absolute; right:0; top:110%;
  background:#0f172a; border:1px solid rgba(255,255,255,.12); border-radius:12px;
  padding:10px; display:grid; gap:8px; z-index:1000; min-width:220px;
  box-shadow: 0 12px 30px rgba(0,0,0,.45);
}

/* items tipo "chip" en el menú de columnas */
.cols-item{
  display:flex; align-items:center; gap:10px; width:100%;
  padding:8px 10px; border:none; background:transparent; color:#e5e7eb;
  border-radius:10px; cursor:pointer; text-align:left;
}
.cols-item:hover{ background: rgba(255,255,255,.06); }
.cols-item.on{ background: rgba(59,130,246,.12); }

.checkbox{
  width:18px; height:18px; border-radius:6px; display:grid; place-items:center; 
  border:2px solid #3b82f6; font-weight:900; font-size:12px; line-height:1;
  color:#0b1220; background:transparent;
}
.checkbox.on{ background:#3b82f6; }

.counters{ display:flex; gap:8px; margin-left:auto; align-items:center; }
.pill{ border:1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.04); padding:6px 10px; border-radius:999px; color:#cfd8ef; font-size:12px; }
.pill.open{ border-color:#60a5fa33; }
.pill.working{ border-color:#f59e0b33; }
.pill.won{ border-color:#22c55e33; }
.pill.lost{ border-color:#ef444433; }
.pill.closed{ border-color:#94a3b833; }
.new24{ display:flex; align-items:center; gap:6px; border:1px solid #3b82f6; color:#cfe1ff; padding:6px 10px; border-radius:999px; background:#1e3a8a; font-weight:700; }
.new24 svg{ width:16px; height:16px; }
.new24.pulse{ box-shadow:0 0 0 0 rgba(59,130,246,.6); animation:pulse 1.6s infinite; }
@keyframes pulse{ 70%{ box-shadow:0 0 0 10px rgba(59,130,246,0);} 100%{ box-shadow:0 0 0 0 rgba(59,130,246,0);} }

.board{ display:grid; gap:10px; overflow:auto; }
.column{ background:#0f172a; border:1px solid rgba(255,255,255,.08); border-radius:12px; padding:10px; min-width: 260px; }
.col-header{ display:flex; align-items:center; gap:8px; font-weight:700; margin-bottom:8px; }
.dot{ width:10px; height:10px; border-radius:999px; display:inline-block; }
.qty{ margin-left:auto; color:#94a3b8; font-size:12px; }

.card{ background:#111827; border:1px solid #1e293b; border-radius:12px; padding:10px; margin:8px 0; cursor:pointer; position:relative; }
.card-top{ display:flex; align-items:center; gap:8px; }
.grab{
  width:28px; height:28px; border-radius:8px; border:1px solid rgba(255,255,255,.08);
  background: rgba(255,255,255,.04); color:#cbd5e1; display:grid; place-items:center;
  cursor:grab; flex:0 0 auto;
}
.grab:active{ cursor:grabbing; }
.grab svg{ width:16px; height:16px; }

.card-title{ display:flex; align-items:center; gap:8px; }
.card-title .name{ font-weight:700; color:#e7eaf3; }
.status{ font-size:10px; color:#0b1220; font-weight:800; padding:2px 8px; border-radius:999px; text-transform:uppercase; }

.small{ font-size:12px; }
.muted{ color:#94a3b8; }
.notes{ margin-top:6px; color:#d1d5db; font-size:12px; }

.snippet{ margin-top:6px; display:flex; gap:6px; align-items:flex-start; }
.snippet .label{ color:#94a3b8; font-size:12px; flex:0 0 auto; }
.snippet .clip{ color:#d1d5db; font-size:12px; }

.actions{ display:flex; gap:6px; margin-top:8px; }
.mini{ width:32px; height:32px; border-radius:10px; border:1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.04); color:#cbd5e1; display:grid; place-items:center; }
.mini svg{ width:16px; height:16px; }
.mini.ok{ color:#22c55e; }
.mini.warn{ color:#ef4444; }

.btn-open{
  display:block; width:100%; margin-top:8px; text-align:center; text-decoration:none;
  background:#3b82f6; border:1px solid #2563eb; color:#fff; padding:8px 12px; border-radius:10px; font-weight:800;
}
.btn-open:hover{ background:#2563eb; }

.empty{ color:#94a3b8; font-size:12px; padding:10px; text-align:center; }

@media (max-width: 1200px){ .board{ grid-template-columns: repeat(1, minmax(260px, 1fr));} }
`;
