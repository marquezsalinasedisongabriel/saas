// src/modules/appointments/pages/AppointmentCreatePage.jsx
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { createAppointment } from "../api/appointmentsApi";
import AppointmentForm from "../components/AppointmentForm";

export default function AppointmentCreatePage() {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  async function handleSubmit(payload) {
    try {
      setSubmitting(true);
      setError("");
      const appt = await createAppointment({
        ...payload,
        created_by_user_id: 1, // conectar con auth real
      });
      navigate(`/appointments/${appt.id}`);
    } catch (e) {
      setError(e.message || "No se pudo crear la cita.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-4">
      <div className="flex justify-between items-center gap-3 flex-wrap">
        <div>
          <div className="page-title">Nueva cita</div>
          <p className="text-xs text-[color:var(--muted)]">
            Completa los datos del paciente, recurso y horario para registrar la cita.
          </p>
        </div>
      </div>

      <section className="card section">
        {error && (
          <div className="text-xs text-red-600 border border-red-300 rounded p-2 mb-3">
            {error}
          </div>
        )}

        <AppointmentForm onSubmit={handleSubmit} submitting={submitting} />
      </section>
    </div>
  );
}
