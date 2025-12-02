// src/ui/Palette.jsx
import React from "react";
import { FS } from "./flowStyles.js";
import { NODE_KINDS } from "./flowConfig.js";

/* Iconos inline (ligeros, sin dependencias) */
const Icon = {
  Start:    (c="w-4 h-4") => <svg className={c} viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7-11-7Z"/></svg>,
  Message:  (c="w-4 h-4") => <svg className={c} viewBox="0 0 24 24" fill="currentColor"><path d="M4 5h16v10H7l-3 4V5Z"/></svg>,
  Condition:(c="w-4 h-4") => <svg className={c} viewBox="0 0 24 24" fill="currentColor"><path d="M7 3h4v4H7V3Zm6 0h4v4h-4V3ZM7 17h4v4H7v-4Zm9.5-10H13v1.5l-1 .5L9 11.5V14H7v-3a2 2 0 0 1 .9-1.66L12 6.88V7h4.5A2.5 2.5 0 0 1 19 9.5V12h-2V9.5c0-.28-.22-.5-.5-.5Z"/></svg>,
  APICall:  (c="w-4 h-4") => <svg className={c} viewBox="0 0 24 24" fill="currentColor"><path d="M4 6h16v2H4V6Zm0 5h16v2H4v-2Zm0 5h10v2H4v-2Z"/></svg>,
  AssignLead:(c="w-4 h-4") => <svg className={c} viewBox="0 0 24 24" fill="currentColor"><path d="M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm-7 8v-1a6 6 0 0 1 12 0v1Z"/></svg>,
  End:      (c="w-4 h-4") => <svg className={c} viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="8"/></svg>,
  ExternalProcessor:(c="w-4 h-4") => <svg className={c} viewBox="0 0 24 24" fill="currentColor"><path d="M3.9 12a5 5 0 0 1 5-5h3v2h-3a3 3 0 1 0 0 6h3v2h-3a5 5 0 0 1-5-5Zm7-1h2v2h-2v-2Zm4-4h3a5 5 0 0 1 0 10h-3v-2h3a3 3 0 1 0 0-6h-3V7Z"/></svg>,
  Delay: (c="w-4 h-4") => (
    <svg className={c} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2a10 10 0 1 0 10 10A10.011 10.011 0 0 0 12 2Zm1 5h-2v6l5 3 1-1.73-4-2.27Z"/>
    </svg>
  ),
  Wait: (c) => Icon.Delay(c),
  DelayWait: (c) => Icon.Delay(c),
   // ...los que ya tienes
  Menu: (c="w-4 h-4") => (
    <svg className={c} viewBox="0 0 24 24" fill="currentColor">
      <path d="M4 6h16v2H4zM4 11h16v2H4zM4 16h16v2H4z"/>
    </svg>
  ),
  KeywordRouter: (c="w-4 h-4") => (
    <svg className={c} viewBox="0 0 24 24" fill="currentColor">
      <path d="M4 12h6v2H4v-2Zm10-1h6v2h-6v3l-4-4 4-4v3Z"/>
    </svg>
  ),
};

export default function Palette({ collapsed = false, onToggle = () => {} }) {
  const onDragStart = (event, nodeType) => {
    event.dataTransfer.setData("application/reactflow", nodeType);
    event.dataTransfer.effectAllowed = "move";
  };

  return (
    <aside style={collapsed ? FS.paletteCollapsed : FS.palette}>
      <div style={FS.paletteHeader}>
        {!collapsed && <h3 style={{ margin: 0 }}>Bloques</h3>}
        <button
          type="button"
          onClick={onToggle}
          style={FS.paletteToggle}
          title={collapsed ? "Expandir paleta" : "Colapsar paleta"}
        >
          {/* ícono hamburguesa sencillo */}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M4 6h16v2H4V6Zm0 5h16v2H4v-2Zm0 5h16v2H4v-2Z"/></svg>
        </button>
      </div>

      <div style={FS.blocksWrap}>
        {NODE_KINDS.map((k) => {
          const Ico = Icon[k.type] || (() => null);
          return (
            <button
              key={k.type}
              draggable
              onDragStart={(e) => onDragStart(e, k.type)}
              style={collapsed ? FS.blockBtnIcon : FS.blockBtn}
              title={k.label}
            >
              <span style={FS.blockBtnIco}><Ico /></span>
              {!collapsed && <span style={FS.blockBtnLabel}>{k.label}</span>}
            </button>
          );
        })}
      </div>

      {!collapsed && (
        <div style={{ marginTop: "auto", opacity: 0.6, fontSize: 12 }}>
          Arrastra un bloque al lienzo.
        </div>
      )}
    </aside>
  );
}
