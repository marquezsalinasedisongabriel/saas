// ---------- src/layouts/AppLayout.jsx ----------
import React, { useState } from "react";
import Topbar from "./Topbar.jsx";
import Sidebar from "./Sidebar.jsx";
import { S } from "./styles.js";


export default function AppLayout({ children }) {
    const [collapsed, setCollapsed] = useState(false);
    return (
        <div style={S.page}>
            <Topbar onToggleSidebar={() => setCollapsed((v) => !v)} />
            <div style={S.grid}>
                {/* Sidebar SIEMPRE a la IZQUIERDA */}
                <Sidebar collapsed={collapsed} />
                <div style={{ position: "relative", background: "#0b1220" }}>{children}</div>
                {/* Inspector se pinta desde la page que lo use (opcional). */}
            </div>
        </div>
    );
}