// src/components/Header.jsx
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import MenuReports from "../components/MenuReports";


export default function Header() {
  const { user, isAuth, logout } = useAuth();
  const nav = useNavigate();

  const onLogout = () => {
    logout();        // borra token y user del localStorage
    nav("/login");   // redirige al login
  };

  return (
    <header className="header">
      <div className="container nav">
        <a href="/" className="brand">
          <div className="brand-badge">WA</div>
          <div>
            <div style={{ fontSize: 16, lineHeight: 1, opacity: 0.9 }}>WhatsPlatinum</div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>Panel profesional</div>
          </div>
        </a>

        <nav className="menu" style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <NavLink to="/dashboard-web" className={({ isActive }) => (isActive ? "active" : "")}>Web</NavLink>
          {/*<NavLink to="/dashboard-api" className={({ isActive }) => (isActive ? "active" : "")}>API</NavLink>*/}
          <NavLink to="/templates" className={({ isActive }) => (isActive ? "active" : "")}>Plantillas</NavLink>
          {isAuth && user?.role === "admin" && (
            <>
              <MenuReports />
              <NavLink
                to="/settings"
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                Ajustes
              </NavLink>
            </>
          )}



          <NavLink to="/leads" className={({ isActive }) => (isActive ? "active" : "")}>Leads</NavLink>
          <NavLink to="/flujo" className={({ isActive }) => (isActive ? "active" : "")}>Flujo</NavLink>          
          {isAuth ? (
            <>
              {user?.role === "admin" && (
                <NavLink to="/admin/users" className={({ isActive }) => (isActive ? "active" : "")}>
                  Usuarios
                </NavLink>
              )}
              <div style={{ marginLeft: 8, opacity: 0.8 }}>
                {user?.name || user?.email}
              </div>
              <button className="btn btn-muted" onClick={onLogout}>
                Salir
              </button>
            </>
          ) : (
            <NavLink to="/login" className={({ isActive }) => (isActive ? "active" : "")}>
              Login
            </NavLink>
          )}
        </nav>
      </div>
    </header>
  );
}
