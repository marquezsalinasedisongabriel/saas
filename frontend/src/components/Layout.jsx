// src/components/Layout.jsx
import { useState } from "react";
import Topbar from "./Topbar";
import Sidebar, { getInitialCollapsed } from "./Sidebar";
import Footer from "./Footer";

export default function Layout({
  children,
  fullWidth = false,
  mainClassName = "",
  containerClassName = "",
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);        // móvil
  const [collapsed, setCollapsed] = useState(getInitialCollapsed()); // desktop

  const toggleSidebar = () => setSidebarOpen(v => !v);

  return (
    <div className="min-h-screen bg-gray-50">
      <Topbar onToggleSidebar={toggleSidebar} />

      {/* Sidebar fija (debajo de Topbar) */}
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed(v => !v)}
      />

      {/* Wrapper principal (genera el “offset” del sidebar en desktop) */}
      <div className={`pt-14 transition-all ${collapsed ? "lg:pl-16" : "lg:pl-64"}`}>
        <main className={`flex-1 my-6 sm:my-8 lg:my-10 ${mainClassName}`}>
          <div
            className={
              fullWidth
                ? `w-full px-4 sm:px-6 lg:px-10 ${containerClassName}`
                : `mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-10 ${containerClassName}`
            }
          >
            {children}
          </div>
        </main>

        <Footer />
      </div>
    </div>
  );
}
