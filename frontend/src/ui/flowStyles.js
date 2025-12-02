export const FS = {
  /* contenedor */
  wrap: {
    overflow: "hidden",
    border: "1px solid #1f2a44",
    position: "relative",          // necesario para overlay
    background: "#0b1220",
  },

  /* grid principal sin tercera columna; inspector ya no ocupa grid */
  grid2: {
    display: "grid",
    gridTemplateColumns: "280px 1fr",
    minHeight: "calc(100vh - 64px)",
  },

  /* paleta y botones (igual que ya tenías) */
  palette: {
    borderRight: "1px solid #1f2a44",
    padding: 16,
    display: "flex",
    flexDirection: "column",
    gap: 8,
    background: "#0f172a",
  },
  blockBtn: {
    border: "1px solid #2b375a",
    borderRadius: 8,
    background: "#111827",
    color: "#e8edf7",
    padding: "10px 12px",
    cursor: "grab",
    display: "flex",
    alignItems: "center",
    gap: 10,
    textAlign: "left",
  },

  canvas: { position: "relative" },

  /* --- Inspector flotante (slide-over) --- */
  inspectorOverlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,.35)",
    transition: "opacity .18s ease",
    zIndex: 60,
  },
  inspectorPanel: {
    position: "fixed",
    top: 0,
    right: 0,
    height: "100vh",
    width: 380,
    background: "#0f172a",
    borderLeft: "1px solid #1f2a44",
    display: "flex",
    flexDirection: "column",
    zIndex: 70,
    transition: "transform .2s ease",
    boxShadow: "0 0 30px rgba(0,0,0,.35)",
  },
  inspectorHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    padding: "12px 12px",
    borderBottom: "1px solid #1f2a44",
  },
  inspectorCloseBtn: {
    border: "1px solid #2b375a",
    background: "#111827",
    color: "#e8edf7",
    borderRadius: 8,
    padding: "4px 10px",
    cursor: "pointer",
  },

  /* inputs/textarea/card (igual) */
  input: {
    width: "100%",
    padding: "6px 8px",
    borderRadius: 6,
    border: "1px solid #2b375a",
    background: "#0b1220",
    color: "#e8edf7",
  },
  textarea: {
    width: "100%",
    borderRadius: 6,
    border: "1px solid #2b375a",
    background: "#0b1220",
    color: "#e8edf7",
    padding: 8,
  },
  card: { flex: 1, padding: 16, overflow: "auto" },
};
