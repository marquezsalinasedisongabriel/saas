// src/modules/masters/ServiceFormModal.jsx
import { useEffect, useState } from "react";
import PropTypes from "prop-types";

export default function ServiceFormModal({ open, mode="create", initialData=null, onClose, onSubmit, submitting=false }) {
  const [form, setForm] = useState({
    name: "",
    code: "",
    default_duration_min: 30,
    base_price: 0,
    requires_approval: 0,
    requires_room: 0,
    meta_json: "",
    is_active: 1
  });

  useEffect(() => {
    if (!open) return;
    if (mode === "edit" && initialData) {
      setForm({
        name: initialData.name || "",
        code: initialData.code || "",
        default_duration_min: initialData.default_duration_min || 30,
        base_price: initialData.base_price || 0,
        requires_approval: initialData.requires_approval ? 1 : 0,
        requires_room: initialData.requires_room ? 1 : 0,
        meta_json: initialData.meta_json ? JSON.stringify(initialData.meta_json, null, 2) : "",
        is_active: initialData.is_active ? 1 : 0
      });
    } else {
      setForm({
        name: "",
        code: "",
        default_duration_min: 30,
        base_price: 0,
        requires_approval: 0,
        requires_room: 0,
        meta_json: "",
        is_active: 1
      });
    }
  }, [open, mode, initialData]);

  if (!open) return null;

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    if (type === "checkbox") {
      setForm(prev => ({ ...prev, [name]: checked ? 1 : 0 }));
    } else {
      setForm(prev => ({ ...prev, [name]: value }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!onSubmit) return;
    // intentar parsear meta_json
    let meta = null;
    if (form.meta_json && form.meta_json.trim()) {
      try { meta = JSON.parse(form.meta_json); } catch (err) { return alert("meta_json inválido"); }
    }
    const payload = {
      name: form.name,
      code: form.code || null,
      default_duration_min: Number(form.default_duration_min) || 30,
      base_price: Number(form.base_price) || 0,
      requires_approval: form.requires_approval ? 1 : 0,
      requires_room: form.requires_room ? 1 : 0,
      meta_json: meta ? meta : null,
      is_active: form.is_active ? 1 : 0
    };
    await onSubmit(payload);
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <aside className="relative ml-auto w-full max-w-[520px] h-full bg-[#020817] border-l border-gray-800 shadow-2xl p-4 overflow-auto">
        <div className="flex justify-between items-center mb-3">
          <h3 className="text-sm font-semibold">{mode === "create" ? "Nuevo servicio" : "Editar servicio"}</h3>
          <button onClick={onClose} className="text-xs text-gray-400">✕</button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="text-xs text-gray-400 block mb-1">Nombre</label>
            <input name="name" value={form.name} onChange={handleChange} required className="w-full px-2 py-2 rounded bg-[#020817] border border-gray-700" />
          </div>

          <div>
            <label className="text-xs text-gray-400 block mb-1">Código</label>
            <input name="code" value={form.code} onChange={handleChange} className="w-full px-2 py-2 rounded bg-[#020817] border border-gray-700" />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-xs text-gray-400 block mb-1">Duración (min)</label>
              <input name="default_duration_min" type="number" value={form.default_duration_min} onChange={handleChange} className="w-full px-2 py-2 rounded bg-[#020817] border border-gray-700" />
            </div>
            <div>
              <label className="text-xs text-gray-400 block mb-1">Precio</label>
              <input name="base_price" type="number" step="0.01" value={form.base_price} onChange={handleChange} className="w-full px-2 py-2 rounded bg-[#020817] border border-gray-700" />
            </div>
            <div>
              <label className="text-xs text-gray-400 block mb-1">Activo</label>
              <select name="is_active" value={form.is_active} onChange={handleChange} className="w-full px-2 py-2 rounded bg-[#020817] border border-gray-700">
                <option value={1}>Sí</option>
                <option value={0}>No</option>
              </select>
            </div>
          </div>

          <div className="flex gap-3 items-center">
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" name="requires_approval" checked={!!form.requires_approval} onChange={handleChange} />
              Requiere aprobación
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" name="requires_room" checked={!!form.requires_room} onChange={handleChange} />
              Requiere sala
            </label>
          </div>

          <div>
            <label className="text-xs text-gray-400 block mb-1">Meta JSON (opcional)</label>
            <textarea name="meta_json" value={form.meta_json} onChange={handleChange} rows={6} className="w-full px-2 py-2 rounded bg-[#020817] border border-gray-700 font-mono text-[12px]" />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-3 py-2 rounded border border-gray-600">Cancelar</button>
            <button type="submit" disabled={submitting} className="px-4 py-2 rounded bg-[color:var(--accent,#3b82f6)] text-white">
              {submitting ? "Guardando..." : (mode === "create" ? "Crear" : "Guardar")}
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}

ServiceFormModal.propTypes = {
  open: PropTypes.bool,
  mode: PropTypes.oneOf(["create","edit"]),
  initialData: PropTypes.object,
  onClose: PropTypes.func,
  onSubmit: PropTypes.func,
  submitting: PropTypes.bool
};
