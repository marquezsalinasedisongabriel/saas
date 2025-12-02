// src/components/Topbar.jsx
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export default function Topbar({ onToggleSidebar }) {
  const { user, isAuth, logout } = useAuth();
  const nav = useNavigate();

  const onLogout = () => {
    logout();
    nav("/login");
  };

  return (
    <header className="h-14 sticky top-0 z-40 border-b bg-white">
      <div className="max-w-7xl mx-auto h-full px-4 flex items-center gap-3">
        {/* Botón hamburguesa (móvil y desktop) */}
        <button
          onClick={onToggleSidebar}
          className="p-2 rounded hover:bg-gray-100 focus:outline-none"
          aria-label="Abrir/cerrar menú"
        >
          {/* icono simple */}
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="2" />
          </svg>
        </button>

        <Link to="/" className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-black text-white grid place-items-center text-xs font-bold">
            WA
          </div>
          <div>
            <div className="text-sm leading-4 opacity-90">WhatsPlatinum</div>
            <div className="text-[11px] text-gray-500">Panel profesional</div>
          </div>
        </Link>

        <div className="ml-auto flex items-center gap-3">
          {isAuth ? (
            <>
              <span className="text-sm text-gray-700">{user?.name || user?.email}</span>
              <button className="btn btn-muted border px-3 py-1.5 rounded" onClick={onLogout}>
                Salir
              </button>
            </>
          ) : (
            <Link to="/login" className="text-sm text-blue-600 hover:underline">
              Login
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
