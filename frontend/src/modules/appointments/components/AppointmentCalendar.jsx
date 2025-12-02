import { useMemo, useRef } from "react";
import PropTypes from "prop-types";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";

// Mapea tus citas a eventos de FullCalendar
function mapAppointmentsToEvents(items = []) {
  return items
    .filter((a) => a.start_at || a.date)
    .map((a) => {
      const id = String(a.id ?? a.uuid ?? a._id ?? Math.random());
      const start = a.start_at || a.date;
      const end = a.end_at || null;

      const title =
        a.patient_name ||
        a.subject_name ||
        a.client_name ||
        a.service_name ||
        a.title ||
        `Cita #${id}`;

      return {
        id,
        title,
        start,
        end,
        extendedProps: {
          _appointment: a,
          status: a.status || "",
        },
      };
    });
}

export default function AppointmentCalendar({
  items = [],
  onSelect,
  onCreate,
  onMove,
}) {
  const events = useMemo(() => mapAppointmentsToEvents(items), [items]);

  // --- double click detection ---
  const lastClickRef = useRef({ time: 0, slotTime: null });
  const DOUBLE_CLICK_MS = 450; // ajustar si hace falta

  const addMinutes = (date, minutes) => new Date(date.getTime() + minutes * 60 * 1000);

  // Para construir una fecha local a las 09:00 en vista month
  const buildDayWithHour = (date, hour = 9, minute = 0) => {
    const d = date instanceof Date ? date : new Date(date);
    const year = d.getFullYear();
    const month = d.getMonth();
    const day = d.getDate();
    return new Date(year, month, day, hour, minute, 0, 0);
  };

  const handleDateClick = (info) => {
    try {
      const clickedDate = info.date instanceof Date ? info.date : new Date(info.date);
  
      // Si la vista month no trae hora, construimos a las 09:00
      const start = info.dateStr && info.dateStr.includes("T")
        ? clickedDate
        : buildDayWithHour(clickedDate, 9, 0);
  
      const end = addMinutes(start, 30);
  
      const slotPayload = {
        date: clickedDate,
        dateStr: clickedDate.toISOString().slice(0, 10),
        start,
        end,
      };
  
      if (onCreate && typeof onCreate === "function") {
        onCreate(slotPayload);
      }
    } catch (err) {
      console.error("handleDateClick error:", err);
    }
  };

  // Clic en evento -> ver detalle
  const handleEventClick = (info) => {
    // intentamos obtener appointment desde extendedProps primero
    const appt =
      info.event.extendedProps?._appointment ||
      items.find((x) => String(x.id) === String(info.event.id));

    if (onSelect && appt) {
      onSelect(appt);
    }
  };

  // Drag & drop -> mover cita
  const handleEventDrop = (info) => {
    const appt = info.event.extendedProps?._appointment;
    const payload = {
      appointment: appt,
      start: info.event.start ? info.event.start.toISOString() : null,
      end: info.event.end ? info.event.end.toISOString() : null,
      revert: info.revert,
    };

    if (onMove && appt) {
      onMove(payload);
    } else {
      // si no hay handler, revertimos movimiento
      info.revert();
    }
  };

  return (
    <div className="appointments-calendar-wrapper relative">
      <FullCalendar
        locale="es"
        plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
        initialView="timeGridWeek"
        headerToolbar={{
          left: "prev,next today",
          center: "title",
          right: "dayGridMonth,timeGridWeek,timeGridDay",
        }}
        height="auto"
        events={events}
        dateClick={handleDateClick}
        eventClick={handleEventClick}
        editable={true}
        eventDrop={handleEventDrop}
        selectable={true}
        select={(selectInfo) => {
          // selectInfo.start, selectInfo.end son Date objects
          if (onCreate) {
            onCreate({
              date: selectInfo.start,
              dateStr: selectInfo.start.toISOString().slice(0, 10),
              start: selectInfo.start,
              end: selectInfo.end,
            });
          }
        }}
        selectMirror={true}
        dayMaxEvents={3}
        slotMinTime="07:00:00"
        slotMaxTime="21:00:00"
      />

      <p className="mt-1 text-[9px] text-[color:var(--muted)]">
        👆 Doble clic en un día vacío para crear una cita rápida. Arrastra una
        cita para moverla de día/hora.
      </p>
    </div>
  );
}

AppointmentCalendar.propTypes = {
  items: PropTypes.array,
  onSelect: PropTypes.func,
  onCreate: PropTypes.func,
  onMove: PropTypes.func,
};
