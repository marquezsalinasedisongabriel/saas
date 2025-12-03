import React from "react";
<input style={S.input} value={data.value || ""} onChange={(e) => upd({ value: e.target.value })} />
</div >
);
}


if (type === "APICall" || type === "ExternalProcessor") {
  return (
    <div style={S.card}>
      <h4>{type === "APICall" ? "Web Service" : "External (n8n)"}</h4>
      <label>URL/Endpoint:</label>
      <input style={S.input} value={data.url || data.endpoint || ""} onChange={(e) => upd({ url: e.target.value, endpoint: e.target.value })} />
      <label>Método:</label>
      <select style={S.input} value={data.method || "POST"} onChange={(e) => upd({ method: e.target.value })}>
        <option>GET</option>
        <option>POST</option>
        <option>PUT</option>
        <option>DELETE</option>
      </select>
      <label>Payload JSON:</label>
      <textarea rows={6} style={S.textarea} value={data.payload || '{"leadId":"{{lead.id}}"}'} onChange={(e) => upd({ payload: e.target.value })} />
    </div>
  );
}


if (type === "AssignLead") {
  return (
    <div style={S.card}>
      <h4>Asignar Responsable</h4>
      <label>ID Responsable:</label>
      <input style={S.input} value={data.assignee || ""} onChange={(e) => upd({ assignee: e.target.value })} />
      <label>Mensaje:</label>
      <textarea rows={3} style={S.textarea} value={data.message || ""} onChange={(e) => upd({ message: e.target.value })} />
    </div>
  );
}


return <div style={{ padding: 16 }}>Bloque sin configuración.</div>;
}