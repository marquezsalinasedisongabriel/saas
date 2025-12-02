// src/modules/appointments/components/AppointmentList.jsx
import PropTypes from "prop-types";

function formatDateTime(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(); // ajústalo si necesitas formato específico
}

function StatusPill({ status }) {
  const s = (status || "sin_estado").toLowerCase();

  const label =
    s === "pending" || s === "pendiente"
      ? "Pendiente"
      : s === "confirmed" || s === "confirmada"
      ? "Confirmada"
      : s === "cancelled" || s === "cancelada"
      ? "Cancelada"
      : status || "Sin estado";

  const base =
    "inline-flex px-2 py-[2px] rounded-full text-[9px] font-medium";
  const cls =
    s === "confirmed" || s === "confirmada"
      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
      : s === "cancelled" || s === "cancelada"
      ? "bg-red-50 text-red-600 border border-red-200"
      : "bg-amber-50 text-amber-700 border border-amber-200";

  return <span className={`${base} ${cls}`}>{label}</span>;
}

StatusPill.propTypes = {
  status: PropTypes.any,
};

export default function AppointmentList({ items, onSelect }) {
  const list = Array.isArray(items) ? items : [];

  if (!list.length) {
    return (
      <div className="text-xs text-[color:var(--muted)]">
        No hay citas para mostrar con los criterios actuales.
      </div>
    );
  }

  return (
    <div className="overflow-auto max-h-[calc(100vh-260px)] border border-gray-200 rounded-md">
      <table className="w-full text-[10px] border-collapse">
        <thead className="bg-gray-50 text-[9px] uppercase tracking-wide text-gray-500">
          <tr>
            <th className="text-left px-2 py-1">Fecha / hora</th>
            <th className="text-left px-2 py-1">Cliente</th>
            <th className="text-left px-2 py-1">Servicio</th>
            <th className="text-left px-2 py-1">Estado</th>
            <th className="text-left px-2 py-1">Total</th>
            <th className="px-2 py-1"></th>
          </tr>
        </thead>
        <tbody>
          {list.map((a) => {
            const id = a.id ?? a.uuid ?? a._id ?? null;

            return (
              <tr
                key={id || `${a.start_at}-${a.client_name}-${Math.random()}`}
                className="border-t hover:bg-gray-50 transition-colors cursor-pointer"
                onClick={() => onSelect && onSelect(a)}
              >
                <td className="px-2 py-1 align-top">
                  <div className="font-medium text-[10px] text-gray-800">
                    {formatDateTime(a.start_at || a.date)}
                  </div>
                  {a.end_at && (
                    <div className="text-[8px] text-gray-500">
                      hasta {formatDateTime(a.end_at)}
                    </div>
                  )}
                </td>

                <td className="px-2 py-1 align-top">
                  <div className="text-[10px] text-gray-800">
                    {a.client_name || a.customer_name || "-"}
                  </div>
                  {(a.client_phone || a.phone) && (
                    <div className="text-[8px] text-gray-500">
                      {a.client_phone || a.phone}
                    </div>
                  )}
                </td>

                <td className="px-2 py-1 align-top">
                  <div className="text-[9px] text-gray-700 line-clamp-2">
                    {a.service_name || a.title || a.description || "—"}
                  </div>
                </td>

                <td className="px-2 py-1 align-top">
                  <StatusPill status={a.status} />
                </td>

                <td className="px-2 py-1 align-top text-right">
                  <div className="text-[9px] text-gray-800">
                    {a.total
                      ? `$${Number(a.total).toFixed(2)}`
                      : a.price
                      ? `$${Number(a.price).toFixed(2)}`
                      : "—"}
                  </div>
                </td>

                <td className="px-2 py-1 align-top text-right">
                  <button
                    type="button"
                    className="px-2 py-[2px] text-[8px] rounded bg-[color:var(--primary)] text-white hover:opacity-90"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect && onSelect(a);
                    }}
                  >
                    Ver
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

AppointmentList.propTypes = {
  items: PropTypes.any,
  onSelect: PropTypes.func,
};
