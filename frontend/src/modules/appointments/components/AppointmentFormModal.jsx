import { useEffect, useState } from "react";
import PropTypes from "prop-types";

export default function AppointmentFormModal({
  open,
  mode = "create", // "create" | "edit"
  initialData,
  onClose,
  onSubmit,
  submitting = false,
}) {
  const [form, setForm] = useState({
    patient_name: "",
    service_name: "",
    status: "pending",
    start_at: "",
    end_at: "",
    notes: "",
  });

  const parseToInputValue = (v) => {
    if (!v && v !== 0) return "";
    if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 16);
    if (typeof v === "number") {
      const d = new Date(v);
      return !isNaN(d) ? d.toISOString().slice(0, 16) : "";
    }
    if (typeof v === "string") {
      if (v.includes("T")) return v.slice(0, 16);
      const d = new Date(v);
      return !isNaN(d) ? d.toISOString().slice(0, 16) : "";
    }
    return "";
  };

  useEffect(() => {
    if (!open) return;

    if (mode === "edit" && initialData) {
      setForm({
        patient_name: initialData.patient_name || initialData.client_name || "",
        service_name: initialData.service_name || initialData.title || "",
        status: initialData.status || "pending",
        start_at: parseToInputValue(initialData.start_at ?? initialData.start),
        end_at: parseToInputValue(initialData.end_at ?? initialData.end),
        notes: initialData.notes || "",
      });
    } else if (mode === "create" && initialData) {
      setForm((prev) => ({
        ...prev,
        start_at: parseToInputValue(initialData.start ?? initialData.start_at),
        end_at: parseToInputValue(initialData.end ?? initialData.end_at),
      }));
    } else {
      setForm({
        patient_name: "",
        service_name: "",
        status: "pending",
        start_at: "",
        end_at: "",
        notes: "",
      });
    }
  }, [open, mode, initialData]);

  if (!open) return null;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!onSubmit) return;
    await onSubmit({
      ...form,
    });
  };

  return (
    // Fondo oscuro
    <div className="fixed inset-0 z-50 flex">
      <div
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
        aria-hidden
      />

      {/* Slide-over panel (desde la derecha) */}
      <aside
        className="relative ml-auto w-full max-w-[420px] h-full bg-[#020817] border-l border-gray-800 shadow-2xl p-4 transform transition-transform duration-300"
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold">
            {mode === "create" ? "Nueva cita" : "Editar cita"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-gray-400 hover:text-white"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-[9px] text-gray-400 mb-1">
              Paciente / Cliente
            </label>
            <input
              type="text"
              name="patient_name"
              value={form.patient_name}
              onChange={handleChange}
              required
              className="w-full px-2 py-2 text-sm rounded bg-[#020817] border border-gray-700 focus:outline-none focus:border-[color:var(--accent,#3b82f6)]"
            />
          </div>

          <div>
            <label className="block text-[9px] text-gray-400 mb-1">
              Servicio / Motivo
            </label>
            <input
              type="text"
              name="service_name"
              value={form.service_name}
              onChange={handleChange}
              className="w-full px-2 py-2 text-sm rounded bg-[#020817] border border-gray-700 focus:outline-none focus:border-[color:var(--accent,#3b82f6)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[9px] text-gray-400 mb-1">Inicio</label>
              <input
                type="datetime-local"
                name="start_at"
                value={form.start_at}
                onChange={handleChange}
                required
                className="w-full px-2 py-2 text-sm rounded bg-[#020817] border border-gray-700 focus:outline-none focus:border-[color:var(--accent,#3b82f6)]"
              />
            </div>
            <div>
              <label className="block text-[9px] text-gray-400 mb-1">Fin</label>
              <input
                type="datetime-local"
                name="end_at"
                value={form.end_at}
                onChange={handleChange}
                className="w-full px-2 py-2 text-sm rounded bg-[#020817] border border-gray-700 focus:outline-none focus:border-[color:var(--accent,#3b82f6)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[9px] text-gray-400 mb-1">Estado</label>
            <select
              name="status"
              value={form.status}
              onChange={handleChange}
              className="w-full px-2 py-2 text-sm rounded bg-[#020817] border border-gray-700 focus:outline-none focus:border-[color:var(--accent,#3b82f6)]"
            >
              <option value="pending">Pendiente</option>
              <option value="confirmed">Confirmada</option>
              <option value="cancelled">Cancelada</option>
            </select>
          </div>

          <div>
            <label className="block text-[9px] text-gray-400 mb-1">Notas</label>
            <textarea
              name="notes"
              value={form.notes}
              onChange={handleChange}
              rows={4}
              className="w-full px-2 py-2 text-sm rounded bg-[#020817] border border-gray-700 focus:outline-none focus:border-[color:var(--accent,#3b82f6)] resize-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 text-sm rounded-md border border-gray-600 text-gray-300 hover:bg-gray-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm rounded-md bg-[color:var(--accent,#3b82f6)] text-white hover:opacity-90 disabled:opacity-60"
            >
              {submitting ? (mode === "create" ? "Creando..." : "Guardando...") : (mode === "create" ? "Crear cita" : "Guardar cambios")}
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}

AppointmentFormModal.propTypes = {
  open: PropTypes.bool.isRequired,
  mode: PropTypes.oneOf(["create", "edit"]),
  initialData: PropTypes.object,
  onClose: PropTypes.func.isRequired,
  onSubmit: PropTypes.func.isRequired,
  submitting: PropTypes.bool,
};
