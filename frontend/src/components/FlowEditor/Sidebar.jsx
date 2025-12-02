import React from "react";
import { NODE_KINDS } from "./config.js";
import { S } from "./styles.js";


export default function Sidebar({ collapsed = false }) {
  const onDragStart = (event, nodeType) => {
    event.dataTransfer.setData("application/reactflow", nodeType);
    event.dataTransfer.effectAllowed = "move";
  };
  return (
    <div style={S.sidebar(collapsed)}>
      <h3 style={{ marginBottom: 10 }}>Bloques</h3>
      {NODE_KINDS.map((k) => (
        <div key={k.type} draggable onDragStart={(e) => onDragStart(e, k.type)} style={S.btn} title={k.type}>
          {k.label}
        </div>
      ))}
      <div style={{ marginTop: "auto", opacity: 0.6, fontSize: 12 }}>Arrastra un bloque al lienzo.</div>
    </div>
  );
}