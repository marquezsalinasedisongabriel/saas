import React from "react";
import { S } from "./styles.js";


export default function Topbar({ draft, setDraft, onSaveDraft, onValidate, onPublish, onToggleSidebar }) {
  return (
    <div style={S.topbar}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button onClick={onToggleSidebar} style={{ ...S.smallBtn, padding: "6px 10px" }}>☰</button>
        <strong>Flow Editor</strong>
        {draft?.id && <span style={{ opacity: 0.7, fontSize: 13 }}>/ {draft.id}</span>}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        {setDraft && (
          <>
            <input
              style={{ ...S.input, width: 200 }}
              value={draft?.name || ""}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              placeholder="Nombre del flujo"
            />
            <input
              style={{ ...S.input, width: 140 }}
              value={draft?.accountId || ""}
              onChange={(e) => setDraft((d) => ({ ...d, accountId: e.target.value }))}
              placeholder="Cuenta"
            />
          </>
        )}
        {onSaveDraft && <button style={S.smallBtn} onClick={onSaveDraft}>Guardar</button>}
        {onValidate && <button style={{ ...S.smallBtn, ...S.primary }} onClick={onValidate}>Validar</button>}
        {onPublish && <button style={{ ...S.smallBtn, ...S.success }} onClick={onPublish}>Publicar</button>}
      </div>
    </div>
  );
}