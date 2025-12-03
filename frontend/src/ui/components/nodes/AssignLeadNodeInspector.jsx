import React, { useEffect, useMemo, useState } from "react";
import { FS } from "../../flowStyles.js";
import api from "../../../auth/api"; // <-- ajusta si tu API helper está en otro lugar

export default function AssignLeadNodeInspector({ data = {}, onChange }) {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");

  const assignee = data.assignee || "";     // id
  const message  = data.message  || "";

  const upd = (patch) => onChange({ ...data, ...patch });

  useEffect(() => {
    let alive = true;
    const fetchUsers = async () => {
      try {
        setLoading(true);
        setError("");
        // requiere ADMIN por tu middleware requireAdmin
        const res = await api.get("/users"); // asegúrate de tener token admin
        if (!alive) return;
        const list = (res?.data?.rows || []).map(u => ({
          id: String(u.id),
          name: u.name,
          email: u.email,
          role: u.role,
        }));
        setRows(list);
      } catch (e) {
        if (!alive) return;
        setError(e?.response?.data?.error || e.message || "Error cargando usuarios");
      } finally {
        if (alive) setLoading(false);
      }
    };
    fetchUsers();
    return () => { alive = false; };
  }, []);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter(u =>
      u.name?.toLowerCase().includes(term) ||
      u.email?.toLowerCase().includes(term) ||
      u.role?.toLowerCase().includes(term) ||
      String(u.id) === term
    );
  }, [rows, q]);

  return (
    <div style={FS.card}>
      <h4>Asignar Responsable</h4>

      <label>Buscar usuario:</label>
      <input
        style={FS.input}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="nombre, email, rol o ID…"
      />

      <label style={{ marginTop: 8 }}>Seleccionar responsable:</label>
      <select
        style={FS.input}
        value={assignee}
        onChange={(e) => {
          const id = e.target.value;
          const user = rows.find(r => String(r.id) === String(id));
          upd({
            assignee: id,
            assignee_name: user?.name || "",
            assignee_email: user?.email || "",
            assignee_role: user?.role || "",
          });
        }}
        disabled={loading || !!error}
      >
        <option value="">{loading ? "Cargando…" : error ? `Error: ${error}` : "— Selecciona —"}</option>
        {filtered.map(u => (
          <option key={u.id} value={u.id}>{u.name} · {u.email} · {u.role}</option>
        ))}
      </select>

      <label style={{ marginTop: 8 }}>Mensaje (opcional):</label>
      <textarea
        rows={3}
        style={FS.textarea}
        value={message}
        onChange={(e) => upd({ message: e.target.value })}
        placeholder="Notas para el responsable…"
      />

      {assignee && (
        <div style={{ marginTop: 10, opacity: .8, fontSize: 12 }}>
          Asignado a: <b>{data.assignee_name || assignee}</b> ({data.assignee_email || "s/email"}) — rol {data.assignee_role || "agent"}
        </div>
      )}
    </div>
  );
}
