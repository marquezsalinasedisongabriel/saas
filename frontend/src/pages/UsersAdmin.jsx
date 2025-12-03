// src/pages/UsersAdmin.jsx
import { useEffect, useState, useRef } from "react";
import api from "../auth/api";
import { useAuth } from "../auth/AuthContext";

export default function UsersAdmin() {
  const { user } = useAuth();

  // lista de usuarios
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);

  // alta usuario
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "operativo" });
  const [creating, setCreating] = useState(false);

  // drawer de asignación
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selected, setSelected] = useState(null); // usuario seleccionado
  const [accLoading, setAccLoading] = useState(false);
  const [accRows, setAccRows] = useState([]); // [{id,label,provider,status,assigned,user_role}]
  const [accQuery, setAccQuery] = useState("");
  const [savingAssign, setSavingAssign] = useState(false);
  const drawerRef = useRef(null);

  useEffect(() => { fetchUsers(); }, []);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/users");
      setRows(data?.rows || []);
    } catch (e) {
      alert(e?.response?.data?.error || "No se pudo cargar usuarios");
    } finally {
      setLoading(false);
    }
  };

  const createUser = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim() || !form.password.trim()) {
      alert("Completa nombre, email y contraseña");
      return;
    }
    setCreating(true);
    try {
      await api.post("/users", form);
      setForm({ name: "", email: "", password: "", role: "operativo" });
      fetchUsers();
    } catch (e) {
      alert(e?.response?.data?.error || "Error al crear usuario");
    } finally {
      setCreating(false);
    }
  };

  const remove = async (id) => {
    if (!window.confirm("¿Eliminar usuario?")) return;
    try {
      await api.delete(`/users/${id}`);
      if (selected?.id === id) closeDrawer();
      fetchUsers();
    } catch (e) {
      alert(e?.response?.data?.error || "Error al eliminar");
    }
  };

  // --- Drawer: asignación de cuentas
  const openAssign = async (u) => {
    setSelected(u);
    setDrawerOpen(true);
    setAccQuery("");
    setAccLoading(true);
    try {
      const { data } = await api.get(`/users/${u.id}/accounts`);
      const list = (data?.accounts || []).map(a => ({
        id: a.id,
        label: a.label,
        provider: a.provider,
        status: a.status,
        assigned: !!a.assigned,
        user_role: a.user_role || "agent",
      }));
      setAccRows(list);
    } catch (e) {
      alert(e?.response?.data?.error || "No se pudo cargar las cuentas del usuario");
      setAccRows([]);
    } finally {
      setAccLoading(false);
    }
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    setSelected(null);
    setAccRows([]);
    setAccQuery("");
    setSavingAssign(false);
  };

  // cierre con ESC / click en backdrop
  useEffect(() => {
    const onKey = (ev) => { if (ev.key === "Escape") closeDrawer(); };
    if (drawerOpen) window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const toggleAcc = (id, checked) => {
    setAccRows(arr => arr.map(a => a.id === id ? { ...a, assigned: checked } : a));
  };
  const changeAccRole = (id, role) => {
    setAccRows(arr => arr.map(a => a.id === id ? { ...a, user_role: role } : a));
  };
  const selectAll = (checked) => {
    setAccRows(arr => arr.map(a => ({ ...a, assigned: checked })));
  };
  const saveAssignments = async () => {
    if (!selected) return;
    setSavingAssign(true);
    try {
      const assignments = accRows
        .filter(a => a.assigned)
        .map(a => ({ wa_account_id: a.id, role: a.user_role || "agent" }));
      await api.post(`/users/${selected.id}/accounts`, { assignments });
      setSavingAssign(false);
      closeDrawer();
    } catch (e) {
      setSavingAssign(false);
      alert(e?.response?.data?.error || "No se pudo guardar asignaciones");
    }
  };

  const prettyChip = (text, tone = "muted") => {
    const bg =
      tone === "ok" ? "rgba(34,197,94,.15)" :
      tone === "warn" ? "rgba(244,63,94,.15)" :
      "rgba(148,163,184,.20)";
    const fg =
      tone === "ok" ? "#16a34a" :
      tone === "warn" ? "#ef4444" :
      "#94a3b8";
    return (
      <span style={{
        background: bg, color: fg, fontSize: 12, borderRadius: 999,
        padding: "2px 8px", fontWeight: 600, display: "inline-block"
      }}>
        {text}
      </span>
    );
  };

  const filteredAccs = accRows.filter(a => {
    const q = accQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      a.label.toLowerCase().includes(q) ||
      a.provider.toLowerCase().includes(q) ||
      String(a.id).includes(q)
    );
  });

  if (user?.role !== "admin") return <div className="section">Solo administradores.</div>;

  return (
    <>
      <div className="page" style={{ display: "grid", gridTemplateColumns: "1fr", gap: 16 }}>
        <div className="card section" style={{ display: "grid", gap: 12, maxWidth: 680 }}>
          <h2 style={{ margin: 0 }}>Usuarios</h2>
          <form onSubmit={createUser} style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(220px,1fr))" }}>
            <label>Nombre
              <input className="input" value={form.name} onChange={e=>setForm({...form, name:e.target.value})} />
            </label>
            <label>Email
              <input className="input" value={form.email} onChange={e=>setForm({...form, email:e.target.value})} />
            </label>
            <label>Contraseña
              <input className="input" type="password" value={form.password} onChange={e=>setForm({...form, password:e.target.value})} />
            </label>
            <label>Rol
              <select className="input" value={form.role} onChange={e=>setForm({...form, role:e.target.value})}>
                <option value="operativo">Operativo</option>
                <option value="admin">Administrador</option>
              </select>
            </label>
            <div style={{ display: "flex", alignItems: "end" }}>
              <button className="btn btn-primary" disabled={creating}>
                {creating ? "Creando..." : "Crear usuario"}
              </button>
            </div>
          </form>
        </div>

        <div className="card section">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <h3 style={{ margin: 0 }}>Listado</h3>
            {loading && <span style={{ fontSize: 12, opacity: .8 }}>Cargando…</span>}
          </div>

          <div style={{ overflowX: "auto", marginTop: 10 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>ID</th><th>Nombre</th><th>Email</th><th>Rol</th><th>Creado</th><th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    <td>{r.name}</td>
                    <td>{r.email}</td>
                    <td>{r.role}</td>
                    <td>{r.created_at?.replace('T',' ').slice(0,19)}</td>
                    <td style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                      <button className="btn" onClick={() => openAssign(r)}>Asignar canales</button>
                      {user?.id !== r.id && (
                        <button className="btn btn-danger" onClick={() => remove(r.id)}>Eliminar</button>
                      )}
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={6}>Sin usuarios.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Drawer lateral */}
      {drawerOpen && (
        <>
          {/* Backdrop */}
          <div
            onClick={closeDrawer}
            style={{
              position: "fixed", inset: 0, background: "rgba(0,0,0,.35)",
              backdropFilter: "blur(2px)", zIndex: 40
            }}
          />
          {/* Panel */}
          <div
            ref={drawerRef}
            style={{
              position: "fixed",
              right: 0, top: 0, bottom: 0,
              width: "min(560px, 100vw)",
              background: "var(--bg, #0b1220)",
              color: "#eef2ff",
              boxShadow: "-6px 0 24px rgba(0,0,0,.35)",
              zIndex: 50,
              display: "grid",
              gridTemplateRows: "auto auto 1fr auto",
              animation: "slideIn .18s ease-out",
            }}
          >
            {/* Header */}
            <div style={{ padding: "16px 18px", borderBottom: "1px solid rgba(255,255,255,.08)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontSize: 14, opacity:.9 }}>Asignación de canales</div>
                <div style={{ fontWeight: 700, fontSize: 18 }}>
                  {selected?.name} <span style={{ opacity:.75, fontWeight: 500 }}>· {selected?.email}</span>
                </div>
              </div>
              <button className="btn btn-muted" onClick={closeDrawer}>Cerrar</button>
            </div>

            {/* Toolbar */}
            <div style={{ padding: "12px 18px", borderBottom: "1px solid rgba(255,255,255,.06)", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <input
                className="input"
                placeholder="Buscar cuenta, proveedor o ID…"
                value={accQuery}
                onChange={(e)=>setAccQuery(e.target.value)}
                style={{ minWidth: 220 }}
              />
              <div style={{ flex: 1 }} />
              <button className="btn btn-muted" onClick={()=>selectAll(true)}>Seleccionar todo</button>
              <button className="btn btn-muted" onClick={()=>selectAll(false)}>Quitar todo</button>
            </div>

            {/* Lista */}
            <div style={{ overflowY: "auto", padding: 12 }}>
              {accLoading ? (
                <div className="card section">Cargando cuentas…</div>
              ) : filteredAccs.length === 0 ? (
                <div className="card section">Sin resultados.</div>
              ) : (
                <div style={{ display: "grid", gap: 10 }}>
                  {filteredAccs.map(a => (
                    <div
                      key={a.id}
                      className="card"
                      style={{
                        padding: 12,
                        display: "grid",
                        gridTemplateColumns: "auto 1fr auto",
                        gap: 12,
                        alignItems: "center",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={!!a.assigned}
                        onChange={(e)=>toggleAcc(a.id, e.target.checked)}
                      />

                      <div style={{ display: "grid", gap: 2 }}>
                        <div style={{ fontWeight: 700 }}>{a.label}</div>
                        <div style={{ fontSize: 12, opacity: .85, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <span>ID #{a.id}</span>
                          <span>·</span>
                          <span>{a.provider}</span>
                          <span>·</span>
                          {prettyChip(a.status === "active" ? "Activa" : "Inactiva", a.status === "active" ? "ok" : "warn")}
                        </div>
                      </div>

                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <span style={{ fontSize: 12, opacity: .8 }}>Rol:</span>
                        <select
                          className="input"
                          value={a.user_role || "agent"}
                          onChange={(e)=>changeAccRole(a.id, e.target.value)}
                          disabled={!a.assigned}
                          style={{ minWidth: 140 }}
                        >
                          <option value="agent">Agente</option>
                          <option value="supervisor">Supervisor</option>
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer */}
            <div style={{ padding: "12px 18px", borderTop: "1px solid rgba(255,255,255,.08)", display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button className="btn btn-muted" onClick={closeDrawer}>Cancelar</button>
              <button className="btn btn-primary" onClick={saveAssignments} disabled={savingAssign || accLoading}>
                {savingAssign ? "Guardando…" : "Guardar"}
              </button>
            </div>
          </div>

          {/* animación simple */}
          <style>{`
            @keyframes slideIn { from { transform: translateX(12px); opacity:.0 } to { transform: translateX(0); opacity:1 } }
          `}</style>
        </>
      )}
    </>
  );
}
