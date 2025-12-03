// src/components/Sidebar.jsx
import { NavLink } from "react-router-dom";
import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import MenuReports from "../components/MenuReports";

const LS_KEY = "sidebar:collapsed";

function Item({ to, children, end }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `flex items-center gap-3 px-3 py-2 rounded-md text-sm 
         hover:bg-gray-100 ${isActive ? "bg-gray-200 font-medium" : "text-gray-700"}`
      }
    >
      {children}
    </NavLink>
  );
}

export default function Sidebar({ isOpen, onClose, collapsed, onToggleCollapsed }) {
  const { isAuth, user } = useAuth();

  // Cerrar en móvil al navegar (opcional puedes manejar esto con un useEffect de location)
  // ...

  // Persistir colapso
  useEffect(() => {
    try { localStorage.setItem(LS_KEY, collapsed ? "1" : "0"); } catch {}
  }, [collapsed]);

  return (
    <>
      {/* Backdrop en móvil */}
      <div
        onClick={onClose}
        className={`fixed inset-0 bg-black/30 lg:hidden transition-opacity ${isOpen ? "opacity-100 visible" : "opacity-0 invisible"}`}
      />

      <aside
        className={`
          fixed z-40 top-14 bottom-0 left-0 bg-white border-r
          w-64 ${collapsed ? "lg:w-16" : "lg:w-64"}
          transition-all duration-200
          ${isOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}
        `}
        aria-label="Sidebar de navegación"
      >
        <div className="h-full flex flex-col">
          <div className={`p-3 border-b ${collapsed ? "text-center" : ""}`}>
            <button
              onClick={onToggleCollapsed}
              className="w-full flex items-center justify-center gap-2 text-sm border rounded py-1.5 hover:bg-gray-50"
              title={collapsed ? "Expandir menú" : "Colapsar menú"}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <path d="M8 6l8 6-8 6" stroke="currentColor" strokeWidth="2" />
              </svg>
              {!collapsed && <span>Colapsar</span>}
            </button>
          </div>

          <nav className="p-3 space-y-1 overflow-y-auto">
            <Item to="/dashboard-web">Web</Item>
            <Item to="/templates">Plantillas</Item>
            <Item to="/leads">Leads</Item>
            <Item to="/flujo">Flujo</Item>

            {isAuth && user?.role === "admin" && (
              <>
                {/* MenuReports ya renderiza su propio dropdown; si prefieres,
                    puedes reemplazarlo por enlaces explícitos */}
                <div className="mt-2">
                  <MenuReports />
                </div>

                <Item to="/settings">Ajustes</Item>
                <Item to="/admin/users">Usuarios</Item>
              </>
            )}
          </nav>

          <div className="mt-auto p-3 text-[11px] text-gray-400">
            {collapsed ? "v2.0" : "WhatsPlatinum v2.0"}
          </div>
        </div>
      </aside>
    </>
  );
}

// Helper de estado inicial del colapso (úsalo en Layout)
export function getInitialCollapsed() {
  try { return localStorage.getItem(LS_KEY) === "1"; } catch { return false; }
}
