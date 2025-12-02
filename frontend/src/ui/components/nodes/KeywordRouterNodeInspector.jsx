import React, { useState } from "react";
import { FS } from "../../flowStyles.js";

export default function KeywordRouterNodeInspector({ data = {}, onChange }) {
  // routes: [{name, matchType, pattern, nextNodeId}]
  const routes = Array.isArray(data.routes) ? data.routes : [];
  const source = data.source || "context.input.text"; // de dónde tomar el texto
  const fallback = data.fallback || ""; // nodo por defecto si nada matchea
  const caseSensitive = !!data.caseSensitive;

  const [name, setName] = useState("");
  const [matchType, setMatchType] = useState("includes"); // includes|equals|startsWith|endsWith|regex
  const [pattern, setPattern] = useState("");
  const [nextNodeId, setNextNodeId] = useState("");

  const upd = (patch) => onChange({ ...data, ...patch });

  const addRoute = () => {
    if (!pattern.trim() || !nextNodeId.trim()) return;
    const next = [...routes, { name: name || pattern, matchType, pattern, nextNodeId }];
    upd({ routes: next });
    setName(""); setPattern(""); setNextNodeId("");
  };

  const removeAt = (i) => { const next = routes.slice(); next.splice(i,1); upd({ routes: next }); };

  return (
    <div style={FS.card}>
      <h4>Router por Palabras</h4>

      <label>Texto de origen (variable):</label>
      <input style={FS.input} value={source} onChange={(e)=>upd({ source: e.target.value })} placeholder="context.input.text" />

      <div style={{display:"grid", gridTemplateColumns:"1fr 120px", gap:8, marginTop:8}}>
        <div>
          <label>Patrón:</label>
          <input style={FS.input} value={pattern} onChange={(e)=>setPattern(e.target.value)} placeholder="ej: horarios|sedes|precio" />
        </div>
        <div>
          <label>Match:</label>
          <select style={FS.input} value={matchType} onChange={(e)=>setMatchType(e.target.value)}>
            <option value="includes">includes</option>
            <option value="equals">equals</option>
            <option value="startsWith">startsWith</option>
            <option value="endsWith">endsWith</option>
            <option value="regex">regex</option>
          </select>
        </div>
      </div>

      <div style={{display:"grid", gridTemplateColumns:"1fr 1fr auto", gap:8, marginTop:8}}>
        <input style={FS.input} value={name} onChange={(e)=>setName(e.target.value)} placeholder="Nombre (opcional)" />
        <input style={FS.input} value={nextNodeId} onChange={(e)=>setNextNodeId(e.target.value)} placeholder="ID del siguiente nodo" />
        <button type="button" style={{...FS.input, cursor:"pointer"}} onClick={addRoute}>Agregar</button>
      </div>

      <div style={{display:"flex",alignItems:"center",gap:8, marginTop:8}}>
        <input id="cs" type="checkbox" checked={caseSensitive} onChange={(e)=>upd({ caseSensitive: e.target.checked })} />
        <label htmlFor="cs">Sensible a mayúsculas</label>
      </div>

      <ul style={{marginTop:8, paddingLeft:16}}>
        {routes.map((r,i)=>(
          <li key={i} style={{display:"flex",flexWrap:"wrap",gap:8, marginTop:6}}>
            <b>{r.name}</b>
            <code style={{opacity:.8}}>{r.matchType}:{r.pattern}</code>
            <span>→ <code>{r.nextNodeId}</code></span>
            <button type="button" style={{...FS.input, padding:"4px 8px", cursor:"pointer"}} onClick={()=>removeAt(i)}>Quitar</button>
          </li>
        ))}
      </ul>

      <label style={{marginTop:8}}>Fallback (si nada coincide):</label>
      <input style={FS.input} value={fallback} onChange={(e)=>upd({ fallback: e.target.value })} placeholder="ID nodo fallback" />

      <div style={{marginTop:12, opacity:.75, fontSize:12}}>
        Tip: puedes poner varios sinónimos en el patrón separados por <code>|</code>, o usar <b>regex</b> avanzada.
      </div>
    </div>
  );
}
