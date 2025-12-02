import React, { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";

function useOutsideClose(ref, onClose) {
  useEffect(() => {
    const onDoc = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose?.();
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [onClose, ref]);
}
export default function MenuReports() {

  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const { pathname } = useLocation();

  // Cerrar al navegar
  useEffect(() => setOpen(false), [pathname]);

  useOutsideClose(wrapRef, () => setOpen(false));

  return (
    <div
      ref={wrapRef}
      className="menu-dropdown"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      style={{ position: "relative" }}
    >
      <button
        className={"menu-link " + (pathname.startsWith("/reports") ? "active" : "")}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (e.key === "ArrowDown") { setOpen(true); e.preventDefault(); }
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        style={{color:"#ffff", background: "transparent", border: 0, cursor: "pointer" }}
      >
        Reports ▾
      </button>

      {open && (
        <div
          role="menu"
          className="dropdown-panel"
          style={{
            position: "absolute",
            top: "100%",
            left: 0,
            minWidth: 200,
            background: "var(--card, #0f172a)",
            border: "1px solid rgba(148,163,184,.2)",
            borderRadius: 8,
            padding: 8,
            boxShadow: "0 8px 24px rgba(0,0,0,.25)",
            zIndex: 50
          }}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        >
          <NavLink
            to="/reports"
            role="menuitem"
            className={({ isActive }) => "dropdown-item " + (isActive ? "active" : "")}
            style={{ display: "block", padding: "8px 10px", borderRadius: 6 }}
          >
            Reportes (general)
          </NavLink>
          <NavLink
            to="/reports/history"
            role="menuitem"
            className={({ isActive }) => "dropdown-item " + (isActive ? "active" : "")}
            style={{ display: "block", padding: "8px 10px", borderRadius: 6 }}
          >
            Historial de envíos
          </NavLink>
        </div>
      )}
    </div>
  );
}