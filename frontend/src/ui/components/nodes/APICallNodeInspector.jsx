import React from "react";
import { FS } from "../../flowStyles.js";

export default function APICallNodeInspector({ data = {}, onChange, label = "Web Service" }) {
  const upd = (patch) => onChange({ ...data, ...patch });
  return (
    <div style={FS.card}>
      <h4>{label}</h4>
      <label>URL/Endpoint:</label>
      <input
        style={FS.input}
        value={data.url || data.endpoint || ""}
        onChange={(e) => upd({ url: e.target.value, endpoint: e.target.value })}
      />
      <label>Método:</label>
      <select style={FS.input} value={data.method || "POST"} onChange={(e) => upd({ method: e.target.value })}>
        <option>GET</option><option>POST</option><option>PUT</option><option>DELETE</option>
      </select>
      <label>Payload JSON:</label>
      <textarea
        rows={6}
        style={FS.textarea}
        value={data.payload || '{"leadId":"{{lead.id}}"}'}
        onChange={(e) => upd({ payload: e.target.value })}
      />
    </div>
  );
}
