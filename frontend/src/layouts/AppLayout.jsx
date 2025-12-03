// src/layouts/AppLayout.jsx
import { useState } from "react";
import { Outlet } from "react-router-dom";
import Sidebar from "../ui/Sidebar";
import Topbar from "../ui/Topbar";

export default function AppLayout({ children }) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="min-h-screen bg-neutral-900 text-neutral-100">
      <Topbar onToggleSidebar={() => setCollapsed(c => !c)} />
      <div className="flex">
        <Sidebar collapsed={collapsed} />
        <main className="flex-1  overflow-x-hidden">
          <div className="p-6">
            <Outlet />
          </div>                
        </main>
      </div>
    </div>
  );
}
