import React, { useState } from "react";
import { FS } from "../../flowStyles.js";

export default function MenuNodeInspector({ data = {}, onChange }) {
  const title = data.title || "Elige una opción:";
  const options = Array.isArray(data.options) ? data.options : []; // [{label,value}]
  const sendAs = data.sendAs || "text"; // text | whatsappButtons

  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");

  const upd = (patch) => onChange({ ...data, ...patch });

  const addOption = () => {
    if (!label.trim() || !value.trim()) return;
    const next = [...options, { label: label.trim(), value: value.trim() }];
    upd({ options: next });
    setLabel(""); setValue("");
  };

  const removeAt = (i) => {
    const next = options.slice(); next.splice(i,1); upd({ options: next });
  };

  return (
    <div style={FS.card}>
      <h4>Menú</h4>
      <label>Título / Mensaje:</label>
      <input style={FS.input} value={title} onChange={(e)=>upd({ title: e.target.value })} placeholder="¿En qué puedo ayudarte?" />

      <label style={{marginTop:8}}>Modo de envío:</label>
      <select style={FS.input} value={sendAs} onChange={(e)=>upd({ sendAs: e.target.value })}>
        <option value="text">Texto (enumerado)</option>
        <option value="whatsappButtons">WhatsApp Buttons</option>
      </select>

      <label style={{marginTop:12}}>Opciones</label>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr auto",gap:8}}>
        <input style={FS.input} placeholder="Etiqueta (p.ej. Horarios)" value={label} onChange={(e)=>setLabel(e.target.value)} />
        <input style={FS.input} placeholder="Valor/clave (p.ej. horarios)" value={value} onChange={(e)=>setValue(e.target.value)} />
        <button type="button" style={{...FS.input,cursor:"pointer"}} onClick={addOption}>Agregar</button>
      </div>

      <ul style={{marginTop:8, paddingLeft:16}}>
        {options.map((o,i)=>(
          <li key={i} style={{display:"flex",alignItems:"center",gap:8, marginTop:6}}>
            <code style={{opacity:.8}}>{o.value}</code>
            <span>— {o.label}</span>
            <button type="button" style={{...FS.input, padding:"4px 8px", cursor:"pointer"}} onClick={()=>removeAt(i)}>Quitar</button>
          </li>
        ))}
      </ul>

      <div style={{marginTop:12,opacity:.75,fontSize:12}}>
        Tip: al recibir respuesta del usuario, mapea el texto a <code>value</code> (acepta número de opción, etiqueta o coincidencia parcial).
      </div>
    </div>
  );
}
