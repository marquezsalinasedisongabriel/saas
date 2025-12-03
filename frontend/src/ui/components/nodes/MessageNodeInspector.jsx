import React, { useRef, useState } from "react";
import { FS } from "../../flowStyles.js";
import { fileToDataURL, DEFAULT_LEAD_VARS, DEFAULT_CONTACT_VARS } from "./common.js";

export default function MessageNodeInspector({
  data = {},
  onChange,
  leadVars = DEFAULT_LEAD_VARS,
  contactVars = DEFAULT_CONTACT_VARS,
}) {
  const textRef = useRef(null);
  const [varSel, setVarSel] = useState("");

  const upd = (patch) => onChange({ ...data, ...patch });

  const addVarToText = (v) => {
    if (!v) return;
    const token = `{{${v}}}`;
    upd({ text: (data.text || "") + token });
    setTimeout(() => textRef.current?.focus(), 0);
  };

  return (
    <div style={FS.card}>
      <h4>Mensaje</h4>

      {/* Texto */}
      <label>Texto:</label>
      <textarea
        ref={textRef}
        rows={4}
        style={FS.textarea}
        value={data.text || ""}
        onChange={(e) => upd({ text: e.target.value })}
        placeholder="Hola {{lead.name}}…"
      />

      {/* Variables */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8, marginTop: 8 }}>
        <select style={FS.input} value={varSel} onChange={(e) => setVarSel(e.target.value)}>
          <option value="" disabled>Insertar variable…</option>
          <optgroup label="Lead">
            {leadVars.map((v) => <option key={v} value={v}>{v}</option>)}
          </optgroup>
          <optgroup label="Contacto">
            {contactVars.map((v) => <option key={v} value={v}>{v}</option>)}
          </optgroup>
        </select>
        <button type="button" style={{ ...FS.input, cursor: "pointer" }} onClick={() => { addVarToText(varSel); setVarSel(""); }}>
          Insertar
        </button>
      </div>

      {/* Imagen */}
      <h4 style={{ marginTop: 16 }}>Imagen</h4>
      <label>URL de imagen:</label>
      <input
        type="text"
        style={FS.input}
        value={data.imageUrl || ""}
        onChange={(e) => upd({ imageUrl: e.target.value })}
        placeholder="https://mi-cdn.com/imagen.jpg"
      />

      <label style={{ marginTop: 8 }}>Pegar Base64 (data URL):</label>
      <textarea
        rows={3}
        style={FS.textarea}
        value={data.image || ""}
        onChange={(e) => upd({ image: e.target.value })}
        placeholder='data:image/png;base64,iVBORw0…'
      />

      <label style={{ marginTop: 8 }}>Subir archivo (imagen):</label>
      <input
        type="file"
        accept="image/*"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const url = await fileToDataURL(f);
          upd({ image: url, imageName: f.name, imageSize: f.size, imageType: f.type });
        }}
      />
      {(data.image || data.imageUrl) && (
        <div style={{ marginTop: 10 }}>
          <img src={data.image || data.imageUrl} alt="preview" style={{ maxWidth: "100%", borderRadius: 6 }} />
          {data.imageName && <div style={{ opacity: 0.6, fontSize: 12 }}>{data.imageName}</div>}
        </div>
      )}

      {/* Video */}
      <h4 style={{ marginTop: 16 }}>Video</h4>
      <label>URL de video:</label>
      <input
        type="text"
        style={FS.input}
        value={data.videoUrl || ""}
        onChange={(e) => upd({ videoUrl: e.target.value })}
        placeholder="https://mi-cdn.com/video.mp4"
      />

      <label style={{ marginTop: 8 }}>Subir archivo (video):</label>
      <input
        type="file"
        accept="video/*"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const url = await fileToDataURL(f);
          upd({ video: url, videoName: f.name, videoSize: f.size, videoType: f.type });
        }}
      />
      {(data.video || data.videoUrl) && (
        <div style={{ marginTop: 10 }}>
          <video src={data.video || data.videoUrl} controls style={{ maxWidth: "100%", borderRadius: 6 }} />
          {data.videoName && <div style={{ opacity: 0.6, fontSize: 12 }}>{data.videoName}</div>}
        </div>
      )}
    </div>
  );
}
