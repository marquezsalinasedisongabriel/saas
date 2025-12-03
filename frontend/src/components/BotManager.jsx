// src/components/BotManager.jsx
import { useEffect, useState } from "react";
import { botsApi } from "../lib/botsApi";

export default function BotManager() {
    const [rows, setRows] = useState([]);
    const [busy, setBusy] = useState(false);
    const [form, setForm] = useState({
        id: null, name: "", kind: "n8n",
        base_url: "https://acme.flow.platinumtics.com",
        webhook_path: "/webhook/whatsapp-ayuda",
        auth_type: "basic", basic_user: "admin", basic_pass: "", bearer_token: "",
        is_active: true
    });

    const load = async () => setRows(await botsApi.list());
    useEffect(() => { load(); }, []);

    const save = async () => {
        if (!form.name.trim()) return alert("Nombre requerido");
        setBusy(true);
        try {
            if (form.id) await botsApi.update(form.id, form);
            else await botsApi.create(form);
            await load();
            setForm({ id: null, name: "", kind: "n8n", base_url: "", webhook_path: "", auth_type: "basic", basic_user: "", basic_pass: "", bearer_token: "", is_active: true });
            alert("Guardado");
        } catch (e) {
            alert(e?.response?.data?.error || "Error guardando");
        } finally { setBusy(false); }
    };

    const remove = async (id) => {
        if (!window.confirm("¿Eliminar bot?")) return;  // ← antes era: confirm(...)
        setBusy(true);
        try {
            await botsApi.remove(id);
            await load();
        } finally {
            setBusy(false);
        }
    };

    const test = async (id) => {
        const r = await botsApi.test(id, { from: "593000000000", text: "hola", channel: "ui-test" });
        alert(`status=${r.status}\n${JSON.stringify(r.data).slice(0, 400)}`);
    };

    return (
        <section className="card section" style={{ maxWidth: 980, marginTop: 24 }}>
            <h3 style={{ marginTop: 0 }}>Bots</h3>

            <div className="card" style={{ padding: 12, marginBottom: 12, display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(240px,1fr))" }}>
                <input className="input" placeholder="Nombre del bot"
                    value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
                <select className="input" value={form.kind} onChange={e => setForm(f => ({ ...f, kind: e.target.value }))}>
                    <option value="n8n">n8n (webhook)</option>
                    <option value="http">HTTP genérico</option>
                </select>
                <input className="input" placeholder="Base URL" value={form.base_url}
                    onChange={e => setForm(f => ({ ...f, base_url: e.target.value }))} />
                <input className="input" placeholder="/webhook/whatsapp-ayuda" value={form.webhook_path}
                    onChange={e => setForm(f => ({ ...f, webhook_path: e.target.value }))} />
                <select className="input" value={form.auth_type} onChange={e => setForm(f => ({ ...f, auth_type: e.target.value }))}>
                    <option value="none">Sin auth</option>
                    <option value="basic">Basic</option>
                    <option value="bearer">Bearer</option>
                </select>

                {form.auth_type === "basic" && (
                    <>
                        <input className="input" placeholder="Usuario" value={form.basic_user}
                            onChange={e => setForm(f => ({ ...f, basic_user: e.target.value }))} />
                        <input className="input" placeholder="Password" value={form.basic_pass}
                            onChange={e => setForm(f => ({ ...f, basic_pass: e.target.value }))} />
                    </>
                )}
                {form.auth_type === "bearer" && (
                    <input className="input" placeholder="Bearer token" value={form.bearer_token}
                        onChange={e => setForm(f => ({ ...f, bearer_token: e.target.value }))} />
                )}

                <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <input type="checkbox" checked={!!form.is_active}
                        onChange={e => setForm(f => ({ ...f, is_active: e.target.checked }))} />
                    Activo
                </label>

                <div style={{ display: "flex", gap: 8 }}>
                    <button className="btn" disabled={busy} onClick={save}>Guardar bot</button>
                    {form.id && (
                        <button className="btn btn-warn" disabled={busy} onClick={() => remove(form.id)}>Eliminar</button>
                    )}
                </div>
            </div>

            <div style={{ display: "grid", gap: 8 }}>
                {rows.map(b => (
                    <div key={b.id} className="card" style={{ padding: 12, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div>
                            <div style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 8 }}>
                                <span>{b.name}</span>
                                {!b.is_active && (
                                    <span style={{
                                        fontSize: 12, padding: "2px 6px", borderRadius: 999,
                                        background: "rgba(248,113,113,0.15)", border: "1px solid rgba(248,113,113,0.35)"
                                    }}>
                                        inactivo
                                    </span>
                                )}
                            </div>
                            <div style={{ fontSize: 12, opacity: .8 }}>{b.kind} · {b.base_url}{b.webhook_path || ""} · {b.auth_type}</div>
                        </div>
                        <div style={{ display: "flex", gap: 8 }}>
                            <button className="btn btn-muted" onClick={() => setForm({
                                id: b.id, name: b.name, kind: b.kind, base_url: b.base_url || "",
                                webhook_path: b.webhook_path || "", auth_type: b.auth_type || "none",
                                basic_user: b.basic_user || "", basic_pass: b.basic_pass || "",
                                bearer_token: b.bearer_token || "", is_active: !!b.is_active
                            })}>Editar</button>
                            <button className="btn" onClick={() => test(b.id)}>Probar webhook</button>
                        </div>
                    </div>
                ))}
            </div>
        </section>
    );
}
