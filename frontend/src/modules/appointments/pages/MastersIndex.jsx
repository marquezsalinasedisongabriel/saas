// src/pages/MastersIndex.jsx
import { Link } from "react-router-dom";

export default function MastersIndex() {
  const masters = [
    { to: "/masters/services", label: "Servicios" },
    { to: "/masters/locations", label: "Ubicaciones" },
    { to: "/masters/resources", label: "Recursos" },
    { to: "/masters/reasons", label: "Motivos de cita" },
    { to: "/masters/schedule-rules", label: "Reglas de horario" },
    { to: "/masters/schedule-blackouts", label: "Bloqueos de agenda" },
    { to: "/masters/channels", label: "Canales" },
  ];

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-xl font-semibold">Maestros (Appointments)</h1>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {masters.map(m => (
          <Link key={m.to} to={m.to} className="card p-3 hover:shadow">
            <div className="font-semibold">{m.label}</div>
            <div className="text-xs text-[color:var(--muted)]">Administrar {m.label.toLowerCase()}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
