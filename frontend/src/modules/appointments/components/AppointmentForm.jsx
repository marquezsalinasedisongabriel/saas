// src/modules/appointments/components/AppointmentForm.jsx
import { useState, useEffect } from "react";

const initialState = {
  start_at: "",
  end_at: "",
  timezone: "America/Guayaquil",
  location_id: "",
  subject_contact_id: "",
  service_id: "",
  notes: "",
  total_amount: "",
  requires_approval: true,
};

export default function AppointmentForm({ initialData, onSubmit, submitting }) {
  const [form, setForm] = useState(initialState);

  useEffect(() => {
    if (initialData) {
      setForm({
        ...initialState,
        ...initialData,
      });
    }
  }, [initialData]);

  function handleChange(e) {
    const { name, value, type, checked } = e.target;
    setForm((f) => ({
      ...f,
      [name]: type === "checkbox" ? checked : value,
    }));
  }

  function handleSubmit(e) {
    e.preventDefault();
    onSubmit &&
      onSubmit({
        ...form,
        location_id: form.location_id || null,
        subject_contact_id: form.subject_contact_id || null,
        service_id: form.service_id || null,
        total_amount: form.total_amount
          ? Number(form.total_amount)
          : undefined,
      });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold">Inicio *</label>
          <input
            type="datetime-local"
            name="start_at"
            value={form.start_at}
            onChange={handleChange}
            required
            className="border rounded px-2 py-1 text-sm w-full"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold">
            Fin (opcional: se calcula por servicio)
          </label>
          <input
            type="datetime-local"
            name="end_at"
            value={form.end_at || ""}
            onChange={handleChange}
            className="border rounded px-2 py-1 text-sm w-full"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold">ID Paciente</label>
          <input
            type="number"
            name="subject_contact_id"
            value={form.subject_contact_id || ""}
            onChange={handleChange}
            className="border rounded px-2 py-1 text-sm w-full"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold">Servicio</label>
          <input
            type="number"
            name="service_id"
            value={form.service_id || ""}
            onChange={handleChange}
            className="border rounded px-2 py-1 text-sm w-full"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold">Sede / Local</label>
          <input
            type="number"
            name="location_id"
            value={form.location_id || ""}
            onChange={handleChange}
            className="border rounded px-2 py-1 text-sm w-full"
          />
        </div>
        <div className="flex items-center gap-2 mt-5">
          <input
            id="requires_approval"
            type="checkbox"
            name="requires_approval"
            checked={!!form.requires_approval}
            onChange={handleChange}
          />
          <label
            htmlFor="requires_approval"
            className="text-xs font-semibold"
          >
            Requiere aprobación
          </label>
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold">Notas</label>
        <textarea
          name="notes"
          value={form.notes || ""}
          onChange={handleChange}
          className="border rounded px-2 py-1 text-sm w-full"
          rows={3}
        />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div>
          <label className="block text-xs font-semibold">
            Monto total (USD)
          </label>
          <input
            type="number"
            min="0"
            step="0.01"
            name="total_amount"
            value={form.total_amount || ""}
            onChange={handleChange}
            className="border rounded px-2 py-1 text-sm w-full"
          />
        </div>
      </div>

      <div className="pt-2">
        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2 rounded text-sm bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {submitting ? "Guardando..." : "Guardar cita"}
        </button>
      </div>
    </form>
  );
}
