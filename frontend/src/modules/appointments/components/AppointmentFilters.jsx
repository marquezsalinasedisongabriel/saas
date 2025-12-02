// src/modules/appointments/components/AppointmentFilters.jsx
import { useState } from "react";

export default function AppointmentFilters({ onChange }) {
  const [filters, setFilters] = useState({
    from: "",
    to: "",
    status: "",
    resource_id: "",
    subject_contact_id: "",
    location_id: "",
  });

  function handleChange(e) {
    const { name, value } = e.target;
    const next = { ...filters, [name]: value };
    setFilters(next);
    onChange && onChange(next);
  }

  return (
    <div className="flex flex-wrap gap-3 items-end mb-4">
      <div>
        <label className="block text-xs font-semibold">Desde</label>
        <input
          type="datetime-local"
          name="from"
          value={filters.from}
          onChange={handleChange}
          className="border rounded px-2 py-1 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs font-semibold">Hasta</label>
        <input
          type="datetime-local"
          name="to"
          value={filters.to}
          onChange={handleChange}
          className="border rounded px-2 py-1 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs font-semibold">Estado</label>
        <select
          name="status"
          value={filters.status}
          onChange={handleChange}
          className="border rounded px-2 py-1 text-sm"
        >
          <option value="">Todos</option>
          <option value="pending_approval">Pendiente</option>
          <option value="confirmed">Confirmada</option>
          <option value="canceled">Cancelada</option>
        </select>
      </div>
      <div>
        <label className="block text-xs font-semibold">Recurso</label>
        <input
          type="number"
          name="resource_id"
          value={filters.resource_id}
          onChange={handleChange}
          className="border rounded px-2 py-1 text-sm w-24"
        />
      </div>
      <div>
        <label className="block text-xs font-semibold">Paciente (ID)</label>
        <input
          type="number"
          name="subject_contact_id"
          value={filters.subject_contact_id}
          onChange={handleChange}
          className="border rounded px-2 py-1 text-sm w-24"
        />
      </div>
      <div>
        <label className="block text-xs font-semibold">Local</label>
        <input
          type="number"
          name="location_id"
          value={filters.location_id}
          onChange={handleChange}
          className="border rounded px-2 py-1 text-sm w-24"
        />
      </div>
    </div>
  );
}
