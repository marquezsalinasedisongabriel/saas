// src/modules/appointments/pages/AppointmentAvailabilityPage.jsx
import { useState } from "react";
import { getAvailability } from "../api/appointmentsApi";
import AvailabilityViewer from "../components/AvailabilityViewer";

export default function AppointmentAvailabilityPage() {
  const [resourceId, setResourceId] = useState("");
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    try {
      setLoading(true);
      setError("");
      const data = await getAvailability({ resource_id: resourceId, date });
      setSlots(data);
    } catch (e) {
      setError(e.message || "No se pudo cargar la disponibilidad.");
      setSlots([]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="p-4 max-w-3xl mx-auto space-y-4">
      {/* Header */}
      <div>
        <div className="page-title">Disponibilidad por recurso</div>
        <p className="text-xs text-[color:var(--muted)]">
          Consulta los slots disponibles para un profesional, sala o equipo en una fecha específica.
        </p>
      </div>

      {/* Formulario */}
      <section className="card section space-y-3">
        <h3 className="m-0 text-sm font-semibold">Buscar disponibilidad</h3>
        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className="block text-[10px] font-semibold uppercase mb-1">
              ID Recurso
            </label>
            <input
              type="number"
              value={resourceId}
              onChange={(e) => setResourceId(e.target.value)}
              className="input w-32"
              placeholder="Ej. 5"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase mb-1">
              Fecha
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="input"
            />
          </div>
          <button
            onClick={load}
            disabled={!resourceId || !date || loading}
            className="btn disabled:opacity-60"
          >
            {loading ? "Buscando..." : "Ver slots"}
          </button>
        </div>

        {error && (
          <div className="text-xs text-red-600 border border-red-300 rounded p-2">
            {error}
          </div>
        )}
      </section>

      {/* Resultado */}
      <section className="card section">
        <h3 className="m-0 mb-2 text-sm font-semibold">Resultados</h3>
        <AvailabilityViewer
          slots={slots}
          loading={loading}
          onPick={(s) => {
            // aquí luego puedes redirigir a creación de cita con ese slot preseleccionado
            alert(`Slot seleccionado: ${s.start} - ${s.end}`);
          }}
        />
        {!loading && !error && slots?.length === 0 && (
          <div className="mt-2 text-xs text-[color:var(--muted)]">
            No hay disponibilidad para los parámetros seleccionados.
          </div>
        )}
      </section>
    </div>
  );
}
