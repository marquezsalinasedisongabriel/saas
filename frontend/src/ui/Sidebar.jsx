// src/ui/Sidebar.jsx
import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import {
  Home,
  BarChart3,
  FileText,
  Users,
  Settings,
  CalendarClock,
  FolderKanban,
  Database,
  ListTree,
  ChevronDown,
  ChevronRight,
  Mail,
  MessageSquare,
  Send,
  Facebook,
  MessageSquareCode,
} from "lucide-react";
import { useEffect, useState } from "react";

export default function Sidebar({ collapsed }) {
  const { isAuth, user } = useAuth();
  const location = useLocation();
  const isAdmin = isAuth && user?.role === "admin";

  // Navegación principal (top) - quitamos el item /dashboard-web porque será hijo de Envios Masivos
  const mainItems = [
    { to: "/leads", label: "Cliente Potencial", icon: Users },
    // Envios Masivos ahora es un grupo — lo manejamos más abajo
    
    { to: "/bots", label: "Automatización", icon: Settings, hidden: !isAdmin },
    
    //{ to: "/Facebooksettings", label: "Ajustes Facebook", icon: Settings, hidden: !isAdmin },

    { to: "/admin/users", label: "Usuarios", icon: Users, hidden: !isAdmin },
  ].filter((i) => !i.hidden);

  // Grupo padre "Envios Masivos" con sus hijos
  const enviosGroup = {
    key: "envios",
    label: "Envios Masivos",
    icon: Home,
    children: [      
      { to: "/whatsApp-web", label: "WhatsApp Web", icon: Home },
      { to: "/envio-mail", label: "Mail", icon: Mail },
      { to: "/dashboard-api", label: "WhatsApp API", icon: MessageSquare },
      { to: "/dashboard-web/telegram", label: "Telegram", icon: Send },
      { to: "/settings", label: "Conexiones y SMTP", icon: Settings, hidden: !isAdmin },
      { to: "/templates", label: "Plantillas para Envios", icon: FileText },
    ],
  };

  const Plantillas = {
    key: "PlantilasMensajes",
    label: "Plantilas para Mensajes",
    icon: MessageSquareCode ,
    children: [
      { to: "/messages/templates", label: "Mensajes", icon: ListTree,  hidden: !isAdmin },
      { to: "/messages/chanels", label: "Permisos", icon: ListTree,  hidden: !isAdmin },
    ],
  };

  

  const facebookGroup = {
    key: "facebook",
    label: "Facebook",
    icon: Facebook,
    children: [
      { to: "/facebook/connections", label: "Conexiones", icon: ListTree,  hidden: !isAdmin },
      { to: "/facebook/pages", label: "Páginas", icon: ListTree,  hidden: !isAdmin },
    ],
  };



  // Módulos agrupados (sin cambiar rutas reales)
  const moduleGroups = [
    facebookGroup,
    Plantillas,
    {
      key: "citas",
      label: "Citas",
      icon: CalendarClock,
      children: [
        { to: "/appointments", label: "Listado", icon: ListTree },
        { to: "/appointments/availability", label: "Disponibilidad", icon: ListTree },

        // Maestros relacionados a appointments
        { to: "/appointments/services", label: "Servicios", icon: ListTree },
        { to: "/appointments/locations", label: "Ubicaciones", icon: ListTree },
        { to: "/appointments/resources", label: "Recursos", icon: ListTree },
        { to: "/appointments/reasons", label: "Motivos", icon: ListTree },
        { to: "/appointments/schedule-rules", label: "Horario reglas", icon: ListTree },
        { to: "/appointments/schedule-blackouts", label: "Bloqueos", icon: ListTree },
      ],
    },
    {
      key: "reportes",
      label: "Reportes",
      icon: BarChart3,
      children: [
        { to: "/reports", label: "Reports", hidden: !isAdmin },
        { to: "/reports/history", label: "Histórico envíos", hidden: !isAdmin },
      ],
    },
    {
      key: "sistema",
      label: "Sistema",
      icon: FolderKanban,
      children: [
        {
          to: "/logs",
          label: "Logs",
          icon: ListTree,
          hidden: !isAdmin,
        },
        {
          to: "/admin/sqlite",
          label: "SQLite",
          icon: Database,
          hidden: !isAdmin,
        },
      ],
    },
  ];

  // Estado de grupos abiertos
  const [openGroups, setOpenGroups] = useState({});

  // Al cambiar de ruta, abrir el grupo que contenga la ruta activa
  useEffect(() => {
    const path = location.pathname;
    const next = { ...openGroups };

    // revisar enviosGroup también
    [enviosGroup, ...moduleGroups].forEach((group) => {
      const hasActive = group.children
        .filter((c) => !c.hidden)
        .some((c) => path.startsWith(c.to));
      if (hasActive) {
        next[group.key] = true;
      }
    });

    setOpenGroups((prev) => ({ ...prev, ...next }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  const toggleGroup = (key) => {
    // Si el sidebar está colapsado, no hacemos toggle de hijos (solo íconos)
    if (collapsed) return;
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <aside
      className={
        "border-r border-neutral-800 bg-neutral-950 transition-all duration-200 " +
        (collapsed ? "w-16" : "w-64")
      }
    >
      <div className="mx-auto max-w-[240px] px-2 py-3">
        <nav className="space-y-1">
          {/* Items principales (excluyendo Envios Masivos que es un grupo) */}
          {mainItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                [
                  "flex items-center gap-3 rounded-xl px-3 py-2 text-sm",
                  isActive
                    ? "bg-neutral-800 text-white"
                    : "text-neutral-300 hover:bg-neutral-900 hover:text-white",
                ].join(" ")
              }
            >
              <Icon className="h-5 w-5 flex-shrink-0" />
              <span className={collapsed ? "hidden" : "block"}>{label}</span>
            </NavLink>
          ))}

          {/* Envios Masivos (grupo padre dentro de la parte principal) */}
          <div className="mb-1">
            <button
              type="button"
              onClick={() => toggleGroup(enviosGroup.key)}
              className={[
                "w-full flex items-center gap-3 px-3 py-2 text-sm text-neutral-400",
                "hover:bg-neutral-900 rounded-xl",
                collapsed ? "justify-center" : "",
              ].join(" ")}
            >
              <enviosGroup.icon className="h-5 w-5 flex-shrink-0" />
              {!collapsed && (
                <>
                  <span className="font-semibold flex-1 text-left">
                    {enviosGroup.label}
                  </span>
                  {openGroups[enviosGroup.key] ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3" />
                  )}
                </>
              )}
            </button>

            {/* children de Envios Masivos */}
            {!collapsed && openGroups[enviosGroup.key] && (
              <div className="mt-1 space-y-0.5">
                {enviosGroup.children.map(({ to, label, icon: ChildIcon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    className={({ isActive }) =>
                      [
                        "flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs ml-6",
                        isActive
                          ? "bg-neutral-800 text-white"
                          : "text-neutral-300 hover:bg-neutral-900 hover:text-white",
                      ].join(" ")
                    }
                  >
                    {ChildIcon ? (
                      <ChildIcon className="h-3 w-3 flex-shrink-0" />
                    ) : (
                      <span className="w-1.5 h-1.5 rounded-full bg-neutral-500 flex-shrink-0" />
                    )}
                    <span>{label}</span>
                  </NavLink>
                ))}
              </div>
            )}
          </div>

          {/* Sección Módulos */}
          {moduleGroups.some((g) =>
            g.children.some((c) => !c.hidden)
          ) && (
              <>
                {/* Título de sección */}
                {!collapsed && (
                  <div className="mt-4 mb-1 px-3 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                    Módulos
                  </div>
                )}

                {/* Grupos colapsables */}
                {moduleGroups.map((group) => {
                  const visibleChildren = group.children.filter(
                    (c) => !c.hidden
                  );
                  if (!visibleChildren.length) return null;

                  const GroupIcon = group.icon;
                  const isOpen = !!openGroups[group.key];

                  return (
                    <div key={group.key} className="mb-1">
                      {/* Header del grupo (toggle) */}
                      <button
                        type="button"
                        onClick={() => toggleGroup(group.key)}
                        className={[
                          "w-full flex items-center gap-3 px-3 py-2 text-[11px] text-neutral-400",
                          "hover:bg-neutral-900 rounded-xl",
                          collapsed ? "justify-center" : "",
                        ].join(" ")}
                      >
                        <GroupIcon className="h-4 w-4 flex-shrink-0" />
                        {!collapsed && (
                          <>
                            <span className="font-semibold flex-1 text-left">
                              {group.label}
                            </span>
                            {isOpen ? (
                              <ChevronDown className="h-3 w-3" />
                            ) : (
                              <ChevronRight className="h-3 w-3" />
                            )}
                          </>
                        )}
                      </button>

                      {/* Items del grupo (solo si está abierto y no está colapsado) */}
                      {!collapsed && isOpen && (
                        <div className="mt-1 space-y-0.5">
                          {visibleChildren.map(
                            ({ to, label, icon: ChildIcon }) => (
                              <NavLink
                                key={to}
                                to={to}
                                className={({ isActive }) =>
                                  [
                                    "flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs ml-6",
                                    isActive
                                      ? "bg-neutral-800 text-white"
                                      : "text-neutral-300 hover:bg-neutral-900 hover:text-white",
                                  ].join(" ")
                                }
                              >
                                {ChildIcon ? (
                                  <ChildIcon className="h-3 w-3 flex-shrink-0" />
                                ) : (
                                  <span className="w-1.5 h-1.5 rounded-full bg-neutral-500 flex-shrink-0" />
                                )}
                                <span>{label}</span>
                              </NavLink>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
        </nav>

        {/* Footer versión */}
        {!collapsed && (
          <div className="mt-4 rounded-xl border border-neutral-800 p-3 text-[11px] text-neutral-400">
            WhatsPlatinum v2.0
          </div>
        )}
      </div>
    </aside>
  );
}
